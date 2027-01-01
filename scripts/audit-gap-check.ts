/* ===== 只读检查:哪些项目的「完整历史」(audit_log)比项目里的操作记录少了东西 =====
   背景:项目里的操作记录(p.log)最多留 200 条;每一条另外还写进永久的 audit_log(「完整历史」)。
   修复之前有个问题:一个项目的操作记录满 200 条以后,新的操作不再写进 audit_log。
   这个脚本只看、不改:把每个项目现在的操作记录(最近 200 条)和 audit_log 对一遍,列出「操作记录里有、完整历史里没有」的条数。
   · 「已满 200 条」的项目里缺的那些 = 被这个问题漏掉、现在还补得回来的(还留在最近 200 条里);
     已经被挤出最近 200 条的,这里看不到,也找不回来。
   · 没满 200 条的项目偶尔也会缺几条,那不是这个问题(这个问题只在满 200 条以后才发生)。常见的来源:AV 立项页改项目名 / 客户 / 交付日
     (完整历史里记的是合并成一条的「修改了立项信息」)、不经过项目页直接写进库的早期数据。

   **只读**:用只读方式打开 data\audax.db,不写任何东西;不用停平台。
   用法:scripts\audit-gap-check.bat            列出有缺的项目
        scripts\audit-gap-check.bat --all      每个项目都列(包括不缺的) */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const CAP = 200;
const all = process.argv.includes('--all');
const src = path.join(DATA, 'audax.db');
if (!fs.existsSync(src)) { console.error(`找不到数据库:${src}`); process.exit(1); }

type Entry = { at?: number; by?: string; text?: string; k?: string };
const db = new Database(src, { readonly: true, fileMustExist: true });
const rows = db.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
const auditOf = db.prepare('SELECT at, by, text, k FROM audit_log WHERE project_id = ?');
const fmt = (ms: number) => { const t = new Date(ms), p = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())} ${p(t.getHours())}:${p(t.getMinutes())}`; };

let capped = 0, cappedMissing = 0, otherMissing = 0;
const lines: string[] = [];
for (const r of rows) {
  let p: { name?: string; serial?: number; log?: Entry[] };
  try { p = JSON.parse(r.data); } catch { continue; }
  const log = Array.isArray(p.log) ? p.log : [];
  const audit = auditOf.all(r.id) as { at: number; by: string; text: string; k: string | null }[];
  /* 同一条:时间、人一样,而且文字一样或者种类(k)一样。同样的有几条就抵几条 */
  const byText = new Map<string, number>(), byKind = new Map<string, number>();
  for (const a of audit) {
    byText.set(`${a.at}|${a.by}|${a.text}`, (byText.get(`${a.at}|${a.by}|${a.text}`) || 0) + 1);
    if (a.k) byKind.set(`${a.at}|${a.by}|${a.k}`, (byKind.get(`${a.at}|${a.by}|${a.k}`) || 0) + 1);
  }
  const missing: Entry[] = [];
  for (const e of log) {
    const kt = `${e.at}|${e.by}|${e.text}`, kk = e.k ? `${e.at}|${e.by}|${e.k}` : '';
    if ((byText.get(kt) || 0) > 0) { byText.set(kt, byText.get(kt)! - 1); if (kk && byKind.get(kk)) byKind.set(kk, byKind.get(kk)! - 1); continue; }
    if (kk && (byKind.get(kk) || 0) > 0) { byKind.set(kk, byKind.get(kk)! - 1); continue; }
    missing.push(e);
  }
  const full = log.length >= CAP;
  if (full) { capped++; cappedMissing += missing.length; } else otherMissing += missing.length;
  if (!missing.length && !all) continue;
  const ats = missing.map((e) => Number(e.at) || 0).filter(Boolean);
  const no = p.serial ? `${String(p.serial).padStart(3, '0')} ` : '';
  lines.push(`${full ? '已满 200 条' : `${String(log.length).padStart(3)} 条     `} | 完整历史 ${String(audit.length).padStart(4)} 行 | 缺 ${String(missing.length).padStart(3)} 条${ats.length ? `(${fmt(Math.min(...ats))} ~ ${fmt(Math.max(...ats))})` : ''} | ${no}${p.name || r.id}`);
}
db.close();

console.log(`数据库:${src}(只读打开,没有改任何东西)`);
console.log(`项目 ${rows.length} 个;操作记录已满 ${CAP} 条的 ${capped} 个。`);
console.log('');
if (lines.length) { console.log('操作记录 | 完整历史 | 操作记录里有、完整历史里没有 | 项目'); lines.forEach((l) => console.log(l)); console.log(''); }
console.log(`已满 ${CAP} 条的项目一共缺 ${cappedMissing} 条 —— 这些是满 ${CAP} 条以后漏记、现在还留在最近 ${CAP} 条里的,补得回来。`);
if (cappedMissing) console.log(`  注意:某个项目缺的正好是 ${CAP} 条 = 它满了以后又做了 ${CAP} 次以上操作,更早漏掉的已经被挤出去了,找不回来。`);
console.log(`没满 ${CAP} 条的项目一共缺 ${otherMissing} 条 —— 不是这个问题(它只在满 ${CAP} 条以后才发生);常见的来源是 AV 立项页的修改(完整历史里合并成一条记)和早期直接写进库的数据。`);
if (!cappedMissing) console.log('结论:没有项目受这个问题影响,不需要补。');
