/* ===== REQ-065 回退:修改记录「一轮一条(含各方意见)」=====
   什么时候用:REQ-065 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-065 加了一张表 rev_files(各方意见的附件),升级时不改任何旧数据。上线后新产生的:
     - 修改记录里带 v = 2 的新记录(和 REQ-063 的老记录放在同一个数组 packages[i].revisions 里)。
       旧代码把它们当成普通的一条:轮次、收费状态、Sales 待办照常,但「修改内容」那一栏是空的(各方意见旧代码不认识)。
     - app_settings.rules065(PD / BD 改过规则才有)、rev_files 里的附件。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req065-rollback-<时间>.db;给每条新记录的「修改内容」(note)填上一段摘要
              (小样版本、各方意见、原因、重点标注、内部查出几处错误),这样旧代码的修改记录页上看得到内容;
              新记录的其他字段、附件表、规则都留着(旧代码不读),重新上线后原样接着用。
              全部新记录原样写进报告 data\migrations\065-rounds-rollback-<时间>.md 和同名 .json。
   老记录(REQ-063 的)一个字不动。
   用法:pm2 stop audax → scripts\req065-rollback.bat [--apply] → 退代码 → 启动。 */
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
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');

type Part = { src: string; text: string; date: string; none?: boolean; files?: { name: string }[] };
type Rev = { id: string; v?: number; src: string; date: string; note: string; sample?: string; sources?: { id: string; zh: string }[]; parts?: Part[]; causes?: string[]; key?: string; status?: string; errors?: number; dueDate?: string; dueTime?: string; late?: { src: string; text: string }[] };
type Pkg = { svc: string; label?: string; revisions?: Rev[] };
type Proj = { name?: string; packages?: Pkg[] };
const CAUSE: Record<string, string> = { client: '客户意见', design: '客户设计变更', pm: 'PM 交代有误', prod: '制作失误' };
const STATUS: Record<string, string> = { collecting: '收集各方意见', sent: '已发客户确认', confirmed: '客户已确认 · 制作中', delivered: '已出图' };
const cellText = (s: string) => String(s || '').replace(/\|/g, '/').replace(/\s*\n\s*/g, '；');

function summaryOf(r: Rev): string {
  const name = (id: string) => r.sources?.find((s) => s.id === id)?.zh || id;
  const lines = [`【${r.sample || '一轮修改'}】${STATUS[r.status || ''] || ''}${r.dueDate ? ` · 意见截止 ${r.dueDate} ${r.dueTime || ''}` : ''}`];
  for (const p of r.parts || []) if (p.none) lines.push(`${name(p.src)}：本轮无意见`); else if (p.text.trim()) lines.push(`${name(p.src)}（${p.date}）：${p.text.trim()}`);
  if (r.causes?.length) lines.push(`原因：${r.causes.map((c) => CAUSE[c] || c).join('、')}`);
  if (r.key) lines.push(`重点标注：${r.key}`);
  if (r.status === 'delivered') lines.push(`内部查出 ${r.errors ?? 0} 处错误`);
  for (const l of r.late || []) lines.push(`（发客户确认后又来的）${name(l.src)}：${l.text}`);
  return lines.join('\n').slice(0, 2000);
}

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const dump: { id: string; name: string; pkg: number; svc: string; rounds: Rev[] }[] = [];
  const table: string[] = [];
  const touched: { id: string; data: string }[] = [];
  let nRound = 0, nFill = 0;
  for (const row of rows) {
    let p: Proj;
    try { p = JSON.parse(row.data) as Proj; } catch { continue; }
    let changed = false;
    (p.packages || []).forEach((pk, pi) => {
      const rounds = (pk.revisions || []).filter((r) => r.v === 2);
      if (!rounds.length) return;
      dump.push({ id: row.id, name: p.name || row.id, pkg: pi, svc: pk.svc, rounds: JSON.parse(JSON.stringify(rounds)) });
      for (const r of rounds) {
        nRound++;
        table.push(`| ${cellText(p.name || row.id)} | ${pk.svc}${pk.label ? ` · ${pk.label}` : ''} | ${cellText(r.sample || '')} | ${r.date} | ${STATUS[r.status || ''] || ''} | ${(r.causes || []).map((c) => CAUSE[c] || c).join('、')} | ${cellText(r.key || '')} | ${r.status === 'delivered' ? r.errors ?? 0 : ''} | ${(r.parts || []).reduce((a, x) => a + (x.files || []).length, 0)} |`);
        if (apply && !String(r.note || '').trim()) { r.note = summaryOf(r); nFill++; changed = true; }
      }
    });
    if (changed) touched.push({ id: row.id, data: JSON.stringify(p) });
  }
  const hasFiles = !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'rev_files'").get();
  const nFiles = hasFiles ? (d.prepare('SELECT COUNT(*) AS n FROM rev_files').get() as { n: number }).n : 0;
  const rules = (d.prepare('SELECT value FROM app_settings WHERE key = ?').get('rules065') as { value: string } | undefined)?.value || '';
  const lines = [
    `- 按轮记的新记录:${nRound} 条(${dump.length} 个服务包)${apply ? ` → 给 ${nFill} 条的「修改内容」填上摘要(旧代码的页面上看得到);其他字段不动` : ''}`,
    `- 附件表 rev_files:${hasFiles ? `${nFiles} 个文件` : '没有这张表'} → 不动(旧代码不读)`,
    `- 修改记录的规则(app_settings rules065):${rules ? 'PD / BD 改过' : '没改过(用出厂值)'} → 不动(旧代码不读)`,
    '- REQ-063 的老记录:一个字不动',
  ];
  console.log(`REQ-065 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req065-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req065-rollback-${stamp}.db`);
  await d.backup(backup);
  d.transaction(() => { const up = d.prepare('UPDATE projects SET data = ? WHERE id = ?'); for (const t of touched) up.run(t.data, t.id); })();
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `065-rounds-rollback-${stamp}.md`);
  const json = path.join(out, `065-rounds-rollback-${stamp}.json`);
  let rulesObj: unknown = null;
  try { rulesObj = rules ? JSON.parse(rules) : null; } catch { rulesObj = rules; }
  fs.writeFileSync(json, JSON.stringify({ rules: rulesObj, packages: dump }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-065 修改记录「一轮一条」· 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 新记录原样(JSON,回退前的样子):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '旧代码里:这些记录照常计轮次、收费状态照常(第 4 轮起 Sales 待办照常),「修改内容」是上面填的摘要。在旧代码里改它的「修改内容」不影响各方意见(那些字段旧代码不动)。',
    '重新上线后:各方意见、附件、状态原样接着用;摘要留在 note 里(新页面不显示它)。', '',
    '## 按轮记的记录', '',
    table.length ? '| 项目 | 服务包 | 小样版本 | 发出日期 | 状态 | 原因 | 重点标注 | 内部查出错误 | 附件数 |\n|---|---|---|---|---|---|---|---|---|\n' + table.join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
