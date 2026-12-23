/* ===== REQ-098 · KPI ↔ 培训(服务器这一边)=====
   说明见 lib/kpi098.ts;表见 server/kpi098store.ts。
   这里不改质量分、季度分、季度评估建议的任何算法:只是读 kpi070 算好的那一行,和 KPI 规则里的短板线、对应表比。
   开模块、排进计划用的是 REQ-091 / REQ-092 原来的那两份数据(tr_mod_open、tr_plan_item),所以模块库、个人计划那边不用另外认。
   不 import train062(它要 import 这里):要用到的「这个人的模块状态、开模块、在不在名单里」由调用的人传进来(Ctx098)。 */
import type Database from 'better-sqlite3';
import type { Identity } from '@/lib/permissions';
import { Q_DEFS, Q_KEYS, type QKey, type QualityRules } from '@/lib/qualityRules';
import {
  PASSED_HINT, askBefore, canDecide, howFor, isMonth, isResult, waitMods, weakKeys,
  type Board098, type Improve, type K98Person, type KpiSug, type ModHow, type SugMod,
} from '@/lib/kpi098';
import { fixWeek } from '@/lib/fix095';
import { weekNow, type Plan } from '@/lib/plan092';
import type { ModView } from '@/lib/mods091';
import type { TrainConfig } from '@/lib/train';
import { KqError, act070, isQuarterKey, listMonthly, quarterPeriod, quarterRows, type RowOut } from './kpi070';
import { getSwitches } from './kpi070store';
import { activePlan, addModItem, logPlan, openPlan } from './plan092';
import { delFix098, delMonthX, fixRows098, fromTags098, getFix098, getMonthX, monthX, putFix098, putMonthMod, putMonthResult } from './kpi098store';

type Db = Database.Database;
type Body = Record<string, unknown>;
const deny = (zh: string, en: string) => new KqError(`${zh} / ${en}`, 403);
const bad = (zh: string, en: string) => new KqError(`${zh} / ${en}`, 400);
const locked = (zh: string, en: string) => new KqError(`${zh} / ${en}`, 409);
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const curQuarter = (now: number) => { const d = new Date(now); return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`; };
const monthZh = (m: string) => `${Number(m.slice(5, 7))} 月`;
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthEn = (m: string) => MONTHS_EN[Number(m.slice(5, 7)) - 1] || m;

export interface Ctx098 {
  me: { name: string; admin: boolean; mentees: string[] };
  ident: Identity;
  cfg: TrainConfig;
  roster: () => string[];                      // 培训名单里的人(能力矩阵里、账号没停用没删除)
  mods: (who: string) => ModView[];            // 这个人的管理模块现在的状态
  openMod: (who: string, mod: string) => void;
}

/* ── 一个模块在这个人那里现在的状态(对应表里写了、模块库里已经没有的 = off) ── */
function sugMods(c: Ctx098, who: string, ids: string[]): SugMod[] {
  const mv = c.mods(who);
  return ids.map((id) => {
    const def = c.cfg.mods.find((m) => m.id === id), m = mv.find((x) => x.id === id);
    return { id, zh: def?.zh || id, en: def?.en || def?.zh || id, passed: m?.state === 'passed', off: !def || !!def.off };
  });
}

/* ── 开模块、排进计划(建议补训和改进项共用)──
   已经过关 / 停用的不动;没开的给他开;有进行中(定稿)的计划 → 排进下一周(已经在计划里的不重复排);没有 → 留在「待补训」。 */
function place(d: Db, c: Ctx098, who: string, mods: SugMod[], now: number, why: { zh: string; en: string }): { placed: { id: string; how: ModHow }[]; plan: number | null; week: number | null } {
  const p = activePlan(d, who);
  const placed = howFor(mods, { hasPlan: !!p, inPlan: (id) => !!p && p.items.some((x) => x.kind === 'mod' && x.ref === id) });
  const live = placed.filter((x) => x.how === 'added' || x.how === 'inplan' || x.how === 'queued');
  const mv = c.mods(who);
  for (const x of live) if (!mv.find((m) => m.id === x.id)?.on) c.openMod(who, x.id);
  const added = placed.filter((x) => x.how === 'added');
  let week: number | null = null;
  if (p && added.length) {
    week = fixWeek(weekNow(p.start, now), p.weeks);
    for (const x of added) addModItem(d, p, x.id, week, c.me.name, now);
    logPlan(d, p.id, c.me.name, now, 'kpi',
      `把 ${added.map((x) => x.id).join('、')} 排进第 ${week} 周（${why.zh}）`,
      `Scheduled ${added.map((x) => x.id).join(', ')} in week ${week} (${why.en})`);
  }
  return { placed, plan: p ? p.id : null, week };
}

/* ── 建议补训:一个季度里这些人的 ──
   rows = 这个季度的质量分(kpi070 算的,原样用);已经点过的(加了 / 不加)就算后来分数回到线上也留着,好看到当时怎么定的 */
export function sugsOf(d: Db, c: Ctx098, quarter: string, rows: RowOut[], q: QualityRules): Record<string, KpiSug[]> {
  const roster = new Set(c.roster());
  const out: Record<string, KpiSug[]> = {};
  for (const r of rows) {
    if (!roster.has(r.name)) continue;
    const done = fixRows098(d, 'quarter = ? AND pm = ?', quarter, r.name);
    const weak = r.total === null || r.novice ? [] : weakKeys(r.scores, q.weak);
    const list: KpiSug[] = [];
    for (const item of Q_KEYS) {
      const f = done.find((x) => x.item === item);
      if (!f && !weak.includes(item)) continue;
      const mods = sugMods(c, r.name, f ? [...new Set([...f.mods.map((m) => m.id), ...(f.action === 'skip' ? q.fixMap[item] || [] : [])])] : q.fixMap[item] || []);
      if (!f && !mods.some((m) => !m.off)) continue;   // 对应表里这一项没有模块(或者都停用了)= 不出建议
      list.push({
        quarter, pm: r.name, item, score: r.scores[item] ?? f?.score ?? 0, line: f?.line ?? q.weak, mods,
        state: !f ? 'open' : f.action === 'add' ? 'added' : 'skipped', by: f?.by || '', at: f?.at ?? null, placed: f?.mods || [], week: f?.week ?? null,
      });
    }
    if (list.length) out[r.name] = list;
  }
  return out;
}

/* ── 改进项:kq_monthly 的行 + 多出来的(模块、改善了没有);新的在前 ── */
export function improveOf(d: Db, cfg: TrainConfig, pm: string): Improve[] {
  const xs = monthX(d, pm);
  return listMonthly(d, pm).map((m) => {
    const x = xs.find((y) => y.month === m.month);
    const def = x?.mod ? cfg.mods.find((k) => k.id === x.mod) : null;
    return { month: m.month, item: m.item, by: m.by, mod: x?.mod || '', modZh: def?.zh || '', modEn: def?.en || def?.zh || '', how: x?.mod ? x.how : '', result: x?.result || '', resultBy: x?.resultBy || '' };
  });
}

/* ── 个人计划这一块要多显示的(改进项一行、「待补训」里来自 KPI / 改进项的模块)── */
export function k98Person(d: Db, cfg: TrainConfig, user: string, mods: ModView[], plan: Pick<Plan, 'items'> | null): K98Person {
  const from = fromTags098(d, user);
  return {
    improve: improveOf(d, cfg, user).slice(0, 12),
    wait: Object.keys(from).length ? waitMods(from, mods.map((m) => ({ id: m.id, zh: m.zh, en: m.en, on: m.on, passed: m.state === 'passed' })), (id) => !!plan && plan.items.some((x) => x.kind === 'mod' && x.ref === id)) : [],
  };
}
export const k98For = (d: Db, cfg: TrainConfig, user: string, mods: ModView[]) => k98Person(d, cfg, user, mods, openPlan(d, user));

/* ── KPI 看板多出来的那一份 ──
   b = bundle070 的结果。建议补训按季度算:看板选的周期正好是这个季度就直接用那几行,否则另算这个季度的(同一个 rowsFor)。
   看得到什么跟着看板自己的范围走:PD / BD 全部;PM(开关开着)只有自己,而且没有按钮 */
export function board098(d: Db, c: Ctx098, b: { quarter: string; period: { from: string; to: string }; rows: RowOut[]; q: QualityRules; me: { admin: boolean; scope: 'all' | 'own' | null }; pms: string[] }, profiles: string[], now: number): Board098 {
  const names = b.rows.map((r) => r.name);
  const qp = quarterPeriod(b.quarter);
  const same = qp.from === b.period.from && qp.to === b.period.to;
  const { rows, q } = same ? { rows: b.rows, q: b.q } : quarterRows(d, b.quarter, now, names);
  const pmOwn = getSwitches(d).pmOwn;
  const sugs = sugsOf(d, c, b.quarter, rows.filter((r) => names.includes(r.name)), q);
  const who = b.me.admin ? [...new Set([...names, ...b.pms])] : b.me.scope === 'own' ? [c.me.name] : [];
  return {
    weak: q.weak, quarter: b.quarter, sugs,
    marks: Object.fromEntries(rows.filter((r) => names.includes(r.name) && r.total !== null && !r.novice).map((r) => [r.name, weakKeys(r.scores, q.weak)] as const).filter(([, v]) => v.length)),
    can: Object.keys(sugs).filter((n) => canDecide(c.me, n, pmOwn)),
    improve: Object.fromEntries(who.map((n) => [n, improveOf(d, c.cfg, n).slice(0, 12)]).filter(([, v]) => (v as Improve[]).length)),
    mods: b.me.admin ? c.cfg.mods.filter((m) => !m.off).map((m) => ({ id: m.id, zh: m.zh, en: m.en || m.zh })) : [],
    profiles: names.filter((n) => profiles.includes(n)),
  };
}

/* ── 成长档案 KPI 块多出来的(本季度;谁能看由档案那边按 kpiSeen 判过了)── */
export function profile098(d: Db, c: Ctx098, who: string, row: RowOut | null, q: QualityRules, quarter: string): { sugs: KpiSug[]; sugCan: boolean; improve: Improve[] } {
  return {
    sugs: row ? sugsOf(d, c, quarter, [row], q)[who] || [] : [],
    sugCan: canDecide(c.me, who, getSwitches(d).pmOwn),
    improve: improveOf(d, c.cfg, who).slice(0, 6),
  };
}

/* ── 写 ── */
export function act098(d: Db, c: Ctx098, b: Body, now: number): unknown {
  const op = s(b.op, 30), me = c.me.name;
  const itemName = (k: QKey) => ({ zh: Q_DEFS[k].zh, en: Q_DEFS[k].en });

  if (op === 'fixAdd' || op === 'fixSkip' || op === 'fixUndo') {
    const who = s(b.pm, 60), quarter = s(b.quarter, 7), item = s(b.item, 20) as QKey;
    if (who === me) throw deny('自己的建议补训由带教人或 PD / BD 决定', 'Your own remedial suggestions are decided by your mentor or PD / BD');
    if (op === 'fixUndo' ? !c.me.admin : !canDecide(c.me, who, getSwitches(d).pmOwn))
      throw deny(op === 'fixUndo' ? '只有 PD / BD 能撤销「这次不加」' : '只有 PD / BD 和这个人的带教人能决定加不加', op === 'fixUndo' ? 'Only PD / BD can undo “Not this time”' : 'Only PD / BD and this person’s mentor can decide');
    if (!isQuarterKey(quarter) || quarter > curQuarter(now)) throw bad('季度不对', 'Invalid quarter');
    if (!(Q_KEYS as string[]).includes(item)) throw bad('不认识的质量分项目', 'Unknown quality item');
    const old = getFix098(d, quarter, who, item);
    if (op === 'fixUndo') {
      if (!old || old.action !== 'skip') throw bad('这一项没有选过「这次不加」', 'This item was not set to “Not this time”');
      delFix098(d, old.id);
      return { ok: true };
    }
    if (old) throw locked(old.action === 'add' ? '这一项这个季度已经加入计划了' : '这一项这个季度已经选了「这次不加」', old.action === 'add' ? 'This item has already been added to the plan this quarter' : 'This item is already set to “Not this time” for this quarter');
    if (!c.roster().includes(who)) throw bad('这个人不在培训名单里（或账号已停用）', 'This person is not on the training list (or the account is disabled)');
    /* 现在是不是真的有这条建议:按这个季度的质量分和那一版规则再算一遍(不信页面传来的) */
    const { rows, q } = quarterRows(d, quarter, now, [who]);
    const row = rows.find((r) => r.name === who);
    const score = row && row.total !== null && !row.novice ? row.scores[item] : null;
    if (score === null || score === undefined || !(score < q.weak)) throw bad(`「${itemName(item).zh}」这个季度没有低于短板线，没有建议补训`, `“${itemName(item).en}” is not below the weak-item line this quarter — there is no suggestion`);
    const mods = sugMods(c, who, q.fixMap[item] || []);
    if (!mods.some((m) => !m.off)) throw bad(`对应表里「${itemName(item).zh}」没有可以加的模块`, `The mapping has no module to add for “${itemName(item).en}”`);
    if (op === 'fixSkip') {
      putFix098(d, { quarter, pm: who, item, action: 'skip', score, line: q.weak, mods: [], plan: null, week: null, by: me, at: now });
      return { ok: true };
    }
    let res: ReturnType<typeof place> = { placed: [], plan: null, week: null };
    d.transaction(() => {
      res = place(d, c, who, mods, now, { zh: `来自 KPI：${quarter.replace('-', ' ')}「${itemName(item).zh}」低于短板线`, en: `from KPI: “${itemName(item).en}” below the weak-item line in ${quarter.replace('-', ' ')}` });
      putFix098(d, { quarter, pm: who, item, action: 'add', score, line: q.weak, mods: res.placed, plan: res.plan, week: res.week, by: me, at: now });
    })();
    const passed = res.placed.filter((x) => x.how === 'passed').map((x) => x.id);
    return { ok: true, placed: res.placed, plan: res.plan, week: res.week, passed, hint: passed.length ? `${PASSED_HINT.zh} / ${PASSED_HINT.en}` : '' };
  }

  if (op === 'monthlyResult') {
    if (!c.me.admin) throw deny('改进项「改善了没有」由 PD / BD 选', 'Only PD / BD can record whether an improvement item got better');
    const month = s(b.month, 7), pm = s(b.pm, 60);
    if (!isMonth(month)) throw bad('月份不对', 'Invalid month');
    if (!listMonthly(d, pm).some((m) => m.month === month)) throw bad('这个月没有记过改进项', 'No improvement item was recorded for this month');
    if (b.result !== '' && !isResult(b.result)) throw bad('请选「改善了」或「还没有」', 'Choose “Improved” or “Not yet”');
    putMonthResult(d, { month, pm, result: b.result as 'yes' | 'no' | '', by: me, at: now });
    return { ok: true };
  }

  if (op === 'monthly') {
    /* 原来的规则一个不动:谁能记、月份、是不是 PM、空 = 删,都由 act070 判。这里只多:对应的模块、先回答之前那一条 */
    if (!c.me.admin) throw deny('每月的改进项由 PD / BD 记', 'The monthly improvement item is recorded by PD / BD');
    const month = s(b.month, 7), pm = s(b.pm, 60), item = s(b.item, 1000);
    const hasMod = b.mod !== undefined && b.mod !== null;
    const mod = hasMod ? s(b.mod, 8) : '';
    let out: { mod: { id: string; how: ModHow; week: number | null } | null; asked: string; hint: string } = { mod: null, asked: '', hint: '' };
    d.transaction(() => {
      const before = isMonth(month) ? improveOf(d, c.cfg, pm) : [];
      const existed = before.some((x) => x.month === month);
      act070(d, c.ident, { op: 'monthly', month, pm, item }, now);
      if (!item) { delMonthX(d, month, pm); return; }
      /* 记新的一条(这个月原来没有):先回答之前最近的、还没回答的那一条 */
      const ask = askBefore(before, month);
      if (ask && (isResult(b.prev) || !existed)) {
        if (!isResult(b.prev)) throw bad(`先选 ${monthZh(ask.month)}那条改进项「改善了」还是「还没有」`, `First choose whether the ${monthEn(ask.month)} improvement item got better (“Improved” or “Not yet”)`);
        putMonthResult(d, { month: ask.month, pm, result: b.prev, by: me, at: now });
        out.asked = ask.month;
      }
      if (!hasMod) return;
      const old = getMonthX(d, month, pm);
      if ((old?.mod || '') === mod) return;
      if (!mod) { putMonthMod(d, { month, pm, mod: '', how: '', plan: null, week: null, by: me, at: now }); return; }
      const def = c.cfg.mods.find((m) => m.id === mod);
      if (!def) throw bad('模块库里没有这个模块', 'This module is not in the module library');
      if (def.off) throw bad('这个模块已经停用，不能再选', 'This module is disabled and can no longer be chosen');
      if (!c.roster().includes(pm)) throw bad('这个人不在培训名单里（或账号已停用），不能选模块', 'This person is not on the training list (or the account is disabled) — a module cannot be chosen');
      const r = place(d, c, pm, sugMods(c, pm, [mod]), now, { zh: `来自 ${monthZh(month)}的改进项`, en: `from the ${monthEn(month)} improvement item` });
      const how = r.placed[0].how;
      putMonthMod(d, { month, pm, mod, how, plan: r.plan, week: how === 'added' ? r.week : null, by: me, at: now });
      out = { ...out, mod: { id: mod, how, week: how === 'added' ? r.week : null }, hint: how === 'passed' ? `${PASSED_HINT.zh} / ${PASSED_HINT.en}` : '' };
    })();
    return { ok: true, ...out };
  }
  throw bad('不认识的操作', 'Unknown action');
}

