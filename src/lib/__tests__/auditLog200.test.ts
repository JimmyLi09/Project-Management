/* 修复 · 项目动态满 200 条以后,永久记录(audit_log)漏记
   项目文档里的 p.log 最多留 200 条(最新的在前,多了从尾巴截掉);每一条另外还要写进永久的 audit_log(不截)。
   原来「这次动作新加了哪几条」是用动作前后的长度差算的:满 200 条以后长度不再变,差永远是 0,audit_log 从此一条都不记。
   这里验:
   ① 纯算法(lib/logDiff):没满 / 满了 / 一次加两条 / 插在中间 / 整个数组换了 / 条目被重建,都找得到这次新加的;
   ② 真的动作(applyAction):一个已经有 200 条动态的项目,再做动作,每次都找得到新加的那一条;
   ③ 真的库:转正式、并入、普通动作 —— 满 200 条的项目,audit_log 照样多一行(原来多 0 行)。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-log200-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { markLog, newLogEntries, LOG_CAP } = await import('../logDiff.ts');
const { newProject } = await import('../project.ts');
const { applyAction } = await import('../../server/actions.ts');
const DB = await import('../../server/db.ts');
const { getDb, insertProject, getProject, saveProjectCAS, listAudit, auditNew } = DB;
const { convertApproach, mergeApproach } = await import('../../server/approach.ts');
type Project = import('../types.ts').Project;

type E = { at: number; by: string; text: string; k?: string };
const mk = (n: number, tag = 'old'): E[] => Array.from({ length: n }, (_, i) => ({ at: 1000 + (n - i), by: 'PD', text: `${tag} ${n - i}`, k: 'x.y' }));
/* 平台里往动态里加一条的写法(server/actions.ts 的 logIt):插到最前面,超过 200 条从尾巴截 */
const push = (log: E[], e: E) => { log.unshift(e); if (log.length > LOG_CAP) log.length = LOG_CAP; };
/* 原来的算法:比长度 */
const byLength = (log: E[], lenBefore: number) => log.slice(0, Math.max(0, log.length - lenBefore));

test('常量:动态最多留 200 条', () => { assert.equal(LOG_CAP, 200); });

test('① 没满 200 条:新算法和原来的结果一样', () => {
  const log = mk(5);
  const len = log.length, mark = markLog(log);
  const e = { at: 9000, by: 'JM', text: '新的一条', k: 'a.b' };
  push(log, e);
  assert.deepEqual(newLogEntries(log, mark), [e]);
  assert.deepEqual(byLength(log, len), [e]);
});

test('① 满 200 条:原来的算法一条都找不到,新算法找得到', () => {
  const log = mk(200);
  const len = log.length, mark = markLog(log);
  const e = { at: 9000, by: 'JM', text: '第 201 条', k: 'a.b' };
  push(log, e);
  assert.equal(log.length, 200);
  assert.deepEqual(byLength(log, len), [], '这就是漏记的原因:长度没变,差是 0');
  assert.deepEqual(newLogEntries(log, mark), [e]);
});

test('① 差几条就满(198 条)时一次加 3 条:原来只认 2 条,新算法 3 条都在,顺序和动态里一样(最新的在前)', () => {
  const log = mk(198);
  const len = log.length, mark = markLog(log);
  const a = { at: 9001, by: 'JM', text: 'a' }, b = { at: 9002, by: 'JM', text: 'b' }, c = { at: 9003, by: 'JM', text: 'c' };
  push(log, a); push(log, b); push(log, c);
  assert.equal(byLength(log, len).length, 2);
  assert.deepEqual(newLogEntries(log, mark), [c, b, a]);
});

test('① 新的一条插在中间(不在最前面)也认得出来', () => {
  const log = mk(200);
  const mark = markLog(log);
  const top = { at: 9002, by: 'JM', text: '动作本身' }, below = { at: 9002, by: 'JM', text: '跟着记的一条' };
  push(log, top);
  log.splice(1, 0, below);
  if (log.length > LOG_CAP) log.length = LOG_CAP;
  assert.deepEqual(newLogEntries(log, mark), [top, below]);
});

test('① 数组整个换成新的(售前记录的写法 p.log = [e, ...p.log])也一样', () => {
  let log = mk(200);
  const mark = markLog(log);
  const e = { at: 9000, by: 'Sales', text: '转为正式项目' };
  log = [e, ...log];
  if (log.length > LOG_CAP) log.length = LOG_CAP;
  assert.deepEqual(newLogEntries(log, mark), [e]);
});

test('① 什么都没加 = 空;动作之前没有动态(undefined)= 全是新的;之后没有动态 = 空', () => {
  const log = mk(200);
  assert.deepEqual(newLogEntries(log, markLog(log)), []);
  const e = { at: 1, by: 'x', text: 't' };
  assert.deepEqual(newLogEntries([e], markLog(undefined)), [e]);
  assert.deepEqual(newLogEntries(undefined, markLog([e])), []);
  assert.deepEqual(newLogEntries(null, markLog(null)), []);
});

test('① 条目被重建过(对象不是原来那个了):不会把 200 条旧的都当成新的,只认内容真的没见过的', () => {
  const log = mk(200);
  const mark = markLog(log);
  const e = { at: 9000, by: 'JM', text: '真的新的' };
  const rebuilt = [e, ...log.map((x) => ({ ...x }))].slice(0, LOG_CAP);
  assert.deepEqual(newLogEntries(rebuilt, mark), [e]);
  /* 内容一模一样的两条(同一毫秒、同一个人、同一句话)里只有一条是旧的 → 另一条算新的 */
  const twin = { ...log[0] };
  const rebuilt2 = [twin, ...log.map((x) => ({ ...x }))].slice(0, LOG_CAP);
  assert.equal(newLogEntries(rebuilt2, mark).length, 1);
});

/* ── ② 真的动作 ── */
const PD = { name: 'PD', role: 'director' as const };
const SALES = { name: 'Sales', role: 'sales' as const };
function fullProject(name: string, n = 200): Project {
  const p = newProject({ name, client: 'C', services: ['cgi'], start: '' } as never);
  p.log = mk(n) as Project['log'];
  return p;
}

test('② 已经有 200 条动态的项目:连做 5 次动作,每次都找得到这次新加的,动态还是 200 条', () => {
  const p = fullProject('Full');
  for (let i = 1; i <= 5; i++) {
    const len = (p.log || []).length, mark = markLog(p.log);
    applyAction(PD, p, { type: 'setClient', value: `客户 ${i}` } as never);
    const added = newLogEntries(p.log, mark);
    assert.equal(added.length, 1, `第 ${i} 次`);
    assert.equal(added[0], p.log![0]);
    assert.equal(byLength(p.log as E[], len).length, 0, '原来的算法:0 条');
    assert.equal(p.log!.length, 200);
  }
});

/* ── ③ 真的库 ── */
const auditCount = (id: string) => (getDb().prepare('SELECT COUNT(*) AS n FROM audit_log WHERE project_id = ?').get(id) as { n: number }).n;

test('③ 普通动作:满 200 条的项目,存完以后 audit_log 多一行,内容就是这次的那一条', () => {
  const p = fullProject('Audit A');
  insertProject(p);
  const before = auditCount(p.id);
  for (let i = 1; i <= 3; i++) {
    const cur = getProject(p.id)!;
    const mark = markLog(cur.log);
    applyAction(PD, cur, { type: 'setClient', value: `客户 ${i}` } as never);
    assert.notEqual(saveProjectCAS(cur, cur.version || 0), null);
    assert.equal(auditNew(cur.id, cur, mark), 1);
  }
  assert.equal(auditCount(p.id), before + 3);
  const rows = listAudit(p.id, 10);
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.by === 'PD' && r.k === getProject(p.id)!.log![0].k));
  assert.equal(getProject(p.id)!.log!.length, 200);
});

test('③ 没满 200 条的项目:和以前一样,一次动作一行,不多不少', () => {
  const p = fullProject('Audit B', 3);
  insertProject(p);
  const cur = getProject(p.id)!;
  const mark = markLog(cur.log);
  applyAction(PD, cur, { type: 'setClient', value: '新客户' } as never);
  saveProjectCAS(cur, cur.version || 0);
  assert.equal(auditNew(cur.id, cur, mark), 1);
  assert.equal(auditNew(cur.id, cur, markLog(cur.log)), 0, '没有新条目 = 不写');
  assert.equal(auditCount(p.id), 1);
});

function approach(name: string, n = 200): Project {
  const p = fullProject(name, n);
  p.serial = undefined as never;
  p.approach = { status: 'open', source: 'av', createdAt: Date.now() };
  return p;
}

test('③ 售前记录转正式:动态已经 200 条,audit_log 里照样有「转为正式项目」这一条', () => {
  const ap = approach('Pre-sale A');
  insertProject(ap);
  assert.equal(auditCount(ap.id), 0);
  const out = convertApproach(SALES, ap.id, {});
  assert.equal(out.approach?.status, 'converted');
  const rows = listAudit(ap.id, 10);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].k, 'approach.convert');
  assert.equal(rows[0].by, 'Sales');
});

test('③ 售前记录并入项目:两边动态都已经 200 条,两边的 audit_log 都有这次的记录', () => {
  const ap = approach('Pre-sale B');
  const t = fullProject('Target');
  insertProject(ap); insertProject(t);
  mergeApproach(SALES, ap.id, t.id);
  const a = listAudit(ap.id, 10), b = listAudit(t.id, 10);
  assert.ok(a.some((r) => r.k === 'approach.merged'), '售前记录这边');
  assert.ok(b.some((r) => r.k === 'approach.mergeIn'), '目标项目这边');
  /* 目标项目里这次新加的每一条都进了 audit_log(并入可能顺带「加业务」) */
  const target = getProject(t.id)!;
  const fresh = target.log!.filter((e) => !String(e.text).startsWith('old '));
  assert.equal(b.length, fresh.length);
});
