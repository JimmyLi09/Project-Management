import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { KqError, projectCards } from '@/server/kpi070';
import { identityOf } from '@/lib/permissions';

/* REQ-070 一个项目的结束评分卡(项目概览里那一块)。GET ?project=<id>
   PD / BD 看全部 3 种;负责 PM 只拿到自己的自评(JM 评分、深圳组长评分不给);其他人 403。填 / 改走 POST /api/kpi-quality { op: 'card' }。 */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    return NextResponse.json(projectCards(getDb(), identityOf(user), req.nextUrl.searchParams.get('project') || ''));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof KqError ? e.status : 400 });
  }
}
