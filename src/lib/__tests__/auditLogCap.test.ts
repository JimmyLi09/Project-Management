/* 永久审计(audit_log)在项目日志满 200 条之后不能漏记。
   原因:几个调用点用「动作前后 p.log 的长度差」找这次新写的日志。项目内日志最多留 200 条(logIt 里截断),
   满了以后长度前后都是 200、差是 0,appendAudit 收到空数组就什么都不写 —— 项目里的日志还在滚动,永久审计却停了。
   改法:动作前记下最上面那条,动作后取它上面的(logAddedSince)。项目内 200 条上限不变。
   已经漏掉的 audit_log 行补不回来,也不补。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-auditcap-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, getProject, insertProject } = await import('../../server/db.ts');
const { applyAction, logAddedSince } = await import('../../server/actions.ts');
const { convertApproach, mergeApproach } = await import('../../server/approach.ts');
const { migrate, newProject } = await import('../project.ts');
type Project = import('../types.ts').Project;

const d = getDb();
const PD = { name: 'PD', role: 'director' } as never;
let seq = 0;
/* 一个日志已经有 n 条的项目(默认满 200 条) */
const mk = (services: string[], n = 200, extra: Record<string, unknown> = {}): Project => {
  const p = migrate(newProject({ name: `T${++seq}`, client: 'C', services, start: '2026-12-07' } as never));
  p.log = Array.from({ length: n }, (_, i) => ({ at: 1000 - i, by: 'PD', text: `old ${i}` }));
  return Object.assign(p, extra);
};
const audited = (id: string) => (d.prepare('SELECT k FROM audit_log WHERE project_id = ? ORDER BY id').all(id) as { k: string | null }[]).map((r) => r.k);
const setQn = (p: Project, v: string) => applyAction(PD, p, { type: 'setQuotationNo', value: v } as never);

test('日志满 200 条:动作前后长度差是 0;按「动作前最上面那条」取,拿得到这次新写的', () => {
  const p = mk(['cgi']);
  const len0 = p.log.length, top = p.log[0];
  setQn(p, 'Q-1');
  assert.equal(p.log.length, 200, '项目内日志仍然最多 200 条');
  assert.equal(p.log.length - len0, 0, '长度差是 0 —— 按长度差算就漏记');
  const added = logAddedSince(p, top);
  assert.deepEqual(added.map((e) => e.k), ['proj.quotationNo']);
  assert.equal(added[0], p.log[0]);
});

test('没满、刚好满、空日志、一次写几条、什么都没写', () => {
  for (const n of [0, 3, 199]) {
    const p = mk(['cgi'], n);
    const top = p.log[0];
    setQn(p, 'Q-1');
    assert.deepEqual(logAddedSince(p, top).map((e) => e.k), ['proj.quotationNo'], `原有 ${n} 条`);
  }
  const p = mk(['cgi']);
  const top = p.log[0];
  assert.deepEqual(logAddedSince(p, top), [], '什么都没写');
  setQn(p, 'Q-1'); setQn(p, 'Q-2');
  assert.deepEqual(logAddedSince(p, top).map((e) => e.p?.value), ['Q-2', 'Q-1'], '新的在前,和项目日志同一个顺序');
});

test('售前转正式(convertApproach):日志满 200 条,永久审计照样写', () => {
  const ap = mk(['led'], 200, { approach: { status: 'open', source: 'av', createdAt: 1 } });
  insertProject(ap);
  convertApproach(PD, ap.id, { quotationNo: 'Q-2026-900', pm: 'Ken' });
  const saved = getProject(ap.id)!;
  assert.equal(saved.log.length, 200);
  assert.deepEqual(saved.log.slice(0, 3).map((e) => e.k), ['owner.add', 'proj.quotationNo', 'approach.convert']);
  assert.deepEqual(audited(ap.id), ['owner.add', 'proj.quotationNo', 'approach.convert']);
});

test('售前并入已有项目(mergeApproach):两边日志都满 200 条,两边的永久审计都写', () => {
  const t = mk(['cgi'], 200, { serial: 900 });
  const ap = mk(['led'], 200, { approach: { status: 'open', source: 'av', createdAt: 1 } });
  insertProject(t); insertProject(ap);
  const tTop = t.log[0];
  mergeApproach(PD, ap.id, t.id);
  const tSaved = getProject(t.id)!;
  const tNew = tSaved.log.slice(0, tSaved.log.findIndex((e) => e.text === tTop.text)).map((e) => e.k);
  assert.ok(tNew.length >= 2 && tNew[0] === 'approach.mergeIn', `目标项目新写的日志:${tNew.join(',')}`);
  assert.deepEqual(audited(t.id), tNew);
  assert.deepEqual(audited(ap.id), ['approach.merged']);
});

test('没有哪个文件还在按 p.log 的长度差算(项目接口、修改记录附件接口在这里调不了,看源码)', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const walk = (p: string): string[] => fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((f) => walk(path.join(p, f))) : [p];
  const files = ['app', 'server'].flatMap((s) => walk(path.join(root, 'src', s))).filter((f) => /\.tsx?$/.test(f) && !f.includes('__tests__'));
  const hits = files.filter((f) => /\.log \|\| \[\]\)\.length\s*-/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
  assert.deepEqual(hits, []);
  for (const f of ['src/app/api/projects/[id]/route.ts', 'src/app/api/projects/[id]/rev-files/route.ts']) {
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /logAddedSince\(p, logTop\)/, f);
  }
});
