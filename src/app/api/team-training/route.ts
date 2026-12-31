import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb, listProjects } from '@/server/db';
import { TpError, actTp, bundleTp, needTp, type TrainBrief } from '@/server/teamTrain';
import { trainUsers, viewOf } from '@/server/trainStore';
import { teamMetrics070 } from '@/server/kpi070';
import { isQuarter, quarterOfMonth } from '@/lib/teamTrain';
import { localDay } from '@/lib/localDate';
import { lib099, trySync099 } from '@/server/team099';

/* REQ-069 团队培训规划(深圳制作团队 / 新加坡 PM 团队)。
   GET ?quarter=YYYY-Qn:两块的要求、计划、进展、反馈、顶部的数;
   POST { op, ..., viewQuarter? }:提要求、撤回(提的人)、回复 / 排计划 / 标已完成 / 交反馈 / 已讲(这一块的负责人)、改规则;
   权限在 server/teamTrain.ts 里逐个判,改完返回最新的数据。
   REQ-101:读和写都只给 PD / BD(含 FW);别人 403(以前所有有账号的人都能看、都能提要求)。
   本人被排进了哪一场在个人计划 / 成长档案里看,不走这个接口。
   REQ-099:打开这一页、每次操作之后,先按现在的个人计划 / 待补训同步一遍「系统汇总」的要求(幂等);模块库和知识库的清单一起发下去。 */
function data(user: { name: string; role: string }, quarter?: string) {
  const d = getDb();
  const now = Date.now();
  trySync099(d, now);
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
  return bundleTp(d, user, { quarter, now, projects: listProjects(), train, extra: teamMetrics070(d, q, now), lib: lib099(d) });
}

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    needTp(user);
    return NextResponse.json(data(user, req.nextUrl.searchParams.get('quarter') || undefined));
  } catch (e) {
    if (e instanceof TpError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    needTp(user);   // REQ-101:先判权限,再读模块库 / 知识库的清单
    const result = actTp(getDb(), user, body, Date.now(), lib099(getDb()));
    return NextResponse.json({ ...data(user, typeof body.viewQuarter === 'string' ? body.viewQuarter : undefined), result: result ?? null });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TpError ? e.status : 400 });
  }
}
