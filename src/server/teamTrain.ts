/* ===== REQ-069 · 团队培训规划:存储 + 给页面的数据 + 所有操作(权限在这里判)=====
   只加表(4 张),不动别的:
   - tp_requests   ① 要求:谁提的、内容、状态(open 待回复 / planned 已排进计划 / done 已完成 / withdrawn 提的人自己撤回)、负责人的回复
   - tp_plans      ② 计划:哪个月(第几周)、内容、对象(深圳 = 组,新加坡 = 人)、做完了没有、谁参加了;删除只打标记
   - tp_feedback   ④ 每月反馈(一块一个月一条,提交后只读)
   - tp_briefings  每季度第一周「向 WB 讲上季度进展和本季度计划」打的勾
   规则(负责人、深圳的组、期限、目标)在 app_settings.rules069;上线时间 app_settings.req069Since(从这个月起才要交反馈)。
   权限:
   - 看两块、提要求:所有有账号的人
   - 撤回要求:提的人自己,而且还没回复
   - 回复(可排进计划)、排 / 改 / 删计划、标已完成、交反馈、打「已讲」:这一块的负责人(别人 403,PD / BD 不是负责人也 403)
   - 改规则(含指定负责人、填目标):PD / BD
   REQ-099(只加字段,不改老数据):
   - tp_requests 多 auto(1 = 系统汇总的)、mods(哪个模块)、people(哪几个人);tp_plans 多 mods(对应的模块)、docs(教材 = 知识库文档 id)。
   - 模块库、知识库的清单由调用的人传进来(lib),这里不 import 培训那边的代码;系统汇总的生成 / 更新 / 撤回在 server/team099.ts。
   - 权限没有变:系统汇总的要求谁都看得到;回复、排计划、标完成还是只有这一块的负责人。 */
import type Database from 'better-sqlite3';
import {
  ALL, BLOCKS, DEFAULT_TP_RULES, METRICS, feedbackMonths, isBlock, isMonth, isOwner, isQuarter, metricMet, monthOfDay, monthsOfQuarter, progressOf, quarterMetrics,
  quarterOfMonth, replyDueDay, replyOver, sortPlans, tpAlerts, tpTodos, validateTpRules, briefDue,
  type Block, type Member, type MetricKey, type TpBriefing, type TpData, type TpFeedback, type TpPlan, type TpRequest, type TpRules,
} from '@/lib/teamTrain';
import { localDay } from '@/lib/localDate';
import { isEngLevel } from '@/lib/pos085';
import { getPositions } from './trainStore';
import { pickFlag } from './picks108';
import { goneNames } from '@/lib/gone088';
import { isPdBd } from '@/lib/scope101';
import { AUTO_BY, DOCS_MAX, MODS_MAX, docsOfMods, modLabel, type Lib099 } from '@/lib/team099';
import type { SrcTeam } from '@/lib/plan092';
import type { Project } from '@/lib/types';

type Db = Database.Database;
type Body = Record<string, unknown>;
export const RULES_KEY_069 = 'rules069';
export const SINCE_KEY_069 = 'req069Since';
export class TpError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const deny = (zh: string, en: string) => new TpError(`${zh} / ${en}`, 403);
const bad = (zh: string, en: string) => new TpError(`${zh} / ${en}`, 400);
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const j = <T,>(v: string | null | undefined, d: T): T => { try { return v ? (JSON.parse(v) as T) : d; } catch { return d; } };

export function ensure069(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tp_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, block TEXT NOT NULL, by TEXT NOT NULL, content TEXT NOT NULL, at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', reply TEXT NOT NULL DEFAULT '', replied_by TEXT NOT NULL DEFAULT '', replied_at INTEGER, plan_id INTEGER);
    CREATE TABLE IF NOT EXISTS tp_plans (id INTEGER PRIMARY KEY AUTOINCREMENT, block TEXT NOT NULL, month TEXT NOT NULL, week INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo', done_at INTEGER, attended TEXT NOT NULL DEFAULT '[]',
      request_id INTEGER, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, deleted_at INTEGER);
    CREATE TABLE IF NOT EXISTS tp_feedback (block TEXT NOT NULL, month TEXT NOT NULL, did TEXT NOT NULL, effect TEXT NOT NULL, issues TEXT NOT NULL, next TEXT NOT NULL,
      by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (block, month));
    CREATE TABLE IF NOT EXISTS tp_briefings (block TEXT NOT NULL, quarter TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL, PRIMARY KEY (block, quarter));
  `);
  ensure099(d);
}
/* REQ-099:要求多 3 个字段、计划多 2 个字段(都有默认值,老的行 = 不是系统汇总、没有挂模块和教材) */
export const REQ_COLS_099 = ['auto', 'mods', 'people'] as const;
export const PLAN_COLS_099 = ['mods', 'docs'] as const;
const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const colsOf = (d: Db, t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);
export function ensure099(d: Db) {
  const rq = colsOf(d, 'tp_requests'), pl = colsOf(d, 'tp_plans');
  if (!rq.includes('auto')) d.exec('ALTER TABLE tp_requests ADD COLUMN auto INTEGER NOT NULL DEFAULT 0');
  if (!rq.includes('mods')) d.exec("ALTER TABLE tp_requests ADD COLUMN mods TEXT NOT NULL DEFAULT '[]'");
  if (!rq.includes('people')) d.exec("ALTER TABLE tp_requests ADD COLUMN people TEXT NOT NULL DEFAULT '[]'");
  if (!pl.includes('mods')) d.exec("ALTER TABLE tp_plans ADD COLUMN mods TEXT NOT NULL DEFAULT '[]'");
  if (!pl.includes('docs')) d.exec("ALTER TABLE tp_plans ADD COLUMN docs TEXT NOT NULL DEFAULT '[]'");
}
const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
const putSetting = (d: Db, key: string, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
/* 记下上线时间(只记一次):从这个月起才要交每月反馈、才有季度待办 */
export function markSince069(d: Db, now: number) { if (!setting(d, SINCE_KEY_069)) putSetting(d, SINCE_KEY_069, String(now)); }
export function sinceMonth069(d: Db, now: number): string { const v = Number(setting(d, SINCE_KEY_069)); return monthOfDay(localDay(new Date(v > 0 ? v : now))); }
export function getTpRules(d: Db): TpRules {
  const raw = setting(d, RULES_KEY_069);
  if (!raw) return DEFAULT_TP_RULES;
  try { const v = validateTpRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_TP_RULES;
}
export const saveTpRules = (d: Db, rules: TpRules) => putSetting(d, RULES_KEY_069, JSON.stringify(rules));

const rowReq = (r: Record<string, unknown>): TpRequest => ({
  id: r.id as number, block: r.block as Block, by: r.by as string, content: r.content as string, at: r.at as number, status: r.status as TpRequest['status'],
  reply: (r.reply as string) || '', repliedBy: (r.replied_by as string) || '', repliedAt: (r.replied_at as number | null) ?? null, planId: (r.plan_id as number | null) ?? null,
  ...(r.auto ? { auto: true, mods: j<string[]>(r.mods as string, []), people: j<string[]>(r.people as string, []) } : {}),
});
const rowPlan = (r: Record<string, unknown>): TpPlan => ({
  id: r.id as number, block: r.block as Block, month: r.month as string, week: (r.week as number) || 0, content: r.content as string, audience: j<string[]>(r.audience as string, []),
  note: (r.note as string) || '', status: r.status === 'done' ? 'done' : 'todo', doneAt: (r.done_at as number | null) ?? null, attended: j<string[]>(r.attended as string, []),
  requestId: (r.request_id as number | null) ?? null, by: (r.by as string) || '', at: r.at as number,
  mods: j<string[]>(r.mods as string, []), docs: j<string[]>(r.docs as string, []),
});
export function loadTp(d: Db): TpData {
  return {
    requests: (d.prepare("SELECT * FROM tp_requests WHERE status != 'withdrawn' ORDER BY at DESC, id DESC").all() as Record<string, unknown>[]).map(rowReq),
    plans: (d.prepare('SELECT * FROM tp_plans WHERE deleted_at IS NULL ORDER BY month, week, id').all() as Record<string, unknown>[]).map(rowPlan),
    feedback: d.prepare('SELECT block, month, did, effect, issues, next, by, at FROM tp_feedback ORDER BY month DESC').all() as TpFeedback[],
    briefings: d.prepare('SELECT block, quarter, at, by FROM tp_briefings').all() as TpBriefing[],
  };
}
const getReq = (d: Db, id: number) => { const r = d.prepare('SELECT * FROM tp_requests WHERE id = ?').get(id) as Record<string, unknown> | undefined; return r ? rowReq(r) : undefined; };
const getPlan = (d: Db, id: number) => { const r = d.prepare('SELECT * FROM tp_plans WHERE id = ? AND deleted_at IS NULL').get(id) as Record<string, unknown> | undefined; return r ? rowPlan(r) : undefined; };

/* 新加坡那一块按人:在用的 PM 账号。
   REQ-108:职位级别在工程师线上的人按勾选表 ——「算进新加坡 PM 团队的团队培训名单」没勾(出厂)= 不在名单里(哪怕账号角色是 PM);
   勾了 = 在用的工程师都在名单里(不看账号角色)。PM 线的人、没选职位级别的人照旧:看账号角色是不是 PM。以前参加过的场次记录都留着 */
export function pmPeople(d: Db): string[] {
  /* 用户表还没有「职位级别」这一列的库(很早的版本、只建了团队培训几张表的测试库):照原来的查法 */
  if (!d.prepare("SELECT 1 FROM pragma_table_info('users') WHERE name = 'pm_level'").get()) {
    return (d.prepare("SELECT name FROM users WHERE role = 'pm' AND disabled = 0 AND deleted_at = 0 ORDER BY id").all() as { name: string }[]).map((r) => r.name);
  }
  const rows = d.prepare('SELECT name, role, pm_level FROM users WHERE disabled = 0 AND deleted_at = 0 ORDER BY id').all() as { name: string; role: string; pm_level: string | null }[];
  if (!rows.some((r) => r.pm_level)) return rows.filter((r) => r.role === 'pm').map((r) => r.name);
  const positions = getPositions(d);
  const team = pickFlag(d, 'team');
  return rows.filter((r) => (isEngLevel(positions, r.pm_level || '') ? team : r.role === 'pm')).map((r) => r.name);
}
export const membersOf = (rules: TpRules, block: Block, people: string[]): Member[] =>
  (block === 'sz' ? rules.groups.map((g) => ({ id: g.id, zh: g.zh, en: g.en, size: g.size })) : people.map((n) => ({ id: n, zh: n, en: n })));

/* 计划一行:时间、内容、对象 */
function cleanPlan(block: Block, b: Body, rules: TpRules, people: string[], keep: string[] = [], lib?: Lib099, cur?: { mods: string[]; docs: string[] }) {
  const month = s(b.month, 7), week = Math.round(Number(b.week ?? 0));
  if (!isMonth(month)) throw bad('请选哪个月', 'Choose the month');
  if (!(week >= 0 && week <= 5)) throw bad('第几周填 1 – 5,或者不填(整月)', 'The week must be 1 – 5, or blank for the whole month');
  const content = s(b.content, 300);
  if (!content) throw bad('请写内容', 'Describe the session');
  const raw = [...new Set((Array.isArray(b.audience) ? b.audience : []).map((x) => s(x, 60)).filter(Boolean))];
  const valid = new Set([...membersOf(rules, block, people).map((m) => m.id), ...keep]);
  const audience = raw.includes(ALL) ? [ALL] : raw.filter((x) => valid.has(x));
  if (!audience.length) throw bad(block === 'sz' ? '请选对象(哪几个组,或全员)' : '请选对象(哪几位,或全员)', block === 'sz' ? 'Choose the audience (groups, or everyone)' : 'Choose the audience (people, or everyone)');
  /* REQ-099:对应的模块、教材(都是选填)。没有传 lib(老的调用)或这一次没带这两个字段 = 保持原来的 */
  const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).map((x) => s(x, 80)).filter(Boolean))];
  let mods = cur?.mods || [], docs = cur?.docs || [];
  if (lib && b.mods !== undefined) {
    mods = list(b.mods);
    if (mods.length > MODS_MAX) throw bad(`对应的模块最多选 ${MODS_MAX} 个`, `Choose at most ${MODS_MAX} modules`);
    for (const r of mods) if (!(cur?.mods || []).includes(r) && !lib.mods.some((m) => m.ref === r && !m.off)) throw bad('模块库里没有这个模块（或已经停用）', 'This module is not in the module library (or is disabled)');
  }
  if (lib && b.docs !== undefined) {
    docs = list(b.docs);
    if (docs.length > DOCS_MAX) throw bad(`教材最多选 ${DOCS_MAX} 篇`, `Choose at most ${DOCS_MAX} documents`);
    for (const id of docs) if (!(cur?.docs || []).includes(id) && !lib.docs.some((x) => x.id === id)) throw bad('知识库里没有这篇文档', 'This document is not in the knowledge base');
  }
  return { month, week, content, audience, note: s(b.note, 100), mods, docs };
}

export interface TpMe { name: string; role: string }
const isAdmin = (me: TpMe) => me.role === 'director' || me.role === 'bd';
/* REQ-101:团队培训规划的页面和接口只给 PD / BD(含 FW)—— 读、写、「提要求」、总览里的提醒都一样。
   别人以前提的要求留着,照常显示提的人。本人被排进了哪一场,在个人计划 / 成长档案里看(teamFor,不走这里)。 */
export const canSeeTp = (me: TpMe) => isAdmin(me);
export function needTp(me: TpMe) { if (!isAdmin(me)) throw deny('团队培训规划只有 PD / BD 可以打开', 'Team training is for PD / BD only'); }

export function actTp(d: Db, me: TpMe, b: Body, now: number, lib?: Lib099): unknown {
  needTp(me);   // REQ-101
  const rules = getTpRules(d);
  const op = s(b.op, 30);
  const today = localDay(new Date(now));
  const people = pmPeople(d);
  const needOwner = (block: Block) => { if (!isOwner(rules, block, me.name)) throw deny(`只有这一块的负责人${rules.owners[block] ? `(${rules.owners[block]})` : ''}可以做这一步`, `Only this team's training owner${rules.owners[block] ? ` (${rules.owners[block]})` : ''} can do this`); };
  switch (op) {
    /* —— PD / BD(REQ-101 以前:所有有账号的人)—— */
    case 'request': {
      if (!isBlock(b.block)) throw bad('请选给哪一块提', 'Choose which team this is for');
      const content = s(b.content, 1000);
      if (!content) throw bad('请写要求', 'Write the request');
      return { id: Number(d.prepare('INSERT INTO tp_requests (block, by, content, at) VALUES (?, ?, ?, ?)').run(b.block, me.name, content, now).lastInsertRowid) };
    }
    case 'withdraw': {
      const r = getReq(d, Number(b.id));
      if (!r || r.status === 'withdrawn') throw bad('找不到这条要求', 'Request not found');
      if (r.by !== me.name) throw deny('只能撤回自己提的要求', 'You can only withdraw your own request');
      if (r.status !== 'open') throw bad('负责人已经回复了,不能撤回', 'The owner has already replied, so it cannot be withdrawn');
      d.prepare("UPDATE tp_requests SET status = 'withdrawn' WHERE id = ?").run(r.id);
      return null;
    }

    /* —— 这一块的负责人 —— */
    case 'reply': {
      const r = getReq(d, Number(b.id));
      if (!r || r.status === 'withdrawn') throw bad('找不到这条要求', 'Request not found');
      needOwner(r.block);
      if (r.status !== 'open') throw bad('这条已经回复过了', 'This request already has a reply');
      const reply = s(b.reply, 1000);
      if (!reply) throw bad('请写回复', 'Write the reply');
      /* REQ-099:系统汇总的要求排进计划时,对象、模块、教材默认带上那几个人、那个模块和它挂的教材(负责人可以改) */
      const base: Body = r.auto
        ? { content: (r.mods || []).map((x) => modLabel(lib?.mods || [], x, 'zh')).join('、') || r.content.slice(0, 300), audience: r.people || [], mods: r.mods || [], docs: docsOfMods(lib?.mods || [], r.mods || []) }
        : { content: r.content.slice(0, 300) };
      const plan = b.plan && typeof b.plan === 'object' ? cleanPlan(r.block, { ...base, ...Object.fromEntries(Object.entries(b.plan as Body).filter(([, v]) => v !== undefined)) }, rules, people, [], lib) : null;
      let planId: number | null = null;
      d.transaction(() => {
        if (plan) {
          planId = Number(d.prepare('INSERT INTO tp_plans (block, month, week, content, audience, note, request_id, by, at, mods, docs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .run(r.block, plan.month, plan.week, plan.content, JSON.stringify(plan.audience), plan.note, r.id, me.name, now, JSON.stringify(plan.mods), JSON.stringify(plan.docs)).lastInsertRowid);
        }
        d.prepare('UPDATE tp_requests SET status = ?, reply = ?, replied_by = ?, replied_at = ?, plan_id = ? WHERE id = ?').run(plan ? 'planned' : 'done', reply, me.name, now, planId, r.id);
      })();
      return { planId };
    }
    case 'planAdd': {
      if (!isBlock(b.block)) throw bad('哪一块的计划', 'Which team');
      needOwner(b.block);
      const p = cleanPlan(b.block, b, rules, people, [], lib);
      return { id: Number(d.prepare('INSERT INTO tp_plans (block, month, week, content, audience, note, by, at, mods, docs) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(b.block, p.month, p.week, p.content, JSON.stringify(p.audience), p.note, me.name, now, JSON.stringify(p.mods), JSON.stringify(p.docs)).lastInsertRowid) };
    }
    case 'planEdit': {
      const cur = getPlan(d, Number(b.id));
      if (!cur) throw bad('找不到这一场', 'Session not found');
      needOwner(cur.block);
      const p = cleanPlan(cur.block, b, rules, people, cur.audience, lib, { mods: cur.mods || [], docs: cur.docs || [] });
      /* 已完成的:对象改了以后,不在对象里的人 / 组从「参加了」里去掉 */
      const attended = p.audience.includes(ALL) ? cur.attended : cur.attended.filter((x) => p.audience.includes(x));
      d.prepare('UPDATE tp_plans SET month = ?, week = ?, content = ?, audience = ?, note = ?, attended = ?, mods = ?, docs = ? WHERE id = ?')
        .run(p.month, p.week, p.content, JSON.stringify(p.audience), p.note, JSON.stringify(attended), JSON.stringify(p.mods), JSON.stringify(p.docs), cur.id);
      return null;
    }
    case 'planDelete': {
      const cur = getPlan(d, Number(b.id));
      if (!cur) throw bad('找不到这一场', 'Session not found');
      needOwner(cur.block);
      /* REQ-099:从「系统汇总」排进来的可以删(没有哪个人在等这一场);那条要求记成已完成 —— 名单里的人不再为这个模块重复汇总 */
      const from = cur.requestId ? getReq(d, cur.requestId) : undefined;
      if (cur.requestId && !from?.auto) throw bad('这一场是从别人的要求排进来的,不能删;可以改时间和内容', 'This session was planned from a request, so it cannot be deleted — change its date or content instead');
      d.transaction(() => {
        d.prepare('UPDATE tp_plans SET deleted_at = ? WHERE id = ?').run(now, cur.id);
        if (from?.auto) d.prepare("UPDATE tp_requests SET status = 'done', plan_id = NULL WHERE id = ? AND status IN ('planned', 'done')").run(from.id);
      })();
      return null;
    }
    case 'planDone': {
      const cur = getPlan(d, Number(b.id));
      if (!cur) throw bad('找不到这一场', 'Session not found');
      needOwner(cur.block);
      const ok = new Set(cur.audience.includes(ALL) ? [...membersOf(rules, cur.block, people).map((m) => m.id), ...cur.attended] : cur.audience);
      const attended = [...new Set((Array.isArray(b.attended) ? b.attended : []).map((x) => s(x, 60)))].filter((x) => ok.has(x));
      if (!attended.length) throw bad(cur.block === 'sz' ? '请选参加了的组' : '请选参加了的人', cur.block === 'sz' ? 'Choose the groups that attended' : 'Choose the people who attended');
      d.transaction(() => {
        d.prepare("UPDATE tp_plans SET status = 'done', done_at = ?, attended = ? WHERE id = ?").run(cur.doneAt || now, JSON.stringify(attended), cur.id);
        if (cur.requestId) d.prepare("UPDATE tp_requests SET status = 'done' WHERE id = ? AND status = 'planned'").run(cur.requestId);
      })();
      return null;
    }
    case 'planReopen': {
      const cur = getPlan(d, Number(b.id));
      if (!cur) throw bad('找不到这一场', 'Session not found');
      needOwner(cur.block);
      if (cur.status !== 'done') throw bad('这一场还没标已完成', 'This session is not marked as done');
      d.transaction(() => {
        d.prepare("UPDATE tp_plans SET status = 'todo', done_at = NULL, attended = '[]' WHERE id = ?").run(cur.id);
        if (cur.requestId) d.prepare("UPDATE tp_requests SET status = 'planned' WHERE id = ? AND status = 'done'").run(cur.requestId);
      })();
      return null;
    }
    case 'feedback': {
      if (!isBlock(b.block)) throw bad('哪一块的反馈', 'Which team');
      needOwner(b.block);
      const month = s(b.month, 7);
      const since = sinceMonth069(d, now);
      if (!isMonth(month) || month >= monthOfDay(today)) throw bad('只能交已经过完的月份的反馈', 'Feedback can only be submitted for a month that has ended');
      if (month < since) throw bad('这个月在上线之前,不用交', 'That month is before go-live — no feedback needed');
      if (d.prepare('SELECT 1 FROM tp_feedback WHERE block = ? AND month = ?').get(b.block, month)) throw bad('这个月的反馈已经交过了,提交后只读', 'Feedback for that month is already submitted and is read-only');
      const f = { did: s(b.did, 2000), effect: s(b.effect, 2000), issues: s(b.issues, 2000), next: s(b.next, 2000) };
      if (!f.did || !f.effect || !f.issues || !f.next) throw bad('4 栏都要填:做了什么、效果、问题、下月计划', 'Fill in all four: what was done, effect, issues, next month');
      d.prepare('INSERT INTO tp_feedback (block, month, did, effect, issues, next, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(b.block, month, f.did, f.effect, f.issues, f.next, me.name, now);
      return null;
    }
    case 'briefed': {
      if (!isBlock(b.block)) throw bad('哪一块', 'Which team');
      needOwner(b.block);
      const q = s(b.quarter, 7) || quarterOfMonth(monthOfDay(today));
      if (!isQuarter(q) || q > quarterOfMonth(monthOfDay(today))) throw bad('季度不对', 'Invalid quarter');
      d.prepare('INSERT OR IGNORE INTO tp_briefings (block, quarter, at, by) VALUES (?, ?, ?, ?)').run(b.block, q, now, me.name);
      return null;
    }

    /* —— PD / BD:规则(负责人、深圳的组、期限、目标) —— */
    case 'rules': {
      if (!isAdmin(me)) throw deny('只有 PD / BD 可以改团队培训的规则', 'Only PD / BD can change these rules');
      const v = validateTpRules(b.rules);
      if (!v.ok) throw new TpError(v.error, 400);
      const active = new Map((d.prepare('SELECT name, role FROM users WHERE disabled = 0 AND deleted_at = 0').all() as { name: string; role: string }[]).map((r) => [r.name, r.role]));
      for (const k of BLOCKS) {
        const o = v.rules.owners[k.key];
        if (!o) continue;
        if (!active.has(o)) throw bad(`负责人「${o}」不是可用的账号`, `Owner “${o}” is not an active account`);
        /* REQ-101:负责人只能选 PD / BD(含 FW)的账号。这一块原来就是这个人(没改这一项)的不拦 —— 改别的规则时不会被卡住 */
        if (!isPdBd(active.get(o) || '') && rules.owners[k.key] !== o) throw bad(`负责人只能选 PD / BD 的账号(「${o}」不是)`, `The owner must be a PD / BD account (“${o}” is not)`);
      }
      saveTpRules(d, v.rules);
      return { rules: v.rules };
    }
    default:
      throw bad('不认识的操作', 'Unknown action');
  }
}

/* 给页面的数据。quarter = 看哪个季度(计划、进展、顶部的数按它算);要求、反馈、提醒不分季度 */
export interface TrainBrief { status: string; week: number; weeks: number; aware: number; pmLevel: string }
export function bundleTp(d: Db, me: TpMe, o: { quarter?: string; now: number; projects: Project[]; train?: (name: string) => TrainBrief | null; extra?: Partial<Record<MetricKey, number | null>>; lib?: Lib099 }) {
  needTp(me);   // REQ-101
  const rules = getTpRules(d);
  const today = localDay(new Date(o.now));
  const curQ = quarterOfMonth(monthOfDay(today));
  const quarter = isQuarter(o.quarter) ? o.quarter : curQ;
  const since = sinceMonth069(d, o.now);
  const data = loadTp(d);
  const people = pmPeople(d);
  const months = new Set(monthsOfQuarter(quarter));
  const metrics = quarterMetrics(o.projects, quarter, o.extra);
  const admin = isAdmin(me);
  const owns = BLOCKS.map((b) => b.key).filter((b) => isOwner(rules, b, me.name));
  /* 负责人下拉里列的账号。REQ-101:只列 PD / BD(含 FW);没停用、没删除 */
  const users = (d.prepare('SELECT name, role FROM users WHERE disabled = 0 AND deleted_at = 0 ORDER BY id').all() as { name: string; role: string }[]).filter((u) => isPdBd(u.role));
  const gone = goneNames(d.prepare('SELECT name, deleted_at AS deletedAt FROM users').all() as { name: string; deletedAt: number }[]);
  const blocks = Object.fromEntries(BLOCKS.map((b) => {
    const members = membersOf(rules, b.key, people);
    const plans = sortPlans(data.plans.filter((p) => p.block === b.key && months.has(p.month)));
    /* 进展里也列出已经不在名单里、但计划里出现过的人(停用 / 改角色)。
       REQ-088:账号已经删除的不列(每场计划里「对象」「谁参加了」的记录照旧);深圳那一块按组,不是账号,不受影响 */
    const extraIds = [...new Set(plans.flatMap((p) => [...p.audience, ...p.attended]))].filter((id) => id !== ALL && !members.some((m) => m.id === id) && !(b.key === 'sg' && gone.has(id)));
    const all = [...members, ...extraIds.map((id) => ({ id, zh: id, en: id }))];
    return [b.key, {
      owner: rules.owners[b.key],
      ownerOff: !!rules.owners[b.key] && !users.some((u) => u.name === rules.owners[b.key]),   // 负责人的账号停用 / 删除了(REQ-101:或者不再是 PD / BD):要 PD / BD 重新指定
      members,
      requests: data.requests.filter((r) => r.block === b.key).map((r) => ({ ...r, over: replyOver(r, rules.replyDays, today), due: replyDueDay(r.at, rules.replyDays) })),
      plans,
      progress: progressOf(plans, all).filter((m) => m.expected > 0 || members.some((x) => x.id === m.id)),
      planDone: plans.filter((p) => p.status === 'done').length, planTotal: plans.length,
      feedback: feedbackMonths(since, today, rules.feedbackDay, (m) => data.feedback.some((f) => f.block === b.key && f.month === m)).reverse().slice(0, 12)
        .map((x) => ({ ...x, fb: data.feedback.find((f) => f.block === b.key && f.month === x.month) || null })),
      metrics: METRICS[b.key].map((m) => ({ key: m.key, value: metrics[m.key], target: rules.targets[m.key], met: metricMet(m.op, metrics[m.key], rules.targets[m.key]) })),
      brief: { quarter: curQ, due: briefDue(curQ, since), done: data.briefings.find((x) => x.block === b.key && x.quarter === curQ) || null },
    }];
  })) as Record<Block, unknown>;
  const alerts = tpAlerts(rules, data, since, today).filter((a) => admin || owns.includes(a.block));
  return {
    me: { name: me.name, admin, owns },
    rules, since, today, quarter, curQuarter: curQ, people,
    train: o.train ? Object.fromEntries(people.map((n) => [n, o.train!(n)]).filter(([, v]) => v)) : {},
    users,
    blocks, alerts, todos: tpTodos(me.name, rules, data, since, today),
    lib: o.lib || { mods: [], docs: [] },   // REQ-099:模块库(管理 + 技能)、知识库文档的标题 —— 排计划时选,列表里显示
  };
}
/* 总览「风险与受阻」和「我的待办」用的(轻量) */
export function alertsTp(d: Db, me: TpMe, now: number) {
  needTp(me);   // REQ-101:团队培训的提醒只给 PD / BD
  const rules = getTpRules(d);
  const today = localDay(new Date(now));
  const since = sinceMonth069(d, now);
  const data = loadTp(d);
  const admin = isAdmin(me);
  return {
    risks: tpAlerts(rules, data, since, today).filter((a) => admin || isOwner(rules, a.block, me.name)),
    todos: tpTodos(me.name, rules, data, since, today),
    replyDays: rules.replyDays, feedbackDay: rules.feedbackDay,
  };
}

/* 用户改名:负责人、谁提的要求、新加坡计划里的对象 / 参加的人跟着改(回复人、反馈是谁交的属于「当时是谁做的」,不改) */
export function rename069(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE tp_requests SET by = ? WHERE by = ?').run(newName, oldName);
  const rows = d.prepare("SELECT id, audience, attended FROM tp_plans WHERE block = 'sg'").all() as { id: number; audience: string; attended: string }[];
  for (const r of rows) {
    if (!r.audience.includes(JSON.stringify(oldName)) && !r.attended.includes(JSON.stringify(oldName))) continue;
    const fix = (v: string) => JSON.stringify([...new Set(j<string[]>(v, []).map((n) => (n === oldName ? newName : n)))]);
    d.prepare('UPDATE tp_plans SET audience = ?, attended = ? WHERE id = ?').run(fix(r.audience), fix(r.attended), r.id);
  }
  /* REQ-099:系统汇总的要求里的人名(那一句话在页面上是现拼的;存着的那一句也跟着换) */
  const autos = d.prepare('SELECT id, people, content FROM tp_requests WHERE auto = 1').all() as { id: number; people: string; content: string }[];
  for (const r of autos) {
    if (!r.people.includes(JSON.stringify(oldName))) continue;
    d.prepare('UPDATE tp_requests SET people = ?, content = ? WHERE id = ?').run(JSON.stringify(j<string[]>(r.people, []).map((n) => (n === oldName ? newName : n))), r.content.split(oldName).join(newName), r.id);
  }
  const raw = setting(d, RULES_KEY_069);
  if (raw && raw.includes(JSON.stringify(oldName))) {
    const v = validateTpRules(j(raw, {}));
    if (v.ok) { for (const b of BLOCKS) if (v.rules.owners[b.key] === oldName) v.rules.owners[b.key] = newName; saveTpRules(d, v.rules); }
  }
}

/* ── REQ-099:个人计划、成长档案、过关检查那边要的 —— 新加坡那一块里对象有他(或他参加过)的场次 ── */
export function teamFor(d: Db, user: string): SrcTeam[] {
  if (!hasTable(d, 'tp_plans')) return [];
  const rows = (d.prepare("SELECT * FROM tp_plans WHERE block = 'sg' AND deleted_at IS NULL ORDER BY month, week, id").all() as Record<string, unknown>[]).map(rowPlan);
  if (!rows.length) return [];
  let all: Set<string> | null = null;
  const everyone = () => (all ||= new Set(pmPeople(d)));
  return rows.filter((p) => p.audience.includes(user) || (p.audience.includes(ALL) && everyone().has(user)) || (p.status === 'done' && p.attended.includes(user)))
    .map((p) => ({ id: p.id, month: p.month, week: p.week, content: p.content, done: p.status === 'done', attended: p.status === 'done' && p.attended.includes(user), mods: p.mods || [] }));
}
/* 知识库那篇文档的「用在」:挂了它当教材的场次(两块都算) */
export function sessionsWithDoc(d: Db, docId: string): { id: number; block: Block; month: string; week: number; content: string }[] {
  if (!hasTable(d, 'tp_plans') || !colsOf(d, 'tp_plans').includes('docs')) return [];
  const rows = (d.prepare("SELECT * FROM tp_plans WHERE deleted_at IS NULL AND docs LIKE ? ORDER BY month, week, id").all(`%${JSON.stringify(docId)}%`) as Record<string, unknown>[]).map(rowPlan);
  return rows.filter((p) => (p.docs || []).includes(docId)).map((p) => ({ id: p.id, block: p.block, month: p.month, week: p.week, content: p.content }));
}

/* ── REQ-099 系统汇总:读现有的、写(生成 / 更新 / 撤回)。算「该不该」的在 lib/team099.autoSync,凑数据的在 server/team099.ts ── */
export function autoReqs(d: Db): TpRequest[] {
  return (d.prepare("SELECT * FROM tp_requests WHERE auto = 1 AND block = 'sg' AND status != 'withdrawn' ORDER BY id").all() as Record<string, unknown>[]).map(rowReq);
}
export function autoCreate(d: Db, ref: string, people: string[], content: string, now: number): number {
  return Number(d.prepare("INSERT INTO tp_requests (block, by, content, at, auto, mods, people) VALUES ('sg', ?, ?, ?, 1, ?, ?)").run(AUTO_BY, content, now, JSON.stringify([ref]), JSON.stringify(people)).lastInsertRowid);
}
export const autoUpdate = (d: Db, id: number, people: string[], content: string) => d.prepare('UPDATE tp_requests SET people = ?, content = ? WHERE id = ? AND auto = 1').run(JSON.stringify(people), content, id);
export const autoWithdraw = (d: Db, id: number) => d.prepare("UPDATE tp_requests SET status = 'withdrawn' WHERE id = ? AND auto = 1 AND status = 'open'").run(id);

/* 回退:去掉 5 个新字段(调用的人先导出)。系统汇总的要求留着,变成一条普通的要求(谁提的 =「系统汇总」,内容是那一句话);
   场次留着,只是不再挂模块和教材。规则里的「几个人」(autoMin)也去掉 —— 老代码不认识它,留着也不碍事,去掉是为了回退后和升级前一个样。 */
export function rollback099(d: Db, apply: boolean): { reqCols: string[]; planCols: string[]; autoReqs: number; reqMods: number; planMods: number; planDocs: number; autoMin: number | null } {
  const n = (sql: string) => (d.prepare(sql).get() as { n: number }).n;
  const reqCols = hasTable(d, 'tp_requests') ? colsOf(d, 'tp_requests').filter((c) => (REQ_COLS_099 as readonly string[]).includes(c)) : [];
  const planCols = hasTable(d, 'tp_plans') ? colsOf(d, 'tp_plans').filter((c) => (PLAN_COLS_099 as readonly string[]).includes(c)) : [];
  const raw = hasTable(d, 'app_settings') ? setting(d, RULES_KEY_069) : '';
  const rules = j<Record<string, unknown> | null>(raw, null);
  const out = {
    reqCols, planCols,
    autoReqs: reqCols.includes('auto') ? n('SELECT COUNT(*) n FROM tp_requests WHERE auto = 1') : 0,
    reqMods: reqCols.includes('mods') ? n("SELECT COUNT(*) n FROM tp_requests WHERE mods <> '[]'") : 0,
    planMods: planCols.includes('mods') ? n("SELECT COUNT(*) n FROM tp_plans WHERE mods <> '[]'") : 0,
    planDocs: planCols.includes('docs') ? n("SELECT COUNT(*) n FROM tp_plans WHERE docs <> '[]'") : 0,
    autoMin: rules && typeof rules.autoMin === 'number' ? rules.autoMin : null,
  };
  if (apply) {
    d.transaction(() => {
      for (const c of reqCols) d.exec(`ALTER TABLE tp_requests DROP COLUMN ${c}`);
      for (const c of planCols) d.exec(`ALTER TABLE tp_plans DROP COLUMN ${c}`);
      if (rules && 'autoMin' in rules) { delete rules.autoMin; putSetting(d, RULES_KEY_069, JSON.stringify(rules)); }
    })();
  }
  return out;
}
