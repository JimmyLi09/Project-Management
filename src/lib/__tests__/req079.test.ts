/* REQ-079 · 删除业务只有 PD / BD(取代 REQ-059 §4);原因必填(前后端都拦);入口更明显(界面在端到端里验)。
   验收(文档 §3):PD 能删、不写原因不能删、删后动画从 Job Record / 排期消失、只属于它的清单项进「已移除的项」、日志有原因;
   Sales(Candy)接口 403;负责 PM 删没开工的业务也 403;只剩一个业务时 PD 也删不了;中英。
   JM 1205 定:删除时软件 4 栏表里这个业务的行一起删(同类还有别的份时留给那一份),硬件额外项目行照旧留着。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrate, newProject } from '../project.ts';
import { applyAction, PermissionError, ValidationError } from '../../server/actions.ts';
import { getBuiltinTemplate } from '../templates.ts';
import { setServerJobFormatSource } from '../jobFormat.ts';
import { canRemovePkg, pkgStarted, removalPlan, PKG_LAST_MSG, PKG_PDBD_MSG, PKG_REASON_MSG, PKG_REASON_MAX } from '../pkgRemove.ts';
import { logText } from '../logmsg.ts';
import type { Project } from '../types.ts';

setServerJobFormatSource(() => ({}));
const PD = { name: 'PD', role: 'director' } as never;
const BD = { name: 'BD', role: 'bd' } as never;
const CANDY = { name: 'Candy', role: 'sales' } as never;
const KEN = { name: 'Ken', role: 'pm' } as never;          // 负责 PM
const SKYE = { name: 'Skye', role: 'pm' } as never;        // 后备 PM
const DYLAN = { name: 'Dylan', role: 'member' } as never;
const ACC = { name: 'Fiona', role: 'finance' } as never;
const VIEW = { name: 'Vee', role: 'viewer' } as never;
const CJK = /[㐀-鿿]/;
const act = (u: unknown, p: Project, a: unknown) => applyAction(u as never, p, a as never, { tplForSvc: getBuiltinTemplate });
const mk = (services: string[]) => {
  const p = migrate(newProject({ name: 'T', client: 'C', services, start: '2026-12-07', owners: ['Ken'] } as never));
  p.backupPm = 'Skye';
  return p;
};
const idx = (p: Project, svc: string) => p.packages.findIndex((x) => x.svc === svc);
const isPerm = (msg: string) => (e: Error) => e instanceof PermissionError && e.message === msg;
const isVal = (msg: string) => (e: Error) => e instanceof ValidationError && e.message === msg;

test('REQ-079 验收 1 · PD:不写原因不能删(空白也不行);写了以后动画从 Job Record、排期消失,只属于它的清单项进「已移除的项」,日志有谁 / 哪个业务 / 原因', () => {
  const p = mk(['cgi', 'ani', 'scale', 'led']);
  act(PD, p, { type: 'addJobRow', svc: 'ani', values: { item: 'Animation', detail: '90s walkthrough', qty: '1', note: '' } });   // 填进预填的那一行
  act(PD, p, { type: 'addJobRow', svc: 'ani' });
  const ani = idx(p, 'ani');
  const aniRows = p.jobRecord!.filter((r) => r.svc === 'ani').map((r) => r.id);
  const cgiRows = p.jobRecord!.filter((r) => r.svc === 'cgi').map((r) => r.id);
  /* 动画的清单项都和效果图共用(只去掉标签);只属于它的项看沙盘模型 */
  const own = p.checklist!.flatMap((g) => g.items).filter((it) => (it.svcs || []).length === 1 && it.svcs![0] === 'ani').length;
  assert.equal(aniRows.length, 2);
  const plan = removalPlan(p, ani);
  assert.deepEqual(plan, { rows: aniRows, stages: p.packages[ani].schedule.length, own, hw: false, sameLeft: false }, '确认框上写的数');
  for (const reason of [undefined, '', '   ']) {
    assert.throws(() => act(PD, p, { type: 'removeServicePackage', pkg: ani, reason }), isVal(PKG_REASON_MSG), String(reason));
  }
  assert.equal(p.packages.length, 4, '没写原因:什么都没动');
  act(PD, p, { type: 'removeServicePackage', pkg: ani, reason: '客户取消动画' });
  assert.deepEqual(p.packages.map((x) => x.svc), ['cgi', 'scale', 'led']);
  assert.ok(!p.services!.includes('ani'));
  assert.ok(!p.checklist!.flatMap((g) => g.items).some((it) => (it.svcs || []).includes('ani')), '清单上不再标动画');
  assert.deepEqual(p.jobRecord!.filter((r) => r.svc === 'ani'), [], 'Job Record 里动画的 4 栏行一起删了');
  assert.deepEqual(p.jobRecord!.filter((r) => r.svc === 'cgi').map((r) => r.id), cgiRows, '别的业务的行不动');
  /* 沙盘模型:只属于它的项进「已移除的项」(可恢复) */
  const sc = idx(p, 'scale');
  const scOwn = removalPlan(p, sc).own;
  assert.ok(scOwn > 0);
  act(PD, p, { type: 'removeServicePackage', pkg: sc, reason: '客户不做沙盘' });
  assert.equal((p.checklistRemoved || []).length, own + scOwn, '只属于它的项进「已移除的项」');
  assert.ok(p.checklistRemoved!.every((x) => x.by === 'PD'));
  const lg = p.log.find((l) => l.k === 'pkg.removeWhyRows' && l.p!.svc === 'ani')!;
  assert.ok(lg, '日志');
  assert.equal(lg.by, 'PD');
  assert.deepEqual([lg.p!.svc, lg.p!.reason, lg.p!.n], ['ani', '客户取消动画', 2]);
  assert.equal(logText(lg as never, 'zh'), '删除业务 动画，原因：客户取消动画（Job Record 一起删了 2 行）');
  assert.ok(!CJK.test(logText({ ...lg, p: { ...lg.p, reason: 'client cancelled' } } as never, 'en')), logText(lg as never, 'en'));
  /* BD 一样能删;原因最多 200 字 */
  act(BD, p, { type: 'removeServicePackage', pkg: idx(p, 'led'), reason: 'x'.repeat(300) });
  const lb = p.log.find((l) => l.k === 'pkg.removeWhy')!;
  assert.equal(String(lb.p!.reason).length, PKG_REASON_MAX);
});

test('REQ-079 · 硬件业务、同类还有别的份:4 栏行 / 额外项目行照旧留着(REQ-053),确认框也这么写', () => {
  const p = mk(['cgi', 'led', 'led', 'ani', 'ani']);
  const [led1, led2] = p.packages.filter((x) => x.svc === 'led');
  act(PD, p, { type: 'addJobRow', svc: 'led', pk: led2.id, values: { item: 'Maintenance', detail: '', qty: '1 yr', note: '' } });
  const pl = removalPlan(p, p.packages.indexOf(led2));
  assert.deepEqual([pl.rows, pl.hw], [[], true]);
  act(PD, p, { type: 'removeServicePackage', pkg: p.packages.indexOf(led2), reason: '客户减了一块屏' });
  const kept = p.jobRecord!.find((r) => r.item === 'Maintenance')!;
  assert.ok(kept && kept.pk === undefined, '额外项目行留着,归到第一份');
  assert.ok(p.packages.includes(led1));
  /* 两份动画删一份:行留给另一份 */
  const aniRows = p.jobRecord!.filter((r) => r.svc === 'ani').length;
  const a2 = p.packages.map((x, i) => (x.svc === 'ani' ? i : -1)).filter((i) => i >= 0)[1];
  assert.deepEqual([removalPlan(p, a2).rows, removalPlan(p, a2).sameLeft], [[], true]);
  act(PD, p, { type: 'removeServicePackage', pkg: a2, reason: '只要一部动画' });
  assert.equal(p.jobRecord!.filter((r) => r.svc === 'ani').length, aniRows);
  assert.equal(p.log[0].k, 'pkg.removeWhy');
});

test('REQ-079 验收 2 / 3 · Sales(Candy)、负责 PM(业务还没开工)、后备 PM、成员、Finance、只读:看不到入口,接口 403', () => {
  const p = mk(['cgi', 'ani']);
  const ani = idx(p, 'ani');
  assert.equal(pkgStarted(p, ani), false, '动画还没开工(REQ-059 时负责 PM 能删)');
  for (const u of [PD, BD]) assert.deepEqual(canRemovePkg(u, p, ani), { show: true, ok: true });
  for (const u of [CANDY, KEN, SKYE, DYLAN, ACC, VIEW]) {
    assert.deepEqual(canRemovePkg(u, p, ani), { show: false, ok: false, why: PKG_PDBD_MSG });
    /* Finance、只读在权限表上本来就不能改 Job Record,先被那一道拦下(也是 403) */
    const want = u === ACC || u === VIEW ? (e: Error) => e instanceof PermissionError : isPerm(PKG_PDBD_MSG);
    assert.throws(() => act(u, p, { type: 'removeServicePackage', pkg: ani, reason: '客户取消动画' }), want, JSON.stringify(u));
  }
  assert.deepEqual(p.packages.map((x) => x.svc), ['cgi', 'ani'], '一个都没删掉');
  assert.ok(!p.log.some((l) => String(l.k || '').startsWith('pkg.remove')));
  /* 不写原因的也是先 403(没权限的人不提示「写原因」) */
  assert.throws(() => act(CANDY, p, { type: 'removeServicePackage', pkg: ani }), isPerm(PKG_PDBD_MSG));
  /* Sales、PM 照旧能删一行(不是最后一行)、加业务 */
  act(CANDY, p, { type: 'addServicePackage', svc: 'tv', patch: {}, asNew: true });
  act(KEN, p, { type: 'addJobRow', svc: 'cgi' });
  act(KEN, p, { type: 'removeJobRow', id: p.jobRecord!.filter((r) => r.svc === 'cgi').pop()!.id });
});

test('REQ-079 验收 4 · 只剩一个业务:PD 也不能删,提示「至少保留一个业务」;已关闭的售前记录只读', () => {
  const p = mk(['cgi']);
  assert.deepEqual(canRemovePkg(PD, p, 0), { show: true, ok: false, why: PKG_LAST_MSG, last: true });
  assert.throws(() => act(PD, p, { type: 'removeServicePackage', pkg: 0, reason: '客户取消' }), isVal(PKG_LAST_MSG));
  assert.throws(() => act(CANDY, p, { type: 'removeServicePackage', pkg: 0, reason: '客户取消' }), isPerm(PKG_PDBD_MSG), 'Sales 还是 403');
  /* 最后一行也删不了(PD 在界面上点最后一行 × 会弹删除业务的框;这里只剩一个业务,所以是提示) */
  assert.throws(() => act(PD, p, { type: 'removeJobRow', id: p.jobRecord!.find((r) => r.svc === 'cgi')!.id }), /至少保留一行/);
  const q = mk(['cgi', 'ani']);
  q.approach = { status: 'lost' } as never;
  assert.equal(canRemovePkg(PD, q, 1).show, false);
});

test('REQ-079 验收 5 · 新文案中英两套', () => {
  for (const m of [PKG_PDBD_MSG, PKG_REASON_MSG, PKG_LAST_MSG]) {
    const [, zh, en] = /^(.*[㐀-鿿]) \/ (.+)$/.exec(m) || [];
    assert.ok(zh && en && !CJK.test(en), m);
  }
});
