/* ===== REQ-064 回退:项目交接会议 =====
   什么时候用:REQ-064 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库(那样会丢掉上线之后的所有改动)。
   REQ-064 没有加表、没有加列,只在这几处写了新东西 —— 旧代码都不认识,不清也能照常跑:
     - 项目上:meetings(会议记录:勾了哪几条议程、要点、日期、记录人)
     - 服务包上:gateRows(会议卡在哪个阶段)、gateOverrides(破例开工)、addedAt(这个业务是哪天加的)
     - app_settings:req064Since(上线时间,这之后建的项目才卡阶段)、rules064(PD / BD 改过的会议模板和规则;没改过就没有)
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req064-rollback-<时间>.db,然后删 app_settings 的 req064Since
              (重新上线时会把重新上线那一刻记成上线时间 —— 回退前建的项目到时候算「老项目」,只提示、不卡阶段);
              会议记录、破例开工、会议规则全部写进报告(data\migrations\064-meetings-rollback-<时间>.md)和一份 JSON(同名 .json),
              **项目里的字段和 rules064 留着**(旧代码不读;重新上线后接着用)。
     --apply --strip:另外把项目里的 meetings / gateRows / gateOverrides / addedAt 四个字段去掉,并删 rules064
              (内容都已在报告和 JSON 里)。只动这几个字段,项目其他内容一字不改。
   用法:pm2 stop audax → scripts\req064-rollback.bat [--apply [--strip]] → 退代码 → 启动。 */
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
const SINCE_KEY = 'req064Since';
const RULES_KEY = 'rules064';

type Done = { at: number; by: string; date: string; note: string; zh: string; agenda?: { zh: string }[] };
type Meet = { id: string; kind: string; lib?: boolean; pkgs: string[]; ticks?: string[]; own?: { id: string; text: string }[]; done?: Done };
type Over = { gate: string; reason: string; by: string; at: number };
type Pkg = { id?: string; svc: string; label?: string; gateRows?: unknown; gateOverrides?: Over[]; addedAt?: number };
type Proj = { id?: string; name?: string; packages?: Pkg[]; meetings?: Meet[] };
const cellText = (s: string) => String(s || '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const setting = (k: string) => (d.prepare('SELECT value FROM app_settings WHERE key = ?').get(k) as { value: string } | undefined)?.value || '';
  const since = setting(SINCE_KEY);
  const rules = setting(RULES_KEY);
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const meetRows: string[] = [], overRows: string[] = [];
  const dump: { id: string; name: string; meetings?: Meet[]; packages: { pkg: number; svc: string; gateRows?: unknown; gateOverrides?: Over[]; addedAt?: number }[] }[] = [];
  const touched: { id: string; data: string }[] = [];
  let nMeet = 0, nDone = 0, nOver = 0, nPk = 0;
  for (const r of rows) {
    let p: Proj;
    try { p = JSON.parse(r.data) as Proj; } catch { continue; }
    const pkDump: (typeof dump)[number]['packages'] = [];
    const svcOf = (id: string) => { const pk = (p.packages || []).find((x) => x.id === id); return pk ? `${pk.svc}${pk.label ? ` · ${pk.label}` : ''}` : id; };
    for (const m of p.meetings || []) {
      nMeet++;
      if (m.done) nDone++;
      meetRows.push(`| ${cellText(p.name || r.id)} | ${m.kind}${m.lib ? '(可选)' : ''} ${cellText(m.done?.zh || '')} | ${m.pkgs.map(svcOf).join('、')} | ${m.done ? `已开 ${m.done.date}` : `未开(勾了 ${m.ticks?.length || 0} 条)`} | ${cellText(m.done?.note || '')} | ${m.done?.by || ''} |`);
    }
    (p.packages || []).forEach((pk, pi) => {
      if (pk.gateRows === undefined && !pk.gateOverrides?.length && pk.addedAt === undefined) return;
      nPk++;
      pkDump.push({ pkg: pi, svc: pk.svc, gateRows: pk.gateRows, gateOverrides: pk.gateOverrides, addedAt: pk.addedAt });
      for (const o of pk.gateOverrides || []) {
        nOver++;
        overRows.push(`| ${cellText(p.name || r.id)} | ${pk.svc}${pk.label ? ` · ${pk.label}` : ''} | ${o.gate === 'm3' ? 'M3' : 'M1、M2'} | ${cellText(o.reason)} | ${o.by} | ${dayOf(o.at)} |`);
      }
      if (strip) { delete pk.gateRows; delete pk.gateOverrides; delete pk.addedAt; }
    });
    const has = !!(p.meetings && p.meetings.length) || pkDump.length > 0 || p.meetings !== undefined;
    if (!has) continue;
    dump.push({ id: r.id, name: p.name || r.id, meetings: p.meetings, packages: pkDump });
    if (strip) { delete p.meetings; touched.push({ id: r.id, data: JSON.stringify(p) }); }
  }

  const lines = [
    `- 上线时间(app_settings ${SINCE_KEY}):${since ? `${dayOf(Number(since))}(${since})` : '(没有)'}${apply ? ' → 删除' : ''}`,
    `- 会议规则(app_settings ${RULES_KEY}):${rules ? 'PD / BD 改过' : '没改过(用出厂值)'}${rules ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着(旧代码不读)') : ''}`,
    `- 项目里的会议:${nMeet} 次(其中已记录 ${nDone} 次),破例开工 ${nOver} 次,记了卡阶段 / 加入日期的服务包 ${nPk} 个${strip ? ' → 字段去掉(内容在报告和 JSON 里)' : ' → 字段留着(旧代码不读)'}`,
  ];
  console.log(`REQ-064 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req064-rollback.bat --apply(要连项目里的会议字段和会议规则一起去掉加 --strip)');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req064-rollback-${stamp}.db`);
  await d.backup(backup);
  d.transaction(() => {
    d.prepare('DELETE FROM app_settings WHERE key = ?').run(SINCE_KEY);
    if (strip) d.prepare('DELETE FROM app_settings WHERE key = ?').run(RULES_KEY);
    const up = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
    for (const t of touched) up.run(t.data, t.id);
  })();
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `064-meetings-rollback-${stamp}.md`);
  const json = path.join(out, `064-meetings-rollback-${stamp}.json`);
  let rulesObj: unknown = null;
  try { rulesObj = rules ? JSON.parse(rules) : null; } catch { rulesObj = rules; }
  fs.writeFileSync(json, JSON.stringify({ since, rules: rulesObj, projects: dump }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-064 项目交接会议 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 会议记录、破例开工、会议规则原样(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '重新上线时会把重新上线那一刻记成上线时间:这次回退之前建的项目到时候算「老项目」—— 会议卡片照常显示、可以补记,但不卡阶段。',
    strip ? '项目里的会议字段和会议规则已去掉;重新上线后要恢复,用上面的 JSON(按项目 id 放回 meetings,按服务包序号放回 gateRows / gateOverrides / addedAt;rules 放回 app_settings 的 rules064)。'
      : '项目里的会议字段和会议规则留着:旧代码不读也不改它们(回退期间「复制项目」会把会议记录一起复制过去 —— 重新上线后在副本的排期页点「重置」或由 PD / BD 处理)。', '',
    '## 会议', '',
    meetRows.length ? '| 项目 | 会议 | 业务 | 状态 | 要点 | 记录人 |\n|---|---|---|---|---|---|\n' + meetRows.join('\n') : '(没有)', '',
    '## 破例开工', '',
    overRows.length ? '| 项目 | 业务 | 没开的会议 | 原因 | 谁批的 | 日期 |\n|---|---|---|---|---|---|\n' + overRows.join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
