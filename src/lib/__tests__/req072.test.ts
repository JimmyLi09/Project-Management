/* REQ-072 · 知识库:「重点注意」板块、邮件模板(E1 加的一段、B、DC × 4)、项目例子、会议议程从 REQ-064 模板同步 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { KB_BIZ, KB_SECS, WATCH_SEC, bizSecError, isSec, isWatchSec, secsFor } from '../bizMap.ts';
import { MAIL_KEYS, MAIL_TPLS, isMailKey, mailBody, mailTpl, renderMail, sampleVars, unknownVars } from '../mailTpl.ts';
import { DEFAULT_WATCH } from '../watchDefaults.ts';
import { DEFAULT_MEETING_RULES, MEET_BIZ } from '../meetings.ts';
import { canAdmin, canEditKb, type Identity } from '../permissions.ts';

const { clean, keepAnchors } = await import('../../server/kb.ts');
const CJK = /[㐀-鿿]/;
const who = (role: string): Identity => ({ name: role, role } as Identity);

test('REQ-072 ·「重点注意」是一个新板块 W:每个业务都能选(含总览 = 所有业务通用);老的 A – I 不变', () => {
  const w = KB_SECS.find((s) => s.key === WATCH_SEC)!;
  assert.ok(w && w.watch && !w.overviewOnly && w.zh === '重点注意' && w.en && !CJK.test(w.en) && w.what && w.whatEn);
  assert.ok(isSec('W') && isWatchSec('W') && !isWatchSec('B'));
  for (const b of KB_BIZ) {
    assert.ok(secsFor(b.key).includes('W'), `${b.key} 能选重点注意`);
    assert.equal(bizSecError(b.key, 'W'), null);
  }
  assert.deepEqual(secsFor('persp'), ['B', 'C', 'D', 'W']);
  assert.deepEqual(KB_SECS.filter((s) => s.key !== 'W').map((s) => s.key), ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I']);
  /* 非总览选 A 还是不行,提示里写上 W */
  assert.match(bizSecError('led', 'A') || '', /B \/ C \/ D \/ W.*watch-outs/);
  assert.match(bizSecError(null, 'W') || '', /先选业务/);
});

test('REQ-072 · 邮件模板:E1 加的一段、B、DC 四种写法;中英都有;占位都有说明', () => {
  assert.deepEqual(MAIL_KEYS, ['E1.round', 'B', 'DC.date', 'DC.absorb', 'DC.keep', 'DC.charge', 'CF.basis']);   // CF.basis 是 REQ-066 加的
  assert.ok(isMailKey('B') && !isMailKey('E5') && !isMailKey(null));
  for (const t of MAIL_TPLS) {
    assert.ok(t.zh && t.en && !CJK.test(t.en) && t.whenZh && t.whenEn && !CJK.test(t.whenEn) && t.usedZh && t.usedEn && !CJK.test(t.usedEn), t.key);
    assert.ok(CJK.test(t.body) && /[A-Za-z]{6,}/.test(t.body), `${t.key} 正文中英都有`);
    assert.deepEqual(unknownVars(t, t.body), [], `${t.key} 正文里的占位都在说明里`);
    for (const v of t.vars) assert.ok(v.zh && v.en && !CJK.test(v.en) && v.sample, `${t.key}.${v.name}`);
    /* 用示例值填一遍:不剩任何 {{ }} */
    assert.ok(!/\{\{/.test(renderMail(t.body, sampleVars(t))), `${t.key} 示例填完不剩占位`);
  }
  assert.match(mailTpl('E1.round')!.body, /Rounds 1–2 are included; we will remind you at round 3/);
  assert.match(mailTpl('E1.round')!.body, /第 1、2 轮包含在合同内，第 3 轮我们会提醒/);
  assert.match(mailTpl('B')!.body, /from Round 4 onwards revisions are chargeable/);
  assert.match(mailTpl('DC.charge')!.body, /revised quotation will follow within 48 hours/);
});

test('REQ-072 · 填邮件:{{值}} 替换;{{#值}}…{{/值}} 空了整段不出现;认不出的占位原样留着', () => {
  const b = mailTpl('B')!.body;
  const withKey = renderMail(b, { round: 3, comments: '[Developer]  warmer stone\n[Architect]  lower canopy', key: 'Facade redesigned', cutoff: '02-Dec 15:00' });
  assert.match(withKey, /Round 3 from all parties/);
  assert.match(withKey, /以下是第 3 轮各方意见的汇总/);
  assert.match(withKey, /\[Developer\] {2}warmer stone\n\[Architect\] {2}lower canopy\n\n★ Major change \/ 重点：Facade redesigned\n\nComments received after 02-Dec 15:00/);
  const noKey = renderMail(b, { round: 1, comments: '[Developer]  ok', key: '', cutoff: '02-Dec 15:00' });
  assert.ok(!/Major change/.test(noKey) && /\[Developer\] {2}ok\n\nComments received after/.test(noKey), '没有重点标注:那一行整段不出现,也不多空行');
  assert.equal(renderMail('a {{x}} b {{y}} {{#z}}Z{{/z}}', { x: 1 }), 'a 1 b {{y}} {{#z}}Z{{/z}}', '没给的占位原样留着');
  assert.equal(renderMail('{{#k}}[{{k}}]{{/k}}', { k: '  ' }), '', '只有空格也算空');
  const dc = renderMail(mailTpl('DC.date')!.body, { item: 'landscape plan', rev: 2, stage: 'Mood & angle stage', newDate: '18-Dec' });
  assert.match(dc, /updated landscape plan received \(rev\. 2\)\. The update affects Mood & angle stage\./);
  assert.match(dc, /交付日期将调整为 18-Dec/);
  /* PD / BD 在知识库里写错占位:能查出来 */
  assert.deepEqual(unknownVars(mailTpl('DC.keep')!, 'rev {{rev}} {{newDate}} {{#foo}}x{{/foo}}'), ['newDate', 'foo']);
});

test('REQ-072 · 平台用哪一份文字:知识库里有就用知识库的,没有用出厂的', () => {
  assert.equal(mailBody(null, 'B'), mailTpl('B')!.body);
  assert.equal(mailBody([{ key: 'B', body: 'KB 版 {{round}}', docId: 'kb1' }], 'B'), 'KB 版 {{round}}');
  assert.equal(mailBody([{ key: 'B', body: 'KB 版', docId: 'kb1' }], 'DC.keep'), mailTpl('DC.keep')!.body);
});

test('REQ-072 ·「重点注意」默认内容:总览 6 条 + 7 个业务,中英都有;不自动写库(只有 PD / BD 点了才载入)', () => {
  const n = Object.fromEntries(Object.entries(DEFAULT_WATCH).map(([k, v]) => [k, v!.length]));
  assert.deepEqual(n, { overview: 6, persp: 6, anim: 5, model: 6, digital: 5, saleskit: 5, led: 6, control: 4 });
  for (const [k, list] of Object.entries(DEFAULT_WATCH)) for (const [zh, en] of list!) assert.ok(zh && CJK.test(zh) && en && !CJK.test(en), `${k}: ${zh}`);
  assert.match(DEFAULT_WATCH.overview![0][0], /3 次交接会议.*没开会不开工/);
  assert.ok(canAdmin(who('director')) && canAdmin(who('bd')) && !canAdmin(who('pm')) && !canAdmin(who('sales')), '载入默认内容 / 把邮件放进知识库:只有 PD / BD');
  assert.ok(canEditKb(who('pm')) && !canEditKb(who('sales')), '加一条重点注意沿用知识库的规则:PD / BD、PM');
});

test('REQ-072 · 项目例子和邮件模板标记:存在文档上;保存别的内容时不丢;浏览器不能自己给文档打邮件模板标记', () => {
  const c = clean({ title: '白模先让客户 shortlist 角度', body: '', biz: 'persp', sec: 'W', anchors: { svc: ['cgi', 'nope'], stage: [], example: { project: ' 182-Chencharu ', note: '客户看了 AI 小样才说要换角度，返工 3 天' }, tpl: 'B' } });
  assert.deepEqual(c.anchors, { svc: ['cgi'], stage: [] }, 'tpl 不认浏览器传来的');
  assert.ok(c.hasExample);
  assert.deepEqual(c.example, { project: '182-Chencharu', note: '客户看了 AI 小样才说要换角度，返工 3 天' });
  assert.equal(c.sec, 'W');
  /* 项目例子:没带 example 键 = 不改;带了空的 = 去掉 */
  const old = JSON.stringify({ svc: [], stage: [], tpl: 'DC.date', example: { project: 'P1', note: 'n' } });
  const keep = keepAnchors(old, clean({ title: 't', anchors: { svc: ['ani'], stage: [] } }));
  assert.deepEqual(keep, { svc: ['ani'], stage: [], tpl: 'DC.date', example: { project: 'P1', note: 'n' } });
  const cleared = keepAnchors(old, clean({ title: 't', anchors: { svc: [], stage: [], example: { project: '', note: ' ' } } }));
  assert.deepEqual(cleared, { svc: [], stage: [], tpl: 'DC.date' }, '例子清掉了,邮件模板标记还在');
  const changed = keepAnchors(old, clean({ title: 't', anchors: { example: { project: 'P2', note: '' } } }));
  assert.deepEqual(changed.example, { project: 'P2', note: '' });
  /* 老文档(没有这两个字段)照旧 */
  assert.deepEqual(keepAnchors('{"svc":["cgi"],"stage":[]}', clean({ title: 't', anchors: { svc: ['cgi'], stage: [] } })), { svc: ['cgi'], stage: [] });
  assert.throws(() => clean({ title: 't', biz: 'persp', sec: 'A' }), /B \/ C \/ D \/ W/);
});

test('REQ-072 · 3 份会议议程从 REQ-064 的会议模板来(每个业务都有 M1 / M2 / M3,中英议程齐),不另外维护', () => {
  for (const b of MEET_BIZ) {
    const set = DEFAULT_MEETING_RULES.sets[b];
    assert.deepEqual(set.map((t) => t.key), ['M1', 'M2', 'M3'], b);
    for (const t of set) for (const a of t.agenda) assert.ok(a.zh && a.en && !CJK.test(a.en), `${b} ${t.key} ${a.zh}`);
  }
  /* 知识库的业务(除了总览)和会议模板的业务是同一套 key */
  assert.deepEqual(KB_BIZ.filter((x) => x.key !== 'overview').map((x) => x.key), MEET_BIZ);
});
