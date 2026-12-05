'use client';

/* ===== REQ-077 · 制作方(深圳 / 第三方)—— 界面 =====
   · MakerChip:Job Record 软件组标题、硬件登记表卡标题旁的「深圳」/「第三方 · 公司名」,能改的人旁边有「改制作方」;
   · MakerModal:选深圳 / 第三方 + 公司名(选填),下面一行写改成第三方会怎样;
   · MakerRulesTab:规则设置 ·「制作方默认」(只有 PD / BD)。
   谁能改和后端 setMaker 用同一个判断(lib/maker077.ts 的 canSetMaker)。 */
import React, { useEffect, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { SVC, svcName } from '@/lib/templates';
import { pkgSuffix } from '@/lib/project';
import { FACTORY_MAKER, MAKER_NAME_MAX, canSetMaker, makerOf, makerText, type Maker, type MakerRules } from '@/lib/maker077';
import type { Project } from '@/lib/types';

const VIOLET = { background: '#f0ebf7', color: '#6b4e9e' };
const GRAY = { background: '#efece6', color: '#6b6558' };

export function MakerChip({ p, pkgIdx, suffix }: { p: Project; pkgIdx: number; suffix?: boolean }) {
  const { me } = useStore();
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const pk = p.packages[pkgIdx];
  if (!pk) return null;
  const m = makerOf(pk);
  const can = canSetMaker(me, p);
  const sfx = suffix ? pkgSuffix(p, pkgIdx) : '';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 400 }}>
      <span className="badge" data-testid={`maker-chip-${pkgIdx}`} data-maker={m} title={t('制作方', 'Made by')}
        style={{ ...(m === 'third' ? VIOLET : GRAY), fontWeight: 600, fontSize: 11.5 }}>
        {sfx ? `${sfx} ` : ''}{makerText(pk, lang)}
      </span>
      {can && (
        <button className="btn-line sm" style={{ padding: '1px 8px', fontSize: 11.5, whiteSpace: 'nowrap' }} data-testid={`maker-edit-${pkgIdx}`}
          onClick={(e) => { e.stopPropagation(); setOpen(true); }}>{t('改制作方', 'Change maker')}</button>
      )}
      {open && <MakerModal p={p} pkgIdx={pkgIdx} onClose={() => setOpen(false)} />}
    </span>
  );
}

export function MakerModal({ p, pkgIdx, onClose }: { p: Project; pkgIdx: number; onClose: () => void }) {
  const { dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const pk = p.packages[pkgIdx];
  const [m, setM] = useState<Maker>(makerOf(pk));
  const [name, setName] = useState(pk.makerName || '');
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const ok = await dispatch(p.id, { type: 'setMaker', pkg: pkgIdx, maker: m, name: m === 'third' ? name.trim() : '' });
    setBusy(false);
    if (ok) { setToast(t('已保存制作方', 'Maker saved')); onClose(); }
  }
  return (
    <div className="overlay" data-testid="maker-modal" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
        <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>{t(`「${svcName(pk.svc, lang)}${pkgSuffix(p, pkgIdx) ? ' ' + pkgSuffix(p, pkgIdx) : ''}」由谁做`, `Who makes “${svcName(pk.svc, lang)}${pkgSuffix(p, pkgIdx) ? ' ' + pkgSuffix(p, pkgIdx) : ''}”`)}</h2>
        <div style={{ display: 'flex', gap: 18, marginBottom: 12, fontSize: 13.5 }}>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}><input type="radio" name="maker" data-testid="maker-sz" checked={m === 'sz'} onChange={() => setM('sz')} />{t('深圳', 'Shenzhen')}</label>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}><input type="radio" name="maker" data-testid="maker-third" checked={m === 'third'} onChange={() => setM('third')} />{t('第三方', 'Third party')}</label>
        </div>
        {m === 'third' && (
          <input className="in" style={{ width: '100%', marginBottom: 8 }} value={name} maxLength={MAKER_NAME_MAX} data-testid="maker-name"
            placeholder={t('第三方公司名（选填）', 'Third-party company (optional)')} onChange={(e) => setName(e.target.value)} />
        )}
        <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 14, lineHeight: 1.6 }}>
          {t('改成第三方：交接会议不需要 M2（M1 照开，LED / 投影、中控的现场会照开）；这个业务不算进深圳的数（内部查出错误数、制作一次通过率）；项目全部是第三方时不需要深圳组长评分。修改轮数、收费、积分、PM 的其他 KPI 不变。',
            'Third party: no M2 handover meeting (M1 and the LED / projection / show-control site meeting still apply); this service no longer counts towards the Shenzhen numbers (internal errors, first-pass rate); a project that is all third party needs no Shenzhen team-lead scores. Revision rounds, fees, points and the PM’s other KPIs are unchanged.')}
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
          <button className="btn-line" onClick={onClose} disabled={busy}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" data-testid="maker-save" onClick={save} disabled={busy}>{t('保存', 'Save')}</button>
        </div>
      </div>
    </div>
  );
}

/* ---------- 规则设置 · 制作方默认(只有 PD / BD)---------- */
export function MakerRulesTab() {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [saved, setSaved] = useState<MakerRules | null>(null);
  const [v, setV] = useState<MakerRules>(FACTORY_MAKER);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch('/api/maker-rules').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.rules) { setSaved(j.rules); setV(j.rules); } }).catch(() => {});
  }, []);
  const dirty = !!saved && JSON.stringify(saved) !== JSON.stringify(v);
  async function save() {
    setBusy(true);
    const r = await fetch('/api/maker-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: v }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r || !r.ok) { setToast(`⚠ ${j.error || t('保存失败', 'Save failed')}`); return; }
    setSaved(j.rules); setV(j.rules); setToast(t('已保存，以后新加的业务按这张表', 'Saved — services added from now on use this table'));
  }
  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="maker-rules">
      <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--navy900)' }}>{t('制作方默认', 'Maker defaults')}</div>
      <div style={{ fontSize: 12, color: 'var(--text2)', margin: '4px 0 12px', lineHeight: 1.6 }}>
        {t('每个业务新建时默认是深圳做还是第三方做。只影响以后新加的业务，已有项目的业务不跟着变；项目里 PD / BD、负责 PM、后备 PM、Sales 可以逐个改。',
          'Whether each service defaults to Shenzhen or a third party when it is added. Only affects services added from now on — existing ones keep theirs; PD / BD, the lead or backup PM and Sales can change them one by one in the project.')}
      </div>
      <table style={{ borderCollapse: 'collapse', fontSize: 13, minWidth: 360 }}>
        <thead><tr><th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 11.5, color: 'var(--text2)' }}>{t('业务', 'Service')}</th><th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 11.5, color: 'var(--text2)' }}>{t('默认制作方', 'Default maker')}</th></tr></thead>
        <tbody>
          {Object.keys(SVC).map((k) => (
            <tr key={k} style={{ borderTop: '1px solid var(--row-line)' }}>
              <td style={{ padding: '5px 10px' }}>{lang === 'zh' ? SVC[k].label : SVC[k].en}</td>
              <td style={{ padding: '5px 10px' }}>
                <select className="in sm" value={v[k] || FACTORY_MAKER[k]} data-testid={`maker-rule-${k}`} onChange={(e) => setV({ ...v, [k]: e.target.value as Maker })}>
                  <option value="sz">{t('深圳', 'Shenzhen')}</option>
                  <option value="third">{t('第三方', 'Third party')}</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn-navy" data-testid="maker-rules-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => setV(FACTORY_MAKER)} data-testid="maker-rules-factory">{t('载入出厂默认', 'Load defaults')}</button>
      </div>
    </div>
  );
}
