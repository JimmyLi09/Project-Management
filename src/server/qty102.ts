/* ===== REQ-102 · 服务端:上线时补锁一次、回退 =====
   不加表。只在项目上加字段:qtyLock(交接时锁的那份)、qtyDone / qtyDoneLog(PM 提交完成包时核对的数量)。
   · 补锁(migrate102):已经交接过、完成包还没批准、Job Record 有内容的项目,把升级这一刻的 Job Record 当作「交接时」锁一份,标 backfill。
     只往项目 JSON 里加一个 qtyLock:别的一个字不动,项目的更新时间、版本号也不动。只跑一次(meta 记一笔),报告写到 data/migrations。
   · 回退(rollback102,scripts/req102-rollback 用):去掉没人用过的补锁和「已经补过」的记号;
     PM 填过实际完成的、Sales 真正交接时锁的,默认留着并列出来(退回去的旧代码不认这几个字段,留着不碍事),all = true 才一起去掉。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { backfill102 } from '@/lib/qty102';
import { cleanJobFormats, type JobFormatMap } from '@/lib/jobFormat';
import { SVC } from '@/lib/templates';
import type { Project } from '@/lib/types';

type Db = Database.Database;
export const MIG_102 = 'mig.req102.qtyLock';
export const FIELDS_102 = ['qtyLock', 'qtyDone', 'qtyDoneLog'] as const;

export interface Mig102Row { id: string; name: string; serial?: number; status: string; rows: number; recs: number; frozen: boolean }
export interface Mig102Result { projects: Mig102Row[]; skipped: { approved: number; noHandover: number; empty: number; locked: number }; file: string }

/* PD / BD 在「登记表管理」里改过的硬件 / 软件分类(meta 的 job.formats)。这里直接读库:启动时还不能调 getDb() */
function formats(d: Db): JobFormatMap {
  try {
    const row = d.prepare('SELECT value FROM meta WHERE key = ?').get('job.formats') as { value: string } | undefined;
    return row ? cleanJobFormats(JSON.parse(row.value), (k) => !!SVC[k]) : {};
  } catch { return {}; }
}
const pad = (n: number) => String(n).padStart(2, '0');
const stampOf = (now: number) => {
  const t = new Date(now);
  return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
};
const no = (serial?: number) => (typeof serial === 'number' ? String(serial).padStart(3, '0') : '—');
const cell = (s: string) => String(s || '').replace(/\|/g, '/').replace(/[\r\n]+/g, ' ');

export function migrate102(d: Db, dataDir: string, now: number): Mig102Result | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_102)) return null;
  const ov = formats(d);
  const all = d.prepare('SELECT id, data FROM projects ORDER BY rowid').all() as { id: string; data: string }[];
  const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');   // 只加一个字段:更新时间、版本号不动
  const projects: Mig102Row[] = [];
  const skipped = { approved: 0, noHandover: 0, empty: 0, locked: 0 };
  d.transaction(() => {
    for (const r of all) {
      let o: Project;
      try { o = JSON.parse(r.data) as Project; } catch { continue; }   // 坏行不动
      if (!o || typeof o !== 'object') continue;
      const got = backfill102(o, now, ov);
      if (!got) {
        const st = o.handover?.status;
        if (o.qtyLock) skipped.locked++;
        else if (st !== 'submitted' && st !== 'accepted') skipped.noHandover++;
        else if (o.completionReview?.status === 'approved' || o.completionReview?.approval?.status === 'approved') skipped.approved++;
        else skipped.empty++;
        continue;
      }
      upd.run(JSON.stringify(o), r.id);
      projects.push({ id: r.id, name: o.name || '', ...(typeof o.serial === 'number' ? { serial: o.serial } : {}), status: o.handover!.status, ...got });
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_102, JSON.stringify({ at: now, ids: projects.map((x) => x.id) }));
  })();
  let file = '';
  if (!all.length) return { projects, skipped, file };   // 新装的空库:没有项目,不写报告
  try {
    const dir = path.join(dataDir, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    file = path.join(dir, `102-qty-lock-${stampOf(now)}.md`);
    /* 同一秒里已经有一份(回退后马上又升级):不覆盖以前的报告,另起一个名字 */
    for (let i = 2; fs.existsSync(file) && i < 100; i++) file = path.join(dir, `102-qty-lock-${stampOf(now)}-${i}.md`);
    const rows = projects.reduce((a, x) => a + x.rows, 0), recs = projects.reduce((a, x) => a + x.recs, 0);
    const lines = [
      '# REQ-102 交接数量 · 上线时补锁报告', '',
      `时间:${new Date(now).toLocaleString('zh-CN')}`, '',
      '做了什么:已经交接过(Sales 已提交 / PM 已接单)、完成包还没批准、Job Record 有内容的项目,',
      '把升级这一刻的 Job Record 当作「交接时」锁了一份,页面上标「上线时补锁」。以后新交接的项目按正常规则:Sales 提交交接时锁。',
      '只往项目上加了一个字段(qtyLock):Job Record 的行、登记表、交接、完成包一个字没动,项目的更新时间也没动。', '',
      `共 ${projects.length} 个项目补了锁:4 栏行 ${rows} 行、硬件登记表 ${recs} 份。`, '',
      ...(projects.length ? [
        '| 编号 | 项目 | 交接 | 4 栏行 | 硬件登记表 | 说明 |', '|---|---|---|---|---|---|',
        ...projects.map((x) => `| ${no(x.serial)} | ${cell(x.name)} | ${x.frozen ? 'PM 已接单' : '已提交,PM 还没接单'} | ${x.rows} | ${x.recs} | ${x.frozen ? '已锁定,不再变' : 'PM 接单前 Job Record 有改动会重新锁,接单后不再变'} |`),
        '',
      ] : []),
      `没补的:没走交接(含售前记录)${skipped.noHandover} 个;完成包已批准 ${skipped.approved} 个;已交接但 Job Record 没有内容 ${skipped.empty} 个${skipped.locked ? `;已经锁过 ${skipped.locked} 个` : ''}。`,
      '这些项目的 Job Record 页和升级前一样,没有「交接时」那一栏。', '',
      '回退:先 pm2 stop audax,再跑 scripts\\req102-rollback.bat(不带参数只报告;--apply 才写库,会先备份)。',
    ];
    fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    console.log(`[REQ-102] 交接数量补锁:${projects.length} 个项目、${rows} 行,报告 ${file}`);
  } catch (e) {
    console.warn('[REQ-102] 补锁报告没写成(数据已补,不影响使用):', e);
  }
  return { projects, skipped, file };
}

/* why:backfill = 上线时补的、没人用过;real = Sales 真正交接时锁的(或补锁后按正常规则重新锁过、PM 接过单);done = PM 填过实际完成 */
export interface Rb102Row { id: string; name: string; serial?: number; why: 'backfill' | 'real' | 'done'; rows: number; done: number }
export interface Rb102Result { ran: boolean; mark: boolean; drop: Rb102Row[]; keep: Rb102Row[] }

export function rollback102(d: Db, opts: { apply: boolean; all?: boolean }): Rb102Result {
  const mark = !!d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_102);
  const all = d.prepare('SELECT id, data FROM projects ORDER BY rowid').all() as { id: string; data: string }[];
  const drop: Rb102Row[] = [], keep: Rb102Row[] = [];
  const todo: { id: string; o: Project }[] = [];
  for (const r of all) {
    let o: Project;
    try { o = JSON.parse(r.data) as Project; } catch { continue; }
    if (!o || typeof o !== 'object' || !FIELDS_102.some((k) => k in o)) continue;
    const done = (o.qtyDone ? 1 : 0) + (o.qtyDoneLog?.length || 0);
    const why: Rb102Row['why'] = done ? 'done' : o.qtyLock?.backfill ? 'backfill' : 'real';
    const row: Rb102Row = { id: r.id, name: o.name || '', ...(typeof o.serial === 'number' ? { serial: o.serial } : {}), why, rows: o.qtyLock?.rows?.length || 0, done };
    if (why === 'backfill' || opts.all) { drop.push(row); todo.push({ id: r.id, o }); } else keep.push(row);
  }
  const ran = mark || drop.length + keep.length > 0;
  if (opts.apply && ran) {
    const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
    d.transaction(() => {
      for (const { id, o } of todo) {
        for (const k of FIELDS_102) delete o[k];
        upd.run(JSON.stringify(o), id);
      }
      d.prepare('DELETE FROM meta WHERE key = ?').run(MIG_102);
    })();
  }
  return { ran, mark, drop, keep };
}
