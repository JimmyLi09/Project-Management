/* ===== REQ-081 回退:能力矩阵的 8 个动作明细、升级申请 =====
   什么时候用:REQ-081 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-081 只加了 3 张表(skill_acts 每个动作的等级、skill_act_log 改动记录、skill_reqs 带教人的升级申请)
   和 app_settings 里 1 行(rules081 = 8 个动作的文字、升级建议的条件;PD / BD 保存过才有)。
   **已经采纳的等级不退**:采纳时写的是原来的 skill_levels / skill_log(来源记 acts),这两张表回退不动 ——
   旧代码照常认这些等级,只是「来源」那一栏显示成 acts。要改回去,PD / BD 在能力矩阵里手动调。
   只退代码也能跑:旧代码不读这 3 张表。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req081-rollback-<时间>.db,把动作明细、申请、设置写进报告(data\migrations\081-skill-rollback-<时间>.md)
              和一份 JSON,然后**删掉这 3 张表和这 1 行设置**。
   用法:pm2 stop audax → scripts\req081-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const TABLES = ['skill_acts', 'skill_act_log', 'skill_reqs'];
const KEYS = ['rules081'];
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const dump: Record<string, unknown[]> = {};
  for (const t of TABLES) dump[t] = has(t) ? d.prepare(`SELECT * FROM ${t}`).all() : [];
  const sets = has('app_settings') ? (d.prepare(`SELECT key, value FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).all(...KEYS) as { key: string; value: string }[]) : [];
  type A = { user: string; biz: string; act: number; level: number };
  type R = { user: string; biz: string; from_level: number; to_level: number; status: string; by: string; decided_by: string; note: string };
  const acts = dump.skill_acts as A[];
  const cells = new Map<string, number[]>();
  for (const a of acts) { const k = `${a.user}|${a.biz}`; if (!cells.has(k)) cells.set(k, [0, 0, 0, 0, 0, 0, 0, 0]); if (a.act >= 1 && a.act <= 8) cells.get(k)![a.act - 1] = a.level; }
  const reqs = dump.skill_reqs as R[];
  const adopted = has('skill_log') ? (d.prepare("SELECT COUNT(*) n FROM skill_log WHERE source = 'acts'").get() as { n: number }).n : 0;
  const lines = [
    `- 表 skill_acts:${has('skill_acts') ? `${cells.size} 个格子填了动作明细(${acts.length} 行)` : '没有这张表'}`,
    `- 表 skill_act_log:${dump.skill_act_log.length} 条改动记录;skill_reqs:${reqs.length} 条升级申请(等处理 ${reqs.filter((r) => r.status === 'pending').length} 条)`,
    `- 设置(app_settings ${KEYS.join(' / ')}):${sets.length ? '有' : '没有(用的是出厂值)'}`,
    `- ${apply ? '已删掉这 3 张表和这 1 行设置(内容在报告和 JSON 里)' : '--apply 时删掉这 3 张表和这 1 行设置(先备份、写报告和 JSON)'}`,
    `- 已经采纳的等级(skill_log 里来源是 acts 的 ${adopted} 条)和能力矩阵:不动`,
  ];
  console.log(`REQ-081 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req081-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req081-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `081-skill-rollback-${stamp}.md`);
  const json = path.join(out, `081-skill-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), tables: dump, settings: sets }, null, 1));
  const md = [
    `# REQ-081 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 全部内容(JSON):${json}`, '', ...lines, '',
    '## 动作明细(每个格子 8 个动作的等级:0 未做过 / 1 看过 / 2 指导下做 / 3 独立做)', '',
    '| 人 | 业务 | 动作 1 – 8 |', '|---|---|---|',
    ...[...cells.entries()].sort().map(([k, v]) => `| ${cell(k.split('|')[0])} | ${cell(k.split('|')[1])} | ${v.join(' ')} |`),
    ...(cells.size ? [] : ['| (没有) | | |']), '',
    '## 升级申请', '',
    '| 人 | 业务 | 从 → 到 | 状态 | 申请人 | 处理人 | 说明 |', '|---|---|---|---|---|---|---|',
    ...reqs.map((r) => `| ${cell(r.user)} | ${cell(r.biz)} | ${r.from_level} → ${r.to_level} | ${r.status} | ${cell(r.by)} | ${cell(r.decided_by) || '—'} | ${cell(r.note) || '—'} |`),
    ...(reqs.length ? [] : ['| (没有) | | | | | | |']), '',
    '## 规则', '', sets.length ? '```json\n' + sets[0].value + '\n```' : '没有保存过(用的是出厂值)', '',
  ].join('\n');
  fs.writeFileSync(report, md);
  d.transaction(() => {
    for (const t of TABLES) d.exec(`DROP TABLE IF EXISTS ${t}`);
    if (has('app_settings')) for (const k of KEYS) d.prepare('DELETE FROM app_settings WHERE key = ?').run(k);
  })();
  d.close();
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
