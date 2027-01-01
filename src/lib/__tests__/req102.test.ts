/* REQ-102 · Job Record:锁定交接时的数量;收尾时填实际完成;两边对比。
   验收(文档 §3)逐条(页面上的在端到端里测;这里测规则和接口):
   ① 新项目:Sales 提交交接后有「交接时」那一份,数字和提交那一刻一致;
   ② PM 接单前 Sales 改数量 → 「交接时」跟着变;接单后再改 → 不变,旁边 +1;
   ③ 交接后新增的行 = 「交接后新增」;删掉的行还列得出来;
   ④ 「180s」→「200s」=「不一样」,不参与合计;
   ⑤ 提交完成包必须过「核对数量」;不一样的行没写原因提交不了;填的数不改 Job Record 的 Quantity;
   ⑦ PD 退回后重新提交,带出上一次填的;
   ⑧ 没有任何接口能改锁定的那份(含 PD 账号);
   ⑨ 升级:已交接未完成的项目补锁,标「上线时补锁」;升级报告列出;回退;
   ⑩ 硬件:额外项目行同样锁;登记表字段变了列得出来;
   ⑪ 没有 4 栏行的项目提交完成包不用核对;
   权限:不能提交完成包的人 403;看不到 Job Record 的人拿不到这几份。(⑥ 三处一致在端到端里看页面) */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-102-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, insertProject, getProject, importJobRows, importRegisterRecords } = await import('../../server/db.ts');
const { applyAction, PermissionError, ValidationError } = await import('../../server/actions.ts');
const S = await import('../../server/qty102.ts');
const Q = await import('../qty102.ts');
const { migrate, newProject } = await import('../project.ts');
const { getBuiltinTemplate } = await import('../templates.ts');
const { setServerJobFormatSource } = await import('../jobFormat.ts');
const { defaultPermTable, setServerPermSource, ACTION_MODULE } = await import('../permTable.ts');
const { redactProject } = await import('../permRedact.ts');
const { logText } = await import('../logmsg.ts');
type Project = import('../types.ts').Project;

const d = getDb();
setServerJobFormatSource(() => ({}));
const PD = { name: 'PD', role: 'director' } as never;
const BD = { name: 'BD', role: 'bd' } as never;
const CANDY = { name: 'Candy', role: 'sales' } as never;
const KEN = { name: 'Ken', role: 'pm' } as never;      // 负责 PM
const SKYE = { name: 'Skye', role: 'pm' } as never;    // 不在这个项目上的 PM
const DYLAN = { name: 'Dylan', role: 'member' } as never;
const FIN = { name: 'Fiona', role: 'finance' } as never;
const VIEW = { name: 'Vee', role: 'viewer' } as never;
const CJK = /[㐀-鿿]/;
const act = (u: unknown, p: Project, a: unknown) => applyAction(u as never, p, a as never, { tplForSvc: getBuiltinTemplate });
let seq = 0;
const mk = (services: string[], name = `T${++seq}`) => migrate(newProject({ name, client: 'C', services, start: '2026-12-07', owners: ['Ken'] } as never));
const rowsOf = (p: Project, svc: string) => p.jobRecord!.filter((r) => r.svc === svc);
const setQty = (u: unknown, p: Project, id: string, v: string) => act(u, p, { type: 'editJobRow', id, field: 'qty', value: v });
const lockJson = (p: Project) => JSON.stringify(p.qtyLock);
const isVal = (msg: string) => (e: Error) => e instanceof ValidationError && e.message === msg;
const bilingual = (s: string) => { const [zh, en] = s.split(' / '); assert.ok(CJK.test(zh) && en && !CJK.test(en), s); };

/* 效果图 4 行(3 / 1 / 1 / 180s)+ 动画 1 行 + LED(硬件,登记表 + 1 行额外项目) */
function seed(): Project {
  const p = mk(['cgi', 'ani', 'led']);
  act(PD, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Interior View', qty: '3', note: '' } });
  act(PD, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Section View', qty: '1', note: '' } });
  act(PD, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Outdoor Garden View', qty: '1', note: '' } });
  act(PD, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Walkthrough', qty: '180s', note: '' } });
  act(PD, p, { type: 'addJobRow', svc: 'ani', values: { item: 'Animation', detail: 'Main film', qty: '1 set', note: '' } });
  const led = p.packages.findIndex((x) => x.svc === 'led');
  act(PD, p, { type: 'setRecord', pkg: led, patch: { dimL: '5120', dimH: '2880', brand: 'Absen' } });
  act(PD, p, { type: 'addJobRow', svc: 'led', pk: p.packages[led].id, values: { item: 'Installation', detail: 'On-site', qty: '1', note: '' } });
  return p;
}
const handover = (p: Project) => act(CANDY, p, { type: 'submitHandover', salesBrief: '报价 Q-1' });
const accept = (p: Project) => act(KEN, p, { type: 'acceptHandover' });

test('REQ-102 数量怎么比:数字算差(+1 / −1),一样留空,文字不一样 =「不一样」,交接时没有 =「交接后新增」', () => {
  assert.deepEqual(Q.qtyCmp('3', '4'), { kind: 'num', d: 1 });
  assert.deepEqual(Q.qtyCmp('3', '2'), { kind: 'num', d: -1 });
  assert.equal(Q.fmtDiff(1), '+1');
  assert.equal(Q.fmtDiff(-1), '−1');
  assert.equal(Q.fmtDiff(0.5), '+0.5');
  assert.deepEqual(Q.qtyCmp('3', '3'), { kind: 'same' });
  assert.deepEqual(Q.qtyCmp('2', '2.0'), { kind: 'same' }, '数字一样就是一样');
  assert.deepEqual(Q.qtyCmp(' 3 ', '3'), { kind: 'same' });
  assert.deepEqual(Q.qtyCmp('1,200', '1300'), { kind: 'num', d: 100 }, '带千分位的也算数字');
  assert.deepEqual(Q.qtyCmp('0.1', '0.3'), { kind: 'num', d: 0.2 }, '小数不出 0.19999');
  assert.deepEqual(Q.qtyCmp('180s', '200s'), { kind: 'text' }, '验收 ④');
  assert.deepEqual(Q.qtyCmp('180s', '180s'), { kind: 'same' });
  assert.deepEqual(Q.qtyCmp('1 set', ' 1 set '), { kind: 'same' });
  assert.deepEqual(Q.qtyCmp('', ''), { kind: 'same' });
  assert.deepEqual(Q.qtyCmp('', '3'), { kind: 'text' }, '一边是数字一边不是:不算差值');
  assert.deepEqual(Q.qtyCmp('3', '3 pcs'), { kind: 'text' });
  assert.deepEqual(Q.qtyCmp(null, '1'), { kind: 'new' });
  assert.deepEqual(Q.qtyCmp(undefined, ''), { kind: 'new' });
  for (const [s, n] of [['2', 2], ['2.5', 2.5], ['-1', -1], ['.5', 0.5], ['1,200', 1200], ['12,345.5', 12345.5]] as [string, number][]) assert.equal(Q.numOf(s), n, s);
  for (const s of ['', ' ', '180s', '1 set', '1e3', '0x10', 'Infinity', '1,2', '5 spots', '３']) assert.equal(Q.numOf(s), null, JSON.stringify(s));
  /* 合计:只合计能算成数字的格子 */
  assert.deepEqual(Q.sumNum(['3', '180s', '1', '', null, undefined]), { sum: 4, n: 2 });
  /* 一个业务的合计:交接时 / 现在各算各的;这一栏一个数字都没有(全是「180s」这种)→ 显示「—」,不显示 0 */
  assert.deepEqual(Q.qtyTotals([{ ho: '3', now: '4' }, { ho: '1 set', now: '2 sets' }, { ho: null, now: '2' }, { ho: '1', now: null }]), { ho: 4, now: 6, d: 2, hoN: 2, nowN: 2 });
  const txt = Q.qtyTotals([{ ho: '180s', now: '200s' }]);
  assert.deepEqual([Q.sumText(txt.ho, txt.hoN), Q.sumText(txt.now, txt.nowN), txt.d], ['—', '—', 0]);
  assert.equal(Q.sumText(0, 1), '0', '真的是 0(例如只有一行、数量 0)照样显示 0');
});

test('REQ-102 验收 ① · Sales 提交交接 → 锁一份:全部 4 栏行(含硬件额外项目)+ 每份登记表;数字和提交那一刻一致;记下时间和提交人', () => {
  const p = seed();
  assert.equal(p.qtyLock, undefined, '没交接:没有这一份');
  assert.deepEqual(Q.qtyDraft(p), []);
  const before = JSON.parse(JSON.stringify(p.jobRecord));
  const t0 = Date.now();
  handover(p);
  const lock = p.qtyLock!;
  assert.ok(lock, '提交交接后有了');
  assert.equal(lock.by, 'Candy');
  assert.ok(lock.at >= t0 && lock.at <= Date.now());
  assert.equal(lock.frozenAt, undefined, 'PM 还没接单');
  assert.equal(lock.backfill, undefined);
  assert.deepEqual(lock.rows, before.map((r: { id: string; svc: string; item: string; detail: string; qty: string; pk?: string }) =>
    ({ id: r.id, svc: r.svc, item: r.item, detail: r.detail, qty: r.qty, ...(r.pk ? { pk: r.pk } : {}) })), '只锁 id / svc / Service Item / Detail / Quantity / pk');
  assert.deepEqual(rowsOf(p, 'cgi').map((r) => Q.lockQty(lock, r.id)), ['3', '1', '1', '180s']);
  const ledRow = rowsOf(p, 'led')[0];
  assert.equal(lock.rows.find((r) => r.id === ledRow.id)!.pk, p.packages.find((x) => x.svc === 'led')!.id, '硬件额外项目行带着它那一份');
  /* 登记表整份:每份服务包一条 */
  assert.deepEqual(lock.recs.map((r) => r.svc), ['cgi', 'ani', 'led']);
  const rec = lock.recs.find((r) => r.svc === 'led')!;
  assert.equal(rec.rec.dimL, '5120');
  assert.equal(rec.rec.brand, 'Absen');
  assert.equal(rec.rec.updatedAt, undefined, '更新时间不算内容');
  assert.deepEqual(p.jobRecord, before, 'Job Record 一个字没动');
  /* 日志:中英 */
  const e = p.log!.find((x) => x.k === 'job.qtyLock')!;
  assert.ok(e, '日志里有一条');
  assert.deepEqual([p.log![0].k!.startsWith('wf.handoverSubmit'), p.log![1].k], [true, 'job.qtyLock'], '最新一条还是「提交交接」,锁定的那条排在它下面');
  assert.ok(CJK.test(logText(e, 'zh')) && !CJK.test(logText(e, 'en')), logText(e, 'en'));
  assert.ok(logText(e, 'zh').includes(String(lock.rows.length)));
});

test('REQ-102 验收 ② · PM 接单前:改数量 / 加行 / 改登记表 / 重新保存交接 →「交接时」跟着变;接单后再改 → 不变,和交接时比 +1', async () => {
  const p = seed();
  handover(p);
  const [a] = rowsOf(p, 'cgi');
  const at0 = p.qtyLock!.at;
  await new Promise((r) => setTimeout(r, 3));
  setQty(CANDY, p, a.id, '5');
  assert.equal(Q.lockQty(p.qtyLock, a.id), '5', '接单前 Sales 改:跟着变');
  assert.ok(p.qtyLock!.at > at0, '锁定时间是最后一次锁的时间');
  assert.equal(p.qtyLock!.by, 'Candy');
  setQty(PD, p, a.id, '3');
  assert.equal(Q.lockQty(p.qtyLock, a.id), '3', 'PD 改也一样(Job Record 有改动就重新锁)');
  assert.equal(p.qtyLock!.by, 'Candy', '提交人还是交接的人');
  act(CANDY, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Lobby', qty: '2', note: '' } });
  const lobby = rowsOf(p, 'cgi').find((r) => r.detail === 'Lobby')!;
  assert.equal(Q.lockQty(p.qtyLock, lobby.id), '2', '接单前加的行也在那一份里');
  const led = p.packages.findIndex((x) => x.svc === 'led');
  act(CANDY, p, { type: 'setRecord', pkg: led, patch: { brand: 'Unilumin' } });
  assert.equal(p.qtyLock!.recs.find((r) => r.svc === 'led')!.rec.brand, 'Unilumin');
  /* 只改了和 Job Record 无关的东西:不重新锁(时间不变) */
  const at1 = p.qtyLock!.at, j1 = lockJson(p);
  await new Promise((r) => setTimeout(r, 3));
  act(CANDY, p, { type: 'editHandover', salesBrief: '报价 Q-1(改)' });
  assert.equal(lockJson(p), j1);
  assert.equal(p.qtyLock!.at, at1);
  /* PM 接单:冻结 */
  accept(p);
  assert.ok(p.qtyLock!.frozenAt, '接单后有冻结时间');
  const frozen = lockJson(p);
  assert.deepEqual([p.log![0].k, p.log![1].k], ['wf.handoverAccept', 'job.qtyFreeze'], '最新一条还是「PM 接单」,定稿的那条排在它下面');
  setQty(CANDY, p, a.id, '4');
  assert.equal(lockJson(p), frozen, '接单后 Sales 改 Quantity:那一份不变');
  assert.equal(Q.lockQty(p.qtyLock, a.id), '3');
  assert.deepEqual(Q.qtyCmp(Q.lockQty(p.qtyLock, a.id), a.qty), { kind: 'num', d: 1 });
  assert.equal(Q.fmtDiff(1), '+1');
  setQty(KEN, p, a.id, '2');
  assert.deepEqual(Q.qtyCmp(Q.lockQty(p.qtyLock, a.id), a.qty), { kind: 'num', d: -1 });
  setQty(PD, p, a.id, '3');
  assert.deepEqual(Q.qtyCmp(Q.lockQty(p.qtyLock, a.id), a.qty), { kind: 'same' }, '改回去:留空');
  assert.equal(lockJson(p), frozen);
});

test('REQ-102 验收 ③④ · 交接后新增的行 =「交接后新增」;删掉的行列在那个业务的最后;文字数量 =「不一样」、不参与合计', () => {
  const p = seed();
  handover(p); accept(p);
  const cgi = rowsOf(p, 'cgi');
  act(KEN, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Aerial View', qty: '1', note: '' } });
  const aerial = rowsOf(p, 'cgi').find((r) => r.detail === 'Aerial View')!;
  assert.equal(Q.lockQty(p.qtyLock, aerial.id), null);
  assert.deepEqual(Q.qtyCmp(Q.lockQty(p.qtyLock, aerial.id), aerial.qty), { kind: 'new' });
  assert.deepEqual(Q.goneRows(p), []);
  act(KEN, p, { type: 'removeJobRow', id: cgi[2].id });   // Outdoor Garden View
  const gone = Q.goneRows(p);
  assert.deepEqual(gone.map((r) => [r.detail, r.qty]), [['Outdoor Garden View', '1']]);
  assert.deepEqual(Q.goneHome(p, gone[0]), { svc: 'cgi' });
  setQty(KEN, p, cgi[3].id, '200s');
  assert.deepEqual(Q.qtyCmp(Q.lockQty(p.qtyLock, cgi[3].id), cgi[3].qty), { kind: 'text' }, '180s → 200s');
  setQty(KEN, p, cgi[0].id, '4');
  /* 页面上这个业务的合计:交接时 3 + 1 + 1(180s 不算)= 5;现在 4 + 1 + 1(新增)(200s 不算、删掉的不算)= 6 */
  type V = { svc: string; ho: string | null; now: string | null; gone?: boolean };
  const view: V[] = [...rowsOf(p, 'cgi').map((r) => ({ svc: r.svc, ho: Q.lockQty(p.qtyLock, r.id), now: r.qty })), ...gone.map((r) => ({ svc: r.svc, ho: r.qty, now: null, gone: true }))];
  const [g] = Q.qtyGroups(view, (r) => r.ho, (r) => r.now);
  assert.deepEqual([g.ho, g.fin, g.d], [5, 6, 1]);
  assert.equal(g.rows[g.rows.length - 1].gone, true, '删掉的行排在这个业务的最后');
  /* 硬件额外项目行删了:列在它那一份登记表卡下面;那一份没了就归同类第一份;业务整个没了就按业务列 */
  const ledRow = rowsOf(p, 'led')[0];
  act(KEN, p, { type: 'removeJobRow', id: ledRow.id });
  const g2 = Q.goneRows(p).find((r) => r.id === ledRow.id)!;
  const home = Q.goneHome(p, g2) as { pk: { svc: string; id?: string } };
  assert.equal(home.pk.id, p.packages.find((x) => x.svc === 'led')!.id);
  /* 动画整个业务删掉(PD,带原因):它的行一起删 → 还列得出来,归到「项目里已没有这项业务」 */
  act(PD, p, { type: 'removeServicePackage', pkg: p.packages.findIndex((x) => x.svc === 'ani'), reason: '客户取消动画' });
  const g3 = Q.goneRows(p).find((r) => r.svc === 'ani')!;
  assert.equal(g3.qty, '1 set');
  assert.deepEqual(Q.goneHome(p, g3), { svc: 'ani' });
});

test('REQ-102 验收 ⑤ · 提交完成包必须过「核对数量」;不一样的行没写原因提交不了;填的数不改 Job Record 的 Quantity', () => {
  const p = seed();
  handover(p); accept(p);
  const cgi = rowsOf(p, 'cgi');
  setQty(KEN, p, cgi[0].id, '4');                                                   // 3 → 4
  act(KEN, p, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'Aerial View', qty: '1', note: '' } });
  const aerial = rowsOf(p, 'cgi').find((r) => r.detail === 'Aerial View')!;
  act(KEN, p, { type: 'removeJobRow', id: cgi[2].id });                             // Outdoor Garden View 删了
  /* 要核对的行和默认值 */
  const draft = Q.qtyDraft(p);
  const of = (id: string) => draft.find((r) => r.id === id)!;
  assert.equal(draft.length, 7, '现在的 6 行 + 删掉的 1 行');
  assert.deepEqual([of(cgi[0].id).ho, of(cgi[0].id).fin], ['3', '3'], '默认带出交接时的数量(不是现在的 4)');
  assert.deepEqual([of(aerial.id).ho, of(aerial.id).fin], [null, '1'], '交接后新增:默认现在的 Quantity');
  assert.deepEqual([of(cgi[2].id).ho, of(cgi[2].id).fin, of(cgi[2].id).gone], ['1', '0', true], '交接后删除:默认 0');
  assert.equal(draft[draft.length - 1].id, cgi[2].id, '删掉的行排最后');
  assert.equal(Q.qtyMissing(draft), 2, '新增的 1 行 + 删掉的 1 行要写原因');
  const job0 = JSON.stringify(p.jobRecord), lock0 = lockJson(p);
  /* 没过核对:提交不了 */
  assert.throws(() => act(KEN, p, { type: 'submitCompletion', summary: '做完了', links: '' }), isVal(Q.QTY_NEED_MSG));
  bilingual(Q.QTY_NEED_MSG);
  /* 过了核对、有行没写原因:提交不了,写了几行就少几行 */
  assert.throws(() => act(KEN, p, { type: 'submitCompletion', summary: '做完了', links: '', qty: [] }), isVal(Q.qtyMissMsg(2)));
  bilingual(Q.qtyMissMsg(2)); bilingual(Q.qtyMissMsg(1));
  assert.ok(!/1 rows/.test(Q.qtyMissMsg(1)));
  const fill = [{ id: cgi[0].id, fin: '4', why: '' }, { id: aerial.id, fin: '1', why: '客户加了 1 张' }, { id: cgi[2].id, fin: '0', why: '   ' }];
  assert.throws(() => act(KEN, p, { type: 'submitCompletion', summary: '做完了', links: '', qty: fill }), isVal(Q.qtyMissMsg(2)), '改成 4 的那行、只写了空格的那行');
  assert.equal(p.completionReview!.status, 'not_started', '没提交成');
  assert.equal(p.qtyDone, undefined);
  fill[0].why = '客户加了 1 张室内';
  fill[2].why = '客户取消';
  act(KEN, p, { type: 'submitCompletion', summary: '做完了', links: '', qty: fill });
  assert.equal(p.completionReview!.status, 'submitted');
  const done = p.qtyDone!;
  assert.equal(done.by, 'Ken');
  assert.deepEqual(done.rows.find((r) => r.id === cgi[0].id), { id: cgi[0].id, svc: 'cgi', item: 'Perspectives', detail: 'Interior View', ho: '3', fin: '4', why: '客户加了 1 张室内' });
  assert.deepEqual(done.rows.find((r) => r.id === aerial.id), { id: aerial.id, svc: 'cgi', item: 'Perspectives', detail: 'Aerial View', ho: null, fin: '1', why: '客户加了 1 张' });
  assert.deepEqual(done.rows.find((r) => r.id === cgi[2].id), { id: cgi[2].id, svc: 'cgi', item: 'Perspectives', detail: 'Outdoor Garden View', ho: '1', fin: '0', why: '客户取消', gone: true });
  assert.equal(done.rows.find((r) => r.id === cgi[1].id)!.why, '', '一样的行不用写原因');
  assert.equal(JSON.stringify(p.jobRecord), job0, 'Job Record 的 Quantity 一个字没动');
  assert.equal(lockJson(p), lock0, '锁定的那份没动');
  assert.equal(p.qtyDoneLog, undefined);
  assert.ok(Q.hasCompare(p));
  /* 对比表的合计(效果图):交接时 3 + 1 + 1 = 5(180s 不算);实际完成 4 + 1 + 0 + 1 = 6 */
  const g = Q.doneGroups(done.rows).find((x) => x.svc === 'cgi')!;
  assert.deepEqual([g.ho, g.fin, g.d], [5, 6, 1]);
  const e = p.log!.find((x) => x.k === 'job.qtyDone')!;
  assert.ok(CJK.test(logText(e, 'zh')) && !CJK.test(logText(e, 'en')), logText(e, 'en'));
  /* 已提交:不能再提交(原有规则) */
  assert.throws(() => act(KEN, p, { type: 'submitCompletion', summary: 'x', links: '', qty: fill }), (e2: Error) => e2 instanceof ValidationError);
});

test('REQ-102 页面交上来的只能是「实际完成 / 原因」:伪造的「交接时」、别的行、超长的字都不算数', () => {
  const p = seed();
  handover(p); accept(p);
  const cgi = rowsOf(p, 'cgi');
  const lock0 = lockJson(p);
  act(KEN, p, { type: 'submitCompletion', summary: 's', links: '', qty: [
    { id: cgi[0].id, ho: '99', fin: '3', why: '', svc: 'led', item: 'X', gone: true },
    { id: 'not-a-row', fin: '7', why: 'x' },
    { id: cgi[1].id, fin: `2${'9'.repeat(200)}`, why: `多做了\n${'很'.repeat(400)}` },
    null, 'oops', { fin: '1' },
  ], qtyLock: { at: 1, by: 'X', rows: [], recs: [] }, qtyDone: { at: 1, by: 'X', rows: [], recs: [] } });
  const done = p.qtyDone!;
  assert.equal(lockJson(p), lock0);
  const r0 = done.rows.find((r) => r.id === cgi[0].id)!;
  assert.deepEqual([r0.ho, r0.svc, r0.item, r0.gone], ['3', 'cgi', 'Perspectives', undefined], '交接时 / 业务 / 名字是服务端按锁定的那份算的');
  assert.ok(!done.rows.some((r) => r.id === 'not-a-row'));
  const r1 = done.rows.find((r) => r.id === cgi[1].id)!;
  assert.equal(r1.fin.length, Q.QTY_FIN_MAX);
  assert.equal(r1.why.length, Q.QTY_WHY_MAX);
  assert.ok(!/\n/.test(r1.why));
  assert.equal(done.by, 'Ken');
});

test('REQ-102 验收 ⑦ · PD 退回后重新提交:带出上一次填的数和原因;上一次的留作记录', () => {
  const p = seed();
  handover(p); accept(p);
  const cgi = rowsOf(p, 'cgi');
  act(KEN, p, { type: 'submitCompletion', summary: 's1', links: '', qty: [{ id: cgi[0].id, fin: '4', why: '客户加了 1 张' }, { id: cgi[3].id, fin: '200s', why: '加长 20 秒' }] });
  const first = JSON.parse(JSON.stringify(p.qtyDone));
  act(PD, p, { type: 'decideCompletion', decision: 'changes_requested', note: '数量再核一下' });
  assert.equal(p.completionReview!.status, 'changes_requested');
  assert.deepEqual(p.qtyDone, first, '退回:上一次填的还在');
  const draft = Q.qtyDraft(p);
  assert.deepEqual([draft.find((r) => r.id === cgi[0].id)!.fin, draft.find((r) => r.id === cgi[0].id)!.why], ['4', '客户加了 1 张'], '带出上一次填的');
  assert.deepEqual([draft.find((r) => r.id === cgi[3].id)!.fin, draft.find((r) => r.id === cgi[3].id)!.why], ['200s', '加长 20 秒']);
  assert.equal(draft.find((r) => r.id === cgi[1].id)!.fin, '1');
  /* 不带 qty 的行沿用上一次的;改了的用新的 */
  act(KEN, p, { type: 'submitCompletion', summary: 's2', links: '', qty: [{ id: cgi[0].id, fin: '5', why: '客户又加了 1 张' }] });
  assert.equal(p.completionReview!.status, 'submitted');
  assert.deepEqual([p.qtyDone!.rows.find((r) => r.id === cgi[0].id)!.fin, p.qtyDone!.rows.find((r) => r.id === cgi[0].id)!.why], ['5', '客户又加了 1 张']);
  assert.equal(p.qtyDone!.rows.find((r) => r.id === cgi[3].id)!.fin, '200s');
  assert.deepEqual(p.qtyDoneLog, [first], '上一次的留作记录');
  /* 批准 → Sales 核对:对比表读的还是这一份 */
  act(PD, p, { type: 'decideCompletion', decision: 'approved', note: '' });
  const after = JSON.stringify(p.qtyDone);
  act(CANDY, p, { type: 'salesVerify', scopeMatches: true, jobOrderUpdated: true, finalInvoiceAllowed: true });
  assert.equal(JSON.stringify(p.qtyDone), after);
});

test('REQ-102 验收 ⑧ · 没有任何接口动作能改锁定的那份(PD / BD / Sales / PM 都不行);没有改它的动作名', () => {
  const p = seed();
  handover(p); accept(p);
  const frozen = lockJson(p);
  const cgi = rowsOf(p, 'cgi');
  const led = p.packages.findIndex((x) => x.svc === 'led');
  const forged = { qtyLock: { at: 1, by: 'X', rows: [], recs: [] }, lock: { rows: [] }, rows: [], recs: [], frozenAt: 0, backfill: true };
  const tries: [unknown, Record<string, unknown>][] = [
    [PD, { type: 'editJobRow', id: cgi[0].id, field: 'qty', value: '9' }],
    [BD, { type: 'editJobRow', id: cgi[0].id, field: 'detail', value: 'Changed' }],
    [CANDY, { type: 'addJobRow', svc: 'cgi', values: { item: 'Perspectives', detail: 'New', qty: '2', note: '' } }],
    [KEN, { type: 'removeJobRow', id: cgi[1].id }],
    [PD, { type: 'pasteJobRows', text: 'Perspectives\tPasted\t7\tnote' }],
    [PD, { type: 'setRecord', pkg: led, patch: { dimL: '9999', qtyLock: 'x' } }],
    [PD, { type: 'addServicePackage', svc: 'scale' }],
    [PD, { type: 'removeServicePackage', pkg: p.packages.findIndex((x) => x.svc === 'ani'), reason: '取消' }],
    [PD, { type: 'submitHandover', salesBrief: 'again' }],
    [PD, { type: 'editHandover', salesBrief: 'again' }],
    [PD, { type: 'acceptHandover' }],
    [PD, { type: 'setQtyLock', rows: [] }],
    [PD, { type: 'editQtyLock', id: cgi[0].id, qty: '9' }],
    [PD, { type: 'relockQty' }],
    [PD, { type: 'unlockQty' }],
    [PD, { type: 'qtyLock' }],
    [BD, { type: 'renameProject', name: 'New name' }],
    [KEN, { type: 'submitCompletion', summary: 's', links: '', qty: Q.qtyDraft(p).map((r) => ({ id: r.id, fin: r.fin, why: '原因' })) }],
    [PD, { type: 'decideCompletion', decision: 'changes_requested', note: '重来' }],
    [PD, { type: 'submitCompletion', summary: 's', links: '', qty: Q.qtyDraft(p).map((r) => ({ id: r.id, fin: '1', why: '原因', ho: '99' })) }],
    [PD, { type: 'decideCompletion', decision: 'approved', note: '' }],
    [CANDY, { type: 'raiseVariation', affectsQuote: true, note: '加项' }],
  ];
  let ok = 0, refused = 0;
  for (const [u, a] of tries) {
    try { act(u, p, { ...forged, ...a }); ok++; } catch (e) { assert.ok(e instanceof ValidationError || e instanceof PermissionError, String(e)); refused++; }
    assert.equal(lockJson(p), frozen, `${(u as { name: string }).name} ${String(a.type)}`);
  }
  assert.ok(ok >= 10 && refused >= 6, `${ok} 个动作做成了、${refused} 个被拒 —— 那一份都没变`);
  for (const name of ['setQtyLock', 'editQtyLock', 'relockQty', 'unlockQty', 'qtyLock']) {
    assert.throws(() => act(PD, p, { type: name }), isVal('未知操作'), name);
  }
  assert.ok(!Object.keys(ACTION_MODULE).some((k) => /qty/i.test(k)), '权限表里也没有这种动作');
  /* syncLock102 对已冻结的那份什么都不做 */
  assert.equal(Q.syncLock102(p, Date.now()), null);
  assert.equal(lockJson(p), frozen);
});

test('REQ-102 验收 ⑩ · 硬件:额外项目行同样有「交接时」;登记表字段变了列得出来(状态不算);交接后新加的业务不逐字段标', () => {
  const p = seed();
  handover(p); accept(p);
  const led = p.packages.findIndex((x) => x.svc === 'led');
  const ledRow = rowsOf(p, 'led')[0];
  assert.equal(Q.lockQty(p.qtyLock, ledRow.id), '1');
  setQty(KEN, p, ledRow.id, '2');
  assert.deepEqual(Q.qtyCmp(Q.lockQty(p.qtyLock, ledRow.id), ledRow.qty), { kind: 'num', d: 1 });
  assert.deepEqual(Q.recDiffs(p), [], '没改:没有');
  act(KEN, p, { type: 'setRecord', pkg: led, patch: { dimL: '6400', pitch: 'P2.5', status: 'confirmed' } });
  const diffs = Q.recDiffs(p);
  assert.deepEqual(diffs.map((x) => [x.svc, x.key, x.ho, x.now]).sort(), [['led', 'dimL', '5120', '6400'], ['led', 'pitch', '', 'P2.5']]);
  assert.equal(diffs[0].pk, p.packages[led].id);
  act(KEN, p, { type: 'setRecord', pkg: led, patch: { dimL: '5120', brand: '' } });
  assert.deepEqual(Q.recDiffs(p).map((x) => [x.key, x.ho, x.now]).sort(), [['brand', 'Absen', ''], ['pitch', '', 'P2.5']], '改回去就不标了;清空了的也标');
  /* 交接后新加一份硬件业务:整张卡是「交接后新增」,不逐字段标 */
  act(PD, p, { type: 'addServicePackage', svc: 'tv' });
  const tv = p.packages.findIndex((x) => x.svc === 'tv');
  act(KEN, p, { type: 'setRecord', pkg: tv, patch: { model: 'QN90' } });
  assert.equal(Q.pkgAfterLock(p, p.packages[tv]), true);
  assert.equal(Q.pkgAfterLock(p, p.packages[led]), false);
  assert.ok(!Q.recDiffs(p).some((x) => x.svc === 'tv'));
  /* 软件业务的旧登记表不比(页面上是只读的旧字段) */
  const cgi = p.packages.findIndex((x) => x.svc === 'cgi');
  act(PD, p, { type: 'setRecord', pkg: cgi, patch: { someOld: 'x' } });
  assert.ok(!Q.recDiffs(p).some((x) => x.svc === 'cgi'));
  /* 提交完成包:登记表的差别跟着存一份 */
  act(KEN, p, { type: 'submitCompletion', summary: 's', links: '', qty: Q.qtyDraft(p).map((r) => ({ id: r.id, fin: r.fin, why: Q.needWhy(r) ? '现场多装 1 套' : '' })) });
  assert.deepEqual(p.qtyDone!.recs.map((x) => x.key).sort(), ['brand', 'pitch']);
  assert.ok(p.qtyDone!.rows.find((r) => r.id === ledRow.id)!.pk, '额外项目行带着它那一份');
});

test('REQ-102 验收 ⑪ · 没有 4 栏行的项目提交完成包不用核对;没走交接的项目和升级前一样', () => {
  /* 只有硬件、没有额外项目行 */
  const p = mk(['led']);
  const led = 0;
  act(PD, p, { type: 'setRecord', pkg: led, patch: { dimL: '5120' } });
  assert.deepEqual(p.jobRecord, []);
  handover(p);
  assert.deepEqual(p.qtyLock!.rows, []);
  assert.equal(p.qtyLock!.recs[0].rec.dimL, '5120');
  accept(p);
  act(KEN, p, { type: 'setRecord', pkg: led, patch: { dimL: '6400' } });
  assert.deepEqual(Q.qtyDraft(p), []);
  act(KEN, p, { type: 'submitCompletion', summary: 's', links: '' });   // 不带 qty 也能提交
  assert.equal(p.completionReview!.status, 'submitted');
  assert.deepEqual(p.qtyDone!.rows, []);
  assert.deepEqual(p.qtyDone!.recs.map((x) => [x.key, x.ho, x.now]), [['dimL', '5120', '6400']]);
  assert.ok(Q.hasCompare(p), '有登记表的差别:对比那一块照样显示');
  /* 登记表也没变:对比那一块不显示 */
  const p2 = mk(['led']);
  handover(p2); accept(p2);
  act(KEN, p2, { type: 'submitCompletion', summary: 's', links: '' });
  assert.equal(Q.hasCompare(p2), false);
  /* 没走交接(PD 直接建、直接做):没有那一份,提交完成包和以前一样 */
  const p3 = mk(['cgi']);
  act(PD, p3, { type: 'submitCompletion', summary: 's', links: '' });
  assert.equal(p3.completionReview!.status, 'submitted');
  assert.equal(p3.qtyLock, undefined);
  assert.equal(p3.qtyDone, undefined);
  assert.equal(Q.hasCompare(p3), false);
});

test('REQ-102 权限:不能提交完成包的人 → 403(PermissionError);看不到 Job Record 的人拿不到锁定的那份和对比', () => {
  const p = seed();
  handover(p); accept(p);
  const qty = Q.qtyDraft(p).map((r) => ({ id: r.id, fin: r.fin, why: '' }));
  for (const u of [SKYE, DYLAN, CANDY, FIN, VIEW]) {
    assert.throws(() => act(u, p, { type: 'submitCompletion', summary: 's', links: '', qty }), (e: Error) => e instanceof PermissionError, (u as { name: string }).name);
  }
  assert.equal(p.qtyDone, undefined);
  act(KEN, p, { type: 'submitCompletion', summary: 's', links: '', qty });
  /* 默认权限表:Sales / PM / Finance(只读)都看得到 Job Record → 都拿得到 */
  for (const u of [PD, CANDY, KEN, FIN]) {
    const q = redactProject(u, JSON.parse(JSON.stringify(p)));
    assert.ok(q.qtyLock && q.qtyDone, (u as { name: string }).name);
  }
  /* PD / BD 把 Sales 的「项目档案 / Job Record」收成「不可见」:拿不到 */
  const t = defaultPermTable();
  t.sales.record = 'none';
  setServerPermSource(() => t);
  try {
    const src = JSON.parse(JSON.stringify(p)) as Project;
    src.qtyDoneLog = [src.qtyDone!];
    const q = redactProject(CANDY, src);
    assert.equal(q.qtyLock, undefined);
    assert.equal(q.qtyDone, undefined);
    assert.equal(q.qtyDoneLog, undefined);
    assert.ok(!(q.log || []).some((x) => /^job\./.test(x.k || '')), '日志里的也收起来');
    assert.ok(redactProject(KEN, JSON.parse(JSON.stringify(p))).qtyLock, 'PM 没被收:照常');
  } finally { setServerPermSource(defaultPermTable); }
  /* 看不到 Job Record 的 PM(权限表收成不可见):核对不了 → 不卡他提交,也不记核对 */
  const p2 = seed();
  handover(p2); accept(p2);
  const t2 = defaultPermTable();
  t2.pm.record = 'none';
  setServerPermSource(() => t2);
  try {
    act(KEN, p2, { type: 'submitCompletion', summary: 's', links: '' });
    assert.equal(p2.completionReview!.status, 'submitted');
    assert.equal(p2.qtyDone, undefined);
  } finally { setServerPermSource(defaultPermTable); }
});

test('REQ-102 验收 ⑨(规则)· 上线时补锁:已交接、完成包没批准、Job Record 有内容的才补;标「上线时补锁」', () => {
  const NOW = Date.parse('2026-12-31T02:00:00Z');
  const strip = (p: Project) => { const o = JSON.parse(JSON.stringify(p)) as Project; delete o.qtyLock; delete o.qtyDone; return o; };
  /* 已提交、PM 没接单 */
  const a = seed(); handover(a);
  const oa = strip(a);
  assert.deepEqual(Q.backfill102(oa, NOW), { rows: 6, recs: 1, frozen: false });
  assert.equal(oa.qtyLock!.backfill, true);
  assert.equal(oa.qtyLock!.frozenAt, undefined);
  assert.equal(oa.qtyLock!.by, 'Candy');
  assert.equal(oa.qtyLock!.at, NOW);
  assert.equal(Q.backfill102(oa, NOW + 1), null, '补过了不再补');
  /* 之后 Sales 改了数量 → 按正常规则重新锁,不再是补锁;PM 接单 → 冻结 */
  setQty(CANDY, oa, rowsOf(oa, 'cgi')[0].id, '9');
  assert.equal(oa.qtyLock!.backfill, undefined);
  assert.equal(Q.lockQty(oa.qtyLock, rowsOf(oa, 'cgi')[0].id), '9');
  /* 已接单、在做 */
  const b = seed(); handover(b); accept(b);
  setQty(KEN, b, rowsOf(b, 'cgi')[0].id, '4');   // 升级前已经改成 4 了
  const ob = strip(b);
  assert.deepEqual(Q.backfill102(ob, NOW), { rows: 6, recs: 1, frozen: true });
  assert.equal(ob.qtyLock!.backfill, true);
  assert.equal(ob.qtyLock!.frozenAt, NOW);
  assert.equal(Q.lockQty(ob.qtyLock, rowsOf(ob, 'cgi')[0].id), '4', '把现在的 Job Record 当作「交接时」');
  const fz = lockJson(ob);
  setQty(KEN, ob, rowsOf(ob, 'cgi')[0].id, '5');
  assert.equal(lockJson(ob), fz, '补锁的那份同样改不了');
  /* 已提交完成包、PD 还没批:补;PD 退回:补;已批准:不补 */
  const c = seed(); handover(c); accept(c);
  const oc = strip(c);
  oc.completionReview!.status = 'submitted';
  assert.ok(Q.backfill102(oc, NOW));
  const c2 = strip(c);
  c2.completionReview!.status = 'changes_requested'; c2.completionReview!.approval.status = 'changes_requested';
  assert.ok(Q.backfill102(c2, NOW));
  const c3 = strip(c);
  c3.completionReview!.status = 'approved'; c3.completionReview!.approval.status = 'approved';
  assert.equal(Q.backfill102(c3, NOW), null, '完成包已批准:不补');
  assert.equal(c3.qtyLock, undefined);
  /* 没走交接:不补 */
  const e = strip(seed());
  assert.equal(Q.backfill102(e, NOW), null);
  /* 已交接、Job Record 什么都没有:不补 */
  const f = mk(['led']); handover(f); accept(f);
  assert.equal(Q.backfill102(strip(f), NOW), null);
  /* 只有硬件登记表有内容(没有 4 栏行):补 —— 硬件项目的 Job Record 就是登记表 */
  const g = mk(['led']);
  act(PD, g, { type: 'setRecord', pkg: 0, patch: { dimL: '5120' } });
  handover(g); accept(g);
  assert.deepEqual(Q.backfill102(strip(g), NOW), { rows: 0, recs: 1, frozen: true });
  /* 更老的数据:没有 handover / packages → 不补、不报错 */
  assert.equal(Q.backfill102({ id: 'x', name: 'old' } as never, NOW), null);
  assert.equal(Q.backfill102({ id: 'x', name: 'old', handover: { status: 'accepted' } } as never, NOW), null);
});

/* ---------- 库:升级补锁、批量导入、回退 ---------- */

const NOW = Date.parse('2026-12-31T02:00:00Z');
const raw = (id: string) => (d.prepare('SELECT data, updated_at AS u, version AS v FROM projects WHERE id = ?').get(id) as { data: string; u: number; v: number });
function put(p: Project, strip = true) {
  if (strip) { delete p.qtyLock; delete p.qtyDone; delete p.qtyDoneLog; }   // 升级前的样子
  insertProject(p);
  return p.id;
}

test('REQ-102 验收 ⑨(库)· 启动时补锁一次:只加 qtyLock,别的一个字不动;报告列出项目和行数;第二次不再跑', () => {
  const sub = seed(); handover(sub); sub.name = '已提交没接单';
  const acc = seed(); handover(acc); accept(acc); acc.name = '已接单在做';
  const appr = seed(); handover(appr); accept(appr); appr.name = 'Alpha 已批准';
  appr.completionReview!.status = 'approved'; appr.completionReview!.approval.status = 'approved';
  const none = seed(); none.name = 'Beta 未交接';
  const empty = mk(['led']); handover(empty); accept(empty); empty.name = 'Gamma 空项目';
  const hw = mk(['led']); act(PD, hw, { type: 'setRecord', pkg: 0, patch: { dimL: '5120' } }); handover(hw); accept(hw); hw.name = '只有硬件登记表';
  const ids = [sub, acc, appr, none, empty, hw].map((p) => put(p));
  const before = ids.map(raw);
  assert.ok(!before.some((r) => 'qtyLock' in JSON.parse(r.data)), '升级前:没有这个字段');
  /* 新库第一次启动时已经跑过一次(那时没有项目,不写报告)。这里模拟「带着旧数据升级」:去掉记号再跑 */
  assert.ok(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(S.MIG_102), '启动时跑过');
  assert.ok(!fs.existsSync(path.join(dir, 'migrations')) || !fs.readdirSync(path.join(dir, 'migrations')).some((f) => /^102-/.test(f)), '空库不写报告');
  d.prepare('DELETE FROM meta WHERE key = ?').run(S.MIG_102);
  const r = S.migrate102(d, dir, NOW)!;
  assert.ok(r, '跑了');
  assert.deepEqual(r.projects.map((x) => [x.name, x.rows, x.recs, x.frozen]), [['已提交没接单', 6, 1, false], ['已接单在做', 6, 1, true], ['只有硬件登记表', 0, 1, true]]);
  const after = ids.map(raw);
  after.forEach((a, i) => {
    assert.equal(a.u, before[i].u, '更新时间不动');
    assert.equal(a.v, before[i].v, '版本号不动');
    const o = JSON.parse(a.data);
    const had = !!o.qtyLock;
    delete o.qtyLock;
    assert.deepEqual(o, JSON.parse(before[i].data), '除了加一个 qtyLock,别的一个字不动');
    assert.equal(had, [true, true, false, false, false, true][i]);
  });
  const lock = getProject(ids[1])!.qtyLock!;
  assert.equal(lock.backfill, true);
  assert.equal(lock.frozenAt, NOW);
  assert.equal(getProject(ids[0])!.qtyLock!.frozenAt, undefined);
  /* 报告 */
  const files = fs.readdirSync(path.join(dir, 'migrations')).filter((f) => /^102-qty-lock-.*\.md$/.test(f));
  assert.equal(files.length, 1);
  const md = fs.readFileSync(path.join(dir, 'migrations', files[0]), 'utf8');
  for (const s of ['已提交没接单', '已接单在做', '只有硬件登记表', '上线时补锁', 'req102-rollback']) assert.ok(md.includes(s), s);
  assert.ok(!md.includes('Alpha 已批准') && !md.includes('Beta 未交接') && !md.includes('Gamma 空项目'), '没补的不列在表里');
  assert.ok(/没走交接\(含售前记录\)1 个;完成包已批准 1 个;已交接但 Job Record 没有内容 1 个/.test(md), '没补的只写个数');
  assert.ok(/共 3 个项目/.test(md) && /12 行/.test(md), md.slice(0, 400));
  assert.equal(r.file, path.join(dir, 'migrations', files[0]));
  /* 第二次:不再跑(以后新交接的项目按正常规则锁) */
  assert.equal(S.migrate102(d, dir, NOW + 60_000), null);
  assert.equal(fs.readdirSync(path.join(dir, 'migrations')).filter((f) => /^102-qty-lock-/.test(f)).length, 1);
});

test('REQ-102 批量导入(登记表管理)也算 Job Record 的改动:接单前跟着重新锁;接单后那一份不变', () => {
  const sub = seed(); handover(sub); sub.name = '导入-没接单';
  const acc = seed(); handover(acc); accept(acc); acc.name = '导入-已接单';
  put(sub, false); put(acc, false);
  const frozen = JSON.stringify(getProject(acc.id)!.qtyLock);
  const n0 = getProject(sub.id)!.qtyLock!.rows.length;
  importJobRows('all', [
    { project: '导入-没接单', svc: 'cgi', item: 'Perspectives', detail: 'Imported A', qty: '2', note: '' },
    { project: '导入-已接单', svc: 'cgi', item: 'Perspectives', detail: 'Imported B', qty: '2', note: '' },
  ], 'PD');
  const s2 = getProject(sub.id)!, a2 = getProject(acc.id)!;
  assert.equal(s2.qtyLock!.rows.length, n0 + 1, '没接单:导入的行进了那一份');
  assert.ok(s2.qtyLock!.rows.some((r) => r.detail === 'Imported A'));
  assert.equal(JSON.stringify(a2.qtyLock), frozen, '已接单:不变');
  assert.ok(a2.jobRecord!.some((r) => r.detail === 'Imported B'), '行本身照常导进去了');
  assert.deepEqual(Q.qtyCmp(Q.lockQty(a2.qtyLock, a2.jobRecord!.find((r) => r.detail === 'Imported B')!.id), '2'), { kind: 'new' });
  /* 旧的登记表字段导入 */
  importRegisterRecords('led', [{ project: '导入-没接单', patch: { brand: 'Leyard' } }, { project: '导入-已接单', patch: { brand: 'Leyard' } }], 'PD');
  assert.equal(getProject(sub.id)!.qtyLock!.recs.find((r) => r.svc === 'led')!.rec.brand, 'Leyard');
  assert.equal(JSON.stringify(getProject(acc.id)!.qtyLock), frozen);
  assert.deepEqual(Q.recDiffs(getProject(acc.id)!).map((x) => [x.key, x.ho, x.now]), [['brand', 'Absen', 'Leyard']]);
});

test('REQ-102 回退:只报告 → 不动;--apply → 去掉没人用过的补锁和升级记号,PM 填过的 / 真正交接时锁的留着并列出来;--all 才全去掉', () => {
  const all = () => (d.prepare('SELECT id, data FROM projects ORDER BY id').all() as { id: string; data: string }[]);
  const has = (k: string) => all().filter((r) => k in JSON.parse(r.data)).length;
  /* 现在库里:补锁的 3 个(上上个测试)+ 真正交接时锁的 2 个(上个测试);再让一个补锁的项目由 PM 核对过一次 */
  const filled = all().map((r) => JSON.parse(r.data) as Project).find((p) => p.name === '已接单在做')!;
  const live = getProject(filled.id)!;
  act(KEN, live, { type: 'submitCompletion', summary: 's', links: '', qty: Q.qtyDraft(live).map((r) => ({ id: r.id, fin: r.fin, why: '' })) });
  d.prepare('UPDATE projects SET data = ? WHERE id = ?').run(JSON.stringify((({ updatedAt: _u, version: _v, ...x }) => x)(live as Project & { updatedAt?: number })), live.id);
  assert.equal(has('qtyLock'), 5);
  assert.equal(has('qtyDone'), 1);
  const snap = JSON.stringify(all());
  const dry = S.rollback102(d, { apply: false });
  assert.equal(dry.ran, true);
  assert.deepEqual(dry.drop.map((x) => x.name).sort(), ['只有硬件登记表', '已提交没接单']);
  assert.deepEqual(dry.keep.map((x) => [x.name, x.why]).sort(), [['导入-已接单', 'real'], ['导入-没接单', 'real'], ['已接单在做', 'done']]);
  assert.equal(JSON.stringify(all()), snap, '只报告:一个字不动');
  assert.ok(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(S.MIG_102));
  const r = S.rollback102(d, { apply: true });
  assert.equal(r.drop.length, 2);
  assert.equal(has('qtyLock'), 3, '没人用过的补锁去掉了;留着的 3 个');
  assert.equal(has('qtyDone'), 1, 'PM 填的留着');
  assert.equal(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(S.MIG_102), undefined, '升级记号去掉了:以后再升级会再补锁');
  /* 去掉的那两个项目:和升级前一模一样 */
  for (const x of r.drop) { const o = JSON.parse(raw(x.id).data); assert.ok(!('qtyLock' in o) && !('qtyDone' in o) && !('qtyDoneLog' in o), x.name); }
  /* 再升级:又补上(已经有的不重复补) */
  const again = S.migrate102(d, dir, NOW + 3_600_000)!;
  assert.deepEqual(again.projects.map((x) => x.name).sort(), ['只有硬件登记表', '已提交没接单']);
  assert.equal(has('qtyLock'), 5);
  /* 同一秒里再升级一次(回退后马上又升级):以前的报告不覆盖,另起一个名字 */
  S.rollback102(d, { apply: true });
  const first = fs.readFileSync(again.file, 'utf8');
  const same = S.migrate102(d, dir, NOW + 3_600_000)!;
  assert.notEqual(same.file, again.file);
  assert.match(path.basename(same.file), /^102-qty-lock-\d{8}-\d{6}-2\.md$/);
  assert.equal(fs.readFileSync(again.file, 'utf8'), first, '以前那份报告原样还在');
  assert.equal(has('qtyLock'), 5);
  /* --all:PM 填的、真正交接时锁的也去掉(脚本会先备份、导出 JSON) */
  const r2 = S.rollback102(d, { apply: true, all: true });
  assert.equal(r2.drop.length + r2.keep.length, 5);
  assert.equal(r2.keep.length, 0);
  assert.equal(has('qtyLock'), 0);
  assert.equal(has('qtyDone'), 0);
  assert.equal(has('qtyDoneLog'), 0);
  assert.equal(S.rollback102(d, { apply: false }).ran, false, '没有要回退的了');
  /* 别的字段一个不动:Job Record 的行、交接、完成包都在 */
  const back = getProject(live.id)!;
  assert.equal(back.jobRecord!.length, 6);
  assert.equal(back.handover!.status, 'accepted');
  assert.equal(back.completionReview!.status, 'submitted');
});
