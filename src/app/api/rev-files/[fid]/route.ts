import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canSeeProject, identityOf } from '@/lib/permissions';
import { getProject, saveProjectCAS } from '@/server/db';
import { applyAction, PermissionError, ValidationError } from '@/server/actions';
import { redactProject } from '@/lib/permRedact';
import { withCapGaps } from '@/server/assignGate';
import { inlineType } from '@/lib/kbPreview';
import { deleteRevFile, getRevFile } from '@/server/revFiles';

type Params = { params: Promise<{ fid: string }> };

/* REQ-065:修改记录附件的下载 / 删除。
   下载:能看这个项目的人都能下。PDF 和图片可以 ?inline=1 在浏览器里直接看(类型按扩展名的白名单定,其余一律下载)。
   删除:PD / BD 和上传的人(而且要能记修改),接口 403。 */
export async function GET(req: NextRequest, { params }: Params) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { fid } = await params;
  const f = getRevFile(fid);
  if (!f) return NextResponse.json({ error: '附件不存在 / File not found' }, { status: 404 });
  const p = getProject(f.project_id);
  if (!p || !canSeeProject(identityOf(user), p)) return NextResponse.json({ error: '非你管理 / 参与的项目' }, { status: 403 });
  const buf = Buffer.from(f.data, 'base64');
  const inl = req.nextUrl.searchParams.get('inline') === '1' ? inlineType(f.name) : null;
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': inl || 'application/octet-stream',
      'Content-Disposition': `${inl ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'Content-Length': String(buf.length),
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { fid } = await params;
  const f = getRevFile(fid);
  if (!f) return NextResponse.json({ error: '附件不存在 / File not found' }, { status: 404 });
  const p = getProject(f.project_id);
  if (!p || !canSeeProject(identityOf(user), p)) return NextResponse.json({ error: '非你管理 / 参与的项目' }, { status: 403 });
  const pkg = p.packages.findIndex((pk) => (pk.revisions || []).some((r) => r.id === f.rev_id));
  const expected = p.version || 0;
  try {
    applyAction(identityOf(user), p, { type: 'roundDetach', pkg, id: f.rev_id, src: f.src, fileId: fid }, { file: { id: fid, name: f.name, size: f.size, by: f.by, at: f.at } });
  } catch (e) {
    if (e instanceof PermissionError) return NextResponse.json({ error: e.message }, { status: 403 });
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  if (saveProjectCAS(p, expected) === null) return NextResponse.json({ error: '此项目刚被他人修改,请再试一次 / The project was just changed — try again', stale: true }, { status: 409 });
  deleteRevFile(fid);
  return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([p])[0]) });
}
