import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, getDb, getProject, listUsers } from '@/server/db';
import { QueueError, act074, queueBundle } from '@/server/nudges';
import { identityOf } from '@/lib/permissions';

/* REQ-074「等我处理」:
   GET  → { rules, nudges }:规则(等几天标红)+ 提醒。PD / BD 拿到所有没过期的提醒,其他人只拿到发给自己的。
   POST { op: 'nudge', pid, step } → 提醒(只有 PD / BD;PM / Sales 等 403);{ op: 'rules', rules } → 改规则(只有 PD / BD)。
   提醒只在平台内(对方「我的待办」),不发邮件、不发消息。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(queueBundle(getDb(), identityOf(user), Date.now()));
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const result = act074(getDb(), identityOf(user), body, Date.now(), getProject, listUsers());
    if (body.op === 'rules') { try { appendAdminLog(user.name, 'queue.rules'); } catch { /* 日志写不进不影响保存 */ } }
    return NextResponse.json({ ok: true, result, ...queueBundle(getDb(), identityOf(user), Date.now()) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof QueueError ? e.status : 400 });
  }
}
