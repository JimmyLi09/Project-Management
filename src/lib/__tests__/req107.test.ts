/* REQ-107 · 工程师的成长路径、题库、转正。
   验收(文档 §3)里能在接口这一层测的,逐条:
   ① Eric(Engineer,新人期):他的路径是关 E0,步骤 = 附录 D;新人期开始日期不变;看不到 PM 的关 0 – 关 4;
   ② 技术摸底题库是空的:带教人填不了定级结果;PD「跳过这一步」不写原因不行,写了原因以后可以填;
   ③ 定级(Junior Engineer、LED + 中控、8 周)→ 职位级别变成 Junior Engineer;生成个人计划草稿;PD 定稿后学习期按 8 周算;
   ④ 关 E1:LED 题库 8 题、考 80 分以上 → 工程师矩阵 LED「了解」,来源「关卡」;中控题库空 →「题库还没有题」,PD「算通过」写原因 → 中控「了解」;
   ⑤ 关 E2:提交三样 → 进带教人的「待我评估」;三样都签核 → LED「可协助」;退回一样 → 学员看到原因,可以重新提交;
   ⑥ 关 E3:不勾「我只审、没有替他改」不能签核通过;通过后 LED「可独立」;
   ⑦ 转正:只有 1 个方向「可独立」、没有第二个「可协助」→ 两项都是灰的(接口 409);满足后笔试 80 分 + PD 面谈 → 已转正;
   ⑧ 不是他带教人的 PM 调签核接口 → 403;
   ⑨ Dylan 被选成 Junior Engineer 的那一刻换到关 E0,新人期开始日期不变,档案里「PM 路径上的历史记录」有以前的内容;
   ⑩ Eric 改回 PM 线:回到 PM 路径原来的进度;再改回工程师线:工程师路径的进度还在;
   ⑪ PM 线的新人:关卡、状态、待办前后完全一样;
   ⑫「工程师路径」设置:改一步的文字 → 工程师页面跟着变;「恢复出厂」回到附录 D。
   另:题库(维护、上传时认名字、新加方向多一份)、每周带教名单、学习期到了的提醒、改名、回退(有内容时停下)、回退脚本本身。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-107-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const DB = await import('../../server/db.ts');
const { getDb, createUser, updateUser, listUsers } = DB;
const { TrainError, act, bundle, quizForLearner, quizForMaintainer, saveQuizAs } = await import('../../server/train062.ts');
const { viewOf, pmViewOf, getQuiz, getProbation } = await import('../../server/trainStore.ts');
const { ProfileError, profileFor } = await import('../../server/profile096.ts');
const { coachees } = await import('../../server/coach080.ts');
const P = await import('../../server/path107.ts');
const { MIG_107, TABLES_107, engBankRefs, engViewOf, ensure107, migrate107, readEngPath, report107, rollback107, scan107, startLevels } = P;
const { engAct, engLevelsOf, engLog } = await import('../../server/eng106.ts');
const L = await import('../path107.ts');
const { DEFAULT_ENG_PATH, ENG_BANK_EXAM, ENG_BANK_PLACE, ENG_PATH_KEY, cleanEngPath, eStageName, eStep, engBanks, engDirBank, engQueue, engSrcStages, engView, isEngBank, normEngPath } = L;
const { DEFAULT_ENG_DIRS } = await import('../eng106.ts');
const { autoArrange } = await import('../plan092.ts');
const { bankList, matchBank } = await import('../train084.ts');
type EngView = import('../path107.ts').EngView;
type EngData = import('../path107.ts').EngData;
type PlanSrc = import('../plan092.ts').PlanSrc;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('总监 PD', 'director' as const), BD = U('BD', 'bd' as const);
const JM = U('JM', 'pm' as const);           // Senior Project Manager;带 Alice、Dylan、Kevin
const SKYE = U('Skye', 'pm' as const);       // Project Manager;谁也不带
const ALICE = U('Alice', 'pm' as const);     // PM 线的新人,带教人 JM
const DYLAN = U('Dylan', 'pm' as const);     // 账号角色 PM、职位级别空、带教人 JM、新人期 2026-12-01
const ERIC = U('Eric', 'member' as const);   // 成员、Engineer、带教人 PD、新人期 2026-12-24
const KEVIN = U('Kevin', 'member' as const); // 成员、Junior Engineer、带教人 JM(不是 PD / BD 的带教人)
for (const u of [PD, BD, JM, SKYE, ALICE, DYLAN, ERIC, KEVIN]) createUser(`t107_${u.name.replace(/[^a-z]/gi, '').toLowerCase() || 'pd'}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = new Date('2026-12-31T10:00:00').getTime();
const DAYMS = 86400000;
const errStatus = (e: unknown) => (e instanceof TrainError || e instanceof ProfileError ? e.status : 500);
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { const s = errStatus(e); if (s === 500) console.error(e); return s; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
let clock = NOW;
const run = (me: Who, b: Record<string, unknown>) => act(me as never, b, (clock += 1000));
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').replace(/Junior Engineer \/ Engineer/g, 'JE·E').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const count = (t: string, where = '', ...a: unknown[]) => (d.prepare(`SELECT COUNT(*) AS n FROM ${t} ${where}`).get(...a) as { n: number }).n;
const table = (t: string) => JSON.stringify(d.prepare(`SELECT * FROM ${t}`).all());
const urow = (n: string) => d.prepare('SELECT pm_level, mentor, novice_start FROM users WHERE name = ?').get(n) as { pm_level: string; mentor: string; novice_start: number | null };
type B = ReturnType<typeof bundle>;
const bun = (me: Who): B => bundle(me as never, clock);
const ev = (n: string): EngView => { const v = engViewOf(d, n); assert.ok(v, `${n} 应该在工程师路径上`); return v; };
const st = (n: string, key: string) => { const x = eStep(ev(n), key); assert.ok(x, key); return x.step; };
const stage = (n: string, id: string) => ev(n).stages.find((s) => s.id === id)!;
const lv = (n: string) => engLevelsOf(d, n);
const Q = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `q${i + 1}`, kind: 'single', q: `第 ${i + 1} 题 | Question ${i + 1}`, options: [{ key: 'A', text: '对 | Right' }, { key: 'B', text: '错 | Wrong' }], answer: ['A'] }));
const fill = (key: string, n: number) => saveQuizAs(PD as never, key, { questions: Q(n) }, clock);
const answers = (key: string, right: number) => Object.fromEntries(getQuiz(d, key).questions.map((q, i) => [q.id, [i < right ? 'A' : 'B']]));
/* PM 路径的表:工程师路径上怎么做都不能动 */
const PM_TABLES = ['tr_marks', 'tr_assess', 'tr_passes', 'tr_tracks', 'tr_placement', 'skill_levels', 'skill_log', 'tr_probe', 'tr_place_skip'];
const pmTables = () => JSON.stringify(PM_TABLES.map(table));
const pmPerson = (n: string) => JSON.stringify([viewOf(d, n, NOW), bun(JM).queue.filter((q) => q.user === n), bun(PD).queue.filter((q) => q.user === n), bun(PD).overdue.filter((q) => q.user === n)]);

/* ───────────── 纯计算 ───────────── */
test('纯计算 · 附录 D:5 关、每一步的文字、建议时间、过关结果,逐字', () => {
  const md = fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/requirements/_附录-1231-工程师内容.md'), 'utf8');
  const sec = md.slice(md.indexOf('## D.'), md.indexOf('## E.'));
  const rows = [...sec.matchAll(/^\| \*{0,2}(关 E\d · .+?|转正)\*{0,2} \| (.+?) \| (.+?) \| (.+?) \|$/gm)].map((m) => ({ name: m[1], when: m[2], steps: m[3], result: m[4] }));
  assert.equal(rows.length, 5, '附录 D 是 5 行');
  const norm = (x: string) => x.replace(/\s+/g, '').replace(/\(REQ-\d+\)/g, '').replace(/。$/, '');
  for (const [i, s] of DEFAULT_ENG_PATH.stages.entries()) {
    const r = rows[i];
    assert.equal(eStageName(s, 'zh'), r.name, '关的名字');
    assert.equal(s.whenZh, r.when, `${r.name} 的建议时间`);
    assert.equal(norm(s.resultZh), norm(r.result), `${r.name} 的过关结果`);
    for (const sp of s.steps) assert.ok(norm(r.steps).includes(norm(sp.zh)), `${r.name} 的步骤「${sp.zh}」要逐字出现在附录 D 里`);
    for (const x of [s.en, s.whenEn, s.resultEn, ...s.steps.map((y) => y.en)]) { assert.doesNotMatch(x, CJK); assert.match(x, /[A-Za-z]/); }
  }
  assert.deepEqual(DEFAULT_ENG_PATH.stages.map((s) => [s.id, s.steps.map((x) => x.id)]), [['e0', ['self', 'talk', 'test', 'place']], ['e1', ['docs', 'av', 'quiz']], ['e2', ['survey', 'drawing', 'equip']], ['e3', ['solo']], ['ex', ['exam', 'talk']]]);
  assert.deepEqual(DEFAULT_ENG_PATH.pass, { quiz: 80, exam: 80 });
  /* 英文里不能有 he / she / his / her */
  for (const s of DEFAULT_ENG_PATH.stages) for (const x of [s.en, s.whenEn, s.resultEn, ...s.steps.map((y) => y.en)]) assert.doesNotMatch(x, /\b(he|she|his|her|him)\b/i);
});

const DATA0 = (o: Partial<EngData> = {}): EngData => ({ user: 'X', mentor: 'M', noviceStart: NOW - 7 * DAYMS, status: 'novice', place: null, dirs: [], recs: [], levels: {}, bank: {}, titles: {}, ...o });
let rid = 0;
const R = (key: string, kind: string, status_: string, o: Record<string, unknown> = {}) => ({ id: ++rid, user: 'X', key, kind, status: status_, score: null, note: '', project: '', path: '', comment: '', data: null, at: rid, by: 'X', doneAt: null, doneBy: '', ...o });
const PLACE = { level: 'jr_engineer', dirs: ['led', 'ctrl'], weeks: 8, levels: {}, comment: '', by: 'M', at: 1, plan: null };

test('纯计算 · 关 E0:前三步都好了(技术摸底做了或被跳过)才能填定级结果;定级以前后面的关都没解锁', () => {
  const s0 = (o: Partial<EngData>) => engView(DEFAULT_ENG_PATH, DEFAULT_ENG_DIRS, DATA0(o));
  let v = s0({});
  assert.equal(v.now, 'e0');
  assert.deepEqual(v.stages.map((s) => s.status), ['open', 'locked', 'locked', 'locked', 'locked']);
  assert.deepEqual(v.stages[0].list.map((x) => x.state), ['todo', 'todo', 'nobank', 'locked'], '题库空:技术摸底显示「题库还没有题」,定级结果还不能填');
  v = s0({ recs: [R('e0.self', 'self', 'done'), R('e0.talk', 'sign', 'passed')] });
  assert.deepEqual(v.stages[0].list.map((x) => x.state), ['passed', 'passed', 'nobank', 'locked'], '自评、面谈都好了,技术摸底没做也没跳过 → 还是不能填');
  v = s0({ recs: [R('e0.self', 'self', 'done'), R('e0.talk', 'sign', 'passed'), R('e0.test', 'waive', 'waived', { note: '题库还没建' })] });
  assert.deepEqual(v.stages[0].list.map((x) => x.state), ['passed', 'passed', 'waived', 'todo'], '跳过以后可以填了');
  v = s0({ bank: { [ENG_BANK_PLACE]: { n: 5, pass: null } }, recs: [R('e0.self', 'self', 'done'), R('e0.talk', 'sign', 'passed')] });
  assert.equal(v.stages[0].list[2].state, 'todo', '题库有题:等他考');
  v = s0({ bank: { [ENG_BANK_PLACE]: { n: 5, pass: null } }, recs: [R('e0.self', 'self', 'done'), R('e0.talk', 'sign', 'passed'), R('e0.test', 'quiz', 'scored', { score: 40 })] });
  assert.deepEqual([v.stages[0].list[2].state, v.stages[0].list[2].score, v.stages[0].list[2].pass, v.stages[0].list[3].state], ['scored', 40, null, 'todo'], '只记分、没有通过线:40 分也算做完');
  assert.equal(engQueue(v, false).filter((q) => q.kind === 'place' && q.ready).length, 1, '可以填了 → 带教人的「待我评估」里 ready');
});

test('纯计算 · 关 E1 – E3、转正:每个方向各算各的;前提只看工程师矩阵(只数没停用的方向)', () => {
  const mk = (o: Partial<EngData>) => engView(DEFAULT_ENG_PATH, DEFAULT_ENG_DIRS, DATA0({ place: PLACE, dirs: ['led', 'ctrl'], ...o }));
  let v = mk({});
  assert.deepEqual(v.stages.map((s) => s.status), ['passed', 'open', 'open', 'open', 'locked']);
  assert.deepEqual(v.more, ['prj', 'tv'], '还能加开的方向');
  const e1 = v.stages[1];
  assert.deepEqual(e1.dirs.map((x) => [x.dir, x.steps.map((s) => s.state)]), [['led', ['nodocs', 'nobank']], ['ctrl', ['nodocs', 'nobank']]], '没挂文档、题库空');
  assert.equal(e1.list[0].kind, 'av');
  assert.deepEqual(v.stages[3].dirs.map((x) => x.steps[0].state), ['locked', 'locked'], '方向还没到「可协助」:独立出方案交不了');
  /* LED 题库 8 题:考过 → passed;中控已经在矩阵里「了解」→ 不用考 */
  v = mk({ bank: { [engDirBank('led')]: { n: 8, pass: null } }, levels: { ctrl: 1 }, recs: [R('e1.quiz.led', 'quiz', 'failed', { score: 63 }), R('e1.quiz.led', 'quiz', 'passed', { score: 88 }), R('e1.av', 'sign', 'passed')] });
  assert.deepEqual([eStep(v, 'e1.quiz.led')!.step.state, eStep(v, 'e1.quiz.led')!.step.score, eStep(v, 'e1.quiz.led')!.step.pass, eStep(v, 'e1.quiz.ctrl')!.step.state], ['passed', 88, 80, 'exempt']);
  assert.equal(v.stages[1].status, 'passed', '没挂文档不挡过关');
  /* 关 E2:三样;一样被退回可以再交;定级时已经「可协助」的方向不用做 */
  v = mk({ levels: { ctrl: 2 }, recs: [R('e2.led.survey', 'task', 'passed'), R('e2.led.drawing', 'task', 'returned'), R('e2.led.equip', 'task', 'submitted')] });
  assert.deepEqual(v.stages[2].dirs.map((x) => [x.dir, x.done, x.steps.map((s) => s.state)]), [['led', false, ['passed', 'returned', 'submitted']], ['ctrl', true, ['exempt', 'exempt', 'exempt']]]);
  assert.deepEqual(engQueue(v, false).map((q) => [q.kind, q.key]), [['task', 'e2.led.equip']], '只有「交了、等签核」的进「待我评估」');
  assert.equal(v.stages[3].dirs[1].steps[0].state, 'todo', '中控「可协助」了:可以交独立出方案');
  /* 转正的前提 */
  const pre = (levels: Record<string, number>) => mk({ levels }).pre;
  assert.deepEqual(pre({ led: 3 }), { indep: 1, assist: 1, met: false }, '只有 1 个「可独立」、没有第二个「可协助」');
  assert.equal(pre({ led: 3, ctrl: 2 }).met, true);
  assert.equal(pre({ led: 2, ctrl: 2, prj: 2 }).met, false, '没有「可独立」');
  assert.equal(pre({ led: 4, tv: 3 }).met, true, '「可带教」也算到了「可独立」');
  assert.equal(engView(DEFAULT_ENG_PATH, DEFAULT_ENG_DIRS.map((x) => (x.key === 'ctrl' ? { ...x, off: true } : x)), DATA0({ place: PLACE, dirs: ['led', 'ctrl'], levels: { led: 3, ctrl: 2 } })).pre.met, false, '停用的方向不算');
  v = mk({ levels: { led: 3 } });
  assert.deepEqual(v.stages[4].list.map((x) => x.state), ['locked', 'locked'], '前提不满足:两项都是灰的');
  v = mk({ levels: { led: 3, ctrl: 2 }, bank: { [ENG_BANK_EXAM]: { n: 10, pass: null } } });
  assert.deepEqual([v.stages[4].status, ...v.stages[4].list.map((x) => x.state)], ['open', 'todo', 'todo']);
  assert.deepEqual(engQueue(v, true).filter((q) => q.kind === 'xtalk').map((q) => q.ready), [false], 'PD 面谈进 PD / BD 的待办;笔试还没过 = 还没准备好');
  assert.equal(engQueue(v, false).some((q) => q.kind === 'xtalk'), false, '带教人(不是 PD / BD)没有这一条');
  v = mk({ status: 'confirmed', levels: { led: 3, ctrl: 2 }, recs: [R('ex.exam', 'quiz', 'passed', { score: 90 }), R('ex.talk', 'sign', 'passed')] });
  assert.deepEqual([v.live, v.stages[4].status, engQueue(v, true).length], [false, 'passed', 0], '已转正:只读,没有待办');
  /* 个人计划里引用的关 */
  assert.deepEqual(engSrcStages(mk({}), DEFAULT_ENG_DIRS).map((s) => [s.key, s.zh, s.status]), [['eng.e1', '关 E1 · 基础', 'open'], ['eng.e2.led', '关 E2 · LED', 'open'], ['eng.e2.ctrl', '关 E2 · 中控', 'open'], ['eng.e3', '关 E3 · 独立出方案', 'open']]);
  assert.deepEqual(engSrcStages(engView(DEFAULT_ENG_PATH, DEFAULT_ENG_DIRS, DATA0()), DEFAULT_ENG_DIRS), [], '还没定级:没有可以排的关');
});

test('纯计算 ·「工程师路径」的设置:只能改文字、建议时间、文档、及格线;关和步骤不能增减', () => {
  assert.deepEqual(normEngPath(null), DEFAULT_ENG_PATH);
  assert.deepEqual(normEngPath({ stages: [{ id: 'zz', zh: '多出来的关', steps: [] }, { id: 'e1', zh: '入门', steps: [{ id: 'av', zh: '学 AV 平台' }, { id: 'nope', zh: '多出来的步骤' }] }], pass: { quiz: 70, exam: 999 }, docs: { led: ['a', 'a', 'b'], 'BAD KEY': ['x'] } }).stages.map((s) => [s.id, s.zh, s.steps.length]),
    [['e0', '入职定级', 4], ['e1', '入门', 3], ['e2', '跟勘测和画图', 3], ['e3', '独立出方案', 1], ['ex', '转正', 2]]);
  const n = normEngPath({ pass: { quiz: 70, exam: 999 }, docs: { led: ['a', 'a', 'b'], 'BAD KEY': ['x'] } });
  assert.deepEqual([n.pass, n.docs], [{ quiz: 70, exam: 80 }, { led: ['a', 'b'] }]);
  const keys = DEFAULT_ENG_DIRS.map((x) => x.key);
  const ok = cleanEngPath({ stages: [{ id: 'e2', whenZh: '第 3 – 6 周', steps: [{ id: 'survey', zh: '跟两次现场勘测', en: 'Join two site surveys' }] }], pass: { quiz: 75 }, docs: { led: ['d1'] } }, DEFAULT_ENG_PATH, keys);
  assert.ok('cfg' in ok);
  if ('cfg' in ok) {
    assert.deepEqual([ok.cfg.stages[2].whenZh, ok.cfg.stages[2].steps[0].zh, ok.cfg.stages[2].steps[0].en, ok.cfg.stages[2].steps[1].zh, ok.cfg.pass, ok.cfg.docs],
      ['第 3 – 6 周', '跟两次现场勘测', 'Join two site surveys', DEFAULT_ENG_PATH.stages[2].steps[1].zh, { quiz: 75, exam: 80 }, { led: ['d1'] }]);
    assert.equal(ok.cfg.stages.length, 5);
  }
  for (const bad of [
    { stages: [{ id: 'e0', steps: [{ id: 'self', zh: '' }] }] }, { stages: [{ id: 'e0', zh: ' ' }] }, { stages: [{ id: 'e0', steps: [{ id: 'self', zh: '字'.repeat(301) }] }] },
    { pass: { quiz: 0 } }, { pass: { exam: 101 } }, { pass: { quiz: 79.5 } }, { docs: { nope: ['a'] } }, { docs: { led: Array.from({ length: 21 }, (_, i) => `d${i}`) } },
  ]) {
    const r = cleanEngPath(bad, DEFAULT_ENG_PATH, keys);
    assert.ok('err' in r, JSON.stringify(bad).slice(0, 80));
    if ('err' in r) { assert.match(r.err.zh, CJK); assert.doesNotMatch(r.err.en, CJK); }
  }
});

test('纯计算 · 工程师题库的清单、个人计划的自动排', () => {
  const banks = engBanks([...DEFAULT_ENG_DIRS, { key: 'dabc12', zh: '音响', en: 'Audio' }]);
  assert.deepEqual(banks.map((b) => b.key), ['eng.place', 'eng.dir.led', 'eng.dir.prj', 'eng.dir.tv', 'eng.dir.ctrl', 'eng.dir.dabc12', 'eng.exam'], '技术摸底 1 份 + 每个方向 1 份 + 转正笔试 1 份;加一个方向多一份');
  assert.deepEqual([isEngBank('eng.place'), isEngBank('eng.dir.led'), isEngBank('eng.exam'), isEngBank('eng.dir.'), isEngBank('s1.quiz'), isEngBank('eng.other')], [true, true, true, false, false, false]);
  for (const b of banks) { assert.match(b.zh, /^工程师 · /); assert.doesNotMatch(b.en, CJK); }
  const list = banks.map((b) => ({ key: b.key, zh: b.zh, en: b.en, alias: b.alias }));
  assert.equal(matchBank('工程师 · 产品基础 · LED', list)?.key, 'eng.dir.led');
  assert.equal(matchBank('engineer · product basics · control system', list)?.key, 'eng.dir.ctrl');
  assert.equal(matchBank('转正笔试', list)?.key, 'eng.exam');
  /* 自动排:关 E1 第 2 周、关 E2 从第 3 周铺开、关 E3 倒数第 2 周、转正最后一周 */
  const src: PlanSrc = { novice: true, exitDone: false, mods: [], skills: [], extras: [], exitName: { zh: '转正', en: 'Confirmation' },
    stages: [{ key: 'eng.e1', track: 'eng', sid: 'e1', zh: '', en: '', status: 'open' }, { key: 'eng.e2.led', track: 'eng', sid: 'e2', zh: '', en: '', status: 'open' }, { key: 'eng.e2.ctrl', track: 'eng', sid: 'e2', zh: '', en: '', status: 'open' }, { key: 'eng.e3', track: 'eng', sid: 'e3', zh: '', en: '', status: 'open' }] };
  assert.deepEqual(autoArrange(src, 8).map((x) => [x.kind, x.ref, x.week]), [['stage', 'eng.e1', 2], ['stage', 'eng.e2.led', 3], ['stage', 'eng.e2.ctrl', 5], ['stage', 'eng.e3', 7], ['exit', '', 8]]);
  assert.deepEqual(autoArrange(src, 4).map((x) => x.week), [2, 3, 3, 3, 4], '4 周也排得下');
});

/* ───────────── 准备:职位、带教人、新人期 ───────────── */
let aliceBefore = '';
test('准备 · Eric(Engineer,带教人 PD,新人期 12-24)、Kevin(Junior Engineer,带教人 JM)、Dylan(没选级别,带教人 JM,新人期 12-01)、Alice(PM 线新人)', () => {
  for (const [who, l] of [['JM', 'senior'], ['Skye', 'pm']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: l })), 200, who);
  for (const [who, m] of [['Alice', 'JM'], ['Dylan', 'JM']] as const) assert.equal(status(() => run(BD, { op: 'setMentor', user: who, mentor: m })), 200);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Alice', start: '2026-12-10' })), 200);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Dylan', start: '2026-12-01' })), 200);
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: PD.name, novice: false, confirm: true })), 200);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Eric', start: '2026-12-24' })), 200);
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Kevin', level: 'jr_engineer', mentor: 'JM', novice: false, confirm: true })), 200);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Kevin', start: '2026-12-20' })), 200);
  /* Dylan、Alice 在 PM 路径上先做一点:自评 */
  for (const u of [DYLAN, ALICE]) assert.equal(status(() => run(u, { op: 'mark', key: 's0.self', done: true, answers: { model: 'done' } })), 200, u.name);
  assert.equal(urow('Eric').novice_start, new Date('2026-12-24T00:00:00').getTime());
  aliceBefore = pmPerson('Alice');
});

/* ───────────── 验收 ① ───────────── */
test('验收 ① · Eric 的路径是工程师的关 E0,步骤 = 附录 D;新人期开始日期不变;看不到 PM 的关 0 – 关 4', () => {
  const b = bun(ERIC);
  assert.equal(b.mine, null, '「我的培训」里没有 PM 的关卡');
  const v = b.eng!.mine!;
  assert.equal(v.now, 'e0');
  assert.deepEqual(v.stages.map((s) => [s.id, s.status]), [['e0', 'open'], ['e1', 'locked'], ['e2', 'locked'], ['e3', 'locked'], ['ex', 'locked']]);
  assert.deepEqual(v.stages.map((s) => s.steps.map((x) => x.zh)), DEFAULT_ENG_PATH.stages.map((s) => s.steps.map((x) => x.zh)), '每一关的步骤文字 = 附录 D');
  assert.equal(v.noviceStart, new Date('2026-12-24T00:00:00').getTime(), '新人期开始日期还是 2026-12-24');
  const pv = viewOf(d, 'Eric', NOW);
  /* REQ-108:stages 里只有 PD 在勾选表里勾的 PM 的关(出厂:关 1 · SOP 基础认知);PM 的关 0、关 2 – 关 4 都没有 */
  assert.deepEqual([pv.line, pv.stages.map((s) => s.key), pv.tracks.length, pv.exit?.status, pv.exit?.checks.length, pv.exit?.exam.state, pv.exit?.allPassed], ['eng', ['s1'], 0, 'novice', 0, 'locked', false]);
  assert.ok(pmViewOf(d, 'Eric', NOW).stages.some((s) => s.key === 's0'), 'PM 路径原来的算法还在(改回 PM 线用)');
  /* PD(带教人)那边:待我评估里没有 PM 的「入职定级」,有工程师的 */
  const p = bun(PD);
  assert.equal(p.queue.some((q) => q.user === 'Eric'), false, 'PM 的待评估里没有 Eric');
  assert.deepEqual(p.eng!.queue.filter((q) => q.user === 'Eric').map((q) => [q.kind, q.key, q.ready]), [['place', 'e0.place', false]]);
  assert.equal(p.people.find((x) => x.user === 'Eric')?.eng?.now, 'e0');
  assert.equal(p.overdue.some((x) => x.user === 'Eric'), false);
  assert.equal(p.place.rows.some((x) => x.user === 'Eric'), false, 'PM 的入职定级五步里没有 Eric');
  /* 别人看不到:Skye(不是带教人)、Alice */
  for (const u of [SKYE, ALICE]) { const x = bun(u); assert.equal(x.eng, null, u.name); assert.equal(x.people.some((y) => y.user === 'Eric'), false); }
  assert.equal(bun(JM).eng!.queue.some((q) => q.user === 'Eric'), false, 'JM 不是 Eric 的带教人');
  assert.equal(bun(JM).eng!.queue.some((q) => q.user === 'Kevin'), true, 'JM 带 Kevin');
  /* 每周带教名单:工程师默认不在(REQ-107 2.8) */
  assert.deepEqual(coachees(d).map((c) => c.name).sort(), ['Alice', 'Dylan'], '每周带教名单里只有 PM 线的新人');
});

/* ───────────── 验收 ②、⑧ ───────────── */
test('验收 ② · 技术摸底题库是空的:带教人填不了定级结果;PD 跳过要写原因;⑧ 不是带教人的 PM → 403', () => {
  const place = (me: Who, who: string, o: Record<string, unknown> = {}) => run(me, { op: 'engPlace', user: who, level: 'jr_engineer', dirs: ['led', 'ctrl'], weeks: 8, ...o });
  /* 本人自评:每个方向都要选 */
  assert.equal(status(() => run(ERIC, { op: 'engSelf', levels: { led: 1 } })), 400);
  two(msg(() => run(ERIC, { op: 'engSelf', levels: { led: 1 } })));
  assert.equal(status(() => run(ERIC, { op: 'engSelf', levels: { led: 5, prj: 0, tv: 0, ctrl: 0 } })), 400, '自评只有 0 – 4');
  assert.equal(status(() => run(ERIC, { op: 'engSelf', levels: { led: 2, prj: 0, tv: 0, ctrl: 1 } })), 200);
  assert.deepEqual(st('Eric', 'e0.self').history.at(-1)?.data, { led: 2, prj: 0, tv: 0, ctrl: 1 });
  assert.equal(status(() => run(ALICE, { op: 'engSelf', levels: { led: 2, prj: 0, tv: 0, ctrl: 1 } })), 403, 'PM 线的人不在工程师路径上');
  /* 面谈:只有带教人、PD / BD 能签 */
  for (const u of [SKYE, JM, ALICE, ERIC, KEVIN]) assert.equal(status(() => run(u, { op: 'engSign', user: 'Eric', key: 'e0.talk' })), 403, `${u.name} 不是 Eric 的带教人`);
  two(msg(() => run(SKYE, { op: 'engSign', user: 'Eric', key: 'e0.talk' })));
  assert.equal(st('Eric', 'e0.talk').state, 'todo', '403 的请求没有写进去');
  assert.equal(status(() => run(PD, { op: 'engSign', user: 'Eric', key: 'e0.talk', comment: '做过两个 LED 项目的安装' })), 200);
  assert.equal(status(() => run(PD, { op: 'engSign', user: 'Eric', key: 'e0.talk' })), 400, '签过了');
  /* 技术摸底:题库空 → 学员考不了、带教人填不了 */
  assert.equal(st('Eric', 'e0.test').state, 'nobank');
  assert.equal(status(() => quizForLearner(ERIC as never, ENG_BANK_PLACE, clock)), 409);
  assert.equal(status(() => place(PD, 'Eric')), 409, '技术摸底没做也没跳过:填不了');
  assert.match(msg(() => place(PD, 'Eric')), /技术摸底还没做,也没有跳过/);
  two(msg(() => place(PD, 'Eric')));
  assert.equal(count('ep_place'), 0);
  /* 跳过:只有 PD / BD,而且要写原因 */
  assert.equal(status(() => run(JM, { op: 'engSkip', user: 'Kevin', key: 'e0.test', reason: '题库还没建' })), 403, '带教人不能跳过');
  assert.equal(status(() => run(SKYE, { op: 'engSkip', user: 'Eric', key: 'e0.test', reason: '题库还没建' })), 403);
  assert.equal(status(() => run(PD, { op: 'engSkip', user: 'Eric', key: 'e0.test' })), 400, '不写原因不能跳过');
  assert.equal(status(() => run(PD, { op: 'engSkip', user: 'Eric', key: 'e0.test', reason: ' ' })), 400);
  two(msg(() => run(PD, { op: 'engSkip', user: 'Eric', key: 'e0.test', reason: '' })));
  assert.equal(st('Eric', 'e0.test').state, 'nobank');
  assert.equal(status(() => run(BD, { op: 'engSkip', user: 'Eric', key: 'e0.test', reason: '题库还没建,先按面谈定' })), 200);
  const t = st('Eric', 'e0.test');
  assert.deepEqual([t.state, t.history.at(-1)?.note, t.history.at(-1)?.by], ['waived', '题库还没建,先按面谈定', 'BD'], '留记录:谁、原因');
  assert.equal(st('Eric', 'e0.place').state, 'todo');
  assert.equal(bun(PD).eng!.queue.find((q) => q.user === 'Eric' && q.kind === 'place')?.ready, true);
  /* ⑧ 不是他带教人的 PM 调定级、签核 → 403 */
  for (const u of [SKYE, JM, ALICE]) assert.equal(status(() => place(u, 'Eric')), 403, u.name);
  assert.equal(count('ep_place'), 0);
});

/* ───────────── 验收 ③ ───────────── */
let planId = 0;
test('验收 ③ · 定级(Junior Engineer、LED + 中控、8 周)→ 职位级别变成 Junior Engineer;生成个人计划草稿;PD 定稿后学习期按 8 周算', () => {
  const place = (o: Record<string, unknown>) => run(PD, { op: 'engPlace', user: 'Eric', level: 'jr_engineer', dirs: ['led', 'ctrl'], weeks: 8, ...o });
  assert.deepEqual(startLevels(d).map((p) => p.key), ['jr_engineer', 'engineer'], '起步级别只有 Junior Engineer / Engineer');
  for (const bad of [{ level: 'sr_engineer' }, { level: 'coord' }, { dirs: [] }, { dirs: ['led', 'prj', 'tv', 'ctrl', 'x'] }, { dirs: ['nope'] }, { weeks: 3 }, { weeks: 17 }, { weeks: 8.5 }, { levels: { led: 3 } }, { levels: { nope: 1 } }]) {
    assert.equal(status(() => place(bad)), 400, JSON.stringify(bad));
    two(msg(() => place(bad)));
  }
  assert.equal(count('ep_place'), 0);
  const before = pmTables();
  const r = place({ levels: { led: 1 }, comment: '装过 LED,没碰过中控' }).result as { plan: number | null; planExists: boolean; level: string; weeks: number };
  assert.deepEqual([r.level, r.weeks, r.planExists], ['jr_engineer', 8, false]);
  planId = r.plan as number;
  assert.equal(urow('Eric').pm_level, 'jr_engineer', '职位级别变成 Junior Engineer');
  assert.equal(urow('Eric').novice_start, new Date('2026-12-24T00:00:00').getTime());
  const v = ev('Eric');
  assert.deepEqual([v.place?.level, v.place?.dirs, v.place?.weeks, v.place?.plan, v.dirs, v.now], ['jr_engineer', ['led', 'ctrl'], 8, planId, ['led', 'ctrl'], 'e1']);
  assert.deepEqual(v.stages.map((s) => s.status), ['passed', 'open', 'open', 'open', 'locked']);
  /* 定级时直接给的级别:写进工程师矩阵,来源「关卡」 */
  assert.deepEqual(lv('Eric'), { led: 1 });
  assert.deepEqual(engLog(d, 'Eric').map((x) => [x.dir, x.from, x.to, x.source, x.by]), [['led', 0, 1, 'stage', PD.name]]);
  assert.equal(st('Eric', 'e1.quiz.led').state, 'exempt', '定级时已经「了解」的方向不用再考产品基础');
  assert.equal(pmTables(), before, 'PM 路径的表一行没动');
  assert.equal(status(() => place({})), 400, '已经定过级了');
  /* 个人计划草稿:工程师的关 */
  const pl = bun(PD).plans.Eric.cur!;
  assert.deepEqual([pl.id, pl.status, pl.weeks], [planId, 'draft', 8]);
  /* REQ-108:勾选表出厂开着 M0 → 这个模块算开给每个工程师,自动排的草稿里第 1 周多这一格(和 PM 的排法一样;可以在草稿里拿掉) */
  assert.deepEqual(pl.cells.map((c) => [c.kind, c.ref, c.zh, c.week]), [['mod', 'M0', 'M0 五问汇报 + 四问授权', 1], ['stage', 'eng.e1', '关 E1 · 基础', 2], ['stage', 'eng.e2.led', '关 E2 · LED', 3], ['stage', 'eng.e2.ctrl', '关 E2 · 中控', 5], ['stage', 'eng.e3', '关 E3 · 独立出方案', 7], ['exit', '', '转正', 8]]);
  assert.match(pl.log[0].zh, /工程师入职定级/);
  /* 定稿前:学习期按定级时选的 8 周、从入职那天算;定稿后:按计划 */
  const x0 = viewOf(d, 'Eric', clock).exit!;
  assert.deepEqual([x0.weeks, !!x0.byPlan], [8, false]);
  assert.equal(status(() => run(JM, { op: 'planFinal', plan: planId })), 403, '定稿只有 PD / BD');
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: planId })), 200);
  const x1 = viewOf(d, 'Eric', clock).exit!;
  assert.deepEqual([x1.weeks, x1.byPlan, x1.status], [8, true, 'novice'], 'PD 定稿后学习期按 8 周算');
  assert.equal(bun(ERIC).myPlan.cur?.cells.length, 6, '5 格工程师的关 + 转正,加 REQ-108 出厂勾着的 M0');
  /* Kevin(带教人 JM,不是 PD / BD):走到可以定级,由 JM 填 —— 定成 Engineer、3 个方向、12 周 */
  assert.equal(status(() => run(KEVIN, { op: 'engSelf', levels: { led: 0, prj: 0, tv: 0, ctrl: 0 } })), 200);
  assert.equal(status(() => run(JM, { op: 'engSign', user: 'Kevin', key: 'e0.talk' })), 200);
  assert.equal(status(() => run(PD, { op: 'engSkip', user: 'Kevin', key: 'e0.test', reason: '题库还没建' })), 200);
  assert.equal(status(() => run(JM, { op: 'engPlace', user: 'Kevin', level: 'engineer', dirs: ['prj', 'tv', 'led'], weeks: 12 })), 200);
  assert.equal(urow('Kevin').pm_level, 'engineer');
  assert.deepEqual([ev('Kevin').dirs, ev('Kevin').place?.weeks], [['prj', 'tv', 'led'], 12]);
});

/* ───────────── 验收 ④ ───────────── */
test('验收 ④ · 关 E1:中控题库 8 题考 80 分以上 →「了解」,来源「关卡」;LED / 投影题库空 →「题库还没有题」,PD「算通过」要写原因', () => {
  /* 题库:只有 PD / BD 能改 */
  for (const u of [JM, SKYE, ERIC]) assert.equal(status(() => quizForMaintainer(u as never, 'eng.dir.ctrl', clock)), 403, u.name);
  assert.equal(status(() => saveQuizAs(JM as never, 'eng.dir.ctrl', { questions: Q(8) }, clock)), 403);
  assert.equal(status(() => quizForMaintainer(PD as never, 'eng.dir.nope', clock)), 400);
  assert.equal(st('Eric', 'e1.quiz.ctrl').state, 'nobank');
  assert.equal(status(() => quizForLearner(ERIC as never, 'eng.dir.ctrl', clock)), 409, '题库空:考不了');
  assert.match(msg(() => run(ERIC, { op: 'engQuiz', key: 'e1.quiz.ctrl', answers: {} })), /题库还没有题/);
  assert.equal(status(() => fill('eng.dir.ctrl', 8)), 200);
  const m = quizForMaintainer(BD as never, 'eng.dir.ctrl', clock);
  assert.deepEqual([m.step.zh, m.questions.length, m.defaultPass], ['工程师 · 产品基础 · 中控', 8, 80]);
  assert.equal(bun(PD).eng!.banks.find((b) => b.key === 'eng.dir.ctrl')?.n, 8);
  assert.equal(bun(JM).eng!.banks.length, 0, '题库几题只给 PD / BD');
  /* 学员拿题:没有答案 */
  const q = quizForLearner(ERIC as never, 'eng.dir.ctrl', clock);
  assert.deepEqual([q.questions.length, q.passScore, q.questions.every((x) => x.answer.length === 0)], [8, 80, true]);
  assert.equal(status(() => quizForLearner(KEVIN as never, 'eng.dir.ctrl', clock)), 400, 'Kevin 没选中控');
  assert.equal(status(() => quizForLearner(ALICE as never, 'eng.dir.ctrl', clock)), 409, 'PM 线的人拿不到');
  /* 5 / 8 = 63 分:没过,可以再考;7 / 8 = 88 分:通过 */
  let r = run(ERIC, { op: 'engQuiz', key: 'e1.quiz.ctrl', answers: answers('eng.dir.ctrl', 5) }).result as { score: number; passed: boolean };
  assert.deepEqual([r.score, r.passed, st('Eric', 'e1.quiz.ctrl').state, lv('Eric').ctrl ?? 0], [63, false, 'failed', 0]);
  r = run(ERIC, { op: 'engQuiz', key: 'e1.quiz.ctrl', answers: answers('eng.dir.ctrl', 7) }).result as { score: number; passed: boolean };
  assert.deepEqual([r.score, r.passed], [88, true]);
  assert.equal(lv('Eric').ctrl, 1, '工程师矩阵中控自动变「了解」');
  const log = engLog(d, 'Eric').find((x) => x.dir === 'ctrl')!;
  assert.deepEqual([log.from, log.to, log.source, log.by], [0, 1, 'stage', 'Eric'], '记录来源是「关卡」');
  assert.match(log.reason, /产品基础测验通过\(88 分\)/);
  assert.equal(status(() => run(ERIC, { op: 'engQuiz', key: 'e1.quiz.ctrl', answers: {} })), 400, '已经通过了');
  assert.deepEqual(st('Eric', 'e1.quiz.ctrl').history.map((h) => [h.status, h.score]), [['failed', 63], ['passed', 88]], '每次都留记录');
  /* Kevin 的投影:题库空 → PD「算通过」要写原因;带教人不行 */
  assert.equal(st('Kevin', 'e1.quiz.prj').state, 'nobank');
  assert.equal(status(() => run(JM, { op: 'engSkip', user: 'Kevin', key: 'e1.quiz.prj', reason: '题库还没建' })), 403);
  assert.equal(status(() => run(PD, { op: 'engSkip', user: 'Kevin', key: 'e1.quiz.prj', reason: '' })), 400);
  assert.equal(lv('Kevin').prj ?? 0, 0);
  assert.equal(status(() => run(PD, { op: 'engSkip', user: 'Kevin', key: 'e1.quiz.prj', reason: '投影题库下个月才出' })), 200);
  assert.deepEqual([st('Kevin', 'e1.quiz.prj').state, lv('Kevin').prj], ['waived', 1], '算通过 → 投影「了解」');
  const k = engLog(d, 'Kevin').find((x) => x.dir === 'prj')!;
  assert.deepEqual([k.source, k.by], ['stage', PD.name]);
  assert.match(k.reason, /算通过.*投影题库下个月才出/);
  /* 题库有题了就不能「算通过」:让他考 */
  assert.equal(status(() => fill('eng.dir.tv', 8)), 200);
  assert.equal(status(() => run(PD, { op: 'engSkip', user: 'Kevin', key: 'e1.quiz.tv', reason: '不考了' })), 409);
  two(msg(() => run(PD, { op: 'engSkip', user: 'Kevin', key: 'e1.quiz.tv', reason: '不考了' })));
  /* 读文档:没挂文档的方向显示「还没有挂文档」,不挡过关;AV 平台:带教人签核 */
  assert.equal(st('Eric', 'e1.docs.led').state, 'nodocs');
  assert.equal(status(() => run(ERIC, { op: 'engMark', key: 'e1.docs.led', done: true })), 400, '没挂文档:没有可以勾的');
  assert.equal(status(() => run(ERIC, { op: 'engSubmit', key: 'e1.av', note: '出了一份会议室方案' })), 200);
  assert.deepEqual(bun(PD).eng!.queue.filter((x) => x.user === 'Eric').map((x) => [x.kind, x.note]), [['av', '出了一份会议室方案']]);
  assert.equal(status(() => run(SKYE, { op: 'engSign', user: 'Eric', key: 'e1.av' })), 403);
  assert.equal(status(() => run(PD, { op: 'engSign', user: 'Eric', key: 'e1.av', comment: '可以' })), 200);
  assert.deepEqual([st('Eric', 'e1.av').state, stage('Eric', 'e1').status, ev('Eric').now], ['passed', 'passed', 'e2'], '关 E1 过了');
});

/* ───────────── 验收 ⑤、⑧ ───────────── */
test('验收 ⑤ · 关 E2:提交三样 → 带教人的「待我评估」;退回一样 → 学员看到原因、可以再交;三样都签核 → LED「可协助」;⑧ 别人签核 → 403', () => {
  assert.equal(status(() => run(ERIC, { op: 'engSubmit', key: 'e2.led.survey', note: '' })), 400, '要写说明');
  two(msg(() => run(ERIC, { op: 'engSubmit', key: 'e2.led.survey', note: '' })));
  assert.equal(status(() => run(ERIC, { op: 'engSubmit', key: 'e2.prj.survey', note: '没选的方向' })), 400);
  assert.equal(status(() => run(KEVIN, { op: 'engSubmit', key: 'e2.led.survey', note: 'Kevin 自己的' })), 200);
  const ids: Record<string, number> = {};
  for (const [k, note] of [['survey', '跟了 A 项目的勘测,清单在共享盘'], ['drawing', '照 B 项目画了一份'], ['equip', '和供应商核对了参数和交期']] as const) {
    ids[k] = (run(ERIC, { op: 'engSubmit', key: `e2.led.${k}`, note, project: 'A 项目', path: '\\\\nas\\eng\\eric' }).result as { id: number }).id;
  }
  assert.equal(status(() => run(ERIC, { op: 'engSubmit', key: 'e2.led.survey', note: '再交一次' })), 400, '已经交了,等签核');
  const q = bun(PD).eng!.queue.filter((x) => x.user === 'Eric');
  assert.deepEqual(q.map((x) => [x.kind, x.key, x.dir, x.project, x.path]), ['survey', 'drawing', 'equip'].map((k) => ['task', `e2.led.${k}`, 'led', 'A 项目', '\\\\nas\\eng\\eric']), '出现在带教人的「待我评估」');
  assert.equal(bun(JM).eng!.queue.some((x) => x.user === 'Eric'), false, 'JM 不是 Eric 的带教人:看不到');
  assert.equal(bun(JM).eng!.queue.filter((x) => x.user === 'Kevin' && x.kind === 'task').length, 1);
  /* ⑧ 不是他带教人的 PM 调签核接口 → 403(通过、退回都不行;本人也不行) */
  for (const u of [SKYE, JM, ALICE, ERIC]) {
    assert.equal(status(() => run(u, { op: 'engReview', id: ids.survey, ok: true })), 403, `${u.name} 签核通过`);
    assert.equal(status(() => run(u, { op: 'engReview', id: ids.survey, ok: false, comment: '不行' })), 403, `${u.name} 退回`);
  }
  two(msg(() => run(SKYE, { op: 'engReview', id: ids.survey, ok: true })));
  assert.equal(status(() => run(SKYE, { op: 'engReview', id: 999999, ok: true })), 403, '不存在的也是 403(不告诉他有没有)');
  assert.deepEqual(stage('Eric', 'e2').dirs[0].steps.map((s) => s.state), ['submitted', 'submitted', 'submitted'], '403 的请求没有写进去');
  /* 退回要写原因;学员看到原因,可以重新提交 */
  assert.equal(status(() => run(PD, { op: 'engReview', id: ids.drawing, ok: false })), 400);
  assert.equal(status(() => run(PD, { op: 'engReview', id: ids.drawing, ok: false, comment: '机位尺寸没标,补上再交' })), 200);
  const mine = bun(ERIC).eng!.mine!;
  const dr = eStep(mine, 'e2.led.drawing')!.step;
  assert.deepEqual([dr.state, dr.history.at(-1)?.comment, dr.history.at(-1)?.doneBy], ['returned', '机位尺寸没标,补上再交', PD.name], 'Eric 看到退回原因');
  assert.equal(status(() => run(PD, { op: 'engReview', id: ids.drawing, ok: true })), 400, '这一份已经处理过了');
  assert.equal(status(() => run(PD, { op: 'engReview', id: ids.survey, ok: true, comment: '清单填得全' })), 200);
  assert.equal(status(() => run(BD, { op: 'engReview', id: ids.equip, ok: true })), 200, 'PD / BD 也能签');
  assert.equal(lv('Eric').led, 1, '三样还没齐:级别不变');
  const again = (run(ERIC, { op: 'engSubmit', key: 'e2.led.drawing', note: '尺寸补上了' }).result as { id: number }).id;
  assert.equal(status(() => run(PD, { op: 'engReview', id: again, ok: true })), 200);
  assert.equal(lv('Eric').led, 2, '三样都签核 → LED 变「可协助」');
  const log = engLog(d, 'Eric').filter((x) => x.dir === 'led').at(0)!;
  assert.deepEqual([log.from, log.to, log.source], [1, 2, 'stage']);
  assert.deepEqual(eStep(ev('Eric'), 'e2.led.drawing')!.step.history.map((h) => h.status), ['returned', 'passed'], 'PD / BD 在档案里能看到每一份提交');
  /* Kevin 的带教人 JM(不是 PD / BD)可以签自己带的人 */
  const kid = bun(JM).eng!.queue.find((x) => x.user === 'Kevin' && x.kind === 'task')!.id;
  assert.equal(status(() => run(JM, { op: 'engReview', id: kid, ok: true })), 200);
  assert.equal(status(() => run(SKYE, { op: 'engAddDir', user: 'Kevin', dir: 'ctrl' })), 403);
});

/* ───────────── 验收 ⑥ ───────────── */
test('验收 ⑥ · 关 E3:不勾「我只审、没有替他改」不能签核通过;通过后 LED「可独立」', () => {
  assert.equal(status(() => run(ERIC, { op: 'engSubmit', key: 'e3.solo.ctrl', note: '中控还没到可协助' })), 409, '方向没到「可协助」:交不了');
  two(msg(() => run(ERIC, { op: 'engSubmit', key: 'e3.solo.ctrl', note: '中控还没到可协助' })));
  const id = (run(ERIC, { op: 'engSubmit', key: 'e3.solo.led', note: 'C 项目:勘测、方案、图纸、设备核对都是我做的', project: 'C 项目' }).result as { id: number }).id;
  assert.deepEqual(bun(PD).eng!.queue.filter((x) => x.user === 'Eric').map((x) => [x.kind, x.key]), [['solo', 'e3.solo.led']]);
  assert.equal(status(() => run(PD, { op: 'engReview', id, ok: true })), 400, '不勾不能通过');
  assert.match(msg(() => run(PD, { op: 'engReview', id, ok: true, own: false })), /我只审、没有替他改/);
  two(msg(() => run(PD, { op: 'engReview', id, ok: true })));
  assert.equal(lv('Eric').led, 2);
  assert.equal(status(() => run(SKYE, { op: 'engReview', id, ok: true, own: true })), 403);
  assert.equal(status(() => run(PD, { op: 'engReview', id, ok: true, own: true, comment: '我只看了一遍' })), 200);
  assert.equal(lv('Eric').led, 3, 'LED 变「可独立」');
  assert.deepEqual([st('Eric', 'e3.solo.led').history.at(-1)?.data, stage('Eric', 'e3').status], [{ own: true }, 'passed']);
  assert.deepEqual(engLog(d, 'Eric').filter((x) => x.dir === 'led').at(0)?.source, 'stage');
});

/* ───────────── 验收 ⑦ ───────────── */
test('验收 ⑦ · 转正:只有 1 个方向「可独立」→ 两项都是灰的;满足后笔试 80 分 + PD 面谈 → 已转正', () => {
  fill(ENG_BANK_EXAM, 10);
  assert.deepEqual([ev('Eric').pre, stage('Eric', 'ex').status, stage('Eric', 'ex').list.map((x) => x.state)], [{ indep: 1, assist: 1, met: false }, 'locked', ['locked', 'locked']], '中控只是「了解」:前提不满足');
  assert.equal(status(() => quizForLearner(ERIC as never, ENG_BANK_EXAM, clock)), 409);
  assert.equal(status(() => run(ERIC, { op: 'engQuiz', key: 'ex.exam', answers: answers(ENG_BANK_EXAM, 10) })), 409);
  assert.equal(status(() => run(PD, { op: 'engSign', user: 'Eric', key: 'ex.talk', comment: '可以转正' })), 409);
  two(msg(() => run(PD, { op: 'engSign', user: 'Eric', key: 'ex.talk', comment: '可以转正' })));
  assert.equal(bun(PD).eng!.queue.some((x) => x.kind === 'xtalk'), false);
  /* 中控做完三样 →「可协助」→ 前提满足 */
  for (const k of ['survey', 'drawing', 'equip']) {
    const id = (run(ERIC, { op: 'engSubmit', key: `e2.ctrl.${k}`, note: `中控 ${k} 做了` }).result as { id: number }).id;
    assert.equal(status(() => run(PD, { op: 'engReview', id, ok: true })), 200);
  }
  assert.deepEqual([lv('Eric'), ev('Eric').pre.met, stage('Eric', 'ex').list.map((x) => x.state)], [{ led: 3, ctrl: 2 }, true, ['todo', 'todo']]);
  assert.deepEqual(bun(PD).eng!.queue.filter((x) => x.user === 'Eric').map((x) => [x.kind, x.ready]), [['xtalk', false]], 'PD 面谈进 PD / BD 的待办');
  /* 笔试:70 分没过可以再考;PD 面谈:只有 PD / BD,要写结论 */
  let r = run(ERIC, { op: 'engQuiz', key: 'ex.exam', answers: answers(ENG_BANK_EXAM, 7) }).result as { score: number; passed: boolean };
  assert.deepEqual([r.score, r.passed, getProbation(d, 'Eric')?.status ?? null], [70, false, null]);
  for (const u of [JM, SKYE, ERIC]) assert.equal(status(() => run(u, { op: 'engSign', user: 'Eric', key: 'ex.talk', comment: '可以' })), 403, `${u.name} 不能签 PD 面谈`);
  assert.equal(status(() => run(PD, { op: 'engSign', user: 'Eric', key: 'ex.talk', comment: '' })), 400, '要写一句结论');
  assert.equal(status(() => run(PD, { op: 'engSign', user: 'Eric', key: 'ex.talk', ok: false, comment: '方案讲不清楚,下个月再谈' })), 200);
  assert.deepEqual([st('Eric', 'ex.talk').state, getProbation(d, 'Eric')?.status ?? null], ['failed', null], '没通过:留记录,可以再来');
  assert.equal(status(() => run(BD, { op: 'engSign', user: 'Eric', key: 'ex.talk', comment: '这次讲清楚了,同意转正' })), 200);
  assert.equal(getProbation(d, 'Eric')?.status ?? null, null, '笔试还没过:还没转正');
  r = run(ERIC, { op: 'engQuiz', key: 'ex.exam', answers: answers(ENG_BANK_EXAM, 8) }).result as { score: number; passed: boolean };
  assert.deepEqual([r.score, r.passed], [80, true]);
  const p = getProbation(d, 'Eric')!;
  assert.equal(p.status, 'confirmed', '两项都通过 → 已转正');
  assert.match(p.note, /工程师转正.*Junior Engineer/);
  assert.equal(urow('Eric').pm_level, 'jr_engineer', '职位级别 = 定级时选的那一级');
  const v = ev('Eric');
  assert.deepEqual([v.status, v.live, v.stages.map((s) => s.status)], ['confirmed', false, ['passed', 'passed', 'passed', 'passed', 'passed']]);
  assert.deepEqual(st('Eric', 'ex.talk').history.map((h) => [h.status, h.by]), [['failed', PD.name], ['passed', 'BD']], '每次留记录');
  assert.equal(viewOf(d, 'Eric', clock).exit?.status, 'confirmed');
  assert.equal(bun(PD).plans.Eric.cur, null, '转正 → 个人计划自动结束、存档');
  assert.equal(bun(PD).plans.Eric.past[0].endReason, 'exit');
  assert.equal(bun(PD).eng!.queue.some((x) => x.user === 'Eric'), false);
  /* 转正以后只读 */
  assert.equal(status(() => run(ERIC, { op: 'engSubmit', key: 'e2.led.survey', note: '再交' })), 409);
  assert.equal(status(() => run(PD, { op: 'engAddDir', user: 'Eric', dir: 'prj' })), 409);
});

/* ───────────── 验收 ⑨ ───────────── */
test('验收 ⑨ · Dylan 被选成 Junior Engineer 的那一刻换到关 E0;新人期开始日期不变;档案里有「PM 路径上的历史记录」', () => {
  const start = urow('Dylan').novice_start;
  const pm = viewOf(d, 'Dylan', clock);
  assert.ok(pm.stages.some((s) => s.key === 's0' && s.status === 'open'), '还没选级别:在 PM 的关 0');
  assert.equal(pm.line, undefined);
  assert.equal(engViewOf(d, 'Dylan'), null);
  assert.equal(profileFor(d, JM as never, 'Dylan', clock).pmHistory, null, 'PM 线上的人没有这一块');
  assert.ok(bun(JM).queue.some((q) => q.user === 'Dylan' && q.kind === 'placement'), 'JM 的待评估里有 Dylan 的 PM 入职定级');
  const before = pmTables();
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  const v = bun(DYLAN).eng!.mine!;
  assert.deepEqual([v.now, v.stages[0].status, v.noviceStart], ['e0', 'open', start], '换到关 E0,新人期开始日期还是 2026-12-01');
  assert.equal(urow('Dylan').novice_start, new Date('2026-12-01T00:00:00').getTime());
  assert.equal(bun(DYLAN).mine, null);
  assert.equal(pmTables(), before, 'PM 路径的记录一条没删');
  assert.equal(bun(JM).queue.some((q) => q.user === 'Dylan'), false, 'PM 的待评估里没有了');
  assert.deepEqual(bun(JM).eng!.queue.filter((q) => q.user === 'Dylan').map((q) => q.kind), ['place'], '换成工程师的定级');
  const h = profileFor(d, JM as never, 'Dylan', clock).pmHistory!;
  assert.ok(h, '带教人看得到历史记录');
  const s0 = h.stages.find((s) => s.key === 's0')!;
  assert.deepEqual([s0.status, s0.steps[0].state, h.n.marks], ['open', 'done', 1], '以前的内容:关 0 的自评做了');
  assert.ok(profileFor(d, DYLAN as never, 'Dylan', clock).pmHistory, '本人也看得到');
  assert.equal(status(() => profileFor(d, SKYE as never, 'Dylan', clock)), 403, 'Skye 不是带教人:打不开');
  assert.equal(profileFor(d, PD as never, 'Kevin', clock).pmHistory, null, 'Kevin 在 PM 路径上没有记录:不显示这一块');
});

/* ───────────── 验收 ⑩ ───────────── */
test('验收 ⑩ · 改回 PM 线:回到 PM 路径原来的进度;再改回工程师线:工程师路径的进度还在', () => {
  const pmBefore = JSON.stringify(pmViewOf(d, 'Dylan', NOW));
  assert.equal(status(() => run(DYLAN, { op: 'engSelf', levels: { led: 2, prj: 2, tv: 2, ctrl: 2 } })), 200);
  assert.equal(status(() => run(JM, { op: 'engSign', user: 'Dylan', key: 'e0.talk' })), 200);
  const engBefore = JSON.stringify(engViewOf(d, 'Dylan'));
  const recs = table('ep_rec');
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'coord', confirm: true })), 200);
  assert.equal(engViewOf(d, 'Dylan'), null);
  assert.equal(JSON.stringify(viewOf(d, 'Dylan', NOW)), pmBefore, '回到 PM 路径原来的进度(和换线以前一模一样)');
  assert.ok(bun(JM).queue.some((q) => q.user === 'Dylan' && q.kind === 'placement'));
  assert.equal(bun(DYLAN).eng, null);
  assert.equal(status(() => run(DYLAN, { op: 'engSelf', levels: { led: 2, prj: 2, tv: 2, ctrl: 2 } })), 403, '在 PM 线上:工程师的操作做不了');
  assert.equal(table('ep_rec'), recs, '工程师路径的记录留着');
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  assert.equal(JSON.stringify(engViewOf(d, 'Dylan')), engBefore, '工程师路径的进度也还在');
  assert.equal(JSON.stringify(pmViewOf(d, 'Dylan', NOW)), pmBefore);
});

/* ───────────── 验收 ⑪ ───────────── */
test('验收 ⑪ · PM 线的新人(Alice):关卡、状态、待办和工程师这边开工以前完全一样;PM 线的人 viewOf = 原来的算法', () => {
  assert.equal(pmPerson('Alice'), aliceBefore);
  for (const n of ['Alice', 'JM', 'Skye']) assert.equal(JSON.stringify(viewOf(d, n, NOW)), JSON.stringify(pmViewOf(d, n, NOW)), n);
  assert.equal(viewOf(d, 'Alice', NOW).eng, undefined);
  const b = bun(ALICE);
  assert.ok(b.mine && b.mine.stages.some((s) => s.key === 's0'));
  assert.equal(b.eng, null);
  /* PM 的题库清单、PM 学员拿题都没变 */
  assert.equal(bankList(bun(PD).config as never).some((x) => x.key.startsWith('eng.')), false);
  assert.equal(status(() => quizForLearner(ALICE as never, 's1.quiz', clock)), 409, '关 1 没解锁(和以前一样)');
});

/* ───────────── 验收 ⑫ ───────────── */
test('验收 ⑫ ·「工程师路径」设置:改一步的文字 → 工程师页面跟着变;「恢复出厂」回到附录 D;只有 PD / BD', () => {
  for (const u of [JM, SKYE, ERIC, DYLAN]) {
    assert.equal(status(() => run(u, { op: 'engCfg', value: { pass: { quiz: 60 } } })), 403, u.name);
    assert.equal(status(() => run(u, { op: 'engCfgReset' })), 403, u.name);
  }
  two(msg(() => run(JM, { op: 'engCfg', value: {} })));
  assert.equal(count('tr_config', 'WHERE key = ?', ENG_PATH_KEY), 0, '没改过:没有这一行');
  assert.equal(status(() => run(PD, { op: 'engCfg', value: { stages: [{ id: 'e0', whenZh: '入职 3 天内', steps: [{ id: 'self', zh: '自评:每个技术方向会到什么程度', en: 'Self-assessment for every direction' }] }], pass: { quiz: 75 } } })), 200);
  const v = bun(DYLAN).eng!;
  assert.deepEqual([v.mine!.stages[0].steps[0].zh, v.mine!.stages[0].list[0].zh, v.mine!.stages[0].list[0].en, v.mine!.stages[0].whenZh, v.cfg.pass.quiz], ['自评:每个技术方向会到什么程度', '自评:每个技术方向会到什么程度', 'Self-assessment for every direction', '入职 3 天内', 75], '工程师页面上跟着变');
  assert.equal(status(() => run(PD, { op: 'engCfg', value: { stages: [{ id: 'e0', steps: [{ id: 'self', zh: '' }] }] } })), 400);
  assert.equal(status(() => run(PD, { op: 'engCfg', value: { docs: { led: ['没有这篇'] } } })), 400, '只能挂知识库里有的文档');
  /* 挂文档:知识库里有的;学员勾「读完了」 */
  d.prepare("INSERT INTO kb_docs (id, title, created_at, updated_at) VALUES ('t107-doc', 'LED 安装流程', ?, ?)").run(clock, clock);
  assert.equal(status(() => run(PD, { op: 'engCfg', value: { docs: { prj: ['t107-doc'] } } })), 200);
  const kd = st('Kevin', 'e1.docs.prj');
  assert.deepEqual([kd.state, kd.docs], ['todo', [{ id: 't107-doc', title: 'LED 安装流程' }]]);
  assert.equal(status(() => run(KEVIN, { op: 'engMark', key: 'e1.docs.prj', done: true })), 200);
  assert.equal(st('Kevin', 'e1.docs.prj').state, 'passed');
  assert.equal(status(() => run(KEVIN, { op: 'engMark', key: 'e1.docs.prj', done: false })), 200);
  assert.equal(st('Kevin', 'e1.docs.prj').state, 'todo');
  /* 恢复出厂:文字、时间、及格线回到附录 D;挂的文档不动 */
  assert.equal(status(() => run(BD, { op: 'engCfgReset' })), 200);
  const c = readEngPath(d);
  assert.deepEqual([c.stages, c.pass, c.docs], [DEFAULT_ENG_PATH.stages, DEFAULT_ENG_PATH.pass, { prj: ['t107-doc'] }]);
  assert.equal(bun(DYLAN).eng!.mine!.stages[0].steps[0].zh, DEFAULT_ENG_PATH.stages[0].steps[0].zh);
  assert.equal(status(() => run(PD, { op: 'engCfg', value: { docs: {} } })), 200);
  assert.equal(count('tr_config', 'WHERE key = ?', ENG_PATH_KEY), 0, '和出厂一样:不留这一行');
});

/* ───────────── 其它 ───────────── */
test('题库 · 新加技术方向自动多一份空的产品基础题库;上传 Excel 时认得工程师题库的名字;加开 / 移除方向', () => {
  assert.equal(status(() => engAct(d, PD, { op: 'dirAdd', zh: '音响', en: 'Audio' }, clock)), 200);
  const nd = engBankRefs(d).find((b) => b.zh === '工程师 · 产品基础 · 音响')!;
  assert.ok(nd && isEngBank(nd.key), '多了一份');
  assert.equal(bun(PD).eng!.banks.find((b) => b.key === nd.key)?.n, 0, '空的');
  assert.equal(quizForMaintainer(PD as never, nd.key, clock).questions.length, 0);
  const dk = nd.dir!;
  /* 加开一个方向:带教人、PD / BD;别人 403 */
  assert.equal(status(() => run(SKYE, { op: 'engAddDir', user: 'Kevin', dir: dk })), 403);
  assert.equal(status(() => run(KEVIN, { op: 'engAddDir', user: 'Kevin', dir: dk })), 403);
  assert.equal(status(() => run(JM, { op: 'engAddDir', user: 'Kevin', dir: 'nope' })), 400);
  assert.equal(status(() => run(JM, { op: 'engAddDir', user: 'Kevin', dir: 'led' })), 400, '已经在学了');
  assert.equal(status(() => run(JM, { op: 'engAddDir', user: 'Kevin', dir: dk })), 200);
  assert.deepEqual([ev('Kevin').dirs, st('Kevin', `e1.quiz.${dk}`).state], [['prj', 'tv', 'led', dk], 'nobank'], '新方向:题库还没有题');
  assert.equal(status(() => run(JM, { op: 'engDropDir', user: 'Kevin', dir: 'led' })), 409, '有记录的方向不能移除');
  assert.equal(status(() => run(JM, { op: 'engDropDir', user: 'Kevin', dir: dk })), 200);
  assert.deepEqual(ev('Kevin').dirs, ['prj', 'tv', 'led']);
  /* Dylan 还没定级:不能加开 */
  assert.equal(status(() => run(JM, { op: 'engAddDir', user: 'Dylan', dir: 'led' })), 409);
});

test('提醒 · 学习期到了还没转正:进 PD / BD 的「学习期到了」(工程师按自己的学习期算);已转正的不提醒', () => {
  const later = NOW + 100 * DAYMS;
  const p = bundle(PD as never, later).probation;
  assert.deepEqual(p.map((x) => x.user).sort(), ['Alice', 'Dylan', 'Kevin'], 'Eric 已转正:不提醒;Kevin、Dylan 是工程师,也提醒');
  const k = p.find((x) => x.user === 'Kevin')!;
  assert.deepEqual([k.weeks, k.byPlan, k.checks.length], [12, false, 0], 'Kevin 的计划还没定稿:按定级时选的 12 周算');
  assert.equal(bundle(JM as never, later).probation.length, 0, '只给 PD / BD');
});

test('升级报告 · 只写报告、不改数据;改名:3 张表跟着改', () => {
  assert.ok(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_107), '启动时记过「报告写过了」');
  assert.equal(migrate107(d, dir, clock), null, '只跑一次');
  const rec = scan107(d, clock);
  assert.deepEqual(rec.people.map((x) => [x.name, x.level, x.status]), [['Dylan', 'Junior Engineer', '新人期'], ['Eric', 'Junior Engineer', '已转正'], ['Kevin', 'Engineer', '新人期']]);
  const md = report107(rec);
  assert.match(md, /\| Dylan \| Junior Engineer \| JM \| 2026-12-01 \|/);
  assert.match(md, /没有改、没有删任何已有的数据/);
  assert.ok(fs.readdirSync(path.join(dir, 'migrations')).some((f) => /^107-engineer-path-.*\.md$/.test(f)), '报告写在 data/migrations');
  const id = listUsers().find((u) => u.name === 'Kevin')!.id;
  updateUser(id, { name: 'Kevin Tan' });
  assert.deepEqual([count('ep_rec', 'WHERE user = ?', 'Kevin'), count('ep_place', 'WHERE user = ?', 'Kevin'), count('ep_dirs', 'WHERE user = ?', 'Kevin')], [0, 0, 0]);
  assert.deepEqual(ev('Kevin Tan').dirs, ['prj', 'tv', 'led']);
  updateUser(id, { name: 'Kevin' });
  assert.equal(ev('Kevin').place?.level, 'engineer');
});

test('回退 · 路径上有记录、题库里有题时停下并列出;--force 才删(先导出);PM 路径的表一个字不动;脚本本身', () => {
  const pmBefore = pmTables();
  const dry = rollback107(d, { apply: false });
  assert.deepEqual([dry.ran, dry.blocked, dry.tables.map((t) => t.name)], [true, true, [...TABLES_107]]);
  assert.deepEqual(dry.people.map((p) => p.user), ['Dylan', 'Eric', 'Kevin']);
  assert.deepEqual(dry.kept.confirmed, ['Eric']);
  assert.deepEqual(dry.kept.placed.map((x) => [x.user, x.level]), [['Eric', 'jr_engineer'], ['Kevin', 'engineer']]);
  assert.ok(dry.kept.plans.some((x) => x.user === 'Eric' && x.plan === planId));
  assert.ok(dry.banks.some((b) => b.key === 'eng.dir.ctrl' && b.n === 8));
  const stop = rollback107(d, { apply: true });
  assert.equal(stop.blocked, true);
  assert.equal(count('ep_rec') > 0, true, '停下:没有改库');
  /* 脚本:在库的副本上跑 */
  const root = path.resolve(import.meta.dirname, '../../..');
  const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-107-rb-'));
  const copy = path.join(copyDir, 'audax.db');
  d.pragma('wal_checkpoint(TRUNCATE)');
  fs.copyFileSync(path.join(dir, 'audax.db'), copy);
  const script = (...args: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req107-rollback.ts', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, AUDAX_DATA_DIR: copyDir } });
  const preview = script(copy);
  assert.equal(preview.status, 0, preview.stderr);
  assert.match(preview.stdout, /停下:工程师路径上有 3 个人的记录,工程师题库里有 3 份有题/);
  assert.match(preview.stdout, /Eric —— 定级结果 1 条、选的方向 2 个/);
  const refused = script('--apply', copy);
  assert.equal(refused.status, 1, '有内容:--apply 不带 --force 不删');
  const forced = script('--apply', '--force', copy);
  assert.equal(forced.status, 0, forced.stderr + forced.stdout);
  assert.match(forced.stdout, /回退完成:删掉 3 张表;PM 路径的表、用户表、别的配置和题库一个字没变/);
  assert.equal(fs.readdirSync(path.join(copyDir, 'backups')).filter((f) => /^pre-req107-rollback-.*\.db$/.test(f)).length, 1);
  const files = fs.readdirSync(path.join(copyDir, 'migrations'));
  const json = JSON.parse(fs.readFileSync(path.join(copyDir, 'migrations', files.find((f) => /^107-engineer-path-rollback-.*\.json$/.test(f))!), 'utf8')) as { tables: Record<string, unknown[]> };
  assert.ok(json.tables.ep_rec.length > 10 && json.tables.tr_quiz.length === 3, '删之前导出了一份');
  assert.ok(files.some((f) => /^107-engineer-path-rollback-.*\.md$/.test(f)));
  const c = new Database(copy, { readonly: true });
  const names = (c.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
  assert.equal(names.some((n) => n.startsWith('ep_') && n !== 'ep_pick_log'), false, '工程师路径的 3 张表删了(ep_pick_log 是 REQ-108 的,由它自己的回退脚本管)');
  assert.equal((c.prepare("SELECT COUNT(*) AS n FROM tr_quiz WHERE key LIKE 'eng.%'").get() as { n: number }).n, 0);
  assert.equal((c.prepare('SELECT pm_level FROM users WHERE name = ?').get('Eric') as { pm_level: string }).pm_level, 'jr_engineer', '定级时设的职位级别不动');
  assert.equal((c.prepare('SELECT status FROM tr_probation WHERE user = ?').get('Eric') as { status: string }).status, 'confirmed', '转正状态不动');
  c.close();
  /* 这个库上:force → 表没了;再建(ensure107)是空的;PM 路径的表一个字没变 */
  const done = rollback107(d, { apply: true, force: true });
  assert.equal(done.blocked, false);
  assert.equal(pmTables(), pmBefore);
  assert.equal(rollback107(d, { apply: false }).ran, false);
  ensure107(d);
  assert.deepEqual(TABLES_107.map((t) => count(t)), [0, 0, 0]);
  assert.equal(JSON.stringify(viewOf(d, 'Alice', NOW)), JSON.stringify(pmViewOf(d, 'Alice', NOW)));
});
