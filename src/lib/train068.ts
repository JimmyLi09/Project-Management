/* ===== REQ-068 · 新人培训:全业务轮岗、必修模块、出关考核 =====
   纯计算,前后端、单元测试都用(服务端算好挂在 PersonView.exit 上发给页面,页面不自己判)。
   · 关 2 全业务轮岗:7 个业务都要到「了解」(lib/train.ts rotStage + personView);
   · 3 个必修模块:带教人按评分表打分(平均 ≥ 3.5 且没有一项低于 3,用 REQ-062 的及格线);
   · 出关考核:前置条件 4 条齐了才解锁 ——
       ① 7 个业务都到「了解」② 主业务(入职定级选的 2 – 3 个)都到「可协助」③ 至少 1 个业务到「可独立」④ 3 个必修模块通过;
     三项:综合笔试(通用 G 抽 6 题 + 7 个业务各抽 2 题,80 分及格,限时 30 分钟,系统判分)、
           综合案例演练(评审各自打分后逐项取平均;平均 ≥ 3.5 且没有一项低于 3)、实战复盘(4 项平均 ≥ 3.5);
     三项都通过 → 试用期状态「已转正」,PM 级别还空着的定为 Project Coordinator;没通过可以再约,每次留记录;
   · 第 N 周(默认 12)还没出关 → 提醒 PD / BD,由他们延长或结束试用。
   入职定级已达到的关照旧免修(REQ-062 的规则),出关考核不免。 */
import { ASSIST, DAY, INDEPENDENT, TRAIN_BIZ_KEYS, bizLabel, lvName, type Assess, type PersonView, type TrainConfig, type TrainData } from './train';
import { G_BANK_KEY, type Bi, type TModule } from './train068cfg';
import { EMPTY_MODS, coreCheck, modViews, type CoreCheck, type ModView, type ModWaive, type PersonMods } from './mods091';

export const MOD_KEY = (id: string) => `mod.${id}`;
export const EXAM_KEY = 'exit.exam';
export const CASE_KEY = 'exit.case';
export const RETRO_KEY = 'exit.retro';
export const bankKeyOf = (biz: string) => (biz === 'G' ? G_BANK_KEY : `${biz}.s2.quiz`);
export const BANK_SETS = ['G', ...TRAIN_BIZ_KEYS] as string[];

/* ── 试用期 ── */
export type ProbStatus = 'extended' | 'confirmed' | 'ended';
export interface Probation { status: ProbStatus; at: number; by: string; until: number | null; note: string }
export interface ExamAttempt { id: number; startedAt: number; dueAt: number; doneAt: number | null; right: number | null; total: number; score: number | null; passed: boolean | null; late: boolean }
export interface PanelScore { assess: number; reviewer: string; scores: { s: number; c: string }[]; comment: string; at: number }
export interface ExitData { probation: Probation | null; exams: ExamAttempt[]; panel: PanelScore[]; bank: Record<string, number>; mods?: PersonMods; plan?: { start: number; weeks: number } | null }   // mods:REQ-091 这个人的管理模块(开了哪些、过关检查、出关前提算不算满足)
export const EMPTY_EXIT: ExitData = { probation: null, exams: [], panel: [], bank: {} };

export type ExitStatus = 'none' | 'novice' | 'confirmed' | 'ended';
export type ItemState = 'locked' | 'todo' | 'booked' | 'running' | 'passed' | 'failed';
export interface ExitCheck { id: 'all7' | 'mainAssist' | 'oneIndep' | 'modules'; met: boolean; got: number; need: number; zh: string; en: string; waived?: boolean }   // waived:REQ-091「算满足」
export interface RotRow { biz: string; level: number; status: 'passed' | 'exempt' | 'open' | 'locked'; quiz: 'passed' | 'failed' | 'todo' | 'noquiz'; score: number | null; site: 'none' | 'todo' | 'done'; siteKey: string; stageKey: string }
export interface ModuleView { id: string; zh: string; en: string; state: 'todo' | 'passed' | 'failed'; history: Assess[] }
export interface ExitView {
  status: ExitStatus;
  week: number; weeks: number; due: number | null; overdueDays: number; extendedTo: number | null; probation: Probation | null;
  byPlan?: boolean;                  // REQ-092:周数和「第几周」来自这个人定稿的个人计划(没有 = 统一的默认学习期)
  rotation: RotRow[]; aware: number;
  modules: ModuleView[];             // 实操任务(原 3 个必修模块)
  mods: ModView[];                   // REQ-091:管理模块在这个人那里的状态(模块库里每一个)
  waive: ModWaive | null;            // REQ-091:出关前提「M0、M3、M5、M7 通过」算不算满足(最近一次的决定)
  checks: ExitCheck[]; unlocked: boolean;
  exam: { state: ItemState; history: Assess[]; attempts: ExamAttempt[]; running: ExamAttempt | null; short: string[] };
  caseItem: { state: ItemState; history: Assess[]; booked: Assess | null; scored: string[] };
  retro: { state: ItemState; history: Assess[]; booked: Assess | null };
  allPassed: boolean;
}

/* 评审逐项取平均(两位评审各自打分)→ 平均 ≥ avg 且没有一项低于 min */
export function panelResult(byReviewer: number[][], pass: { avg: number; min: number }) {
  const n = byReviewer[0]?.length || 0;
  const valid = byReviewer.length > 0 && n > 0 && byReviewer.every((r) => r.length === n && r.every((s) => Number.isInteger(s) && s >= 1 && s <= 5));
  if (!valid) return { valid: false, items: [] as number[], avg: 0, passed: false };
  const items = Array.from({ length: n }, (_, i) => Math.round((byReviewer.reduce((a, r) => a + r[i], 0) / byReviewer.length) * 100) / 100);
  const avg = Math.round((items.reduce((a, b) => a + b, 0) / n) * 100) / 100;
  return { valid: true, items, avg, passed: avg >= pass.avg - 1e-9 && Math.min(...items) >= pass.min - 1e-9 };
}
/* 实战复盘:只看平均 */
export function retroResult(scores: number[], avgMin: number) {
  const valid = scores.length > 0 && scores.every((s) => Number.isInteger(s) && s >= 1 && s <= 5);
  const avg = valid ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100) / 100 : 0;
  return { valid, avg, passed: valid && avg >= avgMin - 1e-9 };
}

/* 综合笔试抽题:通用 G 抽 nG 题 + 7 个业务各抽 nBiz 题。题不够的题库列在 short 里(不能开考) */
export function examShort(bank: Record<string, number>, exam: { nG: number; nBiz: number }): string[] {
  return BANK_SETS.filter((s) => (bank[bankKeyOf(s)] || 0) < (s === 'G' ? exam.nG : exam.nBiz));
}
export function drawExam(bank: Record<string, { id: string }[]>, exam: { nG: number; nBiz: number }, rnd: () => number = Math.random): { set: string; id: string }[] {
  const out: { set: string; id: string }[] = [];
  for (const s of BANK_SETS) {
    const need = s === 'G' ? exam.nG : exam.nBiz;
    const pool = [...(bank[s] || [])];
    if (pool.length < need) throw new Error(`题库不够 / Not enough questions: ${s}`);
    for (let i = 0; i < need; i++) out.push({ set: s, id: pool.splice(Math.floor(rnd() * pool.length), 1)[0].id });
  }
  return out;
}
export const examTotal = (exam: { nG: number; nBiz: number }) => exam.nG + exam.nBiz * TRAIN_BIZ_KEYS.length;

/* 谁给综合案例演练打分。名单填了 = 名单里每个人都要打;空着 = 任意 n 位 PD / BD */
export interface Reviewer { name: string; admin: boolean; active: boolean }
export function caseReviewers(cfg: Pick<TrainConfig, 'assessors' | 'exit'>, users: Reviewer[], learner: string): { mode: 'all' | 'any'; names: string[]; need: number } {
  const listed = cfg.assessors.case.filter((n) => n !== learner && users.some((u) => u.name === n && u.active));
  if (listed.length) return { mode: 'all', names: listed, need: listed.length };
  const admins = users.filter((u) => u.admin && u.active && u.name !== learner).map((u) => u.name);
  return { mode: 'any', names: admins, need: Math.max(1, Math.min(cfg.exit.case.reviewers, admins.length)) };
}
export function retroReviewers(cfg: Pick<TrainConfig, 'assessors'>, users: Reviewer[], learner: string, mentor: string): string[] {
  const listed = cfg.assessors.retro.filter((n) => n !== learner && users.some((u) => u.name === n && u.active));
  if (listed.length) return listed;
  return [...new Set([...(mentor && mentor !== learner ? [mentor] : []), ...users.filter((u) => u.admin && u.active && u.name !== learner).map((u) => u.name)])];
}

const itemOf = (history: Assess[], unlocked: boolean): ItemState =>
  history.some((a) => a.status === 'passed') ? 'passed' : !unlocked ? 'locked' : history[history.length - 1]?.status === 'booked' ? 'booked' : history[history.length - 1]?.status === 'failed' ? 'failed' : 'todo';

/* REQ-108:工程师线上的人、PD 勾了「PM 的出关考核」—— 三项开出来给他做(不看 PM 的 4 条前置条件,那是 PM 的)。
   只在新人期开;allPassed 由调用的地方保持 false:三项都过了也不会自动转正(不替代工程师自己的转正条件) */
export function openExitItems(x: ExitView): Pick<ExitView, 'unlocked' | 'exam' | 'caseItem' | 'retro'> {
  const unlocked = x.status === 'novice';
  const examState: ItemState = x.exam.history.some((a) => a.status === 'passed') ? 'passed' : !unlocked ? 'locked' : x.exam.running ? 'running' : x.exam.history.length ? 'failed' : 'todo';
  return {
    unlocked,
    exam: { ...x.exam, state: examState },
    caseItem: { ...x.caseItem, state: itemOf(x.caseItem.history, unlocked) },
    retro: { ...x.retro, state: itemOf(x.retro.history, unlocked) },
  };
}

/* 前置条件 4 条。第 4 条 REQ-091 起 =「M0、M3、M5、M7 通过」(原来是「3 个必修模块通过」);id 还叫 modules。
   升级前已经通过原 3 个必修模块的人默认算满足(core.waived),PD / BD 可以改 */
export function exitChecks(v: Pick<PersonView, 'levels' | 'selected'>, core: CoreCheck): ExitCheck[] {
  const aware = TRAIN_BIZ_KEYS.filter((b) => (v.levels[b] || 0) >= 1).length;
  const main = v.selected.filter((b) => (TRAIN_BIZ_KEYS as string[]).includes(b));
  const assist = main.filter((b) => (v.levels[b] || 0) >= ASSIST).length;
  const indep = TRAIN_BIZ_KEYS.filter((b) => (v.levels[b] || 0) >= INDEPENDENT).length;
  const names = (lang: 'zh' | 'en') => main.map((b) => bizLabel(b, lang)).join(lang === 'zh' ? '、' : ', ');
  const ids = (lang: 'zh' | 'en') => core.ids.join(lang === 'zh' ? '、' : ', ');
  return [
    { id: 'all7', met: aware === TRAIN_BIZ_KEYS.length, got: aware, need: TRAIN_BIZ_KEYS.length,
      zh: `${TRAIN_BIZ_KEYS.length} 个业务都到「${lvName(1, 'zh')}」`, en: `All ${TRAIN_BIZ_KEYS.length} services at “${lvName(1, 'en')}”` },
    { id: 'mainAssist', met: main.length > 0 && assist === main.length, got: assist, need: main.length,
      zh: main.length ? `${main.length} 个主业务（${names('zh')}）都到「${lvName(ASSIST, 'zh')}」` : `主业务都到「${lvName(ASSIST, 'zh')}」（还没定级）`,
      en: main.length ? `All ${main.length} main services (${names('en')}) at “${lvName(ASSIST, 'en')}”` : `Main services at “${lvName(ASSIST, 'en')}” (no placement yet)` },
    { id: 'oneIndep', met: indep >= 1, got: Math.min(indep, 1), need: 1, zh: `至少 1 个到「${lvName(INDEPENDENT, 'zh')}」`, en: `At least 1 at “${lvName(INDEPENDENT, 'en')}”` },
    { id: 'modules', met: core.met, got: core.waived ? core.need : core.got, need: core.need, waived: core.waived,
      zh: `管理模块 ${ids('zh')} 通过${core.waived ? (core.auto ? '（升级前已通过 3 个必修模块，算满足）' : '（PD / BD 定为算满足）') : ''}`,
      en: `Management modules ${ids('en')} passed${core.waived ? (core.auto ? ' (the 3 former compulsory modules were passed before the upgrade — counted as met)' : ' (counted as met by PD / BD)') : ''}` },
  ];
}

export function exitView(cfg: TrainConfig, d: Pick<TrainData, 'noviceStart' | 'assess'>, v: PersonView, x: ExitData, now: number): ExitView {
  const prob = x.probation;
  const status: ExitStatus = d.noviceStart == null ? 'none' : prob?.status === 'confirmed' ? 'confirmed' : prob?.status === 'ended' ? 'ended' : 'novice';
  /* REQ-092:有定稿的个人计划的新人 —— 学习期 = 计划的周数,从计划第 1 周的周一算;没有计划的照旧(入职那天起、统一的周数)。
     已转正 / 试用结束的人不看计划(他后来的计划和新人期无关)。「延长」照旧:延到哪天就按哪天提醒。 */
  const plan = status === 'novice' && x.plan ? x.plan : null;
  const weeks = plan ? plan.weeks : cfg.exit.weeks;
  const from = plan ? plan.start : d.noviceStart;
  const week = from == null ? 0 : Math.max(1, Math.floor((now - from) / (7 * DAY)) + 1);
  const extendedTo = prob?.status === 'extended' && prob.until ? prob.until : null;
  const due = from == null ? null : extendedTo ?? from + weeks * 7 * DAY;
  const overdueDays = status === 'novice' && due != null && now > due ? Math.floor((now - due) / DAY) + 1 : 0;

  const hist = (key: string) => d.assess.filter((a) => a.key === key).sort((a, b) => a.at - b.at || a.id - b.id);
  /* REQ-086:新加的业务不算轮岗(开了路径的人,它的关 2 也不进这张表) */
  const rotation: RotRow[] = v.stages.filter((s) => s.sid === 's2' && s.track !== 'main' && (TRAIN_BIZ_KEYS as string[]).includes(s.track)).map((s) => {
    const quiz = s.gate.find((g) => g.def.kind === 'quiz');
    const site = s.steps.find((g) => g.def.id === 'site' && g.def.kind === 'task');
    const scores = (quiz?.history || []).map((a) => a.score).filter((n): n is number => n != null);
    return {
      biz: s.track, level: v.levels[s.track] || 0, status: s.status, stageKey: s.key,
      quiz: !quiz ? 'noquiz' : quiz.state === 'passed' ? 'passed' : quiz.state === 'noquiz' ? 'noquiz' : quiz.state === 'failed' ? 'failed' : 'todo',
      score: scores.length ? Math.max(...scores) : null,
      site: !site ? 'none' : site.state === 'done' ? 'done' : 'todo', siteKey: site?.key || '',
    };
  });
  const aware = TRAIN_BIZ_KEYS.filter((b) => (v.levels[b] || 0) >= 1).length;

  const modules: ModuleView[] = cfg.modules.map((m) => {
    const history = hist(MOD_KEY(m.id));
    return { id: m.id, zh: m.zh, en: m.en, history, state: history.some((a) => a.status === 'passed') ? 'passed' : history.length && history[history.length - 1].status === 'failed' ? 'failed' : 'todo' };
  });
  /* REQ-091:管理模块。实操任务的状态就是上面那 3 个;「试过没有」= 有打分记录 */
  const pm = x.mods || EMPTY_MODS;
  const mods = modViews(cfg.mods, pm, Object.fromEntries(modules.map((m) => [m.id, m.state])), Object.fromEntries(modules.map((m) => [m.id, m.history.length > 0])), status === 'novice');
  const checks = exitChecks(v, coreCheck(mods, pm.waive));
  const ready = checks.every((c) => c.met);
  const unlocked = ready && status === 'novice';

  const examHist = hist(EXAM_KEY);
  const running = x.exams.find((e) => e.doneAt == null && now <= e.dueAt) || null;
  const short = examShort(x.bank, cfg.exit.exam);
  const examState: ItemState = examHist.some((a) => a.status === 'passed') ? 'passed' : !unlocked ? 'locked' : running ? 'running' : examHist.length ? 'failed' : 'todo';
  const caseHist = hist(CASE_KEY), retroHist = hist(RETRO_KEY);
  const caseBooked = caseHist[caseHist.length - 1]?.status === 'booked' ? caseHist[caseHist.length - 1] : null;
  const retroBooked = retroHist[retroHist.length - 1]?.status === 'booked' ? retroHist[retroHist.length - 1] : null;
  const caseState = itemOf(caseHist, unlocked), retroState = itemOf(retroHist, unlocked);
  return {
    status, week, weeks, due, overdueDays, extendedTo, probation: prob, ...(plan ? { byPlan: true } : {}),
    rotation, aware, modules, mods, waive: pm.waive, checks, unlocked,
    exam: { state: examState, history: examHist, attempts: x.exams, running, short },
    caseItem: { state: caseState, history: caseHist, booked: caseBooked, scored: caseBooked ? x.panel.filter((p) => p.assess === caseBooked.id).map((p) => p.reviewer) : [] },
    retro: { state: retroState, history: retroHist, booked: retroBooked },
    allPassed: examState === 'passed' && caseState === 'passed' && retroState === 'passed',
  };
}

/* 学员拿到的配置:答案与评分要点(key)、必修模块的演练题(brief,限时做的)不下发;
   综合案例演练的题目:出关考核解锁以后才下发(caseBrief = true) */
export function redactKeys<T extends Pick<TrainConfig, 'modules' | 'exit'>>(cfg: T, caseBrief = true): T {
  return {
    ...cfg,
    modules: cfg.modules.map((m): TModule => ({ ...m, briefZh: '', briefEn: '', keyZh: '', keyEn: '' })),
    exit: { ...cfg.exit, case: { ...cfg.exit.case, keyZh: '', keyEn: '', ...(caseBrief ? {} : { briefZh: '', briefEn: '' }) } },
  };
}

/* 题干 / 选项里的「中文 | English」拆成两行显示(导入的题库是这个写法;PD / BD 自己出的题没有「 | 」就原样) */
export const biSplit = (text: string): Bi => { const i = text.indexOf(' | '); return i < 0 ? { zh: text, en: '' } : { zh: text.slice(0, i), en: text.slice(i + 3) }; };
export const biJoin = (zh: string, en: string) => (!en || en === zh ? zh : `${zh} | ${en}`);

/* 第 N 周还没出关:提醒 PD / BD */
export interface ProbAlert { user: string; mentor: string; start: number; due: number; days: number; week: number; weeks: number; byPlan: boolean; extendedTo: number | null; checks: ExitCheck[]; line?: 'eng' }   // weeks / byPlan:REQ-092 这个人自己的学习期
export function probAlerts(views: PersonView[]): ProbAlert[] {
  return views.filter((v) => v.exit && v.exit.status === 'novice' && v.exit.overdueDays > 0 && v.noviceStart != null && v.exit.due != null)
    .map((v) => ({ user: v.user, mentor: v.mentor, start: v.noviceStart as number, due: v.exit!.due as number, days: v.exit!.overdueDays, week: v.exit!.week, weeks: v.exit!.weeks, byPlan: !!v.exit!.byPlan, extendedTo: v.exit!.extendedTo, checks: v.exit!.checks, ...(v.line === 'eng' ? { line: 'eng' as const } : {}) }))   // REQ-107:工程师(页面上写「还没转正」)
    .sort((a, b) => b.days - a.days);
}
