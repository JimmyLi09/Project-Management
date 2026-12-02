/* REQ-073 · Sales 可以改所有项目的 Job Record(和 PD / BD 一样,不看是不是自己的项目)。
   9 个动作放开给 Sales:setRecord、addScopeItem / editScopeItem / removeScopeItem、addJobRow / editJobRow / removeJobRow / pasteJobRows、addServicePackage。
   不变:积分档(setPkgTier)、信息清单、排期、财务照旧不给 Sales;PM / Engineer 的规则一个字不变;权限表这一格照旧管得住。
   这里的「接口 403」= applyAction 抛 PermissionError(项目 PATCH 接口把它原样回成 403);端到端另外打了真接口。
   权限矩阵对照:所有角色 × 身份 × 项目状态 × 权限表两种设置 × 每一个项目动作,和升级前(req073-matrix-before.json,由 main 上的代码跑出来)
   逐格比,唯一的差别只能是 Sales 在这 9 个动作上从拒绝变成允许。 */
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
  /* 删业务本来就给 Sales(REQ-026 / 051),不变 */
  const n = p.packages.length;
  act(SALLY, p, { type: 'removeServicePackage', pkg: 2 });
  assert.equal(p.packages.length, n - 1);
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

test('REQ-073 · PM / Engineer / Finance / 只读 / 成员的规则一个字不变:canEditRecord 对他们 = canEdit', () => {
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

test('REQ-073 · 权限矩阵对照:所有角色 × 所有项目动作,升级前后允许 / 拒绝一样,唯一的差别 = Sales 在 9 个 Job Record 动作上从拒绝变成允许', () => {
  const before = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'req073-matrix-before.json'), 'utf8'));
  const after = permMatrix({ applyAction, PermissionError, ValidationError, newProject, ACTION_MODULE: T.ACTION_MODULE,
    setServerPermSource: T.setServerPermSource, setPermSource: T.setPermSource, defaultPermTable: T.defaultPermTable } as never);
  /* 对照的是同一套:动作一个不少(ACTION_MODULE 全部 + 只给 PD / BD 的那几个)、每个角色 × 身份 × 状态 × 表设置都在 */
  assert.deepEqual(after.actions, before.actions);
  assert.deepEqual(Object.keys(after.rows).sort(), Object.keys(before.rows).sort());
  for (const a of Object.keys(T.ACTION_MODULE)) assert.ok(after.actions.includes(a), a);
  assert.equal(Object.keys(after.rows).length, 2 * STATES.length * ROLES.length * RELATIONS.length);
  const diffs = permDiffs(before, after);
  const unexpected = diffs.filter((d) => !(d.row.split('|')[2] === 'sales' && JOB9.includes(d.action) && d.before === 'p' && d.after !== 'p'));
  assert.deepEqual(unexpected, [], '除了 Sales 的 9 个 Job Record 动作,不能有别的格变了');
  /* 变了的正好是:出厂权限表下,Sales 在原来改不了的身份(不是 PM / 工程师 / 协助 / 编辑授权)× 4 种状态(已关闭的售前记录除外)× 9 个动作,都变成「成功」 */
  assert.equal(diffs.length, 9 * 4 * 4);
  for (const d of diffs) {
    const [variant, st, role, rel] = d.row.split('|');
    assert.equal(variant, 'default'); assert.equal(role, 'sales');
    assert.ok(['none', 'backup', 'shadow', 'assignee'].includes(rel), rel);
    assert.notEqual(st, 'approachClosed');
    assert.equal(d.after, 'o', `${d.row} ${d.action} 是真的做成了`);
  }
  /* 「可调的格子全部只读」那套设置下,Sales 照旧一个都改不了 */
  for (const a of JOB9) for (const st of STATES) for (const rel of RELATIONS) assert.equal(after.rows[`allRead|${st}|sales|${rel}`][after.actions.indexOf(a)], 'p', `${a} ${st} ${rel}`);
  reset();
});

test('REQ-073 · 不加表、不加字段、不迁移:项目和权限表的数据结构没变', () => {
  reset();
  const keys = (o: object) => Object.keys(o).sort().join(',');
  assert.equal(keys(T.defaultPermTable()), 'finance,member,pm,sales');
  assert.equal(keys(T.defaultPermTable().sales), 'avcost,checklist,contacts,finance,projects,record,schedule,stats,users');
  assert.deepEqual(T.CEILING, JSON.parse(JSON.stringify(T.defaultPermTable())), '上限(把关用的)没动');
  const p = proj();
  const shape = keys(p);
  act(SALLY, p, { type: 'editJobRow', id: p.jobRecord![0].id, field: 'note', value: 'n' });
  assert.equal(keys(p), shape, 'Sales 改完项目上没有多出字段');
});
