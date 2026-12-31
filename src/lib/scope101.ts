/* ===== REQ-101 · PM 账号只看自己和自己带的人;培训的管理内容只有 PD / BD(含 FW)=====
   纯计算,页面、服务端、单元测试用同一份。**不按人名判断**:只看角色(PD / BD)和「名下有没有带教对象」。

   收掉的 4 样(不是 PD / BD 的人):情境卡库、模块库、评估与补训、团队培训规划(含「提要求」)。
   带教人留下的入口叫「我带的人」:待我评估、每周带教、入职定级 —— 都只有自己带的人。 */
import type { MMod } from './mods091';
import type { TModule } from './train068cfg';

export const isPdBd = (role: string) => role === 'director' || role === 'bd';

/* 「培训」里的子页签 */
export type TrainTab = 'mine' | 'review' | 'fix' | 'place' | 'coach' | 'cards' | 'matrix' | 'paths' | 'mods' | 'legacy';
export const TRAIN_TABS: TrainTab[] = ['mine', 'review', 'fix', 'place', 'coach', 'cards', 'matrix', 'paths', 'mods', 'legacy'];
/* REQ-091:「6 个月课程」页签没有了,旧书签(s=courses)落到「模块库」 */
export const OLD_TRAIN_TAB: Record<string, TrainTab> = { courses: 'mods' };
/* 带教人的「我带的人」里的三个(顺序照文档) */
export const MENTOR_TABS: TrainTab[] = ['review', 'coach', 'place'];
/* 这次收掉的三个子页签:不是 PD / BD 的人直接打网址 = 没有权限 */
export const CLOSED_TABS: TrainTab[] = ['cards', 'mods', 'fix'];

/* 网址里的 s=coach:Alice → coach */
export const trainTabOf = (sub: string | undefined): string => {
  const k = String(sub || '').split(':')[0];
  return OLD_TRAIN_TAB[k] || k;
};

/* 这个账号在「培训」里有哪几个子页签(顺序就是页面上的顺序)。
   full    PD / BD(含 FW):和原来完全一样
   mentor  名下有带教对象
   profile 有成长档案(有的话没有「我的培训」:那些内容在成长档案里)
   legacy  有 REQ-036 指派给他的旧培训路径(没有成长档案的账号才用得到) */
export function trainTabs(o: { full: boolean; mentor: boolean; profile: boolean; legacy: boolean }): TrainTab[] {
  if (o.full) return [...(o.profile ? [] : ['mine' as const]), 'review', 'fix', 'place', 'coach', 'cards', 'matrix', 'paths', 'mods', 'legacy'];
  return [...(!o.profile && o.legacy ? ['mine' as const] : []), ...(o.mentor ? MENTOR_TABS : [])];
}

/* ── 模块库:不是 PD / BD 的人只拿「编号 + 名称」 ──
   keep  自己 / 自己带的人要修(或修过)、排进了个人计划的模块:给全的(任务说明、教材、过关标准照常打开)
   out   路径上「这一关建议同时修」列出来的模块:多留一个「产出」(REQ-094 那一行原来就显示)
   其余的只有编号、名称、停用没有 —— 排个人计划、选补训模块时的下拉用 */
export function modsFor(mods: MMod[], keep: Set<string>, out: Set<string> = new Set()): MMod[] {
  return mods.map((m) => (keep.has(m.id) ? m : {
    id: m.id, zh: m.zh, en: m.en,
    outZh: out.has(m.id) ? m.outZh : '', outEn: out.has(m.id) ? m.outEn : '',
    passZh: '', passEn: '', noteZh: '', noteEn: '', docs: [], task: '',
    ...(m.off ? { off: true } : {}),
  }));
}
/* 实操任务(m1 / m2 / m3)的说明和评分要点:只留 keep 里的模块带的那几个 */
export function tasksFor(tasks: TModule[], mods: MMod[], keep: Set<string>): TModule[] {
  const ids = new Set(mods.filter((m) => keep.has(m.id) && m.task).map((m) => m.task));
  return tasks.filter((x) => ids.has(x.id));
}

/* ── 团队培训规划:负责人只能是 PD / BD 的账号 ──
   升级时:某一块的负责人不是 PD / BD → 改成「角色是总监 PD 的账号」(只有一个时);有多个或没有 → 留空。
   users = 所有账号(含停用、删除的);总监只数没停用、没删除的。负责人本来就空着的不动。 */
export interface OwnerUser { name: string; role: string; disabled?: boolean; deleted?: boolean }
export interface OwnerChange { block: string; from: string; to: string }
export function fixOwners<T extends Record<string, string>>(owners: T, users: OwnerUser[]): { owners: T; changes: OwnerChange[] } {
  const directors = users.filter((u) => u.role === 'director' && !u.disabled && !u.deleted).map((u) => u.name);
  const to = directors.length === 1 ? directors[0] : '';
  const next = { ...owners };
  const changes: OwnerChange[] = [];
  for (const [block, from] of Object.entries(owners)) {
    if (!from) continue;
    const u = users.find((x) => x.name === from);
    if (u && isPdBd(u.role)) continue;
    (next as Record<string, string>)[block] = to;
    changes.push({ block, from, to });
  }
  return { owners: next, changes };
}
/* 回退:升级时改过的那一块,现在还是升级写的值 → 改回原值;PD / BD 后来又改过的不动(列出来) */
export function restoreOwners<T extends Record<string, string>>(owners: T, changes: OwnerChange[]): { owners: T; restored: OwnerChange[]; kept: (OwnerChange & { now: string })[] } {
  const next = { ...owners };
  const restored: OwnerChange[] = [];
  const kept: (OwnerChange & { now: string })[] = [];
  for (const c of changes) {
    const now = owners[c.block] ?? '';
    if (now === c.to) { (next as Record<string, string>)[c.block] = c.from; restored.push(c); } else kept.push({ ...c, now });
  }
  return { owners: next, restored, kept };
}
