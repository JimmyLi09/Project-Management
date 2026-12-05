/* REQ-064 · 项目交接会议:模板、几个业务一起开、议程勾完 + 要点才能记录、会议没记录阶段不能开始、
   破例开工、老项目不拦、简单项目 M1 + M2 合并、提醒(REQ-071) */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/* applyAction 在 server/actions.ts 里,import 它会连带打开库 —— 给一个空的临时库 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-064-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject, migrate, planDates, pkgStart } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
const { getBuiltinTemplate } = await import('../templates.ts');
const M = await import('../meetings.ts');
const {
  DEFAULT_MEETING_RULES, MEET_BIZ, blockReason, canEditMeeting, canRecordMeeting, findSession, gateEnforced, gateRowIdx, isStarting, meetingAlerts,
  meetingTodos, minusWorkingDays, missingMeetings, planSessions, stampGateRows, validateMeetingRules,
} = M;
const { applyAction } = await import('../../server/actions.ts');
const { trimPackage } = await import('../../server/fragments.ts');
const { ACTION_MODULE } = await import('../permTable.ts');
const { LOG_MSG } = await import('../logmsg.ts');
type Project = import('../types.ts').Project;
type MeetingRules = import('../meetings.ts').MeetingRules;

const PD = { name: 'PD', role: 'director' as const };
const FW = { name: 'FW', role: 'director' as const };   // FW 的账号权限和 PD 完全一样
const KEN = { name: 'Ken', role: 'pm' as const };
const JASON = { name: 'Jason', role: 'pm' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const DYLAN = { name: 'Dylan', role: 'member' as const };
const R = DEFAULT_MEETING_RULES;
const SINCE = new Date('2026-11-29T09:00:00').getTime();
const CTX = { meet: { rules: R, since: SINCE } };
const err = (n: string, re?: RegExp) => (e: Error) => e.constructor.name === n && (!re || re.test(e.message));

let seq = 0;
function proj(services: string[], o: { owners?: string[]; created?: number; start?: string } = {}): Project {
  const p = newProject({ name: `P${++seq}`, client: 'C', services, start: o.start || '2026-12-07', owners: o.owners || ['Ken'] } as never);
  migrate(p);
  p.id = `p${seq}`;
  p.created = o.created ?? SINCE + 1000;
  p.packages.forEach((pk) => stampGateRows(pk, R));
  return p;
}
const keyOf = (p: Project, kind: string, svc: string, rules: MeetingRules = R) =>
  planSessions(p, rules).find((s) => s.kind === kind && s.pkgs.some((x) => x.pk.svc === svc))!.key;
/* 把一次会议的议程全勾上并记录 */
function hold(u: { name: string; role: 'director' | 'pm' | 'sales' }, p: Project, kind: string, svc: string, ctx = CTX) {
  let key = keyOf(p, kind, svc, ctx.meet.rules);
  for (const a of findSession(p, ctx.meet.rules, key)!.agenda) {
    applyAction(u, p, { type: 'meetTick', key, item: a.id, on: true }, ctx);
    key = keyOf(p, kind, svc, ctx.meet.rules);   // 第一次动它之后 key 变成存下来的会议 id
  }
  applyAction(u, p, { type: 'meetRecord', key, date: '2026-12-01', note: '要点' }, ctx);
}
const stageIdx = (p: Project, pi: number, n: number) => p.packages[pi].schedule.findIndex((r) => r === p.packages[pi].schedule.filter((x) => !x.kind && !x.custom)[n - 1]);
const start = (u: { name: string; role: 'director' | 'pm' }, p: Project, pi: number, n: number, ctx = CTX) =>
  applyAction(u, p, { type: 'setRowStatus', pkg: pi, idx: stageIdx(p, pi, n), status: 'wip' }, ctx);

test('REQ-064 · 出厂模板:每个业务都有 M1 / M2 / M3,议程中英都有;清洗后原样', () => {
  for (const b of MEET_BIZ) {
    const set = R.sets[b];
    assert.deepEqual(set.map((t) => t.key), ['M1', 'M2', 'M3'], b);
    assert.deepEqual(set.map((t) => t.gate), ['m12', 'm12', 'm3']);
    for (const t of set) {
      assert.ok(t.zh && t.en && t.whenZh && t.whenEn && t.whoZh && t.whoEn && t.outZh && t.outEn, `${b} ${t.key} 文字齐`);
      assert.ok(t.agenda.length >= 3);
      for (const a of t.agenda) assert.ok(a.zh && a.en && !/[㐀-鿿]/.test(a.en), `${b} ${t.key} ${a.id} 有英文`);
    }
  }
  assert.equal(R.sets.persp[0].agenda.length, 6);
  assert.equal(R.sets.persp[2].agenda.length, 5);
  for (const t of R.library) { assert.equal(t.gate, ''); for (const a of t.agenda) assert.ok(a.en && !/[㐀-鿿]/.test(a.en)); }
  const v = validateMeetingRules(JSON.parse(JSON.stringify(R)));
  assert.ok(v.ok);
  if (v.ok) assert.deepEqual(v.rules, R);
  assert.deepEqual([R.mergeM1M2, R.remindDays, R.m1Days], [true, 3, 2]);
});

test('REQ-064 · M3 卡在哪个阶段前(JM 1129):效果图 = 第 3 阶段(后期成图),动画 = 单帧阶段;通用模板的业务不卡 M3', () => {
  const p = proj(['cgi', 'ani', 'scale', 'vrar', 'saleskit', 'led', 'projector', 'website', 'av']);
  const name = (pi: number, g: 'm12' | 'm3') => { const i = gateRowIdx(p.packages[pi], g, R); return i < 0 ? null : p.packages[pi].schedule[i].phase; };
  assert.deepEqual(p.packages.map((_, i) => [p.packages[i].svc, name(i, 'm12'), name(i, 'm3')]), [
    ['cgi', 'Angle', 'Material & model'],
    ['ani', 'Storyboard', 'Still frame 1'],
    ['scale', '打样', '主体结构'],
    ['vrar', '建模', '渲染360'],
    ['saleskit', 'UI 设计草案', '交互开发'],
    ['led', '绘图确认', '安装铁架'],
    ['projector', '绘图确认', '安装支架'],
    ['website', '制作', null],
    ['av', '制作', '制作'],   // REQ-078(JM 1205):中控(AV、弱电)、MAXHUB、TV 也默认出现场会,卡「制作 / 执行」
  ]);
  /* 新建业务时记的是行 id:前面插一个阶段也不会错位 */
  const pk = p.packages[0];
  const id = pk.gateRows!.m3!;
  pk.schedule.unshift({ ...pk.schedule[0], id: 'extra', task: '插进来的阶段', phase: 'Extra' });
  assert.equal(pk.schedule[gateRowIdx(pk, 'm3', R)].id, id);
  assert.equal(pk.schedule[gateRowIdx(pk, 'm3', R)].phase, 'Material & model');
  /* 那一行被删了:按规则里的「第几个阶段」现算;PD 设成不卡 = '' */
  pk.gateRows = { m12: '', m3: 'gone' };
  assert.equal(gateRowIdx(pk, 'm12', R), -1);
  assert.equal(pk.schedule[gateRowIdx(pk, 'm3', R)].phase, 'Mood & angle', '多了一个阶段后的第 3 个');
  /* 老业务没有 gateRows:按规则现算 */
  const old = proj(['cgi']); delete old.packages[0].gateRows;
  assert.equal(old.packages[0].schedule[gateRowIdx(old.packages[0], 'm3', R)].phase, 'Material & model');
  /* 规则里可改 */
  const r2 = { ...R, gates: { ...R.gates, cgi: { m12: 1, m3: 2 } } };
  assert.equal(old.packages[0].schedule[gateRowIdx(old.packages[0], 'm3', r2)].phase, 'Mood & angle');
});

test('REQ-064 · 几个业务一起开(JM 1129):效果图 + 动画 + VR 一次,LED 单独;议程按文字去重;没有 M3 阶段的业务没有 M3 卡', () => {
  const p = proj(['cgi', 'ani', 'vrar', 'led', 'website']);
  const s = planSessions(p, R);
  const show = (kind: string) => s.filter((x) => x.kind === kind).map((x) => x.pkgs.map((y) => y.pk.svc).join('+'));
  /* REQ-078:M1 整个项目一张(所有业务);M2 整个项目一张、只讲深圳做的(LED、网站出厂是第三方);M3 照旧按分组 */
  assert.deepEqual(show('M1'), ['cgi+ani+vrar+led+website']);
  assert.deepEqual(show('M2'), ['cgi+ani+vrar']);
  assert.deepEqual(show('M3'), ['cgi+ani+vrar', 'led'], '网站(通用模板)不卡 M3,没有 M3 卡;LED 是第三方,但它的 M3 是现场会,照开');
  assert.deepEqual(s.map((x) => x.kind), ['M1', 'M2', 'M3', 'M3'], '顺序:M1 → M2 → M3');
  const m1 = s[0];
  assert.equal(m1.agenda.length, 6, '三个业务的 M1 议程一样,合起来还是 6 条');
  assert.equal(m1.zh, 'Sales → PM 交接会');
  assert.deepEqual([m1.gates, m1.covers, m1.done, m1.lib], [['m12'], ['M1'], false, false]);
  const m3 = s.find((x) => x.kind === 'M3')!;
  assert.equal(m3.agenda.length, 5);
  assert.match(m3.whenZh, /后期成图前.*渲染单帧前.*高清渲染前/);
  /* 规则里改分组:每个业务各开各的 */
  const each = validateMeetingRules({ ...R, groups: [['persp'], ['anim']] });
  assert.ok(each.ok);
  if (each.ok) {
    assert.deepEqual(each.rules.groups.length, MEET_BIZ.length, '没写到的各自一组');
    assert.deepEqual(planSessions(p, each.rules).filter((x) => x.kind === 'M1').map((x) => x.pkgs.length), [5], 'REQ-078:分组只管 M3 和自定义会议,M1 还是整个项目一张');
    assert.deepEqual(planSessions(p, each.rules).filter((x) => x.kind === 'M3').map((x) => x.pkgs.length), [1, 1, 1, 1]);
  }
  /* 效果图和模型一起开时,M3 两套议程合起来(文字相同的只留一条) */
  const q = proj(['cgi', 'scale']);
  const both = validateMeetingRules({ ...R, groups: [['persp', 'model']] });
  if (both.ok) {
    const x = planSessions(q, both.rules).find((y) => y.kind === 'M3')!;
    assert.equal(x.agenda.length, 5 + 5 - 1, '「客户前几轮反复提到的点」两边都有,只留一条');
    assert.equal(x.zh, '渲染 / 后期前 细节会 / 正式生产前 细节会');
  }
  assert.deepEqual(planSessions({ ...proj(['cgi']), approach: { status: 'open', source: 'av', createdAt: 1 } } as Project, R), [], '售前记录没有会议');
});

test('REQ-064 · 议程逐项勾完并填了要点才能记录;记录后只读,PD / BD(含 FW)可以改;已记录的会议保留当时的议程', () => {
  const p = proj(['cgi']);
  let key = keyOf(p, 'M1', 'cgi');
  assert.equal(key, 'v:M1', 'REQ-078:M1 整个项目一张,还没动过的 key 不带业务');
  const items = findSession(p, R, key)!.agenda;
  applyAction(KEN, p, { type: 'meetTick', key, item: items[0].id, on: true }, CTX);
  key = keyOf(p, 'M1', 'cgi');
  assert.ok(key.startsWith('mt'), '动过之后存成项目里的一条');
  assert.equal(p.meetings!.length, 1);
  assert.throws(() => applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-12-01', note: '要点' }, CTX), err('ValidationError', /还有 5 条没勾/));
  items.slice(1, 5).forEach((a) => applyAction(KEN, p, { type: 'meetTick', key, item: a.id, on: true }, CTX));
  assert.throws(() => applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-12-01', note: '要点' }, CTX), err('ValidationError', /还有 1 条没勾/), '少勾一项不能记录');
  /* 给本项目加一条(不改模板):也要勾 */
  applyAction(KEN, p, { type: 'meetTick', key, item: items[5].id, on: true }, CTX);
  applyAction(KEN, p, { type: 'meetAddAgenda', key, text: '开盘日期提前到 1 月 10 日' }, CTX);
  assert.equal(findSession(p, R, key)!.agenda.length, 7);
  assert.equal(R.sets.persp[0].agenda.length, 6, '模板没变');
  assert.throws(() => applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-12-01', note: '要点' }, CTX), err('ValidationError', /还有 1 条没勾/));
  const own = findSession(p, R, key)!.agenda[6];
  assert.ok(own.own);
  applyAction(KEN, p, { type: 'meetTick', key, item: own.id, on: true }, CTX);
  assert.throws(() => applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-12-01', note: '  ' }, CTX), err('ValidationError', /要点/), '不填要点不能记录');
  assert.throws(() => applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-13-40', note: 'x' }, CTX), err('ValidationError', /日期/));
  assert.throws(() => applyAction(KEN, p, { type: 'meetTick', key, item: 'nope', on: true }, CTX), err('ValidationError'));
  applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-12-01', note: '用途:楼书 + 围板;顾问 3 方' }, CTX);
  const m = p.meetings![0];
  assert.deepEqual([m.done!.by, m.done!.date, m.done!.note, m.done!.agenda.length], ['Ken', '2026-12-01', '用途:楼书 + 围板;顾问 3 方', 7]);
  assert.ok(p.log.some((e) => e.k === 'meet.record'));
  /* 记录后只读 */
  assert.throws(() => applyAction(KEN, p, { type: 'meetTick', key, item: items[0].id, on: false }, CTX), err('ValidationError', /只读/));
  assert.throws(() => applyAction(KEN, p, { type: 'meetAddAgenda', key, text: 'x' }, CTX), err('ValidationError', /只读/));
  assert.throws(() => applyAction(KEN, p, { type: 'meetRecord', key, date: '2026-12-02', note: 'x' }, CTX), err('ValidationError', /只读/));
  assert.throws(() => applyAction(KEN, p, { type: 'meetEdit', id: m.id, note: 'PM 改' }, CTX), err('PermissionError'));
  assert.throws(() => applyAction(KEN, p, { type: 'meetRemove', id: m.id }, CTX), err('ValidationError', /不能删/));
  applyAction(FW, p, { type: 'meetEdit', id: m.id, note: '用途:楼书 + 围板;顾问 3 方。FW 补充:注意立面格栅' }, CTX);
  assert.match(m.done!.note, /FW 补充/);
  assert.equal(m.done!.editedBy, 'FW');
  assert.throws(() => applyAction(PD, p, { type: 'meetEdit', id: m.id, note: '' }, CTX), err('ValidationError'));
  /* 模板改了:已记录的保留当时的议程;还没记录的(M2)用新模板 */
  const r2 = JSON.parse(JSON.stringify(R)) as MeetingRules;
  r2.sets.persp[0].agenda = [{ id: 'new-1', zh: '新的第一条', en: 'New first item' }];
  r2.sets.persp[1].agenda.push({ id: 'new-2', zh: '新加的一条', en: 'A new item' });
  const s2 = planSessions(p, r2);
  assert.equal(s2.find((x) => x.kind === 'M1')!.agenda.length, 7, '已记录的 M1 还是当时的 7 条');
  assert.equal(s2.find((x) => x.kind === 'M1')!.agenda[0].zh, '项目需求和用途（楼书 / 围板 / 开盘日期）');
  assert.equal(s2.find((x) => x.kind === 'M2')!.agenda.length, 7, '没记录的 M2 跟着模板多一条');
});

test('REQ-064 · 卡阶段:M1、M2 都记录了第一个制作阶段才能开始;M3 记录了后期成图才能开始;「受阻」不算开始', () => {
  const p = proj(['cgi']);
  const st = (n: number) => p.packages[0].schedule[stageIdx(p, 0, n)].status;
  assert.deepEqual(missingMeetings(p, p.packages[0], stageIdx(p, 0, 1), R).map((x) => [x.gate, x.kinds]), [['m12', ['M1', 'M2']]]);
  assert.throws(() => start(KEN, p, 0, 1), err('ValidationError', /先开 M1、M2 会议/));
  assert.throws(() => start(PD, p, 0, 1), err('ValidationError'), 'PD 也一样(要走破例开工)');
  assert.throws(() => applyAction(KEN, p, { type: 'cycleStatus', pkg: 0, idx: stageIdx(p, 0, 1) }, CTX), err('ValidationError'));
  assert.throws(() => applyAction(KEN, p, { type: 'toggleDone', pkg: 0, idx: stageIdx(p, 0, 1) }, CTX), err('ValidationError'), '直接标已完成也拦');
  assert.throws(() => start(KEN, p, 0, 3), err('ValidationError', /M1、M2、M3/), '后面的阶段也不能跳过去开始');
  applyAction(KEN, p, { type: 'setRowStatus', pkg: 0, idx: stageIdx(p, 0, 1), status: 'block' }, CTX);
  assert.equal(st(1), 'block', '标「受阻」不拦');
  applyAction(KEN, p, { type: 'setRowStatus', pkg: 0, idx: stageIdx(p, 0, 1), status: 'todo' }, CTX);
  hold(SALLY, p, 'M1', 'cgi');
  assert.throws(() => start(KEN, p, 0, 1), err('ValidationError', /先开 M2 会议/), '只开了 M1 还不行');
  hold(KEN, p, 'M2', 'cgi');
  start(KEN, p, 0, 1);
  start(KEN, p, 0, 2);
  assert.deepEqual([st(1), st(2)], ['wip', 'wip']);
  /* M3 没记录:第 3 阶段(后期成图)不能开始,写明原因;记录后可以 */
  const miss = missingMeetings(p, p.packages[0], stageIdx(p, 0, 3), R);
  assert.deepEqual(miss.map((x) => [x.gate, x.kinds]), [['m3', ['M3']]]);
  assert.equal(blockReason(miss, 'zh'), '先开 M3 会议并记录,才能开始这个阶段');
  assert.match(blockReason(miss, 'en'), /meeting M3 before starting/);
  assert.throws(() => start(KEN, p, 0, 3), err('ValidationError', /先开 M3 会议/));
  hold(KEN, p, 'M3', 'cgi');
  assert.deepEqual(missingMeetings(p, p.packages[0], stageIdx(p, 0, 3), R), []);
  start(KEN, p, 0, 3);
  assert.equal(st(3), 'wip');
  assert.ok(isStarting('todo', 'wip') && isStarting('block', 'done') && !isStarting('wip', 'done') && !isStarting('todo', 'block') && !isStarting('done', 'todo'));
  /* 不传 ctx.meet(老的调用方、单元测试)= 不查 */
  const q = proj(['cgi']);
  applyAction(KEN, q, { type: 'setRowStatus', pkg: 0, idx: 0, status: 'wip' });
  assert.equal(q.packages[0].schedule[0].status, 'wip');
});

test('REQ-064 · 一次会议讲几个业务:记录一次,这几个业务都放行;项目里可以改哪几个业务一起开', () => {
  const p = proj(['cgi', 'ani', 'vrar', 'led']);
  hold(SALLY, p, 'M1', 'cgi');
  hold(KEN, p, 'M2', 'ani');
  start(KEN, p, 0, 1); start(KEN, p, 1, 1); start(KEN, p, 2, 2);
  /* REQ-078:M1、M2 整个项目一次 —— 开过就全部业务放行;LED 出厂是第三方,本来只要 M1 */
  start(KEN, p, 3, 2);
  /* VR 的 M3 单独开(时间差得远):从一起开的那张卡里拿出来 */
  const k3 = keyOf(p, 'M3', 'cgi');
  const ids = Object.fromEntries(p.packages.map((x) => [x.svc, x.id!]));
  applyAction(KEN, p, { type: 'meetSetPkgs', key: k3, pkgs: [ids.cgi, ids.ani] }, CTX);
  const m3s = planSessions(p, R).filter((x) => x.kind === 'M3').map((x) => x.pkgs.map((y) => y.pk.svc).join('+'));
  assert.deepEqual(m3s.sort(), ['cgi+ani', 'led', 'vrar']);
  hold(KEN, p, 'M3', 'cgi');
  start(KEN, p, 0, 3); start(KEN, p, 1, 3);
  assert.throws(() => start(KEN, p, 2, 5), err('ValidationError', /M3/), 'VR 的 M3 还没开');
  /* 再把 LED 并进 VR 那一次 */
  applyAction(KEN, p, { type: 'meetSetPkgs', key: keyOf(p, 'M3', 'vrar'), pkgs: [ids.vrar, ids.led] }, CTX);
  assert.deepEqual(planSessions(p, R).filter((x) => x.kind === 'M3' && !x.done).map((x) => x.pkgs.map((y) => y.pk.svc).join('+')), ['vrar+led']);
  assert.equal(planSessions(p, R).find((x) => x.kind === 'M3' && !x.done)!.agenda.length, 5 + 5, '两套议程合起来');
  /* 已经开过的业务不能再并进别的会议;至少选一个;没有 M3 的业务不能进 M3 */
  assert.throws(() => applyAction(KEN, p, { type: 'meetSetPkgs', key: keyOf(p, 'M3', 'vrar'), pkgs: [ids.vrar, ids.cgi] }, CTX), err('ValidationError', /已经开过/));
  assert.throws(() => applyAction(KEN, p, { type: 'meetSetPkgs', key: keyOf(p, 'M3', 'vrar'), pkgs: [] }, CTX), err('ValidationError', /至少/));
  /* 去掉还没记录的那条 = 回到规则里的默认分组 */
  const stored = p.meetings!.find((m) => m.kind === 'M3' && !m.done)!;
  applyAction(KEN, p, { type: 'meetRemove', id: stored.id }, CTX);
  assert.deepEqual(planSessions(p, R).filter((x) => x.kind === 'M3' && !x.done).map((x) => x.pkgs.map((y) => y.pk.svc).join('+')), ['vrar', 'led']);
  /* 业务删掉后,讲它的会议不再列它 */
  hold(KEN, p, 'M3', 'vrar');
  p.packages = p.packages.filter((x) => x.svc !== 'vrar');
  assert.deepEqual(planSessions(p, R).find((x) => x.kind === 'M3' && x.done && !x.pkgs.length)!.done, true, '已记录的照样留着');
});

test('REQ-064 · 破例开工:只有 PD / BD,必须写原因;记入日志;之后那一道不再拦', () => {
  const p = proj(['cgi']);
  hold(KEN, p, 'M1', 'cgi'); hold(KEN, p, 'M2', 'cgi');
  assert.throws(() => applyAction(KEN, p, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: '客户催' }, CTX), err('PermissionError'));
  assert.throws(() => applyAction(SALLY, p, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: '客户催' }, CTX), err('PermissionError'));
  assert.throws(() => applyAction(PD, p, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: '  ' }, CTX), err('ValidationError', /必须写原因/), '不写原因不能提交');
  assert.equal(p.packages[0].gateOverrides, undefined, '被拒时一点没改');
  assert.throws(() => applyAction(PD, p, { type: 'gateOverride', pkg: 0, gate: 'm12', reason: 'x' }, CTX), err('ValidationError', /不用破例/), 'M1、M2 已经开了');
  applyAction(FW, p, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: '客户明天开盘,细节会后补' }, CTX);
  assert.deepEqual([p.packages[0].gateOverrides![0].gate, p.packages[0].gateOverrides![0].by, p.packages[0].gateOverrides![0].reason], ['m3', 'FW', '客户明天开盘,细节会后补']);
  assert.ok(p.log.some((e) => e.k === 'meet.override' && /客户明天开盘/.test(e.text)));
  assert.throws(() => applyAction(PD, p, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: '再来' }, CTX), err('ValidationError', /已经破例/));
  start(KEN, p, 0, 3);
  assert.equal(p.packages[0].schedule[stageIdx(p, 0, 3)].status, 'wip');
  /* 没有 M3 阶段的业务不能破例 M3 */
  const w = proj(['website']);
  assert.throws(() => applyAction(PD, w, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: 'x' }, CTX), err('ValidationError', /不卡会议/));
  /* PD / BD 在项目里改 M3 卡在哪个阶段 */
  const q = proj(['cgi']);
  const rows = q.packages[0].schedule;
  assert.throws(() => applyAction(KEN, q, { type: 'setGateRow', pkg: 0, gate: 'm3', row: rows[1].id! }, CTX), err('PermissionError'));
  applyAction(PD, q, { type: 'setGateRow', pkg: 0, gate: 'm3', row: rows[1].id! }, CTX);
  assert.equal(gateRowIdx(q.packages[0], 'm3', R), 1);
  assert.equal(gateRowIdx(q.packages[0], 'm12', R), 0, '另一道不动');
  applyAction(PD, q, { type: 'setGateRow', pkg: 0, gate: 'm3', row: '' }, CTX);
  assert.equal(gateRowIdx(q.packages[0], 'm3', R), -1, '设成不卡');
  assert.throws(() => applyAction(PD, q, { type: 'setGateRow', pkg: 0, gate: 'm3', row: 'nope' }, CTX), err('ValidationError'));
});

test('REQ-064 · 谁能记:M1 是 Sales 或负责 PM;M2、M3 是负责 PM;PD / BD(含 FW)都可以;其他角色只读', () => {
  const p = proj(['cgi']);
  assert.ok(canRecordMeeting(SALLY, p, 'M1') && canRecordMeeting(KEN, p, 'M1') && canRecordMeeting(PD, p, 'M1') && canRecordMeeting(FW, p, 'M3'));
  assert.ok(!canRecordMeeting(SALLY, p, 'M2') && !canRecordMeeting(SALLY, p, 'M3') && canRecordMeeting(SALLY, p, 'M12'));
  assert.ok(canRecordMeeting(KEN, p, 'M2') && canRecordMeeting(KEN, p, 'M3'));
  assert.ok(!canRecordMeeting(JASON, p, 'M1') && !canRecordMeeting(DYLAN, p, 'M2'), '不是这个项目的负责 PM / Engineer');
  assert.ok(canEditMeeting(PD) && canEditMeeting(FW) && !canEditMeeting(KEN) && !canEditMeeting(SALLY));
  const k2 = keyOf(p, 'M2', 'cgi'), item = findSession(p, R, k2)!.agenda[0].id;
  assert.throws(() => applyAction(SALLY, p, { type: 'meetTick', key: k2, item, on: true }, CTX), err('PermissionError'));
  assert.throws(() => applyAction(JASON, p, { type: 'meetTick', key: k2, item, on: true }, CTX), err('PermissionError'));
  assert.throws(() => applyAction(DYLAN as never, p, { type: 'meetRecord', key: k2, date: '2026-12-01', note: 'x' }, CTX), err('PermissionError'));
  assert.throws(() => applyAction(SALLY, p, { type: 'meetAdd', lib: 'lib-client' }, CTX), err('PermissionError'));
  assert.equal(p.meetings, undefined, '被拒的操作没有留下东西');
  for (const a of ['meetTick', 'meetAddAgenda', 'meetRemoveAgenda', 'meetRecord', 'meetEdit', 'meetAdd', 'meetRemove', 'meetSetPkgs']) assert.equal(ACTION_MODULE[a], 'projects');
});

test('REQ-064 · PM 从可选会议库给项目加一次会议:不卡阶段;没记录可以去掉', () => {
  const p = proj(['cgi']);
  assert.throws(() => applyAction(KEN, p, { type: 'meetAdd', lib: 'nope' }, CTX), err('ValidationError'));
  applyAction(KEN, p, { type: 'meetAdd', lib: 'lib-client' }, CTX);
  const s = planSessions(p, R).find((x) => x.lib)!;
  assert.deepEqual([s.zh, s.gates, s.covers, s.agenda.length], ['客户启动会', [], [], 3]);
  assert.deepEqual(planSessions(p, R).map((x) => x.kind), ['M1', 'M2', 'M3', 'lib-client'], '加在最后');
  assert.deepEqual(missingMeetings(p, p.packages[0], 0, R).map((x) => [x.gate, x.kinds]), [['m12', ['M1', 'M2']]], '新增的会议不卡阶段');
  applyAction(KEN, p, { type: 'meetRemove', id: s.key }, CTX);
  assert.equal(planSessions(p, R).filter((x) => x.lib).length, 0);
});

test('REQ-064 · 简单项目 M1 和 M2 合并成一次(开关默认开;复杂度来自 REQ-067,没有 = 不合并)', () => {
  const p = proj(['cgi']);
  assert.deepEqual(planSessions(p, R).map((x) => x.kind), ['M1', 'M2', 'M3'], '067 上线前:不合并');
  (p as { complexity?: string }).complexity = 'simple';
  const s = planSessions(p, R);
  assert.deepEqual(s.map((x) => x.kind), ['M12', 'M3'], '只出现两张卡片:合并卡 + M3');
  assert.equal(s[0].agenda.length, 12, '两份议程都要勾完');
  assert.equal(s[0].zh, 'Sales → PM 交接会 + PM → 深圳 启动会');
  assert.deepEqual(s[0].covers, ['M1', 'M2']);
  assert.deepEqual(planSessions(p, { ...R, mergeM1M2: false }).map((x) => x.kind), ['M1', 'M2', 'M3'], '开关关掉');
  (p as { complexity?: string }).complexity = 'standard';
  assert.deepEqual(planSessions(p, R).map((x) => x.kind), ['M1', 'M2', 'M3']);
  (p as { complexity?: string }).complexity = 'simple';
  hold(SALLY, p, 'M12', 'cgi');
  start(KEN, p, 0, 1);
  assert.equal(p.packages[0].schedule[0].status, 'wip', '合并卡记录后 M1、M2 都算开过');
  assert.deepEqual(planSessions(p, R).map((x) => [x.kind, x.done]), [['M12', true], ['M3', false]]);
  /* 已经单独记了 M1 的:M2 继续单独开 */
  const q = proj(['cgi']);
  hold(SALLY, q, 'M1', 'cgi');
  (q as { complexity?: string }).complexity = 'simple';
  assert.deepEqual(planSessions(q, R).map((x) => x.kind), ['M1', 'M2', 'M3']);
});

test('REQ-064 · 老项目(上线前建的)不拦;上线后加的业务要开会;复制项目不带会议', () => {
  /* 上线时间 = 刚才;老项目是昨天建的 */
  const since = Date.now() - 5000;
  const ctx = { meet: { rules: R, since } };
  const old = proj(['cgi'], { created: since - 86_400_000 });
  assert.equal(gateEnforced(old, old.packages[0], since), false);
  start(KEN, old, 0, 1, ctx);
  start(KEN, old, 0, 3, ctx);
  assert.equal(old.packages[0].schedule[stageIdx(old, 0, 3)].status, 'wip', '老项目照常能开始');
  assert.equal(planSessions(old, R).length, 3, '卡片照样显示,可以补记');
  /* 上线后给老项目加的业务:要开会 */
  applyAction(PD, old, { type: 'addServicePackage', svc: 'ani', patch: {}, asNew: true }, { ...ctx, tplForSvc: (svc: string) => awaitTpl(svc) });
  const ani = old.packages[1];
  assert.ok(ani.addedAt! >= since && ani.gateRows!.m3, '记下了加入时间和卡哪一行');
  assert.equal(gateEnforced(old, ani, since), true);
  assert.throws(() => start(KEN, old, 1, 1, ctx), err('ValidationError', /M1、M2/));
  /* 售前记录转成正式项目:按转正的时间算 */
  const ap = proj(['cgi'], { created: since - 86_400_000 });
  ap.approach = { status: 'converted', source: 'av', createdAt: since - 86_400_000, convertedAt: since + 1 };
  assert.equal(gateEnforced(ap, ap.packages[0], since), true);
  assert.equal(gateEnforced(old, old.packages[0], 0), false, '上线时间还没记下来 = 都不拦');
  /* 复制项目:卡哪一行按规则重新算,破例不带 */
  old.packages[0].gateOverrides = [{ gate: 'm3', reason: 'x', by: 'PD', at: 1 }];
  const t = trimPackage(old.packages[0], 'entire');
  assert.deepEqual([t.gateRows, t.gateOverrides, t.addedAt], [undefined, undefined, undefined]);
});
function awaitTpl(svc: string) { return getBuiltinTemplate(svc); }

test('REQ-064 / 071 · 提醒:阶段开始日前 3 个工作日会议还没记录 → 总览「会议未开」+ 负责 PM 的待办;破例开工也列出;记录后消失', () => {
  assert.equal(minusWorkingDays('2026-12-07', 3), '2026-12-02', '周一往前 3 个工作日 = 上周三(跳过周末)');
  assert.equal(minusWorkingDays('2026-12-10', 3), '2026-12-07');
  const p = proj(['cgi'], { start: '2026-12-07' });   // 第 1 阶段 12-07 开始
  assert.deepEqual(meetingAlerts([p], R, '2026-12-01'), [], '还早');
  const a = meetingAlerts([p], R, '2026-12-02');
  assert.deepEqual(a.map((x) => [x.type, x.s.kind, x.start, x.stageZh.slice(0, 11)]), [['due', 'M1', '2026-12-07', 'Angle stage'], ['due', 'M2', '2026-12-07', 'Angle stage']]);
  assert.deepEqual(meetingTodos(a, KEN).length, 2, '负责 PM 的待办');
  assert.deepEqual(meetingTodos(a, JASON).length, 0);
  assert.deepEqual(meetingTodos(a, PD).length, 0, 'PD 不是负责 PM:看总览');
  hold(KEN, p, 'M1', 'cgi'); hold(KEN, p, 'M2', 'cgi');
  assert.deepEqual(meetingAlerts([p], R, '2026-12-02'), [], '记录后消失');
  /* M3:第 3 阶段开始前 3 个工作日 */
  const g = planDatesOf(p, 0)[stageIdx(p, 0, 3)];
  assert.deepEqual(meetingAlerts([p], R, minusWorkingDays(g, 4)), []);
  assert.deepEqual(meetingAlerts([p], R, minusWorkingDays(g, 3)).map((x) => [x.type, x.s.kind, x.start]), [['due', 'M3', g]]);
  assert.deepEqual(meetingAlerts([p], R, '2027-06-01').map((x) => x.s.kind), ['M3'], '过了开始日还没开:一直提醒');
  /* 破例开工:列在总览,会议补记后消失 */
  applyAction(PD, p, { type: 'gateOverride', pkg: 0, gate: 'm3', reason: '赶开盘' }, CTX);
  start(KEN, p, 0, 3);
  const o = meetingAlerts([p], R, '2026-12-02');
  assert.deepEqual(o.map((x) => [x.type, x.s.kind, x.reason, x.by]), [['override', 'M3', '赶开盘', 'PD']]);
  assert.equal(meetingTodos(o, KEN).length, 0, '破例的不进待办');
  hold(KEN, p, 'M3', 'cgi');
  assert.deepEqual(meetingAlerts([p], R, '2027-06-01'), []);
  /* 老项目:还没开始的阶段照样提醒;已经开工的不追;归档的不提醒 */
  const old = proj(['cgi'], { created: SINCE - 86_400_000, start: '2026-11-02' });
  old.packages[0].schedule.forEach((r, i) => { r.status = i < 2 ? 'done' : 'todo'; });
  assert.deepEqual(meetingAlerts([old], R, '2026-12-20').map((x) => x.s.kind), ['M3'], 'M1、M2 卡的阶段已经做完,不追');
  /* 老项目的提醒标 soft:总览里提示,不进负责 PM 的待办;新项目的排在老项目前面 */
  const fresh = proj(['cgi'], { start: '2026-12-21' });
  const mix = meetingAlerts([old, fresh], R, '2026-12-20', SINCE);
  assert.deepEqual(mix.map((x) => [x.p.name === old.name ? 'old' : 'new', x.s.kind, !!x.soft]), [['new', 'M1', false], ['new', 'M2', false], ['old', 'M3', true]]);
  assert.deepEqual(meetingTodos(mix, KEN).map((x) => x.s.kind), ['M1', 'M2'], '老项目不进待办');
  /* 完成 / 收尾的项目、归档的不提醒 */
  old.stage = 'complete';
  assert.deepEqual(meetingAlerts([old], R, '2026-12-20'), []);
  old.stage = 'progress';
  old.archived = true;
  assert.deepEqual(meetingAlerts([old], R, '2026-12-20'), []);
});
function planDatesOf(p: Project, pi: number): string[] { return planDates(p.packages[pi], pkgStart(p, p.packages[pi])).map((d) => (d ? localDay(d.start) : '')); }

test('REQ-064 · 规则清洗:M1 / M2 / M3 不能删、至少一条议程;可以新增一种卡阶段的会议;日志词条中英都有', () => {
  const r = JSON.parse(JSON.stringify(R)) as MeetingRules;
  r.sets.persp = r.sets.persp.filter((t) => t.key !== 'M3');
  let v = validateMeetingRules(r);
  assert.ok(!v.ok && /M3 不能删/.test(v.error));
  const r2 = JSON.parse(JSON.stringify(R)) as MeetingRules;
  r2.sets.anim[0].agenda = [];
  v = validateMeetingRules(r2);
  assert.ok(!v.ok && /至少要有一条议程/.test(v.error));
  /* PD 新增一种会议,和 M3 一样卡阶段 */
  const r3 = JSON.parse(JSON.stringify(R)) as MeetingRules;
  r3.sets.persp.push({ key: 'x-color', zh: '色彩确认会', en: 'Colour review', whenZh: '后期前', whenEn: 'Before post', whoZh: 'PM', whoEn: 'PM', outZh: '', outEn: '', gate: 'm3', agenda: [{ id: 'c1', zh: '色调', en: 'Tone' }] });
  r3.mergeM1M2 = false; r3.remindDays = 5;
  v = validateMeetingRules(r3);
  assert.ok(v.ok);
  if (!v.ok) return;
  assert.deepEqual([v.rules.mergeM1M2, v.rules.remindDays], [false, 5]);
  const p = proj(['cgi']);
  assert.deepEqual(planSessions(p, v.rules).map((x) => x.kind), ['M1', 'M2', 'x-color', 'M3']);
  assert.deepEqual(missingMeetings(p, p.packages[0], stageIdx(p, 0, 3), v.rules).find((x) => x.gate === 'm3')!.kinds, ['M3', 'x-color']);
  /* 给人看的提示里写会议的名称,不写内部标识 */
  const missX = missingMeetings(p, p.packages[0], stageIdx(p, 0, 3), v.rules).filter((x) => x.gate === 'm3');
  assert.equal(blockReason(missX, 'zh'), '先开 M3、「色彩确认会」 会议并记录,才能开始这个阶段');
  assert.equal(blockReason(missX, 'en'), 'Hold and record meeting M3, “Colour review” before starting this stage');
  /* 可选会议库的标识不能和 M1 / M2 / M3 撞 */
  const r4 = JSON.parse(JSON.stringify(R)) as MeetingRules;
  r4.library[0].key = 'M1';
  assert.ok(!validateMeetingRules(r4).ok);
  /* 坏数据回落到出厂值 */
  const d = validateMeetingRules(null);
  assert.ok(d.ok && d.rules.sets.persp.length === 3);
  for (const k of ['meet.record', 'meet.edit', 'meet.agenda', 'meet.add', 'meet.remove', 'meet.pkgs', 'meet.override', 'meet.gateRow', 'meet.rules']) {
    assert.ok(LOG_MSG[k] && LOG_MSG[k][0] && LOG_MSG[k][1] && !/[㐀-鿿]/.test(LOG_MSG[k][1]), k);
  }
});
