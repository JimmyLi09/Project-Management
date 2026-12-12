/* REQ-087 · 可以只给某一个人加额外的培训内容(不影响过关和转正)。
   验收(文档 §3)逐条:
   ① JM 在「待我评估」选中 Alice,三种类型各加一条(读文档那条指定一篇知识库文档、建议完成日期填昨天);
   ② Alice:「我的培训」里有 3 条;读文档那条没打开文档前不能勾,打开后能勾;另外两条她自己不能标完成;
   ③ JM 给实操任务签核、给讲解打分(先不通过再通过):状态变成已完成,两次分数都看得到;
   ④ 建议完成日期是昨天的那条,完成前「已超 1 天」,出现在 JM 的「超过建议时间」里;完成后消失;
   ⑤ Alice 的各关进度、级别、转正条件和加额外内容之前完全一样;
   ⑥ 没完成的可以改、可以删;已完成的接口拒绝;
   ⑦ 另一个 PM(不是 Alice 的带教人)看不到也加不了;Alice 给自己加:403;别人调「我读完了」:403;
   ⑧ PD 可以给任何在培训名单里的人加;
   ⑨ 新文案中英两套;回退脚本在测试库跑一遍:表没有了,其他不变。
   另外:换了带教人新带教人接着做、「谁加的」不变;停用的人记录留着、不再提醒;站内提醒只一次;改名跟着改。
   测试数据:JM(Senior PM)带 Alice(PM,开了 LED 路径)和 Ben(新人期);Mia(PM)带 Kai;Candy 是 Sales;知识库有几篇文档;一个 LED 项目。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-087-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, insertProject, updateUser, setUserDisabled, getUserByUsername } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { markRead, levelsOf, viewOf } = await import('../../server/trainStore.ts');
const X = await import('../../server/extra087.ts');
const L = await import('../extra087.ts');
const { checkOwner } = await import('../../server/assignGate.ts');
const { createDoc } = await import('../../server/kb.ts');
const { newProject } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
type ExtraItem = import('../extra087.ts').ExtraItem;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'director'), BD = U('BD', 'bd');
const JM = U('JM', 'pm');        // Senior PM,Alice 和 Ben 的带教人
const ALICE = U('Alice', 'pm');  // PM,不在新人期,开了 LED 路径
const BEN = U('Ben', 'pm');      // 新人期
const MIA = U('Mia', 'pm');      // 另一个 PM(Senior PM,Kai 的带教人,不是 Alice 的)
const KAI = U('Kai', 'pm');
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, BD, JM, ALICE, BEN, MIA, KAI, CANDY]) createUser(`t087_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const DAY = 86400000;
const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const YESTERDAY = localDay(new Date(NOW - DAY));
const NEXT_WEEK = localDay(new Date(NOW + 7 * DAY));
const MSGS: string[] = [];
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) { MSGS.push(e.message); return e.status; } return 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { MSGS.push((e as Error).message); return (e as Error).message; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const mineOf = (who: typeof PD) => bundle(who, NOW).myExtras as ExtraItem[];
const extrasFor = (viewer: typeof PD, user: string) => (bundle(viewer, NOW).extras as ExtraItem[]).filter((x) => x.user === user);
const rubric = (n: number) => Array.from({ length: 4 }, (_, i) => ({ s: n, c: i === 0 ? '结构清楚' : '' }));

let DOC = '', DOC2 = '';
let PROJ: ReturnType<typeof newProject>;
const ids = { doc: 0, task: 0, present: 0 };
/* ⑤ 加额外内容之前 Alice 的样子 */
const before = { view: '', matrix: '', levels: '', gate: '', rows: '' };
const snapAlice = () => {
  const pb = bundle(PD, NOW);
  const rows = Object.fromEntries(['tr_tracks', 'tr_marks', 'tr_assess', 'tr_passes', 'skill_levels', 'skill_log', 'tr_promo', 'tr_probation'].map((t) => [t, d.prepare(`SELECT * FROM ${t} WHERE user = ?`).all('Alice')]));
  return {
    view: JSON.stringify(pb.people.find((p) => p.user === 'Alice')),
    matrix: JSON.stringify(pb.matrix!.find((r) => r.name === 'Alice')),
    levels: JSON.stringify(levelsOf(d, 'Alice')),
    gate: JSON.stringify(checkOwner(PROJ, 'Alice', true)),
    rows: JSON.stringify(rows),
  };
};

test('准备:带教关系、新人期、Alice 开 LED 路径、知识库文档、一个 LED 项目', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Alice', 'pm'], ['Ben', 'coord'], ['Mia', 'senior'], ['Kai', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Alice', 'Ben']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Kai', mentor: 'Mia' })), 200);
  assert.equal(status(() => run(BD, { op: 'startNovice', user: 'Ben' })), 200);
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Alice', biz: 'led' })), 200);
  DOC = createDoc({ title: 'LED 屏安装与验收规范', body: '箱体拼接、亮度、色温' }, 'PD').id;
  DOC2 = createDoc({ title: '客户讲解话术', body: '开场、要点、收尾' }, 'PD').id;
  PROJ = newProject({ name: 'P087-LED', client: 'C', services: ['led'], start: TODAY, owners: ['JM'] } as never);
  insertProject(PROJ);
  Object.assign(before, snapAlice());
  assert.ok(before.view.includes('"user":"Alice"'));
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tr_extra').get() as { n: number }).n, 0, '只多一张空表');
});

test('验收 ① · JM 给 Alice 加三种各一条;字段校验', () => {
  ids.doc = (run(JM, { op: 'extraAdd', user: 'Alice', text: '读《LED 屏安装与验收规范》', kind: 'doc', docId: DOC, due: YESTERDAY }).result as { id: number }).id;
  ids.task = (run(JM, { op: 'extraAdd', user: 'Alice', text: '跟一次 LED 现场安装并写总结', kind: 'task', due: NEXT_WEEK }).result as { id: number }).id;
  ids.present = (run(JM, { op: 'extraAdd', user: 'Alice', text: '给 JM 讲一遍 LED 报价的组成', kind: 'present' }).result as { id: number }).id;
  const list = extrasFor(JM, 'Alice');
  assert.equal(list.length, 3);
  assert.deepEqual(list.map((x) => x.kind), ['doc', 'task', 'present']);
  assert.ok(list.every((x) => x.addedBy === 'JM' && x.status === 'todo'));
  const doc = list.find((x) => x.id === ids.doc)!;
  assert.equal(doc.docTitle, 'LED 屏安装与验收规范');
  assert.equal(doc.due, YESTERDAY);
  assert.equal(doc.docRead, false);
  assert.equal(list.find((x) => x.id === ids.present)!.due, '', '建议完成日期可以不填');
  /* 校验:必填、120 个字、类型、日期、文档 */
  const base = { op: 'extraAdd', user: 'Alice', kind: 'task' };
  assert.equal(status(() => run(JM, { ...base, text: '   ' })), 400);
  assert.equal(status(() => run(JM, { ...base, text: '字'.repeat(121) })), 400);
  assert.equal(status(() => run(JM, { ...base, text: '字'.repeat(120), due: '2026-02-30' })), 400);
  assert.equal(status(() => run(JM, { ...base, text: 'x', kind: 'quiz' })), 400);
  assert.equal(status(() => run(JM, { ...base, text: 'x', kind: 'doc', docId: 'nope' })), 400);
  assert.equal(extrasFor(JM, 'Alice').length, 3, '校验不过的没有写进去');
  /* 实操 / 讲解不存文档 */
  const t = (run(JM, { op: 'extraAdd', user: 'Alice', text: '临时', kind: 'task', docId: DOC }).result as { id: number }).id;
  assert.equal(extrasFor(JM, 'Alice').find((x) => x.id === t)!.docId, '');
  run(JM, { op: 'extraDel', id: t });
  assert.equal(L.lateDays(YESTERDAY, TODAY), 1);
  assert.equal(L.lateDays(TODAY, TODAY), 0);
  assert.equal(L.lateDays(NEXT_WEEK, TODAY), 0);
  assert.equal(L.lateDays('', TODAY), 0);
  assert.equal(L.validDay('2026-02-29'), false);
  assert.equal(L.validDay('2028-02-29'), true);
});

test('站内提醒:Alice 的「我的待办」里出现 3 条新加的,点「知道了」后不再出现(只通知一次)', () => {
  const todo = X.extraTodos(d, 'Alice', TODAY);
  assert.deepEqual(todo.map((x) => x.id), [ids.doc, ids.task, ids.present]);
  assert.equal(X.extraTodos(d, 'JM', TODAY).length, 0, '加的人自己没有');
  assert.equal(X.markSeen(d, 'Mia', [ids.doc], NOW), 0, '别人点不掉');
  assert.equal(X.markSeen(d, 'Alice', todo.map((x) => x.id), NOW), 3);
  assert.equal(X.extraTodos(d, 'Alice', TODAY).length, 0);
  run(JM, { op: 'extraEdit', id: ids.task, text: '跟一次 LED 现场安装并写总结', kind: 'task', due: NEXT_WEEK });
  assert.equal(X.extraTodos(d, 'Alice', TODAY).length, 0, '改一下不再提醒一次');
});

test('验收 ④(完成前)· 昨天到期的那条「已超 1 天」,在 JM 的「超过建议时间」里', () => {
  const jm = bundle(JM, NOW);
  const late = (jm.extraLate as { id: number; user: string; days: number }[]);
  assert.deepEqual(late.map((x) => [x.id, x.user, x.days]), [[ids.doc, 'Alice', 1]]);
  assert.equal(mineOf(ALICE).find((x) => x.id === ids.doc)!.overdueDays, 1, 'Alice 自己也看得到');
  assert.equal(bundle(PD, NOW).extraLate.length, 1, 'PD 也看得到');
  assert.equal(bundle(MIA, NOW).extraLate.length, 0, '别人看不到');
});

test('验收 ② · Alice:3 条;读文档那条没打开前不能勾,打开后能勾;另外两条自己不能标完成', () => {
  const mine = mineOf(ALICE);
  assert.equal(mine.length, 3);
  assert.match(msg(() => run(ALICE, { op: 'extraRead', id: ids.doc })), /先打开这篇文档/);
  assert.equal(mineOf(ALICE).find((x) => x.id === ids.doc)!.status, 'todo');
  assert.equal(status(() => run(ALICE, { op: 'extraRead', id: ids.task })), 400, '实操任务不能自己勾');
  assert.equal(status(() => run(ALICE, { op: 'extraRead', id: ids.present })), 400, '讲解不能自己勾');
  assert.equal(status(() => run(ALICE, { op: 'extraSign', id: ids.task })), 403);
  assert.equal(status(() => run(ALICE, { op: 'extraScore', id: ids.present, scores: rubric(5) })), 403);
  /* 打开文档(GET /api/kb/<id> 记一笔)→ 能勾 */
  markRead(d, 'Alice', DOC, NOW);
  assert.equal(extrasFor(JM, 'Alice').find((x) => x.id === ids.doc)!.docRead, true, 'JM 看得到她打开过');
  assert.equal(status(() => run(ALICE, { op: 'extraRead', id: ids.doc })), 200);
  const doc = mineOf(ALICE).find((x) => x.id === ids.doc)!;
  assert.equal(doc.status, 'done');
  assert.equal(doc.doneBy, 'Alice');
  assert.equal(status(() => run(ALICE, { op: 'extraRead', id: ids.doc })), 409, '勾过了');
  /* 没指定文档的读文档:直接能勾 */
  const free = (run(JM, { op: 'extraAdd', user: 'Alice', text: '自己找两篇 LED 维护的文章看', kind: 'doc' }).result as { id: number }).id;
  assert.equal(status(() => run(ALICE, { op: 'extraRead', id: free })), 200);
});

test('验收 ④(完成后)· 读完以后不再超时,从 JM 的「超过建议时间」里消失', () => {
  assert.equal(bundle(JM, NOW).extraLate.length, 0);
  assert.equal(mineOf(ALICE).find((x) => x.id === ids.doc)!.overdueDays, 0);
});

test('验收 ③ · JM 签核实操、讲解先打不通过再打通过:已完成,两次分数都留着', () => {
  assert.equal(status(() => run(JM, { op: 'extraSign', id: ids.task, comment: '总结写得清楚' })), 200);
  let task = extrasFor(JM, 'Alice').find((x) => x.id === ids.task)!;
  assert.equal(task.status, 'done');
  assert.equal(task.doneBy, 'JM');
  assert.equal(task.comment, '总结写得清楚');
  assert.equal(status(() => run(JM, { op: 'extraSign', id: ids.task })), 409, '签过了');
  assert.equal(status(() => run(JM, { op: 'extraSign', id: ids.present })), 400, '讲解不是签核');
  assert.equal(status(() => run(JM, { op: 'extraScore', id: ids.task, scores: rubric(4) })), 400, '实操不是打分');
  /* 讲解:4 项都要打、1 – 5 分 */
  assert.equal(status(() => run(JM, { op: 'extraScore', id: ids.present, scores: rubric(4).slice(0, 3) })), 400);
  assert.equal(status(() => run(JM, { op: 'extraScore', id: ids.present, scores: rubric(6) })), 400);
  const r1 = run(JM, { op: 'extraScore', id: ids.present, scores: [{ s: 2, c: '报价结构讲乱了' }, { s: 3, c: '' }, { s: 3, c: '' }, { s: 3, c: '' }], comment: '下周再讲一次' }, NOW + 1000).result as { passed: boolean };
  assert.equal(r1.passed, false);
  let p = extrasFor(JM, 'Alice').find((x) => x.id === ids.present)!;
  assert.equal(p.status, 'todo', '没通过还是未完成');
  const r2 = run(JM, { op: 'extraScore', id: ids.present, scores: rubric(4), comment: '清楚了' }, NOW + 2000).result as { passed: boolean };
  assert.equal(r2.passed, true);
  p = extrasFor(JM, 'Alice').find((x) => x.id === ids.present)!;
  assert.equal(p.status, 'done');
  assert.deepEqual(p.scores.map((x) => [x.avg, x.passed, x.by]), [[2.75, false, 'JM'], [4, true, 'JM']]);
  assert.equal(p.scores[0].comment, '下周再讲一次');
  assert.equal(p.scores[0].scores[0].c, '报价结构讲乱了');
  assert.deepEqual(mineOf(ALICE).find((x) => x.id === ids.present)!.scores.length, 2, 'Alice 也看得到两次');
  assert.equal(status(() => run(JM, { op: 'extraScore', id: ids.present, scores: rubric(5) })), 409, '通过了不能再打');
  /* 通过标准和现有讲解一样:平均 ≥ 3.5、没有一项低于 3(按配置) */
  const pass = bundle(JM, NOW).config.pass;
  task = extrasFor(JM, 'Alice').find((x) => x.id === ids.task)!;
  assert.ok(pass.avg > 2.75 && task.status === 'done');
});

test('验收 ⑥ · 没完成的能改能删;已完成的接口拒绝', () => {
  const id = (run(JM, { op: 'extraAdd', user: 'Alice', text: '整理一份 LED 常见问题', kind: 'task' }).result as { id: number }).id;
  assert.equal(status(() => run(JM, { op: 'extraEdit', id, text: '整理一份 LED 常见问题(10 条)', kind: 'doc', docId: DOC2, due: NEXT_WEEK })), 200);
  const e = extrasFor(JM, 'Alice').find((x) => x.id === id)!;
  assert.deepEqual([e.text, e.kind, e.docId, e.due, e.addedBy], ['整理一份 LED 常见问题(10 条)', 'doc', DOC2, NEXT_WEEK, 'JM']);
  assert.equal(status(() => run(PD, { op: 'extraEdit', id, text: 'PD 也能改', kind: 'doc', due: '' })), 200);
  assert.equal(status(() => run(JM, { op: 'extraDel', id })), 200);
  assert.equal(extrasFor(JM, 'Alice').some((x) => x.id === id), false);
  for (const done of [ids.doc, ids.task, ids.present]) {
    assert.equal(status(() => run(JM, { op: 'extraEdit', id: done, text: '改一下', kind: 'task' })), 409, `改 ${done}`);
    assert.equal(status(() => run(PD, { op: 'extraDel', id: done })), 409, `删 ${done}`);
  }
  assert.match(msg(() => run(JM, { op: 'extraDel', id: ids.task })), /已完成的不能删/);
  /* 打过分(没通过)的讲解:可以改内容,不能改类型 */
  const pid = (run(JM, { op: 'extraAdd', user: 'Alice', text: '讲一遍灯光控制', kind: 'present' }).result as { id: number }).id;
  run(JM, { op: 'extraScore', id: pid, scores: rubric(2) });
  assert.equal(status(() => run(JM, { op: 'extraEdit', id: pid, text: '讲一遍灯光控制系统', kind: 'present' })), 200);
  assert.equal(status(() => run(JM, { op: 'extraEdit', id: pid, text: 'x', kind: 'task' })), 400);
  assert.equal(status(() => run(JM, { op: 'extraDel', id: pid })), 200, '没完成的(打过分也)能删');
  assert.equal(status(() => run(JM, { op: 'extraDel', id: 99999 })), 400);
});

test('验收 ⑦ · 另一个 PM 看不到也加不了;Alice 给自己加 403;别人调「我读完了」403', () => {
  const free = (run(JM, { op: 'extraAdd', user: 'Alice', text: '读《客户讲解话术》', kind: 'doc', docId: DOC2 }).result as { id: number }).id;
  const tid = (run(JM, { op: 'extraAdd', user: 'Alice', text: '陪 JM 去一次客户现场', kind: 'task' }).result as { id: number }).id;
  const mia = bundle(MIA, NOW);
  assert.equal((mia.extras as ExtraItem[]).filter((x) => x.user === 'Alice').length, 0, 'Mia 看不到');
  assert.equal(mia.people.some((p) => p.user === 'Alice'), false);
  assert.equal(status(() => run(MIA, { op: 'extraAdd', user: 'Alice', text: 'x', kind: 'task' })), 403);
  for (const op of ['extraEdit', 'extraDel', 'extraSign']) assert.equal(status(() => run(MIA, { op, id: tid, text: 'x', kind: 'task' })), 403, op);
  assert.equal(status(() => run(MIA, { op: 'extraScore', id: tid, scores: rubric(5) })), 403);
  assert.equal(status(() => run(CANDY, { op: 'extraAdd', user: 'Alice', text: 'x', kind: 'task' })), 403);
  assert.equal(status(() => run(BEN, { op: 'extraAdd', user: 'Alice', text: 'x', kind: 'task' })), 403);
  /* Alice 给自己加 / 改 / 签 */
  assert.equal(status(() => run(ALICE, { op: 'extraAdd', user: 'Alice', text: '我自己加', kind: 'doc' })), 403);
  assert.equal(status(() => run(ALICE, { op: 'extraEdit', id: tid, text: 'x', kind: 'task' })), 403);
  assert.equal(status(() => run(ALICE, { op: 'extraDel', id: tid })), 403);
  /* 别人调「我读完了」:带教人、PD、别的 PM 都 403 */
  markRead(d, 'JM', DOC2, NOW);
  markRead(d, 'PD', DOC2, NOW);
  for (const who of [JM, PD, MIA, BEN]) assert.equal(status(() => run(who, { op: 'extraRead', id: free })), 403, who.name);
  /* JM 不能给自己加(他自己没带教人,也不能给自己) */
  assert.equal(status(() => run(JM, { op: 'extraAdd', user: 'JM', text: 'x', kind: 'task' })), 403);
  /* 带教人看得到 Kai 吗?不 —— Kai 是 Mia 带的 */
  assert.equal(status(() => run(JM, { op: 'extraAdd', user: 'Kai', text: 'x', kind: 'task' })), 403);
  assert.equal(extrasFor(JM, 'Kai').length, 0);
  assert.equal(mineOf(ALICE).filter((x) => x.status === 'todo').length, 2);
});

test('验收 ⑧ · PD / BD / FW 可以给任何在培训名单里的人加;名单外的、自己:拒绝', () => {
  assert.equal(status(() => run(PD, { op: 'extraAdd', user: 'Ben', text: '读一遍 Audax 报价流程', kind: 'doc', due: TODAY })), 200);
  assert.equal(status(() => run(BD, { op: 'extraAdd', user: 'Kai', text: '跟 Sales 去一次客户', kind: 'task' })), 200);
  assert.equal(status(() => run(FW, { op: 'extraAdd', user: 'Alice', text: '给 FW 讲一遍项目复盘', kind: 'present' })), 200);
  assert.equal(extrasFor(PD, 'Ben').length, 1);
  assert.equal(extrasFor(PD, 'Kai').length, 1);
  assert.equal(extrasFor(MIA, 'Kai').length, 1, 'Kai 的带教人 Mia 看得到 BD 加的');
  assert.equal(extrasFor(PD, 'Kai')[0].addedBy, 'BD');
  assert.equal(status(() => run(PD, { op: 'extraAdd', user: 'Candy', text: 'x', kind: 'task' })), 400, 'Sales 不在培训名单里');
  assert.equal(status(() => run(PD, { op: 'extraAdd', user: 'PD', text: 'x', kind: 'task' })), 403, '不能给自己加');
  assert.equal(status(() => run(PD, { op: 'extraAdd', user: 'Nobody', text: 'x', kind: 'task' })), 400);
  /* 今天到期的不算超时 */
  assert.equal(bundle(PD, NOW).extraLate.length, 0);
  assert.equal(bundle(PD, NOW + DAY).extraLate.some((x: { user: string; days: number }) => x.user === 'Ben' && x.days === 1), true, '第二天算超 1 天');
});

test('换了带教人:新带教人接着签核 / 打分,「谁加的」不变;旧带教人不能再动', () => {
  const tid = mineOf(ALICE).find((x) => x.text === '陪 JM 去一次客户现场')!.id;
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Alice', mentor: 'Mia' })), 200);
  assert.equal(status(() => run(JM, { op: 'extraSign', id: tid })), 403, '旧带教人');
  assert.equal(extrasFor(JM, 'Alice').length, 0, '旧带教人看不到了');
  assert.equal(extrasFor(MIA, 'Alice').length > 0, true, '新带教人看得到');
  assert.equal(status(() => run(MIA, { op: 'extraSign', id: tid, comment: 'Mia 签' })), 200);
  const t = extrasFor(MIA, 'Alice').find((x) => x.id === tid)!;
  assert.deepEqual([t.addedBy, t.doneBy], ['JM', 'Mia']);
  assert.equal(status(() => run(PD, { op: 'setMentor', user: 'Alice', mentor: 'JM' })), 200);
});

test('验收 ⑤ · Alice 的各关进度、级别、转正条件、派项目检查和加额外内容之前完全一样', () => {
  const now = snapAlice();
  assert.equal(now.view, before.view, '各关进度');
  assert.equal(now.matrix, before.matrix, '能力矩阵那一行(级别、晋级条件、出关)');
  assert.equal(now.levels, before.levels, '级别');
  assert.equal(now.gate, before.gate, '派项目限制');
  assert.equal(now.rows, before.rows, '培训记录的表一行没变');
  /* 新人期的 Ben:关卡、出关条件也不受影响(他也有一条额外内容) */
  const v = viewOf(d, 'Ben', NOW);
  assert.equal(JSON.stringify(v).includes('读一遍 Audax 报价流程'), false);
});

test('停用 / 删除的人:记录保留,不再出现在列表和提醒里', () => {
  const kai = getUserByUsername('t087_kai')!;
  const n = (d.prepare('SELECT COUNT(*) n FROM tr_extra WHERE user = ?').get('Kai') as { n: number }).n;
  run(PD, { op: 'extraAdd', user: 'Kai', text: '昨天到期的', kind: 'task', due: YESTERDAY });
  assert.equal(bundle(MIA, NOW).extraLate.some((x: { user: string }) => x.user === 'Kai'), true);
  setUserDisabled(kai.id, true);
  assert.equal((d.prepare('SELECT COUNT(*) n FROM tr_extra WHERE user = ?').get('Kai') as { n: number }).n, n + 1, '记录还在');
  for (const who of [PD, MIA]) {
    const b = bundle(who, NOW);
    assert.equal(b.extraLate.some((x: { user: string }) => x.user === 'Kai'), false, `${who.name} 不再被提醒`);
    assert.equal((b.extras as ExtraItem[]).some((x) => x.user === 'Kai'), false);
  }
  assert.equal(status(() => run(PD, { op: 'extraAdd', user: 'Kai', text: 'x', kind: 'task' })), 400, '停用的人不能再加');
  setUserDisabled(kai.id, false);
});

test('改名(REQ-051):本人、谁加的、谁完成的、打分的人都跟着改', () => {
  const jm = getUserByUsername('t087_jm')!;
  updateUser(jm.id, { name: 'JM Wong' });
  const rows = d.prepare("SELECT added_by, done_by, scores FROM tr_extra WHERE user = 'Alice'").all() as { added_by: string; done_by: string; scores: string }[];
  assert.ok(rows.some((r) => r.added_by === 'JM Wong'));
  assert.ok(!rows.some((r) => r.added_by === 'JM' || r.done_by === 'JM'));
  assert.ok(rows.some((r) => r.scores.includes('"by":"JM Wong"')) && !rows.some((r) => r.scores.includes('"by":"JM"')));
  const alice = getUserByUsername('t087_alice')!;
  updateUser(alice.id, { name: 'Alice Lee' });
  assert.equal((d.prepare("SELECT COUNT(*) n FROM tr_extra WHERE user = 'Alice'").get() as { n: number }).n, 0);
  assert.ok(mineOf(U('Alice Lee', 'pm')).length >= 5);
  updateUser(alice.id, { name: 'Alice' });
  updateUser(jm.id, { name: 'JM' });
});

test('验收 ⑨ · 新文案中英两套(接口的错误、页面上的类型名)', () => {
  assert.ok(MSGS.length >= 20, `收集到 ${MSGS.length} 条`);
  for (const m of new Set(MSGS)) two(m);
  for (const k of L.EXTRA_KINDS) {
    assert.match(L.EXTRA_KIND_NAME[k].zh, CJK);
    assert.doesNotMatch(L.EXTRA_KIND_NAME[k].en, CJK);
    assert.match(L.EXTRA_KIND_HINT[k].zh, CJK);
    assert.doesNotMatch(L.EXTRA_KIND_HINT[k].en, CJK);
  }
});

test('验收 ⑨ · 回退脚本:先导出,再删表;别的表一行不变;再跑一次没事', async () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const rdir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-087-rb-'));
  const copy = path.join(rdir, 'audax.db');
  await d.backup(copy);
  const runScript = (...a: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req087-rollback.ts', copy, ...a], { cwd: root, env: { ...process.env, AUDAX_DATA_DIR: rdir }, encoding: 'utf8' });
  const dump = (db: InstanceType<typeof Database>) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
    .map((t) => [t.name, db.prepare(`SELECT * FROM ${t.name}`).all() as Record<string, unknown>[]]));
  let c = new Database(copy, { readonly: true });
  const b0 = dump(c);
  c.close();
  const n = b0.tr_extra.length;
  assert.ok(n >= 8, `准备的数据:${n} 条`);
  const dry = runScript();
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, new RegExp(`tr_extra:${n} 条`));
  assert.match(dry.stdout, /这是预览,没有改库/);
  c = new Database(copy, { readonly: true });
  assert.deepEqual(dump(c), b0, '预览没有改库');
  c.close();
  const ap = runScript('--apply');
  assert.equal(ap.status, 0, ap.stderr);
  assert.match(ap.stdout, /回退完成/);
  assert.ok(fs.readdirSync(path.join(rdir, 'backups')).some((f) => /^pre-req087-rollback-.*\.db$/.test(f)), '先备份');
  const out = fs.readdirSync(path.join(rdir, 'migrations'));
  const jf = out.find((f) => f.endsWith('.json'))!;
  assert.ok(jf && out.some((f) => f.endsWith('.md')));
  const exported = JSON.parse(fs.readFileSync(path.join(rdir, 'migrations', jf), 'utf8')) as { tr_extra: Record<string, unknown>[] };
  assert.equal(exported.tr_extra.length, n, '导出了每一条');
  assert.ok(exported.tr_extra.some((r) => Array.isArray(r.scores) && (r.scores as unknown[]).length === 2), '打分记录导出成 JSON');
  c = new Database(copy, { readonly: true });
  const a0 = dump(c);
  c.close();
  assert.equal('tr_extra' in a0, false, '表没有了');
  /* sqlite_sequence 里 tr_extra 的自增计数是这张表自己的,删表时 SQLite 一起删 */
  const rest = Object.fromEntries(Object.entries(b0).filter(([t]) => t !== 'tr_extra').map(([t, list]) => [t, t === 'sqlite_sequence' ? list.filter((r) => r.name !== 'tr_extra') : list]));
  assert.deepEqual(a0, rest, '别的表一行不变');
  const again = runScript('--apply');
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /没有这张表/);
});
