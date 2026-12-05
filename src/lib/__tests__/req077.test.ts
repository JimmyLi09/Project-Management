/* REQ-077 · 每个业务标「深圳 / 第三方」制作方;第三方不算进深圳的数。
   验收(文档 §3)逐条:出厂默认表(22 种业务:6 种深圳、16 种第三方);新建项目 CGI + 宣传册 → 深圳 / 第三方,改默认表后已有的不变、新建的按新表;
   改制作方:PD / BD、Sales、负责 PM、后备 PM 能改(JM 1205),别的 PM、Finance、成员、只读 403,日志有记录;
   CGI(深圳)+ 宣传册(第三方)各出图一次各 2 处错误 → 内部查出错误数和制作一次通过率只算 CGI;改回深圳后重算;
   全部第三方的项目不需要深圳组长评分、质量分不因此扣分;上线补标(先备份、写报告、只补一次、别的不动);中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-077-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const M = await import('../maker077.ts');
const { FACTORY_MAKER, SZ_BY_DEFAULT, MAKER_LABEL, validateMakerRules, makerOf, isThird, allThird, stampMakers, makerText, canSetMaker } = M;
const { SVC } = await import('../templates.ts');
const { monthStats } = await import('../revRounds.ts');
const { quarterMetrics } = await import('../teamTrain.ts');
const { computeQuality, firstPass } = await import('../quality.ts');
const { DEFAULT_QUALITY } = await import('../qualityRules.ts');
const { DEFAULT_MEETING_RULES } = await import('../meetings.ts');
const { DEFAULT_REV_RULES } = await import('../revisions.ts');
const { applyAction } = await import('../../server/actions.ts');
const { ACTION_MODULE } = await import('../permTable.ts');
const { LOG_MSG, logText } = await import('../logmsg.ts');
const DB = await import('../../server/db.ts');
const { getDb, insertProject, saveProject, getProject } = DB;
const S = await import('../../server/maker077.ts');
const { migrateMaker077, saveMakerRules, getMakerRules, MIG_077 } = S;
type Project = import('../types.ts').Project;
type Revision = import('../revisions.ts').Revision;

const PD = { name: 'PD', role: 'director' as const };
const BD = { name: 'BD', role: 'bd' as const };
const KEN = { name: 'Ken', role: 'pm' as const };       // 负责 PM
const AMY = { name: 'Amy', role: 'pm' as const };       // 后备 PM
const JASON = { name: 'Jason', role: 'pm' as const };   // 另一个 PM(owners 里第二个)
const CANDY = { name: 'Candy', role: 'sales' as const };
const FIONA = { name: 'Fiona', role: 'finance' as const };
const MEMBER = { name: 'Mo', role: 'member' as const };
const VIEWER = { name: 'Vi', role: 'viewer' as const };
const CJK = /[㐀-鿿]/;
const err = (n: string) => (e: Error) => e.constructor.name === n;
const at = (day: string, h = 10) => new Date(`${day}T${String(h).padStart(2, '0')}:00:00`).getTime();
const actx = { warns: [] as string[], rev: DEFAULT_REV_RULES, meet: { rules: DEFAULT_MEETING_RULES, since: 0 } };
let seq = 0;
const mk = (services: string[], o: Partial<Project> = {}) => Object.assign(newProject({ name: `M${++seq}`, client: 'C', services, start: '2026-11-02', owners: ['Ken', 'Jason'] } as never) as Project, { backupPm: 'Amy' }, o);
let rid = 0;
function delivered(p: Project, pi: number, day: string, errors: number) {
  const r = { id: `r${++rid}`, v: 2, src: 'client', note: 'x', by: 'Ken', at: at(day), status: 'delivered', causes: ['client'], date: day, outAt: at(day, 15), errors } as unknown as Revision;
  p.packages[pi].revisions = [...(p.packages[pi].revisions || []), r];
}

test('REQ-077 §2.2 · 出厂默认表:22 种业务一种一行;CGI、动画、沙盘、单元模型、3D VR/720、Sales Kit 深圳,其余 16 种第三方', () => {
  assert.deepEqual(Object.keys(FACTORY_MAKER).sort(), Object.keys(SVC).sort());
  assert.equal(Object.keys(SVC).length, 22);
  assert.deepEqual(Object.keys(FACTORY_MAKER).filter((k) => FACTORY_MAKER[k] === 'sz').sort(), [...SZ_BY_DEFAULT].sort());
  assert.deepEqual(Object.keys(FACTORY_MAKER).filter((k) => FACTORY_MAKER[k] === 'third').sort(),
    ['av', 'brochure', 'drone', 'elv', 'interior', 'led', 'lightbox', 'matterport', 'maxhub', 'others', 'projector', 'pv', 'renovation', 'tv', 'video', 'website']);
  /* 校验:没写的按出厂值、不认识的业务忽略、值只能是 sz / third */
  assert.deepEqual(validateMakerRules({ brochure: 'sz', nope: 'third' }), { ok: true, rules: { ...FACTORY_MAKER, brochure: 'sz' } });
  assert.equal(validateMakerRules({ cgi: 'shenzhen' }).ok, false);
  assert.equal(validateMakerRules([]).ok, false);
  /* 没存过制作方的业务(上线前的老数据、还没存过的)按出厂值看 */
  assert.equal(makerOf({ svc: 'cgi' }), 'sz');
  assert.equal(makerOf({ svc: 'led' }), 'third');
  assert.equal(makerOf({ svc: 'led', maker: 'sz' }), 'sz');
});

test('REQ-077 验收 · 新建 CGI + 宣传册 → 深圳 / 第三方;改默认表后这个项目不变,新建的、新加的业务按新表', () => {
  const d = getDb();
  saveMakerRules(d, FACTORY_MAKER);
  const a = mk(['cgi', 'brochure']);
  insertProject(a);
  assert.deepEqual(getProject(a.id)!.packages.map((pk) => [pk.svc, pk.maker]), [['cgi', 'sz'], ['brochure', 'third']]);
  /* PD 把宣传册改成默认深圳 */
  saveMakerRules(d, { ...FACTORY_MAKER, brochure: 'sz' });
  assert.equal(getMakerRules(d).brochure, 'sz');
  const a2 = getProject(a.id)!;
  saveProject(a2);
  assert.equal(getProject(a.id)!.packages[1].maker, 'third');      // 已有的业务不变
  const b = mk(['cgi', 'brochure']);
  insertProject(b);
  assert.equal(getProject(b.id)!.packages[1].maker, 'sz');          // 新建的按新表
  /* 已有项目再加一份宣传册(加业务)→ 按新表 */
  applyAction(PD as never, a2, { type: 'addServicePackage', svc: 'brochure', asNew: true } as never, actx as never);
  saveProject(a2);
  assert.deepEqual(getProject(a.id)!.packages.map((pk) => pk.maker), ['sz', 'third', 'sz']);
  saveMakerRules(d, FACTORY_MAKER);
  /* 纯函数:只补没有的 */
  const c = mk(['cgi', 'led']);
  c.packages[0].maker = 'third';
  assert.equal(stampMakers(c, FACTORY_MAKER), 1);
  assert.deepEqual(c.packages.map((pk) => pk.maker), ['third', 'third']);
});

test('REQ-077 验收 · 改制作方:PD / BD、Sales、负责 PM、后备 PM 能改并填公司名;别的 PM、Finance、成员、只读 403;日志有记录(中英)', () => {
  for (const u of [PD, BD, CANDY, KEN, AMY]) {
    const p = mk(['cgi', 'brochure']);
    assert.ok(canSetMaker(u as never, p), u.name);
    applyAction(u as never, p, { type: 'setMaker', pkg: 1, maker: 'third', name: '  Pixel   Print Pte Ltd ' } as never, actx as never);
    applyAction(u as never, p, { type: 'setMaker', pkg: 0, maker: 'third', name: 'Studio X' } as never, actx as never);
    assert.deepEqual([p.packages[0].maker, p.packages[0].makerName, p.packages[1].makerName], ['third', 'Studio X', 'Pixel Print Pte Ltd'], u.name);
    const lg = p.log[0];
    assert.equal(lg.k, 'pkg.maker');
    assert.equal(logText(lg, 'zh'), 'CGI 静帧 制作方:深圳 → 第三方 · Studio X');
    assert.equal(logText(lg, 'en'), 'CGI made by: Shenzhen → third party · Studio X');
    applyAction(u as never, p, { type: 'setMaker', pkg: 0, maker: 'sz', name: 'ignored' } as never, actx as never);
    assert.equal(p.packages[0].maker, 'sz');
    assert.equal(p.packages[0].makerName, undefined);                // 改回深圳,公司名清掉
    assert.equal(logText(p.log[0], 'zh'), 'CGI 静帧 制作方:第三方 · Studio X → 深圳');
  }
  for (const u of [JASON, FIONA, MEMBER, VIEWER]) {
    const p = mk(['cgi', 'brochure']);
    assert.equal(canSetMaker(u as never, p), false, u.name);
    assert.throws(() => applyAction(u as never, p, { type: 'setMaker', pkg: 1, maker: 'sz' } as never, actx as never), err('PermissionError'), u.name);
    assert.equal(p.packages[1].maker, undefined);
  }
  const p = mk(['cgi']);
  assert.throws(() => applyAction(PD as never, p, { type: 'setMaker', pkg: 0, maker: 'x' } as never, actx as never), err('ValidationError'));
  assert.throws(() => applyAction(PD as never, p, { type: 'setMaker', pkg: 5, maker: 'sz' } as never, actx as never), err('ValidationError'));
  applyAction(PD as never, p, { type: 'setMaker', pkg: 0, maker: 'third', name: 'x'.repeat(80) } as never, actx as never);
  assert.equal(p.packages[0].makerName!.length, 60);
  /* REQ-057:进了开票 / 收尾,PM 只读;Sales、PD 照旧能改 */
  const closed = mk(['cgi']);
  closed.invoiceClose = { ...(closed.invoiceClose as object), invoiceStatus: 'issued' } as never;
  assert.equal(canSetMaker(KEN as never, closed), false);
  assert.equal(canSetMaker(CANDY as never, closed), true);
  /* 已关闭的售前记录谁都只读 */
  const lost = mk(['cgi'], { approach: { status: 'lost', source: 'av', createdAt: 1 } as never });
  assert.equal(canSetMaker(PD as never, lost), false);
  /* 权限表:归「项目档案 / Job Record」 */
  assert.equal(ACTION_MODULE.setMaker, 'record');
});

test('REQ-077 验收 · CGI(深圳)+ 宣传册(第三方)各出图一次、各查出 2 处错误 → 内部查出错误数、制作一次通过率只算 CGI;改回深圳后重算', () => {
  const p = mk(['cgi', 'brochure']);
  stampMakers(p, FACTORY_MAKER);
  delivered(p, 0, '2026-12-03', 2);
  delivered(p, 1, '2026-12-04', 2);
  const clean = mk(['cgi']);
  stampMakers(clean, FACTORY_MAKER);
  delivered(clean, 0, '2026-12-04', 0);
  /* 总览「内部查出错误数」(按月) */
  let m = monthStats([p, clean], '2026-12');
  assert.deepEqual([m.outs, m.errors, m.avgErrors], [2, 2, 1]);
  /* 团队培训规划深圳顶部(按季度) */
  assert.equal(quarterMetrics([p, clean], '2026-Q4').errors, 1);
  /* 制作一次通过率 */
  let fp = firstPass([p, clean], '2026-12-01', '2026-12-31');
  assert.deepEqual([fp.outs, fp.clean, fp.pct], [2, 1, 50]);
  /* 宣传册改回深圳 → 跟着重算 */
  applyAction(PD as never, p, { type: 'setMaker', pkg: 1, maker: 'sz' } as never, actx as never);
  m = monthStats([p, clean], '2026-12');
  assert.deepEqual([m.outs, m.errors], [3, 4]);
  assert.equal(quarterMetrics([p, clean], '2026-Q4').errors, 1.3);
  fp = firstPass([p, clean], '2026-12-01', '2026-12-31');
  assert.deepEqual([fp.outs, fp.clean], [3, 1]);
  /* 不变的:「PM 交代有误」照旧全算(第三方的也算) */
  const q = mk(['brochure']);
  stampMakers(q, FACTORY_MAKER);
  q.packages[0].revisions = [{ id: 'pmr', v: 2, src: 'internal', note: 'x', by: 'Ken', at: at('2026-12-02'), status: 'collecting', causes: ['pm'], date: '2026-12-02' } as unknown as Revision];
  assert.equal(quarterMetrics([q], '2026-Q4').pmErr, 1);
});

test('REQ-077 验收 · 全部第三方的项目:深圳组长评分不计入,这一项的权重分给其余几项,PM 的质量分不因为缺这一项被扣', () => {
  const mkClosed = (services: string[]) => { const p = mk(services, { owners: ['Ken'] }); stampMakers(p, FACTORY_MAKER); p.created = at('2026-10-01'); return p; };
  const led = mkClosed(['led']);
  const cgi = mkClosed(['cgi']);
  assert.ok(allThird(led) && !allThird(cgi) && isThird(led.packages[0]));
  const ctx = { meetingRules: DEFAULT_MEETING_RULES, since064: 0, since070: '2026-11-15', rev: DEFAULT_REV_RULES, q: DEFAULT_QUALITY, today: '2026-12-31' };
  const run = (projects: Project[], cards: { project: string; grp: string; s: number[]; at: number }[]) =>
    computeQuality({ projects, users: [KEN], period: { from: '2026-10-01', to: '2026-12-31' }, cards, novice: new Set(), ...ctx })[0];
  /* 全部第三方的项目上就算填过组长评分(1 分),也不计入 */
  const low = [{ project: led.id, grp: 'render', s: [1, 1, 1], at: at('2026-12-10') }];
  const r1 = run([led], low);
  assert.equal(r1.scores.sz, null);
  assert.equal(r1.parts.find((x) => x.key === 'sz')!.used, 0);
  const r0 = run([led], []);
  assert.equal(r1.total, r0.total);                                  // 和没填一样,没被扣
  /* 有深圳业务的项目照算 */
  const r2 = run([cgi], [{ project: cgi.id, grp: 'render', s: [4, 4, 4], at: at('2026-12-10') }]);
  assert.equal(r2.scores.sz, 80);
  /* 改成深圳后跟着计入 */
  applyAction(PD as never, led, { type: 'setMaker', pkg: 0, maker: 'sz' } as never, actx as never);
  assert.equal(run([led], low).scores.sz, 20);
});

test('REQ-077 §2.5 · 上线补标:先整库备份、写报告;按出厂表补(不填公司名);只补一次;项目别的内容、updated_at、version 不动', () => {
  const ddir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-077m-'));
  const d = new Database(path.join(ddir, 'audax.db'));
  d.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER, updated_at INTEGER, version INTEGER);
    CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '')`);
  const old = (id: string, services: string[], extra: object = {}) => {
    const o = { name: `旧项目 ${id}`, serial: `S-${id}`, packages: services.map((svc) => ({ svc, schedule: [], status: 'active' })), update: { done: '原样' }, ...extra };
    d.prepare('INSERT INTO projects VALUES (?, ?, 1, 111, 7)').run(id, JSON.stringify(o));
    return JSON.stringify(o);
  };
  old('a', ['cgi', 'brochure', 'led']);
  old('b', ['ani'], { archived: true });
  old('c', ['website'], { approach: { status: 'open' } });
  const already = JSON.stringify({ name: 'x', packages: [{ svc: 'cgi', maker: 'third', makerName: 'Keep Ltd' }] });
  d.prepare('INSERT INTO projects VALUES (?, ?, 1, 222, 3)').run('d', already);
  saveMakerRules(d, { ...FACTORY_MAKER, cgi: 'third' });   // 就算上线前有人存了默认表,补标也按出厂表
  const r = migrateMaker077(d, ddir, at('2026-12-05'))!;
  assert.deepEqual([r.projects, r.pkgs, r.third], [3, 5, 3]);
  const get = (id: string) => d.prepare('SELECT data, updated_at, version FROM projects WHERE id = ?').get(id) as { data: string; updated_at: number; version: number };
  const a = JSON.parse(get('a').data);
  assert.deepEqual(a.packages.map((pk: { maker: string }) => pk.maker), ['sz', 'third', 'third']);
  assert.ok(a.packages.every((pk: object) => !('makerName' in pk)));
  assert.deepEqual(a.update, { done: '原样' });
  assert.deepEqual([get('a').updated_at, get('a').version], [111, 7]);
  assert.equal(JSON.parse(get('b').data).packages[0].maker, 'sz');
  assert.equal(JSON.parse(get('c').data).packages[0].maker, 'third');
  assert.equal(get('d').data, already);                                 // 已经有制作方的不动
  /* 先整库备份(备份里是补标前的样子),报告里有每个项目每个业务、合计 */
  assert.ok(fs.existsSync(r.backup) && /pre-req077-/.test(r.backup));
  const bk = new Database(r.backup, { readonly: true });
  assert.ok(!JSON.parse((bk.prepare("SELECT data FROM projects WHERE id = 'a'").get() as { data: string }).data).packages[0].maker);
  bk.close();
  const rep = fs.readFileSync(r.report, 'utf8');
  assert.match(path.basename(r.report), /^077-maker-\d{8}-\d{6}\.md$/);
  assert.match(rep, /共 3 个项目、5 个业务;标成「深圳」2 个,「第三方」3 个/);
  assert.match(rep, /旧项目 a \| S-a \| CGI 静帧 → 深圳、宣传册 → 第三方、LED → 第三方/);
  /* 只补一次 */
  assert.ok(d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_077));
  assert.equal(migrateMaker077(d, ddir, at('2026-12-06')), null);
  d.close();
});

test('REQ-077 · 新文案中英两套', () => {
  assert.ok(CJK.test(MAKER_LABEL.sz[0]) && !CJK.test(MAKER_LABEL.sz[1]) && CJK.test(MAKER_LABEL.third[0]) && !CJK.test(MAKER_LABEL.third[1]));
  assert.equal(makerText({ svc: 'led', maker: 'third', makerName: 'Pixel' }, 'zh'), '第三方 · Pixel');
  assert.equal(makerText({ svc: 'led', maker: 'third', makerName: 'Pixel' }, 'en'), 'Third party · Pixel');
  assert.equal(makerText({ svc: 'cgi', maker: 'sz' }, 'en'), 'Shenzhen');
  for (const k of ['pkg.maker', 'maker.rules']) assert.ok(LOG_MSG[k] && CJK.test(LOG_MSG[k][0]) && !CJK.test(LOG_MSG[k][1]), k);
  const v = validateMakerRules({ cgi: 'bad' });
  assert.ok(!v.ok && / \/ /.test(v.error));
});
