'use client';

/* ===== REQ-070 · 项目结束评分卡(项目进入「开票 / 收尾」后出现在项目页上)=====
   3 张,每张 3 个问题、5 分钟:
     PM 自评     负责 PM 自己填(2 题打分 + 1 题文字)—— 月度一对一的材料,不计分;
     JM 评分     PD / BD 填 —— 季度评估会的材料;
     深圳组长评分 各组组长没有账号,FW(PD / BD)收齐后按组填,一个项目可以填几个组 —— 进质量分「深圳组长评分」(几个组取平均)。
   PM 只看得到自己的自评;JM 评分、深圳组长评分只有 PD / BD 看得到(接口同样判)。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { inInvoiceStage, workflowStage } from '@/lib/closeout';
import { isFull } from '@/lib/permissions';
import { CARD_DEFS, projectSz, type CardKind } from '@/lib/quality';
import type { Project } from '@/lib/types';
import type { Card } from '@/server/kpi070';
import { Score5, kqPost } from './Kpi070';
import { allThird } from '@/lib/maker077';

interface Data { open: boolean; admin: boolean; owner: boolean; groups: { id: string; zh: string; en: string }[]; cards: Card[]; owners: string[] }
const sub: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)' };
const off = (dis: boolean): React.CSSProperties | undefined => (dis ? { opacity: 0.45, cursor: 'not-allowed' } : undefined);

function CardForm({ kind, pid, grp, card, onSaved, label }: { kind: CardKind; pid: string; grp?: string; card?: Card; onSaved: () => void; label?: string }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const def = CARD_DEFS[kind];
  const [s, setS] = useState<number[]>(card ? [...card.s] : def.q.map(() => 0));
  const [text, setText] = useState(card?.text || '');
  const [busy, setBusy] = useState(false);
  const ok = s.every((x) => x > 0) && (!def.text || !!text.trim());
  const dirty = !card || JSON.stringify(s) !== JSON.stringify(card.s) || text !== card.text;
  return (
    <div data-testid="sc-form" data-kind={kind} data-grp={grp || ''} data-done={card ? '1' : '0'} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {label && <b style={{ fontSize: 12.5 }}>{label}{card ? <span style={{ ...sub, fontWeight: 400 }}> · ✓ {card.by}</span> : null}</b>}
      {def.q.map((q, i) => (
        <div key={i} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12.5, minWidth: 210 }}>{lang === 'zh' ? q.zh : q.en}</span>
          <Score5 value={s[i]} onChange={(n) => setS(s.map((x, k) => (k === i ? n : x)))} testid={`sc-q${i + 1}`} />
        </div>
      ))}
      {def.text && (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5 }}>{lang === 'zh' ? def.text.zh : def.text.en}
          <input className="in sm" value={text} maxLength={2000} data-testid="sc-text" placeholder={t('写一两句', 'A sentence or two')} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button className="btn-navy sm" data-testid="sc-save" disabled={busy || !ok || !dirty} style={off(busy || !ok || !dirty)}
          onClick={async () => { setBusy(true); const r = await kqPost({ op: 'card', project: pid, kind, grp, s, text }); setBusy(false); if (!r.ok) { setToast(`⚠ ${r.error}`); return; } setToast(t('已保存', 'Saved')); onSaved(); }}>{card ? t('改', 'Update') : t('提交', 'Submit')}</button>
        {!ok && <span style={sub}>{def.text ? t('每题都要打分，最后一题要写', 'Score every question and answer the last one') : t('每题都要打分（1 – 5）', 'Score every question (1 – 5)')}</span>}
      </div>
    </div>
  );
}

export default function ScoreCards070({ p }: { p: Project }) {
  const { lang, t } = useLang();
  const { me, since070, setToast } = useStore();
  const [d, setD] = useState<Data | null>(null);
  const [grp, setGrp] = useState('');
  const show = !!since070 && (isFull(me) || (p.owners || []).includes(me.name)) && (inInvoiceStage(p) || workflowStage(p) === 'complete');
  const load = useCallback(async () => {
    const r = await fetch(`/api/kpi-quality/cards?project=${encodeURIComponent(p.id)}`).catch(() => null);
    if (r?.ok) setD((await r.json()) as Data);
  }, [p.id]);
  useEffect(() => { if (show) load(); }, [show, load]);
  if (!show || !d || !d.open) return null;
  const mine = d.cards.find((c) => c.kind === 'pm' && c.grp === me.name);
  const jm = d.cards.find((c) => c.kind === 'jm');
  const sz = d.cards.filter((c) => c.kind === 'sz');
  const avg = projectSz(sz.map((c) => ({ project: c.project, grp: c.grp, s: c.s, at: c.at })));
  const gname = (id: string) => { const g = d.groups.find((x) => x.id === id); return g ? (lang === 'zh' ? g.zh : g.en) : id; };
  const left = d.groups.filter((g) => !sz.some((c) => c.grp === g.id));
  const box: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 10, padding: '12px 14px' };
  /* REQ-077:全部业务都是第三方做的项目不需要深圳组长评分(不显示这一块、不催、不计分) */
  const noSz = allThird(p);
  const todo = (d.owner && !mine ? 1 : 0) + (d.admin && !jm ? 1 : 0) + (d.admin && !sz.length && !noSz ? 1 : 0);
  return (
    <div className="panel clip" data-testid="scorecards" data-todo={todo} style={{ marginBottom: 20, borderColor: todo ? '#f0d9a8' : 'var(--border)' }}>
      <div className="panel-head" style={{ justifyContent: 'flex-start', gap: 10, flexWrap: 'wrap', background: todo ? '#fbf3e6' : undefined }}>
        <span className="panel-title">{t('项目结束评分卡', 'Project-end scorecards')}</span>
        <span style={sub}>{t('项目进入「开票 / 收尾」后填，每张 5 分钟', 'Filled in once the project reaches invoicing / close-out — 5 minutes each')}</span>
        {todo > 0 && <span className="badge" data-testid="sc-todo" style={{ background: 'var(--bronze)', color: '#fff' }}>{t(`还有 ${todo} 张要填`, `${todo} still to fill in`)}</span>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 12, padding: 14 }}>
        {/* PM 自评 */}
        <div style={box} data-testid="sc-pm">
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }}>{t('PM 自评', 'PM self-review')}</div>
          <div style={{ ...sub, marginBottom: 8 }}>{t('月度一对一的材料，不计分', 'Material for the monthly one-to-one; not scored')}</div>
          {d.owner ? <CardForm key={mine?.updatedAt || mine?.at || 0} kind="pm" pid={p.id} card={mine} onSaved={load} />
            : d.owners.length === 0 ? <div style={sub}>{t('这个项目没有负责 PM', 'This project has no lead PM')}</div>
            : d.owners.map((o) => { const c = d.cards.find((x) => x.kind === 'pm' && x.grp === o); return (
              <div key={o} style={{ fontSize: 12.5, marginBottom: 6 }} data-testid="sc-pm-view" data-done={c ? '1' : '0'}><b>{o}</b>{c ? <>
                <div style={sub}>{CARD_DEFS.pm.q.map((q, i) => `${lang === 'zh' ? q.zh : q.en} ${c.s[i]}`).join(' · ')}</div><div>{c.text}</div></> : <span style={sub}> · {t('还没填', 'not filled in yet')}</span>}</div>
            ); })}
        </div>
        {/* JM 评分、深圳组长评分:只有 PD / BD */}
        {d.admin && (
          <div style={box} data-testid="sc-jm">
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }}>{t('JM 评分', 'JM review')}</div>
            <div style={{ ...sub, marginBottom: 8 }}>{t('季度评估会的材料。只有 PD / BD 看得到', 'Material for the quarterly review. PD / BD only')}</div>
            <CardForm key={jm?.updatedAt || jm?.at || 0} kind="jm" pid={p.id} card={jm} onSaved={load} />
          </div>
        )}
        {d.admin && noSz && (
          <div style={{ ...box, color: 'var(--text2)', fontSize: 12.5 }} data-testid="sc-sz-none">
            {t('深圳组长评分：这个项目全部业务都是第三方做的，不需要（不计入质量分，这一项的权重分给其余几项）。', 'Shenzhen team-lead scores: every service on this project is made by a third party, so none are needed (not counted; its weight goes to the other parts).')}
          </div>
        )}
        {d.admin && !noSz && (
          <div style={box} data-testid="sc-sz" data-avg={avg === null ? '' : Math.round(avg * 100) / 100}>
            <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }}>{t('深圳组长评分', 'Shenzhen team-lead scores')}
              {avg !== null && <span className="badge" data-testid="sc-sz-avg" style={{ background: '#e6f2ec', color: '#0f6a48', marginLeft: 8 }}>{t(`${sz.length} 个组 · 平均 ${Math.round(avg * 100) / 100} / 5`, `${sz.length} group(s) · average ${Math.round(avg * 100) / 100} / 5`)}</span>}</div>
            <div style={{ ...sub, marginBottom: 8 }}>{t('组长没有账号：FW 收齐后按组填，只填这个项目用到的组。几个组取平均，进质量分', 'Leads have no accounts: FW enters them by group, only for the groups used on this project. Groups are averaged into the quality score')}</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {sz.map((c) => (
                <div key={c.id} style={{ borderBottom: '1px dashed var(--row-line)', paddingBottom: 10 }}>
                  <CardForm key={c.updatedAt || c.at} kind="sz" pid={p.id} grp={c.grp} card={c} onSaved={load} label={gname(c.grp)} />
                  <button className="btn-line sm danger" style={{ marginTop: 6 }} data-testid="sc-sz-remove" onClick={async () => { if (!confirm(t('去掉这个组的评分？', 'Remove this group’s scores?'))) return; const r = await kqPost({ op: 'cardRemove', id: c.id }); if (!r.ok) { setToast(`⚠ ${r.error}`); return; } load(); }}>{t('填错组了，去掉', 'Wrong group — remove')}</button>
                </div>
              ))}
              {left.length > 0 && (
                <div>
                  <select className="in sm" style={{ width: 'auto', marginBottom: 8 }} value={grp} data-testid="sc-sz-group" onChange={(e) => setGrp(e.target.value)}>
                    <option value="">{t('＋ 加一个组的评分…', '＋ Add a group’s scores…')}</option>
                    {left.map((g) => <option key={g.id} value={g.id}>{lang === 'zh' ? g.zh : g.en}</option>)}
                  </select>
                  {grp && <CardForm key={grp} kind="sz" pid={p.id} grp={grp} onSaved={() => { setGrp(''); load(); }} label={gname(grp)} />}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
