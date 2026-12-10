'use client';

/* ===== REQ-067 · 规则设置 ·「项目成员」=====
   PD / BD(含 FW)定:「复杂」的参考定义(显示在复杂度旁边,系统不自动算)、每人同时最多带几个复杂项目(按职位级别,默认都是 1)。
   超过上限是黄色提示:PD / BD 指派时写原因可以破例(JM 1130:看 PM 资质和公司项目情况再定)。 */
import React, { useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { DEFAULT_TEAM_RULES, LEVEL_KEYS, levelKeyName, type TeamRules } from '@/lib/team067';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export default function TeamRulesTab() {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [saved, setSaved] = useState<TeamRules | null>(null);
  const [draft, setDraft] = useState<TeamRules | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch('/api/team-rules').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.rules) { setSaved(j.rules); setDraft(clone(j.rules)); } }).catch(() => {});
  }, []);
  if (!draft || !saved) return <div className="panel" style={{ padding: 16, fontSize: 13, color: 'var(--text2)' }}>{t('读取中…', 'Loading…')}</div>;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  async function save() {
    setBusy(true);
    const r = await fetch('/api/team-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: draft }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${j.error || t('保存失败', 'Save failed')}`); return; }
    setSaved(j.rules); setDraft(clone(j.rules));
    setToast(t('项目成员的规则已保存', 'Project-team rules saved'));
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="team-rules">
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('「复杂」的参考定义', 'What counts as “complex”')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>{t('显示在复杂度旁边，给 PD / BD 判断用；系统不自动算。', 'Shown next to the complexity choice to help PD / BD decide; nothing is calculated automatically.')}</div>
        <div style={{ display: 'grid', gridTemplateColumns: '60px 1fr', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text2)' }}>中文</span>
          <input className="in sm" value={draft.defZh} maxLength={200} data-testid="tr-def-zh" onChange={(e) => setDraft({ ...draft, defZh: e.target.value })} />
          <span style={{ fontSize: 12, color: 'var(--text2)' }}>English</span>
          <input className="in sm" value={draft.defEn} maxLength={300} data-testid="tr-def-en" onChange={(e) => setDraft({ ...draft, defEn: e.target.value })} />
        </div>
      </div>
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('每人同时最多带几个复杂项目', 'Complex projects one PM can lead at a time')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>{t('按职位级别分别设（新加的职位，例如 Engineer，按「未设级别」这一格算）。到了上限再指派会出黄色提示，PD / BD 写原因可以破例。只算当负责 PM、还没完成 / 开票的项目。', 'Set per position level (positions added later, e.g. Engineer, use the “No level set” box). Assigning past the limit shows a yellow warning; PD / BD can make an exception with a reason. Only projects they lead that are not yet complete / invoiced count.')}</div>
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          {LEVEL_KEYS.map((k) => (
            <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12 }}>
              <span style={{ color: 'var(--text2)' }}>{levelKeyName(k, lang)}</span>
              <input type="number" min={0} max={20} className="in sm" style={{ width: 80 }} data-testid={`tr-max-${k}`} value={draft.maxComplex[k]}
                onChange={(e) => setDraft({ ...draft, maxComplex: { ...draft.maxComplex, [k]: Math.max(0, Math.min(20, Math.round(Number(e.target.value) || 0))) } })} />
            </label>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn-navy" data-testid="tr-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" data-testid="tr-reset" disabled={busy} onClick={() => setDraft(clone(DEFAULT_TEAM_RULES))}>{t('载入出厂默认', 'Load defaults')}</button>
        {dirty && <button className="btn-line" disabled={busy} onClick={() => setDraft(clone(saved))}>{t('撤销修改', 'Discard changes')}</button>}
      </div>
    </div>
  );
}
