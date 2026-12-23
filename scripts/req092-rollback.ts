/* ===== REQ-092 回退:去掉个人计划的 3 张表 =====
   什么时候用:REQ-092 上线后要把**代码**退回去(退到 REQ-091)。
   REQ-092 加了什么(只加,没有改任何旧数据,升级时也没有替任何人建计划):
     · 3 张新表:tr_plan(一个人一份计划:从哪个周一开始、共几周、草稿 / 进行中 / 结束)、
                tr_plan_item(计划里的每一项:哪一关 / 哪个模块 / 哪门技能模块 / 出关考核,排在第几周)、
                tr_plan_log(每一次改动:谁、什么时候、改了什么)。
   没有动过的:关卡、级别、管理模块、技能模块(课程)、额外培训内容、试用期状态、规则设置里那个周数(原来叫「新人期共几周」,
     现在页面上叫「没有个人计划时的默认学习期」,存的是同一个数)。
   定稿时顺手做的两件事(给他开计划里的模块、把他加进计划里的技能模块的名单)写在 REQ-091 的表和课程名单里,
     和手动开模块 / 加名单是同一份数据 —— 回退**不撤销**它们(报告里会列出来是哪几条,要撤销的话在页面上手动取消)。
   退回去以后:每个新人的学习期回到统一的那个周数(出厂 12 周),从入职那天起算;关卡的建议完成时间回到「建议第 N 天」;
     个人计划页面上不再显示(内容在导出的 JSON 和备份里)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req092-rollback-<时间>.db;把 3 张表的全部内容导出到
              data\migrations\092-plan-rollback-<时间>.json;删掉 3 张表;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req092-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { TABLES_092, rollback092 } from '../src/server/plan092.ts';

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
  console.log(`REQ-092 回退 · 数据库 ${DB}`);
  const dry = rollback092(d, false);
  const nothing = TABLES_092.every((t) => dry.counts[t] < 0);
  const n = (t: string) => (dry.counts[t] < 0 ? '没有这张表' : `${dry.counts[t]} 条`);
  const st = dry.byStatus;
  type P = { id: number; user: string; status: string; start: number; weeks: number; created_by: string; final_by: string; final_at: number | null; ended_at: number | null; end_reason: string };
  const plans = (dry.counts.tr_plan > 0 ? d.prepare('SELECT * FROM tr_plan ORDER BY id').all() : []) as P[];
  const live = plans.filter((p) => p.status === 'active');
  /* 定稿时(或定稿后加项时)顺手开的模块 / 加的名单:改动记录里写着 */
  const side = (dry.counts.tr_plan_log > 0 ? d.prepare("SELECT l.at, l.by, l.zh, p.user FROM tr_plan_log l JOIN tr_plan p ON p.id = l.plan WHERE l.zh LIKE '%开了模块%' OR l.zh LIKE '%的名单%' ORDER BY l.id").all() : []) as { at: number; by: string; zh: string; user: string }[];
  const lines = [
    `- 个人计划(tr_plan):${n('tr_plan')}${dry.counts.tr_plan > 0 ? `(进行中 ${st.active || 0}、草稿 ${st.draft || 0}、已结束 ${st.ended || 0}、放弃的草稿 ${st.dropped || 0})` : ''};计划里的项(tr_plan_item):${n('tr_plan_item')};改动记录(tr_plan_log):${n('tr_plan_log')} —— ${nothing ? '没有要回退的' : apply ? '已导出到 JSON,表已删' : '--apply 时先导出到 JSON 再删表'}`,
    `- 现在有定稿计划、学习期按计划算的人:${live.length ? live.map((p) => `${p.user}(${day(p.start)} 起 ${p.weeks} 周)`).join('、') : '没有'}${live.length ? ' —— 退回去以后按统一的周数、从入职那天起算,「学习期到了还没出关」的提醒时间会跟着变' : ''}`,
    `- 定稿时顺手开的模块 / 加的技能模块名单:${side.length ? `${side.length} 次(不撤销;见报告)` : '没有'}`,
    '- 关卡、级别、管理模块的过关记录、技能模块的名单 / 点名 / 考核、额外培训内容、试用期状态、规则设置里的默认学习期:不动',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req092-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req092-rollback-${stamp}.db`);
  await d.backup(backup);
  const dump: Record<string, unknown> = { at: now.toISOString(), db: DB };
  for (const t of TABLES_092) dump[t] = dry.counts[t] >= 0 ? d.prepare(`SELECT * FROM ${t}`).all() : null;
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `092-plan-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  rollback092(d, true);
  d.close();
  const report = path.join(out, `092-plan-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-092 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(3 张表的全部内容):${json}`, '', ...lines, '',
    '## 回退前的计划', '',
    '| 编号 | 谁 | 状态 | 第 1 周的周一 | 共几周 | 谁建的 | 谁定稿 | 结束 |', '|---|---|---|---|---|---|---|---|',
    ...plans.map((p) => `| ${p.id} | ${p.user} | ${({ draft: '草稿', active: '进行中', ended: '已结束', dropped: '放弃的草稿' } as Record<string, string>)[p.status] || p.status} | ${day(p.start)} | ${p.weeks} | ${p.created_by} | ${p.final_by || '—'} | ${p.ended_at ? `${day(p.ended_at)} ${p.end_reason}` : '—'} |`),
    ...(plans.length ? [] : ['| (没有) | | | | | | | |']), '',
    '## 定稿时顺手开的模块 / 加的名单(没有撤销;要撤销请在「待我评估 → 选人 → 管理模块」和「技能模块」页上手动取消)', '',
    ...(side.length ? side.map((x) => `- ${day(x.at)} ${x.by} · ${x.user}:${x.zh}`) : ['- 没有']), '',
    '退回去以后:每个新人的学习期回到规则设置里统一的周数,从入职那天起算;关卡的建议完成时间回到「建议第 N 天」;个人计划页面上不再显示。',
    '以后再升级到 REQ-092:表会重新建成空的,回退前的计划不会自动回来(在上面的 JSON 和备份里)。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
