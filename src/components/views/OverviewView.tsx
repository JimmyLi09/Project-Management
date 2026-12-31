'use client';

import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { fmtDate, isMyProject, overdueItems, pkgStart, planDates, projectHealth, projStage, schedProgress, todayMid } from '@/lib/project';
import { isArchivedFor, isFull } from '@/lib/permissions';
import { bizLabel } from '@/lib/train';
import { useLang } from '@/lib/i18n';
import { Ell, HM, Icon, Pill } from '../ui';
import RevQuoteList from '../RevQuoteList';
import { MatQuoteList, RiskBoard } from '../RiskBoard';
import MonthNumbers from '../MonthNumbers';
import { useMySteps, WaitingOnMe, WaitingOnOthers } from '../MyQueue';
import { Panel100, useNotice100 } from '../Notice100';
import HomeBoard from './HomeBoard';
import { homeSub104, homeTab104, type Filter104, type HomeTab104 } from '@/lib/board104';
import { OverduePanel } from '../Overdue075';
import { staleOf, useWeekly } from '../Weekly076';
import { stageCounts } from '@/lib/overdue075';

/* REQ-104:主页分两个页签 ——「项目看板」(默认;数字卡 + 3 张图,HomeBoard.tsx)和「待处理」(原来主页上要人动手的块,原样搬过来)。
   页签写在网址的 s 上:?v=overview = 项目看板,?v=overview&s=todo = 待处理 */
export default function OverviewView() {
  const { view, me, setView } = useStore();
  const { t } = useLang();
  const tab: HomeTab104 = homeTab104(view.name === 'overview' ? view.sub : undefined);
  /* 「待处理」上的红色数字 = 等我处理的条数:「等我处理」那一块 + REQ-100「培训 · 等我处理」那一块(只读账号没有这两块) */
  const steps = useMySteps();
  const n100 = useNotice100();
  const nTodo = me.role === 'viewer' ? 0 : steps.length + n100.score.length + n100.result.length;
  /* 看板的筛选放在这一层:切到「待处理」再切回来还在 */
  const [f, setF] = useState<Filter104>({});
  const goTab = (k: HomeTab104) => { if (k !== tab) setView({ name: 'overview', ...(homeSub104(k) ? { sub: homeSub104(k) } : {}) }); };
  return (
    <>
      <div className="detail-tabs home-tabs" role="tablist" data-testid="home-tabs" data-tab={tab}>
        <button role="tab" aria-selected={tab === 'board'} className={`detail-tab ${tab === 'board' ? 'active' : ''}`} data-testid="home-tab-board" onClick={() => goTab('board')}>
          {t('项目看板', 'Project board')}
        </button>
        <button role="tab" aria-selected={tab === 'todo'} className={`detail-tab ${tab === 'todo' ? 'active' : ''}`} data-testid="home-tab-todo" onClick={() => goTab('todo')}>
          {t('待处理', 'Needs action')}
          {nTodo > 0 && <span className="badge tnum home-tab-n" data-testid="home-todo-n" title={t(`等我处理 ${nTodo} 条`, `${nTodo} waiting on me`)}>{nTodo}</span>}
        </button>
      </div>
      {tab === 'board' ? <HomeBoard f={f} setF={setF} /> : <HomeTodo />}
    </>
  );
}

/* 「待处理」页签:原来主页上的块,顺序、内容、权限都没变(少的只有搬去看板的「进行中项目」卡、总览看板、团队负载) */
function HomeTodo() {
  const { projects, me, setView, go, openProject } = useStore();
  const { lang, t } = useLang();
  const t0 = todayMid();
  /* REQ-011: which KPI is drilled open (null = none) */
  const [drill, setDrill] = useState<null | 'ontime'>(null);

  /* Overview is personalised: PM/member see their own projects; PD/BD/Sales see all (A5) */
  const active = useMemo(
    () => projects.filter((p) => { if (isArchivedFor(p, me) || !isMyProject(p, me)) return false; const s = projStage(p); return s !== 'complete' && s !== 'invoice'; }),
    [projects, me],
  );
  const capGapProjects = useMemo(() => projects.filter((p) => !isArchivedFor(p, me) && (p.capGaps || []).length > 0), [projects, me]);

  const healths = active.map((p) => projectHealth(p));
  const onTimeRate = active.length ? Math.round((healths.filter((h) => h === 'ok').length / active.length) * 100) : 100;
  const needAttention = healths.filter((h) => h !== 'ok').length;

  /* REQ-075:「未解决风险」改名「逾期未更新的阶段」—— 大数字 = 逾期 + 受阻(忽略过的不算;一个阶段只算一次),本周到期是参考数 */
  const sc = useMemo(() => stageCounts(active), [active]);
  const seeOverdue = isFull(me) || me.role === 'pm';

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

  const wk = useWeekly();   // REQ-076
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
      /* REQ-076:按「确认」算;不需要周报的项目不算 */
      const st = staleOf(wk.byPid.get(p.id), Date.now(), t);
      if (st.cls === 'stale-bad' && (p.owners || []).length) {
        items.push({
          icon: 'clock', color: 'var(--warning)',
          title: t(`周报：${st.txt}`, `Weekly update: ${st.txt}`),
          detail: `${p.name} — ${t('负责', 'PM')} ${(p.owners || []).join(', ')}`, pid: p.id,
        });
      }
    });
    return items.slice(0, 5);
  }, [projects, me, lang, t, wk.byPid]);

  return (
    <div data-testid="home-todo">
      {/* REQ-104:「进行中项目」那张卡的数搬到「项目看板」的「正式项目 · 进行中 n」;这里留两张 */}
      <div className="kpi-grid two">
        {/* REQ-075:按期率的数字和算法不变;下面一行写清楚它算的是什么(JM 1203:不是交付准时率) */}
        <Kpi label={t('按期率', 'On-time Rate')} value={`${onTimeRate}%`} icon="target" tint="#16865B" tintBg="#e6f2ec" testid="kpi-ontime"
          delta={t(`没有逾期、受阻、临近冻结点的项目占比 · ${sc.withOver} 个项目有逾期阶段`, `Share with nothing overdue, blocked or near a freeze point · ${sc.withOver} project${sc.withOver === 1 ? ' has' : 's have'} overdue stages`)}
          deltaColor={needAttention ? 'var(--warning)' : 'var(--success)'}
          onClick={() => setDrill('ontime')} />
        <Kpi label={t('逾期未更新的阶段', 'Overdue / not-updated stages')} value={String(sc.total)} icon="alert" tint="#D4483F" tintBg="#fbe9e7" testid="kpi-overdue"
          delta={t(`计划已过、没标完成 ${sc.over} · 受阻 ${sc.block} · 本周到期 ${sc.dueWeek}`, `past plan, not done ${sc.over} · blocked ${sc.block} · due this week ${sc.dueWeek}`)} deltaColor={sc.total ? 'var(--danger)' : 'var(--text2)'}
          onClick={seeOverdue ? () => document.getElementById('overdue-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' }) : undefined} />
      </div>

      {/* REQ-074:「等我处理」只放等自己的步骤(原「需要我处理(工作流)」);PD / BD 另有「等别人 · 我可以代办」(默认收起) */}
      <WaitingOnMe />
      {/* REQ-100:有人交了管理案例题等我打分 / 等我填结果(没有就不画) */}
      <Panel100 />
      <WaitingOnOthers />
      {/* REQ-075:逾期未更新的阶段(替换原来点卡片弹出的「未解决风险」列表);PD / BD 按 PM / 项目分组,PM 只看自己的 */}
      <OverduePanel active={active} />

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

      {/* REQ-104:「总览看板」「团队负载」搬到「项目看板」页签;这里是「我的待办」「向上汇报」两块并排 */}
      <div className="grid-2col" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, alignItems: 'start' }}>
          <div className="panel clip" data-testid="home-mytasks">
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

          <div className="panel" style={{ padding: 22 }} data-testid="home-dupdate">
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

      {/* REQ-011: KPI drill-down modal */}
      {drill && (
        <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) setDrill(null); }}>
          <div className="modal" style={{ maxWidth: 620 }}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
              <h2 style={{ margin: 0 }}>{t('按期情况', 'On-time detail')}</h2>
              <div style={{ flex: 1 }} />
              <button className="btn-line sm" onClick={() => setDrill(null)}>{t('关闭', 'Close')}</button>
            </div>
            <div className="msub" style={{ marginBottom: 10 }}>{t('点任一条进入对应项目。', 'Click a row to open its project.')}</div>

            {(
              <>
                {[...active].sort((a, b) => (projectHealth(a) === 'ok' ? 1 : 0) - (projectHealth(b) === 'ok' ? 1 : 0)).map((p) => {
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

          </div>
        </div>
      )}
    </div>
  );
}

function Kpi({ label, value, icon, tint, tintBg, delta, deltaColor, onClick, testid }: {
  label: string; value: string; icon: string; tint: string; tintBg: string; delta: string; deltaColor: string; onClick?: () => void; testid?: string;
}) {
  const { t } = useLang();
  return (
    <div className="kpi" onClick={onClick} role={onClick ? 'button' : undefined} data-testid={testid}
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
