/* REQ-078 · 交接会议 M1、M2 整个项目只开一次;第三方业务不要 M2,现场会照开;旧项目合并显示。
   验收(文档 §3)逐条:CGI + 动画 + 宣传册(第三方)→ 一张 M1(三个业务)、一张 M2(CGI + 动画)、M3 照旧分组;
   记录 M1、M2 后 CGI、动画能开始,宣传册只要 M1;只有 LED(第三方)→ 只有 M1 和 M3 现场会,M3 没开时进场安装仍是灰的;
   VR 标成第三方 → 它的 M3 不出现、不卡,改回深圳又出现;简单项目一张合并卡 + M3;开过 M1 后加业务不出新卡;
   旧项目(065-11A Carmen Street VR 那样)合成一张、记录条数不变;会议未开 / 待办 / 周报草稿不重复;中英。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-078-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject, migrate } = await import('../project.ts');
const M = await import('../meetings.ts');
const { DEFAULT_MEETING_RULES, DEFAULT_GATES, findSession, gateKinds, gateRowIdx, meetingAlerts, meetingHeld, meetingTodos, missingMeetings, planSessions, stampGateRows, validateMeetingRules } = M;
const { stampMakers, FACTORY_MAKER } = await import('../maker077.ts');
const { processItems } = await import('../quality.ts');
const { DEFAULT_QUALITY } = await import('../qualityRules.ts');
const { DEFAULT_REV_RULES } = await import('../revisions.ts');
const { buildDraft, DEFAULT_WEEKLY_RULES } = await import('../weekly076.ts');
const { applyAction } = await import('../../server/actions.ts');
const { getBuiltinTemplate } = await import('../templates.ts');
type Project = import('../types.ts').Project;
type Meeting = import('../meetings.ts').Meeting;

const PD = { name: 'PD', role: 'director' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const R = DEFAULT_MEETING_RULES;
const SINCE = new Date('2026-11-29T09:00:00').getTime();
const CTX = { meet: { rules: R, since: SINCE } };
const err = (n: string, re?: RegExp) => (e: Error) => e.constructor.name === n && (!re || re.test(e.message));
const CJK = /[㐀-鿿]/;

let seq = 0;
function proj(services: string[], o: { complexity?: string; third?: string[]; sz?: string[] } = {}): Project {
  const p = newProject({ name: `Q${++seq}`, client: 'C', services, start: '2026-12-07', owners: ['Ken'] } as never);
  migrate(p);
  p.id = `q${seq}`;
  p.created = SINCE + 1000;
  stampMakers(p, FACTORY_MAKER);
  p.packages.forEach((pk) => { stampGateRows(pk, R); if (o.third?.includes(pk.svc)) pk.maker = 'third'; if (o.sz?.includes(pk.svc)) pk.maker = 'sz'; });
  if (o.complexity) (p as { complexity?: string }).complexity = o.complexity;
  return p;
}
const show = (p: Project, kind: string) => planSessions(p, R).filter((x) => x.kind === kind).map((x) => x.pkgs.map((y) => y.pk.svc).join('+'));
const keyOf = (p: Project, kind: string, svc?: string) => planSessions(p, R).find((s) => s.kind === kind && (!svc || s.pkgs.some((x) => x.pk.svc === svc)))!.key;
function hold(u: { name: string; role: string }, p: Project, kind: string, svc?: string, date = '2026-12-01') {
  let key = keyOf(p, kind, svc);
  for (const a of findSession(p, R, key)!.agenda) { applyAction(u as never, p, { type: 'meetTick', key, item: a.id, on: true } as never, CTX as never); key = keyOf(p, kind, svc); }
  applyAction(u as never, p, { type: 'meetRecord', key, date, note: `${kind} 要点` } as never, CTX as never);
}
const svcIdx = (p: Project, svc: string) => p.packages.findIndex((pk) => pk.svc === svc);
const stageIdx = (p: Project, pi: number, n: number) => p.packages[pi].schedule.findIndex((r) => r === p.packages[pi].schedule.filter((x) => !x.kind && !x.custom)[n - 1]);
const gateStage = (p: Project, svc: string, g: 'm12' | 'm3') => gateRowIdx(p.packages[svcIdx(p, svc)], g, R);
/* 这个业务这一道门自己还缺哪几次会(后面阶段也要前面的会,判断照旧累计;这里只看这一道门) */
const miss = (p: Project, svc: string, g: 'm12' | 'm3') => { const pk = p.packages[svcIdx(p, svc)]; const i = gateRowIdx(pk, g, R); return i < 0 ? null : missingMeetings(p, pk, i, R).filter((m) => m.gate === g).flatMap((m) => m.kinds); };
const start = (u: { name: string; role: string }, p: Project, svc: string, idx: number) =>
  applyAction(u as never, p, { type: 'setRowStatus', pkg: svcIdx(p, svc), idx, status: 'wip' } as never, CTX as never);

test('REQ-078 验收 · CGI + 动画 + 宣传册(第三方):只有一张 M1(三个业务)、一张 M2(CGI + 动画)、M3 照旧分组(CGI + 动画一张)', () => {
  const p = proj(['cgi', 'ani', 'brochure']);
  assert.equal(p.packages[2].maker, 'third');
  assert.deepEqual(show(p, 'M1'), ['cgi+ani+brochure']);
  assert.deepEqual(show(p, 'M2'), ['cgi+ani']);
  assert.deepEqual(show(p, 'M3'), ['cgi+ani'], '宣传册(第三方、通用模板)没有 M3');
  const s = planSessions(p, R);
  assert.deepEqual(s.map((x) => [x.kind, !!x.project]), [['M1', true], ['M2', true], ['M3', false]]);
  assert.equal(s[0].key, 'v:M1');
  assert.equal(s[0].agenda.length, 6, '议程取并集,文字相同的只留一条');
  /* 「改哪几个业务一起开」对 M1、M2 不再能用;M3 照旧能用 */
  assert.throws(() => applyAction(KEN as never, p, { type: 'meetSetPkgs', key: 'v:M1', pkgs: [p.packages[0].id] } as never, CTX as never), err('ValidationError', /整个项目只开一次/));
});

test('REQ-078 验收 · 记录 M1、M2 后:CGI、动画第一个制作阶段能开始;宣传册只要 M1 就能开始', () => {
  const p = proj(['cgi', 'ani', 'brochure']);
  assert.deepEqual([miss(p, 'cgi', 'm12'), miss(p, 'brochure', 'm12')], [['M1', 'M2'], ['M1']]);
  assert.deepEqual(gateKinds(p.packages[2], 'm12', R), ['M1']);
  assert.throws(() => start(KEN, p, 'brochure', gateStage(p, 'brochure', 'm12')), err('ValidationError', /M1/));
  hold(SALLY, p, 'M1');
  start(KEN, p, 'brochure', gateStage(p, 'brochure', 'm12'));                       // 宣传册:只要 M1
  assert.throws(() => start(KEN, p, 'cgi', stageIdx(p, 0, 1)), err('ValidationError', /M2/), 'CGI 还要 M2');
  hold(KEN, p, 'M2');
  start(KEN, p, 'cgi', stageIdx(p, 0, 1));
  start(KEN, p, 'ani', stageIdx(p, 1, 1));
  assert.deepEqual(planSessions(p, R).filter((x) => x.project).map((x) => [x.kind, x.done]), [['M1', true], ['M2', true]]);
  assert.equal(p.meetings!.filter((m) => m.kind === 'M1').length, 1);
  assert.deepEqual(p.meetings!.find((m) => m.kind === 'M1')!.pkgs, p.packages.map((x) => x.id), '记录时讲的是整个项目的业务');
});

test('REQ-078 验收 · 只有 LED(第三方)的项目:只有 M1 和 M3「进场安装前 现场会」;M1 开过后 m12 阶段能开始;M3 没开时进场安装仍是灰的', () => {
  const p = proj(['led']);
  const s = planSessions(p, R);
  assert.deepEqual(s.map((x) => x.kind), ['M1', 'M3']);
  assert.equal(s[1].zh, '进场安装前 现场会');
  assert.deepEqual(miss(p, 'led', 'm12'), ['M1']);
  assert.deepEqual(miss(p, 'led', 'm3'), ['M3']);
  hold(SALLY, p, 'M1');
  start(KEN, p, 'led', gateStage(p, 'led', 'm12'));
  assert.throws(() => start(KEN, p, 'led', gateStage(p, 'led', 'm3')), err('ValidationError', /M3/), '现场会没开,进场安装不能开始');
  hold(KEN, p, 'M3');
  start(KEN, p, 'led', gateStage(p, 'led', 'm3'));
  /* 简单项目、全部第三方:只剩 M1(+ 现场会) */
  const q = proj(['led'], { complexity: 'simple' });
  assert.deepEqual(planSessions(q, R).map((x) => x.kind), ['M1', 'M3']);
  /* JM 1205 选「中控等也默认出现场会」:AV、弱电、MAXHUB、TV 出厂卡「制作 / 执行」(第 2 个阶段) */
  const av = proj(['av', 'elv', 'maxhub', 'tv']);
  assert.deepEqual(['av', 'elv', 'maxhub', 'tv'].map((k) => DEFAULT_GATES[k]), [{ m12: 2, m3: 2 }, { m12: 2, m3: 2 }, { m12: 2, m3: 2 }, { m12: 2, m3: 2 }]);
  assert.deepEqual(show(av, 'M3'), ['av+elv+maxhub+tv'], 'M3 照旧按规则分组(出厂 LED 和中控同一组)');
  assert.ok(planSessions(av, R).filter((x) => x.kind === 'M3').every((x) => x.zh === '进场安装前 现场会'));
  assert.deepEqual(['av', 'elv', 'maxhub', 'tv'].map((k) => miss(av, k, 'm3')), [['M3'], ['M3'], ['M3'], ['M3']]);
});

test('REQ-078 验收 · 把 3D VR/720 标成第三方:它的 M3(高清渲染前细节会)不再出现、也不卡;改回深圳后又出现', () => {
  const p = proj(['cgi', 'vrar']);
  assert.deepEqual(show(p, 'M3'), ['cgi+vrar']);
  assert.deepEqual(miss(p, 'vrar', 'm3'), ['M3']);
  applyAction(PD as never, p, { type: 'setMaker', pkg: 1, maker: 'third', name: 'VR Studio' } as never, CTX as never);
  assert.deepEqual(show(p, 'M3'), ['cgi']);
  assert.deepEqual(miss(p, 'vrar', 'm3'), [], '不卡');
  assert.deepEqual(show(p, 'M2'), ['cgi'], 'M2 也只剩深圳的');
  assert.deepEqual(gateKinds(p.packages[1], 'm3', R), []);
  applyAction(PD as never, p, { type: 'setMaker', pkg: 1, maker: 'sz' } as never, CTX as never);
  assert.deepEqual(show(p, 'M3'), ['cgi+vrar']);
  assert.deepEqual(miss(p, 'vrar', 'm3'), ['M3']);
});

test('REQ-078 验收 · 简单项目:一张 M1 + M2 合并卡(整个项目)+ M3', () => {
  const p = proj(['cgi', 'scale', 'brochure'], { complexity: 'simple' });
  const s = planSessions(p, R);
  assert.deepEqual(s.map((x) => [x.kind, x.pkgs.map((y) => y.pk.svc).join('+')]), [['M12', 'cgi+scale+brochure'], ['M3', 'cgi'], ['M3', 'scale']]);
  assert.equal(s[0].key, 'v:M12');
  hold(KEN, p, 'M12');
  assert.deepEqual([miss(p, 'cgi', 'm12'), miss(p, 'scale', 'm12'), miss(p, 'brochure', 'm12')], [[], [], []]);
});

test('REQ-078 验收 · 项目开过 M1 后加一个业务:新业务直接算开过 M1,不出新的 M1 卡;M2 还没开的,卡片上自动加进新业务', () => {
  const p = proj(['cgi']);
  hold(SALLY, p, 'M1');
  applyAction(PD as never, p, { type: 'addServicePackage', svc: 'ani', asNew: true } as never, { ...CTX, tplForSvc: getBuiltinTemplate } as never);
  stampMakers(p, FACTORY_MAKER);
  const ani = p.packages[1];
  assert.ok(meetingHeld(p, ani.id, 'M1'));
  assert.deepEqual(show(p, 'M1'), ['cgi+ani'], '还是那一张(已开),列出整个项目的业务');
  assert.equal(planSessions(p, R).filter((x) => x.kind === 'M1').length, 1);
  assert.deepEqual(show(p, 'M2'), ['cgi+ani'], '没开的 M2 自动加进新业务');
  assert.deepEqual(miss(p, 'ani', 'm12'), ['M2']);
});

test('REQ-078 验收 · 065-11A Carmen Street VR 那样的旧项目:两张 M1 都已开 → 一张「已开」,展开有两次记录;M2 一张开一张没开(宣传册)→ 一张「已开」;存的记录条数不变', () => {
  const p = proj(['cgi', 'ani', 'vrar', 'brochure']);
  const ids = Object.fromEntries(p.packages.map((x) => [x.svc, x.id!]));
  const rec = (id: string, kind: string, pkgs: string[], date: string, by: string, note: string, e1?: boolean): Meeting => ({
    id, kind, pkgs, ticks: [], own: [], ...(e1 ? { e1: { at: 1, by: 'Ken' } } : {}),
    done: { at: new Date(`${date}T10:00:00`).getTime(), by, date, note, zh: kind === 'M1' ? 'Sales → PM 交接会' : 'PM → 深圳 启动会', en: '', whoZh: '', whoEn: '', outZh: '', outEn: '', agenda: [{ id: 'a1', zh: '旧议程', en: 'old' }] },
  });
  p.meetings = [
    rec('m1a', 'M1', [ids.cgi, ids.ani, ids.vrar], '2026-12-04', 'Sally', '效果图组的交接', true),
    rec('m1b', 'M1', [ids.brochure], '2026-12-03', 'Sally', '宣传册的交接'),
    rec('m2a', 'M2', [ids.cgi, ids.ani, ids.vrar], '2026-12-04', 'Ken', '深圳启动'),
    { id: 'm2b', kind: 'M2', pkgs: [ids.brochure], ticks: ['M2-1'], own: [] },
  ];
  p.packages[3].maker = 'third';
  const before = JSON.stringify(p.meetings);
  const s = planSessions(p, R);
  const m1 = s.filter((x) => x.kind === 'M1'), m2 = s.filter((x) => x.kind === 'M2');
  assert.equal(m1.length, 1);
  assert.deepEqual([m1[0].done, m1[0].stored!.id, m1[0].records!.map((r) => [r.id, r.done.date, r.done.note])],
    [true, 'm1b', [['m1b', '2026-12-03', '宣传册的交接'], ['m1a', '2026-12-04', '效果图组的交接']]], '日期取最早那次,两次记录都在');
  assert.ok(m1[0].e1, '任何一条勾过 E1 就算已发');
  assert.equal(m2.length, 1);
  assert.equal(m2[0].done, true, '宣传册是第三方,本来就不需要 M2');
  assert.deepEqual(m2[0].records!.map((r) => r.id), ['m2a']);
  assert.equal(JSON.stringify(p.meetings), before, '只在显示和判断时合并,存的一个字不改');
  assert.equal(p.meetings.length, 4);
  for (const svc of ['cgi', 'ani', 'vrar', 'brochure']) assert.deepEqual(miss(p, svc, 'm12'), [], svc);
  /* 周报草稿「本周完成」:合成一张的 M1 只写一行(取最近那一次),M2 一行 */
  const dr = buildDraft(p, { now: new Date('2026-12-06T10:00:00').getTime(), meetingRules: R, since064: SINCE, revRules: DEFAULT_REV_RULES, rules: DEFAULT_WEEKLY_RULES });
  const done = dr.zh.done.split('\n');
  assert.deepEqual([done.filter((l) => l.includes('Sales → PM 交接会')).length, done.filter((l) => l.includes('PM → 深圳 启动会')).length], [1, 1], done.join(' | '));
  assert.ok(done.find((l) => l.includes('Sales → PM 交接会'))!.includes('12'), done.join(' | '));
  /* PD 改其中一次记录 */
  applyAction(PD as never, p, { type: 'meetEdit', id: 'm1a', note: '效果图组的交接(补充)' } as never, CTX as never);
  assert.equal(planSessions(p, R).find((x) => x.kind === 'M1')!.records![1].done.note, '效果图组的交接(补充)');
  /* 流程执行(REQ-070):M1、M2 按整个项目一次算 */
  const items = processItems(p, { meetingRules: R, since064: SINCE, since070: '2026-11-01', rev: DEFAULT_REV_RULES, q: DEFAULT_QUALITY, today: '2026-12-31' }).filter((x) => x.kind === 'meeting');
  assert.deepEqual(items.map((x) => x.zh.split(' ')[0]).sort(), ['M1', 'M2']);
});

test('REQ-078 · 旧项目几条 M1 都没记录:合成一张「未开」的卡,勾过的议程合在一起;记录一次就算整个项目开过;取消勾选从每一条里去掉', () => {
  const p = proj(['cgi', 'led']);
  const ids = p.packages.map((x) => x.id!);
  p.meetings = [{ id: 'x1', kind: 'M1', pkgs: [ids[0]], ticks: ['M1-1', 'M1-2'], own: [] }, { id: 'x2', kind: 'M1', pkgs: [ids[1]], ticks: ['M1-3'], own: [{ id: 'o1', text: '现场联系人' }] }];
  const s = planSessions(p, R).find((x) => x.kind === 'M1')!;
  assert.deepEqual([s.key, s.done, s.pkgs.length, s.agenda.filter((a) => a.ticked).map((a) => a.id)], ['x1', false, 2, ['M1-1', 'M1-2', 'M1-3']]);
  assert.ok(s.agenda.some((a) => a.own && a.zh === '现场联系人'));
  applyAction(KEN as never, p, { type: 'meetTick', key: 'x1', item: 'M1-3', on: false } as never, CTX as never);
  assert.ok(!p.meetings!.some((m) => m.ticks.includes('M1-3')));
  /* 旧页面上的 key(v:M1:<业务 id>)也认 */
  assert.equal(findSession(p, R, `v:M1:${ids[1]}`)!.key, 'x1');
  assert.equal(findSession(p, R, 'v:M1')!.key, 'x1', '页面上还是 v:M1(别人刚勾了第一条)也对到同一张');
  assert.equal(findSession(p, R, 'v:M3'), null);
  for (const a of planSessions(p, R).find((x) => x.kind === 'M1')!.agenda) applyAction(KEN as never, p, { type: 'meetTick', key: 'x1', item: a.id, on: true } as never, CTX as never);
  applyAction(KEN as never, p, { type: 'meetRecord', key: 'x1', date: '2026-12-02', note: '合并后开了一次' } as never, CTX as never);
  assert.equal(p.meetings!.length, 2, '另一条旧的留着');
  assert.ok(meetingHeld(p, ids[1], 'M1'));
  assert.equal(planSessions(p, R).filter((x) => x.kind === 'M1').length, 1);
});

test('REQ-078 验收 · 总览「会议未开」、我的待办、周报草稿里同一个项目的 M1 / M2 不重复出现', () => {
  const p = proj(['cgi', 'scale', 'led', 'brochure']);
  /* 旧项目按分组存了两条没记录的 M1 */
  const ids = p.packages.map((x) => x.id!);
  p.meetings = [{ id: 'y1', kind: 'M1', pkgs: [ids[0]], ticks: ['M1-1'], own: [] }, { id: 'y2', kind: 'M1', pkgs: [ids[1]], ticks: [], own: [] }];
  const al = meetingAlerts([p], R, '2026-12-31', SINCE);
  const kinds = al.map((a) => a.s.kind);
  assert.equal(kinds.filter((k) => k === 'M1').length, 1);
  assert.equal(kinds.filter((k) => k === 'M2').length, 1);
  assert.equal(meetingTodos(al, KEN).filter((a) => a.s.kind === 'M1').length, 1);
  const dr = buildDraft(p, { now: new Date('2026-12-31T10:00:00').getTime(), meetingRules: R, since064: SINCE, revRules: DEFAULT_REV_RULES, rules: DEFAULT_WEEKLY_RULES });
  const lines = dr.zh.nextNodes.split('\n').concat(dr.zh.needDirector.split('\n'));
  assert.equal(lines.filter((l) => l.includes('Sales → PM 交接会')).length, 1, lines.join(' | '));
});

test('REQ-078 · 规则:「现场会 · 第三方也要开」出厂只有 LED / 投影、中控的 M3;PD / BD 可以关;老规则里没有这一位的按出厂值;存过的规则没写的业务按出厂卡阶段', () => {
  const site = (r: typeof R) => Object.fromEntries(Object.entries(r.sets).map(([b, ts]) => [b, ts.filter((t) => t.site).map((t) => t.key)]));
  assert.deepEqual(site(R), { persp: [], anim: [], model: [], digital: [], saleskit: [], led: ['M3'], control: ['M3'], other: [] });
  /* 老规则:存的模板里没有 site 这一位 → 按出厂值 */
  const old = JSON.parse(JSON.stringify(R));
  for (const ts of Object.values(old.sets) as { site?: boolean }[][]) for (const t of ts) delete t.site;
  delete old.gates.maxhub; delete old.gates.tv; delete old.gates.av; delete old.gates.elv;
  const v = validateMeetingRules(old);
  assert.ok(v.ok);
  if (!v.ok) return;
  assert.deepEqual(site(v.rules), site(R));
  /* PD 把 LED 的现场会关掉 → 第三方 LED 不用开、不卡 */
  const off = JSON.parse(JSON.stringify(v.rules));
  off.sets.led[2].site = false;
  const v2 = validateMeetingRules(off);
  assert.ok(v2.ok && v2.rules.sets.led[2].site === false, '关掉要存下来,不能又回到出厂值');
  if (!v2.ok) return;
  const p = proj(['led']);
  assert.deepEqual(gateKinds(p.packages[0], 'm3', v2.rules), []);
  assert.deepEqual(planSessions(p, v2.rules).map((x) => x.kind), ['M1']);
  /* 存过的规则里没写 MAXHUB 等:按出厂值卡(不用重存规则) */
  const q = proj(['av']);
  assert.ok(gateRowIdx(q.packages[0], 'm3', v.rules) >= 0);
  /* 深圳做的业务不受「现场会」影响:M3 照开 */
  const sz = proj(['led'], { sz: ['led'] });
  assert.deepEqual(gateKinds(sz.packages[0], 'm12', R), ['M1', 'M2']);
  assert.deepEqual(gateKinds(sz.packages[0], 'm3', R), ['M3']);
});

test('REQ-078 · 新文案中英两套', () => {
  const p = proj(['cgi', 'brochure']);
  assert.throws(() => applyAction(KEN as never, p, { type: 'meetSetPkgs', key: 'v:M1', pkgs: [p.packages[0].id] } as never, CTX as never), (e: Error) => CJK.test(e.message) && / \/ [A-Z]/.test(e.message) && !CJK.test(e.message.split(' / ')[1]));
  assert.ok(R.sets.led[2].zh && R.sets.led[2].en && !CJK.test(R.sets.led[2].en));
});
