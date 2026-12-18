/* ===== Isomorphic domain logic (used by both server and client) ===== */

import { GENERIC, TPL, diffPoints, STAGES, stageIdx, svcName, tplGroupKey, tplItemExtra, type Template } from './templates';
import { localDay } from './localDate';
import { rulePoints, type PointRules } from './points';
import { seedReceipt } from './receipts';
import { mergeChecklists, migrateProjectChecklist, type ProjectMigration } from './checklistMerge';
import { canSeeProject } from './permissions';
import { roleKeyOf } from './contactRoles';
import { calendarFromRows, seedCalendar } from './scheduleSync';
import { blankRow, ensureJobRows } from './jobRecord';
import { visibleGroups } from './interior';
import { isHw } from './jobFormat';
import { approachTag, isApproach } from './approach';
import { workflowStage } from './closeout';
import { syncCells, unitsOf } from './clCells';
import { tplItemScope } from './checklistScope';
import { layoutFromStart } from '@/features/schedule-planner/domain/duration';
import type {
  ChecklistGroup,
  ChecklistItem,
  DirectorUpdate,
  Project,
  Role,
  ScheduleRow,
  ServicePackage,
  Stage,
} from './types';

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export function todayMid(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
export function fmtDate(d: Date | null | undefined): string {
  if (!d) return '—';
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return d.getDate().toString().padStart(2, '0') + '-' + m[d.getMonth()] + '-' + d.getFullYear();
}
/* 本地时区的那一天(00:00)。写坏的日期(「2025-6-1」「TBC」)算没有日期 —— 不能变成 Invalid Date
   一路传下去(日历换算会抛错,一个项目就能让整个列表读不出来) */
export function parseISO(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s + 'T00:00:00');
  return Number.isNaN(d.getTime()) ? null : d;
}
/* 本地时区的 YYYY-MM-DD(和 parseISO 配对)。以前用 toISOString —— 那是 UTC,
   服务器 / 浏览器在 UTC+8 时 parseISO('2026-10-10') 转回来变成 2026-10-09 */
export const isoDate = (d: Date) => localDay(d);

export interface NewProjectInput {
  name: string;
  client: string;
  quotationNo?: string;   // REQ-031
  services: string[];
  owners?: string[];
  engineer?: string;   // REQ-043: 项目级的工程师指派,一个项目一个人
  includeInterior?: boolean;   // REQ-058:新建时勾「包含室内部分」
  difficulty?: string;
  points?: number | null;
  start: string;
  delivery?: string;
  buffer?: number;
  mainContractor?: string;
  architect?: string;
  landscape?: string;
  interior?: string;
  creative?: string;
  clientPerson?: string; // R5-2: optional client contact captured on create
  clientPhone?: string;
  clientEmail?: string;
  mainConPerson?: string; // optional main-contractor contact captured on create
  mainConPhone?: string;
  mainConEmail?: string;
  /* REQ-010: dynamic related-company blocks (role + company + person/phone/email).
     Known roles also fill the fixed parties fields for existing views. */
  companies?: { role: string; company: string; person: string; phone: string; email: string }[];
}

export function buildPackage(svc: string, start: string, tpl?: Template): ServicePackage {
  const t = tpl || TPL[svc] || GENERIC;
  const pk: ServicePackage = {
    id: 'pk' + newId(),   // REQ-050:规格项的格按它关联
    svc,
    start: start || '',
    delivery: '',
    buffer: 0,
    owner: '',
    status: 'active',
    schedule: t.schedule.map((p) => ({
      id: newId(), no: p[0], phase: p[1], task: p[2], taskEn: p[3], owner: p[4], assignee: '',
      weeks: p[5], typical: p[6], typicalEn: p[9] || '', gate: p[7], gateEn: p[10] || '', freeze: p[8], status: 'todo' as const,
      note: '', s: '', e: '',
    })),
    checklist: t.checklist.map((g) => ({
      group: g[0], groupEn: g[1], color: g[2],
      /* REQ-058:分组 key、分项(sub)、组内小标题(sec)从模板带过来;没有的不写这几位 */
      ...(tplGroupKey(g) ? { key: tplGroupKey(g) } : {}),
      items: g[3].map((i) => {
        const x = tplItemExtra(i);
        return {
          id: newId(), zh: i[0], en: i[1], status: 'pending' as const, date: '', remark: '', owner: '', shots: [] as string[], scope: tplItemScope(svc, i),
          ...(x.sub ? { sub: x.sub } : {}), ...(x.subEn ? { subEn: x.subEn } : {}), ...(x.sec ? { sec: x.sec } : {}), ...(x.secEn ? { secEn: x.secEn } : {}),
        };
      }),
    })),
  };
  /* REQ-048:排期只在日历上排 —— 新建业务就带一份日历(阶段 = 上面这些行,id 相同);
     有开始日就按默认工期排好(日历天,和原来经典排期一样),日期同时写回行 */
  seedCalendar(pk, (st, weeks) => layoutFromStart(st, weeks, false), '');
  return pk;
}

/* REQ-006: display code for a project's sequential NO. (zero-padded to 3).
   projLabel prefixes the name, e.g. "020 · Lentor Mansion". */
export const projCode = (p: { serial?: number }): string => (p.serial ? String(p.serial).padStart(3, '0') : '');
/* REQ-054:售前记录没有编号,前面写「售前」/ Approach */
export const projLabel = (p: { serial?: number; name: string } & Pick<Project, 'approach'>, lang: 'zh' | 'en' = 'zh'): string => {
  if (isApproach(p)) return `${approachTag(lang)} · ${p.name}`;
  const c = projCode(p);
  return c ? `${c} · ${p.name}` : p.name;
};

/* REQ-044: 合并报告 / 来源标注里服务的叫法(「CGI 静帧 · 户外 LED」) */
export const clTagOf = (svc: string, label?: string) => svcName(svc, 'zh') + (label ? ` · ${label}` : '');

export function newProject(o: NewProjectInput, tplLookup?: (svc: string) => Template): Project {
  const services = o.services && o.services.length ? o.services : ['others'];
  const difficulty = (o.difficulty || 'medium') as Project['difficulty'];
  const packages = services.map((svc) => buildPackage(svc, o.start || '', tplLookup ? tplLookup(svc) : undefined));
  /* REQ-044: 各服务模板的清单并成一张(同名 / 同义项只出现一次,挂上所有用到它的服务)。
     REQ-050: 同一业务有两份时模板只并一次(不再出「(#2)」),规格项由 syncCells 每份分一格 */
  const merged = mergeChecklists(packages.filter((pk, i) => packages.findIndex((x) => x.svc === pk.svc) === i), { tagOf: clTagOf });
  packages.forEach((pk) => { delete pk.checklist; });
  const out: Project = {
    id: uid(),
    name: o.name,
    client: o.client,
    quotationNo: (o.quotationNo || '').trim(),   // REQ-031
    services,
    stage: 'presales',
    difficulty,
    points: o.points != null ? o.points : diffPoints(difficulty) * services.length,
    owners: o.owners || [],
    engineer: (o.engineer || '').trim() || undefined,
    ...(o.includeInterior ? { includeInterior: true } : {}),
    perm: [],
    start: o.start,
    delivery: o.delivery || '',
    buffer: o.buffer || 0,
    created: Date.now(),
    update: emptyUpdate(),
    parties: {
      /* known roles from the dynamic company blocks also fill the fixed
         parties fields so existing views (overview, exports) keep working */
      mainContractor: o.mainContractor || compRole(o, /总包|main\s*con/i) || '',
      architect: o.architect || compRole(o, /建筑|architect/i) || '',
      landscape: o.landscape || compRole(o, /景观|landscape/i) || '',
      interior: o.interior || compRole(o, /室内|interior|\bid\b/i) || '',
      creative: o.creative || compRole(o, /创意|creative/i) || '',
    },
    /* seed the contact directory: a client row (+ any parties given), so the
       Contacts module has data from day one (R5-2/R5-4) */
    contacts: [
      /* REQ-052:角色存键(developer = 原「客户」) */
      { role: 'developer', company: o.client || '', person: o.clientPerson || '', phone: o.clientPhone || '', email: o.clientEmail || '' },
      ...(o.mainContractor || o.mainConPerson || o.mainConPhone || o.mainConEmail
        ? [{ role: 'maincon', company: o.mainContractor || '', person: o.mainConPerson || '', phone: o.mainConPhone || '', email: o.mainConEmail || '' }] : []),
      ...(o.architect ? [{ role: 'architect', company: o.architect, person: '', phone: '', email: '' }] : []),
      ...(o.landscape ? [{ role: 'landscape', company: o.landscape, person: '', phone: '', email: '' }] : []),
      ...(o.interior ? [{ role: 'interior', company: o.interior, person: '', phone: '', email: '' }] : []),
      ...(o.creative ? [{ role: 'creative', company: o.creative, person: '', phone: '', email: '' }] : []),
      /* REQ-010: dynamic company blocks straight into the directory */
      ...(o.companies || []).map((c) => ({ role: roleKeyOf(c.role), company: c.company || '', person: c.person || '', phone: c.phone || '', email: c.email || '' })),
    ].filter((c) => c.company || c.person || c.phone || c.email),
    log: [],
    packages,
    checklist: merged.checklist,
    /* REQ-049:Job Record 每种业务一行,Service Item 预填业务英文名,其余自己填 */
    /* REQ-049:每种软件业务 1 行预填业务名;REQ-053:硬件业务是登记表卡,不加 4 栏行 */
    jobRecord: [...new Set(packages.map((pk) => pk.svc))].filter((svc) => !isHw(svc)).map((svc) => blankRow(svc)),
  };
  syncCells(out, { by: '' });
  return out;
}

/* first company whose role matches, from the dynamic blocks (REQ-010) */
function compRole(o: NewProjectInput, re: RegExp): string {
  const hit = (o.companies || []).find((c) => re.test(c.role || ''));
  return hit ? hit.company || '' : '';
}

export function emptyUpdate(): DirectorUpdate {
  return {
    done: '', nextNodes: '', risks: '', needDirector: '', clientPending: '', budget: '',
    by: '', at: 0, dDecision: '', dStatus: 'pending', dDate: '', dBy: '',
  };
}

/* 积分规则对这个项目「拿得出主意」吗 —— 至少有一份业务落到了档上。
   一份都判不出来(老项目、资料卡里还没有判档用的数)就别用规则的 0 分去
   盖掉原来的分:上线当天不能让所有人的负载积分一夜归零。
   PM 在项目里选完档,规则自然就接管了。 */
function rulesDecide(p: Project, rules: PointRules): boolean {
  return rulePoints(rules, p).parts.some((x) => x.source !== 'none');
}

/* REQ-038: 优先级 —— 手填 > 积分规则 > 按难度播的旧口径。
   建项目时会按难度自动播一个种子分,那不是人填的,所以不能拿它挡住规则;
   只有 pointsManual 为 true(有人真的在项目里改过)才盖过规则。
   不传 rules 时行为和以前完全一致,老调用点不受影响。 */
export function projPoints(p: Project, rules?: PointRules): number {
  if (rules && !p.pointsManual && rulesDecide(p, rules)) return rulePoints(rules, p).total;
  return p.points != null
    ? p.points
    : diffPoints(p.difficulty) * ((p.services && p.services.length) || 1);
}

let _idc = 0;
/* short unique id; stable once assigned & persisted (see migrate + backfillIds) */
export function newId(): string {
  _idc = (_idc + 1) % 1e6;
  return 'i' + Date.now().toString(36) + _idc.toString(36) + Math.random().toString(36).slice(2, 6);
}

function normalizeClItem(it: any) {
  if (!it.id) it.id = newId();
  if (it.owner === undefined) it.owner = '';
  /* fold a legacy single shot into the shots[] array */
  if (!Array.isArray(it.shots)) it.shots = it.shot ? [it.shot] : [];
  if (it.shot) delete it.shot;
  /* REQ-042: 老数据里那一条收料信息搬成 receipts 的第一条(Latest)。
     真收到过东西才生成 —— 空项凭空多一条什么都没有的记录更难看。 */
  /* 空数组也要再看一眼 —— 项目是「先建(那时什么都没收到,种子为空)、
     后填收到内容」的,如果只判 undefined,这些项就永远补不上第一条。 */
  if (!Array.isArray(it.receipts)) it.receipts = [];
  /* REQ-050:分格的项收料记录只在格里,行上那几个字段只是第一格的镜像 —— 不能再凭它补一条 */
  if (it.receipts.length === 0 && !it.cells) {
    const seed = seedReceipt(it as ChecklistItem);
    if (seed) it.receipts = [seed];
  }
}

/* onChecklistMigrated:REQ-044 把老结构(每个服务包一份清单)合成项目一张时回调,
   上线迁移用它收集报告。读项目时也会顺手合(兜底),不传就不报告。 */
export function migrate(p: any, opts: { onChecklistMigrated?: (m: ProjectMigration) => void } = {}): Project {
  if (!p.packages) {
    p.packages = [{ svc: (p.services && p.services[0]) || 'others', schedule: p.schedule || [], checklist: p.checklist || [] }];
  }
  p.packages.forEach((pk: any) => {
    if (pk.start === undefined) pk.start = p.start || '';
    if (pk.delivery === undefined) pk.delivery = '';
    if (pk.buffer === undefined) pk.buffer = 0;
    if (pk.owner === undefined) pk.owner = '';
    if (pk.status === undefined) pk.status = 'active';
    (pk.schedule || []).forEach((r: any) => {
      if (r.assignee === undefined) r.assignee = '';
      if (!r.id) r.id = newId();
    });
    (pk.checklist || []).forEach((g: any) => (g.items || []).forEach(normalizeClItem));
  });
  /* REQ-044: 一个项目一张清单。老数据(清单还挂在服务包上)在这里合成一张,原样备份进
     checklistLegacy。上线时服务端会先整体跑一遍并写报告,这里只是兜底。 */
  if (!Array.isArray(p.checklist)) {
    const m = migrateProjectChecklist(p, { tagOf: clTagOf });
    if (m && opts.onChecklistMigrated) opts.onChecklistMigrated(m);
  }
  const svcsNow: string[] = [];
  p.packages.forEach((pk: any) => { if (!svcsNow.includes(pk.svc)) svcsNow.push(pk.svc); });
  (p.checklist || []).forEach((g: any) => {
    if (!Array.isArray(g.items)) g.items = [];
    g.items.forEach((it: any) => {
      normalizeClItem(it);
      if (!Array.isArray(it.svcs)) it.svcs = [...svcsNow];   // 没标服务的(手工导入等)算全部服务都要
    });
  });
  if (!p.update) p.update = {};
  (['done', 'nextNodes', 'risks', 'needDirector', 'clientPending', 'budget'] as const).forEach((f) => {
    if (p.update[f] === undefined) p.update[f] = '';
  });
  if (p.update.dStatus === undefined) {
    p.update.dDecision = ''; p.update.dStatus = 'pending'; p.update.dDate = ''; p.update.dBy = '';
  }
  if (p.points === undefined) p.points = diffPoints(p.difficulty) * ((p.services && p.services.length) || 1);
  if (!p.log) p.log = [];
  if (!p.perm) p.perm = [];
  if (!Array.isArray(p.contacts)) p.contacts = [];
  p.packages.forEach((pk: any) => { if (!Array.isArray(pk.scopeItems)) pk.scopeItems = []; });
  /* REQ-048:没有日历的业务(上线前的老数据、登记表导入、复制出来的)按阶段行补一份 ——
     日期就是行上算出来的日期。上线时服务端会整体跑一遍、存库并写报告,这里只是兜底。 */
  p.packages.forEach((pk: any) => {
    if (!pk.calendar || !Array.isArray(pk.calendar.stages) || !pk.calendar.stages.length) {
      pk.calendar = calendarFromRows(pk.schedule || [], planDates(pk, pkgStart(p, pk)), { by: '', at: Date.now() }).calendar;
    }
  });
  /* REQ-049:Job Record 每种业务至少 1 行(上线时服务端先把旧字段转成行,这里只是兜底) */
  ensureJobRows(p as Project);
  migrateWorkflow(p);
  return p as Project;
}

/* v2.2 Version 1A: default the post-sales workflow blocks, then (re)derive the
   Production/Commercial status so reads always carry fresh values. */
function migrateWorkflow(p: any) {
  if (p.workflowVersion === undefined) p.workflowVersion = 1;
  if (!p.handover) p.handover = { status: 'not_started', salesBrief: '', assignedPmId: '', submittedBy: '', submittedAt: 0, briefingAt: 0 };
  if (!p.completionReview) p.completionReview = { status: 'not_started', summary: '', links: '', submittedBy: '', submittedAt: 0, approval: { pdId: '', status: 'pending', note: '', decidedAt: 0 } };
  if (!p.salesVerification) p.salesVerification = { status: 'not_started', scopeMatches: false, jobOrderUpdated: false, variationStatus: 'none', finalInvoiceAllowed: false, by: '', at: 0 };
  if (!p.invoiceClose) p.invoiceClose = { invoiceRef: '', issuedDate: '', dueDate: '', invoiceStatus: 'pending_finance', paymentStatus: 'pending', financeNote: '' };
  if (!p.paymentRisk) p.paymentRisk = { depositRequired: false, depositStatus: 'none', level: 'none', resolvedAt: 0 };
  const d = deriveStatuses(p as Project);
  p.productionStatus = d.productionStatus;
  p.commercialStatus = d.commercialStatus;
}

/* §5.1/§5.2 — central derivation. Production and Commercial are computed only
   from the workflow block states, never edited page-by-page. */
export function deriveStatuses(p: Project): { productionStatus: import('./types').ProductionStatus; commercialStatus: import('./types').CommercialStatus } {
  const cr = p.completionReview;
  const sv = p.salesVerification;
  const inv = p.invoiceClose;

  let productionStatus: import('./types').ProductionStatus = 'in_progress';
  if (cr?.approval?.status === 'approved') productionStatus = 'production_completed';
  else if (cr?.status === 'submitted') productionStatus = 'completion_review';

  let commercialStatus: import('./types').CommercialStatus = 'not_ready';
  if (productionStatus === 'production_completed') {
    const allowed = !!sv && sv.status === 'verified' && sv.finalInvoiceAllowed;
    commercialStatus = allowed ? 'pending_invoice' : 'not_ready';
  }
  /* REQ-045: 开了 Invoice 就按开票 / 收款算 —— 不再要求先走完完成包审批。
     Sales / PD 在没走售后流程的老项目上点「已开 Invoice」,财务页也要看得到它待收款。 */
  if (inv && inv.invoiceStatus === 'issued') {
    if (inv.paymentStatus === 'received') commercialStatus = 'payment_received';
    else {
      const due = parseISO(inv.dueDate);
      const overdue = inv.paymentStatus === 'overdue' || (!!due && due < todayMid());
      commercialStatus = overdue ? 'overdue' : (inv.paymentStatus === 'partial' ? 'payment_pending' : 'invoiced');
    }
  }
  return { productionStatus, commercialStatus };
}

/* REQ-045: 开了 Invoice、钱还没收齐 —— 财务页不管归档与否都要显示它 */
export const awaitingPayment = (p: Project) =>
  p.invoiceClose?.invoiceStatus === 'issued' && p.invoiceClose.paymentStatus !== 'received';

/* REQ-045: 只标过旧「已开票」开关、没有 Invoice 号的项目 —— 上线时不自动归档,列给 PD / BD 补号 */
export const missingInvoiceRef = (p: Project) =>
  !!p.invoiced && !p.archived && p.invoiceClose?.invoiceStatus !== 'issued';

export const pkgStart = (p: Project, pk: ServicePackage) => (pk && pk.start) || p.start || '';

export interface PlanDate { start: Date; end: Date }

export function planDates(pkg: ServicePackage, start: string): (PlanDate | null)[] {
  const base = parseISO(start);
  const out: (PlanDate | null)[] = [];
  let cur: Date | null = base ? new Date(base) : null;
  for (const r of pkg.schedule) {
    const ovS = parseISO(r.s), ovE = parseISO(r.e);
    if ((!r.weeks || r.weeks <= 0) && !ovS && !ovE) { out.push(null); continue; }
    const s = ovS || cur;
    if (!s) { out.push(null); continue; }
    const e = ovE || (() => { const x = new Date(s); x.setDate(x.getDate() + Math.round((r.weeks || 0) * 7) - 1); return x; })();
    out.push({ start: s, end: e });
    cur = new Date(e);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

export const statusPct = (s: string) => (s === 'done' ? 100 : s === 'wip' ? 50 : s === 'block' ? 25 : 0);

/* Project lifecycle stage is DERIVED from progress, not set manually */
/* v2.2 §1.1 workflow tasks: what (if anything) this project is waiting on THIS
   user to do right now. Drives the "工作流待办" inbox so people know when to act. */
/* REQ-074:这个函数回答的是「这个人能不能做这一步」(PD / BD 几乎每一步都能做)。总览「等我处理」、我的待办、侧栏数字
   已经改用 lib/queue074.ts 的 workflowStep / myStep(「这一步在等谁」);这里留着不动,给需要「能不能做」的地方用。 */
export function pendingWorkflowAction(p: Project, me: { name: string; role: string }): { key: string; label: string; labelEn: string } | null {
  /* REQ-045: 开 Invoice 会自动归档,但 Finance 还得跟到收款为止 */
  if (p.archived) return me.role === 'finance' && awaitingPayment(p) ? { key: 'payment', label: '更新收款状态', labelEn: 'Update payment' } : null;
  const full = me.role === 'director' || me.role === 'bd';
  const commercial = full || me.role === 'sales';
  /* REQ-043: 项目工程师和 PM 一样能提交完成包(canSubmitCompletionHere 走的就是
     canEdit),待办清单这里也得把他算进来,否则界面上按钮在、提醒没有。 */
  const owns = (p.owners || []).includes(me.name) || (p.perm || []).includes(me.name) || p.engineer === me.name;
  const h = p.handover, cr = p.completionReview, sv = p.salesVerification, inv = p.invoiceClose;

  if (h) {
    if (h.status === 'not_started' && commercial) return { key: 'handover', label: '发起交接', labelEn: 'Start handover' };
    /* REQ-067:Sales 提交后还没指派 PM → PD / BD 指派;指派了 → 被指派的 PM(或 PD / BD)接单 */
    if (h.status === 'submitted' && !h.assignedPmId) return full ? { key: 'assignPm', label: '指派负责 PM', labelEn: 'Assign the lead PM' } : null;
    if (h.status === 'submitted' && (me.name === h.assignedPmId || full)) return { key: 'accept', label: '接受交接', labelEn: 'Accept handover' };
    if (h.status === 'accepted') {
      const crDone = cr?.approval?.status === 'approved';
      if (!crDone && (cr?.status === 'not_started' || cr?.status === 'changes_requested') && (owns || full)) return { key: 'submit', label: '提交完成包', labelEn: 'Submit completion' };
      if (cr?.status === 'submitted' && full) return { key: 'approve', label: '审批完成包', labelEn: 'Approve completion' };
      if (crDone && sv?.status !== 'verified' && commercial) return { key: 'verify', label: 'Sales 核对', labelEn: 'Sales verify' };
      if (sv?.status === 'verified' && sv.finalInvoiceAllowed && me.role === 'finance') {
        if (inv?.invoiceStatus !== 'issued') return { key: 'invoice', label: '开具发票', labelEn: 'Issue invoice' };
        if (inv?.paymentStatus !== 'received' && inv?.invoiceStatus === 'issued') return { key: 'payment', label: '更新收款状态', labelEn: 'Update payment' };
      }
    }
  }
  return null;
}

/* REQ-057:workflowStage 挪到 closeout.ts(permissions.ts 也要用,放这里会互相 import),这里照旧导出 */
export { workflowStage };

export function projStage(p: Project): Stage {
  const ws = workflowStage(p);
  if (ws) return ws;
  if (p.invoiced) return 'invoice';
  const sp = schedProgress(p);
  if (sp.total > 0 && sp.done === sp.total) return 'complete';
  let started = false;
  p.packages.forEach((pk) => pk.schedule.forEach((r) => { if (r.status === 'wip' || r.status === 'done') started = true; }));
  if (started) return 'progress';
  if ((p.owners || []).length > 0) return 'handover';
  return 'presales';
}
export const stageName = (p: Project) => STAGES[stageIdx(projStage(p))];

/* 3 macro stages: 0=准备 Prep · 1=制作 Production · 2=交付 Delivery */
export const MACRO: [string, string, string][] = [
  ['准备', 'Prep-work', '#8E7CC3'],
  ['制作', 'Production', '#2C6E8F'],
  ['交付', 'Delivery', '#3F7A4E'],
];
export function macroStage(r: ScheduleRow, i: number): number {
  const s = (r.phase + ' ' + r.task + ' ' + r.taskEn).toLowerCase();
  if (/交付|交接|移交|签收|handover|deliver|sign-?off|部署/.test(s)) return 2;
  if (i === 0 || /信息|需求|brief|简报|绘图确认|分镜|情绪|info|require|briefing|storyboard/.test(s)) return 0;
  return 1;
}

/* distribute each phase's dates to fit [start → delivery-buffer]; writes per-phase overrides */
export function fitWindow(pkg: ServicePackage, startISO: string, deliveryISO: string, buffer: number): boolean {
  const start = parseISO(startISO);
  if (!start) return false;
  const rows = pkg.schedule.map((r, i) => ({ r, i })).filter((x) => x.r.weeks > 0);
  const totalW = rows.reduce((a, x) => a + x.r.weeks, 0);
  if (totalW <= 0) return false;
  let totalDays = 0;
  const del = parseISO(deliveryISO);
  if (del) {
    const end = new Date(del);
    end.setDate(end.getDate() - (buffer || 0));
    totalDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
  }
  if (!del || totalDays < rows.length) totalDays = Math.round(totalW * 7);
  let cursor = new Date(start);
  let acc = 0;
  rows.forEach((x, k) => {
    const share = x.r.weeks / totalW;
    let dur = Math.max(1, Math.round(totalDays * share));
    if (k === rows.length - 1) dur = Math.max(1, totalDays - acc);
    const s = new Date(cursor);
    const e = new Date(s);
    e.setDate(e.getDate() + dur - 1);
    x.r.s = isoDate(s);
    x.r.e = isoDate(e);
    acc += dur;
    cursor = new Date(e);
    cursor.setDate(cursor.getDate() + 1);
  });
  return true;
}

export function pkgProgress(pkg: ServicePackage) {
  const rows = pkg.schedule.filter((r) => r.weeks > 0 || r.s || r.e);
  const done = rows.filter((r) => r.status === 'done').length;
  return { done, total: rows.length, pct: rows.length ? Math.round((done / rows.length) * 100) : 0 };
}
export function schedProgress(p: Project) {
  let done = 0, total = 0;
  p.packages.forEach((pk) => { const pr = pkgProgress(pk); done += pr.done; total += pr.total; });
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 };
}
/* REQ-044: 整张清单算一次 —— 共用项以前在每个服务包里各算一遍 */
export function infoProgress(p: Project) {
  let c = 0, t = 0;
  /* REQ-050: 按格算 —— 同步项 1 格,规格项 / 单独填按份数 / 业务数 */
  /* REQ-058:不包含室内部分时,「室内资料」那一组不计 */
  visibleGroups(p).forEach((g) => g.items.forEach((it) => unitsOf(p, it, 'all').forEach(({ c: i }) => { if (i.status === 'na') return; t++; if (i.status === 'confirmed') c++; })));
  return { done: c, total: t, pct: t ? Math.round((c / t) * 100) : 0 };
}

export interface OverdueItem {
  p: Project;
  pkg: ServicePackage;
  pi: number;
  row: ScheduleRow;
  idx: number;
  due: Date;
  days: number;
}
/* ── risk keys & dismissal (A5) ──
   A risk is derived from data, so we identify each by a stable key and let the
   team mark it 已处理/忽略 — dismissed risks drop out of every risk surface
   (overdue list, health 预警, KPIs, bell) until restored or the row moves. */
export type RiskKind = 'od' | 'bl' | 'fz';
export const riskKey = (kind: RiskKind, pi: number, idx: number) => `${kind}:${pi}:${idx}`;
const dismissedSet = (p: Project) => new Set(p.dismissedRisks || []);
export const isRiskDismissed = (p: Project, key: string) => (p.dismissedRisks || []).includes(key);

/* opts.now:按哪一刻算「今天」(默认现在;REQ-076 周报草稿按生成那一刻算,测试也能注入)。
   用对象传,这样被 map / flatMap 直接当回调时传进来的下标不会被当成时间 */
export function overdueItems(p: Project, opts?: { now?: number }): OverdueItem[] {
  const now = typeof opts === 'object' && opts ? opts.now : undefined;
  const t = typeof now !== 'number' ? todayMid() : (() => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d; })();
  const dm = dismissedSet(p);
  const out: OverdueItem[] = [];
  p.packages.forEach((pk, pi) => {
    const pd = planDates(pk, pkgStart(p, pk));
    pk.schedule.forEach((r, i) => {
      const d = pd[i];
      if (r.status !== 'done' && d && d.end < t && !dm.has(riskKey('od', pi, i))) {
        out.push({ p, pkg: pk, pi, row: r, idx: i, due: d.end, days: Math.round((t.getTime() - d.end.getTime()) / 86400000) });
      }
    });
  });
  return out;
}
export function allOverdue(list: Project[]): OverdueItem[] {
  let a: OverdueItem[] = [];
  list.forEach((p) => { a = a.concat(overdueItems(p)); });
  return a.sort((x, y) => y.days - x.days);
}

/* Whether a project is "mine" — used to scope risk/alert surfaces so each
   person sees only their own; PD/BD/Sales/Viewer see everything. */
export function isMyProject(p: Project, me: { name: string; role: string }): boolean {
  /* REQ-043: 判据搬到 permissions.canSeeProject 了 —— 这里和服务端过滤用的
     必须是同一套,分两份写迟早会各走各的(比如这份原来就漏了 perm 和
     engineer)。留着这个名字是因为调用点还在用它。 */
  return canSeeProject({ name: me.name, role: me.role as Role }, p);
}

export type Health = 'ok' | 'risk' | 'over';
/* 项目列表「健康」列的排序:点一次(▲)先看问题项目 —— 逾期 → 预警 → 正常 → 已完成。
   键必须和 Health / HM 一致,类型写死了,少一个多一个 tsc 都会报 */
export const HEALTH_ORDER: Record<Health | 'completed', number> = { over: 0, risk: 1, ok: 2, completed: 3 };
export function projectHealth(p: Project): Health {
  if (overdueItems(p).length) return 'over';
  const t = todayMid();
  const soon = new Date(t);
  soon.setDate(soon.getDate() + 7);
  const dm = dismissedSet(p);
  let risk = false;
  p.packages.forEach((pk, pi) => {
    const pd = planDates(pk, pkgStart(p, pk));
    pk.schedule.forEach((r, i) => {
      if (r.status === 'block' && !dm.has(riskKey('bl', pi, i))) risk = true;
      const d = pd[i];
      if (r.freeze && r.status !== 'done' && d && d.start <= soon && !dm.has(riskKey('fz', pi, i))) risk = true;
    });
  });
  return risk ? 'risk' : 'ok';
}

/* REQ-089:项目页「健康」那一栏的判断 —— 阶段是完成 / 开票的显示「已完成」,其余按 projectHealth。
   项目页(卡片、紧凑、列表和列表排序)和项目总表共用这一个,别另写一套 */
export function listHealth(p: Project): Health | 'completed' {
  const st = projStage(p);
  return st === 'complete' || st === 'invoice' ? 'completed' : projectHealth(p);
}

export function nextFreeze(p: Project) {
  const cands: { row: ScheduleRow; date: Date | null; svc: string }[] = [];
  p.packages.forEach((pk) => {
    const pd = planDates(pk, pkgStart(p, pk));
    pk.schedule.forEach((r, i) => {
      if (r.freeze && r.status !== 'done') cands.push({ row: r, date: pd[i] ? pd[i]!.start : null, svc: pk.svc });
    });
  });
  cands.sort((a, b) => {
    if (a.date && b.date) return a.date.getTime() - b.date.getTime();
    if (a.date) return -1;
    if (b.date) return 1;
    return 0;
  });
  return cands[0] || null;
}

export function plannedFinish(p: Project): Date | null {
  let fin: Date | null = null;
  p.packages.forEach((pk) => {
    const pd = planDates(pk, pkgStart(p, pk));
    for (let i = pd.length - 1; i >= 0; i--) {
      if (pd[i]) {
        if (!fin || pd[i]!.end > fin) fin = pd[i]!.end;
        break;
      }
    }
  });
  return fin;
}
export function totalDays(p: Project): number {
  let mx = 0;
  p.packages.forEach((pk) => {
    let d = 0;
    pk.schedule.forEach((r) => { d += Math.round((r.weeks || 0) * 7); });
    if (d > mx) mx = d;
  });
  return mx;
}
/* days of slack (positive) or overrun (negative) between planned finish(+buffer) and required delivery */
export function deliverySlack(p: Project): number | null {
  const del = parseISO(p.delivery), fin = plannedFinish(p);
  if (!del || !fin) return null;
  const finB = new Date(fin);
  finB.setDate(finB.getDate() + (p.buffer || 0));
  return Math.round((del.getTime() - finB.getTime()) / 86400000);
}

export function staleInfo(u: DirectorUpdate | undefined, lang: 'zh' | 'en' = 'zh') {
  const en = lang === 'en';
  if (!u || !u.at) return { cls: 'stale-bad', txt: en ? 'never updated' : '未更新' };
  const days = Math.floor((Date.now() - u.at) / 86400000);
  const staleTxt = en ? `stale ${days}d` : `${days}天未更新`;
  if (days > 14) return { cls: 'stale-bad', txt: staleTxt };
  if (days > 7) return { cls: 'stale-warn', txt: staleTxt };
  return { cls: 'stale-ok', txt: days <= 0 ? (en ? 'updated today' : '今日更新') : en ? `${days}d ago` : `${days}天前` };
}

/* ===== REQ-026: 一个项目可以有多份同类业务 =====
   区分方式:填了实例名就用实例名,没填就按同类里的第几份标 ①②③。
   只有一份时不加任何后缀 —— 绝大多数项目是这种情况,不该平白多出个「①」。 */
const CIRCLED = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
export function pkgSuffix(p: Project, idx: number): string {
  const pk = p.packages[idx];
  if (!pk) return '';
  if (pk.label) return pk.label;
  const same = p.packages.filter((x) => x.svc === pk.svc);
  if (same.length <= 1) return '';
  const ord = same.indexOf(pk);
  return CIRCLED[ord] || `#${ord + 1}`;
}
