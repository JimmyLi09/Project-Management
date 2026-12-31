/* REQ-105 · 职位分两条线(PM 线 / 工程师线);工程师线三级;工程师不进 PM 的 KPI;菜单改名。
   验收(文档 §3)里能在接口这一层测的,逐条:
   ① 升级后两条线;工程师线 Junior Engineer → Engineer → Senior Engineer;4 段说明和晋级条件 = 附录 A、B;Senior Engineer「学什么」「怎么评」空(页面显示「待补充」);
   ② 「下一级」只能选同一条线上的(接口也拦);
   ③ 新加职位必须选线;加在工程师线上 → 出现在工程师线那一串里;
   ④ Eric(Engineer):KPI 看板、每月 1 对 1、季度评估、管理行为打分名单里都没有他;他自己的成长档案没有 KPI 块(接口不下发);
   ⑤ Dylan 选成 Junior Engineer(要二次确认)→ 从 KPI 消失,库里以前的 KPI 记录还在;改回 Project Coordinator → 重新出现,数字和之前一样;
   ⑥ Dylan 是工程师时:他负责的项目照常能改(项目权限不看职位级别);
   ⑦ PM 线的人:关卡状态、业务级别、KPI 数字,升级前后、Dylan 来回改之后都完全一样;
   ⑧ 没选职位级别的人:和升级前一样(在 PM 这边);
   ⑨ 菜单「成长与培训」;旧网址照常(growth090 的规则没动);
   ⑩ 回退:职位清单、晋级条件回到升级前的样子;新加的职位有人在用 → 停下并列出是谁,一行不改。
   另:接口 403(工程师线的人拿自己的 KPI、给工程师线的人打管理行为分;PM 账号改职位清单 / 职位级别)。
   测试数据按服务器现状:Eric 账号角色 成员、职位级别 Engineer、带教人 PD;Dylan 账号角色 PM、职位级别空、带教人 JM;test 账号 PM、没有级别和带教人。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-105-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const DB = await import('../../server/db.ts');
const { getDb, createUser, insertProject, saveProject, getProject } = DB;
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { getConfig, getPositions, cleanPart, viewOf, levelsOf, engNames } = await import('../../server/trainStore.ts');
const { KqError, act070, bundle070, salesOwnFb, todos070, teamMetrics070 } = await import('../../server/kpi070.ts');
const { ProfileError, profileFor } = await import('../../server/profile096.ts');
const { MIG_105, MIG_105_PREV, migrate105, rollback105, engPeople105 } = await import('../../server/req105.ts');
const { readPosInfo } = await import('../../server/ladder094.ts');
const { applyAction } = await import('../../server/actions.ts');
const PERM = await import('../permissions.ts');
const { canDraft } = await import('../weekly076.ts');
const { newProject } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
const { quarterOf } = await import('../kpi.ts');
const T = await import('../train.ts');
const { DEFAULT_PROMO, ENG_PROMO_105, promoChecklist, promoFor } = T;
const L = await import('../ladder094.ts');
const { DEFAULT_POS_TEXT, ladderOrder, posTextOf, promoLines } = L;
const P = await import('../pos085.ts');
const { BUILTIN_POSITIONS, ENGINEER, JR_ENGINEER, SR_ENGINEER, cleanPositions, crossesLine, isEngLevel, lineOf, normPositions, posNext, sideOf, upgrade105 } = P;
const PF = await import('../profile096.ts');
const G = await import('../growth090.ts');
type Project = import('../types.ts').Project;
type Position = import('../pos085.ts').Position;
type Promo = import('../train.ts').Promo;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('总监 PD', 'director' as const), BD = U('BD', 'bd' as const);
const JM = U('JM', 'pm' as const);         // Senior Project Manager,带 Alice、Dylan
const SKYE = U('Skye', 'pm' as const);     // Project Manager
const ALICE = U('Alice', 'pm' as const);   // Project Coordinator,带教人 JM
const DYLAN = U('Dylan', 'pm' as const);   // 账号角色 PM、职位级别空、带教人 JM
const ERIC = U('Eric', 'member' as const); // 账号角色 成员、职位级别 Engineer、带教人 PD
const TESTU = U('test', 'pm' as const);    // PM、没有级别、没有带教人
const CANDY = U('Candy', 'sales' as const);
for (const u of [PD, BD, JM, SKYE, ALICE, DYLAN, ERIC, TESTU, CANDY]) createUser(`t105_${u.name.replace(/[^a-z]/gi, '').toLowerCase() || 'pd'}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const MONTH = TODAY.slice(0, 7);
const QK = `${TODAY.slice(0, 4)}-Q${Math.floor((Number(TODAY.slice(5, 7)) - 1) / 3) + 1}`;
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError || e instanceof KqError || e instanceof ProfileError) return e.status; console.error(e); return 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: Who, b: Record<string, unknown>) => act(me as never, b, NOW);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').replace(/PM 线 \/ 工程师线/g, 'PM 线·工程师线').replace(/PM line \/ Engineer line/g, 'PM line·Engineer line').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const cfgRow = (k: string) => (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
const meta = (k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
const usersSnap = () => JSON.stringify(d.prepare('SELECT name, role, position, pm_level, mentor, novice_start, disabled, deleted_at FROM users ORDER BY id').all());
const schemaSnap = () => JSON.stringify(d.prepare("SELECT name, sql FROM sqlite_master WHERE type IN ('table', 'index') ORDER BY name").all());
const tablesSnap = (skip: string[] = []) => JSON.stringify((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
  .filter((t) => !skip.includes(t.name) && !/^sqlite_|sessions|audit|login/.test(t.name)).map((t) => [t.name, d.prepare(`SELECT * FROM ${t.name}`).all()]));
let seq = 0;
function proj(owners: string[]): Project {
  const p = newProject({ name: `E${++seq}-${owners.join('+')}`, client: 'C', services: ['cgi'], start: TODAY, owners } as never);
  /* 一轮客户原因的修改:这个项目在质量分里有数据(负责人会列在 KPI 看板上) */
  p.packages[0].revisions = [{ id: `r${seq}`, v: 2, src: 'client', date: TODAY, note: 'x', by: PD.name, at: NOW, status: 'collecting', causes: ['client'] } as never];
  insertProject(p);
  return p;
}
type KRow = { name: string; role: string; level: string; has: boolean; total: number | null; quarter: { points: number; band: string } };
const board = (me: Who = PD) => bundle070(d, me as never, { now: NOW }) as unknown as { rows: KRow[]; pms: string[]; positions: { key: string; name: string; next: string; line: string }[] };
const kpiRow = (n: string) => board().rows.find((r) => r.name === n);
const curBands = () => Object.fromEntries((bundle(PD as never, NOW).positions as unknown as { key: string; band: unknown }[]).map((p) => [p.key, p.band]));   // 现在的积分区间(页面保存职位清单时原样带上)
const pmLine = ['JM', 'Skye', 'Alice', 'test'];
/* PM 线的人的「结果」:KPI 那一行、关卡状态、业务级别 —— 升级前后、别人换线前后都要一模一样 */
const pmSnap = () => JSON.stringify(pmLine.map((n) => {
  const v = viewOf(d, n, NOW, getConfig(d));
  return [n, kpiRow(n) || null, v.stages.map((s) => [s.key, s.status]), levelsOf(d, n), v.exit?.status || null];
}));

const OLD_POS = JSON.stringify([...BUILTIN_POSITIONS, ENGINEER].map((p) => ({ key: p.key, name: p.name, mentor: p.mentor, next: p.next })));   // 服务器上现在这一行的样子(没有 line)
let OLD_PROMO = '';   // 升级前库里「晋级条件」那一行(REQ-070 换过能力矩阵标准的 3 条),在「准备」里从库里读

/* ───────────── 纯计算 ───────────── */
test('纯计算 · 线:原来的 4 个 = PM 线;engineer = 工程师线;库里没存「线」的按这个补;没选职位级别 = PM 这边', () => {
  const old = normPositions(JSON.parse(OLD_POS));
  assert.deepEqual(old.map((p) => [p.key, p.line]), [['coord', 'pm'], ['pm', 'pm'], ['senior', 'pm'], ['director', 'pm'], ['engineer', 'eng']]);
  assert.deepEqual(normPositions([{ key: 'pcustom1', name: 'Site Lead', next: '' }]).at(-1), { key: 'pcustom1', name: 'Site Lead', mentor: false, next: '', builtin: false, line: 'pm' }, '以前自己加的职位默认 PM 线');
  assert.equal(normPositions([{ key: 'coord', name: 'x', line: 'eng' }])[0].line, 'pm', '原来的 4 个固定在 PM 线,库里写成别的也不认');
  assert.equal(lineOf(old, 'engineer'), 'eng'); assert.equal(lineOf(old, 'pm'), 'pm'); assert.equal(lineOf(old, 'nope'), '');
  assert.equal(isEngLevel(old, 'engineer'), true); assert.equal(isEngLevel(old, ''), false); assert.equal(isEngLevel(old, 'gone'), false); assert.equal(isEngLevel(old, 'senior'), false);
  assert.equal(sideOf(old, ''), 'pm', '没选职位级别 = 和以前一样,在 PM 这边'); assert.equal(sideOf(old, 'engineer'), 'eng');
  for (const [a, b, x] of [['', 'coord', false], ['coord', 'senior', false], ['', 'engineer', true], ['engineer', '', true], ['pm', 'engineer', true], ['engineer', 'engineer', false]] as const) assert.equal(crossesLine(old, a, b), x, `${a || '(空)'} → ${b || '(空)'}`);
  /* 两条线互不相通:读库时,指到另一条线上的「下一级」当作没有 */
  const cross = normPositions([{ key: 'engineer', name: 'Engineer', next: 'senior' }, { key: 'pcustom1', name: 'Site Lead', next: 'engineer' }]);
  assert.equal(cross.find((p) => p.key === 'engineer')!.next, ''); assert.equal(cross.find((p) => p.key === 'pcustom1')!.next, '');
  assert.equal(posNext([{ key: 'a1', name: 'A', next: 'b1', line: 'pm' }, { key: 'b1', name: 'B', next: '', line: 'eng' }], 'a1'), '');
});

test('验收 ②③(纯计算):下一级只能同一条线;新加的职位必须选线;原来的 4 个不能挪到工程师线;自己加的可以换线', () => {
  const prev = upgrade105(JSON.parse(OLD_POS)).list;
  const base = () => prev.map((p) => ({ ...p }));
  const bad = (list: unknown, re: RegExp) => { const m = msg(() => cleanPositions(list, prev)); assert.match(m, re, m); two(m); };
  bad(base().map((p) => (p.key === 'engineer' ? { ...p, next: 'pm' } : p)), /「Engineer」在工程师线上,下一级只能选同一条线上的职位\(「Project Manager」在PM 线上\)/);
  bad(base().map((p) => (p.key === 'director' ? { ...p, next: 'sr_engineer' } : p)), /「Project Director」在PM 线上,下一级只能选同一条线上的职位/);
  bad([...base(), { key: 'pnew0001', name: 'Lead Engineer', mentor: false, next: '' }], /「Lead Engineer」要选在哪条线上/);
  bad([...base(), { key: 'pnew0001', name: 'Lead Engineer', mentor: false, next: '', line: 'x' }], /职位清单不对/);
  bad(base().map((p) => (p.key === 'senior' ? { ...p, line: 'eng' } : p)), /「Senior Project Manager」是原来的职位,只能在 PM 线上/);
  /* 加在工程师线上,下一级选工程师线上的 */
  const ok = cleanPositions([...base(), { key: 'pnew0001', name: 'Lead Engineer', mentor: true, next: '', line: 'eng' }].map((p) => (p.key === 'sr_engineer' ? { ...p, next: 'pnew0001' } : p)), prev).list;
  assert.deepEqual(ok.filter((p) => p.line === 'eng').map((p) => [p.key, p.next]), [['engineer', 'sr_engineer'], ['sr_engineer', 'pnew0001'], ['jr_engineer', 'engineer'], ['pnew0001', '']]);
  /* 已有的职位不带 line = 不改;自己加的职位可以换线(它的下一级要跟着是同一条线) */
  assert.deepEqual(cleanPositions(base().map(({ line: _l, ...p }) => p), prev).list, prev);
  bad(base().map((p) => (p.key === 'jr_engineer' ? { ...p, line: 'pm' } : p)), /「Junior Engineer」在PM 线上,下一级只能选同一条线上的职位/);
  assert.equal(cleanPositions(base().map((p) => (p.key === 'jr_engineer' ? { ...p, line: 'pm', next: 'coord' } : p)), prev).list.find((p) => p.key === 'jr_engineer')!.line, 'pm');
});

test('升级(纯计算):补线、加 2 个职位、Engineer 的下一级 = Senior Engineer;各种旧清单', () => {
  /* 服务器现状:原来 4 个 + Engineer(没有下一级) */
  const a = upgrade105(JSON.parse(OLD_POS));
  assert.deepEqual(a.list.map((p) => [p.key, p.name, p.line, p.next, p.mentor]), [
    ['coord', 'Project Coordinator', 'pm', 'pm', false], ['pm', 'Project Manager', 'pm', 'senior', false], ['senior', 'Senior Project Manager', 'pm', 'director', true], ['director', 'Project Director', 'pm', '', true],
    ['engineer', 'Engineer', 'eng', 'sr_engineer', false], ['sr_engineer', 'Senior Engineer', 'eng', '', true], ['jr_engineer', 'Junior Engineer', 'eng', 'engineer', false]]);
  assert.deepEqual(a.added, ['sr_engineer', 'jr_engineer']); assert.deepEqual(a.reused, []); assert.equal(a.engineerMissing, false);
  assert.deepEqual(a.nextChanged, [{ key: 'engineer', name: 'Engineer', from: '', to: 'sr_engineer' }]);
  assert.deepEqual([a.jr, a.sr], ['jr_engineer', 'sr_engineer']);
  assert.deepEqual(a.list.filter((p) => !p.builtin).map((p) => ({ ...p })).sort((x, y) => x.key.localeCompare(y.key)), [{ ...ENGINEER, next: 'sr_engineer' }, { ...JR_ENGINEER }, { ...SR_ENGINEER }].sort((x, y) => x.key.localeCompare(y.key)), '和出厂的三级一样');
  /* 再跑一遍:什么都不变 */
  const again = upgrade105(a.list);
  assert.deepEqual(again.list, a.list); assert.deepEqual([again.added, again.reused, again.nextChanged], [[], [], []]);
  /* 有人把 Engineer 的下一级设成了 PM 线的职位 → 改回 Senior Engineer,记下来 */
  const b = upgrade105(JSON.parse(OLD_POS).map((p: Position) => (p.key === 'engineer' ? { ...p, next: 'senior' } : p)));
  assert.equal(b.list.find((p) => p.key === 'engineer')!.next, 'sr_engineer');
  assert.deepEqual(b.nextChanged, [{ key: 'engineer', name: 'Engineer', from: 'senior', to: 'sr_engineer' }]);
  /* PD 之前自己加过「Senior Engineer」(REQ-085 验收时加的),Engineer 的下一级已经指着它 → 沿用,不加重名的;下一级不动 */
  const c = upgrade105([...JSON.parse(OLD_POS).map((p: Position) => (p.key === 'engineer' ? { ...p, next: 'pse00001' } : p)), { key: 'pse00001', name: 'Senior Engineer', mentor: false, next: '' }]);
  assert.deepEqual(c.list.filter((p) => p.line === 'eng').map((p) => [p.key, p.name, p.next, p.mentor]), [['engineer', 'Engineer', 'pse00001', false], ['pse00001', 'Senior Engineer', '', false], ['jr_engineer', 'Junior Engineer', 'engineer', false]]);
  assert.deepEqual(c.added, ['jr_engineer']); assert.deepEqual(c.reused, [{ key: 'pse00001', name: 'Senior Engineer', was: 'pm' }]); assert.deepEqual(c.nextChanged, []);
  assert.deepEqual([c.jr, c.sr], ['jr_engineer', 'pse00001']);
  /* Engineer 被删掉了:不加回来;PM 线上自己加的职位指着 Engineer 的 → 清掉并记下来 */
  const e = upgrade105([...JSON.parse(OLD_POS).filter((p: Position) => p.key !== 'engineer')]);
  assert.equal(e.engineerMissing, true); assert.deepEqual(e.list.filter((p) => p.line === 'eng').map((p) => [p.key, p.next]), [['sr_engineer', ''], ['jr_engineer', '']]);
  const f = upgrade105([...JSON.parse(OLD_POS), { key: 'pcustom1', name: 'Site Lead', mentor: false, next: 'engineer' }]);
  assert.equal(f.list.find((p) => p.key === 'pcustom1')!.next, ''); assert.equal(f.list.find((p) => p.key === 'pcustom1')!.line, 'pm');
  assert.ok(f.nextChanged.some((x) => x.key === 'pcustom1' && x.from === 'engineer' && x.to === ''));
  /* PM 线一个字没动 */
  for (const r of [a, b, c, e, f]) assert.deepEqual(r.list.slice(0, 4), BUILTIN_POSITIONS);
});

test('验收 ①(纯计算):工程师线出厂的 4 段说明 = 附录 A;Senior Engineer 的「学什么」「怎么评」空;英文那一半没有中文', () => {
  const jr = posTextOf({}, 'jr_engineer'), en = posTextOf({}, 'engineer'), sr = posTextOf({}, 'sr_engineer');
  assert.equal(jr.roleZh, '新入职或转岗。在带教人指导下跟现场勘测、画图、核对设备');
  assert.equal(jr.decideZh, '现场测量和记录自己做；技术方案、图纸、设备型号发出去之前要带教人确认');
  assert.equal(jr.learnZh, '公司流程基础；LED、投影、电视 · MAXHUB、中控的产品基础；勘测清单；图纸规范；AV 方案成本平台怎么用');
  assert.equal(jr.assessZh, '技术测验；带教人签核的勘测记录和图纸');
  assert.equal(en.roleZh, '独立负责一个硬件项目的现场勘测、技术方案、图纸、设备清单和供应商的技术对接');
  assert.equal(en.decideZh, '常规项目的方案和图纸自己定稿；非标项目（融合、异形屏、要加固结构）和换供应商要 Senior Engineer 或 PD 确认');
  assert.equal(en.learnZh, '融合与异形屏；多系统联动；供应商评估；设备清单和成本的关系');
  assert.equal(en.assessZh, 'PD / BD 每季度抽查方案和图纸；项目结束后的技术复盘');
  assert.equal(sr.roleZh, '复杂项目的技术负责人。带 Junior Engineer；定技术标准、图纸模板和供应商名单');
  assert.equal(sr.decideZh, '非标方案定稿；推荐新供应商和新产品（PD 批准后进产品库）');
  assert.deepEqual([sr.learnZh, sr.learnEn, sr.assessZh, sr.assessEn], ['', '', '', ''], '留位置:页面显示「待补充」');
  for (const k of ['jr_engineer', 'engineer', 'sr_engineer']) {
    const t = DEFAULT_POS_TEXT[k];
    for (const f of ['role', 'decide', 'learn', 'assess'] as const) {
      const zh = t[`${f}Zh`], e2 = t[`${f}En`];
      assert.equal(!!zh, !!e2, `${k}.${f} 中英要么都有要么都空`);
      assert.doesNotMatch(e2, CJK, `${k}.${f} 英文`);
      assert.ok(zh.length <= 600 && e2.length <= 600);
    }
    assert.equal(posTextOf({}, k).custom, false);
  }
  /* 性别中立 */
  for (const k of ['jr_engineer', 'engineer', 'sr_engineer']) assert.doesNotMatch(Object.values(DEFAULT_POS_TEXT[k]).join(' '), /\b(he|she|his|her|him)\b/i);
});

test('验收 ①(纯计算):工程师线出厂的晋级条件 = 附录 B;没有 KPI 分数;不给工程师矩阵的数时「技术方向」「技术测验」由 PD / BD 手动确认(REQ-106 上线后「技术方向」自动算),「带过几名工程师」自动算', () => {
  const [je, es] = ENG_PROMO_105.map((p, i) => ({ ...p, from: i ? 'engineer' : 'jr_engineer', to: i ? 'sr_engineer' : 'engineer' })) as Promo[];
  for (const p of [je, es]) { assert.equal(p.kpi, null, '没有 KPI 分数'); assert.deepEqual(p.matrix, [], '不看 PM 的能力矩阵'); assert.equal(p.mentees, 0); }
  const none = { levels: {}, menteesDone: 0, manual: {} };
  /* Junior Engineer → Engineer:3 条 */
  const a = promoChecklist(je, none);
  assert.deepEqual(a.map((x) => [x.id, x.zh, x.auto, x.met]), [
    ['x.d0', '技术方向里至少 2 个「可独立」', false, false],
    ['x.survey2', '独立完成 2 个项目的勘测 + 图纸(带教人只审不改)', false, false],
    ['x.exam', '技术测验通过', false, false]]);
  assert.deepEqual(promoChecklist(je, { ...none, manual: { d0: true, exam: true } }).map((x) => x.met), [true, false, true]);
  /* Engineer → Senior Engineer:4 条(「3 个可独立 + 1 个可带教」拆成两行显示) */
  const b = promoChecklist(es, { ...none, engMentees: 0 });
  assert.deepEqual(b.map((x) => [x.id, x.zh, x.auto, x.met]), [
    ['x.d0', '技术方向里至少 3 个「可独立」', false, false],
    ['x.d1', '技术方向里至少 1 个「可带教」', false, false],
    ['engMentees', '带过 1 名工程师线的人(名下带教的工程师线的人 ≥ 1)', true, false],
    ['x.nonstd', '完成 1 个非标项目(融合 / 异形屏 / 多系统联动)', false, false],
    ['x.pdreview', 'PD 评审', false, false]]);
  assert.equal(promoChecklist(es, { ...none, engMentees: 1 }).find((x) => x.id === 'engMentees')!.met, true);
  for (const x of [...a, ...b]) { assert.match(x.zh, CJK); assert.doesNotMatch(x.en, CJK, x.en); assert.ok(x.en.length > 3); }
  /* 只读的几行字(晋级路线页):手动确认的写明;REQ-106 以后「技术方向」那几条写「按工程师能力矩阵自动算」 */
  const zh = promoLines(es, 'zh', (k) => k, (v) => T.lvName(v, 'zh')), en = promoLines(es, 'en', (k) => k, (v) => T.lvName(v, 'en'));
  assert.deepEqual(zh, ['技术方向里至少 3 个「可独立」(按工程师能力矩阵自动算)', '技术方向里至少 1 个「可带教」(按工程师能力矩阵自动算)', '带过 1 名工程师线的人(名下带教的工程师线的人 ≥ 1)', '完成 1 个非标项目(融合 / 异形屏 / 多系统联动)(PD / BD 手动确认)', 'PD 评审(PD / BD 手动确认)']);
  assert.equal(en.length, 5); for (const l of en) assert.doesNotMatch(l, CJK, l);
  assert.equal(promoLines(je, 'zh', (k) => k, (v) => T.lvName(v, 'zh')).at(-1), '技术测验通过(PD / BD 手动确认)');
  /* 成长档案里的「现在满足没有」 */
  const now = PF.promoNow(es, { levels: {}, menteesDone: 0, manual: { nonstd: true }, quarters: null, novice: false, bizName: (k) => k, levelName: T.lvName, engMentees: 2 });
  assert.deepEqual(now.map((x) => [x.id, x.met, x.nowZh]), [['x.d0', false, 'PD / BD 还没确认'], ['x.d1', false, 'PD / BD 还没确认'], ['engMentees', true, '现在 2 名'], ['x.nonstd', true, 'PD / BD 已确认'], ['x.pdreview', false, 'PD / BD 还没确认']]);
  for (const x of now) { assert.doesNotMatch(x.en, CJK); assert.doesNotMatch(x.nowEn, CJK); }
  /* PM 线的晋级条件一个字没变 */
  const lv = { persp: 3, anim: 3, model: 3, saleskit: 3, led: 3 };
  assert.deepEqual(promoChecklist(DEFAULT_PROMO[0], { levels: lv, menteesDone: 0, manual: {} }).map((x) => x.id), ['m0', 'm1', 'm2', 'm3', 'm4', 'kpi']);
  assert.ok(DEFAULT_PROMO.every((p) => !('eng' in p)), '出厂的 PM 线晋级条件里没有工程师那一项');
});

test('晋级条件的清洗:工程师线的职位只留工程师那几项(没有 KPI、能力矩阵);PM 线的原样', () => {
  const list = upgrade105(JSON.parse(OLD_POS)).list;
  const out = cleanPart('promo', [
    ...DEFAULT_PROMO,
    { id: 'x1', from: 'engineer', to: 'whatever', matrix: [{ bizs: ['led'], level: 3, need: 1 }], mentees: 3, kpi: { min: 90, quarters: 2 },
      manual: [{ id: 'd0', zh: '撞名的', en: 'clash' }, { id: 'exam', zh: '也撞名', en: 'clash 2' }, { id: 'ok1', zh: '正常', en: 'fine' }],
      eng: { dirs: [{ level: 9, need: 0 }, { level: 4, need: 99 }, {}, {}, {}], mentees: 99, exam: 1 } },
  ], list) as Promo[];
  assert.deepEqual(out.slice(0, 3), DEFAULT_PROMO, 'PM 线的 3 条原样(没有多出 eng)');
  const e = out[3];
  assert.equal(e.to, 'sr_engineer', 'to 以职位清单的下一级为准');
  assert.deepEqual([e.matrix, e.mentees, e.kpi], [[], 0, null]);
  assert.deepEqual(e.eng, { dirs: [{ level: 4, need: 1 }, { level: 4, need: 20 }, { level: 3, need: 1 }, { level: 3, need: 1 }], mentees: 10, exam: true });
  assert.deepEqual(e.manual.map((m) => m.id), ['m_d0', 'm_exam', 'ok1'], '手动确认项的 id 不和「技术方向 / 技术测验」的记号撞');
  assert.match(msg(() => cleanPart('promo', [{ from: 'nope', to: '' }], list)), /晋级条件的职位不对/);
});

/* ───────────── 升级(真的库)───────────── */
let before = '';   // PM 线的人升级前的结果
let dylanBefore: KRow | undefined;
const pDy = { id: '' }, pMix = { id: '' }, pEric = { id: '' };

test('准备:把库摆成服务器现在的样子(REQ-105 上线前)—— 职位清单 5 个、没有「线」;Eric = Engineer,Dylan 没选级别;各人有项目和 KPI 记录', () => {
  /* 这个库刚建好时已经跑过一次升级(空库上):先用回退退回去,再按服务器的样子摆数据 */
  assert.equal(meta(MIG_105) !== null, true, '启动时跑过升级');
  const kept = JSON.parse(meta(MIG_105_PREV)!) as { positions: string | null; promo: string | null; posinfo: string | null };
  const fresh = rollback105(d, true);
  assert.deepEqual(fresh.blocked, []); assert.equal(meta(MIG_105), null); assert.equal(meta(MIG_105_PREV), null);
  assert.equal(cfgRow('positions'), OLD_POS, '回退后的职位清单 = 服务器上升级前那一行的样子(5 个职位、没有「线」)');
  assert.equal(cfgRow('promo'), kept.promo, '晋级条件 = 升级前那一行(一个字不差)');
  OLD_PROMO = kept.promo!;
  assert.deepEqual((JSON.parse(OLD_PROMO) as Promo[]).map((p) => [p.id, 'eng' in p]), [['coord-pm', false], ['pm-senior', false], ['senior-director', false]]);
  /* 人:级别、带教人、新人期(都用升级前就有的接口;Eric 是「添加人员」加进来的) */
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'pm'], ['Alice', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const [who, m] of [['Alice', 'JM'], ['Dylan', 'JM']] as const) assert.equal(status(() => run(BD, { op: 'setMentor', user: who, mentor: m })), 200);
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: PD.name, novice: false, confirm: true })), 200);
  assert.equal(status(() => run(BD, { op: 'startNovice', user: 'Alice' })), 200);
  /* 项目:每人一个;Dylan 一个、Dylan + Skye 合带一个、Eric 一个 */
  for (const n of ['JM', 'Skye', 'Alice', 'test']) proj([n]);
  pDy.id = proj(['Dylan']).id; pMix.id = proj(['Dylan', 'Skye']).id; pEric.id = proj(['Eric']).id;
  /* KPI 记录:Dylan 的每月改进项、季度评估、Sales 反馈 */
  assert.equal(status(() => act070(d, PD as never, { op: 'monthly', month: MONTH, pm: 'Dylan', item: '周报按时交' }, NOW)), 200);
  assert.equal(status(() => act070(d, PD as never, { op: 'review', quarter: QK, pm: 'Dylan', result: 'watch', note: 'n' }, NOW)), 200);
  assert.equal(status(() => act070(d, CANDY as never, { op: 'salesFb', quarter: QK, pm: 'Dylan', t1: 'a', t2: 'b', t3: 'c', score: 4 }, NOW)), 200);
  assert.equal(status(() => act070(d, PD as never, { op: 'switches', switches: { pmOwn: true } }, NOW)), 200, '服务器上「PM 看自己的 KPI」是开着的');
  before = pmSnap();
  dylanBefore = kpiRow('Dylan');
  assert.ok(dylanBefore && dylanBefore.has, 'Dylan(没选级别的 PM)在 KPI 看板上');
});

test('验收 ①⑦ · 升级:职位清单补线 + 2 个职位、Engineer → Senior Engineer;加 2 条工程师晋级条件;原值留底、有报告;只跑一次;不改任何人、不加表', () => {
  const users0 = usersSnap(), schema0 = schemaSnap(), rest0 = tablesSnap(['tr_config', 'meta']);
  const cfg0 = JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key NOT IN ('positions', 'promo') ORDER BY key").all());
  const r = migrate105(d, dir, NOW);
  assert.ok(r);
  /* 职位清单 */
  const list = getPositions(d);
  assert.deepEqual(list.map((p) => [p.name, p.line]), [['Project Coordinator', 'pm'], ['Project Manager', 'pm'], ['Senior Project Manager', 'pm'], ['Project Director', 'pm'], ['Engineer', 'eng'], ['Senior Engineer', 'eng'], ['Junior Engineer', 'eng']]);
  assert.deepEqual(ladderOrder(list.filter((p) => p.line === 'eng')).map((x) => x.pos.name), ['Junior Engineer', 'Engineer', 'Senior Engineer'], '工程师线:Junior Engineer → Engineer → Senior Engineer');
  assert.deepEqual(ladderOrder(list.filter((p) => p.line === 'pm')).map((x) => x.pos.key), ['coord', 'pm', 'senior', 'director'], 'PM 线没变');
  assert.deepEqual(list.filter((p) => p.line === 'eng').map((p) => [p.key, p.mentor]).sort(), [['engineer', false], ['jr_engineer', false], ['sr_engineer', true]], '可当带教人:只有 Senior Engineer');
  assert.ok((JSON.parse(cfgRow('positions')!) as { line?: string }[]).every((p) => p.line === 'pm' || p.line === 'eng'), '库里每个职位都存了线');
  /* 晋级条件:原来 3 条一个字没动,后面加 2 条 */
  const promo = JSON.parse(cfgRow('promo')!) as Promo[];
  assert.deepEqual(promo.slice(0, 3), JSON.parse(OLD_PROMO));
  assert.deepEqual(promo.slice(3).map((p) => [p.id, p.from, p.to]), [['jr-engineer', 'jr_engineer', 'engineer'], ['engineer-sr', 'engineer', 'sr_engineer']]);
  assert.deepEqual(promoFor(getConfig(d), 'jr_engineer', list)!.eng, { dirs: [{ level: 3, need: 2 }], mentees: 0, exam: true });
  assert.deepEqual(promoFor(getConfig(d), 'engineer', list)!.eng, { dirs: [{ level: 3, need: 3 }, { level: 4, need: 1 }], mentees: 1, exam: false });
  assert.equal(promoFor(getConfig(d), 'sr_engineer', list), null, 'Senior Engineer 没有下一级');
  assert.equal(cfgRow('posinfo'), null, '4 段说明用的是出厂值,不往库里写');
  assert.deepEqual(readPosInfo(d), {});
  /* 留底、记号、报告 */
  assert.deepEqual(JSON.parse(meta(MIG_105_PREV)!), { positions: OLD_POS, promo: OLD_PROMO, posinfo: null });
  const rec = JSON.parse(meta(MIG_105)!);
  assert.deepEqual(rec.added, ['sr_engineer', 'jr_engineer']); assert.deepEqual(rec.promoAdded, ['jr-engineer', 'engineer-sr']);
  assert.deepEqual(rec.engPeople, [{ name: 'Eric', role: 'member', level: 'engineer', disabled: false }]);
  const rep = fs.readFileSync(r!.report, 'utf8');
  assert.ok(r!.report.startsWith(path.join(dir, 'migrations', '105-position-lines-')));
  for (const re of [/\| Senior Engineer \| 工程师线 \| — \| 是 \| 新加 \|/, /\| Junior Engineer \| 工程师线 \| Engineer \| 否 \| 新加 \|/, /\| Engineer \| 工程师线 \| Senior Engineer \| 否 \| 下一级:\(没有\) → Senior Engineer \|/,
    /\| Project Manager \| PM 线 \| Senior Project Manager \| 否 \| 只补上「线」 \|/, /\| Eric \| 成员 \| Engineer \|/, /没有人的账号角色是 PM,\*\*平均值不变\*\*/, /没有改任何人的职位级别、账号角色、带教人/, /req105-rollback\.bat/]) assert.match(rep, re);
  assert.ok(rep.includes(OLD_POS.replace(/"/g, '\\"')), '报告里有原来那一行');
  /* 只跑一次 */
  assert.equal(migrate105(d, dir, NOW + 1), null);
  /* 别的都没动 */
  assert.equal(usersSnap(), users0, '没有改任何人的职位级别、账号角色、带教人');
  assert.equal(schemaSnap(), schema0, '不加表、不加字段');
  assert.equal(tablesSnap(['tr_config', 'meta']), rest0, '别的表一行没动');
  assert.equal(JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key NOT IN ('positions', 'promo') ORDER BY key").all()), cfg0, '培训配置别的行没动');
  /* 验收 ⑦:PM 线的人 —— KPI 那一行、关卡状态、业务级别一模一样 */
  assert.equal(pmSnap(), before);
});

test('验收 ①:页面拿到的职位清单带「线」(PD 的「管理职位」、KPI 看板、规则接口);带教人拿到的只有 key 和名字', () => {
  const b = bundle(PD as never, NOW);
  const pos = b.positions as unknown as { key: string; line: string; users: string[]; promo: string }[];
  assert.deepEqual(pos.filter((p) => p.line === 'eng').map((p) => [p.key, p.users, p.promo]), [['engineer', ['Eric'], 'ok'], ['sr_engineer', [], 'nonext'], ['jr_engineer', [], 'ok']]);
  assert.deepEqual(board().positions.filter((p) => p.line === 'eng').map((p) => p.key), ['engineer', 'sr_engineer', 'jr_engineer']);
  assert.deepEqual(Object.keys((bundle(JM as never, NOW).positions as object[])[0]).sort(), ['key', 'name']);
  /* 能力矩阵里 Eric 的晋级条件:Engineer → Senior Engineer 的 5 行;「带过 1 名工程师」现在 0 */
  const eric = b.matrix!.find((r) => r.name === 'Eric')!;
  assert.equal(eric.promoState, 'ok');
  /* REQ-106 上线后:「技术方向」两条按工程师能力矩阵自动算(id 不带 x.);其余手动确认的不变 */
  assert.deepEqual(eric.promo!.items.map((x) => [x.id, x.auto, x.met]), [['d0', true, false], ['d1', true, false], ['engMentees', true, false], ['x.nonstd', false, false], ['x.pdreview', false, false]]);
  /* REQ-105 那一版里 PD 可以手动确认「技术方向」那一条:确认记录还存得进去、留着(回退到 REQ-105 还用得上),但 REQ-106 以后不再算数 */
  assert.equal(status(() => run(PD, { op: 'promoCheck', user: 'Eric', item: 'engineer-sr.d0', done: true })), 200);
  assert.equal(bundle(PD as never, NOW).matrix!.find((r) => r.name === 'Eric')!.promo!.items[0].met, false, '按工程师能力矩阵算,不看以前手动确认的');
  /* 手动确认的那几条照旧:勾上 → 满足;取消 → 不满足 */
  assert.equal(status(() => run(PD, { op: 'promoCheck', user: 'Eric', item: 'engineer-sr.nonstd', done: true })), 200);
  assert.equal(bundle(PD as never, NOW).matrix!.find((r) => r.name === 'Eric')!.promo!.items.find((x) => x.id === 'x.nonstd')!.met, true);
  assert.equal(status(() => run(PD, { op: 'promoCheck', user: 'Eric', item: 'engineer-sr.nonstd', done: false })), 200);
  assert.equal(status(() => run(JM, { op: 'promoCheck', user: 'Eric', item: 'engineer-sr.d1', done: true })), 403, '只有 PD / BD 能确认');
});

test('验收 ②③ · 接口:Engineer 的下一级选 PM 线的职位 → 拒绝;新职位不选线 → 拒绝;加在工程师线上 → 在工程师线那一串里;PM 账号 403', () => {
  const body = (f: (l: { key: string; name: string; mentor: boolean; next: string; line?: string }[]) => unknown[]) => ({ op: 'positions', list: f(getPositions(d).map((p) => ({ key: p.key, name: p.name, mentor: p.mentor, next: p.next, line: p.line }))), bands: curBands() });
  const pos0 = cfgRow('positions');
  const m1 = msg(() => run(PD, body((l) => l.map((p) => (p.key === 'engineer' ? { ...p, next: 'pm' } : p)))));
  assert.match(m1, /下一级只能选同一条线上的职位/); two(m1);
  assert.equal(status(() => run(PD, body((l) => l.map((p) => (p.key === 'coord' ? { ...p, next: 'jr_engineer' } : p))))), 400);
  const m2 = msg(() => run(PD, body((l) => [...l, { key: 'plead001', name: 'Lead Engineer', mentor: true, next: '' }])));
  assert.match(m2, /要选在哪条线上/); two(m2);
  assert.equal(cfgRow('positions'), pos0, '被拒绝的都没写库');
  for (const me of [JM, ALICE, ERIC, CANDY]) assert.equal(status(() => run(me, body((l) => [...l, { key: 'plead001', name: 'Lead Engineer', mentor: true, next: '', line: 'eng' }]))), 403, `${me.name} 403`);
  assert.equal(cfgRow('positions'), pos0);
  /* PD 加在工程师线上,Senior Engineer 的下一级选它 */
  assert.equal(status(() => run(PD, body((l) => [...l.map((p) => (p.key === 'sr_engineer' ? { ...p, next: 'plead001' } : p)), { key: 'plead001', name: 'Lead Engineer', mentor: true, next: '', line: 'eng' }]))), 200);
  assert.deepEqual(ladderOrder(getPositions(d).filter((p) => p.line === 'eng')).map((x) => x.pos.name), ['Junior Engineer', 'Engineer', 'Senior Engineer', 'Lead Engineer']);
  assert.deepEqual(ladderOrder(getPositions(d).filter((p) => p.line === 'pm')).map((x) => x.pos.key), ['coord', 'pm', 'senior', 'director']);
  /* 再删掉(没人在用):回到三级 */
  assert.equal(status(() => run(PD, body((l) => l.filter((p) => p.key !== 'plead001').map((p) => (p.key === 'sr_engineer' ? { ...p, next: '' } : p))))), 200);
  assert.equal(getPositions(d).length, 7);
  /* 有人在用的职位换线(Engineer → PM 线:Eric 跟着转到 PM 线)要二次确认 */
  const move = (confirm?: boolean) => ({ ...body((l) => l.map((p) => (p.key === 'engineer' ? { ...p, line: 'pm', next: '' } : p.key === 'jr_engineer' ? { ...p, next: '' } : p))), ...(confirm ? { confirm: true } : {}) });
  const m3 = msg(() => run(PD, move()));
  assert.match(m3, /「Engineer」还有 1 人在用\(Eric\)，把它从工程师线挪到PM 线 = 这些人一起转过去，要二次确认/); two(m3);
  assert.equal(getPositions(d).find((p) => p.key === 'engineer')!.line, 'eng', '没确认 = 没改');
});

test('验收 ④ · Eric(Engineer):KPI 看板、每月 1 对 1 / 季度评估 / Sales 反馈的名单、管理行为打分名单里都没有他;他的成长档案没有 KPI 块(谁看都没有)', () => {
  assert.deepEqual([...engNames(d)], ['Eric']);
  const v = board();
  assert.equal(v.rows.some((r) => r.name === 'Eric'), false, 'Eric 负责的项目有数据,但不在 PM 的 KPI 看板上');
  assert.ok(v.rows.some((r) => r.name === 'Dylan') && v.rows.some((r) => r.name === 'JM'), '别人照常');
  assert.equal(v.pms.includes('Eric'), false);
  /* 管理行为:可以打分的人、本季度还没打的人 */
  const fix = bundle(PD as never, NOW).fix.behav;
  assert.equal(fix.can.includes('Eric'), false); assert.equal(fix.due.some((x) => x.user === 'Eric'), false);
  assert.ok(fix.can.includes('Skye') && fix.can.includes('Dylan'), 'PM 线的人和没选级别的人照常');
  const m = msg(() => run(PD, { op: 'behavScore', user: 'Eric', scores: [4, 4, 4, 4, 4] }));
  assert.equal(status(() => run(PD, { op: 'behavScore', user: 'Eric', scores: [4, 4, 4, 4, 4] })), 403, '接口也拦');
  assert.match(m, /Eric 的职位级别在工程师线上，不在管理行为打分名单里/); two(m);
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_behav WHERE user = 'Eric'").get() as { n: number }).n, 0);
  /* 成长档案:本人、PD 看都没有 KPI 块;晋级路线只有工程师线 */
  for (const me of [ERIC, PD]) {
    const pf = profileFor(d, me as never, 'Eric', NOW);
    assert.equal(pf.kpi, null, `${me.name} 看 Eric 的档案:没有 KPI 块`);
    assert.equal(pf.ladder.side, 'eng');
    assert.deepEqual(pf.ladder.steps.map((s) => [s.name, s.cur]), [['Junior Engineer', false], ['Engineer', true], ['Senior Engineer', false]]);
    assert.equal(pf.ladder.nextName, 'Senior Engineer'); assert.equal(pf.ladder.state, 'ok');
    assert.equal(pf.ladder.roleZh, '独立负责一个硬件项目的现场勘测、技术方案、图纸、设备清单和供应商的技术对接');
    assert.deepEqual(pf.ladder.items.map((x) => x.id), ['d0', 'd1', 'engMentees', 'x.nonstd', 'x.pdreview']);
    assert.ok(!JSON.stringify(pf.ladder.steps).includes('Project'), '看不到 PM 线的职位');
  }
  /* PM 线的人的档案:只有 PM 线;KPI 块照常 */
  const jm = profileFor(d, PD as never, 'JM', NOW);
  assert.equal(jm.ladder.side, 'pm'); assert.deepEqual(jm.ladder.steps.map((s) => s.key), ['coord', 'pm', 'senior', 'director']); assert.ok(jm.kpi);
  /* 评分卡的催办:负责人全是工程师线的项目不催 JM / 深圳评分;有 PM 线负责人的照常 */
  const todo = todos070(d, PD as never, NOW);
  assert.equal(todo.some((x) => x.pid === pEric.id), false);
});

test('验收 ⑧ · 没选职位级别的人(Dylan、test):和升级前一样 —— 在 KPI 看板上、可以被打管理行为分、档案里是 PM 线和「先选职位级别」', () => {
  assert.deepEqual(kpiRow('Dylan'), dylanBefore);
  const pf = profileFor(d, PD as never, 'Dylan', NOW);
  assert.equal(pf.ladder.state, 'nolevel'); assert.equal(pf.ladder.side, 'pm');
  assert.deepEqual(pf.ladder.steps.map((s) => s.key), ['coord', 'pm', 'senior', 'director']);
  assert.ok(pf.kpi, 'KPI 块照常');
  assert.ok(profileFor(d, DYLAN as never, 'Dylan', NOW).kpi, '「PM 看自己的 KPI」开着:本人看得到');
  assert.equal(status(() => bundle070(d, DYLAN as never, { now: NOW })), 200);
  assert.ok(board().pms.includes('Dylan') && board().pms.includes('test'));
  assert.equal(bundle(PD as never, NOW).matrix!.find((r) => r.name === 'Dylan')!.promoState, 'unset');
});

test('验收 ⑤ · Dylan 选成 Junior Engineer(要二次确认)→ 从 KPI 消失,以前的记录还在;改回 Project Coordinator → 重新出现,数字和之前一样', () => {
  const kq = () => JSON.stringify(['kq_monthly', 'kq_reviews', 'kq_sales_fb', 'kq_cards'].map((t) => d.prepare(`SELECT * FROM ${t}`).all()));
  const kq0 = kq();
  const users0 = usersSnap();
  /* 不带确认:不改 */
  const m = msg(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer' }));
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer' })), 400);
  assert.match(m, /把 Dylan 的职位级别从PM 线\(没选\)换到工程师线\(Junior Engineer\)是转岗，要二次确认/); two(m);
  assert.equal(usersSnap(), users0);
  for (const me of [JM, DYLAN, CANDY]) assert.equal(status(() => run(me, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 403, `${me.name} 403`);
  /* 同一条线上改(没选 → Coordinator → 没选)不用确认 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'coord' })), 200);
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: '' })), 200);
  assert.equal(usersSnap(), users0);
  /* 确认:转到工程师线 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  assert.deepEqual([...engNames(d)].sort(), ['Dylan', 'Eric']);
  const v = board();
  assert.equal(v.rows.some((r) => r.name === 'Dylan'), false, 'KPI 看板上没有 Dylan 了');
  assert.equal(v.pms.includes('Dylan'), false, '季度评估、每月 1 对 1 的名单里没有');
  assert.equal(salesOwnFb(d, CANDY as never, NOW).pms.includes('Dylan'), false, 'Sales 季度反馈的名单里没有');
  assert.equal(kq(), kq0, '库里他以前的 KPI 记录(每月改进项、季度评估、Sales 反馈、评分卡)一行没少');
  /* 接口:给他记 KPI 的东西 → 拒绝;他自己拿 KPI → 403;档案没有 KPI 块 */
  for (const [me, b] of [[PD, { op: 'monthly', month: MONTH, pm: 'Dylan', item: 'x' }], [PD, { op: 'review', quarter: QK, pm: 'Dylan', result: 'ok' }], [CANDY, { op: 'salesFb', quarter: QK, pm: 'Dylan', t1: 'a', t2: 'b', t3: 'c', score: 5 }]] as const) {
    const e = msg(() => act070(d, me as never, b, NOW));
    assert.equal(status(() => act070(d, me as never, b, NOW)), 400, b.op);
    assert.match(e, /Dylan 的职位级别在工程师线上，不在 PM 的 KPI 里/); two(e);
  }
  assert.equal(kq(), kq0);
  const own = msg(() => bundle070(d, DYLAN as never, { now: NOW }));
  assert.equal(status(() => bundle070(d, DYLAN as never, { now: NOW })), 403, '「PM 看自己的 KPI」开着,工程师线的人也拿不到');
  assert.match(own, /你的职位级别在工程师线上，不在 PM 的 KPI 里/); two(own);
  for (const me of [DYLAN, JM, PD]) assert.equal(profileFor(d, me as never, 'Dylan', NOW).kpi, null, `${me.name} 看 Dylan 的档案:没有 KPI 块`);
  const pf = profileFor(d, DYLAN as never, 'Dylan', NOW);
  assert.deepEqual(pf.ladder.steps.map((s) => [s.name, s.cur]), [['Junior Engineer', true], ['Engineer', false], ['Senior Engineer', false]]);
  assert.deepEqual(pf.ladder.items.map((x) => x.id), ['d0', 'x.survey2', 'x.exam']);
  /* 管理行为:不在名单里了;催办:Dylan 自己的项目不催他自评、不催 JM / 深圳评分;Dylan + Skye 合带的照常催(Skye 的 KPI 要用) */
  assert.equal(bundle(PD as never, NOW).fix.behav.can.includes('Dylan'), false);
  assert.equal(status(() => run(PD, { op: 'behavScore', user: 'Dylan', scores: [4, 4, 4, 4, 4] })), 403);
  assert.equal(todos070(d, DYLAN as never, NOW).some((x) => x.type === 'card.pm'), false);
  /* 验收 ⑦:PM 线的人一模一样;团队质量分平均值只是少算了 Dylan */
  assert.equal(pmSnap(), before);
  /* Eric 名下带教的工程师线的人:把 Dylan 的带教人改成 Eric 不行(Engineer 不可当带教人);Senior Engineer 可以当带教人 */
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Dylan', mentor: 'Eric' })), 400);
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Eric', level: 'sr_engineer' })), 200, '同一条线上改不用确认');
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Dylan', mentor: 'Eric' })), 200, '验收 §2.5:工程师的带教人可以是 Senior Engineer');
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Eric', level: 'engineer' })), 200);
  assert.equal(bundle(PD as never, NOW).matrix!.find((r) => r.name === 'Eric')!.promo!.items.find((x) => x.id === 'engMentees')!.met, true, 'Eric 名下有 1 个工程师线的人(Dylan)→「带过 1 名工程师线的人」自动满足');
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Dylan', mentor: 'JM' })), 200, '带教人改回 JM(已经在带的关系不受影响)');
  /* 改回 PM 线:要确认;回来以后数字和之前一样 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'coord' })), 400);
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'coord', confirm: true })), 200);
  const back = kpiRow('Dylan')!;
  assert.ok(back);
  /* 和「没选级别」时比:质量分、积分、项目、各项得分一模一样;不一样的只有职位带来的那几样(级别、积分区间和它的判断、晋级条件) */
  const core = (r: KRow) => ({ ...r, level: '', quarter: { ...r.quarter, band: '', lo: null, hi: null }, promo: null, suggest: '' });
  assert.deepEqual(core(back), core(dylanBefore!), '质量分、积分、项目和之前一样');
  assert.equal(back.total, dylanBefore!.total); assert.equal(back.quarter.points, dylanBefore!.quarter.points);
  assert.ok(board().pms.includes('Dylan'));
  assert.equal(kq(), kq0);
  assert.equal(status(() => act070(d, PD as never, { op: 'monthly', month: MONTH, pm: 'Dylan', item: '周报按时交' }, NOW)), 200, '又可以记了');
  /* 回到「没选」:和最开始完全一样 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: '' })), 200);
  assert.deepEqual(kpiRow('Dylan'), dylanBefore);
  assert.equal(usersSnap(), users0);
  assert.equal(pmSnap(), before);
});

test('验收 ⑥ · Dylan 在工程师线上时:他负责的项目照常能改(项目权限不看职位级别)', () => {
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  const p = getProject(pDy.id)!;
  assert.equal(PERM.canEdit(DYLAN as never, p), true); assert.equal(PERM.canSeeProject(DYLAN as never, p), true);
  assert.equal(PERM.canEditIn(DYLAN as never, p, 'schedule'), true, '排期'); assert.equal(canDraft(DYLAN as never, p), true, '周报(负责 PM 确认周报)');
  assert.equal(PERM.canRowEdit(DYLAN as never, p, p.packages[0].schedule[0]), true);
  applyAction(DYLAN as never, p, { type: 'editSched', pkg: 0, idx: 0, field: 'note', value: '工程师也能改排期' });
  assert.equal(p.packages[0].schedule[0].note, '工程师也能改排期');
  saveProject(p);
  assert.equal(getProject(pDy.id)!.packages[0].schedule[0].note, '工程师也能改排期');
  assert.ok(getProject(pMix.id)!.owners!.includes('Dylan'), '负责人不变');
  assert.equal(PERM.canEdit(ERIC as never, getProject(pEric.id)!), true, 'Eric(Engineer)负责的项目也一样');
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: '', confirm: true })), 200);
});

test('团队质量分平均值:只是不再把工程师线的人算进去(算法不变)', () => {
  const avg = () => teamMetrics070(d, QK, NOW).quality;
  const rows = () => board().rows.filter((r) => r.role === 'pm' && r.total !== null);
  const all0 = rows();
  const a0 = avg();
  if (all0.length) assert.equal(a0, Math.round(all0.reduce((s, r) => s + (r.total as number), 0) / all0.length));
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  const all1 = rows();
  assert.deepEqual(all1.map((r) => r.name), all0.map((r) => r.name).filter((n) => n !== 'Dylan'));
  if (all1.length) assert.equal(avg(), Math.round(all1.reduce((s, r) => s + (r.total as number), 0) / all1.length));
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: '', confirm: true })), 200);
  assert.equal(avg(), a0);
});

test('验收 ⑨ · 菜单「成长与培训」/ Growth & Training;旧网址照常(页签规则没动)', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const app = fs.readFileSync(path.join(root, 'src/components/App.tsx'), 'utf8');
  assert.match(app, /成长与培训/); assert.match(app, /Growth & Training/);
  const code = (f: string) => fs.readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => !/^\s*(\/\*|\*|\/\/|\{\/\*)/.test(l)).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const f of ['src/components/App.tsx', 'src/components/GrowthTabs.tsx', 'src/components/Card082.tsx']) {
    assert.doesNotMatch(code(f), /['"`>(]PM 成长['"`<,)]/, `${f} 里不再有「PM 成长」这个叫法`);
    assert.doesNotMatch(code(f), /['"`>(]PM Growth['"`<,)]/, f);
  }
  /* 旧网址:?v=growth、?v=training、?v=kpi、?v=mykpi 落到哪个页签,还是 REQ-090 / 096 的规则 */
  assert.equal(typeof G.growthTabs, 'function');
});

/* ───────────── 回退 ───────────── */
test('验收 ⑩ · 回退:新加的职位有人在用 → 停下、列出是谁、一行不改;没人用了 → 职位清单和晋级条件回到升级前(一个字不差);再启动会重新升级', () => {
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  const all0 = tablesSnap();
  const blocked = rollback105(d, true);
  assert.deepEqual(blocked.blocked, [{ key: 'jr_engineer', name: 'Junior Engineer', users: ['Dylan'] }]);
  assert.deepEqual(blocked.removed, []);
  assert.equal(tablesSnap(), all0, '停下 = 一行没改(记号也还在)');
  /* 把 Dylan 改回去 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: '', confirm: true })), 200);
  const users0 = usersSnap(), rest0 = tablesSnap(['tr_config', 'meta']);
  const dry = rollback105(d, false);
  assert.deepEqual(dry.blocked, []);
  assert.deepEqual(dry.removed.map((x) => x.name).sort(), ['Junior Engineer', 'Senior Engineer']);
  assert.deepEqual(dry.nextRestored, [{ key: 'engineer', name: 'Engineer', from: 'sr_engineer', to: '' }]);
  assert.deepEqual(dry.promoRemoved.map((x) => x.id).sort(), ['engineer-sr', 'jr-engineer']);
  assert.deepEqual(dry.promoEdited, [], '出厂的晋级条件没被改过');
  assert.deepEqual(dry.engNow.map((u) => u.name), ['Eric'], '回退后旧版本会把 Eric 重新算进 PM 的 KPI(报告里写)');
  assert.ok(meta(MIG_105), '预览不写库');
  const done = rollback105(d, true);
  assert.equal(done.ran, true);
  assert.equal(cfgRow('positions'), OLD_POS, '职位清单 = 升级前那一行');
  assert.equal(cfgRow('promo'), OLD_PROMO, '晋级条件 = 升级前');
  assert.equal(meta(MIG_105), null); assert.equal(meta(MIG_105_PREV), null);
  assert.equal(usersSnap(), users0, 'Eric 还是 Engineer,别人不变');
  assert.equal(tablesSnap(['tr_config', 'meta']), rest0, '别的表一行没动');
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_promo WHERE user = 'Eric' AND item = 'engineer-sr.d0'").get() as { n: number }).n, 1, 'PD 勾过的确认记录留着');
  assert.equal(rollback105(d, true).ran, false, '没有要回退的时候什么都不做');
  /* 升级后 PD 改过出厂晋级条件、又自己加了一个工程师线的职位:回退把出厂那两条拿掉(报告里标出改过),PD 自己加的职位留着(没有线了) */
  assert.ok(migrate105(d, dir, NOW + 5));
  const promo = JSON.parse(cfgRow('promo')!) as Promo[];
  promo[4].manual.push({ id: 'extra', zh: '加一条', en: 'One more' });
  assert.equal(status(() => run(PD, { op: 'config', part: 'promo', value: promo })), 200);
  const cur = getPositions(d).map((p) => ({ key: p.key, name: p.name, mentor: p.mentor, next: p.next, line: p.line as string }));
  assert.equal(status(() => run(PD, { op: 'positions', list: [...cur, { key: 'pfield01', name: 'Field Technician', mentor: false, next: 'jr_engineer', line: 'eng' }], bands: curBands() })), 200);
  const r2 = rollback105(d, true);
  assert.deepEqual(r2.promoEdited, ['engineer-sr']);
  assert.deepEqual(JSON.parse(cfgRow('positions')!), [...JSON.parse(OLD_POS), { key: 'pfield01', name: 'Field Technician', mentor: false, next: '' }], 'PD 自己加的职位留着;它指着被拿掉的职位的「下一级」清掉');
  assert.equal(cfgRow('promo'), OLD_PROMO);
});

test('验收 ⑩ · 回退脚本在测试库的副本上跑一遍:不带 --apply 只报告;有人在用就停;--apply 先备份、写报告,库回到升级前', async () => {
  /* 重新升级,摆成「上线后」的样子 */
  d.prepare("DELETE FROM tr_config WHERE key = 'positions'").run();
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)').run('positions', OLD_POS, NOW, 'x');
  assert.ok(migrate105(d, dir, NOW + 9));
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'sr_engineer', confirm: true })), 200);
  const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-105-rb-'));
  const copy = path.join(copyDir, 'audax.db');
  await d.backup(copy);
  const root = path.resolve(import.meta.dirname, '../../..');
  const runScript = (...args: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req105-rollback.ts', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, AUDAX_DATA_DIR: copyDir } });
  const rows = (f: string) => { const x = new Database(f, { readonly: true }); const o = { pos: (x.prepare("SELECT value FROM tr_config WHERE key = 'positions'").get() as { value: string }).value, promo: (x.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string }).value, mark: x.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_105) ? 1 : 0, users: JSON.stringify(x.prepare('SELECT name, pm_level FROM users ORDER BY id').all()) }; x.close(); return o; };
  const r0 = rows(copy);
  /* 有人在用(Dylan = Senior Engineer):预览和 --apply 都停下,列出是谁,库没变 */
  for (const args of [[], ['--apply']]) {
    const out = runScript(...args);
    assert.equal(out.status, args.length ? 1 : 0, out.stderr + out.stdout);
    assert.match(out.stdout, /「Senior Engineer」还有 1 人在用:Dylan/);
    assert.match(out.stdout, /没有改库/);
    assert.deepEqual(rows(copy), r0);
  }
  assert.equal(fs.existsSync(path.join(copyDir, 'backups')), false, '停下的时候不备份、不写文件');
  /* 把 Dylan 改回去(在副本上直接改,模拟 PD 在页面上改),再跑 */
  { const x = new Database(copy); x.prepare("UPDATE users SET pm_level = '' WHERE name = 'Dylan'").run(); x.close(); }
  const dryOut = runScript();
  assert.equal(dryOut.status, 0, dryOut.stderr);
  assert.match(dryOut.stdout, /这是预览,没有改库/); assert.match(dryOut.stdout, /会拿掉的职位:.*Senior Engineer/); assert.match(dryOut.stdout, /Eric/);
  assert.equal(rows(copy).mark, 1);
  const ok = runScript('--apply');
  assert.equal(ok.status, 0, ok.stderr + ok.stdout);
  const r1 = rows(copy);
  assert.equal(r1.pos, OLD_POS); assert.equal(r1.promo, OLD_PROMO); assert.equal(r1.mark, 0);
  assert.equal(r1.users, JSON.stringify((JSON.parse(r0.users) as { name: string; pm_level: string }[]).map((u) => (u.name === 'Dylan' ? { ...u, pm_level: '' } : u))), '没有改任何人的职位级别');
  const bk = fs.readdirSync(path.join(copyDir, 'backups')).filter((f) => /^pre-req105-rollback-.*\.db$/.test(f));
  assert.equal(bk.length, 1, '先备份');
  const files = fs.readdirSync(path.join(copyDir, 'migrations'));
  assert.ok(files.some((f) => /^105-position-lines-rollback-.*\.md$/.test(f)) && files.some((f) => /^105-position-lines-rollback-.*\.json$/.test(f)), '报告和回退前的 3 行都导出来了');
  const again = runScript('--apply');
  assert.match(again.stdout, /没有要回退的/);
  /* 这边的库也退回去,后面的用例从升级前开始 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: '', confirm: true })), 200);
  assert.deepEqual(rollback105(d, true).blocked, []);
});

test('升级:PD 之前自己加过「Senior Engineer」→ 沿用那一个(不加重名的),给它预填附录 A 的说明;回退时没改过的说明拿掉', () => {
  const withSe = [...JSON.parse(OLD_POS).map((p: Position) => (p.key === 'engineer' ? { ...p, next: 'pse00001' } : p)), { key: 'pse00001', name: 'Senior Engineer', mentor: false, next: '' }];
  d.prepare("UPDATE tr_config SET value = ? WHERE key = 'positions'").run(JSON.stringify(withSe));
  const r = migrate105(d, dir, NOW + 20)!;
  assert.deepEqual(r.rec.added, ['jr_engineer']); assert.deepEqual(r.rec.reused, [{ key: 'pse00001', name: 'Senior Engineer', was: 'pm' }]);
  assert.deepEqual(getPositions(d).filter((p) => p.line === 'eng').map((p) => p.name), ['Engineer', 'Senior Engineer', 'Junior Engineer']);
  assert.deepEqual(readPosInfo(d).pse00001, DEFAULT_POS_TEXT.sr_engineer, '预填了附录 A 的说明');
  assert.deepEqual((JSON.parse(cfgRow('promo')!) as Promo[]).slice(3).map((p) => [p.from, p.to]), [['jr_engineer', 'engineer'], ['engineer', 'pse00001']]);
  assert.match(fs.readFileSync(r.report, 'utf8'), /沿用之前自己加的同名职位/);
  const back = rollback105(d, true);
  assert.deepEqual(back.removed.map((x) => x.key), ['jr_engineer']); assert.deepEqual(back.posinfoRemoved, ['pse00001']);
  assert.deepEqual(JSON.parse(cfgRow('positions')!), withSe, '职位清单回到升级前(沿用的那个还在、下一级没动)');
  assert.equal(cfgRow('promo'), OLD_PROMO);
  assert.deepEqual(readPosInfo(d), {});
  assert.deepEqual(engPeople105(d).map((u) => u.name), ['Eric']);
});
