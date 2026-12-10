/* ===== REQ-087 回退:只给某一个人加的额外培训内容 =====
   什么时候用:REQ-087 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-087 只加了 1 张表 tr_extra(一条额外培训内容一行:谁的、内容、类型、文档、建议完成日期、状态、谁加的 / 什么时候、
   谁完成的 / 什么时候、签核评语、讲解每次的打分、本人点没点「知道了」)。没有改任何已有的表和字段。
   额外内容本来就不影响过关、转正、级别、晋级、派项目限制,所以删掉它不会改变任何人的培训进度。
   只退代码也能跑:旧代码不读这张表。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req087-rollback-<时间>.db,把这张表的每一行原样写进 JSON(data\migrations\087-extra-rollback-<时间>.json)
              和一份报告(.md,一条一行,能直接看),然后**删掉这张表**。
     不动:知识库文档、谁打开过哪篇文档(kb_reads)、各关的记录、能力矩阵。
   用法:pm2 stop audax → scripts\req087-rollback.bat [--apply] → 退代码 → 启动。 */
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
const TABLE = 'tr_extra';
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const day = (ms: unknown) => { if (!ms) return '—'; const x = new Date(Number(ms)); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())} ${pad(x.getHours())}:${pad(x.getMinutes())}`; };
const KIND: Record<string, string> = { doc: '读文档', task: '实操任务', present: '讲解' };
const parse = (s: unknown) => { try { return JSON.parse(String(s ?? '[]')); } catch { return s; } };

type Row = { id: number; user: string; text: string; kind: string; doc_id: string; due: string; status: string; added_by: string; added_at: number; done_by: string; done_at: number | null; comment: string; scores: string };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const rows = (has(TABLE) ? d.prepare(`SELECT * FROM ${TABLE} ORDER BY id`).all() : []) as Row[];
  const people = new Set(rows.map((r) => r.user));
  const done = rows.filter((r) => r.status === 'done').length;
  const lines = [
    has(TABLE)
      ? `- 表 ${TABLE}:${rows.length} 条(${people.size} 个人;已完成 ${done} 条、未完成 ${rows.length - done} 条)`
      : `- 表 ${TABLE}:没有这张表(没装过 REQ-087,或者已经回退过)`,
    `- ${apply ? `已删掉 ${TABLE}(内容在报告和 JSON 里)` : `--apply 时删掉 ${TABLE}(先备份、写报告和 JSON)`}`,
    '- 知识库文档、谁打开过哪篇文档、各关的记录、能力矩阵、晋级条件:不动',
  ];
  console.log(`REQ-087 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req087-rollback.bat --apply');
    return;
  }
  if (!has(TABLE)) {
    d.close();
    console.log('');
    console.log('没有要回退的。');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req087-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `087-extra-rollback-${stamp}.md`);
  const json = path.join(out, `087-extra-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), [TABLE]: rows.map((r) => ({ ...r, scores: parse(r.scores) })) }, null, 1));
  const md = [
    `# REQ-087 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 全部内容(JSON,含讲解每次的分数):${json}`, '', ...lines, '',
    '## 额外培训内容(一条一行)', '',
    '| # | 谁的 | 内容 | 类型 | 文档 | 建议完成 | 状态 | 谁加的 | 加的时间 | 谁完成的 | 完成时间 | 讲解打了几次 |', '|---|---|---|---|---|---|---|---|---|---|---|---|',
    ...rows.map((r) => {
      const sc = parse(r.scores);
      return `| ${r.id} | ${cell(r.user)} | ${cell(r.text)} | ${KIND[r.kind] || cell(r.kind)} | ${cell(r.doc_id) || '—'} | ${cell(r.due) || '—'} | ${r.status === 'done' ? '已完成' : '未完成'} | ${cell(r.added_by)} | ${day(r.added_at)} | ${cell(r.done_by) || '—'} | ${day(r.done_at)} | ${Array.isArray(sc) ? sc.length : 0} |`;
    }),
    ...(rows.length ? [] : ['| (没有) | | | | | | | | | | | |']), '',
  ].join('\n');
  fs.writeFileSync(report, md);
  d.exec(`DROP TABLE IF EXISTS ${TABLE}`);
  d.close();
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
