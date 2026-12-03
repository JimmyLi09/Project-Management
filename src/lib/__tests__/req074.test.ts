/* REQ-074 ·「等我处理」只放等自己的步骤;PD / BD 另有「等别人 · 我可以代办」;「提交完成包」排期全部完成后才列出;提醒。
   验收(文档 §3)逐条:PD 只有指派负责 PM、审批完成包;Sales 只有发起交接、Sales 核对;PM 只有指派给自己的接受交接、
   自己项目的提交完成包;排期没完成时队列里没有提交完成包(项目页仍可以提交),标完最后一个阶段出现「等了 0 天」;
   被要求整改的不看排期;「等别人」按人分组、计数、≥ 7 天;提醒(只有 PD / BD,接口 403;24 小时一次;做完 / 7 天后消失);
   老项目没有时间戳不显示天数、不报错;能不能做某一步的权限一个字没改。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-074-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject, pendingWorkflowAction } = await import('../project.ts');
const Q = await import('../queue074.ts');
const { STEP_LABEL, workflowStep, myStep, isMine, stagesDone, waitDays, groupOf, canProxy, nudgeTargets, nudgeLive, nudgedRecently, validateQueueRules, DEFAULT_QUEUE_RULES, NUDGE_TTL } = Q;
const S = await import('../../server/nudges.ts');
const { ensure074, act074, queueBundle, addNudge, recentNudges, rename074, getQueueRules, QueueError } = S;
const { applyAction } = await import('../../server/actions.ts');
const { DEFAULT_REV_RULES } = await import('../revisions.ts');
const { DEFAULT_ROUND_RULES } = await import('../revRounds.ts');
const { LOG_MSG } = await import('../logmsg.ts');
type Project = import('../types.ts').Project;
type User = import('../types.ts').User;

const PD = { name: 'PD', role: 'director' as const };
const BD = { name: 'BD', role: 'bd' as const };
const CANDY = { name: 'Candy', role: 'sales' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const SKYE = { name: 'Skye', role: 'pm' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const DYLAN = { name: 'Dylan', role: 'member' as const };
const FIONA = { name: 'Fiona', role: 'finance' as const };
const VERA = { name: 'Vera', role: 'viewer' as const };
const CJK = /[㐀-鿿]/;
const DAY = 86400000;
const NOW = new Date(2026, 11, 3, 10, 0).getTime();   // 2026-12-03 10:00(本地)
const ctx = () => ({ warns: [] as string[], rev: DEFAULT_REV_RULES, round: DEFAULT_ROUND_RULES });

let seq = 0;
const blankWf = () => ({
  handover: { status: 'not_started', salesBrief: '', assignedPmId: '', submittedBy: '', submittedAt: 0, briefingAt: 0 },
  completionReview: { status: 'not_started', summary: '', links: '', submittedBy: '', submittedAt: 0, approval: { pdId: '', status: 'pending', note: '', decidedAt: 0 } },
  salesVerification: { status: 'not_started', scopeMatches: false, jobOrderUpdated: false, variationStatus: 'none', finalInvoiceAllowed: false, by: '', at: 0 },
});
function proj(o: Partial<Project> = {}): Project {
  const p = newProject({ name: `P${++seq}`, client: 'C', services: ['cgi'], start: '2026-11-01', owners: [] } as never);
  return Object.assign(p, blankWf(), { created: NOW - 6 * DAY }, o) as Project;
}
/* 各个步骤的项目 */
const rows = (p: Project) => p.packages.flatMap((pk) => pk.schedule.filter((r) => !r.kind && (r.weeks > 0 || r.s || r.e)));
function allDone(p: Project, at = NOW - 2 * DAY) { rows(p).forEach((r, i) => { r.status = 'done'; r.doneAt = at - (rows(p).length - 1 - i) * DAY; }); return p; }
function accepted(owners: string[], o: Partial<Project> = {}) {
  const p = proj({ owners, ...o });
  Object.assign(p.handover!, { status: 'accepted', assignedPmId: owners[0], submittedAt: NOW - 20 * DAY, briefingAt: NOW - 19 * DAY });
  return p;
}
function at(step: string, owners = ['Skye']): Project {
  switch (step) {
    case 'handover': return proj();
    case 'assignPm': { const p = proj(); Object.assign(p.handover!, { status: 'submitted', submittedAt: NOW - 3 * DAY, submittedBy: 'Candy' }); return p; }
    case 'accept': { const p = proj({ owners }); Object.assign(p.handover!, { status: 'submitted', assignedPmId: owners[0], submittedAt: NOW - 5 * DAY, submittedBy: 'Candy' }); return p; }
    case 'progress': return accepted(owners);
    case 'submit': return allDone(accepted(owners));
    case 'redo': { const p = accepted(owners); Object.assign(p.completionReview!, { status: 'changes_requested', submittedAt: NOW - 9 * DAY, approval: { pdId: 'PD', status: 'changes_requested', note: 'x', decidedAt: NOW - 8 * DAY } }); return p; }
    case 'approve': { const p = allDone(accepted(owners)); Object.assign(p.completionReview!, { status: 'submitted', submittedAt: NOW - 4 * DAY }); return p; }
    case 'verify': { const p = allDone(accepted(owners)); Object.assign(p.completionReview!, { status: 'approved', submittedAt: NOW - 9 * DAY, approval: { pdId: 'PD', status: 'approved', note: '', decidedAt: NOW - 5 * DAY } }); return p; }
    case 'invoice': { const p = at('verify', owners); Object.assign(p.salesVerification!, { status: 'verified', finalInvoiceAllowed: true, by: 'Candy', at: NOW - 2 * DAY }); return p; }
    case 'payment': { const p = at('invoice', owners); p.invoiceClose = { invoiceRef: 'INV-1', issuedDate: '2026-12-01', dueDate: '', invoiceStatus: 'issued', paymentStatus: 'pending', financeNote: '' }; p.archived = true; return p; }
  }
  throw new Error(step);
}
const keys = (ps: Project[], me: { name: string; role: string }) => ps.map((p) => myStep(p, me)?.key).filter(Boolean).sort();

test('REQ-074 §2.1 · 每一步「等谁」和「等了几天从哪天算」照文档那张表', () => {
  const s = (step: string) => workflowStep(at(step))!;
  assert.deepEqual([s('handover').key, s('handover').waitsOn, s('handover').since], ['handover', 'sales', NOW - 6 * DAY]);                 // 项目建立那天
  assert.deepEqual([s('assignPm').key, s('assignPm').waitsOn, s('assignPm').since], ['assignPm', 'pdbd', NOW - 3 * DAY]);              // Sales 提交那天
  assert.deepEqual([s('accept').key, s('accept').waitsOn, s('accept').who, s('accept').since], ['accept', 'pm', ['Skye'], NOW - 5 * DAY]);
  assert.equal(workflowStep(at('progress')), null);                                                                                    // 排期没完成:没有在等的步骤
  assert.deepEqual([s('submit').key, s('submit').waitsOn, s('submit').since], ['submit', 'pm', NOW - 2 * DAY]);                        // 最后一个阶段标完成那天
  assert.deepEqual([s('redo').key, s('redo').since], ['submit', NOW - 8 * DAY]);                                                       // 被要求整改:PD 退回那天
  assert.deepEqual([s('approve').key, s('approve').waitsOn, s('approve').since], ['approve', 'pdbd', NOW - 4 * DAY]);
  assert.deepEqual([s('verify').key, s('verify').waitsOn, s('verify').since], ['verify', 'sales', NOW - 5 * DAY]);
  assert.deepEqual([s('invoice').key, s('invoice').waitsOn, s('invoice').since], ['invoice', 'finance', NOW - 2 * DAY]);
  assert.deepEqual([s('payment').key, s('payment').waitsOn, s('payment').since], ['payment', 'finance', NOW - 2 * DAY]);              // 开票后自动归档,Finance 照样跟收款
  /* 接受交接:PD / BD 改派过 → 从改派那天算 */
  const p = at('accept');
  p.log = [{ at: NOW - DAY, by: 'PD', text: '', k: 'wf.handoverReassign' } as never];
  assert.equal(workflowStep(p)!.since, NOW - DAY);
  /* 提交完成包:负责 PM、编辑授权、项目工程师(和原来一样) */
  assert.deepEqual(workflowStep(at('submit', ['Skye', 'Ken']))!.who, ['Skye', 'Ken']);
  const e = at('submit'); e.engineer = 'Dylan'; e.perm = ['Jo'];
  assert.deepEqual(workflowStep(e)!.who, ['Skye', 'Jo', 'Dylan']);
  /* 中英两套 */
  for (const [zh, en] of Object.values(STEP_LABEL)) { assert.ok(CJK.test(zh)); assert.ok(en && !CJK.test(en)); }
});

test('REQ-074 验收 · PD 只有指派负责 PM、审批完成包;Sales 只有发起交接、Sales 核对;PM 只有指派给自己的接受交接、自己项目的提交完成包;Finance 开票 / 收款', () => {
  const all = ['handover', 'assignPm', 'accept', 'progress', 'submit', 'redo', 'approve', 'verify', 'invoice', 'payment'].map((k) => at(k));
  const kenAccept = at('accept', ['Ken']), kenSubmit = at('submit', ['Ken']);
  const ps = [...all, kenAccept, kenSubmit];
  assert.deepEqual(keys(ps, PD), ['approve', 'assignPm']);
  assert.deepEqual(keys(ps, BD), ['approve', 'assignPm']);
  assert.deepEqual(keys(ps, CANDY), ['handover', 'verify']);
  assert.deepEqual(keys(ps, SALLY), ['handover', 'verify']);       // 项目上没记是哪位 Sales,所有 Sales 都算
  assert.deepEqual(keys(ps, SKYE), ['accept', 'submit', 'submit']);   // 自己的接受交接 + 自己项目的提交完成包(含被要求整改的)
  assert.deepEqual(keys(ps, KEN), ['accept', 'submit']);              // 只有 Ken 自己的,Skye 的不在
  assert.deepEqual(keys(ps, FIONA), ['invoice', 'payment']);
  assert.deepEqual(keys(ps, VERA), []);
  assert.deepEqual(keys(ps, DYLAN), []);
  const eng = at('submit'); eng.engineer = 'Dylan';
  assert.equal(myStep(eng, DYLAN)?.key, 'submit');                   // 项目工程师也能提交完成包(REQ-043),一样列出
  /* 对照:原来的 pendingWorkflowAction(「能不能做」)PD 几乎每一步都有 —— 这正是要拆的 */
  assert.ok(all.filter((p) => pendingWorkflowAction(p, PD)).length >= 6);
});

test('REQ-074 验收 · 排期还有阶段没完成:PM 和 PD 的队列里都没有提交完成包,项目页仍可以提交;标完最后一个阶段 → PM「提交完成包 · 等了 0 天」', () => {
  const p = accepted(['Skye']);
  const rs = rows(p);
  assert.ok(rs.length >= 2);
  rs.slice(0, -1).forEach((r) => { r.status = 'done'; r.doneAt = NOW - 3 * DAY; });
  assert.equal(stagesDone(p).allDone, false);
  assert.equal(myStep(p, SKYE), null);
  assert.equal(myStep(p, PD), null);
  /* 项目页上的「提交完成包」照旧能用:权限没改(在副本上试,不影响下面) */
  const copy = JSON.parse(JSON.stringify(p)) as Project;
  applyAction(SKYE as never, copy, { type: 'submitCompletion', summary: '提前提交', links: '' } as never, ctx() as never);
  assert.equal(copy.completionReview!.status, 'submitted');
  /* 标完最后一个阶段(走真正的动作,REQ-070 会记 doneAt)*/
  const last = rs[rs.length - 1];
  const pi = p.packages.findIndex((pk) => pk.schedule.includes(last)), idx = p.packages[pi].schedule.indexOf(last);
  last.status = 'wip';
  applyAction(SKYE as never, p, { type: 'setRowStatus', pkg: pi, idx, status: 'done' } as never, ctx() as never);
  assert.ok(last.doneAt && Date.now() - last.doneAt < 60000);
  const s = myStep(p, SKYE)!;
  assert.equal(s.key, 'submit');
  assert.equal(waitDays(s.since), 0);
  assert.equal(myStep(p, PD), null);                                  // PD 的「等我处理」里没有(在「等别人」里)
});

test('REQ-074 验收 · 被要求整改的项目:不管排期,PM 队列里有「提交完成包」', () => {
  const p = at('redo');
  assert.equal(stagesDone(p).allDone, false);
  assert.equal(myStep(p, SKYE)?.key, 'submit');
});

test('REQ-074 · 等了几天:按本地日期算;≥ 7 天;拿不到时间戳的老项目不显示天数、不报错', () => {
  assert.equal(waitDays(NOW, NOW), 0);
  assert.equal(waitDays(new Date(2026, 11, 2, 23, 59).getTime(), new Date(2026, 11, 3, 0, 1).getTime()), 1);
  assert.equal(waitDays(NOW - 7 * DAY, NOW), 7);
  assert.equal(waitDays(undefined, NOW), null);
  assert.equal(waitDays(0, NOW), null);
  /* 老项目:没有 created / submittedAt / doneAt / decidedAt / sv.at */
  const old = at('assignPm'); old.handover!.submittedAt = 0;
  assert.equal(workflowStep(old)!.since, undefined);
  const s2 = at('submit'); rows(s2).forEach((r) => { delete r.doneAt; });
  assert.deepEqual([workflowStep(s2)!.key, workflowStep(s2)!.since], ['submit', undefined]);   // 排期都完成了照样列出,只是没有天数
  const noHandover = proj(); delete (noHandover as Partial<Project>).handover;
  assert.equal(workflowStep(noHandover), null);
  const noCr = accepted(['Skye']); delete (noCr as Partial<Project>).completionReview;
  assert.doesNotThrow(() => workflowStep(noCr));
});

test('REQ-074 验收 ·「等别人 · 我可以代办」按人分组:每人的步骤计数、等了 ≥ 7 天的个数', () => {
  const ps = [at('handover'), at('handover'), at('verify'), at('accept', ['Ken']), at('submit', ['Skye']), at('submit', ['Skye', 'Ken']), at('invoice'), at('approve'), at('assignPm')];
  ps[0].created = NOW - 12 * DAY;                // 等了 12 天
  const groups = new Map<string, { name: string; items: { key: string; d: number | null }[] }>();
  ps.forEach((p) => {
    const s = workflowStep(p);
    if (!s || s.waitsOn === 'pdbd') return;      // 等 PD / BD 的在「等我处理」里
    const g = groupOf(s);
    const e = groups.get(g.key) || { name: g.name, items: [] };
    e.items.push({ key: s.key, d: waitDays(s.since, NOW) });
    groups.set(g.key, e);
  });
  const sales = groups.get('role:sales')!;
  assert.equal(sales.name, 'Sales');                                   // 等所有 Sales 的 → 分组名写「Sales」
  assert.deepEqual(sales.items.map((x) => x.key).sort(), ['handover', 'handover', 'verify']);
  assert.equal(sales.items.filter((x) => x.d != null && x.d >= DEFAULT_QUEUE_RULES.lateDays).length, 1);
  assert.deepEqual(groups.get('pm:Ken')!.items.map((x) => x.key), ['accept']);
  assert.deepEqual(groups.get('pm:Skye')!.items.map((x) => x.key), ['submit', 'submit']);   // 两个负责 PM 的项目归第一个
  assert.deepEqual(groups.get('role:finance')!.items.map((x) => x.key), ['invoice']);
  assert.equal(groups.has('role:pdbd'), false);
  /* 代办:更新收款状态只有 Finance 能改,PD / BD 只能提醒 */
  assert.equal(canProxy(workflowStep(at('payment'))!), false);
  assert.equal(canProxy(workflowStep(at('handover'))!), true);
});

/* ---------- 提醒(服务端)---------- */
const db = new Database(':memory:');
db.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
ensure074(db);
const USERS = [
  { name: 'PD', role: 'director' }, { name: 'Candy', role: 'sales' }, { name: 'Sally', role: 'sales' }, { name: 'Old Sam', role: 'sales', disabled: true },
  { name: 'Gone', role: 'sales', deletedAt: 1 }, { name: 'Skye', role: 'pm' }, { name: 'Ken', role: 'pm' }, { name: 'Fiona', role: 'finance' },
] as User[];
const store = new Map<string, Project>();
const put = (p: Project) => { store.set(p.id, p); return p; };
const find = (id: string) => store.get(id);
const act = (me: { name: string; role: string }, body: Record<string, unknown>, now = NOW) => act074(db, me as never, body, now, find, USERS);
const code = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof QueueError ? e.status : 500; } };

test('REQ-074 验收 · 提醒接口:PM / Sales / 成员 / 财务 / 只读 403;PD / BD 可以;24 小时内再点 409(按钮灰);在等 PD / BD 的步骤不能提醒', () => {
  const p = put(at('handover'));
  for (const u of [SKYE, CANDY, DYLAN, FIONA, VERA]) assert.equal(code(() => act(u, { op: 'nudge', pid: p.id, step: 'handover' })), 403, u.name);
  assert.equal(recentNudges(db, NOW).length, 0);
  const n = act(PD, { op: 'nudge', pid: p.id, step: 'handover' }) as { targets: string[]; by: string };
  assert.deepEqual(n.targets, ['Candy', 'Sally']);                      // 所有在用的 Sales(停用、已删除的不算)
  assert.equal(n.by, 'PD');
  assert.equal(code(() => act(BD, { op: 'nudge', pid: p.id, step: 'handover' }, NOW + 3600000)), 409);   // 24 小时内只能一次(换个人也一样)
  assert.equal(nudgedRecently(recentNudges(db, NOW + 3600000), p.id, 'handover', NOW + 3600000), true);
  assert.equal(code(() => act(BD, { op: 'nudge', pid: p.id, step: 'handover' }, NOW + 25 * 3600000)), 200);   // 过了 24 小时可以再提醒
  const a = put(at('approve'));
  assert.equal(code(() => act(PD, { op: 'nudge', pid: a.id, step: 'approve' })), 400);       // 在等 PD / BD 自己
  assert.equal(code(() => act(PD, { op: 'nudge', pid: a.id, step: 'handover' })), 409);      // 项目已经不在这一步
  assert.equal(code(() => act(PD, { op: 'nudge', pid: 'nope', step: 'handover' })), 404);
  /* PM 的步骤:发给那几个人;Finance 的:所有 Finance */
  const k = put(at('accept', ['Ken']));
  assert.deepEqual((act(PD, { op: 'nudge', pid: k.id, step: 'accept' }) as { targets: string[] }).targets, ['Ken']);
  const f = put(at('invoice'));
  assert.deepEqual((act(PD, { op: 'nudge', pid: f.id, step: 'invoice' }) as { targets: string[] }).targets, ['Fiona']);
  /* 中英两套 */
  try { act(SKYE, { op: 'nudge', pid: p.id, step: 'handover' }); } catch (e) { assert.ok(CJK.test((e as Error).message) && /Only PD \/ BD/.test((e as Error).message)); }
});

test('REQ-074 验收 · Candy 的「我的待办」出现「PD 提醒你」;Candy 发起交接后这条消失;7 天后也消失;别人拿不到', () => {
  const p = put(at('handover'));
  act(PD, { op: 'nudge', pid: p.id, step: 'handover' });
  const mine = queueBundle(db, CANDY as never, NOW).nudges.filter((n) => n.pid === p.id);
  assert.equal(mine.length, 1);
  assert.equal(nudgeLive(mine[0], p, NOW), true);
  assert.equal(queueBundle(db, SKYE as never, NOW).nudges.filter((n) => n.pid === p.id).length, 0);   // 不是发给 Skye 的
  assert.ok(queueBundle(db, PD as never, NOW).nudges.some((n) => n.pid === p.id));                    // PD / BD 拿到全部(按钮要知道「今天已提醒」)
  assert.equal(nudgeLive(mine[0], p, NOW + NUDGE_TTL), false);                                         // 7 天后
  /* Candy 发起交接(真正的动作)→ 这一步变了 → 消失 */
  applyAction(CANDY as never, p, { type: 'submitHandover', salesBrief: '交接简报' } as never, ctx() as never);
  assert.equal(workflowStep(p)!.key, 'assignPm');
  assert.equal(nudgeLive(mine[0], p, NOW), false);
  /* 换了人:改派给别的 PM 后,发给原来那位的提醒消失(这一步从改派那天重新算) */
  const k = put(at('accept', ['Ken']));
  const kn = act(PD, { op: 'nudge', pid: k.id, step: 'accept' }) as import('../queue074.ts').Nudge;
  assert.equal(nudgeLive(kn, k, NOW + 1000), true);
  k.handover!.assignedPmId = 'Skye';
  k.log = [{ at: NOW + 2000, by: 'PD', text: '', k: 'wf.handoverReassign' } as never];
  assert.equal(nudgeLive(kn, k, NOW + 3000), false);
  /* 过期的不再下发 */
  assert.equal(recentNudges(db, NOW + NUDGE_TTL + 2 * DAY).length, 0);   // 上面最晚的一条是 NOW + 25 小时发的
});

test('REQ-074 · 规则:等几天标红(默认 7,1 – 60),只有 PD / BD 能改(接口 403)', () => {
  assert.deepEqual(getQueueRules(db), { lateDays: 7, minDelays: 3 });   // REQ-075 加了 minDelays(每月一句少于几条不下结论)
  for (const u of [SKYE, CANDY, FIONA, VERA]) assert.equal(code(() => act(u, { op: 'rules', rules: { lateDays: 5 } })), 403);
  assert.equal(code(() => act(PD, { op: 'rules', rules: { lateDays: 0 } })), 400);
  assert.equal(code(() => act(PD, { op: 'rules', rules: { lateDays: 2.5 } })), 400);
  assert.equal(validateQueueRules({ lateDays: 61 }).ok, false);
  act(PD, { op: 'rules', rules: { lateDays: 5 } });
  assert.deepEqual(getQueueRules(db), { lateDays: 5, minDelays: 3 });           // 074 时只存 lateDays 的规则 → minDelays 用出厂值
  assert.deepEqual(queueBundle(db, CANDY as never, NOW).rules, { lateDays: 5, minDelays: 3 });   // 谁都读得到(标红要用)
  act(BD, { op: 'rules', rules: { lateDays: 7 } });
  assert.ok(LOG_MSG['queue.rules'] && CJK.test(LOG_MSG['queue.rules'][0]) && !CJK.test(LOG_MSG['queue.rules'][1]));
  assert.equal(code(() => act(PD, { op: 'what' })), 400);
});

test('REQ-074 · 改名:提醒里谁提醒的、发给谁跟着改', () => {
  const p = put(at('accept', ['Ken']));
  addNudge(db, p.id, 'accept', ['Ken'], 'PD', NOW + 5 * DAY);
  rename074(db, 'Ken', 'Ken Lee');
  rename074(db, 'PD', 'JM');
  const n = recentNudges(db, NOW + 5 * DAY).find((x) => x.pid === p.id && x.at === NOW + 5 * DAY)!;
  assert.deepEqual([n.targets, n.by], [['Ken Lee'], 'JM']);
});

test('REQ-074 · 能不能做某一步的权限一个字没改:PD / BD 照旧可以代做;Sales / PM 照旧只能做自己那几步', () => {
  const h = at('handover');
  applyAction(PD as never, h, { type: 'submitHandover', salesBrief: 'PD 代发起', assignedPmId: 'Skye' } as never, ctx() as never);   // PD 代办发起交接(还能直接指定 PM)
  applyAction(PD as never, h, { type: 'acceptHandover' } as never, ctx() as never);                                                    // PD 代 PM 接单
  assert.equal(h.handover!.status, 'accepted');
  const s = at('submit');
  applyAction(BD as never, s, { type: 'submitCompletion', summary: 'BD 代交', links: '' } as never, ctx() as never);                    // BD 代 PM 提交完成包
  assert.equal(s.completionReview!.status, 'submitted');
  assert.throws(() => applyAction(SKYE as never, s, { type: 'decideCompletion', decision: 'approved', note: '' } as never, ctx() as never), /仅 PD\/BD 可审批完成包/);   // 完成包审批规则不变
  const v = at('verify');
  applyAction(PD as never, v, { type: 'salesVerify', scopeMatches: true, jobOrderUpdated: true, finalInvoiceAllowed: true } as never, ctx() as never);
  assert.equal(v.salesVerification!.status, 'verified');
  /* 提醒目标里没有停用 / 删除的人;没有可提醒的人 → 400 */
  assert.deepEqual(nudgeTargets(workflowStep(at('handover'))!, [{ name: 'X', role: 'sales', disabled: true }] as User[]), []);
  assert.ok(isMine(workflowStep(at('approve'))!, BD));
});
