/* REQ-066 · 清单与排期:资料版本、设计变更处理、延期记录、阶段可以重合。
   重点:老排期(没有 starts)读出来和原来一模一样;延期天数只按交付日期推后算;已完成的阶段不被顺延;
   权限前后端都拦(这里是后端:PermissionError = 接口 403,ValidationError = 400)。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-066-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject, planDates, pkgStart } = await import('../project.ts');
const { deriveSchedules } = await import('../../features/schedule-planner/domain/schedule.ts');
const OV = await import('../../features/schedule-planner/domain/overlap.ts');
const { effectiveSchedules, extendStage, maxExtendAlone, overlapWithNext, overlapsOf, packRanges, pruneStarts, rangesOf, setRangeEnd, setRangeStart, startsValid } = OV;
const D = await import('../delays.ts');
const {
  DELAY_REASONS, basisItems, basisVars, calDelivery, calOverlaps, changesOf, dcMailKey, delaysOf, howText, lockBaseline, matAlerts, matQuoteTodos, matTodos,
  monthDelays, needsDelayReason, pendingChanges, pkgDelays, planErrText, slipDays, sumDelays, tryAdjust, versionsOf,
} = D;
const { rowsFromCalendar } = await import('../scheduleSync.ts');
const { MAIL_TPLS, mailTpl, renderMail } = await import('../mailTpl.ts');
const { applyAction } = await import('../../server/actions.ts');
const { ACTION_MODULE } = await import('../permTable.ts');
const { LOG_MSG } = await import('../logmsg.ts');
const { trimPackage } = await import('../../server/fragments.ts');
type Project = import('../types.ts').Project;
type ChecklistItem = import('../types.ts').ChecklistItem;
type LocalDate = import('../../features/schedule-planner/domain/schedule.ts').LocalDate;

const PD = { name: 'PD', role: 'director' as const };
const BD = { name: 'BD', role: 'bd' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const JASON = { name: 'Jason', role: 'pm' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const DYLAN = { name: 'Dylan', role: 'member' as const };
const VIEW = { name: 'Vera', role: 'viewer' as const };
const CJK = /[㐀-鿿]/;
const err = (n: string, re?: RegExp) => (e: Error) => e.constructor.name === n && (!re || re.test(e.message));
const DAY = 86400_000;
let seq = 0;
/* 效果图:3 个阶段各 2 周 —— 12-01 → 12-14 / 12-15 → 12-28 / 12-29 → 01-11 */
const proj = (svcs = ['cgi']): Project => newProject({ name: `Q${++seq}`, client: 'C', services: svcs, start: '2026-12-01', owners: ['Ken'] } as never);
const cal = (p: Project, pi = 0) => p.packages[pi].calendar!;
const sid = (p: Project, i: number, pi = 0) => cal(p, pi).stages[i].id;
const rowOf = (p: Project, i: number, pi = 0) => p.packages[pi].schedule.find((r) => r.id === sid(p, i, pi))!;
const dates = (p: Project, pi = 0) => cal(p, pi).stages.map((_, i) => `${rowOf(p, i, pi).s}→${rowOf(p, i, pi).e}`);
const setStatus = (p: Project, i: number, status: 'todo' | 'wip' | 'done', pi = 0) =>
  applyAction(KEN, p, { type: 'setRowStatus', pkg: pi, idx: p.packages[pi].schedule.findIndex((r) => r.id === sid(p, i, pi)), status });
const save = (u: typeof KEN | typeof PD, p: Project, o: { boundaries?: string[]; starts?: Record<string, string>; delay?: { reason: string; note?: string }; pi?: number; sync?: boolean } = {}) =>
  applyAction(u, p, {
    type: 'saveCalendar', pkg: o.pi ?? 0, stages: cal(p, o.pi ?? 0).stages, boundaries: o.boundaries ?? cal(p, o.pi ?? 0).boundaries,
    starts: o.starts ?? cal(p, o.pi ?? 0).starts, syncDelivery: o.sync ?? true, excludeHolidays: false, ...(o.delay ? { delay: o.delay } : {}),
  } as never);
/* 清单里效果图用得到的第一项;先收一版、标为已确认 */
const item = (p: Project, n = 0): ChecklistItem => p.checklist!.flatMap((g) => g.items).filter((x) => !x.cells)[n];
function confirmed(p: Project, n = 0, date = '2026-12-01'): ChecklistItem {
  const it = item(p, n);
  applyAction(KEN, p, { type: 'addReceipt', item: it.id!, rec: { date, fileName: 'v1.dwg', status: 'confirmed' } });
  assert.equal(it.status, 'confirmed');
  return it;
}
const newVer = (p: Project, it: ChecklistItem, date = '2026-12-10', u: typeof KEN | typeof PD = KEN) =>
  applyAction(u, p, { type: 'addReceipt', item: it.id!, rec: { date, fileName: `v-${date}.dwg`, status: 'received' } });
const handle = (u: typeof KEN | typeof PD | typeof SALLY, p: Project, o: Record<string, unknown>) =>
  applyAction(u, p, { type: 'matHandle', pkg: 0, days: 2, how: 'adjust', cascade: true, ...o } as never);

/* ---------- 阶段可以重合(纯算法) ---------- */

const ST = [{ id: 'a', name: 'P1', tone: 'coral' }, { id: 'b', name: 'P2', tone: 'peach' }, { id: 'c', name: 'P3', tone: 'sage' }];
const B = ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-11'] as LocalDate[];

test('REQ-066 · 老排期(没有 starts)读出来和原来一模一样;不合法的 starts 不认', () => {
  assert.deepEqual(effectiveSchedules(B, ST), deriveSchedules(B, ST));
  assert.deepEqual(effectiveSchedules(B, ST, {}), deriveSchedules(B, ST));
  assert.deepEqual(effectiveSchedules(B, ST, null), deriveSchedules(B, ST));
  /* 晚于结束日 / 早于阶段 01 的开始日 / 格式不对 / 阶段 01 自己:都当没有 */
  for (const bad of [{ b: '2026-12-29' }, { b: '2026-11-30' }, { b: 'tomorrow' }, { a: '2026-12-05' }, { zzz: '2026-12-10' }]) {
    assert.deepEqual(effectiveSchedules(B, ST, bad as never), deriveSchedules(B, ST));
    assert.deepEqual(pruneStarts(B, ST, bad as never), {});
  }
  assert.equal(startsValid(B, ST, { b: '2026-12-29' }), false);
  assert.equal(startsValid(B, ST, { b: '2026-12-10' }), true);
  /* 正好接着上一阶段的,不用记 */
  assert.deepEqual(pruneStarts(B, ST, { b: '2026-12-15' }), {});
  assert.deepEqual(overlapsOf(deriveSchedules(B, ST)), []);
});

test('REQ-066 · P2 的开始日改到 P1 结束之前 → 可以,P1 的结束日不动,算出重合天数', () => {
  const r = setRangeStart(B, ST, null, 1, '2026-12-10');
  assert.ok(!('error' in r));
  if ('error' in r) return;
  assert.deepEqual(r.boundaries, B);                      // 分界点(= 各阶段的结束日)一个没动
  assert.deepEqual(r.starts, { b: '2026-12-10' });
  const s = effectiveSchedules(r.boundaries, ST, r.starts);
  assert.deepEqual(s.map((x) => `${x.start}→${x.end}`), ['2026-12-01→2026-12-14', '2026-12-10→2026-12-28', '2026-12-29→2027-01-11']);
  assert.equal(s[1].duration, 19);
  assert.deepEqual(overlapsOf(s), [{ i: 0, j: 1, from: '2026-12-10', to: '2026-12-14', days: 5 }]);
  assert.equal(overlapWithNext(s, 0), 5);
  assert.equal(overlapWithNext(s, 1), 0);
  /* 也可以往后留空档;改回「接着上一阶段」就不再记 */
  const gap = setRangeStart(B, ST, r.starts, 1, '2026-12-18');
  assert.deepEqual(!('error' in gap) && gap.starts, { b: '2026-12-18' });
  const back = setRangeStart(B, ST, r.starts, 1, '2026-12-15');
  assert.deepEqual(!('error' in back) && back.starts, {});
  /* 不行的:晚于自己的结束日、早于阶段 01 的开始日 */
  assert.deepEqual(setRangeStart(B, ST, null, 1, '2026-12-29'), { error: 'startAfterEnd', index: 1 });
  assert.deepEqual(setRangeStart(B, ST, null, 2, '2026-11-20'), { error: 'beforeFirst', index: 2 });
  /* 阶段 01 的开始日:默认整份平移(重合跟着走);只改它自己时别的都不动 */
  const all = setRangeStart(B, ST, r.starts, 0, '2026-12-03');
  assert.deepEqual(!('error' in all) && [all.boundaries, all.starts], [['2026-12-03', '2026-12-16', '2026-12-30', '2027-01-13'], { b: '2026-12-12' }]);
  const one = setRangeStart(B, ST, r.starts, 0, '2026-12-03', 'one');
  assert.deepEqual(!('error' in one) && [one.boundaries, one.starts], [['2026-12-03', '2026-12-14', '2026-12-28', '2027-01-11'], { b: '2026-12-10' }]);
});

test('REQ-066 · 延长一个阶段:一起顺延 → 交付 +N;只延长这一段 → 和下一段多重合 N 天、交付不变', () => {
  const casc = extendStage(B, ST, null, 0, 2, true);
  assert.deepEqual(!('error' in casc) && [casc.boundaries, casc.starts], [['2026-12-01', '2026-12-16', '2026-12-30', '2027-01-13'], {}]);
  const only = extendStage(B, ST, null, 0, 2, false);
  assert.ok(!('error' in only));
  if ('error' in only) return;
  assert.deepEqual(only.boundaries, ['2026-12-01', '2026-12-16', '2026-12-28', '2027-01-11']);
  assert.deepEqual(only.starts, { b: '2026-12-15' });                                  // 下一阶段的开始日钉在原地
  assert.equal(overlapWithNext(effectiveSchedules(only.boundaries, ST, only.starts), 0), 2);
  /* 已经重合 5 天的,再只延长 2 天 → 重合 7 天 */
  const more = extendStage(B, ST, { b: '2026-12-10' }, 0, 2, false);
  assert.ok(!('error' in more) && overlapWithNext(effectiveSchedules(more.boundaries, ST, more.starts), 0) === 7);
  /* 一起顺延时,后面阶段的重合保持不变 */
  const keep = extendStage(B, ST, { c: '2026-12-20' }, 0, 3, true);
  assert.ok(!('error' in keep));
  if (!('error' in keep)) {
    const s = effectiveSchedules(keep.boundaries, ST, keep.starts);
    assert.deepEqual(s.map((x) => `${x.start}→${x.end}`), ['2026-12-01→2026-12-17', '2026-12-18→2026-12-31', '2026-12-23→2027-01-14']);
    assert.equal(overlapWithNext(s, 1), 9);
  }
  /* 最后一个阶段只延长自己 = 交付日期跟着变 */
  const lastOnly = extendStage(B, ST, null, 2, 4, false);
  assert.deepEqual(!('error' in lastOnly) && lastOnly.boundaries[3], '2027-01-15');
  /* 只延长这一段不能晚于下一阶段的结束日(结束日要一个比一个晚) */
  assert.equal(maxExtendAlone(B, ST, null, 0), 13);
  assert.ok(!('error' in extendStage(B, ST, null, 0, 13, false)));
  assert.deepEqual(extendStage(B, ST, null, 0, 14, false), { error: 'endOrder', index: 1 });
  assert.equal(maxExtendAlone(B, ST, null, 2), null);
  /* 0 天 = 什么都不变 */
  assert.deepEqual(extendStage(B, ST, null, 1, 0, true), { boundaries: B, starts: {} });
});

test('REQ-066 · 已完成的阶段不被顺延;已完成的阶段本身不能再延长', () => {
  /* P3 已完成(少见:后面的阶段先做完了)→ 顺延 P1 时 P2 跟着走、P3 原地不动 */
  const r = extendStage(B, ST, null, 0, 2, true, new Set([2]));
  assert.ok(!('error' in r));
  if ('error' in r) return;
  const s = effectiveSchedules(r.boundaries, ST, r.starts);
  assert.deepEqual(s.map((x) => `${x.start}→${x.end}`), ['2026-12-01→2026-12-16', '2026-12-17→2026-12-30', '2026-12-29→2027-01-11']);
  assert.deepEqual(extendStage(B, ST, null, 1, 2, true, new Set([1])), { error: 'frozen', index: 1 });
  /* 改结束日也一样:后面已完成的不动 */
  const e = setRangeEnd(B, ST, null, 0, '2026-12-20', 'shift', new Set([2]));
  assert.ok(!('error' in e) && effectiveSchedules(e.boundaries, ST, e.starts)[2].end === '2027-01-11');
  assert.deepEqual(setRangeEnd(B, ST, null, 0, '2026-11-30'), { error: 'endBeforeStart', index: 0 });
});

test('REQ-066 · 折回 boundaries + starts:每段至少 1 天,结束日按顺序一个比一个晚', () => {
  const ranges = rangesOf(B, ST, { b: '2026-12-10' })!;
  assert.deepEqual(packRanges(ranges, ST), { boundaries: B, starts: { b: '2026-12-10' } });
  assert.deepEqual(packRanges([{ s: '2026-12-05', e: '2026-12-01' }] as never, ST), { error: 'startAfterEnd', index: 0 });
  assert.deepEqual(packRanges([ranges[0], { s: '2026-12-10', e: '2026-12-14' }] as never, ST), { error: 'endOrder', index: 1 });
  assert.equal(rangesOf(B.slice(0, 3), ST), null);        // 还没排完
  /* 没排完时改日期走原来首尾相接的规矩 */
  assert.deepEqual(setRangeEnd(B.slice(0, 3), ST, null, 2, '2027-01-11'), { boundaries: B, starts: {} });
});

test('REQ-066 · 日历写回阶段行时带上重合(待办 / KPI / 甘特 / 导出读的都是行)', () => {
  const p = proj();
  const pk = p.packages[0];
  const { rows } = rowsFromCalendar(pk.schedule, { ...pk.calendar!, starts: { [sid(p, 1)]: '2026-12-10' } });
  assert.deepEqual(rows.map((r) => `${r.s}→${r.e}`), ['2026-12-01→2026-12-14', '2026-12-10→2026-12-28', '2026-12-29→2027-01-11']);
  assert.equal(rows[1].weeks, 2.7);                        // 19 天
  /* 没有 starts 时和原来一样 */
  assert.deepEqual(rowsFromCalendar(pk.schedule, pk.calendar!).rows.map((r) => `${r.s}→${r.e}`), dates(p));
});

/* ---------- 保存排期:重合、原计划、延期原因 ---------- */

test('REQ-066 · 保存排期带 starts:P2 开始改到 P1 结束之前可以保存;行、待办日期跟着变;交付日期不变', () => {
  const p = proj();
  save(KEN, p, { starts: { [sid(p, 1)]: '2026-12-10', bogus: '2026-12-11', [sid(p, 2)]: '2027-02-01' } });
  assert.deepEqual(cal(p).starts, { [sid(p, 1)]: '2026-12-10' });          // 不认识的阶段、不合法的日期不落库
  assert.deepEqual(dates(p), ['2026-12-01→2026-12-14', '2026-12-10→2026-12-28', '2026-12-29→2027-01-11']);
  assert.deepEqual(calOverlaps(cal(p)).map((o) => [o.i, o.j, o.days]), [[0, 1, 5]]);
  assert.equal(calDelivery(cal(p)), '2027-01-11');
  const pd = planDates(p.packages[0], pkgStart(p, p.packages[0]));
  assert.equal(pd[1]!.start.getDate(), 10);
  /* 再存一次不带 starts(老页面 / 别的入口)→ 回到首尾相接,不留下空的 starts */
  applyAction(KEN, p, { type: 'saveCalendar', pkg: 0, stages: cal(p).stages, boundaries: cal(p).boundaries, excludeHolidays: false } as never);
  assert.equal(cal(p).starts, undefined);
  assert.deepEqual(dates(p), ['2026-12-01→2026-12-14', '2026-12-15→2026-12-28', '2026-12-29→2027-01-11']);
  /* 结束日不按顺序 → 400 */
  assert.throws(() => save(KEN, p, { boundaries: ['2026-12-01', '2026-12-20', '2026-12-18', '2027-01-11'] }), err('ValidationError', /结束日/));
});

test('REQ-066 · 原计划:第一个阶段标为开始时锁定,之后不变;没开始之前怎么改都不算延期、不用选原因', () => {
  const p = proj();
  const pk = p.packages[0];
  assert.equal(pk.plan0, undefined);
  /* 没开始:交付推后 5 天,不用原因,也不记延期 */
  save(KEN, p, { boundaries: ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-16'] });
  assert.equal(pk.plan0, undefined);
  assert.equal(delaysOf(p).length, 0);
  assert.equal(slipDays(pk), 0);
  assert.equal(needsDelayReason(pk, '2027-02-01'), 0);
  /* 开始了 → 锁定 */
  setStatus(p, 0, 'wip');
  assert.equal(pk.plan0!.delivery, '2027-01-16');
  assert.equal(pk.plan0!.kind, 'start');
  assert.equal(pk.plan0!.by, 'Ken');
  assert.deepEqual(pk.plan0!.stages.map((s) => `${s.s}→${s.e}`), ['2026-12-01→2026-12-14', '2026-12-15→2026-12-28', '2026-12-29→2027-01-16']);
  const snap = JSON.stringify(pk.plan0);
  /* 之后再怎么动都不再变 */
  save(KEN, p, { boundaries: ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-18'], delay: { reason: 'internal', note: '人手不够' } });
  setStatus(p, 0, 'done');
  setStatus(p, 1, 'wip');
  assert.equal(JSON.stringify(pk.plan0), snap);
  assert.equal(slipDays(pk), 2);
  /* 另一份业务各管各的 */
  const q = proj(['cgi', 'ani']);
  setStatus(q, 0, 'wip', 1);
  assert.equal(q.packages[0].plan0, undefined);
  assert.ok(q.packages[1].plan0);
  /* 排期没排完的,开始了也先不锁;排完那一刻锁 */
  const r = proj();
  r.packages[0].calendar!.boundaries = r.packages[0].calendar!.boundaries.slice(0, 2);
  assert.equal(lockBaseline(r.packages[0], 'x', 1, 'start'), false);
});

test('REQ-066 · 老项目(已经开始、还没有原计划):第一次动它时把动之前的排期记成原计划', () => {
  const p = proj();
  const pk = p.packages[0];
  pk.schedule[0].status = 'wip';                 // 上线前就在做的项目:没有 plan0
  assert.equal(pk.plan0, undefined);
  /* 第一次动就是把交付往后推 3 天 → 原计划是推之前的 01-11,而且这次要选原因 */
  assert.throws(() => save(KEN, p, { boundaries: ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-14'] }), err('ValidationError', /延期原因/));
  save(KEN, p, { boundaries: ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-14'], delay: { reason: 'client' } });
  assert.equal(pk.plan0!.delivery, '2027-01-11');
  assert.equal(pk.plan0!.kind, 'golive');
  assert.equal(slipDays(pk), 3);
});

test('REQ-066 · 手动改日期让交付日期推后:必须选延期原因;内部必须写原因;提前、不变、只是重合都不用', () => {
  const p = proj();
  const pk = p.packages[0];
  setStatus(p, 0, 'wip');
  const later = ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-14'];
  assert.throws(() => save(KEN, p, { boundaries: later }), err('ValidationError', /延期原因/));
  assert.throws(() => save(KEN, p, { boundaries: later, delay: { reason: 'weather' } }), err('ValidationError', /延期原因/));
  assert.throws(() => save(KEN, p, { boundaries: later, delay: { reason: 'internal', note: '  ' } }), err('ValidationError', /内部.*原因/));
  assert.equal(calDelivery(pk.calendar), '2027-01-11');      // 没存进去
  assert.equal(delaysOf(p).length, 0);
  save(KEN, p, { boundaries: later, delay: { reason: 'internal', note: '渲染机故障停了两天' } });
  assert.equal(calDelivery(pk.calendar), '2027-01-14');
  assert.equal(pk.delivery, '2027-01-14');
  assert.equal(p.delivery, '2027-01-14');
  const d = delaysOf(p)[0];
  assert.deepEqual([d.reason, d.days, d.how, d.from, d.to, d.note, d.by, d.pkg, d.mail], ['internal', 3, 'manual', '2027-01-11', '2027-01-14', '渲染机故障停了两天', 'Ken', pk.id, '']);
  assert.match(d.date, /^\d{4}-\d{2}-\d{2}$/);
  /* 客户设计变更 / 资料逾期:说明选填 */
  save(KEN, p, { boundaries: ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-15'], delay: { reason: 'material' } });
  assert.deepEqual(delaysOf(p).map((x) => [x.reason, x.days]), [['internal', 3], ['material', 1]]);
  /* 交付日期提前 / 不变(只动中间的阶段、加重合):不用原因,也不记 */
  save(KEN, p, { boundaries: ['2026-12-01', '2026-12-14', '2026-12-28', '2027-01-13'] });
  save(KEN, p, { boundaries: ['2026-12-01', '2026-12-16', '2026-12-28', '2027-01-13'], starts: { [sid(p, 1)]: '2026-12-12' } });
  assert.equal(delaysOf(p).length, 2);
  assert.equal(slipDays(pk), 2);
  /* 带了原因但交付没推后:不记 */
  save(KEN, p, { delay: { reason: 'internal', note: 'x' } });
  assert.equal(delaysOf(p).length, 2);
  /* 这份业务的延期记录:新的在上;合计按原因分 */
  assert.deepEqual(pkgDelays(p, pk).map((x) => x.reason), ['material', 'internal']);
  assert.deepEqual(sumDelays(delaysOf(p)), { client: 0, material: 1, internal: 3, total: 4, n: 2 });
  assert.deepEqual(DELAY_REASONS.map((r) => [r.key, r.kpi]), [['client', false], ['material', false], ['internal', true]]);   // 只有内部计入闸门准时率
  for (const lang of ['zh', 'en'] as const) assert.ok(howText(d, lang).length > 5);
  assert.doesNotMatch(howText(d, 'en'), CJK);
});

/* ---------- 资料版本、收到新版本 ---------- */

test('REQ-066 · 资料版本 = 收料记录按日期从早到晚数;已确认的资料再收一版 → 一条待处理的新版本', () => {
  const p = proj();
  const it = confirmed(p);
  assert.deepEqual(versionsOf(it).map((v) => [v.n, v.date]), [[1, '2026-12-01']]);
  assert.equal(changesOf(p).length, 0);                      // 第一版不算「新版本」
  newVer(p, it, '2026-12-10');
  assert.deepEqual(versionsOf(it).map((v) => [v.n, v.date]), [[1, '2026-12-01'], [2, '2026-12-10']]);
  const c = pendingChanges(p)[0];
  assert.deepEqual([c.item, c.ver, c.zh, c.date, c.by, c.done], [it.id, 2, it.zh, '2026-12-10', 'Ken', undefined]);
  assert.equal(it.status, 'received');                       // 新的一版还没确认
  /* 没确认过的资料再收一版:只是版本 +1,不算设计变更 */
  const other = item(p, 1);
  applyAction(KEN, p, { type: 'addReceipt', item: other.id!, rec: { date: '2026-12-02', status: 'received' } });
  applyAction(KEN, p, { type: 'addReceipt', item: other.id!, rec: { date: '2026-12-05', status: 'received' } });
  assert.equal(versionsOf(other).length, 2);
  assert.equal(pendingChanges(p).length, 1);
  /* 补录以前的记录(日期比现有的早)不算新版本 */
  const third = confirmed(p, 2, '2026-12-08');
  applyAction(KEN, p, { type: 'addReceipt', item: third.id!, rec: { date: '2026-12-03', status: 'received' } });
  assert.equal(pendingChanges(p).length, 1);
  /* 记错了:删掉那条收料记录,待处理的新版本跟着撤掉 */
  applyAction(KEN, p, { type: 'removeReceipt', item: it.id!, id: c.rc });
  assert.equal(pendingChanges(p).length, 0);
  assert.equal(it.status, 'confirmed');
});

test('REQ-066 验收 1 · 调整日期 + 一起顺延 2 天 → 交付日期顺延 2 天,延期记录多一条「客户设计变更」', () => {
  const p = proj();
  setStatus(p, 0, 'wip');
  const it = confirmed(p);
  newVer(p, it);
  const c = pendingChanges(p)[0];
  handle(KEN, p, { change: c.id, stage: sid(p, 0), days: 2, how: 'adjust', cascade: true });
  assert.deepEqual(dates(p), ['2026-12-01→2026-12-16', '2026-12-17→2026-12-30', '2026-12-31→2027-01-13']);
  assert.equal(calDelivery(cal(p)), '2027-01-13');
  assert.equal(p.packages[0].delivery, '2027-01-13');
  assert.equal(slipDays(p.packages[0]), 2);
  assert.equal(delaysOf(p).length, 1);
  const d = delaysOf(p)[0];
  assert.deepEqual([d.reason, d.days, d.how, d.extend, d.mail, d.from, d.to, d.what, d.change, d.pkg], ['client', 2, 'adjust.cascade', 2, 'DC.date', '2027-01-11', '2027-01-13', `${it.zh} v2`, c.id, p.packages[0].id]);
  assert.equal(d.whatEn, `${it.en} v2`);
  const done = changesOf(p)[0].done!;
  assert.deepEqual([done.how, done.days, done.cascade, done.delta, done.mail, done.delay, done.by], ['adjust', 2, true, 2, 'DC.date', d.id, 'Ken']);
  assert.equal(pendingChanges(p).length, 0);
  assert.equal(cal(p).version, 1);                           // 排期版本 +1
  /* 同一条不能处理两次 */
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 0) }), err('ValidationError', /已经处理/));
});

test('REQ-066 验收 2 · 只延长这一段 → 和下一段的重合多 2 天,交付日期不变,延期记录多一条 0 天的', () => {
  const p = proj();
  setStatus(p, 0, 'wip');
  const it = confirmed(p);
  newVer(p, it);
  handle(KEN, p, { change: pendingChanges(p)[0].id, stage: sid(p, 0), days: 2, how: 'adjust', cascade: false });
  assert.deepEqual(dates(p), ['2026-12-01→2026-12-16', '2026-12-15→2026-12-28', '2026-12-29→2027-01-11']);
  assert.deepEqual(calOverlaps(cal(p)).map((o) => [o.i, o.j, o.days]), [[0, 1, 2]]);
  assert.equal(calDelivery(cal(p)), '2027-01-11');
  const d = delaysOf(p)[0];
  assert.deepEqual([d.reason, d.days, d.how, d.mail], ['client', 0, 'adjust.only', 'DC.absorb']);   // 交付不变 → DC 用第 4 种写法
  assert.equal(slipDays(p.packages[0]), 0);
  /* 再来一版,又只延长 2 天 → 重合 4 天 */
  it.status = 'confirmed';
  newVer(p, it, '2026-12-12');
  handle(KEN, p, { change: pendingChanges(p)[0].id, stage: sid(p, 0), days: 2, how: 'adjust', cascade: false });
  assert.deepEqual(calOverlaps(cal(p)).map((o) => o.days), [4]);
  assert.equal(delaysOf(p).length, 2);
  /* 只延长这一段超过下一阶段的结束日 → 400,什么都没变 */
  it.status = 'confirmed';
  newVer(p, it, '2026-12-13');
  const before = JSON.stringify(p.packages[0]);
  assert.throws(() => handle(KEN, p, { change: pendingChanges(p)[0].id, stage: sid(p, 0), days: 30, how: 'adjust', cascade: false }), err('ValidationError', /一起顺延/));
  assert.equal(JSON.stringify(p.packages[0]), before);
  assert.equal(pendingChanges(p).length, 1);
});

test('REQ-066 验收 4 · 另外两种处理(保持原日期 / 另开变更单收费)→ 日期不变,延期记录多一条 0 天的', () => {
  for (const how of ['keep', 'charge'] as const) {
    const p = proj();
    setStatus(p, 0, 'wip');
    const it = confirmed(p);
    newVer(p, it);
    const was = dates(p);
    handle(KEN, p, { change: pendingChanges(p)[0].id, stage: sid(p, 1), days: 3, how });
    assert.deepEqual(dates(p), was);
    assert.equal(cal(p).version, 0);
    const d = delaysOf(p)[0];
    assert.deepEqual([d.reason, d.days, d.how, d.mail, d.extend], ['client', 0, how, how === 'keep' ? 'DC.keep' : 'DC.charge', 3]);
    assert.equal(changesOf(p)[0].done!.how, how);
    assert.equal(changesOf(p)[0].done!.delta, 0);
  }
  assert.deepEqual([dcMailKey('adjust', 2), dcMailKey('adjust', 0), dcMailKey('keep', 0), dcMailKey('charge', 0)], ['DC.date', 'DC.absorb', 'DC.keep', 'DC.charge']);
});

test('REQ-066 验收 6 · 已完成的阶段不被顺延;受影响的阶段已完成 → 不能调整日期', () => {
  const p = proj();
  setStatus(p, 0, 'done');
  setStatus(p, 1, 'wip');
  const it = confirmed(p);
  newVer(p, it);
  const c = pendingChanges(p)[0];
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 0), days: 2 }), err('ValidationError', /已经完成/));
  assert.equal(pendingChanges(p).length, 1);
  handle(KEN, p, { change: c.id, stage: sid(p, 1), days: 2, cascade: true });
  assert.deepEqual(dates(p), ['2026-12-01→2026-12-14', '2026-12-15→2026-12-30', '2026-12-31→2027-01-13']);   // P1 一天没动
  /* 后面的阶段已经完成(少见)→ 顺延时跳过它 */
  const q = proj();
  setStatus(q, 2, 'done');
  setStatus(q, 0, 'wip');
  const it2 = confirmed(q);
  newVer(q, it2);
  handle(KEN, q, { change: pendingChanges(q)[0].id, stage: sid(q, 0), days: 2, cascade: true });
  assert.deepEqual(dates(q), ['2026-12-01→2026-12-16', '2026-12-17→2026-12-30', '2026-12-29→2027-01-11']);
  assert.equal(delaysOf(q)[0].days, 0);                      // 交付日期没动 → 0 天
  assert.equal(delaysOf(q)[0].mail, 'DC.absorb');
});

test('REQ-066 · 「收到新版本」一步做完:记一版 + 选处理方式;没排完的排期不能调整日期;0 天也可以', () => {
  const p = proj();
  const it = confirmed(p);
  handle(KEN, p, { item: it.id, rec: { date: '2026-12-09', fileName: 'CAD_v2.dwg' }, stage: sid(p, 1), days: 0, how: 'adjust', cascade: true });
  assert.equal(versionsOf(it).length, 2);
  assert.equal(it.status, 'received');
  assert.equal(changesOf(p).length, 1);
  assert.equal(changesOf(p)[0].done!.delta, 0);
  assert.deepEqual([delaysOf(p)[0].days, delaysOf(p)[0].mail, delaysOf(p)[0].what], [0, 'DC.absorb', `${it.zh} v2`]);
  /* 没确认过的资料不能走「收到新版本」 */
  assert.throws(() => handle(KEN, p, { item: item(p, 1).id, rec: { date: '2026-12-09' }, stage: sid(p, 1) }), err('ValidationError', /已确认/));
  /* 既没有待处理的新版本、也没带新的一版 */
  assert.throws(() => handle(KEN, p, { stage: sid(p, 1) }), err('ValidationError'));
  assert.throws(() => handle(KEN, p, { change: 'nope', stage: sid(p, 1) }), err('ValidationError', /找不到/));
  /* 参数不对 */
  it.status = 'confirmed';
  newVer(p, it, '2026-12-11');
  const c = pendingChanges(p)[0];
  assert.throws(() => handle(KEN, p, { change: c.id, stage: 'nope' }), err('ValidationError', /阶段/));
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 1), how: 'ignore' }), err('ValidationError', /处理方式/));
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 1), days: -1 }), err('ValidationError', /天数/));
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 1), days: 61 }), err('ValidationError', /天数/));
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 1), pkg: 9 }), err('ValidationError'));
  /* 排期没排完:调整日期不行,另外两种可以 */
  cal(p).boundaries = cal(p).boundaries.slice(0, 2);
  assert.throws(() => handle(KEN, p, { change: c.id, stage: sid(p, 1), how: 'adjust' }), err('ValidationError', /排期/));
  handle(KEN, p, { change: c.id, stage: sid(p, 1), how: 'keep' });
  assert.equal(pendingChanges(p).length, 0);
});

test('REQ-066 · 权限(接口 403):只有项目里能改排期的人能处理;Sales / 成员 / 只读 / 别的 PM 都不行;作废延期记录只有 PD / BD', () => {
  const p = proj();
  setStatus(p, 0, 'wip');
  const it = confirmed(p);
  newVer(p, it);
  const c = pendingChanges(p)[0];
  for (const u of [JASON, SALLY, DYLAN, VIEW]) {
    assert.throws(() => handle(u as never, p, { change: c.id, stage: sid(p, 0) }), err('PermissionError'), u.name);
    assert.throws(() => applyAction(u as never, p, { type: 'matReply', change: c.id } as never), err('PermissionError'), u.name);
    assert.throws(() => applyAction(u as never, p, { type: 'saveCalendar', pkg: 0, stages: cal(p).stages, boundaries: cal(p).boundaries, starts: {} } as never), err('PermissionError'), u.name);
  }
  assert.equal(pendingChanges(p).length, 1);
  handle(PD, p, { change: c.id, stage: sid(p, 0), how: 'charge' });          // PD / BD(含 FW)可以
  const d = delaysOf(p)[0];
  /* 已出 revised quotation:Sales、PD / BD 可以;PM、成员不行 */
  for (const u of [KEN, JASON, DYLAN, VIEW]) assert.throws(() => applyAction(u as never, p, { type: 'matQuote', change: c.id } as never), err('PermissionError'), u.name);
  applyAction(SALLY, p, { type: 'matQuote', change: c.id } as never);
  assert.equal(changesOf(p)[0].quote!.by, 'Sally');
  assert.throws(() => applyAction(SALLY, p, { type: 'matQuote', change: c.id } as never), err('ValidationError'));
  /* 作废:只有 PD / BD,必须写原因;作废后不再计数,记录还在 */
  for (const u of [KEN, SALLY, DYLAN]) assert.throws(() => applyAction(u as never, p, { type: 'voidDelay', id: d.id, why: '记错了' } as never), err('PermissionError'), u.name);
  assert.throws(() => applyAction(BD, p, { type: 'voidDelay', id: d.id, why: ' ' } as never), err('ValidationError', /原因/));
  assert.throws(() => applyAction(BD, p, { type: 'voidDelay', id: 'nope', why: 'x' } as never), err('ValidationError'));
  applyAction(BD, p, { type: 'voidDelay', id: d.id, why: '记错了项目' } as never);
  assert.deepEqual([delaysOf(p).length, delaysOf(p)[0].void!.by, delaysOf(p)[0].void!.why], [1, 'BD', '记错了项目']);
  assert.equal(sumDelays(delaysOf(p)).n, 0);
  assert.throws(() => applyAction(BD, p, { type: 'voidDelay', id: d.id, why: 'again' } as never), err('ValidationError'));
  /* 权限表里都登记了模块 */
  for (const k of ['matHandle', 'matReply', 'voidDelay']) assert.equal(ACTION_MODULE[k], 'schedule', k);
  assert.equal(ACTION_MODULE.matQuote, 'projects');
});

test('REQ-066 验收 5 · 收到新版本不处理 → 提醒出现(总览 + 负责 PM 的待办);处理后消失', () => {
  const p = proj();
  const it = confirmed(p);
  const t0 = Date.now();
  assert.deepEqual(matAlerts([p], t0), []);
  newVer(p, it);
  let al = matAlerts([p], t0);
  assert.deepEqual(al.map((a) => [a.type, a.days, a.overdue, a.pi]), [['new', 0, false, 0]]);     // 当天:待办已经有了
  assert.equal(matTodos(al, KEN).length, 1);
  assert.equal(matTodos(al, JASON).length, 0);               // 不是他的项目
  al = matAlerts([p], t0 + 2 * DAY);
  assert.deepEqual(al.map((a) => [a.type, a.days, a.overdue]), [['new', 2, true]]);                // 过了当天:标红「已 2 天」
  handle(KEN, p, { change: pendingChanges(p)[0].id, stage: sid(p, 0), days: 1 });
  assert.deepEqual(matAlerts([p], t0 + 2 * DAY), []);
  /* 归档的项目不提醒;清单项移除了的不提醒 */
  const q = proj();
  const it2 = confirmed(q);
  newVer(q, it2);
  assert.equal(matAlerts([{ ...q, archived: true } as Project], t0).length, 0);
  q.checklist!.forEach((g) => { g.items = g.items.filter((x) => x.id !== it2.id); });
  assert.equal(matAlerts([q], t0).length, 0);
});

test('REQ-066 · 保持原日期:第二天客户还没回复再提醒 PM;另开变更单收费:给 Sales 一条 48 小时的待办', () => {
  const p = proj();
  const it = confirmed(p);
  newVer(p, it);
  handle(KEN, p, { change: pendingChanges(p)[0].id, stage: sid(p, 0), how: 'keep' });
  const c = changesOf(p)[0];
  const t0 = c.done!.at;
  assert.deepEqual(matAlerts([p], t0), []);                                   // 当天不提醒
  let al = matAlerts([p], t0 + DAY);
  assert.deepEqual(al.map((a) => [a.type, a.days]), [['reply', 1]]);
  assert.equal(matTodos(al, KEN).length, 1);
  applyAction(KEN, p, { type: 'matReply', change: c.id } as never);
  assert.equal(c.reply!.by, 'Ken');
  assert.deepEqual(matAlerts([p], t0 + 3 * DAY), []);
  assert.throws(() => applyAction(KEN, p, { type: 'matReply', change: c.id } as never), err('ValidationError'));
  /* 收费 */
  const q = proj();
  const it2 = confirmed(q);
  newVer(q, it2);
  handle(KEN, q, { change: pendingChanges(q)[0].id, stage: sid(q, 0), how: 'charge' });
  const c2 = changesOf(q)[0];
  assert.throws(() => applyAction(KEN, q, { type: 'matReply', change: c2.id } as never), err('ValidationError'));   // 不是「保持原日期」的
  al = matAlerts([q], c2.done!.at + 3600_000);
  assert.deepEqual(al.map((a) => [a.type, a.overdue]), [['quote', false]]);
  assert.equal(matTodos(al, KEN).length, 0);                                  // 这条是 Sales 的
  assert.equal(matQuoteTodos(al, 'Sally', () => null).length, 1);             // 项目没记 Sales:所有 Sales 都看到
  assert.equal(matQuoteTodos(al, 'Sally', () => 'Sam').length, 0);
  assert.equal(matAlerts([q], c2.done!.at + 49 * 3600_000)[0].overdue, true); // 过了 48 小时标红
  assert.equal(matAlerts([q], c2.done!.at + 49 * 3600_000, 72)[0].overdue, false);   // 时限跟着规则设置走
  applyAction(PD, q, { type: 'matQuote', change: c2.id } as never);
  assert.deepEqual(matAlerts([q], c2.done!.at + 49 * 3600_000), []);
});

test('REQ-066 · 资料逾期:超过约定日期才收到 → 自动记一条 0 天的(同一项只记一次);按时收到不记', () => {
  const p = proj();
  const [a, b, c] = [item(p, 0), item(p, 1), item(p, 2)];
  /* a:约定 11-20,填的收到日期 11-25 → 晚 5 天 */
  applyAction(KEN, p, { type: 'editCl', item: a.id!, field: 'date', value: '2026-11-20' });
  applyAction(KEN, p, { type: 'addReceipt', item: a.id!, rec: { date: '2026-11-25', status: 'received' } });
  assert.equal(delaysOf(p).length, 1);
  const d = delaysOf(p)[0];
  assert.deepEqual([d.reason, d.days, d.how, d.lateDays, d.what, d.from, d.to, d.item, d.pkg, d.mail], ['material', 0, 'late', 5, a.zh, '2026-11-20', '2026-11-25', a.id, undefined, '']);
  assert.deepEqual(d.svcs, a.svcs);
  assert.match(howText(d, 'zh'), /晚 5 天/);
  assert.equal(pkgDelays(p, p.packages[0]).length, 1);       // 这项资料效果图用得到 → 效果图的排期页看得到
  /* 退回未收到再收一次:不重复记 */
  applyAction(KEN, p, { type: 'setClStatus', item: a.id!, value: 'pending' });
  applyAction(KEN, p, { type: 'setClStatus', item: a.id!, value: 'received' });
  assert.equal(delaysOf(p).length, 1);
  /* b:约定日期在以后,按时收到 → 不记 */
  applyAction(KEN, p, { type: 'editCl', item: b.id!, field: 'date', value: '2099-01-01' });
  applyAction(KEN, p, { type: 'setClStatus', item: b.id!, value: 'received' });
  assert.equal(delaysOf(p).length, 1);
  /* c:约定日期已过,直接点成已收到(没填收到日期)→ 按今天算晚了几天 */
  applyAction(KEN, p, { type: 'editCl', item: c.id!, field: 'date', value: '2020-01-01' });
  applyAction(KEN, p, { type: 'setClStatus', item: c.id!, value: 'received' });
  assert.equal(delaysOf(p).length, 2);
  assert.ok(delaysOf(p)[1].lateDays! > 365);
  /* 没填约定日期的、标成不适用的:不记 */
  const e = item(p, 3);
  applyAction(KEN, p, { type: 'setClStatus', item: e.id!, value: 'received' });
  const f = item(p, 4);
  applyAction(KEN, p, { type: 'editCl', item: f.id!, field: 'date', value: '2020-01-01' });
  applyAction(KEN, p, { type: 'setClStatus', item: f.id!, value: 'na' });
  assert.equal(delaysOf(p).length, 2);
});

test('REQ-071 · 总览「延期天数(按原因)」:这个月记的延期记录按原因合计,作废的不算', () => {
  const p = proj();
  p.delays = [
    { id: '1', at: 1, by: 'K', date: '2026-12-03', reason: 'client', days: 2, what: 'x', how: 'adjust.cascade' },
    { id: '2', at: 2, by: 'K', date: '2026-12-09', reason: 'client', days: 0, what: 'x', how: 'keep' },
    { id: '3', at: 3, by: 'K', date: '2026-12-20', reason: 'internal', days: 3, what: 'x', how: 'manual' },
    { id: '4', at: 4, by: 'K', date: '2026-12-21', reason: 'internal', days: 9, what: 'x', how: 'manual', void: { at: 5, by: 'PD', why: 'x' } },
    { id: '5', at: 5, by: 'K', date: '2026-11-30', reason: 'material', days: 4, what: 'x', how: 'manual' },
  ];
  assert.deepEqual(monthDelays([p, proj()], '2026-12'), { client: 2, material: 0, internal: 3, total: 5, n: 3 });
  assert.deepEqual(monthDelays([p], '2026-11'), { client: 0, material: 4, internal: 0, total: 4, n: 1 });
  assert.deepEqual(monthDelays([p], '2027-01'), { client: 0, material: 0, internal: 0, total: 0, n: 0 });
});

test('REQ-066 · 邮件:DC 4 种写法都能带出资料名、版本号、阶段、日期;确认节点邮件带出「以 X 月 X 日版为准」', () => {
  const vars = { item: 'landscape plan', rev: 2, stage: 'Mood & angle stage', newDate: '13-Jan', date: '11-Jan' };
  for (const k of ['DC.date', 'DC.absorb', 'DC.keep', 'DC.charge'] as const) {
    const out = renderMail(mailTpl(k)!.body, vars);
    assert.doesNotMatch(out, /\{\{/, k);
    assert.match(out, /rev\. 2/);
    assert.match(out, /第 2 版/);
  }
  assert.match(renderMail(mailTpl('DC.date')!.body, vars), /revised delivery date will be 13-Jan/);
  assert.match(renderMail(mailTpl('DC.absorb')!.body, vars), /delivery date remains 11-Jan/);
  /* 确认节点 */
  const p = proj();
  const a = confirmed(p, 0, '2026-11-03');
  newVer(p, a, '2026-11-17');
  applyAction(KEN, p, { type: 'setClStatus', item: a.id!, value: 'confirmed' });
  confirmed(p, 1, '2026-11-06');
  applyAction(KEN, p, { type: 'addReceipt', item: item(p, 2).id!, rec: { date: '2026-11-08', status: 'received' } });   // 只是收到、没确认 → 不列
  const items = basisItems(p, p.packages[0]);
  assert.deepEqual(items.map((x) => [x.zh, x.ver, x.date]), [[a.zh, 2, '2026-11-17'], [item(p, 1).zh, 1, '2026-11-06']]);
  const tpl = MAIL_TPLS.find((t) => t.key === 'CF.basis')!;
  const out = renderMail(tpl.body, basisVars(items));
  assert.doesNotMatch(out, /\{\{/);
  assert.match(out, /以 11 月 17 日版为准（第 2 版）/);
  assert.match(out, new RegExp(`${a.en.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} — rev\\. 2 \\(17-Nov\\)`));
  assert.ok(tpl.en && tpl.whenEn && tpl.usedEn && !CJK.test(tpl.en + tpl.whenEn + tpl.usedEn));
});

test('REQ-066 · 试算、报错的话、日志词条都有英文;复制项目 / 存模板不带原计划', () => {
  const p = proj();
  setStatus(p, 0, 'wip');
  const t = tryAdjust(p.packages[0], sid(p, 0), 2, true);
  assert.deepEqual(t.ok && [t.from, t.to, t.delta], ['2027-01-11', '2027-01-13', 2]);
  assert.equal(calDelivery(cal(p)), '2027-01-11');           // 试算不改数据
  assert.deepEqual(tryAdjust(p.packages[0], 'nope', 2, true), { ok: false, error: 'noStage' });
  for (const e of ['noCalendar', 'noStage', 'frozen', 'endOrder', 'startAfterEnd', 'beforeFirst', 'endBeforeStart', 'squeezeNext', 'notReady'] as const) {
    assert.ok(planErrText(e, 'zh').length > 4, e);
    assert.doesNotMatch(planErrText(e, 'en'), CJK, e);
  }
  for (const k of ['mat.new', 'mat.handle', 'mat.reply', 'mat.quote', 'delay.add', 'delay.late', 'delay.void', 'plan.lock']) {
    assert.ok(LOG_MSG[k], k);
    assert.doesNotMatch(LOG_MSG[k][1], CJK, k);
  }
  assert.ok(p.packages[0].plan0);
  assert.equal(trimPackage(p.packages[0], 'entire').plan0, undefined);
});
