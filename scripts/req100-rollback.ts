/* ===== REQ-100 回退:去掉「管理案例题已打分 —— 本人看过没有」那张小表 =====
   什么时候用:REQ-100 上线后要把**代码**退回去(退到 REQ-099)。
   REQ-100 加了什么(只加,没有改任何旧数据,升级时也没有替任何人做任何事):
     · tr_seen100   本人看过哪一次打分(谁、哪一份作答、看到的是哪一次打的分、什么时候看的)。只用来决定「我的待办」里
                    「管理案例题已打分」那一行还出不出。
     · app_settings 里的 since100   这个功能上线的时间(上线前打的分不给本人补提醒)。
   没有动过的:案例题的作答和分数(tr_case_ans)、在职测评(tr_review)、定级结果(tr_placement)、个人计划、关卡、级别 —— 一行不删、不改。
   提醒本身是现算的,库里没有存。
   退回去以后:成长档案里没有「打分 / 填结果 / 看打分」按钮,我的待办、总览、铃铛里没有管理案例题的提醒;
               打分、填结果仍然可以在「培训管理 › 待我评估 / 入职定级」里做(和 REQ-100 上线前一样)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req100-rollback-<时间>.db;把这张表导出到 data\migrations\100-notice-rollback-<时间>.json;
              删掉这张表和 since100;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req100-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { SEEN_TABLE_100, SINCE_KEY_100, rollback100 } from '../src/server/notice100.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const day = (ms: number | null) => { if (!ms) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-100 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const n = (t: string) => (hasT(t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1);
  const dry = rollback100(d, false);
  const keep = ['tr_case_ans', 'tr_review', 'tr_placement'];
  const before = keep.map(n);
  const scored = hasT('tr_case_ans') ? JSON.stringify(d.prepare('SELECT id, scores, total, scored_by, scored_at FROM tr_case_ans ORDER BY id').all()) : '';
  const nothing = !dry.table && !dry.since;
  const lines = [
    `- 「已打分」看过的记录(${SEEN_TABLE_100}):${dry.table ? `${dry.rows} 行` : '没有这张表'}`,
    `- 上线时间(app_settings 的 ${SINCE_KEY_100}):${dry.since ? day(dry.since) : '没有'}`,
    `- 案例题的作答和分数(tr_case_ans)${before[0] < 0 ? '没有这张表' : `${before[0]} 行`}、在职测评(tr_review)${before[1] < 0 ? '没有这张表' : `${before[1]} 行`}、定级结果(tr_placement)${before[2] < 0 ? '没有这张表' : `${before[2]} 行`} —— 一行不删、不改`,
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req100-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req100-rollback-${stamp}.db`);
  await d.backup(backup);
  const rows = dry.table ? (d.prepare(`SELECT * FROM ${SEEN_TABLE_100} ORDER BY user, ans`).all() as { user: string; ans: number; scored_at: number; at: number }[]) : [];
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `100-notice-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, since100: dry.since, [SEEN_TABLE_100]: rows }, null, 1));
  rollback100(d, true);
  const after = keep.map(n);
  const same = JSON.stringify(after) === JSON.stringify(before) && (hasT('tr_case_ans') ? JSON.stringify(d.prepare('SELECT id, scores, total, scored_by, scored_at FROM tr_case_ans ORDER BY id').all()) : '') === scored;
  d.close();
  const report = path.join(out, `100-notice-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-100 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(那张表的全部内容):${json}`, '', ...lines, '',
    `- 回退后:作答 ${after[0]} 行、在职测评 ${after[1]} 行、定级结果 ${after[2]} 行;每一份的分数、合计、谁打的 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '## 回退前:谁看过哪一次打分', '',
    '| 谁 | 哪一份作答 | 看到的那次打分 | 哪天看的 |', '|---|---|---|---|',
    ...rows.map((r) => `| ${r.user} | ${r.ans} | ${day(r.scored_at)} | ${day(r.at)} |`),
    ...(rows.length ? [] : ['| (没有) | | | |']), '',
    '退回去以后:成长档案里没有「打分 / 填结果 / 看打分」按钮;我的待办、总览、铃铛里没有管理案例题的提醒。打分、填结果仍然在「培训管理 › 待我评估 / 入职定级」里做。',
    '以后再升级到 REQ-100:这张表会重新建成空的、上线时间按那一天重新记(那天以前打的分不给本人补「已打分」那一行)。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:作答 ${after[0]} 行(回退前 ${before[0]} 行)${same ? ',分数一个没变' : ' —— 和回退前不一样,请用备份核对'}。现在可以退代码、再启动。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
