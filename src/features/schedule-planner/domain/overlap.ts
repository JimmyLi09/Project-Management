/* ===== REQ-066 · 阶段可以重合 =====
   原来的排期是「首尾相接」:阶段 i 的开始 = 上一阶段结束的第二天,只存分界点 boundaries。
   现在每个阶段有自己的开始和结束:
     结束 = 分界点 b[i + 1](和原来一样);
     开始 = starts[阶段 id](有的话),否则还是上一阶段结束的第二天。
   所以老数据(没有 starts)读出来和原来一模一样;下一阶段的开始日早于上一阶段的结束日 = 重合,
   晚于「结束的第二天」= 中间留了空档。

   仍然守住的两条(日历上的分界点、导出、交付日 = 最后一个分界点 都靠它):
     · 每个阶段至少 1 天(开始 ≤ 结束);
     · 结束日按阶段顺序一个比一个晚(后一个阶段不能比前一个阶段先结束),
       所以交付日期 = 最后一个阶段的结束日 = 所有阶段里最晚的结束日。
   所有改日期的操作都先换成「每个阶段一段起止」来算,再折回 boundaries + starts(packRanges),
   折不回去(违反上面两条)就报错,不落库。纯函数,日历、服务端、单元测试都用。 */
import {
  addDays, compareDates, deriveSchedules, inclusiveDays, setStageEnd, setStageStart,
  type EditError, type EditMode, type LocalDate, type StageDefinition, type StageSchedule,
} from './schedule'

export type Starts = Record<string, LocalDate>
export interface Range { s: LocalDate; e: LocalDate }

const ISO = /^\d{4}-\d{2}-\d{2}$/
const isIso = (x: unknown): x is LocalDate => typeof x === 'string' && ISO.test(x)
/* to 比 from 晚几天(早就是负数) */
export const dayDiff = (from: LocalDate, to: LocalDate) => inclusiveDays(from, to) - 1

/* 每个阶段现在的起止。阶段自己的开始日不合法(晚于结束日 / 早于阶段 01 的开始日 / 格式不对)就不认,按首尾相接算 */
export function effectiveSchedules(
  boundaries: readonly LocalDate[],
  stages: readonly StageDefinition[],
  starts?: Readonly<Record<string, string>> | null,
): StageSchedule[] {
  const base = deriveSchedules(boundaries, stages)
  if (!starts) return base
  return base.map((st) => {
    const own = starts[st.id]
    if (st.index === 0 || !isIso(own) || !st.start || !st.end) return st
    if (compareDates(own, st.end) > 0 || compareDates(own, boundaries[0]) < 0) return st
    return own === st.start ? st : { ...st, start: own, duration: inclusiveDays(own, st.end) }
  })
}

/* 排完整了没有(N 个阶段 N + 1 个分界点) */
export const isComplete = (boundaries: readonly unknown[], stages: readonly unknown[]) =>
  stages.length > 0 && boundaries.length === stages.length + 1

export function rangesOf(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts?: Readonly<Record<string, string>> | null,
): Range[] | null {
  if (!isComplete(boundaries, stages)) return null
  const out: Range[] = []
  for (const st of effectiveSchedules(boundaries, stages, starts)) {
    if (!st.start || !st.end) return null
    out.push({ s: st.start, e: st.end })
  }
  return out
}

export type PackError = 'startAfterEnd' | 'endOrder' | 'beforeFirst'
export type Packed = { boundaries: LocalDate[]; starts: Starts }
export type PackResult = Packed | { error: PackError; index: number }

/* 每个阶段一段起止 → boundaries + starts。开始日正好接着上一阶段的,不记(= 首尾相接) */
export function packRanges(ranges: readonly Range[], stages: readonly { id: string }[]): PackResult {
  const boundaries: LocalDate[] = []
  const starts: Starts = {}
  for (let i = 0; i < ranges.length; i += 1) {
    const r = ranges[i]
    if (compareDates(r.s, r.e) > 0) return { error: 'startAfterEnd', index: i }
    if (i === 0) { boundaries.push(r.s, r.e); continue }
    if (compareDates(r.s, ranges[0].s) < 0) return { error: 'beforeFirst', index: i }
    if (compareDates(r.e, ranges[i - 1].e) <= 0) return { error: 'endOrder', index: i }
    boundaries.push(r.e)
    if (r.s !== addDays(ranges[i - 1].e, 1)) starts[stages[i].id] = r.s
  }
  return { boundaries, starts }
}

/* 只留下还用得上的:阶段还在、合法、和「接着上一阶段」不一样 */
export function pruneStarts(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts?: Readonly<Record<string, string>> | null,
): Starts {
  const out: Starts = {}
  if (!starts) return out
  const base = deriveSchedules(boundaries, stages)
  const eff = effectiveSchedules(boundaries, stages, starts)
  eff.forEach((st, i) => { if (st.start && st.start !== base[i].start) out[st.id] = st.start })
  return out
}

/* 传进来的 starts 合不合法(日历上拖分界点之后用):有一个阶段的开始晚于结束就不行 */
export function startsValid(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts?: Readonly<Record<string, string>> | null,
): boolean {
  if (!starts) return true
  const base = deriveSchedules(boundaries, stages)
  return base.every((st) => {
    const own = starts[st.id]
    if (st.index === 0 || !isIso(own) || !st.end) return true
    return compareDates(own, st.end) <= 0 && compareDates(own, boundaries[0]) >= 0
  })
}

export interface Overlap { i: number; j: number; from: LocalDate; to: LocalDate; days: number }
/* 哪些阶段重合了(i < j),重合的那一段和天数(日历天,含头含尾) */
export function overlapsOf(scheds: readonly Pick<StageSchedule, 'start' | 'end'>[]): Overlap[] {
  const out: Overlap[] = []
  for (let i = 0; i < scheds.length; i += 1) {
    for (let j = i + 1; j < scheds.length; j += 1) {
      const a = scheds[i], b = scheds[j]
      if (!a.start || !a.end || !b.start || !b.end) continue
      const from = compareDates(a.start, b.start) >= 0 ? a.start : b.start
      const to = compareDates(a.end, b.end) <= 0 ? a.end : b.end
      if (compareDates(from, to) <= 0) out.push({ i, j, from, to, days: inclusiveDays(from, to) })
    }
  }
  return out
}
/* 阶段 i 和下一阶段重合几天(不重合 = 0) */
export const overlapWithNext = (scheds: readonly Pick<StageSchedule, 'start' | 'end'>[], i: number) =>
  overlapsOf(scheds).find((o) => o.i === i && o.j === i + 1)?.days ?? 0

export type OverlapError = EditError | PackError | 'frozen'
export type OverlapEdit = Packed | { error: OverlapError; index?: number }

const shift = (r: Range, n: number): Range => ({ s: addDays(r.s, n), e: addDays(r.e, n) })

/* 改某个阶段的开始日。
   阶段 01:mode 'shift' = 整份排期一起平移(已完成的阶段不动);'one' = 只改它的开始日。
   阶段 02 起:只改这一个阶段的开始日(可以早于上一阶段的结束日 = 重合),上一阶段的结束日不动。 */
export function setRangeStart(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts: Readonly<Record<string, string>> | null | undefined,
  i: number, date: LocalDate, mode: EditMode = 'shift', frozen?: ReadonlySet<number>,
): OverlapEdit {
  const ranges = rangesOf(boundaries, stages, starts)
  if (!ranges) {
    /* 还没排完:按原来首尾相接的规矩走 */
    const r = setStageStart(boundaries, i, date, mode)
    return 'error' in r ? r : { boundaries: r.boundaries, starts: pruneStarts(r.boundaries, stages, starts) }
  }
  if (i < 0 || i >= ranges.length) return { error: 'notReady' }
  const next = ranges.map((r) => ({ ...r }))
  if (i === 0 && mode === 'shift') {
    const delta = dayDiff(ranges[0].s, date)
    next.forEach((r, k) => { if (k === 0 || !frozen?.has(k)) next[k] = shift(r, delta) })
  } else {
    next[i].s = date
  }
  const packed = packRanges(next, stages)
  return packed
}

/* 改某个阶段的结束日。
   mode 'shift'(后面的阶段一起顺延 / 提前):后面每个阶段整段平移同样的天数,各自工期、重合都不变;已完成的阶段不动。
   mode 'one'(只改这一段):只动这一个结束日,后面的阶段都不动 —— 延长就和下一阶段多重合几天,交付日期不变
                           (改的是最后一个阶段时,交付日期跟着变)。 */
export function setRangeEnd(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts: Readonly<Record<string, string>> | null | undefined,
  i: number, date: LocalDate, mode: EditMode = 'shift', frozen?: ReadonlySet<number>,
): OverlapEdit {
  const ranges = rangesOf(boundaries, stages, starts)
  if (!ranges) {
    const r = setStageEnd(boundaries, i, date, mode)
    return 'error' in r ? r : { boundaries: r.boundaries, starts: pruneStarts(r.boundaries, stages, starts) }
  }
  if (i < 0 || i >= ranges.length) return { error: 'notReady' }
  if (compareDates(date, ranges[i].s) < 0) return { error: 'endBeforeStart', index: i }
  const delta = dayDiff(ranges[i].e, date)
  const next = ranges.map((r) => ({ ...r }))
  next[i].e = date
  if (mode === 'shift') for (let k = i + 1; k < next.length; k += 1) if (!frozen?.has(k)) next[k] = shift(next[k], delta)
  return packRanges(next, stages)
}

/* 某个阶段多做 days 天(REQ-066「调整日期」):cascade = 后面的阶段一起顺延;否则只延长这一段。
   这个阶段已经完成(frozen)就不能延 —— 已完成的阶段不被顺延。 */
export function extendStage(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts: Readonly<Record<string, string>> | null | undefined,
  i: number, days: number, cascade: boolean, frozen?: ReadonlySet<number>,
): OverlapEdit {
  const ranges = rangesOf(boundaries, stages, starts)
  if (!ranges || i < 0 || i >= ranges.length) return { error: 'notReady' }
  if (frozen?.has(i)) return { error: 'frozen', index: i }
  if (!Number.isInteger(days) || days < 0) return { error: 'endBeforeStart', index: i }
  return setRangeEnd(boundaries, stages, starts, i, addDays(ranges[i].e, days), cascade ? 'shift' : 'one', frozen)
}

/* 只延长这一段最多能延几天(不能晚于下一阶段的结束日前一天);最后一个阶段没有上限 = null */
export function maxExtendAlone(
  boundaries: readonly LocalDate[], stages: readonly StageDefinition[], starts: Readonly<Record<string, string>> | null | undefined, i: number,
): number | null {
  const ranges = rangesOf(boundaries, stages, starts)
  if (!ranges || i < 0 || i >= ranges.length - 1) return null
  return Math.max(0, dayDiff(ranges[i].e, ranges[i + 1].e) - 1)
}
