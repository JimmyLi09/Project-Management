/* REQ-070 · KPI 看板:质量分按原因计算、项目结束评分卡。
   这里测纯计算和项目动作(阶段时间、E1 / E4 / E5「已发」勾选);接口权限(403)在 req070server.test.ts。
   验收:5 个权重加起来必须是 100、改权重后质量分重算;一个项目 2 个组的组长评分取平均进质量分;
        一轮修改去掉「PM 交代有误」→ 这个 PM 的质量分上升。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-070-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const { DEFAULT_KPI_RULES, DEFAULT_BANDS, validateKpiRules } = await import('../kpi.ts');
const { DEFAULT_MEETING_RULES, planSessions, gateRowIdx } = await import('../meetings.ts');
const { DEFAULT_REV_RULES } = await import('../revisions.ts');
const { DEFAULT_QUALITY, Q_KEYS, pmRoundsScore, qWeightSum, validateQuality } = await import('../qualityRules.ts');
const Q = await import('../quality.ts');
const { causeCount, computeQuality, firstPass, firstPassMonths, gateItems, plusWorkingDays, processItems, projectSz, promoCheck, suggestReview, weigh } = Q;
const { applyAction } = await import('../../server/actions.ts');
const { freshSchedule, trimPackage } = await import('../../server/fragments.ts');
const { ACTION_MODULE } = await import('../permTable.ts');
const { LOG_MSG } = await import('../logmsg.ts');
type Project = import('../types.ts').Project;
type Revision = import('../revisions.ts').Revision;
type QualityRules = import('../qualityRules.ts').QualityRules;

const PD = { name: 'PD', role: 'director' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const JASON = { name: 'Jason', role: 'pm' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const at = (day: string, h = 10) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`).getTime();
const err = (n: string, re?: RegExp) => (e: Error) => e.constructor.name === n && (!re || re.test(e.message));
const QTR = { from: '2026-10-01', to: '2026-12-31' };
const SINCE64 = at('2026-11-01'), SINCE70 = '2026-11-15';
let seq = 0;
/* 效果图:3 个阶段各 2 周 —— 12-01 → 12-14 / 12-15 → 12-28 / 12-29 → 01-11;M1、M2 卡阶段 1,M3 卡阶段 3 */
function proj(o: { owners?: string[]; start?: string; created?: number; svc?: string } = {}): Project {
  const p = newProject({ name: `K${++seq}`, client: 'C', services: [o.svc || 'cgi'], start: o.start || '2026-12-01', owners: o.owners || ['Ken'] } as never);
  p.created = o.created ?? at('2026-11-20');
  return p;
}
const pk0 = (p: Project) => p.packages[0];
const stage = (p: Project, i: number) => pk0(p).schedule.filter((r) => !r.kind && !r.custom)[i];
/* 原计划 = 现在的排期 */
function lock(p: Project) {
  const cal = pk0(p).calendar!;
  pk0(p).plan0 = { at: at('2026-12-01'), by: 'Ken', kind: 'start', delivery: cal.boundaries[cal.boundaries.length - 1],
    stages: cal.stages.map((s, i) => ({ id: s.id, name: s.name, s: i === 0 ? cal.boundaries[0] : '', e: cal.boundaries[i + 1] })) };
}
const done = (p: Project, i: number, day: string) => { const r = stage(p, i); r.status = 'done'; r.startAt = at(day, 9); r.doneAt = at(day); };
let rid = 0;
function round(p: Project, o: Partial<Revision> & { date: string }): Revision {
  const causes = o.causes || ['client'];
  const r = { id: `r${++rid}`, v: 2, src: causes.some((c) => c === 'client' || c === 'design') ? 'client' : 'internal', note: 'x', by: 'Ken', at: at(o.date), status: 'collecting', causes, ...o } as Revision;
  pk0(p).revisions = [...(pk0(p).revisions || []), r];
  return r;
}
const ctx = (today: string, q: Partial<QualityRules> = {}) => ({ meetingRules: DEFAULT_MEETING_RULES, since064: SINCE64, since070: SINCE70, rev: DEFAULT_REV_RULES, q: { ...DEFAULT_QUALITY, ...q }, today });
const quality = (projects: Project[], o: { today?: string; cards?: { project: string; grp: string; s: number[]; at: number }[]; q?: Partial<QualityRules>; novice?: string[]; users?: { name: string; role: string }[] } = {}) =>
  computeQuality({ projects, users: o.users || [KEN], period: QTR, cards: o.cards || [], novice: new Set(o.novice || []), ...ctx(o.today || '2026-12-31', o.q) });
function held(p: Project, kind: string, date: string) {
  const s = planSessions(p, DEFAULT_MEETING_RULES).find((x) => x.kind === kind)!;
  const m = { id: `m${++rid}`, kind, pkgs: s.pkgs.map((x) => x.pk.id!), ticks: [], own: [], done: { at: at(date), by: 'Ken', date, note: 'n', zh: s.zh, en: s.en, whoZh: '', whoEn: '', outZh: '', outEn: '', agenda: [] } };
  p.meetings = [...(p.meetings || []), m];
  return m;
}

/* ---------- 规则 ---------- */

test('验收:质量分 5 个指标的权重加起来必须是 100;出厂 30 / 15 / 20 / 15 / 20', () => {
  assert.deepEqual(DEFAULT_QUALITY.weights, { gate: 30, pmRounds: 15, recover: 20, process: 15, sz: 20 });
  assert.equal(qWeightSum(DEFAULT_QUALITY.weights), 100);
  const bad = (w: Record<string, number>) => { const v = validateQuality({ ...DEFAULT_QUALITY, weights: w }); return v.ok ? '' : v.error; };
  assert.match(bad({ gate: 30, pmRounds: 15, recover: 20, process: 15, sz: 19 }), /必须是 100%（现在是 99%）/);
  assert.match(bad({ gate: 40, pmRounds: 15, recover: 20, process: 15, sz: 20 }), /现在是 110%/);
  assert.match(bad({ gate: -5, pmRounds: 15, recover: 20, process: 15, sz: 55 }), /0 – 100/);
  assert.equal(bad({ gate: 50, pmRounds: 0, recover: 20, process: 10, sz: 20 }), '');
  assert.equal(bad({ gate: 33.3, pmRounds: 16.7, recover: 20, process: 10, sz: 20 }), '');
  /* 存 KPI 规则时一起校验(接口 400) */
  const v = validateKpiRules({ ...DEFAULT_KPI_RULES, quality: { ...DEFAULT_QUALITY, weights: { ...DEFAULT_QUALITY.weights, sz: 30 } } });
  assert.ok(!v.ok && /必须是 100%/.test(v.error));
  /* 老的规则版本里没有这一块 → 出厂值;原来的东西不变 */
  const { quality: _q, ...old } = DEFAULT_KPI_RULES;
  const o = validateKpiRules(old);
  assert.ok(o.ok && JSON.stringify(o.rules.quality) === JSON.stringify(DEFAULT_QUALITY) && JSON.stringify(o.rules.sets) === JSON.stringify(DEFAULT_KPI_RULES.sets));
});

test('规则里的几条线:0 分线要大于满分线、关注线低于晋级线、季度数和邮件期限的范围', () => {
  const bad = (o: Partial<QualityRules>) => { const v = validateQuality({ ...DEFAULT_QUALITY, ...o }); return v.ok ? '' : v.error; };
  assert.match(bad({ pmFull: 1, pmZero: 1 }), /0 分线要大于满分线/);
  assert.match(bad({ watch: 80 }), /关注线要低于晋级线/);
  assert.match(bad({ quarters: 0 }), /1 – 8/);
  assert.match(bad({ e1Days: 31 }), /0 – 30/);
  assert.match(bad({ e5Days: 1.5 }), /0 – 30/);
  assert.equal(bad({ pmFull: 0, pmZero: 2, line: 80, watch: 65, quarters: 3, e1Days: 0, e5Days: 3 }), '');
});

test('修改轮数(PM 原因)换算:≤ 0.2 轮 100 分,≥ 1.2 轮 0 分,中间按比例;两个数可改', () => {
  assert.equal(pmRoundsScore(null, DEFAULT_QUALITY), null);
  assert.deepEqual([0, 0.2, 0.7, 0.75, 1.2, 3].map((x) => pmRoundsScore(x, DEFAULT_QUALITY)), [100, 100, 50, 45, 0, 0]);
  assert.equal(pmRoundsScore(1, { pmFull: 0, pmZero: 2 }), 50);
});

test('质量分 = 各项分 × 权重(原型里 Ken 的例子 = 69);没有数据的一项不计,权重按比例分给其余几项', () => {
  /* 闸门 85、PM 原因 6 轮 ÷ 8 个项目 = 0.75 → 45 分、回收率 50、流程执行 80、组长评分 3.8 / 5 → 76 */
  const w = weigh({ gate: 85, pmRounds: pmRoundsScore(6 / 8, DEFAULT_QUALITY), recover: 50, process: 80, sz: Math.round((3.8 / 5) * 100) }, DEFAULT_QUALITY.weights);
  assert.equal(w.total, 69);
  assert.deepEqual(w.parts.map((p) => [p.key, p.score, p.weight, p.pts]), [['gate', 85, 30, 25.5], ['pmRounds', 45, 15, 6.8], ['recover', 50, 20, 10], ['process', 80, 15, 12], ['sz', 76, 20, 15.2]]);
  /* 没有应收费的轮、组长评分还没填 → 只按另外 3 项(30 / 15 / 15)重新分 */
  const m = weigh({ gate: 80, pmRounds: 100, recover: null, process: 60, sz: null }, DEFAULT_QUALITY.weights);
  assert.equal(m.total, Math.round((80 * 30 + 100 * 15 + 60 * 15) / 60));
  assert.deepEqual(m.parts.map((p) => p.used), [50, 25, 0, 25, 0]);
  assert.equal(weigh({ gate: null, pmRounds: null, recover: null, process: null, sz: null }, DEFAULT_QUALITY.weights).total, null);
  /* 验收:改权重后质量分重算 */
  const sc = { gate: 100, pmRounds: 0, recover: 100, process: 100, sz: 100 };
  assert.equal(weigh(sc, DEFAULT_QUALITY.weights).total, 85);
  assert.equal(weigh(sc, { gate: 20, pmRounds: 40, recover: 20, process: 10, sz: 10 }).total, 60);
});

/* ---------- 闸门准时率 ---------- */

test('闸门准时率:确认节点按时完成的比例;没标冻结点的业务每个阶段都算,标了的只算标了的', () => {
  const p = proj(); lock(p);
  done(p, 0, '2026-12-14');          // 当天完成 = 按时
  done(p, 1, '2026-12-30');          // 晚 2 天
  let g = gateItems(p, '2026-12-31');
  assert.deepEqual(g.map((x) => [x.due, x.done, x.hit]), [['2026-12-14', '2026-12-14', true], ['2026-12-28', '2026-12-30', false]]);
  /* 第 3 个阶段还没做完:没到期不算,过了应完成日算没按时(算在应完成日那天) */
  assert.equal(gateItems(p, '2027-01-11').length, 2);
  g = gateItems(p, '2027-01-12');
  assert.deepEqual([g.length, g[2].hit, g[2].day, g[2].done], [3, false, '2027-01-11', '']);
  /* 标了冻结点:只算那一个 */
  stage(p, 1).freeze = true;
  assert.deepEqual(gateItems(p, '2027-01-12').map((x) => x.stage), [stage(p, 1).task]);
  /* 没有原计划的业务(上线前就在做、没人动过)、做完但没记下哪天做完的(上线前做完的):不算 */
  const old = proj(); done(old, 0, '2026-12-20');
  assert.equal(gateItems(old, '2027-01-30').length, 0);
  const o2 = proj(); lock(o2); stage(o2, 0).status = 'done';
  assert.equal(gateItems(o2, '2026-12-20').length, 0);
});

test('闸门准时率:客户设计变更、资料逾期造成的延期不算;只有内部原因的延期算在 PM 头上', () => {
  const mk = (reason: 'client' | 'material' | 'internal', date = '2026-12-20') => {
    const p = proj(); lock(p);
    p.delays = [{ id: 'd1', at: at(date), by: 'Ken', date, reason, days: 3, pkg: pk0(p).id, what: 'x', how: 'manual' } as never];
    done(p, 0, '2026-12-14'); done(p, 1, '2026-12-31');        // 第 2 个阶段原计划 12-28,晚了 3 天
    return gateItems(p, '2026-12-31')[1];
  };
  assert.deepEqual([mk('client').hit, mk('client').due, mk('client').excused], [true, '2026-12-31', 3]);
  assert.equal(mk('material').hit, true);
  assert.deepEqual([mk('internal').hit, mk('internal').due], [false, '2026-12-28']);
  /* 做完之后才记的延期不能倒回去算;作废的延期记录不算 */
  assert.equal(mk('client', '2027-01-02').hit, false);
  const p = proj(); lock(p);
  p.delays = [{ id: 'd1', at: at('2026-12-20'), by: 'Ken', date: '2026-12-20', reason: 'client', days: 3, pkg: pk0(p).id, what: 'x', how: 'manual', void: { at: 1, by: 'PD', why: 'x' } } as never];
  done(p, 0, '2026-12-14'); done(p, 1, '2026-12-31');
  assert.equal(gateItems(p, '2026-12-31')[1].hit, false);
});

test('闸门准时率:上线日之前就该完成的确认节点不算(那时候没有延期记录,分不出原因);上线日当天及之后到期的照算', () => {
  /* 10-19 开工:阶段 1 应完成 11-01(上线日 11-15 之前)、阶段 2 应完成 11-15(上线日当天)、阶段 3 应完成 11-29 */
  const p = proj({ start: '2026-10-19' }); lock(p);
  done(p, 0, '2026-11-20');          // 上线后才做完,晚了 —— 但它上线前就到期了,不算
  done(p, 1, '2026-11-20');          // 上线日当天到期,晚 5 天 —— 算
  const due = gateItems(p, '2026-11-25').map((g) => g.due);
  assert.deepEqual(due, ['2026-11-01', '2026-11-15']);
  const r = quality([p], { today: '2026-11-25' })[0];
  assert.deepEqual([r.gate.all, r.gate.hit, r.gate.items.map((g) => g.due)], [1, 0, ['2026-11-15']]);
  /* 还没上线(没有上线日)时不筛 */
  const r0 = computeQuality({ projects: [p], users: [KEN], period: QTR, cards: [], novice: new Set(), ...ctx('2026-11-25'), since070: '' })[0];
  assert.equal(r0.gate.all, 2);
});

/* ---------- 流程执行 ---------- */

test('流程执行 · 交接会议:卡的阶段开始前记录了 = 按时;破例开工 = 没按时(补记也不算);M1 要在交接后 2 个工作日内', () => {
  const p = proj({ created: at('2026-11-23') });           // 11-23 周一接单 → M1 最晚 11-25
  held(p, 'M1', '2026-11-25'); held(p, 'M2', '2026-11-27');
  let items = processItems(p, ctx('2026-12-31')).filter((x) => x.kind === 'meeting');
  assert.deepEqual(items.map((x) => [x.zh.slice(0, 2), x.hit, x.day]), [['M1', true, '2026-11-25'], ['M2', true, '2026-11-27']]);
  /* M1 晚了一天 */
  const late = proj({ created: at('2026-11-23') }); held(late, 'M1', '2026-11-26');
  assert.deepEqual(processItems(late, ctx('2026-12-31')).filter((x) => x.kind === 'meeting').map((x) => [x.hit, x.due]), [[false, '2026-11-25']]);
  /* 规则里 M1 的天数改了,跟着变 */
  const c5 = { ...ctx('2026-12-31'), meetingRules: { ...DEFAULT_MEETING_RULES, m1Days: 5 } };
  assert.equal(processItems(late, c5).find((x) => x.kind === 'meeting')!.hit, true);
  /* M3 没开就破例开工:算一条没按时(算在破例那天);之后补记了会议也还是没按时 */
  pk0(p).gateOverrides = [{ gate: 'm3', reason: '客户催', by: 'PD', at: at('2026-12-29') }];
  items = processItems(p, ctx('2026-12-31')).filter((x) => x.kind === 'meeting');
  assert.deepEqual(items.map((x) => [x.zh.slice(0, 2), x.hit]), [['M1', true], ['M2', true], ['M3', false]]);
  held(p, 'M3', '2026-12-30');
  assert.equal(processItems(p, ctx('2026-12-31')).filter((x) => x.kind === 'meeting')[2].hit, false);
  /* 还没开、也没破例的会议:不算(阶段开始时系统会拦) */
  assert.equal(processItems(proj(), ctx('2026-12-31')).length, 0);
  /* 上线前建的老项目不强制补会议 → 不计入 */
  const old = proj({ created: at('2026-10-01') }); held(old, 'M1', '2026-10-20');
  assert.equal(processItems(old, ctx('2026-12-31')).length, 0);
});

test('流程执行 · E1 / E4 / E5「已发」勾选:期限内勾了 = 按时;过期没勾 = 没按时;只算上线日之后的', () => {
  /* E1:M1 开完后 2 个工作日内(M1 11-25 周三 → 11-27 周五) */
  const mk = (tickDay?: string) => { const p = proj({ created: at('2026-11-23') }); const m = held(p, 'M1', '2026-11-25') as { e1?: unknown }; if (tickDay) m.e1 = { at: at(tickDay), by: 'Ken' }; return p; };
  const e1 = (p: Project, today: string, q = {}) => processItems(p, ctx(today, q)).filter((x) => x.kind === 'E1').map((x) => [x.hit, x.day, x.due]);
  assert.deepEqual(e1(mk('2026-11-27'), '2026-12-31'), [[true, '2026-11-27', '2026-11-27']]);
  assert.deepEqual(e1(mk('2026-11-30'), '2026-12-31'), [[false, '2026-11-30', '2026-11-27']]);
  assert.deepEqual(e1(mk(), '2026-11-27'), []);                                   // 还没到期,不算
  assert.deepEqual(e1(mk(), '2026-11-28'), [[false, '2026-11-27', '2026-11-27']]); // 过期没勾
  assert.deepEqual(e1(mk('2026-11-30'), '2026-12-31', { e1Days: 3 }), [[true, '2026-11-30', '2026-11-30']]);   // 期限可改
  /* M1 是上线日(11-15)之前开的:那时候还没有勾选,不算 */
  const before = proj({ created: at('2026-11-05') }); held(before, 'M1', '2026-11-06');
  assert.deepEqual(e1(before, '2026-12-31'), []);
  /* E4:卡 M3 的那个阶段(效果图 = 第 3 个阶段)开始之前(或当天)勾 */
  const p4 = proj(); const gi = gateRowIdx(pk0(p4), 'm3', DEFAULT_MEETING_RULES);
  const e4 = (today = '2026-12-31') => processItems(p4, ctx(today)).filter((x) => x.kind === 'E4').map((x) => [x.hit, x.day]);
  assert.deepEqual(e4(), []);                                                     // 阶段还没开始
  pk0(p4).schedule[gi].status = 'wip'; pk0(p4).schedule[gi].startAt = at('2026-12-29');
  assert.deepEqual(e4('2026-12-29'), []);                                         // 当天还可以勾
  assert.deepEqual(e4('2026-12-30'), [[false, '2026-12-29']]);
  pk0(p4).e4 = { at: at('2026-12-28'), by: 'Ken' };
  assert.deepEqual(e4(), [[true, '2026-12-28']]);
  pk0(p4).e4 = { at: at('2026-12-30'), by: 'Ken' };
  assert.deepEqual(e4(), [[false, '2026-12-30']]);
  /* 没有 M3 阶段的业务(实体模型以外的通用模板)不用发 E4 */
  const pm = proj({ svc: 'drone' }); pm.packages[0].schedule[1].startAt = at('2026-12-10');
  assert.equal(processItems(pm, ctx('2026-12-31')).filter((x) => x.kind === 'E4').length, 0);
  /* E5:第 3 轮(客户原因的第 3 轮)开始后 1 个工作日内 */
  const p5 = proj();
  round(p5, { date: '2026-12-01' }); round(p5, { date: '2026-12-03', causes: ['pm'] }); round(p5, { date: '2026-12-05' });
  const r3 = round(p5, { date: '2026-12-10' });                                   // 第 3 个客户轮(中间那条是内部的,不计轮次)
  const e5 = (today = '2026-12-31') => processItems(p5, ctx(today)).filter((x) => x.kind === 'E5').map((x) => [x.zh, x.hit, x.due]);
  assert.deepEqual(e5('2026-12-11'), []);
  assert.deepEqual(e5(), [['E5 · 第 3 轮', false, '2026-12-11']]);
  r3.e5 = { at: at('2026-12-11'), by: 'Ken' };
  assert.deepEqual(e5(), [['E5 · 第 3 轮', true, '2026-12-11']]);
});

test('流程执行 · B(意见截止那天发客户确认)和 DC(收到新版资料当天选处理方式)', () => {
  const p = proj();
  round(p, { date: '2026-12-01', dueDate: '2026-12-03', status: 'sent', sentAt: at('2026-12-03', 16) });
  round(p, { date: '2026-12-05', dueDate: '2026-12-08', status: 'sent', sentAt: at('2026-12-09') });
  round(p, { date: '2026-12-10', dueDate: '2026-12-12' });                        // 还在收集
  const b = (today: string) => processItems(p, ctx(today)).filter((x) => x.kind === 'B').map((x) => [x.zh, x.hit, x.day]);
  assert.deepEqual(b('2026-12-12'), [['B · 第 1 轮', true, '2026-12-03'], ['B · 第 2 轮', false, '2026-12-09']]);
  assert.deepEqual(b('2026-12-13')[2], ['B · 第 3 轮', false, '2026-12-12']);     // 过了截止那天还没发
  const d = proj();
  d.matChanges = [
    { id: 'c1', item: 'i', rc: 'r1', ver: 2, zh: '景观平面', en: 'Landscape plan', date: '2026-12-10', at: at('2026-12-10'), by: 'Ken', done: { at: at('2026-12-10', 17), by: 'Ken', how: 'keep', pkg: '', stage: '', stageZh: '', stageEn: '', days: 0 } },
    { id: 'c2', item: 'i', rc: 'r2', ver: 3, zh: '景观平面', en: 'Landscape plan', date: '2026-12-15', at: at('2026-12-15'), by: 'Ken', done: { at: at('2026-12-17'), by: 'Ken', how: 'keep', pkg: '', stage: '', stageZh: '', stageEn: '', days: 0 } },
    { id: 'c3', item: 'i', rc: 'r3', ver: 4, zh: '景观平面', en: 'Landscape plan', date: '2026-12-20', at: at('2026-12-20'), by: 'Ken' },
  ] as never;
  const dc = (today: string) => processItems(d, ctx(today)).filter((x) => x.kind === 'DC').map((x) => [x.zh, x.hit]);
  assert.deepEqual(dc('2026-12-20'), [['DC · 景观平面 v2', true], ['DC · 景观平面 v3', false]]);
  assert.deepEqual(dc('2026-12-21')[2], ['DC · 景观平面 v4', false]);
});

/* ---------- 一个人的质量分 ---------- */

test('修改轮数按原因:客户 / PM / 制作 各几轮;没有原因标记的老记录不计入', () => {
  const p = proj(), p2 = proj();
  round(p, { date: '2026-12-01', causes: ['client'] });
  round(p, { date: '2026-12-05', causes: ['design', 'pm'] });                     // 一轮选了两种原因,各算一次
  round(p, { date: '2026-12-09', causes: ['prod'] });
  round(p, { date: '2026-09-09', causes: ['pm'] });                               // 不在本期
  pk0(p2).revisions = [{ id: 'old', src: 'client', date: '2026-12-02', note: '老记录', by: 'Ken', at: 1, fee: 'free' } as Revision];
  assert.deepEqual(causeCount([p, p2], QTR), { client: 2, pm: 1, prod: 1, projects: 1 });
  const row = quality([p, p2])[0];
  assert.deepEqual([row.rounds.pm, row.rounds.projects, row.rounds.avg, row.scores.pmRounds], [1, 1, 1, 20]);
});

test('验收:一轮修改的原因去掉「PM 交代有误」→ 这个 PM 的质量分上升', () => {
  const p = proj(); lock(p); done(p, 0, '2026-12-14');
  const r = round(p, { date: '2026-12-05', causes: ['client', 'pm'] });
  round(p, { date: '2026-12-09', causes: ['client'] });
  const before = quality([p], { today: '2026-12-20' })[0];
  assert.deepEqual([before.scores.gate, before.rounds.avg, before.scores.pmRounds], [100, 1, 20]);
  r.causes = ['client'];
  const after = quality([p], { today: '2026-12-20' })[0];
  assert.deepEqual([after.rounds.pm, after.scores.pmRounds], [0, 100]);
  assert.ok(after.total! > before.total!, `${before.total} → ${after.total}`);
  assert.deepEqual([before.total, after.total], [Math.round((100 * 30 + 20 * 15) / 45), 100]);
});

test('验收:一个项目填了 2 个组的组长评分 → 取平均进质量分;几个项目再取平均', () => {
  const p = proj(), p2 = proj();
  const c = (project: string, grp: string, s: number[], day = '2026-12-20') => ({ project, grp, s, at: at(day) });
  assert.equal(projectSz([c(p.id, 'model', [5, 4, 3]), c(p.id, 'render', [3, 3, 3])]), 3.5);   // (4 + 3) ÷ 2
  let row = quality([p, p2], { cards: [c(p.id, 'model', [5, 4, 3]), c(p.id, 'render', [3, 3, 3])] })[0];
  assert.deepEqual([row.sz.avg, row.sz.projects, row.sz.cards, row.scores.sz, row.total], [3.5, 1, 2, 70, 70]);
  row = quality([p, p2], { cards: [c(p.id, 'model', [5, 4, 3]), c(p.id, 'render', [3, 3, 3]), c(p2.id, 'anim', [5, 5, 5])] })[0];
  assert.deepEqual([row.sz.avg, row.sz.projects, row.scores.sz], [4.25, 2, 85]);
  /* 评分卡不在本期的不算;别人项目的不算 */
  const other = proj({ owners: ['Jason'] });
  row = quality([p, other], { cards: [c(p.id, 'model', [4, 4, 4], '2026-09-01'), c(other.id, 'model', [1, 1, 1])] })[0];
  assert.deepEqual([row.sz.avg, row.scores.sz, row.total], [null, null, null]);
});

test('一个人的质量分:5 项合起来;修改费回收率沿用 REQ-063;新人期不算;手动归档的项目、售前记录不算', () => {
  const p = proj({ created: at('2026-11-23') }); lock(p);
  done(p, 0, '2026-12-14'); done(p, 1, '2026-12-30');                             // 闸门 1 / 2 = 50
  held(p, 'M1', '2026-11-25'); held(p, 'M2', '2026-11-27');                       // 会议 2 / 2;E1 过期没勾 0 / 1 → 流程执行 2 / 3 = 67
  round(p, { date: '2026-12-01', causes: ['client'], fee: 'confirmed' });
  round(p, { date: '2026-12-05', causes: ['client'], fee: 'due' });               // 回收率 1 / 2 = 50
  const cards = [{ project: p.id, grp: 'model', s: [4, 4, 4], at: at('2026-12-20') }];   // 组长 4 / 5 = 80
  const row = quality([p], { cards })[0];
  assert.deepEqual(row.scores, { gate: 50, pmRounds: 100, recover: 50, process: 67, sz: 80 });
  assert.equal(row.total, Math.round(50 * 0.3 + 100 * 0.15 + 50 * 0.2 + 67 * 0.15 + 80 * 0.2));
  assert.deepEqual([row.process.by.meeting, row.process.by.E1], [{ hit: 2, all: 2 }, { hit: 0, all: 1 }]);
  assert.ok(row.has && !row.novice);
  /* 新人期:各项照样显示,质量分不算 */
  const nv = quality([p], { cards, novice: ['Ken'] })[0];
  assert.deepEqual([nv.novice, nv.total, nv.scores.gate], [true, null, 50]);
  /* 别人看不到这个项目的数;没有项目的人 has = false */
  const j = quality([p], { cards, users: [JASON] })[0];
  assert.deepEqual([j.has, j.total, j.gate.all], [false, null, 0]);
  /* 手动归档 / 售前记录不算;开 Invoice 自动归档的照算 */
  p.archived = true; p.archiveReason = 'manual';
  assert.equal(quality([p], { cards })[0].has, false);
  p.archiveReason = 'invoiced';
  assert.equal(quality([p], { cards })[0].total, row.total);
});

/* ---------- 晋级三条件、季度评估、制作一次通过率 ---------- */

test('晋级三条件:积分连续 2 个季度达到上一级区间的下限 + 质量分 ≥ 75 + 能力矩阵达标;三项都满足才提示', () => {
  const base = { level: 'coord', bands: DEFAULT_BANDS, q: DEFAULT_QUALITY, quarterPts: [{ label: '2026 Q3', points: 64 }, { label: '2026 Q2', points: 60 }], quality: 75, matrix: true };
  let c = promoCheck(base);
  assert.deepEqual([c.points, c.quality, c.matrix, c.all, c.next, c.need], [true, true, true, true, 'pm', 60]);
  c = promoCheck({ ...base, quarterPts: [{ label: 'Q3', points: 64 }, { label: 'Q2', points: 59 }] });
  assert.deepEqual([c.points, c.all], [false, false]);
  assert.equal(promoCheck({ ...base, quarterPts: [{ label: 'Q3', points: 90 }] }).points, false);   // 只有 1 个季度
  assert.deepEqual([promoCheck({ ...base, quality: 74 }).quality, promoCheck({ ...base, quality: 74 }).all], [false, false]);
  assert.deepEqual([promoCheck({ ...base, quality: null }).quality, promoCheck({ ...base, matrix: false }).all, promoCheck({ ...base, matrix: null }).all], [null, false, false]);
  /* PM → Senior 要 90;晋级线、季度数可改 */
  assert.equal(promoCheck({ ...base, level: 'pm' }).need, 90);
  assert.equal(promoCheck({ ...base, level: 'pm' }).points, false);
  assert.equal(promoCheck({ ...base, quality: 78, q: { line: 80, quarters: 1 } }).quality, false);
  /* Senior → PM Director 不设区间、没设级别:① 看不了,不提示 */
  assert.deepEqual([promoCheck({ ...base, level: 'senior' }).points, promoCheck({ ...base, level: 'senior' }).all, promoCheck({ ...base, level: '' }).next, promoCheck({ ...base, level: 'director' }).all], [null, false, null, false]);
});

test('季度评估的建议:正常 / 关注 / 需改进 / 提名晋级(结果由 PD / BD 手动选)', () => {
  const s = (quality: number | null, prevQuality: number | null, band: 'below' | 'in' | 'above', promoAll = false) => suggestReview({ quality, prevQuality, band, promoAll, q: DEFAULT_QUALITY });
  assert.equal(s(80, null, 'in'), 'ok');
  assert.equal(s(75, 50, 'above'), 'ok');
  assert.equal(s(74, null, 'in'), 'watch');
  assert.equal(s(60, 80, 'in'), 'watch');
  assert.equal(s(90, 90, 'below'), 'watch');             // 积分低于区间
  assert.equal(s(55, 70, 'in'), 'watch');                // 第一次低于 60:先关注
  assert.equal(s(55, 59, 'in'), 'improve');              // 连续 2 个季度 < 60
  assert.equal(s(80, 80, 'in', true), 'promote');
  assert.equal(s(null, 50, 'in'), null);
});

test('制作一次通过率 = 内部查出错误数为 0 的出图次数 ÷ 出图总次数,按月汇总', () => {
  const p = proj(), q = proj({ owners: ['Jason'] });
  round(p, { date: '2026-12-01', status: 'delivered', outAt: at('2026-12-03'), errors: 0 });
  round(p, { date: '2026-12-05', status: 'delivered', outAt: at('2026-12-08'), errors: 2 });
  round(q, { date: '2026-11-20', status: 'delivered', outAt: at('2026-11-25'), errors: 0 });
  round(q, { date: '2026-12-10', status: 'confirmed' });                          // 还没出图
  assert.deepEqual(firstPass([p, q], '2026-12-01', '2026-12-31'), { outs: 2, clean: 1, pct: 50 });
  assert.deepEqual(firstPass([p, q], '2026-10-01', '2026-12-31'), { outs: 3, clean: 2, pct: 67 });
  assert.deepEqual(firstPass([p, q], '2026-09-01', '2026-09-30'), { outs: 0, clean: 0, pct: null });
  assert.deepEqual(firstPassMonths([p, q], '2026-12-15', 3).map((m) => [m.month, m.pct]), [['2026-12', 50], ['2026-11', 100], ['2026-10', null]]);
  assert.equal(firstPassMonths([p], '2027-01-15', 2)[1].month, '2026-12');
});

test('工作日:plusWorkingDays 跳过周末', () => {
  assert.equal(plusWorkingDays('2026-11-25', 2), '2026-11-27');
  assert.equal(plusWorkingDays('2026-11-27', 1), '2026-11-30');
  assert.equal(plusWorkingDays('2026-11-27', 0), '2026-11-27');
});

/* ---------- 项目动作 ---------- */

test('阶段状态变了:记下第一次开始、做完的时间;改回去就清掉;复制排期时不带过去', () => {
  const p = proj();
  const idx = pk0(p).schedule.indexOf(stage(p, 0));
  applyAction(KEN, p, { type: 'setRowStatus', pkg: 0, idx, status: 'wip' });
  const r = stage(p, 0);
  assert.ok(r.startAt && !r.doneAt);
  const started = r.startAt;
  applyAction(KEN, p, { type: 'setRowStatus', pkg: 0, idx, status: 'done' });
  assert.ok(r.doneAt && r.startAt === started, '开始时间不变,多了做完的时间');
  applyAction(KEN, p, { type: 'setRowStatus', pkg: 0, idx, status: 'wip' });
  assert.ok(r.startAt === started && !r.doneAt, '改回进行中:做完的时间清掉');
  applyAction(KEN, p, { type: 'setRowStatus', pkg: 0, idx, status: 'todo' });
  assert.ok(!r.startAt && !r.doneAt);
  applyAction(KEN, p, { type: 'toggleDone', pkg: 0, idx });
  assert.ok(r.status === 'done' && r.startAt && r.doneAt, '直接勾完成:两个时间都记');
  applyAction(KEN, p, { type: 'cycleStatus', pkg: 0, idx });
  assert.ok(r.status !== 'done' && !r.doneAt);
  /* 复制:时间和「E4 已发」都不带 */
  r.status = 'done'; r.startAt = 1; r.doneAt = 2; pk0(p).e4 = { at: 1, by: 'Ken' };
  assert.ok(freshSchedule(pk0(p).schedule, true).every((x) => x.startAt === undefined && x.doneAt === undefined));
  assert.ok(freshSchedule(pk0(p).schedule).every((x) => x.startAt === undefined && x.status === 'todo'));
  assert.equal(trimPackage(pk0(p), 'entire').e4, undefined);
});

test('「已发」勾选(接口):PD / BD、负责 PM 能勾;别的 PM、Sales 403;勾错地方 400;可以取消', () => {
  assert.equal(ACTION_MODULE.mailTick, 'projects');
  assert.ok(LOG_MSG['mail.tick'] && LOG_MSG['mail.untick'] && !/[㐀-鿿]/.test(LOG_MSG['mail.tick'][1]));
  const p = proj({ created: at('2026-11-23') });
  const m1 = held(p, 'M1', '2026-11-25'), m2 = held(p, 'M2', '2026-11-27');
  /* E1 */
  for (const u of [JASON, SALLY]) assert.throws(() => applyAction(u, p, { type: 'mailTick', mail: 'E1', meeting: m1.id, on: true }), err('PermissionError'));
  assert.throws(() => applyAction(KEN, p, { type: 'mailTick', mail: 'E1', meeting: m2.id, on: true }), err('ValidationError', /M1/));
  assert.throws(() => applyAction(KEN, p, { type: 'mailTick', mail: 'E1', meeting: 'nope', on: true }), err('ValidationError'));
  applyAction(KEN, p, { type: 'mailTick', mail: 'E1', meeting: m1.id, on: true });
  assert.equal((p.meetings![0] as { e1?: { by: string } }).e1?.by, 'Ken');
  applyAction(PD, p, { type: 'mailTick', mail: 'E1', meeting: m1.id, on: false });
  assert.equal((p.meetings![0] as { e1?: unknown }).e1, undefined);
  /* E4:有 M3 阶段的业务才有 */
  applyAction(KEN, p, { type: 'mailTick', mail: 'E4', pkg: 0, on: true });
  assert.equal(pk0(p).e4?.by, 'Ken');
  applyAction(KEN, p, { type: 'mailTick', mail: 'E4', pkg: 0, on: false });
  assert.equal(pk0(p).e4, undefined);
  const drone = proj({ svc: 'drone' });
  assert.throws(() => applyAction(KEN, drone, { type: 'mailTick', mail: 'E4', pkg: 0, on: true }), err('ValidationError', /不用发 E4/));
  assert.throws(() => applyAction(JASON, p, { type: 'mailTick', mail: 'E4', pkg: 0, on: true }), err('PermissionError'));
  /* E5:只能勾在第 3 轮上 */
  const r1 = round(p, { date: '2026-12-01' }); round(p, { date: '2026-12-03' }); const r3 = round(p, { date: '2026-12-05' });
  assert.throws(() => applyAction(KEN, p, { type: 'mailTick', mail: 'E5', pkg: 0, id: r1.id, on: true }), err('ValidationError', /那一轮/));
  assert.throws(() => applyAction(SALLY, p, { type: 'mailTick', mail: 'E5', pkg: 0, id: r3.id, on: true }), err('PermissionError'));
  applyAction(KEN, p, { type: 'mailTick', mail: 'E5', pkg: 0, id: r3.id, on: true });
  assert.equal(r3.e5?.by, 'Ken');
  assert.throws(() => applyAction(KEN, p, { type: 'mailTick', mail: 'E9' as never, on: true }), err('ValidationError'));
  /* 勾选留在项目日志里 */
  assert.ok(p.log.some((l) => l.text.includes('E5 已发') || (l as { key?: string }).key === 'mail.tick'));
  assert.equal(Q_KEYS.length, 5);
});
