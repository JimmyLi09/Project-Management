/* REQ-098 · KPI ↔ 培训:短板出「建议补训」(人点了才加);每月 1 对 1 的改进项进个人计划。
   验收(文档 §3)逐条:
   ① KPI 规则里有 5 项 → 模块的对应表和短板线,出厂 = 附录 H / 关注线;PD 能改,按规则版本生效;
   ② Rex「修改轮数(PM 原因)」低于短板线:PD 在看板那一行看到「建议补训 … → M7」;加入计划 → 计划下一周多一项 M7(标「来自 KPI」)、M7 开给了他、按钮变「已加入计划」;
   ③ 另一项短板点「这次不加」:本季度不再提示;下个季度还低于线,重新提示;
   ④ 已经过关 M7 的人:点「加入计划」不重复加,出现那句提示;
   ⑤ 带教人对自己带的人能点;本人看得到、不能点(接口 403);别的 PM 看不到、也点不了;
   ⑥ 没有短板的人、新人期的人:没有建议补训;那一项没有数据不提示;
   ⑦ PD 记一条本月的改进项并选 M3:档案和计划里出现「改进项」,M3 进了计划;下个月记新的要先回答这个月那条改善了没有;
   ⑧ KPI 看板点人名 → 成长档案(接口给出能点的名字);
   ⑨ 这些操作前后,所有人的质量分、季度分、季度评估建议、关卡状态、级别完全一样;
   ⑩ 文案中英两套;回退在测试库跑一遍。
   这个测试的「今天」固定在 2026-12-16(周三)上午 10 点(见下面 FIXED_NOW),季度、月份都从这一天算,哪天跑都一样。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-098-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

/* 时钟固定:这个测试进程里的 Date.now() / new Date() 都是 2026-12-16(周三)上午 10 点(本地时间)。
   - 为什么连进程的时钟一起定、不只是定 NOW:建库时记下的「上线日」、规则版本的创建时间取的都是进程的「现在」,
     看板按它们挑用哪一版规则;只定 NOW,这两样和 NOW 就对不上了。所以要放在读入服务端代码(建库)之前。
   - 为什么不用真实的「今天」(原来的做法):「个人计划的第 1 周算在这个月」只在本周的周四和今天同一个月时成立。
     1 号落在周五 – 周日的那几天(比如 2027-01-01 – 01-03),本周算上个月,改进项从第 2 周起;
     月底本周周四已经是下个月的那几天(比如 2027-03-29 – 03-31),这份计划里没有这个月的周。这些天验收 ⑦ 那条就不过。
   - 选月中的周三:本周的周四在同一个月;12 月 → 1 月也正好是文档验收 ⑦ 的例子。
   带参数的 new Date(...)、Date.parse、Date.UTC 照旧。 */
const FIXED_NOW = new Date(2026, 11, 16, 10).getTime();
{
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a: ConstructorParameters<DateConstructor>) { super(...((a.length ? a : [FIXED_NOW]) as typeof a)); }
    static now() { return FIXED_NOW; }
  } as DateConstructor;
}

const { getDb, createUser, insertProject, insertKpiRules } = await import('../../server/db.ts');
const { TrainError, act, bundle, ctx098 } = await import('../../server/train062.ts');
const { levelsOf, viewOf } = await import('../../server/trainStore.ts');
const { KqError, act070, bundle070, quarterRows } = await import('../../server/kpi070.ts');
const { kpiRuleVersions, since063 } = await import('../../server/kpiRules.ts');
const S = await import('../../server/kpi098.ts');
const ST = await import('../../server/kpi098store.ts');
const { ProfileError, profileFor } = await import('../../server/profile096.ts');
const L = await import('../kpi098.ts');
const QR = await import('../qualityRules.ts');
const { DEFAULT_KPI_RULES, validateKpiRules, quarterOf } = await import('../kpi.ts');
const { profileNames } = await import('../profile096.ts');
const { newProject } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
const { mondayOf } = await import('../plan092.ts');
type Project = import('../types.ts').Project;
type Revision = import('../revisions.ts').Revision;
type PlanView = import('../plan092.ts').PlanView;
type Board098 = import('../kpi098.ts').Board098;
type K98Person = import('../kpi098.ts').K98Person;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('PD', 'director' as const), FW = U('FW', 'bd' as const);
const JM = U('JM', 'pm' as const);        // Senior:Rex、Alice、Kai 的带教人
const SKYE = U('Skye', 'pm' as const);    // Senior:Bea 的带教人;不带 Rex
const REX = U('Rex', 'pm' as const);      // 在职 PM,带教人 JM,有定稿的个人计划;「修改轮数(PM 原因)」「修改费回收率」两项短板
const BEA = U('Bea', 'pm' as const);      // 在职 PM,带教人 Skye,没有计划;已经过关 M7;「修改轮数」短板
const ALICE = U('Alice', 'pm' as const);  // 在职 PM,带教人 JM,没有计划;「修改轮数」短板
const DAN = U('Dan', 'pm' as const);      // 在职 PM,没有短板
const KAI = U('Kai', 'pm' as const);      // 新人期(不算质量分)
const CANDY = U('Candy', 'sales' as const);
for (const u of [PD, FW, JM, SKYE, REX, BEA, ALICE, DAN, KAI, CANDY]) createUser(`t098_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = Date.now();   // = FIXED_NOW:2026-12-16(周三)10:00
const TODAY = localDay(new Date(NOW));
const MONTH = TODAY.slice(0, 7);
const QTR = (() => { const t = new Date(NOW); return `${t.getFullYear()}-Q${Math.floor(t.getMonth() / 3) + 1}`; })();
/* 下个季度的第 10 天上午;下个月的第 10 天上午 */
const NEXTQ = (() => { const t = new Date(NOW); return new Date(t.getFullYear(), Math.floor(t.getMonth() / 3) * 3 + 3, 10, 10).getTime(); })();
const NEXTQ_DAY = localDay(new Date(NEXTQ));
const QTR2 = (() => { const t = new Date(NEXTQ); return `${t.getFullYear()}-Q${Math.floor(t.getMonth() / 3) + 1}`; })();
const NEXTM = (() => { const t = new Date(NOW); return new Date(t.getFullYear(), t.getMonth() + 1, 10, 10).getTime(); })();
const MONTH2 = localDay(new Date(NEXTM)).slice(0, 7);
const NEXTM2 = (() => { const t = new Date(NOW); return new Date(t.getFullYear(), t.getMonth() + 2, 10, 10).getTime(); })();
const MONTH3 = localDay(new Date(NEXTM2)).slice(0, 7);

const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof KqError || e instanceof TrainError || e instanceof ProfileError) { MSGS.push(e.message); return e.status; } console.error(e); return 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: Who, b: Record<string, unknown>, at = NOW) => act(me as never, b, at) as { ok: boolean; result: unknown };
const kq = (me: Who, b: Record<string, unknown>, at = NOW) => S.act098(d, ctx098(d, me as never, at), b, at) as Record<string, unknown>;
/* KPI 看板:和接口同一条路(bundle070 + board098) */
const board = (me: Who, at = NOW, period?: { from: string; to: string }) => {
  const b = bundle070(d, me as never, { now: at, ...(period || {}) });
  const c = ctx098(d, me as never, at);
  return { b, x: S.board098(d, c, b as never, profileNames(c.me, c.roster()), at) as Board098 };
};
const sug = (me: Who, who: string, item: string, at = NOW) => (board(me, at).x.sugs[who] || []).find((x) => x.item === item) || null;
const prof = (me: Who, who?: string, at = NOW) => profileFor(d, me as never, who, at);
const planOf = (me: Who, who: string, at = NOW) => (bundle(me as never, at) as unknown as { plans: Record<string, { cur: PlanView | null }> }).plans[who]?.cur || null;
const k98 = (me: Who, who: string, at = NOW) => (bundle(me as never, at) as unknown as { k98: { people: Record<string, K98Person>; mine: K98Person } }).k98.people[who];
const myK98 = (me: Who, at = NOW) => (bundle(me as never, at) as unknown as { k98: { mine: K98Person } }).k98.mine;
const modsOn = (who: string, at = NOW) => (viewOf(d, who, at).exit?.mods || []).filter((m) => m.on).map((m) => m.id);
const count = (t: string) => (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};

/* 项目:负责人 owner,这一天有几轮修改(causes = 原因;fee = 收费状态) */
let seq = 0, rid = 0;
function proj(owner: string, day: string, rounds: { causes: string[]; fee?: string }[]): Project {
  const p = newProject({ name: `K${++seq}-${owner}`, client: 'C', services: ['cgi'], start: day, owners: [owner] } as never);
  p.packages[0].revisions = rounds.map((o) => ({
    id: `r${++rid}`, v: 2, src: o.causes.some((c) => c === 'client' || c === 'design') ? 'client' : 'internal', note: 'x', by: owner,
    at: new Date(`${day}T10:00:00`).getTime(), date: day, status: 'collecting', causes: o.causes, ...(o.fee ? { fee: o.fee } : {}),
  } as unknown as Revision));
  p.created = new Date(`${day}T09:00:00`).getTime();   // 下个季度的项目算在下个季度(季度分值按项目的时间归季度)
  insertProject(p);
  return p;
}
/* 每个人的关卡状态、级别、质量分每一项、季度分、区间、季度评估建议(「完全一样」比的就是这一份) */
const ROSTER = ['JM', 'Skye', 'Rex', 'Bea', 'Alice', 'Dan', 'Kai'];
const snap = (at = NOW) => JSON.stringify(ROSTER.map((n) => {
  const v = viewOf(d, n, at);
  const m = bundle(PD as never, at).matrix!.find((r) => r.name === n)!;
  const k = bundle070(d, PD as never, { now: at }).rows.find((r) => r.name === n);
  return [n, v.stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), levelsOf(d, n), m.pmLevel, m.promoState,
    k ? [k.total, k.scores, k.parts.map((p) => [p.key, p.score, p.pts]), k.quarter.points, k.quarter.band, k.suggest, k.promo.all] : null];
}));

/* ───────────── 时钟 ───────────── */
test('时钟定住了:今天、这个月、这个季度、下个月、下个季度都是固定的;建库时记的上线日也是这一天', () => {
  assert.deepEqual([TODAY, MONTH, QTR, MONTH2, QTR2, MONTH3], ['2026-12-16', '2026-12', '2026-Q4', '2027-01', '2027-Q1', '2027-02']);
  assert.equal(new Date().getDay(), 3, '周三');
  assert.equal(since063(), TODAY, '上线日是建库时取的「今天」—— 时钟要在读入服务端代码之前定住');
  assert.equal(L.monthOfWeek(mondayOf(NOW), 1), MONTH, '本周(周四 12-17)算在这个月 → 今天起排的计划第 1 周在这个月');
  /* 带参数的照旧 */
  assert.equal(new Date(2027, 0, 1, 10).getFullYear(), 2027);
  assert.equal(new Date('2026-06-01T00:00:00Z').getTime(), Date.UTC(2026, 5, 1));
});

/* ───────────── 纯计算 ───────────── */
test('验收 ①(出厂值):对应表 = 附录 H,短板线 = 关注线;老的规则版本没有这两样 → 短板线用那一版自己的关注线', () => {
  assert.deepEqual(QR.DEFAULT_FIXMAP_098, { gate: ['M2', 'M4'], pmRounds: ['M7'], recover: ['M7'], process: ['M3'], sz: ['M3', 'M7'] });
  assert.equal(QR.DEFAULT_QUALITY.weak, QR.DEFAULT_QUALITY.watch);
  assert.equal(QR.DEFAULT_QUALITY.weak, 60);
  assert.deepEqual(QR.DEFAULT_QUALITY.fixMap, QR.DEFAULT_FIXMAP_098);
  const v0 = QR.validateQuality(undefined);
  assert.ok(v0.ok && v0.rules.weak === 60);
  /* 老版本:只有原来的 8 个字段,关注线是 55 → 短板线跟着是 55,对应表是出厂的 */
  const old = QR.validateQuality({ weights: { gate: 30, pmRounds: 15, recover: 20, process: 15, sz: 20 }, pmFull: 0.2, pmZero: 1.2, line: 75, watch: 55, quarters: 2, e1Days: 2, e5Days: 1 });
  assert.ok(old.ok);
  if (old.ok) { assert.equal(old.rules.weak, 55); assert.deepEqual(old.rules.fixMap, QR.DEFAULT_FIXMAP_098); assert.equal(old.rules.watch, 55); }
  /* 改:短板线 70;「流程执行」换成 M3、M5;「深圳组长评分」留空 = 这一项不出建议 */
  const nv = QR.validateQuality({ ...QR.DEFAULT_QUALITY, weak: 70, fixMap: { ...QR.DEFAULT_FIXMAP_098, process: ['M3', 'M5', 'M3'], sz: [] } });
  assert.ok(nv.ok);
  if (nv.ok) { assert.equal(nv.rules.weak, 70); assert.deepEqual(nv.rules.fixMap.process, ['M3', 'M5'], '重复的去掉'); assert.deepEqual(nv.rules.fixMap.sz, []); }
  /* 不合规矩的:中英两套 */
  for (const raw of [{ ...QR.DEFAULT_QUALITY, weak: 101 }, { ...QR.DEFAULT_QUALITY, weak: -1 }, { ...QR.DEFAULT_QUALITY, weak: 'x' }, { ...QR.DEFAULT_QUALITY, fixMap: { ...QR.DEFAULT_FIXMAP_098, gate: ['S1'] } },
    { ...QR.DEFAULT_QUALITY, fixMap: { ...QR.DEFAULT_FIXMAP_098, gate: 'M2' } }, { ...QR.DEFAULT_QUALITY, fixMap: [] }, { ...QR.DEFAULT_QUALITY, fixMap: { ...QR.DEFAULT_FIXMAP_098, gate: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7'] } }]) {
    const r = QR.validateQuality(raw);
    assert.equal(r.ok, false, JSON.stringify(raw).slice(-60));
    if (!r.ok) two(r.error);
  }
  /* 整份 KPI 规则过一遍校验:质量分里带着这两样;原来的字段一个没变 */
  const all = validateKpiRules(JSON.parse(JSON.stringify(DEFAULT_KPI_RULES)));
  assert.ok(all.ok);
  if (all.ok) { assert.equal(all.rules.quality.weak, 60); assert.deepEqual(all.rules.quality.weights, { gate: 30, pmRounds: 15, recover: 20, process: 15, sz: 20 }); assert.deepEqual([all.rules.quality.line, all.rules.quality.watch], [75, 60]); }
});

test('纯计算:哪几项是短板、每个模块怎么处理、谁能点、先回答哪一条、改进项落在计划的哪几周、「待补训」', () => {
  assert.deepEqual(L.weakKeys({ gate: 59, pmRounds: 0, recover: 60, process: null, sz: 100 }, 60), ['gate', 'pmRounds'], '低于线才算;等于线不算;没有数据不算');
  assert.deepEqual(L.weakKeys({ gate: null, pmRounds: null, recover: null, process: null, sz: null }, 60), []);
  const mods = [{ id: 'M2', zh: '规划', en: 'Planning', passed: false, off: false }, { id: 'M4', zh: '风险', en: 'Risk', passed: true, off: false }, { id: 'M9', zh: 'M9', en: 'M9', passed: false, off: true }];
  assert.deepEqual(L.howFor(mods, { hasPlan: true, inPlan: () => false }).map((x) => x.how), ['added', 'passed', 'off']);
  assert.deepEqual(L.howFor(mods, { hasPlan: true, inPlan: (id) => id === 'M2' }).map((x) => x.how), ['inplan', 'passed', 'off']);
  assert.deepEqual(L.howFor(mods, { hasPlan: false, inPlan: () => false }).map((x) => x.how), ['queued', 'passed', 'off']);
  /* 谁能点:PD / BD;带教人要「PM 看自己的 KPI」开关开着;本人不行 */
  const jm = { name: 'JM', admin: false, mentees: ['Rex'] }, pd = { name: 'PD', admin: true, mentees: [] };
  assert.deepEqual([L.canDecide(pd, 'Rex', false), L.canDecide(jm, 'Rex', true), L.canDecide(jm, 'Rex', false), L.canDecide(jm, 'Bea', true), L.canDecide({ name: 'Rex', admin: false, mentees: [] }, 'Rex', true), L.canDecide({ ...pd, name: 'Rex' }, 'Rex', true)],
    [true, true, false, false, false, false]);
  /* 先回答哪一条:这个月之前最近的那条,而且还没回答 */
  const list = [{ month: '2026-12', result: '' as const }, { month: '2026-10', result: '' as const }, { month: '2026-11', result: 'yes' as const }];
  assert.equal(L.askBefore(list, '2027-01')?.month, '2026-12');
  assert.equal(L.askBefore(list, '2026-12'), null, '最近的是 11 月那条,已经回答过了');
  assert.equal(L.askBefore(list, '2026-11')?.month, '2026-10');
  assert.equal(L.askBefore([], '2026-11'), null);
  /* 一周算哪个月看周四;改进项落在那个月的各周上 */
  const start = mondayOf(new Date(2026, 11, 7, 10).getTime());   // 2026-12-07 周一
  assert.deepEqual([1, 2, 3, 4, 5, 6].map((w) => L.monthOfWeek(start, w)), ['2026-12', '2026-12', '2026-12', '2026-12', '2027-01', '2027-01'], '12/28 – 1/3 那一周周四是 12/31 → 12 月');
  assert.deepEqual(L.improveSpans(start, 8, ['2026-12', '2027-01']), [{ from: 1, to: 4, month: '2026-12' }, { from: 5, to: 8, month: '2027-01' }]);
  assert.deepEqual(L.improveSpans(start, 8, ['2027-01']), [{ from: 5, to: 8, month: '2027-01' }]);
  assert.deepEqual(L.improveSpans(start, 8, ['2026-06']), [], '不在计划周数里的月份不出现');
  /* 计划从当周的周一排起,这两种日子「这个月」不从第 1 周起(以前这个测试用真实的「今天」,就是这些天不过):
     1 号落在周五 – 周日 → 这一周的周四还在上个月,这个月从第 2 周起;月底本周的周四已经是下个月 → 计划里没有这个月的周 */
  const jan = mondayOf(new Date(2027, 0, 1, 10).getTime());      // 2027-01-01 周五 → 这一周是 12/28 – 1/3
  assert.deepEqual(L.improveSpans(jan, 8, ['2027-01']), [{ from: 2, to: 5, month: '2027-01' }]);
  const mar = mondayOf(new Date(2027, 2, 29, 10).getTime());     // 2027-03-29 周一 → 这一周的周四是 4/1
  assert.deepEqual([L.monthOfWeek(mar, 1), L.improveSpans(mar, 8, ['2027-03'])], ['2027-04', []]);
  /* 「待补训」:来自 KPI / 改进项、开着、没过关、不在计划里 */
  const from = { M7: 'kpi' as const, M3: 'monthly' as const, M2: 'kpi' as const };
  const ms = [{ id: 'M7', zh: '变更', en: 'Change', on: true, passed: false }, { id: 'M3', zh: '沟通', en: 'Comms', on: true, passed: true }, { id: 'M2', zh: '规划', en: 'Plan', on: true, passed: false }, { id: 'M1', zh: '需求', en: 'Req', on: true, passed: false }];
  assert.deepEqual(L.waitMods(from, ms, (id) => id === 'M2').map((x) => [x.id, x.from]), [['M7', 'kpi']]);
  /* 没有计划时顶上显示:这个月和上个月的 */
  const imp = (month: string) => ({ month, item: month, by: 'PD', mod: '', modZh: '', modEn: '', how: '' as const, result: '' as const, resultBy: '' });
  assert.deepEqual(L.improveTop([imp('2026-10'), imp('2027-01'), imp('2026-12')], '2027-01').map((x) => x.month), ['2027-01', '2026-12']);
  for (const t of [L.PASSED_HINT, L.FROM_TEXT.kpi, L.FROM_TEXT.monthly, L.RESULT_TEXT.yes, L.RESULT_TEXT.no]) { assert.match(t.zh, CJK); assert.ok(t.en && !CJK.test(t.en), t.zh); }
  assert.equal(L.PASSED_HINT.zh, '这个模块他已经过关，建议在 1 对 1 里具体谈');
  assert.doesNotMatch(L.PASSED_HINT.en, /\b(he|she|his|her|him)\b/i, '英文不分男女');
});

/* ───────────── 准备数据 ───────────── */
let BEFORE = '';
let PLAN = 0;
test('准备:级别、带教人、Kai 在新人期、Rex 有定稿的计划、Bea 已经过关 M7;这个季度的项目和修改记录', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'senior'], ['Rex', 'pm'], ['Bea', 'pm'], ['Alice', 'pm'], ['Dan', 'pm'], ['Kai', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const [who, m] of [['Rex', 'JM'], ['Alice', 'JM'], ['Kai', 'JM'], ['Bea', 'Skye']]) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: m })), 200, who);
  assert.equal(status(() => run(PD, { op: 'startNovice', user: 'Kai', start: TODAY })), 200);
  PLAN = (run(PD, { op: 'planCreate', user: 'Rex', start: TODAY, weeks: 8 }).result as { plan: number }).plan;
  assert.equal(status(() => run(PD, { op: 'planFinal', plan: PLAN })), 200);
  assert.equal(status(() => run(SKYE, { op: 'modOpen', user: 'Bea', mod: 'M7' })), 200);
  assert.equal(status(() => run(SKYE, { op: 'modCheck', user: 'Bea', mod: 'M7', result: 'pass', basis: '以前的项目上处理过范围变更' })), 200);
  /* M7 带着一个实操任务(原来的必修模块「意见转指令」):过关检查 + 实操任务都过了才算过关 */
  const task = viewOf(d, 'Bea', NOW).exit!.mods.find((m) => m.id === 'M7')!.task;
  const n = bundle(PD as never, NOW).config!.modules.find((m: { id: string }) => m.id === task)!.rubric.items.length;
  assert.equal(status(() => run(SKYE, { op: 'moduleScore', user: 'Bea', module: task, scores: Array.from({ length: n }, () => ({ s: 5, c: '' })) })), 200);
  assert.equal(viewOf(d, 'Bea', NOW).exit!.mods.find((m) => m.id === 'M7')!.state, 'passed');
  /* Rex:1 个项目 3 轮,2 轮标了「PM 交代有误」→ 平均 2 轮 / 项目 → 0 分;应收费 2 轮,客户确认 1 轮 → 回收率 50 */
  proj('Rex', TODAY, [{ causes: ['client', 'pm'], fee: 'confirmed' }, { causes: ['client', 'pm'], fee: 'due' }, { causes: ['prod'] }]);
  /* Bea、Alice:各 1 个项目,2 轮都是 PM 原因 → 0 分;没有应收费的轮 → 回收率没有数据 */
  proj('Bea', TODAY, [{ causes: ['pm'] }, { causes: ['pm'] }]);
  proj('Alice', TODAY, [{ causes: ['pm'] }, { causes: ['pm'] }]);
  /* Dan:都是客户原因,收费都确认了 → 没有短板 */
  proj('Dan', TODAY, [{ causes: ['client'], fee: 'confirmed' }, { causes: ['client'], fee: 'confirmed' }]);
  /* Kai(新人期):也有 PM 原因的轮,但新人期不算质量分 */
  proj('Kai', TODAY, [{ causes: ['pm'] }, { causes: ['pm'] }]);
  const rows = bundle070(d, PD as never, { now: NOW }).rows;
  const of = (n: string) => rows.find((r) => r.name === n)!;
  assert.deepEqual([of('Rex').scores.pmRounds, of('Rex').scores.recover, of('Rex').scores.gate], [0, 50, null]);
  assert.deepEqual([of('Bea').scores.pmRounds, of('Bea').scores.recover], [0, null]);
  assert.deepEqual([of('Dan').scores.pmRounds, of('Dan').scores.recover], [100, 100]);
  assert.equal(of('Kai').total, null, '新人期不算质量分');
  assert.deepEqual([count('k98_fix'), count('k98_monthly'), count('kq_monthly')], [0, 0, 0]);
  BEFORE = snap();
});

/* ───────────── 建议补训 ───────────── */
test('验收 ②:PD 在看板 Rex 那一行看到「修改轮数(PM 原因)低于线 → M7」;没点之前什么都没加', () => {
  const { x } = board(PD);
  assert.equal(x.weak, 60); assert.equal(x.quarter, QTR);
  const s = x.sugs.Rex.find((i) => i.item === 'pmRounds')!;
  assert.deepEqual([s.state, s.score, s.line, s.mods.map((m) => m.id), s.mods[0].passed, s.mods[0].off], ['open', 0, 60, ['M7'], false, false]);
  assert.match(s.mods[0].zh, CJK); assert.ok(s.mods[0].en && !CJK.test(s.mods[0].en));
  assert.deepEqual(x.sugs.Rex.map((i) => [i.item, i.state]), [['pmRounds', 'open'], ['recover', 'open']], '两项短板各一条;没有数据的项(闸门、流程、深圳)不提示');
  assert.ok(x.can.includes('Rex'));
  /* 系统不自动加:计划里没有 M7,模块没开 */
  assert.ok(!modsOn('Rex').includes('M7'));
  assert.equal(planOf(PD, 'Rex')!.cells.filter((c) => c.kind === 'mod').length, 0);
  /* 看板选的是「本月」也一样(建议补训按季度算) */
  const m = board(PD, NOW, { from: `${MONTH}-01`, to: TODAY }).x;
  assert.deepEqual(m.sugs.Rex.map((i) => [i.item, i.state, i.score]), [['pmRounds', 'open', 0], ['recover', 'open', 50]]);
  assert.equal(m.quarter, QTR);
});

test('验收 ②:PD 点「加入计划」→ Rex 的计划下一周多一项 M7(标「来自 KPI」)、M7 开给了他、看板上变成「已加入计划」;再点一次 409', () => {
  const p0 = planOf(PD, 'Rex')!;
  const r = kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Rex', item: 'pmRounds' });
  assert.deepEqual([r.placed, r.plan, r.week, r.passed, r.hint], [[{ id: 'M7', how: 'added' }], PLAN, 2, [], '']);
  const p = planOf(PD, 'Rex')!;
  const cell = p.cells.find((c) => c.kind === 'mod' && c.ref === 'M7')!;
  assert.deepEqual([cell.week, cell.from, cell.done], [p0.week + 1, 'kpi', false], '排在下一周,标「来自 KPI」');
  assert.ok(modsOn('Rex').includes('M7'), '模块库里 M7 在他那里');
  assert.equal(viewOf(d, 'Rex', NOW).exit!.mods.find((m) => m.id === 'M7')!.opened?.by, 'PD');
  assert.match(p.log[0].zh, /把 M7 排进第 2 周（来自 KPI：.*修改轮数（PM 原因）.*低于短板线）/);
  assert.ok(!CJK.test(p.log[0].en), p.log[0].en);
  /* Rex 自己看到的计划也带着这个标记;有一条「计划有改动」 */
  const mine = (bundle(REX as never, NOW) as unknown as { myPlan: { cur: PlanView } }).myPlan.cur;
  assert.equal(mine.cells.find((c) => c.ref === 'M7')!.from, 'kpi');
  const s = sug(PD, 'Rex', 'pmRounds')!;
  assert.deepEqual([s.state, s.by, s.placed, s.week], ['added', 'PD', [{ id: 'M7', how: 'added' }], 2]);
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Rex', item: 'pmRounds' })), 409);
  assert.equal(status(() => kq(PD, { op: 'fixSkip', quarter: QTR, pm: 'Rex', item: 'pmRounds' })), 409);
  assert.equal(count('k98_fix'), 1);
});

test('验收 ③:另一项(修改费回收率)点「这次不加」→ 本季度不再提示;下个季度还低于线,重新提示;PD 可以撤销', () => {
  assert.equal(status(() => kq(FW, { op: 'fixSkip', quarter: QTR, pm: 'Rex', item: 'recover' })), 200);
  const s = sug(PD, 'Rex', 'recover')!;
  assert.deepEqual([s.state, s.by, s.placed], ['skipped', 'FW', []]);
  assert.equal(planOf(PD, 'Rex')!.cells.filter((c) => c.kind === 'mod').length, 1, '没有再加东西');
  /* 回收率对应的也是 M7,但那是「修改轮数」加的;这一条不加 */
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Rex', item: 'recover' })), 409);
  /* 撤销:只有 PD / BD;撤销以后又是「还没定」 */
  assert.equal(status(() => kq(JM, { op: 'fixUndo', quarter: QTR, pm: 'Rex', item: 'recover' })), 403);
  assert.equal(status(() => kq(PD, { op: 'fixUndo', quarter: QTR, pm: 'Rex', item: 'pmRounds' })), 400, '已经加入计划的不能撤销');
  assert.equal(status(() => kq(PD, { op: 'fixUndo', quarter: QTR, pm: 'Rex', item: 'recover' })), 200);
  assert.equal(sug(PD, 'Rex', 'recover')!.state, 'open');
  assert.equal(status(() => kq(PD, { op: 'fixSkip', quarter: QTR, pm: 'Rex', item: 'recover' })), 200);
  /* 下个季度:新项目,回收率还是 50 → 重新提示;上个季度那两条不带过来 */
  proj('Rex', NEXTQ_DAY, [{ causes: ['client'], fee: 'confirmed' }, { causes: ['client'], fee: 'due' }]);
  const next = board(PD, NEXTQ).x;
  assert.equal(next.quarter, QTR2);
  assert.deepEqual(next.sugs.Rex.map((i) => [i.item, i.state, i.score]), [['recover', 'open', 50]], '下个季度重新提示;修改轮数这个季度 100 分,不提示');
  /* 回头看这个季度:还是当时定的 */
  const q = quarterOf(TODAY);
  assert.deepEqual(board(PD, NEXTQ, { from: q.from, to: q.to }).x.sugs.Rex.map((i) => [i.item, i.state]), [['pmRounds', 'added'], ['recover', 'skipped']]);
});

test('验收 ④:Bea 已经过关 M7 → 点「加入计划」不加,出现「这个模块他已经过关,建议在 1 对 1 里具体谈」', () => {
  const s0 = sug(PD, 'Bea', 'pmRounds')!;
  assert.deepEqual([s0.state, s0.mods.map((m) => [m.id, m.passed])], ['open', [['M7', true]]]);
  const n = d.prepare('SELECT COUNT(*) n FROM tr_mod_open').get() as { n: number };
  const r = kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Bea', item: 'pmRounds' });
  assert.deepEqual([r.placed, r.plan, r.week, r.passed], [[{ id: 'M7', how: 'passed' }], null, null, ['M7']]);
  assert.equal(r.hint, '这个模块他已经过关，建议在 1 对 1 里具体谈 / They have already passed this module — talk it through in the 1-on-1 instead');
  assert.deepEqual(d.prepare('SELECT COUNT(*) n FROM tr_mod_open').get(), n, '没有再开模块');
  assert.deepEqual(k98(PD, 'Bea').wait, [], '「待补训」里也没有');
  const s = sug(PD, 'Bea', 'pmRounds')!;
  assert.deepEqual([s.state, s.placed], ['added', [{ id: 'M7', how: 'passed' }]], '这个季度不再提示');
});

test('验收 ⑤:带教人对自己带的人能点(开关开着);本人看得到、接口 403;别的 PM、Sales 403;开关关着时带教人也 403', () => {
  /* 开关关着(出厂):带教人看不到 KPI,也点不了 */
  assert.equal(status(() => kq(JM, { op: 'fixAdd', quarter: QTR, pm: 'Alice', item: 'pmRounds' })), 403);
  assert.equal(status(() => kq(ALICE, { op: 'fixAdd', quarter: QTR, pm: 'Alice', item: 'pmRounds' })), 403);
  assert.equal(prof(JM, 'Alice').kpi, null, '开关关着:带教人的档案里没有 KPI 块');
  act070(d, PD as never, { op: 'switches', switches: { pmOwn: true } }, NOW);
  /* 本人:档案里看得到建议,没有按钮;接口 403 */
  const mine = prof(ALICE).kpi!;
  assert.deepEqual([mine.sugs.map((x) => [x.item, x.state, x.mods.map((m) => m.id)]), mine.sugCan, mine.weak], [[['pmRounds', 'open', ['M7']]], false, 60]);
  for (const op of ['fixAdd', 'fixSkip']) assert.equal(status(() => kq(ALICE, { op, quarter: QTR, pm: 'Alice', item: 'pmRounds' })), 403, op);
  two(msg(() => kq(ALICE, { op: 'fixAdd', quarter: QTR, pm: 'Alice', item: 'pmRounds' })));
  /* 本人的看板(只有自己一行):看得到,没有按钮 */
  const own = board(ALICE).x;
  assert.deepEqual([Object.keys(own.sugs), own.can, own.mods], [['Alice'], [], []]);
  /* 别的 PM(Skye 不带 Alice):看不到她的档案,接口 403;Sales 403 */
  assert.equal(status(() => prof(SKYE, 'Alice')), 403);
  assert.deepEqual(Object.keys(board(SKYE).x.sugs), [], 'Skye 的看板只有自己一行,没有 Alice 的建议');
  for (const u of [SKYE, DAN, CANDY]) assert.equal(status(() => kq(u, { op: 'fixAdd', quarter: QTR, pm: 'Alice', item: 'pmRounds' })), 403, u.name);
  assert.equal(count('k98_fix'), 3, '被拒绝的都没有写库');
  /* 带教人 JM:档案里看得到、能点 */
  const seen = prof(JM, 'Alice').kpi!;
  assert.deepEqual([seen.sugs.map((x) => [x.item, x.state]), seen.sugCan], [[['pmRounds', 'open']], true]);
  const r = kq(JM, { op: 'fixAdd', quarter: QTR, pm: 'Alice', item: 'pmRounds' });
  /* Alice 没有计划 → 开了模块,在「待补训」里 */
  assert.deepEqual([r.placed, r.plan, r.week], [[{ id: 'M7', how: 'queued' }], null, null]);
  assert.ok(modsOn('Alice').includes('M7'));
  assert.deepEqual(k98(JM, 'Alice').wait.map((w) => [w.id, w.from]), [['M7', 'kpi']]);
  assert.deepEqual(myK98(ALICE).wait.map((w) => [w.id, w.from]), [['M7', 'kpi']], 'Alice 自己也看得到');
  assert.equal(prof(ALICE).kpi!.sugs[0].state, 'added');
  /* 之后建计划:自动排的一版里有 M7,标着「来自 KPI」;「待补训」里就没有了 */
  const plan = (run(JM, { op: 'planCreate', user: 'Alice', start: TODAY, weeks: 8, auto: true }).result as { plan: number }).plan;
  const cell = planOf(JM, 'Alice')!.cells.find((c) => c.kind === 'mod' && c.ref === 'M7')!;
  assert.equal(cell.from, 'kpi');
  assert.deepEqual(k98(JM, 'Alice').wait, []);
  assert.ok(plan > 0);
});

test('验收 ⑥:没有短板的人、新人期的人没有建议补训;没有数据的项不提示;参数不对 400', () => {
  const { x } = board(PD);
  assert.equal(x.sugs.Dan, undefined, 'Dan 没有短板');
  assert.equal(x.sugs.Kai, undefined, 'Kai 在新人期');
  assert.equal(prof(PD, 'Kai').kpi!.sugs.length, 0);
  assert.equal(prof(PD, 'Dan').kpi!.sugs.length, 0);
  /* 没有这条建议时直接调接口:400(不低于线 / 新人期 / 那一项没有数据) */
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Dan', item: 'pmRounds' })), 400);
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Kai', item: 'pmRounds' })), 400);
  assert.equal(status(() => kq(PD, { op: 'fixSkip', quarter: QTR, pm: 'Rex', item: 'gate' })), 400, 'Rex 的闸门准时率没有数据');
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: 'x', pm: 'Rex', item: 'gate' })), 400);
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR2, pm: 'Rex', item: 'recover' })), 400, '还没到的季度');
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Rex', item: 'nope' })), 400);
  assert.equal(status(() => kq(PD, { op: 'fixAdd', quarter: QTR, pm: 'Nobody', item: 'pmRounds' })), 400);
  assert.equal(status(() => kq(PD, { op: 'nope' })), 400);
  assert.equal(count('k98_fix'), 4);
});

/* ───────────── KPI 规则:按版本生效 ───────────── */
test('验收 ①(PD 能改,按规则版本生效):新一版把短板线改成 40、「修改费回收率」改成 M5 → 从生效日起按新的;这个季度已经点过的不变', () => {
  const rules = JSON.parse(JSON.stringify(DEFAULT_KPI_RULES));
  rules.quality.weak = 40;
  rules.quality.fixMap = { ...QR.DEFAULT_FIXMAP_098, recover: ['M5'] };
  const v = validateKpiRules(rules);
  assert.ok(v.ok);
  if (!v.ok) return;
  /* 平台挑版本的老规矩:一版都没存过 = 出厂;存过的里面最早那一版兜底。所以先存一版和出厂一样的,再存下个季度生效的那一版 */
  const base = validateKpiRules(JSON.parse(JSON.stringify(DEFAULT_KPI_RULES)));
  assert.ok(base.ok);
  if (base.ok) insertKpiRules(JSON.stringify(base.rules), '', '和出厂一样', 'PD');
  insertKpiRules(JSON.stringify(v.rules), NEXTQ_DAY, '短板线 40', 'PD');
  const vs = kpiRuleVersions();
  assert.equal(vs[vs.length - 1].rules.quality.weak, 40);
  /* 这个季度:还是 60 和 M7 */
  const cur = quarterRows(d, QTR, NOW, ['Rex']).q;
  assert.deepEqual([cur.weak, cur.fixMap.recover], [60, ['M7']]);
  assert.equal(board(PD).x.weak, 60);
  /* 下个季度(新版本已经生效):短板线 40 → Rex 的回收率 50 不再是短板 */
  const next = board(PD, NEXTQ).x;
  assert.equal(next.weak, 40);
  assert.equal(next.sugs.Rex, undefined);
  /* 再加一个更差的项目:回收率 1 / 4 = 25 → 低于 40,建议的模块是新对应表里的 M5 */
  proj('Rex', NEXTQ_DAY, [{ causes: ['client'], fee: 'due' }, { causes: ['client'], fee: 'due' }]);
  const s = board(PD, NEXTQ).x.sugs.Rex.find((i) => i.item === 'recover')!;
  assert.deepEqual([s.score, s.line, s.mods.map((m) => m.id), s.state], [25, 40, ['M5'], 'open']);
  /* 质量分自己没有变:加了两样新规则,算分的结果和出厂规则一样 */
  assert.equal(snap(), BEFORE, '这个季度每个人的质量分、季度分、评估建议、关卡、级别都没变');
});

/* ───────────── 每月改进项 ───────────── */
test('验收 ⑦:PD 记一条本月的改进项并选 M3 → Rex 的档案和计划里出现「改进项」,M3 进了计划(标「来自改进项」)', () => {
  /* 原来的规则没变:PM 不能记;月份、PM 要对;不选模块和以前一样 */
  assert.equal(status(() => kq(JM, { op: 'monthly', month: MONTH, pm: 'Rex', item: 'x', mod: 'M3' })), 403);
  assert.equal(status(() => kq(PD, { op: 'monthly', month: 'bad', pm: 'Rex', item: 'x' })), 400);
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH, pm: 'Candy', item: 'x' })), 400);
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH, pm: 'Rex', item: 'x', mod: 'M99' })), 400, '模块库里没有的模块');
  assert.deepEqual([count('kq_monthly'), count('k98_monthly')], [0, 0], '被拒绝的都没有写库');
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH, pm: 'Dan', item: '周报提前一天发' })), 200);
  assert.deepEqual(d.prepare('SELECT month, pm, item, by FROM kq_monthly').all(), [{ month: MONTH, pm: 'Dan', item: '周报提前一天发', by: 'PD' }]);
  assert.equal(count('k98_monthly'), 0, '不选模块:只有原来那张表多一行');
  /* 选了 M3 */
  const r = kq(PD, { op: 'monthly', month: MONTH, pm: 'Rex', item: '客户改需求当天写进 Change Log', mod: 'M3' });
  assert.deepEqual([r.mod, r.asked, r.hint], [{ id: 'M3', how: 'added', week: 2 }, '', '']);
  assert.ok(modsOn('Rex').includes('M3'));
  const p = planOf(PD, 'Rex')!;
  assert.deepEqual(p.cells.filter((c) => c.kind === 'mod').map((c) => [c.ref, c.week, c.from]), [['M7', 2, 'kpi'], ['M3', 2, 'monthly']]);
  assert.match(p.log[0].zh, /把 M3 排进第 2 周（来自 \d+ 月的改进项）/);
  /* 计划这一块:改进项一行 */
  const imp = k98(PD, 'Rex').improve;
  assert.deepEqual(imp.map((x) => [x.month, x.item, x.mod, x.how, x.result, x.by]), [[MONTH, '客户改需求当天写进 Change Log', 'M3', 'added', '', 'PD']]);
  assert.match(imp[0].modZh, CJK); assert.ok(imp[0].modEn && !CJK.test(imp[0].modEn));
  assert.deepEqual(myK98(REX).improve.map((x) => x.item), ['客户改需求当天写进 Change Log'], 'Rex 自己的计划里也有');
  assert.deepEqual(k98(JM, 'Rex').improve.map((x) => x.month), [MONTH], '带教人也看得到');
  assert.deepEqual(L.improveSpans(p.start, p.weeks, imp.map((x) => x.month))[0].from, 1, '落在这个月的各周上(计划第 1 周在这个月)');
  /* 档案 KPI 块 */
  const k = prof(PD, 'Rex').kpi!;
  assert.deepEqual(k.improve.map((x) => [x.month, x.mod, x.result]), [[MONTH, 'M3', '']]);
  assert.deepEqual(k.monthly, [{ month: MONTH, item: '客户改需求当天写进 Change Log' }], '原来的字段照旧');
  /* 看板 */
  const x = board(PD).x;
  assert.deepEqual(x.improve.Rex.map((i) => [i.month, i.mod]), [[MONTH, 'M3']]);
  assert.ok(x.mods.some((m) => m.id === 'M3') && x.mods.every((m) => m.zh && m.en && !CJK.test(m.en)));
  /* 同一个月改一下文字、模块不变:不重复排;换成已经过关的模块(Bea 的 M7):不加,有提示 */
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH, pm: 'Rex', item: '客户改需求当天写进 Change Log，并抄送 Sales', mod: 'M3' })), 200);
  assert.equal(planOf(PD, 'Rex')!.cells.filter((c) => c.ref === 'M3').length, 1);
  const b = kq(PD, { op: 'monthly', month: MONTH, pm: 'Bea', item: '变更先问清楚再报价', mod: 'M7' });
  assert.deepEqual([b.mod, String(b.hint).split(' / ')[0]], [{ id: 'M7', how: 'passed', week: null }, '这个模块他已经过关，建议在 1 对 1 里具体谈']);
  assert.deepEqual(k98(PD, 'Bea').wait, []);
});

test('验收 ⑦:下个月记新的改进项,先问这个月那条「改善了 / 还没有」;结果留记录,档案里看得到', () => {
  /* 不回答:400,什么都没写 */
  const n = count('kq_monthly');
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH2, pm: 'Rex', item: '报价前先和 FW 对一遍工期' }, NEXTM)), 400);
  two(MSGS[MSGS.length - 1]);
  assert.match(MSGS[MSGS.length - 1], /先选 \d+ 月那条改进项「改善了」还是「还没有」/);
  assert.equal(count('kq_monthly'), n);
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH2, pm: 'Rex', item: '报价前先和 FW 对一遍工期', prev: 'maybe' }, NEXTM)), 400);
  /* 回答「改善了」 */
  const r = kq(PD, { op: 'monthly', month: MONTH2, pm: 'Rex', item: '报价前先和 FW 对一遍工期', prev: 'yes' }, NEXTM);
  assert.equal(r.asked, MONTH);
  const k = prof(PD, 'Rex', NEXTM).kpi!;
  assert.deepEqual(k.improve.map((x) => [x.month, x.result, x.resultBy, x.mod]), [[MONTH2, '', '', ''], [MONTH, 'yes', 'PD', 'M3']]);
  /* 同一个月再改这一条:不用再回答 */
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH2, pm: 'Rex', item: '报价前先和 FW、Sales 对一遍工期' }, NEXTM)), 200);
  /* 单独改结果(点错了):PD / BD;PM 403;没有这条 400 */
  assert.equal(status(() => kq(JM, { op: 'monthlyResult', month: MONTH, pm: 'Rex', result: 'no' }, NEXTM)), 403);
  assert.equal(status(() => kq(PD, { op: 'monthlyResult', month: MONTH, pm: 'Rex', result: 'maybe' }, NEXTM)), 400);
  assert.equal(status(() => kq(PD, { op: 'monthlyResult', month: MONTH3, pm: 'Rex', result: 'no' }, NEXTM)), 400);
  assert.equal(status(() => kq(FW, { op: 'monthlyResult', month: MONTH, pm: 'Rex', result: 'no' }, NEXTM)), 200);
  assert.deepEqual(prof(PD, 'Rex', NEXTM).kpi!.improve.map((x) => [x.month, x.result, x.resultBy]), [[MONTH2, '', ''], [MONTH, 'no', 'FW']]);
  /* 再下个月:问的是 MONTH2 那条;回答「还没有」 */
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH3, pm: 'Rex', item: '第三条', prev: 'no' }, NEXTM2)), 200);
  assert.deepEqual(k98(PD, 'Rex', NEXTM2).improve.map((x) => [x.month, x.result]), [[MONTH3, ''], [MONTH2, 'no'], [MONTH, 'no']]);
  /* 之前没有记过的人(Alice):第一条不用回答 */
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH2, pm: 'Alice', item: '第一条' }, NEXTM)), 200);
  /* 删掉一条(文字留空,原来的规则):多出来的那一行跟着没有;原来的表里那一行按原来的规则删掉 */
  assert.equal(status(() => kq(PD, { op: 'monthly', month: MONTH3, pm: 'Rex', item: '' }, NEXTM2)), 200);
  assert.deepEqual(k98(PD, 'Rex', NEXTM2).improve.map((x) => x.month), [MONTH2, MONTH]);
});

test('改进项谁看得到:计划这一块 —— 本人、带教人、PD / BD;别的 PM 拿不到;KPI 开关关着也在(只是一句话,没有分数)', () => {
  act070(d, PD as never, { op: 'switches', switches: { pmOwn: false } }, NOW);
  assert.deepEqual(myK98(REX).improve.map((x) => x.month), [MONTH2, MONTH]);
  assert.ok(k98(JM, 'Rex').improve.length > 0);
  assert.equal(k98(SKYE, 'Rex'), undefined, 'Skye 不带 Rex:拿不到');
  assert.equal(prof(REX).kpi, null, '开关关着:本人的档案里没有 KPI 块(原来的规则)');
  act070(d, PD as never, { op: 'switches', switches: { pmOwn: true } }, NOW);
});

/* ───────────── 从 KPI 到人 ───────────── */
test('验收 ⑧:看板上点人名能打开谁的成长档案 —— PD:名单里的人;PM(只有自己一行):自己', () => {
  const { b, x } = board(PD);
  const names = b.rows.map((r) => r.name);
  assert.ok(names.includes('Rex') && names.includes('Dan'));
  assert.deepEqual([...x.profiles].sort(), names.filter((n) => ROSTER.includes(n)).sort());
  for (const n of x.profiles) assert.equal(status(() => prof(PD, n)), 200, n);
  assert.deepEqual(board(REX).x.profiles, ['Rex']);
});

/* ───────────── 不变的 ───────────── */
test('验收 ⑨:做完这些,这个季度每个人的质量分、季度分、季度评估建议、关卡状态、级别和之前完全一样;不挡任何关卡', () => {
  assert.equal(snap(), BEFORE);
  /* 开了模块、排了计划的人:关卡状态没有因此变化(上面的快照里有);模块没过关也不影响晋级条件的核对 */
  assert.equal(count('tr_fix'), 0, '没有往 REQ-095 的补训表里写东西');
});

test('验收 ⑩:所有报错中英两套;英文不分男女', () => {
  assert.ok(MSGS.length >= 20, String(MSGS.length));
  for (const m of new Set(MSGS)) { two(m); assert.doesNotMatch(m.split(' / ').pop()!, /\b(he|she|his|her|him)\b/i, m); }
});

test('验收 ⑩:回退在测试库跑一遍 —— 先看(不改),再去掉两张表;kq_monthly、计划里已经排的模块、已经开的模块都还在;重新启动(建表)后又能用', () => {
  const monthly = JSON.stringify(d.prepare('SELECT * FROM kq_monthly ORDER BY month, pm').all());
  const items = JSON.stringify(d.prepare('SELECT * FROM tr_plan_item ORDER BY id').all());
  const opens = JSON.stringify(d.prepare('SELECT * FROM tr_mod_open ORDER BY user, mod').all());
  const dry = ST.rollback098(d, false);
  assert.deepEqual([dry.counts.k98_fix, dry.counts.k98_monthly > 0, ST.has098(d)], [4, true, true], '只看不改');
  assert.ok(dry.planItems.some((x) => x.pm === 'Rex' && x.mod === 'M7' && x.week === 2) && dry.planItems.some((x) => x.pm === 'Alice' && x.mod === 'M7'));
  ST.rollback098(d, true);
  assert.equal(ST.has098(d), false);
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM kq_monthly ORDER BY month, pm').all()), monthly, 'kq_monthly 原样');
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM tr_plan_item ORDER BY id').all()), items, '计划里排的模块还在');
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM tr_mod_open ORDER BY user, mod').all()), opens, '开的模块还在');
  /* 没有这两张表时(比如旧库、或者回退到一半):读的地方不报错,只是没有标记、没有点过的记录 */
  assert.equal(planOf(PD, 'Rex')!.cells.find((c) => c.ref === 'M7')!.from, undefined);
  assert.deepEqual(k98(PD, 'Rex').improve.map((x) => [x.month, x.mod, x.result]), [[MONTH2, '', ''], [MONTH, '', '']], '改进项的文字还在,模块和「改善了没有」没有了');
  assert.equal(snap(), BEFORE, '质量分、关卡、级别照旧');
  /* 再升级(启动时建表):又能用 */
  ST.ensure098(d);
  assert.equal(sug(PD, 'Rex', 'pmRounds')!.state, 'open');
  assert.equal(status(() => kq(PD, { op: 'fixSkip', quarter: QTR, pm: 'Rex', item: 'pmRounds' })), 200);
});
