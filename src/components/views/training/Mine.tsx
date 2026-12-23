'use client';

/* ===== REQ-062 · 我的培训(学员) =====
   上面:关 0、关 1 两个框;下面每个所选业务一行、关 2 – 4 三个框(已过关 / 定级免修 / 进行中 / 未解锁)。
   点一个框看这一关的学习步骤和过关评估。未解锁的关只能看,不能提交;学习步骤做完才能约评估 / 开始测验。
   带教人 / PD / BD 看学员时也用这一套(readOnly,操作在「待我评估」里)。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { INDEPENDENT, TRAIN_BIZ, bizColor, bizLabel, isTrainBiz, stageNo, type Course, type PersonView, type StageView, type StepView } from '@/lib/train';
import { biSplit } from '@/lib/train068';
import { NoviceBoard } from './Exit068';
import { MyCoach } from '../../Coach080';
import { MyActs } from '../../Skill081';
import type { QuizQuestion } from '@/lib/training';
import { DocPeek } from './DocPeek';
import { MyExtras } from './Extra087';
import { PlanBlock, PlanNotice } from './Plan092';
import { FixTag, MyFix } from './Fix095';
import { PersonMods } from './PersonMods091';
import { MyReviews, PlaceRows } from './Place093';
import { StageSide } from './Ladder094';
import { KindTag, LvBadge, ScoreLine, StatusTag, dueText, fmtDay, stageLabel, stepStateText, trainAct, type Bundle } from './shared';

export function StageGrid({ v, sel, onSel }: { v: PersonView; sel: string | null; onSel: (key: string) => void }) {
  const { lang, t } = useLang();
  const main = v.stages.filter((s) => s.track === 'main');
  const box = (s: StageView) => (
    <button key={s.key} onClick={() => onSel(s.key)} data-testid="stage-box" data-key={s.key} data-status={s.status}
      style={{ flex: 1, minWidth: 150, textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
        border: sel === s.key ? '2px solid var(--navy900)' : '1px solid var(--border)', background: s.status === 'locked' ? '#faf9f6' : '#fff', opacity: s.status === 'locked' ? 0.75 : 1 }}>
      <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{lang === 'zh' ? `关 ${stageNo(s.sid)}` : `Stage ${stageNo(s.sid)}`}{dueText(s, t)}</div>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)', margin: '3px 0 6px' }}>{lang === 'zh' ? s.def.zh : s.def.en || s.def.zh}</div>
      <StatusTag s={s} />
    </button>
  );
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {main.length > 0 && (
        <div className="panel" style={{ padding: '12px 14px' }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginBottom: 8 }}>{t('新人主线(所有人都一样)', 'Main track (the same for everyone)')}</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{main.map(box)}</div>
        </div>
      )}
      {v.tracks.map((biz) => {
        const ss = v.stages.filter((s) => s.track === biz);
        return (
          <div key={biz} className="panel" style={{ padding: '12px 14px' }} data-testid="track-row" data-biz={biz}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
              <span className="bdot" style={{ background: bizColor(biz) }} />
              <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{bizLabel(biz, lang)}</b>
              <LvBadge v={v.levels[biz] || 0} small />
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>{ss.map(box)}</div>
          </div>
        );
      })}
    </div>
  );
}

function QuizModal({ stepKey, onClose, onDone }: { stepKey: string; onClose: () => void; onDone: (b: Bundle) => void }) {
  const { t } = useLang();
  const [qs, setQs] = useState<QuizQuestion[] | null>(null);
  const [pass, setPass] = useState(80);
  const [err, setErr] = useState('');
  const [ans, setAns] = useState<Record<string, string[]>>({});
  const [res, setRes] = useState<{ score: number; right: number; total: number; passed: boolean; passScore: number } | null>(null);
  useEffect(() => {
    fetch(`/api/train/quiz?key=${encodeURIComponent(stepKey)}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'error'); return; }
      setQs(j.questions); setPass(j.passScore);
    });
  }, [stepKey]);
  const pick = (q: QuizQuestion, k: string) => setAns((a) => {
    const cur = a[q.id] || [];
    return { ...a, [q.id]: q.kind === 'multi' ? (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]) : [k] };
  });
  async function submit() {
    const r = await trainAct({ op: 'quiz', key: stepKey, answers: ans });
    if (!r.ok) { setErr(r.error); return; }
    setRes(r.data.result as never);
    onDone(r.data);
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 680, maxHeight: '86vh', overflow: 'auto' }} data-testid="quiz-modal">
        <h2>{t('测验', 'Quiz')} <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 400 }}>{t(`及格 ${pass} 分`, `pass mark ${pass}`)}</span></h2>
        {err && <div className="login-err">{err}</div>}
        {res ? (
          <div data-testid="quiz-result" data-passed={res.passed ? '1' : '0'} style={{ padding: 16, fontSize: 15, fontWeight: 700, color: res.passed ? '#0f6a48' : '#98342b' }}>
            {res.passed ? '✓ ' : '✗ '}{t(`${res.score} 分(答对 ${res.right} / ${res.total})`, `${res.score} (${res.right} / ${res.total} right)`)} · {res.passed ? t('通过', 'Passed') : t('没通过,可以再考', 'Not passed — you can retake it')}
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

/* 一关的详情:学习步骤 + 过关评估 */
export function StageDetail({ v, s, b, readOnly, onData }: { v: PersonView; s: StageView; b: Bundle; readOnly?: boolean; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [peek, setPeek] = useState<string | null>(null);
  const [quiz, setQuiz] = useState<string | null>(null);
  const [draft, setDraft] = useState<Record<string, { note: string; project: string }>>({});
  const [self, setSelf] = useState<Record<string, string>>({});
  const locked = s.status === 'locked';
  const done = s.status === 'passed' || s.status === 'exempt';
  const canDo = !readOnly && !locked && !done;
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data);
    return true;
  };
  const rubricOf = (st: StepView) => (st.def.rubric ? b.config.rubrics[st.def.rubric] : undefined);
  /* REQ-093:这个人的入职定级(只有关 0 用;自己的从 place.mine 拿,带教人看学员时从 place.rows 拿) */
  const place = s.key === 's0' ? (v.user === b.me.name ? b.place?.mine : b.place?.rows)?.find((x) => x.kind === 'entry' && x.user === v.user) || null : null;

  const stepRow = (st: StepView) => {
    const [txt, color] = stepStateText(st, t);
    const d = draft[st.key] || { note: '', project: '' };
    /* REQ-086:PD / BD 加的业务没有对应的平台业务 —— 可以关联自己参与的任何项目(角色要求不变) */
    const projs = st.def.project ? b.myProjects[st.def.project].filter((p) => s.track === 'main' || !isTrainBiz(s.track) || p.bizs.includes(s.track)) : [];
    const gateLocked = st.gate && !s.gateOpen;
    return (
      <div key={st.key} data-testid="step-row" data-key={st.key} data-state={st.state} style={{ padding: '10px 0', borderTop: '1px solid var(--row-line)' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{lang === 'zh' ? st.def.zh : st.def.en || st.def.zh}</span>
          <KindTag st={st} />
          <div style={{ flex: 1 }} />
          <span data-testid="step-state" style={{ fontSize: 12, color, fontWeight: 600 }}>{txt}</span>
        </div>
        {/* 板块阅读 / 读文档:文档清单,点开就记「打开过」 */}
        {(st.def.kind === 'docset' || st.def.kind === 'doc') && (st.docs || []).length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
            {(st.docs || []).map((x) => (
              <button key={x.id} className="badge" data-testid="doc-open" data-read={x.read ? '1' : '0'} onClick={() => setPeek(x.id)}
                style={{ cursor: 'pointer', background: x.read ? '#e6f2ec' : 'var(--hover-bg)', color: x.read ? '#0f6a48' : 'var(--text)' }}>
                {x.read ? '✓ ' : '📄 '}{x.title || t('打开文档', 'Open the document')}
              </button>
            ))}
          </div>
        )}
        {canDo && (st.def.kind === 'docset' || st.def.kind === 'doc') && st.state === 'todo' && (
          <button className="btn-line sm" style={{ marginTop: 6 }} data-testid="step-tick" disabled={(st.docs || []).some((x) => !x.read)}
            title={(st.docs || []).some((x) => !x.read) ? t('文档都打开过才能勾', 'Open every document first') : ''}
            onClick={() => run({ op: 'mark', key: st.key, done: true })}>✓ {t('我读完了', 'I have read it')}</button>
        )}
        {/* 自评问卷 */}
        {st.def.kind === 'self' && canDo && st.state === 'todo' && (
          <div style={{ marginTop: 6, display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))', gap: 6 }}>
            {TRAIN_BIZ.map((bz) => (
              <label key={bz.key} style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}>
                <span style={{ minWidth: 110 }}>{lang === 'zh' ? bz.zh : bz.en}</span>
                <select className="in sm" value={self[bz.key] || 'none'} onChange={(e) => setSelf({ ...self, [bz.key]: e.target.value })} data-testid="self-q" data-biz={bz.key}>
                  <option value="none">{t('没做过', 'Never')}</option>
                  <option value="done">{t('做过', 'Done it')}</option>
                  <option value="led">{t('独立带过', 'Led it')}</option>
                </select>
              </label>
            ))}
            <button className="btn-navy sm" style={{ justifySelf: 'start' }} data-testid="self-submit" onClick={() => run({ op: 'mark', key: st.key, done: true, answers: self })}>{t('提交自评', 'Submit')}</button>
          </div>
        )}
        {/* 实操:写完成说明 + 关联项目 → 提交 */}
        {st.def.kind === 'task' && canDo && (st.state === 'todo' || st.state === 'returned') && (
          <div style={{ marginTop: 6, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <textarea className="in" style={{ minHeight: 56 }} value={d.note} data-testid="task-note"
              placeholder={t('完成说明:做了什么、在哪个环节', 'What you did and where')}
              onChange={(e) => setDraft({ ...draft, [st.key]: { ...d, note: e.target.value } })} />
            <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              {st.def.project && (
                <select className="in sm" value={d.project} onChange={(e) => setDraft({ ...draft, [st.key]: { ...d, project: e.target.value } })} data-testid="task-project">
                  <option value="">{st.def.project === 'shadow' ? t('— 关联一个你在「跟项目」的项目 —', '— link a project you shadow —') : st.def.project === 'assist' ? t('— 关联一个你在「协助」的项目 —', '— link a project you assist on —') : t('— 关联一个你负责的项目 —', '— link a project you lead —')}</option>
                  {projs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              )}
              {st.def.project && !projs.length && <span style={{ fontSize: 11.5, color: '#98342b' }}>{t('还没有可以关联的项目 —— 请带教人或 PD / BD 把你加进项目。', 'No project to link yet — ask your mentor or PD / BD to add you to one.')}</span>}
              <button className="btn-navy sm" data-testid="task-submit" disabled={!d.note.trim() || (!!st.def.project && !d.project)}
                onClick={async () => { if (await run({ op: 'submitTask', key: st.key, note: d.note, project: d.project })) setDraft({ ...draft, [st.key]: { note: '', project: '' } }); }}>
                {t('提交给带教人签核', 'Submit for sign-off')}</button>
            </div>
          </div>
        )}
        {/* 测验 */}
        {st.def.kind === 'quiz' && canDo && st.state !== 'passed' && st.state !== 'noquiz' && (
          <button className="btn-navy sm" style={{ marginTop: 6 }} disabled={gateLocked} data-testid="quiz-start"
            title={gateLocked ? t('先把这一关的学习步骤做完', 'Finish the learning steps first') : ''}
            onClick={() => setQuiz(st.key)}>✍️ {t('开始测验', 'Start the quiz')}{st.quizN ? ` · ${st.quizN} ${t('题', 'questions')}` : ''}</button>
        )}
        {/* 讲解 / 模拟演练:约评估 */}
        {(st.def.kind === 'present' || st.def.kind === 'sim') && canDo && (st.state === 'todo' || st.state === 'failed') && (
          <button className="btn-navy sm" style={{ marginTop: 6 }} disabled={gateLocked} data-testid="book"
            title={gateLocked ? t('先把这一关的学习步骤做完', 'Finish the learning steps first') : ''}
            onClick={() => run({ op: 'book', key: st.key })}>🎤 {st.state === 'failed' ? t('重新约评估', 'Book again') : t('约评估', 'Book the assessment')}</button>
        )}
        {st.def.kind === 'placement' && st.state !== 'passed' && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{t('自评问卷、摸底测验、管理案例题和面谈都完成后,由带教人填定级结果。', 'Your mentor records the placement after the self-assessment, baseline quiz, management case and interview.')}</div>}
        {/* REQ-093:定级时带教人选的要修的模块和学习期(升级前定级的人没有这一行) */}
        {st.def.kind === 'placement' && place?.result?.mods && (
          <div style={{ fontSize: 12.5, marginTop: 4 }} data-testid="place-my-result">
            {t('要修的管理模块:', 'Management modules to take: ')}<b>{place.result.mods.join(' · ') || t('没有', 'none')}</b> · {t(`学习期 ${place.result.weeks} 周`, `learning period ${place.result.weeks} weeks`)}
            <span style={{ color: 'var(--text2)' }}> · {place.result.plan ? t('已按这个排了个人计划草稿,等 PD / BD 定稿(见最上面「我的个人计划」)', 'a personal plan draft was arranged from this and waits for PD / BD (see “My personal plan” at the top)') : t('个人计划见最上面', 'see your personal plan at the top')}</span>
          </div>
        )}
        {/* 记录 */}
        {st.history.length > 0 && (
          <div style={{ marginTop: 4 }}>
            {st.history.map((a) => (a.kind === 'task'
              ? <div key={a.id} style={{ fontSize: 12, borderTop: '1px dashed var(--row-line)', paddingTop: 6, marginTop: 6 }} data-testid="task-hist" data-status={a.status}>
                  <b>{a.status === 'approved' ? t('通过', 'Approved') : a.status === 'returned' ? t('退回', 'Returned') : t('已提交', 'Submitted')}</b>
                  <span style={{ color: 'var(--text2)' }}> · {a.by} {new Date(a.at).toLocaleDateString()}{a.project ? ` · ${t('项目', 'project')} ${a.project}` : ''}</span>
                  {a.note && <div>{a.note}</div>}
                  {a.comment && <div>{t('带教人:', 'Mentor: ')}{a.comment}{a.doneBy ? ` — ${a.doneBy}` : ''}</div>}
                </div>
              : <React.Fragment key={a.id}>
                  <ScoreLine a={a} rubric={rubricOf(st)} cfg={b.config} />
                  {/* REQ-095:没过的那一次旁边 ——「已加补训:…」/「补训建议待确认」 */}
                  {a.status === 'failed' && <FixTag b={b} user={v.user} assessId={a.id} />}
                </React.Fragment>))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="stage-detail" data-key={s.key}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
        <span style={{ fontSize: 15, fontWeight: 700, color: 'var(--navy900)' }}>{stageLabel(s, lang)}</span>
        <StatusTag s={s} />
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('过关后:', 'After this stage: ')}{lang === 'zh' ? s.def.upZh : s.def.upEn || s.def.upZh}</span>
      </div>
      {locked && <div style={{ fontSize: 12.5, color: 'var(--text2)', padding: '6px 0' }} data-testid="locked-note">🔒 {t('还没解锁:可以先看内容,前一关过了才能提交。', 'Locked: you can read ahead, but you can only submit once the previous stage is passed.')}</div>}
      {s.status === 'exempt' && <div style={{ fontSize: 12.5, color: '#7A4FB5', padding: '6px 0' }}>{s.exemptBy === 'placement' ? t('入职定级时已经定到这一级,这一关免修。', 'Your placement already put you at this level, so this stage is exempt.') : t('能力矩阵里已经到这一级,这一关不用再做。', 'The matrix already has you at this level, so this stage is not needed.')}</div>}
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginTop: 8 }}>{t('学习步骤(顺序自由)', 'Learning steps (any order)')}</div>
      {/* REQ-093:关 0 = 入职定级五步。第 2 步摸底测验、第 3 步管理案例题插在自评问卷后面(本人做;带教人看学员时只读) */}
      {s.steps.map((st, i) => (
        <React.Fragment key={st.key}>
          {stepRow(st)}
          {place && (st.def.kind === 'self' || (i === s.steps.length - 1 && !s.steps.some((x) => x.def.kind === 'self'))) && <PlaceRows pv={place} b={b} onData={onData} readOnly={readOnly || v.user !== b.me.name} />}
        </React.Fragment>
      ))}
      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text2)', marginTop: 14 }}>{place ? t('定级结果(前面 4 步都完成后由带教人填)', 'Placement result (recorded by your mentor once the 4 steps above are done)') : t('过关评估(学习步骤全部做完才能约)', 'Assessment (once every learning step is done)')}</div>
      {s.gate.map(stepRow)}
      {/* REQ-094:业务的关 2 / 3-1 / 3-2 —— 建议同时修的管理模块、1 对 1 会问的问题、案例题目;下面是这个业务在知识库里的关键节点和注意事项 */}
      {s.track !== 'main' && <StageSide b={b} user={v.user} biz={s.track} sid={s.sid} onOpened={async () => { const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); }} />}
      {peek && <DocPeek id={peek} onClose={async () => { setPeek(null); const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); }} />}
      {quiz && <QuizModal stepKey={quiz} onClose={() => setQuiz(null)} onDone={onData} />}
    </div>
  );
}

export function PersonHeader({ v }: { v: PersonView }) {
  const { lang, t } = useLang();
  return (
    <div className="panel" style={{ padding: '14px 18px', display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }} data-testid="novice-head">
      <div>
        <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--navy900)' }}>{v.user}</div>
        <div style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="novice-week">
          {v.novice && v.exit && v.exit.status === 'novice' ? t(`新人期 · 第 ${v.exit.week} 周 / 共 ${v.exit.weeks} 周${v.exit.byPlan ? '(按个人计划)' : ''} · 入职 ${fmtDay(v.noviceStart)}`, `Induction · week ${v.exit.week} of ${v.exit.weeks}${v.exit.byPlan ? ' (personal plan)' : ''} · started ${fmtDay(v.noviceStart)}`)
            : v.novice ? t(`新人期 ${fmtDay(v.noviceStart)} 开始`, `Induction since ${fmtDay(v.noviceStart)}`) : t('新人期之外加开的业务', 'Extra services outside the induction')}
          {v.mentor ? ` · ${t('带教人', 'Mentor')} ${v.mentor}` : ''}
        </div>
      </div>
      {v.selected.length > 0 && (
        <div style={{ fontSize: 12.5 }}>
          {t('主业务:', 'Main services: ')}<b>{v.selected.map((x) => bizLabel(x, lang)).join(lang === 'zh' ? '、' : ', ')}</b>
          <span style={{ color: 'var(--text2)' }}> · {t(`${v.assistCount} 个到可协助、${v.independentCount} 个到可独立`, `${v.assistCount} at Can assist, ${v.independentCount} independent`)}</span>
        </div>
      )}
      <div style={{ flex: 1 }} />
      {v.exit?.status === 'confirmed' && <span className="badge" data-testid="novice-done" style={{ background: '#e6f2ec', color: '#0f6a48', fontSize: 12.5 }}>🎓 {t('已转正', 'Confirmed')}</span>}
      {v.exit?.status === 'ended' && <span className="badge" data-testid="novice-ended" style={{ background: '#f1efea', color: '#5b564c', fontSize: 12.5 }}>{t('试用已结束', 'Probation ended')}</span>}
      {v.exit?.status === 'novice' && <span style={{ fontSize: 11.5, color: 'var(--text2)', maxWidth: 380 }}>{t('转正条件:7 个业务都到「了解」、主业务都到「可协助」、至少 1 个「可独立」、管理模块 M0、M3、M5、M7 通过,再通过出关考核三项。', 'To be confirmed: all 7 services at “Aware”, main services at “Can assist”, at least one “Independent”, management modules M0, M3, M5 and M7 passed — then pass all three exit assessments.')}</span>}
    </div>
  );
}

/* REQ-083:原来 PM 在「能力矩阵」里看自己那一行(各业务到了哪一级),矩阵只给 PD / BD 以后挪到这里,只读。
   还在新人期的人,下面的关卡里本来就列着每个业务的级别,不重复显示。 */
function MyLevels({ levels }: { levels: Record<string, number> }) {
  const { lang, t } = useLang();
  return (
    <div className="panel" style={{ padding: '12px 16px' }} data-testid="my-levels">
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }}>{t('我的业务级别', 'My service levels')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只读', 'Read-only')}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {/* REQ-086:7 个业务 + PD / BD 加的(后端按这个顺序给) */}
        {Object.keys(levels).map((k) => (
          <span key={k} data-testid="my-level" data-biz={k} style={{ display: 'inline-flex', gap: 6, alignItems: 'center', padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12.5 }}>
            <span className="bdot" style={{ background: bizColor(k) }} />{bizLabel(k, lang)}<LvBadge v={levels[k] || 0} small />
          </span>
        ))}
      </div>
    </div>
  );
}

/* REQ-083:课程的页签只给 PD / BD 以后,被排进名单的人在这里看自己的 —— 哪门课、每一课到没到、考核结果。只读。
   REQ-091:课程改叫「技能模块」(S1 – S7),内容和规则不变。
   接口只发自己参加的课和自己的记录(名单里还有谁、别人到没到都不发)。 */
function MyCourses({ b }: { b: Bundle }) {
  const { lang, t } = useLang();
  const me = b.me.name;
  const mine = b.config.courses.filter((c) => c.participants.includes(me));
  if (!mine.length) return null;
  const att = (c: string, l: string) => b.courses.attend.find((a) => a.course === c && a.lesson === l && a.user === me)?.status || '';
  const exam = (c: Course): [string, string, string] => {
    if (c.exam === 'auto') return (b.courses.autoLevels[c.id]?.[me] || 0) >= INDEPENDENT ? ['passed', `✓ ${t('已完成', 'Done')}`, '#0f6a48'] : ['pending', t('实体模型到「可独立」就算完成(还没到)', 'Done when Scale models reach “Independent” (not yet)'), 'var(--text2)'];
    if (c.exam === 'none') return ['none', t('没有考核', 'No assessment'), 'var(--text2)'];
    const rows = b.courses.exams.filter((r) => r.user === me && r.key === `course.${c.id}.exam`);
    if (rows.some((r) => r.status === 'passed')) return ['passed', `✓ ${t('考核通过', 'Assessment passed')}`, '#0f6a48'];
    return rows.length ? ['failed', t('考核未通过', 'Assessment not passed'), '#98342b'] : ['pending', t('待考核', 'Assessment pending'), 'var(--text2)'];
  };
  return (
    <div className="panel clip" data-testid="my-courses">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('技能模块', 'Skill modules')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('我参加的技能模块 · 只读;点名和考核由 PD / BD 录', 'The skill modules I take · read-only; attendance and assessments are recorded by PD / BD')}</span>
      </div>
      {mine.map((c) => {
        const [res, text, color] = exam(c);
        return (
          <div key={c.id} data-testid="my-course" data-id={c.id} style={{ padding: '10px 16px', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
              <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{c.code} · {lang === 'zh' ? c.zh : c.en || c.zh}</b>
              <div style={{ flex: 1 }} />
              <span data-testid="my-course-exam" data-result={res} style={{ fontSize: 12.5, fontWeight: 600, color }}>{text}</span>
            </div>
            {c.lessons.length > 0 && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                {c.lessons.map((l) => {
                  const s = att(c.id, l.id);
                  return (
                    <span key={l.id} className="badge" data-testid="my-lesson" data-lesson={l.id} data-status={s || 'none'}
                      style={{ background: s === 'present' ? '#e6f2ec' : s === 'absent' ? '#fdecea' : 'var(--hover-bg)', color: s === 'present' ? '#0f6a48' : s === 'absent' ? '#98342b' : 'var(--text2)' }}>
                      {lang === 'zh' ? l.zh : l.en || l.zh} · {s === 'present' ? `✓ ${t('出席', 'Present')}` : s === 'absent' ? t('缺课,待补', 'Absent, make-up due') : t('还没点名', 'Not marked yet')}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* REQ-096:inProfile = 画在「成长档案 / 我的成长」的「关卡」那一块里。这时候个人计划、管理测评、管理行为评分与补训
   各有自己的一块(个人计划 / 入职定级 / 评估记录),这里不重复画;其余(每周带教、动作明细、业务级别、额外培训内容、关卡、
   管理模块、技能模块、其他培训)和原来的「我的培训」一样,test id 也没变。 */
export default function MyTraining({ b, onData, legacy, inProfile }: { b: Bundle; onData: (b: Bundle) => void; legacy: React.ReactNode; inProfile?: boolean }) {
  const { lang, t } = useLang();
  const v = b.mine;
  const [sel, setSel] = useState<string | null>(null);
  const firstOpen = useMemo(() => v?.stages.find((s) => s.status === 'open')?.key || v?.stages[0]?.key || null, [v]);
  const cur = v?.stages.find((s) => s.key === (sel || firstOpen)) || null;
  const { setToast } = useStore();
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data);
    return true;
  };
  /* REQ-091:我要修的管理模块(M0、M3、M5、M7 在新人期都要修;别的要带教人或 PD / BD 开) */
  const myMods = <PersonMods user={b.me.name} mods={b.myMods} tasks={b.myTasks} b={b} run={run} title={t('我的管理模块', 'My management modules')} />;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* REQ-092:我的个人计划(按周,只读)放在最上面;定稿 / 被改动的提醒点「知道了」消失。PD / BD 自己没有计划就不显示 */}
      {!inProfile && <PlanNotice b={b} run={run} />}
      {!inProfile && (b.myPlan?.cur || (b.myPlan?.past || []).length > 0 || (v && !b.me.admin)) && <PlanBlock user={b.me.name} data={b.myPlan} b={b} run={run} mine />}
      {/* REQ-080:每周带教 —— 这周只改一件事、自己的 4 张趋势图(本人只读;没有带教记录、不在带教名单里的人不显示)。放在关卡上面(原型) */}
      <MyCoach />
      {/* REQ-081:自己的动作明细(只读;没填过的不显示) */}
      <MyActs />
      {/* REQ-093:PD / BD 给我发起的管理测评(在职的人;只有一道案例题) */}
      {!inProfile && <MyReviews b={b} onData={onData} />}
      {/* 不在新人期的人:各业务的级别(成长档案的「关卡」里也留着 —— 没有关卡的人在这一块看到的就是它) */}
      {b.myLevels && !v?.novice && <MyLevels levels={b.myLevels} />}
      {/* REQ-095:我的管理行为评分和评语、已经加了的补训(只读;都没有就不显示) */}
      {!inProfile && <MyFix b={b} />}
      {/* REQ-087:带教人 / PD / BD 只给我加的额外培训内容(没有就不显示;不影响过关) */}
      <MyExtras b={b} onData={onData} />
      {v ? (
        <>
          <PersonHeader v={v} />
          {(() => {
            const late = v.stages.filter((s) => s.overdueDays > 0);
            return late.length > 0 && (
              <div className="panel" style={{ padding: '10px 16px', background: '#fdecea', color: '#98342b', fontSize: 12.5 }} data-testid="my-overdue">
                ⏰ {t('超过建议时间(只提醒,不会判不通过):', 'Past the suggested date (a reminder only, nothing fails): ')}
                {late.map((s) => `${stageLabel(s, lang)} ${t(`超 ${s.overdueDays} 天`, `${s.overdueDays}d late`)}`).join(' · ')}
              </div>
            );
          })()}
          {v.novice
            ? <NoviceBoard v={v} b={b} sel={cur?.key || null} onSel={setSel} onData={onData} detail={cur ? <StageDetail v={v} s={cur} b={b} onData={onData} /> : null} mods={myMods} />
            : <>
                <StageGrid v={v} sel={cur?.key || null} onSel={setSel} />
                {cur && <StageDetail v={v} s={cur} b={b} onData={onData} />}
              </>}
        </>
      ) : (
        <div className="panel" style={{ padding: 26, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }} data-testid="no-novice">
          {t('你现在不在新人期,也没有加开的业务路径。PD / BD 开始新人期、或带教人开下一级路径后,这里会出现你的关卡。', 'You are not in the induction and have no extra service tracks. Your stages appear here once PD / BD start your induction or your mentor opens a track.')}
        </div>
      )}
      {/* REQ-091:不在新人期的人 —— 开给我的管理模块放在这里(新人期的人在上面原来「必修模块」的位置) */}
      {!v?.novice && myMods}
      <MyCourses b={b} />
      <div className="panel clip">
        <div className="panel-head"><span className="panel-title">{t('其他培训', 'Other training')}</span><span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('以前的培训路径,功能不变', 'Earlier training paths, unchanged')}</span></div>
        <div style={{ padding: 14 }}>{legacy}</div>
      </div>
    </div>
  );
}
