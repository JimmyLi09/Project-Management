import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { ackFix, fixNotes } from '@/server/fix095';

/* REQ-095「我的待办」里的站内提醒:给我 / 给我带的人加了补训,我还没点「知道了」(不发邮件 / 微信)。
   GET:我的那几条;POST { id? }:点了「知道了」(只能点自己的;不带 id = 全部)。确认补训、打管理行为分都在 POST /api/train 里。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ notes: fixNotes(getDb(), user.name) });
}

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { id?: unknown };
  const id = Number.isInteger(b?.id) ? (b.id as number) : null;
  const d = getDb();
  ackFix(d, user.name, id, Date.now());
  return NextResponse.json({ notes: fixNotes(d, user.name) });
}
