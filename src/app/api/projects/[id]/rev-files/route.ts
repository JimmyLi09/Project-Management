import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canSeeProject, identityOf } from '@/lib/permissions';
import { appendAudit, getProject, saveProjectCAS } from '@/server/db';
import { applyAction, PermissionError, ValidationError } from '@/server/actions';
import { redactProject } from '@/lib/permRedact';
import { withCapGaps } from '@/server/assignGate';
import { newId } from '@/lib/project';
import { MAX_REV_FILE, deleteRevFile, insertRevFile } from '@/server/revFiles';

type Params = { params: Promise<{ id: string }> };

/* REQ-065:给修改记录某一轮、某个来源加附件(原件、标注图)。
   表单:file、pkg(服务包序号)、rev(这一轮的 id)、src(来源 id)。谁能加 = 谁能记修改(接口 403)。
   文件先存进 rev_files,再把文件信息挂到项目上(和别的改动一样走版本号;挂不上就把文件删掉)。 */
export async function POST(req: NextRequest, { params }: Params) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { id } = await params;
  const p = getProject(id);
  if (!p) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  if (!canSeeProject(identityOf(user), p)) return NextResponse.json({ error: '非你管理 / 参与的项目' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: '没有收到文件 / No file received' }, { status: 400 });
  if (file.size > MAX_REV_FILE) return NextResponse.json({ error: '附件超过 8MB / The file is over 8 MB' }, { status: 400 });
  if (!file.size) return NextResponse.json({ error: '文件是空的 / The file is empty' }, { status: 400 });
  const pkg = Number(form?.get('pkg'));
  const rev = String(form?.get('rev') || ''), src = String(form?.get('src') || '');
  const pk = p.packages[pkg];
  const fid = `rf${newId()}`;
  const now = Date.now();
  const name = (file.name || 'file').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 160);
  const meta = { id: fid, name, size: file.size, by: user.name, at: now };
  const expected = p.version || 0;
  const logLen = (p.log || []).length;
  try {
    applyAction(identityOf(user), p, { type: 'roundAttach', pkg, id: rev, src }, { file: meta });
  } catch (e) {
    if (e instanceof PermissionError) return NextResponse.json({ error: e.message }, { status: 403 });
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const buf = Buffer.from(await file.arrayBuffer());
  insertRevFile({ id: fid, project_id: id, pkg_id: pk?.id || '', rev_id: rev, src, name, mime: file.type || 'application/octet-stream', size: file.size, data: buf.toString('base64'), by: user.name, at: now });
  if (saveProjectCAS(p, expected) === null) {
    deleteRevFile(fid);
    return NextResponse.json({ error: '此项目刚被他人修改,请重新上传 / The project was just changed by someone else — upload again', stale: true }, { status: 409 });
  }
  appendAudit(id, (p.log || []).slice(0, Math.max(0, (p.log || []).length - logLen)));
  return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([p])[0]), file: meta });
}
