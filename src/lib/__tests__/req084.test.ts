/* REQ-084 · 题库用 Excel 上传(下载模板 → 填 → 上传 → 预览 → 保存)。
   验收(文档 §3):
   · 模板:第一列是下拉,里面是当前所有的测验;「说明」表里有示例(示例不会被导入);
   · 10 题里 3 行有问题:预览 7 题可以导入、3 行有问题,写明哪一行、什么问题;这时数据库没有变化;
   · 跳过有问题的行保存:题数 +7,「维护题库」里看得到,中英文都对;及格线不动;
   · 再上传同一个文件:7 题都标「已有,跳过」,题数不变;
   · 整份替换:要再确认;只换文件里出现的那几份,别的不动;「最近一次上传前的版本」可以恢复;
   · 题目里的「/」「|」导入后内容不变;
   · .xls、3 MB、改过表头:清楚的提示,不保存;
   · 已经通过的测验还是通过,综合笔试的题目快照不受影响;
   · PM(包括 Senior PM)下载模板、上传、保存、恢复:403;
   · 文案中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-084-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle, quizForMaintainer, saveQuizAs } = await import('../../server/train062.ts');
const { addAssess, addExam, getConfig, getQuiz, setNoviceStart, viewOf } = await import('../../server/trainStore.ts');
const S = await import('../../server/train084.ts');
const X = await import('../train084.ts');
const { biSplit, bankKeyOf, BANK_SETS } = await import('../train068.ts');
const { G_BANK_KEY } = await import('../train068cfg.ts');
const { defaultConfig } = await import('../train.ts');

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'director'), BD = U('BD', 'bd');
const JM = U('JM', 'pm'), ALICE = U('Alice', 'pm'), DYLAN = U('Dylan', 'member'), CANDY = U('Candy', 'sales');
for (const u of [PD, FW, BD, JM, ALICE, DYLAN, CANDY]) createUser(`t084_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
const NOW = Date.now();

const code = async (fn: () => unknown) => { try { await fn(); return 200; } catch (e) { return e instanceof TrainError ? e.status : 500; } };
const msg = async (fn: () => unknown) => { try { await fn(); return ''; } catch (e) { return (e as Error).message; } };
const bi = (m: string) => { const [zh, en] = m.split(' / '); return !!zh && !!en && CJK.test(zh) && !CJK.test(m.slice(m.lastIndexOf(' / ') + 3)); };
const table = (t: string) => JSON.stringify(d.prepare(`SELECT * FROM ${t}`).all());
const snap = () => ['tr_quiz', 'tr_quiz_bak', 'tr_assess', 'tr_passes', 'tr_exam', 'tr_config'].map(table).join('\n');
const count = (key: string) => getQuiz(d, key).questions.length;

/* 做一个 .xlsx:默认用平台的表头 */
async function xlsx(rows: (string | number)[][], head: string[] = [...X.X_HEADS], sheet = X.X_SHEET): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheet);
  ws.addRow(head);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const file = (buf: Buffer, name = '题库_1209.xlsx') => ({ name, buf });
/* REQ-107:工程师题库(技术摸底、每个技术方向的产品基础、转正笔试)也用这个上传,排在 PM 的测验后面 */
const { engBankRefs } = await import('../../server/path107.ts');
const list = () => [...X.bankList(getConfig(d)), ...engBankRefs(d).map((b) => ({ key: b.key, zh: b.zh, en: b.en, ...(b.alias ? { alias: b.alias } : {}) }))];
const zhOf = (key: string) => list().find((b) => b.key === key)!.zh;
const PERSP = 'persp.s2.quiz', ANIM = 'anim.s2.quiz', MODEL = 'model.s2.quiz', SOP = 's1.quiz';

/* ── 准备:带真实结构的数据 —— 8 份题库已经有题(「导入题库(68 题)」)、关 1 的测验手动出过 1 题并改过及格线、
      有人已经通过了一份测验、有一场综合笔试的题目快照 ── */
test('准备 · 已经有题的题库、改过的及格线、已经通过的测验、综合笔试的快照', () => {
  act(PD, { op: 'importBank' }, NOW);
  assert.equal(BANK_SETS.reduce((n: number, s: string) => n + count(bankKeyOf(s)), 0), 68);
  saveQuizAs(PD, SOP, { questions: [{ id: 'q1', kind: 'single', q: '交接会议要开几次? | How many handover meetings?', options: [{ key: 'A', text: '1 次 | Once' }, { key: 'B', text: '2 次 | Twice' }], answer: ['B'] }], passScore: 70 }, NOW);
  saveQuizAs(PD, PERSP, { questions: getQuiz(d, PERSP).questions, passScore: 90 }, NOW);
  setNoviceStart(d, 'Alice', NOW - 3 * 86400000);
  addAssess(d, { user: 'Alice', key: PERSP, kind: 'quiz', status: 'passed', score: 100, by: 'Alice', at: NOW, doneAt: NOW, doneBy: 'Alice' });
  const qs = getQuiz(d, G_BANK_KEY).questions.slice(0, 2).map((q) => ({ ...q, set: 'G' }));
  addExam(d, 'Alice', qs as never, NOW, NOW + 30 * 60000);
  assert.equal(passedPersp(), true, 'Alice 已经通过效果图的小测验');
});
const passedPersp = () => viewOf(d, 'Alice', NOW).stages.flatMap((s) => [...s.steps, ...s.gate]).find((x) => x.key === PERSP)?.state === 'passed';

test('题库清单:通用规则 + 路径里每一个测验步骤,名字和页面上一样;按当前配置现算', () => {
  const l = X.bankList(getConfig(d));   // 这一条只看 PM 路径里的测验(纯函数);工程师题库在 req107.test.ts
  assert.deepEqual(l.map((b) => b.key), [G_BANK_KEY, SOP, ...BANK_SETS.filter((s: string) => s !== 'G').map((s: string) => bankKeyOf(s))]);
  assert.equal(l[0].zh, '通用规则(只用于综合笔试)');
  assert.equal(l[1].zh, 'SOP 基础测验');
  assert.equal(zhOf(PERSP), '效果图 小测验');
  for (const b of l) assert.ok(CJK.test(b.zh) && b.en && !CJK.test(b.en), `${b.key} 中英两套`);
  /* 路径里多了测验、多了一条业务路径(REQ-086 以后会有):清单自动多出来 */
  const cfg = defaultConfig();
  const more = { main: cfg.main, biz: { ...cfg.biz, vr: [{ ...cfg.biz.persp[0], gate: [{ id: 'quiz', kind: 'quiz' as const, zh: 'VR 小测验', en: 'VR quiz' }] }] } };
  const l2 = X.bankList(more);
  assert.equal(l2.length, X.bankList(cfg).length + 1);
  assert.deepEqual(l2[l2.length - 1], { key: 'vr.s2.quiz', zh: 'VR 小测验', en: 'VR quiz' });
  /* 两份测验同名:带上编号才分得开 */
  const same = X.bankList({ main: cfg.main, biz: { a: [{ ...cfg.biz.persp[0], gate: [{ id: 'quiz', kind: 'quiz' as const, zh: '测验', en: 'Quiz' }] }], b: [{ ...cfg.biz.persp[0], gate: [{ id: 'quiz', kind: 'quiz' as const, zh: '测验', en: 'Quiz' }] }] } });
  assert.deepEqual(same.slice(-2).map((b) => b.zh), ['测验 [a.s2.quiz]', '测验 [b.s2.quiz]']);
  assert.equal(X.matchBank('测验 [b.s2.quiz]', same)?.key, 'b.s2.quiz');
  /* 认名字:全角括号、空格、大小写、英文名、编号都认;不认识的是 null */
  assert.equal(X.matchBank('通用规则（只用于综合笔试）', l)?.key, G_BANK_KEY);
  assert.equal(X.matchBank(' 效果图小测验 ', l)?.key, PERSP);
  assert.equal(X.matchBank('renderings QUIZ', l)?.key ?? X.matchBank(l.find((b) => b.key === PERSP)!.en.toUpperCase(), l)?.key, PERSP);
  assert.equal(X.matchBank('persp.s2.quiz', l)?.key, PERSP);
  assert.equal(X.matchBank('通用规则', l)?.key, G_BANK_KEY);
  assert.equal(X.matchBank('不存在的题库', l), null);
  assert.equal(X.matchBank('', l), null);
});

test('验收 1 · 模板:两张表;第一列是下拉 = 当前所有的测验;答案是 A – D 的下拉;「说明」里有示例,示例不会被导入', async () => {
  const buf = await S.templateXlsx(PD, 'zh', NOW);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as never);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['题库', '说明']);
  const ws = wb.getWorksheet('题库')!, hp = wb.getWorksheet('说明')!;
  assert.deepEqual(X.X_HEADS.map((_, i) => ws.getRow(1).getCell(i + 1).text), [...X.X_HEADS]);
  assert.equal(ws.actualRowCount, 1, '第一张表只有表头');
  for (const addr of ['A2', 'A250', 'A501']) {
    const dv = ws.getCell(addr).dataValidation;
    assert.equal(dv.type, 'list', addr);
    const m = /^说明!\$A\$(\d+):\$A\$(\d+)$/.exec(String(dv.formulae[0]))!;
    assert.ok(m, `下拉引用「说明」表里的一段:${dv.formulae[0]}`);
    const names = []; for (let r = Number(m[1]); r <= Number(m[2]); r++) names.push(hp.getCell(`A${r}`).text);
    assert.deepEqual(names, list().map((b) => b.zh), '下拉里是当前所有的测验');
  }
  assert.equal(ws.getCell('A502').dataValidation?.type, undefined);
  assert.deepEqual(ws.getCell('G2').dataValidation.formulae, ['"A,B,C,D"']);
  assert.equal(ws.getCell('B2').numFmt, '@', '整列是文本:「1/2」不会被 Excel 改成日期');
  const all: string[] = []; hp.eachRow((r) => r.eachCell((c) => { all.push(c.text); }));
  for (const s of X.HELP_SAMPLES) assert.ok(all.includes(s[1]), `「说明」里有示例:${s[1]}`);
  assert.ok(all.some((x) => x.includes('不会被导入')) && all.some((x) => /never imported/i.test(x)), '写明示例不会被导入(中英)');
  for (const c of X.HELP_COLS) assert.ok(all.includes(c.zh) && all.includes(c.en), `每一列怎么填:${c.col}`);
  /* 现在几题 */
  const first = Number(/\$A\$(\d+):/.exec(String(ws.getCell('A2').dataValidation.formulae[0]))![1]);
  assert.equal(hp.getCell(`C${first}`).value, count(G_BANK_KEY));
  /* 原样传回来:没有题目(示例在第二张表,不会被当成题目) */
  const before = snap();
  const m = await msg(() => S.previewUpload(PD, file(buf), 'append', NOW));
  assert.match(m, /没有题目/); assert.ok(bi(m));
  assert.equal(snap(), before);
  /* 英文界面下载:下拉里是英文名;表头不变 */
  const wbE = new ExcelJS.Workbook(); await wbE.xlsx.load((await S.templateXlsx(BD, 'en', NOW)) as never);
  const f = /\$A\$(\d+):\$A\$(\d+)/.exec(String(wbE.getWorksheet('题库')!.getCell('A2').dataValidation.formulae[0]))!;
  const en = []; for (let r = Number(f[1]); r <= Number(f[2]); r++) en.push(wbE.getWorksheet('说明')!.getCell(`A${r}`).text);
  assert.deepEqual(en, list().map((b) => b.en));
  assert.deepEqual(X.X_HEADS.map((_, i) => wbE.getWorksheet('题库')!.getCell(1, i + 1).text), [...X.X_HEADS]);
});

/* 验收 2 – 4 用的文件:10 题,其中第 5 行答案写 E、第 6 行题库名写错、第 7 行题目空 */
const TEN = () => [
  [zhOf(PERSP), '白模角度确认之后,下一步是什么?', '直接出图', '等客户', 'AI 效果小样', '结案', 'C', 'What comes after the white-model angle is confirmed?', 'Final render', 'Wait for the client', 'AI look sample', 'Close'],
  [zhOf(PERSP), '效果图交图前,PM 要再核对哪一项?', '阶段确认邮件', '发票', '不用发', '', 'A'],
  [zhOf(PERSP), 'M1 / M2 / M3 分别是什么?', '白模 / 小样 / 成图', '建模 / 渲染 / 后期', '', '', 'B', 'What are M1 / M2 / M3?', 'White model / sample / final', 'Modelling / rendering / post'],
  [zhOf(ANIM), '预演锁定之后,哪件事不能再做?', '改镜头', '改配乐', '改字幕', '改颜色', 'E'],
  ['不存在的题库', '动画的脚本由谁负责?', 'PM', '客户', '', '', 'A'],
  [zhOf(G_BANK_KEY), '', '1 次', '2 次', '', '', 'A'],
  [zhOf(G_BANK_KEY), '报价单有改动时,PM 要先找谁确认?', '客户', '财务', '设计师', 'BD', 'D'],
  ['通用规则（只用于综合笔试）', '客户选 A | B 方案之后,PM 当天要发什么?', '发票 | 收据', '会议纪要 E2', '', '', 'b', 'After the client picks plan A | B, what does the PM send that day?', 'Invoice | receipt', 'Minutes E2'],
  [zhOf(ANIM), '动画的分镜由谁确认?', 'PM', '动画组', '', '', 'A'],
  [zhOf(SOP), 'SOP Map 在哪里看?', '知识库首页', '问同事', '', '', 'A', 'Where is the SOP Map?', 'Knowledge base home', 'Ask a colleague'],
];

test('验收 2 · 10 题里 3 行有问题:预览 7 题可以导入、3 行有问题,写明哪一行、什么问题;数据库没有变化', async () => {
  const before = snap();
  const p = await S.previewUpload(PD, file(await xlsx(TEN())), 'append', NOW);
  assert.deepEqual([p.total, p.ok, p.bad, p.dup], [10, 7, 3, 0]);
  assert.equal(p.file, '题库_1209.xlsx');
  assert.deepEqual(p.rows.map((r) => r.row), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], '行号 = Excel 里的行号');
  const badRows = p.rows.filter((r) => r.status === 'bad');
  assert.deepEqual(badRows.map((r) => [r.row, r.problems.map((x) => x.zh).join(';')]), [[5, '答案只能填 A / B / C / D'], [6, '题库名称认不出来'], [7, '题目是空的']]);
  for (const r of badRows) for (const x of r.problems) assert.ok(CJK.test(x.zh) && x.en && !CJK.test(x.en), `中英两套:${x.zh}`);
  assert.deepEqual(p.banks.map((b) => [b.key, b.before, b.add, b.after]), [[G_BANK_KEY, count(G_BANK_KEY), 2, count(G_BANK_KEY) + 2], [SOP, 1, 1, 2], [PERSP, 8, 3, 11], [ANIM, 8, 1, 9]]);
  assert.ok(!JSON.stringify(p).includes('"question"'), '预览不带拼好的题');
  assert.equal(snap(), before, '预览不写库');
  /* 有问题的行没选「跳过」:不保存 */
  const m = await msg(async () => S.saveUpload(PD, file(await xlsx(TEN())), { mode: 'append', expect: p.expect }, NOW));
  assert.match(m, /3 行有问题/); assert.ok(bi(m));
  assert.equal(snap(), before);
});

test('验收 3 · 跳过有问题的行保存:题数 +7;「维护题库」里看得到,中英文都对;及格线不动;每份被改动的题库留了备份', async () => {
  const g0 = count(G_BANK_KEY), model0 = table('tr_quiz_bak'), old = Object.fromEntries([G_BANK_KEY, SOP, PERSP, ANIM, MODEL].map((k) => [k, getQuiz(d, k)]));
  const p = await S.previewUpload(PD, file(await xlsx(TEN())), 'append', NOW);
  const r = await S.saveUpload(PD, file(await xlsx(TEN())), { mode: 'append', skipBad: true, expect: p.expect }, NOW + 1);
  assert.deepEqual([r.added, r.skipped, r.dup], [7, 3, 0]);
  assert.deepEqual([count(G_BANK_KEY), count(SOP), count(PERSP), count(ANIM), count(MODEL)], [g0 + 2, 2, 11, 9, 8]);
  assert.equal(model0, '[]');
  /* 原来的题一题没动,新题加在后面 */
  for (const k of [G_BANK_KEY, SOP, PERSP, ANIM]) assert.deepEqual(getQuiz(d, k).questions.slice(0, old[k].questions.length), old[k].questions, k);
  assert.deepEqual(getQuiz(d, MODEL), old[MODEL], '文件里没有的题库不动');
  /* 「维护题库」(quizForMaintainer)里看得到,中英文都对 */
  const q = quizForMaintainer(PD, PERSP, NOW).questions.slice(-3);
  assert.deepEqual(q.map((x) => [x.kind, x.answer, x.options.map((o) => o.key).join('')]), [['single', ['C'], 'ABCD'], ['single', ['A'], 'ABC'], ['single', ['B'], 'AB']]);
  assert.deepEqual(biSplit(q[0].q), { zh: '白模角度确认之后,下一步是什么?', en: 'What comes after the white-model angle is confirmed?' });
  assert.deepEqual(biSplit(q[0].options[2].text), { zh: 'AI 效果小样', en: 'AI look sample' });
  assert.deepEqual(biSplit(q[1].q), { zh: '效果图交图前,PM 要再核对哪一项?', en: '' }, '英文没填:中英文都显示中文');
  assert.equal(new Set(getQuiz(d, PERSP).questions.map((x) => x.id)).size, 11, '题目编号不重复');
  /* 及格线不动 */
  assert.equal(getQuiz(d, PERSP).passScore, 90); assert.equal(getQuiz(d, SOP).passScore, 70); assert.equal(getQuiz(d, ANIM).passScore, null);
  /* 备份:一次上传一个 batch,4 份题库各一行,存的是改动之前的题 */
  const bak = d.prepare('SELECT * FROM tr_quiz_bak ORDER BY id').all() as { batch: string; key: string; kind: string; questions: string; n_before: number; n_after: number; by: string; file: string; at: number }[];
  assert.equal(bak.length, 4); assert.equal(new Set(bak.map((b) => b.batch)).size, 1);
  for (const b of bak) { assert.deepEqual(JSON.parse(b.questions), old[b.key].questions); assert.deepEqual([b.kind, b.by, b.file, b.at, b.n_before], ['append', 'PD', '题库_1209.xlsx', NOW + 1, old[b.key].questions.length]); }
  /* 上传进来的题,「维护题库」照常能改、能存 */
  assert.equal(await code(() => saveQuizAs(BD, PERSP, { questions: getQuiz(d, PERSP).questions }, NOW + 2)), 200);
});

test('验收 4 · 再上传同一个文件:7 题都标「已有,跳过」,题数不变', async () => {
  const before = snap();
  const p = await S.previewUpload(BD, file(await xlsx(TEN())), 'append', NOW);
  assert.deepEqual([p.total, p.ok, p.bad, p.dup], [10, 0, 3, 7]);
  assert.deepEqual(p.rows.filter((r) => r.status === 'dup').map((r) => r.row), [2, 3, 4, 8, 9, 10, 11]);
  assert.deepEqual(p.banks, []);
  const m = await msg(async () => S.saveUpload(BD, file(await xlsx(TEN())), { mode: 'append', skipBad: true, expect: p.expect }, NOW));
  assert.match(m, /没有可以导入的题/); assert.ok(bi(m));
  assert.equal(snap(), before);
});

test('验收 6 · 题目里的「/」和「|」导入后内容不变;英文单独成列,不会被拆错', () => {
  const g = getQuiz(d, G_BANK_KEY).questions.at(-1)!, p = getQuiz(d, PERSP).questions.at(-1)!;
  assert.equal(p.q, 'M1 / M2 / M3 分别是什么? | What are M1 / M2 / M3?');
  assert.deepEqual(biSplit(p.options[0].text), { zh: '白模 / 小样 / 成图', en: 'White model / sample / final' });
  /* 中文里自己带「 | 」:显示时还是整句中文 + 整句英文,看起来和文件里一样 */
  const same = (a: string, b: string) => assert.equal(a.normalize('NFKC'), b);
  same(biSplit(g.q).zh, '客户选 A | B 方案之后,PM 当天要发什么?');
  assert.equal(biSplit(g.q).en, 'After the client picks plan A | B, what does the PM send that day?');
  same(biSplit(g.options[0].text).zh, '发票 | 收据'); assert.equal(biSplit(g.options[0].text).en, 'Invoice | receipt');
  assert.deepEqual(g.answer, ['B'], '答案写小写 b 也认');
  /* 只有中文、中文里带竖线:不会被当成「中文 | English」 */
  const one = X.joinBi('选 A | B | C 哪个?', '');
  assert.deepEqual([biSplit(one).zh.normalize('NFKC'), biSplit(one).en], ['选 A | B | C 哪个?', '']);
  const edge = X.joinBi('以 | 结尾 |', 'ends with |');
  assert.deepEqual([biSplit(edge).zh.normalize('NFKC'), biSplit(edge).en], ['以 | 结尾 |', 'ends with |']);
  assert.equal(X.joinBi('没有竖线 / 只有斜线', ''), '没有竖线 / 只有斜线', '没有竖线的一个字都不动');
});

test('每一行的检查:A / B 空、答案指向空选项、文件里重复、C 的英文填了但 C 空着、太长、一份题库最多 100 题', async () => {
  const B = zhOf(MODEL);
  const rows = [
    [B, '题 1', '', '乙', '', '', 'B'],
    [B, '题 2', '甲', '', '', '', 'A'],
    [B, '题 3', '甲', '乙', '', '', 'C'],
    [B, '题 4', '甲', '乙', '', '', ''],
    [B, '题 5', '甲', '乙', '', '丁', 'Ｄ'],
    [B, ' 题  5 ', '甲', '乙', '', '', 'A'],
    [B, '题 6', '甲', '乙', '', '', 'A', '', '', '', 'only english'],
    [B, '长'.repeat(501), '甲', '乙', '', '', 'A'],
    [B, '题 7', '甲'.repeat(200), '乙', '', '', 'A', '', 'a'.repeat(120)],
    ['', '题 8', '甲', '乙', '', '', 'A'],
    [zhOf(ANIM), '题 5', '甲', '乙', '', '', 'A'],
    [B, 12345, 1, 2, '', '', 'a'],
  ];
  const p = await S.previewUpload(PD, file(await xlsx(rows)), 'append', NOW);
  const why = Object.fromEntries(p.rows.map((r) => [r.row, r.status === 'bad' ? r.problems.map((x) => x.zh).join(';') : r.status]));
  assert.deepEqual(why, {
    2: 'A 是空的(至少要有 A、B 两个选项)', 3: 'B 是空的(至少要有 A、B 两个选项)', 4: '答案 C 指向的选项是空的', 5: '还没填答案',
    6: 'ok', 7: '和第 6 行重复(同一份题库里题目一样)', 8: 'C 的英文填了,但 C 是空的', 9: '题目太长(中英文合起来最多 500 个字符)',
    10: 'A 太长(中英文合起来最多 300 个字符)', 11: '没有选题库', 12: 'ok', 13: 'ok',
  });
  for (const r of p.rows) for (const x of r.problems) assert.ok(CJK.test(x.zh) && x.en && !CJK.test(x.en), x.zh);
  /* C 空着、D 有内容:选项的字母和文件里一样(A / B / D),全角的 Ｄ 也认;数字格子当文字 */
  const c = X.checkRows([{ row: 2, cells: rows[4].map(String) }, { row: 3, cells: rows[11].map(String) }], list(), {}, 'append');
  assert.deepEqual(c.rows[0].question, { kind: 'single', q: '题 5', options: [{ key: 'A', text: '甲' }, { key: 'B', text: '乙' }, { key: 'D', text: '丁' }], answer: ['D'] });
  assert.deepEqual(c.rows[1].question, { kind: 'single', q: '12345', options: [{ key: 'A', text: '1' }, { key: 'B', text: '2' }], answer: ['A'] });
  /* 一份题库最多 100 题(和「维护题库」保存时的限制一样):现有 8 题,文件里 95 题 → 92 题可以进,最后 3 行放不下 */
  const many = Array.from({ length: 95 }, (_, i) => [B, `批量题 ${i + 1}`, '甲', '乙', '', '', 'A']);
  const pm = await S.previewUpload(PD, file(await xlsx(many)), 'append', NOW);
  assert.deepEqual([pm.ok, pm.bad], [92, 3]);
  assert.match(pm.rows.at(-1)!.problems[0].zh, /最多 100 题/);
  assert.deepEqual(pm.banks.map((b) => [b.before, b.add, b.after]), [[8, 92, 100]]);
  const pr = await S.previewUpload(PD, file(await xlsx(many)), 'replace', NOW);
  assert.deepEqual([pr.ok, pr.bad, pr.banks[0].after], [95, 0, 95], '整份替换只数文件里的题');
});

test('验收 7 · .xls、3 MB、改过表头、不是 Excel、超过 500 行:都有清楚的提示,不保存', async () => {
  const before = snap();
  const good = await xlsx(TEN());
  const cases: [string, { name: string; buf: Buffer }, RegExp][] = [
    ['.xls', { name: '题库.xls', buf: good }, /旧版的 \.xls/],
    ['.xls 改了后缀', { name: '题库.xlsx', buf: Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600)]) }, /旧版的 \.xls/],
    ['.csv', { name: '题库.csv', buf: Buffer.from('题库,题目\n') }, /只收 \.xlsx/],
    ['3 MB', { name: '题库.xlsx', buf: Buffer.concat([good, Buffer.alloc(3 * 1024 * 1024)]) }, /超过 2 MB/],
    ['不是 Excel', { name: '题库.xlsx', buf: Buffer.from('这不是一个 Excel 文件') }, /打不开/],
    ['改过表头', file(await xlsx(TEN(), ['题库', '问题', 'A', 'B', 'C', 'D', '正确答案', ...X.X_HEADS.slice(7)])), /表头和模板不一样\(B1、G1\)/],
    ['少了一列', file(await xlsx(TEN().map((r) => r.slice(1)), [...X.X_HEADS.slice(1)])), /表头和模板不一样/],
    ['501 行', file(await xlsx(Array.from({ length: 501 }, (_, i) => [zhOf(MODEL), `第 ${i} 题`, '甲', '乙', '', '', 'A']))), /有 501 行,超过了一次最多 500 行/],
    ['只有表头', file(await xlsx([])), /没有题目/],
  ];
  for (const [name, f, re] of cases) {
    for (const fn of [() => S.previewUpload(PD, f, 'append', NOW), () => S.saveUpload(PD, f, { mode: 'append', skipBad: true }, NOW), () => S.saveUpload(PD, f, { mode: 'replace', skipBad: true, confirm: true }, NOW)]) {
      const m = await msg(fn);
      assert.match(m, re, name); assert.ok(bi(m), `${name} 中英两套:${m}`);
      assert.equal(await code(fn), 400, name);
    }
  }
  assert.equal(snap(), before, '什么都没有保存');
  /* 表头大小写、空格不一样不算改;表的名字改了,只有一张表也认 */
  const loose = await xlsx(TEN(), X.X_HEADS.map((h) => ` ${h.toUpperCase()} `), 'Sheet1');
  assert.equal((await S.previewUpload(PD, file(loose), 'append', NOW)).total, 10);
});

test('验收 5 · 整份替换:要再确认;只换文件里出现的那几份,别的题库不动;「最近一次上传前的版本」可以恢复', async () => {
  const rows = [
    [zhOf(PERSP), '新题 1', '甲', '乙', '丙', '', 'C', 'New question 1', 'a', 'b', 'c'],
    [zhOf(PERSP), '效果图交图前,PM 要再核对哪一项?', '阶段确认邮件', '发票', '', '', 'A'],
    [zhOf(ANIM), '新题 2', '甲', '乙', '', '', 'B'],
    [zhOf(MODEL), '只有这一行,而且有问题', '甲', '乙', '', '', 'X'],
  ];
  const before = Object.fromEntries(list().map((b) => [b.key, getQuiz(d, b.key)]));
  const p = await S.previewUpload(PD, file(await xlsx(rows), '新题库.xlsx'), 'replace', NOW);
  assert.deepEqual([p.total, p.ok, p.bad, p.dup], [4, 3, 1, 0], '整份替换时旧题都要换掉,不标「已有」');
  assert.deepEqual(p.banks.map((b) => [b.key, b.zh, b.before, b.add, b.after]), [[PERSP, '效果图 小测验', 11, 2, 2], [ANIM, '动画 小测验', 9, 1, 1]], '只有有题可以导入的题库会被换(实体模型那一行有问题,不换)');
  const s0 = snap();
  const m = await msg(async () => S.saveUpload(PD, file(await xlsx(rows), '新题库.xlsx'), { mode: 'replace', skipBad: true, expect: p.expect }, NOW + 10));
  assert.match(m, /再确认一次/); assert.ok(bi(m));
  assert.equal(snap(), s0, '没确认:不保存');
  /* 预览之后题库变了(别人刚加了一题):让他重新预览 —— 这里用追加模式的预览数字去存替换,数字对不上 */
  const pa = await S.previewUpload(PD, file(await xlsx(rows)), 'append', NOW);
  assert.equal(await code(async () => S.saveUpload(PD, file(await xlsx(rows)), { mode: 'replace', skipBad: true, confirm: true, expect: pa.expect }, NOW)), 409);
  assert.equal(snap(), s0);

  const r = await S.saveUpload(PD, file(await xlsx(rows), '新题库.xlsx'), { mode: 'replace', skipBad: true, confirm: true, expect: p.expect }, NOW + 10);
  assert.deepEqual([r.mode, r.added, r.skipped], ['replace', 3, 1]);
  assert.deepEqual(getQuiz(d, PERSP).questions.map((q) => biSplit(q.q).zh), ['新题 1', '效果图交图前,PM 要再核对哪一项?'], '只剩文件里的题');
  assert.deepEqual(getQuiz(d, ANIM).questions.map((q) => q.q), ['新题 2']);
  assert.equal(getQuiz(d, PERSP).passScore, 90, '及格线不动');
  for (const b of list()) if (b.key !== PERSP && b.key !== ANIM) assert.deepEqual(getQuiz(d, b.key), before[b.key], `${b.zh} 不动`);
  const oldIds = new Set(before[PERSP].questions.map((q) => q.id));
  assert.ok(getQuiz(d, PERSP).questions.every((q) => !oldIds.has(q.id)), '新题的编号不和旧题重');

  /* 「最近一次上传前的版本」:每份题库最近的一份 */
  const bk = S.listBackups(BD, NOW);
  const of = (k: string) => bk.find((x) => x.key === k)!;
  assert.deepEqual([of(PERSP).kind, of(PERSP).n, of(PERSP).now, of(PERSP).by, of(PERSP).file, of(PERSP).zh], ['replace', 11, 2, 'PD', '新题库.xlsx', '效果图 小测验']);
  assert.deepEqual([of(G_BANK_KEY).kind, of(G_BANK_KEY).now - of(G_BANK_KEY).n], ['append', 2]);
  assert.equal(bk.length, 4); assert.ok(!JSON.stringify(bk).includes('"questions"'), '清单不带题目内容');
  /* 不是最近的那一份不能恢复 */
  const older = (d.prepare("SELECT MIN(id) AS id FROM tr_quiz_bak WHERE key = ?").get(PERSP) as { id: number }).id;
  assert.equal(await code(() => S.restoreBackup(PD, older, NOW)), 409);
  assert.equal(await code(() => S.restoreBackup(PD, 99999, NOW)), 404);
  /* 恢复:题目(连编号)和替换之前一模一样;及格线不动;恢复之前的版本也留了一份,还能换回去 */
  const afterReplace = getQuiz(d, PERSP).questions;
  const rs = S.restoreBackup(BD, of(PERSP).id, NOW + 20);
  assert.deepEqual(rs, { key: PERSP, n: 11 });
  assert.deepEqual(getQuiz(d, PERSP).questions, before[PERSP].questions);
  assert.equal(getQuiz(d, PERSP).passScore, 90);
  assert.deepEqual(getQuiz(d, ANIM).questions.map((q) => q.q), ['新题 2'], '只恢复点的那一份');
  const top = S.listBackups(PD, NOW).find((x) => x.key === PERSP)!;
  assert.deepEqual([top.kind, top.n, top.now, top.by], ['restore', 2, 11, 'BD']);
  S.restoreBackup(PD, top.id, NOW + 30);
  assert.deepEqual(getQuiz(d, PERSP).questions, afterReplace, '恢复错了可以换回去');
  S.restoreBackup(PD, S.listBackups(PD, NOW).find((x) => x.key === PERSP)!.id, NOW + 40);
  assert.deepEqual(getQuiz(d, PERSP).questions, before[PERSP].questions);
  /* 备份表只加不改:每次改动一行 */
  assert.equal((d.prepare('SELECT COUNT(*) AS n FROM tr_quiz_bak').get() as { n: number }).n, 4 + 2 + 3);
});

test('一次上传一个事务:写到一半出错,前面写进去的也退回来,备份也不留', async () => {
  const rows = [[zhOf(MODEL), '事务题 1', '甲', '乙', '', '', 'A'], [zhOf('led.s2.quiz'), '事务题 2', '甲', '乙', '', '', 'A']];
  const before = snap();
  d.exec("CREATE TEMP TRIGGER boom084 BEFORE UPDATE ON tr_quiz WHEN NEW.key = 'led.s2.quiz' BEGIN SELECT RAISE(ABORT, 'boom'); END");
  try {
    await assert.rejects(async () => S.saveUpload(PD, file(await xlsx(rows)), { mode: 'append' }, NOW), /boom/);
  } finally { d.exec('DROP TRIGGER boom084'); }
  assert.equal(snap(), before, '实体模型那一份也没有写进去');
  const r = await S.saveUpload(PD, file(await xlsx(rows)), { mode: 'append' }, NOW);
  assert.equal(r.added, 2);
  assert.deepEqual([count(MODEL), count('led.s2.quiz')], [9, 9]);
});

test('验收 8 · 已经通过的测验还是通过;综合笔试的题目快照、考过的记录都没有变', () => {
  assert.equal(passedPersp(), true, '效果图题库整份换过又恢复过,Alice 还是通过');
  const exam = d.prepare('SELECT qs FROM tr_exam').all() as { qs: string }[];
  assert.equal(exam.length, 1);
  assert.equal(JSON.parse(exam[0].qs).length, 2);
  assert.equal((d.prepare("SELECT COUNT(*) AS n FROM tr_assess WHERE user = 'Alice' AND key = ? AND status = 'passed'").get(PERSP) as { n: number }).n, 1);
});

test('验收 8(续)· 题库换掉的那一刻也一样:换之前、换之后各看一次', async () => {
  const keep = ['tr_assess', 'tr_passes', 'tr_exam'].map(table).join('\n');
  await S.saveUpload(PD, file(await xlsx([[zhOf(PERSP), '换掉以后的唯一一题', '甲', '乙', '', '', 'A']])), { mode: 'replace', confirm: true }, NOW + 50);
  assert.equal(count(PERSP), 1);
  assert.equal(passedPersp(), true, '通过了的不用重考');
  assert.equal(['tr_assess', 'tr_passes', 'tr_exam'].map(table).join('\n'), keep);
  S.restoreBackup(PD, S.listBackups(PD, NOW).find((x) => x.key === PERSP)!.id, NOW + 60);
  assert.equal(count(PERSP), 11);
});

test('验收 9 · PM(包括 Senior PM)、Engineer、Sales:下载模板、预览、保存、看备份、恢复都是 403,数据没有变化;PD / BD / FW 可以', async () => {
  act(PD, { op: 'setPmLevel', user: 'JM', level: 'senior' }, NOW);
  const f = file(await xlsx(TEN()));
  const bakId = S.listBackups(PD, NOW)[0].id;
  const before = snap();
  for (const who of [JM, ALICE, DYLAN, CANDY]) {
    const calls: [string, () => unknown][] = [
      ['模板', () => S.templateXlsx(who, 'zh', NOW)], ['预览', () => S.previewUpload(who, f, 'append', NOW)],
      ['保存', () => S.saveUpload(who, f, { mode: 'append', skipBad: true }, NOW)], ['整份替换', () => S.saveUpload(who, f, { mode: 'replace', skipBad: true, confirm: true }, NOW)],
      ['看备份', () => S.listBackups(who, NOW)], ['恢复', () => S.restoreBackup(who, bakId, NOW)],
    ];
    for (const [name, fn] of calls) {
      assert.equal(await code(fn), 403, `${who.name} ${name}`);
      const m = await msg(fn);
      assert.match(m, /只有 PD \/ BD/); assert.ok(bi(m), m);
    }
    assert.equal(bundle(who, NOW).me.quiz, false, `${who.name} 页面上没有题库的按钮`);
  }
  assert.equal(snap(), before);
  for (const who of [PD, BD, FW]) {
    assert.equal(await code(() => S.templateXlsx(who, 'zh', NOW)), 200, who.name);
    assert.equal(await code(() => S.previewUpload(who, f, 'append', NOW)), 200, who.name);
    assert.equal(await code(() => S.listBackups(who, NOW)), 200, who.name);
    assert.equal(bundle(who, NOW).me.quiz, true);
  }
  assert.equal(snap(), before);
});

test('只加了一张表 tr_quiz_bak;tr_quiz 的字段没有变;原来的「导入题库(68 题)」和手动维护照常', () => {
  const cols = (t: string) => (d.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  assert.deepEqual(cols('tr_quiz'), ['key', 'questions', 'pass_score', 'updated_at', 'updated_by']);
  assert.deepEqual(cols('tr_quiz_bak'), ['id', 'batch', 'key', 'kind', 'questions', 'had', 'n_before', 'n_after', 'file', 'at', 'by']);
  const r = act(PD, { op: 'importBank' }, NOW).result as { imported: string[]; skipped: string[] };
  assert.deepEqual([r.imported.length, r.skipped.length], [0, 8], '已经有题的不动');
  const b = bundle(PD, NOW);
  assert.equal(b.bank[PERSP], 11); assert.equal(b.quizInfo[SOP].n, 2);
  assert.ok(!('quizBak' in b), '培训页的数据包没有加东西');
});
