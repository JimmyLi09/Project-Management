import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/server/session';
import { getDb } from '@/server/db';
import { TrainError, canMaintainQuiz, meOf } from '@/server/train062';
import { previewUpload, saveUpload } from '@/server/train084';
import { X_MAX_BYTES } from '@/lib/train084';

/* REQ-084 上传题库(Excel)。只有 PD / BD(含 FW),其他人 403 —— 先判权限,再收文件。
   POST multipart:file(.xlsx,最大 2 MB)、mode = append | replace
     action = preview(默认)  只读文件、只检查,不写库;回每一行的检查结果
     action = save            文件再读一遍、再查一遍,一个事务写进去;
                              skipBad = 1 跳过有问题的行;confirm = 1 整份替换的再确认;expect = 预览回的那串数字 */
const fail = (e: unknown) => NextResponse.json({ error: (e as Error).message }, { status: e instanceof TrainError ? e.status : 400 });

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canMaintainQuiz(meOf(getDb(), user))) return NextResponse.json({ error: '只有 PD / BD 可以上传和恢复题库 / Only PD / BD can upload and restore question banks' }, { status: 403 });
  const tooBig = NextResponse.json({ error: '文件超过 2 MB,太大了。请分成几个文件上传 / The file is larger than 2 MB. Please split it into several files' }, { status: 400 });
  if (Number(req.headers.get('content-length') || 0) > X_MAX_BYTES + 64 * 1024) return tooBig;
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: '上传格式不对 / Bad upload' }, { status: 400 });
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: '没有收到文件 / No file received' }, { status: 400 });
  if (file.size > X_MAX_BYTES) return tooBig;
  const up = { name: file.name, buf: Buffer.from(await file.arrayBuffer()) };
  const on = (k: string) => String(form.get(k) || '') === '1';
  try {
    if (String(form.get('action') || 'preview') === 'save') {
      return NextResponse.json(await saveUpload(user, up, { mode: form.get('mode'), skipBad: on('skipBad'), confirm: on('confirm'), expect: String(form.get('expect') || '') }));
    }
    return NextResponse.json(await previewUpload(user, up, form.get('mode')));
  } catch (e) { return fail(e); }
}
