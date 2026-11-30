import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { DEFAULT_TEAM_RULES, validateTeamRules } from '@/lib/team067';
import { getTeamRules, saveTeamRules } from '@/server/teamRules';
import { appendAdminLog } from '@/server/db';

/* REQ-067 项目成员的规则:「复杂」的参考定义、每人同时最多带几个复杂项目(按 PM 级别)。
   复杂度、PM 负荷只有 PD / BD(含 FW)看得到,所以读和改都只给 PD / BD,其他角色 403。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可查看 / Only PD / BD' }, { status: 403 });
  return NextResponse.json({ rules: getTeamRules(), builtin: DEFAULT_TEAM_RULES });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可修改项目成员的规则 / Only PD / BD can change these rules' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { rules?: unknown } | null;
  const v = validateTeamRules(body?.rules);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  saveTeamRules(v.rules);
  try { appendAdminLog(user.name, 'team.rules'); } catch { /* 日志写不进不影响保存 */ }
  return NextResponse.json({ ok: true, rules: v.rules });
}
