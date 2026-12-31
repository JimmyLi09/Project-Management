/* ===== REQ-082 · 情境卡:表、读写、给页面的数据、所有操作(权限在这里判) =====
   只加 2 张表(只用传进来的库,不 import db.ts):
   - coach_cards  卡片库:情况、怎么解释、两个方案(中文 + 可不填的英文)、来自哪个项目、关联业务(空 = 通用)、有没有停用。卡片不删,只停用。
   - coach_draws  每次「抽一题」一行:给谁抽的、哪一周、哪张卡、当时卡片的「情况」(留一份)、打了几分(没打 = NULL)。
   app_settings.rules082:0 – 3 分的说明文字(没存过 = 出厂值)。app_settings.seed082:出厂的 10 张卡导入过了(只导一次)。
   打分时把分数写进这个人那一周的带教记录(REQ-080 的 coach_weeks.scenario),并记下哪张卡(card、card_title):
   - 那一周已经保存过记录 → 只改情境题这一项;
   - 还没保存过 → 先建一条「只有情境题得分」的(draft = 1):别的项还没填,不当成 0;周五「填本周带教记录」的提醒照常。带教人保存本周记录后变成正常的一条。
   权限(REQ-101 起):卡片库 —— 看、新增、修改、停用都只有 PD / BD;其他人 403。
   抽题、打分 —— 这个人的带教人、PD / BD;本人和别人 403。带教人读的时候带 scope = 'draw':只拿到给自己带的人抽到的那一张(含参考答案,打分要对照),
   拿不到整个库。(REQ-082 原来:带教人也能增改、所有 PM 可读。) */
import type Database from 'better-sqlite3';
import { trainUsers, type TUser } from './trainStore';
import { TrainError, bad, deny } from './trainErr';
import { setCardDoc } from './kb097store';
import { coachees, weekOf } from './coach080';
import { BACKFILL_WEEKS, addWeeks, canWriteCoach, weekOfMs } from '@/lib/coach080';
import {
  DEFAULT_CARD_RULES, SEED_CARDS, canDrawCards, canEditCards, canReadCards, cleanCard, pickCard, validScore, validateCardRules,
  type Card, type CardInput, type CardMe, type CardRules, type Draw,
} from '@/lib/card082';
export { TrainError as CardError };

type Db = Database.Database;
export const RULES_KEY_082 = 'rules082';
export const SEED_KEY_082 = 'seed082';
export const TABLES_082 = ['coach_cards', 'coach_draws'] as const;

const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
const putSetting = (d: Db, key: string, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);

export function ensure082(d: Db, now = Date.now()) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS coach_cards (id TEXT PRIMARY KEY, seq INTEGER NOT NULL,
      situation TEXT NOT NULL, explain TEXT NOT NULL DEFAULT '', plan_a TEXT NOT NULL DEFAULT '', plan_b TEXT NOT NULL DEFAULT '',
      situation_en TEXT NOT NULL DEFAULT '', explain_en TEXT NOT NULL DEFAULT '', plan_a_en TEXT NOT NULL DEFAULT '', plan_b_en TEXT NOT NULL DEFAULT '',
      project TEXT NOT NULL DEFAULT '', biz TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
      by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS coach_draws (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, week TEXT NOT NULL, card TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
      score INTEGER, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, scored_by TEXT NOT NULL DEFAULT '', scored_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_coach_draws_user ON coach_draws (user, week);
  `);
  /* 出厂的 10 张卡只导一次(之后带教人改了 / 停用了,不会再被盖回去) */
  if (!setting(d, SEED_KEY_082)) {
    d.transaction(() => {
      if (!(d.prepare('SELECT COUNT(*) n FROM coach_cards').get() as { n: number }).n) SEED_CARDS.forEach((c, i) => insertCard(d, i + 1, c, '', now));
      putSetting(d, SEED_KEY_082, String(now));
    })();
  }
}

/* ── 规则:0 – 3 分的说明 ── */
export function getCardRules(d: Db): CardRules {
  const raw = setting(d, RULES_KEY_082);
  if (!raw) return DEFAULT_CARD_RULES;
  try { const v = validateCardRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_CARD_RULES;
}

/* ── 卡片 ── */
type CardRow = { id: string; seq: number; situation: string; explain: string; plan_a: string; plan_b: string; situation_en: string; explain_en: string; plan_a_en: string; plan_b_en: string; project: string; biz: string; active: number; by: string; at: number; doc_id?: string };
const toCard = (r: CardRow): Card => ({
  id: r.id, seq: r.seq, situation: r.situation, explain: r.explain, planA: r.plan_a, planB: r.plan_b,
  situationEn: r.situation_en, explainEn: r.explain_en, planAEn: r.plan_a_en, planBEn: r.plan_b_en, project: r.project, biz: r.biz, active: !!r.active, by: r.by, at: r.at,
  docId: r.doc_id || '',   // REQ-097:这张卡挂的那篇知识库文档(选填)
});
export const cardsOf = (d: Db): Card[] => (d.prepare('SELECT * FROM coach_cards ORDER BY seq').all() as CardRow[]).map(toCard);
const cardOf = (d: Db, id: string): Card | null => { const r = d.prepare('SELECT * FROM coach_cards WHERE id = ?').get(id) as CardRow | undefined; return r ? toCard(r) : null; };
function insertCard(d: Db, seq: number, c: CardInput, by: string, now: number) {
  d.prepare(`INSERT INTO coach_cards (id, seq, situation, explain, plan_a, plan_b, situation_en, explain_en, plan_a_en, plan_b_en, project, biz, active, by, at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`)
    .run(`c${seq}`, seq, c.situation, c.explain, c.planA, c.planB, c.situationEn, c.explainEn, c.planAEn, c.planBEn, c.project, c.biz, by, now, by, now);
  return `c${seq}`;
}

/* ── 抽题记录 ── */
type DrawRow = { id: number; user: string; week: string; card: string; title: string; score: number | null; by: string; at: number };
const toDraw = (r: DrawRow): Draw => ({ id: r.id, user: r.user, week: r.week, card: r.card, title: r.title, score: r.score ?? null, by: r.by, at: r.at });
export const drawsOf = (d: Db, user: string): Draw[] => (d.prepare('SELECT id, user, week, card, title, score, by, at FROM coach_draws WHERE user = ? ORDER BY at, id').all(user) as DrawRow[]).map(toDraw);

/* ── 给页面的数据 ── */
export function cardMe(d: Db, user: { name: string; role: string }, users: TUser[] = trainUsers(d)): CardMe {
  return {
    name: user.name, role: user.role, admin: user.role === 'director' || user.role === 'bd',
    mentor: users.some((u) => u.mentor === user.name && !u.deleted && !u.disabled),
    coached: coachees(d, users).some((c) => c.name === user.name) || !!d.prepare('SELECT 1 FROM coach_weeks WHERE user = ? LIMIT 1').get(user.name),
  };
}
export interface CardPerson { name: string; draw: Draw | null; recent: Draw[] }
/* scope:
   'lib'  整个卡片库(「情境卡」页签、规则设置):只有 PD / BD;
   'draw' 每周带教里的「抽一题」:带教人、PD / BD。带教人拿到的 cards 只有本周给自己带的人抽到的那几张;
          seen = 自己带的人以前抽过的卡的「情况」(中英文),只用来在历史记录里按界面语言显示标题,没有参考答案;
          hasCards = 库里有没有能抽的卡(按钮能不能点)。 */
export type CardScope = 'lib' | 'draw';
export function cardBundle(d: Db, user: { name: string; role: string }, now = Date.now(), scope: CardScope = 'lib') {
  const users = trainUsers(d);
  const me = cardMe(d, user, users);
  if (scope === 'draw' ? !canDrawCards(me) : !canReadCards(me)) {
    throw scope === 'draw'
      ? deny('抽题和打分只有带教人和 PD / BD 能做', 'Only mentors and PD / BD can draw and score')
      : deny('情境卡库只有 PD / BD 可以打开', 'The scenario card library is for PD / BD only');
  }
  const edit = canEditCards(me);
  const week = weekOfMs(now);
  const all = cardsOf(d);
  const docIds = [...new Set(all.map((c) => c.docId || '').filter(Boolean))];
  const titles: Record<string, string> = docIds.length
    ? Object.fromEntries((d.prepare(`SELECT id, title FROM kb_docs WHERE id IN (${docIds.map(() => '?').join(',')})`).all(...docIds) as { id: string; title: string }[]).map((r) => [r.id, r.title])) : {};
  /* 可以给谁抽题:带教名单里自己带的人(PD / BD:名单里所有人)。别人的抽题记录和得分不给 */
  const mineList = canDrawCards(me) ? coachees(d, users).filter((c) => canWriteCoach(me, c)) : [];
  const drawn = new Set<string>(), past = new Set<string>();
  const people: CardPerson[] = mineList.map((c) => {
    const ds = drawsOf(d, c.name);
    const draw = ds.filter((x) => x.week === week).pop() || null;
    if (draw) drawn.add(draw.card);
    for (const x of ds) past.add(x.card);
    return { name: c.name, draw, recent: ds.filter((x) => x.score != null).reverse().slice(0, 12) };
  });
  const mine = drawsOf(d, me.name).filter((x) => x.score != null).reverse().slice(0, 26);   // 本人答过的题(只有自己的)
  for (const x of mine) past.add(x.card);
  const withDoc = (c: Card) => ({ ...c, docTitle: c.docId ? titles[c.docId] || '' : '' });
  return {
    me: { name: me.name, admin: me.admin, edit },
    rules: getCardRules(d), week, now,
    /* PD / BD:整个库(含停用的;REQ-097:挂的文档带上标题)。带教人:只有本周给自己带的人抽到的那几张 */
    cards: (edit ? all : all.filter((c) => drawn.has(c.id))).map(withDoc),
    hasCards: all.some((c) => c.active),
    seen: edit ? {} : Object.fromEntries(all.filter((c) => past.has(c.id)).map((c) => [c.id, { situation: c.situation, situationEn: c.situationEn }])) as Record<string, { situation: string; situationEn: string }>,
    people,
    mine,
  };
}
export type CardBundle = ReturnType<typeof cardBundle>;

/* ── 操作 ── */
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
export function cardAct(d: Db, user: { name: string; role: string }, b: Body, now = Date.now(), rand: () => number = Math.random): { op: string; user?: string; card?: string; draw?: number } {
  const users = trainUsers(d);
  const me = cardMe(d, user, users);
  const op = s(b.op, 30);
  const needEdit = () => { if (!canEditCards(me)) throw deny('情境卡只有 PD / BD 能新增、修改、停用', 'Only PD / BD can add, edit or disable scenario cards'); };
  const person = (name: string) => {
    const u = users.find((x) => x.name === name && !x.deleted && !x.disabled);
    if (!u) throw bad('没有这个人', 'No such user');
    if (!canWriteCoach(me, u)) throw deny('抽题和打分只有这个人的带教人和 PD / BD 能做', 'Only this person’s mentor and PD / BD can draw and score');
    return u;
  };
  const theCard = () => { const c = cardOf(d, s(b.id, 40)); if (!c) throw bad('没有这张卡', 'No such card'); return c; };
  /* REQ-097:情境卡可以挂一篇知识库文档(选填) */
  const theDoc = () => {
    const id = s(b.docId, 80);
    if (id && !d.prepare('SELECT 1 FROM kb_docs WHERE id = ?').get(id)) throw bad('找不到这篇知识库文档', 'Knowledge-base document not found');
    return id;
  };
  const week = weekOfMs(now);
  switch (op) {
    case 'add': {       // 新增一张卡
      needEdit();
      const v = cleanCard(b);
      if (!v.ok) throw new TrainError(v.error, 400);
      const docId = theDoc();
      const seq = ((d.prepare('SELECT MAX(seq) m FROM coach_cards').get() as { m: number | null }).m || 0) + 1;
      const id = insertCard(d, seq, v.card, me.name, now);
      if (docId) setCardDoc(d, id, docId);
      return { op, card: id };
    }
    case 'edit': {      // 修改(抽题记录里留着当时的「情况」,不跟着变)
      needEdit();
      const c = theCard();
      const v = cleanCard(b);
      if (!v.ok) throw new TrainError(v.error, 400);
      const k = v.card;
      const docId = theDoc();
      setCardDoc(d, c.id, docId);   // REQ-097:不带 docId 保存 = 摘掉
      d.prepare(`UPDATE coach_cards SET situation = ?, explain = ?, plan_a = ?, plan_b = ?, situation_en = ?, explain_en = ?, plan_a_en = ?, plan_b_en = ?, project = ?, biz = ?, by = ?, at = ? WHERE id = ?`)
        .run(k.situation, k.explain, k.planA, k.planB, k.situationEn, k.explainEn, k.planAEn, k.planBEn, k.project, k.biz, me.name, now, c.id);
      return { op, card: c.id };
    }
    case 'toggle': {    // 停用 / 重新启用(停用的不再被抽到;历史记录留着)
      needEdit();
      const c = theCard();
      d.prepare('UPDATE coach_cards SET active = ?, by = ?, at = ? WHERE id = ?').run(b.active ? 1 : 0, me.name, now, c.id);
      return { op, card: c.id };
    }
    case 'draw': {      // 给某个人抽一题(记在本周)
      const u = person(s(b.user, 60));
      const active = cardsOf(d).filter((c) => c.active);
      const id = pickCard(active.map((c) => c.id), drawsOf(d, u.name), week, rand);
      const c = active.find((x) => x.id === id);
      if (!c) throw bad('还没有可以抽的卡(都停用了)', 'There is no card to draw (all are disabled)');
      const r = d.prepare('INSERT INTO coach_draws (user, week, card, title, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(u.name, week, c.id, c.situation, me.name, now);
      return { op, user: u.name, card: c.id, draw: Number(r.lastInsertRowid) };
    }
    case 'score': {     // 打 0 – 3 分 → 写进这个人那一周的带教记录
      const dr = d.prepare('SELECT id, user, week, card, title, score, by, at FROM coach_draws WHERE id = ?').get(Number(b.draw) || 0) as DrawRow | undefined;
      if (!dr) throw bad('没有这次抽题', 'No such draw');
      const u = person(dr.user);
      const score = typeof b.score === 'string' && /^\d$/.test(b.score.trim()) ? Number(b.score) : b.score;
      if (!validScore(score)) throw bad('得分是 0 – 3', 'The score is 0 to 3');
      if (dr.week < addWeeks(week, -BACKFILL_WEEKS)) throw bad('这次抽题太久了,不能再改分', 'This draw is too old to score');
      d.transaction(() => {
        d.prepare('UPDATE coach_draws SET score = ?, scored_by = ?, scored_at = ? WHERE id = ?').run(score, me.name, now, dr.id);
        if (weekOf(d, u.name, dr.week)) {
          d.prepare('UPDATE coach_weeks SET scenario = ?, card = ?, card_title = ?, by = ?, at = ? WHERE user = ? AND week = ?').run(score, dr.card, dr.title, me.name, now, u.name, dr.week);
        } else {
          d.prepare(`INSERT INTO coach_weeks (user, week, scenario, card, card_title, draft, by, at, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`)
            .run(u.name, dr.week, score, dr.card, dr.title, me.name, now, me.name, now);
        }
      })();
      return { op, user: u.name, card: dr.card, draw: dr.id };
    }
    case 'rules': {     // 0 – 3 分的说明:只有 PD / BD
      if (!me.admin) throw deny('只有 PD / BD 能改', 'Only PD / BD can change this');
      const v = validateCardRules(b.rules);
      if (!v.ok) throw new TrainError(v.error, 400);
      putSetting(d, RULES_KEY_082, JSON.stringify(v.rules));
      return { op };
    }
    default: throw bad('没有这个操作', 'Unknown operation');
  }
}

/* 用户改名:抽题记录、卡片的修改人里的名字跟着改。在 db.ts 改名的那个事务里调 */
export function rename082(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE coach_draws SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE coach_draws SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE coach_draws SET scored_by = ? WHERE scored_by = ?').run(newName, oldName);
  d.prepare('UPDATE coach_cards SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE coach_cards SET created_by = ? WHERE created_by = ?').run(newName, oldName);
}
