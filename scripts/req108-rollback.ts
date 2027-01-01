/* ===== REQ-108 回退:「PM 的内容,工程师要不要做」勾选表 =====
   什么时候用:REQ-108 上线后要把**代码**退回去(退到 REQ-107),又不想用更新前的快照覆盖数据库。
   REQ-108 只加了(没有改任何旧数据):
     · 1 张表:ep_pick_log(勾选表的改动记录:哪一项、开还是关、谁、哪天);
     · 1 行配置(PD / BD 改过勾选表才有):tr_config 的 engpicks(只存和出厂不一样的那几项)。
   只退代码也能跑:旧代码不读这张表和这一行配置。
   退回去以后:工程师的路径里没有「PD 另外勾选的 PM 内容」这一块,成长档案回到 REQ-107 的样子;
     职位级别在工程师线上、账号角色是 PM 的人,回到「新加坡 PM 团队」的团队培训名单里(REQ-107 的样子)。
   回退**不动**的:工程师照着勾选表做过的 PM 内容 —— 关 1、业务的「了解」、管理模块的过关检查、PM 的出关考核、
     SOP 基础摸底测验、管理案例题、管理行为分、每周带教、团队培训的出席 —— 都记在 PM 原来的表里,一行不删;
     旧版本在成长档案的「PM 路径上的历史记录」里照常看得到;PM 能力矩阵里因为过了「了解」升上去的级别也留着。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req108-rollback-<时间>.db,把这张表和这一行配置导出到 data\migrations\108-engineer-picks-rollback-<时间>.json,然后删掉,写一份报告。
              **勾选表改过(现在和出厂不一样、或者有改动记录)时停下**(删了就回到出厂的两项,改动记录也没有了),列出来,不改库。
     --apply --force:改过也删(JSON 里有一份)。只有确定不再升级回 REQ-108、或者这些勾选不要了才用。
   以后再升级到 REQ-108:启动时重新建这张空表,勾选表回到出厂(只开「关 1 · SOP 基础认知」「M0」);原来勾过的要对着 JSON 重新勾。
   顺序:REQ-105 – 108 一起上线的;要全退,先跑这个(108),再跑 107、106、105 的回退。
   用法:pm2 stop audax → scripts\req108-rollback.bat [--apply] [--force] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { rollback108 } from '../src/server/picks108.ts';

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
  console.log(`REQ-108 回退 · 数据库 ${DB}`);
  const dry = rollback108(d, { apply: false, force });
  const logRows = dry.tables.reduce((n, t) => n + t.rows, 0);
  const lines = [
    `- 勾选表的改动记录:${dry.tables.length ? dry.tables.map((t) => `${t.name} ${t.rows} 行`).join('、') : '没有这张表(这个库没升级过 REQ-108,或者已经回退过)'}`,
    `- 勾选表(tr_config 的 engpicks):${dry.cfg == null ? '没有改过(出厂:只开「关 1 · SOP 基础认知」「M0」),没有这一行' : `改过,有这一行 —— 和出厂不一样的 ${dry.changed.length} 项`}`,
    ...dry.changed.map((x) => `  · ${x.key} → ${x.on ? '开' : '关'}`),
    '- 回退不动的(留在库里,旧版本照常用):工程师照着勾选表做过的 PM 内容(关 1、业务的「了解」、管理模块、出关考核、摸底测验、管理案例题、管理行为分、每周带教、团队培训的出席)',
    '- PM 路径的表、工程师路径的表、用户表、别的配置、题库 —— 一个字不改',
  ];
  lines.forEach((l) => console.log(l));
  console.log('');
  if (!dry.ran) { d.close(); console.log('没有要回退的。'); return; }
  if (dry.blocked) {
    d.close();
    console.log(`停下:${dry.changed.length ? `勾选表有 ${dry.changed.length} 项和出厂不一样` : ''}${dry.changed.length && logRows ? ',' : ''}${logRows ? `改动记录有 ${logRows} 条` : ''}(见上面),删了就没有了 —— 没有改库。`);
    console.log('只退代码也能跑(旧代码不读这张表和这一行配置)。确定这些勾选不要了:scripts\\req108-rollback.bat --apply --force(会先备份并导出一份 JSON)');
    process.exit(apply ? 1 : 0);
  }
  if (!apply) { d.close(); console.log(`这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req108-rollback.bat --apply${force ? ' --force' : ''}`); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req108-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `108-engineer-picks-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, force, config: dry.cfg, changed: dry.changed, tables: dry.dump }, null, 1));
  /* 回退前后要一样的东西:除了这张表和这一行配置以外的所有表 */
  const names = () => (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'ep_pick_log' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  const rest = () => JSON.stringify(names().map((t) => [t, t === 'tr_config' ? d.prepare("SELECT * FROM tr_config WHERE key <> 'engpicks' ORDER BY key").all() : d.prepare(`SELECT * FROM "${t}"`).all()]));
  const before = rest();
  const done = rollback108(d, { apply: true, force });
  const same = rest() === before;
  d.close();
  const report = path.join(out, `108-engineer-picks-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-108 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前勾选表和改动记录的内容):${json}`, '', ...lines, '',
    `- 删掉了 ${done.tables.length} 张表${done.cfg != null ? '、改过的勾选表' : ''}${force && (done.changed.length || logRows) ? `(--force:含 ${done.changed.length} 项和出厂不一样的勾选、${logRows} 条改动记录,JSON 里有一份)` : ''}`,
    `- 别的表(PM 路径、工程师路径、用户、配置、题库…)${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '退回去以后:工程师的路径里没有「PD 另外勾选的 PM 内容」这一块;工程师做过的 PM 内容都还在 PM 原来的表里(成长档案的「PM 路径上的历史记录」)。',
    '以后再升级到 REQ-108:启动时重新建这张空表,勾选表回到出厂;原来勾过的要对着 JSON 重新勾。', '',
  ].join('\n'));
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:删掉 ${done.tables.length} 张表${done.cfg != null ? '、1 行配置' : ''}${same ? ';别的表一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
