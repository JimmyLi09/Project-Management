/* REQ-094 · 每一关并排管理模块、1 对 1 固定提问、案例;晋级路线每一级的 4 段说明。
   验收(文档 §3)逐条:
   ① 晋级路线:4 个职位顺着「下一级」排,Engineer 排在后面;每格是现在这一级的人;
      Project Coordinator 的 4 段 = 附录 A;区间、晋级条件和升级前一样(这一条不碰那两份数据);
   ② Project Manager「这一级学什么」是空的(页面显示「待补充」)→ PD 填了保存后有;Engineer 4 段都是空的;
   ③ 效果图 关 3-1:M3、M4、M5 + 固定提问 + 案例;PD、带教人拿得到参考方案;
   ④ Alice(新人):拿得到模块、提问、案例题目,拿不到参考方案(接口里就是空的);
   ⑤ PD 把动画 关 2 的模块改成只有 M1:只有动画变,其他 6 个业务不变;恢复出厂;
   ⑥ 知识库:LED 的 B 文档在「关键节点」、W 条目在「特别要注意」;效果图是空的;往效果图 B 加一篇马上有;
   ⑦ 每周带教:正在走关 3-1 的人 → 「这周你用五问汇报过什么问题?对方怎么回应的?」;同一句只列一次;
   ⑧ 升级前后关卡状态、级别、能力矩阵完全一样;保存这些内容不改任何人的状态;不建表、不加字段,没保存过不写库;
   ⑨ 权限:只有 PD / BD 能改,带教人、学员、Sales 接口 403;⑩ 文案中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-094-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { addAssess, addTrack, levelsOf, savePlacement, viewOf } = await import('../../server/trainStore.ts');
const { coachBundle, coachPerson } = await import('../../server/coach080.ts');
const { createDoc } = await import('../../server/kb.ts');
const S = await import('../../server/ladder094.ts');
const L = await import('../ladder094.ts');
const { TRAIN_BIZ_KEYS } = await import('../train.ts');
type SideAll = import('../ladder094.ts').SideAll;
type PosTextView = import('../ladder094.ts').PosTextView;
type KbNodes = import('../ladder094.ts').KbNodes;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'bd');
const JM = U('JM', 'pm');        // Senior:Alice、Kai 的带教人
const MIA = U('Mia', 'pm');      // 另一个 Senior(不带人)
const ALICE = U('Alice', 'pm');  // 新人:效果图已经「了解」→ 正在走效果图 关 3-1
const KAI = U('Kai', 'pm');      // 新人:还没定级
const REX = U('Rex', 'pm');      // 老 PM:Project Manager,没有带教人、不在培训里
const EVA = U('Eva', 'member');  // Engineer
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, JM, MIA, ALICE, KAI, REX, EVA, CANDY]) createUser(`t094_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const NOW = new Date(2026, 0, 7, 10).getTime();      // 周三上午
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) { MSGS.push(e.message); return e.status; } console.error(e); return 500; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
type B94 = { side: SideAll; kbNodes: Record<string, KbNodes>; posinfo: Record<string, PosTextView> };
const b94 = (me: typeof PD, at = NOW) => bundle(me, at) as unknown as B94 & ReturnType<typeof bundle>;
const stagesOf = (who: string, at = NOW) => JSON.stringify({ st: viewOf(d, who, at).stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), lv: levelsOf(d, who) });
const cfgRows = () => JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key NOT IN ('side', 'posinfo') ORDER BY key").all());
const tables = () => (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name).join(',');
const cols = () => JSON.stringify((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tr_%' ORDER BY name").all() as { name: string }[]).map((t) => [t.name, (d.prepare(`PRAGMA table_info(${t.name})`).all() as { name: string }[]).map((c) => c.name)]));
const has = (key: string) => !!d.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(key);

test('纯计算:出厂值(附录 E、附录 A)', () => {
  assert.deepEqual(L.SIDE_STAGES, ['s2', 's3', 's4']);
  assert.deepEqual([L.DEFAULT_SIDE.s2.mods, L.DEFAULT_SIDE.s3.mods, L.DEFAULT_SIDE.s4.mods], [['M1', 'M2'], ['M3', 'M4', 'M5'], ['M6', 'M7', 'M8']]);
  assert.equal(L.DEFAULT_SIDE.s2.askZh, '这个业务哪个确认节点最容易出问题？为什么？');
  assert.equal(L.DEFAULT_SIDE.s3.askZh, '这周你用五问汇报过什么问题？对方怎么回应的？');
  assert.equal(L.DEFAULT_SIDE.s4.askZh, '这个项目里哪件事是你自己定的？哪件事你升级了？为什么？');
  assert.match(L.DEFAULT_SIDE.s3.caseZh, /^客户在渲染大图之后要求改角度/); assert.match(L.DEFAULT_SIDE.s3.keyZh, /^属于 Level 2。A 按变更处理/);
  assert.deepEqual([L.DEFAULT_SIDE.s2.caseZh, L.DEFAULT_SIDE.s2.keyZh, L.DEFAULT_SIDE.s4.caseZh, L.DEFAULT_SIDE.s4.keyZh], ['', '', '', ''], '关 2、关 3-2 没有案例');
  /* 中英两套:有中文的每一段都有英文,英文里没有中文 */
  for (const s of L.SIDE_STAGES) for (const k of ['ask', 'case', 'key'] as const) {
    const zh = L.DEFAULT_SIDE[s][`${k}Zh`], en = L.DEFAULT_SIDE[s][`${k}En`];
    assert.equal(!!zh, !!en, `${s}.${k}`); assert.ok(!CJK.test(en), `${s}.${k} 英文里有中文`);
  }
  /* 附录 A:4 个内置职位;「留位置,待补充」的格子是空的;附录里的 ★ 是记号,不进文字 */
  /* REQ-105:加了工程师线三级的出厂说明(附录 A 第二张表);PM 线这 4 个一个字没动 */
  assert.deepEqual(Object.keys(L.DEFAULT_POS_TEXT), ['coord', 'pm', 'senior', 'director', 'jr_engineer', 'engineer', 'sr_engineer']);
  const c = L.DEFAULT_POS_TEXT.coord;
  assert.equal(c.roleZh, '含实习生、新人。在带教人指导下跟项目，逐步独立带 Coordinator 级项目');
  assert.equal(c.decideZh, 'Level 1 安排类：自己提出，执行前确认；业务到「可独立」且管理行为过线后完全自主');
  assert.equal(c.learnZh, '定级后的个人计划：所选业务的关卡 + M0（必修）+ M1 – M8 按定级结果选 + 技能模块按需');
  assert.equal(c.assessZh, '业务测验、讲解和演练评分、签核；管理行为五项打分（平均 ≥ 3.5 且无一项低于 3）');
  assert.deepEqual([L.DEFAULT_POS_TEXT.pm.learnZh, L.DEFAULT_POS_TEXT.senior.learnZh], ['', ''], 'PM、Senior「这一级学什么」留位置');
  const dr = L.DEFAULT_POS_TEXT.director;
  assert.equal(dr.roleZh, '带团队、开发业务、创新'); assert.deepEqual([dr.decideZh, dr.learnZh, dr.assessZh], ['', '', '']);
  for (const [k, p] of Object.entries(L.DEFAULT_POS_TEXT)) for (const r of L.POS_ROWS) {
    const zh = p[`${r.k}Zh`], en = p[`${r.k}En`];
    assert.equal(!!zh, !!en, `${k}.${r.k}`); assert.ok(!CJK.test(en), `${k}.${r.k} 英文里有中文`); assert.ok(!zh.includes('★') && !en.includes('★'));
  }
  assert.ok(L.POS_ROWS.every((r) => r.zh && r.en && !CJK.test(r.en)));
});

test('纯计算:读、存、去掉参考方案', () => {
  const mods = ['M0', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8'];
  /* 没存过 = 出厂;存过的那一格用存的(哪怕是空的) */
  assert.deepEqual(L.sideOf({}, 'anim', 's2', mods), { ...L.DEFAULT_SIDE.s2, custom: false });
  const store = L.normSideStore({ anim: { s2: { mods: ['M1', 'M1', 'bad', 'M99'], askZh: ' 甲 ', extra: 1 }, s9: {} }, x: 'no', led: [] });
  assert.deepEqual(Object.keys(store), ['anim']); assert.deepEqual(Object.keys(store.anim), ['s2']);
  assert.deepEqual(store.anim.s2, { mods: ['M1', 'M99'], askZh: '甲', askEn: '', caseZh: '', caseEn: '', keyZh: '', keyEn: '' }, '不认识的字段丢掉、去重');
  assert.deepEqual(L.sideOf(store, 'anim', 's2', mods).mods, ['M1'], '模块库里已经没有的不显示');
  assert.equal(L.sideOf(store, 'anim', 's2', mods).custom, true);
  assert.deepEqual(L.sideOf(store, 'anim', 's3', mods), { ...L.DEFAULT_SIDE.s3, custom: false }, '同一个业务别的关还是出厂');
  assert.deepEqual(L.sideOf(store, 'led', 's2', mods).mods, ['M1', 'M2']);
  assert.deepEqual(L.sideOf({}, 'persp', 's3', ['M3', 'M5']).mods, ['M3', 'M5'], '出厂值里被删掉的模块也不显示');
  /* 去掉参考方案 */
  const all = L.sideAll({}, ['persp', 'anim'], mods);
  assert.ok(all.persp.s3.keyZh && all.persp.s3.keyEn);
  const red = L.redactSide(all);
  assert.deepEqual([red.persp.s3.keyZh, red.persp.s3.keyEn], ['', '']);
  assert.equal(red.persp.s3.caseZh, all.persp.s3.caseZh, '题目还在'); assert.deepEqual(red.persp.s3.mods, ['M3', 'M4', 'M5']);
  assert.ok(all.persp.s3.keyZh, '原来那份没被改');
  /* 保存前的检查 */
  assert.deepEqual(L.cleanSideStage({ mods: ['M5', 'M1'], askZh: '问' }, mods).mods, ['M1', 'M5'], '按模块库的顺序');
  assert.throws(() => L.cleanSideStage({ mods: ['M1', 'M42'] }, mods), /模块库里没有 M42/);
  assert.throws(() => L.cleanSideStage({ mods: [], askZh: 'x'.repeat(301) }, mods), /最多 300 个字/);
  assert.throws(() => L.cleanSideStage({ mods: [], keyZh: '只有参考' }, mods), /写了参考方案就要写案例题目/);
  assert.deepEqual(L.cleanSideStage({}, mods), { mods: [], askZh: '', askEn: '', caseZh: '', caseEn: '', keyZh: '', keyEn: '' }, '可以全部清空');
  /* 职位 4 段 */
  /* 没有出厂说明的职位(PD / BD 自己加的)= 4 段都空;REQ-105 起 Engineer 有出厂说明了 */
  assert.deepEqual(L.posTextOf({}, 'pcustom1'), { ...L.EMPTY_POS_TEXT, custom: false });
  assert.deepEqual(L.posTextOf({}, 'engineer'), { ...L.DEFAULT_POS_TEXT.engineer, custom: false });
  assert.deepEqual(L.posTextOf({}, 'coord'), { ...L.DEFAULT_POS_TEXT.coord, custom: false });
  const ps = L.normPosStore({ pm: { learnZh: ' 学 ', zzz: 1 }, bad: 1 });
  assert.deepEqual(Object.keys(ps), ['pm']);
  assert.deepEqual(L.posTextOf(ps, 'pm'), { ...L.EMPTY_POS_TEXT, learnZh: '学', custom: true }, '存过的用存的,不再套出厂值');
  assert.throws(() => L.cleanPosText({ roleZh: 'x'.repeat(601) }), /「定位」最多 600 个字/);
});

test('纯计算:晋级路线的顺序、晋级条件写成字、1 对 1 提问去重、知识库的两块', () => {
  const P = (key: string, next = '') => ({ key, next });
  const order = (list: { key: string; next: string }[]) => L.ladderOrder(list).map((x) => `${x.pos.key}${x.arrow ? '→' : ''}${x.line ? '' : '*'}`);
  assert.deepEqual(order([P('coord', 'pm'), P('pm', 'senior'), P('senior', 'director'), P('director'), P('engineer')]), ['coord→', 'pm→', 'senior→', 'director', 'engineer*']);
  assert.deepEqual(order([P('engineer'), P('director'), P('senior', 'director'), P('pm', 'senior'), P('coord', 'pm')]), ['coord→', 'pm→', 'senior→', 'director', 'engineer*'], '清单顺序乱了也顺着下一级排');
  assert.deepEqual(order([P('coord', 'pm'), P('pm'), P('eng1', 'eng2'), P('eng2'), P('x', 'gone')]), ['coord→', 'pm', 'eng1→', 'eng2', 'x*'], '两条线;下一级指向不存在的职位 = 不在线上');
  assert.deepEqual(order([P('a', 'b'), P('b', 'a'), P('c')]), ['a→', 'b', 'c*'], '绕成圈也不会死循环');
  /* 晋级条件 */
  const promo = { id: 'coord-pm', from: 'coord', to: 'pm', matrix: [{ bizs: ['persp', 'anim', 'model', 'led'], level: 3 as const, need: 3 }], mentees: 0, kpi: { min: 60, quarters: 2 }, manual: [{ id: 'm', zh: '总监面谈', en: 'Director interview' }] };
  const zh = L.promoLines(promo, 'zh', (k) => k.toUpperCase(), (v) => ['', '了解', '可协助', '可独立'][v]);
  assert.deepEqual(zh, ['PERSP / ANIM / MODEL / LED 中至少 3 个「可独立」', '季度项目分值 ≥ 60 · 连续 2 个季度', '总监面谈(PD / BD 手动勾)']);
  const en = L.promoLines(promo, 'en', (k) => k, (v) => ['', 'Aware', 'Can assist', 'Independent'][v]);
  assert.ok(en.every((x) => !CJK.test(x.replace(/[「」]/g, ''))), en.join('|'));
  assert.deepEqual(L.promoLines(null, 'zh', (k) => k, () => ''), []);
  /* 1 对 1 提问:只算正在走的业务关(已解锁、还没过);同一句只列一次 */
  const side = (_b: string, sid: 's2' | 's3' | 's4') => L.DEFAULT_SIDE[sid];
  const st = (track: string, sid: string, status: string) => ({ track, sid, status });
  const asks = L.asksFor([st('main', 's1', 'open'), st('persp', 's2', 'exempt'), st('persp', 's3', 'open'), st('persp', 's4', 'locked'), st('anim', 's2', 'open'), st('led', 's2', 'open'), st('anim', 's3', 'locked'), st('model', 's2', 'passed')], side);
  assert.deepEqual(asks.map((a) => [a.zh, a.at.map((x) => `${x.biz}.${x.sid}`)]), [
    ['这个业务哪个确认节点最容易出问题？为什么？', ['anim.s2', 'led.s2']],
    ['这周你用五问汇报过什么问题？对方怎么回应的？', ['persp.s3']],
  ]);
  assert.deepEqual(L.asksFor([st('persp', 's3', 'passed'), st('main', 's0', 'open')], side), [], '没有正在走的业务关 = 没有');
  assert.deepEqual(L.asksFor([st('persp', 's3', 'open')], () => ({ askZh: '', askEn: '' })), [], '这一关没写提问 = 不列');
  /* 知识库 */
  const kb = L.kbNodesOf([
    { id: 'a', title: 'LED 重点注意', biz: 'led', sec: 'W' }, { id: 'b', title: 'LED D', biz: 'led', sec: 'D' }, { id: 'c', title: 'LED B', titleEn: 'LED B en', biz: 'led', sec: 'B' },
    { id: 'e', title: 'LED C', biz: 'led', sec: 'C' }, { id: 'f', title: '总览', biz: 'overview', sec: 'B' }, { id: 'g', title: '没归类', biz: null, sec: null },
  ], ['persp', 'led']);
  assert.deepEqual(kb.led.nodes.map((x) => x.id), ['c', 'b'], 'B 在前、D 在后;C 不算'); assert.deepEqual(kb.led.watch.map((x) => x.id), ['a']);
  assert.equal(kb.led.nodes[0].titleEn, 'LED B en');
  assert.deepEqual(kb.persp, { nodes: [], watch: [] }); assert.equal(kb.overview, undefined);
});

const BEFORE: Record<string, string> = {};
let CFG0 = '', TABLES0 = '', COLS0 = '', MATRIX0 = '';
const matrixOf = () => JSON.stringify((bundle(PD, NOW).matrix || []).map((r) => [r.name, r.pmLevel, r.mentor, r.levels, r.selected, r.noviceDone, r.promo]));

test('准备:职位、带教关系、新人期;Alice 定过级(效果图「了解」→ 关 3-1 在走)', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Mia', 'senior'], ['Rex', 'pm'], ['Alice', 'coord'], ['Kai', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Alice', 'Kai']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200, who);
  for (const who of ['Alice', 'Kai']) assert.equal(status(() => run(PD, { op: 'startNovice', user: who, start: '2026-01-05' })), 200, who);
  savePlacement(d, 'Alice', { self: { persp: 'done' }, bizs: ['persp', 'anim'], levels: { persp: 1 }, comment: '效果图做过' }, 'JM', NOW);
  for (const b of ['persp', 'anim']) addTrack(d, 'Alice', b, 'JM', 'placement', NOW);
  assert.equal(status(() => run(PD, { op: 'setLevel', user: 'Alice', biz: 'persp', level: 1, reason: '入职定级:效果图做过' })), 200);
  /* 关 0、关 1 已经过了(测试库里直接记过关) */
  for (const k of ['s0', 's1']) d.prepare("INSERT INTO tr_passes (user, key, at, via) VALUES ('Alice', ?, ?, 'pass')").run(k, NOW);
  for (const who of ['Alice', 'Kai', 'Rex', 'JM']) BEFORE[who] = stagesOf(who);
  CFG0 = cfgRows(); TABLES0 = tables(); COLS0 = cols(); MATRIX0 = matrixOf();
  const a = viewOf(d, 'Alice', NOW).stages.find((s) => s.key === 'persp.s3');
  assert.equal(a?.status, 'open', '效果图 关 3-1 正在走');
});

test('验收 ⑧(上半):升级后什么都没存 —— 没有 side / posinfo 这两行,读到的是出厂值', () => {
  assert.equal(has('side'), false); assert.equal(has('posinfo'), false);
  const b = b94(PD);
  assert.deepEqual(Object.keys(b.side), [...TRAIN_BIZ_KEYS], '7 个业务');
  for (const k of TRAIN_BIZ_KEYS) for (const s of L.SIDE_STAGES) assert.deepEqual(b.side[k][s], { ...L.DEFAULT_SIDE[s], custom: false }, `${k}.${s} 7 个业务出厂一样`);
  assert.equal(has('side'), false, '读不写库'); assert.equal(has('posinfo'), false);
});

test('验收 ①②:晋级路线 —— 4 段说明、区间和晋级条件原样;PM「这一级学什么」空 → PD 填了有;Engineer 是工程师线的出厂说明(REQ-105)', () => {
  const b = b94(PD);
  /* REQ-105:两条线各排各的。PM 线和以前一样是这 4 个;Engineer 以前「不在晋级线上」,现在在工程师线中间 */
  const lineList = (l: string) => (b.positions as unknown as { key: string; next?: string; line: string }[]).filter((p) => p.line === l);
  const order = L.ladderOrder(lineList('pm'));
  assert.deepEqual(order.filter((x) => x.line).map((x) => x.pos.key), ['coord', 'pm', 'senior', 'director']);
  assert.deepEqual(order.filter((x) => !x.line).map((x) => x.pos.key), [], 'PM 线上没有落单的职位');
  assert.deepEqual(L.ladderOrder(lineList('eng')).map((x) => [x.pos.key, x.line]), [['jr_engineer', true], ['engineer', true], ['sr_engineer', true]]);
  /* 每格的人:现在是这一级、账号还在用的 */
  const at = (k: string) => b.users.filter((u) => u.pmLevel === k).map((u) => u.name).sort();
  assert.deepEqual(at('coord'), ['Alice', 'Kai']); assert.deepEqual(at('senior'), ['JM', 'Mia']); assert.deepEqual(at('pm'), ['Rex']);
  /* 4 段说明 */
  assert.deepEqual(Object.keys(b.posinfo), ['coord', 'pm', 'senior', 'director', 'engineer', 'sr_engineer', 'jr_engineer']);
  assert.deepEqual(b.posinfo.coord, { ...L.DEFAULT_POS_TEXT.coord, custom: false }, '和附录 A 一样');
  assert.equal(b.posinfo.pm.learnZh, '', 'Project Manager「这一级学什么」待补充');
  assert.deepEqual(b.posinfo.engineer, { ...L.DEFAULT_POS_TEXT.engineer, custom: false }, 'Engineer:REQ-105 的出厂说明(以前 4 段都是空的)');
  assert.deepEqual([b.posinfo.sr_engineer.learnZh, b.posinfo.sr_engineer.assessZh], ['', ''], 'Senior Engineer「学什么」「怎么评」待补充');
  /* 区间、晋级条件是 REQ-085 原来的那两份,这里没有另存 */
  const coord = (b.positions as unknown as { key: string; band: { lo: number; hi: number } | null; promo: string }[]).find((p) => p.key === 'coord')!;
  assert.deepEqual(coord.band, { lo: 40, hi: 70 });
  const rule = b.config.promo.find((p) => p.from === 'coord')!;
  assert.deepEqual([rule.to, rule.matrix[0].need, rule.matrix[0].level, rule.kpi], ['pm', 3, 3, { min: 60, quarters: 2 }], '3 个可独立 + 2 个季度 ≥ 60');
  /* PD 填「这一级学什么」 */
  const v = { ...b.posinfo.pm, learnZh: '带教方法、成本与毛利', learnEn: 'Mentoring methods, cost and margin' };
  assert.equal(status(() => run(PD, { op: 'posInfoSave', pos: 'pm', value: v })), 200);
  const b2 = b94(PD);
  assert.deepEqual([b2.posinfo.pm.learnZh, b2.posinfo.pm.learnEn, b2.posinfo.pm.custom], ['带教方法、成本与毛利', 'Mentoring methods, cost and margin', true]);
  assert.equal(b2.posinfo.pm.roleZh, L.DEFAULT_POS_TEXT.pm.roleZh, '别的 3 段照保存时的');
  assert.deepEqual(b2.posinfo.coord, b.posinfo.coord, '别的职位不变');
  assert.equal(status(() => run(FW, { op: 'posInfoSave', pos: 'engineer', value: { roleZh: '现场工程', roleEn: 'Site engineering' } })), 200, 'FW(BD)也可以');
  assert.deepEqual([b94(PD).posinfo.engineer.roleZh, b94(PD).posinfo.engineer.decideZh], ['现场工程', '']);
  assert.equal(status(() => run(PD, { op: 'posInfoSave', pos: 'nobody', value: {} })), 400);
  assert.equal(status(() => run(PD, { op: 'posInfoSave', pos: 'pm', value: { roleZh: 'x'.repeat(601) } })), 400);
  /* 恢复出厂 */
  assert.equal(status(() => run(PD, { op: 'posInfoReset', pos: 'engineer' })), 200);
  assert.deepEqual(b94(PD).posinfo.engineer, { ...L.DEFAULT_POS_TEXT.engineer, custom: false }, '恢复出厂 = 回到 REQ-105 的出厂说明');
  assert.equal(status(() => run(PD, { op: 'posInfoReset', pos: 'engineer' })), 200, '没存过再点一次也不报错');
  /* 区间、晋级条件、职位清单没被碰 */
  assert.equal(cfgRows(), CFG0);
});

test('验收 ③④:效果图 关 3-1 —— PD、带教人拿得到参考方案;学员拿得到模块 / 提问 / 题目,拿不到参考方案', () => {
  const pd = b94(PD).side.persp.s3;
  assert.deepEqual(pd.mods, ['M3', 'M4', 'M5']);
  assert.equal(pd.askZh, '这周你用五问汇报过什么问题？对方怎么回应的？');
  assert.match(pd.caseZh, /改角度/); assert.match(pd.keyZh, /Level 2/); assert.match(pd.keyEn, /Level 2/);
  assert.deepEqual(b94(FW).side.persp.s3, pd);
  assert.deepEqual(b94(JM).side.persp.s3, pd, '带教人看得到参考方案');
  /* 关卡本身没变:左边还是「跟 1 个效果图的真实项目…」 */
  const st = b94(PD).config.biz.persp.find((s) => s.id === 's3')!;
  assert.match(st.steps[0].zh, /^跟 1 个效果图的真实项目/);
  assert.deepEqual(Object.keys(st).sort(), ['dueDay', 'en', 'gate', 'id', 'steps', 'upEn', 'upZh', 'zh'], '关卡配置没有多出字段');
  /* 学员 */
  const a = b94(ALICE);
  assert.equal(a.me.keys, false);
  const mine = a.side.persp.s3;
  assert.deepEqual(mine.mods, ['M3', 'M4', 'M5']); assert.equal(mine.askZh, pd.askZh); assert.equal(mine.caseZh, pd.caseZh); assert.equal(mine.caseEn, pd.caseEn);
  assert.deepEqual([mine.keyZh, mine.keyEn], ['', ''], '参考方案不给');
  const raw = JSON.stringify(a);
  assert.ok(!raw.includes('属于 Level 2') && !raw.includes('This is Level 2'), '整份数据里都没有参考方案');
  assert.deepEqual(a.posinfo, {}, '4 段说明只给 PD / BD(那一页只有他们看得到)');
  /* 不在培训里、不带人的人:没有业务可看 */
  assert.deepEqual(Object.keys(b94(CANDY).side), []); assert.deepEqual(Object.keys(b94(REX).side), []);
  assert.ok(!JSON.stringify(b94(CANDY)).includes('属于 Level 2'));
  /* 另一个 Senior 不带人、也不是评审人:看不到别人的 */
  assert.ok(!JSON.stringify(b94(MIA)).includes('属于 Level 2'));
});

test('验收 ⑤⑨:PD 把动画 关 2 的模块改成只有 M1 —— 只有动画变;带教人、学员、Sales 接口 403', () => {
  const v = { ...L.DEFAULT_SIDE.s2, mods: ['M1'] };
  for (const who of [JM, MIA, ALICE, REX, EVA, CANDY]) {
    assert.equal(status(() => run(who, { op: 'sideSave', biz: 'anim', sid: 's2', value: v })), 403, `${who.name} sideSave`);
    assert.equal(status(() => run(who, { op: 'sideReset', biz: 'anim', sid: 's2' })), 403, `${who.name} sideReset`);
    assert.equal(status(() => run(who, { op: 'posInfoSave', pos: 'coord', value: {} })), 403, `${who.name} posInfoSave`);
    assert.equal(status(() => run(who, { op: 'posInfoReset', pos: 'coord' })), 403, `${who.name} posInfoReset`);
  }
  assert.match(MSGS[MSGS.length - 1], /只有 PD \/ BD 可以改 \/ Only PD \/ BD can change this/);
  assert.equal(has('side'), false, '被拒绝的不写库');
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'anim', sid: 's2', value: v })), 200);
  const b = b94(PD);
  assert.deepEqual([b.side.anim.s2.mods, b.side.anim.s2.custom], [['M1'], true]);
  assert.equal(b.side.anim.s2.askZh, L.DEFAULT_SIDE.s2.askZh, '提问没改');
  for (const k of TRAIN_BIZ_KEYS) if (k !== 'anim') assert.deepEqual(b.side[k].s2, { ...L.DEFAULT_SIDE.s2, custom: false }, `${k} 不变`);
  assert.deepEqual(b.side.anim.s3, { ...L.DEFAULT_SIDE.s3, custom: false }, '动画别的关不变');
  assert.deepEqual(S.readSide(d), { anim: { s2: { ...L.DEFAULT_SIDE.s2, mods: ['M1'] } } }, '库里只存改过的那一格');
  /* 学员那边马上是新的 */
  assert.deepEqual(b94(ALICE).side.anim.s2.mods, ['M1']);
  /* 不合规的 */
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'anim', sid: 's2', value: { mods: ['M77'] } })), 400, '模块库里没有');
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'nope', sid: 's2', value: v })), 400);
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'anim', sid: 's1', value: v })), 400, '关 0、关 1 没有这几项');
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'anim', sid: 's2', value: { mods: [], keyZh: '只有参考' } })), 400);
  /* FW 改案例;可以整格清空(存的是空的,不再套出厂值) */
  assert.equal(status(() => run(FW, { op: 'sideSave', biz: 'led', sid: 's3', value: { mods: [], askZh: '', askEn: '', caseZh: 'LED 屏到场尺寸不对', caseEn: 'The LED wall arrives in the wrong size', keyZh: '先停装', keyEn: 'Stop the installation first' } })), 200);
  const led = b94(PD).side.led.s3;
  assert.deepEqual([led.mods, led.askZh, led.caseZh, led.keyZh, led.custom], [[], '', 'LED 屏到场尺寸不对', '先停装', true]);
  assert.deepEqual([b94(ALICE).side.led.s3.caseZh, b94(ALICE).side.led.s3.keyZh], ['LED 屏到场尺寸不对', ''], '新写的参考方案学员也拿不到');
  /* 恢复出厂 */
  assert.equal(status(() => run(PD, { op: 'sideReset', biz: 'led', sid: 's3' })), 200);
  assert.deepEqual(b94(PD).side.led.s3, { ...L.DEFAULT_SIDE.s3, custom: false });
  assert.deepEqual(Object.keys(S.readSide(d)), ['anim']);
  assert.equal(cfgRows(), CFG0, '路径、评分表、职位、晋级条件这些配置一行没动');
});

test('模块库里停用 / 新增的模块:新增的可以选;删掉的不再显示', () => {
  assert.equal(cfgRows(), CFG0, '到这里为止别的配置一行没动');
  assert.equal(status(() => run(PD, { op: 'modSave', mod: { id: '', zh: '成本与毛利', en: 'Cost and margin', outZh: '成本表', outEn: 'Cost sheet', passZh: '毛利算对', passEn: 'Margin is right', noteZh: '', noteEn: '', docs: [], task: '' } })), 200);
  const id = b94(PD).config.mods[b94(PD).config.mods.length - 1].id;
  assert.equal(id, 'M9');
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'model', sid: 's4', value: { ...L.DEFAULT_SIDE.s4, mods: ['M9', 'M6'] } })), 200);
  assert.deepEqual(b94(PD).side.model.s4.mods, ['M6', 'M9']);
  assert.equal(status(() => run(PD, { op: 'modDel', mod: 'M9' })), 200);
  assert.deepEqual(b94(PD).side.model.s4.mods, ['M6'], '删掉的模块不再显示');
  assert.equal(status(() => run(PD, { op: 'sideReset', biz: 'model', sid: 's4' })), 200);
  CFG0 = cfgRows();   // 上面加、删模块是 REQ-091 的操作,它会写模块库那一行;后面的对比从这里算起
});

test('验收 ⑦:每周带教 —— 正在走的关的固定提问;同一句只列一次', () => {
  const pd = coachBundle(d, PD, NOW);
  const alice = pd.people.find((p) => p.name === 'Alice')!;
  const open = viewOf(d, 'Alice', NOW).stages.filter((s) => s.track !== 'main' && s.status === 'open').map((s) => s.key);
  assert.ok(open.includes('persp.s3'));
  const q3 = alice.asks.find((a) => a.zh === '这周你用五问汇报过什么问题？对方怎么回应的？')!;
  assert.ok(q3, '关 3-1 的提问'); assert.deepEqual(q3.at, [{ biz: 'persp', sid: 's3' }]);
  assert.equal(q3.en, 'What problem did you report with the five questions this week? How did the other person respond?');
  assert.equal(new Set(alice.asks.map((a) => a.zh)).size, alice.asks.length, '同一句只列一次');
  /* 关 2 的提问:几个业务的关 2 都在走 → 一句,后面带着是哪几个业务(动画的没改提问,也在里面) */
  const q2 = alice.asks.find((a) => a.zh === L.DEFAULT_SIDE.s2.askZh);
  const open2 = open.filter((k) => k.endsWith('.s2')).map((k) => k.split('.')[0]);
  assert.deepEqual(q2 ? q2.at.map((x) => x.biz) : [], open2);
  assert.deepEqual(alice.asks.flatMap((a) => a.at.map((x) => `${x.biz}.${x.sid}`)).sort(), [...open].sort(), '正在走的每一关都对得上');
  /* 带教人看到的一样;本人那一份不带(他在自己的关卡里看);别的 Senior 看不到这个人 */
  assert.deepEqual(coachBundle(d, JM, NOW).people.find((p) => p.name === 'Alice')!.asks, alice.asks);
  assert.deepEqual(coachPerson(d, JM, 'Alice', NOW).person.asks, alice.asks);
  assert.deepEqual(coachPerson(d, ALICE, 'Alice', NOW).person.asks, []);
  assert.equal(coachBundle(d, MIA, NOW).people.some((p) => p.name === 'Alice'), false);
  /* PD 改了效果图 关 3-1 的提问 → 这里跟着变 */
  assert.equal(status(() => run(PD, { op: 'sideSave', biz: 'persp', sid: 's3', value: { ...L.DEFAULT_SIDE.s3, askZh: '这周最难的一次沟通是什么？', askEn: 'What was the hardest conversation this week?' } })), 200);
  const again = coachBundle(d, PD, NOW).people.find((p) => p.name === 'Alice')!.asks;
  assert.ok(again.some((a) => a.zh === '这周最难的一次沟通是什么？' && a.en === 'What was the hardest conversation this week?'));
  assert.ok(!again.some((a) => a.zh === L.DEFAULT_SIDE.s3.askZh));
  assert.equal(status(() => run(PD, { op: 'sideReset', biz: 'persp', sid: 's3' })), 200);
});

test('验收 ⑧:关卡状态、级别、能力矩阵和开头完全一样;不建表、不加字段;别的配置一行没动', () => {
  for (const who of ['Alice', 'Kai', 'Rex', 'JM']) assert.equal(stagesOf(who), BEFORE[who], who);
  assert.equal(matrixOf(), MATRIX0);
  assert.equal(tables(), TABLES0, '没有新表'); assert.equal(cols(), COLS0, '没有新字段');
  assert.equal(cfgRows(), CFG0);
  assert.deepEqual((d.prepare("SELECT key FROM tr_config WHERE key IN ('side', 'posinfo') ORDER BY key").all() as { key: string }[]).map((r) => r.key), ['posinfo', 'side'], '新内容只在这两行');
  /* 管理模块不卡关:这一关建议的模块一个都没修,关的状态只看原来的学习步骤和评估 */
  const s3 = viewOf(d, 'Alice', NOW).stages.find((s) => s.key === 'persp.s3')!;
  assert.equal(s3.status, 'open'); assert.ok(!JSON.stringify(s3.def).includes('M3'), '关卡的定义里没有管理模块');
});

test('验收 ⑥:知识库的「关键节点」「特别要注意」—— 现读;效果图是空的,加一篇马上有', () => {
  const led = createDoc({ title: 'LED · 投影 · 电视 落地流程(8 步)', titleEn: 'LED / projection / TV delivery (8 steps)', category: 'process', biz: 'led', sec: 'B', body: '正文' }, 'PD', undefined, NOW);
  createDoc({ title: 'LED 屏安装验收:最容易错的地方', category: 'process', biz: 'led', sec: 'W', body: '' }, 'PD', undefined, NOW + 1);
  for (let i = 1; i <= 5; i++) createDoc({ title: `动画重点注意 ${i}`, category: 'process', biz: 'anim', sec: 'W', body: '' }, 'PD', undefined, NOW + 10 + i);
  createDoc({ title: 'LED 清单', category: 'process', biz: 'led', sec: 'C', body: '' }, 'PD', undefined, NOW + 20);
  const b = b94(PD);
  assert.deepEqual(Object.keys(b.kbNodes), [...TRAIN_BIZ_KEYS]);
  assert.deepEqual(b.kbNodes.led.nodes.map((x) => [x.id, x.title, x.titleEn, x.sec]), [[led.id, 'LED · 投影 · 电视 落地流程(8 步)', 'LED / projection / TV delivery (8 steps)', 'B']]);
  assert.deepEqual(b.kbNodes.led.watch.map((x) => x.title), ['LED 屏安装验收:最容易错的地方']);
  assert.deepEqual(b.kbNodes.anim.watch.map((x) => x.title), [1, 2, 3, 4, 5].map((i) => `动画重点注意 ${i}`), '动画那 5 条');
  assert.deepEqual(b.kbNodes.anim.nodes, []);
  assert.deepEqual(b.kbNodes.persp, { nodes: [], watch: [] }, '效果图两块都是空的');
  createDoc({ title: '效果图交接与制作流程', category: 'process', biz: 'persp', sec: 'B', body: '' }, 'PD', undefined, NOW + 30);
  assert.deepEqual(b94(PD).kbNodes.persp.nodes.map((x) => x.title), ['效果图交接与制作流程'], '马上出现');
  /* 学员、带教人也拿得到自己在走的业务的(知识库本来人人可读) */
  assert.deepEqual(b94(ALICE).kbNodes.led.nodes.map((x) => x.title), ['LED · 投影 · 电视 落地流程(8 步)']);
  assert.deepEqual(Object.keys(b94(CANDY).kbNodes), []);
});

test('验收 ⑧(下半):没有个人计划、一个管理模块都没修的人,关 3-1 照样能过(管理模块不卡关)', () => {
  const mine = bundle(ALICE, NOW) as unknown as { myPlan?: { cur?: unknown } | null; plans?: Record<string, unknown> };
  assert.ok(!mine.myPlan?.cur, 'Alice 没有个人计划(一个管理模块都没排)');
  assert.equal((d.prepare("SELECT (SELECT COUNT(*) FROM tr_assess WHERE user = 'Alice' AND key LIKE 'mod.%') + (SELECT COUNT(*) FROM tr_mod_check WHERE user = 'Alice') n").get() as { n: number }).n, 0, '也没有任何模块的过关检查记录');
  const s3 = viewOf(d, 'Alice', NOW).stages.find((x) => x.key === 'persp.s3')!;
  assert.equal(s3.status, 'open');
  assert.deepEqual(b94(ALICE).side.persp.s3.mods, ['M3', 'M4', 'M5'], '这一关建议同时修 M3、M4、M5');
  /* 学习步骤「跟 1 个真实项目」要关联项目才能提交 —— 测试库里没有项目,这一步直接记成带教人已经签核 */
  for (const st of s3.steps) addAssess(d, { user: 'Alice', key: st.key, kind: 'task', status: 'approved', by: 'JM', at: NOW, doneAt: NOW, doneBy: 'JM' });
  /* 两项过关评估走真的接口:学员约、带教人按评分表打分(平均 4,没有一项低于 3) */
  assert.equal(s3.gate.length, 2);
  for (const g of s3.gate) {
    assert.equal(status(() => run(ALICE, { op: 'book', key: g.key })), 200, g.key);
    const a = d.prepare("SELECT id FROM tr_assess WHERE user = 'Alice' AND key = ? AND status = 'booked'").get(g.key) as { id: number };
    assert.equal(status(() => run(JM, { op: 'score', id: a.id, scores: [4, 4, 4, 4].map((x) => ({ s: x, c: '' })) })), 200, g.key);
  }
  const v = viewOf(d, 'Alice', NOW);
  assert.equal(v.stages.find((x) => x.key === 'persp.s3')!.status, 'passed', '关 3-1 过了');
  assert.equal(levelsOf(d, 'Alice').persp, 2, '效果图 → 可协助');
  assert.equal(v.stages.find((x) => x.key === 'persp.s4')!.status, 'open', '关 3-2 解锁');
  /* 每周带教的提问跟着换成关 3-2 那一句 */
  const asks = coachPerson(d, JM, 'Alice', NOW).person.asks as { zh: string; at: { biz: string; sid: string }[] }[];
  assert.ok(asks.some((x) => x.zh === L.DEFAULT_SIDE.s4.askZh && x.at.some((y) => y.biz === 'persp' && y.sid === 's4')), JSON.stringify(asks));
  assert.ok(!asks.some((x) => x.zh === L.DEFAULT_SIDE.s3.askZh), '关 3-1 的那一句不再出现');
});

test('验收 ⑩:接口报错都是「中文 / English」', () => {
  assert.ok(MSGS.length > 10);
  for (const m of MSGS) {
    const i = m.indexOf(' / ');
    assert.ok(i > 0, m); assert.ok(CJK.test(m.slice(0, i)), m); assert.ok(!CJK.test(m.slice(m.lastIndexOf(' / ') + 3)), m);   // 中文那半句里可能有「PD / BD」
  }
});
