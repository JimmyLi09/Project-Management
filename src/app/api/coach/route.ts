import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, getDb } from '@/server/db';
import { CoachError, coachAct, coachBundle, coachPerson } from '@/server/coach080';

/* REQ-080 每周带教。
   GET            → 这个人能看到的:自己带的人(PD / BD:名单里所有人)的周记录、随手记、放手 / 没进步的判断;自己的(只读)在 mine 里。
   GET ?user=名字 → 单看一个人(评审页、每月一对一、团队培训规划的入口用);不是带教人 / PD / BD / 本人 → 403。
   POST { op }    → tally 随手记 ＋1 / −1、save 保存一周、add / remove 名单、ack 知道了(带教人、PD / BD;本人和其他人 403);rules(只有 PD / BD)。
   权限都在 server/coach080.ts 里判。 */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const who = req.nextUrl.searchParams.get('user');
  try {
    return NextResponse.json(who ? coachPerson(getDb(), user, who) : coachBundle(getDb(), user));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CoachError ? e.status : 400 });
  }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = coachAct(getDb(), user, body);
    if (r.op === 'rules') { try { appendAdminLog(user.name, 'coach.rules'); } catch { /* 日志写不进不影响保存 */ } }
    return NextResponse.json({ ok: true, ...coachBundle(getDb(), user) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CoachError ? e.status : 400 });
  }
}
