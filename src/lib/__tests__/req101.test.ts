/* REQ-101 · PM 账号只看自己和自己带的人;培训的管理内容只有 PD / BD(含 FW)。
   验收(文档 §3)逐条(页面上的在端到端里测;这里测规则和接口):
   ① 带教人:只有 我的成长 / 知识库 / 我带的人(待我评估、每周带教、入职定级);没有情境卡、模块库、评估与补训、团队培训规划;
   ② 带教人照样能给名下的人开模块、做过关检查、抽情境卡并打分(只拿到抽到的那一张);
   ③ ?v=teamtrain、?v=training&s=cards / mods / fix → 没有权限;对应接口 403;大包里不再下发整个模块库、补训对应表;
   ④ 不带人的 PM、新人:只有 我的成长 / 知识库;新人自己被开的模块(任务说明、教材、过关标准)、自己被排进的团队培训照常拿得到;
   ⑤ Sales:只有知识库(没有旧培训路径时);有旧培训路径 → 多一个「培训」(只有我的培训);
   ⑥ PD、BD、FW:和升级前一样;
   ⑦ 升级:新加坡负责人 JM → 总监 PD,报告里写了,深圳不动;原值留底;回退能改回去;
   ⑧ 负责人只能选 PD / BD 的账号(下拉里只列、接口也拦);
   ⑨ PM「提要求」→ 403;以前别人提的要求还在、照常显示提的人;
   ⑩ 带教对象全部移走 → 「我带的人」没了;指定带教对象 → 多出来。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-101-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, listProjects } = await import('../../server/db.ts');
const { TrainError, act, bundle, meOf } = await import('../../server/train062.ts');
const TP = await import('../../server/teamTrain.ts');
const C = await import('../../server/card082.ts');
const S = await import('../../server/scope101.ts');
const KB = await import('../../server/kb097.ts');
const { lib099 } = await import('../../server/team099.ts');
const L = await import('../scope101.ts');
const G = await import('../growth090.ts');
const { canDrawCards, canEditCards, canReadCards } = await import('../card082.ts');
type Identity = import('../permissions.ts').Identity;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales' | 'finance') => ({ name, role });
const PD = U('总监 PD', 'director'), BD = U('BD', 'bd'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior:Alice、Tess 的带教人
const SKYE = U('Skye', 'pm');    // 不带人
const KIAN = U('Kian', 'pm');    // 不带人
const ALICE = U('Alice', 'pm');  // 新人,JM 带
const TESS = U('Tess', 'pm');    // 已转正,JM 带
const CANDY = U('Candy', 'sales');
const FIN = U('Fin', 'finance');
/* 新库自带 总监 PD、BD、销售 Sales 三个账号(PD、BD 直接用);其余的现建 */
for (const u of [FW, JM, SKYE, KIAN, ALICE, TESS, CANDY, FIN]) createUser(`t101_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const NOW = new Date(2026, 11, 28, 10).getTime();   // 2026-12-28 周一上午
const MIN = 60000;
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError || e instanceof TP.TpError) return e.status; console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const id = (u: typeof PD): Identity => ({ name: u.name, role: u.role } as Identity);
const tabs = (u: typeof PD, f: { profile?: boolean; mentor?: boolean; legacy?: boolean }) => G.growthTabs(id(u), null, f).map((x) => x.zh);
const gv = (u: typeof PD, v: string, sub: string | undefined, f: { profile?: boolean; mentor?: boolean; legacy?: boolean }) => G.growthView(v as 'training', id(u), null, { ...f, sub });
const tp = (me: typeof PD, body: Record<string, unknown>, at = NOW) => TP.actTp(d, me, body, at, lib099(d));
const tpData = (me: typeof PD, at = NOW) => TP.bundleTp(d, me, { now: at, projects: listProjects(), lib: lib099(d) });

test('纯计算 · 验收 ①④⑤⑥:每种账号的页签', () => {
  /* PD / BD(含 FW):和原来一样 */
  for (const u of [PD, BD, FW]) assert.deepEqual(tabs(u, { profile: true }), ['成长档案', '知识库', '培训管理', '团队培训规划', 'KPI 看板'], u.name);
  /* 带教人 */
  assert.deepEqual(tabs(JM, { profile: true, mentor: true }), ['我的成长', '知识库', '我带的人']);
  /* 其他有成长档案的人 */
  assert.deepEqual(tabs(SKYE, { profile: true }), ['我的成长', '知识库']);
  assert.deepEqual(tabs(ALICE, { profile: true }), ['我的成长', '知识库']);
  /* 没有成长档案的人 */
  assert.deepEqual(tabs(CANDY, {}), ['知识库']);
  assert.deepEqual(tabs(CANDY, { legacy: true }), ['知识库', '培训'], '有 REQ-036 的旧培训路径 → 留「培训 › 我的培训」');
  assert.deepEqual(tabs(SKYE, { profile: true, legacy: true }), ['我的成长', '知识库'], '有成长档案的人:旧培训路径在成长档案里,不多一个页签');
  /* 老的调用(第三个参数是布尔)照旧 */
  assert.deepEqual(G.growthTabs(id(PD), null, true).map((x) => x.view), ['profile', 'knowledge', 'training', 'teamtrain', 'kpi']);
  assert.deepEqual(G.growthTabs(id(SKYE), null, true).map((x) => x.view), ['profile', 'knowledge']);
  /* 英文:没有中文;带教人的页签 */
  for (const x of [...G.growthTabs(id(JM), null, { profile: true, mentor: true }), ...G.growthTabs(id(PD), null, true)]) assert.ok(!CJK.test(x.en) && x.en.length > 3, x.en);
  assert.equal(G.growthTabs(id(JM), null, { profile: true, mentor: true })[2].en, 'My mentees');
  /* 进「PM 成长」默认落在哪 */
  assert.equal(G.growthDefault(id(JM), { profile: true, mentor: true }), 'profile');
  assert.equal(G.growthDefault(id(CANDY), {}), 'knowledge');
  assert.equal(G.growthDefault(id(CANDY), { legacy: true }), 'training');
  assert.equal(G.growthDefault(id(PD), true), 'profile');
  /* 「培训」里的子页签 */
  assert.deepEqual(L.trainTabs({ full: true, mentor: true, profile: true, legacy: false }), ['review', 'fix', 'place', 'coach', 'cards', 'matrix', 'paths', 'mods', 'legacy'], 'PD / BD 不变');
  assert.deepEqual(L.trainTabs({ full: false, mentor: true, profile: true, legacy: false }), ['review', 'coach', 'place'], '带教人:待我评估、每周带教、入职定级');
  assert.deepEqual(L.trainTabs({ full: false, mentor: false, profile: true, legacy: true }), []);
  assert.deepEqual(L.trainTabs({ full: false, mentor: false, profile: false, legacy: true }), ['mine']);
  assert.deepEqual(L.trainTabs({ full: false, mentor: false, profile: false, legacy: false }), []);
});

test('纯计算 · 验收 ③:旧网址 —— 收掉的 4 样 = 没有权限;别的照老规则落到「我的成长」', () => {
  const jm = { profile: true, mentor: true }, skye = { profile: true }, candy = {};
  for (const [who, f] of [[JM, jm], [SKYE, skye], [ALICE, skye], [CANDY, candy], [FIN, candy]] as const) {
    assert.deepEqual(gv(who, 'teamtrain', undefined, f), { tab: 'teamtrain', ok: false }, `${who.name} teamtrain`);
    assert.deepEqual(gv(who, 'teamtrain', 'sg', f), { tab: 'teamtrain', ok: false });
    for (const s of ['cards', 'mods', 'fix', 'mods:M3', 'cards:Alice', 'courses']) assert.deepEqual(gv(who, 'training', s, f), { tab: 'training', ok: false }, `${who.name} ${s}`);
  }
  /* 带教人:三个子页签、s=home(页签自己带的) */
  for (const s of ['review', 'coach', 'coach:Alice', 'place', 'home']) assert.deepEqual(gv(JM, 'training', s, jm), { tab: 'training', ok: true }, s);
  /* 不带子页签、s=mine:成长档案(REQ-096 原规则) */
  assert.deepEqual(gv(JM, 'training', undefined, jm), { tab: 'profile', ok: true });
  assert.deepEqual(gv(JM, 'training', 'mine', jm), { tab: 'profile', ok: true });
  /* REQ-083 收掉的(能力矩阵、路径…):老规则 = 落到「我的培训」,现在是我的成长 */
  for (const s of ['matrix', 'paths', 'legacy']) { assert.deepEqual(gv(JM, 'training', s, jm), { tab: 'profile', ok: true }, s); assert.deepEqual(gv(SKYE, 'training', s, skye), { tab: 'profile', ok: true }, s); }
  /* 不带人的 PM:没有「我带的人」—— 待我评估 / 每周带教的旧书签落到我的成长(不报错、不白屏) */
  for (const s of ['review', 'coach', 'place', 'home']) assert.deepEqual(gv(SKYE, 'training', s, skye), { tab: 'profile', ok: true }, s);
  /* Sales:没有旧培训路径 = 没有「培训」;有 = 我的培训 */
  assert.deepEqual(gv(CANDY, 'training', undefined, candy), { tab: 'training', ok: false });
  assert.deepEqual(gv(CANDY, 'training', 'mine', { legacy: true }), { tab: 'training', ok: true });
  assert.deepEqual(gv(CANDY, 'growth', undefined, candy), { tab: 'knowledge', ok: true });
  assert.deepEqual(gv(CANDY, 'knowledge', undefined, candy), { tab: 'knowledge', ok: true });
  /* PD / BD:全部照旧 */
  for (const u of [PD, BD, FW]) {
    assert.deepEqual(gv(u, 'teamtrain', undefined, { profile: true }), { tab: 'teamtrain', ok: true });
    for (const s of ['cards', 'mods', 'fix', 'matrix', 'paths', 'legacy', 'review', 'coach', 'place', 'home']) assert.deepEqual(gv(u, 'training', s, { profile: true }), { tab: 'training', ok: true }, s);
    assert.deepEqual(gv(u, 'kpi', undefined, { profile: true }), { tab: 'kpi', ok: true });
  }
  /* KPI 的规则没有动 */
  assert.deepEqual(gv(SKYE, 'kpi', undefined, skye), { tab: 'profile', ok: true });
  assert.deepEqual(gv(CANDY, 'kpi', undefined, candy), { tab: 'kpi', ok: false });
});

test('纯计算:模块库只给编号和名称;负责人的升级和回退', () => {
  const mods = [
    { id: 'M0', zh: '沟通', en: 'Comms', outZh: '一页纸', outEn: 'One-pager', passZh: '标准 0', passEn: 'Std 0', noteZh: '说明', noteEn: 'Note', docs: ['k1'], task: '' },
    { id: 'M3', zh: '排期', en: 'Schedule', outZh: '排期表', outEn: 'Plan', passZh: '标准 3', passEn: 'Std 3', noteZh: '', noteEn: '', docs: ['k2', 'k3'], task: 'm3' },
    { id: 'M8', zh: '复盘', en: 'Retro', outZh: '复盘稿', outEn: 'Retro note', passZh: '标准 8', passEn: 'Std 8', noteZh: '', noteEn: '', docs: [], task: '', off: true },
  ];
  const out = L.modsFor(mods, new Set(['M3']), new Set(['M0']));
  assert.deepEqual(out[1], mods[1], '自己要修的:给全的');
  assert.deepEqual(out[0], { id: 'M0', zh: '沟通', en: 'Comms', outZh: '一页纸', outEn: 'One-pager', passZh: '', passEn: '', noteZh: '', noteEn: '', docs: [], task: '' }, '路径上并排的:多留一个产出');
  assert.deepEqual(out[2], { id: 'M8', zh: '复盘', en: 'Retro', outZh: '', outEn: '', passZh: '', passEn: '', noteZh: '', noteEn: '', docs: [], task: '', off: true }, '别的:只有编号、名称、停用没有');
  const tasks = [{ id: 'm1' }, { id: 'm3' }] as unknown as import('../train068cfg.ts').TModule[];
  assert.deepEqual(L.tasksFor(tasks, mods, new Set(['M3'])).map((x) => x.id), ['m3']);
  assert.deepEqual(L.tasksFor(tasks, mods, new Set(['M0'])), []);

  const users = [{ name: '总监 PD', role: 'director' }, { name: 'BD', role: 'bd' }, { name: 'FW', role: 'bd' }, { name: 'JM', role: 'pm' }, { name: 'Old PD', role: 'director', disabled: true }];
  /* 新加坡 = JM(PM)→ 唯一的总监;深圳 = FW(BD)不动 */
  assert.deepEqual(L.fixOwners({ sz: 'FW', sg: 'JM' }, users), { owners: { sz: 'FW', sg: '总监 PD' }, changes: [{ block: 'sg', from: 'JM', to: '总监 PD' }] });
  /* 有两个总监 / 没有总监 → 留空 */
  assert.deepEqual(L.fixOwners({ sz: 'FW', sg: 'JM' }, [...users, { name: 'PD2', role: 'director' }]).owners, { sz: 'FW', sg: '' });
  assert.deepEqual(L.fixOwners({ sz: 'JM', sg: 'JM' }, users.filter((u) => u.role !== 'director')).changes, [{ block: 'sz', from: 'JM', to: '' }, { block: 'sg', from: 'JM', to: '' }]);
  /* 本来就空着的、本来就是 PD / BD 的不动;账号已经不在的人 = 不是 PD / BD */
  assert.deepEqual(L.fixOwners({ sz: '', sg: '总监 PD' }, users).changes, []);
  assert.deepEqual(L.fixOwners({ sz: 'Nobody', sg: 'BD' }, users).changes, [{ block: 'sz', from: 'Nobody', to: '总监 PD' }]);
  /* 回退:还是升级写的值 → 改回去;PD / BD 后来又改过的不动 */
  const ch = [{ block: 'sg', from: 'JM', to: '总监 PD' }];
  assert.deepEqual(L.restoreOwners({ sz: 'FW', sg: '总监 PD' }, ch), { owners: { sz: 'FW', sg: 'JM' }, restored: ch, kept: [] });
  assert.deepEqual(L.restoreOwners({ sz: 'FW', sg: 'BD' }, ch), { owners: { sz: 'FW', sg: 'BD' }, restored: [], kept: [{ block: 'sg', from: 'JM', to: '总监 PD', now: 'BD' }] });
  /* 情境卡:库只有 PD / BD;带教人能抽题 */
  const cm = (o: Partial<{ admin: boolean; mentor: boolean; coached: boolean; role: string }>) => ({ name: 'x', role: 'pm', admin: false, mentor: false, coached: false, ...o });
  assert.deepEqual([canReadCards(cm({ admin: true })), canEditCards(cm({ admin: true })), canDrawCards(cm({ admin: true }))], [true, true, true]);
  assert.deepEqual([canReadCards(cm({ mentor: true })), canEditCards(cm({ mentor: true })), canDrawCards(cm({ mentor: true }))], [false, false, true]);
  assert.deepEqual([canReadCards(cm({ coached: true })), canEditCards(cm({})), canDrawCards(cm({ coached: true }))], [false, false, false]);
});

test('准备:带教关系、新人期、团队培训的负责人(升级前:深圳 FW、新加坡 JM)和旧数据', () => {
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'JM', level: 'senior' })), 200);
  for (const w of ['Alice', 'Tess']) assert.equal(status(() => run(PD, { op: 'setMentor', user: w, mentor: 'JM' })), 200, w);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Alice', start: '2026-12-21' })), 200);
  /* 升级前的样子:负责人里有不是 PD / BD 的人(REQ-069 当时谁都能当),Skye 提过一条要求,JM(当时的负责人)排过一场给 Alice 的培训 */
  const rules = TP.getTpRules(d);
  TP.saveTpRules(d, { ...rules, owners: { sz: 'FW', sg: 'JM' } });
  d.prepare('INSERT INTO tp_requests (block, by, content, at) VALUES (?, ?, ?, ?)').run('sg', 'Skye', '想学怎么跟客户确认范围', NOW - 5 * 86400000);
  d.prepare("INSERT INTO tp_plans (block, month, week, content, audience, by, at) VALUES ('sg', '2026-12', 5, '范围确认', ?, 'JM', ?)").run(JSON.stringify(['Alice']), NOW - 3 * 86400000);
  assert.deepEqual(meOf(d, JM).mentees.sort(), ['Alice', 'Tess']);
});

test('验收 ⑦:升级 —— 新加坡负责人 JM → 总监 PD,深圳不动;原值留底、报告写了;只跑一次', () => {
  /* 测试库第一次启动时已经跑过一次(那时没有规则这一行 = 什么也不用改);把记号去掉,当成「带着旧数据升级」再跑 */
  assert.ok(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(S.MIG_101), '启动时记了一笔');
  d.prepare('DELETE FROM meta WHERE key = ?').run(S.MIG_101);
  const before = (d.prepare("SELECT value FROM app_settings WHERE key = 'rules069'").get() as { value: string }).value;
  const reqs = d.prepare('SELECT * FROM tp_requests').all(), plans = d.prepare('SELECT * FROM tp_plans').all();
  const r = S.migrate101(d, dir, NOW);
  assert.deepEqual(r?.changes, [{ block: 'sg', from: 'JM', to: '总监 PD' }]);
  assert.deepEqual(TP.getTpRules(d).owners, { sz: 'FW', sg: '总监 PD' });
  /* 只改了负责人这一项 */
  const a = JSON.parse(before), b = JSON.parse((d.prepare("SELECT value FROM app_settings WHERE key = 'rules069'").get() as { value: string }).value);
  assert.deepEqual({ ...b, owners: null }, { ...a, owners: null });
  assert.deepEqual(d.prepare('SELECT * FROM tp_requests').all(), reqs, '要求一行没动');
  assert.deepEqual(d.prepare('SELECT * FROM tp_plans').all(), plans, '计划一行没动');
  /* 原值留底 + 报告 */
  assert.equal((d.prepare('SELECT value FROM meta WHERE key = ?').get(S.MIG_101_PREV) as { value: string }).value, before);
  assert.ok(r!.report && fs.existsSync(r!.report), '报告写在 data/migrations');
  assert.match(path.basename(r!.report), /^101-team-owner-\d{8}-\d{6}\.md$/);
  const txt = fs.readFileSync(r!.report, 'utf8');
  assert.ok(txt.includes('新加坡负责人:JM → 总监 PD'), txt);
  assert.ok(!txt.includes('深圳负责人'), '深圳没动,不写');
  assert.ok(txt.includes(before), '报告里有原来那一行');
  /* 再启动不会再跑 */
  assert.equal(S.migrate101(d, dir, NOW + MIN), null);
  assert.deepEqual(TP.getTpRules(d).owners, { sz: 'FW', sg: '总监 PD' });
});

test('验收 ⑨③:团队培训规划的接口 —— 不是 PD / BD 的人读、写、提要求、看提醒都是 403;旧要求还在', () => {
  for (const me of [JM, SKYE, KIAN, ALICE, CANDY, FIN]) {
    assert.equal(status(() => tpData(me)), 403, `${me.name} 读`);
    assert.equal(status(() => tp(me, { op: 'request', block: 'sg', content: '想听报价' })), 403, `${me.name} 提要求`);
    assert.equal(status(() => TP.alertsTp(d, me, NOW)), 403, `${me.name} 提醒`);
    assert.equal(TP.canSeeTp(me), false);
  }
  /* 原来的负责人 JM:回复、排计划也不行了 */
  const rid = (d.prepare('SELECT id FROM tp_requests').get() as { id: number }).id;
  assert.equal(status(() => tp(JM, { op: 'reply', id: rid, status: 'planned', reply: '排到 1 月' })), 403);
  assert.equal(status(() => tp(JM, { op: 'planAdd', block: 'sg', month: '2027-01', week: 2, content: '报价', audience: ['Alice'] })), 403);
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tp_requests').get() as { n: number }).n, 1, '被拒的没有写进去');
  try { tp(SKYE, { op: 'request', block: 'sg', content: 'x' }); assert.fail(); } catch (e) { const m = (e as Error).message; assert.match(m, /PD \/ BD/); assert.ok(m.includes(' / ') && !CJK.test(m.split(' / ').pop()!), m); }
  /* PD / BD(含 FW)照常;以前 Skye 提的要求还在、照常显示提的人 */
  for (const me of [PD, BD, FW]) {
    const b = tpData(me);
    const r = (b.blocks.sg as { requests: { by: string; content: string }[] }).requests;
    assert.deepEqual(r.map((x) => [x.by, x.content]), [['Skye', '想学怎么跟客户确认范围']], me.name);
    assert.equal(status(() => TP.alertsTp(d, me, NOW)), 200);
  }
  /* 新的负责人(总监 PD)能回复;BD 不是这一块的负责人,只能提要求 */
  assert.deepEqual(tpData(PD).me.owns, ['sg']); assert.deepEqual(tpData(FW).me.owns, ['sz']); assert.deepEqual(tpData(BD).me.owns, []);
  assert.equal(status(() => tp(BD, { op: 'reply', id: rid, status: 'planned', reply: 'x' })), 403);
  assert.equal(status(() => tp(BD, { op: 'request', block: 'sg', content: 'BD 提的' })), 200);
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tp_requests').get() as { n: number }).n, 2);
});

test('验收 ⑧:负责人只能选 PD / BD 的账号 —— 下拉里只列、接口也拦', () => {
  const b = tpData(PD);
  assert.deepEqual(b.users.map((u) => u.name).sort(), ['BD', 'FW', '总监 PD'].sort());
  assert.ok(b.users.every((u) => L.isPdBd(u.role)));
  const rules = TP.getTpRules(d);
  for (const who of ['JM', 'Skye', 'Candy']) assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...rules, owners: { sz: 'FW', sg: who } } })), 400, who);
  assert.deepEqual(TP.getTpRules(d).owners, { sz: 'FW', sg: '总监 PD' }, '没存进去');
  try { tp(PD, { op: 'rules', rules: { ...rules, owners: { sz: 'FW', sg: 'JM' } } }); assert.fail(); } catch (e) { const m = (e as Error).message; assert.match(m, /负责人只能选 PD \/ BD/); assert.ok(!CJK.test(m.split(' / ').pop()!), m); }
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...rules, owners: { sz: 'FW', sg: 'BD' } } })), 200);
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...rules, owners: { sz: 'FW', sg: '' } } })), 200, '可以留空');
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...rules, owners: { sz: 'FW', sg: '总监 PD' } } })), 200);
  /* 负责人后来不再是 PD / BD(角色被改了)→ 这一块标成「要重新指定」;改别的规则不会被卡住 */
  d.prepare("UPDATE users SET role = 'pm' WHERE name = 'FW'").run();
  assert.equal((tpData(PD).blocks.sz as { ownerOff: boolean }).ownerOff, true);
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...TP.getTpRules(d), replyDays: 4 } })), 200);
  d.prepare("UPDATE users SET role = 'bd' WHERE name = 'FW'").run();
  assert.equal((tpData(PD).blocks.sz as { ownerOff: boolean }).ownerOff, false);
});

test('验收 ③②:情境卡 —— 库只有 PD / BD;带教人只拿到抽到的那一张,照样能抽、能打分', () => {
  const card = (me: typeof PD, scope: 'lib' | 'draw' = 'lib') => C.cardBundle(d, me, NOW, scope);
  const cs = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof C.CardError ? e.status : 500; } };
  /* 整个库:PD / BD 有;带教人、PM、新人、Sales 都是 403 */
  for (const me of [PD, BD, FW]) assert.ok(card(me).cards.length >= 10, me.name);
  for (const me of [JM, SKYE, KIAN, ALICE, CANDY, FIN]) assert.equal(cs(() => card(me)), 403, `${me.name} 读库`);
  /* 新增、修改、停用:带教人也不行了 */
  const one = card(PD).cards[0];
  const input = { situation: '客户临时加一个角度', explain: 'x', planA: 'a', planB: 'b', situationEn: '', explainEn: '', planAEn: '', planBEn: '', project: '', biz: '' };
  for (const me of [JM, SKYE, ALICE]) {
    assert.equal(cs(() => C.cardAct(d, me, { op: 'add', ...input }, NOW)), 403, `${me.name} add`);
    assert.equal(cs(() => C.cardAct(d, me, { op: 'edit', id: one.id, ...input }, NOW)), 403, `${me.name} edit`);
    assert.equal(cs(() => C.cardAct(d, me, { op: 'toggle', id: one.id, active: false }, NOW)), 403, `${me.name} toggle`);
  }
  assert.equal(cs(() => C.cardAct(d, BD, { op: 'toggle', id: one.id, active: true }, NOW)), 200);
  /* 抽题用的那一份:带教人有;不带人的 PM、本人、Sales 没有 */
  for (const me of [SKYE, KIAN, ALICE, CANDY]) assert.equal(cs(() => card(me, 'draw')), 403, `${me.name} draw`);
  const b0 = card(JM, 'draw');
  assert.deepEqual(b0.people.map((p) => p.name), ['Alice'], '只有自己带的、在带教名单里的人');
  assert.deepEqual(b0.cards, [], '还没抽:一张卡都没有');
  assert.equal(b0.hasCards, true);
  assert.deepEqual([b0.me.admin, b0.me.edit], [false, false]);
  /* 抽一题 → 只拿到这一张(含参考答案,打分要对照) */
  const r = C.cardAct(d, JM, { op: 'draw', user: 'Alice' }, NOW, () => 0);
  const b1 = card(JM, 'draw');
  assert.deepEqual(b1.cards.map((c) => c.id), [r.card]);
  assert.ok(b1.cards[0].explain && b1.cards[0].planA);
  assert.equal(b1.people[0].draw?.card, r.card);
  /* 打分 → 写进这一周的带教记录 */
  assert.equal(cs(() => C.cardAct(d, JM, { op: 'score', draw: r.draw, score: 2 }, NOW + MIN)), 200);
  assert.equal((d.prepare('SELECT scenario FROM coach_weeks WHERE user = ?').get('Alice') as { scenario: number }).scenario, 2);
  /* 以前抽过的卡:只有「情况」(历史记录里按界面语言显示),没有参考答案 */
  const seen = card(JM, 'draw').seen as Record<string, Record<string, string>>;
  assert.deepEqual(Object.keys(seen), [r.card]);
  assert.deepEqual(Object.keys(seen[r.card!]).sort(), ['situation', 'situationEn']);
  /* 别人的人不能抽;本人不能给自己抽 */
  assert.equal(cs(() => C.cardAct(d, SKYE, { op: 'draw', user: 'Alice' }, NOW)), 403);
  assert.equal(cs(() => C.cardAct(d, ALICE, { op: 'draw', user: 'Alice' }, NOW)), 403);
  /* PD / BD 用抽题那一份也是整个库 */
  assert.ok(card(PD, 'draw').cards.length >= 10);
  /* 知识库文档的「相关情境卡」:只有 PD / BD 拿得到 */
  d.prepare("INSERT INTO kb_docs (id, title, body, created_at, updated_at) VALUES ('k101', '范围确认怎么做', 'x', ?, ?)").run(NOW, NOW);
  assert.ok(Array.isArray(KB.linksOf(d, PD, 'k101', NOW).cards));
  for (const me of [JM, SKYE, ALICE]) assert.equal(KB.linksOf(d, me, 'k101', NOW).cards, null, me.name);
});

test('验收 ③④②:大包 —— 模块库只给编号和名称;自己 / 带的人要修的给全的;补训对应表只有 PD / BD', () => {
  const full = bundle(PD, NOW).config.mods;
  assert.ok(full.length >= 9 && full.every((m) => m.passZh), 'PD:整个库');
  const hidden = (m: { passZh: string; passEn: string; noteZh: string; noteEn: string; docs: string[]; task: string }) => !m.passZh && !m.passEn && !m.noteZh && !m.noteEn && !m.docs.length && !m.task;
  /* 不带人、已转正路上没有开过模块的 PM */
  const skye = bundle(SKYE, NOW);
  assert.deepEqual(skye.config.mods.map((m) => m.id), full.map((m) => m.id), '编号都在(排计划、看名字用)');
  assert.ok(skye.config.mods.every((m) => m.zh && hidden(m)), '只有编号和名称');
  assert.deepEqual(skye.config.modules, [], '实操任务的说明和评分表也不给');
  assert.deepEqual(skye.modDocs, {});
  assert.equal(skye.fix.map, null); assert.equal(skye.fix.tab, false);
  /* 新人 Alice:出关前提的 4 个模块本来就要修 → 这 4 个给全的(任务说明、教材、过关标准),别的只有名字 */
  const alice = bundle(ALICE, NOW);
  const on = alice.myMods.map((m) => m.id);
  assert.deepEqual(on.sort(), ['M0', 'M3', 'M5', 'M7']);
  for (const m of alice.config.mods) {
    if (on.includes(m.id)) assert.deepEqual(m, full.find((x) => x.id === m.id), `${m.id} 给全的`);
    else assert.ok(hidden(m), `${m.id} 只有名字`);
  }
  assert.deepEqual(alice.config.modules.map((x) => x.id).sort(), ['m1', 'm2', 'm3'], '这 3 个实操任务的说明照常');
  assert.equal(alice.fix.map, null); assert.equal(alice.fix.tab, false);
  /* 带教人 JM:自己带的人要修的给全的(做过关检查要对着过关标准);补训对应表、评估与补训页签没有了 */
  const jm = bundle(JM, NOW);
  for (const k of ['M0', 'M3', 'M5', 'M7']) assert.deepEqual(jm.config.mods.find((m) => m.id === k), full.find((m) => m.id === k), k);
  assert.ok(hidden(jm.config.mods.find((m) => m.id === 'M1')!));
  assert.equal(jm.fix.map, null); assert.equal(jm.fix.tab, false);
  assert.deepEqual(jm.people.map((p) => p.user).sort(), ['Alice', 'Tess'], '「我带的人」里只有名下的人');
  assert.ok(jm.queue.every((q) => ['Alice', 'Tess'].includes(q.user)));
  /* 带教人照样能给名下的人开模块、做过关检查;开了以后这个模块就给全的 */
  assert.equal(status(() => run(JM, { op: 'modOpen', user: 'Tess', mod: 'M1' })), 200);
  assert.deepEqual(bundle(JM, NOW).config.mods.find((m) => m.id === 'M1'), full.find((m) => m.id === 'M1'));
  assert.deepEqual(bundle(TESS, NOW).config.mods.find((m) => m.id === 'M1'), full.find((m) => m.id === 'M1'), '本人被开的模块照常打开');
  assert.ok(hidden(bundle(TESS, NOW).config.mods.find((m) => m.id === 'M2')!));
  assert.equal(status(() => run(JM, { op: 'modCheck', user: 'Tess', mod: 'M1', result: 'pass', basis: '看了他写的范围确认邮件' })), 200);
  assert.equal(status(() => run(SKYE, { op: 'modOpen', user: 'Tess', mod: 'M2' })), 403, '不是他带的人');
  /* 模块库、补训对应表的改动接口:不是 PD / BD 都是 403 */
  for (const me of [JM, SKYE, ALICE]) {
    for (const op of ['modSave', 'modOff', 'modDel', 'fixRowSave', 'fixRowOff', 'behavSave', 'behavScorers']) assert.equal(status(() => run(me, { op, id: 'M1', mod: 'M1' })), 403, `${me.name} ${op}`);
    assert.equal(status(() => run(me, { op: 'config', part: 'mods', value: [] })), 403, `${me.name} config`);
  }
  /* PD / BD 的大包没有变 */
  const pd = bundle(PD, NOW);
  assert.ok(Array.isArray(pd.fix.map) && pd.fix.tab === true);
  assert.ok(pd.config.modules.length >= 3);
});

test('验收 ④:本人被排进的团队培训照常在自己的个人计划 / 成长档案里;知识库「用在」不泄露整个规划', () => {
  const mine = TP.teamFor(d, 'Alice');
  assert.deepEqual(mine.map((x) => x.content), ['范围确认']);
  assert.deepEqual(TP.teamFor(d, 'Skye'), []);
  /* 这一场挂上教材(PD 是现在的负责人) */
  const pid = (d.prepare('SELECT id FROM tp_plans').get() as { id: number }).id;
  assert.equal(status(() => tp(PD, { op: 'planEdit', id: pid, month: '2026-12', week: 5, content: '范围确认', audience: ['Alice'], mods: [], docs: ['k101'] })), 200);
  const used = (me: typeof PD) => KB.linksOf(d, me, 'k101', NOW).used.filter((u) => u.kind === 'team').length;
  assert.equal(used(PD), 1); assert.equal(used(ALICE), 1, '自己被排进去的那一场'); assert.equal(used(JM), 1, '带的人被排进去的');
  assert.equal(used(SKYE), 0, '和自己没关系的场次不列'); assert.equal(used(CANDY), 0);
});

test('验收 ⑩:带教对象全部移走 → 不再是带教人;指定带教对象 → 是', () => {
  const mentor = (u: typeof PD) => meOf(d, u).mentees.length > 0;
  assert.equal(mentor(JM), true); assert.equal(mentor(SKYE), false);
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Skye', level: 'senior' })), 200);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Tess', mentor: 'Skye' })), 200);
  assert.equal(mentor(SKYE), true, 'Skye 多出「我带的人」');
  assert.deepEqual(bundle(SKYE, NOW).people.map((p) => p.user), ['Tess']);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Alice', mentor: '' })), 200);
  assert.equal(mentor(JM), false, 'JM 名下没有人了');
  assert.deepEqual(L.trainTabs({ full: false, mentor: mentor(JM), profile: true, legacy: false }), []);
  assert.deepEqual(tabs(JM, { profile: true, mentor: mentor(JM) }), ['我的成长', '知识库']);
  try { C.cardBundle(d, JM, NOW, 'draw'); assert.fail('不带人了,抽题那一份也拿不到'); } catch (e) { assert.equal((e as { status?: number }).status, 403); }
  /* 放回去 */
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Alice', mentor: 'JM' })), 200);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Tess', mentor: 'JM' })), 200);
});

test('回退:负责人改回原来的人;PD / BD 升级后又改过的那一块不动;记号去掉', () => {
  const dry = S.rollback101(d, false);
  assert.deepEqual(dry.changes, [{ block: 'sg', from: 'JM', to: '总监 PD' }]);
  assert.deepEqual(dry.restored, dry.changes); assert.deepEqual(dry.kept, []);
  assert.deepEqual(TP.getTpRules(d).owners, { sz: 'FW', sg: '总监 PD' }, '只看不写');
  /* 用户改名:升级记录跟着改 */
  S.rename101(d, 'JM', 'JM2');
  assert.deepEqual(S.rollback101(d, false).changes, [{ block: 'sg', from: 'JM2', to: '总监 PD' }]);
  S.rename101(d, 'JM2', 'JM');
  const r = S.rollback101(d, true);
  assert.deepEqual(r.restored, [{ block: 'sg', from: 'JM', to: '总监 PD' }]);
  assert.deepEqual(TP.getTpRules(d).owners, { sz: 'FW', sg: 'JM' });
  assert.equal(d.prepare('SELECT 1 FROM meta WHERE key IN (?, ?)').get(S.MIG_101, S.MIG_101_PREV), undefined);
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tp_requests').get() as { n: number }).n, 2, '回退不删任何要求');
  /* 再升级一次;这一次 PD 把新加坡改给了 BD → 回退时这一块不动、列出来 */
  assert.deepEqual(S.migrate101(d, dir, NOW + 2 * MIN)?.changes, [{ block: 'sg', from: 'JM', to: '总监 PD' }]);
  assert.equal(status(() => tp(PD, { op: 'rules', rules: { ...TP.getTpRules(d), owners: { sz: 'FW', sg: 'BD' } } })), 200);
  const r2 = S.rollback101(d, true);
  assert.deepEqual(r2.restored, []);
  assert.deepEqual(r2.kept, [{ block: 'sg', from: 'JM', to: '总监 PD', now: 'BD' }]);
  assert.deepEqual(TP.getTpRules(d).owners, { sz: 'FW', sg: 'BD' });
  /* 没有升级记录时回退 = 什么都不做 */
  const r3 = S.rollback101(d, true);
  assert.deepEqual([r3.ran, r3.changes, r3.restored], [false, [], []]);
});
