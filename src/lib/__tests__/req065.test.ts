/* REQ-065 · 修改记录:一轮记一条(含各方意见)、标原因、重点标注、记内部错误数。
   重点:REQ-063 的老记录原样计轮次 / 收费,新记录接着往后编;收费规则不变(1、2 轮免费,3 轮 E5,4 轮起收费)。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-065-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const { DEFAULT_REV_RULES, clientRounds, countCharged, dueItems, needsReasonMeeting, roundMap } = await import('../revisions.ts');
const RR = await import('../revRounds.ts');
const {
  CAUSES, DEFAULT_ROUND_RULES, STATUS, canStartRound, commentParts, dueMs, feeTag, isRound, lateOpen, mailBVars, missingSources, monthStats, nextRoundNo,
  pastDue, prevMonth, roundAlerts, roundTodos, srcOfCauses, summary, validateRoundRules,
} = RR;
const { mailTpl, renderMail } = await import('../mailTpl.ts');
const { applyAction } = await import('../../server/actions.ts');
const { ACTION_MODULE } = await import('../permTable.ts');
const { LOG_MSG } = await import('../logmsg.ts');
const { trimPackage } = await import('../../server/fragments.ts');
type Project = import('../types.ts').Project;
type Revision = import('../revisions.ts').Revision;

const PD = { name: 'PD', role: 'director' as const };
const FW = { name: 'FW', role: 'director' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const JASON = { name: 'Jason', role: 'pm' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const DYLAN = { name: 'Dylan', role: 'member' as const };
const USERS = [PD, KEN, JASON, SALLY];
const CTX = { rev: DEFAULT_REV_RULES, round: DEFAULT_ROUND_RULES };
const CJK = /[㐀-鿿]/;
const err = (n: string, re?: RegExp) => (e: Error) => e.constructor.name === n && (!re || re.test(e.message));
let seq = 0;
const proj = (svcs = ['cgi']): Project => newProject({ name: `R${++seq}`, client: 'C', services: svcs, start: '2026-12-01', owners: ['Ken'] } as never);
const revs = (p: Project, pi = 0) => (p.packages[pi].revisions || []) as Revision[];
const last = (p: Project, pi = 0) => revs(p, pi)[revs(p, pi).length - 1];
function start(u: typeof KEN | typeof PD, p: Project, o: { sample?: string; date?: string; dueDate?: string; dueTime?: string; pkg?: number } = {}) {
  applyAction(u, p, { type: 'roundStart', pkg: o.pkg ?? 0, sample: o.sample ?? '第 1 版小样', date: o.date ?? '2026-12-01', dueDate: o.dueDate ?? '2026-12-05', dueTime: o.dueTime ?? '' }, CTX);
  return last(p, o.pkg ?? 0);
}
const say = (u: typeof KEN, p: Project, r: Revision, src: string, text: string, date = '2026-12-02') => applyAction(u, p, { type: 'roundComment', pkg: 0, id: r.id, src, text, date }, CTX);
function finish(u: typeof KEN, p: Project, r: Revision, errors = 0) {
  if (!commentParts(r).length) say(u, p, r, 'dev', 'ok');
  applyAction(u, p, { type: 'roundSend', pkg: 0, id: r.id }, CTX);
  applyAction(u, p, { type: 'roundClientOk', pkg: 0, id: r.id }, CTX);
  applyAction(u, p, { type: 'roundDeliver', pkg: 0, id: r.id, errors }, CTX);
}

test('REQ-065 · 默认规则:截止时间 15:00(可选 12 / 15 / 17)、5 个来源、5 个重点标注、4 种原因、4 个状态;中英都有', () => {
  assert.equal(DEFAULT_ROUND_RULES.dueTime, '15:00');
  assert.deepEqual(DEFAULT_ROUND_RULES.dueTimes, ['12:00', '15:00', '17:00']);
  assert.deepEqual(DEFAULT_ROUND_RULES.sources.map((s) => s.zh), ['开发商', '建筑师', '室内设计', '景观', '市场 / 广告']);
  assert.deepEqual(DEFAULT_ROUND_RULES.keyFlags.map((s) => s.zh), ['立面设计大规模修改', '户型 / 平面调整', '景观方案重做', '角度 / 镜头更换', '材质整体更换']);
  for (const x of [...DEFAULT_ROUND_RULES.sources, ...DEFAULT_ROUND_RULES.keyFlags, ...CAUSES, ...STATUS]) assert.ok(x.zh && x.en && !CJK.test(x.en), x.zh);
  assert.deepEqual(CAUSES.map((c) => [c.zh, c.client]), [['客户意见', true], ['客户设计变更', true], ['PM 交代有误', false], ['制作失误', false]]);
  assert.deepEqual(STATUS.map((s) => s.zh), ['收集各方意见', '已发客户确认 · 等回复', '客户已确认 · 制作中', '已出图']);
  /* 原因 → 是否计轮次:含客户原因的计,只有内部原因的不计(JM 1129) */
  assert.equal(srcOfCauses(['client']), 'client');
  assert.equal(srcOfCauses(['design', 'pm', 'prod']), 'client');
  assert.equal(srcOfCauses(['pm']), 'internal');
  assert.equal(srcOfCauses(['pm', 'prod']), 'internal');
});

test('REQ-065 · 开始一轮:轮次自动编号、小样版本和发出日期、截止时间默认 15:00、带出 5 个来源、默认原因「客户意见」', () => {
  const p = proj();
  assert.ok(canStartRound(p.packages[0]));
  assert.equal(nextRoundNo(p.packages[0]), 1);
  const r = start(KEN, p, { sample: '第 1 版小样', date: '2026-12-01', dueDate: '2026-12-05' });
  assert.ok(isRound(r));
  assert.deepEqual([r.v, r.sample, r.date, r.dueDate, r.dueTime, r.status, r.causes, r.src, r.fee, r.by], [2, '第 1 版小样', '2026-12-01', '2026-12-05', '15:00', 'collecting', ['client'], 'client', 'free', 'Ken']);
  assert.deepEqual(r.sources!.map((s) => s.id), ['dev', 'arch', 'id', 'land', 'mkt']);
  assert.equal(roundMap(p.packages[0]).get(r.id), 1);
  assert.equal(p.log![0].k, 'round.start');
  /* 校验 */
  const q = proj();
  assert.throws(() => applyAction(KEN, q, { type: 'roundStart', pkg: 0, sample: ' ', date: '2026-12-01', dueDate: '2026-12-05', dueTime: '' }, CTX), err('ValidationError', /小样版本不能为空/));
  assert.throws(() => applyAction(KEN, q, { type: 'roundStart', pkg: 0, sample: 'v1', date: '2026-12-05', dueDate: '2026-12-01', dueTime: '' }, CTX), err('ValidationError', /不能早于小样发出日期/));
  assert.throws(() => applyAction(KEN, q, { type: 'roundStart', pkg: 0, sample: 'v1', date: '2026-12-01', dueDate: '2026-12-05', dueTime: '25:00' }, CTX), err('ValidationError', /截止时间格式/));
  assert.equal(revs(q).length, 0);
  assert.equal(start(KEN, q, { dueTime: '17:00' }).dueTime, '17:00');
});

test('REQ-065 · 验收:一轮里记开发商、建筑师两段意见 → 景观、室内设计、市场 / 广告还没给意见;同一来源多次给意见接在同一段后面;可以注明「本轮无意见」', () => {
  const p = proj();
  const r = start(KEN, p);
  assert.equal(missingSources(r).length, 5);
  say(KEN, p, r, 'dev', '整体色调偏冷，调暖', '2026-12-02');
  say(KEN, p, r, 'arch', 'Block A 立面格栅间距按图纸修正', '2026-12-03');
  assert.deepEqual(missingSources(r).map((s) => s.zh), ['室内设计', '景观', '市场 / 广告']);
  say(KEN, p, r, 'dev', '入口要更气派', '2026-12-04');
  const dev = r.parts!.find((x) => x.src === 'dev')!;
  assert.equal(dev.text, '整体色调偏冷，调暖\n入口要更气派');
  assert.equal(dev.date, '2026-12-04');
  assert.equal(r.parts!.length, 2, '还是两段');
  applyAction(KEN, p, { type: 'roundNoComment', pkg: 0, id: r.id, src: 'land', on: true }, CTX);
  assert.deepEqual(missingSources(r).map((s) => s.zh), ['室内设计', '市场 / 广告']);
  assert.throws(() => applyAction(KEN, p, { type: 'roundNoComment', pkg: 0, id: r.id, src: 'dev', on: true }, CTX), err('ValidationError', /已经写了意见/));
  applyAction(KEN, p, { type: 'roundNoComment', pkg: 0, id: r.id, src: 'land', on: false }, CTX);
  assert.equal(missingSources(r).length, 3);
  /* PM 给本项目加来源(手写名称);下一轮自动带上 */
  applyAction(KEN, p, { type: 'roundAddSource', pkg: 0, id: r.id, name: '灯光顾问' }, CTX);
  assert.equal(r.sources!.length, 6);
  assert.throws(() => applyAction(KEN, p, { type: 'roundAddSource', pkg: 0, id: r.id, name: '灯光顾问' }, CTX), err('ValidationError', /已经有这个来源/));
  assert.throws(() => say(KEN, p, r, 'nope', 'x'), err('ValidationError', /没有这个来源/));
  assert.throws(() => say(KEN, p, r, 'dev', '  '), err('ValidationError', /意见内容不能为空/));
  finish(KEN, p, r, 3);
  const r2 = start(KEN, p, { sample: '第 2 版小样', date: '2026-12-10', dueDate: '2026-12-14' });
  assert.deepEqual(r2.sources!.map((s) => s.zh), ['开发商', '建筑师', '室内设计', '景观', '市场 / 广告', '灯光顾问']);
  /* 改写一段(收集中才行) */
  say(KEN, p, r2, 'dev', 'typo');
  applyAction(KEN, p, { type: 'roundPartEdit', pkg: 0, id: r2.id, src: 'dev', text: '立面石材调暖' }, CTX);
  assert.equal(r2.parts![0].text, '立面石材调暖');
});

test('REQ-065 · 状态:收集 → 已发客户确认 → 客户已确认 → 已出图;验收:发客户确认后再加意见被拦下,提示记到下一轮;出图不填错误数不能保存', () => {
  const p = proj();
  const r = start(KEN, p);
  assert.throws(() => applyAction(KEN, p, { type: 'roundSend', pkg: 0, id: r.id }, CTX), err('ValidationError', /还没有记任何意见/));
  assert.throws(() => applyAction(KEN, p, { type: 'roundClientOk', pkg: 0, id: r.id }, CTX), err('ValidationError', /先「发客户确认」/));
  say(KEN, p, r, 'dev', '调暖');
  applyAction(KEN, p, { type: 'roundSend', pkg: 0, id: r.id }, CTX);
  assert.deepEqual([r.status, r.sentBy], ['sent', 'Ken']);
  /* 发了之后:不能再加 / 改 / 标无意见 / 加来源 */
  assert.throws(() => say(KEN, p, r, 'arch', '晚到的意见'), err('ValidationError', /记到下一轮.*next round/));
  assert.throws(() => applyAction(KEN, p, { type: 'roundPartEdit', pkg: 0, id: r.id, src: 'dev', text: 'x' }, CTX), err('ValidationError', /记到下一轮/));
  assert.throws(() => applyAction(KEN, p, { type: 'roundNoComment', pkg: 0, id: r.id, src: 'arch', on: true }, CTX), err('ValidationError'));
  assert.throws(() => applyAction(KEN, p, { type: 'roundAddSource', pkg: 0, id: r.id, name: 'x' }, CTX), err('ValidationError'));
  assert.equal(r.parts!.length, 1, '被拦的操作没有留下数据');
  assert.throws(() => applyAction(KEN, p, { type: 'roundSend', pkg: 0, id: r.id }, CTX), err('ValidationError', /已经发过/));
  /* 记到下一轮 */
  applyAction(KEN, p, { type: 'roundLate', pkg: 0, id: r.id, src: 'arch', text: '雨棚加灯带', date: '2026-12-06' }, CTX);
  assert.equal(lateOpen(r).length, 1);
  assert.throws(() => applyAction(KEN, p, { type: 'roundDeliver', pkg: 0, id: r.id, errors: 0 }, CTX), err('ValidationError', /客户确认之后才能/));
  applyAction(KEN, p, { type: 'roundClientOk', pkg: 0, id: r.id }, CTX);
  assert.equal(r.status, 'confirmed');
  /* 出图必须填错误数(整数,可以是 0) */
  for (const bad of [undefined, null, '', 'abc', -1, 1.5, 1000]) {
    assert.throws(() => applyAction(KEN, p, { type: 'roundDeliver', pkg: 0, id: r.id, errors: bad as never }, CTX), err('ValidationError', /内部查出几处错误/), String(bad));
  }
  assert.equal(r.status, 'confirmed');
  assert.ok(!canStartRound(p.packages[0]), '没出图不能开下一轮');
  assert.throws(() => start(KEN, p, { sample: '第 2 版' }), err('ValidationError', /上一轮还没出图/));
  applyAction(KEN, p, { type: 'roundDeliver', pkg: 0, id: r.id, errors: 0 }, CTX);
  assert.deepEqual([r.status, r.errors, r.outBy], ['delivered', 0, 'Ken']);
  /* 下一轮:上一轮晚到的意见自动带过来 */
  const r2 = start(KEN, p, { sample: '第 2 版小样', date: '2026-12-10', dueDate: '2026-12-14' });
  assert.deepEqual(r2.parts!.map((x) => [x.src, x.text, x.date]), [['arch', '雨棚加灯带', '2026-12-06']]);
  assert.equal(lateOpen(r).length, 0);
  assert.equal(r.late![0].movedTo, r2.id);
  assert.throws(() => applyAction(KEN, p, { type: 'roundLate', pkg: 0, id: r2.id, src: 'dev', text: 'x', date: '2026-12-11' }, CTX), err('ValidationError', /还在收集意见/));
});

test('REQ-065 · 验收:新建第 3 轮 → E5;第 4 轮 → Sales 待办;收费规则不变。老记录(REQ-063)原样计轮次,新一轮接着往后编', () => {
  /* 全新项目:1、2 免费,3 是 E5 那一轮(仍免费),4 起收费 */
  const p = proj();
  const fees: string[] = [];
  for (let i = 1; i <= 4; i++) { const r = start(KEN, p, { sample: `第 ${i} 版小样` }); fees.push(`${roundMap(p.packages[0]).get(r.id)}:${r.fee}:${feeTag(roundMap(p.packages[0]).get(r.id), DEFAULT_REV_RULES).tone}`); finish(KEN, p, r); }
  assert.deepEqual(fees, ['1:free:free', '2:free:free', '3:free:e5', '4:due:charge']);
  assert.equal(feeTag(3, DEFAULT_REV_RULES).zh, '第 3 轮 · 发 E5');
  const due = dueItems([p], USERS, DEFAULT_REV_RULES, Date.now());
  assert.deepEqual(due.map((x) => [x.round, x.r.fee]), [[4, 'due']], '第 4 轮进 Sales 待办(沿用 REQ-063)');
  assert.ok(needsReasonMeeting(p.packages[0], DEFAULT_REV_RULES), '客户修改 ≥ 3 轮:原因会提醒照旧');
  /* Sales 出报价 → 待办消失 */
  applyAction(SALLY, p, { type: 'setRevFee', pkg: 0, id: last(p).id, fee: 'quoted' }, CTX);
  assert.equal(dueItems([p], USERS, DEFAULT_REV_RULES, Date.now()).length, 0);
  assert.equal(countCharged([p.packages[0]], '2026-01-01', '2027-12-31').total, 1);

  /* 有老记录的项目:老的 2 轮客户修改 + 1 条内部 → 新开的是第 3 轮(E5) */
  const o = proj();
  applyAction(KEN, o, { type: 'addRevision', pkg: 0, src: 'client', date: '2026-11-01', note: '老 R1' }, CTX);
  applyAction(KEN, o, { type: 'addRevision', pkg: 0, src: 'internal', date: '2026-11-02', note: '老内部' }, CTX);
  applyAction(KEN, o, { type: 'addRevision', pkg: 0, src: 'client', date: '2026-11-03', note: '老 R2' }, CTX);
  const before = JSON.stringify(revs(o));
  assert.ok(canStartRound(o.packages[0]), '只有老记录:可以直接开新一轮');
  assert.equal(nextRoundNo(o.packages[0]), 3);
  const n3 = start(KEN, o, { sample: '第 3 版小样' });
  assert.equal(roundMap(o.packages[0]).get(n3.id), 3);
  assert.equal(feeTag(3, DEFAULT_REV_RULES).tone, 'e5');
  assert.equal(JSON.stringify(revs(o).slice(0, 3)), before, '老记录一个字没动');
  assert.ok(revs(o).slice(0, 3).every((r) => !isRound(r)));
  assert.deepEqual(summary(o.packages[0]), { rounds: 3, byCause: { client: 1, design: 0, pm: 0, prod: 0 }, key: 0, errors: 0, legacy: 3 });
  /* 老记录照样能改 / 删(REQ-063 的动作);新记录不走老的编辑 */
  applyAction(KEN, o, { type: 'editRevision', pkg: 0, id: revs(o)[0].id, note: '老 R1(改)' }, CTX);
  assert.equal(revs(o)[0].note, '老 R1(改)');
  assert.throws(() => applyAction(KEN, o, { type: 'editRevision', pkg: 0, id: n3.id, note: 'x' }, CTX), err('ValidationError', /在卡片上直接改/));
  assert.throws(() => applyAction(KEN, o, { type: 'roundSend', pkg: 0, id: revs(o)[0].id }, CTX), err('ValidationError', /旧记录/));
});

test('REQ-065 · 原因(多选、至少一个):只有内部原因的不计轮次、不收费;含客户原因的照常计。改原因后轮次和收费跟着重排', () => {
  const p = proj();
  const a = start(KEN, p, { sample: 'v1' }); finish(KEN, p, a);
  const b = start(KEN, p, { sample: 'v2' });
  applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: b.id, causes: ['pm'] }, CTX);
  assert.deepEqual([b.src, b.fee, roundMap(p.packages[0]).get(b.id)], ['internal', undefined, undefined]);
  assert.equal(feeTag(undefined, DEFAULT_REV_RULES).zh, '内部原因 · 不计轮次');
  assert.equal(clientRounds(p.packages[0]), 1);
  finish(KEN, p, b, 2);
  const c = start(KEN, p, { sample: 'v3' });
  assert.equal(roundMap(p.packages[0]).get(c.id), 2, '内部那一轮不占轮次:这是第 2 轮');
  /* 混合原因:客户意见 + PM 交代有误 → 照常计轮次(两者都不改变向客户收费的轮数) */
  applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: c.id, causes: ['client', 'pm', 'prod'] }, CTX);
  assert.deepEqual([c.src, roundMap(p.packages[0]).get(c.id)], ['client', 2]);
  assert.throws(() => applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: c.id, causes: [] }, CTX), err('ValidationError', /原因至少选一个/));
  assert.throws(() => applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: c.id, causes: ['nope'] }, CTX), err('ValidationError', /原因至少选一个/));
  assert.deepEqual(c.causes, ['client', 'pm', 'prod'], '没改成');
  /* 把内部那一轮改回客户原因 → 后面的轮次后移 */
  applyAction(PD, p, { type: 'roundEdit', pkg: 0, id: b.id, causes: ['design'] }, CTX);
  assert.deepEqual([roundMap(p.packages[0]).get(b.id), roundMap(p.packages[0]).get(c.id)], [2, 3]);
  assert.deepEqual(summary(p.packages[0]).byCause, { client: 2, design: 1, pm: 1, prod: 1 });
  assert.equal(summary(p.packages[0]).errors, 2);
});

test('REQ-065 · 重点标注、共约几条、截止时间:存在这一轮上;邮件 B 按来源列出各方意见 + 重点标注', () => {
  const p = proj();
  const r = start(KEN, p, { sample: '第 2 版小样', date: '2026-11-23', dueDate: '2026-11-27' });
  say(KEN, p, r, 'dev', '立面石材调暖；泳池边加躺椅');
  say(KEN, p, r, 'arch', 'Block B 立面窗型按新图更新\n入口雨棚加灯带');
  applyAction(KEN, p, { type: 'roundNoComment', pkg: 0, id: r.id, src: 'land', on: true }, CTX);
  applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: r.id, key: '立面设计大规模修改', count: 7, causes: ['client', 'design'] }, CTX);
  assert.deepEqual([r.key, r.count], ['立面设计大规模修改', 7]);
  assert.equal(p.log![0].k, 'round.key');
  assert.throws(() => applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: r.id, count: -1 }, CTX), err('ValidationError', /共约几条/));
  const vars = mailBVars(p.packages[0], r);
  assert.deepEqual(vars, { round: '1', comments: '[Developer]  立面石材调暖；泳池边加躺椅\n[Architect]  Block B 立面窗型按新图更新; 入口雨棚加灯带', key: '立面设计大规模修改', cutoff: '11-27 15:00' });
  const mail = renderMail(mailTpl('B')!.body, vars);
  assert.match(mail, /Round 1 from all parties/);
  assert.match(mail, /\[Developer\] {2}立面石材调暖/);
  assert.match(mail, /★ Major change \/ 重点：立面设计大规模修改/);
  assert.match(mail, /Comments received after 11-27 15:00 will go into the next round/);
  assert.ok(!/\{\{/.test(mail) && !/Landscape/.test(mail), '「本轮无意见」的来源不列');
  /* 去掉重点标注、清空条数 */
  applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: r.id, key: '', count: null }, CTX);
  assert.deepEqual([r.key, r.count], [undefined, undefined]);
  assert.ok(!/Major change/.test(renderMail(mailTpl('B')!.body, mailBVars(p.packages[0], r))));
  /* 截止时间 */
  assert.equal(dueMs(r), new Date('2026-11-27T15:00:00').getTime());
  assert.ok(!pastDue(r, new Date('2026-11-27T14:59:00').getTime()) && pastDue(r, new Date('2026-11-27T15:00:00').getTime()));
});

test('REQ-065 · 权限:负责 PM、PD / BD(含 FW)可以记和改;其他角色 403;撤回一步只有 PD / BD;已出图的只有 PD / BD 能改', () => {
  const p = proj();
  for (const u of [JASON, SALLY, DYLAN]) {
    assert.throws(() => applyAction(u, p, { type: 'roundStart', pkg: 0, sample: 'v1', date: '2026-12-01', dueDate: '2026-12-05', dueTime: '' }, CTX), err('PermissionError'), u.name);
  }
  const r = start(KEN, p);
  for (const u of [JASON, SALLY, DYLAN]) {
    for (const a of [
      { type: 'roundComment', pkg: 0, id: r.id, src: 'dev', text: 'x', date: '2026-12-02' }, { type: 'roundEdit', pkg: 0, id: r.id, key: 'x' },
      { type: 'roundNoComment', pkg: 0, id: r.id, src: 'dev', on: true }, { type: 'roundAddSource', pkg: 0, id: r.id, name: 'x' }, { type: 'roundSend', pkg: 0, id: r.id },
      { type: 'roundClientOk', pkg: 0, id: r.id }, { type: 'roundDeliver', pkg: 0, id: r.id, errors: 0 }, { type: 'roundBack', pkg: 0, id: r.id },
      { type: 'roundLate', pkg: 0, id: r.id, src: 'dev', text: 'x', date: '2026-12-02' },
    ]) assert.throws(() => applyAction(u, p, a as never, CTX), err('PermissionError'), `${u.name} ${a.type}`);
  }
  assert.equal(JSON.stringify(r.parts), '[]');
  /* FW = PD 权限的账号,可以记 */
  say(FW as never, p, r, 'dev', 'FW 记的');
  assert.equal(r.parts![0].by, 'FW');
  finish(KEN, p, r, 1);
  /* 撤回一步:PM 不行,PD 可以;已出图的 PM 不能改 */
  assert.throws(() => applyAction(KEN, p, { type: 'roundBack', pkg: 0, id: r.id }, CTX), err('PermissionError', /只有 PD \/ BD 能撤回/));
  assert.throws(() => applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: r.id, key: 'x' }, CTX), err('PermissionError', /已出图的一轮只有 PD \/ BD 能改/));
  applyAction(PD, p, { type: 'roundEdit', pkg: 0, id: r.id, key: '材质整体更换' }, CTX);
  applyAction(PD, p, { type: 'roundBack', pkg: 0, id: r.id }, CTX);
  assert.deepEqual([r.status, r.errors, r.outAt], ['confirmed', undefined, undefined]);
  applyAction(PD, p, { type: 'roundBack', pkg: 0, id: r.id }, CTX);
  applyAction(PD, p, { type: 'roundBack', pkg: 0, id: r.id }, CTX);
  assert.equal(r.status, 'collecting');
  assert.throws(() => applyAction(PD, p, { type: 'roundBack', pkg: 0, id: r.id }, CTX), err('ValidationError', /已经是第一步/));
  /* 附件只能从上传接口加(浏览器直接发动作不行) */
  assert.throws(() => applyAction(KEN, p, { type: 'roundAttach', pkg: 0, id: r.id, src: 'dev' }, CTX), err('ValidationError', /上传接口/));
  applyAction(KEN, p, { type: 'roundAttach', pkg: 0, id: r.id, src: 'dev' }, { ...CTX, file: { id: 'f1', name: 'markup.pdf', size: 10, by: 'Ken', at: 1 } });
  assert.deepEqual(r.parts![0].files!.map((f) => f.name), ['markup.pdf']);
  assert.throws(() => applyAction(KEN, p, { type: 'deleteRevision', pkg: 0, id: r.id }, CTX), err('ValidationError', /先把附件删掉/));
  assert.throws(() => applyAction(JASON, p, { type: 'roundDetach', pkg: 0, id: r.id, src: 'dev', fileId: 'f1' }, { ...CTX, file: { id: 'f1', name: 'markup.pdf', size: 10, by: 'Ken', at: 1 } }), err('PermissionError'));
  applyAction(KEN, p, { type: 'roundDetach', pkg: 0, id: r.id, src: 'dev', fileId: 'f1' }, { ...CTX, file: { id: 'f1', name: 'markup.pdf', size: 10, by: 'Ken', at: 1 } });
  assert.equal(r.parts![0].files!.length, 0);
  applyAction(KEN, p, { type: 'deleteRevision', pkg: 0, id: r.id }, CTX);
  assert.equal(revs(p).length, 0);
  /* 新动作都在权限表里(REQ-051),日志词条中英都有 */
  for (const k of ['roundStart', 'roundEdit', 'roundComment', 'roundPartEdit', 'roundNoComment', 'roundAddSource', 'roundLate', 'roundSend', 'roundClientOk', 'roundDeliver', 'roundBack', 'roundAttach', 'roundDetach']) assert.equal(ACTION_MODULE[k], 'projects', k);
  for (const k of ['round.start', 'round.edit', 'round.key', 'round.keyOff', 'round.comment', 'round.source', 'round.late', 'round.sent', 'round.ok', 'round.out', 'round.back', 'round.rules']) assert.ok(LOG_MSG[k]?.[0] && LOG_MSG[k]?.[1] && !CJK.test(LOG_MSG[k][1]), k);
});

test('REQ-065 · 提醒和总览的数(REQ-071):过了截止时间还没发确认 → 待办 + 风险;重点标注 → 风险;内部查出错误数、截止后插进来的修改按月算', () => {
  const p = proj();
  const r = start(KEN, p, { date: '2026-12-01', dueDate: '2026-12-05', dueTime: '15:00' });
  say(KEN, p, r, 'dev', 'x');
  const t = (s: string) => new Date(s).getTime();
  assert.deepEqual(roundAlerts([p], t('2026-12-05T14:00:00')), [], '还没到截止时间');
  let al = roundAlerts([p], t('2026-12-05T15:00:00'));
  assert.deepEqual(al.map((x) => [x.type, x.round]), [['unsent', 1]]);
  assert.equal(roundTodos(al, KEN).length, 1);
  assert.equal(roundTodos(al, JASON).length, 0);
  applyAction(KEN, p, { type: 'roundEdit', pkg: 0, id: r.id, key: '景观方案重做' }, CTX);
  al = roundAlerts([p], t('2026-12-06T09:00:00'));
  assert.deepEqual(al.map((x) => x.type).sort(), ['key', 'unsent']);
  applyAction(KEN, p, { type: 'roundSend', pkg: 0, id: r.id }, CTX);
  assert.deepEqual(roundAlerts([p], t('2026-12-06T09:00:00')).map((x) => x.type), ['key'], '发了确认:未发的提醒消失');
  applyAction(KEN, p, { type: 'roundLate', pkg: 0, id: r.id, src: 'arch', text: '晚到', date: '2026-12-06' }, CTX);
  applyAction(KEN, p, { type: 'roundClientOk', pkg: 0, id: r.id }, CTX);
  applyAction(KEN, p, { type: 'roundDeliver', pkg: 0, id: r.id, errors: 3 }, CTX);
  assert.deepEqual(roundAlerts([p], t('2026-12-20T09:00:00')), [], '出图后重点标注的提醒消失');
  /* 归档 / 完成的项目不提醒 */
  const m = localMonth(r.outAt!);
  const st = monthStats([p], m);
  assert.deepEqual([st.outs, st.errors, st.avgErrors, st.late], [1, 3, 3, 1]);
  assert.deepEqual(monthStats([p], prevMonth(m)), { outs: 0, errors: 0, avgErrors: null, late: 0 });
  assert.equal(prevMonth('2027-01'), '2026-12');
  const r2 = start(KEN, p, { sample: 'v2', date: '2026-12-10', dueDate: '2026-12-12' });
  finish(KEN, p, r2, 0);
  assert.equal(monthStats([p], m).avgErrors, 1.5, '两次出图共 3 处:平均 1.5');
});
function localMonth(ms: number) { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

test('REQ-065 · 规则清洗:截止时间、来源、重点标注可改;复制项目 / 存片段不带修改记录(沿用 REQ-063)', () => {
  let v = validateRoundRules({ dueTimes: ['09:30', '18:00', 'bad'], dueTime: '18:00', sources: [{ id: 'dev', zh: '开发商', en: 'Developer' }, { id: 'light', zh: '灯光顾问', en: 'Lighting consultant' }], keyFlags: [] });
  assert.ok(v.ok);
  if (v.ok) assert.deepEqual([v.rules.dueTimes, v.rules.dueTime, v.rules.sources.length, v.rules.keyFlags.length], [['09:30', '18:00'], '18:00', 2, 0]);
  v = validateRoundRules({ dueTimes: ['x'] });
  assert.ok(!v.ok && /至少要有一个截止时间/.test(v.error));
  v = validateRoundRules({ sources: [{ id: 'a', zh: '甲' }, { id: 'a', zh: '乙' }] });
  assert.ok(!v.ok && /意见来源/.test(v.error));
  v = validateRoundRules({ sources: [] });
  assert.ok(!v.ok);
  v = validateRoundRules({});
  assert.ok(v.ok && JSON.stringify(v.rules) === JSON.stringify(DEFAULT_ROUND_RULES));
  /* 改了规则只影响以后新建的轮 */
  const p = proj();
  const r = start(KEN, p);
  const custom = { ...CTX, round: { ...DEFAULT_ROUND_RULES, dueTime: '12:00', sources: [{ id: 'dev', zh: '开发商', en: 'Developer' }] } };
  finish(KEN, p, r);
  applyAction(KEN, p, { type: 'roundStart', pkg: 0, sample: 'v2', date: '2026-12-10', dueDate: '2026-12-12', dueTime: '' }, custom);
  assert.equal(last(p).dueTime, '12:00');
  assert.equal(r.sources!.length, 5, '已有的轮不变');
  const copy = trimPackage(JSON.parse(JSON.stringify(p.packages[0])), 'entire');
  assert.ok(copy.revisions === undefined && p.packages[0].revisions!.length === 2);
});
