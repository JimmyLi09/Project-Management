'use client';

/* ===== REQ-093 · 入职定级五步 =====
   ① 自评问卷(原有)② 业务摸底测验 ③ 管理案例题 ④ 面谈追问(原有)⑤ 定级结果(加:要修的模块、技能模块、学习期 → 生成个人计划草稿)
   这个文件里:
   - 学员:关 0 里多出来的两行(摸底测验、管理案例题)、做题的两个窗口、在职的人的「管理测评」那一块
   - 带教人、PD / BD:「入职定级」页签(五步说明、在等定级的人、在职测评、已完成的)、案例题打分、第 5 步的表单
   - PD / BD:案例题库与评分细则(带教人只读)
   评分细则只有带教人、PD / BD 拿得到(后端不发给学员);学员只看得到自己的分数和评语。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { ASSIST, LEVELS, TRAIN_BIZ, bizLabel } from '@/lib/train';
import { biSplit } from '@/lib/train068';
import type { QuizQuestion } from '@/lib/training';
import { PLAN_WEEKS } from '@/lib/plan092';
import { E0_EXTRA } from '@/lib/picks108';
import {
  CASE_FULL, CASE_MAX, FIVE, FIVE_LABEL, PLACE_STEPS, PROBE_KEY, STEP_LABEL, caseTotal, prePicked, weakMods,
  type CaseCfg, type CaseDef, type CaseView, type PlaceStep, type PlaceView, type RubricRow,
} from '@/lib/place093';
import { fmtDay, trainAct, type Bundle } from './shared';

type Run = (body: Record<string, unknown>) => Promise<boolean>;
type T = (zh: string, en: string) => string;
const GREEN = ['#e6f2ec', '#0f6a48'], AMBER = ['#fbf0dc', '#a8690b'], GREY = ['#f1efea', '#5b564c'], PURPLE = ['#efe8f8', '#7A4FB5'], RED = ['#fdecea', '#98342b'];

/* 每一步现在到哪了(一小格):文字 + 颜色 */
function stepText(pv: PlaceView, k: PlaceStep, t: T): [string, string[]] {
  const s = pv.steps[k];
  if (s === 'na') return [t('没有这一步', 'not part of this one'), GREY];
  if (s === 'skipped') return [t('已跳过', 'skipped'), PURPLE];
  if (k === 'self') return s === 'done' ? [t('已填', 'filled in'), GREEN] : [t('还没填', 'not filled in'), GREY];
  if (k === 'probe') return s === 'done' ? [t(`${pv.probe?.score} 分`, `${pv.probe?.score} pts`), GREEN] : pv.probe?.state === 'noquiz' ? [t('题库还没有题', 'no questions yet'), RED] : [t('还没做', 'not done'), GREY];
  if (k === 'case') return s === 'done' ? [`${pv.case.total} / ${CASE_FULL}`, GREEN] : s === 'wait' ? [t('待打分', 'to score'), AMBER] : s === 'doing' ? [t('在做', 'in progress'), AMBER] : pv.case.state === 'nocase' ? [t('题库没有可抽的案例', 'no case available'), RED] : [t('还没做', 'not done'), GREY];
  if (k === 'talk') return s === 'done' ? [t('已签核', 'signed off'), GREEN] : s === 'wait' ? [t('待签核', 'to sign off'), AMBER] : [t('还没做', 'not done'), GREY];
  return s === 'done' ? [pv.kind === 'entry' ? t('已定级', 'placed') : t('已填', 'recorded'), GREEN] : [t('待填', 'to record'), GREY];
}
export function StepChips({ pv }: { pv: PlaceView }) {
  const { lang, t } = useLang();
  const list = PLACE_STEPS.filter((k) => pv.kind === 'entry' || pv.steps[k] !== 'na');
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }} data-testid="place-steps">
      {list.map((k) => {
        const [txt, c] = stepText(pv, k, t);
        return <span key={k} className="badge" data-testid="place-step" data-step={k} data-state={pv.steps[k]} style={{ background: c[0], color: c[1], fontWeight: 600 }}>{pv.kind === 'entry' ? `${PLACE_STEPS.indexOf(k) + 1} ` : ''}{STEP_LABEL[k][lang]} · {txt}</span>;
      })}
    </span>
  );
}
const modName = (b: Bundle, id: string, lang: 'zh' | 'en') => { const m = b.config.mods?.find((x) => x.id === id); return m ? `${id} ${lang === 'zh' ? m.zh : m.en || m.zh}` : id; };
const skillName = (b: Bundle, id: string, lang: 'zh' | 'en') => { const c = b.skills.find((x) => x.id === id); return c ? `${c.code} ${lang === 'zh' ? c.zh : c.en || c.zh}` : id; };

/* ── 学员:摸底测验的窗口(和关卡测验同一种题,交卷后只显示得分) ── */
function ProbeModal({ onClose, onDone }: { onClose: () => void; onDone: (b: Bundle) => void }) {
  const { t } = useLang();
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [err, setErr] = useState('');
  const [ans, setAns] = useState<Record<string, string[]>>({});
  const [res, setRes] = useState<{ score: number; right: number; total: number } | null>(null);
  useEffect(() => {
    fetch(`/api/train/quiz?key=${encodeURIComponent(PROBE_KEY)}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'error'); return; }
      setQs(j.questions);
    });
  }, []);
  const pick = (q: QuizQuestion, k: string) => setAns((a) => {
    const cur = a[q.id] || [];
    return { ...a, [q.id]: q.kind === 'multi' ? (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]) : [k] };
  });
  async function submit() {
    if (!confirm(t('摸底测验只考一次,确定交卷?', 'The baseline quiz is taken once only. Submit now?'))) return;
    const r = await trainAct({ op: 'probe', answers: ans });
    if (!r.ok) { setErr(r.error); return; }
    setRes(r.data.result as never);
    onDone(r.data);
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 680, maxHeight: '86vh', overflow: 'auto' }} data-testid="probe-modal">
        <h2>{t('业务摸底测验', 'Baseline quiz')} <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 400 }}>{t('只考一次 · 不设通过线,只记得分 · 不算关 1 的测验', 'taken once · no pass mark, the score is only recorded · does not count as the Stage 1 quiz')}</span></h2>
        {err && <div className="login-err">{err}</div>}
        {res ? (
          <div data-testid="probe-result" style={{ padding: 16, fontSize: 15, fontWeight: 700, color: 'var(--navy900)' }}>
            {t(`${res.score} 分(答对 ${res.right} / ${res.total})`, `${res.score} (${res.right} / ${res.total} right)`)}
            <div style={{ fontSize: 12.5, fontWeight: 400, color: 'var(--text2)', marginTop: 6 }}>{t('带教人面谈时会参考这个分数。关 1 的「SOP 基础测验」到时候照常要考。', 'Your mentor will refer to this score in the interview. The Stage 1 “SOP basics quiz” still has to be taken later as usual.')}</div>
          </div>
        ) : qs && qs.map((q, i) => (
          <div key={q.id} style={{ padding: '10px 0', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{i + 1}. {biSplit(q.q).zh} {q.kind === 'multi' && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('(多选)', '(multiple)')}</span>}
              {biSplit(q.q).en && <div style={{ fontWeight: 400, color: 'var(--text2)' }}>{biSplit(q.q).en}</div>}</div>
            {q.options.map((o) => (
              <label key={o.key} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0', cursor: 'pointer' }}>
                <input type={q.kind === 'multi' ? 'checkbox' : 'radio'} name={q.id} checked={(ans[q.id] || []).includes(o.key)} onChange={() => pick(q, o.key)} data-testid="probe-opt" data-q={i} data-k={o.key} />
                <span>{biSplit(o.text).zh}{biSplit(o.text).en && <span style={{ color: 'var(--text2)' }}> · {biSplit(o.text).en}</span>}</span>
              </label>
            ))}
          </div>
        ))}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{res ? t('关闭', 'Close') : t('取消', 'Cancel')}</button>
          {!res && qs && <button className="btn-navy" onClick={submit} data-testid="probe-submit">{t('交卷', 'Submit')}</button>}
        </div>
      </div>
    </div>
  );
}

/* ── 学员:管理案例题的窗口(开始 → 计时 → 五格 → 提交后不能改) ── */
function CaseModal({ pv, run, onClose }: { pv: PlaceView; run: Run; onClose: () => void }) {
  const { lang, t } = useLang();
  const c = pv.case;
  const [ans, setAns] = useState<string[]>(FIVE.map((_, i) => c.answers[i] || ''));
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const h = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(h); }, []);
  const secs = c.startedAt ? Math.max(0, Math.floor((now - c.startedAt) / 1000)) : 0;
  const over = secs > c.minutes * 60;
  const body = (extra: Record<string, unknown>) => ({ op: 'caseSubmit', id: c.id, answers: ans, ...extra });
  return (
    <div className="overlay">
      <div className="modal" style={{ maxWidth: 760, maxHeight: '90vh', overflow: 'auto' }} data-testid="case-modal" data-state={c.state}>
        <h2>{t('管理案例题', 'Management case')} <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 400 }}>{t(`建议 ${c.minutes} 分钟 · 超时只标出来,不影响提交`, `about ${c.minutes} minutes suggested · going over is only flagged, you can still submit`)}</span></h2>
        {c.state === 'todo' ? (
          <div style={{ fontSize: 13, lineHeight: 1.7 }}>
            <p>{t('点「开始」后系统会从题库里随机给你一个案例,并开始计时。请用「五问」写出你会怎样向主管汇报:', 'When you click Start you get a random case from the bank and the timer starts. Use the five questions to write how you would report to your supervisor:')}</p>
            <ol style={{ margin: '6px 0 10px 20px' }}>{FIVE.map((k) => <li key={k}>{FIVE_LABEL[k][lang]}</li>)}</ol>
            <p style={{ color: 'var(--text2)' }}>{t('可以先存草稿;提交以后不能再改。带教人或 PD / BD 会给每一问打 0 – 2 分。这个分数只用来排你的学习计划,不影响过关,也不进 KPI。', 'You can save a draft; once submitted it cannot be changed. Your mentor or PD / BD give each question 0 – 2. The score is only used to plan your learning — it does not affect passing stages and does not go into KPI.')}</p>
          </div>
        ) : (
          <>
            <div style={{ padding: '10px 14px', background: '#faf9f6', border: '1px solid var(--border)', borderRadius: 8, fontSize: 13.5, lineHeight: 1.7 }} data-testid="case-text">{lang === 'zh' ? c.zh : c.en || c.zh}</div>
            <div data-testid="case-timer" data-over={over ? '1' : '0'} style={{ fontSize: 12.5, margin: '8px 0', fontWeight: 600, color: over ? '#98342b' : 'var(--text2)' }}>
              ⏱ {t(`已用 ${Math.floor(secs / 60)} 分 ${secs % 60} 秒 / 建议 ${c.minutes} 分钟`, `${Math.floor(secs / 60)} min ${secs % 60} s used / ${c.minutes} min suggested`)}{over ? t(' · 已超过建议用时', ' · over the suggested time') : ''}
            </div>
            {FIVE.map((k, i) => (
              <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, fontWeight: 600, color: 'var(--navy900)', marginTop: 8 }}>
                {i + 1}. {FIVE_LABEL[k][lang]}
                <textarea className="in" style={{ minHeight: 64, fontWeight: 400 }} value={ans[i]} data-testid="case-box" data-i={i} onChange={(e) => setAns(ans.map((x, j) => (j === i ? e.target.value : x)))} />
              </label>
            ))}
          </>
        )}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose} data-testid="case-close">{t('关闭', 'Close')}</button>
          {c.state === 'todo' && <button className="btn-navy" data-testid="case-begin" onClick={() => run({ op: 'caseStart', ...(pv.review ? { review: pv.review } : {}) })}>▶ {t('开始(开始计时)', 'Start (the timer starts)')}</button>}
          {c.state === 'doing' && <button className="btn-line" data-testid="case-draft" onClick={() => run(body({ draft: true }))}>{t('存草稿', 'Save draft')}</button>}
          {c.state === 'doing' && <button className="btn-navy" data-testid="case-submit" disabled={!ans.some((x) => x.trim())}
            onClick={async () => { if (confirm(t('提交以后不能再改,确定提交?', 'Once submitted it cannot be changed. Submit now?')) && await run(body({}))) onClose(); }}>{t('提交', 'Submit')}</button>}
        </div>
      </div>
    </div>
  );
}

/* 一份作答:题目、五格答案、每问得分、评语。rubric 只有带教人 / PD / BD 传得进来(学员那边接口不给) */
export function CaseResult({ c, rubric }: { c: CaseView; rubric?: RubricRow[] }) {
  const { lang, t } = useLang();
  if (!c.id) return null;
  return (
    <div data-testid="case-result" data-state={c.state} style={{ fontSize: 12.5, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ padding: '8px 12px', background: '#faf9f6', border: '1px solid var(--border)', borderRadius: 8, lineHeight: 1.6 }}><b>{c.caseId}</b> · {lang === 'zh' ? c.zh : c.en || c.zh}</div>
      {c.submittedAt && <div style={{ color: c.over ? '#98342b' : 'var(--text2)' }} data-testid="case-used" data-over={c.over ? '1' : '0'}>{t(`${fmtDay(c.submittedAt)} 提交 · 用了 ${c.used} 分钟(建议 ${c.minutes} 分钟)${c.over ? ' · 超时' : ''}`, `Submitted ${fmtDay(c.submittedAt)} · took ${c.used} min (${c.minutes} suggested)${c.over ? ' · over time' : ''}`)}</div>}
      {FIVE.map((k, i) => (
        <div key={k} style={{ borderTop: '1px dashed var(--row-line)', paddingTop: 6 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'baseline' }}>
            <b style={{ color: 'var(--navy900)' }}>{i + 1}. {FIVE_LABEL[k][lang]}</b>
            <div style={{ flex: 1 }} />
            {c.scores && <b className="tnum" data-testid="case-q-score" data-i={i} style={{ color: c.scores[i] < CASE_MAX ? '#a8690b' : '#0f6a48' }}>{c.scores[i]} / {CASE_MAX}</b>}
          </div>
          <div style={{ whiteSpace: 'pre-wrap', color: c.answers[i] ? 'var(--text)' : 'var(--text2)' }}>{c.answers[i] || t('(没写)', '(left blank)')}</div>
          {rubric && c.scores && <div style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="case-q-rubric">{t('评分细则:', 'Rubric: ')}{(() => { const lv = rubric.find((r) => r.id === k)?.lv[c.scores![i]]; return lv ? (lang === 'zh' ? lv.zh : lv.en || lv.zh) : ''; })()}</div>}
        </div>
      ))}
      {c.scores && (
        <div style={{ borderTop: '1px solid var(--row-line)', paddingTop: 6 }}>
          <b data-testid="case-total" data-total={c.total ?? ''} style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{t(`共 ${c.total} / ${CASE_FULL} 分`, `Total ${c.total} / ${CASE_FULL}`)}</b>
          <span style={{ color: 'var(--text2)' }}> · {c.scoredBy} {fmtDay(c.scoredAt)}</span>
          {c.comment && <div data-testid="case-comment-text">{t('评语:', 'Comment: ')}{c.comment}</div>}
        </div>
      )}
    </div>
  );
}

/* ── 学员:关 0 里多出来的两行(第 2 步摸底测验、第 3 步管理案例题)。带教人看学员时也用这两行(只读) ── */
export function PlaceRows({ pv, b, onData, readOnly }: { pv: PlaceView; b: Bundle; onData: (b: Bundle) => void; readOnly?: boolean }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const [probe, setProbe] = useState(false);
  const [open, setOpen] = useState(false);
  const run: Run = async (body) => { const r = await trainAct(body); if (!r.ok) { setToast(r.error); return false; } onData(r.data); return true; };
  const can = !readOnly && pv.status === 'open';
  const row: React.CSSProperties = { padding: '10px 0', borderTop: '1px solid var(--row-line)' };
  const head = (k: 'probe' | 'case', tag: string) => {
    const [txt, c] = stepText(pv, k, t);
    return (
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{k === 'probe' ? (pv.kind === 'eng' ? t(E0_EXTRA.probe.zh, E0_EXTRA.probe.en) : t('业务摸底测验', 'Baseline quiz')) : t('管理案例题', 'Management case')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{tag}</span>
        <div style={{ flex: 1 }} />
        <span data-testid="place-my-state" style={{ fontSize: 12, color: c[1], fontWeight: 600 }}>{pv.steps[k] === 'done' ? '✓ ' : ''}{txt}</span>
      </div>
    );
  };
  const skipNote = (s: { by: string; at: number; reason: string } | null | undefined) => (s ? <div style={{ fontSize: 12, color: '#7A4FB5', marginTop: 4 }} data-testid="place-skip-note">{t(`${s.by} 在 ${fmtDay(s.at)} 跳过了这一步:${s.reason}`, `${s.by} skipped this step on ${fmtDay(s.at)}: ${s.reason}`)}</div> : null);
  return (
    <>
      {pv.probe && (
        <div style={row} data-testid="place-my-row" data-step="probe" data-state={pv.probe.state}>
          {head('probe', t('✍️ 测验 · 只考一次、只记得分', '✍️ Quiz · taken once, score only'))}
          {pv.probe.state === 'noquiz' && <div style={{ fontSize: 12, color: '#98342b', marginTop: 4 }}>{t('题库还没有题 —— 等 PD / BD 把题导进来,或者由 PD / BD 跳过这一步。', 'The question bank is still empty — wait for PD / BD to import the questions, or for PD / BD to skip this step.')}</div>}
          {pv.probe.state === 'done' && <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="probe-my-score">{t(`${pv.probe.score} 分(答对 ${pv.probe.right} / ${pv.probe.total}) · ${fmtDay(pv.probe.at)}`, `${pv.probe.score} (${pv.probe.right} / ${pv.probe.total} right) · ${fmtDay(pv.probe.at)}`)} <span style={{ color: 'var(--text2)' }}>{t('· 只记得分,不影响过关;关 1 的测验到时候照常要考', '· score only, it does not affect passing; the Stage 1 quiz is still taken later')}</span></div>}
          {skipNote(pv.probe.skip)}
          {can && pv.probe.state === 'todo' && <button className="btn-navy sm" style={{ marginTop: 6 }} data-testid="probe-start" onClick={() => setProbe(true)}>✍️ {t(`开始摸底测验 · ${pv.probe.n} 题`, `Start the baseline quiz · ${pv.probe.n} questions`)}</button>}
        </div>
      )}
      {(pv.steps.case !== 'na') && (
        <div style={row} data-testid="place-my-row" data-step="case" data-state={pv.case.state}>
          {head('case', t(`📝 用五问写汇报 · 建议 ${pv.case.minutes} 分钟`, `📝 A five-question report · about ${pv.case.minutes} minutes`))}
          {pv.case.state === 'nocase' && <div style={{ fontSize: 12, color: '#98342b', marginTop: 4 }}>{t('题库里现在没有可以给你的案例 —— 请找 PD / BD。', 'There is no case available for you right now — please ask PD / BD.')}</div>}
          {pv.case.state === 'submitted' && <div style={{ fontSize: 12, color: '#a8690b', marginTop: 4 }}>{t('已提交,等带教人或 PD / BD 打分。', 'Submitted — waiting for your mentor or PD / BD to score it.')}</div>}
          {skipNote(pv.case.skip)}
          {can && (pv.case.state === 'todo' || pv.case.state === 'doing') && <button className="btn-navy sm" style={{ marginTop: 6 }} data-testid="case-start" onClick={() => setOpen(true)}>📝 {pv.case.state === 'doing' ? t('继续写', 'Continue') : t('做案例题', 'Do the case')}</button>}
          {(pv.case.state === 'submitted' || pv.case.state === 'scored') && <div style={{ marginTop: 6 }}><CaseResult c={pv.case} /></div>}
        </div>
      )}
      {probe && <ProbeModal onClose={() => setProbe(false)} onDone={onData} />}
      {open && (pv.case.state === 'todo' || pv.case.state === 'doing') && <CaseModal pv={pv} run={run} onClose={() => setOpen(false)} />}
    </>
  );
}

/* ── 学员:在职的人被 PD / BD 发起的「管理测评」(只有案例题;结果 = 要修的模块 + 学习期) ── */
export function MyReviews({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const list = (b.place?.mine || []).filter((x) => x.kind === 'review');
  if (!list.length) return null;
  return (
    <div className="panel clip" data-testid="my-review">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('管理测评', 'Management review')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('做一道管理案例题,带教人或 PD / BD 打分后给你排要修的模块。不改业务级别,不影响 KPI。', 'Do one management case; after it is scored your mentor or PD / BD pick the modules for you. It does not change service levels or KPI.')}</span>
      </div>
      {list.map((pv) => (
        <div key={pv.review} style={{ padding: '4px 18px 12px' }} data-testid="my-review-item" data-status={pv.status}>
          <div style={{ fontSize: 12, color: 'var(--text2)', padding: '8px 0 2px' }}>{t(`${pv.openedBy} 在 ${fmtDay(pv.openedAt)} 发起`, `Started by ${pv.openedBy} on ${fmtDay(pv.openedAt)}`)}</div>
          <PlaceRows pv={pv} b={b} onData={onData} />
          {pv.result && (
            <div style={{ fontSize: 12.5, borderTop: '1px solid var(--row-line)', paddingTop: 8 }} data-testid="my-review-result">
              <b>{t('结果', 'Result')}</b> · {t('要修的模块:', 'Modules to take: ')}{(pv.result.mods || []).map((m) => modName(b, m, lang)).join(lang === 'zh' ? '、' : ', ') || t('没有', 'none')}
              {(pv.result.skills || []).length > 0 && <> · {t('技能模块:', 'Skill modules: ')}{pv.result.skills!.map((m) => skillName(b, m, lang)).join(lang === 'zh' ? '、' : ', ')}</>}
              {' · '}{t(`学习期 ${pv.result.weeks} 周`, `learning period ${pv.result.weeks} weeks`)} <span style={{ color: 'var(--text2)' }}>· {pv.result.by} {fmtDay(pv.result.at)}</span>
              {pv.result.comment && <div>{t('评语:', 'Comment: ')}{pv.result.comment}</div>}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ── 带教人、PD / BD:给案例题打分(每一问旁边列着评分细则) ── */
export function CaseScoreForm({ pv, cases, b, run }: { pv: PlaceView; cases: CaseCfg; b: Bundle; run: Run }) {
  const { lang, t } = useLang();
  const c = pv.case;
  const [sc, setSc] = useState<(number | null)[]>(FIVE.map((_, i) => (c.scores ? c.scores[i] : null)));
  const [comment, setComment] = useState(c.comment || '');
  const full = sc.every((x) => x != null);
  const weak = full ? weakMods(cases.rubric, sc as number[]) : [];
  return (
    <div data-testid="case-score-form" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8, fontSize: 12.5 }}>
      <div style={{ padding: '8px 12px', background: '#faf9f6', border: '1px solid var(--border)', borderRadius: 8, lineHeight: 1.6 }}><b>{c.caseId}</b> · {lang === 'zh' ? c.zh : c.en || c.zh}</div>
      <div style={{ color: c.over ? '#98342b' : 'var(--text2)' }} data-testid="case-used" data-over={c.over ? '1' : '0'}>{t(`${fmtDay(c.submittedAt)} 提交 · 用了 ${c.used} 分钟(建议 ${c.minutes} 分钟)${c.over ? ' · 超时(只标出来)' : ''}`, `Submitted ${fmtDay(c.submittedAt)} · took ${c.used} min (${c.minutes} suggested)${c.over ? ' · over time (flagged only)' : ''}`)}</div>
      {FIVE.map((k, i) => {
        const r = cases.rubric.find((x) => x.id === k)!;
        return (
          <div key={k} style={{ borderTop: '1px dashed var(--row-line)', paddingTop: 8, display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12 }} className="case-score-row">
            <div>
              <b style={{ color: 'var(--navy900)' }}>{i + 1}. {FIVE_LABEL[k][lang]}</b>
              <div style={{ whiteSpace: 'pre-wrap', marginTop: 4, color: c.answers[i] ? 'var(--text)' : 'var(--text2)' }} data-testid="case-answer" data-i={i}>{c.answers[i] || t('(没写)', '(left blank)')}</div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="case-rubric" data-i={i}>
              {r.lv.map((lv, v) => (
                <label key={v} style={{ display: 'flex', gap: 6, alignItems: 'baseline', cursor: 'pointer', padding: '3px 8px', borderRadius: 6, border: sc[i] === v ? '1px solid var(--navy900)' : '1px solid var(--border)', background: sc[i] === v ? '#eef2f8' : '#fff' }}>
                  <input type="radio" name={`cs-${c.id}-${i}`} checked={sc[i] === v} data-testid="case-score" data-i={i} data-v={v} onChange={() => setSc(sc.map((x, j) => (j === i ? v : x)))} />
                  <b className="tnum">{v}</b><span>{lang === 'zh' ? lv.zh : lv.en || lv.zh}</span>
                </label>
              ))}
              <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('不到 2 分 → ', 'Below 2 → ')}{r.mods.join(' · ') || '—'}</span>
            </div>
          </div>
        );
      })}
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填,学员看得到)', 'Comment (optional — the learner sees it)')} data-testid="case-comment" />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {full && <b data-testid="case-total-preview" style={{ color: 'var(--navy900)' }}>{t(`共 ${caseTotal(sc as number[])} / ${CASE_FULL} 分`, `Total ${caseTotal(sc as number[])} / ${CASE_FULL}`)}</b>}
        {full && <span data-testid="case-weak" style={{ color: 'var(--text2)' }}>{weak.length ? t(`弱项对应的模块:${weak.map((m) => modName(b, m, lang)).join('、')}(会在第 5 步预选)`, `Modules for the weak items: ${weak.map((m) => modName(b, m, lang)).join(', ')} (pre-ticked in step 5)`) : t('没有弱项', 'No weak items')}</span>}
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('学员看得到分数和评语,看不到评分细则', 'The learner sees the scores and comment, not the rubric')}</span>
        <button className="btn-navy sm" disabled={!full} data-testid="case-score-submit" onClick={() => run({ op: 'caseScore', id: c.id, scores: sc, comment })}>{c.scores ? t('改分', 'Update the score') : t('提交评分', 'Submit scores')}</button>
      </div>
    </div>
  );
}

/* ── 第 5 步:定级结果(入职)/ 测评结果(在职)。原来的业务、起步级别、评语不变;加:要修的管理模块、技能模块、学习期 ── */
export function PlaceForm({ pv, b, run }: { pv: PlaceView; b: Bundle; run: Run }) {
  const { lang, t } = useLang();
  const entry = pv.kind === 'entry';
  const picks = pv.picks || [];
  const [bizs, setBizs] = useState<string[]>([]);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [mods, setMods] = useState<string[]>(() => prePicked(picks));
  const [skills, setSkills] = useState<string[]>([]);
  const [weeks, setWeeks] = useState(String(PLAN_WEEKS.def));
  /* 案例题(重新)打分以后,弱项对应的模块跟着预选 */
  const pre = prePicked(picks).join();
  useEffect(() => { setMods((cur) => [...new Set([...cur, ...pre.split(',').filter(Boolean)])]); }, [pre]);
  const n = bizs.length;
  const w = Math.round(Number(weeks));
  const weeksOk = Number.isFinite(w) && w >= PLAN_WEEKS.min && w <= PLAN_WEEKS.max;
  const selfName = (v?: string) => ({ none: t('没做过', 'never'), done: t('做过', 'done it'), led: t('独立带过', 'led it') } as Record<string, string>)[v || 'none'];
  const ok = pv.ready && weeksOk && (!entry || (n >= 2 && n <= 3));
  const save = () => (entry
    ? run({ op: 'placement', user: pv.user, bizs, levels: Object.fromEntries(bizs.map((k) => [k, levels[k] ?? 0])), comment, mods, skills, weeks: w })
    : run({ op: 'reviewDone', id: pv.review, mods, skills, weeks: w, comment }));
  const h: React.CSSProperties = { fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginTop: 8 };
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="placement-form" data-kind={pv.kind}>
      {!pv.ready && <div style={{ fontSize: 12, color: '#98342b' }} data-testid="pl-missing">{entry
        ? t(`还不能填:${pv.missing.map((k) => STEP_LABEL[k].zh).join('、')} 还没完成(第 2、3 步可以请 PD / BD 跳过)。`, `Not yet: ${pv.missing.map((k) => STEP_LABEL[k].en).join(', ')} not finished (PD / BD can skip steps 2 and 3).`)
        : t('案例题打完分才能填结果。', 'Score the management case before recording the result.')}</div>}
      {/* 前面几步的结果:摸底得分、案例题得分 */}
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }} data-testid="pl-summary">
        {pv.probe && <span>{t('摸底测验:', 'Baseline quiz: ')}<b>{pv.probe.state === 'done' ? t(`${pv.probe.score} 分(${pv.probe.right} / ${pv.probe.total})`, `${pv.probe.score} (${pv.probe.right} / ${pv.probe.total})`) : pv.probe.state === 'skipped' ? t('已跳过', 'skipped') : t('还没做', 'not done')}</b></span>}
        {pv.steps.case !== 'na' && <span>{t('管理案例题:', 'Management case: ')}<b>{pv.case.state === 'scored' ? `${pv.case.total} / ${CASE_FULL}` : pv.case.state === 'skipped' ? t('已跳过', 'skipped') : pv.case.state === 'submitted' ? t('待打分', 'to score') : t('还没做', 'not done')}</b></span>}
        {!entry && <span style={{ color: 'var(--text2)' }}>{t('业务级别照能力矩阵,不在这里改', 'Service levels stay as in the matrix — not changed here')}</span>}
      </div>
      {entry && (
        <>
          <div style={h}>{t('新人期要带的业务和起步级别', 'Services for the induction and starting levels')}</div>
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('选 2 – 3 个新人期要带的业务;起步级别最高「可协助」(到「可独立」要在 Audax 独立带过项目并复盘)。', 'Pick 2 – 3 services; the starting level can go up to “Can assist” (Independent needs a project run and reviewed at Audax).')}</div>
          {TRAIN_BIZ.map((bz) => {
            const on = bizs.includes(bz.key);
            return (
              <div key={bz.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 190, cursor: 'pointer' }}>
                  <input type="checkbox" checked={on} data-testid="pl-biz" data-biz={bz.key} disabled={!on && n >= 3}
                    onChange={() => setBizs(on ? bizs.filter((x) => x !== bz.key) : [...bizs, bz.key])} />
                  {lang === 'zh' ? bz.zh : bz.en}
                </label>
                <span style={{ fontSize: 11.5, color: 'var(--text2)', minWidth: 90 }}>{t('自评:', 'Self: ')}{selfName(pv.self?.[bz.key])}</span>
                {on && (
                  <select className="in sm" value={levels[bz.key] ?? 0} data-testid="pl-level" data-biz={bz.key} onChange={(e) => setLevels({ ...levels, [bz.key]: Number(e.target.value) })}>
                    {LEVELS.filter((l) => l.v <= ASSIST).map((l) => <option key={l.v} value={l.v}>{lang === 'zh' ? l.zh : l.en}</option>)}
                  </select>
                )}
              </div>
            );
          })}
        </>
      )}
      <div style={h}>{t('要修的管理模块', 'Management modules to take')}</div>
      {entry && <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('M0、M3、M5、M7 是出关前提,固定勾上;案例题里不到 2 分的那几问对应的模块已经预选,可以改。', 'M0, M3, M5 and M7 are exit prerequisites and stay ticked; the modules for the case questions scored below 2 are pre-ticked and can be changed.')}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(250px,1fr))', gap: '4px 12px' }}>
        {picks.map((p) => {
          const on = !p.passed && (p.fixed || mods.includes(p.id));
          return (
            <label key={p.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, cursor: p.fixed || p.passed ? 'default' : 'pointer', opacity: p.passed ? 0.6 : 1 }}>
              <input type="checkbox" checked={on} disabled={p.fixed || p.passed} data-testid="pl-mod" data-mod={p.id} data-fixed={p.fixed ? '1' : '0'} data-weak={p.weak ? '1' : '0'}
                onChange={() => setMods(mods.includes(p.id) ? mods.filter((x) => x !== p.id) : [...mods, p.id])} />
              <span><b>{p.id}</b> {lang === 'zh' ? p.zh : p.en || p.zh}</span>
              {p.passed && <span className="badge" style={{ background: GREEN[0], color: GREEN[1] }}>{t('已过关', 'passed')}</span>}
              {p.fixed && !p.passed && <span className="badge" style={{ background: GREY[0], color: GREY[1] }}>{t('固定', 'fixed')}</span>}
              {p.weak && !p.passed && <span className="badge" data-testid="pl-weak" style={{ background: AMBER[0], color: AMBER[1] }}>{t('案例题弱项', 'weak in the case')}</span>}
            </label>
          );
        })}
      </div>
      {b.skills.length > 0 && (
        <>
          <div style={h}>{t('技能模块(可选)', 'Skill modules (optional)')}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(250px,1fr))', gap: '4px 12px' }}>
            {b.skills.map((c) => (
              <label key={c.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12.5, cursor: 'pointer' }}>
                <input type="checkbox" checked={skills.includes(c.id)} data-testid="pl-skill" data-id={c.id} onChange={() => setSkills(skills.includes(c.id) ? skills.filter((x) => x !== c.id) : [...skills, c.id])} />
                <span><b>{c.code}</b> {lang === 'zh' ? c.zh : c.en || c.zh}</span>
              </label>
            ))}
          </div>
        </>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8, fontSize: 12.5 }}>
        <b style={{ color: 'var(--text2)', fontSize: 12 }}>{t('学习期', 'Learning period')}</b>
        <input className="in sm" type="number" min={PLAN_WEEKS.min} max={PLAN_WEEKS.max} style={{ width: 70 }} value={weeks} onChange={(e) => setWeeks(e.target.value)} data-testid="pl-weeks" />
        <span>{t('周', 'weeks')}</span>
        <span style={{ fontSize: 11.5, color: weeksOk ? 'var(--text2)' : '#98342b' }}>{t(`${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} 周,默认 ${PLAN_WEEKS.def} 周`, `${PLAN_WEEKS.min} – ${PLAN_WEEKS.max} weeks, ${PLAN_WEEKS.def} by default`)}</span>
      </div>
      <div style={{ fontSize: 12, color: pv.hasPlan ? '#a8690b' : 'var(--text2)' }} data-testid="pl-plan-note" data-has={pv.hasPlan ? '1' : '0'}>
        {pv.hasPlan
          ? t(`${pv.user} 已经有一份没结束的个人计划:保存后不会另建草稿,选的模块和学习期只记在这里,请到那份计划里自己调整。`, `${pv.user} already has an open personal plan: no new draft is created on save; the chosen modules and learning period are only recorded here — adjust that plan yourself.`)
          : entry
            ? t('保存后会按上面选的业务、模块和学习期自动排一份个人计划草稿,等 PD / BD 定稿(定稿前可以再调整)。', 'On save, a personal plan draft is arranged automatically from the services, modules and learning period above, and waits for PD / BD to finalise it (it can be adjusted before that).')
            : t('保存后会按上面选的模块和学习期自动排一份个人计划草稿,等 PD / BD 定稿(定稿前可以再调整)。', 'On save, a personal plan draft is arranged automatically from the modules and learning period above, and waits for PD / BD to finalise it (it can be adjusted before that).')}
      </div>
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={entry ? t('面谈记录 / 说明(选填)', 'Interview notes (optional)') : t('评语(选填)', 'Comment (optional)')} data-testid="pl-comment" />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {entry && <span style={{ fontSize: 12, color: n < 2 || n > 3 ? '#98342b' : 'var(--text2)' }}>{t(`已选 ${n} 个业务(要 2 – 3 个)`, `${n} services chosen (2 – 3 needed)`)}</span>}
        <div style={{ flex: 1 }} />
        <button className="btn-navy sm" data-testid="pl-save" disabled={!ok} onClick={save}>{entry ? t('保存定级', 'Save placement') : t('保存测评结果', 'Save the review result')}</button>
      </div>
    </div>
  );
}

/* PD / BD:跳过第 2 / 3 步(必须写原因) */
function SkipBox({ user, step, run }: { user: string; step: 'probe' | 'case'; run: Run }) {
  const { t } = useLang();
  const [on, setOn] = useState(false);
  const [reason, setReason] = useState('');
  if (!on) return <button className="btn-line sm" data-testid="place-skip" data-step={step} onClick={() => setOn(true)}>{t('跳过这一步', 'Skip this step')}</button>;
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      <input className="in sm" style={{ minWidth: 220 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('原因(必填,会记下来)', 'Reason (required, it is recorded)')} data-testid="place-skip-reason" />
      <button className="btn-navy sm" disabled={reason.trim().length < 2} data-testid="place-skip-ok" onClick={async () => { if (await run({ op: 'placeSkip', user, step, reason })) setOn(false); }}>{t('确定跳过', 'Confirm skip')}</button>
      <button className="btn-line sm" onClick={() => setOn(false)}>{t('取消', 'Cancel')}</button>
    </span>
  );
}

/* 一个人的详情:每一步的结果和能做的事。
   REQ-108:kind = 'eng' 是工程师关 E0 里 PD 勾选多出来的那两步(SOP 基础摸底测验、管理案例题)—— 只有这两段,定级结果在工程师的关 E0 里填 */
export function PlaceDetail({ pv, b, run }: { pv: PlaceView; b: Bundle; run: Run }) {
  const { lang, t } = useLang();
  const [comment, setComment] = useState('');
  const [rescore, setRescore] = useState(false);
  const [showQ, setShowQ] = useState(false);
  const entry = pv.kind === 'entry';
  const eng = pv.kind === 'eng';
  const open = pv.status === 'open';
  const talk = entry ? b.people.find((p) => p.user === pv.user)?.stages.find((s) => s.key === 's0')?.steps.find((s) => s.def.kind === 'task') : undefined;
  const sec: React.CSSProperties = { borderTop: '1px dashed var(--row-line)', padding: '10px 0' };
  const title = (k: PlaceStep, extra?: React.ReactNode) => (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{entry ? `${PLACE_STEPS.indexOf(k) + 1}. ` : ''}{eng && (k === 'probe' || k === 'case') ? E0_EXTRA[k][lang] : STEP_LABEL[k][lang]}</b>
      {(() => { const [txt, c] = stepText(pv, k, t); return <span className="badge" style={{ background: c[0], color: c[1] }}>{txt}</span>; })()}
      <div style={{ flex: 1 }} />{extra}
    </div>
  );
  const skipLine = (s: { by: string; at: number; reason: string } | null | undefined) => (s ? <div style={{ fontSize: 12, color: '#7A4FB5', marginTop: 4 }} data-testid="place-skip-note">{t(`${s.by} 在 ${fmtDay(s.at)} 跳过:${s.reason}`, `Skipped by ${s.by} on ${fmtDay(s.at)}: ${s.reason}`)}</div> : null);
  const cases = b.place.cases;
  return (
    <div data-testid="place-detail" data-user={pv.user} style={{ padding: '2px 18px 12px', background: '#fdfcfa' }}>
      {entry && (
        <div style={sec} data-testid="place-sec" data-step="self">
          {title('self')}
          {pv.self && <div style={{ fontSize: 12.5, marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>{TRAIN_BIZ.map((bz) => <span key={bz.key}>{lang === 'zh' ? bz.zh : bz.en}:<b>{({ none: t('没做过', 'never'), done: t('做过', 'done it'), led: t('独立带过', 'led it') } as Record<string, string>)[pv.self?.[bz.key] || 'none']}</b></span>)}</div>}
        </div>
      )}
      {pv.probe && (
        <div style={sec} data-testid="place-sec" data-step="probe">
          {title('probe', open && b.me.admin && (pv.probe.state === 'todo' || pv.probe.state === 'noquiz') ? <SkipBox user={pv.user} step="probe" run={run} /> : null)}
          {pv.probe.state === 'noquiz' && <div style={{ fontSize: 12, color: '#98342b', marginTop: 4 }}>{t('题库还没有题(用的是关 1「SOP 基础测验」那一份题库)。PD / BD 可以先把题导进来,或者跳过这一步。', 'The question bank is still empty (it is the Stage 1 “SOP basics quiz” bank). PD / BD can import the questions first, or skip this step.')}</div>}
          {pv.probe.state === 'done' && (
            <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="probe-score">
              {t(`${pv.probe.score} 分(答对 ${pv.probe.right} / ${pv.probe.total}) · ${fmtDay(pv.probe.at)}`, `${pv.probe.score} (${pv.probe.right} / ${pv.probe.total} right) · ${fmtDay(pv.probe.at)}`)}
              {pv.probe.detail && <button className="btn-line sm" style={{ marginLeft: 8 }} data-testid="probe-detail-open" onClick={() => setShowQ(!showQ)}>{showQ ? t('收起', 'Hide') : t('每题对错', 'Right / wrong per question')}</button>}
              {showQ && pv.probe.detail && (
                <div style={{ marginTop: 6 }} data-testid="probe-detail">
                  {pv.probe.detail.map((x, i) => <div key={i} data-ok={x.ok ? '1' : '0'} style={{ color: x.ok ? '#0f6a48' : '#98342b' }}>{x.ok ? '✓' : '✗'} {i + 1}. {lang === 'zh' ? biSplit(x.q).zh : biSplit(x.q).en || biSplit(x.q).zh}</div>)}
                </div>
              )}
            </div>
          )}
          {skipLine(pv.probe.skip)}
        </div>
      )}
      {pv.steps.case !== 'na' && (
        <div style={sec} data-testid="place-sec" data-step="case">
          {title('case', <>
            {open && (entry || eng) && b.me.admin && ['todo', 'nocase', 'doing'].includes(pv.case.state) && <SkipBox user={pv.user} step="case" run={run} />}
            {open && pv.case.state === 'scored' && cases && <button className="btn-line sm" data-testid="case-rescore" onClick={() => setRescore(!rescore)}>{rescore ? t('取消', 'Cancel') : t('重新打分', 'Score again')}</button>}
          </>)}
          {pv.case.state === 'nocase' && <div style={{ fontSize: 12, color: '#98342b', marginTop: 4 }}>{t('题库里没有他没做过的在用案例 —— PD / BD 在下面的题库里加一个,或者跳过这一步。', 'There is no active case this person has not done — PD / BD can add one in the bank below, or skip this step.')}</div>}
          {pv.case.state === 'doing' && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{t(`${fmtDay(pv.case.startedAt)} 开始,还没提交。`, `Started ${fmtDay(pv.case.startedAt)}, not submitted yet.`)}</div>}
          {pv.case.state === 'submitted' && cases && open && <CaseScoreForm pv={pv} cases={cases} b={b} run={run} />}
          {pv.case.state === 'scored' && (rescore && cases && open
            ? <CaseScoreForm pv={pv} cases={cases} b={b} run={async (body) => { const ok = await run(body); if (ok) setRescore(false); return ok; }} />
            : <div style={{ marginTop: 6 }}><CaseResult c={pv.case} rubric={cases?.rubric} />
                {(pv.case.weak || []).length > 0 && <div style={{ fontSize: 12, color: '#a8690b', marginTop: 4 }} data-testid="case-weak-list">{t('弱项对应的模块:', 'Modules for the weak items: ')}{pv.case.weak!.map((m) => modName(b, m, lang)).join(lang === 'zh' ? '、' : ', ')}</div>}
              </div>)}
          {skipLine(pv.case.skip)}
        </div>
      )}
      {entry && (
        <div style={sec} data-testid="place-sec" data-step="talk">
          {title('talk')}
          {open && talk && talk.state !== 'done' && (() => {
            /* 学员自己提交过(等签核)→ 通过那一条;没提交 → 带教人直接签核(和「待我评估」里的是同一个动作) */
            const last = talk.history[talk.history.length - 1];
            const sub = talk.state === 'submitted' && last ? last : null;
            return (
              <>
                {sub?.note && <div style={{ fontSize: 12.5, marginTop: 4 }}>{t('学员提交的说明:', 'Submitted by the learner: ')}{sub.note}</div>}
                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('面谈记录(选填)', 'Interview notes (optional)')} data-testid="place-talk-note" />
                  <button className="btn-navy sm" data-testid="place-talk-sign" data-mode={sub ? 'review' : 'sign'}
                    onClick={async () => { if (await run(sub ? { op: 'reviewTask', id: sub.id, ok: true, comment } : { op: 'signTask', user: pv.user, key: talk.key, comment })) setComment(''); }}>✓ {t('面谈做过了,签核', 'Interview done — sign off')}</button>
                </div>
              </>
            );
          })()}
        </div>
      )}
      {!eng && <div style={sec} data-testid="place-sec" data-step="place">
        {title('place')}
        {open ? <PlaceForm pv={pv} b={b} run={run} /> : pv.result && (
          <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="place-result">
            {entry && <div>{t('业务:', 'Services: ')}{pv.result.bizs.map((k) => `${bizLabel(k, lang)}(${(() => { const l = LEVELS[pv.result!.levels[k] || 0]; return lang === 'zh' ? l.zh : l.en; })()})`).join(lang === 'zh' ? '、' : ', ')}</div>}
            {pv.result.mods ? <div>{t('要修的模块:', 'Modules to take: ')}{pv.result.mods.map((m) => modName(b, m, lang)).join(lang === 'zh' ? '、' : ', ') || t('没有', 'none')}{(pv.result.skills || []).length > 0 && <> · {t('技能模块:', 'Skill modules: ')}{pv.result.skills!.map((m) => skillName(b, m, lang)).join(lang === 'zh' ? '、' : ', ')}</>} · {t(`学习期 ${pv.result.weeks} 周`, `learning period ${pv.result.weeks} weeks`)} · {pv.result.plan ? t('已生成个人计划草稿', 'a personal plan draft was created') : t('当时已经有计划,没有另建', 'a plan already existed, none was created')}</div>
              : <div style={{ color: 'var(--text2)' }}>{t('升级前定的级:当时没有选模块和学习期。', 'Placed before the upgrade: no modules or learning period were chosen then.')}</div>}
            {pv.result.comment && <div>{t('评语:', 'Comment: ')}{pv.result.comment}</div>}
            <div style={{ color: 'var(--text2)' }}>{pv.result.by} · {fmtDay(pv.result.at)}</div>
          </div>
        )}
      </div>}
    </div>
  );
}

/* ── PD / BD:案例题库与评分细则(带教人只读评分细则) ── */
function CaseBank({ b, run }: { b: Bundle; run: Run }) {
  const { lang, t } = useLang();
  const cases = b.place.cases!;
  const admin = b.me.admin;
  const [edit, setEdit] = useState<CaseDef | null>(null);
  const [rub, setRub] = useState<RubricRow[] | null>(null);
  const rows = rub || cases.rubric;
  const bizs = [...TRAIN_BIZ.map((x) => x.key), ...(b.config.bizx || []).filter((x) => !x.off).map((x) => x.key)];
  const setLv = (id: string, i: number, k: 'zh' | 'en', v: string) => setRub(rows.map((r) => (r.id === id ? { ...r, lv: r.lv.map((x, j) => (j === i ? { ...x, [k]: v } : x)) } : r)));
  const tglMod = (id: string, m: string) => setRub(rows.map((r) => (r.id === id ? { ...r, mods: r.mods.includes(m) ? r.mods.filter((x) => x !== m) : [...r.mods, m] } : r)));
  return (
    <div className="panel clip" data-testid="case-bank">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{admin ? t('案例题库与评分细则', 'Case bank and rubric') : t('案例题评分细则', 'Case rubric')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{admin ? t('PD / BD 维护;学员每次从没做过的在用案例里随机抽一题。评分细则学员看不到。', 'Maintained by PD / BD; each learner draws a random active case they have not done. Learners never see the rubric.') : t('只读;由 PD / BD 维护。学员看不到。', 'Read-only; maintained by PD / BD. Learners never see it.')}</span>
        <div style={{ flex: 1 }} />
        {admin && <button className="btn-line sm" data-testid="case-add" onClick={() => setEdit({ id: '', zh: '', en: '', biz: '', off: false })}>＋ {t('加一个案例', 'Add a case')}</button>}
      </div>
      {admin && cases.list.map((c) => (
        <div key={c.id} data-testid="case-item" data-id={c.id} data-off={c.off ? '1' : '0'} style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', opacity: c.off ? 0.6 : 1 }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ fontSize: 13 }}>{c.id}</b>
            {c.biz && <span className="badge" style={{ background: 'var(--hover-bg)' }}>{bizLabel(c.biz, lang)}</span>}
            {c.off && <span className="badge" style={{ background: GREY[0], color: GREY[1] }}>{t('已停用', 'disabled')}</span>}
            <div style={{ flex: 1 }} />
            <button className="btn-line sm" data-testid="case-edit" onClick={() => setEdit(c)}>{t('编辑', 'Edit')}</button>
            <button className="btn-line sm" data-testid="case-off" onClick={() => run({ op: 'caseOff', id: c.id, off: !c.off })}>{c.off ? t('启用', 'Enable') : t('停用', 'Disable')}</button>
          </div>
          {/* 列表里只显示当前语言的那一版(另一版在「编辑」里);英文版没写时英文界面显示中文并标出来 */}
          <div style={{ fontSize: 12.5, marginTop: 4, lineHeight: 1.6 }} data-testid="case-item-text">{t(c.zh, c.en || c.zh)}</div>
          {!c.en && <div style={{ fontSize: 11.5, marginTop: 2, color: '#8a5a00' }} data-testid="case-no-en">{t('还没有英文版:英文界面的人看到的是中文。', 'No English version yet: people using the English interface see the Chinese text.')}</div>}
        </div>
      ))}
      {admin && cases.list.filter((c) => !c.off).length === 0 && <div style={{ padding: '10px 18px', fontSize: 12.5, color: '#98342b', borderTop: '1px solid var(--row-line)' }} data-testid="case-none">{t('现在没有在用的案例:新人做不了第 3 步(可以跳过)。', 'There is no active case right now: newcomers cannot do step 3 (it can be skipped).')}</div>}
      {edit && (
        <div style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', background: '#faf9f6', display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="case-editor">
          <b style={{ fontSize: 12.5 }}>{edit.id ? t(`编辑 ${edit.id}`, `Edit ${edit.id}`) : t('新案例', 'New case')}</b>
          <textarea className="in" style={{ minHeight: 70 }} value={edit.zh} onChange={(e) => setEdit({ ...edit, zh: e.target.value })} placeholder={t('题目(中文)', 'Case text (Chinese)')} data-testid="case-zh" />
          <textarea className="in" style={{ minHeight: 70 }} value={edit.en} onChange={(e) => setEdit({ ...edit, en: e.target.value })} placeholder={t('题目(英文,选填;没填就显示中文)', 'Case text (English, optional — the Chinese is shown if empty)')} data-testid="case-en" />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="in sm" value={edit.biz} onChange={(e) => setEdit({ ...edit, biz: e.target.value })} data-testid="case-biz">
              <option value="">{t('— 业务方向(选填)—', '— service (optional) —')}</option>
              {bizs.map((k) => <option key={k} value={k}>{bizLabel(k, lang)}</option>)}
            </select>
            <div style={{ flex: 1 }} />
            <button className="btn-line sm" onClick={() => setEdit(null)}>{t('取消', 'Cancel')}</button>
            <button className="btn-navy sm" disabled={edit.zh.trim().length < 10} data-testid="case-save" onClick={async () => { if (await run({ op: 'caseSave', id: edit.id || undefined, zh: edit.zh, en: edit.en, biz: edit.biz })) setEdit(null); }}>{t('保存', 'Save')}</button>
          </div>
          {edit.id && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('已经抽到这道题的人看到的还是当时的文字。', 'People who already drew this case keep seeing the text as it was then.')}</span>}
        </div>
      )}
      <div style={{ overflowX: 'auto', borderTop: '1px solid var(--row-line)' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }} data-testid="rubric-table">
          <thead><tr>{[t('五问', 'Question'), t('0 分', '0'), t('1 分', '1'), t('2 分', '2'), t('不到 2 分 → 对应模块', 'Below 2 → modules')].map((x) => <th key={x} style={{ textAlign: 'left', padding: '8px 12px', fontSize: 11.5, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)' }}>{x}</th>)}</tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} data-testid="rubric-row" data-id={r.id}>
                <td style={{ padding: '8px 12px', fontWeight: 600, whiteSpace: 'nowrap', verticalAlign: 'top' }}>{FIVE_LABEL[r.id][lang]}</td>
                {r.lv.map((lv, i) => (
                  <td key={i} style={{ padding: '8px 12px', verticalAlign: 'top', minWidth: 150 }}>
                    {rub ? <>
                      <input className="in sm" style={{ width: '100%' }} value={lv.zh} onChange={(e) => setLv(r.id, i, 'zh', e.target.value)} data-testid="rubric-zh" data-i={i} />
                      <input className="in sm" style={{ width: '100%', marginTop: 3 }} value={lv.en} onChange={(e) => setLv(r.id, i, 'en', e.target.value)} placeholder="English" />
                    </> : (lang === 'zh' ? lv.zh : lv.en || lv.zh)}
                  </td>
                ))}
                <td style={{ padding: '8px 12px', verticalAlign: 'top' }} data-testid="rubric-mods">
                  {rub ? <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{(b.config.mods || []).filter((m) => !m.off).map((m) => <label key={m.id} style={{ display: 'inline-flex', gap: 3, alignItems: 'center' }}><input type="checkbox" checked={r.mods.includes(m.id)} onChange={() => tglMod(r.id, m.id)} data-testid="rubric-mod" data-mod={m.id} />{m.id}</label>)}</span> : r.mods.join(' · ') || '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {admin && (
        <div style={{ padding: '10px 18px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`每一问 0 – ${CASE_MAX} 分,共 ${CASE_FULL} 分;建议用时 ${cases.minutes} 分钟。`, `Each question 0 – ${CASE_MAX}, ${CASE_FULL} in total; ${cases.minutes} minutes suggested.`)}</span>
          <div style={{ flex: 1 }} />
          {rub ? <>
            <button className="btn-line sm" onClick={() => setRub(null)}>{t('取消', 'Cancel')}</button>
            <button className="btn-navy sm" data-testid="rubric-save" onClick={async () => { if (await run({ op: 'caseRubric', rubric: rub })) setRub(null); }}>{t('保存评分细则', 'Save the rubric')}</button>
          </> : <button className="btn-line sm" data-testid="rubric-edit" onClick={() => setRub(cases.rubric)}>{t('改评分细则', 'Edit the rubric')}</button>}
        </div>
      )}
    </div>
  );
}

const EXPLAIN: { k: PlaceStep; who: [string, string]; zh: string; en: string }[] = [
  { k: 'self', who: ['新人', 'Newcomer'], zh: '7 个业务各选「没做过 / 做过 / 独立带过」。', en: 'For each of the 7 services: never / done it / led it.' },
  { k: 'probe', who: ['新人', 'Newcomer'], zh: '用关 1「SOP 基础测验」的同一份题库,只考一次,不设通过线、只记得分。', en: 'Uses the Stage 1 “SOP basics quiz” bank; taken once; no pass mark, the score is only recorded.' },
  { k: 'case', who: ['新人 → 带教人打分', 'Newcomer → mentor scores'], zh: '随机一个案例,用五问写汇报(建议 20 分钟);带教人或 PD / BD 每问打 0 – 2 分。', en: 'One random case, a five-question report (about 20 minutes); the mentor or PD / BD give each question 0 – 2.' },
  { k: 'talk', who: ['带教人', 'Mentor'], zh: '对照自评、摸底和案例题的结果面谈追问,做完签核。', en: 'An interview that follows up on the self-assessment, quiz and case; signed off when done.' },
  { k: 'place', who: ['带教人', 'Mentor'], zh: '选 2 – 3 个业务和起步级别、要修的模块、学习期;保存后自动排一份个人计划草稿,等 PD / BD 定稿。', en: 'Pick 2 – 3 services and starting levels, the modules and the learning period; on save a personal plan draft is arranged and waits for PD / BD.' },
];

/* ── 「入职定级」页签(带教人、PD / BD) ── */
export default function PlaceTab({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [openId, setOpenId] = useState<string | null>(null);
  const [who, setWho] = useState('');
  const [showDone, setShowDone] = useState(false);
  const run: Run = async (body) => { const r = await trainAct(body); if (!r.ok) { setToast(r.error); return false; } onData(r.data); return true; };
  const rows = b.place?.rows || [];
  const id = (pv: PlaceView) => `${pv.kind}:${pv.user}:${pv.review || ''}`;
  const waiting = useMemo(() => rows.filter((x) => x.kind === 'entry' && x.status === 'open'), [rows]);
  const reviews = useMemo(() => rows.filter((x) => x.kind === 'review' && x.status === 'open'), [rows]);
  const done = useMemo(() => rows.filter((x) => x.status === 'done' && x.kind !== 'eng').sort((x, y) => (y.result?.at || 0) - (x.result?.at || 0)), [rows]);
  const line = (pv: PlaceView) => (
    <div key={id(pv)} data-testid="place-row" data-user={pv.user} data-kind={pv.kind} data-status={pv.status} style={{ borderTop: '1px solid var(--row-line)' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '10px 18px' }}>
        <b style={{ fontSize: 13.5, minWidth: 90 }}>{pv.user}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>
          {pv.kind === 'entry' ? t(`入职 ${fmtDay(pv.openedAt)}`, `started ${fmtDay(pv.openedAt)}`) : t(`${pv.openedBy} ${fmtDay(pv.openedAt)} 发起`, `started by ${pv.openedBy} on ${fmtDay(pv.openedAt)}`)}
          {pv.mentor ? ` · ${t('带教人', 'mentor')} ${pv.mentor}` : ''}
        </span>
        <StepChips pv={pv} />
        <div style={{ flex: 1 }} />
        {pv.status === 'open' && pv.overdueDays > 0 && <span className="badge" data-testid="place-late" style={{ background: RED[0], color: RED[1] }}>{t(`超了 ${pv.overdueDays} 天`, `${pv.overdueDays} days late`)}</span>}
        {pv.status === 'open' && pv.kind === 'review' && b.me.admin && <button className="btn-line sm danger" data-testid="review-cancel" onClick={() => { if (confirm(t(`取消 ${pv.user} 的这次测评?`, `Cancel this review for ${pv.user}?`))) run({ op: 'reviewCancel', id: pv.review }); }}>{t('取消测评', 'Cancel review')}</button>}
        <button className="btn-line sm" data-testid="place-open" onClick={() => setOpenId(openId === id(pv) ? null : id(pv))}>{openId === id(pv) ? t('收起', 'Close') : pv.status === 'open' ? t('打开', 'Open') : t('看结果', 'View')}</button>
      </div>
      {openId === id(pv) && <PlaceDetail pv={pv} b={b} run={run} />}
    </div>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="place-tab">
      <div className="panel" style={{ padding: '14px 18px' }} data-testid="place-explain">
        <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)', marginBottom: 8 }}>{t('入职定级五步', 'The five placement steps')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
          {EXPLAIN.map((x, i) => (
            <div key={x.k} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }} data-testid="place-explain-step">
              <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`第 ${i + 1} 步`, `Step ${i + 1}`)} · {lang === 'zh' ? x.who[0] : x.who[1]}</div>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)', margin: '3px 0' }}>{STEP_LABEL[x.k][lang]}</div>
              <div style={{ fontSize: 12, lineHeight: 1.55 }}>{lang === 'zh' ? x.zh : x.en}</div>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 8 }}>{t('第 1 – 3 步由新人自己做,顺序不限;第 4、5 步由带教人做。第 1 – 4 步都完成(第 2、3 步也可以由 PD / BD 写原因跳过)才能填第 5 步。摸底和案例题的分数只用来排计划:不影响过关,不进能力矩阵和 KPI。', 'Steps 1 – 3 are done by the newcomer in any order; steps 4 and 5 by the mentor. Step 5 opens once steps 1 – 4 are done (PD / BD can skip steps 2 and 3 with a reason). The quiz and case scores are only used for planning: they do not affect passing stages, the matrix or KPI.')}</div>
      </div>

      <div className="panel clip" data-testid="place-waiting">
        <div className="panel-head"><span className="panel-title">{t('在等定级的人', 'Waiting for placement')} ({waiting.length})</span></div>
        {waiting.length === 0 && <div style={{ padding: 18, fontSize: 12.5, color: 'var(--text2)' }}>{t('现在没有在等定级的人。', 'No one is waiting for a placement.')}</div>}
        {waiting.map(line)}
      </div>

      <div className="panel clip" data-testid="place-reviews">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('在职的人做一次测评', 'A review for someone already on the job')} ({reviews.length})</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只有管理案例题 + 选要修的模块和学习期;不做自评,业务级别照能力矩阵、不动。', 'Only the management case, then the modules and learning period; no self-assessment, and service levels stay as in the matrix.')}</span>
          <div style={{ flex: 1 }} />
          {b.me.admin && (
            <span style={{ display: 'inline-flex', gap: 6 }}>
              <select className="in sm" value={who} onChange={(e) => setWho(e.target.value)} data-testid="review-open-user">
                <option value="">{t('— 选一个人 —', '— pick a person —')}</option>
                {(b.place?.can || []).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
              <button className="btn-navy sm" disabled={!who} data-testid="review-open" onClick={async () => { if (await run({ op: 'reviewOpen', user: who })) setWho(''); }}>{t('做一次测评', 'Start a review')}</button>
            </span>
          )}
        </div>
        {reviews.length === 0 && <div style={{ padding: 18, fontSize: 12.5, color: 'var(--text2)' }}>{b.me.admin ? t('没有进行中的测评。选一个人、点「做一次测评」,他的「我的成长 → 入职定级」和「我的待办」里会出现一道案例题。', 'No review in progress. Pick a person and click “Start a review”: a management case appears in their My growth → Placement and My tasks.') : t('没有进行中的测评(由 PD / BD 发起)。', 'No review in progress (PD / BD start them).')}</div>}
        {reviews.map(line)}
      </div>

      <div className="panel clip" data-testid="place-done">
        <div className="panel-head">
          <span className="panel-title">{t('已完成', 'Completed')} ({done.length})</span>
          <button className="btn-line sm" data-testid="place-done-toggle" onClick={() => setShowDone(!showDone)}>{showDone ? t('收起', 'Hide') : t('展开', 'Show')}</button>
        </div>
        {showDone && done.map(line)}
      </div>

      {b.place?.cases && <CaseBank b={b} run={run} />}
    </div>
  );
}
