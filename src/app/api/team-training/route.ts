import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb, listProjects } from '@/server/db';
import { TpError, actTp, bundleTp, type TrainBrief } from '@/server/teamTrain';
import { trainUsers, viewOf } from '@/server/trainStore';
import { teamMetrics070 } from '@/server/kpi070';
import { isQuarter, quarterOfMonth } from '@/lib/teamTrain';
import { localDay } from '@/lib/localDate';

/* REQ-069 团队培训规划(深圳制作团队 / 新加坡 PM 团队)。
   GET ?quarter=YYYY-Qn:两块的要求、计划、进展、反馈、顶部的数 —— 所有有账号的人都能看;
   POST { op, ..., viewQuarter? }:提要求(所有人)、撤回(提的人)、回复 / 排计划 / 标已完成 / 交反馈 / 已讲(这一块的负责人)、改规则(PD / BD);
   权限在 server/teamTrain.ts 里逐个判,改完返回最新的数据。 */
function data(user: { name: string; role: string }, quarter?: string) {
  const d = getDb();
  const now = Date.now();
  const all = trainUsers(d);
  const admin = user.role === 'director' || user.role === 'bd';
  /* 新加坡按人、和「新人培训」连在一起:这个人的培训状态只给看得到他能力矩阵的人(PD / BD、带教人、本人) */
  const train = (name: string): TrainBrief | null => {
    const u = all.find((x) => x.name === name);
    if (!u || !(admin || name === user.name || u.mentor === user.name)) return null;
    const x = viewOf(d, name, now).exit;
    return x ? { status: x.status, week: x.week, weeks: x.weeks, aware: x.aware, pmLevel: u.pmLevel } : null;
  };
  /* REQ-070:顶部的「制作一次通过率」「质量分平均」(070 上线前是 null,页面显示「—」) */
  const q = isQuarter(quarter) ? quarter : quarterOfMonth(localDay(new Date(now)).slice(0, 7));
  return bundleTp(d, user, { quarter, now, projects: listProjects(), train, extra: teamMetrics070(d, q, now) });
}

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(data(user, req.nextUrl.searchParams.get('quarter') || undefined));
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const result = actTp(getDb(), user, body, Date.now());
    return NextResponse.json({ ...data(user, typeof body.viewQuarter === 'string' ? body.viewQuarter : undefined), result: result ?? null });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TpError ? e.status : 400 });
  }
}
