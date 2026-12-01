/* ===== REQ-067 回退:复杂度、后备 PM、Sales 不能指定 PM =====
   什么时候用:REQ-067 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-067 没有加表、没有加列,只在这几处写了新东西 —— 旧代码都不认识,不清也能照常跑:
     - 项目上:complexity(复杂度)、backupPm(后备 PM)、teamOverrides(「已带复杂项目」的破例原因)
     - app_settings:rules067(PD / BD 改过的「复杂」定义和复杂项目上限;没改过就没有)
   要注意的两件事(报告里列出来):
     - 后备 PM:旧代码不认,退回去后后备 PM 看不到 / 改不了这些项目(要的话 PD / BD 把他加进负责人或编辑授权);
     - Sales 已经提交、还在等 PD / BD 指派 PM 的交接:旧代码里 Sales 在「修改交接」里选一个 PM 就能接着走。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req067-rollback-<时间>.db,复杂度 / 后备 PM / 破例原因 / 等指派的交接写进报告
              (data\migrations\067-team-rollback-<时间>.md)和一份 JSON(同名 .json)。**数据不动**。
     --apply --strip:另外把项目里的 complexity / backupPm / teamOverrides 去掉,并删 rules067。别的一字不改。
   用法:pm2 stop audax → scripts\req067-rollback.bat [--apply [--strip]] → 退代码 → 启动。 */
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
const RULES_KEY = 'rules067';

type Over = { at: number; by: string; who: string; n: number; max: number; reason: string };
type Proj = { id?: string; name?: string; owners?: string[]; complexity?: string; backupPm?: string; teamOverrides?: Over[]; handover?: { status: string; assignedPmId?: string; submittedBy?: string } };
const CPLX: Record<string, string> = { simple: '简单', standard: '标准', complex: '复杂' };
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const rules = (d.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY) as { value: string } | undefined)?.value || '';
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const teamRows: string[] = [], overRows: string[] = [], waitRows: string[] = [];
  const dump: { id: string; name: string; complexity?: string; backupPm?: string; teamOverrides?: Over[] }[] = [];
  const touched: { id: string; data: string }[] = [];
  let nC = 0, nB = 0, nO = 0, nW = 0;
  for (const r of rows) {
    let p: Proj;
    try { p = JSON.parse(r.data) as Proj; } catch { continue; }
    const name = p.name || r.id;
    if (p.handover && p.handover.status === 'submitted' && !p.handover.assignedPmId) { nW++; waitRows.push(`| ${cell(name)} | ${p.handover.submittedBy || ''} |`); }
    if (p.complexity === undefined && p.backupPm === undefined && p.teamOverrides === undefined) continue;
    if (p.complexity) nC++;
    if (p.backupPm) nB++;
    teamRows.push(`| ${cell(name)} | ${CPLX[p.complexity || ''] || '—'} | ${(p.owners || [])[0] || '—'} | ${p.backupPm || '—'} |`);
    for (const o of p.teamOverrides || []) { nO++; overRows.push(`| ${cell(name)} | ${o.who} | ${o.n} / ${o.max} | ${cell(o.reason)} | ${o.by} | ${dayOf(o.at)} |`); }
    dump.push({ id: r.id, name, complexity: p.complexity, backupPm: p.backupPm, teamOverrides: p.teamOverrides });
    if (strip) { delete p.complexity; delete p.backupPm; delete p.teamOverrides; touched.push({ id: r.id, data: JSON.stringify(p) }); }
  }
  const lines = [
    `- 定了复杂度的项目:${nC} 个;有后备 PM 的:${nB} 个;「已带复杂项目」破例:${nO} 次${strip ? ' → 字段去掉(内容在报告和 JSON 里)' : ' → 字段留着(旧代码不读)'}`,
    `- 项目成员的规则(app_settings ${RULES_KEY}):${rules ? 'PD / BD 改过' : '没改过(用出厂值)'}${rules ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着(旧代码不读)') : ''}`,
    `- Sales 已提交、还在等 PD / BD 指派 PM 的交接:${nW} 个(旧代码里 Sales 在「修改交接」里选 PM 即可)`,
  ];
  console.log(`REQ-067 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req067-rollback.bat --apply(要连字段和规则一起去掉加 --strip)');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req067-rollback-${stamp}.db`);
  await d.backup(backup);
  if (strip) {
    d.transaction(() => {
      d.prepare('DELETE FROM app_settings WHERE key = ?').run(RULES_KEY);
      const up = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
      for (const t of touched) up.run(t.data, t.id);
    })();
  }
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `067-team-rollback-${stamp}.md`);
  const json = path.join(out, `067-team-rollback-${stamp}.json`);
  let rulesObj: unknown = null;
  try { rulesObj = rules ? JSON.parse(rules) : null; } catch { rulesObj = rules; }
  fs.writeFileSync(json, JSON.stringify({ rules: rulesObj, projects: dump }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-067 复杂度 / 后备 PM · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '旧代码不认后备 PM:退回去以后,下面这些后备 PM 看不到 / 改不了对应的项目;需要的话由 PD / BD 把他加进负责人或编辑授权。',
    strip ? '字段和规则已去掉;重新上线后要恢复,用上面的 JSON(按项目 id 放回 complexity / backupPm / teamOverrides;rules 放回 app_settings 的 rules067)。'
      : '字段和规则留着:旧代码不读也不改它们,重新上线后接着用。', '',
    '## 复杂度、负责 / 后备 PM', '',
    teamRows.length ? '| 项目 | 复杂度 | 负责 PM | 后备 PM |\n|---|---|---|---|\n' + teamRows.join('\n') : '(没有)', '',
    '## 「已带复杂项目」破例', '',
    overRows.length ? '| 项目 | 负责 PM | 已带 / 上限 | 原因 | 谁批的 | 日期 |\n|---|---|---|---|---|---|\n' + overRows.join('\n') : '(没有)', '',
    '## 等 PD / BD 指派 PM 的交接', '',
    waitRows.length ? '| 项目 | Sales |\n|---|---|\n' + waitRows.join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
