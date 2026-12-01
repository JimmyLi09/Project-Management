import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { WATCH_SEC, isBiz } from '@/lib/bizMap';
import { DEFAULT_WATCH } from '@/lib/watchDefaults';
import { allDocs, createDoc } from '@/server/kb';

/* REQ-072:把某个业务「重点注意」的默认内容(原型里的那几条)载入知识库 —— 一条一篇文档。
   仅 PD / BD;这个业务的「重点注意」已经有文档就不载入(不重复、不覆盖)。 */
export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可以载入默认内容 / Only PD / BD can load the default items' }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { biz?: unknown } | null;
  const biz = body?.biz;
  if (!isBiz(biz)) return NextResponse.json({ error: '业务不对 / Unknown service' }, { status: 400 });
  const items = DEFAULT_WATCH[biz] || [];
  if (!items.length) return NextResponse.json({ error: '这个业务没有默认内容 / No default items for this service' }, { status: 400 });
  if (allDocs().some((d) => d.biz === biz && d.sec === WATCH_SEC)) {
    return NextResponse.json({ error: '这个业务的「重点注意」已经有内容了,不再载入默认内容 / This service already has watch-outs — defaults are not loaded again' }, { status: 409 });
  }
  /* 「重点注意」页按建的先后排(新发现的坑加在后面):每条的时间错开 1 毫秒,顺序和原型一样 */
  const base = Date.now();
  const made: string[] = [];
  items.forEach(([zh, en], i) => made.push(createDoc({ title: zh, titleEn: en, category: 'process', tags: ['重点注意'], body: '', biz, sec: WATCH_SEC, summary: '载入默认内容' }, user.name, undefined, base + i).id));
  return NextResponse.json({ ok: true, created: made.length });
}
