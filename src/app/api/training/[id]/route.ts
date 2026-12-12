import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canDeleteKb, identityOf } from '@/lib/permissions';
import { LegacyError, onePath, pathForEditor, savePathAs } from '@/server/training';
import { deleteTrainingPath } from '@/server/db';

const fail = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: e instanceof LegacyError ? e.status : 400 });

/* GET — 取一条路径的**全量**(含正确答案),给编辑器用。这是答案唯一的出口。
   REQ-083:只有 PD / BD(含 FW);Senior PM / PM Director 以前能取、能改题目,收回了。
   列表接口 /api/training 一律不带答案。 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { id } = await params;
  try { return NextResponse.json(pathForEditor(identityOf(user), id)); } catch (e) { return fail(e); }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  try { return NextResponse.json({ path: savePathAs(identityOf(user), id, body) }); } catch (e) { return fail(e); }
}

/* 删路径连着删所有人的进度与成绩,所以按知识库同一档收紧到 总监 / BD */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canDeleteKb(identityOf(user))) return NextResponse.json({ error: '只有 PD / BD 可以删除培训路径 / Only PD / BD can delete training paths' }, { status: 403 });
  const { id } = await params;
  if (!onePath(id)) return NextResponse.json({ error: '培训路径不存在' }, { status: 404 });
  deleteTrainingPath(id);
  return NextResponse.json({ ok: true });
}
