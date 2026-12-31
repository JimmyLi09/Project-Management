import { NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { coachTodos, getCoachRules } from '@/server/coach080';
import { skillTodos } from '@/server/skill081';
import { engTodos } from '@/server/eng106';

/* REQ-080 带教人的「我的待办」:填本周带教记录(到了提醒日还没填的人)、可以放手、没进步。不是带教人的人拿到空列表。
   REQ-081:PD / BD 多一种 —— 带教人的升级申请(reqs);别人拿到空列表
   REQ-106:工程师能力矩阵的升级申请(engReqs),同样只给 PD / BD */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const d = getDb();
  return NextResponse.json({ todos: coachTodos(d, user), rules: getCoachRules(d), reqs: skillTodos(d, user), engReqs: engTodos(d, user) });
}
