import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { getSwitches, scopeOf, todos070 } from '@/server/kpi070';
import { identityOf } from '@/lib/permissions';

/* REQ-070「我的待办」:PM = 收尾的项目还没填自评;PD / BD = 还没填 JM 评分 / 深圳组长评分、有人晋级三条件都满足;
   Sales = 上个季度还没填反馈的 PM。每个人只拿到自己该做的。顺带回这个人能不能进 KPI 看板(侧栏用)。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const d = getDb(), me = identityOf(user);
  return NextResponse.json({ todos: todos070(d, me, Date.now()), scope: scopeOf(me, getSwitches(d)) });
}
