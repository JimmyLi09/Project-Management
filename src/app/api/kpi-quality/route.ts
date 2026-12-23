import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { KqError, act070, bundle070 } from '@/server/kpi070';
import { identityOf } from '@/lib/permissions';
import { ctx098 } from '@/server/train062';
import { act098, board098 } from '@/server/kpi098';
import { OPS_098 } from '@/lib/kpi098';
import { trySync099 } from '@/server/team099';
import { profileNames } from '@/lib/profile096';

/* REQ-070 KPI 看板:质量分(5 个指标)、晋级三条件、项目结束评分卡、Sales 季度反馈、季度评估、月度改进项。
   GET ?from=&to=(一个周期;不传 = 本季度):
     PD / BD(含 FW)看全部;Sales 看全部、PM 只看自己一行 —— 各有一个开关(默认关,关着时 403);其他角色 403。
     JM 评分、Sales 的反馈、季度评估结果只有 PD / BD 拿得到。
   POST { op, ... }:card(评分卡)/ cardRemove / salesFb(Sales)/ review、monthly、switches(PD / BD)。
     谁能做什么在 server/kpi070.ts 里逐个判;做完返回最新的数据(这个人还能看的话)。
   REQ-098:返回里多一份 x98(建议补训、改进项的模块和「改善了没有」、点名字能打开谁的成长档案);
     POST 多 fixAdd / fixSkip(PD / BD、这个人的带教人;本人 403)、fixUndo、monthlyResult(PD / BD);
     monthly 多两个选填:mod(对应的模块)、prev(之前那条改善了没有)—— 原来的规则由 act070 照旧判。 */
function data(user: Parameters<typeof identityOf>[0], from?: string | null, to?: string | null) {
  const d = getDb(), now = Date.now();
  const b = bundle070(d, identityOf(user), { from: from || undefined, to: to || undefined, now });
  const c = ctx098(d, user, now);
  return { ...b, x98: board098(d, c, b, profileNames(c.me, c.roster()), now) };
}
const fail = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: e instanceof KqError ? e.status : 400 });

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    return NextResponse.json(data(user, req.nextUrl.searchParams.get('from'), req.nextUrl.searchParams.get('to')));
  } catch (e) { return fail(e); }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const d = getDb(), now = Date.now();
    const result = OPS_098.has(String(body.op ?? '')) ? act098(d, ctx098(d, user, now), body, now) : act070(d, identityOf(user), body, now);
    trySync099(d, now);   // REQ-099:「加入计划」、改进项选模块会开模块 / 排计划 → 看一眼团队培训的系统汇总
    /* 做完带回最新的看板数据;这个人进不了看板(比如开关关着时 PM 填自评、Sales 填反馈)就只回 ok */
    try { return NextResponse.json({ ...data(user, typeof body.from === 'string' ? body.from : null, typeof body.to === 'string' ? body.to : null), result: result ?? null, ok: true }); }
    catch { return NextResponse.json({ ok: true, result: result ?? null }); }
  } catch (e) { return fail(e); }
}
