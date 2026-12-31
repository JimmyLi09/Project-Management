'use client';

/* ===== REQ-069 · 规则设置 ·「团队培训」=====
   PD / BD(含 FW)定:两块各自的负责人(只有负责人能回复要求、排计划、标已完成、交反馈;REQ-101:下拉里只列 PD / BD 的账号)、深圳的组和人数、
   回复和反馈的期限(JM 1130:期限做成可改)、顶部 4 个数的目标。 */
import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { roleTerm } from '@/lib/terms';
import { BLOCKS, DEFAULT_TP_RULES, METRICS, blockName, type TpRules } from '@/lib/teamTrain';
import { tpAct, type TpBundle } from './TeamTrainView';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const hint: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' };

export default function TeamTrainRulesTab() {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [saved, setSaved] = useState<TpRules | null>(null);
  const [draft, setDraft] = useState<TpRules | null>(null);
  const [users, setUsers] = useState<TpBundle['users']>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch('/api/team-training').then((r) => (r.ok ? r.json() : null)).then((j: TpBundle | null) => { if (j?.rules) { setSaved(j.rules); setDraft(clone(j.rules)); setUsers(j.users); } }).catch(() => {});
  }, []);
  if (!draft || !saved) return <div className="panel" style={{ padding: 16, fontSize: 13, color: 'var(--text2)' }}>{t('读取中…', 'Loading…')}</div>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  async function save() {
    setBusy(true);
    const r = await tpAct({ op: 'rules', rules: draft });
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
    setSaved(r.data.rules); setDraft(clone(r.data.rules));
    setToast(t('团队培训的规则已保存', 'Team-training rules saved'));
  }
  const num = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || lo)));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="tp-rules">
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('每一块的负责人', 'Training owner of each team')}</div>
        <div style={hint}>{t('负责人只能选 PD / BD(含 FW)的账号。只有负责人能回复要求、排计划、标已完成、交每月反馈;不是这一块负责人的 PD / BD 在这一块只能提要求、看进展。还没指定的那一块没有人能做这几步。团队培训规划这一页只有 PD / BD 看得到。', 'The owner must be a PD / BD account. Only the owner can reply to requests, plan sessions, mark them done and submit monthly feedback; a PD / BD who is not this team\'s owner can only raise requests and follow progress. A team with no owner has nobody who can do these. The Team training page is visible to PD / BD only.')}</div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          {BLOCKS.map((b) => (
            <label key={b.key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--text2)' }}>{blockName(b.key, lang)}</span>
              <select className="in sm" style={{ minWidth: 200 }} data-testid={`tpr-owner-${b.key}`} value={draft.owners[b.key]} onChange={(e) => setDraft({ ...draft, owners: { ...draft.owners, [b.key]: e.target.value } })}>
                <option value="">{t('(还没指定)', '(not set)')}</option>
                {!users.some((u) => u.name === draft.owners[b.key]) && draft.owners[b.key] ? <option value={draft.owners[b.key]}>{draft.owners[b.key]}</option> : null}
                {users.map((u) => <option key={u.name} value={u.name}>{u.name} · {roleTerm(u.role, lang)}</option>)}
              </select>
            </label>
          ))}
        </div>
      </div>
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('期限', 'Deadlines')}</div>
        <div style={hint}>{t('超了就出现在总览「风险与受阻」:培训要求未回复 / 培训反馈未交。', 'Past these, it shows under Risks & blockers on the overview: training request not answered / training feedback not submitted.')}</div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ color: 'var(--text2)' }}>{t('负责人几个工作日内回复要求', 'Working days for the owner to reply')}</span>
            <input type="number" min={1} max={30} className="in sm" style={{ width: 90 }} data-testid="tpr-reply" value={draft.replyDays} onChange={(e) => setDraft({ ...draft, replyDays: num(e.target.value, 1, 30) })} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
            <span style={{ color: 'var(--text2)' }}>{t('每月几号前交上个月的反馈', 'Day of the month last month\'s feedback is due')}</span>
            <input type="number" min={1} max={28} className="in sm" style={{ width: 90 }} data-testid="tpr-fbday" value={draft.feedbackDay} onChange={(e) => setDraft({ ...draft, feedbackDay: num(e.target.value, 1, 28) })} />
          </label>
        </div>
      </div>
      {/* REQ-099 */}
      <div className="panel" style={{ padding: '14px 18px' }} data-testid="tpr-auto">
        <div className="panel-title" style={{ fontSize: 14 }}>{t('自动汇总成「要求」(只有新加坡 PM 团队)', 'Automatic summary requests (Singapore PM team only)')}</div>
        <div style={hint}>{t('同一个模块(管理模块或技能模块)在这么多人(或更多)的个人计划 / 待补训里、并且都还没过关时,系统在新加坡这一块自动生成一条要求,带着模块和这几个人;负责人像普通要求一样回复、排进计划。只算定稿的个人计划,草稿不算。', 'When this many people (or more) have the same management or skill module in their personal plan or remedial queue and none has passed it, the system raises a request in the Singapore block with the module and the people; the owner replies or plans it like any other request. Only finalised personal plans count — drafts do not.')}</div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
          <span style={{ color: 'var(--text2)' }}>{t('几个人(出厂 3)', 'Number of people (default 3)')}</span>
          <input type="number" min={2} max={20} className="in sm" style={{ width: 90 }} data-testid="tpr-automin" value={draft.autoMin} onChange={(e) => setDraft({ ...draft, autoMin: num(e.target.value, 2, 20) })} />
        </label>
      </div>
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('顶部的数的目标', 'Targets for the numbers at the top')}</div>
        <div style={hint}>{t('空着 = 还没定目标,页面上显示「PD / BD 还没填」。', 'Blank = no target yet; the page shows “not set by PD / BD yet”.')}</div>
        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
          {BLOCKS.flatMap((b) => METRICS[b.key].map((m) => (
            <label key={m.key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--text2)' }}>{blockName(b.key, lang)} · {lang === 'zh' ? m.zh : m.en} {m.op === '<=' ? '≤' : '≥'}</span>
              <input type="number" min={0} max={1000} step={0.1} className="in sm" style={{ width: 110 }} data-testid={`tpr-target-${m.key}`} value={draft.targets[m.key] ?? ''} placeholder={lang === 'zh' ? m.unitZh : m.unitEn}
                onChange={(e) => setDraft({ ...draft, targets: { ...draft.targets, [m.key]: e.target.value === '' ? null : Math.max(0, Math.min(1000, Math.round(Number(e.target.value) * 10) / 10)) } })} />
            </label>
          )))}
        </div>
      </div>
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('深圳的组', 'Shenzhen groups')}</div>
        <div style={hint}>{t('深圳的进展按组记(深圳同事没有平台账号)。人数只是显示用,0 = 不显示。去掉一个组不会删它已有的培训记录。', 'Shenzhen progress is recorded by group (no accounts for Shenzhen colleagues). The head count is for display only; 0 hides it. Removing a group does not delete its past sessions.')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {draft.groups.map((g, i) => {
            const set = (patch: Partial<TpRules['groups'][number]>) => setDraft({ ...draft, groups: draft.groups.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
            return (
              <div key={g.id || i} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-testid="tpr-group">
                <input className="in sm" style={{ width: 170 }} value={g.zh} maxLength={40} placeholder="中文名" data-testid="tpr-group-zh" onChange={(e) => set({ zh: e.target.value })} />
                <input className="in sm" style={{ width: 210 }} value={g.en} maxLength={60} placeholder="English name" data-testid="tpr-group-en" onChange={(e) => set({ en: e.target.value })} />
                <input type="number" min={0} max={999} className="in sm" style={{ width: 80 }} value={g.size} data-testid="tpr-group-size" onChange={(e) => set({ size: Math.max(0, Math.min(999, Math.round(Number(e.target.value) || 0))) })} />
                <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('人', 'people')}</span>
                <button className="btn-line sm danger" disabled={draft.groups.length <= 1} onClick={() => setDraft({ ...draft, groups: draft.groups.filter((_, k) => k !== i) })}>{t('去掉', 'Remove')}</button>
              </div>
            );
          })}
          <div><button className="btn-line sm" data-testid="tpr-group-add" disabled={draft.groups.length >= 12} onClick={() => setDraft({ ...draft, groups: [...draft.groups, { id: '', zh: '', en: '', size: 0 }] })}>＋ {t('加一个组', 'Add a group')}</button></div>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn-navy" data-testid="tpr-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => setDraft({ ...clone(DEFAULT_TP_RULES), owners: draft.owners })}>{t('载入出厂默认(负责人不变)', 'Load defaults (owners unchanged)')}</button>
        {dirty && <button className="btn-line" disabled={busy} onClick={() => setDraft(clone(saved))}>{t('撤销修改', 'Discard changes')}</button>}
      </div>
    </div>
  );
}
