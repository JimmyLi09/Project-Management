/* REQ-076 · 周报草稿(系统每周一先写,PM 改后确认);进行中的项目两周没有进展要提示。
   时间相关的(周一 07:00 生成、周三分界、14 天)都用注入的「现在」,不真等。
   验收(文档 §3)逐条:周一 07:00 后每个进行中项目一份草稿、重启不重复;周一没开、周二启动补生成;草稿 6 栏内容和来源对得上;
   PM 改「等客户的」一栏 → 标黄 / 你改了 1 栏 / 恢复草稿 / 确认后 PD 看到「PM 已确认」和「等客户的」;不确认时周二「等 PM 确认」、周三「未经 PM 确认」,
   p.update 没被草稿覆盖;已提交完成包 / 售前 / 归档的不生成;本月改得最多的栏;两周没有进展(15 天前 → 提示、风险栏那一行;已联系客户必填、
   写了以后消失、14 天后再出现;改阶段状态后消失;只改 Job Record / 项目名还在;Sales 看不到、接口 403);规则改了生效;中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-076-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const W = await import('../weekly076.ts');
const { weekOf, pdFrom, needsWeekly, buildDraft, changedFields, idleInfo, isProgress, validateWeeklyRules, DEFAULT_WEEKLY_RULES, WEEKLY_FIELDS, FIELD_LABEL, FIELD_SRC, NONE, toUpdateText } = W;
const S = await import('../../server/weekly076.ts');
const { ensure076, generateWeek, weekItems, confirmWeek, monthChanged, idleList, markSince076, lastConfirm, saveWeeklyRules, rename076, WeeklyError, draftOf } = S;
const { applyAction } = await import('../../server/actions.ts');
const { DEFAULT_MEETING_RULES, planSessions } = await import('../meetings.ts');
const { DEFAULT_REV_RULES } = await import('../revisions.ts');
const { DEFAULT_ROUND_RULES } = await import('../revRounds.ts');
const { LOG_MSG } = await import('../logmsg.ts');
type Project = import('../types.ts').Project;

const PD = { name: 'PD', role: 'director' as const };
const SKYE = { name: 'Skye', role: 'pm' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const CANDY = { name: 'Candy', role: 'sales' as const };
const CJK = /[㐀-鿿]/;
const DAY = 86400000;
const at = (y: number, m: number, d: number, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm).getTime();
/* 2026-12-07 是周一 */
const MON0659 = at(2026, 12, 7, 6, 59), MON0700 = at(2026, 12, 7, 7, 0), TUE = at(2026, 12, 8, 10, 0), WED = at(2026, 12, 9, 9, 0), NEXT_MON = at(2026, 12, 14, 8, 0);
const pad = (n: number) => String(n).padStart(2, '0');
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const ctx = (now: number) => ({ now, meetingRules: DEFAULT_MEETING_RULES, since064: 0, revRules: DEFAULT_REV_RULES });
const actx = { warns: [] as string[], rev: DEFAULT_REV_RULES, round: DEFAULT_ROUND_RULES, meet: { rules: DEFAULT_MEETING_RULES, since: 0 } };

let seq = 0;
function proj(o: Partial<Project> = {}, accepted = true): Project {
  const p = newProject({ name: `W${++seq}`, client: 'C', services: ['cgi'], start: '2026-11-10', owners: ['Skye'] } as never) as Project;
  Object.assign(p, {
    handover: { status: accepted ? 'accepted' : 'submitted', salesBrief: '', assignedPmId: 'Skye', submittedBy: 'Candy', submittedAt: at(2026, 11, 10), briefingAt: at(2026, 11, 11) },
    completionReview: { status: 'not_started', summary: '', links: '', submittedBy: '', submittedAt: 0, approval: { pdId: '', status: 'pending', note: '', decidedAt: 0 } },
    log: [],
  });
  return Object.assign(p, o);
}
const db = () => { const d = new Database(':memory:'); d.exec('CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)'); ensure076(d); return d; };

test('REQ-076 §2.2 ·「这一周」从周一 07:00 起;PD 从周三起看到「未经 PM 确认」;规则改了生效', () => {
  assert.equal(weekOf(MON0659).key, '2026-11-30');            // 周一 06:59 还是上一周
  assert.equal(weekOf(MON0700).key, '2026-12-07');
  assert.equal(weekOf(TUE).key, '2026-12-07');
  assert.equal(weekOf(at(2026, 12, 13, 23, 0)).key, '2026-12-07');
  const wk = weekOf(TUE);
  assert.equal(pdFrom(wk), at(2026, 12, 9));                   // 周三 00:00
  /* 改成每周二 09:00 生成、周四起「未经 PM 确认」 */
  const r = { ...DEFAULT_WEEKLY_RULES, genDay: 2, genTime: '09:00', pdDay: 4 };
  assert.equal(weekOf(TUE, r).key, '2026-12-08');
  assert.equal(weekOf(at(2026, 12, 8, 8, 59), r).key, '2026-12-01');
  assert.equal(pdFrom(weekOf(TUE, r), r), at(2026, 12, 10));
  assert.equal(validateWeeklyRules({ genTime: '7:00' }).ok, false);
  assert.equal(validateWeeklyRules({ idleDays: 2 }).ok, false);
  assert.equal(validateWeeklyRules({ pdDay: 7 }).ok, false);
  assert.deepEqual(validateWeeklyRules({}), { ok: true, rules: DEFAULT_WEEKLY_RULES });
});

test('REQ-076 验收 · 只给进行中的项目生成:已提交完成包、售前、还没接受交接、已归档的不生成', () => {
  const ok = proj(), redo = proj(), sub = proj(), appr = proj(), arch = proj({ archived: true }), presale = proj({ approach: { status: 'open' } as never }), notAcc = proj({}, false), noPm = proj({ owners: [] });
  redo.completionReview!.status = 'changes_requested';
  sub.completionReview!.status = 'submitted';
  Object.assign(appr.completionReview!, { status: 'approved', approval: { pdId: 'PD', status: 'approved', note: '', decidedAt: 1 } });
  assert.deepEqual([ok, redo, sub, appr, arch, presale, notAcc, noPm].map(needsWeekly), [true, true, false, false, false, false, false, false]);
});

test('REQ-076 · 交接流程上线前的老项目(交接「未开始」)排期已开工也算进行中(JM 1203 定);还在走交接的不算;没有进展日志时依次按接受交接 / 阶段开工完成 / 上线那天算', () => {
  const legacy = (st: string) => { const p = proj(); p.handover = { status: 'not_started', salesBrief: '', assignedPmId: '', submittedBy: '', submittedAt: 0, briefingAt: 0 } as never; p.packages[0].schedule.filter((r) => !r.kind).forEach((r, i) => { r.status = (i === 0 ? st : 'todo') as never; }); return p; };
  assert.equal(needsWeekly(legacy('wip')), true);
  assert.equal(needsWeekly(legacy('done')), true);
  assert.equal(needsWeekly(legacy('todo')), false);                 // 还没开工:平台算「交接」阶段
  const noPm = legacy('wip'); noPm.owners = [];
  assert.equal(needsWeekly(noPm), false);
  const sent = legacy('wip'); sent.handover!.status = 'submitted';
  assert.equal(needsWeekly(sent), false);                           // 交接已提交、还没接受
  const allDone = legacy('done'); allDone.packages.forEach((pk) => pk.schedule.forEach((r) => { if (!r.kind) r.status = 'done'; }));
  assert.equal(needsWeekly(allDone), false);                        // 排期全部完成:平台算「完成」
  /* 没有进展日志 */
  const GO = at(2026, 12, 7, 7, 0);
  const a = legacy('wip');
  assert.equal(idleInfo(a, GO + 14 * DAY), null);                   // 什么时间都没有、也没给上线时间:不提示
  const g = idleInfo(a, GO + 14 * DAY, DEFAULT_WEEKLY_RULES, GO)!;
  assert.deepEqual([g.src, g.days, g.idle], ['golive', 14, true]);   // 老项目什么记录都没有:从上线那天算
  assert.match(S.idleList(PD as never, [a], GO + 14 * DAY, DEFAULT_WEEKLY_RULES, GO)[0].whatZh, /上线/);
  a.packages[0].schedule.find((r) => !r.kind)!.startAt = GO - 3 * DAY;
  const s1 = idleInfo(a, GO + 14 * DAY, DEFAULT_WEEKLY_RULES, GO)!;
  assert.deepEqual([s1.src, s1.days, s1.idle], ['stage', 17, true]); // 有阶段开工时间:按它算
  const b = proj();
  const h = idleInfo(b, b.handover!.briefingAt + DAY, DEFAULT_WEEKLY_RULES, GO)!;
  assert.deepEqual([h.src, h.days], ['handover', 1]);
  for (const src of ['handover', 'stage', 'golive'] as const) { const zh = W.idleWhat(null, 'zh', src), en = W.idleWhat(null, 'en', src); assert.ok(CJK.test(zh) && !CJK.test(en), src); }
});

test('REQ-076 验收 · 周一 07:00 后每个进行中项目生成一份草稿;重启 / 再访问不重复;周一全天没开、周二启动补生成本周的', () => {
  const d = db();
  const a = proj(), b = proj(), x = proj({ archived: true });
  assert.deepEqual(generateWeek(d, [a, b, x], ctx(MON0659)), { week: '2026-11-30', made: 2 });   // 上一周的(周一 06:59)
  assert.deepEqual(generateWeek(d, [a, b, x], ctx(MON0700)), { week: '2026-12-07', made: 2 });
  assert.deepEqual(generateWeek(d, [a, b, x], ctx(MON0700 + 60000)), { week: '2026-12-07', made: 0 });   // 重启 / 每 5 分钟再看一次:不重复
  assert.equal((d.prepare("SELECT COUNT(*) n FROM weekly_drafts WHERE week = '2026-12-07'").get() as { n: number }).n, 2);
  const d2 = db();
  assert.deepEqual(generateWeek(d2, [a, b], ctx(TUE)), { week: '2026-12-07', made: 2 });          // 周一没开,周二启动
  assert.ok(draftOf(d2, a.id, '2026-12-07'));
  /* 草稿不碰 p.update */
  assert.equal(a.update.at, 0);
  assert.equal(a.update.done, '');
});

test('REQ-076 验收 · 草稿 6 栏和数据对得上:上周 Angle 完成、开了 M2、第 1 轮出图(错误 0)、景观平面 v2 未处理、一个阶段逾期', () => {
  const now = at(2026, 12, 7, 8, 0);
  const p = proj();
  const pk = p.packages[0];
  const rows = pk.schedule.filter((r) => !r.kind);
  rows.forEach((r) => { r.weeks = 1; r.status = 'todo'; });
  /* 第 1 个阶段上周完成(带 doneAt),第 2 个阶段计划 11/28 结束还没完成(逾期),第 3 个阶段 12/10 – 12/18(接下来两周) */
  rows[0].status = 'done'; rows[0].doneAt = at(2026, 12, 1, 15, 0); rows[0].s = '2026-11-10'; rows[0].e = '2026-11-20';
  rows[1].s = '2026-11-21'; rows[1].e = '2026-11-28';
  rows[2].s = '2026-12-10'; rows[2].e = '2026-12-18';
  rows.slice(3).forEach((r, i) => { r.s = `2027-01-${pad(10 + i)}`; r.e = `2027-01-${pad(11 + i)}`; });
  /* 开了 M2(走真正的动作) */
  const m2 = () => planSessions(p, DEFAULT_MEETING_RULES).find((s) => s.kind === 'M2')!;   // 第一次勾选后才存下来,key 会变
  for (const a of m2().agenda) applyAction(SKYE as never, p, { type: 'meetTick', key: m2().key, item: a.id, on: true } as never, actx as never);
  applyAction(SKYE as never, p, { type: 'meetRecord', key: m2().key, date: '2026-12-02', note: '启动会开了' } as never, actx as never);
  p.meetings![0].done!.at = at(2026, 12, 2, 16, 0);
  /* 第 1 轮出图,内部查出 0 处错误;第 2 轮已发客户确认未回复 */
  pk.revisions = [
    { id: 'r1', v: 2, src: 'client', date: '2026-11-25', note: '', status: 'delivered', outAt: at(2026, 12, 3, 11, 0), errors: 0 },
    { id: 'r2', v: 2, src: 'client', date: '2026-12-02', note: '', status: 'sent', sentAt: at(2026, 12, 4, 10, 0) },
  ] as never;
  /* 景观平面 v2 收到了还没选处理方式;另一项资料约定 11/30 还没收到 */
  const items = (p.checklist || []).flatMap((g) => g.items);
  p.matChanges = [{ id: 'mc1', item: items[0].id!, rc: 'rc1', ver: 2, zh: '景观平面', en: 'Landscape plan', date: '2026-12-02', at: at(2026, 12, 2, 9, 0), by: 'Skye' }];
  items[1].status = 'pending'; items[1].date = '2026-11-30';
  const dr = buildDraft(p, { ...ctx(now), rules: DEFAULT_WEEKLY_RULES });
  const z = dr.zh, e = dr.en;
  assert.match(z.done, new RegExp(`${esc(rows[0].task)} 完成（12/1）`));
  assert.match(z.done, /M2 .*已开（12\/2）|已开（12\/2）/);
  assert.match(z.done, /第 1 轮已出图（12\/3），内部查出 0 处错误/);
  assert.match(z.nextNodes, new RegExp(`${esc(rows[2].task)}：12/10 – 12/18`));
  assert.match(z.risks, new RegExp(`逾期未更新的阶段 1 个：.*${esc(rows[1].task)}（逾期 9 天）`));   // 逾期天数和 overdueItems 一样按日历天、按生成那一刻算:11/28 → 12/7 = 9 天
  assert.match(z.risks, /景观平面 v2 收到新版本，还没选处理方式（12\/2）/);
  assert.match(z.clientPending, /第 2 轮意见：已发客户确认（12\/4），客户未回复/);
  assert.match(z.clientPending, new RegExp(`资料未收到 1 项：${esc(items[1].zh)}（约定 11/30）`));
  assert.equal(z.budget, NONE[0]);                               // 没有内容写「· 无」
  assert.equal(e.budget, NONE[1]);
  for (const f of WEEKLY_FIELDS) assert.ok(!CJK.test(e[f].replace(new RegExp(items.map((i) => i.zh).concat(rows.map((r) => r.task), ['景观平面']).map(esc).join('|'), 'g'), '')), `${f}: ${e[f]}`);   // 英文那份除了数据本身的中文名都是英文
  for (const f of WEEKLY_FIELDS) { assert.ok(CJK.test(FIELD_LABEL[f][0]) && !CJK.test(FIELD_LABEL[f][1])); assert.ok(CJK.test(FIELD_SRC[f][0]) && !CJK.test(FIELD_SRC[f][1])); }
});

/* 紧急小修(fix/req076-cells):REQ-050 的分格 cells 是「格 key → 一格」的对象,不是数组。
   以前当数组用(.flatMap),有分格的项目一生成草稿就抛 TypeError,generateWeek 整个事务回滚,上线以来一份草稿都没有 */
test('REQ-076 小修 · 信息清单项分了格(cells 是对象,里面有收料记录)时生成草稿不报错,格里的收料写进「本周完成」', () => {
  const now = at(2026, 12, 7, 8, 0);
  const p = proj();
  const pk = p.packages[0];
  const it = (p.checklist || []).flatMap((g) => g.items)[0];
  it.receipts = [];
  it.cells = {
    [pk.id!]: { status: 'received', date: '', remark: '', receipts: [{ id: 'rc1', date: '2026-12-04', fileName: 'plan-a.pdf', from: '', via: 'Email', path: '', status: 'received', remark: '' }] },
    'cgi:2': { status: 'pending', date: '', remark: '' },
  } as never;
  let dr: ReturnType<typeof buildDraft> | undefined;
  assert.doesNotThrow(() => { dr = buildDraft(p, { ...ctx(now), rules: DEFAULT_WEEKLY_RULES }); });
  assert.match(dr!.zh.done, new RegExp(`收到资料：${esc(it.zh)}（12/4）`));
  assert.match(dr!.en.done, new RegExp(`Material received: ${esc(it.en || it.zh)} \\(12/4\\)`));
  /* 整周生成:这个项目照样有草稿,收料在里面 */
  const d = db();
  assert.deepEqual(generateWeek(d, [p], ctx(MON0700)), { week: '2026-12-07', made: 1 });
  assert.match(S.rowDraft(draftOf(d, p.id, '2026-12-07')!).zh.done, /收到资料/);
});

test('REQ-076 小修 · 一个项目生成草稿出错:只记日志(写项目名),别的项目照常生成;修好以后下次补上', () => {
  const d = db();
  const good = proj(), bad = proj({ name: '坏数据项目' });
  const items = bad.checklist![0].items;
  (bad.checklist![0] as { items: unknown }).items = null;   // 让这个项目的 buildDraft 抛错
  const warns: string[] = [];
  const w = console.warn;
  console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(' ')); };
  try {
    assert.deepEqual(generateWeek(d, [bad, good], ctx(MON0700)), { week: '2026-12-07', made: 1 });
  } finally { console.warn = w; }
  assert.ok(draftOf(d, good.id, '2026-12-07'), '别的项目照常生成');
  assert.equal(draftOf(d, bad.id, '2026-12-07'), undefined);
  const mine = warns.filter((x) => x.includes('[REQ-076]'));
  assert.equal(mine.length, 1, warns.join(' | '));
  assert.match(mine[0], new RegExp(`生成周报草稿失败:项目「坏数据项目」\\(${esc(bad.id)}\\)`));
  bad.checklist![0].items = items;
  assert.deepEqual(generateWeek(d, [bad, good], ctx(MON0700 + 5 * 60000)), { week: '2026-12-07', made: 1 }, '5 分钟后再看一次:补上');
  assert.ok(draftOf(d, bad.id, '2026-12-07'));
});

test('REQ-076 验收 · PM 改「等客户的」一栏 → 只算这 1 栏;确认后写进 p.update(by / at),PD 看到「PM 已确认」和「等客户的」;Sales、别的 PM 403', () => {
  const d = db();
  markSince076(d, MON0700 - DAY);
  const p = proj();
  generateWeek(d, [p], ctx(MON0700));
  const row = draftOf(d, p.id, '2026-12-07')!;
  const draft = JSON.parse(row.draft);
  const fields = { ...draft.zh, clientPending: '· 客户说周五给立面' };
  assert.deepEqual(changedFields(draft, fields), ['clientPending']);
  assert.deepEqual(changedFields(draft, draft.en), []);          // 用英文那份确认也算没改
  assert.deepEqual(changedFields(draft, { ...draft.zh, budget: '' }), []);   // 「· 无」清空也算没改
  for (const u of [CANDY, KEN]) assert.throws(() => confirmWeek(d, u as never, p, fields, TUE), (e: Error) => e instanceof WeeklyError && e.status === 403);
  const before = JSON.stringify(p.update);
  /* 不点确认:周二「草稿 · 等 PM 确认」,周三起「草稿 · 未经 PM 确认」;p.update 没被草稿覆盖 */
  assert.equal(weekItems(d, PD as never, [p], TUE).items[0].status, 'pending');
  assert.equal(weekItems(d, PD as never, [p], WED).items[0].status, 'unconfirmed');
  assert.equal(JSON.stringify(p.update), before);
  /* 草稿只给负责 PM、后备 PM、PD / BD */
  assert.ok(weekItems(d, PD as never, [p], WED).items[0].draft);
  assert.ok(weekItems(d, SKYE as never, [p], WED).items[0].draft);
  assert.equal(weekItems(d, CANDY as never, [p], WED).items[0].draft, undefined);
  p.backupPm = 'Ken';
  assert.ok(weekItems(d, KEN as never, [p], WED).items[0].canConfirm);
  /* 确认 */
  const r = confirmWeek(d, SKYE as never, p, fields, WED);
  assert.deepEqual(r.changed, ['clientPending']);
  assert.equal(p.update.clientPending, '· 客户说周五给立面');
  assert.equal(p.update.by, 'Skye');
  assert.equal(p.update.at, WED);
  assert.equal(p.update.budget, '');                             // 「· 无」写成空(「需要 PD 定的」是空才不会变成一条待决策)
  const it = weekItems(d, PD as never, [p], WED).items[0];
  assert.deepEqual([it.status, it.changed, it.confirmedBy, it.lastConfirm], ['confirmed', ['clientPending'], 'Skye', WED]);
  /* 已确认后照旧可以改(editUpdate):改过的栏跟着更新 */
  p.update.risks = '· 加一条风险'; p.update.at = WED + 3600000;
  assert.deepEqual(weekItems(d, PD as never, [p], WED + 3600000).items[0].changed, ['risks', 'clientPending'].sort((a, b) => WEEKLY_FIELDS.indexOf(a as never) - WEEKLY_FIELDS.indexOf(b as never)));
  /* 不需要周报的项目 → none;草稿还没生成的 → 409 */
  const sub = proj(); sub.completionReview!.status = 'submitted';
  assert.equal(weekItems(d, PD as never, [sub], WED).items[0].status, 'none');
  const fresh = proj();
  assert.throws(() => confirmWeek(d, SKYE as never, fresh, fields, WED), (e: Error) => e instanceof WeeklyError && e.status === 409);
  assert.throws(() => confirmWeek(d, SKYE as never, sub, fields, WED), (e: Error) => e instanceof WeeklyError && e.status === 400);
});

test('REQ-076 · 一周没确认、下周一又生成:上周的草稿作废(不写进 p.update),只留「上周未确认」的记录;上线前改过的周报也算确认', () => {
  const d = db();
  markSince076(d, MON0700);
  const p = proj();
  generateWeek(d, [p], ctx(MON0700));
  generateWeek(d, [p], ctx(NEXT_MON));
  const rows = d.prepare('SELECT week, confirmed_at FROM weekly_drafts WHERE project_id = ? ORDER BY week').all(p.id) as { week: string; confirmed_at: number | null }[];
  assert.deepEqual(rows.map((r) => [r.week, r.confirmed_at]), [['2026-12-07', null], ['2026-12-14', null]]);
  assert.equal(p.update.at, 0);
  /* 过渡:上线前 PM 照旧改过周报(p.update.at 在上线之前)→ 算最近一次确认 */
  const old = proj(); old.update.at = MON0700 - 2 * DAY;
  assert.equal(lastConfirm(d, old, MON0700), MON0700 - 2 * DAY);
  old.update.at = MON0700 + DAY;                                 // 上线后只改不确认:不算
  assert.equal(lastConfirm(d, old, MON0700), null);
});

test('REQ-076 验收 ·「本月 PM 改得最多的栏」计数正确', () => {
  const d = db();
  const ps = [proj(), proj(), proj()];
  generateWeek(d, ps, ctx(MON0700));
  const dr = (p: Project) => JSON.parse(draftOf(d, p.id, '2026-12-07')!.draft).zh;
  confirmWeek(d, SKYE as never, ps[0], { ...dr(ps[0]), clientPending: 'a', risks: 'b' }, TUE);
  confirmWeek(d, SKYE as never, ps[1], { ...dr(ps[1]), clientPending: 'c' }, TUE);
  confirmWeek(d, SKYE as never, ps[2], { ...dr(ps[2]) }, TUE);
  const m = monthChanged(d, WED);
  assert.deepEqual([m.clientPending, m.risks, m.done, m.budget], [2, 1, 0, 0]);
  assert.equal(monthChanged(d, at(2027, 1, 5)).clientPending, 0);   // 下个月重新数
});

test('REQ-076 验收 · 两周没有进展:最近一次进展 15 天前 → 提示 + 风险栏那一行;已联系客户(必填)后消失,14 天后若还没别的进展再出现;改阶段状态后消失;只改 Job Record / 项目名不算', () => {
  const now = at(2026, 12, 7, 8, 0);
  const p = proj();
  p.log = [{ at: now - 15 * DAY, by: 'Skye', text: '', k: 'sched.status', p: { svc: 'cgi', task: 'Angle', from: 'todo', to: 'done' } } as never];
  let x = idleInfo(p, now)!;
  assert.deepEqual([x.days, x.idle], [15, true]);
  assert.equal(idleList(SKYE as never, [p], now, DEFAULT_WEEKLY_RULES).length, 1);
  assert.equal(idleList(PD as never, [p], now, DEFAULT_WEEKLY_RULES).length, 1);
  assert.equal(idleList(CANDY as never, [p], now, DEFAULT_WEEKLY_RULES).length, 0);   // Sales 看不到
  assert.equal(idleList(KEN as never, [p], now, DEFAULT_WEEKLY_RULES).length, 0);     // 不是他的项目
  const dr = buildDraft(p, { ...ctx(now), rules: DEFAULT_WEEKLY_RULES });
  assert.match(dr.zh.risks, /已 15 天没有进展（最近一次：11\/22 /);
  assert.match(dr.en.risks, /No progress for 15 days \(last: 11\/22 /);
  /* 只改项目名、Job Record、积分:不算进展 */
  applyAction(SKYE as never, p, { type: 'renameProject', name: 'W-改名' } as never, actx as never);
  applyAction(SKYE as never, p, { type: 'addJobRow', svc: 'cgi' } as never, actx as never);
  assert.equal(idleInfo(p, Date.now() + 15 * DAY)!.idle, true);
  /* 已联系客户:Sales 403、不写 400;写了 → 算一次进展 */
  assert.throws(() => applyAction(CANDY as never, p, { type: 'contactClient', note: '客户说下周给立面' } as never, actx as never), (e: Error) => e.constructor.name === 'PermissionError');
  assert.throws(() => applyAction(SKYE as never, p, { type: 'contactClient', note: '  ' } as never, actx as never), (e: Error) => e.constructor.name === 'ValidationError');
  applyAction(SKYE as never, p, { type: 'contactClient', note: '客户说下周给立面' } as never, actx as never);
  const t1 = p.log[0].at;
  assert.equal(p.log[0].k, 'contact.client');
  assert.equal(idleInfo(p, t1 + DAY)!.idle, false);
  assert.equal(idleInfo(p, t1 + 13 * DAY)!.idle, false);
  assert.equal(idleInfo(p, t1 + 14 * DAY)!.idle, true);           // 14 天后还没别的进展 → 再出现
  /* 改一个阶段状态 → 消失 */
  const q = proj();
  q.log = [{ at: now - 20 * DAY, by: 'Skye', text: '', k: 'round.start' } as never];
  assert.equal(idleInfo(q, now)!.idle, true);
  applyAction(SKYE as never, q, { type: 'setRowStatus', pkg: 0, idx: 1, status: 'block' } as never, actx as never);
  assert.equal(idleInfo(q, Date.now())!.idle, false);
  /* 后备 PM、PD / BD 也能记;没有任何进展记录 → 从接受交接那天算 */
  const r = proj({ backupPm: 'Ken' });
  applyAction(KEN as never, r, { type: 'contactClient', note: 'x' } as never, actx as never);
  applyAction(PD as never, r, { type: 'contactClient', note: 'y' } as never, actx as never);
  const fresh = proj();
  assert.equal(idleInfo(fresh, fresh.handover!.briefingAt + 14 * DAY)!.idle, true);
  /* 天数可改 */
  assert.equal(idleInfo(fresh, fresh.handover!.briefingAt + 14 * DAY, { ...DEFAULT_WEEKLY_RULES, idleDays: 20 })!.idle, false);
  /* 「算进展」的日志 */
  for (const k of ['sched.status', 'cal.save', 'pkg.field', 'round.sent', 'cl.status', 'cl.receiptAdd', 'cl.receiptAddFile', 'mat.handle', 'meet.record', 'delay.add', 'wf.handoverAccept', 'contact.client']) assert.ok(isProgress({ k } as never), k);
  for (const k of ['proj.rename', 'proj.client', 'proj.quotationNo', 'job.add', 'job.edit', 'points.manual', 'record.update']) assert.ok(!isProgress({ k } as never), k);
  assert.ok(!isProgress({ k: 'weekly.confirm', p: { n: 0 } } as never));   // 确认周报但一栏没改:不算
  assert.ok(isProgress({ k: 'weekly.confirm', p: { n: 2 } } as never));
  assert.ok(LOG_MSG['contact.client'] && CJK.test(LOG_MSG['contact.client'][0]) && !CJK.test(LOG_MSG['contact.client'][1]));
  assert.ok(LOG_MSG['weekly.confirm'] && !CJK.test(LOG_MSG['weekly.confirm'][1]));
});

test('REQ-076 · 规则存了生效(生成日 / 时间、几天没有进展);改名;「· 无」写成空', () => {
  const d = db();
  saveWeeklyRules(d, { ...DEFAULT_WEEKLY_RULES, genDay: 2, genTime: '09:00', idleDays: 10 });
  const p = proj();
  assert.equal(generateWeek(d, [p], ctx(TUE)).week, '2026-12-08');
  p.log = [{ at: TUE - 11 * DAY, by: 'Skye', text: '', k: 'round.start' } as never];
  assert.equal(idleList(PD as never, [p], TUE, S.getWeeklyRules(d)).length, 1);
  rename076(d, 'Skye', 'Skye Tan');
  assert.equal(draftOf(d, p.id, '2026-12-08')!.pm, 'Skye Tan');
  assert.equal(toUpdateText('· 无'), '');
  assert.equal(toUpdateText(' · None '), '');
  assert.equal(toUpdateText('· a\n· b'), '· a\n· b');
  assert.equal(dayOf(MON0700), '2026-12-07');
});
