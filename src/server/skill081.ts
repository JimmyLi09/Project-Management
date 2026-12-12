/* ===== REQ-081 · 能力矩阵的 8 个动作明细、升级建议、带教人申请(权限在这里判) =====
   只加 3 张表(只用传进来的库,不 import db.ts):
   - skill_acts     每个「人 × 业务 × 动作」现在的等级(0 – 3);没有这一行 = 0 未做过
   - skill_act_log  每次点动作:谁、什么时候、从几到几
   - skill_reqs     带教人的升级申请:pending 等 PD / BD 处理 / approved 已采纳 / rejected 不采纳(有原因)/ void 建议没有了,作废
   app_settings.rules081:8 个动作的文字、升级建议的条件(没存过 = 出厂值)。
   等级本身还在 REQ-062 的 skill_levels / skill_log 里:「采纳」就是调一次原来的 setLevel(来源记 acts,原因写「依据:动作明细(…)」),
   所以采纳后的等级和 PD / BD 手动调的一样,关卡、出关考核的前置条件、派项目限制都认(JM 1210 定)。
   权限:点动作 —— PD / BD、带教人(只对自己带的人);申请升级 —— 带教人(有建议时才能申请);采纳 / 不采纳 —— 只有 PD / BD;
        看 —— PD / BD、带教人、本人(只读);其他人 403。系统不自动升级,也不自动降级。 */
import type Database from 'better-sqlite3';
import { levelsOf, readBizx, reconcile, setLevel, trainUsers, type TUser } from './trainStore';
import { TrainError, bad, deny } from './trainErr';
import { isTrainBiz } from '@/lib/train';
import {
  ACT_N, DEFAULT_SKILL_RULES, adoptReason, fillActs, liveSuggest, validateSkillRules, type ReqStatus, type SkillCell, type SkillReq, type SkillRules,
} from '@/lib/skill081';
export { TrainError as SkillError };

type Db = Database.Database;
export const RULES_KEY_081 = 'rules081';
export const TABLES_081 = ['skill_acts', 'skill_act_log', 'skill_reqs'] as const;
export const SOURCE_ACTS = 'acts';   // skill_levels / skill_log 里的来源:依据动作明细采纳的

export function ensure081(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS skill_acts (user TEXT NOT NULL, biz TEXT NOT NULL, act INTEGER NOT NULL, level INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (user, biz, act));
    CREATE TABLE IF NOT EXISTS skill_act_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, biz TEXT NOT NULL, act INTEGER NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS skill_reqs (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, biz TEXT NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL, status TEXT NOT NULL,
      by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, decided_by TEXT NOT NULL DEFAULT '', decided_at INTEGER, note TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS skill_reqs_cell ON skill_reqs(user, biz);
  `);
}

/* ── 规则 ── */
const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
const putSetting = (d: Db, key: string, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
export function getSkillRules(d: Db): SkillRules {
  const raw = setting(d, RULES_KEY_081);
  if (!raw) return DEFAULT_SKILL_RULES;
  try { const v = validateSkillRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_SKILL_RULES;
}
export const saveSkillRules = (d: Db, r: SkillRules) => putSetting(d, RULES_KEY_081, JSON.stringify(r));

/* ── 读 ── */
type ActRow = { user: string; biz: string; act: number; level: number; by: string; at: number };
type ReqRow = { id: number; user: string; biz: string; from_level: number; to_level: number; status: string; by: string; at: number; decided_by: string; decided_at: number | null; note: string };
const toReq = (r: ReqRow): SkillReq => ({ id: r.id, user: r.user, biz: r.biz, from: r.from_level, to: r.to_level, status: r.status as ReqStatus, by: r.by, at: r.at, decidedBy: r.decided_by, decidedAt: r.decided_at, note: r.note });
export const actsOf = (d: Db, user: string, biz: string): number[] =>
  fillActs(Object.fromEntries((d.prepare('SELECT act, level FROM skill_acts WHERE user = ? AND biz = ?').all(user, biz) as { act: number; level: number }[]).map((r) => [r.act, r.level])));
const reqsOf = (d: Db, user: string, biz: string) => (d.prepare('SELECT * FROM skill_reqs WHERE user = ? AND biz = ? ORDER BY id').all(user, biz) as ReqRow[]).map(toReq);
/* 还算数的申请:等处理、等级还没到、建议还在 */
const liveReq = (reqs: SkillReq[], level: number, suggest: number | null) => reqs.filter((r) => r.status === 'pending' && level < r.to && suggest != null && suggest >= r.to).pop() || null;

export interface SkillMe { name: string; admin: boolean }
export const skillMe = (u: { name: string; role: string }): SkillMe => ({ name: u.name, admin: u.role === 'director' || u.role === 'bd' });
const canSee = (me: SkillMe, t: { name: string; mentor: string }) => me.admin || t.name === me.name || (!!t.mentor && t.mentor === me.name);
const canEdit = (me: SkillMe, t: { name: string; mentor: string }) => t.name !== me.name && (me.admin || (!!t.mentor && t.mentor === me.name));

function cellsOf(d: Db, user: string, levels: Record<string, number>, rules: SkillRules): Record<string, SkillCell> {
  const rows = d.prepare('SELECT * FROM skill_acts WHERE user = ?').all(user) as ActRow[];
  const reqs = (d.prepare('SELECT * FROM skill_reqs WHERE user = ? ORDER BY id').all(user) as ReqRow[]).map(toReq);
  const out: Record<string, SkillCell> = {};
  for (const biz of new Set([...rows.map((r) => r.biz), ...reqs.map((r) => r.biz)])) {
    const mine = rows.filter((r) => r.biz === biz);
    const acts = fillActs(Object.fromEntries(mine.map((r) => [r.act, r.level])));
    const lastRow = mine.slice().sort((a, b) => b.at - a.at)[0];
    const level = levels[biz] || 0;
    const suggest = liveSuggest(acts, level, rules);
    const rq = reqs.filter((r) => r.biz === biz);
    out[biz] = {
      acts, by: lastRow?.by || '', at: lastRow?.at || 0, suggest,
      req: liveReq(rq, level, suggest),
      last: rq.filter((r) => r.status === 'approved' || r.status === 'rejected').pop() || null,
    };
  }
  return out;
}

/* 这个人能看到谁的动作明细:PD / BD 所有人;带教人自己带的人;每个人自己的(只读) */
export function skillBundle(d: Db, user: { name: string; role: string }) {
  const me = skillMe(user);
  const rules = getSkillRules(d);
  const users = trainUsers(d).filter((u) => !u.deleted && !u.disabled && u.role !== 'director' && u.role !== 'bd' && canSee(me, u));
  const people: Record<string, { canEdit: boolean; canApply: boolean; levels: Record<string, number>; cells: Record<string, SkillCell> }> = {};
  for (const u of users) {
    const levels = levelsOf(d, u.name);
    people[u.name] = { canEdit: canEdit(me, u), canApply: !me.admin && canEdit(me, u), levels, cells: cellsOf(d, u.name, levels, rules) };
  }
  return { me, rules, people };
}
export type SkillBundle = ReturnType<typeof skillBundle>;

/* PD / BD 的「我的待办」:等处理的升级申请 */
export interface SkillTodo { kind: 'req'; id: number; user: string; biz: string; from: number; to: number; by: string; at: number }
export function skillTodos(d: Db, user: { name: string; role: string }): SkillTodo[] {
  const me = skillMe(user);
  if (!me.admin) return [];
  const rules = getSkillRules(d);
  const pending = (d.prepare("SELECT * FROM skill_reqs WHERE status = 'pending' ORDER BY id").all() as ReqRow[]).map(toReq);
  const active = new Set(trainUsers(d).filter((u) => !u.deleted && !u.disabled).map((u) => u.name));
  const out: SkillTodo[] = [];
  for (const r of pending) {
    if (!active.has(r.user)) continue;
    const level = levelsOf(d, r.user)[r.biz] || 0;
    const live = liveReq([r], level, liveSuggest(actsOf(d, r.user, r.biz), level, rules));
    if (live && !out.some((x) => x.user === r.user && x.biz === r.biz)) out.push({ kind: 'req', id: r.id, user: r.user, biz: r.biz, from: level, to: r.to, by: r.by, at: r.at });
  }
  return out;
}

/* ── 操作 ── */
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
export function skillAct(d: Db, user: { name: string; role: string }, b: Body, now = Date.now()): { op: string; user?: string } {
  const me = skillMe(user);
  const op = s(b.op, 30);
  const rules = getSkillRules(d);
  const target = (): TUser => {
    const u = trainUsers(d).find((x) => x.name === s(b.user, 60) && !x.deleted && !x.disabled);
    if (!u) throw bad('没有这个人', 'No such user');
    return u;
  };
  /* REQ-086:新加的业务(停用了的也算,矩阵里这一列还在)也有 8 个动作 */
  const bizOf = () => { const biz = s(b.biz, 20); if (!isTrainBiz(biz) && !readBizx(d).some((x) => x.key === biz)) throw bad('业务不对', 'Unknown service'); return biz as string; };
  const needEdit = (u: TUser) => { if (!canEdit(me, u)) throw deny('动作明细只有带教人和 PD / BD 能改;本人只读', 'Only the mentor and PD / BD can change the action details; the person can only read them'); };
  const needAdmin = () => { if (!me.admin) throw deny('只有 PD / BD 能改能力矩阵的等级;带教人可以申请', 'Only PD / BD can change a competency level; the mentor can request it'); };
  const state = (u: TUser, biz: string) => {
    const level = levelsOf(d, u.name)[biz] || 0, acts = actsOf(d, u.name, biz);
    const suggest = liveSuggest(acts, level, rules);
    return { level, acts, suggest, pending: liveReq(reqsOf(d, u.name, biz), level, suggest) };
  };
  switch (op) {
    case 'set': {      // 点一个动作的等级
      const u = target(); needEdit(u);
      const biz = bizOf(), act = Math.round(Number(b.act)), level = Math.round(Number(b.level));
      if (!(act >= 1 && act <= ACT_N)) throw bad('没有这个动作', 'Unknown action');
      if (!(level >= 0 && level <= 3) || !Number.isInteger(Number(b.level))) throw bad('动作的等级是 0 – 3', 'An action level is 0 to 3');
      const cur = actsOf(d, u.name, biz)[act - 1];
      if (cur === level) return { op, user: u.name };
      d.transaction(() => {
        d.prepare('INSERT INTO skill_acts (user, biz, act, level, by, at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(user, biz, act) DO UPDATE SET level = excluded.level, by = excluded.by, at = excluded.at')
          .run(u.name, biz, act, level, me.name, now);
        d.prepare('INSERT INTO skill_act_log (user, biz, act, from_level, to_level, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(u.name, biz, act, cur, level, me.name, now);
        /* 建议没有了(或者降到申请的那一级以下):还在等处理的申请作废。已经采纳的等级不动 */
        const st = state(u, biz);
        d.prepare("UPDATE skill_reqs SET status = 'void', decided_at = ?, note = ? WHERE user = ? AND biz = ? AND status = 'pending' AND to_level > ?")
          .run(now, '动作明细改了，建议没有了 / The action details changed and the suggestion no longer applies', u.name, biz, st.suggest ?? 0);
      })();
      return { op, user: u.name };
    }
    case 'apply': {    // 带教人:有建议时申请升级
      const u = target(); needEdit(u);
      if (me.admin) throw bad('PD / BD 不用申请,直接点「采纳」', 'PD / BD do not need to request — use “Adopt”');
      const biz = bizOf(), st = state(u, biz);
      if (!st.suggest) throw bad('还没有升级建议,不能申请', 'There is no upgrade suggestion yet, so nothing to request');
      if (st.pending) throw bad('已经申请过了,等 PD / BD 处理', 'Already requested — waiting for PD / BD');
      d.prepare("INSERT INTO skill_reqs (user, biz, from_level, to_level, status, by, at) VALUES (?, ?, ?, ?, 'pending', ?, ?)").run(u.name, biz, st.level, st.suggest, me.name, now);
      return { op, user: u.name };
    }
    case 'adopt': {    // PD / BD:采纳建议 → 这时才改等级,记进这个格子原有的评估记录
      needAdmin();
      const u = target();
      const biz = bizOf(), st = state(u, biz);
      if (!st.suggest) throw bad('现在没有升级建议', 'There is no upgrade suggestion right now');
      d.transaction(() => {
        setLevel(d, { user: u.name, biz, level: st.suggest!, source: SOURCE_ACTS, reason: adoptReason(st.acts, st.suggest!, rules, st.pending?.by), ref: st.pending ? `req:${st.pending.id}` : '', by: me.name, at: now });
        d.prepare("UPDATE skill_reqs SET status = 'approved', decided_by = ?, decided_at = ? WHERE user = ? AND biz = ? AND status = 'pending'").run(me.name, now, u.name, biz);
        reconcile(d, u.name, me.name, now);   // 和 PD / BD 手动调等级一样:后面跟着的过关 / 转正判断照常走
      })();
      return { op, user: u.name };
    }
    case 'reject': {   // PD / BD:不采纳(写原因)
      needAdmin();
      const id = Math.round(Number(b.id));
      const r = d.prepare('SELECT * FROM skill_reqs WHERE id = ?').get(id) as ReqRow | undefined;
      if (!r || r.status !== 'pending') throw bad('这条申请已经处理过了,请刷新', 'This request has already been handled — refresh');
      const note = s(b.note, 500);
      if (!note) throw bad('不采纳要写原因', 'Give a reason for not adopting');
      d.prepare("UPDATE skill_reqs SET status = 'rejected', decided_by = ?, decided_at = ?, note = ? WHERE id = ?").run(me.name, now, note, id);
      return { op, user: r.user };
    }
    case 'rules': {    // 8 个动作的文字、升级建议的条件:只有 PD / BD
      if (!me.admin) throw deny('只有 PD / BD 能改', 'Only PD / BD can change this');
      const v = validateSkillRules(b.rules);
      if (!v.ok) throw new TrainError(v.error, 400);
      saveSkillRules(d, v.rules);
      return { op };
    }
    default: throw bad('没有这个操作', 'Unknown operation');
  }
}

/* 用户改名:动作明细、记录、申请里的名字跟着改。在 db.ts 改名的那个事务里调 */
export function rename081(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE OR IGNORE skill_acts SET user = ? WHERE user = ?').run(newName, oldName);
  for (const t of ['skill_act_log', 'skill_reqs']) d.prepare(`UPDATE ${t} SET user = ? WHERE user = ?`).run(newName, oldName);
  for (const t of ['skill_acts', 'skill_act_log', 'skill_reqs']) d.prepare(`UPDATE ${t} SET by = ? WHERE by = ?`).run(newName, oldName);
  d.prepare('UPDATE skill_reqs SET decided_by = ? WHERE decided_by = ?').run(newName, oldName);
}
