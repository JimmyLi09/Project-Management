/* ===== REQ-067:指派负责 / 后备 PM 时服务端要的数据 =====
   谁是谁(角色、PM 级别、各业务能力等级)、派项目限制开没开、规则、在带几个项目。放进 applyAction 的 ctx.team。 */
import { getDb, listProjects } from './db';
import { gateOn, levelsOf, trainUser } from './trainStore';
import { getTeamRules } from './teamRules';
import { loadOf, type Person } from '@/lib/team067';
import type { TeamCtx } from './actions';

export function person(name: string): Person | null {
  if (!name) return null;
  const d = getDb();
  const u = trainUser(d, name);
  if (!u || u.deleted || u.disabled) return null;
  return { name, role: u.role, pmLevel: u.pmLevel, levels: levelsOf(d, name) };
}
export const teamCtx: TeamCtx = {
  person,
  gate: () => gateOn(getDb()),
  rules: () => getTeamRules(),
  load: (name, exceptPid) => loadOf(listProjects(), name, exceptPid),
};
