import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, getDb } from '@/server/db';
import { CardError, cardAct, cardBundle } from '@/server/card082';

/* REQ-082 情境卡。
   GET         → 卡片库(只读的人看不到停用的)、0 – 3 分的说明;带教人 / PD / BD 另有:自己带的人这周抽的题和最近答过的;本人答过的在 mine 里。
                 不是 PM、带教人、PD / BD → 403。
   POST { op } → add / edit / toggle 卡片(带教人、PD / BD);draw 抽一题、score 打分(这个人的带教人、PD / BD;分数写进那一周的带教记录);
                 rules 0 – 3 分的说明(只有 PD / BD)。其他人 403。
   权限都在 server/card082.ts 里判。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  try {
    return NextResponse.json(cardBundle(getDb(), user));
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
    return NextResponse.json({ ok: true, did: r, ...cardBundle(getDb(), user) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof CardError ? e.status : 400 });
  }
}
