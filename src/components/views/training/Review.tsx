'use client';

/* ===== REQ-062 · 待我评估(带教人、PD / BD) =====
   学员提交的实操签核、已约的讲解和模拟演练、待定级的新人、课程考核;下面「超过建议时间」;
   最下面「我带的人」:看每个人的关卡,不用提交的实操(面谈、跟会议)可以直接签核,可以开下一级业务路径。
   只能评估自己带的人(PD / BD 可以代打),后端同样判。 */
import React, { useMemo, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { ASSIST, LEVELS, TRAIN_BIZ, TRAIN_BIZ_KEYS, bizLabel, stageNo } from '@/lib/train';
import type { ProbAlert } from '@/lib/train068';
import Markdown from '../../Markdown';
import { StageDetail, StageGrid, PersonHeader } from './Mine';
import { PlanBlock, PlanLateRows } from './Plan092';
import { NoviceBoard, RubricXForm } from './Exit068';
import { CheckForm, PersonMods } from './PersonMods091';
import { CoachPeek } from '../../Coach080';
import { ScoreForm, findStep, fmtDay, stageLabel, trainAct, type Bundle, type QueueItem } from './shared';
import { AddPersonModal } from './Positions085';
import { BizModal } from './Biz086';
import { ExtraBlock } from './Extra087';
import { EXTRA_KIND_NAME } from '@/lib/extra087';

const ADD_BIZ = '__add__';   // REQ-086:「选业务」下拉里的「+ 添加业务…」

/* REQ-068:到第 N 周还没出关的人 —— PD / BD 决定延长还是结束试用 */
function ProbationRow({ a, run }: { a: ProbAlert; run: (body: Record<string, unknown>) => Promise<boolean> }) {
  const { lang, t } = useLang();
  const [mode, setMode] = useState<'' | 'extend' | 'end'>('');
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  const miss = a.checks.filter((c) => !c.met);
  return (
    <div data-testid="prob-row" data-user={a.user} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13.5 }}>{a.user}</b>
        <span style={{ fontSize: 12.5 }} data-testid="prob-weeks" data-weeks={a.weeks} data-plan={a.byPlan ? '1' : '0'}>{t(`第 ${a.week} 周 / 共 ${a.weeks} 周${a.byPlan ? '(个人计划)' : ''} · 入职 ${fmtDay(a.start)}${a.mentor ? ` · 带教人 ${a.mentor}` : ''}`, `Week ${a.week} of ${a.weeks}${a.byPlan ? ' (personal plan)' : ''} · started ${fmtDay(a.start)}${a.mentor ? ` · mentor ${a.mentor}` : ''}`)}</span>
        <span className="badge" style={{ background: '#fdecea', color: '#98342b' }}>{a.extendedTo ? t(`延长到 ${fmtDay(a.extendedTo)} 也过了 ${a.days} 天`, `${a.days}d past the extension to ${fmtDay(a.extendedTo)}`) : t(`超过新人期 ${a.days} 天还没出关`, `${a.days}d past the induction, not yet through`)}</span>
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" data-testid="prob-extend" onClick={() => setMode(mode === 'extend' ? '' : 'extend')}>{t('延长', 'Extend')}</button>
        <button className="btn-line sm danger" data-testid="prob-end" onClick={() => setMode(mode === 'end' ? '' : 'end')}>{t('结束试用', 'End probation')}</button>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }} data-testid="prob-miss">
        {miss.length ? <>{t('出关考核还差:', 'Still missing for the exit assessment: ')}{miss.map((c) => `${lang === 'zh' ? c.zh : c.en}(${c.got} / ${c.need})`).join(lang === 'zh' ? ';' : '; ')}</> : t('前置条件已齐,还没考完三项。', 'The prerequisites are met; the three assessments are not all passed yet.')}
      </div>
      {mode === 'extend' && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 12.5 }}>{t('延长到', 'Extend to')}</span>
          <input className="in sm" type="date" value={until} onChange={(e) => setUntil(e.target.value)} data-testid="prob-until" />
          <input className="in sm" style={{ flex: 1, minWidth: 200 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('说明(选填)', 'Note (optional)')} data-testid="prob-note" />
          <button className="btn-navy sm" disabled={!until} style={!until ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} data-testid="prob-extend-ok" onClick={async () => { if (await run({ op: 'probExtend', user: a.user, until, note })) setMode(''); }}>{t('确定延长', 'Confirm')}</button>
        </div>
      )}
      {mode === 'end' && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="in sm" style={{ flex: 1, minWidth: 240 }} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('原因(必填)', 'Reason (required)')} data-testid="prob-reason" />
          <button className="btn-navy sm" disabled={!note.trim()} style={!note.trim() ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} data-testid="prob-end-ok"
            onClick={async () => { if (confirm(t(`确定结束 ${a.user} 的试用?(只在培训里记录,账号不会被停用)`, `End ${a.user}'s probation? (Recorded in training only; the account is not disabled)`)) && await run({ op: 'probEnd', user: a.user, note })) setMode(''); }}>{t('确定结束试用', 'Confirm')}</button>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只在培训里记录;账号要停用请到「用户与权限」。', 'Recorded in training only; disable the account under Users & permissions if needed.')}</span>
        </div>
      )}
    </div>
  );
}

function PlacementForm({ q, onSubmit }: { q: QueueItem; onSubmit: (bizs: string[], levels: Record<string, number>, comment: string) => void }) {
  const { lang, t } = useLang();
  const [bizs, setBizs] = useState<string[]>([]);
  const [levels, setLevels] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const n = bizs.length;
  const selfName = (v?: string) => ({ none: t('没做过', 'never'), done: t('做过', 'done it'), led: t('独立带过', 'led it') } as Record<string, string>)[v || 'none'];
  return (
    <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="placement-form">
      {!q.ready && <div style={{ fontSize: 12, color: '#98342b' }}>{t('学员还没做完自评问卷 / 面谈,先完成学习步骤才能定级。', 'The self-assessment / interview is not finished yet — finish the learning steps first.')}</div>}
      <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('选 2 – 3 个新人期要带的业务;起步级别最高「可协助」(到「可独立」要在 Audax 独立带过项目并复盘)。', 'Pick 2 – 3 services; the starting level can go up to “Can assist” (Independent needs a project run and reviewed at Audax).')}</div>
      {TRAIN_BIZ.map((b) => {
        const on = bizs.includes(b.key);
        return (
          <div key={b.key} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 190, cursor: 'pointer' }}>
              <input type="checkbox" checked={on} data-testid="pl-biz" data-biz={b.key} disabled={!on && n >= 3}
                onChange={() => setBizs(on ? bizs.filter((x) => x !== b.key) : [...bizs, b.key])} />
              {lang === 'zh' ? b.zh : b.en}
            </label>
            <span style={{ fontSize: 11.5, color: 'var(--text2)', minWidth: 90 }}>{t('自评:', 'Self: ')}{selfName(q.self?.[b.key])}</span>
            {on && (
              <select className="in sm" value={levels[b.key] ?? 0} data-testid="pl-level" data-biz={b.key} onChange={(e) => setLevels({ ...levels, [b.key]: Number(e.target.value) })}>
                {LEVELS.filter((l) => l.v <= ASSIST).map((l) => <option key={l.v} value={l.v}>{lang === 'zh' ? l.zh : l.en}</option>)}
              </select>
            )}
          </div>
        );
      })}
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('面谈记录 / 说明(选填)', 'Interview notes (optional)')} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: n < 2 || n > 3 ? '#98342b' : 'var(--text2)' }}>{t(`已选 ${n} 个(要 2 – 3 个)`, `${n} chosen (2 – 3 needed)`)}</span>
        <div style={{ flex: 1 }} />
        <button className="btn-navy sm" data-testid="pl-save" disabled={!q.ready || n < 2 || n > 3}
          onClick={() => onSubmit(bizs, Object.fromEntries(bizs.map((k) => [k, levels[k] ?? 0])), comment)}>{t('保存定级', 'Save placement')}</button>
      </div>
    </div>
  );
}

export default function Review({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast, allProjects } = useStore();
  const [openQ, setOpenQ] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [newBiz, setNewBiz] = useState('');
  const [addBiz, setAddBiz] = useState(false);   // REQ-086
  const [addOpen, setAddOpen] = useState(false);   // REQ-085:添加人员
  const [planFor, setPlanFor] = useState('');      // REQ-092:给一个还不在下面名单里的人建计划(只有 PD / BD)
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setOpenQ(null); setComment('');
    return true;
  };
  const projName = (id?: string) => allProjects.find((p) => p.id === id)?.name || id || '';
  const qid = (q: QueueItem) => `${q.kind}:${q.user}:${q.key}:${q.id || ''}`;
  const kindName = (k: string) => ({ task: t('实操签核', 'Task sign-off'), present: t('讲解', 'Presentation'), sim: t('模拟演练', 'Simulation'), placement: t('定级', 'Placement'), cexam: t('技能模块考核', 'Skill module assessment'), mod: t('管理模块 · 过关检查', 'Management module · check'), case: t('综合案例演练', 'Integrated case'), retro: t('实战复盘', 'Retrospective') } as Record<string, string>)[k] || k;
  const person = b.people.find((p) => p.user === who) || null;
  const cur = person?.stages.find((s) => s.key === sel) || person?.stages.find((s) => s.status === 'open') || person?.stages[0] || null;
  const mine = useMemo(() => b.people.filter((p) => b.me.admin || b.me.mentees.includes(p.user)), [b]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {b.me.admin && b.probation.length > 0 && (
        <div className="panel clip" data-testid="prob-list">
          <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
            <span className="panel-title">{t('学习期到了还没出关', 'Learning period over, not through yet')} ({b.probation.length})</span>
            <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('由 PD / BD 决定延长还是结束试用', 'PD / BD decide whether to extend or end the probation')}</span>
          </div>
          {b.probation.map((a) => <ProbationRow key={a.user} a={a} run={run} />)}
        </div>
      )}
      <div className="panel clip" data-testid="review-queue">
        <div className="panel-head"><span className="panel-title">{t('待我评估', 'Waiting for my assessment')} ({b.queue.length})</span></div>
        {b.queue.length === 0 && <div style={{ padding: 22, fontSize: 13, color: 'var(--text2)' }}>{t('没有待评估的事项。', 'Nothing to assess.')}</div>}
        {b.queue.map((q) => {
          const id = qid(q);
          const step = q.kind === 'cexam' ? null : findStep(b.config, q.key);
          const course = q.kind === 'cexam' ? b.config.courses.find((c) => c.id === q.stage) : null;
          const rubric = step?.rubric ? b.config.rubrics[step.rubric] : course?.exam === 'rubric' ? b.config.rubrics.present : null;
          return (
            <div key={id} data-testid="queue-item" data-kind={q.kind} data-user={q.user} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b' }}>{kindName(q.kind)}</span>
                <b style={{ fontSize: 13.5 }}>{q.user}</b>
                <span style={{ fontSize: 13 }}>{lang === 'zh' ? q.title.zh : q.title.en || q.title.zh}</span>
                {q.at > 0 && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{new Date(q.at).toLocaleDateString()}</span>}
                <div style={{ flex: 1 }} />
                {/* REQ-080:出关考核打分前,可以看这个人的 4 张趋势图 */}
                {(q.kind === 'case' || q.kind === 'retro') && <CoachPeek user={q.user} />}
                <button className="btn-line sm" data-testid="queue-open" onClick={() => { setOpenQ(openQ === id ? null : id); setComment(''); }}>{openQ === id ? t('收起', 'Close') : q.kind === 'task' ? t('签核', 'Review') : q.kind === 'placement' ? t('填定级', 'Place') : q.kind === 'mod' ? t('过关检查', 'Check') : t('打分', 'Score')}</button>
              </div>
              {/* REQ-091:学员提交的管理模块 —— 对照过关标准,写依据,点过关 / 没过 */}
              {q.kind === 'mod' && (() => {
                const def = b.config.mods.find((m) => m.id === q.key);
                return (
                  <div style={{ fontSize: 12.5, marginTop: 6 }} data-testid="queue-mod">
                    {def && <div style={{ color: 'var(--text2)' }}><b style={{ color: 'var(--text)' }}>{t('过关标准', 'Pass standard')}</b> {lang === 'zh' ? def.passZh : def.passEn || def.passZh}</div>}
                    {q.note && <div>{t('学员备注:', 'Learner note: ')}{q.note}</div>}
                    {openQ === id && <CheckForm onCancel={() => setOpenQ(null)} onSubmit={(result, basis) => run({ op: 'modCheck', user: q.user, mod: q.key, result, basis })} />}
                  </div>
                );
              })()}
              {q.kind === 'task' && (q.note || q.project) && (
                <div style={{ fontSize: 12.5, marginTop: 6, color: 'var(--text)' }}>{q.note}{q.project ? <span style={{ color: 'var(--text2)' }}> · {t('项目', 'Project')}:{projName(q.project)}</span> : null}</div>
              )}
              {openQ === id && q.kind === 'task' && (
                <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                  <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} data-testid="task-comment" />
                  <button className="btn-navy sm" data-testid="task-approve" onClick={() => run({ op: 'reviewTask', id: q.id, ok: true, comment })}>✓ {t('通过', 'Approve')}</button>
                  <button className="btn-line sm danger" data-testid="task-return" onClick={() => run({ op: 'reviewTask', id: q.id, ok: false, comment })}>↩ {t('退回', 'Return')}</button>
                </div>
              )}
              {openQ === id && (q.kind === 'present' || q.kind === 'sim') && rubric && (
                <ScoreForm items={rubric.items} pass={b.config.pass} onSubmit={(scores, c) => run({ op: 'score', id: q.id, scores, comment: c })} />
              )}
              {(q.kind === 'case' || q.kind === 'retro') && q.note && <div style={{ fontSize: 12.5, marginTop: 6 }}>{t('学员备注:', 'Learner note: ')}{q.note}</div>}
              {q.kind === 'case' && (() => { const e = b.exitQueue.find((x) => x.id === q.id); return e ? <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 4 }} data-testid="case-who">{t(`已打分:${e.scored.join('、') || '还没有'} · ${e.mode === 'all' ? `要 ${e.names.join(' + ')} 都打完` : `要 ${e.need} 位 PD / BD`}`, `Scored by: ${e.scored.join(', ') || 'no one yet'} · ${e.mode === 'all' ? `needs ${e.names.join(' + ')}` : `needs ${e.need} of PD / BD`}`)}</div> : null; })()}
              {openQ === id && q.kind === 'case' && (
                <>
                  {b.me.keys && (lang === 'zh' ? b.config.exit.case.keyZh : b.config.exit.case.keyEn || b.config.exit.case.keyZh).trim() && (
                    <div style={{ marginTop: 8, padding: '10px 14px', background: '#faf9f6', borderRadius: 8, border: '1px solid var(--border)' }} data-testid="case-key"><Markdown src={lang === 'zh' ? b.config.exit.case.keyZh : b.config.exit.case.keyEn || b.config.exit.case.keyZh} /></div>
                  )}
                  <RubricXForm rubric={b.config.exit.case.rubric} rule="panel" pass={b.config.pass} onSubmit={(scores, c) => run({ op: 'exitScore', id: q.id, scores, comment: c })} />
                </>
              )}
              {openQ === id && q.kind === 'retro' && (
                <RubricXForm rubric={b.config.exit.retro.rubric} rule="avg" pass={{ avg: b.config.exit.retro.avg, min: 1 }} onSubmit={(scores, c) => run({ op: 'exitScore', id: q.id, scores, comment: c })} />
              )}
              {openQ === id && q.kind === 'placement' && (
                <PlacementForm q={q} onSubmit={(bizs, levels, c) => run({ op: 'placement', user: q.user, bizs, levels, comment: c })} />
              )}
              {openQ === id && q.kind === 'cexam' && course && (course.exam === 'rubric' && rubric
                ? <ScoreForm items={rubric.items} pass={b.config.pass} onSubmit={(scores, c) => run({ op: 'courseExam', course: course.id, user: q.user, scores, comment: c })} />
                : <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    <input className="in sm" style={{ flex: 1 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} />
                    <button className="btn-navy sm" onClick={() => run({ op: 'courseExam', course: course.id, user: q.user, passed: true, comment })}>✓ {t('通过', 'Pass')}</button>
                    <button className="btn-line sm danger" onClick={() => run({ op: 'courseExam', course: course.id, user: q.user, passed: false, comment })}>✗ {t('未通过', 'Not passed')}</button>
                  </div>)}
            </div>
          );
        })}
      </div>

      <div className="panel clip" data-testid="overdue-list">
        <div className="panel-head"><span className="panel-title">{t('超过建议时间', 'Past the suggested date')} ({b.overdue.length + (b.extraLate || []).length + (b.planLate || []).length})</span><span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只提醒,不自动判不通过;学员在「我的培训」里也看得到', 'A reminder only — nothing fails automatically; learners see it in My training too')}</span></div>
        {b.overdue.length === 0 && !(b.extraLate || []).length && !(b.planLate || []).length && <div style={{ padding: 18, fontSize: 12.5, color: 'var(--text2)' }}>{t('没有超时的关。', 'Nothing overdue.')}</div>}
        {b.overdue.map((o) => (
          <div key={o.user + o.stage} data-testid="overdue-row" style={{ display: 'flex', gap: 10, padding: '10px 18px', borderTop: '1px solid var(--row-line)', fontSize: 13, alignItems: 'center' }}>
            <b>{o.user}</b><span>{lang === 'zh' ? `关 ${stageNo(o.sid)} · ${o.title.zh}` : `Stage ${stageNo(o.sid)} · ${o.title.en || o.title.zh}`}{o.track !== 'main' ? ` · ${bizLabel(o.track, lang)}` : ''}</span>
            <div style={{ flex: 1 }} />
            <span className="badge" style={{ background: '#fdecea', color: '#98342b' }}>{t(`已超 ${o.days} 天`, `${o.days} days late`)}</span>
          </div>
        ))}
        {/* REQ-087:额外培训内容超过建议完成日期的(只提醒;完成了就不在这里) */}
        {(b.extraLate || []).map((o) => (
          <div key={`x${o.id}`} data-testid="overdue-extra" data-id={o.id} data-user={o.user} style={{ display: 'flex', gap: 10, padding: '10px 18px', borderTop: '1px solid var(--row-line)', fontSize: 13, alignItems: 'center' }}>
            <b>{o.user}</b><span>{t('额外培训内容', 'Extra item')} · {EXTRA_KIND_NAME[o.kind][lang]} · {o.text}</span>
            <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`建议 ${o.due} 前完成`, `suggested by ${o.due}`)}</span>
            <div style={{ flex: 1 }} />
            <button className="btn-line sm" data-testid="overdue-extra-open" onClick={() => { setWho(o.user); setSel(null); }}>{t('去看', 'Open')}</button>
            <span className="badge" style={{ background: '#fdecea', color: '#98342b' }}>{t(`已超 ${o.days} 天`, `${o.days} days late`)}</span>
          </div>
        ))}
        {/* REQ-092:定稿的个人计划里落后的项(那一周已经过了还没完成;只提醒) */}
        <PlanLateRows b={b} onOpen={(u) => { setWho(u); setSel(null); }} />
      </div>

      <div className="panel clip">
        <div className="panel-head"><span className="panel-title">{b.me.admin ? t('在培训里的人', 'People in training') : t('我带的人', 'People I mentor')}</span></div>
        <div style={{ display: 'flex', gap: 6, padding: '10px 14px', flexWrap: 'wrap' }}>
          {mine.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('还没有。', 'None yet.')}</span>}
          {mine.map((p) => (
            <button key={p.user} className={`chip ${who === p.user ? 'active' : ''}`} data-testid="mentee" onClick={() => { setWho(p.user); setSel(null); }}>{p.user}</button>
          ))}
          {/* REQ-085:这一排最后的「+ 添加」—— 把一个已有的账号加进培训名单(只有 PD / BD) */}
          {b.me.admin && <button className="chip" data-testid="add-open" style={{ borderStyle: 'dashed' }} onClick={() => setAddOpen(true)}>＋ {t('添加', 'Add')}</button>}
          {/* REQ-092:已转正、没有带教人的 PM 不在这一排 —— PD / BD 从这里选他、给他建个人计划;建了以后他就出现在这一排 */}
          {b.me.admin && (b.planable || []).length > 0 && (
            <select className="in sm" value={planFor} data-testid="plan-other" onChange={(e) => setPlanFor(e.target.value)} style={{ marginLeft: 'auto' }}>
              <option value="">{t('给不在这一排的人建个人计划…', 'Create a personal plan for someone not listed…')}</option>
              {b.planable.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          )}
        </div>
      </div>
      {planFor && !b.people.some((p) => p.user === planFor) && <PlanBlock user={planFor} data={undefined} b={b} run={async (body) => { const ok = await run(body); if (ok) { setWho(planFor); setSel(null); setPlanFor(''); } return ok; }} />}
      {addBiz && <BizModal list={b.config.bizx || []} onClose={() => setAddBiz(false)} onDone={(nb, key) => { onData(nb); setAddBiz(false); setNewBiz(key); }} />}
      {person && (
        <>
          <PersonHeader v={person} />
          <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('开下一级业务路径(新人期之外加开业务):', 'Open another service track (outside the induction): ')}</span>
            <select className="in sm" value={newBiz} onChange={(e) => { if (e.target.value === ADD_BIZ) setAddBiz(true); else setNewBiz(e.target.value); }} data-testid="open-track-biz">
              <option value="">{t('— 选业务 —', '— service —')}</option>
              {TRAIN_BIZ_KEYS.filter((k) => !person.tracks.includes(k)).map((k) => <option key={k} value={k}>{bizLabel(k, lang)}</option>)}
              {/* REQ-086:PD / BD 加的业务(停用了的不能再开)排在 7 个后面;最下面「+ 添加业务…」只给 PD / BD */}
              {(b.config.bizx || []).filter((x) => !x.off && !person.tracks.includes(x.key)).map((x) => <option key={x.key} value={x.key}>{bizLabel(x.key, lang)}</option>)}
              {b.me.admin && <option value={ADD_BIZ} data-testid="open-track-add">{t('+ 添加业务…', '+ Add a service…')}</option>}
            </select>
            <button className="btn-line sm" disabled={!newBiz} data-testid="open-track" onClick={async () => { if (await run({ op: 'openTrack', user: person.user, biz: newBiz })) setNewBiz(''); }}>＋ {t('开路径', 'Open track')}</button>
            <span style={{ flex: 1 }} />
            {/* REQ-080:评审时看这个人每周带教的 4 张趋势图(只有带教人、PD / BD 拿得到数据) */}
            <CoachPeek user={person.user} />
          </div>
          {/* REQ-092:这个人的个人计划(按周)。带教人 / PD / BD 建草稿、排;定稿只有 PD / BD。REQ-096 做完后搬进成长档案 */}
          <PlanBlock user={person.user} data={b.plans?.[person.user]} b={b} run={run} />
          {/* REQ-087:只给这个人加的额外培训内容(不影响过关) */}
          <ExtraBlock b={b} user={person.user} onData={onData} />
          {person.novice
            ? <NoviceBoard v={person} b={b} sel={cur?.key || null} onSel={setSel} mentor onData={onData} detail={cur ? <StageDetail v={person} s={cur} b={b} readOnly onData={onData} /> : null}
                mods={<PersonMods user={person.user} mods={person.exit?.mods || []} tasks={person.exit?.modules || []} b={b} mentor run={run} />} />
            : <StageGrid v={person} sel={cur?.key || null} onSel={setSel} />}
          {cur && (
            <>
              {!person.novice && <StageDetail v={person} s={cur} b={b} readOnly onData={onData} />}
              {cur.status === 'open' && cur.steps.filter((st) => st.def.kind === 'task' && !st.def.project && st.state !== 'done').map((st) => (
                <div key={st.key} className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span style={{ fontSize: 12.5 }}>{stageLabel(cur, lang)} · <b>{lang === 'zh' ? st.def.zh : st.def.en}</b></span>
                  <div style={{ flex: 1 }} />
                  <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} />
                  <button className="btn-navy sm" data-testid="sign-task" data-key={st.key} onClick={() => run({ op: 'signTask', user: person.user, key: st.key, comment })}>✓ {t('直接签核', 'Sign off')}</button>
                </div>
              ))}
            </>
          )}
          {/* REQ-091:不在新人期的人 —— 开给他的管理模块(过关检查、实操任务打分、开模块)放在关卡下面 */}
          {!person.novice && <PersonMods user={person.user} mods={person.exit?.mods || []} tasks={person.exit?.modules || []} b={b} mentor run={run} />}
        </>
      )}
      {addOpen && <AddPersonModal b={b} onClose={() => setAddOpen(false)} onData={onData} />}
    </div>
  );
}
