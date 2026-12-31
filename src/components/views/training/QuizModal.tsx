'use client';

/* 学员做测验的弹窗(REQ-062)。从 Mine.tsx 挪出来单独一个文件 —— REQ-107 工程师路径的三类测验
   (技术摸底、产品基础、转正笔试)也用它:eng.bank = 从哪份工程师题库拿题,交卷走 engQuiz;
   技术摸底只记分、没有通过线(passScore = null,结果里 passed = null)。PM 的测验照旧,test id 没变。 */
import React, { useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { biSplit } from '@/lib/train068';
import type { QuizQuestion } from '@/lib/training';
import { trainAct, type Bundle } from './shared';

export function QuizModal({ stepKey, onClose, onDone, eng }: { stepKey: string; onClose: () => void; onDone: (b: Bundle) => void; eng?: { bank: string; title?: string } }) {
  const { t } = useLang();
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [pass, setPass] = useState<number | null>(80);
  const [err, setErr] = useState('');
  const [ans, setAns] = useState<Record<string, string[]>>({});
  const [res, setRes] = useState<{ score: number; right: number; total: number; passed: boolean | null; passScore: number | null } | null>(null);
  useEffect(() => {
    fetch(`/api/train/quiz?key=${encodeURIComponent(eng ? eng.bank : stepKey)}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'error'); return; }
      setQs(j.questions); setPass(j.passScore);
    });
  }, [stepKey, eng?.bank]);
  const pick = (q: QuizQuestion, k: string) => setAns((a) => {
    const cur = a[q.id] || [];
    return { ...a, [q.id]: q.kind === 'multi' ? (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]) : [k] };
  });
  async function submit() {
    const r = await trainAct({ op: eng ? 'engQuiz' : 'quiz', key: stepKey, answers: ans });
    if (!r.ok) { setErr(r.error); return; }
    setRes(r.data.result as never);
    onDone(r.data);
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 680, maxHeight: '86vh', overflow: 'auto' }} data-testid="quiz-modal">
        <h2>{eng?.title || t('测验', 'Quiz')} <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 400 }}>{pass == null ? t('只记分,不设通过线', 'scored only — no pass mark') : t(`及格 ${pass} 分`, `pass mark ${pass}`)}</span></h2>
        {err && <div className="login-err">{err}</div>}
        {res ? (
          <div data-testid="quiz-result" data-passed={res.passed == null ? 'scored' : res.passed ? '1' : '0'} data-score={res.score} style={{ padding: 16, fontSize: 15, fontWeight: 700, color: res.passed == null ? 'var(--navy900)' : res.passed ? '#0f6a48' : '#98342b' }}>
            {res.passed == null ? '' : res.passed ? '✓ ' : '✗ '}{t(`${res.score} 分(答对 ${res.right} / ${res.total})`, `${res.score} (${res.right} / ${res.total} right)`)} · {res.passed == null ? t('已记分', 'Scored') : res.passed ? t('通过', 'Passed') : t('没通过,可以再考', 'Not passed — you can retake it')}
          </div>
        ) : qs && qs.map((q, i) => (
          <div key={q.id} style={{ padding: '10px 0', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{i + 1}. {biSplit(q.q).zh} {q.kind === 'multi' && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('(多选)', '(multiple)')}</span>}
              {biSplit(q.q).en && <div style={{ fontWeight: 400, color: 'var(--text2)' }}>{biSplit(q.q).en}</div>}</div>
            {q.options.map((o) => (
              <label key={o.key} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0', cursor: 'pointer' }}>
                <input type={q.kind === 'multi' ? 'checkbox' : 'radio'} name={q.id} checked={(ans[q.id] || []).includes(o.key)} onChange={() => pick(q, o.key)} data-testid="quiz-opt" data-q={i} data-k={o.key} />
                <span>{biSplit(o.text).zh}{biSplit(o.text).en && <span style={{ color: 'var(--text2)' }}> · {biSplit(o.text).en}</span>}</span>
              </label>
            ))}
          </div>
        ))}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{res ? t('关闭', 'Close') : t('取消', 'Cancel')}</button>
          {!res && qs && <button className="btn-navy" onClick={submit} data-testid="quiz-submit">{t('交卷', 'Submit')}</button>}
        </div>
      </div>
    </div>
  );
}
