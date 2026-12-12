/* ===== REQ-088 · 已经删除的账号,不再出现在选人、按人筛选、按人汇总的地方 =====
   项目里记人都是记名字。删除用户时,已归档的项目不转交(整个是历史),做完的排期行、确认过的清单项也保留原名,
   所以「把项目数据里出现过的名字收集起来」的地方,被删的人还会冒出来。

   规则(文档 §2.1):
     · 选人 / 按人筛选:只列没有被删除的账号 —— liveOnly;
     · 按人分组汇总:已删除的人不单独成行,他们的数并进一行「已删除的账号」,合计和改之前一样 —— foldGone;
     · 历史不改:老项目的负责人、日志里的名字照旧,显示时标「(已删除)」(useWho,REQ-051);
     · 只是停用(没删除)的账号不在范围里,各处保持原样。 */

import type { Project, User } from './types';
import { projStage } from './project';
import { UNASSIGNED_PM } from './focus';

/* 合并行的内部 key —— 以 \u0000 开头,不会和人名撞;渲染时再换成译文 */
export const GONE = '\u0000gone';
export const isGoneKey = (k: string | null | undefined) => k === GONE;
export const GONE_LABEL: [string, string] = ['已删除的账号', 'Deleted accounts'];
export const goneLabel = (lang: 'zh' | 'en') => GONE_LABEL[lang === 'zh' ? 0 : 1];

type Names = ReadonlySet<string>;
const NONE: Names = new Set<string>();

/* 已删除的名字。同名还有一个在用的账号时不算(新建用户时已经拦了重名,这里再保一层,和 useWho 一样) */
export function goneNames(all: Pick<User, 'name' | 'deletedAt'>[]): Set<string> {
  const live = new Set(all.filter((u) => !u.deletedAt).map((u) => u.name));
  return new Set(all.filter((u) => u.deletedAt && !live.has(u.name)).map((u) => u.name));
}

/* 选人 / 按人筛选:去掉已删除的(顺序不变) */
export const liveOnly = (names: Iterable<string>, gone: Names = NONE): string[] => [...names].filter((n) => !gone.has(n));

/* 按人汇总:已删除的名字都换成同一个 key */
export const foldGone = (name: string, gone: Names = NONE): string => (gone.has(name) ? GONE : name);

/* 按 key 分组(保持第一次出现的顺序);已删除的并成一组 */
export function groupFolded<T>(items: T[], nameOf: (x: T) => string, gone: Names = NONE): [string, T[]][] {
  const m = new Map<string, T[]>();
  items.forEach((x) => { const k = foldGone(nameOf(x), gone); const cur = m.get(k); if (cur) cur.push(x); else m.set(k, [x]); });
  return [...m.entries()];
}

/* ---------- 统计报表「按负责人」 ----------
   每个负责人一行:项目数、进行中、积分(一个项目有两个负责人就各算一次 —— 和原来一样)。
   已删除的人并成一行,所以每一列的合计和改之前一样;这一行点开看的是这几个人名下的项目(ids)。 */
export interface PmStat { key: string; count: number; active: number; pts: number; ids: string[]; activeIds: string[] }
export function pmStats(live: Project[], ptsOf: (p: Project) => number, gone: Names = NONE): PmStat[] {
  const m = new Map<string, PmStat>();
  live.forEach((p) => {
    const pts = ptsOf(p);
    const st = projStage(p);
    const active = st !== 'invoice' && st !== 'complete';
    const owners = p.owners && p.owners.length ? p.owners : [UNASSIGNED_PM];
    owners.forEach((n) => {
      const k = foldGone(n, gone);
      const r = m.get(k) || { key: k, count: 0, active: 0, pts: 0, ids: [], activeIds: [] };
      m.set(k, r);
      r.count++; r.pts += pts;
      if (!r.ids.includes(p.id)) r.ids.push(p.id);
      if (active) { r.active++; if (!r.activeIds.includes(p.id)) r.activeIds.push(p.id); }
    });
  });
  /* 积分高的在前;「已删除的账号」那一行固定放最后 */
  return [...m.values()].sort((a, b) => Number(isGoneKey(a.key)) - Number(isGoneKey(b.key)) || b.pts - a.pts);
}
