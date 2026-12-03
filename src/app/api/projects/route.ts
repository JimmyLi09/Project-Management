import { NextRequest, NextResponse } from 'next/server';
import { appendAudit, getEffectiveTemplate, insertProject, listProjects, nextProjectSerial } from '@/server/db';
import { currentUser } from '@/server/session';
import { canAssign, canCreate, identityOf, visibleProjects } from '@/lib/permissions';
import { newProject } from '@/lib/project';
import { SVC } from '@/lib/templates';
import { logZh } from '@/lib/logmsg';
import { redactProject, redactProjects } from '@/lib/permRedact';
import { checkOwner, withCapGaps } from '@/server/assignGate';
import { getMeetingRules } from '@/server/meetingRules';
import { stampGateRows } from '@/lib/meetings';
import { runTeamChecks, ValidationError } from '@/server/actions';
import { teamCtx } from '@/server/teamGate';
import { ensureWeekly } from '@/server/weeklyRun';
import { isComplexity } from '@/lib/team067';

export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  /* REQ-043: PM / Engineer 只拿得到自己的项目。全站的列表、待办、统计、向上
     汇报、项目档案和搜索都是从这一份数组派生的,所以过滤放在这里 —— 别人的
     项目根本不会进到浏览器里,而不是发下去再靠前端藏。 */
  /* REQ-051: 权限表里「不可见」的模块,内容也不下发 */
  /* REQ-062:上线后有过新指派的项目,现算「哪些业务还没有到可协助的负责 PM」 */
  ensureWeekly();   // REQ-076:这一周的周报草稿还没生成就补上(已经有了只是查一下)
  return NextResponse.json({ projects: redactProjects(identityOf(user), withCapGaps(visibleProjects(identityOf(user), listProjects()))) });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canCreate(identityOf(user))) {
    return NextResponse.json({ error: '仅销售 / PD / BD 可创建项目' }, { status: 403 });
  }
  const body = await req.json().catch(() => ({}));
  /* REQ-067(JM 1129):只有 PD / BD(含 FW)能指派 PM。Sales 建项目不带负责 PM / 后备 PM / 复杂度(接口 403),交接提交后由 PD / BD 指派 */
  const me = identityOf(user);
  const ownersIn = Array.isArray(body.owners) ? body.owners.map(String).filter(Boolean) : [];
  if (!canAssign(me) && (ownersIn.length || body.backupPm || body.complexity)) {
    return NextResponse.json({ error: 'Sales 不能指定 PM:建好项目、提交交接后由 PD / BD 指派 / Sales cannot pick the PM — PD / BD assign it after the handover is submitted' }, { status: 403 });
  }
  const name = String(body.name || '').trim();
  if (!name) return NextResponse.json({ error: '项目名称不能为空' }, { status: 400 });
  const services = Array.isArray(body.services)
    ? body.services.filter((s: unknown): s is string => typeof s === 'string' && !!SVC[s])
    : [];
  const p = newProject({
    name,
    client: String(body.client || ''),
    quotationNo: String(body.quotationNo || '').slice(0, 60),   // REQ-031
    services: services.length ? services : ['others'],
    owners: Array.isArray(body.owners) ? body.owners.map(String).filter(Boolean) : [],
    engineer: String(body.engineer || '').slice(0, 120),   // REQ-043
    includeInterior: body.includeInterior === true,   // REQ-058

    difficulty: String(body.difficulty || 'medium'),
    start: String(body.start || ''),
    delivery: String(body.delivery || ''),
    buffer: Number(body.buffer) || 0,
    mainContractor: String(body.mainContractor || ''),
    architect: String(body.architect || ''),
    landscape: String(body.landscape || ''),
    interior: String(body.interior || ''),
    creative: String(body.creative || ''),
    clientPerson: String(body.clientPerson || ''),
    clientPhone: String(body.clientPhone || ''),
    clientEmail: String(body.clientEmail || ''),
    mainConPerson: String(body.mainConPerson || ''),
    mainConPhone: String(body.mainConPhone || ''),
    mainConEmail: String(body.mainConEmail || ''),
    // REQ-010: dynamic related-company blocks
    companies: Array.isArray(body.companies)
      ? body.companies.slice(0, 30).map((c: Record<string, unknown>) => ({
          role: String(c?.role || '').slice(0, 100), company: String(c?.company || '').slice(0, 200),
          person: String(c?.person || '').slice(0, 120), phone: String(c?.phone || '').slice(0, 60),
          email: String(c?.email || '').slice(0, 160),
        }))
      : [],
  }, getEffectiveTemplate); // use PD/BD-edited templates when present
  /* REQ-064:记下每个业务的交接会议卡在哪一行前(按规则里的「第几个阶段」) */
  const mrules = getMeetingRules();
  p.packages.forEach((pk) => stampGateRows(pk, mrules));
  /* REQ-062 派项目限制:选的负责 PM 要在项目的业务上到「可协助」(开关关着只提醒) */
  const warns: string[] = [];
  for (const o of p.owners || []) {
    const r = checkOwner(p, o);
    if (r.block) return NextResponse.json({ error: r.block }, { status: 400 });
    warns.push(...r.warns);
  }
  if ((p.owners || []).length) p.capCheckAt = Date.now();
  /* REQ-067:PD / BD 建项目时选了复杂度,就按 4 种提示检查(和项目里「负责 / 后备 PM」那一块一样),存进去 */
  if (body.complexity !== undefined && body.complexity !== '') {
    if (!isComplexity(body.complexity)) return NextResponse.json({ error: '无效的复杂度 / Invalid complexity' }, { status: 400 });
    const lead = (p.owners || [])[0] || '', backup = String(body.backupPm || '').trim(), reason = String(body.teamReason || '').trim();
    if (!lead && backup) return NextResponse.json({ error: '先选负责 PM 再选后备 PM / Choose the lead PM before the backup PM' }, { status: 400 });
    const ctx = { team: teamCtx, warns };
    try {
      /* 可以先不选负责 PM(之后在项目里指派);选了就按 4 种提示检查 */
      const r = lead ? runTeamChecks(ctx, p, body.complexity, lead, backup, reason) : { checks: [], load: { complex: 0 }, max: 0 };
      p.complexity = body.complexity;
      if (backup) p.backupPm = backup;
      if (r.checks.some((c) => c.tone === 'yellow')) p.teamOverrides = [{ at: Date.now(), by: user.name, kind: 'complexLoad', who: lead, n: r.load.complex, max: r.max, reason: reason.slice(0, 300) }];
    } catch (e) {
      if (e instanceof ValidationError) return NextResponse.json({ error: e.message }, { status: 400 });
      throw e;
    }
  } else if (body.backupPm) {
    return NextResponse.json({ error: '先选复杂度再选后备 PM / Choose the complexity before the backup PM' }, { status: 400 });
  }
  p.serial = nextProjectSerial(); // REQ-006: auto project NO.
  const no = String(p.serial).padStart(3, '0');
  p.log.unshift({ at: Date.now(), by: user.name, text: logZh('proj.create', { no }), k: 'proj.create', p: { no } });
  insertProject(p);
  appendAudit(p.id, [{ at: Date.now(), by: user.name, text: logZh('proj.create', { no }), k: 'proj.create', p: { no } }]);
  return NextResponse.json({ project: redactProject(identityOf(user), withCapGaps([p])[0]), warns });
}
