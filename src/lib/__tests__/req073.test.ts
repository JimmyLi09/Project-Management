/* REQ-073 · Sales 可以改所有项目的 Job Record(和 PD / BD 一样,不看是不是自己的项目)。
   9 个动作放开给 Sales:setRecord、addScopeItem / editScopeItem / removeScopeItem、addJobRow / editJobRow / removeJobRow / pasteJobRows、addServicePackage。
   不变:积分档(setPkgTier)、信息清单、排期、财务照旧不给 Sales;PM / Engineer 的规则一个字不变;权限表这一格照旧管得住。
   这里的「接口 403」= applyAction 抛 PermissionError(项目 PATCH 接口把它原样回成 403);端到端另外打了真接口。
   权限矩阵对照:所有角色 × 身份 × 项目状态 × 权限表两种设置 × 每一个项目动作,和升级前(req073-matrix-before.json,由 main 上的代码跑出来)
   逐格比。差别只有三类:① Sales 在这 9 个动作上从拒绝变成允许;② ③ 权限表如实显示(§2.3,JM 1202 定「判断也按只读」)——
   Sales × 信息清单、Finance × Job Record / 信息清单 / 排期 上限改成只读,只影响「被指派到项目上」的 Sales / Finance 账号
   (负责 PM、工程师、协助成员、后备 PM、编辑授权),他们在那个项目上这几块从能改变成只读。这个角色自己本来就改不了,没有变化。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-073-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const P = await import('../permissions.ts');
const T = await import('../permTable.ts');
const { applyAction, PermissionError, ValidationError } = await import('../../server/actions.ts');
const { permMatrix, permDiffs, ROLES, RELATIONS, STATES } = await import('./req073matrix.ts');
type Project = import('../types.ts').Project;
type Role = import('../types.ts').Role;

const JOB9 = ['setRecord', 'addScopeItem', 'editScopeItem', 'removeScopeItem', 'addJobRow', 'editJobRow', 'removeJobRow', 'pasteJobRows', 'addServicePackage'];
const SALLY = { name: 'Sally', role: 'sales' as Role };
const CANDY = { name: 'Candy', role: 'sales' as Role };
const KEN = { name: 'Ken', role: 'pm' as Role };
const PD = { name: 'PD', role: 'director' as Role };
const use = (t: import('../permTable.ts').PermTable) => { T.setServerPermSource(() => t); T.setPermSource(() => t); };
const reset = () => use(T.defaultPermTable());

/* 别人的项目:负责 PM 是 Ken,Sales 跟这个项目没有任何关系(不是 PM、不是工程师、没有编辑授权) */
function proj(o: Partial<Project> = {}): Project {
  const p = newProject({ name: 'Riverside', client: 'C', services: ['cgi', 'scale', 'led'], start: '2026-12-01', owners: ['Ken'] } as never);
  p.contacts = [{ role: 'developer', company: 'C', person: 'Alice', phone: '', email: '' }];
  p.delivery = '2027-01-30';
  applyAction(PD, p, { type: 'addJobRow', svc: 'cgi' } as never);
  applyAction(PD, p, { type: 'addScopeItem', pkg: 0 } as never);
  Object.assign(p, o);   // 状态(售前、开票、归档)最后加,先铺好内容
  return p;
}
const act = (u: { name: string; role: Role }, p: Project, a: Record<string, unknown>) => applyAction(u, p, a as never);
const isPerm = (e: unknown) => e instanceof PermissionError;

test('REQ-073 · Sales 不是这个项目的人,也能做 Job Record 的 9 个动作,而且真的改上了', () => {
  reset();
  const p = proj();
  assert.equal(P.canEdit(SALLY, p), false, '前提:Sales 不在 canEdit 里');
  assert.equal(P.canEditRecord(SALLY, p), true);
  assert.equal(P.canEditRecordIn(SALLY, p), true);
  const row = p.jobRecord!.find((r) => r.svc === 'cgi')!;
  act(SALLY, p, { type: 'editJobRow', id: row.id, field: 'detail', value: '3 张日景' });
  assert.equal(p.jobRecord!.find((r) => r.id === row.id)!.detail, '3 张日景');
  const n = p.jobRecord!.length;
  act(SALLY, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'CGI', detail: '夜景', qty: '1', note: '' } });
  assert.equal(p.jobRecord!.length, n + 1);
  const added = p.jobRecord![p.jobRecord!.length - 1].svc === 'cgi' ? p.jobRecord!.filter((r) => r.svc === 'cgi').pop()! : p.jobRecord!.find((r) => r.detail === '夜景')!;
  act(SALLY, p, { type: 'removeJobRow', id: added.id });
  assert.equal(p.jobRecord!.length, n);
  act(SALLY, p, { type: 'pasteJobRows', text: 'CGI Rendering\t鸟瞰\t2\t' });
  assert.ok(p.jobRecord!.some((r) => r.detail === '鸟瞰'));
  act(SALLY, p, { type: 'addScopeItem', pkg: 0 });
  act(SALLY, p, { type: 'editScopeItem', pkg: 0, idx: 1, field: 'item', value: '外立面' });
  assert.equal(p.packages[0].scopeItems![1].item, '外立面');
  act(SALLY, p, { type: 'removeScopeItem', pkg: 0, idx: 1 });
  assert.equal(p.packages[0].scopeItems!.length, 1);
  act(SALLY, p, { type: 'setRecord', pkg: 2, patch: { remark: 'Sales 填的备注' } });
  assert.equal(p.packages[2].record!.remark, 'Sales 填的备注');
  const pk = p.packages.length;
  act(SALLY, p, { type: 'addServicePackage', svc: 'tv', patch: {}, asNew: true, label: '大堂' });
  assert.equal(p.packages.length, pk + 1);
  assert.equal(p.packages[pk].svc, 'tv');
  /* 日志记的是 Sales 本人 */
  assert.ok((p.log || []).some((l) => l.by === 'Sally'));
  /* Candy(另一个 Sales 账号)一样 */
  act(CANDY, p, { type: 'editJobRow', id: row.id, field: 'qty', value: '3' });
  assert.equal(p.jobRecord!.find((r) => r.id === row.id)!.qty, '3');
});

test('REQ-073 · 范围外的照旧不给 Sales(接口 403):积分档、信息清单、排期、财务、项目工程师 / PM 的指派', () => {
  reset();
  const p = proj();
  const item = p.checklist![0].items[0].id;
  const denied: [string, Record<string, unknown>][] = [
    ['积分档', { type: 'setPkgTier', pkg: 0, id: 't1' }],
    ['信息清单 · 改状态', { type: 'setClStatus', item, value: 'received' }],
    ['信息清单 · 加收料', { type: 'addReceipt', item, rec: { date: '2026-12-02', status: 'received' } }],
    ['排期 · 改状态', { type: 'setRowStatus', pkg: 0, idx: 0, status: 'wip' }],
    ['排期 · 交付日', { type: 'setDelivery', value: '2027-02-01' }],
    ['财务 · 开票信息', { type: 'editFinance', field: 'financeNote', value: 'x' }],
    ['联系人', { type: 'editContact', idx: 0, field: 'phone', value: '1' }],
    ['指派 PM', { type: 'addOwner', name: 'Sally' }],
  ];
  for (const [what, a] of denied) assert.throws(() => act(SALLY, p, a), isPerm, what);
  assert.equal(p.packages[0].pointTier, undefined);
  /* 删业务原来也给 Sales(REQ-026 / 051);REQ-079 起只有 PD / BD */
  const n = p.packages.length;
  assert.throws(() => act(SALLY, p, { type: 'removeServicePackage', pkg: 2, reason: '客户取消' }), isPerm, '删业务(REQ-079)');
  assert.equal(p.packages.length, n);
});

test('REQ-073 · 同源的 3 栏:项目名、交付日、客户联系人 —— Sales 在 Job Record / 项目档案里也能改(JM 1202 定),各自照旧过那一块的权限表', () => {
  reset();
  const p = proj();
  act(SALLY, p, { type: 'setRecord', pkg: 1, patch: { projectDetail: 'Riverside Tower', handoverDate: '2027-02-15', clientContact: 'Bob' } });
  assert.equal(p.name, 'Riverside Tower');
  assert.equal(p.delivery, '2027-02-15');
  assert.equal(p.contacts![0].person, 'Bob');
  /* 权限表把 Sales 的排期收到「只读」→ 借 Job Record 改交付日也不行(403),别的格照常 */
  const t = T.defaultPermTable();
  t.sales.schedule = 'read';
  use(t);
  assert.throws(() => act(SALLY, p, { type: 'setRecord', pkg: 1, patch: { handoverDate: '2027-03-01' } }), isPerm);
  assert.equal(p.delivery, '2027-02-15');
  act(SALLY, p, { type: 'setRecord', pkg: 1, patch: { modelMaker: 'Ming' } });
  assert.equal(p.packages[1].record!.modelMaker, 'Ming');
  t.sales.contacts = 'read';
  use(t);
  assert.throws(() => act(SALLY, p, { type: 'setRecord', pkg: 1, patch: { clientContact: 'Carol' } }), isPerm);
  assert.equal(p.contacts![0].person, 'Bob');
  reset();
});

test('REQ-073 · 权限表照旧管得住:Sales「项目档案 / Job Record」收到只读 → 9 个动作全部 403,页面也不给改', () => {
  const t = T.defaultPermTable();
  t.sales.record = 'read';
  use(t);
  const p = proj();
  const row = p.jobRecord![0];
  const pay: Record<string, Record<string, unknown>> = {
    setRecord: { pkg: 2, patch: { remark: 'x' } }, addScopeItem: { pkg: 0 }, editScopeItem: { pkg: 0, idx: 0, field: 'item', value: 'x' }, removeScopeItem: { pkg: 0, idx: 0 },
    addJobRow: { svc: 'cgi' }, editJobRow: { id: row.id, field: 'detail', value: 'x' }, removeJobRow: { id: row.id }, pasteJobRows: { text: 'CGI\tx\t1\t' }, addServicePackage: { svc: 'tv', patch: {}, asNew: true },
  };
  const before = JSON.stringify(p);
  for (const a of JOB9) assert.throws(() => act(SALLY, p, { type: a, ...pay[a] }), isPerm, a);
  assert.equal(JSON.stringify(p), before, '被拒的动作没有改到任何东西');
  assert.equal(P.canEditRecordIn(SALLY, p), false);
  t.sales.record = 'none';
  use(t);
  assert.equal(P.canSeeModule(SALLY, 'record'), false);
  reset();
});

test('REQ-073 · 已关闭的售前记录谁都只读;开着的售前记录 Sales 能改 Job Record;进了开票 / 收尾 Sales 照常', () => {
  reset();
  const closed = proj({ approach: { status: 'lost' } as never });
  assert.equal(P.canEditRecord(SALLY, closed), false);
  assert.throws(() => act(SALLY, closed, { type: 'addJobRow', svc: 'cgi' }), ValidationError);
  const open = proj({ approach: { status: 'open' } as never });
  act(SALLY, open, { type: 'addJobRow', svc: 'cgi' });
  const inv = proj({ invoiced: true } as never);
  assert.equal(P.pmLocked(KEN, inv), true, '前提:进了开票 / 收尾,PM 端只读');
  act(SALLY, inv, { type: 'addJobRow', svc: 'cgi' });
  assert.throws(() => act(KEN, inv, { type: 'addJobRow', svc: 'cgi' }), isPerm);
});

test('REQ-073 · Sales 以外的角色,Job Record 的业务规则一个字不变:canEditRecord = canEdit,过表后 = 原来的 canEditIn(u, p, \'record\')', () => {
  reset();
  for (const role of ROLES.filter((r) => r !== 'sales')) {
    for (const rel of RELATIONS) for (const st of [{}, { invoiced: true }, { approach: { status: 'open' } }, { approach: { status: 'lost' } }, { archived: true }]) {
      const p = proj(st as never);
      const u = { name: 'U', role: role as Role };
      if (rel === 'owner') p.owners = ['U'];
      if (rel === 'engineer') p.engineer = 'U';
      if (rel === 'backup') p.backupPm = 'U';
      if (rel === 'assist' || rel === 'shadow') p.trainees = [{ name: 'U', mode: rel } as never];
      if (rel === 'perm') p.perm = ['U'];
      assert.equal(P.canEditRecord(u, p), P.canEdit(u, p), `${role} ${rel} ${JSON.stringify(st)}`);
      assert.equal(P.canEditRecordIn(u, p), P.canEditIn(u, p, 'record'), `${role} ${rel} (过表)`);
    }
  }
});

test('REQ-073 · 权限矩阵对照:所有角色 × 所有项目动作,升级前后允许 / 拒绝只差 4 类 —— Sales 的 9 个 Job Record 动作放开;如实显示收紧的 4 格只影响被指派到项目上的 Sales / Finance 账号;REQ-079 删业务只给 PD / BD', () => {
  const before = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'req073-matrix-before.json'), 'utf8'));
  const after = permMatrix({ applyAction, PermissionError, ValidationError, newProject, ACTION_MODULE: T.ACTION_MODULE,
    setServerPermSource: T.setServerPermSource, setPermSource: T.setPermSource, defaultPermTable: T.defaultPermTable } as never);
  /* 对照的是同一套:升级前的动作一个不少(ACTION_MODULE 全部 + 只给 PD / BD 的那几个)、每个角色 × 身份 × 状态 × 表设置都在。
     后来的需求新加的动作(REQ-076 的 contactClient)升级前没有,不在这张对照里 —— 由它们自己的测试管 */
  const ADDED_LATER = ['attachInfoShot', 'contactClient', 'pasteCl', 'removeInfoShot', 'setMaker'];   // REQ-076 已联系客户、REQ-077 改制作方、REQ-103 清单表格(贴图 / 删图 / 从 Excel 粘贴,都归「信息清单」这一格权限,req103 的测试管)
  for (const a of before.actions) assert.ok(after.actions.includes(a), a);
  assert.deepEqual(after.actions.filter((a: string) => !before.actions.includes(a)), ADDED_LATER);
  assert.deepEqual(Object.keys(after.rows).sort(), Object.keys(before.rows).sort());
  for (const a of Object.keys(T.ACTION_MODULE)) assert.ok(after.actions.includes(a), a);
  assert.equal(Object.keys(after.rows).length, 2 * STATES.length * ROLES.length * RELATIONS.length);
  const diffs = permDiffs(before, after).filter((d) => !ADDED_LATER.includes(d.action));
  const deny = (c: string) => c === 'p' || c === 'b';
  const count: Record<string, number> = { job9: 0, salesChecklist: 0, financeCapped: 0, req079: 0 };
  const other: string[] = [];
  for (const d of diffs) {
    const [variant, st, role, rel] = d.row.split('|');
    const mod = T.ACTION_MODULE[d.action];
    if (role === 'sales' && JOB9.includes(d.action) && deny(d.before) && !deny(d.after)) {
      /* ① Sales 原来改不了的身份(不是 PM / 工程师 / 协助 / 编辑授权)× 4 种状态(已关闭的售前记录除外),而且是真的做成了 */
      assert.ok(['none', 'backup', 'shadow', 'assignee'].includes(rel), rel);
      assert.notEqual(st, 'approachClosed');
      assert.equal(d.after, 'o', `${d.row} ${d.action}`);
      count.job9++;
    } else if (role === 'sales' && mod === 'checklist' && !deny(d.before) && deny(d.after)) count.salesChecklist++;
    else if (role === 'finance' && ['record', 'checklist', 'schedule'].includes(mod) && !deny(d.before) && deny(d.after)) count.financeCapped++;
    else if (d.action === 'removeServicePackage' && (role === 'sales' || role === 'pm') && !deny(d.before) && deny(d.after)) {
      /* ④ REQ-079:删业务只有 PD / BD —— Sales、项目 PM(原来能删没开工的)不能删了 */
      assert.equal(variant, 'default');
      if (role === 'pm') assert.equal(rel, 'owner', d.row);
      count.req079++;
      continue;
    }
    else { other.push(`${d.row} ${d.action} ${d.before}->${d.after}`); continue; }
    assert.equal(variant, 'default', '「可调的格子全部只读」那套设置下什么都没变');
    /* 收紧的只是被指派到项目上的人;这个角色自己(不在项目上)一格都没变 */
    if (!(role === 'sales' && JOB9.includes(d.action))) assert.ok(['owner', 'engineer', 'assist', 'perm', 'backup'].includes(rel), `${d.row} ${d.action}`);
  }
  assert.deepEqual(other, [], '除了这 4 类,不能有别的格变了');
  /* req079:Sales 8 种身份 × 4 种状态(已关闭的售前记录本来就只读)+ 项目 PM 3 种状态(开票 / 收尾时 PM 本来就只读) */
  assert.deepEqual(count, { job9: 9 * 4 * 4, salesChecklist: 320, financeCapped: 952, req079: 8 * 4 + 3 });
  /* 「可调的格子全部只读」那套设置下,Sales 照旧一个都改不了 */
  for (const a of JOB9) for (const st of STATES) for (const rel of RELATIONS) assert.ok(deny(after.rows[`allRead|${st}|sales|${rel}`][after.actions.indexOf(a)]), `${a} ${st} ${rel}`);
  reset();
});

test('REQ-073 · 权限表如实显示:4 格最高只读(没有「可编辑」选项)、库里存的「可编辑」按只读、恢复默认也是只读;Sales × Job Record 仍可编辑', () => {
  const CAPPED: [string, string][] = [['sales', 'checklist'], ['finance', 'record'], ['finance', 'checklist'], ['finance', 'schedule']];
  for (const [r, m] of CAPPED) {
    assert.deepEqual(T.allowedLevels(r as never, m as never), ['none', 'read'], `${r} × ${m} 下拉里没有「可编辑」`);
    assert.equal(T.CEILING[r as 'sales'][m as 'record'], 'read');
    assert.equal(T.defaultPermTable()[r as 'sales'][m as 'record'], 'read', `${r} × ${m}「恢复默认」= 只读`);
  }
  /* 上线前存进库的整张表(这几格是「可编辑」)—— 读出来按只读,不用迁移 */
  const stored = JSON.parse(JSON.stringify(T.defaultPermTable()));
  for (const [r, m] of CAPPED) stored[r][m] = 'edit';
  const clean = T.sanitizePermTable(stored);
  for (const [r, m] of CAPPED) assert.equal(clean[r as 'sales'][m as 'record'], 'read', `${r} × ${m} 存的「可编辑」按只读`);
  use(clean);
  assert.equal(P.canEditModule(SALLY, 'checklist'), false);
  assert.equal(P.canSeeModule(SALLY, 'checklist'), true, '只读 = 还看得到');
  for (const m of ['record', 'checklist', 'schedule'] as const) assert.equal(P.canEditModule({ name: 'Fay', role: 'finance' }, m), false, m);
  /* 仍然可调的:Sales × Job Record 可编辑 → 可以改成只读或不可见;Sales × 排期 / 通讯录、Finance × 通讯录 / 项目列表 不变(JM 1202) */
  assert.deepEqual(T.allowedLevels('sales', 'record'), ['none', 'read', 'edit']);
  assert.equal(T.defaultPermTable().sales.record, 'edit');
  for (const [r, m] of [['sales', 'schedule'], ['sales', 'contacts'], ['finance', 'contacts'], ['finance', 'projects'], ['finance', 'finance'], ['sales', 'projects']] as [string, string][]) {
    assert.equal(T.CEILING[r as 'sales'][m as 'record'], 'edit', `${r} × ${m} 不变`);
  }
  /* PM / Engineer 一格没动 */
  assert.deepEqual(T.CEILING.pm, { projects: 'edit', record: 'edit', checklist: 'edit', schedule: 'edit', finance: 'read', avcost: 'edit', contacts: 'edit', stats: 'read', users: 'none' });
  assert.deepEqual(T.CEILING.member, { projects: 'edit', record: 'edit', checklist: 'edit', schedule: 'edit', finance: 'read', avcost: 'read', contacts: 'edit', stats: 'read', users: 'none' });
  /* Sales × 排期 / 通讯录 的「可编辑」只管 Job Record 里那一栏 —— 表上有注,中英两套 */
  for (const m of ['schedule', 'contacts'] as const) { const n = T.CELL_NOTE.sales?.[m]; assert.ok(n && /Job Record/.test(n[0]) && /Job Record/.test(n[1]) && !/[\u4e00-\u9fff]/.test(n[1]), m); }
  reset();
});

test('REQ-073 · 财务、只读角色:Job Record 没有编辑入口、调 editJobRow 403;被指派成项目 PM 的财务账号也一样(判断按只读)', () => {
  reset();
  const p = proj();
  const row = p.jobRecord![0].id;
  for (const u of [{ name: 'Fay', role: 'finance' as Role }, { name: 'Vic', role: 'viewer' as Role }]) {
    assert.equal(P.canEditRecordIn(u, p), false, u.role);
    assert.throws(() => act(u, p, { type: 'editJobRow', id: row, field: 'detail', value: 'x' }), isPerm, u.role);
  }
  /* 被指派成负责 PM 的 Finance 账号:原来能改这个项目的 Job Record / 信息清单 / 排期,现在只读 */
  const q = proj({ owners: ['Fay'] } as never);
  const fay = { name: 'Fay', role: 'finance' as Role };
  assert.equal(P.canEdit(fay, q), true, '前提:他在 canEdit 里');
  assert.equal(P.canEditRecordIn(fay, q), false);
  assert.throws(() => act(fay, q, { type: 'editJobRow', id: q.jobRecord![0].id, field: 'detail', value: 'x' }), isPerm);
  assert.throws(() => act(fay, q, { type: 'setClStatus', item: q.checklist![0].items[0].id, value: 'received' }), isPerm);
  assert.throws(() => act(fay, q, { type: 'setRowStatus', pkg: 0, idx: 0, status: 'wip' }), isPerm);
  /* 被指派成负责 PM 的 Sales 账号:Job Record、排期照常能改,信息清单只读 */
  const r = proj({ owners: ['Sally'] } as never);
  act(SALLY, r, { type: 'editJobRow', id: r.jobRecord![0].id, field: 'detail', value: 'ok' });
  act(SALLY, r, { type: 'setRowStatus', pkg: 0, idx: 0, status: 'wip' });
  assert.throws(() => act(SALLY, r, { type: 'setClStatus', item: r.checklist![0].items[0].id, value: 'received' }), isPerm);
});

test('REQ-073 · 不加表、不加字段、不迁移:项目和权限表的数据结构没变', () => {
  reset();
  const keys = (o: object) => Object.keys(o).sort().join(',');
  assert.equal(keys(T.defaultPermTable()), 'finance,member,pm,sales');
  assert.equal(keys(T.defaultPermTable().sales), 'avcost,checklist,contacts,finance,projects,record,schedule,stats,users');
  assert.deepEqual(T.CEILING, JSON.parse(JSON.stringify(T.defaultPermTable())), '默认值 = 上限');
  const p = proj();
  const shape = keys(p);
  act(SALLY, p, { type: 'editJobRow', id: p.jobRecord![0].id, field: 'note', value: 'n' });
  assert.equal(keys(p), shape, 'Sales 改完项目上没有多出字段');
});
