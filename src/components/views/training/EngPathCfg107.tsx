'use client';

/* ===== REQ-107 ·「路径与评分表」的子页「工程师路径」(只有 PD / BD) =====
   能改:每一关、每一步的文字(中、英)、建议时间、过关结果、两条及格线(产品基础测验、转正笔试)、每个技术方向挂哪些知识库文档。
   不能改:关和步骤的个数(增减关不在这里)。「恢复出厂」= 文字、时间、及格线回到附录 D;每个方向挂的文档不动。
   下面是工程师题库:技术摸底 1 份、每个技术方向 1 份产品基础、转正笔试 1 份 —— 和 PM 的题库同一套上传、预览、保存、备份(REQ-084)。 */
import React, { useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { activeDirs, dirLabel } from '@/lib/eng106';
import { ENG_BANK_EXAM, ENG_BANK_PLACE, eStageName, isDefaultEngPath, type EStageDef, type EngPathCfg } from '@/lib/path107';
import { BankBackups, BankUploadButtons } from './BankUpload';
import { DocPicker, QuizEditor } from './Paths';
import { PickTable108 } from './Picks108';
import { td, th, trainAct, type Bundle } from './shared';

const RED = '#98342b';
const lab: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: 'var(--text2)' };

export function EngPathCfg107({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const eng = b.eng;
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<EngPathCfg | null>(eng?.cfg || null);
  const [ask, setAsk] = useState(false);
  const [quiz, setQuiz] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [titles, setTitles] = useState<Record<string, string>>({});
  const cfgKey = JSON.stringify(eng?.cfg || null);
  useEffect(() => { if (!edit && eng) setDraft(eng.cfg); }, [cfgKey, edit]);   // eslint-disable-line react-hooks/exhaustive-deps
  /* 挂的文档只存 id;标题现读知识库(只为了在这一页上显示名字) */
  useEffect(() => {
    fetch('/api/kb').then(async (r) => {
      if (!r.ok) return;
      const j = await r.json().catch(() => ({}));
      setTitles(Object.fromEntries(((j.docs || []) as { id: string; title: string; titleEn?: string }[]).map((x) => [x.id, lang === 'en' && x.titleEn ? x.titleEn : x.title])));
    }).catch(() => undefined);
  }, [lang, cfgKey]);
  if (!eng || !draft) return null;
  const admin = b.me.admin;
  const run = async (body: Record<string, unknown>, ok: string) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setToast(ok);
    return true;
  };
  const refresh = async () => { const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); setTick((x) => x + 1); };
  const setStage = (id: string, up: Partial<EStageDef>) => setDraft((d) => (d ? { ...d, stages: d.stages.map((s) => (s.id === id ? { ...s, ...up } : s)) } : d));
  const setStep = (sid: string, id: string, up: { zh?: string; en?: string }) =>
    setDraft((d) => (d ? { ...d, stages: d.stages.map((s) => (s.id === sid ? { ...s, steps: s.steps.map((x) => (x.id === id ? { ...x, ...up } : x)) } : s)) } : d));
  const dirs = activeDirs(eng.dirs);
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const two = (zh: string, en: string, onZh: (v: string) => void, onEn: (v: string) => void, id: string, key?: string) => (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 6 }}>
      <input className="in sm" value={zh} onChange={(e) => onZh(e.target.value)} placeholder={t('中文', 'Chinese')} data-testid={`eng-cfg-${id}-zh`} data-id={key} />
      <input className="in sm" value={en} onChange={(e) => onEn(e.target.value)} placeholder={t('英文', 'English')} data-testid={`eng-cfg-${id}-en`} data-id={key} />
    </div>
  );
  const passOf = (key: string) => (key === ENG_BANK_PLACE ? null : key === ENG_BANK_EXAM ? eng.cfg.pass.exam : eng.cfg.pass.quiz);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="eng-cfg" data-default={isDefaultEngPath(eng.cfg) ? '1' : '0'}>
      {/* REQ-108:最上面是勾选表 ——「PM 的内容,工程师要不要做」(只有 PD / BD 拿得到数据) */}
      <PickTable108 b={b} onData={onData} />
      <div className="panel clip">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('工程师路径 · 关 E0 – E3、转正', 'Engineer path · Stages E0 – E3 and confirmation')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: '1 1 240px' }}>{t('职位级别在工程师线上的人,新人期走这条路径。能改文字、建议时间、及格线和每个方向的文档;不能增减关。', 'People on an engineer-line position follow this path during their induction. Wording, suggested times, pass marks and documents per direction can be changed; stages cannot be added or removed.')}</span>
          {admin && !edit && <button className="btn-line sm" data-testid="eng-cfg-edit" onClick={() => setEdit(true)}>✎ {t('编辑', 'Edit')}</button>}
          {admin && !edit && <button className="btn-line sm" data-testid="eng-cfg-reset" onClick={() => setAsk(true)}>↺ {t('恢复出厂', 'Restore defaults')}</button>}
          {admin && edit && <>
            <button className="btn-line sm" onClick={() => { setEdit(false); setDraft(eng.cfg); }}>{t('取消', 'Cancel')}</button>
            <button className="btn-navy sm" data-testid="eng-cfg-save" onClick={async () => { if (await run({ op: 'engCfg', value: { stages: draft.stages, pass: draft.pass } }, t('已保存', 'Saved'))) setEdit(false); }}>{t('保存', 'Save')}</button>
          </>}
        </div>
        {ask && (
          <div style={{ padding: '10px 18px', background: '#fdf3dc', color: '#8a5a00', fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid="eng-cfg-reset-ask">
            <span style={{ flex: '1 1 240px' }}>{t('每一关、每一步的文字、建议时间和两条及格线回到出厂的内容;每个方向挂的文档、题库、每个人的记录都不动。', 'Stage and step wording, suggested times and both pass marks go back to the defaults; linked documents, question banks and everyone’s records are left alone.')}</span>
            <button className="btn-navy sm" data-testid="eng-cfg-reset-ok" onClick={async () => { if (await run({ op: 'engCfgReset' }, t('已恢复出厂', 'Defaults restored'))) setAsk(false); }}>{t('恢复出厂', 'Restore defaults')}</button>
            <button className="btn-line sm" onClick={() => setAsk(false)}>{t('取消', 'Cancel')}</button>
          </div>
        )}
        {(edit ? draft : eng.cfg).stages.map((s) => (
          <div key={s.id} data-testid="eng-cfg-stage" data-id={s.id} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {edit ? (
              <>
                <span style={lab}>{s.id === 'ex' ? t('名字', 'Name') : t(`关 ${s.id.toUpperCase()} 的名字`, `Stage ${s.id.toUpperCase()} name`)}</span>
                {two(s.zh, s.en, (v) => setStage(s.id, { zh: v }), (v) => setStage(s.id, { en: v }), 'name', s.id)}
                <span style={lab}>{t('建议时间', 'Suggested time')}</span>
                {two(s.whenZh, s.whenEn, (v) => setStage(s.id, { whenZh: v }), (v) => setStage(s.id, { whenEn: v }), 'when', s.id)}
                <span style={lab}>{t('步骤', 'Steps')}</span>
                {s.steps.map((x) => <div key={x.id}>{two(x.zh, x.en, (v) => setStep(s.id, x.id, { zh: v }), (v) => setStep(s.id, x.id, { en: v }), 'step', `${s.id}.${x.id}`)}</div>)}
                <span style={lab}>{t('过关结果', 'Outcome')}</span>
                {two(s.resultZh, s.resultEn, (v) => setStage(s.id, { resultZh: v }), (v) => setStage(s.id, { resultEn: v }), 'result', s.id)}
              </>
            ) : (
              <>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <b style={{ fontSize: 13.5, color: 'var(--navy900)' }} data-testid="eng-cfg-stage-name">{eStageName(s, lang)}</b>
                  <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="eng-cfg-when">{L(s.whenZh, s.whenEn)}</span>
                </div>
                <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13, lineHeight: 1.7 }}>
                  {s.steps.map((x) => <li key={x.id} data-testid="eng-cfg-step" data-id={`${s.id}.${x.id}`} style={{ overflowWrap: 'anywhere' }}>{L(x.zh, x.en)}</li>)}
                </ol>
                <div style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="eng-cfg-result">{t('过关结果:', 'Outcome: ')}{L(s.resultZh, s.resultEn)}</div>
              </>
            )}
          </div>
        ))}
        <div style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }} data-testid="eng-cfg-pass">
          <b>{t('及格线', 'Pass marks')}</b>
          {(['quiz', 'exam'] as const).map((k) => (
            <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {k === 'quiz' ? t('产品基础测验', 'Product basics quiz') : t('转正笔试', 'Confirmation exam')}
              {edit
                ? <input className="in sm" style={{ width: 70 }} type="number" min={1} max={100} value={draft.pass[k]} data-testid={`eng-cfg-pass-${k}`}
                    onChange={(e) => setDraft((d) => (d ? { ...d, pass: { ...d.pass, [k]: e.target.value === '' ? 0 : Number(e.target.value) } } : d))} />
                : <b data-testid={`eng-cfg-pass-${k}`}>{eng.cfg.pass[k]}</b>}
              {t('分', '')}
            </label>
          ))}
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('技术摸底只记分,不设通过线。', 'The placement test is scored only — it has no pass mark.')}</span>
        </div>
      </div>

      <div className="panel clip" data-testid="eng-cfg-docs">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('关 E1 · 每个方向读哪些知识库文档', 'Stage E1 · documents to read per direction')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('没挂文档的方向显示「还没有挂文档」,不挡过关', 'A direction with none shows “No documents linked yet”; it does not block the stage')}</span>
        </div>
        {dirs.map((x) => {
          const ids = eng.cfg.docs[x.key] || [];
          return (
            <div key={x.key} data-testid="eng-cfg-doc-row" data-dir={x.key} data-n={ids.length} style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <b style={{ fontSize: 13, minWidth: 90 }}>{dirLabel(eng.dirs, x.key, lang)}</b>
              <span style={{ flex: '1 1 200px', minWidth: 0, fontSize: 12.5, color: ids.length ? 'var(--text)' : 'var(--text2)', overflowWrap: 'anywhere' }}>
                {ids.length ? ids.map((id) => titles[id] || t('(已不在知识库里)', '(no longer in the knowledge base)')).join(' · ') : t('还没有挂文档', 'No documents linked yet')}
              </span>
              {admin && <DocPicker ids={ids} note={t('学员在关 E1 里看到这几篇,读完勾「都读完了」。一篇都不挂:这一步显示「还没有挂文档」,不挡过关。', 'Learners see these in Stage E1 and tick “I have read them all”. With none linked the step shows “No documents linked yet” and does not block the stage.')}
                onChange={(next) => run({ op: 'engCfg', value: { docs: { ...eng.cfg.docs, [x.key]: next } } }, t('已保存', 'Saved'))} />}
            </div>
          );
        })}
      </div>

      <div className="panel clip" data-testid="eng-banks">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('工程师题库', 'Engineer question banks')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: '1 1 240px' }}>{t('技术摸底 1 份、每个技术方向 1 份产品基础、转正笔试 1 份;新加技术方向会自动多一份空的。题目由 PD / BD 上传。', 'One placement test, one product-basics bank per technical direction, one confirmation exam; a new direction adds an empty bank. PD / BD upload the questions.')}</span>
          {admin && <BankUploadButtons onSaved={refresh} />}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 480 }} data-testid="eng-bank-table">
            <thead><tr><th style={th}>{t('题库', 'Bank')}</th><th style={th}>{t('现在几题', 'Questions')}</th><th style={th}>{t('及格线', 'Pass mark')}</th><th style={th} /></tr></thead>
            <tbody>
              {eng.banks.map((k) => (
                <tr key={k.key} data-testid="eng-bank-row" data-key={k.key} data-n={k.n}>
                  <td style={td}>{L(k.zh, k.en)}{k.off && <span style={{ color: 'var(--text2)' }}>{t('(方向已停用)', ' (direction disabled)')}</span>}</td>
                  <td style={{ ...td, fontWeight: 700, color: k.n ? 'var(--text)' : RED }} className="tnum">{k.n}{!k.n && <span style={{ fontWeight: 400 }}> · {t('题库还没有题', 'The question bank is empty')}</span>}</td>
                  <td style={{ ...td, color: 'var(--text2)' }}>{passOf(k.key) == null ? t('只记分', 'scored only') : passOf(k.key)}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{b.me.quiz && <button className="btn-line sm" data-testid="eng-bank-maint" data-key={k.key} onClick={() => setQuiz(k.key)}>{t('维护题库', 'Maintain')}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {admin && <BankBackups tick={`${tick}|${eng.banks.map((k) => `${k.key}:${k.n}`).join(',')}`} onRestored={refresh} />}
      </div>
      {quiz && <QuizEditor stepKey={quiz} admin={admin} onClose={() => setQuiz(null)} onSaved={refresh} />}
    </div>
  );
}
