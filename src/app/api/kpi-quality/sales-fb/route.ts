import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { KqError, salesOwnFb } from '@/server/kpi070';
import { identityOf } from '@/lib/permissions';

/* REQ-090:Sales 不再进 KPI 看板(/api/kpi-quality 对 Sales 403),季度反馈在「我的待办」里填。
   GET 只给 Sales:现在可以填的季度、在用的 PM、他自己填过的反馈。没有任何分数,也没有别人填的。其他角色 403。
   保存还是走 POST /api/kpi-quality { op: 'salesFb' }。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try { return NextResponse.json(salesOwnFb(getDb(), identityOf(user), Date.now())); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: e instanceof KqError ? e.status : 400 }); }
}
