/* REQ-068 · 新人培训:全业务轮岗(7 个业务)、3 个必修模块、出关考核(前置条件、综合笔试、综合案例演练、实战复盘)、
   三项通过自动转正、第 12 周提醒、题库导入、只加表(REQ-062 的数据和配置不动)、权限(接口 403 / 409) */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { DAY, TRAIN_BIZ_KEYS, canAct, defaultConfig, personView, rotStage, stageNo, type TrainData } from '../train.ts';
import {
  BANK_SETS, CASE_KEY, EXAM_KEY, MOD_KEY, RETRO_KEY, bankKeyOf, biJoin, biSplit, caseReviewers, drawExam, examShort, examTotal, exitChecks, exitView, panelResult,
  probAlerts, redactKeys, retroResult, retroReviewers, EMPTY_EXIT,
} from '../train068.ts';
import { BANK068 } from '../train068bank.ts';
import { DEFAULT_EXIT, DEFAULT_MODULES, G_BANK_KEY } from '../train068cfg.ts';
import {
  addAssess, addTrack, ensure062, ensure068, getConfig, getExam, getProbation, getQuiz, levelsOf, listExams, probationLog, quizInfo, reconcile, saveQuiz, savePlacement,
  rename068, seed062, setConfigPart, setLevel, setMentor, setNoviceStart, setPmLevel, trainUser, viewOf,
} from '../../server/trainStore.ts';
import { act068, bankToQuiz, sweepExams } from '../../server/train068.ts';
import { TrainError } from '../../server/trainErr.ts';

const T0 = new Date(2026, 10, 2, 9).getTime();
const W = 7 * DAY;
import { ensure091, rename091 } from '../../server/mods091.ts';
import { coreCheck, modViews } from '../mods091.ts';
const cfg0 = defaultConfig();
const empty = (over: Partial<TrainData> = {}): TrainData => ({
  user: 'Alice', role: 'pm', mentor: 'JM', noviceStart: T0, tracks: [], placement: null, levels: {}, marks: {}, assess: [], passes: {}, reads: {}, ...over,
});

/* 上线前的库:REQ-062 的表和预置都在(关 2 还是「测验 + 讲解」) */
function oldDb() {
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, name TEXT NOT NULL, role TEXT NOT NULL, position TEXT NOT NULL DEFAULT '', disabled INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE kb_docs (id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0, biz TEXT, sec TEXT);`);
  const u = d.prepare('INSERT INTO users (username, name, role, position) VALUES (?, ?, ?, ?)');
  u.run('jm', 'JM', 'director', 'PD'); u.run('fw', 'FW', 'bd', 'Production head'); u.run('ken', 'Ken', 'pm', 'PM'); u.run('alice', 'Alice', 'pm', '');
  u.run('bob', 'Bob', 'pm', ''); u.run('candy', 'Candy', 'sales', 'Sales');
  ensure062(d);
  seed062(d, T0);
  /* 把 biz 这一行改回上线前的样子:关 2 = 3 个板块 + 测验 + 讲解 */
  const biz = JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'biz'").get() as { value: string }).value);
  for (const b of TRAIN_BIZ_KEYS) biz[b][0] = { id: 's2', zh: '业务了解', en: 'Know the service', dueDay: 21, upZh: 'x', upEn: 'x', steps: biz[b][0].steps.filter((s: { id: string }) => s.id !== 'site'),
    gate: [{ id: 'quiz', kind: 'quiz', zh: '小测验', en: 'quiz' }, { id: 'talk', kind: 'present', rubric: 'present', zh: '讲解', en: 'Presentation' }] };
  d.prepare("UPDATE tr_config SET value = ? WHERE key = 'biz'").run(JSON.stringify(biz));
  return d;
}
function newDb() { const d = oldDb(); ensure068(d); ensure091(d); return d; }
/* REQ-091:出关考核的第 4 条前提从「3 个必修模块通过」改成「管理模块 M0、M3、M5、M7 通过」
   (M3 / M5 / M7 = 过关检查 + 原来的必修模块打分;M0 只有过关检查)。这里把 4 个过关检查记上,其余用例不变 */
const CORE4 = ['M0', 'M3', 'M5', 'M7'];
function core(d: Database.Database, at: number, who = 'Alice') {
  for (const m of CORE4) d.prepare('INSERT INTO tr_mod_check (user, mod, result, basis, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(who, m, 'pass', '测试', 'JM', at);
}
const coreOf = (got: number) => ({ met: got === 4, got, need: 4, ids: CORE4, waived: false, auto: false });
const JM = { name: 'JM', admin: true, mentees: ['Alice'] }, FW = { name: 'FW', admin: true, mentees: [] as string[] };
const ALICE = { name: 'Alice', admin: false, mentees: [] as string[] }, KEN = { name: 'Ken', admin: false, mentees: [] as string[] }, BOB = { name: 'Bob', admin: false, mentees: [] as string[] };
const run = (d: Database.Database, me: typeof JM, op: string, b: Record<string, unknown>, now: number) => {
  const touched = new Set<string>();
  const r = act068(d, me, getConfig(d), op, b, now, touched);
  for (const n of touched) reconcile(d, n, me.name, now);
  return r as Record<string, unknown>;
};
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof TrainError ? e.status : 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const five = (n: number) => Array.from({ length: 5 }, () => ({ s: n, c: '' }));

/* Alice 在新人期,主业务 效果图 / 动画 / 实体模型;levels 可调 */
function novice(d: Database.Database, lv: Partial<Record<string, number>> = {}) {
  setMentor(d, 'Alice', 'JM'); setNoviceStart(d, 'Alice', T0);
  savePlacement(d, 'Alice', { self: {}, bizs: ['persp', 'anim', 'model'], levels: {}, comment: '' }, 'JM', T0);
  for (const b of ['persp', 'anim', 'model']) addTrack(d, 'Alice', b, 'JM', 'placement', T0);
  for (const [b, v] of Object.entries(lv)) setLevel(d, { user: 'Alice', biz: b, level: v as number, source: 'manual', reason: 't', by: 'JM', at: T0 });
}
const READY = { persp: 3, anim: 2, model: 2, digital: 1, saleskit: 1, led: 1, control: 1 };
function ready(d: Database.Database, at = T0 + 10 * W) {
  novice(d, READY);
  for (const m of DEFAULT_MODULES) run(d, JM, 'moduleScore', { user: 'Alice', module: m.id, scores: five(4) }, at);
  core(d, at);
  run(d, JM, 'importBank', {}, at);
}

test('只加表:REQ-062 的表和配置原样;升级不往配置里写东西;重复执行不出错', () => {
  const d = oldDb();
  const dump = () => JSON.stringify(['tr_config', 'tr_quiz', 'tr_assess', 'tr_passes', 'skill_levels', 'users'].map((t) => d.prepare(`SELECT * FROM ${t}`).all()));
  const before = dump();
  ensure068(d); ensure068(d);
  assert.equal(dump(), before, '062 的表一个字没动');
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name);
  for (const t of ['tr_exam', 'tr_panel', 'tr_probation', 'tr_probation_log']) assert.ok(tables.includes(t), t);
  assert.deepEqual(seed062(d, T0 + 1), [], '预置不重复建,也不建 068 的 4 个部分');
  const keys = (d.prepare('SELECT key FROM tr_config').all() as { key: string }[]).map((r) => r.key).sort();
  assert.deepEqual(keys, ['biz', 'courses', 'coursesNote', 'main', 'pass', 'promo', 'rubrics']);
});

test('关 2 改成全业务轮岗:读 B / C / D + 小测验(不再要讲解);实体模型 / LED / 中控多一项现场任务;库里原来的关 2 定义不动', () => {
  const d = newDb();
  const c = getConfig(d);
  for (const b of TRAIN_BIZ_KEYS) {
    const s2 = c.biz[b][0];
    assert.equal(s2.id, 's2');
    assert.deepEqual(s2.gate.map((g) => g.kind), ['quiz'], `${b} 关 2 只考小测验`);
    assert.deepEqual(s2.steps.map((x) => x.id), ['model', 'led', 'control'].includes(b) ? ['B', 'C', 'D', 'site'] : ['B', 'C', 'D']);
    assert.deepEqual(c.biz[b].map((x) => x.id), ['s2', 's3', 's4']);
  }
  assert.equal(c.biz.model[0].steps[3].kind, 'task');
  assert.equal(c.biz.model[0].steps[3].project, undefined, '现场任务不用关联项目,带教人直接勾');
  assert.match(c.biz.model[0].steps[3].zh, /看一次工厂进度照/);
  assert.match(c.biz.led[0].steps[3].zh, /跟一次现场安装/);
  assert.match(c.biz.control[0].steps[3].zh, /看一次现场联调/);
  assert.equal(c.biz.persp[0].dueDay, 35, '第 2 – 5 周');
  /* 库里 biz 这一行还是老的(有讲解)—— 回退代码后旧代码照常 */
  const raw = JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'biz'").get() as { value: string }).value);
  assert.deepEqual(raw.persp[0].gate.map((g: { id: string }) => g.id), ['quiz', 'talk']);
  /* PD / BD 在页面上改路径:关 2 存到 rot,biz 里的老关 2 原样,关 3 / 4 照常更新 */
  const next = JSON.parse(JSON.stringify(c.biz));
  next.persp[0].dueDay = 28; next.persp[1].dueDay = 50;
  setConfigPart(d, 'biz', next, 'JM', T0);
  const raw2 = JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'biz'").get() as { value: string }).value);
  assert.deepEqual(raw2.persp[0].gate.map((g: { id: string }) => g.id), ['quiz', 'talk'], 'biz 里老的关 2 没被改写');
  assert.equal(raw2.persp[0].dueDay, 21);
  assert.equal(raw2.persp[1].dueDay, 50);
  const c2 = getConfig(d);
  assert.equal(c2.biz.persp[0].dueDay, 28);
  assert.deepEqual(c2.biz.persp[0].gate.map((g) => g.kind), ['quiz']);
  assert.equal(c2.biz.persp[1].dueDay, 50);
  assert.equal(stageNo('s2'), '2'); assert.equal(stageNo('s3'), '3-1'); assert.equal(stageNo('s4'), '3-2');
});

test('在新人期的人:关 2 是 7 个业务都有;关 3(原关 3、关 4)只有主业务;关 2 和关 3 同时进行;不在新人期的人不受影响', () => {
  const pl = { self: {}, bizs: ['persp', 'anim'], levels: {}, comment: '', at: T0, by: 'JM' };
  const tr = (b: string) => ({ biz: b, openedAt: T0, openedBy: 'JM', source: 'placement' });
  const v = personView(cfg0, empty({ placement: pl, tracks: [tr('persp'), tr('anim')], passes: { s0: { at: T0, via: 'pass' }, s1: { at: T0, via: 'pass' } } }), {}, {}, null, T0);
  assert.deepEqual(v.rotation, [...TRAIN_BIZ_KEYS]);
  assert.deepEqual(v.stages.filter((s) => s.sid === 's2').map((s) => s.track), [...TRAIN_BIZ_KEYS], '7 个业务的关 2');
  assert.deepEqual(v.stages.filter((s) => s.sid === 's3').map((s) => s.track), ['persp', 'anim'], '关 3 只有主业务');
  assert.deepEqual(v.stages.filter((s) => s.sid === 's4').map((s) => s.track), ['persp', 'anim']);
  assert.ok(v.stages.filter((s) => s.sid === 's2').every((s) => s.status === 'open'), '关 1 过了,7 个业务的关 2 都能做');
  assert.equal(v.stages.find((s) => s.key === 'persp.s3')!.status, 'locked', '这个业务到「了解」后才开始跟项目');
  /* 效果图到了「了解」:效果图的关 3 开了,别的业务的关 2 还在做 —— 同时进行 */
  const v2 = personView(cfg0, empty({ placement: pl, tracks: [tr('persp'), tr('anim')], passes: { s0: { at: T0, via: 'pass' }, s1: { at: T0, via: 'pass' }, 'persp.s2': { at: T0, via: 'pass' } } }), {}, {}, null, T0);
  assert.equal(v2.stages.find((s) => s.key === 'persp.s3')!.status, 'open');
  assert.equal(v2.stages.find((s) => s.key === 'led.s2')!.status, 'open');
  /* 关 1 没过:关 2 都锁着 */
  const v3 = personView(cfg0, empty(), {}, {}, null, T0);
  assert.ok(v3.stages.filter((s) => s.sid === 's2').every((s) => s.status === 'locked'));
  /* 入职定级已到「了解」的业务:关 2 免修(照旧) */
  const v4 = personView(cfg0, empty({ levels: { led: { level: 1, source: 'placement', at: T0 } } }), {}, {}, null, T0);
  assert.equal(v4.stages.find((s) => s.key === 'led.s2')!.status, 'exempt');
  /* 不在新人期、只加开了一个业务:还是只有那一个业务的 3 关 */
  const v5 = personView(cfg0, empty({ noviceStart: null, tracks: [tr('led')] }), {}, {}, null, T0);
  assert.deepEqual(v5.rotation, []);
  assert.deepEqual(v5.stages.map((s) => s.key), ['led.s2', 'led.s3', 'led.s4']);
});

test('轮岗过关:小测验及格 → 自动「了解」(不用讲解);实体模型还要带教人勾现场任务', () => {
  const d = newDb();
  setMentor(d, 'Alice', 'JM'); setNoviceStart(d, 'Alice', T0);
  d.prepare("INSERT INTO tr_passes (user, key, at, via) VALUES ('Alice', 's0', ?, 'pass'), ('Alice', 's1', ?, 'pass')").run(T0, T0);
  const q = [{ id: 'q1', kind: 'bool' as const, q: '?', options: [{ key: 'T', text: '对' }, { key: 'F', text: '错' }], answer: ['T'] }];
  saveQuiz(d, 'digital.s2.quiz', q, null, 'JM', T0); saveQuiz(d, 'model.s2.quiz', q, null, 'JM', T0);
  /* 现场任务不卡小测验(要等有现场才能做):没勾也可以先考;过关还是要它 */
  const v0 = viewOf(d, 'Alice', T0);
  assert.equal(v0.stages.find((s) => s.key === 'model.s2')!.learnDone, false);
  assert.equal(v0.stages.find((s) => s.key === 'model.s2')!.gateOpen, true);
  assert.equal(canAct(v0, 'model.s2.quiz').ok, true);
  assert.equal(rotStage('model').steps[3].late, true);
  addAssess(d, { user: 'Alice', key: 'digital.s2.quiz', kind: 'quiz', status: 'passed', score: 88, by: 'Alice', at: T0 });
  addAssess(d, { user: 'Alice', key: 'model.s2.quiz', kind: 'quiz', status: 'passed', score: 100, by: 'Alice', at: T0 });
  assert.deepEqual(reconcile(d, 'Alice', 'JM', T0).passed, ['digital.s2'], '实体模型还差现场任务');
  assert.deepEqual(levelsOf(d, 'Alice'), { digital: 1 });
  let x = viewOf(d, 'Alice', T0).exit!;
  assert.deepEqual(x.rotation.find((r) => r.biz === 'model'), { biz: 'model', level: 0, status: 'open', stageKey: 'model.s2', quiz: 'passed', score: 100, site: 'todo', siteKey: 'model.s2.site' });
  assert.equal(x.rotation.find((r) => r.biz === 'digital')!.score, 88);
  assert.equal(x.rotation.find((r) => r.biz === 'persp')!.quiz, 'noquiz');
  assert.equal(x.aware, 1);
  addAssess(d, { user: 'Alice', key: 'model.s2.site', kind: 'task', status: 'approved', by: 'JM', at: T0, doneAt: T0, doneBy: 'JM' });
  assert.deepEqual(reconcile(d, 'Alice', 'JM', T0).passed, ['model.s2']);
  x = viewOf(d, 'Alice', T0).exit!;
  assert.equal(x.rotation.find((r) => r.biz === 'model')!.site, 'done');
  assert.equal(x.aware, 2);
});

test('题库:68 题(通用 12 + 7 个业务各 8),每题 4 个选项 1 个答案;导入只填空的那几份;综合笔试抽 6 + 2 × 7 = 20 题', () => {
  assert.deepEqual(Object.keys(BANK068), BANK_SETS);
  assert.equal(BANK068.G.length, 12);
  for (const b of TRAIN_BIZ_KEYS) assert.equal(BANK068[b].length, 8, b);
  const all = Object.values(BANK068).flat();
  assert.equal(all.length, 68);
  assert.equal(new Set(all.map((q) => q.id)).size, 68);
  for (const q of all) {
    assert.deepEqual(q.opts.map((o) => o.k), ['A', 'B', 'C', 'D'], q.id);
    assert.ok('ABCD'.includes(q.a) && q.a.length === 1 && q.zh && q.en && q.opts.every((o) => o.zh && o.en), q.id);
  }
  assert.equal(BANK068.G[0].a, 'D'); assert.equal(BANK068.G[11].a, 'B'); assert.equal(BANK068.persp[0].a, 'C');   // 对照附录答案
  const qz = bankToQuiz('G');
  assert.equal(qz[0].q, '每个项目开始制作前，要开几次交接会议？ | How many handover meetings are required before production starts?');
  assert.deepEqual(biSplit(qz[0].options[3].text), { zh: '3 次（M1 / M2 / M3）', en: 'Three (M1 / M2 / M3)' });
  assert.equal(biJoin('DC', 'DC'), 'DC'); assert.deepEqual(biSplit('只有中文'), { zh: '只有中文', en: '' });
  /* 导入:已经有题的那一份不动 */
  const d = newDb();
  const mine = [{ id: 'x1', kind: 'bool' as const, q: 'PD 自己出的', options: [{ key: 'T', text: '对' }, { key: 'F', text: '错' }], answer: ['T'] }];
  saveQuiz(d, 'anim.s2.quiz', mine, 90, 'JM', T0);
  assert.equal(status(() => run(d, KEN, 'importBank', {}, T0)), 403, 'PM 不能导入');
  const r = run(d, JM, 'importBank', {}, T0) as { imported: string[]; skipped: string[] };
  assert.deepEqual(r.skipped, ['anim']);
  assert.equal(r.imported.length, 7);
  assert.equal(getQuiz(d, 'anim.s2.quiz').questions[0].q, 'PD 自己出的');
  assert.equal(getQuiz(d, G_BANK_KEY).questions.length, 12);
  assert.equal(getQuiz(d, 'persp.s2.quiz').questions.length, 8);
  assert.deepEqual((run(d, JM, 'importBank', {}, T0) as { imported: string[] }).imported, [], '再点一次什么都不改');
  /* 抽题 */
  assert.equal(examTotal(DEFAULT_EXIT.exam), 20);
  const bank = Object.fromEntries(BANK_SETS.map((s) => [s, BANK068[s]]));
  let seed = 7; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const picks = drawExam(bank, DEFAULT_EXIT.exam, rnd);
  assert.equal(picks.length, 20);
  assert.equal(picks.filter((p) => p.set === 'G').length, 6);
  for (const b of TRAIN_BIZ_KEYS) assert.equal(picks.filter((p) => p.set === b).length, 2);
  assert.equal(new Set(picks.map((p) => p.id)).size, 20, '不重复');
  /* 题不够:动画只有 1 题 → 不能开考 */
  assert.deepEqual(examShort(Object.fromEntries(BANK_SETS.map((s) => [bankKeyOf(s), s === 'anim' ? 1 : 8])), DEFAULT_EXIT.exam), ['anim']);
  assert.throws(() => drawExam({ ...bank, anim: bank.anim.slice(0, 1) }, DEFAULT_EXIT.exam));
});

test('出关考核的 4 条前置条件:差任何一条都不解锁', () => {
  const sel = ['persp', 'anim', 'model'];
  const ok = { persp: 3, anim: 2, model: 2, digital: 1, saleskit: 1, led: 1, control: 1 };
  const met = (lv: Record<string, number>, mods: number, selected = sel) => exitChecks({ levels: lv, selected }, coreOf(mods)).map((c) => c.met);
  assert.deepEqual(met(ok, 4), [true, true, true, true]);
  assert.deepEqual(met({ ...ok, control: 0 }, 4), [false, true, true, true], '中控还没到了解');
  assert.deepEqual(met({ ...ok, anim: 1 }, 4), [true, false, true, true], '主业务动画还没到可协助');
  assert.deepEqual(met({ ...ok, persp: 2 }, 4), [true, true, false, true], '没有一个到可独立');
  assert.deepEqual(met(ok, 3), [true, true, true, false], '管理模块 4 个只过了 3 个');
  assert.deepEqual(met(ok, 4, []), [true, false, true, true], '还没定级(没有主业务)');
  const c = exitChecks({ levels: { ...ok, control: 0 }, selected: sel }, coreOf(4));
  assert.equal(c[0].got, 6); assert.equal(c[0].need, 7);
  assert.match(c[1].zh, /3 个主业务（效果图、动画、实体模型）都到「可协助」/);
  assert.match(c[1].en, /All 3 main services \(Perspectives, Animation, Scale & Unit Model\)/);
  for (const x of c) assert.ok(!/[一-鿿]/.test(x.en), x.en);
});

test('验收:前置条件差一项时,三项考核都开不了(接口 409);齐了才行', () => {
  const d = newDb();
  novice(d, { ...READY, control: 0 });
  for (const m of DEFAULT_MODULES) run(d, JM, 'moduleScore', { user: 'Alice', module: m.id, scores: five(4) }, T0 + W);
  core(d, T0 + W);
  run(d, JM, 'importBank', {}, T0);
  const now = T0 + 6 * W;
  let x = viewOf(d, 'Alice', now).exit!;
  assert.equal(x.unlocked, false);
  assert.deepEqual([x.exam.state, x.caseItem.state, x.retro.state], ['locked', 'locked', 'locked']);
  assert.equal(status(() => run(d, ALICE, 'examStart', {}, now)), 409);
  assert.equal(status(() => run(d, ALICE, 'exitBook', { item: 'case' }, now)), 409);
  assert.equal(status(() => run(d, ALICE, 'exitBook', { item: 'retro' }, now)), 409);
  assert.match(msg(() => run(d, ALICE, 'examStart', {}, now)), /还没解锁/);
  /* 补上中控 → 解锁 */
  setLevel(d, { user: 'Alice', biz: 'control', level: 1, source: 'auto', by: 'x', at: now });
  x = viewOf(d, 'Alice', now).exit!;
  assert.equal(x.unlocked, true);
  assert.deepEqual([x.exam.state, x.caseItem.state, x.retro.state], ['todo', 'todo', 'todo']);
  assert.equal(status(() => run(d, ALICE, 'exitBook', { item: 'case' }, now)), 200);
  assert.equal(status(() => run(d, ALICE, 'exitBook', { item: 'case' }, now)), 400, '已经约了');
  assert.equal(status(() => run(d, BOB, 'examStart', {}, now)), 409, '不在新人期的人');
});

test('必修模块:带教人按评分表打分(平均 ≥ 3.5 且没有一项低于 3);没过可以再打,每次留记录;只能评自己带的人', () => {
  const d = newDb();
  novice(d);
  const now = T0 + W;
  assert.equal(status(() => run(d, KEN, 'moduleScore', { user: 'Alice', module: 'm1', scores: five(4) }, now)), 403, '不是带教人');
  assert.equal(status(() => run(d, ALICE, 'moduleScore', { user: 'Alice', module: 'm1', scores: five(5) }, now)), 403, '不能自己给自己打');
  assert.equal(status(() => run(d, JM, 'moduleScore', { user: 'Alice', module: 'm1', scores: five(4).slice(0, 4) }, now)), 400, '5 项都要打');
  assert.equal(status(() => run(d, JM, 'moduleScore', { user: 'Alice', module: 'nope', scores: five(4) }, now)), 400);
  assert.equal(status(() => run(d, JM, 'moduleScore', { user: 'Bob', module: 'm1', scores: five(4) }, now)), 409, '不在新人期');
  let r = run(d, JM, 'moduleScore', { user: 'Alice', module: 'm1', scores: [5, 5, 5, 5, 2].map((s) => ({ s, c: '' })), comment: '天空那条没看出来' }, now);
  assert.equal(r.passed, false, '平均 4.4 但有一项 2 分');
  assert.equal(viewOf(d, 'Alice', now).exit!.modules[0].state, 'failed');
  r = run(d, JM, 'moduleScore', { user: 'Alice', module: 'm1', scores: [3, 3, 4, 4, 3].map((s) => ({ s, c: '' })) }, now + DAY);
  assert.equal(r.passed, false, '平均 3.4');
  r = run(d, FW, 'moduleScore', { user: 'Alice', module: 'm1', scores: [4, 3, 4, 4, 3].map((s) => ({ s, c: '' })) }, now + 2 * DAY);
  assert.equal(r.passed, true, 'PD / BD 可以代打;平均 3.6');
  const m = viewOf(d, 'Alice', now + 3 * DAY).exit!.modules;
  assert.deepEqual(m.map((x) => x.state), ['passed', 'todo', 'todo']);
  assert.deepEqual(m[0].history.map((a) => a.status), ['failed', 'failed', 'passed'], '3 次都留着');
  assert.equal(m[0].history[0].comment, '天空那条没看出来');
  assert.equal(status(() => run(d, JM, 'moduleScore', { user: 'Alice', module: 'm1', scores: five(5) }, now + 3 * DAY)), 400, '已经通过了');
  assert.deepEqual(DEFAULT_MODULES.map((x) => [x.zh, x.rubric.items.length]), [['意见转指令', 5], ['专业评估', 5], ['客户沟通', 5]]);
});

test('综合笔试:抽 20 题、不给答案;80 分及格;没过可以再考,每次留记录;超时交卷不计通过;没交卷记成没通过', () => {
  const d = newDb();
  ready(d);
  const now = T0 + 11 * W;
  const e = run(d, ALICE, 'examStart', {}, now) as { id: number; dueAt: number; questions: { id: string; set: string; answer: string[]; options: unknown[] }[] };
  assert.equal(e.questions.length, 20);
  assert.ok(e.questions.every((q) => q.answer.length === 0 && q.options.length === 4), '发给学员的题不带答案');
  assert.equal(e.dueAt, now + 30 * 60_000);
  assert.equal(viewOf(d, 'Alice', now + 1000).exit!.exam.state, 'running');
  assert.equal((run(d, ALICE, 'examStart', {}, now + 60_000) as { id: number }).id, e.id, '没交卷再点 = 接着考同一份');
  const key = Object.fromEntries(getExam(d, e.id)!.qs.map((q) => [q.id, q.answer]));
  const answers = (right: number) => Object.fromEntries(e.questions.map((q, i) => [q.id, i < right ? key[q.id] : ['Z']]));
  assert.equal(status(() => run(d, KEN, 'examSubmit', { id: e.id, answers: answers(20) }, now)), 400, '别人不能替交');
  let r = run(d, ALICE, 'examSubmit', { id: e.id, answers: answers(15) }, now + 10 * 60_000);
  assert.deepEqual([r.score, r.right, r.total, r.passed], [75, 15, 20, false]);
  assert.equal(status(() => run(d, ALICE, 'examSubmit', { id: e.id, answers: answers(20) }, now + 11 * 60_000)), 400, '交过了');
  assert.equal(viewOf(d, 'Alice', now + DAY).exit!.exam.state, 'failed');
  /* 第二次:超时交卷 */
  const e2 = run(d, ALICE, 'examStart', {}, now + DAY) as typeof e;
  assert.notEqual(e2.id, e.id);
  const key2 = Object.fromEntries(getExam(d, e2.id)!.qs.map((q) => [q.id, q.answer]));
  r = run(d, ALICE, 'examSubmit', { id: e2.id, answers: Object.fromEntries(e2.questions.map((q) => [q.id, key2[q.id]])) }, now + DAY + 32 * 60_000);
  assert.deepEqual([r.score, r.passed, r.late], [100, false, true], '全对但超时');
  /* 第三次:开了没交 */
  const e3 = run(d, ALICE, 'examStart', {}, now + 2 * DAY) as typeof e;
  sweepExams(d, 'Alice', now + 2 * DAY + 10 * 60_000);
  assert.equal(listExams(d, 'Alice').find((y) => y.id === e3.id)!.doneAt, null, '时间没到不动');
  /* 第四次:16 / 20 通过(开考时先把第三次记成没通过) */
  const e4 = run(d, ALICE, 'examStart', {}, now + 3 * DAY) as typeof e;
  assert.equal(listExams(d, 'Alice').find((y) => y.id === e3.id)!.late, true);
  const key4 = Object.fromEntries(getExam(d, e4.id)!.qs.map((q) => [q.id, q.answer]));
  r = run(d, ALICE, 'examSubmit', { id: e4.id, answers: Object.fromEntries(e4.questions.map((q, i) => [q.id, i < 16 ? key4[q.id] : []])) }, now + 3 * DAY + 60_000);
  assert.deepEqual([r.score, r.passed], [80, true]);
  const x = viewOf(d, 'Alice', now + 4 * DAY).exit!;
  assert.equal(x.exam.state, 'passed');
  assert.deepEqual(x.exam.history.map((a) => [a.status, a.score]), [['failed', 75], ['failed', 100], ['failed', 0], ['passed', 80]]);
  assert.deepEqual(x.exam.history.map((a) => a.note), ['15/20', '20/20;late', 'timeout', '16/20']);
  assert.equal(status(() => run(d, ALICE, 'examStart', {}, now + 4 * DAY)), 400, '已经通过');
  assert.equal(x.status, 'novice', '只过了一项,还没转正');
});

test('题库不够不能开考', () => {
  const d = newDb();
  novice(d, READY);
  for (const m of DEFAULT_MODULES) run(d, JM, 'moduleScore', { user: 'Alice', module: m.id, scores: five(4) }, T0);
  core(d, T0);
  assert.deepEqual(viewOf(d, 'Alice', T0).exit!.exam.short, BANK_SETS, '还没导入题库');
  assert.match(msg(() => run(d, ALICE, 'examStart', {}, T0)), /题库不够/);
});

test('综合案例演练:两位评审各自打分后逐项取平均;一位打完还不出结果;每人只打一次;不是评审 403', () => {
  assert.deepEqual(panelResult([[4, 4, 4, 4, 4], [3, 3, 3, 3, 3]], cfg0.pass), { valid: true, items: [3.5, 3.5, 3.5, 3.5, 3.5], avg: 3.5, passed: true });
  assert.equal(panelResult([[5, 5, 5, 5, 3], [5, 5, 5, 5, 2]], cfg0.pass).passed, false, '有一项平均 2.5 < 3');
  assert.equal(panelResult([[4, 3, 3, 3, 4], [3, 4, 3, 3, 4]], cfg0.pass).passed, false, '平均 3.4');
  assert.equal(panelResult([[4, 4, 4, 4]], cfg0.pass).passed, true);
  assert.equal(panelResult([[4, 4, 0, 4]], cfg0.pass).valid, false);
  const d = newDb();
  ready(d);
  const now = T0 + 11 * W;
  run(d, ALICE, 'exitBook', { item: 'case', note: '文件放在共享盘' }, now);
  const id = viewOf(d, 'Alice', now).exit!.caseItem.booked!.id;
  assert.equal(status(() => run(d, KEN, 'exitScore', { id, scores: five(4) }, now)), 403, 'PM 不是评审');
  assert.equal(status(() => run(d, ALICE, 'exitScore', { id, scores: five(5) }, now)), 403);
  assert.equal(status(() => run(d, JM, 'exitScore', { id, scores: five(4).slice(1) }, now)), 400);
  let r = run(d, JM, 'exitScore', { id, scores: [4, 4, 3, 4, 4].map((s) => ({ s, c: '' })), comment: '排期依赖清楚' }, now);
  assert.equal(r.done, false);
  let x = viewOf(d, 'Alice', now).exit!;
  assert.equal(x.caseItem.state, 'booked'); assert.deepEqual(x.caseItem.scored, ['JM']);
  assert.equal(status(() => run(d, JM, 'exitScore', { id, scores: five(5) }, now)), 400, '同一位评审只打一次');
  r = run(d, FW, 'exitScore', { id, scores: [3, 4, 3, 3, 4].map((s) => ({ s, c: '' })), comment: '风险清单偏空' }, now + DAY);
  assert.equal(r.done, true); assert.deepEqual(r.items, [3.5, 4, 3, 3.5, 4]); assert.equal(r.avg, 3.6); assert.equal(r.passed, true);
  x = viewOf(d, 'Alice', now + DAY).exit!;
  assert.equal(x.caseItem.state, 'passed');
  const a = x.caseItem.history[0];
  assert.deepEqual(a.scores!.map((s) => s.s), [3.5, 4, 3, 3.5, 4]);
  assert.equal(a.doneBy, 'JM + FW'); assert.equal(a.comment, 'JM:排期依赖清楚 | FW:风险清单偏空'); assert.equal(a.note, '文件放在共享盘');
  assert.equal(status(() => run(d, FW, 'exitScore', { id, scores: five(4) }, now + DAY)), 400, '已经出结果');
  /* 没过 → 再约,每次留记录 */
  const d2 = newDb(); ready(d2);
  run(d2, ALICE, 'exitBook', { item: 'case' }, now);
  const id2 = viewOf(d2, 'Alice', now).exit!.caseItem.booked!.id;
  run(d2, JM, 'exitScore', { id: id2, scores: five(3) }, now); run(d2, FW, 'exitScore', { id: id2, scores: five(3) }, now);
  assert.equal(viewOf(d2, 'Alice', now).exit!.caseItem.state, 'failed');
  run(d2, ALICE, 'exitBook', { item: 'case' }, now + DAY);
  assert.deepEqual(viewOf(d2, 'Alice', now + DAY).exit!.caseItem.history.map((y) => y.status), ['failed', 'booked']);
});

test('评审人和带教人可配置:名单空 = 默认规则;填了就按名单', () => {
  const users = [{ name: 'JM', admin: true, active: true }, { name: 'FW', admin: true, active: true }, { name: 'Ken', admin: false, active: true }, { name: 'Old', admin: true, active: false }, { name: 'Alice', admin: false, active: true }];
  assert.deepEqual(caseReviewers(cfg0, users, 'Alice'), { mode: 'any', names: ['JM', 'FW'], need: 2 });
  assert.deepEqual(caseReviewers(cfg0, users.slice(0, 1), 'Alice'), { mode: 'any', names: ['JM'], need: 1 }, '只有一位 PD / BD 时一位就行');
  const c = { ...cfg0, assessors: { mentors: [], case: ['JM', 'Ken', 'Old', 'Alice'], retro: ['FW'] } };
  assert.deepEqual(caseReviewers(c, users, 'Alice'), { mode: 'all', names: ['JM', 'Ken'], need: 2 }, '停用的人、学员自己不算');
  assert.deepEqual(retroReviewers(cfg0, users, 'Alice', 'Ken'), ['Ken', 'JM', 'FW'], '名单空:带教人或 PD / BD');
  assert.deepEqual(retroReviewers(c, users, 'Alice', 'Ken'), ['FW']);
  /* 名单里的 PM 可以打分;名单外的 PD / BD 不行 */
  const d = newDb(); ready(d);
  setConfigPart(d, 'assessors', { mentors: ['JM'], case: ['JM', 'Ken'], retro: ['FW'] }, 'JM', T0);
  const now = T0 + 11 * W;
  run(d, ALICE, 'exitBook', { item: 'case' }, now); run(d, ALICE, 'exitBook', { item: 'retro' }, now);
  const x = viewOf(d, 'Alice', now).exit!;
  assert.equal(status(() => run(d, FW, 'exitScore', { id: x.caseItem.booked!.id, scores: five(4) }, now)), 403, 'FW 不在案例评审名单里');
  assert.equal(run(d, KEN, 'exitScore', { id: x.caseItem.booked!.id, scores: five(4) }, now).done, false);
  assert.equal(run(d, JM, 'exitScore', { id: x.caseItem.booked!.id, scores: five(4) }, now).done, true);
  assert.equal(status(() => run(d, JM, 'exitScore', { id: x.retro.booked!.id, scores: five(4).slice(0, 4) }, now)), 403, 'JM 不在复盘评审名单里');
  assert.equal(run(d, FW, 'exitScore', { id: x.retro.booked!.id, scores: five(4).slice(0, 4) }, now).passed, true);
});

test('实战复盘:4 项平均 ≥ 3.5(不看单项);带教人或 PD / BD 打分', () => {
  assert.deepEqual(retroResult([5, 5, 2, 2], 3.5), { valid: true, avg: 3.5, passed: true });
  assert.equal(retroResult([3, 3, 4, 3], 3.5).passed, false);
  assert.equal(retroResult([3, 6, 4, 3], 3.5).valid, false);
  const d = newDb(); ready(d);
  const now = T0 + 11 * W;
  run(d, ALICE, 'exitBook', { item: 'retro' }, now);
  const id = viewOf(d, 'Alice', now).exit!.retro.booked!.id;
  assert.equal(status(() => run(d, KEN, 'exitScore', { id, scores: five(4).slice(0, 4) }, now)), 403);
  assert.equal(status(() => run(d, JM, 'exitScore', { id, scores: five(4) }, now)), 400, '复盘是 4 项');
  const r = run(d, JM, 'exitScore', { id, scores: [4, 4, 3, 3].map((s) => ({ s, c: '' })) }, now);
  assert.deepEqual([r.avg, r.passed], [3.5, true]);
  assert.equal(viewOf(d, 'Alice', now).exit!.retro.state, 'passed');
  assert.equal(DEFAULT_EXIT.retro.rubric.items.length, 4); assert.equal(DEFAULT_EXIT.case.rubric.items.length, 5);
});

/* 把三项都考过 */
function passAll(d: Database.Database, now: number) {
  const e = run(d, ALICE, 'examStart', {}, now) as { id: number; questions: { id: string }[] };
  const key = Object.fromEntries(getExam(d, e.id)!.qs.map((q) => [q.id, q.answer]));
  run(d, ALICE, 'examSubmit', { id: e.id, answers: Object.fromEntries(e.questions.map((q) => [q.id, key[q.id]])) }, now + 60_000);
  run(d, ALICE, 'exitBook', { item: 'case' }, now); run(d, ALICE, 'exitBook', { item: 'retro' }, now);
  const x = viewOf(d, 'Alice', now).exit!;
  run(d, JM, 'exitScore', { id: x.caseItem.booked!.id, scores: five(4) }, now + DAY);
  run(d, JM, 'exitScore', { id: x.retro.booked!.id, scores: five(4).slice(0, 4) }, now + DAY);
  return x.caseItem.booked!.id;
}

test('验收:三项都通过 → 自动「已转正」;PM 级别还空着的定为 Project Coordinator,已经有级别的不动', () => {
  const d = newDb(); ready(d);
  const now = T0 + 11 * W;
  const caseId = passAll(d, now);
  let x = viewOf(d, 'Alice', now + DAY).exit!;
  assert.deepEqual([x.exam.state, x.retro.state, x.caseItem.state, x.status], ['passed', 'passed', 'booked', 'novice'], '案例还差一位评审');
  assert.equal(getProbation(d, 'Alice'), null);
  assert.equal(trainUser(d, 'Alice')!.pmLevel, '');
  run(d, FW, 'exitScore', { id: caseId, scores: five(4) }, now + 2 * DAY);
  x = viewOf(d, 'Alice', now + 2 * DAY).exit!;
  assert.equal(x.allPassed, true);
  assert.equal(x.status, 'confirmed');
  assert.equal(x.unlocked, false);
  assert.deepEqual([x.exam.state, x.caseItem.state, x.retro.state], ['passed', 'passed', 'passed']);
  const p = getProbation(d, 'Alice')!;
  assert.equal(p.status, 'confirmed'); assert.equal(p.at, now + 2 * DAY); assert.match(p.note, /Project Coordinator/);
  assert.equal(trainUser(d, 'Alice')!.pmLevel, 'coord');
  assert.deepEqual(probationLog(d, 'Alice').map((l) => l.action), ['confirmed']);
  reconcile(d, 'Alice', 'JM', now + 3 * DAY);
  assert.equal(probationLog(d, 'Alice').length, 1, '不重复记');
  /* 转正以后:不再提醒超时、不能再约考核、不能被结束试用 */
  const v = viewOf(d, 'Alice', now + 30 * W);
  assert.equal(v.exit!.overdueDays, 0);
  assert.ok(v.stages.every((s) => s.overdueDays === 0));
  assert.equal(status(() => run(d, ALICE, 'exitBook', { item: 'case' }, now + 3 * DAY)), 400);
  assert.equal(status(() => run(d, JM, 'probEnd', { user: 'Alice', note: 'x' }, now + 3 * DAY)), 400);
  /* 已经有级别的(有经验的新人,PD 先给了 PM):不降成 Coordinator */
  const d2 = newDb(); ready(d2); setPmLevel(d2, 'Alice', 'pm');
  const c2 = passAll(d2, now);
  run(d2, FW, 'exitScore', { id: c2, scores: five(4) }, now + 2 * DAY);
  assert.equal(getProbation(d2, 'Alice')!.status, 'confirmed');
  assert.equal(trainUser(d2, 'Alice')!.pmLevel, 'pm');
});

test('第 12 周还没出关:提醒 PD / BD;延长到某天 → 到那天之前不提醒;结束试用要写原因;只有 PD / BD', () => {
  const d = newDb();
  novice(d, { persp: 1 });
  const at = (n: number) => T0 + n;
  let v = viewOf(d, 'Alice', at(3 * W + DAY));
  assert.deepEqual([v.exit!.week, v.exit!.weeks, v.exit!.overdueDays], [4, 12, 0], '第 4 周 / 共 12 周');
  assert.equal(v.exit!.due, T0 + 12 * W);
  assert.deepEqual(probAlerts([v]), []);
  v = viewOf(d, 'Alice', at(12 * W + 2 * DAY + 1000));
  assert.equal(v.exit!.overdueDays, 3);
  const al = probAlerts([v]);
  assert.equal(al.length, 1); assert.equal(al[0].user, 'Alice'); assert.equal(al[0].days, 3); assert.equal(al[0].checks.filter((c) => !c.met).length, 4);
  const now = at(12 * W + 2 * DAY + 1000);
  const day = (ms: number) => { const x = new Date(ms); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  assert.equal(status(() => run(d, KEN, 'probExtend', { user: 'Alice', until: day(now + 14 * DAY) }, now)), 403);
  assert.equal(status(() => run(d, KEN, 'probEnd', { user: 'Alice', note: 'x' }, now)), 403);
  assert.equal(status(() => run(d, JM, 'probExtend', { user: 'Alice', until: day(now - DAY) }, now)), 400, '要在今天之后');
  assert.equal(status(() => run(d, JM, 'probExtend', { user: 'Bob', until: day(now + 14 * DAY) }, now)), 400, '不在新人期');
  run(d, JM, 'probExtend', { user: 'Alice', until: day(now + 14 * DAY), note: '动画项目延期,多给两周' }, now);
  v = viewOf(d, 'Alice', now + DAY);
  assert.equal(v.exit!.status, 'novice'); assert.equal(v.exit!.overdueDays, 0); assert.ok(v.exit!.extendedTo! > now + 13 * DAY);
  assert.deepEqual(probAlerts([v]), []);
  v = viewOf(d, 'Alice', now + 16 * DAY);
  assert.ok(v.exit!.overdueDays > 0, '延长的日期也过了,又提醒');
  assert.equal(status(() => run(d, JM, 'probEnd', { user: 'Alice', note: '' }, now + 16 * DAY)), 400, '要写原因');
  run(d, FW, 'probEnd', { user: 'Alice', note: '三个月没到可协助' }, now + 16 * DAY);
  v = viewOf(d, 'Alice', now + 17 * DAY);
  assert.equal(v.exit!.status, 'ended'); assert.equal(v.exit!.overdueDays, 0); assert.equal(v.exit!.unlocked, false);
  assert.deepEqual(probAlerts([v]), []);
  assert.equal(trainUser(d, 'Alice')!.disabled, false, '结束试用只记录,不停用账号');
  assert.equal(status(() => run(d, JM, 'probEnd', { user: 'Alice', note: 'x' }, now + 17 * DAY)), 400);
  assert.equal(status(() => run(d, JM, 'moduleScore', { user: 'Alice', module: 'm1', scores: five(4) }, now + 17 * DAY)), 409);
  /* 记错了:PD / BD 可以再延长(恢复) */
  run(d, JM, 'probExtend', { user: 'Alice', until: day(now + 40 * DAY) }, now + 18 * DAY);
  assert.equal(viewOf(d, 'Alice', now + 19 * DAY).exit!.status, 'novice');
  assert.deepEqual(probationLog(d, 'Alice').map((l) => [l.action, l.by]), [['extended', 'JM'], ['ended', 'FW'], ['extended', 'JM']]);
  /* 周数可改 */
  setConfigPart(d, 'exit', { ...DEFAULT_EXIT, weeks: 16 }, 'JM', T0);
  assert.equal(getConfig(d).exit.weeks, 16);
});

test('答案与评分要点不下发给学员;设置保存前校验', () => {
  const r = redactKeys(cfg0);
  assert.ok(cfg0.modules[0].keyZh.includes('参考清单') && cfg0.exit.case.keyZh.includes('评审看什么'));
  assert.ok(r.modules.every((m) => m.keyZh === '' && m.keyEn === '') && r.exit.case.keyZh === '' && r.exit.case.keyEn === '');
  assert.ok(cfg0.modules[0].briefZh.includes('WhatsApp') && r.modules.every((m) => m.briefZh === '' && m.briefEn === ''), '必修模块的演练题是限时做的,不提前发给学员');
  assert.ok(r.modules.every((m) => m.descZh && m.descEn && !/[\u4e00-\u9fff]/.test(m.descEn)), '一句话说明照发');
  assert.ok(r.exit.case.briefZh.includes('Riverfront') && r.exit.retro.briefZh.includes('6 个问题'), '解锁后:案例题目、复盘模板照发');
  assert.equal(redactKeys(cfg0, false).exit.case.briefZh, '', '没解锁:案例题目不发');
  assert.equal(r.modules[0].rubric.items.length, 5);
  for (const m of cfg0.modules) for (const it of m.rubric.items) assert.ok(it.en && it.a.every((a) => a.zh && a.en && !/[一-鿿]/.test(a.en)), `${m.id} ${it.zh}`);
  for (const it of [...cfg0.exit.case.rubric.items, ...cfg0.exit.retro.rubric.items]) assert.ok(it.a.every((a) => a.zh && a.en && !/[一-鿿]/.test(a.en)), it.zh);
  const d = newDb();
  assert.throws(() => setConfigPart(d, 'exit', { ...DEFAULT_EXIT, weeks: 0 }, 'JM', T0), /1 – 52/);
  assert.throws(() => setConfigPart(d, 'exit', { ...DEFAULT_EXIT, exam: { ...DEFAULT_EXIT.exam, pass: 120 } }, 'JM', T0));
  assert.throws(() => setConfigPart(d, 'exit', { ...DEFAULT_EXIT, exam: { nG: 0, nBiz: 0, minutes: 30, pass: 80 } }, 'JM', T0));
  assert.throws(() => setConfigPart(d, 'exit', { ...DEFAULT_EXIT, retro: { ...DEFAULT_EXIT.retro, avg: 9 } }, 'JM', T0));
  assert.throws(() => setConfigPart(d, 'modules', [], 'JM', T0));
  assert.throws(() => setConfigPart(d, 'modules', [{ ...DEFAULT_MODULES[0], rubric: { items: [] } }], 'JM', T0));
  setConfigPart(d, 'exit', { ...DEFAULT_EXIT, exam: { nG: 4, nBiz: 3, minutes: 45, pass: 75 } }, 'JM', T0);
  assert.deepEqual(getConfig(d).exit.exam, { nG: 4, nBiz: 3, minutes: 45, pass: 75 });
  setConfigPart(d, 'modules', DEFAULT_MODULES.slice(0, 2), 'JM', T0);
  assert.equal(getConfig(d).modules.length, 2);
  /* REQ-091:实操任务少了一个(m3 被删)→ M3 就没有实操任务,只看过关检查;前提还是 M0、M3、M5、M7 这 4 个 */
  const mv = modViews(getConfig(d).mods, { opens: [], checks: [], waive: null }, { m1: 'todo', m2: 'todo' }, {}, true);
  assert.equal(mv.find((x) => x.id === 'M3')!.task, '');
  assert.equal(mv.find((x) => x.id === 'M7')!.task, 'm1');
  assert.equal(coreCheck(mv, null).need, 4);
  setConfigPart(d, 'assessors', { mentors: ['JM', 'JM', ''], case: ['JM', 'FW'], retro: [] }, 'JM', T0);
  assert.deepEqual(getConfig(d).assessors, { mentors: ['JM'], case: ['JM', 'FW'], retro: [] });
  assert.equal(quizInfo(d)[G_BANK_KEY], undefined);
  assert.equal(rotStage('persp').gate.length, 1);
  assert.deepEqual(exitView(cfg0, { noviceStart: null, assess: [] }, personView(cfg0, empty({ noviceStart: null }), {}, {}, null, T0), EMPTY_EXIT, T0).status, 'none');
  assert.equal(MOD_KEY('m1'), 'mod.m1'); assert.equal(EXAM_KEY, 'exit.exam'); assert.equal(CASE_KEY, 'exit.case'); assert.equal(RETRO_KEY, 'exit.retro');
});

test('用户改名:试用期状态、笔试、还没出结果的评审打分、带教人 / 评审人名单都跟着改(记录不丢)', () => {
  const d = newDb(); ready(d);
  const now = T0 + 11 * W;
  setConfigPart(d, 'assessors', { mentors: ['FW'], case: ['JM', 'FW'], retro: [] }, 'JM', T0);
  const caseId = passAll(d, now);                       // JM 打了案例,还差 FW
  run(d, JM, 'probExtend', { user: 'Alice', until: '2099-01-01', note: 'x' }, now);
  /* db.ts 改名时做的事(这里只做培训这几张表):Alice → Alice Tan;FW → Feng */
  const ren = (a: string, b: string) => {
    d.prepare('UPDATE users SET name = ? WHERE name = ?').run(b, a);
    d.prepare('UPDATE users SET mentor = ? WHERE mentor = ?').run(b, a);
    for (const t of ['tr_tracks', 'tr_placement', 'tr_passes', 'skill_levels']) d.prepare(`UPDATE OR IGNORE ${t} SET user = ? WHERE user = ?`).run(b, a);
    d.prepare('UPDATE tr_assess SET user = ? WHERE user = ?').run(b, a);
    rename068(d, a, b);
    rename091(d, a, b);   // REQ-091:过关检查的记录跟着走
  };
  ren('Alice', 'Alice Tan'); ren('FW', 'Feng');
  assert.deepEqual(getConfig(d).assessors, { mentors: ['Feng'], case: ['JM', 'Feng'], retro: [] });
  let x = viewOf(d, 'Alice Tan', now + DAY).exit!;
  assert.equal(x.exam.attempts.length, 1, '笔试记录跟着走');
  assert.equal(x.probation!.status, 'extended'); assert.equal(probationLog(d, 'Alice Tan').length, 1);
  assert.deepEqual([x.exam.state, x.retro.state, x.caseItem.state], ['passed', 'passed', 'booked']);
  assert.deepEqual(x.caseItem.scored, ['JM']);
  /* 改了名的评审接着打分 → 出结果 → 转正 */
  run(d, { name: 'Feng', admin: true, mentees: [] }, 'exitScore', { id: caseId, scores: five(4) }, now + 2 * DAY);
  x = viewOf(d, 'Alice Tan', now + 2 * DAY).exit!;
  assert.equal(x.status, 'confirmed');
  assert.equal(getProbation(d, 'Alice'), null);
  assert.equal(listExams(d, 'Alice').length, 0);
});
