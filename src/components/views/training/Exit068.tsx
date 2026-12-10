'use client';

/* ===== REQ-068 · 新人培训:全业务轮岗、必修模块、主业务实战、出关考核 =====
   在新人期的人,「我的培训」从上到下:进度条(关 0 → 关 1 → 关 2 + 关 3 → 出关考核)、关 0 / 关 1、
   关 2 全业务轮岗(7 个业务一张表)、必修模块(3 个)、关 3 主业务实战(主业务的 跟项目 / 独立带项目)、出关考核(4 条前置条件 + 三项)。
   带教人 / PD / BD 看学员时也用这一套(mentor = true:可以给必修模块打分、勾现场任务;学员自己的按钮不出现)。
   状态都是服务端算好的(PersonView.exit),这里只显示;前置条件差一项,三项考核的按钮是灰的,接口也拦(409)。 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useGone, useStore } from '../../store';
import { liveOnly } from '@/lib/gone088';
import Markdown from '../../Markdown';
import { TRAIN_BIZ, bizColor, bizLabel, isTrainBiz, rubricResult, stageNo, type Assess, type PersonView, type StageView } from '@/lib/train';
import { biSplit, examTotal, retroResult, type ExitView, type ItemState } from '@/lib/train068';
import type { RubricX } from '@/lib/train068cfg';
import { LvBadge, StatusTag, fmtDay, trainAct, type Bundle } from './shared';

const GREEN = '#0f6a48', RED = '#98342b', AMBER = '#a8690b', GREY = '#8A8478';
const tag = (bg: string, color: string): React.CSSProperties => ({ background: bg, color, fontWeight: 600 });
const NEW = () => { const { t } = useLang(); return <span className="badge" style={tag('#e6eef8', '#2F6FB0')}>{t('新', 'New')}</span>; };

/* 一次评分的明细(模块 / 案例 / 复盘):每项的分数 + 评语。案例是几位评审逐项的平均,可以有小数 */
export function ScoreX({ a, rubric, min }: { a: Assess; rubric: RubricX; min?: number }) {
  const { lang, t } = useLang();
  const sc = a.scores || [];
  const avg = sc.length ? Math.round((sc.reduce((x, y) => x + y.s, 0) / sc.length) * 100) / 100 : null;
  return (
    <div style={{ fontSize: 12, borderTop: '1px dashed var(--row-line)', paddingTop: 6, marginTop: 6 }} data-testid="score-x" data-status={a.status}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <b style={{ color: a.status === 'passed' ? GREEN : a.status === 'failed' ? RED : AMBER }}>
          {a.status === 'passed' ? t('通过', 'Passed') : a.status === 'failed' ? t('未通过', 'Not passed') : t('已约,等评审打分', 'Booked — waiting for the score')}
        </b>
        {avg != null && <span data-testid="score-x-avg">{t('平均', 'Average')} {avg.toFixed(avg % 1 && (avg * 10) % 1 ? 2 : 1)}</span>}
        <span style={{ color: 'var(--text2)' }}>{a.doneBy || a.by} · {new Date(a.doneAt || a.at).toLocaleDateString()}</span>
      </div>
      {sc.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '2px 10px', marginTop: 4 }}>
          {sc.map((x, i) => (
            <React.Fragment key={i}>
              <span style={{ color: 'var(--text2)' }}>{rubric.items[i] ? (lang === 'zh' ? rubric.items[i].zh : rubric.items[i].en || rubric.items[i].zh) : `#${i + 1}`}{x.c ? ` — ${x.c}` : ''}</span>
              <b className="tnum" style={{ color: min != null && x.s < min ? RED : 'var(--text)' }}>{x.s}</b>
            </React.Fragment>
          ))}
        </div>
      )}
      {a.note && <div style={{ marginTop: 4, color: 'var(--text2)' }}>{t('学员备注:', 'Learner note: ')}{a.note}</div>}
      {a.comment && <div style={{ marginTop: 4 }}>{t('评语:', 'Comment: ')}{a.comment}</div>}
    </div>
  );
}

/* 评分表(带 1 / 3 / 5 分的参考描述)。rule:min = 平均 ≥ avg 且没有一项低于 min;avg = 只看平均;panel = 几位评审各自打,最后逐项取平均 */
export function RubricXForm({ rubric, rule, pass, onSubmit }: {
  rubric: RubricX; rule: 'min' | 'avg' | 'panel'; pass: { avg: number; min: number };
  onSubmit: (scores: { s: number; c: string }[], comment: string) => void;
}) {
  const { lang, t } = useLang();
  const [sc, setSc] = useState<{ s: number; c: string }[]>(rubric.items.map(() => ({ s: 0, c: '' })));
  const [comment, setComment] = useState('');
  const vals = sc.map((x) => x.s);
  const r = rule === 'avg' ? { ...retroResult(vals, pass.avg) } : rubricResult(vals, pass);
  const ruleText = rule === 'avg' ? t(`平均 ≥ ${pass.avg}`, `average ≥ ${pass.avg}`) : t(`平均 ≥ ${pass.avg} 且没有一项低于 ${pass.min}`, `average ≥ ${pass.avg} and no item below ${pass.min}`);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }} data-testid="rubricx-form">
      {rubric.items.map((it, i) => (
        <div key={i} style={{ borderTop: i ? '1px dashed var(--row-line)' : undefined, paddingTop: i ? 8 : 0 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px minmax(140px, 1fr)', gap: 8, alignItems: 'center' }}>
            <b style={{ fontSize: 12.5 }}>{i + 1}. {lang === 'zh' ? it.zh : it.en || it.zh}</b>
            <select className="in sm" value={sc[i].s || ''} data-testid="rubricx-item" data-i={i} onChange={(e) => setSc(sc.map((x, k) => (k === i ? { ...x, s: Number(e.target.value) } : x)))}>
              <option value="">—</option>
              {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            <input className="in sm" value={sc[i].c} placeholder={t('这一项的评语(选填)', 'Comment on this item (optional)')} onChange={(e) => setSc(sc.map((x, k) => (k === i ? { ...x, c: e.target.value } : x)))} />
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 3 }} data-testid="rubricx-anchors">
            {[1, 3, 5].map((n, k) => (it.a[k]?.zh || it.a[k]?.en) ? <span key={n} style={{ marginRight: 12 }}><b>{n}</b> {t('分', 'pt')}:{lang === 'zh' ? it.a[k].zh : it.a[k].en || it.a[k].zh}</span> : null)}
          </div>
        </div>
      ))}
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('总评(选填)', 'Overall comment (optional)')} data-testid="rubricx-comment" />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        {r.valid && (
          <span data-testid="rubricx-preview" style={{ fontSize: 12.5, fontWeight: 700, color: rule === 'panel' ? 'var(--text)' : r.passed ? GREEN : RED }}>
            {t('平均', 'Average')} {(Math.round(r.avg * 10) / 10).toFixed(1)}
            {rule === 'panel' ? <span style={{ fontWeight: 400, color: 'var(--text2)' }}> · {t(`几位评审各自打分后逐项取平均,${ruleText}才通过`, `each assessor scores separately; the item averages must reach ${ruleText}`)}</span>
              : <> · {r.passed ? t('通过', 'Pass') : t('未通过', 'Not passed')}<span style={{ fontWeight: 400, color: 'var(--text2)' }}> ({ruleText})</span></>}
          </span>
        )}
        <div style={{ flex: 1 }} />
        <button className="btn-navy sm" disabled={!r.valid} style={!r.valid ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} data-testid="rubricx-submit" onClick={() => onSubmit(sc, comment)}>{t('提交评分', 'Submit scores')}</button>
      </div>
    </div>
  );
}

function Brief({ zh, en, label, testid }: { zh: string; en: string; label?: string; testid?: string }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const src = lang === 'zh' ? zh : en || zh;
  if (!src.trim()) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <button className="btn-line sm" data-testid={testid || 'brief-toggle'} onClick={() => setOpen(!open)}>{open ? t('收起', 'Hide') : (label || t('看题目', 'Show the brief'))}</button>
      {open && <div style={{ marginTop: 8, padding: '10px 14px', background: '#faf9f6', borderRadius: 8, border: '1px solid var(--border)', overflowX: 'auto' }} data-testid="brief-body"><Markdown src={src} /></div>}
    </div>
  );
}

/* ── 进度条 ── */
export function Timeline({ v }: { v: PersonView }) {
  const { t } = useLang();
  const x = v.exit!;
  const st = (key: string) => v.stages.find((s) => s.key === key);
  const mainTxt = (s?: StageView) => (!s ? '—' : s.status === 'passed' ? t('已过', 'Passed') : s.status === 'open' ? t('进行中', 'In progress') : t('未解锁', 'Locked'));
  const main = v.selected.length;
  const passedItems = [x.exam.state, x.caseItem.state, x.retro.state].filter((s) => s === 'passed').length;
  const exitTxt = x.status === 'confirmed' ? t('已转正', 'Confirmed') : x.status === 'ended' ? t('试用结束', 'Probation ended')
    : !x.unlocked ? t('未解锁', 'Locked') : t(`已解锁 · ${passedItems} / 3 通过`, `Unlocked · ${passedItems} / 3 passed`);
  const cell = (title: string, sub: string, state: 'done' | 'on' | 'off', isNew?: boolean, id?: string) => (
    <div data-testid="tl-cell" data-id={id} data-state={state} style={{ flex: 1, minWidth: 150, padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)',
      background: state === 'done' ? '#e6f2ec' : state === 'on' ? '#fff' : '#faf9f6', opacity: state === 'off' ? 0.8 : 1 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)', display: 'flex', gap: 6, alignItems: 'center' }}>{title}{isNew && <NEW />}</div>
      <div style={{ fontSize: 11.5, color: state === 'done' ? GREEN : 'var(--text2)', marginTop: 2 }}>{sub}</div>
    </div>
  );
  const arrow = (s: string) => <span style={{ alignSelf: 'center', color: 'var(--text2)', fontSize: 13 }}>{s}</span>;
  const s0 = st('s0'), s1 = st('s1');
  const assist = v.assistCount, indep = v.independentCount;
  return (
    <div className="panel" style={{ padding: '12px 14px', display: 'flex', gap: 8, flexWrap: 'wrap' }} data-testid="tl">
      {cell(t('关 0 · 入职定级', 'Stage 0 · Placement'), `${t('第 1 – 2 天', 'Days 1 – 2')} · ${mainTxt(s0)}`, s0?.status === 'passed' ? 'done' : s0?.status === 'open' ? 'on' : 'off', false, 's0')}
      {arrow('→')}
      {cell(t('关 1 · 基础认知', 'Stage 1 · Foundations'), `${t('第 1 周', 'Week 1')} · ${mainTxt(s1)}`, s1?.status === 'passed' ? 'done' : s1?.status === 'open' ? 'on' : 'off', false, 's1')}
      {arrow('→')}
      {cell(t('关 2 · 全业务轮岗', 'Stage 2 · Rotation'), t(`第 2 – 5 周 · ${x.aware} / ${x.rotation.length || 7} 到「了解」`, `Weeks 2 – 5 · ${x.aware} / ${x.rotation.length || 7} at Aware`), x.aware >= 7 ? 'done' : s1?.status === 'passed' ? 'on' : 'off', true, 's2')}
      {arrow('＋')}
      {cell(t('关 3 · 主业务实战', 'Stage 3 · Main services'), main ? t(`第 3 – ${x.weeks} 周 · ${assist} / ${main} 可协助 · ${indep} 个可独立`, `Weeks 3 – ${x.weeks} · ${assist} / ${main} Can assist · ${indep} independent`) : t('和关 2 同时进行 · 待定级', 'Runs alongside stage 2 · awaiting placement'),
        main > 0 && assist === main && indep >= 1 ? 'done' : main > 0 ? 'on' : 'off', false, 's3')}
      {arrow('→')}
      {cell(t('出关考核', 'Exit assessment'), `${t(`第 ${x.weeks} 周`, `Week ${x.weeks}`)} · ${exitTxt}`, x.status === 'confirmed' ? 'done' : x.unlocked ? 'on' : 'off', true, 'exit')}
    </div>
  );
}

export function StageBox({ s, sel, onSel }: { s: StageView; sel: boolean; onSel: (key: string) => void }) {
  const { lang, t } = useLang();
  return (
    <button onClick={() => onSel(s.key)} data-testid="stage-box" data-key={s.key} data-status={s.status}
      style={{ flex: 1, minWidth: 150, textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
        border: sel ? '2px solid var(--navy900)' : '1px solid var(--border)', background: s.status === 'locked' ? '#faf9f6' : '#fff', opacity: s.status === 'locked' ? 0.75 : 1 }}>
      <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{lang === 'zh' ? `关 ${stageNo(s.sid)}` : `Stage ${stageNo(s.sid)}`}{s.due ? ` · ${t('建议', 'by')} ${fmtDay(s.due)}` : ''}</div>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)', margin: '3px 0 6px' }}>{lang === 'zh' ? s.def.zh : s.def.en || s.def.zh}</div>
      <StatusTag s={s} />
    </button>
  );
}

/* ── 关 2 · 全业务轮岗 ── */
export function RotationPanel({ v, sel, onSel, mentor, run }: { v: PersonView; sel: string | null; onSel: (key: string) => void; mentor?: boolean; run: (b: Record<string, unknown>) => Promise<boolean> }) {
  const { lang, t } = useLang();
  const x = v.exit!;
  return (
    <div className="panel clip" data-testid="rotation">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('关 2 · 全业务轮岗', 'Stage 2 · Rotation through every service')}</span><NEW />
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('7 个业务都要到「了解」:读 B 流程、C 清单排期、D 关键节点 → 小测验(8 题,80 分及格)。点一个业务看要读的文档和测验。', 'All 7 services must reach “Aware”: read B flow, C checklist & schedule, D milestones → a quiz (8 questions, pass mark 80). Click a service for its documents and quiz.')}</span>
        <div style={{ flex: 1 }} />
        <b style={{ fontSize: 12.5, color: x.aware >= 7 ? GREEN : 'var(--navy900)' }} data-testid="rot-count">{x.aware} / {x.rotation.length} {t('到「了解」', 'at Aware')}</b>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8, padding: 12 }}>
        {x.rotation.map((r) => {
          const bz = TRAIN_BIZ.find((b) => b.key === r.biz);
          const site = v.stages.find((s) => s.key === r.stageKey)?.steps.find((s) => s.def.id === 'site');
          return (
            <div key={r.biz} data-testid="rot-cell" data-biz={r.biz} data-status={r.status} data-quiz={r.quiz} data-site={r.site} onClick={() => onSel(r.stageKey)}
              style={{ padding: '10px 12px', borderRadius: 10, cursor: 'pointer', border: sel === r.stageKey ? '2px solid var(--navy900)' : '1px solid var(--border)', background: r.level >= 1 ? '#f4faf6' : r.status === 'locked' ? '#faf9f6' : '#fff' }}>
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                <span className="bdot" style={{ background: bz?.color }} /><b style={{ fontSize: 12.5, color: 'var(--navy900)' }}>{bizLabel(r.biz, lang)}</b>
              </div>
              <LvBadge v={r.level} small />
              <div style={{ fontSize: 11.5, marginTop: 6, color: r.quiz === 'passed' ? GREEN : r.quiz === 'failed' ? RED : r.quiz === 'noquiz' ? RED : 'var(--text2)' }} data-testid="rot-quiz">
                {r.status === 'exempt' ? t('定级免修', 'Exempt (placement)')
                  : r.quiz === 'passed' ? t(`测验 ${r.score ?? ''} 分`, `Quiz ${r.score ?? ''}`)
                  : r.quiz === 'failed' ? t(`测验没过(最高 ${r.score ?? 0} 分)`, `Quiz not passed (best ${r.score ?? 0})`)
                  : r.quiz === 'noquiz' ? t('还没出题', 'No questions yet')
                  : r.status === 'locked' ? t('关 1 过了才开始', 'Starts after stage 1') : t('完成测验', 'Take the quiz')}
              </div>
              {r.site !== 'none' && site && (
                <div style={{ fontSize: 11.5, marginTop: 3, color: r.site === 'done' ? GREEN : AMBER }} data-testid="rot-site">
                  ＋ {(lang === 'zh' ? site.def.zh : site.def.en || site.def.zh).replace(/^现场任务:|^On-site task: /, '')}{r.site === 'done' ? ' ✓' : t(' · 带教人勾选', ' · mentor ticks')}
                  {mentor && r.site === 'todo' && r.status === 'open' && (
                    <button className="btn-line sm" style={{ marginLeft: 6, padding: '1px 8px' }} data-testid="rot-site-tick" onClick={(e) => { e.stopPropagation(); run({ op: 'signTask', user: v.user, key: r.siteKey }); }}>✓ {t('勾选', 'Tick')}</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ── 必修模块 ── */
export function ModulesPanel({ v, b, mentor, run }: { v: PersonView; b: Bundle; mentor?: boolean; run: (b: Record<string, unknown>) => Promise<boolean> }) {
  const { lang, t } = useLang();
  const x = v.exit!;
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="panel clip" data-testid="modules">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('必修模块', 'Compulsory modules')}</span><NEW />
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`所有新人都要过,带教人按评分表打分(平均 ≥ ${b.config.pass.avg} 且没有一项低于 ${b.config.pass.min});没过可以再来,每次留记录`, `Every new joiner must pass; the mentor scores against the sheet (average ≥ ${b.config.pass.avg}, no item below ${b.config.pass.min}); retakes are allowed and every attempt is kept`)}</span>
      </div>
      {x.modules.map((m) => {
        const def = b.config.modules.find((d) => d.id === m.id);
        if (!def) return null;
        const key = lang === 'zh' ? def.keyZh : def.keyEn || def.keyZh;
        return (
          <div key={m.id} data-testid="module-row" data-id={m.id} data-state={m.state} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{lang === 'zh' ? m.zh : m.en || m.zh}</b>
              <div style={{ flex: 1 }} />
              <span data-testid="module-state" style={{ fontSize: 12, fontWeight: 600, color: m.state === 'passed' ? GREEN : m.state === 'failed' ? RED : 'var(--text2)' }}>
                {m.state === 'passed' ? t('✓ 通过', '✓ Passed') : m.state === 'failed' ? t('✗ 没通过,可以再来', '✗ Not passed — try again') : t('未完成', 'To do')}
              </span>
              {mentor && m.state !== 'passed' && x.status === 'novice' && (
                <button className="btn-navy sm" data-testid="module-score" onClick={() => setOpen(open === m.id ? null : m.id)}>{open === m.id ? t('收起', 'Close') : t('打分', 'Score')}</button>
              )}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 3 }} data-testid="module-desc">{lang === 'zh' ? def.descZh : def.descEn || def.descZh}</div>
            <Brief zh={def.briefZh} en={def.briefEn} label={t('看演练题(带教人当场发给学员)', 'Show the exercise (handed to the learner at the session)')} testid="module-brief" />
            {mentor && b.me.keys && key.trim() && <Brief zh={def.keyZh} en={def.keyEn} label={t('答案与评分要点(只给带教人 / 评审)', 'Answer key (mentors / assessors only)')} testid="module-key" />}
            {open === m.id && <RubricXForm rubric={def.rubric} rule="min" pass={b.config.pass} onSubmit={async (scores, comment) => { if (await run({ op: 'moduleScore', user: v.user, module: m.id, scores, comment })) setOpen(null); }} />}
            {m.history.map((a) => <ScoreX key={a.id} a={a} rubric={def.rubric} min={b.config.pass.min} />)}
          </div>
        );
      })}
    </div>
  );
}

/* ── 关 3 · 主业务实战(原来的关 3 跟项目、关 4 独立带项目)── */
export function PracticePanel({ v, sel, onSel }: { v: PersonView; sel: string | null; onSel: (key: string) => void }) {
  const { lang, t } = useLang();
  return (
    <div className="panel clip" data-testid="practice">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('关 3 · 主业务实战', 'Stage 3 · Main services in practice')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('和关 2 同时进行:这个业务到「了解」后 → 跟 1 个项目 + 模拟演练 →「可协助」→ 协助 1 个 + 独立带 1 个 + 复盘 →「可独立」', 'Runs alongside stage 2: once a service is at “Aware” → shadow a project + simulations → “Can assist” → assist on one + lead one + review → “Independent”')}</span>
      </div>
      {v.tracks.length === 0 && <div style={{ padding: 16, fontSize: 12.5, color: 'var(--text2)' }}>{t('入职定级后,带教人选的 2 – 3 个主业务会出现在这里。', 'The 2 – 3 main services chosen at placement appear here.')}</div>}
      {v.tracks.map((biz) => {
        /* REQ-086:PD / BD 加的业务不在上面的轮岗表里,它的关 2 放在这里 */
        const ss = v.stages.filter((s) => s.track === biz && (s.sid !== 's2' || !isTrainBiz(biz)));
        return (
          <div key={biz} data-testid="track-row" data-biz={biz} style={{ padding: '10px 14px', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <span className="bdot" style={{ background: bizColor(biz) }} />
              <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{bizLabel(biz, lang)}</b>
              <LvBadge v={v.levels[biz] || 0} small />
              {!v.selected.includes(biz) && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('加开的业务', 'extra service')}</span>}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{ss.map((s) => <StageBox key={s.key} s={s} sel={sel === s.key} onSel={onSel} />)}</div>
          </div>
        );
      })}
    </div>
  );
}

/* ── 综合笔试 ── */
interface ExamPayload { id: number; now: number; dueAt: number; minutes: number; passScore: number; questions: { id: string; set: string; kind: string; q: string; options: { key: string; text: string }[] }[] }
interface ExamResult { score: number; right: number; total: number; passed: boolean; late: boolean; passScore: number }
export function ExamModal({ onClose, onData }: { onClose: () => void; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const [exam, setExam] = useState<ExamPayload | null>(null);
  const [err, setErr] = useState('');
  const [ans, setAns] = useState<Record<string, string[]>>({});
  const [res, setRes] = useState<ExamResult | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const skew = useRef(0);       // 服务器时间 - 本机时间
  const sent = useRef(false);
  const ansRef = useRef(ans);
  ansRef.current = ans;
  useEffect(() => {
    let alive = true;
    trainAct({ op: 'examStart' }).then((r) => {
      if (!alive) return;
      if (!r.ok) { setErr(r.error); return; }
      const e = r.data.result as ExamPayload;
      skew.current = e.now - Date.now();
      setExam(e); onData(r.data);
    });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const submit = async () => {
    if (!exam || sent.current) return;
    sent.current = true; setBusy(true);
    const r = await trainAct({ op: 'examSubmit', id: exam.id, answers: ansRef.current });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setRes(r.data.result as ExamResult); onData(r.data);
  };
  useEffect(() => {
    if (!exam || res) return;
    const tick = () => { const ms = exam.dueAt - (Date.now() + skew.current); setLeft(ms); if (ms <= 0) submit(); };
    tick();
    const h = setInterval(tick, 1000);
    return () => clearInterval(h);
  }, [exam, res]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = exam ? exam.questions.filter((q) => (ans[q.id] || []).length).length : 0;
  const mm = left == null ? '' : `${String(Math.max(0, Math.floor(left / 60000))).padStart(2, '0')}:${String(Math.max(0, Math.floor((left % 60000) / 1000))).padStart(2, '0')}`;
  const two = (s: string) => { const x = biSplit(s); return x.en ? <><div>{x.zh}</div><div style={{ color: 'var(--text2)', fontWeight: 400 }}>{x.en}</div></> : <>{x.zh}</>; };
  return (
    <div className="overlay">
      <div className="modal" style={{ maxWidth: 760, maxHeight: '90vh', overflow: 'auto' }} data-testid="exam-modal">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', position: 'sticky', top: -24, background: '#fff', padding: '6px 0', zIndex: 1, borderBottom: '1px solid var(--row-line)' }}>
          <h2 style={{ margin: 0 }}>{t('综合笔试', 'Written exam')}</h2>
          {exam && !res && <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t(`${exam.questions.length} 题 · ${exam.passScore} 分及格 · 闭卷`, `${exam.questions.length} questions · pass mark ${exam.passScore} · closed book`)}</span>}
          <div style={{ flex: 1 }} />
          {exam && !res && <span data-testid="exam-done" style={{ fontSize: 12.5 }}>{t(`已答 ${done} / ${exam.questions.length}`, `${done} / ${exam.questions.length} answered`)}</span>}
          {exam && !res && <b data-testid="exam-timer" className="tnum" style={{ fontSize: 15, color: left != null && left < 5 * 60000 ? RED : 'var(--navy900)' }}>⏱ {mm}</b>}
        </div>
        {err && <div className="login-err" data-testid="exam-err">{err}</div>}
        {!exam && !err && <div style={{ padding: 20, color: 'var(--text2)' }}>{t('正在抽题…', 'Drawing questions…')}</div>}
        {res ? (
          <div data-testid="exam-result" data-passed={res.passed ? '1' : '0'} style={{ padding: 18, fontSize: 15, fontWeight: 700, color: res.passed ? GREEN : RED }}>
            {res.passed ? '✓ ' : '✗ '}{t(`${res.score} 分(答对 ${res.right} / ${res.total})`, `${res.score} (${res.right} / ${res.total} right)`)} · {res.passed ? t('通过', 'Passed') : res.late ? t('超时交卷,不计通过,可以再考', 'Submitted late — does not count; you can retake it') : t('没通过,可以再考', 'Not passed — you can retake it')}
          </div>
        ) : exam && exam.questions.map((q, i) => (
          <div key={q.id} style={{ padding: '10px 0', borderTop: i ? '1px solid var(--row-line)' : undefined }} data-testid="exam-q" data-set={q.set}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6, display: 'flex', gap: 6 }}><span>{i + 1}.</span><div>{two(q.q)}</div></div>
            {q.options.map((o) => (
              <label key={o.key} style={{ display: 'flex', gap: 8, fontSize: 13, padding: '3px 0 3px 18px', cursor: 'pointer', alignItems: 'baseline' }}>
                <input type="radio" name={q.id} checked={(ans[q.id] || []).includes(o.key)} onChange={() => setAns((a) => ({ ...a, [q.id]: [o.key] }))} data-testid="exam-opt" data-q={i} data-k={o.key} />
                <b>{o.key}.</b><span>{lang === 'zh' ? biSplit(o.text).zh : biSplit(o.text).en || biSplit(o.text).zh}{biSplit(o.text).en && <span style={{ color: 'var(--text2)' }}> · {lang === 'zh' ? biSplit(o.text).en : biSplit(o.text).zh}</span>}</span>
              </label>
            ))}
          </div>
        ))}
        <div className="modal-actions">
          {(res || err) && <button className="btn-line" onClick={onClose} data-testid="exam-close">{t('关闭', 'Close')}</button>}
          {!res && !err && exam && <span style={{ fontSize: 11.5, color: 'var(--text2)', marginRight: 'auto' }}>{t('中途关掉页面,时间照样走;到时间自动交卷。', 'Time keeps running if you leave; the paper is submitted automatically when time is up.')}</span>}
          {!res && exam && <button className="btn-navy" disabled={busy} onClick={() => { if (done === exam.questions.length || confirm(t(`还有 ${exam.questions.length - done} 题没答,确定交卷?`, `${exam.questions.length - done} unanswered — submit anyway?`))) submit(); }} data-testid="exam-submit">{t('交卷', 'Submit')}</button>}
        </div>
      </div>
    </div>
  );
}

/* 笔试记录的说明(库里存的是「答对/总数」「;late」「timeout」) */
const examNote = (note: string, t: (zh: string, en: string) => string) => {
  if (note === 'timeout') return t('超时未交卷', 'Not submitted in time');
  const [frac, flag] = note.split(';');
  const m = /^(\d+)\/(\d+)$/.exec(frac);
  const base = m ? t(`答对 ${m[1]} / ${m[2]}`, `${m[1]} / ${m[2]} right`) : frac;
  return flag === 'late' ? `${base} · ${t('超时交卷,不计通过', 'submitted late — does not count')}` : base;
};

/* ── 出关考核 ── */
const itemText = (s: ItemState, t: (zh: string, en: string) => string): [string, string] => ({
  locked: [t('🔒 未解锁', '🔒 Locked'), GREY], todo: [t('可以考了', 'Ready'), AMBER], booked: [t('⏳ 已约,等评审打分', '⏳ Booked — waiting for the score'), AMBER],
  running: [t('⏳ 正在答题', '⏳ In progress'), AMBER], passed: [t('✓ 通过', '✓ Passed'), GREEN], failed: [t('✗ 没通过,可以再约', '✗ Not passed — book again'), RED],
} as Record<ItemState, [string, string]>)[s];

export function ExitPanel({ v, b, mentor, run, onData }: { v: PersonView; b: Bundle; mentor?: boolean; run: (b: Record<string, unknown>) => Promise<boolean>; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { gone } = useGone();
  const x = v.exit as ExitView;
  const [exam, setExam] = useState(false);
  const [note, setNote] = useState<Record<string, string>>({});
  const cfg = b.config.exit;
  const mine = !mentor;
  const lockedTip = t('前置条件还没齐', 'The prerequisites are not all met');
  const off = (dis: boolean): React.CSSProperties | undefined => (dis ? { opacity: 0.45, cursor: 'not-allowed' } : undefined);
  const head = (n: number, title: string, who: string, s: ItemState, id: string) => {
    const [txt, color] = itemText(s, t);
    return (
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{n}. {title}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('评:', 'Assessed by: ')}{who}</span>
        <div style={{ flex: 1 }} />
        <span data-testid="exit-state" data-item={id} data-state={s} style={{ fontSize: 12, fontWeight: 600, color }}>{txt}</span>
      </div>
    );
  };
  const q = b.exitQueue.find((e) => e.user === v.user && e.kind === 'case');
  /* REQ-088: 评审名单里账号已删除的人不写出来 */
  const caseList = liveOnly(b.config.assessors.case, gone), retroList = liveOnly(b.config.assessors.retro, gone);
  const caseWho = caseList.length ? caseList.join(' + ') : t(`${cfg.case.reviewers} 位 PD / BD`, `${cfg.case.reviewers} of PD / BD`);
  const retroWho = retroList.length ? retroList.join(' / ') : t('带教人或 PD / BD', 'Mentor or PD / BD');
  const book = (item: 'case' | 'retro', s: ItemState) => mine && (s === 'locked' || s === 'todo' || s === 'failed') && (
    <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
      <input className="in sm" style={{ flex: 1, minWidth: 220 }} disabled={s === 'locked'} value={note[item] || ''} onChange={(e) => setNote({ ...note, [item]: e.target.value })}
        placeholder={item === 'case' ? t('备注(选填):例如 4 份文件放在哪', 'Note (optional), e.g. where the 4 documents are') : t('备注(选填):讲哪个项目', 'Note (optional): which project')} />
      <button className="btn-navy sm" data-testid={`exit-book-${item}`} disabled={s === 'locked'} title={s === 'locked' ? lockedTip : ''} style={off(s === 'locked')}
        onClick={async () => { if (await run({ op: 'exitBook', item, note: note[item] || '' })) setNote({ ...note, [item]: '' }); }}>{s === 'failed' ? t('重新约考核', 'Book again') : t('约考核', 'Book the assessment')}</button>
    </div>
  );
  return (
    <div className="panel clip" data-testid="exit-panel" data-unlocked={x.unlocked ? '1' : '0'} data-status={x.status}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('出关考核', 'Exit assessment')}</span><NEW />
        {x.status === 'confirmed' ? <span className="badge" style={tag('#e6f2ec', GREEN)} data-testid="exit-badge">🎓 {t('三项都通过 · 已转正', 'All three passed · confirmed')}</span>
          : x.status === 'ended' ? <span className="badge" style={tag('#f1efea', GREY)} data-testid="exit-badge">{t('试用已结束', 'Probation ended')}</span>
          : x.unlocked ? <span className="badge" style={tag('#fbf0dc', AMBER)} data-testid="exit-badge">{t('已解锁', 'Unlocked')}</span>
          : <span className="badge" style={tag('#f1efea', GREY)} data-testid="exit-badge">🔒 {t('未解锁', 'Locked')}</span>}
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('三项都通过:试用期状态改为「已转正」,级别定为 Project Coordinator。入职定级免修的关照旧免修,出关考核不免。', 'When all three are passed the probation status becomes “Confirmed” and the level is set to Project Coordinator. Placement exemptions still apply to stages, but never to the exit assessment.')}</span>
      </div>
      <div style={{ padding: '10px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '4px 16px', borderTop: '1px solid var(--row-line)' }} data-testid="exit-checks">
        {x.checks.map((c) => (
          <div key={c.id} data-testid="exit-check" data-id={c.id} data-met={c.met ? '1' : '0'} style={{ fontSize: 12.5, color: c.met ? GREEN : 'var(--text)' }}>
            {c.met ? '✓' : '○'} {lang === 'zh' ? c.zh : c.en} <span className="tnum" style={{ color: c.met ? GREEN : RED, fontWeight: 600 }}>{c.got} / {c.need}</span>
          </div>
        ))}
      </div>
      {/* 1 综合笔试 */}
      <div style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }} data-testid="exit-item" data-item="exam">
        {head(1, t('综合笔试', 'Written exam'), t('系统', 'System'), x.exam.state, 'exam')}
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 3 }}>
          {t(`通用规则抽 ${cfg.exam.nG} 题 + 7 个业务各抽 ${cfg.exam.nBiz} 题,共 ${examTotal(cfg.exam)} 题;${cfg.exam.pass} 分及格;闭卷,限时 ${cfg.exam.minutes} 分钟`, `${cfg.exam.nG} general questions + ${cfg.exam.nBiz} from each of the 7 services, ${examTotal(cfg.exam)} in all; pass mark ${cfg.exam.pass}; closed book, ${cfg.exam.minutes} minutes`)}
        </div>
        {x.exam.short.length > 0 && x.exam.state !== 'passed' && <div style={{ fontSize: 12, color: RED, marginTop: 4 }} data-testid="exam-short">{t(`题库还不够(${x.exam.short.map((s) => (s === 'G' ? '通用' : bizLabel(s, 'zh'))).join('、')}),PD / BD 在「路径与评分表」里导入或补题后才能开考。`, `The question bank is too small (${x.exam.short.map((s) => (s === 'G' ? 'General' : bizLabel(s, 'en'))).join(', ')}). PD / BD must import or add questions under Paths & rubrics first.`)}</div>}
        {mine && x.exam.state !== 'passed' && x.status !== 'confirmed' && x.status !== 'ended' && (() => {
          const dis = x.exam.state === 'locked' || (x.exam.short.length > 0 && x.exam.state !== 'running');
          return (
            <button className="btn-navy sm" style={{ marginTop: 8, ...off(dis) }} data-testid="exit-exam-start" disabled={dis} title={x.exam.state === 'locked' ? lockedTip : ''} onClick={() => setExam(true)}>
              ✍️ {x.exam.state === 'running' ? t('继续答题', 'Continue the exam') : x.exam.state === 'failed' ? t('再考一次', 'Retake the exam') : t('开始笔试', 'Start the exam')}
            </button>
          );
        })()}
        {x.exam.history.map((a) => (
          <div key={a.id} data-testid="exam-hist" data-status={a.status} style={{ fontSize: 12, borderTop: '1px dashed var(--row-line)', paddingTop: 6, marginTop: 6 }}>
            <b style={{ color: a.status === 'passed' ? GREEN : RED }}>{a.status === 'passed' ? t('通过', 'Passed') : t('未通过', 'Not passed')}</b> · {a.score} {t('分', 'pts')}
            <span style={{ color: 'var(--text2)' }}> · {examNote(a.note, t)} · {new Date(a.doneAt || a.at).toLocaleString()}</span>
          </div>
        ))}
      </div>
      {/* 2 综合案例演练 */}
      <div style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }} data-testid="exit-item" data-item="case">
        {head(2, lang === 'zh' ? cfg.case.zh : cfg.case.en, caseWho, x.caseItem.state, 'case')}
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 3 }}>{t(`按评分表打分(每项 1 – 5 分,几位评审各自打分后逐项取平均;平均 ≥ ${b.config.pass.avg} 且没有一项低于 ${b.config.pass.min})`, `Scored against the sheet (1 – 5 per item; each assessor scores separately and items are averaged; average ≥ ${b.config.pass.avg}, no item below ${b.config.pass.min})`)}</div>
        {cfg.case.briefZh.trim() ? <Brief zh={cfg.case.briefZh} en={cfg.case.briefEn} testid="case-brief" />
          : <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 6 }} data-testid="case-brief-locked">{t('前置条件齐了以后,这里会出现题目(项目简报、要交的 4 份文件)。', 'The brief (project brief and the 4 documents to submit) appears here once the prerequisites are met.')}</div>}
        {x.caseItem.state === 'booked' && <div style={{ fontSize: 12, color: AMBER, marginTop: 6 }} data-testid="case-progress">{t(`已打分:${x.caseItem.scored.join('、') || '还没有'}${q ? `(${q.mode === 'all' ? `要 ${q.names.join(' + ')} 都打完` : `要 ${q.need} 位`})` : ''}`, `Scored by: ${x.caseItem.scored.join(', ') || 'no one yet'}${q ? ` (${q.mode === 'all' ? `needs ${q.names.join(' + ')}` : `needs ${q.need}`})` : ''}`)}</div>}
        {book('case', x.caseItem.state)}
        {x.caseItem.history.map((a) => <ScoreX key={a.id} a={a} rubric={cfg.case.rubric} min={b.config.pass.min} />)}
      </div>
      {/* 3 实战复盘 */}
      <div style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }} data-testid="exit-item" data-item="retro">
        {head(3, lang === 'zh' ? cfg.retro.zh : cfg.retro.en, retroWho, x.retro.state, 'retro')}
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 3 }}>{t(`讲自己独立带的那个项目;${cfg.retro.rubric.items.length} 项平均 ≥ ${cfg.retro.avg}`, `Present the project you led yourself; the ${cfg.retro.rubric.items.length} items must average ≥ ${cfg.retro.avg}`)}</div>
        <Brief zh={cfg.retro.briefZh} en={cfg.retro.briefEn} label={t('看复盘模板', 'Show the template')} testid="retro-brief" />
        {book('retro', x.retro.state)}
        {x.retro.history.map((a) => <ScoreX key={a.id} a={a} rubric={cfg.retro.rubric} />)}
      </div>
      {exam && <ExamModal onClose={() => setExam(false)} onData={onData} />}
    </div>
  );
}

/* 新人期的状态条:第几周 / 延长 / 已转正 / 试用结束 / 到第 N 周还没出关 */
export function ProbationLine({ v }: { v: PersonView }) {
  const { t } = useLang();
  const x = v.exit;
  if (!x || x.status === 'none') return null;
  if (x.status === 'confirmed') return <div className="panel" data-testid="prob-line" data-status="confirmed" style={{ padding: '10px 16px', background: '#e6f2ec', color: GREEN, fontSize: 13, fontWeight: 600 }}>🎓 {t(`出关考核三项都通过,${fmtDay(x.probation?.at)} 已转正。`, `All three exit assessments passed — confirmed on ${fmtDay(x.probation?.at)}.`)}</div>;
  if (x.status === 'ended') return <div className="panel" data-testid="prob-line" data-status="ended" style={{ padding: '10px 16px', background: '#f1efea', color: '#5b564c', fontSize: 13 }}>{t(`试用已结束(未转正)· ${fmtDay(x.probation?.at)} · ${x.probation?.by || ''}${x.probation?.note ? ` · ${x.probation.note}` : ''}`, `Probation ended (not confirmed) · ${fmtDay(x.probation?.at)} · ${x.probation?.by || ''}${x.probation?.note ? ` · ${x.probation.note}` : ''}`)}</div>;
  if (x.overdueDays > 0) return <div className="panel" data-testid="prob-line" data-status="overdue" style={{ padding: '10px 16px', background: '#fdecea', color: RED, fontSize: 12.5 }}>⏰ {t(`已经第 ${x.week} 周,超过新人期 ${x.overdueDays} 天还没出关。PD / BD 会决定延长还是结束试用。`, `Week ${x.week}: ${x.overdueDays} day(s) past the induction without passing the exit assessment. PD / BD will decide whether to extend or end the probation.`)}</div>;
  if (x.extendedTo) return <div className="panel" data-testid="prob-line" data-status="extended" style={{ padding: '10px 16px', background: '#fbf0dc', color: AMBER, fontSize: 12.5 }}>{t(`试用期延长到 ${fmtDay(x.extendedTo)}(${x.probation?.by || ''}${x.probation?.note ? `:${x.probation.note}` : ''})`, `Probation extended to ${fmtDay(x.extendedTo)} (${x.probation?.by || ''}${x.probation?.note ? `: ${x.probation.note}` : ''})`)}</div>;
  return null;
}

/* 在新人期的人的整块培训(学员自己看,或带教人 / PD / BD 看学员) */
export function NoviceBoard({ v, b, sel, onSel, mentor, onData, detail }: { v: PersonView; b: Bundle; sel: string | null; onSel: (key: string) => void; mentor?: boolean; onData: (b: Bundle) => void; detail?: React.ReactNode }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data);
    return true;
  };
  const main = useMemo(() => v.stages.filter((s) => s.track === 'main'), [v]);
  /* 选中的那一关的详情,放在它所在那一块的下面 */
  const cur = v.stages.find((s) => s.key === sel);
  const where = !cur ? '' : cur.track === 'main' ? 'main' : cur.sid === 's2' ? 'rot' : 'prac';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="novice-board">
      <ProbationLine v={v} />
      <Timeline v={v} />
      {main.length > 0 && (
        <div className="panel" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginBottom: 8 }}>{t('新人主线(所有人都一样)', 'Main track (the same for everyone)')}</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{main.map((s) => <StageBox key={s.key} s={s} sel={sel === s.key} onSel={onSel} />)}</div>
        </div>
      )}
      {where === 'main' && detail}
      <RotationPanel v={v} sel={sel} onSel={onSel} mentor={mentor} run={run} />
      {where === 'rot' && detail}
      <ModulesPanel v={v} b={b} mentor={mentor} run={run} />
      <PracticePanel v={v} sel={sel} onSel={onSel} />
      {where === 'prac' && detail}
      <ExitPanel v={v} b={b} mentor={mentor} run={run} onData={onData} />
    </div>
  );
}
