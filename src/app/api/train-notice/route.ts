import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { notices } from '@/server/train062';

/* REQ-100 管理案例题的提醒(只读、很小):等我打分的、等我填结果的、我自己被打完分还没看的。
   铃铛和总览用它 —— 不用为了几行提醒去拿 /api/train 那个大包。每个人只拿得到自己的;没有的就是三个空数组。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(notices(user));
}
