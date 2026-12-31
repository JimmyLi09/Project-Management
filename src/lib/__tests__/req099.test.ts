/* REQ-099 · 团队培训规划 ↔ 个人计划:多人缺同一模块自动生成「要求」;场次挂模块和教材;开完自动打勾。
   验收(文档 §3)逐条:
   ① 3 个人的定稿计划里都有 M4、都没过关 → 新加坡那一块多一条「系统汇总」的要求(3 个人 + M4);第 4 个人加了 M4 → 还是这一条,人名变成 4 个;
   ② 只有 2 个人有某个模块 → 不生成;规则里的 N 改成 2 → 生成;草稿里的不算;「待补训」里的算;
   ③ 负责人「排进计划」:对象 = 这几个人、模块 = M4、教材 = M4 挂的文档;保存后这几个人的个人计划那一周多一项团队培训,成长档案里列出这一场;
   ④ 那篇教材文档的「用在」里出现这一场;
   ⑤ 改到下一周 → 各人计划里跟着挪;删掉 → 那一项消失;
   ⑥ 标「已完成」、4 人里 3 人参加 → 3 人那一项完成,没参加的标「没参加」(不算落后);4 个人的 M4 都还没过关;带教人做过关检查时有提示;
   ⑦ 一条系统要求还没回复时人数降到 N 以下 → 自动撤回;已经排进计划的不动;
   ⑧ 非负责人:看得到系统要求,不能回复、不能排(403);
   ⑨ 深圳那一块:排计划时能选模块和教材;没有系统汇总的要求;
   ⑩ 「进展」里的人名能不能点 = 能不能打开他的成长档案(接口给出);
   ⑪ 升级前已有的要求、计划、反馈都在,读出来和升级前一样;这些操作前后每个人的关卡状态、级别、KPI 数字完全一样;
   ⑫ 文案中英两套;回退在测试库跑一遍。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-099-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, insertKbDoc } = await import('../../server/db.ts');
const { TrainError, act, bundle, ctx098 } = await import('../../server/train062.ts');
const { levelsOf, viewOf } = await import('../../server/trainStore.ts');
const { KqError, bundle070 } = await import('../../server/kpi070.ts');
const K98 = await import('../../server/kpi098.ts');
const TP = await import('../../server/teamTrain.ts');
const S = await import('../../server/team099.ts');
const KB = await import('../../server/kb097.ts');
const { profileFor } = await import('../../server/profile096.ts');
const L = await import('../team099.ts');
const P = await import('../plan092.ts');
const T = await import('../teamTrain.ts');
const { localDay } = await import('../localDate.ts');
type PlanView = import('../plan092.ts').PlanView;
type TpRequest = import('../teamTrain.ts').TpRequest;
type TpPlan = import('../teamTrain.ts').TpPlan;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('PD', 'director' as const), FW = U('FW', 'bd' as const);   // FW = 深圳那一块的负责人
const JM = U('JM', 'pm' as const);       // Ann、Ben、Cal、Dee、Eve 的带教人(REQ-101 以前他还是新加坡那一块的负责人)
/* REQ-101:团队培训规划的页面和接口只给 PD / BD,负责人也只能是 PD / BD 的账号 —— 新加坡那一块的负责人换成 Lee(BD)。
   下面原来由 JM 以负责人身份做的事(回复、排计划、标完成、看进展)都换成 Lee;JM 只剩带教人的事(过关检查、看提示)。 */
const LEE = U('Lee', 'bd' as const);     // 新加坡那一块的负责人
const SKYE = U('Skye', 'pm' as const);   // 不是负责人、不带这几个人;没有个人计划(用来放「待补训」)
const ANN = U('Ann', 'pm' as const), BEN = U('Ben', 'pm' as const), CAL = U('Cal', 'pm' as const), DEE = U('Dee', 'pm' as const);
const EVE = U('Eve', 'pm' as const);     // 只有草稿计划
const CANDY = U('Candy', 'sales' as const);
for (const u of [PD, FW, LEE, JM, SKYE, ANN, BEN, CAL, DEE, EVE, CANDY]) createUser(`t099_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const MONTH = TODAY.slice(0, 7);
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TP.TpError || e instanceof TrainError || e instanceof KqError) { MSGS.push(e.message); if (process.env.T99_DEBUG) console.error('   ·', e.status, e.message); return e.status; } console.error(e); return 500; } };
const run = (me: Who, b: Record<string, unknown>) => { const r = act(me as never, b, NOW) as { ok: boolean; result: unknown }; S.syncAuto099(d, NOW); return r; };   // 和 /api/train 一样:操作完同步一遍
const tp = (me: Who, b: Record<string, unknown>) => { const r = TP.actTp(d, me, b, NOW, S.lib099(d)); S.syncAuto099(d, NOW); return r as { id?: number; planId?: number } | null; };   // 和 /api/team-training 一样
const view = (me: Who, quarter?: string) => { S.syncAuto099(d, NOW); return TP.bundleTp(d, me, { now: NOW, quarter, projects: [], lib: S.lib099(d) }) as unknown as { blocks: Record<'sz' | 'sg', { requests: (TpRequest & { over: number })[]; plans: TpPlan[]; progress: { id: string; expected: number; attended: number }[] }>; rules: { autoMin: number }; lib: { mods: { ref: string }[]; docs: { id: string }[] }; todos: { type: string; block: string; n?: number }[] }; };
/* 一场(不管排在哪个季度;页面上的计划是按季度看的) */
const sesOf = (id: number) => TP.loadTp(d).plans.find((p) => p.id === id)!;
const autos = (me: Who = LEE) => view(me).blocks.sg.requests.filter((r) => r.auto);
const autoFor = (ref: string, me: Who = LEE) => autos(me).filter((r) => (r.mods || [])[0] === ref);
const planOf = (me: Who, who: string) => (bundle(me as never, NOW) as unknown as { plans: Record<string, { cur: PlanView | null }> }).plans[who]?.cur || null;
const teamCells = (who: string) => (planOf(PD, who)?.cells || []).filter((c) => c.kind === 'team');
const count = (t: string) => (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const ROSTER = ['JM', 'Skye', 'Ann', 'Ben', 'Cal', 'Dee', 'Eve'];
const snap = () => JSON.stringify(ROSTER.map((n) => {
  const v = viewOf(d, n, NOW);
  const m = bundle(PD as never, NOW).matrix!.find((r) => r.name === n)!;
  const k = bundle070(d, PD as never, { now: NOW }).rows.find((r) => r.name === n);
  return [n, v.stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), levelsOf(d, n), m.pmLevel, m.promoState, k ? [k.total, k.scores, k.quarter.points, k.quarter.band, k.suggest] : null];
}));
/* 一份计划的第 w 周对应团队培训的「哪个月第几周」(每个计划周里至少有一个 1 / 8 / 15 / 22 / 29 号) */
const slot = (plan: { start: number; weeks: number }, w: number) => {
  const t = new Date(plan.start);
  for (let i = 0; i < 4; i++) {
    const m = new Date(t.getFullYear(), t.getMonth() + i, 1);
    const month = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`;
    for (let wk = 1; wk <= 5; wk++) if (P.teamWeek(plan, { month, week: wk }) === w) return { month, week: wk };
  }
  throw new Error(`no slot for week ${w}`);
};

/* ───────────── 纯计算 ───────────── */
test('模块的写法:管理模块和技能模块的 id 会撞(S1 的 id 就是 M1),所以带前缀;标签两种语言', () => {
  assert.equal(L.refOf('mod', 'M4'), 'mod:M4');
  assert.deepEqual(L.parseRef('skill:M1'), { kind: 'skill', id: 'M1' });
  assert.equal(L.parseRef('M4'), null);
  assert.equal(L.parseRef(''), null);
  const lib = L.libOf([{ id: 'M4', zh: '进度与风险', en: 'Schedule and risk', docs: ['a', 'b'] }, { id: 'M1', zh: '任务拆分', en: 'Task breakdown', docs: ['b', 'c'], off: true }], [{ id: 'M1', code: 'S1', zh: '3ds Max 相机', en: '3ds Max cameras' }]);
  assert.deepEqual(lib.map((m) => m.ref), ['mod:M4', 'mod:M1', 'skill:M1']);
  assert.equal(L.modLabel(lib, 'mod:M4', 'zh'), 'M4 进度与风险');
  assert.equal(L.modLabel(lib, 'skill:M1', 'en'), 'S1 3ds Max cameras');
  assert.equal(L.modLabel(lib, 'mod:M9', 'zh'), 'M9', '库里没有了:只写编号');
  assert.deepEqual(L.docsOfMods(lib, ['mod:M4', 'mod:M1']), ['a', 'b', 'c'], '教材去重');
  const x = L.autoText(lib, 'mod:M4', ['Ann', 'Ben', 'Cal']);
  assert.equal(x.zh, '3 人的计划里都有 M4 进度与风险（Ann、Ben、Cal），建议排一场');
  assert.match(x.en, /^3 people have M4 Schedule and risk in their plans \(Ann, Ben, Cal\)/);
  assert.doesNotMatch(x.en, CJK);
  two(L.autoContent(lib, 'mod:M4', ['Ann', 'Ben', 'Cal']));
});

test('该生成 / 更新 / 撤回哪几条(autoSync)', () => {
  const R = (id: number, ref: string, status: 'open' | 'planned' | 'done', people: string[]) => ({ id, ref, status, people });
  /* 够 N 个人 → 生成;不够 → 不生成 */
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C'], 'mod:M6': ['A', 'B'] }, [], 3), { create: [{ ref: 'mod:M4', people: ['A', 'B', 'C'] }], update: [], withdraw: [] });
  assert.deepEqual(L.autoSync({ 'mod:M6': ['A', 'B'] }, [], 2).create, [{ ref: 'mod:M6', people: ['A', 'B'] }]);
  /* 已经有一条待回复的:不再生成;名单变了更新人名;没变什么都不做 */
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C', 'D'] }, [R(1, 'mod:M4', 'open', ['A', 'B', 'C'])], 3), { create: [], update: [{ id: 1, people: ['A', 'B', 'C', 'D'] }], withdraw: [] });
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C'] }, [R(1, 'mod:M4', 'open', ['A', 'B', 'C'])], 3), { create: [], update: [], withdraw: [] });
  /* 已经排进计划、还没开:也不再生成;名单多了更新人名 */
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C', 'D'] }, [R(1, 'mod:M4', 'planned', ['A', 'B', 'C'])], 3), { create: [], update: [{ id: 1, people: ['A', 'B', 'C', 'D'] }], withdraw: [] });
  /* 降到 N 以下:待回复的撤回;已经排进计划的不动 */
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B'] }, [R(1, 'mod:M4', 'open', ['A', 'B', 'C'])], 3), { create: [], update: [], withdraw: [1] });
  assert.deepEqual(L.autoSync({}, [R(1, 'mod:M4', 'open', ['A', 'B', 'C'])], 3).withdraw, [1], '一个人都没有了');
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B'] }, [R(1, 'mod:M4', 'planned', ['A', 'B', 'C'])], 3), { create: [], update: [], withdraw: [] });
  /* 已完成的那一条(回复了不排 / 开完了):名单里的人不再重复汇总;要再有 N 个新的人才生成下一条,而且只列新的人 */
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C'] }, [R(1, 'mod:M4', 'done', ['A', 'B', 'C'])], 3), { create: [], update: [], withdraw: [] });
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C', 'D', 'E'] }, [R(1, 'mod:M4', 'done', ['A', 'B', 'C'])], 3).create, []);
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C', 'D', 'E', 'F'] }, [R(1, 'mod:M4', 'done', ['A', 'B', 'C'])], 3).create, [{ ref: 'mod:M4', people: ['D', 'E', 'F'] }]);
  /* 别的模块互不影响 */
  assert.deepEqual(L.autoSync({ 'mod:M4': ['A', 'B', 'C'], 'skill:M1': ['A', 'B', 'C'] }, [R(1, 'mod:M4', 'open', ['A', 'B', 'C'])], 3).create, [{ ref: 'skill:M1', people: ['A', 'B', 'C'] }]);
});

test('场次落在个人计划的第几周;格子:参加了 = 完成,开完了没参加 = 「没参加」,都不算落后', () => {
  const start = P.mondayOf(new Date(2026, 11, 7, 10).getTime());   // 2026-12-07 周一
  const plan = { start, weeks: 8 };
  assert.equal(P.sessionDay('2026-12', 2), '2026-12-08');
  assert.equal(P.sessionDay('2027-02', 5), '2027-02-28', '第 5 周不超过月底');
  assert.equal(P.teamWeek(plan, { month: '2026-12', week: 2 }), 1, '12 月第 2 周 = 12/8 那一周');
  assert.equal(P.teamWeek(plan, { month: '2026-12', week: 3 }), 2);
  assert.equal(P.teamWeek(plan, { month: '2027-01', week: 1 }), 4, '1/1 在 12/28 那一周');
  assert.equal(P.teamWeek(plan, { month: '2026-12', week: 1 }), null, '12/1 在计划开始之前');
  assert.equal(P.teamWeek(plan, { month: '2027-03', week: 1 }), null, '计划结束以后');
  assert.equal(P.teamWeek(plan, { month: '2026-12', week: 0 }), 1, '整月:这个月和计划重叠的第一周');
  assert.equal(P.teamWeek(plan, { month: '2027-01', week: 0 }), 4, '整月(1 月):12/28 那一周已经有 1 月的日子');
  assert.equal(P.teamWeek(plan, { month: '2026-11', week: 0 }), null);
  const src = { novice: false, exitDone: false, stages: [], mods: [], skills: [], extras: [], team: [
    { id: 5, month: '2026-12', week: 2, content: '进度表怎么排', done: false, attended: false, mods: ['mod:M4'] },
    { id: 6, month: '2026-12', week: 3, content: 'A', done: true, attended: true, mods: [] },
    { id: 7, month: '2026-12', week: 3, content: 'B', done: true, attended: false, mods: [] },
    { id: 8, month: '2027-06', week: 1, content: '不在这份计划里', done: false, attended: false, mods: [] },
  ] };
  const p = { id: 1, user: 'x', status: 'active' as const, start, weeks: 8, items: [], createdBy: '', createdAt: 0, finalBy: '', finalAt: 0, endedBy: '', endedAt: null, endReason: '' };
  const cells = P.planCells(p as never, src, start + 30 * 86400000).filter((c) => c.kind === 'team');   // 现在是第 5 周:前面的都「过了」
  assert.deepEqual(cells.map((c) => [c.id, c.week, c.done, !!c.absent, c.late]).sort((x, y) => Number(y[0]) - Number(x[0])), [[-2000005, 1, false, false, 0], [-2000006, 2, true, false, 0], [-2000007, 2, false, true, 0]]);
  assert.equal(cells[0].zh, '团队培训:进度表怎么排');
  assert.equal(cells[0].en, 'Team training: 进度表怎么排');
  assert.equal(P.lateRows({ id: 1, user: 'x', cells }).length, 0, '团队培训不进「超过建议时间」');
  assert.deepEqual(P.TEAM_ROW, { kind: 'team', zh: '团队培训', en: 'Team training' });
  assert.ok(!P.KIND_ROWS.some((r) => (r.kind as string) === 'team'), '不在「可以往计划里加什么」的清单里');
  /* 过关检查的提示:参加过的、挂了这个模块的最近一场 */
  const h = L.attendedHints([
    { id: 1, month: '2026-11', week: 2, content: '旧的', done: true, attended: true, mods: ['mod:M4'] },
    { id: 2, month: '2026-12', week: 1, content: '新的', done: true, attended: true, mods: ['mod:M4', 'skill:M1'] },
    { id: 3, month: '2026-12', week: 3, content: '没参加', done: true, attended: false, mods: ['mod:M4'] },
    { id: 4, month: '2026-12', week: 4, content: '还没开', done: false, attended: false, mods: ['mod:M4'] },
  ]);
  assert.deepEqual(h['mod:M4'], { id: 2, month: '2026-12', week: 1, content: '新的' });
  assert.equal(h['skill:M1'].id, 2);
});

test('规则:自动汇总的人数出厂 3;老的规则里没有这一项 = 3;不合规矩的中英两套', () => {
  assert.equal(T.DEFAULT_TP_RULES.autoMin, 3);
  const old = T.validateTpRules({ owners: { sz: 'FW', sg: 'JM' }, groups: T.DEFAULT_TP_RULES.groups, replyDays: 5, feedbackDay: 5, targets: {} });
  assert.ok(old.ok && old.rules.autoMin === 3);
  const two2 = T.validateTpRules({ ...T.DEFAULT_TP_RULES, autoMin: 2 });
  assert.ok(two2.ok && two2.rules.autoMin === 2);
  for (const v of [1, 21, 2.5, 'x']) { const r = T.validateTpRules({ ...T.DEFAULT_TP_RULES, autoMin: v }); assert.equal(r.ok, false, String(v)); if (!r.ok) two(r.error); }
});

/* ───────────── 升级 ───────────── */
test('验收 ⑪(升级):老库只多 5 个字段;原来的要求、计划、反馈一行不差,读出来多的只是「不是系统汇总、没有挂模块和教材」', () => {
  const o = new Database(':memory:');
  o.exec(`
    CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, role TEXT, disabled INTEGER DEFAULT 0, deleted_at INTEGER DEFAULT 0);
    CREATE TABLE tp_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, block TEXT NOT NULL, by TEXT NOT NULL, content TEXT NOT NULL, at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open', reply TEXT NOT NULL DEFAULT '', replied_by TEXT NOT NULL DEFAULT '', replied_at INTEGER, plan_id INTEGER);
    CREATE TABLE tp_plans (id INTEGER PRIMARY KEY AUTOINCREMENT, block TEXT NOT NULL, month TEXT NOT NULL, week INTEGER NOT NULL DEFAULT 0, content TEXT NOT NULL,
      audience TEXT NOT NULL DEFAULT '[]', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo', done_at INTEGER, attended TEXT NOT NULL DEFAULT '[]',
      request_id INTEGER, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, deleted_at INTEGER);
    CREATE TABLE tp_feedback (block TEXT NOT NULL, month TEXT NOT NULL, did TEXT NOT NULL, effect TEXT NOT NULL, issues TEXT NOT NULL, next TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (block, month));
    CREATE TABLE tp_briefings (block TEXT NOT NULL, quarter TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL, PRIMARY KEY (block, quarter));
    INSERT INTO tp_requests (block, by, content, at, status, reply, replied_by, replied_at, plan_id) VALUES ('sg', 'FW', '交代时写清角度编号', 1000, 'planned', '排了', 'JM', 2000, 1), ('sz', 'JM', '先复述再改', 1500, 'open', '', '', NULL, NULL);
    INSERT INTO tp_plans (block, month, week, content, audience, note, status, done_at, attended, request_id, by, at) VALUES ('sg', '2026-12', 2, '角度编号', '["Ann","Ben"]', '', 'done', 3000, '["Ann"]', 1, 'JM', 2000);
    INSERT INTO tp_feedback VALUES ('sg', '2026-11', 'a', 'b', 'c', 'd', 'JM', 4000);
    INSERT INTO app_settings VALUES ('rules069', '{"owners":{"sz":"FW","sg":"JM"},"groups":[{"id":"model","zh":"模型组","en":"Modelling","size":3}],"replyDays":5,"feedbackDay":5,"targets":{}}');
  `);
  const dump = () => JSON.stringify(['tp_requests', 'tp_plans', 'tp_feedback', 'tp_briefings'].map((t) => o.prepare(`SELECT id, block, content${t === 'tp_requests' ? ', by, at, status, reply, replied_by, replied_at, plan_id' : t === 'tp_plans' ? ', month, week, audience, note, status, done_at, attended, request_id, by, at, deleted_at' : ''} FROM ${t === 'tp_feedback' || t === 'tp_briefings' ? `(SELECT 0 id, block, '' content FROM ${t})` : t}`).all()));
  const before = dump(), settings = JSON.stringify(o.prepare('SELECT * FROM app_settings').all());
  const cols = (t: string) => (o.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);
  const c0 = { r: cols('tp_requests'), p: cols('tp_plans') };
  TP.ensure069(o);
  TP.ensure069(o);   // 再跑一次不出错
  assert.deepEqual(cols('tp_requests').filter((c) => !c0.r.includes(c)), ['auto', 'mods', 'people']);
  assert.deepEqual(cols('tp_plans').filter((c) => !c0.p.includes(c)), ['mods', 'docs']);
  assert.deepEqual(cols('tp_requests').slice(0, c0.r.length), c0.r, '原有字段一个没动');
  assert.equal(dump(), before, '原有的行、原有的字段一个字没变');
  assert.equal(JSON.stringify(o.prepare('SELECT * FROM app_settings').all()), settings, '升级不写设置');
  const data = TP.loadTp(o);
  assert.equal(data.requests.length, 2);
  assert.ok(data.requests.every((r) => !r.auto && r.mods === undefined && r.people === undefined), '老的要求都不是系统汇总');
  assert.deepEqual([data.plans[0].mods, data.plans[0].docs], [[], []]);
  assert.equal(TP.getTpRules(o).autoMin, 3, '老的规则读出来 N = 3');
  assert.deepEqual(TP.autoReqs(o), []);
  o.close();
});

/* ───────────── 准备数据 ───────────── */
let BEFORE = '';
const PLANS: Record<string, number> = {};
const DOC = 'kb-099-risk';
test('准备:负责人、带教人、4 个人定稿的计划、Eve 的草稿、M4 挂一篇知识库文档', () => {
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...T.DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'Lee' } } })), 200);
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'senior'], ['Ann', 'pm'], ['Ben', 'pm'], ['Cal', 'pm'], ['Dee', 'pm'], ['Eve', 'pm']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Ann', 'Ben', 'Cal', 'Dee', 'Eve']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200, who);
  for (const who of ['Ann', 'Ben', 'Cal', 'Dee', 'Eve']) PLANS[who] = (run(PD, { op: 'planCreate', user: who, start: TODAY, weeks: 8 }).result as { plan: number }).plan;
  insertKbDoc({ id: DOC, title: '进度表和风险清单的做法', title_en: '', category: '', tags: '[]', body: 'x', anchors: '[]', attachments: '[]', version: 1, updated_at: NOW, updated_by: 'PD', created_at: NOW, created_by: 'PD', biz: null, sec: null } as never);
  const m4 = (bundle(PD as never, NOW) as unknown as { config: { mods: Record<string, unknown>[] } }).config.mods.find((m) => m.id === 'M4')!;
  assert.equal(status(() => run(PD, { op: 'modSave', mod: { ...m4, docs: [DOC] } })), 200);
  assert.equal(autos().length, 0, '还没有人定稿的计划里有模块');
  BEFORE = snap();
});

/* ───────────── ①② 自动汇总 ───────────── */
let R4 = 0;
test('验收 ①:3 个人定稿的计划里都有 M4、都没过关 → 一条「系统汇总」的要求;再同步不重复;第 4 个人加了 → 还是这一条,人名 4 个', () => {
  for (const who of ['Ann', 'Ben', 'Cal']) assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS[who], kind: 'mod', ref: 'M4', week: 2 })), 200, who);
  assert.equal(autos().length, 0, '还是草稿:不算');
  for (const who of ['Ann', 'Ben']) assert.equal(status(() => run(PD, { op: 'planFinal', plan: PLANS[who] })), 200, who);
  assert.equal(autos().length, 0, '只有 2 个人定稿了');
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: PLANS.Cal })), 200);
  const a = autoFor('mod:M4');
  assert.equal(a.length, 1);
  R4 = a[0].id;
  assert.equal(a[0].by, L.AUTO_BY);
  assert.equal(a[0].status, 'open');
  assert.deepEqual(a[0].people, ['Ann', 'Ben', 'Cal']);
  assert.deepEqual(a[0].mods, ['mod:M4']);
  assert.match(a[0].content, /^3 人的计划里都有 M4 .*（Ann、Ben、Cal），建议排一场 \/ 3 people have M4 /);
  two(a[0].content);
  /* 和普通要求一样有 5 个工作日的期限、进负责人的待办 */
  assert.equal(a[0].over, 0);
  assert.ok(view(LEE).todos.some((t) => t.type === 'reply' && t.block === 'sg' && (t.n || 0) >= 1));
  const n = count('tp_requests');
  S.syncAuto099(d, NOW); S.syncAuto099(d, NOW + 1000);
  assert.equal(count('tp_requests'), n, '再同步不重复生成');
  /* 第 4 个人 */
  assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS.Dee, kind: 'mod', ref: 'M4', week: 2 })), 200);
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: PLANS.Dee })), 200);
  const b = autoFor('mod:M4');
  assert.equal(b.length, 1);
  assert.equal(b[0].id, R4, '还是这一条');
  assert.deepEqual(b[0].people, ['Ann', 'Ben', 'Cal', 'Dee']);
  assert.match(b[0].content, /^4 人的计划里都有 M4 /);
  assert.equal(b[0].at, a[0].at, '期限不重新算');
  /* 深圳那一块没有系统汇总 */
  assert.equal(view(LEE).blocks.sz.requests.length, 0);
});

test('验收 ②:只有 2 个人有 M6 → 不生成;Eve 草稿里的不算;N 改成 2 → 生成;改规则只有 PD / BD', () => {
  for (const who of ['Ann', 'Ben']) assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS[who], kind: 'mod', ref: 'M6', week: 3 })), 200, who);
  assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS.Eve, kind: 'mod', ref: 'M6', week: 3 })), 200);
  assert.equal(autoFor('mod:M6').length, 0, 'Ann、Ben 定稿 + Eve 草稿 = 2 个人算数');
  assert.equal(status(() => tp(JM, { op: 'rules', rules: { ...T.DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'Lee' }, autoMin: 2 } })), 403, '带教人不是 PD / BD,不能改规则(REQ-101:整个接口都是 403)');
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...T.DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'Lee' }, autoMin: 1 } })), 400);
  assert.equal(status(() => tp(FW, { op: 'rules', rules: { ...T.DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'Lee' }, autoMin: 2 } })), 200);
  assert.equal(view(LEE).rules.autoMin, 2);
  const a = autoFor('mod:M6');
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].people, ['Ann', 'Ben']);
  /* 改回 3:M6 那条还没回复 → 自动撤回;M4 那条 4 个人,不受影响 */
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...T.DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'Lee' }, autoMin: 3 } })), 200);
  assert.equal(autoFor('mod:M6').length, 0);
  assert.equal((d.prepare('SELECT status FROM tp_requests WHERE id = ?').get(a[0].id) as { status: string }).status, 'withdrawn');
  assert.equal(autoFor('mod:M4').length, 1);
});

test('验收 ②(待补训也算):Skye 没有计划,改进项选了 M5 → M5 在她的「待补训」里;加上 Ann、Ben 定稿计划里的 M5 = 3 个人', () => {
  for (const who of ['Ann', 'Ben']) assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS[who], kind: 'mod', ref: 'M5', week: 4 })), 200, who);
  assert.equal(autoFor('mod:M5').length, 0);
  assert.equal(status(() => { K98.act098(d, ctx098(d, PD as never, NOW), { op: 'monthly', month: MONTH, pm: 'Skye', item: '甲方的口头变更当天写进群里', mod: 'M5' }, NOW); S.syncAuto099(d, NOW); }), 200);
  const a = autoFor('mod:M5');
  assert.equal(a.length, 1);
  assert.deepEqual(a[0].people, ['Skye', 'Ann', 'Ben'], '顺序 = 名单的顺序');
  /* 技能模块也汇总(S1 的 id 是 M1,和管理模块 M1 分得开) */
  for (const who of ['Ann', 'Ben', 'Cal']) assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS[who], kind: 'skill', ref: 'M1', week: 5 })), 200, who);
  const s1 = autoFor('skill:M1');
  assert.equal(s1.length, 1);
  assert.match(s1[0].content, /S1 /);
  assert.equal(autoFor('mod:M1').length, 0);
});

/* ───────────── ⑧ 权限 ───────────── */
test('验收 ⑧:非负责人(PD、FW)看得到系统要求,不能回复、不能排、不能撤回(403);REQ-101:不是 PD / BD 的人连看也是 403;没有东西被写进去', () => {
  for (const me of [PD, FW]) {
    const a = autos(me).find((r) => r.id === R4);
    assert.ok(a, `${me.name} 看得到`);
    assert.deepEqual(a!.people, ['Ann', 'Ben', 'Cal', 'Dee'], '人名对看得到这一页的人可见');
  }
  /* REQ-101 以前:Skye、Ann、Candy 也看得到这一页(只读) */
  for (const me of [SKYE, ANN, CANDY, JM]) assert.equal(status(() => view(me)), 403, `${me.name} 打不开团队培训规划`);
  const before = JSON.stringify(d.prepare('SELECT * FROM tp_requests').all()) + count('tp_plans');
  const pl = slot({ start: P.mondayOf(NOW), weeks: 8 }, 3);
  for (const me of [SKYE, ANN, CANDY, JM, PD, FW]) {
    assert.equal(status(() => tp(me, { op: 'reply', id: R4, reply: 'x', plan: { ...pl } })), 403, `${me.name} 回复`);
    assert.equal(status(() => tp(me, { op: 'reply', id: R4, reply: 'x' })), 403, `${me.name} 回复不排`);
    assert.equal(status(() => tp(me, { op: 'planAdd', block: 'sg', ...pl, content: 'x', audience: ['Ann'], mods: ['mod:M4'] })), 403, `${me.name} 排计划`);
    assert.equal(status(() => tp(me, { op: 'withdraw', id: R4 })), 403, `${me.name} 撤回`);
  }
  assert.equal(status(() => tp(LEE, { op: 'withdraw', id: R4 })), 403, '负责人也不能「撤回」系统汇总的(不是负责人提的);负责人可以回复不排');
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM tp_requests').all()) + count('tp_plans'), before);
});

/* ───────────── ③④⑤⑥ 排进计划、联动 ───────────── */
let S4 = 0;
test('验收 ③④:负责人「排进计划」—— 对象、模块、教材默认带上;个人计划那一周多一项团队培训;成长档案列出这一场;教材的「用在」里有这一场', () => {
  const plan = planOf(PD, 'Ann')!;
  const pl = slot(plan, 3);
  const r = tp(LEE, { op: 'reply', id: R4, reply: '排一场', plan: { ...pl, content: 'M4 进度表和风险清单' } });   // 不带对象 / 模块 / 教材 = 用默认的
  S4 = r!.planId!;
  const ses = sesOf(S4);
  assert.deepEqual(ses.audience, ['Ann', 'Ben', 'Cal', 'Dee']);
  assert.deepEqual(ses.mods, ['mod:M4']);
  assert.deepEqual(ses.docs, [DOC], 'M4 挂的教材默认带出');
  assert.equal(autoFor('mod:M4')[0].status, 'planned');
  for (const who of ['Ann', 'Ben', 'Cal', 'Dee']) {
    const c = teamCells(who);
    assert.equal(c.length, 1, who);
    assert.deepEqual([c[0].week, c[0].zh, c[0].done, !!c[0].absent, c[0].late, c[0].id], [3, '团队培训:M4 进度表和风险清单', false, false, 0, -(2_000_000 + S4)], who);
    const pf = profileFor(d, PD as never, who, NOW).team;
    const row = pf.todo.find((x) => x.id === S4)!;
    assert.deepEqual(row.mods!.map((m) => m.code), ['M4'], who);
    assert.deepEqual(row.docs, [{ id: DOC, title: '进度表和风险清单的做法' }], who);
  }
  assert.equal(teamCells('Eve').length, 0, '不在对象里的人没有');
  assert.equal(count('tr_plan_item'), (d.prepare('SELECT COUNT(*) n FROM tr_plan_item').get() as { n: number }).n);
  /* 本人、带教人看得到;计划的项没有多(团队培训不存在计划里) */
  assert.equal((planOf(JM, 'Ann')!.cells.filter((c) => c.kind === 'team')).length, 1);
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_plan_item WHERE kind NOT IN ('stage','mod','skill','exit')").get() as { n: number }).n, 0);
  /* 知识库那篇文档的「用在」 */
  const used = KB.linksOf(d, PD as never, DOC, NOW).used;
  assert.ok(used.some((u) => u.kind === 'mod' && u.id === 'M4'));
  const t = used.find((u) => u.kind === 'team') as { id: number; block: string; month: string; week: number; content: string };
  assert.deepEqual([t.id, t.block, t.month, t.week, t.content], [S4, 'sg', pl.month, pl.week, 'M4 进度表和风险清单']);
  assert.ok(KB.linksOf(d, ANN as never, DOC, NOW).used.some((u) => u.kind === 'team'), '别人也看得到(场次本来谁都能看)');
});

test('验收 ⑤:把这一场改到下一周 → 各人计划里跟着挪;改对象 → 不在对象里的人那一项消失', () => {
  const plan = planOf(PD, 'Ann')!;
  const pl = slot(plan, 4);
  const cur = sesOf(S4);
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: cur.content, audience: cur.audience, note: '' })), 200);   // 不带模块 / 教材 = 保持原来的
  const after = sesOf(S4);
  assert.deepEqual([after.mods, after.docs], [['mod:M4'], [DOC]]);
  for (const who of ['Ann', 'Ben', 'Cal', 'Dee']) assert.equal(teamCells(who)[0].week, 4, who);
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: cur.content, audience: ['Ann', 'Ben', 'Cal'], note: '' })), 200);
  assert.equal(teamCells('Dee').length, 0);
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: cur.content, audience: ['Ann', 'Ben', 'Cal', 'Dee'], note: '', mods: ['mod:M4', 'skill:M1'], docs: [DOC] })), 200);
  assert.equal(teamCells('Dee').length, 1);
  /* 模块、教材不认识的 → 400 */
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: 'x', audience: ['Ann'], mods: ['mod:M99'] })), 400);
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: 'x', audience: ['Ann'], mods: ['M4'] })), 400);
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: 'x', audience: ['Ann'], docs: ['no-such-doc'] })), 400);
  assert.equal(status(() => tp(LEE, { op: 'planEdit', id: S4, ...pl, content: 'x', audience: ['Ann'], mods: Array.from({ length: 9 }, (_, i) => `mod:M${i}`) })), 400);
});

test('验收 ⑥:标「已完成」、4 人里 3 人参加 → 3 人那一项完成、没参加的标「没参加」;M4 都还没过关;过关检查时有提示', () => {
  assert.equal(status(() => tp(LEE, { op: 'planDone', id: S4, attended: ['Ann', 'Ben', 'Cal'] })), 200);
  for (const who of ['Ann', 'Ben', 'Cal']) { const c = teamCells(who)[0]; assert.deepEqual([c.done, !!c.absent, c.late], [true, false, 0], who); }
  const dee = teamCells('Dee')[0];
  assert.deepEqual([dee.done, dee.absent, dee.late], [false, true, 0], '没参加:不算落后');
  assert.equal((bundle(PD as never, NOW) as unknown as { planLate: { kind: string }[] }).planLate.filter((x) => x.kind === 'team').length, 0);
  for (const who of ['Ann', 'Ben', 'Cal', 'Dee']) assert.notEqual(viewOf(d, who, NOW).exit?.mods.find((m) => m.id === 'M4')?.state, 'passed', `${who} 的 M4 没有因为参加培训就过关`);
  /* 成长档案:参加了 / 没参加 */
  assert.equal(profileFor(d, PD as never, 'Ann', NOW).team.done.find((x) => x.id === S4)!.attended, true);
  const pd = profileFor(d, PD as never, 'Dee', NOW).team.done.find((x) => x.id === S4)!;
  assert.deepEqual([pd.attended, pd.targeted, pd.status], [false, true, 'done']);
  /* 带教人(JM)做过关检查时的提示:参加了的人有,没参加的没有;不带他们的人拿不到 */
  const t99 = (me: Who) => (bundle(me as never, NOW) as unknown as { t99: Record<string, Record<string, { id: number; content: string }>> }).t99;
  assert.equal(t99(JM).Ann.M4.id, S4);
  assert.equal(t99(JM).Ann.M4.content, 'M4 进度表和风险清单');
  assert.equal(t99(JM).Dee, undefined);
  assert.equal(t99(SKYE).Ann, undefined);
  assert.deepEqual(Object.keys(S.hints099(d, 'Ann')), ['M4'], '只提示管理模块(技能模块不走过关检查)');
  /* 那条系统要求 = 已完成;这 4 个人不再为 M4 重复汇总 */
  assert.equal((d.prepare('SELECT status FROM tp_requests WHERE id = ?').get(R4) as { status: string }).status, 'done');
  S.syncAuto099(d, NOW);
  assert.equal(autoFor('mod:M4').filter((r) => r.status !== 'done').length, 0);
  /* 进展:该参加 1 场,参加了 1 / 0 */
  const prog = view(LEE, T.quarterOfMonth(sesOf(S4).month)).blocks.sg.progress;
  assert.deepEqual([prog.find((m) => m.id === 'Ann')!.attended, prog.find((m) => m.id === 'Dee')!.attended, prog.find((m) => m.id === 'Dee')!.expected], [1, 0, 1]);
});

test('验收 ⑤(删):从系统汇总排进来的场次可以删 → 各人计划里那一项消失,那条要求记成已完成、不再重复冒出来;别人提的要求排的场次还是不能删', () => {
  const a = autoFor('mod:M5')[0];
  const pl = slot(planOf(PD, 'Ann')!, 5);
  const sid = tp(LEE, { op: 'reply', id: a.id, reply: '排', plan: { ...pl } })!.planId!;
  const ses = sesOf(sid);
  assert.deepEqual(ses.audience, ['Skye', 'Ann', 'Ben']);
  assert.match(ses.content, /^M5 /, '没写内容:用模块的名字');
  assert.equal(teamCells('Ann').filter((c) => c.ref === String(sid)).length, 1);
  assert.equal(status(() => tp(LEE, { op: 'planDelete', id: sid })), 200);
  assert.equal(teamCells('Ann').filter((c) => c.ref === String(sid)).length, 0);
  assert.equal(teamCells('Ben').filter((c) => c.ref === String(sid)).length, 0);
  assert.deepEqual(d.prepare('SELECT status, plan_id FROM tp_requests WHERE id = ?').get(a.id), { status: 'done', plan_id: null });
  S.syncAuto099(d, NOW);
  assert.equal(autoFor('mod:M5').filter((r) => r.status !== 'done').length, 0, '同样这几个人,不再生成');
  /* 普通的要求(人提的)排的场次:老规矩,不能删 */
  const rid = tp(FW, { op: 'request', block: 'sg', content: '交代时把角度编号写清楚' })!.id!;
  const s2 = tp(LEE, { op: 'reply', id: rid, reply: '排', plan: { ...pl, content: '角度编号', audience: ['*'] } })!.planId!;
  assert.equal(status(() => tp(LEE, { op: 'planDelete', id: s2 })), 400);
  /* 对象 = 全员:新加坡那一块的每个成员的计划里都有(Eve 的草稿里也看得到) */
  for (const who of ['Ann', 'Ben', 'Cal', 'Dee', 'Eve']) assert.equal(teamCells(who).filter((c) => c.ref === String(s2)).length, 1, who);
});

/* ───────────── ⑦ 自动撤回 ───────────── */
test('验收 ⑦:系统要求还没回复时,3 人里 2 人过关了 → 自动撤回;已经排进计划的那条不动', () => {
  for (const who of ['Ann', 'Ben', 'Cal']) assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS[who], kind: 'mod', ref: 'M8', week: 6 })), 200, who);
  for (const who of ['Ann', 'Ben', 'Cal']) assert.equal(status(() => run(PD, { op: 'planAdd', plan: PLANS[who], kind: 'mod', ref: 'M2', week: 6 })), 200, who);
  const a8 = autoFor('mod:M8')[0], a2 = autoFor('mod:M2')[0];
  assert.ok(a8 && a2);
  /* M2 那条先排进计划 */
  const s2 = tp(LEE, { op: 'reply', id: a2.id, reply: '排', plan: { ...slot(planOf(PD, 'Ann')!, 6) } })!.planId!;
  /* Ann、Ben 的 M8、M2 都过关(定稿时模块已经开给他们) */
  for (const who of ['Ann', 'Ben']) for (const mod of ['M8', 'M2']) assert.equal(status(() => run(JM, { op: 'modCheck', user: who, mod, result: 'pass', basis: '在项目上做到了' })), 200, `${who} ${mod}`);
  for (const who of ['Ann', 'Ben']) for (const mod of ['M8', 'M2']) assert.equal(viewOf(d, who, NOW).exit?.mods.find((m) => m.id === mod)?.state, 'passed', `${who} ${mod}`);
  assert.equal(autoFor('mod:M8').length, 0, '待回复的那条撤回了');
  assert.equal((d.prepare('SELECT status FROM tp_requests WHERE id = ?').get(a8.id) as { status: string }).status, 'withdrawn');
  const still = autoFor('mod:M2')[0];
  assert.deepEqual([still.id, still.status, still.people], [a2.id, 'planned', ['Ann', 'Ben', 'Cal']], '已经排进计划的不动(人名也不改)');
  assert.ok(sesOf(s2));
});

/* ───────────── ⑨ 深圳那一块 ───────────── */
test('验收 ⑨:深圳那一块排计划时能选模块和教材;没有系统汇总的要求;没有个人计划可以联动', () => {
  const pl = slot(planOf(PD, 'Ann')!, 2);
  const id = tp(FW, { op: 'planAdd', block: 'sz', ...pl, content: '出图自查表', audience: ['model'], mods: ['mod:M4', 'skill:M1'], docs: [DOC] })!.id!;
  const ses = sesOf(id);
  assert.deepEqual([ses.mods, ses.docs], [['mod:M4', 'skill:M1'], [DOC]]);
  assert.equal(view(FW).blocks.sz.requests.filter((r) => r.auto).length, 0);
  assert.equal(count("tp_requests WHERE auto = 1 AND block = 'sz'"), 0);
  for (const who of ROSTER) assert.equal(teamCells(who).filter((c) => c.ref === String(id)).length, 0, who);
  assert.ok(KB.linksOf(d, PD as never, DOC, NOW).used.some((u) => u.kind === 'team' && (u as { id: number }).id === id), '「用在」里两块的场次都算');
  assert.equal(status(() => tp(LEE, { op: 'planAdd', block: 'sz', ...pl, content: 'x', audience: ['model'] })), 403, '新加坡的负责人在深圳那一块不能排');
  /* 不选也行(选填) */
  const id2 = tp(FW, { op: 'planAdd', block: 'sz', ...pl, content: '后期调色', audience: ['*'] })!.id!;
  assert.deepEqual([sesOf(id2).mods, sesOf(id2).docs], [[], []]);
  /* 模块库和知识库的清单发给页面 */
  assert.ok(view(FW).lib.mods.some((m) => m.ref === 'mod:M4') && view(FW).lib.mods.some((m) => m.ref === 'skill:M1'));
  assert.ok(view(FW).lib.docs.some((x) => x.id === DOC));
});

/* ───────────── ⑪ 数字没变、改名、文案 ───────────── */
test('验收 ⑪:这些操作前后,每个人的关卡状态、级别、KPI 数字完全一样(过关检查通过的模块不在这份里:它不挡关卡)', () => {
  assert.equal(snap(), BEFORE);
});

test('改名:系统汇总的要求里的人名跟着改;文案中英两套', () => {
  const before = d.prepare('SELECT people, content FROM tp_requests WHERE id = ?').get(R4) as { people: string; content: string };
  TP.rename069(d, 'Cal', 'Calvin');
  const after = d.prepare('SELECT people, content FROM tp_requests WHERE id = ?').get(R4) as { people: string; content: string };
  assert.deepEqual(JSON.parse(after.people), ['Ann', 'Ben', 'Calvin', 'Dee']);
  assert.match(after.content, /Calvin/);
  TP.rename069(d, 'Calvin', 'Cal');
  assert.deepEqual(d.prepare('SELECT people, content FROM tp_requests WHERE id = ?').get(R4), before);
  assert.ok(MSGS.length >= 8);
  for (const m of new Set(MSGS)) two(m);
});

/* ───────────── ⑫ 回退 ───────────── */
test('验收 ⑫(回退):先报告;--apply 去掉 5 个字段,要求、计划、反馈一行不删;系统汇总的要求变成普通的一条;再升级正常', () => {
  const o = new Database(':memory:');
  d.exec('SELECT 1');
  /* 把现在的 4 张表和设置抄到一份单独的库里跑回退(不动这一份测试库) */
  for (const t of ['tp_requests', 'tp_plans', 'tp_feedback', 'tp_briefings', 'app_settings']) {
    o.exec((d.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(t) as { sql: string }).sql);
    const rows = d.prepare(`SELECT * FROM ${t}`).all() as Record<string, unknown>[];
    for (const r of rows) { const ks = Object.keys(r); o.prepare(`INSERT INTO ${t} (${ks.map((k) => `"${k}"`).join(', ')}) VALUES (${ks.map(() => '?').join(', ')})`).run(...ks.map((k) => r[k])); }
  }
  const old = 'id, block, by, content, at, status, reply, replied_by, replied_at, plan_id';
  const oldP = 'id, block, month, week, content, audience, note, status, done_at, attended, request_id, by, at, deleted_at';
  const keep = () => JSON.stringify([o.prepare(`SELECT ${old} FROM tp_requests`).all(), o.prepare(`SELECT ${oldP} FROM tp_plans`).all(), o.prepare('SELECT * FROM tp_feedback').all()]);
  const before = keep();
  const dry = TP.rollback099(o, false);
  assert.deepEqual(dry.reqCols, ['auto', 'mods', 'people']);
  assert.deepEqual(dry.planCols, ['mods', 'docs']);
  assert.ok(dry.autoReqs >= 5 && dry.planMods >= 3 && dry.planDocs >= 2);
  assert.equal(dry.autoMin, 3);
  assert.equal(keep(), before, '不带 --apply 什么都不改');
  assert.ok((o.prepare('PRAGMA table_info(tp_requests)').all() as { name: string }[]).some((c) => c.name === 'auto'));
  TP.rollback099(o, true);
  const cols = (t: string) => (o.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((r) => r.name);
  assert.deepEqual(cols('tp_requests'), old.split(', '));
  assert.deepEqual(cols('tp_plans'), oldP.split(', '));
  assert.equal(keep(), before, '原有字段的内容一个字没变:系统汇总的要求还在,谁提的 =「系统汇总」');
  assert.ok((o.prepare("SELECT COUNT(*) n FROM tp_requests WHERE by = '系统汇总'").get() as { n: number }).n >= 5);
  assert.equal('autoMin' in JSON.parse((o.prepare("SELECT value FROM app_settings WHERE key = 'rules069'").get() as { value: string }).value), false);
  assert.deepEqual(TP.rollback099(o, false), { reqCols: [], planCols: [], autoReqs: 0, reqMods: 0, planMods: 0, planDocs: 0, autoMin: null }, '再跑一次:没有要回退的');
  /* 再升级:字段回来,老的行都是默认值 */
  TP.ensure069(o);
  assert.equal(TP.loadTp(o).requests.filter((r) => r.auto).length, 0);
  assert.equal(keep(), before);
  o.close();
});
