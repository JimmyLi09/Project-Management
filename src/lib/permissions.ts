/* ===== Role-based permissions (enforced server-side, mirrored client-side for UI) =====
   PD / BD  — full access: everything incl. assignment, points, decisions
   Sales    — presales / invoice / commercial info; production read-only; can create
   PM       — production edit on assigned projects
   Member   — only tasks assigned (👤) to them
   Viewer   — read-only */

import type { Project, Role, ScheduleRow, User } from './types';
import type { Revision } from './revisions';
import { ROLE_TERMS } from './terms';
import { permAllows, type PermModule } from './permTable';
import { isApproach, isClosedApproach } from './approach';
import { pmClosed } from './closeout';

/* ===== REQ-051:按角色的权限表 =====
   下面每个函数 = 权限表这一格放行(模块级:不可见 / 只读 / 可编辑)且原有业务规则放行。
   表的默认值就是原有规则的上限,所以没改表之前每个函数的结果和以前一样。
   PD / BD 在表里恒为可编辑。 */
export const canSeeModule = (u: Identity, m: PermModule) => permAllows(u, m, 'read');
export const canEditModule = (u: Identity, m: PermModule) => permAllows(u, m, 'edit');
/* 改某个项目的某一块内容:原有的 canEdit(PD / BD、负责人、编辑授权、项目工程师)且这一块可编辑 */
export const canEditIn = (u: Identity, p: Project, m: PermModule) => (canEdit(u, p) || (m === 'schedule' && backupEdits(u, p))) && canEditModule(u, m);

export interface Identity {
  name: string;
  role: Role;
}

export const identityOf = (u: User): Identity => ({ name: u.name, role: u.role });

export const isFull = (u: Identity) => u.role === 'director' || u.role === 'bd';

/* REQ-043: 项目上被点名的工程师,对这个项目和 PM 一样能改生产内容
   —— 「每个项目单独一个 engineer」,他就是这个项目的人,不是路过帮忙勾一行的。
   老项目没有 engineer 字段,这一条对它们恒为假,行为一个字没变。 */
export const canEdit = (u: Identity, p: Project) => !isClosedApproach(p) &&   // REQ-054:已关闭的售前记录只读
  !pmLocked(u, p) &&                                                              // REQ-057:进了开票 / 收尾,PM / Engineer 只读
  (isFull(u) || (p.owners || []).includes(u.name) || (p.perm || []).includes(u.name) || p.engineer === u.name
    || (p.trainees || []).some((t) => t.name === u.name && t.mode === 'assist'));   // REQ-062:协助成员和编辑授权一样能改

export const canCommercial = (u: Identity, _p?: Project) => isFull(u) || u.role === 'sales';

/* ===== REQ-073:Sales 可以改所有项目的 Job Record =====
   Job Record 是照着 Sales 的报价单填的,原来却只有 PD / BD、负责 PM、项目工程师、协助成员能改(canEdit),
   「编辑授权」(p.perm)在平台上又没有入口,所以 Sales 一个都改不了 —— 而权限表上这一格一直写着「可编辑」。
   现在:Sales 和 PD / BD 一样,不看是不是自己的项目,9 个动作都能做 ——
     setRecord(登记表 / 档案字段)、addScopeItem / editScopeItem / removeScopeItem(服务内容)、
     addJobRow / editJobRow / removeJobRow / pasteJobRows(4 栏表)、addServicePackage(加业务)。
   不变的:积分档(setPkgTier)、信息清单、排期、财务照旧不给 Sales;删业务(removeServicePackage)REQ-079 起只有 PD / BD(lib/pkgRemove.ts);
   PM / Engineer 的规则一个字没改(他们走的还是 canEdit);已关闭的售前记录谁都只读;权限表「项目档案 / Job Record」这一格照旧管得住
   (PD / BD 把 Sales 收到「只读」,这 9 个动作就又不能做了)。 */
export const canEditRecord = (u: Identity, p: Project) => canEdit(u, p) || (u.role === 'sales' && !isClosedApproach(p));
/* 页面上:再过权限表(和 canEditIn(u, p, 'record') 对 PD / BD / PM / Engineer 的结果一样,只多了 Sales) */
export const canEditRecordIn = (u: Identity, p: Project) => canEditRecord(u, p) && canEditModule(u, 'record');

/* ===== REQ-067:后备 PM =====
   能看到并操作这个项目的修改记录和排期(排期页上的交接会议也算),别的(清单、Job Record、项目信息……)只读。 */
export const isBackup = (u: Identity, p: Pick<Project, 'backupPm'>) => !!p.backupPm && p.backupPm === u.name;
export const backupEdits = (u: Identity, p: Project) => isBackup(u, p) && !isClosedApproach(p) && !pmLocked(u, p);

/* ===== REQ-043: 项目可见性 —— PM / Engineer 只看自己的项目 =====
   收窄的只有 pm 与 member 这两个「干活的」角色。director / bd 本来就看全部;
   sales 要跟自己没建过的单子、finance 要给所有项目开票、viewer 就是拿来旁观
   的 —— 项目上并没有「Sales 对接人」这类归属字段,硬把他们也收窄等于让他们
   看不见该管的项目。这三个角色保持看全部(0922 已确认)。

   归属的判据和 canEdit 用的是同一批数据:owners = PM,engineer = 这个项目的
   工程师(项目级指派,一个项目一个人),perm = 额外参与人。最后再兜一条「有
   一行任务点名指派给我」—— 没被指派为项目工程师、只是来帮一行忙的人,也得
   看得见那个项目,否则他连自己的待办都点不开。 */
export const isScopedRole = (u: Identity) => u.role === 'pm' || u.role === 'member';

/* ===== REQ-057:进了「5 开票 / 收尾」,PM / Engineer 这边就算归档了 =====
   PM 已经没事做,项目却一直挂在他的列表、待办、提醒里,要等 Sales / Finance 开完票
   (REQ-045 才正式归档)。所以对 PM / Engineer(和 REQ-043 收窄可见范围的是同两个
   角色)来说,进了这个阶段就视同归档、只读;Sales / Finance / PD / BD / Viewer 不变。
   每次算、不存库,也就不用迁移。KPI / 积分 / 时效统计不用它,照 p.archived 算 —— PM
   收尾的项目正是要算分的。 */
export const pmLocked = (u: Identity, p: Project) => isScopedRole(u) && pmClosed(p);
export const isArchivedFor = (p: Project, u: Identity) => !!p.archived || pmLocked(u, p);

export const isOnProject = (u: Identity, p: Project) =>
  (p.owners || []).includes(u.name)
  || p.engineer === u.name
  || (p.perm || []).includes(u.name)
  || (p.trainees || []).some((t) => t.name === u.name)   // REQ-062:跟项目(只读)/ 协助成员
  || isBackup(u, p)                                         // REQ-067:后备 PM
  || (p.packages || []).some((pk) => (pk.schedule || []).some((r) => r.assignee === u.name));

/* REQ-054:售前记录(还没转正式的)只给看得到「AV 方案成本」模块的人;REQ-043 的范围照旧 ——
   PM / Engineer 只看自己负责的,售前记录没有负责人,所以他们看不到 */
const approachOk = (u: Identity, p: Project) => !isApproach(p) || canSeeModule(u, 'avcost');
export const canSeeProject = (u: Identity, p: Project) => (!isScopedRole(u) || isOnProject(u, p)) && approachOk(u, p);

/* 服务端取项目、客户端过列表都走这一个口子 —— 列表 / 待办 / 统计 / 汇报 /
   档案 / 搜索全是从同一份 projects 派生出来的,所以在这里过一次就够了。 */
export const visibleProjects = <T extends Project>(u: Identity, ps: T[]): T[] =>
  ps.filter((p) => (!isScopedRole(u) || isOnProject(u, p)) && approachOk(u, p));

/* v2.2 §6/§7: Finance may edit invoice/payment status only (not production).
   PD/BD can view finance info but only Finance may change it (§7.2). */
export const isFinance = (u: Identity) => u.role === 'finance';
export const canEditFinance = (u: Identity) => u.role === 'finance' && canEditModule(u, 'finance');
/* REQ-045: 「已开 Invoice」/「撤回开票」—— Finance、Sales、PD / BD(= 原来能改开票
   信息或点「已开票」的人)。PM / Engineer 没有。 */
export const canMarkInvoice = (u: Identity, _p?: Project) => (isFinance(u) || canCommercial(u)) && canEditModule(u, 'finance');

/* REQ-054:售前记录不能指派 PM / 工程师、转交、归档(先转为正式项目) */
export const canAssign = (u: Identity, p?: Project) => isFull(u) && !(p && isApproach(p));

export const canStageTo = (u: Identity, p: Project, s: string) =>
  s === 'presales' || s === 'invoice' ? canCommercial(u, p) : canEdit(u, p);

export const canMeta = (u: Identity, p: Project) => !isClosedApproach(p) && (canEdit(u, p) || canCommercial(u, p)) && canEditModule(u, 'projects');

export const canRowEdit = (u: Identity, p: Project, row?: ScheduleRow) =>
  canEditModule(u, 'schedule') && !pmLocked(u, p)   // REQ-057:Engineer 改自己负责的那一行也一样拦
  && (canEdit(u, p) || backupEdits(u, p) || (u.role === 'member' && !!row && row.assignee === u.name));   // REQ-067:后备 PM

export const canDecide = (u: Identity) => isFull(u);

/* ===== REQ-063:项目修改记录 =====
   看:能看这个项目的人都能看。记一轮:PD / BD、项目负责 PM。
   改 / 删:PD / BD 任何一轮;负责 PM 只能改自己记的、而且收费状态还是「免费 / 待 Sales 报价」(内部的没有收费状态,随时可改)。
   已出报价 / 客户已确认:Sales、PD / BD。免收:只有 PD / BD(要写原因)。
   REQ-057 进了开票 / 收尾,PM 端只读(pmLocked);REQ-051 走「项目列表」模块的编辑权限。 */
export const canRecordRev = (u: Identity, p: Project) => !isClosedApproach(p) && !pmLocked(u, p)
  && (isFull(u) || (p.owners || []).includes(u.name) || isBackup(u, p)) && canEditModule(u, 'projects');   // REQ-067:后备 PM 也能记
export const canEditRev = (u: Identity, p: Project, r: Pick<Revision, 'by' | 'fee'>) => canRecordRev(u, p)
  && (isFull(u) || (r.by === u.name && (!r.fee || r.fee === 'free' || r.fee === 'due')));
export const canQuoteRev = (u: Identity, p?: Project) => (isFull(u) || u.role === 'sales') && canEditModule(u, 'projects') && !(p && isClosedApproach(p));
export const canWaiveRev = (u: Identity, p?: Project) => isFull(u) && !(p && isClosedApproach(p));

export const canCreate = (u: Identity) => (isFull(u) || u.role === 'sales') && canEditModule(u, 'projects');

/* REQ-008: only Sales / PD / BD may delete a project. PM & members can edit/add
   but never delete; viewer/finance cannot either. Server is the final authority. */
export const canDelete = (u: Identity) => (isFull(u) || u.role === 'sales') && canEditModule(u, 'projects');

export const canAdmin = (u: Identity) => isFull(u);

/* AV platform · LED spec v1.0 §11. PD/BD stand in for 管理员.
   销售 may start a project and upload drawings but not review them or export
   drawings; 人工校核 and 出图 belong to the PM — on projects they are assigned
   to. Without a project these answer the role-level question (what to show);
   with one, whether this person may act on that project. */
export const canUploadDrawing = (u: Identity, p?: Project) =>
  (isFull(u) || u.role === 'sales' || (u.role === 'pm' && (!p || canEdit(u, p)))) && canEditModule(u, 'avcost');
export const canReviewDrawing = (u: Identity, p?: Project) =>
  (isFull(u) || (u.role === 'pm' && (!p || canEdit(u, p)))) && canEditModule(u, 'avcost');
export const canExportLed = (u: Identity) => (isFull(u) || u.role === 'pm') && canEditModule(u, 'avcost');

/* Price library and costing. Cost prices are commercial data: production
   members and read-only viewers do not see them. Only PD / BD edit prices and
   company parameters (管理员, §11). Saving a configuration or a cost sheet is
   the project PM's job, like review. */
export const canViewPrices = (u: Identity) => u.role !== 'member' && u.role !== 'viewer' && canSeeModule(u, 'avcost');
export const canEditPrices = (u: Identity) => isFull(u);
/* AV-020 §3.7:规则包常数由 PD 逐项确认、发布 */
export const canConfirmRules = (u: Identity) => u.role === 'director';
export const canCostProject = (u: Identity, p?: Project) => canReviewDrawing(u, p);

/* ===== 字段级隔离(2026-09-30 定)=====
   「能进价格库 / 成本与报价」不等于「看得到每一个数」。这一层管的是数:

     PD / BD / 财务   成本价、售价、毛利全看
     Sales            只看售价与报价金额;成本价、毛利、公司毛利下限一概不看
     PM               连售价也不看 —— 只看方案和数量。成本单照旧由 PM 挑物料、
                      定数量、保存,但页面上没有任何单价和金额;确认成本改由
                      PD / BD 做(要看着毛利才确认得了)

   服务端按这里把字段拿掉再回给前端(server/avredact.ts),前端藏列只是
   跟着走 —— 前端藏起来而接口照样回数,等于没隔离。 */
export type PriceView = 'full' | 'list' | 'none';
export const priceView = (u: Identity): PriceView =>
  isFull(u) ? 'full' : !canSeeModule(u, 'avcost') ? 'none' : u.role === 'finance' ? 'full' : u.role === 'sales' ? 'list' : 'none';
export const canSeeCost = (u: Identity) => priceView(u) === 'full';
export const canSeeListPrice = (u: Identity) => priceView(u) !== 'none';
/** 确认成本单:得看得见毛利才谈得上确认,所以只给 PD / BD。 */
export const canConfirmCost = (u: Identity) => isFull(u);

/* 07 报价审批 (2026-09-26): sales or the project's PM put a quotation together
   and submit it; every quotation needs PD / BD approval before it goes out. */
/* 2026-09-30 字段级隔离:报价就是售价,PM 不看售价,所以 PM 不再发起报价。 */
export const canSubmitQuote = (u: Identity, _p?: Project) => (isFull(u) || u.role === 'sales') && canEditModule(u, 'avcost');
/** 报价页 / 报价接口 / 打印页:看得到售价的人才进得去。 */
export const canViewQuotes = (u: Identity) => canSeeListPrice(u);
export const canApproveQuote = (u: Identity) => isFull(u);

/* ===== REQ-022: who sees which part of the post-sales workflow =====
   Sales 管两头(交接、核对/开票/收款),PM 只管制作 —— 整张售后卡片对 PM
   完全不出现。这些只影响前端呈现:服务端 applyAction 里每个 action 自己的
   权限校验一条都没动,藏 UI 不等于放宽权限。

   注意 canEdit 对 PD/BD 也返回 true,不能拿它判断「是不是 PM」,否则 PD 会
   跟着被藏掉、无法审批 —— 判断 PM 一律用 isPM。 */
export const isPM = (u: Identity) => u.role === 'pm';
/* member / viewer / finance 只旁观,不参与生产也不发起售后 */
const isBystander = (u: Identity) => u.role === 'member' || u.role === 'viewer';

/* PM 整块不见;其余角色都看得到卡片(至少是顶部六步时间线) */
export const canSeeWorkflow = (u: Identity) => !isPM(u);
/* 顶部六步时间线:除 PM 外一律保留(只读),含 Finance 与 member/viewer */
export const canSeeWorkflowTimeline = (u: Identity) => !isPM(u);

export const canSeeHandoverBlock = (u: Identity) =>
  !isPM(u) && !isBystander(u) && u.role !== 'finance' && canCommercial(u);
export const canSeeCompletionBlock = (u: Identity) => isFull(u);
export const canSeeVerifyBlock = (u: Identity) =>
  !isPM(u) && !isBystander(u) && u.role !== 'finance' && canCommercial(u);
export const canSeeFinanceBlock = (u: Identity) =>
  !isPM(u) && !isBystander(u) && (isFull(u) || u.role === 'sales' || u.role === 'finance') && canSeeModule(u, 'finance');

/* 「提交完工」的新家:排期页底部,只给本项目的 PM 与全权角色 */
export const canSubmitCompletionHere = (u: Identity, p: Project) => canEditIn(u, p, 'schedule');

/* REQ-012: anyone who actually builds schedules/checklists may save one as a
   reusable template — that includes PM, who owns the production content.
   Viewer / member / finance can still read and apply, not save. */
export const canSaveTemplate = (u: Identity) => isFull(u) || u.role === 'sales' || u.role === 'pm';

/* Only the author or PD/BD may delete a shared template, so one person can't
   wipe another team's saved layout. */
export const canDeleteTemplate = (u: Identity, createdBy: string) => isFull(u) || u.name === createdBy;

/* REQ-041: 角色名的两语词条集中在 lib/terms.ts,这里只保留中文一份
   给旧调用点用;界面上取名请用 roleTerm(role, lang),不要直接读这张表
   —— 直接读等于把 EN 模式下的角色名又写死成中文。 */
export const ROLE_LABEL: Record<Role, string> = {
  director: ROLE_TERMS.director[0],
  bd: ROLE_TERMS.bd[0],
  sales: ROLE_TERMS.sales[0],
  pm: ROLE_TERMS.pm[0],
  member: ROLE_TERMS.member[0],
  viewer: ROLE_TERMS.viewer[0],
  finance: ROLE_TERMS.finance[0],
};

/* ===== REQ-035: 知识库 =====
   需求默认口径:总监 / PM 可编辑,其余角色只读 + 可导出。
   BD 与总监同权(平台里两者一直是一档),删除文档收得更紧一些 ——
   知识库是公司资产,误删一篇 SOP 比误改一篇代价大。 */
/* REQ-061 收紧:PM 能新建文档、导入、给任何文档加附件,但只能改自己建的文档、删自己上传的附件;
   删文档、更新首页地图、恢复旧版本只有 PD / BD。看、预览、下载、看版本历史人人都能。
   canEditKb 现在的意思是「能往知识库里加东西」(新建 / 导入 / 加附件)。 */
export const canEditKb = (u: Identity) => isFull(u) || u.role === 'pm';
export const canDeleteKb = (u: Identity) => isFull(u);
/* 改这一篇(正文、标题、标签、归类):PD / BD 任何一篇,PM 只能是自己建的 */
export const canEditKbDoc = (u: Identity, d: { createdBy?: string }) =>
  isFull(u) || (u.role === 'pm' && !!d.createdBy && d.createdBy === u.name);
/* 删这个附件:PD / BD 任何一个,PM 只能是自己上传的(老附件没有上传人 = 只有 PD / BD) */
export const canDeleteKbFile = (u: Identity, f: { uploadedBy?: string | null }) =>
  isFull(u) || (u.role === 'pm' && !!f.uploadedBy && f.uploadedBy === u.name);
export const canRevertKb = (u: Identity) => isFull(u);
export const canUpdateKbMap = (u: Identity) => isFull(u);
export const canManageKbPreviews = (u: Identity) => isFull(u);   // 「生成全部预览」、失败重试

/* REQ-036: 新人培训 —— 学员进度所有人都能看自己的,管理视图另判。
   REQ-062 起统一按新规则(JM 1112 确认):建 / 改 / 删路径只有 PD / BD;
   题库(老路径的考核题)由 PD / BD 和能当带教人的(Senior PM / PM Director)维护 —— 见 canEditQuizOnly;
   看全部人的进度只有 PD / BD,带教人看自己带的人(接口里另判)。 */
export const canEditTraining = (u: Identity) => isFull(u);
export const canSeeAllTraining = (u: Identity) => isFull(u);
/* 只改题目(不动标题、步骤、指派、及格线):能当带教人的 PM。pmLevel 由服务端查好传进来 */
export const canEditQuizOnly = (u: Identity & { pmLevel?: string }) => u.role === 'pm' && (u.pmLevel === 'senior' || u.pmLevel === 'director');
/* 具体到某一条路径:勾了「仅总监维护」的,PM 就碰不了了。
   题库和学员在同一批人里(全体 PM)的时候,这是唯一能真正把答案挡住的办法。 */
export const canEditPath = (u: Identity, adminOnly: boolean) =>
  (adminOnly ? isFull(u) : canEditTraining(u));
