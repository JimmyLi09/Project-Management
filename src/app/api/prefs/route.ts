import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { getPref103, isPref103, setPref103 } from '@/server/grid103';
import { currentUser } from '@/server/session';

/* REQ-103:个人设置(现在只有「信息清单表格多显示哪几栏」)。只读写自己账号的那一份,
   接口里没有「替谁存」这个参数;键是白名单。GET ?k=cl.cols;PUT { k, value } */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const k = req.nextUrl.searchParams.get('k') || '';
  if (!isPref103(k)) return NextResponse.json({ error: '没有这一项设置 / Unknown setting' }, { status: 400 });
  return NextResponse.json({ k, value: getPref103(getDb(), user.id, k) });
}

export async function PUT(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { k?: unknown; value?: unknown } | null;
  const k = String(body?.k || '');
  if (!isPref103(k)) return NextResponse.json({ error: '没有这一项设置 / Unknown setting' }, { status: 400 });
  return NextResponse.json({ k, value: setPref103(getDb(), user.id, k, body?.value, Date.now()) });
}
