import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { isMailKey } from '@/lib/mailTpl';
import { mailStates, putMailInKb } from '@/server/mailTpls';

/* REQ-072 邮件模板(E1 加的一段、B、DC × 4)。
   GET  — 所有登录用户:每一封现在用的正文(知识库里的那一篇,没有就是平台默认文字)。
   POST — 仅 PD / BD:把一封的默认文字放进知识库(总览 / 通用 · F),之后在知识库里改;已经有就返回那一篇。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json({ templates: mailStates() });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可以把邮件模板放进知识库 / Only PD / BD can put an email template into the knowledge base' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { key?: unknown } | null;
  if (!isMailKey(body?.key)) return NextResponse.json({ error: '没有这封邮件 / Unknown email template' }, { status: 400 });
  const doc = putMailInKb(body.key, user.name);
  return NextResponse.json({ ok: true, doc, templates: mailStates() });
}
