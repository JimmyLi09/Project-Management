import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { alertsTp } from '@/server/teamTrain';

/* REQ-069 / REQ-071:总览「风险与受阻」里的「培训要求未回复 / 反馈未交」(PD / BD 看全部,负责人看自己那一块,其他人没有)
   和负责人「我的待办」里的 3 种(待回复的要求、要交的反馈、每季度第一周向 WB 讲进展和计划)。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(alertsTp(getDb(), user, Date.now()));
}
