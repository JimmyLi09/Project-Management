/* REQ-096 · 成长档案:一个人一页。这一条不加表、不写库 —— 把已有的数据放在一起看。
   验收(文档 §3)里能在接口这一层测的:
   ① 谁看谁:PD = 培训名单里所有人;JM(带教人)= 自己 + Alice、Kai;Alice = 只有自己;JM 调 Skye 的档案 → 403;Candy(Sales)没有档案 → 403;
   ② 页签:PD「成长档案」/ 其他人「我的成长」,排第一、默认打开;Candy 没有;旧网址 ?v=training、?v=training&s=mine、?v=kpi、?v=mykpi 落到成长档案;
   ③ 晋级路线:当前级别标出来;晋级条件每一条满足没有 —— 和能力矩阵页是同一个结果;Dylan 没选职位级别 →「先选职位级别」;
   ④ KPI:数字和 KPI 看板一样;开关关着 → 本人、带教人拿不到(接口不下发),PD / BD 照常;开关开着 → 本人、带教人拿得到;
      季度评估结果只有 PD / BD 拿得到;新人期是说明、不是 0 分;
   ⑤ 团队培训:他该参加的、参加了的场次;
   ⑥ PD 要处理的:等定级、题库空、没选级别、没有带教人、等定稿、等回复的团队培训要求、本季度没打管理行为分;
   ⑦ 只读:调完所有人的档案,库里一个字没变、没有新表;每个人的关卡状态、级别、晋级条件、KPI 数字和调之前完全一样;
   ⑧ 文案中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-096-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, insertProject } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { levelsOf, viewOf } = await import('../../server/trainStore.ts');
const { act070, bundle070 } = await import('../../server/kpi070.ts');
const { actTp } = await import('../../server/teamTrain.ts');
const { ProfileError, hasProfile096, profileAccess, profileFor } = await import('../../server/profile096.ts');
const P = await import('../profile096.ts');
const G = await import('../growth090.ts');
const { newProject } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
const { DEFAULT_PROMO, bizLabel, lvName } = await import('../train.ts');
type Project = import('../types.ts').Project;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('PD', 'director' as const), FW = U('FW', 'bd' as const);
const JM = U('JM', 'pm' as const);        // Senior:Alice、Kai 的带教人
const SKYE = U('Skye', 'pm' as const);    // Senior,不带人
const REX = U('Rex', 'pm' as const);      // 在职 PM(Project Manager),没有带教人、不在新人期
const ALICE = U('Alice', 'pm' as const);  // 新人,带教人 JM
const KAI = U('Kai', 'pm' as const);      // 新人,带教人 JM
const DYLAN = U('Dylan', 'pm' as const);  // 没选职位级别
const EVA = U('Eva', 'member' as const);  // Engineer(不在晋级线上),「添加人员」加进名单的
const CANDY = U('Candy', 'sales' as const);
const FIN = U('Fin', 'finance' as const);
const ERIC = U('Eric', 'member' as const);   // 不在名单里的成员
for (const u of [PD, FW, JM, SKYE, REX, ALICE, KAI, DYLAN, EVA, CANDY, FIN, ERIC]) createUser(`t096_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const MONTH = TODAY.slice(0, 7);
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof ProfileError || e instanceof TrainError) return e.status; console.error(e); return 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: Who, b: Record<string, unknown>) => act(me as never, b, NOW);
const prof = (me: Who, who?: string) => profileFor(d, me as never, who, NOW);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
let seq = 0;
function proj(owner: string): Project {
  const p = newProject({ name: `G${++seq}-${owner}`, client: 'C', services: ['cgi'], start: TODAY, owners: [owner] } as never);
  insertProject(p);
  return p;
}
const ROSTER = ['JM', 'Skye', 'Rex', 'Alice', 'Kai', 'Dylan', 'Eva'];
/* 整个库的内容(每张表每一行),用来证明「只读」 */
const dbSnap = () => JSON.stringify((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
  .filter((t) => !/^sqlite_/.test(t.name)).map((t) => [t.name, d.prepare(`SELECT * FROM ${t.name}`).all()]));
/* 每个人的关卡状态、级别、晋级条件、KPI 数字 */
const peopleSnap = () => JSON.stringify(ROSTER.map((n) => {
  const v = viewOf(d, n, NOW);
  const m = bundle(PD as never, NOW).matrix!.find((r) => r.name === n)!;
  const k = bundle070(d, PD as never, { now: NOW }).rows.find((r) => r.name === n);
  return [n, v.stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), levelsOf(d, n), m.pmLevel, m.promoState, m.promo?.items.map((i) => [i.id, i.met]),
    k ? [k.total, k.scores, k.quarter.points, k.quarter.band, k.level] : null];
}));

/* ───────────── 纯计算 ───────────── */
test('纯计算:谁能打开谁的档案 —— PD / BD 所有人;带教人自己 + 带的人;其他人只有自己;不在名单里又不带人 = 没有', () => {
  const me = (name: string, admin = false, mentees: string[] = []) => ({ name, admin, mentees });
  assert.deepEqual(P.profileNames(me('PD', true), ROSTER), ROSTER);
  assert.deepEqual(P.profileNames(me('JM', false, ['Alice', 'Kai']), ROSTER), ['JM', 'Alice', 'Kai'], '自己排第一');
  assert.deepEqual(P.profileNames(me('Alice'), ROSTER), ['Alice']);
  assert.deepEqual(P.profileNames(me('Candy'), ROSTER), []);
  /* 带着的人已经不在名单里(停用了):不算 */
  assert.deepEqual(P.profileNames(me('JM', false, ['Alice', 'Gone']), ROSTER), ['JM', 'Alice']);
  /* 不在名单里但带着名单里的人(比如一位 member 当了带教人):只有他带的人 */
  assert.deepEqual(P.profileNames(me('Mia', false, ['Kai']), ROSTER), ['Kai']);
  assert.equal(P.canOpenProfile(me('JM', false, ['Alice']), ROSTER, 'Skye'), false);
  assert.equal(P.canOpenProfile(me('JM', false, ['Alice']), ROSTER, 'Alice'), true);
});

test('纯计算:KPI 那一块给谁 —— PD / BD 一直给;开关开着:PM 本人、带教人看带的人;开关关着、Sales、别人:不给', () => {
  const me = (name: string, role: string, mentees: string[] = [], admin = false) => ({ name, role, admin, mentees });
  assert.equal(P.kpiSeen(me('PD', 'director', [], true), 'Alice', false), true);
  assert.equal(P.kpiSeen(me('FW', 'bd', [], true), 'JM', false), true);
  assert.equal(P.kpiSeen(me('JM', 'pm', ['Alice']), 'JM', true), true);
  assert.equal(P.kpiSeen(me('JM', 'pm', ['Alice']), 'Alice', true), true, '带教人看带的人(REQ-096 新加,和「PM 看自己的」同一个开关)');
  assert.equal(P.kpiSeen(me('JM', 'pm', ['Alice']), 'JM', false), false);
  assert.equal(P.kpiSeen(me('JM', 'pm', ['Alice']), 'Alice', false), false);
  assert.equal(P.kpiSeen(me('JM', 'pm', ['Alice']), 'Skye', true), false);
  assert.equal(P.kpiSeen(me('Eva', 'member'), 'Eva', true), false, '不是 PM 的账号没有「看自己的 KPI」(和 KPI 看板原有的规则一样)');
  assert.equal(P.kpiSeen(me('Candy', 'sales'), 'Candy', true), false);
});

test('纯计算:晋级条件每一条现在满足没有 —— 和 lib/train 的 promoChecklist 同一个结果;新人期写说明;看不了 KPI 时不带分数', () => {
  const coord = DEFAULT_PROMO.find((p) => p.id === 'coord-pm')!;
  const base = { menteesDone: 0, manual: {}, novice: false, bizName: bizLabel, levelName: lvName };
  const a = P.promoNow(coord, { ...base, levels: { persp: 3, anim: 2 }, quarters: [{ label: '2026 Q3', points: 70 }, { label: '2026 Q2', points: 55 }] });
  assert.deepEqual(a.map((x) => [x.id, x.met]), [['m0', true], ['m1', false], ['m2', false], ['m3', false], ['m4', false], ['kpi', false]]);
  assert.equal(a[0].nowZh, '现在 1 个');
  assert.match(a[5].nowZh, /2026 Q3 70 分 \/ 2026 Q2 55 分/);
  assert.match(a[5].nowEn, /2026 Q3 70 \/ 2026 Q2 55/);
  /* 两个季度都够 */
  assert.equal(P.promoNow(coord, { ...base, levels: {}, quarters: [{ label: 'Q3', points: 60 }, { label: 'Q2', points: 61 }] }).at(-1)!.met, true);
  /* 新人期:说明,不是「0 分」 */
  const n = P.promoNow(coord, { ...base, novice: true, levels: {}, quarters: [{ label: 'Q3', points: 0 }, { label: 'Q2', points: 0 }] }).at(-1)!;
  assert.deepEqual([n.met, n.nowZh, n.nowEn], [false, '新人期还没有季度分', 'no quarterly score during the induction']);
  /* 看不了 KPI:不带分数,满足没有 = 不知道 */
  const h = P.promoNow(coord, { ...base, levels: {}, quarters: null }).at(-1)!;
  assert.equal(h.met, null);
  assert.doesNotMatch(h.nowZh + h.nowEn, /\d/);
  assert.equal(h.nowZh, 'KPI 还没有对 PM 开放,这里不显示分数');
  /* 看不了 KPI 的新人:还是那句「新人期还没有季度分」,不说满足没有 */
  const hn = P.promoNow(coord, { ...base, novice: true, levels: {}, quarters: null }).at(-1)!;
  assert.deepEqual([hn.met, hn.nowZh], [null, '新人期还没有季度分']);
  /* Senior:带教、手动勾的那几条 */
  const pm = DEFAULT_PROMO.find((p) => p.id === 'pm-senior')!;
  const s = P.promoNow(pm, { ...base, levels: { persp: 4, anim: 4, led: 4 }, menteesDone: 1, manual: { meet3: true }, quarters: [] });
  assert.deepEqual(s.map((x) => [x.id, x.met]), [['m0', true], ['mentees', true], ['x.meet3', true], ['kpi', false]]);
  assert.match(s[0].zh, /7 个业务里至少 2 个「可带教」/);
  assert.match(s[0].en, /At least 2 of the 7 services at “Can mentor”/);
  assert.equal(s[0].nowZh, '现在 3 个');
  assert.equal(s[3].nowZh, '还没有已结束的季度');
  for (const x of [...a, ...s, n, h]) { assert.match(x.zh, CJK); assert.doesNotMatch(x.en, CJK); assert.match(x.nowZh, CJK); assert.doesNotMatch(x.nowEn, CJK); assert.ok(x.en && x.nowEn); }
});

test('纯计算:PD 要处理的 —— 有才出现、每一条中英两套、点过去的地方', () => {
  assert.deepEqual(P.pdTodos({ placing: [], quizEmpty: 0, quizAll: 9, noLevel: [], noMentor: [], drafts: [], teamOpen: 0, behavDue: [], quarter: '2026 Q4' }), [], '都没有 = 整块不显示');
  const all = P.pdTodos({ placing: ['Kai'], quizEmpty: 9, quizAll: 9, noLevel: ['Dylan'], noMentor: ['Dylan', 'Rex'], drafts: ['Alice'], teamOpen: 2, behavDue: ['Alice', 'Kai'], quarter: '2026 Q4' });
  assert.deepEqual(all.map((x) => x.key), ['place', 'bank', 'level', 'mentor', 'draft', 'teamreq', 'behav']);
  assert.deepEqual(all.map((x) => x.go), [{ name: 'training', sub: 'place' }, { name: 'training', sub: 'paths' }, { name: 'training', sub: 'matrix' }, { name: 'training', sub: 'matrix' },
    { name: 'profile', sub: 'Alice' }, { name: 'teamtrain' }, { name: 'training', sub: 'review' }]);
  assert.equal(all[1].zh, '题库还是空的(9 个测验都没有题)');
  assert.equal(P.pdTodos({ placing: [], quizEmpty: 2, quizAll: 9, noLevel: [], noMentor: [], drafts: [], teamOpen: 0, behavDue: [], quarter: 'Q4' })[0].zh, '2 个测验还没有题');
  for (const x of all) { assert.match(x.zh, CJK, x.zh); assert.doesNotMatch(x.en, CJK, x.en); assert.ok(x.n > 0); }
  /* 没有带教人的人:职位「可当带教人」的(Senior、Director)不算;不在晋级线上的(Engineer)不算;没选级别的算 */
  const pos = [{ key: 'coord', mentor: false, next: 'pm' }, { key: 'pm', mentor: false, next: 'senior' }, { key: 'senior', mentor: true, next: 'director' }, { key: 'director', mentor: true, next: '' }, { key: 'engineer', mentor: false, next: '' }];
  assert.equal(P.needsMentor({ mentor: '', pmLevel: 'pm' }, pos), true);
  assert.equal(P.needsMentor({ mentor: 'JM', pmLevel: 'pm' }, pos), false);
  assert.equal(P.needsMentor({ mentor: '', pmLevel: 'senior' }, pos), false);
  assert.equal(P.needsMentor({ mentor: '', pmLevel: 'engineer' }, pos), false);
  assert.equal(P.needsMentor({ mentor: '', pmLevel: '' }, pos), true);
});

/* REQ-101 改了页签(那一条的文档 2.2):不是 PD / BD 的人没有「团队培训规划」;「培训」页签只给带教人(叫「我带的人」)和
   没有成长档案、但有旧培训路径的账号;收掉的子页签(情境卡库 / 模块库 / 评估与补训)= 没有权限。下面和这些有关的断言跟着改了。 */
test('验收 ②:页签 —— PD / BD「成长档案」、其他人「我的成长」,排第一、默认打开;Candy 没有;没有「我的 KPI」页签了;旧网址落到成长档案', () => {
  const tabs = (me: Who, profile: boolean, more = {}) => G.growthTabs(me as never, null, { profile, ...more });
  assert.deepEqual(tabs(PD, true).map((x) => x.view), ['profile', 'knowledge', 'training', 'teamtrain', 'kpi']);
  assert.deepEqual([tabs(PD, true)[0].zh, tabs(PD, true)[0].en], ['成长档案', 'Growth profiles']);
  assert.deepEqual(tabs(JM, true, { mentor: true }).map((x) => x.view), ['profile', 'knowledge', 'training'], 'REQ-101:带教人 = 我的成长 / 知识库 / 我带的人');
  assert.deepEqual(tabs(JM, true).map((x) => x.view), ['profile', 'knowledge'], 'REQ-101:没带人 = 我的成长 / 知识库');
  assert.deepEqual([tabs(JM, true)[0].zh, tabs(JM, true)[0].en], ['我的成长', 'My growth']);
  assert.deepEqual(tabs(CANDY, false).map((x) => x.view), ['knowledge'], 'Sales:没有成长档案、没有 KPI;REQ-101:也没有培训、团队培训规划');
  assert.deepEqual(tabs(CANDY, false, { legacy: true }).map((x) => x.view), ['knowledge', 'training'], '有旧培训路径(REQ-036)的才有「培训」');
  assert.ok(!G.growthTabs(JM as never, 'own', true).some((x) => (x.view as string) === 'mykpi'), '「我的 KPI」页签没有了');
  /* 有成长档案的人:「培训」页签点下去带 s=home(不带子页签的 ?v=training 现在是成长档案);没有的人还是原来的 ?v=training */
  assert.equal(tabs(JM, true, { mentor: true }).find((x) => x.view === 'training')!.sub, G.TRAIN_HOME);
  assert.equal(tabs(PD, true).find((x) => x.view === 'training')!.sub, G.TRAIN_HOME);
  assert.equal(tabs(CANDY, false, { legacy: true }).find((x) => x.view === 'training')!.sub, undefined);
  /* 默认页签 */
  assert.deepEqual(G.growthView('growth', JM as never, null, { profile: true }), { tab: 'profile', ok: true });
  assert.deepEqual(G.growthView('growth', CANDY as never, null), { tab: 'knowledge', ok: true }, 'REQ-101:没有培训页签的账号默认打开知识库');
  assert.deepEqual(G.growthView('growth', CANDY as never, null, { legacy: true }), { tab: 'training', ok: true });
  /* 旧网址 */
  assert.deepEqual(G.growthView('training', JM as never, null, { profile: true }), { tab: 'profile', ok: true }, '?v=training(原来的「我的培训」)→ 成长档案');
  assert.deepEqual(G.growthView('training', JM as never, null, { profile: true, sub: 'mine' }), { tab: 'profile', ok: true }, '?v=training&s=mine → 成长档案');
  assert.deepEqual(G.growthView('training', PD as never, 'all', { profile: true }), { tab: 'profile', ok: true });
  for (const sub of ['review', 'home', 'coach', 'matrix', 'place', 'fix', 'legacy', 'person:Alice']) assert.deepEqual(G.growthView('training', PD as never, 'all', { profile: true, sub }), { tab: 'training', ok: true }, `PD ${sub}`);
  /* REQ-101:带教人只剩 待我评估 / 每周带教 / 入职定级;收掉的 = 没有权限;别的(REQ-083 收掉的)落到我的成长 */
  for (const sub of ['review', 'home', 'coach', 'place']) assert.deepEqual(G.growthView('training', JM as never, null, { profile: true, mentor: true, sub }), { tab: 'training', ok: true }, sub);
  for (const sub of ['fix', 'cards', 'mods']) assert.deepEqual(G.growthView('training', JM as never, null, { profile: true, mentor: true, sub }), { tab: 'training', ok: false }, sub);
  for (const sub of ['matrix', 'legacy', 'person:Alice']) assert.deepEqual(G.growthView('training', JM as never, null, { profile: true, mentor: true, sub }), { tab: 'profile', ok: true }, sub);
  assert.deepEqual(G.growthView('training', CANDY as never, null, { legacy: true }), { tab: 'training', ok: true }, '没有成长档案、有旧培训路径的账号:还是原来的培训页');
  assert.deepEqual(G.growthView('training', CANDY as never, null, { legacy: true, sub: 'mine' }), { tab: 'training', ok: true });
  assert.deepEqual(G.growthView('training', CANDY as never, null), { tab: 'training', ok: false }, 'REQ-101:都没有 = 没有权限');
  assert.deepEqual(G.growthView('kpi', JM as never, 'own', { profile: true }), { tab: 'profile', ok: true });
  assert.deepEqual(G.growthView('mykpi', JM as never, null, { profile: true }), { tab: 'profile', ok: true });
  assert.deepEqual(G.growthView('kpi', PD as never, 'all', { profile: true }), { tab: 'kpi', ok: true }, 'PD / BD 的 ?v=kpi 还是看板');
  assert.deepEqual(G.growthView('kpi', CANDY as never, null), { tab: 'kpi', ok: false }, 'Sales:没有权限');
  /* Candy 手动输成长档案的网址:没有权限 */
  assert.deepEqual(G.growthView('profile', CANDY as never, null), { tab: 'profile', ok: false });
  assert.deepEqual(G.growthView('profile', JM as never, null, { profile: true, sub: 'Alice' }), { tab: 'profile', ok: true });
  /* 这个账号有没有成长档案:PD / BD、PM 按角色就知道;别的角色看接口回的 flag */
  assert.deepEqual([G.hasProfile(PD as never, false), G.hasProfile(JM as never, false), G.hasProfile(CANDY as never, false), G.hasProfile(EVA as never, true), G.hasProfile(EVA as never, false)], [true, true, false, true, false]);
  assert.ok(G.inGrowth('profile'));
  for (const b of P.PROFILE_BLOCKS) { assert.match(b.zh, /[㐀-鿿]|KPI/); assert.doesNotMatch(b.en, CJK); }
});

/* ───────────── 准备 ───────────── */
let PLAN_A = 0, PLAN_B = 0, PLAN_C = 0;
test('准备:职位、带教关系、新人期;Engineer 用「添加人员」加进名单;项目', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'senior'], ['Rex', 'pm'], ['Alice', 'coord'], ['Kai', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Alice', 'Kai']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200, who);
  for (const who of ['Alice', 'Kai']) assert.equal(status(() => run(PD, { op: 'startNovice', user: who })), 200, who);
  /* REQ-105:给没选过级别的人选工程师线上的职位 = 转岗,接口要二次确认(不带 confirm → 400) */
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Eva', level: 'engineer', mentor: 'Skye' })), 400, '不带确认不加');
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Eva', level: 'engineer', mentor: 'Skye', confirm: true })), 200, 'Eva 进名单');
  for (const [biz, lv] of [['persp', 3], ['anim', 3], ['led', 4]] as const) assert.equal(status(() => run(PD, { op: 'setLevel', user: 'Rex', biz, level: lv, reason: '已在岗' })), 200);
  for (const o of ['JM', 'JM', 'Rex', 'Skye']) proj(o);
});

/* 团队培训:新加坡那一块负责人 = FW(REQ-101:负责人只能是 PD / BD;以前这里是带教人 JM);3 场 —— A 全员(已办,Rex、Alice 参加了)、B 只给 Rex(还没办)、C 只给 Skye(已办) */
test('准备(续):团队培训规则里把新加坡的负责人设成 FW,加 3 场;一条等回复的要求;Rex 的季度评估和改进项', async () => {
  const { getTpRules, saveTpRules } = await import('../../server/teamTrain.ts');
  const r = getTpRules(d);
  saveTpRules(d, { ...r, owners: { ...r.owners, sg: 'FW' } });
  const add = (content: string, audience: string[], week: number) => (actTp(d, FW, { op: 'planAdd', block: 'sg', month: MONTH, week, content, audience }, NOW) as { id: number }).id;
  PLAN_A = add('全员:报价流程', ['*'], 1);
  PLAN_B = add('Rex:LED 现场', ['Rex'], 2);
  PLAN_C = add('Skye:带教方法', ['Skye'], 3);
  actTp(d, FW, { op: 'planDone', id: PLAN_A, attended: ['Rex', 'Alice'] }, NOW);
  actTp(d, FW, { op: 'planDone', id: PLAN_C, attended: ['Skye'] }, NOW);
  /* 一条等回复的团队培训要求(Rex 以前提的 —— REQ-101 起 PM 不能提了,旧的照常留着:直接写进表里) */
  assert.throws(() => actTp(d, REX, { op: 'request', block: 'sg', content: '想学投标文件怎么做' }, NOW), /PD \/ BD/);
  d.prepare("INSERT INTO tp_requests (block, by, content, at) VALUES ('sg', 'Rex', '想学投标文件怎么做', ?)").run(NOW);
  /* KPI:PD 给 Rex 记本季度评估结果、本月的改进项 */
  const q = `${TODAY.slice(0, 4)}-Q${Math.floor((Number(TODAY.slice(5, 7)) - 1) / 3) + 1}`;
  act070(d, PD as never, { op: 'review', quarter: q, pm: 'Rex', result: 'watch', note: '回款慢' }, NOW);
  act070(d, PD as never, { op: 'monthly', month: MONTH, pm: 'Rex', item: '每周五前更新回款表' }, NOW);
  assert.ok(PLAN_A && PLAN_B && PLAN_C);
});

/* ───────────── 验收 ───────────── */
test('验收 ①:谁看谁 —— PD / BD 名单里所有人;JM 自己 + Alice、Kai;Alice 只有自己;JM 调 Skye 的 → 403;Candy、Fin、Eric → 403', () => {
  assert.deepEqual(profileAccess(d, PD as never).roster.map((u) => u.name), ROSTER, '培训名单 = 能力矩阵的行');
  assert.deepEqual(bundle(PD as never, NOW).matrix!.map((r) => r.name), ROSTER);
  assert.deepEqual(prof(PD).names, ROSTER);
  assert.deepEqual(prof(FW).names, ROSTER);
  assert.equal(prof(PD).user, 'JM', '不传名字 = 名单里第一个人');
  assert.deepEqual([prof(JM).user, prof(JM).self, prof(JM).names], ['JM', true, ['JM', 'Alice', 'Kai']]);
  assert.deepEqual([prof(JM, 'Alice').user, prof(JM, 'Alice').self], ['Alice', false]);
  assert.deepEqual(prof(ALICE).names, ['Alice']);
  assert.deepEqual(prof(SKYE).names, ['Skye', 'Eva'], 'Skye 带着 Eva');
  assert.deepEqual(prof(EVA).names, ['Eva'], 'Engineer 在名单里:有自己的档案');
  for (const who of ROSTER) assert.equal(status(() => prof(PD, who)), 200, `PD → ${who}`);
  /* 接口 403 */
  assert.equal(status(() => prof(JM, 'Skye')), 403, 'JM 调 Skye 的档案');
  assert.equal(status(() => prof(JM, 'Rex')), 403);
  assert.equal(status(() => prof(ALICE, 'JM')), 403, '新人看不了带教人的');
  assert.equal(status(() => prof(ALICE, 'Kai')), 403);
  assert.equal(status(() => prof(REX, 'Alice')), 403);
  for (const u of [CANDY, FIN, ERIC]) { assert.equal(status(() => prof(u)), 403, `${u.name} 没有成长档案`); assert.equal(status(() => prof(u, 'Alice')), 403, `${u.name} → Alice`); assert.equal(status(() => prof(u, u.name)), 403); }
  /* PD 调一个不在名单里的人:400(不是没权限,是没有这一页) */
  assert.equal(status(() => prof(PD, 'Candy')), 400);
  assert.equal(status(() => prof(PD, '没有这个人')), 400);
  for (const m of [msg(() => prof(JM, 'Skye')), msg(() => prof(CANDY)), msg(() => prof(PD, 'Candy'))]) two(m);
  /* 页签出不出现 */
  assert.deepEqual([PD, FW, JM, SKYE, REX, ALICE, KAI, DYLAN, EVA, CANDY, FIN, ERIC].map((u) => hasProfile096(d, u as never)), [true, true, true, true, true, true, true, true, true, false, false, false]);
});

test('验收 ③:基本信息 + 晋级路线 —— 当前级别标出来;每一条满足没有和能力矩阵页一样;Dylan「先选职位级别」;Engineer 不在晋级线上', () => {
  const matrix = bundle(PD as never, NOW).matrix!;
  const a = prof(PD, 'Alice');
  assert.deepEqual([a.basic.name, a.basic.pmLevel, a.basic.levelName, a.basic.mentor], ['Alice', 'coord', 'Project Coordinator', 'JM']);
  assert.ok(a.basic.novice && a.basic.novice.week >= 1 && a.basic.novice.weeks > 0 && a.basic.novice.status === 'novice', '在新人期:第几周 / 共几周');
  assert.deepEqual(a.ladder.steps.filter((s) => s.line).map((s) => [s.key, s.cur]), [['coord', true], ['pm', false], ['senior', false], ['director', false]]);
  assert.equal(a.ladder.state, 'ok');
  assert.equal(a.ladder.nextName, 'Project Manager');
  assert.ok(a.ladder.roleZh && a.ladder.roleEn && a.ladder.decideZh && a.ladder.decideEn, '这一级的定位、能自己决定什么(REQ-094 的出厂值)');
  assert.doesNotMatch(a.ladder.roleEn + a.ladder.decideEn, CJK);
  /* 每个有晋级条件的人:条数、每一条满足没有,和能力矩阵页完全一样 */
  for (const who of ['Alice', 'Kai', 'Rex', 'JM', 'Skye']) {
    const m = matrix.find((r) => r.name === who)!;
    assert.deepEqual(prof(PD, who).ladder.items.map((i) => [i.id, i.met]), m.promo!.items.map((i) => [i.id, i.met]), `${who}:和能力矩阵页一样`);
  }
  /* Alice 新人期:季度分那一条是说明 */
  const kpiLine = a.ladder.items.find((i) => i.id === 'kpi')!;
  assert.deepEqual([kpiLine.met, kpiLine.nowZh], [false, '新人期还没有季度分']);
  /* Rex:3 个业务到「可独立」 */
  const rex = prof(PD, 'Rex');
  assert.equal(rex.basic.novice, null, '不在新人期:没有学习期那一行');
  assert.equal(rex.basic.mentor, '');
  assert.match(rex.ladder.items[0].nowZh, /现在 \d 个/);
  /* JM(Senior):手动勾的那几条 */
  const jm = prof(PD, 'JM');
  assert.deepEqual(jm.ladder.steps.find((s) => s.cur)?.key, 'senior');
  assert.ok(jm.ladder.items.length > 0 && jm.ladder.items.every((i) => i.id.startsWith('x.')), 'Senior → Director:PD / BD 手动确认的条件');
  assert.match(jm.ladder.items[0].nowZh, /PD \/ BD 还没确认/);
  /* Dylan:没选职位级别 */
  const dy = prof(PD, 'Dylan');
  assert.deepEqual([dy.basic.pmLevel, dy.basic.levelName, dy.ladder.state, dy.ladder.items.length], ['', '', 'nolevel', 0]);
  assert.ok(dy.ladder.steps.every((s) => !s.cur));
  /* Eva:Engineer。REQ-105 起 Engineer 在工程师线上(Junior Engineer → Engineer → Senior Engineer),有出厂的晋级条件(附录 B,5 行);
     以前是「不在晋级线上」(off、0 条)。她只看到工程师线,看不到 PM 线的职位 */
  const eva = prof(PD, 'Eva');
  assert.deepEqual([eva.basic.levelName, eva.ladder.state, eva.ladder.items.length, eva.ladder.side], ['Engineer', 'ok', 5, 'eng']);
  assert.deepEqual(eva.ladder.steps.map((s) => [s.key, s.cur]), [['jr_engineer', false], ['engineer', true], ['sr_engineer', false]]);
  assert.equal(rex.ladder.side, 'pm'); assert.ok(rex.ladder.steps.every((s) => !/engineer/.test(s.key)), 'PM 线的人只看到 PM 线');
  /* 能力矩阵那一行:每个业务一个级别,和矩阵页一样;7 个内置业务可以点到知识库 */
  assert.deepEqual(Object.fromEntries(rex.levels.map((l) => [l.biz, l.level])), matrix.find((r) => r.name === 'Rex')!.levels);
  assert.equal(rex.levels.length, 7);
  assert.ok(rex.levels.every((l) => l.kb));
  assert.deepEqual(rex.levels.filter((l) => l.level > 0).map((l) => [l.biz, l.level]), [['persp', 3], ['anim', 3], ['led', 4]]);
});

test('验收 ④:KPI —— 数字和 KPI 看板一样;开关关着本人、带教人拿不到(接口不下发),PD / BD 照常;开关开着拿得到;评估结果只给 PD / BD;新人期是说明', () => {
  const board = bundle070(d, PD as never, { now: NOW });
  /* 开关默认关着 */
  for (const who of ['JM', 'Rex', 'Skye']) {
    const k = prof(PD, who).kpi!, r = board.rows.find((x) => x.name === who)!;
    assert.equal(k.state, 'ok', who);
    assert.deepEqual([k.points, k.band, k.lo, k.hi, k.total, k.has], [r.quarter.points, r.quarter.band, r.quarter.lo, r.quarter.hi, r.total, r.has], `${who}:和看板同一行`);
    assert.deepEqual(Object.fromEntries(k.parts.map((p) => [p.key, p.score])), r.scores, `${who}:质量分 5 项`);
    assert.equal(k.parts.length, 5);
    for (const p of k.parts) { assert.match(p.zh, CJK); assert.doesNotMatch(p.en, CJK); }
    assert.equal(k.quarter, board.quarter);
  }
  assert.equal(prof(JM).kpi, null, '开关关着:JM 看自己的档案没有 KPI 这一块');
  assert.equal(prof(JM, 'Alice').kpi, null, '开关关着:带教人也拿不到');
  assert.equal(prof(REX).kpi, null);
  assert.ok(!JSON.stringify(prof(REX)).includes('回款慢') && !JSON.stringify(prof(REX)).includes('每周五前更新回款表'), '开关关着:评估结果、改进项都不下发');
  /* 开关关着:晋级条件里的季度分不带数字 */
  const line = prof(REX).ladder.items.find((i) => i.id === 'kpi')!;
  assert.equal(line.met, null);
  assert.doesNotMatch(line.nowZh + line.nowEn, /\d/);
  /* PD:评估结果、改进项 */
  const rexPd = prof(PD, 'Rex').kpi!;
  assert.deepEqual([rexPd.reviewSeen, rexPd.review?.result, rexPd.review?.by], [true, 'watch', 'PD']);
  assert.deepEqual(rexPd.monthly, [{ month: MONTH, item: '每周五前更新回款表' }]);
  assert.equal(rexPd.month, MONTH);
  /* 新人期:说明,不是 0 分 */
  const al = prof(PD, 'Alice').kpi!;
  assert.deepEqual([al.state, al.total, al.parts.length], ['novice', null, 0]);
  /* 打开「PM 看自己的」 */
  act070(d, PD as never, { op: 'switches', switches: { pmOwn: true } }, NOW);
  const mine = prof(REX).kpi!;
  assert.deepEqual([mine.points, mine.band, mine.total], [rexPd.points, rexPd.band, rexPd.total], '本人看到的数字和 PD 看到的一样');
  assert.deepEqual(mine.parts, rexPd.parts);
  assert.deepEqual([mine.reviewSeen, mine.review], [false, null], '季度评估结果只给 PD / BD(REQ-070 原有的规则)');
  assert.ok(!JSON.stringify(prof(REX)).includes('回款慢'));
  assert.deepEqual(mine.monthly, [{ month: MONTH, item: '每周五前更新回款表' }], '改进项本人看得到(REQ-070 原有)');
  assert.equal(prof(JM).kpi!.state, 'ok');
  assert.equal(prof(JM, 'Alice').kpi!.state, 'novice', '带教人看自己带的人(REQ-096 新加)');
  assert.equal(status(() => prof(JM, 'Skye')), 403, '开关开着也看不了别人带的人');
  assert.notEqual(prof(REX).ladder.items.find((i) => i.id === 'kpi')!.met, null, '开关开着:晋级条件里的季度分有结果');
  /* Engineer(不是 PM 角色):没有「看自己的 KPI」(KPI 看板原有的规则);Sales 根本没有档案 */
  assert.equal(prof(EVA).kpi, null);
  /* Eva、Dylan 这个季度没有算进来的项目 → KPI 看板上没有他们那一行;档案里是「还没有算进来的项目」(has = false),不是一行 0 分 */
  assert.ok(!board.rows.some((x) => x.name === 'Eva' || x.name === 'Dylan'));
  /* REQ-105:Eva 的职位级别在工程师线上 —— 不进 PM 的 KPI,她的档案里没有 KPI 这一块(带教人、PD 看也没有;以前是「还没有算进来的项目」) */
  assert.equal(prof(SKYE, 'Eva').kpi, null); assert.equal(prof(PD, 'Eva').kpi, null);
  assert.equal(prof(PD, 'Dylan').kpi!.state, 'ok');
  assert.equal(prof(PD, 'Dylan').kpi!.band, 'none', '没选职位级别:没有积分区间(和看板一样)');
  assert.equal(status(() => prof(CANDY)), 403);
  act070(d, PD as never, { op: 'switches', switches: { pmOwn: false } }, NOW);
  assert.equal(prof(REX).kpi, null, '关回去:又拿不到了');
});

test('验收 ⑤:团队培训 —— 他该参加的、参加了的场次(读团队培训规划现有的「对象」和「参加了谁」)', () => {
  const rex = prof(PD, 'Rex').team;
  assert.deepEqual([rex.expected, rex.attended], [2, 1], 'Rex:全员那场 + 只给他的那场;参加了 1 场');
  assert.deepEqual(rex.todo.map((p) => [p.id, p.content, p.status]), [[PLAN_B, 'Rex:LED 现场', 'todo']]);
  assert.deepEqual(rex.done.map((p) => [p.id, p.attended]), [[PLAN_A, true]]);
  const skye = prof(PD, 'Skye').team;
  assert.deepEqual([skye.expected, skye.attended], [2, 1], 'Skye:全员那场没去,自己那场去了');
  assert.deepEqual(skye.done.map((p) => [p.id, p.attended]).sort(), [[PLAN_A, false], [PLAN_C, true]]);
  const eva = prof(PD, 'Eva').team;
  assert.deepEqual([eva.expected, eva.attended, eva.todo.length, eva.done.length], [0, 0, 0, 0], 'Eva 不是 PM 角色:全员场次不算她(团队培训原有的规则)');
  /* 等回复的团队培训要求:只告诉 PD / BD */
  assert.equal(prof(PD, 'Rex').teamOpen, 1);
  assert.equal(prof(JM).teamOpen, null);
});

test('验收:/api/train 的数据 —— profile.names、名单里没有关卡的人也给 PD / BD 一份;带教人拿不到别人的;people 的意思没变', () => {
  const pd = bundle(PD as never, NOW);
  assert.deepEqual(pd.profile.names, ROSTER);
  const inPeople = pd.people.map((p) => p.user);
  assert.deepEqual([...inPeople].sort(), ['Alice', 'Eva', 'Kai'], 'people 还是「在培训里的人」(新人、有带教人的)');
  assert.deepEqual(pd.profile.more.map((p) => p.user).sort(), ROSTER.filter((n) => !inPeople.includes(n)).sort(), '其余的名单里的人放在 profile.more');
  assert.ok(pd.profile.more.every((p) => Array.isArray(p.stages) && p.levels && typeof p.levels === 'object'));
  const jm = bundle(JM as never, NOW);
  assert.deepEqual(jm.profile.names, ['JM', 'Alice', 'Kai']);
  assert.deepEqual([jm.mine, jm.profile.more.map((p) => p.user)], [null, ['JM']], '带教人自己没有关卡:mine 还是空(原来的意思没变),自己的那一份在 profile.more;带的人都在 people 里');
  assert.ok(!JSON.stringify(jm.profile).includes('Skye') && !JSON.stringify(jm.profile).includes('Rex'));
  const rex = bundle(REX as never, NOW);
  assert.deepEqual([rex.profile.names, rex.profile.more.map((p) => p.user), rex.mine], [['Rex'], ['Rex'], null], '在职 PM 没有关卡:也有自己的那一份');
  const al = bundle(ALICE as never, NOW);
  assert.deepEqual([al.profile.names, al.profile.more.length, al.mine?.user], [['Alice'], 0, 'Alice'], '新人:自己的那一份还是 mine');
  const candy = bundle(CANDY as never, NOW);
  assert.deepEqual([candy.profile.names, candy.profile.more], [[], []]);
});

test('验收 ⑥:PD 要处理的 —— 用 /api/train 的数据算:等定级、题库空、没选级别、没有带教人、等回复的团队培训要求', () => {
  const b = bundle(PD as never, NOW);
  const m = b.matrix!;
  const pos = b.positions;
  const todos = P.pdTodos({
    placing: [], quizEmpty: 3, quizAll: 9,
    noLevel: m.filter((r) => r.promoState === 'unset').map((r) => r.name),
    noMentor: m.filter((r) => P.needsMentor(r, pos)).map((r) => r.name),
    drafts: [], teamOpen: prof(PD).teamOpen || 0, behavDue: [], quarter: '2026 Q4',
  });
  assert.deepEqual(todos.map((x) => x.key), ['bank', 'level', 'mentor', 'teamreq']);
  assert.match(todos.find((x) => x.key === 'level')!.zh, /Dylan/);
  assert.equal(todos.find((x) => x.key === 'mentor')!.zh, '没有带教人:Rex、Dylan', 'Senior(JM、Skye)自己带人,不算;Engineer(Eva)有带教人');
});

test('验收 ⑦:只读 —— 调完所有人的档案,库里一个字没变、没有新表;每个人的关卡状态、级别、晋级条件、KPI 数字完全一样', () => {
  const db0 = dbSnap(), people0 = peopleSnap();
  const tables0 = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name).join(',');
  for (const me of [PD, FW, JM, SKYE, REX, ALICE, KAI, DYLAN, EVA]) for (const who of prof(me).names) prof(me, who);
  for (const me of [CANDY, FIN, ERIC]) status(() => prof(me));
  for (const me of [PD, JM, ALICE, CANDY]) { bundle(me as never, NOW); hasProfile096(d, me as never); }
  assert.equal(dbSnap(), db0, '库里每张表每一行都没变');
  assert.equal(peopleSnap(), people0);
  assert.equal((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name).join(','), tables0, '没有新表');
  assert.ok(!tables0.split(',').some((t) => /096|profile/.test(t)));
});
