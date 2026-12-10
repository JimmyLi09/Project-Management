/* ===== REQ-086 · 7 个业务以外加培训业务:加、改名、停用 / 启用、删除(都只有 PD / BD,权限在 train062 的 act 里判) =====
   存在 tr_config 里 key = 'bizx' 的一行(trainStore 的 readBizx / writeBizx)。级别、路径、题库都用原来的表,按业务的 key 存,不加表。
   原来 7 个业务不能改名、停用、删除(它们不在这一行里,这里的操作只认这一行里的 key)。 */
import type Database from 'better-sqlite3';
import { BIZX_MAX, checkBizName, cleanName, customStages, delBlockers, keyPrefix, newBizKey, renameStages, type BizUsage, type XBizRow } from '@/lib/biz086';
import { isTrainBiz, type Promo } from '@/lib/train';
import { bad } from './trainErr';
import { readBizx, writeBizx } from './trainStore';

type Db = Database.Database;
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const j = <T,>(v: string | null | undefined, d: T): T => { try { return v ? (JSON.parse(v) as T) : d; } catch { return d; } };

function target(list: XBizRow[], key: string): XBizRow {
  if (isTrainBiz(key)) throw bad('原来 7 个业务不能改名、停用、删除', 'The original 7 services cannot be renamed, disabled or deleted');
  const x = list.find((y) => y.key === key);
  if (!x) throw bad('没有这个业务', 'No such service');
  return x;
}

export function addBiz(d: Db, b: Body, by: string, now: number): XBizRow {
  const list = readBizx(d);
  if (list.length >= BIZX_MAX) throw bad(`最多加 ${BIZX_MAX} 个业务`, `At most ${BIZX_MAX} extra services`);
  const err = checkBizName(list, b.zh, b.en);
  if (err) throw bad(err.zh, err.en);
  const name = cleanName(b.zh, b.en);
  const x: XBizRow = { key: newBizKey(list.map((y) => y.key)), ...name, stages: customStages(name.zh, name.en), at: now, by };
  writeBizx(d, [...list, x], by, now);
  return x;
}

export function renameBiz(d: Db, b: Body, by: string, now: number): XBizRow {
  const list = readBizx(d);
  const x = target(list, s(b.key, 20));
  const err = checkBizName(list, b.zh, b.en, x.key);
  if (err) throw bad(err.zh, err.en);
  const name = cleanName(b.zh, b.en);
  const next: XBizRow = { ...x, ...name, stages: renameStages(x.stages, { zh: x.zh, en: x.en }, name) };
  writeBizx(d, list.map((y) => (y.key === x.key ? next : y)), by, now);
  return next;
}

/* 停用:不能再给人开这条路径;已经开了的继续;矩阵里这一列留着。on = false 是重新启用 */
export function setBizOff(d: Db, b: Body, by: string, now: number): XBizRow {
  const list = readBizx(d);
  const x = target(list, s(b.key, 20));
  const off = b.off !== false;
  const next: XBizRow = { ...x };
  if (off) next.off = true; else delete next.off;
  writeBizx(d, list.map((y) => (y.key === x.key ? next : y)), by, now);
  return next;
}

/* 这个业务现在的用量(删之前查;都是 0 才能删) */
export function bizUsage(d: Db, key: string): BizUsage {
  const has = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
  const n = (sql: string, ...a: unknown[]) => Number((d.prepare(sql).get(...a) as { n: number } | undefined)?.n || 0);
  const pre = `${keyPrefix(key)}%`;
  const users = new Set<string>();
  for (const t of ['skill_levels', 'skill_log']) if (has.has(t)) for (const r of d.prepare(`SELECT DISTINCT user FROM ${t} WHERE biz = ?`).all(key) as { user: string }[]) users.add(r.user);
  const quiz = (d.prepare('SELECT questions FROM tr_quiz WHERE key LIKE ?').all(pre) as { questions: string }[]).reduce((a, r) => a + j<unknown[]>(r.questions, []).length, 0);
  const promo = j<Promo[]>((d.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string } | undefined)?.value, [])
    .filter((p) => (p.matrix || []).some((r) => (r.bizs || []).includes(key))).length;
  return {
    levels: users.size,
    tracks: n('SELECT COUNT(DISTINCT user) AS n FROM tr_tracks WHERE biz = ?', key),
    records: n('SELECT COUNT(*) AS n FROM tr_assess WHERE key LIKE ?', pre) + n('SELECT COUNT(*) AS n FROM tr_marks WHERE key LIKE ?', pre) + n('SELECT COUNT(*) AS n FROM tr_passes WHERE key LIKE ?', pre),
    acts: (has.has('skill_acts') ? n('SELECT COUNT(*) AS n FROM skill_acts WHERE biz = ?', key) : 0) + (has.has('skill_reqs') ? n('SELECT COUNT(*) AS n FROM skill_reqs WHERE biz = ?', key) : 0),
    quiz,
    promo,
  };
}

/* 删除:没有任何人有级别、路径、评估记录,题库也是空的,晋级条件也没用到 —— 否则只能停用,写明原因 */
export function delBiz(d: Db, b: Body, by: string, now: number): { key: string } {
  const list = readBizx(d);
  const x = target(list, s(b.key, 20));
  const why = delBlockers(bizUsage(d, x.key));
  if (why.length) {
    throw bad(`「${x.zh}」不能删:${why.map((w) => w.zh).join(';')}。可以停用`, `“${x.en || x.zh}” cannot be deleted: ${why.map((w) => w.en).join('; ')}. You can disable it instead`);
  }
  d.transaction(() => {
    d.prepare('DELETE FROM tr_quiz WHERE key LIKE ?').run(`${keyPrefix(x.key)}%`);   // 空的题库那一行(存过 0 题)
    writeBizx(d, list.filter((y) => y.key !== x.key), by, now);
  })();
  return { key: x.key };
}
