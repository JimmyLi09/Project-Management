/* ===== REQ-095 回退:去掉管理行为评分、补训项、补训提醒这 3 张表和补训对应表的设置 =====
   什么时候用:REQ-095 上线后要把**代码**退回去(退到 REQ-094)。
   REQ-095 加了什么(只加,没有改任何旧数据,升级时也没有替任何人做任何事):
     · 3 张新表:tr_behav(管理行为五项评分:一个人一个季度一条)、
                tr_fix(补训项:建议 / 已加 / 完成 / 关掉;排在个人计划第几周也存在这里)、
                tr_fix_note(「我的待办」里的补训提醒:谁点过「知道了」)。
     · tr_config 里可能多了一行 fix095(补训对应表、管理行为五项的文字、管理行为评分人名单;PD / BD 没改过就没有这一行)。
   没有动过的:评估记录(测验、讲解、模拟演练的每一次成绩)、关卡、级别、晋级条件、KPI、个人计划的项、管理模块、技能模块。
   确认补训时顺手给人开的管理模块是 REQ-091 的数据(tr_mod_open),这里**不动**(报告里会列出来是谁的哪几个;
     不想留的在页面上「取消」那个模块)。
   退回去以后:「评估与补训」页签、管理行为评分、补训不再显示;个人计划里没有「补训」那一行;评估没过时平台不再给建议。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req095-rollback-<时间>.db;把 3 张表和那一行设置导出到
              data\migrations\095-fix-rollback-<时间>.json;删掉 3 张表和那一行设置;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req095-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FIX_CFG_KEY, TABLES_095, rollback095 } from '../src/server/fix095.ts';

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
const arr = (x: string | null) => { try { return (JSON.parse(x || '[]') as unknown[]).map(String); } catch { return []; } };
const ST: Record<string, string> = { suggest: '建议(待确认)', open: '补训中', done: '已完成', closed: '手动关掉', skipped: '没加', void: '不用补了' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-095 回退 · 数据库 ${DB}`);
  const dry = rollback095(d, false);
  const nothing = TABLES_095.every((t) => dry.counts[t] < 0) && !dry.cfgRow;
  const n = (t: string) => (dry.counts[t] < 0 ? '没有这张表' : `${dry.counts[t]} 条`);
  type B = { user: string; quarter: string; scores: string; avg: number; passed: number; comment: string; by: string; at: number };
  const behav = (dry.counts.tr_behav > 0 ? d.prepare('SELECT user, quarter, scores, avg, passed, comment, by, at FROM tr_behav ORDER BY quarter, user').all() : []) as B[];
  type F = { id: number; user: string; title_zh: string; zh: string; mods: string; status: string; at: number; confirmed_by: string; plan: number | null; week: number | null; opened: string; done_at: number | null; reason: string };
  const fixes = (dry.counts.tr_fix > 0 ? d.prepare('SELECT id, user, title_zh, zh, mods, status, at, confirmed_by, plan, week, opened, done_at, reason FROM tr_fix ORDER BY id').all() : []) as F[];
  const cfg = dry.cfgRow ? (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(FIX_CFG_KEY) as { value: string }) : null;
  const planLogs = d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tr_plan_log'").get() ? (d.prepare("SELECT COUNT(*) n FROM tr_plan_log WHERE action = 'fix'").get() as { n: number }).n : 0;
  let saved: Record<string, unknown> = {};
  try { saved = cfg ? JSON.parse(cfg.value) : {}; } catch { saved = {}; }
  const parts = [Array.isArray(saved.map) ? `补训对应表(${(saved.map as unknown[]).length} 行)` : '', saved.behav ? '管理行为五项的文字' : '', Array.isArray(saved.scorers) ? `评分人名单(${(saved.scorers as string[]).join('、') || '空'})` : ''].filter(Boolean);
  const by = Object.entries(dry.byStatus).map(([k, v]) => `${ST[k] || k} ${v}`).join('、');
  const openedBy: Record<string, string[]> = {};
  for (const o of dry.opened) openedBy[o.user] = [...new Set([...(openedBy[o.user] || []), ...o.mods])];
  const lines = [
    `- 管理行为评分(tr_behav):${n('tr_behav')};补训项(tr_fix):${n('tr_fix')}${by ? `(${by})` : ''};补训提醒(tr_fix_note):${n('tr_fix_note')}`,
    `- 设置(tr_config.fix095):${dry.cfgRow ? `有(PD / BD 改过:${parts.join('、') || '—'})` : '没有(一直用的出厂内容)'}`,
    `- 确认补训时顺手开的管理模块:${Object.keys(openedBy).length ? Object.entries(openedBy).map(([u, m]) => `${u}(${m.join('、')})`).join('、') : '没有'}${Object.keys(openedBy).length ? ' —— 是 REQ-091 的数据,不动' : ''}`,
    `- 排进个人计划的补训:${fixes.filter((f) => f.status === 'open' && f.week != null).length} 条 —— 存在补训项自己身上,计划的项(tr_plan_item)里没有它们,回退后计划里就没有「补训」那一行`,
    `- 个人计划「改动记录」里「加了补训:…」的记录:${planLogs} 条 —— 是当时发生过的事,留着不删(退回旧代码以后照常显示成一行文字)`,
    '- 评估记录(每一次测验、讲解、模拟演练的成绩)、关卡、级别、晋级条件、KPI、个人计划的项、管理模块、技能模块:不动',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req095-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req095-rollback-${stamp}.db`);
  await d.backup(backup);
  const dump: Record<string, unknown> = { at: now.toISOString(), db: DB };
  for (const t of TABLES_095) dump[t] = dry.counts[t] >= 0 ? d.prepare(`SELECT * FROM ${t}`).all() : null;
  dump.fix095 = dry.cfgRow ? (d.prepare('SELECT * FROM tr_config WHERE key = ?').get(FIX_CFG_KEY) as unknown) : null;
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `095-fix-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  rollback095(d, true);
  d.close();
  const cell = (x: string) => x.replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
  const report = path.join(out, `095-fix-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-095 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(3 张表和那一行设置):${json}`, '', ...lines, '',
    '## 回退前:管理行为评分', '',
    '| 谁 | 季度 | 五项得分 | 平均 | 过线 | 谁打的 | 哪天 | 评语 |', '|---|---|---|---|---|---|---|---|',
    ...behav.map((b) => `| ${b.user} | ${b.quarter.replace('-', ' ')} | ${arr(b.scores).join('、')} | ${b.avg} | ${b.passed ? '过线' : '没过'} | ${b.by} | ${day(b.at)} | ${cell(b.comment) || '—'} |`),
    ...(behav.length ? [] : ['| (没有) | | | | | | | |']), '',
    '## 回退前:补训项', '',
    '| 编号 | 谁 | 哪次评估 | 补训动作 | 模块 | 状态 | 评估是哪天 | 谁确认的 | 排在第几周 | 确认时开的模块 | 结束 / 原因 |', '|---|---|---|---|---|---|---|---|---|---|---|',
    ...fixes.map((f) => `| ${f.id} | ${f.user} | ${cell(f.title_zh)} | ${cell(f.zh)} | ${arr(f.mods).join('、') || '—'} | ${ST[f.status] || f.status} | ${day(f.at)} | ${f.confirmed_by || '—'} | ${f.week != null ? `第 ${f.week} 周(计划 #${f.plan})` : f.status === 'open' ? '待补训' : '—'} | ${arr(f.opened).join('、') || '—'} | ${f.done_at ? day(f.done_at) : '—'}${f.reason ? ` · ${cell(f.reason)}` : ''} |`),
    ...(fixes.length ? [] : ['| (没有) | | | | | | | | | | |']), '',
    '退回去以后:管理行为评分、补训(建议和已经加了的)、「评估与补训」页签页面上不再显示(内容在上面的 JSON 和备份里);个人计划里没有「补训」那一行。',
    '评估记录、关卡、级别、晋级条件、KPI 都没有动;确认补训时开的管理模块还开着(想取消的在页面上取消)。',
    '以后再升级到 REQ-095:3 张表会重新建成空的,补训对应表、五项的文字回到出厂内容,评分人名单是空的;回退前的内容不会自动回来。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
