/* REQ-106 · 工程师能力矩阵(技术方向 × 动作)。
   验收(文档 §3)里能在接口这一层测的,逐条:
   ① 能力矩阵分「PM」「工程师」两个子页:Eric 在工程师那一张、不在 PM 那一张;PM 那一张里其他人的每一格和之前一样;
   ② 列是 4 个技术方向;PD 加「音响」→ 多一列、所有人「未学」;停用 → 这一列没有了,库里的记录还在;重新启用 → 恢复;
   ③ PD 改一格:不写原因不能保存;保存后记录里多一条(谁、哪天、从几到几、原因);
   ④ 6 个动作,文字 = 附录 C;带教人点了动作后出现升级建议,级别没有自动变;
   ⑤ PM 账号(不是 PD / BD)直接打接口 → 403;
   ⑥ Dylan 设成 Junior Engineer:库里他在 PM 矩阵的两格还是「可协助」;「派项目限制」对他的判断和之前一样;
   ⑦ 给一个 Junior Engineer 把 2 个方向改成「可独立」→ 晋级条件第 1 条自动满足;改回去 → 不满足;
   ⑧ PM 线每个人的业务级别、动作勾选、升级建议前后完全一样。
   另:升级建议的规则(6 个动作)、技术方向的名字检查、改名、回退(有内容时停下)、回退脚本本身。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-106-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const DB = await import('../../server/db.ts');
const { getDb, createUser, updateUser, listUsers } = DB;
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { levelsOf } = await import('../../server/trainStore.ts');
const { skillAct, skillBundle } = await import('../../server/skill081.ts');
const { ProfileError, profileFor } = await import('../../server/profile096.ts');
const { checkPkgOwner } = await import('../../server/assignGate.ts');
const E = await import('../../server/eng106.ts');
const { TABLES_106, engAct, engBundle, engLevelsOf, engPromoLevels, engTodos, ensure106, rollback106, setEngLevel } = E;
const L = await import('../eng106.ts');
const { DEFAULT_ENG_DIRS, DEFAULT_ENG_RULES, DIRS_CFG_KEY, ENG_ACT_N, ENG_LEVEL_HOW, ENG_RULES_KEY, activeDirs, checkDirName, engCount, newDirKey, normDirs, oldPmText } = L;
const S = await import('../skill081.ts');
const { ACT_N, DEFAULT_SKILL_RULES, fillActs, liveSuggest, rulesText, suggestLevel, suggestReason, validateSkillRules } = S;
const { sideOf } = await import('../pos085.ts');
const { promoChecklist, ENG_PROMO_105 } = await import('../train.ts');
const { promoLines } = await import('../ladder094.ts');
type EngBundle = import('../../server/eng106.ts').EngBundle;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('总监 PD', 'director' as const), BD = U('BD', 'bd' as const);
const JM = U('JM', 'pm' as const);           // Senior Project Manager;带 Alice、Dylan、Kevin
const SKYE = U('Skye', 'pm' as const);       // Project Manager
const ALICE = U('Alice', 'pm' as const);     // Project Coordinator,带教人 JM
const DYLAN = U('Dylan', 'pm' as const);     // 账号角色 PM、职位级别空、带教人 JM;PM 矩阵里 LED · 投影 · MAXHUB、中控「可协助」
const ERIC = U('Eric', 'member' as const);   // 成员、Engineer、带教人 PD
const KEVIN = U('Kevin', 'member' as const); // 成员、Junior Engineer、带教人 JM
const CANDY = U('Candy', 'sales' as const);
for (const u of [PD, BD, JM, SKYE, ALICE, DYLAN, ERIC, KEVIN, CANDY]) createUser(`t106_${u.name.replace(/[^a-z]/gi, '').toLowerCase() || 'pd'}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = Date.now();
const errStatus = (e: unknown) => (e instanceof TrainError || e instanceof ProfileError ? e.status : 500);
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { const s = errStatus(e); if (s === 500) console.error(e); return s; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: Who, b: Record<string, unknown>) => act(me as never, b, NOW);
const eng = (me: Who, b: Record<string, unknown>) => engAct(d, me, b, NOW);
const EB = (me: Who, who?: string): EngBundle => engBundle(d, me, who);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const cfgRow = (k: string) => (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
const setRow = (k: string) => (d.prepare('SELECT value FROM app_settings WHERE key = ?').get(k) as { value: string } | undefined)?.value ?? null;
const count = (t: string, where = '', ...a: unknown[]) => (d.prepare(`SELECT COUNT(*) AS n FROM ${t} ${where}`).get(...a) as { n: number }).n;
const table = (t: string) => JSON.stringify(d.prepare(`SELECT * FROM ${t}`).all());
type MRow = { name: string; pmLevel: string; removable: boolean; levels: Record<string, number>; promo: { id: string; items: { id: string; met: boolean | null; auto: boolean; zh: string }[] } | null };
const matrix = () => bundle(PD as never, NOW).matrix as unknown as MRow[];
const mrow = (n: string) => matrix().find((r) => r.name === n)!;
const positions = () => bundle(PD as never, NOW).positions as never;
/* PM 这边的东西:PM 矩阵每个人的每一格、晋级条件;8 个动作的明细和建议;库里的 5 张表 —— 工程师矩阵怎么改都不能动 */
const PM_SIDE = ['JM', 'Skye', 'Alice'];
const pmSnap = () => JSON.stringify([
  matrix().filter((r) => PM_SIDE.includes(r.name)).map((r) => [r.name, r.pmLevel, r.levels, r.promo]),
  Object.entries(skillBundle(d, PD).people).filter(([n]) => PM_SIDE.includes(n)),
  ...['skill_levels', 'skill_log', 'skill_acts', 'skill_act_log', 'skill_reqs'].map(table),
]);
let before = '';

/* ───────────── 纯计算 ───────────── */
test('纯计算 · 附录 C:4 个技术方向、6 个动作的文字、每一级的意思,逐字', () => {
  const md = fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/requirements/_附录-1231-工程师内容.md'), 'utf8');
  const c = md.slice(md.indexOf('## C.'), md.indexOf('## D.'));
  const dirs = [...c.matchAll(/^\| (led|prj|tv|ctrl) \| (.+?) \|$/gm)].map((m) => [m[1], m[2]]);
  assert.deepEqual(DEFAULT_ENG_DIRS.map((x) => [x.key, x.zh]), dirs);
  assert.equal(dirs.length, 4);
  const acts = [...c.matchAll(/^\d\. (.+)$/gm)].map((m) => m[1]);
  assert.equal(acts.length, 6);
  assert.deepEqual(DEFAULT_ENG_RULES.acts.map((a) => a.zh), acts, '6 个动作的文字 = 附录 C');
  const how = [...c.matchAll(/^\| (了解|可协助|可独立|可带教) \| (.+?) \|$/gm)].map((m) => m[2]);
  assert.deepEqual(ENG_LEVEL_HOW.map((x) => x.zh), how, '每一级怎么到 = 附录 C');
  for (const a of DEFAULT_ENG_RULES.acts) { assert.doesNotMatch(a.en, CJK); assert.match(a.en, /[A-Za-z]/); }
  for (const x of [...DEFAULT_ENG_DIRS, ...ENG_LEVEL_HOW]) assert.doesNotMatch(x.en, CJK);
  assert.equal(ENG_ACT_N, 6);
  const v = validateSkillRules(DEFAULT_ENG_RULES, ENG_ACT_N, DEFAULT_ENG_RULES);
  assert.ok(v.ok, '出厂的 6 个动作过得了自己的检查(字数)');
});

test('纯计算 · 升级建议沿用 REQ-081 的规则(6 个动作);原来 8 个动作的算法一个字没变', () => {
  const r = DEFAULT_ENG_RULES;
  const sug = (a: number[]) => suggestLevel(a, r);
  assert.equal(sug([0, 0, 0, 0, 0, 0]), null);
  assert.equal(sug([1, 1, 1, 1, 1, 0]), null, '有一个没做过:没有建议');
  assert.equal(sug([1, 1, 1, 1, 1, 1]), 1, '都看过 → 了解');
  assert.equal(sug([2, 2, 2, 2, 2, 1]), 1);
  assert.equal(sug([2, 2, 2, 2, 2, 2]), 2, '都在指导下做过 → 可协助');
  assert.equal(sug([3, 3, 3, 3, 2, 2]), 2, '4 个独立做:还不到');
  assert.equal(sug([3, 3, 3, 3, 3, 2]), 3, '5 个独立做、其余不低于指导下做 → 可独立');
  assert.equal(sug([3, 3, 3, 3, 3, 1]), 1, '剩下那个只看过:不到可独立,也不到可协助');
  assert.equal(sug([3, 3, 3, 3, 3, 3]), 3, '最高只建议到可独立;可带教由 PD / BD 指定');
  assert.equal(sug([3, 3, 3]), null, '个数不对:没有建议');
  assert.equal(liveSuggest([2, 2, 2, 2, 2, 2], 2, r), null, '已经是这一级:不算有建议');
  assert.equal(liveSuggest([2, 2, 2, 2, 2, 2], 3, r), null, '不建议降级');
  assert.match(suggestReason([3, 3, 3, 3, 3, 2], 3, r, 'zh'), /^6 个动作里 5 个到「独立做」，其余不低于「指导下做」→ 建议升到「可独立」$/);
  assert.match(suggestReason([2, 2, 2, 2, 2, 2], 2, r, 'en'), /^All 6 actions are at least “With guidance” → suggest “Can assist”$/);
  assert.equal(rulesText(r, 'zh', false), '6 个动作都 ≥ 1 → 了解；都 ≥ 2 → 可协助；至少 5 个到 3 且其余 ≥ 2 → 可独立。「可带教」仍由 PD / BD 指定。');
  assert.doesNotMatch(rulesText(r, 'en', false), /Quizzes/);
  assert.match(rulesText(DEFAULT_SKILL_RULES, 'zh'), /小测验和带教人签核照旧。$/, 'PM 的那句没变');
  assert.equal(fillActs(undefined, ENG_ACT_N).length, 6);
  /* 6 个动作的规则:个数必须是 6;「可独立」要几个最多 6 */
  assert.equal(validateSkillRules({ ...r, acts: r.acts.slice(0, 5) }, ENG_ACT_N, r).ok, false);
  assert.equal(validateSkillRules({ ...r, indepFull: 7 }, ENG_ACT_N, r).ok, false);
  assert.equal(validateSkillRules({ ...r, indepFull: 6 }, ENG_ACT_N, r).ok, true);
  assert.deepEqual((validateSkillRules({}, ENG_ACT_N, r) as { rules: unknown }).rules, r, '没填 = 出厂值');
  /* PM 的 8 个动作:默认参数和以前一样 */
  assert.equal(ACT_N, 8); assert.equal(fillActs(undefined).length, 8);
  assert.equal(suggestLevel([3, 3, 3, 3, 3, 3, 2, 2], DEFAULT_SKILL_RULES), 3);
  assert.equal(suggestLevel([3, 3, 3, 3, 3, 2, 2, 2], DEFAULT_SKILL_RULES), 2);
  assert.equal(suggestLevel([1, 1, 1, 1, 1, 1, 1, 1], DEFAULT_SKILL_RULES), 1);
  assert.equal(suggestLevel([3, 3, 3, 3, 3, 3], DEFAULT_SKILL_RULES), null);
  assert.deepEqual((validateSkillRules({}) as { rules: unknown }).rules, DEFAULT_SKILL_RULES);
  assert.equal(validateSkillRules({ ...DEFAULT_SKILL_RULES, indepFull: 8 }).ok, true);
  assert.equal(validateSkillRules(DEFAULT_ENG_RULES).ok, false, '6 个动作当 PM 的规则存:不行');
  assert.match(suggestReason([3, 3, 3, 3, 3, 3, 2, 2], 3, DEFAULT_SKILL_RULES, 'zh'), /^8 个动作里 6 个到「独立做」/);
  assert.match(rulesText(DEFAULT_SKILL_RULES, 'en'), /^All 8 actions ≥ 1 → Aware/);
});

test('纯计算 · 技术方向:名字检查、key、停用的不算;晋级条件按没有停用的方向数;「备查」那一行', () => {
  const dirs = normDirs(null);
  assert.deepEqual(dirs, DEFAULT_ENG_DIRS);
  assert.deepEqual(normDirs('x'), DEFAULT_ENG_DIRS); assert.deepEqual(normDirs([]), DEFAULT_ENG_DIRS);
  assert.deepEqual(normDirs([{ key: 'led', zh: 'LED 屏', en: '' }, { key: 'led', zh: '重复' }, { key: 'BAD KEY', zh: 'x' }, { key: 'dabc12', zh: '音响', en: 'Audio', off: 1 }]),
    [{ key: 'led', zh: 'LED 屏', en: 'LED 屏' }, { key: 'dabc12', zh: '音响', en: 'Audio', off: true }]);
  assert.equal(checkDirName(dirs, '音响', 'Audio'), null);
  assert.equal(checkDirName(dirs, '音响', ''), null, 'English 可以不填');
  for (const [zh, en] of [['', 'x'], ['  ', ''], ['LED', ''], ['ｌｅｄ', ''], ['新方向', 'led'], ['中 控', ''], ['x'.repeat(21), ''], ['音响', 'x'.repeat(41)]]) {
    const e = checkDirName(dirs, zh, en);
    assert.ok(e, `${zh} / ${en} 应该不行`); assert.match(e!.zh, CJK); assert.doesNotMatch(e!.en, CJK);
  }
  assert.equal(checkDirName(dirs, 'LED', 'LED', 'led'), null, '改名时不和自己比');
  assert.match(checkDirName([...dirs, { key: 'dabc12', zh: '音响', en: 'Audio', off: true }], '音响', '')!.zh, /已停用/, '停用的方向也占着名字');
  const k = newDirKey(dirs.map((x) => x.key), () => 0.5);
  assert.match(k, /^d[0-9a-z]{5}$/);
  assert.notEqual(newDirKey([k], (() => { let i = 0; return () => (i++ < 5 ? 0.5 : 0.1); })()), k);
  /* 只数没有停用的方向;可带教也算到了可独立 */
  const lv = { led: 3, prj: 4, tv: 2, ctrl: 3, dabc12: 3 };
  const withOff = [...dirs, { key: 'dabc12', zh: '音响', en: 'Audio', off: true }];
  assert.equal(engCount(lv, withOff, 3), 3); assert.equal(engCount(lv, withOff, 4), 1); assert.equal(engCount(lv, withOff, 1), 4);
  assert.equal(engCount(lv, withOff.map((x) => ({ key: x.key, zh: x.zh, en: x.en })), 3), 4, '启用以后算进去');
  assert.equal(activeDirs(withOff).length, 4);
  /* 晋级条件:传了 engLevels → 自动算(id d0 / d1);不传 → 还是手动确认(id x.d0) */
  const [je, es] = ENG_PROMO_105 as unknown as import('../train.ts').Promo[];
  const items = (p: typeof je, engLevels?: Record<string, number>, manual: Record<string, boolean> = {}) => promoChecklist(p, { levels: {}, menteesDone: 0, manual, engMentees: 0, engLevels });
  assert.deepEqual(items(je, { led: 3, prj: 2, tv: 0, ctrl: 0 }).map((x) => [x.id, x.auto, x.met]).slice(0, 1), [['d0', true, false]]);
  assert.deepEqual(items(je, { led: 3, prj: 4, tv: 0, ctrl: 0 }).map((x) => [x.id, x.auto, x.met]).slice(0, 1), [['d0', true, true]]);
  assert.deepEqual(items(je, { led: 3, prj: 4 }, { d0: false }).find((x) => x.id === 'd0')!.met, true, '自动算的时候不看以前手动确认的');
  assert.deepEqual(items(es, { led: 3, prj: 3, tv: 3, ctrl: 0 }).filter((x) => /^d\d$/.test(x.id)).map((x) => [x.id, x.met]), [['d0', true], ['d1', false]]);
  assert.deepEqual(items(es, { led: 3, prj: 3, tv: 4, ctrl: 0 }).filter((x) => /^d\d$/.test(x.id)).map((x) => [x.id, x.met]), [['d0', true], ['d1', true]], '3 个方向、其中 1 个可带教:两条都满足');
  assert.deepEqual(items(je, undefined, { d0: true }).map((x) => [x.id, x.auto, x.met])[0], ['x.d0', false, true], '不传 engLevels:REQ-105 的手动确认');
  assert.equal(items(je, { led: 3, prj: 3 }).find((x) => x.id === 'x.exam')!.auto, false, '技术测验还是手动(REQ-107)');
  assert.match(promoLines(je, 'zh', (x) => x, (v) => String(v))[0], /^技术方向里至少 2 个「可独立」\(按工程师能力矩阵自动算\)$/);
  assert.match(promoLines(je, 'en', (x) => x, (v) => String(v))[0], /\(counted from the engineer matrix\)$/);
  /* 备查 */
  assert.equal(oldPmText([], 'zh'), '备查:原来在 PM 的能力矩阵里都是「未学」');
  assert.match(oldPmText([{ biz: 'led', zh: 'LED · 投影 · MAXHUB', en: 'LED · Projection', level: 2 }, { biz: 'control', zh: '中控', en: 'Show Control', level: 2 }], 'zh'), /^备查:原来在 PM 的能力矩阵里 —— LED · 投影 · MAXHUB「可协助」、中控「可协助」/);
  assert.doesNotMatch(oldPmText([{ biz: 'led', zh: 'LED · 投影 · MAXHUB', en: 'LED · Projection', level: 2 }], 'en'), CJK);
});

/* ───────────── 接口 ───────────── */
test('准备:JM / Skye / Alice 在 PM 线;Eric = Engineer、Kevin = Junior Engineer(带教人 JM);Dylan 没选级别、PM 矩阵里两格「可协助」;Alice 有动作明细', () => {
  for (const t of TABLES_106) assert.equal(count(t), 0, `${t} 启动时建好了,是空的`);
  for (const [who, lv] of [['JM', 'senior'], ['Skye', 'pm'], ['Alice', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
  for (const [who, m] of [['Alice', 'JM'], ['Dylan', 'JM']] as const) assert.equal(status(() => run(BD, { op: 'setMentor', user: who, mentor: m })), 200);
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Eric', level: 'engineer', mentor: PD.name, novice: false, confirm: true })), 200);
  assert.equal(status(() => run(PD, { op: 'addPerson', user: 'Kevin', level: 'jr_engineer', mentor: 'JM', novice: false, confirm: true })), 200);
  /* PM 的能力矩阵:Dylan 两格可协助(服务器上的样子);别人也有几格 */
  for (const [who, biz, lv] of [['Dylan', 'led', 2], ['Dylan', 'control', 2], ['JM', 'persp', 4], ['Skye', 'led', 3], ['Alice', 'persp', 1]] as const) {
    assert.equal(status(() => run(PD, { op: 'setLevel', user: who, biz, level: lv, reason: '上线初始化' })), 200, `${who} ${biz}`);
  }
  /* PM 的 8 个动作:JM 给 Alice 点了效果图的动作,出了建议 */
  for (let i = 1; i <= 8; i++) skillAct(d, JM, { op: 'set', user: 'Alice', biz: 'persp', act: i, level: 2 }, NOW);
  assert.equal(skillBundle(d, PD).people.Alice.cells.persp.suggest, 2);
  before = pmSnap();
  assert.equal(mrow('Eric').removable, true, 'Eric 是手动加进来的、还没有任何培训记录');
});

test('验收 ① · 两张矩阵:Eric、Kevin 在工程师那一张,不在 PM 那一张;列 = 4 个技术方向,都是「未学」;没有多出配置', () => {
  const b = EB(PD);
  assert.deepEqual(Object.keys(b.people).sort(), ['Eric', 'Kevin']);
  assert.deepEqual(b.dirs.map((x) => [x.key, x.zh]), [['led', 'LED'], ['prj', '投影(含融合)'], ['tv', '电视 · MAXHUB'], ['ctrl', '中控']]);
  assert.deepEqual(b.people.Eric, { pmLevel: 'engineer', mentor: PD.name, position: '', canEdit: true, canApply: false, levels: {}, cells: {}, old: [] });
  assert.equal(b.people.Kevin.pmLevel, 'jr_engineer'); assert.equal(b.people.Kevin.mentor, 'JM');
  assert.deepEqual(b.rules, DEFAULT_ENG_RULES);
  assert.deepEqual(b.log, []);
  assert.equal(cfgRow(DIRS_CFG_KEY), null, '技术方向没改过:库里没有这一行'); assert.equal(setRow(ENG_RULES_KEY), null);
  /* 页面按「线」把同一份名单分成两张:工程师线的人 = 工程师矩阵里的人,其余在 PM 那一张 */
  const pos = positions();
  const side = Object.fromEntries(matrix().map((r) => [r.name, sideOf(pos, r.pmLevel)]));
  assert.deepEqual(side, { JM: 'pm', Skye: 'pm', Alice: 'pm', Dylan: 'pm', Eric: 'eng', Kevin: 'eng' });
  assert.deepEqual(Object.keys(side).filter((n) => side[n] === 'eng').sort(), Object.keys(b.people).sort());
  /* BD 也看得到整张 */
  assert.deepEqual(Object.keys(EB(BD).people).sort(), ['Eric', 'Kevin']);
});

test('验收 ⑤ · 接口 403:不是 PD / BD 的账号拿不到整张矩阵、改不了级别和技术方向;一个人的那一行只有 PD / BD、带教人、本人', () => {
  for (const me of [JM, SKYE, ALICE, ERIC, KEVIN, CANDY]) {
    assert.equal(status(() => EB(me)), 403, `${me.name} 拿整张矩阵`);
  }
  two(msg(() => EB(JM)));
  /* 一行:带教人看自己带的人、本人看自己 */
  const jm = EB(JM, 'Kevin');
  assert.deepEqual(Object.keys(jm.people), ['Kevin']); assert.equal(jm.people.Kevin.canEdit, true); assert.equal(jm.people.Kevin.canApply, true);
  const self = EB(KEVIN, 'Kevin');
  assert.equal(self.people.Kevin.canEdit, false, '本人只读'); assert.equal(self.people.Kevin.canApply, false);
  assert.equal(EB(ERIC, 'Eric').people.Eric.canEdit, false);
  for (const [me, who] of [[JM, 'Eric'], [ALICE, 'Kevin'], [SKYE, 'Eric'], [KEVIN, 'Eric'], [ERIC, 'Kevin'], [CANDY, 'Eric']] as const) {
    assert.equal(status(() => EB(me, who)), 403, `${me.name} 看 ${who}`);
  }
  two(msg(() => EB(ALICE, 'Kevin')));
  assert.equal(status(() => EB(PD, '没有这个人')), 404);
  assert.deepEqual(EB(PD, 'Skye').people, {}, 'PM 线的人:没有工程师矩阵这一行');
  assert.deepEqual(EB(SKYE, 'Skye').people, {});
  /* 操作 */
  const admin: Record<string, unknown>[] = [
    { op: 'level', user: 'Kevin', dir: 'led', level: 2, reason: 'x' }, { op: 'init', rows: [{ user: 'Kevin', dir: 'led', level: 2 }], reason: 'x' },
    { op: 'adopt', user: 'Kevin', dir: 'led' }, { op: 'reject', id: 1, note: 'x' },
    { op: 'dirAdd', zh: '音响', en: 'Audio' }, { op: 'dirRename', dir: 'led', zh: 'LED 屏', en: '' }, { op: 'dirOff', dir: 'led' }, { op: 'rules', rules: DEFAULT_ENG_RULES },
  ];
  for (const me of [JM, SKYE, KEVIN, ERIC, CANDY]) for (const b of admin) assert.equal(status(() => eng(me, b)), 403, `${me.name} ${b.op}`);
  for (const b of admin) two(msg(() => eng(JM, b)));
  /* 点动作:带教人只对自己带的人;本人不行;别人不行 */
  for (const [me, who] of [[JM, 'Eric'], [ALICE, 'Kevin'], [KEVIN, 'Kevin'], [ERIC, 'Eric'], [SKYE, 'Kevin'], [CANDY, 'Kevin']] as const) {
    assert.equal(status(() => eng(me, { op: 'set', user: who, dir: 'led', act: 1, level: 1 })), 403, `${me.name} 点 ${who} 的动作`);
    assert.equal(status(() => eng(me, { op: 'apply', user: who, dir: 'led' })), 403, `${me.name} 给 ${who} 申请`);
  }
  two(msg(() => eng(KEVIN, { op: 'set', user: 'Kevin', dir: 'led', act: 1, level: 1 })));
  for (const t of TABLES_106) assert.equal(count(t), 0, `${t} 一行没写`);
  assert.equal(cfgRow(DIRS_CFG_KEY), null); assert.equal(setRow(ENG_RULES_KEY), null);
});

test('验收 ③ · PD 改一格:不写原因 400、什么都没写;写了 → 级别变、记录多一条(谁、哪天、从几到几、原因、来源)', () => {
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Eric', dir: 'led', level: 2 })), 400);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Eric', dir: 'led', level: 2, reason: '   ' })), 400);
  two(msg(() => eng(PD, { op: 'level', user: 'Eric', dir: 'led', level: 2, reason: '' })));
  assert.equal(count('eng_levels'), 0); assert.equal(count('eng_log'), 0);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Eric', dir: 'led', level: 2, reason: '跟过两个 LED 项目' })), 200);
  assert.deepEqual(engLevelsOf(d, 'Eric'), { led: 2 });
  const b = EB(PD);
  assert.deepEqual(b.people.Eric.levels, { led: 2 });
  assert.equal(b.log.length, 1);
  assert.deepEqual({ ...b.log[0], id: 0 }, { id: 0, user: 'Eric', dir: 'led', from: 0, to: 2, source: 'manual', reason: '跟过两个 LED 项目', by: PD.name, at: NOW });
  /* 同一级再存一次:不多记 */
  assert.equal(status(() => eng(BD, { op: 'level', user: 'Eric', dir: 'led', level: 2, reason: '重复' })), 200);
  assert.equal(count('eng_log'), 1);
  /* 不对的参数 */
  for (const b2 of [{ level: 5 }, { level: -1 }, { level: 1.5 }, { level: 'x' }, { dir: 'nope' }, { user: '没有这个人' }, { user: 'Skye' }, { user: 'Dylan' }, { user: PD.name }]) {
    const body = { op: 'level', user: 'Eric', dir: 'led', level: 3, reason: 'x', ...b2 };
    assert.equal(status(() => eng(PD, body)), 400, JSON.stringify(b2));
    if (b2.user !== PD.name) two(msg(() => eng(PD, body)));   // 名字本身带中文的那一条不比英文那一半
  }
  assert.match(msg(() => eng(PD, { op: 'level', user: 'Skye', dir: 'led', level: 3, reason: 'x' })), /Skye 的职位级别不在工程师线上/);
  assert.equal(count('eng_log'), 1);
  assert.equal(mrow('Eric').removable, false, '有了工程师矩阵的记录:不能再「移出」(记录要留着)');
});

test('初始化:一次填多格,原因统一填一次;不在工程师线上的人、不认识的方向跳过', () => {
  assert.equal(status(() => eng(PD, { op: 'init', reason: '上线初始化(按 12 月评估)', rows: [
    { user: 'Eric', dir: 'led', level: 3 }, { user: 'Eric', dir: 'prj', level: 2 }, { user: 'Kevin', dir: 'led', level: 1 },
    { user: 'Skye', dir: 'led', level: 3 }, { user: 'Kevin', dir: 'nope', level: 2 }, { user: 'Kevin', dir: 'prj', level: 9 }, { user: 'Kevin', dir: 'ctrl', level: 0 },
  ] })), 200);
  assert.deepEqual(engLevelsOf(d, 'Eric'), { led: 3, prj: 2 });
  assert.deepEqual(engLevelsOf(d, 'Kevin'), { led: 1 });
  assert.deepEqual(engLevelsOf(d, 'Skye'), {});
  const log = EB(PD).log.filter((r) => r.source === 'init');
  assert.equal(log.length, 3);
  assert.ok(log.every((r) => r.reason === '上线初始化(按 12 月评估)' && r.by === PD.name));
  assert.deepEqual(log.find((r) => r.user === 'Eric' && r.dir === 'led'), { ...log.find((r) => r.user === 'Eric' && r.dir === 'led')!, from: 2, to: 3 });
  /* 没写原因:用默认的一句 */
  assert.equal(status(() => eng(PD, { op: 'init', rows: [{ user: 'Kevin', dir: 'prj', level: 1 }] })), 200);
  assert.match(EB(PD).log.find((r) => r.user === 'Kevin' && r.dir === 'prj')!.reason, /上线初始化/);
});

test('验收 ④ · 6 个动作:带教人点了以后出现升级建议,级别没有自动变;申请 → PD / BD 的待办 → 采纳才改级别(来源记「依据动作明细」);不采纳要写原因', () => {
  assert.deepEqual(EB(JM, 'Kevin').rules.acts.map((a) => a.zh), DEFAULT_ENG_RULES.acts.map((a) => a.zh));
  assert.equal(EB(JM, 'Kevin').rules.acts.length, 6);
  /* JM 给 Kevin 的「电视 · MAXHUB」点动作 */
  for (let i = 1; i <= 5; i++) assert.equal(status(() => eng(JM, { op: 'set', user: 'Kevin', dir: 'tv', act: i, level: 2 })), 200);
  assert.equal(EB(JM, 'Kevin').people.Kevin.cells.tv.suggest, null, '5 个指导下做、1 个没做过:还没有建议');
  assert.equal(status(() => eng(JM, { op: 'set', user: 'Kevin', dir: 'tv', act: 6, level: 2 })), 200);
  const c = EB(JM, 'Kevin').people.Kevin.cells.tv;
  assert.deepEqual(c.acts, [2, 2, 2, 2, 2, 2]); assert.equal(c.suggest, 2); assert.equal(c.by, 'JM');
  assert.equal(engLevelsOf(d, 'Kevin').tv, undefined, '级别没有自动变(还是未学)');
  assert.equal(count('eng_act_log', "WHERE user = 'Kevin' AND dir = 'tv'"), 6);
  for (const bad2 of [{ act: 0 }, { act: 7 }, { level: 4 }, { level: -1 }, { level: 1.5 }, { dir: 'nope' }]) assert.equal(status(() => eng(JM, { op: 'set', user: 'Kevin', dir: 'tv', act: 1, level: 1, ...bad2 })), 400, JSON.stringify(bad2));
  /* 带教人申请;PD / BD 不用申请 */
  assert.deepEqual(engTodos(d, PD), []);
  assert.equal(status(() => eng(PD, { op: 'apply', user: 'Kevin', dir: 'tv' })), 400);
  assert.equal(status(() => eng(JM, { op: 'apply', user: 'Kevin', dir: 'led' })), 400, '没有建议不能申请');
  assert.equal(status(() => eng(JM, { op: 'apply', user: 'Kevin', dir: 'tv' })), 200);
  assert.equal(status(() => eng(JM, { op: 'apply', user: 'Kevin', dir: 'tv' })), 400, '申请过了');
  const todo = engTodos(d, PD);
  assert.equal(todo.length, 1);
  assert.deepEqual({ ...todo[0], id: 0 }, { kind: 'engReq', id: 0, user: 'Kevin', dir: 'tv', zh: '电视 · MAXHUB', en: 'TV · MAXHUB', from: 0, to: 2, by: 'JM', at: NOW });
  assert.deepEqual(engTodos(d, JM), [], '只有 PD / BD 有这条待办'); assert.equal(engTodos(d, BD).length, 1);
  assert.ok(EB(PD).people.Kevin.cells.tv.req);
  /* 采纳 */
  assert.equal(status(() => eng(PD, { op: 'adopt', user: 'Kevin', dir: 'tv' })), 200);
  assert.equal(engLevelsOf(d, 'Kevin').tv, 2);
  const row = EB(PD).log.find((r) => r.user === 'Kevin' && r.dir === 'tv')!;
  assert.equal(row.source, 'acts'); assert.equal(row.from, 0); assert.equal(row.to, 2);
  assert.match(row.reason, /^依据：动作明细（6 个动作都不低于「指导下做」）；JM 申请$/);
  assert.deepEqual(engTodos(d, PD), []);
  const after = EB(PD).people.Kevin.cells.tv;
  assert.equal(after.suggest, null); assert.equal(after.req, null); assert.equal(after.last!.status, 'approved');
  assert.equal(status(() => eng(PD, { op: 'adopt', user: 'Kevin', dir: 'tv' })), 400, '现在没有建议');
  /* 再点到 5 个独立做 → 建议可独立;申请;动作改低了 → 申请作废,级别不降 */
  for (let i = 1; i <= 5; i++) eng(JM, { op: 'set', user: 'Kevin', dir: 'tv', act: i, level: 3 });
  assert.equal(EB(JM, 'Kevin').people.Kevin.cells.tv.suggest, 3);
  assert.equal(status(() => eng(JM, { op: 'apply', user: 'Kevin', dir: 'tv' })), 200);
  eng(JM, { op: 'set', user: 'Kevin', dir: 'tv', act: 6, level: 0 });
  assert.equal(EB(PD).people.Kevin.cells.tv.req, null); assert.deepEqual(engTodos(d, PD), []);
  assert.equal((d.prepare("SELECT status FROM eng_reqs WHERE user = 'Kevin' AND dir = 'tv' ORDER BY id DESC").get() as { status: string }).status, 'void');
  assert.equal(engLevelsOf(d, 'Kevin').tv, 2, '不自动降级');
  /* 不采纳:要写原因 */
  eng(JM, { op: 'set', user: 'Kevin', dir: 'tv', act: 6, level: 2 });
  assert.equal(status(() => eng(JM, { op: 'apply', user: 'Kevin', dir: 'tv' })), 200);
  const id = engTodos(d, PD)[0].id;
  assert.equal(status(() => eng(PD, { op: 'reject', id })), 400);
  two(msg(() => eng(PD, { op: 'reject', id, note: '' })));
  assert.equal(status(() => eng(PD, { op: 'reject', id, note: '再独立做一个项目' })), 200);
  assert.equal(status(() => eng(PD, { op: 'reject', id, note: '再来一次' })), 400, '处理过了');
  const last = EB(JM, 'Kevin').people.Kevin.cells.tv.last!;
  assert.equal(last.status, 'rejected'); assert.equal(last.note, '再独立做一个项目'); assert.equal(last.decidedBy, PD.name);
  assert.equal(engLevelsOf(d, 'Kevin').tv, 2);
  /* PD / BD 也可以不等申请直接采纳 */
  assert.equal(status(() => eng(BD, { op: 'adopt', user: 'Kevin', dir: 'tv' })), 200);
  assert.equal(engLevelsOf(d, 'Kevin').tv, 3);
  assert.match(EB(PD).log.find((r) => r.user === 'Kevin' && r.dir === 'tv' && r.to === 3)!.reason, /^依据：动作明细（6 个动作里 5 个到「独立做」，其余不低于「指导下做」）$/);
});

test('动作的文字、升级建议的条件:PD / BD 可以改;必须正好 6 个', () => {
  const next = { ...DEFAULT_ENG_RULES, acts: DEFAULT_ENG_RULES.acts.map((a, i) => (i === 2 ? { zh: '技术方案:系统图、设备清单、点位表', en: 'Technical proposal: system diagram, equipment list, point schedule' } : a)), indepFull: 6 };
  assert.equal(status(() => eng(PD, { op: 'rules', rules: { ...next, acts: next.acts.slice(0, 5) } })), 400);
  assert.equal(status(() => eng(PD, { op: 'rules', rules: { ...next, acts: [...next.acts, next.acts[0]] } })), 400);
  assert.equal(status(() => eng(PD, { op: 'rules', rules: { ...next, acts: next.acts.map((a, i) => (i ? a : { zh: '', en: 'x' })) } })), 400);
  assert.equal(setRow(ENG_RULES_KEY), null);
  assert.equal(status(() => eng(PD, { op: 'rules', rules: next })), 200);
  assert.deepEqual(EB(JM, 'Kevin').rules, next);
  assert.equal(EB(PD).people.Kevin.cells.tv.suggest, null);
  /* 改回出厂值(后面的测试按出厂值走) */
  assert.equal(status(() => eng(BD, { op: 'rules', rules: DEFAULT_ENG_RULES })), 200);
  assert.deepEqual(EB(PD).rules, DEFAULT_ENG_RULES);
  /* PM 的 8 个动作的规则没有被碰 */
  assert.equal(setRow('rules081'), null);
});

let AUDIO = '';
test('验收 ② · 技术方向:加「音响」→ 多一列、所有人未学;停用 → 这一列没有了、库里的记录还在;启用 → 恢复;改名;出厂的样子不留配置', () => {
  /* 停用再启用一个出厂的方向:回到出厂的样子,库里不留这一行 */
  assert.equal(status(() => eng(PD, { op: 'dirOff', dir: 'ctrl' })), 200);
  assert.ok(cfgRow(DIRS_CFG_KEY));
  assert.deepEqual(EB(PD).dirs.map((x) => [x.key, !!x.off]), [['led', false], ['prj', false], ['tv', false], ['ctrl', true]], 'PD / BD 的清单里停用的也在(好重新启用)');
  assert.deepEqual(EB(JM, 'Kevin').dirs.map((x) => x.key), ['led', 'prj', 'tv'], '别人拿到的只有没停用的');
  assert.equal(status(() => eng(PD, { op: 'dirOff', dir: 'ctrl', off: false })), 200);
  assert.equal(cfgRow(DIRS_CFG_KEY), null, '和出厂一样:不留这一行');
  /* 加 */
  assert.equal(status(() => eng(PD, { op: 'dirAdd', zh: '音响', en: 'Audio' })), 200);
  const b = EB(PD);
  assert.equal(b.dirs.length, 5);
  AUDIO = b.dirs[4].key;
  assert.match(AUDIO, /^d[0-9a-z]{5}$/);
  assert.deepEqual(b.dirs[4], { key: AUDIO, zh: '音响', en: 'Audio' });
  for (const n of ['Eric', 'Kevin']) assert.equal(b.people[n].levels[AUDIO] || 0, 0, `${n} 在新方向上是未学`);
  for (const [zh, en] of [['音响', ''], ['音 响', ''], ['新的', 'audio'], ['LED', ''], ['', 'x']]) {
    assert.equal(status(() => eng(PD, { op: 'dirAdd', zh, en })), 400, `${zh} / ${en}`);
    two(msg(() => eng(PD, { op: 'dirAdd', zh, en })));
  }
  assert.equal(EB(PD).dirs.length, 5);
  /* 给 Eric 的音响定一级,再点两个动作 */
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Eric', dir: AUDIO, level: 3, reason: '做过三个音响项目' })), 200);
  assert.equal(status(() => eng(PD, { op: 'set', user: 'Eric', dir: AUDIO, act: 1, level: 3 })), 200);
  const rows0 = [table('eng_levels'), table('eng_log'), table('eng_acts'), table('eng_act_log')];
  /* 停用:这一列没有了;记录还在;这一列上不能再改 */
  assert.equal(status(() => eng(PD, { op: 'dirOff', dir: AUDIO })), 200);
  assert.deepEqual(activeDirs(EB(PD).dirs).map((x) => x.key), ['led', 'prj', 'tv', 'ctrl']);
  assert.deepEqual(EB(ERIC, 'Eric').dirs.map((x) => x.key), ['led', 'prj', 'tv', 'ctrl']);
  assert.deepEqual([table('eng_levels'), table('eng_log'), table('eng_acts'), table('eng_act_log')], rows0, '库里的记录一行没少');
  assert.equal(engLevelsOf(d, 'Eric')[AUDIO], 3);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Eric', dir: AUDIO, level: 4, reason: 'x' })), 400);
  assert.match(msg(() => eng(PD, { op: 'level', user: 'Eric', dir: AUDIO, level: 4, reason: 'x' })), /已停用/);
  assert.equal(status(() => eng(PD, { op: 'set', user: 'Eric', dir: AUDIO, act: 2, level: 3 })), 400);
  assert.equal(status(() => eng(PD, { op: 'init', rows: [{ user: 'Eric', dir: AUDIO, level: 1 }] })), 200);
  assert.equal(engLevelsOf(d, 'Eric')[AUDIO], 3, '初始化也不动停用的方向');
  assert.equal(engPromoLevels(d, 'Eric')[AUDIO], undefined, '晋级条件不数停用的方向');
  /* 启用:恢复 */
  assert.equal(status(() => eng(BD, { op: 'dirOff', dir: AUDIO, off: false })), 200);
  const back = EB(PD);
  assert.deepEqual(back.dirs[4], { key: AUDIO, zh: '音响', en: 'Audio' });
  assert.equal(back.people.Eric.levels[AUDIO], 3);
  assert.deepEqual(back.people.Eric.cells[AUDIO].acts, [3, 0, 0, 0, 0, 0]);
  assert.equal(engPromoLevels(d, 'Eric')[AUDIO], 3);
  /* 改名(出厂的 4 个也可以改);名字不能和别的方向一样 */
  assert.equal(status(() => eng(PD, { op: 'dirRename', dir: 'led', zh: 'LED 屏', en: 'LED wall' })), 200);
  assert.deepEqual(EB(PD).dirs[0], { key: 'led', zh: 'LED 屏', en: 'LED wall' });
  assert.equal(engLevelsOf(d, 'Eric').led, 3, '改名不动级别');
  assert.equal(status(() => eng(PD, { op: 'dirRename', dir: 'led', zh: '音响', en: '' })), 400);
  assert.equal(status(() => eng(PD, { op: 'dirRename', dir: 'nope', zh: 'x', en: '' })), 400);
  assert.equal(status(() => eng(PD, { op: 'dirRename', dir: 'led', zh: 'LED', en: '' })), 200);
  assert.deepEqual(EB(PD).dirs[0], { key: 'led', zh: 'LED', en: 'LED' });
  /* 至少留一个没停用的 */
  for (const k of ['led', 'prj', 'tv', 'ctrl']) assert.equal(status(() => eng(PD, { op: 'dirOff', dir: k })), 200);
  assert.equal(status(() => eng(PD, { op: 'dirOff', dir: AUDIO })), 400);
  two(msg(() => eng(PD, { op: 'dirOff', dir: AUDIO })));
  for (const k of ['led', 'prj', 'tv', 'ctrl']) assert.equal(status(() => eng(PD, { op: 'dirOff', dir: k, off: false })), 200);
  assert.deepEqual(EB(PD).dirs.map((x) => [x.key, !!x.off]), [['led', false], ['prj', false], ['tv', false], ['ctrl', false], [AUDIO, false]]);
});

test('验收 ⑦ · 晋级条件自动算:Junior Engineer 2 个方向「可独立」→ 第 1 条满足;改回去 → 不满足;只数没有停用的方向;可带教也算', () => {
  const item = (n: string, id: string) => mrow(n).promo!.items.find((x) => x.id === id)!;
  /* Kevin(Junior Engineer):现在 led 了解、prj 了解、tv 可独立 → 1 个 */
  assert.deepEqual(engPromoLevels(d, 'Kevin'), { led: 1, prj: 1, tv: 3, ctrl: 0, [AUDIO]: 0 });
  assert.deepEqual(mrow('Kevin').promo!.items.map((x) => [x.id, x.auto, x.met]), [['d0', true, false], ['x.survey2', false, false], ['x.exam', false, false]]);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Kevin', dir: 'led', level: 3, reason: '独立做完一个 LED 项目' })), 200);
  assert.equal(item('Kevin', 'd0').met, true, '2 个方向可独立:自动满足');
  const pf = profileFor(d, KEVIN as never, 'Kevin', NOW) as unknown as { ladder: { items: { id: string; met: boolean | null; nowZh: string; nowEn: string }[] } };
  assert.deepEqual(pf.ladder.items.find((x) => x.id === 'd0'), { ...pf.ladder.items.find((x) => x.id === 'd0')!, met: true, nowZh: '现在 2 个', nowEn: 'now 2' });
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Kevin', dir: 'led', level: 2, reason: '改回去' })), 200);
  assert.equal(item('Kevin', 'd0').met, false, '改回去:不满足');
  assert.equal((profileFor(d, PD as never, 'Kevin', NOW) as unknown as { ladder: { items: { id: string; met: boolean; nowZh: string }[] } }).ladder.items.find((x) => x.id === 'd0')!.nowZh, '现在 1 个');
  /* 可带教也算到了可独立 */
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Kevin', dir: 'led', level: 4, reason: 'x' })), 200);
  assert.equal(item('Kevin', 'd0').met, true);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Kevin', dir: 'led', level: 1, reason: 'x' })), 200);
  /* 停用的方向不算:音响可独立 + tv 可独立 = 2 → 停用音响 → 1 */
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Kevin', dir: AUDIO, level: 3, reason: 'x' })), 200);
  assert.equal(item('Kevin', 'd0').met, true);
  assert.equal(status(() => eng(PD, { op: 'dirOff', dir: AUDIO })), 200);
  assert.equal(item('Kevin', 'd0').met, false, '停用的方向不算');
  assert.equal(status(() => eng(PD, { op: 'dirOff', dir: AUDIO, off: false })), 200);
  assert.equal(item('Kevin', 'd0').met, true);
  /* 手动确认的那几条照旧(勘测 + 图纸、技术测验);以前手动确认过的「技术方向」不再算数 */
  assert.equal(status(() => run(PD, { op: 'promoCheck', user: 'Kevin', item: `${mrow('Kevin').promo!.id}.survey2`, done: true })), 200);
  assert.equal(item('Kevin', 'x.survey2').met, true);
  /* Eric(Engineer → Senior Engineer):3 个可独立 + 1 个可带教 */
  assert.deepEqual(engPromoLevels(d, 'Eric'), { led: 3, prj: 2, tv: 0, ctrl: 0, [AUDIO]: 3 });
  assert.deepEqual(mrow('Eric').promo!.items.filter((x) => /^d\d$/.test(x.id)).map((x) => [x.id, x.auto, x.met]), [['d0', true, false], ['d1', true, false]]);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Eric', dir: 'prj', level: 4, reason: '带过 Kevin 做投影' })), 200);
  assert.deepEqual(mrow('Eric').promo!.items.filter((x) => /^d\d$/.test(x.id)).map((x) => [x.id, x.met]), [['d0', true], ['d1', true]]);
  /* PM 线的人的晋级条件没有这几条 */
  assert.equal(mrow('Alice').promo!.items.some((x) => /^d\d$/.test(x.id)), false);
});

test('验收 ⑥ · Dylan 设成 Junior Engineer:PM 矩阵里那两格还在库里;「派项目限制」的判断不变;工程师矩阵里从未学开始,下面一行「备查」;换回 PM 线两边的数据都在', () => {
  const lv0 = JSON.stringify(levelsOf(d, 'Dylan'));
  assert.deepEqual(levelsOf(d, 'Dylan'), { led: 2, control: 2 });
  const gate0 = JSON.stringify(['led', 'av', 'cgi', 'ani'].map((s) => [checkPkgOwner(s, 'Dylan', true), checkPkgOwner(s, 'Dylan', false)]));
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  assert.equal(JSON.stringify(levelsOf(d, 'Dylan')), lv0, '库里 PM 矩阵的两格还是「可协助」');
  assert.equal(JSON.stringify(['led', 'av', 'cgi', 'ani'].map((s) => [checkPkgOwner(s, 'Dylan', true), checkPkgOwner(s, 'Dylan', false)])), gate0, '派项目限制对他的判断和之前一样');
  const b = EB(PD);
  assert.deepEqual(Object.keys(b.people).sort(), ['Dylan', 'Eric', 'Kevin']);
  assert.deepEqual(b.people.Dylan.levels, {}, '工程师矩阵里都是未学(不自动搬)');
  assert.deepEqual(b.people.Dylan.old, [{ biz: 'led', zh: 'LED · 投影 · MAXHUB', en: 'LED · Projection', level: 2 }, { biz: 'control', zh: '中控', en: 'Show Control', level: 2 }]);
  assert.match(oldPmText(b.people.Dylan.old, 'zh'), /LED · 投影 · MAXHUB「可协助」、中控「可协助」/);
  assert.deepEqual(b.people.Eric.old, [], 'Eric 原来在 PM 矩阵里都是未学');
  assert.equal(sideOf(positions(), mrow('Dylan').pmLevel), 'eng', '页面上他在工程师那一张');
  assert.deepEqual(mrow('Dylan').levels.led, 2, '数据没动(PM 那一张不显示他,换回来就有)');
  /* JM 是他的带教人:看得到他这一行,能点动作 */
  assert.equal(EB(JM, 'Dylan').people.Dylan.canEdit, true);
  assert.equal(status(() => eng(JM, { op: 'set', user: 'Dylan', dir: 'led', act: 1, level: 2 })), 200);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Dylan', dir: 'led', level: 2, reason: '按原来的可协助' })), 200);
  /* 换回 PM 线:不在工程师矩阵里了;工程师矩阵的数据留着;PM 矩阵的级别都在 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'coord', confirm: true })), 200);
  assert.deepEqual(Object.keys(EB(PD).people).sort(), ['Eric', 'Kevin']);
  assert.deepEqual(EB(JM, 'Dylan').people, {});
  assert.deepEqual(engLevelsOf(d, 'Dylan'), { led: 2 }, '工程师矩阵的数据留着');
  assert.equal(JSON.stringify(levelsOf(d, 'Dylan')), lv0);
  assert.equal(status(() => eng(PD, { op: 'level', user: 'Dylan', dir: 'led', level: 3, reason: 'x' })), 400, '不在工程师线上:改不了');
  assert.equal(status(() => eng(JM, { op: 'set', user: 'Dylan', dir: 'led', act: 1, level: 3 })), 400);
  /* 再转过去:原来的还在 */
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'jr_engineer', confirm: true })), 200);
  assert.deepEqual(EB(PD).people.Dylan.levels, { led: 2 });
  assert.deepEqual(EB(PD).people.Dylan.cells.led.acts, [2, 0, 0, 0, 0, 0]);
  assert.equal(status(() => run(PD, { op: 'setPmLevel', user: 'Dylan', level: 'coord', confirm: true })), 200);
});

test('验收 ⑧ · PM 线每个人的业务级别、动作明细、升级建议、晋级条件,和工程师矩阵动之前完全一样;PM 的 5 张表一个字没变', () => {
  assert.equal(pmSnap(), before);
});

test('用户改名:工程师矩阵的级别、记录、动作明细、申请里的名字跟着改', () => {
  const id = listUsers().find((u) => u.name === 'Kevin')!.id;
  const n0 = TABLES_106.map((t) => count(t, 'WHERE user = ?', 'Kevin'));
  assert.ok(n0.every((n) => n > 0), JSON.stringify(n0));
  const lv = engLevelsOf(d, 'Kevin');
  updateUser(id, { name: 'Kevin Lee' });
  assert.deepEqual(TABLES_106.map((t) => count(t, 'WHERE user = ?', 'Kevin Lee')), n0);
  assert.deepEqual(TABLES_106.map((t) => count(t, 'WHERE user = ?', 'Kevin')), [0, 0, 0, 0, 0]);
  assert.deepEqual(engLevelsOf(d, 'Kevin Lee'), lv);
  assert.deepEqual(Object.keys(EB(PD).people).sort(), ['Eric', 'Kevin Lee']);
  /* 改的人的名字也跟着改 */
  const jm = listUsers().find((u) => u.name === 'JM')!.id;
  const by0 = count('eng_acts', "WHERE by = 'JM'") + count('eng_reqs', "WHERE by = 'JM'");
  assert.ok(by0 > 0);
  updateUser(jm, { name: 'JM Tan' });
  assert.equal(count('eng_acts', "WHERE by = 'JM Tan'") + count('eng_reqs', "WHERE by = 'JM Tan'"), by0);
  assert.equal(count('eng_acts', "WHERE by = 'JM'"), 0);
  updateUser(jm, { name: 'JM' }); updateUser(id, { name: 'Kevin' });
  assert.deepEqual(engLevelsOf(d, 'Kevin'), lv);
});

test('关卡过关用的接口(REQ-107 会调):只升不降,来源记 stage', () => {
  d.transaction(() => {
    assert.equal(setEngLevel(d, { user: 'Kevin', dir: 'ctrl', level: 1, source: 'stage', reason: '关 E1', by: '系统', at: NOW, raiseOnly: true }), true);
    assert.equal(setEngLevel(d, { user: 'Kevin', dir: 'tv', level: 1, source: 'stage', by: '系统', at: NOW, raiseOnly: true }), false, '已经更高:不降');
  })();
  assert.equal(engLevelsOf(d, 'Kevin').ctrl, 1); assert.equal(engLevelsOf(d, 'Kevin').tv, 3);
  assert.equal(EB(PD).log.find((r) => r.user === 'Kevin' && r.dir === 'ctrl')!.source, 'stage');
});

test('回退:有内容时停下并列出是谁的,一行不改;--force 才删 5 张表和 2 行配置;PM 的能力矩阵、用户表、别的配置一个字不动;再升级 = 空表', async () => {
  const rest = () => JSON.stringify([
    ...['skill_levels', 'skill_log', 'skill_acts', 'skill_act_log', 'skill_reqs', 'tr_promo'].map(table),
    d.prepare('SELECT name, role, pm_level, mentor, novice_start FROM users ORDER BY id').all(),
    d.prepare('SELECT key, value FROM tr_config WHERE key <> ? ORDER BY key').all(DIRS_CFG_KEY),
    d.prepare('SELECT key, value FROM app_settings WHERE key <> ? ORDER BY key').all(ENG_RULES_KEY),
  ]);
  const rest0 = rest(), mine0 = TABLES_106.map(table).join('|');
  assert.ok(cfgRow(DIRS_CFG_KEY), '技术方向改过(加了音响)'); assert.ok(setRow(ENG_RULES_KEY), '动作的规则存过');
  const dry = rollback106(d, { apply: false });
  assert.equal(dry.ran, true); assert.equal(dry.blocked, true);
  assert.deepEqual(dry.tables.map((t) => t.name), [...TABLES_106]);
  assert.deepEqual(dry.people.map((p) => p.user), ['Dylan', 'Eric', 'Kevin']);
  assert.ok(dry.people.find((p) => p.user === 'Kevin')!.acts === 6 && dry.people.find((p) => p.user === 'Kevin')!.reqs === 3);
  const stop = rollback106(d, { apply: true });
  assert.equal(stop.blocked, true);
  assert.equal(TABLES_106.map(table).join('|'), mine0, '停下:一行没改');
  assert.ok(cfgRow(DIRS_CFG_KEY));
  /* 回退脚本本身:在库的副本上真的跑 */
  const copyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-106-rb-'));
  const copy = path.join(copyDir, 'audax.db');
  await d.backup(copy);
  const root = path.resolve(import.meta.dirname, '../../..');
  const script = (...args: string[]) => spawnSync(process.execPath, ['--no-warnings', '--import', './scripts/ts-register.mjs', 'scripts/req106-rollback.ts', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, AUDAX_DATA_DIR: copyDir } });
  const tablesIn = (f: string) => { const x = new Database(f, { readonly: true }); const t = (x.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'eng_%' ORDER BY name").all() as { name: string }[]).map((r) => r.name); const c = [x.prepare('SELECT value FROM tr_config WHERE key = ?').get(DIRS_CFG_KEY), x.prepare('SELECT value FROM app_settings WHERE key = ?').get(ENG_RULES_KEY)].map((r) => !!r); const lv = JSON.stringify(x.prepare('SELECT * FROM skill_levels ORDER BY user, biz').all()); x.close(); return { t, c, lv }; };
  const t0 = tablesIn(copy);
  for (const args of [[], ['--apply']]) {
    const out = script(...args);
    assert.equal(out.status, args.length ? 1 : 0, out.stderr + out.stdout);
    assert.match(out.stdout, /停下:工程师能力矩阵里有 3 个人的内容/);
    assert.match(out.stdout, /没有改库/);
    assert.match(out.stdout, /· Kevin —— 级别 \d 格、改级别的记录 \d+ 条、动作明细 6 个、升级申请 3 条/);
    assert.deepEqual(tablesIn(copy), t0);
    assert.equal(fs.existsSync(path.join(copyDir, 'backups')), false, '停下的时候不备份、不写报告');
  }
  const pre = script('--force');
  assert.equal(pre.status, 0, pre.stderr); assert.match(pre.stdout, /这是预览,没有改库/); assert.deepEqual(tablesIn(copy), t0);
  const done = script('--apply', '--force');
  assert.equal(done.status, 0, done.stderr + done.stdout);
  assert.match(done.stdout, /回退完成:删掉 5 张表;PM 的能力矩阵、用户表、别的配置一个字没变/);
  const t1 = tablesIn(copy);
  assert.deepEqual(t1.t, []); assert.deepEqual(t1.c, [false, false]); assert.equal(t1.lv, t0.lv);
  assert.equal(fs.readdirSync(path.join(copyDir, 'backups')).filter((f) => /^pre-req106-rollback-.*\.db$/.test(f)).length, 1);
  const files = fs.readdirSync(path.join(copyDir, 'migrations'));
  const json = JSON.parse(fs.readFileSync(path.join(copyDir, 'migrations', files.find((f) => /^106-eng-matrix-rollback-.*\.json$/.test(f))!), 'utf8')) as { tables: Record<string, unknown[]>; config: { dirs: string | null; rules: string | null } };
  assert.equal(JSON.stringify(json.tables.eng_levels), table('eng_levels'), 'JSON 里有一份回退前的内容');
  assert.ok(json.config.dirs && json.config.rules);
  assert.ok(files.some((f) => /^106-eng-matrix-rollback-.*\.md$/.test(f)));
  const again = script('--apply');
  assert.equal(again.status, 0); assert.match(again.stdout, /没有要回退的/);
  /* 在这个库上:--force 删掉;别的一个字没变;再建表(= 再升级)是空的,出厂 4 个方向 */
  const forced = rollback106(d, { apply: true, force: true });
  assert.equal(forced.blocked, false);
  for (const t of TABLES_106) assert.equal(d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t), undefined, t);
  assert.equal(cfgRow(DIRS_CFG_KEY), null); assert.equal(setRow(ENG_RULES_KEY), null);
  assert.equal(rest(), rest0, 'PM 的能力矩阵、手动确认的晋级条件、用户表、别的配置一个字没变');
  assert.equal(rollback106(d, { apply: false }).ran, false);
  ensure106(d);
  const fresh = EB(PD);
  assert.deepEqual(fresh.dirs, DEFAULT_ENG_DIRS); assert.deepEqual(fresh.people.Eric.levels, {}); assert.deepEqual(fresh.log, []);
  assert.equal(pmSnap(), before);
});
