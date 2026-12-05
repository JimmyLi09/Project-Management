/* REQ-075 ·「未解决风险」改为「逾期未更新的阶段」并按 PM / 项目分组;每月一句延期原因。
   验收(文档 §3)逐条:卡片拆开写逾期 / 受阻 / 本周到期,大数字 = 逾期 + 受阻(JM 1203);按期率说明里的 X = 有逾期阶段的进行中项目数;
   按 PM / 按项目分组每行合计 = 总数;展开按逾期天数排;PM 只看自己(负责或后备)的;忽略一个逾期阶段后数字减 1;
   12 月 4 条延期记录那一句;作废一条后跟着变、只有 2 条写「还看不出规律」;中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';

(globalThis as { require?: unknown }).require = (id: string) => { throw new Error(`unexpected require ${id}`); };
const { newProject, projectHealth, overdueItems } = await import('../project.ts');
const O = await import('../overdue075.ts');
const { stageIssues, stageCounts, groupIssues, sortIssues, pmSees, monthSummary, monthSentence, monthRows, bizsOf } = O;
const { validateQueueRules, DEFAULT_QUEUE_RULES } = await import('../queue074.ts');
type Project = import('../types.ts').Project;
type DelayRec = import('../types.ts').DelayRec;

const CJK = /[㐀-鿿]/;
const pad = (n: number) => String(n).padStart(2, '0');
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let seq = 0;
/* 一个业务、3 个阶段;每个阶段的计划结束日相对今天:ends[i] 天(负数 = 已经过了) */
function proj(owners: string[], ends: number[], o: Partial<Project> = {}, svc = 'cgi'): Project {
  const p = newProject({ name: `P${++seq}`, client: 'C', services: [svc], start: day(-60), owners } as never) as Project;
  const rows = p.packages[0].schedule.filter((r) => !r.kind);
  rows.forEach((r, i) => { r.s = day((ends[i] ?? 30) - 3); r.e = day(ends[i] ?? 30); r.status = 'todo'; r.weeks = 1; });
  p.packages[0].schedule = rows.slice(0, Math.max(ends.length, 1));
  return Object.assign(p, o);
}

test('REQ-075 §2.1 · 逾期 / 受阻 拆开;大数字 = 逾期 + 受阻;一个阶段只算一次;忽略过的不算(和项目页一样)', () => {
  const a = proj(['Skye'], [-10, -3, 20]);                 // 2 个逾期
  const b = proj(['Ken'], [-5, 2, 20]);                    // 1 个逾期、1 个本周到期
  b.packages[0].schedule[2].status = 'block';             // 1 个受阻(还没到日子)
  const c = proj(['Ken'], [-8, 30]);
  c.packages[0].schedule[0].status = 'block';             // 既受阻又过了计划日 → 只算「受阻」,不再数两遍
  const k = stageCounts([a, b, c]);
  assert.deepEqual([k.over, k.block, k.total], [3, 2, 5]);
  assert.equal(k.dueWeek, 1);
  assert.equal(k.withOver, 3);                             // 「X 个项目有逾期阶段」(c 的那一阶段也过了计划日,overdueItems 里有)
  assert.equal(overdueItems(c).length, 1);
  /* 忽略(REQ-011 的 dismissRisk):逾期的、受阻的都不算 —— 验收「忽略一个逾期阶段后,数字减 1」 */
  a.dismissedRisks = ['od:0:1'];
  assert.equal(stageCounts([a, b, c]).total, 4);
  b.dismissedRisks = ['bl:0:2'];
  assert.equal(stageCounts([a, b, c]).total, 3);
  /* 完成了的不算 */
  a.packages[0].schedule[0].status = 'done';
  assert.equal(stageCounts([a, b, c]).over, 1);
});

test('REQ-075 · 按期率:数字和算法不变(健康 = 正常的占比);说明里的 X = 有逾期阶段的进行中项目数', () => {
  const ok = proj(['A'], [20, 30]);
  const over = proj(['B'], [-2, 30]);
  const blocked = proj(['C'], [20, 30]); blocked.packages[0].schedule[0].status = 'block';
  const ps = [ok, over, blocked];
  const rate = Math.round((ps.filter((p) => projectHealth(p) === 'ok').length / ps.length) * 100);
  assert.equal(rate, 33);                                  // 受阻的也不算「正常」—— 所以说明写「没有逾期、受阻、临近冻结点的项目占比」(JM 1203)
  assert.equal(stageCounts(ps).withOver, 1);
});

test('REQ-075 验收 · 按 PM / 按项目分组:每行合计 = 总数;按逾期阶段数从多到少;展开按逾期天数排、受阻垫底', () => {
  const s1 = proj(['Skye'], [-10, -3, 20]), s2 = proj(['Skye', 'Ken'], [-1, 30]), k1 = proj(['Ken'], [-20, 30]), none = proj([], [-4, 30]);
  k1.packages[0].schedule[1].status = 'block';
  const issues = [s1, s2, k1, none].flatMap((p) => stageIssues(p));
  const byPm = groupIssues(issues, 'pm'), byProj = groupIssues(issues, 'proj');
  const sum = (gs: typeof byPm) => gs.reduce((n, g) => n + g.over + g.block, 0);
  assert.equal(sum(byPm), issues.length);
  assert.equal(sum(byProj), issues.length);
  assert.equal(issues.length, stageCounts([s1, s2, k1, none]).total);
  assert.deepEqual(byPm.map((g) => [g.key, g.over, g.block, g.maxDays, g.projects]), [['Skye', 3, 0, 10, 2], ['Ken', 1, 1, 20, 1], ['', 1, 0, 4, 1]]);   // 负责 PM = owners[0];没指派的一组
  assert.deepEqual(byProj.map((g) => g.label), [s1.name, k1.name, none.name, s2.name]);   // 逾期阶段数 → 受阻数 → 最久逾期,从多到少
  assert.equal(byProj[0].pm, 'Skye');
  const ken = byPm.find((g) => g.key === 'Ken')!;
  assert.deepEqual(ken.items.map((x) => x.kind), ['over', 'block']);
  assert.deepEqual(sortIssues(byPm[0].items).map((x) => x.days), [10, 3, 1]);
});

test('REQ-075 验收 · PM 只看到自己是负责 PM 或后备 PM 的项目', () => {
  const a = proj(['Skye'], [-1]), b = proj(['Ken'], [-1], { backupPm: 'Skye' }), c = proj(['Ken', 'Skye'], [-1]), d = proj(['Ken'], [-1]);
  assert.deepEqual([a, b, c, d].map((p) => pmSees(p, 'Skye')), [true, true, true, false]);
});

/* ---------- 每月一句 ---------- */
const rec = (o: Partial<DelayRec>): DelayRec => ({ id: `d${++seq}`, at: Date.now(), by: 'Skye', date: '2026-12-02', reason: 'client', days: 0, what: 'x', how: 'adjust', ...o } as DelayRec);
function decProjects() {
  const a = proj(['Skye'], [30]), b = proj(['Ken'], [30]), z = proj(['Ken'], [30], {}, 'led');
  a.delays = [rec({ reason: 'client', days: 7, pkg: a.packages[0].id }), rec({ reason: 'internal', days: 0, pkg: a.packages[0].id, date: '2026-12-01' })];
  b.delays = [rec({ reason: 'material', days: 2, svcs: ['cgi'] }), rec({ reason: 'internal', days: 0, pkg: b.packages[0].id, date: '2026-12-03' })];
  z.delays = [rec({ reason: 'client', days: 5, date: '2026-11-20' })];   // 11 月的,不进 12 月那一句
  return [a, b, z];
}

test('REQ-075 验收 · 12 月 4 条延期记录(客户设计变更 7 天、资料逾期 2 天、内部 0 天 × 2,效果图 2 个项目)→ 那一句', () => {
  const ps = decProjects();
  const s = monthSummary(ps, '2026-12', 3);
  assert.equal(monthSentence(s, true, 'zh'), '12 月到目前：延期记录 4 条、共 9 天，其中客户设计变更 7 天（78%），集中在效果图（2 个项目）');
  assert.equal(monthSentence(s, true, 'en'), 'December so far: 4 delay records, 9 days in total; Client design change 7 d (78%), mostly in Perspectives (2 projects)');
  assert.ok(!CJK.test(monthSentence(s, true, 'en')));
  assert.equal(monthRows(ps, '2026-12').length, 4);
  /* 上月:固定的一句(没有「到目前」);11 月只有 1 条 → 还看不出规律 */
  assert.equal(monthSentence(monthSummary(ps, '2026-11', 3), false, 'zh'), '11 月：延期记录 1 条，还看不出规律');
  assert.equal(monthSentence(monthSummary(ps, '2026-10', 3), false, 'zh'), '10 月：没有延期记录');
  assert.equal(monthSentence(monthSummary(ps, '2026-10', 3), false, 'en'), 'October: no delay records');
});

test('REQ-075 验收 · 作废一条后句子跟着变;只有 2 条时写「还看不出规律」;门槛可改(规则设置,默认 3)', () => {
  const ps = decProjects();
  ps[0].delays![0].void = { at: Date.now(), by: 'PD', why: '记错了' };   // 作废客户设计变更那条(A 项目还有一条内部 0 天,所以效果图还是 2 个项目)
  assert.equal(monthSentence(monthSummary(ps, '2026-12', 3), true, 'zh'), '12 月到目前：延期记录 3 条、共 2 天，其中资料逾期 2 天（100%），集中在效果图（2 个项目）');
  ps[1].delays![1].void = { at: Date.now(), by: 'PD', why: 'x' };
  assert.equal(monthSentence(monthSummary(ps, '2026-12', 3), true, 'zh'), '12 月到目前：延期记录 2 条，还看不出规律');
  assert.equal(monthSentence(monthSummary(ps, '2026-12', 3), true, 'en'), 'December so far: 2 delay records, too few to show a pattern');
  /* 门槛:规则设置里改 */
  assert.equal(monthSentence(monthSummary(decProjects(), '2026-12', 5), true, 'zh'), '12 月到目前：延期记录 4 条，还看不出规律');
  assert.equal(monthSentence(monthSummary(decProjects(), '2026-12', 1), true, 'zh').startsWith('12 月到目前：延期记录 4 条、共 9 天'), true);
  assert.equal(DEFAULT_QUEUE_RULES.minDelays, 3);
  assert.deepEqual(validateQueueRules({ lateDays: 7 }), { ok: true, rules: { lateDays: 7, minDelays: 3 } });   // 074 时存的规则读出来 → 出厂值
  assert.equal(validateQueueRules({ lateDays: 7, minDelays: 0 }).ok, false);
  assert.equal(validateQueueRules({ lateDays: 7, minDelays: 21 }).ok, false);
  assert.deepEqual(validateQueueRules({ lateDays: 7, minDelays: 5 }), { ok: true, rules: { lateDays: 7, minDelays: 5 } });
  /* 天数都是 0:不硬算百分比 */
  const zero = proj(['A'], [30]); zero.delays = [1, 2, 3].map(() => rec({ reason: 'material', days: 0, how: 'late' }));
  assert.equal(monthSentence(monthSummary([zero], '2026-12', 3), true, 'zh'), '12 月到目前：延期记录 3 条、共 0 天（都没有推迟交付日）');
});

test('REQ-075 · 记录归哪个业务:记在业务上 → 那个业务;资料逾期 → 它的 svcs;都没有 → 项目里所有业务(按 REQ-061 的 bizOfSvc)', () => {
  const p = proj(['A'], [30], {}, 'cgi');
  p.packages.push({ ...JSON.parse(JSON.stringify(p.packages[0])), id: 'pk-led', svc: 'led' });
  assert.deepEqual(bizsOf(p, rec({ pkg: 'pk-led' })), ['led']);
  assert.deepEqual(bizsOf(p, rec({ svcs: ['ani', 'cgi'] })), ['anim', 'persp']);
  assert.deepEqual(bizsOf(p, rec({})), ['persp', 'led']);
});
