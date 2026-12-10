import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { getConfig } from '@/server/trainStore';

/* REQ-086:7 个以外加的培训业务的名字(登录了就能读,页面显示业务名用)。
   加、改名、停用、删除走 POST /api/train(op = bizAdd / bizRename / bizOff / bizDel,只有 PD / BD)。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ bizx: getConfig(getDb()).bizx });
}
