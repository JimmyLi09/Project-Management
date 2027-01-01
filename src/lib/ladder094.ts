/* ===== REQ-094 · 每一关并排管理模块、1 对 1 固定提问、案例;晋级路线每一级的 4 段说明 =====
   纯计算和出厂内容,前后端、单元测试都用;不碰数据库。

   两样新内容,各存成 tr_config 里单独的一行(不放进关卡 / 职位清单本身 —— 那两份数据一个字不动):
   · side     每个业务的关 2 / 关 3-1 / 关 3-2 各有:同时修的管理模块、1 对 1 固定提问、本关案例(题目 + 参考方案)。
              存的是 { 业务: { 关: {...} } },只存 PD / BD 保存过的那几格;没存过的按出厂值(附录 E,7 个业务一样;PD / BD 加的业务也一样)。
   · posinfo  每个职位 4 段说明:定位 / 能自己决定什么 / 这一级学什么 / 怎么评。
              存的是 { 职位 key: {...} },只存保存过的;没存过的按出厂值(附录 A,4 个内置职位;别的职位是空的,页面显示「待补充」)。
   升级不写库;旧代码不认识这两行,读不到也不会动它们。

   不改任何规则:管理模块过没过不卡这一关;这里只告诉带教人和学员「这一关建议同时修什么、1 对 1 会问什么」。
   案例的参考方案只给带教人、评审人、PD / BD(redactSide 把它去掉后才发给别人)。 */
import { engDirText, engExamText, engMenteesText, type Promo } from './train';

export type SideStageId = 's2' | 's3' | 's4';
export const SIDE_STAGES: SideStageId[] = ['s2', 's3', 's4'];
export const isSideStage = (x: unknown): x is SideStageId => typeof x === 'string' && (SIDE_STAGES as string[]).includes(x);

export interface SideStage {
  mods: string[];                    // 同时修的管理模块(模块库里的编号)
  askZh: string; askEn: string;      // 1 对 1 的固定提问
  caseZh: string; caseEn: string;    // 本关案例:题目(选填)
  keyZh: string; keyEn: string;      // 本关案例:参考方案(只给带教人、评审人、PD / BD)
}
/* 给页面的:custom = 这一格 PD / BD 保存过(不是出厂值) */
export type SideView = SideStage & { custom: boolean };
export type SideStore = Record<string, Partial<Record<SideStageId, SideStage>>>;
export type SideAll = Record<string, Record<SideStageId, SideView>>;

/* 附录 E(英文由开发补,见需求文档 4. 落地说明) */
export const DEFAULT_SIDE: Record<SideStageId, SideStage> = {
  s2: { mods: ['M1', 'M2'],
    askZh: '这个业务哪个确认节点最容易出问题？为什么？', askEn: 'Which confirmation point in this service is most likely to go wrong? Why?',
    caseZh: '', caseEn: '', keyZh: '', keyEn: '' },
  s3: { mods: ['M3', 'M4', 'M5'],
    askZh: '这周你用五问汇报过什么问题？对方怎么回应的？', askEn: 'What problem did you report with the five questions this week? How did the other person respond?',
    caseZh: '客户在渲染大图之后要求改角度（第三轮修改，希望交付日期不变）。先自己写五问。',
    caseEn: 'After the final renders are done, the client asks to change the camera angle (third round of changes, and they want the delivery date kept). Write your five questions first.',
    keyZh: '属于 Level 2。A 按变更处理，业务出 revised quotation，客户书面确认后重做；B 原角度按期交付，新角度作为追加项；C 后期能做到就不重渲。',
    keyEn: 'This is Level 2. A — treat it as a change: Sales issues a revised quotation and the work is redone once the client confirms in writing; B — deliver the original angle on time and treat the new angle as an add-on; C — if post-production can achieve it, do not re-render.' },
  s4: { mods: ['M6', 'M7', 'M8'],
    askZh: '这个项目里哪件事是你自己定的？哪件事你升级了？为什么？', askEn: 'In this project, what did you decide yourself? What did you escalate? Why?',
    caseZh: '', caseEn: '', keyZh: '', keyEn: '' },
};

const MOD_RE = /^M\d{1,3}$/;
const str = (x: unknown, n: number) => String(x ?? '').trim().slice(0, n);
export const SIDE_MAX = { mods: 12, ask: 300, case: 2000, key: 4000 };

/* 读库里存的一格:只留认识的字段;编号不合规、重复的丢掉;传了 modIds 就把模块库里已经没有的也去掉 */
function normStage(raw: unknown, modIds?: string[]): SideStage {
  const s = (raw || {}) as Partial<SideStage>;
  const seen = new Set<string>();
  const mods = (Array.isArray(s.mods) ? s.mods : []).map((x) => String(x)).filter((x) => MOD_RE.test(x) && !seen.has(x) && (seen.add(x), true) && (!modIds || modIds.includes(x))).slice(0, SIDE_MAX.mods);
  return { mods, askZh: str(s.askZh, SIDE_MAX.ask), askEn: str(s.askEn, SIDE_MAX.ask), caseZh: str(s.caseZh, SIDE_MAX.case), caseEn: str(s.caseEn, SIDE_MAX.case), keyZh: str(s.keyZh, SIDE_MAX.key), keyEn: str(s.keyEn, SIDE_MAX.key) };
}
export function normSideStore(raw: unknown): SideStore {
  const out: SideStore = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [biz, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    for (const sid of SIDE_STAGES) {
      const one = (v as Record<string, unknown>)[sid];
      if (one && typeof one === 'object') (out[biz] ||= {})[sid] = normStage(one);
    }
  }
  return out;
}

/* 一格现在是什么:保存过的用保存的,没保存过的用出厂值。modIds = 模块库里现在有的编号(删掉的模块不再显示) */
export function sideOf(store: SideStore, biz: string, sid: SideStageId, modIds?: string[]): SideView {
  const saved = store[biz]?.[sid];
  const base = saved || DEFAULT_SIDE[sid];
  return { ...base, mods: base.mods.filter((m) => !modIds || modIds.includes(m)), custom: !!saved };
}
export function sideAll(store: SideStore, bizKeys: string[], modIds?: string[]): SideAll {
  return Object.fromEntries(bizKeys.map((b) => [b, Object.fromEntries(SIDE_STAGES.map((s) => [s, sideOf(store, b, s, modIds)])) as Record<SideStageId, SideView>]));
}
/* 发给看不到参考方案的人:把参考方案去掉 */
export function redactSide(all: SideAll): SideAll {
  return Object.fromEntries(Object.entries(all).map(([b, ss]) => [b, Object.fromEntries(Object.entries(ss).map(([s, v]) => [s, { ...v, keyZh: '', keyEn: '' }])) as Record<SideStageId, SideView>]));
}

/* 保存前的检查。错的直接抛(中文 / English);modIds = 模块库里现在有的编号 */
export function cleanSideStage(raw: unknown, modIds: string[]): SideStage {
  const s = (raw || {}) as Partial<SideStage>;
  const list = Array.isArray(s.mods) ? s.mods.map((x) => String(x)) : [];
  const unknown = list.filter((x) => !modIds.includes(x));
  if (unknown.length) throw new Error(`模块库里没有 ${unknown.join('、')} / ${unknown.join(', ')} not found in the module library`);
  if (new Set(list).size > SIDE_MAX.mods) throw new Error(`最多选 ${SIDE_MAX.mods} 个模块 / Choose at most ${SIDE_MAX.mods} modules`);
  const tooLong = (v: unknown, n: number, zh: string, en: string) => { if (String(v ?? '').trim().length > n) throw new Error(`${zh}最多 ${n} 个字 / ${en}: at most ${n} characters`); };
  tooLong(s.askZh, SIDE_MAX.ask, '1 对 1 提问', '1-on-1 question'); tooLong(s.askEn, SIDE_MAX.ask, '1 对 1 提问(英文)', '1-on-1 question (English)');
  tooLong(s.caseZh, SIDE_MAX.case, '案例题目', 'Case'); tooLong(s.caseEn, SIDE_MAX.case, '案例题目(英文)', 'Case (English)');
  tooLong(s.keyZh, SIDE_MAX.key, '参考方案', 'Reference answer'); tooLong(s.keyEn, SIDE_MAX.key, '参考方案(英文)', 'Reference answer (English)');
  const out = normStage({ ...s, mods: modIds.filter((m) => list.includes(m)) });   // 按模块库的顺序排
  if (!out.caseZh && !out.caseEn && (out.keyZh || out.keyEn)) throw new Error('写了参考方案就要写案例题目 / A reference answer needs a case');
  return out;
}

/* ── 1 对 1 提问:一个人现在正在走的关(已解锁、还没过)对应的固定提问;同一句只列一次,后面带上是哪几关 ── */
export interface AskLine { zh: string; en: string; at: { biz: string; sid: SideStageId }[] }
export function asksFor(stages: { track: string; sid: string; status: string }[], side: (biz: string, sid: SideStageId) => Pick<SideStage, 'askZh' | 'askEn'>): AskLine[] {
  const out: AskLine[] = [];
  for (const sid of SIDE_STAGES) {   // 按关的顺序:关 2 → 3-1 → 3-2
    for (const s of stages) {
      if (s.track === 'main' || s.sid !== sid || s.status !== 'open') continue;
      const q = side(s.track, sid);
      if (!q.askZh && !q.askEn) continue;
      const zh = q.askZh || q.askEn, en = q.askEn || q.askZh;
      const hit = out.find((x) => x.zh === zh);
      if (hit) hit.at.push({ biz: s.track, sid }); else out.push({ zh, en, at: [{ biz: s.track, sid }] });
    }
  }
  return out;
}

/* ── 晋级路线:每个职位 4 段说明 ── */
export interface PosText {
  roleZh: string; roleEn: string;         // 定位
  decideZh: string; decideEn: string;     // 能自己决定什么
  learnZh: string; learnEn: string;       // 这一级学什么
  assessZh: string; assessEn: string;     // 怎么评
}
export type PosTextView = PosText & { custom: boolean };
export type PosTextStore = Record<string, PosText>;
export const POS_ROWS: { k: 'role' | 'decide' | 'learn' | 'assess'; zh: string; en: string }[] = [
  { k: 'role', zh: '定位', en: 'Role' },
  { k: 'decide', zh: '能自己决定什么', en: 'What they can decide' },
  { k: 'learn', zh: '这一级学什么', en: 'What to learn at this level' },
  { k: 'assess', zh: '怎么评', en: 'How they are assessed' },
];
export const POS_TEXT_MAX = 600;
export const EMPTY_POS_TEXT: PosText = { roleZh: '', roleEn: '', decideZh: '', decideEn: '', learnZh: '', learnEn: '', assessZh: '', assessEn: '' };
const pt = (roleZh: string, roleEn: string, decideZh = '', decideEn = '', learnZh = '', learnEn = '', assessZh = '', assessEn = ''): PosText => ({ roleZh, roleEn, decideZh, decideEn, learnZh, learnEn, assessZh, assessEn });

/* 附录 A(附录里标 ★ 的是整理时的建议记号,不是内容,出厂文字里不带;「留位置,待补充」的格子是空的) */
export const DEFAULT_POS_TEXT: Record<string, PosText> = {
  coord: pt('含实习生、新人。在带教人指导下跟项目，逐步独立带 Coordinator 级项目', 'Includes interns and new joiners. Follows projects under a mentor’s guidance and gradually runs Coordinator-level projects independently',
    'Level 1 安排类：自己提出，执行前确认；业务到「可独立」且管理行为过线后完全自主', 'Level 1 (arrangements): proposes them and gets confirmation before acting; fully autonomous once the service reaches “Independent” and management behaviour is above the line',
    '定级后的个人计划：所选业务的关卡 + M0（必修）+ M1 – M8 按定级结果选 + 技能模块按需', 'The personal plan made after placement: the stages of the chosen services + M0 (compulsory) + M1 – M8 chosen from the placement result + skill modules as needed',
    '业务测验、讲解和演练评分、签核；管理行为五项打分（平均 ≥ 3.5 且无一项低于 3）', 'Service quizzes, scored presentations and simulations, sign-offs; the five management behaviours are scored (average ≥ 3.5 and no item below 3)'),
  pm: pt('各主要业务的负责 PM', 'The PM in charge of each main service',
    'Level 1 完全自主；Level 2 带五问和方案共同评估', 'Level 1: fully autonomous; Level 2: brings the five questions and options to assess together',
    '', '',
    'KPI 质量分 5 项 + 季度评估；管理行为每季度打分', 'The 5 KPI quality items + the quarterly review; management behaviour scored every quarter'),
  senior: pt('全套项目的负责 PM，兼带教人', 'The PM in charge of full-package projects; also a mentor',
    '代主管确认新人的 Level 1 安排；Level 3 仍需升级', 'Confirms new joiners’ Level 1 arrangements on the supervisor’s behalf; Level 3 still has to be escalated',
    '', '',
    'KPI；管理行为平均 ≥ 4.0', 'KPI; management behaviour average ≥ 4.0'),
  director: pt('带团队、开发业务、创新', 'Leads the team, develops business, innovates'),
  /* REQ-105 · 工程师线三级(附录 A;JM 12-31 同意先按草稿做,PD / BD 可以在平台上改)。Senior Engineer 的「学什么」「怎么评」留位置,显示「待补充」 */
  jr_engineer: pt('新入职或转岗。在带教人指导下跟现场勘测、画图、核对设备', 'New joiner or someone who has changed role. Follows site surveys, drawings and equipment checks under a mentor’s guidance',
    '现场测量和记录自己做；技术方案、图纸、设备型号发出去之前要带教人确认', 'Does site measurements and records on their own; technical proposals, drawings and equipment models need the mentor’s confirmation before they go out',
    '公司流程基础；LED、投影、电视 · MAXHUB、中控的产品基础；勘测清单；图纸规范；AV 方案成本平台怎么用', 'Company process basics; product basics for LED, projection, TV · MAXHUB and control systems; the survey checklist; drawing standards; how to use the AV proposal costing platform',
    '技术测验；带教人签核的勘测记录和图纸', 'Technical tests; survey records and drawings signed off by the mentor'),
  engineer: pt('独立负责一个硬件项目的现场勘测、技术方案、图纸、设备清单和供应商的技术对接', 'Independently responsible for a hardware project’s site survey, technical proposal, drawings, equipment list and technical liaison with suppliers',
    '常规项目的方案和图纸自己定稿；非标项目（融合、异形屏、要加固结构）和换供应商要 Senior Engineer 或 PD 确认', 'Finalises proposals and drawings for standard projects; non-standard projects (blending, irregular screens, structural reinforcement) and supplier changes need confirmation from a Senior Engineer or PD',
    '融合与异形屏；多系统联动；供应商评估；设备清单和成本的关系', 'Blending and irregular screens; multi-system integration; supplier evaluation; how the equipment list relates to cost',
    'PD / BD 每季度抽查方案和图纸；项目结束后的技术复盘', 'PD / BD spot-check proposals and drawings every quarter; a technical review after each project'),
  sr_engineer: pt('复杂项目的技术负责人。带 Junior Engineer；定技术标准、图纸模板和供应商名单', 'Technical lead on complex projects. Mentors Junior Engineers; sets technical standards, drawing templates and the supplier list',
    '非标方案定稿；推荐新供应商和新产品（PD 批准后进产品库）', 'Finalises non-standard proposals; recommends new suppliers and products (added to the product library once PD approves)'),
};

function normPosText(raw: unknown): PosText {
  const s = (raw || {}) as Partial<PosText>;
  return Object.fromEntries((Object.keys(EMPTY_POS_TEXT) as (keyof PosText)[]).map((k) => [k, str(s[k], POS_TEXT_MAX)])) as unknown as PosText;
}
export function normPosStore(raw: unknown): PosTextStore {
  const out: PosTextStore = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (v && typeof v === 'object' && !Array.isArray(v)) out[k] = normPosText(v);
  return out;
}
export function posTextOf(store: PosTextStore, key: string): PosTextView {
  const saved = store[key];
  return { ...(saved || DEFAULT_POS_TEXT[key] || EMPTY_POS_TEXT), custom: !!saved };
}
export function cleanPosText(raw: unknown): PosText {
  const s = (raw || {}) as Partial<PosText>;
  for (const r of POS_ROWS) for (const l of ['Zh', 'En'] as const) {
    if (String(s[`${r.k}${l}` as keyof PosText] ?? '').trim().length > POS_TEXT_MAX) throw new Error(`「${r.zh}」最多 ${POS_TEXT_MAX} 个字 / “${r.en}”: at most ${POS_TEXT_MAX} characters`);
  }
  return normPosText(s);
}

/* 晋级路线的顺序:顺着「下一级」排(没有人把它当下一级的职位是起点),一条线走完再排下一条;不在任何线上的职位排最后。
   line = true:这个职位在一条晋级线上(自己有下一级,或者是别人的下一级) */
export function ladderOrder<T extends { key: string; next?: string }>(list: T[]): { pos: T; line: boolean; arrow: boolean }[] {
  const by = new Map(list.map((p) => [p.key, p]));
  const nextOf = (p: T) => (p.next && by.has(p.next) && p.next !== p.key ? by.get(p.next)! : null);
  const targets = new Set(list.map((p) => nextOf(p)?.key).filter(Boolean) as string[]);
  const out: { pos: T; line: boolean; arrow: boolean }[] = [];
  const done = new Set<string>();
  const walk = (start: T) => {
    for (let p: T | null = start; p && !done.has(p.key); p = nextOf(p)) {
      done.add(p.key);
      const n = nextOf(p);
      out.push({ pos: p, line: true, arrow: !!n && !done.has(n.key) });
    }
  };
  for (const p of list) if (nextOf(p) && !targets.has(p.key)) walk(p);           // 起点
  for (const p of list) if (!done.has(p.key) && (nextOf(p) || targets.has(p.key))) walk(p);   // 绕成圈的(配置错了也要显示出来)
  for (const p of list) if (!done.has(p.key)) out.push({ pos: p, line: false, arrow: false });
  return out;
}

/* 晋级条件写成几行字(只读显示用;条件本身是平台原有的,这里不改) */
export function promoLines(p: Promo | null | undefined, lang: 'zh' | 'en', bizName: (k: string) => string, levelName: (v: number) => string): string[] {
  if (!p) return [];
  const zh = lang === 'zh';
  const out: string[] = [];
  /* REQ-105 · 工程师线:技术方向、带过几名工程师、手动确认项、技术测验(「技术测验」由 PD / BD 手动确认)。
     REQ-106:「技术方向」按工程师能力矩阵自动算 */
  if (p.eng) {
    const tick = zh ? '(PD / BD 手动确认)' : ' (confirmed by PD / BD)';
    for (const r of p.eng.dirs) out.push(`${engDirText(r, lang)}${zh ? '(按工程师能力矩阵自动算)' : ' (counted from the engineer matrix)'}`);
    if (p.eng.mentees > 0) out.push(engMenteesText(p.eng.mentees, lang));
    for (const m of p.manual) out.push(`${zh ? m.zh : m.en || m.zh}${tick}`);
    if (p.eng.exam) out.push(`${engExamText(lang)}${tick}`);
    return out;
  }
  for (const r of p.matrix) {
    const names = r.bizs.map(bizName).join(' / ');
    out.push(`${names}${r.need < r.bizs.length ? (zh ? ` 中至少 ${r.need} 个` : ` — at least ${r.need}`) : ''}「${levelName(r.level)}」`);
  }
  if (p.mentees > 0) out.push(zh ? `带教新人走完新人期:${p.mentees}` : `Mentees through the induction: ${p.mentees}`);
  if (p.kpi) out.push(zh ? `季度项目分值 ≥ ${p.kpi.min} · 连续 ${p.kpi.quarters} 个季度` : `Quarterly project score ≥ ${p.kpi.min} · ${p.kpi.quarters} quarters in a row`);
  for (const m of p.manual) out.push(`${zh ? m.zh : m.en || m.zh}${zh ? '(PD / BD 手动勾)' : ' (ticked by PD / BD)'}`);
  return out;
}

/* 知识库里一个业务的「关键节点」(B、D 板块的文档)和「特别要注意」(W 板块的条目):只有标题,内容还是在知识库里 */
export interface KbLite { id: string; title: string; titleEn: string; sec: string }
export interface KbNodes { nodes: KbLite[]; watch: KbLite[] }
export const NODE_SECS = ['B', 'D'];
export const WATCH_SEC_094 = 'W';
export function kbNodesOf(docs: { id: string; title: string; titleEn?: string; biz: string | null; sec: string | null }[], bizKeys: string[]): Record<string, KbNodes> {
  const out: Record<string, KbNodes> = Object.fromEntries(bizKeys.map((b) => [b, { nodes: [], watch: [] }]));
  for (const d of docs) {
    if (!d.biz || !d.sec || !out[d.biz]) continue;
    const row = { id: d.id, title: d.title, titleEn: d.titleEn || '', sec: d.sec };
    if (NODE_SECS.includes(d.sec)) out[d.biz].nodes.push(row);
    else if (d.sec === WATCH_SEC_094) out[d.biz].watch.push(row);
  }
  for (const b of bizKeys) out[b].nodes.sort((x, y) => x.sec.localeCompare(y.sec));   // B 在前,D 在后;板块内的顺序照传进来的
  return out;
}
