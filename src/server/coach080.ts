/* ===== REQ-080 · 每周带教:表、读写、给页面的数据、所有操作(权限在这里判) =====
   只加 4 张表(只用传进来的库,不 import db.ts):
   - coach_weeks    每人每周一行(PRIMARY KEY (user, week):同一个人同一周再保存就是更新)
   - coach_tally    本周随手记的 3 个计数(复述对了 / 复述错了 / 我插手了);保存本周记录后清掉
   - coach_members  带教名单里手动的部分:add = 带教人手动加的人;remove = 本来自动出现(在新人期)、被移除的人
   - coach_acks     「可以放手」「没进步」的提醒点过「知道了」
   app_settings.rules080:目标线、连续几周、提醒周几(没存过 = 出厂值)。
   带教名单 = 在新人期的人(REQ-068:开始了新人期,还没转正 / 结束试用)自动出现 + 手动加的 − 移除的。
   带教人 = 能力矩阵里这个人的「带教人」(users.mentor);没有带教人、由 PD / BD 手动加进来的人,提醒发给加他的人。
   权限:看 —— PD / BD、带教人、本人;改 —— PD / BD、带教人;本人只读;其他人接口 403。 */
import type Database from 'better-sqlite3';
import { getConfig, getPositions, getProbation, trainUsers, viewOf, type TUser } from './trainStore';
import { isEngLevel } from '@/lib/pos085';
import { pickFlag } from './picks108';
import { readSide } from './ladder094';
import { asksFor, sideOf, type AskLine } from '@/lib/ladder094';
import { TrainError, bad, deny } from './trainErr';
import {
  DEFAULT_COACH_RULES, EMPTY_TALLY, TALLY_FIELDS, canSeeCoach, canWriteCoach, cleanWeek, focusOf, readiness, remindNow, stalls, validateCoachRules, weekOfMs,
  type CoachMe, type CoachRules, type CoachTally, type CoachWeek, type LineKey, type Ready, type Stall, type TallyField,
} from '@/lib/coach080';
export { TrainError as CoachError };

type Db = Database.Database;
export const RULES_KEY_080 = 'rules080';
export const TABLES_080 = ['coach_weeks', 'coach_tally', 'coach_members', 'coach_acks'] as const;

export function ensure080(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS coach_weeks (user TEXT NOT NULL, week TEXT NOT NULL,
      rep_ok INTEGER NOT NULL DEFAULT 0, rep_all INTEGER NOT NULL DEFAULT 0, intervene INTEGER NOT NULL DEFAULT 0,
      self_ok INTEGER NOT NULL DEFAULT 0, takeover INTEGER NOT NULL DEFAULT 0, scenario INTEGER, card TEXT NOT NULL DEFAULT '',
      next TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL,
      PRIMARY KEY (user, week));
    CREATE TABLE IF NOT EXISTS coach_tally (user TEXT NOT NULL, week TEXT NOT NULL, ok INTEGER NOT NULL DEFAULT 0, bad INTEGER NOT NULL DEFAULT 0, intervene INTEGER NOT NULL DEFAULT 0,
      by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (user, week));
    CREATE TABLE IF NOT EXISTS coach_members (user TEXT PRIMARY KEY, mode TEXT NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS coach_acks (kind TEXT NOT NULL, user TEXT NOT NULL, ref TEXT NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (kind, user, ref));
  `);
  /* REQ-082 加的两列(只加字段):card_title = 打分时那张情境卡的「情况」;draft = 1 表示这一周只有情境题得分、别的还没填 */
  const cols = new Set((d.prepare('PRAGMA table_info(coach_weeks)').all() as { name: string }[]).map((c) => c.name));
  if (!cols.has('card_title')) d.exec("ALTER TABLE coach_weeks ADD COLUMN card_title TEXT NOT NULL DEFAULT ''");
  if (!cols.has('draft')) d.exec('ALTER TABLE coach_weeks ADD COLUMN draft INTEGER NOT NULL DEFAULT 0');
}

/* ── 规则 ── */
const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
const putSetting = (d: Db, key: string, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
export function getCoachRules(d: Db): CoachRules {
  const raw = setting(d, RULES_KEY_080);
  if (!raw) return DEFAULT_COACH_RULES;
  try { const v = validateCoachRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_COACH_RULES;
}
export const saveCoachRules = (d: Db, r: CoachRules) => putSetting(d, RULES_KEY_080, JSON.stringify(r));

/* ── 周记录、随手记 ── */
type WeekRow = { user: string; week: string; rep_ok: number; rep_all: number; intervene: number; self_ok: number; takeover: number; scenario: number | null; card: string; next: string; by: string; at: number; card_title?: string; draft?: number };
const toWeek = (r: WeekRow): CoachWeek => ({ user: r.user, week: r.week, repOk: r.rep_ok, repAll: r.rep_all, intervene: r.intervene, selfOk: r.self_ok, takeover: r.takeover, scenario: r.scenario ?? null, card: r.card || '', cardTitle: r.card_title || '', draft: !!r.draft, next: r.next || '', by: r.by, at: r.at });
export const weeksOf = (d: Db, user: string): CoachWeek[] => (d.prepare('SELECT * FROM coach_weeks WHERE user = ? ORDER BY week').all(user) as WeekRow[]).map(toWeek);
export const weekOf = (d: Db, user: string, week: string): CoachWeek | null => { const r = d.prepare('SELECT * FROM coach_weeks WHERE user = ? AND week = ?').get(user, week) as WeekRow | undefined; return r ? toWeek(r) : null; };
/* REQ-082:保存一周的记录后这一周就不是「只有情境题得分」了(draft = 0);情境题改成「没评」时,抽的哪张卡也清掉 */
export function upsertWeek(d: Db, user: string, rec: Pick<CoachWeek, 'week' | 'repOk' | 'repAll' | 'intervene' | 'selfOk' | 'takeover' | 'scenario' | 'next'>, by: string, now: number) {
  d.prepare(`INSERT INTO coach_weeks (user, week, rep_ok, rep_all, intervene, self_ok, takeover, scenario, next, by, at, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user, week) DO UPDATE SET rep_ok = excluded.rep_ok, rep_all = excluded.rep_all, intervene = excluded.intervene, self_ok = excluded.self_ok,
      takeover = excluded.takeover, scenario = excluded.scenario, next = excluded.next, by = excluded.by, at = excluded.at,
      draft = 0,
      card = CASE WHEN excluded.scenario IS NULL THEN '' ELSE coach_weeks.card END,
      card_title = CASE WHEN excluded.scenario IS NULL THEN '' ELSE coach_weeks.card_title END`)
    .run(user, rec.week, rec.repOk, rec.repAll, rec.intervene, rec.selfOk, rec.takeover, rec.scenario, rec.next, by, now, by, now);
}
export const tallyOf = (d: Db, user: string, week: string): CoachTally => {
  const r = d.prepare('SELECT ok, bad, intervene FROM coach_tally WHERE user = ? AND week = ?').get(user, week) as CoachTally | undefined;
  return r ? { ok: r.ok, bad: r.bad, intervene: r.intervene } : { ...EMPTY_TALLY };
};
export function bumpTally(d: Db, user: string, week: string, field: TallyField, delta: 1 | -1, by: string, now: number): CoachTally {
  const cur = tallyOf(d, user, week);
  const next = { ...cur, [field]: Math.max(0, Math.min(99, cur[field] + delta)) };
  d.prepare(`INSERT INTO coach_tally (user, week, ok, bad, intervene, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user, week) DO UPDATE SET ok = excluded.ok, bad = excluded.bad, intervene = excluded.intervene, by = excluded.by, at = excluded.at`)
    .run(user, week, next.ok, next.bad, next.intervene, by, now);
  return next;
}
export const clearTally = (d: Db, user: string, week: string) => d.prepare('DELETE FROM coach_tally WHERE user = ? AND week = ?').run(user, week);

/* ── 带教名单 ── */
export interface Coachee { name: string; mentor: string; position: string; pmLevel: string; noviceStart: number | null; novice: boolean; manual: boolean; coach: string }
type Member = { user: string; mode: string; by: string; at: number };
const members = (d: Db) => d.prepare('SELECT user, mode, by, at FROM coach_members').all() as Member[];
/* 在新人期:开始了新人期、还没转正也没结束试用(和 REQ-070 的判断一样) */
const inNovice = (d: Db, u: TUser) => { if (u.noviceStart == null) return false; const p = getProbation(d, u.name); return p?.status !== 'confirmed' && p?.status !== 'ended'; };
export function coachees(d: Db, users = trainUsers(d)): Coachee[] {
  const ms = new Map(members(d).map((m) => [m.user, m]));
  const positions = getPositions(d);
  const coachPick = pickFlag(d, 'coach');
  const out: Coachee[] = [];
  for (const u of users) {
    if (u.deleted || u.disabled) continue;
    const m = ms.get(u.name);
    const novice = inNovice(d, u);
    if (m?.mode === 'remove') continue;
    if (!novice && m?.mode !== 'add') continue;
    /* REQ-107:每周带教记录和情境卡是给 PM 的 —— 工程师线上的新人默认不进名单(PD / BD 手动加进来的照旧;以前写的记录都留着) */
    if (m?.mode !== 'add' && !coachPick && isEngLevel(positions, u.pmLevel)) continue;   // REQ-108:PD 勾了「PM 的每周带教记录和情境卡」= 工程师线上的新人照常进名单
    /* 提醒发给谁:带教人;没有带教人的(PD / BD 手动加的),发给加他的人 */
    out.push({ name: u.name, mentor: u.mentor, position: u.position, pmLevel: u.pmLevel, noviceStart: u.noviceStart, novice, manual: !novice, coach: u.mentor || (m?.mode === 'add' ? m.by : '') });
  }
  return out;
}
const setMember = (d: Db, user: string, mode: 'add' | 'remove', by: string, now: number) =>
  d.prepare('INSERT INTO coach_members (user, mode, by, at) VALUES (?, ?, ?, ?) ON CONFLICT(user) DO UPDATE SET mode = excluded.mode, by = excluded.by, at = excluded.at').run(user, mode, by, now);
const dropMember = (d: Db, user: string) => d.prepare('DELETE FROM coach_members WHERE user = ?').run(user);

/* ── 知道了 ── */
const acked = (d: Db, kind: string, user: string, ref: string) => !!d.prepare('SELECT 1 FROM coach_acks WHERE kind = ? AND user = ? AND ref = ?').get(kind, user, ref);
const lastLevelChange = (d: Db, user: string): number => {
  try { return (d.prepare('SELECT MAX(at) t FROM skill_log WHERE user = ?').get(user) as { t: number | null } | undefined)?.t || 0; } catch { return 0; }
};

/* ── 给页面的数据 ── */
export const coachMe = (u: { name: string; role: string }): CoachMe => ({ name: u.name, admin: u.role === 'director' || u.role === 'bd' });
export interface ReadyOut extends Ready { remind: boolean }
export interface StallOut extends Stall { remind: boolean }
export interface PersonOut {
  name: string; mentor: string; position: string; pmLevel: string; noviceStart: number | null; novice: boolean; manual: boolean; listed: boolean; canWrite: boolean;
  weeks: CoachWeek[]; tally: CoachTally; focus: { week: string; text: string } | null; ready: ReadyOut; stalls: StallOut[];
  asks: AskLine[];   // REQ-094:1 对 1 固定提问(只给带教人、PD / BD 看的那几份;本人的那份是空的 —— 他在自己的关卡里看)
}
/* REQ-094:这个人现在正在走的关(已解锁、还没过)的 1 对 1 固定提问 —— 同一句只列一次。只是显示,不记分。
   算不出来(比如这个人不在培训里)就是空的,不影响带教记录本身 */
function asksOf(d: Db, name: string, now: number): AskLine[] {
  try {
    const cfg = getConfig(d);
    const store = readSide(d);
    return asksFor(viewOf(d, name, now, cfg).stages, (biz, sid) => sideOf(store, biz, sid));
  } catch { return []; }
}
function personOut(d: Db, me: CoachMe, u: { name: string; mentor: string; position: string; pmLevel: string; noviceStart: number | null }, c: Coachee | undefined, rules: CoachRules, thisWeek: string, now?: number): PersonOut {
  const weeks = weeksOf(d, u.name);
  const rd = readiness(weeks, rules);
  /* 「可以放手」的提醒:达标了,还没点「知道了」,达标之后也没在能力矩阵改过这个人的等级 */
  const remind = rd.state === 'ready' && !acked(d, 'ready', u.name, rd.from) && lastLevelChange(d, u.name) < rd.fromAt;
  return {
    name: u.name, mentor: u.mentor, position: u.position, pmLevel: u.pmLevel, noviceStart: u.noviceStart, novice: !!c?.novice, manual: !!c?.manual, listed: !!c,
    canWrite: canWriteCoach(me, u),
    weeks, tally: tallyOf(d, u.name, thisWeek), focus: focusOf(weeks, thisWeek),
    ready: { ...rd, remind },
    stalls: stalls(weeks, rules).map((s) => ({ ...s, remind: !acked(d, `stall.${s.line}`, u.name, s.ref) })),
    asks: now == null ? [] : asksOf(d, u.name, now),
  };
}

/* 这个人能看到谁的带教记录:PD / BD 名单里所有人;带教人只看自己带的人。本人的在 mine 里 */
export function coachBundle(d: Db, user: { name: string; role: string }, now = Date.now()) {
  const me = coachMe(user);
  const rules = getCoachRules(d);
  const users = trainUsers(d);
  const list = coachees(d, users);
  const thisWeek = weekOfMs(now);
  const isMentor = users.some((u) => u.mentor === me.name && !u.deleted && !u.disabled);
  const coach = me.admin || isMentor;
  const mineList = list.filter((c) => c.name !== me.name && canSeeCoach(me, c));
  const meRow = users.find((u) => u.name === me.name);
  const hasOwn = !!meRow && (list.some((c) => c.name === me.name) || !!d.prepare('SELECT 1 FROM coach_weeks WHERE user = ? LIMIT 1').get(me.name));
  /* 可以手动加进名单的人:PM 角色、还不在名单里;带教人只能加矩阵里带教人是自己的人 */
  const candidates = coach ? users.filter((u) => !u.deleted && !u.disabled && u.role === 'pm' && u.name !== me.name && !list.some((c) => c.name === u.name) && (me.admin || u.mentor === me.name))
    .map((u) => ({ name: u.name, mentor: u.mentor })) : [];
  return {
    me: { name: me.name, admin: me.admin, coach },
    rules, week: thisWeek, now,
    people: coach ? mineList.map((c) => personOut(d, me, c, c, rules, thisWeek, now)) : [],
    mine: hasOwn && meRow ? personOut(d, me, meRow, list.find((c) => c.name === me.name), rules, thisWeek) : null,
    candidates,
  };
}
export type CoachBundle = ReturnType<typeof coachBundle>;

/* 单看一个人(出关考核评审页、KPI 每月一对一、团队培训规划的入口用):没权限 403 */
export function coachPerson(d: Db, user: { name: string; role: string }, target: string, now = Date.now()) {
  const me = coachMe(user);
  const u = trainUsers(d).find((x) => x.name === target && !x.deleted);
  if (!u || !canSeeCoach(me, u)) throw deny('只能看自己带的人和自己的带教记录', 'You can only see coaching records for your own mentees and yourself');
  const rules = getCoachRules(d);
  return { rules, week: weekOfMs(now), person: personOut(d, me, u, coachees(d).find((c) => c.name === target), rules, weekOfMs(now), canWriteCoach(me, u) ? now : undefined) };
}

/* ── 我的待办(带教人)── */
export interface CoachTodo { kind: 'fill' | 'ready' | 'stall'; week?: string; names?: string[]; user?: string; ref?: string; line?: LineKey; n?: number }
export function coachTodos(d: Db, user: { name: string; role: string }, now = Date.now()): CoachTodo[] {
  const me = coachMe(user);
  const rules = getCoachRules(d);
  const thisWeek = weekOfMs(now);
  /* 提醒只给这个人的带教人(PD / BD 能看全部,但不是每个 PD / BD 都被催) */
  const mine = coachees(d).filter((c) => c.coach === me.name && c.name !== me.name);
  const out: CoachTodo[] = [];
  if (remindNow(now, rules)) {
    const names = mine.filter((c) => { const w = weekOf(d, c.name, thisWeek); return !w || w.draft; }).map((c) => c.name);   // 只打了情境题的分、别的还没填,也算没填
    if (names.length) out.push({ kind: 'fill', week: thisWeek, names });
  }
  for (const c of mine) {
    const p = personOut(d, me, c, c, rules, thisWeek);
    if (p.ready.remind) out.push({ kind: 'ready', user: c.name, ref: p.ready.from, n: rules.streak });
    for (const s of p.stalls) if (s.remind) out.push({ kind: 'stall', user: c.name, ref: s.ref, line: s.line, n: rules.stall });
  }
  return out;
}

/* ── 操作 ── */
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
export function coachAct(d: Db, user: { name: string; role: string }, b: Body, now = Date.now()): { op: string; user?: string } {
  const me = coachMe(user);
  const op = s(b.op, 30);
  const users = trainUsers(d);
  const target = () => {
    const u = users.find((x) => x.name === s(b.user, 60) && !x.deleted && !x.disabled);
    if (!u) throw bad('没有这个人', 'No such user');
    return u;
  };
  const needWrite = (u: TUser) => { if (!canWriteCoach(me, u)) throw deny('带教记录只有带教人和 PD / BD 能填;本人只读', 'Only the mentor and PD / BD can record coaching; the person coached can only read'); };
  const thisWeek = weekOfMs(now);
  switch (op) {
    case 'tally': {   // 随手记 ＋1 / −1(只记本周)
      const u = target(); needWrite(u);
      const field = s(b.field, 20) as TallyField;
      if (!(TALLY_FIELDS as readonly string[]).includes(field)) throw bad('没有这个计数', 'Unknown counter');
      const delta = Number(b.delta) === -1 ? -1 : 1;
      bumpTally(d, u.name, thisWeek, field, delta, me.name, now);
      return { op, user: u.name };
    }
    case 'save': {    // 保存一周的记录(同一个人同一周只有一条)
      const u = target(); needWrite(u);
      const v = cleanWeek(b, thisWeek);
      if (!v.ok) throw new TrainError(v.error, 400);
      d.transaction(() => {
        upsertWeek(d, u.name, v.rec, me.name, now);
        if (v.rec.week === thisWeek) clearTally(d, u.name, thisWeek);   // 保存本周后随手记清零
      })();
      return { op, user: u.name };
    }
    case 'add': {     // 手动加进带教名单
      const u = target();
      if (!(me.admin || (u.mentor === me.name && u.name !== me.name))) throw deny('只能把自己带的人加进名单;别的人请 PD / BD 先在能力矩阵里指定带教人', 'You can only add your own mentees; ask PD / BD to set the mentor in the competency matrix first');
      if (u.role !== 'pm') throw bad('只能加 PM', 'Only PMs can be added');
      if (u.name === me.name) throw bad('不能把自己加进自己的带教名单', 'You cannot add yourself');
      const m = members(d).find((x) => x.user === u.name);
      if (inNovice(d, u)) { if (m) dropMember(d, u.name); }            // 在新人期的人本来就在名单里:去掉「移除」那一条就回来了
      else setMember(d, u.name, 'add', me.name, now);
      return { op, user: u.name };
    }
    case 'remove': {  // 从带教名单移除(记录留着)
      const u = target(); needWrite(u);
      if (inNovice(d, u)) setMember(d, u.name, 'remove', me.name, now); else dropMember(d, u.name);
      return { op, user: u.name };
    }
    case 'ack': {     // 「可以放手」「没进步」点「知道了」
      const u = target(); needWrite(u);
      const kind = s(b.kind, 30), ref = s(b.ref, 20);
      if (!(kind === 'ready' || /^stall\.(repeat|intervene|self|scenario)$/.test(kind)) || !ref) throw bad('提醒不对', 'Unknown reminder');
      d.prepare('INSERT INTO coach_acks (kind, user, ref, by, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kind, user, ref) DO NOTHING').run(kind, u.name, ref, me.name, now);
      return { op, user: u.name };
    }
    case 'rules': {   // 规则设置:只有 PD / BD
      if (!me.admin) throw deny('只有 PD / BD 能改', 'Only PD / BD can change this');
      const v = validateCoachRules(b.rules);
      if (!v.ok) throw new TrainError(v.error, 400);
      saveCoachRules(d, v.rules);
      return { op };
    }
    default: throw bad('没有这个操作', 'Unknown operation');
  }
}

/* 用户改名:带教记录、随手记、名单、「知道了」里的名字跟着改。在 db.ts 改名的那个事务里调 */
export function rename080(d: Db, oldName: string, newName: string) {
  for (const t of ['coach_weeks', 'coach_tally', 'coach_members', 'coach_acks']) d.prepare(`UPDATE OR IGNORE ${t} SET user = ? WHERE user = ?`).run(newName, oldName);
  for (const t of ['coach_weeks', 'coach_tally', 'coach_members', 'coach_acks']) d.prepare(`UPDATE ${t} SET by = ? WHERE by = ?`).run(newName, oldName);
  d.prepare('UPDATE coach_weeks SET created_by = ? WHERE created_by = ?').run(newName, oldName);
}
