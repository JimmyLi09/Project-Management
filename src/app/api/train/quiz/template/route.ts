import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { TrainError } from '@/server/trainErr';
import { templateXlsx } from '@/server/train084';

/* REQ-084 题库的 Excel 模板。由平台现生成:第一列的下拉 = 现在平台上所有的测验。
   GET ?lang=zh|en   只有 PD / BD(含 FW),其他人 403 */
export async function GET(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  const en = req.nextUrl.searchParams.get('lang') === 'en';
  try {
    const buf = await templateXlsx(user, en ? 'en' : 'zh');
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="quiz-template.xlsx"; filename*=UTF-8''${encodeURIComponent(en ? 'Question bank template.xlsx' : '题库模板.xlsx')}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: e instanceof TrainError ? e.status : 400 });
  }
}
