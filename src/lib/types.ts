/* ===== Shared domain types (mirrors validated prototype v9 data model) ===== */

import type { ReasonMeeting, Revision } from './revisions';
import type { GateOverride, Meeting } from './meetings';

export type Role = 'director' | 'bd' | 'sales' | 'pm' | 'member' | 'viewer' | 'finance';

/* ===== Post-sales workflow (v2.2 Version 1A) ===== */
/* Production track: how far the production work has got (KPIs read this). */
export type ProductionStatus = 'in_progress' | 'completion_review' | 'production_completed';
/* Commercial track: invoicing / payment (board Payment Risk reads this). */
export type CommercialStatus =
  | 'not_ready' | 'pending_invoice' | 'invoiced' | 'payment_pending' | 'payment_received' | 'overdue';

export type HandoverStatus = 'not_started' | 'submitted' | 'accepted';
export interface Handover {
  status: HandoverStatus;
  salesBrief: string; // scope / commercials brief written by Sales
  assignedPmId: string; // PM (name) the project is handed to
  submittedBy: string;
  submittedAt: number;
  briefingAt: number; // when PM accepted/was briefed
}

export type CompletionStatus = 'not_started' | 'submitted' | 'approved' | 'rejected' | 'changes_requested';
export interface CompletionReview {
  status: CompletionStatus;
  summary: string; // what was delivered (the "completion package")
  links: string; // final deliverable links / paths
  submittedBy: string;
  submittedAt: number;
  approval: { pdId: string; status: 'pending' | 'approved' | 'rejected' | 'changes_requested'; note: string; decidedAt: number };
}

export type VariationStatus = 'none' | 'pending' | 'reapproval' | 'resolved';
export interface SalesVerification {
  status: 'not_started' | 'verified' | 'variation';
  scopeMatches: boolean;
  jobOrderUpdated: boolean;
  variationStatus: VariationStatus;
  finalInvoiceAllowed: boolean;
  by: string;
  at: number;
}

export type InvoiceStatus = 'pending_finance' | 'issued' | 'cancelled';
export type PaymentStatus = 'pending' | 'partial' | 'received' | 'overdue';
export interface InvoiceClose {
  invoiceRef: string;
  issuedDate: string; // ISO
  dueDate: string; // ISO — Payment Due Date
  invoiceStatus: InvoiceStatus;
  paymentStatus: PaymentStatus;
  financeNote: string;
  issuedBy?: string; // REQ-045: 谁点的「已开 Invoice」
}

export type RiskLevel = 'none' | 'watch' | 'high';
export interface PaymentRisk {
  depositRequired: boolean;
  depositStatus: 'none' | 'pending' | 'received';
  level: RiskLevel;
  resolvedAt: number;
}

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
  email: string;
  position: string; // job title, e.g. "Senior PM" / "3D Artist"
  mustChangePassword?: boolean; // forced password change on next login
  disabled?: boolean; // account deactivated (e.g. departure) — cannot sign in
  avatar?: string; // dataURL of an uploaded profile photo (else initials fallback)
  pointCap?: number; // workload ceiling in points; overload shows a red warning
  deletedAt?: number; // REQ-051: deleted (after handing work over) — kept so history still shows the name, marked 「(已删除)」
}

export type ScheduleStatus = 'todo' | 'wip' | 'done' | 'block';
export type ChecklistStatus =
  | 'pending'
  | 'received'
  | 'confirmed'
  | 'na'
  | 'revision'
  | 'rejected';

export interface ScheduleRow {
  id?: string; // stable key so reorder/delete don't remount the wrong DOM row
  no: string;
  phase: string;
  task: string;
  taskEn: string;
  owner: string; // role label, e.g. "Audax / Client"
  assignee: string; // individual person name
  weeks: number;
  typical: string;
  typicalEn?: string;   // REQ-041: 典型工期的英文;缺省时回落到中文那一份
  gate: string;
  gateEn?: string;      // REQ-041: 冻结点提示的英文;同上
  freeze: boolean;
  status: ScheduleStatus;
  note: string;
  s: string; // ISO start override
  e: string; // ISO end override
  delayNote?: string; // reason for a delay/date adjustment (shows a red mark)
  custom?: boolean; // §5: manually-inserted node (ad-hoc sample / extra request)
  /* REQ-018 style B: full-width annotation rows in the date-based template —
     'milestone' = red deadline note, 'holiday' = centred red holiday band */
  kind?: 'milestone' | 'holiday';
  /* REQ-070:这个阶段第一次变成「进行中 / 已完成」、变成「已完成」的时间(状态改回去时清掉)。
     闸门准时率、E4 按时发出要用;上线前就做完的阶段没有,不计入。 */
  startAt?: number;
  doneAt?: number;
}

/* ===== REQ-042: 一个信息项的一条「收料记录」 =====
   同一份文件在项目周期里会收到好几版(v01/v02/v03),以前只能记一条、
   后面覆盖前面,历史就没了。现在每收一次追加一条,最新的置顶标 Latest。 */
export interface ReceiptRecord {
  id: string;
  date: string;        // 收到日期 ISO
  fileName: string;    // 文件名称
  from: string;        // 来自(谁给的)
  via: string;         // 收到方式 Email / WhatsApp / …
  path: string;        // 保存路径(server location)—— 只记路径,不托管文件
  status: ChecklistStatus;
  remark: string;
  at: number;          // 录入时间,用于同日多条时的排序
  by: string;          // 谁录的(服务端写,不可改)
  /* 0917:Shermin PPT 第 5 页那一列。与 by 是两回事 —— 东西可能是 A 收的、
     B 代录的,多数时候同一个人,所以新建时默认填录入人,但可以改。
     老记录没有这一位,读出来是 undefined,显示成「—」,不去猜。 */
  receivedBy?: string; // 接收人
}

export interface ChecklistItem {
  id?: string; // stable key (survives add/remove/reorder without remounting)
  zh: string;
  en: string;
  status: ChecklistStatus;
  date: string;
  remark: string;
  received?: string; // REQ-013/019: what was received (file name / note) — filling it auto-sets Received + today
  shot?: string; // legacy single dataURL thumbnail (migrated into shots)
  shots?: string[]; // multiple dataURL thumbnails per item
  /* REQ-103:Latest Info 的图片(实际收到的东西、往来邮件的截图),和参考图 shots(要什么样的资料)分开存。没有图片时不存在 */
  infoShots?: string[];
  owner?: string; // responsible person (name), shown with an avatar
  highlight?: boolean; // mark this item's remark as important (bright colour)
  updatedAt?: number; // last time this item changed (for "last update" column)
  /* REQ-042: 全部收料记录,时间倒序(第 0 条 = Latest)。
     老数据由 migrate() 把原来那一条搬成第一条,原字段(status/date/received/
     remark)继续保留并跟着 Latest 走 —— 导出、KPI、看板那些地方读的还是它们,
     不需要跟着一起改。 */
  receipts?: ReceiptRecord[];
  /* REQ-044: 这一项哪些服务需要(如 ['cgi','scale'])。项目级共用清单靠它筛选;
     老的「每个服务包一份」结构里没有这一位。 */
  svcs?: string[];
  /* REQ-044: 同一种服务有两份(大堂 LED / 户外 LED)时,只属于其中一份的项记下是哪一份
     (= 那份的实例名,没有名字时是 #2、#3)。删掉那一份业务时据此把它移进「已移除的项」。 */
  inst?: string;
  /* REQ-050: 一项的「范围」和「填法」。
     scope:proj = 项目级(地址、联系人、图纸、时间节点),整个项目一条;
           inst = 规格项(屏幕尺寸、铁架、放置位置),同一业务的每一份各一格。来自模板。
     mode: sync = 几个业务共用一份(默认);sep = 单独填,每个业务一格。
     cells:分格时每格的内容,键 = 服务包 id(规格项)或业务 key(单独填)。没有分格时不存在,
           内容就在这一项本身上。
     history:修改记录 —— 合并重复项、改回同步时,没被采用的那份原样留在这里,不丢。 */
  scope?: 'proj' | 'inst';
  mode?: 'sync' | 'sep';
  cells?: Record<string, ClCell>;
  history?: ClHistory[];
  /* REQ-058:来自模板 —— sub 是项名下面的灰色分项(a / b),sec 是组内小标题(如「单元 · 建筑方提供」)。只是显示用 */
  sub?: string;
  subEn?: string;
  sec?: string;
  secEn?: string;
}

/* REQ-050: 一格的内容(和信息项本身同一套字段) */
export interface ClCell {
  status: ChecklistStatus;
  date: string;
  remark: string;
  received?: string;
  owner?: string;
  shots?: string[];
  infoShots?: string[];   // REQ-103:Latest Info 的图片
  receipts?: ReceiptRecord[];
  highlight?: boolean;
  updatedAt?: number;
}
/* REQ-050: 一项的修改记录。data = 当时没被采用的那一份(含收料记录),原样保存 */
export interface ClHistory {
  at: number;
  by: string;
  k: string;              // 'mig050.merge' 合并重复项 · 'sync' 改回同步 …
  text: string;           // 一句人话(中文)
  cell?: string;          // 那一份原来是哪一格 / 哪个实例
  data?: ClCell & { zh?: string; en?: string; id?: string };
}

/* REQ-044: 删服务包 / 删分类 / 删项时不直接删,先放进这里,可恢复 */
export interface RemovedClItem {
  item: ChecklistItem;
  group: string;
  groupEn: string;
  color: string;
  groupKey?: string;   // REQ-058:分组的 key,恢复时先按它找组
  at: number;
  by: string;
  reason: string;   // 'svc:<svc>' 删了服务包 · 'item' 删了这一项 · 'group' 删了分类 · 'reset' 套用模板 / 恢复默认
}

/* REQ-040: 日历式排期的落库形态。boundaries 是 N+1 个本地日期
   (N 个阶段的分界点),阶段起止 / 工期由它派生 —— 派生值不存,
   免得和 boundaries 对不上。 */
export interface CalendarStage {
  id: string;
  name: string;
  /* 出厂阶段名的英文位;用户改名后丢弃。老数据没有这一位,回落到 name。
     详见 docs/i18n-词条维护.md §3。 */
  nameEn?: string;
  tone: string;
  note?: string;
  /* REQ-046 / 047:默认工期(周),选开始日时按它排 */
  weeks?: number;
}
export interface CalendarSchedule {
  stages: CalendarStage[];
  boundaries: string[];      // ISO 本地日期
  version: number;           // 每存一次 +1,用来看改过几轮
  updatedAt: number;
  updatedBy: string;
  /* REQ-046:Exclude Holidays 开关随排期一起存(老数据没有 = 勾选,和原来默认一致) */
  excludeHolidays?: boolean;
  /* REQ-047:老 CGI 流程的排期,提示过一次「要换成新阶段吗」之后的选择;
     flowUndo = 换之前的阶段和日期(「撤销」用,撤销或再存一次后清掉) */
  flow047?: 'kept' | 'switched';
  flowUndo?: { stages: CalendarStage[]; boundaries: string[]; rows?: ScheduleRow[]; starts?: Record<string, string> };
  /* REQ-048:效果图 / 动画新默认阶段,提示过一次「要换成新阶段吗」之后的选择(和 flow047 分开:换的是另一套新阶段) */
  flow048?: 'kept' | 'switched';
  /* 项目级命名存档(替掉浏览器 localStorage) */
  archives?: { id: string; name: string; savedAt: string; stages: CalendarStage[]; boundaries: string[]; starts?: Record<string, string> }[];
  /* REQ-066:阶段自己的开始日(阶段 id → ISO)。没有这一位 / 没有某个阶段 = 接着上一阶段结束的第二天(和原来一样)。
     早于上一阶段的结束日 = 两个阶段重合。结束日还是 boundaries。见 schedule-planner/domain/overlap.ts */
  starts?: Record<string, string>;
}

/* ===== REQ-066 · 原计划 / 延期记录 / 新版资料 =====
   PlanBase:一份业务的「原计划」—— 第一个阶段标为开始的那一刻锁定(老项目 = 上线后第一次动它时的排期),之后不再变。
   DelayRec:一条延期记录。days = 交付日期推后了几天(阶段之间重合不算);只有 internal 计入 PM 的闸门准时率。
   MatChange:已确认的资料又收到新版本 —— 没有 done = 还没选处理方式。 */
export interface PlanBase {
  at: number;
  by: string;
  kind: 'start' | 'golive';
  stages: { id: string; name: string; nameEn?: string; s: string; e: string }[];
  delivery: string;
}
export type DelayReason = 'client' | 'material' | 'internal';
export type DelayHow = 'adjust.cascade' | 'adjust.only' | 'keep' | 'charge' | 'manual' | 'late';
export interface DelayRec {
  id: string;
  at: number;
  by: string;
  date: string;              // 记的那一天(本地日期)
  reason: DelayReason;
  days: number;              // 交付日期推后的天数,≥ 0
  pkg?: string;              // 服务包 id;没有 = 整个项目(资料逾期)
  svcs?: string[];           // 资料逾期:这项资料哪些业务要(排期页按它显示)
  what: string;              // 「景观平面 v2」/ 资料名 / 手动改日期
  whatEn?: string;
  how: DelayHow;
  stage?: string; stageEn?: string;   // 受影响的阶段(名字记下来,阶段后来改名也看得懂)
  extend?: number;           // 这个阶段多做几天
  lateDays?: number;         // 资料逾期:晚了几天
  from?: string; to?: string;         // 交付日期 from → to
  mail?: string;             // 带出的邮件(DC.date …);'' = 没有邮件
  note?: string;             // 内部:原因(必填);其他:补充说明
  change?: string;           // 对应哪一条新版资料(MatChange.id)
  item?: string; cell?: string;       // 资料逾期:哪一项资料(同一项只自动记一次)
  void?: { at: number; by: string; why: string };   // PD / BD 作废(不删,不再计数)
}
export type MatHow = 'adjust' | 'keep' | 'charge';
export interface MatChange {
  id: string;
  item: string;              // 信息项 id
  cell?: string;             // REQ-050 分格时是哪一格
  rc: string;                // 新版本那条收料记录的 id
  ver: number;               // 第几版
  zh: string; en: string;    // 资料名(记下来,清单项后来改名 / 移除也看得懂)
  date: string;              // 收到日期
  at: number;
  by: string;
  done?: {
    at: number; by: string; how: MatHow;
    pkg: string;             // 服务包 id
    stage: string; stageZh: string; stageEn: string;
    days: number;            // 需要多做几天
    cascade?: boolean;       // 调整日期:后面的阶段一起顺延
    delta: number;           // 交付日期推后了几天
    mail: string;
    delay: string;           // 对应的延期记录 id
  };
  reply?: { at: number; by: string };   // 保持原日期:客户已回复优先做哪些
  quote?: { at: number; by: string };   // 另开变更单收费:Sales 已出 revised quotation
}

export interface ChecklistGroup {
  group: string;
  groupEn: string;
  color: string;
  items: ChecklistItem[];
  /* REQ-058:稳定的分组 key(arch 建筑资料 / land 景观资料 / int 室内资料 / brief 销售 · 需求)。
     合并时先按 key、再按名字;老项目、老模板没有这一位,照旧按名字 */
  key?: string;
}

/* REQ-049: Job Record 的一行(4 栏,和 Sales 报价表一致)。存在项目上,svc = 属于哪种业务('' = 没对上业务) */
export interface JobRow {
  id: string;
  svc: string;
  item: string;    // Service Item
  detail: string;  // Detail
  qty: string;     // Quantity(文本:2 / 180s / 1 set / 5 spots)
  note: string;    // Special Notes
  /* REQ-053:硬件业务的「额外项目」行,记它属于哪一份服务包(packages[i].id)。软件行没有 */
  pk?: string;
}

/* R5-3: a scope / quotation line for a service package (from the sales job record) */
export interface ScopeItem {
  item: string; // e.g. "Hero Shot", "Indoor Facility Views"
  qty: string; // e.g. "4" (free text so "1 No." etc. is allowed)
  note: string; // special notes: resolution, inclusions, etc.
}

export interface ServicePackage {
  /* REQ-050: 服务包 id。信息清单的规格项按它分格(改实例名、删掉前一份都对得上);老数据由迁移补上 */
  id?: string;
  svc: string;
  start: string;
  delivery: string;
  buffer: number;
  owner: string;
  status: string;
  schedule: ScheduleRow[];
  /* REQ-044 起清单在项目上(Project.checklist)。这一位只有迁移前的老数据才有,
     读的时候会合并上去、原样备份到 Project.checklistLegacy。 */
  checklist?: ChecklistGroup[];
  resourceLinks?: string; // free text: web links / network paths to renders, VR, drone, models
  scopeItems?: ScopeItem[]; // R5-3: deliverables breakdown (item / qty / notes)
  record?: ServiceRecord; // business "资料 record" — single source for Job Record & Registers
  noCategories?: boolean; // REQ-014(老数据):以前按服务包;REQ-044 起是 Project.noCategories
  label?: string;         // REQ-026: 同类业务有多份时的实例名(如「大堂 LED」);留空则按序号显示
  /* REQ-077:谁来做 —— 深圳 / 第三方(新加业务时按「制作方默认」表填,上线时老数据按出厂表补),第三方公司名选填(≤ 60 字) */
  maker?: 'sz' | 'third';
  makerName?: string;
  /* REQ-038: PM 给这份业务选的积分档位。区间档(LED 3–7)再带上选定的分值。
     没选就按资料卡里的数自动落档;都判不出来就等 PM 选。 */
  pointTier?: { id: string; value?: number };
  /* REQ-040: 日历排期(stage-calendar-planner)。与老的 schedule 数组**并存** ——
     导出 / KPI / 进度统计读的都是 schedule,所以那套一行不动;
     日历排期是另一种排法,项目可以两种都用、也可以只用一种。
     只存 boundaries + 阶段 + 备注,起止和工期是派生值,不入库。 */
  calendar?: CalendarSchedule;
  /* REQ-048:日历上删掉的阶段,原来那一行有内容(负责人、状态、备注…)的挪到这里留底,只读显示 */
  scheduleLegacy?: (ScheduleRow & { removedAt?: number })[];
  /* REQ-048 上线迁移做了什么(回退脚本靠它还原):fromRows = 用阶段行生成了日历;
     rowsFromCal = 原来只在日历上排、阶段行还是模板原样,用日历重写了阶段行(原行在 prevRows);
     conflict = 两边都有内容,以阶段行为准重建日历,原日历在 prevCalendar(也进了存档) */
  mig048?: { at: number; kind: 'fromRows' | 'rowsFromCal' | 'conflict'; calVersion?: number; prevRows?: ScheduleRow[]; prevCalendar?: CalendarSchedule };
  /* REQ-063:修改记录(客户 / 内部,一轮一条)和「已开原因会」。老数据没有,按空处理(lib/revisions.ts) */
  revisions?: Revision[];
  /* REQ-070:「E4 大图前提醒 已发」的勾选(谁、什么时候勾的)。流程执行用 */
  e4?: { at: number; by: string };
  reasonMeeting?: ReasonMeeting;
  /* REQ-064:交接会议卡在哪一行前(行 id;'' = 不卡)。新建业务时按规则记下,PD / BD 可以在项目里改;
     老业务没有这一位 = 按规则里的「第几个阶段」现算。gateOverrides = 破例开工;addedAt = 这份业务什么时候加进项目的 */
  gateRows?: { m12?: string; m3?: string };
  gateOverrides?: GateOverride[];
  addedAt?: number;
  /* REQ-066:原计划(第一个阶段开始时锁定)。没有 = 还没开始,排期怎么改都不算延期 */
  plan0?: PlanBase;
}

/* business record attached to a service package (Job Record / Project Registers).
   status + updatedAt are structural; the rest are svc-specific string fields
   defined in lib/records.ts. */
export interface ServiceRecord {
  status?: string;
  updatedAt?: number;
  [k: string]: string | number | undefined;
}

/* ===== REQ-102 · 交接数量 ↔ 完成数量 =====
   QtyLock:交接时的那一份。rows = 4 栏行(软件的行和硬件的额外项目行),recs = 每份服务包的登记表(整份)。
   frozenAt = PM 接单的时间:有了它,这一份谁也改不了。backfill = 上线时补锁(升级前已经交接的项目)。 */
export interface QtyLockRow { id: string; svc: string; item: string; detail: string; qty: string; pk?: string }
export interface QtyLockRec { pk: string; svc: string; label?: string; rec: Record<string, string> }
export interface QtyLock { at: number; by: string; rows: QtyLockRow[]; recs: QtyLockRec[]; frozenAt?: number; backfill?: boolean }
/* QtyDone:PM 提交完成包时核对的结果。ho = 交接时(null = 交接后新增的行),fin = 实际完成,why = 原因;gone = 交接后删掉的行。
   recs = 提交那一刻硬件登记表里和交接时不一样的字段 */
export interface QtyDoneRow { id: string; svc: string; item: string; detail: string; ho: string | null; fin: string; why: string; pk?: string; gone?: boolean }
export interface QtyRecDiff { pk: string; svc: string; label?: string; key: string; ho: string; now: string }
export interface QtyDone { at: number; by: string; rows: QtyDoneRow[]; recs: QtyRecDiff[] }

export type DecisionStatus = 'pending' | 'approved' | 'rejected' | 'needinfo';

export interface DirectorUpdate {
  done: string;
  nextNodes: string;
  risks: string;
  needDirector: string;
  clientPending: string;
  budget: string;
  by: string;
  at: number;
  dDecision: string;
  dStatus: DecisionStatus;
  dDate: string;
  dBy: string;
}

export interface LogEntry {
  at: number;
  by: string;
  /* 写入时渲染好的中文那句。老记录只有它;新记录也留着 —— 导出、老客户端、
     以及将来词条被删的情况都还能读到一句人话。 */
  text: string;
  /* 操作日志 i18n:词条 key 与参数。老记录没有这两项,显示时原样用 text。 */
  k?: string;
  p?: Record<string, string | number | null | undefined>;
}

export interface Parties {
  mainContractor: string;
  architect: string;
  landscape: string;
  interior: string;
  creative: string;
}

/* R5-2: optional contact details for a company on the project (client, main
   contractor, etc.). All fields optional — captured on create or later. */
export interface ProjectContact {
  role: string; // 客户 Client / 总包 Main Con / 建筑师 Architect / ...
  company: string;
  person: string; // contact person name
  phone: string;
  email: string;
}

export type Difficulty = 'easy' | 'medium' | 'hard' | 'complex';

/* REQ-018: which schedule template the project renders/exports with.
   classic = the original phase editor; weeks = per-service grouped table with
   subtotals; dates = the Scale-Model date-range template. */
export type SchedStyle = 'classic' | 'weeks' | 'dates';

/* ===== REQ-054 售前接洽(Approach)=====
   open:在「售前接洽」列表;lost(未成交)/ merged(已并入别的项目):只读,在「已关闭」里;
   converted:转成了新的正式项目,从此和普通项目一样(编号在 serial 上)。 */
export type ApproachStatus = 'open' | 'lost' | 'converted' | 'merged';
export interface Approach {
  status: ApproachStatus;
  source: 'av';                  // 以后别的入口也能建,先只有 AV 立项询价
  createdAt: number;
  convertedAt?: number; convertedBy?: string;
  mergedInto?: string;           // 并入的项目 id
  mergedAt?: number; mergedBy?: string;
  lostAt?: number; lostBy?: string; lostReason?: string;
  reopenedAt?: number; reopenedBy?: string;
  legacySerial?: number;         // 上线迁移时去掉的原编号(回退用)
  inquiryLegacy?: Record<string, unknown>;   // 并入时合并掉的那条 AV 立项记录原样
}

export interface Project {
  id: string;
  serial?: number; // REQ-006: sequential project NO. (auto-assigned on create)
  quotationNo?: string; // REQ-031: 报价单号(非必填,纯文本如 Q-2026-0123)
  schedStyle?: SchedStyle;
  name: string;
  client: string;
  services: string[];
  stage: string;
  difficulty: Difficulty;
  points: number;
  /* REQ-038: 有人手填过积分。建项目时按难度自动播的种子分不算手填 ——
     只有它为 true 时,手填的分才盖过积分规则算出来的分。 */
  pointsManual?: boolean;
  owners: string[]; // PM names
  /* REQ-043: 这个项目的工程师。和 PM 一样是项目级的指派,一个项目一个人。
     可选 —— 老项目没有这个字段,读出来是 undefined,不迁移。 */
  engineer?: string;
  perm: string[]; // extra names with production edit permission
  /* REQ-062:跟项目 / 协助成员(新人实战)。不算负责 PM,不计 KPI / 积分。
     shadow = 只读;assist = 和编辑授权(perm)一样能改。 */
  trainees?: { name: string; mode: 'shadow' | 'assist'; at?: number; by?: string }[];
  /* REQ-064:交接会议(M1 / M2 / M3 和从可选会议库加的)。只存「勾了哪几条、要点、哪几个业务一起开」;
     模板在规则设置里。老项目没有这个字段 = 一次都没记(lib/meetings.ts) */
  meetings?: Meeting[];
  /* REQ-062:上线后有过新指派 / 改派负责 PM 的时间 —— 只对这些项目提醒「某业务还没有到可协助的负责 PM」(不追溯) */
  capCheckAt?: number;
  /* 服务端读项目列表时现算的(不存库):哪些业务还没有到「可协助」的负责 PM */
  capGaps?: string[];
  start: string;
  delivery: string;
  buffer: number;
  created: number;
  invoiced?: boolean; // 旧「已开票」开关;REQ-045 起只由「已开 Invoice」/「撤回开票」带着改
  archived?: boolean; // hidden from working views, kept for records/stats
  /* REQ-045: 谁、什么时候、为什么归档。invoiced = 开 Invoice 自动归档(撤回开票时
     自动取消);manual = PD / BD 手动归档。旧项目没有这几个字段。 */
  archivedAt?: number;
  archivedBy?: string;
  archiveReason?: 'invoiced' | 'manual';
  dismissedRisks?: string[]; // risk keys the team has marked handled/ignored
  /* REQ-067:复杂度(简单 / 标准 / 复杂,PD / BD 定;老项目没有 = 还没定)、后备 PM、
     指派时「已带复杂项目」的破例记录(PD / BD 写的原因)。负责 PM = owners[0] */
  complexity?: 'simple' | 'standard' | 'complex';
  backupPm?: string;
  teamOverrides?: { at: number; by: string; kind: 'complexLoad'; who: string; n: number; max: number; reason: string }[];
  /* REQ-066:延期记录(日期 / 原因 / 天数 / 处理 / 邮件)和「已确认的资料又来了新版本」。老项目没有 = 空 */
  delays?: DelayRec[];
  matChanges?: MatChange[];
  updatedAt?: number; // server-injected on read; used for conflict detection
  update: DirectorUpdate;
  parties: Parties;
  contacts?: ProjectContact[]; // R5-2/R5-4: company contact directory for this project
  log: LogEntry[];
  packages: ServicePackage[];
  /* ===== REQ-044 一个项目一张信息清单 =====
     每项的 svcs 说明哪些服务需要它,服务标签只是筛选。 */
  checklist?: ChecklistGroup[];
  noCategories?: boolean;                       // 无固定分类(项目级开关)
  /* REQ-058:包含室内部分 —— 不包含时「室内资料」(key = int)这一组照样存着,但不显示、不计数、不导出。
     3D VR/720、单元模型自动包含(见 interiorOn)。老项目没有 int 组,这一位不起作用 */
  includeInterior?: boolean;
  checklistLegacy?: { svc: string; label?: string; checklist?: ChecklistGroup[]; noCategories?: boolean }[];   // 迁移前各服务包的清单原样
  /* REQ-050: 合并「(#2)」重复项之前的清单原样(回退用),和迁移记录 */
  checklistLegacy050?: ChecklistGroup[];
  mig050?: { at: number; rows: number; merged: number; cells: number };
  checklistRemoved?: RemovedClItem[];           // 已移除的项(可恢复)
  /* REQ-049:Job Record 4 栏表(全部业务一张,按业务分组)。上线迁移时由各业务的旧字段 pk.record 转来;
     mig049 记迁移时间和转了几行(回退脚本看它) */
  jobRecord?: JobRow[];
  mig049?: { at: number; rows: number };
  /* REQ-053:硬件回到登记表 —— 迁移删掉的 4 栏行原样留在这里(回退脚本放回去);
     mig053 记迁移时间、删了几行、哪些行转成了额外项目(加了 pk) */
  jobRecordLegacy053?: (JobRow & { at: number; idx: number })[];
  mig053?: { at: number; removed: number; kept: string[] };
  /* REQ-054:售前接洽(AV 立项询价建的)—— 有这个字段、且没转成正式项目的,就是售前记录:没有编号、
     不进正式项目的列表和统计(lib/approach.ts) */
  approach?: Approach;
  /* REQ-102:交接时的数量(Sales 提交交接时锁一份,PM 接单后永远不变)和 PM 提交完成包时逐行填的「实际完成」。
     qtyDone = 最近一次提交的那份;以前提交的留在 qtyDoneLog 里。三样都只加不改 Job Record(lib/qty102.ts) */
  qtyLock?: QtyLock;
  qtyDone?: QtyDone;
  qtyDoneLog?: QtyDone[];
  /* ===== v2.2 Version 1A post-sales workflow ===== */
  version?: number; // server-injected optimistic-lock counter (CAS)
  workflowVersion?: number; // schema version of the workflow blocks below (1)
  handover?: Handover;
  completionReview?: CompletionReview;
  salesVerification?: SalesVerification;
  invoiceClose?: InvoiceClose;
  paymentRisk?: PaymentRisk;
  productionStatus?: ProductionStatus; // derived server-side
  commercialStatus?: CommercialStatus; // derived server-side
}

export type Stage = 'presales' | 'handover' | 'progress' | 'complete' | 'invoice';
