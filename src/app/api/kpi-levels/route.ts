import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { getPositions, trainUsers } from '@/server/trainStore';
import { identityOf, isFull } from '@/lib/permissions';

/* REQ-063:KPI 看板的「级别」列 —— 每个人的 PM 级别(REQ-062 的 users.pm_level)。
   KPI 看板只有 PD / BD 能进(JM 1112 定:不对 PM 开放),这里同样只给 PD / BD。
   改级别走 POST /api/train { op: 'setPmLevel' }(也只有 PD / BD,别人 403)。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!isFull(identityOf(user))) return NextResponse.json({ error: '只有 PD / BD 能看 / PD / BD only' }, { status: 403 });
  const levels = Object.fromEntries(trainUsers(getDb()).filter((u) => !u.deleted).map((u) => [u.name, u.pmLevel]));
  /* REQ-085:职位清单(名字、下一级)—— 级别下拉、区间横条、区间说明表都按它来 */
  return NextResponse.json({ levels, positions: getPositions(getDb()).map((p) => ({ key: p.key, name: p.name, next: p.next, line: p.line })) });   // REQ-105:带上线(工程师线的人不列在 PM 的 KPI 里)
}
