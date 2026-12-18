import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb, listProjects, listUsers } from '@/server/db';
import { pointRulesFor } from '@/server/kpiRules';
import { ReportError, reportFor } from '@/server/report089';
import { identityOf } from '@/lib/permissions';

/* REQ-089 项目总表(全部正式项目,一个项目一行)。
   GET ?lang=zh|en → { rows, at, by, lang, total, archived };只给 PD / BD(含 FW),其他人 403。
   只读:不生成周报草稿、不改任何数据。 */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录 / Not signed in' }, { status: 401 });
  const lang = req.nextUrl.searchParams.get('lang') === 'en' ? 'en' : 'zh';
  try {
    return NextResponse.json(reportFor(getDb(), identityOf(user), {
      projects: listProjects(), users: listUsers(), rulesFor: pointRulesFor(), lang, now: Date.now(),
    }));
  } catch (e) {
    if (e instanceof ReportError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
