/* ===== REQ-098 回退:去掉「KPI 建议补训 / 改进项进个人计划」加的 2 张表 =====
   什么时候用:REQ-098 上线后要把**代码**退回去(退到 REQ-097)。
   REQ-098 加了什么(只加,没有改任何旧数据,升级时也没有替任何人做任何事):
     · k98_fix        建议补训点过的结果(季度、谁、质量分的哪一项、加入计划 / 这次不加、谁点的)。
     · k98_monthly  每月改进项多出来的:对应的模块、下一次记的时候问的「改善了没有」。和 kq_monthly 一行对一行。
     · KPI 规则的版本里(质量分那一块)多了两样:短板线、「5 项 → 模块」对应表 —— 只有上线后 PD / BD 存过新一版规则时才写进去。
       老代码读规则时只认它认识的字段,多的这两样读不到、也不影响算分,所以**规则的版本一行不动**。
   没有动过的:kq_monthly(改进项原来的月份、PM、一句话、谁记的)、质量分 / 季度分 / 季度评估、关卡、级别。
   留着不动的(它们就是平台原来的数据,老代码认得):
     · 点「加入计划」、改进项选了模块时给人开的管理模块(tr_mod_open)——回退后照样在他那里;
     · 排进个人计划的那几项(tr_plan_item 里普通的「管理模块」一项)——回退后照样在计划里,只是没有「来自 KPI / 来自改进项」那个标记。
     这些在报告里逐条列出来;不想要的,回退后在个人计划里像平常一样去掉、在模块那里关掉。
   退回去以后:KPI 看板和成长档案里没有「建议补训」;改进项回到只有一句话(没有模块、没有「改善了没有」);个人计划里没有「改进项」那一行。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req098-rollback-<时间>.db;把这 2 张表导出到 data\migrations\098-kpi-rollback-<时间>.json;
              删掉这 2 张表;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req098-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { TABLES_098, rollback098 } from '../src/server/kpi098store.ts';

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
const ITEM: Record<string, string> = { gate: '闸门准时率', pmRounds: '修改轮数(PM 原因)', recover: '修改费回收率', process: '流程执行', sz: '深圳组长评分' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-098 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const present = TABLES_098.filter(hasT);
  const dry = rollback098(d, false);
  const nothing = !present.length;
  type F = { quarter: string; pm: string; item: string; action: string; mods: string; plan: number | null; week: number | null; by: string; at: number };
  type X = { month: string; pm: string; mod: string; how: string; result: string; result_by: string; by: string; at: number };
  const fixes = (hasT('k98_fix') ? d.prepare('SELECT * FROM k98_fix ORDER BY quarter, pm, id').all() : []) as F[];
  const xs = (hasT('k98_monthly') ? d.prepare('SELECT * FROM k98_monthly ORDER BY month, pm').all() : []) as X[];
  const monthlyN = hasT('kq_monthly') ? (d.prepare('SELECT COUNT(*) n FROM kq_monthly').get() as { n: number }).n : -1;
  const lines = [
    `- 建议补训点过的结果(k98_fix):${hasT('k98_fix') ? `${fixes.length} 条(加入计划 ${fixes.filter((f) => f.action === 'add').length}、这次不加 ${fixes.filter((f) => f.action === 'skip').length})` : '没有这张表'}`,
    `- 改进项多出来的(k98_monthly):${hasT('k98_monthly') ? `${xs.length} 行(选了模块 ${xs.filter((x) => x.mod).length}、记了「改善了没有」${xs.filter((x) => x.result).length})` : '没有这张表'}`,
    `- 改进项原来的那张表(kq_monthly):${monthlyN < 0 ? '没有这张表' : `${monthlyN} 行 —— 一行不删、不改`}`,
    `- 留在原处的(开着的模块、个人计划里已经排的管理模块):${dry.planItems.length} 项${dry.planItems.length ? `(${dry.planItems.map((x) => `${x.pm} ${x.mod}`).join('、')})` : ''}`,
    '- KPI 规则的版本、质量分、季度分、季度评估、关卡、级别:不动',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req098-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req098-rollback-${stamp}.db`);
  await d.backup(backup);
  const dump: Record<string, unknown> = { at: now.toISOString(), db: DB, kept: dry.planItems };
  for (const t of TABLES_098) dump[t] = hasT(t) ? d.prepare(`SELECT * FROM ${t}`).all() : null;
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `098-kpi-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  rollback098(d, true);
  const after = hasT('kq_monthly') ? (d.prepare('SELECT COUNT(*) n FROM kq_monthly').get() as { n: number }).n : -1;
  d.close();
  const report = path.join(out, `098-kpi-rollback-${stamp}.md`);
  const mods = (raw: string) => { try { return (JSON.parse(raw) as { id: string; how: string }[]).map((m) => `${m.id}(${({ added: '排进计划', inplan: '本来就在计划里', queued: '待补训', passed: '已过关没加', off: '停用没加' } as Record<string, string>)[m.how] || m.how})`).join('、') || '—'; } catch { return '—'; } };
  fs.writeFileSync(report, [
    `# REQ-098 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(两张表的全部内容):${json}`, '', ...lines, '',
    `- 回退后改进项原来的表(kq_monthly):${after} 行(回退前 ${monthlyN} 行)${after === monthlyN ? ' ✓ 一行没少' : ' ✗ 行数不一样,请用备份核对'}`, '',
    '## 回退前:建议补训点过的', '',
    '| 季度 | 谁 | 质量分的项 | 怎么定的 | 模块 | 计划第几周 | 谁点的 | 哪天 |', '|---|---|---|---|---|---|---|---|',
    ...fixes.map((f) => `| ${f.quarter} | ${f.pm} | ${ITEM[f.item] || f.item} | ${f.action === 'add' ? '加入计划' : '这次不加'} | ${f.action === 'add' ? mods(f.mods) : '—'} | ${f.week ?? '—'} | ${f.by} | ${day(f.at)} |`),
    ...(fixes.length ? [] : ['| (没有) | | | | | | | |']), '',
    '## 回退前:改进项对应的模块、改善了没有', '',
    '| 月份 | 谁 | 对应的模块 | 改善了没有 | 谁选的 |', '|---|---|---|---|---|',
    ...xs.map((x) => `| ${x.month} | ${x.pm} | ${x.mod || '—'} | ${x.result === 'yes' ? '改善了' : x.result === 'no' ? '还没有' : '—'} | ${x.result_by || x.by || '—'} |`),
    ...(xs.length ? [] : ['| (没有) | | | | |']), '',
    '## 留在原处的(开着的模块、个人计划里的管理模块)', '',
    '| 谁 | 模块 | 从哪里来 | 计划第几周 |', '|---|---|---|---|',
    ...dry.planItems.map((x) => `| ${x.pm} | ${x.mod} | ${x.from} | ${x.week ?? '—'} |`),
    ...(dry.planItems.length ? [] : ['| (没有) | | | |']), '',
    '退回去以后:KPI 看板和成长档案里没有「建议补训」;改进项回到只有一句话;个人计划里没有「改进项」那一行,上面这些模块照样在计划 / 模块里,只是没有来源标记。',
    '以后再升级到 REQ-098:两张表会重新建成空的(这个季度仍低于短板线的项会重新出现建议);回退前点过的记录不会自动回来(在上面的 JSON 和备份里)。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:改进项原来的表 ${after} 行(回退前 ${monthlyN} 行)。现在可以退代码、再启动。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
