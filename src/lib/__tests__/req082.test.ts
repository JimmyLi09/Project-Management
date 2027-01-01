/* REQ-082 · 情境卡:客户常见情况的卡片库与每周抽题。
   验收(文档 §3)逐条:抽一题、打 2 分 → 这个人本周带教记录的情境题得分是 2,能看到是哪张卡;同一个人连续抽 4 周不重复(卡 ≥ 4 张);
   停用一张卡 → 不再被抽到,之前的记录仍显示卡片标题;新人账号能读卡片、不能改、看不到别人的得分。
   另加:只加表和字段、出厂 10 张卡只导一次、打分时这一周还没保存过记录(只有情境题得分的周)、0 – 3 分的说明可改、接口 403 / 400、改名。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { ensure062, ensure068, setMentor, setNoviceStart, setPmLevel } from '../../server/trainStore.ts';
import { coachAct, coachBundle, coachTodos, ensure080, weeksOf } from '../../server/coach080.ts';
import { CardError, TABLES_082, cardAct, cardBundle, cardsOf, drawsOf, ensure082, getCardRules, rename082 } from '../../server/card082.ts';
import { DEFAULT_COACH_RULES, addWeeks, readiness, series, valueOf, verdict, type CoachWeek } from '../coach080.ts';
import {
  DEFAULT_CARD_RULES, SEED_CARDS, cardText, cleanCard, drawTitle, pickCard, scoreLine, validateCardRules, type DrawLite,
} from '../card082.ts';

const CJK = /[㐀-鿿]/;
const at = (y: number, m: number, d: number, hh = 10) => new Date(y, m - 1, d, hh).getTime();
/* 2026-12-07 是周一;2026-12-11 是周五 */
const W = '2026-12-07';
const WED = at(2026, 12, 9), FRI = at(2026, 12, 11);
const DAY = 86400000;

function db(now = WED) {
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT, name TEXT NOT NULL, role TEXT NOT NULL, position TEXT NOT NULL DEFAULT '', disabled INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0);`);
  const u = d.prepare('INSERT INTO users (username, name, role, position) VALUES (?, ?, ?, ?)');
  u.run('pd', 'PD', 'director', 'PD'); u.run('fw', 'FW', 'bd', ''); u.run('jm', 'JM', 'pm', 'Senior PM'); u.run('alice', 'Alice', 'pm', '');
  u.run('kai', 'Kai Sheng', 'pm', ''); u.run('ken', 'Ken', 'pm', 'PM'); u.run('candy', 'Candy', 'sales', 'Sales');
  ensure062(d); ensure068(d); ensure080(d); ensure082(d, now);
  setPmLevel(d, 'JM', 'senior');
  /* 真实情况:带教人 JM 是 Senior PM(不是 PD / BD),带 Alice(在新人期);Kai Sheng 也在新人期,带教人是 PD */
  setMentor(d, 'Alice', 'JM'); setNoviceStart(d, 'Alice', at(2026, 11, 2));
  setMentor(d, 'Kai Sheng', 'PD'); setNoviceStart(d, 'Kai Sheng', at(2026, 11, 2));
  return d;
}
const PD = { name: 'PD', role: 'director' }, FW = { name: 'FW', role: 'bd' }, JM = { name: 'JM', role: 'pm' };
const ALICE = { name: 'Alice', role: 'pm' }, KEN = { name: 'Ken', role: 'pm' }, CANDY = { name: 'Candy', role: 'sales' };
type U = { name: string; role: string };
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { return e instanceof CardError ? e.status : 500; } };
const cnt = (d: Database.Database, sql: string) => (d.prepare(sql).get() as { n: number }).n;
const tables = (d: Database.Database) => (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((r) => r.name);
/* 可以重放的随机数 */
const rng = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
const draw = (d: Database.Database, me: U, user: string, now = WED, rand: () => number = Math.random) => cardAct(d, me, { op: 'draw', user }, now, rand).draw!;
const score = (d: Database.Database, me: U, id: number, sc: unknown, now = WED) => cardAct(d, me, { op: 'score', draw: id, score: sc }, now);
const week = (d: Database.Database, user: string, w = W) => weeksOf(d, user).find((x) => x.week === w);
const NEW = { situation: '客户临时要加一个夜景角度', explain: '说明夜景要重新布灯，需要多 2 天', planA: '加在下一轮一起出', planB: '这一轮加，交付顺延 2 天' };

test('REQ-082 · 只加 2 张表(+ 周记录 2 个字段),重复执行不出错;出厂 10 张卡只导一次(中文 + 英文);0 – 3 分的出厂说明', () => {
  const d = db();
  const before = tables(d);
  for (const t of TABLES_082) assert.ok(before.includes(t), t);
  const cols = (d.prepare('PRAGMA table_info(coach_weeks)').all() as { name: string }[]).map((c) => c.name);
  assert.ok(cols.includes('card_title') && cols.includes('draft'));
  const cards = cardsOf(d);
  assert.equal(cards.length, 10);
  assert.deepEqual(cards.map((c) => c.id), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10']);
  assert.equal(cards[0].situation, '客户说「更高级一点」，没有具体意见');
  assert.equal(cards[6].situation, '发的是 progress，客户当成成品挑细节');
  assert.equal(cards[9].planA, '由 Sales 报加图费用');
  assert.ok(cards.every((c) => c.active && c.explain && c.planA && c.planB && c.biz === '' && c.project === ''));
  assert.ok(cards.every((c) => c.situationEn && c.explainEn && c.planAEn && c.planBEn && !CJK.test(c.situationEn + c.explainEn + c.planAEn + c.planBEn)), '出厂的卡都有英文');
  assert.equal(SEED_CARDS.length, 10);
  /* 带教人改了一张、停用了一张 → 再启动不会被盖回去,也不会重新导入 */
  /* REQ-101:卡片的增改、停用只有 PD / BD(以前带教人也能) */
  cardAct(d, PD, { ...cards[0], op: 'edit', id: 'c1', situation: '客户说「高级一点」' });
  cardAct(d, PD, { op: 'toggle', id: 'c2', active: false });
  ensure080(d); ensure082(d); ensure082(d);
  assert.deepEqual(tables(d), before);
  assert.equal(cardsOf(d).length, 10);
  assert.equal(cardsOf(d)[0].situation, '客户说「高级一点」');
  assert.equal(cardsOf(d)[1].active, false);
  assert.equal(cnt(d, "SELECT COUNT(*) n FROM app_settings WHERE key = 'rules082'"), 0, '升级本身不写规则');
  assert.equal(scoreLine(getCardRules(d), 'zh'), '0 答不出 · 1 有解释没方案 · 2 有解释和一个方案 · 3 解释专业且给两个方案');
  assert.ok(!CJK.test(scoreLine(getCardRules(d), 'en')));
});

test('REQ-082 · 一张卡:情况、怎么解释、两个方案必填;来自哪个项目、关联业务、英文可空;英文界面没填英文的显示中文', () => {
  const ok = cleanCard({ ...NEW, project: ' Marina One ', biz: 'anim' });
  assert.ok(ok.ok);
  if (ok.ok) { assert.equal(ok.card.project, 'Marina One'); assert.equal(ok.card.biz, 'anim'); assert.equal(ok.card.situationEn, ''); }
  for (const k of ['situation', 'explain', 'planA', 'planB']) assert.equal(cleanCard({ ...NEW, [k]: '  ' }).ok, false, k);
  assert.equal(cleanCard({ ...NEW, biz: 'nope' }).ok, false);
  assert.equal(cleanCard({ ...NEW, situation: '长'.repeat(121) }).ok, false);
  assert.equal(cleanCard({ ...NEW, biz: '' }).ok, true, '不选业务 = 通用');
  const c = { ...SEED_CARDS[0], explainEn: '' };
  assert.equal(cardText(c, 'zh').situation, c.situation);
  assert.equal(cardText(c, 'en').situation, c.situationEn);
  assert.equal(cardText(c, 'en').explain, c.explain, '没填英文 → 显示中文');
  /* 历史记录里的标题:留的是打分时的中文;英文界面只在卡片没改过字、又有英文时显示英文 */
  assert.equal(drawTitle(c.situation, c, 'zh'), c.situation);
  assert.equal(drawTitle(c.situation, c, 'en'), c.situationEn);
  assert.equal(drawTitle(c.situation, { ...c, situation: '改过的' }, 'en'), c.situation, '卡片后来改了字 → 照原样');
  assert.equal(drawTitle(c.situation, { ...c, situationEn: '' }, 'en'), c.situation);
  assert.equal(drawTitle(c.situation, null, 'en'), c.situation, '只读的人看不到停用的卡 → 照原样');
});

test('REQ-082 · 抽题:最近 4 周答过的不重复;这一周换题不出同一张;卡不够时才重复,而且不连着出同一张', () => {
  const four = ['a', 'b', 'c', 'd'];
  const ans = (card: string, wk: string, t: number): DrawLite => ({ card, week: wk, score: 2, at: t });
  for (let seed = 1; seed <= 200; seed++) {
    const r = rng(seed);
    /* 4 张卡、连续 4 周各抽一题、都打了分 → 4 张都不一样;第 5 周卡不够了,可以重复,但不是上周那张 */
    const hist: DrawLite[] = [];
    for (let i = 0; i < 4; i++) { const wk = addWeeks(W, i); const c = pickCard(four, hist, wk, r)!; assert.ok(!hist.some((h) => h.card === c), `seed ${seed} 第 ${i + 1} 周重复了`); hist.push(ans(c, wk, i)); }
    const fifth = pickCard(four, hist, addWeeks(W, 4), r)!;
    assert.equal(fifth, hist[0].card, '第 5 周:只有第 1 周那张不在最近 4 周里');
    /* 10 张卡:前 4 周答过的 + 这周已经抽出来的都不出 */
    const ten = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'];
    const h2: DrawLite[] = [ans('1', addWeeks(W, -4), 1), ans('2', addWeeks(W, -3), 2), ans('3', addWeeks(W, -1), 3), { card: '4', week: W, score: null, at: 4 }];
    assert.ok(!['1', '2', '3', '4'].includes(pickCard(ten, h2, W, r)!));
    /* 以前抽出来没打分的(换掉的题)不算答过 */
    assert.ok(['x', 'y'].includes(pickCard(['x', 'y'], [{ card: 'x', week: addWeeks(W, -1), score: null, at: 1 }, ans('y', addWeeks(W, -6), 0)], W, r)!));
    /* 2 张卡:上周答过 a → 这周出 b;换一题 → 回到 a(不连着出 b) */
    assert.equal(pickCard(['a', 'b'], [ans('a', addWeeks(W, -1), 1)], W, r), 'b');
    assert.equal(pickCard(['a', 'b'], [ans('a', addWeeks(W, -1), 1), { card: 'b', week: W, score: null, at: 2 }], W, r), 'a');
  }
  assert.equal(pickCard(['only'], [ans('only', W, 1)], W), 'only', '只有一张卡');
  assert.equal(pickCard([], [], W), null);
});

test('REQ-082 · 验收 1:抽一题、打 2 分 → 本周带教记录的情境题得分是 2,能看到是哪张卡(这一周已经保存过记录:只改情境题这一项)', () => {
  const d = db();
  coachAct(d, JM, { op: 'save', user: 'Alice', week: W, repOk: 4, repAll: 5, intervene: 2, selfOk: 1, takeover: 1, scenario: '', next: '文件名标明 WIP' }, WED - DAY);
  const id = draw(d, JM, 'Alice');
  const b = cardBundle(d, JM, WED, 'draw');   // REQ-101:带教人读的是「抽题」那一份(只有抽到的那一张)
  assert.deepEqual(b.cards.map((c) => c.id), [b.people.find((p) => p.name === 'Alice')!.draw!.card], '只拿到抽到的那一张');
  const pending = b.people.find((p) => p.name === 'Alice')!.draw!;
  assert.equal(pending.id, id);
  assert.equal(pending.score, null);
  assert.equal(week(d, 'Alice')!.scenario, null, '抽出来还没打分:记录不变');
  score(d, JM, id, 2);
  const w = week(d, 'Alice')!;
  assert.equal(w.scenario, 2);
  assert.equal(w.card, pending.card);
  assert.equal(w.cardTitle, cardsOf(d).find((c) => c.id === pending.card)!.situation, '能看到是哪张卡');
  assert.deepEqual([w.repOk, w.repAll, w.intervene, w.selfOk, w.takeover, w.next, w.draft], [4, 5, 2, 1, 1, '文件名标明 WIP', false], '别的项没动');
  assert.equal(cnt(d, 'SELECT COUNT(*) n FROM coach_weeks'), 1);
  assert.equal(cardBundle(d, JM, WED, 'draw').people[0].draw!.score, 2);
  /* 改分:同一次抽题再打 → 记录跟着变 */
  score(d, JM, id, 3);
  assert.equal(week(d, 'Alice')!.scenario, 3);
  /* 带教人在本周记录里把情境题改成「没评」→ 抽的哪张卡也清掉 */
  coachAct(d, JM, { op: 'save', user: 'Alice', week: W, repOk: 4, repAll: 5, intervene: 2, selfOk: 1, takeover: 1, scenario: '', next: '' }, WED);
  assert.deepEqual([week(d, 'Alice')!.scenario, week(d, 'Alice')!.card, week(d, 'Alice')!.cardTitle], [null, '', '']);
});

test('REQ-082 · 打分时这一周还没保存过记录:先记一条「只有情境题得分」的 —— 分数马上看得到,别的项不当成 0,周五的提醒照常;保存本周记录后变成正常的一条', () => {
  const d = db();
  const id = draw(d, JM, 'Alice');
  score(d, JM, id, 2);
  const w = week(d, 'Alice')!;
  assert.deepEqual([w.scenario, w.draft, w.repAll, w.intervene], [2, true, 0, 0]);
  assert.ok(w.card && w.cardTitle);
  assert.equal(valueOf(w, 'scenario'), 2);
  assert.equal(valueOf(w, 'intervene'), null, '插手次数还没填,不画成 0');
  assert.equal(valueOf(w, 'repeat'), null);
  assert.equal(verdict(w, DEFAULT_COACH_RULES), 'skip', '只有情境题:不算达标,也不打断连续');
  assert.equal(series([w], 'intervene', W).filter((p) => p.v != null).length, 0);
  assert.equal(series([w], 'scenario', W).filter((p) => p.v === 2).length, 1);
  assert.deepEqual(coachTodos(d, JM, FRI).filter((t) => t.kind === 'fill').map((t) => t.names), [['Alice']], '周五「填本周带教记录」照常提醒');
  assert.equal(coachBundle(d, ALICE, WED).mine!.weeks[0].scenario, 2, '本人在自己的趋势里马上看得到');
  /* 保存本周记录(表单里情境题已经带着 2 分)→ 正常的一条;卡片留着 */
  coachAct(d, JM, { op: 'save', user: 'Alice', week: W, repOk: 9, repAll: 10, intervene: 1, selfOk: 2, takeover: 0, scenario: 2, next: '' }, FRI);
  const w2 = week(d, 'Alice')!;
  assert.deepEqual([w2.draft, w2.scenario, w2.card, w2.cardTitle, w2.repAll, w2.intervene], [false, 2, w.card, w.cardTitle, 10, 1]);
  assert.equal(valueOf(w2, 'intervene'), 1);
  assert.equal(coachTodos(d, JM, FRI).filter((t) => t.kind === 'fill').length, 0);
  assert.equal(cnt(d, 'SELECT COUNT(*) n FROM coach_weeks'), 1);
  /* 只有情境题、而且没到目标的周:算没达标 */
  const low: CoachWeek = { ...w, scenario: 1 };
  assert.equal(verdict(low, DEFAULT_COACH_RULES), 'fail');
  assert.equal(readiness([low], DEFAULT_COACH_RULES).judged, 1);
});

test('REQ-082 · 验收 2:同一个人连续抽 4 周,不出现重复的卡(卡片数 ≥ 4);中间换过题也一样', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const d = db();
    const r = rng(seed);
    for (const c of cardsOf(d).slice(4)) cardAct(d, PD, { op: 'toggle', id: c.id, active: false });   // 只留 4 张
    const got: string[] = [];
    for (let i = 0; i < 4; i++) {
      const now = WED + i * 7 * DAY;
      let id = draw(d, JM, 'Alice', now, r);
      if (i === 1) id = draw(d, JM, 'Alice', now + 1000, r);   // 第 2 周换了一题
      score(d, JM, id, 2, now + 2000);
      got.push(week(d, 'Alice', addWeeks(W, i))!.card);
    }
    assert.equal(new Set(got).size, 4, `seed ${seed}: ${got.join(',')}`);
  }
});

test('REQ-082 · 验收 3:停用一张卡 → 不再被抽到;之前的记录仍显示卡片标题(卡片改了字,历史也不变)', () => {
  const d = db();
  const r = rng(7);
  const id = draw(d, JM, 'Alice', WED, r);
  score(d, JM, id, 2);
  const first = week(d, 'Alice')!;
  const title = first.cardTitle!;
  cardAct(d, PD, { ...cardsOf(d).find((c) => c.id === first.card)!, op: 'edit', id: first.card, situation: '改过的标题' });
  cardAct(d, PD, { op: 'toggle', id: first.card, active: false });
  for (let i = 1; i <= 60; i++) {
    const got = cardAct(d, JM, { op: 'draw', user: 'Alice' }, WED + i * 7 * DAY, r).card;
    assert.notEqual(got, first.card, '停用的卡不会被抽到');
  }
  assert.equal(week(d, 'Alice')!.cardTitle, title, '周记录里还是当时的标题');
  assert.equal(drawsOf(d, 'Alice')[0].title, title);
  assert.equal(cardBundle(d, JM, WED, 'draw').people[0].recent[0].title, title);
  /* 停用的卡:能改的人(PD / BD)还看得到(可以重新启用)。REQ-101:别人看不到卡片库 —— 带教人、别的 PM 都是 403 */
  assert.equal(cardBundle(d, PD, WED).cards.length, 10);
  assert.equal(status(() => cardBundle(d, JM, WED)), 403);
  assert.equal(status(() => cardBundle(d, KEN, WED)), 403);
  cardAct(d, PD, { op: 'toggle', id: first.card, active: true });
  assert.equal(cardBundle(d, PD, WED).cards.filter((c) => c.active).length, 10);
  /* 全停用了 → 抽不出来(400),不是出错 */
  for (const c of cardsOf(d)) cardAct(d, PD, { op: 'toggle', id: c.id, active: false });
  assert.equal(status(() => draw(d, JM, 'Alice')), 400);
});

test('REQ-082 · 验收 4(REQ-101 改):新人、别的 PM、Sales 看不到卡片库(接口 403),不能改、不能抽、不能打分;本人答过的题记在自己的周记录里', () => {
  const d = db();
  score(d, JM, draw(d, JM, 'Alice'), 2);
  score(d, PD, draw(d, PD, 'Kai Sheng'), 1);
  /* REQ-082 原来:新人账号、别的 PM 能读整个卡片库。REQ-101 起卡片库只有 PD / BD */
  for (const me of [ALICE, KEN, CANDY]) {
    assert.equal(status(() => cardBundle(d, me, WED)), 403, `${me.name} 读库`);
    assert.equal(status(() => cardBundle(d, me, WED, 'draw')), 403, `${me.name} 抽题那一份`);
  }
  const mineDraw = drawsOf(d, 'Alice')[0].id;
  for (const body of [{ op: 'add', ...NEW }, { op: 'edit', id: 'c1', ...NEW }, { op: 'toggle', id: 'c1', active: false }, { op: 'draw', user: 'Kai Sheng' }, { op: 'draw', user: 'Alice' },
    { op: 'score', draw: mineDraw, score: 3 }, { op: 'rules', rules: DEFAULT_CARD_RULES }]) {
    assert.equal(status(() => cardAct(d, ALICE, body, WED)), 403, `Alice ${body.op}`);
    assert.equal(status(() => cardAct(d, KEN, body, WED)), 403, `Ken ${body.op}`);
    assert.equal(status(() => cardAct(d, CANDY, body, WED)), 403, `Candy ${body.op}`);
  }
  assert.equal(week(d, 'Alice')!.scenario, 2, '本人改不了自己的分');
  assert.ok(week(d, 'Alice')!.cardTitle, '本人做过的题:标题留在自己的周记录里(成长档案里看)');
  /* 带教人:只有自己带的人、只有抽到的那一张;看不到别人带的人 */
  const j = cardBundle(d, JM, WED, 'draw');
  assert.deepEqual([j.cards.length, j.people.map((p) => p.name), j.me.edit, j.me.admin], [1, ['Alice'], false, false]);
  assert.ok(j.cards[0].explain && j.cards[0].planA, '抽到的那一张带参考答案(打分要对照)');
  assert.ok(!JSON.stringify(j).includes('Kai Sheng'));
  assert.equal(cardsOf(d).length, 10);
});

test('REQ-082 · PD / BD:增改、停用卡片(REQ-101:带教人不能了);带教人只能给自己带的人抽题、打分;0 – 3 分的说明只有 PD / BD 能改', () => {
  const d = db();
  /* PD 新增一张,关联业务 + 来自哪个项目(REQ-101:带教人不能增改了) */
  for (const body of [{ op: 'add', ...NEW }, { op: 'edit', id: 'c1', ...NEW }, { op: 'toggle', id: 'c1', active: false }]) assert.equal(status(() => cardAct(d, JM, body, WED)), 403, `带教人 ${body.op}`);
  const id = cardAct(d, PD, { op: 'add', ...NEW, biz: 'persp', project: 'Marina One' }, WED).card!;
  assert.equal(id, 'c11');
  const c = cardsOf(d).find((x) => x.id === id)!;
  assert.deepEqual([c.situation, c.biz, c.project, c.active, c.by], [NEW.situation, 'persp', 'Marina One', true, 'PD']);
  cardAct(d, FW, { op: 'edit', id, ...NEW, explain: '改过的解释', biz: '' }, WED + 1);
  assert.deepEqual([cardsOf(d)[10].explain, cardsOf(d)[10].biz, cardsOf(d)[10].by], ['改过的解释', '', 'FW']);
  /* JM 能看到的人只有自己带的 Alice;PD / BD 看到名单里所有人 */
  assert.deepEqual(cardBundle(d, JM, WED, 'draw').people.map((p) => p.name), ['Alice']);
  assert.deepEqual(cardBundle(d, FW, WED).people.map((p) => p.name).sort(), ['Alice', 'Kai Sheng']);
  assert.equal(status(() => draw(d, JM, 'Kai Sheng')), 403, '不是自己带的人');
  const kai = draw(d, PD, 'Kai Sheng');
  assert.equal(status(() => score(d, JM, kai, 2)), 403, '别人带的人的题,带教人打不了分');
  assert.equal(status(() => score(d, FW, kai, 2)), 200);
  assert.ok(!JSON.stringify(cardBundle(d, JM, WED, 'draw')).includes('Kai Sheng'), '带教人看不到别人带的人的得分');
  /* 规则 */
  assert.equal(status(() => cardAct(d, JM, { op: 'rules', rules: DEFAULT_CARD_RULES })), 403);
  const rules = { scores: DEFAULT_CARD_RULES.scores.map((s, i) => (i === 3 ? { zh: '解释专业，给两个方案并说明各自的影响', en: 'Professional, two options with their impact' } : s)) };
  cardAct(d, FW, { op: 'rules', rules });
  assert.equal(getCardRules(d).scores[3].zh, '解释专业，给两个方案并说明各自的影响');
  assert.equal(cardBundle(d, JM, WED, 'draw').rules.scores[3].zh, '解释专业，给两个方案并说明各自的影响', '带教人打分时看到的说明也跟着变');
  assert.equal(validateCardRules({ scores: [{ zh: 'a', en: '' }] }).ok, false);
  assert.equal(validateCardRules({ scores: DEFAULT_CARD_RULES.scores.map((s, i) => (i === 1 ? { zh: ' ', en: 'x' } : s)) }).ok, false);
  assert.equal(status(() => cardAct(d, PD, { op: 'rules', rules: { scores: [] } })), 400);
});

test('REQ-082 · 坏的输入 400:缺字段、没有的业务、没有的卡 / 人 / 抽题、分数不是 0 – 3、没有的操作', () => {
  const d = db();
  const id = draw(d, PD, 'Alice');
  for (const body of [{ op: 'add', ...NEW, planB: '' }, { op: 'add', ...NEW, biz: 'nope' }, { op: 'edit', id: 'c99', ...NEW }, { op: 'toggle', id: '', active: false },
    { op: 'draw', user: 'Nobody' }, { op: 'score', draw: 9999, score: 2 }, { op: 'score', draw: id, score: 4 }, { op: 'score', draw: id, score: -1 }, { op: 'score', draw: id, score: 1.5 },
    { op: 'score', draw: id, score: '' }, { op: 'nope' }]) {
    assert.equal(status(() => cardAct(d, PD, body, WED)), 400, JSON.stringify(body));
  }
  assert.equal(status(() => score(d, PD, id, '2')), 200, '表单传来的字符串 "2" 也认');
  assert.equal(week(d, 'Alice')!.scenario, 2);
  assert.equal(status(() => draw(d, PD, 'PD')), 403, '不能给自己抽题打分');
});

test('REQ-082 · 用户改名:抽题记录、卡片的修改人跟着改', () => {
  const d = db();
  cardAct(d, PD, { op: 'add', ...NEW }, WED);
  /* REQ-101 以前带教人也能增改卡片:旧数据里卡片的修改人可能是带教人,改名时照样跟着改 */
  d.prepare("UPDATE coach_cards SET by = 'JM', created_by = 'JM' WHERE id = 'c11'").run();
  score(d, JM, draw(d, JM, 'Alice'), 2);
  d.prepare("UPDATE users SET name = 'Alicia' WHERE name = 'Alice'").run();
  d.prepare("UPDATE users SET name = 'Jimmy' WHERE name = 'JM'").run();
  d.prepare("UPDATE users SET mentor = 'Jimmy' WHERE mentor = 'JM'").run();
  d.prepare("UPDATE coach_weeks SET user = 'Alicia' WHERE user = 'Alice'").run();
  rename082(d, 'Alice', 'Alicia'); rename082(d, 'JM', 'Jimmy');
  assert.equal(drawsOf(d, 'Alicia').length, 1);
  assert.equal(drawsOf(d, 'Alicia')[0].by, 'Jimmy');
  assert.equal(cardsOf(d)[10].by, 'Jimmy');
  assert.deepEqual(cardBundle(d, { name: 'Jimmy', role: 'pm' }, WED, 'draw').people.map((p) => [p.name, p.recent.length]), [['Alicia', 1]]);
});
