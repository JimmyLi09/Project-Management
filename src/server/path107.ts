/* ===== REQ-107 · 工程师的成长路径、题库、转正 —— 库、权限、操作 =====
   只加 3 张表(只用传进来的库,不 import db.ts):
   - ep_place  定级结果(起步级别、先学哪几个方向、学习期、定级时直接给的级别、谁、哪天、排出来的计划草稿);一个人最新的一行算数
   - ep_dirs   这个人选的方向(定级时选的 src = place;后来「加开一个方向」src = add)
   - ep_rec    每一步的记录:自评 self / 读完 mark / 签核 sign / 提交和签核 task / 测验 quiz / 跳过或算通过 waive。每次都留一行
   配置:tr_config.engpath(PD / BD 改过才有这一行;没有 = 出厂的附录 D)。题库:tr_quiz 里 key 以 eng. 开头的那几份(REQ-084 的上传照用)。
   **PM 路径的表一行不动**:工程师线上的人只是不显示、不再要求 PM 的关卡和出关考核(shape107);改回 PM 线就按原来的进度接着走。
   权限:
   - 学员本人(在工程师路径上、还在新人期):自评、读完、提交、考试;
   - 带教人(只对自己带的人)、PD / BD:面谈签核、AV 平台签核、三样和独立出方案的签核 / 退回、填定级结果、加开方向;
   - 只有 PD / BD(含 FW):跳过技术摸底、题库空时「算通过」、转正的 PD 面谈、改「工程师路径」、维护工程师题库。
   其他人 403;别人的路径接口不下发。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { getPositions, getProbation, getQuiz, kbTitles, pmViewOf, quizInfo, setPmLevel, setProbation, trainUser, trainUsers } from './trainStore';
import { TrainError, bad, deny, locked } from './trainErr';
import { engLevelsOf, readDirs, setEngLevel } from './eng106';
import { isEngLevel, lineOf, posName } from '@/lib/pos085';
import { DAY, bizLabel, stageNo, type PersonView } from '@/lib/train';
import { activeDirs, dirLabel, type EngDir } from '@/lib/eng106';
import { grade } from '@/lib/training';
import { openExitItems } from '@/lib/train068';
import { PICK_EXIT, pickMod, pickRows, type PickItem, type PickPlace } from '@/lib/picks108';
import {
  DEFAULT_ENG_PATH, ENG_BANK_EXAM, ENG_BANK_PLACE, ENG_PATH_KEY, E_ASSIST, E_AWARE, E_DIRS, E_INDEP, E_PLACE_MAX, E_SELF_MAX, E_START_KEYS, E_TASKS, E_WEEKS,
  cleanEngPath, eDirUsed, eDone, eStageName, eStep, engBanks, engDirBank, engQueue, engView, isDefaultEngPath, isEngBank, normEngPath,
  type EPlace, type ERec, type EStatus, type EStepView, type EngData, type EngPathCfg, type EngView, type PmHist,
  type EngBundle,
} from '@/lib/path107';
export { TrainError as PathError };

type Db = Database.Database;
type Body = Record<string, unknown>;
/* REQ-108:viewOf 传进来的「PD 勾了哪些 PM 内容」—— 清单、开着的、勾了的 PM 的关(已经算好)、关 E0 里那两步现在的样子(给「定完级没有」就算得出) */
export interface Picked108 { items: PickItem[]; on: Set<string>; stages: PersonView['stages']; e0: (closed: boolean) => PickPlace }
export const TABLES_107 = ['ep_place', 'ep_dirs', 'ep_rec'] as const;
export const MIG_107 = 'mig.req107';

export function ensure107(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS ep_place (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, level TEXT NOT NULL, dirs TEXT NOT NULL DEFAULT '[]', weeks INTEGER NOT NULL DEFAULT 8,
      levels TEXT NOT NULL DEFAULT '{}', comment TEXT NOT NULL DEFAULT '', plan INTEGER, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ep_place_user ON ep_place(user);
    CREATE TABLE IF NOT EXISTS ep_dirs (user TEXT NOT NULL, dir TEXT NOT NULL, src TEXT NOT NULL DEFAULT 'place', by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (user, dir));
    CREATE TABLE IF NOT EXISTS ep_rec (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, score INTEGER,
      note TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '', path TEXT NOT NULL DEFAULT '', comment TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '',
      at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', done_at INTEGER, done_by TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS ep_rec_user ON ep_rec(user, key);
  `);
}

const parse = <T,>(v: string | null | undefined, dflt: T): T => { try { return v ? (JSON.parse(v) as T) : dflt; } catch { return dflt; } };
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const cfgRow = (d: Db) => (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(ENG_PATH_KEY) as { value: string } | undefined)?.value ?? null;

/* ── 配置 ── */
export const readEngPath = (d: Db): EngPathCfg => normEngPath(parse<unknown>(cfgRow(d), null));
/* 和出厂的一样 = 不留这一行,和没改过一样 */
function writeEngPath(d: Db, cfg: EngPathCfg, by: string, now: number) {
  if (isDefaultEngPath(cfg)) { d.prepare('DELETE FROM tr_config WHERE key = ?').run(ENG_PATH_KEY); return; }
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(ENG_PATH_KEY, JSON.stringify(cfg), now, by);
}
export const engBankRefs = (d: Db) => engBanks(readDirs(d));

/* ── 一个人的工程师路径 ── */
export const onEngLine = (d: Db, user: string) => isEngLevel(getPositions(d), trainUser(d, user)?.pmLevel);
const rowToRec = (r: Record<string, unknown>): ERec => ({
  id: r.id as number, user: r.user as string, key: r.key as string, kind: r.kind as string, status: r.status as string, score: (r.score as number | null) ?? null,
  note: (r.note as string) || '', project: (r.project as string) || '', path: (r.path as string) || '', comment: (r.comment as string) || '', data: parse<unknown>(r.data as string, null),
  at: r.at as number, by: (r.by as string) || '', doneAt: (r.done_at as number | null) ?? null, doneBy: (r.done_by as string) || '',
});
export function placeOf107(d: Db, user: string): EPlace | null {
  const r = d.prepare('SELECT * FROM ep_place WHERE user = ? ORDER BY id DESC LIMIT 1').get(user) as { level: string; dirs: string; weeks: number; levels: string; comment: string; plan: number | null; by: string; at: number } | undefined;
  return r ? { level: r.level, dirs: parse<string[]>(r.dirs, []), weeks: r.weeks, levels: parse<Record<string, number>>(r.levels, {}), comment: r.comment || '', by: r.by || '', at: r.at, plan: r.plan ?? null } : null;
}
function engData(d: Db, user: string, cfg: EngPathCfg, dirs: EngDir[]): EngData | null {
  const u = trainUser(d, user);
  if (!u) return null;
  const prob = getProbation(d, user);
  const status: EStatus = u.noviceStart == null ? 'none' : prob?.status === 'confirmed' ? 'confirmed' : prob?.status === 'ended' ? 'ended' : 'novice';
  const qi = quizInfo(d);
  const ids = new Set(Object.values(cfg.docs).flat());
  const tt = ids.size ? kbTitles(d) : {};
  return {
    user, mentor: u.mentor, noviceStart: u.noviceStart, status,
    place: placeOf107(d, user),
    dirs: (d.prepare('SELECT dir FROM ep_dirs WHERE user = ? ORDER BY at, rowid').all(user) as { dir: string }[]).map((r) => r.dir),
    recs: (d.prepare('SELECT * FROM ep_rec WHERE user = ? ORDER BY at, id').all(user) as Record<string, unknown>[]).map(rowToRec),
    levels: engLevelsOf(d, user),
    bank: Object.fromEntries(engBanks(dirs).map((b) => [b.key, { n: qi[b.key]?.n || 0, pass: qi[b.key]?.passScore ?? null }])),
    titles: Object.fromEntries([...ids].filter((id) => tt[id] != null).map((id) => [id, tt[id]])),
  };
}
/* 在工程师线上、有新人期的人才有这条路径。已转正 / 试用结束的:在这条路径上留过记录才显示(只读);没留过 = 没有 */
export function engViewOf(d: Db, user: string, cfg: EngPathCfg = readEngPath(d), dirs: EngDir[] = readDirs(d)): EngView | null {
  if (!onEngLine(d, user)) return null;
  const data = engData(d, user, cfg, dirs);
  if (!data || data.noviceStart == null) return null;
  if (data.status !== 'novice' && !data.place && !data.recs.length) return null;
  return engView(cfg, dirs, data);
}

/* viewOf 的最后一步:工程师线上的人 —— PM 的关卡、业务路径、出关考核、新人必修的管理模块都不再显示、不再要求
   (PD / BD 单独给他开的管理模块、补训、额外内容照旧);学习期:有定稿的计划按计划,没有就按定级时选的周数。
   库里的 PM 记录一行不动,pmViewOf 还是算得出原来的进度(「PM 路径上的历史记录」用;改回 PM 线就是它)。 */
export function shape107(d: Db, v: PersonView, now: number, pk?: Picked108): PersonView {
  if (!onEngLine(d, v.user)) return v;
  const eng = engViewOf(d, v.user);
  const x = v.exit;
  /* REQ-108:PD 在勾选表里勾的 PM 内容 —— 勾了的 PM 的关放回 stages(不看 PM 的前一关、不催);勾了的管理模块算开给他;
     勾了「PM 的出关考核」→ 新人期里三项开出来(不替代工程师自己的转正:allPassed 一直是 false)。没传 pk = 一项都没勾 */
  const on = pk?.on || new Set<string>();
  const stages = pk?.stages || [];
  /* 关 E0 里那两步:不在新人期、或者定级结果已经填了 = 不再加新的(做过的照样显示) */
  const e0 = pk ? pk.e0(!eng || !eng.live || !!eng.place) : null;
  const picks = (xv: PersonView['exit']) => (pk && e0 ? { picks: { rows: pickRows(pk.items, on, { stages, exit: xv }, e0), e0 } } : {});
  if (!x) return { ...v, line: 'eng', stages, tracks: [], rotation: [], eng, ...picks(undefined) };
  /* 没勾、也没有单独开给他(REQ-091「开模块」)的模块:不显示、不要求 —— 做过的记录不删,在成长档案的「评估记录」里(文档 2.3) */
  const mods = x.mods.map((m) => (on.has(pickMod(m.id)) && !m.off ? { ...m, required: false, on: true, picked: true }
    : !m.opened ? { ...m, required: false, on: false } : { ...m, required: false }));
  const tasks = new Set(mods.filter((m) => m.on && m.task).map((m) => m.task));
  let { weeks, due, overdueDays } = x;
  if (!x.byPlan && eng?.place && v.noviceStart != null) {
    weeks = eng.place.weeks;
    due = x.extendedTo ?? v.noviceStart + weeks * 7 * DAY;
    overdueDays = x.status === 'novice' && now > due ? Math.floor((now - due) / DAY) + 1 : 0;
  }
  const exit: NonNullable<PersonView['exit']> = {
    ...x, weeks, due, overdueDays, rotation: [], modules: x.modules.filter((m) => tasks.has(m.id)), mods, waive: null, checks: [],
    ...(on.has(PICK_EXIT) ? openExitItems(x) : {
      unlocked: false,
      exam: { state: 'locked' as const, history: [], attempts: [], running: null, short: [] },
      caseItem: { state: 'locked' as const, history: [], booked: null, scored: [] },
      retro: { state: 'locked' as const, history: [], booked: null },
    }),
    allPassed: false,
  };
  return { ...v, line: 'eng', stages, tracks: [], rotation: [], eng, exit, ...picks(exit) };
}

/* ── 「PM 路径上的历史记录」:只读。PM 路径上一条记录都没有 = 不显示(null) ── */
export function pmHistory107(d: Db, user: string, now: number): PmHist | null {
  if (!onEngLine(d, user)) return null;
  const cnt = (t: string) => (d.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user = ?`).get(user) as { n: number }).n;
  const n = { marks: cnt('tr_marks'), assess: cnt('tr_assess'), passes: cnt('tr_passes'), tracks: cnt('tr_tracks') };
  const pl = d.prepare('SELECT bizs, comment, at, by FROM tr_placement WHERE user = ?').get(user) as { bizs: string; comment: string; at: number; by: string } | undefined;
  if (!n.marks && !n.assess && !n.passes && !n.tracks && !pl) return null;
  const v = pmViewOf(d, user, now);
  const touched = (st: { state: string; history: unknown[] }) => st.history.length > 0 || !['todo', 'empty', 'noquiz'].includes(st.state);
  return {
    stages: v.stages.filter((sg) => sg.status !== 'locked' || [...sg.steps, ...sg.gate].some(touched)).map((sg) => ({
      key: sg.key, no: stageNo(sg.sid), biz: sg.track === 'main' ? '' : sg.track,
      zh: sg.track === 'main' ? sg.def.zh : bizLabel(sg.track, 'zh'), en: sg.track === 'main' ? sg.def.en || sg.def.zh : bizLabel(sg.track, 'en'),
      status: sg.status, at: sg.passedAt,
      steps: [...sg.steps, ...sg.gate].map((st) => {
        const l = st.history[st.history.length - 1];
        return { zh: st.def.zh, en: st.def.en || st.def.zh, state: st.state, n: st.history.length, last: l ? { status: l.status, score: l.score, at: l.doneAt ?? l.at, by: l.doneBy || l.by, comment: l.comment, note: l.note } : null };
      }),
    })),
    place: pl ? { at: pl.at, by: pl.by || '', bizs: parse<string[]>(pl.bizs, []), comment: pl.comment || '' } : null,
    mods: (v.exit?.mods || []).filter((m) => m.history.length > 0 || !!m.opened).map((m) => ({ id: m.id, zh: m.zh, en: m.en || m.zh, state: m.state })),
    exit: v.exit && (v.exit.exam.history.length || v.exit.caseItem.history.length || v.exit.retro.history.length)
      ? { exam: v.exit.exam.state, caseItem: v.exit.caseItem.state, retro: v.exit.retro.state } : null,
    n,
  };
}

/* ── 学员拿题(不带答案)。key = 题库的 key ── */
const stepOfBank = (v: EngView, key: string): EStepView | null =>
  eStep(v, key === ENG_BANK_PLACE ? 'e0.test' : key === ENG_BANK_EXAM ? 'ex.exam' : `e1.quiz.${key.slice('eng.dir.'.length)}`)?.step || null;
function canTake(st: EStepView | null): EStepView {
  if (!st) throw bad('没有这份测验', 'No such quiz');
  if (st.state === 'locked') throw locked(st.kind === 'exam' ? '转正的前提还没满足' : '还没到这一步', st.kind === 'exam' ? 'The confirmation prerequisite is not met yet' : 'This step is not open yet');
  if (st.state === 'nobank') throw locked('题库还没有题', 'The question bank is empty');
  if (st.state === 'scored') throw bad('技术摸底已经考过了(只考一次)', 'The placement test has already been taken (once only)');
  if (st.state === 'waived') throw bad(st.kind === 'test' ? '这一步已经跳过了' : '这一步已经算通过了', st.kind === 'test' ? 'This step has been skipped' : 'This step has already been counted as passed');
  if (st.state === 'passed' || st.state === 'exempt') throw bad('已经通过了', 'Already passed');
  return st;
}
export function engQuizFor(d: Db, user: string, key: string) {
  if (!isEngBank(key)) throw bad('没有这份测验', 'No such quiz');
  const v = engViewOf(d, user);
  if (!v || !v.live) throw locked('你现在不在工程师的新人期里', 'You are not in the engineer induction');
  const st = canTake(stepOfBank(v, key));
  const q = getQuiz(d, st.bank);
  if (!q.questions.length) throw locked('题库还没有题', 'The question bank is empty');
  return { questions: q.questions.map((x) => ({ ...x, answer: [] as string[] })), passScore: st.pass };
}

/* ── 操作 ── */
export const OPS_107 = new Set(['engSelf', 'engMark', 'engSubmit', 'engQuiz', 'engSign', 'engReview', 'engSkip', 'engPlace', 'engAddDir', 'engDropDir', 'engCfg', 'engCfgReset']);
export interface Ctx107 {
  me: { name: string; admin: boolean };
  canReview: (who: string) => boolean;
  draft: (who: string, weeks: number) => number | null;   // 排一份个人计划草稿(REQ-092);已经有没结束的计划 = null
  /* REQ-108:PD 勾了「SOP 基础摸底测验」「管理案例题」时,关 E0 里多出来的这两步里还没完成(也没被跳过)的 */
  e0Miss?: (who: string) => { zh: string; en: string }[];
}
export const startLevels = (d: Db) => {
  const list = getPositions(d).filter((p) => lineOf(getPositions(d), p.key) === 'eng');
  const hit = E_START_KEYS.map((k) => list.find((p) => p.key === k)).filter((p): p is NonNullable<typeof p> => !!p);   // Junior Engineer 在前
  return (hit.length ? hit : list).map((p) => ({ key: p.key, name: p.name }));
};
const addRec = (d: Db, o: { user: string; key: string; kind: string; status: string; score?: number | null; note?: string; project?: string; path?: string; comment?: string; data?: unknown; at: number; by: string; done?: boolean }) =>
  Number(d.prepare('INSERT INTO ep_rec (user, key, kind, status, score, note, project, path, comment, data, at, by, done_at, done_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(o.user, o.key, o.kind, o.status, o.score ?? null, o.note || '', o.project || '', o.path || '', o.comment || '', o.data === undefined ? '' : JSON.stringify(o.data), o.at, o.by, o.done ? o.at : null, o.done ? o.by : '').lastInsertRowid);

/* 两项都通过(笔试通过或算通过 + PD 面谈通过)、前提满足 → 已转正。职位级别不动(定级时已经设成选的那一级;PD / BD 之后改过就按改的) */
function tryConfirm(d: Db, user: string, by: string, now: number): boolean {
  const v = engViewOf(d, user);
  if (!v || !v.live || !v.pre.met) return false;
  const ex = v.stages.find((x) => x.id === 'ex')!;
  if (!ex.list.every((st) => eDone(st.state))) return false;
  const lv = trainUser(d, user)?.pmLevel || '';
  setProbation(d, user, { status: 'confirmed', by, at: now, note: `工程师转正:技术笔试、PD 面谈都通过(职位级别 ${posName(getPositions(d), lv) || lv})` });
  return true;
}

export function act107(d: Db, c: Ctx107, op: string, b: Body, now: number): unknown {
  const me = c.me.name;
  const needAdmin = () => { if (!c.me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };
  const dirs = readDirs(d);
  const dn = (k: string) => ({ zh: dirLabel(dirs, k, 'zh'), en: dirLabel(dirs, k, 'en') });
  /* 学员本人:要在工程师路径上、还在新人期 */
  const mine = (): EngView => {
    const v = engViewOf(d, me);
    if (!v) throw deny('你不在工程师的成长路径上', 'You are not on the engineer path');
    if (!v.live) throw locked('你已经不在新人期了,这条路径只读', 'You are no longer in the induction; this path is read-only');
    return v;
  };
  /* 带教人 / PD / BD 对某个人:先查权限(403),再查这个人在不在路径上 */
  const theirs = (who: string, adminOnly = false): EngView => {
    if (adminOnly) needAdmin();
    else if (!c.canReview(who) || who === me) throw deny('只能签核自己带的人', 'You can only sign off people you mentor');
    const v = engViewOf(d, who);
    if (!v) throw bad('这个人不在工程师的成长路径上', 'This person is not on the engineer path');
    if (!v.live) throw locked('这个人已经不在新人期了,这条路径只读', 'This person is no longer in the induction; this path is read-only');
    return v;
  };
  const stepOf = (v: EngView, key: string) => { const x = eStep(v, key); if (!x) throw bad('没有这一步', 'No such step'); return x.step; };
  const raise = (who: string, dir: string, level: number, key: string, zh: string) =>
    setEngLevel(d, { user: who, dir, level, source: 'stage', reason: zh, ref: key, by: me, at: now, raiseOnly: true });

  if (op === 'engSelf') {
    const v = mine();
    if (v.place) throw bad('已经定过级了,自评不能再改', 'The placement is recorded; the self-assessment can no longer be changed');
    const inp = (b.levels && typeof b.levels === 'object' ? b.levels : {}) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const x of activeDirs(dirs)) {
      const n = Number(inp[x.key]);
      if (!Number.isInteger(n) || n < 0 || n > E_SELF_MAX) throw bad(`每个技术方向都要选(0 – ${E_SELF_MAX}):${x.zh}`, `Pick 0 – ${E_SELF_MAX} for every direction: ${x.en || x.zh}`);
      out[x.key] = n;
    }
    addRec(d, { user: me, key: 'e0.self', kind: 'self', status: 'done', data: out, note: s(b.note, 1000), at: now, by: me, done: true });
    return { ok: true };
  }
  if (op === 'engMark') {
    const v = mine();
    const st = stepOf(v, s(b.key, 60));
    if (st.kind !== 'docs') throw bad('这一步不是读文档', 'This step is not a reading step');
    if (st.state === 'locked') throw locked('还没到这一步', 'This step is not open yet');
    if (!st.docs.length) throw bad('这个方向还没有挂文档', 'No documents are linked to this direction yet');
    addRec(d, { user: me, key: st.key, kind: 'mark', status: b.done === false ? 'undone' : 'done', at: now, by: me, done: true });
    return { ok: true };
  }
  if (op === 'engSubmit') {
    const v = mine();
    const st = stepOf(v, s(b.key, 60));
    if (st.kind !== 'av' && st.kind !== 'task' && st.kind !== 'solo') throw bad('这一步不用提交', 'This step does not take a submission');
    if (st.state === 'locked') throw locked(st.kind === 'solo' ? '这个方向到了「可协助」才能交独立出方案' : '还没到这一步', st.kind === 'solo' ? 'You can submit this once the direction is at “Can assist”' : 'This step is not open yet');
    if (st.state === 'submitted') throw bad('已经交了,等带教人签核', 'Already submitted — waiting for the mentor');
    if (st.state !== 'todo' && st.state !== 'returned') throw bad('这一步已经通过了', 'This step is already passed');
    const note = s(b.note, 2000);
    if (st.kind !== 'av' && [...note].length < 2) throw bad('写一下说明(做了什么、文件在哪)', 'Add a note (what you did, where the files are)');
    return { id: addRec(d, { user: me, key: st.key, kind: 'task', status: 'submitted', note, project: s(b.project, 120), path: s(b.path, 300), at: now, by: me }) };
  }
  if (op === 'engQuiz') {
    const v = mine();
    const st = canTake(stepOf(v, s(b.key, 60)));
    if (st.kind !== 'test' && st.kind !== 'quiz' && st.kind !== 'exam') throw bad('这一步不是测验', 'This step is not a quiz');
    const q = getQuiz(d, st.bank);
    if (!q.questions.length) throw locked('题库还没有题', 'The question bank is empty');
    const inp = (b.answers && typeof b.answers === 'object' ? b.answers : {}) as Record<string, unknown>;
    const answers = Object.fromEntries(Object.entries(inp).map(([k, x]) => [k, (Array.isArray(x) ? x : []).map(String)]));
    const g = grade(q.questions, answers);
    const passed = st.kind === 'test' ? null : g.score >= (st.pass ?? 80);
    d.transaction(() => {
      addRec(d, { user: me, key: st.key, kind: 'quiz', status: passed == null ? 'scored' : passed ? 'passed' : 'failed', score: g.score, data: { right: g.right, total: g.total, pass: st.pass }, at: now, by: me, done: true });
      if (st.kind === 'quiz' && passed) raise(me, st.dir, E_AWARE, st.key, `关 E1 · 产品基础测验通过(${g.score} 分)`);
      if (st.kind === 'exam' && passed) tryConfirm(d, me, me, now);
    })();
    return { ...g, passed, passScore: st.pass };
  }
  if (op === 'engSign') {
    const who = s(b.user, 60), key = s(b.key, 60), comment = s(b.comment, 2000);
    if (key === 'ex.talk') {
      const v = theirs(who, true);
      const st = stepOf(v, key);
      if (st.state === 'locked') throw locked('转正的前提还没满足:至少 1 个方向「可独立」、另 1 个「可协助」', 'The prerequisite is not met: at least 1 direction “Independent” and another “Can assist”');
      if (st.state === 'passed') throw bad('PD 面谈已经签核过了', 'The PD interview is already signed off');
      if ([...comment].length < 2) throw bad('写一句结论', 'Write a one-line conclusion');
      const ok = b.ok !== false;
      let confirmed = false;
      d.transaction(() => {
        addRec(d, { user: who, key, kind: 'sign', status: ok ? 'passed' : 'failed', comment, at: now, by: me, done: true });
        if (ok) confirmed = tryConfirm(d, who, me, now);
      })();
      return { confirmed };
    }
    if (key !== 'e0.talk' && key !== 'e1.av') throw bad('这一步不是签核', 'This step is not a sign-off');
    const v = theirs(who);
    const st = stepOf(v, key);
    if (st.state === 'locked') throw locked('还没到这一步(先填定级结果)', 'This step is not open yet (record the placement first)');
    if (st.state === 'passed') throw bad('已经签核过了', 'Already signed off');
    const l = st.history[st.history.length - 1];
    if (l && l.status === 'submitted') d.prepare("UPDATE ep_rec SET status = 'passed', comment = ?, done_at = ?, done_by = ? WHERE id = ? AND status = 'submitted'").run(comment, now, me, l.id);
    else addRec(d, { user: who, key, kind: 'sign', status: 'passed', comment, at: now, by: me, done: true });
    return { ok: true };
  }
  if (op === 'engReview') {
    const r = d.prepare('SELECT * FROM ep_rec WHERE id = ?').get(Number(b.id)) as Record<string, unknown> | undefined;
    const rec = r ? rowToRec(r) : null;
    /* 先查权限:不是他带教人的人,连「有没有这一份」都不告诉 */
    if (!rec || !c.canReview(rec.user) || rec.user === me) throw deny('只能签核自己带的人', 'You can only sign off people you mentor');
    const v = theirs(rec.user);
    if (rec.kind !== 'task' || rec.status !== 'submitted') throw bad('这一份已经处理过了', 'This submission has already been handled');
    const st = stepOf(v, rec.key);
    const comment = s(b.comment, 2000);
    if (b.ok === false) {
      if ([...comment].length < 2) throw bad('写一下退回的原因', 'Give a reason for returning it');
      d.prepare("UPDATE ep_rec SET status = 'returned', comment = ?, done_at = ?, done_by = ? WHERE id = ? AND status = 'submitted'").run(comment, now, me, rec.id);
      return { ok: true };
    }
    if (st.kind === 'solo' && b.own !== true) throw bad('要勾「我只审、没有替他改」才能签核通过', 'Tick “I only reviewed it and did not correct it for them” to sign off');
    let raised = false;
    d.transaction(() => {
      d.prepare("UPDATE ep_rec SET status = 'passed', comment = ?, data = ?, done_at = ?, done_by = ? WHERE id = ? AND status = 'submitted'").run(comment, st.kind === 'solo' ? JSON.stringify({ own: true }) : '', now, me, rec.id);
      if (st.kind === 'solo') raised = raise(rec.user, st.dir, E_INDEP, st.key, '关 E3 · 独立出方案签核通过(带教人只审、没有替他改)');
      if (st.kind === 'task') {
        const after = engViewOf(d, rec.user)!;
        const dv = after.stages.find((x) => x.id === 'e2')!.dirs.find((x) => x.dir === st.dir);
        if (dv && dv.steps.every((x) => x.state === 'passed')) raised = raise(rec.user, st.dir, E_ASSIST, `e2.${st.dir}`, '关 E2 · 勘测清单、施工图纸、设备清单三样都签核了');
      }
    })();
    return { raised };
  }
  if (op === 'engSkip') {
    needAdmin();
    const who = s(b.user, 60), reason = s(b.reason, 500);
    const v = theirs(who, true);
    const st = stepOf(v, s(b.key, 60));
    if (st.kind !== 'test' && st.kind !== 'quiz' && st.kind !== 'exam') throw bad('这一步不能跳过', 'This step cannot be skipped');
    if ([...reason].length < 2) throw bad(st.kind === 'test' ? '跳过要写原因' : '算通过要写原因', st.kind === 'test' ? 'Give a reason for skipping' : 'Give a reason for counting it as passed');
    if (st.state === 'locked') throw locked('转正的前提还没满足', 'The confirmation prerequisite is not met yet');
    if (eDone(st.state)) throw bad(st.kind === 'test' ? '这一步已经做过或跳过了' : '这一步已经通过了', st.kind === 'test' ? 'This step is already done or skipped' : 'This step is already passed');
    /* 产品基础测验、转正笔试:只有题库是空的才能「算通过」;有题就让他考 */
    if (st.kind !== 'test' && st.state !== 'nobank') throw locked('题库里已经有题了,请让他考', 'The question bank has questions now — ask them to take it');
    let confirmed = false;
    d.transaction(() => {
      addRec(d, { user: who, key: st.key, kind: 'waive', status: 'waived', note: reason, at: now, by: me, done: true });
      if (st.kind === 'quiz') raise(who, st.dir, E_AWARE, st.key, `关 E1 · 产品基础测验算通过(题库还没有题):${reason}`);
      if (st.kind === 'exam') confirmed = tryConfirm(d, who, me, now);
    })();
    return { confirmed };
  }
  if (op === 'engPlace') {
    const who = s(b.user, 60);
    const v = theirs(who);
    if (v.place) throw bad('已经定过级了', 'The placement is already recorded');
    const ps = stepOf(v, 'e0.place');
    if (ps.state === 'locked') {
      const e0 = v.stages[0].list;
      const miss = e0.slice(0, 3).filter((x) => !eDone(x.state));
      const test = miss.find((x) => x.kind === 'test');
      if (test && miss.length === 1) throw locked('技术摸底还没做,也没有跳过(题库空或不需要时 PD / BD 可以「跳过这一步」)', 'The placement test has not been taken or skipped (PD / BD can skip it when the bank is empty or it is not needed)');
      throw locked('先完成自评、面谈和技术摸底(或由 PD / BD 跳过)', 'Finish the self-assessment, interview and placement test first (or have PD / BD skip the test)');
    }
    /* REQ-108:勾选表里加给关 E0 的那两步(同 PM 的入职定级:做完、或由 PD / BD 写原因跳过,才能填定级结果) */
    const more = c.e0Miss?.(who) || [];
    if (more.length) throw locked(`还不能填定级结果：${more.map((x) => x.zh).join('、')}还没完成（PD / BD 可以写原因跳过这一步）`, `The placement cannot be recorded yet: ${more.map((x) => x.en).join(', ')} not finished (PD / BD can skip the step with a reason)`);
    const starts = startLevels(d);
    const level = s(b.level, 40);
    if (!starts.some((p) => p.key === level)) throw bad(`起步级别只能选:${starts.map((p) => p.name).join(' / ')}`, `The starting level must be one of: ${starts.map((p) => p.name).join(' / ')}`);
    const act = activeDirs(dirs).map((x) => x.key);
    const picked = [...new Set((Array.isArray(b.dirs) ? b.dirs : []).map(String))];
    if (picked.some((k) => !act.includes(k))) throw bad('没有这个技术方向(或已停用)', 'No such technical direction (or it is disabled)');
    if (picked.length < E_DIRS.min || picked.length > E_DIRS.max) throw bad(`先学的方向选 ${E_DIRS.min} – ${E_DIRS.max} 个`, `Pick ${E_DIRS.min} – ${E_DIRS.max} directions to learn first`);
    const wk = b.weeks == null || b.weeks === '' ? E_WEEKS.def : Number(b.weeks);
    if (!Number.isInteger(wk) || wk < E_WEEKS.min || wk > E_WEEKS.max) throw bad(`学习期要在 ${E_WEEKS.min} – ${E_WEEKS.max} 周之间`, `The learning period must be ${E_WEEKS.min} – ${E_WEEKS.max} weeks`);
    const lvIn = (b.levels && typeof b.levels === 'object' ? b.levels : {}) as Record<string, unknown>;
    const levels: Record<string, number> = {};
    for (const [k, x] of Object.entries(lvIn)) {
      const n = Number(x);
      if (!act.includes(k)) throw bad('没有这个技术方向(或已停用)', 'No such technical direction (or it is disabled)');
      if (!Number.isInteger(n) || n < 0 || n > E_PLACE_MAX) throw bad('定级最高只能给到「可协助」', 'Placement can go up to “Can assist” at most');
      if (n > 0) levels[k] = n;
    }
    let id = 0;
    d.transaction(() => {
      id = Number(d.prepare('INSERT INTO ep_place (user, level, dirs, weeks, levels, comment, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(who, level, JSON.stringify(picked), wk, JSON.stringify(levels), s(b.comment, 2000), me, now).lastInsertRowid);
      const put = d.prepare("INSERT OR IGNORE INTO ep_dirs (user, dir, src, by, at) VALUES (?, ?, 'place', ?, ?)");
      for (const k of picked) put.run(who, k, me, now);
      for (const [k, n] of Object.entries(levels)) raise(who, k, n, 'e0.place', '关 E0 · 入职定级时直接定的级别');
      if ((trainUser(d, who)?.pmLevel || '') !== level) setPmLevel(d, who, level);
    })();
    /* 再排一份个人计划草稿(等 PD / FW 定稿)。他已经有没结束的计划 = 不动那一份 */
    const plan = c.draft(who, wk);
    if (plan != null) d.prepare('UPDATE ep_place SET plan = ? WHERE id = ?').run(plan, id);
    return { plan, planExists: plan == null, level, dirs: picked, weeks: wk };
  }
  if (op === 'engAddDir' || op === 'engDropDir') {
    const who = s(b.user, 60), dir = s(b.dir, 20);
    const v = theirs(who);
    if (!v.place) throw locked('先填定级结果', 'Record the placement first');
    if (op === 'engAddDir') {
      if (!v.more.includes(dir)) throw bad(v.dirs.includes(dir) ? '这个方向已经在学了' : '没有这个技术方向(或已停用)', v.dirs.includes(dir) ? 'This direction is already being learnt' : 'No such technical direction (or it is disabled)');
      d.prepare("INSERT OR IGNORE INTO ep_dirs (user, dir, src, by, at) VALUES (?, ?, 'add', ?, ?)").run(who, dir, me, now);
      return { ok: true };
    }
    if (!v.dirs.includes(dir)) throw bad('他没有在学这个方向', 'They are not learning this direction');
    if (v.dirs.length <= 1) throw bad('至少留 1 个方向', 'Keep at least 1 direction');
    if (eDirUsed(v, dir)) throw locked(`「${dn(dir).zh}」已经有记录了,不能移除`, `“${dn(dir).en}” already has records and cannot be removed`);
    d.prepare('DELETE FROM ep_dirs WHERE user = ? AND dir = ?').run(who, dir);
    return { ok: true };
  }
  if (op === 'engCfg' || op === 'engCfgReset') {
    needAdmin();
    const cur = readEngPath(d);
    if (op === 'engCfgReset') {
      /* 恢复出厂:文字、建议时间、及格线回到附录 D;每个方向挂的文档是 PD / BD 自己选的,不动 */
      writeEngPath(d, { ...JSON.parse(JSON.stringify(DEFAULT_ENG_PATH)) as EngPathCfg, docs: cur.docs }, me, now);
      return { ok: true };
    }
    const x = cleanEngPath(b.value, cur, dirs.map((k) => k.key));
    if ('err' in x) throw bad(x.err.zh, x.err.en);
    const tt = kbTitles(d);
    for (const [k, ids] of Object.entries(x.cfg.docs)) {
      /* 以前挂上、后来在知识库里删掉的那几篇留着不报错(页面上本来就不显示);新挂的必须是知识库里有的 */
      const old = new Set(cur.docs[k] || []);
      if (ids.some((id) => tt[id] == null && !old.has(id))) throw bad('有一篇文档已经不在知识库里了,刷新后重选', 'One of the documents is no longer in the knowledge base — refresh and pick again');
    }
    writeEngPath(d, x.cfg, me, now);
    return { ok: true };
  }
  throw bad('不认识的操作', 'Unknown action');
}

/* ── 给页面的那一份(拼在培训的大包里) ──
   mine    我自己的路径(我在工程师线上、有新人期)
   queue   「待我评估」里工程师的事(带教人:自己带的人;PD / BD:所有人)
   cfg / dirs  关卡文字、技术方向(有路径要显示的人、PD / BD 才发)
   banks   工程师题库每一份现在几题(只给 PD / BD);starts 定级时能选的起步级别 */
export function bundle107(d: Db, me: { name: string; admin: boolean }, myView: PersonView, reviewable: PersonView[]): EngBundle | null {
  const others = reviewable.filter((v) => v.eng && v.user !== me.name);
  if (!me.admin && !myView.eng && !others.length) return null;
  const dirs = readDirs(d);
  const qi = me.admin ? quizInfo(d) : {};
  return {
    cfg: readEngPath(d), dirs,
    mine: myView.eng || null,
    queue: others.flatMap((v) => engQueue(v.eng!, me.admin)).sort((a, b) => a.at - b.at),
    banks: me.admin ? engBanks(dirs).map((b) => ({ ...b, n: qi[b.key]?.n || 0 })) : [],
    starts: startLevels(d),
  };
}
export type Bundle107 = EngBundle;

/* 用户改名:3 张表跟着改。在 db.ts 改名的那个事务里调 */
export function rename107(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE OR IGNORE ep_dirs SET user = ? WHERE user = ?').run(newName, oldName);
  for (const t of ['ep_place', 'ep_rec']) d.prepare(`UPDATE ${t} SET user = ? WHERE user = ?`).run(newName, oldName);
  for (const t of TABLES_107) d.prepare(`UPDATE ${t} SET by = ? WHERE by = ?`).run(newName, oldName);
  d.prepare('UPDATE ep_rec SET done_by = ? WHERE done_by = ?').run(newName, oldName);
}

/* ── 升级:不改任何数据,只写一份报告(谁从这次起走工程师路径)、记一个「报告写过了」的记号 ── */
const stampOf = (ms: number) => { const t = new Date(ms); const p = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`; };
const dayOf = (ms: number) => { const t = new Date(ms); const p = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`; };
export interface Mig107 { at: number; people: { name: string; level: string; mentor: string; start: string; status: string; pm: { marks: number; assess: number; passes: number; tracks: number } }[] }
export function scan107(d: Db, now: number): Mig107 {
  const positions = getPositions(d);
  const cnt = (t: string, u: string) => (d.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user = ?`).get(u) as { n: number }).n;
  return {
    at: now,
    people: trainUsers(d).filter((u) => !u.deleted && u.noviceStart != null && isEngLevel(positions, u.pmLevel)).map((u) => {
      const prob = getProbation(d, u.name);
      return {
        name: u.name, level: posName(positions, u.pmLevel) || u.pmLevel, mentor: u.mentor, start: dayOf(u.noviceStart as number),
        status: prob?.status === 'confirmed' ? '已转正' : prob?.status === 'ended' ? '试用结束' : '新人期',
        pm: { marks: cnt('tr_marks', u.name), assess: cnt('tr_assess', u.name), passes: cnt('tr_passes', u.name), tracks: cnt('tr_tracks', u.name) },
      };
    }),
  };
}
export function report107(rec: Mig107): string {
  const novice = rec.people.filter((p) => p.status === '新人期');
  return [
    '# REQ-107 升级报告:工程师的成长路径', '',
    `时间:${new Date(rec.at).toLocaleString('zh-CN', { hour12: false })}`, '',
    '这次升级**没有改、没有删任何已有的数据**:只加了 3 张新表(ep_place、ep_dirs、ep_rec),工程师路径上的记录都写在这 3 张表里。', '',
    '## 从这次起走工程师路径的人', '',
    '规则:职位级别在工程师线上、而且有新人期的人,成长档案里的「关卡」换成工程师的关 E0 – E3 和转正;PM 的关 0 – 关 4 和出关考核不再显示、不再要求。新人期开始日期不变。', '',
    ...(novice.length
      ? ['| 姓名 | 职位级别 | 带教人 | 新人期开始 | PM 路径上已有的记录(一条不删) |', '|---|---|---|---|---|',
        ...novice.map((p) => `| ${p.name} | ${p.level} | ${p.mentor || '(还没有)'} | ${p.start} | 学习步骤 ${p.pm.marks} 条、评估 ${p.pm.assess} 条、过关 ${p.pm.passes} 条、业务路径 ${p.pm.tracks} 条 |`), '',
        '他们现在都在「关 E0 · 入职定级」。PM 路径上已有的记录在成长档案最下面的「PM 路径上的历史记录」里(默认收起、只读;一条都没有的人不显示这一块)。', '']
      : ['现在没有这样的人。', '']),
    ...(rec.people.length > novice.length
      ? ['已经转正 / 试用结束的工程师(不走这条路径,档案里也不显示关 E0 – E3):' + rec.people.filter((p) => p.status !== '新人期').map((p) => `${p.name}(${p.status})`).join('、'), ''] : []),
    '以后 PD / BD 把谁的职位级别选成工程师线上的职位:选的那一刻换到关 E0,新人期开始日期不变;改回 PM 线,PM 路径从原来的进度接着走,工程师路径上的记录也留着。', '',
    '## 工程师题库', '',
    '技术摸底 1 份、每个技术方向的产品基础各 1 份、转正笔试 1 份,现在都是空的。空的时候:', '',
    '- 技术摸底:带教人填不了定级结果,PD / BD 可以「跳过这一步」(要写原因);',
    '- 产品基础测验、转正笔试:显示「题库还没有题」,PD / BD 可以给这个人「算通过」(要写原因)。', '',
    '导题:PM 成长 → 培训管理 → 路径与评分表 →「工程师路径」→ 最下面「工程师题库」→ 下载模板 / 上传 Excel(和 PM 的题库是同一个上传)。', '',
    '## 回退', '',
    '先 `pm2 stop audax`,再跑 `scripts\\req107-rollback.bat`(先看预览),确认后加 `--apply`。工程师路径上已经有记录时脚本会停下并列出是谁的,加 `--force` 才删(删之前导出一份 JSON)。', ''].join('\n');
}
export function migrate107(d: Db, dataDir: string, now: number): { rec: Mig107; report: string } | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_107)) return null;
  const rec = scan107(d, now);
  d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(MIG_107, JSON.stringify(rec));
  let report = '';
  try {
    const dir = path.join(dataDir, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    report = path.join(dir, `107-engineer-path-${stampOf(now)}.md`);
    fs.writeFileSync(report, report107(rec), 'utf8');
    console.log(`[REQ-107] 工程师路径:从这次起走工程师路径的人 ${rec.people.filter((p) => p.status === '新人期').map((p) => p.name).join('、') || '(无)'}。报告 ${report}`);
  } catch (e) { console.warn('[REQ-107] 升级报告没写成(不影响使用):', e); }
  return { rec, report };
}

/* ── 回退(scripts/req107-rollback.ts 用)──
   REQ-107 只加了 3 张表、1 行配置、几份 eng. 开头的题库、1 个「报告写过了」的记号。回退 = 导出以后删掉它们;PM 路径的表、用户表一个字不动。
   **路径上有记录时默认停下**(删了就丢了:自评、提交、签核、测验成绩、定级结果),列出是谁的;带 force 才删(JSON 里有一份)。
   回退不动的(旧版本本来就认):定级时设的职位级别、工程师能力矩阵里来源是「关卡」的级别和记录、转正状态、排出来的个人计划(里面工程师的关会显示成「已经不存在」)。 */
export interface Rollback107 {
  tables: { name: string; rows: number }[];
  cfg: string | null;
  banks: { key: string; n: number }[];
  people: { user: string; place: number; dirs: number; recs: number }[];
  kept: { placed: { user: string; level: string }[]; confirmed: string[]; plans: { user: string; plan: number; status: string }[] };
  blocked: boolean; ran: boolean;
  dump: Record<string, unknown[]>;
}
export function rollback107(d: Db, o: { apply: boolean; force?: boolean }): Rollback107 {
  const has = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
  const mine = TABLES_107.filter((t) => has.has(t));
  const dump: Record<string, unknown[]> = Object.fromEntries(mine.map((t) => [t, d.prepare(`SELECT * FROM ${t}`).all()]));
  const cfg = has.has('tr_config') ? cfgRow(d) : null;
  const quiz = has.has('tr_quiz') ? (d.prepare("SELECT * FROM tr_quiz WHERE key LIKE 'eng.%'").all() as { key: string; questions: string }[]).filter((r) => isEngBank(r.key)) : [];
  dump.tr_quiz = quiz;
  const bak = has.has('tr_quiz_bak') ? (d.prepare("SELECT * FROM tr_quiz_bak WHERE key LIKE 'eng.%'").all() as { key: string }[]).filter((r) => isEngBank(r.key)) : [];
  dump.tr_quiz_bak = bak;
  const who = new Map<string, { user: string; place: number; dirs: number; recs: number }>();
  const add = (t: string, k: 'place' | 'dirs' | 'recs') => {
    for (const r of (dump[t] || []) as { user: string }[]) { const x = who.get(r.user) || { user: r.user, place: 0, dirs: 0, recs: 0 }; x[k] += 1; who.set(r.user, x); }
  };
  add('ep_place', 'place'); add('ep_dirs', 'dirs'); add('ep_rec', 'recs');
  const people = [...who.values()].sort((a, b) => a.user.localeCompare(b.user));
  const placed = ((dump.ep_place || []) as { user: string; level: string }[]).map((r) => ({ user: r.user, level: r.level }));
  const plans = has.has('tr_plan_item') && has.has('tr_plan')
    ? (d.prepare("SELECT DISTINCT p.user AS user, p.id AS plan, p.status AS status FROM tr_plan p JOIN tr_plan_item i ON i.plan = p.id WHERE i.kind = 'stage' AND i.ref LIKE 'eng.%' ORDER BY p.id").all() as { user: string; plan: number; status: string }[]) : [];
  const confirmed = has.has('tr_probation') ? (d.prepare("SELECT user FROM tr_probation WHERE status = 'confirmed' AND note LIKE '工程师转正%'").all() as { user: string }[]).map((r) => r.user) : [];
  const hasMeta = has.has('meta') && !!d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_107);
  const out: Rollback107 = {
    tables: mine.map((t) => ({ name: t, rows: dump[t].length })), cfg, banks: quiz.map((r) => ({ key: r.key, n: parse<unknown[]>(r.questions, []).length })),
    people, kept: { placed, confirmed, plans },
    blocked: (people.length > 0 || quiz.some((r) => parse<unknown[]>(r.questions, []).length > 0)) && !o.force,
    ran: mine.length > 0 || cfg != null || quiz.length > 0 || bak.length > 0 || hasMeta, dump,
  };
  if (!o.apply || out.blocked || !out.ran) return out;
  d.transaction(() => {
    for (const t of mine) d.exec(`DROP TABLE ${t}`);
    if (cfg != null) d.prepare('DELETE FROM tr_config WHERE key = ?').run(ENG_PATH_KEY);
    for (const r of quiz) d.prepare('DELETE FROM tr_quiz WHERE key = ?').run(r.key);
    for (const r of bak) d.prepare('DELETE FROM tr_quiz_bak WHERE key = ?').run(r.key);
    if (hasMeta) d.prepare('DELETE FROM meta WHERE key = ?').run(MIG_107);
  })();
  return out;
}
/* 给题库用:技术方向的中文名(上传预览、题库清单里显示) */
export const dirNames107 = (d: Db) => Object.fromEntries(readDirs(d).map((x) => [engDirBank(x.key), x.zh]));
