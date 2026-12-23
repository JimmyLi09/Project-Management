/* ===== REQ-097 回退:去掉知识库「谁读过 / 改版提醒重读」加的 1 张表、3 个字段、1 行设置 =====
   什么时候用:REQ-097 上线后要把**代码**退回去(退到 REQ-096)。
   REQ-097 加了什么(只加,没有改任何旧数据,升级时也没有替任何人做任何事):
     · kb_reads(谁打开过哪篇文档)多了 2 个字段:ver(最近一次打开时文档是第几版)、last_at(最近一次打开的时间)。
       原来的 at(第一次打开的时间)REQ-097 上线后照旧只在第一次写、之后不动 —— 所以去掉这 2 个字段以后,
       这张表就是老代码会记成的样子。**kb_reads 的行一行不删。**
     · coach_cards(情境卡)多了 1 个字段:doc_id(这张卡挂的那篇知识库文档)。
     · 1 张新表 kb_reread(改版时勾了「提醒大家重读」发出去的提醒:发给谁、哪篇、第几版、谁改的、本人看过没有)。
     · app_settings 里可能多了一行 kbMethodOrder097(「项目管理工作法」文档的顺序;PD / BD 没排过就没有这一行)。
   没有动过的:知识库的文档、历史版本、附件、业务 × 板块的归类;关卡、级别、模块、个人计划、KPI。
   退回去以后:知识库回到一个标签(没有「项目管理工作法」那个标签 —— 那些文档还在「总览 / 通用 › G 员工培训」里);
     文档右边没有「关联」那一栏;没有「请重读」的提醒;培训里「打开过才能勾」照旧(读过任何一版都算打开过)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req097-rollback-<时间>.db;把提醒表、kb_reads 里那 2 个字段的内容、情境卡挂的文档、
              工作法文档的顺序导出到 data\migrations\097-kb-rollback-<时间>.json;删掉那张表、3 个字段和那一行设置;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req097-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CARD_COL_097, ORDER_KEY_097, READ_COLS_097, TABLES_097, rollback097 } from '../src/server/kb097store.ts';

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
  console.log(`REQ-097 回退 · 数据库 ${DB}`);
  const dry = rollback097(d, false);
  const nothing = dry.reread < 0 && !dry.readCols.length && !dry.cardCol && !dry.order;
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  type Rr = { user: string; doc_id: string; ver: number; at: number; by: string; seen_at: number | null };
  const reread = (dry.reread > 0 ? d.prepare('SELECT user, doc_id, ver, at, by, seen_at FROM kb_reread ORDER BY at, user').all() : []) as Rr[];
  const titles: Record<string, string> = hasT('kb_docs') ? Object.fromEntries((d.prepare('SELECT id, title FROM kb_docs').all() as { id: string; title: string }[]).map((r) => [r.id, r.title])) : {};
  const readsExtra = (dry.readCols.length === READ_COLS_097.length
    ? d.prepare('SELECT user, doc_id, at, ver, last_at FROM kb_reads WHERE ver IS NOT NULL OR last_at IS NOT NULL ORDER BY user, doc_id').all() : []) as { user: string; doc_id: string; at: number; ver: number | null; last_at: number | null }[];
  const cardDocs = (dry.cardCol ? d.prepare("SELECT id, seq, situation, doc_id FROM coach_cards WHERE doc_id <> '' ORDER BY seq").all() : []) as { id: string; seq: number; situation: string; doc_id: string }[];
  const orderRow = dry.order ? (d.prepare('SELECT value FROM app_settings WHERE key = ?').get(ORDER_KEY_097) as { value: string }) : null;
  let order: string[] = [];
  try { order = orderRow ? JSON.parse(orderRow.value) : []; } catch { order = []; }
  const open = reread.filter((r) => r.seen_at == null);
  const lines = [
    `- 阅读记录(kb_reads):${dry.reads < 0 ? '没有这张表' : `${dry.reads} 行 —— 一行不删`};多出来的字段:${dry.readCols.length ? dry.readCols.join('、') : '没有'}${dry.readCols.length ? `(记了版本号的 ${dry.readsVer} 行)` : ''}`,
    `- 提醒重读(kb_reread):${dry.reread < 0 ? '没有这张表' : `${dry.reread} 条,其中还没看的 ${open.length} 条`}${open.length ? `(${open.map((r) => `${r.user}《${titles[r.doc_id] || r.doc_id}》`).join('、')})` : ''}`,
    `- 情境卡挂的文档(coach_cards.${CARD_COL_097}):${dry.cardCol ? `${dry.cardDocs} 张卡挂了文档` : '没有这个字段'}${cardDocs.length ? `(${cardDocs.map((c) => `第 ${c.seq} 张 →《${titles[c.doc_id] || c.doc_id}》`).join('、')})` : ''}`,
    `- 工作法文档的顺序(app_settings.${ORDER_KEY_097}):${dry.order ? `有(${order.map((id) => titles[id] || id).join(' → ') || '空'})` : '没有(PD / BD 没排过)'}`,
    '- 知识库的文档、历史版本、附件、归类;关卡、级别、模块、个人计划、KPI:不动',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req097-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req097-rollback-${stamp}.db`);
  await d.backup(backup);
  const dump: Record<string, unknown> = { at: now.toISOString(), db: DB };
  for (const t of TABLES_097) dump[t] = hasT(t) ? d.prepare(`SELECT * FROM ${t}`).all() : null;
  dump.kb_reads_extra = readsExtra;
  dump.coach_cards_doc = cardDocs;
  dump.order = orderRow;
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `097-kb-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  const before = dry.reads;
  rollback097(d, true);
  const after = hasT('kb_reads') ? (d.prepare('SELECT COUNT(*) n FROM kb_reads').get() as { n: number }).n : -1;
  d.close();
  const report = path.join(out, `097-kb-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-097 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(提醒表、阅读记录多出来的 2 个字段、情境卡挂的文档、工作法文档的顺序):${json}`, '', ...lines, '',
    `- 回退后阅读记录(kb_reads):${after} 行(回退前 ${before} 行)${after === before ? ' ✓ 一行没少' : ' ✗ 行数不一样,请用备份核对'}`, '',
    '## 回退前:还没看的「请重读」提醒', '',
    '| 发给谁 | 文档 | 第几版 | 谁改的 | 哪天 |', '|---|---|---|---|---|',
    ...open.map((r) => `| ${r.user} | ${titles[r.doc_id] || r.doc_id} | ${r.ver} | ${r.by} | ${day(r.at)} |`),
    ...(open.length ? [] : ['| (没有) | | | | |']), '',
    '## 回退前:情境卡挂的文档', '',
    '| 第几张 | 情况 | 挂的文档 |', '|---|---|---|',
    ...cardDocs.map((c) => `| ${c.seq} | ${c.situation.replace(/\|/g, '/')} | ${titles[c.doc_id] || c.doc_id} |`),
    ...(cardDocs.length ? [] : ['| (没有) | | |']), '',
    '退回去以后:知识库回到一个标签;文档右边没有「关联」那一栏;「请重读」的提醒不再显示(内容在上面的 JSON 和备份里)。',
    '阅读记录一行没删:谁、哪篇、第一次打开的时间都在 —— 培训里「打开过才能勾」照旧。',
    '以后再升级到 REQ-097:字段和表会重新建成空的(老记录没有版本号,按「打开的时间」和「这一版存的时间」比);回退前的提醒不会自动回来。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:阅读记录 ${after} 行(回退前 ${before} 行)。现在可以退代码、再启动。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
