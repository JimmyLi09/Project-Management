/* ===== REQ-069 · 团队培训规划(深圳制作团队 / 新加坡 PM 团队)=====
   纯计算,前后端、单元测试都用。两块结构一样,是一个循环:
     ① 要求(有账号的人都能提)→ 负责人回复,可以「排进计划」→ ② 本季度计划(负责人排,每场做完标已完成、选谁参加了)
     → ③ 进展(每组 / 每人 已参加 N / 应参加 M 场,按 ② 自动算)→ ④ 每月反馈(负责人每月 5 号前交上个月的,提交后只读)。
   · 深圳按组记(深圳同事没有平台账号,平台上不出现个人);新加坡按人(PM 账号)。
   · 负责人:每块一个账号,PD / BD 在「规则设置 · 团队培训」里指定(深圳 = FW,新加坡 = JM)。只有负责人能回复、排计划、交反馈;
     PD / BD 不是这一块的负责人时,在这一块也只能提要求(验收:FW 在新加坡那一块只能提要求)。
   · 期限(可改):负责人 5 个工作日内回复;每月 5 号前交上个月的反馈。超了 → 总览「风险与受阻」(REQ-071)。
   · 顶部的数:深圳 = 内部查出错误数(REQ-065)、制作一次通过率(REQ-070);新加坡 = PM 交代有误条数(REQ-065)、质量分平均(REQ-070)。
     显示本季度的值和目标(目标 PD / BD 填);070 上线前那两个显示「—」。 */
import { isWorkingDay } from '@/features/schedule-planner/domain/duration';
import { addDays, type LocalDate } from '@/features/schedule-planner/domain/schedule';
import { localDay } from './localDate';
import { roundsOf } from './revRounds';
import type { Project } from './types';
import { isThird } from './maker077';

type Lang = 'zh' | 'en';
export type Block = 'sz' | 'sg';
export const BLOCKS: { key: Block; zh: string; en: string; byZh: string; byEn: string }[] = [
  { key: 'sz', zh: '深圳制作团队', en: 'Shenzhen production team', byZh: '按组', byEn: 'by group' },
  { key: 'sg', zh: '新加坡 PM 团队', en: 'Singapore PM team', byZh: '按人', byEn: 'by person' },
];
export const isBlock = (x: unknown): x is Block => x === 'sz' || x === 'sg';
export const blockName = (b: Block, lang: Lang) => { const x = BLOCKS.find((k) => k.key === b)!; return lang === 'zh' ? x.zh : x.en; };
export const ALL = '*';   // 对象 = 全员

/* ---------- 规则设置 ---------- */
export interface TpGroup { id: string; zh: string; en: string; size: number }   // 深圳的组(size = 人数,0 = 不显示)
export type MetricKey = 'errors' | 'firstPass' | 'pmErr' | 'quality';
export const METRICS: Record<Block, { key: MetricKey; zh: string; en: string; unitZh: string; unitEn: string; op: '<=' | '>='; dep: '065' | '070' }[]> = {
  sz: [
    { key: 'errors', zh: '内部查出错误数', en: 'Internal errors found', unitZh: '处 / 次', unitEn: 'per output', op: '<=', dep: '065' },
    { key: 'firstPass', zh: '制作一次通过率', en: 'Production first-pass rate', unitZh: '%', unitEn: '%', op: '>=', dep: '070' },
  ],
  sg: [
    { key: 'pmErr', zh: 'PM 交代有误条数', en: 'PM briefing errors', unitZh: '条', unitEn: '', op: '<=', dep: '065' },
    { key: 'quality', zh: '质量分平均', en: 'Average quality score', unitZh: '分', unitEn: 'pts', op: '>=', dep: '070' },
  ],
};
export const METRIC_KEYS: MetricKey[] = ['errors', 'firstPass', 'pmErr', 'quality'];
export interface TpRules {
  owners: Record<Block, string>;                 // 每块的负责人(姓名);空 = 还没指定
  groups: TpGroup[];                             // 深圳的组
  replyDays: number;                             // 负责人几个工作日内回复
  feedbackDay: number;                           // 每月几号前交上个月的反馈
  targets: Record<MetricKey, number | null>;     // 顶部 4 个数的目标(空 = 还没填)
  autoMin: number;                               // REQ-099:同一个模块在几个人(或更多)的个人计划 / 待补训里、都还没过关 → 新加坡那一块自动汇总成一条要求
}
export const AUTO_MIN = { min: 2, max: 20, def: 3 };
export const DEFAULT_TP_RULES: TpRules = {
  owners: { sz: '', sg: '' },
  groups: [
    { id: 'model', zh: '模型组', en: 'Modelling', size: 0 },
    { id: 'render', zh: '渲染 / 后期组', en: 'Rendering / post', size: 0 },
    { id: 'anim', zh: '动画组', en: 'Animation', size: 0 },
    { id: 'interior', zh: '室内组', en: 'Interior', size: 0 },
    { id: 'control', zh: '中控 / 硬件组', en: 'Show control / hardware', size: 0 },
  ],
  replyDays: 5, feedbackDay: 5,
  targets: { errors: null, firstPass: null, pmErr: null, quality: null },
  autoMin: AUTO_MIN.def,
};
const str = (x: unknown, n: number) => String(x ?? '').trim().slice(0, n);
export function validateTpRules(raw: unknown): { ok: true; rules: TpRules } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<TpRules>;
  const owners = { sz: str(r.owners?.sz, 60), sg: str(r.owners?.sg, 60) };
  const seen = new Set<string>();
  const groups: TpGroup[] = [];
  for (const g0 of (Array.isArray(r.groups) ? r.groups : DEFAULT_TP_RULES.groups).slice(0, 12)) {
    const g = (g0 || {}) as Partial<TpGroup>;
    const zh = str(g.zh, 40), en = str(g.en, 60);
    if (!zh || !en) return { ok: false, error: '每个组的名称中英文都要写 / Give every group a Chinese and an English name' };
    let id = str(g.id, 20).replace(/[^A-Za-z0-9_-]/g, '');
    if (!id || id === ALL || seen.has(id)) id = `g${Math.random().toString(36).slice(2, 8)}`;
    seen.add(id);
    const size = Number(g.size ?? 0);
    if (!Number.isInteger(size) || size < 0 || size > 999) return { ok: false, error: '组的人数填 0 – 999 的整数(0 = 不显示)/ Group size must be a whole number from 0 to 999 (0 hides it)' };
    groups.push({ id, zh, en, size });
  }
  if (!groups.length) return { ok: false, error: '深圳至少要有 1 个组 / Shenzhen needs at least one group' };
  const replyDays = Number(r.replyDays ?? DEFAULT_TP_RULES.replyDays), feedbackDay = Number(r.feedbackDay ?? DEFAULT_TP_RULES.feedbackDay);
  if (!Number.isInteger(replyDays) || replyDays < 1 || replyDays > 30) return { ok: false, error: '回复期限填 1 – 30 个工作日 / The reply deadline must be 1 – 30 working days' };
  if (!Number.isInteger(feedbackDay) || feedbackDay < 1 || feedbackDay > 28) return { ok: false, error: '交反馈的日子填 1 – 28 号 / The feedback day must be between the 1st and the 28th' };
  const targets = {} as Record<MetricKey, number | null>;
  for (const k of METRIC_KEYS) {
    const v = (r.targets as Record<string, unknown> | undefined)?.[k];
    if (v === null || v === undefined || v === '') { targets[k] = null; continue; }
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || n > 1000) return { ok: false, error: '目标填 0 – 1000 的数,或者空着 / A target must be a number from 0 to 1000, or blank' };
    targets[k] = Math.round(n * 10) / 10;
  }
  const autoMin = Number(r.autoMin ?? AUTO_MIN.def);   // 老的规则里没有这一项 = 出厂值
  if (!Number.isInteger(autoMin) || autoMin < AUTO_MIN.min || autoMin > AUTO_MIN.max) return { ok: false, error: `自动汇总的人数填 ${AUTO_MIN.min} – ${AUTO_MIN.max} 的整数 / The number of people for an automatic summary must be a whole number from ${AUTO_MIN.min} to ${AUTO_MIN.max}` };
  return { ok: true, rules: { owners, groups, replyDays, feedbackDay, targets, autoMin } };
}
export const isOwner = (rules: TpRules, block: Block, name: string) => !!name && rules.owners[block] === name;

/* ---------- 数据 ---------- */
export type ReqStatus = 'open' | 'planned' | 'done' | 'withdrawn';
export interface TpRequest {
  id: number; block: Block; by: string; content: string; at: number; status: ReqStatus; reply: string; repliedBy: string; repliedAt: number | null; planId: number | null;
  auto?: boolean; mods?: string[]; people?: string[];   // REQ-099:系统汇总的要求(只有新加坡那一块):哪个模块、哪几个人
}
export interface TpPlan {
  id: number; block: Block; month: string; week: number;   // month = YYYY-MM;week 0 = 整月,1 – 5 = 第几周
  content: string; audience: string[]; note: string;        // audience:深圳 = 组 id,新加坡 = 人名;['*'] = 全员
  status: 'todo' | 'done'; doneAt: number | null; attended: string[];
  requestId: number | null; by: string; at: number;
  mods?: string[]; docs?: string[];                        // REQ-099:对应的模块(lib/team099 的写法:mod:M4 / skill:M1)、教材(知识库文档 id);都是选填
}
export interface TpFeedback { block: Block; month: string; did: string; effect: string; issues: string; next: string; by: string; at: number }
export interface TpBriefing { block: Block; quarter: string; at: number; by: string }
export const REQ_STATUS: Record<Exclude<ReqStatus, 'withdrawn'>, { zh: string; en: string; fg: string; bg: string }> = {
  open: { zh: '待回复', en: 'Awaiting reply', fg: '#a8690b', bg: '#fbf0dc' },
  planned: { zh: '已排进计划', en: 'Planned', fg: '#2F6FB0', bg: '#e6eef8' },
  done: { zh: '已完成', en: 'Done', fg: '#0f6a48', bg: '#e6f2ec' },
};

/* ---------- 季度、月份 ---------- */
const pad = (n: number) => String(n).padStart(2, '0');
export const isMonth = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);
export const isQuarter = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-Q[1-4]$/.test(x);
export const quarterOfMonth = (m: string) => `${m.slice(0, 4)}-Q${Math.floor((Number(m.slice(5, 7)) - 1) / 3) + 1}`;
export const monthsOfQuarter = (q: string) => { const y = q.slice(0, 4), s = (Number(q.slice(6)) - 1) * 3 + 1; return [0, 1, 2].map((i) => `${y}-${pad(s + i)}`); };
export const shiftMonth = (m: string, n: number) => { const t = Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1 + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };
export const shiftQuarter = (q: string, n: number) => quarterOfMonth(shiftMonth(monthsOfQuarter(q)[0], n * 3));
export const monthOfDay = (day: string) => day.slice(0, 7);
export const quarterLabel = (q: string, lang: Lang) => (lang === 'zh' ? `${q.slice(0, 4)} 年第 ${q.slice(6)} 季度` : `Q${q.slice(6)} ${q.slice(0, 4)}`);
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (m: string, lang: Lang, year = false) => { const n = Number(m.slice(5, 7)); return lang === 'zh' ? `${year ? `${m.slice(0, 4)} 年 ` : ''}${n} 月` : `${MON_EN[n - 1]}${year ? ` ${m.slice(0, 4)}` : ''}`; };
export const planWhen = (p: Pick<TpPlan, 'month' | 'week'>, lang: Lang) => `${monthLabel(p.month, lang)}${p.week ? ` W${p.week}` : ''}`;
export const sortPlans = <T extends Pick<TpPlan, 'month' | 'week' | 'id'>>(ps: T[]) => [...ps].sort((a, b) => a.month.localeCompare(b.month) || (a.week || 9) - (b.week || 9) || a.id - b.id);

/* ---------- ③ 进展:每组 / 每人 已参加 N / 应参加 M 场 ---------- */
export interface Member { id: string; zh: string; en: string; size?: number }
export const targets = (p: Pick<TpPlan, 'audience'>, id: string) => p.audience.includes(ALL) || p.audience.includes(id);
export function progressOf(plans: TpPlan[], members: Member[]): (Member & { expected: number; attended: number })[] {
  return members.map((m) => {
    const mine = plans.filter((p) => targets(p, m.id));
    return { ...m, expected: mine.length, attended: mine.filter((p) => p.status === 'done' && p.attended.includes(m.id)).length };
  });
}
export function audienceText(p: Pick<TpPlan, 'audience' | 'note'>, members: Member[], lang: Lang): string {
  const names = p.audience.includes(ALL) ? [lang === 'zh' ? '全员' : 'Everyone'] : p.audience.map((id) => { const m = members.find((x) => x.id === id); return m ? (lang === 'zh' ? m.zh : m.en) : id; });
  return names.join(lang === 'zh' ? '、' : ', ') + (p.note ? (lang === 'zh' ? `（${p.note}）` : ` (${p.note})`) : '');
}

/* ---------- 期限 ---------- */
/* 提出之后过了几个工作日(提出当天不算) */
export function workdaysSince(at: number, today: string): number {
  let d = localDay(new Date(at)) as LocalDate, n = 0;
  for (let guard = 0; d < today && guard < 800; guard++) { d = addDays(d, 1); if (isWorkingDay(d)) n++; }
  return n;
}
/* 没回复超了几个工作日(0 = 还在期限内) */
export const replyOver = (r: Pick<TpRequest, 'status' | 'at'>, replyDays: number, today: string) => (r.status === 'open' ? Math.max(0, workdaysSince(r.at, today) - replyDays) : 0);
/* 最晚哪天回复 */
export function replyDueDay(at: number, replyDays: number): string {
  let d = localDay(new Date(at)) as LocalDate;
  for (let left = replyDays, guard = 0; left > 0 && guard < 800; guard++) { d = addDays(d, 1); if (isWorkingDay(d)) left--; }
  return d;
}
/* 某个月的反馈最晚哪天交(下个月的几号) */
export const feedbackDueDay = (month: string, feedbackDay: number) => `${shiftMonth(month, 1)}-${pad(feedbackDay)}`;
export type FbState = 'done' | 'due' | 'late';
/* 该交反馈的月份:从上线那个月起,到上个月为止(这个月的要等下个月) */
export function feedbackMonths(sinceMonth: string, today: string, feedbackDay: number, has: (m: string) => boolean): { month: string; due: string; state: FbState }[] {
  const out: { month: string; due: string; state: FbState }[] = [];
  const cur = monthOfDay(today);
  for (let m = sinceMonth, guard = 0; m < cur && guard < 240; m = shiftMonth(m, 1), guard++) {
    const due = feedbackDueDay(m, feedbackDay);
    out.push({ month: m, due, state: has(m) ? 'done' : today > due ? 'late' : 'due' });
  }
  return out;
}

/* ---------- 顶部的数 ---------- */
export function quarterMetrics(projects: Project[], quarter: string, extra: Partial<Record<MetricKey, number | null>> = {}): Record<MetricKey, number | null> {
  const months = new Set(monthsOfQuarter(quarter));
  let outs = 0, errors = 0, pmErr = 0;
  for (const p of projects) for (const pk of p.packages || []) for (const r of roundsOf(pk)) {
    /* REQ-077:内部查出错误数只算深圳做的业务;PM 交代有误照旧全算 */
    if (!isThird(pk) && r.status === 'delivered' && r.outAt && months.has(localDay(new Date(r.outAt)).slice(0, 7))) { outs++; errors += r.errors || 0; }
    if ((r.causes || []).includes('pm') && months.has(String(r.date || '').slice(0, 7))) pmErr++;
  }
  return { errors: outs ? Math.round((errors / outs) * 10) / 10 : null, pmErr, firstPass: extra.firstPass ?? null, quality: extra.quality ?? null };
}
/* 达标了没有(没有值或没填目标 = null) */
export const metricMet = (op: '<=' | '>=', value: number | null, target: number | null) => (value === null || target === null ? null : op === '<=' ? value <= target : value >= target);

/* ---------- 提醒(REQ-071)和待办 ---------- */
export interface TpData { requests: TpRequest[]; plans: TpPlan[]; feedback: TpFeedback[]; briefings: TpBriefing[] }
export interface TpAlert {
  type: 'reply' | 'feedback'; block: Block; owner: string;
  n: number;                    // reply:几条超期没回复;feedback:几个月没交
  over?: number; by?: string; at?: number;   // reply:最久的那条超了几个工作日、谁提的、哪天提的
  months?: string[];            // feedback:哪几个月
}
export function tpAlerts(rules: TpRules, data: Pick<TpData, 'requests' | 'feedback'>, sinceMonth: string, today: string): TpAlert[] {
  const out: TpAlert[] = [];
  for (const b of BLOCKS) {
    const late = data.requests.filter((r) => r.block === b.key && replyOver(r, rules.replyDays, today) > 0).sort((x, y) => x.at - y.at);
    if (late.length) out.push({ type: 'reply', block: b.key, owner: rules.owners[b.key], n: late.length, over: replyOver(late[0], rules.replyDays, today), by: late[0].by, at: late[0].at });
    const fb = feedbackMonths(sinceMonth, today, rules.feedbackDay, (m) => data.feedback.some((f) => f.block === b.key && f.month === m)).filter((x) => x.state === 'late');
    if (fb.length) out.push({ type: 'feedback', block: b.key, owner: rules.owners[b.key], n: fb.length, months: fb.map((x) => x.month) });
  }
  return out;
}
/* 负责人的待办:待回复的要求、还没交的反馈、每季度第一周向 WB 讲进展和计划 */
export interface TpTodo { type: 'reply' | 'feedback' | 'brief'; block: Block; n?: number; months?: string[]; due?: string; late?: boolean; quarter?: string }
export const briefDue = (quarter: string, sinceMonth: string) => monthsOfQuarter(quarter)[0] >= sinceMonth;   // 上线之后才开始的季度
export function tpTodos(name: string, rules: TpRules, data: TpData, sinceMonth: string, today: string): TpTodo[] {
  const out: TpTodo[] = [];
  for (const b of BLOCKS) {
    if (!isOwner(rules, b.key, name)) continue;
    const open = data.requests.filter((r) => r.block === b.key && r.status === 'open');
    if (open.length) out.push({ type: 'reply', block: b.key, n: open.length, late: open.some((r) => replyOver(r, rules.replyDays, today) > 0) });
    const fb = feedbackMonths(sinceMonth, today, rules.feedbackDay, (m) => data.feedback.some((f) => f.block === b.key && f.month === m)).filter((x) => x.state !== 'done');
    if (fb.length) out.push({ type: 'feedback', block: b.key, months: fb.map((x) => x.month), due: fb[fb.length - 1].due, late: fb.some((x) => x.state === 'late') });
    const q = quarterOfMonth(monthOfDay(today));
    if (briefDue(q, sinceMonth) && !data.briefings.some((x) => x.block === b.key && x.quarter === q)) {
      out.push({ type: 'brief', block: b.key, quarter: q, late: today > `${monthsOfQuarter(q)[0]}-07` });
    }
  }
  return out;
}
