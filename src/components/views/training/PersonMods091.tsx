'use client';

/* ===== REQ-091 · 一个人的管理模块 =====
   放在原来「必修模块」的位置:
   - 学员(我的培训):自己要修的模块和状态(还没开始 / 等带教人检查 / 没过 / 已过关);可以点「做完了,请检查」;
   - 带教人 / PD / BD(待我评估,选中一个人以后):做过关检查(必须写一句依据)、给实操任务打分(M3 / M5 / M7,就是原来的必修模块)、开模块。
   M0、M3、M5、M7 在新人期的人都要修(出关考核的前提);别的模块要带教人或 PD / BD「开」。管理模块过没过不卡任何业务关卡。
   (出关考核前提那一条的「算满足 / 按实际算」在 Waive091.tsx。) */
import { monthLabel } from '@/lib/teamTrain';
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import type { MMod, ModState, ModView } from '@/lib/mods091';
import type { ExitView } from '@/lib/train068';
import { fmtDay, type Bundle } from './shared';
import { Brief, RubricXForm, ScoreX } from './Exit068';
import { DocPeek } from './DocPeek';

const GREEN = '#0f6a48', RED = '#98342b', AMBER = '#a8690b', GREY = '#8A8478';
type Run = (b: Record<string, unknown>) => Promise<boolean>;
type T = (zh: string, en: string) => string;

export const modStateText = (s: ModState, t: T): [string, string, string] => ({
  todo: [t('还没开始', 'Not started'), GREY, '#f1efea'],
  waiting: [t('等带教人检查', 'Waiting for the mentor'), AMBER, '#fbf0dc'],
  failed: [t('没过', 'Not passed'), RED, '#fdecea'],
  passed: [t('已过关', 'Passed'), GREEN, '#e6f2ec'],
} as Record<ModState, [string, string, string]>)[s];

/* 实操任务早就通过了(升级前的记录)、过关检查还没做:写「还差过关检查」比「还没开始」清楚 */
export const modLabel = (m: { state: ModState; taskState: string }, t: T): [string, string, string] => {
  const [txt, color, bg] = modStateText(m.state, t);
  return [m.state === 'todo' && m.taskState === 'passed' ? t('还差过关检查', 'Check still needed') : txt, color, bg];
};

/* 依据里的链接点得开(只认 http / https) */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s，。；、)）]+)/g);
  return <>{parts.map((p, i) => (/^https?:\/\//.test(p) ? <a key={i} href={p} target="_blank" rel="noreferrer" style={{ color: 'var(--navy700, #2c5aa0)', wordBreak: 'break-all' }}>{p}</a> : <React.Fragment key={i}>{p}</React.Fragment>))}</>;
}

export function CheckForm({ onSubmit, onCancel }: { onSubmit: (result: 'pass' | 'fail', basis: string) => Promise<boolean>; onCancel: () => void }) {
  const { t } = useLang();
  const [result, setResult] = useState<'pass' | 'fail' | ''>('');
  const [basis, setBasis] = useState('');
  const ok = !!result && basis.trim().length >= 2;
  return (
    <div style={{ marginTop: 8, padding: '10px 12px', background: '#fbf3e6', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="mod-check-form">
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }}>
        <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="radio" name="mod-check" checked={result === 'pass'} data-testid="mod-check-pass" onChange={() => setResult('pass')} />{t('过关', 'Passed')}</label>
        <label style={{ display: 'flex', gap: 5, alignItems: 'center' }}><input type="radio" name="mod-check" checked={result === 'fail'} data-testid="mod-check-fail" onChange={() => setResult('fail')} />{t('没过', 'Not passed')}</label>
      </div>
      <textarea className="in" style={{ minHeight: 56, fontSize: 12.5, fontFamily: 'inherit' }} value={basis} data-testid="mod-check-basis" onChange={(e) => setBasis(e.target.value)}
        placeholder={t('依据(必填):对照过关标准看了什么,可以贴链接', 'Evidence (required): what you checked against the pass standard — a link is fine')} />
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn-navy sm" disabled={!ok} style={ok ? undefined : { opacity: 0.45, cursor: 'not-allowed' }} data-testid="mod-check-submit" title={ok ? '' : t('先选结果、写依据', 'Choose a result and write the evidence first')}
          onClick={async () => { if (result && await onSubmit(result, basis.trim())) onCancel(); }}>{t('提交', 'Submit')}</button>
        <button className="btn-line sm" onClick={onCancel}>{t('取消', 'Cancel')}</button>
        {!ok && <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="mod-check-hint">{t('不写依据不能提交', 'It cannot be submitted without evidence')}</span>}
      </div>
    </div>
  );
}

/* eng = 工程师线上的人(REQ-108):模块是 PD 勾选开给所有工程师的、或者单独开给他的;PM 的「出关考核前提」那一套不适用 */
export function PersonMods({ user, mods, tasks, b, mentor, run, title, eng }: {
  user: string; mods: ModView[]; tasks: ExitView['modules']; b: Bundle; mentor?: boolean; run: Run; title?: string; eng?: boolean;
}) {
  const { lang, t } = useLang();
  const [checking, setChecking] = useState<string | null>(null);
  const [scoring, setScoring] = useState<string | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const [pick, setPick] = useState('');
  const [peek, setPeek] = useState<string | null>(null);
  const on = mods.filter((m) => m.on);
  /* 能再开的:没停用、这个人还没有的。学员自己看的时候 mods 只有他有的那几个,这个下拉不会出现 */
  const canOpen = mentor ? mods.filter((m) => !m.on && !m.off) : [];
  if (!on.length && !canOpen.length) return null;
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const defOf = (id: string): MMod | undefined => b.config.mods.find((d) => d.id === id);
  return (
    <div className="panel clip" data-testid="person-mods" data-user={user}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{title || t('管理模块', 'Management modules')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>
          {eng
            ? t('每个模块做出一样东西,带教人或 PD / BD 对照「过关标准」做过关检查(要写依据);带实操任务的(M3、M5、M7)还要评分通过 —— 和 PM 做的时候一样。这些模块不挡工程师自己的关卡和转正。',
              'Each module produces one deliverable; the mentor or PD / BD checks it against the pass standard (with evidence). Modules with a practical task (M3, M5, M7) also need a passing score — the same as for PMs. These modules never block the engineer’s own stages or confirmation.')
            : t('每个模块做出一样东西,带教人或 PD / BD 对照「过关标准」做过关检查(要写依据);带实操任务的(M3、M5、M7)还要评分通过。M0、M3、M5、M7 是出关考核的前提,别的模块不卡任何关卡。',
              'Each module produces one deliverable; the mentor or PD / BD checks it against the pass standard (with evidence). Modules with a practical task (M3, M5, M7) also need a passing score. M0, M3, M5 and M7 are exit-assessment prerequisites; the other modules gate nothing.')}
        </span>
      </div>
      {!on.length && <div style={{ padding: '12px 18px', fontSize: 12.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }} data-testid="person-mods-empty">{t('还没有给这个人开管理模块。', 'No management module has been opened for this person yet.')}</div>}
      {on.map((m) => {
        const def = defOf(m.id);
        const [txt, color, bg] = modLabel(m, t);
        /* 不在新人期、也没人给他开:只是升级前的实操任务记录,不要求补做 */
        const legacy = !m.required && !m.opened && !m.history.length && !m.picked;
        const task = m.task ? tasks.find((x) => x.id === m.task) : undefined;
        const tdef = m.task ? b.config.modules.find((x) => x.id === m.task) : undefined;
        const key = tdef ? L(tdef.keyZh, tdef.keyEn) : '';
        const canAsk = !mentor && m.check !== 'pass' && m.check !== 'ask';
        const fresh = !m.required && !!m.opened && !m.history.length && (!m.task || m.taskState === 'todo');
        return (
          <div key={m.id} data-testid="mod-row" data-id={m.id} data-state={m.state} data-check={m.check} data-task={m.taskState} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge tnum" style={{ background: 'var(--navy900)', color: '#fff', fontWeight: 700 }}>{m.id}</span>
              <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{L(m.zh, m.en)}</b>
              {m.core && !eng && <span className="badge" style={{ background: '#e6eef8', color: '#2F6FB0' }} data-testid="mod-core">{t('出关考核前提', 'Exit prerequisite')}</span>}
              {m.off && <span className="badge" style={{ background: '#f1efea', color: GREY }}>{t('已停用', 'Switched off')}</span>}
              <div style={{ flex: 1 }} />
              <span className="badge" data-testid="mod-state" style={{ background: bg, color, fontWeight: 700 }}>{m.state === 'passed' ? '✓ ' : ''}{txt}</span>
            </div>
            {def && (
              <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 5, lineHeight: 1.7 }}>
                <div><b style={{ color: 'var(--text)' }}>{t('产出', 'Deliverable')}</b> {L(def.outZh, def.outEn)}　<b style={{ color: 'var(--text)' }}>{t('过关标准', 'Pass standard')}</b> <span data-testid="mod-pass-std">{L(def.passZh, def.passEn)}</span></div>
                {def.docs.length > 0 && (
                  <div>{t('教材', 'Reading')}: {def.docs.map((id, i) => (
                    <React.Fragment key={id}>{i > 0 && ' · '}<button style={{ background: 'none', border: 0, padding: 0, color: 'var(--navy700, #2c5aa0)', cursor: 'pointer', fontSize: 12 }} data-testid="mod-doc" onClick={() => setPeek(id)}>📄 {b.modDocs[id] || id}</button></React.Fragment>
                  ))}</div>
                )}
              </div>
            )}
            {legacy && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }} data-testid="mod-legacy">{t('这是升级前的实操任务记录(原来的必修模块)。不在新人期,不要求补做过关检查。', 'This is a practical-task record from before the upgrade (a former compulsory module). Past the induction, no check is required.')}</div>}
            {m.picked && !m.opened && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }} data-testid="mod-picked">{t('PD / BD 在勾选表里开给每个工程师的。', 'Opened for every engineer by PD / BD in the pick table.')}</div>}
            {m.opened && !m.required && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }} data-testid="mod-opened">{t(`${m.opened.by} 在 ${fmtDay(m.opened.at)} 开的`, `Opened by ${m.opened.by} on ${fmtDay(m.opened.at)}`)}</div>}

            {/* 两样:过关检查、实操任务 */}
            <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 12.5 }}>
              <span data-testid="mod-check-state" style={{ fontWeight: 600, color: m.check === 'pass' ? GREEN : m.check === 'fail' ? RED : m.check === 'ask' ? AMBER : 'var(--text2)' }}>
                {t('过关检查', 'Check')}: {m.check === 'pass' ? t('✓ 过关', '✓ passed') : m.check === 'fail' ? t('✗ 没过,可以再来', '✗ not passed — try again') : m.check === 'ask' ? t('已提交,等检查', 'submitted, waiting') : t('还没做', 'not done')}
              </span>
              {m.task && (
                <span data-testid="mod-task-state" style={{ fontWeight: 600, color: m.taskState === 'passed' ? GREEN : m.taskState === 'failed' ? RED : 'var(--text2)' }}>
                  {t('实操任务', 'Practical task')}{tdef ? `「${L(tdef.zh, tdef.en)}」` : ''}: {m.taskState === 'passed' ? t('✓ 评分通过', '✓ score passed') : m.taskState === 'failed' ? t('✗ 没通过,可以再来', '✗ not passed — try again') : t('还没评分', 'not scored')}
                </span>
              )}
              <div style={{ flex: 1 }} />
              {mentor && checking !== m.id && <button className="btn-navy sm" data-testid="mod-check-open" onClick={() => { setChecking(m.id); setScoring(null); }}>{m.check === 'pass' ? t('重新检查', 'Check again') : t('过关检查', 'Check')}</button>}
              {mentor && m.task && tdef && m.taskState !== 'passed' && <button className="btn-line sm" data-testid="mod-task-score" onClick={() => { setScoring(scoring === m.id ? null : m.id); setChecking(null); }}>{scoring === m.id ? t('收起', 'Close') : t('实操任务打分', 'Score the task')}</button>}
              {mentor && fresh && <button className="btn-line sm danger" data-testid="mod-close" onClick={() => run({ op: 'modClose', user, mod: m.id })}>{t('取消开模块', 'Withdraw')}</button>}
            </div>
            {canAsk && (
              <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
                <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={note[m.id] || ''} data-testid="mod-ask-note" onChange={(e) => setNote({ ...note, [m.id]: e.target.value })}
                  placeholder={t('备注(选填):做出来的东西放在哪,可以贴链接', 'Note (optional): where the deliverable is — a link is fine')} />
                <button className="btn-navy sm" data-testid="mod-ask" onClick={async () => { if (await run({ op: 'modAsk', mod: m.id, note: note[m.id] || '' })) setNote({ ...note, [m.id]: '' }); }}>{m.check === 'fail' ? t('改好了,再请检查', 'Fixed — check again') : t('做完了,请检查', 'Done — please check')}</button>
              </div>
            )}
            {/* REQ-099:带教人做过关检查时的提示 */}
            {mentor && (() => { const h = b.t99?.[user]?.[m.id]; return h ? (
              <div style={{ fontSize: 12, color: '#2F6FB0', background: '#eef4fb', borderRadius: 6, padding: '5px 9px', marginTop: 6 }} data-testid="mod-team-hint" data-session={h.id}>
                {t(`他参加了 ${monthLabel(h.month, 'zh')}${h.week ? ` W${h.week}` : ''} 的团队培训「${h.content}」。参加培训不等于过关,还是按过关标准检查。`, `They attended the ${monthLabel(h.month, 'en')}${h.week ? ` W${h.week}` : ''} team training “${h.content}”. Attending is not the same as passing — check against the pass standard as usual.`)}
              </div>
            ) : null; })()}
            {checking === m.id && <CheckForm onCancel={() => setChecking(null)} onSubmit={(result, basis) => run({ op: 'modCheck', user, mod: m.id, result, basis })} />}

            {/* 实操任务:原来的必修模块,说明、演练题、评分表、评分要点原样 */}
            {m.task && tdef && (
              <div style={{ marginTop: 8, padding: '8px 12px', background: 'var(--hover-bg)', borderRadius: 8 }} data-testid="mod-task" data-id={tdef.id}>
                <div style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="mod-task-desc"><b style={{ color: 'var(--text)' }}>{t('实操任务', 'Practical task')} · {L(tdef.zh, tdef.en)}</b>　{L(tdef.descZh, tdef.descEn)}</div>
                <Brief zh={tdef.briefZh} en={tdef.briefEn} label={t('看演练题(带教人当场发给学员)', 'Show the exercise (handed to the learner at the session)')} testid="module-brief" />
                {mentor && b.me.keys && key.trim() && <Brief zh={tdef.keyZh} en={tdef.keyEn} label={t('答案与评分要点(只给带教人 / 评审)', 'Answer key (mentors / assessors only)')} testid="module-key" />}
                {scoring === m.id && <RubricXForm rubric={tdef.rubric} rule="min" pass={b.config.pass} onSubmit={async (scores, comment) => { if (await run({ op: 'moduleScore', user, module: tdef.id, scores, comment })) setScoring(null); }} />}
                {(task?.history || []).map((a) => <ScoreX key={a.id} a={a} rubric={tdef.rubric} min={b.config.pass.min} />)}
              </div>
            )}

            {/* 过关检查的每一次记录 */}
            {m.history.length > 0 && (
              <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }} data-testid="mod-history">
                {m.history.slice().reverse().map((h) => (
                  <div key={h.id} data-testid="mod-history-row" data-result={h.result} style={{ fontSize: 12, color: 'var(--text2)', lineHeight: 1.6 }}>
                    <span style={{ fontWeight: 700, color: h.result === 'pass' ? GREEN : h.result === 'fail' ? RED : AMBER }}>{h.result === 'pass' ? t('过关', 'Passed') : h.result === 'fail' ? t('没过', 'Not passed') : t('提交检查', 'Submitted')}</span>
                    {' · '}{h.by} · {fmtDay(h.at)}{h.basis ? <> · <span style={{ color: 'var(--text)' }}><Linked text={h.basis} /></span></> : null}
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      {canOpen.length > 0 && (
        <div style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid="mod-open-row">
          <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('给这个人开一个管理模块:', 'Open a management module for this person: ')}</span>
          <select className="in sm" value={pick} data-testid="mod-open-pick" onChange={(e) => setPick(e.target.value)}>
            <option value="">{t('— 选模块 —', '— module —')}</option>
            {canOpen.map((m) => <option key={m.id} value={m.id}>{m.id} · {L(m.zh, m.en)}</option>)}
          </select>
          <button className="btn-line sm" disabled={!pick} data-testid="mod-open" onClick={async () => { if (await run({ op: 'modOpen', user, mod: pick })) setPick(''); }}>＋ {t('开模块', 'Open module')}</button>
        </div>
      )}
      {peek && <DocPeek id={peek} onClose={() => setPeek(null)} />}
    </div>
  );
}
