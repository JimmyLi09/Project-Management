import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, getDb } from '@/server/db';
import { CardError, cardAct, cardBundle, type CardScope } from '@/server/card082';
import { isPdBd } from '@/lib/scope101';

/* REQ-082 情境卡。
   GET              → 整个卡片库(含停用的)、0 – 3 分的说明、可以给谁抽题、本人答过的。REQ-101:只有 PD / BD;其他人 403。
   GET ?scope=draw  → 每周带教里「抽一题」用的:带教人、PD / BD。带教人只拿到本周给自己带的人抽到的那一张(含参考答案)、
                      自己带的人这周抽的题和最近答过的;拿不到整个库。本人、别的 PM、其他人 403。
   POST { op }      → add / edit / toggle 卡片、rules 0 – 3 分的说明(只有 PD / BD);draw 抽一题、score 打分(这个人的带教人、PD / BD;
                      分数写进那一周的带教记录)。其他人 403。返回的数据和 GET 一样按 scope 给(不是 PD / BD 的人一律按 draw)。
   权限都在 server/card082.ts 里判。 */
const scopeOf = (req: NextRequest, role: string): CardScope => (req.nextUrl.searchParams.get('scope') === 'draw' || !isPdBd(role) ? 'draw' : 'lib');

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    return NextResponse.json(cardBundle(getDb(), user, Date.now(), req.nextUrl.searchParams.get('scope') === 'draw' ? 'draw' : 'lib'));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CardError ? e.status : 400 });
  }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = cardAct(getDb(), user, body);
    if (r.op === 'rules') { try { appendAdminLog(user.name, 'card.rules'); } catch { /* 日志写不进不影响保存 */ } }
    return NextResponse.json({ ok: true, did: r, ...cardBundle(getDb(), user, Date.now(), scopeOf(req, user.role)) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CardError ? e.status : 400 });
  }
}
