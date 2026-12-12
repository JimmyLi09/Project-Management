/* ===== Team allocation / workload derived from live project data ===== */

import { projPoints, projStage } from './project';
import { round1, type PointRules } from './points';
import type { Project, User } from './types';
import { GONE } from './gone088';

export interface PersonLoad {
  name: string;
  role: string; // display role
  position: string; // job title from the account, if any
  isPM: boolean;
  activeProjects: Project[];
  openTasks: number;
  load: number; // 0-100+
  points: number; // B5: sum of active-project points assigned to this person
  pointCap: number; // B5: workload ceiling in points (0 = no limit set)
}

const isActive = (p: Project) => {
  if (p.archived) return false;
  const s = projStage(p);
  return s !== 'complete' && s !== 'invoice';
};

/* Load heuristic: each active project 20%, each open task 7%, capped at 100. */
/* REQ-088:传了 gone(已删除的名字)时,这些人不再各占一张卡。
   他们没转交掉的工作(仍是进行中项目的负责人、还有没完成的任务)并成一条 name = GONE 的,没有就不出;
   做完的排期行、已归档的项目是历史,不算。不传 gone 时和原来一模一样。 */
export function teamLoads(projects: Project[], users: User[], rulesFor?: (createdAt: number) => PointRules, gone?: ReadonlySet<string>): PersonLoad[] {
  const map = new Map<string, PersonLoad>();
  const isGone = (n: string) => !!gone && gone.has(n);
  const left: PersonLoad = { name: GONE, role: '', position: '', isPM: false, activeProjects: [], openTasks: 0, load: 0, points: 0, pointCap: 0 };
  const capByName = new Map<string, number>();
  users.forEach((u) => { if (u.pointCap) capByName.set(u.name, u.pointCap); });
  const ensure = (name: string, role: string, isPM: boolean) => {
    if (!map.has(name)) map.set(name, { name, role, position: '', isPM, activeProjects: [], openTasks: 0, load: 0, points: 0, pointCap: capByName.get(name) || 0 });
    return map.get(name)!;
  };

  users.forEach((u) => {
    if (u.role === 'pm') ensure(u.name, 'Project Manager', true).position = u.position || '';
    else if (u.role === 'member') ensure(u.name, 'Production', false).position = u.position || '';
  });

  projects.forEach((p) => {
    const active = isActive(p);
    (p.owners || []).forEach((n) => {
      if (isGone(n)) { if (active && !left.activeProjects.includes(p)) left.activeProjects.push(p); return; }
      const pl = ensure(n, 'Project Manager', true);
      if (active && !pl.activeProjects.includes(p)) pl.activeProjects.push(p);
    });
    p.packages.forEach((pk) => pk.schedule.forEach((r) => {
      if (!r.assignee) return;
      if (isGone(r.assignee)) {
        if (r.status !== 'done' && active) { left.openTasks++; if (!left.activeProjects.includes(p)) left.activeProjects.push(p); }
        return;
      }
      const pl = ensure(r.assignee, map.get(r.assignee)?.role || 'Production', map.get(r.assignee)?.isPM ?? false);
      if (active && !pl.activeProjects.includes(p)) pl.activeProjects.push(p);
      if (r.status !== 'done' && active) pl.openTasks++;
    }));
    if (active) {
      (p.owners || []).forEach((n) => {
        if (isGone(n)) return;
        p.packages.forEach((pk) => pk.schedule.forEach((r) => {
          if (r.status !== 'done' && !r.assignee) map.get(n)!.openTasks += 0; // unassigned tasks not counted per person
        }));
      });
    }
  });

  const out = [...map.values()];
  const hasLeft = left.activeProjects.length > 0 || left.openTasks > 0;
  if (hasLeft) out.push(left);
  out.forEach((pl) => {
    pl.load = Math.min(100, pl.activeProjects.length * 20 + pl.openTasks * 7);
    /* REQ-038: 传了积分规则就按规则算,没传保持老口径 */
    pl.points = round1(pl.activeProjects.reduce((a, p) => a + projPoints(p, rulesFor ? rulesFor(p.created) : undefined), 0));
  });
  const sorted = out.filter((x) => x !== left).sort((a, b) => (a.isPM === b.isPM ? b.load - a.load : a.isPM ? -1 : 1));
  return hasLeft ? [...sorted, left] : sorted;
}
