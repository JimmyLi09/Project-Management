/* ===== REQ-101 回退:把团队培训规划的负责人改回升级前的人 =====
   什么时候用:REQ-101 上线后要把**代码**退回去(退到 REQ-100)。
   REQ-101 没有加表、没有加字段。只动过一处旧值:团队培训规则(app_settings 的 rules069)里**负责人**这一项 ——
     某一块的负责人不是 PD / BD → 改成了「角色是总监 PD 的账号」(只有一个时),有多个或没有 → 留空。
     改之前这一行原来的值整行存在 meta 表的 mig.req101.rulesPrev 里,改了什么记在 mig.req101.owners 里,报告在 data\migrations\101-team-owner-<时间>.md。
   没有动过的:团队培训的要求、计划、反馈、分组、期限、目标;情境卡、模块库、补训对应表、每个人的培训记录 —— 一行不删、不改。
   退回去以后:PM、Sales 这些账号又看得到情境卡库、模块库、评估与补训(只读)、团队培训规划,又可以提要求(和 REQ-101 上线前一样)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req101-rollback-<时间>.db;把现在的规则和升级记录导出到 data\migrations\101-team-owner-rollback-<时间>.json;
              升级时改过的那一块,现在还是升级写的那个人 → 改回原来的人;去掉「已经升级过」的记号;写一份报告。
     不动:PD / BD 升级后**又改过**负责人的那一块(列在报告里,要不要改回去由 PD / BD 自己定,免得把后来指定的人盖掉);其他所有表和配置。
   用法:pm2 stop audax → scripts\req101-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MIG_101, MIG_101_PREV, ownerLine101, rollback101 } from '../src/server/scope101.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const BLOCK: Record<string, string> = { sz: '深圳', sg: '新加坡' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-101 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!hasT('meta') || !hasT('app_settings')) { d.close(); console.log('这个库里没有 meta / app_settings 表,没有要回退的。'); return; }
  const n = (t: string) => (hasT(t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1);
  const rules = () => (d.prepare("SELECT value FROM app_settings WHERE key = 'rules069'").get() as { value: string } | undefined)?.value || '';
  const ownersNow = (raw: string): Record<string, string> => { try { return (JSON.parse(raw).owners || {}) as Record<string, string>; } catch { return {}; } };
  const rest = (raw: string) => { try { const o = JSON.parse(raw); delete o.owners; return JSON.stringify(o); } catch { return raw; } };
  const dry = rollback101(d, false);
  const keep = ['tp_requests', 'tp_plans', 'tp_feedback', 'tp_briefings', 'coach_cards', 'coach_draws'];
  const before = keep.map(n);
  const rules0 = rules();
  const nothing = !dry.ran;
  const lines = [
    `- 升级记录(meta 的 ${MIG_101}):${!dry.ran ? '没有(这个库没升级过 REQ-101)' : dry.changes.length ? dry.changes.map(ownerLine101).join(';') : '升级时没有要改的负责人'}`,
    `- 现在的负责人:${Object.entries(ownersNow(rules0)).map(([k, v]) => `${BLOCK[k] || k} = ${v || '(空)'}`).join(',') || '(还没存过团队培训规则)'}`,
    ...dry.restored.map((c) => `- 会改回去:${BLOCK[c.block] || c.block}负责人 ${c.to || '(空)'} → ${c.from}`),
    ...dry.kept.map((c) => `- 不动(升级后又改过):${BLOCK[c.block] || c.block}负责人现在是 ${c.now || '(空)'},升级时是 ${c.from} → ${c.to || '(空)'}。要不要改回 ${c.from},请 PD / BD 在「规则设置 › 团队培训」里自己定`),
    `- 团队培训的要求 ${before[0]} 行、计划 ${before[1]} 行、反馈 ${before[2]} 行、季度讲解 ${before[3]} 行;情境卡 ${before[4]} 张、抽题记录 ${before[5]} 行 —— 一行不删、不改`,
  ];
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req101-rollback.bat --apply');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req101-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `101-team-owner-rollback-${stamp}.json`);
  const metaRow = (k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value || '';
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, rules069: rules0, [MIG_101]: metaRow(MIG_101), [MIG_101_PREV]: metaRow(MIG_101_PREV) }, null, 1));
  const done = rollback101(d, true);
  const after = keep.map(n);
  const rules1 = rules();
  const same = JSON.stringify(after) === JSON.stringify(before) && rest(rules1) === rest(rules0);
  d.close();
  const report = path.join(out, `101-team-owner-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-101 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前的团队培训规则和升级记录):${json}`, '', ...lines, '',
    `- 回退后的负责人:${Object.entries(ownersNow(rules1)).map(([k, v]) => `${BLOCK[k] || k} = ${v || '(空)'}`).join(',') || '(没有)'}`,
    `- 改回去 ${done.restored.length} 块${done.kept.length ? `;${done.kept.length} 块没动(升级后又改过,见上)` : ''}`,
    `- 团队培训规则里别的项(分组、期限、目标、几个人自动汇总)和要求 / 计划 / 反馈 / 情境卡的行数 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '退回去以后:PM、Sales 这些账号又看得到情境卡库、模块库、评估与补训(只读)、团队培训规划,又可以提要求。',
    '以后再升级到 REQ-101:启动时会再检查一遍,负责人不是 PD / BD 的那一块会再改成总监 PD 的账号(或留空),并再写一份上线报告。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:负责人改回去 ${done.restored.length} 块${done.kept.length ? `,${done.kept.length} 块没动(升级后又改过)` : ''}${same ? ';别的一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}。现在可以退代码、再启动。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
