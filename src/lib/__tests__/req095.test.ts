/* REQ-095 · 管理行为五项评分表;补训对应表;评估没过 → 建议补训,评估人确认后才加进计划(JM 12/23 定:不自动加)。
   验收(文档 §3)逐条:
   ① PD 给测试新人打 5、4、4、2、4 → 平均 3.8 但「问题解决」2 分 → 没过 → 一条建议「用五问补交一份 Decision Paper」(M5、M6);
      确认之前:计划里没有、模块没开、没有提醒;确认以后:计划下一周多一条补训、M5 M6 都在修、本人和带教人「我的待办」各一条;
   ② 同一季度再打一次、「问题解决」还是 2:不重复;下个季度打成 3:那条补训自动完成;
   ③ 效果图小测验 60 分:建议「重读该业务 B / C / D，带教人口头抽 3 个错题」;确认后重考 85 分自动完成;
   ④ 讲解「应对提问」2 分(对应表里没有):兜底那一条;
   ⑤ 没有个人计划的人:确认后在「待补训」里;建计划后能排进某一周;
   ⑥ 评分人名单空着:只有 PD / BD 能打;JM 加进名单后能给自己带的人打;Skye 接口 403;
   ⑦ 评分人的「本季度还没打管理行为分的人」;打完后消失;
   ⑧ 「评估与补训」:9 行 = 附录 G;PD 改一行、停用一行,之后新的没过按改后的来;JM 只读;Alice 没有这个页签;
   ⑨ PD 手动关掉一条补训:不写原因不能关;⑩ 升级前已有的没过记录:没有补加;
   ⑪ 管理行为没过的人:关卡状态、级别、能力矩阵、晋级条件都没变;⑫ 文案中英两套;回退在测试库跑一遍。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-095-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { addAssess, addTrack, levelsOf, saveQuiz, savePlacement, viewOf } = await import('../../server/trainStore.ts');
const S = await import('../../server/fix095.ts');
const L = await import('../fix095.ts');
const { KIND_ROWS } = await import('../plan092.ts');
const { DEFAULT_RUBRICS } = await import('../train.ts');
type FixView = import('../fix095.ts').FixView;
type Bundle095 = import('../../server/fix095.ts').Bundle095;
type PlanView = import('../plan092.ts').PlanView;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior:Alice、Kai 的带教人
const SKYE = U('Skye', 'pm');    // Senior:Bea 的带教人(不在评分人名单里)
const ALICE = U('Alice', 'pm');  // 新人:效果图「可协助」→ 关 3-2 在走;有定稿的个人计划
const KAI = U('Kai', 'pm');      // 新人:在关 2(效果图小测验);没有个人计划
const BEA = U('Bea', 'pm');      // 在职 PM,带教人 Skye,没有个人计划
const REX = U('Rex', 'pm');      // 在职 PM,没有带教人
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, JM, SKYE, ALICE, KAI, BEA, REX, CANDY]) createUser(`t095_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const Q1 = new Date(2026, 0, 7, 10).getTime();       // 2026 Q1,周三(Alice 的计划第 1 周)
const Q1B = new Date(2026, 1, 11, 10).getTime();     // 同一季度晚一点(计划第 6 周)
const Q2 = new Date(2026, 3, 8, 10).getTime();       // 2026 Q2
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) { MSGS.push(e.message); return e.status; } console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = Q1) => act(me, b, at) as { ok: boolean; result: unknown };
const fx = (me: typeof PD, at = Q1) => (bundle(me, at) as unknown as { fix: Bundle095 }).fix;
const rows = (where = '1 = 1', ...a: unknown[]) => d.prepare(`SELECT * FROM tr_fix WHERE ${where} ORDER BY id`).all(...a) as { id: number; user: string; item: string; status: string; zh: string; mods: string; recheck: string; plan: number | null; week: number | null; row: string; opened: string; done_how: string; reason: string }[];
const stagesOf = (who: string, at = Q1) => JSON.stringify({ st: viewOf(d, who, at).stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), lv: levelsOf(d, who) });
const matrixOf = (at = Q1) => JSON.stringify((bundle(PD, at).matrix || []).map((r) => [r.name, r.pmLevel, r.mentor, r.levels, r.selected, r.noviceDone, r.promo, r.promoState, r.exit?.status]));
const modsOn = (who: string, at = Q1) => (viewOf(d, who, at).exit?.mods || []).filter((m) => m.on).map((m) => m.id);
const has = (key: string) => !!d.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(key);
const count = (t: string) => (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const planOf = (me: typeof PD, who: string, at = Q1) => (bundle(me, at) as unknown as { plans: Record<string, { cur: PlanView | null }> }).plans[who]?.cur || null;
const booked = (who: string, key: string, kind: 'present' | 'sim', at = Q1) => addAssess(d, { user: who, key, kind, status: 'booked', by: who, at });
const sc = (xs: number[]) => xs.map((x) => ({ s: x, c: '' }));

test('纯计算:五项、对应表的出厂值(附录 F、G),中英两套', () => {
  assert.deepEqual(L.DEFAULT_BEHAV.items.map((x) => x.zh), ['需求管理', '计划与控制', '沟通协调', '问题解决', '交付意识']);
  assert.equal(L.DEFAULT_BEHAV.items.length, L.BEHAV_N);
  for (const it of L.DEFAULT_BEHAV.items) { assert.ok(it.en && !CJK.test(it.en), it.zh); }
  const m = L.DEFAULT_FIXMAP;
  assert.equal(m.length, 9);
  assert.deepEqual(m.map((r) => [r.on, r.rubric, r.item, r.zh, r.mods, r.recheck]), [
    ['quiz', '', -1, '重读该业务 B / C / D，带教人口头抽 3 个错题', [], 'retake'],
    ['rubric', 'present', 1, '再跟一次该业务的交接会，画出阶段和确认节点', [], 'rescore'],
    ['rubric', 'simBrief', 0, '对照该业务资料清单逐项练一遍', ['M1'], 'rescore'],
    ['rubric', 'simEmail', 3, '在真实项目上连续 3 次按时转意见，带教人签核', [], 'sign'],
    ['rubric', 'behav', 0, '补交 Project Brief 或 Change Log', ['M1', 'M7'], 'next'],
    ['rubric', 'behav', 1, '补交 WBS 或 Risk Register', ['M2', 'M4'], 'next'],
    ['rubric', 'behav', 2, '主持一次会议并当天发纪要', ['M3'], 'next'],
    ['rubric', 'behav', 3, '用五问补交一份 Decision Paper', ['M5', 'M6'], 'next'],
    ['rubric', 'behav', 4, '补交一份 Project Close-out', ['M8'], 'next'],
  ]);
  for (const r of m) { assert.ok(r.en && !CJK.test(r.en), r.zh); assert.equal(r.off, false); }
  /* 对应表指的「第几项」和出厂的评分表对得上 */
  assert.match(DEFAULT_RUBRICS.present.items[1].zh, /^流程清楚/); assert.match(DEFAULT_RUBRICS.present.items[2].zh, /^应对提问/);
  assert.match(DEFAULT_RUBRICS.simBrief.items[0].zh, /^资料问全/); assert.match(DEFAULT_RUBRICS.simEmail.items[3].zh, /^2 小时内/);
  assert.ok(!CJK.test(L.FALLBACK.en)); assert.equal(L.FALLBACK.zh, '按带教人的意见重做');
  /* 个人计划:「补训」和「额外内容」分开两行,补训在上面 */
  const kinds = KIND_ROWS.map((r) => r.kind);
  assert.deepEqual(kinds, ['stage', 'mod', 'skill', 'fix', 'extra', 'exit']);
  assert.deepEqual([KIND_ROWS[3].zh, KIND_ROWS[3].en], ['补训', 'Remedial']);
});

test('纯计算:没过的项、按对应表给建议、再评方式、季度、排到第几周', () => {
  const pass = { avg: 3.5, min: 3 };
  assert.deepEqual(L.failIdx([5, 4, 4, 2, 4], pass), [3], '平均 3.8,但有一项 2 分');
  assert.deepEqual(L.failIdx([2, 4, 2, 4], pass), [0, 2]);
  assert.deepEqual(L.failIdx([3, 3, 3, 4], pass), [-1], '没有哪一项低于 3,但平均 3.25 不够 → 整张表');
  assert.deepEqual(L.failIdx([4, 4, 3, 3], pass), [], '平均 3.5、没有低于 3 → 通过');
  assert.deepEqual(L.failIdx([], pass), []);
  const map = L.normFixMap(undefined);
  assert.equal(L.suggestFor(map, { src: 'behav', biz: '', rubric: 'behav', idx: 3 }).zh, '用五问补交一份 Decision Paper');
  assert.deepEqual(L.suggestFor(map, { src: 'behav', biz: '', rubric: 'behav', idx: 3 }).mods, ['M5', 'M6']);
  assert.deepEqual(L.suggestFor(map, { src: 'behav', biz: '', rubric: 'behav', idx: 3 }, ['M5']).mods, ['M5'], '模块库里已经没有的模块不带');
  assert.equal(L.suggestFor(map, { src: 'quiz', biz: 'persp', rubric: '', idx: -1 }).row, 'G1');
  assert.equal(L.suggestFor(map, { src: 'quiz', biz: '', rubric: '', idx: -1 }).row, '', '主线的测验(关 1)对应表里没有 → 兜底');
  const fb = L.suggestFor(map, { src: 'rubric', biz: 'persp', rubric: 'present', idx: 2 });
  assert.deepEqual([fb.row, fb.zh, fb.mods, fb.recheck], ['', '按带教人的意见重做', [], 'rescore'], '讲解「应对提问」不在对应表里 → 兜底');
  assert.equal(L.suggestFor(map, { src: 'rubric', biz: '', rubric: 'present', idx: -1 }).row, '', '整张表 → 兜底');
  /* 某个业务自己的一行优先于通用的那一行;停用的行不算 */
  const own = [...map, { ...map[0], id: 'R1', biz: 'anim', zh: '动画专用' }];
  assert.equal(L.suggestFor(own, { src: 'quiz', biz: 'anim', rubric: '', idx: -1 }).zh, '动画专用');
  assert.equal(L.suggestFor(own, { src: 'quiz', biz: 'led', rubric: '', idx: -1 }).row, 'G1');
  assert.equal(L.suggestFor(map.map((r) => (r.id === 'G8' ? { ...r, off: true } : r)), { src: 'behav', biz: '', rubric: 'behav', idx: 3 }).row, '', '停用的行 → 兜底');
  /* 再评方式 */
  assert.deepEqual(L.rechecksFor('quiz', ''), ['retake', 'sign']); assert.deepEqual(L.rechecksFor('rubric', 'behav'), ['next', 'sign']); assert.deepEqual(L.rechecksFor('rubric', 'present'), ['rescore', 'sign']);
  assert.deepEqual([L.recheckText('retake', '').zh, L.recheckText('rescore', 'present').zh, L.recheckText('rescore', 'simBrief').zh, L.recheckText('sign', 'simEmail').zh, L.recheckText('next', 'behav').zh, L.recheckText('rescore', 'present', true).zh],
    ['重考', '重讲', '重演', '带教人签核', '下季度重打', '重新评这一张表']);
  for (const r of L.RECHECKS) assert.ok(!CJK.test(L.recheckText(r, 'present').en));
  /* 季度、周 */
  assert.deepEqual([L.quarterKey(Q1), L.quarterKey(Q1B), L.quarterKey(Q2), L.quarterKey(new Date(2026, 11, 31, 23).getTime())], ['2026-Q1', '2026-Q1', '2026-Q2', '2026-Q4']);
  assert.ok('2026-Q1' < '2026-Q2' && '2026-Q4' < '2027-Q1', '季度的写法可以直接比先后');
  assert.deepEqual([L.fixWeek(1, 12), L.fixWeek(11, 12), L.fixWeek(12, 12), L.fixWeek(15, 12), L.fixWeek(0, 12)], [2, 12, 12, 12, 1]);
  assert.deepEqual([L.fixIdOfCell(L.fixCellId(7)), L.fixIdOfCell(-7), L.fixIdOfCell(12)], [7, null, null], '补训的格子和额外内容的格子(-id)不会撞');
  assert.equal(L.shortItem('流程清楚:从交接到交付每一步'), '流程清楚'); assert.equal(L.shortItem('2 小时内把客户意见整理好转给深圳'), '2 小时内把客户意见整理好转给深圳');
  assert.deepEqual([L.behavDue({ level: true, novice: true, at32: false }), L.behavDue({ level: true, novice: true, at32: true }), L.behavDue({ level: true, novice: false, at32: false }), L.behavDue({ level: false, novice: false, at32: true })], [false, true, true, false]);
});

test('纯计算:读、存对应表和五项的文字', () => {
  const c = { modIds: ['M0', 'M1', 'M2', 'M3'], lens: { present: 4, simBrief: 4, simEmail: 4, behav: 5 }, bizKeys: ['persp', 'anim'], rows: L.normFixMap(undefined) };
  const two = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
  const ok = L.cleanFixRow({ on: 'rubric', rubric: 'present', item: 2, zh: ' 再讲一次 ', en: 'Present again', mods: ['M3', 'M3'], recheck: 'rescore' }, c);
  assert.deepEqual([ok.id, ok.zh, ok.mods, ok.off], ['R1', '再讲一次', ['M3'], false]);
  for (const [raw, re] of [
    [{ on: 'x', zh: 'a' }, /请选「没过的项」/], [{ on: 'rubric', rubric: 'nope', item: 0, zh: 'a' }, /请选评分表/], [{ on: 'rubric', rubric: 'present', item: 4, zh: 'a', recheck: 'rescore' }, /请选这张评分表里的一项/],
    [{ on: 'rubric', rubric: 'present', item: 2, zh: '', recheck: 'rescore' }, /请写补训动作/], [{ on: 'rubric', rubric: 'present', item: 2, zh: 'a', mods: ['M9'], recheck: 'rescore' }, /模块库里没有 M9/],
    [{ on: 'rubric', rubric: 'present', item: 2, zh: 'a', recheck: 'retake' }, /不能用这种再评方式/], [{ on: 'rubric', rubric: 'present', item: 1, zh: 'a', recheck: 'rescore' }, /已经有一行了/],
    [{ on: 'quiz', biz: 'nope', zh: 'a', recheck: 'retake' }, /没有这个业务/], [{ on: 'quiz', biz: '', zh: 'a', recheck: 'retake' }, /已经有一行了/], [{ id: 'ZZ', on: 'quiz', zh: 'a', recheck: 'retake' }, /没有这一行/],
    [{ on: 'rubric', rubric: 'present', item: 2, zh: 'x'.repeat(301), recheck: 'rescore' }, /太长了/],
  ] as [unknown, RegExp][]) { const m = two(() => L.cleanFixRow(raw, c)); assert.match(m, re); assert.ok(m.includes(' / ') && !CJK.test(m.split(' / ').pop()!), m); }
  assert.equal(L.cleanFixRow({ on: 'quiz', biz: 'anim', zh: '动画专用', recheck: 'retake' }, c).biz, 'anim', '某个业务自己的一行可以和通用的那一行并存');
  assert.equal(L.cleanFixRow({ id: 'G1', on: 'quiz', biz: '', zh: '改了', recheck: 'sign' }, c).id, 'G1', '改原来的一行');
  /* 读:不是数组 = 出厂;坏的行丢掉;空数组 = PD 把它们都删了(这里不会,只能停用) */
  assert.equal(L.normFixMap('x').length, 9); assert.equal(L.normFixMap([{ id: 'a' }, { id: 'b', on: 'quiz', zh: 'x', recheck: 'next' }]).length, 1);
  assert.equal(L.normFixMap([{ id: 'b', on: 'quiz', zh: 'x', recheck: 'next' }])[0].recheck, 'retake', '不合适的再评方式换成默认的');
  /* 五项 */
  assert.deepEqual(L.normBehav(null), L.DEFAULT_BEHAV);
  assert.equal(L.normBehav({ items: [{ zh: '需求' }] }).items[0].zh, '需求'); assert.equal(L.normBehav({ items: [{ zh: '需求' }] }).items[1].zh, '计划与控制');
  assert.match(two(() => L.cleanBehav({ items: [{ zh: 'a' }] })), /固定 5 项/);
  assert.match(two(() => L.cleanBehav({ items: [{ zh: 'a' }, { zh: 'b' }, { zh: '' }, { zh: 'd' }, { zh: 'e' }] })), /第 3 项要写中文/);
  assert.equal(L.cleanBehav({ items: ['a', 'b', 'c', 'd', 'e'].map((zh) => ({ zh, en: zh.toUpperCase() })) }).items[4].en, 'E');
});

const BEFORE: Record<string, string> = {};
let MATRIX0 = '', OLD_FAILED = 0;
test('准备:职位、带教关系;Alice 在关 3-2、有定稿的计划;Kai 在关 2;升级前就有的没过记录', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'senior'], ['Bea', 'pm'], ['Rex', 'pm'], ['Alice', 'coord'], ['Kai', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const [who, m] of [['Alice', 'JM'], ['Kai', 'JM'], ['Bea', 'Skye']]) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: m })), 200, who);
  for (const who of ['Alice', 'Kai']) {
    assert.equal(status(() => run(PD, { op: 'startNovice', user: who, start: '2026-01-05' })), 200, who);
    savePlacement(d, who, { self: {}, bizs: ['persp', 'anim'], levels: {}, comment: '' }, 'JM', Q1);
    for (const b of ['persp', 'anim']) addTrack(d, who, b, 'JM', 'placement', Q1);
    for (const k of ['s0', 's1']) d.prepare("INSERT INTO tr_passes (user, key, at, via) VALUES (?, ?, ?, 'pass')").run(who, k, Q1);
  }
  assert.equal(status(() => run(PD, { op: 'setLevel', user: 'Alice', biz: 'persp', level: 2, reason: '入职定级:效果图带过' })), 200);
  assert.equal(viewOf(d, 'Alice', Q1).stages.find((s) => s.key === 'persp.s4')?.status, 'open', 'Alice 效果图 关 3-2 正在走');
  assert.equal(viewOf(d, 'Kai', Q1).stages.find((s) => s.key === 'persp.s2')?.status, 'open', 'Kai 效果图 关 2 正在走');
  /* Alice 的个人计划:2026-01-05 开始,12 周,PD 定稿 */
  const plan = (run(PD, { op: 'planCreate', user: 'Alice', start: '2026-01-05', weeks: 12, auto: true }).result as { plan: number }).plan;
  assert.equal(status(() => run(PD, { op: 'planFinal', plan })), 200);
  assert.equal(planOf(PD, 'Alice')?.week, 1);
  /* 效果图小测验:20 题,都选 A 才对 */
  saveQuiz(d, 'persp.s2.quiz', Array.from({ length: 20 }, (_, i) => ({ id: `q${i + 1}`, kind: 'single' as const, q: `题 ${i + 1}`, options: [{ key: 'A', text: '对的' }, { key: 'B', text: '错的' }], answer: ['A'] })), null, 'PD', Q1);
  saveQuiz(d, 'anim.s2.quiz', [{ id: 'q1', kind: 'single' as const, q: '题', options: [{ key: 'A', text: '对' }, { key: 'B', text: '错' }], answer: ['A'] }], null, 'PD', Q1);
  /* 升级前就有的没过记录(直接写库,不走接口):Kai 的一次测验 40 分、Bea 的一次讲解没过 */
  addAssess(d, { user: 'Kai', key: 'anim.s2.quiz', kind: 'quiz', status: 'failed', score: 40, by: 'Kai', at: Q1 - 86400000, doneAt: Q1 - 86400000, doneBy: 'Kai' });
  addAssess(d, { user: 'Bea', key: 'persp.s4.review', kind: 'present', status: 'failed', scores: sc([2, 2, 2, 2]), by: 'Bea', at: Q1 - 86400000, doneAt: Q1 - 86400000, doneBy: 'Skye' });
  OLD_FAILED = (d.prepare("SELECT COUNT(*) n FROM tr_assess WHERE status = 'failed'").get() as { n: number }).n;
  assert.equal(OLD_FAILED, 2);
  for (const who of ['Alice', 'Kai', 'Bea', 'Rex', 'JM']) BEFORE[who] = stagesOf(who);
  MATRIX0 = matrixOf();
});

test('升级后什么都没存:没有设置那一行、三张表是空的;读到的是出厂内容;验收 ⑩ 以前没过的记录没有补加', () => {
  assert.equal(has(S.FIX_CFG_KEY), false);
  for (const t of S.TABLES_095) assert.equal(count(t), 0, t);
  const b = fx(PD);
  assert.equal(b.quarter, '2026-Q1');
  assert.deepEqual(b.map!.map((r) => r.id), ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'G8', 'G9']);
  assert.deepEqual(b.behav.rubric.items.map((x) => x.zh), ['需求管理', '计划与控制', '沟通协调', '问题解决', '交付意识']);
  assert.deepEqual([b.pending.length, Object.keys(b.people).length, b.mine.length, b.notes.length, b.behav.scorers.length], [0, 0, 0, 0, 0]);
  /* 打开页面(读)不写任何东西 */
  for (const me of [PD, FW, JM, SKYE, ALICE, KAI, CANDY]) bundle(me, Q1);
  assert.equal(has(S.FIX_CFG_KEY), false);
  assert.equal(count('tr_fix'), 0, '升级前的 2 条没过记录没有被补加补训');
});

test('验收 ⑥:评分人名单空着只有 PD / BD 能打;JM 加进名单后能给自己带的人打;Skye 接口 403', () => {
  const body = { op: 'behavScore', user: 'Bea', scores: [4, 4, 4, 4, 4], comment: '稳' };
  assert.equal(status(() => run(JM, { ...body, user: 'Alice' })), 403, '名单空着:JM 不能打');
  assert.equal(status(() => run(SKYE, body)), 403, 'Skye 是 Bea 的带教人,但不在名单里');
  for (const me of [ALICE, KAI, CANDY]) assert.equal(status(() => run(me, body)), 403, me.name);
  assert.equal(status(() => run(PD, { ...body, user: 'PD' })), 403, '不能给自己打');
  assert.equal(status(() => run(PD, { ...body, user: 'Candy' })), 400, 'Sales 不在培训名单里');
  assert.equal(status(() => run(PD, { ...body, scores: [4, 4, 4, 4] })), 400); assert.equal(status(() => run(PD, { ...body, scores: [4, 4, 4, 4, 6] })), 400);
  assert.equal(count('tr_behav'), 0);
  /* 评分人名单:只有 PD / BD 能改 */
  for (const me of [JM, SKYE, ALICE, CANDY]) assert.equal(status(() => run(me, { op: 'behavScorers', names: ['JM'] })), 403, me.name);
  assert.equal(status(() => run(PD, { op: 'behavScorers', names: ['Nobody'] })), 400);
  assert.equal(status(() => run(FW, { op: 'behavScorers', names: ['JM'] })), 200);
  assert.deepEqual(fx(PD).behav.scorers, ['JM']); assert.deepEqual(fx(JM).behav.scorers, [], '名单只发给 PD / BD');
  assert.deepEqual(fx(JM).behav.can.sort(), ['Alice', 'Kai'], 'JM 只能给自己带的人打');
  assert.deepEqual(fx(SKYE).behav.can, []); assert.deepEqual(fx(ALICE).behav.can, []);
  assert.equal(status(() => run(JM, body)), 403, 'JM 不能给不是自己带的 Bea 打');
  assert.equal(status(() => run(JM, { ...body, user: 'JM' })), 403);
  assert.equal(status(() => run(SKYE, body)), 403, 'Skye 还是 403');
  assert.equal(count('tr_behav'), 0);
});

test('验收 ⑦:「本季度还没打管理行为分的人」—— 新人到关 3-2 才列;打完后消失;本人看得到分数和评语', () => {
  const due = (me: typeof PD, at = Q1) => fx(me, at).behav.due.map((x) => x.user).sort();
  assert.deepEqual(due(PD), ['Alice', 'Bea', 'JM', 'Rex', 'Skye'], 'Kai 是还在关 2 的新人,不列');
  assert.deepEqual(due(JM), ['Alice']); assert.deepEqual(due(SKYE), []); assert.deepEqual(due(ALICE), []);
  const r = run(PD, { op: 'behavScore', user: 'Bea', scores: [4, 4, 5, 4, 4], comment: '会议纪要都当天发' }).result as { avg: number; passed: boolean; suggest: number[] };
  assert.deepEqual([r.avg, r.passed, r.suggest], [4.2, true, []]);
  assert.deepEqual(due(PD), ['Alice', 'JM', 'Rex', 'Skye'], 'Bea 打完了');
  assert.deepEqual(due(FW), ['Alice', 'JM', 'Rex', 'Skye']);
  /* 本人看得到自己的;带教人(Skye)看得到;不相干的人看不到 */
  const mine = fx(BEA).behav.mine;
  assert.deepEqual([mine.length, mine[0].scores, mine[0].avg, mine[0].passed, mine[0].comment, mine[0].by, mine[0].quarter], [1, [4, 4, 5, 4, 4], 4.2, true, '会议纪要都当天发', 'PD', '2026-Q1']);
  assert.equal(fx(SKYE).behav.people.Bea?.[0].avg, 4.2);
  assert.equal(fx(JM).behav.people.Bea, undefined); assert.equal(fx(ALICE).behav.people.Bea, undefined);
  /* 同一季度再打 = 改那一条;下个季度又该打了 */
  run(FW, { op: 'behavScore', user: 'Bea', scores: [4, 4, 4, 4, 4], comment: '改' }, Q1B);
  assert.equal(count('tr_behav'), 1);
  const one = fx(BEA, Q1B).behav.mine[0];
  assert.deepEqual([one.avg, one.by, one.firstBy, one.at, one.firstAt], [4, 'FW', 'PD', Q1B, Q1]);
  assert.deepEqual(due(PD, Q2), ['Alice', 'Bea', 'JM', 'Rex', 'Skye'], '下个季度:又都该打了');
  assert.equal(count('tr_fix'), 0, '通过的不给补训建议');
});

let F1 = 0;
test('验收 ①(上半):PD 给 Alice 打 5、4、4、2、4 → 平均 3.8 但「问题解决」2 分 → 没过 → 只是一条建议,什么都还没加', () => {
  const on0 = modsOn('Alice');
  assert.ok(on0.includes('M5') && !on0.includes('M6'), `新人期:M5 是出关前提本来就要修,M6 还没开(${on0})`);
  const r = run(PD, { op: 'behavScore', user: 'Alice', scores: [5, 4, 4, 2, 4], comment: '遇到问题先自己扛' }).result as { avg: number; passed: boolean; suggest: number[] };
  assert.deepEqual([r.avg, r.passed, r.suggest.length], [3.8, false, 1]);
  F1 = r.suggest[0];
  const f = fx(PD).people.Alice[0];
  assert.deepEqual([f.id, f.status, f.src, f.idx, f.row, f.zh, f.mods, f.recheck, f.recheckZh, f.week, f.by], [F1, 'suggest', 'behav', 3, 'G8', '用五问补交一份 Decision Paper', ['M5', 'M6'], 'next', '下季度重打', null, 'PD']);
  assert.equal(f.titleZh, '管理行为 · 问题解决：2 分（2026 Q1）'); assert.ok(!CJK.test(f.titleEn), f.titleEn);
  assert.deepEqual(f.can, { confirm: true, sign: false, close: false, place: false });
  /* 等 PD、JM 确认;Skye、学员看不到 */
  assert.deepEqual(fx(PD).pending.map((x) => x.id), [F1]); assert.deepEqual(fx(JM).pending.map((x) => x.id), [F1]); assert.deepEqual(fx(FW).pending.map((x) => x.id), [F1]);
  assert.deepEqual(fx(SKYE).pending, []); assert.equal(fx(SKYE).people.Alice, undefined);
  /* 确认之前:计划里没有、模块没开、没有提醒;本人看不到这条建议(看得到自己的分数) */
  assert.ok(!planOf(PD, 'Alice')!.cells.some((c) => c.kind === 'fix'));
  assert.deepEqual(modsOn('Alice'), on0);
  assert.equal(count('tr_fix_note'), 0);
  const a = fx(ALICE);
  assert.deepEqual([a.mine, a.pending, a.notes, a.people], [[], [], [], {}]);
  assert.deepEqual([a.behav.mine[0].scores, a.behav.mine[0].passed, a.behav.mine[0].comment], [[5, 4, 4, 2, 4], false, '遇到问题先自己扛']);
  assert.deepEqual(S.fixNotes(d, 'Alice'), []); assert.deepEqual(S.fixNotes(d, 'JM'), []);
});

test('验收 ①(下半):PD 确认 → 计划下一周多一条补训、开了 M6(M5 本来就要修)、本人和带教人「我的待办」各一条', () => {
  /* 本人、Skye、Sales 不能确认;不存在的 404 → 400 */
  for (const me of [ALICE, SKYE, KAI, CANDY]) assert.equal(status(() => run(me, { op: 'fixConfirm', id: F1 })), 403, me.name);
  assert.equal(status(() => run(PD, { op: 'fixConfirm', id: 9999 })), 400);
  assert.equal(status(() => run(PD, { op: 'fixConfirm', id: F1, mods: ['M99'] })), 400, '模块库里没有的模块');
  assert.equal(status(() => run(PD, { op: 'fixConfirm', id: F1, zh: '' })), 400);
  assert.equal(rows('id = ?', F1)[0].status, 'suggest');
  const r = run(PD, { op: 'fixConfirm', id: F1 }).result as { opened: string[]; plan: number; week: number };
  assert.deepEqual([r.opened, r.week], [['M6'], 2], '现在第 1 周 → 排进第 2 周;M5 是出关前提本来就要修,只新开了 M6');
  assert.equal(status(() => run(JM, { op: 'fixConfirm', id: F1 })), 409, '已经处理过了');
  const on = modsOn('Alice');
  assert.ok(on.includes('M5') && on.includes('M6'), `M5、M6 都在修了(${on})`);
  /* 计划:第 2 周的「补训」行多一条;「额外内容」行没有 */
  const p = planOf(PD, 'Alice')!;
  const cells = p.cells.filter((c) => c.kind === 'fix');
  assert.deepEqual(cells.map((c) => [c.id, c.week, c.zh, c.done, c.late]), [[L.fixCellId(F1), 2, '用五问补交一份 Decision Paper', false, 0]]);
  assert.ok(!p.cells.some((c) => c.kind === 'extra'));
  assert.match(p.log[0].zh, /^加了补训：用五问补交一份 Decision Paper（第 2 周；管理行为 · 问题解决：2 分（2026 Q1））；开了模块 M6$/); assert.ok(!CJK.test(p.log[0].en), p.log[0].en);
  assert.equal(count('tr_plan_item'), d.prepare('SELECT COUNT(*) n FROM tr_plan_item WHERE plan = ?').pluck().get(p.id) as number, '补训不往计划的项里写(存在补训项自己身上)');
  /* 学员自己的计划里也有;「我的补训」里有 */
  const mine = (bundle(ALICE, Q1) as unknown as { myPlan: { cur: PlanView } }).myPlan.cur;
  assert.equal(mine.cells.filter((c) => c.kind === 'fix').length, 1);
  const a = fx(ALICE);
  assert.deepEqual(a.mine.map((x) => [x.id, x.status, x.week, x.opened, x.confirmedBy]), [[F1, 'open', 2, ['M6'], 'PD']]);
  assert.deepEqual(a.mine[0].can, { confirm: false, sign: false, close: false, place: false });
  /* 提醒:本人、带教人各一条;PD 自己没有;点「知道了」消失(只消自己的) */
  const na = S.fixNotes(d, 'Alice'), nj = S.fixNotes(d, 'JM');
  assert.deepEqual([na.length, nj.length, S.fixNotes(d, 'PD').length, S.fixNotes(d, 'Skye').length], [1, 1, 0, 0]);
  assert.deepEqual([na[0].user, na[0].titleZh, na[0].zh, na[0].mods, na[0].recheckZh, na[0].by, na[0].week], ['Alice', '管理行为 · 问题解决：2 分（2026 Q1）', '用五问补交一份 Decision Paper', ['M5', 'M6'], '下季度重打', 'PD', 2]);
  assert.deepEqual(fx(JM).notes.map((x) => x.id), [F1]);
  assert.equal(status(() => run(ALICE, { op: 'fixAck', id: F1 })), 200);
  assert.deepEqual([S.fixNotes(d, 'Alice').length, S.fixNotes(d, 'JM').length], [0, 1]);
  S.ackFix(d, 'JM', null, Q1);
  assert.equal(S.fixNotes(d, 'JM').length, 0);
  assert.deepEqual(fx(PD).pending, []);
});

test('验收 ②:同一季度再打、「问题解决」还是 2 → 不重复;下个季度打成 3 → 那条补训自动完成', () => {
  const r = run(PD, { op: 'behavScore', user: 'Alice', scores: [5, 4, 4, 2, 5], comment: '还是老样子' }, Q1B).result as { suggest: number[] };
  assert.deepEqual(r.suggest, [], '没有新的建议');
  assert.deepEqual(rows("user = 'Alice'").map((x) => [x.id, x.status]), [[F1, 'open']]);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM tr_behav WHERE user = 'Alice'").pluck().get(), 1, '同一季度只留一条');
  /* 同一季度里把那一项改成 3:不算再评(要等下一次打分),补训还在 */
  run(PD, { op: 'behavScore', user: 'Alice', scores: [5, 4, 4, 3, 5], comment: '' }, Q1B);
  assert.equal(rows('id = ?', F1)[0].status, 'open');
  run(PD, { op: 'behavScore', user: 'Alice', scores: [5, 4, 4, 2, 5], comment: '' }, Q1B);
  /* 计划第 6 周了,补训排在第 2 周还没完成 → 落后 4 周,只是提醒 */
  const late = planOf(PD, 'Alice', Q1B)!.cells.find((c) => c.kind === 'fix')!;
  assert.deepEqual([late.week, late.done, late.late], [2, false, 4]);
  assert.ok((bundle(PD, Q1B) as unknown as { planLate: { kind: string; user: string }[] }).planLate.some((x) => x.kind === 'fix' && x.user === 'Alice'), '「超过建议时间」里有这一条');
  /* 下个季度:「问题解决」3 分 → 自动完成 */
  const r2 = run(PD, { op: 'behavScore', user: 'Alice', scores: [4, 4, 4, 3, 4], comment: '会先来问了' }, Q2).result as { passed: boolean; suggest: number[] };
  assert.deepEqual([r2.passed, r2.suggest], [true, []]);
  const f = fx(PD, Q2).people.Alice.find((x) => x.id === F1)!;
  assert.deepEqual([f.status, f.doneHow, f.doneAt, f.week], ['done', 'auto', Q2, 2]);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM tr_behav WHERE user = 'Alice'").pluck().get(), 2, '跨季度的都留着');
  assert.deepEqual(fx(ALICE, Q2).behav.mine.map((x) => x.quarter), ['2026-Q2', '2026-Q1']);
  assert.equal(fx(ALICE, Q2).mine[0].status, 'done');
});

let F3 = 0;
test('验收 ③⑤:Kai 效果图小测验 60 分 → 建议「重读 B / C / D」;没有计划 → 确认后在「待补训」;建计划后排进某一周;重考 85 分自动完成', () => {
  for (const k of ['B', 'C', 'D']) assert.equal(status(() => run(KAI, { op: 'mark', key: `persp.s2.${k}`, done: true })), 200, k);
  const ans = (right: number) => Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`q${i + 1}`, [i < right ? 'A' : 'B']]));
  const r = run(KAI, { op: 'quiz', key: 'persp.s2.quiz', answers: ans(12) }).result as { score: number; passed: boolean };
  assert.deepEqual([r.score, r.passed], [60, false]);
  const f = fx(JM).people.Kai[0];
  F3 = f.id;
  assert.deepEqual([f.status, f.src, f.step, f.row, f.zh, f.mods, f.recheck, f.recheckZh, f.by], ['suggest', 'quiz', 'persp.s2.quiz', 'G1', '重读该业务 B / C / D，带教人口头抽 3 个错题', [], 'retake', '重考', 'Kai']);
  assert.equal(f.titleZh, '关 2 · 效果图 小测验：60 分（及格 80）');   // 步骤名里已经带业务名,不重复写 assert.ok(!CJK.test(f.titleEn), f.titleEn);
  assert.equal(typeof f.ref, 'number');
  /* 没确认就再考一次还是不及格:不重复给建议 */
  run(KAI, { op: 'quiz', key: 'persp.s2.quiz', answers: ans(10) });
  assert.equal(rows("user = 'Kai'").length, 1);
  /* JM(带教人)确认:Kai 没有计划 → 待补训;JM 自己确认的,不用再提醒 JM */
  const c = run(JM, { op: 'fixConfirm', id: F3 }).result as { opened: string[]; plan: number | null; week: number | null };
  assert.deepEqual(c, { id: F3, opened: [], plan: null, week: null });
  assert.deepEqual([S.fixNotes(d, 'Kai').length, S.fixNotes(d, 'JM').length], [1, 0]);
  assert.equal(S.fixNotes(d, 'Kai')[0].week, null);
  const k = fx(KAI).mine[0];
  assert.deepEqual([k.id, k.status, k.plan, k.week], [F3, 'open', null, null], '在 Kai 的「待补训」里');
  assert.equal(fx(JM).people.Kai[0].can.place, false, '还没有计划,排不了');
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 3 })), 409);
  /* 建计划(草稿就可以排)→ 排进第 3 周 */
  const plan = (run(JM, { op: 'planCreate', user: 'Kai', start: '2026-01-05', weeks: 8 }).result as { plan: number }).plan;
  assert.equal(fx(JM).people.Kai[0].can.place, true);
  for (const me of [KAI, SKYE, ALICE, CANDY]) assert.equal(status(() => run(me, { op: 'fixPlace', id: F3, week: 3 })), 403, me.name);
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 9 })), 400); assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 0 })), 400);
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 3 })), 200);
  const cell = planOf(JM, 'Kai')!.cells.find((x) => x.kind === 'fix')!;
  assert.deepEqual([cell.id, cell.week, cell.zh, cell.done], [L.fixCellId(F3), 3, '重读该业务 B / C / D，带教人口头抽 3 个错题', false]);
  assert.deepEqual([fx(KAI).mine[0].plan, fx(KAI).mine[0].week], [plan, 3]);
  /* 挪到第 5 周、放回待补训、再排回来 */
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 5 })), 200); assert.equal(planOf(JM, 'Kai')!.cells.find((x) => x.kind === 'fix')!.week, 5);
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: null })), 200); assert.ok(!planOf(JM, 'Kai')!.cells.some((x) => x.kind === 'fix')); assert.equal(fx(KAI).mine[0].week, null);
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 5 })), 200);
  /* 学习期改短到 4 周:排在第 5 周的那一条回到「待补训」(不丢) */
  assert.equal(status(() => run(JM, { op: 'planSet', plan, start: '2026-01-05', weeks: 4 })), 200);
  assert.ok(!planOf(JM, 'Kai')!.cells.some((x) => x.kind === 'fix')); assert.equal(fx(KAI).mine[0].week, null);
  assert.equal(status(() => run(JM, { op: 'fixPlace', id: F3, week: 3 })), 200);
  /* 重考 85 分 → 自动完成;关 2 照常过、效果图照常到「了解」 */
  const r2 = run(KAI, { op: 'quiz', key: 'persp.s2.quiz', answers: ans(17) }).result as { score: number; passed: boolean };
  assert.deepEqual([r2.score, r2.passed], [85, true]);
  const done = fx(JM).people.Kai[0];
  assert.deepEqual([done.status, done.doneHow, done.week], ['done', 'auto', 3]);
  assert.equal(planOf(JM, 'Kai')!.cells.find((x) => x.kind === 'fix')!.done, true);
  assert.equal(levelsOf(d, 'Kai').persp, 1); assert.equal(viewOf(d, 'Kai', Q1).stages.find((s) => s.key === 'persp.s2')!.status, 'passed');
  assert.equal(S.fixNotes(d, 'Kai').length, 0, '补训完成了,提醒也不再留着');
});

test('建议还没确认,就已经再评通过了 → 建议作废(不用补了);评估人也可以决定「不加」', () => {
  for (const k of ['B', 'C', 'D']) run(KAI, { op: 'mark', key: `anim.s2.${k}`, done: true });
  run(KAI, { op: 'quiz', key: 'anim.s2.quiz', answers: { q1: ['B'] } });
  const f = rows("user = 'Kai' AND item = 'q:anim.s2.quiz'")[0];
  assert.equal(f.status, 'suggest');
  run(KAI, { op: 'quiz', key: 'anim.s2.quiz', answers: { q1: ['A'] } });
  assert.equal(rows('id = ?', f.id)[0].status, 'void');
  assert.equal(status(() => run(JM, { op: 'fixConfirm', id: f.id })), 409);
  assert.ok(!fx(KAI).mine.some((x) => x.id === f.id), '作废的建议学员看不到');
  /* 不加:Rex 的管理行为「交付意识」2 分,PD 看了决定不加 */
  const s = (run(PD, { op: 'behavScore', user: 'Rex', scores: [4, 4, 4, 4, 2], comment: '' }).result as { suggest: number[] }).suggest[0];
  assert.equal(status(() => run(JM, { op: 'fixSkip', id: s })), 403, 'Rex 不是 JM 带的');
  assert.equal(status(() => run(REX, { op: 'fixSkip', id: s })), 403);
  assert.equal(status(() => run(PD, { op: 'fixSkip', id: s, reason: '这个季度他只带了一个小项目' })), 200);
  assert.deepEqual(rows('id = ?', s).map((x) => [x.status, x.reason]), [['skipped', '这个季度他只带了一个小项目']]);
  assert.equal(status(() => run(PD, { op: 'fixSkip', id: s })), 409);
  assert.deepEqual(fx(REX).mine, []); assert.equal(S.fixNotes(d, 'Rex').length, 0);
  assert.deepEqual(modsOn('Rex'), [], '没加 = 模块也没开');
  /* 同一季度再打还是 2:原来那条已经「不加」了(不算没完成的),会再给一条建议 */
  const again = (run(PD, { op: 'behavScore', user: 'Rex', scores: [4, 4, 4, 4, 2], comment: '' }, Q1B).result as { suggest: number[] }).suggest;
  assert.equal(again.length, 1); assert.notEqual(again[0], s);
  assert.equal(status(() => run(PD, { op: 'fixSkip', id: again[0] }, Q1B)), 200);
});

let F4 = 0, F_SIGN = 0;
test('验收 ④:讲解「应对提问」2 分(对应表里没有)→ 兜底;接 brief「资料问全」→ M1;写邮件「2 小时内」→ 带教人签核;平均不够 → 整张表', () => {
  /* Bea(在职,带教人 Skye)约了三次评估,Skye 打分 */
  const a1 = booked('Bea', 'persp.s4.review', 'present');
  assert.equal(status(() => run(SKYE, { op: 'score', id: a1, scores: sc([4, 4, 2, 4]) })), 200);
  let fs1 = fx(SKYE).people.Bea;
  assert.equal(fs1.length, 1);
  F4 = fs1[0].id;
  assert.deepEqual([fs1[0].status, fs1[0].row, fs1[0].zh, fs1[0].mods, fs1[0].recheck, fs1[0].recheckZh, fs1[0].rubric, fs1[0].idx, fs1[0].ref, fs1[0].by], ['suggest', '', '按带教人的意见重做', [], 'rescore', '重新评这一张表', 'present', 2, a1, 'Skye']);
  assert.match(fs1[0].titleZh, /^关 3-2 · 效果图 · 项目复盘讲解.*：「应对提问」2 分$/); assert.ok(!CJK.test(fs1[0].titleEn), fs1[0].titleEn);
  /* 接 brief:「资料问全」1 分、另一项 2 分 → 两条:一条按对应表(M1),一条兜底 */
  const a2 = booked('Bea', 'persp.s3.brief', 'sim');
  run(SKYE, { op: 'score', id: a2, scores: sc([1, 2, 4, 4]) });
  fs1 = fx(SKYE).people.Bea.filter((x) => x.step === 'persp.s3.brief').sort((x, y) => x.idx - y.idx);
  assert.deepEqual(fs1.map((x) => [x.idx, x.row, x.zh, x.mods, x.recheckZh]), [[0, 'G3', '对照该业务资料清单逐项练一遍', ['M1'], '重演'], [1, '', '按带教人的意见重做', [], '重新评这一张表']]);
  /* 写邮件:「2 小时内转意见」2 分 → 带教人签核 */
  const a3 = booked('Bea', 'persp.s3.email', 'sim');
  run(SKYE, { op: 'score', id: a3, scores: sc([4, 4, 4, 2]) });
  const sg = fx(SKYE).people.Bea.find((x) => x.step === 'persp.s3.email')!;
  F_SIGN = sg.id;
  assert.deepEqual([sg.row, sg.zh, sg.recheck, sg.recheckZh], ['G4', '在真实项目上连续 3 次按时转意见，带教人签核', 'sign', '带教人签核']);
  /* 平均不够、没有哪一项低于 3(3、3、3、4)→ 一条「整张表」的兜底 */
  const a4 = booked('Rex', 'persp.s4.review', 'present');
  run(PD, { op: 'score', id: a4, scores: sc([3, 3, 3, 4]) });
  const whole = fx(PD).people.Rex.find((x) => x.step === 'persp.s4.review')!;
  assert.deepEqual([whole.idx, whole.row, whole.zh, whole.recheckZh], [-1, '', '按带教人的意见重做', '重新评这一张表']);
  assert.match(whole.titleZh, /：平均 3\.25（通过线 3\.5）$/);
  assert.equal(count('tr_fix_note'), 3, '建议不发提醒:还是前面确认过的那 3 条(Alice 的两条、Kai 的一条)');
});

test('确认时可以先改补训动作和模块;已经过关的模块不重复开;重演到线自动完成;「带教人签核」的要签了才完成', () => {
  /* Skye 确认「资料问全」那条:改了字,模块加一个 M2 */
  const g3 = rows("user = 'Bea' AND item = 'r:persp.s3.brief:0'")[0];
  /* M1 先让它过关:Skye 给 Bea 开 M1、过关检查 pass(M1 没有实操任务,检查过了就是过关) */
  assert.equal(status(() => run(SKYE, { op: 'modOpen', user: 'Bea', mod: 'M1' })), 200);
  assert.equal(status(() => run(SKYE, { op: 'modCheck', user: 'Bea', mod: 'M1', result: 'pass', basis: '以前在别的项目上做过 Project Brief' })), 200);
  assert.equal(viewOf(d, 'Bea', Q1).exit?.mods.find((m) => m.id === 'M1')?.state, 'passed');
  const openRows = () => (d.prepare("SELECT mod FROM tr_mod_open WHERE user = 'Bea' ORDER BY mod").all() as { mod: string }[]).map((x) => x.mod);
  const before = openRows();
  const r = run(SKYE, { op: 'fixConfirm', id: g3.id, zh: '对照效果图资料清单逐项练两遍', en: 'Practise twice against the perspectives checklist', mods: ['M1', 'M2'] }).result as { opened: string[] };
  assert.deepEqual(r.opened, ['M2'], 'M1 已经过关,不重复开');
  assert.deepEqual(openRows(), [...before, 'M2'].sort(), '只多了 M2 这一条');
  const f = fx(SKYE).people.Bea.find((x) => x.id === g3.id)!;
  assert.deepEqual([f.status, f.zh, f.en, f.mods, f.confirmedBy, f.week], ['open', '对照效果图资料清单逐项练两遍', 'Practise twice against the perspectives checklist', ['M1', 'M2'], 'Skye', null]);
  assert.equal(S.fixNotes(d, 'Bea').length, 1); assert.equal(S.fixNotes(d, 'Skye').length, 0, 'Skye 自己确认的');
  assert.equal(S.fixNotes(d, 'Bea')[0].zh, '对照效果图资料清单逐项练两遍');
  /* 另一条(第 2 项,兜底)PD 确认 → Bea、Skye 各一条 */
  const fb = rows("user = 'Bea' AND item = 'r:persp.s3.brief:1'")[0];
  run(PD, { op: 'fixConfirm', id: fb.id });
  assert.deepEqual([S.fixNotes(d, 'Bea').length, S.fixNotes(d, 'Skye').length], [2, 1]);
  /* 重演:第 1 项 3 分(到线)、第 2 项还是 2 → 第 1 项那条自动完成,第 2 项那条还在,也不重复加 */
  const a = booked('Bea', 'persp.s3.brief', 'sim', Q1B);
  run(SKYE, { op: 'score', id: a, scores: sc([3, 2, 4, 4]) }, Q1B);
  assert.deepEqual(rows("user = 'Bea' AND step = 'persp.s3.brief'").map((x) => [x.item, x.status, x.done_how]), [['r:persp.s3.brief:0', 'done', 'auto'], ['r:persp.s3.brief:1', 'open', '']]);
  const b = booked('Bea', 'persp.s3.brief', 'sim', Q1B);
  run(SKYE, { op: 'score', id: b, scores: sc([4, 4, 4, 4]) }, Q1B);
  assert.equal(rows("user = 'Bea' AND item = 'r:persp.s3.brief:1'")[0].status, 'done');
  /* 签核:先确认;重演通过了也不自动完成;带教人签核才完成;本人、不相干的人不能签 */
  assert.equal(status(() => run(SKYE, { op: 'fixSign', id: F_SIGN })), 409, '还没确认');
  run(SKYE, { op: 'fixConfirm', id: F_SIGN });
  assert.deepEqual(fx(SKYE).people.Bea.find((x) => x.id === F_SIGN)!.can, { confirm: false, sign: true, close: false, place: false });
  const e = booked('Bea', 'persp.s3.email', 'sim', Q1B);
  run(SKYE, { op: 'score', id: e, scores: sc([4, 4, 4, 4]) }, Q1B);
  assert.equal(rows('id = ?', F_SIGN)[0].status, 'open', '「带教人签核」的不靠重演完成');
  for (const me of [BEA, JM, ALICE, CANDY]) assert.equal(status(() => run(me, { op: 'fixSign', id: F_SIGN })), 403, me.name);
  assert.equal(status(() => run(SKYE, { op: 'fixSign', id: F4 })), 409, '还是建议的不能签');
  assert.equal(status(() => run(SKYE, { op: 'fixSign', id: F_SIGN, comment: '三次都按时' }, Q1B)), 200);
  assert.deepEqual(rows('id = ?', F_SIGN).map((x) => [x.status, x.done_how, x.reason]), [['done', 'sign', '三次都按时']]);
  assert.equal(status(() => run(SKYE, { op: 'fixSign', id: F_SIGN })), 409);
});

test('验收 ⑨:PD 手动关掉一条补训 —— 不写原因不能关;带教人不能关', () => {
  run(SKYE, { op: 'fixConfirm', id: F4 });
  assert.equal(fx(PD).people.Bea.find((x) => x.id === F4)!.can.close, true); assert.equal(fx(SKYE).people.Bea.find((x) => x.id === F4)!.can.close, false);
  for (const me of [SKYE, JM, BEA, CANDY]) assert.equal(status(() => run(me, { op: 'fixClose', id: F4, reason: '不用了' })), 403, me.name);
  assert.equal(status(() => run(PD, { op: 'fixClose', id: F4 })), 400); assert.equal(status(() => run(PD, { op: 'fixClose', id: F4, reason: ' ' })), 400);
  assert.equal(rows('id = ?', F4)[0].status, 'open');
  assert.equal(status(() => run(FW, { op: 'fixClose', id: F4, reason: '转去做 LED 了，这个项目不再跟' })), 200);
  const f = fx(PD).people.Bea.find((x) => x.id === F4)!;
  assert.deepEqual([f.status, f.doneHow, f.doneBy, f.reason], ['closed', 'manual', 'FW', '转去做 LED 了，这个项目不再跟']);
  assert.equal(status(() => run(PD, { op: 'fixClose', id: F4, reason: '再关一次' })), 409);
  assert.equal(fx(BEA).mine.find((x) => x.id === F4)!.status, 'closed', '本人看得到是关掉的,和原因');
});

test('验收 ⑧:「评估与补训」—— 9 行;PD 改一行、停用一行,之后新的没过按改后的来;REQ-101:这一页只有 PD / BD(以前带教人只读),JM、Alice 没有这个页签', () => {
  /* REQ-101 以前:带教人(JM、Skye)有这个页签、只读,对应表也发给他们。现在页签和对应表都只给 PD / BD */
  assert.deepEqual([fx(PD).tab, fx(FW).tab, fx(JM).tab, fx(SKYE).tab, fx(ALICE).tab, fx(REX).tab, fx(CANDY).tab], [true, true, false, false, false, false, false]);
  assert.equal(fx(PD).map!.length, 9); assert.equal(fx(JM).map, null, '带教人拿不到对应表'); assert.equal(fx(SKYE).map, null); assert.equal(fx(ALICE).map, null); assert.equal(fx(REX).map, null);
  const row = { id: 'G8', on: 'rubric', rubric: 'behav', item: 3, zh: '用五问补交两份 Decision Paper', en: 'Hand in two Decision Papers written with the five questions', mods: ['M5'], recheck: 'next' };
  for (const me of [JM, SKYE, ALICE, CANDY]) {
    assert.equal(status(() => run(me, { op: 'fixRowSave', row })), 403, me.name);
    assert.equal(status(() => run(me, { op: 'fixRowOff', id: 'G9' })), 403, me.name);
    assert.equal(status(() => run(me, { op: 'behavSave', value: L.DEFAULT_BEHAV })), 403, me.name);
  }
  assert.equal(d.prepare('SELECT value FROM tr_config WHERE key = ?').pluck().get(S.FIX_CFG_KEY), JSON.stringify({ scorers: ['JM'] }), '到现在只存过评分人名单');
  assert.equal(status(() => run(PD, { op: 'fixRowSave', row: { ...row, mods: ['M77'] } })), 400);
  assert.equal(status(() => run(PD, { op: 'fixRowSave', row })), 200);
  assert.equal(status(() => run(PD, { op: 'fixRowOff', id: 'G9' })), 200);
  assert.equal(status(() => run(PD, { op: 'fixRowOff', id: 'nope' })), 400);
  const m = fx(FW).map!;
  assert.deepEqual([m.length, m.find((r) => r.id === 'G8')!.zh, m.find((r) => r.id === 'G8')!.mods, m.find((r) => r.id === 'G9')!.off], [9, '用五问补交两份 Decision Paper', ['M5'], true]);
  /* 新加一行:讲解「应对提问」(原来是兜底) */
  const id = (run(FW, { op: 'fixRowSave', row: { on: 'rubric', rubric: 'present', item: 2, zh: '找带教人做 3 轮「如果…怎么办」问答', en: 'Do three rounds of “what if…” Q&A with your mentor', mods: [], recheck: 'rescore' } }).result as { id: string }).id;
  assert.equal(id, 'R1'); assert.equal(fx(PD).map!.length, 10);
  /* 之后新的没过按改后的来:JM「问题解决」1 分、「交付意识」2 分(G9 停用了 → 兜底) */
  const sug = (run(PD, { op: 'behavScore', user: 'JM', scores: [4, 4, 4, 1, 2], comment: '' }, Q1B).result as { suggest: number[] }).suggest;
  const got = rows(`id IN (${sug.join(',')})`).map((x) => [x.item, x.row, x.zh, x.mods, x.recheck]);
  assert.deepEqual(got, [['b:3', 'G8', '用五问补交两份 Decision Paper', '["M5"]', 'next'], ['b:4', '', '按带教人的意见重做', '[]', 'next']]);
  const a = booked('Rex', 's1.talk', 'present', Q1B);
  run(PD, { op: 'score', id: a, scores: sc([4, 4, 2, 4]) }, Q1B);
  assert.deepEqual(rows("user = 'Rex' AND item = 'r:s1.talk:2'").map((x) => [x.row, x.zh]), [['R1', '找带教人做 3 轮「如果…怎么办」问答']]);
  /* 已经给出去的建议 / 已经加了的补训不跟着对应表变 */
  assert.equal(rows('id = ?', F1)[0].zh, '用五问补交一份 Decision Paper');
  /* 重新启用;五项的文字:PD 改了,之后打分记下的是新文字,以前的记录还是当时的 */
  assert.equal(status(() => run(PD, { op: 'fixRowOff', id: 'G9', off: false })), 200); assert.equal(fx(PD).map!.find((r) => r.id === 'G9')!.off, false);
  const items = L.DEFAULT_BEHAV.items.map((x, i) => (i === 4 ? { zh: '交付与收尾', en: 'Delivery and close-out' } : x));
  assert.equal(status(() => run(PD, { op: 'behavSave', value: { items: items.slice(0, 4) } })), 400);
  assert.equal(status(() => run(PD, { op: 'behavSave', value: { items } })), 200);
  assert.equal(fx(JM).behav.rubric.items[4].zh, '交付与收尾');
  assert.equal(fx(BEA, Q1B).behav.mine[0].items[4].zh, '交付意识', '以前打的那一条还是当时的文字');
  assert.equal(status(() => run(PD, { op: 'behavSave', value: L.DEFAULT_BEHAV })), 200);
});

test('验收 ⑪:管理行为没过、加了补训的人 —— 关卡状态、级别、能力矩阵、晋级条件都没有变(开模块不卡关)', () => {
  assert.equal(stagesOf('Alice'), BEFORE.Alice); assert.equal(stagesOf('Rex'), BEFORE.Rex); assert.equal(stagesOf('JM'), BEFORE.JM);
  /* Bea:中间走了真的评估(重演通过),关卡状态按原来的规则走;这里只看「管理行为 / 补训」没有碰级别 */
  assert.deepEqual(levelsOf(d, 'Bea'), JSON.parse(BEFORE.Bea).lv);
  /* 能力矩阵:只有 Kai 的效果图因为测验及格到了「了解」(原来的规则),别的一模一样 */
  const strip = (s: string) => JSON.stringify((JSON.parse(s) as unknown[][]).filter((r) => r[0] !== 'Kai'));
  assert.equal(strip(matrixOf()), strip(MATRIX0));
  /* 出关考核的前提没有多出来:Alice 还是只要 M0、M3、M5、M7 */
  const ex = viewOf(d, 'Alice', Q1).exit!;
  assert.deepEqual(ex.mods.filter((m) => m.required).map((m) => m.id), ['M0', 'M3', 'M5', 'M7']);
  assert.equal(count('tr_plan_item'), d.prepare("SELECT COUNT(*) n FROM tr_plan_item WHERE kind != 'fix'").pluck().get() as number, '计划的项里没有补训');
});

test('权限:学员、Sales 调任何一个改东西的接口都是 403;报错都是「中文 / English」', () => {
  const ops: Record<string, unknown>[] = [
    { op: 'behavScore', user: 'Bea', scores: [3, 3, 3, 3, 3] }, { op: 'fixConfirm', id: F1 }, { op: 'fixSkip', id: F1 }, { op: 'fixSign', id: F1 }, { op: 'fixClose', id: F1, reason: 'x y' }, { op: 'fixPlace', id: F1, week: 1 },
    { op: 'fixRowSave', row: {} }, { op: 'fixRowOff', id: 'G1' }, { op: 'behavSave', value: {} }, { op: 'behavScorers', names: [] },
  ];
  for (const me of [KAI, CANDY]) for (const b of ops) assert.equal(status(() => run(me, b)), 403, `${me.name} ${b.op}`);
  /* 本人不能处理自己的补训(哪怕他是 PD / BD 或者带教人) */
  const jm = rows("user = 'JM' AND status = 'suggest'")[0];
  for (const op of ['fixConfirm', 'fixSkip']) assert.equal(status(() => run(JM, { op, id: jm.id })), 403, op);
  assert.equal(status(() => run(PD, { op: 'fixConfirm', id: jm.id }, Q1B)), 200);
  for (const op of ['fixSign', 'fixPlace']) assert.equal(status(() => run(JM, { op, id: jm.id, week: 1 })), 403, op);
  assert.equal(status(() => run(JM, { op: 'fixAck' })), 200, '「知道了」每个人都能点自己的');
  assert.ok(MSGS.length > 60);
  for (const m of MSGS) {
    /* 「中文 / English」:中文里自己也可能有「PD / BD」,所以找第一个「后面全是英文」的分隔处 */
    const parts = m.split(' / ');
    const at = parts.findIndex((_, i) => i > 0 && !CJK.test(parts.slice(i).join(' / ')));
    assert.ok(at > 0, m);
    const en = parts.slice(at).join(' / ');
    assert.ok(CJK.test(parts.slice(0, at).join(' / ')) && en.length > 3, m);
    assert.ok(!/\b(he|she|his|her|him)\b/i.test(en), m);
  }
});

test('账号改名:评分、补训、提醒、评分人名单跟着改', () => {
  const before = [count('tr_behav'), count('tr_fix'), count('tr_fix_note')];
  S.rename095(d, 'JM', 'Jimmy'); S.rename095(d, 'Alice', 'Alicia'); S.rename095(d, 'PD', 'Boss');
  assert.deepEqual([count('tr_behav'), count('tr_fix'), count('tr_fix_note')], before);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM tr_fix WHERE user IN ('JM', 'Alice') OR by = 'PD' OR confirmed_by IN ('PD', 'JM') OR done_by = 'PD'").pluck().get(), 0);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM tr_behav WHERE user IN ('JM', 'Alice') OR by = 'PD' OR first_by = 'PD'").pluck().get(), 0);
  assert.ok((d.prepare("SELECT COUNT(*) n FROM tr_fix WHERE user = 'Alicia' AND confirmed_by = 'Boss'").pluck().get() as number) >= 1);
  assert.deepEqual(S.readCfg095(d).scorers, ['Jimmy']);
  S.rename095(d, 'Jimmy', 'JM'); S.rename095(d, 'Alicia', 'Alice'); S.rename095(d, 'Boss', 'PD');
  assert.deepEqual(S.readCfg095(d).scorers, ['JM']);
});

test('回退:先看(不改)→ 真的回退:三张表和设置那一行没了;评估记录、关卡、级别、计划的项、开过的模块都不动;平台照常', () => {
  const assess = count('tr_assess'), items = count('tr_plan_item'), opens = count('tr_mod_open'), cfgN = count('tr_config'), behav = count('tr_behav'), fixN = count('tr_fix');
  const st = Object.fromEntries(['Alice', 'Kai', 'Bea', 'Rex', 'JM'].map((w) => [w, stagesOf(w)]));
  const mx = matrixOf();
  const dry = S.rollback095(d, false);
  assert.deepEqual([dry.counts.tr_behav, dry.counts.tr_fix, dry.cfgRow], [behav, fixN, true]);
  assert.ok(dry.opened.some((x) => x.user === 'Alice' && x.mods.includes('M6')), '报告里列出确认补训时开过的模块');
  assert.equal(count('tr_fix'), fixN, '只看不改');
  S.rollback095(d, true);
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
  for (const t of S.TABLES_095) assert.ok(!tables.includes(t), t);
  assert.equal(has(S.FIX_CFG_KEY), false);
  assert.deepEqual([count('tr_assess'), count('tr_plan_item'), count('tr_mod_open'), count('tr_config')], [assess, items, opens, cfgN - 1]);
  for (const w of Object.keys(st)) assert.equal(stagesOf(w), st[w], w);
  assert.equal(matrixOf(), mx);
  /* 回退以后(表没了):页面数据照常出,计划里没有补训那几格;再跑一次没有东西可回退 */
  const b = fx(PD);
  assert.deepEqual([b.pending.length, Object.keys(b.people).length, b.map!.length], [0, 0, 9]);
  assert.ok(!planOf(PD, 'Alice')!.cells.some((c) => c.kind === 'fix'));
  assert.deepEqual(S.fixNotes(d, 'Alice'), []);
  const again = S.rollback095(d, true);
  assert.deepEqual([again.counts.tr_fix, again.cfgRow], [-1, false]);
  /* 重新升级(再建表):又是空的、出厂内容 */
  S.ensure095(d);
  assert.equal(count('tr_fix'), 0); assert.equal(fx(PD).map!.length, 9); assert.deepEqual(fx(PD).behav.scorers, []);
});
