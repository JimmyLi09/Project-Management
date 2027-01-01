/* REQ-108 ·「PM 的内容,工程师要不要做」勾选表 + 工程师版成长档案。
   验收(文档 §3)里能在接口这一层测的,逐条:
   ① 勾选表 24 项、出厂只开「关 1 · SOP 基础认知」「M0」;带教人、工程师本人拿不到这张表,改它 → 403;
   ② Eric 的路径里有这 2 项,状态「还没做」;不做不影响关 E1 和转正(工程师路径一个字不变);
   ③ PD 勾「M6 供应商与交付」→ Eric 和每个工程师都多了 M6;PM 线的人不受影响;去掉 → 消失;通过过的记录还在,再勾上算数;
   ④ 勾「管理行为五项评分」→ 工程师进「本季度还没打管理行为分的人」;去掉 → 不在了,已打的分保留;
   ⑤ 勾「管理案例题」→ 之后定级的工程师关 E0 多一步(PD / BD 可以写原因跳过);已经定完级的不受影响;
   ⑥ – ⑨ 成长档案:工程师版(没有 KPI、两块按勾选出现);带教人能看、别的 PM 看不到(403);PM 线的人不变;
   ⑩ 改动记录;⑪「PD / BD 要处理的」里工程师的三行。
   另:关 1 / 业务「了解」用 PM 的同一套做法做完 → 记在 PM 原来的表里;PM 的出关考核、技能模块、每周带教、团队培训名单;改名;回退。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-108-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const DB = await import('../../server/db.ts');
const { getDb, createUser, renameUser } = DB as unknown as { getDb: () => Database.Database; createUser: (u: string, p: string, n: string, r: string) => unknown; renameUser?: (o: string, n: string) => unknown };
const { TrainError, act, bundle, saveQuizAs } = await import('../../server/train062.ts');
const { viewOf, pmViewOf, getQuiz, getConfig, mapDocId062, markRead } = await import('../../server/trainStore.ts');
const { ProfileError, profileFor } = await import('../../server/profile096.ts');
const { coachees } = await import('../../server/coach080.ts');
const { pmPeople } = await import('../../server/teamTrain.ts');
const { planSrc } = await import('../../server/plan092.ts');
const { engViewOf } = await import('../../server/path107.ts');
const { engLevelsOf } = await import('../../server/eng106.ts');
const S = await import('../../server/picks108.ts');
const { TABLES_108, ensure108, pickFlag, pickLog, picksOf, rename108, rollback108 } = S;
const L = await import('../picks108.ts');
const { E0_EXTRA, PICKS_KEY, PICK_GROUPS, normPicks, pickItems, pickRows, picksOn, setPick } = L;
const { defaultConfig, pickedStages } = await import('../train.ts');
const { pdTodos } = await import('../profile096.ts');

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('总监 PD', 'director' as const), BD = U('BD', 'bd' as const);
const JM = U('JM', 'pm' as const);           // Senior Project Manager;带 Alice、Dylan、Kevin
const SKYE = U('Skye', 'pm' as const);       // Project Manager;谁也不带
const ALICE = U('Alice', 'pm' as const);     // PM 线的新人,带教人 JM
const DYLAN = U('Dylan', 'pm' as const);     // 账号角色 PM、没选职位级别、带教人 JM、新人期 2026-12-01
const ERIC = U('Eric', 'member' as const);   // 成员、Engineer、带教人 PD、新人期 2026-12-24
const KEVIN = U('Kevin', 'member' as const); // 成员、Junior Engineer、带教人 JM、新人期 2026-12-20
for (const u of [PD, BD, JM, SKYE, ALICE, DYLAN, ERIC, KEVIN]) createUser(`t108_${u.name.replace(/[^a-z]/gi, '').toLowerCase() || 'pd'}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = new Date('2026-12-31T10:00:00').getTime();
const errStatus = (e: unknown) => (e instanceof TrainError || e instanceof ProfileError ? e.status : 500);
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { const s = errStatus(e); if (s === 500) console.error(e); return s; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
let clock = NOW;
const run = (me: Who, b: Record<string, unknown>) => act(me as never, b, (clock += 1000));
const ok = (me: Who, b: Record<string, unknown>, why = '') => assert.equal(status(() => run(me, b)), 200, `${me.name} ${String(b.op)} ${why}`);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const count = (t: string, where = '', ...a: unknown[]) => (d.prepare(`SELECT COUNT(*) AS n FROM ${t} ${where}`).get(...a) as { n: number }).n;
type B = ReturnType<typeof bundle>;
const bun = (me: Who): B => bundle(me as never, clock);
const view = (n: string) => viewOf(d, n, clock);
const rows = (n: string) => (view(n).picks?.rows || []).map((r) => [r.key, r.state]);
const set = (key: string, on: boolean, me: Who = PD) => ok(me, { op: 'pickSet', key, on }, key);
const Q = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, kind: 'single', q: `第 ${i + 1} 题 | Question ${i + 1}`, options: [{ key: 'A', text: '对 | Right' }, { key: 'B', text: '错 | Wrong' }], answer: ['A'] }));
const fill = (key: string, n: number) => saveQuizAs(PD as never, key, { questions: Q(n) }, clock);
const allRight = (key: string) => Object.fromEntries(getQuiz(d, key).questions.map((q) => [q.id, ['A']]));
const engPath = (n: string) => JSON.stringify(engViewOf(d, n));
/* PM 线的人:页面数据前后要一模一样 */
const pmPerson = (n: string) => JSON.stringify([viewOf(d, n, NOW), pmViewOf(d, n, NOW)]);

/* ───────────── 纯计算 ───────────── */
test('纯计算 · 附录 E:24 项、6 组、出厂只开 2 项;每一项的名字和「勾上以后」逐字', () => {
  const md = fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/requirements/_附录-1231-工程师内容.md'), 'utf8');
  const sec = md.slice(md.indexOf('## E.'));
  const raw = [...sec.matchAll(/^\| (.+?) \| (.+?) \| (\*\*开\*\*|关) \| (.+?) \|$/gm)].map((m) => ({ group: m[1], item: m[2], def: m[3] !== '关', eff: m[4] }));
  assert.equal(raw.length, 24, '附录 E 是 24 行');
  let g = '', e = '';
  const doc = raw.map((r) => {
    g = r.group === '〃' ? g : r.group;
    const tip = /\(页面上提示:(.+)\)$/.exec(r.eff);
    const eff = r.eff.replace(/\(页面上提示:.+\)$/, '');
    e = eff === '〃' ? e : eff;
    return { group: g, item: r.item, def: r.def, eff: e, tip: tip ? tip[1] : '' };
  });
  const items = pickItems(defaultConfig());
  assert.equal(items.length, 24);
  assert.deepEqual(PICK_GROUPS.map((x) => x.zh), [...new Set(doc.map((x) => x.group))], '6 组,顺序同附录');
  for (const [i, it] of items.entries()) {
    const r = doc[i];
    assert.equal(PICK_GROUPS.find((x) => x.key === it.group)!.zh, r.group, it.key);
    assert.equal(it.zh, r.item, `第 ${i + 1} 项的名字`);
    assert.equal(it.def, r.def, `${it.zh} 的出厂值`);
    assert.equal(it.effZh, r.eff, `${it.zh} 的「勾上以后」`);
    if (r.tip) assert.equal(it.tipZh, r.tip);
    for (const x of [it.en, it.effEn, it.tipEn || 'x']) { assert.doesNotMatch(x, CJK, it.key); assert.match(x, /[A-Za-z]/); assert.doesNotMatch(x, /\b(he|she|his|her|him)\b/i); }
  }
  assert.deepEqual(items.filter((x) => x.def).map((x) => x.key), ['s1', 'mod.M0'], '出厂只开这两项');
  assert.equal(new Set(items.map((x) => x.key)).size, 24, 'key 不重复');
  for (const x of PICK_GROUPS) assert.doesNotMatch(x.en, CJK);
});

test('纯计算 · 只存和出厂不一样的;改回出厂 = 拿掉;模块库加一个模块 → 多一行(默认关),删掉 → 少一行', () => {
  const cfg = defaultConfig();
  const items = pickItems(cfg);
  const it = (k: string) => items.find((x) => x.key === k)!;
  assert.deepEqual(normPicks({ 'mod.M6': true, s1: true, 'mod.M0': false, behav: 'yes', nope: true }, items), { 'mod.M6': true, 'mod.M0': false }, '和出厂一样的、不认识的、不是开关的都不留');
  assert.deepEqual(normPicks(null, items), {});
  assert.deepEqual(normPicks([true], items), {});
  let st = setPick({}, it('mod.M6'), true);
  assert.deepEqual(st, { 'mod.M6': true });
  st = setPick(st, it('s1'), false);
  assert.deepEqual([...picksOn(st, items)].sort(), ['mod.M0', 'mod.M6']);
  st = setPick(setPick(st, it('mod.M6'), false), it('s1'), true);
  assert.deepEqual(st, {}, '都改回出厂 = 空的(库里不留这一行)');
  const more = pickItems({ ...cfg, mods: [...cfg.mods, { ...cfg.mods[0], id: 'M9', zh: '新模块', en: 'New module' }] });
  assert.equal(more.length, 25);
  assert.deepEqual([more.find((x) => x.key === 'mod.M9')!.def, more.find((x) => x.key === 'mod.M9')!.group, more.find((x) => x.key === 'mod.M9')!.zh], [false, 'mod', 'M9 新模块']);
  assert.equal(pickItems({ ...cfg, mods: cfg.mods.filter((m) => m.id !== 'M8') }).length, 23);
  /* 存着的勾,对应的模块后来删了 → 读出来就没有这一项 */
  assert.deepEqual(normPicks({ 'mod.M8': true }, pickItems({ ...cfg, mods: cfg.mods.filter((m) => m.id !== 'M8') })), {});
  /* 勾了的 PM 的关:不看前一关、没有「建议第 N 天」 */
  const data = { user: 'X', mentor: '', noviceStart: NOW - 30 * 86400000, marks: {}, reads: {}, assess: [], passes: {}, levels: {}, tracks: [], placement: null } as never;
  const sg = pickedStages(cfg, data, {} as never, {}, null, NOW, undefined, ['s1', 'led.s2', 'nope.s2', 'led.s3']);
  assert.deepEqual(sg.map((x) => [x.key, x.status, x.due, x.overdueDays, x.unlocked]), [['s1', 'open', null, 0, true], ['led.s2', 'open', null, 0, true]], '只认关 1 和业务的「了解」;开着、没有建议日期、不算超期');
  assert.deepEqual(pickRows(items, new Set(['s1', 'behav', 'place.case']), { stages: sg }, { probe: null, case: null }).map((r) => [r.key, r.state]), [['s1', 'todo'], ['behav', 'on']], '定完级的人没有案例题这一步');
});

/* ───────────── 准备 ───────────── */
let aliceBefore = '';
test('准备 · Eric(Engineer,带教人 PD,新人期 12-24)、Kevin(Junior Engineer,带教人 JM)、Dylan(没选级别,带教人 JM)、Alice(PM 线新人)', () => {
  for (const [who, l] of [['JM', 'senior'], ['Skye', 'pm']] as const) ok(PD, { op: 'setPmLevel', user: who, level: l });
  for (const [who, m] of [['Alice', 'JM'], ['Dylan', 'JM']] as const) ok(BD, { op: 'setMentor', user: who, mentor: m });
  ok(PD, { op: 'startNovice', user: 'Alice', start: '2026-12-10' });
  ok(PD, { op: 'startNovice', user: 'Dylan', start: '2026-12-01' });
  ok(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: PD.name, novice: false, confirm: true });
  ok(PD, { op: 'startNovice', user: 'Eric', start: '2026-12-24' });
  ok(PD, { op: 'addPerson', user: 'Kevin', level: 'jr_engineer', mentor: 'JM', novice: false, confirm: true });
  ok(PD, { op: 'startNovice', user: 'Kevin', start: '2026-12-20' });
  ok(ALICE, { op: 'mark', key: 's0.self', done: true, answers: { model: 'done' } });
  /* 题库先放好(关 1 的 SOP 基础测验、LED 的关 2 小测验):PM 和工程师用的是同一份 */
  fill('s1.quiz', 5); fill('led.s2.quiz', 4);
  aliceBefore = pmPerson('Alice');
  assert.equal(count('ep_pick_log'), 0);
  assert.equal(count('tr_config', 'WHERE key = ?', PICKS_KEY), 0, '没改过 = 库里没有这一行');
});

/* ───────────── 验收 ① ───────────── */
test('验收 ① · 勾选表 24 项、出厂只开两项;只有 PD / BD 拿得到、改得了(带教人、工程师本人、别的 PM → 403,大包里也没有)', () => {
  for (const u of [PD, BD]) {
    const t = bun(u).picks!;
    assert.equal(t.items.length, 24, u.name);
    assert.deepEqual(t.items.filter((x) => x.on).map((x) => x.zh), ['关 1 · SOP 基础认知:流程地图、交接会议怎么开、基础测验', 'M0 五问汇报 + 四问授权']);
    assert.deepEqual([t.nOn, t.engineers, t.log.length], [2, 2, 0], '对 2 位工程师生效(Eric、Kevin);还没有改动记录');
    assert.equal(t.items.find((x) => x.key === 'mod.M6')!.tipZh, '和工程师的「供应商」职责有关,可以考虑勾');
  }
  for (const u of [JM, SKYE, ALICE, ERIC, KEVIN, DYLAN]) {
    assert.equal(bun(u).picks, null, `${u.name} 的大包里没有勾选表`);
    assert.equal(status(() => run(u, { op: 'pickSet', key: 'mod.M6', on: true })), 403, `${u.name} 改勾选表 → 403`);
    assert.equal(status(() => run(u, { op: 'pickReset' })), 403, `${u.name} 恢复出厂 → 403`);
  }
  two(msg(() => run(JM, { op: 'pickSet', key: 'mod.M6', on: true })));
  assert.equal(status(() => run(PD, { op: 'pickSet', key: 'nope', on: true })), 400);
  assert.equal(status(() => run(PD, { op: 'pickSet', key: 'mod.M6' })), 400, '没说开还是关');
  two(msg(() => run(PD, { op: 'pickSet', key: 'nope', on: true })));
  two(msg(() => run(PD, { op: 'pickSet', key: 'mod.M6' })));
  assert.equal(count('ep_pick_log'), 0, '被拒绝的都没有留下记录');
});

/* ───────────── 验收 ② ───────────── */
let ericPath = '';
test('验收 ② · Eric 的路径里有这 2 项,状态「还没做」;不做不影响工程师自己的关卡;PM 线的人没有这一块', () => {
  assert.deepEqual(rows('Eric'), [['s1', 'todo'], ['mod.M0', 'todo']]);
  assert.deepEqual(rows('Kevin'), [['s1', 'todo'], ['mod.M0', 'todo']], '每个工程师都一样');
  const v = view('Eric');
  assert.deepEqual(v.stages.map((s) => [s.key, s.status, s.due, s.overdueDays]), [['s1', 'open', null, 0]], '关 1 开着(不用先过 PM 的关 0)、没有建议日期');
  assert.deepEqual(v.stages[0].steps.map((s) => s.def.zh), getConfig(d).main.find((s) => s.id === 's1')!.steps.map((s) => s.zh), '步骤和 PM 的关 1 一样');
  const m0 = v.exit!.mods.find((m) => m.id === 'M0')!;
  assert.deepEqual([m0.on, m0.picked, m0.required, m0.state], [true, true, false, 'todo']);
  assert.deepEqual(v.exit!.mods.filter((m) => m.on).map((m) => m.id), ['M0'], 'M3 / M5 / M7(PM 新人必修的)没勾就不给工程师');
  assert.deepEqual([v.line, v.exit!.unlocked, v.exit!.allPassed, v.exit!.checks.length], ['eng', false, false, 0]);
  /* 本人、带教人的大包:mine 还是空的(页面走工程师路径),自己那一份在 profile.more 里 */
  const b = bun(ERIC);
  assert.equal(b.mine, null);
  assert.deepEqual(b.profile.more.find((x) => x.user === 'Eric')!.picks!.rows.map((r) => r.zh), ['关 1 · SOP 基础认知:流程地图、交接会议怎么开、基础测验', 'M0 五问汇报 + 四问授权']);
  assert.deepEqual(bun(PD).people.find((x) => x.user === 'Eric')!.picks!.rows.map((r) => r.state), ['todo', 'todo']);
  /* 不挡:两项都没做,工程师路径和一项都不勾时一模一样;超期名单里没有这两项 */
  ericPath = engPath('Eric');
  assert.equal(bun(PD).overdue.some((x) => x.user === 'Eric'), false);
  set('s1', false); set('mod.M0', false);
  assert.deepEqual(rows('Eric'), []);
  assert.deepEqual([view('Eric').stages.length, view('Eric').exit!.mods.filter((m) => m.on).length], [0, 0]);
  assert.equal(engPath('Eric'), ericPath, '勾不勾,工程师自己的关卡一个字不变');
  set('s1', true); set('mod.M0', true);
  assert.equal(count('tr_config', 'WHERE key = ?', PICKS_KEY), 0, '改回出厂 = 库里没有这一行');
  assert.equal(count('ep_pick_log'), 4, '4 次改动各记一行');
  /* PM 线的人、没选职位级别的人:没有这一块,数据一个字没变 */
  for (const n of ['Alice', 'Dylan', 'JM']) assert.equal(view(n).picks, undefined, n);
  assert.equal(pmPerson('Alice'), aliceBefore);
});

/* ───────────── 验收 ③ ───────────── */
test('验收 ③ · 勾「M6 供应商与交付」→ 每个工程师都多了 M6;PM 线不变;去掉 → 消失;通过过的记录还在,再勾上算数', () => {
  set('mod.M6', true);
  for (const n of ['Eric', 'Kevin']) assert.deepEqual(rows(n), [['s1', 'todo'], ['mod.M0', 'todo'], ['mod.M6', 'todo']], n);
  assert.equal(pmPerson('Alice'), aliceBefore, 'PM 线的人不受影响');
  assert.equal(view('Alice').exit!.mods.find((m) => m.id === 'M6')!.on, false);
  /* 过关检查同 PM:本人「做完了,请检查」→ 进带教人的待我评估 → 带教人写依据、过关 */
  ok(ERIC, { op: 'modAsk', mod: 'M6', note: '供应商对比表' });
  assert.ok(bun(PD).queue.some((q) => q.user === 'Eric' && q.kind === 'mod'), '进带教人(PD)的「待我评估」');
  assert.deepEqual(rows('Eric')[2], ['mod.M6', 'doing']);
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Eric', mod: 'M6', result: 'pass', basis: '看过了' })), 403, 'JM 不是 Eric 的带教人');
  ok(PD, { op: 'modCheck', user: 'Eric', mod: 'M6', result: 'pass', basis: '对比表做得清楚' });
  assert.deepEqual(rows('Eric')[2], ['mod.M6', 'passed']);
  /* 勾选表开给大家的模块,不能在某个人那里单独取消 */
  assert.equal(status(() => run(JM, { op: 'modClose', user: 'Kevin', mod: 'M6' })), 400);
  two(msg(() => run(JM, { op: 'modClose', user: 'Kevin', mod: 'M6' })));
  /* 去掉:Kevin(没做)那里没有了;Eric 通过过 → 记录还在(评估记录里看得到),只是不在「PD 另外勾选的」里 */
  set('mod.M6', false);
  assert.deepEqual(rows('Kevin'), [['s1', 'todo'], ['mod.M0', 'todo']]);
  assert.equal(view('Kevin').exit!.mods.find((m) => m.id === 'M6')!.on, false);
  assert.deepEqual(rows('Eric'), [['s1', 'todo'], ['mod.M0', 'todo']]);
  const m6 = view('Eric').exit!.mods.find((m) => m.id === 'M6')!;
  assert.deepEqual([m6.state, m6.history.length, m6.picked], ['passed', 2, undefined], '通过的记录一条没少');
  assert.equal(count('tr_mod_check', "WHERE user = 'Eric' AND mod = 'M6'"), 2);
  /* 「消失」:通过过的也不再列在他的管理模块里(on = false),只留在评估记录里;待我评估里也不会再有 */
  assert.equal(m6.on, false, '去掉以后不再显示');
  assert.deepEqual(bun(ERIC).myMods.map((m) => m.id), ['M0']);
  /* 只想给某一个人加:REQ-091 的「开模块」—— 只有他有,不是勾选表开的;还没开始做可以取消 */
  ok(PD, { op: 'modOpen', user: 'Kevin', mod: 'M3' });
  assert.deepEqual(bun(KEVIN).myMods.map((m) => [m.id, !!m.picked, !!m.opened]), [['M0', true, false], ['M3', false, true]]);
  assert.equal(view('Eric').exit!.mods.find((m) => m.id === 'M3')!.on, false, '别的工程师没有');
  ok(PD, { op: 'modClose', user: 'Kevin', mod: 'M3' });
  assert.deepEqual(bun(KEVIN).myMods.map((m) => m.id), ['M0']);
  set('mod.M6', true);
  assert.deepEqual(rows('Eric')[2], ['mod.M6', 'passed'], '再勾上:之前做过的算数');
  set('mod.M6', false);
});

/* ───────────── 关 1、业务「了解」:和 PM 做的时候是同一套 ───────────── */
test('关 1 · 工程师照 PM 的做法做完(带教人签核、同一份测验、同一个评分表)→ 记在 PM 原来的表里;不动工程师的矩阵;去掉再勾上算数', () => {
  const before = engPath('Eric');
  assert.equal(status(() => run(JM, { op: 'signTask', user: 'Eric', key: 's1.meet' })), 403, '不是带教人');
  ok(PD, { op: 'signTask', user: 'Eric', key: 's1.meet', comment: '纪要写得清楚' });
  /* 读 SOP Map:要先打开过那篇文档才能勾(同 PM) */
  assert.equal(status(() => run(ERIC, { op: 'mark', key: 's1.map', done: true })), 400, '没打开过文档:勾不了');
  markRead(d, 'Eric', mapDocId062(d)!, clock);
  ok(ERIC, { op: 'mark', key: 's1.map', done: true });
  const r = run(ERIC, { op: 'quiz', key: 's1.quiz', answers: allRight('s1.quiz') }) as { result: { passed: boolean; score: number } };
  assert.deepEqual([r.result.passed, r.result.score], [true, 100]);
  assert.deepEqual(rows('Eric')[0], ['s1', 'doing']);
  ok(ERIC, { op: 'book', key: 's1.talk' });
  const q = bun(PD).queue.find((x) => x.user === 'Eric' && x.kind === 'present');
  assert.ok(q, '约的讲解进带教人的「待我评估」(和 PM 的同一个队列)');
  assert.equal(bun(JM).queue.some((x) => x.user === 'Eric'), false);
  ok(PD, { op: 'score', id: q!.id, scores: [4, 4, 4, 4].map((s) => ({ s, c: '' })), comment: '可以' });
  assert.deepEqual(rows('Eric')[0], ['s1', 'passed']);
  assert.equal(count('tr_passes', "WHERE user = 'Eric' AND key = 's1'"), 1, '过关记在 PM 的过关表里');
  assert.equal(engPath('Eric'), before, '工程师自己的路径没有变');
  assert.equal(view('Eric').exit!.status, 'novice', '没有因此转正');
  set('s1', false);
  assert.deepEqual([view('Eric').stages.length, count('tr_passes', "WHERE user = 'Eric' AND key = 's1'"), count('tr_assess', "WHERE user = 'Eric'")], [0, 1, 3], '去掉:不显示了,记录一条没删');
  assert.ok(profileFor(d, PD as never, 'Eric', clock).pmHistory!.stages.some((s) => s.key === 's1' && s.status === 'passed'), '成长档案的「PM 路径上的历史记录」里看得到');
  set('s1', true);
  assert.deepEqual(rows('Eric')[0], ['s1', 'passed']);
});

test('业务「了解」· 勾「LED · 投影 · MAXHUB(PM 版)」→ 工程师多一关;小测验过了 → 记在他原来的 PM 能力矩阵里(「了解」),工程师矩阵不动', () => {
  set('biz.led', true);
  const sg = view('Kevin').stages.find((s) => s.key === 'led.s2')!;
  assert.deepEqual([sg.status, sg.due, sg.track], ['open', null, 'led']);
  assert.deepEqual(rows('Kevin').map((x) => x[0]), ['s1', 'biz.led', 'mod.M0'], '顺序同勾选表');
  const eng = JSON.stringify(engLevelsOf(d, 'Kevin'));
  for (const st of sg.steps.filter((x) => x.def.kind === 'task')) ok(JM, { op: 'signTask', user: 'Kevin', key: st.key });
  const r = run(KEVIN, { op: 'quiz', key: 'led.s2.quiz', answers: allRight('led.s2.quiz') }) as { result: { passed: boolean } };
  assert.equal(r.result.passed, true);
  assert.deepEqual(rows('Kevin')[1], ['biz.led', 'passed']);
  assert.equal(view('Kevin').levels.led, 1, 'PM 能力矩阵里 LED「了解」');
  assert.equal(JSON.stringify(engLevelsOf(d, 'Kevin')), eng, '工程师能力矩阵没有动');
  assert.equal(pmPerson('Alice'), aliceBefore);
  set('biz.led', false);
  assert.equal(view('Kevin').levels.led, 1, '去掉勾:级别留着');
});

/* ───────────── 验收 ④ ───────────── */
test('验收 ④ · 勾「管理行为五项评分」→ 工程师进「本季度还没打管理行为分的人」;去掉 → 不在了,已打的分保留', () => {
  const due = () => bun(PD).fix.behav.due.map((x) => x.user).sort();
  assert.deepEqual(due().filter((n) => ['Eric', 'Kevin'].includes(n)), [], '没勾:工程师不在名单里');
  assert.equal(status(() => run(PD, { op: 'behavScore', user: 'Eric', scores: [4, 4, 4, 4, 4] })), 403);
  assert.equal(profileFor(d, PD as never, 'Eric', clock).engPicks!.behav, false);
  set('behav', true);
  assert.deepEqual(due().filter((n) => ['Eric', 'Kevin'].includes(n)), ['Eric', 'Kevin'], '新人期里的工程师也算(不用等 PM 的关 3-2)');
  assert.ok(bun(PD).fix.behav.can.includes('Eric'));
  /* 名单里工程师标「工程师线」(不写 PM 的「新人 · 关 3-2」);PM 线的人没有这个标记 */
  assert.deepEqual(bun(PD).fix.behav.due.filter((x) => x.eng).map((x) => x.user).sort(), ['Eric', 'Kevin']);
  assert.equal(profileFor(d, PD as never, 'Eric', clock).engPicks!.behav, true, '档案里多了「管理行为」这一块');
  ok(PD, { op: 'behavScore', user: 'Eric', scores: [4, 4, 4, 4, 4], comment: '汇报清楚' });
  assert.deepEqual(due().filter((n) => ['Eric', 'Kevin'].includes(n)), ['Kevin']);
  assert.deepEqual(rows('Eric').find((x) => x[0] === 'behav'), ['behav', 'on']);
  set('behav', false);
  assert.deepEqual(due().filter((n) => ['Eric', 'Kevin'].includes(n)), []);
  assert.equal(status(() => run(PD, { op: 'behavScore', user: 'Kevin', scores: [4, 4, 4, 4, 4] })), 403, '去掉以后不能再打');
  assert.equal(count('tr_behav', "WHERE user = 'Eric'"), 1, '已经打的分还在');
  assert.equal((bun(PD).fix.behav.people.Eric || []).length, 1, '照常显示');
  assert.equal(pmPerson('Alice'), aliceBefore);
});

/* ───────────── 验收 ⑤ ───────────── */
test('验收 ⑤ · 勾「管理案例题」「SOP 基础摸底测验」→ 之后定级的工程师关 E0 多这两步(PD / BD 可以写原因跳过);已经定完级的不受影响', () => {
  const place = (me: Who, who: string) => run(me, { op: 'engPlace', user: who, level: 'jr_engineer', dirs: ['led', 'ctrl'], weeks: 8 });
  /* Eric 先定级(这时候两项都没勾) */
  ok(ERIC, { op: 'engSelf', levels: { led: 2, prj: 0, tv: 0, ctrl: 1 } });
  ok(PD, { op: 'engSign', user: 'Eric', key: 'e0.talk', comment: '面谈过了' });
  ok(PD, { op: 'engSkip', user: 'Eric', key: 'e0.test', reason: '题库还没建' });
  assert.equal(bun(ERIC).place.mine.length, 0, '没勾:关 E0 里没有这两步');
  assert.equal(status(() => place(PD, 'Eric')), 200);
  set('place.case', true); set('place.probe', true);
  assert.deepEqual(view('Eric').picks!.e0, { probe: null, case: null }, '已经定完级的 Eric 不受影响');
  assert.equal(bun(ERIC).place.mine.length, 0);
  assert.equal(rows('Eric').some((x) => x[0].startsWith('place.')), false);
  /* Kevin 还没定级:多两步 */
  assert.deepEqual(view('Kevin').picks!.e0, { probe: 'todo', case: 'todo' });
  const mine = bun(KEVIN).place.mine;
  assert.deepEqual(mine.map((x) => [x.kind, x.status, x.steps.probe, x.steps.case, x.steps.self, x.steps.talk]), [['eng', 'open', 'todo', 'todo', 'na', 'na']]);
  assert.deepEqual(bun(JM).place.rows.filter((x) => x.user === 'Kevin').map((x) => x.kind), ['eng'], '带教人看得到;不是 PM 的入职定级(kind 不是 entry)');
  assert.equal(bun(SKYE).place.rows.some((x) => x.user === 'Kevin'), false);
  ok(KEVIN, { op: 'engSelf', levels: { led: 1, prj: 0, tv: 0, ctrl: 0 } });
  ok(JM, { op: 'engSign', user: 'Kevin', key: 'e0.talk' });
  ok(PD, { op: 'engSkip', user: 'Kevin', key: 'e0.test', reason: '题库还没建' });
  assert.equal(status(() => place(JM, 'Kevin')), 409, '两步都没做:填不了定级结果');
  const m = msg(() => place(JM, 'Kevin'));
  two(m);
  assert.ok(m.includes(E0_EXTRA.probe.zh) && m.includes(E0_EXTRA.case.zh) && m.includes(E0_EXTRA.case.en), m);
  /* 摸底测验:同一份题库(关 1 的 SOP 基础测验),只记分 */
  const pr = run(KEVIN, { op: 'probe', answers: { q1: ['A'], q2: ['B'] } }) as { result: { score: number; total: number } };
  assert.equal(pr.result.total, 5);
  assert.equal(view('Kevin').picks!.e0.probe, 'done');
  /* 案例题:带教人不能跳过(403),PD 要写原因 */
  assert.equal(status(() => run(JM, { op: 'placeSkip', user: 'Kevin', step: 'case', reason: '先不做' })), 403);
  assert.equal(status(() => run(PD, { op: 'placeSkip', user: 'Kevin', step: 'case', reason: '' })), 400);
  assert.equal(status(() => place(JM, 'Kevin')), 409, '还差案例题');
  assert.ok(!msg(() => place(JM, 'Kevin')).includes(E0_EXTRA.probe.zh));
  /* 做:抽题 → 提交 → 带教人打分 → 可以填定级结果 */
  const cs = run(KEVIN, { op: 'caseStart' }) as { result: { id: number } };
  ok(KEVIN, { op: 'caseSubmit', id: cs.result.id, answers: ['发生了什么', '影响', '已经做的', '选项', '建议'] });
  assert.equal(view('Kevin').picks!.e0.case, 'doing');
  assert.ok(bun(JM).queue.some((x) => x.user === 'Kevin' && x.kind === 'mcase' && x.key === 'e0.case'), '进带教人的「待我评估」');
  assert.equal(status(() => place(JM, 'Kevin')), 409, '交了还没打分');
  ok(JM, { op: 'caseScore', id: cs.result.id, scores: [2, 2, 1, 2, 2], comment: '清楚' });
  assert.deepEqual(rows('Kevin').filter((x) => x[0].startsWith('place.')), [['place.probe', 'passed'], ['place.case', 'passed']]);
  assert.equal(status(() => place(JM, 'Kevin')), 200, '两步都做完:可以填了');
  assert.deepEqual(bun(KEVIN).place.mine.map((x) => [x.kind, x.status]), [['eng', 'done']], '定完级就关上;做过的照样看得到');
  /* 去掉勾:做过的记录还在 */
  set('place.case', false); set('place.probe', false);
  assert.deepEqual([count('tr_probe', "WHERE user = 'Kevin'"), count('tr_case_ans', "WHERE user = 'Kevin'")], [1, 1]);
  /* 去掉:记录一条不删,但关 E0 里不再显示这两步(评估记录里看得到);重新勾上,以前做过的直接算数 */
  assert.deepEqual(view('Kevin').picks!.e0, { probe: null, case: null });
  assert.equal((bun(PD).place?.rows || []).some((x) => x.kind === 'eng' && x.user === 'Kevin'), false);
  set('place.case', true); set('place.probe', true);
  assert.deepEqual(view('Kevin').picks!.e0, { probe: 'done', case: 'done' });
  set('place.case', false); set('place.probe', false);
  assert.equal(pmPerson('Alice') === aliceBefore, true, 'PM 线的人不变');
});

/* ───────────── 其余几项 ───────────── */
test('PM 的出关考核 · 勾了:新人期里的工程师三项开出来(不看 PM 的前置条件);三项不算进转正(不会自动转正);去掉 → 收回', () => {
  const x0 = view('Eric').exit!;
  assert.deepEqual([x0.unlocked, x0.exam.state, x0.caseItem.state, x0.retro.state], [false, 'locked', 'locked', 'locked']);
  assert.equal(status(() => run(ERIC, { op: 'exitBook', item: 'case' })), 409, '没勾:约不了');
  set('exit', true);
  const x = view('Eric').exit!;
  assert.deepEqual([x.unlocked, x.caseItem.state, x.retro.state, x.allPassed, x.checks.length], [true, 'todo', 'todo', false, 0]);
  assert.deepEqual(rows('Eric').find((r) => r[0] === 'exit'), ['exit', 'todo']);
  assert.equal(status(() => run(ERIC, { op: 'exitBook', item: 'case' })), 200, '勾了:可以约案例演练');
  assert.ok(bun(PD).exitQueue.some((q) => q.user === 'Eric'), '进评审的待打分');
  assert.deepEqual(rows('Eric').find((r) => r[0] === 'exit'), ['exit', 'doing']);
  assert.equal(view('Alice').exit!.unlocked, false, 'PM 线的新人还是看自己的 4 条前置条件');
  set('exit', false);
  assert.equal(bun(PD).exitQueue.some((q) => q.user === 'Eric'), false, '去掉:不再等人打分(约的记录还在)');
  assert.equal(count('tr_assess', "WHERE user = 'Eric' AND key = 'exit.case'"), 1);
  assert.equal(view('Eric').exit!.unlocked, false);
  assert.equal(rows('Eric').some((r) => r[0] === 'exit'), false);
});

test('技能模块、每周带教、团队培训名单 · 出厂都不给工程师;勾了才有;PM 线的人不变', () => {
  const src = (n: string) => planSrc(d, getConfig(d), view(n), []);
  /* 让 Dylan 换到工程师线(账号角色还是 PM) */
  ok(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true });
  assert.equal(view('Dylan').line, 'eng');
  assert.equal(src('Eric').skills.length, 0, '没勾:工程师的个人计划里排不了技能模块');
  assert.equal(src('Alice').skills.length, 7, 'PM 照旧 7 个');
  assert.deepEqual(coachees(d).map((c) => c.name).sort(), ['Alice'], '每周带教名单里只有 PM 线的新人');
  assert.deepEqual(pmPeople(d).sort(), ['Alice', 'JM', 'Skye'], '团队培训名单:工程师线上的人不在(Dylan 的账号角色是 PM 也不在)');
  set('skill', true); set('coach', true); set('team', true);
  assert.equal(src('Eric').skills.length, 7);
  assert.deepEqual(coachees(d).map((c) => c.name).sort(), ['Alice', 'Dylan', 'Eric', 'Kevin'], '新人期里的工程师进每周带教名单');
  assert.deepEqual(pmPeople(d).sort(), ['Alice', 'Dylan', 'Eric', 'JM', 'Kevin', 'Skye']);
  assert.deepEqual([pickFlag(d, 'skill'), pickFlag(d, 'coach'), pickFlag(d, 'team'), pickFlag(d, 'behav')], [true, true, true, false]);
  assert.deepEqual(rows('Eric').filter((r) => ['skill', 'coach', 'team'].includes(r[0])), [['skill', 'on'], ['coach', 'on'], ['team', 'on']]);
  assert.equal(profileFor(d, PD as never, 'Eric', clock).engPicks!.team, true);
  set('skill', false); set('coach', false); set('team', false);
  assert.equal(src('Eric').skills.length, 0);
  assert.deepEqual(pmPeople(d).sort(), ['Alice', 'JM', 'Skye']);
  assert.equal(profileFor(d, PD as never, 'Eric', clock).engPicks!.team, false);
});

/* ───────────── 验收 ⑥ – ⑨ ───────────── */
test('验收 ⑥ – ⑨ · 成长档案:工程师版没有 KPI;带教人打得开自己带的工程师、别的 PM → 403;PM 线的人、没选级别的人照旧', () => {
  const e = profileFor(d, PD as never, 'Eric', clock);
  assert.deepEqual([e.ladder.side, e.kpi, !!e.engPicks], ['eng', null, true], '工程师版:晋级路线只有工程师线,没有 KPI');
  assert.ok(e.ladder.steps.length > 0 && e.ladder.steps.every((s) => /Engineer/.test(s.name)));
  /* ⑦ JM 是 Dylan 的带教人(Dylan 在工程师线上):打得开,能签核;Skye 看不到 */
  const dj = profileFor(d, JM as never, 'Dylan', clock);
  assert.deepEqual([dj.ladder.side, dj.kpi], ['eng', null]);
  assert.ok(bun(JM).people.find((x) => x.user === 'Dylan')!.eng, '带教人拿得到他的工程师路径(能签核)');
  assert.deepEqual(bun(JM).people.find((x) => x.user === 'Dylan')!.picks!.rows.map((r) => r.key), ['s1', 'mod.M0']);
  assert.equal(status(() => profileFor(d, SKYE as never, 'Dylan', clock)), 403);
  assert.equal(status(() => profileFor(d, SKYE as never, 'Eric', clock)), 403);
  assert.equal(bun(SKYE).people.some((x) => x.user === 'Dylan' || x.user === 'Eric'), false);
  assert.equal(status(() => profileFor(d, ERIC as never, 'Eric', clock)), 200, '本人看自己的');
  assert.equal(status(() => profileFor(d, ERIC as never, 'Kevin', clock)), 403);
  /* ⑧ 没选职位级别的人:改回去看一眼 —— 和以前一样(PM 线的样子,没有工程师的东西) */
  ok(PD, { op: 'setPmLevel', user: 'Dylan', level: '', confirm: true });
  const d0 = profileFor(d, PD as never, 'Dylan', clock);
  assert.deepEqual([d0.ladder.side, d0.ladder.state, d0.engPicks, d0.pmHistory], ['pm', 'nolevel', null, null]);
  assert.equal(view('Dylan').picks, undefined);
  assert.ok(view('Dylan').stages.some((s) => s.key === 's0'), '回到 PM 的关卡');
  /* ⑨ Alice(PM 线):档案和大包一个字没变 */
  const a = profileFor(d, JM as never, 'Alice', clock);
  assert.deepEqual([a.ladder.side, a.engPicks, a.pmHistory], ['pm', null, null]);
  assert.ok(profileFor(d, PD as never, 'Alice', clock).kpi, 'PM 线照常有 KPI 这一块');
  assert.equal(pmPerson('Alice'), aliceBefore);
});

/* ───────────── 验收 ⑩ ───────────── */
test('验收 ⑩ · 改动记录:谁、哪天、哪一项、开还是关;没变化的不记;恢复出厂每一项各记一行', () => {
  const n0 = count('ep_pick_log');
  set('mod.M6', true, BD);
  const at = clock;
  set('mod.M6', true, BD);   // 已经是开的:不记
  assert.equal(count('ep_pick_log'), n0 + 1);
  const top = bun(PD).picks!.log[0];
  assert.deepEqual([top.key, top.zh, top.on, top.by, top.at], ['mod.M6', 'M6 供应商与交付', true, 'BD', at]);
  assert.doesNotMatch(top.en, CJK);
  set('s1', false);
  const r = run(PD, { op: 'pickReset' }) as { result: { changed: number } };
  assert.equal(r.result.changed, 2);
  assert.deepEqual(bun(PD).picks!.log.slice(0, 2).map((x) => [x.key, x.on, x.by]).sort(), [['mod.M6', false, PD.name], ['s1', true, PD.name]]);
  assert.deepEqual(bun(BD).picks!.items.filter((x) => x.on).map((x) => x.key), ['s1', 'mod.M0']);
  assert.equal(count('tr_config', 'WHERE key = ?', PICKS_KEY), 0);
  assert.ok(pickLog(d, 500).length === count('ep_pick_log') && bun(PD).picks!.log.length <= 30, '页面上只带最近 30 条');
  /* 模块库停用一个模块:这一行还在、标出来;勾了也不开给新的人 */
  set('mod.M8', true);
  ok(PD, { op: 'modOff', mod: 'M8', off: true });
  const it = bun(PD).picks!.items.find((x) => x.key === 'mod.M8')!;
  assert.ok(it.on && /停用/.test(it.tipZh || ''));
  assert.equal(view('Kevin').exit!.mods.find((m) => m.id === 'M8')!.on, false);
  assert.equal(rows('Kevin').some((x) => x[0] === 'mod.M8'), false);
  ok(PD, { op: 'modOff', mod: 'M8', off: false });
  assert.equal(view('Kevin').exit!.mods.find((m) => m.id === 'M8')!.on, true);
  set('mod.M8', false);
});

/* ───────────── 验收 ⑪ ───────────── */
test('验收 ⑪ ·「PD / BD 要处理的」:等定级的工程师、工程师题库是空的(哪几份)、学习期到了还没转正的工程师;处理完就没有', () => {
  const base = { placing: [], quizEmpty: 0, quizAll: 9, noLevel: [], noMentor: [], drafts: [], teamOpen: 0, behavDue: [], quarter: '2026 Q4' };
  assert.deepEqual(pdTodos(base), []);
  const t = pdTodos({ ...base, engPlacing: ['Eric'], engBanks: [{ zh: '技术摸底', en: 'Placement test' }, { zh: '产品基础 · LED', en: 'Product basics · LED' }], engBankAll: 8, engLate: ['Kevin'] });
  assert.deepEqual(t.map((x) => x.key), ['engplace', 'engbank', 'englate']);
  assert.equal(t[0].zh, '等定级的工程师:Eric');
  assert.match(t[1].zh, /工程师题库还是空的/);
  assert.ok(t[1].zh.includes('技术摸底') && t[1].zh.includes('产品基础 · LED'), '写出是哪几份');
  assert.equal(t[2].zh, '学习期到了还没转正的工程师:Kevin');
  for (const x of t) { assert.doesNotMatch(x.en, CJK); assert.match(x.en, /[A-Za-z]/); }
  assert.deepEqual(t.map((x) => [x.go.name, x.go.sub]), [['profile', 'Eric'], ['training', 'paths'], ['profile', 'Kevin']]);
  assert.match(pdTodos({ ...base, engBanks: Array.from({ length: 8 }, (_, i) => ({ zh: `题库 ${i}`, en: `Bank ${i}` })), engBankAll: 8 })[0].zh, /工程师题库还是空的\(8 份都没有题\)/);
  /* 大包里够算出来:等定级的工程师(Dylan 再放回工程师线、还没定级)、空题库 */
  ok(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true });
  const b = bun(PD);
  assert.deepEqual(b.eng!.queue.filter((q) => q.kind === 'place').map((q) => q.user), ['Dylan']);
  assert.deepEqual([b.eng!.banks.length, b.eng!.banks.filter((x) => x.n === 0).length], [6, 6], '工程师题库 6 份(技术摸底、4 个方向、转正笔试)都还是空的');
});

/* ───────────── 工程师版的「评估记录」 ───────────── */
test('成长档案 · 工程师版的「评估记录」:工程师关卡的签核、测验、级别变化;勾选的 PM 内容的评估(取消勾选以后做过的照样列,标出来);PM 线的人没有这一份', () => {
  const a = profileFor(d, PD as never, 'Eric', clock).engAssess!;
  assert.ok(Array.isArray(a) && a.length > 0, '有记录');
  for (const x of a) {
    assert.ok(x.zh && x.en && x.resZh && x.resEn, JSON.stringify(x));
    assert.doesNotMatch(x.en, CJK); assert.doesNotMatch(x.resEn, CJK);
  }
  assert.deepEqual(a.map((x) => x.at), [...a.map((x) => x.at)].sort((m, n) => n - m), '新的在前');
  assert.ok(a.some((x) => x.src === 'pm' && x.zh.startsWith('关 1 · SOP 基础认知') && x.tone === 'ok' && !x.off), '关 1 的评估在');
  assert.ok(a.some((x) => x.src === 'place' || x.src === 'eng'), '工程师自己的关卡(定级 / 签核 / 测验)在');
  /* 取消勾选关 1:记录保留(标「现在没勾选」);重新勾上:标记没了 */
  set('s1', false);
  const a2 = profileFor(d, PD as never, 'Eric', clock).engAssess!;
  assert.ok(a2.some((x) => x.src === 'pm' && x.zh.startsWith('关 1 · SOP 基础认知') && x.off === true), '取消勾选:记录保留');
  assert.equal(a2.length, a.length, '一条不少');
  set('s1', true);
  assert.ok(!profileFor(d, PD as never, 'Eric', clock).engAssess!.some((x) => x.zh.startsWith('关 1 · SOP 基础认知') && x.off));
  /* 带教人看得到自己带的工程师的;PM 线的人没有这一份 */
  assert.equal(profileFor(d, PD as never, 'Alice', clock).engAssess, null);
});

/* ───────────── 改名、回退 ───────────── */
test('改名 · 改动记录里的名字跟着改', () => {
  const n = count('ep_pick_log', 'WHERE by = ?', 'BD');
  assert.ok(n > 0);
  rename108(d, 'BD', 'BD2');
  assert.deepEqual([count('ep_pick_log', 'WHERE by = ?', 'BD'), count('ep_pick_log', 'WHERE by = ?', 'BD2')], [0, n]);
  rename108(d, 'BD2', 'BD');
  void renameUser;
});

test('回退 · 勾选表改过时停下并列出;--force 才删(先导出);别的表一个字不动;脚本本身', () => {
  set('mod.M6', true);
  const snap = () => JSON.stringify((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'ep_pick_log' ORDER BY name").all() as { name: string }[])
    .map((t) => [t.name, t.name === 'tr_config' ? d.prepare('SELECT * FROM tr_config WHERE key <> ? ORDER BY key').all(PICKS_KEY) : d.prepare(`SELECT * FROM "${t.name}"`).all()]));
  const before = snap();
  const dry = rollback108(d, { apply: false });
  assert.deepEqual([dry.ran, dry.blocked, dry.tables.map((t) => t.name), dry.changed], [true, true, [...TABLES_108], [{ key: 'mod.M6', on: true }]]);
  assert.equal(rollback108(d, { apply: true }).blocked, true);
  assert.ok(count('ep_pick_log') > 0, '停下:没有改库');
  /* 脚本:在库的副本上跑 */
  const root = path.resolve(import.meta.dirname, '../../..');
  const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-108-rb-'));
  const copy = path.join(copyDir, 'audax.db');
  d.pragma('wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(path.join(dir, 'audax.db'), copy);
  const script = (...args: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req108-rollback.ts', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, AUDAX_DATA_DIR: copyDir } });
  const preview = script(copy);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /停下:勾选表有 1 项和出厂不一样,改动记录有 \d+ 条/);
  assert.match(preview.stdout, /mod\.M6 → 开/);
  assert.equal(script('--apply', copy).status, 1, '改过:--apply 不带 --force 不删');
  const forced = script('--apply', '--force', copy);
  assert.equal(forced.status, 0, forced.stderr + forced.stdout);
  assert.match(forced.stdout, /回退完成:删掉 1 张表、1 行配置;别的表一个字没变/);
  assert.equal(fs.readdirSync(path.join(copyDir, 'backups')).filter((f) => /^pre-req108-rollback-.*\.db$/.test(f)).length, 1);
  const files = fs.readdirSync(path.join(copyDir, 'migrations'));
  const json = JSON.parse(fs.readFileSync(path.join(copyDir, 'migrations', files.find((f) => /^108-engineer-picks-rollback-.*\.json$/.test(f))!), 'utf8')) as { tables: Record<string, unknown[]>; changed: unknown[] };
  assert.ok(json.tables.ep_pick_log.length > 5 && json.changed.length === 1, '删之前导出了一份');
  assert.ok(files.some((f) => /^108-engineer-picks-rollback-.*\.md$/.test(f)));
  const c = new Database(copy, { readonly: true });
  assert.equal(c.prepare("SELECT 1 FROM sqlite_master WHERE name = 'ep_pick_log'").get(), undefined);
  assert.equal(c.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(PICKS_KEY), undefined);
  assert.equal((c.prepare("SELECT COUNT(*) AS n FROM tr_passes WHERE user = 'Eric' AND key = 's1'").get() as { n: number }).n, 1, '工程师做过的 PM 内容都留着');
  assert.equal((c.prepare("SELECT COUNT(*) AS n FROM ep_rec").get() as { n: number }).n > 0, true, '工程师路径的表不动');
  c.close();
  assert.match(script(copy).stdout, /没有要回退的/);
  /* 这个库上:force → 表没了、勾选回到出厂;别的表一个字没变;再建是空的 */
  const done = rollback108(d, { apply: true, force: true });
  assert.equal(done.blocked, false);
  assert.equal(snap(), before);
  assert.equal(rollback108(d, { apply: false }).ran, false);
  assert.deepEqual([...picksOf(d, getConfig(d)).on], ['s1', 'mod.M0'], '没有表也读得出来:出厂的两项');
  ensure108(d);
  assert.equal(count('ep_pick_log'), 0);
  assert.equal(pmPerson('Alice'), aliceBefore, '从头到尾,PM 线的 Alice 一个字没变');
});
