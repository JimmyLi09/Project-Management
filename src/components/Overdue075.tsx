'use client';

/* ===== REQ-075 · 总览「逾期未更新的阶段」面板 + 每月一句延期原因 =====
   · 面板:计划结束日已过、还没标「完成」的阶段,加上标了「受阻」的(忽略过的不算)。PD / BD 可以选「按 PM」「按项目」(记在本机);
     PM 只看到自己是负责 PM 或后备 PM 的项目,固定按项目;Sales、Finance(和成员、只读)不显示。点一行展开每个阶段,「去排期 ›」打开那个业务的排期并定位。
   · 每月一句:总览「每月看的数」上方、KPI 看板「质量分」上方。本月到目前 + 上月(每月 1 号起固定)。点一下看这个月的延期记录明细。
   只改显示,不改流程(JM 1203)。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useGone, useStore, useWho } from './store';
import { isGoneKey } from '@/lib/gone088';
import { useLang } from '@/lib/i18n';
import { isFull } from '@/lib/permissions';
import { groupIssues, monthRows, monthSentence, monthSummary, pmSees, stageIssues, type StageIssue } from '@/lib/overdue075';
import { DELAY_REASONS } from '@/lib/delays';
import { KB_BIZ } from '@/lib/bizMap';
import { prevMonth } from '@/lib/revRounds';
import { localDay } from '@/lib/localDate';
import { svcName } from '@/lib/templates';
import { pkgSuffix } from '@/lib/project';
import type { Project } from '@/lib/types';
import { Ell } from './ui';
import { useQueue } from './MyQueue';

const BY_KEY = 'audax:overdue075:by';
const readBy = (): 'pm' | 'proj' => { try { return localStorage.getItem(BY_KEY) === 'proj' ? 'proj' : 'pm'; } catch { return 'pm'; } };

export function OverduePanel({ active }: { active: Project[] }) {
  const { me, setView } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const full = isFull(me), pm = me.role === 'pm';
  const [byPick, setByPick] = useState<'pm' | 'proj'>('pm');
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setByPick(readBy()); }, []);
  const by = full ? byPick : 'proj';
  const issues = useMemo(() => (full ? active : active.filter((p) => pmSees(p, me.name))).flatMap((p) => stageIssues(p)), [active, full, me.name]);
  /* REQ-088: 按 PM 分组时,负责 PM 是已删除账号的并成一组「已删除的账号」,合计不变 */
  const { gone, label: goneText } = useGone();
  const groups = useMemo(() => groupIssues(issues, by, gone), [issues, by, gone]);
  if (!full && !pm) return null;
  const pick = (v: 'pm' | 'proj') => { setByPick(v); setOpen(null); try { localStorage.setItem(BY_KEY, v); } catch { /* 本机存不了就算了 */ } };
  const stageText = (x: StageIssue) => [svcName(x.svc, lang) + (pkgSuffix(x.p, x.pi) ? ' ' + pkgSuffix(x.p, x.pi) : ''), lang === 'zh' ? x.row.task : x.row.taskEn || x.row.task];
  const th: React.CSSProperties = { textAlign: 'left', fontSize: 11.5, color: 'var(--text2)', fontWeight: 600, padding: '8px 12px', borderBottom: '1px solid var(--row-line)', background: 'var(--hover-bg)' };
  const td: React.CSSProperties = { padding: '9px 12px', borderBottom: '1px solid var(--row-line)', fontSize: 12.5, verticalAlign: 'top' };
  return (
    <div className="panel clip" style={{ marginBottom: 20 }} id="overdue-panel" data-testid="overdue-panel">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="panel-title">{t('逾期未更新的阶段', 'Overdue / not-updated stages')}
          <span className="badge" data-testid="overdue-count" style={{ background: '#fde4e4', color: 'var(--danger)', marginLeft: 6 }}>{issues.length}</span></span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1, minWidth: 220 }}>
          {t('计划结束日已过、还没标「完成」的阶段，加上标了「受阻」的。很多可能已经做完，只是没去点。', 'Stages past their planned end that are not marked “Done”, plus stages marked “Blocked”. Many may be finished and just not ticked.')}
        </span>
        {full && (
          <label style={{ fontSize: 12, color: 'var(--text2)', display: 'flex', alignItems: 'center', gap: 6 }}>{t('分组', 'Group by')}
            <select className="in sm" value={by} data-testid="overdue-by" onChange={(e) => pick(e.target.value as 'pm' | 'proj')}>
              <option value="pm">{t('按 PM', 'By PM')}</option>
              <option value="proj">{t('按项目', 'By project')}</option>
            </select>
          </label>
        )}
      </div>
      {!groups.length ? (
        <div style={{ padding: '12px 22px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="overdue-empty">✓ {t('没有逾期或受阻的阶段。', 'No overdue or blocked stages.')}</div>
      ) : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={th}>{by === 'pm' ? 'PM' : t('项目', 'Project')}</th>
            <th style={{ ...th, width: 100 }}>{t('逾期阶段', 'Overdue')}</th>
            <th style={{ ...th, width: 80 }}>{t('受阻', 'Blocked')}</th>
            <th style={{ ...th, width: 120 }}>{t('最久逾期', 'Longest')}</th>
            <th style={th}>{by === 'pm' ? t('涉及项目', 'Projects') : t('负责 PM', 'Lead PM')}</th>
            <th style={{ ...th, width: 34 }} />
          </tr></thead>
          <tbody>
            {groups.map((g) => {
              const isOpen = open === g.key;
              return (
                <React.Fragment key={g.key}>
                  <tr className="row-hover" style={{ cursor: 'pointer' }} data-testid={`overdue-group-${isGoneKey(g.key) ? 'gone' : g.key || 'none'}`} data-over={g.over} data-block={g.block}
                    onClick={() => setOpen(isOpen ? null : g.key)}>
                    <td style={{ ...td, fontWeight: 600 }}>{by === 'pm' ? (isGoneKey(g.key) ? goneText : g.key ? who(g.key) : t('未指派', 'Unassigned')) : g.label}</td>
                    <td style={td}>{g.over}</td>
                    <td style={td}>{g.block || '—'}</td>
                    <td style={td}>{g.maxDays != null ? t(`${g.maxDays} 天`, `${g.maxDays} d`) : '—'}</td>
                    <td style={{ ...td, color: 'var(--text2)' }}>{by === 'pm' ? t(`${g.projects} 个项目`, `${g.projects} project${g.projects === 1 ? '' : 's'}`) : g.pm ? who(g.pm) : t('未指派', 'Unassigned')}</td>
                    <td style={{ ...td, color: 'var(--text2)' }}>{isOpen ? '▲' : '▼'}</td>
                  </tr>
                  {isOpen && g.items.map((x) => {
                    const [svc, stage] = stageText(x);
                    return (
                      <tr key={`${x.p.id}-${x.pi}-${x.idx}`} data-testid="overdue-stage" data-pid={x.p.id} data-days={x.days ?? ''} style={{ background: 'var(--hover-bg)' }}>
                        <td style={{ ...td, paddingLeft: 28 }}><Ell style={{ fontSize: 12.5 }}>{x.p.name}</Ell></td>
                        <td style={td} colSpan={2}><span style={{ color: 'var(--text2)' }}>{svc}</span> · {stage}</td>
                        <td style={td}>{x.kind === 'block'
                          ? <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('受阻', 'Blocked')}</span>
                          : <span style={{ color: 'var(--danger)', fontWeight: 600 }}>{t(`逾期 ${x.days} 天`, `${x.days} d overdue`)}</span>}</td>
                        <td style={td} colSpan={2}>
                          <button className="btn-line sm" data-testid={`goto-sched-${x.p.id}-${x.pi}-${x.idx}`}
                            onClick={() => setView({ name: 'project', pid: x.p.id, tab: 'schedule', pkg: x.pi, sub: `stage:${x.idx}` })}>{t('去排期 ›', 'Schedule ›')}</button>
                        </td>
                      </tr>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/* ---------- 每月一句延期原因 ---------- */
export function DelaySentence({ testid = 'delay-sentence' }: { testid?: string }) {
  const { projects } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const { rules } = useQueue();
  const month = localDay().slice(0, 7), prev = prevMonth(month);
  const cur = useMemo(() => monthSummary(projects, month, rules.minDelays), [projects, month, rules.minDelays]);
  const last = useMemo(() => monthSummary(projects, prev, rules.minDelays), [projects, prev, rules.minDelays]);
  const [show, setShow] = useState<string | null>(null);
  const rows = useMemo(() => (show ? monthRows(projects, show) : []), [projects, show]);
  const line = (m: string, text: string, k: string) => (
    <button data-testid={`${testid}-${k}`} onClick={() => setShow(m)} title={t('点开看这个月的延期记录', 'Show this month’s delay records')}
      style={{ display: 'block', textAlign: 'left', background: 'none', border: 'none', padding: '2px 0', cursor: 'pointer', fontSize: 13, color: 'var(--navy900)', lineHeight: 1.6 }}>
      {text}{lang === 'zh' ? '。' : '.'}
    </button>
  );
  return (
    <div data-testid={testid} style={{ background: 'var(--hover-bg)', borderRadius: 9, padding: '9px 14px', marginBottom: 12 }}>
      {line(month, monthSentence(cur, true, lang), 'cur')}
      {line(prev, monthSentence(last, false, lang), 'prev')}
      <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 2 }}>{t('点一句看那个月的延期记录（作废的不算）', 'Click a line to see that month’s delay records (voided ones excluded)')}</div>
      {show && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) setShow(null); }} data-testid={`${testid}-detail`}>
          <div className="modal" style={{ maxWidth: 820 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
              <b style={{ fontSize: 15 }}>{t(`${show} 的延期记录`, `Delay records · ${show}`)}</b>
              <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t(`${rows.length} 条`, `${rows.length}`)}</span>
              <div style={{ flex: 1 }} />
              <button className="btn-line sm" onClick={() => setShow(null)}>{t('关闭', 'Close')}</button>
            </div>
            {!rows.length ? <div style={{ fontSize: 12.5, color: 'var(--text2)', padding: 12 }}>{t('这个月没有延期记录。', 'No delay records this month.')}</div> : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <thead><tr>{[t('日期', 'Date'), t('项目', 'Project'), t('业务', 'Service'), t('原因', 'Reason'), t('天数', 'Days'), t('谁记的', 'By')].map((h) => <th key={h} style={{ textAlign: 'left', padding: '6px 8px', color: 'var(--text2)', borderBottom: '1px solid var(--row-line)', fontWeight: 600 }}>{h}</th>)}</tr></thead>
                <tbody>
                  {rows.map(({ p, d, bizs }) => {
                    const r = DELAY_REASONS.find((x) => x.key === d.reason);
                    return (
                      <tr key={`${p.id}-${d.id}`} data-testid="delay-row">
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--row-line)', whiteSpace: 'nowrap' }}>{d.date}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--row-line)' }}>{p.name}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--row-line)' }}>{bizs.map((b) => { const x = KB_BIZ.find((k) => k.key === b)!; return lang === 'zh' ? x.zh : x.en; }).join(' / ')}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--row-line)' }}>{r ? (lang === 'zh' ? r.zh : r.en) : d.reason}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--row-line)' }}>{d.days || 0}</td>
                        <td style={{ padding: '6px 8px', borderBottom: '1px solid var(--row-line)' }}>{who(d.by)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
