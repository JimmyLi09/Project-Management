/* ===== REQ-091 回退:去掉模块库加的东西,课程编号改回原来的 =====
   什么时候用:REQ-091 上线后要把**代码**退回去(退到 REQ-090)。
   REQ-091 加了什么(只加,没有改旧数据):
     · 3 张新表:tr_mod_open(给谁开了哪个管理模块)、tr_mod_check(过关检查的每一次记录)、tr_mod_waive(出关前提「算满足 / 按实际算」的记录);
     · tr_config 里一行 mods(管理模块的定义,PD / BD 改过才有这一行);
     · meta 里 3 个记号(mig.req091.grand / courses / coursesPrev)。
   升级时改过一处显示用的值:tr_config 里 courses 这一行,7 门课程的编号从 M1 – M6、PS 改成了 S1 – S7(只改正好还是旧编号的;
     课程的 id、课次、学员名单都没有动;原来那一行的值存在 meta 的 mig.req091.coursesPrev)。
   没有动过的:原来 3 个必修模块的打分记录(tr_assess 里 mod.m1 / mod.m2 / mod.m3)、课程的点名(tr_attend)和考核记录、
     每个人的关卡、级别、试用期状态。所以退回去以后「3 个必修模块通过」这一条按原来的打分记录照算。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req091-rollback-<时间>.db;把 3 张新表、mods 那一行、3 个记号的内容导出到
              data\migrations\091-modules-rollback-<时间>.json(过关检查的记录退回去以后页面上看不到了,留在这个文件和备份里);
              课程编号改回去(只改现在正好是新编号的);删掉 mods 那一行、3 张新表、3 个记号;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req091-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MIG_091_COURSES, MIG_091_COURSES_PREV, MIG_091_GRAND, MODS_CFG_KEY, rollback091 } from '../src/server/mods091.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const TABLES = ['tr_mod_open', 'tr_mod_check', 'tr_mod_waive'];

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  console.log(`REQ-091 回退 · 数据库 ${DB}`);
  if (!has('tr_config') || !has('meta')) { d.close(); console.log('- 没有培训配置表(没装过 REQ-062):没有要回退的。'); return; }
  const meta = (k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
  const dry = rollback091(d, false);
  const n = (t: string) => (dry.counts[t] < 0 ? '没有这张表' : `${dry.counts[t]} 条`);
  const nothing = !dry.courses.length && !dry.modsRow && !dry.marks.length && TABLES.every((t) => dry.counts[t] < 0);
  const lines = [
    `- 课程编号:${dry.courses.length ? `${apply ? '已改回' : '--apply 时改回'} ${dry.courses.map((c) => `${c.from} → ${c.to}`).join('、')}` : '已经是原来的(或者被 PD / BD 改成了别的),不用改'}`,
    `- 管理模块的定义(tr_config 的 mods 这一行):${dry.modsRow ? (apply ? '已删' : '--apply 时删掉') : '没有这一行(PD / BD 没改过,用的是出厂内容)'}`,
    `- 给谁开了哪个模块(tr_mod_open):${n('tr_mod_open')};过关检查记录(tr_mod_check):${n('tr_mod_check')};算满足 / 按实际算(tr_mod_waive):${n('tr_mod_waive')} —— ${apply ? '已导出到 JSON,表已删' : '--apply 时先导出到 JSON 再删表'}`,
    `- 升级记号:${dry.marks.length ? dry.marks.join('、') : '没有(没装过 REQ-091,或者已经回退过)'}`,
    '- 原来 3 个必修模块的打分记录、课程的课次 / 学员名单 / 点名 / 考核记录、每个人的关卡 / 级别 / 试用期状态:不动',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req091-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req091-rollback-${stamp}.db`);
  await d.backup(backup);
  /* 先把要删的东西导出来 */
  const dump: Record<string, unknown> = { at: now.toISOString(), db: DB, courses: dry.courses };
  for (const t of TABLES) dump[t] = has(t) ? d.prepare(`SELECT * FROM ${t}`).all() : null;
  dump.mods = (d.prepare('SELECT value, updated_at, updated_by FROM tr_config WHERE key = ?').get(MODS_CFG_KEY) as unknown) || null;
  dump.coursesBefore = (d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string } | undefined)?.value || null;
  dump.meta = { [MIG_091_GRAND]: meta(MIG_091_GRAND), [MIG_091_COURSES]: meta(MIG_091_COURSES), [MIG_091_COURSES_PREV]: meta(MIG_091_COURSES_PREV) };
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `091-modules-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  const done = rollback091(d, true);
  dump.coursesAfter = (d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string } | undefined)?.value || null;
  d.close();
  fs.writeFileSync(json, JSON.stringify(dump, null, 1));
  const report = path.join(out, `091-modules-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-091 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(3 张表的全部内容、mods 那一行、课程清单回退前 / 后的整行、升级记号):${json}`, '', ...lines, '',
    '| 课程 id | 回退前的编号 | 回退后的编号 |', '|---|---|---|', ...done.courses.map((c) => `| ${c.id} | ${c.from} | ${c.to} |`), ...(done.courses.length ? [] : ['| (没有) | | |']), '',
    '退回去以后:出关考核的前提又是「3 个必修模块通过」,按原来的打分记录算;过关检查、开模块、算满足这些记录页面上不再显示(在上面的 JSON 和备份里)。',
    '以后再升级到 REQ-091:会重新做一次升级时的两件事(已通过 3 个必修模块的人默认算满足、课程编号改成 S1 – S7);回退前记的过关检查不会自动回来。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
