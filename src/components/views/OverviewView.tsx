'use client';

import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import {
  fmtDate, isMyProject, overdueItems, pendingWorkflowAction, pkgStart, pkgSuffix, planDates, projectHealth, projStage,
  schedProgress, staleInfo, todayMid,
} from '@/lib/project';
import { teamLoads } from '@/lib/alloc';
import { isArchivedFor, isFull } from '@/lib/permissions';
import { bizLabel } from '@/lib/train';
import { svcColor, svcName } from '@/lib/templates';
import { useLang } from '@/lib/i18n';
import { Avatar, Ell, healthColor, HM, Icon, Pill, ProgressBar } from '../ui';
import type { Project } from '@/lib/types';
import RevQuoteList from '../RevQuoteList';
import { MatQuoteList, RiskBoard } from '../RiskBoard';
import MonthNumbers from '../MonthNumbers';

export default function OverviewView() {
  const { projects, users, me, setView, go, openProject, rulesFor } = useStore();
  const { lang, t } = useLang();
  const t0 = todayMid();
  /* REQ-011: which KPI is drilled open (null = none) */
  const [drill, setDrill] = useState<null | 'active' | 'ontime' | 'risks'>(null);

  /* Overview is personalised: PM/member see their own projects; PD/BD/Sales see all (A5) */
  const active = useMemo(
    () => projects.filter((p) => { if (isArchivedFor(p, me) || !isMyProject(p, me)) return false; const s = projStage(p); return s !== 'complete' && s !== 'invoice'; }),
    [projects, me],
  );
  const capGapProjects = useMemo(() => projects.filter((p) => !isArchivedFor(p, me) && (p.capGaps || []).length > 0), [projects, me]);
  const monthStart = new Date(t0.getFullYear(), t0.getMonth(), 1).getTime();
  const newThisMonth = projects.filter((p) => p.created >= monthStart).length;

  /* v2.2 workflow inbox: projects waiting on THIS user to act */
  const workflowTodos = useMemo(() => {
    const out: { p: Project; label: string; labelEn: string }[] = [];
    projects.forEach((p) => { const a = pendingWorkflowAction(p, me); if (a) out.push({ p, label: a.label, labelEn: a.labelEn }); });
    return out;
  }, [projects, me]);

  const healths = active.map((p) => projectHealth(p));
  const onTimeRate = active.length ? Math.round((healths.filter((h) => h === 'ok').length / active.length) * 100) : 100;
  const needAttention = healths.filter((h) => h !== 'ok').length;

  const weekAhead = new Date(t0); weekAhead.setDate(weekAhead.getDate() + 7);
  let openRisks = 0, dueThisWeek = 0;
  active.forEach((p) => {
    openRisks += overdueItems(p).length;
    p.packages.forEach((pk) => {
      const pd = planDates(pk, pkgStart(p, pk));
      pk.schedule.forEach((r, i) => {
        if (r.status === 'block') openRisks++;
        const d = pd[i];
        if (r.status !== 'done' && d && d.end >= t0 && d.end <= weekAhead) dueThisWeek++;
      });
    });
  });

  /* ===== 0922 变更单 · REQ-011:未解决风险重排 =====
     一行一条风险,项目名当重点。排序按逾期天数从多到少 —— 拖得最久的排最上面;
     受阻的没有天数可比,统一垫在逾期条目之后(它要的是去解阻,不是赶工期)。 */
  const riskRows = useMemo(() => {
    const svc = (p: Project, pi: number) => {
      const pk = p.packages[pi];
      const suffix = pkgSuffix(p, pi);
      return pk ? svcName(pk.svc, lang) + (suffix ? ' ' + suffix : '') : '';
    };
    const join = (...xs: string[]) => xs.filter(Boolean).join(' · ');
    const rows = active.flatMap((p) => [
      ...overdueItems(p).map((od) => ({
        pid: p.id, key: `od-${p.id}-${od.pi}-${od.idx}`, color: 'var(--danger)',
        project: p.name,
        issue: join(svc(p, od.pi), od.row.phase, lang === 'zh' ? od.row.task : od.row.taskEn || od.row.task),
        days: od.days as number | null,
      })),
      ...p.packages.flatMap((pk, pi) => pk.schedule
        .map((r, i) => ({ r, pi, i }))
        .filter((x) => x.r.status === 'block')
        .map((x) => ({
          pid: p.id, key: `bl-${p.id}-${x.pi}-${x.i}`, color: 'var(--warning)',
          project: p.name,
          issue: join(svc(p, x.pi), x.r.phase, lang === 'zh' ? x.r.task : x.r.taskEn || x.r.task),
          days: null as number | null,
        }))),
    ]);
    return rows.sort((a2, b2) => {
      if (a2.days == null && b2.days == null) return 0;
      if (a2.days == null) return 1;      // 受阻垫底
      if (b2.days == null) return -1;
      return b2.days - a2.days;           // 逾期越久越靠前
    });
  }, [active, lang]);

  const myTasks = useMemo(() => {
    const out: { title: string; titleEn: string; project: string; due: Date | null; over: boolean; status: string }[] = [];
    projects.forEach((p) => {
      if (isArchivedFor(p, me)) return;   // REQ-057
      const isOwner = (p.owners || []).includes(me.name);
      p.packages.forEach((pk) => {
        const pd = planDates(pk, pkgStart(p, pk));
        pk.schedule.forEach((r, i) => {
          if (r.status === 'done') return;
          let mine: boolean;
          if (me.role === 'director' || me.role === 'bd' || me.role === 'sales') mine = true;
          else if (me.role === 'member') mine = r.assignee === me.name;
          else if (me.role === 'viewer') mine = false;
          else mine = isOwner || r.assignee === me.name;
          if (mine) out.push({ title: r.task, titleEn: r.taskEn || r.task, project: p.name, due: pd[i]?.end || null, over: !!(pd[i] && pd[i]!.end < t0), status: r.status });
        });
      });
    });
    return out.sort((a, b) => (a.due?.getTime() || 9e15) - (b.due?.getTime() || 9e15)).slice(0, 5);
  }, [projects, me, t0]);

  const directorItems = useMemo(() => {
    const items: { icon: string; color: string; title: string; detail: string; pid: string }[] = [];
    projects.forEach((p) => {
      if (isArchivedFor(p, me) || !isMyProject(p, me)) return;
      const u = p.update;
      if (u?.needDirector && u.dStatus === 'pending') {
        items.push({
          icon: 'flag', color: 'var(--bronze)',
          title: u.needDirector.split('\n')[0],
          detail: `${p.name} — ${t('待 Director 决定', 'awaiting Director decision')}`, pid: p.id,
        });
      }
      const od = overdueItems(p);
      if (od.length) {
        items.push({
          icon: 'alert', color: 'var(--danger)',
          title: t(`${od.length} 个阶段逾期`, `${od.length} phases overdue`),
          detail: `${p.name} — ${t(`最长逾期 ${od[0].days} 天`, `worst ${od[0].days}d late`)}`, pid: p.id,
        });
      }
      const st = staleInfo(u, lang);
      if (st.cls === 'stale-bad' && (p.owners || []).length) {
        items.push({
          icon: 'clock', color: 'var(--warning)',
          title: t(`周报${st.txt}`, `Weekly update ${st.txt}`),
          detail: `${p.name} — ${t('负责', 'PM')} ${(p.owners || []).join(', ')}`, pid: p.id,
        });
      }
    });
    return items.slice(0, 5);
  }, [projects, me, lang, t]);

  const loads = useMemo(() => teamLoads(projects, users, rulesFor).slice(0, 5), [projects, users, rulesFor]);
  const boardList = [...active].sort((a, b) => b.created - a.created).slice(0, 6);

  return (
    <>
      <div className="kpi-grid">
        <Kpi label={t('进行中项目', 'Active Projects')} value={String(active.length)} icon="layers" tint="#2E63B7" tintBg="#e7eefb"
          delta={newThisMonth ? t(`本月新增 ${newThisMonth}`, `+${newThisMonth} this month`) : t('本月无新增', 'none new this month')} deltaColor="var(--text2)"
          onClick={() => setDrill('active')} />
        <Kpi label={t('按期率', 'On-time Rate')} value={`${onTimeRate}%`} icon="target" tint="#16865B" tintBg="#e6f2ec"
          delta={needAttention ? t(`${needAttention} 个需关注`, `${needAttention} need attention`) : t('全部按期', 'All on track')} deltaColor={needAttention ? 'var(--warning)' : 'var(--success)'}
          onClick={() => setDrill('ontime')} />
        <Kpi label={t('未解决风险', 'Open Risks')} value={String(openRisks)} icon="alert" tint="#D4483F" tintBg="#fbe9e7"
          delta={t(`本周到期 ${dueThisWeek} 项`, `${dueThisWeek} due this week`)} deltaColor={openRisks ? 'var(--danger)' : 'var(--text2)'}
          onClick={() => setDrill('risks')} />
      </div>

      {/* v2.2 workflow inbox — what needs my action right now */}
      {workflowTodos.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 20, borderColor: 'var(--bronze)' }}>
          <div className="panel-head" style={{ background: '#fbf3e6' }}>
            <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('需要我处理(工作流)', 'Waiting on me (workflow)')} <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{workflowTodos.length}</span></span>
          </div>
          {workflowTodos.slice(0, 8).map(({ p, label, labelEn }) => (
            <div key={p.id} className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }} onClick={() => openProject(p.id)}>
              <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b', flexShrink: 0 }}>{lang === 'zh' ? label : labelEn}</span>
              <div style={{ minWidth: 0 }}>
                <Ell style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }}>{p.name}</Ell>
                <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{p.client || '—'}</div>
              </div>
              <div style={{ flex: 1 }} />
              <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
            </div>
          ))}
          {workflowTodos.length > 8 && <div style={{ padding: '10px 22px', fontSize: 12, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>{t(`还有 ${workflowTodos.length - 8} 项…`, `+${workflowTodos.length - 8} more…`)}</div>}
        </div>
      )}

      {/* REQ-071:每月看的数(只有 PD / BD)—— 063 的 3 个 + 065 的 内部查出错误数 / 截止后插进来的修改 */}
      <MonthNumbers />

      {/* REQ-071:跨项目的「风险与受阻」—— 会议未开 / 破例开工(REQ-064);PM 只看到自己项目的 */}
      <RiskBoard />

      {/* REQ-063:超过 48 小时还没出 revised quotation 的修改轮(只 PD / BD 看) */}
      {isFull(me) && <RevQuoteList mode="overdue" />}
      {/* REQ-066:设计变更单超过时限还没出报价的(只 PD / BD 看) */}
      {isFull(me) && <MatQuoteList mode="overdue" />}

      {/* REQ-062:上线后新指派过负责 PM、但某个业务还没有到「可协助」的负责 PM 的项目(只 PD / BD 看,提醒不拦) */}
      {isFull(me) && capGapProjects.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 20, borderColor: '#f0d9a8' }} data-testid="cap-gap-list">
          <div className="panel-head" style={{ background: '#fbf3e6' }}>
            <span className="panel-title">⚠ {t('业务还没有到「可协助」的负责 PM', 'Services without a lead PM at “Can assist”')} <span className="badge" style={{ background: '#a8690b', color: '#fff', marginLeft: 6 }}>{capGapProjects.length}</span></span>
          </div>
          {capGapProjects.slice(0, 8).map((p) => (
            <div key={p.id} className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }} onClick={() => openProject(p.id)}>
              <Ell style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)', minWidth: 0 }}>{p.name}</Ell>
              <div style={{ flex: 1 }} />
              <span style={{ fontSize: 12, color: '#8a5a08' }}>{(p.capGaps || []).map((b) => bizLabel(b, lang)).join(lang === 'zh' ? '、' : ', ')}</span>
            </div>
          ))}
          {capGapProjects.length > 8 && <div style={{ padding: '10px 22px', fontSize: 12, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>{t(`还有 ${capGapProjects.length - 8} 个…`, `+${capGapProjects.length - 8} more…`)}</div>}
        </div>
      )}

      <div className="grid-2col" style={{ display: 'grid', gridTemplateColumns: '1.55fr 1fr', gap: 20, alignItems: 'start' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
          <div className="panel clip">
            <div className="panel-head">
              <span className="panel-title">{t('总览看板', 'Master Board')}</span>
              <a className="panel-link" onClick={() => go('projects')}>{t('查看全部 →', 'View all →')}</a>
            </div>
            {boardList.length === 0 && (
              <div style={{ padding: 30, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>
                {t('暂无进行中的项目 — 点右上角「新建项目」创建。', 'No active projects yet — use New Project to create one.')}
              </div>
            )}
            {boardList.map((p) => <BoardRow key={p.id} p={p} onOpen={() => openProject(p.id)} />)}
          </div>

          <div className="panel">
            <div className="panel-head">
              <span className="panel-title"><Icon name="users" style={{ color: 'var(--navy700)' }} />{t('团队负载', 'Team Allocation')}</span>
              <a className="panel-link" onClick={() => go('team')}>{t('管理 →', 'Manage →')}</a>
            </div>
            <div style={{ padding: '8px 22px 16px' }}>
              {loads.length === 0 && <div style={{ padding: 18, color: 'var(--text2)', fontSize: 13 }}>{t('暂无 PM / 成员数据。', 'No PM / member data yet.')}</div>}
              {loads.map((a) => (
                <div key={a.name} style={{ display: 'grid', gridTemplateColumns: '150px 1fr 66px', gap: 14, alignItems: 'center', padding: '11px 0', borderBottom: '1px solid var(--row-line2)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <Avatar name={a.name} size={30} />
                    <div style={{ minWidth: 0 }}>
                      <Ell style={{ fontSize: 13, fontWeight: 600 }}>{a.name}</Ell>
                      <div style={{ fontSize: 11, color: 'var(--text2)' }}>{a.isPM ? t('项目经理', 'Project Manager') : t('制作', 'Production')}</div>
                    </div>
                  </div>
                  <ProgressBar pct={a.load} color={healthColor(a.load)} />
                  <div className="tnum" style={{ fontSize: 12, color: 'var(--text2)', textAlign: 'right' }}>{a.activeProjects.length} {t('项目', 'proj')}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
          <div className="panel clip">
            <div className="panel-head">
              <span className="panel-title">{t('我的待办', 'My Tasks')}</span>
              <a className="panel-link" onClick={() => go('mytasks')}>{t('全部 →', 'All →')}</a>
            </div>
            {myTasks.length === 0 && <div style={{ padding: 24, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>✓ {t('暂无待办', 'Nothing open')}</div>}
            {myTasks.map((tk, i) => (
              <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '13px 22px', borderBottom: '1px solid var(--row-line2)' }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: tk.over ? 'var(--danger)' : tk.status === 'wip' ? 'var(--info)' : '#c4d0dd' }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Ell style={{ fontSize: 13.5, fontWeight: 500 }}>{lang === 'zh' ? tk.title : tk.titleEn}</Ell>
                  <Ell style={{ fontSize: 11.5, color: 'var(--text2)' }}>{tk.project}</Ell>
                </div>
                <span className="tnum" style={{ fontSize: 12, fontWeight: 600, color: tk.over ? 'var(--danger)' : 'var(--text2)' }}>
                  {tk.due ? fmtDate(tk.due).slice(0, 6) : '—'}
                </span>
              </div>
            ))}
          </div>

          <div className="panel" style={{ padding: 22 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <span className="panel-title">{t('向上汇报', 'Director Update')}</span>
              <a className="panel-link" onClick={() => go('dupdate')}>{t('打开 →', 'Open →')}</a>
            </div>
            {directorItems.length === 0 && <div style={{ padding: '14px 0', color: 'var(--text2)', fontSize: 13 }}>✓ {t('无待决策事项或风险提示', 'No pending decisions or alerts')}</div>}
            {directorItems.map((d, i) => (
              <div key={i} style={{ display: 'flex', gap: 11, padding: '11px 0', borderTop: i ? '1px solid var(--row-line2)' : 'none', cursor: 'pointer' }}
                onClick={() => setView({ name: 'project', pid: d.pid, tab: 'overview', pkg: 0 })}>
                <span style={{ color: d.color, flexShrink: 0, marginTop: 1, display: 'flex' }}><Icon name={d.icon} size={16} /></span>
                <div style={{ minWidth: 0 }}>
                  <Ell style={{ fontSize: 13, fontWeight: 600 }}>{d.title}</Ell>
                  <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 1 }}>{d.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* REQ-011: KPI drill-down modal */}
      {drill && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) setDrill(null); }}>
          <div className="modal" style={{ maxWidth: 620 }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
              <h2 style={{ margin: 0 }}>
                {drill === 'active' ? t('进行中项目', 'Active Projects') : drill === 'ontime' ? t('按期情况', 'On-time detail') : t('未解决风险', 'Open Risks')}
              </h2>
              <div style={{ flex: 1 }} />
              <button className="btn-line sm" onClick={() => setDrill(null)}>{t('关闭', 'Close')}</button>
            </div>
            <div className="msub" style={{ marginBottom: 10 }}>{t('点任一条进入对应项目。', 'Click a row to open its project.')}</div>

            {drill !== 'risks' && (
              <>
                {(drill === 'ontime' ? [...active].sort((a, b) => (projectHealth(a) === 'ok' ? 1 : 0) - (projectHealth(b) === 'ok' ? 1 : 0)) : active).map((p) => {
                  const h = projectHealth(p);
                  const sp = schedProgress(p);
                  return (
                    <div key={p.id} className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '11px 8px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
                      onClick={() => { setDrill(null); openProject(p.id); }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Ell style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }}>
                          {p.name}
                        </Ell>
                        <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{p.client || '—'} · {(p.owners || [])[0] || t('未指派', 'unassigned')} · {sp.pct}%</div>
                      </div>
                      <Pill m={HM[h]} />
                    </div>
                  );
                })}
                {active.length === 0 && <div style={{ padding: 20, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('暂无进行中项目。', 'No active projects.')}</div>}
              </>
            )}

            {drill === 'risks' && (
              <>
                {/* 0922 变更单:项目名靠左加粗当重点,问题(环节 / 阶段)退到第二行,
                    逾期标签靠右;整条按逾期天数从多到少排,受阻的(没有天数)垫底。
                    以前主行是任务名、项目名夹在第二行的一串文字里 —— 一屏十几条
                    全是「工厂验看/审阅」这种通用环节名,扫不出是哪个项目在出事。 */}
                {riskRows.map((it) => (
                  <div key={it.key} className="row-hover" data-testid="risk-row"
                    style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '11px 8px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
                    onClick={() => { setDrill(null); openProject(it.pid); }}>
                    <span style={{ width: 8, height: 8, borderRadius: 4, background: it.color, flexShrink: 0 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Ell style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)' }}>
                        {it.project}
                      </Ell>
                      <Ell style={{ fontSize: 11.5, color: 'var(--text2)' }}>{it.issue}</Ell>
                    </div>
                    <span className="badge" style={{ background: it.days != null ? '#fbe0e0' : '#fbf0dc', color: it.days != null ? 'var(--danger)' : '#a8690b', flexShrink: 0 }}>
                      {it.days != null ? t(`逾期 ${it.days} 天`, `${it.days}d overdue`) : t('受阻', 'Blocked')}
                    </span>
                    <Icon name="back" size={14} style={{ transform: 'rotate(180deg)', color: 'var(--text2)', flexShrink: 0 }} />
                  </div>
                ))}
                {riskRows.length === 0 && <div style={{ padding: 20, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>✓ {t('暂无未解决风险。', 'No open risks.')}</div>}
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Kpi({ label, value, icon, tint, tintBg, delta, deltaColor, onClick }: {
  label: string; value: string; icon: string; tint: string; tintBg: string; delta: string; deltaColor: string; onClick?: () => void;
}) {
  const { t } = useLang();
  return (
    <div className="kpi" onClick={onClick} role={onClick ? 'button' : undefined}
      style={onClick ? { cursor: 'pointer' } : undefined} title={onClick ? t('点击查看明细', 'Click for details') : undefined}>
      <div className="kpi-top">
        <div className="kpi-label">{label}</div>
        <span className="kpi-icon" style={{ background: tintBg, color: tint }}><Icon name={icon} size={18} /></span>
      </div>
      <div className="kpi-value tnum">{value}</div>
      <div className="kpi-delta" style={{ color: deltaColor }}>{delta}</div>
    </div>
  );
}

function BoardRow({ p, onOpen }: { p: Project; onOpen: () => void }) {
  const { t } = useLang();
  const sp = schedProgress(p);
  const h = projectHealth(p);
  const pm = (p.owners || [])[0];
  const stage = projStage(p);
  const stageLabel = {
    presales: t('售前', 'Presales'), handover: t('交接', 'Handover'), progress: t('进行中', 'Production'),
    complete: t('完成', 'Complete'), invoice: t('收尾', 'Invoice'),
  }[stage];
  return (
    <div
      className="row-hover"
      onClick={onOpen}
      style={{ display: 'grid', gridTemplateColumns: 'minmax(150px,1.7fr) 34px minmax(90px,1.1fr) 108px', gap: 16, alignItems: 'center', padding: '15px 22px', borderBottom: '1px solid var(--row-line)', cursor: 'pointer' }}
    >
      <div style={{ minWidth: 0 }}>
        <Ell style={{ fontSize: 14.5, fontWeight: 600, color: 'var(--navy900)' }}>{p.name}</Ell>
        <Ell style={{ fontSize: 12.5, color: 'var(--text2)' }}>
          {p.client || '—'} · {stageLabel} · {t('交付', 'Del')} {p.delivery ? fmtDate(new Date(p.delivery + 'T00:00:00')).slice(0, 6) : '—'}
        </Ell>
      </div>
      <div>{pm ? <Avatar name={pm} size={30} /> : <span style={{ color: 'var(--text2)', fontSize: 12 }}>—</span>}</div>
      <ProgressBar pct={sp.pct} color={svcColor(p.services[0])} />
      <div style={{ justifySelf: 'end' }}><Pill m={HM[h]} /></div>
    </div>
  );
}
