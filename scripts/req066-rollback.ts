/* ===== REQ-066 回退:资料版本、设计变更处理、延期记录、阶段可重合 =====
   什么时候用:REQ-066 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库(那样会丢掉上线之后的所有改动)。
   REQ-066 没有加表、没有加列、没有加设置,只在项目数据里多写了这几处 —— 旧代码都不认识,不清也能照常跑:
     - 项目上:delays(延期记录)、matChanges(已确认的资料又收到的新版本和处理方式)
     - 服务包上:plan0(原计划,第一个阶段开始时锁定)
     - 排期上:calendar.starts(阶段自己的开始日 = 重合 / 空档;存档和「撤销换阶段」里也可能带着)
   资料的版本就是 REQ-042 的收料记录,没有另存,不用动。
   旧代码遇到有重合的排期:排期页按「首尾相接」显示;阶段行(待办、KPI、导出读的)上还是重合时的日期,
   直到有人在排期页再保存一次(保存后两边都变成首尾相接)。所以:
     不带参数:只报告,不写库(列出哪些业务有重合、每个阶段回退后开始日会变成哪天)。
     --apply:先在线备份到 data\backups\pre-req066-rollback-<时间>.db,把延期记录、新版本处理、原计划、重合
              全部写进报告(data\migrations\066-delays-rollback-<时间>.md)和一份 JSON(同名 .json)。**项目里的字段留着**
              (旧代码不读;重新上线后接着用)。
     --apply --strip:另外把上面这些字段从项目里去掉,并把有重合的阶段行的开始日改回「上一阶段结束的第二天」
              (和旧排期页显示的一致)。只动这几处,结束日、交付日期、项目其他内容一字不改。
   用法:pm2 stop audax → scripts\req066-rollback.bat [--apply [--strip]] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const strip = apply && args.includes('--strip');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');

type Row = { id?: string; task?: string; s?: string; e?: string; kind?: string; custom?: boolean };
type Cal = { stages: { id: string; name: string }[]; boundaries: string[]; starts?: Record<string, string>; flowUndo?: { starts?: unknown }; archives?: { starts?: unknown }[] };
type Pkg = { id?: string; svc: string; label?: string; schedule?: Row[]; calendar?: Cal; plan0?: { delivery: string; at: number; by: string; kind: string; stages: unknown[] } };
type Delay = { id: string; date: string; reason: string; days: number; what: string; how: string; by: string; mail?: string; note?: string; void?: { by: string; why: string } };
type Change = { id: string; zh: string; ver: number; date: string; by: string; done?: { how: string; stageZh: string; days: number; delta: number; by: string }; reply?: unknown; quote?: unknown };
type Proj = { id?: string; name?: string; packages?: Pkg[]; delays?: Delay[]; matChanges?: Change[] };
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const REASON: Record<string, string> = { client: '客户设计变更', material: '资料逾期', internal: '内部' };
const HOW: Record<string, string> = { 'adjust.cascade': '调整日期 · 一起顺延', 'adjust.only': '调整日期 · 只延长这一段', adjust: '调整日期', keep: '保持原日期', charge: '另开变更单收费', manual: '手动改日期', late: '资料晚到' };
const nextDay = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); const x = new Date(y, m - 1, d + 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const delayRows: string[] = [], changeRows: string[] = [], lapRows: string[] = [], planRows: string[] = [];
  const dump: { id: string; name: string; delays?: Delay[]; matChanges?: Change[]; packages: { pkg: number; svc: string; plan0?: unknown; starts?: unknown; flowUndoStarts?: unknown; archiveStarts?: unknown[] }[] }[] = [];
  const touched: { id: string; data: string }[] = [];
  let nDelay = 0, nChange = 0, nPending = 0, nPlan = 0, nLapPk = 0, nLapStage = 0;
  for (const r of rows) {
    let p: Proj;
    try { p = JSON.parse(r.data) as Proj; } catch { continue; }
    const name = p.name || r.id;
    const pkDump: (typeof dump)[number]['packages'] = [];
    for (const x of p.delays || []) {
      nDelay++;
      delayRows.push(`| ${cell(name)} | ${x.date} | ${REASON[x.reason] || x.reason} | ${x.days} | ${cell(x.what)} | ${HOW[x.how] || x.how} | ${x.mail ? 'DC 已发' : ''} | ${cell(x.note)}${x.void ? ` 【已作废:${cell(x.void.why)}】` : ''} | ${x.by} |`);
    }
    for (const c of p.matChanges || []) {
      nChange++;
      if (!c.done) nPending++;
      changeRows.push(`| ${cell(name)} | ${cell(c.zh)} v${c.ver} | ${c.date} | ${c.done ? `${HOW[c.done.how] || c.done.how}(影响「${cell(c.done.stageZh)}」,多做 ${c.done.days} 天,交付推后 ${c.done.delta} 天)` : '还没选处理方式'} | ${c.done?.how === 'keep' ? (c.reply ? '客户已回复' : '等客户回复') : c.done?.how === 'charge' ? (c.quote ? '已出报价' : '等 Sales 报价') : ''} | ${c.done?.by || c.by} |`);
    }
    (p.packages || []).forEach((pk, pi) => {
      const cal = pk.calendar;
      const label = `${pk.svc}${pk.label ? ` · ${pk.label}` : ''}`;
      const archiveStarts = (cal?.archives || []).map((a) => a.starts).filter(Boolean);
      const has = !!pk.plan0 || !!(cal?.starts && Object.keys(cal.starts).length) || !!cal?.flowUndo?.starts || archiveStarts.length > 0;
      if (!has) return;
      pkDump.push({ pkg: pi, svc: pk.svc, plan0: pk.plan0, starts: cal?.starts, flowUndoStarts: cal?.flowUndo?.starts, archiveStarts: archiveStarts.length ? (cal!.archives || []).map((a) => a.starts ?? null) : undefined });
      if (pk.plan0) {
        nPlan++;
        const cur = cal && cal.boundaries.length === cal.stages.length + 1 ? cal.boundaries[cal.boundaries.length - 1] : '';
        planRows.push(`| ${cell(name)} | ${label} | ${pk.plan0.delivery} | ${cur} | ${pk.plan0.kind === 'golive' ? '上线后第一次改动时' : '第一个阶段开始时'} |`);
      }
      const st = cal?.starts || {};
      if (cal && Object.keys(st).length) {
        nLapPk++;
        cal.stages.forEach((s, i) => {
          const own = st[s.id];
          if (!own || i === 0) return;
          const contig = cal.boundaries[i] ? nextDay(cal.boundaries[i]) : '';
          nLapStage++;
          lapRows.push(`| ${cell(name)} | ${label} | ${String(i + 1).padStart(2, '0')} ${cell(s.name).slice(0, 40)} | ${own} | ${contig} | ${cal.boundaries[i + 1] || ''} |`);
          if (strip) { const row = (pk.schedule || []).find((x) => x.id === s.id && !x.kind && !x.custom); if (row && contig) row.s = contig; }
        });
      }
      if (strip) {
        delete pk.plan0;
        if (cal) { delete cal.starts; if (cal.flowUndo) delete cal.flowUndo.starts; for (const a of cal.archives || []) delete a.starts; }
      }
    });
    if (!(p.delays?.length || p.matChanges?.length || pkDump.length || p.delays !== undefined || p.matChanges !== undefined)) continue;
    dump.push({ id: r.id, name, delays: p.delays, matChanges: p.matChanges, packages: pkDump });
    if (strip) { delete p.delays; delete p.matChanges; touched.push({ id: r.id, data: JSON.stringify(p) }); }
  }

  const lines = [
    `- 延期记录:${nDelay} 条${strip ? ' → 字段去掉(内容在报告和 JSON 里)' : ' → 字段留着(旧代码不读)'}`,
    `- 已确认的资料又收到的新版本:${nChange} 条(其中 ${nPending} 条还没选处理方式)${strip ? ' → 字段去掉' : ' → 字段留着'};资料的版本(收料记录)不动`,
    `- 锁了原计划的业务:${nPlan} 个${strip ? ' → 字段去掉' : ' → 字段留着'}`,
    `- 有重合 / 空档的排期:${nLapPk} 个业务、${nLapStage} 个阶段${strip ? ' → 这些阶段行的开始日改回「上一阶段结束的第二天」,结束日和交付日期不变' : ' → 留着:旧排期页按首尾相接显示,阶段行(待办 / 导出)还是重合时的日期,在排期页再保存一次后两边一致'}`,
  ];
  console.log(`REQ-066 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req066-rollback.bat --apply(要把这些字段从项目里去掉、重合的阶段改回首尾相接,加 --strip)');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req066-rollback-${stamp}.db`);
  await d.backup(backup);
  if (touched.length) {
    d.transaction(() => {
      const up = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
      for (const t of touched) up.run(t.data, t.id);
    })();
  }
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `066-delays-rollback-${stamp}.md`);
  const json = path.join(out, `066-delays-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ projects: dump }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-066 资料版本 / 设计变更处理 / 延期记录 / 阶段可重合 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    strip ? '字段已去掉;重新上线后要恢复,用上面的 JSON(按项目 id 放回 delays / matChanges,按服务包序号放回 plan0 和 calendar.starts,再在排期页保存一次)。'
      : '字段留着:旧代码不读也不改它们。注意旧代码在排期页保存时会把那份业务的重合丢掉(变回首尾相接);重新上线后其余内容接着用。', '',
    '## 延期记录', '',
    delayRows.length ? '| 项目 | 日期 | 原因 | 天数 | 内容 | 处理 | 邮件 | 说明 | 记录人 |\n|---|---|---|---|---|---|---|---|---|\n' + delayRows.join('\n') : '(没有)', '',
    '## 新版资料', '',
    changeRows.length ? '| 项目 | 资料 | 收到日期 | 处理 | 跟进 | 谁处理的 |\n|---|---|---|---|---|---|\n' + changeRows.join('\n') : '(没有)', '',
    '## 原计划', '',
    planRows.length ? '| 项目 | 业务 | 原交付 | 现交付 | 什么时候锁的 |\n|---|---|---|---|---|\n' + planRows.join('\n') : '(没有)', '',
    '## 有重合 / 空档的阶段', '',
    lapRows.length ? '| 项目 | 业务 | 阶段 | 现在的开始日 | 首尾相接时的开始日 | 结束日 |\n|---|---|---|---|---|---|\n' + lapRows.join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
