import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { ackPlan, planNote } from '@/server/plan092';

/* REQ-092「我的待办」里的站内提醒:我的个人计划定稿了 / 被改动了,我还没点「知道了」(不发邮件 / 微信)。
   GET:我的那一条(没有 = null);POST:点了「知道了」(只能点自己的)。建计划、排、定稿、挪都在 POST /api/train 里。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ note: planNote(getDb(), user.name) });
}

export async function POST() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const d = getDb();
  ackPlan(d, user.name, Date.now());
  return NextResponse.json({ note: planNote(d, user.name) });
}
