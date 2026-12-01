/* ===== REQ-066 · 原计划、延期记录、资料版本和「收到新版本」=====
   纯函数,前后端、单元测试都用。存在哪儿:
   · 原计划:服务包上 pk.plan0 —— 这份业务第一个阶段标为「开始」时锁定(老项目 = 上线后第一次动它时的排期),之后不变;
   · 延期记录:项目上 p.delays —— 天数 = **交付日期**推后了几天(阶段之间重合不算);
   · 新版资料:项目上 p.matChanges —— 已确认的资料又收到一版,没选处理方式 = 待处理。
   资料的版本不另存:就是 REQ-042 的收料记录,按收到日期从早到晚数 v1、v2 … */
import {
  dayDiff, effectiveSchedules, extendStage, isComplete, overlapsOf, type OverlapError,
} from '@/features/schedule-planner/domain/overlap';
import type { LocalDate } from '@/features/schedule-planner/domain/schedule';
import { cellSvc, type ClFields } from './clCells';
import { localDay } from './localDate';
import type { MailKey } from './mailTpl';
import { sortReceipts } from './receipts';
import { isStageRow } from './scheduleSync';
import { findClItem } from './sharedChecklist';
import type {
  CalendarSchedule, ChecklistItem, ChecklistStatus, DelayReason, DelayRec, MatChange, MatHow, PlanBase, Project, ServicePackage,
} from './types';

type Lang = 'zh' | 'en';
const L = (lang: Lang, zh: string, en: string) => (lang === 'zh' ? zh : en);
export const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
/* 11-17 / 17 Nov(界面和邮件里的短日期) */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDay = (d: string, lang: Lang) => (ISO_DAY.test(d) ? (lang === 'zh' ? `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日` : `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`) : d);
export const mailDay = (d: string) => (ISO_DAY.test(d) ? `${d.slice(8, 10)}-${MON[Number(d.slice(5, 7)) - 1]}` : d);

/* ---------- 排期:排完了没有、交付日期、每个阶段的起止 ---------- */

export const calDone = (cal?: CalendarSchedule | null): cal is CalendarSchedule => !!cal && isComplete(cal.boundaries, cal.stages);
/* 交付日期 = 最后一个阶段的结束日(也是所有阶段里最晚的) */
export const calDelivery = (cal?: CalendarSchedule | null): string => (calDone(cal) ? cal.boundaries[cal.boundaries.length - 1] : '');
export const calSchedules = (cal: CalendarSchedule) => effectiveSchedules(cal.boundaries as LocalDate[], cal.stages, cal.starts);
export function stagePlan(cal: CalendarSchedule): PlanBase['stages'] {
  return calSchedules(cal).filter((s) => s.start && s.end).map((s) => ({ id: s.id, name: s.name, ...(s.nameEn ? { nameEn: s.nameEn } : {}), s: s.start!, e: s.end! }));
}
export const calOverlaps = (cal?: CalendarSchedule | null) => (calDone(cal) ? overlapsOf(calSchedules(cal)) : []);

/* ---------- 原计划 ---------- */

/* 这份业务开始了没有:有一个阶段是「进行中 / 已完成」 */
export const pkgStarted = (pk: ServicePackage) => (pk.schedule || []).some((r) => isStageRow(r) && (r.status === 'wip' || r.status === 'done'));
/* 已完成的阶段(日历上的第几个)—— 顺延时不动它们 */
export function doneStages(pk: ServicePackage): Set<number> {
  const out = new Set<number>();
  const rows = new Map((pk.schedule || []).filter((r) => r.id && isStageRow(r)).map((r) => [r.id!, r] as const));
  (pk.calendar?.stages || []).forEach((s, i) => { if (rows.get(s.id)?.status === 'done') out.add(i); });
  return out;
}
/* 开始了、排完了、还没锁过 → 把现在的排期记成原计划。返回有没有锁 */
export function lockBaseline(pk: ServicePackage, by: string, at: number, kind: PlanBase['kind']): boolean {
  if (pk.plan0 || !calDone(pk.calendar) || !pkgStarted(pk)) return false;
  pk.plan0 = { at, by, kind, stages: stagePlan(pk.calendar), delivery: calDelivery(pk.calendar) };
  return true;
}
export function lockBaselines(p: Project, by: string, at: number, kind: PlanBase['kind']): number {
  let n = 0;
  for (const pk of p.packages || []) if (lockBaseline(pk, by, at, kind)) n += 1;
  return n;
}
/* 画图用的原计划:锁了的那一份;已经开始、还没锁(上线前就在做的项目,上线后还没人动过)= 现在的排期(下次改动之前会先记成原计划);
   还没开始 = 没有 */
export function baselineOf(pk: ServicePackage): PlanBase | null {
  if (pk.plan0) return pk.plan0;
  if (!calDone(pk.calendar) || !pkgStarted(pk)) return null;
  return { at: 0, by: '', kind: 'golive', stages: stagePlan(pk.calendar), delivery: calDelivery(pk.calendar) };
}
/* 累计顺延几天(现在的交付日期比原计划晚几天;提前是负数;还没锁原计划 = 0) */
export const slipDays = (pk: ServicePackage): number =>
  (pk.plan0?.delivery && calDone(pk.calendar) ? dayDiff(pk.plan0.delivery as LocalDate, calDelivery(pk.calendar) as LocalDate) : 0);
/* 这次保存要不要选延期原因:原计划已经锁了(或者这份业务已经开始 —— 保存时马上会锁),而且交付日期比保存前晚。返回推后几天 */
export const needsDelayReason = (pk: ServicePackage, nextDelivery: string): number => {
  const cur = calDelivery(pk.calendar);
  if (!(pk.plan0 || pkgStarted(pk)) || !cur || !ISO_DAY.test(nextDelivery)) return 0;
  return Math.max(0, dayDiff(cur as LocalDate, nextDelivery as LocalDate));
};

/* ---------- 延期记录 ---------- */

export const DELAY_REASONS: { key: DelayReason; zh: string; en: string; kpi: boolean }[] = [
  { key: 'client', zh: '客户设计变更', en: 'Client design change', kpi: false },
  { key: 'material', zh: '资料逾期', en: 'Late material', kpi: false },
  { key: 'internal', zh: '内部', en: 'Internal', kpi: true },
];
export const isDelayReason = (x: unknown): x is DelayReason => DELAY_REASONS.some((r) => r.key === x);
export const reasonName = (k: DelayReason, lang: Lang) => { const r = DELAY_REASONS.find((x) => x.key === k)!; return L(lang, r.zh, r.en); };
export const delaysOf = (p: Pick<Project, 'delays'>): DelayRec[] => (Array.isArray(p.delays) ? p.delays : []);
export const liveDelays = (p: Pick<Project, 'delays'>) => delaysOf(p).filter((d) => !d.void);
let seq = 0;
export const newDelayId = (prefix = 'dl') => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
/* 这份业务排期页上显示的:记在它上面的,加上记在整个项目上、这个业务用得到的(资料逾期)。新的在上 */
export function pkgDelays(p: Pick<Project, 'delays'>, pk: ServicePackage): DelayRec[] {
  return delaysOf(p).map((d, i) => ({ d, i }))
    .filter(({ d }) => (d.pkg ? d.pkg === pk.id : !d.svcs?.length || d.svcs.includes(pk.svc)))
    .sort((a, b) => b.d.at - a.d.at || b.i - a.i).map((x) => x.d);
}
/* 「处理」那一列的一句话 */
export function howText(d: DelayRec, lang: Lang): string {
  const st = L(lang, d.stage || '', d.stageEn || d.stage || '');
  const n = d.extend ?? 0;
  switch (d.how) {
    case 'adjust.cascade': return L(lang, `「${st}」延长 ${n} 天，后面的阶段一起顺延`, `“${st}” extended by ${n} d; later stages shifted with it`);
    case 'adjust.only': return L(lang, `「${st}」延长 ${n} 天，后面不动（和下一阶段多重合）`, `“${st}” extended by ${n} d; later stages unchanged (more overlap)`);
    case 'keep': return L(lang, '保持原日期 · 请客户今天确认优先做哪些', 'Date kept · client to confirm priorities today');
    case 'charge': return L(lang, '另开变更单收费（转 Sales）', 'Chargeable variation (to Sales)');
    case 'late': return L(lang, `比约定日期晚 ${d.lateDays ?? 0} 天收到`, `Received ${d.lateDays ?? 0} d after the agreed date`);
    default: return d.from && d.to
      ? L(lang, `手动改日期：交付 ${shortDay(d.from, 'zh')} → ${shortDay(d.to, 'zh')}`, `Dates edited: delivery ${shortDay(d.from, 'en')} → ${shortDay(d.to, 'en')}`)
      : L(lang, '手动改日期', 'Dates edited');
  }
}
export const mailText = (d: DelayRec, lang: Lang) => (d.mail ? L(lang, 'DC 已发', 'DC sent') : '—');
export interface DelaySum { client: number; material: number; internal: number; total: number; n: number }
export function sumDelays(recs: DelayRec[]): DelaySum {
  const out: DelaySum = { client: 0, material: 0, internal: 0, total: 0, n: 0 };
  for (const d of recs) { if (d.void) continue; out[d.reason] += d.days || 0; out.total += d.days || 0; out.n += 1; }
  return out;
}
/* 总览「延期天数(按原因)」:这个月记的延期记录 */
export function monthDelays(projects: Pick<Project, 'delays'>[], month: string): DelaySum {
  return sumDelays(projects.flatMap((p) => delaysOf(p).filter((d) => (d.date || '').slice(0, 7) === month)));
}

/* 资料逾期:原来是「未收到」而且填了约定日期,这次变成收到了,收到那天比约定日期晚 → 自动记一条。
   天数记 0(交付日期没动);真因为它改了交付日期,PM 改日期时原因选「资料逾期」,天数记在那一条上。
   收到那天 = 这次填的收到日期;没改日期就是今天。同一项资料只自动记一次。 */
export function noteLate(
  p: Project, it: ChecklistItem, cell: string | undefined,
  before: { status: ChecklistStatus; date: string }, after: { status: ChecklistStatus; date: string }, by: string, at: number,
): DelayRec | null {
  if (before.status !== 'pending' || !ISO_DAY.test(before.date || '')) return null;
  if (after.status === 'pending' || after.status === 'na') return null;
  const today = localDay(new Date(at));
  const got = after.date && after.date !== before.date && ISO_DAY.test(after.date) ? after.date : today;
  const late = dayDiff(before.date as LocalDate, got as LocalDate);
  if (late <= 0) return null;
  if (delaysOf(p).some((d) => d.how === 'late' && !d.void && d.item === it.id && (d.cell || '') === (cell || ''))) return null;
  const pkgOfCell = cell ? (p.packages || []).find((x) => x.id === cell) : undefined;
  const svcs = cell ? [cellSvc(p, cell)] : [...(it.svcs || [])];
  const rec: DelayRec = {
    id: newDelayId(), at, by, date: today, reason: 'material', days: 0,
    ...(pkgOfCell?.id ? { pkg: pkgOfCell.id } : {}), ...(svcs.length ? { svcs } : {}),
    what: it.zh, whatEn: it.en || it.zh, how: 'late', lateDays: late, from: before.date, to: got, mail: '',
    item: it.id || '', ...(cell ? { cell } : {}),
  };
  p.delays = [...delaysOf(p), rec];
  return rec;
}

/* ---------- 资料版本 ---------- */

type Holder = Pick<ClFields, 'status' | 'date' | 'receipts'>;
export interface MatVersion { n: number; date: string; rc: string; file: string; status: ChecklistStatus }
/* v1、v2 …:收料记录按收到日期从早到晚数 */
export function versionsOf(h: Holder): MatVersion[] {
  /* 「未收到 / 不适用」的记录不是一版(行上先填了约定日期时会有一条这样的占位) */
  return sortReceipts(h.receipts || []).reverse().filter((r) => r.status !== 'pending' && r.status !== 'na')
    .map((r, i) => ({ n: i + 1, date: r.date, rc: r.id, file: r.fileName, status: r.status }));
}
export const changesOf = (p: Pick<Project, 'matChanges'>): MatChange[] => (Array.isArray(p.matChanges) ? p.matChanges : []);
export const pendingChanges = (p: Pick<Project, 'matChanges'>) => changesOf(p).filter((c) => !c.done);
export const pendingFor = (p: Pick<Project, 'matChanges'>, item: string, cell?: string) =>
  pendingChanges(p).find((c) => c.item === item && (c.cell || '') === (cell || ''));

/* 收料记录加完之后调:原来是「已确认」,新加的这条排在最上面(= 最新一版)→ 记一条待处理的新版本。
   补录以前的记录(日期比现有的早)不算新版本。 */
export function noteNewVersion(
  p: Project, it: ChecklistItem, cell: string | undefined, h: Holder, was: ChecklistStatus, rcId: string, by: string, at: number,
): MatChange | null {
  if (was !== 'confirmed') return null;
  const vs = versionsOf(h);
  const last = vs[vs.length - 1];
  if (!last || last.rc !== rcId || vs.length < 2) return null;
  if (changesOf(p).some((c) => c.rc === rcId)) return null;
  const c: MatChange = { id: newDelayId('mc'), item: it.id || '', ...(cell ? { cell } : {}), rc: rcId, ver: last.n, zh: it.zh, en: it.en || it.zh, date: last.date || localDay(new Date(at)), at, by };
  p.matChanges = [...changesOf(p), c];
  return c;
}
/* 那条收料记录删掉了:还没处理的新版本跟着撤掉(处理过的留着,延期记录还指着它) */
export function dropChangeOfReceipt(p: Project, rcId: string): boolean {
  const before = changesOf(p).length;
  if (!before) return false;
  p.matChanges = changesOf(p).filter((c) => !(c.rc === rcId && !c.done));
  return p.matChanges.length !== before;
}

/* 处理方式 → 用哪一封 DC。调整日期而交付日期没变(阶段并行消化)用第 4 种写法 */
export const dcMailKey = (how: MatHow, delta: number): MailKey =>
  (how === 'keep' ? 'DC.keep' : how === 'charge' ? 'DC.charge' : delta > 0 ? 'DC.date' : 'DC.absorb');
export const MAT_HOWS: { key: MatHow; zh: string; en: string }[] = [
  { key: 'adjust', zh: '调整日期', en: 'Adjust the dates' },
  { key: 'keep', zh: '保持原日期 · 请客户今天确认优先做哪些', en: 'Keep the date · client confirms priorities today' },
  { key: 'charge', zh: '另开变更单收费（转 Sales）', en: 'Chargeable variation (to Sales)' },
];
export const isMatHow = (x: unknown): x is MatHow => MAT_HOWS.some((h) => h.key === x);

/* 「调整日期」试算:这个阶段多做 days 天之后的排期和交付日期。不改传进来的东西 */
export type PlanTry =
  | { ok: true; boundaries: string[]; starts: Record<string, string>; from: string; to: string; delta: number }
  | { ok: false; error: OverlapError | 'noCalendar' | 'noStage'; index?: number };
export function tryAdjust(pk: ServicePackage, stageId: string, days: number, cascade: boolean): PlanTry {
  const cal = pk.calendar;
  if (!calDone(cal)) return { ok: false, error: 'noCalendar' };
  const i = cal.stages.findIndex((s) => s.id === stageId);
  if (i < 0) return { ok: false, error: 'noStage' };
  const r = extendStage(cal.boundaries as LocalDate[], cal.stages, cal.starts, i, days, cascade, doneStages(pk));
  if ('error' in r) return { ok: false, error: r.error, index: r.index };
  const from = calDelivery(cal), to = r.boundaries[r.boundaries.length - 1];
  return { ok: true, boundaries: r.boundaries, starts: r.starts, from, to, delta: dayDiff(from as LocalDate, to) };
}
/* 试算 / 改日期不成的原因(给人看) */
export function planErrText(e: OverlapError | 'noCalendar' | 'noStage', lang: Lang): string {
  switch (e) {
    case 'noCalendar': return L(lang, '这份业务的排期还没排完，先在排期页排好再处理。', 'This service has no complete schedule yet — lay it out on the Schedule tab first.');
    case 'noStage': return L(lang, '找不到这个阶段，请刷新。', 'Stage not found — refresh.');
    case 'frozen': return L(lang, '这个阶段已经完成，不会被顺延。要改先把它的状态改回「进行中」。', 'That stage is already done and will not be moved. Set it back to “In progress” first.');
    case 'endOrder': return L(lang, '这样这个阶段会比后面的阶段还晚结束。只延长这一段最多延到下一阶段结束的前一天；要更久请选「后面的阶段一起顺延」。', 'That would end this stage after a later stage. Extending this stage alone can go up to the day before the next stage ends — choose “shift later stages too” for more.');
    case 'startAfterEnd': return L(lang, '开始日不能晚于结束日。', 'The start date cannot be after the end date.');
    case 'beforeFirst': return L(lang, '不能早于阶段 01 的开始日。', 'It cannot be earlier than the start of stage 01.');
    case 'endBeforeStart': return L(lang, '结束日不能早于开始日。', 'The end date cannot be before the start date.');
    case 'squeezeNext': case 'squeezePrev': return L(lang, '这样会把相邻阶段压到 0 天，不允许。', 'That would squeeze a neighbouring stage to zero days.');
    default: return L(lang, '先把排期排完整。', 'Finish laying out the schedule first.');
  }
}

/* ---------- 提醒和待办(REQ-071 的一部分) ---------- */

export interface MatAlert {
  type: 'new' | 'reply' | 'quote';
  p: Project;
  c: MatChange;
  pi: number;          // 哪份业务(-1 = 不确定)
  days: number;        // new:收到(记下)已经几天;reply:处理后几天;quote:标为收费后几小时
  overdue: boolean;    // new / reply:过了当天;quote:超过时限
}
const pkgIdxOf = (p: Project, c: MatChange): number => {
  if (c.done) return (p.packages || []).findIndex((pk) => pk.id === c.done!.pkg);
  if (c.cell) { const svc = cellSvc(p, c.cell); return (p.packages || []).findIndex((pk) => pk.id === c.cell || pk.svc === svc); }
  const it = findClItem(p, c.item)?.it;
  const i = (p.packages || []).findIndex((pk) => !it?.svcs?.length || it.svcs.includes(pk.svc));
  return i;
};
/* new:新版本还没选处理方式(清单项已经移除的不再提醒);
   reply:选了「保持原日期」,过了当天客户还没回复(PM 点「客户已回复」后消失);
   quote:选了「另开变更单收费」,Sales 还没出 revised quotation。 */
export function matAlerts(projects: Project[], now: number, quoteHours = 48): MatAlert[] {
  const today = localDay(new Date(now)) as LocalDate;
  const out: MatAlert[] = [];
  for (const p of projects) {
    if (p.archived) continue;
    for (const c of changesOf(p)) {
      const pi = pkgIdxOf(p, c);
      if (!c.done) {
        if (!findClItem(p, c.item)) continue;
        const days = Math.max(0, dayDiff(localDay(new Date(c.at)) as LocalDate, today));
        out.push({ type: 'new', p, c, pi, days, overdue: days > 0 });
      } else if (c.done.how === 'keep' && !c.reply) {
        const days = Math.max(0, dayDiff(localDay(new Date(c.done.at)) as LocalDate, today));
        if (days > 0) out.push({ type: 'reply', p, c, pi, days, overdue: true });
      } else if (c.done.how === 'charge' && !c.quote) {
        const hours = Math.floor((now - c.done.at) / 3600_000);
        out.push({ type: 'quote', p, c, pi, days: hours, overdue: hours >= quoteHours });
      }
    }
  }
  return out.sort((a, b) => a.c.at - b.c.at);
}
/* 我的待办(负责 PM):处理新版资料 + 客户还没回复优先项 */
export const matTodos = (alerts: MatAlert[], me: { name: string }) =>
  alerts.filter((a) => (a.type === 'new' || a.type === 'reply') && (a.p.owners || []).includes(me.name));
/* Sales 的待办:变更单待出 revised quotation(项目的 Sales 是他,或项目没记 Sales) */
export const matQuoteTodos = (alerts: MatAlert[], name: string, salesOf: (p: Project) => string | null) =>
  alerts.filter((a) => { if (a.type !== 'quote') return false; const s = salesOf(a.p); return !s || s === name; });

/* ---------- 确认节点邮件:以 X 月 X 日版为准 ---------- */

export interface BasisItem { zh: string; en: string; ver: number; date: string }
/* 这份业务用得到、已经确认的资料,各自最新一版是哪天的 */
export function basisItems(p: Project, pk: ServicePackage): BasisItem[] {
  const out: BasisItem[] = [];
  for (const g of p.checklist || []) for (const it of g.items) {
    if (it.svcs?.length && !it.svcs.includes(pk.svc)) continue;
    const units: Holder[] = it.cells
      ? Object.entries(it.cells).filter(([k]) => k === pk.id || (cellSvc(p, k) === pk.svc && !(p.packages || []).some((x) => x.id === k))).map(([, c]) => c)
      : [it];
    for (const h of units) {
      if (h.status !== 'confirmed') continue;
      const vs = versionsOf(h);
      const last = vs[vs.length - 1];
      const date = last?.date || h.date;
      if (!date) continue;
      out.push({ zh: it.zh, en: it.en || it.zh, ver: Math.max(1, vs.length), date });
    }
  }
  return out;
}
export const basisVars = (items: BasisItem[]) => ({
  materials: items.map((x) => `· ${x.en} — rev. ${x.ver} (${mailDay(x.date)})`).join('\n'),
  materialsZh: items.map((x) => `· ${x.zh} —— 以 ${shortDay(x.date, 'zh')}版为准（第 ${x.ver} 版）`).join('\n'),
});
