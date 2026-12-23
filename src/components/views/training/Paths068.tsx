'use client';

/* ===== REQ-068 ·「路径与评分表」里新加的三块(PD / BD 可改,别人只读)=====
   - 出关考核:没有个人计划时的默认学习期(原来叫「新人期共几周」,REQ-092 改名,存的还是同一个数)、综合笔试抽几题 / 限时 / 及格分、案例评审人数、复盘及格平均分;题库各有几题 + 导入题库(68 题)
   - 必修模块 / 综合案例演练 / 实战复盘的内容和评分表(演练题、答案与评分要点只有 PD / BD、带教人、评审人看得到)
   - 带教人和评审人名单(空 = 默认规则) */
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useGone, useStore } from '../../store';
import { liveOnly } from '@/lib/gone088';
import Markdown from '../../Markdown';
import { TRAIN_BIZ_KEYS, bizLabel } from '@/lib/train';
import { BANK_SETS, bankKeyOf, examTotal } from '@/lib/train068';
import type { Assessors, ExitCfg, RubricX, TModule } from '@/lib/train068cfg';
import { G_BANK_NAME } from '@/lib/train084';
import { BankBackups, BankUploadButtons } from './BankUpload';
import { card, fieldL, td, th, trainAct, type Bundle } from './shared';

type Save = (part: string, v: unknown) => Promise<boolean>;
const RED = '#98342b';

/* ── 出关考核的参数 + 题库 ── */
export function ExitCard({ b, admin, save, onQuiz, onData }: { b: Bundle; admin: boolean; save: Save; onQuiz: (key: string) => void; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const cfg = b.config.exit;
  const [edit, setEdit] = useState(false);
  const [d, setD] = useState({ weeks: cfg.weeks, ...cfg.exam, reviewers: cfg.case.reviewers, avg: cfg.retro.avg });
  const start = () => { setD({ weeks: cfg.weeks, ...cfg.exam, reviewers: cfg.case.reviewers, avg: cfg.retro.avg }); setEdit(true); };
  const num = (k: keyof typeof d, label: string, min: number, max: number, step = 1) => (
    <label style={fieldL}>{label}
      <input className="in sm" type="number" min={min} max={max} step={step} style={{ width: 110 }} value={d[k]} data-testid={`exit-${k}`} onChange={(e) => setD({ ...d, [k]: Number(e.target.value) })} />
    </label>
  );
  const setName = (s: string) => (s === 'G' ? t(G_BANK_NAME.zh, G_BANK_NAME.en) : bizLabel(s, lang));
  /* REQ-084:上传 / 恢复之后重新取一遍培训数据,下面「最近一次上传前的版本」也跟着刷新 */
  const [bakTick, setBakTick] = useState(0);
  const refresh = async () => { const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); setBakTick((x) => x + 1); };
  async function importBank() {
    const r = await trainAct({ op: 'importBank' });
    if (!r.ok) { setToast(r.error); return; }
    onData(r.data);
    const res = r.data.result as { imported: string[]; skipped: string[] };
    setToast(res.imported.length
      ? t(`已导入 ${res.imported.length} 份题库${res.skipped.length ? `;${res.skipped.length} 份已经有题,没有动` : ''}`, `${res.imported.length} bank(s) imported${res.skipped.length ? `; ${res.skipped.length} already had questions and were left alone` : ''}`)
      : t('每一份都已经有题,没有改动', 'Every bank already has questions — nothing changed'));
  }
  const allEmpty = BANK_SETS.every((s) => !(b.bank[bankKeyOf(s)] || 0));
  return (
    <div className="panel clip" data-testid="exit-settings">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('出关考核', 'Exit assessment')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('前置条件:7 个业务都到「了解」、主业务都到「可协助」、至少 1 个「可独立」、管理模块 M0、M3、M5、M7 通过', 'Prerequisites: all 7 services at “Aware”, main services at “Can assist”, at least one “Independent”, management modules M0, M3, M5 and M7 passed')}</span>
        <div style={{ flex: 1 }} />
        {admin && !edit && <button className="btn-line sm" data-testid="exit-edit" onClick={start}>✎ {t('编辑', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="exit-save" onClick={async () => {
            const next: ExitCfg = { ...cfg, weeks: d.weeks, exam: { nG: d.nG, nBiz: d.nBiz, minutes: d.minutes, pass: d.pass }, case: { ...cfg.case, reviewers: d.reviewers }, retro: { ...cfg.retro, avg: d.avg } };
            if (await save('exit', next)) setEdit(false);
          }}>{t('保存', 'Save')}</button>
        </>}
      </div>
      {edit ? (
        <div style={{ ...card, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {num('weeks', t('没有个人计划时的默认学习期(周)', 'Default learning period without a personal plan (weeks)'), 1, 52)}
          {num('nG', t('笔试 · 通用规则抽几题', 'Exam · general questions'), 0, 50)}
          {num('nBiz', t('笔试 · 每个业务抽几题', 'Exam · per service'), 0, 20)}
          {num('minutes', t('笔试 · 限时(分钟)', 'Exam · minutes'), 5, 240)}
          {num('pass', t('笔试 · 及格分', 'Exam · pass mark'), 0, 100)}
          {num('reviewers', t('案例 · 评审人数(名单空着时)', 'Case · assessors (when no list)'), 1, 5)}
          {num('avg', t('复盘 · 及格平均分', 'Retrospective · pass average'), 1, 5, 0.1)}
        </div>
      ) : (
        <div style={{ ...card, fontSize: 12.5, lineHeight: 1.9 }} data-testid="exit-summary">
          <div data-testid="exit-weeks-line">· {t(`没有个人计划时的默认学习期:${cfg.weeks} 周(有定稿的个人计划的人按他自己的学习期,4 – 16 周);学习期到了还没出关,提醒 PD / BD 决定延长还是结束试用。`, `Default learning period without a personal plan: ${cfg.weeks} weeks (people with a finalised personal plan follow their own, 4 – 16 weeks); anyone not through when it ends is flagged to PD / BD, who extend or end the probation.`)}</div>
          <div>· {t(`综合笔试:通用规则抽 ${cfg.exam.nG} 题 + 7 个业务各抽 ${cfg.exam.nBiz} 题 = ${examTotal(cfg.exam)} 题;限时 ${cfg.exam.minutes} 分钟;${cfg.exam.pass} 分及格;系统判分。`, `Written exam: ${cfg.exam.nG} general + ${cfg.exam.nBiz} from each of the 7 services = ${examTotal(cfg.exam)} questions; ${cfg.exam.minutes} minutes; pass mark ${cfg.exam.pass}; marked by the system.`)}</div>
          <div>· {t(`综合案例演练:评审各自打分后逐项取平均;平均 ≥ ${b.config.pass.avg} 且没有一项低于 ${b.config.pass.min}(和上面评分表的及格线是同一个)。评审名单空着时要 ${cfg.case.reviewers} 位 PD / BD 打分。`, `Integrated case: each assessor scores separately and items are averaged; average ≥ ${b.config.pass.avg}, no item below ${b.config.pass.min} (the same pass marks as the rubrics above). With no assessor list, ${cfg.case.reviewers} of PD / BD must score.`)}</div>
          <div>· {t(`实战复盘:${cfg.retro.rubric.items.length} 项平均 ≥ ${cfg.retro.avg}。`, `Retrospective: the ${cfg.retro.rubric.items.length} items must average ≥ ${cfg.retro.avg}.`)}</div>
          <div>· {t('三项都通过:试用期状态改为「已转正」;PM 角色的人职位级别还空着的,定为 Project Coordinator(别的角色不自动定,由 PD / BD 在能力矩阵里选)。没通过可以补完再约,每次留记录。', 'When all three are passed the probation status becomes “Confirmed”; a PM-role account with no position level yet is set to Project Coordinator (other roles are not set automatically — PD / BD choose in the matrix). Failed items can be retaken; every attempt is kept.')}</div>
        </div>
      )}
      <div style={{ borderTop: '1px solid var(--row-line)', padding: '10px 18px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 12.5 }}>{t('题库', 'Question banks')}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('业务题库 = 关 2 的小测验(每个业务 8 题),也是综合笔试的题源', 'Service banks are the stage-2 quizzes (8 questions each) and also feed the written exam')}</span>
        <div style={{ flex: 1 }} />
        {admin && <BankUploadButtons onSaved={refresh} />}
        {admin && <button className={allEmpty ? 'btn-navy sm' : 'btn-line sm'} data-testid="bank-import" onClick={importBank} title={t('已经有题的那一份不动', 'Banks that already have questions are left alone')}>⬇ {t('导入题库(68 题)', 'Import the bank (68 questions)')}</button>}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }} data-testid="bank-table">
          <thead><tr><th style={th}>{t('题库', 'Bank')}</th><th style={th}>{t('现在几题', 'Questions')}</th><th style={th}>{t('综合笔试要抽', 'Exam draws')}</th><th style={th} /></tr></thead>
          <tbody>
            {BANK_SETS.map((s) => {
              const n = b.bank[bankKeyOf(s)] || 0, need = s === 'G' ? cfg.exam.nG : cfg.exam.nBiz;
              return (
                <tr key={s} data-testid="bank-row" data-set={s} data-n={n}>
                  <td style={td}>{setName(s)}</td>
                  <td style={{ ...td, fontWeight: 700, color: n < need ? RED : 'var(--text)' }} className="tnum">{n}{n < need && <span style={{ fontWeight: 400 }}> · {t('不够', 'too few')}</span>}</td>
                  <td style={td} className="tnum">{need}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{b.me.quiz && <button className="btn-line sm" data-testid="bank-maint" onClick={() => onQuiz(bankKeyOf(s))}>{t('维护题库', 'Maintain')}</button>}</td>
                </tr>
              );
            })}
            {/* REQ-086:PD / BD 加的业务的小测验(不进综合笔试) */}
            {(b.config.bizx || []).flatMap((x) => (b.config.biz[x.key] || []).flatMap((st) => st.gate.filter((g) => g.kind === 'quiz').map((g) => ({ x, key: `${x.key}.${st.id}.${g.id}`, zh: g.zh, en: g.en })))).map((r) => {
              const n = b.quizInfo[r.key]?.n || 0;
              return (
                <tr key={r.key} data-testid="bank-row" data-set={r.x.key} data-n={n}>
                  <td style={td}>{lang === 'zh' ? r.zh : r.en || r.zh}{r.x.off && <span style={{ color: 'var(--text2)' }}>{t('(已停用)', ' (disabled)')}</span>}</td>
                  <td style={{ ...td, fontWeight: 700, color: n ? 'var(--text)' : RED }} className="tnum">{n}{!n && <span style={{ fontWeight: 400 }}> · {t('还没出题', 'no questions yet')}</span>}</td>
                  <td style={{ ...td, color: 'var(--text2)' }}>{t('不进综合笔试', 'not in the exam')}</td>
                  <td style={{ ...td, textAlign: 'right' }}>{b.me.quiz && <button className="btn-line sm" data-testid="bank-maint" onClick={() => onQuiz(r.key)}>{t('维护题库', 'Maintain')}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {admin && <BankBackups tick={`${bakTick}|${Object.entries(b.quizInfo).map(([k, v]) => `${k}:${v.n}`).join(',')}`} onRestored={refresh} />}
    </div>
  );
}

/* ── 评分表(带 1 / 3 / 5 分参考)的显示和编辑 ── */
function RubricXView({ r }: { r: RubricX }) {
  const { lang, t } = useLang();
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560, fontSize: 12 }}>
        <thead><tr><th style={th}>{t('评分项', 'Criteria')}</th><th style={th}>1 {t('分', 'pt')}</th><th style={th}>3 {t('分', 'pts')}</th><th style={th}>5 {t('分', 'pts')}</th></tr></thead>
        <tbody>{r.items.map((it, i) => (
          <tr key={i}><td style={{ ...td, fontWeight: 600 }}>{lang === 'zh' ? it.zh : it.en || it.zh}</td>{it.a.map((x, k) => <td key={k} style={{ ...td, color: 'var(--text2)' }}>{lang === 'zh' ? x.zh : x.en || x.zh}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}
function RubricXEdit({ r, onChange }: { r: RubricX; onChange: (r: RubricX) => void }) {
  const { t } = useLang();
  const blank = { zh: '', en: '', a: [{ zh: '', en: '' }, { zh: '', en: '' }, { zh: '', en: '' }] as RubricX['items'][number]['a'] };
  const set = (i: number, up: Partial<RubricX['items'][number]>) => onChange({ items: r.items.map((x, k) => (k === i ? { ...x, ...up } : x)) });
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {r.items.map((it, i) => (
        <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: 8, display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="in sm" style={{ flex: 1 }} value={it.zh} placeholder={t('评分项(中文)', 'Criterion (Chinese)')} data-testid="rx-item-zh" onChange={(e) => set(i, { zh: e.target.value })} />
            <input className="in sm" style={{ flex: 1 }} value={it.en} placeholder="Criterion (English)" onChange={(e) => set(i, { en: e.target.value })} />
            <button className="btn-line sm danger" onClick={() => onChange({ items: r.items.filter((_, k) => k !== i) })}>✕</button>
          </div>
          {[1, 3, 5].map((n, k) => (
            <div key={n} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <b style={{ width: 34, fontSize: 12 }}>{n} {t('分', 'pt')}</b>
              <input className="in sm" style={{ flex: 1 }} value={it.a[k].zh} placeholder={t('中文', 'Chinese')} onChange={(e) => set(i, { a: it.a.map((x, j) => (j === k ? { ...x, zh: e.target.value } : x)) as typeof it.a })} />
              <input className="in sm" style={{ flex: 1 }} value={it.a[k].en} placeholder="English" onChange={(e) => set(i, { a: it.a.map((x, j) => (j === k ? { ...x, en: e.target.value } : x)) as typeof it.a })} />
            </div>
          ))}
        </div>
      ))}
      {r.items.length < 8 && <button className="btn-line sm" style={{ alignSelf: 'flex-start' }} onClick={() => onChange({ items: [...r.items, blank] })}>＋ {t('评分项', 'Criterion')}</button>}
    </div>
  );
}

/* 一份内容(必修模块 / 案例 / 复盘):名称、说明、题目、评分表、答案与评分要点 */
export interface Content { zh: string; en: string; descZh?: string; descEn?: string; briefZh: string; briefEn: string; rubric: RubricX; keyZh?: string; keyEn?: string }
export function ContentBlock({ id, c, tagText, admin, keys, onSave, hasDesc, hasKey }: {
  id: string; c: Content; tagText: string; admin: boolean; keys: boolean; hasDesc?: boolean; hasKey?: boolean; onSave: (c: Content) => Promise<boolean>;
}) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [edit, setEdit] = useState(false);
  const [d, setD] = useState<Content>(c);
  const area = (k: 'briefZh' | 'briefEn' | 'keyZh' | 'keyEn', label: string) => (
    <label style={{ ...fieldL, flex: 1, minWidth: 280 }}>{label}
      <textarea className="in" style={{ minHeight: 150, fontSize: 12.5, fontFamily: 'inherit' }} value={d[k] || ''} data-testid={`content-${k}`} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
    </label>
  );
  const brief = lang === 'zh' ? c.briefZh : c.briefEn || c.briefZh, key = lang === 'zh' ? c.keyZh || '' : c.keyEn || c.keyZh || '';
  return (
    <div data-testid="content-block" data-id={id} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text)' }}>{tagText}</span>
        <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{lang === 'zh' ? c.zh : c.en || c.zh}</b>
        {hasDesc && <span style={{ fontSize: 12, color: 'var(--text2)' }}>{lang === 'zh' ? c.descZh : c.descEn || c.descZh}</span>}
        <div style={{ flex: 1 }} />
        {!edit && <button className="btn-line sm" data-testid="content-open" onClick={() => setOpen(!open)}>{open ? t('收起', 'Hide') : t('看内容和评分表', 'Show content & scoring sheet')}</button>}
        {admin && !edit && <button className="btn-line sm" data-testid="content-edit" onClick={() => { setD(c); setEdit(true); setOpen(false); }}>✎ {t('编辑', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="content-save" onClick={async () => { if (await onSave(d)) setEdit(false); }}>{t('保存', 'Save')}</button>
        </>}
      </div>
      {open && !edit && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {brief.trim() ? <div style={{ padding: '10px 14px', background: '#faf9f6', borderRadius: 8, border: '1px solid var(--border)', overflowX: 'auto' }} data-testid="content-brief"><Markdown src={brief} /></div>
            : <div style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="content-nobrief">{t('题目只有 PD / BD、带教人、评审人看得到。', 'The exercise is visible to PD / BD, mentors and assessors only.')}</div>}
          <RubricXView r={c.rubric} />
          {hasKey && keys && key.trim() && (
            <div style={{ padding: '10px 14px', background: '#fdf7ee', borderRadius: 8, border: '1px solid #f0d9a8', overflowX: 'auto' }} data-testid="content-key">
              <div style={{ fontSize: 11.5, fontWeight: 700, color: '#8a5a08', marginBottom: 4 }}>{t('答案与评分要点 · 只给 PD / BD、带教人、评审人', 'Answer key · PD / BD, mentors and assessors only')}</div>
              <Markdown src={key} />
            </div>
          )}
        </div>
      )}
      {edit && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ ...fieldL, flex: 1, minWidth: 200 }}>{t('名称(中文)', 'Name (Chinese)')}<input className="in sm" value={d.zh} data-testid="content-zh" onChange={(e) => setD({ ...d, zh: e.target.value })} /></label>
            <label style={{ ...fieldL, flex: 1, minWidth: 200 }}>Name (English)<input className="in sm" value={d.en} data-testid="content-en" onChange={(e) => setD({ ...d, en: e.target.value })} /></label>
          </div>
          {hasDesc && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ ...fieldL, flex: 1, minWidth: 200 }}>{t('一句话说明(学员看得到)', 'One-line description (learners see this)')}<input className="in sm" value={d.descZh || ''} onChange={(e) => setD({ ...d, descZh: e.target.value })} /></label>
              <label style={{ ...fieldL, flex: 1, minWidth: 200 }}>Description (English)<input className="in sm" value={d.descEn || ''} onChange={(e) => setD({ ...d, descEn: e.target.value })} /></label>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{area('briefZh', t('题目(中文,可以用 Markdown)', 'Exercise (Chinese, Markdown allowed)'))}{area('briefEn', 'Exercise (English)')}</div>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)' }}>{t('评分表(每项 1 – 5 分)', 'Scoring sheet (1 – 5 per item)')}</div>
          <RubricXEdit r={d.rubric} onChange={(rubric) => setD({ ...d, rubric })} />
          {hasKey && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{area('keyZh', t('答案与评分要点(中文)', 'Answer key (Chinese)'))}{area('keyEn', 'Answer key (English)')}</div>}
        </div>
      )}
    </div>
  );
}

export function ContentCard({ b, admin, save }: { b: Bundle; admin: boolean; save: Save }) {
  const { t } = useLang();
  const cfg = b.config;
  return (
    <div className="panel clip" data-testid="content-card">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('出关考核的内容', 'Exit assessment content')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('演练题、答案与评分要点只有 PD / BD、带教人、评审人看得到;综合案例的题目学员要等出关考核解锁后才看得到', 'Exercises and answer keys are visible to PD / BD, mentors and assessors only; learners see the case brief once the exit assessment unlocks')}</span>
      </div>
      {/* REQ-091:原来这里的 3 个必修模块搬到了「模块库」(M3、M5、M7 的实操任务),在那里看和改 */}
      <div style={{ padding: '8px 18px', fontSize: 12, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }} data-testid="content-moved">{t('原来的 3 个必修模块搬到了「模块库」页签:它们现在是管理模块 M7、M5、M3 的实操任务,任务说明、评分表、评分要点在那里看和改。', 'The 3 former compulsory modules moved to the Module library tab: they are now the practical tasks of management modules M7, M5 and M3, and their description, scoring sheet and answer key are viewed and edited there.')}</div>
      <ContentBlock id="case" c={cfg.exit.case} tagText={t('出关考核 2', 'Exit 2')} admin={admin} keys={b.me.keys} hasKey
        onSave={(c) => save('exit', { ...cfg.exit, case: { ...cfg.exit.case, zh: c.zh, en: c.en, briefZh: c.briefZh, briefEn: c.briefEn, rubric: c.rubric, keyZh: c.keyZh || '', keyEn: c.keyEn || '' } })} />
      <ContentBlock id="retro" c={cfg.exit.retro} tagText={t('出关考核 3', 'Exit 3')} admin={admin} keys={b.me.keys}
        onSave={(c) => save('exit', { ...cfg.exit, retro: { ...cfg.exit.retro, zh: c.zh, en: c.en, briefZh: c.briefZh, briefEn: c.briefEn, rubric: c.rubric } })} />
    </div>
  );
}

/* ── 带教人和评审人 ── */
export function AssessorsCard({ b, admin, save, extra }: { b: Bundle; admin: boolean; save: Save; extra?: React.ReactNode }) {
  const { t } = useLang();
  const cur = b.config.assessors;
  /* REQ-088: 名单里账号已删除的人不显示(他们本来也已经不能打分);存着的名单不改 */
  const { gone } = useGone();
  const [edit, setEdit] = useState(false);
  const [d, setD] = useState<Assessors>(cur);
  const people = b.users.filter((u) => u.role !== 'viewer');
  const rows: [keyof Assessors, string, string][] = [
    ['mentors', t('带教人', 'Mentors'), t('空着 = PD / BD、Senior Project Manager / Project Director 都可以被指定为带教人', 'Empty = PD / BD and Senior Project Manager / Project Director can all be assigned as mentors')],
    ['case', t('综合案例演练的评审', 'Integrated case assessors'), t(`空着 = 任意 ${b.config.exit.case.reviewers} 位 PD / BD;填了 = 名单里每个人都要打分`, `Empty = any ${b.config.exit.case.reviewers} of PD / BD; filled = everyone on the list must score`)],
    ['retro', t('实战复盘的评审', 'Retrospective assessors'), t('空着 = 学员的带教人或 PD / BD;填了 = 名单里任意一位', 'Empty = the learner\'s mentor or PD / BD; filled = any one person on the list')],
  ];
  return (
    <div className="panel clip" data-testid="assessors-card">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('带教人和评审人', 'Mentors and assessors')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('以后要加人,在这里加', 'Add people here as the team grows')}</span>
        <div style={{ flex: 1 }} />
        {admin && !edit && <button className="btn-line sm" data-testid="assessors-edit" onClick={() => { setD(cur); setEdit(true); }}>✎ {t('编辑', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="assessors-save" onClick={async () => { if (await save('assessors', d)) setEdit(false); }}>{t('保存', 'Save')}</button>
        </>}
      </div>
      {rows.map(([k, label, hint]) => (
        <div key={k} data-testid="assessors-row" data-k={k} style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 12.5, minWidth: 150 }}>{label}</b>
          {edit ? people.map((u) => {
            const on = d[k].includes(u.name);
            return <button key={u.name} className={`chip ${on ? 'active' : ''}`} data-testid="assessor-chip" data-name={u.name} data-on={on ? '1' : '0'}
              onClick={() => setD({ ...d, [k]: on ? d[k].filter((n) => n !== u.name) : [...d[k], u.name] })}>{u.name}</button>;
          }) : liveOnly(cur[k], gone).length ? liveOnly(cur[k], gone).map((n) => <span key={n} className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text)' }} data-testid="assessor-name">{n}</span>)
            : <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="assessor-default">{t('(默认)', '(default)')}</span>}
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{hint}</span>
        </div>
      ))}
      {/* REQ-095:「管理行为评分人」名单(自己一行,自己保存) */}
      {extra}
    </div>
  );
}

export const BIZ_COUNT = TRAIN_BIZ_KEYS.length;
