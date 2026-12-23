/* ===== REQ-097 · 知识库的「谁读过 / 改版提醒重读」:表和字段、最底下的读写(只用传进来的库,不 import db.ts) =====
   只加,不改老数据:
   - kb_reads 多 2 个字段:ver(最近一次打开时文档的版本号)、last_at(最近一次打开的时间)。
     原来的 at(第一次打开的时间)照旧只在第一次写、之后不动 —— 回退后那张表就是老代码会记成的样子。
     升级前的记录这 2 个字段是空的:按 at 和「现在这一版存的时间」比,判断读的是不是现在这一版。
   - coach_cards 多 1 个字段:doc_id(这张情境卡挂的那篇知识库文档,选填)。
   - 新表 kb_reread:改版时勾了「提醒大家重读」→ 每人每篇一行(连改几版还是一行,写最新的版本号);
     本人打开过那一版(或更新的)后标 seen_at,不删。
   - app_settings.kbMethodOrder097:「项目管理工作法」文档的顺序(文档 id 的数组;PD / BD 没排过 = 没有这一行)。 */
import type Database from 'better-sqlite3';
import type { ReadRow } from '@/lib/kb097';

type Db = Database.Database;
export const ORDER_KEY_097 = 'kbMethodOrder097';
export const TABLES_097 = ['kb_reread'] as const;
export const READ_COLS_097 = ['ver', 'last_at'] as const;
export const CARD_COL_097 = 'doc_id';

const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const colsOf = (d: Db, t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);

export function ensure097(d: Db) {
  if (hasTable(d, 'kb_reads')) {
    const cols = colsOf(d, 'kb_reads');
    if (!cols.includes('ver')) d.exec('ALTER TABLE kb_reads ADD COLUMN ver INTEGER');
    if (!cols.includes('last_at')) d.exec('ALTER TABLE kb_reads ADD COLUMN last_at INTEGER');
  }
  if (hasTable(d, 'coach_cards') && !colsOf(d, 'coach_cards').includes(CARD_COL_097)) d.exec("ALTER TABLE coach_cards ADD COLUMN doc_id TEXT NOT NULL DEFAULT ''");
  d.exec(`CREATE TABLE IF NOT EXISTS kb_reread (user TEXT NOT NULL, doc_id TEXT NOT NULL, ver INTEGER NOT NULL, at INTEGER NOT NULL,
    by TEXT NOT NULL DEFAULT '', seen_at INTEGER, PRIMARY KEY (user, doc_id))`);
}
const ready = (d: Db) => hasTable(d, 'kb_reread') && colsOf(d, 'kb_reads').includes('ver');

/* 打开一篇文档:第一次记一行(at 以后不动);每次都更新「最近一次打开的时间」和「打开时的版本号」;
   这篇有「请重读」的提醒、而且打开的就是那一版(或更新的)→ 标成看过了。 */
export function markRead097(d: Db, user: string, docId: string, now: number) {
  const doc = d.prepare('SELECT version FROM kb_docs WHERE id = ?').get(docId) as { version: number } | undefined;
  if (!doc) return;
  if (!ready(d)) {   // 还没升级到的库(只在测试里会遇到):照老规矩只记第一次
    d.prepare('INSERT INTO kb_reads (user, doc_id, at) VALUES (?, ?, ?) ON CONFLICT(user, doc_id) DO NOTHING').run(user, docId, now);
    return;
  }
  d.prepare(`INSERT INTO kb_reads (user, doc_id, at, ver, last_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user, doc_id) DO UPDATE SET ver = excluded.ver, last_at = excluded.last_at`).run(user, docId, now, doc.version, now);
  d.prepare('UPDATE kb_reread SET seen_at = ? WHERE user = ? AND doc_id = ? AND seen_at IS NULL AND ver <= ?').run(now, user, docId, doc.version);
}

/* 一篇文档:谁打开过(名字 → 那一行) */
export function readsOfDoc(d: Db, docId: string): Map<string, ReadRow> {
  if (!ready(d)) return new Map();
  return new Map((d.prepare('SELECT user, at, ver, last_at FROM kb_reads WHERE doc_id = ?').all(docId) as { user: string; at: number; ver: number | null; last_at: number | null }[])
    .map((r) => [r.user, { at: r.at, ver: r.ver ?? null, lastAt: r.last_at ?? null }]));
}
/* 一个人:打开过的每一篇(只算还在的文档),带上文档现在的版本和这一版存的时间 */
export function readsOfUser(d: Db, user: string): { docId: string; row: ReadRow; version: number; verAt: number }[] {
  if (!ready(d)) return [];
  return (d.prepare(`SELECT r.doc_id, r.at, r.ver, r.last_at, k.version, k.created_at,
      (SELECT v.at FROM kb_versions v WHERE v.doc_id = k.id AND v.version = k.version) AS ver_at
    FROM kb_reads r JOIN kb_docs k ON k.id = r.doc_id WHERE r.user = ?`).all(user) as { doc_id: string; at: number; ver: number | null; last_at: number | null; version: number; created_at: number; ver_at: number | null }[])
    .map((r) => ({ docId: r.doc_id, row: { at: r.at, ver: r.ver ?? null, lastAt: r.last_at ?? null }, version: r.version, verAt: r.ver_at ?? r.created_at }));
}

/* 提醒:每人每篇一行 */
export function putReread(d: Db, user: string, docId: string, ver: number, by: string, now: number) {
  d.prepare(`INSERT INTO kb_reread (user, doc_id, ver, at, by, seen_at) VALUES (?, ?, ?, ?, ?, NULL)
    ON CONFLICT(user, doc_id) DO UPDATE SET ver = excluded.ver, at = excluded.at, by = excluded.by, seen_at = NULL`).run(user, docId, ver, now, by);
}
export const rereadRows = (d: Db, user: string) => (ready(d)
  ? d.prepare(`SELECT r.doc_id, r.ver, r.at, r.by, k.title, k.title_en FROM kb_reread r JOIN kb_docs k ON k.id = r.doc_id
      WHERE r.user = ? AND r.seen_at IS NULL ORDER BY r.at DESC, r.doc_id`).all(user)
  : []) as { doc_id: string; ver: number; at: number; by: string; title: string; title_en: string }[];

/* 情境卡挂的文档(字段是这一条加的;没升级到的库里没有这个字段 → 不写) */
export function setCardDoc(d: Db, cardId: string, docId: string) {
  if (colsOf(d, 'coach_cards').includes(CARD_COL_097)) d.prepare('UPDATE coach_cards SET doc_id = ? WHERE id = ?').run(docId, cardId);
}

/* 工作法文档的顺序 */
export function getOrder097(d: Db): string[] {
  const r = d.prepare('SELECT value FROM app_settings WHERE key = ?').get(ORDER_KEY_097) as { value: string } | undefined;
  try { const x = r ? JSON.parse(r.value) : []; return Array.isArray(x) ? x.map(String) : []; } catch { return []; }
}
export const putOrder097 = (d: Db, ids: string[]) =>
  d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(ORDER_KEY_097, JSON.stringify(ids));

/* 改名:提醒跟着人走(kb_reads 里的名字在 db.ts 原来那一串表里已经改了) */
export function rename097(d: Db, oldName: string, newName: string) {
  if (!hasTable(d, 'kb_reread')) return;
  d.prepare('UPDATE OR IGNORE kb_reread SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE kb_reread SET by = ? WHERE by = ?').run(newName, oldName);
}

/* 回退:去掉 kb_reads 的 2 个字段、情境卡的 1 个字段、提醒表、工作法顺序那一行(调用的人先导出)。
   kb_reads 的行一行不删:谁、哪篇、第一次打开的时间都留着 ——「打开过才能勾」照旧。 */
export function rollback097(d: Db, apply: boolean): { reads: number; readsVer: number; readCols: string[]; reread: number; cardDocs: number; cardCol: boolean; order: boolean } {
  const n = (sql: string) => (d.prepare(sql).get() as { n: number }).n;
  const readCols = hasTable(d, 'kb_reads') ? colsOf(d, 'kb_reads').filter((c) => (READ_COLS_097 as readonly string[]).includes(c)) : [];
  const cardCol = hasTable(d, 'coach_cards') && colsOf(d, 'coach_cards').includes(CARD_COL_097);
  const out = {
    reads: hasTable(d, 'kb_reads') ? n('SELECT COUNT(*) n FROM kb_reads') : -1,
    readsVer: readCols.includes('ver') ? n('SELECT COUNT(*) n FROM kb_reads WHERE ver IS NOT NULL') : 0,
    readCols,
    reread: hasTable(d, 'kb_reread') ? n('SELECT COUNT(*) n FROM kb_reread') : -1,
    cardDocs: cardCol ? n("SELECT COUNT(*) n FROM coach_cards WHERE doc_id <> ''") : 0,
    cardCol,
    order: hasTable(d, 'app_settings') && !!d.prepare('SELECT 1 FROM app_settings WHERE key = ?').get(ORDER_KEY_097),
  };
  if (apply) {
    d.transaction(() => {
      for (const t of TABLES_097) d.exec(`DROP TABLE IF EXISTS ${t}`);
      for (const c of readCols) d.exec(`ALTER TABLE kb_reads DROP COLUMN ${c}`);
      if (cardCol) d.exec(`ALTER TABLE coach_cards DROP COLUMN ${CARD_COL_097}`);
      if (hasTable(d, 'app_settings')) d.prepare('DELETE FROM app_settings WHERE key = ?').run(ORDER_KEY_097);
    })();
  }
  return out;
}
