'use client';

/* ===== REQ-065 · 规则设置 ·「修改记录」=====
   PD / BD(含 FW)在这里定:每轮意见截止时间的默认值和可选值、意见来源(默认 5 个)、重点标注的选项。
   改了只影响以后新建的轮(每一轮新建时把来源存在自己身上)。
   轮次规则(第几轮 E5、第几轮起收费、几小时内报价)在「KPI 规则」里,不在这里(REQ-063,不变)。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { DEFAULT_ROUND_RULES, type RoundRules } from '@/lib/revRounds';
import type { RevSource } from '@/lib/revisions';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const uid = () => `x${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function RoundRulesTab() {
  const { me, roundRules, refreshRoundRules, setToast, kpiRules } = useStore();
  const { t } = useLang();
  const isAdmin = me.role === 'director' || me.role === 'bd';
  const [draft, setDraft] = useState<RoundRules>(() => clone(roundRules));
  const base = useMemo(() => JSON.stringify(roundRules), [roundRules]);
  const [seen, setSeen] = useState(base);
  const dirty = JSON.stringify(draft) !== seen;
  useEffect(() => { if (base !== seen) { if (!dirty) setDraft(clone(roundRules)); setSeen(base); } }, [base]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [newTime, setNewTime] = useState('');

  async function save() {
    setBusy(true);
    const r = await fetch('/api/round-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: draft }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${j.error || t('保存失败', 'Save failed')}`); return; }
    setDraft(clone(j.rules as RoundRules)); setSeen(JSON.stringify(j.rules));
    await refreshRoundRules();
    setToast(t('修改记录的规则已保存，以后新建的轮按新规则', 'Revision rules saved — rounds started from now on use them'));
  }
  const list = (key: 'sources' | 'keyFlags', title: string, hint: string, addLabel: string, ph: [string, string]) => (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid={`rr-${key}`}>
      <div className="panel-title" style={{ fontSize: 14 }}>{title}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>{hint}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {draft[key].map((x: RevSource, i: number) => (
          <div key={x.id} style={{ display: 'grid', gridTemplateColumns: '24px 1fr 1fr 34px', gap: 8, alignItems: 'center' }} data-testid="rr-item">
            <span style={{ fontSize: 12, color: 'var(--text2)', textAlign: 'right' }}>{i + 1}</span>
            <input className="in sm" disabled={!isAdmin} placeholder={ph[0]} data-testid="rr-zh" value={x.zh} onChange={(e) => setDraft({ ...draft, [key]: draft[key].map((y, k) => (k === i ? { ...y, zh: e.target.value } : y)) })} />
            <input className="in sm" disabled={!isAdmin} placeholder={ph[1]} data-testid="rr-en" value={x.en} onChange={(e) => setDraft({ ...draft, [key]: draft[key].map((y, k) => (k === i ? { ...y, en: e.target.value } : y)) })} />
            {isAdmin && <button className="btn-line sm danger" style={{ padding: 0, width: 34, justifyContent: 'center' }} data-testid="rr-del" onClick={() => setDraft({ ...draft, [key]: draft[key].filter((_, k) => k !== i) })}>×</button>}
          </div>
        ))}
      </div>
      {isAdmin && <button className="btn-line sm" style={{ marginTop: 10 }} data-testid={`rr-add-${key}`} onClick={() => setDraft({ ...draft, [key]: [...draft[key], { id: uid(), zh: '', en: '' }] })}>＋ {addLabel}</button>}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="round-rules">
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="panel-title" style={{ fontSize: 15 }}>{t('修改记录', 'Revisions')}</span>
          {dirty && <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('有改动没保存', 'Unsaved changes')}</span>}
          <div style={{ flex: 1 }} />
          {isAdmin && (
            <>
              <button className="btn-line sm" data-testid="rr-reset" onClick={() => setDraft(clone(DEFAULT_ROUND_RULES))}>{t('载入出厂默认', 'Load defaults')}</button>
              <button className="btn-line sm" disabled={!dirty} onClick={() => setDraft(clone(roundRules))}>{t('放弃改动', 'Discard')}</button>
              <button className="btn-navy sm" data-testid="rr-save" disabled={!dirty || busy} onClick={save}>{busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}</button>
            </>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 8, lineHeight: 1.7 }}>
          {t('一轮修改记一条：各方意见按来源分段，每轮一个意见截止时间，大改动加重点标注。这里定截止时间、来源和重点标注的选项；改了只影响以后新建的轮。',
             'One record per round: comments by source, one comment cut-off per round, major changes flagged. Cut-off times, sources and major-change options are set here; changes affect rounds started from now on.')}
          <br />
          {t(`收费轮次不在这里改：第 ${kpiRules.rev.e5Round} 轮发 E5、第 ${kpiRules.rev.chargeFrom} 轮起收费、Sales ${kpiRules.rev.quoteHours} 小时内出 revised quotation（在「KPI 规则」最下面）。`,
             `Charging rounds are not set here: E5 at round ${kpiRules.rev.e5Round}, chargeable from round ${kpiRules.rev.chargeFrom}, Sales quotes within ${kpiRules.rev.quoteHours} h (at the bottom of “KPI rules”).`)}
          {!isAdmin && <><br /><b>{t('只有总监 / BD 能改这里，你现在是只读。', 'Read-only — only the director / BD can change these rules.')}</b></>}
        </div>
      </div>

      <div className="panel" style={{ padding: '14px 18px' }} data-testid="rr-times">
        <div className="panel-title" style={{ fontSize: 14, marginBottom: 10 }}>{t('每轮意见截止时间', 'Comment cut-off time per round')}</div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 13 }}>
          <span style={{ color: 'var(--text2)', fontSize: 12 }}>{t('可选的时间', 'Choices')}</span>
          {draft.dueTimes.map((x) => (
            <span key={x} className="badge" data-testid="rr-time" style={{ background: 'var(--hover-bg)', color: 'var(--text)', padding: '4px 8px' }}>
              {x}{isAdmin && draft.dueTimes.length > 1 && <button style={{ marginLeft: 6, color: 'var(--danger)' }} data-testid="rr-time-del" onClick={() => { const dueTimes = draft.dueTimes.filter((y) => y !== x); setDraft({ ...draft, dueTimes, dueTime: dueTimes.includes(draft.dueTime) ? draft.dueTime : dueTimes[0] }); }}>×</button>}
            </span>
          ))}
          {isAdmin && (
            <>
              <input className="in sm" type="time" style={{ width: 110 }} value={newTime} data-testid="rr-time-new" onChange={(e) => setNewTime(e.target.value)} />
              <button className="btn-line sm" disabled={!HHMM.test(newTime) || draft.dueTimes.includes(newTime)} data-testid="rr-time-add"
                onClick={() => { setDraft({ ...draft, dueTimes: [...draft.dueTimes, newTime].sort() }); setNewTime(''); }}>＋ {t('加一个时间', 'Add a time')}</button>
            </>
          )}
          <span style={{ color: 'var(--text2)', fontSize: 12, marginLeft: 10 }}>{t('默认', 'Default')}</span>
          <select className="in sm" style={{ width: 'auto' }} disabled={!isAdmin} value={draft.dueTime} data-testid="rr-time-default" onChange={(e) => setDraft({ ...draft, dueTime: e.target.value })}>
            {draft.dueTimes.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </div>
      </div>

      {list('sources', t('意见来源', 'Comment sources'), t('每一轮默认要收这些来源的意见；PM 可以在项目里再加（如灯光顾问）。', 'Each round expects comments from these sources by default; the PM can add more inside a project (e.g. lighting consultant).'), t('加一个来源', 'Add a source'), ['中文，如：开发商', 'English, e.g. Developer'])}
      {list('keyFlags', t('重点标注的选项', 'Major-change options'), t('大改动时 PM 从这里选，也可以手写。带重点标注的一轮会标红，并出现在总览「风险与受阻」。', 'The PM picks one of these for a major change, or types their own. A flagged round is marked red and shows under Risks & blockers on the overview.'), t('加一个选项', 'Add an option'), ['中文，如：立面设计大规模修改', 'English, e.g. Facade redesigned'])}
    </div>
  );
}
