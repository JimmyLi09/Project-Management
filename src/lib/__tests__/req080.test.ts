/* REQ-080 · 每周带教:4 个数、随手记、趋势与放手提示。
   验收(文档 §3)逐条:连续 3 周达标 →「可以放手」,第 3 周插手改成 2 → 消失;随手记 ＋1 带进表单、保存后清零;
   同一个人同一周保存两次只有一条;本人只看得到自己的、接口拿不到别人的;别的 PM 什么都看不到;周五出现「填本周带教记录」、都保存后消失。
   另加:没进步的提醒、知道了、名单(新人期自动出现 / 手动加 / 移除)、规则可改、改名、只加表。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ensure062, ensure068, setLevel, setMentor, setNoviceStart, setPmLevel, setProbation } from '../../server/trainStore.ts';
import {
  CoachError, TABLES_080, coachAct, coachBundle, coachPerson, coachTodos, coachees, ensure080, getCoachRules, rename080, tallyOf, weeksOf,
} from '../../server/coach080.ts';
import {
  DEFAULT_COACH_RULES, addWeeks, cleanWeek, focusOf, formDefaults, isWeekKey, nextsOfMonth, readiness, readyRuleText, remindNow, series, stallText, stalls,
  validateCoachRules, valueOf, verdict, weekLabel, weekOfDay, weekOfMs, type CoachWeek,
} from '../coach080.ts';

const CJK = /[㐀-鿿]/;
const at = (y: number, m: number, d: number, hh = 10) => new Date(y, m - 1, d, hh).getTime();
/* 2026-12-07 是周一 */
const W1 = '2026-11-23', W2 = '2026-11-30', W3 = '2026-12-07';
const THU = at(2026, 12, 10), FRI = at(2026, 12, 11), SUN = at(2026, 12, 13, 23), NEXT_MON = at(2026, 12, 14, 8);

function db() {
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, name TEXT NOT NULL, role TEXT NOT NULL, position TEXT NOT NULL DEFAULT '', disabled INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0);`);
  const u = d.prepare('INSERT INTO users (username, name, role, position) VALUES (?, ?, ?, ?)');
  u.run('jm', 'JM', 'director', 'PD'); u.run('fw', 'FW', 'bd', 'Production head'); u.run('skye', 'Skye', 'pm', 'Senior PM'); u.run('alice', 'Alice', 'pm', '');
  u.run('kai', 'Kai Sheng', 'pm', ''); u.run('bob', 'Bob', 'pm', ''); u.run('ken', 'Ken', 'pm', 'PM'); u.run('candy', 'Candy', 'sales', 'Sales');
  ensure062(d); ensure068(d); ensure080(d);
  setPmLevel(d, 'Skye', 'senior');
  /* Alice、Kai Sheng 在新人期,带教人 JM;Bob 是 Skye 带的(不在新人期) */
  for (const n of ['Alice', 'Kai Sheng']) { setMentor(d, n, 'JM'); setNoviceStart(d, n, at(2026, 11, 2)); }
  setMentor(d, 'Bob', 'Skye');
  return d;
}
const JM = { name: 'JM', role: 'director' }, FW = { name: 'FW', role: 'bd' }, SKYE = { name: 'Skye', role: 'pm' };
const ALICE = { name: 'Alice', role: 'pm' }, KEN = { name: 'Ken', role: 'pm' }, CANDY = { name: 'Candy', role: 'sales' };
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof CoachError ? e.status : 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const save = (d: Database.Database, me: { name: string; role: string }, user: string, week: string, o: Partial<Record<string, unknown>>, now: number) =>
  coachAct(d, me, { op: 'save', user, week, repOk: 9, repAll: 10, intervene: 1, selfOk: 3, takeover: 1, scenario: 2, next: '', ...o }, now);
const cnt = (d: Database.Database, sql: string) => (d.prepare(sql).get() as { n: number }).n;
const rec = (o: Partial<CoachWeek>): CoachWeek => ({ user: 'A', week: W1, repOk: 9, repAll: 10, intervene: 1, selfOk: 3, takeover: 1, scenario: 2, card: '', next: '', by: 'JM', at: 1, ...o });

test('REQ-080 · 只加 4 张表,重复执行不出错;没存过规则 = 出厂值(复述 90%、插手 ≤ 1、自己处理 70%、情境题 2、连续 3 周、周五提醒)', () => {
  const d = db();
  const before = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  ensure080(d); ensure080(d);
  assert.deepEqual((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name), before);
  for (const t of TABLES_080) assert.ok(before.includes(t), t);
  assert.deepEqual(getCoachRules(d), { repeatPct: 90, interveneMax: 1, selfPct: 70, scenarioMin: 2, streak: 3, stall: 3, remindDay: 5 });
  assert.equal(cnt(d, "SELECT COUNT(*) n FROM app_settings WHERE key = 'rules080'"), 0, '升级本身不写设置');
});

test('REQ-080 · 周 = 周一的日期:周日算上一周;跨年;提醒从设定的周几到周日', () => {
  assert.equal(weekOfDay('2026-12-07'), '2026-12-07');
  assert.equal(weekOfDay('2026-12-13'), '2026-12-07', '周日还是这一周');
  assert.equal(weekOfDay('2026-12-14'), '2026-12-14');
  assert.equal(weekOfDay('2027-01-01'), '2026-12-28', '跨年');
  assert.equal(weekOfMs(FRI), W3);
  assert.equal(addWeeks(W3, -2), W1);
  assert.equal(weekLabel(W3), '12/07 – 12/13');
  assert.ok(isWeekKey(W3) && !isWeekKey('2026-12-08') && !isWeekKey('2026-13-01') && !isWeekKey('x'));
  const R = DEFAULT_COACH_RULES;
  assert.deepEqual([at(2026, 12, 7), THU, FRI, at(2026, 12, 12), SUN, NEXT_MON].map((t) => remindNow(t, R)), [false, false, true, true, true, false]);
  assert.deepEqual([at(2026, 12, 8), at(2026, 12, 9), SUN].map((t) => remindNow(t, { ...R, remindDay: 3 })), [false, true, true], '改成周三');
  assert.equal(remindNow(at(2026, 12, 12), { ...R, remindDay: 0 }), false, '改成周日:周六还不提醒');
});

test('REQ-080 · 4 条线:分母是 0 / 没打分的周没有点;趋势图最近 12 周、前面没记录的周去掉', () => {
  const w = rec({ repOk: 9, repAll: 10, intervene: 2, selfOk: 3, takeover: 1, scenario: 3 });
  assert.deepEqual([valueOf(w, 'repeat'), valueOf(w, 'intervene'), valueOf(w, 'self'), valueOf(w, 'scenario')], [90, 2, 75, 3]);
  const e = rec({ repOk: 0, repAll: 0, intervene: 0, selfOk: 0, takeover: 0, scenario: null });
  assert.deepEqual([valueOf(e, 'repeat'), valueOf(e, 'intervene'), valueOf(e, 'self'), valueOf(e, 'scenario')], [null, 0, null, null]);
  const ws = [rec({ week: W1 }), rec({ week: W3, repAll: 0, repOk: 0 })];
  const s = series(ws, 'repeat', W3);
  assert.deepEqual(s, [{ week: addWeeks(W3, -3), v: null }, { week: W1, v: 90 }, { week: W2, v: null }, { week: W3, v: null }], '至少留 4 格;没记录 / 分母 0 的周是空的');
  assert.deepEqual(series([], 'repeat', W3).map((p) => p.week), [addWeeks(W3, -3), W1, W2, W3], '还没有记录:只留 4 格');
  const many = Array.from({ length: 20 }, (_, i) => rec({ week: addWeeks(W3, -i) }));
  assert.equal(series(many, 'repeat', W3).length, 12);
  assert.equal(series(many, 'repeat', W3)[0].week, addWeeks(W3, -11));
});

test('REQ-080 验收 · 给 Alice 连续保存 3 周达标的数据 →「连续 3 周达标」,带教人待办出现「可以放手」;第 3 周插手改成 2 → 消失', () => {
  const d = db();
  save(d, JM, 'Alice', W1, { repOk: 9, repAll: 10, intervene: 1, scenario: 2 }, at(2026, 11, 27));
  save(d, JM, 'Alice', W2, { repOk: 10, repAll: 10, intervene: 0, scenario: 3 }, at(2026, 12, 4));
  let alice = coachBundle(d, JM, FRI).people.find((p) => p.name === 'Alice')!;
  assert.deepEqual([alice.ready.state, alice.ready.judged, alice.ready.need], ['short', 2, 3], '记录不足 3 周');
  save(d, JM, 'Alice', W3, { repOk: 8, repAll: 8, intervene: 1, scenario: 2 }, FRI);
  alice = coachBundle(d, JM, FRI).people.find((p) => p.name === 'Alice')!;
  assert.deepEqual([alice.ready.state, alice.ready.from, alice.ready.remind], ['ready', W3, true]);
  assert.deepEqual(coachTodos(d, JM, FRI).filter((x) => x.kind === 'ready'), [{ kind: 'ready', user: 'Alice', ref: W3, n: 3 }]);
  /* 只提示,不改任何等级 */
  assert.equal(cnt(d, 'SELECT COUNT(*) n FROM skill_levels'), 0);
  assert.equal(cnt(d, 'SELECT COUNT(*) n FROM skill_log'), 0);
  /* 第 3 周插手改成 2 */
  save(d, JM, 'Alice', W3, { repOk: 8, repAll: 8, intervene: 2, scenario: 2 }, FRI + 1000);
  alice = coachBundle(d, JM, FRI).people.find((p) => p.name === 'Alice')!;
  assert.deepEqual([alice.ready.state, alice.ready.remind], ['notyet', false]);
  assert.deepEqual(coachTodos(d, JM, FRI).filter((x) => x.kind === 'ready'), []);
  /* 别的 PD / BD 能看到达标,但提醒只给带教人 */
  save(d, JM, 'Alice', W3, { repOk: 8, repAll: 8, intervene: 1, scenario: 2 }, FRI + 2000);
  assert.equal(coachBundle(d, FW, FRI).people.find((p) => p.name === 'Alice')!.ready.state, 'ready');
  assert.deepEqual(coachTodos(d, FW, FRI), []);
});

test('REQ-080 · 能不能放手:没记录的周、没有复述 / 没打情境题的周跳过(不算达标,也不打断);有一项不达标就断;「可以放手」点了知道了 / 改过等级后不再提醒', () => {
  const R = DEFAULT_COACH_RULES;
  assert.deepEqual([verdict(rec({}), R), verdict(rec({ repOk: 8 }), R), verdict(rec({ intervene: 2 }), R), verdict(rec({ scenario: 1 }), R)], ['pass', 'fail', 'fail', 'fail']);
  assert.deepEqual([verdict(rec({ repAll: 0, repOk: 0 }), R), verdict(rec({ scenario: null }), R), verdict(rec({ scenario: null, intervene: 5 }), R)], ['skip', 'skip', 'fail'], '没数据的项跳过;但插手 5 次照样算不达标');
  /* 自己处理的比例不参与 */
  assert.equal(verdict(rec({ selfOk: 0, takeover: 9 }), R), 'pass');
  const wk = (i: number, o: Partial<CoachWeek> = {}) => rec({ week: addWeeks(W3, i), at: 1000 + i, ...o });
  assert.equal(readiness([wk(-6), wk(-4, { scenario: null }), wk(-3), wk(0)], R).state, 'ready', '中间隔了没记录的周和一周没打情境题');
  assert.equal(readiness([wk(-3), wk(-2), wk(-1, { intervene: 3 }), wk(0)], R).state, 'notyet');
  assert.deepEqual(readiness([wk(-1), wk(0)], R).state, 'short');
  /* 连续 5 周达标:from 是第一次凑满 3 周的那一周(以后每周不再重新提醒) */
  const five = [wk(-4), wk(-3), wk(-2), wk(-1), wk(0)];
  assert.deepEqual([readiness(five, R).from, readiness(five, R).run], [addWeeks(W3, -2), 5]);
  assert.equal(readiness(five, { ...R, streak: 6 }).state, 'short');
  assert.match(readyRuleText(R, 'zh'), /连续 3 周：复述 ≥ 90%、插手 ≤ 1 次、情境题 ≥ 2 分/);
  assert.ok(!CJK.test(readyRuleText(R, 'en')));

  const d = db();
  for (const [w, t] of [[W1, at(2026, 11, 27)], [W2, at(2026, 12, 4)], [W3, FRI]] as const) save(d, JM, 'Alice', w, {}, t);
  assert.equal(coachTodos(d, JM, FRI).filter((x) => x.kind === 'ready').length, 1);
  coachAct(d, JM, { op: 'ack', user: 'Alice', kind: 'ready', ref: W3 }, FRI);
  assert.equal(coachTodos(d, JM, FRI).filter((x) => x.kind === 'ready').length, 0, '点了知道了');
  assert.equal(coachBundle(d, JM, FRI).people.find((p) => p.name === 'Alice')!.ready.state, 'ready', '页面上照样显示达标');
  /* 另一个人:达标后在能力矩阵改了等级 → 提醒消失 */
  for (const [w, t] of [[W1, at(2026, 11, 27)], [W2, at(2026, 12, 4)], [W3, FRI]] as const) save(d, JM, 'Kai Sheng', w, {}, t);
  assert.equal(coachTodos(d, JM, FRI).filter((x) => x.kind === 'ready' && x.user === 'Kai Sheng').length, 1);
  setLevel(d, { user: 'Kai Sheng', biz: 'persp', level: 3, source: 'manual', reason: '可以放手', by: 'JM', at: FRI + 60000 });
  assert.equal(coachTodos(d, JM, FRI + 120000).filter((x) => x.kind === 'ready').length, 0);
});

test('REQ-080 验收 ·「复述对了 ＋1」两次、「我插手了 ＋1」一次 → 表单默认 2 / 2、插手 1;保存后计数归零;点错了 −1,不会减成负数', () => {
  const d = db();
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'ok', delta: 1 }, THU);
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'ok', delta: 1 }, THU);
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'intervene', delta: 1 }, THU);
  let p = coachBundle(d, JM, FRI).people.find((x) => x.name === 'Alice')!;
  assert.deepEqual(p.tally, { ok: 2, bad: 0, intervene: 1 });
  const f = formDefaults(p.weeks.find((w) => w.week === W3), p.tally);
  assert.deepEqual([f.repOk, f.repAll, f.intervene], [2, 2, 1]);
  /* 复述错了也算进「共几次」;点错了 −1 */
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'bad', delta: 1 }, THU);
  assert.deepEqual(formDefaults(null, tallyOf(d, 'Alice', W3)), { repOk: 2, repAll: 3, intervene: 1, selfOk: 0, takeover: 0, scenario: null, next: '' });
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'bad', delta: -1 }, THU);
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'bad', delta: -1 }, THU);
  assert.deepEqual(tallyOf(d, 'Alice', W3), { ok: 2, bad: 0, intervene: 1 });
  assert.equal(status(() => coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'nope', delta: 1 }, THU)), 400);
  save(d, JM, 'Alice', W3, { repOk: f.repOk, repAll: f.repAll, intervene: f.intervene }, FRI);
  p = coachBundle(d, JM, FRI).people.find((x) => x.name === 'Alice')!;
  assert.deepEqual(p.tally, { ok: 0, bad: 0, intervene: 0 }, '保存后清零');
  /* 保存后又记了一次:表单默认 = 已存的 + 新记的 */
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'ok', delta: 1 }, FRI + 1000);
  const g = formDefaults(weeksOf(d, 'Alice').find((w) => w.week === W3), tallyOf(d, 'Alice', W3));
  assert.deepEqual([g.repOk, g.repAll, g.intervene], [3, 3, 1]);
  /* 补填上一周不清本周的随手记;随手记只算本周 */
  save(d, JM, 'Alice', W2, {}, FRI + 2000);
  assert.equal(tallyOf(d, 'Alice', W3).ok, 1);
  assert.deepEqual(coachBundle(d, JM, NEXT_MON).people.find((x) => x.name === 'Alice')!.tally, { ok: 0, bad: 0, intervene: 0 }, '下周一重新计');
});

test('REQ-080 验收 · 同一个人同一周保存两次 → 只有一条记录,内容是第二次的', () => {
  const d = db();
  save(d, JM, 'Alice', W3, { repOk: 4, repAll: 6, intervene: 4, next: '先确认发给谁' }, THU);
  save(d, FW, 'Alice', W3, { repOk: 9, repAll: 10, intervene: 1, selfOk: 4, takeover: 1, scenario: 3, next: '文件名标明 WIP / Final' }, FRI);
  const ws = weeksOf(d, 'Alice');
  assert.equal(ws.length, 1);
  assert.deepEqual({ ...ws[0] }, { user: 'Alice', week: W3, repOk: 9, repAll: 10, intervene: 1, selfOk: 4, takeover: 1, scenario: 3, card: '', cardTitle: '', draft: false, next: '文件名标明 WIP / Final', by: 'FW', at: FRI });   // cardTitle、draft 是 REQ-082 加的两个字段
  assert.deepEqual(d.prepare('SELECT created_by, created_at FROM coach_weeks').get(), { created_by: 'JM', created_at: THU }, '第一次是谁记的留着');
});

test('REQ-080 · 保存前检查:周要是周一、不能是将来的周、对的次数不能比总数多、情境题 0 – 3 或空着、一句话最多 200 字(提示中英两套)', () => {
  const ok = (o: Record<string, unknown>) => cleanWeek({ week: W3, repOk: 1, repAll: 2, intervene: 0, selfOk: 0, takeover: 0, scenario: '', next: '', ...o }, W3);
  assert.equal(ok({}).ok, true);
  assert.deepEqual((ok({ scenario: '' }) as { rec: { scenario: number | null } }).rec.scenario, null, '情境题可以空着');
  assert.deepEqual((ok({ scenario: 0 }) as { rec: { scenario: number | null } }).rec.scenario, 0, '0 分不是空');
  assert.deepEqual((ok({ repOk: '', repAll: '' }) as { rec: { repAll: number } }).rec.repAll, 0);
  for (const o of [{ week: '2026-12-08' }, { week: addWeeks(W3, 1) }, { week: addWeeks(W3, -27) }, { repOk: 3 }, { intervene: -1 }, { intervene: 1.5 }, { selfOk: 100 }, { scenario: 4 }, { scenario: 'x' }, { next: 'x'.repeat(201) }]) {
    const r = ok(o);
    assert.equal(r.ok, false, JSON.stringify(o));
    if (!r.ok) { const [zh, en] = [r.error.slice(0, r.error.lastIndexOf(' / ')), r.error.slice(r.error.lastIndexOf(' / ') + 3)]; assert.ok(CJK.test(zh) && en && !CJK.test(en), r.error); }
  }
  const d = db();
  assert.equal(status(() => save(d, JM, 'Alice', '2026-12-08', {}, FRI)), 400);
  assert.equal(status(() => save(d, JM, 'Alice', addWeeks(W3, 1), {}, FRI)), 400);
  assert.equal(status(() => save(d, JM, 'Nobody', W3, {}, FRI)), 400);
});

test('REQ-080 验收 · Alice 的账号:只有自己的(只读),拿不到 Kai Sheng 的;自己也不能改', () => {
  const d = db();
  save(d, JM, 'Alice', W2, { next: '发出去的文件名标明 WIP / Final' }, at(2026, 12, 4));
  save(d, JM, 'Kai Sheng', W2, { next: '先给两个方案再回复' }, at(2026, 12, 4));
  const b = coachBundle(d, ALICE, FRI);
  assert.deepEqual([b.me.coach, b.people, b.candidates], [false, [], []], '没有「每周带教」页签、看不到别人');
  assert.equal(b.mine!.name, 'Alice');
  assert.equal(b.mine!.canWrite, false);
  assert.deepEqual(b.mine!.focus, { week: W2, text: '发出去的文件名标明 WIP / Final' }, '这周只改一件事');
  assert.ok(!JSON.stringify(b).includes('Kai Sheng') && !JSON.stringify(b).includes('先给两个方案'));
  assert.equal(coachPerson(d, ALICE, 'Alice', FRI).person.weeks.length, 1);
  assert.equal(status(() => coachPerson(d, ALICE, 'Kai Sheng', FRI)), 403);
  assert.deepEqual(coachTodos(d, ALICE, FRI), []);
  /* 本人只读 */
  assert.equal(status(() => save(d, ALICE, 'Alice', W3, {}, FRI)), 403);
  assert.equal(status(() => coachAct(d, ALICE, { op: 'tally', user: 'Alice', field: 'ok', delta: 1 }, FRI)), 403);
  assert.equal(status(() => save(d, ALICE, 'Kai Sheng', W3, {}, FRI)), 403);
  assert.equal(status(() => coachAct(d, ALICE, { op: 'remove', user: 'Alice' }, FRI)), 403);
  assert.equal(status(() => coachAct(d, ALICE, { op: 'ack', user: 'Alice', kind: 'ready', ref: W3 }, FRI)), 403);
  assert.equal(status(() => coachAct(d, ALICE, { op: 'rules', rules: DEFAULT_COACH_RULES }, FRI)), 403);
  const m = msg(() => save(d, ALICE, 'Alice', W3, {}, FRI));
  const cut = m.search(/ \/ (?=[^㐀-鿿]*$)/);   // 提示里本身有「PD / BD」:从后面没有中文的那个「 / 」切
  assert.ok(cut > 0 && CJK.test(m.slice(0, cut)) && /[a-z]{4}/.test(m.slice(cut + 3)), m);
  assert.equal(weeksOf(d, 'Alice').length, 1, '什么都没改');
});

test('REQ-080 验收 · 另一个 PM(不是带教人)、Sales:看不到任何人的带教记录,接口 403', () => {
  const d = db();
  save(d, JM, 'Alice', W2, {}, at(2026, 12, 4));
  for (const u of [KEN, CANDY]) {
    const b = coachBundle(d, u, FRI);
    assert.deepEqual([b.me.coach, b.people, b.mine, b.candidates], [false, [], null, []], u.name);
    for (const who of ['Alice', 'Kai Sheng', 'Bob']) assert.equal(status(() => coachPerson(d, u, who, FRI)), 403, `${u.name} → ${who}`);
    assert.equal(status(() => save(d, u, 'Alice', W3, {}, FRI)), 403);
    assert.equal(status(() => coachAct(d, u, { op: 'tally', user: 'Alice', field: 'ok', delta: 1 }, FRI)), 403);
    assert.equal(status(() => coachAct(d, u, { op: 'add', user: 'Bob' }, FRI)), 403);
    assert.deepEqual(coachTodos(d, u, FRI), []);
  }
  /* 带教人 Skye:只看得到自己带的 Bob(加进名单以后),看不到 JM 带的人 */
  assert.equal(status(() => coachPerson(d, SKYE, 'Alice', FRI)), 403);
  assert.equal(status(() => save(d, SKYE, 'Alice', W3, {}, FRI)), 403);
  assert.deepEqual(coachBundle(d, SKYE, FRI).people, []);
  assert.equal(coachBundle(d, SKYE, FRI).me.coach, true, '带教人有「每周带教」页签');
});

test('REQ-080 验收 · 周五带教人的待办出现「填本周带教记录」(列出还没填的人);全部保存后消失;周四还没有;周一重新开始', () => {
  const d = db();
  assert.deepEqual(coachTodos(d, JM, THU), [], '周四不提醒');
  assert.deepEqual(coachTodos(d, JM, FRI), [{ kind: 'fill', week: W3, names: ['Alice', 'Kai Sheng'] }]);
  save(d, JM, 'Alice', W3, {}, FRI);
  assert.deepEqual(coachTodos(d, JM, FRI), [{ kind: 'fill', week: W3, names: ['Kai Sheng'] }]);
  save(d, JM, 'Kai Sheng', W3, {}, FRI);
  assert.deepEqual(coachTodos(d, JM, SUN).filter((x) => x.kind === 'fill'), [], '都保存后消失');
  assert.deepEqual(coachTodos(d, JM, NEXT_MON).filter((x) => x.kind === 'fill'), [], '下周一不提醒');
  assert.deepEqual(coachTodos(d, JM, at(2026, 12, 18)).filter((x) => x.kind === 'fill'), [{ kind: 'fill', week: '2026-12-14', names: ['Alice', 'Kai Sheng'] }], '下周五又出现');
  /* 提醒日可改 */
  coachAct(d, JM, { op: 'rules', rules: { ...DEFAULT_COACH_RULES, remindDay: 3 } }, FRI);
  assert.equal(coachTodos(d, JM, at(2026, 12, 16)).filter((x) => x.kind === 'fill').length, 1, '改成周三');
  assert.equal(coachTodos(d, JM, at(2026, 12, 15)).filter((x) => x.kind === 'fill').length, 0);
});

test('REQ-080 · 没进步:某条线连续 3 周没有改善、而且都没到目标 → 提醒带教人;下一周有改善 / 点知道了就消失;到过目标的线不提醒', () => {
  const R = DEFAULT_COACH_RULES;
  const wk = (i: number, o: Partial<CoachWeek> = {}) => rec({ week: addWeeks(W3, i), ...o });
  assert.deepEqual(stalls([wk(-2, { intervene: 5 }), wk(-1, { intervene: 5 }), wk(0, { intervene: 6 })], R).map((s) => [s.line, s.ref]), [['intervene', W3]], '插手没有下降');
  assert.deepEqual(stalls([wk(-2, { intervene: 5 }), wk(-1, { intervene: 5 }), wk(0, { intervene: 4 })], R), [], '降了一次就不算');
  assert.deepEqual(stalls([wk(-2, { intervene: 1 }), wk(-1, { intervene: 1 }), wk(0, { intervene: 1 })], R), [], '已经在目标内');
  assert.deepEqual(stalls([wk(-2, { repOk: 5 }), wk(-1, { repOk: 5 }), wk(0, { repOk: 4 })], R).map((s) => s.line), ['repeat']);
  assert.deepEqual(stalls([wk(-2, { repOk: 5 }), wk(-1, { repOk: 9 }), wk(0, { repOk: 4 })], R).map((s) => s.line), [], '中间有一周到了目标');
  assert.deepEqual(stalls([wk(-3, { scenario: 1 }), wk(-2, { scenario: null }), wk(-1, { scenario: 1 }), wk(0, { scenario: 1 })], R).map((s) => s.line), ['scenario'], '没打分的周跳过');
  assert.deepEqual(stalls([wk(-2, { selfOk: 1, takeover: 3 }), wk(-1, { selfOk: 1, takeover: 3 }), wk(0, { selfOk: 0, takeover: 0 })], R), [], '只有 2 个点');
  assert.deepEqual(stalls([wk(-1, { intervene: 5 }), wk(0, { intervene: 5 })], R), []);
  assert.equal(stallText({ line: 'intervene', ref: W3, values: [] }, 3, 'zh'), '「带教人插手次数」连续 3 周没有下降');
  assert.equal(stallText({ line: 'repeat', ref: W3, values: [] }, 3, 'zh'), '「复述准确率」连续 3 周没有上升');
  assert.ok(!CJK.test(stallText({ line: 'intervene', ref: W3, values: [] }, 3, 'en')));

  const d = db();
  for (const [w, t] of [[W1, at(2026, 11, 27)], [W2, at(2026, 12, 4)], [W3, FRI]] as const) save(d, JM, 'Kai Sheng', w, { intervene: 5 }, t);
  assert.deepEqual(coachTodos(d, JM, FRI).filter((x) => x.kind === 'stall'), [{ kind: 'stall', user: 'Kai Sheng', ref: W3, line: 'intervene', n: 3 }]);
  coachAct(d, JM, { op: 'ack', user: 'Kai Sheng', kind: 'stall.intervene', ref: W3 }, FRI);
  assert.deepEqual(coachTodos(d, JM, FRI).filter((x) => x.kind === 'stall'), [], '知道了');
  assert.equal(status(() => coachAct(d, JM, { op: 'ack', user: 'Kai Sheng', kind: 'x', ref: W3 }, FRI)), 400);
  /* 下一周还是 5 → 新的一周再提醒;降到 3 → 消失 */
  const W4 = addWeeks(W3, 1), F4 = at(2026, 12, 18);
  save(d, JM, 'Kai Sheng', W4, { intervene: 5 }, F4);
  assert.equal(coachTodos(d, JM, F4).filter((x) => x.kind === 'stall').length, 1);
  save(d, JM, 'Kai Sheng', W4, { intervene: 3 }, F4 + 1000);
  assert.equal(coachTodos(d, JM, F4).filter((x) => x.kind === 'stall').length, 0);
});

test('REQ-080 · 带教名单:在新人期的人自动出现;转正后不再自动出现(记录留着);带教人可以手动加人、移除;带教人只能加自己带的人,PD / BD 可以加任何 PM', () => {
  const d = db();
  assert.deepEqual(coachees(d).map((c) => [c.name, c.novice, c.manual, c.coach]), [['Alice', true, false, 'JM'], ['Kai Sheng', true, false, 'JM']]);
  save(d, JM, 'Alice', W2, {}, at(2026, 12, 4));
  /* 转正 */
  setProbation(d, 'Alice', { status: 'confirmed', by: 'JM', at: FRI });
  assert.deepEqual(coachees(d).map((c) => c.name), ['Kai Sheng']);
  assert.equal(weeksOf(d, 'Alice').length, 1, '记录留着');
  assert.equal(coachBundle(d, ALICE, FRI).mine!.weeks.length, 1, '本人照样看得到自己的');
  assert.deepEqual(coachBundle(d, JM, FRI).candidates.map((c) => c.name), ['Skye', 'Alice', 'Bob', 'Ken']);
  /* 手动加回来 */
  coachAct(d, JM, { op: 'add', user: 'Alice' }, FRI);
  assert.deepEqual(coachees(d).map((c) => [c.name, c.manual]), [['Alice', true], ['Kai Sheng', false]]);
  coachAct(d, JM, { op: 'remove', user: 'Alice' }, FRI);
  assert.deepEqual(coachees(d).map((c) => c.name), ['Kai Sheng']);
  /* 移除在新人期的人;再加回来 */
  coachAct(d, JM, { op: 'remove', user: 'Kai Sheng' }, FRI);
  assert.deepEqual(coachees(d), []);
  assert.deepEqual(coachTodos(d, JM, FRI), [], '移除的人不催');
  coachAct(d, FW, { op: 'add', user: 'Kai Sheng' }, FRI);
  assert.deepEqual(coachees(d).map((c) => [c.name, c.novice]), [['Kai Sheng', true]]);
  /* 带教人 Skye:能加自己带的 Bob,不能加 Ken(矩阵里带教人不是她);加进来以后能填 */
  assert.deepEqual(coachBundle(d, SKYE, FRI).candidates.map((c) => c.name), ['Bob']);
  assert.equal(status(() => coachAct(d, SKYE, { op: 'add', user: 'Ken' }, FRI)), 403);
  assert.equal(status(() => coachAct(d, SKYE, { op: 'add', user: 'Alice' }, FRI)), 403);
  coachAct(d, SKYE, { op: 'add', user: 'Bob' }, FRI);
  save(d, SKYE, 'Bob', W3, { next: '中控项目：先锁设备清单再做 UI' }, FRI);
  assert.deepEqual(coachBundle(d, SKYE, FRI).people.map((p) => [p.name, p.manual, p.canWrite]), [['Bob', true, true]]);
  assert.deepEqual(coachBundle(d, JM, FRI).people.map((p) => p.name), ['Kai Sheng', 'Bob'], 'PD 看全部');
  assert.equal(status(() => coachPerson(d, ALICE, 'Bob', FRI)), 403);
  /* PD 加一个没有带教人的 PM:提醒发给加他的人;Sales 不能加 */
  coachAct(d, FW, { op: 'add', user: 'Ken' }, FRI);
  assert.equal(coachees(d).find((c) => c.name === 'Ken')!.coach, 'FW');
  assert.deepEqual(coachTodos(d, FW, FRI), [{ kind: 'fill', week: W3, names: ['Ken'] }]);
  assert.equal(status(() => coachAct(d, JM, { op: 'add', user: 'Candy' }, FRI)), 400);
  assert.equal(status(() => coachAct(d, JM, { op: 'add', user: 'JM' }, FRI)), 400);
});

test('REQ-080 · 规则放在规则设置里可改(只有 PD / BD):阈值改了判断跟着变;坏的值不存', () => {
  const d = db();
  for (const [w, t] of [[W1, at(2026, 11, 27)], [W2, at(2026, 12, 4)], [W3, FRI]] as const) save(d, JM, 'Alice', w, { repOk: 8, repAll: 10, intervene: 2, scenario: 2 }, t);
  assert.equal(coachBundle(d, JM, FRI).people[0].ready.state, 'notyet');
  coachAct(d, FW, { op: 'rules', rules: { ...DEFAULT_COACH_RULES, repeatPct: 80, interveneMax: 2 } }, FRI);
  assert.deepEqual(getCoachRules(d), { ...DEFAULT_COACH_RULES, repeatPct: 80, interveneMax: 2 });
  assert.equal(coachBundle(d, JM, FRI).people[0].ready.state, 'ready');
  coachAct(d, JM, { op: 'rules', rules: { ...DEFAULT_COACH_RULES, repeatPct: 80, interveneMax: 2, streak: 4 } }, FRI);
  assert.equal(coachBundle(d, JM, FRI).people[0].ready.state, 'short');
  for (const bad of [{ repeatPct: 0 }, { repeatPct: 101 }, { interveneMax: -1 }, { selfPct: 'x' }, { scenarioMin: 4 }, { streak: 1 }, { stall: 13 }, { remindDay: 7 }]) {
    const v = validateCoachRules({ ...DEFAULT_COACH_RULES, ...bad });
    assert.equal(v.ok, false, JSON.stringify(bad));
    if (!v.ok) assert.ok(CJK.test(v.error.split(' / ')[0]) && !CJK.test(v.error.split(' / ')[1]), v.error);
    assert.equal(status(() => coachAct(d, JM, { op: 'rules', rules: { ...DEFAULT_COACH_RULES, ...bad } }, FRI)), 400);
  }
  for (const u of [SKYE, ALICE, KEN, CANDY]) assert.equal(status(() => coachAct(d, u, { op: 'rules', rules: DEFAULT_COACH_RULES }, FRI)), 403, u.name);
  assert.equal(getCoachRules(d).streak, 4);
  /* 库里的值坏了 → 回落到出厂值 */
  d.prepare("UPDATE app_settings SET value = '{bad' WHERE key = 'rules080'").run();
  assert.deepEqual(getCoachRules(d), DEFAULT_COACH_RULES);
});

test('REQ-080 ·「这周只改一件事」= 上周(或更早最近一次)定的;按月汇总给每月一对一;用户改名时记录跟着改', () => {
  const ws = [rec({ week: W1, next: 'A' }), rec({ week: W2, next: '' }), rec({ week: W3, next: 'C' })];
  assert.deepEqual(focusOf(ws, W3), { week: W1, text: 'A' }, '上周没写,取更早的那一次');
  assert.deepEqual(focusOf(ws, addWeeks(W3, 1)), { week: W3, text: 'C' });
  assert.equal(focusOf([rec({ week: W3, next: 'C' })], W3), null);
  assert.deepEqual(nextsOfMonth(ws, '2026-11'), [{ week: W1, text: 'A' }]);
  assert.deepEqual(nextsOfMonth(ws, '2026-12'), [{ week: W3, text: 'C' }]);
  const d = db();
  save(d, JM, 'Alice', W2, { next: 'x' }, at(2026, 12, 4));
  coachAct(d, JM, { op: 'tally', user: 'Alice', field: 'ok', delta: 1 }, FRI);
  coachAct(d, JM, { op: 'remove', user: 'Alice' }, FRI);
  coachAct(d, JM, { op: 'ack', user: 'Alice', kind: 'stall.repeat', ref: W2 }, FRI);
  d.prepare("UPDATE users SET name = 'Alice Tan' WHERE name = 'Alice'").run();
  d.prepare("UPDATE users SET name = 'Jimmy' WHERE name = 'JM'").run();
  rename080(d, 'Alice', 'Alice Tan'); rename080(d, 'JM', 'Jimmy');
  assert.deepEqual(weeksOf(d, 'Alice Tan').map((w) => [w.week, w.by]), [[W2, 'Jimmy']]);
  assert.deepEqual(tallyOf(d, 'Alice Tan', W3), { ok: 1, bad: 0, intervene: 0 });
  assert.deepEqual(d.prepare('SELECT user, by FROM coach_members').all(), [{ user: 'Alice Tan', by: 'Jimmy' }]);
  assert.deepEqual(d.prepare('SELECT user, by FROM coach_acks').all(), [{ user: 'Alice Tan', by: 'Jimmy' }]);
});
