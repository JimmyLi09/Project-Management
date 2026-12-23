/* ===== REQ-098 · KPI ↔ 培训:短板出「建议补训」(人点了才加);每月 1 对 1 的改进项进个人计划 =====
   纯计算,不碰数据库。

   1. 建议补训:一个季度里,质量分某一项的得分低于「短板线」(KPI 规则里,出厂 = 关注线)= 短板。
      按 KPI 规则里的对应表(附录 H)给出「〈项〉低于线 → 〈模块〉」,两个按钮:
        「加入计划」  给他开这些模块,排进个人计划(有进行中的计划 = 下一周,标「来自 KPI」;没有 = 「待补训」);
                      已经过关的模块不再加,提示「这个模块他已经过关,建议在 1 对 1 里具体谈」;
        「这次不加」  这个季度这一项不再提示(下个季度还低于线会再提示)。
      系统不自动加。谁能点:PD / BD、这个人的带教人(看得到 KPI 的时候);本人只看。
      只有算得出质量分的人才有(新人期没有);那一项没有数据(得分是空的)不提示。
      季度分值低于级别区间不出建议(它是量的问题,不对应某个模块)。
   2. 每月改进项:PD / BD 记的时候可以选一个「对应的模块」→ 开模块、排进计划(标「来自改进项」)。
      记新的一条之前,先回答之前那一条「改善了 / 还没有」。
      个人计划里多一行「改进项」,落在那个月的各周上;没有计划时显示在计划区域顶上。
   这些都不改质量分、季度分、季度评估建议怎么算,也不挡任何关卡。 */
import { Q_KEYS, type QKey } from './qualityRules';
import { DAY } from './train';

/* ── 短板 ── */
/* 哪几项是短板:有分数、而且低于短板线 */
export const weakKeys = (scores: Record<QKey, number | null>, weak: number): QKey[] =>
  Q_KEYS.filter((k) => scores[k] !== null && (scores[k] as number) < weak);

export type SugState = 'open' | 'added' | 'skipped';
/* 加入计划时每个模块怎么处理的:added 新排进计划的某一周;inplan 本来就在计划里;queued 没有进行中的计划,开了模块、在「待补训」里;
   passed 已经过关,不加;off 模块停用了 / 模块库里没有了,不加 */
export type ModHow = 'added' | 'inplan' | 'queued' | 'passed' | 'off';
export interface SugMod { id: string; zh: string; en: string; passed: boolean; off: boolean }
export interface KpiSug {
  quarter: string; pm: string; item: QKey;
  score: number; line: number;
  mods: SugMod[];                       // 对应表里这一项的模块(现在的状态)
  state: SugState;
  by: string; at: number | null;        // 谁、什么时候点的
  placed: { id: string; how: ModHow }[];   // 点了「加入计划」以后:每个模块怎么处理的
  week: number | null;                  // 排进了计划的第几周(没有计划 = null)
}
/* 这一项的每个模块现在该怎么处理(还没写库,只是算出来) */
export function howFor(mods: SugMod[], o: { hasPlan: boolean; inPlan: (id: string) => boolean }): { id: string; how: ModHow }[] {
  return mods.map((m) => ({ id: m.id, how: m.passed ? 'passed' : m.off ? 'off' : !o.hasPlan ? 'queued' : o.inPlan(m.id) ? 'inplan' : 'added' }));
}
export const PASSED_HINT = { zh: '这个模块他已经过关，建议在 1 对 1 里具体谈', en: 'They have already passed this module — talk it through in the 1-on-1 instead' };

/* 谁能点「加入计划」「这次不加」:PD / BD;这个人的带教人(而且他看得到这个人的 KPI —— 「PM 看自己的 KPI」开关开着)。本人不能 */
export const canDecide = (me: { name: string; admin: boolean; mentees: string[] }, who: string, pmOwn: boolean) =>
  me.name !== who && (me.admin || (pmOwn && me.mentees.includes(who)));

/* ── 月份 ── */
export const isMonth = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x);
export const monthOf = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
export const quarterOfMonth098 = (month: string) => `${month.slice(0, 4)}-Q${Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1}`;

export type ImproveResult = '' | 'yes' | 'no';
export const isResult = (x: unknown): x is 'yes' | 'no' => x === 'yes' || x === 'no';
export const RESULT_TEXT: Record<'yes' | 'no', { zh: string; en: string }> = { yes: { zh: '改善了', en: 'Improved' }, no: { zh: '还没有', en: 'Not yet' } };
/* 一条改进项(原来 kq_monthly 的一行 + REQ-098 加的) */
export interface Improve {
  month: string; item: string; by: string;
  mod: string; modZh: string; modEn: string;   // 对应的模块('' = 没选)
  how: ModHow | '';                             // 选了模块:当时怎么处理的
  result: ImproveResult; resultBy: string;      // 下一次记的时候问的「改善了没有」
}
/* 记新的一条之前要先回答的那一条:这个月之前、最近的、还没回答的 */
export function askBefore<T extends { month: string; result: ImproveResult }>(list: T[], month: string): T | null {
  const prev = list.filter((x) => x.month < month).sort((a, b) => (a.month < b.month ? 1 : -1))[0];
  return prev && !prev.result ? prev : null;
}

/* ── 个人计划里的「改进项」一行 ── */
/* 一周算哪个月:看这一周的周四(一周里多数的日子在哪个月) */
export const monthOfWeek = (start: number, week: number) => monthOf(start + (week - 1) * 7 * DAY + 3 * DAY);
export interface ImproveSpan { from: number; to: number; month: string }
/* 这些月份各落在计划的第几周到第几周(不在计划周数里的月份不出现) */
export function improveSpans(start: number, weeks: number, months: string[]): ImproveSpan[] {
  const out: ImproveSpan[] = [];
  for (let w = 1; w <= weeks; w++) {
    const m = monthOfWeek(start, w);
    if (!months.includes(m)) continue;
    const last = out[out.length - 1];
    if (last && last.month === m && last.to === w - 1) last.to = w; else out.push({ from: w, to: w, month: m });
  }
  return out;
}

/* ── 个人计划里模块的来源标记、「待补训」里的 KPI 模块 ── */
export type ModFrom = 'kpi' | 'monthly';
export const FROM_TEXT: Record<ModFrom, { zh: string; en: string }> = { kpi: { zh: '来自 KPI', en: 'From KPI' }, monthly: { zh: '来自改进项', en: 'From improvement item' } };
export interface WaitMod { id: string; zh: string; en: string; from: ModFrom }
/* 一个人在个人计划这一块要多显示的:改进项(新的在前)、「待补训」里来自 KPI / 改进项的模块 */
export interface K98Person { improve: Improve[]; wait: WaitMod[] }
/* 来自 KPI / 改进项、开着、还没过关、也不在现在这份计划里的模块 → 「待补训」 */
export function waitMods(from: Record<string, ModFrom>, mods: { id: string; zh: string; en: string; on: boolean; passed: boolean }[], inPlan: (id: string) => boolean): WaitMod[] {
  return mods.filter((m) => from[m.id] && m.on && !m.passed && !inPlan(m.id)).map((m) => ({ id: m.id, zh: m.zh, en: m.en, from: from[m.id] }));
}
/* 没有计划时,计划区域顶上显示哪几条改进项:这个月的、上个月的(新的在前) */
export function improveTop(list: Improve[], month: string): Improve[] {
  const y = Number(month.slice(0, 4)), m = Number(month.slice(5, 7));
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  return list.filter((x) => x.month === month || x.month === prev).sort((a, b) => (a.month < b.month ? 1 : -1));
}

/* ── KPI 看板 / 成长档案拿到的 ── */
export interface Board098 {
  weak: number;                                   // 这个季度用的短板线
  quarter: string;
  sugs: Record<string, KpiSug[]>;                 // 每个人这个季度的建议补训(open / added / skipped 都在)
  marks: Record<string, QKey[]>;                  // 每个人这个季度低于短板线的项(有质量分的人;对应表里没有模块的项也标)
  can: string[];                                  // 我能替他点的人
  improve: Record<string, Improve[]>;             // 每个人的改进项(新的在前)
  mods: { id: string; zh: string; en: string }[];  // 改进项可以选的模块(没停用的);只给 PD / BD
  profiles: string[];                             // 点名字能打开成长档案的人
}
export const OPS_098 = new Set(['monthly', 'monthlyResult', 'fixAdd', 'fixSkip', 'fixUndo']);
