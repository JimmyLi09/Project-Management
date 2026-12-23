/* ===== REQ-090 回退:3 个内置职位的名称改回原来的 =====
   什么时候用:REQ-090 上线后要把**代码**退回去。
   REQ-090 没有加表、没有加字段。数据上只做了一件事:升级时把 tr_config 里 positions 这一行存的 3 个内置职位名称改了一次
   (PM → Project Manager、Senior PM → Senior Project Manager、PM Director → Project Director),原来那一行的值存在 meta 的
   mig.req090.positionsPrev 里。每个人的职位级别(存的是 key)、季度积分区间、晋级条件都没有动过。
   只退代码也能跑:页面上内置职位的名字一律按代码里写的显示,库里存什么都一样。跑这个脚本只是让库里和页面上对得上。
   菜单合成「PM 成长」、Sales 不看 KPI 这两样没有数据变化,退代码就回去了(「Sales 看全部」原来存的值一直留着,没有删)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req090-rollback-<时间>.db,把这 3 个名称改回去(只改现在正好是新名字的),
              去掉「已经改过」的记号(以后再升级会再改一次),写一份报告和 JSON 到 data\migrations。
     不动:升级之后 PD / BD 在「管理职位」里加的职位、改的可当带教人 / 下一级;每个人的职位级别;其他所有表。
   用法:pm2 stop audax → scripts\req090-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MIG_090, MIG_090_PREV, rollback090 } from '../src/server/req090.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!has('tr_config') || !has('meta')) { d.close(); console.log(`REQ-090 回退 · 数据库 ${DB}`); console.log('- 没有培训配置表(没装过 REQ-062):没有要回退的。'); return; }
  const meta = (k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value || '';
  const mark = meta(MIG_090), prevSaved = meta(MIG_090_PREV);
  const dry = rollback090(d, false);
  const names = (() => { try { return (JSON.parse(dry.prev || '[]') as { key: string; name: string }[]).map((p) => `${p.key} = ${p.name}`).join(';'); } catch { return '(读不出来)'; } })();
  const lines = [
    `- 职位清单现在存的:${names || '(没有存过)'}`,
    `- 升级时改过名字:${mark ? (mark.includes('"none"') ? '没有(升级时已经是新名字,或者没有存过职位清单)' : '改过') : '没有记号(没装过 REQ-090,或者已经回退过)'}`,
    dry.changed.length
      ? `- ${apply ? '已改回' : '--apply 时改回'}:${dry.changed.map((c) => `${c.from} → ${c.to}`).join(';')}`
      : '- 3 个内置职位的名称已经是原来的(或者被改成了别的),不用改',
    '- 自己加的职位(Engineer 等)、可当带教人、下一级、每个人的职位级别、季度积分区间、晋级条件:不动',
    '- 菜单、Sales 不看 KPI:没有数据变化,退代码即可(「Sales 看全部」原来存的值一直留着)',
  ];
  console.log(`REQ-090 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req090-rollback.bat --apply');
    return;
  }
  if (!dry.changed.length && !mark) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req090-rollback-${stamp}.db`);
  await d.backup(backup);
  const done = rollback090(d, true, now.getTime());
  const after = (d.prepare("SELECT value FROM tr_config WHERE key = 'positions'").get() as { value: string } | undefined)?.value || '';
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `090-positions-rollback-${stamp}.md`);
  const json = path.join(out, `090-positions-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), changed: done.changed, before: dry.prev, after, savedAtUpgrade: prevSaved, mark }, null, 1));
  fs.writeFileSync(report, [
    `# REQ-090 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前 / 后的整行、升级时留的底):${json}`, '', ...lines, '',
    '| key | 回退前 | 回退后 |', '|---|---|---|', ...done.changed.map((c) => `| ${c.key} | ${c.from} | ${c.to} |`), ...(done.changed.length ? [] : ['| (没有) | | |']), '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
