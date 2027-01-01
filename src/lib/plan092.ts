/* ===== REQ-092 个人计划(按周):纯逻辑,页面和服务端共用 =====
   一个人一份「进行中的计划」:从哪个周一开始、共几周(学习期)、每周排了什么。
   · 计划只是**引用**关卡 / 管理模块 / 技能模块 / 额外内容,它们自己的数据和过关规则一个不动;
     完成与否是从那些数据现算出来的(没有手动勾的地方)。
   · 草稿(draft)→ PD / BD 定稿(active)→ 结束(ended)。只有**定稿的计划**才影响别处:
       有定稿计划的新人,「第几周 / 共几周」「到第 N 周还没出关」按他自己的学习期、从计划第 1 周的周一算;
       排进计划的关,「建议完成时间」= 那一周的周末;没排进去的关、没有计划的人,照旧按「建议第 N 天」。
   · 计划不挡任何关卡:没排进去的照样可以做、可以过;落后只是提醒。
   行的种类现在有 stage / mod / skill / exit;补训(REQ-095)、建议补训(REQ-098)、团队培训(REQ-099)以后往 PlanKind 里加。 */
import { DAY, type StageStatus } from './train';

export const PLAN_WEEKS = { min: 4, max: 16, def: 8 };
export type PlanStatus = 'draft' | 'active' | 'ended' | 'dropped';   // dropped = 没定稿就放弃的草稿(不进历史)
export type PlanKind = 'stage' | 'mod' | 'skill' | 'exit';
export const PLAN_KINDS: PlanKind[] = ['stage', 'mod', 'skill', 'exit'];
export const isPlanKind = (x: unknown): x is PlanKind => typeof x === 'string' && (PLAN_KINDS as string[]).includes(x);

export interface PlanItem { id: number; kind: PlanKind; ref: string; week: number; done?: boolean | null }   // done:计划结束那一刻完成了没有(只有结束的计划有)
export interface Plan {
  id: number; user: string; status: PlanStatus;
  start: number;            // 第 1 周周一 0 点(本地时间)
  weeks: number;            // 学习期
  createdBy: string; createdAt: number;
  finalBy: string; finalAt: number | null;
  endedBy: string; endedAt: number | null; endReason: string;   // exit = 出关自动结束;prob = 试用结束;manual = 手动结束;dropped = 放弃草稿
  noticeAt: number | null; ackAt: number | null;                // 定稿 / 改动的时间;本人点「知道了」的时间
  items: PlanItem[];
}

/* ── 周 ── */
export function mondayOf(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function dayMs(day: string): number | null {
  const m = DAY_RE.exec(day);
  if (!m) return null;
  const t = new Date(+m[1], +m[2] - 1, +m[3]);
  return t.getFullYear() === +m[1] && t.getMonth() === +m[2] - 1 && t.getDate() === +m[3] ? t.getTime() : null;
}
export const weekStart = (start: number, week: number) => start + (week - 1) * 7 * DAY;
export const weekEnd = (start: number, week: number) => start + week * 7 * DAY;   // 这一周结束 = 下周一 0 点
/* 现在是计划的第几周:还没开始 = 0;过了最后一周照样往上数 */
export const weekNow = (start: number, now: number) => (now < start ? 0 : Math.floor((now - start) / (7 * DAY)) + 1);
export const clampWeeks = (n: unknown) => { const x = Math.round(Number(n)); return Number.isFinite(x) && x >= PLAN_WEEKS.min && x <= PLAN_WEEKS.max ? x : null; };

/* ── 可以引用的东西(服务端从这个人现在的数据里取出来) ── */
export interface SrcStage { key: string; track: string; sid: string; zh: string; en: string; status: StageStatus }
export interface SrcMod { id: string; zh: string; en: string; on: boolean; required: boolean; passed: boolean; off: boolean }
export interface SrcSkill { id: string; code: string; zh: string; en: string; enrolled: boolean; done: boolean }
export interface SrcExtra { id: number; text: string; due: string; done: boolean }
/* REQ-095:补训项(评估人确认加进计划以后才有)。plan / week = 排在哪份计划的第几周;不在 tr_plan_item 里,存在 tr_fix 自己身上 */
export interface SrcFix { id: number; zh: string; en: string; done: boolean; plan: number | null; week: number | null }
/* REQ-099:团队培训规划(新加坡那一块)里对象有他的场次。不存在 tr_plan_item 里:每次从团队培训那边现取,
   所以那一场改时间、改对象、删掉,这里自动跟着变。done = 这一场标了「已完成」;attended = 他参加了 */
export interface SrcTeam { id: number; month: string; week: number; content: string; done: boolean; attended: boolean; mods: string[] }
export interface PlanSrc {
  novice: boolean;        // 现在在新人期(计划最后一格放出关考核)
  exitDone: boolean;      // 已转正
  stages: SrcStage[]; mods: SrcMod[]; skills: SrcSkill[]; extras: SrcExtra[];
  fixes?: SrcFix[];       // REQ-095
  from?: Record<string, 'kpi' | 'monthly'>;   // REQ-098:管理模块的来源(KPI 建议补训 / 每月改进项);没有 = 普通排的
  team?: SrcTeam[];       // REQ-099
  /* REQ-107:工程师线上的人 —— stages 里是工程师的关(关 E1、每个方向的关 E2、关 E3;track = 'eng'),
     最后一格不叫「出关考核」,叫「转正」。没有这一项 = PM 线(和以前一样) */
  exitName?: { zh: string; en: string };
}
const stageDone = (s: SrcStage) => s.status === 'passed' || s.status === 'exempt';

/* ── 格子 ── */
export interface PlanCell {
  id: number;                          // 计划里的项 id;额外内容用负数(-tr_extra.id),它不存在计划里;补训项用 -(1000000 + tr_fix.id)(REQ-095);团队培训用 -(2000000 + tp_plans.id)(REQ-099)
  kind: PlanKind | 'extra' | 'fix' | 'team'; ref: string; week: number;
  zh: string; en: string;
  done: boolean;
  late: number;                        // 落后几周(0 = 没落后;只有定稿、进行中的计划才算)
  gone?: boolean;                      // 引用的东西已经不存在(模块被删、路径被关)
  note?: 'open' | 'roster';            // 定稿时会顺手做的:open = 给他开这个模块;roster = 把他加进这门技能模块的名单
  from?: 'kpi' | 'monthly';            // REQ-098:这个管理模块是 KPI 建议补训 / 每月改进项带进来的(只是一个标记)
  absent?: boolean;                    // REQ-099:团队培训这一场开完了,他没参加(不算落后,带教人可以另外安排)
}
/* REQ-099:团队培训的一场落在计划的第几周(不在这份计划的周数里 = null)。
   场次只记「哪个月第几周」:第 N 周 = 这个月 (N-1)×7+1 号那一天所在的周(1 号、8 号、15 号、22 号、29 号);
   「整月(不定周)」= 这个月和计划重叠的第一周。 */
export const sessionDay = (month: string, week: number): string => {
  const last = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
  return `${month}-${String(week ? Math.min((week - 1) * 7 + 1, last) : 1).padStart(2, '0')}`;
};
export function teamWeek(plan: Pick<Plan, 'start' | 'weeks'>, s: { month: string; week: number }): number | null {
  if (s.week) {
    const t = dayMs(sessionDay(s.month, s.week));
    const w = t == null ? 0 : weekNow(plan.start, t);
    return w >= 1 && w <= plan.weeks ? w : null;
  }
  const last = new Date(Number(s.month.slice(0, 4)), Number(s.month.slice(5, 7)), 0).getDate();
  const a = dayMs(`${s.month}-01`), b = dayMs(`${s.month}-${String(last).padStart(2, '0')}`);   // 这个月的第一天、最后一天
  if (a == null || b == null) return null;
  for (let w = 1; w <= plan.weeks; w++) if (weekEnd(plan.start, w) > a && weekStart(plan.start, w) <= b) return w;
  return null;
}

export function labelOf(kind: PlanKind | 'extra', ref: string, src: PlanSrc): { zh: string; en: string; done: boolean; gone: boolean; note?: 'open' | 'roster' } {
  if (kind === 'stage') { const s = src.stages.find((x) => x.key === ref); return s ? { zh: s.zh, en: s.en, done: stageDone(s), gone: false }
    /* REQ-107:计划是在工程师线上排的、人现在改回了 PM 线 —— 这几项留着(不删),写明白是什么 */
    : ref.startsWith('eng.') ? { zh: '工程师路径的关(现在不在工程师线上)', en: 'Engineer-path stage (not on the engineer line now)', done: false, gone: true } : { zh: ref, en: ref, done: false, gone: true }; }
  if (kind === 'mod') {
    const m = src.mods.find((x) => x.id === ref);
    return m ? { zh: `${m.id} ${m.zh}`, en: `${m.id} ${m.en || m.zh}`, done: m.passed, gone: false, ...(!m.on ? { note: 'open' as const } : {}) } : { zh: ref, en: ref, done: false, gone: true };
  }
  if (kind === 'skill') {
    const c = src.skills.find((x) => x.id === ref);
    return c ? { zh: `${c.code} ${c.zh}`.trim(), en: `${c.code} ${c.en || c.zh}`.trim(), done: c.done, gone: false, ...(!c.enrolled ? { note: 'roster' as const } : {}) } : { zh: ref, en: ref, done: false, gone: true };
  }
  if (kind === 'exit') return { zh: src.exitName?.zh || '出关考核', en: src.exitName?.en || 'Exit assessment', done: src.exitDone, gone: false };
  return { zh: ref, en: ref, done: false, gone: true };
}
/* 计划的格子:存着的项 + 落在计划周数里的额外内容(REQ-087,按建议完成日期) */
export function planCells(plan: Plan, src: PlanSrc, now: number): PlanCell[] {
  const live = plan.status === 'active';
  const wn = weekNow(plan.start, now);
  const late = (week: number, done: boolean) => (live && !done && wn > week ? wn - week : 0);
  const cells: PlanCell[] = plan.items.map((it) => {
    const l = labelOf(it.kind, it.ref, src);
    const done = plan.status === 'ended' && it.done != null ? !!it.done : l.done;   // 结束的计划:用结束那一刻记下的
    const from = it.kind === 'mod' ? src.from?.[it.ref] : undefined;
    return { id: it.id, kind: it.kind, ref: it.ref, week: it.week, zh: l.zh, en: l.en, done, late: l.gone ? 0 : late(it.week, done), ...(l.gone ? { gone: true } : {}), ...(l.note && plan.status !== 'ended' ? { note: l.note } : {}), ...(from ? { from } : {}) };
  });
  if (plan.status !== 'ended') for (const x of src.extras) {
    const t = dayMs(x.due);
    if (t == null) continue;
    const w = weekNow(plan.start, t);
    if (w < 1 || w > plan.weeks) continue;
    cells.push({ id: -x.id, kind: 'extra', ref: String(x.id), week: w, zh: x.text, en: x.text, done: x.done, late: late(w, x.done) });
  }
  /* REQ-095:排进这份计划的补训项(结束了的计划里也留着:它是当时计划的一部分) */
  for (const x of src.fixes || []) {
    if (x.plan !== plan.id || x.week == null || x.week < 1 || x.week > plan.weeks) continue;
    cells.push({ id: -(1_000_000 + x.id), kind: 'fix', ref: String(x.id), week: x.week, zh: x.zh, en: x.en || x.zh, done: x.done, late: late(x.week, x.done) });
  }
  /* REQ-099:团队培训的场次(现取;参加了 = 完成,开完了没参加 = 「没参加」,都不算落后) */
  for (const x of src.team || []) {
    const w = teamWeek(plan, x);
    if (w == null) continue;
    cells.push({ id: -(2_000_000 + x.id), kind: 'team', ref: String(x.id), week: w, zh: `团队培训:${x.content}`, en: `Team training: ${x.content}`, done: x.done && x.attended, late: 0, ...(x.done && !x.attended ? { absent: true } : {}) });
  }
  return cells.sort((a, b) => a.week - b.week || a.id - b.id);
}

/* ── 「可以排的」:他开了的业务路径里还没过的关、他要修还没过的模块(没开的也能排,定稿时顺手开)、技能模块 ── */
export interface PlanAvail { kind: PlanKind; ref: string; zh: string; en: string; note?: 'open' | 'roster' }
export function planAvail(plan: Pick<Plan, 'items'>, src: PlanSrc): PlanAvail[] {
  const has = (k: PlanKind, ref: string) => plan.items.some((x) => x.kind === k && x.ref === ref);
  const out: PlanAvail[] = [];
  for (const s of src.stages) if (!stageDone(s) && !has('stage', s.key)) out.push({ kind: 'stage', ref: s.key, zh: s.zh, en: s.en });
  for (const m of src.mods) {
    if (m.passed || has('mod', m.id) || (m.off && !m.on)) continue;   // 停用的模块不再给新的人开
    out.push({ kind: 'mod', ref: m.id, zh: `${m.id} ${m.zh}`, en: `${m.id} ${m.en || m.zh}`, ...(!m.on ? { note: 'open' as const } : {}) });
  }
  for (const c of src.skills) if (!c.done && !has('skill', c.id)) out.push({ kind: 'skill', ref: c.id, zh: `${c.code} ${c.zh}`.trim(), en: `${c.code} ${c.en || c.zh}`.trim(), ...(!c.enrolled ? { note: 'roster' as const } : {}) });
  if (src.novice && !src.exitDone && !has('exit', '')) out.push({ kind: 'exit', ref: '', zh: src.exitName?.zh || '出关考核', en: src.exitName?.en || 'Exit assessment' });
  return out;
}

/* ── 「按现在的情况自动排一版」(只是草稿,人可以改) ──
   关 0 / 关 1、M0 放第 1 周;没学过的业务先排关 2(前半段);主业务关 3-1 排中段、关 3-2 排后段;
   其余要修的管理模块、已经在名单里还没修完的技能模块平均铺开;新人的出关考核放最后一周。 */
/* pick(REQ-093 定级时用):定级结果里选的管理模块 / 技能模块 —— 还没开给他、还不在名单里的也排进去(定稿时才开 / 进名单) */
export function autoArrange(src: PlanSrc, weeks: number, pick?: { mods?: string[]; skills?: string[] }): { kind: PlanKind; ref: string; week: number }[] {
  const N = weeks;
  const out: { kind: PlanKind; ref: string; week: number }[] = [];
  const cl = (w: number) => Math.max(1, Math.min(N, w));
  const spread = <T,>(list: T[], from: number, to: number, put: (x: T, week: number) => void) => {
    const a = cl(from), b = Math.max(a, cl(to));
    list.forEach((x, i) => put(x, a + Math.floor((i * (b - a + 1)) / list.length)));
  };
  const todo = src.stages.filter((s) => !stageDone(s));
  const head = todo.filter((s) => s.track === 'main');   // 关 0 入职定级、关 1 基础认知
  for (const s of head) out.push({ kind: 'stage', ref: s.key, week: 1 });
  const mods = src.mods.filter((m) => !m.passed && (m.on || (!m.off && !!pick?.mods?.includes(m.id))));
  for (const m of mods.filter((x) => x.id === 'M0')) out.push({ kind: 'mod', ref: m.id, week: 1 });
  const front = Math.max(1, Math.floor(N / 2));
  spread(todo.filter((s) => s.track !== 'main' && s.sid === 's2'), head.length ? 2 : 1, front, (s, w) => out.push({ kind: 'stage', ref: s.key, week: w }));
  spread(todo.filter((s) => s.track !== 'main' && s.sid === 's3'), front + 1, Math.max(front + 1, N - 2), (s, w) => out.push({ kind: 'stage', ref: s.key, week: w }));
  spread(todo.filter((s) => s.track !== 'main' && s.sid === 's4'), Math.max(front + 1, N - 2), Math.max(front + 1, N - 1), (s, w) => out.push({ kind: 'stage', ref: s.key, week: w }));
  /* REQ-107 · 工程师的关(PM 线的人没有 track = 'eng' 的关,下面三行不起作用):
     关 E1 排第 2 周(附录 D:第 1 – 2 周);每个方向的关 E2 从第 3 周起铺开;关 E3 排倒数第 2 周;转正(出关考核那一格)在最后一周 */
  const eng = todo.filter((s) => s.track === 'eng');
  for (const s of eng.filter((x) => x.sid === 'e1')) out.push({ kind: 'stage', ref: s.key, week: cl(2) });
  spread(eng.filter((x) => x.sid === 'e2'), 3, Math.max(3, N - 2), (s, w) => out.push({ kind: 'stage', ref: s.key, week: w }));
  for (const s of eng.filter((x) => x.sid === 'e3')) out.push({ kind: 'stage', ref: s.key, week: cl(N - 1) });
  spread(mods.filter((x) => x.id !== 'M0'), 2, N - 1, (m, w) => out.push({ kind: 'mod', ref: m.id, week: w }));
  spread(src.skills.filter((c) => !c.done && (c.enrolled || !!pick?.skills?.includes(c.id))), 2, N - 1, (c, w) => out.push({ kind: 'skill', ref: c.id, week: w }));
  if (src.novice && !src.exitDone) out.push({ kind: 'exit', ref: '', week: N });
  return out;
}

/* 学习期改短了:排在后面的项挪到新的最后一周;出关考核永远在最后一周 */
export function fitWeeks(items: PlanItem[], weeks: number): { id: number; from: number; to: number }[] {
  return items.filter((x) => (x.kind === 'exit' ? x.week !== weeks : x.week > weeks)).map((x) => ({ id: x.id, from: x.week, to: weeks }));
}

/* 排进计划的关:「建议完成时间」= 那一周的周末 */
export function stageDues(plan: Pick<Plan, 'start' | 'items'>): Record<string, { due: number; week: number }> {
  return Object.fromEntries(plan.items.filter((x) => x.kind === 'stage').map((x) => [x.ref, { due: weekEnd(plan.start, x.week), week: x.week }]));
}

/* ── 给页面的一份计划 ── */
export interface PlanLog { id: number; at: number; by: string; zh: string; en: string }
export interface PlanCan { edit: boolean; move: boolean; final: boolean; end: boolean }
export interface PlanView {
  id: number; user: string; status: PlanStatus; start: number; startDay: string; weeks: number;
  week: number;                    // 现在是第几周(0 = 还没开始)
  novice: boolean;
  cells: PlanCell[]; avail: PlanAvail[]; log: PlanLog[];
  createdBy: string; createdAt: number; finalBy: string; finalAt: number | null; endedBy: string; endedAt: number | null; endReason: string;
  can: PlanCan;
}
/* 「超过建议时间」里的一行 */
export interface PlanLate { user: string; plan: number; item: number; kind: PlanKind | 'extra' | 'fix' | 'team'; zh: string; en: string; week: number; late: number }
export const lateRows = (v: Pick<PlanView, 'id' | 'user' | 'cells'>): PlanLate[] =>
  v.cells.filter((c) => c.late > 0 && c.kind !== 'extra').map((c) => ({ user: v.user, plan: v.id, item: c.id, kind: c.kind, zh: c.zh, en: c.en, week: c.week, late: c.late }));   // 额外内容超时已经在 REQ-087 那几行里

export const KIND_ROWS: { kind: PlanKind | 'extra' | 'fix'; zh: string; en: string }[] = [
  { kind: 'stage', zh: '业务关', en: 'Service stages' },
  { kind: 'mod', zh: '管理模块', en: 'Management modules' },
  { kind: 'skill', zh: '技能模块', en: 'Skill modules' },
  { kind: 'fix', zh: '补训', en: 'Remedial' },            // REQ-095:系统按评估结果建议、评估人确认后加的;完成靠再评
  { kind: 'extra', zh: '额外内容', en: 'Extra items' },
  { kind: 'exit', zh: '出关考核', en: 'Exit assessment' },
];
/* REQ-099:团队培训规划里对象有他的场次。不是计划里能加 / 能挪的一项,所以不放进 KIND_ROWS(那是「可以往计划里加什么」的清单);
   有场次落在这份计划里时,页面把这一行画在「技能模块」下面。 */
export const TEAM_ROW = { kind: 'team' as const, zh: '团队培训', en: 'Team training' };
