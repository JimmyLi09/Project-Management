import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, appendAudit, getDb, getProject, listProjects, saveProjectCAS } from '@/server/db';
import { identityOf, isFull, visibleProjects } from '@/lib/permissions';
import { validateWeeklyRules } from '@/lib/weekly076';
import { logZh } from '@/lib/logmsg';
import { WeeklyError, confirmWeek, idleList, monthChanged, saveWeeklyRules, since076, weekItems } from '@/server/weekly076';
import { ensureWeekly } from '@/server/weeklyRun';

/* REQ-076 周报草稿 / 两周没有进展。
   GET → { rules, week, items, stats?, idle }:
     items:这个人看得到的项目,每个一条状态(PM 已确认 / 草稿 · 等 PM 确认 / 草稿 · 未经 PM 确认 / 不需要周报)、最近一次确认、改过的栏;
            草稿内容只给负责 PM、后备 PM、PD / BD;
     stats:本月 PM 改得最多的栏(只有 PD / BD);idle:两周没有进展(PD / BD 全部;PM 自己负责 / 后备的;其他人空)。
   POST { op: 'confirm', pid, fields } —— 负责 PM、后备 PM、PD / BD,其他人 403;{ op: 'rules', rules } —— 只有 PD / BD。
   只在平台内,不发邮件、不发消息。 */
function bundle(user: Parameters<typeof identityOf>[0], now: number) {
  const me = identityOf(user);
  const d = getDb();
  const projects = visibleProjects(me, listProjects());
  const w = weekItems(d, me, projects, now);
  return { ...w, ...(isFull(me) ? { stats: monthChanged(d, now) } : {}), idle: idleList(me, projects, now, w.rules, since076(d)) };
}
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  ensureWeekly();
  return NextResponse.json(bundle(user, Date.now()));
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const me = identityOf(user);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const now = Date.now();
  try {
    if (body.op === 'rules') {
      if (!isFull(me)) throw new WeeklyError('只有 PD / BD 能改 / Only PD / BD can change this', 403);
      const v = validateWeeklyRules(body.rules);
      if (!v.ok) throw new WeeklyError(v.error, 400);
      saveWeeklyRules(getDb(), v.rules);
      try { appendAdminLog(user.name, 'weekly.rules'); } catch { /* 日志写不进不影响保存 */ }
      return NextResponse.json({ ok: true, ...bundle(user, now) });
    }
    if (body.op === 'confirm') {
      ensureWeekly(now);
      const p = getProject(String(body.pid || ''));
      if (!p) throw new WeeklyError('项目不存在 / Project not found', 404);
      /* 和项目接口一样:看不到的项目 403(不是 404) */
      if (!visibleProjects(me, [p]).length) throw new WeeklyError('非你管理 / 参与的项目 / Not your project', 403);
      const expected = p.version || 0;
      const d = getDb();
      const r = d.transaction(() => {
        const out = confirmWeek(d, me, p, (body.fields || {}) as Record<string, unknown>, now);
        const k = 'weekly.confirm', params = { n: out.changed.length };
        p.log = p.log || [];
        p.log.unshift({ at: now, by: user.name, text: logZh(k, params), k, p: params });
        if (p.log.length > 200) p.log.length = 200;
        if (saveProjectCAS(p, expected) === null) throw new WeeklyError('此项目刚被他人修改,请刷新后重新确认 / The project just changed — refresh and confirm again', 409);
        return out;
      })();
      appendAudit(p.id, [p.log[0]]);
      return NextResponse.json({ ok: true, changed: r.changed, ...bundle(user, now) });
    }
    throw new WeeklyError('未知操作 / Unknown operation', 400);
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof WeeklyError ? e.status : 400 });
  }
}
