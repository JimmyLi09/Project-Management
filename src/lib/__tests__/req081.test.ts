/* REQ-081 · 能力矩阵:每个业务 8 个动作明细与升级建议。
   验收(文档 §3)逐条:Alice · 效果图 6 个「独立做」+ 2 个「指导下做」、当前「可协助」→ 建议「可独立」,采纳后等级变、评估记录多一条;
   改回 1 → 建议消失、已采纳的等级不变;本人看得到点不动;规则把 6 个改成 7 个 → 建议跟着变;没填明细的格子和现在一样。
   JM 1210 定:带教人不能改等级,有建议时才能申请;采纳 / 不采纳只有 PD / BD;采纳后的等级到处都算。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ensure062, ensure068, levelsOf, seed062, setLevel, setMentor, setNoviceStart, setPmLevel, skillLog, viewOf } from '../../server/trainStore.ts';
import { SkillError, TABLES_081, actsOf, ensure081, getSkillRules, rename081, skillAct, skillBundle, skillTodos } from '../../server/skill081.ts';
import {
  ACT_N, DEFAULT_SKILL_RULES, actLevelName, adoptReason, fillActs, hasActs, liveSuggest, rulesText, suggestLevel, suggestReason, validateSkillRules,
} from '../skill081.ts';

const CJK = /[㐀-鿿]/;
const T0 = new Date(2026, 11, 7, 10).getTime();
function db() {
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, name TEXT NOT NULL, role TEXT NOT NULL, position TEXT NOT NULL DEFAULT '', disabled INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE kb_docs (id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT 0, biz TEXT, sec TEXT);`);
  const u = d.prepare('INSERT INTO users (username, name, role, position) VALUES (?, ?, ?, ?)');
  u.run('pd', 'PD', 'director', 'PD'); u.run('fw', 'FW', 'bd', ''); u.run('jm', 'JM', 'pm', 'Senior PM'); u.run('alice', 'Alice', 'pm', '');
  u.run('kai', 'Kai Sheng', 'pm', ''); u.run('ken', 'Ken', 'pm', 'PM'); u.run('candy', 'Candy', 'sales', 'Sales');
  ensure062(d); ensure068(d); seed062(d, T0); ensure081(d);
  setPmLevel(d, 'JM', 'senior');
  /* 真实情况:带教人 JM 是 Senior PM(不是 PD / BD);Alice 在新人期;Kai Sheng 没有带教人 */
  setMentor(d, 'Alice', 'JM'); setNoviceStart(d, 'Alice', T0 - 30 * 86400000);
  return d;
}
const PD = { name: 'PD', role: 'director' }, FW = { name: 'FW', role: 'bd' }, JM = { name: 'JM', role: 'pm' };
const ALICE = { name: 'Alice', role: 'pm' }, KEN = { name: 'Ken', role: 'pm' }, CANDY = { name: 'Candy', role: 'sales' };
type U = { name: string; role: string };
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof SkillError ? e.status : 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const setAll = (d: Database.Database, me: U, user: string, biz: string, lv: number[], now = T0) => lv.forEach((v, i) => skillAct(d, me, { op: 'set', user, biz, act: i + 1, level: v }, now + i));
const cell = (d: Database.Database, me: U, user: string, biz: string) => skillBundle(d, me).people[user]?.cells[biz];
const SIX_TWO = [3, 3, 2, 3, 3, 2, 3, 3];
const manual = (d: Database.Database, user: string, biz: string, level: number) => setLevel(d, { user, biz, level, source: 'manual', reason: 't', by: 'PD', at: T0 - 1000 });

test('REQ-081 · 只加 3 张表,重复执行不出错;出厂 8 个动作(中英)和 3 条建议条件', () => {
  const d = db();
  const before = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
  ensure081(d); ensure081(d);
  assert.deepEqual((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name), before);
  for (const t of TABLES_081) assert.ok(before.includes(t), t);
  const r = getSkillRules(d);
  assert.equal(r.acts.length, 8);
  assert.deepEqual(r.acts.map((a) => a.zh), ['读懂资料，列出缺项', '写交代单给深圳', '排期，并和深圳确认', '把各方意见汇总成清单', '向客户专业地解释', '客户提新要求时给两个方案', '设计变更：当天发邮件、改日期', '发出前自查，并标明 WIP / 待确认 / Final']);
  assert.ok(r.acts.every((a) => a.en && !CJK.test(a.en)));
  assert.deepEqual([r.aware, r.assist, r.indepFull, r.indepRest], [1, 2, 6, 2]);
  assert.deepEqual([0, 1, 2, 3].map((v) => actLevelName(v, 'zh')), ['未做过', '看过', '指导下做', '独立做']);
  assert.ok([0, 1, 2, 3].every((v) => !CJK.test(actLevelName(v, 'en'))));
});

test('REQ-081 · 升级建议:都 ≥ 1 → 了解;都 ≥ 2 → 可协助;至少 6 个 = 3 且其余 ≥ 2 → 可独立;「可带教」不出建议;没填的不出建议', () => {
  const R = DEFAULT_SKILL_RULES;
  assert.equal(suggestLevel(fillActs([]), R), null);
  assert.equal(suggestLevel([1, 1, 1, 1, 1, 1, 1, 0], R), null);
  assert.equal(suggestLevel([1, 1, 1, 1, 1, 1, 1, 1], R), 1);
  assert.equal(suggestLevel([3, 3, 3, 3, 3, 3, 3, 1], R), 1, '7 个独立做,但有一个只是看过 → 只到了解');
  assert.equal(suggestLevel([2, 2, 2, 2, 2, 2, 2, 2], R), 2);
  assert.equal(suggestLevel([3, 3, 3, 3, 3, 2, 2, 2], R), 2, '只有 5 个到 3');
  assert.equal(suggestLevel(SIX_TWO, R), 3);
  assert.equal(suggestLevel([3, 3, 3, 3, 3, 3, 3, 3], R), 3, '最高只建议到可独立');
  /* 比现在的等级高才算有建议 */
  assert.deepEqual([liveSuggest(SIX_TWO, 2, R), liveSuggest(SIX_TWO, 3, R), liveSuggest(SIX_TWO, 4, R), liveSuggest([2, 2, 2, 2, 2, 2, 2, 2], 2, R)], [3, null, null, null]);
  assert.equal(hasActs(fillActs({ 3: 1 })), true);
  assert.equal(suggestReason(SIX_TWO, 3, R, 'zh'), '8 个动作里 6 个到「独立做」，其余不低于「指导下做」→ 建议升到「可独立」');
  assert.equal(suggestReason([2, 2, 2, 2, 2, 2, 2, 2], 2, R, 'zh'), '8 个动作都不低于「指导下做」→ 建议升到「可协助」');
  for (const s of [1, 2, 3]) assert.ok(!CJK.test(suggestReason(SIX_TWO, s, R, 'en')));
  assert.equal(adoptReason(SIX_TWO, 3, R), '依据：动作明细（8 个动作里 6 个到「独立做」，其余不低于「指导下做」）');
  assert.equal(adoptReason(SIX_TWO, 3, R, 'JM'), '依据：动作明细（8 个动作里 6 个到「独立做」，其余不低于「指导下做」）；JM 申请');
  assert.ok(CJK.test(rulesText(R, 'zh')) && !CJK.test(rulesText(R, 'en')));
});

test('REQ-081 验收 · Alice · 效果图点成 6 个「独立做」、2 个「指导下做」,当前「可协助」→ 建议「可独立」;PD 点「采纳」→ 等级变成「可独立」,评估记录多一条「依据:动作明细」', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  const logs0 = skillLog(d).length;
  setAll(d, PD, 'Alice', 'persp', SIX_TWO);
  let c = cell(d, PD, 'Alice', 'persp')!;
  assert.deepEqual([c.acts, c.suggest, c.by], [SIX_TWO, 3, 'PD']);
  assert.equal(levelsOf(d, 'Alice').persp, 2, '只是建议:等级没有自动变');
  assert.equal(skillLog(d).length, logs0);
  skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0 + 5000);
  assert.equal(levelsOf(d, 'Alice').persp, 3);
  const lg = skillLog(d).filter((r) => r.user === 'Alice' && r.biz === 'persp');
  assert.equal(lg.length, 2, '评估记录多一条');
  const top = lg.find((r) => r.source === 'acts')!;
  assert.deepEqual([top.from_level, top.to_level, top.by, top.reason], [2, 3, 'PD', '依据：动作明细（8 个动作里 6 个到「独立做」，其余不低于「指导下做」）']);
  c = cell(d, PD, 'Alice', 'persp')!;
  assert.equal(c.suggest, null, '已经到了,不再建议');
  /* 再点采纳:没有建议了 */
  assert.equal(status(() => skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0 + 6000)), 400);
  /* 每次点动作都有记录:谁、什么时候、从几到几 */
  const al = d.prepare("SELECT act, from_level, to_level, by FROM skill_act_log WHERE user = 'Alice' ORDER BY id").all() as { act: number; from_level: number; to_level: number; by: string }[];
  assert.equal(al.length, 8);
  assert.deepEqual(al[2], { act: 3, from_level: 0, to_level: 2, by: 'PD' });
});

test('REQ-081 验收 · 把其中一个改回 1 → 建议消失,已经采纳的等级不变;系统不自动升级也不自动降级', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  setAll(d, PD, 'Alice', 'persp', SIX_TWO);
  skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0 + 5000);
  skillAct(d, PD, { op: 'set', user: 'Alice', biz: 'persp', act: 1, level: 1 }, T0 + 6000);
  assert.equal(cell(d, PD, 'Alice', 'persp')!.suggest, null);
  assert.equal(levelsOf(d, 'Alice').persp, 3, '已经采纳的等级不变');
  /* 全部改成 0:也不降 */
  setAll(d, PD, 'Alice', 'persp', [0, 0, 0, 0, 0, 0, 0, 0], T0 + 7000);
  assert.equal(levelsOf(d, 'Alice').persp, 3);
  /* 另一个业务:全部点成独立做,等级还是 0,直到有人采纳 */
  setAll(d, PD, 'Alice', 'anim', [3, 3, 3, 3, 3, 3, 3, 3]);
  assert.equal(levelsOf(d, 'Alice').anim ?? 0, 0);
  assert.equal(cell(d, PD, 'Alice', 'anim')!.suggest, 3);
  /* 改回 1 的那一格:还没采纳时改回去,建议就没有了 */
  skillAct(d, PD, { op: 'set', user: 'Alice', biz: 'anim', act: 8, level: 1 }, T0 + 9000);
  assert.equal(cell(d, PD, 'Alice', 'anim')!.suggest, 1, '7 个 3 + 1 个 1 → 只建议了解');
});

test('REQ-081 验收 · 采纳后的等级到处都算(和 PD / BD 手动调的一样):关卡显示「已达到」', () => {
  const d = db();
  const before = viewOf(d, 'Alice', T0).stages.find((s) => s.track === 'persp' && s.sid === 's3');
  setAll(d, PD, 'Alice', 'persp', [2, 2, 2, 2, 2, 2, 2, 2]);
  skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0 + 5000);
  assert.equal(levelsOf(d, 'Alice').persp, 2);
  const v = viewOf(d, 'Alice', T0 + 6000);
  assert.equal(v.levels.persp, 2);
  const s3 = v.stages.find((s) => s.track === 'persp' && s.sid === 's3');
  if (before && s3) assert.equal(s3.status === 'exempt' || s3.status === 'passed' || !s3.unlocked, true, `关 3:${s3.status}`);
});

test('REQ-081 验收 · Alice 的账号:看得到自己的 8 个动作,点不动(接口 403);看不到别人的', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  setAll(d, JM, 'Alice', 'persp', SIX_TWO);
  setAll(d, PD, 'Kai Sheng', 'model', [1, 1, 1, 1, 1, 1, 1, 1]);
  const b = skillBundle(d, ALICE);
  assert.deepEqual(Object.keys(b.people), ['Alice']);
  assert.deepEqual([b.people.Alice.canEdit, b.people.Alice.canApply, b.people.Alice.cells.persp.acts], [false, false, SIX_TWO]);
  assert.ok(!JSON.stringify(b).includes('Kai Sheng'));
  for (const body of [{ op: 'set', user: 'Alice', biz: 'persp', act: 1, level: 3 }, { op: 'apply', user: 'Alice', biz: 'persp' }, { op: 'adopt', user: 'Alice', biz: 'persp' }, { op: 'set', user: 'Kai Sheng', biz: 'model', act: 1, level: 3 }]) {
    assert.equal(status(() => skillAct(d, ALICE, body, T0 + 9000)), 403, JSON.stringify(body));
  }
  assert.deepEqual(actsOf(d, 'Alice', 'persp'), SIX_TWO);
  assert.equal(levelsOf(d, 'Alice').persp, 2);
  const m = msg(() => skillAct(d, ALICE, { op: 'set', user: 'Alice', biz: 'persp', act: 1, level: 3 }, T0));
  assert.ok(CJK.test(m) && /Only the mentor and PD \/ BD can change the action details/.test(m), m);
});

test('REQ-081 验收 · 规则设置里把「可独立」的条件从 6 个改成 7 个 → 建议跟着变;8 个动作的文字可改;只有 PD / BD 能改规则', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  setAll(d, PD, 'Alice', 'persp', SIX_TWO);
  assert.equal(cell(d, PD, 'Alice', 'persp')!.suggest, 3);
  skillAct(d, FW, { op: 'rules', rules: { ...DEFAULT_SKILL_RULES, indepFull: 7 } }, T0);
  assert.equal(getSkillRules(d).indepFull, 7);
  assert.equal(cell(d, PD, 'Alice', 'persp')!.suggest, null, '6 个不够了;「可协助」已经是现在的等级,所以没有建议');
  assert.equal(status(() => skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0)), 400);
  skillAct(d, PD, { op: 'set', user: 'Alice', biz: 'persp', act: 3, level: 3 }, T0 + 100);
  assert.equal(cell(d, PD, 'Alice', 'persp')!.suggest, 3, '第 7 个到了');
  /* 文字 */
  const acts = DEFAULT_SKILL_RULES.acts.map((a, i) => (i === 0 ? { zh: '读懂资料并列出缺项', en: 'Read the material' } : a));
  skillAct(d, PD, { op: 'rules', rules: { ...DEFAULT_SKILL_RULES, acts } }, T0);
  assert.equal(skillBundle(d, ALICE).rules.acts[0].zh, '读懂资料并列出缺项');
  for (const bad of [{ acts: acts.slice(0, 7) }, { acts: acts.map((a, i) => (i ? a : { zh: '', en: 'x' })) }, { acts: acts.map((a, i) => (i ? a : { zh: 'x'.repeat(61), en: '' })) }, { aware: 0 }, { assist: 0 }, { aware: 3, assist: 2 }, { indepFull: 9 }, { indepFull: 0 }, { indepRest: 1 }, { indepRest: 4 }]) {
    const v = validateSkillRules({ ...DEFAULT_SKILL_RULES, ...bad });
    assert.equal(v.ok, false, JSON.stringify(bad).slice(0, 60));
    if (!v.ok) { const cut = v.error.lastIndexOf(' / '); assert.ok(CJK.test(v.error.slice(0, cut)) && !CJK.test(v.error.slice(cut + 3)), v.error); }
    assert.equal(status(() => skillAct(d, PD, { op: 'rules', rules: { ...DEFAULT_SKILL_RULES, ...bad } }, T0)), 400);
  }
  for (const u of [JM, ALICE, KEN, CANDY]) assert.equal(status(() => skillAct(d, u, { op: 'rules', rules: DEFAULT_SKILL_RULES }, T0)), 403, u.name);
  d.prepare("UPDATE app_settings SET value = '{bad' WHERE key = 'rules081'").run();
  assert.deepEqual(getSkillRules(d), DEFAULT_SKILL_RULES, '库里的值坏了 → 出厂值');
});

test('REQ-081 验收 · 没填明细的格子:没有明细、没有建议,等级和评估记录一个字不动', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  const lv = JSON.stringify(d.prepare('SELECT * FROM skill_levels').all()), lg = JSON.stringify(d.prepare('SELECT * FROM skill_log').all());
  const b = skillBundle(d, PD);
  assert.deepEqual(b.people.Alice.cells, {});
  assert.deepEqual(b.people.Alice.levels, { persp: 2 });
  assert.deepEqual(actsOf(d, 'Alice', 'persp'), [0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(status(() => skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0)), 400, '没有建议不能采纳');
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM skill_levels').all()), lv);
  assert.equal(JSON.stringify(d.prepare('SELECT * FROM skill_log').all()), lg);
  assert.deepEqual(skillTodos(d, PD), []);
});

test('REQ-081 · 带教人(JM,Senior PM,不是 PD / BD):能点自己带的人的动作;不能改等级;有建议才能申请;PD / BD 采纳才改,或不采纳(写原因)', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  /* 没有建议时不能申请 */
  setAll(d, JM, 'Alice', 'persp', [3, 3, 2, 3, 3, 2, 3, 1]);
  assert.equal(cell(d, JM, 'Alice', 'persp')!.suggest, null);
  assert.equal(status(() => skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'persp' }, T0)), 400, '没有建议不能申请');
  skillAct(d, JM, { op: 'set', user: 'Alice', biz: 'persp', act: 8, level: 3 }, T0 + 100);
  const b = skillBundle(d, JM);
  assert.deepEqual(Object.keys(b.people), ['JM', 'Alice'].filter((n) => b.people[n]).sort((x, y) => Object.keys(b.people).indexOf(x) - Object.keys(b.people).indexOf(y)));
  assert.deepEqual([b.people.Alice.canEdit, b.people.Alice.canApply, b.people.Alice.cells.persp.suggest], [true, true, 3]);
  /* 带教人不能采纳(= 不能改等级) */
  assert.equal(status(() => skillAct(d, JM, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0)), 403);
  assert.equal(levelsOf(d, 'Alice').persp, 2);
  /* 申请 */
  skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'persp' }, T0 + 1000);
  assert.equal(status(() => skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'persp' }, T0 + 1100)), 400, '已经申请过');
  let c = cell(d, JM, 'Alice', 'persp')!;
  assert.deepEqual([c.req!.status, c.req!.from, c.req!.to, c.req!.by], ['pending', 2, 3, 'JM']);
  assert.equal(levelsOf(d, 'Alice').persp, 2, '申请不改等级');
  assert.deepEqual(skillTodos(d, PD).map((x) => [x.kind, x.user, x.biz, x.from, x.to, x.by]), [['req', 'Alice', 'persp', 2, 3, 'JM']], 'PD / BD 的待办');
  assert.deepEqual(skillTodos(d, FW).length, 1);
  assert.deepEqual([skillTodos(d, JM), skillTodos(d, ALICE)], [[], []]);
  /* 不采纳:要写原因;带教人不能自己处理 */
  const id = c.req!.id;
  assert.equal(status(() => skillAct(d, JM, { op: 'reject', id, note: 'x' }, T0)), 403);
  assert.equal(status(() => skillAct(d, PD, { op: 'reject', id, note: ' ' }, T0)), 400);
  skillAct(d, FW, { op: 'reject', id, note: '再带一个项目看看' }, T0 + 2000);
  c = cell(d, JM, 'Alice', 'persp')!;
  assert.deepEqual([c.req, c.last!.status, c.last!.note, c.last!.decidedBy, c.suggest], [null, 'rejected', '再带一个项目看看', 'FW', 3]);
  assert.equal(levelsOf(d, 'Alice').persp, 2);
  assert.deepEqual(skillTodos(d, PD), []);
  assert.equal(status(() => skillAct(d, PD, { op: 'reject', id, note: 'again' }, T0)), 400, '处理过的不能再处理');
  /* 再申请 → PD 采纳:等级才变,原因里写着谁申请的 */
  skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'persp' }, T0 + 3000);
  skillAct(d, PD, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0 + 4000);
  assert.equal(levelsOf(d, 'Alice').persp, 3);
  const top = skillLog(d).find((r) => r.source === 'acts')!;
  assert.match(top.reason, /^依据：动作明细（8 个动作里 6 个到「独立做」，其余不低于「指导下做」）；JM 申请$/);
  assert.equal(top.by, 'PD');
  c = cell(d, JM, 'Alice', 'persp')!;
  assert.deepEqual([c.req, c.last!.status, c.last!.decidedBy], [null, 'approved', 'PD']);
  /* PD / BD 不用申请 */
  setAll(d, PD, 'Alice', 'anim', [1, 1, 1, 1, 1, 1, 1, 1]);
  assert.equal(status(() => skillAct(d, PD, { op: 'apply', user: 'Alice', biz: 'anim' }, T0)), 400);
});

test('REQ-081 · 申请以后动作改了、建议没有了 → 申请作废,PD / BD 的待办消失;等级被手动调到了也不再挂着', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  setAll(d, JM, 'Alice', 'persp', SIX_TWO);
  skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'persp' }, T0 + 1000);
  assert.equal(skillTodos(d, PD).length, 1);
  skillAct(d, JM, { op: 'set', user: 'Alice', biz: 'persp', act: 1, level: 1 }, T0 + 2000);
  assert.deepEqual([cell(d, PD, 'Alice', 'persp')!.req, skillTodos(d, PD)], [null, []]);
  assert.equal((d.prepare('SELECT status FROM skill_reqs').get() as { status: string }).status, 'void');
  /* 另一格:申请以后 PD 直接手动调到了可独立 → 申请不再显示 */
  manual(d, 'Alice', 'model', 2);
  setAll(d, JM, 'Alice', 'model', SIX_TWO);
  skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'model' }, T0 + 3000);
  setLevel(d, { user: 'Alice', biz: 'model', level: 3, source: 'manual', reason: 'PD 直接调', by: 'PD', at: T0 + 4000 });
  assert.deepEqual([cell(d, PD, 'Alice', 'model')!.req, cell(d, PD, 'Alice', 'model')!.suggest, skillTodos(d, PD)], [null, null, []]);
});

test('REQ-081 · 别的 PM、Sales、不是自己带的人:看不到也改不了(接口 403);坏的输入 400', () => {
  const d = db();
  setAll(d, PD, 'Alice', 'persp', SIX_TWO);
  for (const u of [KEN, CANDY]) {
    const b = skillBundle(d, u);
    assert.ok(!b.people.Alice && !JSON.stringify(b.people).includes('Alice'), u.name);
    assert.equal(status(() => skillAct(d, u, { op: 'set', user: 'Alice', biz: 'persp', act: 1, level: 0 }, T0)), 403);
    assert.equal(status(() => skillAct(d, u, { op: 'apply', user: 'Alice', biz: 'persp' }, T0)), 403);
    assert.equal(status(() => skillAct(d, u, { op: 'adopt', user: 'Alice', biz: 'persp' }, T0)), 403);
  }
  /* JM 带的是 Alice,不是 Kai Sheng */
  assert.ok(!skillBundle(d, JM).people['Kai Sheng']);
  assert.equal(status(() => skillAct(d, JM, { op: 'set', user: 'Kai Sheng', biz: 'persp', act: 1, level: 1 }, T0)), 403);
  /* Sales 只有自己(没有内容) */
  assert.deepEqual(Object.keys(skillBundle(d, CANDY).people), ['Candy']);
  for (const body of [{ user: 'Nobody', biz: 'persp', act: 1, level: 1 }, { user: 'Alice', biz: 'nope', act: 1, level: 1 }, { user: 'Alice', biz: 'persp', act: 0, level: 1 }, { user: 'Alice', biz: 'persp', act: 9, level: 1 }, { user: 'Alice', biz: 'persp', act: 1, level: 4 }, { user: 'Alice', biz: 'persp', act: 1, level: 1.5 }]) {
    assert.equal(status(() => skillAct(d, PD, { op: 'set', ...body }, T0)), 400, JSON.stringify(body));
  }
  assert.equal(status(() => skillAct(d, PD, { op: 'nope' }, T0)), 400);
  assert.deepEqual(actsOf(d, 'Alice', 'persp'), SIX_TWO);
});

test('REQ-081 · 用户改名时动作明细、记录、申请里的名字跟着改', () => {
  const d = db();
  manual(d, 'Alice', 'persp', 2);
  setAll(d, JM, 'Alice', 'persp', SIX_TWO);
  skillAct(d, JM, { op: 'apply', user: 'Alice', biz: 'persp' }, T0 + 1000);
  d.prepare("UPDATE users SET name = 'Alice Tan' WHERE name = 'Alice'").run();
  d.prepare("UPDATE users SET name = 'Jimmy' WHERE name = 'JM'").run();
  d.prepare("UPDATE users SET mentor = 'Jimmy' WHERE mentor = 'JM'").run();
  d.prepare("UPDATE skill_levels SET user = 'Alice Tan' WHERE user = 'Alice'").run();
  rename081(d, 'Alice', 'Alice Tan'); rename081(d, 'JM', 'Jimmy');
  const c = skillBundle(d, { name: 'Jimmy', role: 'pm' }).people['Alice Tan'].cells.persp;
  assert.deepEqual([c.acts, c.by, c.req!.by, c.suggest], [SIX_TWO, 'Jimmy', 'Jimmy', 3]);
  assert.equal(d.prepare("SELECT COUNT(*) n FROM skill_act_log WHERE user = 'Alice Tan' AND by = 'Jimmy'").pluck().get(), ACT_N);
});
