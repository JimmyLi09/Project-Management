/* ===== REQ-093 入职定级五步:业务摸底测验、管理案例题;定级结果加「要修的模块 + 学习期」并生成个人计划草稿 =====
   纯计算,前后端共用。
   五步:① 自评问卷(原有)② 业务摸底测验(新)③ 管理案例题(新)④ 面谈追问(原有)⑤ 定级结果(原有 + 模块、技能模块、学习期)。
   - 关 0 原来的步骤配置(自评、面谈、定级)一个字没动:新的两步单独记(摸底成绩、案例题作答和评分、跳过记录),
     只在「填定级结果」时多查一道 —— 第 2、3 步做完或被 PD / BD 跳过才能填。过关规则、关卡状态的算法都不变。
   - 摸底测验:用关 1「SOP 基础测验」的同一份题库,不设通过线、只记得分;不算关 1 的测验(那一次照旧要另考、≥ 80)。
   - 管理案例题:五问各 0 – 2 分,共 10 分;得分 < 2 的那几问按评分细则最后一栏对应到管理模块,作为第 5 步的预选。
     得分只用来排计划:不进能力矩阵、不进 KPI、不影响过关。
   - 评分细则(每一问 0 / 1 / 2 分是什么样、对应哪些模块)只有带教人和 PD / BD 拿得到;学员只看得到自己的分数和评语。
   - 案例和评分细则的出厂内容 = 需求附录 D.2,存成可以改的设置(PD / BD 没改过就不写库)。 */
import { CORE_MODS, modNo } from './mods091';

/* ── 五问 ── */
export const FIVE = ['what', 'impact', 'done', 'advice', 'support'] as const;
export type FiveId = (typeof FIVE)[number];
export const FIVE_LABEL: Record<FiveId, { zh: string; en: string }> = {
  what: { zh: '发生了什么', en: 'What happened' },
  impact: { zh: '影响是什么', en: 'What is the impact' },
  done: { zh: '我已经做了什么', en: 'What I have already done' },
  advice: { zh: '我建议怎么办', en: 'What I recommend' },
  support: { zh: '我需要什么支持', en: 'What support I need' },
};
export const PROBE_KEY = 's0.probe';   // 学员拿摸底测验的题用的 key(GET /api/train/quiz?key=s0.probe);题库本身是关 1 的那一份
export const CASE_MAX = 2;            // 每一问 0 – 2 分
export const CASE_FULL = FIVE.length * CASE_MAX;   // 10
export const CASE_MINUTES = 20;       // 建议用时;超了只标出来,不拦
export const CASE_ANS_MAX = 4000;     // 每一格最多这么多字

/* ── 案例题库 + 评分细则(设置) ── */
export interface CaseDef { id: string; zh: string; en: string; biz: string; off: boolean }
export interface RubricRow { id: FiveId; lv: { zh: string; en: string }[]; mods: string[] }   // lv[0] / lv[1] / lv[2] = 0 / 1 / 2 分是什么样;mods = 弱项对应的管理模块
export interface CaseCfg { minutes: number; list: CaseDef[]; rubric: RubricRow[] }

const none = { zh: '没写', en: 'Not written' };
export const DEFAULT_CASES: CaseCfg = {
  minutes: CASE_MINUTES,
  list: [{
    id: 'C1', biz: 'persp', off: false,
    zh: '你负责的效果图项目，客户周四下午发来新版立面图，原定下周一交付成图。深圳说按新图重做要多 3 天。请用五问写出你会怎样向主管汇报。',
    en: 'You are running a perspectives project. On Thursday afternoon the client sends a new version of the elevation drawings; the final images were due next Monday. Shenzhen says redoing them from the new drawings will take 3 more days. Using the five questions, write how you would report this to your supervisor.',
  }],
  rubric: [
    { id: 'what', mods: ['M1', 'M3'], lv: [none, { zh: '写了但没有日期或版本', en: 'Written, but with no date or version' }, { zh: '事实清楚：谁、何时、哪一版', en: 'The facts are clear: who, when, which version' }] },
    { id: 'impact', mods: ['M2', 'M4'], lv: [none, { zh: '只说「会延误」', en: 'Only says “it will be late”' }, { zh: '写出几天、影响哪个节点和交付日期', en: 'States how many days, and which milestone and delivery date are affected' }] },
    { id: 'done', mods: ['M6'], lv: [none, { zh: '只是转告了深圳', en: 'Only passed the message on to Shenzhen' }, { zh: '问过工期、查过是否属于新版本资料', en: 'Asked for the lead time and checked whether this counts as new-version material' }] },
    { id: 'advice', mods: ['M5', 'M7'], lv: [none, { zh: '只有一个做法', en: 'Only one course of action' }, { zh: '至少两个方案并说明取舍', en: 'At least two options, with the trade-offs explained' }] },
    { id: 'support', mods: ['M0'], lv: [none, { zh: '笼统地请主管决定', en: 'Vaguely asks the supervisor to decide' }, { zh: '说清要谁在何时决定什么，并判断属于 Level 几', en: 'States who must decide what by when, and which Level it falls under' }] },
  ],
};
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
export const defaultCases = (): CaseCfg => clone(DEFAULT_CASES);

const CASE_ID = /^C(\d+)$/;
export const caseNo = (id: string) => { const x = CASE_ID.exec(id); return x ? Number(x[1]) : 0; };
export const nextCaseId = (list: Pick<CaseDef, 'id'>[]) => `C${Math.max(0, ...list.map((x) => caseNo(x.id))) + 1}`;
const str = (x: unknown, n: number) => (typeof x === 'string' ? x.trim().slice(0, n) : '');

/* 存进库之前 / 读出来之后都过一遍:5 问固定(顺序、名字不能改),每一问 3 档文字 + 对应的模块 */
export function normRubric(raw: unknown, modIds?: string[]): RubricRow[] {
  const rows = Array.isArray(raw) ? (raw as Record<string, unknown>[]) : [];
  return FIVE.map((id) => {
    const def = DEFAULT_CASES.rubric.find((x) => x.id === id)!;
    const r = rows.find((x) => x && x.id === id);
    if (!r) return clone(def);
    const lvIn = Array.isArray(r.lv) ? (r.lv as Record<string, unknown>[]) : [];
    const lv = [0, 1, 2].map((i) => ({ zh: str(lvIn[i]?.zh, 300) || def.lv[i].zh, en: str(lvIn[i]?.en, 400) }));
    const mods = [...new Set((Array.isArray(r.mods) ? r.mods : []).map(String))].filter((m) => /^M\d+$/.test(m) && (!modIds || modIds.includes(m))).sort((a, b) => modNo(a) - modNo(b));
    return { id, lv, mods };
  });
}
export function normCases(raw: unknown, modIds?: string[]): CaseCfg {
  const x = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const seen = new Set<string>();
  const list: CaseDef[] = [];
  for (const c of (Array.isArray(x.list) ? x.list : []) as Record<string, unknown>[]) {
    const id = str(c?.id, 8);
    if (!CASE_ID.test(id) || seen.has(id)) continue;
    const zh = str(c.zh, 2000);
    if (!zh) continue;
    seen.add(id);
    list.push({ id, zh, en: str(c.en, 3000), biz: str(c.biz, 20), off: !!c.off });
  }
  const m = Math.round(Number(x.minutes));
  return { minutes: m >= 5 && m <= 120 ? m : CASE_MINUTES, list, rubric: normRubric(x.rubric, modIds) };
}

/* ── 打分 ── */
export function cleanScores(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== FIVE.length) return null;
  const out = raw.map((x) => Number(x));
  return out.every((n) => Number.isInteger(n) && n >= 0 && n <= CASE_MAX) ? out : null;
}
export const caseTotal = (scores: number[]) => scores.reduce((a, n) => a + n, 0);
/* 弱项:得分 < 2 的那几问 → 对应的管理模块(去重、按编号排) */
export function weakMods(rubric: RubricRow[], scores: number[] | null | undefined): string[] {
  if (!scores) return [];
  const out = new Set<string>();
  FIVE.forEach((id, i) => { if ((scores[i] ?? 0) < CASE_MAX) for (const m of rubric.find((r) => r.id === id)?.mods || []) out.add(m); });
  return [...out].sort((a, b) => modNo(a) - modNo(b));
}
export const usedMinutes = (startedAt: number, endAt: number) => Math.max(0, Math.ceil((endAt - startedAt) / 60000));

/* ── 一个人的五步(页面用) ── */
export interface SkipInfo { by: string; at: number; reason: string }
export type ProbeState = 'noquiz' | 'todo' | 'done' | 'skipped';
export interface ProbeView {
  state: ProbeState; n: number;                 // n:题库现在有几题
  score: number | null; right: number | null; total: number | null; at: number | null;
  skip: SkipInfo | null;
  detail?: { q: string; ok: boolean }[];        // 每题对错:只给带教人、PD / BD
}
export type CaseState = 'nocase' | 'todo' | 'doing' | 'submitted' | 'scored' | 'skipped';
export interface CaseView {
  state: CaseState; minutes: number;
  id: number | null; caseId: string; zh: string; en: string;
  startedAt: number | null; submittedAt: number | null; used: number | null; over: boolean;   // used:用了几分钟(交了以后才有);over:超过建议用时
  answers: string[]; scores: number[] | null; total: number | null; comment: string; scoredBy: string; scoredAt: number | null;
  skip: SkipInfo | null;
  weak?: string[];                              // 弱项对应的模块:只给带教人、PD / BD
}
export type Step5 = 'todo' | 'doing' | 'wait' | 'done' | 'skipped' | 'na';   // wait = 学员做完了,等带教人(签核 / 打分);na = 这一次没有这一步
export const PLACE_STEPS = ['self', 'probe', 'case', 'talk', 'place'] as const;
export type PlaceStep = (typeof PLACE_STEPS)[number];
export const STEP_LABEL: Record<PlaceStep, { zh: string; en: string }> = {
  self: { zh: '自评问卷', en: 'Self-assessment' },
  probe: { zh: '业务摸底测验', en: 'Baseline quiz' },
  case: { zh: '管理案例题', en: 'Management case' },
  talk: { zh: '面谈追问', en: 'Interview' },
  place: { zh: '定级结果', en: 'Placement result' },
};
export interface PlaceResult { bizs: string[]; levels: Record<string, number>; comment: string; mods: string[] | null; skills: string[] | null; weeks: number | null; plan: number | null; at: number; by: string }
export interface PlaceView {
  user: string; mentor: string;
  /* entry = 入职定级(五步);review = 在职的人做一次测评(只有案例题 + 选模块);
     eng = REQ-108:工程师的关 E0 里多出来的那两步(PD 勾了「SOP 基础摸底测验」「管理案例题」才有;不进 PM 的「入职定级」名单) */
  kind: 'entry' | 'review' | 'eng';
  review: number | null; status: 'open' | 'done' | 'cancelled';
  openedBy: string; openedAt: number | null;    // entry:入职那天;review:谁在哪天发起的
  self: Record<string, string> | null;
  steps: Record<PlaceStep, Step5>;
  probe: ProbeView | null; case: CaseView;
  ready: boolean; missing: PlaceStep[];         // 第 1 – 4 步都完成(或被跳过)才能填第 5 步;missing = 还差哪几步
  result: PlaceResult | null;
  due: number | null; overdueDays: number;      // entry:关 0 的建议完成时间、超了几天
  levels: Record<string, number>;
  picks?: ModPick[];                            // 第 5 步「要修的管理模块」能选哪些、哪些固定、哪些是弱项:只给带教人、PD / BD
  hasPlan?: boolean;                            // 他现在有没有没结束的个人计划(有 = 保存后不另建草稿):只给带教人、PD / BD
}
/* 我自己还有哪几步没做(「我的待办」的提醒用):摸底测验(题库有题才算)、管理案例题(有可以抽的案例才算) */
export function pendingMine(list: PlaceView[]): { kind: 'entry' | 'review' | 'eng'; steps: ('probe' | 'case')[] }[] {
  return list.filter((x) => x.status === 'open').map((x) => ({
    kind: x.kind,
    steps: [...(x.probe?.state === 'todo' ? ['probe' as const] : []), ...(x.case.state === 'todo' || x.case.state === 'doing' ? ['case' as const] : [])],
  })).filter((x) => x.steps.length > 0);
}
const OK5 = new Set<Step5>(['done', 'skipped', 'na']);
export function stepsReady(steps: Record<PlaceStep, Step5>): { ready: boolean; missing: PlaceStep[] } {
  const missing = (['self', 'probe', 'case', 'talk'] as PlaceStep[]).filter((k) => !OK5.has(steps[k]));
  return { ready: missing.length === 0, missing };
}
export const probeStep = (p: ProbeView | null): Step5 => (!p ? 'na' : p.state === 'done' ? 'done' : p.state === 'skipped' ? 'skipped' : 'todo');
export const caseStep = (c: CaseView): Step5 => (c.state === 'scored' ? 'done' : c.state === 'skipped' ? 'skipped' : c.state === 'submitted' ? 'wait' : c.state === 'doing' ? 'doing' : 'todo');

/* 第 5 步里「要修的管理模块」的预选:入职定级 —— M0、M3、M5、M7 固定勾上(出关前提,不能去掉)+ 案例题弱项对应的;
   在职测评 —— 只有弱项对应的。已经过关、已经停用的不列。 */
export interface ModPick { id: string; zh: string; en: string; fixed: boolean; weak: boolean; on: boolean; passed: boolean }
export function modPicks(mods: { id: string; zh: string; en: string; off: boolean; on: boolean; state: string }[], weak: string[], kind: 'entry' | 'review'): ModPick[] {
  return mods.filter((m) => !m.off || m.on).map((m) => ({
    id: m.id, zh: m.zh, en: m.en,
    fixed: kind === 'entry' && (CORE_MODS as readonly string[]).includes(m.id),
    weak: weak.includes(m.id), on: m.on, passed: m.state === 'passed',
  }));
}
export const prePicked = (picks: ModPick[]) => picks.filter((p) => !p.passed && (p.fixed || p.weak)).map((p) => p.id);
/* 存下来的模块:固定的一定在(入职定级),其余只留真有的、没停用的、还没过关的 */
export function cleanModChoice(raw: unknown, picks: ModPick[]): string[] {
  const want = new Set((Array.isArray(raw) ? raw : []).map(String));
  return picks.filter((p) => !p.passed && (p.fixed || want.has(p.id))).map((p) => p.id);
}
