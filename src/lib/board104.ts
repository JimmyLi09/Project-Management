/* ===== REQ-104 · 主页分「项目看板」「待处理」两个页签;项目看板 = 数字卡 + 3 张图 =====
   全部现算,不加表、不加字段。这里只放算法(页面在 components/views/HomeBoard.tsx),这样单元测试能直接测。
   · 范围:能看全部项目的角色(PD / BD / Sales / 财务 / 只读)= 全部正式项目,不含已归档;PM / 成员 = 自己参与的。
     用的就是现有的 isMyProject + isArchivedFor —— 和「项目」页默认看到的是同一批,不另写一套。
   · 健康度:listHealth(REQ-089,和「项目」页、项目总表同一个)。
   · 阶段:只数有计划的阶段(和进度条 schedProgress 同一个口径),4 类加起来 = 全部阶段数;
     「逾期未完成」和「待处理」页签那张卡上的「计划已过、没标完成」是同一个算法(stageIssues 的 over):
     忽略过的不算;既受阻又过了计划日的算在「进行中(含受阻)」里(一个阶段只数一次);已完成的项目不算逾期。 */
import type { Project } from './types';
import { isMyProject, listHealth, parseISO, schedProgress, todayMid, type Health } from './project';
import { stageIssues } from './overdue075';
import { isArchivedFor, isFull, isScopedRole, type Identity } from './permissions';

export type HKey104 = Health | 'completed';
/* 卡片、图、图例、表格都按这个顺序(文档 2.3) */
export const H_ORDER_104: HKey104[] = ['completed', 'ok', 'risk', 'over'];

/* ---------- 两个页签 ---------- */
export type HomeTab104 = 'board' | 'todo';
/* 网址里的 s:todo = 待处理;没有或别的值 = 项目看板(原来的 ?v=overview 照常打开) */
export const homeTab104 = (sub?: string | null): HomeTab104 => (sub === 'todo' ? 'todo' : 'board');
export const homeSub104 = (tab: HomeTab104): string | undefined => (tab === 'todo' ? 'todo' : undefined);

/* ---------- 范围 ---------- */
export const scope104 = (projects: Project[], me: Identity): Project[] =>
  projects.filter((p) => !isArchivedFor(p, me) && isMyProject(p, me));
/* 范围那一行怎么写:all = 全部正式项目(不含已归档);mine = 某某参与的项目 */
export const scopeKind104 = (me: Identity): 'all' | 'mine' => (isScopedRole(me) ? 'mine' : 'all');
/* 「负责 PM」筛选只有 PD / BD(含 FW)有 */
export const canFilterPm104 = (me: Identity) => isFull(me);

/* ---------- 筛选 ---------- */
export interface Filter104 { pm?: string; svc?: string }
/* 和「项目」页的两个筛选同一个判断:负责人里有这个人;业务里有这一个 */
export const filter104 = (list: Project[], f: Filter104): Project[] =>
  list.filter((p) => (!f.pm || (p.owners || []).includes(f.pm)) && (!f.svc || (p.services || []).includes(f.svc)));
export const hasFilter104 = (f: Filter104) => !!(f.pm || f.svc);
/* 下拉里的选项:范围内的项目上出现过的(gone = 已删除的账号,不出现在名单里) */
export function filterOptions104(list: Project[], gone?: ReadonlySet<string>): { pms: string[]; svcs: string[] } {
  const pms = new Set<string>(), svcs = new Set<string>();
  list.forEach((p) => { (p.owners || []).forEach((n) => { if (n && !(gone && gone.has(n))) pms.add(n); }); (p.services || []).forEach((k) => svcs.add(k)); });
  return { pms: [...pms].sort((a, b) => a.localeCompare(b)), svcs: [...svcs] };
}

/* ---------- 数 ---------- */
/* 占比:一位小数(33.3);分母是 0 → 0 */
export const pct104 = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export interface Row104 {
  p: Project;
  h: HKey104;
  pct: number;            // 和「总览看板」同一个:schedProgress(p).pct
  done: number;
  total: number;
  days: number | null;    // 离交付还有几天(负数 = 已过几天);没填交付日期 → null
}
export function row104(p: Project, now?: Date): Row104 {
  const sp = schedProgress(p);
  const d = parseISO(p.delivery || '');
  const t0 = now ? new Date(now.getFullYear(), now.getMonth(), now.getDate()) : todayMid();
  return { p, h: listHealth(p), pct: sp.pct, done: sp.done, total: sp.total, days: d ? Math.round((d.getTime() - t0.getTime()) / 86400000) : null };
}

export interface Stages104 { done: number; wip: number; todo: number; over: number; total: number }
export const STAGE_ORDER_104: (keyof Omit<Stages104, 'total'>)[] = ['done', 'wip', 'todo', 'over'];
export function stages104(list: Project[]): Stages104 {
  const s: Stages104 = { done: 0, wip: 0, todo: 0, over: 0, total: 0 };
  list.forEach((p) => {
    const over = listHealth(p) === 'completed' ? new Set<string>()
      : new Set(stageIssues(p).filter((x) => x.kind === 'over').map((x) => `${x.pi}:${x.idx}`));
    p.packages.forEach((pk, pi) => pk.schedule.forEach((r, i) => {
      if (!(r.weeks > 0 || r.s || r.e)) return;            // 没排计划的阶段不数(pkgProgress 同一个条件)
      s.total++;
      if (r.status === 'done') s.done++;
      else if (over.has(`${pi}:${i}`)) s.over++;
      else if (r.status === 'wip' || r.status === 'block') s.wip++;
      else s.todo++;
    }));
  });
  return s;
}

export const TOP_N_104 = 8;
export interface Board104 {
  n: number;                               // 范围内(筛选后)的项目数
  active: number;                          // 不是「已完成」的
  cnt: Record<HKey104, number>;
  share: Record<HKey104, number>;          // 占 n 的百分比,一位小数
  stages: Stages104;
  overall: number;                         // 已完成的阶段 ÷ 全部阶段,一位小数
  rows: Row104[];                          // 全部项目(展开列表用),顺序见 listRows104
  top: Row104[];                           // 「项目进度」:进行中的,按交付日期由近到远的前 8 个
  more: number;                            // 进行中的还有几个没列出来
}
/* 交付日期由近到远:日期小的在前(已经过了交付日期的最前);没填交付日期的排最后;一样的按项目名 */
const byDelivery = (a: Row104, b: Row104) =>
  (a.days == null ? (b.days == null ? 0 : 1) : b.days == null ? -1 : a.days - b.days) || a.p.name.localeCompare(b.p.name);

export function board104(list: Project[], now?: Date): Board104 {
  const rows = list.map((p) => row104(p, now));
  const cnt: Record<HKey104, number> = { completed: 0, ok: 0, risk: 0, over: 0 };
  rows.forEach((r) => { cnt[r.h]++; });
  const n = rows.length;
  const share = { completed: pct104(cnt.completed, n), ok: pct104(cnt.ok, n), risk: pct104(cnt.risk, n), over: pct104(cnt.over, n) };
  const stages = stages104(list);
  const act = rows.filter((r) => r.h !== 'completed').sort(byDelivery);
  return {
    n, active: n - cnt.completed, cnt, share, stages, overall: pct104(stages.done, stages.total),
    rows, top: act.slice(0, TOP_N_104), more: Math.max(0, act.length - TOP_N_104),
  };
}

/* 点卡片展开的列表:all = 全部;否则这一类。先看要处理的(逾期 → 预警 → 正常 → 已完成),同一类按交付日期由近到远 */
export type Pick104 = 'all' | HKey104;
const PICK_ORDER: Record<HKey104, number> = { over: 0, risk: 1, ok: 2, completed: 3 };
export const listRows104 = (b: Board104, pick: Pick104): Row104[] =>
  b.rows.filter((r) => pick === 'all' || r.h === pick).sort((x, y) => PICK_ORDER[x.h] - PICK_ORDER[y.h] || byDelivery(x, y));

/* 离交付:中英两套。已完成的不写天数 */
export function daysText104(r: Row104, lang: 'zh' | 'en'): string {
  if (r.h === 'completed' || r.days == null) return '—';
  if (r.days < 0) return lang === 'zh' ? `已过 ${-r.days} 天` : `${-r.days} d past`;
  if (r.days === 0) return lang === 'zh' ? '今天' : 'today';
  return lang === 'zh' ? `${r.days} 天` : `${r.days} d`;
}

/* 条形分布里一段上写不写百分比:太窄就不写(图例和提示里有) */
export const SEG_LABEL_MIN_104 = 12;
export const segLabel104 = (share: number) => (share >= SEG_LABEL_MIN_104 ? `${Math.round(share)}%` : '');
