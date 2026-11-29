import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { DEFAULT_MEETING_RULES, validateMeetingRules } from '@/lib/meetings';
import { getMeetingRules, saveMeetingRules, since064 } from '@/server/meetingRules';
import { appendAdminLog } from '@/server/db';

/* REQ-064 交接会议的规则。
   GET  — 所有登录用户(项目页要按模板显示会议卡片、判断阶段能不能开始)。
   POST — 仅 PD / BD:会议模板、可选会议库、各业务卡在第几个阶段、哪些业务一起开、简单项目是否合并 M1 + M2、提醒天数。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ rules: getMeetingRules(), builtin: DEFAULT_MEETING_RULES, since: since064() });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可修改会议规则 / Only PD / BD can change the meeting rules' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { rules?: unknown } | null;
  const v = validateMeetingRules(body?.rules);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  saveMeetingRules(v.rules);
  try { appendAdminLog(user.name, 'meet.rules'); } catch { /* 日志写不进不影响保存 */ }
  return NextResponse.json({ ok: true, rules: v.rules });
}
