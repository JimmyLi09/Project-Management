/* ===== REQ-070 · 质量分(5 个指标)、修改轮数按原因、晋级三条件、季度评估建议、制作一次通过率 =====
   纯函数,前后端、单元测试都用。「量」和「质」分开:项目分值(季度积分,REQ-038 / 063,不变)看做了多少;
   质量分看做得怎么样。全部按**原因**算:客户原因的延期、客户原因的修改不扣 PM 的分。
     闸门准时率   确认节点按时完成的比例。确认节点 = 这份业务排期里标了冻结点的阶段;一个都没标的业务(效果图、动画这类
                  按日期排的模板)每个阶段都算。应完成日 = 原计划里这个阶段的结束日
                  + 这份业务记过的「客户设计变更 / 资料逾期」延期天数(内部原因的延期不加)。
                  上线日之前就该完成的节点不算。
     修改轮数     平均每个项目有几轮修改标了「PM 交代有误」(只看新格式的修改记录;没有原因的老记录不算)。
     修改费回收率 应收费的轮里客户已确认收费的比例(REQ-063 的算法,没动)。
     流程执行     交接会议按时开 + E1 / B / DC / E4 / E5 按时发出的比例(每一项见 processItems)。
     深圳组长评分 项目结束评分卡里各组组长的 3 题(1 – 5 分):一个项目几个组取平均,几个项目再取平均,÷ 5 × 100。
                  REQ-077:全部业务都是第三方做的项目不需要(不计);制作一次通过率也只算深圳做的业务。
   某一项这期没有数据 = 不计,它的权重按比例分给其余几项(和 REQ-037 的加权总分一样的做法)。新人期的人不算质量分。
   项目算在负责 PM(owners)头上;手动归档的项目不算(开 Invoice 自动归档的照算),售前记录不算。 */
import { isWorkingDay } from '@/features/schedule-planner/domain/duration';
import { addDays, type LocalDate } from '@/features/schedule-planner/domain/schedule';
import { isApproach } from './approach';
import { calDone, calSchedules, changesOf, pkgDelays } from './delays';
import { DEFAULT_NEXT, type BandState, type LevelBands, type Period } from './kpi';
import { localDay } from './localDate';
import { coversOf, gateEnforced, gateRowIdx, planSessions, type MeetingRules } from './meetings';
import { Q_KEYS, pmRoundsScore, type QKey, type QualityRules } from './qualityRules';
import { roundsOf } from './revRounds';
import { countCharged, emptyFee, handoverDay, recoverPct, roundMap, type FeeCount, type RevRules } from './revisions';
import { isStageRow } from './scheduleSync';
import type { Project, ServicePackage } from './types';
import { allThird, isThird } from './maker077';

export const SINCE_KEY_070 = 'req070Since';
export interface MailTick { at: number; by: string }

const counted = (p: Project) => !isApproach(p) && (!p.archived || p.archiveReason === 'invoiced');
const owns = (p: Project, name: string) => (p.owners || []).includes(name);
const dayOf = (ms: number) => localDay(new Date(ms));
const pct = (hit: number, all: number): number | null => (all ? Math.round((hit / all) * 100) : null);
export function plusWorkingDays(day: string, n: number): string {
  let d = day as LocalDate;
  for (let left = n, guard = 0; left > 0 && guard < 400; guard++) { d = addDays(d, 1); if (isWorkingDay(d)) left--; }
  return d;
}

/* ---------- 闸门准时率 ---------- */
export interface GateItem { pid: string; project: string; svc: string; stage: string; stageEn: string; due: string; done: string; excused: number; hit: boolean; day: string }
/* 一个项目的确认节点(标了冻结点的阶段;这份业务一个都没标 = 每个阶段)。只算有原计划(pk.plan0)的业务;完成那天没有记下来的(上线前就做完的)不算;
   还没做完、应完成日也还没过的不算。day = 这个节点算在哪一天(做完那天;没做完 = 应完成日)。 */
export function gateItems(p: Project, today: string): GateItem[] {
  const out: GateItem[] = [];
  for (const pk of p.packages || []) {
    if (!pk.plan0) continue;
    const cur = calDone(pk.calendar) ? calSchedules(pk.calendar) : [];
    const stages = (pk.schedule || []).filter((r) => isStageRow(r) && !!r.id);
    const marked = stages.filter((r) => r.freeze);
    for (const r of marked.length ? marked : stages) {
      const done = r.status === 'done' ? (r.doneAt ? dayOf(r.doneAt) : '') : '';
      if (r.status === 'done' && !done) continue;
      const orig = pk.plan0.stages.find((s) => s.id === r.id)?.e || '';
      const base = orig || cur.find((s) => s.id === r.id)?.end || r.e || '';
      if (!base) continue;
      const ref = done || today;
      /* 原计划里有这个阶段:加上客户 / 资料原因的延期天数;原计划里没有(后来加的阶段)= 现在排的结束日 */
      const excused = orig ? pkgDelays(p, pk).filter((d) => !d.void && d.reason !== 'internal' && (d.date || '') <= ref).reduce((a, d) => a + (d.days || 0), 0) : 0;
      const due = excused ? addDays(base as LocalDate, excused) : base;
      if (!done && today <= due) continue;
      out.push({ pid: p.id, project: p.name, svc: pk.svc, stage: r.task || r.phase, stageEn: r.taskEn || r.task || r.phase, due, done, excused, hit: !!done && done <= due, day: done || due });
    }
  }
  return out;
}

/* ---------- 流程执行 ---------- */
export type ProcKind = 'meeting' | 'E1' | 'B' | 'DC' | 'E4' | 'E5';
export const PROC_KINDS: { key: ProcKind; zh: string; en: string; ruleZh: string; ruleEn: string }[] = [
  { key: 'meeting', zh: '交接会议', en: 'Handover meetings', ruleZh: '卡的阶段开始前记录了会议（没有破例开工）；M1 还要在交接后规定的工作日内', ruleEn: 'Recorded before the gated stage started (no override); M1 also within the set working days after handover' },
  { key: 'E1', zh: 'E1 启动邮件', en: 'E1 kick-off email', ruleZh: 'M1 开完后规定的工作日内勾了「E1 已发」', ruleEn: '“E1 sent” ticked within the set working days after M1' },
  { key: 'B', zh: 'B 本轮修改确认', en: 'B round confirmation', ruleZh: '这一轮在意见截止那天（或之前）发了客户确认', ruleEn: 'The round was sent for confirmation on (or before) the cut-off day' },
  { key: 'DC', zh: 'DC 设计变更', en: 'DC design change', ruleZh: '收到新版资料当天选了处理方式', ruleEn: 'Handling chosen on the day the new revision was received' },
  { key: 'E4', zh: 'E4 大图前提醒', en: 'E4 pre-final notice', ruleZh: '渲染 / 正式生产那个阶段开始之前（或当天）勾了「E4 已发」', ruleEn: '“E4 sent” ticked before (or on the day) the render / production stage started' },
  { key: 'E5', zh: 'E5 第 3 轮提醒', en: 'E5 3rd-round notice', ruleZh: '第 3 轮开始后规定的工作日内勾了「E5 已发」', ruleEn: '“E5 sent” ticked within the set working days after round 3 started' },
];
export interface ProcItem { kind: ProcKind; pid: string; project: string; zh: string; en: string; day: string; due: string; hit: boolean }
export interface ProcCtx { meetingRules: MeetingRules; since064: number; since070: string; rev: RevRules; q: Pick<QualityRules, 'e1Days' | 'e5Days'>; today: string }
/* 一个项目该做的每一项:做了(按时 / 不按时)或者已经过期没做的。还没到期的不列。
   E1 / E4 / E5 的「已发」勾选是 REQ-070 加的,只算上线日之后发生的(M1 的日期 / 阶段开始 / 第 3 轮的日期在上线日之后)。 */
export function processItems(p: Project, c: ProcCtx): ProcItem[] {
  const out: ProcItem[] = [];
  const base = { pid: p.id, project: p.name };
  const tickItem = (kind: ProcKind, zh: string, en: string, trigger: string, due: string, tick?: MailTick) => {
    if (!c.since070 || trigger < c.since070) return;
    if (tick) { const d = dayOf(tick.at); out.push({ ...base, kind, zh, en, day: d, due, hit: d <= due }); }
    else if (c.today > due) out.push({ ...base, kind, zh, en, day: due, due, hit: false });
  };
  /* 交接会议 + E1 */
  for (const s of planSessions(p, c.meetingRules)) {
    if (s.lib || !s.gates.length || !s.pkgs.some(({ pk }) => gateEnforced(p, pk, c.since064))) continue;
    const ovs = s.pkgs.flatMap(({ pk }) => (pk.gateOverrides || []).filter((o) => s.gates.includes(o.gate)));
    const ov = ovs.sort((a, b) => a.at - b.at)[0];
    const name = { zh: `${s.kind === 'M12' ? 'M1 + M2' : s.kind} ${s.zh}`, en: `${s.kind === 'M12' ? 'M1 + M2' : s.kind} ${s.en}` };
    const done = s.done ? s.stored?.done : undefined;
    if (done) {
      const m1Due = s.covers.includes('M1') ? plusWorkingDays(handoverDay(p), c.meetingRules.m1Days) : '';
      out.push({ ...base, kind: 'meeting', ...name, day: done.date, due: m1Due, hit: !ov && (!m1Due || done.date <= m1Due) });
      /* REQ-078:整个项目一张的卡合了几条时,任何一条勾过「E1 已发」就算 */
      if (s.covers.includes('M1')) tickItem('E1', 'E1 启动邮件', 'E1 kick-off email', done.date, plusWorkingDays(done.date, c.q.e1Days), s.e1 ?? (s.stored as { e1?: MailTick } | null)?.e1);
    } else if (ov) {
      out.push({ ...base, kind: 'meeting', ...name, day: dayOf(ov.at), due: '', hit: false });
    }
  }
  for (const pk of p.packages || []) {
    /* E4:卡 M3 的那个阶段(渲染 / 后期、正式生产…)开始之前发 */
    const gi = gateRowIdx(pk, 'm3', c.meetingRules);
    const row = gi >= 0 ? pk.schedule[gi] : null;
    if (row?.startAt) { const d = dayOf(row.startAt); tickItem('E4', `E4 大图前提醒 · ${row.task || row.phase}`, `E4 pre-final notice · ${row.taskEn || row.task || row.phase}`, d, d, pk.e4); }
    const rm = roundMap(pk);
    for (const r of roundsOf(pk)) {
      const no = rm.get(r.id);
      const label = no ? { zh: `第 ${no} 轮`, en: `Round ${no}` } : { zh: '内部一轮', en: 'Internal round' };
      /* B:意见截止那天(或之前)汇总发客户确认 */
      if (r.dueDate) {
        if (r.sentAt) out.push({ ...base, kind: 'B', zh: `B · ${label.zh}`, en: `B · ${label.en}`, day: dayOf(r.sentAt), due: r.dueDate, hit: dayOf(r.sentAt) <= r.dueDate });
        else if (c.today > r.dueDate) out.push({ ...base, kind: 'B', zh: `B · ${label.zh}`, en: `B · ${label.en}`, day: r.dueDate, due: r.dueDate, hit: false });
      }
      if (no === c.rev.e5Round && r.date) tickItem('E5', `E5 · ${label.zh}`, `E5 · ${label.en}`, r.date, plusWorkingDays(r.date, c.q.e5Days), r.e5);
    }
  }
  /* DC:收到新版资料当天选处理方式 */
  for (const m of changesOf(p)) {
    const got = dayOf(m.at);
    const name = { zh: `DC · ${m.zh} v${m.ver}`, en: `DC · ${m.en || m.zh} v${m.ver}` };
    if (m.done) out.push({ ...base, kind: 'DC', ...name, day: dayOf(m.done.at), due: got, hit: dayOf(m.done.at) <= got });
    else if (c.today > got) out.push({ ...base, kind: 'DC', ...name, day: got, due: got, hit: false });
  }
  return out;
}

/* ---------- 修改轮数按原因 ---------- */
export interface CauseCount { client: number; pm: number; prod: number; projects: number }
/* 日期在本期的新格式修改记录:客户(客户意见 / 客户设计变更)、PM 交代有误、制作失误 各几轮(一轮选了几种原因就各算一次);
   projects = 本期有这种记录的项目数 */
export function causeCount(projects: Project[], period: Period): CauseCount {
  const out: CauseCount = { client: 0, pm: 0, prod: 0, projects: 0 };
  for (const p of projects) {
    let any = false;
    for (const pk of p.packages || []) for (const r of roundsOf(pk)) {
      if (!r.date || r.date < period.from || r.date > period.to) continue;
      any = true;
      const c = r.causes || [];
      if (c.includes('client') || c.includes('design')) out.client++;
      if (c.includes('pm')) out.pm++;
      if (c.includes('prod')) out.prod++;
    }
    if (any) out.projects++;
  }
  return out;
}

/* ---------- 深圳组长评分 ---------- */
export interface SzCard { project: string; grp: string; s: number[]; at: number }
/* 一个项目:各组的 3 题全部平均(= 先每组平均、各组题数一样,所以等于组平均的平均)。返回 1 – 5,没有 = null */
export function projectSz(cards: SzCard[]): number | null {
  const groups = cards.map((c) => c.s.filter((x) => x >= 1 && x <= 5)).filter((s) => s.length);
  if (!groups.length) return null;
  const avgs = groups.map((s) => s.reduce((a, b) => a + b, 0) / s.length);
  return avgs.reduce((a, b) => a + b, 0) / avgs.length;
}

/* ---------- 一个人的质量分 ---------- */
export interface QPart { key: QKey; score: number | null; weight: number; used: number; pts: number | null }
export interface QRow {
  name: string; role: string; novice: boolean; has: boolean;
  projects: { id: string; name: string }[];   // 这个人负责的(算进来的)项目
  gate: { hit: number; all: number; pct: number | null; items: GateItem[] };
  rounds: CauseCount & { avg: number | null };
  recover: { fee: FeeCount; pct: number | null };
  process: { hit: number; all: number; pct: number | null; by: Record<ProcKind, { hit: number; all: number }>; items: ProcItem[] };
  sz: { avg: number | null; projects: number; cards: number };
  scores: Record<QKey, number | null>;
  parts: QPart[];
  total: number | null;
}
export interface QInput extends Omit<ProcCtx, 'q'> {
  projects: Project[];
  users: { name: string; role: string }[];
  period: Period;
  q: QualityRules;
  cards: SzCard[];
  novice?: Set<string>;
}
const inP = (day: string, p: Period) => !!day && day >= p.from && day <= p.to;
/* 5 个指标的分 → 质量分。没有数据的不计,权重按比例分给其余几项;used = 实际用的权重(%) */
export function weigh(scores: Record<QKey, number | null>, weights: Record<QKey, number>): { parts: QPart[]; total: number | null } {
  const wsum = Q_KEYS.reduce((a, k) => a + (scores[k] !== null && weights[k] > 0 ? weights[k] : 0), 0);
  const parts: QPart[] = Q_KEYS.map((k) => {
    const on = scores[k] !== null && weights[k] > 0 && wsum > 0;
    const used = on ? Math.round((weights[k] / wsum) * 1000) / 10 : 0;
    return { key: k, score: scores[k], weight: weights[k], used, pts: on ? Math.round(scores[k]! * (weights[k] / wsum) * 10) / 10 : null };
  });
  return { parts, total: wsum ? Math.round(Q_KEYS.reduce((a, k) => a + (scores[k] !== null && weights[k] > 0 ? scores[k]! * weights[k] : 0), 0) / wsum) : null };
}
export function computeQuality(inp: QInput): QRow[] {
  const { period, q } = inp;
  const pool = inp.projects.filter(counted);
  const ctx: ProcCtx = { meetingRules: inp.meetingRules, since064: inp.since064, since070: inp.since070, rev: inp.rev, q, today: inp.today };
  /* 每个项目只算一遍 */
  const perProject = new Map<string, { gates: GateItem[]; procs: ProcItem[] }>();
  /* 上线日之前就该完成的确认节点不算(那时候还没有延期记录,分不出是不是客户 / 资料的原因) */
  for (const p of pool) perProject.set(p.id, { gates: gateItems(p, inp.today).filter((g) => inP(g.day, period) && (!inp.since070 || g.due >= inp.since070)), procs: processItems(p, ctx).filter((x) => inP(x.day, period)) });
  const cardsBy = new Map<string, SzCard[]>();
  /* REQ-077:全部是第三方做的项目不需要深圳组长评分 —— 已经填了的不删,只是不计入(这一项没数据就不计,权重分给其余几项) */
  const noSz = new Set(inp.projects.filter(allThird).map((p) => p.id));
  for (const c of inp.cards) if (inP(dayOf(c.at), period) && !noSz.has(c.project)) cardsBy.set(c.project, [...(cardsBy.get(c.project) || []), c]);

  return inp.users.map((u) => {
    const mine = pool.filter((p) => owns(p, u.name));
    const gates = mine.flatMap((p) => perProject.get(p.id)!.gates);
    const procs = mine.flatMap((p) => perProject.get(p.id)!.procs);
    const cc = causeCount(mine, period);
    const avg = cc.projects ? Math.round((cc.pm / cc.projects) * 100) / 100 : null;
    const fee = emptyFee();
    mine.forEach((p) => countCharged(p.packages || [], period.from, period.to, fee));
    const by = Object.fromEntries(PROC_KINDS.map((k) => [k.key, { hit: 0, all: 0 }])) as Record<ProcKind, { hit: number; all: number }>;
    for (const x of procs) { by[x.kind].all++; if (x.hit) by[x.kind].hit++; }
    const szList = mine.map((p) => projectSz(cardsBy.get(p.id) || [])).filter((x): x is number => x !== null);
    const szAvg = szList.length ? Math.round((szList.reduce((a, b) => a + b, 0) / szList.length) * 100) / 100 : null;
    const gHit = gates.filter((g) => g.hit).length, pHit = procs.filter((x) => x.hit).length;
    const scores: Record<QKey, number | null> = {
      gate: pct(gHit, gates.length),
      pmRounds: pmRoundsScore(avg, q),
      recover: recoverPct(fee),
      process: pct(pHit, procs.length),
      sz: szAvg === null ? null : Math.round((szAvg / 5) * 100),
    };
    const novice = !!inp.novice?.has(u.name);
    const w = weigh(scores, q.weights);
    return {
      name: u.name, role: u.role, novice,
      projects: mine.map((p) => ({ id: p.id, name: p.name })),
      has: gates.length + procs.length + cc.client + cc.pm + cc.prod + fee.total + szList.length > 0,
      gate: { hit: gHit, all: gates.length, pct: scores.gate, items: gates },
      rounds: { ...cc, avg },
      recover: { fee, pct: scores.recover },
      process: { hit: pHit, all: procs.length, pct: scores.process, by, items: procs },
      sz: { avg: szAvg, projects: szList.length, cards: mine.reduce((a, p) => a + (cardsBy.get(p.id) || []).length, 0) },
      scores, parts: w.parts,
      total: novice ? null : w.total,
    };
  });
}

/* ---------- 晋级三条件 ---------- */
export interface PromoCheck { points: boolean | null; quality: boolean | null; matrix: boolean | null; all: boolean; next: string | null; need: number | null; got: { label: string; points: number }[] }
/* ① 积分连续 quarters 个(已结束的)季度达到上一级区间的下限;② 质量分 ≥ line;③ 能力矩阵达标(新人培训 → 晋级条件里的能力矩阵那几条)。
   没设级别 / 已经是最高一级 / 上一级不设区间:① = null(看不了),不提示。三项都满足只提示 PD / BD,不自动晋级。 */
/* REQ-085:「上一级」= 这个职位在职位清单里的「下一级」(o.next;不传 = 出厂的顺序 Coordinator → PM → Senior PM → PM Director) */
export function promoCheck(o: { level: string; bands: LevelBands; quarterPts: { label: string; points: number }[]; quality: number | null; q: Pick<QualityRules, 'line' | 'quarters'>; matrix: boolean | null; next?: Record<string, string> }): PromoCheck {
  const next = (o.level && (o.next || DEFAULT_NEXT)[o.level]) || null;
  const band = next ? o.bands[next] || null : null;
  const got = o.quarterPts.slice(0, o.q.quarters);
  const points = band ? got.length >= o.q.quarters && got.every((x) => x.points >= band.lo) : null;
  const quality = o.quality === null ? null : o.quality >= o.q.line;
  return { points, quality, matrix: o.matrix, all: points === true && quality === true && o.matrix === true, next, need: band ? band.lo : null, got };
}

/* ---------- 季度评估:系统给的建议(结果由 PD / BD 手动选) ---------- */
export type ReviewResult = 'ok' | 'watch' | 'improve' | 'promote';
export const REVIEW_RESULTS: { key: ReviewResult; zh: string; en: string; fg: string; bg: string; ruleZh: string; ruleEn: string }[] = [
  { key: 'ok', zh: '正常', en: 'On track', fg: '#2f7a5b', bg: '#e6f2ec', ruleZh: '质量分 ≥ 晋级线，积分在区间内', ruleEn: 'Quality score at or above the line, points within range' },
  { key: 'watch', zh: '关注', en: 'Watch', fg: '#b85c1e', bg: '#fdf1e6', ruleZh: '质量分在关注线和晋级线之间，或积分低于区间：定 1 个改进项，下季度复看', ruleEn: 'Quality between the watch line and the line, or points below range: set one improvement item and review next quarter' },
  { key: 'improve', zh: '需改进', en: 'Needs improvement', fg: '#b91c1c', bg: '#fde4e4', ruleZh: '连续 2 个季度质量分低于关注线', ruleEn: 'Quality below the watch line for 2 quarters in a row' },
  { key: 'promote', zh: '提名晋级', en: 'Nominate for promotion', fg: '#2c5aa0', bg: '#e8eff9', ruleZh: '晋级三条件都满足', ruleEn: 'All three promotion conditions met' },
];
export const isReviewResult = (x: unknown): x is ReviewResult => REVIEW_RESULTS.some((r) => r.key === x);
export function suggestReview(o: { quality: number | null; prevQuality: number | null; band: BandState; promoAll: boolean; q: Pick<QualityRules, 'line' | 'watch'> }): ReviewResult | null {
  if (o.quality === null) return null;
  if (o.promoAll) return 'promote';
  if (o.quality < o.q.watch && o.prevQuality !== null && o.prevQuality < o.q.watch) return 'improve';
  if (o.quality < o.q.line || o.band === 'below') return 'watch';
  return 'ok';
}

/* ---------- 制作一次通过率 ---------- */
export interface FirstPass { outs: number; clean: number; pct: number | null }
/* 出图那天在这段时间里的新格式修改记录:内部查出错误数为 0 的次数 ÷ 出图总次数 */
export function firstPass(projects: Project[], from: string, to: string): FirstPass {
  let outs = 0, clean = 0;
  for (const p of projects.filter(counted)) for (const pk of p.packages || []) for (const r of roundsOf(pk)) {
    if (isThird(pk)) continue;   // REQ-077:第三方做的业务不算进深圳的制作一次通过率
    if (r.status !== 'delivered' || !r.outAt) continue;
    const d = dayOf(r.outAt);
    if (d < from || d > to) continue;
    outs++;
    if (!r.errors) clean++;
  }
  return { outs, clean, pct: pct(clean, outs) };
}
const pad = (n: number) => String(n).padStart(2, '0');
export const monthEnd = (m: string) => `${m}-${pad(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate())}`;
/* 最近 n 个月(含本月),新的在前 */
export function firstPassMonths(projects: Project[], today: string, n = 6): (FirstPass & { month: string })[] {
  const out: (FirstPass & { month: string })[] = [];
  let y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  for (let i = 0; i < n; i++) {
    const month = `${y}-${pad(m)}`;
    out.push({ month, ...firstPass(projects, `${month}-01`, monthEnd(month)) });
    m--; if (m === 0) { m = 12; y--; }
  }
  return out;
}

/* ---------- 项目结束评分卡 ---------- */
export type CardKind = 'pm' | 'jm' | 'sz';
export const CARD_DEFS: Record<CardKind, { zh: string; en: string; whoZh: string; whoEn: string; goesZh: string; goesEn: string; q: { zh: string; en: string }[]; text?: { zh: string; en: string } }> = {
  pm: { zh: 'PM 自评', en: 'PM self-review', whoZh: '负责 PM', whoEn: 'Lead PM', goesZh: '月度一对一的材料，不计分', goesEn: 'Material for the monthly one-to-one; not scored',
    q: [{ zh: '资料是否开工前收齐', en: 'Materials complete before work started' }, { zh: '各方意见是否收齐再转出', en: 'Comments consolidated before passing on' }],
    text: { zh: '这个项目最大的问题是什么', en: 'The biggest problem on this project' } },
  jm: { zh: 'JM 评分', en: 'JM review', whoZh: 'JM（PD / BD）', whoEn: 'JM (PD / BD)', goesZh: '季度评估会', goesEn: 'Quarterly review',
    q: [{ zh: '客户沟通', en: 'Client communication' }, { zh: '时间控制', en: 'Time control' }, { zh: '按流程执行', en: 'Following the process' }] },
  sz: { zh: '深圳组长评分', en: 'Shenzhen team-lead scores', whoZh: '深圳各组组长（FW 收齐后按组填）', whoEn: 'Shenzhen team leads (entered by FW, by group)', goesZh: '质量分「深圳组长评分」', goesEn: 'Quality score · Shenzhen team-lead score',
    q: [{ zh: '交代是否清楚', en: 'Briefing was clear' }, { zh: '各方意见是否汇总后再给', en: 'Comments were consolidated before being passed on' }, { zh: '时间安排是否合理', en: 'Schedule was reasonable' }] },
};
export const SALES_FB_Q: { zh: string; en: string }[] = [
  { zh: '配合是否顺畅', en: 'How well the collaboration worked' },
  { zh: '客户有没有投诉或表扬', en: 'Client complaints or praise' },
  { zh: '报价 / 收费信息是否及时给到', en: 'Quotation / charge information given in time' },
];
export const isScore = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= 5;
