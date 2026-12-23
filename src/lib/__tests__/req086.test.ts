/* REQ-086 · 7 个业务以外,PD / BD 可以再加培训业务(多一条路径、矩阵多一列、多一份题库)。
   验收(文档 §3)逐条:
   ① PD 加「灯箱 / Lightbox」:开路径的业务里马上有;能力矩阵多一列;题库多一份「灯箱 小测验」(REQ-084 的 Excel 模板下拉里也有);路径 3 关可以编辑;
   ② 关 2 选两篇知识库文档、出 3 道题;给 Alice 开灯箱路径:读完、考过小测验 → 矩阵里灯箱自动到「了解」;
   ③ 关 3-1「跟项目」可以关联她是跟项目成员的任何一个项目(角色要求不变;原来 7 个业务的规则不变);
   ④ 新人期的人:轮岗、转正条件仍然是原来 7 个;综合笔试抽到的题里没有灯箱的题;自评问卷仍然 7 项;定级只认 7 个;
   ⑤ 派项目限制:只有灯箱级别的人,指定为负责 PM 时的检查结果和加灯箱之前一样;
   ⑥ 重名不能加;有人学过以后不能删、只能停用;停用后不能再开,已经开的继续;原来 7 个不能改名 / 停用 / 删除;改名;
   ⑦ PM 账号调添加、改名、停用、删除都是 403(JM 带教人也是);
   ⑧ 原来 7 个业务的路径、题库、综合笔试不受影响;新文案中英两套;晋级条件可以选到新业务;REQ-081 的 8 个动作新业务也有;
   ⑨ 回退脚本在测试库跑一遍:新业务和它的数据没有了,其他不变。
   测试数据:导入过 68 题的题库、有带教人的 PM(Alice,不在新人期)、新人期的 Ben、只有新业务级别的 Skye、知识库文档、带跟项目 / 协助成员的项目。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import ExcelJS from 'exceljs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-086-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, insertProject } = await import('../../server/db.ts');
const { TrainError, act, bundle, quizForLearner } = await import('../../server/train062.ts');
const { getConfig, readBizx, markRead, viewOf, levelsOf, skillLog, cleanPart, quizInfo, getQuiz, getPositions } = await import('../../server/trainStore.ts');
const SK = await import('../../server/skill081.ts');
const X84 = await import('../../server/train084.ts');
const { X_HEADS, X_SHEET, bankList } = await import('../train084.ts');
const { TRAIN_BIZ_KEYS, bizLabel, coverageGaps, defaultBizStages, ownerGate, promoChecklist } = await import('../train.ts');
const { BANK_SETS, examTotal } = await import('../train068.ts');
const B = await import('../biz086.ts');
const { createDoc } = await import('../../server/kb.ts');
const { newProject } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
type Project = import('../types.ts').Project;
type XBizRow = import('../biz086.ts').XBizRow;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = (name: string, role: 'director' | 'bd' | 'pm' | 'member' | 'sales') => ({ name, role });
const PD = U('PD', 'director'), FW = U('FW', 'director'), BD = U('BD', 'bd');
const JM = U('JM', 'pm');          // Senior PM,Alice 和 Ben 的带教人
const ALICE = U('Alice', 'pm');    // PM,不在新人期,带教人 JM
const BEN = U('Ben', 'pm');        // 新人期
const SKYE = U('Skye', 'pm');      // 只会有新业务的级别
const CANDY = U('Candy', 'sales');
for (const u of [PD, FW, BD, JM, ALICE, BEN, SKYE, CANDY]) createUser(`t086_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);

const NOW = Date.now();
const TODAY = localDay(new Date(NOW));
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof TrainError ? e.status : 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: typeof PD, b: Record<string, unknown>, at = NOW) => act(me, b, at);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
let seq = 0;
function proj(svcs: string[], owner: string, trainees: { name: string; mode: 'shadow' | 'assist' }[] = []): Project {
  const p = newProject({ name: `P${++seq}-${svcs.join('+')}`, client: 'C', services: svcs, start: TODAY, owners: [owner] } as never);
  p.trainees = trainees;
  insertProject(p);
  return p;
}
/* 比内容(不比字段的先后:REQ-068 起 PD 保存一次路径,字段顺序会按清洗的顺序排,内容一样) */
const canon = (x: unknown) => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v));
const cfg7 = () => canon(TRAIN_BIZ_KEYS.map((k) => getConfig(d).biz[k]));
const sevenBanks = () => JSON.stringify(bankList(getConfig(d)).filter((b) => !B.isBizxKey(b.key.split('.')[0])));
async function xlsx(rows: string[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(X_SHEET);
  ws.addRow([...X_HEADS]);
  for (const r of rows) ws.addRow(r);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
async function dropdown(user: typeof PD, lang: 'zh' | 'en') {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await X84.templateXlsx(user, lang, NOW)) as never);
  const ws = wb.getWorksheet('题库')!, hp = wb.getWorksheet('说明')!;
  const m = /\$A\$(\d+):\$A\$(\d+)$/.exec(String(ws.getCell('A2').dataValidation.formulae[0]))!;
  const names: string[] = [];
  for (let r = Number(m[1]); r <= Number(m[2]); r++) names.push(hp.getCell(`A${r}`).text);
  return names;
}

let K = '';            // 灯箱的 key
let D1 = '', D2 = '';  // 关 2 选的两篇知识库文档
const before = { cfg7: '', banks: '', cfgRows: '', exam: 0 };
const ALL_MSGS: string[] = [];
const keep = (m: string) => { ALL_MSGS.push(m); return m; };

test('准备:导入过的题库、带教关系、新人期、知识库文档', () => {
  for (const [who, lv] of [['JM', 'senior'], ['Alice', 'pm'], ['Ben', 'coord'], ['Skye', 'pm']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const who of ['Alice', 'Ben']) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: 'JM' })), 200);
  assert.equal(status(() => run(BD, { op: 'startNovice', user: 'Ben' })), 200);
  run(PD, { op: 'importBank' });
  D1 = createDoc({ title: '灯箱安装规范', body: '灯片、灯管、安装高度' }, 'PD').id;
  D2 = createDoc({ title: '灯箱验收清单', body: '亮度、色温、接缝' }, 'PD').id;
  createDoc({ title: '别的文档', body: 'x' }, 'PD');
  before.cfg7 = cfg7();
  before.banks = sevenBanks();
  before.cfgRows = JSON.stringify(d.prepare('SELECT key, value FROM tr_config ORDER BY key').all());
  before.exam = examTotal(getConfig(d).exit.exam);
  assert.equal(readBizx(d).length, 0);
  assert.deepEqual(getConfig(d).bizx, []);
});

test('验收 ① · PD 加「灯箱 / Lightbox」:业务、矩阵一列、题库一份、3 关标准路径;只多 tr_config 的 bizx 一行', async () => {
  const x = run(PD, { op: 'bizAdd', zh: ' 灯箱 ', en: 'Lightbox' }).result as XBizRow;
  K = x.key;
  assert.ok(B.isBizxKey(K), K);
  assert.ok(!B.RESERVED_KEYS.has(K));
  const cfg = getConfig(d);
  assert.deepEqual(cfg.bizx, [{ key: K, zh: '灯箱', en: 'Lightbox' }]);
  /* 别的配置一行没动 */
  assert.equal(JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key <> 'bizx' ORDER BY key").all()), before.cfgRows);
  /* 3 关:和 7 个业务的结构一样;关 2 是「读资料(PD / BD 选文档)+ 小测验」,没有板块阅读 */
  const st = cfg.biz[K];
  assert.deepEqual(st.map((s) => s.id), ['s2', 's3', 's4']);
  assert.deepEqual(st[0].steps.map((s) => [s.id, s.kind, s.docIds]), [['read', 'doc', []]]);
  assert.deepEqual(st[0].gate.map((s) => [s.id, s.kind, s.zh, s.en]), [['quiz', 'quiz', '灯箱 小测验', 'Lightbox quiz']]);
  const shape = (ss: typeof st) => ss.map((s) => [s.id, s.dueDay, s.steps.map((x) => [x.id, x.kind, x.project || '']), s.gate.map((x) => [x.id, x.kind, x.rubric || ''])]);
  assert.deepEqual(shape(st.slice(1)), shape(defaultBizStages('persp').slice(1)), '关 3-1、3-2 和 7 个业务一样:跟项目 + 模拟接 brief + 模拟写邮件;协助 + 独立带 + 复盘讲解');
  assert.deepEqual([st[0].upZh, st[1].upZh, st[2].upZh], ['灯箱 → 了解', '灯箱 → 可协助', '灯箱 → 可独立']);
  /* 名字:页面、服务端都认得 */
  assert.equal(bizLabel(K, 'zh'), '灯箱'); assert.equal(bizLabel(K, 'en'), 'Lightbox');
  /* 能力矩阵多一列,排在 7 个后面 */
  const b = bundle(PD, NOW);
  for (const r of b.matrix!) assert.deepEqual(Object.keys(r.levels), [...TRAIN_BIZ_KEYS, K], r.name);
  /* 「路径与评分表」顶部:还没出题、还没选文档 */
  assert.ok(b.warn.noquiz.includes(`${K}.s2.quiz`));
  assert.ok(b.warn.empty.includes(`${K}.s2.read`));
  /* 题库多一份「灯箱 小测验」;REQ-084 模板的下拉里也有(中英文) */
  const bank = bankList(cfg).find((y) => y.key === `${K}.s2.quiz`)!;
  assert.deepEqual([bank.zh, bank.en], ['灯箱 小测验', 'Lightbox quiz']);
  assert.ok((await dropdown(PD, 'zh')).includes('灯箱 小测验'), 'Excel 模板的下拉里有灯箱');
  assert.ok((await dropdown(BD, 'en')).includes('Lightbox quiz'));
  assert.equal(sevenBanks(), before.banks, '原来的题库一份没变');
  /* 带教人(开路径的人)拿到的配置里有灯箱的名字 —— 「选业务」下拉里马上有 */
  assert.deepEqual(bundle(JM, NOW).config.bizx.map((y) => y.key), [K]);
  /* 路径可以编辑:改关 3-1 的天数和步骤文字;原来 7 个业务的路径不变 */
  const draft = JSON.parse(JSON.stringify(cfg.biz));
  draft[K][1].dueDay = 60;
  draft[K][1].steps[0].zh = '跟 1 个灯箱项目(看安装和验收)';
  assert.equal(status(() => run(PD, { op: 'config', part: 'biz', value: draft })), 200);
  const c2 = getConfig(d);
  assert.equal(c2.biz[K][1].dueDay, 60);
  assert.equal(c2.biz[K][1].steps[0].zh, '跟 1 个灯箱项目(看安装和验收)');
  assert.equal(readBizx(d)[0].stages[1].dueDay, 60, '存在 bizx 那一行里');
  assert.equal(cfg7(), before.cfg7, '7 个业务的路径没变');
});

test('验收 ② · 关 2 选两篇文档 + 3 道题(用 Excel 上传);Alice 读完、考过 → 灯箱自动到「了解」', async () => {
  const draft = JSON.parse(JSON.stringify(getConfig(d).biz));
  draft[K][0].steps[0].docIds = [D1, D2, D1, ''];
  run(PD, { op: 'config', part: 'biz', value: draft });
  assert.deepEqual(getConfig(d).biz[K][0].steps[0].docIds, [D1, D2], '去重、去空');
  /* 3 道题:REQ-084 的 Excel 上传认得新业务的题库 */
  const rows = [1, 2, 3].map((n) => ['灯箱 小测验', `灯箱第 ${n} 题`, '对的', '错的', '', '', 'A', `Lightbox question ${n}`, 'Right', 'Wrong', '', '']);
  const file = { name: '灯箱题库.xlsx', buf: await xlsx(rows) };
  const p = await X84.previewUpload(PD, file, 'append', NOW);
  assert.deepEqual(p.banks.map((x) => [x.key, x.add]), [[`${K}.s2.quiz`, 3]]);
  await X84.saveUpload(PD, file, { mode: 'append', expect: p.expect }, NOW);
  assert.equal(quizInfo(d)[`${K}.s2.quiz`].n, 3);
  const w = bundle(PD, NOW).warn;
  assert.ok(!w.noquiz.includes(`${K}.s2.quiz`) && !w.empty.includes(`${K}.s2.read`), '出了题、选了文档,不再标红');
  /* 带教人 JM 给 Alice 开灯箱路径 */
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Alice', biz: K })), 200);
  let v = viewOf(d, 'Alice', NOW);
  const s2 = v.stages.find((s) => s.key === `${K}.s2`)!;
  assert.equal(s2.status, 'open');
  const read = s2.steps[0];
  assert.equal(read.state, 'todo');
  assert.deepEqual(read.docs!.map((x) => [x.title, x.read]), [['灯箱安装规范', false], ['灯箱验收清单', false]]);
  const mine = bundle(ALICE, NOW);
  assert.ok(mine.config.biz[K], '「我的培训」拿得到灯箱的路径');
  assert.ok(mine.mine!.stages.some((s) => s.track === K));
  assert.deepEqual(Object.keys(mine.myLevels!), [...TRAIN_BIZ_KEYS, K], '「我的培训」里自己的级别也多一项');
  /* 两篇都打开过才能勾 */
  assert.equal(status(() => run(ALICE, { op: 'mark', key: `${K}.s2.read`, done: true })), 400);
  two(keep(msg(() => run(ALICE, { op: 'mark', key: `${K}.s2.read`, done: true }))));
  markRead(d, 'Alice', D1, NOW);
  assert.equal(status(() => run(ALICE, { op: 'mark', key: `${K}.s2.read`, done: true })), 400);
  markRead(d, 'Alice', D2, NOW);
  assert.equal(status(() => run(ALICE, { op: 'mark', key: `${K}.s2.read`, done: true })), 200);
  assert.equal(viewOf(d, 'Alice', NOW).stages.find((s) => s.key === `${K}.s2`)!.steps[0].state, 'done');
  /* 小测验:学员拿到的题不带答案;答错不升级,答对 → 「了解」 */
  const q = quizForLearner(ALICE, `${K}.s2.quiz`, NOW);
  assert.equal(q.questions.length, 3);
  assert.ok(q.questions.every((x) => x.answer.length === 0));
  const ids = getQuiz(d, `${K}.s2.quiz`).questions.map((x) => x.id);
  const wrong = run(ALICE, { op: 'quiz', key: `${K}.s2.quiz`, answers: Object.fromEntries(ids.map((id) => [id, ['B']])) }).result as { passed: boolean };
  assert.equal(wrong.passed, false);
  assert.equal(levelsOf(d, 'Alice')[K] || 0, 0);
  const right = run(ALICE, { op: 'quiz', key: `${K}.s2.quiz`, answers: Object.fromEntries(ids.map((id) => [id, ['A']])) }).result as { passed: boolean };
  assert.equal(right.passed, true);
  assert.equal(levelsOf(d, 'Alice')[K], 1, '灯箱自动到「了解」');
  const log = skillLog(d, 'Alice').find((r) => r.biz === K)!;
  assert.deepEqual([log.from_level, log.to_level, log.source, log.ref], [0, 1, 'auto', `${K}.s2`], '升级记录照常记');
  assert.equal(bundle(PD, NOW).matrix!.find((r) => r.name === 'Alice')!.levels[K], 1);
  v = viewOf(d, 'Alice', NOW);
  assert.equal(v.stages.find((s) => s.key === `${K}.s3`)!.status, 'open', '关 3-1 解锁');
});

test('验收 ③ · 关 3-1「跟项目」可以关联她是跟项目成员的任何项目;角色要求不变;原来 7 个业务还是要项目里有这个业务', () => {
  const pLed = proj(['led'], 'Skye', [{ name: 'Alice', mode: 'shadow' }]);
  const pCgi = proj(['cgi'], 'Skye', [{ name: 'Alice', mode: 'shadow' }]);
  const pAni = proj(['ani'], 'Skye', [{ name: 'Alice', mode: 'assist' }]);
  assert.deepEqual(bundle(ALICE, NOW).myProjects.shadow.map((p) => p.id).sort(), [pLed.id, pCgi.id].sort());
  const key = `${K}.s3.shadow`;
  /* 不是跟项目成员的项目不行(角色要求不变) */
  assert.equal(status(() => run(ALICE, { op: 'submitTask', key, note: '跟了', project: pAni.id })), 400);
  assert.match(keep(msg(() => run(ALICE, { op: 'submitTask', key, note: '跟了', project: pAni.id }))), /要关联一个你是「跟项目」成员的项目/);
  two(keep(msg(() => run(ALICE, { op: 'submitTask', key, note: '跟了', project: pAni.id }))));
  /* LED 项目(和灯箱没有对应关系)也可以 */
  assert.equal(status(() => run(ALICE, { op: 'submitTask', key, note: '跟了 LED 项目的灯箱部分', project: pLed.id })), 200);
  const a = viewOf(d, 'Alice', NOW).stages.find((s) => s.key === `${K}.s3`)!.steps[0].history.at(-1)!;
  assert.equal(a.project, pLed.id);
  assert.equal(status(() => run(JM, { op: 'reviewTask', id: a.id, ok: true, comment: '可以' })), 200);
  assert.equal(viewOf(d, 'Alice', NOW).stages.find((s) => s.key === `${K}.s3`)!.steps[0].state, 'done');
  /* 原来 7 个业务:还是要项目里有这个业务 */
  run(PD, { op: 'setLevel', user: 'Alice', biz: 'persp', level: 1, reason: '做过效果图' });
  run(JM, { op: 'openTrack', user: 'Alice', biz: 'persp' });
  assert.equal(viewOf(d, 'Alice', NOW).stages.find((s) => s.key === 'persp.s3')!.status, 'open');
  assert.equal(status(() => run(ALICE, { op: 'submitTask', key: 'persp.s3.shadow', note: 'x', project: pLed.id })), 400);
  assert.match(msg(() => run(ALICE, { op: 'submitTask', key: 'persp.s3.shadow', note: 'x', project: pLed.id })), /这个项目里没有这个业务/);
  assert.equal(status(() => run(ALICE, { op: 'submitTask', key: 'persp.s3.shadow', note: 'x', project: pCgi.id })), 200);
});

test('验收 ④ · 新人期:轮岗、转正条件、自评问卷、定级还是 7 个;综合笔试抽到的题里没有灯箱的', () => {
  assert.equal(status(() => run(PD, { op: 'openTrack', user: 'Ben', biz: K })), 200);
  let v = viewOf(d, 'Ben', NOW);
  assert.deepEqual(v.rotation, [...TRAIN_BIZ_KEYS], '轮岗还是 7 个');
  assert.ok(v.stages.some((s) => s.key === `${K}.s2`), '灯箱路径开了');
  assert.deepEqual(v.exit!.rotation.map((r) => r.biz), [...TRAIN_BIZ_KEYS], '全业务轮岗那张表里没有灯箱');
  /* 自评问卷:交上来带了灯箱也只存 7 个 */
  run(BEN, { op: 'mark', key: 's0.self', done: true, answers: { persp: 'done', [K]: 'led' } });
  const self = JSON.parse((d.prepare("SELECT data FROM tr_marks WHERE user = 'Ben' AND key = 's0.self'").get() as { data: string }).data);
  assert.deepEqual(Object.keys(self), [...TRAIN_BIZ_KEYS]);
  /* 定级:只认 7 个 */
  run(JM, { op: 'signTask', user: 'Ben', key: 's0.talk', comment: '聊过' });
  for (const step of ['probe', 'case']) run(PD, { op: 'placeSkip', user: 'Ben', step, reason: '测试：REQ-093 的第 2、3 步先跳过' });   // REQ-093:定级前这两步要做完或被 PD / BD 跳过
  run(JM, { op: 'placement', user: 'Ben', bizs: [K, 'persp', 'anim'], levels: { [K]: 2, persp: 1, anim: 0 } });
  assert.deepEqual(JSON.parse((d.prepare("SELECT bizs FROM tr_placement WHERE user = 'Ben'").get() as { bizs: string }).bizs), ['persp', 'anim']);
  /* 转正条件:灯箱「可独立」不算 */
  run(PD, { op: 'setLevel', user: 'Ben', biz: K, level: 3, reason: '以前在别的公司做过灯箱' });
  v = viewOf(d, 'Ben', NOW);
  const checks = Object.fromEntries(v.exit!.checks.map((c) => [c.id, c]));
  assert.deepEqual([checks.all7.got, checks.all7.need, checks.oneIndep.got], [1, 7, 0], '7 个里只有效果图到了「了解」;灯箱的「可独立」不算');
  /* 让 Ben 满足出关条件,开考:抽到的题只来自通用 + 原来 7 个业务 */
  for (const k of TRAIN_BIZ_KEYS) run(PD, { op: 'setLevel', user: 'Ben', biz: k, level: k === 'persp' ? 3 : k === 'anim' ? 2 : 1, reason: '测试' });
  const cfg = getConfig(d);
  for (const m of cfg.modules) run(JM, { op: 'moduleScore', user: 'Ben', module: m.id, scores: m.rubric.items.map(() => ({ s: 5, c: '' })) });
  /* REQ-091:出关前提从「3 个必修模块通过」改成「管理模块 M0、M3、M5、M7 通过」(过关检查 + 实操任务评分) */
  assert.equal(viewOf(d, 'Ben', NOW).exit!.unlocked, false, '只有实操任务评分还不够');
  for (const m of ['M0', 'M3', 'M5', 'M7']) run(JM, { op: 'modCheck', user: 'Ben', mod: m, result: 'pass', basis: '测试:对照过关标准看过' });
  assert.equal(viewOf(d, 'Ben', NOW).exit!.unlocked, true);
  const ex = run(BEN, { op: 'examStart' }).result as { questions: { id: string; set: string }[] };
  const sets = new Set(ex.questions.map((q) => q.set));
  assert.ok(!sets.has(K), '没有灯箱的题');
  assert.ok([...sets].every((s) => BANK_SETS.includes(s)));
  assert.equal(ex.questions.length, before.exam, '题数还是 通用 + 7 个业务');
  assert.deepEqual(BANK_SETS, ['G', ...TRAIN_BIZ_KEYS]);
});

test('验收 ⑤ · 派项目限制:只有灯箱级别的人,指定为负责 PM 时的检查结果和加灯箱之前一样', () => {
  run(PD, { op: 'setLevel', user: 'Skye', biz: K, level: 3, reason: '灯箱老手' });
  const lv = levelsOf(d, 'Skye');
  assert.deepEqual(lv, { [K]: 3 });
  for (const svcs of [['cgi'], ['led', 'ani'], ['lightbox'], []]) {
    for (const on of [true, false]) {
      assert.deepEqual(ownerGate({ name: 'Skye', role: 'pm', svcs, levels: lv, on }), ownerGate({ name: 'Skye', role: 'pm', svcs, levels: {}, on }), `${svcs} ${on}`);
    }
    assert.deepEqual(coverageGaps(svcs, [{ name: 'Skye', role: 'pm', levels: lv }]), coverageGaps(svcs, [{ name: 'Skye', role: 'pm', levels: {} }]));
  }
  assert.equal(ownerGate({ name: 'Skye', role: 'pm', svcs: ['cgi'], levels: lv, on: true }).kind, 'below');
});

test('验收 ⑥ · 重名不能加;有人学过不能删、只能停用;停用后不能再开,已经开的继续;原来 7 个不能动;改名', () => {
  for (const [zh, en] of [['灯箱', ''], ['灯 箱', 'Box'], ['ＬＩＧＨＴＢＯＸ', ''], ['新业务', 'lightbox'], ['效果图', ''], ['Perspectives', ''], ['总览 / 通用', ''], ['', 'Only English'], ['一二三四五六七八九十一二三四五六七八九十一', ''], ['新业务', 'x'.repeat(41)]]) {
    assert.equal(status(() => run(PD, { op: 'bizAdd', zh, en })), 400, `${zh} / ${en}`);
    two(keep(msg(() => run(PD, { op: 'bizAdd', zh, en }))));
  }
  assert.equal(readBizx(d).length, 1);
  /* 正好 20 个字可以;没人用过的可以删(连同存过 0 题的空题库那一行) */
  const t20 = run(PD, { op: 'bizAdd', zh: '一二三四五六七八九十一二三四五六七八九十' }).result as XBizRow;
  assert.equal(t20.en, t20.zh, 'English 不填 = 用中文名');
  d.prepare('INSERT INTO tr_quiz (key, questions, updated_at) VALUES (?, ?, ?)').run(`${t20.key}.s2.quiz`, '[]', NOW);
  assert.equal(status(() => run(BD, { op: 'bizDel', key: t20.key })), 200);
  assert.deepEqual(readBizx(d).map((x) => x.key), [K]);
  assert.equal(d.prepare('SELECT 1 FROM tr_quiz WHERE key LIKE ?').get(`${t20.key}.%`), undefined);
  /* 题库有题、晋级条件用到了:不能删 */
  const tq = run(PD, { op: 'bizAdd', zh: '展板', en: 'Display boards' }).result as XBizRow;
  d.prepare('INSERT INTO tr_quiz (key, questions, updated_at) VALUES (?, ?, ?)').run(`${tq.key}.s2.quiz`, JSON.stringify([{ id: 'q1', kind: 'single', q: '?', options: [], answer: [] }]), NOW);
  assert.match(keep(msg(() => run(PD, { op: 'bizDel', key: tq.key }))), /题库里有 1 题/);
  d.prepare('DELETE FROM tr_quiz WHERE key LIKE ?').run(`${tq.key}.%`);
  /* 灯箱:有人学过 → 不能删,写明原因 */
  assert.equal(status(() => run(PD, { op: 'bizDel', key: K })), 400);
  const why = keep(msg(() => run(PD, { op: 'bizDel', key: K })));
  two(why);
  for (const re of [/不能删/, /人在这个业务上有级别/, /人开了这条路径/, /学习 \/ 评估记录/, /题库里有 3 题/, /可以停用/]) assert.match(why, re);
  /* 停用:不能再开;已经开了的 Alice 继续做(关 3-1 约模拟演练);矩阵里这一列留着 */
  assert.equal(status(() => run(PD, { op: 'bizOff', key: K })), 200);
  assert.equal(getConfig(d).bizx.find((x) => x.key === K)!.off, true);
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Skye', biz: K })), 400);
  two(keep(msg(() => run(PD, { op: 'openTrack', user: 'Skye', biz: K }))));
  assert.equal(status(() => run(ALICE, { op: 'book', key: `${K}.s3.brief`, note: '下周二' })), 200, '已经开的路径还能继续');
  assert.ok(bundle(PD, NOW).matrix!.every((r) => K in r.levels), '矩阵里这一列还在');
  assert.equal(status(() => run(PD, { op: 'setLevel', user: 'Skye', biz: K, level: 2, reason: '停用了也能调' })), 200);
  /* 重新启用 */
  assert.equal(status(() => run(PD, { op: 'bizOff', key: K, off: false })), 200);
  assert.equal(getConfig(d).bizx.find((x) => x.key === K)!.off, undefined);
  assert.equal(status(() => run(JM, { op: 'openTrack', user: 'Skye', biz: K })), 403, 'Skye 不是 JM 带的:原来的权限');
  assert.equal(status(() => run(PD, { op: 'openTrack', user: 'Skye', biz: K })), 200, '启用后又能开');
  /* 原来 7 个业务不能改名、停用、删除 */
  for (const op of ['bizRename', 'bizOff', 'bizDel']) {
    assert.equal(status(() => run(PD, { op, key: 'persp', zh: '效果图 2' })), 400, op);
    two(keep(msg(() => run(PD, { op, key: 'persp', zh: '效果图 2' }))));
  }
  /* 改名:名字、路径文字、题库名跟着换;不能改成已有的名字 */
  assert.equal(status(() => run(FW, { op: 'bizRename', key: K, zh: '展板', en: '' })), 400);
  assert.equal(status(() => run(FW, { op: 'bizRename', key: K, zh: '灯箱系统', en: 'Lightbox system' })), 200);
  const cfg = getConfig(d);
  assert.equal(bizLabel(K, 'zh'), '灯箱系统'); assert.equal(bizLabel(K, 'en'), 'Lightbox system');
  assert.deepEqual(cfg.biz[K][0].gate.map((x) => [x.zh, x.en]), [['灯箱系统 小测验', 'Lightbox system quiz']]);
  assert.equal(cfg.biz[K][0].upZh, '灯箱系统 → 了解');
  assert.equal(cfg.biz[K][1].steps[0].zh, '跟 1 个灯箱系统项目(看安装和验收)', 'PD 改过的文字里的名字也换了');
  assert.equal(cfg.biz[K][1].dueDay, 60, '改过的天数不变');
  assert.equal(getQuiz(d, `${K}.s2.quiz`).questions.length, 3, '题还在');
  assert.equal(levelsOf(d, 'Alice')[K], 1, '级别还在');
  /* 停用 / 删除 展板,留下一个停用的业务给回退脚本 */
  assert.equal(status(() => run(PD, { op: 'bizOff', key: tq.key })), 200);
});

test('验收 ⑦ · PM(含带教人 JM)、销售调加、改名、停用、删除都是 403;FW / BD 可以', () => {
  for (const who of [JM, ALICE, SKYE, CANDY]) {
    for (const op of ['bizAdd', 'bizRename', 'bizOff', 'bizDel']) {
      assert.equal(status(() => run(who, { op, key: K, zh: '新的' })), 403, `${who.name} ${op}`);
    }
  }
  two(keep(msg(() => run(JM, { op: 'bizAdd', zh: '新的' }))));
  assert.equal(getConfig(d).bizx.find((x) => x.key === K)!.zh, '灯箱系统', '没被改');
  const b = bundle(JM, NOW);
  assert.equal(b.me.admin, false, '带教人不是 PD / BD:页面上不给「+ 添加业务…」');
});

test('验收 ⑧ · 原来 7 个业务不受影响;晋级条件可以选新业务;REQ-081 的 8 个动作新业务也有;文案中英两套', () => {
  assert.equal(cfg7(), before.cfg7, '7 个业务的路径');
  assert.equal(sevenBanks(), before.banks, '7 个业务的题库(和通用、关 1)');
  assert.equal(examTotal(getConfig(d).exit.exam), before.exam);
  /* 晋级条件:矩阵条件可以选到新业务;旧的清洗(不传新业务)会把它去掉 */
  const positions = getPositions(d);
  const promo = getConfig(d).promo.map((p) => (p.from === 'pm' ? { ...p, matrix: [...p.matrix, { bizs: [K, 'persp'], level: 3, need: 1 }] } : p));
  const kept = cleanPart('promo', promo, positions, [K]) as typeof promo;
  assert.deepEqual(kept.find((p) => p.from === 'pm')!.matrix.at(-1), { bizs: [K, 'persp'], level: 3, need: 1 });
  assert.deepEqual((cleanPart('promo', promo, positions) as typeof promo).find((p) => p.from === 'pm')!.matrix.at(-1)!.bizs, ['persp']);
  assert.equal(status(() => run(PD, { op: 'config', part: 'promo', value: promo })), 200);
  const p = getConfig(d).promo.find((x) => x.from === 'pm')!;
  const items = promoChecklist(p, { levels: levelsOf(d, 'Skye'), menteesDone: 0, manual: {} });
  const it = items.find((x) => x.zh.includes('灯箱系统'))!;
  assert.ok(it && it.en.includes('Lightbox system'), '条件里显示新业务的名字');
  assert.equal(it.met, false);
  assert.ok(bundle(PD, NOW).matrix!.find((r) => r.name === 'Skye')!.promo!.items.some((x) => x.zh.includes('灯箱系统')));
  assert.match(keep(msg(() => run(PD, { op: 'bizDel', key: K }))), /条晋级条件用到了它/);
  /* REQ-081:带教人给 Alice 的灯箱点动作 */
  SK.skillAct(d, JM, { op: 'set', user: 'Alice', biz: K, act: 1, level: 2 }, NOW);
  assert.equal(SK.skillBundle(d, JM).people.Alice.cells[K].acts[0], 2);
  assert.throws(() => SK.skillAct(d, JM, { op: 'set', user: 'Alice', biz: 'xzzzzz', act: 1, level: 2 }, NOW), /业务不对/);
  /* 新文案中英两套(上面收集的所有错误提示) */
  assert.ok(ALL_MSGS.length >= 15);
  for (const m of ALL_MSGS) two(m);
  for (const m of [B.checkBizName([], '', ''), B.checkBizName([], 'x'.repeat(21), ''), B.checkBizName([], '效果图', '')]) { assert.ok(m && CJK.test(m.zh) && !CJK.test(m.en)); }
  for (const w of B.delBlockers({ levels: 1, tracks: 1, records: 1, quiz: 1, acts: 1, promo: 1 })) assert.ok(CJK.test(w.zh) && !CJK.test(w.en) && /[A-Za-z]/.test(w.en));
});

test('key 的规则:x + 5 位小写字母数字,不和 7 个业务、G、overview、other、main、已有的撞', () => {
  let i = 0;
  const seqRnd = () => [0, 0, 0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5][i++ % 10];
  assert.equal(B.newBizKey(['x00000'], seqRnd), 'xiiiii');
  for (const k of [...TRAIN_BIZ_KEYS, 'G', 'overview', 'other', 'main', 'x1234', 'x12345.', 'X12345']) assert.equal(B.isBizxKey(k), false, k);
  for (let n = 0; n < 200; n++) { const k = B.newBizKey([]); assert.ok(B.isBizxKey(k), k); }
});

test('验收 ⑨ · 回退脚本:新业务和它的数据没有了,其他不变;再跑一次没事', async () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const rdir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-086-rb-'));
  const copy = path.join(rdir, 'audax.db');
  await d.backup(copy);
  const runScript = (...a: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req086-rollback.ts', copy, ...a], { cwd: root, env: { ...process.env, AUDAX_DATA_DIR: rdir }, encoding: 'utf8' });
  const keys = readBizx(d).map((x) => x.key);
  assert.equal(keys.length, 2);
  const mine = (t: string, r: Record<string, unknown>) => keys.some((k) => (t === 'tr_config' ? r.key === 'bizx' : r.biz === k || String(r.key || '').startsWith(`${k}.`)));
  const dump = (db: InstanceType<typeof Database>) => Object.fromEntries((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[])
    .map((t) => [t.name, db.prepare(`SELECT * FROM ${t.name}`).all() as Record<string, unknown>[]]));
  let c = new Database(copy, { readonly: true });
  const b0 = dump(c);
  c.close();
  for (const t of ['skill_levels', 'skill_log', 'tr_tracks', 'tr_assess', 'tr_marks', 'tr_passes', 'tr_quiz', 'skill_acts']) assert.ok(b0[t].some((r) => mine(t, r)), `准备的数据里有 ${t}`);
  /* 不带参数:只报告 */
  const dry = runScript();
  assert.equal(dry.status, 0, dry.stderr);
  assert.match(dry.stdout, /新加的业务\(tr_config\.bizx\):2 个\(灯箱系统 \/ Lightbox system、展板 \/ Display boards · 已停用\)/);
  assert.match(dry.stdout, /晋级条件里用到新业务的:1 条/);
  assert.match(dry.stdout, /这是预览,没有改库/);
  c = new Database(copy, { readonly: true });
  assert.deepEqual(dump(c), b0, '预览没有改库');
  c.close();
  /* --apply */
  const ap = runScript('--apply');
  assert.equal(ap.status, 0, ap.stderr);
  assert.match(ap.stdout, /回退完成/);
  assert.ok(fs.readdirSync(path.join(rdir, 'backups')).some((f) => /^pre-req086-rollback-.*\.db$/.test(f)), '先备份');
  const rep = fs.readdirSync(path.join(rdir, 'migrations'));
  assert.ok(rep.some((f) => f.endsWith('.md')) && rep.some((f) => f.endsWith('.json')));
  c = new Database(copy, { readonly: true });
  const a0 = dump(c);
  for (const [t, list] of Object.entries(a0)) {
    if (t === 'tr_config') continue;
    assert.ok(!list.some((r) => mine(t, r)), `${t} 里新业务的行删了`);
    assert.deepEqual(list, b0[t].filter((r) => !mine(t, r)), `${t} 别的行不变`);
  }
  const cfgRows = (x: Record<string, unknown>[]) => x.filter((r) => r.key !== 'bizx' && r.key !== 'promo');
  assert.deepEqual(cfgRows(a0.tr_config), cfgRows(b0.tr_config), '别的配置不变');
  assert.ok(!a0.tr_config.some((r) => r.key === 'bizx'));
  const promoAfter = JSON.parse(String(a0.tr_config.find((r) => r.key === 'promo')!.value)) as { from: string; matrix: { bizs: string[] }[] }[];
  assert.ok(promoAfter.every((p) => p.matrix.every((r) => r.bizs.every((k) => !keys.includes(k)))), '晋级条件里没有新业务了');
  assert.deepEqual(promoAfter.find((p) => p.from === 'pm')!.matrix.at(-1)!.bizs, ['persp'], '那条条件留下了效果图');
  c.close();
  /* 再跑一次:没有要动的 */
  const again = runScript('--apply');
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /没有这一行/);
});
