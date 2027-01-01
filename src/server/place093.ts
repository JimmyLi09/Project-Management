/* ===== REQ-093 · 入职定级五步:存取、操作(权限在这里判)、回退 =====
   只加 4 张表 + 定级结果表 4 个字段 + 1 个设置项,别的一行不改:
   - tr_probe       业务摸底测验:一个人一次(当时的题、他的答案、得分)。和关 1 的测验(tr_assess 的 s1.quiz)分开记
   - tr_case_ans    管理案例题的作答和评分:抽到的案例(当时的文字)、开始 / 提交时间、五格答案、五问得分、评语、谁打的分
                    kind = entry(入职定级的那一次)/ review(在职的人做一次测评,review = tr_review.id)
   - tr_place_skip  PD / BD 跳过第 2 / 3 步的记录(谁、哪天、原因)
   - tr_review      在职的人「做一次测评」:谁发起、结果(要修的模块、技能模块、学习期、生成的计划草稿)
   - tr_placement   加 mods / skills / weeks / plan 四个字段(原来的 self / bizs / levels / comment 不动)
   - tr_config.cases 案例题库 + 评分细则(PD / BD 改过才有这一行;没有 = 出厂内容,见 lib/place093.ts)

   谁能做什么:
   - 摸底测验、案例题作答:本人(只考 / 只做一次;提交后不能改)
   - 案例题打分:这个人的带教人、PD / BD(定级结果保存之前可以重新打)
   - 跳过第 2 / 3 步:只有 PD / BD,必须写原因
   - 填定级结果:带教人、PD / BD(原来就是);第 1 – 4 步都完成或被跳过才能填
   - 给在职的人发起 / 取消测评:只有 PD / BD;填测评结果:带教人、PD / BD
   - 案例题库、评分细则:只有 PD / BD 能改;带教人看得到(打分要对照);学员拿不到评分细则,只拿得到自己的分数和评语

   操作(POST /api/train):probe / placeSkip / caseStart / caseSubmit / caseScore / reviewOpen / reviewCancel / reviewDone / caseSave / caseOff / caseRubric。 */
import type Database from 'better-sqlite3';
import { bad, deny, locked } from './trainErr';
import { getQuiz } from './trainStore';
import { openPlan } from './plan092';
import { grade, type QuizQuestion } from '@/lib/training';
import { bizLabel, isTrainBiz, type PersonView, type TrainConfig } from '@/lib/train';
import { PLAN_WEEKS, clampWeeks } from '@/lib/plan092';
import {
  CASE_ANS_MAX, FIVE, caseStep, caseTotal, cleanModChoice, cleanScores, defaultCases, modPicks, nextCaseId, normCases, normRubric, probeStep, stepsReady, usedMinutes, weakMods,
  type CaseCfg, type CaseDef, type CaseView, type PlaceResult, type PlaceStep, type PlaceView, type ProbeView, type SkipInfo, type Step5,
} from '@/lib/place093';

type Db = Database.Database;
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const j = <T,>(x: unknown, fb: T): T => { try { const v = JSON.parse(String(x ?? '')); return (v ?? fb) as T; } catch { return fb; } };

export const CASES_CFG_KEY = 'cases';
export const OPS_093 = new Set(['probe', 'placeSkip', 'caseStart', 'caseSubmit', 'caseScore', 'reviewOpen', 'reviewCancel', 'reviewDone', 'caseSave', 'caseOff', 'caseRubric']);
export const TABLES_093 = ['tr_probe', 'tr_case_ans', 'tr_place_skip', 'tr_review'];
export const COLS_093 = ['mods', 'skills', 'weeks', 'plan'];   // 加在 tr_placement 上的字段

const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const hasTables = (d: Db) => hasTable(d, 'tr_case_ans');
const colsOf = (d: Db, t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);

export function ensure093(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_probe (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL UNIQUE, bank TEXT NOT NULL DEFAULT '', qs TEXT NOT NULL DEFAULT '[]', answers TEXT NOT NULL DEFAULT '{}',
      score INTEGER NOT NULL, right INTEGER NOT NULL, total INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS tr_case_ans (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'entry', review INTEGER, case_id TEXT NOT NULL, zh TEXT NOT NULL DEFAULT '', en TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL, submitted_at INTEGER, answers TEXT NOT NULL DEFAULT '[]', scores TEXT, total INTEGER, comment TEXT NOT NULL DEFAULT '', scored_by TEXT NOT NULL DEFAULT '', scored_at INTEGER);
    CREATE INDEX IF NOT EXISTS tr_case_ans_user ON tr_case_ans(user);
    CREATE TABLE IF NOT EXISTS tr_place_skip (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, step TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS tr_place_skip_user ON tr_place_skip(user);
    CREATE TABLE IF NOT EXISTS tr_review (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', opened_by TEXT NOT NULL DEFAULT '', opened_at INTEGER NOT NULL,
      mods TEXT, skills TEXT, weeks INTEGER, plan INTEGER, comment TEXT NOT NULL DEFAULT '', done_by TEXT NOT NULL DEFAULT '', done_at INTEGER);
    CREATE INDEX IF NOT EXISTS tr_review_user ON tr_review(user);
  `);
  /* 定级结果表加 4 个字段(只加;原来的行这 4 个字段是空的 = 升级前定的级) */
  if (hasTable(d, 'tr_placement')) {
    const have = colsOf(d, 'tr_placement');
    const add: Record<string, string> = { mods: 'TEXT', skills: 'TEXT', weeks: 'INTEGER', plan: 'INTEGER' };
    for (const c of COLS_093) if (!have.includes(c)) d.exec(`ALTER TABLE tr_placement ADD COLUMN ${c} ${add[c]}`);
  }
}

/* ── 案例题库 + 评分细则 ── */
export function readCases(d: Db, modIds?: string[]): CaseCfg {
  const r = d.prepare('SELECT value FROM tr_config WHERE key = ?').get(CASES_CFG_KEY) as { value: string } | undefined;
  if (!r) return defaultCases();
  return normCases(j<unknown>(r.value, {}), modIds);
}
function writeCases(d: Db, cfg: CaseCfg, by: string, now: number) {
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(CASES_CFG_KEY, JSON.stringify(normCases(cfg)), now, by);
}
/* 摸底测验用哪一份题库 = 关 1 过关评估里的那份测验(出厂是 s1.quiz) */
export function probeBank(cfg: TrainConfig): string {
  const st = cfg.main.find((x) => x.id === 's1')?.gate.find((x) => x.kind === 'quiz');
  return `s1.${st?.id || 'quiz'}`;
}

/* ── 一个人的记录 ── */
interface AnsRow { id: number; user: string; kind: string; review: number | null; case_id: string; zh: string; en: string; started_at: number; submitted_at: number | null; answers: string; scores: string | null; total: number | null; comment: string; scored_by: string; scored_at: number | null }
interface ReviewRow { id: number; user: string; status: string; opened_by: string; opened_at: number; mods: string | null; skills: string | null; weeks: number | null; plan: number | null; comment: string; done_by: string; done_at: number | null }
interface ProbeRow { id: number; user: string; bank: string; qs: string; answers: string; score: number; right: number; total: number; at: number }
const skipsOf = (d: Db, user: string): Partial<Record<'probe' | 'case', SkipInfo>> => {
  const out: Partial<Record<'probe' | 'case', SkipInfo>> = {};
  for (const r of d.prepare('SELECT step, reason, by, at FROM tr_place_skip WHERE user = ? ORDER BY id').all(user) as { step: 'probe' | 'case'; reason: string; by: string; at: number }[]) out[r.step] = { by: r.by, at: r.at, reason: r.reason };
  return out;
};
const entryAns = (d: Db, user: string) => d.prepare("SELECT * FROM tr_case_ans WHERE user = ? AND kind = 'entry' ORDER BY id DESC LIMIT 1").get(user) as AnsRow | undefined;
const reviewAns = (d: Db, review: number) => d.prepare("SELECT * FROM tr_case_ans WHERE kind = 'review' AND review = ? ORDER BY id DESC LIMIT 1").get(review) as AnsRow | undefined;
const doneCases = (d: Db, user: string) => new Set((d.prepare('SELECT DISTINCT case_id FROM tr_case_ans WHERE user = ?').all(user) as { case_id: string }[]).map((r) => r.case_id));
/* 从没做过的、在用的案例里随机给一题 */
export const availCases = (cases: CaseCfg, done: Set<string>) => cases.list.filter((c) => !c.off && !done.has(c.id));
const fiveAns = (x: unknown) => { const a = Array.isArray(x) ? x : []; return FIVE.map((_, i) => (typeof a[i] === 'string' ? (a[i] as string) : '')); };

function caseView(cases: CaseCfg, row: AnsRow | undefined, skip: SkipInfo | undefined, avail: number, full: boolean): CaseView {
  const base: CaseView = { state: avail > 0 ? 'todo' : 'nocase', minutes: cases.minutes, id: null, caseId: '', zh: '', en: '', startedAt: null, submittedAt: null, used: null, over: false, answers: [], scores: null, total: null, comment: '', scoredBy: '', scoredAt: null, skip: skip || null };
  const done = !!row && row.submitted_at != null;
  if (!done && skip) return { ...base, state: 'skipped' };
  if (!row) return base;
  const scores = row.scores ? j<number[] | null>(row.scores, null) : null;
  const used = row.submitted_at != null ? usedMinutes(row.started_at, row.submitted_at) : null;
  return {
    ...base, skip: null,
    state: scores ? 'scored' : row.submitted_at != null ? 'submitted' : 'doing',
    id: row.id, caseId: row.case_id, zh: row.zh, en: row.en, startedAt: row.started_at, submittedAt: row.submitted_at, used, over: used != null && used > cases.minutes,
    answers: fiveAns(j<unknown>(row.answers, [])), scores, total: row.total, comment: row.comment, scoredBy: row.scored_by, scoredAt: row.scored_at,
    ...(full && scores ? { weak: weakMods(cases.rubric, scores) } : {}),
  };
}
function probeView(d: Db, user: string, skip: SkipInfo | undefined, bankN: number, full: boolean): ProbeView {
  const r = d.prepare('SELECT * FROM tr_probe WHERE user = ?').get(user) as ProbeRow | undefined;
  if (!r) return { state: skip ? 'skipped' : bankN > 0 ? 'todo' : 'noquiz', n: bankN, score: null, right: null, total: null, at: null, skip: skip || null };
  const out: ProbeView = { state: 'done', n: bankN, score: r.score, right: r.right, total: r.total, at: r.at, skip: null };
  if (full) {
    const qs = j<QuizQuestion[]>(r.qs, []), ans = j<Record<string, string[]>>(r.answers, {});
    out.detail = qs.map((q) => ({ q: q.q, ok: grade([q], ans).right === 1 }));
  }
  return out;
}
const arr = (x: string | null) => (x == null ? null : j<string[]>(x, []));

/* 这个人的「定级」:入职定级(有关 0 的人)+ 在职测评(每次一条,取消的不算)。full = 给带教人 / PD / BD 的(多每题对错、弱项对应的模块) */
export function placeViews(d: Db, cfg: TrainConfig, cases: CaseCfg, v: PersonView, full: boolean): PlaceView[] {
  if (!hasTables(d)) return [];
  const out: PlaceView[] = [];
  const done = doneCases(d, v.user);
  const avail = availCases(cases, done).length;
  const st0 = v.stages.find((x) => x.key === 's0');
  if (st0) {
    const pl = d.prepare('SELECT * FROM tr_placement WHERE user = ?').get(v.user) as { bizs: string; levels: string; comment: string; mods: string | null; skills: string | null; weeks: number | null; plan: number | null; at: number; by: string } | undefined;
    const placed = !!pl || st0.status === 'passed';
    const skips = skipsOf(d, v.user);
    const selfStep = st0.steps.find((x) => x.def.kind === 'self'), talkStep = st0.steps.find((x) => x.def.kind === 'task');
    const row = entryAns(d, v.user);
    const hasProbe = !!d.prepare('SELECT 1 FROM tr_probe WHERE user = ?').get(v.user);
    /* 升级前就定过级的人:第 2、3 步当时没有,显示成「没有这一步」 */
    const probe = placed && !hasProbe && !skips.probe ? null : probeView(d, v.user, skips.probe, getQuiz(d, probeBank(cfg)).questions.length, full);
    const cv = caseView(cases, row, skips.case, avail, full);
    const steps: Record<PlaceStep, Step5> = {
      self: !selfStep ? 'na' : selfStep.state === 'done' ? 'done' : 'todo',
      probe: probeStep(probe),
      case: placed && !row && !skips.case ? 'na' : caseStep(cv),
      talk: !talkStep ? 'na' : talkStep.state === 'done' ? 'done' : talkStep.state === 'submitted' ? 'wait' : 'todo',
      place: placed ? 'done' : 'todo',
    };
    const self = (d.prepare('SELECT data FROM tr_marks WHERE user = ? AND key = ?').get(v.user, 's0.self') as { data: string } | undefined)?.data;
    const result: PlaceResult | null = pl ? { bizs: j<string[]>(pl.bizs, []), levels: j<Record<string, number>>(pl.levels, {}), comment: pl.comment, mods: arr(pl.mods), skills: arr(pl.skills), weeks: pl.weeks, plan: pl.plan, at: pl.at, by: pl.by } : null;
    out.push({
      user: v.user, mentor: v.mentor, kind: 'entry', review: null, status: placed ? 'done' : 'open', openedBy: '', openedAt: v.noviceStart,
      self: self ? j<Record<string, string>>(self, {}) : null, steps, probe, case: cv, ...stepsReady(steps), result,
      due: st0.due, overdueDays: st0.overdueDays, levels: v.levels,
      ...(full ? { picks: modPicks(v.exit?.mods || [], cv.weak || [], 'entry'), hasPlan: !!openPlan(d, v.user) } : {}),
    });
  }
  /* REQ-108:工程师线上的人 —— PD 勾了「SOP 基础摸底测验」「管理案例题」时,关 E0 里多这两步(同一份题库、同一批案例、同一套打分,PD / BD 可以跳过)。
     kind = 'eng':不进 PM 的「入职定级」名单(那里的第 5 步是 PM 的定级结果)。工程师的定级结果填了、或者不在新人期了 = 关上 */
  const e0 = !st0 && v.line === 'eng' ? v.picks?.e0 : null;
  if (e0 && (e0.probe || e0.case)) {
    const closed = !v.eng || !v.eng.live || !!v.eng.place;
    const skips = skipsOf(d, v.user);
    const probe = e0.probe ? probeView(d, v.user, skips.probe, getQuiz(d, probeBank(cfg)).questions.length, full) : null;
    const cv = caseView(cases, entryAns(d, v.user), skips.case, avail, full);
    const steps: Record<PlaceStep, Step5> = { self: 'na', probe: probeStep(probe), case: e0.case ? caseStep(cv) : 'na', talk: 'na', place: closed ? 'done' : 'todo' };
    out.push({
      user: v.user, mentor: v.mentor, kind: 'eng', review: null, status: closed ? 'done' : 'open', openedBy: '', openedAt: v.noviceStart,
      self: null, steps, probe, case: cv, ...stepsReady(steps), result: null, due: null, overdueDays: 0, levels: v.levels,
      ...(full ? { picks: [], hasPlan: !!openPlan(d, v.user) } : {}),
    });
  }
  const reviews = d.prepare("SELECT * FROM tr_review WHERE user = ? AND status != 'cancelled' ORDER BY (status = 'open') DESC, id DESC LIMIT 6").all(v.user) as ReviewRow[];
  for (const r of reviews) {
    const cv = caseView(cases, reviewAns(d, r.id), undefined, avail, full);
    const steps: Record<PlaceStep, Step5> = { self: 'na', probe: 'na', case: caseStep(cv), talk: 'na', place: r.status === 'done' ? 'done' : 'todo' };
    out.push({
      user: v.user, mentor: v.mentor, kind: 'review', review: r.id, status: r.status === 'done' ? 'done' : 'open', openedBy: r.opened_by, openedAt: r.opened_at,
      self: null, steps, probe: null, case: cv, ...stepsReady(steps),
      result: r.status === 'done' ? { bizs: [], levels: {}, comment: r.comment, mods: arr(r.mods), skills: arr(r.skills), weeks: r.weeks, plan: r.plan, at: r.done_at || 0, by: r.done_by } : null,
      due: null, overdueDays: 0, levels: v.levels,
      ...(full ? { picks: modPicks(v.exit?.mods || [], cv.weak || [], 'review'), hasPlan: !!openPlan(d, v.user) } : {}),
    });
  }
  return out;
}
export const entryOf = (list: PlaceView[]) => list.find((x) => x.kind === 'entry' || x.kind === 'eng') || null;   // eng:REQ-108 工程师关 E0 里的那两步(一个人不会两种都有)

/* 学员拿摸底测验的题(不带答案)。只有正在等定级、还没考过、没被跳过的人拿得到 */
export function probeQuestions(d: Db, cfg: TrainConfig, cases: CaseCfg, v: PersonView): { questions: QuizQuestion[] } {
  const pv = entryOf(placeViews(d, cfg, cases, v, false));
  if (!pv || pv.status !== 'open' || !pv.probe) throw locked('现在没有要做的摸底测验', 'There is no baseline quiz for you to take right now');
  if (pv.probe.state === 'done') throw locked('摸底测验只考一次，你已经考过了', 'The baseline quiz is taken once only — you have already taken it');
  if (pv.probe.state === 'skipped') throw locked('这一步已经被跳过了', 'This step has been skipped');
  const q = getQuiz(d, probeBank(cfg));
  if (!q.questions.length) throw bad('题库还没有题', 'The question bank is still empty');
  return { questions: q.questions.map((x) => ({ ...x, answer: [] as string[] })) };
}

/* ── 第 5 步多出来的三样:要修的模块、技能模块、学习期 ── */
export interface PlaceExtras { mods: string[]; skills: string[]; weeks: number }
export function parseExtras(cfg: TrainConfig, v: PersonView, weak: string[], kind: 'entry' | 'review', b: Body): PlaceExtras {
  const picks = modPicks(v.exit?.mods || [], weak, kind);
  /* 没传 mods(旧的调用方式)= 用预选:固定的 + 案例题弱项对应的 */
  const mods = b.mods === undefined ? picks.filter((p) => !p.passed && (p.fixed || p.weak)).map((p) => p.id) : cleanModChoice(b.mods, picks);
  const want = new Set((Array.isArray(b.skills) ? b.skills : []).map(String));
  const skills = cfg.courses.filter((c) => want.has(c.id)).map((c) => c.id);
  const weeks = b.weeks == null || b.weeks === '' ? PLAN_WEEKS.def : clampWeeks(b.weeks);
  if (weeks == null) throw bad(`学习期要在 ${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} 周之间`, `The learning period must be ${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} weeks`);
  return { mods, skills, weeks };
}
/* 第 1 – 4 步都完成(或被跳过)才能填第 5 步 */
export function needReady(pv: PlaceView, lang: (k: PlaceStep, l: 'zh' | 'en') => string) {
  if (pv.ready) return;
  throw locked(`还不能填定级结果：${pv.missing.map((k) => lang(k, 'zh')).join('、')} 还没完成（第 2、3 步可以请 PD / BD 跳过）`,
    `The placement cannot be recorded yet: ${pv.missing.map((k) => lang(k, 'en')).join(', ')} not finished (PD / BD can skip steps 2 and 3)`);
}
export function saveEntryExtras(d: Db, user: string, x: PlaceExtras, plan: number | null) {
  d.prepare('UPDATE tr_placement SET mods = ?, skills = ?, weeks = ?, plan = ? WHERE user = ?').run(JSON.stringify(x.mods), JSON.stringify(x.skills), x.weeks, plan, user);
}

/* ── 操作 ── */
export interface Ctx093 {
  me: { name: string; admin: boolean };
  cfg: TrainConfig;
  canReview: (who: string) => boolean;      // PD / BD,或者是这个人的带教人
  view: (who: string) => PersonView;
  inMatrix: (who: string) => boolean;       // 在能力矩阵里、账号没停用
  /* 给他建一份个人计划草稿(REQ-092 的自动排一版,带上选的模块和学习期);他已经有没结束的计划 = 不建,返回 null */
  draft: (who: string, x: PlaceExtras, from: { zh: string; en: string }) => number | null;
  rnd?: () => number;
}
const stepName = (k: PlaceStep, l: 'zh' | 'en') => ({ self: ['自评问卷', 'the self-assessment'], probe: ['业务摸底测验', 'the baseline quiz'], case: ['管理案例题', 'the management case'], talk: ['面谈', 'the interview'], place: ['定级结果', 'the placement'] } as Record<PlaceStep, string[]>)[k][l === 'zh' ? 0 : 1];
export const placeStepName = stepName;

export function act093(d: Db, c: Ctx093, op: string, b: Body, now: number): unknown {
  const me = c.me.name;
  const needAdmin = () => { if (!c.me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };
  const cases = () => readCases(d, c.cfg.mods.map((m) => m.id));
  const views = (who: string, full: boolean) => placeViews(d, c.cfg, cases(), c.view(who), full);

  switch (op) {
    /* —— 学员自己 —— */
    case 'probe': {   // 交摸底测验:只记得分,不设通过线,不算关 1 的测验
      probeQuestions(d, c.cfg, cases(), c.view(me));   // 同样的条件
      const bank = probeBank(c.cfg);
      const q = getQuiz(d, bank);
      const answers = (b.answers && typeof b.answers === 'object' ? b.answers : {}) as Record<string, string[]>;
      const g = grade(q.questions, answers);
      d.prepare('INSERT INTO tr_probe (user, bank, qs, answers, score, right, total, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(me, bank, JSON.stringify(q.questions), JSON.stringify(answers), g.score, g.right, g.total, now);
      return { score: g.score, right: g.right, total: g.total };
    }
    case 'caseStart': {   // 抽一题、开始计时
      const rid = b.review == null || b.review === '' ? null : Math.round(Number(b.review));
      const list = views(me, false);
      const pv = rid == null ? entryOf(list) : list.find((x) => x.kind === 'review' && x.review === rid) || null;
      if (!pv || pv.status !== 'open') throw locked('现在没有要做的案例题', 'There is no management case for you to do right now');
      if (pv.case.state === 'skipped') throw locked('这一步已经被跳过了', 'This step has been skipped');
      if (pv.case.state !== 'todo' && pv.case.state !== 'nocase') throw locked('你已经开始 / 做过这道案例题了', 'You have already started or finished this case');
      const pool = availCases(cases(), doneCases(d, me));
      if (!pool.length) throw locked('题库里没有可以给你的案例，请找 PD / BD', 'There is no case available for you — please ask PD / BD');
      const pick = pool[Math.min(pool.length - 1, Math.floor((c.rnd || Math.random)() * pool.length))];
      const id = Number(d.prepare('INSERT INTO tr_case_ans (user, kind, review, case_id, zh, en, started_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(me, rid == null ? 'entry' : 'review', rid, pick.id, pick.zh, pick.en, now).lastInsertRowid);
      return { id, caseId: pick.id };
    }
    case 'caseSubmit': {   // 存草稿(draft)/ 提交(提交后不能改)
      const row = d.prepare('SELECT * FROM tr_case_ans WHERE id = ?').get(Math.round(Number(b.id))) as AnsRow | undefined;
      if (!row) throw bad('没有这次作答', 'No such answer');
      if (row.user !== me) throw deny('只能交自己的案例题', 'You can only submit your own case');
      if (row.submitted_at != null) throw locked('已经提交了，不能再改', 'Already submitted — it cannot be changed');
      if (row.kind === 'entry' && skipsOf(d, me).case) throw locked('这一步已经被跳过了', 'This step has been skipped');
      if (row.kind === 'review' && (d.prepare('SELECT status FROM tr_review WHERE id = ?').get(row.review) as { status: string } | undefined)?.status !== 'open') throw locked('这次测评已经结束了', 'This review is already closed');
      const answers = fiveAns(b.answers).map((x) => x.trim().slice(0, CASE_ANS_MAX));
      if (b.draft) { d.prepare('UPDATE tr_case_ans SET answers = ? WHERE id = ?').run(JSON.stringify(answers), row.id); return { ok: true, draft: true }; }
      if (!answers.some((x) => x)) throw bad('五个格子都是空的，至少写一格再提交', 'All five boxes are empty — write at least one before submitting');
      d.prepare('UPDATE tr_case_ans SET answers = ?, submitted_at = ? WHERE id = ?').run(JSON.stringify(answers), now, row.id);
      const used = usedMinutes(row.started_at, now);
      return { ok: true, used, over: used > cases().minutes };
    }

    /* —— 带教人、PD / BD —— */
    case 'caseScore': {   // 五问各 0 – 2 分
      const row = d.prepare('SELECT * FROM tr_case_ans WHERE id = ?').get(Math.round(Number(b.id))) as AnsRow | undefined;
      if (!row) throw bad('没有这次作答', 'No such answer');
      if (row.user === me || !c.canReview(row.user)) throw deny('只能给自己带的人打分', 'You can only score people you mentor');
      if (row.submitted_at == null) throw locked('学员还没有提交', 'The learner has not submitted yet');
      const closed = row.kind === 'entry'
        ? !!d.prepare('SELECT 1 FROM tr_placement WHERE user = ?').get(row.user)
        : (d.prepare('SELECT status FROM tr_review WHERE id = ?').get(row.review) as { status: string } | undefined)?.status !== 'open';
      if (closed) throw locked(row.kind === 'entry' ? '定级结果已经保存了，分数不能再改' : '这次测评已经结束了，分数不能再改', row.kind === 'entry' ? 'The placement has been recorded — the score can no longer be changed' : 'This review is closed — the score can no longer be changed');
      const scores = cleanScores(b.scores);
      if (!scores) throw bad('五问每一问都要打 0、1 或 2 分', 'Give each of the five questions 0, 1 or 2');
      d.prepare('UPDATE tr_case_ans SET scores = ?, total = ?, comment = ?, scored_by = ?, scored_at = ? WHERE id = ?').run(JSON.stringify(scores), caseTotal(scores), s(b.comment, 2000), me, now, row.id);
      return { ok: true, total: caseTotal(scores), weak: weakMods(cases().rubric, scores) };
    }
    case 'placeSkip': {   // 跳过第 2 / 3 步:只有 PD / BD,必须写原因
      needAdmin();
      const who = s(b.user, 60), step = b.step === 'probe' ? 'probe' : b.step === 'case' ? 'case' : null;
      if (!step) throw bad('只能跳过第 2 步（摸底测验）或第 3 步（管理案例题）', 'Only step 2 (baseline quiz) or step 3 (management case) can be skipped');
      const reason = s(b.reason, 500);
      if (reason.length < 2) throw bad('跳过要写原因', 'Give a reason for skipping');
      const pv = entryOf(views(who, false));
      if (!pv || pv.status !== 'open') throw locked('这个人现在不在等定级', 'This person is not waiting for a placement');
      const st = step === 'probe' ? pv.probe?.state : pv.case.state;
      if (st === 'skipped') throw locked('这一步已经跳过了', 'This step has already been skipped');
      if (st === 'done' || st === 'submitted' || st === 'scored') throw locked('这一步他已经做了，不用跳过', 'This step is already done — nothing to skip');
      d.prepare('INSERT INTO tr_place_skip (user, step, reason, by, at) VALUES (?, ?, ?, ?, ?)').run(who, step, reason, me, now);
      return { ok: true };
    }

    /* —— 在职的人做一次测评:只有案例题 + 选模块、学习期;不做自评,不改业务级别 —— */
    case 'reviewOpen': {
      needAdmin();
      const who = s(b.user, 60);
      if (!c.inMatrix(who)) throw bad('这个人不在培训名单里（或账号已停用）', 'This person is not on the training list (or the account is disabled)');
      const v = c.view(who);
      if (v.exit?.status === 'novice') throw locked('他还在新人期，走入职定级', 'This person is still in the induction — use the placement instead');
      if (d.prepare("SELECT 1 FROM tr_review WHERE user = ? AND status = 'open'").get(who)) throw locked('他已经有一次没做完的测评', 'This person already has a review in progress');
      if (!availCases(cases(), doneCases(d, who)).length) throw locked('题库里没有他没做过的在用案例，先在题库里加一个', 'There is no active case this person has not done yet — add one to the bank first');
      const id = Number(d.prepare("INSERT INTO tr_review (user, status, opened_by, opened_at) VALUES (?, 'open', ?, ?)").run(who, me, now).lastInsertRowid);
      return { ok: true, review: id };
    }
    case 'reviewCancel': {
      needAdmin();
      const r = d.prepare('SELECT * FROM tr_review WHERE id = ?').get(Math.round(Number(b.id))) as ReviewRow | undefined;
      if (!r) throw bad('没有这次测评', 'No such review');
      if (r.status !== 'open') throw locked('这次测评已经结束了', 'This review is already closed');
      d.prepare("UPDATE tr_review SET status = 'cancelled', done_by = ?, done_at = ? WHERE id = ?").run(me, now, r.id);
      return { ok: true };
    }
    case 'reviewDone': {
      const r = d.prepare('SELECT * FROM tr_review WHERE id = ?').get(Math.round(Number(b.id))) as ReviewRow | undefined;
      if (!r) throw bad('没有这次测评', 'No such review');
      if (r.user === me || !c.canReview(r.user)) throw deny('只能给自己带的人填测评结果', 'You can only record the result for people you mentor');
      if (r.status !== 'open') throw locked('这次测评已经结束了', 'This review is already closed');
      const pv = views(r.user, true).find((x) => x.kind === 'review' && x.review === r.id);
      if (!pv || pv.case.state !== 'scored') throw locked('案例题打完分才能填结果', 'Score the management case before recording the result');
      const x = parseExtras(c.cfg, c.view(r.user), pv.case.weak || [], 'review', b);
      const plan = c.draft(r.user, x, { zh: '在职测评', en: 'From the management review' });
      d.prepare("UPDATE tr_review SET status = 'done', mods = ?, skills = ?, weeks = ?, plan = ?, comment = ?, done_by = ?, done_at = ? WHERE id = ?")
        .run(JSON.stringify(x.mods), JSON.stringify(x.skills), x.weeks, plan, s(b.comment, 2000), me, now, r.id);
      return { ok: true, plan, planExists: plan == null };
    }

    /* —— 案例题库、评分细则:只有 PD / BD —— */
    case 'caseSave': {
      needAdmin();
      const cur = cases();
      const zh = s(b.zh, 2000), en = s(b.en, 3000), biz = s(b.biz, 20);
      if (zh.length < 10) throw bad('题目至少写 10 个字', 'The case text needs at least 10 characters');
      if (biz && !isTrainBiz(biz) && !(c.cfg.bizx || []).some((x) => x.key === biz)) throw bad('业务方向不对', 'Unknown service');
      const id = s(b.id, 8);
      let list: CaseDef[];
      if (id) {
        if (!cur.list.some((x) => x.id === id)) throw bad('没有这个案例', 'No such case');
        list = cur.list.map((x) => (x.id === id ? { ...x, zh, en, biz } : x));
      } else list = [...cur.list, { id: nextCaseId(cur.list), zh, en, biz, off: false }];
      writeCases(d, { ...cur, list }, me, now);
      return { ok: true, id: id || list[list.length - 1].id };
    }
    case 'caseOff': {
      needAdmin();
      const cur = cases();
      const id = s(b.id, 8);
      if (!cur.list.some((x) => x.id === id)) throw bad('没有这个案例', 'No such case');
      writeCases(d, { ...cur, list: cur.list.map((x) => (x.id === id ? { ...x, off: b.off !== false } : x)) }, me, now);
      return { ok: true };
    }
    case 'caseRubric': {
      needAdmin();
      const cur = cases();
      writeCases(d, { ...cur, rubric: normRubric(b.rubric, c.cfg.mods.map((m) => m.id)) }, me, now);
      return { ok: true };
    }
    default:
      throw bad('不认识的操作', 'Unknown action');
  }
}
export const bizName = bizLabel;   // (给测试用:业务方向的名字)

/* 改名:4 张新表里的人名一起改(tr_placement 原来就在改名清单里) */
export function rename093(d: Db, oldName: string, newName: string) {
  if (!hasTables(d)) return;
  for (const [t, cols] of [['tr_probe', ['user']], ['tr_case_ans', ['user', 'scored_by']], ['tr_place_skip', ['user', 'by']], ['tr_review', ['user', 'opened_by', 'done_by']]] as [string, string[]][])
    for (const col of cols) d.prepare(`UPDATE ${t} SET ${col} = ? WHERE ${col} = ?`).run(newName, oldName);
}

/* 回退:删 4 张表、去掉定级结果表的 4 个字段、删掉案例题库的设置(调用的人先导出)。
   已经定过级的人的业务(bizs)、起步级别(levels)、评语一个字不动;生成过的个人计划草稿是 REQ-092 的数据,不在这里动。 */
export function rollback093(d: Db, apply: boolean): { counts: Record<string, number>; cols: string[]; cfgRow: boolean; placed: number } {
  const counts: Record<string, number> = {};
  for (const t of TABLES_093) counts[t] = hasTable(d, t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1;
  const cols = hasTable(d, 'tr_placement') ? colsOf(d, 'tr_placement').filter((x) => COLS_093.includes(x)) : [];
  const cfgRow = !!d.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(CASES_CFG_KEY);
  const placed = cols.includes('weeks') ? (d.prepare('SELECT COUNT(*) n FROM tr_placement WHERE weeks IS NOT NULL OR mods IS NOT NULL').get() as { n: number }).n : 0;
  if (apply) {
    d.transaction(() => {
      for (const t of TABLES_093) d.exec(`DROP TABLE IF EXISTS ${t}`);
      for (const col of cols) d.exec(`ALTER TABLE tr_placement DROP COLUMN ${col}`);
      d.prepare('DELETE FROM tr_config WHERE key = ?').run(CASES_CFG_KEY);
    })();
  }
  return { counts, cols, cfgRow, placed };
}
