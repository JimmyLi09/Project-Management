/* REQ-085 · 职位可以增加(先加 Engineer),每个职位单独定积分区间和晋级条件;可以把人加进培训名单。
   验收(文档 §3)逐条:
   ① 升级后职位级别下拉 5 个(多了 Engineer);原来的人级别不变;KPI 的数和升级前一样;
   ② 加「Senior Engineer」、Engineer 区间 30 – 60、下一级 Senior Engineer → KPI 规则的级别区间里同一份数;
   ③ Engineer → Senior Engineer 的晋级条件;Dylan 选成 Engineer → 显示这一条和是否满足;
   ④「可当带教人」勾上 / 取消 → 带教人下拉里出现 / 不出现(已经在带的人不受影响,但不能再被新指定);
   ⑤ 原来 4 个不能改名、不能删;有人在用的新职位不能删,并写明原因;
   ⑥ + 添加人员:Eric(不是 PM 角色)、Engineer、带教人 JM、开始新人期 → 在矩阵和「在培训里的人」里,Eric 的「我的培训」有关 0;不选带教人不能添加;
   ⑦ 已删除、已停用、PD / BD、已经在名单里的人不在可选的账号里;
   ⑧ 没有记录的人可以移出;有了记录接口拒绝;
   ⑨ JM(带教人)看不到「+ 添加」;PM 账号调添加人员、移出、管理职位都是 403;
   ⑩ 文案中英两套;⑪ 回退脚本在测试库跑一遍。
   测试数据:有已归档项目的已删除账号(Gone,还带着职位级别)、已停用的账号(Off)、职位级别为空的 PM(Dylan)、
   不是 PM 角色但已经有带教人的人(Mia)、还没进名单的非 PM 账号(Eric)。 */
/* REQ-105(JM 12-27 / 12-31)起职位分两条线(PM 线 / 工程师线),engineer 出厂在工程师线上,工程师线的人不进 PM 的 KPI。
   这份测试验的是 REQ-085 的规则本身(自己加的职位的积分区间、晋级条件、KPI 看板按职位显示、添加 / 移出人员) —— 这些规则在 PM 线上没有变。
   所以验收 ① 先用 REQ-105 的回退把库退到升级前的样子(去掉工程师线的两个职位和出厂晋级条件),
   之后把 Engineer 挪到 PM 线上、新加的职位也都选 PM 线,后面的断言一条没改;
   「新加职位必须选线」「下一级只能同一条线」「工程师线的人不进 KPI」在 req105.test.ts 里验。 */
/* REQ-090(JM 1222)改了这里断言的职位名字:PM → Project Manager、Senior PM → Senior Project Manager、PM Director → Project Director
   (只是显示名,key、区间、下一级、可当带教人都没变;「不能改名 / 不能删 / 不能重名」的规则没变,报错里的名字跟着变)。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-085-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const DB = await import('../../server/db.ts');
const { getDb, createUser, insertProject, saveProject, insertKpiRules, listUsers, setUserDisabled, deleteUserWithHandover } = DB;
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { ensure085, getConfig, getPositions, hasTrainRecords, putPositions, trainUsers, cleanPart } = await import('../../server/trainStore.ts');
const { currentKpiRules, kpiRuleVersions } = await import('../../server/kpiRules.ts');
const { rollback105 } = await import('../../server/req105.ts');
const { bundle070 } = await import('../../server/kpi070.ts');
const { newProject } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
const K = await import('../kpi.ts');
const { DEFAULT_BANDS, DEFAULT_KPI_RULES, bandOf, quarterOf, validateKpiRules } = K;
const { promoCheck } = await import('../quality.ts');
const { DEFAULT_QUALITY } = await import('../qualityRules.ts');
const { TRAIN_BIZ_KEYS, mentorEligible, promoFor } = await import('../train.ts');
const P = await import('../pos085.ts');
const { BUILTIN_POSITIONS, ENGINEER, canMentorBy, cleanBands, cleanPositions, defaultPositions, newPosKey, nextMap, normPositions, posName, promoStateOf } = P;
type Project = import('../types.ts').Project;
type Position = import('../pos085.ts').Position;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'director'), BD = U('BD', 'bd');
const JM = U('JM', 'pm');          // Senior PM,带教人
const ALICE = U('Alice', 'pm');    // Coordinator,新人,带教人 JM
const DYLAN = U('Dylan', 'pm');    // 职位级别为空的 PM
const SKYE = U('Skye', 'pm');      // PM 级别
const ERIC = U('Eric', 'member');  // 不是 PM 角色,还不在名单里
const MIA = U('Mia', 'member');    // 不是 PM 角色,但已经有带教人
const GONE = U('Gone', 'pm');      // 已删除的账号(有项目、带着职位级别)
const OFF = U('Off', 'member');    // 已停用的账号
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, BD, JM, ALICE, DYLAN, SKYE, ERIC, MIA, GONE, OFF, CANDY]) createUser(`t085_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
const idOf = (name: string) => listUsers().find((u) => u.name === name)!.id;

const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof TrainError ? e.status : 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: typeof PD, b: Record<string, unknown>) => act(me, b, NOW);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const usersSnap = () => JSON.stringify(d.prepare('SELECT name, role, position, pm_level, mentor, novice_start, disabled, deleted_at FROM users ORDER BY id').all());
const tablesSnap = (skip: string[] = []) => JSON.stringify((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
  .filter((t) => !skip.includes(t.name) && !/^sqlite_|sessions|audit|login/.test(t.name)).map((t) => [t.name, d.prepare(`SELECT * FROM ${t.name}`).all()]));
let seq = 0;
function proj(owner: string): Project {
  const p = newProject({ name: `E${++seq}-${owner}`, client: 'C', services: ['cgi'], start: TODAY, owners: [owner] } as never);
  insertProject(p);
  return p;
}
const posBody = (list = getPositions(d)) => {
  const bands = currentKpiRules(NOW).bands;
  return { list: list.map((p) => ({ key: p.key, name: p.name, mentor: p.mentor, next: p.next } as { key: string; name: string; mentor: boolean; next: string; line?: 'pm' | 'eng' })), bands: Object.fromEntries(list.map((p) => [p.key, bands[p.key] || null])) as Record<string, { lo: number; hi: number } | null> };
};
const matrixRow = (name: string) => bundle(PD, NOW).matrix!.find((r) => r.name === name);

/* ── 准备:和线上一样的旧数据(用旧规则能做到的那些) ── */
test('准备:旧数据 —— 4 个级别的人、带教关系、新人期、已删除 / 已停用的账号', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Alice', 'coord'], ['Skye', 'pm'], ['Gone', 'pm']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const [who, m] of [['Alice', 'JM'], ['Mia', 'JM']] as const) assert.equal(status(() => run(FW, { op: 'setMentor', user: who, mentor: m })), 200, `${who} ← ${m}`);
  assert.equal(status(() => run(BD, { op: 'startNovice', user: 'Alice' })), 200);
  const p = proj('Gone'); p.archived = true; saveProject(p);   // 已删除的账号名下有已归档的项目
  assert.ok(deleteUserWithHandover(idOf('Gone'), { projects: '', tasks: '', checklist: '' }, 'PD'));
  setUserDisabled(idOf('Off'), true);
});

test('验收 ① · 升级只做一件事:职位清单里加 Engineer。只做一次;不改任何人的职位级别;不加表、不加字段', () => {
  /* REQ-105:先退到 REQ-105 升级前(工程师线的两个职位、出厂的工程师晋级条件都拿掉),这份测试从 REQ-085 上线前的库开始 */
  assert.deepEqual(rollback105(d, true).blocked, []);
  /* 装成「升级前的库」:还没有 positions 这一行 */
  d.prepare("DELETE FROM tr_config WHERE key = 'positions'").run();
  assert.deepEqual(getPositions(d).map((p) => p.key), ['coord', 'pm', 'senior', 'director'], '这一行没有 = 原来的 4 个');
  const users0 = usersSnap(), all0 = tablesSnap(['tr_config']);
  const cols0 = JSON.stringify(d.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name").all());
  const cfg0 = JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key <> 'positions' ORDER BY key").all());
  assert.equal(ensure085(d, NOW), true);
  const list = getPositions(d);
  assert.deepEqual(list.map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer'], '下拉 5 个,多了 Engineer');
  assert.deepEqual(list.slice(0, 4), BUILTIN_POSITIONS, '原来 4 个:key、名字、可当带教人、下一级都是出厂的');
  assert.deepEqual(list[4], { ...ENGINEER }, 'Engineer:不可当带教人、没有下一级');
  assert.equal(currentKpiRules(NOW).bands.engineer, undefined, 'Engineer 的区间空着');
  assert.equal(usersSnap(), users0, '没有人的职位级别、带教人、新人期被改');
  assert.equal(tablesSnap(['tr_config']), all0, '别的表一行没动');
  assert.equal(JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key <> 'positions' ORDER BY key").all()), cfg0, '培训配置别的行没动');
  assert.equal(JSON.stringify(d.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name").all()), cols0, '不加表、不加字段');
  assert.equal(kpiRuleVersions().length, 0, '升级不写 KPI 规则版本');
  /* 只做一次:PD 以后把 Engineer 删了,重启也不会再加回来 */
  assert.equal(ensure085(d, NOW), false);
  assert.equal(getPositions(d).length, 5);
  const b = bundle(PD, NOW);
  assert.deepEqual(b.positions.map((p) => p.key), ['coord', 'pm', 'senior', 'director', 'engineer']);
  assert.deepEqual(b.matrix!.map((r) => [r.name, r.pmLevel]).sort(), [['Alice', 'coord'], ['Dylan', ''], ['JM', 'senior'], ['Mia', ''], ['Skye', 'pm']]);
  /* REQ-105:后面验的是 REQ-085 在 PM 线上的规则 —— 把 Engineer 挪到 PM 线上(自己加的职位可以改线) */
  putPositions(d, getPositions(d).map((p) => (p.key === 'engineer' ? { ...p, line: 'pm' as const } : p)), 'PD', NOW);
  assert.equal(getPositions(d).find((p) => p.key === 'engineer')!.line, 'pm');
});

test('验收 ① · KPI 的数和升级前一样:区间状态、「已达上一级下限」、晋级三条件 —— 出厂的职位清单下和旧算法逐点相同', () => {
  /* 旧算法(REQ-063 的原样):按固定顺序 coord → pm → senior → director 找上一级 */
  const ORDER = ['coord', 'pm', 'senior', 'director'];
  const oldBand = (bands: typeof DEFAULT_BANDS, level: string, pts: number) => {
    const b = ORDER.includes(level) ? bands[level] : null;
    if (!b) return { state: 'none', lo: null, hi: null };
    if (pts < b.lo) return { state: 'below', lo: b.lo, hi: b.hi };
    if (pts > b.hi) return { state: 'above', lo: b.lo, hi: b.hi };
    const nx = bands[ORDER[ORDER.indexOf(level) + 1]];
    return { state: nx && pts >= nx.lo ? 'inNext' : 'in', lo: b.lo, hi: b.hi };
  };
  const next = nextMap(getPositions(d));
  const custom = { coord: { lo: 10, hi: 50 }, pm: { lo: 30, hi: 80 }, senior: null, director: { lo: 100, hi: 200 } };
  for (const bands of [DEFAULT_BANDS, custom]) for (const lv of ['', 'coord', 'pm', 'senior', 'director', 'xx']) for (let pts = 0; pts <= 220; pts += 5) {
    assert.deepEqual(bandOf(bands, lv, pts), oldBand(bands, lv, pts), `不传清单 ${lv} ${pts}`);
    assert.deepEqual(bandOf(bands, lv, pts, next), oldBand(bands, lv, pts), `按库里的清单 ${lv} ${pts}`);
  }
  /* 晋级三条件里的「上一级」 */
  const q = { line: DEFAULT_QUALITY.line, quarters: DEFAULT_QUALITY.quarters };
  const pts = [{ label: 'Q1', points: 95 }, { label: 'Q2', points: 100 }];
  for (const lv of ORDER) {
    const a = promoCheck({ level: lv, bands: DEFAULT_BANDS, quarterPts: pts, quality: 90, q, matrix: true });
    const b = promoCheck({ level: lv, bands: DEFAULT_BANDS, quarterPts: pts, quality: 90, q, matrix: true, next });
    assert.deepEqual(a, b, lv);
    assert.equal(a.next, lv === 'director' ? null : ORDER[ORDER.indexOf(lv) + 1], `${lv} 的上一级`);
  }
  assert.equal(promoCheck({ level: 'pm', bands: DEFAULT_BANDS, quarterPts: pts, quality: 90, q, matrix: true }).need, 90, 'PM → Senior PM 要 Senior PM 的下限 90');
  /* 带教人资格:出厂清单下和原来一样(Senior PM / PM Director、PD / BD) */
  for (const lv of ['', ...ORDER]) assert.equal(mentorEligible({ role: 'pm', pmLevel: lv }), lv === 'senior' || lv === 'director', lv);
  assert.equal(mentorEligible({ role: 'director' }), true); assert.equal(mentorEligible({ role: 'bd', pmLevel: '' }), true);
  const el = new Set(bundle(PD, NOW).users.filter((u) => u.eligible).map((u) => u.name));
  for (const n of ['PD', 'FW', 'BD', 'JM']) assert.ok(el.has(n), `${n} 能当带教人`);
  for (const n of ['Alice', 'Skye', 'Dylan', 'Mia', 'Eric', 'Candy']) assert.ok(!el.has(n), `${n} 不能当带教人`);
});

test('职位清单的检查(纯计算):改名、删除、重名、长度、下一级、绕圈、区间', () => {
  const prev: Position[] = [...defaultPositions(), { ...ENGINEER, line: 'pm' }];   // REQ-105:这里验 PM 线上自己加的职位(见文件开头)
  const base = () => prev.map((p) => ({ ...p }));
  const bad = (list: unknown, re: RegExp) => { const m = msg(() => cleanPositions(list, prev)); assert.match(m, re, m); two(m); };
  /* 验收 ⑤:原来的 4 个不能改名、不能删 */
  bad(base().map((p) => (p.key === 'pm' ? { ...p, name: 'PM' } : p)), /「Project Manager」是原来的职位,不能改名/);
  bad(base().filter((p) => p.key !== 'director'), /「Project Director」是原来的职位,不能删/);
  /* 原来的 4 个:可当带教人、下一级可以改 */
  const r1 = cleanPositions(base().map((p) => (p.key === 'pm' ? { ...p, mentor: true, next: 'director' } : p)), prev);
  assert.deepEqual(r1.list.find((p) => p.key === 'pm'), { key: 'pm', name: 'Project Manager', mentor: true, next: 'director', builtin: true, line: 'pm' });
  /* 新职位:名称必填、不能重名(不分大小写、全半角)、最多 40 个字;自己加的可以改名 */
  const add = (name: string, extra: Partial<Position> = {}) => [...base(), { key: 'pabc1234', name, mentor: false, next: '', builtin: false, line: 'pm' as const, ...extra }];
  bad(add('  '), /职位名称要填/);
  bad(add('engineer'), /已经有「Engineer」这个职位了,不能重名/);
  bad(add('Ｐｒｏｊｅｃｔ　Ｍａｎａｇｅｒ'), /已经有「Project Manager」这个职位了/);
  bad(add('x'.repeat(41)), /职位名称最多 40 个字/);
  assert.equal(cleanPositions(add('x'.repeat(40)), prev).list.length, 6);
  const withSe = cleanPositions(add('Senior Engineer'), prev).list;
  assert.equal(cleanPositions(withSe.map((p) => (p.key === 'pabc1234' ? { ...p, name: 'Lead Engineer' } : p)), withSe).list[5].name, 'Lead Engineer', '自己加的职位可以改名');
  assert.equal(cleanPositions(withSe.map((p) => (p.key === 'engineer' ? { ...p, name: 'Site Engineer' } : p)), withSe).list[4].name, 'Site Engineer', '升级时加的 Engineer 也可以改名');
  /* 下一级:不能是自己、要在清单里、不能绕成一圈;被别的职位当下一级的不能删 */
  bad(base().map((p) => (p.key === 'engineer' ? { ...p, next: 'engineer' } : p)), /「Engineer」的下一级不能是自己/);
  bad(base().map((p) => (p.key === 'engineer' ? { ...p, next: 'nope99' } : p)), /下一级不在清单里/);
  bad(base().map((p) => (p.key === 'director' ? { ...p, next: 'coord' } : p)), /下一级绕回来了/);
  const linked = withSe.map((p) => (p.key === 'engineer' ? { ...p, next: 'pabc1234' } : p));
  const m = msg(() => cleanPositions(linked.filter((p) => p.key !== 'pabc1234'), linked));
  assert.match(m, /「Senior Engineer」是「Engineer」的下一级,不能删。先把「Engineer」的下一级改掉/); two(m);
  assert.deepEqual(cleanPositions(withSe.filter((p) => p.key !== 'pabc1234'), withSe).removed, ['pabc1234'], '没人指向它的新职位可以删');
  bad(Array.from({ length: 31 }, (_, i) => ({ key: `k${i}xx`, name: `n${i}` })), /职位最多 30 个/);
  bad('x', /职位清单不对/);
  bad([...base(), { key: 'Bad Key', name: 'x' }], /职位清单不对/);
  /* 顺序:原来的 4 个在前,加出来的按交上来的顺序 */
  assert.deepEqual(cleanPositions([{ key: 'pabc1234', name: 'Z', mentor: false, next: '', line: 'pm' }, ...base().reverse()], prev).list.map((p) => p.key), ['coord', 'pm', 'senior', 'director', 'pabc1234', 'engineer']);
  /* 区间:两格都空 = 不设;只填一格、上限不大于下限都不行 */
  assert.deepEqual(cleanBands({ engineer: { lo: 30, hi: 60 }, pm: { lo: '', hi: '' }, coord: null }, prev), { coord: null, pm: null, senior: null, director: null, engineer: { lo: 30, hi: 60 } });
  for (const [b, re] of [[{ lo: 30, hi: '' }, /要两格都填/], [{ lo: 60, hi: 60 }, /上限要大于下限/], [{ lo: 'a', hi: 5 }, /积分区间不对/], [{ lo: -1, hi: 5 }, /积分区间不对/]] as const) {
    const e = msg(() => cleanBands({ engineer: b }, prev)); assert.match(e, re); assert.match(e, /Engineer/); two(e);
  }
  /* 读库:坏了、缺了都补成能用的 */
  assert.deepEqual(normPositions(null), defaultPositions());
  assert.deepEqual(normPositions([{ key: 'pm', name: '乱改', mentor: true, next: 'gone' }, { key: 'engineer', name: 'Engineer', next: 'engineer' }, { key: 'x', name: '' }, { key: 'BAD' }]).map((p) => [p.key, p.name, p.mentor, p.next]),
    [['coord', 'Project Coordinator', false, 'pm'], ['pm', 'Project Manager', true, ''], ['senior', 'Senior Project Manager', true, 'director'], ['director', 'Project Director', true, ''], ['engineer', 'Engineer', false, '']]);
  assert.match(newPosKey(['pxxxxxxx'], () => 0.123456789), /^p[a-z0-9]{7}$/);
  assert.equal(canMentorBy(prev, { role: 'member', pmLevel: 'senior' }), true, '按职位判断,不再限 PM 角色');
  assert.equal(canMentorBy(prev, { role: 'member', pmLevel: 'engineer' }), false);
});

let SE = '';   // Senior Engineer 的 key
test('验收 ② · 加「Senior Engineer」,Engineer 填区间 30 – 60、下一级选 Senior Engineer → KPI 规则的级别区间里是同一份数(存成新的规则版本)', () => {
  /* 先存一版别的 KPI 规则(改了权重以外的东西),看它会不会被原样带过去 */
  const r0 = JSON.parse(JSON.stringify(DEFAULT_KPI_RULES));
  r0.bands = { ...DEFAULT_BANDS, pm: { lo: 65, hi: 95 } };
  const ok0 = validateKpiRules(r0); assert.ok(ok0.ok);
  insertKpiRules(JSON.stringify(ok0.ok && ok0.rules), '2026-01-01', '旧版本', 'PD');
  const before = currentKpiRules(NOW);
  assert.deepEqual(before.bands.pm, { lo: 65, hi: 95 });
  const nv0 = kpiRuleVersions().length;

  SE = newPosKey(getPositions(d).map((p) => p.key));
  const body = posBody();
  body.list.push({ key: SE, name: 'Senior Engineer', mentor: false, next: '', line: 'pm' });
  body.list = body.list.map((p) => (p.key === 'engineer' ? { ...p, next: SE } : p));
  body.bands.engineer = { lo: 30, hi: 60 };
  body.bands[SE] = null;
  assert.equal(status(() => run(PD, { op: 'positions', ...body })), 200);
  const list = getPositions(d);
  assert.deepEqual(list.map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer', 'Senior Engineer']);
  assert.equal(list.find((p) => p.key === 'engineer')!.next, SE);
  /* 只存一份:就是 KPI 规则里的 bands */
  const vs = kpiRuleVersions();
  assert.equal(vs.length, nv0 + 1, '写了一个新的规则版本');
  const v = vs[vs.length - 1];
  assert.equal(v.effectiveFrom, TODAY, '今天生效'); assert.equal(v.createdBy, 'PD'); assert.match(v.note, /管理职位:改了积分区间\(Engineer\)/);
  const cur = currentKpiRules(NOW);
  assert.deepEqual(cur.bands.engineer, { lo: 30, hi: 60 });
  assert.equal(cur.bands[SE], undefined, 'Senior Engineer 没填 = 不设区间(不存)');
  assert.deepEqual({ ...cur, bands: null }, { ...before, bands: null }, '别的规则(权重、阈值、质量分…)原样带过去');
  for (const k of ['coord', 'pm', 'senior', 'director']) assert.deepEqual(cur.bands[k], before.bands[k], `${k} 的区间没变`);
  /* 「管理职位」里看到的和 KPI 规则里的是同一份 */
  const infos = bundle(PD, NOW).positions as unknown as { key: string; band: { lo: number; hi: number } | null; users: string[]; promo: string }[];
  for (const p of infos) assert.deepEqual(p.band, cur.bands[p.key] || null, p.key);
  /* 没改区间再保存一次(只改了可当带教人):不写新版本 */
  const b2 = posBody(); b2.list = b2.list.map((p) => (p.key === SE ? { ...p, mentor: false } : p));
  assert.equal(status(() => run(FW, { op: 'positions', ...b2 })), 200, 'FW 的账号是 PD 权限');
  assert.equal(kpiRuleVersions().length, nv0 + 1, '区间没变就不写规则版本');
  /* 在「规则设置 · KPI 规则」那边改 Engineer 的区间(同一份):/api/kpi-rules 的清洗认得新职位的 key,报错写职位的名字 */
  const names = Object.fromEntries(list.map((p) => [p.key, p.name]));
  const v2 = validateKpiRules({ ...cur, bands: { ...cur.bands, [SE]: { lo: 60, hi: 100 }, 'BAD KEY': { lo: 1, hi: 2 }, junk: 'x' } }, names);
  assert.ok(v2.ok); assert.deepEqual(v2.ok && v2.rules.bands[SE], { lo: 60, hi: 100 }); assert.equal(v2.ok && Object.keys(v2.rules.bands).length, 6, '乱写的 key 不收');
  const v3 = validateKpiRules({ ...cur, bands: { ...cur.bands, [SE]: { lo: 60, hi: 60 } } }, names);
  assert.ok(!v3.ok); assert.match(!v3.ok ? v3.error : '', /「Senior Engineer」的区间上限要大于下限/);
  assert.deepEqual(validateKpiRules(JSON.parse(JSON.stringify(DEFAULT_KPI_RULES))).ok && Object.keys((validateKpiRules(JSON.parse(JSON.stringify(DEFAULT_KPI_RULES))) as { rules: { bands: object } }).rules.bands), ['coord', 'pm', 'senior', 'director'], '没有新职位时 bands 还是原来 4 个 key');
  /* 区间状态:没填区间 = 不显示(「不设区间」);「已达上一级下限」按这个职位的下一级 */
  const next = nextMap(list);
  assert.equal(bandOf(cur.bands, SE, 80, next).state, 'none');
  assert.equal(bandOf(cur.bands, 'engineer', 20, next).state, 'below');
  assert.equal(bandOf(cur.bands, 'engineer', 45, next).state, 'in', 'Senior Engineer 还没有区间 → 只是区间内');
  assert.equal(bandOf(cur.bands, 'engineer', 70, next).state, 'above');
  const bands2 = { ...cur.bands, [SE]: { lo: 50, hi: 100 } };
  assert.equal(bandOf(bands2, 'engineer', 55, next).state, 'inNext', '到了 Senior Engineer 的下限');
  assert.equal(bandOf(bands2, 'engineer', 55).state, 'in', '不按固定顺序猜');
  const pc = promoCheck({ level: 'engineer', bands: bands2, quarterPts: [{ label: 'a', points: 55 }, { label: 'b', points: 60 }], quality: 90, q: { line: DEFAULT_QUALITY.line, quarters: DEFAULT_QUALITY.quarters }, matrix: null, next });
  assert.equal(pc.next, SE); assert.equal(pc.need, 50); assert.equal(pc.points, true);
});

test('定在以后才生效的 KPI 规则版本不会被「管理职位」盖掉:带上这次变了的区间再存一遍', () => {
  const far = `${Number(TODAY.slice(0, 4)) + 1}-03-01`;
  const future = JSON.parse(JSON.stringify(currentKpiRules(NOW)));
  future.bands.coord = { lo: 45, hi: 75 };   // 以后那一版自己改了 Coordinator 的区间
  const ok = validateKpiRules(future, { [SE]: 'Senior Engineer' }); assert.ok(ok.ok);
  insertKpiRules(JSON.stringify(ok.ok && ok.rules), far, '明年的规则', 'PD');
  const n0 = kpiRuleVersions().length;
  const body = posBody(); body.bands.engineer = { lo: 35, hi: 65 };
  assert.equal(status(() => run(PD, { op: 'positions', ...body })), 200);
  const vs = kpiRuleVersions();
  assert.equal(vs.length, n0 + 2, '今天生效的一版 + 以后那一版再存一遍');
  assert.deepEqual(currentKpiRules(NOW).bands.engineer, { lo: 35, hi: 65 });
  assert.deepEqual(currentKpiRules(NOW).bands.coord, { lo: 40, hi: 70 }, '今天的 Coordinator 区间不变');
  const then = K.kpiRulesOn(vs, far);
  assert.deepEqual(then.bands.coord, { lo: 45, hi: 75 }, '以后那一版自己的改动照常生效');
  assert.deepEqual(then.bands.engineer, { lo: 35, hi: 65 }, '这次改的区间也带过去了');
  assert.match(vs[vs.length - 1].note, /明年的规则 · 管理职位/);
  /* 清掉这一版以后的排程,免得影响后面的用例(测试库,直接删) */
  d.prepare('DELETE FROM kpi_rules WHERE effective_from = ?').run(far);
  const b2 = posBody(); b2.bands.engineer = { lo: 30, hi: 60 };
  assert.equal(status(() => run(PD, { op: 'positions', ...b2 })), 200);
  assert.deepEqual(currentKpiRules(NOW).bands.engineer, { lo: 30, hi: 60 });
});

test('验收 ③ · 晋级条件:每个有「下一级」的职位一条;Dylan 选成 Engineer → 显示这一条和是否满足;没选职位级别 →「先选职位级别」;设了下一级没填 →「还没设置晋级条件」', () => {
  /* 没有职位级别的人:不再默认按 Coordinator 算 */
  let dy = matrixRow('Dylan')!;
  assert.equal(dy.pmLevel, ''); assert.equal(dy.promo, null); assert.equal(dy.promoState, 'unset');
  assert.equal(promoFor(getConfig(d), ''), null);
  assert.equal(matrixRow('Alice')!.promoState, 'ok'); assert.equal(matrixRow('Alice')!.promo!.to, 'pm', 'Coordinator 的人照旧看到 Coordinator → PM');
  /* Dylan 选成 Engineer:设了下一级但还没填条件 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'engineer' })), 200);
  dy = matrixRow('Dylan')!;
  assert.equal(dy.pmLevel, 'engineer'); assert.equal(dy.promo, null); assert.equal(dy.promoState, 'todo');
  const info = () => (bundle(PD, NOW).positions as unknown as { key: string; promo: string; users: string[] }[]);
  assert.equal(info().find((p) => p.key === 'engineer')!.promo, 'todo', '「管理职位」里标「去填」');
  assert.equal(info().find((p) => p.key === SE)!.promo, 'nonext', '没有下一级 = 不需要');
  assert.equal(info().find((p) => p.key === 'coord')!.promo, 'ok');
  assert.deepEqual(info().find((p) => p.key === 'engineer')!.users, ['Dylan']);
  assert.deepEqual(info().find((p) => p.key === 'pm')!.users, ['Skye'], '已删除的账号(Gone)不算在用');
  /* 在「晋级条件」里给 Engineer → Senior Engineer 填一条矩阵条件 */
  const promo = getConfig(d).promo;
  assert.equal(promo.length, 3, '原来固定 3 条');
  const rule = { id: `engineer-${SE}`, from: 'engineer', to: SE, matrix: [{ bizs: [TRAIN_BIZ_KEYS[0], TRAIN_BIZ_KEYS[1]], level: 2, need: 1 }], mentees: 0, kpi: null, manual: [{ id: 'm0', zh: '独立完成一次现场安装', en: 'Completed one on-site installation alone' }] };
  assert.equal(status(() => run(PD, { op: 'config', part: 'promo', value: [...promo, rule] })), 200);
  assert.equal(getConfig(d).promo.length, 4);
  assert.deepEqual(getConfig(d).promo.slice(0, 3), promo, '原来 3 条一个字没变');
  dy = matrixRow('Dylan')!;
  assert.equal(dy.promoState, 'ok');
  assert.equal(dy.promo!.from, 'engineer'); assert.equal(dy.promo!.to, SE);
  assert.deepEqual(dy.promo!.items.map((i) => [i.auto, i.met]), [[true, false], [false, false]], '矩阵条件还没满足;手动项没勾');
  assert.equal(status(() => run(PD, { op: 'setLevel', user: 'Dylan', biz: TRAIN_BIZ_KEYS[1], level: 2, reason: '测试' })), 200);
  assert.equal(status(() => run(PD, { op: 'promoCheck', user: 'Dylan', item: `${rule.id}.m0`, done: true })), 200);
  assert.deepEqual(matrixRow('Dylan')!.promo!.items.map((i) => i.met), [true, true], '满足了就显示满足;系统不自动晋级');
  assert.equal(matrixRow('Dylan')!.pmLevel, 'engineer');
  /* 保存检查:职位要在清单里、from ≠ to、同一个职位只能有一条 */
  for (const [extra, re] of [[{ ...rule, id: 'x', from: 'nope' }, /晋级条件的职位不对/], [{ ...rule, id: 'x', from: SE, to: SE }, /晋级条件的职位不对/], [{ ...rule, id: 'x' }, /「Engineer」有两条晋级条件/]] as const) {
    const m = msg(() => run(PD, { op: 'config', part: 'promo', value: [...getConfig(d).promo, extra] })); assert.match(m, re, m); two(m);
  }
  assert.throws(() => cleanPart('promo', [rule]), /晋级条件的职位不对/, '不传清单 = 只认原来 4 个(旧行为)');
  /* 没有下一级的职位(PM Director、Senior Engineer):没有晋级条件 */
  assert.equal(matrixRow('JM')!.promoState, 'ok');
  assert.equal(promoStateOf(getPositions(d), getConfig(d).promo, 'director'), 'nonext');
  assert.equal(promoStateOf(getPositions(d), getConfig(d).promo, 'ghost'), 'unset', '清单里没有的 key 当没选');
});

test('下一级改了,晋级条件那一条跟着改;职位删了,它自己那一条也删;别的条目不动', () => {
  const promo0 = getConfig(d).promo;
  /* 加一个 Principal Engineer,把 Engineer 的下一级改成它 */
  const PE = newPosKey(getPositions(d).map((p) => p.key));
  const b1 = posBody(); b1.list.push({ key: PE, name: 'Principal Engineer', mentor: false, next: '', line: 'pm' }); b1.bands[PE] = null;
  b1.list = b1.list.map((p) => (p.key === 'engineer' ? { ...p, next: PE } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...b1 })), 200);
  assert.equal(getConfig(d).promo.find((p) => p.from === 'engineer')!.to, PE, '那一条的 to 跟着下一级改');
  assert.equal(matrixRow('Dylan')!.promo!.to, PE);
  assert.deepEqual(getConfig(d).promo.filter((p) => p.from !== 'engineer'), promo0.filter((p) => p.from !== 'engineer'));
  /* 改回来;删掉 Principal Engineer(没人在用、没人指向它) */
  const b2 = posBody(); b2.list = b2.list.filter((p) => p.key !== PE).map((p) => (p.key === 'engineer' ? { ...p, next: SE } : p)); delete b2.bands[PE];
  assert.equal(status(() => run(PD, { op: 'positions', ...b2 })), 200);
  assert.deepEqual(getConfig(d).promo, promo0);
  assert.ok(!getPositions(d).some((p) => p.key === PE));
  /* 下一级指着 Principal Engineer 时把下一级清掉,再把 Principal Engineer 删了:条目的 to 清空,之后「晋级条件」照常能保存 */
  const PE2 = newPosKey(getPositions(d).map((p) => p.key));
  const c1 = posBody(); c1.list.push({ key: PE2, name: 'Principal Engineer', mentor: false, next: '', line: 'pm' }); c1.bands[PE2] = null;
  c1.list = c1.list.map((p) => (p.key === 'engineer' ? { ...p, next: PE2 } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...c1 })), 200);
  const c2 = posBody(); c2.list = c2.list.filter((p) => p.key !== PE2).map((p) => (p.key === 'engineer' ? { ...p, next: '' } : p)); delete c2.bands[PE2];
  assert.equal(status(() => run(PD, { op: 'positions', ...c2 })), 200);
  assert.equal(getConfig(d).promo.find((p) => p.from === 'engineer')!.to, '', '不留指向已删职位的条目');
  assert.equal(status(() => run(PD, { op: 'config', part: 'promo', value: getConfig(d).promo })), 200, '晋级条件照常能保存');
  assert.equal(getConfig(d).promo.length, promo0.length);
  const c3 = posBody(); c3.list = c3.list.map((p) => (p.key === 'engineer' ? { ...p, next: SE } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...c3 })), 200);
  assert.deepEqual(getConfig(d).promo, promo0, '下一级设回 Senior Engineer,条件原样还在');
  /* Engineer 的下一级改成「没有下一级」:条目留着(休眠),但不显示晋级条件 */
  const b3 = posBody(); b3.list = b3.list.map((p) => (p.key === 'engineer' ? { ...p, next: '' } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...b3 })), 200);
  assert.equal(getConfig(d).promo.length, promo0.length, '条目不删(PD 填的条件留着)');
  assert.equal(matrixRow('Dylan')!.promo, null); assert.equal(matrixRow('Dylan')!.promoState, 'nonext');
  const b4 = posBody(); b4.list = b4.list.map((p) => (p.key === 'engineer' ? { ...p, next: SE } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...b4 })), 200);
  assert.equal(matrixRow('Dylan')!.promoState, 'ok');
});

test('验收 ④ · 「可当带教人」勾上 → 这个职位的人出现在带教人下拉里;取消后不再出现(已经在带的人不受影响,但不能再被新指定)。带教人名单的规则不变', () => {
  const eligible = () => bundle(PD, NOW).users.filter((u) => u.eligible).map((u) => u.name);
  assert.ok(!eligible().includes('Dylan'));
  let m = msg(() => run(PD, { op: 'setMentor', user: 'Skye', mentor: 'Dylan' }));
  assert.match(m, /带教人要是 PD \/ BD,或者他的职位勾了「可当带教人」/); two(m);
  /* 勾上 Engineer 的「可当带教人」 */
  const b1 = posBody(); b1.list = b1.list.map((p) => (p.key === 'engineer' ? { ...p, mentor: true } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...b1 })), 200);
  assert.ok(eligible().includes('Dylan'), 'Engineer 的人出现在带教人下拉里');
  assert.equal(bundle(DYLAN, NOW).me.eligible, true);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Skye', mentor: 'Dylan' })), 200);
  /* 取消 */
  const b2 = posBody(); b2.list = b2.list.map((p) => (p.key === 'engineer' ? { ...p, mentor: false } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...b2 })), 200);
  assert.ok(!eligible().includes('Dylan'), '取消后不再出现');
  assert.equal(matrixRow('Skye')!.mentor, 'Dylan', '已经在带的人不受影响');
  assert.deepEqual(bundle(DYLAN, NOW).me.mentees, ['Skye'], 'Dylan 还能给 Skye 做评估');
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Mia', mentor: 'Dylan' })), 400, '不能再被新指定');
  assert.equal(matrixRow('Mia')!.mentor, 'JM');
  /* 原来的职位也可以改:取消 Senior PM 的勾 → JM 不能再被新指定;勾回来 */
  const b3 = posBody(); b3.list = b3.list.map((p) => (p.key === 'senior' ? { ...p, mentor: false } : p));
  assert.equal(status(() => run(PD, { op: 'positions', ...b3 })), 200);
  assert.ok(!eligible().includes('JM'));
  assert.equal(matrixRow('Alice')!.mentor, 'JM');
  assert.ok(eligible().includes('PD') && eligible().includes('BD') && eligible().includes('FW'), 'PD / BD 永远可以');
  assert.equal(status(() => run(PD, { op: 'positions', ...posBody(getPositions(d).map((p) => (p.key === 'senior' ? { ...p, mentor: true } : p))) })), 200);
  assert.ok(eligible().includes('JM'));
  /* REQ-068 的带教人名单:填了就只认名单(不看职位) */
  const as0 = getConfig(d).assessors;
  assert.equal(status(() => run(PD, { op: 'config', part: 'assessors', value: { ...as0, mentors: ['Skye'] } })), 200);
  assert.deepEqual(eligible(), ['Skye']);
  m = msg(() => run(PD, { op: 'setMentor', user: 'Mia', mentor: 'JM' })); assert.match(m, /带教人要在「带教人名单」里/); two(m);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Mia', mentor: 'Skye' })), 200);
  assert.equal(status(() => run(PD, { op: 'config', part: 'assessors', value: as0 })), 200);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Mia', mentor: 'JM' })), 200);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Skye', mentor: '' })), 200);
  m = msg(() => run(PD, { op: 'setMentor', user: 'JM', mentor: 'JM' })); assert.match(m, /不能自己带自己/);
});

test('验收 ⑤ · 接口:原来的 4 个不能改名、不能删;有人在用的新职位不能删,并写明原因;库没有变', () => {
  const snap = () => JSON.stringify([d.prepare("SELECT value FROM tr_config WHERE key IN ('positions', 'promo') ORDER BY key").all(), kpiRuleVersions().length, usersSnap()]);
  const s0 = snap();
  const tryIt = (list: { key: string; name: string; mentor: boolean; next: string }[], re: RegExp) => {
    const body = posBody(); body.list = list;
    const m = msg(() => run(PD, { op: 'positions', ...body }));
    assert.match(m, re, m); two(m);
    assert.equal(status(() => run(PD, { op: 'positions', ...body })), 400);
    assert.equal(snap(), s0, '被拒的保存什么都没写');
  };
  tryIt(posBody().list.map((p) => (p.key === 'coord' ? { ...p, name: 'Coordinator' } : p)), /「Project Coordinator」是原来的职位,不能改名/);
  tryIt(posBody().list.filter((p) => p.key !== 'senior'), /「Senior Project Manager」是原来的职位,不能删/);
  /* Engineer 有 Dylan 在用 */
  tryIt(posBody().list.filter((p) => p.key !== 'engineer'), /「Engineer」还有 1 人在用\(Dylan\),不能删。先把他们的职位级别改成别的/);
  /* Senior Engineer 是 Engineer 的下一级 */
  tryIt(posBody().list.filter((p) => p.key !== SE), /「Senior Engineer」是「Engineer」的下一级,不能删/);
  /* 区间只填一格:整次保存都不写(职位清单也不变) */
  const half = posBody(); half.list.push({ key: 'ptemp001', name: 'Temp', mentor: false, next: '', line: 'pm' }); (half.bands as Record<string, unknown>).engineer = { lo: 30, hi: '' };
  assert.equal(status(() => run(PD, { op: 'positions', ...half })), 400);
  assert.equal(snap(), s0);
  /* 已停用的账号也算在用(名字后面标出来);已删除的不算 */
  d.prepare("UPDATE users SET pm_level = ? WHERE name = 'Off'").run(SE);
  const body = posBody(); body.list = body.list.filter((p) => p.key !== SE).map((p) => (p.key === 'engineer' ? { ...p, next: '' } : p));
  const m = msg(() => run(PD, { op: 'positions', ...body })); assert.match(m, /「Senior Engineer」还有 1 人在用\(Off\(已停用\)\)/, m);
  d.prepare("UPDATE users SET pm_level = '' WHERE name = 'Off'").run();
  /* 职位级别:清单里的都能选,不在清单里的不行 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Skye', level: 'ghost' })), 400);
  two(msg(() => run(PD, { op: 'setPmLevel', user: 'Skye', level: 'ghost' })));
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Skye', level: SE })), 200);
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Skye', level: 'pm' })), 200);
});

test('验收 ⑦ · 添加人员能选的账号:已删除、已停用、PD / BD、已经在名单里的都不出现;不限角色', () => {
  const b = bundle(PD, NOW);
  const mine = ['PD', 'FW', 'BD', 'JM', 'Alice', 'Dylan', 'Skye', 'Eric', 'Mia', 'Gone', 'Off', 'Candy'];   // 库里另有出厂的演示账号,不看它们
  const names = b.addable.map((u) => u.name).filter((n) => mine.includes(n)).sort();
  assert.deepEqual(names, ['Candy', 'Eric'], 'Eric(member)、Candy(sales)可以加;Gone(已删除)、Off(已停用)、PD / BD / FW、矩阵里的 5 个人不在');
  assert.ok(b.addable.every((u) => u.role !== 'director' && u.role !== 'bd'), '出厂的 PD / BD 账号也不在');
  for (const n of ['Gone', 'Off', 'PD', 'BD', 'FW', 'JM', 'Alice', 'Dylan', 'Skye', 'Mia']) assert.ok(!names.includes(n), n);
  for (const [who, re] of [['Gone', /没有这个账号/], ['Off', /这个账号已停用,不能添加/], ['PD', /PD \/ BD 不用加进培训名单/], ['BD', /PD \/ BD 不用加进培训名单/], ['Mia', /Mia 已经在培训名单里了/], ['Alice', /Alice 已经在培训名单里了/], ['Nobody', /没有这个账号/]] as const) {
    const m = msg(() => run(PD, { op: 'addPerson', user: who, level: 'engineer', mentor: 'JM', novice: true }));
    assert.match(m, re, `${who}: ${m}`); two(m);
    assert.equal(status(() => run(PD, { op: 'addPerson', user: who, level: 'engineer', mentor: 'JM', novice: true })), 400);
  }
});

test('验收 ⑥ · + 添加人员:Eric(不是 PM 角色)、Engineer、带教人 JM、开始新人期 → 在能力矩阵和「在培训里的人」里;Eric 的「我的培训」有关 0;不选带教人不能添加', () => {
  const u0 = usersSnap();
  let m = msg(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: '', novice: true }));
  assert.match(m, /请选带教人/); two(m);
  m = msg(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: 'Dylan', novice: true }));
  assert.match(m, /带教人要是 PD \/ BD,或者他的职位勾了「可当带教人」/, '带教人要符合资格');
  m = msg(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'ghost', mentor: 'JM', novice: true })); assert.match(m, /职位级别不对/);
  m = msg(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: 'Eric', novice: true })); assert.match(m, /不能自己带自己/);
  assert.equal(usersSnap(), u0, '被拒的添加什么都没写');
  assert.equal(bundle(ERIC, NOW).mine, null, '加进来之前 Eric 没有「我的培训」的内容');

  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: 'JM', novice: true })), 200);
  const row = matrixRow('Eric')!;
  assert.ok(row, 'Eric 出现在能力矩阵里');
  assert.equal(row.role, 'member'); assert.equal(row.pmLevel, 'engineer'); assert.equal(row.mentor, 'JM'); assert.equal(row.noviceStart, NOW, '新人期从今天起算');
  assert.ok(bundle(PD, NOW).people.some((p) => p.user === 'Eric'), '「待我评估 → 在培训里的人」里有 Eric');
  assert.ok(bundle(JM, NOW).people.some((p) => p.user === 'Eric'), '带教人 JM 的「我带的人」里有 Eric');
  assert.ok(!bundle(PD, NOW).addable.some((u) => u.name === 'Eric'), '加完就不在可选的账号里了');
  /* 用 Eric 的账号:「我的培训」里有关 0 */
  const mine = bundle(ERIC, NOW).mine!;
  assert.ok(mine && mine.novice);
  const s0 = mine.stages.find((s) => s.track === 'main' && s.sid === 's0')!;
  assert.ok(s0, '关 0'); assert.equal(s0.status, 'open');
  assert.equal(mine.mentor, 'JM');
  /* 不走新人期(老员工,直接进矩阵):Candy(sales),职位级别可以先不选 */
  assert.equal(status(() => run(FW, { op: 'addPerson', user: 'Candy', level: '', mentor: 'PD', novice: false })), 200);
  const c = matrixRow('Candy')!;
  assert.equal(c.noviceStart, null); assert.equal(c.mentor, 'PD'); assert.equal(c.pmLevel, ''); assert.equal(c.promoState, 'unset');
  /* 「新人期只给 PM」取消:矩阵里原来的「开始新人期」对名单里任何人都能用(Mia 是 member) */
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Mia' })), 200);
  assert.equal(matrixRow('Mia')!.noviceStart, NOW);
  m = msg(() => run(PD, { op: 'startNovice', user: 'BD' })); assert.match(m, /PD \/ BD 不走新人期/); two(m);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Mia' })), 400, '已经在新人期了');
});

test('验收 ⑧ · 移出:刚加进来还没有记录的人可以移出(清掉带教人和新人期开始日,账号、职位级别不动);有了记录接口拒绝;PM 角色没有「移出」', () => {
  const rm = (n: string) => matrixRow(n)!.removable;
  assert.equal(rm('Eric'), true); assert.equal(rm('Candy'), true); assert.equal(rm('Mia'), true, '以前就有带教人、还没有记录的非 PM 也可以移出');
  for (const n of ['JM', 'Alice', 'Skye']) assert.equal(rm(n), false, `${n} 是 PM 角色`);
  assert.equal(hasTrainRecords(d, 'Eric'), false, '开始新人期本身不算记录');
  /* Candy 移出 */
  assert.equal(status(() => run(PD, { op: 'removePerson', user: 'Candy' })), 200);
  assert.equal(matrixRow('Candy'), undefined);
  const cu = trainUsers(d).find((u) => u.name === 'Candy')!;
  assert.deepEqual([cu.mentor, cu.noviceStart, cu.disabled, cu.deleted, cu.role], ['', null, false, false, 'sales'], '账号本身不动');
  assert.ok(bundle(PD, NOW).addable.some((u) => u.name === 'Candy'), '移出后又可以再加');
  /* Eric 有了记录(勾了一步)→ 没有「移出」,接口也拒绝 */
  const step = bundle(ERIC, NOW).mine!.stages.find((s) => s.sid === 's0')!.steps[0];
  assert.equal(status(() => run(ERIC, { op: 'mark', key: step.key, on: true })), 200, 'Eric 自己勾了关 0 的第一步');
  assert.equal(hasTrainRecords(d, 'Eric'), true);
  assert.equal(rm('Eric'), false);
  const u0 = usersSnap();
  const m = msg(() => run(PD, { op: 'removePerson', user: 'Eric' }));
  assert.match(m, /Eric 已经有培训记录了,不能移出\(记录要留着\)/); two(m);
  assert.equal(status(() => run(PD, { op: 'removePerson', user: 'Eric' })), 400);
  assert.equal(usersSnap(), u0);
  /* PM 角色、不在名单里的人 */
  two(msg(() => run(PD, { op: 'removePerson', user: 'Skye' }))); assert.match(msg(() => run(PD, { op: 'removePerson', user: 'Skye' })), /PM 角色的账号本来就在能力矩阵里,不能移出/);
  assert.match(msg(() => run(PD, { op: 'removePerson', user: 'Candy' })), /这个人不在培训名单里/);
  assert.equal(usersSnap(), u0);
  /* 别的记录也算:Dylan 有级别记录(上面调过级) */
  assert.equal(hasTrainRecords(d, 'Dylan'), true);
});

test('验收 ⑨ · 接口 403:PM 账号(带教人 JM、新人 Alice、被加进来的 Eric、Sales)调管理职位、添加人员、移出都是 403,库没有变;JM 拿不到可添加的账号和「管理职位」的内容', () => {
  const snap = () => JSON.stringify([d.prepare('SELECT * FROM tr_config ORDER BY key').all(), d.prepare('SELECT version, rules, effective_from FROM kpi_rules ORDER BY version').all(), usersSnap()]);
  const s0 = snap();
  const body = posBody(); body.list.push({ key: 'phack001', name: 'Hacker', mentor: true, next: '', line: 'pm' }); body.bands.engineer = { lo: 1, hi: 2 };
  for (const me of [JM, ALICE, ERIC, DYLAN, CANDY]) {
    assert.equal(status(() => run(me, { op: 'positions', ...body })), 403, `${me.name} 管理职位`);
    assert.equal(status(() => run(me, { op: 'addPerson', user: 'Candy', level: 'engineer', mentor: 'JM', novice: true })), 403, `${me.name} 添加人员`);
    assert.equal(status(() => run(me, { op: 'removePerson', user: 'Mia' })), 403, `${me.name} 移出`);
    assert.equal(status(() => run(me, { op: 'setPmLevel', user: me.name, level: 'director' })), 403, `${me.name} 改职位级别`);
    assert.equal(status(() => run(me, { op: 'startNovice', user: 'Skye' })), 403);
    two(msg(() => run(me, { op: 'addPerson', user: 'Candy', level: '', mentor: 'JM', novice: false })));
  }
  assert.equal(snap(), s0, '库没有变');
  for (const me of [PD, FW, BD]) assert.ok(bundle(me, NOW).addable.length > 0, `${me.name} 看得到「+ 添加人员」能选的账号`);
  /* JM(带教人):没有可添加的账号;职位清单只有 key 和名字(显示用),没有区间、谁在用 */
  for (const me of [JM, ALICE, ERIC]) {
    const b = bundle(me, NOW);
    assert.deepEqual(b.addable, [], `${me.name} 没有可添加的账号`);
    assert.equal(b.matrix, null);
    assert.deepEqual(Object.keys(b.positions[0]).sort(), ['key', 'name'], `${me.name} 的职位清单只有名字`);
    assert.equal(b.positions.length, 6);
  }
});

test('新人期出关(已转正):职位级别空着的 PM 照旧定为 Project Coordinator;不是 PM 角色的人不替他定(留空,PD / BD 自己选)—— 纯规则', async () => {
  const { confirmIfDone } = await import('../../server/trainStore.ts');
  /* 这里不重走一遍出关考核(REQ-068 的用例覆盖了);只确认还没通过时不动任何人 */
  const u0 = usersSnap();
  for (const n of ['Alice', 'Eric', 'Mia']) assert.equal(confirmIfDone(d, n, NOW), false);
  assert.equal(usersSnap(), u0);
});

test('KPI 看板(REQ-070):有职位级别的人按他的职位显示区间和上一级(不再只认 PM 角色);看板带上职位清单;原来的人数字不变', () => {
  const q = quarterOf(TODAY);
  const pE = proj('Eric'); const pS = proj('Skye'); const pM = proj('Mia');
  for (const p of [pE, pS, pM]) { p.packages[0].revisions = [{ id: `r${p.id}`, v: 2, src: 'client', date: TODAY, note: 'x', by: 'PD', at: NOW, status: 'collecting', causes: ['client'] } as never]; saveProject(p); }
  const v = bundle070(d, PD as never, { now: NOW }) as { rows: { name: string; role: string; level: string; quarter: { points: number; band: string; lo: number | null; hi: number | null; label: string }; promo: { next: string | null; need: number | null } }[]; positions: { key: string; name: string; next: string }[] };
  assert.deepEqual(v.positions.map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer', 'Senior Engineer']);
  assert.equal(v.positions.find((p) => p.key === 'engineer')!.next, SE);
  const row = (n: string) => v.rows.find((r) => r.name === n)!;
  /* Eric:member 角色、Engineer —— 以前不认(不是 PM 角色),现在按 Engineer 的区间 30 – 60 */
  const e = row('Eric');
  assert.ok(e, 'Eric 负责的项目有数据,所以在看板上(列谁的规则没变)');
  assert.equal(e.level, 'engineer'); assert.deepEqual([e.quarter.lo, e.quarter.hi], [30, 60]);
  assert.notEqual(e.quarter.band, 'none'); assert.equal(e.quarter.label, q.label);
  assert.equal(e.promo.next, SE, '上一级 = 职位清单里的下一级');
  /* Skye:PM 角色、PM 级别 —— 和以前一样按 PM 的区间,上一级 Senior PM */
  const s = row('Skye');
  assert.equal(s.level, 'pm'); assert.deepEqual([s.quarter.lo, s.quarter.hi], [65, 95]); assert.equal(s.promo.next, 'senior'); assert.equal(s.promo.need, 90);
  /* Mia:不是 PM 角色、没有职位级别 —— 和以前一样:不算季度分值、不设区间 */
  const mi = row('Mia');
  assert.equal(mi.level, ''); assert.equal(mi.quarter.points, 0); assert.equal(mi.quarter.band, 'none'); assert.equal(mi.promo.next, null);
});

test('验收 ⑩ · 文案:服务端的新提示都是「中文 / English」;页面上不再有「PM 级别 / PM level」这个叫法', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const walk = (p: string): string[] => fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((f) => walk(path.join(p, f))) : [p];
  /* db.ts 里 REQ-062 上线时写过一次的预填报告(日志和 data/migrations 里的文件)不是页面文案,不算 */
  const files = walk(path.join(root, 'src')).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__') && !f.endsWith(path.join('server', 'db.ts')));
  const hits: string[] = [];
  for (const f of files) {
    fs.readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      const code = line.replace(/\/\*.*?\*\//g, '').replace(/\/\/.*$/, '');
      if (/^\s*(\/\*|\*|\/\/)/.test(line) || /^\s{3,}[^\s'"`<{(]*[㐀-鿿]/.test(line) && !/['"`]/.test(line)) return;   // 注释行
      if (/PM 级别|\bPM [Ll]evel\b/.test(code) && /['"`>]/.test(code)) hits.push(`${path.relative(root, f)}:${i + 1}: ${line.trim().slice(0, 120)}`);
    });
  }
  assert.deepEqual(hits, [], '界面文案里还有「PM 级别」');
  /* lib / server 里 REQ-085 的报错:中英两套 */
  for (const f of ['src/lib/pos085.ts', 'src/server/pos085.ts']) {
    const src = fs.readFileSync(path.join(root, f), 'utf8');
    const errs = [...src.matchAll(/(?:err|bad)\(\s*(`[^`]*`|'[^']*')\s*,\s*(`[^`]*`|'[^']*')/g)];
    assert.ok(errs.length >= 8, `${f} 里的报错 ${errs.length} 条`);
    for (const [, zh, en] of errs) { assert.match(zh, CJK, zh); assert.doesNotMatch(en, CJK, en); assert.match(en, /[A-Za-z]/, en); }
  }
});

test('验收 ⑪ · 回退脚本在测试库跑一遍:新职位没有了,用过新职位的人职位级别为空,其他数据不变;旧代码读得了', async () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const rdir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-085-rb-'));
  const copy = path.join(rdir, 'audax.db');
  await d.backup(copy);
  const runScript = (...a: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req085-rollback.ts', copy, ...a], { cwd: root, env: { ...process.env, AUDAX_DATA_DIR: rdir }, encoding: 'utf8' });
  const dump = (db: InstanceType<typeof Database>, skip: string[]) => JSON.stringify((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
    .filter((t) => !skip.includes(t.name)).map((t) => [t.name, db.prepare(`SELECT * FROM ${t.name}`).all()]));
  const open = () => new Database(copy, { readonly: true });
  let c = open();
  const before = { all: dump(c, []), rest: dump(c, ['users', 'tr_config', 'kpi_rules', 'sqlite_sequence']), users: c.prepare('SELECT name, pm_level, mentor, novice_start FROM users ORDER BY id').all() as { name: string; pm_level: string; mentor: string; novice_start: number | null }[],
    cfg: JSON.stringify(c.prepare("SELECT key, value FROM tr_config WHERE key NOT IN ('positions', 'promo') ORDER BY key").all()), rules: c.prepare('SELECT version, rules FROM kpi_rules ORDER BY version').all() as { version: number; rules: string }[] };
  c.close();
  assert.deepEqual(before.users.filter((u) => u.pm_level === 'engineer').map((u) => u.name).sort(), ['Dylan', 'Eric']);
  /* 不带参数:只报告,不写库 */
  const dry = runScript();
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /新加的 2 个\(Engineer、Senior Engineer\)/); assert.match(dry.stdout, /用了新职位的人:2 人/); assert.match(dry.stdout, /这是预览,没有改库/);
  c = open(); assert.equal(dump(c, []), before.all, '预览不写库'); c.close();
  /* --apply */
  const ap = runScript('--apply');
  assert.equal(ap.status, 0, ap.stderr);
  assert.match(ap.stdout, /回退完成/);
  assert.equal(fs.readdirSync(path.join(rdir, 'backups')).filter((f) => /^pre-req085-rollback-.*\.db$/.test(f)).length, 1, '先备份');
  const reports = fs.readdirSync(path.join(rdir, 'migrations'));
  assert.ok(reports.some((f) => /^085-positions-rollback-.*\.md$/.test(f)) && reports.some((f) => /^085-positions-rollback-.*\.json$/.test(f)));
  const md = fs.readFileSync(path.join(rdir, 'migrations', reports.find((f) => f.endsWith('.md'))!), 'utf8');
  assert.match(md, /\| Dylan \| pm \| Engineer \|/); assert.match(md, /\| Eric \| member \| Engineer \| JM \|/); assert.match(md, /Engineer → Senior Engineer \| 已删/);
  c = open();
  assert.equal(c.prepare("SELECT 1 FROM tr_config WHERE key = 'positions'").get(), undefined, '新职位没有了(职位清单这一行删掉,旧代码用写死的 4 个)');
  const after = c.prepare('SELECT name, pm_level, mentor, novice_start FROM users ORDER BY id').all() as typeof before.users;
  for (const u of before.users) {
    const a = after.find((x) => x.name === u.name)!;
    assert.equal(a.pm_level, ['coord', 'pm', 'senior', 'director'].includes(u.pm_level) ? u.pm_level : '', `${u.name} 的职位级别`);
    assert.equal(a.mentor, u.mentor, `${u.name} 的带教人不动`); assert.equal(a.novice_start, u.novice_start, `${u.name} 的新人期不动`);
  }
  assert.deepEqual(after.filter((u) => ['Dylan', 'Eric'].includes(u.name)).map((u) => u.pm_level), ['', ''], '用过新职位的人职位级别为空');
  assert.equal(after.find((u) => u.name === 'Eric')!.mentor, 'JM', '手动加进名单的人保留');
  const promo = JSON.parse((c.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string }).value) as { from: string; to: string }[];
  assert.deepEqual(promo.map((p) => `${p.from}>${p.to}`), ['coord>pm', 'pm>senior', 'senior>director'], '新职位的晋级条件删了,原来 3 条还在');
  assert.equal(JSON.stringify(c.prepare("SELECT key, value FROM tr_config WHERE key NOT IN ('positions', 'promo') ORDER BY key").all()), before.cfg, '培训配置别的行不变');
  const SKIP = ['users', 'tr_config', 'kpi_rules', 'sqlite_sequence'];   // sqlite_sequence:kpi_rules 追加了一版,自增号跟着变
  const restNow = JSON.parse(dump(c, SKIP)) as [string, unknown[]][], rest0 = JSON.parse(before.rest) as [string, unknown[]][];
  assert.deepEqual(restNow.map((t) => t[0]), rest0.map((t) => t[0]), '表一张没多、一张没少');
  for (const [t, rows] of rest0) assert.deepEqual(restNow.find((x) => x[0] === t)![1], rows, `${t} 不变`);
  /* KPI 规则:旧版本留着,追加一版去掉新职位区间的;原来 4 个的区间不变 */
  const rules = c.prepare('SELECT version, rules, effective_from, note FROM kpi_rules ORDER BY version').all() as { version: number; rules: string; effective_from: string; note: string }[];
  assert.deepEqual(rules.slice(0, before.rules.length).map((r) => r.rules), before.rules.map((r) => r.rules), '旧版本一个字没动');
  assert.equal(rules.length, before.rules.length + 1);
  const last = rules[rules.length - 1], prevCur = JSON.parse(before.rules[before.rules.length - 1].rules), now2 = JSON.parse(last.rules);
  assert.deepEqual(Object.keys(now2.bands).sort(), ['coord', 'director', 'pm', 'senior']);
  assert.deepEqual({ ...now2, bands: null }, { ...prevCur, bands: null }, '别的规则不变');
  for (const k of ['coord', 'pm', 'senior', 'director']) assert.deepEqual(now2.bands[k], prevCur.bands[k]);
  assert.equal(last.effective_from, TODAY); assert.match(last.note, /REQ-085 回退/);
  /* 旧代码的口径读一遍:级别只有原来 4 个或空;晋级条件 3 条、from / to 都是原来的 key */
  const OLD = ['', 'coord', 'pm', 'senior', 'director'];
  assert.ok((c.prepare('SELECT pm_level FROM users').all() as { pm_level: string }[]).every((u) => OLD.includes(u.pm_level)));
  assert.ok(promo.every((p) => OLD.includes(p.from) && OLD.includes(p.to)));
  c.close();
  /* 再跑一遍:没有要动的了 */
  const again = runScript('--apply');
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /没有这一行/); assert.match(again.stdout, /用了新职位的人:0 人/);
  c = open(); assert.equal((c.prepare('SELECT COUNT(*) n FROM kpi_rules').get() as { n: number }).n, rules.length, '第二遍不再追加规则版本'); c.close();
  /* 回退后重新上线:升级再加一次 Engineer(positions 这一行又没有了) */
  const c2 = new Database(copy);
  assert.equal(ensure085(c2 as never, NOW), true);
  assert.deepEqual(getPositions(c2 as never).map((p) => p.name), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer']);
  c2.close();
});

test('文案:职位的名字(posName)—— 原来 4 个的英文名不变;清单里没有的 key 显示成空', () => {
  const list = getPositions(d);
  assert.deepEqual(['coord', 'pm', 'senior', 'director', 'engineer', SE, 'ghost', ''].map((k) => posName(list, k)), ['Project Coordinator', 'Project Manager', 'Senior Project Manager', 'Project Director', 'Engineer', 'Senior Engineer', '', '']);
});
