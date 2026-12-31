/* ===== 项目动态(p.log)里「这次动作新加了哪几条」 =====
   项目文档里的 p.log 最多留 200 条(最新的在前,多了从尾巴截掉);每一条另外还要写进永久的 audit_log(不截)。
   原来的做法是比动作前后的长度:多了几条就取最前面几条。满 200 条以后长度不再变,差永远是 0 ——
   audit_log 从此一条都不记(差几条就满时一次加好几条,也会少记)。

   这里不看长度,看条目本身:动作之前把已有的条目记下来(markLog),动作之后不在里面的就是这次新加的(newLogEntries)。
   · 满不满 200 条都一样;新的一条插在中间(不是最前面)也认得出来;
   · 结果的顺序和 p.log 一样(最新的在前)—— 和原来 slice(0, n) 出来的一样,写进 audit_log 的顺序不变;
   · 保险:要是哪个动作把动态里的条目重建了(对象都不是原来那个),不会把 200 条旧的都当成新的写进去 ——
     这时改按内容(时间、谁、哪一种、文字)比,只留内容没见过的。 */
export const LOG_CAP = 200;

type Entry = { at?: number; by?: string; text?: string; k?: string };
const sig = (e: Entry) => `${e.at ?? ''}\u0001${e.by ?? ''}\u0001${e.k ?? ''}\u0001${e.text ?? ''}`;

export interface LogMark<T extends object = object> { refs: Set<T>; sigs: Map<string, number> }

/* 动作之前调:记下现在动态里有哪些条目 */
export function markLog<T extends object>(log: readonly T[] | null | undefined): LogMark<T> {
  const refs = new Set<T>(log || []);
  const sigs = new Map<string, number>();
  for (const e of refs) { const s = sig(e as Entry); sigs.set(s, (sigs.get(s) || 0) + 1); }
  return { refs, sigs };
}

/* 动作之后调:这次新加的条目(顺序同 p.log,最新的在前) */
export function newLogEntries<T extends object>(log: readonly T[] | null | undefined, mark: LogMark<T>): T[] {
  const cur = log || [];
  const fresh = cur.filter((e) => !mark.refs.has(e));
  /* 旧条目只会从尾巴被截掉,所以「原来有内容、现在一条原来的都不剩」只有两种可能:一次加了 200 条以上(不会发生),
     或者条目被重建了。按内容再比一遍:同样内容的旧条目有几条就抵掉几条 */
  if (mark.refs.size && fresh.length === cur.length) {
    const left = new Map(mark.sigs);
    return cur.filter((e) => {
      const s = sig(e as Entry), n = left.get(s) || 0;
      if (!n) return true;
      left.set(s, n - 1);
      return false;
    });
  }
  return fresh;
}
