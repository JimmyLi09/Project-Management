/* ===== REQ-080 · 每周带教:4 个数、随手记、趋势与「能不能放手」(纯函数,前后端共用) =====
   平台原有的新人培训记「阶段性的结论」(过没过关、每个业务一个等级);这里加的是「每周的依据」。
   - 每人每周一条记录(周 = 周一的日期):复述对了几次 / 共几次、带教人插手次数、客户面前自己处理 / 带教人接手、
     情境题得分(0 – 3,可以空着)、下周只改一件事。
   - 4 条线:复述准确率 %、插手次数、客户面前自己处理 %、情境题得分。分母是 0(或没打分)的周这一项没有点、不参与判断。
   - 能不能放手:最近 N 条「能判断」的周记录都达标(复述 ≥、插手 ≤、情境题 ≥)。系统只提示,不改任何等级。
   - 没进步:某条线最近 N 个点一直没有变好,而且都没到目标。
   - 规则(目标线、连续几周、提醒周几)在「规则设置 → 每周带教」里改,这里只有出厂值。
   权限:带教记录只有带教人、PD / BD、本人能看;本人只读。 */
import { localDay } from './localDate';

export interface CoachRules {
  repeatPct: number;      // 复述准确率目标(%)
  interveneMax: number;   // 插手次数上限
  selfPct: number;        // 客户面前自己处理的比例目标(%),只画目标线,不参与「能不能放手」
  scenarioMin: number;    // 情境题得分目标(0 – 3)
  streak: number;         // 连续几周达标算「可以放手」
  stall: number;          // 连续几周没有改善算「没进步」
  remindDay: number;      // 每周几提醒填本周记录(0 = 周日 … 6 = 周六)
}
export const DEFAULT_COACH_RULES: CoachRules = { repeatPct: 90, interveneMax: 1, selfPct: 70, scenarioMin: 2, streak: 3, stall: 3, remindDay: 5 };
export const TREND_WEEKS = 12;      // 趋势图默认看最近几周
export const NEXT_MAX = 200;        // 「下周只改一件事」一句话
export const COUNT_MAX = 99;
export const BACKFILL_WEEKS = 26;   // 最多补填 / 改多久以前的周

const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) ? x : typeof x === 'string' && /^\d+$/.test(x.trim()) ? Number(x.trim()) : NaN);
export function validateCoachRules(x: unknown): { ok: true; rules: CoachRules } | { ok: false; error: string } {
  const v = { ...DEFAULT_COACH_RULES, ...((x && typeof x === 'object' ? x : {}) as Partial<CoachRules>) };
  const r: CoachRules = { repeatPct: int(v.repeatPct), interveneMax: int(v.interveneMax), selfPct: int(v.selfPct), scenarioMin: int(v.scenarioMin), streak: int(v.streak), stall: int(v.stall), remindDay: int(v.remindDay) };
  if (!(r.repeatPct >= 1 && r.repeatPct <= 100)) return { ok: false, error: '复述准确率目标要填 1 – 100 的整数 / The briefing-back target must be a whole number from 1 to 100' };
  if (!(r.interveneMax >= 0 && r.interveneMax <= 20)) return { ok: false, error: '插手次数上限要填 0 – 20 的整数 / The step-in limit must be a whole number from 0 to 20' };
  if (!(r.selfPct >= 1 && r.selfPct <= 100)) return { ok: false, error: '自己处理的比例目标要填 1 – 100 的整数 / The handled-alone target must be a whole number from 1 to 100' };
  if (!(r.scenarioMin >= 1 && r.scenarioMin <= 3)) return { ok: false, error: '情境题目标要填 1 – 3 的整数 / The scenario target must be 1, 2 or 3' };
  if (!(r.streak >= 2 && r.streak <= 12)) return { ok: false, error: '「连续几周达标」要填 2 – 12 的整数 / “Weeks in a row on target” must be a whole number from 2 to 12' };
  if (!(r.stall >= 2 && r.stall <= 12)) return { ok: false, error: '「连续几周没有改善」要填 2 – 12 的整数 / “Weeks in a row without improvement” must be a whole number from 2 to 12' };
  if (!(r.remindDay >= 0 && r.remindDay <= 6)) return { ok: false, error: '提醒日要选星期几 / Pick a weekday for the reminder' };
  return { ok: true, rules: r };
}

/* ── 周:周一的日期(本地时区)。日期运算都放在当天中午,避开夏令时 ── */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const noon = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export const validDay = (day: string) => DAY_RE.test(day) && localDay(noon(day)) === day;
export const addDays = (day: string, n: number) => { const d = noon(day); d.setDate(d.getDate() + n); return localDay(d); };
export const weekOfDay = (day: string) => addDays(day, -((noon(day).getDay() + 6) % 7));
export const weekOfMs = (ms: number) => weekOfDay(localDay(new Date(ms)));
export const addWeeks = (week: string, n: number) => addDays(week, 7 * n);
export const weekEnd = (week: string) => addDays(week, 6);
export const isWeekKey = (w: string) => validDay(w) && weekOfDay(w) === w;
/* 「12/07 – 12/13」 */
export const mdOf = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}`;
export const weekLabel = (week: string) => `${mdOf(week)} – ${mdOf(weekEnd(week))}`;
/* 提醒:从设定的周几起到周日(周一重新开始) */
export const remindNow = (now: number, r: CoachRules) => (new Date(now).getDay() + 6) % 7 >= (r.remindDay + 6) % 7;

/* ── 一周的记录 ── */
export interface CoachWeek {
  user: string; week: string;
  repOk: number; repAll: number;       // 复述:对了几次 / 共几次
  intervene: number;                   // 带教人插手次数
  selfOk: number; takeover: number;    // 客户面前:自己处理好的 / 需要带教人接手的
  scenario: number | null;             // 情境题得分 0 – 3;没打分 = null
  card: string;                        // REQ-082:抽的是哪张卡(卡片 id);080 里是空的
  cardTitle?: string;                  // REQ-082:打分时那张卡的「情况」(留一份,卡片以后改了 / 停用了,这里还看得到)
  draft?: boolean;                     // REQ-082:只有情境题得分、别的还没填(抽题打分时这一周还没保存过记录)
  next: string;                        // 下周只改一件事
  by: string; at: number;
}
export interface CoachTally { ok: number; bad: number; intervene: number }
export const EMPTY_TALLY: CoachTally = { ok: 0, bad: 0, intervene: 0 };
export const TALLY_FIELDS = ['ok', 'bad', 'intervene'] as const;
export type TallyField = (typeof TALLY_FIELDS)[number];

export type WeekInput = Pick<CoachWeek, 'week' | 'repOk' | 'repAll' | 'intervene' | 'selfOk' | 'takeover' | 'scenario' | 'next'>;
/* 存库前检查。thisWeek:今天所在的周(不能填将来的周;太久以前的也不让改) */
export function cleanWeek(x: Record<string, unknown>, thisWeek: string): { ok: true; rec: WeekInput } | { ok: false; error: string } {
  const week = String(x.week ?? '').trim();
  if (!isWeekKey(week)) return { ok: false, error: '「周」要是某个周一的日期(YYYY-MM-DD) / The week must be a Monday date (YYYY-MM-DD)' };
  if (week > thisWeek) return { ok: false, error: '不能填还没到的周 / A future week cannot be recorded' };
  if (week < addWeeks(thisWeek, -BACKFILL_WEEKS)) return { ok: false, error: `只能补填最近 ${BACKFILL_WEEKS} 周 / Only the last ${BACKFILL_WEEKS} weeks can be recorded` };
  const n = (k: string) => (x[k] === '' || x[k] == null ? 0 : int(x[k]));
  const rec = { week, repOk: n('repOk'), repAll: n('repAll'), intervene: n('intervene'), selfOk: n('selfOk'), takeover: n('takeover') };
  for (const k of ['repOk', 'repAll', 'intervene', 'selfOk', 'takeover'] as const) {
    if (!(rec[k] >= 0 && rec[k] <= COUNT_MAX)) return { ok: false, error: `次数要填 0 – ${COUNT_MAX} 的整数 / Counts must be whole numbers from 0 to ${COUNT_MAX}` };
  }
  if (rec.repOk > rec.repAll) return { ok: false, error: '复述「对了几次」不能比「共几次」多 / “Correct” cannot be more than the total number of briefing-backs' };
  let scenario: number | null = null;
  if (!(x.scenario === '' || x.scenario == null)) {
    scenario = int(x.scenario);
    if (!(scenario >= 0 && scenario <= 3)) return { ok: false, error: '情境题得分是 0 – 3 / The scenario score is 0 to 3' };
  }
  const next = String(x.next ?? '').replace(/\s+/g, ' ').trim();
  if (next.length > NEXT_MAX) return { ok: false, error: `「下周只改一件事」最多 ${NEXT_MAX} 字 / “One thing to change next week” is limited to ${NEXT_MAX} characters` };
  return { ok: true, rec: { ...rec, scenario, next } };
}

/* 本周记录表单的默认值:已经存过的 + 随手记的计数(保存后计数清零,所以不会重复加) */
export function formDefaults(saved: CoachWeek | null | undefined, tally: CoachTally) {
  return {
    repOk: (saved?.repOk || 0) + tally.ok,
    repAll: (saved?.repAll || 0) + tally.ok + tally.bad,
    intervene: (saved?.intervene || 0) + tally.intervene,
    selfOk: saved?.selfOk || 0, takeover: saved?.takeover || 0,
    scenario: saved?.scenario ?? null, next: saved?.next || '',
  };
}

/* ── 4 条线 ── */
export const LINES = ['repeat', 'intervene', 'self', 'scenario'] as const;
export type LineKey = (typeof LINES)[number];
export const LINE_LABEL: Record<LineKey, [string, string]> = {
  repeat: ['复述准确率', 'Briefing-back accuracy'],
  intervene: ['带教人插手次数', 'Times the mentor stepped in'],
  self: ['客户面前自己处理', 'Handled alone in front of the client'],
  scenario: ['情境题得分', 'Scenario score'],
};
export const LINE_UNIT: Record<LineKey, string> = { repeat: '%', intervene: '', self: '%', scenario: '' };
export const lowIsGood = (k: LineKey) => k === 'intervene';
export const lineMax = (k: LineKey) => (k === 'repeat' || k === 'self' ? 100 : k === 'scenario' ? 3 : 0);   // 0 = 按数据定
export const targetOf = (r: CoachRules, k: LineKey) => (k === 'repeat' ? r.repeatPct : k === 'intervene' ? r.interveneMax : k === 'self' ? r.selfPct : r.scenarioMin);
/* 这一周这条线的值;没有数据(分母 0 / 没打分)= null */
export function valueOf(w: CoachWeek, k: LineKey): number | null {
  if (k === 'repeat') return w.repAll > 0 ? (w.repOk / w.repAll) * 100 : null;
  if (k === 'intervene') return w.draft ? null : w.intervene;   // 只有情境题得分的周:插手次数还没填,不当成 0
  if (k === 'self') return w.selfOk + w.takeover > 0 ? (w.selfOk / (w.selfOk + w.takeover)) * 100 : null;
  return w.scenario;
}
export const meets = (v: number, k: LineKey, r: CoachRules) => (lowIsGood(k) ? v <= targetOf(r, k) : v >= targetOf(r, k));
const asc = (ws: CoachWeek[]) => [...ws].sort((a, b) => a.week.localeCompare(b.week));

/* 趋势图的点:到 until 那一周为止最近 n 周,每周一格;没有记录 / 没有数据的周 v = null(不画点)。
   前面没有记录的周去掉(至少留 4 格) */
export interface TrendPoint { week: string; v: number | null }
export function series(weeks: CoachWeek[], k: LineKey, until: string, n = TREND_WEEKS): TrendPoint[] {
  const by = new Map(weeks.map((w) => [w.week, w]));
  let pts: TrendPoint[] = [];
  for (let i = n - 1; i >= 0; i--) { const wk = addWeeks(until, -i); const rec = by.get(wk); pts.push({ week: wk, v: rec ? valueOf(rec, k) : null }); }
  const first = pts.findIndex((p) => by.has(p.week));
  const keep = Math.max(0, pts.length - 4);
  if (first !== 0) pts = pts.slice(first < 0 ? keep : Math.min(first, keep));   // 一条记录都没有:只留最近 4 格
  return pts;
}

/* ── 能不能放手 ──
   一周记录的结论:fail = 有数据的项里有一项没达标;pass = 三项都有数据而且都达标;
   skip = 没有不达标的,但有的项没数据(没有复述 / 情境题没打分)—— 不算达标,也不打断连续。 */
export type Verdict = 'pass' | 'fail' | 'skip';
export const READY_LINES: LineKey[] = ['repeat', 'intervene', 'scenario'];
export function verdict(w: CoachWeek, r: CoachRules): Verdict {
  let missing = false;
  for (const k of READY_LINES) {
    const v = valueOf(w, k);
    if (v == null) { missing = true; continue; }
    if (!meets(v, k, r)) return 'fail';
  }
  return missing ? 'skip' : 'pass';
}
/* state:ready 最近 N 条能判断的周都达标;short 能判断的周不足 N 条;notyet 还没到。
   from / fromAt:这一段连续达标里,第一次凑满 N 周的那一周和那次保存的时间(「可以放手」的提醒按它记「知道了」) */
export interface Ready { state: 'ready' | 'notyet' | 'short'; judged: number; run: number; need: number; from: string; fromAt: number }
export function readiness(weeks: CoachWeek[], r: CoachRules): Ready {
  let judged = 0, run = 0, from = '', fromAt = 0;
  for (const w of asc(weeks)) {
    const v = verdict(w, r);
    if (v === 'skip') continue;
    judged++;
    if (v === 'fail') { run = 0; from = ''; fromAt = 0; continue; }
    run++;
    if (run === r.streak) { from = w.week; fromAt = w.at; }
  }
  const state = run >= r.streak ? 'ready' : judged < r.streak ? 'short' : 'notyet';
  return { state, judged, run, need: r.streak, from: state === 'ready' ? from : '', fromAt: state === 'ready' ? fromAt : 0 };
}

/* ── 没进步:某条线最近 N 个有数据的点,后一个都没比前一个好,而且都没到目标 ── */
export interface Stall { line: LineKey; ref: string; values: number[] }
export function stalls(weeks: CoachWeek[], r: CoachRules): Stall[] {
  const out: Stall[] = [];
  const sorted = asc(weeks);
  for (const k of LINES) {
    const pts = sorted.map((w) => ({ week: w.week, v: valueOf(w, k) })).filter((p): p is { week: string; v: number } => p.v != null).slice(-r.stall);
    if (pts.length < r.stall) continue;
    if (pts.some((p) => meets(p.v, k, r))) continue;                      // 到过目标的线不提醒
    const better = (a: number, b: number) => (lowIsGood(k) ? b < a : b > a);
    if (pts.some((p, i) => i > 0 && better(pts[i - 1].v, p.v))) continue;  // 有一周变好了
    out.push({ line: k, ref: pts[pts.length - 1].week, values: pts.map((p) => p.v) });
  }
  return out;
}
/* 「复述准确率」连续 3 周没有上升 / 「插手次数」连续 3 周没有下降 */
export const stallText = (s: Stall, n: number, lang: 'zh' | 'en') => (lang === 'zh'
  ? `「${LINE_LABEL[s.line][0]}」连续 ${n} 周没有${lowIsGood(s.line) ? '下降' : '上升'}`
  : `“${LINE_LABEL[s.line][1]}” has not ${lowIsGood(s.line) ? 'come down' : 'gone up'} for ${n} weeks`);

/* 上周(或更早最近一次)定的「下周只改一件事」—— 这周先看这件事 */
export function focusOf(weeks: CoachWeek[], thisWeek: string): { week: string; text: string } | null {
  const w = asc(weeks).filter((x) => x.week < thisWeek && x.next).pop();
  return w ? { week: w.week, text: w.next } : null;
}
/* 某个月里定的「下周只改一件事」(REQ-070 每月一对一的参考):按记录那一周的周一算月份 */
export const nextsOfMonth = (weeks: CoachWeek[], month: string) => asc(weeks).filter((w) => w.next && w.week.slice(0, 7) === month).map((w) => ({ week: w.week, text: w.next }));

/* ── 谁能看、谁能改 ──
   看:PD / BD、这个人的带教人(能力矩阵里的「带教人」)、本人。改:PD / BD、带教人;本人只读。 */
export interface CoachMe { name: string; admin: boolean }
export const canSeeCoach = (me: CoachMe, target: { name: string; mentor: string }) => me.admin || target.name === me.name || (!!target.mentor && target.mentor === me.name);
export const canWriteCoach = (me: CoachMe, target: { name: string; mentor: string }) => target.name !== me.name && (me.admin || (!!target.mentor && target.mentor === me.name));

export const WEEKDAY: [string, string][] = [['周日', 'Sunday'], ['周一', 'Monday'], ['周二', 'Tuesday'], ['周三', 'Wednesday'], ['周四', 'Thursday'], ['周五', 'Friday'], ['周六', 'Saturday']];
/* 「连续 3 周:复述 ≥ 90%、插手 ≤ 1 次、情境题 ≥ 2 分」 */
export const readyRuleText = (r: CoachRules, lang: 'zh' | 'en') => (lang === 'zh'
  ? `连续 ${r.streak} 周：复述 ≥ ${r.repeatPct}%、插手 ≤ ${r.interveneMax} 次、情境题 ≥ ${r.scenarioMin} 分`
  : `${r.streak} weeks in a row: briefing-back ≥ ${r.repeatPct}%, stepped in ≤ ${r.interveneMax}, scenario ≥ ${r.scenarioMin}`);
