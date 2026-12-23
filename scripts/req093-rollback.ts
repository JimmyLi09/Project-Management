/* ===== REQ-093 回退:去掉入职定级五步加的 4 张表、定级结果表的 4 个字段、案例题库的设置 =====
   什么时候用:REQ-093 上线后要把**代码**退回去(退到 REQ-092)。
   REQ-093 加了什么(只加,没有改任何旧数据,升级时也没有替任何人做任何事):
     · 4 张新表:tr_probe(业务摸底测验的成绩:当时的题、答案、得分)、
                tr_case_ans(管理案例题的作答和评分)、
                tr_place_skip(PD / BD 跳过第 2 / 3 步的记录:谁、哪天、原因)、
                tr_review(在职的人「做一次测评」:谁发起、结果)。
     · 定级结果表 tr_placement 多了 4 个字段:mods(要修的管理模块)、skills(技能模块)、weeks(学习期)、plan(生成的个人计划草稿)。
       升级前定过级的人这 4 个字段是空的。
     · tr_config 里可能多了一行 cases(案例题库 + 评分细则;PD / BD 没改过就没有这一行)。
   没有动过的:关卡、级别、原来的定级结果(业务、起步级别、评语、谁定的)、关 1 的题库和测验记录、管理模块、技能模块、KPI。
   定级 / 测评保存时自动排的个人计划草稿是 REQ-092 的数据(tr_plan),这里**不动**(报告里会列出来是哪几份;
     不想要的草稿在页面上「放弃草稿」,或者连 REQ-092 一起回退)。
   退回去以后:定级回到原来的三步(自评 → 面谈 → 定级结果),不再要求摸底测验和案例题;
     「入职定级」页签、在职测评不再显示(内容在导出的 JSON 和备份里)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req093-rollback-<时间>.db;把 4 张表、定级结果表里那 4 个字段、案例题库的设置导出到
              data\migrations\093-place-rollback-<时间>.json;删掉 4 张表、4 个字段和那一行设置;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req093-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CASES_CFG_KEY, COLS_093, TABLES_093, rollback093 } from '../src/server/place093.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const day = (ms: number | null) => { if (ms == null) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-093 回退 · 数据库 ${DB}`);
  const dry = rollback093(d, false);
  const nothing = TABLES_093.every((t) => dry.counts[t] < 0) && !dry.cols.length && !dry.cfgRow;
  const n = (t: string) => (dry.counts[t] < 0 ? '没有这张表' : `${dry.counts[t]} 条`);
  type Pl = { user: string; bizs: string; mods: string | null; skills: string | null; weeks: number | null; plan: number | null; at: number; by: string };
  const placed = (dry.cols.length === COLS_093.length ? d.prepare('SELECT user, bizs, mods, skills, weeks, plan, at, by FROM tr_placement WHERE mods IS NOT NULL OR weeks IS NOT NULL ORDER BY at').all() : []) as Pl[];
  type Rv = { id: number; user: string; status: string; opened_by: string; opened_at: number; mods: string | null; skills: string | null; weeks: number | null; plan: number | null; done_by: string; done_at: number | null };
  const reviews = (dry.counts.tr_review > 0 ? d.prepare('SELECT * FROM tr_review ORDER BY id').all() : []) as Rv[];
  const planIds = [...placed.map((p) => p.plan), ...reviews.map((r) => r.plan)].filter((x): x is number => x != null);
  const hasPlan = !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tr_plan'").get();
  const plans = (hasPlan && planIds.length ? d.prepare(`SELECT id, user, status, weeks FROM tr_plan WHERE id IN (${planIds.map(() => '?').join(',')}) ORDER BY id`).all(...planIds) : []) as { id: number; user: string; status: string; weeks: number }[];
  const coursesRow = d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string } | undefined;
  let courses: { id: string; code?: string; zh: string }[] = [];
  try { courses = coursesRow ? JSON.parse(coursesRow.value) : []; } catch { courses = []; }
  const stName = (s: string) => ({ draft: '草稿', active: '进行中', ended: '已结束', dropped: '放弃的草稿' } as Record<string, string>)[s] || s;
  const waiting = (dry.counts.tr_probe >= 0 ? d.prepare("SELECT name FROM users WHERE novice_start IS NOT NULL AND name NOT IN (SELECT user FROM tr_placement) AND COALESCE(disabled, 0) = 0").all() : []) as { name: string }[];
  const lines = [
    `- 摸底测验成绩(tr_probe):${n('tr_probe')};案例题作答和评分(tr_case_ans):${n('tr_case_ans')};跳过记录(tr_place_skip):${n('tr_place_skip')};在职测评(tr_review):${n('tr_review')}`,
    `- 定级结果表多出来的字段:${dry.cols.length ? dry.cols.join('、') : '没有'}${dry.cols.length ? `(有内容的 ${dry.placed} 人:${placed.map((p) => p.user).join('、') || '没有'})` : ''}`,
    `- 案例题库的设置(tr_config.cases):${dry.cfgRow ? '有(PD / BD 改过)' : '没有(一直用的出厂内容)'}`,
    `- 定级 / 测评时自动排的个人计划:${plans.length ? plans.map((p) => `#${p.id} ${p.user}(${stName(p.status)},${p.weeks} 周)`).join('、') : '没有'}${plans.length ? ' —— 是 REQ-092 的数据,不动' : ''}`,
    `- 现在还在等定级的人:${waiting.length ? waiting.map((w) => w.name).join('、') : '没有'}${waiting.length ? ' —— 退回去以后按原来的三步定级(自评 → 面谈 → 定级结果)' : ''}`,
    '- 关卡、级别、原来的定级结果(业务、起步级别、评语、谁定的)、关 1 的题库、管理模块、技能模块、个人计划:不动',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req093-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req093-rollback-${stamp}.db`);
  await d.backup(backup);
  const dump: Record<string, unknown> = { at: now.toISOString(), db: DB };
  for (const t of TABLES_093) dump[t] = dry.counts[t] >= 0 ? d.prepare(`SELECT * FROM ${t}`).all() : null;
  dump.tr_placement_extra = placed;
  dump.cases = dry.cfgRow ? (d.prepare('SELECT * FROM tr_config WHERE key = ?').get(CASES_CFG_KEY) as unknown) : null;
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `093-place-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  rollback093(d, true);
  d.close();
  const list = (x: string | null) => { try { return (JSON.parse(x || '[]') as string[]).join('、') || '—'; } catch { return '—'; } };
  /* 技能模块存的是内部编号(老课程的 M1…),页面上显示的是 S 编号 + 名称 —— 报告里照页面写,免得和管理模块 M1 混 */
  const skillName = (id: string) => { const c = courses.find((x) => x.id === id); return c ? `${c.code || c.id} ${c.zh}` : id; };
  const skills = (x: string | null) => { try { return (JSON.parse(x || '[]') as string[]).map(skillName).join('、') || '—'; } catch { return '—'; } };
  const report = path.join(out, `093-place-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-093 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(4 张表、定级结果表的 4 个字段、案例题库的设置):${json}`, '', ...lines, '',
    '## 回退前:定级时选的模块和学习期', '',
    '| 谁 | 哪天定的 | 谁定的 | 要修的管理模块 | 技能模块 | 学习期 | 生成的计划 |', '|---|---|---|---|---|---|---|',
    ...placed.map((p) => `| ${p.user} | ${day(p.at)} | ${p.by} | ${list(p.mods)} | ${skills(p.skills)} | ${p.weeks ?? '—'} 周 | ${p.plan ? `#${p.plan}` : '当时已有计划,没有另建'} |`),
    ...(placed.length ? [] : ['| (没有) | | | | | | |']), '',
    '## 回退前:在职测评', '',
    '| 编号 | 谁 | 状态 | 谁发起 | 哪天 | 要修的管理模块 | 技能模块 | 学习期 | 生成的计划 |', '|---|---|---|---|---|---|---|---|---|',
    ...reviews.map((r) => `| ${r.id} | ${r.user} | ${({ open: '进行中', done: '已完成', cancelled: '已取消' } as Record<string, string>)[r.status] || r.status} | ${r.opened_by} | ${day(r.opened_at)} | ${list(r.mods)} | ${skills(r.skills)} | ${r.weeks != null ? `${r.weeks} 周` : '—'} | ${r.plan ? `#${r.plan}` : '—'} |`),
    ...(reviews.length ? [] : ['| (没有) | | | | | | | | |']), '',
    '退回去以后:定级回到原来的三步(自评 → 面谈 → 定级结果);摸底成绩、案例题的作答和评分、跳过记录、在职测评页面上不再显示(内容在上面的 JSON 和备份里)。',
    '已经定过级的人:业务、起步级别、评语、谁定的都没有动;定级时自动排的个人计划(草稿或已经定稿的)还在,照 REQ-092 的规则继续用。',
    '以后再升级到 REQ-093:表和字段会重新建成空的,案例题库回到出厂内容;回退前的内容不会自动回来。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
