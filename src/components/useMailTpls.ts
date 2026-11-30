'use client';

/* REQ-072 的邮件模板(知识库里改过的那一份,没有就是出厂文字)。每次打开页面现取,知识库刚改完马上用得上 */
import { useEffect, useState } from 'react';
import type { MailTplState } from '@/lib/mailTpl';

export function useMailStates(): MailTplState[] | null {
  const [st, setSt] = useState<MailTplState[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch('/api/mail-templates').then((r) => (r.ok ? r.json() : { templates: [] }))
      .then((j) => { if (alive) setSt((j.templates || []) as MailTplState[]); })
      .catch(() => { if (alive) setSt([]); });
    return () => { alive = false; };
  }, []);
  return st;
}
