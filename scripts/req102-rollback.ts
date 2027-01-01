/* ===== REQ-102 回退:去掉「交接时的数量」那几份 =====
   什么时候用:REQ-102 上线后要把**代码**退回去(退到 REQ-101)。
   REQ-102 加了什么(只加,没有改任何旧数据):不加表;只在项目上加 3 个字段 ——
     · qtyLock      交接时锁的那一份(4 栏行的 Service Item / Detail / Quantity + 每份登记表)。
                    升级时给「已经交接、完成包还没批准、Job Record 有内容」的项目补锁了一次(标「上线时补锁」),
                    补了哪些记在 meta 表的 mig.req102.qtyLock 里,报告在 data\migrations\102-qty-lock-<时间>.md。
     · qtyDone      PM 提交完成包时逐行填的「实际完成」和原因(最近一次)。
     · qtyDoneLog   以前几次提交时填的。
   没有动过的:Job Record 的行和 Quantity、登记表、交接、完成包、审批、Sales 核对、项目的更新时间 —— 一个字没改。
   退回去以后:旧代码不认这 3 个字段,留在库里也不碍事;Job Record 页没有「交接时」「和交接时比」两栏,提交完成包没有「核对数量」。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req102-rollback-<时间>.db;把这 3 个字段的内容导出到 data\migrations\102-qty-lock-rollback-<时间>.json;
              去掉**没人用过的补锁**(上线时补的、之后没重新锁过、PM 也没核对过)和「已经补过」的记号;写一份报告。
              **留着并列出来**:Sales 真正提交交接时锁的、PM 核对过数量的项目 —— 这些删了就补不回来(PM 填的实际完成和原因会丢)。
     --apply --all:上面留着的也一起去掉(JSON 里有一份)。只有确定不再升级回 REQ-102 时才用。
     不动:其他所有表和配置;项目上别的字段。
   以后再升级到 REQ-102:启动时会再补锁一次(已经有 qtyLock 的项目不重复补),并再写一份上线报告。
   用法:pm2 stop audax → scripts\req102-rollback.bat [--apply] [--all] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FIELDS_102, MIG_102, rollback102, type Rb102Row } from '../src/server/qty102.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const all = args.includes('--all');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const WHY: Record<Rb102Row['why'], string> = { backfill: '上线时补锁,没人用过', real: 'Sales 提交交接时锁的(或补锁后重新锁过 / PM 接过单)', done: 'PM 核对过数量(填了实际完成)' };
const no = (serial?: number) => (typeof serial === 'number' ? String(serial).padStart(3, '0') : '—');
const line = (x: Rb102Row) => `  · ${no(x.serial)} ${x.name} —— ${WHY[x.why]};锁了 ${x.rows} 行${x.done ? `,PM 核对过 ${x.done} 次` : ''}`;

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-102 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!hasT('meta') || !hasT('projects')) { d.close(); console.log('这个库里没有 meta / projects 表,没有要回退的。'); return; }
  const dry = rollback102(d, { apply: false, all });
  const total = (d.prepare('SELECT COUNT(*) n FROM projects').get() as { n: number }).n;
  /* 回退前后要一样的东西:每个项目去掉这 3 个字段以后的内容、更新时间、版本号 */
  const rest = () => (d.prepare('SELECT id, data, updated_at AS u, version AS v FROM projects ORDER BY rowid').all() as { id: string; data: string; u: number; v: number }[]).map((r) => {
    let o: Record<string, unknown> = {};
    try { o = JSON.parse(r.data); } catch { return `${r.id}|${r.u}|${r.v}|${r.data}`; }
    for (const k of FIELDS_102) delete o[k];
    return `${r.id}|${r.u}|${r.v}|${JSON.stringify(o)}`;
  }).join('\n');
  const lines = [
    `- 升级记录(meta 的 ${MIG_102}):${dry.mark ? '有' : '没有(这个库没升级过 REQ-102,或者已经回退过)'}`,
    `- 项目一共 ${total} 个;带「交接时的数量」的 ${dry.drop.length + dry.keep.length} 个`,
    `- ${all ? '会去掉(--all:全部)' : '会去掉(没人用过的补锁)'}:${dry.drop.length} 个`,
    ...dry.drop.map(line),
    `- ${all ? '留着' : '留着不动(删了补不回来;要一起去掉加 --all)'}:${dry.keep.length} 个`,
    ...dry.keep.map(line),
    '- Job Record 的行和 Quantity、登记表、交接、完成包、项目的更新时间 —— 一个字不改',
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(!dry.ran ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req102-rollback.bat --apply');
    return;
  }
  if (!dry.ran) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req102-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `102-qty-lock-rollback-${stamp}.json`);
  const dump = (d.prepare('SELECT id, data FROM projects ORDER BY rowid').all() as { id: string; data: string }[]).flatMap((r) => {
    try {
      const o = JSON.parse(r.data) as Record<string, unknown>;
      if (!FIELDS_102.some((k) => k in o)) return [];
      return [{ id: r.id, name: o.name, serial: o.serial, ...Object.fromEntries(FIELDS_102.filter((k) => k in o).map((k) => [k, o[k]])) }];
    } catch { return []; }
  });
  const mark = (d.prepare('SELECT value FROM meta WHERE key = ?').get(MIG_102) as { value: string } | undefined)?.value || '';
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, all, [MIG_102]: mark, projects: dump }, null, 1));
  const before = rest();
  const done = rollback102(d, { apply: true, all });
  const same = rest() === before;
  const left = rollback102(d, { apply: false }).keep.length;
  d.close();
  const report = path.join(out, `102-qty-lock-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-102 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前这 3 个字段的内容和升级记录):${json}`, '', ...lines, '',
    `- 去掉了 ${done.drop.length} 个项目的「交接时的数量」${all ? '(--all:含 PM 核对过的)' : ''};留着 ${left} 个`,
    `- 项目别的内容、更新时间、版本号 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '退回去以后:Job Record 页没有「交接时」「和交接时比」两栏,提交完成包没有「核对数量」这一步,和 REQ-102 上线前一样。',
    '留着的那几个项目:旧代码不认这几个字段,不碍事;以后再升级到 REQ-102 就又看得到。',
    '以后再升级到 REQ-102:启动时会再补锁一次(已经有的不重复补),并再写一份上线报告。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:去掉 ${done.drop.length} 个项目的「交接时的数量」,留着 ${left} 个${same ? ';别的一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
