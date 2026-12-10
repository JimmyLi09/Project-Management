/* ===== REQ-075:「未解决风险」改名「逾期未更新的阶段」、按 PM / 项目分组;每月一句延期原因 =====
   只改计算和显示,不改流程、不加对账 / 过期提醒(JM 1203)。
   · 逾期 = 计划结束日已过、还没标「完成」的阶段(overdueItems,忽略过的不算);
     受阻 = 标了「受阻」的阶段(忽略过的不算,和项目页、projectHealth 一样)。
     一个阶段既受阻又过了计划日 → 只算一次,算「受阻」(原来总览这种会同时算进两个数,同一个阶段数了两遍)。
   · 每月一句:REQ-066 的延期记录(作废的不算),按记录日期归月,天数按记录里的天数。 */
import type { DelayRec, DelayReason, Project, ScheduleRow } from './types';
import { overdueItems, pkgStart, planDates, riskKey, todayMid } from './project';
import { DELAY_REASONS, liveDelays } from './delays';
import { KB_BIZ, bizOfSvc, type KbBiz } from './bizMap';
import { foldGone } from './gone088';

export interface StageIssue { p: Project; pi: number; idx: number; row: ScheduleRow; kind: 'over' | 'block'; days: number | null; svc: string }

export function stageIssues(p: Project, opts?: { now?: number }): StageIssue[] {
  const dm = new Set(p.dismissedRisks || []);
  const out: StageIssue[] = [];
  const blocked = new Set<string>();
  p.packages.forEach((pk, pi) => pk.schedule.forEach((r, i) => {
    if (r.status === 'block' && !dm.has(riskKey('bl', pi, i))) { blocked.add(`${pi}:${i}`); out.push({ p, pi, idx: i, row: r, kind: 'block', days: null, svc: pk.svc }); }
  }));
  overdueItems(p, typeof opts === 'object' && opts ? opts : undefined).forEach((o) => { if (!blocked.has(`${o.pi}:${o.idx}`)) out.push({ p, pi: o.pi, idx: o.idx, row: o.row, kind: 'over', days: o.days, svc: p.packages[o.pi]?.svc || '' }); });
  return out;
}

/* 总览顶上那张卡:大数字 = 逾期 + 受阻;下面一行拆开写,再加本周到期(参考数,不加进大数字 —— JM 1203) */
export function stageCounts(projects: Project[]) {
  const t0 = todayMid(), week = new Date(t0); week.setDate(week.getDate() + 7);
  let over = 0, block = 0, dueWeek = 0, withOver = 0;
  projects.forEach((p) => {
    const is = stageIssues(p);
    over += is.filter((x) => x.kind === 'over').length;
    block += is.filter((x) => x.kind === 'block').length;
    if (overdueItems(p).length) withOver++;
    p.packages.forEach((pk) => {
      const pd = planDates(pk, pkgStart(p, pk));
      pk.schedule.forEach((r, i) => { const d = pd[i]; if (r.status !== 'done' && d && d.end >= t0 && d.end <= week) dueWeek++; });
    });
  });
  return { over, block, total: over + block, dueWeek, withOver };
}

/* 面板的分组:按 PM(负责 PM = owners[0])或按项目;按逾期阶段数从多到少 */
export interface IssueGroup { key: string; label: string; over: number; block: number; maxDays: number | null; projects: number; pm: string; items: StageIssue[] }
export const leadPm = (p: Project) => (p.owners || [])[0] || '';
/* REQ-088:按 PM 分组时,负责 PM 是已删除账号的并成一组(key = GONE),各列的合计不变;按项目分组不受影响 */
export function groupIssues(issues: StageIssue[], by: 'pm' | 'proj', gone?: ReadonlySet<string>): IssueGroup[] {
  const m = new Map<string, StageIssue[]>();
  issues.forEach((x) => { const k = by === 'pm' ? foldGone(leadPm(x.p), gone) : x.p.id; m.set(k, [...(m.get(k) || []), x]); });
  return [...m.entries()].map(([key, items]) => {
    const ds = items.filter((x) => x.days != null).map((x) => x.days as number);
    return {
      key, label: by === 'pm' ? key : items[0].p.name, items: sortIssues(items),
      over: items.filter((x) => x.kind === 'over').length, block: items.filter((x) => x.kind === 'block').length,
      maxDays: ds.length ? Math.max(...ds) : null, projects: new Set(items.map((x) => x.p.id)).size, pm: leadPm(items[0].p),
    };
  }).sort((a, b) => b.over - a.over || b.block - a.block || (b.maxDays ?? -1) - (a.maxDays ?? -1) || a.label.localeCompare(b.label));
}
/* 展开后:按逾期天数从多到少,受阻的(没有天数)垫底 */
export const sortIssues = (xs: StageIssue[]) => [...xs].sort((a, b) => (a.days == null ? (b.days == null ? 0 : 1) : b.days == null ? -1 : b.days - a.days));

/* PM 只看到自己是负责 PM 或后备 PM 的项目 */
export const pmSees = (p: Project, name: string) => (p.owners || []).includes(name) || p.backupPm === name;

/* ---------- 每月一句延期原因 ---------- */
export interface MonthDelayRow { p: Project; d: DelayRec; bizs: KbBiz[] }
/* 一条记录归哪几个业务:记在哪个业务上就是哪个;记在整个项目上的(资料逾期)看它的 svcs;都没有 → 项目里所有业务 */
export function bizsOf(p: Project, d: DelayRec): KbBiz[] {
  const pk = d.pkg ? p.packages.find((x) => x.id === d.pkg) : undefined;
  const svcs = pk ? [pk.svc] : d.svcs && d.svcs.length ? d.svcs : p.packages.map((x) => x.svc);
  return [...new Set(svcs.map(bizOfSvc))];
}
export function monthRows(projects: Project[], month: string): MonthDelayRow[] {
  return projects.flatMap((p) => liveDelays(p).filter((d) => (d.date || '').slice(0, 7) === month).map((d) => ({ p, d, bizs: bizsOf(p, d) })))
    .sort((a, b) => (b.d.date || '').localeCompare(a.d.date || '') || b.d.at - a.d.at);
}
export interface MonthSummary { month: string; n: number; days: number; reason?: DelayReason; reasonDays?: number; pct?: number; biz?: KbBiz; bizProjects?: number; few: boolean }
export function monthSummary(projects: Project[], month: string, minRecords: number): MonthSummary {
  const rows = monthRows(projects, month);
  const n = rows.length, days = rows.reduce((s, r) => s + (r.d.days || 0), 0);
  if (!n || n < minRecords || !days) return { month, n, days, few: n > 0 && n < minRecords };
  /* 天数最多的原因(一样多按 客户设计变更 → 资料逾期 → 内部 的顺序) */
  const byReason = DELAY_REASONS.map((r) => ({ k: r.key, v: rows.filter((x) => x.d.reason === r.key).reduce((s, x) => s + (x.d.days || 0), 0) }));
  const top = byReason.reduce((a, b) => (b.v > a.v ? b : a));
  /* 天数最多的业务(一条记录归几个业务,天数就各算一次;一样多看项目多的,再按业务的顺序) */
  const byBiz = KB_BIZ.map((b) => {
    const hit = rows.filter((x) => x.bizs.includes(b.key));
    return { k: b.key, v: hit.reduce((s, x) => s + (x.d.days || 0), 0), projects: new Set(hit.map((x) => x.p.id)).size };
  }).filter((x) => x.projects > 0);
  const biz = byBiz.reduce((a, b) => (b.v > a.v || (b.v === a.v && b.projects > a.projects) ? b : a));
  return { month, n, days, reason: top.k, reasonDays: top.v, pct: Math.round((top.v / days) * 100), biz: biz.k, bizProjects: biz.projects, few: false };
}
const monthName = (month: string, lang: 'zh' | 'en') => {
  const [y, m] = month.split('-').map(Number);
  return lang === 'zh' ? `${m} 月` : new Date(y, m - 1, 1).toLocaleString('en-GB', { month: 'long' });
};
/* 「12 月到目前:延期记录 4 条、共 9 天,其中客户设计变更 7 天(78%),集中在效果图(2 个项目)。」 */
export function monthSentence(s: MonthSummary, sofar: boolean, lang: 'zh' | 'en'): string {
  const zh = lang === 'zh';
  const head = zh ? `${monthName(s.month, lang)}${sofar ? '到目前' : ''}：` : `${monthName(s.month, lang)}${sofar ? ' so far' : ''}: `;
  if (!s.n) return head + (zh ? '没有延期记录' : 'no delay records');
  if (s.few) return head + (zh ? `延期记录 ${s.n} 条，还看不出规律` : `${s.n} delay record${s.n > 1 ? 's' : ''}, too few to show a pattern`);
  if (!s.days) return head + (zh ? `延期记录 ${s.n} 条、共 0 天（都没有推迟交付日）` : `${s.n} delay records, 0 days in total (no delivery date moved)`);
  const r = DELAY_REASONS.find((x) => x.key === s.reason)!;
  const b = KB_BIZ.find((x) => x.key === s.biz)!;
  return head + (zh
    ? `延期记录 ${s.n} 条、共 ${s.days} 天，其中${r.zh} ${s.reasonDays} 天（${s.pct}%），集中在${b.zh}（${s.bizProjects} 个项目）`
    : `${s.n} delay records, ${s.days} days in total; ${r.en} ${s.reasonDays} d (${s.pct}%), mostly in ${b.en} (${s.bizProjects} project${s.bizProjects === 1 ? '' : 's'})`);
}
