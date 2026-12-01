'use client';

/* ===== REQ-066 · 排期页下面的「延期记录」和「确认节点邮件 · 以 X 月 X 日版为准」=====
   延期记录:日期 / 原因 / 天数 / 处理 / 邮件。三种原因:
   · 客户设计变更 —— 信息清单里处理「收到新版本」时自动记;
   · 资料逾期 —— 清单里的资料超过约定日期才收到,自动记(0 天);
   · 内部 —— PM 改日期让交付日期推后时选,必须写原因。
   天数 = 交付日期推后了几天(阶段之间重合不算)。只有「内部」计入 PM 的闸门准时率。
   记错了的由 PD / BD 作废(不删,划掉、不再计数)。 */
import React, { useState } from 'react';
import { useStore, useWho } from '../store';
import { useLang } from '@/lib/i18n';
import { canRecordRev, isFull, pmLocked } from '@/lib/permissions';
import { gateRowIdx } from '@/lib/meetings';
import MailTick from './MailTick070';
import { DELAY_REASONS, basisItems, basisVars, howText, mailText, pendingChanges, pkgDelays, reasonName, shortDay, sumDelays } from '@/lib/delays';
import { mailBody, renderMail } from '@/lib/mailTpl';
import { useMailStates } from '../useMailTpls';
import type { DelayReason, Project } from '@/lib/types';

const TONE: Record<DelayReason, React.CSSProperties> = {
  client: { background: '#fdf1e6', color: '#b85c1e' },
  material: { background: '#e8eef7', color: '#2f5f9e' },
  internal: { background: '#fde4e4', color: '#b91c1c' },
};
const th: React.CSSProperties = { textAlign: 'left', padding: '7px 12px', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 12.5, borderTop: '1px solid var(--row-line)', verticalAlign: 'top' };

export default function DelayPanel({ p, pkgIdx }: { p: Project; pkgIdx: number }) {
  const { me, dispatch, setToast, setView, meetingRules } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const pk = p.packages[pkgIdx];
  const e4Idx = pk ? gateRowIdx(pk, 'm3', meetingRules) : -1;
  const e4Row = pk && e4Idx >= 0 ? pk.schedule[e4Idx] : null;
  const [voiding, setVoiding] = useState('');
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [mailOpen, setMailOpen] = useState(false);
  const mails = useMailStates();
  if (!pk) return null;
  const recs = pkgDelays(p, pk);
  const sum = sumDelays(recs);
  const waiting = pendingChanges(p).length;
  const basis = basisItems(p, pk);
  const mail = mails ? renderMail(mailBody(mails, 'CF.basis'), basisVars(basis)) : '';

  async function doVoid(id: string) {
    setBusy(true);
    const ok = await dispatch(p.id, { type: 'voidDelay', id, why }, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (ok) { setVoiding(''); setWhy(''); setToast(t('已作废', 'Voided')); }
  }

  return (
    <>
      <div className="panel clip" style={{ marginTop: 14 }} data-testid="delay-panel">
        <div className="panel-head" style={{ gap: 10, flexWrap: 'wrap', justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('延期记录', 'Delay log')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('KPI 和总览的「延期天数（按原因）」从这里算', 'KPI and the overview number “delay days by reason” are computed from here')}</span>
          <span style={{ flex: 1 }} />
          {DELAY_REASONS.map((r) => (
            <span key={r.key} className="badge" data-testid={`delay-sum-${r.key}`} style={TONE[r.key]}>{t(r.zh, r.en)} {sum[r.key]} {t('天', 'd')}</span>
          ))}
        </div>
        {waiting > 0 && (
          <div data-testid="delay-waiting" style={{ padding: '8px 16px', fontSize: 12.5, background: '#fff6f4', color: '#b91c1c', borderBottom: '1px solid var(--row-line)', display: 'flex', gap: 10, alignItems: 'center' }}>
            <span style={{ flex: 1 }}>{t(`这个项目有 ${waiting} 条新版资料还没选处理方式。`, `${waiting} new material revision(s) on this project still need handling.`)}</span>
            <button className="btn-line sm" onClick={() => setView({ name: 'project', pid: p.id, tab: 'checklist' })}>{t('去信息清单处理 →', 'Handle on the checklist →')}</button>
          </div>
        )}
        {recs.length === 0 ? (
          <div style={{ padding: '14px 16px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="delay-empty">{t('还没有延期记录。', 'No delay recorded yet.')}</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
              <thead><tr>
                <th style={{ ...th, width: 96 }}>{t('日期', 'Date')}</th>
                <th style={th}>{t('原因', 'Reason')}</th>
                <th style={{ ...th, width: 70 }}>{t('天数', 'Days')}</th>
                <th style={th}>{t('处理', 'Handling')}</th>
                <th style={{ ...th, width: 96 }}>{t('邮件', 'Email')}</th>
                <th style={{ ...th, width: 110 }} />
              </tr></thead>
              <tbody>
                {recs.map((d) => (
                  <tr key={d.id} data-testid="delay-row" data-reason={d.reason} data-days={d.days} data-how={d.how} data-void={d.void ? '1' : '0'}
                    style={d.void ? { opacity: 0.55 } : undefined}>
                    <td style={td} className="tnum">{d.date}</td>
                    <td style={td}>
                      <span className="badge" style={TONE[d.reason]}>{reasonName(d.reason, lang)}</span>{' '}
                      <span style={d.void ? { textDecoration: 'line-through' } : undefined}>{lang === 'zh' ? d.what : d.whatEn || d.what}</span>
                      {d.note && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }} data-testid="delay-note-text">{d.note}</div>}
                      {d.void && <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 2 }} data-testid="delay-void-text">{t(`已作废（${who(d.void.by)}）：${d.void.why}`, `Voided (${who(d.void.by)}): ${d.void.why}`)}</div>}
                    </td>
                    <td style={td}><b className="tnum" data-testid="delay-days">{d.days}</b></td>
                    <td style={td}>
                      {howText(d, lang)}
                      {d.from && d.to && d.how !== 'late' && d.how !== 'manual' && (
                        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>
                          {d.from === d.to ? t(`交付日期不变（${shortDay(d.to, 'zh')}）`, `Delivery unchanged (${shortDay(d.to, 'en')})`)
                            : t(`交付 ${shortDay(d.from, 'zh')} → ${shortDay(d.to, 'zh')}`, `Delivery ${shortDay(d.from, 'en')} → ${shortDay(d.to, 'en')}`)}
                        </div>
                      )}
                    </td>
                    <td style={td}>{mailText(d, lang)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>
                      <span style={{ fontSize: 11, color: 'var(--text2)' }}>{who(d.by)}</span>
                      {isFull(me) && !d.void && (
                        <button className="btn-line sm" style={{ marginLeft: 6 }} data-testid="delay-void" onClick={() => { setVoiding(voiding === d.id ? '' : d.id); setWhy(''); }}>{t('作废', 'Void')}</button>
                      )}
                      {voiding === d.id && (
                        <div style={{ display: 'flex', gap: 6, marginTop: 6, justifyContent: 'flex-end' }}>
                          <input className="in sm" style={{ width: 160 }} value={why} onChange={(e) => setWhy(e.target.value)} placeholder={t('作废原因', 'Reason')} data-testid="delay-void-why" maxLength={200} />
                          <button className="btn-navy sm" disabled={busy || !why.trim()} data-testid="delay-void-ok" onClick={() => doVoid(d.id)}>{t('确定', 'OK')}</button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div style={{ padding: '9px 16px', fontSize: 11.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)', lineHeight: 1.7 }}>
          {t('延期原因有三种：客户设计变更（在信息清单里处理「收到新版本」时自动记）· 资料逾期（清单里的资料超过约定日期才收到，自动记）· 内部（改日期让交付日期推后时选，必须写原因）。只有「内部」计入 PM 的闸门准时率。延期天数按交付日期推后了几天算，阶段之间重合不算延期。',
            'Three reasons: client design change (recorded when a new revision is handled on the checklist) · late material (recorded automatically when a checklist item arrives after its agreed date) · internal (chosen when a date edit pushes delivery later; a reason is required). Only “internal” counts towards the PM’s gate on-time rate. Delay days = how much later the delivery date becomes; overlap between stages is not a delay.')}
        </div>
      </div>

      {/* 确认节点的邮件里带出「以 X 月 X 日版为准」 */}
      <div className="panel" style={{ marginTop: 14, padding: '10px 16px' }} data-testid="basis-panel">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t('确认节点邮件 · 以哪一版资料为准', 'Confirmation email · which material revisions it is based on')}</b>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>
            {basis.length ? t(`已确认的资料 ${basis.length} 项`, `${basis.length} confirmed material(s)`) : t('信息清单里还没有「已确认」的资料', 'No confirmed material on the checklist yet')}
          </span>
          <span style={{ flex: 1 }} />
          <button className="btn-line sm" data-testid="basis-toggle" disabled={!basis.length} onClick={() => setMailOpen(!mailOpen)}>{mailOpen ? t('收起', 'Hide') : t('带出这一段', 'Show the paragraph')}</button>
        </div>
        {/* REQ-070:E4 大图前提醒 —— 渲染 / 正式生产那个阶段开始前发,发完勾「已发」(这个业务没有那个阶段就不用发) */}
        {e4Row && (
          <div style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--row-line)' }}>
            <MailTick mail="E4" tick={pk.e4} can={!pmLocked(me, p) && canRecordRev(me, p)} busy={busy}
              hint={t(`「${e4Row.task || e4Row.phase}」开始之前发，发完在这里勾一下`, `Send before “${e4Row.taskEn || e4Row.task || e4Row.phase}” starts, then tick here`)}
              onChange={async (on) => { setBusy(true); const ok = await dispatch(p.id, { type: 'mailTick', mail: 'E4', pkg: pkgIdx, on }, { onError: (m) => setToast(`⚠ ${m}`) }); setBusy(false); if (ok) setToast(on ? t('已记下 E4 已发', 'E4 marked as sent') : t('已取消', 'Unticked')); }} />
          </div>
        )}
        {mailOpen && basis.length > 0 && (
          <div style={{ marginTop: 8 }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1 }}>{t('每个确认节点发确认邮件时，把这一段加进去。文字在知识库「总览 / 通用 → F」里改。', 'Add this paragraph to the confirmation email at each confirmation point. Edit the wording under Knowledge base → Overview → F.')}</span>
              <button className="btn-line sm" data-testid="basis-copy" onClick={async () => { try { await navigator.clipboard.writeText(mail); setToast(t('已复制', 'Copied')); } catch { setToast(t('复制不了，请手动选中复制', 'Could not copy — select the text manually')); } }}>{t('复制', 'Copy')}</button>
            </div>
            <pre data-testid="basis-mail" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: 'var(--hover-bg)', border: '1px solid var(--row-line)', borderRadius: 8, padding: '10px 12px' }}>{mail || t('加载中…', 'Loading…')}</pre>
          </div>
        )}
      </div>
    </>
  );
}
