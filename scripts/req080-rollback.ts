/* ===== REQ-080 回退:每周带教 =====
   什么时候用:REQ-080 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-080 只加了 4 张表(coach_weeks 每人每周的带教记录、coach_tally 本周随手记、coach_members 手动加 / 移除的名单、coach_acks 提醒的「知道了」)
   和 app_settings 里 1 行(rules080 = 目标线 / 连续几周 / 提醒周几;PD / BD 保存过才有)。别的表、能力矩阵的等级一个字没动过。
   只退代码也能跑:旧代码不读这几张表。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req080-rollback-<时间>.db,把带教记录、名单、设置写进报告(data\migrations\080-coach-rollback-<时间>.md)
              和一份 JSON,然后**删掉这 4 张表和这 1 行设置**。之后如果重新上线,表会重新建(空的),记录可以从 JSON 里找回。
   用法:pm2 stop audax → scripts\req080-rollback.bat [--apply] → 退代码 → 启动。 */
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
const TABLES = ['coach_weeks', 'coach_tally', 'coach_members', 'coach_acks'];
const KEYS = ['rules080'];
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const dump: Record<string, unknown[]> = {};
  for (const t of TABLES) dump[t] = has(t) ? d.prepare(`SELECT * FROM ${t}`).all() : [];
  const sets = has('app_settings') ? (d.prepare(`SELECT key, value FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).all(...KEYS) as { key: string; value: string }[]) : [];
  type W = { user: string; week: string; rep_ok: number; rep_all: number; intervene: number; self_ok: number; takeover: number; scenario: number | null; next: string; by: string };
  const weeks = (dump.coach_weeks as W[]).slice().sort((a, b) => a.user.localeCompare(b.user) || a.week.localeCompare(b.week));
  const people = [...new Set(weeks.map((w) => w.user))];
  const lines = [
    `- 表 coach_weeks:${has('coach_weeks') ? `${weeks.length} 条周记录(${people.length} 人)` : '没有这张表'}`,
    `- 表 coach_tally:${dump.coach_tally.length} 行;coach_members:${dump.coach_members.length} 行;coach_acks:${dump.coach_acks.length} 行`,
    `- 设置(app_settings ${KEYS.join(' / ')}):${sets.length ? '有' : '没有(用的是出厂值)'}`,
    `- ${apply ? '已删掉这 4 张表和这 1 行设置(内容在报告和 JSON 里)' : '--apply 时删掉这 4 张表和这 1 行设置(先备份、写报告和 JSON)'}`,
    '- 别的表、能力矩阵的等级、新人培训的记录:不动',
  ];
  console.log(`REQ-080 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req080-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req080-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `080-coach-rollback-${stamp}.md`);
  const json = path.join(out, `080-coach-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), tables: dump, settings: sets }, null, 1));
  const md = [
    `# REQ-080 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 全部内容(JSON):${json}`, '', ...lines, '',
    '## 每周带教记录', '',
    '| 人 | 周(周一) | 复述 对 / 共 | 插手 | 自己处理 / 接手 | 情境题 | 下周只改一件事 | 记录人 |', '|---|---|---|---|---|---|---|---|',
    ...weeks.map((w) => `| ${cell(w.user)} | ${w.week} | ${w.rep_ok} / ${w.rep_all} | ${w.intervene} | ${w.self_ok} / ${w.takeover} | ${w.scenario ?? '—'} | ${cell(w.next) || '—'} | ${cell(w.by)} |`),
    ...(weeks.length ? [] : ['| (没有记录) | | | | | | | |']), '',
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
