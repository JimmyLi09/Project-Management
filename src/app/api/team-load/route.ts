import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAssign, identityOf } from '@/lib/permissions';
import { getDb, getProject, listProjects } from '@/server/db';
import { gateOn, levelsOf, trainUsers } from '@/server/trainStore';
import { getTeamRules } from '@/server/teamRules';
import { loadOf, maxComplexFor } from '@/lib/team067';
import { projectBizs } from '@/lib/train';

/* REQ-067 指派负责 / 后备 PM 时旁边显示的 PM 负荷:级别、这个项目各业务的能力等级、在带的复杂项目、在带的项目总数、当后备的项目。
   只有 PD / BD(含 FW)能看(能力等级、负荷不给别的角色),其他 403。
   POST { pid?, svcs? } → { gate, rules, bizs, people: [...] }。pid 给了就不算这个项目本身。 */
export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAssign(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可查看 PM 负荷 / Only PD / BD can see PM workload' }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { pid?: string; svcs?: unknown };
  let svcs: string[] = Array.isArray(b.svcs) ? b.svcs.map(String).slice(0, 40) : [];
  const pid = b.pid ? String(b.pid) : undefined;
  if (pid) {
    const p = getProject(pid);
    if (!p) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    svcs = (p.packages || []).map((k) => k.svc);
  }
  const d = getDb();
  const rules = getTeamRules();
  const all = listProjects();
  const bizs = projectBizs(svcs);
  const people = trainUsers(d)
    .filter((u) => !u.deleted && !u.disabled && (u.role === 'pm' || u.role === 'director' || u.role === 'bd'))
    .map((u) => {
      const lv = levelsOf(d, u.name);
      return { name: u.name, role: u.role, pmLevel: u.pmLevel, levels: Object.fromEntries(bizs.map((x) => [x, lv[x] || 0])), ...loadOf(all, u.name, pid), max: maxComplexFor(rules, u.pmLevel) };
    });
  return NextResponse.json({ gate: gateOn(d), rules, bizs, people });
}
