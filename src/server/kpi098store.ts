/* ===== REQ-098 · 建表、读写(只用传进来的库,不 import db.ts)=====
   只加两张表,原来的表一个字段不动:
     k98_fix        建议补训点过的结果:季度、谁、质量分的哪一项、add(加入计划)/ skip(这次不加)、当时的分数和短板线、
                   每个模块怎么处理的(mods)、排进了哪份计划的第几周、谁点的。一个人一个季度一项只有一行。
     k98_monthly  每月改进项多出来的:对应的模块、当时怎么处理的、下一次记的时候问的「改善了没有」。
                   和 kq_monthly 一行对一行(month + pm);kq_monthly 自己不动。
   排进计划的模块就是 tr_plan_item 里普通的一行(kind = mod);「来自 KPI / 来自改进项」是从上面两张表现算的。 */
import type Database from 'better-sqlite3';
import type { ImproveResult, ModFrom, ModHow } from '@/lib/kpi098';

type Db = Database.Database;
export const TABLES_098 = ['k98_fix', 'k98_monthly'];
const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
export const has098 = (d: Db) => hasTable(d, 'k98_fix') && hasTable(d, 'k98_monthly');

export function ensure098(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS k98_fix (id INTEGER PRIMARY KEY AUTOINCREMENT, quarter TEXT NOT NULL, pm TEXT NOT NULL, item TEXT NOT NULL, action TEXT NOT NULL,
      score REAL, line REAL, mods TEXT NOT NULL DEFAULT '[]', plan INTEGER, week INTEGER, by TEXT NOT NULL, at INTEGER NOT NULL, UNIQUE (quarter, pm, item));
    CREATE INDEX IF NOT EXISTS k98_fix_pm ON k98_fix(pm);
    CREATE TABLE IF NOT EXISTS k98_monthly (month TEXT NOT NULL, pm TEXT NOT NULL, mod TEXT NOT NULL DEFAULT '', how TEXT NOT NULL DEFAULT '', plan INTEGER, week INTEGER,
      result TEXT NOT NULL DEFAULT '', result_by TEXT NOT NULL DEFAULT '', result_at INTEGER, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (month, pm));
  `);
}

const j = <T,>(x: unknown, d: T): T => { try { const v = JSON.parse(String(x ?? '')); return v ?? d; } catch { return d; } };

/* ── 建议补训 ── */
export interface FixRow098 { id: number; quarter: string; pm: string; item: string; action: 'add' | 'skip'; score: number | null; line: number | null; mods: { id: string; how: ModHow }[]; plan: number | null; week: number | null; by: string; at: number }
type FRaw = Omit<FixRow098, 'mods'> & { mods: string };
const toFix = (r: FRaw): FixRow098 => ({ ...r, mods: j<{ id: string; how: ModHow }[]>(r.mods, []) });
export const fixRows098 = (d: Db, where = '1 = 1', ...args: unknown[]): FixRow098[] =>
  (has098(d) ? (d.prepare(`SELECT * FROM k98_fix WHERE ${where} ORDER BY id`).all(...args) as FRaw[]).map(toFix) : []);
export const getFix098 = (d: Db, quarter: string, pm: string, item: string) => fixRows098(d, 'quarter = ? AND pm = ? AND item = ?', quarter, pm, item)[0] || null;
export function putFix098(d: Db, o: { quarter: string; pm: string; item: string; action: 'add' | 'skip'; score: number; line: number; mods: { id: string; how: ModHow }[]; plan: number | null; week: number | null; by: string; at: number }) {
  d.prepare('INSERT INTO k98_fix (quarter, pm, item, action, score, line, mods, plan, week, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(o.quarter, o.pm, o.item, o.action, o.score, o.line, JSON.stringify(o.mods), o.plan, o.week, o.by, o.at);
}
export const delFix098 = (d: Db, id: number) => d.prepare('DELETE FROM k98_fix WHERE id = ?').run(id);

/* ── 改进项多出来的 ── */
export interface MonthX { month: string; pm: string; mod: string; how: ModHow | ''; plan: number | null; week: number | null; result: ImproveResult; resultBy: string; resultAt: number | null; by: string; at: number }
type MRaw = { month: string; pm: string; mod: string; how: string; plan: number | null; week: number | null; result: string; result_by: string; result_at: number | null; by: string; at: number };
const toX = (r: MRaw): MonthX => ({ month: r.month, pm: r.pm, mod: r.mod || '', how: (r.how || '') as ModHow | '', plan: r.plan, week: r.week, result: (r.result === 'yes' || r.result === 'no' ? r.result : '') as ImproveResult, resultBy: r.result_by || '', resultAt: r.result_at, by: r.by, at: r.at });
export const monthX = (d: Db, pm?: string): MonthX[] =>
  (!has098(d) ? [] : ((pm ? d.prepare('SELECT * FROM k98_monthly WHERE pm = ?').all(pm) : d.prepare('SELECT * FROM k98_monthly').all()) as MRaw[]).map(toX));
export const getMonthX = (d: Db, month: string, pm: string) => monthX(d, pm).find((x) => x.month === month) || null;
/* 对应的模块(换了才重新处理;how / plan / week 跟着这一次的处理结果) */
export function putMonthMod(d: Db, o: { month: string; pm: string; mod: string; how: ModHow | ''; plan: number | null; week: number | null; by: string; at: number }) {
  d.prepare(`INSERT INTO k98_monthly (month, pm, mod, how, plan, week, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(month, pm) DO UPDATE SET mod = excluded.mod, how = excluded.how, plan = excluded.plan, week = excluded.week, by = excluded.by, at = excluded.at`)
    .run(o.month, o.pm, o.mod, o.how, o.plan, o.week, o.by, o.at);
}
/* 「改善了没有」;result = '' 清掉 */
export function putMonthResult(d: Db, o: { month: string; pm: string; result: ImproveResult; by: string; at: number }) {
  d.prepare(`INSERT INTO k98_monthly (month, pm, result, result_by, result_at, by, at) VALUES (?, ?, ?, ?, ?, '', ?)
    ON CONFLICT(month, pm) DO UPDATE SET result = excluded.result, result_by = excluded.result_by, result_at = excluded.result_at`)
    .run(o.month, o.pm, o.result, o.result ? o.by : '', o.result ? o.at : null, o.at);
}
export const delMonthX = (d: Db, month: string, pm: string) => { if (has098(d)) d.prepare('DELETE FROM k98_monthly WHERE month = ? AND pm = ?').run(month, pm); };

/* ── 个人计划那边要的:这个人哪些模块是「来自 KPI / 来自改进项」 ──
   加入计划时处理成 added / inplan / queued 的才算(已经过关、停用的没加,不标);两边都有时写「来自 KPI」 */
export function fromTags098(d: Db, user: string): Record<string, ModFrom> {
  const out: Record<string, ModFrom> = {};
  if (!has098(d)) return out;
  const live = (h: string) => h === 'added' || h === 'inplan' || h === 'queued';
  for (const x of monthX(d, user)) if (x.mod && live(x.how)) out[x.mod] = 'monthly';
  for (const r of fixRows098(d, "pm = ? AND action = 'add'", user)) for (const m of r.mods) if (live(m.how)) out[m.id] = 'kpi';
  return out;
}

/* 用户改名:两张表里的名字跟着改 */
export function rename098(d: Db, oldName: string, newName: string) {
  if (!has098(d)) return;
  d.prepare('UPDATE OR IGNORE k98_fix SET pm = ? WHERE pm = ?').run(newName, oldName);
  d.prepare('UPDATE k98_fix SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE OR IGNORE k98_monthly SET pm = ? WHERE pm = ?').run(newName, oldName);
  d.prepare('UPDATE k98_monthly SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE k98_monthly SET result_by = ? WHERE result_by = ?').run(newName, oldName);
}

/* 回退:去掉这两张表(先由脚本导出)。kq_monthly、个人计划里已经排的模块、已经开的模块都不动 */
export function rollback098(d: Db, apply: boolean): { counts: Record<string, number>; planItems: { pm: string; mod: string; from: string; plan: number | null; week: number | null }[] } {
  const counts: Record<string, number> = {};
  for (const t of TABLES_098) counts[t] = hasTable(d, t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : 0;
  const planItems: { pm: string; mod: string; from: string; plan: number | null; week: number | null }[] = [];
  for (const r of fixRows098(d, "action = 'add'")) for (const m of r.mods) if (m.how === 'added' || m.how === 'queued' || m.how === 'inplan') planItems.push({ pm: r.pm, mod: m.id, from: `KPI ${r.quarter} ${r.item}(${m.how})`, plan: r.plan, week: m.how === 'added' ? r.week : null });
  for (const x of monthX(d)) if (x.mod && x.how && x.how !== 'passed' && x.how !== 'off') planItems.push({ pm: x.pm, mod: x.mod, from: `改进项 ${x.month}(${x.how})`, plan: x.plan, week: x.how === 'added' ? x.week : null });
  if (apply) d.transaction(() => { for (const t of TABLES_098) d.exec(`DROP TABLE IF EXISTS ${t}`); })();
  return { counts, planItems };
}
