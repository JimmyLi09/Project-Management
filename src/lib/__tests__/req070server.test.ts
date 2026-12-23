/* REQ-070 · 服务器这一边:建表、上线时的一次性替换(晋级条件的能力矩阵)、谁能看 KPI 看板(开关,接口 403)、
   项目结束评分卡、Sales 季度反馈、季度评估、月度改进项、我的待办、用户改名。
   验收:用 PM 的账号只能看到自己一行(开关打开后;关着时 403);改权重后质量分重算。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-070s-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const { DEFAULT_KPI_RULES, quarterOf } = await import('../kpi.ts');
const { DEFAULT_QUALITY } = await import('../qualityRules.ts');
const { DEFAULT_PROMO, TRAIN_BIZ_KEYS, defaultConfig } = await import('../train.ts');
const { localDay } = await import('../localDate.ts');
const DB = await import('../../server/db.ts');
const { getDb, createUser, insertProject, saveProject, listProjects, insertKpiRules } = DB;
const K = await import('../../server/kpi070.ts');
const {
  KqError, MATRIX_070, MIG_070, MIG_070_PREV, act070, bundle070, cardOpen, closingAt, ensure070, getSwitches, listCards, migratePromo070, noviceSet,
  projectCards, rename070, salesOwnFb, scopeOf, since070, teamMetrics070, todos070,
} = K;
const { getConfig, setNoviceStart, setPmLevel, setLevel } = await import('../../server/trainStore.ts');
type Project = import('../types.ts').Project;
type Revision = import('../revisions.ts').Revision;

const d = getDb();
const PD = { name: 'PD', role: 'director' as const };
const FW = { name: 'FW', role: 'director' as const };       // FW 的账号权限和 PD 完全一样
const BD = { name: 'BD', role: 'bd' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const JASON = { name: 'Jason', role: 'pm' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const DYLAN = { name: 'Dylan', role: 'member' as const };
const VERA = { name: 'Vera', role: 'viewer' as const };
for (const u of [PD, FW, BD, KEN, JASON, SALLY, DYLAN, VERA]) createUser(`t070_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);   // 库里本来有一个初始管理员(pd),用户名错开
const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const QTR = quarterOf(TODAY);
const DAY = 86400_000;
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof KqError ? e.status : 500; } };
const run = (me: typeof PD | typeof KEN | typeof SALLY | typeof DYLAN | typeof VERA | typeof BD, b: Record<string, unknown>) => act070(d, me, b, NOW);
const view = (me: Parameters<typeof bundle070>[1]) => bundle070(d, me, { now: NOW });
let seq = 0;
function proj(owner: string, o: { closing?: boolean } = {}): Project {
  const p = newProject({ name: `S${++seq}-${owner}`, client: 'C', services: ['cgi'], start: TODAY, owners: [owner] } as never);
  if (o.closing) p.completionReview = { status: 'submitted', summary: 'done', links: '', submittedBy: owner, submittedAt: NOW, approval: { pdId: '', status: 'pending', note: '', decidedAt: 0 } };
  insertProject(p);
  return p;
}
let rid = 0;
function round(p: Project, causes: string[], extra: Partial<Revision> = {}) {
  const r = { id: `r${++rid}`, v: 2, src: causes.some((c) => c === 'client' || c === 'design') ? 'client' : 'internal', date: TODAY, note: 'x', by: 'Ken', at: NOW, status: 'collecting', causes, ...extra } as Revision;
  p.packages[0].revisions = [...(p.packages[0].revisions || []), r];
  saveProject(p);
  return r;
}

test('只加表:4 张新表;上线时间只记一次;新装的库晋级条件里的能力矩阵已经是 REQ-070 的数字', () => {
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'kq_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  assert.deepEqual(tables, ['kq_cards', 'kq_monthly', 'kq_reviews', 'kq_sales_fb']);
  ensure070(d); ensure070(d);
  const s0 = since070(d);
  assert.ok(s0 > 0 && Math.abs(s0 - NOW) < 60_000);
  assert.deepEqual(getSwitches(d), { pmOwn: false, salesAll: false }, '两个开关默认都关');
  const promo = getConfig(d).promo;
  assert.deepEqual(promo.find((p) => p.id === 'coord-pm')!.matrix, [{ bizs: TRAIN_BIZ_KEYS, level: 3, need: 3 }]);
  assert.deepEqual(promo.find((p) => p.id === 'pm-senior')!.matrix, [{ bizs: TRAIN_BIZ_KEYS, level: 3, need: 5 }, { bizs: TRAIN_BIZ_KEYS, level: 4, need: 1 }]);
  assert.ok(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_070));
});

test('上线迁移(已有的库):只换 coord-pm / pm-senior 的能力矩阵,别的条件不动;先备份、原来的存下来、有报告;只跑一次', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-070m-'));
  const m = new Database(path.join(tmp, 'x.db'));
  m.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE tr_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)');
  /* PD 以前改过:升 Senior 要带 2 个新人、多一条手动勾的 */
  const saved = JSON.parse(JSON.stringify(DEFAULT_PROMO));
  saved[1].mentees = 2; saved[1].manual.push({ id: 'x1', zh: '自己加的一条', en: 'Custom' });
  m.prepare('INSERT INTO tr_config VALUES (?, ?, ?, ?)').run('promo', JSON.stringify(saved), 1, 'PD');
  m.prepare('INSERT INTO tr_config VALUES (?, ?, ?, ?)').run('pass', '{"avg":3.5}', 1, 'PD');
  const r = migratePromo070(m, tmp, NOW)!;
  assert.deepEqual(r.changed, ['coord-pm', 'pm-senior']);
  const after = JSON.parse((m.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string }).value);
  assert.deepEqual([after[0].matrix, after[1].matrix], [MATRIX_070['coord-pm'], MATRIX_070['pm-senior']]);
  assert.deepEqual([after[1].mentees, after[1].manual.length, after[1].kpi, after[0].kpi], [2, saved[1].manual.length, saved[1].kpi, saved[0].kpi], '带教人数、手动勾的、积分条件没动');
  assert.deepEqual(after[2], saved[2], 'Senior → PM Director 没动');
  assert.equal((m.prepare("SELECT value FROM tr_config WHERE key = 'pass'").get() as { value: string }).value, '{"avg":3.5}', '别的设置没动');
  assert.equal((m.prepare('SELECT value FROM meta WHERE key = ?').get(MIG_070_PREV) as { value: string }).value, JSON.stringify(saved), '原来的整份存在 meta 里');
  /* 备份是改之前的库 */
  assert.ok(fs.existsSync(r.backup) && /pre-req070-/.test(r.backup));
  const b = new Database(r.backup, { readonly: true });
  assert.equal((b.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string }).value, JSON.stringify(saved));
  b.close();
  const report = fs.readFileSync(r.report, 'utf8');
  assert.ok(report.includes('## coord-pm') && report.includes('至少 3 个「可独立」') && report.includes('req070-rollback'));
  /* 再跑一次:什么都不做 */
  assert.equal(migratePromo070(m, tmp, NOW + 1), null);
  assert.equal(fs.readdirSync(path.join(tmp, 'backups')).length, 1);
  /* 已经是新数字的库 / 没有 promo 的库:不备份、不改,只记一笔 */
  const m2 = new Database(':memory:');
  m2.exec('CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL); CREATE TABLE tr_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL)');
  assert.equal(migratePromo070(m2, tmp, NOW), null);
  assert.ok(m2.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_070));
  assert.equal(defaultConfig().promo.length, 3);
  m.close(); m2.close();
});

const kenP = proj('Ken', { closing: true });
const kenOpen = proj('Ken');
const jasonP = proj('Jason', { closing: true });
round(kenP, ['client', 'pm']);
round(jasonP, ['client']);

test('验收:KPI 看板谁能看 —— PD / BD(含 FW)看全部;PM、Sales 默认进不了(接口 403);成员、只读账号一直 403', () => {
  assert.deepEqual([scopeOf(PD, getSwitches(d)), scopeOf(BD, getSwitches(d)), scopeOf(KEN, getSwitches(d)), scopeOf(SALLY, getSwitches(d)), scopeOf(DYLAN, getSwitches(d))], ['all', 'all', null, null, null]);
  assert.deepEqual([KEN, JASON, SALLY, DYLAN, VERA].map((u) => status(() => view(u))), [403, 403, 403, 403, 403]);
  const b = view(PD);
  assert.deepEqual(b.rows.map((r) => r.name).sort(), ['Jason', 'Ken']);
  assert.equal(b.me.scope, 'all');
  assert.equal(view(FW).rows.length, 2);
  /* 开关只有 PD / BD 能改 */
  assert.deepEqual([KEN, SALLY, DYLAN].map((u) => status(() => run(u, { op: 'switches', switches: { pmOwn: true, salesAll: true } }))), [403, 403, 403]);
  assert.equal(status(() => run(PD, { op: 'switches', switches: { pmOwn: 'yes' } })), 400);
  assert.deepEqual(getSwitches(d), { pmOwn: false, salesAll: false });
});

/* REQ-090(JM 1222)改了这一条:Sales 不看 KPI 看板 —— 原来断言「Sales 的开关打开后看全部」,现在 Sales 一律 403;
   「Sales 看全部」这个开关去掉了(存着的值不删、不再读、也改不动),只剩「PM 看自己的」一个开关。 */
test('验收:开关打开后,用 PM 的账号只能看到自己一行;Sales 一律进不了(REQ-090)', () => {
  run(PD, { op: 'switches', switches: { pmOwn: true, salesAll: false } });
  const k = view(KEN);
  assert.deepEqual([k.rows.map((r) => r.name), k.me.scope, k.me.admin], [['Ken'], 'own', false]);
  assert.ok(!JSON.stringify(k).includes('Jason'), 'PM 拿到的数据里没有别人的名字、别人的项目');
  assert.deepEqual([k.firstPass.length, k.salesFb.length], [0, 0], '制作一次通过率、Sales 的反馈不给 PM');
  assert.equal(status(() => view(SALLY)), 403, 'Sales 的开关还关着');
  assert.equal(status(() => view(DYLAN)), 403);
  run(BD, { op: 'switches', switches: { pmOwn: false, salesAll: true } });
  assert.equal(status(() => view(KEN)), 403);
  assert.equal(status(() => view(SALLY)), 403, 'REQ-090:旧页面带着 salesAll: true 发过来也打不开');
  assert.deepEqual(getSwitches(d), { pmOwn: false, salesAll: false }, '存着的 salesAll 原样(这里本来就是关的)');
  run(PD, { op: 'switches', switches: { pmOwn: true } });
  assert.deepEqual([scopeOf(KEN, getSwitches(d)), scopeOf(SALLY, getSwitches(d))], ['own', null]);
});

test('质量分按原因:Ken 有一轮标了「PM 交代有误」→ 修改轮数那一项 20 分;Jason 没有 → 100 分。去掉以后 Ken 的质量分上升', () => {
  let b = view(PD);
  const ken = () => view(PD).rows.find((r) => r.name === 'Ken')!, jason = b.rows.find((r) => r.name === 'Jason')!;
  assert.deepEqual([ken().rounds.pm, ken().rounds.avg, ken().scores.pmRounds, jason.scores.pmRounds], [1, 1, 20, 100]);
  const before = ken().total!;
  const p = listProjects().find((x) => x.id === kenP.id)!;
  p.packages[0].revisions![0].causes = ['client'];
  saveProject(p);
  b = view(PD);
  assert.ok(ken().total! > before && ken().scores.pmRounds === 100, `${before} → ${ken().total}`);
});

test('验收:改权重后质量分重算(存一版新的 KPI 规则);合计不是 100 存不了', async () => {
  const { validateKpiRules } = await import('../kpi.ts');
  const p = listProjects().find((x) => x.id === kenP.id)!;
  p.packages[0].revisions![0].causes = ['client', 'pm'];        // 修改轮数 20 分
  p.packages[0].revisions![0].fee = 'confirmed';                 // 回收率 100
  saveProject(p);
  const total = () => view(PD).rows.find((r) => r.name === 'Ken')!.total;
  assert.equal(total(), Math.round((20 * 15 + 100 * 20) / 35));
  const w = { gate: 10, pmRounds: 60, recover: 10, process: 10, sz: 10 };
  assert.equal(validateKpiRules({ ...DEFAULT_KPI_RULES, quality: { ...DEFAULT_QUALITY, weights: { ...w, sz: 20 } } }).ok, false);
  insertKpiRules(JSON.stringify({ ...DEFAULT_KPI_RULES, quality: { ...DEFAULT_QUALITY, weights: w } }), '', '改权重', 'PD');
  assert.equal(total(), Math.round((20 * 60 + 100 * 10) / 70));
  assert.deepEqual(view(PD).q.weights, w);
  insertKpiRules(JSON.stringify(DEFAULT_KPI_RULES), '', '改回去', 'PD');
  assert.equal(total(), Math.round((20 * 15 + 100 * 20) / 35));
});

test('项目结束评分卡:进了「开票 / 收尾」才填;PM 自评只有负责 PM 自己、JM 评分和深圳组长评分只有 PD / BD(含 FW)', () => {
  assert.deepEqual([cardOpen(kenP), cardOpen(kenOpen), closingAt(kenP) === NOW, closingAt(kenOpen)], [true, false, true, 0]);
  const pm = { op: 'card', kind: 'pm', project: kenP.id, s: [4, 3], text: '景观图来得太晚' };
  assert.equal(status(() => run(KEN, { ...pm, project: kenOpen.id })), 400, '还没到收尾');
  assert.deepEqual([JASON, PD, SALLY].map((u) => status(() => run(u, pm))), [403, 403, 403], '自评只有这个项目的负责 PM');
  assert.equal(status(() => run(KEN, { ...pm, s: [4] })), 400);
  assert.equal(status(() => run(KEN, { ...pm, s: [4, 6] })), 400);
  assert.equal(status(() => run(KEN, { ...pm, text: ' ' })), 400, '「最大的问题」要写');
  assert.equal(status(() => run(KEN, pm)), 200);
  const jm = { op: 'card', kind: 'jm', project: kenP.id, s: [4, 3, 5] };
  assert.deepEqual([KEN, SALLY, DYLAN].map((u) => status(() => run(u, jm))), [403, 403, 403]);
  assert.equal(status(() => run(PD, jm)), 200);
  const sz = { op: 'card', kind: 'sz', project: kenP.id, grp: 'model', s: [5, 4, 3] };
  assert.equal(status(() => run(KEN, sz)), 403);
  assert.equal(status(() => run(FW, { ...sz, grp: '没有这个组' })), 400);
  assert.equal(status(() => run(FW, { ...sz, s: [5, 4] })), 400);
  assert.equal(status(() => run(FW, sz)), 200);
  assert.equal(status(() => run(PD, { op: 'card', kind: 'xx', project: kenP.id, s: [1, 1, 1] })), 400);
  assert.equal(status(() => run(PD, { ...jm, project: 'nope' })), 400);
  /* 再填一次 = 改(不多一条) */
  run(KEN, { ...pm, s: [5, 5], text: '改过的' });
  const mine = listCards(d, kenP.id).filter((c) => c.kind === 'pm');
  assert.deepEqual([mine.length, mine[0].s, mine[0].text, mine[0].grp], [1, [5, 5], '改过的', 'Ken']);
});

test('验收:一个项目填了 2 个组的组长评分 → 取平均进质量分', () => {
  const ken = () => view(PD).rows.find((r) => r.name === 'Ken')!;
  assert.deepEqual([ken().sz.avg, ken().sz.cards, ken().scores.sz], [4, 1, 80]);                  // 模型组 5 / 4 / 3
  run(FW, { op: 'card', kind: 'sz', project: kenP.id, grp: 'render', s: [3, 3, 3] });
  assert.deepEqual([ken().sz.avg, ken().sz.cards, ken().scores.sz], [3.5, 2, 70]);                // (4 + 3) ÷ 2
  assert.equal(ken().total, Math.round((20 * 15 + 100 * 20 + 70 * 20) / 55));
  /* 填错组:PD / BD 可以去掉那一条 */
  const wrong = listCards(d, kenP.id).find((c) => c.grp === 'render')!;
  assert.equal(status(() => run(KEN, { op: 'cardRemove', id: wrong.id })), 403);
  assert.equal(status(() => run(PD, { op: 'cardRemove', id: listCards(d, kenP.id).find((c) => c.kind === 'jm')!.id })), 400, 'JM 评分不能删,只能改');
  run(FW, { op: 'cardRemove', id: wrong.id });
  assert.equal(ken().sz.avg, 4);
  run(FW, { op: 'card', kind: 'sz', project: kenP.id, grp: 'render', s: [3, 3, 3] });
});

test('评分卡谁看得到:PD / BD 看 3 种;负责 PM 只拿到自己的自评(JM 评分、深圳组长评分不给);别人 403', () => {
  const pd = projectCards(d, PD, kenP.id);
  assert.deepEqual([pd.open, pd.admin, pd.cards.map((c) => c.kind).sort(), pd.groups.length], [true, true, ['jm', 'pm', 'sz', 'sz'], 5]);
  const ken = projectCards(d, KEN, kenP.id);
  assert.deepEqual([ken.admin, ken.owner, ken.cards.map((c) => c.kind)], [false, true, ['pm']]);
  assert.deepEqual([JASON, SALLY, DYLAN, VERA].map((u) => status(() => projectCards(d, u, kenP.id))), [403, 403, 403, 403]);
  /* 看板里:PM 只有自己的自评;PD 有全部 */
  assert.deepEqual(view(KEN).cards.map((c) => c.kind), ['pm']);
  assert.equal(view(PD).cards.length, 4);
});

test('Sales 每季度对每个 PM 的反馈:只有 Sales 填;3 个问题 + 1 – 5 分;PD / BD 看得到,PM 看不到;不计入质量分', () => {
  const q = view(PD).quarter;
  const fb = { op: 'salesFb', quarter: q, pm: 'Ken', t1: '配合顺畅', t2: '客户表扬过一次', t3: '报价给得及时', score: 4 };
  assert.deepEqual([PD, KEN, DYLAN].map((u) => status(() => run(u, fb))), [403, 403, 403]);
  assert.equal(status(() => run(SALLY, { ...fb, t2: '' })), 400);
  assert.equal(status(() => run(SALLY, { ...fb, score: 0 })), 400);
  assert.equal(status(() => run(SALLY, { ...fb, pm: 'Sally' })), 400);
  assert.equal(status(() => run(SALLY, { ...fb, quarter: '2099-Q1' })), 400);
  const before = view(PD).rows.find((r) => r.name === 'Ken')!.total;
  assert.equal(status(() => run(SALLY, fb)), 200);
  run(SALLY, { ...fb, score: 5 });                                                                 // 再填 = 改
  const pd = view(PD);
  assert.deepEqual(pd.salesFb.map((x) => [x.pm, x.by, x.score, x.t[1]]), [['Ken', 'Sally', 5, '客户表扬过一次']]);
  assert.equal(pd.rows.find((r) => r.name === 'Ken')!.total, before, '不计入质量分');
  assert.equal(view(KEN).salesFb.length, 0);
  assert.equal(status(() => view(SALLY)), 403, 'REQ-090:Sales 进不了看板');
  assert.deepEqual(salesOwnFb(d, SALLY, NOW).mine.map((x) => [x.pm, x.score]), [['Ken', 5]], 'REQ-090:自己填过的从「我的待办」读回来');
});

test('季度评估:系统给建议,结果由 PD / BD 手动选(PM、Sales 403);每月的改进项 PD / BD 记,PM 看得到自己的', () => {
  const pd = view(PD), q = pd.quarter;
  const ken = pd.rows.find((r) => r.name === 'Ken')!;
  assert.ok(ken.total !== null && ken.total < 75 && ken.suggest === 'watch', `质量分 ${ken.total} → 建议「关注」`);
  assert.deepEqual([KEN, SALLY].map((u) => status(() => run(u, { op: 'review', quarter: q, pm: 'Ken', result: 'ok' }))), [403, 403]);
  assert.equal(status(() => run(PD, { op: 'review', quarter: q, pm: 'Ken', result: 'great' })), 400);
  assert.equal(status(() => run(PD, { op: 'review', quarter: q, pm: 'Sally', result: 'ok' })), 400);
  run(PD, { op: 'review', quarter: q, pm: 'Ken', result: 'watch', note: '下季度复看回收率' });
  const r = view(PD).rows.find((x) => x.name === 'Ken')!.review!;
  assert.deepEqual([r.result, r.note, r.suggested, r.by], ['watch', '下季度复看回收率', 'watch', 'PD']);
  assert.equal((view(KEN).rows[0] as { review?: unknown }).review, undefined, '评估结果不给 PM');
  run(PD, { op: 'review', quarter: q, pm: 'Ken', result: '' });
  assert.equal(view(PD).rows.find((x) => x.name === 'Ken')!.review, null);
  /* 月度改进项 */
  const month = TODAY.slice(0, 7);
  assert.equal(status(() => run(KEN, { op: 'monthly', month, pm: 'Ken', item: 'x' })), 403);
  assert.equal(status(() => run(PD, { op: 'monthly', month: '2026-13', pm: 'Ken', item: 'x' })), 400);
  run(PD, { op: 'monthly', month, pm: 'Ken', item: '交代修改时写清角度编号' });
  run(PD, { op: 'monthly', month, pm: 'Jason', item: 'Jason 的改进项' });
  assert.deepEqual(view(KEN).monthly.map((m) => [m.month, m.item]), [[month, '交代修改时写清角度编号']]);
  assert.equal(view(PD).monthly.length, 2);
  assert.equal(status(() => view(SALLY)), 403, 'REQ-090:Sales 进不了看板,改进项自然也拿不到(原来断言的是拿到 0 条)');
});

test('新人期不算质量分;晋级三条件里的能力矩阵用「新人培训 → 晋级条件」那一套', () => {
  setNoviceStart(d, 'Jason', NOW - 10 * DAY);
  assert.deepEqual([...noviceSet(d)], ['Jason']);
  const j = view(PD).rows.find((r) => r.name === 'Jason')!;
  assert.deepEqual([j.novice, j.total, j.scores.pmRounds, j.suggest], [true, null, 100, null]);
  setNoviceStart(d, 'Jason', null);
  /* Ken 是 Coordinator:升 PM 要 3 个业务「可独立」 */
  setPmLevel(d, 'Ken', 'coord');
  const promo = () => view(PD).rows.find((r) => r.name === 'Ken')!.promo;
  assert.deepEqual([promo().matrix, promo().next, promo().need, promo().all], [false, 'pm', 60, false]);
  for (const biz of ['persp', 'anim']) setLevel(d, { user: 'Ken', biz, level: 3, source: 'manual', by: 'PD', at: NOW });
  assert.equal(promo().matrix, false, '2 个可独立还不够');
  setLevel(d, { user: 'Ken', biz: 'model', level: 3, source: 'manual', by: 'PD', at: NOW });
  assert.equal(promo().matrix, true);
  assert.equal(promo().points, false, '积分没有连续 2 个季度到 60');
  assert.equal(view(PD).rows.find((r) => r.name === 'Jason')!.promo.matrix, null, '没设级别:看不了');
});

test('我的待办:PM = 收尾的项目还没填自评;PD / BD = 还没填 JM 评分 / 深圳组长评分;Sales = 上个季度还没填反馈的 PM', () => {
  const types = (u: Parameters<typeof todos070>[1]) => todos070(d, u, NOW).map((x) => `${x.type}:${x.project || x.quarter || ''}`);
  /* Ken 的自评、JM 评分、组长评分都填了;Jason 的项目一张都没填 */
  assert.deepEqual(types(KEN), []);
  assert.deepEqual(types(JASON), [`card.pm:${jasonP.name}`]);
  assert.deepEqual(types(PD), [`card.jm:${jasonP.name}`, `card.sz:${jasonP.name}`]);
  assert.deepEqual(types(FW), types(PD));
  assert.deepEqual([types(DYLAN), types(VERA)], [[], []]);
  run(JASON, { op: 'card', kind: 'pm', project: jasonP.id, s: [3, 3], text: 'x' });
  assert.deepEqual(types(JASON), []);
  /* 上线前就走到收尾的项目不催 */
  d.prepare("UPDATE app_settings SET value = ? WHERE key = 'req070Since'").run(String(NOW + DAY));
  assert.deepEqual(types(PD), []);
  /* Sales:上个季度是上线之后才结束的才催(这里把上线时间改到上个季度里) */
  assert.deepEqual(types(SALLY), []);
  const prevEnd = new Date(`${QTR.from}T12:00:00`).getTime() - DAY;
  d.prepare("UPDATE app_settings SET value = ? WHERE key = 'req070Since'").run(String(prevEnd - 20 * DAY));
  const t = todos070(d, SALLY, NOW);
  assert.deepEqual([t.length, t[0].type, t[0].n, t[0].names], [1, 'salesFb', 2, ['Ken', 'Jason']]);
  run(SALLY, { op: 'salesFb', quarter: t[0].quarter, pm: 'Ken', t1: 'a', t2: 'b', t3: 'c', score: 3 });
  assert.deepEqual(todos070(d, SALLY, NOW)[0].names, ['Jason']);
  d.prepare("UPDATE app_settings SET value = ? WHERE key = 'req070Since'").run(String(NOW));
});

test('存取:阶段开始 / 做完的时间、E1 / E4 / E5 的勾选存进项目、读出来还在;团队培训规划顶部的两个数', () => {
  const p = listProjects().find((x) => x.id === kenOpen.id)!;
  const row = p.packages[0].schedule.find((r) => !r.kind)!;
  row.status = 'done'; row.startAt = NOW - DAY; row.doneAt = NOW;
  p.packages[0].e4 = { at: NOW, by: 'Ken' };
  p.packages[0].revisions = [{ id: 'rx', v: 2, src: 'client', date: TODAY, note: 'x', by: 'Ken', at: NOW, status: 'delivered', outAt: NOW, errors: 0, causes: ['client'], e5: { at: NOW, by: 'Ken' } } as Revision];
  p.meetings = [{ id: 'mx', kind: 'M1', pkgs: [p.packages[0].id!], ticks: [], own: [], e1: { at: NOW, by: 'Ken' } }];
  saveProject(p);
  const back = listProjects().find((x) => x.id === kenOpen.id)!;
  const r2 = back.packages[0].schedule.find((r) => r.id === row.id)!;
  assert.deepEqual([r2.startAt, r2.doneAt, back.packages[0].e4?.by, back.packages[0].revisions![0].e5?.by, (back.meetings![0] as { e1?: { by: string } }).e1?.by], [NOW - DAY, NOW, 'Ken', 'Ken', 'Ken']);
  const q = view(PD).quarter;
  const m = teamMetrics070(d, q, NOW);
  assert.equal(m.firstPass, 100, '本季度出图 1 次,0 处错误');
  assert.ok(m.quality !== null && m.quality > 0);
  assert.deepEqual(teamMetrics070(d, 'bad', NOW), { firstPass: null, quality: null });
});

test('用户改名:自评是谁填的、Sales 的反馈、月度改进项里的名字跟着改', () => {
  d.prepare("UPDATE users SET name = 'Ken Tan' WHERE name = 'Ken'").run();
  const ps = listProjects().filter((p) => (p.owners || []).includes('Ken'));
  for (const p of ps) { p.owners = ['Ken Tan']; saveProject(p); }
  rename070(d, 'Ken', 'Ken Tan');
  const me = { name: 'Ken Tan', role: 'pm' as const };
  const v = view(me);
  assert.deepEqual([v.rows.map((r) => r.name), v.cards.map((c) => c.grp), v.monthly.length], [['Ken Tan'], ['Ken Tan'], 1]);
  assert.ok(view(PD).salesFb.every((x) => x.pm !== 'Ken'));
  assert.equal(status(() => run(me, { op: 'card', kind: 'pm', project: kenP.id, s: [4, 4], text: '改名后还能改自己的自评' })), 200);
  assert.equal(listCards(d, kenP.id).filter((c) => c.kind === 'pm').length, 1);
});
