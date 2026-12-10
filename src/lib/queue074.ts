/* ===== REQ-074:工作流每一步「等谁」=====
   原来的 pendingWorkflowAction(p, me) 问的是「这个人能不能做这一步」—— PD / BD 几乎每一步都能做,
   所以总览「需要我处理」全挂在 PD 名下(JM 1203:57 项)。这里改成先定「这一步在等谁」,
   「等我处理」只放等自己的;PD / BD 另有「等别人 · 我可以代办」。
   能不能做某一步的权限一个字没改(服务端动作照旧按 canCommercial / canEdit / isFull … 判断),
   这里只决定队列里显示在谁名下。

   | 步骤         | 等谁                                   | 「等了几天」从哪天算                          |
   | 发起交接     | Sales(所有 Sales 账号)                | 项目建立那天(p.created)                      |
   | 指派负责 PM  | PD / BD                                | Sales 提交交接那天(handover.submittedAt)     |
   | 接受交接     | 被指派的 PM(handover.assignedPmId)    | 最近一次指派 / 改派那天(日志),没有就用提交那天 |
   | 提交完成包   | 负责 PM、项目工程师、p.perm(和原来一样)| 排期最后一个阶段标完成那天(阶段的 doneAt);被要求整改的从 PD 退回那天算 |
   | 审批完成包   | PD / BD                                | PM 提交那天(completionReview.submittedAt)    |
   | Sales 核对   | Sales                                  | PD 批准那天(approval.decidedAt)              |
   | 开票 / 更新收款 | Finance                             | Sales 核对那天(salesVerification.at)         |
   拿不到时间(老数据)→ since 不填,界面上不显示天数。 */
import type { Project, User } from './types';
import { awaitingPayment } from './project';
import { GONE, GONE_LABEL } from './gone088';

export type WaitsOn = 'sales' | 'pdbd' | 'pm' | 'finance';
export type StepKey = 'handover' | 'assignPm' | 'accept' | 'submit' | 'approve' | 'verify' | 'invoice' | 'payment';
export interface WorkflowStep {
  key: StepKey;
  label: string;
  labelEn: string;
  waitsOn: WaitsOn;
  /* 等的人(名字)。sales / finance = 那个角色的所有人,这里留空;pdbd 也留空(PD / BD 都算) */
  who: string[];
  since?: number;
}

export const STEP_LABEL: Record<StepKey, [string, string]> = {
  handover: ['发起交接', 'Start handover'],
  assignPm: ['指派负责 PM', 'Assign the lead PM'],
  accept: ['接受交接', 'Accept handover'],
  submit: ['提交完成包', 'Submit completion'],
  approve: ['审批完成包', 'Approve completion'],
  verify: ['Sales 核对', 'Sales verify'],
  invoice: ['开具发票', 'Issue invoice'],
  payment: ['更新收款状态', 'Update payment'],
};
const step = (key: StepKey, waitsOn: WaitsOn, who: string[], since?: number): WorkflowStep =>
  ({ key, label: STEP_LABEL[key][0], labelEn: STEP_LABEL[key][1], waitsOn, who, ...(since ? { since } : {}) });

/* 排期里算数的阶段:有工期或有日期的行(和 pkgProgress 一样),不算「截止提示 / 假期」那种注释行 */
const countable = (p: Project) => p.packages.flatMap((pk) => (pk.schedule || []).filter((r) => !r.kind && (r.weeks > 0 || r.s || r.e)));

/* 所有业务的排期阶段是不是都标了「完成」;都完成了,最后一个阶段标完成是哪天
   (REQ-070 起才记 doneAt;有一个阶段没记,就不知道哪个是最后一个 → at 不填) */
export function stagesDone(p: Project): { allDone: boolean; at?: number } {
  const rows = countable(p);
  if (!rows.length || rows.some((r) => r.status !== 'done')) return { allDone: false };
  if (rows.some((r) => !r.doneAt)) return { allDone: true };
  return { allDone: true, at: Math.max(...rows.map((r) => r.doneAt as number)) };
}

/* 最近一次「指派 / 改派 / 带 PM 提交」的时间(日志里有);没有就用提交那天 */
function assignedAt(p: Project): number | undefined {
  const hit = (p.log || []).find((l) => l.k === 'wf.handoverAssign' || l.k === 'wf.handoverReassign' || l.k === 'wf.handoverSubmit');
  return hit?.at || p.handover?.submittedAt || undefined;
}

/* 这个项目现在卡在哪一步、在等谁。一个项目最多一步;没有在等的 → null。 */
export function workflowStep(p: Project): WorkflowStep | null {
  const h = p.handover, cr = p.completionReview, sv = p.salesVerification, inv = p.invoiceClose;
  /* REQ-045:开 Invoice 会自动归档,Finance 还得跟到收款为止 */
  if (p.archived) return awaitingPayment(p) ? step('payment', 'finance', [], sv?.at) : null;
  if (!h) return null;
  if (h.status === 'not_started') return step('handover', 'sales', [], p.created);
  if (h.status === 'submitted' && !h.assignedPmId) return step('assignPm', 'pdbd', [], h.submittedAt);
  if (h.status === 'submitted') return step('accept', 'pm', [h.assignedPmId], assignedAt(p));
  if (h.status !== 'accepted') return null;
  const crDone = cr?.approval?.status === 'approved';
  if (!crDone && cr?.status === 'changes_requested') return step('submit', 'pm', submitters(p), cr.approval?.decidedAt);
  if (!crDone && cr?.status === 'not_started') {
    /* §2.2:排期全部标「完成」之后才列出(项目页上的「提交完成包」按钮照旧随时能用) */
    const sd = stagesDone(p);
    return sd.allDone ? step('submit', 'pm', submitters(p), sd.at) : null;
  }
  if (cr?.status === 'submitted') return step('approve', 'pdbd', [], cr.submittedAt);
  if (crDone && sv?.status !== 'verified') return step('verify', 'sales', [], cr?.approval?.decidedAt);
  if (sv?.status === 'verified' && sv.finalInvoiceAllowed) {
    if (inv?.invoiceStatus !== 'issued') return step('invoice', 'finance', [], sv.at);
    if (inv?.paymentStatus !== 'received') return step('payment', 'finance', [], sv.at);
  }
  return null;
}
/* 提交完成包:负责 PM(owners)、编辑授权(p.perm)、项目工程师 —— 和原来队列里的范围一样(REQ-043) */
function submitters(p: Project): string[] {
  return [...new Set([...(p.owners || []), ...(p.perm || []), ...(p.engineer ? [p.engineer] : [])].filter(Boolean))];
}

type Me = { name: string; role: string };
const isPdBd = (me: Me) => me.role === 'director' || me.role === 'bd';
/* 这一步是不是在等「我」 */
export function isMine(s: WorkflowStep, me: Me): boolean {
  if (s.waitsOn === 'pdbd') return isPdBd(me);
  if (s.waitsOn === 'sales') return me.role === 'sales';
  if (s.waitsOn === 'finance') return me.role === 'finance';
  return s.who.includes(me.name);
}
export function myStep(p: Project, me: Me): WorkflowStep | null {
  const s = workflowStep(p);
  return s && isMine(s, me) ? s : null;
}

/* 「等了几天」:按本地日期算(今天提交 = 0 天) */
const dayStart = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
export function waitDays(since: number | undefined, now = Date.now()): number | null {
  if (!since) return null;
  return Math.max(0, Math.round((dayStart(now) - dayStart(since)) / 86400000));
}

/* ---------- 「等别人 · 我可以代办」(只有 PD / BD)---------- */
export interface WaitGroup { key: string; waitsOn: WaitsOn; name: string; nameEn: string }
/* 按等的人分组:等所有 Sales 的步骤 → 「Sales」一组;Finance 同理;PM 的步骤 → 那位 PM(提交完成包按负责 PM 归) */
/* REQ-088:等的那位 PM 是已删除的账号 → 并进「已删除的账号」一组(key = pm:GONE) */
export function groupOf(s: WorkflowStep, gone?: ReadonlySet<string>): WaitGroup {
  if (s.waitsOn === 'sales') return { key: 'role:sales', waitsOn: 'sales', name: 'Sales', nameEn: 'Sales' };
  if (s.waitsOn === 'finance') return { key: 'role:finance', waitsOn: 'finance', name: 'Finance', nameEn: 'Finance' };
  if (s.waitsOn === 'pdbd') return { key: 'role:pdbd', waitsOn: 'pdbd', name: 'PD / BD', nameEn: 'PD / BD' };
  const who = s.who[0] || '—';
  if (gone && gone.has(who)) return { key: `pm:${GONE}`, waitsOn: 'pm', name: GONE_LABEL[0], nameEn: GONE_LABEL[1] };
  return { key: `pm:${who}`, waitsOn: 'pm', name: who, nameEn: who };
}
/* PD / BD 自己能不能「代办」这一步(只决定显不显示「代办」按钮;动作本身照旧由服务端判权限)。
   更新收款状态只有 Finance 能改(canEditFinance),PD / BD 只能提醒。 */
export const canProxy = (s: WorkflowStep) => s.key !== 'payment';

/* 提醒发给谁:等所有 Sales / Finance 的 → 这个角色所有在用的账号;等 PM 的 → 那几个人 */
export function nudgeTargets(s: WorkflowStep, users: Pick<User, 'name' | 'role' | 'disabled' | 'deletedAt'>[]): string[] {
  const live = users.filter((u) => !u.disabled && !u.deletedAt);
  if (s.waitsOn === 'sales') return live.filter((u) => u.role === 'sales').map((u) => u.name);
  if (s.waitsOn === 'finance') return live.filter((u) => u.role === 'finance').map((u) => u.name);
  if (s.waitsOn === 'pm') return [...s.who];
  return [];
}

/* ---------- 提醒(只在平台内:对方「我的待办」里一条)---------- */
export interface Nudge { id: number; pid: string; step: StepKey; targets: string[]; by: string; at: number }
export const NUDGE_TTL = 7 * 86400000;     // 7 天后自动消失
export const NUDGE_GAP = 24 * 3600000;     // 同一项 24 小时内只能提醒一次
/* 提醒还在不在:没过 7 天,项目还卡在同一步,而且是这一步开始以后提醒的(做完了 / 换了人 → 消失) */
export function nudgeLive(n: Nudge, p: Project | undefined, now = Date.now()): boolean {
  if (!p || now - n.at >= NUDGE_TTL) return false;
  const s = workflowStep(p);
  return !!s && s.key === n.step && n.at >= (s.since || 0);
}
/* 同一项(项目 + 步骤)24 小时内提醒过没有 */
export const nudgedRecently = (list: Nudge[], pid: string, key: StepKey, now = Date.now()) =>
  list.some((n) => n.pid === pid && n.step === key && now - n.at < NUDGE_GAP);

/* ---------- 规则(规则设置 ·「等我处理」)---------- */
/* REQ-075 加了 minDelays:总览「每月一句延期原因」少于几条记录时只写「还看不出规律」(JM 1203:PD / BD 可改,和这一项存在一起) */
export interface QueueRules { lateDays: number; minDelays: number }
export const DEFAULT_QUEUE_RULES: QueueRules = { lateDays: 7, minDelays: 3 };
export function validateQueueRules(x: unknown): { ok: true; rules: QueueRules } | { ok: false; error: string } {
  const v = x as Partial<QueueRules> | null;
  const n = Number(v?.lateDays);
  if (!v || !Number.isInteger(n) || n < 1 || n > 60) return { ok: false, error: '「等了几天标红」要填 1 – 60 的整数 / “Mark red after” must be a whole number from 1 to 60' };
  const m = v.minDelays === undefined ? DEFAULT_QUEUE_RULES.minDelays : Number(v.minDelays);   // 074 时存的规则没有这一项 → 出厂值
  if (!Number.isInteger(m) || m < 1 || m > 20) return { ok: false, error: '「少于几条不下结论」要填 1 – 20 的整数 / “Too few to judge” must be a whole number from 1 to 20' };
  return { ok: true, rules: { lateDays: n, minDelays: m } };
}
