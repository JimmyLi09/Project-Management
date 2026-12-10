'use client';

/* 培训里看一篇知识库文档(GET /api/kb/<id> 会记下「这个人打开过」)。原来在 Mine.tsx 里;REQ-087 额外培训内容也用它,挪成单独一个文件 */
import React, { useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import Markdown from '../../Markdown';
import KbReader from '../../KbReader';
import type { KbDoc } from '@/lib/kb';

export function DocPeek({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useLang();
  const [doc, setDoc] = useState<KbDoc | null>(null);
  const [reader, setReader] = useState<number | null>(null);
  useEffect(() => { fetch(`/api/kb/${id}`).then((r) => (r.ok ? r.json() : null)).then((j) => setDoc(j?.doc || null)).catch(() => {}); }, [id]);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 860, maxHeight: '86vh', overflow: 'auto' }} data-testid="doc-peek">
        {!doc ? <div style={{ padding: 20, color: 'var(--text2)' }}>{t('加载中…', 'Loading…')}</div> : (
          <>
            <h2 style={{ marginBottom: 10 }}>{doc.title}</h2>
            {doc.body.trim() ? <Markdown src={doc.body} /> : <div style={{ color: 'var(--text2)', fontSize: 13 }}>{t('这篇没有正文,看下面的附件。', 'No body text — see the attachments below.')}</div>}
            {doc.attachments.length > 0 && (
              <div style={{ marginTop: 14, borderTop: '1px solid var(--row-line)', paddingTop: 10 }}>
                {doc.attachments.map((f, i) => (
                  <div key={f.id} style={{ padding: '4px 0' }}><button className="btn-line sm" onClick={() => setReader(i)}>👁 {f.name}</button></div>
                ))}
              </div>
            )}
          </>
        )}
        <div className="modal-actions"><button className="btn-navy" onClick={onClose} data-testid="doc-peek-close">{t('看完了', 'Done')}</button></div>
        {reader != null && doc && <KbReader files={doc.attachments} start={reader} onClose={() => setReader(null)} />}
      </div>
    </div>
  );
}
