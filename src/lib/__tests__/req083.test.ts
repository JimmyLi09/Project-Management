/* REQ-083 · 新人培训的管理内容只给 PD / BD(含 FW:FW 的账号就是 PD 权限,不新增角色);PM 只看「我的培训」和「待我评估」。
   验收(文档 §3):
   · PD / BD / FW:原来的内容都在;
   · 带着人的 Senior PM(JM):/api/train 里没有能力矩阵、调级记录、题库数量、「还没出题」提示、别人的课程记录;
     「待我评估」只有自己带的人;定级、签核、开下一级路径照常能用,看得到评分表和答案要点;
   · 不带人的 Senior PM、新人:只有自己的;
   · 能力矩阵接口、题库(看全部和保存)、课程点名和考核、路径配置保存:403,数据没有变化;
   · 被排进某门课的 PM:拿得到自己那门课的点名和考核(只读);
   · 旧培训路径(REQ-036):管理只有 PD / BD,Senior PM 改题收回;
   · 文案中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-083-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle, canMaintainQuiz, canSeeMatrix, meOf, quizForMaintainer, saveQuizAs } = await import('../../server/train062.ts');
const { getConfig, getQuiz } = await import('../../server/trainStore.ts');
const L = await import('../../server/training.ts');
const { canManageTraining, configForLearner } = await import('../train083.ts');
const { TRAIN_BIZ_KEYS, defaultConfig } = await import('../train.ts');
const { canEditTraining } = await import('../permissions.ts');
type Bundle = ReturnType<typeof bundle>;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'director'), BD = U('BD', 'bd');
const JM = U('JM', 'pm');        // Senior PM,带 Alice、Kai、Dylan
const SKYE = U('Skye', 'pm');    // Senior PM,不带人
const ALICE = U('Alice', 'pm');  // 新人(带教人 JM)
const KAI = U('Kai', 'pm');      // 新人(带教人 JM)
const BOB = U('Bob', 'pm');      // 新人(带教人 PD,不是 JM 带的)
const EVE = U('Eve', 'pm');      // 职位级别为空,不在培训里
const DYLAN = U('Dylan', 'member');   // 不是 PM 角色,但已经有带教人(JM)
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, BD, JM, SKYE, ALICE, KAI, BOB, EVE, DYLAN, CANDY]) createUser(`t083_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const NOW = Date.now();
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof TrainError ? e.status : e instanceof L.LegacyError ? e.status : 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: typeof PD, b: Record<string, unknown>) => act(me, b, NOW);
/* 管理用的那些表,整张导出来比对「数据没有变化」 */
const snap = () => JSON.stringify(['skill_levels', 'skill_log', 'tr_config', 'tr_attend', 'tr_assess', 'tr_quiz', 'tr_tracks', 'tr_marks', 'training_paths'].map((t) => {
  try { return [t, d.prepare(`SELECT * FROM ${t}`).all()]; } catch { return [t, null]; }
}).concat([['users', d.prepare('SELECT name, role, position, pm_level, mentor, novice_start FROM users ORDER BY id').all()], ['gate', d.prepare("SELECT value FROM app_settings WHERE key = 'assignGate062'").all()]]));

/* ── 准备:全部用 PD 的账号走接口做(顺便证明 PD 的功能照常) ── */
const cfg0 = getConfig(d);
const COURSE = cfg0.courses.find((c) => c.exam === 'pass' || c.exam === 'rubric')!;
const QUIZ_KEY = `${TRAIN_BIZ_KEYS[0]}.${cfg0.biz[TRAIN_BIZ_KEYS[0]][0].id}.${cfg0.biz[TRAIN_BIZ_KEYS[0]][0].gate.find((g) => g.kind === 'quiz')!.id}`;
const Q = [{ id: 'q1', kind: 'single', q: '效果图第一步是什么? | First step?', options: [{ key: 'A', text: '看图纸 Read the drawings' }, { key: 'B', text: '直接建模 Start modelling' }], answer: ['A'] }];
let legacyId = '';

test('准备 · PD / BD / FW 的功能和原来一样:定 PM 级别、指定带教人、开始新人期、排课、点名、出题、建旧培训路径', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'senior'], ['Alice', 'coord'], ['Kai', 'coord'], ['Bob', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const [who, m] of [['Alice', 'JM'], ['Kai', 'JM'], ['Dylan', 'JM'], ['Bob', 'PD']] as const) assert.equal(status(() => run(FW, { op: 'setMentor', user: who, mentor: m })), 200, `${who} ← ${m}`);
  for (const who of ['Alice', 'Kai', 'Bob']) assert.equal(status(() => run(BD, { op: 'startNovice', user: who })), 200, who);
  assert.equal(status(() => run(PD, { op: 'openTrack', user: 'Dylan', biz: TRAIN_BIZ_KEYS[5] })), 200, '不是 PM 角色的人(Engineer)也可以有业务路径和带教人');
  assert.equal(status(() => run(PD, { op: 'setLevel', user: 'Skye', biz: TRAIN_BIZ_KEYS[0], level: 3, reason: '上线初始化' })), 200);
  assert.equal(status(() => run(PD, { op: 'config', part: 'courses', value: getConfig(d).courses.map((c) => (c.id === COURSE.id ? { ...c, participants: ['Alice', 'Skye', 'Kai'] } : c)) })), 200);
  const lesson = COURSE.lessons[0];
  if (lesson) {
    assert.equal(status(() => run(FW, { op: 'attend', course: COURSE.id, lesson: lesson.id, user: 'Alice', status: 'present' })), 200, 'FW 点名');
    assert.equal(status(() => run(PD, { op: 'attend', course: COURSE.id, lesson: lesson.id, user: 'Skye', status: 'absent' })), 200);
  }
  assert.equal(status(() => saveQuizAs(PD, QUIZ_KEY, { questions: Q })), 200, 'PD 出题');
  assert.equal(status(() => saveQuizAs(FW, QUIZ_KEY, { questions: Q, passScore: 70 })), 200, 'FW 改题、改及格线');
  assert.equal(getQuiz(d, QUIZ_KEY).passScore, 70);
  legacyId = L.createPath({ title: '旧路径 A', role: 'pm', steps: [{ id: 's1', kind: 'note', title: '读一读', note: 'x' }], quiz: [{ id: 'q1', kind: 'single', q: '1+1', options: [{ key: 'A', text: '2' }, { key: 'B', text: '3' }], answer: ['A'] }] } as never, 'PD').id;
  L.markStep(legacyId, 'Alice', 's1', true);
  L.markStep(legacyId, 'JM', 's1', true);
});

test('验收 · PD / BD / FW:/api/train 的内容都在(能力矩阵、调级记录、题库数量、提示、全部人的课程记录、完整的路径配置)', () => {
  for (const me of [PD, BD, FW]) {
    const b = bundle(me, NOW);
    assert.equal(b.me.admin, true, me.name);
    assert.ok(b.me.matrix && b.me.quiz, `${me.name} 的两个开关`);
    const names = (b.matrix || []).map((r) => r.name);
    for (const n of ['JM', 'Skye', 'Alice', 'Kai', 'Bob', 'Eve', 'Dylan']) assert.ok(names.includes(n), `${me.name} 的矩阵里有 ${n}`);
    assert.ok(b.log.length > 0, '调级记录');
    assert.ok(Object.keys(b.bank).length > 0, '题库数量');
    assert.equal(b.quizInfo[QUIZ_KEY]?.n, 1);
    assert.ok(b.warn.noquiz.length > 0, '「还没出题」提示');
    assert.ok(b.users.length >= 11, '带教人下拉用的名单');
    assert.equal(Object.keys(b.config.biz).length, 7);
    assert.ok(b.config.main.length > 0 && b.config.promo.length > 0);
    assert.deepEqual(b.config.courses.find((c) => c.id === COURSE.id)!.participants, ['Alice', 'Skye', 'Kai']);
    assert.ok(b.courses.attend.some((a) => a.user === 'Alice') && b.courses.attend.some((a) => a.user === 'Skye'), '所有人的点名');
    assert.equal(canSeeMatrix(meOf(d, me)), true);
    assert.equal(canMaintainQuiz(meOf(d, me)), true);
    assert.equal(status(() => quizForMaintainer(me, QUIZ_KEY, NOW)), 200);
  }
});

/* 不是 PD / BD 的人:这些东西一律不发 */
function assertNoAdminData(b: Bundle, who: string) {
  assert.equal(b.me.admin, false, who);
  assert.equal(b.me.matrix, false, `${who}:能力矩阵的开关`);
  assert.equal(b.me.quiz, false, `${who}:题库的开关`);
  assert.equal(b.matrix, null, `${who}:能力矩阵`);
  assert.deepEqual(b.log, [], `${who}:调级记录`);
  assert.deepEqual(b.assess, [], `${who}:矩阵用的评估记录`);
  assert.deepEqual(b.bank, {}, `${who}:题库数量`);
  assert.deepEqual(b.quizInfo, {}, `${who}:每份测验几题`);
  assert.deepEqual(b.warn, { noquiz: [], empty: [] }, `${who}:「还没出题 / 空板块」提示`);
  assert.deepEqual(b.users, [], `${who}:带教人下拉用的名单`);
  assert.deepEqual(b.probation, [], `${who}:到期没出关的人`);
  assert.equal(b.gateOn, false, `${who}:派项目限制的开关`);
  assert.deepEqual(b.config.promo, [], `${who}:晋级条件`);
  assert.deepEqual(b.config.assessors.mentors, [], `${who}:带教人名单`);
  assert.ok(b.config.courses.every((c) => c.participants.length === 1 && c.participants[0] === who), `${who}:课程名单里只有自己`);
  assert.ok(b.courses.attend.every((a) => a.user === who), `${who}:别人的点名`);
  assert.ok(b.courses.exams.every((a) => a.user === who), `${who}:别人的课程考核`);
  assert.ok(Object.values(b.courses.autoLevels).every((m) => Object.keys(m).every((n) => n === who)), `${who}:别人的级别`);
  assert.ok(!b.queue.some((q) => q.kind === 'cexam'), `${who}:课程考核只有 PD / BD 录`);
  const text = JSON.stringify(b);
  assert.ok(!text.includes('"promo"') || text.includes('"promo":[]'), `${who}:晋级条件不在返回里`);
}

test('验收 · JM(Senior PM,带着人):没有能力矩阵、题库数量、别人的课程记录;「待我评估」和带的人照旧,看得到评分表和答案要点', () => {
  const b = bundle(JM, NOW);
  assertNoAdminData(b, 'JM');
  assert.deepEqual(b.me.mentees.sort(), ['Alice', 'Dylan', 'Kai']);
  assert.deepEqual(b.people.map((v) => v.user).sort(), ['Alice', 'Dylan', 'Kai'], '只有自己带的人(Bob 是 PD 带的)');
  assert.ok(b.queue.length > 0 && b.queue.every((q) => ['Alice', 'Kai', 'Dylan'].includes(q.user)), '待我评估只有自己带的人');
  assert.ok(b.queue.some((q) => q.kind === 'placement' && q.user === 'Alice'), 'Alice 等定级');
  assert.equal(b.me.keys, true, '带教人看得到答案和评分要点');
  const full = getConfig(d);
  assert.deepEqual(b.config.rubrics, full.rubrics, '评分表');
  assert.deepEqual(b.config.modules, full.modules, '必修模块的题目和评分要点(REQ-068 的规则不变)');
  assert.deepEqual(b.config.exit, full.exit, '出关考核的评分表和答案要点');
  assert.deepEqual(b.config.pass, full.pass);
  /* 路径配置:只有自己和带的人在走的路径(打分时要按步骤找评分表) */
  assert.deepEqual(b.config.main, full.main, '带的人在新人期 → 主线');
  const tracks = new Set(b.people.flatMap((v) => v.stages.map((s) => s.track)));
  assert.deepEqual(Object.keys(b.config.biz).sort(), [...tracks].filter((x) => x !== 'main').sort(), '业务路径只有带的人在走的那几条');
  assert.ok(Object.keys(b.config.biz).includes(TRAIN_BIZ_KEYS[5]), 'Dylan 的那条');
  assert.deepEqual(b.config.courses, [], 'JM 自己没被排课');
  assert.equal(canSeeMatrix(meOf(d, JM)), false, '能力矩阵接口 403 用的判断');
  assert.equal(canMaintainQuiz(meOf(d, JM)), false);
  assert.equal(meOf(d, JM).eligible, true, '「能当带教人」这件事没变,只是不再让人多看到任何东西');
});

test('验收 · 不带人的 Senior PM(Skye):只有自己的;被排进了一门课 → 拿得到自己的点名(只读)', () => {
  const b = bundle(SKYE, NOW);
  assertNoAdminData(b, 'Skye');
  assert.deepEqual(b.people, []);
  assert.deepEqual(b.queue, []);
  assert.equal(b.mine, null, '不在新人期,也没有加开的业务路径');
  assert.deepEqual(b.config.main, []);
  assert.deepEqual(b.config.biz, {});
  assert.deepEqual(b.config.courses.map((c) => [c.id, c.participants]), [[COURSE.id, ['Skye']]], '只有自己参加的那门课,名单里只有自己');
  if (COURSE.lessons[0]) assert.deepEqual(b.courses.attend.map((a) => [a.user, a.status]), [['Skye', 'absent']]);
  assert.equal(b.me.keys, false);
  assert.ok(b.config.modules.every((m) => !m.keyZh && !m.keyEn && !m.briefZh), '答案要点照原来的规则不给');
});

test('验收 · 新人(Alice):自己各业务的级别和每一关都看得到;没有别人的东西;职位级别为空、不在培训里的 PM(Eve)和 Sales 什么都没有', () => {
  const b = bundle(ALICE, NOW);
  assertNoAdminData(b, 'Alice');
  assert.ok(b.mine && b.mine.stages.length > 0, '自己的关卡');
  assert.equal(b.mine!.user, 'Alice');
  assert.ok(b.mine!.exit, '全业务轮岗 / 出关考核(REQ-068)');
  assert.deepEqual(b.people, []);
  assert.deepEqual(b.queue, []);
  assert.deepEqual(b.config.courses.map((c) => c.participants), [['Alice']]);
  if (COURSE.lessons[0]) assert.deepEqual(b.courses.attend.map((a) => [a.user, a.status]), [['Alice', 'present']]);
  for (const me of [EVE, CANDY]) {
    const x = bundle(me, NOW);
    assertNoAdminData(x, me.name);
    assert.equal(x.mine, null);
    assert.deepEqual([x.people, x.queue, x.config.courses, x.config.main, Object.keys(x.config.biz)], [[], [], [], [], []], me.name);
  }
});

test('验收 · 接口 403:能力矩阵的操作、课程点名和考核、路径配置保存、派项目开关 —— PM(带人的、不带人的、新人)都被拒,数据没有变化', () => {
  const before = snap();
  const lesson = COURSE.lessons[0]?.id || 'l1';
  const cfg = getConfig(d);
  const ops: Record<string, unknown>[] = [
    { op: 'setLevel', user: 'Alice', biz: TRAIN_BIZ_KEYS[0], level: 3, reason: 'x' },
    { op: 'initLevels', rows: [{ user: 'Alice', biz: TRAIN_BIZ_KEYS[0], level: 3 }], reason: 'x' },
    { op: 'setPmLevel', user: 'Alice', level: 'pm' },
    { op: 'setMentor', user: 'Alice', mentor: 'Skye' },
    { op: 'startNovice', user: 'Eve' },
    { op: 'promoCheck', user: 'Alice', item: 'coord-pm.x', done: true },
    { op: 'gate', on: true },
    { op: 'attend', course: COURSE.id, lesson, user: 'Alice', status: 'absent' },
    { op: 'attend', course: COURSE.id, lesson, user: 'Skye', status: 'present' },
    { op: 'courseExam', course: COURSE.id, user: 'Alice', passed: true, scores: [5, 5, 5, 5].map((s) => ({ s, c: '' })) },
    { op: 'courseExam', course: COURSE.id, user: 'Kai', passed: true, scores: [5, 5, 5, 5].map((s) => ({ s, c: '' })) },
    ...(['main', 'biz', 'rubrics', 'pass', 'courses', 'promo', 'modules', 'exit', 'assessors'] as const).map((part) => ({ op: 'config', part, value: (cfg as unknown as Record<string, unknown>)[part] })),
  ];
  for (const me of [JM, SKYE, ALICE, EVE, DYLAN, CANDY]) {
    for (const o of ops) assert.equal(status(() => run(me, o)), 403, `${me.name} · ${o.op}${o.part ? ' ' + o.part : ''}`);
  }
  assert.equal(snap(), before, '被拒的操作没有改任何数据');
  const m = msg(() => run(JM, { op: 'attend', course: COURSE.id, lesson, user: 'Alice', status: 'absent' }));
  assert.ok(CJK.test(m) && /PD \/ BD/.test(m) && /Only PD \/ BD/.test(m), `点名的提示中英两套:${m}`);
  const m2 = msg(() => run(JM, { op: 'courseExam', course: COURSE.id, user: 'Alice', passed: true }));
  assert.ok(CJK.test(m2) && /Only PD \/ BD/.test(m2), `课程考核的提示中英两套:${m2}`);
});

test('验收 · 接口 403:题库(看全部、保存、改及格线)—— Senior PM 原来能改题,这次收回;PD / BD / FW 照常', () => {
  const before = snap();
  for (const me of [JM, SKYE, ALICE, EVE, DYLAN, CANDY]) {
    assert.equal(status(() => quizForMaintainer(me, QUIZ_KEY, NOW)), 403, `${me.name} 看全量(带答案)`);
    assert.equal(status(() => saveQuizAs(me, QUIZ_KEY, { questions: [{ ...Q[0], q: '改了' }] }, NOW)), 403, `${me.name} 保存`);
    assert.equal(status(() => saveQuizAs(me, QUIZ_KEY, { questions: Q, passScore: 10 }, NOW)), 403, `${me.name} 改及格线`);
    assert.equal(status(() => quizForMaintainer(me, '__g', NOW)), 403, `${me.name} 通用规则题库`);
  }
  assert.equal(snap(), before);
  assert.deepEqual([getQuiz(d, QUIZ_KEY).questions[0].q, getQuiz(d, QUIZ_KEY).passScore], [Q[0].q, 70]);
  const m = msg(() => quizForMaintainer(JM, QUIZ_KEY, NOW));
  assert.ok(CJK.test(m) && /Only PD \/ BD/.test(m) && !/带教人|mentors/.test(m), `提示中英两套,不再提带教人:${m}`);
});

test('带教人做评估用的东西不能断:签核面谈、定级、给自己带的人开下一级业务路径;别人带的人 403', () => {
  /* Alice 自己交自评 → JM 签核面谈 → JM 定级 */
  const s0 = bundle(ALICE, NOW).mine!.stages.find((s) => s.sid === 's0' && s.track === 'main')!;
  const self = s0.steps.find((x) => x.def.kind === 'self')!, talk = s0.steps.find((x) => x.def.kind === 'task' && !x.def.project);
  assert.equal(status(() => run(ALICE, { op: 'mark', key: self.key, done: true, answers: { [TRAIN_BIZ_KEYS[0]]: 'done' } })), 200, '新人自己交自评');
  if (talk) {
    assert.equal(status(() => run(SKYE, { op: 'signTask', user: 'Alice', key: talk.key })), 403, '不是带教人');
    assert.equal(status(() => run(JM, { op: 'signTask', user: 'Alice', key: talk.key, comment: '聊过了' })), 200, 'JM 签核面谈');
  }
  const bizs = TRAIN_BIZ_KEYS.slice(0, 2);
  /* REQ-093:定级变成五步 —— 第 2 步摸底测验、第 3 步管理案例题没做(也没被 PD / BD 跳过)之前还不能填定级结果;
     带教人自己不能跳过(403),PD 跳过以后带教人照旧可以定级 */
  assert.equal(bundle(JM, NOW).queue.find((x) => x.kind === 'placement' && x.user === 'Alice')!.ready, false, '第 2、3 步还没做');
  assert.equal(status(() => run(JM, { op: 'placement', user: 'Alice', bizs, levels: {} })), 409);
  for (const step of ['probe', 'case']) {
    assert.equal(status(() => run(JM, { op: 'placeSkip', user: 'Alice', step, reason: '带教人想跳过' })), 403, '跳过只有 PD / BD');
    assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Alice', step, reason: '测试：这两步先跳过' })), 200);
  }
  const q = bundle(JM, NOW).queue.find((x) => x.kind === 'placement' && x.user === 'Alice')!;
  assert.equal(q.ready, true, '可以定级了');
  assert.ok(q.self, '定级时看得到新人的自评');
  assert.equal(status(() => run(SKYE, { op: 'placement', user: 'Alice', bizs, levels: {} })), 403);
  assert.equal(status(() => run(JM, { op: 'placement', user: 'Bob', bizs, levels: {} })), 403, 'Bob 是 PD 带的');
  assert.equal(status(() => run(JM, { op: 'placement', user: 'Alice', bizs, levels: { [bizs[0]]: 2 }, comment: '做过效果图' })), 200, 'JM 定级');
  const a = bundle(ALICE, NOW).mine!;
  assert.deepEqual(a.selected.slice().sort(), bizs.slice().sort(), '主业务');
  /* 开下一级业务路径 */
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Kai', biz: TRAIN_BIZ_KEYS[3] })), 200, '给自己带的人开');
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Dylan', biz: TRAIN_BIZ_KEYS[4] })), 200, '带的人不是 PM 角色也一样');
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Bob', biz: TRAIN_BIZ_KEYS[3] })), 403, '别人带的人');
  assert.equal(status(() => run(SKYE, { op: 'openTrack', user: 'Kai', biz: TRAIN_BIZ_KEYS[2] })), 403);
  /* 开了以后,JM 拿到的路径配置里跟着多出这条(打分时要用) */
  assert.ok(Object.keys(bundle(JM, NOW).config.biz).includes(TRAIN_BIZ_KEYS[3]));
  /* 按评分表打分(REQ-068 的必修模块):带教人照常能打,打分时拿得到评分表和答案要点 */
  const mod = getConfig(d).modules[0];
  const sc = mod.rubric.items.map(() => ({ s: 4, c: '' }));
  assert.equal(status(() => run(SKYE, { op: 'moduleScore', user: 'Kai', module: mod.id, scores: sc })), 403, '不是带教人');
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Bob', module: mod.id, scores: sc })), 403, 'Bob 是 PD 带的');
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Kai', module: mod.id, scores: sc, comment: '讲得清楚' })), 200, 'JM 按评分表打分');
  const jm = bundle(JM, NOW);
  assert.equal(jm.people.find((v) => v.user === 'Kai')!.exit!.modules.find((m) => m.id === mod.id)!.state, 'passed');
  assert.deepEqual(jm.config.modules.find((m) => m.id === mod.id), mod, '评分表、题目、答案要点(keyZh / keyEn)原样给带教人');
  /* 不带人的 Skye、还在新人期的 Alice:答案要点照 REQ-068 原来的规则不给 */
  for (const me of [SKYE, ALICE]) assert.ok(bundle(me, NOW).config.modules.every((m) => !m.keyZh && !m.keyEn), `${me.name} 拿不到答案要点`);
  /* 定级以后 JM 仍然拿不到能力矩阵 */
  assert.equal(bundle(JM, NOW).matrix, null);
});

test('自己各业务的级别:原来在能力矩阵里看自己那一行,现在跟着「我的培训」发(只有自己的 7 个;不在矩阵名单里的人和 PD / BD 没有)', () => {
  const lv = (me: typeof PD) => bundle(me, NOW).myLevels;
  /* Skye:不带人、不在培训里的 Senior PM,PD 给她定过效果图 = 可独立 */
  const skye = lv(SKYE)!;
  assert.deepEqual(Object.keys(skye).sort(), [...TRAIN_BIZ_KEYS].sort(), '7 个业务都有,没有级别的是 0');
  assert.equal(skye[TRAIN_BIZ_KEYS[0]], 3);
  assert.equal(skye[TRAIN_BIZ_KEYS[1]], 0);
  /* 和 PD 在矩阵里看到的那一行一致 */
  const row = bundle(PD, NOW).matrix!.find((r) => r.name === 'Skye')!;
  assert.deepEqual(skye, row.levels);
  /* 带人的 JM、新人 Alice、职位级别为空的 Eve、不是 PM 但有带教人的 Dylan:都只有自己的 */
  for (const me of [JM, ALICE, EVE, DYLAN]) assert.equal(Object.keys(lv(me) || {}).length, 7, me.name);
  assert.deepEqual(lv(ALICE), bundle(ALICE, NOW).mine!.levels && Object.fromEntries(TRAIN_BIZ_KEYS.map((k) => [k, bundle(ALICE, NOW).mine!.levels[k] || 0])));
  /* Sales 原来就不在矩阵名单里;PD / BD / FW 看矩阵 */
  for (const me of [CANDY, PD, BD, FW]) assert.equal(lv(me), null, me.name);
  /* 返回里除了自己的 7 个级别,没有别人的 */
  const text = JSON.stringify(bundle(SKYE, NOW));
  for (const n of ['Alice', 'Kai', 'Bob', 'Eve', 'Dylan']) assert.ok(!text.includes(`"${n}"`), `Skye 的返回里不该出现 ${n}`);
});

test('路径配置只给用得到的部分(configForLearner):没在走的路径、别人的课程名单、晋级条件、带教人名单都不给;原配置不被改动', () => {
  const cfg = defaultConfig();
  cfg.courses[0].participants = ['Alice', 'Skye'];
  cfg.courses[1].participants = ['Skye'];
  cfg.assessors = { mentors: ['JM'], case: ['PD', 'BD'], retro: ['JM'] };
  const raw = JSON.stringify(cfg);
  const a = configForLearner(cfg, 'Alice', ['main', TRAIN_BIZ_KEYS[1]]);
  assert.deepEqual(a.main, cfg.main);
  assert.deepEqual(Object.keys(a.biz), [TRAIN_BIZ_KEYS[1]]);
  assert.deepEqual(a.courses.map((c) => [c.id, c.participants]), [[cfg.courses[0].id, ['Alice']]]);
  assert.deepEqual(a.coursesNote, cfg.coursesNote, '在课程名单里 → 课程说明还在');
  assert.deepEqual(a.promo, []);
  assert.deepEqual(a.assessors, { mentors: [], case: ['PD', 'BD'], retro: ['JM'] }, '出关考核由谁评(「我的培训」里写着)还在');
  assert.deepEqual([a.rubrics, a.pass, a.exit, a.modules], [cfg.rubrics, cfg.pass, cfg.exit, cfg.modules]);
  const e = configForLearner(cfg, 'Eve', []);
  assert.deepEqual([e.main, e.biz, e.courses, e.promo, e.coursesNote], [[], {}, [], [], { zh: '', en: '' }]);
  assert.equal(JSON.stringify(cfg), raw, '不改传进来的配置');
  assert.equal(canManageTraining({ admin: true }), true);
  assert.equal(canManageTraining({ admin: false }), false);
});

test('旧培训路径(REQ-036):管理只有 PD / BD;Senior PM 改题收回;自己被指派的照常做,别人的进度不发', () => {
  /* PD:全部 */
  const pd = L.listFor(PD);
  assert.deepEqual([pd.admin, pd.maint], [true, 'full']);
  assert.ok(pd.paths.some((p) => p.id === legacyId) && pd.progress.some((p) => p.user === 'Alice') && pd.progress.some((p) => p.user === 'JM'));
  assert.ok(pd.paths.every((p) => p.quiz.every((q) => q.answer.length === 0)), '列表一律不带答案(原来就是)');
  assert.equal(status(() => L.pathForEditor(PD, legacyId)), 200);
  assert.equal(status(() => L.pathForEditor(FW, legacyId)), 200);
  assert.equal(L.pathForEditor(BD, legacyId).quizOnly, false);
  /* JM(Senior PM,带着 Alice):以前能改题、能看带的人的进度 */
  const jm = L.listFor(JM);
  assert.deepEqual([jm.admin, jm.maint, 'mentees' in jm], [false, 'none', false], '带的人的名单不再发');
  assert.deepEqual(jm.progress.map((p) => p.user), ['JM'], '只有自己的进度');
  assert.ok(jm.paths.some((p) => p.id === legacyId), '指派给 PM 角色的路径自己还能做');
  const before = snap();
  for (const me of [JM, SKYE, ALICE, CANDY]) {
    assert.equal(status(() => L.pathForEditor(me, legacyId)), 403, `${me.name} 取带答案的全量`);
    assert.equal(status(() => L.savePathAs(me, legacyId, { quiz: [{ id: 'q1', kind: 'single', q: '改了', options: [{ key: 'A', text: '2' }, { key: 'B', text: '3' }], answer: ['B'] }] })), 403, `${me.name} 改题`);
  }
  assert.equal(snap(), before);
  const m = msg(() => L.savePathAs(JM, legacyId, { quiz: [] }));
  assert.ok(CJK.test(m) && /Only PD \/ BD/.test(m), m);
  assert.equal(status(() => L.pathForEditor(PD, 'nope')), 404);
  /* 没被指派的路径,不是 PD / BD 的人拿不到 */
  const only = L.createPath({ title: '只给 Alice', assignees: ['Alice'], steps: [], quiz: [] } as never, 'PD').id;
  assert.ok(!L.listFor(JM).paths.some((p) => p.id === only), 'JM 没被指派');
  const al = L.listFor(ALICE);
  assert.deepEqual(al.paths.find((p) => p.id === only)!.assignees, ['Alice']);
  assert.deepEqual(al.progress.map((p) => p.user), ['Alice']);
  /* PD 还能改 */
  assert.equal(status(() => L.savePathAs(PD, legacyId, { ...L.onePath(legacyId)!, title: '旧路径 A2' })), 200);
  assert.equal(L.onePath(legacyId)!.title, '旧路径 A2');
  assert.equal(canEditTraining({ name: 'JM', role: 'pm' } as never), false);
});

test('不加表、不加字段', () => {
  const cols = (t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name).join(',');
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%083%'").all() as { name: string }[]);
  assert.deepEqual(tables, []);
  assert.ok(cols('users').includes('mentor') && !/083/.test(cols('users')));
  assert.deepEqual(d.prepare("SELECT key FROM app_settings WHERE key LIKE '%083%'").all(), []);
});
