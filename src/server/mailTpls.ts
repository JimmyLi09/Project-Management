/* ===== REQ-072:平台带出的邮件用哪一份文字 =====
   知识库里带 anchors.tpl 的那一篇(同一个 key 有几篇时取最近改的) > 出厂文字(lib/mailTpl.ts)。 */
import { allDocs, createDoc } from './kb';
import { MAIL_TPLS, mailTpl, type MailKey, type MailTplState } from '@/lib/mailTpl';
import type { KbDoc } from '@/lib/kb';

export function mailStates(docs: KbDoc[] = allDocs()): MailTplState[] {
  return MAIL_TPLS.map((t) => {
    const d = docs.filter((x) => x.anchors.tpl === t.key && x.body.trim()).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    return d ? { key: t.key, body: d.body, docId: d.id, updatedBy: d.updatedBy, updatedAt: d.updatedAt } : { key: t.key, body: t.body, docId: null };
  });
}
/* 把一封邮件的出厂文字放进知识库(总览 / 通用 · F 邮件模板 + 项目规范),之后 PD / BD 在知识库里改。已经有就返回那一篇 */
export function putMailInKb(key: MailKey, by: string): KbDoc {
  const t = mailTpl(key)!;
  const docs = allDocs();
  const has = docs.filter((x) => x.anchors.tpl === key).sort((a, b) => b.updatedAt - a.updatedAt)[0];
  if (has) return has;
  return createDoc({
    title: `${t.code} ${t.zh}（邮件模板）`, titleEn: `${t.code} ${t.en} (email template)`, category: 'process', tags: ['邮件模板', t.code],
    body: t.body, biz: 'overview', sec: 'F', summary: '从平台默认文字生成',
  }, by, key);
}
