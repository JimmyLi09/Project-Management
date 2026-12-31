/* ===== REQ-106 · 工程师能力矩阵(技术方向 × 动作)—— 库、权限、操作 =====
   只加 5 张表(只用传进来的库,不 import db.ts),结构和 PM 矩阵那几张一样,只是按「技术方向」存:
   - eng_levels   每个「人 × 技术方向」现在的级别(0 – 4);没有这一行 = 0 未学
   - eng_log      每次改级别:谁、哪天、从几到几、原因、来源(manual 手动 / init 初始化 / acts 依据动作明细采纳 / stage 关卡,REQ-107)
   - eng_acts     每个「人 × 技术方向 × 动作」现在的等级(0 – 3)
   - eng_act_log  每次点动作:谁、什么时候、从几到几
   - eng_reqs     带教人的升级申请(pending / approved / rejected / void)
   配置(PD / BD 改过才有这一行;没有 = 出厂值):tr_config.engdirs = 技术方向清单;app_settings.rules106 = 6 个动作的文字和升级建议的条件。
   **不碰 PM 的能力矩阵**(skill_levels / skill_log / skill_acts …):工程师线的人原来在那里的级别不删、不搬;
   「派项目限制」照旧只看 skill_levels,所以他们当负责 PM 的资格和以前一样。
   权限:
   - 整张工程师矩阵、改级别、初始化、采纳 / 不采纳、技术方向、动作文字 —— 只有 PD / BD(含 FW);
   - 一个人的那一行 —— PD / BD、他的带教人、他本人(只读);
   - 点动作 —— 带教人(只对自己带的人)、PD / BD;申请升级 —— 带教人(有建议时才行)。其他人 403。
   系统不自动升级,也不自动降级(REQ-107 的关卡过关会调 setEngLevel,来源记 stage)。 */
import type Database from 'better-sqlite3';
import { getConfig, getPositions, levelsOf, trainUsers, type TUser } from './trainStore';
import { TrainError, bad, deny } from './trainErr';
import { bizList } from '@/lib/train';
import { isEngLevel } from '@/lib/pos085';
import { adoptReason, fillActs, liveSuggest, validateSkillRules, type ReqStatus, type SkillCell, type SkillReq, type SkillRules } from '@/lib/skill081';
import {
  DEFAULT_ENG_RULES, DIRS_CFG_KEY, ENG_ACT_N, ENG_DIR_MAX, ENG_RULES_KEY, activeDirs, checkDirName, cleanDirName, isDefaultDirs, newDirKey, normDirs,
  type EngDir, type EngLogRow, type OldPmLevel,
} from '@/lib/eng106';
export { TrainError as EngError };

type Db = Database.Database;
export const TABLES_106 = ['eng_levels', 'eng_log', 'eng_acts', 'eng_act_log', 'eng_reqs'] as const;

export function ensure106(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS eng_levels (user TEXT NOT NULL, dir TEXT NOT NULL, level INTEGER NOT NULL, source TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT '', PRIMARY KEY (user, dir));
    CREATE TABLE IF NOT EXISTS eng_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, dir TEXT NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL,
      source TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS eng_log_user ON eng_log(user);
    CREATE TABLE IF NOT EXISTS eng_acts (user TEXT NOT NULL, dir TEXT NOT NULL, act INTEGER NOT NULL, level INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (user, dir, act));
    CREATE TABLE IF NOT EXISTS eng_act_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, dir TEXT NOT NULL, act INTEGER NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS eng_reqs (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, dir TEXT NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL, status TEXT NOT NULL,
      by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, decided_by TEXT NOT NULL DEFAULT '', decided_at INTEGER, note TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS eng_reqs_cell ON eng_reqs(user, dir);
  `);
}

/* ── 配置:技术方向、动作 ── */
const parse = <T,>(v: string | null | undefined, dflt: T): T => { try { return v ? (JSON.parse(v) as T) : dflt; } catch { return dflt; } };
export function readDirs(d: Db): EngDir[] {
  return normDirs(parse<unknown>((d.prepare('SELECT value FROM tr_config WHERE key = ?').get(DIRS_CFG_KEY) as { value: string } | undefined)?.value, null));
}
/* 和出厂的一样(4 个都没改名、没停用、没加别的)= 不留这一行配置,和没改过一样 */
function writeDirs(d: Db, list: EngDir[], by: string, now: number) {
  if (isDefaultDirs(list)) { d.prepare('DELETE FROM tr_config WHERE key = ?').run(DIRS_CFG_KEY); return; }
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(DIRS_CFG_KEY, JSON.stringify(list.map((x) => ({ key: x.key, zh: x.zh, en: x.en, ...(x.off ? { off: true } : {}) }))), now, by);
}
const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
export function getEngRules(d: Db): SkillRules {
  const raw = setting(d, ENG_RULES_KEY);
  if (!raw) return DEFAULT_ENG_RULES;
  try { const v = validateSkillRules(JSON.parse(raw), ENG_ACT_N, DEFAULT_ENG_RULES); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_ENG_RULES;
}
const saveEngRules = (d: Db, r: SkillRules) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(ENG_RULES_KEY, JSON.stringify(r));

/* ── 级别 ── */
export const engLevelsOf = (d: Db, user: string): Record<string, number> =>
  Object.fromEntries((d.prepare('SELECT dir, level FROM eng_levels WHERE user = ?').all(user) as { dir: string; level: number }[]).map((r) => [r.dir, r.level]));
/* 改级别并记日志。raiseOnly = 关卡过关(REQ-107):不把已有的更高级别降下来 */
export function setEngLevel(d: Db, o: { user: string; dir: string; level: number; source: string; reason?: string; ref?: string; by: string; at: number; raiseOnly?: boolean }): boolean {
  const lv = Math.max(0, Math.min(4, Math.round(o.level)));
  const cur = (d.prepare('SELECT level FROM eng_levels WHERE user = ? AND dir = ?').get(o.user, o.dir) as { level: number } | undefined)?.level ?? 0;
  if (lv === cur || (o.raiseOnly && lv < cur)) return false;
  d.prepare(`INSERT INTO eng_levels (user, dir, level, source, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user, dir) DO UPDATE SET level = excluded.level, source = excluded.source, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(o.user, o.dir, lv, o.source, o.at, o.by);
  d.prepare('INSERT INTO eng_log (user, dir, from_level, to_level, source, reason, ref, at, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(o.user, o.dir, cur, lv, o.source, (o.reason || '').slice(0, 500), o.ref || '', o.at, o.by);
  return true;
}
type LogRow = { id: number; user: string; dir: string; from_level: number; to_level: number; source: string; reason: string; at: number; by: string };
const toLog = (r: LogRow): EngLogRow => ({ id: r.id, user: r.user, dir: r.dir, from: r.from_level, to: r.to_level, source: r.source, reason: r.reason, by: r.by, at: r.at });
export const engLog = (d: Db, user?: string): EngLogRow[] => ((user
  ? d.prepare('SELECT * FROM eng_log WHERE user = ? ORDER BY at DESC, id DESC LIMIT 500').all(user)
  : d.prepare('SELECT * FROM eng_log ORDER BY at DESC, id DESC LIMIT 1000').all()) as LogRow[]).map(toLog);

/* ── 谁在工程师线上 ── */
export const engPeople = (d: Db, users: TUser[] = trainUsers(d), positions = getPositions(d)): TUser[] =>
  users.filter((u) => !u.deleted && !u.disabled && u.role !== 'director' && u.role !== 'bd' && isEngLevel(positions, u.pmLevel));
/* 晋级条件用:这个人在没有停用的方向上的级别(REQ-105 附录 B 的「N 个方向可独立」「1 个可带教」自动算) */
export function engPromoLevels(d: Db, user: string, dirs: EngDir[] = readDirs(d)): Record<string, number> {
  const lv = engLevelsOf(d, user);
  return Object.fromEntries(activeDirs(dirs).map((x) => [x.key, lv[x.key] || 0]));
}

/* ── 动作明细、申请 ── */
type ActRow = { user: string; dir: string; act: number; level: number; by: string; at: number };
type ReqRow = { id: number; user: string; dir: string; from_level: number; to_level: number; status: string; by: string; at: number; decided_by: string; decided_at: number | null; note: string };
const toReq = (r: ReqRow): SkillReq => ({ id: r.id, user: r.user, biz: r.dir, from: r.from_level, to: r.to_level, status: r.status as ReqStatus, by: r.by, at: r.at, decidedBy: r.decided_by, decidedAt: r.decided_at, note: r.note });
export const engActsOf = (d: Db, user: string, dir: string): number[] =>
  fillActs(Object.fromEntries((d.prepare('SELECT act, level FROM eng_acts WHERE user = ? AND dir = ?').all(user, dir) as { act: number; level: number }[]).map((r) => [r.act, r.level])), ENG_ACT_N);
const reqsOf = (d: Db, user: string, dir: string) => (d.prepare('SELECT * FROM eng_reqs WHERE user = ? AND dir = ? ORDER BY id').all(user, dir) as ReqRow[]).map(toReq);
const liveReq = (reqs: SkillReq[], level: number, suggest: number | null) => reqs.filter((r) => r.status === 'pending' && level < r.to && suggest != null && suggest >= r.to).pop() || null;

export interface EngMe { name: string; admin: boolean }
export const engMe = (u: { name: string; role: string }): EngMe => ({ name: u.name, admin: u.role === 'director' || u.role === 'bd' });
const canSee = (me: EngMe, t: { name: string; mentor: string }) => me.admin || t.name === me.name || (!!t.mentor && t.mentor === me.name);
const canEdit = (me: EngMe, t: { name: string; mentor: string }) => t.name !== me.name && (me.admin || (!!t.mentor && t.mentor === me.name));

function cellsOf(d: Db, user: string, levels: Record<string, number>, rules: SkillRules, dirs: EngDir[]): Record<string, SkillCell> {
  const rows = d.prepare('SELECT * FROM eng_acts WHERE user = ?').all(user) as ActRow[];
  const reqs = (d.prepare('SELECT * FROM eng_reqs WHERE user = ? ORDER BY id').all(user) as ReqRow[]).map(toReq);
  const out: Record<string, SkillCell> = {};
  for (const x of dirs) {
    const mine = rows.filter((r) => r.dir === x.key), rq = reqs.filter((r) => r.biz === x.key);
    if (!mine.length && !rq.length) continue;
    const acts = fillActs(Object.fromEntries(mine.map((r) => [r.act, r.level])), ENG_ACT_N);
    const lastRow = mine.slice().sort((a, b) => b.at - a.at)[0];
    const level = levels[x.key] || 0;
    const suggest = liveSuggest(acts, level, rules);
    out[x.key] = { acts, by: lastRow?.by || '', at: lastRow?.at || 0, suggest, req: liveReq(rq, level, suggest), last: rq.filter((r) => r.status === 'approved' || r.status === 'rejected').pop() || null };
  }
  return out;
}
/* 这个人原来在 PM 的能力矩阵里不是「未学」的业务(备查;数据还在 skill_levels 里,这里只读) */
function oldPm(d: Db, user: string, bizs: { key: string; zh: string; en: string }[]): OldPmLevel[] {
  const lv = levelsOf(d, user);
  return bizs.filter((b) => (lv[b.key] || 0) > 0).map((b) => ({ biz: b.key, zh: b.zh, en: b.en, level: lv[b.key] }));
}

export interface EngPerson {
  pmLevel: string; mentor: string; position: string;
  canEdit: boolean; canApply: boolean;
  levels: Record<string, number>;          // 所有方向(停用的也在;页面只画没有停用的)
  cells: Record<string, SkillCell>;
  old: OldPmLevel[];
}
/* who 不传 = 整张矩阵(只有 PD / BD);传 = 这个人的一行(PD / BD、带教人、本人) */
export function engBundle(d: Db, user: { name: string; role: string }, who?: string) {
  const me = engMe(user);
  const all = trainUsers(d), positions = getPositions(d);
  const list = engPeople(d, all, positions);
  let rows: TUser[];
  if (who === undefined) {
    if (!me.admin) throw deny('工程师能力矩阵只有 PD / BD 能看', 'Only PD / BD can see the engineer matrix');
    rows = list;
  } else {
    const t = all.find((u) => u.name === who && !u.deleted);
    if (!t) throw new TrainError('没有这个人 / No such user', 404);
    if (!canSee(me, t)) throw deny('只能看自己的、或者自己带的人的工程师能力矩阵', 'You can only see your own engineer matrix row, or the rows of people you mentor');
    rows = list.filter((u) => u.name === who);
  }
  const dirs = readDirs(d), rules = getEngRules(d);
  const bizs = bizList(getConfig(d).bizx || []);
  const people: Record<string, EngPerson> = {};
  for (const u of rows) {
    const levels = engLevelsOf(d, u.name);
    people[u.name] = {
      pmLevel: u.pmLevel, mentor: u.mentor, position: u.position,
      canEdit: canEdit(me, u), canApply: !me.admin && canEdit(me, u),
      levels, cells: cellsOf(d, u.name, levels, rules, dirs), old: oldPm(d, u.name, bizs),
    };
  }
  const names = new Set(rows.map((u) => u.name));
  return {
    me, rules, dirs: me.admin ? dirs : activeDirs(dirs), people,
    log: (who === undefined ? engLog(d) : rows.length ? engLog(d, who) : []).filter((r) => names.has(r.user)),
  };
}
export type EngBundle = ReturnType<typeof engBundle>;

/* PD / BD 的待办:等处理的升级申请(人还在工程师线上、方向没停用、建议还在) */
export interface EngTodo { kind: 'engReq'; id: number; user: string; dir: string; zh: string; en: string; from: number; to: number; by: string; at: number }
export function engTodos(d: Db, user: { name: string; role: string }): EngTodo[] {
  const me = engMe(user);
  if (!me.admin) return [];
  const rules = getEngRules(d), dirs = activeDirs(readDirs(d));
  const on = new Set(engPeople(d).map((u) => u.name));
  const out: EngTodo[] = [];
  for (const r of (d.prepare("SELECT * FROM eng_reqs WHERE status = 'pending' ORDER BY id").all() as ReqRow[]).map(toReq)) {
    const dir = dirs.find((x) => x.key === r.biz);
    if (!on.has(r.user) || !dir) continue;
    const level = engLevelsOf(d, r.user)[r.biz] || 0;
    const live = liveReq([r], level, liveSuggest(engActsOf(d, r.user, r.biz), level, rules));
    if (live && !out.some((x) => x.user === r.user && x.dir === r.biz)) out.push({ kind: 'engReq', id: r.id, user: r.user, dir: r.biz, zh: dir.zh, en: dir.en || dir.zh, from: level, to: r.to, by: r.by, at: r.at });
  }
  return out;
}

/* ── 操作 ── */
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
export function engAct(d: Db, user: { name: string; role: string }, b: Body, now = Date.now()): { op: string; user?: string } {
  const me = engMe(user);
  const op = s(b.op, 30);
  const rules = getEngRules(d);
  const dirs = readDirs(d);
  const positions = getPositions(d);
  const target = (name = s(b.user, 60)): TUser => {
    const u = trainUsers(d).find((x) => x.name === name && !x.deleted && !x.disabled);
    if (!u) throw bad('没有这个人', 'No such user');
    if (u.role === 'director' || u.role === 'bd' || !isEngLevel(positions, u.pmLevel)) throw bad(`${u.name} 的职位级别不在工程师线上,不在工程师能力矩阵里`, `${u.name}’s position level is not on the engineer line, so they are not in the engineer matrix`);
    return u;
  };
  const dirOf = (key = s(b.dir, 20)): EngDir => {
    const x = dirs.find((y) => y.key === key);
    if (!x) throw bad('没有这个技术方向', 'No such technical direction');
    if (x.off) throw bad(`技术方向「${x.zh}」已停用,先启用再改`, `The direction “${x.en || x.zh}” is disabled — enable it first`);
    return x;
  };
  const needAdmin = () => { if (!me.admin) throw deny('只有 PD / BD 能改工程师能力矩阵的级别;带教人可以申请', 'Only PD / BD can change a level in the engineer matrix; the mentor can request it'); };
  const needManage = () => { if (!me.admin) throw deny('只有 PD / BD 能改', 'Only PD / BD can change this'); };
  const needEdit = (u: TUser) => { if (!canEdit(me, u)) throw deny('动作明细只有带教人和 PD / BD 能改;本人只读', 'Only the mentor and PD / BD can change the action details; the person can only read them'); };
  const state = (u: TUser, dir: string) => {
    const level = engLevelsOf(d, u.name)[dir] || 0, acts = engActsOf(d, u.name, dir);
    const suggest = liveSuggest(acts, level, rules);
    return { level, acts, suggest, pending: liveReq(reqsOf(d, u.name, dir), level, suggest) };
  };
  const lvOf = (x: unknown) => { const lv = Number(x); if (!Number.isInteger(lv) || lv < 0 || lv > 4) throw bad('级别不对', 'Invalid level'); return lv; };
  switch (op) {
    case 'level': {    // PD / BD 点一格改级别:必须写原因,留记录
      needAdmin();
      const u = target(), dir = dirOf(), lv = lvOf(b.level), reason = s(b.reason, 500);
      if (!reason) throw bad('手动调整要写原因', 'A reason is required for a manual change');
      setEngLevel(d, { user: u.name, dir: dir.key, level: lv, source: 'manual', reason, by: me.name, at: now });
      return { op, user: u.name };
    }
    case 'init': {     // 初始化:一次填多格,原因统一填一次
      needAdmin();
      const reason = s(b.reason, 500) || '上线初始化 / Initial set-up';
      const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 2000) as { user?: unknown; dir?: unknown; level?: unknown }[];
      const on = new Set(engPeople(d, trainUsers(d), positions).map((u) => u.name));
      d.transaction(() => {
        for (const r of rows) {
          const who = s(r.user, 60), dir = dirs.find((x) => x.key === s(r.dir, 20) && !x.off), lv = Number(r.level);
          if (!on.has(who) || !dir || !Number.isInteger(lv) || lv < 0 || lv > 4) continue;
          setEngLevel(d, { user: who, dir: dir.key, level: lv, source: 'init', reason, by: me.name, at: now });
        }
      })();
      return { op };
    }
    case 'set': {      // 点一个动作的等级
      const u = target(); needEdit(u);
      const dir = dirOf().key, act = Number(b.act), level = Number(b.level);
      if (!Number.isInteger(act) || act < 1 || act > ENG_ACT_N) throw bad('没有这个动作', 'Unknown action');
      if (!Number.isInteger(level) || level < 0 || level > 3) throw bad('动作的等级是 0 – 3', 'An action level is 0 to 3');
      const cur = engActsOf(d, u.name, dir)[act - 1];
      if (cur === level) return { op, user: u.name };
      d.transaction(() => {
        d.prepare('INSERT INTO eng_acts (user, dir, act, level, by, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user, dir, act) DO UPDATE SET level = excluded.level, by = excluded.by, at = excluded.at')
          .run(u.name, dir, act, level, me.name, now);
        d.prepare('INSERT INTO eng_act_log (user, dir, act, from_level, to_level, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(u.name, dir, act, cur, level, me.name, now);
        /* 建议没有了(或者降到申请的那一级以下):还在等处理的申请作废。级别不动 */
        const st = state(u, dir);
        d.prepare("UPDATE eng_reqs SET status = 'void', decided_at = ?, note = ? WHERE user = ? AND dir = ? AND status = 'pending' AND to_level > ?")
          .run(now, '动作明细改了，建议没有了 / The action details changed and the suggestion no longer applies', u.name, dir, st.suggest ?? 0);
      })();
      return { op, user: u.name };
    }
    case 'apply': {    // 带教人:有建议时申请升级
      const u = target(); needEdit(u);
      if (me.admin) throw bad('PD / BD 不用申请,直接点「采纳」', 'PD / BD do not need to request — use “Adopt”');
      const dir = dirOf().key, st = state(u, dir);
      if (!st.suggest) throw bad('还没有升级建议,不能申请', 'There is no upgrade suggestion yet, so nothing to request');
      if (st.pending) throw bad('已经申请过了,等 PD / BD 处理', 'Already requested — waiting for PD / BD');
      d.prepare("INSERT INTO eng_reqs (user, dir, from_level, to_level, status, by, at) VALUES (?, ?, ?, ?, 'pending', ?, ?)").run(u.name, dir, st.level, st.suggest, me.name, now);
      return { op, user: u.name };
    }
    case 'adopt': {    // PD / BD:采纳建议 → 这时才改级别,记进同一份记录(来源 acts)
      needAdmin();
      const u = target(), dir = dirOf().key, st = state(u, dir);
      if (!st.suggest) throw bad('现在没有升级建议', 'There is no upgrade suggestion right now');
      d.transaction(() => {
        setEngLevel(d, { user: u.name, dir, level: st.suggest!, source: 'acts', reason: adoptReason(st.acts, st.suggest!, rules, st.pending?.by), ref: st.pending ? `req:${st.pending.id}` : '', by: me.name, at: now });
        d.prepare("UPDATE eng_reqs SET status = 'approved', decided_by = ?, decided_at = ? WHERE user = ? AND dir = ? AND status = 'pending'").run(me.name, now, u.name, dir);
      })();
      return { op, user: u.name };
    }
    case 'reject': {   // PD / BD:不采纳(写原因)
      needAdmin();
      const id = Number(b.id);
      const r = Number.isInteger(id) ? d.prepare('SELECT * FROM eng_reqs WHERE id = ?').get(id) as ReqRow | undefined : undefined;
      if (!r || r.status !== 'pending') throw bad('这条申请已经处理过了,请刷新', 'This request has already been handled — refresh');
      const note = s(b.note, 500);
      if (!note) throw bad('不采纳要写原因', 'Give a reason for not adopting');
      d.prepare("UPDATE eng_reqs SET status = 'rejected', decided_by = ?, decided_at = ?, note = ? WHERE id = ?").run(me.name, now, note, id);
      return { op, user: r.user };
    }
    /* ── 技术方向:加、改名、停用 / 启用(只有 PD / BD)。不能删:停用的方向这一列不显示,级别和记录都留着 ── */
    case 'dirAdd': {
      needManage();
      if (dirs.length >= ENG_DIR_MAX) throw bad(`最多 ${ENG_DIR_MAX} 个技术方向`, `At most ${ENG_DIR_MAX} technical directions`);
      const err = checkDirName(dirs, b.zh, b.en);
      if (err) throw bad(err.zh, err.en);
      writeDirs(d, [...dirs, { key: newDirKey(dirs.map((x) => x.key)), ...cleanDirName(b.zh, b.en) }], me.name, now);
      return { op };
    }
    case 'dirRename': {
      needManage();
      const x = dirs.find((y) => y.key === s(b.dir, 20));
      if (!x) throw bad('没有这个技术方向', 'No such technical direction');
      const err = checkDirName(dirs, b.zh, b.en, x.key);
      if (err) throw bad(err.zh, err.en);
      writeDirs(d, dirs.map((y) => (y.key === x.key ? { ...y, ...cleanDirName(b.zh, b.en) } : y)), me.name, now);
      return { op };
    }
    case 'dirOff': {
      needManage();
      const x = dirs.find((y) => y.key === s(b.dir, 20));
      if (!x) throw bad('没有这个技术方向', 'No such technical direction');
      const off = b.off !== false;
      if (off && activeDirs(dirs).filter((y) => y.key !== x.key).length === 0) throw bad('至少要留一个没有停用的技术方向', 'At least one direction must stay enabled');
      const next = dirs.map((y) => { if (y.key !== x.key) return y; const z: EngDir = { key: y.key, zh: y.zh, en: y.en }; if (off) z.off = true; return z; });
      writeDirs(d, next, me.name, now);
      return { op };
    }
    case 'rules': {    // 6 个动作的文字、升级建议的条件
      needManage();
      const v = validateSkillRules(b.rules, ENG_ACT_N, DEFAULT_ENG_RULES);
      if (!v.ok) throw new TrainError(v.error, 400);
      saveEngRules(d, v.rules);
      return { op };
    }
    default: throw bad('没有这个操作', 'Unknown operation');
  }
}

/* 用户改名:级别、记录、动作明细、申请里的名字跟着改。在 db.ts 改名的那个事务里调 */
export function rename106(d: Db, oldName: string, newName: string) {
  for (const t of ['eng_levels', 'eng_acts']) d.prepare(`UPDATE OR IGNORE ${t} SET user = ? WHERE user = ?`).run(newName, oldName);
  for (const t of ['eng_log', 'eng_act_log', 'eng_reqs']) d.prepare(`UPDATE ${t} SET user = ? WHERE user = ?`).run(newName, oldName);
  d.prepare('UPDATE eng_levels SET updated_by = ? WHERE updated_by = ?').run(newName, oldName);
  for (const t of ['eng_log', 'eng_acts', 'eng_act_log', 'eng_reqs']) d.prepare(`UPDATE ${t} SET by = ? WHERE by = ?`).run(newName, oldName);
  d.prepare('UPDATE eng_reqs SET decided_by = ? WHERE decided_by = ?').run(newName, oldName);
}

/* ── 回退(scripts/req106-rollback.ts 用)──
   REQ-106 只加了 5 张表和 2 行配置。回退 = 导出以后删掉它们;PM 的能力矩阵、用户表、别的配置一个字不动。
   **有内容时默认停下**(删了就丢了:PD / BD 填的级别、带教人点的动作明细、升级申请),列出是谁的;带 force 才删(JSON 里有一份)。 */
export interface Rollback106 {
  tables: { name: string; rows: number }[];             // 现在库里有的这 5 张表
  cfg: { dirs: string | null; rules: string | null };    // 2 行配置现在的值
  people: { user: string; levels: number; acts: number; reqs: number; log: number }[];   // 谁有内容
  blocked: boolean;                                       // 有内容、没带 force:没有改库
  ran: boolean;                                           // 有东西可退
  dump: Record<string, unknown[]>;                        // 回退前这 5 张表的内容(写进 JSON)
}
export function rollback106(d: Db, o: { apply: boolean; force?: boolean }): Rollback106 {
  const has = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
  const mine = TABLES_106.filter((t) => has.has(t));
  const dump: Record<string, unknown[]> = Object.fromEntries(mine.map((t) => [t, d.prepare(`SELECT * FROM ${t}`).all()]));
  const cfg = {
    dirs: has.has('tr_config') ? ((d.prepare('SELECT value FROM tr_config WHERE key = ?').get(DIRS_CFG_KEY) as { value: string } | undefined)?.value ?? null) : null,
    rules: has.has('app_settings') ? ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(ENG_RULES_KEY) as { value: string } | undefined)?.value ?? null) : null,
  };
  const who = new Map<string, { user: string; levels: number; acts: number; reqs: number; log: number }>();
  const add = (t: string, k: 'levels' | 'acts' | 'reqs' | 'log') => {
    for (const r of (dump[t] || []) as { user: string }[]) { const x = who.get(r.user) || { user: r.user, levels: 0, acts: 0, reqs: 0, log: 0 }; x[k] += 1; who.set(r.user, x); }
  };
  add('eng_levels', 'levels'); add('eng_acts', 'acts'); add('eng_reqs', 'reqs'); add('eng_log', 'log');
  const people = [...who.values()].sort((a, b) => a.user.localeCompare(b.user));
  const out: Rollback106 = {
    tables: mine.map((t) => ({ name: t, rows: dump[t].length })), cfg, people,
    blocked: people.length > 0 && !o.force, ran: mine.length > 0 || cfg.dirs != null || cfg.rules != null, dump,
  };
  if (!o.apply || out.blocked || !out.ran) return out;
  d.transaction(() => {
    for (const t of mine) d.exec(`DROP TABLE ${t}`);
    if (cfg.dirs != null) d.prepare('DELETE FROM tr_config WHERE key = ?').run(DIRS_CFG_KEY);
    if (cfg.rules != null) d.prepare('DELETE FROM app_settings WHERE key = ?').run(ENG_RULES_KEY);
  })();
  return out;
}
