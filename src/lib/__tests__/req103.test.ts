/* REQ-103 · 信息清单改成表格。
   验收(文档 §3)里页面上的那些(一屏 12 行、Enter / Tab / Esc、行色、缩略图、确认框、手机)在端到端里测;
   这里测规则和接口:
   ① 表的行:一项一行、编号连续、分格的项 3.1 / 3.2、分组的几项 / 已确认 / 百分比;
   ③ 行色:未收到且过期 → 浅红;需修订 → 浅橙;
   ④ 填 Latest Info 自动变已收到(原有规则没变);
   ⑤ Latest Info 的图片:另一个字段,不动参考图、不改状态;删得掉;分格的项在格里;
   ⑥ 从 Excel 粘贴:解析、几行几栏、超出的新加行、取消 = 不调用接口;
   ⑦ 状态认不出的那一格不改、数得出来;日期认常见写法;
   ⑧ 多显示哪几栏记在账号上;
   ⑩ 没有修改权限的账号:贴图、粘贴 403;
   ⑪ 升级不动项目数据;回退脚本默认留着图片;
   ⑫ 粘贴 = 逐格手填(资料逾期、同步到别的业务和手填一样)。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-103-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, insertProject, getProject } = await import('../../server/db.ts');
const { applyAction, PermissionError, ValidationError } = await import('../../server/actions.ts');
const S = await import('../../server/grid103.ts');
const G = await import('../grid103.ts');
const { freshChecklist } = await import('../../server/fragments.ts');
const { migrate, newProject } = await import('../project.ts');
const { getBuiltinTemplate } = await import('../templates.ts');
const { ACTION_MODULE } = await import('../permTable.ts');
const { clGroups, clStats } = await import('../sharedChecklist.ts');
const { logText } = await import('../logmsg.ts');
const { clGroupHidden } = await import('../interior.ts');
type Project = import('../types.ts').Project;
type ChecklistItem = import('../types.ts').ChecklistItem;

const d = getDb();
const PD = { name: 'PD', role: 'director' } as never;
const KEN = { name: 'Ken', role: 'pm' } as never;        // 负责 PM
const CANDY = { name: 'Candy', role: 'sales' } as never; // 清单只读
const FIN = { name: 'Fiona', role: 'finance' } as never;
const VIEW = { name: 'Vee', role: 'viewer' } as never;
const CJK = /[㐀-鿿]/;
const act = (u: unknown, p: Project, a: unknown) => applyAction(u as never, p, a as never, { tplForSvc: getBuiltinTemplate });
let seq = 0;
const mk = (services: string[], name = `T${++seq}`) => migrate(newProject({ name, client: 'C', services, start: '2026-12-07', owners: ['Ken'] } as never));
const items = (p: Project) => clGroups(p).flatMap((g) => g.items);
const TODAY = new Date(2026, 11, 31);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const iso = (dt: Date) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
const bilingual = (s: string) => { const [zh, en] = s.split(' / '); assert.ok(CJK.test(zh) && en && !CJK.test(en), s); };
const denied = (e: Error) => e instanceof PermissionError;

test('多显示哪几栏:只认 owner / ref 两个开关,别的一律当没开', () => {
  assert.deepEqual(G.cleanCols103(null), { owner: false, ref: false });
  assert.deepEqual(G.cleanCols103({ owner: true, ref: 'yes', x: 1 }), { owner: true, ref: false });
  assert.deepEqual(G.cleanCols103({ owner: true, ref: true }), { owner: true, ref: true });
  assert.deepEqual(G.pasteCols103({ owner: false, ref: true }), ['desc', 'status', 'info', 'date', 'note']);
  assert.deepEqual(G.pasteCols103({ owner: true, ref: false }), ['desc', 'status', 'info', 'date', 'note', 'owner']);
});

test('③ 行的颜色:未收到且过了约定日期 → late;需修订 → rev;其他不上色', () => {
  assert.equal(G.tone103({ status: 'pending', date: '2026-12-30' }, TODAY), 'late');
  assert.equal(G.tone103({ status: 'pending', date: '2026-12-31' }, TODAY), '');      // 今天到期不算过期
  assert.equal(G.tone103({ status: 'pending', date: '' }, TODAY), '');
  assert.equal(G.tone103({ status: 'received', date: '2026-12-01' }, TODAY), '');     // 已收到不算逾期(REQ-003)
  assert.equal(G.tone103({ status: 'revision', date: '' }, TODAY), 'rev');
  assert.equal(G.tone103({ status: 'confirmed', date: '2026-01-01' }, TODAY), '');
  assert.equal(G.STATUS103.length, 6);
});

test('① 表的行:编号整张清单连续;分组行的几项 / 已确认 / 百分比和原来的算法一样', () => {
  const p = mk(['cgi']);
  const groups = G.gridGroups103(p, 'all', TODAY);
  const rows = groups.flatMap((g) => g.rows);
  /* 「不包含室内部分」时室内资料那一组不出(REQ-058),别的一项不少 */
  const shown = clGroups(p).filter((g) => !clGroupHidden(p, g)).flatMap((g) => g.items);
  assert.ok(shown.length >= 12 && shown.length < items(p).length);
  assert.deepEqual(rows.map((r) => r.it.id), shown.map((it) => it.id));
  assert.deepEqual(rows.map((r) => r.no), rows.map((_, i) => String(i + 1)));
  assert.ok(rows.every((r) => r.first && !r.cell));
  const st = clStats(p, 'all', TODAY);
  assert.equal(groups.reduce((n, g) => n + g.n, 0), st.total);
  /* 确认两项、一项不适用 → 那一组的数跟着变 */
  const g0 = groups[0];
  act(PD, p, { type: 'setClStatus', item: g0.rows[0].it.id, value: 'confirmed' });
  act(PD, p, { type: 'setClStatus', item: g0.rows[1].it.id, value: 'na' });
  const g0b = G.gridGroups103(p, 'all', TODAY)[0];
  assert.equal(g0b.n, g0.n - 1);
  assert.equal(g0b.conf, 1);
  assert.equal(g0b.pct, Math.round((1 / (g0.n - 1)) * 100));
  assert.equal(G.groupLine103(g0b.g, g0b, 'zh'), `${[g0b.g.group, g0b.g.groupEn].join(' ')} · ${g0b.n} 项 · 已确认 1 · ${g0b.pct}%`);
  assert.ok(!CJK.test(G.groupLine103({ group: '建筑资料', groupEn: 'From Architect' }, { n: 1, conf: 0, pct: 0 }, 'en')));
  const cnt = G.statusCounts103(G.gridGroups103(p, 'all', TODAY));
  assert.equal(cnt.total, rows.length);
  assert.equal(cnt.by.confirmed, 1);
  assert.equal(cnt.by.na, 1);
});

test('① 分格的项:每格一行,编号 3.1 / 3.2;名字只在第一行;在某个业务标签下只出那个业务的格', () => {
  const p = mk(['cgi', 'ani']);
  const shared = items(p).find((it) => (it.svcs || []).length > 1)!;
  act(PD, p, { type: 'setClMode', item: shared.id, mode: 'sep' });
  const rows = G.gridGroups103(p, 'all', TODAY).flatMap((g) => g.rows);
  const mine = rows.filter((r) => r.it.id === shared.id);
  assert.equal(mine.length, 2);
  const n = mine[0].no.split('.')[0];
  assert.deepEqual(mine.map((r) => r.no), [`${n}.1`, `${n}.2`]);
  assert.deepEqual(mine.map((r) => r.first), [true, false]);
  assert.deepEqual(mine.map((r) => r.cell), ['cgi', 'ani']);
  assert.deepEqual(mine.map((r) => G.rowSvc103(p, r)), ['cgi', 'ani']);
  /* 下一项的编号接着往下(不因为分格跳号) */
  const next = rows[rows.indexOf(mine[1]) + 1];
  if (next) assert.equal(next.no.split('.')[0], String(Number(n) + 1));
  /* 动画标签:只有动画那一格,编号不带小数 */
  const ani = G.gridGroups103(p, 'ani', TODAY).flatMap((g) => g.rows).filter((r) => r.it.id === shared.id);
  assert.equal(ani.length, 1);
  assert.equal(ani[0].cell, 'ani');
  assert.ok(!ani[0].no.includes('.'));
});

test('⑥ Excel 复制出来的文字:Tab 分栏、换行分行;带引号的格(里面有换行 / Tab / 引号)算一格', () => {
  assert.deepEqual(G.parseTsv103('a\tb\tc\r\nd\te\tf\r\n'), [['a', 'b', 'c'], ['d', 'e', 'f']]);
  assert.deepEqual(G.parseTsv103('a\tb\nc'), [['a', 'b'], ['c', '']]);                       // 短的行补齐
  assert.deepEqual(G.parseTsv103('x\t"第一行\n第二行"\ty\n'), [['x', '第一行\n第二行', 'y']]);
  assert.deepEqual(G.parseTsv103('"他说 ""好"""\t1'), [['他说 "好"', '1']]);
  assert.deepEqual(G.parseTsv103('"abc" def\t1'), [['"abc" def', '1']]);                     // 不是整格包住的引号 = 普通文字
  assert.deepEqual(G.parseTsv103('只有一格'), [['只有一格']]);
  assert.deepEqual(G.parseTsv103('a\t\tc\n\t\t\n'), [['a', '', 'c']]);                        // 末尾的空行不算
  assert.deepEqual(G.parseTsv103(''), []);
});

test('⑦ 状态栏认中文、英文的状态名(大小写、空格不管);认不出 = null', () => {
  const ok: [string, string][] = [
    ['未收到', 'pending'], ['Pending', 'pending'], [' PENDING ', 'pending'],
    ['已收到', 'received'], ['Received', 'received'],
    ['已确认', 'confirmed'], ['Approved', 'confirmed'], ['confirmed', 'confirmed'],
    ['需修订', 'revision'], ['Revision', 'revision'],
    ['不适用', 'na'], ['N/A', 'na'], ['不适用 N/A', 'na'],
    ['退回', 'rejected'], ['Rejected', 'rejected'],
  ];
  for (const [t, k] of ok) assert.equal(G.status103(t), k, t);
  for (const t of ['', '   ', '差不多了', 'OK', '50%']) assert.equal(G.status103(t), null, t);
  /* 平台自己导出的 6 个名字都认得回来 */
  for (const s of G.STATUS103) { assert.equal(G.status103(s.zh), s.k); assert.equal(G.status103(s.en), s.k); }
});

test('⑦ 日期栏认常见写法;不是日期 = null', () => {
  const ok: [string, string][] = [
    ['2026-12-24', '2026-12-24'], ['2026/12/4', '2026-12-04'], ['2026.1.5', '2026-01-05'],
    ['2026年12月24日', '2026-12-24'], ['12月24日', '2026-12-24'],
    ['24-Dec-2026', '2026-12-24'], ['24 Dec 2026', '2026-12-24'], ['24-Dec-26', '2026-12-24'], ['24 December', '2026-12-24'],
    ['Dec 24, 2026', '2026-12-24'], ['December 24 2026', '2026-12-24'],
    ['24/12/2026', '2026-12-24'], ['12/24/2026', '2026-12-24'], ['3/4/2026', '2026-04-03'], ['24.12.26', '2026-12-24'], ['24/12', '2026-12-24'],
    ['2026-12-24 10:30', '2026-12-24'],
  ];
  for (const [t, v] of ok) assert.equal(G.date103(t, TODAY), v, t);
  for (const t of ['', '下周', '30/02/2026', '2026-13-01', '13/13/2026', 'abc', '24']) assert.equal(G.date103(t, TODAY), null, t);
});

test('⑥ 粘贴的计划:3 行 × 4 栏从 Description 起,对应填;超出现有行的新加;空白的格不动原来的内容', () => {
  const rows = [{ item: 'a', first: true }, { item: 'b', first: true }];
  const cols = G.pasteCols103({ owner: false, ref: false });
  const matrix = G.parseTsv103('总平面\t已收到\tSite plan rev B\t24/12/2026\nCAD\tApproved\t\t\n新的一项\t未收到\t等回复\t2026-12-30\n');
  const plan = G.planPaste103({ rows, col: 'desc', descField: 'zh', cols, matrix, today: TODAY });
  assert.equal(plan.nRows, 3);
  assert.equal(plan.nCols, 4);
  assert.deepEqual(plan.edits, [
    { item: 'a', field: 'zh', value: '总平面' }, { item: 'a', field: 'status', value: 'received' },
    { item: 'a', field: 'received', value: 'Site plan rev B' }, { item: 'a', field: 'date', value: '2026-12-24' },
    { item: 'b', field: 'zh', value: 'CAD' }, { item: 'b', field: 'status', value: 'confirmed' },
  ]);
  assert.deepEqual(plan.adds, [{ zh: '新的一项', en: '', status: 'pending', received: '等回复', date: '2026-12-30' }]);
  assert.equal(plan.blank, 2);
  assert.equal(plan.badStatus + plan.badDate, 0);
  assert.equal(G.pasteCells103(plan), 7);
  /* 点在英文名那一格:往下各行填的都是英文名;新加的行中英文都是这段字(中文界面不会是空的) */
  const en = G.planPaste103({ rows: [], col: 'desc', descField: 'en', cols, matrix: [['Key plan']] });
  assert.deepEqual(en.adds, [{ zh: 'Key plan', en: 'Key plan' }]);
  /* 从 Status 那一栏起贴 2 栏:填 Status、Latest Info;贴得比右边剩下的栏多,多出来的不要 */
  const st = G.planPaste103({ rows, col: 'status', descField: 'zh', cols, matrix: [['已确认', 'ok']] });
  assert.deepEqual(st.edits, [{ item: 'a', field: 'status', value: 'confirmed' }, { item: 'a', field: 'received', value: 'ok' }]);
  const wide = G.planPaste103({ rows, col: 'date', descField: 'zh', cols, matrix: [['2026-12-01', '备注', '多出来的', '更多']] });
  assert.equal(wide.nCols, 2);
  assert.deepEqual(wide.edits.map((e) => e.field), ['date', 'remark']);
  /* 负责人那一栏打开了才是可以贴的最后一栏 */
  const own = G.planPaste103({ rows, col: 'note', descField: 'zh', cols: G.pasteCols103({ owner: true, ref: false }), matrix: [['跟进', 'Ken']] });
  assert.deepEqual(own.edits.map((e) => [e.field, e.value]), [['remark', '跟进'], ['owner', 'Ken']]);
  /* 整行都是空的超出行不新加 */
  const empty = G.planPaste103({ rows: [], col: 'desc', descField: 'zh', cols, matrix: [['', ''], ['x', '']] });
  assert.deepEqual(empty.adds, [{ zh: 'x', en: '' }]);
});

test('⑦ 粘贴:状态认不出的那一格不改、数得出来;日期认不出的也一样;分格项第二行起不改名字;备注保留换行', () => {
  const rows = [{ item: 'a', cell: 'cgi', first: true }, { item: 'a', cell: 'ani', first: false }];
  const cols = G.pasteCols103({ owner: false, ref: false });
  const plan = G.planPaste103({ rows, col: 'desc', descField: 'zh', cols, today: TODAY,
    matrix: [['名字一', '差不多了', '内容', '下周', '第一行\n第二行'], ['名字二', 'Received', '', '2026-12-24', '']] });
  assert.equal(plan.badStatus, 1);
  assert.equal(plan.badDate, 1);
  assert.deepEqual(plan.edits, [
    { item: 'a', cell: 'cgi', field: 'zh', value: '名字一' },
    { item: 'a', cell: 'cgi', field: 'received', value: '内容' },
    { item: 'a', cell: 'cgi', field: 'remark', value: '第一行\n第二行' },
    { item: 'a', cell: 'ani', field: 'status', value: 'received' },
    { item: 'a', cell: 'ani', field: 'date', value: '2026-12-24' },
  ]);
});

test('⑤ Latest Info 的图片:存在另一个字段,不动参考图、不改状态和日期;能删;最多 8 张;格式不对 400', () => {
  const p = mk(['cgi']);
  const it = items(p)[0];
  act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG });
  assert.deepEqual(it.infoShots, [PNG]);
  assert.deepEqual(it.shots || [], []);          // 参考图那一栏不受影响
  assert.equal(it.status, 'pending');            // 贴一张往来邮件的截图不等于「已收到」
  assert.equal(it.date, '');
  assert.equal(p.log![0].k, 'cl.infoShot');
  /* 参考图照旧(另一个字段,另一个动作) */
  act(KEN, p, { type: 'attachShot', item: it.id, data: PNG });
  assert.deepEqual(it.shots, [PNG]);
  assert.deepEqual(it.infoShots, [PNG]);
  act(KEN, p, { type: 'removeShot', item: it.id, shotIdx: 0 });
  assert.deepEqual(it.infoShots, [PNG]);
  /* 删 */
  assert.throws(() => act(KEN, p, { type: 'removeInfoShot', item: it.id, idx: 3 }), (e: Error) => e instanceof ValidationError && (bilingual(e.message), true));
  act(KEN, p, { type: 'removeInfoShot', item: it.id, idx: 0 });
  assert.equal(it.infoShots, undefined);         // 没有图片就没有这一位,和没用过一样
  assert.equal(p.log![0].k, 'cl.infoShotRemove');
  /* 限制和参考图同一套 */
  for (let i = 0; i < 8; i++) act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG });
  assert.throws(() => act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG }), (e: Error) => e instanceof ValidationError && (bilingual(e.message), true));
  assert.equal((it.infoShots as string[] | undefined)?.length, 8);
  const it2 = items(p)[1];
  assert.throws(() => act(KEN, p, { type: 'attachInfoShot', item: it2.id, data: 'data:text/html;base64,AAAA' }), (e: Error) => e instanceof ValidationError && (bilingual(e.message), true));
  assert.throws(() => act(KEN, p, { type: 'attachInfoShot', item: it2.id, data: 'data:image/png;base64,' + 'A'.repeat(800_001) }), (e: Error) => e instanceof ValidationError);
  assert.equal(it2.infoShots, undefined);
  for (const k of ['cl.infoShot', 'cl.infoShotRemove', 'cl.paste']) {
    const zh = logText({ text: '', k, p: { item: 'X', n: 3, added: 1 } }, 'zh'), en = logText({ text: '', k, p: { item: 'X', n: 3, added: 1 } }, 'en');
    assert.ok(CJK.test(zh) && !CJK.test(en) && !/\{/.test(zh + en), `${k}: ${zh} | ${en}`);
  }
});

test('⑤ 分格的项:图片在格里,行上不留;切成单独填时图片进第一格,改回同步时跟着留下的那一格回来', () => {
  const p = mk(['cgi', 'ani']);
  const it = items(p).find((x) => (x.svcs || []).length > 1)!;
  act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG });
  act(KEN, p, { type: 'setClMode', item: it.id, mode: 'sep' });
  assert.equal(it.infoShots, undefined);
  assert.deepEqual(it.cells!.cgi.infoShots, [PNG]);
  assert.deepEqual(it.cells!.ani.infoShots, [PNG]);   // 「先各复制一份当时的内容」
  act(KEN, p, { type: 'removeInfoShot', item: it.id, idx: 0, cell: 'ani' });
  assert.equal(it.cells!.ani.infoShots, undefined);
  assert.deepEqual(it.cells!.cgi.infoShots, [PNG]);
  /* 分格的项必须说是哪一格 */
  assert.throws(() => act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG }), (e: Error) => e instanceof ValidationError);
  act(KEN, p, { type: 'setClMode', item: it.id, mode: 'sync', from: 'cgi' });
  assert.equal(it.cells, undefined);
  assert.deepEqual(it.infoShots, [PNG]);
  /* 以没有图片的那一格为准改回同步:行上不能留着别的格的图 */
  act(KEN, p, { type: 'setClMode', item: it.id, mode: 'sep' });
  act(KEN, p, { type: 'removeInfoShot', item: it.id, idx: 0, cell: 'ani' });
  act(KEN, p, { type: 'setClMode', item: it.id, mode: 'sync', from: 'ani' });
  assert.equal(it.infoShots, undefined);
  assert.ok((it.history || []).some((h) => (h.data?.infoShots || []).length === 1));   // 没被采用的那一格(连图)在修改记录里
});

test('⑤ 复制项目 / 存为模板(不带内容)不带 Latest Info 的图片;带内容的整份搬才带', () => {
  const p = mk(['cgi']);
  const it = items(p)[0];
  act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG });
  const blank = freshChecklist(p.checklist!);
  assert.ok(!JSON.stringify(blank).includes('infoShots'));
  const full = freshChecklist(p.checklist!, true);
  assert.deepEqual(full.flatMap((g) => g.items).find((x) => x.zh === it.zh)!.infoShots, [PNG]);
});

test('⑩ 没有修改权限的账号:贴图、删图、粘贴都是 403(Sales 清单只读、财务、只读账号)', () => {
  const p = mk(['cgi']);
  const it = items(p)[0];
  act(KEN, p, { type: 'attachInfoShot', item: it.id, data: PNG });
  const before = JSON.stringify(p);
  for (const u of [CANDY, FIN, VIEW]) {
    assert.throws(() => act(u, p, { type: 'attachInfoShot', item: it.id, data: PNG }), denied);
    assert.throws(() => act(u, p, { type: 'removeInfoShot', item: it.id, idx: 0 }), denied);
    assert.throws(() => act(u, p, { type: 'pasteCl', gi: 0, edits: [{ item: it.id, field: 'remark', value: 'x' }] }), denied);
  }
  assert.equal(JSON.stringify(p), before);
  for (const k of ['attachInfoShot', 'removeInfoShot', 'pasteCl']) assert.equal(ACTION_MODULE[k], 'checklist');
});

test('⑥ 粘贴写入:改的格对应填好,新加的行在那一组的末尾;只记一条动态;填 Latest Info 照样自动变已收到(④)', () => {
  const p = mk(['cgi']);
  const g0 = clGroups(p)[0];
  const [a, b] = g0.items;
  const n0 = g0.items.length, logN = p.log!.length;
  act(KEN, p, { type: 'pasteCl', gi: 0, rows: 3, cols: 4, edits: [
    { item: a.id, field: 'zh', value: '总平面' }, { item: a.id, field: 'received', value: 'Site plan rev B' },
    { item: b.id, field: 'status', value: 'confirmed' }, { item: b.id, field: 'date', value: '2026-12-24' },
  ], adds: [{ zh: '新的一项', en: '', status: 'revision', received: '色号表', date: '2026-12-30', remark: '已回邮件' }] });
  assert.equal(a.zh, '总平面');
  assert.equal(a.received, 'Site plan rev B');
  assert.equal(a.status, 'received');             // ④ 原有规则:从未收到自动变已收到
  assert.equal(a.date, iso(new Date()));          //   日期填今天
  assert.equal(b.status, 'confirmed');
  assert.equal(b.date, '2026-12-24');
  assert.equal(g0.items.length, n0 + 1);
  const added = g0.items[n0];
  assert.deepEqual([added.zh, added.status, added.received, added.date, added.remark], ['新的一项', 'revision', '色号表', '2026-12-30', '已回邮件']);
  assert.deepEqual(added.svcs, ['cgi']);
  assert.ok(added.id && added.id !== a.id);
  assert.equal(p.log!.length, logN + 1);
  assert.equal(p.log![0].k, 'cl.paste');
  assert.deepEqual([p.log![0].p!.n, p.log![0].p!.added], [3, 1]);
  /* 同一行里既有内容又有状态:手动给的状态优先(不会被「自动变已收到」盖掉) */
  const c = g0.items[2];
  act(KEN, p, { type: 'pasteCl', gi: 0, edits: [{ item: c.id, field: 'status', value: 'pending' }, { item: c.id, field: 'received', value: '问过了,还没有' }] });
  assert.equal(c.status, 'pending');
  assert.equal(c.received, '问过了,还没有');
});

test('⑥ 粘贴:有一格不对就整份不写(状态不是 6 种之一、日期格式不对、项找不到、什么都没有)', () => {
  const p = mk(['cgi']);
  const a = items(p)[0];
  const before = JSON.stringify(p);
  const bad = [
    { gi: 0, edits: [{ item: a.id, field: 'remark', value: '好的' }, { item: a.id, field: 'status', value: 'done' }] },
    { gi: 0, edits: [{ item: a.id, field: 'remark', value: '好的' }, { item: a.id, field: 'date', value: '24/12/2026' }] },
    { gi: 0, edits: [{ item: a.id, field: 'remark', value: '好的' }, { item: 'no-such', field: 'remark', value: 'x' }] },
    { gi: 0, edits: [{ item: a.id, field: 'shots', value: 'x' }] },
    { gi: 0, edits: [{ item: a.id, field: 'zh', value: '  ' }] },
    { gi: 99, adds: [{ zh: 'x', en: '' }] },
    { gi: 0, adds: [{ zh: 'x', en: '', status: 'whatever' }] },
    { gi: 0, edits: [], adds: [] },
  ];
  for (const x of bad) {
    assert.throws(() => act(KEN, p, { type: 'pasteCl', ...x }), (e: Error) => e instanceof ValidationError, JSON.stringify(x));
    assert.equal(JSON.stringify(p), before, JSON.stringify(x));
  }
  assert.throws(() => act(KEN, p, { type: 'pasteCl', gi: 0, adds: Array.from({ length: G.PASTE_MAX_ROWS_103 + 1 }, () => ({ zh: 'x', en: '' })) }),
    (e: Error) => e instanceof ValidationError && (bilingual(e.message), true));
});

test('⑫ 粘贴 = 逐格手填:资料过了约定日期才收到照样记一条「资料逾期」;共用项改一处各业务同步;分格的项改的是那一格', () => {
  const mkLate = () => {
    const p = mk(['cgi', 'ani'], 'LATE');
    const it = items(p).find((x) => (x.svcs || []).length > 1)!;
    act(KEN, p, { type: 'editCl', item: it.id, field: 'date', value: '2026-11-01' });   // 约定 11-01,还没收到
    return { p, it };
  };
  const hand = mkLate(), paste = mkLate();
  act(KEN, hand.p, { type: 'editCl', item: hand.it.id, field: 'received', value: 'CAD v1' });
  act(KEN, paste.p, { type: 'pasteCl', gi: 0, edits: [{ item: paste.it.id, field: 'received', value: 'CAD v1' }] });
  const late = (p: Project) => (p.delays || []).filter((x) => x.how === 'late').map((x) => [x.what, x.from, x.lateDays, x.svcs]);
  assert.equal(late(hand.p).length, 1);
  assert.deepEqual(late(paste.p), late(hand.p));
  assert.deepEqual([paste.it.status, paste.it.received], [hand.it.status, hand.it.received]);
  assert.equal((paste.it.receipts || []).length, (hand.it.receipts || []).length);    // 和手填一样落到最新一条收料记录上
  /* 共用项:就是同一条,效果图 / 动画两个标签下看到的是同一份 */
  for (const scope of ['cgi', 'ani']) {
    const r = G.gridGroups103(paste.p, scope, TODAY).flatMap((g) => g.rows).find((x) => x.it.id === paste.it.id)!;
    assert.equal(r.c.received, 'CAD v1');
  }
  /* 分格的项:粘贴带着格,只改那一格;不带格 = 400 */
  const p = mk(['cgi', 'ani']);
  const it = items(p).find((x) => (x.svcs || []).length > 1)!;
  act(KEN, p, { type: 'setClMode', item: it.id, mode: 'sep' });
  act(KEN, p, { type: 'pasteCl', gi: 0, edits: [{ item: it.id, cell: 'ani', field: 'remark', value: '动画这边的备注' }] });
  assert.equal(it.cells!.ani.remark, '动画这边的备注');
  assert.equal(it.cells!.cgi.remark, '');
  assert.throws(() => act(KEN, p, { type: 'pasteCl', gi: 0, edits: [{ item: it.id, field: 'remark', value: 'x' }] }), (e: Error) => e instanceof ValidationError);
});

test('⑧ 多显示哪几栏记在账号上:默认都不开;各人存各人的;不认识的键不收;值会洗干净', () => {
  assert.deepEqual(S.getPref103(d, 1, 'cl.cols'), { owner: false, ref: false });
  assert.deepEqual(S.setPref103(d, 1, 'cl.cols', { owner: true, ref: 'x', evil: '<script>' }, 1000), { owner: true, ref: false });
  assert.deepEqual(S.getPref103(d, 1, 'cl.cols'), { owner: true, ref: false });
  assert.deepEqual(S.getPref103(d, 2, 'cl.cols'), { owner: false, ref: false });      // 别的账号不受影响
  S.setPref103(d, 1, 'cl.cols', { owner: false, ref: true }, 2000);
  assert.deepEqual(S.colsOf103(d, 1), { owner: false, ref: true });
  assert.equal((d.prepare(`SELECT COUNT(*) AS n FROM ${S.PREFS_TABLE_103} WHERE user_id = 1`).get() as { n: number }).n, 1);   // 改的是同一行
  assert.equal(S.isPref103('cl.cols'), true);
  assert.equal(S.isPref103('constructor'), false);
  assert.equal(S.setPref103(d, 1, 'nope', { a: 1 }, 3000), null);
  assert.equal(S.getPref103(d, 1, 'nope'), null);
});

test('⑪ 升级不动项目数据;回退:默认去掉个人设置那张表、图片留着并列出来;--all 才连图片去掉,别的一个字不变', () => {
  const p1 = mk(['cgi'], 'R103 有图');
  const it = items(p1)[0];
  act(KEN, p1, { type: 'editCl', item: it.id, field: 'remark', value: '备注留着' });
  act(KEN, p1, { type: 'attachInfoShot', item: it.id, data: PNG });
  act(KEN, p1, { type: 'attachInfoShot', item: it.id, data: PNG });
  act(KEN, p1, { type: 'attachShot', item: items(p1)[1].id, data: PNG });
  const p2 = mk(['cgi'], 'R103 没图');
  insertProject(p1); insertProject(p2);
  const snap = () => d.prepare('SELECT id, data, updated_at, version FROM projects ORDER BY id').all() as { id: string; data: string; updated_at: number; version: number }[];
  const before = snap();
  S.ensure103(d);                                // 再跑一次升级:项目一个字不变
  assert.deepEqual(snap(), before);
  /* 只看不动 */
  const dry = S.rollback103(d, { apply: false });
  assert.equal(dry.table, true);
  assert.equal(dry.prefs, 1);
  assert.deepEqual(dry.hits.map((h) => [h.name, h.items, h.shots]), [['R103 有图', 1, 2]]);
  assert.deepEqual(snap(), before);
  /* 默认:只去掉个人设置那张表 */
  const r1 = S.rollback103(d, { apply: true });
  assert.equal(r1.dropped, 0);
  assert.equal(d.prepare("SELECT 1 FROM sqlite_master WHERE name = ?").get(S.PREFS_TABLE_103), undefined);
  assert.deepEqual(snap(), before);
  assert.deepEqual(S.getPref103(d, 1, 'cl.cols'), { owner: false, ref: false });      // 表没了读出来就是默认
  /* --all:图片去掉;别的(备注、参考图、更新时间、版本号)不变 */
  const r2 = S.rollback103(d, { apply: true, all: true });
  assert.equal(r2.dropped, 2);
  const after = snap();
  assert.deepEqual(after.map((r) => [r.id, r.updated_at, r.version]), before.map((r) => [r.id, r.updated_at, r.version]));
  const strip = (s: string) => { const o = JSON.parse(s) as Project; for (const x of items(o)) delete (x as ChecklistItem).infoShots; return JSON.stringify(o); };
  assert.deepEqual(after.map((r) => r.data), before.map((r) => strip(r.data)));
  assert.ok(!after.some((r) => r.data.includes('infoShots')));
  const back = getProject(p1.id)!;
  assert.equal(items(back)[0].remark, '备注留着');
  assert.deepEqual(items(back)[1].shots, [PNG]);
  assert.deepEqual(S.rollback103(d, { apply: false }).hits, []);
  /* 回退以后再升级回来:表又有了 */
  S.ensure103(d);
  assert.deepEqual(S.setPref103(d, 5, 'cl.cols', { owner: true }, 1), { owner: true, ref: false });
});

test('⑨ 导出用:从图片的文件头读宽高;图片在格子里怎么排', () => {
  assert.deepEqual(G.imgSize103(PNG), { w: 1, h: 1, ext: 'png' });
  /* 一张 3 × 2 的 JPEG(只要文件头) */
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x02, 0x00, 0x03, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9]).toString('base64');
  assert.deepEqual(G.imgSize103('data:image/jpeg;base64,' + jpg), { w: 3, h: 2, ext: 'jpeg' });
  assert.equal(G.imgSize103('data:image/webp;base64,AAAA'), null);
  assert.equal(G.imgSize103('not an image'), null);
  /* 两张 4:3 的图,格宽 200、缩到高 60 → 各 80 宽,排一行;第三张放不下换行 */
  const L = G.layoutImgs103([{ w: 400, h: 300 }, { w: 400, h: 300 }, { w: 400, h: 300 }], 200, 60, 4);
  assert.deepEqual(L.boxes, [{ x: 0, y: 0, w: 80, h: 60 }, { x: 84, y: 0, w: 80, h: 60 }, { x: 0, y: 64, w: 80, h: 60 }]);
  assert.equal(L.height, 124);
  assert.equal(G.layoutImgs103([], 200).height, 0);
  /* 特别宽的图不能超出格子 */
  assert.deepEqual(G.layoutImgs103([{ w: 2000, h: 100 }], 200, 60).boxes[0], { x: 0, y: 0, w: 200, h: 10 });
});

test('⑨ 导出 Excel:整行的底色、状态格自己的颜色、图片放进格子里(行高撑开)', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const { buildXlsx } = await import('../exportXlsx.ts');
  const heads = [{ v: '#', xw: 6 }, { v: 'Description', xw: 44 }, { v: 'Status', xw: 12 }, { v: 'Latest Info', xw: 34 }, { v: 'Latest Info Date', xw: 15 }, { v: '备注 / 下一步', xw: 28 }];
  const st = G.statusMeta103('pending');
  const buf = await buildXlsx(ExcelJS, {
    orient: 'landscape', header: '050 · 测试项目',
    sheets: [{ name: 'Checklist', title: '050 · 测试项目 — 信息清单', sub: '', sections: [{ heading: '信息清单', level: 2, tables: [{ group: '建筑资料 From Architect · 2 项 · 已确认 0 · 0%', heads, rows: [
      { key: 'a', fill: G.TONE_BG_103.late, cells: [{ v: '1' }, { v: '总图' }, { v: '未收到', st: { fill: st.bg, color: st.fg, bold: true } }, { v: '' }, { v: '2026-01-02' }, { v: '' }] },
      { key: 'b', cells: [{ v: '2' }, { v: '立面' }, { v: '已收到' }, { v: '邮件里的图', imgs: [PNG, PNG, 'data:image/webp;base64,AAAA'] }, { v: '' }, { v: '' }] },
      { key: 'c', cells: [{ v: '3' }, { v: '剖面' }, { v: '已收到' }, { v: '没有图' }, { v: '' }, { v: '' }] },
    ] }] }] }],
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as ArrayBuffer);
  const ws = wb.worksheets[0];
  const rowOf = (text: string) => { let n = 0; ws.eachRow((r, i) => { if (r.getCell(2).text === text) n = i; }); return n; };
  const fill = (c: { fill?: unknown }) => { const f = c.fill as { fgColor?: { argb?: string } } | undefined; return f && f.fgColor && f.fgColor.argb ? f.fgColor.argb.slice(-6).toLowerCase() : ''; };
  const a = rowOf('总图'), b = rowOf('立面'), c = rowOf('剖面');
  assert.ok(a && b && c);
  /* 分组行就在表头上面,写的是和页面一样的那一行 */
  let groupRow = 0; ws.eachRow((r, i) => { if (r.getCell(1).text.startsWith('建筑资料 From Architect')) groupRow = i; });
  assert.ok(groupRow && groupRow < a);
  /* 过期那一行整行浅红,状态格是它自己的颜色 */
  assert.equal(fill(ws.getCell(a, 1)), G.TONE_BG_103.late.slice(1).toLowerCase());
  assert.equal(fill(ws.getCell(a, 5)), G.TONE_BG_103.late.slice(1).toLowerCase());
  assert.equal(fill(ws.getCell(a, 3)), st.bg.slice(1).toLowerCase());
  assert.equal(fill(ws.getCell(b, 1)), '', '其他行不上色');
  /* 两张认得出的图放进了 Latest Info 那一格(第 4 栏),webp 读不出就不放;行高撑到放得下 */
  const imgs = ws.getImages();
  assert.equal(imgs.length, 2);
  for (const im of imgs) {
    assert.equal(im.range.tl.nativeCol, 3);
    assert.equal(im.range.tl.nativeRow, b - 1);
  }
  assert.ok((ws.getRow(b).height || 0) >= 18 + 60 * 0.75, `有图的行要撑高:${ws.getRow(b).height}`);
  assert.ok(!(ws.getRow(c).height) || (ws.getRow(c).height as number) < 40, '没有图的行还是原来的高度');
});
