/* REQ-091 · 模块库:管理模块 M0 – M8(并入原必修模块)、技能模块 S1 – S7(原 6 个月课程)。
   验收(文档 §3)逐条,加上 JM 12/23 定的「升级前已通过 3 个必修模块的人默认算满足,PD / FW 可以改」:
   ① 管理模块 9 个,编号 / 名称 / 产出 / 过关标准和附录 B 一样;M3、M5、M7 带着原 m3、m2、m1 的任务说明和评分表;
   ② 技能模块 7 个 S1 – S7;学员名单、点名、考核一条不动,只是编号变了(升级只改正好还是旧编号的,原值留底);
   ③ M0 过关检查(不写依据不能提交)→ 已过关;M7 只做过关检查 → 还不算,实操任务评分通过后才算;
   ④ 升级前已经通过 m1 的人:M7 的实操任务显示已通过;
   ⑤ 出关考核的前提显示「M0、M3、M5、M7 通过」;4 个都过、别的也满足 → 解锁;差一个不解锁;
   ⑥ 带教人给自己带的人开 M4 → 那个人看得到;别的 PM 调接口 403;
   ⑦ PD 新增(得到 M9)、挂知识库文档、停用;有人修过的不能删;M0 / M3 / M5 / M7 不能停用;
   ⑧ 带教人只读但看得到评分要点;新人看不到评分要点,接口也不下发;
   ⑨ 升级前后每个人的关卡状态、能力矩阵、出关考核状态一样(已通过 3 个必修模块的人默认算满足);
   ⑩ 新文案中英两套;回退在测试库跑一遍。
   另外:管理模块不卡业务关卡;改名跟着改;PD / BD(含 FW)可以把出关前提在「算满足 / 按实际算」之间改,要写原因、留记录,PM 调接口 403。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-091-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, updateUser, getUserByUsername } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { addTrack, levelsOf, savePlacement, setLevel, viewOf, getConfig } = await import('../../server/trainStore.ts');
const S = await import('../../server/mods091.ts');
const L = await import('../mods091.ts');
const { DEFAULT_COURSES } = await import('../train.ts');
const { DEFAULT_MODULES } = await import('../train068cfg.ts');
const { createDoc } = await import('../../server/kb.ts');
type ModView = import('../mods091.ts').ModView;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior Project Manager,Alice、Ben、Old、Half 的带教人
const ALICE = U('Alice', 'pm');  // 新人期
const BEN = U('Ben', 'pm');      // 不在新人期,开了 LED 路径
const MIA = U('Mia', 'pm');      // 另一个 Senior(不带 Alice)
const OLD = U('Old', 'pm');      // 升级前已经通过 3 个必修模块的新人
const HALF = U('Half', 'pm');    // 升级前只通过了 m1 的新人
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, JM, ALICE, BEN, MIA, OLD, HALF, CANDY]) createUser(`t091_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const DAY = 86400000;
const NOW = Date.now();
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) { MSGS.push(e.message); return e.status; } console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const five = (n: number, k = 5) => Array.from({ length: k }, () => ({ s: n, c: '' }));
const modsOf = (who: string, at = NOW) => viewOf(d, who, at).exit!.mods;
const mod = (who: string, id: string, at = NOW) => modsOf(who, at).find((x) => x.id === id) as ModView;
const check = (who: string, at = NOW) => viewOf(d, who, at).exit!.checks.find((c) => c.id === 'modules')!;
const rubricN = (task: string) => DEFAULT_MODULES.find((m) => m.id === task)!.rubric.items.length;

test('出厂内容:管理模块 9 个和附录 B 一样;M3 / M5 / M7 带原 m3 / m2 / m1;中英两套', () => {
  const B: [string, string, string, string][] = [
    ['M0', '五问汇报 + 四问授权', '—（所有人必修）', '能说出五问和四问，并用在一次真实汇报上'],
    ['M1', '项目目标与需求', 'Project Brief', '六项齐全并经确认'],
    ['M2', '规划与拆解', 'WBS + Programme', '有负责人和日期、标出关键路径、留缓冲'],
    ['M3', '协作与沟通', 'Meeting Minutes + Action List', '当天发出、行动有人有日期'],
    ['M4', '风险与问题', 'Risk & Issue Register', '前三大风险有触发条件、措施、负责人'],
    ['M5', '决策与解决问题', 'Decision Paper', '五问格式、两个方案、明确建议'],
    ['M6', '供应商与交付', 'Recovery Plan', '写清关键路径影响、保住交付日期或升级'],
    ['M7', '客户变更与范围', 'Change Log', '三项影响 + 客户书面确认'],
    ['M8', '复盘与改善', 'Project Close-out', '验收、缺陷、文件齐全 + 一条改进'],
  ];
  assert.deepEqual(L.DEFAULT_MODS.map((m) => [m.id, m.zh, m.outZh, m.passZh]), B);
  for (const m of L.DEFAULT_MODS) for (const en of [m.en, m.outEn, m.passEn, m.noteEn]) { assert.doesNotMatch(en, CJK, `${m.id} ${en}`); }
  for (const m of L.DEFAULT_MODS) assert.ok(m.en && m.outEn && m.passEn, m.id);
  assert.deepEqual(L.DEFAULT_MODS.filter((m) => m.task).map((m) => [m.id, m.task]), [['M3', 'm3'], ['M5', 'm2'], ['M7', 'm1']]);
  for (const id of ['M3', 'M5', 'M7']) assert.ok(L.DEFAULT_MODS.find((m) => m.id === id)!.noteZh.includes('并入原必修模块'), id);
  assert.deepEqual([...L.CORE_MODS], ['M0', 'M3', 'M5', 'M7']);
  assert.equal(L.nextModId(L.DEFAULT_MODS), 'M9');
  assert.equal(L.nextModId([...L.DEFAULT_MODS, { id: 'M9' }], ['M12']), 'M13', '删掉的、有人修过的编号不再用');
  /* 读配置时的清洗:编号不合规 / 重复的丢掉;出关前提的 4 个不能停用、缺了补回来;实操任务的对应不能改挂 */
  const n = L.normMods([{ ...L.DEFAULT_MODS[0], off: true }, { ...L.DEFAULT_MODS[1], off: true, task: 'm1' }, { id: 'X1', zh: 'x' }, { ...L.DEFAULT_MODS[1], zh: '重复' }, { id: 'M9', zh: '新的', docs: ['a', 'a', ''] }]);
  assert.deepEqual(n.map((x) => x.id), ['M0', 'M1', 'M3', 'M5', 'M7', 'M9']);
  assert.equal(n[0].off, undefined); assert.equal(n[1].off, true); assert.equal(n[1].task, '');
  assert.deepEqual(n[5].docs, ['a']); assert.equal(n[5].en, '新的');
});

test('技能模块:7 门课程编号 S1 – S7,id 不变;存着的清单只改正好还是旧编号的,能改回去', () => {
  assert.deepEqual(DEFAULT_COURSES.map((c) => [c.id, c.code]), [['M1', 'S1'], ['M2', 'S2'], ['M3', 'S3'], ['M4', 'S4'], ['M5', 'S5'], ['M6', 'S6'], ['PS', 'S7']]);
  assert.deepEqual(DEFAULT_COURSES.map((c) => [c.code, c.zh, c.lessons.length, c.exam]), [
    ['S1', '3ds Max 相机', 3, 'pass'], ['S2', '彩平制作', 4, 'pass'], ['S3', 'SU 建模 → Max', 4, 'pass'], ['S4', '实体模型独立跟项目', 0, 'auto'],
    ['S5', 'AI 效果 / mood 工具', 1, 'rubric'], ['S6', 'SOP Map + checklist', 1, 'rubric'], ['S7', 'PS 后期基础(长期)', 1, 'none']]);
  const stored = [{ id: 'M1', code: 'M1', participants: ['Alice'] }, { id: 'M2', code: '彩平', participants: [] }, { id: 'PS', code: 'PS', participants: ['Kai'] }, { id: 'X9', code: 'M3', participants: [] }];
  const to = L.recodeCourses(stored, 'to');
  assert.deepEqual(to.list.map((c) => c.code), ['S1', '彩平', 'S7', 'M3'], 'PD 自己改过的编号、自己加的课不碰');
  assert.deepEqual(to.changed, [{ id: 'M1', from: 'M1', to: 'S1' }, { id: 'PS', from: 'PS', to: 'S7' }]);
  assert.deepEqual(to.list.map((c) => c.participants), stored.map((c) => c.participants), '名单不动');
  assert.deepEqual(L.recodeCourses(to.list, 'from').list, stored, '改回去和原来一模一样');
});

test('一个模块在一个人那里的状态(纯计算)', () => {
  const ck = (m: string, result: 'ask' | 'pass' | 'fail', at: number) => ({ id: at, user: 'A', mod: m, result, basis: 'x', by: 'JM', at });
  const st = (checks: ReturnType<typeof ck>[], tasks: Record<string, 'todo' | 'passed' | 'failed'> = { m1: 'todo', m2: 'todo', m3: 'todo' }, novice = true, opens: string[] = []) =>
    Object.fromEntries(L.modViews(L.DEFAULT_MODS, { opens: opens.map((o) => ({ mod: o, by: 'JM', at: 1 })), checks, waive: null }, tasks, Object.fromEntries(Object.entries(tasks).map(([k, v]) => [k, v !== 'todo'])), novice).map((v) => [v.id, v]));
  let v = st([]);
  assert.deepEqual(Object.values(v).filter((x) => x.on).map((x) => x.id), ['M0', 'M3', 'M5', 'M7'], '新人期:4 个出关前提的模块都要修');
  assert.ok(Object.values(v).every((x) => x.state === 'todo'));
  assert.deepEqual(Object.values(st([], undefined, false)).filter((x) => x.on).map((x) => x.id), [], '不在新人期:没开就没有');
  assert.deepEqual(Object.values(st([], undefined, false, ['M4'])).filter((x) => x.on).map((x) => x.id), ['M4']);
  v = st([ck('M0', 'pass', 1), ck('M7', 'pass', 2)]);
  assert.equal(v.M0.state, 'passed', 'M0 只要过关检查');
  assert.equal(v.M7.state, 'waiting', 'M7 过关检查过了,实操任务还没评分 → 还不算过关');
  assert.equal(st([ck('M7', 'pass', 2)], { m1: 'passed', m2: 'todo', m3: 'todo' }).M7.state, 'passed');
  assert.equal(st([], { m1: 'passed', m2: 'todo', m3: 'todo' }).M7.state, 'todo', '升级前通过了 m1:实操任务已通过,还差过关检查(没有人欠着,不算「等带教人检查」)');
  assert.equal(st([], { m1: 'passed', m2: 'todo', m3: 'todo' }, false).M7.on, true, '不在新人期的人:升级前的实操任务记录还看得到');
  assert.equal(st([], { m1: 'passed', m2: 'todo', m3: 'todo' }).M7.taskState, 'passed');
  assert.equal(st([ck('M7', 'pass', 2)], { m1: 'failed', m2: 'todo', m3: 'todo' }).M7.state, 'failed');
  assert.equal(st([ck('M0', 'ask', 1)]).M0.state, 'waiting');
  assert.equal(st([ck('M0', 'ask', 1), ck('M0', 'fail', 2)]).M0.state, 'failed');
  assert.equal(st([ck('M0', 'fail', 2), ck('M0', 'ask', 3)]).M0.state, 'waiting', '没过以后再提交');
  assert.equal(st([ck('M0', 'pass', 2), ck('M0', 'fail', 3)]).M0.state, 'failed', '最近一次说了算(点错了可以再记一次)');
  assert.equal(st([ck('M0', 'pass', 2), ck('M0', 'fail', 3)]).M0.history.length, 2, '每一次都留着');
  /* 出关前提 */
  const all = st([ck('M0', 'pass', 1), ck('M3', 'pass', 1), ck('M5', 'pass', 1), ck('M7', 'pass', 1)], { m1: 'passed', m2: 'passed', m3: 'passed' });
  assert.deepEqual(L.coreCheck(Object.values(all), null), { met: true, got: 4, need: 4, ids: ['M0', 'M3', 'M5', 'M7'], waived: false, auto: false });
  assert.equal(L.coreCheck(Object.values(v), null).met, false);
  assert.deepEqual(L.coreCheck(Object.values(v), { mode: 'met', reason: 'x', by: 'PD', at: 1, auto: true }), { met: true, got: 1, need: 4, ids: ['M0', 'M3', 'M5', 'M7'], waived: true, auto: true });
  assert.equal(L.coreCheck(Object.values(v), { mode: 'actual', reason: 'x', by: 'PD', at: 1, auto: false }).met, false);
});

let DOC = '', OLDDOC = '';
const stagesOf = (who: string) => JSON.stringify({ st: viewOf(d, who, NOW).stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), lv: levelsOf(d, who) });
test('准备:带教关系、新人期、定级、知识库文档', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Mia', 'senior'], ['Ben', 'pm']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Alice', 'Ben', 'Old', 'Half']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200, who);
  for (const who of ['Alice', 'Old', 'Half']) assert.equal(status(() => run(PD, { op: 'startNovice', user: who })), 200, who);
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Ben', biz: 'led' })), 200);
  for (const who of ['Alice', 'Old', 'Half']) {
    savePlacement(d, who, { self: {}, bizs: ['persp', 'anim'], levels: {}, comment: '' }, 'JM', NOW);
    for (const b of ['persp', 'anim']) addTrack(d, who, b, 'JM', 'placement', NOW);
  }
  DOC = createDoc({ title: '五问汇报模板', body: '问题、影响、方案、建议、需要的决定' }, 'PD').id;
});

test('验收:谁看得到什么 —— PD 能改;带教人只读、看得到评分要点;新人只读、评分要点接口不下发', () => {
  const pd = bundle(PD, NOW), jm = bundle(JM, NOW), al = bundle(ALICE, NOW), ca = bundle(CANDY, NOW);
  for (const b of [pd, jm, al, ca]) {
    assert.deepEqual(b.config.mods.map((m) => m.id), ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8']);
    assert.deepEqual(b.skills.map((c) => c.code), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7'], '技能模块的清单谁都看得到(只有定义)');
    assert.ok(b.skills.every((c) => !('participants' in c)), '学员名单不在清单里');
  }
  assert.ok(pd.me.admin && pd.me.keys);
  assert.ok(!jm.me.admin && jm.me.keys, '带教人:不能改,看得到评分要点');
  assert.ok(jm.config.modules.every((m) => m.briefZh) && jm.config.modules.filter((m) => m.keyZh).length === 2, 'm1、m2 有评分要点(m3 出厂就没有)');
  assert.ok(!al.me.admin && !al.me.keys);
  assert.ok(al.config.modules.every((m) => m.keyZh === '' && m.keyEn === '' && m.briefZh === ''), '新人:评分要点、演练题不下发');
  assert.ok(al.config.modules.every((m) => m.descZh && m.rubric.items.length), '任务说明、评分表看得到');
  assert.ok(!JSON.stringify(al).includes(DEFAULT_MODULES[0].keyZh.slice(0, 12)));
  assert.deepEqual(al.config.courses, [], '没参加课程的人拿不到课程名单(REQ-083 不变)');
  assert.deepEqual(al.waiveLog, []); assert.deepEqual(al.modUsed, []);
  /* 新人自己要修的 4 个;不在新人期的人没有 */
  assert.deepEqual(al.myMods.map((m) => [m.id, m.state, m.required]), [['M0', 'todo', true], ['M3', 'todo', true], ['M5', 'todo', true], ['M7', 'todo', true]]);
  assert.deepEqual(bundle(BEN, NOW).myMods, []);
  /* 模块库里「在谁那里」:PD 看到所有人的;带教人只看到自己带的;新人只有自己 */
  assert.ok(pd.people.some((p) => p.user === 'Alice' && p.exit!.mods.find((m) => m.id === 'M0')!.on));
  assert.deepEqual(bundle(MIA, NOW).people.map((p) => p.user), [], '不带人的 PM 看不到别人的模块');
  assert.deepEqual(al.people, []);
});

test('验收:M0 做过关检查(不写依据不能提交)→ 已过关;M7 只做过关检查还不算,实操任务评分通过后才算', () => {
  const before = stagesOf('Alice');
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M0', result: 'pass', basis: '' })), 400, '不写依据不能提交');
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M0', result: 'pass', basis: ' ' })), 400);
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M0', result: 'maybe', basis: '看了' })), 400);
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M99', result: 'pass', basis: '看了' })), 400, '没有这个模块');
  assert.equal(mod('Alice', 'M0').state, 'todo');
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M0', result: 'pass', basis: '12/20 周会上用五问汇报了延期：https://example.test/minutes' })), 200);
  let m0 = mod('Alice', 'M0');
  assert.equal(m0.state, 'passed'); assert.equal(m0.history.length, 1);
  assert.deepEqual([m0.history[0].result, m0.history[0].by, m0.history[0].basis.includes('https://')], ['pass', 'JM', true]);
  /* M7:过关检查过了 → 还不算 */
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M7', result: 'pass', basis: 'Change Log 三项影响都写了' })), 200);
  assert.deepEqual([mod('Alice', 'M7').state, mod('Alice', 'M7').check, mod('Alice', 'M7').taskState], ['waiting', 'pass', 'todo']);
  /* 实操任务(原 m1)先没过再通过 */
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Alice', module: 'm1', scores: five(2, rubricN('m1')) })), 200);
  assert.equal(mod('Alice', 'M7').state, 'failed');
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Alice', module: 'm1', scores: five(4, rubricN('m1')) })), 200);
  assert.deepEqual([mod('Alice', 'M7').state, mod('Alice', 'M7').taskState], ['passed', 'passed']);
  /* 没过 → 再过:每次都留着 */
  assert.equal(status(() => run(PD, { op: 'modCheck', user: 'Alice', mod: 'M3', result: 'fail', basis: '会议纪要第二天才发' })), 200);
  assert.equal(mod('Alice', 'M3').state, 'failed');
  assert.equal(status(() => run(FW, { op: 'modCheck', user: 'Alice', mod: 'M3', result: 'pass', basis: '第二次当天发出，行动都有人有日期' })), 200);
  assert.deepEqual(mod('Alice', 'M3').history.map((h) => [h.result, h.by]), [['fail', 'PD'], ['pass', 'FW']]);
  assert.equal(mod('Alice', 'M3').state, 'waiting', 'M3 还差实操任务');
  /* 权限 */
  assert.equal(status(() => run(MIA, { op: 'modCheck', user: 'Alice', mod: 'M5', result: 'pass', basis: '看了' })), 403, '不是她的带教人');
  assert.equal(status(() => run(ALICE, { op: 'modCheck', user: 'Alice', mod: 'M5', result: 'pass', basis: '我觉得过了' })), 403, '自己不能给自己过');
  assert.equal(status(() => run(CANDY, { op: 'modCheck', user: 'Alice', mod: 'M5', result: 'pass', basis: '看了' })), 403);
  /* 管理模块不卡业务关卡:各关状态、级别一个没变 */
  assert.equal(stagesOf('Alice'), before);
});

test('验收:出关考核的前提显示「M0、M3、M5、M7 通过」;差一个不解锁,4 个都过、别的也满足才解锁', () => {
  let c = check('Alice');
  assert.match(c.zh, /管理模块 M0、M3、M5、M7 通过/); assert.match(c.en, /Management modules M0, M3, M5, M7 passed/); assert.doesNotMatch(c.en, CJK);
  assert.deepEqual([c.met, c.got, c.need, !!c.waived], [false, 2, 4, false], 'M0、M7 过了,M3、M5 还没');
  /* 别的前提先补齐 */
  for (const [b, lv] of Object.entries({ persp: 3, anim: 2, model: 1, digital: 1, saleskit: 1, led: 1, control: 1 })) setLevel(d, { user: 'Alice', biz: b, level: lv, source: 'manual', reason: 't', by: 'PD', at: NOW });
  let x = viewOf(d, 'Alice', NOW).exit!;
  assert.deepEqual(x.checks.map((k) => k.met), [true, true, true, false]); assert.equal(x.unlocked, false);
  assert.equal(status(() => run(ALICE, { op: 'exitBook', item: 'case' })), 409, '差管理模块 → 约不了');
  /* M3 的实操任务、M5 的过关检查 + 实操任务 */
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Alice', module: 'm3', scores: five(4, rubricN('m3')) })), 200);
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Alice', module: 'm2', scores: five(4, rubricN('m2')) })), 200);
  x = viewOf(d, 'Alice', NOW).exit!;
  assert.deepEqual([x.checks[3].met, x.checks[3].got, x.unlocked], [false, 3, false], '还差 M5 的过关检查');
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M5', result: 'pass', basis: 'Decision Paper 两个方案、有建议' })), 200);
  x = viewOf(d, 'Alice', NOW).exit!;
  assert.deepEqual([x.checks[3].met, x.checks[3].got, x.checks[3].need, x.unlocked], [true, 4, 4, true]);
  assert.equal(status(() => run(ALICE, { op: 'exitBook', item: 'case' })), 200, '解锁后能约');
  /* 后来把 M0 记成「没过」(点错了的纠正)→ 前提不满足 */
  assert.equal(status(() => run(PD, { op: 'modCheck', user: 'Alice', mod: 'M0', result: 'fail', basis: '复查：那次汇报不是他写的' })), 200);
  assert.equal(viewOf(d, 'Alice', NOW).exit!.checks[3].met, false);
  assert.equal(status(() => run(PD, { op: 'modCheck', user: 'Alice', mod: 'M0', result: 'pass', basis: '重新做了一次，过' })), 200);
  assert.equal(viewOf(d, 'Alice', NOW).exit!.unlocked, true);
});

test('验收:带教人给自己带的人开 M4 → 那个人的「我的培训」里出现 M4;别的 PM 调接口 403;修过的不能取消', () => {
  assert.equal(status(() => run(MIA, { op: 'modOpen', user: 'Alice', mod: 'M4' })), 403, '别的 PM');
  assert.equal(status(() => run(ALICE, { op: 'modOpen', user: 'Alice', mod: 'M4' })), 403, '自己给自己开');
  assert.equal(status(() => run(CANDY, { op: 'modOpen', user: 'Alice', mod: 'M4' })), 403);
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M0' })), 400, '新人期的人本来就要修,不用开');
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M99' })), 400);
  assert.equal(status(() => run(PD, { op: 'modOpen', user: 'Candy', mod: 'M4' })), 400, '不在培训名单里的人');
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M4' })), 200);
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M4' })), 200, '重复开不出错');
  const mine = bundle(ALICE, NOW).myMods;
  assert.deepEqual(mine.map((m) => m.id), ['M0', 'M3', 'M4', 'M5', 'M7']);
  const m4 = mine.find((m) => m.id === 'M4')!;
  assert.deepEqual([m4.state, m4.required, m4.opened?.by], ['todo', false, 'JM']);
  /* 本人:做完了,请检查 */
  assert.equal(status(() => run(ALICE, { op: 'modAsk', mod: 'M6' })), 409, '没开给她的模块');
  assert.equal(status(() => run(ALICE, { op: 'modAsk', mod: 'M4', note: 'Risk register: https://example.test/risk' })), 200);
  assert.deepEqual([mod('Alice', 'M4').state, mod('Alice', 'M4').check], ['waiting', 'ask']);
  assert.equal(status(() => run(ALICE, { op: 'modAsk', mod: 'M4' })), 400, '已经提交过了');
  assert.equal(status(() => run(ALICE, { op: 'modAsk', mod: 'M0' })), 400, '已经过了的不用再提交');
  /* 取消:修过的(有检查记录)不能取消;没动过的可以 */
  assert.equal(status(() => run(JM, { op: 'modClose', user: 'Alice', mod: 'M4' })), 409);
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M6' })), 200);
  assert.equal(status(() => run(MIA, { op: 'modClose', user: 'Alice', mod: 'M6' })), 403);
  assert.equal(status(() => run(JM, { op: 'modClose', user: 'Alice', mod: 'M0' })), 400, '出关前提的模块不是「开」的');
  assert.equal(status(() => run(JM, { op: 'modClose', user: 'Alice', mod: 'M6' })), 200);
  assert.equal(mod('Alice', 'M6').on, false);
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_mod_open WHERE user = 'Alice' AND mod = 'M6' AND off_at IS NOT NULL").get() as { n: number }).n, 1, '取消只记时间,不删行');
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M6' })), 200, '可以再开');
  assert.equal(mod('Alice', 'M6').on, true);
  assert.equal(status(() => run(JM, { op: 'modClose', user: 'Alice', mod: 'M6' })), 200);
  /* 不在新人期的人(Ben):开了 M7 才能给它的实操任务打分;没开的 409(和原来一样) */
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Ben', module: 'm1', scores: five(4, rubricN('m1')) })), 409);
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Ben', mod: 'M7' })), 200);
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Ben', module: 'm2', scores: five(4, rubricN('m2')) })), 409, 'M5 没开');
  assert.equal(status(() => run(JM, { op: 'moduleScore', user: 'Ben', module: 'm1', scores: five(4, rubricN('m1')) })), 200);
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Ben', mod: 'M7', result: 'pass', basis: 'Change log 看过' })), 200);
  assert.equal(mod('Ben', 'M7').state, 'passed');
  assert.deepEqual(bundle(BEN, NOW).myMods.map((m) => [m.id, m.state]), [['M7', 'passed']]);
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Ben', mod: 'M2', result: 'pass', basis: '看过' })), 409, '没开的模块不能直接检查');
});

test('验收:PD 新增(得到 M9)、挂知识库文档、停用;有人修过的不能删;M0 / M3 / M5 / M7 不能停用;PM 调接口 403', () => {
  const body = { zh: '报价与合同', en: 'Quotations and contracts', outZh: 'Quotation checklist', outEn: 'Quotation checklist', passZh: '报价单 5 项齐全', passEn: 'All 5 quotation items present', noteZh: '', noteEn: '', docs: [] as string[] };
  assert.equal(status(() => run(JM, { op: 'modSave', mod: { id: '', ...body } })), 403);
  assert.equal(status(() => run(ALICE, { op: 'modSave', mod: { id: 'M1', ...body } })), 403);
  assert.equal(status(() => run(PD, { op: 'modSave', mod: { id: '', ...body, zh: '', en: '' } })), 400, '名称不能空');
  assert.equal(status(() => run(PD, { op: 'modSave', mod: { id: '', ...body, passZh: '', passEn: '' } })), 400, '过关标准不能空');
  assert.equal((run(PD, { op: 'modSave', mod: { id: '', ...body } }) as unknown, bundle(PD, NOW).config.mods.map((m) => m.id).pop()), 'M9');
  assert.equal(status(() => run(PD, { op: 'modSave', mod: { id: 'M9', ...body, docs: ['no-such-doc'] } })), 400, '知识库里没有的文档');
  assert.equal(status(() => run(FW, { op: 'modSave', mod: { id: 'M9', ...body, docs: [DOC] } })), 200, 'FW(BD)也能改');
  let pd = bundle(PD, NOW);
  assert.deepEqual(pd.config.mods.find((m) => m.id === 'M9')!.docs, [DOC]);
  assert.equal(pd.modDocs[DOC], '五问汇报模板');
  /* REQ-101:模块库只给 PD / BD。学员只拿到自己要修的模块的全文和教材 —— M9 没给 Alice 开,她拿不到(以前:教材的标题学员也看得到);
     自己修的(M7)照常是全的。「开了以后教材拿得到」在 req101.test.ts 里测(这里开了会占掉 M9 这个编号)。 */
  assert.equal(bundle(ALICE, NOW).modDocs[DOC], undefined, '没给她开的模块:教材不下发');
  assert.deepEqual(bundle(ALICE, NOW).config.mods.find((m) => m.id === 'M9'), { id: 'M9', zh: '报价与合同', en: 'Quotations and contracts', outZh: '', outEn: '', passZh: '', passEn: '', noteZh: '', noteEn: '', docs: [], task: '' }, '只有编号和名称');
  assert.ok(bundle(ALICE, NOW).config.mods.find((m) => m.id === 'M7')!.passZh, '自己修的模块:过关标准照常看得到');
  assert.ok(bundle(JM, NOW).config.mods.find((m) => m.id === 'M7')!.passZh, '带教人:带的人在修的模块也是全的');
  /* 改内置模块的文字:实操任务的对应不变 */
  const m7 = pd.config.mods.find((m) => m.id === 'M7')!;
  assert.equal(status(() => run(PD, { op: 'modSave', mod: { ...m7, zh: '客户变更与范围（改）', task: 'm3' } })), 200);
  pd = bundle(PD, NOW);
  assert.deepEqual([pd.config.mods.find((m) => m.id === 'M7')!.zh, pd.config.mods.find((m) => m.id === 'M7')!.task], ['客户变更与范围（改）', 'm1']);
  assert.equal(mod('Alice', 'M7').state, 'passed', '改文字不影响已有的结果');
  /* 停用 */
  for (const id of ['M0', 'M3', 'M5', 'M7']) assert.equal(status(() => run(PD, { op: 'modOff', mod: id, off: true })), 409, id);
  assert.equal(status(() => run(JM, { op: 'modOff', mod: 'M9', off: true })), 403);
  assert.equal(status(() => run(PD, { op: 'modOff', mod: 'M9', off: true })), 200);
  assert.equal(bundle(PD, NOW).config.mods.find((m) => m.id === 'M9')!.off, true);
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M9' })), 409, '停用的模块不能再开');
  /* 停用只是不再给新的人开:已经在修的人可以做完,记录和状态照旧 */
  assert.ok(!bundle(PD, NOW).modUsed.includes('M6'), '开了又取消、没留下记录的不算修过');
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Alice', mod: 'M6' })), 200);
  const m6 = mod('Alice', 'M6');
  assert.equal(m6.on, true);
  assert.equal(status(() => run(PD, { op: 'modOff', mod: 'M6', off: true })), 200);
  assert.deepEqual([mod('Alice', 'M6').on, mod('Alice', 'M6').off, mod('Alice', 'M6').state], [true, true, m6.state]);
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Half', mod: 'M6' })), 409, '别人不能再开');
  if (m6.check !== 'pass' && m6.check !== 'ask') assert.equal(status(() => run(ALICE, { op: 'modAsk', mod: 'M6', note: '做完了' })), 200, '在修的人还能提交检查');
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Alice', mod: 'M6', result: 'pass', basis: 'Recovery Plan 看过了' })), 200, '带教人还能检查');
  assert.equal(mod('Alice', 'M6').state, 'passed');
  assert.equal(status(() => run(PD, { op: 'modOff', mod: 'M6', off: false })), 200);
  /* 删除:有人修过 / 开着的不能删 */
  assert.deepEqual(bundle(PD, NOW).modUsed.sort(), ['M0', 'M3', 'M4', 'M5', 'M6', 'M7']);
  assert.equal(status(() => run(PD, { op: 'modDel', mod: 'M4' })), 409, 'Alice 修过 M4');
  assert.equal(status(() => run(PD, { op: 'modDel', mod: 'M0' })), 409);
  assert.equal(status(() => run(JM, { op: 'modDel', mod: 'M9' })), 403);
  assert.equal(status(() => run(PD, { op: 'modDel', mod: 'M9' })), 200, '没人修过的可以删');
  assert.equal(bundle(PD, NOW).config.mods.length, 9);
  assert.equal((run(PD, { op: 'modSave', mod: { id: '', ...body } }) as unknown, bundle(PD, NOW).config.mods.map((m) => m.id).pop()), 'M9');
  assert.equal(status(() => run(PD, { op: 'modDel', mod: 'M9' })), 200);
});

test('JM 12/23:PD / BD(含 FW)可以把出关前提改成「算满足 / 按实际算」,要写原因、留记录;PM 调接口 403', () => {
  assert.deepEqual([check('Half').met, check('Half').got], [false, 0]);
  assert.equal(status(() => run(JM, { op: 'modWaive', user: 'Half', mode: 'met', reason: '带教人想改' })), 403, '带教人也不行,只有 PD / BD');
  assert.equal(status(() => run(ALICE, { op: 'modWaive', user: 'Alice', mode: 'met', reason: 'x1' })), 403);
  assert.equal(status(() => run(PD, { op: 'modWaive', user: 'Half', mode: 'met', reason: '' })), 400, '要写原因');
  assert.equal(status(() => run(PD, { op: 'modWaive', user: 'Half', mode: 'whatever', reason: '原因' })), 400);
  assert.equal(status(() => run(PD, { op: 'modWaive', user: 'Candy', mode: 'met', reason: '原因' })), 400, '不在培训名单里');
  const before = stagesOf('Half');
  assert.equal(status(() => run(FW, { op: 'modWaive', user: 'Half', mode: 'met', reason: '入职前在别的公司做过 5 年 PM，面谈确认' })), 200);
  let c = check('Half');
  assert.deepEqual([c.met, c.got, c.need, c.waived], [true, 4, 4, true]);
  assert.match(c.zh, /PD \/ BD 定为算满足/); assert.match(c.en, /counted as met by PD \/ BD/); assert.doesNotMatch(c.en, CJK);
  assert.equal(mod('Half', 'M0').state, 'todo', '模块本身的状态照实显示');
  assert.equal(status(() => run(PD, { op: 'modWaive', user: 'Half', mode: 'actual', reason: '还是按实际做一遍' }, NOW + 1000)), 200);
  c = check('Half', NOW + 2000);
  assert.deepEqual([c.met, !!c.waived], [false, false]);
  const log = bundle(PD, NOW + 2000).waiveLog.filter((r) => r.user === 'Half');
  assert.deepEqual(log.map((r) => [r.mode, r.by, r.auto]), [['actual', 'PD', false], ['met', 'FW', false]], '每次留记录(最新的在前)');
  assert.equal(bundle(JM, NOW).waiveLog.length, 0, '记录只给 PD / BD');
  assert.equal(stagesOf('Half'), before, '不影响业务关卡');
});

test('升级:已通过原来 3 个必修模块的人默认算满足(出关考核状态和升级前一样);课程编号改成 S1 – S7;只做一次', () => {
  /* 造「升级前」:Old 的 m1 – m3 都通过,Half 只通过 m1;课程清单还是旧编号,Alice 在 M1 的名单里、点过名、PD 把 M2 的编号改过 */
  const ins = d.prepare("INSERT INTO tr_assess (user, key, kind, status, scores, by, at, done_at, done_by) VALUES (?, ?, 'module', ?, '[]', 'JM', ?, ?, 'JM')");
  for (const m of ['m1', 'm2', 'm3']) ins.run('Old', `mod.${m}`, 'passed', NOW - DAY, NOW - DAY);
  ins.run('Half', 'mod.m1', 'passed', NOW - DAY, NOW - DAY); ins.run('Half', 'mod.m2', 'failed', NOW - DAY, NOW - DAY);
  const old = DEFAULT_COURSES.map((c) => ({ ...c, code: c.id === 'M2' ? '彩平' : c.id, participants: c.id === 'M1' ? ['Alice', 'Old'] : [] }));
  d.prepare("UPDATE tr_config SET value = ? WHERE key = 'courses'").run(JSON.stringify(old));
  d.prepare("INSERT INTO tr_attend (course, lesson, user, status, at, by) VALUES ('M1', 'L1', 'Alice', 'present', ?, 'PD')").run(NOW - DAY);
  OLDDOC = createDoc({ title: '课程安排说明', body: '下个月上 M6 SOP Map + checklist，M2 交接会照常开' }, 'PD').id;
  d.prepare("DELETE FROM meta WHERE key LIKE 'mig.req091.%'").run();
  d.prepare("DELETE FROM tr_mod_waive WHERE user IN ('Old', 'Half')").run();
  assert.deepEqual(S.grandfathered(d, ['m1', 'm2', 'm3']), ['Alice', 'Old'], 'Alice 在前面的用例里 3 个实操任务也都过了');
  assert.equal(check('Old').met, false, '不做升级那一步的话,Old 的这一条会从满足变成不满足');
  const r = S.migrate091(d, dir, ['m1', 'm2', 'm3'], NOW + 5000);
  assert.deepEqual(r.grand, ['Alice', 'Old']);
  assert.deepEqual(r.courses!.map((x) => `${x.from}>${x.to}`), ['M1>S1', 'M3>S3', 'M4>S4', 'M5>S5', 'M6>S6', 'PS>S7']);
  /* Old:默认算满足 */
  const c = check('Old', NOW + 6000);
  assert.deepEqual([c.met, c.got, c.need, c.waived], [true, 4, 4, true]);
  assert.match(c.zh, /升级前已通过 3 个必修模块，算满足/); assert.doesNotMatch(c.en, CJK);
  const w = viewOf(d, 'Old', NOW + 6000).exit!.waive!;
  assert.deepEqual([w.mode, w.auto, w.by], ['met', true, '系统 System']);
  /* ④ 升级前已经通过 m1 的人:M7 的实操任务显示已通过(模块本身还等过关检查) */
  assert.deepEqual([mod('Half', 'M7').taskState, mod('Half', 'M7').state, mod('Half', 'M5').taskState, mod('Half', 'M5').state], ['passed', 'todo', 'failed', 'failed']);
  assert.deepEqual([mod('Old', 'M7').taskState, mod('Old', 'M3').taskState, mod('Old', 'M5').taskState], ['passed', 'passed', 'passed']);
  assert.equal(check('Half', NOW + 6000).met, false, '只过了 1 个的,前后都是不满足');
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_mod_waive WHERE user = 'Half' AND auto = 1").get() as { n: number }).n, 0);
  /* PD 可以把 Old 改成按实际算 */
  assert.equal(status(() => run(PD, { op: 'modWaive', user: 'Old', mode: 'actual', reason: '补做一次 M0' }, NOW + 7000)), 200);
  assert.equal(check('Old', NOW + 8000).met, false);
  assert.equal(status(() => run(PD, { op: 'modWaive', user: 'Old', mode: 'met', reason: '改回来' }, NOW + 9000)), 200);
  /* 课程:编号改了,其余一个字不动;原值留底 */
  const now = JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string }).value) as typeof old;
  assert.deepEqual(now.map((x) => x.code), ['S1', '彩平', 'S3', 'S4', 'S5', 'S6', 'S7']);
  assert.deepEqual(now.map((x) => ({ ...x, code: '' })), old.map((x) => ({ ...x, code: '' })));
  assert.equal((d.prepare("SELECT value FROM meta WHERE key = 'mig.req091.coursesPrev'").get() as { value: string }).value, JSON.stringify(old));
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_attend WHERE course = 'M1' AND user = 'Alice'").get() as { n: number }).n, 1, '点名记录还按课程 id 存着');
  const pd = bundle(PD, NOW + 9000);
  assert.deepEqual(pd.config.courses.find((x) => x.id === 'M1')!.participants, ['Alice', 'Old']);
  assert.equal(pd.courses.attend.filter((a) => a.course === 'M1' && a.user === 'Alice').length, 1);
  assert.deepEqual(bundle(ALICE, NOW + 9000).config.courses.map((x) => [x.code, x.participants]), [['S1', ['Alice']]], '学员只拿到自己参加的,名单里只有自己');
  const rep = fs.readdirSync(path.join(dir, 'migrations')).filter((f) => f.startsWith('091-modules-')).sort().pop()!;
  assert.ok(rep, '写了报告');
  /* 人写的内容里的旧编号:只列进报告,不改 */
  const txt = fs.readFileSync(path.join(dir, 'migrations', rep), 'utf8');
  assert.match(txt, /还写着旧编号的地方/); assert.match(txt, /课程安排说明/); assert.match(txt, /M6 SOP Map/);
  assert.doesNotMatch(txt, /五问汇报模板 \|/, '没写旧编号的文档不列');
  assert.equal((d.prepare('SELECT body FROM kb_docs WHERE id = ?').get(OLDDOC) as { body: string }).body, '下个月上 M6 SOP Map + checklist，M2 交接会照常开', '文档本身一个字没改');
  assert.deepEqual(S.oldCodeMentions(d).map((x) => x.id), [OLDDOC]);
  /* 只做一次 */
  const n = (d.prepare('SELECT COUNT(*) n FROM tr_mod_waive').get() as { n: number }).n;
  assert.deepEqual(S.migrate091(d, dir, ['m1', 'm2', 'm3'], NOW + 9500), { grand: null, courses: null });
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tr_mod_waive').get() as { n: number }).n, n);
});

test('改名:开模块、过关检查、算满足的记录跟着走', () => {
  const u = getUserByUsername('t091_ben')!;
  updateUser(u.id, { name: 'Ben Tan' });
  assert.equal(mod('Ben Tan', 'M7').state, 'passed');
  assert.equal(mod('Ben Tan', 'M7').opened?.by, 'JM');
  const j = getUserByUsername('t091_jm')!;
  updateUser(j.id, { name: 'JM Lee' });
  assert.equal(mod('Ben Tan', 'M7').opened?.by, 'JM Lee');
  assert.ok(mod('Alice', 'M7').history.every((h) => h.by !== 'JM'));
  updateUser(j.id, { name: 'JM' }); updateUser(u.id, { name: 'Ben' });
});

test('新文案中英两套:接口的每一句错误都是「中文 / English」', () => {
  assert.ok(MSGS.length > 30);
  for (const m of new Set(MSGS)) {
    const parts = m.replace(/PD \/ BD/g, 'PD·BD').replace(/M0 \/ M3/g, 'M0·M3').split(' / ');
    assert.ok(parts.length >= 2, `要有中英两段:${m}`);
    assert.match(parts[0], CJK, m);
    assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  }
});

test('回退:课程编号改回去、模块库的配置和 3 张新表去掉;原来的打分记录、名单一条不动', () => {
  const assessBefore = JSON.stringify(d.prepare("SELECT * FROM tr_assess WHERE key LIKE 'mod.%' ORDER BY id").all());
  const dry = S.rollback091(d, false);
  assert.deepEqual(dry.courses.map((x) => `${x.from}>${x.to}`), ['S1>M1', 'S3>M3', 'S4>M4', 'S5>M5', 'S6>M6', 'S7>PS']);
  assert.ok(dry.counts.tr_mod_check > 5 && dry.counts.tr_mod_waive >= 4 && dry.counts.tr_mod_open >= 2);
  assert.ok(d.prepare("SELECT 1 FROM sqlite_master WHERE name = 'tr_mod_check'").get(), '不带 apply 不写库');
  S.rollback091(d, true);
  for (const t of ['tr_mod_open', 'tr_mod_check', 'tr_mod_waive']) assert.equal(d.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(t), undefined, t);
  assert.equal(d.prepare("SELECT 1 FROM tr_config WHERE key = 'mods'").get(), undefined);
  assert.equal((d.prepare("SELECT COUNT(*) n FROM meta WHERE key LIKE 'mig.req091.%'").get() as { n: number }).n, 0);
  const codes = (JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string }).value) as { id: string; code: string; participants: string[] }[]);
  assert.deepEqual(codes.map((x) => x.code), ['M1', '彩平', 'M3', 'M4', 'M5', 'M6', 'PS']);
  assert.deepEqual(codes[0].participants, ['Alice', 'Old']);
  assert.equal(JSON.stringify(d.prepare("SELECT * FROM tr_assess WHERE key LIKE 'mod.%' ORDER BY id").all()), assessBefore, '实操任务的打分记录没有动');
  /* 表没有了,新代码读配置也不报错(回退中途不会把平台弄挂) */
  assert.equal(getConfig(d).mods.length, 9);
  assert.equal(viewOf(d, 'Alice', NOW).exit!.mods.filter((m) => m.on).length >= 4, true);
});
