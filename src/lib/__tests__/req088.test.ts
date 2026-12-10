/* REQ-088 · 已经删除的账号,不再出现在选人、按人筛选、按人汇总的地方。
   验收(文档 §3):「全部负责人」这一排没有已删除的人,其他人都在;老项目还找得到、PM 一栏显示「(已删除)」;
   统计里按人的表没有他这一行,有一行「已删除的账号」,合计和改之前一样,没有这类数据时不显示;
   停用(没删除)的账号各处和改之前一样;不改任何项目数据;文案中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';

(globalThis as { require?: unknown }).require = (id: string) => { throw new Error(`unexpected require ${id}`); };
const { newProject, projPoints } = await import('../project.ts');
const G = await import('../gone088.ts');
const { GONE, isGoneKey, GONE_LABEL, goneLabel, goneNames, liveOnly, foldGone, groupFolded, pmStats } = G;
const { teamLoads } = await import('../alloc.ts');
const { stageIssues, groupIssues } = await import('../overdue075.ts');
const { groupOf } = await import('../queue074.ts');
const { UNASSIGNED_PM, matchFocus } = await import('../focus.ts');
type Project = import('../types.ts').Project;
type User = import('../types.ts').User;

const CJK = /[㐀-鿿]/;
const pad = (n: number) => String(n).padStart(2, '0');
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/* 账号:Marcus、Olga 删除了;Dora 只是停用;Skye、Ken 在用 */
let uid = 0;
const U = (name: string, role: User['role'], o: Partial<User> = {}): User => ({ id: ++uid, username: name.toLowerCase(), name, role, email: '', ...o } as User);
const ALL: User[] = [
  U('总监 PD', 'director'), U('Skye', 'pm'), U('Ken', 'pm'), U('Dylan', 'member'),
  U('Dora', 'pm', { disabled: true }),
  U('Marcus', 'pm', { disabled: true, deletedAt: 1700000000000 }),
  U('Olga', 'member', { disabled: true, deletedAt: 1700000000001 }),
];
const USERS = ALL.filter((u) => !u.disabled && !u.deletedAt);   // store 里的 users
const gone = goneNames(ALL);

let seq = 0;
/* 一个业务;ends[i] = 第 i 个阶段的计划结束日相对今天(负数 = 过了) */
function proj(owners: string[], o: Partial<Project> = {}, ends: number[] = [20, 30]): Project {
  const p = newProject({ name: `P${++seq}`, client: 'C', services: ['cgi'], start: day(-60), owners } as never) as Project;
  const rows = p.packages[0].schedule.filter((r) => !r.kind);
  rows.forEach((r, i) => { r.s = day((ends[i] ?? 30) - 3); r.e = day(ends[i] ?? 30); r.status = 'todo'; r.weeks = 1; });
  p.packages[0].schedule = rows.slice(0, Math.max(ends.length, 1));
  return Object.assign(p, o);
}
const ownersOf = (ps: Project[]) => { const s = new Set<string>(); ps.forEach((p) => (p.owners || []).forEach((n) => s.add(n))); return [...s]; };

test('REQ-088 · 哪些名字算「已删除」:只有删除的;停用的不算;同名还有在用账号的不算', () => {
  assert.deepEqual([...gone].sort(), ['Marcus', 'Olga']);
  assert.equal(gone.has('Dora'), false);                                  // 停用 ≠ 删除
  const again = goneNames([...ALL, U('Marcus', 'pm')]);                   // 万一有同名的在用账号
  assert.equal(again.has('Marcus'), false);
  assert.equal(goneNames([]).size, 0);
});

test('REQ-088 §2.2 · 「全部负责人」这一排:没有已删除的人,其他人(含停用的)都在,顺序不变;项目数据一个字没动', () => {
  const ps = [
    proj(['Skye']), proj(['Marcus'], { archived: true }), proj(['Ken', 'Marcus'], { archived: true }),
    proj(['Dora'], { archived: true }), proj(['Ken']),
  ];
  const before = JSON.stringify(ps);
  assert.deepEqual(ownersOf(ps), ['Skye', 'Marcus', 'Ken', 'Dora']);       // 改之前:Marcus 在
  assert.deepEqual(liveOnly(ownersOf(ps), gone), ['Skye', 'Ken', 'Dora']); // 改了以后:没有 Marcus,Dora(停用)照旧
  assert.deepEqual(liveOnly(ownersOf(ps)), ownersOf(ps));                  // 不传 = 不过滤
  /* Marcus 的老项目还在,按名字搜得到(列表里显示「Marcus(已删除)」是 useWho 的事) */
  assert.equal(ps.filter((p) => (p.owners || []).includes('Marcus')).length, 2);
  assert.equal(JSON.stringify(ps), before);
});

test('REQ-088 §2.3 · 统计「按负责人」:已删除的人不单独成行,并成一行「已删除的账号」,每一列的合计和改之前一样', () => {
  const live = [
    proj(['Skye']), proj(['Skye', 'Ken']), proj(['Ken']),
    proj(['Marcus']),                                   // 取消归档的老项目:负责人是已删除的账号
    proj(['Marcus', 'Olga']),                           // 两个都删了 → 和原来一样各算一次
    proj(['Marcus', 'Skye']),
    proj(['Dora']),                                     // 停用的:照旧单独一行
    proj([]),                                           // 未指派
  ];
  const pts = (p: Project) => projPoints(p);
  const before = pmStats(live, pts);                    // 不传 gone = 改之前的口径
  const after = pmStats(live, pts, gone);
  const sum = (rs: typeof before, k: 'count' | 'active' | 'pts') => rs.reduce((a, r) => a + r[k], 0);
  assert.deepEqual(before.map((r) => r.key).sort(), ['Dora', 'Ken', 'Marcus', 'Olga', 'Skye', UNASSIGNED_PM].sort());
  assert.deepEqual(after.map((r) => r.key).sort(), ['Dora', 'Ken', 'Skye', GONE, UNASSIGNED_PM].sort());
  for (const k of ['count', 'active', 'pts'] as const) assert.equal(sum(after, k), sum(before, k), `合计 ${k}`);
  const g = after.find((r) => isGoneKey(r.key))!;
  const m = before.find((r) => r.key === 'Marcus')!, o = before.find((r) => r.key === 'Olga')!;
  assert.deepEqual([g.count, g.active, g.pts], [m.count + o.count, m.active + o.active, m.pts + o.pts]);
  assert.equal(g.count, 4);                             // Marcus 3 + Olga 1
  assert.equal(g.ids.length, 3);                        // 点开看到的是 3 个项目(同一个项目不重复)
  assert.equal(after[after.length - 1].key, GONE);      // 固定放最后
  /* 其他人的数一个没变 */
  for (const n of ['Skye', 'Ken', 'Dora', UNASSIGNED_PM]) {
    const a = after.find((r) => r.key === n)!, b = before.find((r) => r.key === n)!;
    assert.deepEqual([a.count, a.active, a.pts], [b.count, b.active, b.pts], n);
  }
  /* 没有这类数据时不显示这一行 */
  const clean = pmStats([proj(['Skye']), proj(['Dora'])], pts, gone);
  assert.equal(clean.some((r) => isGoneKey(r.key)), false);
  /* 这一行点开 = 这几个项目(用现成的 ids 口径) */
  const f = { kind: 'ids' as const, ids: g.ids, label: GONE_LABEL[0], labelEn: GONE_LABEL[1] };
  assert.deepEqual(live.filter((p) => matchFocus(p, f)).map((p) => p.id), g.ids);
});

test('REQ-088 §2.3 · 团队负载:已删除的人不再各占一张卡;没转交掉的工作并成一条;做完的、已归档的是历史,不算', () => {
  const a = proj(['Skye']);                                             // Olga 在里面有一行做完的
  a.packages[0].schedule[0].assignee = 'Olga'; a.packages[0].schedule[0].status = 'done';
  a.packages[0].schedule[1].assignee = 'Dylan';
  const b = proj(['Marcus'], { archived: true });                       // 归档的老项目
  b.packages[0].schedule[0].assignee = 'Olga';
  const base = [a, b, proj(['Dora'], { archived: true })];
  const before = teamLoads(base, USERS);
  assert.ok(before.some((l) => l.name === 'Marcus') && before.some((l) => l.name === 'Olga'));   // 改之前:两个人各一张卡
  const after = teamLoads(base, USERS, undefined, gone);
  assert.deepEqual(after.map((l) => l.name).sort(), ['Dora', 'Dylan', 'Ken', 'Skye'].sort());     // 没有 Marcus / Olga,也没有合并的那条
  /* 其他人的数和改之前一样 */
  for (const l of after) {
    const o = before.find((x) => x.name === l.name)!;
    assert.deepEqual([l.isPM, l.activeProjects.length, l.openTasks, l.load, l.points], [o.isPM, o.activeProjects.length, o.openTasks, o.load, o.points], l.name);
  }
  /* 还有没转交掉的:取消归档的老项目(负责人是 Marcus)、一条还没做完的任务指给了 Olga */
  const c = proj(['Marcus']);
  const d = proj(['Ken']);
  d.packages[0].schedule[0].assignee = 'Olga';
  const withLeft = teamLoads([...base, c, d], USERS, undefined, gone);
  const left = withLeft[withLeft.length - 1];
  assert.equal(left.name, GONE);                                         // 放最后
  assert.deepEqual(left.activeProjects.map((p) => p.id).sort(), [c.id, d.id].sort());
  assert.equal(left.openTasks, c.packages[0].schedule.filter((r) => r.assignee === 'Marcus').length + 1);
  assert.equal(withLeft.filter((l) => l.name === 'Marcus' || l.name === 'Olga').length, 0);
  /* 不传 gone:和原来一模一样(老调用方不受影响) */
  assert.deepEqual(teamLoads(base, USERS).map((l) => [l.name, l.load, l.openTasks]), before.map((l) => [l.name, l.load, l.openTasks]));
});

test('REQ-088 §2.3 · 总览「逾期未更新的阶段」按 PM 分组:已删除的负责 PM 并成一组,逾期 / 受阻的合计不变;按项目分组不受影响', () => {
  const ps = [
    proj(['Skye'], {}, [-10, -3]), proj(['Marcus'], {}, [-5, 20]), proj(['Marcus', 'Ken'], {}, [-8, -2]),
    proj(['Dora'], {}, [-4, 9]), proj([], {}, [-1, 9]),
  ];
  ps[1].packages[0].schedule[1].status = 'block';
  const issues = ps.flatMap((p) => stageIssues(p));
  const before = groupIssues(issues, 'pm'), after = groupIssues(issues, 'pm', gone);
  const tot = (gs: typeof before) => [gs.reduce((a, g) => a + g.over, 0), gs.reduce((a, g) => a + g.block, 0), gs.reduce((a, g) => a + g.items.length, 0)];
  assert.deepEqual(tot(after), tot(before));
  assert.deepEqual(tot(after), [7, 1, issues.length]);
  assert.deepEqual(before.map((g) => g.key).sort(), ['', 'Dora', 'Marcus', 'Skye'].sort());
  assert.deepEqual(after.map((g) => g.key).sort(), ['', 'Dora', 'Skye', GONE].sort());
  const g = after.find((x) => isGoneKey(x.key))!;
  assert.deepEqual([g.over, g.block, g.projects], [3, 1, 2]);
  /* 按项目分组:一个字没变(「负责 PM」那一列还是原来的名字,显示时标「(已删除)」) */
  assert.deepEqual(groupIssues(issues, 'proj', gone), groupIssues(issues, 'proj'));
  assert.equal(groupIssues(issues, 'proj', gone).find((x) => x.key === ps[1].id)!.pm, 'Marcus');
});

test('REQ-088 §2.3 ·「等别人 · 我可以代办」:等的那位 PM 已删除 → 并进「已删除的账号」一组;Sales / Finance / 其他 PM 的组不变', () => {
  const step = (who: string[], waitsOn: 'pm' | 'sales' | 'finance' = 'pm') => ({ key: 'accept' as const, label: '接受交接', labelEn: 'Accept handover', waitsOn, who });
  assert.deepEqual(groupOf(step(['Marcus']) as never, gone), { key: `pm:${GONE}`, waitsOn: 'pm', name: GONE_LABEL[0], nameEn: GONE_LABEL[1] });
  assert.equal(groupOf(step(['Olga']) as never, gone).key, groupOf(step(['Marcus']) as never, gone).key);
  assert.deepEqual(groupOf(step(['Ken']) as never, gone), groupOf(step(['Ken']) as never));
  assert.deepEqual(groupOf(step(['Dora']) as never, gone), { key: 'pm:Dora', waitsOn: 'pm', name: 'Dora', nameEn: 'Dora' });
  assert.deepEqual(groupOf(step(['Marcus']) as never), { key: 'pm:Marcus', waitsOn: 'pm', name: 'Marcus', nameEn: 'Marcus' });   // 不传 = 原来的
  assert.equal(groupOf(step([], 'sales') as never, gone).key, 'role:sales');
});

test('REQ-088 · 分组的通用做法(周报「两周没有进展」按 PM、登记表等):已删除的并成一组,条数不变,顺序按第一次出现', () => {
  const idle = [{ lead: 'Ken', pid: '1' }, { lead: 'Marcus', pid: '2' }, { lead: '', pid: '3' }, { lead: 'Olga', pid: '4' }, { lead: 'Ken', pid: '5' }, { lead: 'Dora', pid: '6' }];
  const gs = groupFolded(idle, (x) => x.lead, gone);
  assert.deepEqual(gs.map(([k, xs]) => [k, xs.map((x) => x.pid)]), [['Ken', ['1', '5']], [GONE, ['2', '4']], ['', ['3']], ['Dora', ['6']]]);
  assert.equal(gs.reduce((a, [, xs]) => a + xs.length, 0), idle.length);
  assert.deepEqual(groupFolded(idle, (x) => x.lead).map(([k]) => k), ['Ken', 'Marcus', '', 'Olga', 'Dora']);
  assert.equal(foldGone('Marcus', gone), GONE);
  assert.equal(foldGone('Dora', gone), 'Dora');
  assert.equal(foldGone('', gone), '');
});

test('REQ-088 · 文案中英两套;合并行的 key 不会和人名撞', () => {
  assert.ok(CJK.test(GONE_LABEL[0]) && !CJK.test(GONE_LABEL[1]));
  assert.equal(goneLabel('zh'), '已删除的账号');
  assert.equal(goneLabel('en'), 'Deleted accounts');
  assert.ok(GONE.startsWith('\u0000') && (GONE as string) !== UNASSIGNED_PM);
});

test('REQ-088 §2.3 · 团队培训规划「进展」:账号已删除的人不再列;停用的照旧;计划里的「对象」「谁参加了」一个字没改;深圳按组,不受影响', async () => {
  const { default: Database } = await import('better-sqlite3');
  const { DEFAULT_TP_RULES } = await import('../teamTrain.ts');
  const { actTp, bundleTp, ensure069, markSince069, saveTpRules } = await import('../../server/teamTrain.ts');
  const T0 = new Date(2026, 11, 1, 10).getTime();
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0);`);
  const u = d.prepare('INSERT INTO users (name, role) VALUES (?, ?)');
  for (const [n, r] of [['JM', 'director'], ['FW', 'bd'], ['Ken', 'pm'], ['Marcus', 'pm'], ['Dora', 'pm']]) u.run(n, r);
  ensure069(d); markSince069(d, T0);
  saveTpRules(d, { ...DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'JM' } });
  const JM = { name: 'JM', role: 'director' }, FW = { name: 'FW', role: 'bd' };
  const sg = (actTp(d, JM, { op: 'planAdd', block: 'sg', month: '2026-12', week: 1, content: '客户沟通', audience: ['Marcus', 'Ken', 'Dora'] }, T0) as { id: number }).id;
  actTp(d, JM, { op: 'planDone', id: sg, attended: ['Marcus', 'Ken'] }, T0);
  /* 深圳那一块里有一个组,名字正好和被删的人一样:按组记,不该被去掉 */
  saveTpRules(d, { ...DEFAULT_TP_RULES, owners: { sz: 'FW', sg: 'JM' }, groups: [...DEFAULT_TP_RULES.groups, { id: 'Marcus', zh: 'Marcus 组', en: 'Marcus group', size: 0 }] });
  actTp(d, FW, { op: 'planAdd', block: 'sz', month: '2026-12', week: 2, content: '出图自查', audience: ['Marcus'] }, T0);
  type V = { blocks: Record<'sz' | 'sg', { plans: { audience: string[]; attended: string[] }[]; progress: { id: string; expected: number; attended: number }[] }> };
  const view = () => bundleTp(d, JM, { now: T0, projects: [] }) as unknown as V;
  const ids = (v: V, b: 'sz' | 'sg') => v.blocks[b].progress.map((m) => `${m.id}:${m.attended}/${m.expected}`);
  const before = view();
  assert.deepEqual(ids(before, 'sg'), ['Ken:1/1', 'Marcus:1/1', 'Dora:0/1'], '删除前:三个人都在');

  d.prepare("UPDATE users SET disabled = 1 WHERE name = 'Dora'").run();                               // 停用
  d.prepare("UPDATE users SET disabled = 1, deleted_at = 1700000000000 WHERE name = 'Marcus'").run();   // 删除
  const plansRaw = JSON.stringify(d.prepare('SELECT * FROM tp_plans ORDER BY id').all());
  const after = view();
  assert.deepEqual(ids(after, 'sg'), ['Ken:1/1', 'Dora:0/1'], '已删除的 Marcus 不列;停用的 Dora 照旧(计划里出现过的人)');
  assert.deepEqual(after.blocks.sg.plans[0].audience, ['Marcus', 'Ken', 'Dora'], '「对象」是记录,不改');
  assert.deepEqual(after.blocks.sg.plans[0].attended, ['Marcus', 'Ken'], '「谁参加了」是记录,不改');
  assert.ok(ids(after, 'sz').includes('Marcus:0/1'), '深圳按组:同名的组不受影响');
  assert.deepEqual(ids(after, 'sz'), ids(before, 'sz'));
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM tp_plans ORDER BY id').all()), plansRaw, '库里的计划一个字没动');
});
