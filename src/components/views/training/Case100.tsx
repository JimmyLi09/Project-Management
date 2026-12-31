'use client';

/* ===== REQ-100 · 成长档案里直接给管理案例题打分、填结果 =====
   成长档案的「管理测评」块(在职测评)和「入职定级」块里的管理案例题那一步,按状态多一个按钮:
     已提交、待打分 →「打分」(另有「看他的回答」,先看再决定打不打);
     已打分、结果待填 →「填结果」(在职测评:就在这里选要修的模块、学习期;入职定级:回到「入职定级」那一步);
     都做完 →「看打分」。
   打分面板、结果表单、看打分用的都是「待我评估」「入职定级」页签里现有的那几个组件(CaseScoreForm / PlaceForm / CaseResult),
   规则一个不变:五问都打才能保存;定级结果保存(或这次测评结束)以后分数不能再改;不到 2 分的问预选模块。
   这个组件只画给能给他打分的人(带教人、PD / BD);本人看到的还是原来的 MyReviews(没有评分细则)。 */
import React, { useEffect, useRef, useState } from 'react';
import { useLang } from '@/lib/i18n';
import type { PlaceView } from '@/lib/place093';
import { CaseResult, CaseScoreForm, PlaceForm } from './Place093';
import type { Bundle } from './shared';

type Run = (body: Record<string, unknown>) => Promise<boolean>;
export type Open100 = '' | 'score' | 'answers' | 'result' | 'view';

/* 现在该出哪个主按钮 */
export function mainAction(pv: PlaceView): Open100 {
  if (pv.case.state === 'submitted' && pv.status === 'open') return 'score';
  if (pv.case.state === 'scored' && pv.status === 'open') return 'result';
  if (pv.case.state === 'scored') return 'view';
  return '';
}

export function CaseBox100({ pv, b, run, auto, onPlace }: { pv: PlaceView; b: Bundle; run: Run; auto?: Open100; onPlace: () => void }) {
  const { lang, t } = useLang();
  const cases = b.place.cases;
  const main = mainAction(pv);
  const entry = pv.kind === 'entry';
  const [open, setOpen] = useState<Open100>('');
  const ref = useRef<HTMLDivElement>(null);
  /* 从提醒点过来(网址带 #score / #result):面板已经打开,并滚到这里。只在进来的那一次做 */
  const did = useRef(false);
  useEffect(() => {
    if (did.current || !auto) return;
    const want: Open100 = auto === 'score' && main === 'score' ? 'score' : auto === 'result' && main === 'result' && !entry ? 'result' : '';
    if (!want) return;
    did.current = true;
    setOpen(want);
    window.setTimeout(() => ref.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 60);
  }, [auto, main, entry]);
  /* 状态变了(打完分、填完结果):当前打开的面板不再适用就收起来 */
  useEffect(() => {
    setOpen((cur) => ((cur === 'score' && pv.case.state !== 'submitted' && pv.case.state !== 'scored') || (cur === 'result' && main !== 'result') || (cur === 'answers' && pv.case.state !== 'submitted') ? '' : cur));
  }, [pv.case.state, main]);
  if (!main || !cases) return null;
  const toggle = (k: Open100) => setOpen(open === k ? '' : k);
  const modName = (id: string) => { const m = b.config.mods?.find((x) => x.id === id); return m ? `${id} ${lang === 'zh' ? m.zh : m.en || m.zh}` : id; };
  return (
    <div ref={ref} data-testid="pf-case-box" data-kind={pv.kind} data-review={pv.review ?? ''} data-main={main} data-open={open} style={{ display: 'flex', flexDirection: 'column', gap: 6, scrollMarginTop: 12, minWidth: 0 }}>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {main === 'score' && <button type="button" className="btn-navy sm" data-testid="pf-case-score" onClick={() => toggle('score')}>{open === 'score' ? t('收起', 'Hide') : `✍️ ${t('打分', 'Score')}`}</button>}
        {main === 'score' && <button type="button" className="btn-line sm" data-testid="pf-case-answers" onClick={() => toggle('answers')}>{open === 'answers' ? t('收起回答', 'Hide the answers') : t('看他的回答', 'Read the answers')}</button>}
        {main === 'result' && <button type="button" className="btn-navy sm" data-testid="pf-case-result" onClick={() => (entry ? onPlace() : toggle('result'))}>{open === 'result' ? t('收起', 'Hide') : entry ? `${t('填结果', 'Record the result')} →` : t('填结果', 'Record the result')}</button>}
        {(main === 'result' || main === 'view') && <button type="button" className="btn-line sm" data-testid="pf-case-view" onClick={() => toggle('view')}>{open === 'view' ? t('收起', 'Hide') : t('看打分', 'See the scores')}</button>}
        {main === 'result' && entry && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('入职定级的结果在「入职定级」那一步填', 'The placement result is recorded in the Placement step')}</span>}
      </div>
      {open === 'answers' && <div data-testid="pf-case-answers-box" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', background: '#fff' }}><CaseResult c={pv.case} /></div>}
      {open === 'score' && (
        <div data-testid="pf-case-score-box" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '4px 12px 12px', background: '#fff' }}>
          <CaseScoreForm pv={pv} cases={cases} b={b} run={async (body) => { const ok = await run(body); if (ok) setOpen(''); return ok; }} />
        </div>
      )}
      {open === 'result' && !entry && (
        <div data-testid="pf-case-result-box" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '4px 12px 12px', background: '#fff' }}>
          <PlaceForm pv={pv} b={b} run={async (body) => { const ok = await run(body); if (ok) setOpen(''); return ok; }} />
        </div>
      )}
      {open === 'view' && (
        <div data-testid="pf-case-view-box" style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', background: '#fff' }}>
          <CaseResult c={pv.case} rubric={cases.rubric} />
          {(pv.case.weak || []).length > 0 && <div style={{ fontSize: 12, color: '#a8690b', marginTop: 4 }} data-testid="pf-case-weak">{t('弱项对应的模块:', 'Modules for the weak items: ')}{pv.case.weak!.map(modName).join(lang === 'zh' ? '、' : ', ')}</div>}
          {/* 规则不变:这一次还没结束以前可以重新打分(和「入职定级」页签里一样) */}
          {pv.status === 'open' && <button type="button" className="btn-line sm" style={{ marginTop: 8 }} data-testid="pf-case-rescore" onClick={() => setOpen('score')}>{t('重新打分', 'Score again')}</button>}
        </div>
      )}
    </div>
  );
}
