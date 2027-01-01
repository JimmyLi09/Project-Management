/* ===== REQ-103 · 信息清单表格(服务端)=====
   · 数据只加两样:清单项 / 格上的 infoShots(Latest Info 的图片,在项目那一份 JSON 里),
     和一张小表 ui_prefs103(这个账号在清单表格里多显示哪几栏)。原有的表、原有的字段一个不动。
   · 回退:infoShots 是用户贴进去的图,删了补不回来 —— 默认留着并列出来;--all 才一起去掉。 */
import type Database from 'better-sqlite3';
import { cleanCols103, COLS103_DEFAULT, PREF_COLS_103, type Cols103 } from '../lib/grid103';
import type { ChecklistItem, Project } from '../lib/types';

type Db = Database.Database;
export const PREFS_TABLE_103 = 'ui_prefs103';
const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

export function ensure103(d: Db) {
  d.exec(`CREATE TABLE IF NOT EXISTS ${PREFS_TABLE_103} (user_id INTEGER NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user_id, k))`);
}

/* 现在只有一项设置:清单表格多显示哪几栏。以后要加别的,在这里加一个键和它的清洗函数 */
const CLEAN: Record<string, (v: unknown) => unknown> = { [PREF_COLS_103]: cleanCols103 };
const DEFAULTS: Record<string, unknown> = { [PREF_COLS_103]: COLS103_DEFAULT };
export const isPref103 = (k: string) => Object.prototype.hasOwnProperty.call(CLEAN, k);

export function getPref103(d: Db, userId: number, k: string): unknown {
  if (!isPref103(k)) return null;
  if (!hasTable(d, PREFS_TABLE_103)) return DEFAULTS[k];
  const row = d.prepare(`SELECT v FROM ${PREFS_TABLE_103} WHERE user_id = ? AND k = ?`).get(userId, k) as { v: string } | undefined;
  if (!row) return DEFAULTS[k];
  try { return CLEAN[k](JSON.parse(row.v)); } catch { return DEFAULTS[k]; }
}
export function setPref103(d: Db, userId: number, k: string, value: unknown, now: number): unknown {
  if (!isPref103(k)) return null;
  ensure103(d);
  const v = CLEAN[k](value);
  d.prepare(`INSERT INTO ${PREFS_TABLE_103} (user_id, k, v, at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, k) DO UPDATE SET v = excluded.v, at = excluded.at`).run(userId, k, JSON.stringify(v), now);
  return v;
}
export const colsOf103 = (d: Db, userId: number): Cols103 => getPref103(d, userId, PREF_COLS_103) as Cols103;

/* ── 回退用:哪些项目里有 Latest Info 的图片 ── */
export type InfoShotHit103 = { id: string; name: string; items: number; shots: number };
function eachCell(p: Pick<Project, 'checklist' | 'checklistRemoved'>, fn: (c: { infoShots?: string[] }, it: ChecklistItem) => void) {
  const items: ChecklistItem[] = [
    ...(p.checklist || []).flatMap((g) => g.items || []),
    ...((p.checklistRemoved || []) as { item: ChecklistItem }[]).map((r) => r.item).filter(Boolean),
  ];
  for (const it of items) {
    fn(it, it);
    for (const c of Object.values(it.cells || {})) fn(c, it);
    for (const h of it.history || []) if (h.data) fn(h.data, it);
  }
}
export function infoShotHits103(d: Db): InfoShotHit103[] {
  const out: InfoShotHit103[] = [];
  for (const r of d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[]) {
    if (!r.data.includes('"infoShots"')) continue;
    const p = JSON.parse(r.data) as Project;
    const seen = new Set<ChecklistItem>();
    let shots = 0;
    eachCell(p, (c, it) => { const n = (c.infoShots || []).length; if (n) { shots += n; seen.add(it); } });
    if (shots) out.push({ id: r.id, name: p.name, items: seen.size, shots });
  }
  return out;
}
/* 回退:去掉个人设置那张表;all = true 时连 Latest Info 的图片一起去掉(只动这一个字段,项目的更新时间、版本号不动)。
   返回动了什么;apply = false 只算不动 */
export function rollback103(d: Db, o: { apply: boolean; all?: boolean }): { prefs: number; table: boolean; hits: InfoShotHit103[]; dropped: number } {
  const table = hasTable(d, PREFS_TABLE_103);
  const prefs = table ? (d.prepare(`SELECT COUNT(*) AS n FROM ${PREFS_TABLE_103}`).get() as { n: number }).n : 0;
  const hits = infoShotHits103(d);
  let dropped = 0;
  if (!o.apply) return { prefs, table, hits, dropped };
  const tx = d.transaction(() => {
    if (table) d.exec(`DROP TABLE ${PREFS_TABLE_103}`);
    if (o.all) {
      const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
      for (const h of hits) {
        const row = d.prepare('SELECT data FROM projects WHERE id = ?').get(h.id) as { data: string };
        const p = JSON.parse(row.data) as Project;
        eachCell(p, (c) => { if (c.infoShots) { dropped += c.infoShots.length; delete c.infoShots; } });
        upd.run(JSON.stringify(p), h.id);
      }
    }
  });
  tx();
  return { prefs, table, hits, dropped };
}
