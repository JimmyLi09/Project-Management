/* ===== REQ-087 · 只给某一个人加的额外培训内容:表、读写、操作(权限在这里判) =====
   只加一张表 tr_extra(一条内容一行;讲解每次的打分以 JSON 存在 scores 里,一次不删)。不改任何已有的表和数据。
   不影响过关、转正条件、出关考核、能力矩阵的级别、晋级条件、派项目限制:那些代码都不读这张表。
   权限(需求 §2.4,前端也按这个显示按钮):
   - 加、改、删、签核、打分:PD / BD 和这个人现在的带教人(换了带教人,新带教人接着做;「谁加的」不变);其他人 403;不能给自己加
   - 读文档类的「我读完了」:只有本人(别人 403)
   - 看:本人、他的带教人、PD / BD(在 /api/train 的数据里按这个发)
   已完成的不能改、不能删(是记录)。账号停用 / 删除:记录留着,不再出现在提醒里(停用 / 删除的人不在名单里)。
   只用传进来的库(不 import db.ts),单元测试可以直接调。 */
import type Database from 'better-sqlite3';
import { TrainError, bad, deny } from './trainErr';
import { rubricResult, type TrainConfig } from '@/lib/train';
import { EXTRA_TEXT_MAX, isExtraKind, lateDays, textLen, validDay, type ExtraItem, type ExtraKind, type ExtraLate, type ExtraScore } from '@/lib/extra087';

type Db = Database.Database;
export const TABLE_087 = 'tr_extra';

export function ensure087(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_extra (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, text TEXT NOT NULL, kind TEXT NOT NULL,
      doc_id TEXT NOT NULL DEFAULT '', due TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo',
      added_by TEXT NOT NULL DEFAULT '', added_at INTEGER NOT NULL, done_by TEXT NOT NULL DEFAULT '', done_at INTEGER,
      comment TEXT NOT NULL DEFAULT '', scores TEXT NOT NULL DEFAULT '[]',
      updated_by TEXT NOT NULL DEFAULT '', updated_at INTEGER, seen_at INTEGER);
    CREATE INDEX IF NOT EXISTS tr_extra_user ON tr_extra(user);
  `);
}

type Row = { id: number; user: string; text: string; kind: string; doc_id: string; due: string; status: string; added_by: string; added_at: number; done_by: string; done_at: number | null; comment: string; scores: string; seen_at: number | null };
const parseScores = (s: string): ExtraScore[] => { try { const x = JSON.parse(s || '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
const getRow = (d: Db, id: number) => d.prepare('SELECT * FROM tr_extra WHERE id = ?').get(id) as Row | undefined;
const titlesOf = (d: Db, ids: string[]): Record<string, string> => {
  const u = [...new Set(ids.filter(Boolean))];
  if (!u.length) return {};
  return Object.fromEntries((d.prepare(`SELECT id, title FROM kb_docs WHERE id IN (${u.map(() => '?').join(',')})`).all(...u) as { id: string; title: string }[]).map((r) => [r.id, r.title]));
};
const opened = (d: Db, user: string, docId: string) => !!d.prepare('SELECT 1 FROM kb_reads WHERE user = ? AND doc_id = ?').get(user, docId);

/* 这几个人的额外内容(按加的先后);today = 本地日期 YYYY-MM-DD,算「已超 N 天」 */
export function extrasOf(d: Db, users: string[], today: string): ExtraItem[] {
  if (!users.length) return [];
  const rows = d.prepare(`SELECT * FROM tr_extra WHERE user IN (${users.map(() => '?').join(',')}) ORDER BY id`).all(...users) as Row[];
  const titles = titlesOf(d, rows.map((r) => r.doc_id));
  return rows.map((r) => ({
    id: r.id, user: r.user, text: r.text, kind: (isExtraKind(r.kind) ? r.kind : 'task') as ExtraKind,
    docId: r.doc_id || '', docTitle: r.doc_id ? titles[r.doc_id] || '' : '', docRead: !!r.doc_id && opened(d, r.user, r.doc_id),
    due: r.due || '', status: r.status === 'done' ? 'done' : 'todo',
    addedBy: r.added_by, addedAt: r.added_at, doneBy: r.done_by || '', doneAt: r.done_at ?? null,
    comment: r.comment || '', scores: parseScores(r.scores),
    overdueDays: r.status === 'done' ? 0 : lateDays(r.due, today),
    seen: r.seen_at != null,
  }));
}
export const lateOf = (items: ExtraItem[]): ExtraLate[] => items.filter((x) => x.overdueDays > 0).map((x) => ({ id: x.id, user: x.user, text: x.text, kind: x.kind, due: x.due, days: x.overdueDays }));

/* 「我的待办」:新加给我、我还没点「知道了」的(只通知一次;已完成的不再提) */
export function extraTodos(d: Db, me: string, today: string): ExtraItem[] {
  return extrasOf(d, [me], today).filter((x) => !x.seen && x.status === 'todo');
}
export function markSeen(d: Db, me: string, ids: number[], now: number): number {
  const list = ids.filter((x) => Number.isInteger(x) && x > 0);
  if (!list.length) return 0;
  return d.prepare(`UPDATE tr_extra SET seen_at = ? WHERE user = ? AND seen_at IS NULL AND id IN (${list.map(() => '?').join(',')})`).run(now, me, ...list).changes;
}

/* ── 操作 ── */
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
export const OPS_087 = new Set(['extraAdd', 'extraEdit', 'extraDel', 'extraSign', 'extraScore', 'extraRead']);
export interface Ctx087 {
  me: { name: string; admin: boolean };
  cfg: TrainConfig;
  canManage: (who: string) => boolean;   // PD / BD,或者这个人现在的带教人
  inList: (who: string) => boolean;      // 在培训名单里(REQ-085 的名单:没停用、没删除)
}
const noManage = () => deny('只有 PD / BD 和这个人的带教人可以操作额外培训内容', 'Only PD / BD and this person’s mentor can manage extra training items');

function fields(d: Db, b: Body) {
  const text = String(b.text ?? '').trim();
  if (!text) throw bad('请写培训内容', 'Describe the training item');
  if (textLen(text) > EXTRA_TEXT_MAX) throw bad(`内容最多 ${EXTRA_TEXT_MAX} 个字`, `At most ${EXTRA_TEXT_MAX} characters`);
  const kind = s(b.kind, 20);
  if (!isExtraKind(kind)) throw bad('请选类型:读文档、实操任务或讲解', 'Choose a type: reading, practical task or presentation');
  const docId = kind === 'doc' ? s(b.docId, 80) : '';
  if (docId && !d.prepare('SELECT 1 FROM kb_docs WHERE id = ?').get(docId)) throw bad('找不到这篇知识库文档', 'Knowledge-base document not found');
  const due = s(b.due, 20);
  if (due && !validDay(due)) throw bad('建议完成日期不对', 'Invalid suggested date');
  return { text, kind, docId, due };
}
function item(d: Db, ctx: Ctx087, b: Body): Row {
  const r = getRow(d, Math.round(Number(b.id)));
  if (!r) throw bad('找不到这条培训内容', 'Training item not found');
  if (!ctx.canManage(r.user) || r.user === ctx.me.name) throw noManage();
  return r;
}
const notDone = (r: Row, zh: string, en: string) => { if (r.status === 'done') throw new TrainError(`${zh} / ${en}`, 409); };

export function act087(d: Db, ctx: Ctx087, op: string, b: Body, now: number): unknown {
  const me = ctx.me.name;
  switch (op) {
    case 'extraAdd': {
      const who = s(b.user, 60);
      if (who === me) throw deny('不能给自己加培训内容', 'You cannot add training items for yourself');
      if (!ctx.canManage(who)) throw noManage();
      if (!ctx.inList(who)) throw bad('这个人不在培训名单里(或账号已停用)', 'This person is not on the training list (or the account is disabled)');
      const f = fields(d, b);
      const id = Number(d.prepare('INSERT INTO tr_extra (user, text, kind, doc_id, due, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(who, f.text, f.kind, f.docId, f.due, me, now).lastInsertRowid);
      return { id };
    }
    case 'extraEdit': {
      const r = item(d, ctx, b);
      notDone(r, '已完成的不能改', 'A finished item cannot be edited');
      const f = fields(d, b);
      if (f.kind !== r.kind && parseScores(r.scores).length) throw bad('已经打过分了,不能改类型', 'Already scored — the type cannot change');
      d.prepare('UPDATE tr_extra SET text = ?, kind = ?, doc_id = ?, due = ?, updated_by = ?, updated_at = ? WHERE id = ?').run(f.text, f.kind, f.docId, f.due, me, now, r.id);
      return { id: r.id };
    }
    case 'extraDel': {
      const r = item(d, ctx, b);
      notDone(r, '已完成的不能删', 'A finished item cannot be deleted');
      d.prepare('DELETE FROM tr_extra WHERE id = ?').run(r.id);
      return { id: r.id };
    }
    case 'extraSign': {
      const r = item(d, ctx, b);
      if (r.kind !== 'task') throw bad('这一条不是实操任务', 'This item is not a practical task');
      notDone(r, '已经签核了', 'Already signed off');
      d.prepare("UPDATE tr_extra SET status = 'done', done_by = ?, done_at = ?, comment = ? WHERE id = ?").run(me, now, s(b.comment, 2000), r.id);
      return { id: r.id };
    }
    case 'extraScore': {
      const r = item(d, ctx, b);
      if (r.kind !== 'present') throw bad('这一条不是讲解', 'This item is not a presentation');
      notDone(r, '已经通过了', 'Already passed');
      const n = ctx.cfg.rubrics.present.items.length;
      const raw = Array.isArray(b.scores) ? b.scores : [];
      const scores = raw.slice(0, n).map((x) => ({ s: Math.round(Number((x as { s?: unknown })?.s)), c: s((x as { c?: unknown })?.c, 500) }));
      if (scores.length !== n) throw bad(`${n} 项都要打分`, `Score all ${n} items`);
      const res = rubricResult(scores.map((x) => x.s), ctx.cfg.pass);
      if (!res.valid) throw bad('每项 1 – 5 分', 'Each item is scored 1 – 5');
      const list = [...parseScores(r.scores), { scores, avg: res.avg, passed: res.passed, comment: s(b.comment, 2000), by: me, at: now }];
      if (res.passed) d.prepare("UPDATE tr_extra SET scores = ?, status = 'done', done_by = ?, done_at = ? WHERE id = ?").run(JSON.stringify(list), me, now, r.id);
      else d.prepare('UPDATE tr_extra SET scores = ? WHERE id = ?').run(JSON.stringify(list), r.id);
      return res;
    }
    case 'extraRead': {
      const r = getRow(d, Math.round(Number(b.id)));
      if (!r) throw bad('找不到这条培训内容', 'Training item not found');
      if (r.user !== me) throw deny('只有本人可以勾「我读完了」', 'Only the learner can tick “I have read it”');
      if (r.kind !== 'doc') throw bad('这一条由带教人签核或打分', 'Your mentor signs off or scores this item');
      notDone(r, '已经勾过了', 'Already ticked');
      if (r.doc_id && !opened(d, me, r.doc_id)) throw bad('先打开这篇文档', 'Open the document first');
      d.prepare("UPDATE tr_extra SET status = 'done', done_by = ?, done_at = ? WHERE id = ?").run(me, now, r.id);
      return { id: r.id };
    }
    default:
      throw bad('不认识的操作', 'Unknown action');
  }
}

/* 改名(REQ-051):谁的、谁加的、谁完成的、谁改的、每次打分的人 */
export function rename087(d: Db, oldName: string, newName: string) {
  for (const c of ['user', 'added_by', 'done_by', 'updated_by']) d.prepare(`UPDATE tr_extra SET ${c} = ? WHERE ${c} = ?`).run(newName, oldName);
  const rows = d.prepare("SELECT id, scores FROM tr_extra WHERE scores LIKE '%' || ? || '%'").all(JSON.stringify(oldName)) as { id: number; scores: string }[];
  for (const r of rows) {
    const list = parseScores(r.scores);
    if (!list.some((x) => x.by === oldName)) continue;
    d.prepare('UPDATE tr_extra SET scores = ? WHERE id = ?').run(JSON.stringify(list.map((x) => (x.by === oldName ? { ...x, by: newName } : x))), r.id);
  }
}
