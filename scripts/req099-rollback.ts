/* ===== REQ-099 回退:去掉「团队培训规划 ↔ 个人计划」加的 5 个字段 =====
   什么时候用:REQ-099 上线后要把**代码**退回去(退到 REQ-098)。
   REQ-099 加了什么(只加,没有改任何旧数据):
     · tp_requests 多 3 个字段:auto(1 = 系统汇总的要求)、mods(哪个模块)、people(哪几个人);
     · tp_plans 多 2 个字段:mods(这一场对应的模块)、docs(教材 = 知识库文档);
     · 团队培训的规则里多一项 autoMin(几个人算「够了」,出厂 3)—— 只有上线后 PD / BD 保存过规则才写进去。
   个人计划里的「团队培训」那一行、成长档案里的场次、过关检查时的提示都是现算的,**没有往个人计划的表里写过任何东西**。
   留着不动的:
     · 所有的要求、计划(场次)、谁参加了、每月反馈 —— 一行不删;
     · 系统汇总的要求留下来,变成一条普通的要求:谁提的 =「系统汇总」,内容是那一句话(「3 人的计划里都有 M4 …,建议排一场」);
       已经回复 / 排进计划 / 完成的状态不变。还没回复的,退回去以后负责人照常回复就行。
   退回去以后:场次不再显示模块和教材;个人计划里没有「团队培训」那一行;不再自动汇总。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req099-rollback-<时间>.db;把这 5 个字段的内容导出到 data\migrations\099-team-rollback-<时间>.json;
              去掉这 5 个字段和规则里的 autoMin;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req099-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { rollback099 } from '../src/server/teamTrain.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const STATUS: Record<string, string> = { open: '待回复', planned: '已排进计划', done: '已完成', withdrawn: '已撤回' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-099 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!hasT('tp_requests') || !hasT('tp_plans')) { d.close(); console.log('这份库里没有团队培训的表,没有要回退的。'); return; }
  const n = (sql: string) => (d.prepare(sql).get() as { n: number }).n;
  const dry = rollback099(d, false);
  const nothing = !dry.reqCols.length && !dry.planCols.length && dry.autoMin === null;
  const counts = () => ({ requests: n('SELECT COUNT(*) n FROM tp_requests'), plans: n('SELECT COUNT(*) n FROM tp_plans'), feedback: hasT('tp_feedback') ? n('SELECT COUNT(*) n FROM tp_feedback') : -1 });
  const before = counts();
  type R = { id: number; block: string; by: string; content: string; status: string; mods: string; people: string };
  type P = { id: number; block: string; month: string; week: number; content: string; mods: string; docs: string };
  const reqs = (dry.reqCols.includes('auto') ? d.prepare("SELECT id, block, by, content, status, mods, people FROM tp_requests WHERE auto = 1 OR mods <> '[]' ORDER BY id").all() : []) as R[];
  const plans = (dry.planCols.length === 2 ? d.prepare("SELECT id, block, month, week, content, mods, docs FROM tp_plans WHERE mods <> '[]' OR docs <> '[]' ORDER BY id").all() : []) as P[];
  const lines = [
    `- 要去掉的字段:要求 ${dry.reqCols.length ? dry.reqCols.join('、') : '(没有)'};计划 ${dry.planCols.length ? dry.planCols.join('、') : '(没有)'}`,
    `- 系统汇总的要求:${dry.autoReqs} 条 —— 留着,变成普通的要求(谁提的 =「系统汇总」)`,
    `- 挂了模块的场次 ${dry.planMods} 场、挂了教材的场次 ${dry.planDocs} 场 —— 场次留着,不再挂模块和教材`,
    `- 规则里的「几个人自动汇总」:${dry.autoMin === null ? '没有存过(用的是出厂值 3)' : `${dry.autoMin} —— 去掉`}`,
    `- 要求 ${before.requests} 条、计划 ${before.plans} 场、每月反馈 ${before.feedback < 0 ? '(没有这张表)' : `${before.feedback} 条`}:一行不删`,
    '- 个人计划、模块、关卡、级别、KPI:不动(这一条没有往这些表里写过东西)',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req099-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req099-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `099-team-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({
    at: now.toISOString(), db: DB, autoMin: dry.autoMin,
    tp_requests: dry.reqCols.length ? d.prepare(`SELECT id, ${dry.reqCols.join(', ')} FROM tp_requests`).all() : null,
    tp_plans: dry.planCols.length ? d.prepare(`SELECT id, ${dry.planCols.join(', ')} FROM tp_plans`).all() : null,
  }, null, 1));
  rollback099(d, true);
  const after = counts();
  d.close();
  const same = JSON.stringify(after) === JSON.stringify(before);
  const list = (raw: string) => { try { return (JSON.parse(raw) as string[]).join('、') || '—'; } catch { return raw; } };
  const report = path.join(out, `099-team-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-099 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(5 个字段的全部内容):${json}`, '', ...lines, '',
    `- 回退后:要求 ${after.requests} 条、计划 ${after.plans} 场、每月反馈 ${after.feedback < 0 ? '—' : `${after.feedback} 条`}${same ? ' ✓ 一行没少' : ' ✗ 行数不一样,请用备份核对'}`, '',
    '## 回退前:系统汇总的要求、带模块的要求', '',
    '| id | 哪一块 | 谁提的 | 状态 | 模块 | 人 | 内容 |', '|---|---|---|---|---|---|---|',
    ...reqs.map((r) => `| ${r.id} | ${r.block === 'sg' ? '新加坡' : '深圳'} | ${r.by} | ${STATUS[r.status] || r.status} | ${list(r.mods)} | ${list(r.people)} | ${r.content.replace(/\|/g, '/')} |`),
    ...(reqs.length ? [] : ['| (没有) | | | | | | |']), '',
    '## 回退前:挂了模块 / 教材的场次', '',
    '| id | 哪一块 | 时间 | 内容 | 模块 | 教材(知识库文档 id) |', '|---|---|---|---|---|---|',
    ...plans.map((p) => `| ${p.id} | ${p.block === 'sg' ? '新加坡' : '深圳'} | ${p.month}${p.week ? ` W${p.week}` : ''} | ${p.content.replace(/\|/g, '/')} | ${list(p.mods)} | ${list(p.docs)} |`),
    ...(plans.length ? [] : ['| (没有) | | | | | |']), '',
    '模块的写法:mod:M4 = 管理模块 M4;skill:M1 = 技能模块 S1(技能模块在库里的 id 是 M1 – M7)。',
    '退回去以后:场次照旧,只是不再显示模块和教材;个人计划里没有「团队培训」那一行;系统汇总的要求变成普通的要求,不再自动生成 / 更新 / 撤回。',
    '以后再升级到 REQ-099:5 个字段重新加上(都是空的);哪一场挂过什么模块和教材不会自动回来(在上面的 JSON 和备份里);够人数的模块会重新汇总。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:要求 ${after.requests} 条、计划 ${after.plans} 场(回退前 ${before.requests} / ${before.plans})。现在可以退代码、再启动。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
