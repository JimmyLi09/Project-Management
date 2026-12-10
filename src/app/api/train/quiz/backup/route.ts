import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { TrainError } from '@/server/trainErr';
import { listBackups, restoreBackup } from '@/server/train084';

/* REQ-084 题库的备份(每份题库最近一次被上传 / 恢复改动之前的版本)。只有 PD / BD(含 FW),其他人 403。
   GET          每份题库最近的一份备份(不带题目内容)
   POST { id }  恢复:把那份题库换回备份里的题;换之前现在的题也留一份 */
const fail = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: e instanceof TrainError ? e.status : 400 });

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try { return NextResponse.json({ backups: listBackups(user) }); } catch (e) { return fail(e); }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { id?: unknown };
  try { return NextResponse.json({ ...restoreBackup(user, body.id), backups: listBackups(user) }); } catch (e) { return fail(e); }
}
