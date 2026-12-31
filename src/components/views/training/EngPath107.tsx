'use client';

/* ===== REQ-107 · 工程师的成长路径(关 E0 – E3、转正) =====
   职位级别在工程师线上、还在新人期的人,「我的培训 / 成长档案 · 关卡」里看到的是这一套,不是 PM 的关 0 – 关 4。
   同一个组件三种人用:
     本人        做自评、读文档、考测验、提交实操;看得到每一步的状态、退回原因
     带教人      签核面谈 / AV 平台、填定级结果、签核或退回提交、加开方向
     PD / BD     带教人能做的都能做;另外:跳过技术摸底、题库空时「算通过」、转正的 PD 面谈
   能不能做以接口为准(接口都会再查一遍,不是带教人 → 403);这里只决定按钮画不画。 */
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { lvName } from '@/lib/train';
import { activeDirs, dirLabel } from '@/lib/eng106';
import {
  E_DIRS, E_PLACE_MAX, E_SELF_MAX, E_WEEKS, eDirUsed, eDone, ePre, eStageName, eStateName,
  type EDirView, type ERec, type EStageId, type EStageView, type EState, type EStepView, type EngView,
} from '@/lib/path107';
import { DocPeek } from './DocPeek';
import { QuizModal } from './QuizModal';
import { fmtDay, trainAct, type Bundle } from './shared';

type Run = (body: Record<string, unknown>, ok?: string | ((result: unknown) => string)) => Promise<boolean>;
type T = (zh: string, en: string) => string;
interface Ctx { v: EngView; b: Bundle; self: boolean; rev: boolean; admin: boolean; run: Run; quiz: (st: EStepView) => void; doc: (id: string) => void }

const TONE: Record<EState, [string, string]> = {
  locked: ['#f1efe9', '#8a8474'], todo: ['#eef2f8', '#2c4a78'], submitted: ['#e8eff9', '#2F6FB0'], returned: ['#fdecea', '#98342b'],
  passed: ['#e3f4ec', '#0f6a48'], failed: ['#fdecea', '#98342b'], waived: ['#fdf3dc', '#8a5a00'], exempt: ['#eef1f4', '#56606e'],
  nobank: ['#fdf3dc', '#8a5a00'], nodocs: ['#f1efe9', '#8a8474'], scored: ['#e3f4ec', '#0f6a48'],
};
const row: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' };
const hint: React.CSSProperties = { fontSize: 12, color: 'var(--text2)' };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontSize: 12, color: '#2F6FB0', fontWeight: 600 };
const box: React.CSSProperties = { marginTop: 8, padding: '10px 12px', background: '#faf9f6', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 8 };

function StateTag({ st, t }: { st: EStepView; t: T }) {
  const { lang } = useLang();
  const [bg, color] = TONE[st.state];
  /* 技术摸底被跳过:叫「已跳过」(产品基础 / 转正笔试叫「算通过」) */
  const name = st.kind === 'test' && st.state === 'waived' ? t('已跳过', 'Skipped') : eStateName(st.state, lang);
  return <span className="badge" style={{ background: bg, color }} data-testid="eng-state">{eDone(st.state) && st.state !== 'nodocs' ? '✓ ' : ''}{name}{st.score != null ? ` · ${st.score}` : ''}</span>;
}

const recStatus = (r: ERec, t: T) => ({
  done: t('做了', 'Done'), undone: t('取消了', 'Unticked'), submitted: t('交了,等签核', 'Submitted, waiting for sign-off'), passed: t('通过', 'Passed'),
  returned: t('被退回', 'Returned'), failed: t('没通过', 'Not passed'), scored: t('已记分', 'Scored'), waived: t('算通过 / 跳过', 'Counted as passed / skipped'),
} as Record<string, string>)[r.status] || r.status;

function History({ list, t }: { list: ERec[]; t: T }) {
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <button style={linkBtn} onClick={() => setOpen(!open)} data-testid="eng-history-toggle">{open ? '▾' : '▸'} {t(`记录(${list.length})`, `Records (${list.length})`)}</button>
      {open && (
        <div data-testid="eng-history" style={{ marginTop: 4, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {[...list].reverse().map((r) => (
            <div key={r.id} data-testid="eng-rec" data-status={r.status} style={{ fontSize: 12, color: 'var(--text2)', padding: '4px 8px', borderLeft: '2px solid var(--border)', overflowWrap: 'anywhere' }}>
              {fmtDay(r.at)} · {r.by} · <b style={{ color: 'var(--text)' }}>{recStatus(r, t)}</b>{r.score != null ? ` · ${r.score}` : ''}
              {r.note && <div>{t('说明:', 'Note: ')}{r.note}</div>}
              {(r.project || r.path) && <div>{r.project ? `${t('项目:', 'Project: ')}${r.project}` : ''}{r.project && r.path ? ' · ' : ''}{r.path ? `${t('文件:', 'Files: ')}${r.path}` : ''}</div>}
              {r.doneBy && r.doneBy !== r.by && <div>{fmtDay(r.doneAt)} · {r.doneBy}{r.comment ? `:${r.comment}` : ''}</div>}
              {r.comment && !(r.doneBy && r.doneBy !== r.by) && <div>{t('评语:', 'Comment: ')}{r.comment}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 学员提交:AV 平台(说明选填)、关 E2 的三样、关 E3 的独立出方案(说明必填;可以填关联的项目、文件路径) */
function SubmitForm({ st, c, t }: { st: EStepView; c: Ctx; t: T }) {
  const [note, setNote] = useState(''), [project, setProject] = useState(''), [path, setPath] = useState('');
  const need = st.kind !== 'av';
  return (
    <div style={box} data-testid="eng-submit-form">
      <textarea className="in" rows={2} value={note} onChange={(e) => setNote(e.target.value)} data-testid="eng-note"
        placeholder={need ? t('说明:做了什么、文件在哪(必填)', 'Note: what you did and where the files are (required)') : t('说明(选填)', 'Note (optional)')} />
      {need && (
        <div style={row}>
          <input className="in sm" style={{ flex: 1, minWidth: 140 }} value={project} onChange={(e) => setProject(e.target.value)} placeholder={t('关联的项目(选填)', 'Related project (optional)')} data-testid="eng-project" />
          <input className="in sm" style={{ flex: 2, minWidth: 160 }} value={path} onChange={(e) => setPath(e.target.value)} placeholder={t('文件路径(选填)', 'File path (optional)')} data-testid="eng-file" />
        </div>
      )}
      <div style={row}>
        <button className="btn-navy sm" disabled={need && note.trim().length < 2} data-testid="eng-submit" data-key={st.key}
          onClick={async () => { if (await c.run({ op: 'engSubmit', key: st.key, note, project, path }, t('已提交,等带教人签核', 'Submitted — waiting for your mentor'))) { setNote(''); setProject(''); setPath(''); } }}>
          {st.state === 'returned' ? t('重新提交', 'Submit again') : t('提交给带教人', 'Submit to my mentor')}
        </button>
      </div>
    </div>
  );
}

/* 带教人 / PD / BD:签核或退回一份提交。独立出方案要勾「我只审、没有替他改」才能通过 */
function ReviewBox({ st, rec, c, t }: { st: EStepView; rec: ERec; c: Ctx; t: T }) {
  const [comment, setComment] = useState(''), [own, setOwn] = useState(false);
  const solo = st.kind === 'solo';
  return (
    <div style={box} data-testid="eng-review" data-id={rec.id}>
      {solo && (
        <label style={{ ...row, fontSize: 12.5, cursor: 'pointer' }}>
          <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} data-testid="eng-own" />
          <b>{t('我只审、没有替他改', 'I only reviewed it and did not correct it for them')}</b>
          <span style={hint}>{t('(不勾不能签核通过)', '(required to sign off)')}</span>
        </label>
      )}
      <div style={row}>
        <input className="in sm" style={{ flex: 1, minWidth: 160 }} value={comment} onChange={(e) => setComment(e.target.value)} data-testid="eng-review-comment"
          placeholder={t('评语(退回必须写原因)', 'Comment (a reason is required to return it)')} />
        <button className="btn-navy sm" disabled={solo && !own} data-testid="eng-pass" onClick={async () => { if (await c.run({ op: 'engReview', id: rec.id, ok: true, comment, own }, t('已签核', 'Signed off'))) setComment(''); }}>✓ {t('签核通过', 'Sign off')}</button>
        <button className="btn-line sm danger" disabled={comment.trim().length < 2} data-testid="eng-return" onClick={async () => { if (await c.run({ op: 'engReview', id: rec.id, ok: false, comment }, t('已退回', 'Returned'))) setComment(''); }}>✗ {t('退回', 'Return')}</button>
      </div>
    </div>
  );
}

/* PD / BD:跳过技术摸底 / 题库是空的时候「算通过」—— 必须写原因 */
function SkipBox({ st, c, t }: { st: EStepView; c: Ctx; t: T }) {
  const [open, setOpen] = useState(false), [reason, setReason] = useState('');
  const test = st.kind === 'test';
  const label = test ? t('跳过这一步', 'Skip this step') : t('算通过', 'Count as passed');
  if (!open) return <button className="btn-line sm" onClick={() => setOpen(true)} data-testid="eng-skip-open" data-key={st.key}>{label}</button>;
  return (
    <div style={{ ...box, flexBasis: '100%' }} data-testid="eng-skip-form">
      <div style={row}>
        <input className="in sm" style={{ flex: 1, minWidth: 180 }} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="eng-skip-reason" autoFocus
          placeholder={test ? t('为什么跳过(必填,会留记录)', 'Why skip it (required, kept on record)') : t('为什么算通过(必填,会留记录)', 'Why count it as passed (required, kept on record)')} />
        <button className="btn-navy sm" disabled={reason.trim().length < 2} data-testid="eng-skip-ok"
          onClick={async () => { if (await c.run({ op: 'engSkip', user: c.v.user, key: st.key, reason }, test ? t('已跳过', 'Skipped') : t('已算通过', 'Counted as passed'))) { setOpen(false); setReason(''); } }}>{label}</button>
        <button className="btn-line sm" onClick={() => setOpen(false)}>{t('取消', 'Cancel')}</button>
      </div>
    </div>
  );
}

/* 本人:自评 —— 每个技术方向 0 – 4(定级以前可以重填) */
function SelfForm({ st, c, t, onDone }: { st: EStepView; c: Ctx; t: T; onDone: () => void }) {
  const { lang } = useLang();
  const dirs = activeDirs(c.b.eng!.dirs);
  const prev = (st.history[st.history.length - 1]?.data || {}) as Record<string, number>;
  const [lv, setLv] = useState<Record<string, string>>(Object.fromEntries(dirs.map((x) => [x.key, prev[x.key] != null ? String(prev[x.key]) : ''])));
  const ready = dirs.every((x) => lv[x.key] !== '');
  return (
    <div style={box} data-testid="eng-self-form">
      <div style={hint}>{t('每个技术方向现在会到什么程度(照实填,不影响定级以外的任何东西):', 'How far you are in each technical direction today (be honest — it only informs the placement):')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
        {dirs.map((x) => (
          <label key={x.key} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, fontWeight: 600, color: 'var(--text2)' }}>
            {dirLabel(c.b.eng!.dirs, x.key, lang)}
            <select className="in sm" value={lv[x.key]} onChange={(e) => setLv((o) => ({ ...o, [x.key]: e.target.value }))} data-testid="eng-self-lv" data-dir={x.key}>
              <option value="">{t('— 选 —', '— pick —')}</option>
              {Array.from({ length: E_SELF_MAX + 1 }, (_, n) => <option key={n} value={n}>{n} · {lvName(n, lang)}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div style={row}>
        <button className="btn-navy sm" disabled={!ready} data-testid="eng-self-save"
          onClick={async () => { if (await c.run({ op: 'engSelf', levels: Object.fromEntries(Object.entries(lv).map(([k, x]) => [k, Number(x)])) }, t('自评已保存', 'Self-assessment saved'))) onDone(); }}>{t('保存自评', 'Save')}</button>
        <button className="btn-line sm" onClick={onDone}>{t('取消', 'Cancel')}</button>
      </div>
    </div>
  );
}

/* 带教人 / PD / BD:定级结果 —— 起步级别、先学哪几个方向(1 – 4 个,建议 2 个)、学习期(4 – 16 周,默认 8) */
function PlaceForm({ c, t }: { c: Ctx; t: T }) {
  const { lang } = useLang();
  const eng = c.b.eng!;
  const dirs = activeDirs(eng.dirs);
  const self = (eStepOf(c.v, 'e0.self')?.history.slice(-1)[0]?.data || {}) as Record<string, number>;
  const [level, setLevel] = useState(eng.starts.some((p) => p.key === c.v.place?.level) ? c.v.place!.level : '');
  const [picked, setPicked] = useState<string[]>([]);
  const [lv, setLv] = useState<Record<string, number>>({});
  const [weeks, setWeeks] = useState(String(E_WEEKS.def));
  const [comment, setComment] = useState('');
  const wk = Number(weeks);
  const ok = !!level && picked.length >= E_DIRS.min && picked.length <= E_DIRS.max && Number.isInteger(wk) && wk >= E_WEEKS.min && wk <= E_WEEKS.max;
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  return (
    <div style={box} data-testid="eng-place-form">
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, fontWeight: 600, color: 'var(--text2)' }}>
          {t('起步级别', 'Starting level')}
          <select className="in sm" value={level} onChange={(e) => setLevel(e.target.value)} data-testid="eng-place-level">
            <option value="">{t('— 选 —', '— pick —')}</option>
            {eng.starts.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
          </select>
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, fontWeight: 600, color: 'var(--text2)' }}>
          {t(`学习期(${E_WEEKS.min} – ${E_WEEKS.max} 周)`, `Learning period (${E_WEEKS.min} – ${E_WEEKS.max} weeks)`)}
          <input className="in sm" type="number" min={E_WEEKS.min} max={E_WEEKS.max} value={weeks} onChange={(e) => setWeeks(e.target.value)} data-testid="eng-place-weeks" />
        </label>
      </div>
      <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text2)' }}>
        {t(`先学哪几个方向(${E_DIRS.min} – ${E_DIRS.max} 个,建议 ${E_DIRS.hint} 个)`, `Directions to learn first (${E_DIRS.min} – ${E_DIRS.max}, ${E_DIRS.hint} suggested)`)}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {dirs.map((x) => {
          const on = picked.includes(x.key);
          return (
            <div key={x.key} style={row} data-testid="eng-place-row" data-dir={x.key}>
              <label style={{ ...row, fontSize: 13, cursor: 'pointer', minWidth: 130 }}>
                <input type="checkbox" checked={on} onChange={() => toggle(x.key)} data-testid="eng-place-dir" data-dir={x.key} />
                <b>{dirLabel(eng.dirs, x.key, lang)}</b>
              </label>
              <span style={hint}>{t('自评', 'Self')}: {self[x.key] != null ? lvName(self[x.key], lang) : '—'}{(c.v.levels[x.key] || 0) > 0 ? ` · ${t('矩阵里现在', 'Matrix now')}: ${lvName(c.v.levels[x.key], lang)}` : ''}</span>
              {on && (
                <label style={{ ...row, fontSize: 12, color: 'var(--text2)' }}>
                  {t('直接定到', 'Place directly at')}
                  <select className="in sm" value={lv[x.key] || 0} onChange={(e) => setLv((o) => ({ ...o, [x.key]: Number(e.target.value) }))} data-testid="eng-place-lv" data-dir={x.key}>
                    <option value={0}>{t('不直接定(从头学)', 'No (start from the beginning)')}</option>
                    {Array.from({ length: E_PLACE_MAX }, (_, i) => <option key={i + 1} value={i + 1}>{lvName(i + 1, lang)}</option>)}
                  </select>
                </label>
              )}
            </div>
          );
        })}
      </div>
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} data-testid="eng-place-comment" />
      <div style={row}>
        <button className="btn-navy sm" disabled={!ok} data-testid="eng-place-save"
          onClick={() => c.run({ op: 'engPlace', user: c.v.user, level, dirs: picked, weeks: wk, levels: Object.fromEntries(picked.filter((k) => lv[k] > 0).map((k) => [k, lv[k]])), comment },
            (r) => ((r as { planExists?: boolean } | null)?.planExists
              ? t('定级结果已保存;这个人已经有一份没结束的个人计划,没有新建', 'Placement saved; this person already has an open personal plan, so no new draft was created')
              : t('定级结果已保存,已生成一份个人计划草稿(等 PD / BD 定稿)', 'Placement saved and a personal-plan draft created (waiting for PD / BD to finalise)')))}>{t('保存定级结果', 'Save the placement')}</button>
        <span style={hint}>{t('保存后:职位级别设成选的那一级,并自动排一份个人计划草稿(PD / BD 定稿)。', 'On save the position level is set to the level picked and a personal-plan draft is created (PD / BD finalise it).')}</span>
      </div>
    </div>
  );
}
const eStepOf = (v: EngView, key: string) => v.stages.flatMap((s) => [...s.list, ...s.dirs.flatMap((x) => x.steps)]).find((x) => x.key === key);

function StepRow({ st, c, t }: { st: EStepView; c: Ctx; t: T }) {
  const { lang } = useLang();
  const { v, self, rev, admin } = c;
  const [form, setForm] = useState(false);
  const [comment, setComment] = useState('');
  const last = st.history[st.history.length - 1];
  const live = v.live;
  const eng = c.b.eng!;
  const pos = (k: string) => c.b.positions.find((p) => p.key === k)?.name || k;
  const dn = (k: string) => dirLabel(eng.dirs, k, lang);
  let info: React.ReactNode = null, act: React.ReactNode = null, below: React.ReactNode = null;

  if (st.kind === 'self') {
    const data = last?.data as Record<string, number> | undefined;
    if (data) info = <span style={hint} data-testid="eng-self-result">{activeDirs(eng.dirs).map((x) => `${dn(x.key)} ${lvName(data[x.key] || 0, lang)}`).join(' · ')}</span>;
    if (self && live && !v.place) {
      if (form) below = <SelfForm st={st} c={c} t={t} onDone={() => setForm(false)} />;
      else act = <button className={st.state === 'todo' ? 'btn-navy sm' : 'btn-line sm'} onClick={() => setForm(true)} data-testid="eng-self-open">{st.state === 'todo' ? t('填自评', 'Fill in') : t('重新填', 'Redo')}</button>;
    } else if (st.state === 'todo') info = <span style={hint}>{t('等本人填', 'Waiting for the learner')}</span>;
  } else if (st.kind === 'talk' || st.kind === 'av') {
    const sub = st.state === 'submitted' && last;
    if (st.state === 'passed' && last) info = <span style={hint}>{last.doneBy || last.by} · {fmtDay(last.doneAt || last.at)}{last.comment ? ` · ${last.comment}` : ''}</span>;
    else if (sub) info = <span style={hint}>{t('已提交', 'Submitted')} {fmtDay(last.at)}{last.note ? ` · ${last.note}` : ''}</span>;
    if (st.kind === 'av' && self && live && (st.state === 'todo' || st.state === 'returned')) below = <SubmitForm st={st} c={c} t={t} />;
    if (rev && live && sub) below = <ReviewBox st={st} rec={last} c={c} t={t} />;
    else if (rev && live && (st.state === 'todo' || st.state === 'returned')) {
      act = (
        <>
          <input className="in sm" style={{ flex: 1, minWidth: 140 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} data-testid="eng-sign-comment" />
          <button className="btn-navy sm" data-testid="eng-sign" data-key={st.key} onClick={async () => { if (await c.run({ op: 'engSign', user: v.user, key: st.key, comment }, t('已签核', 'Signed off'))) setComment(''); }}>✓ {t('签核', 'Sign off')}</button>
        </>
      );
    } else if (self && st.kind === 'talk' && st.state === 'todo') info = <span style={hint}>{t('由带教人和你面谈后签核', 'Your mentor signs this off after the interview')}</span>;
  } else if (st.kind === 'test' || st.kind === 'quiz' || st.kind === 'exam') {
    const bits: string[] = [];
    if (st.n > 0 && !eDone(st.state)) bits.push(t(`${st.n} 题`, `${st.n} questions`), st.pass == null ? t('只记分,不设通过线', 'scored only, no pass mark') : t(`${st.pass} 分及格`, `pass mark ${st.pass}`));
    if (st.state === 'waived' && last) bits.push(`${last.by} · ${fmtDay(last.at)} · ${t('原因', 'Reason')}: ${last.note}`);
    if (st.state === 'failed') bits.push(t('可以再考', 'You can retake it'));
    if (st.state === 'nobank') bits.push(st.kind === 'test' ? t('PD / BD 出题,或者「跳过这一步」(要写原因)', 'PD / BD add questions, or skip this step (with a reason)') : t('PD / BD 出题,或者「算通过」(要写原因)', 'PD / BD add questions, or count it as passed (with a reason)'));
    if (st.state === 'locked' && st.kind === 'exam') bits.push(lang === 'zh' ? ePre.zh : ePre.en);
    if (bits.length) info = <span style={hint} data-testid="eng-quiz-info">{bits.join(' · ')}</span>;
    const canTake = self && live && (st.state === 'todo' || st.state === 'failed');
    const canSkip = admin && live && !eDone(st.state) && st.state !== 'locked' && (st.kind === 'test' || st.state === 'nobank');
    act = (
      <>
        {canTake && <button className="btn-navy sm" onClick={() => c.quiz(st)} data-testid="eng-quiz-start" data-key={st.key}>{st.state === 'failed' ? t('再考一次', 'Retake') : t('开始测验', 'Start')}</button>}
        {/* 转正笔试:前提不满足时按钮是灰的(验收 7) */}
        {st.kind === 'exam' && st.state === 'locked' && self && live && <button className="btn-navy sm" disabled data-testid="eng-quiz-start" data-key={st.key} title={lang === 'zh' ? ePre.zh : ePre.en}>{t('开始测验', 'Start')}</button>}
        {canSkip && <SkipBox st={st} c={c} t={t} />}
      </>
    );
  } else if (st.kind === 'place') {
    const p = v.place;
    if (p) {
      below = (
        <div style={{ ...box, fontSize: 12.5 }} data-testid="eng-place-result" data-level={p.level} data-weeks={p.weeks}>
          <div><b>{pos(p.level)}</b> · {p.dirs.map(dn).join('、')} · {t(`学习期 ${p.weeks} 周`, `${p.weeks}-week learning period`)}</div>
          {Object.keys(p.levels).length > 0 && <div style={hint}>{t('定级时直接定的级别:', 'Placed directly at: ')}{Object.entries(p.levels).map(([k, n]) => `${dn(k)} ${lvName(n, lang)}`).join(' · ')}</div>}
          <div style={hint}>{p.by} · {fmtDay(p.at)}{p.comment ? ` · ${p.comment}` : ''}</div>
        </div>
      );
    } else if (st.state === 'locked') info = <span style={hint}>{t('自评、面谈、技术摸底(做了或被跳过)都好了以后,带教人填', 'Your mentor records this once the self-assessment, interview and placement test (taken or skipped) are done')}</span>;
    else if (rev && live) below = <PlaceForm c={c} t={t} />;
    else info = <span style={hint}>{t('等带教人填定级结果', 'Waiting for the mentor to record the placement')}</span>;
  } else if (st.kind === 'docs') {
    if (st.docs.length) {
      below = (
        <div style={{ ...row, marginTop: 6 }}>
          {st.docs.map((x) => <button key={x.id} className="chip" style={{ height: 28, fontSize: 12 }} onClick={() => c.doc(x.id)} data-testid="eng-doc" data-id={x.id}>📄 {x.title}</button>)}
          {self && live && st.state !== 'locked' && (
            <label style={{ ...row, fontSize: 12.5, cursor: 'pointer' }}>
              <input type="checkbox" checked={st.state === 'passed'} onChange={(e) => c.run({ op: 'engMark', key: st.key, done: e.target.checked })} data-testid="eng-docs-done" data-key={st.key} />
              {t('都读完了', 'I have read them all')}
            </label>
          )}
        </div>
      );
    } else info = <span style={hint}>{t('不挡过关;PD / BD 可以在「工程师路径」设置里挂文档', 'This does not block the stage; PD / BD can link documents in the Engineer path settings')}</span>;
  } else if (st.kind === 'task' || st.kind === 'solo') {
    if (st.state === 'locked') info = <span style={hint}>{t('这个方向到了「可协助」才能提交', 'You can submit this once the direction is at “Can assist”')}</span>;
    if (st.state === 'exempt') info = <span style={hint}>{t('矩阵里已经到这一级了', 'The matrix is already at this level')}</span>;
    if (st.state === 'passed' && last) info = <span style={hint}>{last.doneBy} · {fmtDay(last.doneAt)}{last.comment ? ` · ${last.comment}` : ''}</span>;
    if (st.state === 'submitted' && last) {
      below = (
        <>
          <div style={{ ...box, fontSize: 12.5, overflowWrap: 'anywhere' }} data-testid="eng-submitted">
            <div>{last.note}</div>
            {(last.project || last.path) && <div style={hint}>{last.project ? `${t('项目:', 'Project: ')}${last.project}` : ''}{last.project && last.path ? ' · ' : ''}{last.path ? `${t('文件:', 'Files: ')}${last.path}` : ''}</div>}
            <div style={hint}>{last.by} · {fmtDay(last.at)}</div>
          </div>
          {rev && live && <ReviewBox st={st} rec={last} c={c} t={t} />}
        </>
      );
    }
    if (st.state === 'returned' && last) {
      below = (
        <>
          <div style={{ ...box, background: '#fdecea', color: '#98342b', fontSize: 12.5 }} data-testid="eng-returned">
            <b>{t('退回原因:', 'Returned because: ')}</b>{last.comment} <span style={{ opacity: 0.8 }}>({last.doneBy} · {fmtDay(last.doneAt)})</span>
          </div>
          {self && live && <SubmitForm st={st} c={c} t={t} />}
        </>
      );
    }
    if (st.state === 'todo' && self && live) below = <SubmitForm st={st} c={c} t={t} />;
  } else if (st.kind === 'xtalk') {
    if (st.state === 'locked') {
      info = <span style={hint}>{lang === 'zh' ? ePre.zh : ePre.en}</span>;
      /* PD 面谈:前提不满足时按钮是灰的(验收 7) */
      if (admin && live) act = <button className="btn-navy sm" disabled data-testid="eng-xtalk-pass" title={lang === 'zh' ? ePre.zh : ePre.en}>✓ {t('PD 面谈签核', 'Sign off the PD interview')}</button>;
    } else if (st.state === 'passed' && last) info = <span style={hint}>{last.by} · {fmtDay(last.at)} · {last.comment}</span>;
    else if (admin && live) {
      below = (
        <div style={box} data-testid="eng-xtalk-form">
          {st.state === 'failed' && last && <div style={{ fontSize: 12.5, color: '#98342b' }}>{t('上次没通过:', 'Last time not passed: ')}{last.comment}({last.by} · {fmtDay(last.at)})</div>}
          <div style={row}>
            <input className="in sm" style={{ flex: 1, minWidth: 180 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('写一句结论(必填)', 'One-line conclusion (required)')} data-testid="eng-xtalk-comment" />
            <button className="btn-navy sm" disabled={comment.trim().length < 2} data-testid="eng-xtalk-pass" onClick={async () => { if (await c.run({ op: 'engSign', user: v.user, key: st.key, ok: true, comment }, t('PD 面谈已签核', 'PD interview signed off'))) setComment(''); }}>✓ {t('通过', 'Pass')}</button>
            <button className="btn-line sm danger" disabled={comment.trim().length < 2} data-testid="eng-xtalk-fail" onClick={async () => { if (await c.run({ op: 'engSign', user: v.user, key: st.key, ok: false, comment }, t('已记录:这次没通过', 'Recorded: not passed this time'))) setComment(''); }}>✗ {t('没通过', 'Not passed')}</button>
          </div>
        </div>
      );
    } else info = <span style={hint}>{st.state === 'failed' && last ? `${t('上次没通过:', 'Last time not passed: ')}${last.comment}` : t('由 PD / BD 面谈后签核', 'PD / BD sign this off after the interview')}</span>;
  }

  return (
    <div data-testid="eng-step" data-key={st.key} data-kind={st.kind} data-state={st.state} style={{ padding: '10px 16px', borderTop: '1px solid var(--row-line)', opacity: st.state === 'locked' ? 0.7 : 1 }}>
      <div style={row}>
        <StateTag st={st} t={t} />
        <span style={{ fontSize: 13, fontWeight: 600, flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere' }} data-testid="eng-step-text">{lang === 'zh' ? st.zh : st.en || st.zh}</span>
        {act}
      </div>
      {info && <div style={{ marginTop: 4 }}>{info}</div>}
      {below}
      <History list={st.history} t={t} />
    </div>
  );
}

function DirBlock({ dv, c, t }: { dv: EDirView; c: Ctx; t: T }) {
  const { lang } = useLang();
  return (
    <div data-testid="eng-dir" data-dir={dv.dir} data-level={dv.level} data-done={dv.done ? '1' : '0'}>
      <div style={{ ...row, padding: '8px 16px', background: '#faf9f6', borderTop: '1px solid var(--row-line)' }}>
        <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{dirLabel(c.b.eng!.dirs, dv.dir, lang)}</b>
        <span className="badge" style={{ background: '#eef2f8', color: '#2c4a78' }} data-testid="eng-dir-level">{lvName(dv.level, lang)}</span>
        {dv.done && <span style={{ fontSize: 12, color: '#0f6a48', fontWeight: 600 }}>✓ {t('这个方向这一关过了', 'Done for this direction')}</span>}
      </div>
      {dv.steps.map((st) => <StepRow key={st.key} st={st} c={c} t={t} />)}
    </div>
  );
}

/* e0Extra(REQ-108):关 E0 里 PD 勾选多出来的那几步(由调用的页面传进来;没有就不画) */
export function EngPath107({ v, b, onData, e0Extra }: { v: EngView; b: Bundle; onData: (b: Bundle) => void; e0Extra?: React.ReactNode }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [sel, setSel] = useState<EStageId | null>(null);
  const [quiz, setQuiz] = useState<EStepView | null>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [add, setAdd] = useState('');
  const eng = b.eng;
  if (!eng) return null;
  const self = v.user === b.me.name;
  const rev = !self && (b.me.admin || b.me.mentees.includes(v.user));
  const admin = !self && b.me.admin;
  const run: Run = async (body, ok) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data);
    if (ok) setToast(typeof ok === 'string' ? ok : ok(r.data.result));
    return true;
  };
  const c: Ctx = { v, b, self, rev, admin, run, quiz: setQuiz, doc: setDoc };
  const cur: EStageView = v.stages.find((s) => s.id === (sel || v.now)) || v.stages[0];
  const dn = (k: string) => dirLabel(eng.dirs, k, lang);
  const pos = (k: string) => b.positions.find((p) => p.key === k)?.name || k;
  const stText = (s: EStageView) => (s.status === 'passed' ? t('已通过', 'Passed') : s.status === 'open' ? t('进行中', 'In progress') : t('未解锁', 'Locked'));
  const stTone = (s: EStageView) => (s.status === 'passed' ? TONE.passed : s.status === 'open' ? TONE.submitted : TONE.locked);
  const status = v.status === 'confirmed' ? t('已转正', 'Confirmed') : v.status === 'ended' ? t('试用结束', 'Probation ended') : t('新人期', 'Induction');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="eng-path" data-user={v.user} data-now={v.now} data-status={v.status}>
      <div className="panel" style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="eng-head">
        <div style={row}>
          <b style={{ fontSize: 14, color: 'var(--navy900)' }}>{t('工程师成长路径', 'Engineer growth path')}{self ? '' : ` · ${v.user}`}</b>
          <span className="badge" style={{ background: v.status === 'confirmed' ? TONE.passed[0] : '#eef2f8', color: v.status === 'confirmed' ? TONE.passed[1] : '#2c4a78' }} data-testid="eng-status">{status}</span>
        </div>
        <div style={hint} data-testid="eng-meta">
          {t('带教人', 'Mentor')}: {v.mentor || '—'} · {t('新人期开始', 'Induction started')}: <span data-testid="eng-start">{fmtDay(v.noviceStart)}</span>
          {v.place ? ` · ${t('起步级别', 'Starting level')}: ${pos(v.place.level)} · ${t(`学习期 ${v.place.weeks} 周`, `${v.place.weeks}-week learning period`)}` : ''}
        </div>
        {v.place && (
          <div style={row} data-testid="eng-dirs">
            <span style={hint}>{t('在学的方向:', 'Directions: ')}</span>
            {v.dirs.map((k) => (
              <span key={k} className="badge" style={{ background: '#eef2f8', color: '#2c4a78' }} data-testid="eng-dir-chip" data-dir={k}>
                {dn(k)} · {lvName(v.levels[k] || 0, lang)}
                {rev && v.live && v.dirs.length > 1 && !eDirUsed(v, k) && (
                  <button style={{ ...linkBtn, marginLeft: 4 }} title={t('移除这个方向(还没有任何记录)', 'Remove this direction (no records yet)')} data-testid="eng-drop-dir" data-dir={k}
                    onClick={() => run({ op: 'engDropDir', user: v.user, dir: k }, t('已移除', 'Removed'))}>✕</button>
                )}
              </span>
            ))}
            {rev && v.live && v.more.length > 0 && (
              <>
                <select className="in sm" value={add} onChange={(e) => setAdd(e.target.value)} data-testid="eng-add-dir">
                  <option value="">{t('+ 加开一个方向…', '+ Add a direction…')}</option>
                  {v.more.map((k) => <option key={k} value={k}>{dn(k)}</option>)}
                </select>
                {add && <button className="btn-line sm" data-testid="eng-add-dir-ok" onClick={async () => { if (await run({ op: 'engAddDir', user: v.user, dir: add }, t('已加开', 'Added'))) setAdd(''); }}>{t('加开', 'Add')}</button>}
              </>
            )}
          </div>
        )}
        {!v.live && <div style={hint}>{v.status === 'confirmed' ? t('已转正:下面是只读的记录。', 'Confirmed — the records below are read-only.') : t('已不在新人期:下面是只读的记录。', 'No longer in the induction — the records below are read-only.')}</div>}
      </div>

      <div className="panel" style={{ padding: '12px 14px' }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {v.stages.map((s) => {
            const [bg, color] = stTone(s);
            return (
              <button key={s.id} onClick={() => setSel(s.id)} data-testid="eng-stage" data-id={s.id} data-status={s.status}
                style={{ flex: 1, minWidth: 140, textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
                  border: cur.id === s.id ? '2px solid var(--navy900)' : '1px solid var(--border)', background: s.status === 'locked' ? '#faf9f6' : '#fff', opacity: s.status === 'locked' ? 0.75 : 1 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{lang === 'zh' ? s.whenZh : s.whenEn || s.whenZh}</div>
                <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)', margin: '3px 0 6px' }} data-testid="eng-stage-name">{eStageName(s, lang)}</div>
                <span className="badge" style={{ background: bg, color }}>{stText(s)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel clip" data-testid="eng-detail" data-id={cur.id} data-status={cur.status}>
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 6, justifyContent: 'flex-start', padding: '12px 16px' }}>
          <span className="panel-title">{eStageName(cur, lang)}</span>
          <span style={hint}>{lang === 'zh' ? cur.whenZh : cur.whenEn || cur.whenZh}</span>
        </div>
        <div style={{ padding: '8px 16px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="eng-result">
          {t('过关结果:', 'Outcome: ')}{lang === 'zh' ? cur.resultZh : cur.resultEn || cur.resultZh}
        </div>
        {cur.id === 'ex' && (
          <div style={{ padding: '0 16px 10px', fontSize: 12.5, color: v.pre.met ? '#0f6a48' : '#8a5a00' }} data-testid="eng-pre" data-met={v.pre.met ? '1' : '0'}>
            {v.pre.met ? '✓ ' : '○ '}{lang === 'zh' ? ePre.zh : ePre.en}
            {t(`(现在:「可独立」${v.pre.indep} 个,到「可协助」的 ${v.pre.assist} 个)`, ` (now: ${v.pre.indep} at “Independent”, ${v.pre.assist} at “Can assist” or above)`)}
            {!v.pre.met && v.status === 'novice' ? t(' —— 不满足时下面两项都不能做', ' — both items below stay disabled until it is met') : ''}
          </div>
        )}
        {cur.status === 'locked' && cur.id !== 'ex' && <div style={{ padding: '0 16px 10px', ...hint }}>{t('关 E0 的定级结果填了以后解锁;关 E1、关 E2 可以同时进行。', 'Unlocks once the Stage E0 placement is recorded; Stages E1 and E2 can run in parallel.')}</div>}
        {cur.list.map((st) => <StepRow key={st.key} st={st} c={c} t={t} />)}
        {cur.id === 'e0' && e0Extra}
        {cur.dirs.map((dv) => <DirBlock key={dv.dir} dv={dv} c={c} t={t} />)}
        {cur.id !== 'e0' && cur.id !== 'ex' && cur.dirs.length === 0 && <div style={{ padding: '10px 16px', ...hint }}>{t('定级时选了方向以后,这里按方向列出每一步。', 'Once directions are picked at placement, each step is listed here per direction.')}</div>}
      </div>

      {quiz && <QuizModal stepKey={quiz.key} eng={{ bank: quiz.bank, title: `${lang === 'zh' ? quiz.zh : quiz.en || quiz.zh}${quiz.dir ? ` · ${dn(quiz.dir)}` : ''}` }} onClose={() => setQuiz(null)} onDone={onData} />}
      {doc && <DocPeek id={doc} onClose={() => setDoc(null)} />}
    </div>
  );
}

/* ── 「待我评估」里工程师的事:等定级结果、学员交上来的 AV 平台 / 三样实操 / 独立出方案、转正的 PD 面谈(只给 PD / BD) ──
   交上来的那几样可以直接在这里签核或退回;定级结果和 PD 面谈要看这个人前面的内容,点过去在成长档案的「关卡」里做。 */
export function EngQueue107({ b, onData, openProfile }: { b: Bundle; onData: (b: Bundle) => void; openProfile: (user: string, block?: string) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [open, setOpen] = useState<string | null>(null);
  const eng = b.eng;
  if (!eng || !eng.queue.length) return null;
  const run: Run = async (body, ok) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setOpen(null);
    if (ok) setToast(typeof ok === 'string' ? ok : ok(r.data.result));
    return true;
  };
  const kindName = (k: string) => ({ place: t('工程师 · 定级', 'Engineer · placement'), av: t('工程师 · 签核', 'Engineer · sign-off'), task: t('工程师 · 实操签核', 'Engineer · task sign-off'),
    solo: t('工程师 · 独立出方案', 'Engineer · independent proposal'), xtalk: t('工程师 · 转正面谈', 'Engineer · confirmation interview') } as Record<string, string>)[k] || k;
  const ready = eng.queue.filter((q) => q.ready).length;
  return (
    <div className="panel clip" data-testid="eng-queue" data-n={eng.queue.length} data-ready={ready}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('工程师路径 · 待我评估', 'Engineer path · waiting for me')} ({ready})</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('关 E0 – E3、转正;交上来的可以直接签核,定级结果和 PD 面谈到成长档案里做', 'Stages E0 – E3 and confirmation; submissions can be signed off here, placements and PD interviews in the growth profile')}</span>
      </div>
      {eng.queue.map((q) => {
        const id = `${q.kind}:${q.user}:${q.key}:${q.id}`;
        const v = b.people.find((x) => x.user === q.user)?.eng || null;
        const st = v ? eStepOf(v, q.key) : undefined;
        const rec = st?.history[st.history.length - 1];
        const inline = (q.kind === 'av' || q.kind === 'task' || q.kind === 'solo') && v && st && rec && rec.status === 'submitted';
        return (
          <div key={id} data-testid="eng-queue-item" data-kind={q.kind} data-user={q.user} data-key={q.key} data-ready={q.ready ? '1' : '0'}
            style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', opacity: q.ready ? 1 : 0.7 }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge" style={{ background: '#e8eff9', color: '#2F6FB0' }}>{kindName(q.kind)}</span>
              <b style={{ fontSize: 13.5 }}>{q.user}</b>
              <span style={{ fontSize: 13, flex: '1 1 200px', minWidth: 0, overflowWrap: 'anywhere' }}>{q.dir ? `${dirLabel(eng.dirs, q.dir, lang)} · ` : ''}{lang === 'zh' ? q.zh : q.en || q.zh}</span>
              {q.id > 0 && q.at > 0 && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{fmtDay(q.at)}</span>}
              {!q.ready && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{q.kind === 'place' ? t('还在等自评 / 面谈 / 技术摸底', 'Waiting for the self-assessment / interview / placement test') : t('技术笔试还没过', 'Written exam not passed yet')}</span>}
              {inline
                ? <button className="btn-line sm" data-testid="eng-queue-open" onClick={() => setOpen(open === id ? null : id)}>{open === id ? t('收起', 'Close') : t('签核', 'Review')}</button>
                : <button className="btn-line sm" data-testid="eng-queue-go" onClick={() => openProfile(q.user, 'stages')}>{q.kind === 'place' ? t('去填定级结果 →', 'Record the placement →') : q.kind === 'xtalk' ? t('去签 PD 面谈 →', 'Sign the PD interview →') : t('去看 →', 'Open →')}</button>}
            </div>
            {(q.note || q.project || q.path) && (
              <div style={{ fontSize: 12.5, marginTop: 6, overflowWrap: 'anywhere' }} data-testid="eng-queue-note">
                {q.note}{q.project ? <span style={{ color: 'var(--text2)' }}> · {t('项目', 'Project')}:{q.project}</span> : null}{q.path ? <span style={{ color: 'var(--text2)' }}> · {t('文件', 'Files')}:{q.path}</span> : null}
              </div>
            )}
            {inline && open === id && <ReviewBox st={st} rec={rec} c={{ v, b, self: false, rev: true, admin: b.me.admin, run, quiz: () => undefined, doc: () => undefined }} t={t} />}
          </div>
        );
      })}
    </div>
  );
}

