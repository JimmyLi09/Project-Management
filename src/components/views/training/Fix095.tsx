'use client';

/* ===== REQ-095 · 管理行为五项评分;补训对应表;评估没过 → 建议补训 → 评估人确认后加进计划 =====
   - BehavDuePanel    待我评估:「本季度还没打管理行为分的人」,当场打分(PD / BD;评分人名单里的人只看到自己带的人)
   - FixPendingPanel  待我评估:「待确认的补训建议」—— 加进计划(可以先改补训动作和模块)/ 不加
   - PersonFix        待我评估选中一个人以后:他的管理行为评分(最新一次 + 历史)、补训(建议 / 补训中 / 已结束)
   - MyFix            我的培训:我自己的管理行为评分和评语、已经加了的补训(只读)
   - FixTab           「评估与补训」页签:统一的规则(只读)、补训对应表(PD / BD 增、改、停用;带教人只读)、补训一览
   - FixTag           没过的那次评估记录旁边:「已加补训:…」/「补训建议待确认」
   - FixTodos         我的待办:给我 / 给我带的人加了补训,点「知道了」消失
   - BehavRubricCard  路径与评分表:第 4 张评分表「管理行为五项」的文字(PD / BD 可改)
   - BehavScorersRow  带教人和评审人:「管理行为评分人」名单
   按钮按接口给的 can 显示,接口那边再判一次。这些都不改过关、级别、晋级条件、KPI。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { RUBRIC_KEYS, bizLabel, bizList, rubricResult } from '@/lib/train';
import {
  BEHAV_N, FALLBACK, FIX_MODS_MAX, FIX_TEXT_MAX, fixLive, quarterText, recheckText, rechecksFor, shortItem,
  type BehavRubric, type BehavScore, type FixNote, type FixOn, type FixRow, type FixRubric, type FixView, type Recheck,
} from '@/lib/fix095';
import { fieldL, fmtDay, td, th, trainAct, type Bundle } from './shared';
import { useMine } from '../../mine096';

const GREEN = '#0f6a48', RED = '#98342b', AMBER = '#a8690b', BLUE = '#1f4e8c';
type Run = (b: Record<string, unknown>) => Promise<boolean>;
type T = (zh: string, en: string) => string;
const scrollTo = (tid: string) => { if (typeof document !== 'undefined') document.querySelector(`[data-testid="${tid}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
const modName = (b: Bundle, id: string, lang: 'zh' | 'en') => { const m = b.config.mods.find((x) => x.id === id); return m ? `${id} ${lang === 'zh' ? m.zh : m.en || m.zh}` : id; };

/* ── 管理行为:打分表 ── */
export function BehavForm({ rubric, pass, init, onSubmit, onCancel }: { rubric: BehavRubric; pass: { avg: number; min: number }; init?: { scores: number[]; comment: string }; onSubmit: (scores: number[], comment: string) => void; onCancel: () => void }) {
  const { lang, t } = useLang();
  const [sc, setSc] = useState<number[]>(init?.scores.length === BEHAV_N ? init.scores : Array(BEHAV_N).fill(0));
  const [comment, setComment] = useState(init?.comment || '');
  const r = rubricResult(sc, pass);
  const low = sc.map((x, i) => (x > 0 && x < pass.min ? i : -1)).filter((i) => i >= 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }} data-testid="behav-form">
      {rubric.items.map((it, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 90px', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12.5, color: low.includes(i) ? RED : undefined }}>{lang === 'zh' ? it.zh : it.en || it.zh}</span>
          <select className="in sm" value={sc[i] || ''} data-testid="behav-item" data-i={i} onChange={(e) => setSc(sc.map((x, k) => (k === i ? Number(e.target.value) : x)))}>
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>
      ))}
      <textarea className="in sm" rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(本人看得到)', 'Comment (the person can read it)')} data-testid="behav-comment" />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {r.valid && <span data-testid="behav-preview" style={{ fontSize: 12.5, fontWeight: 700, color: r.passed ? GREEN : RED }}>
          {t('平均', 'Average')} {r.avg} · {r.passed ? t('过线', 'Passed') : t('没过', 'Not passed')}
          <span style={{ fontWeight: 400, color: 'var(--text2)' }}> ({t(`平均 ≥ ${pass.avg} 且没有一项低于 ${pass.min}`, `average ≥ ${pass.avg} and no item below ${pass.min}`)})</span>
        </span>}
        {r.valid && !r.passed && <span style={{ fontSize: 11.5, color: AMBER }}>{t('没过的项会给出补训建议,确认以后才加进计划。', 'Failed items get a remedial suggestion; it is added to the plan only after it is confirmed.')}</span>}
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" onClick={onCancel}>{t('取消', 'Cancel')}</button>
        <button className="btn-navy sm" disabled={!r.valid} data-testid="behav-submit" onClick={() => onSubmit(sc, comment)}>{t('保存评分', 'Save scores')}</button>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('同一个人同一个季度只留一条,季度内可以改。不进晋级条件、不进 KPI、不影响过关和级别。', 'One record per person per quarter; it can be changed within the quarter. It does not count towards promotion or KPI and does not affect stages or levels.')}</div>
    </div>
  );
}

/* 一条管理行为评分 */
export function BehavLine({ s, min, head }: { s: BehavScore; min: number; head?: boolean }) {
  const { lang, t } = useLang();
  return (
    <div data-testid="behav-line" data-quarter={s.quarter} data-passed={s.passed ? '1' : '0'} style={{ fontSize: 12.5, padding: head ? 0 : '8px 0 0', borderTop: head ? undefined : '1px dashed var(--row-line)', marginTop: head ? 0 : 8 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <b>{quarterText(s.quarter)}</b>
        <span data-testid="behav-avg">{t('平均', 'Average')} <b className="tnum">{s.avg}</b></span>
        <span className="badge" style={s.passed ? { background: '#e6f2ec', color: GREEN } : { background: '#fdecea', color: RED }}>{s.passed ? t('过线', 'Passed') : t('没过', 'Not passed')}</span>
        <span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{s.by} · {fmtDay(s.at)}</span>
      </div>
      <div style={{ display: 'flex', gap: '4px 14px', flexWrap: 'wrap', marginTop: 4 }}>
        {s.scores.map((x, i) => (
          <span key={i} data-testid="behav-score" data-i={i} style={{ color: x < min ? RED : 'var(--text)' }}>{shortItem(lang === 'zh' ? s.items[i]?.zh || '' : s.items[i]?.en || s.items[i]?.zh || '') || `#${i + 1}`} <b className="tnum">{x}</b></span>
        ))}
      </div>
      {s.comment && <div style={{ marginTop: 4 }} data-testid="behav-comment-text">{t('评语:', 'Comment: ')}{s.comment}</div>}
    </div>
  );
}

/* 一个人的管理行为评分:最新一次 + 历史;能打分的人多一个「打分 / 改分」 */
function BehavCard({ user, list, b, run, mine }: { user: string; list: BehavScore[]; b: Bundle; run?: Run; mine?: boolean }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [hist, setHist] = useState(false);
  const can = !mine && !!run && b.fix.behav.can.includes(user);
  const cur = list.find((x) => x.quarter === b.fix.quarter);
  useEffect(() => { setOpen(false); setHist(false); }, [user]);
  return (
    <div data-testid="behav-card" data-user={user} style={{ padding: '12px 18px' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t('管理行为五项', 'Five management behaviours')}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('每季度一次;看趋势、触发补训,不进晋级条件和 KPI', 'Once a quarter; shows the trend and triggers remedial items, not part of promotion or KPI')}</span>
        <div style={{ flex: 1 }} />
        {can && !open && <button className="btn-line sm" data-testid="behav-open" onClick={() => setOpen(true)}>{cur ? t(`改 ${quarterText(b.fix.quarter)} 的分`, `Change the ${quarterText(b.fix.quarter)} scores`) : t(`打 ${quarterText(b.fix.quarter)} 的分`, `Score ${quarterText(b.fix.quarter)}`)}</button>}
      </div>
      {list.length === 0 && !open && <div style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 6 }} data-testid="behav-none">{t('还没打过分。', 'Not scored yet.')}</div>}
      {list.length > 0 && <div style={{ marginTop: 8 }}><BehavLine s={list[0]} min={b.config.pass.min} head /></div>}
      {open && run && <BehavForm rubric={b.fix.behav.rubric} pass={b.config.pass} init={cur ? { scores: cur.scores, comment: cur.comment } : undefined} onCancel={() => setOpen(false)}
        onSubmit={async (scores, comment) => { if (await run({ op: 'behavScore', user, scores, comment })) setOpen(false); }} />}
      {list.length > 1 && <button className="btn-line sm" style={{ marginTop: 8 }} data-testid="behav-hist-open" onClick={() => setHist(!hist)}>{hist ? '▾' : '▸'} {t(`以前的季度(${list.length - 1})`, `Earlier quarters (${list.length - 1})`)}</button>}
      {hist && list.slice(1).map((s) => <BehavLine key={s.id} s={s} min={b.config.pass.min} />)}
    </div>
  );
}

/* ── 待我评估:本季度还没打管理行为分的人 ── */
export function BehavDuePanel({ b, run }: { b: Bundle; run: Run }) {
  const { t } = useLang();
  const f = b.fix;
  const [who, setWho] = useState('');
  if (!f || !f.behav.can.length) return null;
  const others = f.behav.can.filter((n) => !f.behav.due.some((x) => x.user === n));
  const cur = who ? (f.behav.people[who] || []).find((x) => x.quarter === f.quarter) : undefined;
  const form = who ? <BehavForm key={who} rubric={f.behav.rubric} pass={b.config.pass} init={cur ? { scores: cur.scores, comment: cur.comment } : undefined} onCancel={() => setWho('')}
    onSubmit={async (scores, comment) => { if (await run({ op: 'behavScore', user: who, scores, comment })) setWho(''); }} /> : null;
  return (
    <div className="panel clip" data-testid="behav-due">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t(`${quarterText(f.quarter)} 还没打管理行为分的人`, `No management behaviour scores yet for ${quarterText(f.quarter)}`)} ({f.behav.due.length})</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只提醒,不卡任何东西;新人到关 3-2 才开始列', 'A reminder only — it blocks nothing; new joiners are listed from stage 3-2')}{f.behav.due.some((x) => x.eng) && t(';工程师从 PD 勾选这一项起列', '; engineers are listed from the day PD ticks this item')}</span>
      </div>
      {f.behav.due.length === 0 && <div style={{ padding: '14px 18px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="behav-due-none">{t('现在没有该打分的人。', 'Nobody is due for scoring right now.')}</div>}
      {f.behav.due.map((x) => (
        <div key={x.user} data-testid="behav-due-row" data-user={x.user} style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ fontSize: 13.5 }}>{x.user}</b>
            {x.eng ? <span className="badge" data-testid="behav-due-eng" style={{ background: '#e3f1ea', color: '#0f6a48' }}>{t('工程师线', 'Engineer line')}</span>
              : x.novice && <span className="badge" style={{ background: '#fbf0dc', color: AMBER }}>{t('新人 · 关 3-2', 'New joiner · stage 3-2')}</span>}
            {x.mentor && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`带教人 ${x.mentor}`, `mentor ${x.mentor}`)}</span>}
            <div style={{ flex: 1 }} />
            <button className="btn-line sm" data-testid="behav-due-open" onClick={() => setWho(who === x.user ? '' : x.user)}>{who === x.user ? t('收起', 'Close') : t('打分', 'Score')}</button>
          </div>
          {who === x.user && form}
        </div>
      ))}
      {others.length > 0 && (
        <div style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)' }}>
          <select className="in sm" value={others.includes(who) ? who : ''} data-testid="behav-other" onChange={(e) => setWho(e.target.value)}>
            <option value="">{t('给别的人打分 / 改这个季度打过的分…', 'Score someone else / change scores given this quarter…')}</option>
            {others.map((n) => <option key={n} value={n}>{n}{(f.behav.people[n] || []).some((x) => x.quarter === f.quarter) ? t(' · 已打', ' · scored') : ''}</option>)}
          </select>
          {others.includes(who) && <div style={{ marginTop: 4 }}><b style={{ fontSize: 13 }}>{who}</b>{form}</div>}
        </div>
      )}
    </div>
  );
}

/* ── 一条补训 ── */
function statusBadge(f: FixView, t: T): [string, React.CSSProperties] {
  switch (f.status) {
    case 'suggest': return [t('建议 · 待确认', 'Suggested · to confirm'), { background: '#fbf0dc', color: AMBER }];
    case 'open': return [t('补训中', 'In progress'), { background: '#dbe7f7', color: BLUE }];
    case 'done': return [t('已完成', 'Done'), { background: '#e6f2ec', color: GREEN }];
    case 'closed': return [t('已关掉', 'Closed'), { background: '#f1efea', color: '#6b665c' }];
    case 'skipped': return [t('没加', 'Not added'), { background: '#f1efea', color: '#6b665c' }];
    default: return [t('不用补了', 'No longer needed'), { background: '#f1efea', color: '#6b665c' }];
  }
}
const whereText = (f: FixView, t: T) => (f.week != null ? t(`排在第 ${f.week} 周`, `in week ${f.week}`) : t('待补训(还没排进哪一周)', 'waiting (not placed in a week yet)'));
function endText(f: FixView, t: T) {
  if (f.status === 'done') return f.doneHow === 'sign' ? t(`${f.doneBy} 签核 · ${fmtDay(f.doneAt)}`, `signed off by ${f.doneBy} · ${fmtDay(f.doneAt)}`) : t(`再评通过,自动完成 · ${fmtDay(f.doneAt)}`, `re-assessed and passed — completed automatically · ${fmtDay(f.doneAt)}`);
  if (f.status === 'closed') return t(`${f.doneBy} 手动关掉 · ${fmtDay(f.doneAt)} · 原因:${f.reason}`, `closed by ${f.doneBy} · ${fmtDay(f.doneAt)} · reason: ${f.reason}`);
  if (f.status === 'skipped') return t(`${f.doneBy} 看了决定不加 · ${fmtDay(f.doneAt)}${f.reason ? ` · ${f.reason}` : ''}`, `${f.doneBy} decided not to add it · ${fmtDay(f.doneAt)}${f.reason ? ` · ${f.reason}` : ''}`);
  if (f.status === 'void') return t(`还没确认就已经再评通过了 · ${fmtDay(f.doneAt)}`, `passed on re-assessment before it was confirmed · ${fmtDay(f.doneAt)}`);
  return '';
}

export function FixLine({ f, b, run, showUser }: { f: FixView; b: Bundle; run?: Run; showUser?: boolean }) {
  const { lang, t } = useLang();
  const [modal, setModal] = useState(false);
  const [closing, setClosing] = useState(false);
  const [reason, setReason] = useState('');
  const [label, style] = statusBadge(f, t);
  const act = f.zh && (lang === 'zh' ? f.zh : f.en || f.zh);
  return (
    <div data-testid="fix-line" data-id={f.id} data-status={f.status} data-user={f.user} data-week={f.week ?? ''} style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', fontSize: 12.5 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="badge" data-testid="fix-status" style={style}>{label}</span>
        {showUser && <b style={{ fontSize: 13.5 }}>{f.user}</b>}
        <span style={{ color: 'var(--text2)' }} data-testid="fix-title">{lang === 'zh' ? f.titleZh : f.titleEn}</span>
        <span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{fmtDay(f.at)}</span>
        <div style={{ flex: 1 }} />
        {run && f.can.confirm && <>
          <button className="btn-navy sm" data-testid="fix-confirm-open" onClick={() => setModal(true)}>＋ {t('加进计划…', 'Add to the plan…')}</button>
          <button className="btn-line sm" data-testid="fix-skip" onClick={() => { const r = prompt(t(`不给 ${f.user} 加这条补训?可以写一句原因(选填)。`, `Not add this remedial item for ${f.user}? You may give a reason (optional).`), ''); if (r != null) run({ op: 'fixSkip', id: f.id, reason: r }); }}>{t('不加', 'Do not add')}</button>
        </>}
        {run && f.can.sign && <button className="btn-navy sm" data-testid="fix-sign" onClick={() => { if (confirm(t(`签核:${f.user} 这条补训做完了?`, `Sign off: has ${f.user} finished this remedial item?`))) run({ op: 'fixSign', id: f.id }); }}>✓ {t('签核完成', 'Sign off')}</button>}
        {run && f.can.place && f.planWeeks != null && (
          <select className="in sm" value={f.week ?? ''} data-testid="fix-week" onChange={(e) => run({ op: 'fixPlace', id: f.id, week: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{t('待补训(不排)', 'Waiting (no week)')}</option>
            {Array.from({ length: f.planWeeks }, (_, i) => i + 1).map((w) => <option key={w} value={w}>{t(`第 ${w} 周`, `Week ${w}`)}</option>)}
          </select>
        )}
        {run && f.can.close && <button className="btn-line sm danger" data-testid="fix-close-open" onClick={() => { setClosing(!closing); setReason(''); }}>{t('关掉…', 'Close…')}</button>}
      </div>
      <div style={{ marginTop: 4 }}>
        <b data-testid="fix-action">{act}</b>
        {f.mods.length > 0 && <span data-testid="fix-mods"> · {t('模块', 'Modules')} {f.mods.join('、')}</span>}
        <span> · {t('再评方式:', 'Re-assessed by: ')}{lang === 'zh' ? f.recheckZh : f.recheckEn}</span>
        {!f.row && <span style={{ color: 'var(--text2)' }}> · {t('对应表里没有这一项,用的是兜底', 'not in the table — the fallback is used')}</span>}
      </div>
      {f.status === 'open' && (
        <div style={{ marginTop: 3, color: 'var(--text2)' }} data-testid="fix-where">
          {t(`${f.confirmedBy} 确认 · ${fmtDay(f.confirmedAt)}`, `confirmed by ${f.confirmedBy} · ${fmtDay(f.confirmedAt)}`)} · {whereText(f, t)}
          {f.opened.length > 0 && <> · {t(`同时开了模块 ${f.opened.join('、')}`, `also opened ${f.opened.length > 1 ? 'modules' : 'module'} ${f.opened.join(', ')}`)}</>}
          {f.recheck === 'sign' && !f.can.sign ? <> · {t('做完以后等带教人签核', 'your mentor signs it off once it is done')}</> : null}
        </div>
      )}
      {!fixLive(f.status) && <div style={{ marginTop: 3, color: 'var(--text2)' }} data-testid="fix-end">{endText(f, t)}</div>}
      {closing && run && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
          <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t('原因(必填)', 'Reason (required)')} data-testid="fix-close-reason" />
          <button className="btn-navy sm" disabled={reason.trim().length < 2} style={reason.trim().length < 2 ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} data-testid="fix-close-ok" onClick={async () => { if (await run({ op: 'fixClose', id: f.id, reason })) setClosing(false); }}>{t('确定关掉', 'Close it')}</button>
          <button className="btn-line sm" onClick={() => setClosing(false)}>{t('取消', 'Cancel')}</button>
        </div>
      )}
      {modal && run && <FixConfirmModal f={f} b={b} run={run} onClose={() => setModal(false)} />}
    </div>
  );
}

/* 确认一条建议:可以先改补训动作和模块 */
function FixConfirmModal({ f, b, run, onClose }: { f: FixView; b: Bundle; run: Run; onClose: () => void }) {
  const { lang, t } = useLang();
  const [zh, setZh] = useState(f.zh);
  const [en, setEn] = useState(f.en);
  const [mods, setMods] = useState<string[]>(f.mods);
  const [busy, setBusy] = useState(false);
  const plan = b.plans?.[f.user]?.cur;
  const where = plan?.status === 'active'
    ? t(`${f.user} 有进行中的个人计划:会排进下一周(之后可以在计划里挪)。`, `${f.user} has a personal plan in progress: the item goes into next week (it can be moved in the plan afterwards).`)
    : t(`${f.user} 现在没有定稿的个人计划:先放在「待补训」里,有了计划可以排进某一周。`, `${f.user} has no finalised personal plan: the item waits under “Remedial — waiting” and can be placed in a week once there is a plan.`);
  const state = (id: string) => (b.people.find((p) => p.user === f.user)?.exit?.mods || []).find((m) => m.id === id);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 640 }} data-testid="fix-modal">
        <h2>{t(`给 ${f.user} 加补训`, `Add a remedial item for ${f.user}`)}</h2>
        <div className="msub">{lang === 'zh' ? f.titleZh : f.titleEn}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={fieldL}>{t('补训动作(系统按对应表给的建议,可以改)', 'Remedial action (suggested from the table; you may edit it)')}
            <textarea className="in sm" rows={2} maxLength={FIX_TEXT_MAX} value={zh} onChange={(e) => setZh(e.target.value)} data-testid="fix-modal-zh" /></label>
          <label style={fieldL}>English
            <textarea className="in sm" rows={2} maxLength={FIX_TEXT_MAX} value={en} onChange={(e) => setEn(e.target.value)} data-testid="fix-modal-en" /></label>
          <div style={fieldL}>{t('同时开的管理模块', 'Management modules to open')}
            <div style={{ display: 'flex', gap: '6px 14px', flexWrap: 'wrap', fontWeight: 400, color: 'var(--text)' }}>
              {b.config.mods.filter((m) => !m.off || mods.includes(m.id)).map((m) => {
                const s = state(m.id);
                return (
                  <label key={m.id} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
                    <input type="checkbox" checked={mods.includes(m.id)} data-testid="fix-modal-mod" data-id={m.id} onChange={() => setMods(mods.includes(m.id) ? mods.filter((x) => x !== m.id) : [...mods, m.id].slice(0, FIX_MODS_MAX))} />
                    {m.id} {lang === 'zh' ? m.zh : m.en || m.zh}
                    {s?.state === 'passed' ? <span style={{ color: GREEN, fontSize: 11 }}>{t('(已过关)', '(passed)')}</span> : s?.on ? <span style={{ color: 'var(--text2)', fontSize: 11 }}>{t('(已经在修)', '(already taking)')}</span> : null}
                  </label>
                );
              })}
            </div>
            <span style={{ fontWeight: 400, fontSize: 11.5 }}>{t('已经过关、已经在修的模块不会重复开。开模块不卡任何关。', 'Modules already passed or already being taken are not opened again. Opening a module blocks no stage.')}</span>
          </div>
          <div style={{ fontSize: 12.5 }}>{t('再评方式:', 'Re-assessed by: ')}<b>{lang === 'zh' ? f.recheckZh : f.recheckEn}</b>{t(' —— 到时自动完成;PD / BD 也可以写原因手动关掉。', ' — it completes automatically then; PD / BD may also close it with a reason.')}</div>
          <div style={{ fontSize: 12.5, padding: '8px 12px', background: '#f3f7fd', borderRadius: 8 }} data-testid="fix-modal-where">{where} {t('加了以后,本人的「我的待办」里有一条提醒;确认的人不是带教人时,带教人也有一条。', 'Once added, the person gets a note under My tasks; so does their mentor when someone else confirms.')}</div>
        </div>
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={busy || !zh.trim()} data-testid="fix-modal-ok" onClick={async () => { setBusy(true); const ok = await run({ op: 'fixConfirm', id: f.id, zh, en, mods }); setBusy(false); if (ok) onClose(); }}>{t('加进计划', 'Add to the plan')}</button>
        </div>
      </div>
    </div>
  );
}

/* ── 待我评估:待确认的补训建议 ── */
export function FixPendingPanel({ b, run }: { b: Bundle; run: Run }) {
  const { t } = useLang();
  const list = b.fix?.pending || [];
  if (!list.length) return null;
  return (
    <div className="panel clip" data-testid="fix-pending">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('待确认的补训建议', 'Remedial suggestions to confirm')} ({list.length})</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('评估没过时系统按对应表给的建议;你看了以后再加(可以先改),或者决定不加', 'Suggested from the table when an assessment is failed; add it after a look (you may edit it first), or decide not to')}</span>
      </div>
      {list.map((f) => <FixLine key={f.id} f={f} b={b} run={run} showUser />)}
    </div>
  );
}

/* 补训的清单:没结束的在上面,结束了的折起来 */
function FixList({ list, b, run, showUser, empty }: { list: FixView[]; b: Bundle; run?: Run; showUser?: boolean; empty: string }) {
  const { t } = useLang();
  const [old, setOld] = useState(false);
  const live = list.filter((f) => fixLive(f.status)), over = list.filter((f) => !fixLive(f.status));
  return (
    <>
      {live.length === 0 && <div style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', fontSize: 12.5, color: 'var(--text2)' }} data-testid="fix-none">{empty}</div>}
      {live.map((f) => <FixLine key={f.id} f={f} b={b} run={run} showUser={showUser} />)}
      {over.length > 0 && (
        <div style={{ padding: '8px 18px', borderTop: '1px solid var(--row-line)' }}>
          <button className="btn-line sm" data-testid="fix-old-open" onClick={() => setOld(!old)}>{old ? '▾' : '▸'} {t(`已经结束的(${over.length})`, `Finished (${over.length})`)}</button>
        </div>
      )}
      {old && over.map((f) => <FixLine key={f.id} f={f} b={b} run={run} showUser={showUser} />)}
    </>
  );
}

/* ── 待我评估选中一个人以后 ── */
export function PersonFix({ user, b, run }: { user: string; b: Bundle; run: Run }) {
  const { t } = useLang();
  if (!b.fix) return null;
  return (
    <div className="panel clip" data-testid="person-fix" data-user={user}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('管理行为评分与补训', 'Management behaviour and remedial items')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('都不影响过关、级别、晋级条件和 KPI', 'None of this affects stages, levels, promotion or KPI')}</span>
      </div>
      <BehavCard user={user} list={b.fix.behav.people[user] || []} b={b} run={run} />
      <FixList list={b.fix.people[user] || []} b={b} run={run} empty={t('现在没有补训。评估没过时这里会出现建议。', 'No remedial items at the moment. Suggestions appear here when an assessment is failed.')} />
    </div>
  );
}

/* ── 我的培训:我自己的 ── */
export function MyFix({ b }: { b: Bundle }) {
  const { t } = useLang();
  const f = b.fix;
  if (!f || (!f.behav.mine.length && !f.mine.length)) return null;
  return (
    <div className="panel clip" data-testid="my-fix">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('我的管理行为评分与补训', 'My management behaviour scores and remedial items')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('补训是评估没过以后,带教人或 PD / BD 确认加的;对应的再评通过就自动完成', 'Remedial items are added by your mentor or PD / BD after a failed assessment; they complete automatically once the re-assessment is passed')}</span>
      </div>
      {f.behav.mine.length > 0 && <BehavCard user={b.me.name} list={f.behav.mine} b={b} mine />}
      {f.mine.length > 0 && <FixList list={f.mine} b={b} empty={t('没有进行中的补训。', 'No remedial items in progress.')} />}
    </div>
  );
}

/* 没过的那次评估记录旁边:已加补训 / 建议待确认 */
export function FixTag({ b, user, assessId }: { b: Bundle; user: string; assessId: number }) {
  const { lang, t } = useLang();
  const list = ((user === b.me.name ? b.fix?.mine : b.fix?.people[user]) || []).filter((f) => f.src !== 'behav' && f.ref === assessId && f.status !== 'skipped' && f.status !== 'void');
  if (!list.length) return null;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
      {list.map((f) => (
        <button key={f.id} className="badge" data-testid="fix-tag" data-status={f.status} title={t('点这里去看', 'Open')}
          style={{ border: 'none', cursor: 'pointer', ...(f.status === 'suggest' ? { background: '#fbf0dc', color: AMBER } : f.status === 'open' ? { background: '#dbe7f7', color: BLUE } : { background: '#e6f2ec', color: GREEN }) }}
          onClick={() => scrollTo(f.status === 'suggest' ? 'person-fix' : 'plan-block')}>
          {f.status === 'suggest' ? t('补训建议待确认:', 'Remedial suggestion to confirm: ') : f.status === 'open' ? t('已加补训:', 'Remedial item added: ') : t('补训已完成:', 'Remedial item done: ')}{lang === 'zh' ? f.zh : f.en || f.zh} →
        </button>
      ))}
    </div>
  );
}

/* ── 「评估与补训」页签 ── */
const rubricOf = (b: Bundle, k: FixRubric) => (k === 'behav' ? b.fix.behav.rubric : b.config.rubrics[k]);
function targetText(r: Pick<FixRow, 'on' | 'biz' | 'rubric' | 'item'>, b: Bundle, lang: 'zh' | 'en') {
  if (r.on === 'quiz') return lang === 'zh' ? `${r.biz ? `${bizLabel(r.biz, 'zh')} 小测验` : '业务测验'} < ${b.config.pass.quiz} 分` : `${r.biz ? `${bizLabel(r.biz, 'en')} quiz` : 'Service quiz'} < ${b.config.pass.quiz}`;
  const rb = r.rubric ? rubricOf(b, r.rubric) : null;
  const it = rb?.items[r.item];
  const name = rb ? (lang === 'zh' ? rb.zh : rb.en || rb.zh) : r.rubric;
  return lang === 'zh' ? `${name} ·「${shortItem(it?.zh || `第 ${r.item + 1} 项`)}」< ${b.config.pass.min} 分` : `${name} · “${shortItem(it?.en || it?.zh || `item ${r.item + 1}`)}” < ${b.config.pass.min}`;
}

function FixRowModal({ row, b, run, onClose }: { row: FixRow | null; b: Bundle; run: Run; onClose: () => void }) {
  const { lang, t } = useLang();
  const [v, setV] = useState<FixRow>(row || { id: '', on: 'rubric', biz: '', rubric: 'present', item: 0, zh: '', en: '', mods: [], recheck: 'rescore', off: false });
  const [busy, setBusy] = useState(false);
  const kinds = rechecksFor(v.on, v.rubric);
  const set = (x: Partial<FixRow>) => setV((o) => { const n = { ...o, ...x }; const ok = rechecksFor(n.on, n.rubric); return { ...n, recheck: ok.includes(n.recheck) ? n.recheck : ok[0] }; });
  const rubrics: FixRubric[] = [...RUBRIC_KEYS, 'behav'];
  const items = v.rubric ? rubricOf(b, v.rubric).items : [];
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 640 }} data-testid="fixrow-modal">
        <h2>{row ? t('改一行补训对应', 'Edit a row') : t('加一行补训对应', 'Add a row')}</h2>
        <div className="msub">{t('只对保存以后新的「没过」生效;已经给出去的建议、已经加了的补训不跟着变。', 'This applies only to assessments failed after saving; suggestions already made and items already added do not change.')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label style={fieldL}>{t('没过的项', 'What was failed')}
              <select className="in sm" value={v.on} data-testid="fixrow-on" onChange={(e) => set(e.target.value === 'quiz' ? { on: 'quiz' as FixOn, rubric: '', item: -1 } : { on: 'rubric' as FixOn, biz: '', rubric: 'present', item: 0 })}>
                <option value="quiz">{t('业务测验不及格', 'A service quiz below the pass mark')}</option>
                <option value="rubric">{t('评分表的某一项低于最低分', 'A rubric item below the minimum')}</option>
              </select></label>
            {v.on === 'quiz' && (
              <label style={fieldL}>{t('哪个业务', 'Which service')}
                <select className="in sm" value={v.biz} data-testid="fixrow-biz" onChange={(e) => set({ biz: e.target.value })}>
                  <option value="">{t('所有业务(通用)', 'All services (general)')}</option>
                  {bizList(b.config.bizx).map((x) => <option key={x.key} value={x.key}>{bizLabel(x.key, lang)}</option>)}
                </select></label>
            )}
            {v.on === 'rubric' && <>
              <label style={fieldL}>{t('哪张评分表', 'Which rubric')}
                <select className="in sm" value={v.rubric} data-testid="fixrow-rubric" onChange={(e) => set({ rubric: e.target.value as FixRubric, item: 0 })}>
                  {rubrics.map((k) => <option key={k} value={k}>{lang === 'zh' ? rubricOf(b, k).zh : rubricOf(b, k).en || rubricOf(b, k).zh}</option>)}
                </select></label>
              <label style={{ ...fieldL, flex: 1, minWidth: 200 }}>{t('哪一项', 'Which item')}
                <select className="in sm" value={v.item} data-testid="fixrow-item" onChange={(e) => set({ item: Number(e.target.value) })}>
                  {items.map((it, i) => <option key={i} value={i}>{i + 1}. {shortItem(lang === 'zh' ? it.zh : it.en || it.zh)}</option>)}
                </select></label>
            </>}
          </div>
          <label style={fieldL}>{t('补训动作', 'Remedial action')}
            <textarea className="in sm" rows={2} maxLength={FIX_TEXT_MAX} value={v.zh} onChange={(e) => set({ zh: e.target.value })} data-testid="fixrow-zh" /></label>
          <label style={fieldL}>English
            <textarea className="in sm" rows={2} maxLength={FIX_TEXT_MAX} value={v.en} onChange={(e) => set({ en: e.target.value })} data-testid="fixrow-en" /></label>
          <div style={fieldL}>{t('加进计划的模块(可以不选)', 'Modules to add to the plan (optional)')}
            <div style={{ display: 'flex', gap: '6px 14px', flexWrap: 'wrap', fontWeight: 400, color: 'var(--text)' }}>
              {b.config.mods.filter((m) => !m.off || v.mods.includes(m.id)).map((m) => (
                <label key={m.id} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
                  <input type="checkbox" checked={v.mods.includes(m.id)} data-testid="fixrow-mod" data-id={m.id} onChange={() => set({ mods: v.mods.includes(m.id) ? v.mods.filter((x) => x !== m.id) : [...v.mods, m.id].slice(0, FIX_MODS_MAX) })} />{m.id} {lang === 'zh' ? m.zh : m.en || m.zh}
                </label>
              ))}
            </div>
          </div>
          <label style={fieldL}>{t('再评方式(到时补训自动完成)', 'Re-assessed by (the item then completes automatically)')}
            <select className="in sm" value={v.recheck} data-testid="fixrow-recheck" onChange={(e) => set({ recheck: e.target.value as Recheck })}>
              {kinds.map((k) => <option key={k} value={k}>{lang === 'zh' ? recheckText(k, v.rubric).zh : recheckText(k, v.rubric).en}</option>)}
            </select></label>
        </div>
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={busy || !v.zh.trim()} data-testid="fixrow-save" onClick={async () => { setBusy(true); const ok = await run({ op: 'fixRowSave', row: v }); setBusy(false); if (ok) onClose(); }}>{t('保存', 'Save')}</button>
        </div>
      </div>
    </div>
  );
}

export default function FixTab({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [edit, setEdit] = useState<FixRow | 'new' | null>(null);
  const run: Run = async (body) => { const r = await trainAct(body); if (!r.ok) { setToast(r.error); return false; } onData(r.data); return true; };
  const f = b.fix;
  if (!f?.tab || !f.map) return <div className="panel" style={{ padding: 26, color: 'var(--text2)', fontSize: 13 }}>{t('这一页只有 PD / BD 看得到。', 'This page is for PD / BD only.')}</div>;
  const admin = b.me.admin;
  const pass = b.config.pass;
  const scorers = admin ? f.behav.scorers : [];
  const rules: [string, string][] = [
    [t('测验', 'Quizzes'), t(`≥ ${pass.quiz} 分及格(个别测验单独设了及格线的按那一份)`, `Pass at ${pass.quiz} or above (a quiz with its own pass mark uses that)`)],
    [t('评分表', 'Rubrics'), t(`每项 1 – 5 分;平均 ≥ ${pass.avg} 且没有任何一项低于 ${pass.min} 才通过(4 张评分表读同一个设置)`, `Each item 1 – 5; pass = average ≥ ${pass.avg} and no item below ${pass.min} (all 4 rubrics read the same setting)`)],
    [t('签核', 'Sign-offs'), t('带教人确认每一条', 'The mentor confirms each one')],
    [t('谁评', 'Who assesses'), t(`业务由带教人评(PD / BD 可以代评);管理行为五项由 PD / BD${admin ? (scorers.length ? ` 和评分人名单里的人(${scorers.join('、')})` : '(评分人名单空着)') : ' 和「管理行为评分人」名单里的人'}评`,
      `Service skills: the mentor (PD / BD may step in); the five management behaviours: PD / BD${admin ? (scorers.length ? ` and the scorers on the list (${scorers.join(', ')})` : ' (the scorer list is empty)') : ' and the people on the scorer list'}`)],
    [t('没过', 'When something is failed'), t('系统按下面的对应表给出补训建议;带教人或 PD / BD 看了以后确认(可以先改),才加进个人计划、开对应的模块。补完再约 / 再考,每一次都留记录。', 'The platform suggests a remedial item from the table below; the mentor or PD / BD confirms it (and may edit it first) before it is added to the personal plan and the modules are opened. Then book or retake again — every attempt is kept.')],
  ];
  const all = Object.values(f.people).flat().sort((x, y) => y.id - x.id);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="fix-tab">
      <div className="panel clip" data-testid="fix-rules">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('统一的规则', 'The rules everyone follows')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('读平台现有的设置,这里只看不改(通过线在「路径与评分表」里改)', 'Read from the existing settings — view only here (the pass lines are changed under Paths & rubrics)')}</span>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>{rules.map(([k, v]) => <tr key={k} data-testid="fix-rule"><th style={{ ...td, width: 120, textAlign: 'left', fontWeight: 700, color: 'var(--navy900)', verticalAlign: 'top' }}>{k}</th><td style={td}>{v}</td></tr>)}</tbody>
        </table>
      </div>

      <div className="panel clip" data-testid="fix-map">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('补训对应表', 'Remedial table')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('哪一项没过,补什么', 'What to do for each failed item')}{admin ? '' : t(' · 只有 PD / BD 能改', ' · only PD / BD can edit')}</span>
          <div style={{ flex: 1 }} />
          {admin && <button className="btn-line sm" data-testid="fixrow-add" onClick={() => setEdit('new')}>＋ {t('加一行', 'Add a row')}</button>}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
            <thead><tr>
              <th style={th}>{t('没过的项', 'Failed item')}</th><th style={th}>{t('补训动作', 'Remedial action')}</th><th style={th}>{t('加进计划的模块', 'Modules added to the plan')}</th><th style={th}>{t('再评方式', 'Re-assessed by')}</th>{admin && <th style={th} />}
            </tr></thead>
            <tbody>
              {f.map.map((r) => (
                <tr key={r.id} data-testid="fix-row" data-id={r.id} data-off={r.off ? '1' : '0'} style={r.off ? { color: '#8A8478' } : undefined}>
                  <td style={td} data-testid="fix-row-target">{targetText(r, b, lang)}{r.off && <span className="badge" style={{ marginLeft: 6, background: '#f1efea', color: '#6b665c' }}>{t('已停用', 'Off')}</span>}</td>
                  <td style={td} data-testid="fix-row-action">{lang === 'zh' ? r.zh : r.en || r.zh}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }} data-testid="fix-row-mods" title={r.mods.map((m) => modName(b, m, lang)).join('\n')}>{r.mods.length ? r.mods.join('、') : '—'}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }} data-testid="fix-row-recheck">{lang === 'zh' ? recheckText(r.recheck, r.rubric).zh : recheckText(r.recheck, r.rubric).en}</td>
                  {admin && <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                    <button className="btn-line sm" data-testid="fix-row-edit" onClick={() => setEdit(r)}>✎ {t('改', 'Edit')}</button>{' '}
                    <button className="btn-line sm" data-testid="fix-row-off" onClick={() => run({ op: 'fixRowOff', id: r.id, off: !r.off })}>{r.off ? t('启用', 'Turn on') : t('停用', 'Turn off')}</button>
                  </td>}
                </tr>
              ))}
              <tr data-testid="fix-row-fallback" style={{ background: '#faf9f6' }}>
                <td style={td}>{t('对应表里没有的项(含停用的行;评分表平均不够、没有哪一项低于最低分)', 'Anything not in the table (rows turned off; a rubric failed on average with no item below the minimum)')}</td>
                <td style={td}>{lang === 'zh' ? FALLBACK.zh : FALLBACK.en}</td><td style={td}>—</td>
                <td style={td}>{t('重新评这一张表 / 重考', 'Assessed again on the rubric / retake')}</td>{admin && <td style={td} />}
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel clip" data-testid="fix-all">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('补训一览', 'All remedial items')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{admin ? t('所有人的:待确认的建议、补训中的、已经结束的', 'Everyone: suggestions to confirm, items in progress, finished ones') : t('我带的人的:待确认的建议、补训中的、已经结束的', 'People I mentor: suggestions to confirm, items in progress, finished ones')}</span>
        </div>
        <FixList list={all} b={b} run={run} showUser empty={t('现在没有待确认的建议,也没有补训中的。', 'No suggestions to confirm and nothing in progress.')} />
      </div>
      {edit && <FixRowModal row={edit === 'new' ? null : edit} b={b} run={run} onClose={() => setEdit(null)} />}
    </div>
  );
}

/* ── 我的待办 ── */
export function FixTodos() {
  const { setView, user } = useStore();
  const minePage = useMine();   // REQ-096:自己的补训在「我的成长 › 评估记录」里
  const { lang, t } = useLang();
  const [notes, setNotes] = useState<FixNote[]>([]);
  const load = useCallback(() => { fetch('/api/train-fix').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setNotes(j.notes || []); }).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  if (!notes.length) return null;
  const ack = async (id: number) => {
    const r = await fetch('/api/train-fix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j) setNotes(j.notes || []); else load();
  };
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#cbd9ef' }} data-testid="fix-todos">
      <div className="panel-head"><span className="panel-title">🩹 {t('补训', 'Remedial items')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('评估没过以后加的;再评通过自动完成', 'Added after a failed assessment; completed automatically once re-assessed')}</span></div>
      {notes.map((n) => {
        const mine = n.user === user?.name;
        return (
          <div key={n.id} className="row-hover" data-testid="fix-todo" data-id={n.id} data-mine={mine ? '1' : '0'} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 240, fontSize: 13 }}>
              <div><b>{mine ? t(`${n.by} 给你加了一条补训`, `${n.by} added a remedial item for you`) : t(`${n.by} 给 ${n.user} 加了一条补训`, `${n.by} added a remedial item for ${n.user}`)}</b>
                <span style={{ color: 'var(--text2)', fontSize: 11.5 }}> · {fmtDay(n.at)}</span></div>
              <div style={{ fontSize: 12.5, marginTop: 2 }}><span style={{ color: 'var(--text2)' }}>{lang === 'zh' ? n.titleZh : n.titleEn}</span> → <b>{lang === 'zh' ? n.zh : n.en || n.zh}</b>
                {n.mods.length > 0 && <> · {t('模块', 'Modules')} {n.mods.join('、')}</>} · {t('再评方式:', 'Re-assessed by: ')}{lang === 'zh' ? n.recheckZh : n.recheckEn}
                {' · '}{n.week != null ? t(`排在个人计划第 ${n.week} 周`, `in week ${n.week} of the personal plan`) : t('待补训(还没排进哪一周)', 'waiting (not placed in a week yet)')}</div>
            </div>
            <button className="btn-line sm" data-testid="fix-todo-ack" onClick={() => ack(n.id)}>{t('知道了', 'Got it')}</button>
            <button className="btn-line sm" data-testid="fix-todo-go" onClick={async () => { await ack(n.id); if (mine) minePage.open('assess'); else setView({ name: 'profile', sub: `${n.user}#assess` }); }}>{t('去看 →', 'Open →')}</button>
          </div>
        );
      })}
    </div>
  );
}

/* ── 路径与评分表:第 4 张评分表的文字 ── */
export function BehavRubricCard({ b, admin, run }: { b: Bundle; admin: boolean; run: Run }) {
  const { lang, t } = useLang();
  const cur = b.fix?.behav.rubric;
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState<BehavRubric | null>(cur || null);
  useEffect(() => { if (!edit) setV(cur || null); }, [cur, edit]);
  if (!cur || !v) return null;
  const setItem = (i: number, k: 'zh' | 'en', x: string) => setV({ ...v, items: v.items.map((it, j) => (j === i ? { ...it, [k]: x } : it)) });
  return (
    <div className="panel clip" data-testid="behav-rubric">
      <div className="panel-head" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title">{t('评分表 · 管理行为五项', 'Rubric · five management behaviours')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`第 4 张评分表:固定 5 项,每项 1 – 5 分,通过线和上面三张一样(平均 ≥ ${b.config.pass.avg} 且没有一项低于 ${b.config.pass.min});每季度打一次,谁打见「带教人和评审人」`, `The 4th rubric: always 5 items scored 1 – 5, same pass line as the three above (average ≥ ${b.config.pass.avg} and no item below ${b.config.pass.min}); scored once a quarter — see Mentors and assessors for who scores`)}</span>
        <div style={{ flex: 1 }} />
        {admin && !edit && <button className="btn-line sm" data-testid="behav-rubric-edit" onClick={() => setEdit(true)}>✎ {t('编辑', 'Edit')}</button>}
        {admin && edit && <>
          <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy sm" data-testid="behav-rubric-save" onClick={async () => { if (await run({ op: 'behavSave', value: v })) setEdit(false); }}>{t('保存', 'Save')}</button>
        </>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 0 }}>
        {v.items.map((it, i) => (
          <div key={i} data-testid="behav-rubric-item" style={{ padding: '10px 14px', borderTop: '1px solid var(--row-line)', borderLeft: i ? '1px solid var(--row-line)' : undefined, fontSize: 12.5 }}>
            {edit
              ? <><input className="in sm" style={{ width: '100%' }} value={it.zh} data-testid="behav-rubric-zh" onChange={(e) => setItem(i, 'zh', e.target.value)} />
                  <input className="in sm" style={{ width: '100%', marginTop: 3 }} value={it.en} placeholder="English" onChange={(e) => setItem(i, 'en', e.target.value)} /></>
              : <><span style={{ color: 'var(--text2)' }}>{i + 1}. </span>{lang === 'zh' ? it.zh : it.en || it.zh}</>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── 带教人和评审人:管理行为评分人 ── */
export function BehavScorersRow({ b, admin, run }: { b: Bundle; admin: boolean; run: Run }) {
  const { t } = useLang();
  const cur = b.fix?.behav.scorers || [];
  const [edit, setEdit] = useState(false);
  const [d, setD] = useState<string[]>(cur);
  const people = b.users.filter((u) => u.role !== 'viewer');
  if (!b.fix) return null;
  return (
    <div data-testid="scorers-row" style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <b style={{ fontSize: 12.5, minWidth: 150 }}>{t('管理行为评分人', 'Management behaviour scorers')}</b>
      {edit ? people.map((u) => {
        const on = d.includes(u.name);
        return <button key={u.name} className={`chip ${on ? 'active' : ''}`} data-testid="scorer-chip" data-name={u.name} data-on={on ? '1' : '0'} onClick={() => setD(on ? d.filter((n) => n !== u.name) : [...d, u.name])}>{u.name}</button>;
      }) : cur.length ? cur.map((n) => <span key={n} className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text)' }} data-testid="scorer-name">{n}</span>)
        : <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="scorer-default">{t('(默认)', '(default)')}</span>}
      <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('空着 = 只有 PD / BD 打;填了 = 名单里的人可以给自己带的人打,PD / BD 可以给所有人打', 'Empty = PD / BD only; filled = people on the list may score the people they mentor, PD / BD may score everyone')}</span>
      <div style={{ flex: 1 }} />
      {admin && !edit && <button className="btn-line sm" data-testid="scorers-edit" onClick={() => { setD(cur); setEdit(true); }}>✎ {t('编辑', 'Edit')}</button>}
      {admin && edit && <>
        <button className="btn-line sm" onClick={() => setEdit(false)}>{t('取消', 'Cancel')}</button>
        <button className="btn-navy sm" data-testid="scorers-save" onClick={async () => { if (await run({ op: 'behavScorers', names: d })) setEdit(false); }}>{t('保存', 'Save')}</button>
      </>}
    </div>
  );
}
