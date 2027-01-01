/* ===== Server-side project mutations =====
   Every mutation from the client arrives as a typed action; permission is
   checked here against the authenticated user (never trusted from client). */

import type { Identity } from '@/lib/permissions';
import type { GateCtx } from './assignGate';
import { canRemovePkg, PKG_LAST_MSG, PKG_PDBD_MSG, PKG_REASON_MAX, PKG_REASON_MSG, removalPlan } from '@/lib/pkgRemove';
import {
  canAssign, canCommercial, canDecide, canEdit, canEditRecord, canEditFinance, canEditModule, canSeeModule, canRowEdit, isFull, canMeta, canMarkInvoice, pmLocked,
  canEditRev, canQuoteRev, canRecordRev, canWaiveRev, backupEdits } from '@/lib/permissions';
import {
  DEFAULT_TEAM_RULES, blocking, isComplexity, leadOf, maxComplexFor, needsReason, teamChecks, type Complexity, type Person, type TeamRules,
} from '@/lib/team067';
import { DEFAULT_REV_RULES, SETTLED, clientRounds, recompute, revsOf, roundMap, type RevFile, type RevRules, type RevSrc, type Revision } from '@/lib/revisions';
import {
  DEFAULT_ROUND_RULES, canStartRound, cleanCauses, commentParts, isRound, lateOpen, partsOf, sourcesForNew, sourcesOf, srcOfCauses, statusIdx,
  type RoundRules,
} from '@/lib/revRounds';
import {
  BLOCK_MSG, DEFAULT_MEETING_RULES, GATE_KEYS, canAddMeeting, canEditMeeting, canRecordMeeting, coversOf, findSession, gateEnforced, gateRowIdx,
  isStarting, meetingHeld, missingMeetings, stampGateRows, tplsOf, type GateKey, type Meeting, type MeetingRules,
} from '@/lib/meetings';
import { isStageRow } from '@/lib/scheduleSync';
import { localDay } from '@/lib/localDate';
import { PM_CLOSED_MSG } from '@/lib/closeout';
import { ACTION_MODULE, PERM_MODULES, type PermModule } from '@/lib/permTable';
import { isStatus103, PASTE_MAX_ROWS_103, type PasteAdd103, type PasteEdit103 } from '@/lib/grid103';
import { buildPackage, deriveStatuses, fitWindow, newId, parseISO, isoDate, totalDays } from '@/lib/project';
import { getBuiltinTemplate, SVC, type Template } from '@/lib/templates';
import { stagesFromTemplate } from '@/lib/calendarStages';
import { applyCalendarToPackage } from '@/lib/scheduleSync';
import { blankRow, clip, ensureJobRows, jobRowPkg, MAX_JOB_ROWS, rowsFromPaste, serviceItemOf } from '@/lib/jobRecord';
import { isHw } from '@/lib/jobFormat';
import { buildDone102, putDone102, qtyDiffCount, qtyDraft, qtyMissMsg, QTY_NEED_MSG, recDiffs, syncLock102 } from '@/lib/qty102';
import { APPROACH_BLOCK_MSG, APPROACH_CLOSED_MSG, isApproach, isClosedApproach } from '@/lib/approach';
import { isLegacyFlow } from '@/lib/legacyStages';
import { isLegacyCgiStages, type LocalDate } from '@/features/schedule-planner/domain/schedule';
import { packRanges, pruneStarts, rangesOf } from '@/features/schedule-planner/domain/overlap';
import {
  calDelivery, calDone, changesOf, dcMailKey, delaysOf, dropChangeOfReceipt, isDelayReason, isMatHow, lockBaselines, needsDelayReason, newDelayId, noteLate,
  noteNewVersion, planErrText, tryAdjust,
} from '@/lib/delays';
import { distributeByWeights, layoutFromStart } from '@/features/schedule-planner/domain/duration';
import { cellLabel, labelsBeforeDrop, mirrorRow, setMode, syncCells, targetOf, type ClFields } from '@/lib/clCells';
import { tplNamesFrom } from '@/lib/checklistScope';
import {
  ALL, clGroups, dropSvc, findClItem, inScope, instOf, mergeIntoProject, moveToRemoved, projectSvcs, replaceSection, restoreRemoved,
} from '@/lib/sharedChecklist';
import type { CalendarSchedule, CalendarStage, ChecklistItem, ChecklistStatus, DelayReason, DelayRec, MatChange, MatHow, Project, ReceiptRecord, ScheduleRow, ScheduleStatus } from '@/lib/types';
import { cleanReceipt, sortReceipts, syncFromLatest, syncToLatest } from '@/lib/receipts';
import { applyProjField, projSourceOf } from '@/lib/records';
import { logZh, type LogParams } from '@/lib/logmsg';
import { MAKER_NAME_MAX, canSetMaker, makerOf } from '@/lib/maker077';

/* Optional context the route supplies so we can rebuild from edited templates
   without importing the DB layer here (keeps this file client-safe for types). */
export interface ActionCtx {
  tplForSvc?: (svc: string) => Template;
  /* REQ-062:派项目限制 + 跟项目 / 协助成员。路由里传 server/assignGate 的 gateCtx;单元测试不传就不查 */
  gate?: GateCtx;
  /* 只提醒、不拦的话放这里,接口原样带回页面 */
  warns?: string[];
  /* REQ-063:修改记录的轮次规则(今天生效的 KPI 规则里那份)。不传用出厂值 */
  rev?: RevRules;
  /* REQ-065:修改记录的规则(截止时间、意见来源、重点标注)。不传用出厂值 */
  round?: RoundRules;
  /* REQ-065:附件。只有上传 / 删除附件的接口会给(文件已经存进 rev_files 之后);浏览器直接发来的动作没有这一项 */
  file?: RevFile;
  /* REQ-064:交接会议的模板和上线时间。路由里传;不传(单元测试)= 不卡阶段、用出厂模板 */
  meet?: { rules: MeetingRules; since: number };
  /* REQ-067:指派负责 / 后备 PM 时要的数据(谁是谁、能力等级、在带几个复杂项目、规则)。路由里传 server/teamGate 的 teamCtx */
  team?: TeamCtx;
}
export interface TeamCtx {
  person: (name: string) => Person | null;
  gate: () => boolean;
  rules: () => TeamRules;
  load: (name: string, exceptPid?: string) => { complex: number; total: number; backup: number };
}

export type ProjectAction =
  | { type: 'toggleDone'; pkg: number; idx: number }
  | { type: 'cycleStatus'; pkg: number; idx: number }
  | { type: 'setRowStatus'; pkg: number; idx: number; status: ScheduleStatus }
  | { type: 'editSched'; pkg: number; idx: number; field: 'task' | 'taskEn' | 'owner' | 'assignee' | 'note' | 's' | 'e' | 'phase' | 'delayNote'; value: string }
  | { type: 'editSchedNum'; pkg: number; idx: number; field: 'weeks'; value: number }
  | { type: 'addRow'; pkg: number }
  | { type: 'removeRow'; pkg: number; idx: number }
  | { type: 'moveRow'; pkg: number; idx: number; dir: -1 | 1 }
  | { type: 'reorderRow'; pkg: number; from: number; to: number }
  | { type: 'setSchedStyle'; value: 'classic' | 'weeks' | 'dates' }
  | { type: 'addSpecialRow'; pkg: number; kind: 'milestone' | 'holiday'; text: string; date: string }
  /* REQ-044: 信息清单在项目上(一张),项按 id 定位,分组按它在整张清单里的序号 */
  /* REQ-050: 分格的项(规格项 / 单独填)要带 cell = 哪一格(服务包 id 或业务 key) */
  | { type: 'setClStatus'; item: string; value: ChecklistStatus; cell?: string }
  | { type: 'editCl'; item: string; field: 'date' | 'remark' | 'zh' | 'en' | 'owner' | 'received'; value: string; cell?: string }
  /* REQ-042: 收料记录(多条、不覆盖) */
  | { type: 'addReceipt'; item: string; rec: Partial<ReceiptRecord>; cell?: string }
  | { type: 'editReceipt'; item: string; id: string; rec: Partial<ReceiptRecord>; cell?: string }
  | { type: 'removeReceipt'; item: string; id: string; cell?: string }
  /* REQ-050: 同步(几个业务共用一份)/ 单独填(每个业务一格);改回同步时 from = 以哪一格为准 */
  | { type: 'setClMode'; item: string; mode: 'sync' | 'sep'; from?: string }
  | { type: 'setIncludeInterior'; value: boolean }   // REQ-058:包含室内部分(PM / PD / BD)
  | { type: 'renameGroup'; gi: number; name: string; nameEn?: string }
  | { type: 'renameProject'; name: string }
  | { type: 'setQuotationNo'; value: string }
  | { type: 'setClient'; value: string }
  | { type: 'removeGroup'; gi: number }
  | { type: 'setNoCategories'; value: boolean }
  | { type: 'toggleHighlight'; item: string; cell?: string }
  | { type: 'addItem'; gi: number; items?: { zh: string; en: string }[]; svcs?: string[] }
  | { type: 'removeItem'; item: string }
  | { type: 'moveItem'; item: string; dir: -1 | 1; scope?: string }
  | { type: 'reorderItem'; item: string; to: string }
  | { type: 'addGroup'; name: string; svcs?: string[] }
  | { type: 'resetChecklist'; scope: string }
  | { type: 'attachShot'; item: string; data: string; cell?: string }
  | { type: 'removeShot'; item: string; shotIdx?: number; cell?: string }
  /* REQ-103:Latest Info 的图片(和参考图分开存);从 Excel 粘贴(一次交上来:改哪些格、新加哪几行) */
  | { type: 'attachInfoShot'; item: string; data: string; cell?: string }
  | { type: 'removeInfoShot'; item: string; idx: number; cell?: string }
  | { type: 'pasteCl'; gi: number; svcs?: string[]; edits?: PasteEdit103[]; adds?: PasteAdd103[]; rows?: number; cols?: number }
  | { type: 'setItemSvcs'; item: string; svcs: string[] }
  | { type: 'restoreClItem'; item: string; scope?: string }
  | { type: 'setPkgField'; pkg: number; field: 'start' | 'delivery' | 'owner' | 'resourceLinks'; value: string }
  | { type: 'setPkgBuffer'; pkg: number; value: number }
  | { type: 'reversePkg'; pkg: number }
  | { type: 'reverseSchedule' }
  | { type: 'setDelivery'; value: string }
  | { type: 'setBuffer'; value: number }
  | { type: 'setDiff'; value: string }
  | { type: 'setPoints'; value: number | null }
  | { type: 'setPkgTier'; pkg: number; id: string; value?: number | null }
  /* REQ-040: 日历排期存回项目 */
  /* REQ-066:starts = 阶段自己的开始日(可以和上一阶段重合);delay = 交付日期推后时必须带的延期原因 */
  | { type: 'saveCalendar'; pkg: number; stages: CalendarStage[]; boundaries: string[]; syncDelivery?: boolean; excludeHolidays?: boolean;
      starts?: Record<string, string>; delay?: { reason: DelayReason; note?: string } }
  | { type: 'calendarFlow'; pkg: number; choice: 'switch' | 'keep' | 'undo' }
  | { type: 'saveCalendarArchives'; pkg: number; archives: NonNullable<CalendarSchedule['archives']> }
  | { type: 'addOwner'; name: string }
  | { type: 'addTrainee'; name: string; mode: 'shadow' | 'assist' }
  | { type: 'removeTrainee'; name: string }
  | { type: 'removeOwner'; name: string }
  | { type: 'setEngineer'; name: string }   // REQ-043: 指派 / 换掉 / 清空项目工程师
  | { type: 'transferProject'; from: string; to: string; includeTasks: boolean }
  | { type: 'submitHandover'; salesBrief: string; assignedPmId: string }
  | { type: 'acceptHandover' }
  | { type: 'editHandover'; salesBrief: string; assignedPmId: string }
  | { type: 'submitCompletion'; summary: string; links: string; qty?: { id: string; fin: string; why: string }[] }   // REQ-102:qty = 核对数量那一步填的
  | { type: 'decideCompletion'; decision: 'approved' | 'rejected' | 'changes_requested'; note: string }
  | { type: 'salesVerify'; scopeMatches: boolean; jobOrderUpdated: boolean; finalInvoiceAllowed: boolean }
  | { type: 'raiseVariation'; affectsQuote: boolean; note: string }
  | { type: 'editFinance'; field: 'invoiceRef' | 'issuedDate' | 'dueDate' | 'financeNote'; value: string }
  | { type: 'setInvoiceStatus'; value: 'pending_finance' | 'issued' | 'cancelled'; reason: string }
  | { type: 'setPaymentStatus'; value: 'pending' | 'partial' | 'received' | 'overdue' }
  | { type: 'setPaymentRisk'; depositRequired: boolean; depositStatus: 'none' | 'pending' | 'received'; level: 'none' | 'watch' | 'high' }
  | { type: 'addContact' }
  | { type: 'editContact'; idx: number; field: 'role' | 'company' | 'person' | 'phone' | 'email'; value: string }
  | { type: 'removeContact'; idx: number }
  | { type: 'addScopeItem'; pkg: number }
  | { type: 'editScopeItem'; pkg: number; idx: number; field: 'item' | 'qty' | 'note'; value: string }
  | { type: 'removeScopeItem'; pkg: number; idx: number }
  | { type: 'setArchived'; value: boolean }
  | { type: 'dismissRisk'; key: string }
  | { type: 'contactClient'; note: string }
  /* REQ-063 修改记录 */
  | { type: 'addRevision'; pkg: number; src: RevSrc; date: string; note: string }
  /* REQ-065:一轮一条 */
  | { type: 'roundStart'; pkg: number; sample: string; date: string; dueDate: string; dueTime: string }
  | { type: 'roundEdit'; pkg: number; id: string; sample?: string; date?: string; dueDate?: string; dueTime?: string; causes?: string[]; key?: string; count?: number | null }
  | { type: 'roundComment'; pkg: number; id: string; src: string; text: string; date: string }
  | { type: 'roundPartEdit'; pkg: number; id: string; src: string; text: string }
  | { type: 'roundNoComment'; pkg: number; id: string; src: string; on: boolean }
  | { type: 'roundAddSource'; pkg: number; id: string; name: string }
  | { type: 'roundLate'; pkg: number; id: string; src: string; text: string; date: string }
  | { type: 'roundSend'; pkg: number; id: string }
  | { type: 'roundClientOk'; pkg: number; id: string }
  | { type: 'roundDeliver'; pkg: number; id: string; errors: number }
  | { type: 'roundBack'; pkg: number; id: string }
  | { type: 'roundAttach'; pkg: number; id: string; src: string }
  | { type: 'roundDetach'; pkg: number; id: string; src: string; fileId: string }
  | { type: 'editRevision'; pkg: number; id: string; src?: RevSrc; date?: string; note?: string }
  | { type: 'deleteRevision'; pkg: number; id: string }
  | { type: 'setRevFee'; pkg: number; id: string; fee: 'quoted' | 'confirmed' | 'waived'; reason?: string }
  | { type: 'reasonMeeting'; pkg: number; note: string }
  /* REQ-064 交接会议。key = 会议 id,或还没动过的那张卡的 v:<种类>:<服务包 id> */
  | { type: 'meetTick'; key: string; item: string; on: boolean }
  | { type: 'meetAddAgenda'; key: string; text: string }
  | { type: 'meetRemoveAgenda'; key: string; item: string }
  | { type: 'meetRecord'; key: string; date: string; note: string }
  | { type: 'meetEdit'; id: string; date?: string; note?: string }
  | { type: 'meetAdd'; lib: string; pkgs?: string[] }
  | { type: 'meetRemove'; id: string }
  | { type: 'meetSetPkgs'; key: string; pkgs: string[] }
  | { type: 'gateOverride'; pkg: number; gate: GateKey; reason: string }
  | { type: 'setGateRow'; pkg: number; gate: GateKey; row: string }
  /* REQ-070:三封在邮箱里发的邮件「已发」的勾选(流程执行用)。E1 = 某次会议(M1)上;E4 = 某份业务上;E5 = 第 3 轮修改记录上 */
  | { type: 'mailTick'; mail: 'E1' | 'E4' | 'E5'; on: boolean; meeting?: string; pkg?: number; id?: string }
  /* REQ-066:处理新版资料(change = 已经记下的那条;或 item + rec = 现在记一版并处理)、客户已回复、已出报价、作废延期记录 */
  | { type: 'matHandle'; change?: string; item?: string; cell?: string; rec?: Partial<ReceiptRecord>; pkg: number; stage: string; days: number; how: MatHow; cascade?: boolean }
  | { type: 'matReply'; change: string }
  | { type: 'matQuote'; change: string }
  | { type: 'voidDelay'; id: string; why: string }
  /* REQ-067:复杂度 + 负责 PM + 后备 PM 一起存(只有 PD / BD);reason = 「已带复杂项目」破例的原因 */
  | { type: 'setTeam'; complexity: Complexity; lead: string; backup?: string; reason?: string }
  | { type: 'restoreRisk'; key: string }
  | { type: 'editUpdate'; field: 'done' | 'nextNodes' | 'risks' | 'needDirector' | 'clientPending' | 'budget'; value: string }
  | { type: 'setDecision'; field: 'dDecision' | 'dStatus'; value: string }
  | { type: 'setRecord'; pkg: number; patch: Record<string, string>; fix?: { key: string; from: string; to: string } | 'ignore' }
  | { type: 'addServicePackage'; svc: string; patch: Record<string, string>; asNew?: boolean; label?: string }
  | { type: 'removeServicePackage'; pkg: number; reason?: string }   // REQ-079:原因必填
  | { type: 'setMaker'; pkg: number; maker: 'sz' | 'third'; name?: string }
  /* REQ-049 Job Record 4 栏表 */
  | { type: 'addJobRow'; svc: string; after?: string; values?: { item?: string; detail?: string; qty?: string; note?: string }; pk?: string }
  | { type: 'editJobRow'; id: string; field: 'item' | 'detail' | 'qty' | 'note' | 'svc'; value: string }
  | { type: 'removeJobRow'; id: string }
  | { type: 'pasteJobRows'; text: string; pk?: string }
  | { type: 'addCustomNode'; pkg: number; name: string; date: string; owner: string; atIdx?: number }
  | { type: 'toggleInvoiced' }
  /* REQ-045 */
  | { type: 'markInvoiced'; invoiceRef: string; issuedDate: string; dueDate?: string; note?: string }
  | { type: 'undoInvoice'; reason?: string };

export class PermissionError extends Error {}
export class ValidationError extends Error {}

/* Replace `from` with `to` in a project's ownership (and optionally task
   assignments and per-package owners). Returns true if anything changed. */
export function transferInProject(
  p: Project, by: string, from: string, to: string, includeTasks: boolean,
): boolean {
  let changed = false;
  if ((p.owners || []).includes(from)) {
    /* REQ-067:负责 PM = owners[0] —— 换人时接手人放在原来的位置,负责 PM 转给谁谁就是负责 PM */
    const next: string[] = [];
    for (const n of p.owners) { const m = n === from ? to : n; if (!next.includes(m)) next.push(m); }
    p.owners = next;
    changed = true;
  }
  /* REQ-067:后备 PM 也跟着转;转完后备和负责成了同一个人,后备清空(总览会提示补) */
  if (p.backupPm === from) { p.backupPm = to; changed = true; }
  if (p.backupPm && p.backupPm === (p.owners || [])[0]) delete p.backupPm;
  /* REQ-043: 工程师也是项目级指派 —— 人休假 / 离职时,这一栏不跟着走,项目
     就还挂在走掉的人名下,新来的人看不见它。 */
  if (p.engineer === from) { p.engineer = to; changed = true; }
  p.packages.forEach((pk) => {
    if (pk.owner === from) { pk.owner = to; changed = true; }
    if (includeTasks) {
      pk.schedule.forEach((r) => {
        if (r.assignee === from) { r.assignee = to; changed = true; }
      });
    }
  });
  if (changed) logIt(p, by, includeTasks ? 'proj.transferTasks' : 'proj.transfer', { from, to });
  return changed;
}

const svcName = (k: string) => SVC[k]?.label || k;

/* 操作日志 i18n:存 key + 参数,不存渲染好的句子 —— 存句子的话,写的时候是
   哪种语言,以后就永远是哪种语言。同时把中文那句渲染进 text,导出和老客户端
   还能读到一句人话。词条表在 lib/logmsg.ts。 */
/* REQ-048:日历写回阶段行。行的顺序 / 数量可能变 —— 「已处理」的风险是按行号记的(od:包:行),
   按行 id 对到新行号上,删掉的行那几条就不要了 */
function writeBack(p: Project, pi: number) {
  const pk = p.packages[pi];
  const oldIds = (pk.schedule || []).map((r) => r.id);
  applyCalendarToPackage(pk);
  const newIdx = new Map(pk.schedule.map((r, i) => [r.id, i] as const));
  if (p.dismissedRisks?.length) {
    p.dismissedRisks = p.dismissedRisks.flatMap((k) => {
      const m = /^(od|bl|fz):(\d+):(\d+)$/.exec(k);
      if (!m || Number(m[2]) !== pi) return [k];
      const id = oldIds[Number(m[3])];
      const ni = id ? newIdx.get(id) : undefined;
      return ni === undefined ? [] : [`${m[1]}:${pi}:${ni}`];
    });
  }
}

function logIt(p: Project, by: string, k: string, params?: LogParams) {
  p.log = p.log || [];
  p.log.unshift({ at: Date.now(), by, text: logZh(k, params), k, p: params });
  if (p.log.length > 200) p.log.length = 200;
}

/* ===== REQ-045 开 Invoice 自动归档 =====
   归档只是「不出现在工作视图」,开票 / 收款信息原样留着 —— 财务页按开票状态显示,
   不看 archived。 */
export function archiveForInvoice(p: Project, by: string, at = Date.now()) {
  /* 已经被 PD / BD 手动归档的(含没有原因的老归档)不改原因 —— 否则以后撤回开票会把它带出来 */
  if (p.archived) return;
  p.archived = true;
  p.archivedAt = at;
  p.archivedBy = by;
  p.archiveReason = 'invoiced';
}
/* 撤回开票时:只有「因开票自动归档」的才跟着取消;PD / BD 手动归档的不动 */
function unarchiveForInvoice(p: Project): boolean {
  if (!p.archived || p.archiveReason !== 'invoiced') return false;
  p.archived = false;
  delete p.archivedAt; delete p.archivedBy; delete p.archiveReason;
  return true;
}
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (s: string) => ISO_DAY.test(s) && !!parseISO(s) && isoDate(parseISO(s)!) === s;
/* 排期行上的日期:空 = 没填;否则必须是真实存在的 YYYY-MM-DD(写坏的日期会让日历换算出错) */
const schedDay = (v: unknown): string => {
  const s = String(v ?? '').trim();
  if (s && !validDay(s)) throw new ValidationError('日期格式不对(要 YYYY-MM-DD)');
  return s;
};

/* 0922 变更单:资料 patch 里如果有与项目同源的 key(Project detail / Client
   Contact / Handover Date),把它写到项目字段上并记一条日志,返回 true 表示
   这一格已经处理过、不要再往 record 里塞一份。权限沿用 setRecord 自己的
   canEdit —— 它比这几个字段各自的动作(canMeta / canEdit)只严不松。 */
function routeProjSourced(p: Project, u: Identity, key: string, value: unknown): boolean {
  const src = projSourceOf(key);
  if (!src) return false;
  /* REQ-051:这几格写的是别的模块的字段(项目名 / 交付日 / 客户联系人)—— 也要过那个模块的编辑权限 */
  needModule(u, src === 'name' ? 'projects' : src === 'delivery' ? 'schedule' : 'contacts');
  const r = applyProjField(p, src, String(value ?? ''));
  if (!r.ok) throw new ValidationError(r.error);
  if (r.log) logIt(p, u.name, r.log.k, r.log.p);
  return true;
}

function getRow(p: Project, pkg: number, idx: number) {
  const pk = p.packages[pkg];
  if (!pk) throw new ValidationError('无效的服务包');
  const r = pk.schedule[idx];
  if (!r) throw new ValidationError('无效的排期行');
  return { pk, r };
}
/* REQ-044: 清单项按 id 找(筛选之后序号会错位)。旧页面还发 pkg/gi/ii 的,提示刷新 */
function getItem(p: Project, id: unknown) {
  if (typeof id !== 'string' || !id) throw new ValidationError('信息清单已改为各业务共用一张,请刷新页面后再操作');
  const hit = findClItem(p, id);
  if (!hit) throw new ValidationError('找不到这个信息项(可能刚被别人移除),请刷新');
  return hit;
}
/* REQ-050: 这次动作改哪一格(不分格的项就是项本身);改完行上的老字段跟第一格 */
function cellTarget(it: ChecklistItem, cell: unknown) {
  try { return targetOf(it, typeof cell === 'string' && cell ? cell : undefined); }
  catch (e) { throw new ValidationError(e instanceof Error ? e.message : '请刷新页面后再改'); }
}
const cellName = (p: Project, it: ChecklistItem, cell?: string) => (it.cells && cell ? `${it.zh} · ${cellLabel(p, cell)}` : it.zh);
/* REQ-066:资料超过约定日期才收到 → 自动记一条「资料逾期」(0 天) */
function lateCheck(p: Project, by: string, it: ChecklistItem, cell: string | undefined, before: { status: ChecklistStatus; date: string }, t: ClFields) {
  const rec = noteLate(p, it, cell, before, { status: t.status, date: t.date }, by, Date.now());
  if (rec) logIt(p, by, 'delay.late', { item: cellName(p, it, cell), days: rec.lateDays });
}
/* REQ-042 追加一条收料记录(REQ-066 的「收到新版本」也走这里)。
   原来是「已确认」、这条又是最新的一版 → 返回新记下的待处理新版本 */
function pushReceipt(p: Project, by: string, it: ChecklistItem, cell: string | undefined, raw: Partial<ReceiptRecord> | undefined): MatChange | null {
  const t = cellTarget(it, cell);
  if (!Array.isArray(t.receipts)) t.receipts = [];
  if (t.receipts.length >= 60) throw new ValidationError('一个信息项最多 60 条收料记录');
  const before = { status: t.status, date: t.date };
  const fresh = cleanReceipt(raw || {}, by);
  /* 接收人默认就是录的人(多数时候是同一个),留个默认免得每条都要手填;
     想改在表单里改,编辑时清空就是真清空,服务端不再回填。 */
  if (!fresh.receivedBy) fresh.receivedBy = by;
  t.receipts = sortReceipts([fresh, ...t.receipts]);
  syncFromLatest(t);
  t.updatedAt = Date.now();
  mirrorRow(it);
  logIt(p, by, raw?.fileName ? 'cl.receiptAddFile' : 'cl.receiptAdd',
    { item: cellName(p, it, cell), file: raw?.fileName ? String(raw.fileName).slice(0, 60) : undefined });
  lateCheck(p, by, it, cell, before, t);
  const made = noteNewVersion(p, it, cell, t, before.status, fresh.id, by, Date.now());
  if (made) logIt(p, by, 'mat.new', { item: cellName(p, it, cell), version: made.ver });
  return made;
}
/* 模板里写明的范围(PD 在模板管理里设的)—— 规整分格时用 */
const tplNamesOf = (p: Project, tplForSvc?: (svc: string) => Template) =>
  tplForSvc ? tplNamesFrom(Object.fromEntries(projectSvcs(p).map((s) => [s, tplForSvc(s)]))) : undefined;
/* 行上改状态(REQ-042:= 改 Latest 那条;REQ-066:过了约定日期才收到记一条资料逾期)。
   REQ-103:表格里改一格、从 Excel 粘贴都走这里,规则只有这一份 */
function clSetStatus(p: Project, by: string, it: ChecklistItem, cell: string | undefined, value: ChecklistStatus, log: boolean) {
  const t = cellTarget(it, cell);
  const was = t.status;
  const before = { status: t.status, date: t.date };
  t.status = value;
  syncToLatest(t, by);
  t.updatedAt = Date.now();
  mirrorRow(it);
  if (log) logIt(p, by, 'cl.status', { item: cellName(p, it, cell), clFrom: was, clTo: value });
  lateCheck(p, by, it, cell, before, t);
}
/* 行上改一栏文字:日期 / 备注 / 名字 / 负责人 / 收到内容 */
function clEditField(p: Project, by: string, it: ChecklistItem, cell: string | undefined, field: string, value: unknown) {
  if (!['date', 'remark', 'zh', 'en', 'owner', 'received'].includes(field)) throw new ValidationError('无效的栏位');
  /* 名字是整行的;状态 / 内容 / 备注 / 负责人 / 日期是哪一格的(REQ-050) */
  const t: Record<string, unknown> & ClFields = field === 'zh' || field === 'en' ? (it as never) : (cellTarget(it, cell) as never);
  const was = t[field];
  const before066 = { status: (t as unknown as ClFields).status, date: (t as unknown as ClFields).date };
  t[field] = String(value ?? '').slice(0, field === 'remark' ? 4000 : 500);
  /* REQ-013: filling in "received content / file name" auto-advances the
     item to Received and stamps today's date — but only from Pending and
     only when the field was previously empty, so a manual Status/Date
     always wins and editing a remark never changes the status. */
  if (field === 'received' && !String(was || '').trim() && String(value || '').trim()) {
    if (t.status === 'pending') t.status = 'received';
    if (!t.date) t.date = isoDate(new Date());
  }
  /* REQ-042: 行上直接改「收到内容 / 日期」时,把改动落到 Latest ——
     否则行上写着已收到、展开记录却是空的,两套表示会分叉。
     备注不在其列:清单项备注是对外的,记录备注是内部的,两者不互通。 */
  if (field === 'received' || field === 'date') syncToLatest(t, by);
  t.updatedAt = Date.now();
  mirrorRow(it);
  if (field === 'received') lateCheck(p, by, it, cell, before066, t as unknown as ClFields);   // REQ-066
}
/* REQ-103:Latest Info 的图片 —— 大小、格式、张数和参考图同一套限制 */
const IMG_RE_103 = /^data:image\/(jpeg|png|webp);base64,/;
function infoShotsOf(t: ClFields): string[] {
  if (!Array.isArray(t.infoShots)) t.infoShots = [];
  return t.infoShots;
}
function getGroup(p: Project, gi: unknown) {
  const g = typeof gi === 'number' ? clGroups(p)[gi] : undefined;
  if (!g) throw new ValidationError('无效的清单栏目');
  return g;
}
/* 只收项目里有的服务;一个都不剩就报错 */
function pickSvcs(p: Project, list: unknown, fallback: string[]): string[] {
  const have = projectSvcs(p);
  const out = Array.isArray(list) ? [...new Set(list.map(String))].filter((s) => have.includes(s)) : fallback;
  if (!out.length) throw new ValidationError('至少选一个适用的服务');
  return out;
}
const svcsText = (svcs: string[]) => svcs.map((s) => SVC[s]?.label || s).join('、');

/* REQ-062:派项目限制。拦就抛错(带原因);只提醒的话收进 ctx.warns,接口带回页面 */
function gateOwnerIn(ctx: ActionCtx, p: Project, name: string) {
  if (!ctx.gate) return;
  const r = ctx.gate.checkOwner(p, name);
  if (r.block) throw new ValidationError(r.block);
  if (r.warns.length) (ctx.warns ||= []).push(...r.warns);
  p.capCheckAt = Date.now();   // 上线后有过新指派:之后在项目上提醒「某业务还没有到可协助的负责 PM」
}

/* ---- REQ-063 修改记录 ---- */
const MAX_REVS = 300;
function revPkg(p: Project, pkg: unknown) {
  const pk = typeof pkg === 'number' ? p.packages[pkg] : undefined;
  if (!pk) throw new ValidationError('无效的服务包 / Invalid service package');
  return pk;
}
function getRev(p: Project, pkg: unknown, id: unknown) {
  const pk = revPkg(p, pkg);
  const r = revsOf(pk).find((x) => x.id === id);
  if (!r) throw new ValidationError('找不到这一轮修改(可能刚被别人删了),请刷新 / Revision not found — refresh the page');
  return { pk, r };
}
const revSrcOf = (v: unknown): RevSrc => {
  if (v === 'client' || v === 'internal') return v;
  throw new ValidationError('来源只能是「客户」或「内部」 / Source must be client or internal');
};
const revDateOf = (v: unknown): string => {
  const s = String(v ?? '').trim();
  if (!validDay(s)) throw new ValidationError('日期格式不对(要 YYYY-MM-DD) / Date must be YYYY-MM-DD');
  return s;
};
const revTextOf = (v: unknown, what: [string, string], max: number): string => {
  const s = String(v ?? '').trim();
  if (!s) throw new ValidationError(`${what[0]}不能为空 / ${what[1]} is required`);
  return s.slice(0, max);
};
const REV_DENY = '只有 PD / BD 和项目负责 PM 能记修改 / Only PD / BD and the project PM can record revisions';

/* ---- REQ-065 一轮一条 ---- */
const roundRules = (ctx: ActionCtx) => ctx.round || DEFAULT_ROUND_RULES;
const LATE_MSG = '这一轮已发客户确认,不能再加意见;再来的意见请记到下一轮 / This round has been sent for confirmation — record further comments in the next round';
function getRound(u: Identity, p: Project, pkg: unknown, id: unknown) {
  const { pk, r } = getRev(p, pkg, id);
  if (!isRound(r)) throw new ValidationError('这是一条旧记录,不是按轮记的 / This is an earlier record, not a round');
  if (!canRecordRev(u, p)) throw new PermissionError(REV_DENY);
  return { pk, r };
}
const roundSrc = (r: Revision, src: unknown) => {
  const s = sourcesOf(r).find((x) => x.id === src);
  if (!s) throw new ValidationError('这一轮没有这个来源,请刷新 / This round has no such source — refresh');
  return s;
};
const roundTime = (v: unknown, rules: RoundRules): string => {
  const s = String(v ?? '').trim() || rules.dueTime;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw new ValidationError('截止时间格式不对(如 15:00) / Cut-off time must look like 15:00');
  return s;
};
/* 这个来源的那一段;没有就建一段空的 */
function partOf(r: Revision, src: string) {
  r.parts = partsOf(r);
  let part = r.parts.find((x) => x.src === src);
  if (!part) { part = { src, text: '', date: '' }; r.parts.push(part); }
  return part;
}

/* ---- REQ-064 交接会议 ---- */
const meetRules = (ctx: ActionCtx) => ctx.meet?.rules || DEFAULT_MEETING_RULES;
const MEET_DENY = '只有 PD / BD、负责 PM 能记会议(M1 还有 Sales) / Only PD / BD and the lead PM can record meetings (plus Sales for M1)';
const MEET_DONE = '这次会议已经记录,只读;要改请找 PD / BD / This meeting is already recorded and read-only; ask PD / BD to change it';
/* 找到这次会议,先看这个人能不能动它;还没存过的(只是按规则排出来的卡)这时候才存下来 —— 被拒的操作不留下任何东西 */
function meetOf(p: Project, ctx: ActionCtx, key: unknown, u: Identity) {
  const s = typeof key === 'string' ? findSession(p, meetRules(ctx), key) : null;
  if (!s) throw new ValidationError('找不到这次会议(可能刚被别人改过),请刷新 / Meeting not found — refresh the page');
  if (!canRecordMeeting(u, p, s.kind)) throw new PermissionError(MEET_DENY);
  if (s.stored?.done) throw new ValidationError(MEET_DONE);
  let m = s.stored;
  if (!m) {
    m = { id: 'mt' + newId(), kind: s.kind, pkgs: s.pkgs.map((x) => x.pk.id!), ticks: [], own: [] };
    (p.meetings ||= []).push(m);
  }
  return { s, m };
}
const svcTitle = (pk: { svc: string; label?: string }) => (SVC[pk.svc]?.label || pk.svc) + (pk.label ? ` · ${pk.label}` : '');
/* 阶段要标为「进行中 / 已完成」:上线后新建的项目,对应的会议没记录就拦(PD / BD 也一样,要破例开工) */
function gateStart(ctx: ActionCtx, p: Project, pk: Project['packages'][number], idx: number, from: string, to: string) {
  if (!ctx.meet || !isStarting(from, to) || !gateEnforced(p, pk, ctx.meet.since)) return;
  const miss = missingMeetings(p, pk, idx, ctx.meet.rules);
  if (miss.length) throw new ValidationError(BLOCK_MSG(miss));
}

/* REQ-051:权限表里这个模块的编辑权限 */
function needModule(u: Identity, mod: PermModule) {
  if (canEditModule(u, mod)) return;
  const m = PERM_MODULES.find((x) => x.key === mod)!;
  throw new PermissionError(`你的角色没有「${m.zh}」的编辑权限 / Your role can't edit "${m.en}"`);
}

/* REQ-067:排期这一块(排期、日历、交接会议所在的页面)后备 PM 也能改 */
const canSched = (u: Identity, p: Project) => canEdit(u, p) || backupEdits(u, p);

/* REQ-067:指派检查(setTeam 和新建项目共用)。红的抛 400;黄的没写原因抛 400;只提醒的放进 warns */
export function runTeamChecks(ctx: ActionCtx, p: Project, complexity: unknown, lead: string, backup: string, reason: string) {
  const T = ctx.team;
  const who = (n: string): Person | null => {
    if (!n) return null;
    const x = T ? T.person(n) : { name: n, role: '', pmLevel: '', levels: {} };
    if (!x) throw new ValidationError(`找不到「${n}」这个账号 / No account named “${n}”`);
    return x;
  };
  const L = who(lead), B = who(backup);
  const load = T && lead ? T.load(lead, p.id) : { complex: 0, total: 0, backup: 0 };
  const max = maxComplexFor(T ? T.rules() : DEFAULT_TEAM_RULES, L?.pmLevel || '');
  const checks = teamChecks({ complexity: complexity as string, lead: L, backup: B, svcs: (p.packages || []).map((k) => k.svc), gate: T ? T.gate() : false, leadComplex: load.complex, maxComplex: max });
  const red = blocking(checks);
  if (red.length) throw new ValidationError(red.map((c) => `${c.zh} / ${c.en}`).join('\n'));
  if (needsReason(checks) && !reason) throw new ValidationError(`${checks.find((c) => c.tone === 'yellow')!.zh}请写破例原因。 / ${checks.find((c) => c.tone === 'yellow')!.en} Write the reason.`);
  for (const c of checks) if (c.tone === 'note') ctx.warns?.push(c.zh);
  return { checks, load, max };
}
/* 把一组人放进项目(复杂度、负责 PM 排第一、后备 PM、破例记录) */
function putTeam(p: Project, by: string, complexity: Complexity, lead: string, backup: string, reason: string, r: { checks: ReturnType<typeof teamChecks>; load: { complex: number }; max: number }) {
  p.complexity = complexity;
  const owners = (p.owners || []).filter((n) => n !== lead);
  const fresh = !(p.owners || []).includes(lead);
  p.owners = [lead, ...owners];
  if (fresh) p.capCheckAt = Date.now();   // REQ-062:有过新指派
  if (backup) p.backupPm = backup; else delete p.backupPm;
  if (needsReason(r.checks)) p.teamOverrides = [...(p.teamOverrides || []), { at: Date.now(), by, kind: 'complexLoad', who: lead, n: r.load.complex, max: r.max, reason: reason.slice(0, 300) }];
}

/* REQ-070:阶段的状态变了 —— 记下第一次开始、做完的时间(闸门准时率、E4 按时发出要用);状态改回去就清掉 */
function stampRow(r: ScheduleRow, was: string) {
  const started = r.status === 'wip' || r.status === 'done';
  if (started) { if (!r.startAt) r.startAt = Date.now(); } else delete r.startAt;
  if (r.status === 'done') { if (was !== 'done' || !r.doneAt) r.doneAt = Date.now(); } else delete r.doneAt;
}

/* Mutates p in place. Throws PermissionError / ValidationError. */
/* REQ-054:售前记录上不能做的动作(按钮也藏起来,这里是后端那一道) */
const APPROACH_BLOCKED = new Set<string>([
  'addOwner', 'setEngineer', 'transferProject', 'addTrainee', 'setTeam',
  'submitHandover', 'editHandover', 'acceptHandover', 'submitCompletion', 'decideCompletion', 'salesVerify', 'raiseVariation',
  'toggleInvoiced', 'markInvoiced', 'undoInvoice', 'editFinance', 'setInvoiceStatus', 'setPaymentStatus', 'setPaymentRisk',
  'setArchived',
  /* REQ-064:售前记录还没接单,没有交接会议 */
  'meetTick', 'meetAddAgenda', 'meetRemoveAgenda', 'meetRecord', 'meetEdit', 'meetAdd', 'meetRemove', 'meetSetPkgs', 'gateOverride', 'setGateRow',
  'mailTick',
]);

export function applyAction(u: Identity, p: Project, a: ProjectAction, ctx: ActionCtx = {}): void {
  const { tplForSvc } = ctx;
  const top102 = p.log?.[0];   // REQ-102:这次动作之前最新的一条动态(锁定数量的那条动态排在这次动作自己的记录下面)
  /* REQ-051: 先过权限表(模块级),再走下面每个动作各自的业务规则 */
  const mod = Object.prototype.hasOwnProperty.call(ACTION_MODULE, a.type) ? ACTION_MODULE[a.type] : undefined;   // 「constructor」之类的名字不能查到原型上
  if (mod) needModule(u, mod);
  /* REQ-054:已关闭的售前记录(未成交 / 已并入)只读;开着的售前记录不能指派 PM、走交接 / 完工 / 开票 / 收款 —— 先转为正式项目 */
  if (isClosedApproach(p)) throw new ValidationError(APPROACH_CLOSED_MSG);
  if (isApproach(p) && APPROACH_BLOCKED.has(a.type)) throw new ValidationError(APPROACH_BLOCK_MSG);
  /* REQ-057:进了「开票 / 收尾」,PM / Engineer 这边只读(下面各动作的 canEdit / canRowEdit 也会拦,
     这里先拦一道,给一句说得清楚的话)。Sales / Finance / PD / BD 照常。 */
  if (pmLocked(u, p)) throw new PermissionError(PM_CLOSED_MSG);
  /* REQ-066:已经开始、还没记过原计划的业务(上线前就在做的项目),在这次改动之前先把现在的排期记成原计划 */
  lockBaselines(p, u.name, Date.now(), 'golive');
  switch (a.type) {
    case 'toggleDone': {
      const { pk, r } = getRow(p, a.pkg, a.idx);
      if (!canRowEdit(u, p, r)) throw new PermissionError('无编辑权限');
      const was = r.status;
      gateStart(ctx, p, pk, a.idx, was, was === 'done' ? 'todo' : 'done');   // REQ-064
      r.status = r.status === 'done' ? 'todo' : 'done';
      stampRow(r, was);   // REQ-070
      logIt(p, u.name, 'sched.statusSvc', { svc: pk.svc, task: r.task, from: was, to: r.status });
      break;
    }
    case 'cycleStatus': {
      const { pk, r } = getRow(p, a.pkg, a.idx);
      if (!canRowEdit(u, p, r)) throw new PermissionError('无编辑权限');
      const o: ScheduleStatus[] = ['todo', 'wip', 'done', 'block'];
      const was = r.status;
      gateStart(ctx, p, pk, a.idx, was, o[(o.indexOf(r.status) + 1) % o.length]);   // REQ-064
      r.status = o[(o.indexOf(r.status) + 1) % o.length];
      stampRow(r, was);   // REQ-070
      logIt(p, u.name, 'sched.status', { task: r.task, from: was, to: r.status });
      break;
    }
    case 'setRowStatus': {
      const { pk, r } = getRow(p, a.pkg, a.idx);
      if (!canRowEdit(u, p, r)) throw new PermissionError('无编辑权限');
      const was = r.status;
      if (!['todo', 'wip', 'done', 'block'].includes(a.status)) throw new ValidationError('无效的状态');
      gateStart(ctx, p, pk, a.idx, was, a.status);   // REQ-064
      r.status = a.status;
      stampRow(r, was);   // REQ-070
      logIt(p, u.name, 'sched.status', { task: r.task, from: was, to: r.status });
      break;
    }
    case 'editSched': {
      const { r } = getRow(p, a.pkg, a.idx);
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      (r as any)[a.field] = a.field === 's' || a.field === 'e' ? schedDay(a.value) : a.value;
      if (a.field === 's' || a.field === 'e') logIt(p, u.name, 'sched.date', { task: r.task, field: a.field, value: a.value });
      break;
    }
    case 'editSchedNum': {
      const { r } = getRow(p, a.pkg, a.idx);
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      r.weeks = Number(a.value) || 0;
      break;
    }
    case 'addRow': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      pk.schedule.push({
        no: String(pk.schedule.length), phase: '新阶段', task: '新阶段', taskEn: 'New phase',
        owner: '', assignee: '', weeks: 1, typical: '—', gate: '', freeze: false,
        status: 'todo', note: '', s: '', e: '',
      });
      logIt(p, u.name, 'sched.addRow');
      break;
    }
    case 'removeRow': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const { pk, r } = getRow(p, a.pkg, a.idx);
      logIt(p, u.name, 'sched.removeRow', { task: r.task });
      pk.schedule.splice(a.idx, 1);
      break;
    }
    case 'moveRow': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const { pk } = getRow(p, a.pkg, a.idx);
      const j = a.idx + (a.dir === 1 ? 1 : -1);
      if (j < 0 || j >= pk.schedule.length) break; // at an edge, no-op
      const arr = pk.schedule;
      [arr[a.idx], arr[j]] = [arr[j], arr[a.idx]];
      logIt(p, u.name, 'sched.reorder');
      break;
    }
    case 'reorderRow': {
      // REQ-002: drag-to-reorder — move a phase from one index to another
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      const n = pk.schedule.length;
      if (a.from < 0 || a.from >= n || a.to < 0 || a.to >= n || a.from === a.to) break;
      const arr = pk.schedule;
      const [moved] = arr.splice(a.from, 1);
      arr.splice(a.to, 0, moved);
      logIt(p, u.name, 'sched.reorderDrag', { task: moved.task });
      break;
    }
    case 'setClStatus': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      clSetStatus(p, u.name, it, a.cell, a.value, true);
      break;
    }
    /* ===== REQ-042: 每个信息项的多条收料记录 =====
       追加不覆盖:收到 v02 是新增一条,v01 留在历史里。
       每次动完都把 Latest 同步回 item 的老字段(status/date/received/remark)——
       导出、KPI、进度统计读的都还是那几个字段,这样它们一行都不用改。 */
    case 'addReceipt': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      pushReceipt(p, u.name, it, a.cell, a.rec);
      break;
    }
    case 'editReceipt': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell);
      const list = t.receipts || [];
      const cur = list.find((r) => r.id === a.id);
      if (!cur) throw new ValidationError('找不到这条收料记录');
      /* 保留原 id 与首次录入人,改的是内容 */
      const next = { ...cleanReceipt(a.rec || {}, cur.by || u.name, cur.id), at: cur.at || Date.now() };
      t.receipts = sortReceipts(list.map((r) => (r.id === a.id ? next : r)));
      syncFromLatest(t);
      t.updatedAt = Date.now();
      mirrorRow(it);
      logIt(p, u.name, 'cl.receiptEdit', { item: cellName(p, it, a.cell) });
      break;
    }
    case 'removeReceipt': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell);
      const list = t.receipts || [];
      if (!list.some((r) => r.id === a.id)) throw new ValidationError('找不到这条收料记录');
      t.receipts = list.filter((r) => r.id !== a.id);
      dropChangeOfReceipt(p, a.id);   // REQ-066:这一版是记错的 → 还没处理的「新版本」跟着撤掉
      /* 全删光了就把老字段退回未收到,不要留一个「已收到」却查无记录的状态 */
      if (t.receipts.length) syncFromLatest(t);
      else { t.status = 'pending'; t.date = ''; t.received = ''; }
      t.updatedAt = Date.now();
      mirrorRow(it);
      logIt(p, u.name, 'cl.receiptRemove', { item: cellName(p, it, a.cell) });
      break;
    }
    case 'editCl': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      clEditField(p, u.name, it, a.cell, a.field, a.value);
      break;
    }
    /* REQ-028: 改项目名。权限沿用 canMeta —— PD/BD/Sales/PM 可改,viewer 只读。
       项目名是各处的显示主键(列表、登记表、导出、日志),所以只做最基本的
       非空与长度校验,不去动名字里自带的编号(140- 之类由用户自己写)。 */
    case 'renameProject': {
      if (!canMeta(u, p)) throw new PermissionError('无修改项目名的权限');
      const name = String(a.name || '').trim().slice(0, 120);
      if (!name) throw new ValidationError('项目名不能为空');
      if (name === p.name) break;
      const was = p.name;
      p.name = name;
      logIt(p, u.name, 'proj.rename', { from: was, to: name });
      break;
    }
    /* REQ-031: 报价单号。非必填、纯文本,不做唯一性校验也不接外部报价系统 —— 
       它现在只是个便于对账检索的记录字段。 */
    case 'setQuotationNo': {
      if (!canMeta(u, p)) throw new PermissionError('无修改报价号的权限');
      const v = String(a.value || '').trim().slice(0, 60);
      if (v === (p.quotationNo || '')) break;
      p.quotationNo = v;
      logIt(p, u.name, 'proj.quotationNo', { value: v });
      break;
    }
    /* REQ-039: Job Record 顶上那张「同步自项目创建」的表保留只读,但表里每一项
       都得在别处改得动 —— 客户名以前只能在建项目时填,建完就锁死了。 */
    case 'setClient': {
      if (!canMeta(u, p)) throw new PermissionError('无修改客户的权限');
      const v = String(a.value || '').trim().slice(0, 120);
      if (v === (p.client || '')) break;
      const was = p.client;
      p.client = v;
      logIt(p, u.name, 'proj.client', { from: was, to: v });
      break;
    }
    case 'renameGroup': {
      // REQ-014: rename a checklist category
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const g = getGroup(p, a.gi);
      const name = String(a.name || '').slice(0, 120).trim();
      if (!name) throw new ValidationError('分类名不能为空');
      const old = g.group;
      g.group = name;
      if (a.nameEn !== undefined) g.groupEn = String(a.nameEn).slice(0, 120);
      logIt(p, u.name, 'cl.renameGroup', { from: old, to: name });
      break;
    }
    case 'removeGroup': {
      /* REQ-014: delete a checklist category. REQ-044: 分类里的项先进「已移除的项」(可恢复),
         整张清单各业务共用,不能一点就把别的业务也要的资料删没 */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const g = getGroup(p, a.gi);
      const gi = clGroups(p).indexOf(g);
      for (let ii = g.items.length - 1; ii >= 0; ii--) moveToRemoved(p, gi, ii, u.name, 'group');
      p.checklist = clGroups(p).filter((x) => x !== g);
      logIt(p, u.name, 'cl.removeGroup', { group: g.group });
      break;
    }
    case 'setNoCategories': {
      // REQ-014: flat mode — no fixed categories. REQ-044: 项目级开关
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      p.noCategories = !!a.value;
      logIt(p, u.name, p.noCategories ? 'cl.flat' : 'cl.grouped');
      break;
    }
    case 'toggleHighlight': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell);
      t.highlight = !t.highlight;
      t.updatedAt = Date.now();
      mirrorRow(it);
      break;
    }
    case 'addItem': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const g = getGroup(p, a.gi);
      /* REQ-044: 新项挂哪些服务 —— 界面默认 = 当前标签;「全部」下默认全部服务 */
      const svcs = pickSvcs(p, a.svcs, projectSvcs(p));
      /* B3: add one or more preset items chosen from the default library,
         or a single blank item when none are supplied */
      const toAdd = (a.items && a.items.length ? a.items : [{ zh: '新信息项', en: 'New item' }])
        .map((x) => ({ zh: String(x.zh || '').slice(0, 200), en: String(x.en || '').slice(0, 200) }))
        .filter((x) => x.zh || x.en);
      if (!toAdd.length) toAdd.push({ zh: '新信息项', en: 'New item' });
      for (const x of toAdd) g.items.push({ id: newId(), zh: x.zh, en: x.en, status: 'pending', date: '', remark: '', owner: '', shots: [], receipts: [], svcs: [...svcs] });
      syncCells(p, { by: u.name, tplNames: tplNamesOf(p, tplForSvc) });   // REQ-050:规格项在两份以上的业务里直接分格
      break;
    }
    case 'removeItem': {
      /* REQ-044: 不直接删,进「已移除的项」—— 这一项可能别的业务也在用 */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { gi, ii, it } = getItem(p, a.item);
      moveToRemoved(p, gi, ii, u.name, 'item');
      logIt(p, u.name, 'cl.removeItem', { item: it.zh });
      break;
    }
    case 'moveItem': {
      /* 和筛选后看到的上 / 下一项换位置(中间被筛掉的不动) */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { g, ii } = getItem(p, a.item);
      const scope = String(a.scope || ALL);
      const step = a.dir === 1 ? 1 : -1;
      let j = ii + step;
      while (j >= 0 && j < g.items.length && !inScope(g.items[j], scope)) j += step;
      if (j < 0 || j >= g.items.length) break; // at an edge, no-op
      [g.items[ii], g.items[j]] = [g.items[j], g.items[ii]];
      break;
    }
    case 'reorderItem': {
      /* REQ-012: drag-to-reorder checklist items inside a category. The array
         order IS the persisted order (same as the schedule), so there's no
         second `order` field to drift out of sync. REQ-044: 按 id 指定拖哪一项、放到哪一项的位置 */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const from = getItem(p, a.item), to = getItem(p, a.to);
      if (from.g !== to.g || from.ii === to.ii) break;
      const [moved] = from.g.items.splice(from.ii, 1);
      from.g.items.splice(to.ii, 0, moved);
      break;
    }
    case 'addGroup': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const svcs = pickSvcs(p, a.svcs, projectSvcs(p));
      if (!p.checklist) p.checklist = [];
      p.checklist.push({
        group: String(a.name || '').slice(0, 120).trim() || '特殊需求', groupEn: 'Custom', color: '#607080',
        items: [{ id: newId(), zh: '新信息项', en: 'New item', status: 'pending', date: '', remark: '', owner: '', shots: [], receipts: [], svcs }],
      });
      break;
    }
    case 'resetChecklist': {
      /* 用默认模板恢复 —— REQ-044: 作用于当前标签对应的服务(「全部」= 整张清单)。
         被换掉的项进「已移除的项」(可恢复);同名的共用项保留内容,只是重新挂上标签 */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const scope = String(a.scope || ALL);
      const svcs = scope === ALL ? projectSvcs(p) : pickSvcs(p, [scope], []);
      const tplGroups = svcs.map((svc) => ({ svc, groups: buildPackage(svc, '', tplForSvc?.(svc)).checklist || [] }));
      if (scope === ALL) {
        replaceSection(p, ALL, [], () => [], { by: u.name, reason: 'reset' });
        tplGroups.forEach(({ svc, groups }) => mergeIntoProject(p, groups, () => [svc]));
      } else {
        replaceSection(p, scope, tplGroups[0].groups, () => [scope], { by: u.name, reason: 'reset' });
      }
      syncCells(p, { by: u.name, tplNames: tplNamesOf(p, tplForSvc) });
      logIt(p, u.name, 'cl.resetScope', { scope: scope === ALL ? '全部' : svcsText([scope]) });
      break;
    }
    case 'setItemSvcs': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      it.svcs = pickSvcs(p, a.svcs, []);
      it.updatedAt = Date.now();
      syncCells(p, { by: u.name, tplNames: tplNamesOf(p, tplForSvc) });   // REQ-050:单独填的项少了 / 多了业务,格跟着变
      logIt(p, u.name, 'cl.svcs', { item: it.zh, svcs: svcsText(it.svcs) });
      break;
    }
    case 'setClMode': {
      /* REQ-050: 同步 / 单独填。改回同步要选以哪一格为准,其余格原样进这一项的修改记录 */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      if (a.mode !== 'sync' && a.mode !== 'sep') throw new ValidationError('无效的填法');
      try { setMode(p, it, a.mode, { by: u.name, from: a.from, newId }); }
      catch (e) { throw new ValidationError(e instanceof Error ? e.message : '切换失败'); }
      it.updatedAt = Date.now();
      logIt(p, u.name, a.mode === 'sep' ? 'cl.modeSep' : 'cl.modeSync', { item: it.zh, svc: a.mode === 'sync' && a.from ? svcsText([a.from]) : svcsText(it.svcs || []) });
      break;
    }
    case 'setIncludeInterior': {
      /* REQ-058:清单页的「包含室内部分」开关。关掉只是不显示 / 不计数 / 不导出,状态和收料记录都留着 */
      if (!canEdit(u, p) || !(isFull(u) || u.role === 'pm')) throw new PermissionError('仅 PM / PD / BD 可以打开或关掉室内部分 / Only PM / PD / BD can turn the interior part on or off');
      const v = !!a.value;
      if (!!p.includeInterior === v) break;
      if (v) p.includeInterior = true; else delete p.includeInterior;
      logIt(p, u.name, v ? 'cl.interiorOn' : 'cl.interiorOff', {});
      break;
    }
    case 'restoreClItem': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const idx = (p.checklistRemoved || []).findIndex((r) => r.item.id === a.item);
      const it = idx >= 0 ? restoreRemoved(p, idx, String(a.scope || ALL)) : null;
      if (!it) throw new ValidationError('找不到这一项(可能已经恢复过了)');
      syncCells(p, { by: u.name, tplNames: tplNamesOf(p, tplForSvc) });
      logIt(p, u.name, 'cl.restore', { item: it.zh });
      break;
    }
    case 'attachShot': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(a.data)) throw new ValidationError('无效的图片数据');
      if (a.data.length > 800_000) throw new ValidationError('图片过大,请压缩后上传');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell) as ClFields & { shot?: string };
      if (!Array.isArray(t.shots)) t.shots = t.shot ? [t.shot] : [];
      if (t.shots.length >= 8) throw new ValidationError('每项最多 8 张图片');
      t.shots.push(a.data);
      t.shot = undefined;
      t.updatedAt = Date.now();
      if (!t.date) t.date = isoDate(new Date());
      if (t.status === 'pending') t.status = 'received';
      mirrorRow(it);
      logIt(p, u.name, 'cl.shot', { item: cellName(p, it, a.cell) });
      break;
    }
    case 'removeShot': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell) as ClFields & { shot?: string };
      if (!Array.isArray(t.shots)) t.shots = t.shot ? [t.shot] : [];
      if (typeof a.shotIdx === 'number' && a.shotIdx >= 0 && a.shotIdx < t.shots.length) t.shots.splice(a.shotIdx, 1);
      else t.shots = []; // no index → clear all (back-compat)
      t.shot = undefined;
      t.updatedAt = Date.now();
      mirrorRow(it);
      break;
    }
    /* ===== REQ-103 ===== */
    case 'attachInfoShot': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限 / No permission to edit');
      if (typeof a.data !== 'string' || !IMG_RE_103.test(a.data)) throw new ValidationError('无效的图片数据 / Invalid image data');
      if (a.data.length > 800_000) throw new ValidationError('图片过大,请压缩后上传 / The image is too large');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell);
      if ((t.infoShots || []).length >= 8) throw new ValidationError('每一格最多 8 张图片 / At most 8 images per cell');
      infoShotsOf(t).push(a.data);
      t.updatedAt = Date.now();
      mirrorRow(it);
      logIt(p, u.name, 'cl.infoShot', { item: cellName(p, it, a.cell) });
      break;
    }
    case 'removeInfoShot': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限 / No permission to edit');
      const { it } = getItem(p, a.item);
      const t = cellTarget(it, a.cell);
      const list = t.infoShots || [];
      if (typeof a.idx !== 'number' || !Number.isInteger(a.idx) || a.idx < 0 || a.idx >= list.length) throw new ValidationError('找不到这张图片(可能刚被别人删了),请刷新 / Image not found — please refresh');
      list.splice(a.idx, 1);
      if (!list.length) delete t.infoShots;
      t.updatedAt = Date.now();
      mirrorRow(it);
      logIt(p, u.name, 'cl.infoShotRemove', { item: cellName(p, it, a.cell) });
      break;
    }
    case 'pasteCl': {
      /* 从 Excel 粘贴:页面算好「改哪些格、新加哪几行」,这里整份校验后一次写入(有一格不对就全部不写)。
         每一格走的是和手填一样的规则;同一行里先填内容、再填状态和日期 —— 手动给的状态 / 日期优先 */
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限 / No permission to edit');
      const edits = Array.isArray(a.edits) ? a.edits : [];
      const adds = Array.isArray(a.adds) ? a.adds : [];
      if (!edits.length && !adds.length) throw new ValidationError('没有要填的内容 / Nothing to paste');
      if (edits.length > PASTE_MAX_ROWS_103 * 8 || adds.length > PASTE_MAX_ROWS_103) throw new ValidationError(`一次最多粘贴 ${PASTE_MAX_ROWS_103} 行 / At most ${PASTE_MAX_ROWS_103} rows per paste`);
      const FIELDS = ['zh', 'en', 'status', 'received', 'date', 'remark', 'owner'];
      const ORDER = ['zh', 'en', 'received', 'status', 'date', 'remark', 'owner'];
      const badDate = (v: unknown) => typeof v !== 'string' || (v !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(v));
      const checkValue = (field: string, value: unknown) => {
        if (!FIELDS.includes(field) || typeof value !== 'string') throw new ValidationError('无效的栏位 / Invalid column');
        if (field === 'status' && !isStatus103(value)) throw new ValidationError('无效的状态 / Invalid status');
        if (field === 'date' && badDate(value)) throw new ValidationError('无效的日期 / Invalid date');
        if ((field === 'zh' || field === 'en') && !value.trim()) throw new ValidationError('信息项的名字不能是空的 / The item name cannot be empty');
      };
      /* 先全部看一遍,再动手 */
      const todo = edits.map((e) => {
        if (!e || typeof e !== 'object') throw new ValidationError('无效的粘贴内容 / Invalid paste');
        checkValue(e.field, e.value);
        const { it } = getItem(p, e.item);
        if (e.field !== 'zh' && e.field !== 'en') cellTarget(it, e.cell);
        return { it, cell: typeof e.cell === 'string' && e.cell ? e.cell : undefined, field: e.field as string, value: e.value };
      });
      for (const x of adds) {
        if (!x || typeof x !== 'object') throw new ValidationError('无效的粘贴内容 / Invalid paste');
        for (const f of FIELDS) { const v = (x as Record<string, unknown>)[f]; if (v !== undefined && v !== '' ) checkValue(f, v); }
      }
      const g = adds.length ? getGroup(p, a.gi) : null;
      const svcs = adds.length ? pickSvcs(p, a.svcs, projectSvcs(p)) : [];
      todo.sort((x, y) => ORDER.indexOf(x.field) - ORDER.indexOf(y.field));
      for (const e of todo) {
        if (e.field === 'status') clSetStatus(p, u.name, e.it, e.cell, e.value as ChecklistStatus, false);
        else clEditField(p, u.name, e.it, e.cell, e.field, e.value);
      }
      for (const x of adds) {
        const zh = String(x.zh || '').trim().slice(0, 200), en = String(x.en || '').trim().slice(0, 200);
        const it: ChecklistItem = { id: newId(), zh: zh || en || '新信息项', en: zh || en ? en : 'New item', status: 'pending', date: '', remark: '', owner: '', shots: [], receipts: [], svcs: [...svcs] };
        g!.items.push(it);
        for (const f of ORDER.slice(2)) {
          const v = (x as Record<string, unknown>)[f];
          if (typeof v !== 'string' || !v) continue;
          if (f === 'status') clSetStatus(p, u.name, it, undefined, v as ChecklistStatus, false);
          else clEditField(p, u.name, it, undefined, f, v);
        }
      }
      if (adds.length) syncCells(p, { by: u.name, tplNames: tplNamesOf(p, tplForSvc) });
      const touched = new Set([...todo.map((e) => `${e.it.id}:${e.cell || ''}`)]).size + adds.length;
      logIt(p, u.name, 'cl.paste', { n: Number(a.rows) > 0 ? Math.min(Number(a.rows), PASTE_MAX_ROWS_103) : touched, cols: Number(a.cols) > 0 ? Math.min(Number(a.cols), 8) : 0, added: adds.length });
      break;
    }
    case 'setPkgField': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      if (a.field === 'resourceLinks') needModule(u, 'record');   // 资料链接属于项目档案
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      /* REQ-062:服务包负责人是 PM 时,这个服务包的业务要到「可协助」 */
      if (a.field === 'owner' && ctx.gate && String(a.value || '').trim() && String(a.value).trim() !== (pk.owner || '')) {
        const r = ctx.gate.checkPkgOwner(pk.svc, String(a.value).trim());
        if (r.block) throw new ValidationError(r.block);
        if (r.warns.length) (ctx.warns ||= []).push(...r.warns);
      }
      pk[a.field] = a.value;
      logIt(p, u.name, 'pkg.field', { svc: pk.svc, field: a.field, value: a.value });
      break;
    }
    case 'setPkgBuffer': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      pk.buffer = Number(a.value) || 0;
      logIt(p, u.name, 'pkg.buffer', { svc: pk.svc, value: pk.buffer });
      break;
    }
    case 'reversePkg': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      const del = parseISO(pk.delivery);
      if (!del) throw new ValidationError('请先填该服务「交付日」');
      let startISO = pk.start || p.start;
      if (!startISO) {
        let d = 0;
        pk.schedule.forEach((r) => { d += Math.round((r.weeks || 0) * 7); });
        const ns = new Date(del);
        ns.setDate(ns.getDate() - d - (pk.buffer || 0));
        startISO = isoDate(ns);
      }
      pk.start = startISO;
      fitWindow(pk, startISO, pk.delivery, pk.buffer || 0);
      logIt(p, u.name, 'sched.reverse', { svc: pk.svc });
      break;
    }
    case 'reverseSchedule': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const del = parseISO(p.delivery);
      if (!del) throw new ValidationError('请先填交付日 Delivery date');
      const total = totalDays(p) + (p.buffer || 0);
      const ns = new Date(del);
      ns.setDate(ns.getDate() - total);
      p.start = isoDate(ns);
      p.packages.forEach((pk) => {
        if (!pk.start) pk.start = p.start;
        if (!pk.delivery) pk.delivery = p.delivery;
        fitWindow(pk, pk.start || p.start, pk.delivery || p.delivery, pk.buffer || p.buffer || 0);
      });
      logIt(p, u.name, 'sched.reverseAll');
      break;
    }
    case 'setDelivery': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      p.delivery = a.value;
      break;
    }
    case 'setBuffer': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      p.buffer = Number(a.value) || 0;
      break;
    }
    case 'setDiff': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可制定难度/积分');
      p.difficulty = a.value as Project['difficulty'];
      break;
    }
    /* REQ-038: 手填积分现在会盖过积分规则算出来的分,所以要标记出来 ——
       建项目时按难度自动播的种子分不是人填的,不能挡住规则。
       value 传 null 就是「不手填了,回到按规则算」。 */
    case 'setPoints': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可制定积分');
      if (a.value == null) {
        p.pointsManual = false;
        logIt(p, u.name, 'points.auto');
        break;
      }
      p.points = Number(a.value) || 0;
      p.pointsManual = true;
      logIt(p, u.name, 'points.manual', { value: p.points });
      break;
    }
    /* REQ-038: PM 给一份业务选积分档位。区间档(LED 3–7)再带上选定的分值。
       规则是全局的,但「这个项目这块 LED 算几分」是项目内的判断,所以放开给
       项目编辑权 —— 需求写的就是「无法自动判定时由 PM 选档」。 */
    /* ===== REQ-040: 日历排期 =====
       只存 boundaries + 阶段 + 备注;起止和工期是派生值,存下来早晚对不上。
       与老的 schedule 数组并存 —— 导出 / KPI / 进度统计读的还是那一套。 */
    case 'saveCalendar': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      const stages = (Array.isArray(a.stages) ? a.stages : []).slice(0, 50).map((x, i) => ({
        id: String(x?.id || `stage-${i}`).slice(0, 80),
        name: String(x?.name || `阶段 ${i + 1}`).slice(0, 120),
        /* 空串不落库 —— 存一个空的英文位和没有这一位是两回事,
           前者会让回落逻辑白跑一趟。 */
        ...(x?.nameEn ? { nameEn: String(x.nameEn).slice(0, 120) } : {}),
        tone: String(x?.tone || 'coral').slice(0, 20),
        note: String(x?.note || '').slice(0, 200),
        ...(typeof x?.weeks === 'number' && Number.isFinite(x.weeks) && x.weeks >= 0 ? { weeks: Math.min(x.weeks, 52) } : {}),
      }));
      if (!stages.length) throw new ValidationError('至少要有一个阶段');
      const boundaries = (Array.isArray(a.boundaries) ? a.boundaries : [])
        .map((d) => String(d)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).slice(0, 51);
      /* N 个阶段要 N+1 个分界点 —— 对不上就是还没排完,不落库 */
      if (boundaries.length && boundaries.length !== stages.length + 1) {
        throw new ValidationError('阶段数与分界点数对不上,请重新排一次');
      }
      const prev = pk.calendar;
      /* REQ-066:阶段自己的开始日(可以重合)。只收认得的阶段、合法的日期;结束日要按阶段顺序一个比一个晚 */
      const starts = boundaries.length ? pruneStarts(boundaries as LocalDate[], stages, a.starts && typeof a.starts === 'object' ? a.starts : null) : {};
      if (boundaries.length) {
        const ranges = rangesOf(boundaries as LocalDate[], stages, starts);
        const packed = ranges ? packRanges(ranges, stages) : { error: 'startAfterEnd' as const, index: 0 };
        if ('error' in packed) throw new ValidationError(`第 ${packed.index + 1} 个阶段:${planErrText(packed.error, 'zh')} / Stage ${packed.index + 1}: ${planErrText(packed.error, 'en')}`);
      }
      /* REQ-066:原计划锁定以后,交付日期往后推必须选延期原因(内部要写原因) */
      const wasDelivery = calDelivery(prev);
      const nextDelivery = boundaries.length ? boundaries[boundaries.length - 1] : '';
      const pushed = needsDelayReason(pk, nextDelivery);
      let delay: DelayRec | null = null;
      if (pushed > 0) {
        const reason = a.delay?.reason;
        if (!isDelayReason(reason)) throw new ValidationError(`交付日期推后了 ${pushed} 天,请选延期原因(客户设计变更 / 资料逾期 / 内部) / Delivery moves ${pushed} d later — choose a delay reason`);
        const note = String(a.delay?.note ?? '').trim().slice(0, 300);
        if (reason === 'internal' && !note) throw new ValidationError('内部延期必须写原因 / An internal delay needs a reason');
        delay = {
          id: newDelayId(), at: Date.now(), by: u.name, date: localDay(), reason, days: pushed, ...(pk.id ? { pkg: pk.id } : {}),
          what: '手动改日期', whatEn: 'Dates edited', how: 'manual', from: wasDelivery, to: nextDelivery, mail: '', ...(note ? { note } : {}),
        };
      }
      pk.calendar = {
        stages, boundaries,
        version: (prev?.version || 0) + 1,
        updatedAt: Date.now(), updatedBy: u.name,
        archives: prev?.archives || [],
        excludeHolidays: a.excludeHolidays !== false,
        /* 已经提示过的选择留着;再存一次之后「撤销换阶段」就不再提供 */
        ...(prev?.flow047 ? { flow047: prev.flow047 } : {}),
        ...(prev?.flow048 ? { flow048: prev.flow048 } : {}),
        ...(Object.keys(starts).length ? { starts } : {}),
      };
      if (delay) {
        p.delays = [...delaysOf(p), delay];
        logIt(p, u.name, 'delay.add', { svc: pk.svc, dReason: delay.reason, days: delay.days, from: delay.from, to: delay.to });
      }
      /* REQ-048:日历一保存,每个阶段写回成一行(待办、KPI、负载、报表、导出读的都是行) */
      writeBack(p, a.pkg);
      /* 打通交付日:最后一个分界点就是这份业务排到的交付日。
         只在用户勾了同步时才动项目的交付日 —— 不声不响改掉交付日太吓人。 */
      const last = boundaries[boundaries.length - 1];
      if (last) {
        pk.delivery = last;
        if (a.syncDelivery) {
          const was = p.delivery;
          p.delivery = last;
          if (was !== last) logIt(p, u.name, 'cal.delivery', { from: was, to: last });
        }
      }
      logIt(p, u.name, 'cal.save', { svc: pk.svc, version: pk.calendar.version, stages: stages.length });
      break;
    }
    /* REQ-047:已有 CGI 项目的日历排期还是老流程 → 提示一次。
       switch:换成当前 CGI 模板的阶段,把原来的整段日期(首日 → 末日)按新阶段的默认周数重新分配,
               原来的阶段和日期留在 flowUndo,可撤销;keep:保持不变,不再提示;undo:换回原来的。 */
    case 'calendarFlow': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      const cal = pk.calendar;
      if (!cal) throw new ValidationError('还没有日历排期');
      if (a.choice === 'keep') {
        cal.flow048 = 'kept';
        logIt(p, u.name, 'cal.flowKeep', { svc: pk.svc });
        break;
      }
      if (a.choice === 'undo') {
        if (!cal.flowUndo) throw new ValidationError('没有可撤销的更换');
        cal.stages = cal.flowUndo.stages;
        cal.boundaries = cal.flowUndo.boundaries;
        /* REQ-066:换阶段前的重合跟着换回来 */
        if (cal.flowUndo.starts && Object.keys(cal.flowUndo.starts).length) cal.starts = cal.flowUndo.starts; else delete cal.starts;
        /* REQ-048:换阶段时阶段行也跟着换了,撤销时原样换回;换的时候挪去留底的那几行拿回来 */
        if (cal.flowUndo.rows) {
          const back = new Set(cal.flowUndo.rows.map((r) => r.id));
          pk.schedule = cal.flowUndo.rows;
          if (pk.scheduleLegacy) pk.scheduleLegacy = pk.scheduleLegacy.filter((r) => !back.has(r.id));
        }
        delete cal.flowUndo;
        cal.flow048 = 'kept';
        cal.version += 1; cal.updatedAt = Date.now(); cal.updatedBy = u.name;
        logIt(p, u.name, 'cal.flowUndo', { svc: pk.svc });
        break;
      }
      /* 老流程:REQ-040 的固定 6 阶段(按 id 认),或某一版老模板的原样阶段名(REQ-048,按名字认 ——
         从经典排期迁过来的阶段 id 是行 id) */
      const legacy = (pk.svc === 'cgi' && isLegacyCgiStages(cal.stages)) || isLegacyFlow(pk.svc, cal.stages.map((x) => x.name));
      if (!legacy) throw new ValidationError('这份排期不是老流程');
      const next = stagesFromTemplate(pk.svc, (tplForSvc ?? getBuiltinTemplate)(pk.svc));
      const ex = cal.excludeHolidays !== false;
      const b = cal.boundaries as LocalDate[];
      let boundaries: string[] = [];
      if (b.length === cal.stages.length + 1) {
        /* 首日、末日不变,中间按新阶段的默认周数分;工作日不够分就退到日历天,再不够就从首日按默认工期排 */
        boundaries = distributeByWeights(b[0], b[b.length - 1], next.map((x) => x.weeks ?? 1), ex)
          ?? distributeByWeights(b[0], b[b.length - 1], next.map((x) => x.weeks ?? 1), false)
          ?? layoutFromStart(b[0], next.map((x) => x.weeks), ex);
      } else if (b.length) {
        boundaries = layoutFromStart(b[0], next.map((x) => x.weeks), ex);
      }
      const oldRows = JSON.parse(JSON.stringify(pk.schedule)) as ScheduleRow[];
      cal.flowUndo = { stages: cal.stages, boundaries: cal.boundaries, rows: oldRows, ...(cal.starts ? { starts: cal.starts } : {}) };
      delete cal.starts;   // REQ-066:阶段换了,原来各阶段自己的开始日对不上了
      /* 阶段 id 带上包号和时间,别和老行的 id 撞上 */
      const tag = Date.now().toString(36);
      cal.stages = next.map((x, i) => ({ id: `${pk.svc}-${tag}-${i}`, name: x.name, ...(x.nameEn ? { nameEn: x.nameEn } : {}), tone: x.tone, note: '', ...(x.weeks !== undefined ? { weeks: x.weeks } : {}) }));
      cal.boundaries = boundaries;
      cal.flow048 = 'switched';
      cal.version += 1; cal.updatedAt = Date.now(); cal.updatedBy = u.name;
      writeBack(p, a.pkg);
      /* 原来整份排期只有一个负责人的,新阶段也给他 */
      const who = [...new Set(oldRows.filter((r) => !r.kind && !r.custom && r.assignee).map((r) => r.assignee))];
      if (who.length === 1) pk.schedule.forEach((r) => { if (!r.kind && !r.custom && !r.assignee) r.assignee = who[0]; });
      logIt(p, u.name, 'cal.flowSwitch', { svc: pk.svc, stages: next.length });
      break;
    }
    case 'saveCalendarArchives': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      if (!pk.calendar) throw new ValidationError('还没有日历排期');
      pk.calendar.archives = (Array.isArray(a.archives) ? a.archives : []).slice(0, 30);
      break;
    }
    /* REQ-077:改这个业务的制作方(深圳 / 第三方 + 公司名)。PD / BD、Sales、负责 PM、后备 PM;别人 403 */
    case 'setMaker': {
      if (!canSetMaker(u, p)) throw new PermissionError('只有 PD / BD、负责 PM、后备 PM、Sales 能改制作方 / Only PD / BD, the lead or backup PM, or Sales can change who makes a service');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的业务 / Invalid service');
      if (a.maker !== 'sz' && a.maker !== 'third') throw new ValidationError('制作方只能选深圳或第三方 / Choose Shenzhen or third party');
      const name = a.maker === 'third' ? String(a.name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAKER_NAME_MAX) : '';
      const from = makerOf(pk), fromName = pk.makerName || '';
      if (from === a.maker && fromName === name && pk.maker) break;
      pk.maker = a.maker;
      if (name) pk.makerName = name; else delete pk.makerName;
      logIt(p, u.name, 'pkg.maker', { svc: pk.label ? `${pk.svc} · ${pk.label}` : pk.svc, mFrom: fromName ? `${from}|${fromName}` : from, mTo: name ? `${a.maker}|${name}` : a.maker });
      break;
    }
    case 'setPkgTier': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的业务');
      const id = String(a.id || '').trim().slice(0, 40);
      if (!id) { delete pk.pointTier; logIt(p, u.name, 'points.tierClear', { svc: pk.svc }); break; }
      const val = a.value == null ? undefined : Number(a.value);
      pk.pointTier = { id, ...(val != null && Number.isFinite(val) ? { value: Math.max(0, Math.min(1000, val)) } : {}) };
      logIt(p, u.name, val != null ? 'points.tierValue' : 'points.tier', { svc: pk.svc, tier: id, value: val });
      break;
    }
    case 'addOwner': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可指派 PM');
      const nm = (a.name || '').trim();
      if (!nm) throw new ValidationError('名字不能为空');
      p.owners = p.owners || [];
      /* REQ-067:没有负责 PM 时加的这个人就是负责 PM,不能和后备是同一个人 */
      if (!p.owners.length && nm === p.backupPm) throw new ValidationError('后备 PM 不能和负责 PM 是同一个人 / The backup PM cannot be the same person as the lead PM');
      if (!p.owners.includes(nm)) { gateOwnerIn(ctx, p, nm); p.owners.push(nm); }
      logIt(p, u.name, 'owner.add', { name: nm });
      break;
    }
    /* REQ-062:跟项目 / 协助成员。PD / BD,或这个学员的带教人(要有这个项目的编辑权)可以加、可以移除。
       不算负责 PM:不计 KPI、不计积分。shadow 只读,assist 和编辑授权一样能改。 */
    case 'addTrainee':
    case 'removeTrainee': {
      const nm = String(a.name || '').trim();
      if (!nm) throw new ValidationError('名字不能为空 / Name is required');
      const mentor = ctx.gate ? ctx.gate.mentorOf(nm) : '';
      if (!isFull(u) && !(canEdit(u, p) && mentor && mentor === u.name)) {
        throw new PermissionError('只有 PD / BD 或这个人的带教人(要能编辑这个项目)可以调整跟项目 / 协助成员 / Only PD / BD or this person\'s mentor (with edit rights on the project) can change shadow / assist members');
      }
      p.trainees = p.trainees || [];
      if (a.type === 'removeTrainee') {
        const was = p.trainees.find((t) => t.name === nm);
        if (!was) break;
        p.trainees = p.trainees.filter((t) => t.name !== nm);
        logIt(p, u.name, 'trainee.remove', { name: nm });
        break;
      }
      const mode = a.mode === 'assist' ? 'assist' : 'shadow';
      if ((p.owners || []).includes(nm)) throw new ValidationError('这个人已经是负责 PM / Already a lead PM on this project');
      const cur = p.trainees.find((t) => t.name === nm);
      if (cur) { if (cur.mode === mode) break; cur.mode = mode; cur.at = Date.now(); cur.by = u.name; }
      else p.trainees.push({ name: nm, mode, at: Date.now(), by: u.name });
      logIt(p, u.name, mode === 'assist' ? 'trainee.assist' : 'trainee.shadow', { name: nm });
      break;
    }
    case 'removeOwner': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可调整人员');
      p.owners = (p.owners || []).filter((n) => n !== a.name);
      /* REQ-067:负责 PM 拿掉后,下一个人成了负责 PM —— 他要是后备,后备清掉 */
      if (p.backupPm && p.backupPm === (p.owners || [])[0]) delete p.backupPm;
      break;
    }
    /* REQ-043: 项目工程师。和指派 PM 同一档权限 —— 这个字段决定谁看得见、
       改得动这个项目,不能让被指派的人自己改。填空字符串就是撤下来。 */
    case 'setEngineer': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可指派工程师');
      const nm = (a.name || '').trim();
      const was = p.engineer || '';
      if (nm === was) break;
      p.engineer = nm || undefined;
      logIt(p, u.name, nm ? (was ? 'eng.replace' : 'eng.set') : 'eng.clear', { name: nm, was });
      break;
    }
    /* ===== REQ-067:复杂度 + 负责 PM + 后备 PM(只有 PD / BD,含 FW)=====
       4 种提示:等级不够(派项目限制开着 = 红,关着只提醒)/ 已带复杂项目(黄,写原因可存)/ 没有后备(红)/ 后备和负责相同(红)。
       交接已提交、还没接单的,接单 PM 跟着换成新的负责 PM。 */
    case 'setTeam': {
      if (!canAssign(u, p)) throw new PermissionError('只有 PD / BD 能指派负责 PM 和后备 PM / Only PD / BD can assign the lead and backup PM');
      const lead = String(a.lead || '').trim(), backup = String(a.backup || '').trim(), reason = String(a.reason || '').trim();
      const r = runTeamChecks(ctx, p, a.complexity, lead, backup, reason);
      if (!isComplexity(a.complexity)) throw new ValidationError('请选复杂度 / Choose the complexity');
      const was = { c: p.complexity, lead: leadOf(p), backup: p.backupPm || '' };
      putTeam(p, u.name, a.complexity, lead, backup, reason, r);
      const h = p.handover;
      if (h && h.status === 'submitted' && h.assignedPmId !== lead) {
        logIt(p, u.name, h.assignedPmId ? 'wf.handoverReassign' : 'wf.handoverAssign', { from: h.assignedPmId || '—', to: lead });
        h.assignedPmId = lead;
      }
      if (was.c !== p.complexity || was.lead !== lead || was.backup !== backup) {
        logIt(p, u.name, 'team.set', { cplx: p.complexity, lead, backup: backup || '—' });
      }
      if (needsReason(r.checks)) logIt(p, u.name, 'team.override', { lead, n: r.load.complex, reason: reason.slice(0, 120) });
      break;
    }
    case 'transferProject': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可转交项目');
      const from = (a.from || '').trim(), to = (a.to || '').trim();
      if (!from || !to) throw new ValidationError('转出人与接收人不能为空');
      if (from === to) throw new ValidationError('转出人与接收人相同');
      if ((p.owners || []).includes(from) && !(p.owners || []).includes(to)) gateOwnerIn(ctx, p, to);   // REQ-062:转给的人要当负责 PM
      transferInProject(p, u.name, from, to, a.includeTasks);
      break;
    }
    case 'editUpdate': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      p.update = p.update || ({} as Project['update']);
      p.update[a.field] = a.value;
      p.update.by = u.name;
      p.update.at = Date.now();
      break;
    }
    case 'setDecision': {
      if (!canDecide(u)) throw new PermissionError('仅 PD/BD 可回批决策');
      p.update = p.update || ({} as Project['update']);
      if (a.field === 'dStatus') {
        p.update.dStatus = a.value as Project['update']['dStatus'];
        logIt(p, u.name, 'wf.decision', { value: a.value });
      } else {
        p.update.dDecision = a.value;
      }
      p.update.dBy = u.name;
      p.update.dDate = isoDate(new Date());
      break;
    }
    case 'toggleInvoiced': {
      /* REQ-045: 旧开关并进「已开 Invoice」—— 不再单独存在(没刷新的旧页面点到这里时给句人话) */
      throw new ValidationError('「标记开票」已改为「已开 Invoice」,请刷新页面后在阶段 5 填 Invoice 号');
    }
    case 'markInvoiced': {
      if (!canMarkInvoice(u, p)) throw new PermissionError('仅 Finance / Sales / PD / BD 可标记已开 Invoice');
      const inv = p.invoiceClose!;
      if (inv.invoiceStatus === 'issued') throw new ValidationError('这个项目已开 Invoice');
      const ref = String(a.invoiceRef || '').trim().slice(0, 60);
      const day = String(a.issuedDate || '').trim();
      const due = String(a.dueDate || '').trim();
      /* REQ-059:校验不过时把收到的原值写进服务器日志,以后再有人说「填了日期还报错」可以直接查 */
      const bad = (msg: string) => {
        console.warn(`[REQ-059] 开 Invoice 被拒(${p.id} · ${u.name}):${msg} · 收到 issuedDate=${JSON.stringify(a.issuedDate)} dueDate=${JSON.stringify(a.dueDate)} invoiceRef=${JSON.stringify(a.invoiceRef)}`);
        return new ValidationError(msg);
      };
      if (!ref) throw bad('请填写 Invoice 号 / Please enter the invoice number');
      if (!validDay(day)) throw bad('请填写有效的开票日期(YYYY-MM-DD)/ Please enter a valid invoice date');
      if (due && !validDay(due)) throw bad('到期日格式不对(YYYY-MM-DD)/ The due date is not a valid date');
      if (due && due < day) throw bad('到期日不能早于开票日期 / The due date cannot be before the invoice date');
      inv.invoiceRef = ref;
      inv.issuedDate = day;
      if (due) inv.dueDate = due;
      const note = String(a.note || '').trim().slice(0, 300);
      if (note) inv.financeNote = inv.financeNote ? `${inv.financeNote}\n${note}` : note;
      inv.invoiceStatus = 'issued';
      inv.issuedBy = u.name;
      p.invoiced = true;
      archiveForInvoice(p, u.name);
      logIt(p, u.name, 'proj.invoiceArchive', { ref });
      break;
    }
    case 'undoInvoice': {
      if (!canMarkInvoice(u, p)) throw new PermissionError('仅 Finance / Sales / PD / BD 可撤回开票');
      const inv = p.invoiceClose!;
      if (inv.invoiceStatus !== 'issued' && !p.invoiced) throw new ValidationError('这个项目还没开 Invoice');
      if (inv.paymentStatus === 'partial' || inv.paymentStatus === 'received') {
        throw new ValidationError('已登记收款,不能撤回开票;请 Finance 先核对收款记录');
      }
      const ref = inv.invoiceRef || '—';
      inv.invoiceStatus = 'pending_finance';
      inv.invoiceRef = '';
      inv.issuedDate = '';
      inv.paymentStatus = 'pending';
      delete inv.issuedBy;
      p.invoiced = false;
      const reason = String(a.reason || '').trim().slice(0, 200);
      const back = unarchiveForInvoice(p);
      logIt(p, u.name, back ? 'proj.invoiceUndoUnarchive' : 'proj.invoiceUndo', { ref, note: reason ? ' — ' + reason : '' });
      break;
    }
    /* ===== v2.2 Version 1A · S2 — Sales → PM handover ===== */
    /* REQ-067(JM 1129):Sales 提交 → PD / BD(含 FW)指派 → PM 接单。Sales 不能指定 PM(接口 403);
       PD / BD 提交时可以直接指定。没指定时:项目已经有负责 PM 就交给他,没有就等 PD / BD 在「负责 / 后备 PM」里指派 */
    case 'submitHandover': {
      if (!canCommercial(u, p)) throw new PermissionError('仅 Sales / PD / BD 可提交交接');
      const asked = String(a.assignedPmId || '').trim();
      if (asked && !canAssign(u, p)) throw new PermissionError('Sales 不能指定 PM:提交后由 PD / BD 指派 / Sales cannot pick the PM — PD / BD assign it after you submit');
      const pm = asked || leadOf(p);
      const h = p.handover!;
      if (h.status === 'accepted') throw new ValidationError('该项目已被 PM 接单,无法重复交接');
      if (asked && !(p.owners || []).includes(pm)) gateOwnerIn(ctx, p, pm);   // REQ-062:接单 PM 会成为负责 PM
      h.status = 'submitted';
      h.salesBrief = String(a.salesBrief || '');
      h.assignedPmId = pm;
      h.submittedBy = u.name;
      h.submittedAt = Date.now();
      /* make sure the assigned PM owns the project so it flows to My Tasks */
      if (pm && !(p.owners || []).includes(pm)) p.owners = [...(p.owners || []), pm];
      logIt(p, u.name, pm ? 'wf.handoverSubmit' : 'wf.handoverSubmitNoPm', { pm });
      break;
    }
    /* REQ-022: PM 接收之前,Sales 还能改简报或改派 PM。
       这刻意不走 submitHandover —— 后者在 workflow_actions 里有
       (project, submit_handover, workflowVersion) 的唯一键,一个版本只允许提交
       一次(防重复提交的 P0 保障)。改内容是另一回事,不该消耗那把钥匙。
       submittedAt 保持不变:SLA 的计时从首次提交那一刻起算,改内容不重置。 */
    case 'editHandover': {
      if (!canCommercial(u, p)) throw new PermissionError('仅 Sales / PD / BD 可修改交接');
      const h = p.handover!;
      if (h.status !== 'submitted') {
        throw new ValidationError(h.status === 'accepted' ? 'PM 已接单,交接不可再改' : '尚未发起交接');
      }
      /* REQ-067:Sales 只能改简报;换 PM 只有 PD / BD */
      const was = h.assignedPmId || '';
      const pm = a.assignedPmId === undefined ? was : String(a.assignedPmId || '').trim();
      if (pm !== was && !canAssign(u, p)) throw new PermissionError('Sales 不能指定 PM,由 PD / BD 指派 / Sales cannot pick the PM — PD / BD assign it');
      if (!pm && was) throw new ValidationError('请指定接单 PM');
      if (pm && !(p.owners || []).includes(pm)) gateOwnerIn(ctx, p, pm);   // REQ-062
      h.salesBrief = String(a.salesBrief || '');
      h.assignedPmId = pm;
      /* 新 PM 要能在「我的待办」里看到项目;原 PM 留在成员里不动 ——
         他可能是 PD 另外指派的,这里不该替人做减法。 */
      if (pm && !(p.owners || []).includes(pm)) p.owners = [...(p.owners || []), pm];
      logIt(p, u.name, was === pm ? 'wf.handoverEdit' : 'wf.handoverReassign', { from: was, to: pm });
      break;
    }
    case 'acceptHandover': {
      const h = p.handover!;
      if (h.status !== 'submitted') throw new ValidationError('当前没有待接收的交接');
      if (!h.assignedPmId) throw new ValidationError('还没指派 PM:等 PD / BD 指派后由 PM 接单 / No PM assigned yet — PD / BD assign one, then the PM accepts');
      const isAssignedPm = u.name === h.assignedPmId;
      if (!isAssignedPm && !isFull(u)) throw new PermissionError('仅被指派的 PM(或 PD/BD)可接单');
      h.status = 'accepted';
      h.briefingAt = Date.now();
      logIt(p, u.name, 'wf.handoverAccept');
      break;
    }
    /* ===== S3 — PM completion package + PD approval ===== */
    case 'submitCompletion': {
      if (!canEdit(u, p)) throw new PermissionError('仅项目 PM(或 PD/BD)可提交完成包');
      const cr = p.completionReview!;
      if (cr.status === 'submitted') throw new ValidationError('完成包已提交,等待 PD 审批');
      if (cr.approval?.status === 'approved') throw new ValidationError('完成包已批准');
      /* REQ-102:第一步「核对数量」—— 交接时锁过、现在有 4 栏行(含交接后删掉的)才有这一步。
         「交接时」是服务端按锁定的那份算的,页面只交「实际完成 / 原因」;不一样的行没写原因 → 400。
         存在 p.qtyDone(上一次的挪进 qtyDoneLog),Job Record 的 Quantity 不动。
         没有 4 栏行:跳过这一步,只记登记表里和交接时不一样的字段。权限表把这个人的 Job Record 收成「不可见」:他核对不了,不卡他。 */
      if (p.qtyLock && canSeeModule(u, 'record')) {
        const n = qtyDraft(p).length;
        if (n) {
          if (!Array.isArray(a.qty)) throw new ValidationError(QTY_NEED_MSG);
          const r = buildDone102(p, a.qty, u.name, Date.now());
          if ('miss' in r) throw new ValidationError(qtyMissMsg(r.miss));
          putDone102(p, r.done);
          logIt(p, u.name, 'job.qtyDone', { n, diff: qtyDiffCount(r.done.rows) });
        } else {
          putDone102(p, { at: Date.now(), by: u.name, rows: [], recs: recDiffs(p) });
        }
      }
      cr.status = 'submitted';
      cr.summary = String(a.summary || '');
      cr.links = String(a.links || '');
      cr.submittedBy = u.name;
      cr.submittedAt = Date.now();
      cr.approval = { pdId: '', status: 'pending', note: '', decidedAt: 0 }; // fresh review
      logIt(p, u.name, 'wf.completionSubmit');
      break;
    }
    case 'decideCompletion': {
      if (!canDecide(u)) throw new PermissionError('仅 PD/BD 可审批完成包');
      const cr = p.completionReview!;
      if (cr.status !== 'submitted') throw new ValidationError('当前没有待审批的完成包');
      cr.approval.pdId = u.name;
      cr.approval.note = String(a.note || '');
      cr.approval.decidedAt = Date.now();
      if (a.decision === 'approved') {
        cr.approval.status = 'approved';
        cr.status = 'approved';
        logIt(p, u.name, 'wf.completionApprove');
      } else {
        /* §10.2 reject / changes → bounce back to production; PM reworks and
           resubmits. Bump the workflow version so the next submit is a new
           idempotency key (allows re-submission). */
        cr.approval.status = a.decision;
        cr.status = 'changes_requested';
        p.workflowVersion = (p.workflowVersion || 1) + 1;
        logIt(p, u.name, a.decision === 'rejected' ? 'wf.completionReject' : 'wf.completionChanges',
          { note: a.note ? ' — ' + a.note : '' });
      }
      break;
    }
    /* ===== S4 — Sales verify + Finance status + Payment Risk ===== */
    case 'salesVerify': {
      if (!canCommercial(u, p)) throw new PermissionError('仅 Sales / PD / BD 可核对');
      if (p.completionReview?.approval?.status !== 'approved') throw new ValidationError('完成包尚未 PD 批准,无法核对');
      const sv = p.salesVerification!;
      sv.status = 'verified';
      sv.scopeMatches = !!a.scopeMatches;
      sv.jobOrderUpdated = !!a.jobOrderUpdated;
      sv.finalInvoiceAllowed = !!a.finalInvoiceAllowed;
      sv.variationStatus = 'none';
      sv.by = u.name;
      sv.at = Date.now();
      logIt(p, u.name, a.finalInvoiceAllowed ? 'wf.salesVerify' : 'wf.salesVerifyHold');
      break;
    }
    case 'raiseVariation': {
      if (!canCommercial(u, p) && !canEdit(u, p)) throw new PermissionError('无权限提出 Variation');
      const sv = p.salesVerification!;
      if (a.affectsQuote) {
        /* §10.1: 影响报价/范围/交付日 → 必须重新走 PD 审批 → 退回生产重做 */
        sv.variationStatus = 'reapproval';
        sv.status = 'not_started';
        sv.finalInvoiceAllowed = false;
        const cr = p.completionReview!;
        cr.status = 'changes_requested';
        cr.approval.status = 'changes_requested';
        cr.approval.note = `Variation:${a.note || ''}`;
        p.workflowVersion = (p.workflowVersion || 1) + 1;
        logIt(p, u.name, 'wf.variationReapprove', { note: a.note ? ' — ' + a.note : '' });
      } else {
        /* 仅修正文字/附件/JD 引用 → 不重审,只记录 */
        sv.variationStatus = 'resolved';
        logIt(p, u.name, 'wf.variationNote', { note: a.note ? ' — ' + a.note : '' });
      }
      break;
    }
    case 'editFinance': {
      if (!canEditFinance(u)) throw new PermissionError('仅 Finance 可编辑开票/收款信息');
      const inv = p.invoiceClose!;
      (inv as any)[a.field] = String(a.value || '').slice(0, 300);
      logIt(p, u.name, inv.invoiceStatus === 'issued' ? 'fin.editAfterIssue' : 'fin.edit', { field: a.field, value: a.value });
      break;
    }
    case 'setInvoiceStatus': {
      if (!canEditFinance(u)) throw new PermissionError('仅 Finance 可变更开票状态');
      const inv = p.invoiceClose!;
      const from = inv.invoiceStatus;
      const ok = (from === 'pending_finance' && (a.value === 'issued' || a.value === 'cancelled'))
        || (from === 'issued' && a.value === 'cancelled')
        || (from === 'cancelled' && a.value === 'pending_finance')
        || (from === a.value);
      if (!ok) throw new ValidationError(`开票状态不能从 ${from} 变为 ${a.value}`);
      if (a.value === 'issued' && !inv.invoiceRef.trim()) throw new ValidationError('开票前请先填写 Invoice Reference');
      if (from === 'issued' && a.value !== 'issued' && !String(a.reason || '').trim()) throw new ValidationError('修改已开票状态必须填写原因');
      if (a.value === 'issued' && !inv.issuedDate) inv.issuedDate = isoDate(new Date());
      inv.invoiceStatus = a.value;
      logIt(p, u.name, 'fin.invoiceStatus', { from, to: a.value, note: a.reason ? ' — ' + a.reason : '' });
      /* REQ-045: Finance 在 ④ 里点「开票」和「已开 Invoice」是同一件事 → 一样自动归档;
         作废则一样取消(只取消因开票而归档的) */
      if (from !== 'issued' && a.value === 'issued') {
        inv.issuedBy = u.name;
        p.invoiced = true;
        archiveForInvoice(p, u.name);
        logIt(p, u.name, 'proj.invoiceArchive', { ref: inv.invoiceRef });
      } else if (from === 'issued' && a.value !== 'issued') {
        p.invoiced = false;
        if (unarchiveForInvoice(p)) logIt(p, u.name, 'proj.unarchive');
      }
      break;
    }
    case 'setPaymentStatus': {
      if (!canEditFinance(u)) throw new PermissionError('仅 Finance 可变更收款状态');
      const inv = p.invoiceClose!;
      if (inv.invoiceStatus !== 'issued') throw new ValidationError('未开票,无法更新收款状态');
      const from = inv.paymentStatus;
      const ok = (from === 'pending' && (a.value === 'partial' || a.value === 'received' || a.value === 'overdue'))
        || (from === 'partial' && (a.value === 'received' || a.value === 'overdue'))
        || (from === 'overdue' && (a.value === 'partial' || a.value === 'received'))
        || (from === a.value);
      if (!ok) throw new ValidationError(`收款状态不能从 ${from} 变为 ${a.value}`);
      inv.paymentStatus = a.value;
      logIt(p, u.name, 'fin.paymentStatus', { from, to: a.value });
      break;
    }
    case 'setPaymentRisk': {
      if (!canCommercial(u, p)) throw new PermissionError('仅 Sales / PD / BD 可设置 Payment Risk');
      const pr = p.paymentRisk!;
      pr.depositRequired = !!a.depositRequired;
      pr.depositStatus = a.depositStatus;
      pr.level = a.level;
      if (a.level === 'none') pr.resolvedAt = Date.now();
      logIt(p, u.name, a.depositRequired ? 'fin.riskDeposit' : 'fin.risk', { level: a.level, deposit: a.depositStatus });
      break;
    }
    case 'addContact': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      if (!Array.isArray(p.contacts)) p.contacts = [];
      p.contacts.push({ role: '', company: '', person: '', phone: '', email: '' });
      break;
    }
    case 'editContact': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      if (!Array.isArray(p.contacts)) p.contacts = [];
      const c = p.contacts[a.idx];
      if (!c) throw new ValidationError('无效的联系人');
      (c as any)[a.field] = String(a.value).slice(0, 200);
      break;
    }
    case 'removeContact': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      if (Array.isArray(p.contacts) && p.contacts[a.idx]) p.contacts.splice(a.idx, 1);
      break;
    }
    case 'addScopeItem': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      if (!Array.isArray(pk.scopeItems)) pk.scopeItems = [];
      pk.scopeItems.push({ item: '', qty: '', note: '' });
      break;
    }
    case 'editScopeItem': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      const pk = p.packages[a.pkg];
      if (!pk || !Array.isArray(pk.scopeItems) || !pk.scopeItems[a.idx]) throw new ValidationError('无效的服务内容项');
      (pk.scopeItems[a.idx] as any)[a.field] = String(a.value).slice(0, 500);
      break;
    }
    case 'removeScopeItem': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      const pk = p.packages[a.pkg];
      if (pk && Array.isArray(pk.scopeItems) && pk.scopeItems[a.idx]) pk.scopeItems.splice(a.idx, 1);
      break;
    }
    case 'setRecord': {
      // Job Record edit-all & register row-edit share this. Merges a partial
      // record into the package; single source of truth for both views.
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      if (!a.patch || typeof a.patch !== 'object') throw new ValidationError('无效的资料');
      const rec: Record<string, string | number | undefined> = { ...(pk.record || {}) };
      let touchedRec = false;
      for (const [k, v] of Object.entries(a.patch)) {
        if (k === 'updatedAt') continue; // server-owned
        /* 0922 变更单:与项目同源的那几栏不进 record,直接落到项目字段上 */
        if (routeProjSourced(p, u, k, v)) continue;
        rec[k] = String(v ?? '').slice(0, 2000);
        touchedRec = true;
      }
      if (touchedRec) {
        rec.updatedAt = Date.now();
        pk.record = rec;
        /* REQ-053:登记表尺寸自检点「改成 XXXX」/「没错,忽略」—— 日志里写清楚改了什么 */
        const inst = instOf(p, a.pkg);
        const svcTxt = pk.svc + (inst ? ' · ' + inst : '');
        if (a.fix === 'ignore') logIt(p, u.name, 'record.dimIgnore', { svc: svcTxt });
        else if (a.fix && typeof a.fix === 'object') logIt(p, u.name, 'record.dimFix', { svc: svcTxt, dimField: String(a.fix.key).slice(0, 40), dimFrom: String(a.fix.from).slice(0, 20), dimTo: String(a.fix.to).slice(0, 20) });
        else logIt(p, u.name, 'record.update', { svc: pk.svc });
      }
      break;
    }
    case 'addServicePackage': {
      // §3: "新增记录" from a register — ensure the project has a package of this
      // svc and set its record. If the svc already exists, merge into it (no dup).
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      const svc = String(a.svc || '').trim();
      if (!svc) throw new ValidationError('无效的业务类型');
      /* REQ-026: asNew=true 时无条件新开一份实例(一个项目可以有两块 LED);
         不带 asNew 时保持原来的「有就并进去」—— 登记表的新增记录与 CSV 导入
         走的是那条路,它们按项目名+业务找记录,不该一导入就冒出重复卡片。 */
      let pk = a.asNew ? undefined : p.packages.find((x) => x.svc === svc);
      if (!pk) {
        if (p.packages.length >= 24) throw new ValidationError('一个项目最多 24 份业务');
        pk = { id: 'pk' + newId(), svc, start: '', delivery: '', buffer: 0, owner: '', status: 'active', schedule: [] };
        const label = String(a.label || '').slice(0, 40).trim();
        if (label) pk.label = label;
        /* 新实例带上该业务的默认排期与信息清单,和建项目时一致 */
        const tpl = tplForSvc?.(svc);
        p.packages.push(pk);
        if (tpl) {
          const built = buildPackage(svc, '', tpl);
          built.id = pk.id;
          pk.schedule = built.schedule;
          pk.calendar = built.calendar;   // REQ-048:阶段 = 行,一起带上
          /* REQ-064:记下什么时候加的(上线后加的业务才卡会议)、会议卡在哪一行前 */
          pk.addedAt = Date.now();
          stampGateRows(pk, meetRules(ctx));
          /* REQ-044: 模板清单并进项目的共用清单 —— 同名项不重复,只多一个服务标签。
             REQ-050: 同一种服务的第二份起不再另起「(#2)」那一条:规格项同一行里多一格 */
          const inst = instOf(p, p.packages.length - 1);
          const r = mergeIntoProject(p, built.checklist || [], () => [svc]);
          const cells = syncCells(p, { by: u.name, tplNames: tplNamesOf(p, tplForSvc) });
          logIt(p, u.name, 'cl.pkgMerge', { svc: svcsText([svc]) + (inst ? ' · ' + inst : ''), added: r.added, tagged: r.tagged + cells });
        }
        if (!Array.isArray(p.services)) p.services = [];
        if (!p.services.includes(svc)) p.services.push(svc);   // services 是类型清单,仍然去重
        /* REQ-049:Job Record 每种业务至少 1 行;同类加第二份时再加一行,Detail 写实例名(LED-2 这类)。
           REQ-053:硬件业务是一张登记表卡,4 栏的额外项目可以一行都没有 —— 不加行 */
        if (!Array.isArray(p.jobRecord)) p.jobRecord = [];
        const sameSvc = p.jobRecord.filter((r) => r.svc === svc);
        if (isHw(svc)) { /* 登记表卡,不加 4 栏行 */ }
        else if (!sameSvc.length) p.jobRecord.push(blankRow(svc));
        else if (a.asNew) {
          const last = sameSvc[sameSvc.length - 1];
          p.jobRecord.splice(p.jobRecord.indexOf(last) + 1, 0, blankRow(svc, { item: last.item, detail: pk.label || `${serviceItemOf(svc)} #${p.packages.filter((x) => x.svc === svc).length}` }));
        }
      }
      const rec: Record<string, string | number | undefined> = { ...(pk.record || {}) };
      for (const [k, v] of Object.entries(a.patch || {})) {
        if (k === 'updatedAt') continue;
        if (routeProjSourced(p, u, k, v)) continue;   // 0922 变更单:同源那几栏落到项目上
        rec[k] = String(v ?? '').slice(0, 2000);
      }
      rec.updatedAt = Date.now();
      pk.record = rec;
      logIt(p, u.name, a.asNew ? 'pkg.add' : 'pkg.addRecord', { svc, label: pk.label ? ' · ' + pk.label : '' });
      break;
    }
    /* REQ-026: 删掉一份业务实例。整包连排期、信息清单、资料一起没,
       所以按 REQ-008 的口径只放给 Sales / PD / BD,和删项目同一档。 */
    /* ===== REQ-049 Job Record:一张 4 栏表,按业务分组,每种业务至少 1 行 ===== */
    case 'addJobRow': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      ensureJobRows(p);
      const rows = p.jobRecord!;
      if (rows.length >= MAX_JOB_ROWS) throw new ValidationError(`最多 ${MAX_JOB_ROWS} 行 / At most ${MAX_JOB_ROWS} rows`);
      /* REQ-053:硬件服务包下面的「额外项目」—— 带 pk,行属于那一份 */
      const hwPk = a.pk ? p.packages.find((x) => x.id === a.pk) : undefined;
      if (a.pk && !hwPk) throw new ValidationError('这份业务已经不在了,请刷新');
      const svc = hwPk ? hwPk.svc : String(a.svc || '');
      if (svc && !p.packages.some((x) => x.svc === svc)) throw new ValidationError('这个项目没有这项业务');
      if (hwPk) {
        const mine = rows.filter((r) => r.svc === svc && jobRowPkg(p, r) === hwPk);
        const v = a.values;
        const row = blankRow(svc, { item: clip(v?.item, 200).trim() || mine[mine.length - 1]?.item || serviceItemOf(svc), pk: hwPk.id });
        if (v) { row.detail = clip(v.detail, 2000); row.qty = clip(v.qty, 80); row.note = clip(v.note, 2000); }
        const last = mine[mine.length - 1];
        rows.splice(last ? rows.indexOf(last) + 1 : rows.length, 0, row);
        logIt(p, u.name, 'job.add', { svc, item: row.item });
        break;
      }
      const same = rows.filter((r) => r.svc === svc);
      const anchor = (a.after && rows.find((r) => r.id === a.after && r.svc === svc)) || same[same.length - 1];
      /* 同一组接着加:Service Item 沿用上一行(报价单里一组几行的 Service Item 是同一个)。
         项目档案页「新增一行」会带上 4 栏的值;那一组只有 1 行空白预填行的,直接填进那一行 */
      const v = a.values;
      const row = blankRow(svc, { item: clip(v?.item, 200).trim() || anchor?.item || serviceItemOf(svc) });
      if (v) { row.detail = clip(v.detail, 2000); row.qty = clip(v.qty, 80); row.note = clip(v.note, 2000); }
      const lone = same.length === 1 && !same[0].detail && !same[0].qty && !same[0].note && same[0].item === serviceItemOf(svc) ? same[0] : null;
      if (v && lone) { row.id = lone.id; rows.splice(rows.indexOf(lone), 1, row); }
      else rows.splice(anchor ? rows.indexOf(anchor) + 1 : rows.length, 0, row);
      logIt(p, u.name, 'job.add', { svc, item: row.item });
      break;
    }
    case 'editJobRow': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      ensureJobRows(p);
      const r = p.jobRecord!.find((x) => x.id === a.id);
      if (!r) throw new ValidationError('这一行已经不在了,请刷新');
      if (a.field === 'svc') {
        const to = String(a.value || '');
        if (to && !p.packages.some((x) => x.svc === to)) throw new ValidationError('这个项目没有这项业务');
        if (r.svc && !isHw(r.svc) && p.packages.some((x) => x.svc === r.svc) && p.jobRecord!.filter((x) => x.svc === r.svc).length <= 1) {
          throw new ValidationError('每个业务至少保留一行 / Each service keeps at least one row');
        }
        r.svc = to;
        /* REQ-053:归到硬件业务 = 那个业务第一份的额外项目;归到软件就不带 pk */
        const first = isHw(to) ? p.packages.find((x) => x.svc === to) : undefined;
        if (first?.id) r.pk = first.id; else delete r.pk;
        logIt(p, u.name, 'job.move', { item: r.item, svc: to });
        break;
      }
      if (!['item', 'detail', 'qty', 'note'].includes(a.field)) throw new ValidationError('无效的栏位');
      const was = r[a.field];
      r[a.field] = clip(a.value, a.field === 'qty' ? 80 : a.field === 'item' ? 200 : 2000);
      if (was !== r[a.field]) logIt(p, u.name, 'job.edit', { svc: r.svc, item: r.item, col: a.field });
      break;
    }
    case 'removeJobRow': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      ensureJobRows(p);
      const r = p.jobRecord!.find((x) => x.id === a.id);
      if (!r) break;
      const inProject = p.packages.some((x) => x.svc === r.svc);
      /* REQ-053:硬件的额外项目可以删到一行不剩 */
      if (inProject && !isHw(r.svc) && p.jobRecord!.filter((x) => x.svc === r.svc).length <= 1) {
        throw new ValidationError('每个业务至少保留一行 / Each service keeps at least one row');
      }
      p.jobRecord = p.jobRecord!.filter((x) => x.id !== r.id);
      logIt(p, u.name, 'job.remove', { svc: r.svc, item: r.item, detail: r.detail });
      break;
    }
    case 'pasteJobRows': {
      if (!canEditRecord(u, p)) throw new PermissionError('无编辑权限');   // REQ-073:Sales 也能改
      ensureJobRows(p);
      const got = rowsFromPaste(String(a.text || '').slice(0, 200_000), p);
      if (!got.length) throw new ValidationError('没有认出可以导入的行(从 Excel 复制 Service Item / Detail / Quantity / Special Notes 几栏)');
      if (p.jobRecord!.length + got.length > MAX_JOB_ROWS) throw new ValidationError(`最多 ${MAX_JOB_ROWS} 行 / At most ${MAX_JOB_ROWS} rows`);
      /* REQ-053:粘贴在某张硬件登记表卡的「额外项目」里 —— 全部归到那一份,不按 Service Item 去认业务 */
      const hwPk = a.pk ? p.packages.find((x) => x.id === a.pk) : undefined;
      if (a.pk && !hwPk) throw new ValidationError('这份业务已经不在了,请刷新');
      if (hwPk) {
        const rows = p.jobRecord!;
        const mine = rows.filter((r) => r.svc === hwPk.svc && jobRowPkg(p, r) === hwPk);
        let at = mine.length ? rows.indexOf(mine[mine.length - 1]) + 1 : rows.length;
        for (const row of got) { row.svc = hwPk.svc; row.pk = hwPk.id; rows.splice(at++, 0, row); }
        logIt(p, u.name, 'job.paste', { n: got.length, unmatched: 0 });
        break;
      }
      /* 按行追加到各自那一组的末尾;一组里只有那 1 行空白预填行的,直接用粘贴的顶掉它 */
      for (const row of got) {
        const rows = p.jobRecord!;
        const same = rows.filter((x) => x.svc === row.svc);
        if (same.length === 1 && !same[0].detail && !same[0].qty && !same[0].note && same[0].item === serviceItemOf(row.svc) && row.svc && !isHw(row.svc)) {
          rows.splice(rows.indexOf(same[0]), 1, row);
          continue;
        }
        const last = same[same.length - 1];
        rows.splice(last ? rows.indexOf(last) + 1 : rows.length, 0, row);
      }
      const unmatched = got.filter((x) => !x.svc).length;
      logIt(p, u.name, 'job.paste', { n: got.length, unmatched });
      break;
    }
    case 'removeServicePackage': {
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      /* REQ-079:和前端同一个判断 —— 只有 PD / BD;原因必填 */
      const rm = canRemovePkg(u, p, a.pkg);
      if (!rm.show) throw new PermissionError(PKG_PDBD_MSG);
      if (rm.last || !rm.ok) throw new ValidationError(rm.why || PKG_LAST_MSG);
      const reason = String(a.reason ?? '').trim().slice(0, PKG_REASON_MAX);
      if (!reason) throw new ValidationError(PKG_REASON_MSG);
      const plan = removalPlan(p, a.pkg);   // 删之前算(同类还剩几份)
      const inst = instOf(p, a.pkg);
      const labels = labelsBeforeDrop(p, pk);   // REQ-050:删了之后就算不出「LED-2」了
      p.packages.splice(a.pkg, 1);
      /* REQ-053:这一份的「额外项目」行留着(不删数据),去掉指向它的 pk —— 同类还有别的份就归到第一份那张卡下 */
      for (const r of p.jobRecord || []) if (r.pk && r.pk === pk.id) delete r.pk;
      /* REQ-044: 只去掉这个服务标签;不再属于任何服务的项进「已移除的项」(可恢复),不直接删 */
      const moved = dropSvc(p, pk.svc, { by: u.name, reason: `svc:${pk.svc}`, keepSvc: p.packages.some((x) => x.svc === pk.svc), inst: inst || undefined });
      if (moved) logIt(p, u.name, 'cl.pkgDrop', { svc: svcsText([pk.svc]) + (inst ? ' · ' + inst : ''), moved });
      /* REQ-050: 规格项只去掉那一格(有内容的进修改记录);只剩一份了就收回成一条 */
      syncCells(p, { by: u.name, labels, tplNames: tplNamesOf(p, tplForSvc) });
      /* services 是类型清单:只有该类型一份不剩时才从清单里摘掉 */
      if (!p.packages.some((x) => x.svc === pk.svc)) {
        p.services = (p.services || []).filter((x) => x !== pk.svc);
      }
      /* REQ-079:软件 4 栏表里这个业务的行一起删(同类还有别的份时留给那一份;硬件的额外项目行上面已经照旧处理) */
      if (plan.rows.length) p.jobRecord = (p.jobRecord || []).filter((r) => !plan.rows.includes(r.id));
      logIt(p, u.name, plan.rows.length ? 'pkg.removeWhyRows' : 'pkg.removeWhy', { svc: pk.svc, label: pk.label ? ' · ' + pk.label : '', reason, n: plan.rows.length });
      break;
    }
    case 'addCustomNode': {
      // §5: manual ad-hoc schedule node (sample / extra request)
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      const name = String(a.name || '').slice(0, 200).trim();
      if (!name) throw new ValidationError('请填写节点名称');
      const row = {
        id: newId(), no: '', phase: name, task: name, taskEn: name,
        owner: '', assignee: String(a.owner || '').slice(0, 120), weeks: 0, typical: '—', gate: '',
        freeze: false, status: 'todo' as const, note: '', s: schedDay(a.date), e: schedDay(a.date),
        custom: true,
      };
      const at = typeof a.atIdx === 'number' && a.atIdx >= 0 && a.atIdx < pk.schedule.length ? a.atIdx + 1 : pk.schedule.length;
      pk.schedule.splice(at, 0, row);
      logIt(p, u.name, 'sched.customNode', { name });
      break;
    }
    case 'setSchedStyle': {
      // REQ-018: which schedule template this project uses (view + export)
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      if (!['classic', 'weeks', 'dates'].includes(a.value)) throw new ValidationError('无效的排期样式');
      p.schedStyle = a.value;
      break;
    }
    case 'addSpecialRow': {
      // REQ-018 style B: red milestone / holiday band rows
      if (!canSched(u, p)) throw new PermissionError('无编辑权限');
      const pk = p.packages[a.pkg];
      if (!pk) throw new ValidationError('无效的服务包');
      const text = String(a.text || '').slice(0, 200).trim();
      if (!text) throw new ValidationError('请填写内容');
      pk.schedule.push({
        id: newId(), no: '', phase: text, task: text, taskEn: text,
        owner: '', assignee: '', weeks: 0, typical: '—', gate: '', freeze: false,
        status: 'todo', note: '', s: schedDay(a.date), e: schedDay(a.date),
        kind: a.kind,
      });
      logIt(p, u.name, a.kind === 'holiday' ? 'sched.holiday' : 'sched.gate', { text });
      break;
    }
    case 'setArchived': {
      if (!canAssign(u, p)) throw new PermissionError('仅 PD/BD 可归档项目');
      p.archived = !!a.value;
      /* REQ-045: 记下谁、何时、为什么;手动取消归档后,撤回开票也不会再动它 */
      if (p.archived) { p.archivedAt = Date.now(); p.archivedBy = u.name; p.archiveReason = 'manual'; }
      else { delete p.archivedAt; delete p.archivedBy; delete p.archiveReason; }
      logIt(p, u.name, p.archived ? 'proj.archive' : 'proj.unarchive');
      break;
    }
    /* ===== REQ-063 修改记录 =====
       记 / 改 / 删之后按规则重排收费状态(只动免费 / 待报价的;已出报价 / 已确认 / 免收的不动)。
       不碰完工审批、Variation、报价、Finance 的任何字段。 */
    case 'addRevision': {
      const pk = revPkg(p, a.pkg);
      if (!canRecordRev(u, p)) throw new PermissionError(REV_DENY);
      if (revsOf(pk).length >= MAX_REVS) throw new ValidationError(`一个服务包最多记 ${MAX_REVS} 条 / At most ${MAX_REVS} entries per service`);
      const now = Date.now();
      const r = { id: newId(), src: revSrcOf(a.src), date: revDateOf(a.date), note: revTextOf(a.note, ['修改内容', 'What changed'], 2000), by: u.name, at: now };
      pk.revisions = [...revsOf(pk), r];
      recompute(pk, ctx.rev || DEFAULT_REV_RULES, now);
      const saved = pk.revisions[pk.revisions.length - 1];
      logIt(p, u.name, r.src === 'client' ? 'rev.add' : 'rev.addInternal', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', revFee: saved.fee || '' });
      break;
    }
    case 'editRevision': {
      const { pk, r } = getRev(p, a.pkg, a.id);
      if (isRound(r)) throw new ValidationError('按轮记的记录在卡片上直接改 / Edit a round on its own card');
      if (!canEditRev(u, p, r)) throw new PermissionError(canRecordRev(u, p)
        ? '只能改自己记的、还没出报价的那一轮 / You can only edit your own entries that are not yet quoted'
        : REV_DENY);
      /* 先全部校验,再一起改 */
      const src = a.src !== undefined ? revSrcOf(a.src) : r.src;
      if (src !== r.src && r.fee && SETTLED.includes(r.fee)) throw new ValidationError('已出报价 / 已确认 / 免收的轮不能改来源 / A quoted, confirmed or waived round cannot change source');
      const date = a.date !== undefined ? revDateOf(a.date) : r.date;
      const note = a.note !== undefined ? revTextOf(a.note, ['修改内容', 'What changed'], 2000) : r.note;
      r.src = src; r.date = date; r.note = note;
      r.editedBy = u.name; r.editedAt = Date.now();
      recompute(pk, ctx.rev || DEFAULT_REV_RULES, r.editedAt);
      const n = roundMap(pk).get(r.id);
      logIt(p, u.name, n ? 'rev.edit' : 'rev.editInternal', { svc: pk.svc, n: n ?? '' });
      break;
    }
    case 'deleteRevision': {
      const { pk, r } = getRev(p, a.pkg, a.id);
      if (!canEditRev(u, p, r)) throw new PermissionError(canRecordRev(u, p)
        ? '只能删自己记的、还没出报价的那一轮 / You can only delete your own entries that are not yet quoted'
        : REV_DENY);
      const n = roundMap(pk).get(r.id);
      /* REQ-065:有附件的一轮先把附件删掉;后面已经有新一轮的不能删(上一轮记到下一轮的意见已经带过去了) */
      if (isRound(r)) {
        if (partsOf(r).some((x) => (x.files || []).length)) throw new ValidationError('这一轮有附件,先把附件删掉再删这一轮 / Remove the attachments before deleting this round');
        const all = revsOf(pk).filter(isRound);
        if (all[all.length - 1] !== r) throw new ValidationError('后面已经有新的一轮,不能删中间的 / A later round exists — only the latest round can be deleted');
      }
      pk.revisions = revsOf(pk).filter((x) => x.id !== r.id);
      recompute(pk, ctx.rev || DEFAULT_REV_RULES, Date.now());   // 后面的轮次自动前移,收费状态按新轮次重算
      logIt(p, u.name, n ? 'rev.remove' : 'rev.removeInternal', { svc: pk.svc, n: n ?? '', note: r.note.slice(0, 60) });
      break;
    }
    case 'setRevFee': {
      const { pk, r } = getRev(p, a.pkg, a.id);
      if (r.src !== 'client' || !r.fee || r.fee === 'free') throw new ValidationError('这一轮不收费 / This round is not chargeable');
      const now = Date.now();
      if (a.fee === 'quoted' || a.fee === 'confirmed') {
        if (!canQuoteRev(u, p)) throw new PermissionError('只有 Sales、PD / BD 能改报价状态 / Only Sales and PD / BD can update the quote status');
        if (a.fee === 'quoted') {
          if (r.fee !== 'due') throw new ValidationError('只有「待 Sales 报价」的轮能标「已出报价」 / Only a round awaiting a quote can be marked quoted');
          r.fee = 'quoted'; r.quotedAt = now; r.quotedBy = u.name;
        } else {
          if (r.fee !== 'quoted') throw new ValidationError('先标「已出报价」,客户确认后再点「客户已确认」 / Mark it quoted first');
          r.fee = 'confirmed'; r.confirmedAt = now; r.confirmedBy = u.name;
        }
      } else if (a.fee === 'waived') {
        if (!canWaiveRev(u, p)) throw new PermissionError('只有 PD / BD 能批准免收 / Only PD / BD can waive a charge');
        if (r.fee === 'waived') throw new ValidationError('这一轮已经免收了 / Already waived');
        const why = revTextOf(a.reason, ['免收原因', 'Reason for waiving'], 500);   // 先校验,再改
        r.fee = 'waived'; r.waivedAt = now; r.waivedBy = u.name; r.waiveReason = why;
      } else throw new ValidationError('无效的收费状态 / Invalid status');
      delete r.dueAt;
      logIt(p, u.name, 'rev.fee', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', revFee: r.fee });
      break;
    }
    /* ===== REQ-065 修改记录:一轮一条(含各方意见)=====
       新记录和 REQ-063 的老记录放在同一个数组里(带 v = 2);src 由原因推出来,所以轮次 / 收费 / Sales 待办 / KPI 沿用 REQ-063。
       谁能记:PD / BD、项目负责 PM(canRecordRev);撤回一步只有 PD / BD。 */
    case 'roundStart': {
      const pk = revPkg(p, a.pkg);
      if (!canRecordRev(u, p)) throw new PermissionError(REV_DENY);
      if (revsOf(pk).length >= MAX_REVS) throw new ValidationError(`一个服务包最多记 ${MAX_REVS} 条 / At most ${MAX_REVS} entries per service`);
      if (!canStartRound(pk)) throw new ValidationError('上一轮还没出图,出图后才能开始下一轮 / The previous round is not delivered yet — deliver it before starting the next');
      const rules = roundRules(ctx);
      const now = Date.now();
      const date = revDateOf(a.date);
      const dueDate = revDateOf(a.dueDate);
      if (dueDate < date) throw new ValidationError('意见截止日期不能早于小样发出日期 / The cut-off cannot be before the sample was sent');
      const r: Revision = {
        id: newId(), v: 2, src: 'client', date, note: '', by: u.name, at: now,
        sample: revTextOf(a.sample, ['小样版本', 'Sample version'], 80), sources: sourcesForNew(pk, rules), parts: [],
        dueDate, dueTime: roundTime(a.dueTime, rules), causes: ['client'], status: 'collecting',
      };
      /* 上一轮发客户确认之后又来的意见:带进这一轮 */
      for (const prev of revsOf(pk).filter(isRound)) for (const l of lateOpen(prev)) {
        if (!sourcesOf(r).some((x) => x.id === l.src)) { const s = sourcesOf(prev).find((x) => x.id === l.src); r.sources!.push(s ? { ...s } : { id: l.src, zh: l.src, en: l.src }); }
        const part = partOf(r, l.src);
        part.text = part.text ? `${part.text}\n${l.text}` : l.text;
        part.date = part.date || l.date; part.none = false; part.by = l.by; part.at = l.at;
        l.movedTo = r.id;
      }
      pk.revisions = [...revsOf(pk), r];
      recompute(pk, ctx.rev || DEFAULT_REV_RULES, now);
      logIt(p, u.name, 'round.start', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', revFee: r.fee || '', sample: r.sample || '' });
      break;
    }
    case 'roundEdit': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status === 'delivered' && !isFull(u)) throw new PermissionError('已出图的一轮只有 PD / BD 能改 / Only PD / BD can change a delivered round');
      const rules = roundRules(ctx);
      /* 先全部校验,再一起改 */
      const sample = a.sample !== undefined ? revTextOf(a.sample, ['小样版本', 'Sample version'], 80) : r.sample;
      const date = a.date !== undefined ? revDateOf(a.date) : r.date;
      const dueDate = a.dueDate !== undefined ? revDateOf(a.dueDate) : r.dueDate;
      const dueTime = a.dueTime !== undefined ? roundTime(a.dueTime, rules) : r.dueTime;
      if (dueDate && dueDate < date) throw new ValidationError('意见截止日期不能早于小样发出日期 / The cut-off cannot be before the sample was sent');
      const causes = a.causes !== undefined ? cleanCauses(a.causes) : r.causes || [];
      if (!causes.length) throw new ValidationError('原因至少选一个 / Pick at least one cause');
      const src = srcOfCauses(causes);
      if (src !== r.src && r.fee && SETTLED.includes(r.fee)) throw new ValidationError('已出报价 / 已确认 / 免收的轮不能改成内部原因 / A quoted, confirmed or waived round cannot become internal-only');
      const key = a.key !== undefined ? String(a.key ?? '').trim().slice(0, 80) : r.key || '';
      let count = r.count;
      if (a.count !== undefined) {
        if (a.count === null || (a.count as unknown) === '') count = undefined;
        else { const n = Math.round(Number(a.count)); if (!Number.isFinite(n) || n < 0 || n > 9999) throw new ValidationError('「共约几条」要是 0 – 9999 的整数 / “About how many items” must be 0 – 9999'); count = n; }
      }
      const keyChanged = key !== (r.key || '');
      r.sample = sample; r.date = date; r.dueDate = dueDate; r.dueTime = dueTime; r.causes = causes; r.src = src;
      if (key) r.key = key; else delete r.key;
      if (count === undefined) delete r.count; else r.count = count;
      r.editedBy = u.name; r.editedAt = Date.now();
      recompute(pk, ctx.rev || DEFAULT_REV_RULES, r.editedAt);
      if (keyChanged) logIt(p, u.name, key ? 'round.key' : 'round.keyOff', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', key });
      else logIt(p, u.name, 'round.edit', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '' });
      break;
    }
    case 'roundComment': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'collecting') throw new ValidationError(LATE_MSG);
      const s = roundSrc(r, a.src);
      const text = revTextOf(a.text, ['意见内容', 'Comment'], 4000);
      const date = revDateOf(a.date);
      const part = partOf(r, s.id);
      /* 同一来源多次给意见:接在同一段后面 */
      part.text = part.text.trim() ? `${part.text}\n${text}`.slice(0, 12000) : text;
      part.date = date; part.none = false; part.by = u.name; part.at = Date.now();
      logIt(p, u.name, 'round.comment', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', src: s.zh });
      break;
    }
    case 'roundPartEdit': {
      const { r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'collecting') throw new ValidationError(LATE_MSG);
      const s = roundSrc(r, a.src);
      const part = partOf(r, s.id);
      part.text = String(a.text ?? '').trim().slice(0, 12000);
      part.by = u.name; part.at = Date.now();
      break;
    }
    case 'roundNoComment': {
      const { r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'collecting') throw new ValidationError(LATE_MSG);
      const s = roundSrc(r, a.src);
      const part = partOf(r, s.id);
      if (a.on && part.text.trim()) throw new ValidationError('这个来源已经写了意见,不能标「本轮无意见」 / This source already has comments');
      part.none = !!a.on; part.by = u.name; part.at = Date.now();
      break;
    }
    case 'roundAddSource': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'collecting') throw new ValidationError(LATE_MSG);
      const name = revTextOf(a.name, ['来源名称', 'Source name'], 40);
      if (sourcesOf(r).some((x) => x.zh === name || x.en === name)) throw new ValidationError('已经有这个来源了 / This source is already listed');
      if (sourcesOf(r).length >= 20) throw new ValidationError('来源最多 20 个 / At most 20 sources');
      r.sources = [...sourcesOf(r), { id: `s${newId()}`, zh: name, en: name }];
      logIt(p, u.name, 'round.source', { svc: pk.svc, src: name });
      break;
    }
    case 'roundLate': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status === 'collecting') throw new ValidationError('这一轮还在收集意见,直接记进本轮 / This round is still collecting — add the comment to it');
      const s = roundSrc(r, a.src);
      const text = revTextOf(a.text, ['意见内容', 'Comment'], 4000);
      const date = revDateOf(a.date);
      if ((r.late || []).length >= 100) throw new ValidationError('记到下一轮的意见太多了 / Too many deferred comments');
      r.late = [...(r.late || []), { id: newId(), src: s.id, text, date, by: u.name, at: Date.now() }];
      logIt(p, u.name, 'round.late', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', src: s.zh });
      break;
    }
    case 'roundSend': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'collecting') throw new ValidationError('这一轮已经发过客户确认了 / This round was already sent for confirmation');
      if (!commentParts(r).length) throw new ValidationError('这一轮还没有记任何意见 / No comments recorded for this round yet');
      if (!(r.causes || []).length) throw new ValidationError('原因至少选一个 / Pick at least one cause');
      r.status = 'sent'; r.sentAt = Date.now(); r.sentBy = u.name;
      logIt(p, u.name, 'round.sent', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '' });
      break;
    }
    case 'roundClientOk': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'sent') throw new ValidationError('先「发客户确认」,客户回复后再点这里 / Send it for confirmation first');
      r.status = 'confirmed'; r.okAt = Date.now(); r.okBy = u.name;
      logIt(p, u.name, 'round.ok', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '' });
      break;
    }
    case 'roundDeliver': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (r.status !== 'confirmed') throw new ValidationError('客户确认之后才能记「已出图」 / Only a round the client has confirmed can be marked delivered');
      const raw = a.errors as unknown;
      const n = raw === '' || raw === null || raw === undefined ? NaN : Number(raw);
      if (!Number.isInteger(n) || n < 0 || n > 999) throw new ValidationError('出图要填「内部查出几处错误」(整数,可以是 0) / Enter how many errors the internal check found (a whole number; 0 is fine)');
      r.status = 'delivered'; r.outAt = Date.now(); r.outBy = u.name; r.errors = n;
      logIt(p, u.name, 'round.out', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '', errors: n });
      break;
    }
    case 'roundBack': {
      const { pk, r } = getRound(u, p, a.pkg, a.id);
      if (!isFull(u)) throw new PermissionError('只有 PD / BD 能撤回一步 / Only PD / BD can step a round back');
      const i = statusIdx(r.status);
      if (i === 0) throw new ValidationError('已经是第一步了 / Already at the first step');
      const all = revsOf(pk).filter(isRound);
      if (all[all.length - 1] !== r) throw new ValidationError('后面已经有新的一轮,不能撤回 / A later round exists — this one cannot be stepped back');
      if (r.status === 'delivered') { r.status = 'confirmed'; delete r.outAt; delete r.outBy; delete r.errors; }
      else if (r.status === 'confirmed') { r.status = 'sent'; delete r.okAt; delete r.okBy; }
      else { r.status = 'collecting'; delete r.sentAt; delete r.sentBy; }
      logIt(p, u.name, 'round.back', { svc: pk.svc, n: roundMap(pk).get(r.id) ?? '' });
      break;
    }
    case 'roundAttach': {
      const { r } = getRound(u, p, a.pkg, a.id);
      if (!ctx.file) throw new ValidationError('附件要从上传接口加 / Attachments are added through the upload endpoint');
      if (r.status === 'delivered') throw new ValidationError('已出图的一轮不能再加附件 / A delivered round takes no more attachments');
      const s = roundSrc(r, a.src);
      const part = partOf(r, s.id);
      if ((part.files || []).length >= 20) throw new ValidationError('一个来源最多 20 个附件 / At most 20 attachments per source');
      part.files = [...(part.files || []), ctx.file];
      break;
    }
    case 'roundDetach': {
      const { r } = getRound(u, p, a.pkg, a.id);
      if (!ctx.file) throw new ValidationError('附件要从删除接口删 / Attachments are removed through the file endpoint');
      const part = partsOf(r).find((x) => x.src === a.src);
      const f = part?.files?.find((x) => x.id === a.fileId);
      if (!part || !f) throw new ValidationError('找不到这个附件,请刷新 / Attachment not found — refresh');
      if (!isFull(u) && f.by !== u.name) throw new PermissionError('只有 PD / BD 和上传这个附件的人可以删 / Only PD / BD and the uploader can remove this attachment');
      part.files = part.files!.filter((x) => x.id !== a.fileId);
      break;
    }
    case 'reasonMeeting': {
      const pk = revPkg(p, a.pkg);
      if (!canRecordRev(u, p)) throw new PermissionError('只有 PD / BD 和项目负责 PM 能登记原因会 / Only PD / BD and the project PM can log the review meeting');
      if (pk.reasonMeeting) throw new ValidationError('这个服务包已经登记过原因会了 / Already logged for this service');
      const rules = ctx.rev || DEFAULT_REV_RULES;
      const n = clientRounds(pk);
      if (n < rules.reasonAt) throw new ValidationError(`客户修改还没到 ${rules.reasonAt} 轮 / Fewer than ${rules.reasonAt} client rounds`);
      pk.reasonMeeting = { at: Date.now(), by: u.name, note: revTextOf(a.note, ['原因会结论', 'Meeting conclusion'], 500), rounds: n };
      logIt(p, u.name, 'rev.meeting', { svc: pk.svc, n });
      break;
    }
    /* ===== REQ-064 交接会议 ===== */
    /* REQ-070:E1 / E4 / E5 是在邮箱里发的,平台不知道发没发 —— 发完在这里勾「已发」(记下谁、什么时候勾的)。
       谁能勾:PD / BD、负责 PM、后备 PM(和记修改记录的人一样)。勾错了可以取消。 */
    case 'mailTick': {
      if (!canRecordRev(u, p)) throw new PermissionError('只有 PD / BD 和项目负责 PM 能勾「已发」 / Only PD / BD and the project PM can tick “sent”');
      const tick = { at: Date.now(), by: u.name };
      if (a.mail === 'E1') {
        const m = (p.meetings || []).find((x) => x.id === a.meeting);
        if (!m?.done || m.lib || !coversOf(m.kind).includes('M1')) throw new ValidationError('E1 在 M1 交接会记录之后勾 / E1 is ticked on a recorded M1 handover meeting');
        if (a.on) m.e1 = tick; else delete m.e1;
        logIt(p, u.name, a.on ? 'mail.tick' : 'mail.untick', { mail: 'E1', what: m.done.zh, whatEn: m.done.en });
      } else if (a.mail === 'E4') {
        const pk = p.packages[Number(a.pkg)];
        if (!pk) throw new ValidationError('无效的服务包');
        const gi = gateRowIdx(pk, 'm3', ctx.meet?.rules || DEFAULT_MEETING_RULES);
        if (gi < 0) throw new ValidationError('这个业务没有「大图 / 正式生产前」的确认阶段，不用发 E4 / This service has no pre-final stage, so E4 does not apply');
        if (a.on) pk.e4 = tick; else delete pk.e4;
        logIt(p, u.name, a.on ? 'mail.tick' : 'mail.untick', { mail: 'E4', what: pk.svc, whatEn: pk.svc });
      } else if (a.mail === 'E5') {
        const { pk, r } = getRound(u, p, a.pkg, a.id);
        const n = roundMap(pk).get(r.id);
        if (n !== (ctx.rev || DEFAULT_REV_RULES).e5Round) throw new ValidationError('E5 只在该发它的那一轮上勾 / E5 is only ticked on the round it is due');
        if (a.on) r.e5 = tick; else delete r.e5;
        logIt(p, u.name, a.on ? 'mail.tick' : 'mail.untick', { mail: 'E5', what: `${pk.svc} 第 ${n} 轮`, whatEn: `${pk.svc} round ${n}` });
      } else throw new ValidationError('不认识的邮件 / Unknown email');
      break;
    }
    case 'meetTick': {
      const { s, m } = meetOf(p, ctx, a.key, u);
      if (!s.agenda.some((x) => x.id === a.item)) throw new ValidationError('这条议程已经不在了,请刷新 / This agenda item no longer exists — refresh');
      m.ticks = a.on ? [...new Set([...m.ticks, a.item])] : m.ticks.filter((x) => x !== a.item);
      /* REQ-078:整个项目一张的卡可能合了几条旧的(都没记录):取消勾选要从每一条里去掉 */
      if (!a.on) for (const o of s.merged || []) if (o !== m && !o.done) o.ticks = o.ticks.filter((x) => x !== a.item);
      break;   // 勾议程不记日志(太碎),记录会议时记一条
    }
    case 'meetAddAgenda': {
      const { s, m } = meetOf(p, ctx, a.key, u);
      const text = String(a.text ?? '').trim().slice(0, 200);
      if (!text) throw new ValidationError('请写议程内容 / Write the agenda item');
      if (m.own.length >= 20) throw new ValidationError('一次会议最多加 20 条 / At most 20 extra items per meeting');
      m.own.push({ id: 'o' + newId(), text });
      logIt(p, u.name, 'meet.agenda', { zh: s.zh, en: s.en, text });
      break;
    }
    case 'meetRemoveAgenda': {
      const { s, m } = meetOf(p, ctx, a.key, u);
      if (!m.own.some((x) => x.id === a.item)) throw new ValidationError('只能去掉给本项目加的那几条(模板里的在规则设置改) / Only items added for this project can be removed');
      m.own = m.own.filter((x) => x.id !== a.item);
      m.ticks = m.ticks.filter((x) => x !== a.item);
      break;
    }
    case 'meetRecord': {
      const { s, m } = meetOf(p, ctx, a.key, u);
      /* 勾没勾按这张卡看(REQ-078:旧项目几条合成一张时,勾选是合在一起的) */
      const left = s.agenda.filter((x) => !x.ticked && !m.ticks.includes(x.id));
      if (left.length) throw new ValidationError(`议程还有 ${left.length} 条没勾 / ${left.length} agenda item(s) not ticked yet`);
      const note = String(a.note ?? '').trim().slice(0, 4000);
      if (!note) throw new ValidationError('请写这次会议的要点 / Write the key points of the meeting');
      const date = String(a.date ?? '').trim() || localDay();
      if (!validDay(date)) throw new ValidationError('日期格式不对(要 YYYY-MM-DD) / Date must be YYYY-MM-DD');
      m.ticks = s.agenda.map((x) => x.id);
      if (s.project) m.pkgs = s.pkgs.map((x) => x.pk.id!);   // REQ-078:整个项目一次 —— 记下开会时讲的是哪些业务
      m.done = { at: Date.now(), by: u.name, date, note, zh: s.zh, en: s.en, whoZh: s.whoZh, whoEn: s.whoEn, outZh: s.outZh, outEn: s.outEn,
        agenda: s.agenda.map((x) => ({ id: x.id, zh: x.zh, en: x.en, ...(x.own ? { own: true } : {}) })) };
      logIt(p, u.name, 'meet.record', { zh: s.zh, en: s.en, date });
      break;
    }
    case 'meetEdit': {
      if (!canEditMeeting(u)) throw new PermissionError('记录后只有 PD / BD 能改 / Only PD / BD can change a recorded meeting');
      const m = (p.meetings || []).find((x) => x.id === a.id);
      if (!m?.done) throw new ValidationError('这次会议还没记录 / This meeting is not recorded yet');
      const note = a.note !== undefined ? String(a.note).trim().slice(0, 4000) : m.done.note;
      if (!note) throw new ValidationError('要点不能为空 / Key points are required');
      const date = a.date !== undefined ? String(a.date).trim() : m.done.date;
      if (!validDay(date)) throw new ValidationError('日期格式不对(要 YYYY-MM-DD) / Date must be YYYY-MM-DD');
      m.done = { ...m.done, note, date, editedAt: Date.now(), editedBy: u.name };
      logIt(p, u.name, 'meet.edit', { zh: m.done.zh, en: m.done.en });
      break;
    }
    case 'meetAdd': {
      if (!canAddMeeting(u, p)) throw new PermissionError('只有 PD / BD 和负责 PM 能给项目加会议 / Only PD / BD and the lead PM can add a meeting');
      const tpl = meetRules(ctx).library.find((t) => t.key === a.lib);
      if (!tpl) throw new ValidationError('可选会议库里没有这一种 / No such optional meeting');
      if ((p.meetings || []).length >= 60) throw new ValidationError('一个项目最多 60 次会议 / At most 60 meetings per project');
      const ids = p.packages.map((x) => x.id).filter((x): x is string => !!x);
      const pkgs = Array.isArray(a.pkgs) && a.pkgs.length ? [...new Set(a.pkgs.map(String))].filter((x) => ids.includes(x)) : ids;
      if (!pkgs.length) throw new ValidationError('请选这次会议讲哪个业务 / Pick the services this meeting covers');
      (p.meetings ||= []).push({ id: 'mt' + newId(), kind: tpl.key, lib: true, pkgs, ticks: [], own: [] });
      logIt(p, u.name, 'meet.add', { zh: tpl.zh, en: tpl.en || tpl.zh });
      break;
    }
    case 'meetRemove': {
      const m = (p.meetings || []).find((x) => x.id === a.id);
      if (!m) throw new ValidationError('找不到这次会议,请刷新 / Meeting not found — refresh');
      if (!(m.lib ? canAddMeeting(u, p) : canRecordMeeting(u, p, m.kind))) throw new PermissionError(MEET_DENY);
      if (m.done) throw new ValidationError('已记录的会议不能删 / A recorded meeting cannot be removed');
      p.meetings = (p.meetings || []).filter((x) => x.id !== a.id);
      if (m.lib) logIt(p, u.name, 'meet.remove', { kind: m.kind });
      break;
    }
    case 'meetSetPkgs': {
      const { s, m } = meetOf(p, ctx, a.key, u);
      /* REQ-078:M1、M2 整个项目一次,不分业务 */
      if (s.project) throw new ValidationError('M1、M2 整个项目只开一次,不用选业务 / M1 and M2 are held once for the whole project — no services to pick');
      const ids = p.packages.map((x) => x.id).filter((x): x is string => !!x);
      const pkgs = [...new Set((Array.isArray(a.pkgs) ? a.pkgs : []).map(String))].filter((x) => ids.includes(x));
      if (!pkgs.length) throw new ValidationError('至少选一个业务 / Pick at least one service');
      if (!s.lib) {
        const kinds = coversOf(s.kind);
        for (const id of pkgs) {
          const pk = p.packages.find((x) => x.id === id)!;
          const tk = tplsOf(meetRules(ctx), pk.svc).map((t) => t.key);
          if (!kinds.every((k) => tk.includes(k))) throw new ValidationError(`「${svcTitle(pk)}」没有这种会议 / “${SVC[pk.svc]?.en || pk.svc}” has no such meeting`);
          if (kinds.some((k) => meetingHeld(p, id, k))) throw new ValidationError(`「${svcTitle(pk)}」的这次会议已经开过了 / Already held for “${SVC[pk.svc]?.en || pk.svc}”`);
        }
        /* 一个业务同一种会议只在一张没记录的卡里:从别的卡挪过来 */
        for (const o of p.meetings || []) {
          if (o === m || o.lib || o.done || !coversOf(o.kind).some((k) => kinds.includes(k))) continue;
          o.pkgs = o.pkgs.filter((x) => !pkgs.includes(x));
        }
        p.meetings = (p.meetings || []).filter((o) => o === m || o.lib || o.done || o.pkgs.some((x) => ids.includes(x)));
      }
      m.pkgs = pkgs;
      logIt(p, u.name, 'meet.pkgs', { zh: s.zh, en: s.en, svcList: pkgs.map((id) => p.packages.find((x) => x.id === id)!.svc).join(',') });
      break;
    }
    case 'gateOverride': {
      if (!canEditMeeting(u)) throw new PermissionError('只有 PD / BD 能破例开工 / Only PD / BD can start without the meeting');
      const pk = revPkg(p, a.pkg);
      if (!GATE_KEYS.includes(a.gate)) throw new ValidationError('无效的会议阶段 / Invalid gate');
      const gi = gateRowIdx(pk, a.gate, meetRules(ctx));
      if (gi < 0) throw new ValidationError('这个业务这一步不卡会议 / This service has no meeting gate here');
      if ((pk.gateOverrides || []).some((o) => o.gate === a.gate)) throw new ValidationError('已经破例过了 / Already overridden');
      const miss = missingMeetings(p, pk, gi, meetRules(ctx)).filter((x) => x.gate === a.gate);
      if (!miss.length) throw new ValidationError('会议已经记录,不用破例 / The meeting is recorded — no override needed');
      const reason = String(a.reason ?? '').trim().slice(0, 500);
      if (!reason) throw new ValidationError('破例开工必须写原因 / A reason is required to start without the meeting');
      pk.gateOverrides = [...(pk.gateOverrides || []), { gate: a.gate, reason, by: u.name, at: Date.now() }];
      logIt(p, u.name, 'meet.override', { svc: pk.svc, kinds: miss[0].zh.join(' / '), task: pk.schedule[gi].task, reason });
      break;
    }
    case 'setGateRow': {
      if (!canEditMeeting(u)) throw new PermissionError('只有 PD / BD 能改会议卡在哪个阶段 / Only PD / BD can change which stage a meeting gates');
      const pk = revPkg(p, a.pkg);
      if (!GATE_KEYS.includes(a.gate)) throw new ValidationError('无效的会议阶段 / Invalid gate');
      const row = String(a.row ?? '');
      const r = row ? pk.schedule.find((x) => x.id === row) : null;
      if (row && (!r || !isStageRow(r))) throw new ValidationError('找不到这个阶段,请刷新 / Stage not found — refresh');
      const cur = (g: GateKey) => { const i = gateRowIdx(pk, g, meetRules(ctx)); return i >= 0 ? pk.schedule[i].id || '' : ''; };
      pk.gateRows = { m12: cur('m12'), m3: cur('m3'), [a.gate]: row };
      logIt(p, u.name, 'meet.gateRow', { svc: pk.svc, gate: a.gate === 'm12' ? 'M1 / M2' : 'M3', task: r ? r.task : '—' });
      break;
    }
    /* ===== REQ-066:已确认的资料又来了新版本 → 选处理方式 =====
       调整日期:受影响的阶段延长 days 天,后面的阶段一起顺延(cascade)或不动(只延长这一段,和下一阶段多重合);
       保持原日期 / 另开变更单收费:日期不变。三种都记一条延期记录(原因 = 客户设计变更;天数 = 交付日期推后了几天)。
       PM 发完 DC 邮件点「确认 · 邮件已发」才到这里。已完成的阶段不被顺延。 */
    case 'matHandle': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限 / No permission to edit this project');
      const pi = Number(a.pkg);
      const pk = p.packages[pi];
      if (!pk) throw new ValidationError('无效的服务包 / Invalid service');
      if (!isMatHow(a.how)) throw new ValidationError('请选处理方式 / Choose how to handle it');
      const days = Number(a.days);
      if (!Number.isInteger(days) || days < 0 || days > 60) throw new ValidationError('需要多做的天数填 0 – 60 的整数 / Extra days must be a whole number from 0 to 60');
      const stageId = String(a.stage ?? '');
      const st = pk.calendar?.stages.find((x) => x.id === stageId);
      const row = pk.schedule.find((r) => r.id === stageId && isStageRow(r));
      if (!st && !row) throw new ValidationError('找不到受影响的阶段,请刷新 / Stage not found — refresh');
      const stageZh = st?.name || row?.task || '', stageEn = st?.nameEn || row?.taskEn || stageZh;
      /* 哪一条新版本:已经记下的;或者现在记一版(只有「已确认」的资料才走这条路) */
      let c: MatChange | undefined;
      if (a.change) {
        c = changesOf(p).find((x) => x.id === a.change);
        if (!c) throw new ValidationError('找不到这条新版本(可能刚被别人处理或撤掉),请刷新 / New revision not found — refresh');
        if (c.done) throw new ValidationError('这条新版本已经处理过了 / This revision has already been handled');
      } else if (a.item) {
        const { it } = getItem(p, a.item);
        const t = cellTarget(it, a.cell);
        if (t.status !== 'confirmed') throw new ValidationError('只有「已确认」的资料才走「收到新版本」;还没确认的直接加一条收料记录 / Only confirmed materials take “New revision received” — otherwise just add a receipt');
        const made = pushReceipt(p, u.name, it, a.cell, { ...(a.rec || {}), status: 'received' });
        if (!made) throw new ValidationError('新版本的收到日期不能早于上一版 / The new revision cannot be dated before the previous one');
        c = made;
      } else throw new ValidationError('请先选一条新版本 / Pick the new revision first');
      const from = calDelivery(pk.calendar);
      let to = from, delta = 0;
      if (a.how === 'adjust') {
        const r = tryAdjust(pk, stageId, days, !!a.cascade);
        if (!r.ok) throw new ValidationError(`${planErrText(r.error, 'zh')} / ${planErrText(r.error, 'en')}`);
        const cal = pk.calendar!;
        if (JSON.stringify([r.boundaries, r.starts]) !== JSON.stringify([cal.boundaries, cal.starts || {}])) {
          cal.boundaries = r.boundaries;
          if (Object.keys(r.starts).length) cal.starts = r.starts; else delete cal.starts;
          cal.version += 1; cal.updatedAt = Date.now(); cal.updatedBy = u.name;
          delete cal.flowUndo;
          writeBack(p, pi);
          pk.delivery = r.to;
          /* 项目交付日原来就是这份业务的交付日(或者新日期更晚)→ 跟着改 */
          if (r.delta !== 0 && (!p.delivery || p.delivery === from || r.to > p.delivery)) {
            const was = p.delivery;
            p.delivery = r.to;
            if (was !== r.to) logIt(p, u.name, 'cal.delivery', { from: was, to: r.to });
          }
        }
        to = r.to; delta = r.delta;
      }
      const mail = dcMailKey(a.how, delta);
      const rec: DelayRec = {
        id: newDelayId(), at: Date.now(), by: u.name, date: localDay(), reason: 'client', days: Math.max(0, delta), ...(pk.id ? { pkg: pk.id } : {}),
        what: `${c.zh} v${c.ver}`, whatEn: `${c.en} v${c.ver}`,
        how: a.how === 'adjust' ? (a.cascade ? 'adjust.cascade' : 'adjust.only') : a.how,
        stage: stageZh, stageEn, extend: days, ...(from ? { from, to } : {}), mail, change: c.id,
      };
      p.delays = [...delaysOf(p), rec];
      c.done = { at: Date.now(), by: u.name, how: a.how, pkg: pk.id || '', stage: stageId, stageZh, stageEn, days, ...(a.how === 'adjust' ? { cascade: !!a.cascade } : {}), delta, mail, delay: rec.id };
      logIt(p, u.name, 'mat.handle', { item: rec.what, matHow: rec.how, task: stageZh, days: rec.days });
      break;
    }
    /* 保持原日期:客户回复了优先做哪些(第二天的提醒到此为止) */
    case 'matReply': {
      if (!canSched(u, p)) throw new PermissionError('无编辑权限 / No permission to edit this project');
      const c = changesOf(p).find((x) => x.id === a.change);
      if (!c || c.done?.how !== 'keep' || c.reply) throw new ValidationError('这条不需要再标「客户已回复」,请刷新 / Nothing to mark here — refresh');
      c.reply = { at: Date.now(), by: u.name };
      logIt(p, u.name, 'mat.reply', { item: `${c.zh} v${c.ver}` });
      break;
    }
    /* 另开变更单收费:Sales 已出 revised quotation */
    case 'matQuote': {
      if (!canQuoteRev(u, p)) throw new PermissionError('只有 Sales、PD / BD 能标「已出报价」 / Only Sales and PD / BD can mark it quoted');
      const c = changesOf(p).find((x) => x.id === a.change);
      if (!c || c.done?.how !== 'charge' || c.quote) throw new ValidationError('这条不需要再标「已出报价」,请刷新 / Nothing to mark here — refresh');
      c.quote = { at: Date.now(), by: u.name };
      logIt(p, u.name, 'mat.quote', { item: `${c.zh} v${c.ver}` });
      break;
    }
    /* 延期记录记错了:PD / BD 作废(不删,不再计数) */
    case 'voidDelay': {
      if (!isFull(u)) throw new PermissionError('只有 PD / BD 能作废延期记录 / Only PD / BD can void a delay record');
      const why = String(a.why ?? '').trim().slice(0, 200);
      if (!why) throw new ValidationError('请写作废原因 / Give a reason for voiding');
      const d = delaysOf(p).find((x) => x.id === a.id);
      if (!d || d.void) throw new ValidationError('找不到这条延期记录(或已经作废),请刷新 / Delay record not found — refresh');
      d.void = { at: Date.now(), by: u.name, why };
      logIt(p, u.name, 'delay.void', { item: d.what, days: d.days, reason: why });
      break;
    }
    /* REQ-076:「两周没有进展」里点「已联系客户」—— 写一句(必填)记进项目日志,算一次进展(从这天重新算)。
       负责 PM、后备 PM、PD / BD;别人 403。只在平台内,不发任何消息。 */
    case 'contactClient': {
      const mine = (p.owners || []).includes(u.name) || (!!p.backupPm && p.backupPm === u.name);
      if (!isFull(u) && !mine) throw new PermissionError('只有负责 PM、后备 PM、PD / BD 能记「已联系客户」 / Only the lead PM, backup PM or PD / BD can log a client contact');
      const note = String(a.note ?? '').trim().slice(0, 500);
      if (!note) throw new ValidationError('请写一句联系的情况(例如「客户说下周给立面」) / Write a line about the contact');
      logIt(p, u.name, 'contact.client', { note });
      break;
    }
    case 'dismissRisk': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      if (!a.key) throw new ValidationError('无效的风险标识');
      p.dismissedRisks = p.dismissedRisks || [];
      if (!p.dismissedRisks.includes(a.key)) {
        p.dismissedRisks.push(a.key);
        logIt(p, u.name, 'risk.dismiss', { key: a.key });
      }
      break;
    }
    case 'restoreRisk': {
      if (!canEdit(u, p)) throw new PermissionError('无编辑权限');
      p.dismissedRisks = (p.dismissedRisks || []).filter((k) => k !== a.key);
      logIt(p, u.name, 'risk.restore', { key: a.key });
      break;
    }
    default:
      throw new ValidationError('未知操作');
  }
  /* REQ-102:交接已提交、PM 还没接单 —— 没锁过就把 Job Record 锁一份,锁过、这次改动动了 Job Record 就重新锁;
     PM 接单 → 冻结,之后谁做什么都不再变(lib/qty102.ts)。只有这里和批量导入(db.ts)会写 p.qtyLock,没有改它的动作。 */
  const q102 = syncLock102(p, Date.now());
  if (q102 === 'lock' || q102 === 'freeze') {
    /* 动态里记一条,排在这次动作自己的记录(「提交交接」「PM 接单」)下面:最新一条还是那个动作本身 */
    const k = q102 === 'lock' ? 'job.qtyLock' : 'job.qtyFreeze', params = { n: p.qtyLock!.rows.length };
    p.log = p.log || [];
    const at = top102 ? p.log.indexOf(top102) : p.log.length;
    p.log.splice(at < 0 ? 0 : at, 0, { at: Date.now(), by: u.name, text: logZh(k, params), k, p: params });
    if (p.log.length > 200) p.log.length = 200;
  }
  /* REQ-066:这次改动让某份业务的第一个阶段开始了 → 锁定原计划(之后改日期才算延期) */
  for (const pk of p.packages || []) {
    if (!pk.plan0 && lockBaselines({ ...p, packages: [pk] } as Project, u.name, Date.now(), 'start')) {
      logIt(p, u.name, 'plan.lock', { svc: pk.svc, to: pk.plan0!.delivery });
    }
  }
  /* v2.2 §5.1/§5.2: keep the derived Production/Commercial status fresh after
     every mutation (stage is derived at read time via projStage). */
  const d = deriveStatuses(p);
  p.productionStatus = d.productionStatus;
  p.commercialStatus = d.commercialStatus;
}
