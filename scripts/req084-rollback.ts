/* ===== REQ-084 回退:题库用 Excel 上传 =====
   什么时候用:REQ-084 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-084 只加了 1 张表 tr_quiz_bak(每份题库每次被上传 / 恢复改动之前的题,原样存一行)。没有改任何已有的表和字段。
   **已经导入的题不退**:它们在原来的 tr_quiz 里,和手动加的题是同一种格式,旧代码照常认(「维护题库」里能看、能改,测验和综合笔试照常抽)。
   要把某一份题库换回上传之前的样子:退代码**之前**在页面上「最近一次上传前的版本」点恢复;或者之后照报告 / JSON 里的旧题手动改。
   只退代码也能跑:旧代码不读这张表。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req084-rollback-<时间>.db,把这张表的内容写进报告(data\migrations\084-quizbak-rollback-<时间>.md)
              和一份 JSON(每一份备份的旧题全文),然后**删掉这张表**。
   用法:pm2 stop audax → scripts\req084-rollback.bat [--apply] → 退代码 → 启动。 */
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
const TABLE = 'tr_quiz_bak';
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const day = (ms: number) => { const x = new Date(ms); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}`; };
const KIND: Record<string, string> = { append: '上传 · 加在后面', replace: '上传 · 整份替换', restore: '恢复' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  type B = { id: number; batch: string; key: string; kind: string; questions: string; had: number; n_before: number; n_after: number; file: string; at: number; by: string };
  const rows = (has(TABLE) ? d.prepare(`SELECT * FROM ${TABLE} ORDER BY id`).all() : []) as B[];
  const quiz = (has('tr_quiz') ? d.prepare('SELECT key, questions FROM tr_quiz').all() : []) as { key: string; questions: string }[];
  const nOf = (s: string) => { try { const x = JSON.parse(s); return Array.isArray(x) ? x.length : 0; } catch { return 0; } };
  const keys = [...new Set(rows.map((r) => r.key))];
  const lines = [
    `- 表 ${TABLE}:${has(TABLE) ? `${rows.length} 行备份(${new Set(rows.map((r) => r.batch)).size} 次上传 / 恢复,涉及 ${keys.length} 份题库)` : '没有这张表'}`,
    `- 题库 tr_quiz:${quiz.length} 份、共 ${quiz.reduce((n, q) => n + nOf(q.questions), 0)} 题 —— 不动(已经导入的题留着)`,
    `- ${apply ? `已删掉 ${TABLE}(内容在报告和 JSON 里)` : `--apply 时删掉 ${TABLE}(先备份、写报告和 JSON)`}`,
    '- 及格线、过关记录(tr_passes)、测验和评估记录(tr_assess)、综合笔试的题目快照(tr_exam):不动',
  ];
  console.log(`REQ-084 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req084-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req084-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `084-quizbak-rollback-${stamp}.md`);
  const json = path.join(out, `084-quizbak-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), [TABLE]: rows.map((r) => ({ ...r, questions: (() => { try { return JSON.parse(r.questions); } catch { return r.questions; } })() })) }, null, 1));
  const md = [
    `# REQ-084 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 全部内容(JSON,每一份备份的旧题全文):${json}`, '', ...lines, '',
    '## 备份清单(每一行 = 一份题库被改动之前的样子)', '',
    '| # | 时间 | 谁 | 题库 | 怎么改的 | 改之前几题 → 改之后几题 | 文件 |', '|---|---|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.id} | ${day(r.at)} | ${cell(r.by)} | ${cell(r.key)} | ${KIND[r.kind] || cell(r.kind)} | ${r.n_before} → ${r.n_after} | ${cell(r.file) || '—'} |`),
    ...(rows.length ? [] : ['| (没有) | | | | | | |']), '',
    '## 各题库现在几题(不动)', '',
    '| 题库 | 现在几题 |', '|---|---|',
    ...quiz.map((q) => `| ${cell(q.key)} | ${nOf(q.questions)} |`), '',
  ].join('\n');
  fs.writeFileSync(report, md);
  d.exec(`DROP TABLE IF EXISTS ${TABLE}`);
  d.close();
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
