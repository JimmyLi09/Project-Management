/* REQ-092 · 个人计划(按周);学习期按人定。
   验收(文档 §3)逐条,加上 JM 12/23 定的「学习期从计划第 1 周的周一算;PD / FW 以后可以重新改开始日期和学习期」:
   ① 带教人建草稿、点「按现在的情况自动排一版」:没学过的业务前几周是关 2,M0 在第 1 周,最后一格出关考核;学习期默认 8 周;
   ② 草稿:本人看得到、写着还没定稿;带教人不能定稿(接口 403);PD 定稿后本人「我的待办」多一条,点「知道了」消失;
   ③ 定稿后「第几周 / 共几周」按计划(8 周);改成 6 周 → 共 6 周,到第 6 周末没出关 PD 收到原来那种提醒;
   ④ 没有计划的新人:仍然 12 周,提醒时间和以前一样;
   ⑤ 第 1 周的 M0 过关检查通过 → 格子自动完成(没有手动勾的接口);
   ⑥ 时间到第 3 周:第 1、2 周没完成的标落后;带教人的「超过建议时间」里有对应的行;关卡和级别没有任何变化;
   ⑦ 排进计划的关:建议完成时间 = 那一周的周末;没排进去的仍按「建议第 N 天」;
   ⑧ 定稿后带教人能挪、不能加减 / 改学习期(403);改动记录里有是谁挪的;
   ⑨ REQ-087 的额外内容(有建议完成日期)落在对应的周;
   ⑩ 出关后计划自动结束进「历史计划」;已转正的人建 4 周的计划、结束、再建;
   ⑪ 别的 PM 看不到、调接口拿不到;
   ⑫ 没有计划时一切和以前一样;⑬ 文案中英两套;回退在测试库跑一遍。
   另外:定稿时顺手开模块 / 进技能模块名单;计划不挡过关;改名跟着改。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-092-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, updateUser, getUserByUsername } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { addTrack, levelsOf, savePlacement, setProbation, viewOf, getConfig } = await import('../../server/trainStore.ts');
const S = await import('../../server/plan092.ts');
const L = await import('../plan092.ts');
const { exitView, EMPTY_EXIT } = await import('../train068.ts');
type PlanView = import('../plan092.ts').PlanView;
type PlanSrc = import('../plan092.ts').PlanSrc;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior,Tess、Alice、Kai、Sky 的带教人
const MIA = U('Mia', 'pm');      // 另一个 Senior(不带这几个人)
const TESS = U('Tess', 'pm');    // 测试新人:给她建计划
const ALICE = U('Alice', 'pm');  // 新人,没有计划(对照)
const KAI = U('Kai', 'pm');      // 新人,草稿建了又放弃
const SKY = U('Sky', 'pm');      // 已转正
const REX = U('Rex', 'pm');      // 老 PM:没有带教人、没走过新人期(不在「在培训里的人」那一排)
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, JM, MIA, TESS, ALICE, KAI, SKY, REX, CANDY]) createUser(`t092_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const DAY = 86400000, WEEK = 7 * DAY;
const MON = new Date(2026, 0, 5).getTime();          // 2026-01-05 周一 0 点:入职那天,也是计划的第 1 周
const NOW = new Date(2026, 0, 7, 10).getTime();      // 周三上午
const wk = (n: number, day = 2) => MON + (n - 1) * WEEK + day * DAY + 10 * 3600_000;   // 第 n 周的周三上午
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) { MSGS.push(e.message); return e.status; } console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const res = <T,>(me: typeof PD, b: Record<string, unknown>, at = NOW) => run(me, b, at).result as T;
const cur = (viewer: typeof PD, who: string, at = NOW): PlanView => bundle(viewer, at).plans[who].cur as PlanView;
const mine = (who: typeof PD, at = NOW) => bundle(who, at).myPlan;
const stagesOf = (who: string, at = NOW) => JSON.stringify({ st: viewOf(d, who, at).stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), lv: levelsOf(d, who) });
const cell = (p: PlanView, kind: string, ref: string) => p.cells.find((c) => c.kind === kind && c.ref === ref)!;

test('纯计算:周一、第几周、学习期范围', () => {
  assert.equal(L.mondayOf(new Date(2026, 0, 5, 0, 0).getTime()), MON, '周一就是它自己');
  assert.equal(L.mondayOf(new Date(2026, 0, 7, 15).getTime()), MON);
  assert.equal(L.mondayOf(new Date(2026, 0, 11, 23, 59).getTime()), MON, '周日算上一个周一那一周');
  assert.equal(L.mondayOf(new Date(2026, 0, 12, 0, 0).getTime()), MON + WEEK);
  assert.equal(L.weekNow(MON, MON - 1), 0, '还没开始');
  assert.equal(L.weekNow(MON, MON), 1); assert.equal(L.weekNow(MON, MON + WEEK - 1), 1); assert.equal(L.weekNow(MON, MON + WEEK), 2);
  assert.equal(L.weekEnd(MON, 3), MON + 3 * WEEK);
  assert.deepEqual([L.PLAN_WEEKS.min, L.PLAN_WEEKS.max, L.PLAN_WEEKS.def], [4, 16, 8]);
  assert.deepEqual([3, 4, 8, '6', 16, 17, 'x', null].map(L.clampWeeks), [null, 4, 8, 6, 16, null, null, null]);
  assert.equal(L.dayMs('2026-01-05'), MON); assert.equal(L.dayMs('2026-02-30'), null); assert.equal(L.dayMs('1/5'), null);
});

const SRC = (): PlanSrc => ({
  novice: true, exitDone: false,
  stages: [
    { key: 's0', track: 'main', sid: 's0', zh: '关 0', en: 'Stage 0', status: 'passed' },
    { key: 's1', track: 'main', sid: 's1', zh: '关 1', en: 'Stage 1', status: 'open' },
    ...['persp', 'anim', 'model', 'digital', 'saleskit', 'led', 'control'].map((b, i) => ({ key: `${b}.s2`, track: b, sid: 's2', zh: `关 2 ${b}`, en: `Stage 2 ${b}`, status: (i === 6 ? 'passed' : 'locked') as 'passed' | 'locked' })),
    ...['persp', 'anim'].flatMap((b) => [{ key: `${b}.s3`, track: b, sid: 's3', zh: `关 3-1 ${b}`, en: `Stage 3-1 ${b}`, status: 'locked' as const }, { key: `${b}.s4`, track: b, sid: 's4', zh: `关 3-2 ${b}`, en: `Stage 3-2 ${b}`, status: 'locked' as const }]),
  ],
  mods: ['M0', 'M1', 'M3', 'M4', 'M5', 'M7'].map((id) => ({ id, zh: id, en: id, on: id !== 'M1' && id !== 'M4', required: id !== 'M1' && id !== 'M4', passed: false, off: id === 'M4' })),
  skills: [{ id: 'C1', code: 'S1', zh: '相机', en: 'Cameras', enrolled: true, done: false }, { id: 'C2', code: 'S2', zh: '彩平', en: 'Plans', enrolled: false, done: false }, { id: 'C3', code: 'S3', zh: 'SU', en: 'SU', enrolled: true, done: true }],
  extras: [{ id: 7, text: '读一遍合同范本', due: '2026-01-14', done: false }, { id: 8, text: '没有日期的', due: '', done: false }, { id: 9, text: '计划之外的', due: '2026-06-01', done: false }],
});

test('纯计算:自动排一版、可以排的、格子和落后、学习期改短', () => {
  const src = SRC();
  const a = L.autoArrange(src, 8);
  const w = (kind: string, ref: string) => a.find((x) => x.kind === kind && x.ref === ref)?.week;
  assert.equal(w('mod', 'M0'), 1, 'M0 在第 1 周');
  assert.equal(w('stage', 's1'), 1, '关 1 在第 1 周'); assert.equal(w('stage', 's0'), undefined, '过了的不排');
  const s2 = a.filter((x) => x.ref.endsWith('.s2')).map((x) => x.week), s3 = a.filter((x) => x.ref.endsWith('.s3')).map((x) => x.week), s4 = a.filter((x) => x.ref.endsWith('.s4')).map((x) => x.week);
  assert.equal(s2.length, 6, '已经过了的 control 不排'); assert.ok(Math.max(...s2) <= 4, `没学过的业务的关 2 在前半段:${s2}`);
  assert.ok(Math.min(...s3) > Math.max(...s2) && Math.min(...s4) >= Math.max(...s3), `主业务关 3-1 / 3-2 在后面:${s3} / ${s4}`);
  assert.deepEqual(a[a.length - 1], { kind: 'exit', ref: '', week: 8 }, '最后一格是出关考核');
  const mods = a.filter((x) => x.kind === 'mod' && x.ref !== 'M0');
  assert.deepEqual(mods.map((x) => x.ref), ['M3', 'M5', 'M7'], '只排他要修的(没开的 M1、停用的 M4 不自动排)');
  assert.equal(new Set(mods.map((x) => x.week)).size, 3, '其余模块平均铺开,不挤在一周');
  assert.deepEqual(a.filter((x) => x.kind === 'skill').map((x) => x.ref), ['C1'], '技能模块:只排已经在名单里、还没修完的');
  assert.ok(a.every((x) => x.week >= 1 && x.week <= 8));
  for (const n of [4, 16]) { const x = L.autoArrange(src, n); assert.ok(x.every((i) => i.week >= 1 && i.week <= n), `${n} 周`); assert.equal(x[x.length - 1].week, n); }
  assert.equal(L.autoArrange({ ...src, novice: false }, 4).some((x) => x.kind === 'exit'), false, '不在新人期的人没有出关考核');

  const items = a.map((x, i) => ({ id: i + 1, ...x }));
  const plan = { id: 1, user: 'T', status: 'active' as const, start: MON, weeks: 8, createdBy: 'JM', createdAt: 1, finalBy: 'PD', finalAt: 2, endedBy: '', endedAt: null, endReason: '', noticeAt: 2, ackAt: null, items };
  const avail = L.planAvail(plan, src);
  assert.deepEqual(avail.map((x) => `${x.kind}:${x.ref}${x.note ? `(${x.note})` : ''}`), ['mod:M1(open)', 'skill:C2(roster)'], '可以排的:还没排的、没过的;停用又没开的 M4 不在;没开的 / 不在名单的有标记');
  let cells = L.planCells(plan, src, wk(3));
  assert.deepEqual(cells.filter((c) => c.kind === 'extra').map((c) => [c.ref, c.week]), [['7', 2]], '额外内容按建议完成日期落在对应的周;没日期的、计划之外的不进');
  assert.equal(cells.find((c) => c.ref === 'M0')!.late, 2, '第 3 周:第 1 周没完成的落后 2 周');
  assert.equal(cells.find((c) => c.ref === '7')!.late, 1);
  assert.ok(cells.filter((c) => c.week >= 3).every((c) => c.late === 0), '这一周和以后的不算落后');
  assert.equal(L.lateRows({ id: 1, user: 'T', cells }).some((r) => r.kind === 'extra'), false, '额外内容的超时已经在 REQ-087 的那几行里,不重复');
  cells = L.planCells({ ...plan, status: 'draft' }, src, wk(3));
  assert.ok(cells.every((c) => c.late === 0), '草稿不算落后');
  const done = { ...src, mods: src.mods.map((m) => (m.id === 'M0' ? { ...m, passed: true } : m)) };
  assert.deepEqual([L.planCells(plan, done, wk(3)).find((c) => c.ref === 'M0')!.done, L.planCells(plan, done, wk(3)).find((c) => c.ref === 'M0')!.late], [true, 0]);
  assert.equal(L.planCells(plan, { ...src, mods: [] }, wk(3)).find((c) => c.ref === 'M0')!.gone, true, '引用的模块被删了:标出来,不算落后');
  assert.deepEqual(L.stageDues(plan)['s1'], { due: MON + WEEK, week: 1 }, '排在第 1 周的关:建议完成时间 = 第 1 周的周末');

  const fit = L.fitWeeks(items, 6);
  assert.ok(fit.length > 0 && fit.every((m) => m.to === 6));
  assert.ok(fit.some((m) => items.find((i) => i.id === m.id)!.kind === 'exit'), '出关考核跟着挪到新的最后一周');
  assert.deepEqual(L.fitWeeks(items, 12).map((m) => items.find((i) => i.id === m.id)!.kind), ['exit'], '改长:只有出关考核挪到最后');
});

test('纯计算:exitView —— 有定稿计划的新人按计划的学习期;没有的照旧;已转正的不看计划', () => {
  const cfg = getConfig(d);
  const v = { user: 'X', stages: [], levels: {}, selected: [], assistCount: 0, independentCount: 0 } as never;
  const data = { noviceStart: MON + 2 * DAY, assess: [] };   // 周三入职
  const old = exitView(cfg, data, v, EMPTY_EXIT, wk(3));
  assert.deepEqual([old.weeks, old.week, old.due, old.byPlan], [12, 3, MON + 2 * DAY + 12 * WEEK, undefined], '没有计划:从入职那天起算');
  assert.deepEqual(exitView(cfg, data, v, { ...EMPTY_EXIT, plan: null }, wk(3)), old, 'plan: null 和以前一模一样');
  const p = exitView(cfg, data, v, { ...EMPTY_EXIT, plan: { start: MON + WEEK, weeks: 6 } }, wk(3));
  assert.deepEqual([p.weeks, p.week, p.due, p.byPlan, p.overdueDays], [6, 2, MON + 7 * WEEK, true, 0], '从计划第 1 周的周一算');
  assert.equal(exitView(cfg, data, v, { ...EMPTY_EXIT, plan: { start: MON + WEEK, weeks: 6 } }, MON + 7 * WEEK + DAY).overdueDays, 2, '到第 6 周末没出关 → 提醒');
  const ext = exitView(cfg, data, v, { ...EMPTY_EXIT, plan: { start: MON + WEEK, weeks: 6 }, probation: { status: 'extended', at: 1, by: 'PD', until: MON + 9 * WEEK, note: '' } }, MON + 8 * WEEK);
  assert.deepEqual([ext.due, ext.overdueDays, ext.weeks], [MON + 9 * WEEK, 0, 6], '延长照旧:延到哪天按哪天');
  const conf = exitView(cfg, data, v, { ...EMPTY_EXIT, plan: { start: MON + WEEK, weeks: 6 }, probation: { status: 'confirmed', at: 1, by: 'x', until: null, note: '' } }, wk(3));
  assert.deepEqual([conf.weeks, conf.byPlan], [12, undefined]);
});

let BEFORE: Record<string, string> = {};
const exitOf = (who: string, at = NOW) => { const x = viewOf(d, who, at).exit!; return JSON.stringify([x.status, x.week, x.weeks, x.due, x.overdueDays, x.extendedTo, x.unlocked]); };
test('准备:带教关系、新人期(1/5 周一入职)、定级;Sky 已转正', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Mia', 'senior']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Tess', 'Alice', 'Kai', 'Sky']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200, who);
  for (const who of ['Tess', 'Alice', 'Kai', 'Sky']) assert.equal(status(() => run(PD, { op: 'startNovice', user: who, start: '2026-01-05' })), 200, who);
  for (const who of ['Tess', 'Alice', 'Sky']) {
    savePlacement(d, who, { self: {}, bizs: ['persp', 'anim'], levels: {}, comment: '' }, 'JM', NOW);
    for (const b of ['persp', 'anim']) addTrack(d, who, b, 'JM', 'placement', NOW);
  }
  setProbation(d, 'Sky', { status: 'confirmed', by: '系统 System', at: NOW, note: '测试:已转正' });
  for (const who of ['Tess', 'Alice', 'Kai', 'Sky']) for (const at of [NOW, wk(3), wk(7), wk(13)]) BEFORE[`${who}@${at}`] = `${stagesOf(who, at)}|${exitOf(who, at)}`;
  assert.deepEqual(JSON.parse(exitOf('Alice')).slice(0, 4), ['novice', 1, 12, MON + 12 * WEEK]);
  const b = bundle(PD, NOW);
  assert.deepEqual(b.plans.Tess, { cur: null, past: [] }); assert.deepEqual(b.planLate, []); assert.equal(b.planNote, null);
  assert.deepEqual(bundle(TESS, NOW).myPlan, { cur: null, past: [] }, '没有计划:「还没有计划」');
});

let PLAN = 0;
test('验收 ①:带教人建草稿 + 自动排一版 —— 默认 8 周、M0 第 1 周、没学过的业务先关 2、最后一格出关考核', () => {
  assert.equal(status(() => run(MIA, { op: 'planCreate', user: 'Tess', auto: true })), 403, '别的 PM 不能建');
  assert.equal(status(() => run(TESS, { op: 'planCreate', user: 'Tess', auto: true })), 403, '本人不能建');
  assert.equal(status(() => run(CANDY, { op: 'planCreate', user: 'Tess' })), 403);
  assert.equal(status(() => run(JM, { op: 'planCreate', user: 'Tess', weeks: 3 })), 400, '学习期 4 – 16');
  assert.equal(status(() => run(JM, { op: 'planCreate', user: 'Tess', weeks: 17 })), 400);
  assert.equal(status(() => run(JM, { op: 'planCreate', user: 'Tess', start: '2026-13-01' })), 400);
  assert.equal(status(() => run(JM, { op: 'planCreate', user: 'Candy' })), 403, '不是自己带的人');
  assert.equal(status(() => run(PD, { op: 'planCreate', user: 'Candy' })), 400, '不在培训名单里');
  PLAN = res<{ plan: number }>(JM, { op: 'planCreate', user: 'Tess', auto: true }).plan;
  assert.equal(status(() => run(PD, { op: 'planCreate', user: 'Tess' })), 409, '一个人只有一份进行中的计划');
  const p = cur(JM, 'Tess');
  assert.deepEqual([p.status, p.weeks, p.start, p.startDay, p.week, p.novice], ['draft', 8, MON, '2026-01-05', 1, true], '默认 8 周,从这一周的周一开始');
  assert.equal(cell(p, 'mod', 'M0').week, 1, 'M0 在第 1 周');
  const s2 = p.cells.filter((c) => c.kind === 'stage' && c.ref.endsWith('.s2'));
  assert.equal(s2.length, 7, '7 个业务都没学过'); assert.ok(s2.every((c) => c.week <= 4), '关 2 在前几周');
  assert.ok(p.cells.filter((c) => c.ref.endsWith('.s3') || c.ref.endsWith('.s4')).every((c) => c.week > 4), '主业务关 3-1 / 3-2 在后面');
  const last = p.cells[p.cells.length - 1];
  assert.deepEqual([last.kind, last.week, last.zh, last.en], ['exit', 8, '出关考核', 'Exit assessment']);
  assert.equal(cell(p, 'stage', 'persp.s2').zh, '关 2 · 效果图'); assert.equal(cell(p, 'stage', 'anim.s3').zh, '关 3-1 · 动画'); assert.equal(cell(p, 'stage', 's1').zh, '关 1 · 基础认知'); assert.doesNotMatch(cell(p, 'stage', 'persp.s2').en, CJK);
  assert.deepEqual(p.can, { edit: true, move: true, final: false, end: true }, '带教人:能改草稿,没有「定稿」');
  assert.deepEqual(cur(PD, 'Tess').can, { edit: true, move: true, final: true, end: true });
  assert.equal(p.log.length, 1); assert.equal(p.log[0].by, 'JM'); assert.match(p.log[0].zh, /自动排了/); assert.doesNotMatch(p.log[0].en, CJK);
});

test('验收 ②:草稿 —— 本人看得到(还没定稿、只读);不影响学习期;带教人定稿 403;PD 定稿 → 本人待办一条,「知道了」消失', () => {
  const my = mine(TESS).cur!;
  assert.equal(my.status, 'draft'); assert.deepEqual(my.can, { edit: false, move: false, final: false, end: false }, '本人只读');
  assert.equal(my.cells.length, cur(JM, 'Tess').cells.length);
  assert.equal(bundle(TESS).planNote, null, '草稿不通知');
  assert.equal(exitOf('Tess'), BEFORE[`Tess@${NOW}`].split('|')[1], '草稿不影响「共几周」和提醒');
  assert.equal(stagesOf('Tess'), BEFORE[`Tess@${NOW}`].split('|')[0]);
  for (const op of ['planAdd', 'planMove', 'planDel', 'planSet', 'planAuto', 'planFinal', 'planEnd']) {
    assert.equal(status(() => run(TESS, { op, plan: PLAN, item: my.cells[0].id, week: 2, weeks: 6, kind: 'mod', ref: 'M1' })), 403, `本人 ${op}`);
    assert.equal(status(() => run(MIA, { op, plan: PLAN, item: my.cells[0].id, week: 2, weeks: 6, kind: 'mod', ref: 'M1' })), 403, `别的 PM ${op}`);
  }
  /* 带教人改草稿:加一个还没开的模块、一门还不在名单里的技能模块、挪、删、改学习期 */
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'mod', ref: 'M6', week: 4 })), 200);
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'mod', ref: 'M6', week: 5 })), 409, '已经在计划里');
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'mod', ref: 'M99', week: 5 })), 400);
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'skill', ref: 'M2', week: 9 })), 400, '周数超出');
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'skill', ref: 'M2', week: 3 })), 200);
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'what', ref: 'x', week: 3 })), 400);
  let p = cur(JM, 'Tess');
  assert.equal(cell(p, 'mod', 'M6').note, 'open', '还没开给她:标出来,定稿时开'); assert.equal(cell(p, 'skill', 'M2').note, 'roster');
  assert.equal(viewOf(d, 'Tess', NOW).exit!.mods.find((m) => m.id === 'M6')!.on, false, '草稿阶段不开模块');
  assert.equal(getConfig(d).courses.find((c) => c.id === 'M2')!.participants.includes('Tess'), false);
  assert.equal(status(() => run(JM, { op: 'planMove', plan: PLAN, item: cell(p, 'exit', '').id, week: 5 })), 400, '出关考核固定在最后一周');
  assert.equal(status(() => run(JM, { op: 'planDel', plan: PLAN, item: cell(p, 'exit', '').id })), 400, '新人的计划最后一格不能去掉');
  assert.equal(status(() => run(JM, { op: 'planMove', plan: PLAN, item: cell(p, 'stage', 'anim.s2').id, week: 3 })), 200);
  assert.equal(status(() => run(JM, { op: 'planDel', plan: PLAN, item: cell(p, 'stage', 'control.s2').id })), 200);
  assert.equal(status(() => run(JM, { op: 'planFinal', plan: PLAN })), 403, '带教人不能定稿');
  assert.match(MSGS[MSGS.length - 1], /只有 PD \/ BD .+ \/ Only PD \/ BD/);
  assert.equal(status(() => run(FW, { op: 'planFinal', plan: PLAN }, NOW + 60_000)), 200, 'FW(BD)可以定稿');
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: PLAN })), 409, '已经定稿');
  p = cur(JM, 'Tess', NOW + 60_000);
  assert.deepEqual([p.status, p.finalBy], ['active', 'FW']);
  assert.deepEqual(p.can, { edit: false, move: true, final: false, end: false }, '定稿后带教人:只能挪(新人定稿的计划决定学习期,结束只有 PD / BD)');
  assert.equal(status(() => run(JM, { op: 'planEnd', plan: PLAN }, NOW + 60_000)), 403, '带教人不能结束新人定稿的计划');
  assert.deepEqual(cur(PD, 'Tess').can, { edit: true, move: true, final: false, end: true });
  /* 定稿时顺手:开 M6、进 S2 的名单(和手动开模块 / 加名单是同一份数据) */
  const m6 = viewOf(d, 'Tess', NOW + 60_000).exit!.mods.find((m) => m.id === 'M6')!;
  assert.deepEqual([m6.on, m6.opened?.by], [true, 'FW']);
  assert.ok(getConfig(d).courses.find((c) => c.id === 'M2')!.participants.includes('Tess'));
  assert.equal(cell(p, 'mod', 'M6').note, undefined);
  assert.match(p.log[0].zh, /定稿（加进 S2 的名单、开了模块 M6）/); assert.doesNotMatch(p.log[0].en, CJK);
  /* 本人的待办 */
  const n = bundle(TESS, NOW + 60_000).planNote!;
  assert.deepEqual([n.kind, n.by, n.changes.length], ['final', 'FW', 0]);
  assert.equal(bundle(JM, NOW + 60_000).planNote, null, '只通知本人');
  assert.equal(status(() => run(TESS, { op: 'planAck' }, NOW + 120_000)), 200);
  assert.equal(bundle(TESS, NOW + 120_000).planNote, null, '点了「知道了」就没有了');
  assert.equal(mine(TESS, NOW + 120_000).cur!.status, 'active');
});

test('验收 ③ ④:定稿后按计划共 8 周;PD 改成 6 周 → 共 6 周、第 6 周末没出关提醒 PD;没有计划的人仍 12 周、提醒时间不变', () => {
  const T = NOW + 200_000;
  let x = viewOf(d, 'Tess', T).exit!;
  assert.deepEqual([x.week, x.weeks, x.due, x.byPlan], [1, 8, MON + 8 * WEEK, true]);
  assert.equal(viewOf(d, 'Tess', wk(3)).exit!.week, 3);
  assert.equal(status(() => run(JM, { op: 'planSet', plan: PLAN, weeks: 6 }, T)), 403, '带教人不能改学习期');
  assert.equal(status(() => run(PD, { op: 'planSet', plan: PLAN, weeks: 3 }, T)), 400);
  assert.equal(status(() => run(PD, { op: 'planSet', plan: PLAN, weeks: 6 }, T)), 200);
  x = viewOf(d, 'Tess', T).exit!;
  assert.deepEqual([x.weeks, x.due], [6, MON + 6 * WEEK], '共 6 周');
  const p = cur(PD, 'Tess', T);
  assert.equal(p.weeks, 6); assert.ok(p.cells.every((c) => c.week <= 6)); assert.equal(cell(p, 'exit', '').week, 6, '出关考核跟到第 6 周');
  assert.match(p.log[0].zh, /学习期 8 周 → 6 周/); assert.equal(p.log[0].by, 'PD');
  const n = bundle(TESS, T).planNote!;
  assert.deepEqual([n.kind, n.by], ['changed', 'PD']); assert.match(n.changes[0].zh, /学习期 8 周 → 6 周/); assert.doesNotMatch(n.changes[0].en, CJK);
  run(TESS, { op: 'planAck' }, T + 1000);
  /* 第 6 周的周五:还没到;第 7 周的周一上午:PD 收到原来那种提醒(Tess 一个;Alice、Kai 还早) */
  assert.deepEqual(bundle(PD, wk(6, 4)).probation.map((a) => a.user), []);
  const al = bundle(PD, wk(7, 0)).probation;
  assert.deepEqual(al.map((a) => [a.user, a.weeks, a.byPlan, a.days]), [['Tess', 6, true, 1]]);
  assert.deepEqual(bundle(JM, wk(7, 0)).probation, [], '带教人照旧拿不到这个提醒');
  /* 没有计划的人:12 周;第 13 周的周一才提醒 —— 和以前完全一样 */
  for (const who of ['Alice', 'Kai', 'Sky']) for (const at of [NOW, wk(3), wk(7), wk(13)]) assert.equal(`${stagesOf(who, at)}|${exitOf(who, at)}`, BEFORE[`${who}@${at}`], `${who} @ ${new Date(at).toISOString()}`);
  assert.deepEqual(bundle(PD, wk(13, 0)).probation.map((a) => [a.user, a.weeks, a.byPlan]).sort(), [['Alice', 12, false], ['Kai', 12, false], ['Tess', 6, true]]);
  /* 「延长」照旧能用:延的是这个人的学习期 */
  assert.equal(status(() => run(PD, { op: 'probExtend', user: 'Tess', until: '2026-03-01', note: '多给两周' }, wk(7, 0))), 200);
  assert.deepEqual(bundle(PD, wk(7, 1)).probation.map((a) => a.user), []);
  assert.equal(viewOf(d, 'Tess', wk(7, 1)).exit!.weeks, 6);
  assert.deepEqual(bundle(PD, new Date(2026, 2, 2, 10).getTime()).probation.filter((a) => a.user === 'Tess').map((a) => !!a.extendedTo), [true]);
  /* JM 12/23:PD / FW 以后可以重新改开始日期(填哪天都落到那一周的周一) */
  assert.equal(status(() => run(JM, { op: 'planSet', plan: PLAN, start: '2026-01-14' }, T + 2000)), 403);
  assert.equal(status(() => run(FW, { op: 'planSet', plan: PLAN, start: '2026-01-14' }, T + 2000)), 200);
  assert.deepEqual([cur(PD, 'Tess', T + 2000).startDay, viewOf(d, 'Tess', wk(3)).exit!.week], ['2026-01-12', 2]);
  assert.equal(status(() => run(FW, { op: 'planSet', plan: PLAN, start: '2026-01-05' }, T + 3000)), 200);
  run(TESS, { op: 'planAck' }, T + 4000);
});

test('验收 ⑤ ⑥ ⑦:M0 过关 → 格子自动完成;到第 3 周 → 第 1、2 周没完成的落后、带教人「超过建议时间」有行、关卡级别不变;排了的关按那一周周末', () => {
  let p = cur(JM, 'Tess', wk(1));
  assert.equal(cell(p, 'mod', 'M0').done, false);
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Tess', mod: 'M0', result: 'pass', basis: '周会上用五问汇报了一次' }, wk(1))), 200);
  p = cur(JM, 'Tess', wk(1));
  assert.equal(cell(p, 'mod', 'M0').done, true, '自动变成已完成');
  assert.ok(p.cells.every((c) => c.late === 0), '第 1 周还没过完,没有落后');
  assert.equal(status(() => run(JM, { op: 'planDone', plan: PLAN, item: cell(p, 'mod', 'M3').id })), 400, '没有手动勾的接口');
  /* 第 3 周 */
  const stBefore = stagesOf('Tess', wk(3));
  p = cur(JM, 'Tess', wk(3));
  assert.equal(p.week, 3);
  const late = p.cells.filter((c) => c.late > 0);
  assert.ok(late.length > 0 && late.every((c) => c.week < 3 && !c.done && c.late === 3 - c.week), JSON.stringify(late.map((c) => [c.ref, c.week, c.late])));
  assert.deepEqual(p.cells.filter((c) => c.week < 3 && !c.done && c.late === 0), [], '第 1、2 周没完成的都标了');
  assert.equal(cell(p, 'mod', 'M0').late, 0, '完成的不算');
  const b = bundle(JM, wk(3));
  assert.deepEqual(b.planLate.map((r) => [r.user, r.item, r.late]).sort(), late.filter((c) => c.kind !== 'extra').map((c) => ['Tess', c.id, c.late]).sort(), '带教人的「超过建议时间」里有对应的行');
  assert.ok(b.planLate.every((r) => r.zh && r.en && !CJK.test(r.en.replace(/效果图|动画|实体模型|数字沙盘|电子楼书|LED|中控/g, ''))));
  assert.equal(b.overdue.some((o) => o.user === 'Tess' && p.cells.some((c) => c.kind === 'stage' && c.ref === o.stage)), false, '排进计划的关不在原来那几行里重复');
  assert.deepEqual(bundle(MIA, wk(3)).planLate, [], '别的 PM 没有');
  assert.equal(stagesOf('Tess', wk(3)), stBefore);
  assert.equal(stBefore, BEFORE[`Tess@${wk(3)}`].split('|')[0], '关卡和级别没有任何变化');
  /* 建议完成时间:排了的关 = 那一周的周末;没排的(control 的关 2 从计划里去掉了)= 原来的「建议第 N 天」 */
  const v = viewOf(d, 'Tess', wk(3));
  const a2 = v.stages.find((s) => s.key === 'anim.s2')!, c2 = v.stages.find((s) => s.key === 'control.s2')!;
  assert.deepEqual([a2.due, a2.planWeek], [MON + 3 * WEEK, 3], '排在第 3 周:建议完成时间 = 第 3 周末'); assert.equal(cell(p, 'stage', 'anim.s2').week, 3);
  assert.ok(c2.def.dueDay > 0);
  assert.deepEqual([c2.due, c2.planWeek], [MON + c2.def.dueDay * DAY, undefined], '没排进计划的关仍是原来的建议天数');
  const s0 = v.stages.find((s) => s.key === 's0')!, s1 = v.stages.find((s) => s.key === 's1')!;
  assert.deepEqual([s0.status, s0.due, s0.overdueDays], ['open', MON + WEEK, Math.floor((wk(3) - (MON + WEEK)) / DAY) + 1], '排在第 1 周、还开着的关:超时按周末算');
  assert.deepEqual([s1.status, s1.due, s1.overdueDays], ['locked', MON + WEEK, 0], '还没解锁的关照旧不算超时(计划里标落后)');
  assert.ok(bundle(TESS, wk(3)).mine!.stages.find((s) => s.key === 's0')!.overdueDays > 0, '本人照旧看到提醒');
});

test('验收 ⑧ ⑨:定稿后带教人能挪不能加减(403)、记录里有是谁挪的;额外内容落在对应的周', () => {
  const T = wk(3) + 1000;
  let p = cur(JM, 'Tess', T);
  const it = cell(p, 'stage', 'model.s2');
  assert.equal(status(() => run(JM, { op: 'planMove', plan: PLAN, item: it.id, week: it.week + 1 }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: PLAN, kind: 'mod', ref: 'M4', week: 4 }, T)), 403, '带教人不能加模块');
  assert.equal(status(() => run(JM, { op: 'planDel', plan: PLAN, item: it.id }, T)), 403);
  assert.equal(status(() => run(JM, { op: 'planSet', plan: PLAN, weeks: 8 }, T)), 403, '带教人不能改学习期');
  assert.equal(status(() => run(JM, { op: 'planAuto', plan: PLAN }, T)), 403);
  assert.equal(status(() => run(PD, { op: 'planAuto', plan: PLAN }, T)), 409, '定稿以后不整份重排');
  p = cur(JM, 'Tess', T);
  assert.equal(cell(p, 'stage', 'model.s2').week, it.week + 1);
  assert.deepEqual([p.log[0].by, p.log[0].at], ['JM', T]); assert.match(p.log[0].zh, new RegExp(`从第 ${it.week} 周挪到第 ${it.week + 1} 周`)); assert.match(p.log[0].en, /Moved .+ from week \d to week \d/);
  const n = bundle(TESS, T).planNote!;
  assert.deepEqual([n.kind, n.by, n.changes.length], ['changed', 'JM', 1]);
  assert.equal(S.canOf({ status: 'active' }, false, true, false).end, true, '不在新人期的人:带教人可以结束');
  assert.equal(S.canOf({ status: 'draft' }, false, true, true).end, true, '草稿:带教人可以放弃');
  /* PD 往定稿的计划里加一个没开的模块 → 当场开 */
  assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLAN, kind: 'mod', ref: 'M4', week: 4 }, T + 1000)), 200);
  assert.deepEqual([viewOf(d, 'Tess', T + 1000).exit!.mods.find((m) => m.id === 'M4')!.on, viewOf(d, 'Tess', T + 1000).exit!.mods.find((m) => m.id === 'M4')!.opened?.by], [true, 'PD']);
  assert.equal(bundle(TESS, T + 1000).planNote!.changes.length, 2);
  assert.equal(status(() => run(PD, { op: 'planDel', plan: PLAN, item: cell(cur(PD, 'Tess', T + 1000), 'mod', 'M4').id }, T + 2000)), 200);
  assert.equal(viewOf(d, 'Tess', T + 2000).exit!.mods.find((m) => m.id === 'M4')!.on, true, '从计划里去掉不会反过来关模块');
  /* 额外内容 */
  const x1 = res<{ id: number }>(JM, { op: 'extraAdd', user: 'Tess', text: '看一遍 LED 报价单模板', kind: 'task', due: '2026-01-29' }, T).id;   // 第 4 周的周四
  run(JM, { op: 'extraAdd', user: 'Tess', text: '没有日期的', kind: 'task', due: '' }, T);
  run(JM, { op: 'extraAdd', user: 'Tess', text: '计划之外', kind: 'task', due: '2026-05-01' }, T);
  p = cur(JM, 'Tess', T + 3000);
  assert.deepEqual(p.cells.filter((c) => c.kind === 'extra').map((c) => [c.ref, c.week, c.zh, c.done]), [[String(x1), 4, '看一遍 LED 报价单模板', false]]);
  assert.equal(mine(TESS, T + 3000).cur!.cells.filter((c) => c.kind === 'extra').length, 1, '本人也看得到');
});

test('验收 ⑪:谁看得到 —— 本人只看自己的;别的 PM、Sales 拿不到;带教人只拿自己带的人的', () => {
  const T = wk(3) + 10_000;
  const mia = bundle(MIA, T), al = bundle(ALICE, T), ca = bundle(CANDY, T), sky = bundle(SKY, T);
  for (const [n, b] of [['Mia', mia], ['Alice', al], ['Candy', ca], ['Sky', sky]] as const) {
    assert.deepEqual(b.plans, {}, n); assert.deepEqual(b.planLate, [], n); assert.deepEqual(b.myPlan, { cur: null, past: [] }, n); assert.equal(b.planNote, null, n);
    assert.equal(JSON.stringify(b).includes('看一遍 LED 报价单模板'), false, n);
    assert.equal(b.people.some((v) => v.user === 'Tess'), false, n);
  }
  assert.deepEqual(Object.keys(bundle(JM, T).plans).sort(), ['Alice', 'Kai', 'Sky', 'Tess']);
  assert.equal(bundle(TESS, T).plans.Tess, undefined, '本人的在 myPlan 里');
  assert.equal(S.planNote(d, 'Alice'), null);
});

test('草稿可以放弃(不进历史);计划不挡过关', () => {
  const T = wk(3) + 20_000;
  const id = res<{ plan: number }>(JM, { op: 'planCreate', user: 'Kai', weeks: 10, start: '2026-01-21' }, T).plan;
  let p = cur(JM, 'Kai', T);
  assert.deepEqual([p.weeks, p.startDay, p.week, p.cells.map((c) => c.kind)], [10, '2026-01-19', 1, ['exit']], '不自动排:只有最后一格出关考核;开始日期落到那一周的周一');
  assert.equal(status(() => run(JM, { op: 'planAuto', plan: id }, T)), 200);
  assert.ok(cur(JM, 'Kai', T).cells.length > 3);
  assert.equal(`${stagesOf('Kai', wk(7))}|${exitOf('Kai', wk(7))}`, BEFORE[`Kai@${wk(7)}`], '草稿不影响任何东西');
  assert.equal(status(() => run(JM, { op: 'planEnd', plan: id, note: '先不排' }, T)), 200);
  assert.deepEqual(bundle(JM, T).plans.Kai, { cur: null, past: [] }, '放弃的草稿不进历史');
  assert.equal(S.getPlan(d, id)!.status, 'dropped');
  assert.equal(status(() => run(JM, { op: 'planMove', plan: id, item: 1, week: 2 }, T)), 400);
  /* 没排进计划的关照样可以做:Tess 的 control 关 2 不在计划里,状态和没有计划时一样 */
  p = cur(JM, 'Tess', T);
  assert.equal(p.cells.some((c) => c.ref === 'control.s2'), false);
  assert.ok(p.avail.some((a) => a.kind === 'stage' && a.ref === 'control.s2'), '还在「可以排的」里');
  assert.equal(stagesOf('Tess', T), BEFORE[`Tess@${wk(3)}`].split('|')[0], '有没有计划,关卡状态都一样');
});

test('验收 ⑩:出关(转正)→ 计划自动结束进「历史计划」;已转正的人建 4 周的计划、结束、再建', () => {
  const T = wk(5);
  setProbation(d, 'Tess', { status: 'confirmed', by: '系统 System', at: T, note: '出关考核三项通过' });
  let t = bundle(JM, T + 1000).plans.Tess;
  assert.equal(t.cur, null);
  assert.equal(t.past.length, 1);
  const h = t.past[0];
  assert.deepEqual([h.id, h.status, h.endReason, h.endedAt, h.endedBy], [PLAN, 'ended', 'exit', T, '系统 System']);
  assert.deepEqual(h.can, { edit: false, move: false, final: false, end: false }, '历史计划只读');
  assert.deepEqual([cell(h, 'mod', 'M0').done, cell(h, 'exit', '').done, cell(h, 'stage', 's1').done], [true, true, false], '结束那一刻每一项完成了没有,存下来');
  assert.ok(h.cells.every((c) => c.late === 0)); assert.deepEqual(h.avail, []);
  assert.match(h.log[0].zh, /出关（转正），计划自动结束/); assert.doesNotMatch(h.log[0].en, CJK);
  assert.equal(mine(TESS, T + 1000).past.length, 1, '本人也看得到历史计划');
  assert.equal(bundle(TESS, T + 1000).planNote, null);
  for (const op of ['planMove', 'planAdd', 'planSet', 'planEnd', 'planFinal']) assert.equal(status(() => run(PD, { op, plan: PLAN, item: h.cells[0].id, week: 2, weeks: 8, kind: 'mod', ref: 'M1' }, T + 1000)), 409, `结束的计划不能再改:${op}`);
  assert.equal(viewOf(d, 'Tess', T + 1000).exit!.status, 'confirmed');
  /* Sky(已转正):4 周的计划 → 定稿 → 结束 → 再建 */
  const a = res<{ plan: number }>(JM, { op: 'planCreate', user: 'Sky', weeks: 4 }, T).plan;
  let p = cur(PD, 'Sky', T);
  assert.deepEqual([p.weeks, p.novice, p.cells.length], [4, false, 0], '已转正:没有出关考核那一格');
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: a, kind: 'mod', ref: 'M8', week: 2 }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: a, kind: 'skill', ref: 'M5', week: 3 }, T)), 200);
  assert.equal(status(() => run(JM, { op: 'planAdd', plan: a, kind: 'exit', ref: '', week: 4 }, T)), 400, '已转正的人不能排出关考核');
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: a }, T)), 200);
  assert.equal(viewOf(d, 'Sky', T).exit!.mods.find((m) => m.id === 'M8')!.on, true);
  assert.equal(viewOf(d, 'Sky', T).exit!.status, 'confirmed', '已转正的人有计划也不回到新人期');
  assert.equal(S.getPlan(d, a)!.status, 'active', '转正以后建的计划不会被自动结束');
  assert.equal(mine(SKY, T).cur!.id, a);
  assert.equal(status(() => run(MIA, { op: 'planEnd', plan: a }, T + 2000)), 403);
  assert.equal(status(() => run(JM, { op: 'planEnd', plan: a, note: '这一轮结束' }, T + 2000)), 200, '带教人可以结束');
  const b = res<{ plan: number }>(PD, { op: 'planCreate', user: 'Sky', weeks: 4, auto: true }, T + 3000).plan;
  assert.notEqual(a, b);
  t = bundle(PD, T + 3000).plans.Sky;
  assert.deepEqual([t.cur!.id, t.cur!.status, t.past.map((x) => [x.id, x.endReason, x.endedBy])], [b, 'draft', [[a, 'manual', 'JM']]]);
  /* 不在「在培训里的人」那一排的 PM(没有带教人、没走过新人期):PD / BD 可以直接给他建;建了以后他就在那一排里 */
  let pd = bundle(PD, T);
  assert.ok(pd.planable.includes('Rex') && pd.planable.includes('Mia') && !pd.planable.includes('Tess') && !pd.planable.includes('Candy'), JSON.stringify(pd.planable));
  assert.equal(pd.people.some((v) => v.user === 'Rex'), false);
  assert.deepEqual(bundle(JM, T).planable, [], '只给 PD / BD');
  assert.equal(status(() => run(JM, { op: 'planCreate', user: 'Rex', weeks: 4 }, T)), 403, '不是他带的人');
  const rx = res<{ plan: number }>(FW, { op: 'planCreate', user: 'Rex', weeks: 4 }, T).plan;
  pd = bundle(PD, T);
  assert.ok(pd.people.some((v) => v.user === 'Rex') && !pd.planable.includes('Rex'));
  assert.deepEqual([pd.plans.Rex.cur!.id, pd.plans.Rex.cur!.novice, pd.plans.Rex.cur!.can.final], [rx, false, true]);
  assert.ok(pd.plans.Rex.cur!.avail.some((a) => a.kind === 'mod' && a.ref === 'M1' && a.note === 'open') && pd.plans.Rex.cur!.avail.some((a) => a.kind === 'skill'), '可以排模块和技能模块');
  assert.equal(mine(REX, T).cur!.id, rx);
  assert.equal(bundle(JM, T).plans.Rex, undefined);
  assert.equal(status(() => run(PD, { op: 'planEnd', plan: rx }, T)), 200);
  assert.equal(bundle(PD, T).people.some((v) => v.user === 'Rex'), false, '草稿放弃了:不再占那一排');
  /* 试用结束的人:计划也自动结束 */
  const k = res<{ plan: number }>(JM, { op: 'planCreate', user: 'Kai', auto: true }, T).plan;
  run(PD, { op: 'planFinal', plan: k }, T);
  assert.equal(status(() => run(PD, { op: 'probEnd', user: 'Kai', note: '不合适' }, T + 5000)), 200);
  assert.deepEqual(bundle(PD, T + 6000).plans.Kai.past.map((x) => [x.id, x.endReason, x.endedBy]), [[k, 'prob', 'PD']]);
});

test('验收 ⑬:新文案中英两套;改名跟着改;回退在测试库跑一遍', () => {
  assert.ok(MSGS.length > 30);
  for (const m of MSGS) { const [zh, en] = m.split(' / ').length === 2 ? m.split(' / ') : [m.slice(0, m.lastIndexOf(' / ')), m.slice(m.lastIndexOf(' / ') + 3)]; assert.match(zh, CJK, m); assert.ok(en && !CJK.test(en), m); }
  const logs = d.prepare('SELECT zh, en FROM tr_plan_log').all() as { zh: string; en: string }[];
  assert.ok(logs.length > 15);
  for (const l of logs) { assert.match(l.zh, CJK); assert.ok(l.en && !CJK.test(l.en.replace(/“[^”]*”/g, '').replace(/: .*$/, '')), l.en); }
  for (const r of L.KIND_ROWS) assert.ok(r.zh && r.en && !CJK.test(r.en));
  /* 改名 */
  const u = getUserByUsername('t092_tess')!, j = getUserByUsername('t092_jm')!;
  updateUser(u.id, { name: 'Tess Tan' }); updateUser(j.id, { name: 'JM Lee' });
  const T = wk(5) + 100_000;
  const h = bundle({ name: 'JM Lee', role: 'pm' }, T).plans['Tess Tan'].past[0];
  assert.equal(h.id, PLAN); assert.equal(h.createdBy, 'JM Lee'); assert.ok(h.log.some((l) => l.by === 'JM Lee')); assert.equal(h.log.some((l) => l.by === 'JM'), false);
  assert.equal(mine({ name: 'Tess Tan', role: 'pm' }, T).past.length, 1);
  updateUser(u.id, { name: 'Tess' }); updateUser(j.id, { name: 'JM' });
  /* 回退:先看要动什么,再真的删 3 张表;别的表一行不动,学习期回到统一的 12 周 */
  const tables = () => (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  const others = () => JSON.stringify(tables().filter((n) => !S.TABLES_092.includes(n) && n !== 'sqlite_sequence').map((n) => [n, (d.prepare(`SELECT COUNT(*) n FROM "${n}"`).get() as { n: number }).n]));
  const keep = others();
  const dry = S.rollback092(d, false);
  assert.ok(dry.counts.tr_plan >= 4 && dry.counts.tr_plan_item > 10 && dry.counts.tr_plan_log > 15); assert.ok(dry.byStatus.ended >= 3);
  assert.ok(S.TABLES_092.every((n) => tables().includes(n)), '只看不动');
  S.rollback092(d, true);
  assert.ok(S.TABLES_092.every((n) => !tables().includes(n)));
  assert.equal(others(), keep, '别的表一行不动');
  assert.deepEqual(S.rollback092(d, true).counts, { tr_plan: -1, tr_plan_item: -1, tr_plan_log: -1 }, '再跑一次:没有要回退的');
  assert.equal(`${stagesOf('Alice', wk(7))}|${exitOf('Alice', wk(7))}`, BEFORE[`Alice@${wk(7)}`]);
  const b = bundle(PD, wk(7));
  assert.deepEqual(b.plans.Alice, { cur: null, past: [] }); assert.deepEqual(b.planLate, []);
  assert.equal(viewOf(d, 'Alice', wk(7)).exit!.weeks, 12);
});
