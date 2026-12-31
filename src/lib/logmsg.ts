/* ===== 操作日志的两语词条 =====
   项目日志和永久审计记录原来是一句句写死的中文字符串,EN 模式下整片都是中文。
   这是全站 i18n 最后一块。

   做法:每条日志存 key + 参数,显示时按当前语言套模板。不存渲染好的句子 ——
   存句子的话,写的时候是哪种语言,以后就永远是哪种语言。

   老记录怎么办:不迁移。老行没有 key,只有当初写下的那句中文,照原样显示。
   日志是「谁在什么时候做了什么」的历史记录,不该被后来的翻译改写;何况参数
   已经揉进句子里了,想拆也拆不回来。所以新行有 key、老行没有,两种并存,
   renderer 认得出来。

   ===== 加一条日志的规矩 =====
   1. 在下面 LOG_MSG 里加一个 key,中英各一句;
   2. 变量写成 {name} 这样的槽位,值由 params 传;
   3. 服务端调用 logIt(p, by, 'key', { name: ... }),不要再自己拼字符串。

   槽位里有几个名字是「要按语言翻的」,见 TRANSLATED:
     {svc}     业务类型 key(cgi / led / …)→ 按语言出业务名
     {status}  {from} {to}  排期状态(todo/wip/done/block)
     {cl}      {clFrom} {clTo}  信息清单状态(pending/received/…)
   其余槽位原样填(人名、项目名、日期、数字)。 */

import { SVC } from './templates';
import { caseFieldTerm, caseStatusTerm, roleTerm } from './terms';
import { PERM_MODULES } from './permTable';
import type { Lang } from './i18n';

export type LogParams = Record<string, string | number | null | undefined>;

export interface LogLike {
  text: string;
  k?: string;
  p?: LogParams;
}

/* ---- 枚举型槽位:值是 key,显示要按语言翻 ---- */
const JOB_COL: Record<string, [string, string]> = {
  item: ['服务项目', 'Service Item'], detail: ['明细', 'Detail'], qty: ['数量', 'Quantity'], note: ['特别说明', 'Special Notes'],
};
const PERM_LEVEL: Record<string, [string, string]> = {
  none: ['不可见', 'Hidden'],
  read: ['只读', 'Read only'],
  edit: ['可编辑', 'Can edit'],
};
const SCHED_STATUS: Record<string, [string, string]> = {
  todo: ['待办', 'To do'],
  wip: ['进行中', 'In progress'],
  done: ['已完成', 'Done'],
  block: ['受阻', 'Blocked'],
};

const CL_STATUS: Record<string, [string, string]> = {
  pending: ['待收', 'Pending'],
  received: ['已收到', 'Received'],
  confirmed: ['已确定', 'Confirmed'],
  na: ['不适用', 'N/A'],
  revision: ['需修改', 'Revision'],
  rejected: ['已退回', 'Rejected'],
};

const svcTerm = (k: string, lang: Lang) => {
  /* REQ-053:「led · #2」这种带份号的也认,业务名照样按语言翻 */
  const [key, ...inst] = k.split(' · ');
  const v = SVC[key];
  return v ? (lang === 'zh' ? v.label : v.en) + (inst.length ? ' · ' + inst.join(' · ') : '') : k;
};
const AP_FIELD: Record<string, [string, string]> = {
  client: ['客户', 'client'], delivery: ['交付日', 'delivery date'], quotationNo: ['报价号', 'quotation no.'],
  location: ['地点', 'location'], notes: ['补充说明', 'notes'],
};
const JOB_FMT: Record<string, [string, string]> = { hw: ['硬件 · 登记表', 'hardware · register'], sw: ['软件 · 4 栏', 'software · 4 columns'] };

/* REQ-063 修改记录的收费状态 */
const REV_FEE: Record<string, [string, string]> = {
  free: ['免费', 'free'], due: ['应收费 · 待 Sales 报价', 'chargeable · awaiting Sales quote'],
  quoted: ['已出 revised quotation', 'revised quotation sent'], confirmed: ['客户已确认收费', 'client confirmed the charge'], waived: ['PD 批准免收', 'waived by PD'],
};
/* REQ-066 延期原因、新版资料的处理方式 */
const DELAY_REASON: Record<string, [string, string]> = {
  client: ['客户设计变更', 'client design change'], material: ['资料逾期', 'late material'], internal: ['内部', 'internal'],
};
const MAT_HOW: Record<string, [string, string]> = {
  'adjust.cascade': ['调整日期 · 后面的阶段一起顺延', 'dates adjusted · later stages shifted'],
  'adjust.only': ['调整日期 · 只延长这一段', 'dates adjusted · this stage only'],
  keep: ['保持原日期 · 请客户确认优先做哪些', 'date kept · client to confirm priorities'],
  charge: ['另开变更单收费', 'chargeable variation'],
};
/* REQ-067 复杂度 */
const CPLX: Record<string, [string, string]> = { simple: ['简单', 'Simple'], standard: ['标准', 'Standard'], complex: ['复杂', 'Complex'] };
const enumTerm = (map: Record<string, [string, string]>, v: string, lang: Lang) =>
  (map[v] ? map[v][lang === 'zh' ? 0 : 1] : v);
/* REQ-077 制作方:存的是「sz」或「third|公司名」 */
const MAKER: Record<string, [string, string]> = { sz: ['深圳', 'Shenzhen'], third: ['第三方', 'third party'] };
const makerTerm = (v: string, lang: Lang) => { const [m, ...n] = v.split('|'); const name = n.join('|'); return enumTerm(MAKER, m, lang) + (name ? ` · ${name}` : ''); };

const JUDGE_KIND: Record<string, [string, string]> = {
  drawing: ['施工图', 'drawing'], drawing_screenshot: ['施工图截图', 'drawing screenshot'], site_photo: ['现场照片', 'site photo'],
  render: ['效果图', 'render'], screenshot: ['其他截图', 'screenshot'], unrelated: ['与屏无关', 'unrelated'], none: ['未判断', 'not judged'],
};
const JUDGE_ENGINE: Record<string, [string, string]> = {
  vision: ['本机视觉模型', 'local vision model'], ocr: ['文字识别（本机视觉模型不可用）', 'OCR (local model unavailable)'],
  manual: ['手填（本机识别服务不可用）', 'manual (local recognition unavailable)'], running: ['本机视觉模型，识别中', 'local vision model, running'],
};
const JUDGE_ITEM: Record<string, [string, string]> = {
  led_opening_w: ['屏宽', 'width'], led_opening_h: ['屏高', 'height'], led_mount_h: ['离地高度', 'mounting height'],
  led_view_min: ['最近观看距离', 'min viewing distance'], led_ctrl_dist: ['控制室距离', 'control room distance'],
  led_pwr_dist: ['配电距离', 'power distance'], shape: ['形状', 'shape'], mount: ['安装方式', 'mounting'],
  pitch_hint: ['图上点间距', 'pitch on picture'], intent: ['用途', 'purpose'],
};

/* 槽位名 → 怎么把值翻成当前语言。不在表里的槽位原样填。 */
const TRANSLATED: Record<string, (v: string, lang: Lang) => string> = {
  svc: svcTerm,
  dReason: (v, l) => enumTerm(DELAY_REASON, v, l),   // REQ-066
  matHow: (v, l) => enumTerm(MAT_HOW, v, l),
  cplx: (v, l) => enumTerm(CPLX, v, l),   // REQ-067
  mFrom: makerTerm,   // REQ-077
  mTo: makerTerm,
  status: (v, l) => enumTerm(SCHED_STATUS, v, l),
  from: (v, l) => enumTerm(SCHED_STATUS, v, l),
  to: (v, l) => enumTerm(SCHED_STATUS, v, l),
  cl: (v, l) => enumTerm(CL_STATUS, v, l),
  clFrom: (v, l) => enumTerm(CL_STATUS, v, l),
  clTo: (v, l) => enumTerm(CL_STATUS, v, l),
  fmtFrom: (v, l) => enumTerm(JOB_FMT, v, l),   // REQ-053 Job Record 格式
  fmtTo: (v, l) => enumTerm(JOB_FMT, v, l),
  svcList: (v, l) => v.split(',').filter(Boolean).map((k) => svcTerm(k, l)).join(l === 'zh' ? '、' : ', '),   // REQ-054
  apField: (v, l) => enumTerm(AP_FIELD, v, l),
  /* AV-014:改的是哪个字段(cf),以及状态字段的两个取值。fv / tv 里放的多半是
     数字或自由文本,CASE_STATUS_TERMS 认不出来的原样填。
     槽位名别用 field —— sched.date / pkg.field / fin.edit 早就在用 {field},
     注册成翻译槽会把那几条老日志一起误翻(业务字段叫 name 的会变成「项目名」)。 */
  cf: caseFieldTerm,
  fv: caseStatusTerm,
  tv: caseStatusTerm,
  /* AV-015 图片判读:图片类型、识别方式、人改了哪几项(元素代码:原值:新值;…) */
  jk: (v, l) => enumTerm(JUDGE_KIND, v, l),
  eng: (v, l) => enumTerm(JUDGE_ENGINE, v, l),
  jchg: (v, l) => v.split(';').filter(Boolean).map((c) => {
    const [k, a, b] = c.split(':');
    return `${enumTerm(JUDGE_ITEM, k, l)} ${a || '—'}→${b || '—'}`;
  }).join(l === 'zh' ? '；' : '; '),
  /* REQ-049 Job Record 改了哪一栏 */
  col: (v, l) => enumTerm(JOB_COL, v, l),
  /* REQ-051 权限表:哪个角色、哪个模块、从哪级改到哪级 */
  role: roleTerm,
  mod: (v, l) => { const m = PERM_MODULES.find((x) => x.key === v); return m ? (l === 'zh' ? m.zh : m.en) : v; },
  lvFrom: (v, l) => enumTerm(PERM_LEVEL, v, l),
  lvTo: (v, l) => enumTerm(PERM_LEVEL, v, l),
  revFee: (v, l) => enumTerm(REV_FEE, v, l),   // REQ-063
};

/* ---- 词条表 ---- */
export const LOG_MSG: Record<string, [string, string]> = {
  /* 项目 */
  'proj.create': ['创建项目 (NO. {no})', 'Project created (NO. {no})'],
  'proj.createAv': ['立项询价创建项目', 'Project opened from an AV inquiry'],
  'proj.copy': ['复制自「{from}」({mode}) · NO. {no}', 'Copied from “{from}” ({mode}) · NO. {no}'],
  /* REQ-054 售前接洽 */
  'approach.convert': ['售前转为正式项目,编号 {no}', 'Approach converted to a formal project, NO. {no}'],
  'approach.lost': ['售前标为未成交', 'Approach marked as lost'],
  'approach.lostWhy': ['售前标为未成交:{reason}', 'Approach marked as lost: {reason}'],
  'approach.reopen': ['售前记录重新打开', 'Approach reopened'],
  'approach.merged': ['已并入 {target}', 'Merged into {target}'],
  'approach.mergeIn': ['并入售前记录「{name}」({svcList})', 'Merged in approach “{name}” ({svcList})'],
  'approach.mergeKeep': ['并入时{apField}以本项目为准;售前那份是「{value}」', 'On merge, kept this project’s {apField}; the approach had “{value}”'],
  'approach.mergePack': ['并入的 {svc} 方案按售前那份的规则包 {pack}(本项目原来是 {was})', 'Merged {svc} design keeps the approach’s rule pack {pack} (this project had {was})'],
  'approach.mig': ['上线迁移:去掉编号 {no},改为售前记录', 'Go-live migration: NO. {no} removed; now an approach'],
  'proj.rename': ['项目更名:「{from}」→「{to}」', 'Renamed: “{from}” → “{to}”'],
  'proj.client': ['客户:「{from}」→「{to}」', 'Client: “{from}” → “{to}”'],
  'proj.quotationNo': ['报价号 Quotation No.={value}', 'Quotation No. = {value}'],
  'proj.delivery': ['交付日:「{from}」→「{to}」', 'Delivery: “{from}” → “{to}”'],
  'proj.archive': ['归档项目', 'Project archived'],
  'proj.unarchive': ['取消归档', 'Project unarchived'],
  'proj.transfer': ['项目转交:{from} → {to}', 'Handover: {from} → {to}'],
  'proj.transferTasks': ['项目转交(含任务指派):{from} → {to}', 'Handover incl. task assignments: {from} → {to}'],
  'proj.invoiced': ['标记开票 / 收尾', 'Marked invoiced / closing'],
  'proj.uninvoiced': ['撤销开票', 'Invoiced mark removed'],
  /* REQ-045 */
  'proj.invoiceArchive': ['已开 Invoice {ref} · 自动归档', 'Invoice {ref} issued · archived automatically'],
  'proj.invoiceUndo': ['撤回开票 {ref}{note}', 'Invoice {ref} withdrawn{note}'],
  'proj.invoiceUndoUnarchive': ['撤回开票 {ref} · 取消归档{note}', 'Invoice {ref} withdrawn · unarchived{note}'],
  'proj.invoiceArchiveMig': ['上线整理:已有 Invoice {ref},自动归档', 'Go-live tidy-up: invoice {ref} already issued, archived automatically'],

  /* 人员 */
  'owner.add': ['指派 PM:{name}', 'PM assigned: {name}'],
  'trainee.shadow': ['加为「跟项目」成员:{name}', 'Added {name} as a shadow member'],
  'trainee.assist': ['加为「协助」成员:{name}', 'Added {name} as an assisting member'],
  'trainee.remove': ['移除跟项目 / 协助成员:{name}', 'Removed shadow / assist member {name}'],
  'eng.set': ['指派工程师:{name}', 'Engineer assigned: {name}'],
  'eng.replace': ['指派工程师:{name}(原 {was})', 'Engineer assigned: {name} (was {was})'],
  'eng.clear': ['撤下工程师:{was}', 'Engineer unassigned: {was}'],
  'contact.person': ['客户联系人:「{from}」→「{to}」', 'Client contact: “{from}” → “{to}”'],

  /* 排期 */
  'sched.status': ['{task}:{from}→{to}', '{task}: {from}→{to}'],
  'sched.statusSvc': ['{svc}·{task}:{from}→{to}', '{svc} · {task}: {from}→{to}'],
  'sched.date': ['{task} 日期({field})={value}', '{task} date ({field}) = {value}'],
  'sched.addRow': ['新增阶段', 'Phase added'],
  'sched.removeRow': ['删除阶段:{task}', 'Phase removed: {task}'],
  'sched.reorder': ['调整阶段顺序', 'Phases reordered'],
  'sched.reorderDrag': ['拖动调整阶段顺序:{task}', 'Phase reordered by drag: {task}'],
  'sched.reverse': ['{svc} 倒排:按起始 + 交付自动生成各阶段日期', '{svc} back-scheduled from start + delivery'],
  'sched.reverseAll': ['按交付日倒排,各服务阶段日期自动生成', 'All services back-scheduled from the delivery date'],
  'sched.customNode': ['新增自定义节点:{name}', 'Custom node added: {name}'],
  'sched.holiday': ['新增假期行:{text}', 'Holiday row added: {text}'],
  'sched.gate': ['新增卡点行:{text}', 'Gate row added: {text}'],

  /* 日历排期 */
  'cal.save': ['{svc} 保存日历排期(第 {version} 版,{stages} 阶段)', '{svc} calendar saved (v{version}, {stages} stages)'],
  /* REQ-047:老效果图流程的日历排期 */
  'cal.flowSwitch': ['{svc} 日历排期换成新流程({stages} 阶段,日期按新阶段重新分配)', '{svc} calendar switched to the new flow ({stages} stages, dates redistributed)'],
  'cal.flowKeep': ['{svc} 日历排期保持原流程', '{svc} calendar keeps the previous flow'],
  'cal.flowUndo': ['{svc} 日历排期撤销更换,恢复原流程', '{svc} calendar switch undone; previous flow restored'],
  'cal.delivery': ['交付日按日历排期更新:{from} → {to}', 'Delivery updated from the calendar: {from} → {to}'],
  /* REQ-067:复杂度、负责 / 后备 PM(只有 PD / BD 看得到这几条) */
  'team.set': ['复杂度「{cplx}」· 负责 PM {lead} · 后备 PM {backup}', 'Complexity “{cplx}” · lead PM {lead} · backup PM {backup}'],
  'team.override': ['{lead} 已在带 {n} 个复杂项目,PD / BD 破例指派:{reason}', '{lead} already leads {n} complex project(s); PD / BD made an exception: {reason}'],
  /* REQ-066:原计划、延期记录、新版资料 */
  'plan.lock': ['{svc} 开始了,锁定原计划(原交付 {to})', '{svc} started — original plan locked (original delivery {to})'],
  'delay.add': ['{svc} 交付日期推后 {days} 天({from} → {to}),延期原因:{dReason}', '{svc} delivery moved {days} d later ({from} → {to}); delay reason: {dReason}'],
  'delay.late': ['资料「{item}」比约定日期晚 {days} 天收到,记一条资料逾期', 'Material “{item}” arrived {days} d after the agreed date — late-material record added'],
  'delay.void': ['作废延期记录「{item}」({days} 天):{reason}', 'Delay record “{item}” ({days} d) voided: {reason}'],
  'mat.new': ['已确认的资料「{item}」收到第 {version} 版,等选处理方式', 'Confirmed material “{item}”: revision {version} received — handling to be chosen'],
  'mat.handle': ['新版资料「{item}」:{matHow}(影响「{task}」,交付日期推后 {days} 天)', 'New revision “{item}”: {matHow} (affects “{task}”, delivery {days} d later)'],
  'mat.reply': ['新版资料「{item}」:客户已回复优先做哪些', 'New revision “{item}”: client replied with priorities'],
  'mat.quote': ['新版资料「{item}」的变更单:已出 revised quotation', 'New revision “{item}” variation: revised quotation sent'],

  /* 信息清单 */
  'cl.status': ['清单「{item}」:{clFrom}→{clTo}', 'Checklist “{item}”: {clFrom}→{clTo}'],
  'cl.receiptAdd': ['清单「{item}」新增收料记录', 'Checklist “{item}” — receipt added'],
  'cl.receiptAddFile': ['清单「{item}」新增收料记录:{file}', 'Checklist “{item}” — receipt added: {file}'],
  'cl.receiptEdit': ['清单「{item}」修改了一条收料记录', 'Checklist “{item}” — receipt edited'],
  'cl.receiptRemove': ['清单「{item}」删除了一条收料记录', 'Checklist “{item}” — receipt removed'],
  'cl.renameGroup': ['重命名清单分区:{from} → {to}', 'Checklist section renamed: {from} → {to}'],
  'cl.removeGroup': ['删除清单分区:{group}', 'Checklist section removed: {group}'],
  'cl.flat': ['清单切换为「无固定分区」', 'Checklist switched to a flat list'],
  'cl.grouped': ['清单恢复分区模式', 'Checklist sections restored'],
  'cl.reset': ['恢复默认信息清单', 'Checklist reset to the default'],
  'cl.shot': ['上传资料截图:{item}', 'Reference image uploaded: {item}'],
  /* REQ-103 */
  'cl.infoShot': ['清单「{item}」:Latest Info 贴了一张图', 'Checklist “{item}”: image added to Latest Info'],
  'cl.infoShotRemove': ['清单「{item}」:删掉了 Latest Info 的一张图', 'Checklist “{item}”: image removed from Latest Info'],
  'cl.paste': ['清单:从 Excel 粘贴了 {n} 行(新加 {added} 行)', 'Checklist: pasted {n} rows from Excel ({added} new)'],
  /* REQ-044 共用信息清单 */
  'cl.svcs': ['信息项「{item}」适用服务:{svcs}', 'Checklist “{item}” now applies to: {svcs}'],
  'cl.removeItem': ['移除信息项「{item}」(可在「已移除的项」恢复)', 'Checklist item “{item}” removed (restorable)'],
  'cl.restore': ['恢复信息项「{item}」', 'Checklist item “{item}” restored'],
  'cl.modeSep': ['信息项「{item}」改成单独填({svc} 各一格)', 'Checklist “{item}” filled separately per service ({svc})'],
  'cl.modeSync': ['信息项「{item}」改回同步,以 {svc} 那份为准', 'Checklist “{item}” synced again, keeping the {svc} version'],
  'cl.interiorOn': ['信息清单打开了「室内部分」(室内资料显示、计数、导出)', 'Checklist: interior part turned on (interior items shown, counted and exported)'],
  'cl.interiorOff': ['信息清单关掉了「室内部分」(室内资料隐藏,状态和收料记录都留着)', 'Checklist: interior part turned off (interior items hidden; statuses and receipts kept)'],
  'cl.resetScope': ['套用默认信息清单:{scope}', 'Default checklist applied: {scope}'],
  'cl.pkgMerge': ['{svc} 的信息项并入共用清单:新增 {added} 项,{tagged} 项加上服务标签', '{svc} checklist merged in: {added} new, {tagged} shared items tagged'],
  'cl.pkgDrop': ['{svc} 的专属信息项移到「已移除的项」:{moved} 项', '{svc}-only checklist items moved to “Removed”: {moved}'],
  'cl.sharedMig': ['信息清单合成一张(各业务共用):{from} 项 → {to} 项', 'Checklists merged into one shared list: {from} → {to} items'],

  /* 服务包 / 资料 */
  'pkg.field': ['{svc} {field}={value}', '{svc} {field} = {value}'],
  'pkg.buffer': ['{svc} buffer={value}', '{svc} buffer = {value}'],
  'pkg.add': ['新增业务 {svc}{label}', 'Service added: {svc}{label}'],
  'pkg.addRecord': ['新增登记记录 {svc}{label}', 'Register record added: {svc}{label}'],
  'pkg.remove': ['删除业务 {svc}{label}', 'Service removed: {svc}{label}'],
  /* REQ-079:只有 PD / BD 删,原因必填;软件业务的 4 栏行一起删 */
  'pkg.removeWhy': ['删除业务 {svc}{label}，原因：{reason}', 'Service removed: {svc}{label} — reason: {reason}'],
  'pkg.removeWhyRows': ['删除业务 {svc}{label}，原因：{reason}（Job Record 一起删了 {n} 行）', 'Service removed: {svc}{label} — reason: {reason} ({n} Job Record row(s) deleted with it)'],
  'pkg.maker': ['{svc} 制作方:{mFrom} → {mTo}', '{svc} made by: {mFrom} → {mTo}'],   // REQ-077
  'record.update': ['更新资料 Record:{svc}', 'Record updated: {svc}'],
  'job.format': ['登记表管理:{svc} 的 Job Record 格式 {fmtFrom} → {fmtTo}', 'Register management: {svc} Job Record format {fmtFrom} → {fmtTo}'],
  'record.dimFix': ['登记表尺寸自检:{svc}「{dimField}」{dimFrom} → {dimTo}', 'Register size check: {svc} “{dimField}” {dimFrom} → {dimTo}'],
  'record.dimIgnore': ['登记表尺寸自检:{svc} 标为「没错,忽略」', 'Register size check: {svc} marked “correct, ignore”'],
  /* REQ-049 Job Record 4 栏表。{col} = item / detail / qty / note */
  'job.add': ['Job Record {svc} 加一行「{item}」', 'Job Record {svc}: row added “{item}”'],
  'job.edit': ['Job Record {svc}「{item}」改了 {col}', 'Job Record {svc} “{item}”: {col} edited'],
  'job.remove': ['Job Record {svc} 删除一行「{item} · {detail}」', 'Job Record {svc}: row removed “{item} · {detail}”'],
  'job.move': ['Job Record「{item}」归到 {svc}', 'Job Record “{item}” moved to {svc}'],
  'job.paste': ['Job Record 从报价单粘贴 {n} 行(没对上业务的 {unmatched} 行)', 'Job Record: {n} rows pasted from a quotation ({unmatched} not matched to a service)'],
  'record.import': ['导入登记记录:{svc}', 'Register records imported: {svc}'],
  'job.import': ['项目档案导入 Job Record {n} 行({svc})', 'Registers: {n} Job Record rows imported ({svc})'],
  /* REQ-102 交接时的数量锁一份 / PM 接单后不再变 / PM 提交完成包时核对数量。k 以 job. 开头:看不到 Job Record 的人日志里也看不到 */
  'job.qtyLock': ['交接时的数量已锁定:{n} 行(PM 接单前 Job Record 有改动会重新锁)', 'Handover quantities locked: {n} rows (re-locked if the Job Record changes before the PM accepts)'],
  'job.qtyFreeze': ['PM 已接单:交接时的数量({n} 行)从此不再变', 'PM accepted: the handover quantities ({n} rows) are now final'],
  'job.qtyDone': ['核对数量:{n} 行,其中 {diff} 行和交接时不一样', 'Quantities checked: {n} rows, {diff} different from the handover'],
  'frag.apply': ['{text}', '{text}'],

  /* 积分 */
  'points.manual': ['积分手动设为 {value}', 'Points set manually to {value}'],
  'points.auto': ['积分改回按积分规则自动计算', 'Points back to the rule-based score'],
  'points.tier': ['{svc} 积分档位 {tier}', '{svc} points tier {tier}'],
  'points.tierValue': ['{svc} 积分档位 {tier} = {value}', '{svc} points tier {tier} = {value}'],
  'points.tierClear': ['{svc} 清除积分档位', '{svc} points tier cleared'],
  'diff.set': ['难度改为 {value}', 'Difficulty set to {value}'],

  /* 售后工作流 */
  'wf.handoverSubmit': ['提交交接给 PM「{pm}」', 'Handover submitted to PM “{pm}”'],
  'wf.handoverEdit': ['修改交接简报', 'Handover brief edited'],
  'wf.handoverReassign': ['交接改派 PM「{from}」→「{to}」', 'Handover reassigned: “{from}” → “{to}”'],
  /* REQ-067:Sales 提交时不指定 PM,PD / BD 再指派 */
  'wf.handoverSubmitNoPm': ['提交交接,等 PD / BD 指派 PM', 'Handover submitted — waiting for PD / BD to assign the PM'],
  'wf.handoverAssign': ['交接指派 PM「{to}」', 'Handover assigned to PM “{to}”'],
  'wf.handoverAccept': ['接受交接,进入生产', 'Handover accepted — production started'],
  'wf.completionSubmit': ['提交完成包', 'Completion package submitted'],
  'wf.completionApprove': ['批准完成包', 'Completion package approved'],
  'wf.completionReject': ['驳回完成包,退回生产{note}', 'Completion package rejected — back to production{note}'],
  'wf.completionChanges': ['要求修改完成包,退回生产{note}', 'Changes requested on the completion package{note}'],
  'wf.salesVerify': ['Sales 核对完成(允许开票)', 'Sales verified — invoicing allowed'],
  'wf.salesVerifyHold': ['Sales 核对完成(暂不开票)', 'Sales verified — invoicing on hold'],
  'wf.variationReapprove': ['Variation(影响报价)→ 退回重走 PD 审批{note}', 'Variation affecting the quote — back to PD approval{note}'],
  'wf.variationNote': ['Variation(不影响报价,仅记录){note}', 'Variation recorded, quote unaffected{note}'],
  'wf.decision': ['Director 决定:{value}', 'Director decision: {value}'],

  /* 财务 */
  'fin.edit': ['Finance 改单 {field}={value}', 'Finance edited {field} = {value}'],
  'fin.editAfterIssue': ['Finance 改单 {field}={value}(已开票后修改)', 'Finance edited {field} = {value} (after the invoice was issued)'],
  'fin.invoiceStatus': ['开票状态 {from}→{to}{note}', 'Invoice status {from}→{to}{note}'],
  'fin.paymentStatus': ['收款状态 {from}→{to}', 'Payment status {from}→{to}'],
  'fin.risk': ['Payment Risk:{level}', 'Payment risk: {level}'],
  'fin.riskDeposit': ['Payment Risk:{level} · 定金 {deposit}', 'Payment risk: {level} · deposit {deposit}'],

  /* AV 方案成本平台 */
  'av.inquiry': ['立项询价:{lines}', 'AV inquiry opened: {lines}'],
  'av.ingest': ['LED 图纸上传并解析:{file}({grade} 级)', 'LED drawing uploaded and parsed: {file} (grade {grade})'],
  'av.review': ['LED 图纸校核完成:{file}(修正 {fixed} 项,已锁定)', 'LED drawing review done: {file} ({fixed} corrections, locked)'],
  'av.uploadFail': ['图纸已留档,解析失败:{file}({err})', 'Drawing archived, parsing failed: {file} ({err})'],
  /* AV-016:草稿自动保存(同一人同一页 10 分钟内合并成一条)、01 编辑自动保存、留档删除 / 改手填 */
  'av.draft': ['05 {svc} 方案草稿自动保存', '05 {svc} design draft saved automatically'],
  /* AV-018:项目页新建 / 复制的 AV 项目没有立项记录,第一次用到时按服务包补建 */
  'av.inquiryAuto': ['补建立项记录:{lines}', 'Inquiry record created: {lines}'],
  'av.inquiryEdit': ['01 立项信息自动保存:{fields}', '01 inquiry details saved automatically: {fields}'],
  'av.uploadDel': ['删除解析失败的留档:{file}', 'Failed upload removed: {file}'],
  'av.judgeDel': ['删除图片判读(重复上传等):{file}', 'Picture reading deleted (duplicate upload etc.): {file}'],
  'av.uploadManual': ['解析失败的留档改为手填:{file}', 'Failed upload switched to manual entry: {file}'],
  /* 工作台 / 步骤条「最近更新」只要一句话:带金额、毛利的那几条换成不带数字的说法(谁都一样) */
  'av.costBrief': ['{line} 成本已确认', '{line} cost confirmed'],
  'av.quoteBrief': ['提交报价 {no} 待审批', 'Quotation {no} submitted'],
  'av.quoteApproveBrief': ['批准报价 {no}', 'Quotation {no} approved'],
  'av.quoteRejectBrief': ['退回报价 {no}', 'Quotation {no} rejected'],
  /* AV-015 图片智能判读 */
  'av.judgeUpload': ['上传图片做智能判读:{file}', 'Picture uploaded for recognition: {file}'],
  'av.judgeResult': ['图片判读:{file} · {jk} · 宽 {w} × 高 {h} mm · {eng}', 'Picture read: {file} · {jk} · {w} × {h} mm · {eng}'],
  'av.judgeConfirm': ['图片判读已确认并带入 05:{file} · 宽 {w} × 高 {h} mm · P{pitch}(人工修改:{jchg})',
    'Picture confirmed into 05: {file} · {w} × {h} mm · P{pitch} (changed by hand: {jchg})'],
  'av.cfgLed': ['保存 LED 方案:P{pitch} · {sqm} ㎡ · 箱体 {cabinets} 只(规则包 {pack})',
    'LED design saved: P{pitch} · {sqm} m² · {cabinets} cabinets (pack {pack})'],
  'av.packUpgrade': ['{line} 规则包升级:{from} → {to}(历史版本不变)', '{line} rule pack upgraded: {from} → {to} (earlier versions unchanged)'],
  'av.cfgPrj': ['保存投影方案:{size} mm · {n} 台 × {lm} lm(规则包 {pack})',
    'Projection design saved: {size} mm · {n} × {lm} lm (pack {pack})'],
  'av.cfgPrj2': ['保存投影方案:{groups} 个融合组 · {n} 台 · {kw} kW(规则包 {pack})',
    'Projection design saved: {groups} blend groups · {n} projectors · {kw} kW (pack {pack})'],
  'av.cfgElv': ['保存弱电方案:{area} ㎡ · 端口 {ports} · 摄像机 {cams} · 扬声器 {spk}(规则包 {pack})',
    'ELV design saved: {area} m² · {ports} ports · {cams} cameras · {spk} speakers (pack {pack})'],
  'av.cfgPv': ['保存光伏方案:{kwp} kWp · 组件 {mods} 块 · 逆变器 {inv}(规则包 {pack})',
    'Solar PV design saved: {kwp} kWp · {mods} modules · {inv} inverters (pack {pack})'],
  'av.cost': ['{line} 单线成本确认:成本 S${cost},售价 S${list},毛利 {margin}',
    '{line} line cost confirmed: cost S${cost}, price S${list}, margin {margin}'],
  'av.quoteSubmit': ['提交报价 {no} 待审批:{lines} · 含税 S${total} · 折后毛利 {margin}',
    'Quotation {no} submitted: {lines} · incl. GST S${total} · margin after discount {margin}'],
  'av.quoteSubmitShared': ['提交报价 {no} 待审批:{lines} · 含税 S${total} · 共用资源去重 −S${shared} · 折后毛利 {margin}',
    'Quotation {no} submitted: {lines} · incl. GST S${total} · shared-resource saving −S${shared} · margin after discount {margin}'],
  'av.quoteApprove': ['批准报价 {no}(含税 S${total}){note}', 'Quotation {no} approved (incl. GST S${total}){note}'],
  'av.quoteReject': ['退回报价 {no}(含税 S${total}){note}', 'Quotation {no} rejected (incl. GST S${total}){note}'],
  /* AV-014 历史案例人工修改。一次保存写一条:显示第一处改动,多的用 {more}
     带过;完整的改前→改后存在参数 changes 里(模板不引用它,所以不渲染)。 */
  'av.caseEdit': ['历史案例「{screen}」:{cf} {fv} → {tv}', 'Past case "{screen}": {cf} {fv} → {tv}'],
  'av.caseEditMore': ['历史案例「{screen}」:{cf} {fv} → {tv},另 {more} 处',
    'Past case "{screen}": {cf} {fv} → {tv}, and {more} more'],
  /* 保修到期提醒上点「已联系」/ 撤销。{due} 是那一次的到期日 */
  'av.caseContacted': ['历史案例「{screen}」:保修 {due} 到期,已联系客户', 'Past case "{screen}": warranty expiring {due}, client contacted'],
  'av.caseContactUndo': ['历史案例「{screen}」:撤销「已联系」(保修 {due} 到期)', 'Past case "{screen}": "contacted" withdrawn (warranty expiring {due})'],
  /* 由同项目另一块屏的编辑带过来的(「同步到本项目其它屏」) */
  'av.caseSync': ['历史案例「{screen}」:{cf} {fv} → {tv}(随同项目其它屏同步)',
    'Past case "{screen}": {cf} {fv} → {tv} (synced from another screen of the project)'],
  'av.caseSyncMore': ['历史案例「{screen}」:{cf} {fv} → {tv},另 {more} 处(随同项目其它屏同步)',
    'Past case "{screen}": {cf} {fv} → {tv}, and {more} more (synced from another screen of the project)'],

  /* 风险 */
  /* REQ-063 修改记录 */
  'rev.add': ['{svc} 记第 {n} 轮客户修改({revFee})', '{svc}: recorded client revision round {n} ({revFee})'],
  'rev.addInternal': ['{svc} 记一条内部修改(不算轮次)', '{svc}: recorded an internal revision (not a round)'],
  'rev.edit': ['{svc} 改了第 {n} 轮客户修改', '{svc}: edited client revision round {n}'],
  'rev.editInternal': ['{svc} 改了一条内部修改', '{svc}: edited an internal revision'],
  'rev.remove': ['{svc} 删除第 {n} 轮客户修改:{note}(后面的轮次前移)', '{svc}: deleted client revision round {n}: {note} (later rounds renumbered)'],
  'rev.removeInternal': ['{svc} 删除一条内部修改:{note}', '{svc}: deleted an internal revision: {note}'],
  'rev.fee': ['{svc} 第 {n} 轮修改:{revFee}', '{svc} revision round {n}: {revFee}'],
  'rev.meeting': ['{svc} 修改已 {n} 轮,已开原因会', '{svc}: {n} revision rounds — review meeting held'],
  /* REQ-065:一轮一条(含各方意见)。{n} 为空 = 内部原因、不计轮次 */
  'round.start': ['{svc} 发出「{sample}」,开始第 {n} 轮修改({revFee})', '{svc}: “{sample}” sent — revision round {n} started ({revFee})'],
  'round.edit': ['{svc} 改了第 {n} 轮的信息(小样 / 截止时间 / 原因 / 条数)', '{svc}: edited round {n} (sample / cut-off / causes / item count)'],
  'round.key': ['{svc} 第 {n} 轮加重点标注:{key}', '{svc} round {n}: flagged as major change — {key}'],
  'round.keyOff': ['{svc} 第 {n} 轮去掉重点标注', '{svc} round {n}: major-change flag removed'],
  'round.comment': ['{svc} 第 {n} 轮记了「{src}」的意见', '{svc} round {n}: recorded comments from {src}'],
  'round.source': ['{svc} 修改记录加了一个意见来源:{src}', '{svc}: added a comment source — {src}'],
  'round.late': ['{svc} 第 {n} 轮发客户确认之后「{src}」又来意见,记到下一轮', '{svc} round {n}: {src} commented after confirmation was sent — deferred to the next round'],
  'round.sent': ['{svc} 第 {n} 轮:汇总各方意见,已发客户确认', '{svc} round {n}: comments consolidated and sent to the client for confirmation'],
  'round.ok': ['{svc} 第 {n} 轮:客户已确认,交给制作', '{svc} round {n}: client confirmed — handed to production'],
  'round.out': ['{svc} 第 {n} 轮:已出图,内部查出 {errors} 处错误', '{svc} round {n}: delivered — internal check found {errors} error(s)'],
  'round.back': ['{svc} 第 {n} 轮:撤回一步', '{svc} round {n}: stepped back one status'],
  'round.rules': ['改了修改记录的规则(截止时间 / 意见来源 / 重点标注)', 'Changed the revision rules (cut-off times / comment sources / major-change options)'],
  'weekly.rules': ['改了「周报与进展」的规则(生成时间 / PD 看到未确认 / 几天没有进展)', 'Changed the weekly-update rules (generation time / unconfirmed from / days without progress)'],
  'maker.rules': ['改了「制作方默认」表(每个业务新建时默认深圳还是第三方)', 'Changed the maker defaults (whether each service defaults to Shenzhen or a third party)'],   // REQ-077
  'coach.rules': ['改了「每周带教」的规则(目标线 / 连续几周 / 提醒周几)', 'Changed the weekly coaching rules (target lines / weeks in a row / reminder day)'],   // REQ-080
  'skill.rules': ['改了能力矩阵「8 个动作与升级建议」的规则', 'Changed the competency matrix “8 actions and upgrade suggestions” rules'],   // REQ-081
  'eng.config': ['改了工程师能力矩阵的技术方向或动作', 'Changed the engineer matrix’s technical directions or actions'],   // REQ-106
  'card.rules': ['改了情境题 0 – 3 分的说明', 'Changed the scenario score descriptions (0 – 3)'],   // REQ-082
  'queue.rules': ['改了「等我处理」的规则(等几天标红)', 'Changed the “Waiting on me” rule (days before marking red)'],
  'team.rules': ['改了项目成员的规则(「复杂」的参考定义 / 复杂项目上限)', 'Changed the project-team rules (complex-project definition / complex-project limit)'],
  /* REQ-064 交接会议(名称中英各存一份:{zh} / {en}) */
  'meet.record': ['记录会议「{zh}」已开({date})', 'Recorded meeting “{en}” as held ({date})'],
  'meet.edit': ['修改已记录的会议「{zh}」', 'Edited the recorded meeting “{en}”'],
  'meet.agenda': ['给会议「{zh}」加一条本项目的议程:{text}', 'Added a project-only agenda item to “{en}”: {text}'],
  'meet.add': ['给项目加一次会议「{zh}」(不卡阶段)', 'Added a meeting “{en}” to the project (does not gate a stage)'],
  'meet.remove': ['去掉还没记录的会议:{kind}', 'Removed an unrecorded meeting: {kind}'],
  'meet.pkgs': ['会议「{zh}」改为讲这几个业务:{svcList}', 'Meeting “{en}” now covers: {svcList}'],
  'meet.override': ['{svc} 破例开工:没开 {kinds} 就开始「{task}」。原因:{reason}', '{svc}: started “{task}” without meeting {kinds}. Reason: {reason}'],
  'meet.rules': ['修改交接会议规则(模板 / 卡哪个阶段 / 一起开会的业务)', 'Changed the handover-meeting rules (templates / gated stages / grouped services)'],
  'meet.gateRow': ['{svc}:{gate} 改为卡在「{task}」前', '{svc}: {gate} now gates “{task}”'],
  /* REQ-070 */
  'mail.tick': ['勾了「{mail} 已发」（{what}）', 'Ticked “{mail} sent” ({whatEn})'],
  'mail.untick': ['取消「{mail} 已发」（{what}）', 'Unticked “{mail} sent” ({whatEn})'],
  'contact.client': ['已联系客户:{note}', 'Client contacted: {note}'],
  'weekly.confirm': ['确认了本周周报(改了 {n} 栏)', 'Confirmed this week’s update ({n} field(s) changed)'],
  'risk.dismiss': ['标记风险已处理:{key}', 'Risk dismissed: {key}'],
  'risk.restore': ['恢复风险:{key}', 'Risk restored: {key}'],

  /* REQ-051 用户与权限。user.handover 写在每个受影响的项目里;其余写在管理日志 */
  'user.handover': ['{from} 的工作转交给 {who}（删除账号，共 {n} 处）', "{from}'s work handed over to {who} (account deleted, {n} items)"],
  'user.delete': ['删除账号 {name}：项目 → {toP}，待办 → {toT}，信息清单 → {toC}（涉及 {n} 个项目）',
    'Deleted account {name}: projects → {toP}, tasks → {toT}, checklist → {toC} ({n} projects affected)'],
  'perm.change': ['权限表：{role} ·「{mod}」{lvFrom} → {lvTo}', 'Permissions: {role} · "{mod}" {lvFrom} → {lvTo}'],
  'user.disable': ['停用账号 {name}', 'Deactivated account {name}'],
  'user.enable': ['启用账号 {name}', 'Reactivated account {name}'],
};

const SLOT = /\{(\w+)\}/g;

/* 可以是空的槽位:{label} 只是「 · 实例名」后缀,没有就什么都不写(以前空的也显示「—」,成了「删除业务 动画—」;只改显示,存的不动) */
const OPTIONAL_SLOTS = new Set(['label']);
export function fillTemplate(tpl: string, params: LogParams | undefined, lang: Lang): string {
  return tpl.replace(SLOT, (_, name: string) => {
    const raw = params?.[name];
    if (raw == null || raw === '') return OPTIONAL_SLOTS.has(name) ? '' : '—';
    const v = String(raw);
    const tr = TRANSLATED[name];
    return tr ? tr(v, lang) : v;
  });
}

/* 一条日志显示成什么。
   没有 key → 老记录,原样显示当初写下的那句。
   key 不在表里 → 词条被删了,回落到写入时那句(总比显示一个 key 强)。 */
export function logText(e: LogLike, lang: Lang): string {
  if (!e.k) return e.text;
  const m = LOG_MSG[e.k];
  if (!m) return e.text || e.k;
  return fillTemplate(lang === 'zh' ? m[0] : m[1], e.p, lang);
}

/* 服务端写日志时用:把中文那句渲染出来存进 text —— 导出、老客户端、以及
   将来词条被删的情况都还能读到一句人话。 */
export const logZh = (k: string, p?: LogParams): string => {
  const m = LOG_MSG[k];
  return m ? fillTemplate(m[0], p, 'zh') : k;
};
