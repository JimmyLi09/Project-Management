import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { extraTodos, markSeen } from '@/server/extra087';
import { localDay } from '@/lib/localDate';

/* REQ-087「我的待办」里的站内提醒:带教人 / PD / BD 新给我加了额外培训内容、我还没点「知道了」的(只通知一次,不发邮件 / 微信)。
   GET:我的;POST { ids }:这几条点了「知道了」(只能点自己的)。加、改、签核、打分在 POST /api/train 里。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ todos: extraTodos(getDb(), user.name, localDay()) });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = (Array.isArray(body.ids) ? body.ids : []).map((x) => Math.round(Number(x)));
  const d = getDb();
  markSeen(d, user.name, ids, Date.now());
  return NextResponse.json({ todos: extraTodos(d, user.name, localDay()) });
}
