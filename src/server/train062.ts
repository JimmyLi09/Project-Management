/* ===== REQ-062 · 新人培训:给页面的数据 + 所有操作(权限在这里判) =====
   GET /api/train  → bundle(这个人能看到的:自己的关卡、带的人、待我评估、能力矩阵、配置…)
   POST /api/train → act({ op, ... }),每个 op 先判权限,改完对那个学员 reconcile(记过关、自动升级)。
   权限(需求 2.12):
   - 看自己的培训、提交、约评估:自己
   - 签核实操、打分、填定级:PD / BD;带教人只对自己带的人
   - 看能力矩阵:PD / BD 全部;带教人自己和带的人;PM 只看自己;其他角色没有
   - 手动调级别、初始化矩阵、指定带教人、开始新人期、改 pm_level、编辑路径 / 评分表 / 及格线 / 晋级条件、开关派项目限制:PD / BD
   - 开下一级业务路径:PD / BD;带教人只对自己带的人
   - 维护测验题库:PD / BD 和能当带教人的(Senior PM / PM Director)
   - REQ-086:加业务、改名、停用 / 启用、删除:PD / BD(其他人接口 403)
   - REQ-087:额外培训内容 —— 加、改、删、签核、打分:PD / BD 和这个人的带教人;「我读完了」只有本人(其他人接口 403);看:本人、带教人、PD / BD */
import type Database from 'better-sqlite3';
import { hints099 } from './team099';
import { getDb, listProjects } from './db';
import {
  GATE_KEY, addAssess, addTrack, kbIndex, rowToAssess, allLevels, finishAssess, gateOn, getAssess, getConfig, getQuiz, isConfigPart, levelsOf, listAttend,
  promoChecks, quizInfo, reconcile, saveQuiz, savePlacement, setAttend, setConfigPart, setLevel, setMark, setMentor,
  setNoviceStart, setPmLevel, setPromoCheck, skillLog, trainUser, trainUsers, viewOf, getPositions, engNames, type TUser,
} from './trainStore';
import { addPerson, addable, checkMentor, needLineConfirm, positionInfos, removable, removePerson, savePositions } from './pos085';
import { addBiz, delBiz, renameBiz, setBizOff } from './biz086';
import { OPS_087, act087, extrasOf, lateOf } from './extra087';
import { isEngLevel, isPosKey, promoStateOf } from '@/lib/pos085';
import {
  ASSIST, INDEPENDENT, TRAIN_BIZ_KEYS, allBizKeys, canAct, isCfgBiz, isTrainBiz, mentorEligible, projectBizs, promoChecklist, promoFor,
  rubricResult, type Assess, type PersonView, type StepView, type TrainConfig,
} from '@/lib/train';
import { bizOfSvc } from '@/lib/bizMap';
import { grade, type QuizQuestion } from '@/lib/training';
import { clean as cleanLegacy } from './training';
import { isApproach } from '@/lib/approach';
import { recentQuarterPoints } from '@/lib/kpi';
import { localDay } from '@/lib/localDate';
import { goneNames } from '@/lib/gone088';
import { canManageTraining, configForLearner } from '@/lib/train083';
import { modsFor, tasksFor } from '@/lib/scope101';
import { pointRulesFor } from './kpiRules';
import type { Project, User } from '@/lib/types';

import { TrainError, bad, deny } from './trainErr';
import { OPS_068, act068, reviewerUsers } from './train068';
import { OPS_091, act091, modUsed, openModFor, waiveLog } from './mods091';
import { OPS_092, act092, canOf, createDraft, openPlan, pastPlans, planNote, planSrc, plannedUsers, viewPlan } from './plan092';
import { lateRows, mondayOf, type PlanView } from '@/lib/plan092';
import { OPS_093, act093, entryOf, needReady, parseExtras, placeStepName, placeViews, probeQuestions, readCases, saveEntryExtras, type PlaceExtras } from './place093';
import { OPS_094, act094, kbNodes, readPosInfo, readSide } from './ladder094';
import { OPS_095, act095, bundle095, onQuiz095, onRubric095, srcFixes, type Ctx095 } from './fix095';
import { markSeen100, notices100 } from './notice100';
import type { N100 } from '../lib/notice100';
import { k98For, type Ctx098 } from './kpi098';
import { identityOf } from '@/lib/permissions';
import { posTextOf, redactSide, sideAll } from '@/lib/ladder094';
import { PROBE_KEY, type PlaceView } from '@/lib/place093';
import { profileNames } from '@/lib/profile096';
import type { ExtraItem } from '@/lib/extra087';
import { CASE_KEY, RETRO_KEY, caseReviewers, probAlerts, redactKeys, retroReviewers } from '@/lib/train068';
import { G_BANK_KEY } from '@/lib/train068cfg';
import { bankCounts, kbTitles, listPanel } from './trainStore';
import { engPromoLevels, readDirs } from './eng106';
import { OPS_107, act107, bundle107, engBankRefs, engQuizFor, onEngLine, readEngPath } from './path107';
import { OPS_108, act108, pickFlag, table108 } from './picks108';
import { E0_EXTRA } from '@/lib/picks108';
import { ENG_BANK_EXAM, ENG_BANK_PLACE, isEngBank } from '@/lib/path107';
export { TrainError };

export interface Me { name: string; role: string; pmLevel: string; admin: boolean; eligible: boolean; mentees: string[] }
export function meOf(d: Database.Database, u: Pick<User, 'name' | 'role'>): Me {
  const all = trainUsers(d);
  const row = all.find((x) => x.name === u.name);
  const admin = u.role === 'director' || u.role === 'bd';
  return {
    name: u.name, role: u.role, pmLevel: row?.pmLevel || '', admin,
    eligible: mentorEligible({ role: u.role, pmLevel: row?.pmLevel }, getPositions(d)),   // REQ-085:按职位清单里的「可当带教人」
    mentees: all.filter((x) => x.mentor === u.name && !x.deleted).map((x) => x.name),
  };
}
export const canReview = (me: Me, student: string) => me.admin || me.mentees.includes(student);
/* REQ-083:能力矩阵、题库只有 PD / BD(含 FW)。以前 PM 看得到自己那一行、带教人看得到带的人、Senior PM / PM Director 能改题 —— 都收回。
   me.eligible(能不能当带教人)还在,只用来决定谁能被指定为带教人,不再让人多看到任何东西。 */
export const canSeeMatrix = (me: Me) => canManageTraining(me);
export const canMaintainQuiz = (me: Me) => canManageTraining(me);

/* 能力矩阵的行:PM 角色 + 任何有级别 / 带教 / 新人期 / 业务路径的人(停用 / 删除的不列) */
export function matrixPeople(d: Database.Database, users: TUser[]): TUser[] {
  const withData = new Set<string>([
    ...allLevels(d).map((r) => r.user),
    ...(d.prepare('SELECT DISTINCT user FROM tr_tracks').all() as { user: string }[]).map((r) => r.user),
  ]);
  return users.filter((u) => !u.disabled && !u.deleted && u.role !== 'director' && u.role !== 'bd'
    && (u.role === 'pm' || u.mentor || u.noviceStart != null || withData.has(u.name)));
}
/* REQ-087:「待我评估」里能选到的人(培训名单里、有新人期 / 带教人 / 业务路径的) —— 额外培训内容只能加给这些人 */
const inTraining = (d: Database.Database, u: TUser) => u.noviceStart != null || !!u.mentor || !!d.prepare('SELECT 1 FROM tr_tracks WHERE user = ?').get(u.name);
const visibleNames = (me: Me, people: TUser[]) => people.filter((u) => me.admin || u.name === me.name || me.mentees.includes(u.name)).map((u) => u.name);

/* 学员提交实操时能关联的项目:跟项目 / 协助 / 负责 PM,而且项目里有这个业务(主线的不限业务) */
function projectsFor(name: string, projects: Project[]) {
  const live = projects.filter((p) => !isApproach(p) && !p.archived);
  const pick = (f: (p: Project) => boolean) => live.filter(f).map((p) => ({ id: p.id, name: p.name, bizs: projectBizs((p.packages || []).map((k) => k.svc)) }));
  return {
    shadow: pick((p) => (p.trainees || []).some((t) => t.name === name && t.mode === 'shadow')),
    assist: pick((p) => (p.trainees || []).some((t) => t.name === name && t.mode === 'assist')),
    owner: pick((p) => (p.owners || []).includes(name)),
  };
}

/* 带过几个这个业务的项目(当负责 PM)—— 到 3 个给「可带教」的提示 */
function ledCounts(projects: Project[]): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  for (const p of projects) {
    if (isApproach(p)) continue;
    const bizs = projectBizs((p.packages || []).map((k) => k.svc));
    for (const o of p.owners || []) for (const b of bizs) ((out[o] ||= {})[b] = (out[o][b] || 0) + 1);
  }
  return out;
}

/* REQ-095 用的:培训名单里的人(能力矩阵里、账号没停用没删除)、每个人的模块状态、开模块。view:页面数据里已经算过的就不再算一遍 */
function ctx095(d: Database.Database, me: Me, cfg: TrainConfig, now: number, view?: (n: string) => PersonView): Ctx095 {
  const all = trainUsers(d);
  const vw = view || ((n: string) => viewOf(d, n, now, cfg));
  const live = () => matrixPeople(d, all).filter((u) => !u.disabled && !u.deleted);
  /* REQ-105:职位级别在工程师线上的人不进管理行为打分名单。REQ-108:PD 勾了「管理行为五项评分」= 工程师照常进名单(新人期里也从勾上那天起算,不用等 PM 的关 3-2) */
  const behavPick = pickFlag(d, 'behav');
  const engAll = engNames(d, all);
  const eng105 = behavPick ? new Set<string>() : engAll;
  return {
    me, cfg, canReview: (w) => canReview(me, w),
    roster: () => live().map((u) => {
      const v = vw(u.name);
      return { name: u.name, level: !!u.pmLevel, novice: v.exit?.status === 'novice', at32: v.stages.some((st) => st.sid === 's4' && st.status !== 'locked') || (behavPick && engAll.has(u.name)), mentor: u.mentor || '', eng: eng105.has(u.name), engLine: engAll.has(u.name) };
    }),
    inRoster: (w) => live().some((u) => u.name === w),
    isEng: (w) => eng105.has(w),
    mentorOf: (w) => all.find((u) => u.name === w)?.mentor || '',
    mods: (w) => vw(w).exit?.mods || [],
    openMod: (w, mod) => openModFor(d, w, mod, me.name, now),
    userNames: () => all.filter((u) => !u.disabled && !u.deleted).map((u) => u.name),
  };
}

/* REQ-098 用的(KPI 看板、成长档案那边调):这个人的模块状态、开模块、培训名单。KPI 那边不 import 这里,所以由这里造好传过去 */
export function ctx098(d: Database.Database, user: Pick<User, 'name' | 'role'>, now: number, cfg: TrainConfig = getConfig(d)): Ctx098 {
  const me = meOf(d, user);
  const views = new Map<string, PersonView>();
  const vw = (n: string) => { let v = views.get(n); if (!v) { v = viewOf(d, n, now, cfg); views.set(n, v); } return v; };
  let roster: string[] | null = null;
  return {
    me: { name: me.name, admin: me.admin, mentees: me.mentees }, ident: identityOf(user as User), cfg,
    roster: () => (roster ||= matrixPeople(d, trainUsers(d)).filter((u) => !u.disabled && !u.deleted).map((u) => u.name)),
    mods: (w) => vw(w).exit?.mods || [],
    openMod: (w, mod) => { openModFor(d, w, mod, me.name, now); views.delete(w); },
  };
}

export function bundle(user: Pick<User, 'name' | 'role'>, now = Date.now()) {
  const d = getDb();
  const me = meOf(d, user);
  const cfg = getConfig(d);
  const users = trainUsers(d);
  const gone = goneNames(users.map((u) => ({ name: u.name, deletedAt: u.deleted ? 1 : 0 })));   // REQ-088
  const people = matrixPeople(d, users);
  const positions = getPositions(d);   // REQ-085:职位清单
  const visible = new Set(visibleNames(me, people));
  const projects = listProjects();
  const view = (n: string) => viewOf(d, n, now, cfg);
  /* REQ-063:季度项目分值要积分规则,用到才读一次 */
  const today = localDay(new Date(now));
  let ptsCache: ReturnType<typeof pointRulesFor> | null = null;
  const ptsFor = () => (ptsCache ||= pointRulesFor());
  const meRow = users.find((u) => u.name === me.name);
  const myView = view(me.name);
  /* REQ-108:工程师线上的人,stages 里是 PD 勾选的 PM 的关(关 1、业务的「了解」)—— 他们的页面走工程师路径(b.eng),不走 PM 的「我的培训」,所以 mine 还是空的;
     自己的那一份在 profile.more 里(成长档案、我的成长都从那里拿) */
  const mine = myView.stages.length && myView.line !== 'eng' ? myView : null;
  /* 带的人(PD / BD:所有在培训里的人) */
  /* REQ-092:有个人计划的人(现在的或历史的)也算 —— 已转正、没有带教人的 PM,PD / BD 给他建了计划以后就出现在这里 */
  const planned = plannedUsers(d);
  const learners = people.filter((u) => u.name !== me.name && visible.has(u.name) && (u.noviceStart != null || u.mentor || planned.has(u.name) || (d.prepare('SELECT 1 FROM tr_tracks WHERE user = ?').get(u.name))));
  const views = learners.map((u) => view(u.name));
  const reviewable = views.filter((v) => canReview(me, v.user));
  /* REQ-093:入职定级五步 + 在职测评。我能评估的人(带的人;PD / BD:所有人)给全的(每题对错、弱项对应的模块);
     PD / BD 发起过测评、但不在「在培训里的人」里的人(没有带教人的资深 PM)也要列出来 */
  const cases093 = readCases(d, cfg.mods.map((m) => m.id));
  const placeMemo = new Map<string, PlaceView[]>();
  const placeOf = (v: PersonView) => { let x = placeMemo.get(v.user); if (!x) { x = placeViews(d, cfg, cases093, v, true); placeMemo.set(v.user, x); } return x; };
  const reviewed = me.admin ? new Set((d.prepare("SELECT DISTINCT user FROM tr_review WHERE status != 'cancelled'").all() as { user: string }[]).map((r) => r.user)) : new Set<string>();
  const placeExtra = people.filter((u) => u.name !== me.name && reviewed.has(u.name) && !learners.some((x) => x.name === u.name)).map((u) => view(u.name));
  const placeRows = [...reviewable, ...placeExtra].flatMap(placeOf);
  /* 待我评估 */
  const queue: { user: string; kind: string; stage: string; key: string; id?: number; title: { zh: string; en: string }; at: number; project?: string; note?: string; ready?: boolean; self?: Record<string, string> | null }[] = [];
  for (const v of reviewable) {
    for (const s of v.stages) {
      if (s.status !== 'open') continue;
      for (const st of [...s.steps, ...s.gate]) {
        const last = st.history[st.history.length - 1];
        if (st.def.kind === 'task' && last?.status === 'submitted') queue.push({ user: v.user, kind: 'task', stage: s.key, key: st.key, id: last.id, title: { zh: st.def.zh, en: st.def.en }, at: last.at, project: last.project, note: last.note });
        if ((st.def.kind === 'present' || st.def.kind === 'sim') && last?.status === 'booked') queue.push({ user: v.user, kind: st.def.kind, stage: s.key, key: st.key, id: last.id, title: { zh: st.def.zh, en: st.def.en }, at: last.at });
        if (st.def.kind === 'placement' && st.state !== 'passed') {
          const selfAns = (d.prepare('SELECT data FROM tr_marks WHERE user = ? AND key = ?').get(v.user, 's0.self') as { data: string } | undefined)?.data;
          /* REQ-093:第 2、3 步也完成(或被跳过)才算「可以填了」 */
          const pv = entryOf(placeOf(v));
          queue.push({ user: v.user, kind: 'placement', stage: s.key, key: st.key, title: { zh: st.def.zh, en: st.def.en }, at: v.noviceStart || 0, ready: s.learnDone && (!pv || pv.ready), self: selfAns ? JSON.parse(selfAns) : null });
        }
      }
    }
  }
  /* REQ-093:学员交了管理案例题、还没打分 → 进带教人 / PD / BD 的「待我评估」 */
  for (const pv of placeRows) {
    if (pv.status === 'open' && pv.case.state === 'submitted') queue.push({ user: pv.user, kind: 'mcase', stage: pv.kind === 'entry' ? 's0' : '', key: pv.kind === 'entry' ? 's0.case' : pv.kind === 'eng' ? 'e0.case' : `review.${pv.review}`, id: pv.case.id || 0, title: { zh: '管理案例题', en: 'Management case' }, at: pv.case.submittedAt || 0 });
  }
  /* REQ-091:学员点了「做完了,请检查」的管理模块 → 进带教人 / PD / BD 的「待我评估」 */
  for (const v of reviewable) {
    for (const m of v.exit?.mods || []) {
      const last = m.history[m.history.length - 1];
      if (m.on && !m.off && last?.result === 'ask') queue.push({ user: v.user, kind: 'mod', stage: '', key: m.id, id: last.id, title: { zh: `${m.id} ${m.zh}`, en: `${m.id} ${m.en || m.zh}` }, at: last.at, note: last.basis });
    }
  }
  /* 技能模块(原 6 个月课程)的考核:名单里、课都上了(或没有课)、还没有考核结果的 */
  const attend = listAttend(d);
  const courseExams = (d.prepare("SELECT * FROM tr_assess WHERE key LIKE 'course.%' ORDER BY at, id").all() as Record<string, unknown>[]).map(rowToAssess);
  /* REQ-083:课程的点名和考核以后只有 PD / BD 录,所以只进 PD / BD 的「待我评估」 */
  for (const c of me.admin ? cfg.courses : []) {
    if (c.exam !== 'pass' && c.exam !== 'rubric') continue;
    for (const n of c.participants) {
      if (gone.has(n) || !canReview(me, n)) continue;   // REQ-088: 账号已删除的学员不进「待我评估」
      const key = `course.${c.id}.exam`;
      if (courseExams.some((r) => r.user === n && r.key === key && r.status === 'passed')) continue;
      const allIn = c.lessons.every((l) => attend.some((a) => a.course === c.id && a.lesson === l.id && a.user === n && a.status === 'present'));
      if (allIn) queue.push({ user: n, kind: 'cexam', stage: c.id, key, title: { zh: `${c.code} ${c.zh} · 考核`, en: `${c.code} ${c.en} · assessment` }, at: 0 });
    }
  }
  /* REQ-068:出关考核里已约、等我打分的综合案例演练 / 实战复盘(评审不一定是带教人,所以单独查) */
  const rvUsers = reviewerUsers(d);
  const exitPick = pickFlag(d, 'exit');
  const booked = (d.prepare("SELECT * FROM tr_assess WHERE key IN ('exit.case', 'exit.retro') AND status = 'booked' ORDER BY at, id").all() as Record<string, unknown>[]).map(rowToAssess)
    .filter((a) => !gone.has(a.user))   // REQ-088: 账号已删除的人约过的考核不再等人打分(记录还在)
    .filter((a) => exitPick || !onEngLine(d, a.user));   // REQ-107:换到工程师线的人,以前约的 PM 出关考核不再等人打分(记录还在;改回 PM 线就回来)。REQ-108:PD 勾了「PM 的出关考核」= 照常等人打分
  const panels = listPanel(d, booked.filter((a) => a.key === CASE_KEY).map((a) => a.id));
  const exitQ: { user: string; id: number; kind: string; scored: string[]; need: number; mode: string; names: string[] }[] = [];
  for (const a of booked) {
    if (a.key === CASE_KEY) {
      const rv = caseReviewers(cfg, rvUsers, a.user);
      const scored = panels.filter((p) => p.assess === a.id).map((p) => p.reviewer);
      exitQ.push({ user: a.user, id: a.id, kind: 'case', scored, need: rv.need, mode: rv.mode, names: rv.names });
      if (rv.names.includes(me.name) && !scored.includes(me.name)) queue.push({ user: a.user, kind: 'case', stage: 'exit', key: CASE_KEY, id: a.id, title: { zh: `出关考核 · ${cfg.exit.case.zh}`, en: `Exit assessment · ${cfg.exit.case.en}` }, at: a.at, note: a.note });
    } else if (a.key === RETRO_KEY) {
      const names = retroReviewers(cfg, rvUsers, a.user, users.find((u) => u.name === a.user)?.mentor || '');
      if (names.includes(me.name)) queue.push({ user: a.user, kind: 'retro', stage: 'exit', key: RETRO_KEY, id: a.id, title: { zh: `出关考核 · ${cfg.exit.retro.zh}`, en: `Exit assessment · ${cfg.exit.retro.en}` }, at: a.at, note: a.note });
    }
  }
  /* REQ-087:额外培训内容 —— 我能管的人的(PD / BD:名单里所有人;带教人:带的人)、我自己的。
     超过建议完成日期的单独放 extraLate(「超过建议时间」里多几行),原来的 overdue 一个字段不动。停用 / 删除的人不在 views 里,不再提醒 */
  const extras = extrasOf(d, reviewable.map((v) => v.user), today);
  /* REQ-092:个人计划 —— 我能管的人的(现在的那一份 + 历史)、我自己的(只读)。别人的不发。
     定稿的计划里落后的项单独放 planLate(「超过建议时间」里多几行);排进计划的关由 planLate 那一行代表,不在 overdue 里重复 */
  const myExtras = extrasOf(d, [me.name], today);
  const srcFor = (v: PersonView, ex: ExtraItem[]) => planSrc(d, cfg, v, ex.filter((x) => x.user === v.user).map((x) => ({ id: x.id, text: x.text, due: x.due, done: x.status === 'done' })), srcFixes(d, v.user));
  const plansOf = (v: PersonView, ex: ExtraItem[], admin: boolean, mentor: boolean): { cur: PlanView | null; past: PlanView[] } => {
    const cur = openPlan(d, v.user), past = pastPlans(d, v.user);
    if (!cur && !past.length) return { cur: null, past: [] };
    const src = srcFor(v, ex);
    return { cur: cur ? viewPlan(d, cur, src, canOf(cur, admin, mentor, src.novice), now) : null, past: past.map((p) => viewPlan(d, p, src, canOf(p, false, false, false), now)) };
  };
  const plans = Object.fromEntries(reviewable.map((v) => [v.user, plansOf(v, extras, me.admin, true)]));
  const myPlan = plansOf(myView, myExtras, me.admin, false);
  const planLate = Object.values(plans).flatMap((p) => (p.cur && p.cur.status === 'active' ? lateRows(p.cur) : []));
  const overdue = views.filter((v) => canReview(me, v.user)).flatMap((v) => v.stages.filter((s) => s.overdueDays > 0 && s.planWeek == null).map((s) => ({ user: v.user, stage: s.key, track: s.track, sid: s.sid, title: { zh: s.def.zh, en: s.def.en }, days: s.overdueDays, due: s.due })));

  /* 能力矩阵 */
  const lc = ledCounts(projects);
  const levelRows = allLevels(d);
  const engDirs = readDirs(d);
  const matrix = canSeeMatrix(me) ? people.filter((u) => visible.has(u.name)).map((u) => {
    const v = u.name === me.name ? myView : views.find((x) => x.user === u.name) || view(u.name);
    const lv = Object.fromEntries(allBizKeys(cfg).map((b) => [b, levelRows.find((r) => r.user === u.name && r.biz === b)?.level ?? 0]));   // REQ-086:新加的业务排在后面
    /* REQ-068:「带教 N 名新人走完新人期」= 带的新人里已转正的 */
    const menteesDone = users.filter((x) => x.mentor === u.name).map((x) => (x.name === me.name ? myView : views.find((y) => y.user === x.name) || view(x.name))).filter((x) => x.exit?.status === 'confirmed').length;
    const promo = promoFor(cfg, u.pmLevel, positions);
    return {
      name: u.name, role: u.role, position: u.position, pmLevel: u.pmLevel, mentor: u.mentor, noviceStart: u.noviceStart,
      /* REQ-085:晋级条件显示什么(没选职位级别 / 这个职位没有下一级 / 还没填 / 有);能不能「移出」 */
      promoState: promoStateOf(positions, cfg.promo, u.pmLevel),
      removable: me.admin && removable(d, u),
      levels: lv, selected: v.selected, noviceDone: v.noviceDone, assistCount: v.assistCount, independentCount: v.independentCount,
      exit: v.exit ? { status: v.exit.status, week: v.exit.week, weeks: v.exit.weeks, overdueDays: v.exit.overdueDays, aware: v.exit.aware, at: v.exit.probation?.at ?? null } : null,
      overdueDays: Math.max(0, ...v.stages.map((s) => s.overdueDays)),
      teachHint: TRAIN_BIZ_KEYS.filter((b) => lv[b] === INDEPENDENT && (lc[u.name]?.[b] || 0) >= 3),
      /* REQ-063:晋级条件里的「连续 N 个季度项目分值」用 KPI 的季度积分(最近 N 个已结束的季度,现算不落库) */
      promo: promo ? { id: promo.id, from: promo.from, to: promo.to, items: promoChecklist(promo, {
        levels: lv, menteesDone,
        /* REQ-105 · 工程师线:名下带教的工程师线的人(账号没删除的) */
        engMentees: promo.eng ? users.filter((x) => x.mentor === u.name && !x.deleted && isEngLevel(positions, x.pmLevel)).length : 0,
        /* REQ-106:「N 个方向可独立」「1 个可带教」按工程师能力矩阵自动算(只数没有停用的方向) */
        engLevels: promo.eng ? engPromoLevels(d, u.name, engDirs) : undefined,
        manual: Object.fromEntries(Object.entries(promoChecks(d, u.name)).filter(([k]) => k.startsWith(`${promo.id}.`)).map(([k, x]) => [k.slice(promo.id.length + 1), x])),
        quarters: promo.kpi ? recentQuarterPoints(projects, u.name, promo.kpi.quarters, today, ptsFor()) : undefined,
      }) } : null,
    };
  }) : null;
  const log = matrix ? skillLog(d).filter((r) => visible.has(r.user)).slice(0, 1000) : [];
  const assessForMatrix = matrix ? (d.prepare("SELECT * FROM tr_assess WHERE status IN ('passed','approved','failed','returned') ORDER BY at DESC LIMIT 3000").all() as Record<string, unknown>[])
    .filter((r) => visible.has(r.user as string)).map(rowToAssess) : [];

  /* 课程:点名和考核。REQ-083:PD / BD 看全部;其他人只拿自己的(「我的培训 → 我参加的课程」,只读),别人的不发 */
  const seeCourse = (n: string) => me.admin || n === me.name;
  const courses = {
    attend: attend.filter((a) => seeCourse(a.user)),
    exams: courseExams.filter((r) => seeCourse(r.user)),
    autoLevels: Object.fromEntries(cfg.courses.filter((c) => c.exam === 'auto').map((c) => [c.id, Object.fromEntries(c.participants.filter(seeCourse).map((n) => [n, levelsOf(d, n)[c.autoBiz || 'model'] || 0]))])),
  };

  /* 「路径与评分表」页上给 PD / BD 标红的:空板块、还没出题(REQ-083:只算给 PD / BD,别人拿到的是空的) */
  const qi = quizInfo(d);
  const warn = { noquiz: [] as string[], empty: [] as string[] };
  const kb = kbIndex(d);
  for (const [track, stages] of me.admin ? [['main', cfg.main] as const, ...Object.entries(cfg.biz)] : []) {
    for (const s of stages) for (const st of [...s.steps, ...s.gate]) {
      const key = `${track === 'main' ? s.id : `${track}.${s.id}`}.${st.id}`;
      if (st.kind === 'quiz' && !(qi[key]?.n)) warn.noquiz.push(key);
      if (st.kind === 'docset' && !(kb[st.biz === 'cur' ? track : st.biz || '']?.[st.sec || ''] || []).length) warn.empty.push(key);
      if (st.kind === 'doc' && Array.isArray(st.docIds) && !st.docIds.length) warn.empty.push(key);   // REQ-086:「读资料」还没选文档
    }
  }
  /* REQ-068:答案与评分要点只给 PD / BD、带教人、评审人;带教人名单填了就只有名单里的人能被指定 */
  const lists = cfg.assessors;
  const seeKeys = me.admin || me.mentees.length > 0 || lists.case.includes(me.name) || lists.retro.includes(me.name) || lists.mentors.includes(me.name);
  const canMentor = (u: { name: string; role: string; pmLevel?: string }) => (lists.mentors.length ? lists.mentors.includes(u.name) : mentorEligible(u, positions));
  const inMatrix = new Set(people.map((u) => u.name));
  /* REQ-083:不是 PD / BD 的人,路径配置只给「我的培训」「待我评估」用得到的部分 ——
     自己和带的人正在走的路径(打分时按步骤找评分表)、自己参加的课程;晋级条件、带教人名单、别人的课程名单不给。
     答案和评分要点照 REQ-068 原来的规则(seeKeys / redactKeys),一个字没改。 */
  const keyed = seeKeys ? cfg : redactKeys(cfg, !(myView.exit?.status === 'novice' && !myView.exit.unlocked));
  const tracks = new Set([...myView.stages, ...views.flatMap((v) => v.stages)].map((st) => st.track));   // REQ-108:工程师自己被勾选的 PM 的关也算(mine 对他们是空的)
  /* REQ-094:每关并排的那三样。业务范围:PD / BD 全部;别人只有自己和带的人在走的业务 */
  const sideBiz = allBizKeys(cfg).filter((k) => me.admin || tracks.has(k));
  const sideFull = sideAll(readSide(d), sideBiz, cfg.mods.map((m) => m.id));
  const side094 = seeKeys ? sideFull : redactSide(sideFull);
  const posStore = me.admin ? readPosInfo(d) : {};
  /* REQ-096 成长档案:
     names  我能打开谁的档案(PD / BD:名单里所有人;带教人:自己 + 带的人;名单里的其他人:只有自己;不在名单里又不带人:空)
     more   这些人里既不在 people 里、也不是 mine 的那几位(已转正、没有带教人、没开业务路径、没有个人计划;我自己没有关卡时也在这里)
            —— 没有关卡,只有级别和管理模块。mine / people 的意思都没变 */
  const profile096 = (() => {
    const names = profileNames(me, people.map((u) => u.name));
    return { names, more: names.filter((n) => !(n === me.name && mine) && !learners.some((x) => x.name === n)).map((n) => (n === me.name ? myView : view(n))) };
  })();
  /* REQ-101:整个模块库(任务说明、教材、过关标准、实操任务的评分表)只给 PD / BD。
     其他人:自己 / 自己带的人要修(或修过)的、排进了个人计划的模块给全的(REQ-091 原规则:照常在「我的成长」里打开);
     别的模块只有编号和名称(排计划、选补训模块的下拉用);路径上「这一关建议同时修」的那几个多留一个「产出」。 */
  const onMods = (v: PersonView) => (v.exit?.mods || []).filter((x) => x.on).map((x) => x.id);
  const planMods = (p: { cur: PlanView | null; past: PlanView[] }) => [p.cur, ...p.past].flatMap((x) => (x ? x.cells.filter((c) => c.kind === 'mod').map((c) => c.ref) : []));
  const keepMods = new Set<string>(me.admin ? [] : [
    ...onMods(myView), ...planMods(myPlan), ...reviewable.flatMap(onMods), ...Object.values(plans).flatMap(planMods), ...profile096.more.flatMap(onMods),
  ]);
  const sideMods = new Set<string>(Object.values(side094).flatMap((x) => Object.values(x as Record<string, { mods?: string[] }>).flatMap((y) => y?.mods || [])));
  const scoped101 = (c: TrainConfig): TrainConfig => ({ ...c, mods: modsFor(c.mods, keepMods, sideMods), modules: tasksFor(c.modules, c.mods, keepMods) });
  return {
    me: { ...me, noviceStart: meRow?.noviceStart ?? null, mentor: meRow?.mentor || '', matrix: canSeeMatrix(me), quiz: canMaintainQuiz(me), keys: seeKeys },
    gateOn: me.admin ? gateOn(d) : false,
    config: me.admin ? keyed : scoped101(configForLearner(keyed, me.name, tracks)),
    bank: me.admin ? bankCounts(qi) : {},
    probation: me.admin ? probAlerts(views) : [],
    extras,
    extraLate: lateOf(extras),
    myExtras,
    plans, myPlan, planLate,            // REQ-092
    /* REQ-098:个人计划这一块多显示的 —— 每月改进项(一行)、「待补训」里来自 KPI / 改进项的模块。我能管的人的 + 我自己的 */
    k98: { people: Object.fromEntries(reviewable.map((v) => [v.user, k98For(d, cfg, v.user, v.exit?.mods || [])])), mine: k98For(d, cfg, me.name, myView.exit?.mods || []) },
    /* REQ-099:带教人做过关检查时的提示 —— 这个人参加过的、挂了这个模块的团队培训(只给我能评估的人的) */
    t99: Object.fromEntries(reviewable.map((v) => [v.user, hints099(d, v.user)] as const).filter(([, h]) => Object.keys(h).length)),
    fix: bundle095(d, ctx095(d, me, cfg, now, (n) => (n === me.name ? myView : views.find((x) => x.user === n) || view(n))), { reviewable: reviewable.map((v) => v.user), now }),   // REQ-095:管理行为评分、补训(建议 / 已加)、补训对应表
    /* REQ-100:管理案例题的提醒 —— 等我打分的、等我填结果的、我自己被打完分还没看的。现算,不存 */
    notice100: notices100(d, me, now, new Set(people.map((u) => u.name)), cfg),
    /* REQ-093 入职定级:
       rows   我能评估的人的五步 / 在职测评(带教人:自己带的人;PD / BD:所有人)
       mine   我自己的(没有每题对错、没有弱项对应的模块)
       cases  案例题库 + 评分细则:PD / BD 全的;带教人只有评分细则和建议用时(打分要对照);别人不给
       can    PD / BD 可以给谁「做一次测评」(在职的、现在没有没做完的测评的人) */
    place: {
      rows: placeRows,
      mine: placeViews(d, cfg, cases093, myView, false),
      cases: me.admin ? cases093 : me.mentees.length > 0 ? { ...cases093, list: [] } : null,
      can: me.admin ? people.filter((u) => u.name !== me.name && !u.disabled && view(u.name).exit?.status !== 'novice' && !placeRows.some((x) => x.user === u.name && x.kind === 'review' && x.status === 'open')).map((u) => u.name) : [],
    },
    /* REQ-094:
       side     每个业务的关 2 / 3-1 / 3-2 建议同时修的管理模块、1 对 1 固定提问、本关案例。PD / BD:所有业务;别人:自己和带的人在走的业务。
                案例的参考方案照 REQ-068 的规则只给带教人、评审人、PD / BD(seeKeys),别人拿到的是空的
       kbNodes  这些业务在知识库里的「关键节点」(B、D 板块的文档)和「特别要注意」(W 板块的条目):只有标题,每次现读
       posinfo  晋级路线每个职位的 4 段说明(只给 PD / BD:「路径与评分表 · 晋级路线」只有他们看得到) */
    side: side094,
    kbNodes: kbNodes(d, sideBiz.filter((k) => (TRAIN_BIZ_KEYS as string[]).includes(k))),
    posinfo: me.admin ? Object.fromEntries(positions.map((p) => [p.key, posTextOf(posStore, p.key)])) : {},
    /* REQ-092:能力矩阵里、还不在「在培训里的人」里的人 —— PD / BD 可以直接给他建计划(只给 PD / BD) */
    planable: me.admin ? people.filter((u) => u.name !== me.name && !learners.some((x) => x.name === u.name)).map((u) => u.name) : [],
    planNote: planNote(d, me.name),     // REQ-092:我的计划定稿了 / 被改动了,还没点「知道了」
    profile: profile096,   // REQ-096 成长档案(上面算好了)
    eng: bundle107(d, me, myView, reviewable),   // REQ-107:工程师的成长路径(我自己的、「待我评估」里工程师的事、关卡文字、题库几题)
    picks: table108(d, me, cfg),   // REQ-108:「PM 的内容,工程师要不要做」勾选表和改动记录 —— 只给 PD / BD(别人是 null)
    exitQueue: exitQ.filter((x) => me.admin || x.names.includes(me.name) || x.user === me.name),
    quizInfo: me.admin ? qi : {},
    warn,
    mine,
    /* REQ-083:自己 7 个业务的级别(只读)。原来 PM 在能力矩阵里看自己那一行,矩阵只给 PD / BD 以后放到「我的培训」。
       只有自己的,而且只给原来矩阵里有他那一行的人(PM 角色,或者有级别 / 带教人 / 新人期 / 业务路径的人);PD / BD 看矩阵,不需要。 */
    myLevels: !me.admin && people.some((u) => u.name === me.name) ? Object.fromEntries(allBizKeys(cfg).map((k) => [k, myView.levels[k] || 0])) : null,
    myProjects: projectsFor(me.name, projects),
    people: views,
    queue: queue.sort((a, b) => a.at - b.at),
    overdue,
    matrix,
    log,
    assess: assessForMatrix,
    courses,
    /* REQ-091 模块库:
       myMods    我自己要修(或修过)的管理模块 —— 不在走路径的人(mine 是空的)被开了模块也要看得到;
       skills    技能模块的清单(只有定义:编号、名称、几课、怎么考核;学员名单不在这里,名单照 REQ-083 只给 PD / BD);
       modDocs   管理模块挂的教材的标题;modUsed 有人修过的模块(不能删,只给 PD / BD);waiveLog 出关前提「算满足 / 按实际算」的记录(只给 PD / BD) */
    myMods: (myView.exit?.mods || []).filter((x) => x.on),
    myWaive: myView.exit?.waive || null,
    myTasks: myView.exit?.modules || [],   // 我的实操任务(原必修模块)的打分记录
    skills: cfg.courses.map((c) => ({ id: c.id, code: c.code, zh: c.zh, en: c.en, lessons: c.lessons.length, exam: c.exam })),
    modDocs: (() => { const tt = kbTitles(d); return Object.fromEntries(cfg.mods.filter((x) => me.admin || keepMods.has(x.id)).flatMap((x) => x.docs).map((id) => [id, tt[id] || ''])); })(),   // REQ-101:不是 PD / BD 的人只有自己 / 带的人要修的模块的教材
    modUsed: me.admin ? cfg.mods.filter((x) => modUsed(d, x)).map((x) => x.id) : [],
    waiveLog: me.admin ? waiveLog(d, visible) : [],
    /* 指定带教人、评审人用的名单:只有 PD / BD 用得到(REQ-083) */
    users: me.admin ? users.filter((u) => !u.deleted && !u.disabled).map((u) => ({ name: u.name, role: u.role, pmLevel: u.pmLevel, eligible: canMentor(u) })) : [],
    /* REQ-085:职位清单。名字谁都要用(显示自己的职位级别);区间、谁在用、晋级条件填了没有只给 PD / BD(「管理职位」) */
    positions: me.admin ? positionInfos(d, cfg, users, now, positions) : positions.map((p) => ({ key: p.key, name: p.name })),
    /* REQ-085:「+ 添加人员」能选的账号(还能用、不是 PD / BD、还不在名单里)。只给 PD / BD */
    addable: me.admin ? addable(users, inMatrix).map((u) => ({ name: u.name, role: u.role, position: u.position, pmLevel: u.pmLevel })) : [],
  };
}

/* ── 操作 ── */
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);

function studentView(d: Database.Database, name: string, now: number): PersonView {
  if (!trainUser(d, name)) throw bad('没有这个人', 'No such user');
  return viewOf(d, name, now);
}
function stepOf(v: PersonView, key: string): StepView | undefined {
  for (const st of v.stages) { const x = [...st.steps, ...st.gate].find((y) => y.key === key); if (x) return x; }
  return undefined;
}

/* REQ-100:只要提醒那一小份(铃铛、总览用;不拼整个大包) */
export function notices(user: Pick<User, 'name' | 'role'>, now = Date.now()): N100 {
  const d = getDb();
  return notices100(d, meOf(d, user), now, new Set(matrixPeople(d, trainUsers(d)).map((u) => u.name)));
}

export function act(user: Pick<User, 'name' | 'role'>, b: Body, now = Date.now()): { ok: true; result?: unknown } {
  const d = getDb();
  const me = meOf(d, user);
  const cfg = getConfig(d);
  const op = s(b.op, 30);
  const touched = new Set<string>();
  let result: unknown;
  const needAdmin = () => { if (!me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };
  const needReview = (who: string) => { if (!canReview(me, who)) throw deny('只能评估自己带的人', 'You can only assess people you mentor'); };
  /* REQ-093:定级 / 在职测评保存以后,按选的模块和学习期排一份个人计划草稿(REQ-092 的「自动排一版」)。已经有没结束的计划 → 不建 */
  const draftFor = (who: string, x: PlaceExtras, from: { zh: string; en: string }): number | null => {
    if (openPlan(d, who)) return null;
    const today = localDay(new Date(now));
    const src = planSrc(d, cfg, viewOf(d, who, now, cfg), extrasOf(d, [who], today).map((e) => ({ id: e.id, text: e.text, due: e.due, done: e.status === 'done' })));
    return createDraft(d, { user: who, by: me.name, now, start: mondayOf(now), weeks: x.weeks, src, auto: true, pick: { mods: x.mods, skills: x.skills }, from });
  };

  switch (op) {
    /* —— 学员自己 —— */
    case 'mark': {   // 自评问卷 / 读文档 / 板块阅读:自己勾
      const key = s(b.key, 80);
      const v = viewOf(d, me.name, now, cfg);
      const c = canAct(v, key);
      if (!c.ok) throw new TrainError(c.why, 409);
      const st = c.step!;
      if (!['self', 'doc', 'docset'].includes(st.def.kind)) throw bad('这一步不能自己勾', 'This step cannot be ticked by yourself');
      const on = b.done !== false;
      let data: unknown = null;
      if (st.def.kind === 'self' && on) {
        const ans = (b.answers || {}) as Record<string, unknown>;
        data = Object.fromEntries(TRAIN_BIZ_KEYS.map((k) => [k, ['none', 'done', 'led'].includes(String(ans[k])) ? String(ans[k]) : 'none']));
      }
      if (st.def.kind === 'docset' && on && (st.docs || []).some((x) => !x.read)) throw bad('这个板块的文档还没有都打开过', 'Open every document in this section first');
      if (st.def.kind === 'doc' && on && (st.docs || []).some((x) => !x.read)) {
        throw (st.docs || []).length > 1 ? bad('这几篇文档还没有都打开过', 'Open every document first') : bad('先打开这篇文档', 'Open the document first');
      }
      setMark(d, me.name, key, on, data, now);
      touched.add(me.name);
      break;
    }
    case 'submitTask': {
      const key = s(b.key, 80);
      const v = viewOf(d, me.name, now, cfg);
      const c = canAct(v, key);
      if (!c.ok) throw new TrainError(c.why, 409);
      const st = c.step!;
      if (st.def.kind !== 'task') throw bad('这一步不是实操', 'This step is not a practical task');
      if (st.state === 'submitted') throw bad('已经提交了,等带教人签核', 'Already submitted — waiting for your mentor');
      if (st.state === 'done') throw bad('这一步已经通过了', 'This step is already signed off');
      const note = s(b.note, 4000);
      if (!note) throw bad('请写完成说明', 'Describe what you did');
      const pid = s(b.project, 60);
      if (st.def.project) {
        const mine = projectsFor(me.name, listProjects())[st.def.project];
        const okP = mine.find((p) => p.id === pid);
        if (!okP) throw bad(
          st.def.project === 'shadow' ? '要关联一个你是「跟项目」成员的项目' : st.def.project === 'assist' ? '要关联一个你是「协助」成员的项目' : '要关联一个你是负责 PM 的项目',
          st.def.project === 'shadow' ? 'Link a project you shadow' : st.def.project === 'assist' ? 'Link a project you assist on' : 'Link a project you lead');
        /* REQ-086:新加的业务没有对应的平台业务,可以关联这个人参与的任何项目(角色要求不变) */
        if (c.stage!.track !== 'main' && isTrainBiz(c.stage!.track) && !okP.bizs.includes(c.stage!.track)) throw bad('这个项目里没有这个业务', 'That project does not include this service');
      }
      addAssess(d, { user: me.name, key, kind: 'task', status: 'submitted', note, project: pid, by: me.name, at: now });
      break;
    }
    case 'book': {   // 约讲解 / 模拟演练
      const key = s(b.key, 80);
      const v = viewOf(d, me.name, now, cfg);
      const c = canAct(v, key);
      if (!c.ok) throw new TrainError(c.why, 409);
      const st = c.step!;
      if (st.def.kind !== 'present' && st.def.kind !== 'sim') throw bad('这一步不用约', 'This step is not booked');
      if (st.state === 'booked') throw bad('已经约了,等带教人打分', 'Already booked — waiting for the score');
      if (st.state === 'passed') throw bad('这一项已经通过了', 'Already passed');
      addAssess(d, { user: me.name, key, kind: st.def.kind, status: 'booked', note: s(b.note, 1000), by: me.name, at: now });
      break;
    }
    case 'quiz': {
      const key = s(b.key, 80);
      const v = viewOf(d, me.name, now, cfg);
      const c = canAct(v, key);
      if (!c.ok) throw new TrainError(c.why, 409);
      const st = c.step!;
      if (st.def.kind !== 'quiz') throw bad('这一步不是测验', 'This step is not a quiz');
      if (st.state === 'passed') throw bad('已经通过了', 'Already passed');
      const q = getQuiz(d, key);
      if (!q.questions.length) throw bad('这份测验还没出题', 'This quiz has no questions yet');
      const g = grade(q.questions, (b.answers || {}) as Record<string, string[]>);
      const passScore = q.passScore ?? st.def.passScore ?? cfg.pass.quiz;
      const passed = g.score >= passScore;
      const quizId = addAssess(d, { user: me.name, key, kind: 'quiz', status: passed ? 'passed' : 'failed', score: g.score, by: me.name, at: now, doneAt: now, doneBy: me.name });
      onQuiz095(d, { cfg, user: me.name, key, score: g.score, passScore, passed, ref: quizId, now });   // REQ-095:没及格 → 给一条补训建议(评估人确认后才加);及格 → 对应的补训自动完成
      touched.add(me.name);
      result = { score: g.score, right: g.right, total: g.total, passed, passScore };
      break;
    }

    /* —— 带教人 / PD / BD —— */
    case 'reviewTask': {
      const a = getAssess(d, Number(b.id));
      if (!a || a.kind !== 'task') throw bad('找不到这条提交', 'Submission not found');
      needReview(a.user);
      if (a.status !== 'submitted') throw bad('这条已经处理过了', 'Already handled');
      finishAssess(d, a.id, { status: b.ok ? 'approved' : 'returned', comment: s(b.comment, 2000), by: me.name, at: now });
      touched.add(a.user);
      break;
    }
    case 'signTask': {   // 不用关联项目的实操(面谈、跟会议):带教人直接签核
      const who = s(b.user, 60), key = s(b.key, 80);
      needReview(who);
      const v = studentView(d, who, now);
      const c = canAct(v, key);
      if (!c.ok) throw new TrainError(c.why, 409);
      if (c.step!.def.kind !== 'task' || c.step!.def.project) throw bad('这一步要学员自己提交', 'The learner has to submit this step');
      if (c.step!.state === 'done') throw bad('已经签核了', 'Already signed off');
      addAssess(d, { user: who, key, kind: 'task', status: 'approved', note: s(b.note, 2000), comment: s(b.comment, 2000), by: me.name, at: now, doneAt: now, doneBy: me.name });
      touched.add(who);
      break;
    }
    case 'score': {   // 讲解 / 模拟演练打分
      const a = getAssess(d, Number(b.id));
      if (!a || (a.kind !== 'present' && a.kind !== 'sim')) throw bad('找不到这次评估', 'Assessment not found');
      needReview(a.user);
      if (a.status !== 'booked') throw bad('这次已经打过分了', 'Already scored');
      const raw = Array.isArray(b.scores) ? b.scores : [];
      const scores = raw.slice(0, 4).map((x) => ({ s: Math.round(Number((x as { s?: unknown })?.s)), c: s((x as { c?: unknown })?.c, 500) }));
      if (scores.length !== 4) throw bad('4 项都要打分', 'Score all 4 items');
      const r = rubricResult(scores.map((x) => x.s), cfg.pass);
      if (!r.valid) throw bad('每项 1 – 5 分', 'Each item is scored 1 – 5');
      finishAssess(d, a.id, { status: r.passed ? 'passed' : 'failed', scores, comment: s(b.comment, 2000), by: me.name, at: now });
      onRubric095(d, { cfg, user: a.user, key: a.key, scores: scores.map((x) => x.s), passed: r.passed, avg: r.avg, ref: a.id, by: me.name, now });   // REQ-095:低于最低分的项 → 补训建议;再评到线 → 自动完成
      touched.add(a.user);
      result = r;
      break;
    }
    case 'placement': {
      const who = s(b.user, 60);
      needReview(who);
      const v = studentView(d, who, now);
      const st = v.stages.find((x) => x.sid === 's0' && x.track === 'main');
      if (!st || st.status === 'locked') throw new TrainError('还没开始新人期 / The induction has not started', 409);
      if (st.status === 'passed') throw bad('已经定过级了', 'Placement already recorded');
      if (!st.learnDone) throw new TrainError('先完成自评问卷和面谈 / Finish the self-assessment and interview first', 409);
      /* REQ-093:第 2 步摸底测验、第 3 步管理案例题也要完成(案例题要打完分)或被 PD / BD 跳过 */
      const cases093 = readCases(d, cfg.mods.map((m) => m.id));
      const pv = entryOf(placeViews(d, cfg, cases093, v, true));
      if (pv) needReady(pv, placeStepName);
      const extras093 = parseExtras(cfg, v, pv?.case.weak || [], 'entry', b);
      const bizs = [...new Set((Array.isArray(b.bizs) ? b.bizs : []).map(String))].filter(isTrainBiz);
      if (bizs.length < 2 || bizs.length > 3) throw bad('新人期同时带 2 – 3 个业务', 'Pick 2 – 3 services for the induction');
      const lvIn = (b.levels || {}) as Record<string, unknown>;
      const levels: Record<string, number> = {};
      for (const k of bizs) {
        const lv = Math.round(Number(lvIn[k] ?? 0));
        if (!(lv >= 0 && lv <= ASSIST)) throw bad('定级最高只能给到「可协助」', 'Placement can go up to “Can assist” at most');
        levels[k] = lv;
      }
      const self = ((d.prepare('SELECT data FROM tr_marks WHERE user = ? AND key = ?').get(who, 's0.self') as { data: string } | undefined)?.data) || '{}';
      d.transaction(() => {
        savePlacement(d, who, { self: JSON.parse(self) || {}, bizs, levels, comment: s(b.comment, 2000) }, me.name, now);
        for (const k of bizs) {
          addTrack(d, who, k, me.name, 'placement', now);
          if (levels[k] > 0) setLevel(d, { user: who, biz: k, level: levels[k], source: 'placement', ref: 's0', by: me.name, at: now, raiseOnly: true });
        }
      })();
      /* REQ-093:先照原来的规则过关 0、开出选的业务,再按「要修的模块 + 学习期」排一份个人计划草稿(等 PD / BD 定稿)。
         他已经有没结束的计划 = 不动那一份,只把选的模块、学习期记在定级结果里 */
      reconcile(d, who, me.name, now);
      const plan093 = draftFor(who, extras093, { zh: '入职定级', en: 'From the placement' });
      saveEntryExtras(d, who, extras093, plan093);
      result = { plan: plan093, planExists: plan093 == null, mods: extras093.mods, skills: extras093.skills, weeks: extras093.weeks };
      break;
    }
    case 'openTrack': {   // 开下一级业务路径(新人期之外加开业务)
      const who = s(b.user, 60), biz = s(b.biz, 20);
      if (!isTrainBiz(biz)) {
        /* REQ-086:新加的业务也能开;停用了的不能再开(已经开的继续) */
        const x = cfg.bizx.find((y) => y.key === biz);
        if (!x) throw bad('业务不对', 'Unknown service');
        if (x.off) throw bad(`「${x.zh}」已经停用,不能再给人开这条路径`, `“${x.en || x.zh}” has been disabled, so it cannot be opened for anyone else`);
      }
      needReview(who);
      if (!trainUser(d, who)) throw bad('没有这个人', 'No such user');
      addTrack(d, who, biz, me.name, 'open', now);
      touched.add(who);
      break;
    }
    case 'attend': {   // 课程点名:只有 PD / BD(REQ-083;以前带教人也能点)
      if (!me.admin) throw deny('只有 PD / BD 可以点名', 'Only PD / BD can take attendance');
      const c = cfg.courses.find((x) => x.id === s(b.course, 20));
      if (!c) throw bad('没有这门课', 'No such course');
      const lesson = c.lessons.find((l) => l.id === s(b.lesson, 20));
      if (!lesson) throw bad('没有这一课', 'No such lesson');
      const who = s(b.user, 60);
      if (!c.participants.includes(who)) throw bad('这个人不在这门课的名单里', 'Not on this course\'s list');
      const status = b.status === 'present' ? 'present' : b.status === 'absent' ? 'absent' : '';
      if (!status) d.prepare('DELETE FROM tr_attend WHERE course = ? AND lesson = ? AND user = ?').run(c.id, lesson.id, who);
      else setAttend(d, c.id, lesson.id, who, status, me.name, now);
      break;
    }
    case 'courseExam': {   // 课程考核:只有 PD / BD 录(REQ-083;以前带教人能给自己带的人录)
      if (!me.admin) throw deny('只有 PD / BD 可以录课程考核', 'Only PD / BD can record a course assessment');
      const c = cfg.courses.find((x) => x.id === s(b.course, 20));
      if (!c || (c.exam !== 'pass' && c.exam !== 'rubric')) throw bad('这门课没有考核', 'This course has no assessment');
      const who = s(b.user, 60);
      if (!c.participants.includes(who)) throw bad('这个人不在这门课的名单里', 'Not on this course\'s list');
      const key = `course.${c.id}.exam`;
      if (c.exam === 'rubric') {
        const raw = Array.isArray(b.scores) ? b.scores : [];
        const scores = raw.slice(0, 4).map((x) => ({ s: Math.round(Number((x as { s?: unknown })?.s)), c: s((x as { c?: unknown })?.c, 500) }));
        const r = rubricResult(scores.map((x) => x.s), cfg.pass);
        if (scores.length !== 4 || !r.valid) throw bad('4 项都要打 1 – 5 分', 'Score all 4 items from 1 to 5');
        addAssess(d, { user: who, key, kind: 'cexam', status: r.passed ? 'passed' : 'failed', scores, comment: s(b.comment, 2000), by: me.name, at: now, doneAt: now, doneBy: me.name });
        result = r;
      } else {
        addAssess(d, { user: who, key, kind: 'cexam', status: b.passed ? 'passed' : 'failed', comment: s(b.comment, 2000), by: me.name, at: now, doneAt: now, doneBy: me.name });
      }
      break;
    }

    /* —— PD / BD —— */
    case 'setLevel': {
      needAdmin();
      const who = s(b.user, 60), biz = s(b.biz, 20), reason = s(b.reason, 500);
      if (!isCfgBiz(cfg, biz)) throw bad('业务不对', 'Unknown service');   // REQ-086:新加的业务(停用了的也可以调)
      if (!trainUser(d, who)) throw bad('没有这个人', 'No such user');
      if (!reason) throw bad('手动调整要写原因', 'A reason is required for a manual change');
      const lv = Math.round(Number(b.level));
      if (!(lv >= 0 && lv <= 4)) throw bad('级别不对', 'Invalid level');
      setLevel(d, { user: who, biz, level: lv, source: 'manual', reason, by: me.name, at: now });
      touched.add(who);
      break;
    }
    case 'initLevels': {   // 上线初始化:一次填多格,原因统一填一次
      needAdmin();
      const reason = s(b.reason, 500) || '上线初始化 / Initial set-up';
      const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 2000) as { user?: unknown; biz?: unknown; level?: unknown }[];
      d.transaction(() => {
        for (const r of rows) {
          const who = s(r.user, 60), biz = s(r.biz, 20), lv = Math.round(Number(r.level));
          if (!isCfgBiz(cfg, biz) || !(lv >= 0 && lv <= 4) || !trainUser(d, who)) continue;
          if (setLevel(d, { user: who, biz, level: lv, source: 'init', reason, by: me.name, at: now })) touched.add(who);
        }
      })();
      break;
    }
    case 'setPmLevel': {
      needAdmin();
      const who = s(b.user, 60);
      if (!trainUser(d, who)) throw bad('没有这个人', 'No such user');
      const plist = getPositions(d);
      if (!isPosKey(plist, b.level)) throw bad('职位级别不对', 'Invalid position level');   // REQ-085:按职位清单
      /* REQ-105:换到另一条线上(转岗)要二次确认 —— 页面先问一遍,确认了才带 confirm。原来那条线的记录都留着 */
      needLineConfirm(plist, who, trainUser(d, who)!.pmLevel, String(b.level), b.confirm === true);
      setPmLevel(d, who, String(b.level));
      break;
    }
    case 'setMentor': {
      needAdmin();
      const who = s(b.user, 60), mentor = s(b.mentor, 60);
      if (!trainUser(d, who)) throw bad('没有这个人', 'No such user');
      if (mentor) checkMentor(d, cfg, who, mentor);   // REQ-085:带教人资格按职位清单里的「可当带教人」(名单规则不变)
      setMentor(d, who, mentor);
      break;
    }
    case 'startNovice': {
      needAdmin();
      const who = s(b.user, 60);
      const u = trainUser(d, who);
      if (!u) throw bad('没有这个人', 'No such user');
      /* REQ-085:取消「新人期只给 PM」—— 在培训名单里的人都可以(PD / BD 自己不走新人期) */
      if (u.role === 'director' || u.role === 'bd') throw bad('PD / BD 不走新人期', 'PD / BD do not take the induction');
      if (!u.mentor) throw bad('先指定带教人', 'Assign a mentor first');
      if (u.noviceStart != null) throw bad('已经在新人期了', 'Already in the induction');
      const day = s(b.start, 10);
      const at = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00`).getTime() : now;
      setNoviceStart(d, who, at);
      touched.add(who);
      break;
    }
    /* —— REQ-085:管理职位、添加人员、移出(都只有 PD / BD)—— */
    case 'positions': {
      needAdmin();
      result = savePositions(d, me.name, b, now);
      break;
    }
    case 'addPerson': {
      needAdmin();
      touched.add(addPerson(d, cfg, b, new Set(matrixPeople(d, trainUsers(d)).map((u) => u.name)), now));
      break;
    }
    case 'removePerson': {
      needAdmin();
      removePerson(d, b, new Set(matrixPeople(d, trainUsers(d)).map((u) => u.name)));
      break;
    }
    /* —— REQ-086:7 个以外加业务(都只有 PD / BD)—— */
    case 'bizAdd': {
      needAdmin();
      result = addBiz(d, b, me.name, now);
      break;
    }
    case 'bizRename': {
      needAdmin();
      result = renameBiz(d, b, me.name, now);
      break;
    }
    case 'bizOff': {
      needAdmin();
      result = setBizOff(d, b, me.name, now);
      break;
    }
    case 'bizDel': {
      needAdmin();
      result = delBiz(d, b, me.name, now);
      break;
    }
    case 'config': {
      needAdmin();
      const part = s(b.part, 20);
      if (!isConfigPart(part)) throw bad('不认识的配置', 'Unknown setting');
      try { result = setConfigPart(d, part, b.value, me.name, now); } catch (e) { throw new TrainError((e as Error).message, 400); }
      break;
    }
    case 'promoCheck': {
      needAdmin();
      const who = s(b.user, 60), item = s(b.item, 60);
      if (!trainUser(d, who)) throw bad('没有这个人', 'No such user');
      setPromoCheck(d, who, item, !!b.done, me.name, now);
      break;
    }
    case 'gate': {
      needAdmin();
      d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(GATE_KEY, b.on ? '1' : '0');
      break;
    }
    default:
      if (OPS_087.has(op)) {   // REQ-087:额外培训内容(不 reconcile:不影响过关、级别)
        const list = new Set(matrixPeople(d, trainUsers(d)).filter((u) => inTraining(d, u)).map((u) => u.name));
        result = act087(d, { me, cfg, canManage: (w) => canReview(me, w), inList: (w) => list.has(w) }, op, b, now);
        break;
      }
      if (OPS_091.has(op)) {   // REQ-091:模块库、开模块、过关检查、出关前提算不算满足
        const all = trainUsers(d);
        result = act091(d, {
          me, canReview: (w) => canReview(me, w),
          inTraining: (w) => { const u = all.find((x) => x.name === w); return !!u && !u.disabled && !u.deleted && inTraining(d, u); },
          viewOf: (w) => viewOf(d, w, now, cfg).exit?.mods || [],
        }, op, b, now);
        break;
      }
      if (OPS_092.has(op)) {   // REQ-092:个人计划(建草稿、排、定稿、挪、结束)。不 reconcile:计划不改过关、级别
        const all = trainUsers(d);
        const today = localDay(new Date(now));
        result = act092(d, {
          me, canReview: (w) => canReview(me, w),
          /* 能力矩阵里的人都可以有计划(已转正、没有带教人的 PM 也行;那种只有 PD / BD 能建) */
          inTraining: (w) => matrixPeople(d, all).some((x) => x.name === w),
          src: (w) => planSrc(d, cfg, viewOf(d, w, now, cfg), extrasOf(d, [w], today).map((x) => ({ id: x.id, text: x.text, due: x.due, done: x.status === 'done' })), srcFixes(d, w)),
          openMod: (w, mod) => openModFor(d, w, mod, me.name, now),
          /* 「排进个人计划 = 进名单」:和 PD / BD 在技能模块页上把他加进名单是同一份数据(课程清单里的 participants) */
          enroll: (w, course) => {
            const list = getConfig(d).courses;
            if (list.some((c) => c.id === course && !c.participants.includes(w))) setConfigPart(d, 'courses', list.map((c) => (c.id === course ? { ...c, participants: [...c.participants, w] } : c)), me.name, now);
          },
        }, op, b, now);
        break;
      }
      if (OPS_093.has(op)) {   // REQ-093:摸底测验、管理案例题、跳过、在职测评、案例题库。不 reconcile:这些都不改过关、级别
        const all = trainUsers(d);
        result = act093(d, {
          me, cfg, canReview: (w) => canReview(me, w),
          view: (w) => studentView(d, w, now),
          inMatrix: (w) => matrixPeople(d, all).some((x) => x.name === w && !x.disabled && !x.deleted),
          draft: draftFor,
        }, op, b, now);
        break;
      }
      if (op === 'caseSeen') {   // REQ-100:本人打开了自己的成长档案 →「已打分」那一行记成看过了。只动自己的,谁都可以调
        result = { seen: markSeen100(d, me.name, now) };
        break;
      }
      if (OPS_094.has(op)) {   // REQ-094:每关并排的管理模块 / 1 对 1 提问 / 案例、晋级路线每级 4 段说明。只有 PD / BD;不 reconcile:只是说明文字,不改过关、级别
        result = act094(d, { me, bizKeys: allBizKeys(cfg), modIds: cfg.mods.map((m) => m.id), posKeys: getPositions(d).map((p) => p.key) }, op, b, now);
        break;
      }
      if (OPS_095.has(op)) {   // REQ-095:管理行为五项评分、补训对应表、确认 / 关掉补训。不 reconcile:这些都不改过关、级别
        result = act095(d, ctx095(d, me, cfg, now), op, b, now);
        break;
      }
      if (OPS_107.has(op)) {   // REQ-107:工程师的成长路径(自评、提交、签核、测验、定级、转正、路径设置)。不 reconcile:不碰 PM 的过关和级别
        result = act107(d, {
          me, canReview: (w) => canReview(me, w),
          draft: (w, weeks) => draftFor(w, { mods: [], skills: [], weeks }, { zh: '工程师入职定级', en: 'From the engineer placement' }),
          e0Miss: (w) => {
            const pv = placeViews(d, cfg, readCases(d, cfg.mods.map((m) => m.id)), viewOf(d, w, now, cfg), false).find((x) => x.kind === 'eng');
            return pv && pv.status === 'open' ? pv.missing.filter((k) => k === 'probe' || k === 'case').map((k) => E0_EXTRA[k as 'probe' | 'case']) : [];
          },
        }, op, b, now);
        break;
      }
      if (OPS_108.has(op)) {   // REQ-108:勾选表(只有 PD / BD)。不 reconcile:只改「工程师要不要做」,不碰任何人的过关和级别
        result = act108(d, me, cfg, op, b, now);
        break;
      }
      if (!OPS_068.has(op)) throw bad('不认识的操作', 'Unknown action');
      result = act068(d, me, cfg, op, b, now, touched);   // REQ-068:必修模块、出关考核、试用期
  }
  for (const n of touched) reconcile(d, n, me.name, now);
  return { ok: true, result };
}

/* ── 测验:学员拿题(不带答案)/ 维护的人拿全量、保存 ── */
function quizStep(cfg: TrainConfig, key: string) {
  const parts = key.split('.');
  const [track, sid, stepId] = parts.length === 2 ? ['main', parts[0], parts[1]] : [parts[0], parts[1], parts[2]];
  const stages = track === 'main' ? cfg.main : cfg.biz[track];
  const st = stages?.find((x) => x.id === sid)?.gate.find((x) => x.id === stepId && x.kind === 'quiz');
  return st || null;
}
export function quizForLearner(user: Pick<User, 'name' | 'role'>, key: string, now = Date.now()) {
  const d = getDb();
  if (isEngBank(key)) return engQuizFor(d, user.name, key);   // REQ-107:工程师题库(技术摸底、产品基础、转正笔试)
  const v = viewOf(d, user.name, now);
  /* REQ-093:入职定级第 2 步的摸底测验 —— 用关 1 的同一份题库,关 1 没解锁也能考(只考一次、不设通过线) */
  if (key === PROBE_KEY) { const cfg = getConfig(d); return { ...probeQuestions(d, cfg, readCases(d), v), passScore: null }; }
  const c = canAct(v, key);
  if (!c.ok) throw new TrainError(c.why, 409);
  if (c.step!.def.kind !== 'quiz') throw bad('这一步不是测验', 'This step is not a quiz');
  const q = getQuiz(d, key);
  return { questions: q.questions.map((x) => ({ ...x, answer: [] as string[] })), passScore: q.passScore ?? c.step!.def.passScore ?? getConfig(d).pass.quiz };
}
export function quizForMaintainer(user: Pick<User, 'name' | 'role'>, key: string, now = Date.now()) {
  const d = getDb();
  const me = meOf(d, user);
  if (!canMaintainQuiz(me)) throw deny('只有 PD / BD 可以看和维护题库', 'Only PD / BD can view and maintain the question banks');
  const cfg = getConfig(d);
  const myView = viewOf(d, me.name, now, cfg);
  /* REQ-068:自己还在新人期(还要考综合笔试)的人,题库的答案都不给看 */
  if (myView.exit?.status === 'novice') throw deny('你还在新人期,要考综合笔试,不能看题库的答案', 'You are still in the induction and will sit the written exam, so you cannot see the answers');
  if (key === G_BANK_KEY) {   // 通用规则题库:只用于出关考核的综合笔试
    return { key, step: { id: 'G', kind: 'quiz' as const, zh: '通用规则题库(综合笔试用)', en: 'General rules bank (written exam)' }, ...getQuiz(d, key), defaultPass: cfg.exit.exam.pass };
  }
  /* REQ-107:工程师题库 —— 技术摸底一份、每个技术方向一份产品基础、转正笔试一份(方向现算:REQ-106 加一个方向,这里就多一份空的) */
  if (isEngBank(key)) {
    const bk = engBankRefs(d).find((x) => x.key === key);
    if (!bk) throw bad('没有这份测验', 'No such quiz');
    const ep = readEngPath(d).pass;
    return { key, step: { id: key, kind: 'quiz' as const, zh: bk.zh, en: bk.en }, ...getQuiz(d, key), defaultPass: key === ENG_BANK_EXAM ? ep.exam : key === ENG_BANK_PLACE ? null : ep.quiz };
  }
  const st = quizStep(cfg, key);
  if (!st) throw bad('没有这份测验', 'No such quiz');
  /* 自己还要考这一份的(新人期里还没过),不给答案 */
  const mine = stepOf(myView, key);
  if (mine && mine.state !== 'passed') throw deny('这份测验你自己还要考,不能看答案', 'You still have to take this quiz, so you cannot see the answers');
  return { key, step: st, ...getQuiz(d, key), defaultPass: st.passScore ?? cfg.pass.quiz };
}
export function saveQuizAs(user: Pick<User, 'name' | 'role'>, key: string, body: { questions?: unknown; passScore?: unknown }, now = Date.now()) {
  const d = getDb();
  quizForMaintainer(user, key, now);   // 同样的权限
  const me = meOf(d, user);
  const questions = cleanLegacy({ title: 'x', quiz: body.questions }).quiz as QuizQuestion[];
  for (const [i, q] of questions.entries()) {
    if (!q.q) throw bad(`第 ${i + 1} 题还没写题干`, `Question ${i + 1} has no text`);
    if (q.options.length < 2) throw bad(`第 ${i + 1} 题至少要有两个选项`, `Question ${i + 1} needs at least two options`);
    if (!q.answer.length) throw bad(`第 ${i + 1} 题还没标正确答案`, `Question ${i + 1} has no correct answer`);
  }
  const cur = getQuiz(d, key);
  let pass = cur.passScore;
  if (body.passScore !== undefined) {
    if (!me.admin) { if ((body.passScore ?? null) !== cur.passScore) throw deny('及格线只有 PD / BD 能改', 'Only PD / BD can change the pass mark'); }
    else pass = body.passScore === null || body.passScore === '' ? null : Math.max(0, Math.min(100, Math.round(Number(body.passScore))));
  }
  saveQuiz(d, key, questions, pass, me.name, now);
  return getQuiz(d, key);
}

/* 给项目列表用:这个人在哪些业务上的级别(派项目检查用,不往页面发) */
export const levelsFor = (name: string) => levelsOf(getDb(), name);
export const bizOf = bizOfSvc;
export type { Assess };
