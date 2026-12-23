import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { KbError, linksOf } from '@/server/kb097';

/* REQ-097:一篇文档的「关联」—— 用在哪、相关情境卡、谁读过、现在是第几版。
   能看文档的人都能调;「谁读过」的名单按账号给:PD / BD = 要读这篇的所有人,带教人 = 自己带的人,其他人只有自己的状态。只读。 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { id } = await params;
  try {
    return NextResponse.json(linksOf(getDb(), user, id, Date.now()));
  } catch (e) {
    if (e instanceof KbError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
