/* ===== REQ-076:周报草稿(系统每周一先写,PM 改后确认);进行中的项目两周没有进展要提示 =====
   这里是纯函数(前后端共用、能注入「现在」来测):
   · 哪些项目要周报(进行中:交接已接受 —— 或交接流程上线前的老项目、没走过交接但已有负责 PM 且排期已开工(JM 1203 定也算)——
     还没提交完成包或被要求整改、没归档、不是售前记录);
   · 「这一周」从哪一刻算起(默认每周一 07:00,规则设置可改);PD 从周几起看到「未经 PM 确认」(默认周三);
   · 草稿 6 栏怎么写(按平台数据,中英两套);
   · 「进展」是哪些日志、最近一次是哪天、几天没有进展(默认 14 天)。
   草稿存在新表 weekly_drafts(server/weekly076.ts),**不碰 p.update** —— 只有 PM 点「确认」才写进去。 */
import type { LogEntry, Project } from './types';
import { localDay } from './localDate';
import { pkgStart, pkgSuffix, planDates, projStage } from './project';
import { svcName } from './templates';
import { isApproach } from './approach';
import { workflowStep, waitDays } from './queue074';
import { stageIssues, sortIssues } from './overdue075';
import { meetingAlerts, planSessions, type MeetingRules } from './meetings';
import { roundMap, revsOf, type RevRules } from './revisions';
import { roundsOf } from './revRounds';
import { DELAY_REASONS, liveDelays, matAlerts } from './delays';
import { logText } from './logmsg';

export const WEEKLY_FIELDS = ['done', 'nextNodes', 'risks', 'clientPending', 'needDirector', 'budget'] as const;
export type WField = (typeof WEEKLY_FIELDS)[number];
export const FIELD_LABEL: Record<WField, [string, string]> = {
  done: ['本周完成', 'Done this week'],
  nextNodes: ['接下来两周的节点', 'Next two weeks'],
  risks: ['风险', 'Risks'],
  clientPending: ['等客户的', 'Waiting on the client'],
  needDirector: ['需要 PD 定的', 'Needs a PD decision'],
  budget: ['预算 / 报价', 'Budget / quotes'],
};
export const FIELD_SRC: Record<WField, [string, string]> = {
  done: ['过去 7 天标「完成」的阶段、记录的会议、出图的修改轮、收到的资料', 'Stages marked done, meetings recorded, rounds delivered and material received in the last 7 days'],
  nextNodes: ['未来 14 天开始 / 结束的阶段、要开的会议、要交客户的节点', 'Stages starting / ending, meetings due and client deliveries in the next 14 days'],
  risks: ['逾期未更新的阶段、受阻、新版资料未处理、本周新增延期、两周没有进展', 'Overdue / not-updated stages, blocked, new material not handled, delays added this week, no progress for two weeks'],
  clientPending: ['已发确认未回复的修改轮、「保持原日期」等客户回复的、过了约定日未收到的资料', 'Rounds sent and not answered, “keep the date” awaiting a reply, material past the agreed date'],
  needDirector: ['等 PD / BD 处理的步骤、被会议卡住的阶段(可能要破例开工)', 'Steps waiting on PD / BD, stages held up by a meeting (may need an override)'],
  budget: ['待 Sales 出 revised quotation 的修改轮和设计变更单', 'Rounds and design-change notes waiting for a revised quotation from Sales'],
};
export const NONE: [string, string] = ['· 无', '· None'];

/* ---------- 规则 ---------- */
export interface WeeklyRules { genDay: number; genTime: string; pdDay: number; idleDays: number }
export const DEFAULT_WEEKLY_RULES: WeeklyRules = { genDay: 1, genTime: '07:00', pdDay: 3, idleDays: 14 };
export function validateWeeklyRules(x: unknown): { ok: true; rules: WeeklyRules } | { ok: false; error: string } {
  const v = (x || {}) as Partial<WeeklyRules>;
  const r = { ...DEFAULT_WEEKLY_RULES, ...v };
  if (!Number.isInteger(r.genDay) || r.genDay < 0 || r.genDay > 6) return { ok: false, error: '生成日要选星期几 / Pick a weekday for generation' };
  if (typeof r.genTime !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.genTime)) return { ok: false, error: '生成时间要写成 HH:MM / Generation time must be HH:MM' };
  if (!Number.isInteger(r.pdDay) || r.pdDay < 0 || r.pdDay > 6) return { ok: false, error: '「未经 PM 确认」从星期几起要选一天 / Pick the weekday PD starts seeing “not confirmed”' };
  if (!Number.isInteger(r.idleDays) || r.idleDays < 3 || r.idleDays > 90) return { ok: false, error: '「多少天没有进展」要填 3 – 90 的整数 / “Days without progress” must be a whole number from 3 to 90' };
  return { ok: true, rules: { genDay: r.genDay, genTime: r.genTime, pdDay: r.pdDay, idleDays: r.idleDays } };
}
export const WEEKDAY: [string, string][] = [['周日', 'Sunday'], ['周一', 'Monday'], ['周二', 'Tuesday'], ['周三', 'Wednesday'], ['周四', 'Thursday'], ['周五', 'Friday'], ['周六', 'Saturday']];

/* ---------- 「这一周」:最近一次「生成日 + 生成时间」到现在(本地时间)---------- */
export function weekOf(now: number, r: WeeklyRules = DEFAULT_WEEKLY_RULES): { key: string; start: number; end: number } {
  const [hh, mm] = r.genTime.split(':').map(Number);
  const d = new Date(now);
  const s = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() - r.genDay + 7) % 7), hh, mm, 0, 0);
  if (s.getTime() > now) s.setDate(s.getDate() - 7);
  const e = new Date(s); e.setDate(e.getDate() + 7);
  return { key: localDay(s), start: s.getTime(), end: e.getTime() };
}
/* 这一周里 PD 从哪一刻起看到「草稿 · 未经 PM 确认」(默认周三 00:00);之前是「草稿 · 等 PM 确认」 */
export function pdFrom(week: { start: number }, r: WeeklyRules = DEFAULT_WEEKLY_RULES): number {
  const s = new Date(week.start);
  const d = new Date(s.getFullYear(), s.getMonth(), s.getDate());
  d.setDate(d.getDate() + ((r.pdDay - s.getDay() + 7) % 7));
  return Math.max(d.getTime(), week.start);
}

/* ---------- 哪些项目要周报 ---------- */
export function needsWeekly(p: Project): boolean {
  if (p.archived || isApproach(p) || !(p.owners || [])[0]) return false;
  /* 交接已接受;或者老项目(交接流程上线前建的,交接还是「未开始」)但平台已经把它算「进行中」(有负责 PM、排期有阶段开工或完成)——JM 1203 定也算。
     交接已提交、还没接受的不算。 */
  const hs = p.handover?.status;
  if (hs !== 'accepted' && !((!hs || hs === 'not_started') && projStage(p) === 'progress')) return false;
  const cr = p.completionReview;
  if (cr?.approval?.status === 'approved') return false;
  return !cr || cr.status === 'not_started' || cr.status === 'changes_requested';
}
/* 草稿归负责 PM(owners[0]);后备 PM 也能看和确认 */
export const leadOf = (p: Project) => (p.owners || [])[0] || '';
export const canDraft = (me: { name: string; role: string }, p: Project) =>
  me.role === 'director' || me.role === 'bd' || leadOf(p) === me.name || (!!p.backupPm && p.backupPm === me.name);

/* ---------- 进展 ---------- */
/* 算进展的日志:排期(阶段状态 / 改日期 / 改交付日)、修改轮、信息清单(资料状态 / 收料 / 新版本处理)、会议记录、延期记录、
   工作流、「已联系客户」、确认周报时改过栏。不算:只确认不改、改项目名 / 客户 / 报价号、Job Record、积分。 */
const PROGRESS = /^(sched\.|cal\.|pkg\.field$|round\.|cl\.status$|cl\.receiptAdd|mat\.|meet\.record$|delay\.add$|wf\.|contact\.client$)/;
export const isProgress = (l: Pick<LogEntry, 'k' | 'p'>) =>
  !!l.k && (PROGRESS.test(l.k) || (l.k === 'weekly.confirm' && Number((l.p as { n?: number } | undefined)?.n || 0) > 0));
export type ProgressSrc = 'log' | 'handover' | 'stage' | 'golive';
/* 最近一次进展。没有任何进展日志时依次往回找:接受交接那天 → 排期阶段最近一次开工 / 完成(REQ-070 记的时间)→ 上线那天(since,老项目什么记录都没有就从上线起算) */
export function lastProgress(p: Project, since = 0): { at: number; entry: LogEntry | null; src: ProgressSrc } | null {
  const hit = (p.log || []).filter(isProgress).sort((a, b) => b.at - a.at)[0];
  if (hit) return { at: hit.at, entry: hit, src: 'log' };
  const ho = p.handover?.status === 'accepted' ? p.handover.briefingAt || 0 : 0;
  const st = Math.max(0, ...(p.packages || []).flatMap((pk) => (pk.schedule || []).flatMap((r) => [r.startAt || 0, r.doneAt || 0])));
  if (ho || st) return ho >= st ? { at: ho, entry: null, src: 'handover' } : { at: st, entry: null, src: 'stage' };
  return since ? { at: since, entry: null, src: 'golive' } : null;
}
/* 几天没有进展(按本地日期);够天数 → 提示 */
export function idleInfo(p: Project, now: number, r: WeeklyRules = DEFAULT_WEEKLY_RULES, golive = 0): { days: number; since: number; entry: LogEntry | null; src: ProgressSrc; idle: boolean } | null {
  if (!needsWeekly(p)) return null;
  const lp = lastProgress(p, golive);
  if (!lp) return null;
  const days = waitDays(lp.at, now) ?? 0;
  return { days, since: lp.at, entry: lp.entry, src: lp.src, idle: days >= r.idleDays };
}
const SRC_TEXT: Record<Exclude<ProgressSrc, 'log'>, [string, string]> = {
  handover: ['接受交接', 'handover accepted'],
  stage: ['排期阶段开工 / 完成', 'a stage started / finished'],
  golive: ['周报功能上线（之前没有进展记录）', 'weekly drafts went live (no earlier progress record)'],
};
export const idleWhat = (e: LogEntry | null, lang: 'zh' | 'en', src: ProgressSrc = 'handover') =>
  (e ? logText(e, lang) : SRC_TEXT[src === 'log' ? 'handover' : src][lang === 'zh' ? 0 : 1]);

/* ---------- 草稿 ---------- */
export interface DraftCtx { now: number; meetingRules: MeetingRules; since064: number; revRules: RevRules; rules: WeeklyRules; since076?: number }
export type Draft = { zh: Record<WField, string>; en: Record<WField, string> };
type Line = [string, string];
const md = (ms: number | string) => { const d = typeof ms === 'string' ? new Date(`${ms}T00:00:00`) : new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
const DAY = 86400000;
export function buildDraft(p: Project, ctx: DraftCtx): Draft {
  const { now } = ctx;
  const today = localDay(new Date(now));
  const t0 = new Date(`${today}T00:00:00`).getTime();
  const svc = (pi: number) => { const pk = p.packages[pi]; return pk ? [svcName(pk.svc, 'zh') + (pkgSuffix(p, pi) ? ' ' + pkgSuffix(p, pi) : ''), svcName(pk.svc, 'en') + (pkgSuffix(p, pi) ? ' ' + pkgSuffix(p, pi) : '')] : ['', '']; };
  const F: Record<WField, Line[]> = { done: [], nextNodes: [], risks: [], clientPending: [], needDirector: [], budget: [] };
  const sessions = planSessions(p, ctx.meetingRules);
  /* 本周完成 */
  p.packages.forEach((pk, pi) => {
    const [sz, se] = svc(pi);
    pk.schedule.forEach((r) => { if (r.status === 'done' && r.doneAt && now - r.doneAt <= 7 * DAY) F.done.push([`${sz} ${r.task} 完成（${md(r.doneAt)}）`, `${se} ${r.taskEn || r.task} done (${md(r.doneAt)})`]); });
    const rm = roundMap(pk);
    roundsOf(pk).forEach((r) => { if (r.status === 'delivered' && r.outAt && now - r.outAt <= 7 * DAY) F.done.push([`${sz} 第 ${rm.get(r.id) || '?'} 轮已出图（${md(r.outAt)}），内部查出 ${r.errors ?? 0} 处错误`, `${se} round ${rm.get(r.id) || '?'} delivered (${md(r.outAt)}), ${r.errors ?? 0} internal error(s) found`]); });
  });
  /* REQ-078:旧项目几条 M1 / M2 合成一张卡 —— 只写一行,取最近那一次记录 */
  sessions.forEach((s) => { const dn = s.records?.length ? s.records[s.records.length - 1].done : s.stored?.done; if (dn && now - dn.at <= 7 * DAY) F.done.push([`${s.zh} 已开（${md(dn.date || dn.at)}）`, `${s.en} held (${md(dn.date || dn.at)})`]); });
  (p.checklist || []).forEach((g) => g.items.forEach((it) => {
    /* REQ-050 的分格:cells 是「格 key → 一格」的对象,不是数组(以前当数组用,有分格的项目一生成草稿就抛错) */
    const all = [...(it.receipts || []), ...Object.values(it.cells || {}).flatMap((c) => c.receipts || [])];
    const got = all.filter((rc) => rc.date && rc.date <= today && t0 - new Date(`${rc.date}T00:00:00`).getTime() < 7 * DAY && rc.status !== 'pending' && rc.status !== 'na');
    if (got.length) { const d = got.map((x) => x.date).sort().pop()!; F.done.push([`收到资料：${it.zh}（${md(d)}）`, `Material received: ${it.en || it.zh} (${md(d)})`]); }
  }));
  /* 接下来两周的节点 */
  const until = t0 + 15 * DAY;
  p.packages.forEach((pk, pi) => {
    const [sz, se] = svc(pi);
    const pd = planDates(pk, pkgStart(p, pk));
    pk.schedule.forEach((r, i) => {
      const d = pd[i];
      if (!d || r.status === 'done') return;
      const s = d.start.getTime(), e = d.end.getTime();
      if (r.kind === 'milestone') { if (e >= t0 && e < until) F.nextNodes.push([`交客户：${r.task}（${md(e)}）`, `Client deadline: ${r.taskEn || r.task} (${md(e)})`]); return; }
      if (r.kind) return;
      if ((s >= t0 && s < until) || (e >= t0 && e < until)) F.nextNodes.push([`${sz} ${r.task}：${md(s)} – ${md(e)}`, `${se} ${r.taskEn || r.task}: ${md(s)} – ${md(e)}`]);
    });
  });
  /* 要开的会议:卡的那个阶段在未来 14 天内开始、会议还没记录(拿「今天 + 14 天」去问 REQ-064 的提醒) */
  const in14 = localDay(new Date(now + 14 * DAY));
  meetingAlerts([p], ctx.meetingRules, in14, ctx.since064)
    .filter((a) => a.type === 'due' && a.start && a.start >= today && a.start <= in14)
    .forEach((a) => F.nextNodes.push([`${a.s.zh}：需在 ${md(a.start)} 前开（${a.stageZh} 之前）`, `${a.s.en}: before ${md(a.start)} (ahead of ${a.stageEn})`]));
  /* 风险 */
  const issues = sortIssues(stageIssues(p, { now }));   // 逾期天数按草稿生成的那一刻算(不是看草稿的这一刻)
  const over = issues.filter((x) => x.kind === 'over'), blocked = issues.filter((x) => x.kind === 'block');
  if (over.length) {
    const top = over.slice(0, 3).map((x) => [`${svc(x.pi)[0]} ${x.row.task}（逾期 ${x.days} 天）`, `${svc(x.pi)[1]} ${x.row.taskEn || x.row.task} (${x.days} d)`]);
    F.risks.push([`逾期未更新的阶段 ${over.length} 个：${top.map((x) => x[0]).join('、')}`, `${over.length} overdue / not-updated stage(s): ${top.map((x) => x[1]).join(', ')}`]);
  }
  blocked.forEach((x) => F.risks.push([`受阻：${svc(x.pi)[0]} ${x.row.task}`, `Blocked: ${svc(x.pi)[1]} ${x.row.taskEn || x.row.task}`]));
  const mats = matAlerts([p], now);
  mats.filter((a) => a.type === 'new').forEach((a) => F.risks.push([`${a.c.zh} v${a.c.ver} 收到新版本，还没选处理方式（${md(a.c.at)}）`, `${a.c.en || a.c.zh} v${a.c.ver} received, not handled yet (${md(a.c.at)})`]));
  liveDelays(p).filter((d) => now - d.at <= 7 * DAY).forEach((d) => { const r = DELAY_REASONS.find((x) => x.key === d.reason)!; F.risks.push([`新增延期：${d.what} ${d.days || 0} 天（${r.zh}）`, `Delay added: ${d.whatEn || d.what} ${d.days || 0} d (${r.en})`]); });
  const idle = idleInfo(p, now, ctx.rules, ctx.since076 || 0);
  if (idle?.idle) F.risks.push([`已 ${idle.days} 天没有进展（最近一次：${md(idle.since)} ${idleWhat(idle.entry, 'zh', idle.src)}）`, `No progress for ${idle.days} days (last: ${md(idle.since)} ${idleWhat(idle.entry, 'en', idle.src)})`]);
  /* 等客户的 */
  p.packages.forEach((pk, pi) => {
    const rm = roundMap(pk);
    roundsOf(pk).forEach((r) => { if (r.status === 'sent') F.clientPending.push([`${svc(pi)[0]} 第 ${rm.get(r.id) || '?'} 轮意见：已发客户确认（${md(r.sentAt || now)}），客户未回复`, `${svc(pi)[1]} round ${rm.get(r.id) || '?'}: sent for confirmation (${md(r.sentAt || now)}), no reply yet`]); });
  });
  mats.filter((a) => a.type === 'reply').forEach((a) => F.clientPending.push([`${a.c.zh}：选了「保持原日期」，等客户回复优先项（${md(a.c.done!.at)}）`, `${a.c.en || a.c.zh}: “keep the date” — waiting for the client’s priorities (${md(a.c.done!.at)})`]));
  const late: Line[] = [];
  (p.checklist || []).forEach((g) => g.items.forEach((it) => { if (it.status === 'pending' && /^\d{4}-\d{2}-\d{2}$/.test(it.date || '') && it.date < today) late.push([`${it.zh}（约定 ${md(it.date)}）`, `${it.en || it.zh} (due ${md(it.date)})`]); }));
  if (late.length) F.clientPending.push([`资料未收到 ${late.length} 项：${late.slice(0, 6).map((x) => x[0]).join('、')}${late.length > 6 ? ' …' : ''}`, `${late.length} item(s) not received: ${late.slice(0, 6).map((x) => x[1]).join(', ')}${late.length > 6 ? ' …' : ''}`]);
  /* 需要 PD 定的 */
  const st = workflowStep(p);
  if (st && st.waitsOn === 'pdbd') { const d = waitDays(st.since, now); F.needDirector.push([`等 PD / BD：${st.label}${d != null ? `（等了 ${d} 天）` : ''}`, `Waiting on PD / BD: ${st.labelEn}${d != null ? ` (${d} d)` : ''}`]); }
  meetingAlerts([p], ctx.meetingRules, today, ctx.since064).filter((a) => a.type === 'due' && !a.soft && a.start && a.start <= today)
    .forEach((a) => F.needDirector.push([`${a.stageZh} 计划 ${md(a.start)} 开始，${a.s.zh} 还没开（被会议卡住，可能要 PD 破例开工）`, `${a.stageEn} was due to start ${md(a.start)} but ${a.s.en} is not held (held up by the meeting — may need a PD override)`]));
  /* 预算 / 报价 */
  p.packages.forEach((pk, pi) => {
    const rm = roundMap(pk);
    revsOf(pk).forEach((r) => { if (r.fee === 'due') F.budget.push([`${svc(pi)[0]} 第 ${rm.get(r.id) || '?'} 轮修改：待 Sales 出 revised quotation`, `${svc(pi)[1]} round ${rm.get(r.id) || '?'}: waiting for a revised quotation from Sales`]); });
  });
  mats.filter((a) => a.type === 'quote').forEach((a) => F.budget.push([`设计变更单（${a.c.zh}）：待 Sales 出报价`, `Design change (${a.c.en || a.c.zh}): waiting for a quotation from Sales`]));
  const out: Draft = { zh: {} as Record<WField, string>, en: {} as Record<WField, string> };
  for (const f of WEEKLY_FIELDS) {
    out.zh[f] = F[f].length ? F[f].map((l) => `· ${l[0]}`).join('\n') : NONE[0];
    out.en[f] = F[f].length ? F[f].map((l) => `· ${l[1]}`).join('\n') : NONE[1];
  }
  return out;
}
/* PM 确认时,哪几栏和草稿不一样(跟中文、英文哪一份一样都算没改;前后空白不算) */
export function changedFields(draft: Draft, fields: Partial<Record<WField, string>>): WField[] {
  const norm = (s: string | undefined) => { const v = String(s ?? '').replace(/\r/g, '').trim(); return v === '' ? NONE[0] : v === NONE[1] ? NONE[0] : v; };   // 空 =「· 无」
  return WEEKLY_FIELDS.filter((f) => fields[f] !== undefined && norm(fields[f]) !== norm(draft.zh[f]) && norm(fields[f]) !== norm(draft.en[f]));
}
/* 写进 p.update 时:「· 无」当空(否则「需要 PD 定的」会被当成一条待 PD 决定) */
export const toUpdateText = (s: string) => { const v = String(s ?? '').replace(/\r/g, '').trim(); return v === NONE[0] || v === NONE[1] ? '' : v; };
