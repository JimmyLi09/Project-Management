'use client';

import React, { useMemo, useState } from 'react';
import { useGone, useStore } from '../store';
import { liveOnly } from '@/lib/gone088';
import { awaitingPayment, fmtDate, overdueItems, projectHealth, projStage, staleInfo, todayMid } from '@/lib/project';
import { canDecide, canEdit, canEditIn } from '@/lib/permissions';
import { useLang } from '@/lib/i18n';
import { Avatar, Drill, Ell, HM, Icon, Pill } from '../ui';
import type { Focus } from '@/lib/focus';
import type { Project } from '@/lib/types';
import { csvCell } from '@/lib/csv';
import { MonthChanged, WeeklyEditor, changedText, staleOf, statusText, useWeekly } from '../Weekly076';
import { isFull } from '@/lib/permissions';

const UF: [keyof UFields, string, string][] = [
  ['done', '本周完成', 'Done this week'],
  ['nextNodes', '下周关键节点', 'Next key nodes'],
  ['risks', '当前风险', 'Current risks'],
  ['needDirector', '需 Director 决定', 'Needs Director'],
  ['clientPending', '客户待确认', 'Client pending'],
  ['budget', '预算 / 变更风险', 'Budget / change'],
];
type UFields = { done: string; nextNodes: string; risks: string; needDirector: string; clientPending: string; budget: string };

export default function DirectorUpdateView() {
  const { projects, me, dispatch, openProject, drillTo } = useStore();
  const { lang, t } = useLang();
  const [filter, setFilter] = useState('all');
  const [showExport, setShowExport] = useState(false);
  const isDirector = canDecide(me);
  /* REQ-076:周报按「确认」算 —— 每个项目这一周的状态、最近一次确认、改过的栏、草稿(只给负责 / 后备 PM、PD / BD) */
  const wk = useWeekly();
  const [edit, setEdit] = useState<string | null>(null);
  const now = Date.now();

  /* REQ-088: 负责人筛选不列已删除的账号(名字是从所有项目里收集的,归档项目不转交,所以他们还在) */
  const { gone } = useGone();
  const pms = useMemo(() => {
    const s = new Set<string>();
    projects.forEach((p) => (p.owners || []).forEach((n) => s.add(n)));
    return liveOnly(s, gone);
  }, [projects, gone]);

  const list = (filter === 'all' ? projects : projects.filter((p) => (p.owners || []).includes(filter))).filter((p) => !p.archived);

  /* 0922 变更单:四张卡只数在册项目 —— 点开就是项目列表,而列表默认不显示
     归档项目;两边口径不一样的话,点开看到的条数会比卡上的数字少。 */
  const live = useMemo(() => projects.filter((p) => !p.archived), [projects]);
  const pendingDecisions = live.filter((p) => p.update?.needDirector && p.update.dStatus === 'pending');
  /* REQ-076:「周报未更新」= 要周报的项目里,最近一次确认超过 7 天(或还没确认过)的;「不需要周报」的不算 */
  const staleIds = live.filter((p) => { const c = staleOf(wk.byPid.get(p.id), now, t).cls; return c === 'stale-warn' || c === 'stale-bad'; }).map((p) => p.id);
  const staleCount = staleIds.length;
  const overdueProjects = live.filter((p) => overdueItems(p).length).length;

  /* v2.2 §5.2: commercial overdue collections — production done, money not in.
     Reads derived Commercial status so PM delivery is never blamed for late payment. */
  const overdueCollections = useMemo(
    () => projects.filter((p) => (!p.archived || awaitingPayment(p)) && (p.commercialStatus === 'overdue' || p.paymentRisk?.level === 'high')),
    [projects],
  );

  /* 0922 变更单:四张卡各自点开 = 它数的那一组项目 */
  const drill = (f: Focus) => () => drillTo(f);
  const seeList = t('查看这些项目', 'See these projects');

  return (
    <>
      <div className="kpi-grid four">
        <MiniKpi label={t('待决策', 'Awaiting decision')} value={String(pendingDecisions.length)} color={pendingDecisions.length ? 'var(--bronze)' : 'var(--navy900)'} sub={t('需 Director 批复的事项', 'items needing a Director decision')}
          n={pendingDecisions.length} title={seeList} onDrill={drill({ kind: 'decision' })} />
        <MiniKpi label={t('周报未更新', 'Stale updates')} value={String(staleCount)} color={staleCount ? 'var(--warning)' : 'var(--navy900)'} sub={t('超过 7 天没有确认周报的项目', 'projects with no confirmed update for 7+ days')}
          n={staleCount} title={seeList} onDrill={drill({ kind: 'stale', ids: staleIds })} />
        <MiniKpi label={t('有逾期的项目', 'Projects overdue')} value={String(overdueProjects)} color={overdueProjects ? 'var(--danger)' : 'var(--navy900)'} sub={t('存在逾期阶段的项目', 'projects with overdue phases')}
          n={overdueProjects} title={seeList} onDrill={drill({ kind: 'overdue' })} />
        <MiniKpi label={t('逾期收款', 'Overdue collections')} value={String(overdueCollections.length)} color={overdueCollections.length ? 'var(--danger)' : 'var(--success)'} sub={t('已交付但逾期未收款 / 收款高风险', 'delivered but payment overdue / high risk')}
          n={overdueCollections.length} title={seeList} onDrill={drill({ kind: 'collections' })} />
      </div>

      {overdueCollections.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 20, borderColor: 'var(--danger)' }}>
          <div className="panel-head" style={{ background: '#fdecec' }}>
            <span className="panel-title"><Icon name="alert" style={{ color: 'var(--danger)' }} />{t('逾期收款提醒', 'Overdue collection alerts')} <span className="badge" style={{ background: 'var(--danger)', color: '#fff', marginLeft: 6 }}>{overdueCollections.length}</span></span>
          </div>
          {overdueCollections.map((p) => {
            const inv = p.invoiceClose;
            const high = p.paymentRisk?.level === 'high';
            return (
              <div key={p.id} className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }} onClick={() => openProject(p.id)}>
                <span className="badge" style={{ background: '#fbe0e0', color: 'var(--danger)', flexShrink: 0 }}>
                  {p.commercialStatus === 'overdue' ? t('逾期未收款', 'Payment overdue') : t('收款高风险', 'High risk')}
                </span>
                <div style={{ minWidth: 0 }}>
                  <Ell style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }}>{p.name}</Ell>
                  <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>
                    {p.client || '—'}
                    {inv?.invoiceRef ? ` · ${t('发票', 'Inv')} ${inv.invoiceRef}` : ''}
                    {inv?.dueDate ? ` · ${t('到期', 'Due')} ${inv.dueDate}` : ''}
                    {high && p.commercialStatus !== 'overdue' ? ` · ${t('需先收订金', 'deposit due')}` : ''}
                  </div>
                </div>
                <div style={{ flex: 1 }} />
                <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
              </div>
            );
          })}
        </div>
      )}

      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 20 }}>
        <button className={`chip ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>{t('全部负责人', 'All PMs')}</button>
        {pms.map((n) => (
          <button key={n} className={`chip ${filter === n ? 'active' : ''}`} onClick={() => setFilter(n)}>
            <Avatar name={n} size={20} />{n}
          </button>
        ))}
      </div>

      <div className="grid-2col" style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 20, alignItems: 'start' }}>
        <div className="panel clip">
          <div className="panel-head">
            <span className="panel-title">{t('每周项目汇报', 'Weekly Project Updates')}</span>
            <button className="btn-line sm" onClick={() => setShowExport(true)} disabled={list.length === 0}
              title={t('导出当前筛选下所有项目的周报', 'Export the weekly report for all projects in the current filter')}>
              <Icon name="download" size={13} />{t('导出全部', 'Export all')}
            </button>
          </div>
          {list.length === 0 && <div style={{ padding: 30, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('没有匹配的项目。', 'No matching projects.')}</div>}
          {list.map((p) => {
            const u = p.update || ({} as typeof p.update);
            const ed = canEditIn(me, p, 'projects');   // REQ-051: 再过权限表
            const wx = wk.byPid.get(p.id);
            const st = staleOf(wx, now, t);
            const ws = statusText(wx, t);
            /* 周三起还没确认:PD / BD 看到的是系统草稿(标「未经 PM 确认」);周一、周二照旧显示上一次确认的内容 */
            const showDraft = !!wx?.draft && wx.status === 'unconfirmed' && isFull(me);
            const shown = (showDraft ? wx!.draft![lang] : u) as unknown as UFields;
            const stage = projStage(p);
            const h = stage === 'complete' || stage === 'invoice' ? 'completed' : projectHealth(p);
            const pm = (p.owners || [])[0];
            return (
              <div key={p.id} style={{ padding: '18px 22px', borderBottom: '1px solid var(--row-line)' }}>
                {/* 0922 变更单:整条汇报都能点进项目 —— 以前只有项目名那几个字可点,
                    要瞄准。下面那片是可就地编辑的正文,不能一起吃掉点击。 */}
                <div className="row-hover" data-testid="dupdate-row"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, gap: 10, flexWrap: 'wrap', cursor: 'pointer', borderRadius: 8 }}
                  title={t('打开这个项目', 'Open this project')}
                  onClick={() => openProject(p.id)}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    {pm ? <Avatar name={pm} size={30} /> : <Avatar name="?" size={30} />}
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--navy900)' }}>{p.name}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>
                        {pm || t('未指派', 'unassigned')} · <span style={{ color: st.cls === 'stale-ok' || st.cls === 'none' ? 'var(--text2)' : st.cls === 'stale-warn' ? 'var(--warning)' : 'var(--danger)' }}>{st.txt}</span>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="badge" data-testid="weekly-status" data-status={wx?.status || 'none'}
                      style={{ background: ws.tone === 'ok' ? '#e6f2ec' : ws.tone === 'warn' ? '#fdf1e6' : ws.tone === 'wait' ? '#fbf0dc' : 'var(--hover-bg)', color: ws.tone === 'ok' ? '#2f7a5b' : ws.tone === 'warn' ? '#b85c1e' : ws.tone === 'wait' ? '#a8690b' : 'var(--text2)', fontWeight: 600 }}>{ws.text}</span>
                    <Pill m={HM[h]} />
                  </div>
                </div>
                {wx?.status === 'confirmed' && (
                  <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '-4px 0 8px' }} data-testid="weekly-changed">{t('PM 改了：', 'PM changed: ')}{changedText(wx, lang, t)}</div>
                )}
                {wx?.status === 'none' && <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '-4px 0 8px' }}>{t('不在进行中（售前、还没接受交接或老项目排期还没开工、已提交完成包等审批、收尾、归档），不生成草稿、不算未更新', 'Not in production (presales, handover not accepted or an older project not started yet, completion submitted, closing or archived) — no draft, not counted as stale')}</div>}
                {showDraft && <div style={{ fontSize: 11.5, color: '#b85c1e', margin: '-4px 0 8px', fontWeight: 600 }} data-testid="weekly-draft-shown">{t('下面是系统草稿，未经 PM 确认', 'Below is the system draft — not confirmed by the PM')}</div>}
                {wx?.canConfirm && wx.status !== 'confirmed' && (
                  <button className="btn-navy sm" style={{ marginBottom: 10 }} data-testid={`weekly-open-${p.id}`} onClick={() => setEdit(p.id)}>{t('确认本周周报', 'Confirm this week’s update')}</button>
                )}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 20px', fontSize: 12.5 }}>
                  {UF.map(([f, zh, en]) => {
                    const val = shown[f] || '';
                    return (
                      <div key={f}>
                        <span style={{ color: 'var(--text2)' }}>{t(zh, en)}: </span>
                        {ed && !showDraft ? (
                          <EditableText value={val} onSave={(v) => dispatch(p.id, { type: 'editUpdate', field: f, value: v })} />
                        ) : (
                          <span style={{ color: val ? 'var(--text)' : '#b6bfc9' }}>{val || '—'}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
                {u.dDecision && (
                  <div style={{ marginTop: 10, fontSize: 12.5, background: 'var(--hover-bg)', border: '1px solid var(--row-line)', borderRadius: 8, padding: '8px 11px' }}>
                    <span style={{ color: 'var(--bronze)', fontWeight: 600 }}>Director:</span> {u.dDecision}
                    <span style={{ color: 'var(--text2)', fontSize: 11 }} className="tnum"> · {u.dBy} {u.dDate}</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="panel clip">
          <div className="panel-head">
            <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('待决策', 'Awaiting Decision')}</span>
          </div>
          {pendingDecisions.length === 0 && (
            <div style={{ padding: 26, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>✓ {t('暂无待决策事项', 'Nothing awaiting decision')}</div>
          )}
          {pendingDecisions.map((p) => (
            <DecisionCard key={p.id} pid={p.id} name={p.name} ask={p.update.needDirector} canAct={isDirector} />
          ))}
        </div>
      </div>
      {/* REQ-076:本月 PM 改得最多的栏(只有 PD / BD)—— 草稿哪里最常漏 */}
      <MonthChanged />
      {edit && (() => { const ep = projects.find((x) => x.id === edit); const it = wk.byPid.get(edit); return ep && it?.draft ? <WeeklyEditor p={ep} item={it} onClose={() => setEdit(null)} /> : null; })()}

      {showExport && <WeeklyExportOverlay list={list} filter={filter} onClose={() => setShowExport(false)} />}
    </>
  );
}

function WeeklyExportOverlay({ list, filter, onClose }: { list: Project[]; filter: string; onClose: () => void }) {
  const { lang: appLang } = useLang();
  const [lang, setLang] = useState<'en' | 'zh'>(appLang);
  const L = lang;
  const T = (zh: string, en: string) => (L === 'zh' ? zh : en);
  const HLABEL: Record<string, [string, string]> = {
    ontrack: ['正常', 'On track'], watch: ['关注', 'Watch'], risk: ['风险', 'At risk'], completed: ['已完成', 'Completed'],
  };

  /* D14: export the same data as a CSV that opens in Excel / WPS */
  function downloadCsv() {
    const esc = csvCell;   // 开头是 = + - @ 的不让 Excel 当公式(电话「+65 …」、备注「- …」)
    const header = [
      T('项目', 'Project'), T('负责人', 'PM'), T('客户', 'Client'), T('健康度', 'Health'), T('更新状态', 'Update state'),
      ...UF.map(([, zh, en]) => T(zh, en)), 'Director',
    ];
    const rows = list.map((p) => {
      const u: any = p.update || {};
      const stage = projStage(p);
      const h = stage === 'complete' || stage === 'invoice' ? 'completed' : projectHealth(p);
      const pm = (p.owners || [])[0] || T('未指派', 'unassigned');
      const st = staleInfo(u, L);
      return [
        p.name, pm, p.client || '', T(HLABEL[h]?.[0] || h, HLABEL[h]?.[1] || h), st.txt,
        ...UF.map(([f]) => (u[f] || '').replace(/\n/g, ' ')),
        u.dDecision ? `${u.dDecision}${u.dBy ? ` (${u.dBy} ${u.dDate || ''})` : ''}` : '',
      ];
    });
    const csv = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
    const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' }); // BOM so Excel reads UTF-8
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `weekly-updates-${fmtDate(todayMid())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div className="ex-wrap">
      <div className="ex-actions">
        <button className="btn-line sm" style={L === 'en' ? { borderColor: 'var(--navy900)' } : undefined} onClick={() => setLang('en')}>English</button>
        <button className="btn-line sm" style={L === 'zh' ? { borderColor: 'var(--navy900)' } : undefined} onClick={() => setLang('zh')}>中文</button>
        <button className="btn-navy sm" onClick={() => window.print()}>{T('打印 / 另存 PDF', 'Print / Save PDF')}</button>
        <button className="btn-line sm" onClick={downloadCsv}>⬇ {T('导出 Excel (CSV)', 'Export Excel (CSV)')}</button>
        <button className="btn-line sm" onClick={onClose}>{T('关闭', 'Close')}</button>
      </div>
      <div className="ex-doc">
        <h1>{T('每周项目汇报', 'Weekly Project Updates')}</h1>
        <div className="exsub">
          {T('负责人', 'PM')}: {filter === 'all' ? T('全部', 'All') : filter} · {T('项目数', 'Projects')}: {list.length} · {T('导出于', 'Exported')} {fmtDate(todayMid())}
        </div>
        {list.map((p) => {
          const u = p.update || {};
          const stage = projStage(p);
          const h = stage === 'complete' || stage === 'invoice' ? 'completed' : projectHealth(p);
          const pm = (p.owners || [])[0] || T('未指派', 'unassigned');
          const st = staleInfo(u, L);
          return (
            <React.Fragment key={p.id}>
              <h2 style={{ marginBottom: 2 }}>{p.name}</h2>
              <div className="exsub" style={{ marginTop: 0 }}>
                {T('负责人', 'PM')}: {pm} · {T('客户', 'Client')}: {p.client || '—'} · {T('健康度', 'Health')}: {T(HLABEL[h]?.[0] || h, HLABEL[h]?.[1] || h)} · {st.txt}
              </div>
              <table>
                <tbody>
                  {UF.map(([f, zh, en]) => (
                    <tr key={f}>
                      <th style={{ width: '28%' }}>{T(zh, en)}</th>
                      <td style={{ whiteSpace: 'pre-wrap' }}>{(u as any)[f] || '—'}</td>
                    </tr>
                  ))}
                  {u.dDecision && (
                    <tr>
                      <th>Director</th>
                      <td>{u.dDecision}{u.dBy ? ` · ${u.dBy} ${u.dDate || ''}` : ''}</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </React.Fragment>
          );
        })}
        <p style={{ color: '#999', fontSize: 11, marginTop: 24 }}>Audax Visuals · {T('导出于', 'Exported')} {fmtDate(todayMid())}</p>
      </div>
    </div>
  );
}

function DecisionCard({ pid, name, ask, canAct }: { pid: string; name: string; ask: string; canAct: boolean }) {
  const { dispatch, openProject } = useStore();
  const { t } = useLang();
  const [note, setNote] = useState('');

  async function decide(status: 'approved' | 'rejected' | 'needinfo') {
    if (note.trim()) await dispatch(pid, { type: 'setDecision', field: 'dDecision', value: note.trim() });
    await dispatch(pid, { type: 'setDecision', field: 'dStatus', value: status });
  }

  return (
    <div style={{ padding: '16px 22px', borderBottom: '1px solid var(--row-line)' }}>
      {/* 0922 变更单:待决策这一条也整块可点 —— 以前只有下面那行项目名可点 */}
      <div className="row-hover" style={{ cursor: 'pointer', borderRadius: 8, margin: '0 -4px 11px', padding: '0 4px' }}
        title={t('打开这个项目', 'Open this project')} onClick={() => openProject(pid)}>
        <div style={{ fontSize: 13.5, fontWeight: 600 }}>{ask.split('\n')[0]}</div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{name}</div>
      </div>
      {canAct ? (
        <>
          <textarea className="in" placeholder={t('批复 / 指示…', 'Decision note…')} value={note} onChange={(e) => setNote(e.target.value)} style={{ marginBottom: 9, minHeight: 40 }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn-navy sm" onClick={() => decide('approved')}>{t('批准', 'Approve')}</button>
            <button className="btn-line sm" onClick={() => decide('needinfo')}>{t('需补充', 'Need info')}</button>
            <button className="btn-line sm danger" onClick={() => decide('rejected')}>{t('驳回', 'Reject')}</button>
          </div>
        </>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('等待 PD/BD 批复', 'Waiting for PD/BD decision')}</div>
      )}
    </div>
  );
}

function EditableText({ value, onSave }: { value: string; onSave: (v: string) => void }) {
  const { t } = useLang();
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <span
        style={{ color: value ? 'var(--text)' : '#b6bfc9', cursor: 'text', borderBottom: '1px dashed var(--border)' }}
        onClick={() => setEditing(true)}
        title={t('点击编辑', 'Click to edit')}
      >
        {value || t('点击填写…', 'Click to fill in…')}
      </span>
    );
  }
  return (
    <textarea
      className="in" autoFocus defaultValue={value}
      style={{ marginTop: 4, minHeight: 40, fontSize: 12.5 }}
      onBlur={(e) => { setEditing(false); if (e.target.value !== value) onSave(e.target.value); }}
    />
  );
}

function MiniKpi({ label, value, sub, color, n, title, onDrill }: {
  label: string; value: string; sub: string; color?: string;
  /* 0922 变更单:n = 背后有几个项目,为 0 就不做成可点的(点开是空列表) */
  n?: number; title?: string; onDrill?: () => void;
}) {
  const num = <div className="tnum" style={{ fontSize: 34, fontWeight: 600, color: color || 'var(--navy900)', marginTop: 6, lineHeight: 1 }}>{value}</div>;
  return (
    <div className="kpi" style={{ padding: '20px 22px' }}>
      <div className="kpi-label">{label}</div>
      {onDrill
        ? <Drill enabled={(n ?? 0) > 0} title={title} onClick={onDrill} style={{ display: 'block' }}>{num}</Drill>
        : num}
      <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 6 }}>{sub}</div>
    </div>
  );
}
