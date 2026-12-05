import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { FACTORY_MAKER, validateMakerRules } from '@/lib/maker077';
import { getMakerRules, saveMakerRules } from '@/server/maker077';
import { appendAdminLog, getDb } from '@/server/db';

/* REQ-077 制作方默认表(每个业务新建时默认深圳还是第三方)。
   GET  — 只有 PD / BD(规则设置那一页用;项目里的业务各自存了制作方,不读这张表)。
   POST — 只有 PD / BD,别人 403。只影响以后新加的业务,已有业务不跟着变。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可查看制作方默认表 / Only PD / BD can view the maker defaults' }, { status: 403 });
  return NextResponse.json({ rules: getMakerRules(getDb()), builtin: FACTORY_MAKER });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可修改制作方默认表 / Only PD / BD can change the maker defaults' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { rules?: unknown } | null;
  const v = validateMakerRules(body?.rules);
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  saveMakerRules(getDb(), v.rules);
  try { appendAdminLog(user.name, 'maker.rules'); } catch { /* 日志写不进不影响保存 */ }
  return NextResponse.json({ ok: true, rules: v.rules });
}
