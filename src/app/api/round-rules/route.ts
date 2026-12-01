import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { DEFAULT_ROUND_RULES, validateRoundRules } from '@/lib/revRounds';
import { getRoundRules, saveRoundRules } from '@/server/roundRules';
import { appendAdminLog } from '@/server/db';

/* REQ-065 修改记录的规则:每轮意见截止时间的默认值和可选值、意见来源、重点标注的选项。
   GET  — 所有登录用户(修改记录页要用)。
   POST — 仅 PD / BD。改了只影响以后新建的轮。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ rules: getRoundRules(), builtin: DEFAULT_ROUND_RULES });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可修改修改记录的规则 / Only PD / BD can change the revision rules' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { rules?: unknown } | null;
  const v = validateRoundRules(body?.rules);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  saveRoundRules(v.rules);
  try { appendAdminLog(user.name, 'round.rules'); } catch { /* 日志写不进不影响保存 */ }
  return NextResponse.json({ ok: true, rules: v.rules });
}
