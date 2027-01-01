import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, getDb } from '@/server/db';
import { EngError, engAct, engBundle } from '@/server/eng106';

/* REQ-106 工程师能力矩阵(技术方向 × 动作)。
   GET            → 整张矩阵:只有 PD / BD(含 FW);其他人 403。
   GET ?user=名字 → 这个人的一行:PD / BD、他的带教人、他本人(只读);其他人 403。
   POST { op }    → level 改级别(要写原因)/ init 初始化 / adopt 采纳 / reject 不采纳 / dirAdd、dirRename、dirOff 技术方向 / rules 动作文字和建议条件:只有 PD / BD;
                    set 点一个动作的等级:带教人(只对自己带的人)、PD / BD;apply 申请升级:带教人。其他人 403。
                    带 view = 'all' 或一个人的名字:回这个范围的最新数据(看不了的范围不回数据,操作本身已经成功)。
   权限都在 server/eng106.ts 里判。 */
const reply = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: e instanceof EngError ? e.status : 400 });

export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const who = req.nextUrl.searchParams.get('user');
  try { return NextResponse.json(engBundle(getDb(), user, who == null ? undefined : who)); } catch (e) { return reply(e); }
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = engAct(getDb(), user, body);
    if (['rules', 'dirAdd', 'dirRename', 'dirOff'].includes(r.op)) { try { appendAdminLog(user.name, 'eng.config'); } catch { /* 日志写不进不影响保存 */ } }
    const view = typeof body.view === 'string' ? body.view : '';
    let data: object = {};
    try { data = engBundle(getDb(), user, view === 'all' || !view ? undefined : view); } catch { /* 这个范围看不了:只回 ok */ }
    return NextResponse.json({ ok: true, ...data });
  } catch (e) { return reply(e); }
}
