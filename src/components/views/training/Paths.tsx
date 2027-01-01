'use client';

/* ===== REQ-062 · 路径与评分表 =====
   新人主线(关 0、关 1)、7 条业务路径(各关 2 – 4)、三张评分表、及格线、晋级条件(REQ-085:每个有「下一级」的职位一条)。
   PD / BD 可以编辑;测验题库由 PD / BD 和带教人(Senior PM / PM Director)维护,题目由 Audax 自己出,系统不预置。
   标红:还没出题的测验(这一关过不了,PD / BD 可以把它从关卡里去掉)、一篇文档都没有的板块(这一步自动算完成)。
   REQ-086:业务按钮最后「+ 添加业务」;选中 PD / BD 加的业务时有「改名 / 停用 / 删除」;「读资料」步骤可以选几篇知识库文档。 */
import { EngPathCfg107 } from './EngPathCfg107';
import React, { useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { KB_SECS } from '@/lib/bizMap';
import {
  LEVELS, RUBRIC_KEYS, STEP_KINDS, TRAIN_BIZ_KEYS, bizLabel, bizList, engDirText, engExamText, engMenteesText,
  type Promo, type RubricKey, type StepKind, type TStage, type TStep, type TrainConfig,
} from '@/lib/train';
import { BOOL_OPTIONS, QUESTION_KINDS, type QuestionKind, type QuizQuestion } from '@/lib/training';
import { stageNo } from '@/lib/train';
import { POS_LINES, lineOfPos, posName } from '@/lib/pos085';
import { AssessorsCard, ContentCard, ExitCard } from './Paths068';
import { BehavRubricCard, BehavScorersRow } from './Fix095';
import { card, fieldL, td, th, trainAct, type Bundle } from './shared';
import { BizModal, BizTools } from './Biz086';
import { KbBlocks, LadderCard, SideFoot, SideMods } from './Ladder094';
import { isSideStage, ladderOrder } from '@/lib/ladder094';

const rid = () => Math.random().toString(36).slice(2, 8);

export function QuizEditor({ stepKey, admin, onClose, onSaved }: { stepKey: string; admin: boolean; onClose: () => void; onSaved: () => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [pass, setPass] = useState<string>('');
  const [def, setDef] = useState<number | null>(80);   // REQ-107:工程师的技术摸底没有通过线(null)
  const [name, setName] = useState('');                 // REQ-107:工程师题库显示名字(key 是 eng.dir.xxx,看不懂)
  const [err, setErr] = useState('');
  useEffect(() => {
    fetch(`/api/train/quiz?key=${encodeURIComponent(stepKey)}&full=1`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'error'); return; }
      setQs(j.questions); setPass(j.passScore == null ? '' : String(j.passScore)); setDef(j.defaultPass);
      if (stepKey.startsWith('eng.') && j.step) setName(lang === 'zh' ? j.step.zh : j.step.en || j.step.zh);
    });
  }, [stepKey]);
  const patch = (i: number, up: Partial<QuizQuestion>) => setQs((x) => (x || []).map((q, k) => (k === i ? { ...q, ...up } : q)));
  async function save() {
    const r = await fetch('/api/train/quiz', { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: stepKey, questions: qs, ...(admin ? { passScore: pass === '' ? null : Number(pass) } : {}) }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setToast(j.error || t('保存失败', 'Save failed')); return; }
    setToast(t('题库已保存', 'Quiz saved')); onSaved(); onClose();
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 760, maxHeight: '88vh', overflow: 'auto' }} data-testid="quiz-editor">
        <h2>{t('维护题库', 'Maintain the quiz')} <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 400 }} data-testid="quiz-editor-name">{name || stepKey}</span></h2>
        {err && <div className="login-err">{err}</div>}
        {qs && (
          <>
            {def == null ? <div style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="quiz-editor-nopass">{t('这份测验只记分,不设通过线。', 'This test is scored only — it has no pass mark.')}</div> : (
            <label style={{ ...fieldL, flexDirection: 'row', alignItems: 'center', gap: 8 }}>{t('及格线', 'Pass mark')}
              <input className="in sm" style={{ width: 80 }} type="number" min={0} max={100} value={pass} disabled={!admin} placeholder={String(def)} onChange={(e) => setPass(e.target.value)} />
              <span style={{ fontWeight: 400 }}>{admin ? t(`空 = 用全局的 ${def} 分`, `blank = the global ${def}`) : t('只有 PD / BD 能改', 'PD / BD only')}</span>
            </label>
            )}
            {qs.map((q, i) => (
              <div key={q.id} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 10, marginTop: 10 }} data-testid="qe-q">
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="in sm" style={{ flex: 1 }} value={q.q} placeholder={t('题干', 'Question')} onChange={(e) => patch(i, { q: e.target.value })} data-testid="qe-text" />
                  <select className="in sm" value={q.kind} onChange={(e) => { const kind = e.target.value as QuestionKind; patch(i, { kind, options: kind === 'bool' ? BOOL_OPTIONS : q.options.length ? q.options : [{ key: 'A', text: '' }, { key: 'B', text: '' }], answer: [] }); }}>
                    {QUESTION_KINDS.map(([k, zh, en]) => <option key={k} value={k}>{t(zh, en)}</option>)}
                  </select>
                  <button className="btn-line sm danger" onClick={() => setQs(qs.filter((_, k) => k !== i))}>✕</button>
                </div>
                {q.options.map((o, oi) => (
                  <div key={o.key} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5 }}>
                    <input type={q.kind === 'multi' ? 'checkbox' : 'radio'} name={`qe-${q.id}`} checked={q.answer.includes(o.key)} data-testid="qe-ans" data-i={oi}
                      onChange={() => patch(i, { answer: q.kind === 'multi' ? (q.answer.includes(o.key) ? q.answer.filter((x) => x !== o.key) : [...q.answer, o.key]) : [o.key] })} />
                    <b style={{ width: 16 }}>{o.key}</b>
                    <input className="in sm" style={{ flex: 1 }} value={o.text} disabled={q.kind === 'bool'} data-testid="qe-opt"
                      onChange={(e) => patch(i, { options: q.options.map((x, k) => (k === oi ? { ...x, text: e.target.value } : x)) })} />
                  </div>
                ))}
                {q.kind !== 'bool' && q.options.length < 8 && <button className="btn-line sm" style={{ marginTop: 5 }} onClick={() => patch(i, { options: [...q.options, { key: String.fromCharCode(65 + q.options.length), text: '' }] })}>＋ {t('选项', 'Option')}</button>}
              </div>
            ))}
            <button className="btn-line sm" style={{ marginTop: 10 }} data-testid="qe-add" onClick={() => setQs([...qs, { id: 'q' + rid(), kind: 'single' as QuestionKind, q: '', options: [{ key: 'A', text: '' }, { key: 'B', text: '' }], answer: [] }])}>＋ {t('加一题', 'Add a question')}</button>
          </>
        )}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          {qs && <button className="btn-navy" onClick={save} data-testid="qe-save">{t('保存', 'Save')}</button>}
        </div>
      </div>
    </div>
  );
}

/* REQ-086 ·「读资料」选几篇知识库文档(任何分类都可以;都打开过学员才能勾) */
export function DocPicker({ ids, onChange, note }: { ids: string[]; onChange: (ids: string[]) => void; note?: string }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [docs, setDocs] = useState<{ id: string; title: string; titleEn?: string }[] | null>(null);
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string[]>(ids);
  const start = async () => {
    setSel(ids); setQ(''); setOpen(true);
    if (!docs) {
      const r = await fetch('/api/kb').catch(() => null);
      const j = r?.ok ? await r.json().catch(() => ({})) : {};
      setDocs(((j.docs || []) as { id: string; title: string; titleEn?: string }[]).map((d) => ({ id: d.id, title: d.title, titleEn: d.titleEn })));
    }
  };
  const name = (d: { title: string; titleEn?: string }) => (lang === 'en' && d.titleEn ? d.titleEn : d.title);
  const shown = (docs || []).filter((d) => !q.trim() || `${d.title} ${d.titleEn || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <button className="btn-line sm" data-testid="doc-pick" onClick={start}>📄 {t(`选文档(${ids.length})`, `Documents (${ids.length})`)}</button>
      {open && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="modal" style={{ maxWidth: 560, maxHeight: '84vh', display: 'flex', flexDirection: 'column' }} data-testid="doc-picker">
            <h2>{t('读资料 · 选知识库文档', 'Reading · choose knowledge-base documents')}</h2>
            <div className="msub">{note || t('学员要把选中的每一篇都打开过,才能勾「我读完了」。一篇都不选,这一步在页面顶部标红。', 'Learners must open every chosen document before ticking “I have read it”. With none chosen the step is flagged at the top.')}</div>
            <input className="in" style={{ margin: '8px 0' }} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('搜文档标题', 'Search titles')} data-testid="doc-search" />
            <div style={{ overflow: 'auto', flex: 1, borderTop: '1px solid var(--row-line)' }}>
              {!docs && <div style={{ padding: 12, fontSize: 12.5, color: 'var(--text2)' }}>{t('加载中…', 'Loading…')}</div>}
              {docs && shown.length === 0 && <div style={{ padding: 12, fontSize: 12.5, color: 'var(--text2)' }}>{t('没有找到文档。', 'No documents found.')}</div>}
              {shown.map((d) => (
                <label key={d.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '6px 4px', fontSize: 13, borderBottom: '1px solid var(--row-line2)' }}>
                  <input type="checkbox" data-testid="doc-option" data-title={d.title} checked={sel.includes(d.id)} onChange={() => setSel(sel.includes(d.id) ? sel.filter((x) => x !== d.id) : [...sel, d.id])} />
                  {name(d)}
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <span style={{ fontSize: 12.5, color: 'var(--text2)', marginRight: 'auto' }}>{t(`已选 ${sel.length} 篇`, `${sel.length} selected`)}</span>
              <button className="btn-line" onClick={() => setOpen(false)}>{t('取消', 'Cancel')}</button>
              <button className="btn-navy" data-testid="doc-ok" onClick={() => { onChange(sel); setOpen(false); }}>{t('确定', 'OK')}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function StepEditor({ st, gate, onChange, onRemove }: { st: TStep; gate: boolean; onChange: (s: TStep) => void; onRemove: () => void }) {
  const { lang, t } = useLang();
  const kinds = (Object.keys(STEP_KINDS) as StepKind[]).filter((k) => STEP_KINDS[k].gate === gate);
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '6px 0', borderTop: '1px dashed var(--row-line)' }}>
      <select className="in sm" value={st.kind} onChange={(e) => onChange({ ...st, kind: e.target.value as StepKind })}>
        {kinds.map((k) => <option key={k} value={k}>{STEP_KINDS[k].icon} {lang === 'zh' ? STEP_KINDS[k].zh.split(' · ')[0] : STEP_KINDS[k].en.split(' · ')[0]}</option>)}
      </select>
      <input className="in sm" style={{ flex: 2, minWidth: 180 }} value={st.zh} placeholder={t('中文', 'Chinese')} onChange={(e) => onChange({ ...st, zh: e.target.value })} />
      <input className="in sm" style={{ flex: 2, minWidth: 180 }} value={st.en} placeholder="English" onChange={(e) => onChange({ ...st, en: e.target.value })} />
      {st.kind === 'docset' && (
        <>
          <select className="in sm" value={st.biz || 'cur'} onChange={(e) => onChange({ ...st, biz: e.target.value })}>
            <option value="cur">{t('本路径的业务', 'This track\'s service')}</option>
            <option value="overview">{bizLabel('overview', lang)}</option>
            {TRAIN_BIZ_KEYS.map((k) => <option key={k} value={k}>{bizLabel(k, lang)}</option>)}
          </select>
          <select className="in sm" value={st.sec || 'B'} onChange={(e) => onChange({ ...st, sec: e.target.value })}>
            {KB_SECS.map((x) => <option key={x.key} value={x.key}>{x.key}</option>)}
          </select>
        </>
      )}
      {st.kind === 'doc' && !st.map && <DocPicker ids={st.docIds || []} onChange={(docIds) => onChange({ ...st, docIds })} />}
      {(st.kind === 'present' || st.kind === 'sim') && (
        <select className="in sm" value={st.rubric || 'present'} onChange={(e) => onChange({ ...st, rubric: e.target.value as RubricKey })}>
          {RUBRIC_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
      )}
      {st.kind === 'task' && (
        <select className="in sm" value={st.project || ''} onChange={(e) => onChange({ ...st, project: (e.target.value || undefined) as TStep['project'] })}>
          <option value="">{t('不用关联项目', 'No project')}</option>
          <option value="shadow">{t('关联「跟项目」', 'Shadowed project')}</option>
          <option value="assist">{t('关联「协助」', 'Assisted project')}</option>
          <option value="owner">{t('关联负责的项目', 'Led project')}</option>
        </select>
      )}
      {st.kind === 'task' && !gate && (
        <label style={{ fontSize: 11.5, display: 'flex', gap: 4, alignItems: 'center' }} title={t('例如现场任务:要等有现场才能做,可以先考评估;过关还是要它', 'E.g. an on-site task that has to wait for a site visit: the assessment can be taken first, but the stage still needs it')}>
          <input type="checkbox" checked={!!st.late} onChange={(e) => onChange({ ...st, late: e.target.checked || undefined })} />{t('不卡评估', 'Does not block the assessment')}
        </label>
      )}
      <button className="btn-line sm danger" onClick={onRemove} title={t('从关卡里去掉', 'Remove from the stage')}>✕</button>
    </div>
  );
}

function StageCard({ track, s, b, edit, onEdit, onQuiz, onData }: { track: string; s: TStage; b: Bundle; edit: boolean; onEdit: (s: TStage) => void; onQuiz: (key: string) => void; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  /* REQ-094:业务的关 2 / 3-1 / 3-2 左右两栏 —— 左边业务(原来的学习步骤),右边同时修的管理模块;评估下面是 1 对 1 提问和案例 */
  const side = track !== 'main' && isSideStage(s.id) && !!b.side?.[track]?.[s.id] ? s.id : null;
  /* 通过线(原有的规则,只是写出来):测验的及格分、评分表的平均分和最低分、实操是带教人签核 */
  const passLine = (st: TStep) => (st.kind === 'quiz' ? t(`${st.passScore ?? b.config.pass.quiz} 分及格`, `pass mark ${st.passScore ?? b.config.pass.quiz}`)
    : st.kind === 'present' || st.kind === 'sim' ? t(`平均 ≥ ${b.config.pass.avg} 且没有一项低于 ${b.config.pass.min}`, `average ≥ ${b.config.pass.avg}, no item below ${b.config.pass.min}`)
    : st.kind === 'task' ? t('带教人签核', 'mentor sign-off') : '');
  const key = (st: TStep) => `${track === 'main' ? s.id : `${track}.${s.id}`}.${st.id}`;
  const line = (st: TStep, gate = false) => {
    const k = key(st);
    const noq = b.warn.noquiz.includes(k), empty = b.warn.empty.includes(k);
    return (
      <div key={st.id} data-testid="path-step" data-key={k} style={{ fontSize: 12.5, padding: '3px 0', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span>{STEP_KINDS[st.kind].icon} {lang === 'zh' ? st.zh : st.en || st.zh}</span>
        {st.kind === 'docset' && <span style={{ color: 'var(--text2)' }}>({bizLabel(st.biz === 'cur' ? track : st.biz || '', lang)} · {st.sec})</span>}
        {noq && <span className="badge" data-testid="warn-noquiz" style={{ background: '#fdecea', color: '#98342b' }}>{t('还没出题', 'No questions yet')}</span>}
        {st.kind === 'doc' && Array.isArray(st.docIds) && st.docIds.length > 0 && <span style={{ color: 'var(--text2)' }} data-testid="doc-count">({t(`${st.docIds.length} 篇文档`, `${st.docIds.length} document(s)`)})</span>}
        {empty && <span className="badge" data-testid="warn-empty" style={{ background: '#fdecea', color: '#98342b' }}>{st.kind === 'doc' ? t('还没选文档', 'No documents chosen') : t('空板块', 'Empty section')}</span>}
        {gate && passLine(st) && <span style={{ color: 'var(--text2)', fontSize: 11.5 }} data-testid="pass-line">· {passLine(st)}</span>}
        {st.kind === 'quiz' && b.me.quiz && <button className="btn-line sm" data-testid="quiz-maint" onClick={() => onQuiz(k)}>{t('维护题库', 'Maintain quiz')} ({b.quizInfo[k]?.n || 0})</button>}
      </div>
    );
  };
  return (
    <div data-testid="stage-card" data-track={track} data-sid={s.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', flex: side ? '1 1 100%' : 1, minWidth: 260 }}>
      {edit ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
          <input className="in sm" value={s.zh} onChange={(e) => onEdit({ ...s, zh: e.target.value })} style={{ flex: 1 }} />
          <input className="in sm" value={s.en} onChange={(e) => onEdit({ ...s, en: e.target.value })} style={{ flex: 1 }} placeholder="English" />
          <label style={{ fontSize: 12, display: 'flex', gap: 4, alignItems: 'center' }}>{t('第', 'Day')}<input className="in sm" type="number" style={{ width: 64 }} value={s.dueDay} onChange={(e) => onEdit({ ...s, dueDay: Number(e.target.value) || 1 })} />{t('天', '')}</label>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 4 }}>
          <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{lang === 'zh' ? `关 ${stageNo(s.id)} ${s.zh}` : `Stage ${stageNo(s.id)} ${s.en || s.zh}`}</b>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`建议第 ${s.dueDay} 天`, `by day ${s.dueDay}`)} · {lang === 'zh' ? s.upZh : s.upEn || s.upZh}</span>
        </div>
      )}
      <div className={side ? 'side-cols' : undefined} style={side ? { display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 16 } : undefined}>
        <div data-testid="stage-biz">
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginTop: 4 }}>{side ? t('业务 · 学习步骤', 'Service — learning steps') : t('学习步骤', 'Learning steps')}</div>
          {edit ? s.steps.map((st, i) => <StepEditor key={st.id} st={st} gate={false} onChange={(x) => onEdit({ ...s, steps: s.steps.map((y, k) => (k === i ? x : y)) })} onRemove={() => onEdit({ ...s, steps: s.steps.filter((_, k) => k !== i) })} />) : s.steps.map((st) => line(st))}
          {edit && <button className="btn-line sm" onClick={() => onEdit({ ...s, steps: [...s.steps, { id: rid(), kind: 'doc', zh: '', en: '' }] })}>＋ {t('学习步骤', 'Learning step')}</button>}
        </div>
        {side && <SideMods b={b} biz={track} sid={side} canEdit={b.me.admin && !edit} onData={onData} />}
      </div>
      <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginTop: 6 }}>{side ? t('过关评估和通过线', 'Assessment and pass line') : t('过关评估', 'Assessment')}</div>
      {edit ? s.gate.map((st, i) => <StepEditor key={st.id} st={st} gate onChange={(x) => onEdit({ ...s, gate: s.gate.map((y, k) => (k === i ? x : y)) })} onRemove={() => onEdit({ ...s, gate: s.gate.filter((_, k) => k !== i) })} />) : s.gate.map((st) => line(st, true))}
      {edit && <button className="btn-line sm" onClick={() => onEdit({ ...s, gate: [...s.gate, { id: rid(), kind: 'present', rubric: 'present', zh: '', en: '' }] })}>＋ {t('评估', 'Assessment')}</button>}
      {side && <SideFoot b={b} biz={track} sid={side} />}
    </div>
  );
}

const ENG_TRACK = '__eng';   // REQ-107:「工程师路径」不是一条 PM 的业务路径,只是借这一排 chip 切子页

export default function Paths({ b, onData, focus }: { b: Bundle; onData: (b: Bundle) => void; focus?: string }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const admin = b.me.admin;
  /* REQ-097:知识库文档的「用在」点过来,带 focus = 't-<业务>'(t-main = 新人主线),直接到那条路径 */
  const focusTrack = focus?.startsWith('t-') ? focus.slice(2) : '';
  const [track, setTrack] = useState<string>(focus === 'eng' && b.eng ? ENG_TRACK : focusTrack && (focusTrack === 'main' || b.config.biz[focusTrack]) ? focusTrack : 'main');
  const isEng = track === ENG_TRACK && !!b.eng;   // REQ-107:子页「工程师路径」
  useEffect(() => { if (focusTrack && (focusTrack === 'main' || b.config.biz[focusTrack])) setTrack(focusTrack); }, [focusTrack]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState<TrainConfig>(b.config);
  const [quiz, setQuiz] = useState<string | null>(null);
  const [addBiz, setAddBiz] = useState(false);   // REQ-086
  useEffect(() => { if (!edit) setDraft(b.config); }, [b.config, edit]);
  const xbiz = (b.config.bizx || []).find((x) => x.key === track);   // 选中的是 PD / BD 加的业务
  const save = async (part: string, value: unknown) => {
    const r = await trainAct({ op: 'config', part, value });
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setToast(t('已保存', 'Saved')); return true;
  };
  /* REQ-095:管理行为五项的文字、评分人名单(不是 config 那几块,走自己的操作) */
  const run095 = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setToast(t('已保存', 'Saved')); return true;
  };
  const stages = track === 'main' ? draft.main : draft.biz[track] || [];
  const setStages = (ss: TStage[]) => setDraft((d) => (track === 'main' ? { ...d, main: ss } : { ...d, biz: { ...d.biz, [track]: ss } }));
  const refresh = async () => { const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); };
  /* 顶部标红:板块阅读的空板块 / REQ-086「读资料」还没选文档(key = 业务.关.步骤,新人主线是 关.步骤) */
  const kindOf = (key: string) => {
    const p = key.split('.');
    const [tk, sid, id] = p.length === 3 ? p : ['main', p[0], p[1]];
    const st = (tk === 'main' ? b.config.main : b.config.biz[tk] || []).find((s) => s.id === sid);
    return [...(st?.steps || []), ...(st?.gate || [])].find((x) => x.id === id)?.kind;
  };
  const docEmpty = b.warn.empty.filter((k) => kindOf(k) === 'doc');
  const secEmpty = b.warn.empty.filter((k) => kindOf(k) !== 'doc');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {(b.warn.noquiz.length > 0 || b.warn.empty.length > 0) && admin && (
        <div className="panel" style={{ ...card, background: '#fdecea', color: '#98342b', fontSize: 12.5 }} data-testid="path-warn">
          {b.warn.noquiz.length > 0 && <div>⚠ {t(`${b.warn.noquiz.length} 份测验还没出题 —— 这些关过不了。可以出题,或者在路径里把测验去掉。`, `${b.warn.noquiz.length} quizzes have no questions — those stages cannot be passed. Add questions or remove the quiz.`)}</div>}
          {secEmpty.length > 0 && <div>⚠ {t(`${secEmpty.length} 个板块阅读步骤对应的板块一篇文档都没有(这一步自动算完成)。`, `${secEmpty.length} section-reading steps point at empty sections (they count as done).`)}</div>}
          {/* REQ-086:PD / BD 加的业务,关 2「读资料」还没选文档 */}
          {docEmpty.length > 0 && <div data-testid="warn-doc-empty">⚠ {t(`${docEmpty.length} 个「读资料」步骤还没选文档(${docEmpty.map((k) => bizLabel(k.split('.')[0], 'zh')).join('、')})—— 这一步自动算完成。点业务 →「编辑路径」→「选文档」。`,
            `${docEmpty.length} “Reading” step(s) have no documents yet (${docEmpty.map((k) => bizLabel(k.split('.')[0], 'en')).join(', ')}) — they count as done. Pick the service → Edit → Documents.`)}</div>}
        </div>
      )}
      {/* REQ-094:晋级路线放在最上面;原来在页面最下面的晋级条件挪到它下面(内容和保存方式都没变) */}
      <LadderCard b={b} onData={onData} />
      <PromoCard b={b} admin={admin} save={save} focus={focus === 'promo'} />
      <div className="panel" style={{ ...card, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-testid="path-tracks">
        <button className={`chip ${track === 'main' ? 'active' : ''}`} onClick={() => setTrack('main')} data-testid="path-main">{t('新人主线', 'Main track')}</button>
        {bizList(b.config.bizx || []).map((bz) => (
          <button key={bz.key} className={`chip ${track === bz.key ? 'active' : ''}`} onClick={() => setTrack(bz.key)} data-testid="path-biz" data-biz={bz.key}
            style={bz.off ? { opacity: 0.65 } : undefined}>{lang === 'zh' ? bz.zh : bz.en}{bz.off ? t('(已停用)', ' (disabled)') : ''}</button>
        ))}
        {/* REQ-086:PD / BD 加业务 */}
        {admin && !edit && <button className="chip" style={{ borderStyle: 'dashed' }} data-testid="path-biz-add" onClick={() => setAddBiz(true)}>＋ {t('添加业务', 'Add a service')}</button>}
        {/* REQ-107:子页「工程师路径」(关 E0 – E3、转正的文字、文档、及格线、工程师题库);和上面 PM 的路径是两套 */}
        {b.eng && !edit && <button className={`chip ${isEng ? 'active' : ''}`} style={{ marginLeft: 8 }} onClick={() => setTrack(ENG_TRACK)} data-testid="path-eng">🛠 {t('工程师路径', 'Engineer path')}</button>}
        <div style={{ flex: 1 }} />
        {admin && !edit && !isEng && <button className="btn-line sm" data-testid="path-edit" onClick={() => setEdit(true)}>✎ {t('编辑路径', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => { setEdit(false); setDraft(b.config); }}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="path-save" onClick={async () => { if (await save(track === 'main' ? 'main' : 'biz', track === 'main' ? draft.main : draft.biz)) setEdit(false); }}>{t('保存路径', 'Save')}</button>
        </>}
      </div>
      {isEng && <EngPathCfg107 b={b} onData={onData} />}
      {!isEng && <>
      {admin && xbiz && !edit && <BizTools b={b} x={xbiz} onData={onData} onDeleted={() => setTrack('main')} />}
      {addBiz && <BizModal list={b.config.bizx || []} onClose={() => setAddBiz(false)} onDone={(nb, key) => { onData(nb); setAddBiz(false); setTrack(key); }} />}
      {/* REQ-094:这个业务的关键节点和注意事项 —— 现读知识库(B、D 板块的文档;W 重点注意的条目),不另存 */}
      {track !== 'main' && b.kbNodes?.[track] && <div className="panel" style={card} data-testid="path-kb"><KbBlocks b={b} biz={track} /></div>}
      {track !== 'main' && !b.kbNodes?.[track] && xbiz && <div style={{ fontSize: 12, color: 'var(--text2)', padding: '0 4px' }} data-testid="path-kb-none">{t('这个业务是 PD / BD 后来加的,知识库里没有它的板块,所以这里不显示「关键节点」和「特别要注意」。', 'This service was added by PD / BD and has no sections in the knowledge base, so “Key checkpoints” and “Watch-outs” are not shown here.')}</div>}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {stages.map((s, i) => <StageCard key={s.id} track={track} s={s} b={b} edit={edit} onQuiz={setQuiz} onData={onData} onEdit={(x) => setStages(stages.map((y, k) => (k === i ? x : y)))} />)}
      </div>
      <div className="panel" style={card}>
        <div style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.7 }}>
          {t('规则:关 0、关 1 所有人都一样。关 2 是全业务轮岗 —— 在新人期的人 7 个业务都要过(读 B、C、D + 小测验,到「了解」);关 3 主业务实战(3-1 跟项目、3-2 独立带项目)只走入职定级选的 2 – 3 个主业务,和关 2 同时进行,业务之间互不卡。一关之内学习步骤顺序自由,做完才能约过关评估,评估全部通过才算过关。建议完成时间 = 新人期开始日 + 天数,超过只提醒。最后是出关考核(见下面)。', 'Rules: stages 0 and 1 are the same for everyone. Stage 2 is the rotation — anyone in the induction goes through all 7 services (read B, C, D + a quiz, to reach “Aware”). Stage 3, main services in practice (3-1 shadow a project, 3-2 run a project), covers only the 2 – 3 main services chosen at placement, runs alongside stage 2, and services do not block each other. Within a stage the learning steps can be done in any order; the assessment opens once they are done, and every assessment must pass. Suggested date = induction start + days; overruns only trigger a reminder. The exit assessment (below) comes last.')}
        </div>
      </div>

      <RubricsCard b={b} admin={admin} save={save} />
      {/* REQ-095:第 4 张评分表「管理行为五项」的文字 */}
      <BehavRubricCard b={b} admin={admin} run={run095} />
      {/* REQ-068:出关考核的参数和题库、必修模块 / 案例 / 复盘的内容、带教人和评审人 */}
      <ExitCard b={b} admin={admin} save={save} onQuiz={setQuiz} onData={onData} />
      <ContentCard b={b} admin={admin} save={save} />
      <AssessorsCard b={b} admin={admin} save={save} extra={<BehavScorersRow b={b} admin={admin} run={run095} />} />
      </>}
      {quiz && <QuizEditor stepKey={quiz} admin={admin} onClose={() => setQuiz(null)} onSaved={refresh} />}
    </div>
  );
}

function RubricsCard({ b, admin, save }: { b: Bundle; admin: boolean; save: (part: string, v: unknown) => Promise<boolean> }) {
  const { lang, t } = useLang();
  const [edit, setEdit] = useState(false);
  const [r, setR] = useState(b.config.rubrics);
  const [pass, setPass] = useState(b.config.pass);
  useEffect(() => { if (!edit) { setR(b.config.rubrics); setPass(b.config.pass); } }, [b.config, edit]);
  return (
    <div className="panel clip" data-testid="rubrics">
      <div className="panel-head" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <span className="panel-title">{t('评分表', 'Rubrics')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`每张 4 项,每项 1 – 5 分;平均 ≥ ${b.config.pass.avg} 且没有一项低于 ${b.config.pass.min} 才通过;测验 ${b.config.pass.quiz} 分及格`, `4 items scored 1 – 5; pass = average ≥ ${b.config.pass.avg} and no item below ${b.config.pass.min}; quizzes pass at ${b.config.pass.quiz}`)}</span>
        <div style={{ flex: 1 }} />
        {admin && !edit && <button className="btn-line sm" onClick={() => setEdit(true)} data-testid="rubric-edit">✎ {t('编辑', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="rubric-save" onClick={async () => { if (await save('rubrics', r) && await save('pass', pass)) setEdit(false); }}>{t('保存', 'Save')}</button>
        </>}
      </div>
      {edit && (
        <div style={{ display: 'flex', gap: 10, padding: '10px 16px', flexWrap: 'wrap' }}>
          <label style={fieldL}>{t('平均至少', 'Minimum average')}<input className="in sm" type="number" step="0.1" min={1} max={5} value={pass.avg} data-testid="pass-avg" onChange={(e) => setPass({ ...pass, avg: Number(e.target.value) })} /></label>
          <label style={fieldL}>{t('任何一项不低于', 'No item below')}<input className="in sm" type="number" min={1} max={5} value={pass.min} onChange={(e) => setPass({ ...pass, min: Number(e.target.value) })} /></label>
          <label style={fieldL}>{t('测验及格分', 'Quiz pass mark')}<input className="in sm" type="number" min={0} max={100} value={pass.quiz} onChange={(e) => setPass({ ...pass, quiz: Number(e.target.value) })} /></label>
        </div>
      )}
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{RUBRIC_KEYS.map((k) => <th key={k} style={th}>{edit ? <input className="in sm" value={r[k].zh} onChange={(e) => setR({ ...r, [k]: { ...r[k], zh: e.target.value } })} /> : (lang === 'zh' ? r[k].zh : r[k].en || r[k].zh)}</th>)}</tr></thead>
          <tbody>
            {[0, 1, 2, 3].map((i) => (
              <tr key={i}>{RUBRIC_KEYS.map((k) => (
                <td key={k} style={td}>{edit
                  ? <><input className="in sm" style={{ width: '100%' }} value={r[k].items[i].zh} data-testid="rubric-item" onChange={(e) => setR({ ...r, [k]: { ...r[k], items: r[k].items.map((x, j) => (j === i ? { ...x, zh: e.target.value } : x)) } })} />
                      <input className="in sm" style={{ width: '100%', marginTop: 3 }} value={r[k].items[i].en} placeholder="English" onChange={(e) => setR({ ...r, [k]: { ...r[k], items: r[k].items.map((x, j) => (j === i ? { ...x, en: e.target.value } : x)) } })} /></>
                  : (lang === 'zh' ? r[k].items[i].zh : r[k].items[i].en || r[k].items[i].zh)}</td>
              ))}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PromoCard({ b, admin, save, focus }: { b: Bundle; admin: boolean; save: (part: string, v: unknown) => Promise<boolean>; focus?: boolean }) {
  const { lang, t } = useLang();
  const [edit, setEdit] = useState(false);
  const [ps, setPs] = useState<Promo[]>(b.config.promo);
  useEffect(() => { if (!edit) setPs(b.config.promo); }, [b.config, edit]);
  const name = (v: string) => posName(b.positions, v) || v;
  /* REQ-085:每个有「下一级」的职位一条(原来固定 3 条)。还没填的职位也列出来(显示「还没填」,编辑时可以直接加条件);
     下一级被改成「没有下一级」的职位,原来填的那一条留在配置里不显示(改回来还在)。 */
  /* REQ-105:PM 线的排前面,工程师线的排后面。工程师线的条件是另一套:几个技术方向到哪一级、带过几名工程师线的人、技术测验、手动条件;
     没有 KPI 分数、不看 PM 的能力矩阵(接口保存时也会去掉) */
  /* 每条线里按「下一级」串起来的顺序排(Junior Engineer → Engineer 在 Engineer → Senior Engineer 前面),和上面晋级路线那张卡一样 */
  const slots = POS_LINES.flatMap((l) => ladderOrder(b.positions.filter((p) => lineOfPos(p) === l.key)).map((x) => x.pos).filter((p) => p.next && b.positions.some((x) => x.key === p.next)));
  const isEng = (key: string) => lineOfPos(b.positions.find((p) => p.key === key) || { key }) === 'eng';
  const blank = (from: string, to: string): Promo => ({ id: `${from}-${to}`, from, to, matrix: [], mentees: 0, kpi: null, manual: [], ...(isEng(from) ? { eng: { dirs: [], mentees: 0, exam: false } } : {}) });
  const empty = (p: Promo) => !p.matrix.length && !p.mentees && !p.kpi && !p.manual.length && !(p.eng && (p.eng.dirs.length || p.eng.mentees || p.eng.exam));
  const upFrom = (from: string, p: Promo) => setPs((cur) => (cur.some((x) => x.from === from) ? cur.map((x) => (x.from === from ? p : x)) : [...cur, p]));
  const ref = React.useRef<HTMLDivElement>(null);
  /* REQ-094:挪到晋级路线下面以后默认收起(上面那张表已经显示选中职位的条件);从能力矩阵「去填」过来、或者点了编辑,就展开 */
  const [open, setOpen] = useState(!!focus);
  useEffect(() => { if (focus) { setOpen(true); ref.current?.scrollIntoView({ block: 'start' }); } }, [focus]);
  const shown = open || edit;
  /* 存的时候:这次新加、但一条条件都没填的不存(还是「还没填」) */
  const toSave = () => ps.filter((p) => b.config.promo.some((x) => x.from === p.from) || !empty(p));
  return (
    <div className="panel clip" data-testid="promo-rules" ref={ref}>
      <div className="panel-head" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title">{t('晋级条件', 'Promotion criteria')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('每个有「下一级」的职位一条(下一级在「能力矩阵 → 管理职位」里设)· 系统只显示哪些已满足,不自动晋级', 'One per position that has a next level (set under “Matrix → Manage positions”) · only shows what is met — never promotes automatically')}</span>
        <div style={{ flex: 1 }} />
        {!edit && <button className="btn-line sm" data-testid="promo-toggle" onClick={() => setOpen(!open)}>{open ? t('收起', 'Hide') : t(`展开全部(${slots.length} 条)`, `Show all (${slots.length})`)}</button>}
        {admin && !edit && <button className="btn-line sm" onClick={() => { setEdit(true); setOpen(true); }} data-testid="promo-edit">✎ {t('编辑', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="promo-save" onClick={async () => { if (await save('promo', toSave())) setEdit(false); }}>{t('保存', 'Save')}</button>
        </>}
      </div>
      {shown && slots.map((slot) => {
        const found = ps.find((x) => x.from === slot.key);
        const p = found || blank(slot.key, slot.next!);
        const up = (_i: number, np: Promo) => upFrom(slot.key, np);
        const i = 0;
        const todo = !found || (!b.config.promo.some((x) => x.from === slot.key) && empty(p));
        const eng = isEng(slot.key);
        const e = p.eng || { dirs: [], mentees: 0, exam: false };
        const upE = (ne: NonNullable<Promo['eng']>) => upFrom(slot.key, { ...p, matrix: [], mentees: 0, kpi: null, eng: ne });
        const manualTag = <span style={{ color: 'var(--text2)' }}>({t('PD / BD 手动勾', 'ticked by PD / BD')})</span>;
        return (
        <div key={slot.key} data-testid="promo-rule" data-from={slot.key} data-line={eng ? 'eng' : 'pm'} data-state={todo ? 'todo' : 'ok'} style={{ padding: '10px 16px', borderTop: '1px solid var(--row-line)', fontSize: 12.5 }}>
          <b>{name(slot.key)} → {name(slot.next!)}</b>
          <span className="badge" style={{ marginLeft: 8, background: eng ? '#e6f2ec' : '#e7effa', color: eng ? '#0f6a48' : '#2c5aa0', fontSize: 11 }}>{eng ? t('工程师线', 'Engineer line') : t('PM 线', 'PM line')}</span>
          {todo && !edit && <span className="badge" style={{ marginLeft: 8, background: '#fbf0dc', color: '#a8690b', fontSize: 11 }}>{t('还没填', 'Not set')}</span>}
          {todo && !edit && <div style={{ color: 'var(--text2)', marginTop: 4 }}>{t('还没设置晋级条件。这个职位的人在能力矩阵里显示「还没设置晋级条件」。点右上「编辑」来填。', 'No promotion criteria yet — people in this position see “No promotion criteria yet” in the matrix. Click “Edit” to fill them in.')}</div>}
          {/* 工程师线:技术方向、带过的工程师、技术测验 */}
          {eng && e.dirs.map((r, j) => (
            <div key={`d${j}`} data-testid="promo-eng-dir" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
              <span>·</span>
              {edit ? (
                <>
                  <span>{t('技术方向里至少', 'At least')}</span>
                  <input className="in sm" type="number" min={1} max={20} style={{ width: 50 }} value={r.need} data-testid="promo-eng-need" onChange={(ev) => upE({ ...e, dirs: e.dirs.map((x, jj) => (jj === j ? { ...x, need: Number(ev.target.value) || 1 } : x)) })} />
                  <span>{t('个到', 'technical direction(s) at')}</span>
                  <select className="in sm" value={r.level} data-testid="promo-eng-level" onChange={(ev) => upE({ ...e, dirs: e.dirs.map((x, jj) => (jj === j ? { ...x, level: Number(ev.target.value) as never } : x)) })}>
                    {LEVELS.filter((l) => l.v > 0).map((l) => <option key={l.v} value={l.v}>{lang === 'zh' ? l.zh : l.en}</option>)}
                  </select>
                  <button className="btn-line sm danger" onClick={() => upE({ ...e, dirs: e.dirs.filter((_, jj) => jj !== j) })}>✕</button>
                </>
              ) : <span>{engDirText(r, lang)} <span style={{ color: 'var(--text2)' }} data-testid="promo-eng-auto">({t('按工程师能力矩阵自动算', 'counted from the engineer matrix')})</span></span>}
            </div>
          ))}
          {eng && edit && e.dirs.length < 4 && <button className="btn-line sm" style={{ marginTop: 4 }} data-testid="promo-eng-add" onClick={() => upE({ ...e, dirs: [...e.dirs, { level: 3, need: 1 }] })}>＋ {t('技术方向条件', 'Technical-direction condition')}</button>}
          {eng && (e.mentees > 0 || edit) && (
            <div style={{ marginTop: 4 }} data-testid="promo-eng-mentees">· {edit
              ? <>{t('带过工程师线的人(名下带教的)至少', 'Has mentored at least')} <input className="in sm" type="number" min={0} max={10} style={{ width: 50 }} value={e.mentees} onChange={(ev) => upE({ ...e, mentees: Number(ev.target.value) || 0 })} /> {t('名(0 = 不要求;系统自动算)', 'on the engineer line (0 = not required; counted automatically)')}</>
              : <>{engMenteesText(e.mentees, lang)} <span style={{ color: 'var(--text2)' }}>({t('系统自动算', 'counted automatically')})</span></>}</div>
          )}
          {!eng && p.matrix.map((r, j) => (
            <div key={j} style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 4 }}>
              <span>·</span>
              {edit ? (
                <>
                  {/* REQ-086:PD / BD 加的业务也能选(停用了的只在已经选了时出现) */}
                  {[...TRAIN_BIZ_KEYS, ...(b.config.bizx || []).filter((x) => !x.off || r.bizs.includes(x.key)).map((x) => x.key)].map((k) => (
                    <label key={k} style={{ display: 'flex', gap: 3, alignItems: 'center' }}>
                      <input type="checkbox" checked={r.bizs.includes(k)} onChange={() => up(i, { ...p, matrix: p.matrix.map((x, jj) => (jj === j ? { ...x, bizs: x.bizs.includes(k) ? x.bizs.filter((y) => y !== k) : [...x.bizs, k] } : x)) })} />
                      {bizLabel(k, lang)}
                    </label>
                  ))}
                  <span>{t('至少', 'at least')}</span>
                  <input className="in sm" type="number" min={1} max={TRAIN_BIZ_KEYS.length + (b.config.bizx || []).length} style={{ width: 50 }} value={r.need} onChange={(e) => up(i, { ...p, matrix: p.matrix.map((x, jj) => (jj === j ? { ...x, need: Number(e.target.value) || 1 } : x)) })} />
                  <span>{t('个到', 'at')}</span>
                  <select className="in sm" value={r.level} onChange={(e) => up(i, { ...p, matrix: p.matrix.map((x, jj) => (jj === j ? { ...x, level: Number(e.target.value) as never } : x)) })}>
                    {LEVELS.filter((l) => l.v > 0).map((l) => <option key={l.v} value={l.v}>{lang === 'zh' ? l.zh : l.en}</option>)}
                  </select>
                  <button className="btn-line sm danger" onClick={() => up(i, { ...p, matrix: p.matrix.filter((_, jj) => jj !== j) })}>✕</button>
                </>
              ) : (
                <span>{r.bizs.map((k) => bizLabel(k, lang)).join(' / ')}{r.need < r.bizs.length ? t(` 中至少 ${r.need} 个`, ` — at least ${r.need}`) : ''}「{LEVELS[r.level][lang === 'zh' ? 'zh' : 'en']}」</span>
              )}
            </div>
          ))}
          {!eng && edit && <button className="btn-line sm" style={{ marginTop: 4 }} onClick={() => up(i, { ...p, matrix: [...p.matrix, { bizs: [], level: 3, need: 1 }] })}>＋ {t('能力条件', 'Matrix condition')}</button>}
          <div style={{ marginTop: 4 }}>
            {!eng && (p.mentees > 0 || edit) ? <span>· {t('带教新人走完新人期', 'Mentees through the induction')}: {edit ? <input className="in sm" type="number" min={0} max={10} style={{ width: 50 }} value={p.mentees} onChange={(e) => up(i, { ...p, mentees: Number(e.target.value) || 0 })} /> : p.mentees}</span> : null}
          </div>
          {!eng && (p.kpi || edit) && (
            <div style={{ marginTop: 4 }}>· {t('季度项目分值', 'Quarterly project score')} ≥ {edit
              ? <><input className="in sm" type="number" style={{ width: 60 }} value={p.kpi?.min ?? ''} onChange={(e) => up(i, { ...p, kpi: e.target.value === '' ? null : { min: Number(e.target.value), quarters: p.kpi?.quarters || 2 } })} /> × <input className="in sm" type="number" style={{ width: 50 }} value={p.kpi?.quarters ?? 2} onChange={(e) => up(i, { ...p, kpi: { min: p.kpi?.min ?? 60, quarters: Number(e.target.value) || 2 } })} /> {t('个季度', 'quarters')}</>
              : <>{p.kpi?.min} · {t(`连续 ${p.kpi?.quarters} 个季度(KPI 看板的季度项目分值,看最近已结束的季度)`, `${p.kpi?.quarters} quarters in a row (KPI board quarterly project score, latest finished quarters)`)}</>}
            </div>
          )}
          {p.manual.map((m, j) => (
            <div key={m.id} style={{ marginTop: 4, display: 'flex', gap: 6, alignItems: 'center' }}>· {edit
              ? <><input className="in sm" value={m.zh} onChange={(e) => up(i, { ...p, manual: p.manual.map((x, jj) => (jj === j ? { ...x, zh: e.target.value } : x)) })} /><input className="in sm" value={m.en} placeholder="English" onChange={(e) => up(i, { ...p, manual: p.manual.map((x, jj) => (jj === j ? { ...x, en: e.target.value } : x)) })} /><button className="btn-line sm danger" onClick={() => up(i, { ...p, manual: p.manual.filter((_, jj) => jj !== j) })}>✕</button></>
              : <>{lang === 'zh' ? m.zh : m.en || m.zh} <span style={{ color: 'var(--text2)' }}>({t('PD / BD 手动勾', 'ticked by PD / BD')})</span></>}</div>
          ))}
          {edit && <button className="btn-line sm" style={{ marginTop: 4 }} onClick={() => up(i, { ...p, manual: [...p.manual, { id: rid(), zh: '', en: '' }] })}>＋ {t('手动条件', 'Manual condition')}</button>}
          {/* 技术测验排在手动条件后面:和附录 B、晋级路线页、成长档案里的顺序一样 */}
          {eng && (e.exam || edit) && (
            <div style={{ marginTop: 4 }} data-testid="promo-eng-exam">· {edit
              ? <label style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={e.exam} onChange={(ev) => upE({ ...e, exam: ev.target.checked })} />{engExamText(lang)}</label>
              : <>{engExamText(lang)} {manualTag}</>}</div>
          )}
        </div>
        );
      })}
      {shown && slots.length === 0 && <div style={{ padding: '14px 16px', fontSize: 12.5, color: 'var(--text2)' }}>{t('没有职位设了「下一级」。', 'No position has a next level.')}</div>}
    </div>
  );
}
