/* REQ-100 · 管理案例题交了以后有提醒;成长档案里能直接打分、填结果。
   验收(文档 §3)逐条(页面上的在端到端里测;这里测规则和接口):
   ① 没有带教人的人交了题 → PD、BD(FW)都收到提醒,写着这个人的名字;带教别人的 PM、别的 PM 收不到;
   ② 提醒点了去哪里:那个人的成长档案 + 打开打分面板;
   ③ 五问没打全不能保存(400);保存后合计正确;提醒变成「结果待填」(只给打分的人);填完结果生成个人计划草稿、提醒没了;
   ④ 打完分:PD、BD、FW 的「待打分」都没了;本人出现「已打分」,打开自己的成长档案后消失;本人拿不到评分细则;重新打分 → 再出现一次;
   ⑤ 有带教人的:提醒只到带教人;PD 没有这一行,但「待我评估」里仍然有、仍然能代打;「待我评估 N 项」不重复算单列的那几条;
   ⑥ 不是他带教人的 PM 调打分接口 → 403;
   ⑦ 入职定级第 3 步的案例题:同样有提醒(有带教人 → 带教人;没有 → PD / BD);打完分以后是「等定级」,不另出「结果待填」;
   ⑨ 没有人交题时什么都没有;
   另:带教人的账号被删除 → 当作没有带教人;上线前打的分不给本人补提醒;改名跟着改;回退只删那张小表。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-100-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle, notices } = await import('../../server/train062.ts');
const { setProbation } = await import('../../server/trainStore.ts');
const S = await import('../../server/notice100.ts');
const L = await import('../notice100.ts');
const { pdTodos } = await import('../profile096.ts');
type N100 = import('../notice100.ts').N100;
type Fact100 = import('../notice100.ts').Fact100;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), BD = U('BD', 'bd'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior:Alice、Tess 的带教人
const SKYE = U('Skye', 'pm');    // 另一个 PM(不带人)
const REX = U('Rex', 'pm');      // 在职、没有带教人
const ALICE = U('Alice', 'pm');  // 在职、JM 带
const TESS = U('Tess', 'pm');    // 新人、JM 带(入职定级)
const NOEL = U('Noel', 'pm');    // 新人、带教人(Gone)的账号已经删除 = 没有带教人(入职定级)
const GONE = U('Gone', 'pm');    // Noel 原来的带教人,账号删了
const OLD = U('Old', 'pm');      // 带教人账号后来被删的那个人的带教人
const BEA = U('Bea', 'pm');      // 在职、Old 带
const CANDY = U('Candy', 'sales');
for (const u of [PD, BD, FW, JM, SKYE, REX, ALICE, TESS, NOEL, GONE, OLD, BEA, CANDY]) createUser(`t100_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const MIN = 60000;
const NOW = new Date(2026, 11, 28, 10).getTime();   // 2026-12-28 周一上午
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) return e.status; console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const res = <T,>(me: typeof PD, b: Record<string, unknown>, at = NOW) => run(me, b, at).result as T;
const N = (me: typeof PD, at = NOW): N100 => notices(me, at);
const who = (list: { user: string }[]) => list.map((x) => x.user);
const ANS = ['客户周四发来新版立面图', '多 3 天，周一交不了', '问过深圳工期', '方案 A 按新图重做，方案 B 先交旧图', '请主管周五前决定'];
const none = (me: typeof PD, at = NOW) => assert.deepEqual(N(me, at), { score: [], result: [], scored: [] }, me.name);

test('纯计算:提醒给谁、文字、点了去哪里、「待我评估 N 项」不重复算', () => {
  const f = (o: Partial<Fact100>): Fact100 => ({ user: 'Rex', mentor: '', entry: false, review: 7, ans: 31, open: true, state: 'submitted', submittedAt: 100, scoredBy: '', scoredAt: null, total: null, ...o });
  const pd = { name: 'PD', admin: true }, jm = { name: 'JM', admin: false }, skye = { name: 'Skye', admin: false };
  /* 没有带教人 → 所有 PD / BD;别的 PM 没有 */
  assert.equal(L.remindsMe(f({}), pd), true); assert.equal(L.remindsMe(f({}), jm), false);
  /* 有带教人 → 只给带教人,PD / BD 不另外提醒 */
  assert.equal(L.remindsMe(f({ mentor: 'JM' }), jm), true); assert.equal(L.remindsMe(f({ mentor: 'JM' }), pd), false); assert.equal(L.remindsMe(f({ mentor: 'JM' }), skye), false);
  /* 带教人自己就是 PD(Eric → 总监 PD):给这位 PD,别的 PD / BD 没有 */
  assert.equal(L.remindsMe(f({ mentor: 'PD' }), pd), true); assert.equal(L.remindsMe(f({ mentor: 'PD' }), { name: 'BD', admin: true }), false);
  /* 自己交的不提醒自己 */
  assert.equal(L.remindsMe(f({ user: 'PD' }), pd), false);
  const facts = [f({}), f({ user: 'Alice', mentor: 'JM', ans: 32, submittedAt: 50 }), f({ user: 'Kai', ans: 33, state: 'scored', scoredBy: 'PD', scoredAt: 200, total: 8 }),
    f({ user: 'Tess', entry: true, review: null, ans: 34, state: 'scored', scoredBy: 'PD', scoredAt: 210, total: 9 }), f({ user: 'Zed', ans: 35, open: false })];
  const p = L.pickN100(facts, pd);
  assert.deepEqual(who(p.score), ['Rex'], '有带教人的 Alice 不给 PD;已经结束的不算');
  assert.deepEqual(p.result.map((x) => [x.user, x.total]), [['Kai', 8]], '入职定级打完分 = 等定级,不另出「结果待填」');
  assert.deepEqual(who(L.pickN100(facts, jm).score), ['Alice']); assert.deepEqual(L.pickN100(facts, jm).result, []);
  assert.deepEqual(L.pickN100(facts, { name: 'BD', admin: true }).result, [], '结果待填只给打分的那个人');
  /* 本人「已打分」:上线以后打的、而且打完以后没看过 */
  assert.equal(L.unseen100(500, 100, undefined), true); assert.equal(L.unseen100(500, 100, 500), false);
  assert.equal(L.unseen100(600, 100, 500), true, '重新打过分');
  assert.equal(L.unseen100(50, 100, undefined), false, '上线前打的不补'); assert.equal(L.unseen100(null, 0, undefined), false);
  /* 文字:中英两套,英文里没有中文 */
  assert.equal(L.scoreLine('Rex', '2026/12/28', 'zh'), '管理案例题待打分:Rex(2026/12/28)');
  assert.equal(L.resultLine('Rex', 'zh'), '管理测评结果待填:Rex');
  assert.equal(L.scoredLine(9, 'zh'), '管理案例题已打分:9 / 10');
  assert.equal(L.bellLine('Rex', 'zh'), 'Rex 交了管理案例题,等你打分');
  for (const en of [L.scoreLine('Rex', '12/28/2026', 'en'), L.resultLine('Rex', 'en'), L.scoredLine(9, 'en'), L.bellLine('Rex', 'en')]) { assert.ok(!CJK.test(en), en); assert.ok(en.length > 10); }
  assert.match(L.bellLine('Rex', 'en'), /^Rex /); assert.ok(!/\b(he|she|his|her|him)\b/i.test([L.bellLine('Rex', 'en'), L.scoredLine(9, 'en')].join(' ')), '英文不分性别');
  /* 点了去哪里:成长档案里那个人 + 打开打分面板 / 结果那一步;本人的 → 自己的档案 */
  assert.equal(L.subOf100({ kind: 'score', user: 'Rex' }), 'Rex#score');
  assert.equal(L.subOf100({ kind: 'result', user: 'Rex' }), 'Rex#result');
  assert.equal(L.subOf100({ kind: 'scored', user: 'Rex' }), '#place');
  /* PD / BD 要处理的 */
  const n: N100 = { ...L.emptyN100(), ...p };
  const td = L.todos100(n);
  assert.deepEqual(td.map((x) => [x.key, x.n, x.zh, x.sub]), [['mcase', 1, '管理案例题待打分 1 人:Rex', 'Rex#score'], ['mresult', 1, '管理测评结果待填:Kai', 'Kai#result']]);
  assert.ok(td.every((x) => !CJK.test(x.en)));
  assert.deepEqual(L.todos100(L.emptyN100()), []); assert.deepEqual(L.todos100(null), []);
  /* 待我评估 N 项:单列出来的那几条不再重复算 */
  const queue = [{ kind: 'mcase', id: 31 }, { kind: 'mcase', id: 32 }, { kind: 'task', id: 31 }, { kind: 'placement' }];
  assert.equal(L.queueRest(queue, n), 3, 'Rex 的那条单列了;Alice 的(有带教人、PD 没被提醒)还算在 N 里');
  assert.equal(L.queueRest(queue, null), 4); assert.equal(L.queueRest(null, n), 0);
  assert.equal(L.countN100(n), 2); assert.equal(L.countN100(null), 0);
});

test('PD / BD 要处理的:多两项,没有就不出', () => {
  const base = { placing: [], quizEmpty: 0, quizAll: 3, noLevel: [], noMentor: [], drafts: [], teamOpen: 0, behavDue: [], quarter: '2026 Q4' };
  assert.deepEqual(pdTodos(base), []);
  const n: N100 = { score: [{ kind: 'score', user: 'Rex', entry: false, review: 1, ans: 5, at: 1, total: null }, { kind: 'score', user: 'Noel', entry: true, review: null, ans: 6, at: 2, total: null }], result: [], scored: [] };
  const t = pdTodos({ ...base, notice: n });
  assert.deepEqual(t.map((x) => [x.key, x.zh, x.go]), [['mcase', '管理案例题待打分 2 人:Rex、Noel', { name: 'profile', sub: 'Rex#score' }]]);
});

let RID = 0, REX_ANS = 0;
test('准备:带教关系、新人期;没有人交题时什么都没有(验收 ⑨)', () => {
  for (const [w, lv] of [['JM', 'senior'], ['Old', 'senior'], ['Gone', 'senior']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: w, level: lv })), 200, w);
  for (const [w, m] of [['Alice', 'JM'], ['Tess', 'JM'], ['Bea', 'Old'], ['Noel', 'Gone']] as const) assert.equal(status(() => run(PD, { op: 'setMentor', user: w, mentor: m })), 200, w);
  for (const w of ['Tess', 'Noel']) assert.equal(status(() => run(PD, { op: 'startNovice', user: w, start: '2026-12-21' })), 200, w);
  d.prepare('UPDATE users SET deleted_at = ? WHERE name = ?').run(NOW, 'Gone');   // Noel 的带教人离职、账号删了
  setProbation(d, 'Alice', { status: 'confirmed', by: '系统 System', at: NOW, note: '测试:已转正' });
  for (const me of [PD, BD, FW, JM, SKYE, REX, ALICE, TESS, NOEL, CANDY]) none(me);
  assert.deepEqual(bundle(PD, NOW).notice100, { score: [], result: [], scored: [] });
  assert.ok(S.since100(d) > 0, '记了上线时间');
  /* 测试里的时间是 2026-12-28;把「上线时间」放到它前面(真实的是启动测试库的那一刻) */
  d.prepare('UPDATE app_settings SET value = ? WHERE key = ?').run(String(NOW - MIN), S.SINCE_KEY_100);
});

test('验收 ①②:没有带教人的 Rex 交了题 → PD、BD、FW 都收到,写着名字;别人收不到;大包里的和小接口的一样', () => {
  RID = res<{ review: number }>(PD, { op: 'reviewOpen', user: 'Rex' }).review;
  none(PD);   // 只是发起,还没交
  REX_ANS = res<{ id: number }>(REX, { op: 'caseStart', review: RID }).id;
  none(PD);   // 在写,还没交
  assert.equal(status(() => run(REX, { op: 'caseSubmit', id: REX_ANS, answers: ANS }, NOW + 10 * MIN)), 200);
  const T = NOW + 11 * MIN;
  for (const me of [PD, BD, FW]) {
    const n = N(me, T);
    assert.deepEqual(n.score.map((x) => [x.kind, x.user, x.entry, x.review, x.ans, x.at]), [['score', 'Rex', false, RID, REX_ANS, NOW + 10 * MIN]], me.name);
    assert.deepEqual([n.result, n.scored], [[], []]);
    assert.deepEqual(bundle(me, T).notice100, n, '大包里的那一份 = 小接口的');
    assert.equal(L.subOf100(n.score[0]), 'Rex#score');
  }
  for (const me of [JM, SKYE, REX, CANDY, ALICE]) none(me, T);
  /* 待我评估里原来就有的那一条还在;N 不重复算 */
  const b = bundle(PD, T);
  assert.ok(b.queue.some((q) => q.kind === 'mcase' && q.user === 'Rex' && q.id === REX_ANS));
  assert.equal(L.queueRest(b.queue, b.notice100), b.queue.length - 1);
});

test('验收 ⑥③:别的 PM 打分 403;五问没打全不能保存;保存后合计正确、提醒变成「结果待填」(只给打分的人)', () => {
  const T = NOW + 20 * MIN;
  for (const me of [SKYE, JM, CANDY]) assert.equal(status(() => run(me, { op: 'caseScore', id: REX_ANS, scores: [2, 2, 2, 2, 2] }, T)), 403, me.name);
  assert.equal(status(() => run(REX, { op: 'caseScore', id: REX_ANS, scores: [2, 2, 2, 2, 2] }, T)), 403, '本人不能给自己打分');
  assert.equal(status(() => run(BD, { op: 'caseScore', id: REX_ANS, scores: [2, 2, 2, 1] }, T)), 400, '五问没打全');
  assert.equal(N(PD, T).score.length, 1, '没保存成,提醒还在');
  assert.deepEqual(res(BD, { op: 'caseScore', id: REX_ANS, scores: [2, 2, 1, 1, 2], comment: '做法只写了一个' }, T), { ok: true, total: 8, weak: ['M5', 'M6', 'M7'] });
});

test('验收 ④:打完分 —— PD、BD、FW 的「待打分」一起消失;本人出现「已打分」,打开成长档案后消失;本人拿不到评分细则', () => {
  const T = NOW + 21 * MIN;
  for (const me of [PD, FW]) none(me, T);
  const bd = N(BD, T);
  assert.deepEqual([bd.score, bd.scored], [[], []]);
  assert.deepEqual(bd.result.map((x) => [x.kind, x.user, x.review, x.total]), [['result', 'Rex', RID, 8]], '结果待填:只给打分的 BD');
  assert.equal(L.subOf100(bd.result[0]), 'Rex#result');
  /* 本人 */
  const mine = N(REX, T);
  assert.deepEqual(mine.scored.map((x) => [x.kind, x.user, x.total, x.ans]), [['scored', 'Rex', 8, REX_ANS]]);
  assert.equal(L.lineOf(mine.scored[0], 'zh', ''), '管理案例题已打分:8 / 10');
  assert.equal(L.subOf100(mine.scored[0]), '#place');
  const rb = bundle(REX, T);
  assert.equal(rb.place.cases, null, '本人拿不到评分细则');
  assert.ok(!JSON.stringify(rb.place.mine).includes('weak'), '弱项对应的模块也不给本人');
  /* 打开自己的成长档案 = 页面调一次 caseSeen */
  assert.deepEqual(res(REX, { op: 'caseSeen' }, T + MIN), { seen: 1 });
  none(REX, T + 2 * MIN);
  assert.deepEqual(res(REX, { op: 'caseSeen' }, T + 3 * MIN), { seen: 0 }, '没有要记的');
  /* 别人调 caseSeen 只动自己的,不会把 Rex 的提醒清掉(这里 BD 的是「结果待填」,不受影响) */
  assert.deepEqual(res(BD, { op: 'caseSeen' }, T + 3 * MIN), { seen: 0 });
  assert.equal(N(BD, T + 3 * MIN).result.length, 1);
});

test('规则不变:这次测评结束以前可以重新打分 → 本人再提醒一次;填完结果生成个人计划草稿、提醒全没了、分数不能再改(验收 ③ 后半)', () => {
  const T = NOW + 30 * MIN;
  assert.deepEqual(res(PD, { op: 'caseScore', id: REX_ANS, scores: [2, 2, 2, 1, 2] }, T), { ok: true, total: 9, weak: ['M5', 'M7'] });
  assert.deepEqual(N(REX, T + MIN).scored.map((x) => x.total), [9], '重新打过分,再出现一次');
  assert.deepEqual(who(N(PD, T + MIN).result), ['Rex'], '现在是 PD 打的分 → 结果待填给 PD');
  assert.deepEqual(N(BD, T + MIN).result, []);
  const r = res<{ plan: number }>(PD, { op: 'reviewDone', id: RID, mods: ['M5', 'M7'], weeks: 4 }, T + 2 * MIN);
  assert.ok(r.plan > 0, '生成了个人计划草稿(原有行为)');
  for (const me of [PD, BD, FW]) none(me, T + 3 * MIN);
  assert.equal(status(() => run(PD, { op: 'caseScore', id: REX_ANS, scores: [2, 2, 2, 2, 2] }, T + 4 * MIN)), 409, '结束以后分数不能再改');
  assert.deepEqual(N(REX, T + 4 * MIN).scored.map((x) => x.total), [9], '本人没打开档案之前一直在');
  run(REX, { op: 'caseSeen' }, T + 5 * MIN);
  none(REX, T + 6 * MIN);
});

test('验收 ⑤:有带教人的 Alice → 提醒只到 JM;PD 没有这一行,但「待我评估」里仍然有、仍然能代打', () => {
  const T = NOW + 60 * MIN;
  const rid = res<{ review: number }>(PD, { op: 'reviewOpen', user: 'Alice' }, T).review;
  const id = res<{ id: number }>(ALICE, { op: 'caseStart', review: rid }, T).id;
  run(ALICE, { op: 'caseSubmit', id, answers: ANS }, T + 5 * MIN);
  assert.deepEqual(who(N(JM, T + 6 * MIN).score), ['Alice']);
  for (const me of [PD, BD, FW, SKYE]) none(me, T + 6 * MIN);
  const b = bundle(PD, T + 6 * MIN);
  assert.ok(b.queue.some((q) => q.kind === 'mcase' && q.user === 'Alice'), 'PD 的待我评估里仍然有');
  assert.equal(L.queueRest(b.queue, b.notice100), b.queue.length, 'PD 没被单独提醒 → 还算在 N 里');
  const jb = bundle(JM, T + 6 * MIN);
  assert.equal(L.queueRest(jb.queue, jb.notice100), jb.queue.length - 1, 'JM 单列了一行 → N 里不重复算');
  /* PD 代打 */
  assert.deepEqual(res(PD, { op: 'caseScore', id, scores: [2, 2, 2, 2, 2] }, T + 7 * MIN), { ok: true, total: 10, weak: [] });
  none(JM, T + 8 * MIN);
  assert.deepEqual(who(N(PD, T + 8 * MIN).result), ['Alice'], 'PD 打的分 → 结果待填给 PD');
  assert.deepEqual(N(ALICE, T + 8 * MIN).scored.map((x) => x.total), [10]);
  /* 取消这次测评 → 提醒没了,本人的「已打分」也不留 */
  assert.equal(status(() => run(PD, { op: 'reviewCancel', id: rid }, T + 9 * MIN)), 200);
  none(PD, T + 10 * MIN); none(ALICE, T + 10 * MIN);
});

test('验收 ⑦:入职定级第 3 步的案例题 —— 有带教人 → 带教人;没有 → PD / BD;打完分是「等定级」,不另出「结果待填」', () => {
  const T = NOW + 120 * MIN;
  const tid = res<{ id: number }>(TESS, { op: 'caseStart' }, T).id;
  run(TESS, { op: 'caseSubmit', id: tid, answers: ANS }, T + 5 * MIN);
  const nid = res<{ id: number }>(NOEL, { op: 'caseStart' }, T).id;
  run(NOEL, { op: 'caseSubmit', id: nid, answers: ANS }, T + 6 * MIN);
  const jm = N(JM, T + 7 * MIN);
  assert.deepEqual(jm.score.map((x) => [x.user, x.entry, x.review, x.ans]), [['Tess', true, null, tid]]);
  for (const me of [PD, BD, FW]) assert.deepEqual(N(me, T + 7 * MIN).score.map((x) => [x.user, x.entry, x.ans]), [['Noel', true, nid]], me.name);
  none(SKYE, T + 7 * MIN);
  assert.equal(status(() => run(SKYE, { op: 'caseScore', id: tid, scores: [2, 2, 2, 2, 2] }, T + 8 * MIN)), 403);
  assert.deepEqual(res(JM, { op: 'caseScore', id: tid, scores: [2, 2, 2, 2, 1] }, T + 8 * MIN), { ok: true, total: 9, weak: ['M0'] });
  const after = N(JM, T + 9 * MIN);
  assert.deepEqual([after.score, after.result], [[], []], '入职定级:打完分以后原来就有「带教人填定级结果」,不重复出一行');
  assert.ok(bundle(JM, T + 9 * MIN).queue.some((q) => q.kind === 'placement' && q.user === 'Tess'), '原来的「等定级」还在待我评估里');
  assert.deepEqual(N(TESS, T + 9 * MIN).scored.map((x) => [x.total, x.entry]), [[9, true]]);
  /* PD 的那一条(Noel)还在 */
  assert.deepEqual(who(N(PD, T + 9 * MIN).score), ['Noel']);
  assert.deepEqual(res(FW, { op: 'caseScore', id: nid, scores: [1, 1, 1, 1, 1] }, T + 10 * MIN), { ok: true, total: 5, weak: ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7'] });
  for (const me of [PD, BD, FW]) none(me, T + 11 * MIN);
});

test('带教人的账号被删除 → 当作没有带教人,提醒给 PD / BD;上线前打的分不给本人补提醒', () => {
  const T = NOW + 180 * MIN;
  const rid = res<{ review: number }>(PD, { op: 'reviewOpen', user: 'Bea' }, T).review;
  const id = res<{ id: number }>(BEA, { op: 'caseStart', review: rid }, T).id;
  run(BEA, { op: 'caseSubmit', id, answers: ANS }, T + 5 * MIN);
  assert.deepEqual(who(N(OLD, T + 6 * MIN).score), ['Bea']); none(PD, T + 6 * MIN);
  d.prepare('UPDATE users SET deleted_at = ? WHERE name = ?').run(T, 'Old');
  for (const me of [PD, BD, FW]) assert.deepEqual(who(N(me, T + 7 * MIN).score), ['Bea'], me.name);
  /* 上线时间挪到以后 = 这些分都是「上线前打的」 */
  run(PD, { op: 'caseScore', id, scores: [2, 2, 2, 2, 2] }, T + 8 * MIN);
  assert.equal(N(BEA, T + 9 * MIN).scored.length, 1);
  const since = S.since100(d);
  d.prepare('UPDATE app_settings SET value = ? WHERE key = ?').run(String(T + 60 * MIN), S.SINCE_KEY_100);
  assert.equal(N(BEA, T + 9 * MIN).scored.length, 0, '上线前打的分不补');
  d.prepare('UPDATE app_settings SET value = ? WHERE key = ?').run(String(since), S.SINCE_KEY_100);
  assert.equal(N(BEA, T + 9 * MIN).scored.length, 1);
});

test('改名跟着改;回退:只删那张小表和上线时间,打分、作答、定级结果一个不少', () => {
  const T = NOW + 240 * MIN;
  run(TESS, { op: 'caseSeen' }, T);
  assert.equal((d.prepare(`SELECT COUNT(*) AS n FROM ${S.SEEN_TABLE_100} WHERE user = 'Tess'`).get() as { n: number }).n, 1);
  S.rename100(d, 'Tess', 'Tess2');
  assert.equal((d.prepare(`SELECT COUNT(*) AS n FROM ${S.SEEN_TABLE_100} WHERE user = 'Tess2'`).get() as { n: number }).n, 1);
  S.rename100(d, 'Tess2', 'Tess');
  const count = () => ['tr_case_ans', 'tr_review', 'tr_plan'].map((t) => (d.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n);
  const before = count();
  const scores = JSON.stringify(d.prepare('SELECT id, scores, total, scored_by FROM tr_case_ans ORDER BY id').all());
  const dry = S.rollback100(d, false);
  assert.equal(dry.table, true); assert.ok(dry.rows >= 2); assert.ok(dry.since > 0);
  assert.equal(S.rollback100(d, false).rows, dry.rows, '只看不改');
  S.rollback100(d, true);
  assert.equal(d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(S.SEEN_TABLE_100), undefined);
  assert.equal(S.since100(d), 0);
  assert.deepEqual(count(), before);
  assert.equal(JSON.stringify(d.prepare('SELECT id, scores, total, scored_by FROM tr_case_ans ORDER BY id').all()), scores);
  /* 回退以后旧版本的代码不读这张表;这一版的代码在表不在时也不报错 */
  assert.deepEqual(N(TESS, T).scored, []);
  S.ensure100(d, T);
  assert.equal(S.since100(d), T);
});
