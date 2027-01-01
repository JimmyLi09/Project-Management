/* ===== REQ-092 · 个人计划:存取、操作(权限在这里判)、自动结束、回退 =====
   只加 3 张表,别的表一行不改(计划只是引用关卡 / 模块 / 课程 / 额外内容):
   - tr_plan       一个人一份计划:状态(draft 草稿 / active 定稿进行中 / ended 结束 / dropped 没定稿就放弃)、第 1 周的周一、共几周、谁建的 / 定稿 / 结束、
                   定稿或改动的时间(notice_at)和本人点「知道了」的时间(ack_at)
   - tr_plan_item  计划里的一项:种类(stage 业务关 / mod 管理模块 / skill 技能模块 / exit 出关考核)、引用的 id、第几周;计划结束时记下那一刻完成了没有(done)
   - tr_plan_log   每一次改动(谁、什么时候、做了什么,中英各一句)

   谁能做什么:
   - 建草稿、改草稿、自动排一版、放弃草稿:这个人的带教人、PD / BD
   - 定稿:只有 PD / BD(含 FW)
   - 定稿以后:带教人可以把一项挪到别的周;加减项、改开始日期和学习期只有 PD / BD。改动直接生效并通知本人,不用再点一次定稿
   - 结束:新人(还在新人期)定稿的计划只有 PD / BD 能结束(它决定学习期),出关 / 试用结束时自动结束;别的人的计划带教人、PD / BD 都能结束
   - 本人:只读自己的(草稿也看得到,写着「还没定稿」);别的 PM:拿不到
   定稿时(或 PD / BD 往定稿的计划里加一项时)顺手做两件事,和在别处手动做是同一个动作:
   计划里还没开给他的管理模块 → 开(REQ-091「开模块」);还不在名单里的技能模块 → 加进名单(REQ-091「排进个人计划 = 进名单」)。
   从计划里去掉一项不会反过来关模块、移出名单。

   操作(POST /api/train):planCreate / planAuto / planAdd / planMove / planDel / planSet / planFinal / planEnd / planAck。其他人 403。 */
import { E_EXIT_NAME, engSrcStages } from '@/lib/path107';
import { readDirs } from './eng106';
import type Database from 'better-sqlite3';
import { fromTags098 } from './kpi098store';
import { teamFor } from './teamTrain';
import { pickFlag } from './picks108';
import { bad, deny, locked } from './trainErr';
import { INDEPENDENT, bizLabel, stageNo, type PersonView, type TrainConfig } from '@/lib/train';
import { localDay } from '@/lib/localDate';
import {
  PLAN_WEEKS, autoArrange, clampWeeks, dayMs, fitWeeks, isPlanKind, labelOf, mondayOf, planAvail, planCells, weekNow,
  type Plan, type PlanCan, type PlanItem, type PlanKind, type PlanLog, type PlanSrc, type PlanStatus, type PlanView, type SrcExtra, type SrcFix, type SrcSkill,
} from '@/lib/plan092';

type Db = Database.Database;
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);

export const OPS_092 = new Set(['planCreate', 'planAuto', 'planAdd', 'planMove', 'planDel', 'planSet', 'planFinal', 'planEnd', 'planAck']);
export const TABLES_092 = ['tr_plan', 'tr_plan_item', 'tr_plan_log'];

export function ensure092(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_plan (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, status TEXT NOT NULL, start INTEGER NOT NULL, weeks INTEGER NOT NULL,
      created_by TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, final_by TEXT NOT NULL DEFAULT '', final_at INTEGER,
      ended_by TEXT NOT NULL DEFAULT '', ended_at INTEGER, end_reason TEXT NOT NULL DEFAULT '', notice_at INTEGER, ack_at INTEGER);
    CREATE INDEX IF NOT EXISTS tr_plan_user ON tr_plan(user);
    CREATE TABLE IF NOT EXISTS tr_plan_item (id INTEGER PRIMARY KEY AUTOINCREMENT, plan INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', week INTEGER NOT NULL,
      by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, done INTEGER);
    CREATE INDEX IF NOT EXISTS tr_plan_item_plan ON tr_plan_item(plan);
    CREATE TABLE IF NOT EXISTS tr_plan_log (id INTEGER PRIMARY KEY AUTOINCREMENT, plan INTEGER NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', action TEXT NOT NULL,
      zh TEXT NOT NULL DEFAULT '', en TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS tr_plan_log_plan ON tr_plan_log(plan);
  `);
}
const hasTables = (d: Db) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tr_plan'").get();

/* ── 读 ── */
type PRow = { id: number; user: string; status: string; start: number; weeks: number; created_by: string; created_at: number; final_by: string; final_at: number | null; ended_by: string; ended_at: number | null; end_reason: string; notice_at: number | null; ack_at: number | null };
type IRow = { id: number; plan: number; kind: string; ref: string; week: number; done: number | null };
const itemsOf = (d: Db, plan: number): PlanItem[] => (d.prepare('SELECT id, plan, kind, ref, week, done FROM tr_plan_item WHERE plan = ? ORDER BY week, id').all(plan) as IRow[])
  .filter((r) => isPlanKind(r.kind)).map((r) => ({ id: r.id, kind: r.kind as PlanKind, ref: r.ref || '', week: r.week, done: r.done == null ? null : !!r.done }));
const toPlan = (d: Db, r: PRow): Plan => ({
  id: r.id, user: r.user, status: r.status as PlanStatus, start: r.start, weeks: r.weeks,
  createdBy: r.created_by, createdAt: r.created_at, finalBy: r.final_by || '', finalAt: r.final_at ?? null,
  endedBy: r.ended_by || '', endedAt: r.ended_at ?? null, endReason: r.end_reason || '', noticeAt: r.notice_at ?? null, ackAt: r.ack_at ?? null,
  items: itemsOf(d, r.id),
});
export function getPlan(d: Db, id: number): Plan | null {
  const r = d.prepare('SELECT * FROM tr_plan WHERE id = ?').get(id) as PRow | undefined;
  return r ? toPlan(d, r) : null;
}
/* 这个人现在的那一份(草稿或进行中);没有 = null */
export function openPlan(d: Db, user: string): Plan | null {
  if (!hasTables(d)) return null;
  const r = d.prepare("SELECT * FROM tr_plan WHERE user = ? AND status IN ('draft', 'active') ORDER BY id DESC LIMIT 1").get(user) as PRow | undefined;
  return r ? toPlan(d, r) : null;
}
/* 定稿、进行中的那一份 —— 只有它影响「第几周 / 共几周」和关卡的建议完成时间 */
export function activePlan(d: Db, user: string): Plan | null {
  if (!hasTables(d)) return null;
  const r = d.prepare("SELECT * FROM tr_plan WHERE user = ? AND status = 'active' ORDER BY id DESC LIMIT 1").get(user) as PRow | undefined;
  return r ? toPlan(d, r) : null;
}
export const pastPlans = (d: Db, user: string): Plan[] => (hasTables(d) ? (d.prepare("SELECT * FROM tr_plan WHERE user = ? AND status = 'ended' ORDER BY id DESC").all(user) as PRow[]).map((r) => toPlan(d, r)) : []);
/* 有过计划的人(草稿 / 进行中 / 历史;放弃的草稿不算) */
export const plannedUsers = (d: Db): Set<string> => new Set(hasTables(d) ? (d.prepare("SELECT DISTINCT user FROM tr_plan WHERE status IN ('draft', 'active', 'ended')").all() as { user: string }[]).map((r) => r.user) : []);
const logsOf = (d: Db, plan: number): PlanLog[] => (d.prepare('SELECT id, at, by, zh, en FROM tr_plan_log WHERE plan = ? ORDER BY id DESC LIMIT 200').all(plan) as PlanLog[]);
export const logPlan = (d: Db, plan: number, by: string, at: number, action: string, zh: string, en: string) => addLog(d, plan, by, at, action, zh, en);   // REQ-095:加补训时在计划的改动记录里留一条
/* REQ-098:往进行中(定稿)的计划里加一个管理模块(KPI 建议补训、每月改进项选了模块)。就是计划里普通的一项(kind = mod),本人会收到「计划有改动」;
   已经在计划里、已经过关的由调用的人先判断;改动记录由调用的人写(logPlan) */
export function addModItem(d: Db, plan: Pick<Plan, 'id'>, mod: string, week: number, by: string, now: number) {
  d.prepare('INSERT INTO tr_plan_item (plan, kind, ref, week, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(plan.id, 'mod', mod, week, by, now);
  d.prepare('UPDATE tr_plan SET notice_at = ? WHERE id = ?').run(now, plan.id);
}
const addLog = (d: Db, plan: number, by: string, at: number, action: string, zh: string, en: string) =>
  d.prepare('INSERT INTO tr_plan_log (plan, at, by, action, zh, en) VALUES (?, ?, ?, ?, ?, ?)').run(plan, at, by, action, zh.slice(0, 600), en.slice(0, 600));

/* ── 这个人现在有什么可以排(从他的关卡、模块、技能模块、额外内容里现取) ── */
export function skillStates(d: Db, cfg: TrainConfig, user: string, levels: Record<string, number>): SrcSkill[] {
  const att = d.prepare("SELECT course, lesson FROM tr_attend WHERE user = ? AND status = 'present'").all(user) as { course: string; lesson: string }[];
  const passed = new Set((d.prepare("SELECT key FROM tr_assess WHERE user = ? AND key LIKE 'course.%' AND status = 'passed'").all(user) as { key: string }[]).map((r) => r.key));
  return cfg.courses.map((c) => {
    const all = c.lessons.length > 0 && c.lessons.every((l) => att.some((a) => a.course === c.id && a.lesson === l.id));
    /* 按那门课原来的考核;不考核的按点名(每一课都出席) */
    const done = c.exam === 'auto' ? (levels[c.autoBiz || 'model'] || 0) >= INDEPENDENT : c.exam === 'none' ? all : passed.has(`course.${c.id}.exam`);
    return { id: c.id, code: c.code, zh: c.zh, en: c.en, enrolled: c.participants.includes(user), done };
  });
}
export function planSrc(d: Db, cfg: TrainConfig, v: PersonView, extras: SrcExtra[], fixes: SrcFix[] = []): PlanSrc {
  /* 格子里的名字:主线的关写标题(关 1 · 基础认知);业务的关写业务名(关 2 · 效果图、关 3-1 · 动画) */
  const lab = (sid: string, zh: string, en: string, track: string, lang: 'zh' | 'en') =>
    `${lang === 'zh' ? '关' : 'Stage'} ${stageNo(sid)} · ${track !== 'main' ? bizLabel(track, lang) : lang === 'zh' ? zh : en || zh}`;
  return {
    novice: v.exit?.status === 'novice',
    exitDone: v.exit?.status === 'confirmed',
    /* REQ-107:工程师线上的人 —— 可以排的「关」是工程师的关(v.stages 对他们是空的);最后一格叫「转正」 */
    stages: v.eng ? engSrcStages(v.eng, readDirs(d)) : v.stages.map((st) => ({ key: st.key, track: st.track, sid: st.sid, status: st.status, zh: lab(st.sid, st.def.zh, st.def.en, st.track, 'zh'), en: lab(st.sid, st.def.zh, st.def.en, st.track, 'en') })),
    ...(v.line === 'eng' ? { exitName: E_EXIT_NAME } : {}),
    mods: (v.exit?.mods || []).map((m) => ({ id: m.id, zh: m.zh, en: m.en, on: m.on, required: m.required, passed: m.state === 'passed', off: m.off })),
    /* REQ-108:技能模块是 PM 的内容 —— 工程师线上的人,PD 勾了「技能模块」才可以排进计划;没勾时只留他已经在名单里的、已经完成的(记录不丢) */
    skills: skillStates(d, cfg, v.user, v.levels).filter((c) => v.line !== 'eng' || c.enrolled || c.done || pickFlag(d, 'skill')),
    extras,
    fixes,   // REQ-095:排进计划的补训项
    from: fromTags098(d, v.user),   // REQ-098:哪些模块是「来自 KPI / 来自改进项」
    team: teamFor(d, v.user),       // REQ-099:团队培训规划里对象有他的场次(现取,不存在计划里)
  };
}

export function viewPlan(d: Db, plan: Plan, src: PlanSrc, can: PlanCan, now: number): PlanView {
  return {
    id: plan.id, user: plan.user, status: plan.status, start: plan.start, startDay: localDay(new Date(plan.start)), weeks: plan.weeks,
    week: weekNow(plan.start, now), novice: src.novice,
    cells: planCells(plan, src, now),
    avail: plan.status === 'ended' ? [] : planAvail(plan, src),
    log: logsOf(d, plan.id),
    createdBy: plan.createdBy, createdAt: plan.createdAt, finalBy: plan.finalBy, finalAt: plan.finalAt, endedBy: plan.endedBy, endedAt: plan.endedAt, endReason: plan.endReason,
    can,
  };
}
/* novice:这个人现在在新人期 —— 他定稿的计划决定学习期,所以只有 PD / BD 能结束(带教人可以放弃草稿、结束不在新人期的人的计划) */
export const canOf = (plan: Pick<Plan, 'status'>, admin: boolean, mentor: boolean, novice: boolean): PlanCan => ({
  edit: plan.status === 'draft' ? admin || mentor : plan.status === 'active' ? admin : false,   // 加减项、改开始日期和学习期
  move: (plan.status === 'draft' || plan.status === 'active') && (admin || mentor),               // 把一项挪到别的周
  final: plan.status === 'draft' && admin,
  end: plan.status === 'draft' ? admin || mentor : plan.status === 'active' ? admin || (mentor && !novice) : false,
});

/* 本人「我的待办」里的那一条:计划定稿了 / 被改动了,还没点「知道了」 */
export interface PlanNote { plan: number; kind: 'final' | 'changed'; at: number; by: string; changes: { zh: string; en: string }[] }
export function planNote(d: Db, user: string): PlanNote | null {
  const p = activePlan(d, user);
  if (!p || p.noticeAt == null || (p.ackAt != null && p.ackAt >= p.noticeAt)) return null;
  const rows = d.prepare('SELECT at, by, action, zh, en FROM tr_plan_log WHERE plan = ? AND at > ? ORDER BY id').all(p.id, p.ackAt ?? 0) as { at: number; by: string; action: string; zh: string; en: string }[];
  const acts = rows.map((r) => r.action);
  const fin = acts.includes('final');
  /* 刚定稿:一句「定稿了」;定稿以后的改动:列出改了什么(最近 5 条) */
  const after = fin ? rows.slice(acts.lastIndexOf('final') + 1) : rows;
  return { plan: p.id, kind: fin ? 'final' : 'changed', at: p.noticeAt, by: fin ? p.finalBy : rows[rows.length - 1]?.by || p.finalBy, changes: after.slice(-5).map((r) => ({ zh: r.zh, en: r.en })) };
}
export function ackPlan(d: Db, user: string, now: number) {
  const p = activePlan(d, user);
  if (p) d.prepare('UPDATE tr_plan SET ack_at = ? WHERE id = ?').run(now, p.id);
}

/* ── 操作 ── */
export interface Ctx092 {
  me: { name: string; admin: boolean };
  canReview: (who: string) => boolean;      // PD / BD,或者是这个人的带教人
  inTraining: (who: string) => boolean;     // 在能力矩阵里(PM,或者有带教人 / 新人期 / 业务路径 / 级别的人),账号没停用
  src: (who: string) => PlanSrc;
  openMod: (who: string, mod: string) => void;       // 给他开这个管理模块(已经开着 / 本来就要修的,调用的人自己判断过了)
  enroll: (who: string, course: string) => void;     // 把他加进这门技能模块的名单
}
const wk = (n: number, lang: 'zh' | 'en') => (lang === 'zh' ? `第 ${n} 周` : `week ${n}`);

/* 定稿时 / 往定稿的计划里加一项时:顺手开模块、进名单 */
function settle(c: Ctx092, who: string, items: { kind: PlanKind; ref: string }[], src: PlanSrc): { zh: string[]; en: string[] } {
  const zh: string[] = [], en: string[] = [];
  for (const it of items) {
    if (it.kind === 'mod') {
      const m = src.mods.find((x) => x.id === it.ref);
      if (m && !m.on && !m.off) { c.openMod(who, m.id); zh.push(`开了模块 ${m.id}`); en.push(`opened module ${m.id}`); }
    } else if (it.kind === 'skill') {
      const k = src.skills.find((x) => x.id === it.ref);
      if (k && !k.enrolled) { c.enroll(who, k.id); zh.push(`加进 ${k.code} 的名单`); en.push(`added to the ${k.code} list`); }
    }
  }
  return { zh, en };
}

/* 建一份草稿(调用的人自己查过权限、查过他现在没有别的计划)。
   auto:按现在的情况自动排一版;pick:REQ-093 定级结果里选的模块 / 技能模块,一起排进去;from:写进改动记录,说明这份草稿是哪里来的 */
export function createDraft(d: Db, o: { user: string; by: string; now: number; start: number; weeks: number; src: PlanSrc; auto: boolean; pick?: { mods?: string[]; skills?: string[] }; from?: { zh: string; en: string } }): number {
  let id = 0;
  d.transaction(() => {
    id = Number(d.prepare("INSERT INTO tr_plan (user, status, start, weeks, created_by, created_at) VALUES (?, 'draft', ?, ?, ?, ?)").run(o.user, o.start, o.weeks, o.by, o.now).lastInsertRowid);
    const put = d.prepare('INSERT INTO tr_plan_item (plan, kind, ref, week, by, at) VALUES (?, ?, ?, ?, ?, ?)');
    const list = o.auto ? autoArrange(o.src, o.weeks, o.pick) : o.src.novice && !o.src.exitDone ? [{ kind: 'exit' as PlanKind, ref: '', week: o.weeks }] : [];
    for (const it of list) put.run(id, it.kind, it.ref, it.week, o.by, o.now);
    const day = localDay(new Date(o.start));
    addLog(d, id, o.by, o.now, 'create',
      `${o.from ? `${o.from.zh}，` : ''}建了草稿：${day} 开始，共 ${o.weeks} 周${o.auto ? `（自动排了 ${list.length} 项）` : ''}`,
      `${o.from ? `${o.from.en}: ` : ''}${o.from ? 'c' : 'C'}reated a draft: starts ${day}, ${o.weeks} weeks${o.auto ? ` (${list.length} items arranged automatically)` : ''}`);
  })();
  return id;
}

export function act092(d: Db, c: Ctx092, op: string, b: Body, now: number): unknown {
  const me = c.me.name;
  if (op === 'planAck') { ackPlan(d, me, now); return { ok: true }; }
  const needAdmin = () => { if (!c.me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };

  if (op === 'planCreate') {
    const who = s(b.user, 60);
    if (!c.canReview(who)) throw deny('只能给自己带的人建计划', 'You can only create a plan for people you mentor');
    if (who === me && !c.me.admin) throw deny('不能给自己建计划', 'You cannot create your own plan');
    if (!c.inTraining(who)) throw bad('这个人不在培训名单里（或账号已停用）', 'This person is not on the training list (or the account is disabled)');
    if (openPlan(d, who)) throw locked('他已经有一份计划了，先结束那一份', 'This person already has a plan — end it first');
    const weeks = b.weeks == null || b.weeks === '' ? PLAN_WEEKS.def : clampWeeks(b.weeks);
    if (weeks == null) throw bad(`学习期要在 ${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} 周之间`, `The learning period must be ${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} weeks`);
    const day = s(b.start, 10);
    const t0 = day ? dayMs(day) : now;
    if (t0 == null) throw bad('开始日期不对', 'Invalid start date');
    const start = mondayOf(t0);
    return { ok: true, plan: createDraft(d, { user: who, by: me, now, start, weeks, src: c.src(who), auto: !!b.auto }) };
  }

  const plan = getPlan(d, Math.round(Number(b.plan)));
  if (!plan || plan.status === 'dropped') throw bad('没有这份计划', 'No such plan');
  const who = plan.user;
  if (!c.canReview(who)) throw deny('只能改自己带的人的计划', 'You can only change the plan of people you mentor');
  if (who === me && !c.me.admin) throw deny('自己的计划只能看', 'Your own plan is read-only');
  if (plan.status === 'ended') throw locked('这份计划已经结束了', 'This plan has ended');
  const live = plan.status === 'active';
  const needEdit = () => { if (live) needAdmin(); };   // 定稿以后:加减项、改学习期只有 PD / BD
  const touch = () => { if (live) d.prepare('UPDATE tr_plan SET notice_at = ? WHERE id = ?').run(now, plan.id); };
  const src = c.src(who);
  const name = (kind: PlanKind, ref: string) => labelOf(kind, ref, src);
  const weekIn = (x: unknown) => { const w = Math.round(Number(x)); if (!(w >= 1 && w <= plan.weeks)) throw bad(`请选第 1 – ${plan.weeks} 周`, `Choose a week from 1 to ${plan.weeks}`); return w; };

  switch (op) {
    case 'planAuto': {
      needEdit();
      if (live) throw locked('定稿以后不能再自动排，请一项一项改', 'The plan is finalised — change items one by one');
      const list = autoArrange(src, plan.weeks);
      d.transaction(() => {
        d.prepare('DELETE FROM tr_plan_item WHERE plan = ?').run(plan.id);
        const put = d.prepare('INSERT INTO tr_plan_item (plan, kind, ref, week, by, at) VALUES (?, ?, ?, ?, ?, ?)');
        for (const it of list) put.run(plan.id, it.kind, it.ref, it.week, me, now);
        addLog(d, plan.id, me, now, 'auto', `按现在的情况自动排了一版（${list.length} 项）`, `Arranged automatically from the current situation (${list.length} items)`);
      })();
      return { ok: true, n: list.length };
    }
    case 'planAdd': {
      needEdit();
      const kind = b.kind, ref = s(b.ref, 60);
      if (!isPlanKind(kind)) throw bad('不认识的种类', 'Unknown item type');
      const a = planAvail(plan, src).find((x) => x.kind === kind && x.ref === ref);
      if (!a) {
        if (plan.items.some((x) => x.kind === kind && x.ref === ref)) throw locked('这一项已经在计划里了', 'This item is already in the plan');
        throw bad('这一项现在不能排（已经完成，或者不是他的）', 'This item cannot be scheduled (already done, or not theirs)');
      }
      const week = kind === 'exit' ? plan.weeks : weekIn(b.week);
      d.transaction(() => {
        d.prepare('INSERT INTO tr_plan_item (plan, kind, ref, week, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(plan.id, kind, ref, week, me, now);
        const extra = live ? settle(c, who, [{ kind, ref }], src) : { zh: [], en: [] };
        addLog(d, plan.id, me, now, 'add', `把「${a.zh}」排进${wk(week, 'zh')}${extra.zh.length ? `（${extra.zh.join('、')}）` : ''}`, `Scheduled “${a.en}” in ${wk(week, 'en')}${extra.en.length ? ` (${extra.en.join(', ')})` : ''}`);
        touch();
      })();
      return { ok: true };
    }
    case 'planMove': {
      const it = plan.items.find((x) => x.id === Math.round(Number(b.item)));
      if (!it) throw bad('计划里没有这一项', 'No such item in the plan');
      if (it.kind === 'exit') throw bad('出关考核固定在最后一周', 'The exit assessment always sits in the last week');
      const week = weekIn(b.week);
      if (week === it.week) return { ok: true };
      const n = name(it.kind, it.ref);
      d.transaction(() => {
        d.prepare('UPDATE tr_plan_item SET week = ? WHERE id = ?').run(week, it.id);
        addLog(d, plan.id, me, now, 'move', `把「${n.zh}」从${wk(it.week, 'zh')}挪到${wk(week, 'zh')}`, `Moved “${n.en}” from ${wk(it.week, 'en')} to ${wk(week, 'en')}`);
        touch();
      })();
      return { ok: true };
    }
    case 'planDel': {
      needEdit();
      const it = plan.items.find((x) => x.id === Math.round(Number(b.item)));
      if (!it) throw bad('计划里没有这一项', 'No such item in the plan');
      if (it.kind === 'exit' && src.novice) throw bad('新人的计划最后一格是出关考核，不能去掉', 'A new joiner’s plan ends with the exit assessment — it cannot be removed');
      const n = name(it.kind, it.ref);
      d.transaction(() => {
        d.prepare('DELETE FROM tr_plan_item WHERE id = ?').run(it.id);
        addLog(d, plan.id, me, now, 'del', `把「${n.zh}」从计划里去掉（原来在${wk(it.week, 'zh')}）`, `Removed “${n.en}” from the plan (was in ${wk(it.week, 'en')})`);
        touch();
      })();
      return { ok: true };
    }
    case 'planSet': {
      needEdit();
      const weeks = b.weeks == null || b.weeks === '' ? plan.weeks : clampWeeks(b.weeks);
      if (weeks == null) throw bad(`学习期要在 ${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} 周之间`, `The learning period must be ${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} weeks`);
      const day = s(b.start, 10);
      const t0 = day ? dayMs(day) : plan.start;
      if (t0 == null) throw bad('开始日期不对', 'Invalid start date');
      const start = mondayOf(t0);
      if (weeks === plan.weeks && start === plan.start) return { ok: true };
      const moved = fitWeeks(plan.items, weeks);
      d.transaction(() => {
        d.prepare('UPDATE tr_plan SET weeks = ?, start = ? WHERE id = ?').run(weeks, start, plan.id);
        for (const m of moved) d.prepare('UPDATE tr_plan_item SET week = ? WHERE id = ?').run(m.to, m.id);
        const zh: string[] = [], en: string[] = [];
        if (weeks !== plan.weeks) { zh.push(`学习期 ${plan.weeks} 周 → ${weeks} 周`); en.push(`learning period ${plan.weeks} → ${weeks} weeks`); }
        if (start !== plan.start) { zh.push(`开始日期 ${localDay(new Date(plan.start))} → ${localDay(new Date(start))}`); en.push(`start date ${localDay(new Date(plan.start))} → ${localDay(new Date(start))}`); }
        const pushed = moved.filter((m) => m.from > weeks).length;
        if (pushed) { zh.push(`排在后面的 ${pushed} 项挪到了第 ${weeks} 周`); en.push(`${pushed} later item(s) moved to week ${weeks}`); }
        addLog(d, plan.id, me, now, 'set', `改了：${zh.join('；')}`, `Changed: ${en.join('; ')}`);
        touch();
      })();
      return { ok: true };
    }
    case 'planFinal': {
      needAdmin();
      if (live) throw locked('这份计划已经定稿了', 'This plan is already finalised');
      d.transaction(() => {
        const extra = settle(c, who, plan.items, src);
        d.prepare("UPDATE tr_plan SET status = 'active', final_by = ?, final_at = ?, notice_at = ?, ack_at = NULL WHERE id = ?").run(me, now, now, plan.id);
        addLog(d, plan.id, me, now, 'final', `定稿${extra.zh.length ? `（${extra.zh.join('、')}）` : ''}`, `Finalised${extra.en.length ? ` (${extra.en.join(', ')})` : ''}`);
      })();
      return { ok: true };
    }
    case 'planEnd': {
      if (live && src.novice) needAdmin();   // 新人定稿的计划决定他的学习期:结束它 = 改学习期,只有 PD / BD
      const note = s(b.note, 300);
      d.transaction(() => {
        if (live) endPlan(d, plan, src, me, now, 'manual', note);
        else {
          d.prepare("UPDATE tr_plan SET status = 'dropped', ended_by = ?, ended_at = ?, end_reason = 'dropped' WHERE id = ?").run(me, now, plan.id);
          addLog(d, plan.id, me, now, 'drop', `放弃了这份草稿${note ? `：${note}` : ''}`, `Discarded this draft${note ? `: ${note}` : ''}`);
        }
      })();
      return { ok: true };
    }
    default: throw bad('不认识的操作', 'Unknown action');
  }
}

/* 结束一份进行中的计划:记下每一项那一刻完成了没有,存档 */
function endPlan(d: Db, plan: Plan, src: PlanSrc, by: string, now: number, reason: 'manual' | 'exit' | 'prob', note = '') {
  for (const it of plan.items) d.prepare('UPDATE tr_plan_item SET done = ? WHERE id = ?').run(labelOf(it.kind, it.ref, src).done ? 1 : 0, it.id);
  d.prepare("UPDATE tr_plan SET status = 'ended', ended_by = ?, ended_at = ?, end_reason = ? WHERE id = ?").run(by, now, reason, plan.id);
  const [zh, en] = reason === 'exit' ? ['出关（转正），计划自动结束', 'Confirmed — the plan ended automatically'] : reason === 'prob' ? ['试用结束，计划自动结束', 'Probation ended — the plan ended automatically'] : ['结束了这份计划', 'Ended this plan'];
  addLog(d, plan.id, by, now, 'end', `${zh}${note ? `：${note}` : ''}`, `${en}${note ? `: ${note}` : ''}`);
}

/* 出关(转正)或试用结束的那一刻:进行中的计划自动结束(存档),还没定稿的草稿不用了。
   在写试用期状态的地方(trainStore.setProbation)调,所以不管从哪条路转正都会走到。之后再给这个人建的计划不受影响。 */
export function autoEndPlan(d: Db, user: string, by: string, now: number, reason: 'exit' | 'prob', srcOf: () => PlanSrc) {
  if (!hasTables(d)) return;
  const plan = openPlan(d, user);
  if (!plan) return;
  if (plan.status === 'active') endPlan(d, plan, srcOf(), by, now, reason);
  else {
    d.prepare("UPDATE tr_plan SET status = 'dropped', ended_by = ?, ended_at = ?, end_reason = 'dropped' WHERE id = ?").run(by, now, plan.id);
    addLog(d, plan.id, by, now, 'drop', reason === 'exit' ? '已经出关，草稿不用了' : '试用结束，草稿不用了', reason === 'exit' ? 'Already confirmed — the draft is no longer needed' : 'Probation ended — the draft is no longer needed');
  }
}

/* 用户改名:三张表跟着改(在 db.ts 改名的那个事务里调) */
export function rename092(d: Db, oldName: string, newName: string) {
  if (!hasTables(d)) return;
  d.prepare('UPDATE tr_plan SET user = ? WHERE user = ?').run(newName, oldName);
  for (const col of ['created_by', 'final_by', 'ended_by']) d.prepare(`UPDATE tr_plan SET ${col} = ? WHERE ${col} = ?`).run(newName, oldName);
  d.prepare('UPDATE tr_plan_item SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE tr_plan_log SET by = ? WHERE by = ?').run(newName, oldName);
}

/* 回退:去掉 3 张表(调用的人先导出)。别的什么都没动过,学习期自然回到统一的「新人期共几周」。 */
export function rollback092(d: Db, apply: boolean): { counts: Record<string, number>; byStatus: Record<string, number> } {
  const counts: Record<string, number> = {};
  for (const t of TABLES_092) counts[t] = d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1;
  const byStatus: Record<string, number> = {};
  if (counts.tr_plan >= 0) for (const r of d.prepare('SELECT status, COUNT(*) n FROM tr_plan GROUP BY status').all() as { status: string; n: number }[]) byStatus[r.status] = r.n;
  if (apply) d.transaction(() => { for (const t of TABLES_092) d.exec(`DROP TABLE IF EXISTS ${t}`); })();
  return { counts, byStatus };
}
