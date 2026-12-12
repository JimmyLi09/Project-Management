import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { appendAdminLog, getDb } from '@/server/db';
import { SkillError, skillAct, skillBundle } from '@/server/skill081';

/* REQ-081 能力矩阵的 8 个动作明细。
   GET  → 这个人能看到的:PD / BD 所有人;带教人自己带的人;每个人自己的(只读)。带规则(8 个动作的文字、升级建议的条件)。
   POST { op } → set 点一个动作的等级(带教人、PD / BD)、apply 申请升级(带教人,有建议时才行)、
                 adopt 采纳 / reject 不采纳(只有 PD / BD;采纳才改等级)、rules(只有 PD / BD)。其他人 403。
   权限都在 server/skill081.ts 里判。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  return NextResponse.json(skillBundle(getDb(), user));
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    const r = skillAct(getDb(), user, body);
    if (r.op === 'rules') { try { appendAdminLog(user.name, 'skill.rules'); } catch { /* 日志写不进不影响保存 */ } }
    return NextResponse.json({ ok: true, ...skillBundle(getDb(), user) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof SkillError ? e.status : 400 });
  }
}
