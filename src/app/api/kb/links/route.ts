import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { KbError, listMeta, setMethodOrder } from '@/server/kb097';

/* REQ-097:知识库列表页要的那几样 —— 我读的是旧版的文档、我的「请重读」提醒、工作法文档的顺序;
   PD / BD 另有「培训要用但还没有文档的板块」(别人拿到的是空的)。
   POST { op: 'order', ids }:PD / BD 排工作法文档的顺序;别人 403。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(listMeta(getDb(), user, Date.now()));
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    const b = (await req.json().catch(() => ({}))) as { op?: unknown; ids?: unknown };
    if (b.op !== 'order') return NextResponse.json({ error: '不认识的操作 / Unknown operation' }, { status: 400 });
    setMethodOrder(getDb(), user, b.ids, Date.now());
    return NextResponse.json(listMeta(getDb(), user, Date.now()));
  } catch (e) {
    if (e instanceof KbError) return NextResponse.json({ error: e.message }, { status: e.status });
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
