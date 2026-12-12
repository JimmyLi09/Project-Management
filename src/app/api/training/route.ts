import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canEditTraining, identityOf } from '@/lib/permissions';
import { createPath, listFor } from '@/server/training';

/* REQ-036: 培训路径。
   GET  — 所有登录用户,题目一律**剥掉正确答案**(管理员也不例外,答案跟着列表进浏览器就等于泄题)。
          要改题的人从 GET /api/training/[id] 单独取全量。
          REQ-083:PD / BD(含 FW)拿全部路径和所有人的进度;其他人只拿指派给自己的路径和自己的进度
          (以前带教人还看得到自己带的人的进度、Senior PM / PM Director 能改题目,都收回了)。
   POST — 总监 / BD 建路径。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(listFor(identityOf(user)));
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canEditTraining(identityOf(user))) return NextResponse.json({ error: '只有 PD / BD 可以新建培训路径 / Only PD / BD can create training paths' }, { status: 403 });
  try {
    return NextResponse.json({ path: createPath(await req.json(), user.name) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 });
  }
}
