import { NextRequest, NextResponse } from 'next/server';
import { deleteProjectDrawings } from '@/server/avdb';
import { deleteProjectJudges } from '@/server/avjudge';
import { deleteProjectUploads } from '@/server/avupload';
import { appendAudit, commitWorkflowAction, deleteProject, getDb, getEffectiveTemplate, getProject, saveProject, saveProjectCAS } from '@/server/db';
import { currentUser } from '@/server/session';
import { canDelete, canSeeProject, identityOf, isFull } from '@/lib/permissions';
import { applyAction, PermissionError, ValidationError, type ProjectAction } from '@/server/actions';
import { redactProject } from '@/lib/permRedact';
import { gateCtx, withCapGaps } from '@/server/assignGate';
import { currentKpiRules } from '@/server/kpiRules';
import { meetCtx } from '@/server/meetingRules';
import { getRoundRules } from '@/server/roundRules';
import { teamCtx } from '@/server/teamGate';

type Params = { params: Promise<{ id: string }> };

/* v2.2 §4.4: workflow submissions that must be idempotent + committed under a
   version CAS. Maps the client action type → the workflow_actions action_type. */
const WORKFLOW_ACTIONS: Record<string, string> = {
  submitHandover: 'submit_handover',
  acceptHandover: 'accept_handover',
  submitCompletion: 'submit_completion',
  decideCompletion: 'pd_decide',
  salesVerify: 'sales_verify',
};

/* REQ-043: 越权直达的那道后端门。前端已经拿不到别人的项目了,但只要 id 能猜
   到、curl 就能敲 —— 读、写、删都先过这一句,不看这个项目的人一个动作都发不
   出去。放在 applyAction 之前:那里面是每个动作各自的权限,这里管的是「这个
   项目轮不轮得到你」。 */
const DENY = { error: '非你管理 / 参与的项目', status: 403 } as const;

export async function GET(_req: NextRequest, { params }: Params) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { id } = await params;
  const p = getProject(id);
  if (!p) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  if (!canSeeProject(identityOf(user), p)) return NextResponse.json({ error: DENY.error }, { status: DENY.status });
  return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([p])[0]) });
}

/* Apply one permission-checked action to the project (server is authoritative).
   Last-write-wins, but if the client's baseUpdatedAt is older than what's in
   the DB we flag `conflict` so the UI can warn that it overwrote a concurrent edit. */
export async function PATCH(req: NextRequest, { params }: Params) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const { id } = await params;
  const p = getProject(id);
  if (!p) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  if (!canSeeProject(identityOf(user), p)) return NextResponse.json({ error: DENY.error }, { status: DENY.status });

  const body = (await req.json().catch(() => null)) as (ProjectAction & { baseUpdatedAt?: number; baseVersion?: number }) | null;
  if (!body || typeof body.type !== 'string') {
    return NextResponse.json({ error: '无效请求' }, { status: 400 });
  }

  const expectedVersion = p.version || 0;
  /* v2.2 §4.5/§9 [P0-3]: strict optimistic lock. If the client based its edit on
     an older version than what's now stored, reject instead of silently
     overwriting — the client re-reads and asks the user to reconfirm. */
  const clientBase = body.baseVersion;
  if (typeof clientBase === 'number' && clientBase !== expectedVersion) {
    return NextResponse.json({ error: '此项目刚被他人修改,已为你刷新,请核对后重新操作。', stale: true }, { status: 409 });
  }

  const wfVersionForKey = p.workflowVersion || 1; // capture before the action may bump it (§10 rollback)
  const logLenBefore = (p.log || []).length;
  /* REQ-062:派项目限制 + 只提醒的话;REQ-063:修改记录按今天生效的 KPI 规则里的轮次规则算收费 */
  const ctx = {
    tplForSvc: getEffectiveTemplate, gate: gateCtx, warns: [] as string[],
    meet: meetCtx(),   // REQ-064:交接会议的模板和上线时间(阶段要开始时查会议)
    ...(body.type === 'setTeam' ? { team: teamCtx } : {}),   // REQ-067:指派负责 / 后备 PM 的检查
    ...(/Revision$|^setRevFee$|^reasonMeeting$|^round/.test(String(body.type)) ? { rev: currentKpiRules().rev, round: getRoundRules() } : {}),
  };
  try {
    applyAction(identityOf(user), p, body, ctx);
  } catch (e) {
    if (e instanceof PermissionError) return NextResponse.json({ error: e.message }, { status: 403 });
    if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
    throw e;
  }
  const newEntries = (p.log || []).slice(0, Math.max(0, (p.log || []).length - logLenBefore));

  /* Workflow submissions go through the transactional idempotency + CAS commit
     (§4.4/§4.5). Everything else keeps the existing save (which still bumps
     version); the strict global CAS switch is scheduled for S5. */
  const wfType = WORKFLOW_ACTIONS[body.type];
  if (wfType) {
    const r = commitWorkflowAction(p, wfType, user.name, expectedVersion, wfVersionForKey);
    if (r === 'duplicate') return NextResponse.json({ error: '该动作已提交,请勿重复提交。' }, { status: 409 });
    if (r === 'stale') return NextResponse.json({ error: '此项目刚被他人修改,请刷新后重新提交。', stale: true }, { status: 409 });
    appendAudit(id, newEntries);
    return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([p])[0]), conflict: false, warns: ctx.warns });
  }

  /* every other write also goes through the version CAS (§9): rejects a race
     between our read and save instead of clobbering. */
  const saved = saveProjectCAS(p, expectedVersion);
  if (saved === null) {
    return NextResponse.json({ error: '此项目刚被他人修改,已为你刷新,请核对后重新操作。', stale: true }, { status: 409 });
  }
  appendAudit(id, newEntries);
  return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([p])[0]), conflict: false, warns: ctx.warns });
}

export async function DELETE(_req: NextRequest, { params }: Params) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canDelete(identityOf(user))) {
    return NextResponse.json({ error: '仅 Sales / PD / BD 可删除项目' }, { status: 403 });
  }
  const { id } = await params;
  const p = getProject(id);
  if (p && !canSeeProject(identityOf(user), p)) return NextResponse.json({ error: DENY.error }, { status: DENY.status });
  deleteProject(id);
  try { getDb().prepare('DELETE FROM rev_files WHERE project_id = ?').run(id); } catch { /* REQ-065:项目删了,它的修改记录附件一起删;表还没建也不要紧 */ }
  deleteProjectDrawings(id);
  await deleteProjectJudges(id);
  await deleteProjectUploads(id);
  return NextResponse.json({ ok: true });
}
