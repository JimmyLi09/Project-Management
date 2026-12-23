/* ===== REQ-068 · 新人培训:必修模块、出关考核、试用期 —— 操作(权限在这里判)=====
   由 server/train062.ts 的 act() 转过来(同一个 POST /api/train)。
   权限:
   - 必修模块打分、现场任务勾选:PD / BD;带教人只对自己带的人
   - 开始 / 提交综合笔试、约综合案例演练 / 实战复盘:学员自己,而且 4 条前置条件齐了(不齐 409)
   - 综合案例演练打分:评审名单里的人(名单空 = PD / BD);每人只能打一次,都打完才出结果
   - 实战复盘打分:评审名单里的人(名单空 = 学员的带教人或 PD / BD)
   - 延长 / 结束试用、导入题库、改模块 / 出关考核 / 名单的设置:PD / BD
   其他人 403。 */
import type Database from 'better-sqlite3';
import { addAssess, addExam, addPanel, finishAssess, finishExam, getAssess, getExam, getProbation, getQuiz, listExams, listPanel, saveQuiz, setProbation, trainUser, trainUsers, viewOf, type ExamQ } from './trainStore';
import { TrainError, bad, deny, locked } from './trainErr';
import { rubricResult, type TrainConfig } from '@/lib/train';
import { BANK_SETS, CASE_KEY, EXAM_KEY, MOD_KEY, RETRO_KEY, bankKeyOf, biJoin, caseReviewers, drawExam, panelResult, retroResult, retroReviewers, type Reviewer } from '@/lib/train068';
import { BANK068 } from '@/lib/train068bank';
import { grade, type QuizQuestion } from '@/lib/training';

type Db = Database.Database;
type Body = Record<string, unknown>;
interface MeLite { name: string; admin: boolean; mentees: string[] }
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const GRACE = 60_000;   // 交卷晚 1 分钟以内不算超时(网络、点按钮的时间)
export const OPS_068 = new Set(['moduleScore', 'examStart', 'examSubmit', 'exitBook', 'exitScore', 'probExtend', 'probEnd', 'importBank']);

export const reviewerUsers = (d: Db): Reviewer[] => trainUsers(d).map((u) => ({ name: u.name, admin: u.role === 'director' || u.role === 'bd', active: !u.disabled && !u.deleted }));
const canReview = (me: MeLite, who: string) => me.admin || me.mentees.includes(who);

function parseScores(raw: unknown, n: number): { s: number; c: string }[] {
  const arr = (Array.isArray(raw) ? raw : []).slice(0, 20).map((x) => ({ s: Math.round(Number((x as { s?: unknown })?.s)), c: s((x as { c?: unknown })?.c, 500) }));
  if (arr.length !== n || arr.some((x) => !(x.s >= 1 && x.s <= 5))) throw bad(`${n} 项都要打 1 – 5 分`, `Score all ${n} items from 1 to 5`);
  return arr;
}
export const bankToQuiz = (set: string): QuizQuestion[] => (BANK068[set] || []).map((q) => ({
  id: q.id, kind: 'single', q: biJoin(q.zh, q.en), options: q.opts.map((o) => ({ key: o.k, text: biJoin(o.zh, o.en) })), answer: [q.a],
}));
const forLearner = (qs: ExamQ[]) => qs.map((q) => ({ id: q.id, set: q.set, kind: q.kind, q: q.q, options: q.options, answer: [] as string[] }));

/* 没交卷、时间已过的笔试:记成没通过(每次都留记录) */
export function sweepExams(d: Db, user: string, now: number) {
  for (const e of listExams(d, user)) {
    if (e.doneAt != null || now <= e.dueAt + GRACE) continue;
    d.transaction(() => {
      finishExam(d, e.id, { right: 0, score: 0, passed: false, late: true, at: now });
      addAssess(d, { user, key: EXAM_KEY, kind: 'exam', status: 'failed', score: 0, note: 'timeout', by: user, at: e.startedAt, doneAt: now, doneBy: user });   // note:timeout = 超时未交卷
    })();
  }
}

export function act068(d: Db, me: MeLite, cfg: TrainConfig, op: string, b: Body, now: number, touched: Set<string>): unknown {
  const needAdmin = () => { if (!me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };
  switch (op) {
    /* —— 带教人 / PD / BD:必修模块按评分表打分 —— */
    case 'moduleScore': {
      const who = s(b.user, 60), mid = s(b.module, 20);
      if (!canReview(me, who)) throw deny('只能评估自己带的人', 'You can only assess people you mentor');
      const m = cfg.modules.find((x) => x.id === mid);
      if (!m) throw bad('没有这个模块', 'No such module');
      if (!trainUser(d, who)) throw bad('没有这个人', 'No such user');
      const x = viewOf(d, who, now, cfg).exit;
      /* REQ-091:实操任务现在挂在管理模块下面 —— 不在新人期、但开了那个模块的人也可以打分(原来能打的照样能打) */
      const hasMod = !!x && x.mods.some((y) => y.task === mid && y.on && !y.off && !!y.opened);
      if (!x || (x.status !== 'novice' && !hasMod)) throw locked('这个人不在新人期', 'This person is not in the induction');
      if (x.modules.find((y) => y.id === mid)?.state === 'passed') throw bad('这个模块已经通过了', 'This module is already passed');
      const scores = parseScores(b.scores, m.rubric.items.length);
      const r = rubricResult(scores.map((y) => y.s), cfg.pass);
      addAssess(d, { user: who, key: MOD_KEY(mid), kind: 'module', status: r.passed ? 'passed' : 'failed', scores, comment: s(b.comment, 2000), by: me.name, at: now, doneAt: now, doneBy: me.name });
      touched.add(who);
      return r;
    }

    /* —— 学员:综合笔试 —— */
    case 'examStart': {
      sweepExams(d, me.name, now);
      const x = viewOf(d, me.name, now, cfg).exit;
      if (!x || x.status === 'none') throw locked('你不在新人期', 'You are not in the induction');
      if (x.exam.state === 'passed') throw bad('综合笔试已经通过了', 'The written exam is already passed');
      if (!x.unlocked) throw locked('出关考核还没解锁:前置条件没有齐', 'The exit assessment is still locked: the prerequisites are not all met');
      const ex = cfg.exit.exam;
      let e = x.exam.running ? getExam(d, x.exam.running.id) : undefined;
      if (!e) {
        if (x.exam.short.length) throw bad(`题库不够,还不能开考(${x.exam.short.join('、')})。请 PD / BD 在「路径与评分表」里导入或补题`, `The question bank is too small to start (${x.exam.short.join(', ')}). Ask PD / BD to import or add questions`);
        const bank: Record<string, QuizQuestion[]> = Object.fromEntries(BANK_SETS.map((set) => [set, getQuiz(d, bankKeyOf(set)).questions]));
        const picks = drawExam(bank, ex);
        const qs: ExamQ[] = picks.map((p) => { const q = bank[p.set].find((y) => y.id === p.id)!; return { ...q, id: `${p.set}:${q.id}`, set: p.set }; });
        e = getExam(d, addExam(d, me.name, qs, now, now + ex.minutes * 60_000));
      }
      return { id: e!.id, now, startedAt: e!.startedAt, dueAt: e!.dueAt, minutes: ex.minutes, passScore: ex.pass, questions: forLearner(e!.qs) };
    }
    case 'examSubmit': {
      const e = getExam(d, Number(b.id));
      if (!e || e.user !== me.name) throw bad('找不到这次笔试', 'Exam attempt not found');
      if (e.doneAt != null) throw bad('这次已经交卷了', 'This attempt is already submitted');
      const g = grade(e.qs, (b.answers || {}) as Record<string, string[]>);
      const late = now > e.dueAt + GRACE;
      const passed = !late && g.score >= cfg.exit.exam.pass;
      d.transaction(() => {
        finishExam(d, e.id, { right: g.right, score: g.score, passed, late, at: now });
        addAssess(d, { user: me.name, key: EXAM_KEY, kind: 'exam', status: passed ? 'passed' : 'failed', score: g.score,
          note: `${g.right}/${g.total}${late ? ';late' : ''}`, by: me.name, at: e.startedAt, doneAt: now, doneBy: me.name });   // note:答对 / 总数;late = 超时交卷不计通过(页面按语言显示)
      })();
      touched.add(me.name);
      return { score: g.score, right: g.right, total: g.total, passed, late, passScore: cfg.exit.exam.pass };
    }

    /* —— 学员:约综合案例演练 / 实战复盘 —— */
    case 'exitBook': {
      const item = b.item === 'case' ? 'case' : b.item === 'retro' ? 'retro' : '';
      if (!item) throw bad('不认识的考核项', 'Unknown assessment item');
      const x = viewOf(d, me.name, now, cfg).exit;
      if (!x || x.status === 'none') throw locked('你不在新人期', 'You are not in the induction');
      const it = item === 'case' ? x.caseItem : x.retro;
      if (it.state === 'passed') throw bad('这一项已经通过了', 'Already passed');
      if (!x.unlocked) throw locked('出关考核还没解锁:前置条件没有齐', 'The exit assessment is still locked: the prerequisites are not all met');
      if (it.state === 'booked') throw bad('已经约了,等评审打分', 'Already booked — waiting for the score');
      addAssess(d, { user: me.name, key: item === 'case' ? CASE_KEY : RETRO_KEY, kind: item, status: 'booked', note: s(b.note, 1000), by: me.name, at: now });
      return null;
    }

    /* —— 评审:打分 —— */
    case 'exitScore': {
      const a = getAssess(d, Number(b.id));
      if (!a || (a.kind !== 'case' && a.kind !== 'retro')) throw bad('找不到这次考核', 'Assessment not found');
      if (a.status !== 'booked') throw bad('这次已经出结果了', 'This assessment already has a result');
      const users = reviewerUsers(d);
      if (a.kind === 'case') {
        const rv = caseReviewers(cfg, users, a.user);
        if (!rv.names.includes(me.name)) throw deny('你不是综合案例演练的评审', 'You are not an assessor for the integrated case');
        const panel = listPanel(d, [a.id]);
        if (panel.some((p) => p.reviewer === me.name)) throw bad('你已经打过分了,等其他评审', 'You have already scored — waiting for the other assessor(s)');
        const scores = parseScores(b.scores, cfg.exit.case.rubric.items.length);
        const comment = s(b.comment, 2000);
        addPanel(d, a.id, me.name, scores, comment, now);
        const all = [...panel, { assess: a.id, reviewer: me.name, scores, comment, at: now }];
        const done = rv.mode === 'all' ? rv.names.every((n) => all.some((p) => p.reviewer === n)) : all.length >= rv.need;
        if (!done) return { done: false, scored: all.map((p) => p.reviewer) };
        const r = panelResult(all.map((p) => p.scores.map((y) => y.s)), cfg.pass);
        finishAssess(d, a.id, { status: r.passed ? 'passed' : 'failed', scores: r.items.map((v) => ({ s: v, c: '' })),
          comment: all.filter((p) => p.comment).map((p) => `${p.reviewer}:${p.comment}`).join(' | '), by: all.map((p) => p.reviewer).join(' + '), at: now });
        touched.add(a.user);
        return { done: true, ...r };
      }
      const mentor = trainUser(d, a.user)?.mentor || '';
      if (!retroReviewers(cfg, users, a.user, mentor).includes(me.name)) throw deny('你不是实战复盘的评审', 'You are not an assessor for the retrospective');
      const scores = parseScores(b.scores, cfg.exit.retro.rubric.items.length);
      const r = retroResult(scores.map((y) => y.s), cfg.exit.retro.avg);
      finishAssess(d, a.id, { status: r.passed ? 'passed' : 'failed', scores, comment: s(b.comment, 2000), by: me.name, at: now });
      touched.add(a.user);
      return { done: true, ...r };
    }

    /* —— PD / BD:第 N 周还没出关 → 延长 / 结束试用 —— */
    case 'probExtend': {
      needAdmin();
      const who = s(b.user, 60), day = s(b.until, 10);
      const u = trainUser(d, who);
      if (!u || u.noviceStart == null) throw bad('这个人不在新人期', 'This person is not in the induction');
      if (getProbation(d, who)?.status === 'confirmed') throw bad('已经转正了', 'Already confirmed');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw bad('请选延长到哪一天', 'Choose the date to extend to');
      const until = new Date(`${day}T23:59:59`).getTime();
      if (!(until > now)) throw bad('延长到的日期要在今天之后', 'The new date must be after today');
      setProbation(d, who, { status: 'extended', by: me.name, at: now, until, note: s(b.note, 1000) });
      return null;
    }
    case 'probEnd': {
      needAdmin();
      const who = s(b.user, 60), note = s(b.note, 1000);
      const u = trainUser(d, who);
      if (!u || u.noviceStart == null) throw bad('这个人不在新人期', 'This person is not in the induction');
      const cur = getProbation(d, who)?.status;
      if (cur === 'confirmed') throw bad('已经转正了', 'Already confirmed');
      if (cur === 'ended') throw bad('已经结束试用了', 'The probation has already ended');
      if (!note) throw bad('结束试用要写原因', 'A reason is required to end the probation');
      setProbation(d, who, { status: 'ended', by: me.name, at: now, note });
      return null;
    }

    /* —— PD / BD:导入题库(68 题)。已经有题的那一份不动 —— */
    case 'importBank': {
      needAdmin();
      const imported: string[] = [], skipped: string[] = [];
      d.transaction(() => {
        for (const set of BANK_SETS) {
          const key = bankKeyOf(set), cur = getQuiz(d, key);
          if (cur.questions.length) { skipped.push(set); continue; }
          saveQuiz(d, key, bankToQuiz(set), cur.passScore, me.name, now);
          imported.push(set);
        }
      })();
      return { imported, skipped };
    }
    default:
      throw new TrainError('不认识的操作 / Unknown action', 400);
  }
}
