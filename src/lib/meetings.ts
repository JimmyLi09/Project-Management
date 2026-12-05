/* ===== REQ-064 · 项目交接会议 =====
   开始制作前 3 次会议:M1 Sales → PM 交接会、M2 PM → 深圳 启动会、M3 渲染 / 后期前 细节会。
   会议没有记录,对应的阶段不能标为「开始」(PD / BD 可以破例,要写原因)。

   - 会议和议程是**模板**(规则设置里 PD / BD 自定义,按业务各一套);项目里存的只是「这个项目开了哪几次、
     勾了哪几条、要点是什么」。已记录的会议把当时的议程原样存下来,以后模板怎么改都不影响它。
   - **一次会议可以讲几个业务**(JM 1129:效果图、动画、VR 讲的是一样的东西,开一次;不相关的业务单独开)。
     默认按规则里的「一起开会的业务」分组,项目里可以改哪几个业务一起开。
   - 卡在哪个阶段前:规则里按业务写「第几个阶段」;新建业务时把那一行的 id 记到服务包上(以后插入 / 删除阶段不会错位),
     PD / BD 可以在项目里改。
   - 老项目(上线日之前建的)只显示卡片、不拦;正在做的不强制补。
   - REQ-078(JM 1205):M1、M2(和简单项目的 M1 + M2 合并卡)**整个项目各一张**,不再按业务分组;M1 讲所有业务,
     M2 只讲深圳做的业务(REQ-077 的制作方),记录后整个项目都算开过 —— 后来加的业务也算。M3 和自定义会议照旧按分组。
     第三方做的业务:m12 那一道只要 M1;其余会议只有模板标了「现场会 · 第三方也要开」(LED / 投影、中控的 M3 出厂打开)才要开、才卡。
     旧项目已经存了几条 M1 / M2 的:**只在显示和判断时合成一张**(有一条记录了就算已开,每一次记录都列出来),存的记录一个字不改。

   这里只放纯函数(前后端、单元测试都用);谁能做什么的判断也在这里,server/actions.ts 和页面按钮用同一套。 */
import type { Project, ServicePackage } from './types';
import { bizOfSvc, type KbBiz } from './bizMap';
import { isStageRow } from './scheduleSync';
import { pkgStart, planDates } from './project';
import { isApproach } from './approach';
import { localDay } from './localDate';
import { isWorkingDay } from '@/features/schedule-planner/domain/duration';
import { addDays, type LocalDate } from '@/features/schedule-planner/domain/schedule';
import { isThird } from './maker077';

/* ---------- 规则(模板) ---------- */
export type GateKey = 'm12' | 'm3';
export const GATE_KEYS: GateKey[] = ['m12', 'm3'];
/* 会议卡哪个阶段:m12 = 第一个制作阶段前(M1、M2);m3 = M3 那个阶段前;'' = 不卡 */
export type TplGate = '' | GateKey;

export interface AgendaTpl { id: string; zh: string; en: string }
export interface MeetingTpl {
  key: string;                      // M1 / M2 / M3,或 PD / BD 新增的种类(x 开头)
  zh: string; en: string;           // 名称
  whenZh: string; whenEn: string;   // 时间
  whoZh: string; whoEn: string;     // 参加
  outZh: string; outEn: string;     // 会后
  agenda: AgendaTpl[];
  gate: TplGate;
  /* REQ-078:现场会 —— 第三方做的业务也要开、也卡阶段(LED / 投影、中控的 M3 出厂打开;PD / BD 可改)。没有 = 第三方不用开 */
  site?: boolean;
}
export type MeetBiz = Exclude<KbBiz, 'overview'>;
export const MEET_BIZ: MeetBiz[] = ['persp', 'anim', 'model', 'digital', 'saleskit', 'led', 'control', 'other'];

export interface MeetingRules {
  sets: Record<string, MeetingTpl[]>;                    // 按业务各一套(键 = MEET_BIZ)
  library: MeetingTpl[];                                 // 可选会议库:PM 从这里给项目加一次会议(不卡阶段)
  gates: Record<string, { m12: number; m3: number }>;    // 按服务:卡在第几个阶段前(1 起;0 = 不卡)
  groups: string[][];                                    // 默认哪些业务一起开会
  mergeM1M2: boolean;                                    // 简单项目 M1 和 M2 合并成一次(REQ-067 的复杂度)
  remindDays: number;                                    // 阶段开始日前几个工作日提醒
  m1Days: number;                                        // M1 在接单后几个工作日内
}

const ag = (key: string, items: [string, string][]): AgendaTpl[] => items.map(([zh, en], i) => ({ id: `${key}-${i + 1}`, zh, en }));

const M1: MeetingTpl = {
  key: 'M1', zh: 'Sales → PM 交接会', en: 'Sales → PM handover meeting', gate: 'm12',
  whenZh: '接单后 2 个工作日内', whenEn: 'Within 2 working days of the order',
  whoZh: 'Sales、负责 PM、后备 PM；复杂项目加 PD', whoEn: 'Sales, lead PM, backup PM; plus PD on complex projects',
  outZh: 'Job Order 双方确认 → PM 发启动邮件 E1', outEn: 'Job Order confirmed by both sides → PM sends kick-off email E1',
  agenda: ag('M1', [
    ['项目需求和用途（楼书 / 围板 / 开盘日期）', 'Requirements and use (brochure / hoarding / launch date)'],
    ['报价范围：图量、像素、时长、含几轮修改', 'Quoted scope: number of views, resolution, duration, revision rounds included'],
    ['客户和顾问的联系人，谁拍板', 'Client and consultant contacts; who makes the decisions'],
    ['已收到的资料，还缺什么', 'Materials received and what is still missing'],
    ['客户的特别要求、以往合作中出过的问题', 'Special client requests and issues from past jobs'],
    ['交付日期：先看资料再答复客户', 'Delivery date: review the materials before committing to the client'],
  ]),
};
const M2: MeetingTpl = {
  key: 'M2', zh: 'PM → 深圳 启动会', en: 'PM → Shenzhen kick-off meeting', gate: 'm12',
  whenZh: '资料收齐、开始制作前', whenEn: 'Once materials are complete, before production starts',
  whoZh: '负责 PM、深圳相关组长；复杂项目加 FW', whoEn: 'Lead PM, the Shenzhen team leads involved; plus FW on complex projects',
  outZh: 'PM 发会议纪要到讨论组；深圳组长复述重点', outEn: 'PM posts the minutes to the group chat; Shenzhen leads repeat back the key points',
  agenda: ag('M2', [
    ['项目主要内容、重点角度 / 镜头', 'Main content; key views / shots'],
    ['资料清单逐项过：以哪一版为准，哪里还会改', 'Go through the materials list: which revision governs, what may still change'],
    ['客户要的效果方向和参考图', 'The look the client wants, with references'],
    ['时间表和每个确认节点的日期', 'Timeline and the date of each sign-off'],
    ['这个项目的风险和注意事项', 'Risks and watch-outs for this project'],
    ['每轮意见的截止时间、意见清单的格式', 'Comment cut-off for each round and the format of the comment list'],
  ]),
};
const m3 = (zh: string, en: string, whenZh: string, whenEn: string, whoZh: string, whoEn: string, outZh: string, outEn: string, items: [string, string][]): MeetingTpl =>
  ({ key: 'M3', zh, en, whenZh, whenEn, whoZh, whoEn, outZh, outEn, gate: 'm3', agenda: ag('M3', items) });
const M3_VISUAL = (whenZh: string, whenEn: string) => m3('渲染 / 后期前 细节会', 'Pre-render / post-production detail meeting', whenZh, whenEn,
  '负责 PM、相关组长和制作人员、FW', 'Lead PM, the team leads and artists involved, FW',
  '细节清单发讨论组，之后才开始', 'Detail list posted to the group chat before work starts', [
    ['每个角度 / 镜头的效果要求和参考图', 'Look required for each view / shot, with references'],
    ['材质、景观、灯光的细节逐项确认', 'Confirm material, landscape and lighting details one by one'],
    ['客户前几轮反复提到的点', 'Points the client kept raising in earlier rounds'],
    ['像素和交付规格', 'Resolution and delivery specs'],
    ['出图自查表里这个项目要特别注意的项', 'Items on the self-check list that need special care on this project'],
  ]);
const M3_MODEL = m3('正式生产前 细节会', 'Pre-production detail meeting', '正式生产（开料）前', 'Before full production (cutting) starts',
  '负责 PM、模型组长和制作人员、FW', 'Lead PM, model team lead and makers, FW', '细节清单发讨论组，之后才开料', 'Detail list posted to the group chat before cutting starts', [
    ['最终图纸版本：以哪一版为准', 'Final drawings: which revision governs'],
    ['材质、色板逐项确认', 'Confirm materials and colour swatches one by one'],
    ['比例、底盘尺寸和拆分方式', 'Scale, base size and how the model splits'],
    ['客户前几轮反复提到的点', 'Points the client kept raising in earlier rounds'],
    ['运输、进场和安装条件（门尺寸、电源）', 'Transport, site access and installation conditions (door size, power)'],
  ]);
const M3_KIT = m3('IT 开发前 细节会', 'Pre-development detail meeting', 'UI 确认后、IT 开发前', 'After UI sign-off, before IT development',
  '负责 PM、UI 和 IT 负责人、FW', 'Lead PM, UI and IT leads, FW', '功能清单发讨论组，之后才开始开发', 'Feature list posted to the group chat before development starts', [
    ['每个功能 / 交互逐项确认能否实现', 'Confirm each feature / interaction is feasible'],
    ['UI 定稿和拼写检查', 'Final UI and spelling check'],
    ['素材规格：图片、视频的格式和大小', 'Asset specs: image and video formats and sizes'],
    ['客户前几轮反复提到的点', 'Points the client kept raising in earlier rounds'],
    ['测试设备、上线 / 上架时间', 'Test devices and go-live / store submission dates'],
  ]);
const M3_SITE: MeetingTpl = { site: true, ...m3('进场安装前 现场会', 'Pre-installation site meeting', '进场安装前', 'Before installation on site',
  '负责 PM、现场工程师、Main Con、FW', 'Lead PM, site engineer, main contractor, FW', '现场条件清单发讨论组，之后才进场', 'Site-condition list posted to the group chat before going on site', [
    ['电源、网络、墙面 / 结构是否完成', 'Power, network and wall / structure ready'],
    ['进场时间、通道和现场联系人', 'Access time, route and site contact'],
    ['设备清单和到货时间', 'Equipment list and arrival dates'],
    ['安装和调试的分工、时间表', 'Who installs and commissions what, and when'],
    ['现场安全和成品保护', 'Site safety and protection of finished work'],
  ]) };
const M3_OTHER = m3('制作前 细节会', 'Pre-production detail meeting', '开始制作前', 'Before production starts',
  '负责 PM、相关组长和制作人员', 'Lead PM, the team leads and artists involved', '细节清单发讨论组，之后才开始', 'Detail list posted to the group chat before work starts', [
    ['交付内容和规格逐项确认', 'Confirm deliverables and specs one by one'],
    ['客户前几轮反复提到的点', 'Points the client kept raising in earlier rounds'],
    ['时间表和确认节点', 'Timeline and sign-offs'],
  ]);

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const set = (m3t: MeetingTpl): MeetingTpl[] => [clone(M1), clone(M2), clone(m3t)];

export const DEFAULT_LIBRARY: MeetingTpl[] = [
  { key: 'lib-client', zh: '客户启动会', en: 'Client kick-off meeting', gate: '', whenZh: '发 E1 后一周内', whenEn: 'Within a week of E1',
    whoZh: '客户、负责 PM、Sales', whoEn: 'Client, lead PM, Sales', outZh: '会议纪要 E2', outEn: 'Minutes (E2)',
    agenda: ag('lib-client', [['时间表和每个确认节点', 'Timeline and each sign-off'], ['每轮意见的截止时间、意见汇总的方式', 'Comment cut-off per round and how comments are consolidated'], ['客户方由谁汇总各顾问的意见', 'Who on the client side consolidates the consultants’ comments']]) },
  { key: 'lib-site', zh: '进场安装前现场会', en: 'Pre-installation site meeting', gate: '', whenZh: '进场前 1 周', whenEn: 'One week before going on site',
    whoZh: '负责 PM、现场工程师、Main Con', whoEn: 'Lead PM, site engineer, main contractor', outZh: '现场条件清单', outEn: 'Site-condition list',
    agenda: ag('lib-site', [['电源、网络、墙面是否完成', 'Power, network and walls ready'], ['进场时间和通道', 'Access time and route'], ['现场联系人', 'Site contact']]) },
  { key: 'lib-qc', zh: '内部质量复查会', en: 'Internal quality review', gate: '', whenZh: '交付前 2 天', whenEn: 'Two days before delivery',
    whoZh: '负责 PM、FW、相关组长', whoEn: 'Lead PM, FW, the team leads involved', outZh: '问题清单', outEn: 'Issue list',
    agenda: ag('lib-qc', [['对照细节清单逐项看', 'Check against the detail list item by item'], ['拼写、logo、像素规格', 'Spelling, logos, resolution specs']]) },
];

/* 卡在第几个阶段前(1 起;0 = 不卡)。阶段名见 lib/templates.ts 各服务的默认排期(REQ-048):
   效果图 Angle / Mood & angle / Material & model(后期成图);动画 Storyboard / Preview / Still frame 1、2(单帧)/ Post。
   没列的服务(通用 4 阶段模板:信息 / 制作 / 审阅 / 交付)M1、M2 卡「制作」,不卡 M3。 */
export const DEFAULT_GATES: Record<string, { m12: number; m3: number }> = {
  cgi: { m12: 1, m3: 3 },
  ani: { m12: 1, m3: 3 },
  scale: { m12: 2, m3: 4 },
  unitmodel: { m12: 2, m3: 4 },
  vrar: { m12: 2, m3: 5 },
  saleskit: { m12: 2, m3: 4 },
  led: { m12: 2, m3: 4 },
  projector: { m12: 2, m3: 4 },
  /* REQ-078(JM 1205 选「中控等也默认出现场会」):MAXHUB、TV、AV、弱电用的是通用 4 阶段模板,没有单独的「进场安装」,
     现场会卡「制作 / 执行」(第 2 个阶段,和 M1 / M2 同一道)。只是出厂值;PD / BD 可以在规则设置里改 */
  maxhub: { m12: 2, m3: 2 },
  tv: { m12: 2, m3: 2 },
  av: { m12: 2, m3: 2 },
  elv: { m12: 2, m3: 2 },
};
export const FALLBACK_GATE = { m12: 2, m3: 0 };
/* 存过的规则里没写到的业务(PD / BD 保存时还没有它)按出厂值;出厂也没有的按通用值 */
export const gateOfSvc = (rules: MeetingRules, svc: string) => rules.gates[svc] || DEFAULT_GATES[svc] || FALLBACK_GATE;
/* 现场会的出厂值:LED / 投影(含 MAXHUB、TV)、中控的 M3 */
export const siteByDefault = (biz: string, key: string) => (biz === 'led' || biz === 'control') && key === 'M3';

export const DEFAULT_MEETING_RULES: MeetingRules = {
  sets: {
    persp: set(M3_VISUAL('角度和氛围锁定后、后期成图前', 'After views and mood are locked, before post-production')),
    anim: set(M3_VISUAL('预演锁定后、渲染单帧前', 'After the preview is locked, before still frames are rendered')),
    model: set(M3_MODEL),
    digital: set(M3_VISUAL('材质灯光确认后、高清渲染前', 'After materials and lighting are confirmed, before high-res rendering')),
    saleskit: set(M3_KIT),
    led: set(M3_SITE),
    control: set(M3_SITE),
    other: set(M3_OTHER),
  },
  library: DEFAULT_LIBRARY,
  gates: DEFAULT_GATES,
  /* 效果图、动画、VR 讲的是一样的东西,一起开;硬件(LED / 投影 + 中控)一起开;其余各开各的 */
  groups: [['persp', 'anim', 'digital'], ['model'], ['saleskit'], ['led', 'control'], ['other']],
  mergeM1M2: true,
  remindDays: 3,
  m1Days: 2,
};

export const meetBizOf = (svc: string): MeetBiz => { const b = bizOfSvc(svc); return (b === 'overview' ? 'other' : b) as MeetBiz; };
export const tplsOf = (rules: MeetingRules, svc: string): MeetingTpl[] => rules.sets[meetBizOf(svc)] || rules.sets.other || [];

/* 落库前清洗(规则设置保存时用)。key 不能重复;M1 / M2 / M3 不能删;文字截断 */
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
function cleanTpl(raw: unknown, lib: boolean, biz = ''): MeetingTpl | null {
  const r = (raw || {}) as Partial<MeetingTpl>;
  const key = str(r.key, 40);
  const zh = str(r.zh, 80);
  if (!key || !/^[A-Za-z0-9_-]+$/.test(key) || !zh) return null;
  const seen = new Set<string>();
  const agenda: AgendaTpl[] = [];
  for (const a of (Array.isArray(r.agenda) ? r.agenda : []).slice(0, 40)) {
    const id = str((a as AgendaTpl)?.id, 60), azh = str((a as AgendaTpl)?.zh, 200);
    if (!id || !azh || seen.has(id)) continue;
    seen.add(id);
    agenda.push({ id, zh: azh, en: str((a as AgendaTpl)?.en, 300) });
  }
  const gate: TplGate = lib ? '' : key === 'M1' || key === 'M2' ? 'm12' : key === 'M3' ? 'm3' : r.gate === 'm12' || r.gate === 'm3' ? r.gate : '';
  /* REQ-078:「现场会 · 第三方也要开」。老规则里没有这一位的,按出厂值(LED / 投影、中控的 M3 = 是);只在和出厂不同或为「是」时写出来 */
  const site = lib ? false : typeof r.site === 'boolean' ? r.site : siteByDefault(biz, key);
  return { key, zh, en: str(r.en, 120), whenZh: str(r.whenZh, 120), whenEn: str(r.whenEn, 200), whoZh: str(r.whoZh, 200), whoEn: str(r.whoEn, 300),
    outZh: str(r.outZh, 200), outEn: str(r.outEn, 300), agenda, gate, ...(!lib && (site || siteByDefault(biz, key)) ? { site } : {}) };
}
export function validateMeetingRules(raw: unknown): { ok: true; rules: MeetingRules } | { ok: false; error: string } {
  const r = (raw || {}) as Partial<MeetingRules>;
  const sets: Record<string, MeetingTpl[]> = {};
  for (const b of MEET_BIZ) {
    const src = (r.sets && Array.isArray(r.sets[b]) ? r.sets[b] : DEFAULT_MEETING_RULES.sets[b]) as unknown[];
    const out: MeetingTpl[] = [];
    for (const x of src.slice(0, 12)) {
      const t = cleanTpl(x, false, b);
      if (!t) return { ok: false, error: '会议模板要有名称 / A meeting template needs a name' };
      if (out.some((o) => o.key === t.key)) return { ok: false, error: `会议「${t.zh}」重复了 / Duplicate meeting` };
      if (!t.agenda.length) return { ok: false, error: `会议「${t.zh}」至少要有一条议程 / “${t.en || t.zh}” needs at least one agenda item` };
      out.push(t);
    }
    for (const k of ['M1', 'M2', 'M3']) if (!out.some((o) => o.key === k)) return { ok: false, error: `${k} 不能删(可以改议程) / ${k} cannot be removed` };
    sets[b] = out;
  }
  const library: MeetingTpl[] = [];
  for (const x of (Array.isArray(r.library) ? r.library : DEFAULT_LIBRARY).slice(0, 30)) {
    const t = cleanTpl(x, true);
    if (!t || !t.agenda.length) return { ok: false, error: '可选会议要有名称和至少一条议程 / An optional meeting needs a name and at least one agenda item' };
    if (['M1', 'M2', 'M3', 'M12'].includes(t.key) || library.some((o) => o.key === t.key)) return { ok: false, error: `可选会议「${t.zh}」的标识重复了 / Duplicate optional meeting` };
    library.push(t);
  }
  const gates: Record<string, { m12: number; m3: number }> = {};
  const rg = (r.gates && typeof r.gates === 'object' ? r.gates : DEFAULT_GATES) as Record<string, { m12?: unknown; m3?: unknown }>;
  const n = (v: unknown) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(Math.max(x, 0), 50) : 0; };
  for (const [svc, g] of Object.entries(rg).slice(0, 80)) if (/^[a-z0-9_-]{1,40}$/i.test(svc)) gates[svc] = { m12: n(g?.m12), m3: n(g?.m3) };
  /* 分组:每个业务恰好在一组里;没写到的各自一组 */
  const used = new Set<string>();
  const groups: string[][] = [];
  for (const g of (Array.isArray(r.groups) ? r.groups : DEFAULT_MEETING_RULES.groups).slice(0, 20)) {
    const one = (Array.isArray(g) ? g : []).map(String).filter((b) => (MEET_BIZ as string[]).includes(b) && !used.has(b));
    one.forEach((b) => used.add(b));
    if (one.length) groups.push(one);
  }
  for (const b of MEET_BIZ) if (!used.has(b)) groups.push([b]);
  const days = (v: unknown, d: number) => { const x = Math.round(Number(v)); return Number.isFinite(x) && x >= 0 && x <= 60 ? x : d; };
  return { ok: true, rules: { sets, library, gates, groups, mergeM1M2: r.mergeM1M2 !== false, remindDays: days(r.remindDays, 3), m1Days: days(r.m1Days, 2) } };
}

/* ---------- 项目里存的 ---------- */
export interface MeetingAgendaItem { id: string; zh: string; en: string; own?: boolean }
export interface Meeting {
  id: string;
  kind: string;                     // M1 / M2 / M3 / M12(M1 + M2 合并)/ 模板 key / 可选会议库的 key
  lib?: boolean;                    // 从可选会议库加的(不卡阶段)
  pkgs: string[];                   // 这次会议讲哪几个业务(服务包 id)
  ticks: string[];                  // 已勾的议程 id
  own: { id: string; text: string }[];   // 只给本项目加的议程(不改模板)
  /* 记录后才有:当时的名称、议程、要点、日期、记录人 —— 以后模板怎么改都不动它 */
  done?: {
    at: number; by: string; date: string; note: string;
    zh: string; en: string; whoZh: string; whoEn: string; outZh: string; outEn: string;
    agenda: MeetingAgendaItem[];
    editedAt?: number; editedBy?: string;
  };
  e1?: { at: number; by: string };   // REQ-070:M1 开完后「E1 启动邮件 已发」的勾选
}
export interface GateOverride { gate: GateKey; reason: string; by: string; at: number }

/* ---------- 页面 / 判断用的「一次会议」 ---------- */
export interface Session {
  key: string;                      // 已存的 = 会议 id;还没动过的 = v:<kind>:<第一个服务包 id>
  kind: string;
  stored: Meeting | null;
  lib: boolean;
  pkgs: { pk: ServicePackage; pi: number }[];
  zh: string; en: string; whenZh: string; whenEn: string; whoZh: string; whoEn: string; outZh: string; outEn: string;
  agenda: (MeetingAgendaItem & { ticked: boolean })[];
  gates: GateKey[];                 // 这次会议卡哪些阶段(可选会议 = 空)
  covers: string[];                 // 记录后算哪几种会议开过了(M12 = M1 + M2)
  done: boolean;
  /* REQ-078:M1 / M2 / M12 整个项目一张。merged = 合进这张卡的所有存过的会议(旧项目可能有几条);
     records = 其中已记录的每一次(日期从早到晚);e1 = 任何一次勾过「E1 已发」 */
  project?: boolean;
  merged?: Meeting[];
  records?: { id: string; done: NonNullable<Meeting['done']>; e1?: { at: number; by: string } }[];
  e1?: { at: number; by: string };
}
/* 整个项目只开一次的会议种类 */
export const PROJECT_KINDS = ['M1', 'M2', 'M12'];

const uniq = <T,>(a: T[]) => [...new Set(a)];
const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
const join = (parts: string[], sep = ' / ') => uniq(parts.filter(Boolean)).join(sep);
export const coversOf = (kind: string): string[] => (kind === 'M12' ? ['M1', 'M2'] : [kind]);

/* 简单项目 M1 和 M2 合并成一次。复杂度是 REQ-067 的字段,那之前没有 = 不合并 */
export const mergeActive = (p: Project, rules: MeetingRules) => rules.mergeM1M2 && (p as { complexity?: string }).complexity === 'simple';

/* 几个业务一起开时:名称 / 参加 / 会后取各业务模板的并集,议程按文字去重 */
function mergedTpl(rules: MeetingRules, kind: string, pks: ServicePackage[], forKind?: (k: string) => ServicePackage[]) {
  const keys = coversOf(kind);
  const tpls: MeetingTpl[] = [];
  for (const k of keys) for (const pk of forKind ? forKind(k) : pks) {
    const t = tplsOf(rules, pk.svc).find((x) => x.key === k) || rules.library.find((x) => x.key === k);
    if (t) tpls.push(t);
  }
  const seen = new Set<string>();
  const agenda: MeetingAgendaItem[] = [];
  for (const t of tpls) for (const a of t.agenda) {
    const n = norm(a.zh);
    if (seen.has(n)) continue;
    seen.add(n);
    agenda.push({ id: a.id, zh: a.zh, en: a.en || a.zh });
  }
  /* 合并卡(M12):「M1 名 + M2 名」;同一种会议几个业务名字不同(细节会 / 现场会)时都列出来 */
  const byKey = (f: (t: MeetingTpl) => string) => keys.map((k) => join(tpls.filter((t) => t.key === k).map(f))).filter(Boolean).join(' + ');
  return {
    zh: byKey((t) => t.zh), en: byKey((t) => t.en || t.zh),
    whenZh: byKey((t) => t.whenZh), whenEn: byKey((t) => t.whenEn || t.whenZh),
    whoZh: byKey((t) => t.whoZh), whoEn: byKey((t) => t.whoEn || t.whoZh),
    outZh: byKey((t) => t.outZh), outEn: byKey((t) => t.outEn || t.outZh),
    agenda, gates: uniq(tpls.map((t) => t.gate).filter((g): g is GateKey => !!g)),
  };
}

const meetingsOf = (p: Project): Meeting[] => (Array.isArray(p.meetings) ? p.meetings : []);

/* 卡阶段的那一行在 pk.schedule 里的下标;-1 = 这个业务不卡。
   服务包上记过行 id(新建业务时记的,或 PD / BD 在项目里改的)就用它;那一行被删了、或没记过,按规则里的「第几个阶段」现算 */
export function gateRowIdx(pk: ServicePackage, g: GateKey, rules: MeetingRules): number {
  const pinned = pk.gateRows?.[g];
  if (pinned === '') return -1;
  if (pinned) { const i = pk.schedule.findIndex((r) => r.id === pinned); if (i >= 0) return i; }
  const n = gateOfSvc(rules, pk.svc)[g];
  if (!n || n <= 0) return -1;
  const stages = pk.schedule.map((r, i) => ({ r, i })).filter((x) => isStageRow(x.r));
  return stages[n - 1] ? stages[n - 1].i : -1;
}
/* 新建业务时把卡阶段的行 id 记下来 */
export function stampGateRows(pk: ServicePackage, rules: MeetingRules) {
  const out: { m12?: string; m3?: string } = {};
  for (const g of GATE_KEYS) {
    const n = gateOfSvc(rules, pk.svc)[g];
    const stages = pk.schedule.filter(isStageRow);
    out[g] = n > 0 && stages[n - 1]?.id ? stages[n - 1].id! : '';
  }
  pk.gateRows = out;
}

/* 这个项目要开哪几次会。
   已经存下来的会议(勾过议程 / 改过业务 / 记录了)照存的显示;其余的服务包按规则里的分组,每组、每种会议各一张卡。
   M3 只给有 M3 阶段的业务;简单项目且开关打开时 M1、M2 合成一张(M12)。 */
export function planSessions(p: Project, rules: MeetingRules): Session[] {
  if (isApproach(p)) return [];
  const pkgs = (p.packages || []).map((pk, pi) => ({ pk, pi })).filter((x) => !!x.pk.id);
  const byId = new Map(pkgs.map((x) => [x.pk.id!, x]));
  const stored = meetingsOf(p);
  const out: Session[] = [];
  const mk = (kind: string, m: Meeting | null, list: { pk: ServicePackage; pi: number }[], lib: boolean): Session => {
    const t = mergedTpl(rules, kind, list.map((x) => x.pk));
    const d = m?.done;
    const own = (m?.own || []).map((o) => ({ id: o.id, zh: o.text, en: o.text, own: true }));
    const agenda = d ? d.agenda.map((a) => ({ ...a, ticked: true }))
      : [...t.agenda, ...own].map((a) => ({ ...a, ticked: !!m?.ticks.includes(a.id) }));
    return {
      key: m ? m.id : `v:${kind}:${list[0]?.pk.id || ''}`, kind, stored: m, lib,
      pkgs: list, agenda, done: !!d, covers: lib ? [] : coversOf(kind), gates: lib ? [] : t.gates,
      zh: d?.zh || t.zh || kind, en: d?.en || t.en || kind, whenZh: t.whenZh, whenEn: t.whenEn,
      whoZh: d?.whoZh || t.whoZh, whoEn: d?.whoEn || t.whoEn, outZh: d?.outZh || t.outZh, outEn: d?.outEn || t.outEn,
    };
  };
  const kindsOf = (pk: ServicePackage) => tplsOf(rules, pk.svc).map((t) => t.key);

  /* ---- REQ-078:M1 / M2 / M1 + M2 合并卡,整个项目各一张 ---- */
  const all = pkgs.filter((x) => kindsOf(x.pk).includes('M1'));                          // M1:所有业务(深圳 + 第三方)
  const sz = pkgs.filter((x) => !isThird(x.pk) && kindsOf(x.pk).includes('M2'));         // M2:只讲深圳做的业务
  const st = (k: string) => stored.filter((m) => !m.lib && m.kind === k);
  /* 一张卡:存过的几条(旧项目按业务分组时存下的)合成一张 —— 有一条记录了就算已开,日期取最早的,每一次记录都列出来;
     都没记录 → 一张「未开」的卡,勾过的议程合在一起。存的记录一个字不改 */
  const projectCard = (kind: string, ms: Meeting[], list: { pk: ServicePackage; pi: number }[], forKind: (k: string) => ServicePackage[]): Session => {
    const t = mergedTpl(rules, kind, list.map((x) => x.pk), forKind);
    const done = ms.filter((m) => m.done).sort((a, b) => a.done!.date.localeCompare(b.done!.date) || a.done!.at - b.done!.at);
    const primary = done[0] || ms[0] || null;
    const d = primary?.done;
    const own = ms.flatMap((m) => m.own.map((o) => ({ id: o.id, zh: o.text, en: o.text, own: true })));
    const agenda = d ? d.agenda.map((a) => ({ ...a, ticked: true }))
      : [...t.agenda, ...own].map((a) => ({ ...a, ticked: ms.some((m) => m.ticks.includes(a.id)) }));
    const e1 = done.map((m) => m.e1).find(Boolean);
    return {
      key: primary ? primary.id : `v:${kind}`, kind, stored: primary, lib: false, project: true, merged: ms,
      records: done.map((m) => ({ id: m.id, done: m.done!, ...(m.e1 ? { e1: m.e1 } : {}) })), ...(e1 ? { e1 } : {}),
      pkgs: list, agenda, done: !!d, covers: coversOf(kind), gates: t.gates,
      zh: d?.zh || t.zh || kind, en: d?.en || t.en || kind, whenZh: t.whenZh, whenEn: t.whenEn,
      whoZh: d?.whoZh || t.whoZh, whoEn: d?.whoEn || t.whoEn, outZh: d?.outZh || t.outZh, outEn: d?.outEn || t.outEn,
    };
  };
  const forKind = (k: string) => (k === 'M2' ? sz : all).map((x) => x.pk);
  /* 简单项目:M1 + M2 合成一张(全部是第三方时不用 M2,只剩 M1)。已经分开存过 M1 / M2 的,照分开的显示 */
  const showM12 = st('M12').length > 0 || (mergeActive(p, rules) && sz.length > 0 && !st('M1').length && !st('M2').length);
  if (showM12 && all.length) out.push(projectCard('M12', st('M12'), all, forKind));
  if (all.length && (st('M1').length || !showM12)) out.push(projectCard('M1', st('M1'), all, forKind));
  if ((sz.length && !showM12) || st('M2').length) out.push(projectCard('M2', st('M2'), sz, forKind));

  /* ---- M3 和 PD / BD 在模板里新增的种类:照旧按分组,每组、每种会议各一张卡 ---- */
  const allKinds = uniq(pkgs.flatMap((x) => kindsOf(x.pk)));
  const order = uniq([...allKinds.filter((k) => !['M1', 'M2', 'M3'].includes(k)), 'M3', ...stored.filter((m) => !m.lib && !PROJECT_KINDS.includes(m.kind)).map((m) => m.kind)]);
  const covered = (pkId: string, k: string) => stored.some((m) => !m.lib && coversOf(m.kind).includes(k) && m.pkgs.includes(pkId));
  for (const kind of order) {
    for (const m of stored.filter((x) => !x.lib && x.kind === kind)) {
      const list = m.pkgs.map((id) => byId.get(id)).filter((x): x is { pk: ServicePackage; pi: number } => !!x);
      if (!list.length && !m.done) continue;   // 讲的业务都删掉了、又没记录:不显示
      out.push(mk(kind, m, list, false));
    }
    /* 还没存过的:按分组出卡。这个业务要不要开这种会议:模板里有、还没有存过的会议讲它;卡 M3 阶段的还要这个业务有 M3 阶段;
       第三方做的业务只开标了「现场会」的 */
    const need = (x: { pk: ServicePackage }) => {
      const id = x.pk.id!;
      if (!kindsOf(x.pk).includes(kind) || covered(id, kind)) return false;
      const tpl = tplsOf(rules, x.pk.svc).find((t) => t.key === kind);
      if (isThird(x.pk) && !tpl?.site) return false;
      if (tpl?.gate === 'm3' && gateRowIdx(x.pk, 'm3', rules) < 0) return false;
      return true;
    };
    const rest = pkgs.filter(need);
    for (const g of rules.groups) {
      const list = rest.filter((x) => g.includes(meetBizOf(x.pk.svc)));
      if (list.length) out.push(mk(kind, null, list, false));
    }
  }
  /* 从可选会议库加到本项目的 */
  for (const m of stored.filter((x) => x.lib)) {
    const list = m.pkgs.map((id) => byId.get(id)).filter((x): x is { pk: ServicePackage; pi: number } => !!x);
    out.push(mk(m.kind, m, list, true));
  }
  return out;
}
export function findSession(p: Project, rules: MeetingRules, key: string): Session | null {
  const all = planSessions(p, rules);
  const hit = all.find((s) => s.key === key);
  if (hit) return hit;
  /* REQ-078:升级前打开的页面还带着旧的 key(v:M1:<业务 id>)、或者别人刚勾了第一条(v:M1 已经存成一条)—— 都对到整个项目那一张 */
  const old = /^v:(M1|M2|M12)(:|$)/.exec(key);
  return old ? all.find((s) => s.project && s.kind === old[1]) || null : null;
}

/* 这个业务的某种会议开过了吗(记录过、且讲了这个业务) */
export const meetingHeld = (p: Project, pkId: string | undefined, kind: string) =>
  /* REQ-078:M1、M2 整个项目一次 —— 有一条记录了(讲哪几个业务都行,后来加的业务也算)就算全部业务开过 */
  kind === 'M1' || kind === 'M2'
    ? meetingsOf(p).some((m) => !m.lib && !!m.done && coversOf(m.kind).includes(kind))
    : !!pkId && meetingsOf(p).some((m) => !m.lib && !!m.done && coversOf(m.kind).includes(kind) && m.pkgs.includes(pkId));
/* 这个业务的某一道(m12 / m3)要开哪几种会。第三方做的业务:m12 只要 M1;别的只要标了「现场会」的(REQ-078) */
export function gateKinds(pk: ServicePackage, g: GateKey, rules: MeetingRules): string[] {
  const ts = tplsOf(rules, pk.svc).filter((t) => t.gate === g);
  return (isThird(pk) ? ts.filter((t) => t.key === 'M1' || t.site) : ts).map((t) => t.key);
}

/* 上线日之后建的项目 / 加的业务才卡阶段;售前记录不卡 */
export const gateEnforced = (p: Project, pk: ServicePackage, since: number) =>
  !!since && !isApproach(p) && (pk.addedAt ?? p.approach?.convertedAt ?? p.created) >= since;

/* 这个阶段(pk.schedule[rowIdx])现在要开始,还缺哪几次会议。空 = 可以开始。
   卡的是「那一行和它后面的所有阶段」;破例开工过的那一道不再拦 */
export interface Missing { gate: GateKey; kinds: string[]; zh: string[]; en: string[] }
export function missingMeetings(p: Project, pk: ServicePackage, rowIdx: number, rules: MeetingRules): Missing[] {
  const out: Missing[] = [];
  for (const g of GATE_KEYS) {
    const gi = gateRowIdx(pk, g, rules);
    if (gi < 0 || rowIdx < gi) continue;
    if ((pk.gateOverrides || []).some((o) => o.gate === g)) continue;
    const kinds = gateKinds(pk, g, rules).filter((k) => !meetingHeld(p, pk.id, k));
    if (kinds.length) out.push({ gate: g, kinds, zh: kinds.map((k) => kindLabel(rules, pk.svc, k, 'zh')), en: kinds.map((k) => kindLabel(rules, pk.svc, k, 'en')) });
  }
  return out;
}
/* 给人看的会议叫法:M1 / M2 / M3 直接写;PD / BD 自己加的种类写它的名称(「色彩确认会」),不写内部标识 */
export function kindLabel(rules: MeetingRules, svc: string, kind: string, lang: 'zh' | 'en'): string {
  if (/^M[123]$/.test(kind)) return kind;
  const t = tplsOf(rules, svc).find((x) => x.key === kind);
  if (!t) return kind;
  return lang === 'zh' ? `「${t.zh}」` : `“${t.en || t.zh}”`;
}
/* 给人看的一句话 */
export function blockReason(miss: Missing[], lang: 'zh' | 'en') {
  const ks = uniq(miss.flatMap((m) => (lang === 'zh' ? m.zh : m.en)));
  return lang === 'zh' ? `先开 ${ks.join('、')} 会议并记录,才能开始这个阶段` : `Hold and record meeting ${ks.join(', ')} before starting this stage`;
}
export const BLOCK_MSG = (miss: Missing[]) => `${blockReason(miss, 'zh')} / ${blockReason(miss, 'en')}`;

/* 标为「进行中 / 已完成」= 开始。「受阻」不算开始 */
export const isStarting = (from: string, to: string) => (to === 'wip' || to === 'done') && from !== 'wip' && from !== 'done';

/* ---------- 谁能做什么 ---------- */
type Who = { name: string; role: string };
const full = (u: Who) => u.role === 'director' || u.role === 'bd';
const owner = (u: Who, p: Project) => (p.owners || []).includes(u.name);
/* 记录会议 / 勾议程 / 加一条 / 改哪几个业务一起开:PD / BD、负责 PM;M1(和合并卡)Sales 也可以。其他角色只读 */
export const canRecordMeeting = (u: Who, p: Project, kind: string) =>
  full(u) || owner(u, p) || (!!p.backupPm && p.backupPm === u.name)   // REQ-067:后备 PM(排期页上的会议)
  || (u.role === 'sales' && coversOf(kind).includes('M1'));
/* 给本项目加一次会议(可选会议库) */
export const canAddMeeting = (u: Who, p: Project) => full(u) || owner(u, p) || (!!p.backupPm && p.backupPm === u.name);
/* 记录后只读;PD / BD 可以改。破例开工、改卡哪个阶段也只有 PD / BD */
export const canEditMeeting = (u: Who) => full(u);

/* ---------- 提醒(REQ-071) ---------- */
export function minusWorkingDays(day: string, n: number): string {
  let d = day as LocalDate;
  for (let left = n, guard = 0; left > 0 && guard < 400; guard++) {
    d = addDays(d, -1);
    if (isWorkingDay(d)) left--;
  }
  return d;
}
export interface MeetingAlert {
  type: 'due' | 'override';         // due = 阶段快到了会议还没记录;override = 没开会就破例开工了
  p: Project; s: Session;
  start: string;                    // 卡的那个阶段的开始日(几个业务取最早的)
  stageZh: string; stageEn: string;
  reason?: string; by?: string;     // 破例的原因
  soft?: boolean;                   // 老项目(上线前建的,不拦):只在总览里提示,不进 PM 的待办
}
/* 每个项目:还没记录、又卡阶段的会议 ——
   · 卡的阶段还没开始,而且开始日前 N 个工作日已经到了(或已经过了开始日)→ due;
   · 卡的阶段是破例开工的 → override(会议补记后消失)。
   老项目(不拦的)同样提醒 due(标 soft:只在总览提示、不进待办),但已经开工的阶段不追。 */
export function meetingAlerts(projects: Project[], rules: MeetingRules, today: string = localDay(), since = 0): MeetingAlert[] {
  const out: MeetingAlert[] = [];
  for (const p of projects) {
    /* 归档的、已经完成 / 收尾的项目不提醒 */
    if (isApproach(p) || p.archived || p.stage === 'complete' || p.stage === 'invoice') continue;
    for (const s of planSessions(p, rules)) {
      if (s.done || !s.gates.length) continue;
      let due: MeetingAlert | null = null, ov: MeetingAlert | null = null;
      const soft = !!since && !s.pkgs.some(({ pk }) => gateEnforced(p, pk, since));
      for (const { pk } of s.pkgs) for (const g of s.gates) {
        const gi = gateRowIdx(pk, g, rules);
        if (gi < 0) continue;
        const row = pk.schedule[gi];
        const o = (pk.gateOverrides || []).find((x) => x.gate === g);
        const base = { p, s, soft, stageZh: row.task || row.phase, stageEn: row.taskEn || row.task || row.phase };
        const d = planDates(pk, pkgStart(p, pk))[gi];
        const start = d ? localDay(d.start) : '';
        if (o) { if (!ov) ov = { ...base, type: 'override', start, reason: o.reason, by: o.by }; continue; }
        if (row.status === 'wip' || row.status === 'done') continue;
        if (!start || today < minusWorkingDays(start, rules.remindDays)) continue;
        if (!due || start < due.start) due = { ...base, type: 'due', start };
      }
      if (ov) out.push(ov); else if (due) out.push(due);
    }
  }
  /* 新项目的排前面,老项目的提示排后面;各自按阶段开始日 */
  return out.sort((a, b) => Number(!!a.soft) - Number(!!b.soft) || (a.start || '9').localeCompare(b.start || '9'));
}
/* 我的待办:我负责的项目里「该约会议了」的 */
/* 老项目不强制补会议:不进待办,只在总览里提示 */
export const meetingTodos = (alerts: MeetingAlert[], me: Who) => alerts.filter((a) => a.type === 'due' && !a.soft && owner(me, a.p));
