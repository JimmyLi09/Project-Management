/* ===== REQ-103 回退:信息清单表格 =====
   什么时候用:REQ-103 上线后要把**代码**退回去(退到 REQ-102)。
   REQ-103 加了什么(只加,没有改任何旧数据,上线时也没有搬过任何数据):
     · 一张小表 ui_prefs103:每个账号在清单表格里「多显示」哪几栏(负责人 / 参考图)。
     · 清单项 / 格上的一个新字段 infoShots:贴在 Latest Info 那一格里的图片(在项目那一份数据里,和参考图 shots 分开)。
   没有动过的:清单项、状态、收到内容、日期、备注、负责人、参考图、收料记录、版本、同步 / 单独填 —— 一个字没改。
   退回去以后:信息清单回到一项一块的列表;旧代码不认 infoShots,留在库里也不碍事,只是页面上看不到这些图。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req103-rollback-<时间>.db;把「多显示哪几栏」和所有 Latest Info 图片导出到
              data\migrations\103-checklist-grid-rollback-<时间>.json;去掉 ui_prefs103 这张表;写一份报告。
              **留着并列出来**:Latest Info 的图片 —— 这是大家贴进去的内容,删了补不回来。
     --apply --all:图片也一起去掉(JSON 里有一份)。只有确定不再升级回 REQ-103 时才用。
     不动:其他所有表和配置;项目上别的字段;项目的更新时间和版本号。
   以后再升级到 REQ-103:启动时会再建 ui_prefs103(大家重新选一次多显示哪几栏);留着的图片又看得到。
   用法:pm2 stop audax → scripts\req103-rollback.bat [--apply] [--all] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { PREFS_TABLE_103, rollback103 } from '../src/server/grid103.ts';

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
type Obj = Record<string, unknown>;

/* 去掉 infoShots 以后的样子(回退前后别的内容要一样);同时把图片摘出来给 JSON 用 */
function strip(o: unknown, found?: { at: string; shots: string[] }[], at = ''): unknown {
  if (Array.isArray(o)) return o.map((x, i) => strip(x, found, `${at}[${i}]`));
  if (!o || typeof o !== 'object') return o;
  const out: Obj = {};
  for (const [k, v] of Object.entries(o as Obj)) {
    if (k === 'infoShots') { if (found && Array.isArray(v) && v.length) found.push({ at, shots: v as string[] }); continue; }
    out[k] = strip(v, found, at ? `${at}.${k}` : k);
  }
  return out;
}

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-103 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!hasT('projects')) { d.close(); console.log('这个库里没有 projects 表,没有要回退的。'); return; }
  const dry = rollback103(d, { apply: false, all });
  const total = (d.prepare('SELECT COUNT(*) n FROM projects').get() as { n: number }).n;
  const shots = dry.hits.reduce((n, h) => n + h.shots, 0);
  const rest = () => (d.prepare('SELECT id, data, updated_at AS u, version AS v FROM projects ORDER BY rowid').all() as { id: string; data: string; u: number; v: number }[]).map((r) => {
    try { return `${r.id}|${r.u}|${r.v}|${JSON.stringify(strip(JSON.parse(r.data)))}`; } catch { return `${r.id}|${r.u}|${r.v}|${r.data}`; }
  }).join('\n');
  const lines = [
    `- 表 ${PREFS_TABLE_103}(每个账号多显示哪几栏):${dry.table ? `有,${dry.prefs} 条` : '没有(这个库没升级过 REQ-103,或者已经回退过)'}`,
    `- 项目一共 ${total} 个;有 Latest Info 图片的 ${dry.hits.length} 个,一共 ${shots} 张`,
    ...dry.hits.map((h) => `  · ${h.name} —— ${h.items} 项里有 ${h.shots} 张`),
    `- 会去掉:${dry.table ? `表 ${PREFS_TABLE_103}` : '(没有表可去)'}${all && shots ? `;--all:${shots} 张 Latest Info 图片` : ''}`,
    ...(shots && !all ? [`- 留着不动:${shots} 张 Latest Info 图片(大家贴进去的,删了补不回来;要一起去掉加 --all)`] : []),
    '- 清单项、状态、收到内容、日期、备注、参考图、收料记录、项目的更新时间和版本号 —— 一个字不改',
  ];
  lines.forEach((l) => console.log(l));
  const ran = dry.table || (all && shots > 0);
  if (!apply) {
    d.close();
    console.log('');
    console.log(!ran ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req103-rollback.bat --apply');
    return;
  }
  if (!ran) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req103-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `103-checklist-grid-rollback-${stamp}.json`);
  const prefs = dry.table ? d.prepare(`SELECT user_id, k, v, at FROM ${PREFS_TABLE_103} ORDER BY user_id, k`).all() : [];
  const images = (d.prepare('SELECT id, data FROM projects ORDER BY rowid').all() as { id: string; data: string }[]).flatMap((r) => {
    if (!r.data.includes('"infoShots"')) return [];
    try {
      const o = JSON.parse(r.data) as Obj;
      const found: { at: string; shots: string[] }[] = [];
      strip(o, found);
      return found.length ? [{ id: r.id, name: o.name, serial: o.serial, infoShots: found }] : [];
    } catch { return []; }
  });
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, all, [PREFS_TABLE_103]: prefs, projects: images }, null, 1));
  const before = rest();
  const done = rollback103(d, { apply: true, all });
  const same = rest() === before;
  const left = rollback103(d, { apply: false }).hits.reduce((n, h) => n + h.shots, 0);
  d.close();
  const report = path.join(out, `103-checklist-grid-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-103 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前「多显示哪几栏」和 Latest Info 的图片):${json}`, '', ...lines, '',
    `- 去掉了表 ${PREFS_TABLE_103}(${done.prefs} 条)${all ? `;去掉了 ${done.dropped} 张 Latest Info 图片` : ''};留着 ${left} 张 Latest Info 图片`,
    `- 项目别的内容、更新时间、版本号 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '退回去以后:信息清单回到一项一块的列表,和 REQ-103 上线前一样;导出的清单也回到原来那几栏。',
    '留着的图片:旧代码不认这个字段,不碍事,只是页面上看不到;以后再升级到 REQ-103 就又看得到。',
    '以后再升级到 REQ-103:启动时会再建这张表,大家重新选一次多显示哪几栏。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:去掉表 ${PREFS_TABLE_103}(${done.prefs} 条)${all ? `、${done.dropped} 张图片` : ''},留着 ${left} 张图片${same ? ';别的一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
