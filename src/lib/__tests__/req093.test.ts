/* REQ-093 · 入职定级五步:业务摸底测验、管理案例题;定级结果加「要修的模块 + 学习期」并生成个人计划草稿;在职的人做一次测评。
   验收(文档 §3)逐条:
   ① 升级前定过级的人:结果不变,第 2、3 步显示「没有这一步」;关卡状态、级别一个字不变;
   ② 摸底测验:用关 1 的同一份题库、关 1 没解锁也能考、只考一次;考 90 分关 1 的测验仍然没过;学员看得到分数看不到每题对错,带教人看得到;
   ③ 题库 0 题:显示「题库还没有题」;PD 跳过(不写原因不行);带教人没有这个权限(接口 403);
   ④ 管理案例题:随机抽一题没做过的在用案例;存草稿;提交后不能改;超过建议用时只标出来;
      带教人打分「我建议怎么办」1 分、其余 2 分 → 共 9 分;学员看得到 9 分、每问得分和评语,拿不到评分细则(接口也不给);
   ⑤ 定级结果:第 1 – 4 步没完成(没跳过)不能填(409);M0、M3、M5、M7 固定、去不掉,弱项对应的模块预选;
      学习期 6 周 → 生成一份 6 周的个人计划草稿,里面有选的业务和模块;已经有计划的不动那一份;
   ⑥ PD 加一个案例、停用出厂的 → 新的新人抽到新加的;带教人不能改题库(403);
   ⑦ 在职测评:只有 PD / BD 能发起;只有案例题 + 选模块;业务级别、关卡状态没有变化;不会抽到做过的案例;
   ⑧ 得分不进能力矩阵、不影响过关;别的 PM 看不到、打不了分;
   ⑨ 文案中英两套;改名跟着改;回退在测试库跑一遍。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-093-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle, quizForLearner, saveQuizAs } = await import('../../server/train062.ts');
const { addTrack, levelsOf, savePlacement, setProbation, viewOf, getConfig } = await import('../../server/trainStore.ts');
const S = await import('../../server/place093.ts');
const P92 = await import('../../server/plan092.ts');
const L = await import('../place093.ts');
const { autoArrange } = await import('../plan092.ts');
type PlaceView = import('../place093.ts').PlaceView;
type PlanSrc = import('../plan092.ts').PlanSrc;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior:Tess、Nia、Kai、Alice、Sky 的带教人
const MIA = U('Mia', 'pm');      // 另一个 Senior(不带这几个人)
const TESS = U('Tess', 'pm');    // 新人:完整走五步
const NIA = U('Nia', 'pm');      // 新人:第 2、3 步被 PD 跳过
const KAI = U('Kai', 'pm');      // 新人:已经有一份计划草稿;抽到 PD 新加的案例
const ALICE = U('Alice', 'pm');  // 升级前就定过级的新人
const SKY = U('Sky', 'pm');      // 已转正(JM 带)
const REX = U('Rex', 'pm');      // 老 PM:没有带教人
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, JM, MIA, TESS, NIA, KAI, ALICE, SKY, REX, CANDY]) createUser(`t093_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const MIN = 60000;
const MON = new Date(2026, 0, 5).getTime();          // 2026-01-05 周一
const NOW = new Date(2026, 0, 7, 10).getTime();      // 周三上午
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) { MSGS.push(e.message); return e.status; } console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const res = <T,>(me: typeof PD, b: Record<string, unknown>, at = NOW) => run(me, b, at).result as T;
const stagesOf = (who: string, at = NOW) => JSON.stringify({ st: viewOf(d, who, at).stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), lv: levelsOf(d, who) });
const rowsOf = (viewer: typeof PD, at = NOW): PlaceView[] => bundle(viewer, at).place.rows;
const entry = (viewer: typeof PD, who: string, at = NOW) => rowsOf(viewer, at).find((x) => x.user === who && x.kind === 'entry')!;
const mine = (who: typeof PD, at = NOW): PlaceView[] => bundle(who, at).place.mine;
const myEntry = (who: typeof PD, at = NOW) => mine(who, at).find((x) => x.kind === 'entry')!;
const Q = Array.from({ length: 10 }, (_, i) => ({ id: `q${i + 1}`, kind: 'single', q: `SOP 第 ${i + 1} 题`, options: [{ key: 'A', text: '对的' }, { key: 'B', text: '错的' }], answer: ['A'] }));
const ANS = ['客户周四发来新版立面图', '多 3 天，周一交不了', '问过深圳工期', '方案 A 按新图重做，方案 B 先交旧图', '请主管周五前决定'];

test('纯计算:弱项对应的模块、分数校验、案例题库 / 评分细则的整理', () => {
  const R = L.DEFAULT_CASES.rubric;
  assert.deepEqual(L.FIVE, ['what', 'impact', 'done', 'advice', 'support']);
  assert.deepEqual(R.map((r) => [r.id, r.mods]), [['what', ['M1', 'M3']], ['impact', ['M2', 'M4']], ['done', ['M6']], ['advice', ['M5', 'M7']], ['support', ['M0']]], '附录 D.2 最后一栏');
  assert.deepEqual(L.weakMods(R, [2, 2, 2, 1, 2]), ['M5', 'M7'], '「我建议怎么办」1 分 → M5、M7');
  assert.deepEqual(L.weakMods(R, [2, 2, 2, 2, 2]), []);
  assert.deepEqual(L.weakMods(R, [0, 1, 0, 1, 0]), ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7'], '去重、按编号排');
  assert.deepEqual(L.weakMods(R, null), []);
  assert.equal(L.caseTotal([2, 2, 2, 1, 2]), 9); assert.equal(L.CASE_FULL, 10);
  assert.deepEqual(L.cleanScores([2, 2, 2, 1, 2]), [2, 2, 2, 1, 2]);
  for (const x of [[2, 2, 2, 1], [2, 2, 2, 1, 3], [2, 2, 2, 1, -1], [2, 2, 2, 1, 1.5], 'x', null, [2, 2, 2, 1, 'a']]) assert.equal(L.cleanScores(x), null, JSON.stringify(x));
  assert.equal(L.usedMinutes(0, 20 * MIN), 20); assert.equal(L.usedMinutes(0, 20 * MIN + 1), 21, '不满一分钟算一分钟');
  assert.equal(L.nextCaseId([{ id: 'C1' }, { id: 'C7' }]), 'C8'); assert.equal(L.nextCaseId([]), 'C1');
  /* 出厂:1 个案例(效果图)、建议 20 分钟、5 问各 3 档 */
  assert.equal(L.DEFAULT_CASES.list.length, 1); assert.equal(L.DEFAULT_CASES.list[0].biz, 'persp'); assert.equal(L.DEFAULT_CASES.minutes, 20);
  assert.ok(R.every((r) => r.lv.length === 3));
  /* 整理:乱的东西进不来;5 问固定 */
  const n = L.normCases({ minutes: 999, list: [{ id: 'C1', zh: '题目一' }, { id: 'C1', zh: '重复的' }, { id: 'X9', zh: '编号不对' }, { id: 'C2', zh: '' }], rubric: [{ id: 'what', lv: [{ zh: '甲' }], mods: ['M3', 'M99', 'x', 'M1', 'M1'] }, { id: 'bogus' }] }, ['M0', 'M1', 'M3']);
  assert.equal(n.minutes, 20); assert.deepEqual(n.list.map((x) => x.id), ['C1']);
  assert.deepEqual(n.rubric.map((r) => r.id), [...L.FIVE]);
  assert.deepEqual(n.rubric[0].mods, ['M1', 'M3'], '只留真有的模块');
  assert.equal(n.rubric[0].lv[0].zh, '甲'); assert.equal(n.rubric[0].lv[2].zh, R[0].lv[2].zh, '没填的档用出厂的');
  assert.deepEqual(n.rubric[3], R[3], '没给的那一问用出厂的');
  /* 五步是否齐了 */
  const st = { self: 'done', probe: 'skipped', case: 'wait', talk: 'done', place: 'todo' } as const;
  assert.deepEqual(L.stepsReady({ ...st }), { ready: false, missing: ['case'] });
  assert.deepEqual(L.stepsReady({ ...st, case: 'done' }), { ready: true, missing: [] });
  assert.deepEqual(L.stepsReady({ self: 'na', probe: 'na', case: 'done', talk: 'na', place: 'todo' }), { ready: true, missing: [] }, '在职测评:只有案例题');
});

test('纯计算:「要修的管理模块」的预选 —— 入职定级固定 M0、M3、M5、M7;弱项的预选;过关的不列进结果', () => {
  const mods = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8'].map((id) => ({ id, zh: id, en: id, off: false, on: ['M0', 'M3', 'M5', 'M7'].includes(id), state: id === 'M3' ? 'passed' : 'todo' }));
  const picks = L.modPicks(mods, ['M5', 'M7', 'M2'], 'entry');
  assert.deepEqual(picks.filter((p) => p.fixed).map((p) => p.id), ['M0', 'M3', 'M5', 'M7']);
  assert.deepEqual(picks.filter((p) => p.weak).map((p) => p.id), ['M2', 'M5', 'M7']);
  assert.deepEqual(L.prePicked(picks), ['M0', 'M2', 'M5', 'M7'], 'M3 已经过关,不用再修');
  assert.deepEqual(L.cleanModChoice([], picks), ['M0', 'M5', 'M7'], '固定的去不掉');
  assert.deepEqual(L.cleanModChoice(['M1', 'M99', 'M3'], picks), ['M0', 'M1', 'M5', 'M7']);
  const rv = L.modPicks(mods, ['M1'], 'review');
  assert.ok(rv.every((p) => !p.fixed), '在职测评没有固定的');
  assert.deepEqual(L.prePicked(rv), ['M1']); assert.deepEqual(L.cleanModChoice([], rv), []);
  assert.deepEqual(L.modPicks([{ id: 'M9', zh: '', en: '', off: true, on: false, state: 'todo' }], [], 'entry'), [], '停用的不列');
});

test('纯计算:REQ-092 自动排一版 —— 定级时选的模块 / 技能模块还没开也排进去;不传就和原来一样', () => {
  const src: PlanSrc = {
    novice: true, exitDone: false, extras: [],
    stages: [{ key: 's1', track: 'main', sid: 's1', zh: '基础认知', en: 'Basics', status: 'open' }],
    mods: [{ id: 'M0', zh: '', en: '', on: true, required: true, passed: false, off: false }, { id: 'M2', zh: '', en: '', on: false, required: false, passed: false, off: false },
      { id: 'M4', zh: '', en: '', on: false, required: false, passed: true, off: false }, { id: 'M6', zh: '', en: '', on: false, required: false, passed: false, off: true }],
    skills: [{ id: 'k1', code: 'S1', zh: '', en: '', enrolled: false, done: false }, { id: 'k2', code: 'S2', zh: '', en: '', enrolled: false, done: true }],
  } as unknown as PlanSrc;
  const refs = (x: { kind: string; ref: string }[], k: string) => x.filter((i) => i.kind === k).map((i) => i.ref).sort();
  const a = autoArrange(src, 6);
  assert.deepEqual(refs(a, 'mod'), ['M0']); assert.deepEqual(refs(a, 'skill'), []);
  const b = autoArrange(src, 6, { mods: ['M2', 'M4', 'M6', 'M9'], skills: ['k1', 'k2'] });
  assert.deepEqual(refs(b, 'mod'), ['M0', 'M2'], '已过关的、停用的、没有的不排'); assert.deepEqual(refs(b, 'skill'), ['k1'], '考过的不排');
  assert.ok(b.every((i) => i.week >= 1 && i.week <= 6));
});

const BEFORE: Record<string, string> = {};
test('准备:带教关系、新人期;Alice、Sky 是升级前定的级(新字段是空的);Sky 已转正', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Mia', 'senior']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Tess', 'Nia', 'Kai', 'Alice', 'Sky']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200, who);
  for (const who of ['Tess', 'Nia', 'Kai', 'Alice', 'Sky']) assert.equal(status(() => run(PD, { op: 'startNovice', user: who, start: '2026-01-05' })), 200, who);
  for (const who of ['Alice', 'Sky']) {
    savePlacement(d, who, { self: { persp: 'done' }, bizs: ['persp', 'anim'], levels: { persp: 1 }, comment: '升级前的评语' }, 'JM', NOW);
    for (const b of ['persp', 'anim']) addTrack(d, who, b, 'JM', 'placement', NOW);
  }
  setProbation(d, 'Sky', { status: 'confirmed', by: '系统 System', at: NOW, note: '测试:已转正' });
  for (const who of ['Tess', 'Nia', 'Kai', 'Alice', 'Sky', 'Rex']) BEFORE[who] = stagesOf(who);
});

test('验收 ①:升级前定过级的人 —— 结果不变,第 2、3 步「没有这一步」,新字段是空的', () => {
  const a = entry(PD, 'Alice');
  assert.equal(a.status, 'done');
  assert.deepEqual([a.steps.probe, a.steps.case, a.steps.place], ['na', 'na', 'done']);
  assert.equal(a.probe, null);
  assert.deepEqual([a.result!.bizs, a.result!.levels, a.result!.comment, a.result!.by], [['persp', 'anim'], { persp: 1 }, '升级前的评语', 'JM']);
  assert.deepEqual([a.result!.mods, a.result!.skills, a.result!.weeks, a.result!.plan], [null, null, null, null]);
  assert.equal(stagesOf('Alice'), BEFORE.Alice);
  /* 已经定过级的人不能再做第 2、3 步,也不用跳过 */
  assert.equal(status(() => run(ALICE, { op: 'caseStart' })), 409);
  assert.equal(status(() => quizForLearner(ALICE, L.PROBE_KEY, NOW)), 409);
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Alice', step: 'case', reason: '已经定过级' })), 409);
});

test('验收 ③:题库 0 题 → 「题库还没有题」;跳过只有 PD / BD、必须写原因;带教人 403', () => {
  const t = myEntry(TESS);
  assert.deepEqual(t.steps, { self: 'todo', probe: 'todo', case: 'todo', talk: 'todo', place: 'todo' });
  assert.deepEqual([t.probe!.state, t.probe!.n], ['noquiz', 0]);
  assert.deepEqual([t.ready, t.missing], [false, ['self', 'probe', 'case', 'talk']]);
  assert.equal(status(() => quizForLearner(TESS, L.PROBE_KEY, NOW)), 400, '题库还没有题');
  assert.match(MSGS[MSGS.length - 1], /题库还没有题/);
  assert.equal(status(() => run(TESS, { op: 'probe', answers: {} })), 400);
  /* 跳过 */
  assert.equal(status(() => run(JM, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: '题库还没建好' })), 403, '带教人不能跳过');
  assert.equal(status(() => run(MIA, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: '题库还没建好' })), 403);
  assert.equal(status(() => run(NIA, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: '我自己跳' })), 403);
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: '' })), 400, '不写原因不行');
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: ' ' })), 400);
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Nia', step: 'self', reason: '第 1 步不能跳' })), 400, '只能跳第 2、3 步');
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Nobody', step: 'probe', reason: '没有这个人' })), 400);
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: '题库还没建好' })), 200);
  assert.equal(status(() => run(FW, { op: 'placeSkip', user: 'Nia', step: 'probe', reason: '再跳一次' })), 409, '已经跳过了');
  assert.equal(status(() => run(FW, { op: 'placeSkip', user: 'Nia', step: 'case', reason: '入职前已经面过案例' }, NOW + MIN)), 200, 'FW(BD)也可以');
  const n = entry(JM, 'Nia', NOW + MIN);
  assert.deepEqual([n.steps.probe, n.steps.case], ['skipped', 'skipped']);
  assert.deepEqual(n.probe!.skip, { by: 'PD', at: NOW, reason: '题库还没建好' });
  assert.deepEqual(n.case.skip, { by: 'FW', at: NOW + MIN, reason: '入职前已经面过案例' });
  assert.equal(status(() => quizForLearner(NIA, L.PROBE_KEY, NOW)), 409, '跳过了就不用考');
  assert.equal(status(() => run(NIA, { op: 'caseStart' })), 409);
  assert.equal(stagesOf('Nia'), BEFORE.Nia, '跳过不改关卡状态');
});

test('验收 ②:摸底测验 —— 关 1 的同一份题库、只考一次、只记得分;90 分关 1 的测验仍然没过', () => {
  assert.equal(status(() => saveQuizAs(PD, 's1.quiz', { questions: Q }, NOW)), 200, 'PD 把题导进关 1 的题库');
  /* 题库有题以后,关 1 的测验从「还没出题」变成「待考」—— 这是导题本来就有的效果,和摸底无关;从这里重新记一次对照 */
  for (const who of Object.keys(BEFORE)) BEFORE[who] = stagesOf(who);
  assert.equal(S.probeBank(getConfig(d)), 's1.quiz');
  const t = myEntry(TESS);
  assert.deepEqual([t.probe!.state, t.probe!.n], ['todo', 10]);
  assert.equal(status(() => quizForLearner(TESS, 's1.quiz', NOW)), 409, '关 1 还没解锁,那一份测验照旧拿不到');
  const got = quizForLearner(TESS, L.PROBE_KEY, NOW) as { questions: { id: string; answer: string[] }[]; passScore: number | null };
  assert.equal(got.questions.length, 10); assert.ok(got.questions.every((q) => q.answer.length === 0), '不带答案');
  assert.equal(got.passScore, null, '不设通过线');
  const answers = Object.fromEntries(Q.map((q, i) => [q.id, [i === 9 ? 'B' : 'A']]));
  assert.deepEqual(res(TESS, { op: 'probe', answers }), { score: 90, right: 9, total: 10 });
  assert.equal(status(() => run(TESS, { op: 'probe', answers })), 409, '只考一次');
  assert.equal(status(() => quizForLearner(TESS, L.PROBE_KEY, NOW)), 409);
  /* 学员:看得到分数,看不到每题对错;带教人、PD:看得到 */
  const me = myEntry(TESS);
  assert.deepEqual([me.probe!.state, me.probe!.score, me.probe!.right, me.probe!.total, me.steps.probe], ['done', 90, 9, 10, 'done']);
  assert.equal(me.probe!.detail, undefined);
  for (const viewer of [JM, PD, FW]) {
    const dt = entry(viewer, 'Tess').probe!.detail!;
    assert.equal(dt.length, 10); assert.equal(dt.filter((x) => x.ok).length, 9); assert.equal(dt[9].ok, false, viewer.name);
  }
  /* 关 1 的测验没有因此通过:关卡状态一个字没变,tr_assess 里没有 s1.quiz 的记录 */
  assert.equal(stagesOf('Tess'), BEFORE.Tess);
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_assess WHERE user = 'Tess'").get() as { n: number }).n, 0);
  assert.equal(viewOf(d, 'Tess', NOW).stages.find((s) => s.key === 's1')!.gate.find((g) => g.key === 's1.quiz')!.state === 'passed', false);
  /* 以后改了题库,摸底成绩和每题对错不跟着变(存的是当时的题) */
  assert.equal(status(() => saveQuizAs(PD, 's1.quiz', { questions: Q.slice(0, 5) }, NOW)), 200);
  assert.equal(entry(JM, 'Tess').probe!.detail!.length, 10); assert.equal(myEntry(TESS).probe!.score, 90);
  assert.equal(status(() => saveQuizAs(PD, 's1.quiz', { questions: Q }, NOW)), 200);
});

let ANS_ID = 0;
test('验收 ④:管理案例题 —— 抽题、存草稿、提交后不能改、超时只标出来', () => {
  assert.equal(myEntry(TESS).case.state, 'todo'); assert.equal(myEntry(TESS).case.minutes, 20);
  const st = res<{ id: number; caseId: string }>(TESS, { op: 'caseStart' });
  ANS_ID = st.id; assert.equal(st.caseId, 'C1');
  assert.equal(status(() => run(TESS, { op: 'caseStart' })), 409, '已经开始了');
  let c = myEntry(TESS).case;
  assert.deepEqual([c.state, c.id, c.caseId, c.startedAt, c.submittedAt, c.used], ['doing', ANS_ID, 'C1', NOW, null, null]);
  assert.match(c.zh, /效果图项目/); assert.match(c.en, /five questions/);
  assert.equal(myEntry(TESS).steps.case, 'doing');
  /* 别人交不了 */
  assert.equal(status(() => run(MIA, { op: 'caseSubmit', id: ANS_ID, answers: ANS })), 403);
  assert.equal(status(() => run(JM, { op: 'caseSubmit', id: ANS_ID, answers: ANS })), 403);
  assert.equal(status(() => run(TESS, { op: 'caseSubmit', id: 9999, answers: ANS })), 400);
  /* 存草稿:还能改 */
  assert.equal(status(() => run(TESS, { op: 'caseSubmit', id: ANS_ID, answers: ['先写一格'], draft: true }, NOW + 5 * MIN)), 200);
  c = myEntry(TESS).case; assert.deepEqual([c.state, c.answers], ['doing', ['先写一格', '', '', '', '']]);
  assert.equal(status(() => run(TESS, { op: 'caseSubmit', id: ANS_ID, answers: ['', ' ', '', '', ''] }, NOW + 6 * MIN)), 400, '五格都空不能交');
  /* 没交之前带教人打不了分 */
  assert.equal(status(() => run(JM, { op: 'caseScore', id: ANS_ID, scores: [2, 2, 2, 1, 2] })), 409);
  /* 25 分钟后提交:超过建议的 20 分钟,只标出来 */
  assert.deepEqual(res(TESS, { op: 'caseSubmit', id: ANS_ID, answers: ANS }, NOW + 25 * MIN), { ok: true, used: 25, over: true });
  assert.equal(status(() => run(TESS, { op: 'caseSubmit', id: ANS_ID, answers: ['想改'] }, NOW + 26 * MIN)), 409, '提交后不能改');
  assert.equal(status(() => run(TESS, { op: 'caseSubmit', id: ANS_ID, answers: ['想改'], draft: true }, NOW + 26 * MIN)), 409);
  c = myEntry(TESS, NOW + 30 * MIN).case;
  assert.deepEqual([c.state, c.used, c.over, c.answers, c.scores, c.total], ['submitted', 25, true, ANS, null, null]);
  assert.equal(myEntry(TESS, NOW + 30 * MIN).steps.case, 'wait', '等带教人打分');
  /* 进带教人、PD 的「待我评估」;别的 PM 没有 */
  for (const viewer of [JM, PD]) assert.ok(bundle(viewer, NOW + 30 * MIN).queue.some((q) => q.kind === 'mcase' && q.user === 'Tess' && q.id === ANS_ID), viewer.name);
  assert.ok(!bundle(MIA, NOW + 30 * MIN).queue.some((q) => q.kind === 'mcase'));
});

test('验收 ④:带教人打分 9 分;学员看得到分数和评语,拿不到评分细则(接口也不给)', () => {
  const T = NOW + 40 * MIN;
  assert.equal(status(() => run(MIA, { op: 'caseScore', id: ANS_ID, scores: [2, 2, 2, 1, 2] }, T)), 403, '别的 PM 不能打分');
  assert.equal(status(() => run(TESS, { op: 'caseScore', id: ANS_ID, scores: [2, 2, 2, 2, 2] }, T)), 403, '本人不能给自己打分');
  assert.equal(status(() => run(CANDY, { op: 'caseScore', id: ANS_ID, scores: [2, 2, 2, 2, 2] }, T)), 403);
  for (const bad of [[2, 2, 2, 1], [2, 2, 2, 1, 3], 'x']) assert.equal(status(() => run(JM, { op: 'caseScore', id: ANS_ID, scores: bad }, T)), 400);
  /* 先打一次 8 分,再改成 9 分(定级结果保存之前可以重新打) */
  assert.deepEqual(res(JM, { op: 'caseScore', id: ANS_ID, scores: [2, 1, 2, 1, 2], comment: '影响没写到节点' }, T), { ok: true, total: 8, weak: ['M2', 'M4', 'M5', 'M7'] });
  assert.deepEqual(res(JM, { op: 'caseScore', id: ANS_ID, scores: [2, 2, 2, 1, 2], comment: '只给了一个做法，建议下次列两个方案' }, T + MIN), { ok: true, total: 9, weak: ['M5', 'M7'] });
  /* 学员 */
  const c = myEntry(TESS, T + MIN).case;
  assert.deepEqual([c.state, c.total, c.scores, c.comment, c.scoredBy], ['scored', 9, [2, 2, 2, 1, 2], '只给了一个做法，建议下次列两个方案', 'JM']);
  assert.equal(c.weak, undefined, '弱项对应哪些模块不给学员');
  const tb = bundle(TESS, T + MIN);
  assert.equal(tb.place.cases, null, '学员拿不到案例题库和评分细则');
  assert.deepEqual(tb.place.rows, []);
  const raw = JSON.stringify(tb);
  for (const r of L.DEFAULT_CASES.rubric) for (const lv of r.lv.slice(1)) assert.ok(!raw.includes(lv.zh) && !raw.includes(lv.en), `学员的接口里不能有评分细则:${lv.zh}`);
  /* 带教人:评分细则、弱项;题库本身只给 PD / BD */
  const jb = bundle(JM, T + MIN);
  assert.equal(jb.place.cases!.rubric.length, 5); assert.deepEqual(jb.place.cases!.list, []);
  assert.deepEqual(entry(JM, 'Tess', T + MIN).case.weak, ['M5', 'M7']);
  assert.equal(bundle(PD, T + MIN).place.cases!.list.length, 1);
  for (const viewer of [MIA, CANDY, SKY]) { const b = bundle(viewer, T + MIN); assert.equal(b.place.cases, null, viewer.name); assert.deepEqual(b.place.rows, [], viewer.name); }
  assert.ok(!jb.queue.some((q) => q.kind === 'mcase'), '打完分就不在待评估里了');
  /* 验收 ⑧:得分不进能力矩阵、不影响过关 */
  assert.equal(stagesOf('Tess', T + MIN), BEFORE.Tess);
});

let TESS_PLAN = 0;
test('验收 ⑤:定级结果 —— 五步没齐不能填;M0、M3、M5、M7 固定;学习期 6 周 → 6 周的个人计划草稿(有选的业务和模块)', () => {
  const T = NOW + 60 * MIN;
  const body = { op: 'placement', user: 'Tess', bizs: ['persp', 'anim'], levels: { persp: 1, anim: 0 }, comment: '效果图做过两个项目' };
  assert.equal(status(() => run(JM, body, T)), 409, '自评和面谈还没做');
  assert.equal(status(() => run(TESS, { op: 'mark', key: 's0.self', answers: { persp: 'done' } }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'signTask', user: 'Tess', key: 's0.talk', comment: '面谈过了' }, T)), 200);
  const e = entry(JM, 'Tess', T);
  assert.deepEqual(e.steps, { self: 'done', probe: 'done', case: 'done', talk: 'done', place: 'todo' });
  assert.deepEqual([e.ready, e.missing, e.self], [true, [], { ...Object.fromEntries(Object.keys(e.self!).map((k) => [k, 'none'])), persp: 'done' }]);
  assert.ok(bundle(JM, T).queue.find((q) => q.kind === 'placement' && q.user === 'Tess')!.ready);
  /* Kai:自评、面谈做了,第 2、3 步没做也没跳过 → 409,提示差哪几步 */
  assert.equal(status(() => run(KAI, { op: 'mark', key: 's0.self', answers: {} }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'signTask', user: 'Kai', key: 's0.talk' }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'placement', user: 'Kai', bizs: ['persp', 'anim'], levels: {} }, T)), 409);
  assert.match(MSGS[MSGS.length - 1], /业务摸底测验、管理案例题 还没完成/);
  assert.match(MSGS[MSGS.length - 1], /the baseline quiz, the management case not finished/);
  assert.equal(bundle(JM, T).queue.find((q) => q.kind === 'placement' && q.user === 'Kai')!.ready, false);
  assert.deepEqual(entry(JM, 'Kai', T).missing, ['probe', 'case']);
  /* 学习期要在 4 – 16 周 */
  assert.equal(status(() => run(JM, { ...body, weeks: 3 }, T)), 400);
  assert.equal(status(() => run(JM, { ...body, weeks: 17 }, T)), 400);
  assert.equal(status(() => run(MIA, { ...body, weeks: 6 }, T)), 403, '别的 PM 不能定级');
  assert.equal(viewOf(d, 'Tess', T).exit!.mods.find((m) => m.id === 'M1')!.on, false, 'M1 还没开给她');
  const skill = getConfig(d).courses[0].id;
  /* 只勾了 M1(想去掉固定的 4 个 —— 去不掉) */
  const r = res<{ plan: number; planExists: boolean; mods: string[]; skills: string[]; weeks: number }>(JM, { ...body, mods: ['M1', 'M99'], skills: [skill, 'nope'], weeks: 6 }, T);
  TESS_PLAN = r.plan;
  assert.ok(r.plan > 0); assert.equal(r.planExists, false);
  assert.deepEqual([r.mods, r.skills, r.weeks], [['M0', 'M1', 'M3', 'M5', 'M7'], [skill], 6]);
  /* 原来的定级照旧:关 0 过了、选的业务开了、起步级别记了 */
  const v = viewOf(d, 'Tess', T);
  assert.equal(v.stages.find((s) => s.key === 's0')!.status, 'passed');
  assert.deepEqual(levelsOf(d, 'Tess'), { persp: 1 });
  const done = entry(JM, 'Tess', T);
  assert.deepEqual([done.status, done.steps.place], ['done', 'done']);
  assert.deepEqual([done.result!.bizs, done.result!.mods, done.result!.skills, done.result!.weeks, done.result!.plan, done.result!.by], [['persp', 'anim'], ['M0', 'M1', 'M3', 'M5', 'M7'], [skill], 6, r.plan, 'JM']);
  /* 个人计划草稿:6 周、还没定稿、从这一周的周一起;有选的两个业务的关、5 个模块、技能模块、最后一格出关考核 */
  const plan = P92.getPlan(d, r.plan)!;
  assert.deepEqual([plan.user, plan.status, plan.weeks, plan.start, plan.createdBy], ['Tess', 'draft', 6, MON, 'JM']);
  const refs = (k: string) => plan.items.filter((i) => i.kind === k).map((i) => i.ref).sort();
  assert.deepEqual(refs('mod'), ['M0', 'M1', 'M3', 'M5', 'M7']);
  assert.deepEqual(refs('skill'), [skill]);
  assert.ok(refs('stage').some((x) => x.startsWith('persp.')) && refs('stage').some((x) => x.startsWith('anim.')), JSON.stringify(refs('stage')));
  assert.deepEqual(plan.items.filter((i) => i.kind === 'exit').map((i) => i.week), [6]);
  assert.ok(plan.items.every((i) => i.week >= 1 && i.week <= 6));
  const log = bundle(JM, T).plans.Tess.cur!.log;
  assert.match(log[log.length - 1].zh, /^入职定级，建了草稿：2026-01-05 开始，共 6 周/); assert.match(log[log.length - 1].en, /^From the placement: created a draft/);
  assert.equal(bundle(TESS, T).myPlan.cur!.status, 'draft', '本人看得到草稿(写着还没定稿)');
  /* 定级保存以后:分数不能再改、不能再跳过、不能再定一次 */
  assert.equal(status(() => run(JM, { op: 'caseScore', id: ANS_ID, scores: [2, 2, 2, 2, 2] }, T)), 409);
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Tess', step: 'case', reason: '晚了' }, T)), 409);
  assert.equal(status(() => run(JM, { ...body, weeks: 6 }, T)), 400, '已经定过级了');
  /* PD 定稿 → 计划里还没开的 M1 才开给她、技能模块才进名单(REQ-092 原来的动作) */
  assert.equal(viewOf(d, 'Tess', T).exit!.mods.find((m) => m.id === 'M1')!.on, false, '草稿阶段还没开');
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: r.plan }, T)), 200);
  assert.equal(viewOf(d, 'Tess', T).exit!.mods.find((m) => m.id === 'M1')!.on, true);
  assert.ok(getConfig(d).courses.find((c) => c.id === skill)!.participants.includes('Tess'));
  assert.equal(viewOf(d, 'Tess', T).exit!.weeks, 6, '学习期按这份计划:共 6 周');
});

test('验收 ⑤:不传模块(旧的调用方式)= 固定的 + 弱项对应的;学习期默认 8 周;已经有计划的不动那一份', () => {
  const T = NOW + 70 * MIN;
  /* Nia:第 2、3 步都被跳过;自评 + 面谈做完 → 可以定级 */
  assert.equal(status(() => run(NIA, { op: 'mark', key: 's0.self', answers: {} }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'signTask', user: 'Nia', key: 's0.talk' }, T)), 200);
  assert.deepEqual(entry(JM, 'Nia', T).steps, { self: 'done', probe: 'skipped', case: 'skipped', talk: 'done', place: 'todo' });
  const r = res<{ plan: number; mods: string[]; weeks: number }>(JM, { op: 'placement', user: 'Nia', bizs: ['persp', 'model'], levels: {} }, T);
  assert.deepEqual([r.mods, r.weeks], [['M0', 'M3', 'M5', 'M7'], 8]);
  assert.equal(P92.getPlan(d, r.plan)!.weeks, 8);
  /* Kai:带教人先手动建了一份草稿;PD 跳过第 2、3 步后定级 → 不另建,原来那份不动 */
  assert.equal(status(() => run(JM, { op: 'planCreate', user: 'Kai', weeks: 10 }, T)), 200);
  const before = JSON.stringify(P92.openPlan(d, 'Kai'));
  for (const step of ['probe', 'case']) assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Kai', step, reason: '先定级，回头补' }, T)), 200);
  const k = res<{ plan: number | null; planExists: boolean; weeks: number }>(JM, { op: 'placement', user: 'Kai', bizs: ['persp', 'anim'], levels: {}, weeks: 6 }, T);
  assert.deepEqual([k.plan, k.planExists, k.weeks], [null, true, 6]);
  assert.equal(JSON.stringify(P92.openPlan(d, 'Kai')), before);
  assert.deepEqual([entry(JM, 'Kai', T).result!.weeks, entry(JM, 'Kai', T).result!.plan], [6, null]);
});

test('验收 ⑥:PD 加一个案例、停用出厂的 → 新人抽到新加的;带教人不能改题库(403)', () => {
  const T = NOW + 80 * MIN;
  const text = '动画项目，客户在渲染开始后要求改镜头顺序，原定周五交付。请用五问写出你会怎样向主管汇报。';
  for (const me of [JM, MIA, TESS, CANDY]) {
    assert.equal(status(() => run(me, { op: 'caseSave', zh: text }, T)), 403, me.name);
    assert.equal(status(() => run(me, { op: 'caseOff', id: 'C1' }, T)), 403, me.name);
    assert.equal(status(() => run(me, { op: 'caseRubric', rubric: [] }, T)), 403, me.name);
  }
  assert.equal(d.prepare("SELECT 1 FROM tr_config WHERE key = 'cases'").get(), undefined, '没人改过:库里没有这一行,用的是出厂内容');
  assert.equal(status(() => run(PD, { op: 'caseSave', zh: '太短' }, T)), 400);
  assert.equal(status(() => run(PD, { op: 'caseSave', zh: text, biz: 'nope' }, T)), 400);
  assert.equal(status(() => run(PD, { op: 'caseSave', id: 'C9', zh: text }, T)), 400, '没有这个案例');
  assert.deepEqual(res(PD, { op: 'caseSave', zh: text, en: 'An animation project…', biz: 'anim' }, T), { ok: true, id: 'C2' });
  assert.equal(status(() => run(FW, { op: 'caseOff', id: 'C1' }, T)), 200, '停用出厂的那一个');
  assert.deepEqual(bundle(PD, T).place.cases!.list.map((c) => [c.id, c.off, c.biz]), [['C1', true, 'persp'], ['C2', false, 'anim']]);
  /* 新来的新人:抽到新加的 */
  const LEO = U('Leo', 'pm'); createUser('t093_leo', 'audax123', 'Leo', 'pm');
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Leo', mentor: 'JM' }, T)), 200);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Leo', start: '2026-01-05' }, T)), 200);
  for (let i = 0; i < 5; i++) assert.equal(S.availCases(S.readCases(d), new Set()).map((c) => c.id).join(), 'C2');
  const st = res<{ id: number; caseId: string }>(LEO, { op: 'caseStart' }, T);
  assert.equal(st.caseId, 'C2');
  /* 以后 PD 改了题目:已经抽到的人看到的还是当时的文字 */
  assert.equal(status(() => run(PD, { op: 'caseSave', id: 'C2', zh: `${text}（改过）`, biz: 'anim' }, T)), 200);
  assert.equal(bundle(LEO, T).place.mine.find((x) => x.kind === 'entry')!.case.zh, text);
  /* 评分细则:PD 可以改每一档的文字和对应的模块 */
  const rub = S.readCases(d).rubric.map((r) => (r.id === 'done' ? { ...r, mods: ['M6', 'M8', 'M99'], lv: [r.lv[0], { zh: '只转告了一句', en: 'Only relayed it' }, r.lv[2]] } : r));
  assert.equal(status(() => run(PD, { op: 'caseRubric', rubric: rub }, T)), 200);
  const now = S.readCases(d, getConfig(d).mods.map((m) => m.id));
  assert.deepEqual(now.rubric.find((r) => r.id === 'done')!.mods, ['M6', 'M8']);
  assert.equal(now.rubric.find((r) => r.id === 'done')!.lv[1].zh, '只转告了一句');
  assert.deepEqual(L.weakMods(now.rubric, [2, 2, 1, 2, 2]), ['M6', 'M8']);
  /* 所有在用的案例都停了 → 还没抽题的人显示「没有可以给你的案例」,PD 可以跳过 */
  assert.equal(status(() => run(PD, { op: 'caseOff', id: 'C2' }, T)), 200);
  const MAY = U('May', 'pm'); createUser('t093_may', 'audax123', 'May', 'pm');
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'May', mentor: 'JM' }, T)), 200);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'May', start: '2026-01-05' }, T)), 200);
  assert.equal(bundle(MAY, T).place.mine[0].case.state, 'nocase');
  assert.equal(status(() => run(MAY, { op: 'caseStart' }, T)), 409);
  assert.equal(status(() => run(PD, { op: 'caseOff', id: 'C1', off: false }, T)), 200, '重新启用');
  assert.equal(status(() => run(PD, { op: 'caseOff', id: 'C2', off: false }, T)), 200);
  assert.equal(bundle(MAY, T).place.mine[0].case.state, 'todo');
});

test('验收 ⑦:在职的人做一次测评 —— 只有 PD / BD 能发起;只有案例题 + 选模块;业务级别、关卡没有变化', () => {
  const T = NOW + 90 * MIN;
  assert.deepEqual(bundle(JM, T).place.can, [], '带教人没有「做一次测评」');
  const can = bundle(PD, T).place.can;
  assert.ok(can.includes('Sky') && can.includes('Rex') && can.includes('JM')); assert.ok(!can.includes('Tess') && !can.includes('PD'), '还在新人期的走入职定级');
  for (const me of [JM, MIA, SKY]) assert.equal(status(() => run(me, { op: 'reviewOpen', user: 'Sky' }, T)), 403, me.name);
  assert.equal(status(() => run(PD, { op: 'reviewOpen', user: 'Tess' }, T)), 409, '新人走入职定级');
  assert.equal(status(() => run(PD, { op: 'reviewOpen', user: 'Nobody' }, T)), 400);
  const rid = res<{ review: number }>(PD, { op: 'reviewOpen', user: 'Sky' }, T).review;
  assert.equal(status(() => run(FW, { op: 'reviewOpen', user: 'Sky' }, T)), 409, '已经有一次没做完的');
  assert.ok(!bundle(PD, T).place.can.includes('Sky'));
  /* Sky 自己:只有案例题这一步,没有自评、摸底、面谈 */
  const m = mine(SKY, T).find((x) => x.kind === 'review')!;
  assert.deepEqual([m.review, m.status, m.openedBy], [rid, 'open', 'PD']);
  assert.deepEqual(m.steps, { self: 'na', probe: 'na', case: 'todo', talk: 'na', place: 'todo' });
  assert.equal(m.probe, null);
  assert.equal(status(() => run(SKY, { op: 'caseStart', review: 9999 }, T)), 409);
  const st = res<{ id: number; caseId: string }>(SKY, { op: 'caseStart', review: rid }, T);
  /* 没打分之前不能填结果 */
  assert.equal(status(() => run(JM, { op: 'reviewDone', id: rid, mods: [], weeks: 4 }, T)), 409);
  assert.equal(status(() => run(SKY, { op: 'caseSubmit', id: st.id, answers: ANS }, T + 10 * MIN)), 200);
  assert.ok(bundle(JM, T + 10 * MIN).queue.some((q) => q.kind === 'mcase' && q.user === 'Sky' && q.key === `review.${rid}`));
  assert.equal(status(() => run(MIA, { op: 'caseScore', id: st.id, scores: [1, 2, 2, 2, 2] }, T + 11 * MIN)), 403);
  assert.deepEqual(res(JM, { op: 'caseScore', id: st.id, scores: [1, 2, 2, 2, 2] }, T + 11 * MIN), { ok: true, total: 9, weak: ['M1', 'M3'] });
  const row = rowsOf(JM, T + 11 * MIN).find((x) => x.user === 'Sky' && x.kind === 'review')!;
  assert.deepEqual([row.ready, row.case.weak], [true, ['M1', 'M3']]);
  assert.equal(status(() => run(MIA, { op: 'reviewDone', id: rid, mods: ['M1'], weeks: 4 }, T + 12 * MIN)), 403);
  assert.equal(status(() => run(SKY, { op: 'reviewDone', id: rid, mods: ['M1'], weeks: 4 }, T + 12 * MIN)), 403, '本人不能给自己填结果');
  assert.equal(status(() => run(JM, { op: 'reviewDone', id: rid, mods: ['M1'], weeks: 2 }, T + 12 * MIN)), 400);
  const r = res<{ plan: number; planExists: boolean }>(JM, { op: 'reviewDone', id: rid, mods: ['M1', 'M3'], weeks: 4, comment: '事实部分要写清版本' }, T + 12 * MIN);
  assert.ok(r.plan > 0);
  const plan = P92.getPlan(d, r.plan)!;
  assert.deepEqual([plan.user, plan.status, plan.weeks], ['Sky', 'draft', 4]);
  assert.deepEqual(plan.items.filter((i) => i.kind === 'mod').map((i) => i.ref).sort(), ['M1', 'M3'], '在职测评没有固定的 4 个,只有选的');
  assert.equal(plan.items.some((i) => i.kind === 'exit'), false, '已转正的人没有出关考核');
  assert.match(bundle(PD, T + 12 * MIN).plans.Sky.cur!.log.slice(-1)[0].zh, /^在职测评，建了草稿/);
  const done = mine(SKY, T + 13 * MIN).find((x) => x.kind === 'review' && x.review === rid)!;
  assert.deepEqual([done.status, done.result!.mods, done.result!.weeks, done.result!.comment, done.result!.by, done.case.total], ['done', ['M1', 'M3'], 4, '事实部分要写清版本', 'JM', 9]);
  /* 业务级别、关卡状态、原来的定级结果:一个字没变 */
  assert.equal(stagesOf('Sky', T + 13 * MIN), BEFORE.Sky);
  const pl = d.prepare("SELECT bizs, levels, comment, mods, weeks FROM tr_placement WHERE user = 'Sky'").get() as Record<string, unknown>;
  assert.deepEqual(pl, { bizs: '["persp","anim"]', levels: '{"persp":1}', comment: '升级前的评语', mods: null, weeks: null });
  assert.equal(status(() => run(JM, { op: 'reviewDone', id: rid, mods: [], weeks: 4 }, T + 14 * MIN)), 409, '已经结束了');
  assert.equal(status(() => run(JM, { op: 'caseScore', id: st.id, scores: [2, 2, 2, 2, 2] }, T + 14 * MIN)), 409);
  /* 再做一次:不会抽到做过的那一题;两题都做过以后发起不了 */
  const rid2 = res<{ review: number }>(PD, { op: 'reviewOpen', user: 'Sky' }, T + 20 * MIN).review;
  const st2 = res<{ id: number; caseId: string }>(SKY, { op: 'caseStart', review: rid2 }, T + 20 * MIN);
  assert.notEqual(st2.caseId, st.caseId); assert.deepEqual([st.caseId, st2.caseId].sort(), ['C1', 'C2']);
  assert.equal(status(() => run(JM, { op: 'reviewCancel', id: rid2 }, T + 21 * MIN)), 403, '取消只有 PD / BD');
  assert.equal(status(() => run(PD, { op: 'reviewCancel', id: rid2 }, T + 21 * MIN)), 200);
  assert.equal(status(() => run(PD, { op: 'reviewCancel', id: rid2 }, T + 21 * MIN)), 409);
  assert.equal(status(() => run(SKY, { op: 'caseSubmit', id: st2.id, answers: ANS }, T + 22 * MIN)), 409, '测评取消了,交不了');
  assert.ok(!mine(SKY, T + 22 * MIN).some((x) => x.review === rid2), '取消的不列');
  assert.equal(status(() => run(PD, { op: 'reviewOpen', user: 'Sky' }, T + 23 * MIN)), 409, '题库里没有他没做过的案例了');
  /* Rex:没有带教人、不在「在培训里的人」里 —— PD 发起以后出现在 PD 的列表里;JM 不带他,打不了分 */
  const rr = res<{ review: number }>(FW, { op: 'reviewOpen', user: 'Rex' }, T + 30 * MIN).review;
  const rx = rowsOf(PD, T + 30 * MIN).find((x) => x.user === 'Rex')!;
  assert.deepEqual([rx.kind, rx.review, rx.status, rx.mentor], ['review', rr, 'open', '']);
  assert.ok(!rowsOf(JM, T + 30 * MIN).some((x) => x.user === 'Rex'));
  const sx = res<{ id: number }>(REX, { op: 'caseStart', review: rr }, T + 30 * MIN);
  assert.equal(status(() => run(REX, { op: 'caseSubmit', id: sx.id, answers: ANS }, T + 35 * MIN)), 200);
  assert.equal(status(() => run(JM, { op: 'caseScore', id: sx.id, scores: [2, 2, 2, 2, 2] }, T + 36 * MIN)), 403);
  assert.equal(status(() => run(PD, { op: 'caseScore', id: sx.id, scores: [2, 2, 2, 2, 2] }, T + 36 * MIN)), 200);
  const rd = res<{ plan: number }>(PD, { op: 'reviewDone', id: rr, weeks: 4 }, T + 37 * MIN);
  assert.deepEqual(P92.getPlan(d, rd.plan)!.items.filter((i) => i.kind === 'mod'), [], '满分、没选模块:计划草稿里没有模块');
  assert.equal(stagesOf('Rex', T + 37 * MIN), BEFORE.Rex);
});

test('验收 ⑧:看得到谁 —— PD / BD 所有人;带教人只有自己带的人;别的 PM、Sales 什么都拿不到', () => {
  const T = NOW + 200 * MIN;
  const names = (v: typeof PD) => [...new Set(rowsOf(v, T).map((x) => x.user))].sort();
  assert.deepEqual(names(JM), ['Alice', 'Kai', 'Leo', 'May', 'Nia', 'Sky', 'Tess']);
  assert.deepEqual(names(PD), ['Alice', 'Kai', 'Leo', 'May', 'Nia', 'Rex', 'Sky', 'Tess']);
  assert.deepEqual(names(FW), names(PD));
  for (const v of [MIA, CANDY, TESS, REX]) assert.deepEqual(names(v), [], v.name);
  /* 在等定级的人:Leo(案例题做了一半)、May(什么都没做) */
  const waiting = rowsOf(PD, T).filter((x) => x.kind === 'entry' && x.status === 'open').map((x) => x.user).sort();
  assert.deepEqual(waiting, ['Leo', 'May']);
  const may = entry(PD, 'May', T);
  assert.deepEqual(may.steps, { self: 'todo', probe: 'todo', case: 'todo', talk: 'todo', place: 'todo' });
  assert.ok(may.due != null);
  /* 超了几天:用关 0 原来的建议完成时间(入职第 2 天) */
  assert.equal(entry(PD, 'May', MON + 10 * 86400000).overdueDays, viewOf(d, 'May', MON + 10 * 86400000).stages.find((s) => s.key === 's0')!.overdueDays);
  assert.ok(entry(PD, 'May', MON + 10 * 86400000).overdueDays > 0);
});

test('验收 ⑨:文案中英两套 —— 接口错误是「中文 / English」;出厂的案例、评分细则、五问都有英文', () => {
  assert.ok(MSGS.length > 40);
  for (const m of MSGS) {
    const i = m.indexOf(' / ');
    assert.ok(i > 0, m);
    assert.ok(CJK.test(m.slice(0, i)), m);
    assert.ok(!CJK.test(m.slice(m.lastIndexOf(' / ') + 3)), m);
  }
  for (const c of L.DEFAULT_CASES.list) { assert.ok(c.en && !CJK.test(c.en)); assert.ok(CJK.test(c.zh)); }
  for (const r of L.DEFAULT_CASES.rubric) for (const lv of r.lv) { assert.ok(lv.en && !CJK.test(lv.en), lv.zh); assert.ok(CJK.test(lv.zh)); }
  for (const k of L.FIVE) { assert.ok(!CJK.test(L.FIVE_LABEL[k].en)); assert.ok(CJK.test(L.FIVE_LABEL[k].zh)); }
  for (const k of L.PLACE_STEPS) { assert.ok(!CJK.test(L.STEP_LABEL[k].en)); assert.ok(CJK.test(L.STEP_LABEL[k].zh)); }
  /* 附录 D.2 的原文一个字不差 */
  assert.equal(L.DEFAULT_CASES.list[0].zh, '你负责的效果图项目，客户周四下午发来新版立面图，原定下周一交付成图。深圳说按新图重做要多 3 天。请用五问写出你会怎样向主管汇报。');
  assert.deepEqual(L.DEFAULT_CASES.rubric.map((r) => r.lv.map((x) => x.zh)), [
    ['没写', '写了但没有日期或版本', '事实清楚：谁、何时、哪一版'],
    ['没写', '只说「会延误」', '写出几天、影响哪个节点和交付日期'],
    ['没写', '只是转告了深圳', '问过工期、查过是否属于新版本资料'],
    ['没写', '只有一个做法', '至少两个方案并说明取舍'],
    ['没写', '笼统地请主管决定', '说清要谁在何时决定什么，并判断属于 Level 几'],
  ]);
});

test('改名:4 张新表里的人名跟着改', () => {
  d.exec('SAVEPOINT rn');
  S.rename093(d, 'Tess', 'Tessa'); S.rename093(d, 'JM', 'Jimmy'); S.rename093(d, 'PD', 'Boss');
  const n = (sql: string) => (d.prepare(sql).get() as { n: number }).n;
  assert.equal(n("SELECT COUNT(*) n FROM tr_probe WHERE user = 'Tess'"), 0); assert.equal(n("SELECT COUNT(*) n FROM tr_probe WHERE user = 'Tessa'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM tr_case_ans WHERE user = 'Tessa' AND scored_by = 'Jimmy'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM tr_case_ans WHERE scored_by = 'JM'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM tr_place_skip WHERE by = 'PD'"), 0); assert.ok(n("SELECT COUNT(*) n FROM tr_place_skip WHERE by = 'Boss'") >= 3);
  assert.equal(n("SELECT COUNT(*) n FROM tr_review WHERE opened_by = 'PD' OR done_by = 'JM'"), 0);
  d.exec('ROLLBACK TO rn'); d.exec('RELEASE rn');
});

test('回退:先看(不改)→ 真做:删 4 张表、去掉 4 个字段和案例题库的设置;原来的定级结果、关卡、级别一个字不动;可以重新升级', () => {
  const T = NOW + 300 * MIN;
  const people = ['Tess', 'Nia', 'Kai', 'Alice', 'Sky', 'Rex'];
  const snap = () => JSON.stringify(people.map((w) => stagesOf(w, T)));
  const old = () => JSON.stringify(d.prepare('SELECT user, self, bizs, levels, comment, at, by FROM tr_placement ORDER BY user').all());
  const before = snap(), placed = old();
  const plans = (d.prepare('SELECT COUNT(*) n FROM tr_plan').get() as { n: number }).n;
  const dry = S.rollback093(d, false);
  assert.deepEqual(Object.keys(dry.counts), ['tr_probe', 'tr_case_ans', 'tr_place_skip', 'tr_review']);
  assert.ok(dry.counts.tr_probe >= 1 && dry.counts.tr_case_ans >= 4 && dry.counts.tr_place_skip >= 4 && dry.counts.tr_review >= 3);
  assert.deepEqual([dry.cols, dry.cfgRow], [['mods', 'skills', 'weeks', 'plan'], true]); assert.equal(dry.placed, 3);
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tr_probe').get() as { n: number }).n, dry.counts.tr_probe, '先看:什么都没动');
  S.rollback093(d, true);
  for (const t of S.TABLES_093) assert.equal(d.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(t), undefined, t);
  assert.deepEqual((d.prepare('PRAGMA table_info(tr_placement)').all() as { name: string }[]).map((r) => r.name), ['user', 'self', 'bizs', 'levels', 'comment', 'at', 'by']);
  assert.equal(d.prepare("SELECT 1 FROM tr_config WHERE key = 'cases'").get(), undefined);
  assert.equal(old(), placed, '业务、起步级别、评语、谁定的:一个字不动');
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tr_plan').get() as { n: number }).n, plans, '生成过的个人计划是 REQ-092 的数据,不动');
  const again = S.rollback093(d, true);
  assert.deepEqual([Object.values(again.counts), again.cols, again.cfgRow], [[-1, -1, -1, -1], [], false], '再跑一次:没有要回退的');
  /* 重新升级:表和字段回来,是空的;关卡、级别和回退前一样;案例题库回到出厂内容 */
  S.ensure093(d);
  assert.equal(snap(), before);
  assert.deepEqual(S.readCases(d).list.map((c) => [c.id, c.off]), [['C1', false]]);
  assert.deepEqual(entry(PD, 'Tess', T).result!.mods, null);
  assert.deepEqual(entry(PD, 'Tess', T).steps, { self: 'done', probe: 'na', case: 'na', talk: 'done', place: 'done' });
});
