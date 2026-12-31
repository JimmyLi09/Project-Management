/* ===== REQ-106 回退:工程师能力矩阵(技术方向 × 动作) =====
   什么时候用:REQ-106 上线后要把**代码**退回去(退到 REQ-105),又不想用更新前的快照覆盖数据库。
   REQ-106 只加了(没有改任何旧数据):
     · 5 张表:eng_levels(每人每个技术方向的级别)、eng_log(改级别的记录)、eng_acts(6 个动作的等级)、eng_act_log(点动作的记录)、eng_reqs(带教人的升级申请);
     · 2 行配置(PD / BD 改过才有):tr_config 的 engdirs(技术方向清单)、app_settings 的 rules106(6 个动作的文字和升级建议的条件)。
   没有动过的:PM 的能力矩阵(skill_levels 等)、用户表、职位清单、晋级条件、KPI —— 一个字没改。
   只退代码也能跑:旧代码不读这 5 张表和 2 行配置,留在库里不碍事。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req106-rollback-<时间>.db,把这 5 张表和 2 行配置导出到 data\migrations\106-eng-matrix-rollback-<时间>.json,
              然后删掉它们,写一份报告。
              **表里有内容时停下**(PD / BD 填的级别、带教人点的动作明细、升级申请 —— 删了就没有了),列出是谁的,不改库。
     --apply --force:有内容也删(JSON 里有一份)。只有确定不再升级回 REQ-106、或者这些内容不要了才用。
   以后再升级到 REQ-106:启动时会重新建这 5 张空表;原来的级别要 PD / BD 重新初始化(或者从 JSON 里对着填)。
   用法:pm2 stop audax → scripts\req106-rollback.bat [--apply] [--force] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { rollback106 } from '../src/server/eng106.ts';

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
  console.log(`REQ-106 回退 · 数据库 ${DB}`);
  const dry = rollback106(d, { apply: false, force });
  const lines = [
    `- 工程师能力矩阵的表:${dry.tables.length ? dry.tables.map((t) => `${t.name} ${t.rows} 行`).join('、') : '没有(这个库没升级过 REQ-106,或者已经回退过)'}`,
    `- 技术方向清单(tr_config 的 engdirs):${dry.cfg.dirs == null ? '没有改过(出厂 4 个),没有这一行' : '改过,有这一行'}`,
    `- 6 个动作和升级建议的条件(app_settings 的 rules106):${dry.cfg.rules == null ? '没有改过(出厂值),没有这一行' : '改过,有这一行'}`,
    `- 有内容的人:${dry.people.length} 个`,
    ...dry.people.map((p) => `  · ${p.user} —— 级别 ${p.levels} 格、改级别的记录 ${p.log} 条、动作明细 ${p.acts} 个、升级申请 ${p.reqs} 条`),
    '- PM 的能力矩阵、用户表、职位清单、晋级条件、KPI —— 一个字不改',
  ];
  lines.forEach((l) => console.log(l));
  console.log('');
  if (!dry.ran) { d.close(); console.log('没有要回退的。'); return; }
  if (dry.blocked) {
    d.close();
    console.log(`停下:工程师能力矩阵里有 ${dry.people.length} 个人的内容(见上面),删了就没有了 —— 没有改库。`);
    console.log('只退代码也能跑(旧代码不读这几张表)。确定这些内容不要了:scripts\\req106-rollback.bat --apply --force(会先备份并导出一份 JSON)');
    process.exit(apply ? 1 : 0);
  }
  if (!apply) { d.close(); console.log(`这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req106-rollback.bat --apply${force ? ' --force' : ''}`); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req106-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `106-eng-matrix-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, force, config: dry.cfg, tables: dry.dump }, null, 1));
  /* 回退前后要一样的东西:PM 的能力矩阵、用户表、别的配置 */
  const rest = () => JSON.stringify([
    d.prepare('SELECT * FROM skill_levels ORDER BY user, biz').all(),
    d.prepare('SELECT name, role, pm_level, mentor FROM users ORDER BY id').all(),
    d.prepare("SELECT key, value FROM tr_config WHERE key <> 'engdirs' ORDER BY key").all(),
    d.prepare("SELECT key, value FROM app_settings WHERE key <> 'rules106' ORDER BY key").all(),
  ]);
  const before = rest();
  const done = rollback106(d, { apply: true, force });
  const same = rest() === before;
  d.close();
  const report = path.join(out, `106-eng-matrix-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-106 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前这 5 张表和 2 行配置的内容):${json}`, '', ...lines, '',
    `- 删掉了 ${done.tables.length} 张表${done.cfg.dirs != null || done.cfg.rules != null ? '和改过的配置' : ''}${force && done.people.length ? `(--force:含 ${done.people.length} 个人的内容,JSON 里有一份)` : ''}`,
    `- PM 的能力矩阵、用户表、别的配置 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '退回去以后:能力矩阵页只有原来那一张(工程师线的人重新显示在里面,数据一直在);晋级条件里「技术方向」那几条回到由 PD / BD 手动确认。',
    '以后再升级到 REQ-106:启动时会重新建这 5 张空表;原来的级别要 PD / BD 重新初始化(或者对着 JSON 填)。', '',
  ].join('\n'));
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:删掉 ${done.tables.length} 张表${same ? ';PM 的能力矩阵、用户表、别的配置一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
