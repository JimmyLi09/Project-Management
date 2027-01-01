/* REQ-097 · 知识库:两个标签、每篇文档的「关联」、谁读过、改版提醒重读。
   验收(文档 §3)里能在接口这一层测的:
   ① 升级只加字段和表:老的阅读记录一行没变;回退脚本跑完老记录还在;
   ② 「项目管理工作法」= 总览 × G 的文档,PD / BD 能排顺序,别人排 → 403;
   ③ 「用在」:LED 的 B 文档 → LED 关 2 的板块阅读(B);挂成 M0 教材 → 管理模块 M0;没被引用 → 空;
      额外培训内容指定了它 → 列出来(名字只给看得到这个人的账号);
   ④ 相关情境卡:关联业务相同的卡 + 直接挂了这篇的卡;情境卡可以挂一篇文档;
   ⑤ 谁读过:PD 看到要读这篇的所有人;带教人只看到自己带的人;其他人只看到自己;不需要读的人不在名单里;
   ⑥ 改版提醒重读:勾了 → 读过旧版、要读这篇的人各一条;没读过的、不需要读的没有;不勾 → 没有人收到;连改两版每人一条;打开新版后自动消失;
   ⑦ 老记录(没有版本号):文档之后没改过 = 读过现在这一版;改过 = 读的是旧版;
   ⑧ 「板块阅读」的「打开过才能勾」和升级前一样(读过任何一版都算);每个人的关卡状态、级别不因为这些变;
   ⑨ 空板块提示:PD 看到效果图 B / C / D「关 2 要读」;别人拿不到;
   ⑩ 报错中英两套。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-097-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser } = await import('../../server/db.ts');
const { TrainError, act, bundle } = await import('../../server/train062.ts');
const { levelsOf, viewOf } = await import('../../server/trainStore.ts');
const { createDoc, saveDoc, oneDoc } = await import('../../server/kb.ts');
const { cardAct, cardBundle } = await import('../../server/card082.ts');
const K = await import('../../server/kb097.ts');
const L = await import('../kb097.ts');
type UsedIn = import('../kb097.ts').UsedIn;

const d = getDb();
const CJK = /[㐀-鿿]/;
const U = <R extends string>(name: string, role: R) => ({ name, role });
const PD = U('PD', 'director' as const), FW = U('FW', 'bd' as const);
const JM = U('JM', 'pm' as const);        // Senior:Alice、Kai 的带教人
const SKYE = U('Skye', 'pm' as const);    // Senior:带 Dylan;自己不在新人期、没有开着的业务路径 → 不需要读
const ALICE = U('Alice', 'pm' as const);  // 新人,带教人 JM
const KAI = U('Kai', 'pm' as const);      // 新人,带教人 JM
const DYLAN = U('Dylan', 'pm' as const);  // 新人,带教人 Skye
const CANDY = U('Candy', 'sales' as const);
for (const u of [PD, FW, JM, SKYE, ALICE, KAI, DYLAN, CANDY]) createUser(`t097_${u.name.toLowerCase()}`, 'audax123', u.name, u.role);
type Who = { name: string; role: string };

const NOW = Date.now();
const status = (fn: () => unknown) => { try { fn(); return 200; } catch (e) { if (e instanceof TrainError) return e.status; console.error(e); return 500; } };
const msg = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
const run = (me: Who, b: Record<string, unknown>) => act(me as never, b, NOW);
const two = (m: string) => {
  const parts = m.replace(/PD \/ BD/g, 'PD·BD').split(' / ');
  assert.ok(parts.length >= 2, `要有中英两段:${m}`);
  assert.match(parts[0], CJK, m);
  assert.doesNotMatch(parts[parts.length - 1], CJK, `英文那一半不能有中文:${m}`);
  assert.match(parts[parts.length - 1], /[A-Za-z]/, `要有英文:${m}`);
};
const links = (me: Who, id: string) => K.linksOf(d, me, id, NOW);
const meta = (me: Who) => K.listMeta(d, me, NOW);
const open = (me: Who, id: string, at = NOW) => K.markRead097(d, me.name, id, at);
/* 改一版(正文变了才会出新版本) */
let rev = 0;
const revise = (id: string, by: Who, remind: boolean) => {
  const cur = oneDoc(id)!;
  saveDoc(id, { title: cur.title, titleEn: cur.titleEn, body: `${cur.body}\n改动 ${++rev}`, biz: cur.biz, sec: cur.sec, summary: `改动 ${rev}` }, by.name);
  return K.afterSave(d, id, by.name, remind, Date.now());
};
const ROSTER = ['JM', 'Skye', 'Alice', 'Kai', 'Dylan'];
const peopleSnap = () => JSON.stringify(ROSTER.map((n) => {
  const v = viewOf(d, n, NOW);
  return [n, v.stages.map((s) => [s.key, s.status, s.steps.map((x) => x.state), s.gate.map((x) => x.state)]), levelsOf(d, n)];
}));

/* 准备:职位、带教人、新人期 */
for (const [who, lv] of [['JM', 'senior'], ['Skye', 'senior'], ['Alice', 'coord'], ['Kai', 'coord'], ['Dylan', 'coord']] as const) assert.equal(status(() => run(PD, { op: 'setPmLevel', user: who, level: lv })), 200, who);
for (const [who, m] of [['Alice', 'JM'], ['Kai', 'JM'], ['Dylan', 'Skye']] as const) assert.equal(status(() => run(PD, { op: 'setMentor', user: who, mentor: m })), 200, who);
for (const who of ['Alice', 'Kai', 'Dylan']) assert.equal(status(() => run(PD, { op: 'startNovice', user: who })), 200, who);
/* 文档:LED 的 B(培训要读)、一篇未归类没人引用的 */
const LED = createDoc({ title: 'LED · 投影 · 电视 落地流程(8 步)', titleEn: 'LED · projection · TV rollout (8 steps)', body: '第 1 步…', biz: 'led', sec: 'B' }, 'PD').id;
const FREE = createDoc({ title: 'Audax Services Workflow', body: 'workflow' }, 'PD').id;

/* ───────────── 纯计算 ───────────── */
test('纯计算:读没读过 —— 有版本号按版本号;老记录(没有版本号)按打开的时间和这一版存的时间比', () => {
  const doc = { version: 3, verAt: 1000 };
  assert.equal(L.readState(null, doc), 'none');
  assert.equal(L.readState({ at: 10, ver: 3, lastAt: 2000 }, doc), 'cur');
  assert.equal(L.readState({ at: 10, ver: 2, lastAt: 900 }, doc), 'old');
  assert.equal(L.readState({ at: 10, ver: 4, lastAt: 900 }, doc), 'cur', '版本号比现在还大(回退过库)也算读过');
  /* 老记录 */
  assert.equal(L.readState({ at: 1500, ver: null, lastAt: null }, doc), 'cur', '打开之后文档没再改过');
  assert.equal(L.readState({ at: 1000, ver: null, lastAt: null }, doc), 'cur', '同一刻算读过');
  assert.equal(L.readState({ at: 999, ver: null, lastAt: null }, doc), 'old', '打开之后文档改过');
  for (const k of ['cur', 'old', 'none'] as const) for (const tx of [L.READ_TEXT[k], L.MY_READ_TEXT[k]]) { assert.match(tx[0], CJK); assert.doesNotMatch(tx[1], CJK); }
});

test('纯计算:工作法文档的顺序 —— 排过的按排的;新加的放后面按建的先后;上下挪一格', () => {
  const docs = [{ id: 'a', createdAt: 3 }, { id: 'b', createdAt: 1 }, { id: 'c', createdAt: 2 }, { id: 'x', createdAt: 0 }];
  assert.deepEqual(L.sortMethod(docs, []).map((x) => x.id), ['x', 'b', 'c', 'a']);
  assert.deepEqual(L.sortMethod(docs, ['c', 'a']).map((x) => x.id), ['c', 'a', 'x', 'b']);
  assert.deepEqual(L.sortMethod(docs, ['gone', 'a']).map((x) => x.id), ['a', 'x', 'b', 'c'], '已经删掉的文档还在顺序里:不碍事');
  assert.deepEqual(L.moveOrder(['a', 'b', 'c'], 'b', -1), ['b', 'a', 'c']);
  assert.deepEqual(L.moveOrder(['a', 'b', 'c'], 'b', 1), ['a', 'c', 'b']);
  assert.deepEqual(L.moveOrder(['a', 'b', 'c'], 'a', -1), ['a', 'b', 'c']);
  assert.deepEqual(L.moveOrder(['a', 'b', 'c'], 'c', 1), ['a', 'b', 'c']);
  assert.deepEqual(L.moveOrder(['a', 'b', 'c'], 'zz', 1), ['a', 'b', 'c']);
});

test('纯计算:附录 J 的 7 项(要录入的清单)中英两套', () => {
  assert.equal(L.METHOD_TODO.length, 7);
  assert.deepEqual(L.METHOD_TODO.map((x) => x.zh), ['五问汇报', '三级授权与四问自检', 'PM 标准工作法', '核心笔记', '问答卡', '案例库', 'M1 – M8 教材']);
  for (const x of L.METHOD_TODO) {
    for (const s of [x.en, x.whatEn, x.useEn]) { assert.ok(s, x.zh); assert.doesNotMatch(s, CJK, s); }
    for (const s of [x.zh, x.whatZh, x.useZh]) assert.ok(s, x.zh);
  }
  assert.equal(L.isMethodDoc({ biz: 'overview', sec: 'G' }), true);
  assert.equal(L.isMethodDoc({ biz: 'overview', sec: 'F' }), false);
  assert.equal(L.isMethodDoc({ biz: 'led', sec: 'B' }), false);
  assert.equal(L.isMethodDoc({ biz: null, sec: null }), false);
});

/* ───────────── 升级和回退(用一份「升级前的样子」的库) ───────────── */
test('升级只加字段和表;老的阅读记录、情境卡一行没变;回退跑完老记录还在', () => {
  const Database = createRequire(import.meta.url)('better-sqlite3');
  const m = new Database(':memory:');
  m.exec(`
    CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE kb_reads (user TEXT NOT NULL, doc_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user, doc_id));
    CREATE TABLE coach_cards (id TEXT PRIMARY KEY, seq INTEGER NOT NULL, situation TEXT NOT NULL, biz TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
    INSERT INTO kb_reads VALUES ('Alice', 'kb1', 111), ('Kai', 'kb1', 222), ('Alice', 'kb2', 333);
    INSERT INTO coach_cards VALUES ('c1', 1, '客户临时要改角度', '', 1), ('c2', 2, 'LED 到货晚了', 'led', 1);
  `);
  const before = JSON.stringify([m.prepare('SELECT user, doc_id, at FROM kb_reads ORDER BY user, doc_id').all(), m.prepare('SELECT id, seq, situation, biz, active FROM coach_cards ORDER BY id').all()]);
  K.ensure097(m);
  K.ensure097(m);   // 再跑一遍不出错、不重复加
  const cols = (t: string) => (m.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name);
  assert.deepEqual(cols('kb_reads'), ['user', 'doc_id', 'at', 'ver', 'last_at']);
  assert.ok(cols('coach_cards').includes('doc_id'));
  assert.ok(m.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kb_reread'").get());
  const same = () => JSON.stringify([m.prepare('SELECT user, doc_id, at FROM kb_reads ORDER BY user, doc_id').all(), m.prepare('SELECT id, seq, situation, biz, active FROM coach_cards ORDER BY id').all()]);
  assert.equal(same(), before, '老数据一个字没变');
  assert.deepEqual(m.prepare('SELECT ver, last_at FROM kb_reads').all().map((r: { ver: unknown; last_at: unknown }) => [r.ver, r.last_at]), [[null, null], [null, null], [null, null]], '老记录没有版本号');
  /* 升级后用了一阵 */
  m.prepare("INSERT INTO kb_reread (user, doc_id, ver, at, by) VALUES ('Alice', 'kb1', 2, 5, 'PD')").run();
  m.prepare("UPDATE kb_reads SET ver = 2, last_at = 999 WHERE user = 'Alice' AND doc_id = 'kb1'").run();
  m.prepare("UPDATE coach_cards SET doc_id = 'kb1' WHERE id = 'c1'").run();
  m.prepare("INSERT INTO app_settings VALUES (?, ?)").run(K.ORDER_KEY_097, '["kb1"]');
  const dry = K.rollback097(m, false);
  assert.deepEqual([dry.reads, dry.readsVer, dry.reread, dry.cardDocs, dry.order], [3, 1, 1, 1, true]);
  assert.deepEqual(cols('kb_reads').length, 5, '预览不改库');
  K.rollback097(m, true);
  assert.deepEqual(cols('kb_reads'), ['user', 'doc_id', 'at']);
  assert.ok(!cols('coach_cards').includes('doc_id'));
  assert.equal(m.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'kb_reread'").get(), undefined);
  assert.equal(m.prepare('SELECT 1 FROM app_settings WHERE key = ?').get(K.ORDER_KEY_097), undefined);
  assert.equal(same(), before, '回退后老的阅读记录(谁、哪篇、第一次打开的时间)和情境卡都还在');
  const again = K.rollback097(m, true);
  assert.deepEqual([again.readsVer, again.reread, again.cardDocs, again.order], [0, -1, 0, false], '再跑一遍:没有要回退的');
  m.close();
});

/* ───────────── 两个标签 ───────────── */
let FIVE = '';
test('「项目管理工作法」= 总览 × G 的文档;PD / BD 能排顺序,别人排 → 403', () => {
  assert.deepEqual(meta(PD).order, []);
  FIVE = createDoc({ title: '五问汇报', titleEn: 'Five-question report', body: '发生了什么…', biz: 'overview', sec: 'G' }, 'PD').id;
  const three = createDoc({ title: '三级授权与四问自检', body: 'Level 1…', biz: 'overview', sec: 'G' }, 'PD').id;
  assert.equal(L.isMethodDoc(oneDoc(FIVE)!), true);
  assert.deepEqual(K.setMethodOrder(d, PD, [three, FIVE], NOW), [three, FIVE]);
  assert.deepEqual(meta(ALICE).order, [three, FIVE], '顺序所有人都按这个看');
  assert.deepEqual(K.setMethodOrder(d, FW, [FIVE, three, LED, 'nope', FIVE], NOW), [FIVE, three], '不是工作法的文档、不存在的、重复的不收');
  for (const who of [JM, ALICE, CANDY]) {
    assert.equal(status(() => K.setMethodOrder(d, who, [three, FIVE], NOW)), 403, who.name);
    two(msg(() => K.setMethodOrder(d, who, [three, FIVE], NOW)));
  }
  assert.deepEqual(meta(PD).order, [FIVE, three]);
});

/* ───────────── 用在 ───────────── */
const kinds = (u: UsedIn[]) => u.map((x) => (x.kind === 'stage' ? `stage:${x.track}.${x.sid}.${x.step}:${x.how}${x.sec ? `:${x.sec}` : ''}` : x.kind === 'mod' ? `mod:${x.id}` : x.kind === 'extra' ? `extra:${x.user}` : `team:${x.id}`));
test('「用在」:LED 的 B 文档 → LED 关 2 的板块阅读(B);没被引用 → 空;流程地图那篇 → 关 1 的「读 SOP Map」', () => {
  const a = links(PD, LED);
  assert.deepEqual(kinds(a.used), ['stage:led.s2.B:docset:B']);
  const st = a.used[0] as Extract<UsedIn, { kind: 'stage' }>;
  assert.match(st.zh, /B/); assert.doesNotMatch(st.en, CJK);
  assert.deepEqual(links(PD, FREE).used, [], '培训里还没有用到');
  assert.equal(links(PD, FREE).extraMore, 0);
  const map = (d.prepare("SELECT value FROM meta WHERE key = 'kb.mapDoc'").get() as { value: string }).value;
  assert.deepEqual(kinds(links(ALICE, map).used), ['stage:main.s1.map:map'], '所有能看文档的人都看得到「用在」');
  assert.deepEqual(kinds(links(CANDY, LED).used), ['stage:led.s2.B:docset:B']);
  assert.equal(status(() => links(PD, 'nope')), 404);
  two(msg(() => links(PD, 'nope')));
});

test('「用在」:挂成 M0 的教材 → 管理模块 M0;摘掉就没有了', () => {
  const m0 = (d.prepare("SELECT value FROM tr_config WHERE key = 'mods'").get() as { value: string } | undefined);
  assert.equal(m0, undefined, '模块库还没人改过(用出厂的)');
  const save = (docs: string[]) => run(PD, { op: 'modSave', mod: { id: 'M0', zh: '管理基础', en: 'Management basics', passZh: '能用五问写一份汇报', passEn: 'Can write a five-question report', docs } });
  assert.equal(status(() => save([FIVE])), 200);
  assert.deepEqual(kinds(links(PD, FIVE).used), ['mod:M0']);
  const mod = links(JM, FIVE).used[0] as Extract<UsedIn, { kind: 'mod' }>;
  assert.equal(mod.id, 'M0'); assert.ok(mod.zh); assert.doesNotMatch(mod.en, CJK);
  /* 新人期的人 M0 是出关前提 → 他们要读这篇 */
  assert.equal(links(ALICE, FIVE).need, true);
  assert.equal(links(SKYE, FIVE).need, false);
  assert.equal(status(() => save([])), 200);
  assert.deepEqual(links(PD, FIVE).used, []);
  assert.equal(links(ALICE, FIVE).need, false);
  assert.equal(status(() => save([FIVE])), 200);
});

test('「用在」:额外培训内容指定了它 → 列出来;名字只给看得到这个人的账号(本人、带教人、PD / BD),别人只有条数', () => {
  assert.equal(status(() => run(JM, { op: 'extraAdd', user: 'Alice', kind: 'doc', docId: FREE, text: '读一遍服务流程' })), 200);
  assert.deepEqual(kinds(links(PD, FREE).used), ['extra:Alice']);
  assert.deepEqual(kinds(links(JM, FREE).used), ['extra:Alice']);
  assert.deepEqual(kinds(links(ALICE, FREE).used), ['extra:Alice']);
  for (const who of [SKYE, KAI, CANDY]) {
    const x = links(who, FREE);
    assert.deepEqual([x.used, x.extraMore], [[], 1], who.name);
  }
  assert.equal(links(ALICE, FREE).need, true, '指定给她、还没完成 → 她要读');
  assert.equal(links(KAI, FREE).need, false);
});

/* ───────────── 情境卡 ───────────── */
const cardBody = (o: Record<string, unknown>) => ({ situation: '客户说屏太暗', explain: '先看现场光', planA: '调亮度', planB: '加遮光', ...o });
/* REQ-101:情境卡库只给 PD / BD —— 卡片的增改从带教人(JM)改成 PD;「相关情境卡」别人(PM、带教人、Sales)都不下发 */
test('相关情境卡:关联业务相同的卡;情境卡可以挂一篇文档,挂了的也列出来;看不了情境卡库的账号(REQ-101:不是 PD / BD 的人)拿不到', () => {
  assert.deepEqual(links(PD, LED).cards, [], '出厂的 10 张卡都没填关联业务');
  cardAct(d, PD, { op: 'edit', id: 'c1', ...cardBody({ biz: 'led' }) }, NOW);
  assert.deepEqual(links(PD, LED).cards!.map((c) => [c.id, c.via]), [['c1', 'biz']]);
  assert.equal(links(PD, LED).cards![0].title, '客户说屏太暗');
  assert.equal(links(ALICE, LED).cards, null, 'REQ-101:PM 看不了情境卡库,不下发(以前看得到)');
  assert.equal(links(JM, LED).cards, null, '带教人也一样');
  assert.deepEqual(links(FW, LED).cards!.map((c) => c.id), ['c1'], 'BD 看得到');
  assert.equal(links(CANDY, LED).cards, null, 'Sales 看不了情境卡:不下发');
  /* 挂一篇文档 */
  cardAct(d, PD, { op: 'edit', id: 'c2', ...cardBody({ situation: '流程走到一半客户换人', docId: FREE }) }, NOW);
  assert.deepEqual(links(PD, FREE).cards!.map((c) => [c.id, c.via]), [['c2', 'doc']]);
  const c2 = cardBundle(d, PD, NOW).cards.find((c) => c.id === 'c2')!;
  assert.deepEqual([c2.docId, c2.docTitle], [FREE, 'Audax Services Workflow']);
  /* 既按业务又直接挂:只列一次,算直接挂的 */
  cardAct(d, PD, { op: 'edit', id: 'c1', ...cardBody({ biz: 'led', docId: LED }) }, NOW);
  assert.deepEqual(links(PD, LED).cards!.map((c) => [c.id, c.via]), [['c1', 'doc']]);
  /* 文档不存在 → 400;停用的卡不列 */
  assert.equal(status(() => cardAct(d, PD, { op: 'edit', id: 'c3', ...cardBody({ docId: 'nope' }) }, NOW)), 400);
  two(msg(() => cardAct(d, PD, { op: 'edit', id: 'c3', ...cardBody({ docId: 'nope' }) }, NOW)));
  cardAct(d, PD, { op: 'toggle', id: 'c2', active: false }, NOW);
  assert.deepEqual(links(PD, FREE).cards, []);
  /* 不带 docId 保存 = 摘掉 */
  cardAct(d, PD, { op: 'edit', id: 'c1', ...cardBody({ biz: 'led' }) }, NOW);
  assert.deepEqual(links(PD, LED).cards!.map((c) => [c.id, c.via]), [['c1', 'biz']]);
  assert.equal(cardBundle(d, PD, NOW).cards.find((c) => c.id === 'c1')!.docId, '');
});

/* ───────────── 谁读过 ───────────── */
test('谁读过:PD 看到要读这篇的所有人;带教人只看到自己带的人;其他人只看到自己;不需要读的人不在名单里', () => {
  const snap = peopleSnap();
  open(ALICE, LED);
  const pd = links(PD, LED);
  assert.deepEqual(pd.readers, [{ name: 'Alice', state: 'cur' }, { name: 'Kai', state: 'none' }, { name: 'Dylan', state: 'none' }], '新人期的 3 个人关 2 要读 LED 的 B;Skye、JM 不需要读');
  assert.deepEqual(links(FW, LED).readers, pd.readers);
  assert.deepEqual(links(JM, LED).readers, [{ name: 'Alice', state: 'cur' }, { name: 'Kai', state: 'none' }], 'JM 只看到自己带的人');
  assert.deepEqual(links(SKYE, LED).readers, [{ name: 'Dylan', state: 'none' }]);
  const al = links(ALICE, LED);
  assert.deepEqual([al.readers, al.mine, al.need], [null, 'cur', true], 'Alice 只看到自己');
  assert.deepEqual([links(KAI, LED).readers, links(KAI, LED).mine], [null, 'none']);
  assert.deepEqual([links(CANDY, LED).readers, links(CANDY, LED).mine, links(CANDY, LED).need], [null, 'none', false]);
  /* Skye 自己打开过也不进名单(她不需要读) */
  open(SKYE, LED);
  assert.deepEqual(links(PD, LED).readers!.map((r) => r.name), ['Alice', 'Kai', 'Dylan']);
  assert.deepEqual([links(SKYE, LED).mine, links(SKYE, LED).need], ['cur', false]);
  /* 版本信息 */
  assert.deepEqual([pd.ver.version, pd.ver.by], [1, 'PD']);
  assert.equal(peopleSnap(), snap, '打开文档不改任何人的关卡状态和级别');
});

/* ───────────── 改版提醒重读 ───────────── */
test('改版并勾「提醒大家重读」:读过旧版、要读这篇的人各一条;没读过的、不需要读的没有;打开新版后自动消失', () => {
  assert.deepEqual(K.rereadOf(d, 'Alice'), []);
  const who = revise(LED, PD, true);
  assert.deepEqual(who, ['Alice'], 'Kai、Dylan 没读过 → 不提醒;Skye 读过但不需要读 → 不提醒');
  const r = K.rereadOf(d, 'Alice');
  assert.deepEqual(r.map((x) => [x.docId, x.title, x.titleEn, x.ver, x.by]), [[LED, 'LED · 投影 · 电视 落地流程(8 步)', 'LED · projection · TV rollout (8 steps)', 2, 'PD']]);
  assert.deepEqual(meta(ALICE).reread.map((x) => x.docId), [LED], '「我的待办」那一行');
  assert.deepEqual(meta(ALICE).stale, [LED], '文档列表里的小标记');
  assert.deepEqual(K.rereadOf(d, 'Skye'), []);
  assert.deepEqual(meta(SKYE).stale, [LED], 'Skye 没有提醒,但列表里看得出她读的是旧版');
  assert.deepEqual(K.rereadOf(d, 'Kai'), []);
  assert.deepEqual(meta(KAI).stale, []);
  assert.deepEqual(links(PD, LED).readers![0], { name: 'Alice', state: 'old' }, 'PD 看到她变成「读的是旧版」');
  assert.equal(links(PD, LED).mine, 'cur', '改的人自己算读过新版');
  assert.equal(links(ALICE, LED).mine, 'old');
  /* 「打开过才能勾」不变:读过旧版也算打开过 */
  const stB = viewOf(d, 'Alice', NOW).stages.find((s) => s.key === 'led.s2')!.steps.find((x) => x.def.id === 'B')!;
  assert.deepEqual(stB.docs!.map((x) => [x.id, x.read]), [[LED, true]]);
  /* Alice 打开新版 */
  open(ALICE, LED);
  assert.deepEqual(K.rereadOf(d, 'Alice'), []);
  assert.deepEqual(meta(ALICE).stale, []);
  assert.deepEqual(links(PD, LED).readers![0], { name: 'Alice', state: 'cur' });
  const row = d.prepare("SELECT ver, seen_at FROM kb_reread WHERE user = 'Alice' AND doc_id = ?").get(LED) as { ver: number; seen_at: number | null };
  assert.equal(row.ver, 2); assert.ok(row.seen_at, '提醒留着记录,只是标成看过了');
});

test('不勾保存:没有人收到提醒;连改两版都勾:每人只有一条', () => {
  assert.deepEqual(revise(LED, PD, false), []);
  assert.deepEqual(K.rereadOf(d, 'Alice'), [], '不勾 → 没有提醒');
  assert.deepEqual(links(PD, LED).readers![0], { name: 'Alice', state: 'old' }, '状态还是照实写');
  assert.deepEqual(revise(LED, PD, true), ['Alice']);
  assert.deepEqual(revise(LED, FW, true), ['Alice']);
  const r = K.rereadOf(d, 'Alice');
  assert.equal(r.length, 1, '同一篇连改几版:每人只保留一条');
  assert.deepEqual([r[0].ver, r[0].by], [5, 'FW'], '写的是最新那一版');
  assert.equal((d.prepare("SELECT COUNT(*) n FROM kb_reread WHERE user = 'Alice' AND doc_id = ?").get(LED) as { n: number }).n, 1);
  /* 没改正文只勾了提醒(上一版忘了勾):读的是旧版的人照样收到 */
  open(KAI, LED);
  assert.deepEqual(revise(LED, PD, false), []);
  const cur = oneDoc(LED)!;
  saveDoc(LED, { title: cur.title, titleEn: cur.titleEn, body: cur.body, biz: cur.biz, sec: cur.sec }, 'PD');
  assert.equal(oneDoc(LED)!.version, cur.version, '正文没变不出新版本');
  assert.deepEqual(K.afterSave(d, LED, 'PD', true, Date.now()).sort(), ['Alice', 'Kai']);
  open(ALICE, LED); open(KAI, LED);
  assert.deepEqual([K.rereadOf(d, 'Alice'), K.rereadOf(d, 'Kai')], [[], []]);
  /* 文档删了:提醒不再显示 */
  const tmp = createDoc({ title: '临时', body: 'a', biz: 'led', sec: 'B' }, 'PD').id;
  open(ALICE, tmp);
  assert.deepEqual(revise(tmp, PD, true), ['Alice']);
  d.prepare('DELETE FROM kb_versions WHERE doc_id = ?').run(tmp);
  d.prepare('DELETE FROM kb_docs WHERE id = ?').run(tmp);
  assert.deepEqual(K.rereadOf(d, 'Alice'), []);
  assert.deepEqual(meta(ALICE).stale, []);
});

test('升级前就打开过的人(老记录没有版本号):文档之后没改过 = 读过现在这一版;改过 = 读的是旧版', () => {
  const a = createDoc({ title: '老文档 A', body: 'a', biz: 'led', sec: 'B' }, 'PD').id;
  const b = createDoc({ title: '老文档 B', body: 'b', biz: 'led', sec: 'B' }, 'PD').id;
  const verAt = (id: string) => (d.prepare('SELECT at FROM kb_versions WHERE doc_id = ? ORDER BY version DESC LIMIT 1').get(id) as { at: number }).at;
  /* 老代码记的:只有第一次打开的时间 */
  const old = d.prepare('INSERT INTO kb_reads (user, doc_id, at) VALUES (?, ?, ?)');
  old.run('Alice', a, verAt(a) + 5);
  old.run('Alice', b, verAt(b) + 5);
  assert.equal(links(ALICE, a).mine, 'cur');
  /* b 之后改过一版(改版时间比她打开的时间晚) */
  const cur = oneDoc(b)!;
  saveDoc(b, { title: cur.title, body: 'b2', biz: cur.biz, sec: cur.sec }, 'FW');
  d.prepare('UPDATE kb_versions SET at = ? WHERE doc_id = ? AND version = 2').run(verAt(b) + 60_000, b);
  assert.equal(links(ALICE, b).mine, 'old');
  assert.deepEqual(links(PD, b).readers!.find((r) => r.name === 'Alice'), { name: 'Alice', state: 'old' });
  assert.ok(meta(ALICE).stale.includes(b) && !meta(ALICE).stale.includes(a));
  /* 只加了附件 / 改了标签(updated_at 变了,版本没变):不算改版 */
  d.prepare('UPDATE kb_docs SET updated_at = ? WHERE id = ?').run(Date.now() + 3_600_000, a);
  assert.equal(links(ALICE, a).mine, 'cur');
  /* 老记录的人照样收得到提醒;打开后第一次打开的时间不变 */
  assert.deepEqual(K.afterSave(d, b, 'FW', true, Date.now()), ['Alice']);
  const first = (d.prepare("SELECT at FROM kb_reads WHERE user = 'Alice' AND doc_id = ?").get(b) as { at: number }).at;
  open(ALICE, b, NOW + 99);
  const row = d.prepare("SELECT at, ver, last_at FROM kb_reads WHERE user = 'Alice' AND doc_id = ?").get(b) as { at: number; ver: number; last_at: number };
  assert.deepEqual([row.at, row.ver, row.last_at], [first, 2, NOW + 99], '第一次打开的时间留着;多记最近一次和版本号');
  assert.equal(links(ALICE, b).mine, 'cur');
  assert.deepEqual(K.rereadOf(d, 'Alice'), []);
});

/* ───────────── 空板块提示 ───────────── */
test('空板块提示:PD / BD 看到培训要用但还没有文档的板块(效果图 B / C / D =「关 2 要读」);别人拿不到', () => {
  const need = meta(PD).need;
  assert.deepEqual(L.needOf(need, 'persp', 'B'), ['2']);
  assert.deepEqual(L.needOf(need, 'persp', 'C'), ['2']);
  assert.deepEqual(L.needOf(need, 'persp', 'D'), ['2']);
  assert.deepEqual(L.needOf(need, 'overview', 'A'), ['1']);
  assert.deepEqual(L.needOf(need, 'overview', 'F'), ['1']);
  assert.deepEqual(L.needOf(need, 'led', 'B'), [], 'LED 的 B 已经有文档了');
  assert.deepEqual(L.needOf(need, 'led', 'C'), ['2']);
  assert.deepEqual(L.needOf(need, 'persp', 'W'), [], '重点注意不是板块阅读的内容');
  assert.deepEqual(meta(FW).need, need);
  for (const who of [JM, ALICE, CANDY]) assert.deepEqual(meta(who).need, [], who.name);
  assert.equal(meta(PD).admin, true); assert.equal(meta(JM).admin, false);
  /* 和「路径与评分表」顶上的空板块提示同一个口径:那边有几个空的板块阅读步骤,这边就有几条 */
  const warn = bundle(PD as never, NOW).warn.empty.filter((k: string) => !/\.read$/.test(k));
  assert.equal(need.length, warn.length);
});

test('改名:提醒跟着人走', () => {
  revise(LED, PD, false);
  assert.deepEqual(K.afterSave(d, LED, 'PD', true, Date.now()).sort(), ['Alice', 'Kai']);
  K.rename097(d, 'Kai', 'Kai Sheng');
  assert.deepEqual(K.rereadOf(d, 'Kai Sheng').map((x) => x.docId), [LED]);
  assert.deepEqual(K.rereadOf(d, 'Kai'), []);
  K.rename097(d, 'Kai Sheng', 'Kai');
});
