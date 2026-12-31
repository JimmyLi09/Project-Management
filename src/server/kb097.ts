/* ===== REQ-097 · 知识库:每篇文档的「关联」、谁读过、改版提醒重读、工作法文档的顺序(权限在这里判) =====
   「用在」是算出来的,不存:
     · 关卡步骤 —— 读文档指定了它 / 读资料选了它 / 它在某一关「板块阅读」的那个业务 × 板块里 / 它是流程地图那篇;
     · 管理模块(REQ-091)把它挂成教材;
     · 额外培训内容(REQ-087)指定了它 —— 名字只给看得到这个人的账号(本人、带教人、PD / BD),别人只有条数;
     · 团队培训场次(REQ-099)—— 那一条做了以后加在这里。
   「要读这篇的人」= 培训名单里的人,而且:它在他正在走或还没过的关里(免修、已过的关不算);
     或在他要修、还没通过的管理模块的教材里(开着的、出关前提的、排进个人计划的);或有一条还没完成的额外培训内容指定了它。
   谁读过:PD / BD 看到要读这篇的所有人;带教人只看到自己带的人;其他人只看到自己。
   提醒重读:保存时勾了才发 —— 读过旧版、要读这篇的人每人一条(连改几版还是一条);本人打开新版后自动消失。只在平台内。 */
import type Database from 'better-sqlite3';
import { TrainError, bad, deny } from './trainErr';
import { getConfig, kbIndex, mapDocId062, quizInfo, trainUsers, viewOf, type TUser } from './trainStore';
import { matrixPeople } from './train062';
import { openPlan } from './plan092';
import { sessionsWithDoc, teamFor } from './teamTrain';
import { cardMe, cardsOf } from './card082';
import { canReadCards } from '@/lib/card082';
import { allBizKeys, stageNo, type TrainConfig, type TStage } from '@/lib/train';
import { METHOD_BIZ, METHOD_SEC, readState, type DocLinks, type KbMeta, type LinkCard, type Reader, type Reread, type SecNeed, type UsedIn } from '@/lib/kb097';
import { getOrder097, markRead097, putOrder097, putReread, readsOfDoc, readsOfUser, rereadRows } from './kb097store';

export { ORDER_KEY_097, TABLES_097, ensure097, markRead097, rename097, rollback097 } from './kb097store';
export { TrainError as KbError };

type Db = Database.Database;
type Who = { name: string; role: string };
const isAdmin = (u: Who) => u.role === 'director' || u.role === 'bd';
const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const tracksOf = (cfg: TrainConfig): [string, TStage[]][] => [['main', cfg.main], ...Object.entries(cfg.biz)];

type DocRow = { id: string; title: string; biz: string | null; sec: string | null; version: number; updated_at: number; updated_by: string; created_at: number };
const docRow = (d: Db, id: string) => d.prepare('SELECT id, title, biz, sec, version, updated_at, updated_by, created_at FROM kb_docs WHERE id = ?').get(id) as DocRow | undefined;
/* 现在这一版是什么时候、谁存的(附件、标签变动不算改版) */
function verOf(d: Db, doc: DocRow): { version: number; at: number; by: string } {
  const v = d.prepare('SELECT at, by FROM kb_versions WHERE doc_id = ? AND version = ?').get(doc.id, doc.version) as { at: number; by: string } | undefined;
  return { version: doc.version, at: v?.at ?? doc.created_at, by: v?.by || doc.updated_by };
}

/* ── 一个人要读哪些文档 ── */
type ExtraRow = { id: number; user: string; text: string; doc_id: string; status: string };
const extraRows = (d: Db, where: string, arg: string) => (hasTable(d, 'tr_extra')
  ? d.prepare(`SELECT id, user, text, doc_id, status FROM tr_extra WHERE ${where} ORDER BY id`).all(arg) : []) as ExtraRow[];
export function needDocs(d: Db, name: string, now: number, cfg: TrainConfig = getConfig(d)): Set<string> {
  const out = new Set<string>();
  const v = viewOf(d, name, now, cfg);
  for (const st of v.stages) {
    if (st.status !== 'open' && st.status !== 'locked') continue;   // 已过、免修的关不算
    for (const x of [...st.steps, ...st.gate]) for (const doc of x.docs || []) out.add(doc.id);
  }
  const planned = new Set((openPlan(d, name)?.items || []).filter((i) => i.kind === 'mod').map((i) => i.ref));
  const docsOf = new Map(cfg.mods.map((m) => [m.id, m.docs || []]));
  for (const m of v.exit?.mods || []) {
    if (m.off || m.state === 'passed' || !(m.on || m.required || planned.has(m.id))) continue;
    for (const id of docsOf.get(m.id) || []) out.add(id);
  }
  for (const r of extraRows(d, "user = ? AND doc_id <> '' AND status <> 'done'", name)) out.add(r.doc_id);
  return out;
}
const rosterOf = (d: Db, users: TUser[] = trainUsers(d)) => matrixPeople(d, users);

/* ── 一篇文档的「关联」 ── */
export function linksOf(d: Db, user: Who, docId: string, now = Date.now()): DocLinks {
  const doc = docRow(d, docId);
  if (!doc) throw new TrainError('文档不存在 / Document not found', 404);
  const cfg = getConfig(d);
  const users = trainUsers(d);
  const admin = isAdmin(user);
  const mentees = users.filter((u) => u.mentor === user.name && !u.deleted && !u.disabled).map((u) => u.name);
  const roster = rosterOf(d, users);

  /* 用在 */
  const used: UsedIn[] = [];
  const mapId = mapDocId062(d);
  for (const [track, stages] of tracksOf(cfg)) {
    for (const s of stages) for (const st of [...s.steps, ...s.gate]) {
      let how: 'doc' | 'docset' | 'map' | null = null;
      if (st.kind === 'doc') {
        if (st.map) how = mapId === docId ? 'map' : null;
        else if (Array.isArray(st.docIds)) how = st.docIds.includes(docId) ? 'doc' : null;
        else how = st.docId === docId ? 'doc' : null;
      } else if (st.kind === 'docset') {
        how = !!doc.biz && doc.biz === (st.biz === 'cur' ? track : st.biz || '') && doc.sec === (st.sec || '') ? 'docset' : null;
      }
      if (how) used.push({ kind: 'stage', track, sid: s.id, step: st.id, how, sec: how === 'docset' ? st.sec || '' : '', zh: st.zh, en: st.en || st.zh });
    }
  }
  for (const m of cfg.mods) if ((m.docs || []).includes(docId)) used.push({ kind: 'mod', id: m.id, zh: m.zh, en: m.en || m.zh, off: !!m.off });
  /* REQ-099:挂了这篇当教材的团队培训场次。REQ-101:整个规划只有 PD / BD 看得到 —— 别人只列自己 / 自己带的人被排进去的那几场 */
  const myTeam = admin ? null : new Set([user.name, ...mentees].flatMap((n) => teamFor(d, n).map((x) => x.id)));
  for (const x of sessionsWithDoc(d, docId)) if (!myTeam || myTeam.has(x.id)) used.push({ kind: 'team', id: x.id, block: x.block, month: x.month, week: x.week, content: x.content });
  let extraMore = 0;
  for (const r of extraRows(d, 'doc_id = ?', docId)) {
    if (admin || r.user === user.name || mentees.includes(r.user)) used.push({ kind: 'extra', id: r.id, user: r.user, text: r.text, done: r.status === 'done' });
    else extraMore++;
  }

  /* 这个业务的小测验有几题(只按业务显示) */
  let quiz: DocLinks['quiz'] = null;
  if (doc.biz && allBizKeys(cfg).includes(doc.biz)) {
    const qi = quizInfo(d);
    let n = 0;
    for (const s of cfg.biz[doc.biz] || []) for (const st of [...s.steps, ...s.gate]) if (st.kind === 'quiz') n += qi[`${doc.biz}.${s.id}.${st.id}`]?.n || 0;
    quiz = { biz: doc.biz, n };
  }

  /* 相关情境卡:关联业务相同的 + 直接挂了这篇的(停用的不列;看不了卡片库的账号不下发 —— REQ-101 起卡片库只有 PD / BD) */
  let cards: LinkCard[] | null = null;
  if (hasTable(d, 'coach_cards') && canReadCards(cardMe(d, user, users))) {
    cards = cardsOf(d).filter((c) => c.active && (c.docId === docId || (!!doc.biz && c.biz === doc.biz)))
      .map((c) => ({ id: c.id, seq: c.seq, title: c.situation, titleEn: c.situationEn || '', via: c.docId === docId ? 'doc' as const : 'biz' as const }));
  }

  /* 谁读过 */
  const ver = verOf(d, doc);
  const rows = readsOfDoc(d, docId);
  const stateOf = (name: string) => readState(rows.get(name), { version: ver.version, verAt: ver.at });
  let readers: Reader[] | null = null;
  let need = false;
  const seeList = admin || mentees.length > 0;
  for (const p of roster) {
    const mine = p.name === user.name;
    const listed = admin || mentees.includes(p.name);
    if (!mine && !(seeList && listed)) continue;
    if (!needDocs(d, p.name, now, cfg).has(docId)) continue;
    if (mine) need = true;
    if (seeList && listed) (readers ||= []).push({ name: p.name, state: stateOf(p.name) });
  }
  if (seeList && !readers) readers = [];
  return { used, extraMore, quiz, cards, readers, mine: stateOf(user.name), need, ver };
}

/* ── 我还没处理的「请重读」 ── */
export const rereadOf = (d: Db, name: string): Reread[] =>
  rereadRows(d, name).map((r) => ({ docId: r.doc_id, title: r.title, titleEn: r.title_en || '', ver: r.ver, at: r.at, by: r.by }));

/* ── 知识库列表页要的:我读的是旧版的文档、我的提醒、(PD / BD)培训要用但还没有文档的板块、工作法文档的顺序 ── */
export function methodIds(d: Db): string[] {
  return (d.prepare('SELECT id FROM kb_docs WHERE biz = ? AND sec = ? ORDER BY created_at, id').all(METHOD_BIZ, METHOD_SEC) as { id: string }[]).map((r) => r.id);
}
export function secNeeds(d: Db, cfg: TrainConfig = getConfig(d)): SecNeed[] {
  const kb = kbIndex(d);
  const out: SecNeed[] = [];
  for (const [track, stages] of tracksOf(cfg)) {
    for (const s of stages) for (const st of [...s.steps, ...s.gate]) {
      if (st.kind !== 'docset') continue;
      const biz = st.biz === 'cur' ? track : st.biz || '', sec = st.sec || '';
      if (!(kb[biz]?.[sec] || []).length) out.push({ biz, sec, stage: stageNo(s.id) });
    }
  }
  return out;
}
export function listMeta(d: Db, user: Who, now = Date.now()): KbMeta {
  void now;
  const admin = isAdmin(user);
  const ids = new Set(methodIds(d));
  return {
    admin,
    stale: readsOfUser(d, user.name).filter((r) => readState(r.row, r) === 'old').map((r) => r.docId),
    reread: rereadOf(d, user.name),
    need: admin ? secNeeds(d) : [],
    order: getOrder097(d).filter((id) => ids.has(id)),
  };
}

/* ── PD / BD 排工作法文档的顺序 ── */
export function setMethodOrder(d: Db, user: Who, ids: unknown, now = Date.now()): string[] {
  void now;
  if (!isAdmin(user)) throw deny('只有 PD / BD 能调整工作法文档的顺序', 'Only PD / BD can reorder the method documents');
  if (!Array.isArray(ids)) throw bad('顺序不对', 'The order is not valid');
  const known = new Set(methodIds(d));
  const next = [...new Set(ids.map(String))].filter((id) => known.has(id)).slice(0, 500);
  putOrder097(d, next);
  return next;
}

/* ── 保存文档以后 ──
   改的人自己算读过这一版。勾了「提醒大家重读」:读的是旧版、要读这篇的人每人一条(已经有一条的改成最新这一版)。返回提醒了谁。 */
export function afterSave(d: Db, docId: string, by: string, remind: boolean, now = Date.now()): string[] {
  const doc = docRow(d, docId);
  if (!doc) return [];
  markRead097(d, by, docId, now);
  if (!remind) return [];
  const cfg = getConfig(d);
  const ver = verOf(d, doc);
  const rows = readsOfDoc(d, docId);
  const out: string[] = [];
  for (const p of rosterOf(d)) {
    if (p.name === by) continue;
    if (readState(rows.get(p.name), { version: ver.version, verAt: ver.at }) !== 'old') continue;   // 没读过的不提醒(他本来就要读);读过这一版的不用
    if (!needDocs(d, p.name, now, cfg).has(docId)) continue;
    putReread(d, p.name, docId, doc.version, by, now);
    out.push(p.name);
  }
  return out;
}
