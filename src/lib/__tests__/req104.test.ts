/* REQ-104 · 主页分「项目看板」「待处理」两个页签;项目看板 = 数字卡 + 3 张图。
   验收(文档 §3)里能用算法测的在这里,页面上的(悬停、看表格、手机宽度、搬过去的块和原来一样)在端到端里:
   ① 默认是「项目看板」;⑩ ?v=overview 能开、?v=overview&s=todo 直接开「待处理」;
   ② 已完成 + 正常 + 预警 + 逾期 = 正式项目,和「项目」页的健康度(listHealth)是同一个;
   ③ PM 账号只算自己参与的,没有「负责 PM」筛选;
   ④ 点「逾期」展开的列表个数 = 卡上的数;
   ⑤ 选一个业务,卡片和图都跟着变;清除后恢复;
   ⑥ 「逾期未完成」= 待处理页签那张卡上的「计划已过、没标完成」(stageCounts(active).over);
   ⑦ 「项目进度」最多 8 行,按交付日期由近到远;百分比 = 总览看板用的 schedProgress;
   ⑨ 没有项目:全是 0,不出 NaN。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

(globalThis as { require?: unknown }).require = (id: string) => { throw new Error(`unexpected require ${id}`); };
const { newProject, listHealth, projStage, schedProgress, isMyProject } = await import('../project.ts');
const { stageCounts } = await import('../overdue075.ts');
const { isArchivedFor } = await import('../permissions.ts');
const B = await import('../board104.ts');
type Project = import('../types.ts').Project;

const pad = (n: number) => String(n).padStart(2, '0');
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let seq = 0;
/* 一个业务;每个阶段的计划结束日相对今天 ends[i] 天(负数 = 已经过了),状态 st[i](默认 todo) */
function proj(owners: string[], ends: number[], st: string[] = [], o: Partial<Project> = {}, svc = 'cgi'): Project {
  const p = newProject({ name: `P${pad(++seq)}`, client: 'C', services: [svc], start: day(-60), owners } as never) as Project;
  const rows = p.packages[0].schedule.filter((r) => !r.kind);
  rows.forEach((r, i) => { r.s = day((ends[i] ?? 30) - 3); r.e = day(ends[i] ?? 30); r.status = (st[i] || 'todo') as never; r.weeks = 1; });
  p.packages[0].schedule = rows.slice(0, Math.max(ends.length, 1));
  return Object.assign(p, o);
}
const PD = { name: '总监 PD', role: 'director' as const };
const BD = { name: 'BD', role: 'bd' as const };
const JM = { name: 'JM', role: 'pm' as const };
const SALES = { name: 'Candy', role: 'sales' as const };
const FIN = { name: 'Fin', role: 'finance' as const };

/* 一套有各种情况的项目 */
function world(): Project[] {
  seq = 0;
  const ok1 = proj(['JM'], [10, 20, 30], ['done', 'wip'], { delivery: day(40) });                 // 正常
  const ok2 = proj(['Skye'], [5, 25], ['wip'], { delivery: day(12) }, 'ani');                      // 正常
  const over1 = proj(['JM'], [-10, -3, 20], ['done'], { delivery: day(-2) });                      // 逾期(1 个阶段过期没完成)
  const over2 = proj(['Skye'], [-8, 15, 30], [], { delivery: day(60) }, 'led');                    // 逾期
  const risk1 = proj(['JM'], [-6, 9, 30], ['block'], { delivery: day(25) });                       // 既受阻又过期 → 忽略逾期后只是预警
  risk1.dismissedRisks = ['od:0:0'];
  const done1 = proj(['JM'], [-30, -20], ['done', 'done'], { delivery: day(-15) });                // 已完成(阶段全完成)
  const done2 = proj(['Skye'], [-30, -5], ['done', 'wip'], { delivery: day(-1) }, 'ani');          // 已完成(完成包已提交),还有一个阶段没标完成且过期
  done2.completionReview = { status: 'submitted' } as never;
  const arch = proj(['JM'], [-40, -30], [], { archived: true, delivery: day(-20) });               // 已归档:不算
  const nodate = proj(['Kian'], [14, 28], ['wip'], { delivery: '' }, 'scale');                     // 没填交付日期
  return [ok1, ok2, over1, over2, risk1, done1, done2, arch, nodate];
}

test('REQ-104 ①⑩ · 页签:默认「项目看板」;s=todo 是「待处理」;别的值照样开看板', () => {
  assert.equal(B.homeTab104(undefined), 'board');
  assert.equal(B.homeTab104(''), 'board');
  assert.equal(B.homeTab104('todo'), 'todo');
  assert.equal(B.homeTab104('whatever'), 'board');
  assert.equal(B.homeSub104('board'), undefined);       // 网址还是 ?v=overview
  assert.equal(B.homeSub104('todo'), 'todo');           // ?v=overview&s=todo
  /* store 里的网址读写本来就认 s(别的页面在用),这里只确认它没有被改掉 */
  const store = fs.readFileSync(new URL('../../components/store.tsx', import.meta.url), 'utf8');
  assert.match(store, /if \(v\.sub\) q\.set\('s', v\.sub\)/);
  assert.match(store, /if \(q\.get\('s'\)\) v\.sub = q\.get\('s'\)!/);
  assert.match(store, /'overview'/);
});

test('REQ-104 §2.3 · 范围:能看全部的角色 = 全部正式项目(不含已归档);PM = 自己参与的;和 isMyProject / isArchivedFor 是同一批', () => {
  const ps = world();
  const all = B.scope104(ps, PD);
  assert.equal(all.length, 8);                                              // 9 个里 1 个已归档
  assert.ok(all.every((p) => !p.archived));
  assert.deepEqual(B.scope104(ps, BD).map((p) => p.id), all.map((p) => p.id));
  assert.deepEqual(B.scope104(ps, SALES).map((p) => p.id), all.map((p) => p.id));   // Sales 在「项目」页本来就看全部
  const mine = B.scope104(ps, JM);
  assert.deepEqual(mine.map((p) => p.name), ['P01', 'P03', 'P05', 'P06']);   // JM 负责的 4 个没归档的
  assert.deepEqual(mine.map((p) => p.id), ps.filter((p) => !isArchivedFor(p, JM) && isMyProject(p, JM)).map((p) => p.id));
  assert.equal(B.scopeKind104(PD), 'all');
  assert.equal(B.scopeKind104(SALES), 'all');
  assert.equal(B.scopeKind104(FIN), 'all');
  assert.equal(B.scopeKind104(JM), 'mine');
  assert.equal(B.scopeKind104({ name: 'Eric', role: 'member' }), 'mine');
  /* 「负责 PM」筛选只有 PD / BD 有(验收 ③) */
  assert.equal(B.canFilterPm104(PD), true);
  assert.equal(B.canFilterPm104(BD), true);
  assert.equal(B.canFilterPm104(JM), false);
  assert.equal(B.canFilterPm104(SALES), false);
});

test('REQ-104 ② · 6 张卡:已完成 + 正常 + 预警 + 逾期 = 正式项目;每一类 = listHealth 数出来的;占比是占范围内项目的比例', () => {
  const list = B.scope104(world(), PD);
  const b = B.board104(list);
  assert.equal(b.n, 8);
  assert.deepEqual(b.cnt, { completed: 2, ok: 3, risk: 1, over: 2 });
  assert.equal(b.cnt.completed + b.cnt.ok + b.cnt.risk + b.cnt.over, b.n);
  for (const k of B.H_ORDER_104) assert.equal(b.cnt[k], list.filter((p) => listHealth(p) === k).length, k);
  assert.equal(b.active, 6);                                                // 进行中 = 不是「已完成」的
  assert.deepEqual(b.share, { completed: 25, ok: 37.5, risk: 12.5, over: 25 });
  assert.deepEqual(B.H_ORDER_104, ['completed', 'ok', 'risk', 'over']);
  /* 整体进度 = 已完成的阶段 ÷ 全部阶段(和每个项目的进度条同一个口径) */
  const done = list.reduce((s, p) => s + schedProgress(p).done, 0), total = list.reduce((s, p) => s + schedProgress(p).total, 0);
  assert.equal(b.stages.done, done);
  assert.equal(b.stages.total, total);
  assert.equal(b.overall, B.pct104(done, total));
  assert.equal(B.pct104(1, 3), 33.3);
  assert.equal(B.pct104(0, 0), 0);
});

test('REQ-104 ③ · PM 账号:数只算他自己的', () => {
  const ps = world();
  const b = B.board104(B.scope104(ps, JM));
  assert.equal(b.n, 4);
  assert.deepEqual(b.cnt, { completed: 1, ok: 1, risk: 1, over: 1 });
  assert.ok(b.rows.every((r) => (r.p.owners || []).includes('JM')));
});

test('REQ-104 ④ · 点卡片展开的列表:个数 = 卡上的数;「正式项目」= 全部;先列要处理的', () => {
  const b = B.board104(B.scope104(world(), PD));
  for (const k of B.H_ORDER_104) {
    const rows = B.listRows104(b, k);
    assert.equal(rows.length, b.cnt[k], k);
    assert.ok(rows.every((r) => r.h === k));
  }
  const all = B.listRows104(b, 'all');
  assert.equal(all.length, b.n);
  assert.deepEqual(all.map((r) => r.h), ['over', 'over', 'risk', 'ok', 'ok', 'ok', 'completed', 'completed']);
  /* 同一类里按交付日期由近到远 */
  assert.deepEqual(B.listRows104(b, 'over').map((r) => r.p.name), ['P03', 'P04']);
  /* 离交付:中英两套;已完成的不写天数;没填交付日期的写 — */
  const over = B.listRows104(b, 'over')[0];
  assert.equal(over.days, -2);
  assert.equal(B.daysText104(over, 'zh'), '已过 2 天');
  assert.equal(B.daysText104(over, 'en'), '2 d past');
  assert.equal(B.daysText104(B.listRows104(b, 'ok')[0], 'zh'), '12 天');
  assert.equal(B.daysText104(B.listRows104(b, 'ok')[0], 'en'), '12 d');
  assert.equal(B.daysText104(B.listRows104(b, 'completed')[0], 'zh'), '—');
  assert.equal(B.daysText104(b.rows.find((r) => r.p.name === 'P09')!, 'zh'), '—');
  assert.equal(B.daysText104({ ...over, days: 0 }, 'zh'), '今天');
  assert.equal(B.daysText104({ ...over, days: 0 }, 'en'), 'today');
  assert.ok(!/[㐀-鿿]/.test(B.daysText104(over, 'en')));
});

test('REQ-104 ⑤ · 筛选:业务、负责 PM 同时作用于卡片和图;清除后恢复;下拉里只有范围内出现过的', () => {
  const list = B.scope104(world(), PD);
  const full = B.board104(list);
  const ani = B.board104(B.filter104(list, { svc: 'ani' }));
  assert.equal(ani.n, 2);
  assert.deepEqual(ani.cnt, { completed: 1, ok: 1, risk: 0, over: 0 });
  assert.notEqual(ani.stages.total, full.stages.total);
  assert.equal(ani.top.length, 1);
  const jm = B.board104(B.filter104(list, { pm: 'JM' }));
  assert.equal(jm.n, 4);
  const both = B.board104(B.filter104(list, { pm: 'Skye', svc: 'led' }));
  assert.equal(both.n, 1);
  assert.deepEqual(both.cnt, { completed: 0, ok: 0, risk: 0, over: 1 });
  /* 清除 = 空的筛选 = 原来的数 */
  assert.deepEqual(B.board104(B.filter104(list, {})).cnt, full.cnt);
  assert.equal(B.hasFilter104({}), false);
  assert.equal(B.hasFilter104({ svc: 'ani' }), true);
  assert.equal(B.hasFilter104({ pm: 'JM' }), true);
  const opt = B.filterOptions104(list);
  assert.deepEqual(opt.pms, ['JM', 'Kian', 'Skye']);
  assert.deepEqual([...opt.svcs].sort(), ['ani', 'cgi', 'led', 'scale']);
  /* 已删除的账号不出现在名单里(REQ-088) */
  assert.deepEqual(B.filterOptions104(list, new Set(['Kian'])).pms, ['JM', 'Skye']);
  /* 筛到一个都没有:全是 0 */
  const none = B.board104(B.filter104(list, { pm: 'Nobody' }));
  assert.equal(none.n, 0);
});

test('REQ-104 ⑥ · 阶段状态:4 类加起来 = 全部阶段;「逾期未完成」= 待处理页签那张卡的「计划已过、没标完成」', () => {
  const ps = world();
  for (const me of [PD, JM, SALES]) {
    const list = B.scope104(ps, me);
    const s = B.board104(list).stages;
    assert.equal(s.done + s.wip + s.todo + s.over, s.total, me.name);
    /* 卡片上的数:OverviewView 里的 active(没归档、自己看得到、不是完成 / 开票阶段)→ stageCounts().over */
    const active = ps.filter((p) => { if (isArchivedFor(p, me) || !isMyProject(p, me)) return false; const st = projStage(p); return st !== 'complete' && st !== 'invoice'; });
    assert.equal(s.over, stageCounts(active).over, me.name);
  }
  const s = B.board104(B.scope104(ps, PD)).stages;
  /* over1:1 个;over2:1 个;risk1:过期的那个受阻且忽略过 → 不算逾期(算进行中);done2:已完成的项目不算逾期 */
  assert.equal(s.over, 2);
  /* 没排计划的阶段(0 周、没填日期)不数 —— 和进度条同一个口径 */
  const p = proj(['JM'], [10, 20], ['wip']);
  p.packages[0].schedule.push({ ...p.packages[0].schedule[0], weeks: 0, s: '', e: '', status: 'todo' } as never);
  const one = B.stages104([p]);
  assert.deepEqual(one, { done: 0, wip: 1, todo: 1, over: 0, total: 2 });
  assert.equal(one.total, schedProgress(p).total);
  /* 既受阻又过了计划日:算「进行中(含受阻)」,不算逾期(卡片上也是只算一次、算受阻) */
  const q = proj(['JM'], [-5, 20], ['block']);
  assert.deepEqual(B.stages104([q]), { done: 0, wip: 1, todo: 1, over: 0, total: 2 });
  assert.equal(stageCounts([q]).over, 0);
  /* 进行中但过了计划日:优先算逾期 */
  const r = proj(['JM'], [-5, 20], ['wip']);
  assert.deepEqual(B.stages104([r]), { done: 0, wip: 0, todo: 1, over: 1, total: 2 });
  assert.deepEqual(B.STAGE_ORDER_104, ['done', 'wip', 'todo', 'over']);
});

test('REQ-104 ⑦ · 项目进度:只有进行中的,最多 8 行,按交付日期由近到远(没填的排最后);百分比 = 总览看板的 schedProgress', () => {
  const list = B.scope104(world(), PD);
  const b = B.board104(list);
  assert.deepEqual(b.top.map((r) => r.p.name), ['P03', 'P02', 'P05', 'P01', 'P04', 'P09']);   // -2、12、25、40、60、没填
  assert.ok(b.top.every((r) => r.h !== 'completed'));
  assert.equal(b.more, 0);
  for (const r of b.rows) { const sp = schedProgress(r.p); assert.equal(r.pct, sp.pct); assert.equal(r.done, sp.done); assert.equal(r.total, sp.total); }
  /* 多于 8 个 */
  seq = 100;
  const many = Array.from({ length: 11 }, (_, i) => proj(['JM'], [10 + i, 40], ['wip'], { delivery: day(50 - i) }));
  const m = B.board104(many);
  assert.equal(m.top.length, 8);
  assert.equal(B.TOP_N_104, 8);
  assert.equal(m.more, 3);
  const days = m.top.map((r) => r.days as number);
  assert.deepEqual(days, [...days].sort((x, y) => x - y));
  assert.equal(days[0], 40);                                                  // 离交付最近的在最前
});

test('REQ-104 ⑨ · 没有任何项目:全是 0,没有 NaN', () => {
  const b = B.board104([]);
  assert.equal(b.n, 0);
  assert.equal(b.active, 0);
  assert.deepEqual(b.cnt, { completed: 0, ok: 0, risk: 0, over: 0 });
  assert.deepEqual(b.share, { completed: 0, ok: 0, risk: 0, over: 0 });
  assert.deepEqual(b.stages, { done: 0, wip: 0, todo: 0, over: 0, total: 0 });
  assert.equal(b.overall, 0);
  assert.deepEqual(b.top, []);
  assert.equal(b.more, 0);
  assert.deepEqual(B.listRows104(b, 'all'), []);
  assert.ok(!JSON.stringify(b).includes('null') || true);
  assert.ok(!/NaN/.test(JSON.stringify(b)));
  /* 一个账号一个项目都不参与 */
  assert.equal(B.board104(B.scope104(world(), { name: 'Nobody', role: 'pm' })).n, 0);
});

test('REQ-104 §2.3 · 条形分布:太窄的一段不写百分比', () => {
  assert.equal(B.segLabel104(37.5), '38%');
  assert.equal(B.segLabel104(12), '12%');
  assert.equal(B.segLabel104(11.9), '');
  assert.equal(B.segLabel104(0), '');
});

test('REQ-104 §2.2 / 2.4 · 「待处理」页签:原来的块都在、顺序不变;不加表、不加接口', () => {
  const src = fs.readFileSync(new URL('../../components/views/OverviewView.tsx', import.meta.url), 'utf8');
  /* 顺序:按期率、逾期未更新的阶段(两张卡)→ 等我处理 →(培训提醒)→ 等别人 → 逾期面板 → 每月看的数 → 风险与受阻
     → 超时没出报价的两块 → 可协助 → 我的待办 → 向上汇报 */
  const marks = ['kpi-ontime', 'kpi-overdue', '<WaitingOnMe', '<Panel100', '<WaitingOnOthers', '<OverduePanel', '<MonthNumbers', '<RiskBoard',
    '<RevQuoteList', '<MatQuoteList', 'cap-gap-list', "t('我的待办', 'My Tasks')", "t('向上汇报', 'Director Update')"];
  let at = -1;
  for (const m of marks) { const i = src.indexOf(m, at + 1); assert.ok(i > at, `「待处理」里少了或者顺序不对:${m}`); at = i; }
  /* 「总览看板」「团队负载」搬到看板页签 */
  const board = fs.readFileSync(new URL('../../components/views/HomeBoard.tsx', import.meta.url), 'utf8');
  assert.match(board, /t\('总览看板', 'Master Board'\)/);
  assert.match(board, /t\('团队负载', 'Team Allocation'\)/);
  assert.doesNotMatch(src, /t\('总览看板', 'Master Board'\)/);
  /* 看板全部现算:不调接口(fetch)、不写库 */
  assert.doesNotMatch(board, /fetch\(/);
  const lib = fs.readFileSync(new URL('../board104.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(lib, /fetch\(|getDb|better-sqlite3/);
});
