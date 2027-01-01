import { NextRequest, NextResponse } from 'next/server';
import { checkOwner, withCapGaps } from '@/server/assignGate';
import { appendAudit, getProject, insertProject, nextProjectSerial } from '@/server/db';
import { currentUser } from '@/server/session';
import { canCreate, canSeeProject, identityOf } from '@/lib/permissions';
import { emptyUpdate, migrate, uid } from '@/lib/project';
import { freshChecklist, trimPackage } from '@/server/fragments';
import type { Project } from '@/lib/types';
import { logZh } from '@/lib/logmsg';
import { redactProject } from '@/lib/permRedact';

/* REQ-012: POST /api/projects/copy  { sourceId, mode }
   Deep-copies a project, trims it to the requested slice, then resets every
   piece of progress — ids, statuses, dates, the whole post-sales workflow —
   so the copy starts clean with a fresh NO. */
export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canCreate(identityOf(user))) return NextResponse.json({ error: '仅销售 / PD / BD 可创建项目' }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { sourceId?: string; mode?: string } | null;
  const mode = String(body?.mode || 'entire') as 'entire' | 'schedule' | 'checklist';
  if (!['entire', 'schedule', 'checklist'].includes(mode)) return NextResponse.json({ error: '无效的复制方式' }, { status: 400 });
  const src = body?.sourceId ? getProject(String(body.sourceId)) : undefined;
  if (!src) return NextResponse.json({ error: '源项目不存在' }, { status: 404 });
  /* REQ-043: 复制整个项目同样是读一遍源项目。今天只有 sales/PD/BD 走得到这
     里(都是看全部的角色),所以这句现在不拦任何人 —— 留着是因为可创建项目的
     角色一旦放宽,这里就是漏的那一处。 */
  if (!canSeeProject(identityOf(user), src)) return NextResponse.json({ error: '非你管理 / 参与的项目' }, { status: 403 });

  const now = Date.now();
  const copy = JSON.parse(JSON.stringify(src)) as Project;
  delete (copy as Partial<Project>).updatedAt;
  delete (copy as Partial<Project>).version;

  copy.id = uid();
  copy.serial = nextProjectSerial();
  copy.name = `${src.name}（副本）`;
  copy.created = now;
  copy.archived = false;
  /* back to the beginning of the lifecycle */
  copy.stage = 'presales';
  copy.delivery = '';
  copy.start = '';
  copy.update = emptyUpdate();
  copy.dismissedRisks = [];
  const copyP = { from: src.name, mode, no: String(copy.serial).padStart(3, '0') };
  copy.log = [{ at: now, by: user.name, text: logZh('proj.copy', copyP), k: 'proj.copy', p: copyP }];
  /* reset the whole post-sales workflow (1A) so nothing carries over */
  copy.workflowVersion = 1;
  copy.handover = { status: 'not_started', salesBrief: '', assignedPmId: '', submittedBy: '', submittedAt: 0, briefingAt: 0 };
  copy.completionReview = { status: 'not_started', summary: '', links: '', submittedBy: '', submittedAt: 0, approval: { pdId: '', status: 'pending', note: '', decidedAt: 0 } };
  copy.salesVerification = { status: 'not_started', scopeMatches: false, jobOrderUpdated: false, variationStatus: 'none', finalInvoiceAllowed: false, by: '', at: 0 };
  copy.invoiceClose = { invoiceRef: '', issuedDate: '', dueDate: '', invoiceStatus: 'pending_finance', paymentStatus: 'pending', financeNote: '' };
  copy.paymentRisk = { depositRequired: false, depositStatus: 'none', level: 'none', resolvedAt: 0 };
  copy.contacts = (src.contacts || []).map((c) => ({ ...c }));
  copy.packages = (src.packages || []).map((pk) => trimPackage(pk, mode));
  /* REQ-044: 清单在项目上 —— 只带骨架(分类、信息项、服务标签),状态和内容清空;
     迁移备份、已移除的项都不跟着走 */
  copy.checklist = mode === 'schedule' ? [] : freshChecklist(src.checklist || []);
  delete copy.checklistLegacy;
  /* REQ-050:迁移前那份清单(含内容、收料记录、参考图)和迁移标记也不跟着走 */
  delete copy.checklistLegacy050;
  delete copy.mig050;
  /* REQ-049:Job Record 是这一单的报价内容,和旧资料卡一样不跟着复制 —— 读的时候每种业务补 1 行空白 */
  delete copy.jobRecord;
  delete copy.mig049;
  delete copy.jobRecordLegacy053;   // REQ-053
  delete copy.mig053;
  /* REQ-102:交接时锁的数量、PM 核对的结果是原项目那一单的,不跟着复制(新项目重新交接、重新锁) */
  delete copy.qtyLock;
  delete copy.qtyDone;
  delete copy.qtyDoneLog;
  delete copy.approach;   // REQ-054:复制出来的一律是正式项目(有编号),复制售前记录也一样
  delete copy.trainees;   // REQ-062:跟项目 / 协助成员是原项目的实战记录,不跟着复制
  delete copy.meetings;   // REQ-064:交接会议是原项目开的,新项目重新开
  delete copy.capGaps;
  delete copy.checklistRemoved;
  if (mode !== 'entire') copy.schedStyle = src.schedStyle; // template style still travels

  /* REQ-062:复制项目只提醒、不拦 —— 带过来的负责 PM 在这个项目的业务上还没到「可协助」的列出来 */
  const warns: string[] = [];
  for (const o of copy.owners || []) warns.push(...checkOwner(copy, o, false).warns);
  if ((copy.owners || []).length) copy.capCheckAt = now; else delete copy.capCheckAt;
  const fresh = migrate(copy); // re-derive statuses / fill any defaults
  insertProject(fresh);
  appendAudit(fresh.id, [{ at: now, by: user.name, text: logZh('proj.copy', copyP), k: 'proj.copy', p: copyP }]);
  return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([fresh])[0]), warns });
}
