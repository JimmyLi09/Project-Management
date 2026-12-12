import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { bundle, canSeeMatrix, meOf } from '@/server/train062';

/* REQ-062 能力矩阵。REQ-083 起只有 PD / BD(含 FW);其他人一律 403(以前带教人看得到自己和带的人、PM 看得到自己那一行)。
   自己各业务的级别跟着 /api/train 的 myLevels 发,在「我的培训」里看。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canSeeMatrix(meOf(getDb(), user))) return NextResponse.json({ error: '只有 PD / BD 可以看能力矩阵 / Only PD / BD can see the competency matrix' }, { status: 403 });
  const b = bundle(user);
  return NextResponse.json({ matrix: b.matrix, log: b.log });
}
