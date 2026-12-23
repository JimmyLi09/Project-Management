import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { ProfileError, profileFor } from '@/server/profile096';

/* REQ-096 成长档案:一个人的一页里 /api/train 没有的那几块(基本信息、晋级路线和晋级条件、能力矩阵那一行、KPI、团队培训)。只读。
   GET ?user=<名字>(不传 = 我能打开的第一个人:自己,或者名单里的第一个人)
   PD / BD:培训名单里的任何人;带教人:自己和自己带的人;名单里的其他人:只有自己;别的 403。
   KPI 那一块:PD / BD 都有;本人(PM)和带教人要「PM 看自己的」开关开着,关着时不下发(kpi = null)。 */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    return NextResponse.json(profileFor(getDb(), user, req.nextUrl.searchParams.get('user') || undefined, Date.now()));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof ProfileError ? e.status : 400 });
  }
}
