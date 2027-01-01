/* ===== REQ-107 回退:工程师的成长路径、题库、转正 =====
   什么时候用:REQ-107 上线后要把**代码**退回去(退到 REQ-106),又不想用更新前的快照覆盖数据库。
   REQ-107 只加了(没有改任何旧数据):
     · 3 张表:ep_place(定级结果)、ep_dirs(每个人选的技术方向)、ep_rec(每一步的记录:自评、提交、签核、测验、跳过 / 算通过);
     · 1 行配置(PD / BD 改过才有):tr_config 的 engpath(「工程师路径」每一步的文字、建议时间、每个方向挂的文档、及格线);
     · 工程师题库:tr_quiz 里 key 以 eng. 开头的那几份(和它们在 tr_quiz_bak 里的备份);
     · meta 里 1 个记号(mig.req107 = 升级报告写过了)。
   没有动过的:PM 路径的所有表(关卡、评估、过关、业务路径、入职定级、出关考核)—— 一行没改。
   只退代码也能跑:旧代码不读这 3 张表和这一行配置;eng. 开头的题库旧代码也不认,留在库里不碍事。
   退回去以后:工程师线上的新人回到 PM 的关卡(和 REQ-107 上线前一样,他们以前在 PM 路径上的记录一直在)。
   回退**不动**的(旧版本本来就认,动了反而丢东西),脚本会列出来:
     · 定级时设的职位级别(在用户表里);· 工程师能力矩阵里来源是「关卡」的级别和记录(REQ-106 的表);
     · 已经转正的状态(tr_probation);· 定级时排出来的个人计划(里面工程师的关,旧版本显示成「已经不存在」,可以在计划里删掉那几格)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req107-rollback-<时间>.db,把上面这些导出到 data\migrations\107-engineer-path-rollback-<时间>.json,然后删掉,写一份报告。
              **路径上已经有记录、或者题库里已经有题时停下**(删了就没有了),列出是谁的、哪几份,不改库。
     --apply --force:有内容也删(JSON 里有一份)。只有确定不再升级回 REQ-107、或者这些内容不要了才用。
   以后再升级到 REQ-107:启动时重新建这 3 张空表;原来的记录要对着 JSON 重新来(题库可以重新上传 Excel)。
   用法:pm2 stop audax → scripts\req107-rollback.bat [--apply] [--force] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { rollback107 } from '../src/server/path107.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const force = args.includes('--force');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-107 回退 · 数据库 ${DB}`);
  const dry = rollback107(d, { apply: false, force });
  const full = dry.banks.filter((b) => b.n > 0);
  const lines = [
    `- 工程师路径的表:${dry.tables.length ? dry.tables.map((t) => `${t.name} ${t.rows} 行`).join('、') : '没有(这个库没升级过 REQ-107,或者已经回退过)'}`,
    `- 「工程师路径」的设置(tr_config 的 engpath):${dry.cfg == null ? '没有改过(出厂的附录 D),没有这一行' : '改过,有这一行'}`,
    `- 工程师题库:${dry.banks.length ? dry.banks.map((b) => `${b.key} ${b.n} 题`).join('、') : '一份都没有存过'}`,
    `- 路径上有记录的人:${dry.people.length} 个`,
    ...dry.people.map((p) => `  · ${p.user} —— 定级结果 ${p.place} 条、选的方向 ${p.dirs} 个、每一步的记录 ${p.recs} 条`),
    '- 回退不动的(留在库里,旧版本照常用):',
    `  · 定级时设的职位级别:${dry.kept.placed.length ? dry.kept.placed.map((x) => `${x.user} → ${x.level}`).join('、') : '没有'}`,
    `  · 走工程师路径转正的人:${dry.kept.confirmed.length ? dry.kept.confirmed.join('、') : '没有'}`,
    `  · 排了工程师关卡的个人计划:${dry.kept.plans.length ? dry.kept.plans.map((x) => `${x.user}(计划 ${x.plan},${x.status})`).join('、') : '没有'}${dry.kept.plans.length ? ' —— 旧版本里这几格显示成「已经不存在」,可以删掉' : ''}`,
    '  · 工程师能力矩阵里来源是「关卡」的级别和记录(REQ-106 的表)',
    '- PM 路径的表、用户表、别的配置、别的题库 —— 一个字不改',
  ];
  lines.forEach((l) => console.log(l));
  console.log('');
  if (!dry.ran) { d.close(); console.log('没有要回退的。'); return; }
  if (dry.blocked) {
    d.close();
    console.log(`停下:${dry.people.length ? `工程师路径上有 ${dry.people.length} 个人的记录` : ''}${dry.people.length && full.length ? ',' : ''}${full.length ? `工程师题库里有 ${full.length} 份有题` : ''}(见上面),删了就没有了 —— 没有改库。`);
    console.log('只退代码也能跑(旧代码不读这几张表)。确定这些内容不要了:scripts\\req107-rollback.bat --apply --force(会先备份并导出一份 JSON)');
    process.exit(apply ? 1 : 0);
  }
  if (!apply) { d.close(); console.log(`这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req107-rollback.bat --apply${force ? ' --force' : ''}`); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req107-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `107-engineer-path-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, force, config: dry.cfg, kept: dry.kept, tables: dry.dump }, null, 1));
  /* 回退前后要一样的东西:PM 路径的表、用户表、别的配置、别的题库、工程师能力矩阵 */
  const has = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
  const all = (t: string, order: string) => (has.has(t) ? d.prepare(`SELECT * FROM ${t} ORDER BY ${order}`).all() : []);
  const rest = () => JSON.stringify([
    all('tr_marks', 'user, key'), all('tr_assess', 'id'), all('tr_passes', 'user, key'), all('tr_tracks', 'user, biz'), all('tr_placement', 'user'),
    all('tr_probation', 'user'), all('tr_plan', 'id'), all('tr_plan_item', 'id'), all('eng_levels', 'user, dir'), all('eng_log', 'id'),
    d.prepare('SELECT name, role, pm_level, mentor, novice_start FROM users ORDER BY id').all(),
    d.prepare("SELECT key, value FROM tr_config WHERE key <> 'engpath' ORDER BY key").all(),
    d.prepare("SELECT key, questions, pass_score FROM tr_quiz WHERE key NOT LIKE 'eng.%' ORDER BY key").all(),
  ]);
  const before = rest();
  const done = rollback107(d, { apply: true, force });
  const same = rest() === before;
  d.close();
  const report = path.join(out, `107-engineer-path-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-107 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前这 3 张表、设置、工程师题库的内容):${json}`, '', ...lines, '',
    `- 删掉了 ${done.tables.length} 张表${done.cfg != null ? '、改过的设置' : ''}${done.banks.length ? `、${done.banks.length} 份工程师题库` : ''}${force && (done.people.length || full.length) ? `(--force:含 ${done.people.length} 个人的记录、${full.length} 份有题的题库,JSON 里有一份)` : ''}`,
    `- PM 路径的表、用户表、别的配置、别的题库、工程师能力矩阵 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '退回去以后:工程师线上的新人回到 PM 的关卡(他们以前在 PM 路径上的记录一直在);成长档案里没有工程师的关 E0 – E3 和转正。',
    '以后再升级到 REQ-107:启动时重新建这 3 张空表;原来的记录要对着 JSON 重新来,题库可以重新上传 Excel。', '',
  ].join('\n'));
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:删掉 ${done.tables.length} 张表${same ? ';PM 路径的表、用户表、别的配置和题库一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
