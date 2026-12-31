/* REQ-069 · 团队培训规划(深圳 / 新加坡):要求 → 回复并排进计划 → 标已完成 → 进展 → 每月反馈;负责人权限(接口 403);
   回复 5 个工作日、反馈 5 号的期限和提醒(REQ-071);季度待办;顶部的数;规则可改;只加表;用户改名 */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import {
  ALL, DEFAULT_TP_RULES, METRICS, audienceText, feedbackDueDay, feedbackMonths, metricMet, monthLabel, monthsOfQuarter, planWhen, progressOf, quarterLabel, quarterMetrics,
  quarterOfMonth, replyDueDay, replyOver, shiftMonth, shiftQuarter, sortPlans, validateTpRules, workdaysSince, type TpPlan,
} from '../teamTrain.ts';
import { TpError, actTp, alertsTp, bundleTp, ensure069, getTpRules, loadTp, markSince069, rename069, saveTpRules, sinceMonth069 } from '../../server/teamTrain.ts';
import type { Project } from '../types.ts';

const at = (y: number, m: number, d: number, h = 10) => new Date(y, m - 1, d, h).getTime();
const T0 = at(2026, 12, 1);   // 周二,上线那天
function newDb(since = T0) {
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0);`);
  const u = d.prepare('INSERT INTO users (name, role) VALUES (?, ?)');
  u.run('JM', 'director'); u.run('FW', 'bd'); u.run('Ken', 'pm'); u.run('Alice', 'pm'); u.run('Candy', 'sales'); u.run('WB', 'viewer'); u.run('Kevin', 'member');
  d.prepare("INSERT INTO users (name, role, disabled) VALUES ('Old PM', 'pm', 1)").run();
  ensure069(d);
  markSince069(d, since);
  saveTpRules(d, { ...DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'JM' } });
  return d;
}
const JM = { name: 'JM', role: 'director' }, FW = { name: 'FW', role: 'bd' }, KEN = { name: 'Ken', role: 'pm' }, ALICE = { name: 'Alice', role: 'pm' };
const CANDY = { name: 'Candy', role: 'sales' }, WB = { name: 'WB', role: 'viewer' }, KEVIN = { name: 'Kevin', role: 'member' };
const run = (d: Database.Database, me: typeof JM, b: Record<string, unknown>, now = T0) => actTp(d, me, b, now) as Record<string, number>;
/* REQ-101:团队培训规划的页面和接口只给 PD / BD(含 FW)—— PM、Sales 这些账号调接口是 403(req101.test.ts 里逐个测)。
   下面「PM 提的要求」= REQ-101 以前留下的旧数据,直接写进表里:它们照常显示提的人、照常被回复和排进计划。 */
const oldReq = (d: Database.Database, by: string, block: string, content: string, now = T0) => ({ id: Number(d.prepare('INSERT INTO tp_requests (block, by, content, at) VALUES (?, ?, ?, ?)').run(block, by, content, now).lastInsertRowid) });
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof TpError ? e.status : 500; } };
const view = (d: Database.Database, me: typeof JM, now = T0, quarter?: string) => bundleTp(d, me, { now, quarter, projects: [] }) as unknown as {
  me: { owns: string[]; admin: boolean }; quarter: string; curQuarter: string; since: string; people: string[]; alerts: { type: string; block: string; n: number; over?: number; months?: string[] }[];
  todos: { type: string; block: string; n?: number; months?: string[]; late?: boolean; quarter?: string }[];
  blocks: Record<'sz' | 'sg', { owner: string; requests: { id: number; by: string; status: string; reply: string; over: number; due: string; planId: number | null }[]; plans: TpPlan[];
    progress: { id: string; expected: number; attended: number }[]; planDone: number; planTotal: number;
    feedback: { month: string; due: string; state: string; fb: { did: string } | null }[]; metrics: { key: string; value: number | null; target: number | null; met: boolean | null }[];
    brief: { due: boolean; done: unknown } }>;
};

test('只加表:4 张新表,别的表不动;重复执行不出错;上线时间只记一次', () => {
  const d = new Database(':memory:');
  d.exec("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT ''); CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, disabled INTEGER DEFAULT 0, deleted_at INTEGER DEFAULT 0);");
  d.prepare("INSERT INTO app_settings VALUES ('x', '1')").run();
  ensure069(d); ensure069(d);
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  assert.deepEqual(tables, ['app_settings', 'tp_briefings', 'tp_feedback', 'tp_plans', 'tp_requests', 'users']);
  assert.deepEqual(d.prepare('SELECT * FROM app_settings').all(), [{ key: 'x', value: '1' }], '建表不写设置');
  markSince069(d, T0); markSince069(d, at(2027, 3, 1));
  assert.equal(sinceMonth069(d, at(2027, 5, 1)), '2026-12', '只记第一次');
  assert.deepEqual(getTpRules(d), DEFAULT_TP_RULES, '没存过 = 出厂值:负责人空、5 个组、5 个工作日、5 号、目标空');
  assert.deepEqual(DEFAULT_TP_RULES.groups.map((g) => g.zh), ['模型组', '渲染 / 后期组', '动画组', '室内组', '中控 / 硬件组']);
});

test('验收:PM 以前提的要求出现在列表,状态「待回复」;REQ-101:只有 PD / BD 能提、能看两块,别人读和提都是 403', () => {
  const d = newDb();
  const r = oldReq(d, 'Ken', 'sz', '收到意见清单后先复述理解,再开始改');
  assert.ok(r.id > 0);
  for (const me of [CANDY, WB, KEVIN, ALICE, KEN]) {
    assert.equal(status(() => run(d, me, { op: 'request', block: 'sz', content: `${me.name} 的要求` })), 403, me.name);
    assert.equal(status(() => view(d, me)), 403, `${me.name} 打不开`);
  }
  for (const who of ['Candy', 'WB', 'Kevin', 'Alice']) oldReq(d, who, 'sz', `${who} 的要求`);
  assert.equal(status(() => run(d, JM, { op: 'request', block: 'sz', content: 'JM 的要求' })), 200, 'PD 给深圳提');
  assert.equal(status(() => run(d, FW, { op: 'request', block: 'sg', content: 'PM 交代时把角度编号写清楚' })), 200, 'FW 给新加坡提');
  assert.equal(status(() => run(d, JM, { op: 'request', block: 'sz', content: '  ' })), 400);
  assert.equal(status(() => run(d, JM, { op: 'request', block: 'hk', content: 'x' })), 400);
  for (const me of [JM, FW]) {
    const v = view(d, me);
    assert.equal(v.blocks.sz.requests.length, 6, `${me.name} 看得到深圳的 6 条(以前别人提的都在)`);
    assert.equal(v.blocks.sg.requests.length, 1);
    assert.equal(v.blocks.sz.requests.find((x) => x.by === 'Ken')!.status, 'open');
  }
  assert.deepEqual(view(d, FW).me.owns, ['sz']); assert.deepEqual(view(d, JM).me.owns, ['sg']);
});

test('验收:FW 能回复深圳的要求、排计划、交反馈;在新加坡那一块只能提要求(JM 反过来;PM 两边都不行)', () => {
  const d = newDb();
  const sz = oldReq(d, 'Ken', 'sz', '出图前自查').id, sg = run(d, FW, { op: 'request', block: 'sg', content: '交代写清楚' }).id;
  const plan = { month: '2026-12', week: 1, content: '一场', audience: [ALL] };
  const jan = at(2027, 1, 3);
  const ops = (me: typeof JM, block: 'sz' | 'sg', req: number) => [
    status(() => run(d, me, { op: 'reply', id: req, reply: '好' })),
    status(() => run(d, me, { op: 'planAdd', block, ...plan })),
    status(() => run(d, me, { op: 'feedback', block, month: '2026-12', did: 'a', effect: 'b', issues: 'c', next: 'd' }, jan)),
    status(() => run(d, me, { op: 'briefed', block }, jan)),
  ];
  assert.deepEqual(ops(KEN, 'sz', sz), [403, 403, 403, 403], 'PM');
  assert.deepEqual(ops(JM, 'sz', sz), [403, 403, 403, 403], 'JM(PD)不是深圳的负责人');
  assert.deepEqual(ops(FW, 'sg', sg), [403, 403, 403, 403], 'FW 在新加坡那一块只能提要求');
  assert.deepEqual(ops(FW, 'sz', sz), [200, 200, 200, 200], 'FW 管深圳');
  assert.deepEqual(ops(JM, 'sg', sg), [200, 200, 200, 200], 'JM 管新加坡');
  /* 计划的改 / 删 / 标已完成也一样 */
  const id = view(d, FW).blocks.sz.plans[0].id;
  assert.deepEqual([status(() => run(d, JM, { op: 'planEdit', id, ...plan })), status(() => run(d, KEN, { op: 'planDone', id, attended: ['model'] })), status(() => run(d, JM, { op: 'planDelete', id }))], [403, 403, 403]);
  assert.equal(status(() => run(d, FW, { op: 'planDone', id, attended: ['model'] })), 200);
  /* 还没指定负责人:谁都不能回复(PD / BD 先去指定) */
  saveTpRules(d, DEFAULT_TP_RULES);
  const x = oldReq(d, 'Ken', 'sz', 'y').id;
  assert.equal(status(() => run(d, FW, { op: 'reply', id: x, reply: '好' })), 403);
});

test('验收:回复并排进计划 → ② 多一行,要求变「已排进计划」;那一场标已完成 → 要求「已完成」;只回复不排 →「已完成」', () => {
  const d = newDb();
  const a = oldReq(d, 'Ken', 'sz', '收到意见清单后先复述理解,再开始改').id, b = run(d, JM, { op: 'request', block: 'sz', content: '出图前自查' }).id;
  assert.equal(view(d, FW).blocks.sz.plans.length, 0);
  assert.equal(status(() => run(d, FW, { op: 'reply', id: a, reply: '' })), 400, '要写回复');
  assert.equal(status(() => run(d, FW, { op: 'reply', id: a, reply: '排进 12 月第 2 周', plan: { month: '2026-12', week: 2, audience: [] } })), 400, '要选对象');
  const r = run(d, FW, { op: 'reply', id: a, reply: '排进 12 月第 2 周', plan: { month: '2026-12', week: 2, audience: ['model', 'render'], note: '各组长 + 骨干' } });
  let v = view(d, FW);
  assert.equal(v.blocks.sz.plans.length, 1);
  const p = v.blocks.sz.plans[0];
  assert.equal(p.id, r.planId); assert.equal(p.requestId, a); assert.equal(p.content, '收到意见清单后先复述理解,再开始改', '内容默认带要求的原话');
  assert.deepEqual([p.month, p.week, p.audience, p.note, p.status], ['2026-12', 2, ['model', 'render'], '各组长 + 骨干', 'todo']);
  let req = v.blocks.sz.requests.find((x) => x.id === a)!;
  assert.deepEqual([req.status, req.reply, req.planId], ['planned', '排进 12 月第 2 周', p.id]);
  assert.equal(status(() => run(d, FW, { op: 'reply', id: a, reply: '再回一次' })), 400, '已经回复过');
  assert.equal(status(() => run(d, FW, { op: 'planDelete', id: p.id })), 400, '从要求排进来的不能删');
  /* 只回复不排计划 */
  run(d, FW, { op: 'reply', id: b, reply: '已经在用自查表了' });
  assert.equal(view(d, FW).blocks.sz.requests.find((x) => x.id === b)!.status, 'done');
  assert.equal(view(d, FW).blocks.sz.plans.length, 1);
  /* 做完那一场 */
  assert.equal(status(() => run(d, FW, { op: 'planDone', id: p.id, attended: [] })), 400, '要选谁参加了');
  assert.equal(status(() => run(d, FW, { op: 'planDone', id: p.id, attended: ['anim'] })), 400, '动画组不在对象里');
  run(d, FW, { op: 'planDone', id: p.id, attended: ['render', 'anim'] }, at(2026, 12, 9));
  v = view(d, FW);
  assert.deepEqual([v.blocks.sz.plans[0].status, v.blocks.sz.plans[0].attended, v.blocks.sz.planDone, v.blocks.sz.planTotal], ['done', ['render'], 1, 1]);
  req = v.blocks.sz.requests.find((x) => x.id === a)!;
  assert.equal(req.status, 'done');
  run(d, FW, { op: 'planReopen', id: p.id });
  v = view(d, FW);
  assert.deepEqual([v.blocks.sz.plans[0].status, v.blocks.sz.plans[0].attended, v.blocks.sz.requests.find((x) => x.id === a)!.status], ['todo', [], 'planned']);
});

test('撤回:只有提的人自己、还没回复时(REQ-101:提的人只能是 PD / BD;PM 以前提的,PM 自己现在调接口是 403)', () => {
  const d = newDb();
  const a = run(d, JM, { op: 'request', block: 'sz', content: '打错了' }).id, b = run(d, JM, { op: 'request', block: 'sz', content: '另一条' }).id;
  const old = oldReq(d, 'Ken', 'sz', 'Ken 以前提的').id;
  assert.equal(status(() => run(d, ALICE, { op: 'withdraw', id: a })), 403);
  assert.equal(status(() => run(d, FW, { op: 'withdraw', id: a })), 403, '负责人也不能替人撤');
  assert.equal(status(() => run(d, KEN, { op: 'withdraw', id: old })), 403, 'PM 不能再调这个接口');
  assert.equal(status(() => run(d, JM, { op: 'withdraw', id: a })), 200);
  assert.deepEqual(view(d, FW).blocks.sz.requests.map((x) => x.id).sort((x, y) => x - y), [b, old], '撤回的不再显示');
  assert.equal((d.prepare('SELECT status FROM tp_requests WHERE id = ?').get(a) as { status: string }).status, 'withdrawn', '记录留着');
  run(d, FW, { op: 'reply', id: b, reply: '好' });
  assert.equal(status(() => run(d, JM, { op: 'withdraw', id: b })), 400, '已经回复了');
  assert.equal(status(() => run(d, FW, { op: 'reply', id: a, reply: '好' })), 400, '撤回的不能回复');
});

test('② 计划:负责人增、改、删;时间(月 / 周)、内容、对象;按季度看', () => {
  const d = newDb();
  const add = (b: Record<string, unknown>) => run(d, FW, { op: 'planAdd', block: 'sz', ...b });
  assert.equal(status(() => add({ month: '2026-13', content: 'x', audience: [ALL] })), 400);
  assert.equal(status(() => add({ month: '2026-12', week: 6, content: 'x', audience: [ALL] })), 400);
  assert.equal(status(() => add({ month: '2026-12', content: '', audience: [ALL] })), 400);
  assert.equal(status(() => add({ month: '2026-12', content: 'x', audience: ['nope'] })), 400, '不认识的组');
  const p1 = add({ month: '2026-12', week: 3, content: '同行作品拆解:灯光与后期', audience: ['render'] }).id;
  const p2 = add({ month: '2026-12', week: 1, content: '出图自查表的使用', audience: [ALL, 'model'] }).id;
  const p3 = add({ month: '2027-01', content: 'AI 氛围小样进阶', audience: ['render', 'interior'] }).id;
  const p4 = add({ month: '2026-12', content: '整月的', audience: ['control'] }).id;
  let v = view(d, FW);
  assert.equal(v.quarter, '2026-Q4');
  assert.deepEqual(v.blocks.sz.plans.map((p) => p.id), [p2, p1, p4], '本季度的 3 场,按时间排(整月的排在有周的后面)');
  assert.deepEqual(v.blocks.sz.plans[0].audience, [ALL], '选了全员就只记全员');
  assert.deepEqual(view(d, FW, T0, '2027-Q1').blocks.sz.plans.map((p) => p.id), [p3], '下个季度');
  assert.equal(planWhen(v.blocks.sz.plans[0], 'zh'), '12 月 W1'); assert.equal(planWhen(v.blocks.sz.plans[0], 'en'), 'Dec W1'); assert.equal(planWhen(v.blocks.sz.plans[2], 'zh'), '12 月');
  const mem = v.blocks.sz.plans.length ? DEFAULT_TP_RULES.groups.map((g) => ({ id: g.id, zh: g.zh, en: g.en })) : [];
  assert.equal(audienceText(v.blocks.sz.plans[0], mem, 'zh'), '全员'); assert.equal(audienceText(v.blocks.sz.plans[0], mem, 'en'), 'Everyone');
  assert.equal(audienceText({ audience: ['render', 'interior'], note: '骨干' }, mem, 'zh'), '渲染 / 后期组、室内组（骨干）');
  /* 改、删 */
  run(d, FW, { op: 'planDone', id: p1, attended: ['render'] });
  run(d, FW, { op: 'planEdit', id: p1, month: '2026-12', week: 4, content: '改到第 4 周', audience: ['model'] });
  v = view(d, FW);
  const e = v.blocks.sz.plans.find((p) => p.id === p1)!;
  assert.deepEqual([e.week, e.content, e.audience, e.attended, e.status], [4, '改到第 4 周', ['model'], [], 'done'], '对象换了,原来参加的组不在对象里就去掉');
  run(d, FW, { op: 'planDelete', id: p4 });
  assert.deepEqual(view(d, FW).blocks.sz.plans.map((p) => p.id), [p2, p1]);
  assert.ok((d.prepare('SELECT deleted_at FROM tp_plans WHERE id = ?').get(p4) as { deleted_at: number }).deleted_at > 0, '删除只打标记');
  assert.equal(status(() => run(d, FW, { op: 'planDone', id: p4, attended: ['control'] })), 400, '删了的找不到');
});

test('③ 进展:每组 / 每人「已参加 N / 应参加 M 场」按 ② 自动算;深圳按组,新加坡按人(在用的 PM 账号)', () => {
  const d = newDb();
  const add = (me: typeof JM, block: string, audience: string[], week: number) => run(d, me, { op: 'planAdd', block, month: '2026-12', week, content: `第 ${week} 场`, audience }).id;
  const a = add(FW, 'sz', [ALL], 1), b = add(FW, 'sz', ['render', 'interior'], 2), c = add(FW, 'sz', ['render'], 3);
  run(d, FW, { op: 'planDone', id: a, attended: ['model', 'render', 'anim'] });
  run(d, FW, { op: 'planDone', id: b, attended: ['render'] });
  let v = view(d, JM);
  assert.deepEqual(v.blocks.sz.progress.map((m) => [m.id, m.attended, m.expected]), [['model', 1, 1], ['render', 2, 3], ['anim', 1, 1], ['interior', 0, 2], ['control', 0, 1]]);
  assert.deepEqual([v.blocks.sz.planDone, v.blocks.sz.planTotal], [2, 3]);
  run(d, FW, { op: 'planDone', id: c, attended: ['render'] });
  assert.deepEqual(view(d, JM).blocks.sz.progress.find((m) => m.id === 'render'), { id: 'render', zh: '渲染 / 后期组', en: 'Rendering / post', size: 0, attended: 3, expected: 3 });
  /* 新加坡:按人 */
  assert.deepEqual(v.people, ['Ken', 'Alice'], '在用的 PM;停用的不列');
  assert.equal(status(() => add(JM, 'sg', ['Candy'], 1)), 400, 'Sales 不是这一块的对象');
  const s1 = add(JM, 'sg', [ALL], 1), s2 = add(JM, 'sg', ['Alice'], 2);
  run(d, JM, { op: 'planDone', id: s1, attended: ['Ken', 'Alice'] });
  assert.equal(status(() => run(d, JM, { op: 'planDone', id: s2, attended: ['Ken'] })), 400, 'Ken 不在这一场的对象里');
  v = view(d, FW);
  assert.deepEqual(v.blocks.sg.progress.map((m) => [m.id, m.attended, m.expected]), [['Ken', 1, 1], ['Alice', 1, 2]]);
  assert.deepEqual(progressOf([], [{ id: 'x', zh: 'x', en: 'x' }]), [{ id: 'x', zh: 'x', en: 'x', expected: 0, attended: 0 }]);
});

test('回复期限:5 个工作日(周末、公众假期不算);超了 → 总览提醒,回复后消失;期限可改', () => {
  /* 2026-12-01 周二提:第 5 个工作日是 12-08(周二);12-09 起算超期 */
  assert.equal(replyDueDay(T0, 5), '2026-12-08');
  assert.equal(workdaysSince(T0, '2026-12-01'), 0); assert.equal(workdaysSince(T0, '2026-12-04'), 3); assert.equal(workdaysSince(T0, '2026-12-07'), 4, '周末不算');
  assert.equal(replyOver({ status: 'open', at: T0 }, 5, '2026-12-08'), 0); assert.equal(replyOver({ status: 'open', at: T0 }, 5, '2026-12-09'), 1);
  assert.equal(replyOver({ status: 'planned', at: T0 }, 5, '2027-01-09'), 0, '回复了就不算');
  assert.equal(replyDueDay(at(2026, 12, 22), 5), '2026-12-30', '12-25 圣诞不算工作日');
  const d = newDb();
  const a = oldReq(d, 'Ken', 'sz', '第一条').id;
  run(d, FW, { op: 'request', block: 'sg', content: '给 JM' }, at(2026, 12, 3));
  assert.deepEqual(view(d, JM, at(2026, 12, 8)).alerts, []);
  let v = view(d, JM, at(2026, 12, 9));
  assert.deepEqual(v.alerts.map((x) => [x.type, x.block, x.n, x.over]), [['reply', 'sz', 1, 1]], 'PD / BD 看得到所有块的');
  assert.equal(v.blocks.sz.requests[0].over, 1); assert.equal(v.blocks.sz.requests[0].due, '2026-12-08');
  assert.deepEqual(view(d, FW, at(2026, 12, 9)).alerts.length, 1, 'FW 也是 PD / BD 权限');
  assert.equal(status(() => view(d, KEN, at(2026, 12, 9))), 403, 'PM 打不开(REQ-101)');
  assert.equal(status(() => alertsTp(d, KEN, at(2026, 12, 9))), 403, 'PM 的总览没有:接口不给');
  assert.equal(status(() => alertsTp(d, WB, at(2026, 12, 9))), 403);
  assert.equal(alertsTp(d, JM, at(2026, 12, 9)).risks.length, 1);
  assert.deepEqual(view(d, JM, at(2026, 12, 14)).alerts.map((x) => [x.block, x.over]), [['sz', 4], ['sg', 2]]);
  run(d, FW, { op: 'reply', id: a, reply: '好' }, at(2026, 12, 14));
  assert.deepEqual(view(d, JM, at(2026, 12, 14)).alerts.map((x) => x.block), ['sg'], '回复后消失');
  /* 改成 10 个工作日 */
  saveTpRules(d, { ...getTpRules(d), replyDays: 10 });
  assert.deepEqual(view(d, JM, at(2026, 12, 14)).alerts, []);
});

test('④ 每月反馈:每月 5 号前交上个月的;提交后只读;过了 5 号没交 → 总览提醒;上线前的月份不用交', () => {
  assert.equal(feedbackDueDay('2026-12', 5), '2027-01-05'); assert.equal(shiftMonth('2026-12', 1), '2027-01'); assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.deepEqual(feedbackMonths('2026-12', '2026-12-20', 5, () => false), [], '这个月的要等下个月');
  assert.deepEqual(feedbackMonths('2026-12', '2027-01-05', 5, () => false), [{ month: '2026-12', due: '2027-01-05', state: 'due' }]);
  assert.deepEqual(feedbackMonths('2026-12', '2027-01-06', 5, () => false), [{ month: '2026-12', due: '2027-01-05', state: 'late' }]);
  assert.deepEqual(feedbackMonths('2026-12', '2027-02-10', 5, (m) => m === '2026-12').map((x) => x.state), ['done', 'late']);
  const d = newDb();
  const fb = { did: '后期调色 2 场', effect: '后期返工条数 9 → 6', issues: '模型组没参加', next: '补模型组一场' };
  assert.equal(status(() => run(d, FW, { op: 'feedback', block: 'sz', month: '2026-12', ...fb }, at(2026, 12, 20))), 400, '这个月还没过完');
  assert.equal(status(() => run(d, FW, { op: 'feedback', block: 'sz', month: '2026-11', ...fb }, at(2026, 12, 20))), 400, '上线之前的月份');
  let v = view(d, FW, at(2027, 1, 3));
  assert.deepEqual(v.blocks.sz.feedback.map((x) => [x.month, x.state, x.due]), [['2026-12', 'due', '2027-01-05']]);
  assert.deepEqual(v.alerts, [], '还没到 5 号');
  assert.deepEqual(v.todos.filter((x) => x.type === 'feedback').map((x) => [x.block, x.months, x.late]), [['sz', ['2026-12'], false]], '负责人的待办从 1 号起就有');
  v = view(d, JM, at(2027, 1, 6));
  assert.deepEqual(v.alerts.map((x) => [x.type, x.block, x.months]), [['feedback', 'sz', ['2026-12']], ['feedback', 'sg', ['2026-12']]], '过了 5 号,两块都没交');
  assert.equal(status(() => run(d, FW, { op: 'feedback', block: 'sz', month: '2026-12', ...fb, next: ' ' }, at(2027, 1, 6))), 400, '4 栏都要填');
  run(d, FW, { op: 'feedback', block: 'sz', month: '2026-12', ...fb }, at(2027, 1, 6));
  v = view(d, JM, at(2027, 1, 6));
  assert.deepEqual(v.alerts.map((x) => x.block), ['sg'], '交了就消失');
  assert.deepEqual([v.blocks.sz.feedback[0].state, v.blocks.sz.feedback[0].fb!.did], ['done', '后期调色 2 场']);
  assert.equal(status(() => run(d, FW, { op: 'feedback', block: 'sz', month: '2026-12', ...fb, did: '想改' }, at(2027, 1, 7))), 400, '提交后只读');
  assert.equal(loadTp(d).feedback[0].did, '后期调色 2 场');
  /* 交的日子可改:改成 10 号,新加坡那一块 1 月 6 日就不算晚 */
  saveTpRules(d, { ...getTpRules(d), feedbackDay: 10 });
  assert.deepEqual(view(d, JM, at(2027, 1, 6)).alerts, []);
});

test('负责人的待办:待回复的要求、要交的反馈、每季度第一周「向 WB 讲上季度进展和本季度计划」', () => {
  const d = newDb();
  oldReq(d, 'Ken', 'sz', 'a'); run(d, JM, { op: 'request', block: 'sz', content: 'b' });
  assert.deepEqual(view(d, FW, at(2026, 12, 2)).todos, [{ type: 'reply', block: 'sz', n: 2, late: false }], '上线那个季度(10 月开始)不用补讲');
  assert.deepEqual(view(d, FW, at(2026, 12, 10)).todos[0], { type: 'reply', block: 'sz', n: 2, late: true });
  assert.equal(status(() => view(d, KEN, at(2026, 12, 10))), 403, 'PM 没有(REQ-101:打不开)');
  assert.deepEqual(view(d, JM, at(2026, 12, 10)).todos, [], 'JM 管的是新加坡,那边没有待回复的');
  /* 新季度第一周 */
  let t = view(d, JM, at(2027, 1, 2)).todos;
  assert.deepEqual(t.find((x) => x.type === 'brief'), { type: 'brief', block: 'sg', quarter: '2027-Q1', late: false });
  assert.equal(view(d, JM, at(2027, 1, 2)).blocks.sg.brief.due, true);
  assert.equal(view(d, JM, at(2027, 1, 9)).todos.find((x) => x.type === 'brief')!.late, true, '过了第一周还没讲');
  assert.equal(status(() => run(d, FW, { op: 'briefed', block: 'sg' }, at(2027, 1, 9))), 403);
  run(d, JM, { op: 'briefed', block: 'sg' }, at(2027, 1, 9));
  t = view(d, JM, at(2027, 1, 9)).todos;
  assert.equal(t.find((x) => x.type === 'brief'), undefined, '打了勾就没了');
  assert.ok(view(d, FW, at(2027, 1, 9)).todos.some((x) => x.type === 'brief' && x.block === 'sz'), 'FW 的那一条还在');
  assert.ok(view(d, JM, at(2027, 4, 1)).todos.some((x) => x.type === 'brief' && x.quarter === '2027-Q2'), '下个季度又有');
  const al = alertsTp(d, FW, at(2027, 1, 9));
  assert.deepEqual(al.todos.map((x) => x.type).sort(), ['brief', 'feedback', 'reply']);
});

test('顶部的数:深圳 = 内部查出错误数(本季度每次出图平均)、制作一次通过率(待 REQ-070);新加坡 = PM 交代有误条数、质量分平均(待 REQ-070);目标 PD / BD 填', () => {
  const round = (o: Record<string, unknown>) => ({ v: 2, id: Math.random().toString(36), src: 'client', date: '2026-12-03', note: '', ...o });
  const projects = [{ id: 'p1', packages: [{ revisions: [
    round({ status: 'delivered', outAt: at(2026, 12, 5), errors: 4, causes: ['client', 'pm'] }),
    round({ status: 'delivered', outAt: at(2026, 11, 20), errors: 1, causes: ['prod'], date: '2026-11-18' }),
    round({ status: 'delivered', outAt: at(2027, 1, 4), errors: 9, causes: ['pm'], date: '2027-01-02' }),
    round({ status: 'collecting', causes: ['pm'], date: '2026-10-08' }),
    { id: 'old', src: 'client', date: '2026-12-01', note: '063 的老记录不算' },
  ] }] }] as unknown as Project[];
  assert.deepEqual(quarterMetrics(projects, '2026-Q4'), { errors: 2.5, pmErr: 2, firstPass: null, quality: null });
  assert.deepEqual(quarterMetrics(projects, '2027-Q1'), { errors: 9, pmErr: 1, firstPass: null, quality: null });
  assert.deepEqual(quarterMetrics([], '2026-Q4'), { errors: null, pmErr: 0, firstPass: null, quality: null }, '没出过图 = 没有数');
  assert.deepEqual(quarterMetrics(projects, '2026-Q4', { firstPass: 58, quality: 82.5 }), { errors: 2.5, pmErr: 2, firstPass: 58, quality: 82.5 }, 'REQ-070 上线后从这里接进来');
  assert.deepEqual([metricMet('<=', 1.4, 1.5), metricMet('<=', 3.1, 1.5), metricMet('>=', 58, 75), metricMet('>=', 80, 75), metricMet('<=', null, 1.5), metricMet('<=', 2, null)], [true, false, false, true, null, null]);
  assert.deepEqual(METRICS.sz.map((m) => [m.key, m.dep]), [['errors', '065'], ['firstPass', '070']]); assert.deepEqual(METRICS.sg.map((m) => [m.key, m.dep]), [['pmErr', '065'], ['quality', '070']]);
  const d = newDb();
  saveTpRules(d, { ...getTpRules(d), targets: { errors: 1.5, firstPass: 75, pmErr: 3, quality: null } });
  const v = bundleTp(d, FW, { now: T0, projects }) as unknown as ReturnType<typeof view>;
  assert.deepEqual(v.blocks.sz.metrics, [{ key: 'errors', value: 2.5, target: 1.5, met: false }, { key: 'firstPass', value: null, target: 75, met: null }]);
  assert.deepEqual(v.blocks.sg.metrics, [{ key: 'pmErr', value: 2, target: 3, met: true }, { key: 'quality', value: null, target: null, met: null }]);
});

test('规则:只有 PD / BD 能改(负责人、深圳的组、回复和反馈的期限、目标);保存前校验', () => {
  const d = newDb();
  const rules = getTpRules(d);
  assert.equal(status(() => run(d, KEN, { op: 'rules', rules })), 403);
  assert.equal(status(() => run(d, WB, { op: 'rules', rules })), 403);
  assert.equal(status(() => run(d, FW, { op: 'rules', rules: { ...rules, replyDays: 3, feedbackDay: 8, targets: { ...rules.targets, errors: '1.5' } } })), 200);
  assert.deepEqual([getTpRules(d).replyDays, getTpRules(d).feedbackDay, getTpRules(d).targets.errors], [3, 8, 1.5]);
  assert.equal(status(() => run(d, JM, { op: 'rules', rules: { ...rules, owners: { sz: 'Nobody', sg: 'JM' } } })), 400, '负责人要是可用的账号');
  assert.equal(status(() => run(d, JM, { op: 'rules', rules: { ...rules, owners: { sz: 'Old PM', sg: 'JM' } } })), 400, '停用的账号不行');
  assert.equal(status(() => run(d, JM, { op: 'rules', rules: { ...rules, owners: { sz: 'Ken', sg: 'JM' } } })), 400, 'REQ-101:负责人只能选 PD / BD 的账号(以前任何可用的账号都行)');
  assert.equal(status(() => run(d, JM, { op: 'rules', rules: { ...rules, owners: { sz: 'JM', sg: 'JM' } } })), 200, '以后换人:换成别的 PD / BD');
  assert.deepEqual(view(d, JM).me.owns, ['sz', 'sg']);
  const bad = (r: unknown) => { const v = validateTpRules(r); return v.ok ? '' : v.error; };
  assert.match(bad({ ...rules, replyDays: 0 }), /1 – 30/); assert.match(bad({ ...rules, feedbackDay: 31 }), /1 – 28/);
  assert.match(bad({ ...rules, groups: [{ id: 'a', zh: '只有中文', en: '' }] }), /中英文/); assert.match(bad({ ...rules, groups: [] }), /至少/);
  assert.match(bad({ ...rules, targets: { errors: -1 } }), /0 – 1000/); assert.match(bad({ ...rules, groups: [{ id: 'a', zh: 'a', en: 'a', size: 1.5 }] }), /人数/);
  const v = validateTpRules({ owners: { sz: ' FW ' }, groups: [{ zh: '新组', en: 'New', size: 6 }, { id: 'model', zh: '模型组', en: 'Modelling' }, { id: 'model', zh: '重复 id', en: 'Dup' }] });
  assert.ok(v.ok && v.rules.owners.sz === 'FW' && v.rules.owners.sg === '' && v.rules.groups.length === 3 && new Set(v.rules.groups.map((g) => g.id)).size === 3 && v.rules.groups[0].size === 6 && v.rules.replyDays === 5);
});

test('季度、月份、排序', () => {
  assert.equal(quarterOfMonth('2026-12'), '2026-Q4'); assert.equal(quarterOfMonth('2027-01'), '2027-Q1'); assert.deepEqual(monthsOfQuarter('2026-Q4'), ['2026-10', '2026-11', '2026-12']);
  assert.equal(shiftQuarter('2026-Q4', 1), '2027-Q1'); assert.equal(shiftQuarter('2027-Q1', -1), '2026-Q4');
  assert.equal(quarterLabel('2026-Q4', 'zh'), '2026 年第 4 季度'); assert.equal(quarterLabel('2026-Q4', 'en'), 'Q4 2026');
  assert.equal(monthLabel('2026-12', 'zh'), '12 月'); assert.equal(monthLabel('2026-12', 'en', true), 'Dec 2026'); assert.equal(monthLabel('2027-01', 'zh', true), '2027 年 1 月');
  assert.deepEqual(sortPlans([{ id: 1, month: '2026-12', week: 0 }, { id: 2, month: '2026-12', week: 2 }, { id: 3, month: '2026-11', week: 4 }]).map((p) => p.id), [3, 2, 1]);
});

test('用户改名:负责人、谁提的要求、新加坡计划里的对象和参加的人跟着改', () => {
  const d = newDb();
  const a = oldReq(d, 'Ken', 'sg', 'Ken 提的').id;
  const p = run(d, JM, { op: 'planAdd', block: 'sg', month: '2026-12', week: 1, content: 'x', audience: ['Ken', 'Alice'] }).id;
  run(d, JM, { op: 'planDone', id: p, attended: ['Ken'] });
  d.prepare("UPDATE users SET name = 'Ken Tan' WHERE name = 'Ken'").run(); rename069(d, 'Ken', 'Ken Tan');
  d.prepare("UPDATE users SET name = 'Jimmy' WHERE name = 'JM'").run(); rename069(d, 'JM', 'Jimmy');
  assert.deepEqual(getTpRules(d).owners, { sz: 'FW', sg: 'Jimmy' });
  const v = view(d, { name: 'Jimmy', role: 'director' });
  assert.deepEqual(v.me.owns, ['sg']);
  assert.equal(v.blocks.sg.requests.find((x) => x.id === a)!.by, 'Ken Tan');
  assert.deepEqual([v.blocks.sg.plans[0].audience, v.blocks.sg.plans[0].attended], [['Ken Tan', 'Alice'], ['Ken Tan']]);
  assert.deepEqual(v.blocks.sg.progress.map((m) => [m.id, m.attended, m.expected]), [['Ken Tan', 1, 1], ['Alice', 0, 1]]);
  assert.equal(status(() => run(d, { name: 'Ken Tan', role: 'pm' }, { op: 'withdraw', id: a })), 403, 'REQ-101:PM 不能再调这个接口(以前:改名后还能撤回自己的)');
});

test('负责人的账号停用 / 还没指定:这一块标出来(ownerOff),没有人能做负责人的事;重新指定后恢复', () => {
  const d = newDb();
  const a = oldReq(d, 'Ken', 'sz', 'x').id;
  assert.equal((view(d, JM).blocks.sz as unknown as { ownerOff: boolean }).ownerOff, false);
  d.prepare("UPDATE users SET disabled = 1 WHERE name = 'FW'").run();
  assert.equal((view(d, JM).blocks.sz as unknown as { ownerOff: boolean }).ownerOff, true);
  assert.equal((view(d, JM).blocks.sg as unknown as { ownerOff: boolean }).ownerOff, false);
  assert.equal(status(() => run(d, JM, { op: 'reply', id: a, reply: 'JM 不是深圳的负责人' })), 403);
  /* 停用的账号不能再被指定;PD / BD 改成别人以后,新负责人接着回复 */
  const rules = getTpRules(d);
  assert.equal(status(() => run(d, JM, { op: 'rules', rules })), 400, '保存时负责人必须是可用的账号');
  assert.equal(status(() => run(d, JM, { op: 'rules', rules: { ...rules, owners: { sz: 'JM', sg: 'JM' } } })), 200);
  assert.equal((view(d, JM).blocks.sz as unknown as { ownerOff: boolean }).ownerOff, false);
  assert.equal(status(() => run(d, JM, { op: 'reply', id: a, reply: '接手后回复' })), 200);
});
