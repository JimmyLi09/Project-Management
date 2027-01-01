/* REQ-090 · 左边菜单四项合成「PM 成长」;3 个内置职位改名;Sales 不看 KPI。
   这里测能在服务器这一边验的:
   · 页签谁看得到(纯函数,页面和这里用同一个);旧网址落到哪一页;
   · Sales:质量分接口 403(开关开着也一样)、反馈照填、只读得到自己填过的、PD 看得到;「Sales 看全部」存着的值不删;
   · 职位改名:显示名变了、key / 区间 / 每个人的级别不变;升级时把库里存的名字改一次(原值留底),回退改回去;自己加的职位不动。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-090-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { GROWTH_VIEWS, growthDefault, growthTabs, growthView, inGrowth } = await import('../growth090.ts');
const { BUILTIN_POSITIONS, POS_RENAME_090, cleanPositions, normPositions } = await import('../pos085.ts');
const { PM_LEVELS, pmLevelName } = await import('../train.ts');
const { PM_LEVEL_NAME, DEFAULT_KPI_RULES } = await import('../kpi.ts');
const { levelKeyName } = await import('../team067.ts');
const { localDay } = await import('../localDate.ts');
const { quarterOf } = await import('../kpi.ts');
const { getDb, createUser } = await import('../../server/db.ts');
const { KqError, act070, bundle070, getSwitches, salesOwnFb, scopeOf, todos070 } = await import('../../server/kpi070.ts');
const { getPositions, putPositions, setPmLevel, trainUser } = await import('../../server/trainStore.ts');
const { MIG_090, MIG_090_PREV, migrate090, renameStored090, rollback090 } = await import('../../server/req090.ts');

const d = getDb();
const PD = { name: 'PD', role: 'director' as const };
const FW = { name: 'FW', role: 'bd' as const };
const JM = { name: 'JM', role: 'pm' as const };
const SKYE = { name: 'Skye', role: 'pm' as const };
const CANDY = { name: 'Candy', role: 'sales' as const };
const SAM = { name: 'Sam', role: 'sales' as const };
const FIN = { name: 'Fin', role: 'finance' as const };
const ERIC = { name: 'Eric', role: 'member' as const };
const VERA = { name: 'Vera', role: 'viewer' as const };
for (const u of [PD, FW, JM, SKYE, CANDY, SAM, FIN, ERIC, VERA]) createUser(`t090_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
const NOW = Date.now();
const DAY = 86400_000;
const TODAY = localDay(new Date(NOW));
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof KqError ? e.status : 500; } };
type Me = Parameters<typeof bundle070>[1];
const view = (me: Me) => bundle070(d, me, { now: NOW });
const run = (me: Me, b: Record<string, unknown>) => act070(d, me, b, NOW);
const meta = (k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value;

/* ---------- 菜单 / 页签 ---------- */
/* REQ-096 改了两处(那一条的文档 2.4、2.1):「我的 KPI」页签去掉(PM 的 KPI 在成长档案里看);有成长档案的账号第一个页签是成长档案 / 我的成长。
   下面两个用例里和这两处有关的断言跟着改了,其余不变;成长档案那一个页签在 req096.test.ts 里测。
   REQ-101 又改了一处(那一条的文档 2.2、2.5):不是 PD / BD 的人没有「团队培训规划」;「培训」页签只给带教人(叫「我带的人」)
   和没有成长档案、但有旧培训路径的账号。下面和这一处有关的断言跟着改了;细的在 req101.test.ts 里测。 */
test('验收:页签谁看得到 —— PD / BD 4 个(知识库、培训管理、团队培训规划、KPI 看板);PM 没有 KPI 的页签(REQ-096);REQ-101:别人只有知识库(+ 带教人「我带的人」/ 有旧路径的「培训」)', () => {
  const ids = (me: Me, scope: 'all' | 'own' | null, flags = {}) => growthTabs(me, scope, flags).map((x) => x.view);
  assert.deepEqual(ids(PD, 'all'), ['knowledge', 'training', 'teamtrain', 'kpi']);
  assert.deepEqual(ids(FW, 'all'), ['knowledge', 'training', 'teamtrain', 'kpi']);
  /* REQ-101 以前:PM、Sales、Finance、成员、只读都是 知识库 / 培训 / 团队培训规划 */
  assert.deepEqual(ids(JM, 'own'), ['knowledge'], 'REQ-096:没有「我的 KPI」页签;REQ-101:没有团队培训规划,没带人也没有培训');
  assert.deepEqual(ids(JM, null, { mentor: true }), ['knowledge', 'training'], '带教人:多一个「我带的人」');
  for (const u of [CANDY, FIN, ERIC, VERA]) assert.deepEqual(ids(u, null), ['knowledge'], u.name);
  for (const u of [CANDY, FIN, ERIC, VERA]) assert.deepEqual(ids(u, null, { legacy: true }), ['knowledge', 'training'], `${u.name}:有旧培训路径(REQ-036)`);
  /* 就算传进来的范围不对(比如旧数据里 Sales 还是 all),Sales 也没有 KPI 的页签 */
  assert.deepEqual(ids(CANDY, 'all'), ['knowledge']);
  /* 培训这个页签:PD / BD 叫「培训管理」,带教人叫「我带的人」,有旧路径的叫「培训」;中英两套 */
  const tr = (me: Me, flags = {}) => growthTabs(me, null, flags).find((x) => x.view === 'training')!;
  assert.deepEqual([tr(PD).zh, tr(PD).en, tr(JM, { mentor: true }).zh, tr(JM, { mentor: true }).en, tr(CANDY, { legacy: true }).zh, tr(CANDY, { legacy: true }).en],
    ['培训管理', 'Training admin', '我带的人', 'My mentees', '培训', 'Training']);
  assert.ok(growthTabs(JM, 'own', { profile: true, mentor: true }).every((x) => x.zh && x.en), '每个页签都有中英文');
});

test('验收:旧网址落到新位置的同一页 —— knowledge / training / teamtrain 原样;kpi:PD / BD 是看板,PM 落到成长档案(REQ-096),Sales 没有权限;growth = 默认页签', () => {
  assert.deepEqual([...GROWTH_VIEWS], ['growth', 'profile', 'knowledge', 'training', 'teamtrain', 'kpi', 'mykpi']);
  assert.ok(inGrowth('training') && inGrowth('kpi') && inGrowth('mykpi') && !inGrowth('overview') && !inGrowth('rules'));
  for (const v of ['knowledge', 'training', 'teamtrain'] as const) assert.deepEqual(growthView(v, PD, null), { tab: v, ok: true });
  for (const u of [JM, CANDY, ERIC]) {
    assert.deepEqual(growthView('knowledge', u, null), { tab: 'knowledge', ok: true });
    /* REQ-101:团队培训规划只有 PD / BD;培训页要带着人、或有旧培训路径 */
    assert.deepEqual(growthView('teamtrain', u, null), { tab: 'teamtrain', ok: false }, `${u.name}:没有权限`);
    assert.deepEqual(growthView('training', u, null), { tab: 'training', ok: false });
    assert.deepEqual(growthView('training', u, null, { legacy: true }), { tab: 'training', ok: true }, '有旧培训路径:原来的培训页');
  }
  assert.deepEqual(growthView('kpi', PD, 'all'), { tab: 'kpi', ok: true });
  assert.deepEqual(growthView('kpi', JM, 'own', { profile: true }), { tab: 'profile', ok: true }, 'PM 的旧书签 ?v=kpi 落到成长档案(KPI 在里面)');
  assert.deepEqual(growthView('mykpi', JM, 'own', { profile: true }), { tab: 'profile', ok: true }, 'REQ-090 过渡用的 ?v=mykpi 也落到成长档案');
  assert.deepEqual(growthView('mykpi', PD, 'all'), { tab: 'kpi', ok: true }, 'PD / BD 没有「我的 KPI」,落到看板');
  assert.deepEqual(growthView('kpi', JM, null, { profile: true }), { tab: 'profile', ok: true }, '开关关着:还是落到成长档案,只是里面没有 KPI 那一块');
  assert.deepEqual(growthView('kpi', CANDY, null), { tab: 'kpi', ok: false }, 'Sales:没有权限');
  assert.deepEqual(growthView('kpi', CANDY, 'all'), { tab: 'kpi', ok: false }, 'Sales:范围传错了也没有权限');
  assert.deepEqual(growthView('mykpi', CANDY, null), { tab: 'kpi', ok: false });
  assert.deepEqual(growthView('kpi', ERIC, null), { tab: 'kpi', ok: false });
  /* 进「PM 成长」默认打开的页签:有成长档案的人 = 成长档案 / 我的成长(REQ-096);没有的(Sales…):有旧培训路径 = 培训,没有 = 知识库(REQ-101) */
  assert.deepEqual([growthDefault(PD, true), growthDefault(JM, true), growthDefault(CANDY, false), growthDefault(CANDY, { legacy: true })], ['profile', 'profile', 'knowledge', 'training']);
  assert.deepEqual(growthView('growth', PD, 'all', { profile: true }), { tab: 'profile', ok: true });
  assert.deepEqual(growthView('growth', CANDY, null), { tab: 'knowledge', ok: true });
  assert.deepEqual(growthView('growth', CANDY, null, { legacy: true }), { tab: 'training', ok: true });
});

/* ---------- Sales 不看 KPI ---------- */
test('验收 · 接口 403:Sales 调质量分接口拿不到任何 PM 的分数 —— 「Sales 看全部」开着也一样;存着的值不删', () => {
  /* 服务器上现在两个开关都是开:直接把旧值写进库 */
  d.prepare("INSERT INTO app_settings (key, value) VALUES ('kpi070', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ pmOwn: true, salesAll: true }));
  assert.deepEqual(getSwitches(d), { pmOwn: true, salesAll: true });
  assert.equal(scopeOf(CANDY, getSwitches(d)), null);
  assert.equal(status(() => view(CANDY)), 403);
  assert.deepEqual([scopeOf(PD, getSwitches(d)), scopeOf(FW, getSwitches(d)), scopeOf(JM, getSwitches(d))], ['all', 'all', 'own']);
  assert.deepEqual([FIN, ERIC, VERA].map((u) => status(() => view(u))), [403, 403, 403]);
  /* PD 只改「PM 看自己的」:不用再带 salesAll;存着的 salesAll 原样留着 */
  assert.equal(status(() => run(PD, { op: 'switches', switches: { pmOwn: false } })), 200);
  assert.deepEqual(getSwitches(d), { pmOwn: false, salesAll: true }, '已存的值不删');
  assert.equal(scopeOf(JM, getSwitches(d)), null, '「PM 看自己的」关掉:PM 进不了');
  assert.equal(status(() => view(JM)), 403);
  /* 旧页面还带着 salesAll 发过来也不出错,但改不动它 */
  assert.equal(status(() => run(FW, { op: 'switches', switches: { pmOwn: true, salesAll: false } })), 200);
  assert.deepEqual(getSwitches(d), { pmOwn: true, salesAll: true });
  assert.equal(status(() => view(CANDY)), 403);
  assert.deepEqual([JM, CANDY, ERIC].map((u) => status(() => run(u, { op: 'switches', switches: { pmOwn: false } }))), [403, 403, 403]);
  assert.equal(status(() => run(PD, { op: 'switches', switches: { pmOwn: 'yes' } })), 400);
});

test('验收:Sales 季度反馈照填 —— 在「我的待办」里填、能保存、读得回自己填过的;PD 在 KPI 看板里看得到;看不到别人填的,也没有任何分数', () => {
  /* 上线时间放到上个季度里:上个季度的反馈才会提醒 */
  const cur = quarterOf(TODAY);
  const prevEnd = new Date(`${cur.from}T12:00:00`).getTime() - DAY;
  d.prepare("INSERT INTO app_settings (key, value) VALUES ('req070Since', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(prevEnd - 20 * DAY));
  const todo = todos070(d, CANDY, NOW);
  assert.deepEqual([todo.length, todo[0].type, todo[0].names], [1, 'salesFb', ['JM', 'Skye']]);
  const own = salesOwnFb(d, CANDY, NOW);
  assert.deepEqual(own.quarters, [todo[0].quarter!, view(PD).quarter], '可以填的季度:上个季度(要提醒的)和本季度');
  assert.deepEqual([own.pms, own.mine], [['JM', 'Skye'], []]);
  /* 填:开关怎样都能填 */
  const fb = { op: 'salesFb', quarter: own.quarters[0], pm: 'JM', t1: '配合顺畅', t2: '客户表扬过', t3: '报价及时', score: 4 };
  assert.equal(status(() => run(CANDY, fb)), 200);
  assert.equal(status(() => run(SAM, { ...fb, t1: 'Sam 写的', score: 2 })), 200);
  assert.equal(status(() => run(CANDY, { ...fb, quarter: own.quarters[1], pm: 'Skye', score: 5 })), 200);
  const mine = salesOwnFb(d, CANDY, NOW).mine;
  assert.deepEqual(mine.map((x) => [x.quarter, x.pm, x.by, x.score]).sort(), [[own.quarters[0], 'JM', 'Candy', 4], [own.quarters[1], 'Skye', 'Candy', 5]].sort());
  assert.ok(mine.every((x) => x.by === 'Candy'), '只有自己填过的');
  assert.ok(!JSON.stringify(salesOwnFb(d, CANDY, NOW)).includes('Sam 写的'), '看不到别的 Sales 填的');
  /* 返回的东西里没有质量分、积分这些字段 */
  assert.deepEqual(Object.keys(salesOwnFb(d, CANDY, NOW)).sort(), ['mine', 'pms', 'quarters']);
  assert.deepEqual(Object.keys(mine[0]).sort(), ['at', 'by', 'pm', 'quarter', 'score', 't']);
  /* 再填 = 改 */
  run(CANDY, { ...fb, score: 3 });
  assert.equal(salesOwnFb(d, CANDY, NOW).mine.find((x) => x.pm === 'JM')!.score, 3);
  /* 待办里上个季度只剩 Skye */
  assert.deepEqual(todos070(d, CANDY, NOW)[0].names, ['Skye']);
  /* PD 在看板里看得到她填的(看上个季度) */
  const prevDay = localDay(new Date(prevEnd));
  const pq = quarterOf(prevDay);
  const pd = bundle070(d, PD, { from: pq.from, to: pq.to, now: NOW });
  assert.deepEqual(pd.salesFb.filter((x) => x.by === 'Candy').map((x) => [x.pm, x.score]), [['JM', 3]]);
  /* 这个只读接口只给 Sales:别的角色 403 */
  assert.deepEqual([PD, FW, JM, FIN, ERIC, VERA].map((u) => status(() => salesOwnFb(d, u, NOW))), [403, 403, 403, 403, 403, 403]);
  /* PM 仍然拿不到 Sales 的反馈 */
  assert.equal(view(JM).salesFb.length, 0);
  d.prepare("UPDATE app_settings SET value = ? WHERE key = 'req070Since'").run(String(NOW));
});

/* ---------- 职位改名 ---------- */
test('验收:3 个内置职位只改显示名,key 不变;所有写着职位名字的地方一起变;区间不变', () => {
  assert.deepEqual(BUILTIN_POSITIONS.map((p) => [p.key, p.name]), [['coord', 'Project Coordinator'], ['pm', 'Project Manager'], ['senior', 'Senior Project Manager'], ['director', 'Project Director']]);
  assert.deepEqual(BUILTIN_POSITIONS.map((p) => [p.mentor, p.next]), [[false, 'pm'], [false, 'senior'], [true, 'director'], [true, '']], '可当带教人、下一级没动');
  assert.deepEqual(PM_LEVELS.map((l) => [l.v, l.zh, l.en]), BUILTIN_POSITIONS.map((p) => [p.key, p.name, p.name]), '中英文界面都用这几个英文名');
  assert.deepEqual(PM_LEVEL_NAME, { coord: 'Project Coordinator', pm: 'Project Manager', senior: 'Senior Project Manager', director: 'Project Director' });
  assert.deepEqual([pmLevelName('pm'), pmLevelName('senior'), pmLevelName('director')], ['Project Manager', 'Senior Project Manager', 'Project Director']);
  assert.deepEqual([levelKeyName('senior', 'zh'), levelKeyName('director', 'en')], ['Senior Project Manager', 'Project Director'], '团队规则「每人同时最多带几个复杂项目」');
  assert.deepEqual(DEFAULT_KPI_RULES.bands, { coord: { lo: 40, hi: 70 }, pm: { lo: 60, hi: 90 }, senior: { lo: 90, hi: 120 }, director: null }, 'Senior 的区间 90 – 120 不变');
  assert.deepEqual(POS_RENAME_090, { pm: { from: 'PM', to: 'Project Manager' }, senior: { from: 'Senior PM', to: 'Senior Project Manager' }, director: { from: 'PM Director', to: 'Project Director' } });
});

test('验收:升级时把库里存的 3 个名称改一次(原值留底);自己加的职位、可当带教人、下一级、每个人的级别都不动;只跑一次', () => {
  /* 造成升级前的样子:库里存的是旧名字 + Engineer + PD 自己加的一个;PD 把 PM 的「可当带教人」勾上过 */
  const before = [
    { key: 'coord', name: 'Project Coordinator', mentor: false, next: 'pm' },
    { key: 'pm', name: 'PM', mentor: true, next: 'senior' },
    { key: 'senior', name: 'Senior PM', mentor: true, next: 'director' },
    { key: 'director', name: 'PM Director', mentor: true, next: '' },
    { key: 'engineer', name: 'Engineer', mentor: false, next: '' },
    { key: 'pabc1234', name: 'PM', mentor: false, next: '' },   // 自己加的职位碰巧也叫 PM:不动(只认内置的 key)
  ];
  const raw = JSON.stringify(before);
  d.prepare("UPDATE tr_config SET value = ?, updated_by = 'PD', updated_at = 111 WHERE key = 'positions'").run(raw);
  d.prepare('DELETE FROM meta WHERE key IN (?, ?)').run(MIG_090, MIG_090_PREV);
  setPmLevel(d, 'JM', 'senior'); setPmLevel(d, 'Skye', 'senior');
  const r = migrate090(d, dir, NOW)!;
  assert.deepEqual(r.changed, [{ key: 'pm', from: 'PM', to: 'Project Manager' }, { key: 'senior', from: 'Senior PM', to: 'Senior Project Manager' }, { key: 'director', from: 'PM Director', to: 'Project Director' }]);
  const stored = JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'positions'").get() as { value: string }).value) as typeof before;
  assert.deepEqual(stored.map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer', 'PM']);
  assert.deepEqual(stored.map((p) => [p.key, p.mentor, p.next]), before.map((p) => [p.key, p.mentor, p.next]), 'key、可当带教人、下一级原样');
  assert.equal(meta(MIG_090_PREV), raw, '原值留底');
  assert.ok(fs.existsSync(r.report) && fs.readFileSync(r.report, 'utf8').includes('Senior PM'), '写了一份报告');
  assert.deepEqual(getPositions(d).map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer', 'PM']);
  assert.deepEqual([trainUser(d, 'JM')!.pmLevel, trainUser(d, 'Skye')!.pmLevel], ['senior', 'senior'], '每个人的职位级别(存的是 key)不动');
  /* 只跑一次 */
  assert.equal(migrate090(d, dir, NOW + 1), null);
  assert.equal(meta(MIG_090_PREV), raw);
  /* 改名之后「管理职位」照常能保存(内置的仍然不能改名) */
  const cur = getPositions(d);
  assert.doesNotThrow(() => cleanPositions(cur, cur));
  assert.throws(() => cleanPositions(cur.map((p) => (p.key === 'pm' ? { ...p, name: 'PM' } : p)), cur), /不能改名/);
});

test('验收:回退 —— 3 个名称回到原来的;这之后 PD 加的职位、改的「可当带教人」保留;没有要回退的时候什么都不做', () => {
  /* 升级之后 PD 又加了一个职位、把 Engineer 设成可当带教人 */
  const cur = getPositions(d);
  putPositions(d, [...cur.map((p) => (p.key === 'engineer' ? { ...p, mentor: true } : p)), { key: 'pnew0001', name: 'Site Lead', mentor: false, next: '', builtin: false, line: 'pm' }], 'PD', NOW);
  const dry = rollback090(d, false);
  assert.deepEqual(dry.changed.map((c) => [c.key, c.from, c.to]), [['pm', 'Project Manager', 'PM'], ['senior', 'Senior Project Manager', 'Senior PM'], ['director', 'Project Director', 'PM Director']]);
  assert.equal(JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'positions'").get() as { value: string }).value)[1].name, 'Project Manager', '预览不写库');
  const done = rollback090(d, true);
  assert.equal(done.changed.length, 3);
  const stored = JSON.parse((d.prepare("SELECT value FROM tr_config WHERE key = 'positions'").get() as { value: string }).value) as { key: string; name: string; mentor: boolean }[];
  assert.deepEqual(stored.map((p) => p.name), ['Project Coordinator', 'PM', 'Senior PM', 'PM Director', 'Engineer', 'PM', 'Site Lead']);
  assert.equal(stored.find((p) => p.key === 'engineer')!.mentor, true, '升级之后改的东西保留');
  assert.equal(meta(MIG_090), undefined, '记号去掉了:以后再升级会再改一次');
  assert.equal(rollback090(d, true).changed.length, 0, '再跑一次:没有要回退的');
  /* 再升级一次:又改成新名字 */
  assert.equal(migrate090(d, dir, NOW + 2)!.changed.length, 3);
  /* 读的时候内置职位的名字一律按现在的代码(库里存什么都一样),自己加的按库里的 */
  assert.deepEqual(normPositions([{ key: 'pm', name: '随便什么' }, { key: 'px000001', name: 'Engineer' }]).map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer']);
});

test('没有存过职位清单、或者存的已经是新名字:不改,也不留底', () => {
  assert.deepEqual(renameStored090([{ key: 'pm', name: 'Project Manager' }, { key: 'senior', name: 'JM 自己改的' }], 'to').changed, [], '名字不是原来那个的不碰');
  assert.deepEqual(renameStored090('坏的', 'to'), { list: [], changed: [] });
  d.prepare('DELETE FROM meta WHERE key IN (?, ?)').run(MIG_090, MIG_090_PREV);
  assert.equal(migrate090(d, dir, NOW + 3), null, '已经是新名字');
  assert.equal(meta(MIG_090_PREV), undefined);
  assert.ok(meta(MIG_090), '记一笔,以后不再查');
});
