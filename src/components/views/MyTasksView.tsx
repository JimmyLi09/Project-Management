'use client';

import { stageNo } from '@/lib/train';
import { pendingMine } from '@/lib/place093';
import { countN100, queueRest } from '@/lib/notice100';
import { Lines100, set100, useNotice100 } from '../Notice100';
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import {
  fmtDate, parseISO, projectHealth,
  projStage, schedProgress, todayMid,
} from '@/lib/project';
import { myTasks, withinWeek, WEEK_DAYS, type MyTask } from '@/lib/myTasks';
import { canEditPrices, canRowEdit } from '@/lib/permissions';
import type { CaseRow } from '@/server/avdb';
import { presetCaseFilter } from './AvCasesView';
import { STAGES, stageColor, stageIdx, svcName } from '@/lib/templates';
import { useLang } from '@/lib/i18n';
import { Avatar, Ell, HM, Icon, Pill, TM } from '../ui';
import type { Project } from '@/lib/types';
import RevQuoteList from '../RevQuoteList';
import { CoachTodos } from '../Coach080';
import { ExtraTodos } from './training/Extra087';
import { PlanTodos } from './training/Plan092';
import { FixTodos } from './training/Fix095';
import { KbRereadTodos } from './Kb097';
import { MatQuoteList, MatTodos, MeetingTodos, RoundTodos, TeamTrainTodos } from '../RiskBoard';
import Kpi070Todos from './Kpi070Todos';
import { NudgeTodos, WaitingOnMe } from '../MyQueue';
import { WeeklyTodos } from '../Weekly076';
import { blockReason, gateEnforced, missingMeetings } from '@/lib/meetings';

const GRID = '24px 1fr 104px 92px 32px';

const daysLeftOf = (iso: string | null) => {
  const d = parseISO(iso);
  return d ? Math.round((d.getTime() - todayMid().getTime()) / 86_400_000) : null;
};

export default function MyTasksView() {
  const { projects, me, dispatch, openProject, setView, setToast, meetingRules, since064 } = useStore();
  const { lang, t } = useLang();
  /* REQ-064:这一行是「未开始 → 完成」而它卡的会议还没记录 → 返回原因(空 = 可以勾) */
  const gateWhy = (x: MyTask) => {
    const pk = x.p.packages[x.pi];
    if (!pk || x.r.status === 'wip' || x.r.status === 'done' || !gateEnforced(x.p, pk, since064)) return '';
    const miss = missingMeetings(x.p, pk, x.i, meetingRules);
    return miss.length ? blockReason(miss, lang) : '';
  };
  /* REQ-052:只显示「已逾期」「本周内」两组;去掉「全部 / 进行中」和年份筛选,只留按项目搜索 */
  const [q, setQ] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const t0 = todayMid();

  /* 侧栏数字也是这个函数(App.tsx),两边永远一致 */
  const items = useMemo(() => myTasks(projects, me), [projects, me]);
  const overdueN = items.filter((x) => x.group === 'overdue').length;
  const weekN = items.length - overdueN;
  const needle = q.trim().toLowerCase();
  const shown = needle ? items.filter((x) => x.p.name.toLowerCase().includes(needle) || (x.p.client || '').toLowerCase().includes(needle)) : items;
  const groups: { key: MyTask['group']; title: string; rows: MyTask[] }[] = [
    { key: 'overdue', title: t('已逾期', 'Overdue'), rows: shown.filter((x) => x.group === 'overdue') },
    { key: 'week', title: t(`本周内（今天起 ${WEEK_DAYS} 天）`, `This week (next ${WEEK_DAYS} days)`), rows: shown.filter((x) => x.group === 'week') },
  ];

  const selP = sel ? projects.find((p) => p.id === sel) || null : null;

  /* AV-014 §7:保修 30 天内到期的屏 —— 提醒 BD 联系客户续保 / 售后回访。
     给能编辑历史案例的人(PD / BD)看;数据来自案例库,口径与那一页的
     「30 天内到期」筛选同一个(服务端同一段 SQL)。读不到就不显示,不挡待办。 */
  const [expiring, setExpiring] = useState<CaseRow[]>([]);
  const [expiringTotal, setExpiringTotal] = useState(0);
  /* 这一轮已经联系过客户的,收起来放一行,可展开撤销 */
  const [contacted, setContacted] = useState<CaseRow[]>([]);
  const [showContacted, setShowContacted] = useState(false);
  const loadExpiring = React.useCallback(() => {
    if (!canEditPrices(me)) return;
    const get = (c: string) => fetch(`/api/av/cases?warranty=soon&contacted=${c}&sort=expire&dir=asc`)
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    /* REQ-052:和待办同一个时间范围 —— 已过期没联系的 + 7 天内到期的;30 天的完整清单在历史案例里看 */
    const near = (cs: CaseRow[]) => cs.filter((c) => withinWeek(daysLeftOf(c.expire)));
    Promise.all([get('0'), get('1')]).then(([a, b]) => {
      if (a?.cases) { const n = near(a.cases); setExpiring(n); setExpiringTotal(n.length); }
      if (b?.cases) setContacted(near(b.cases));
    });
  }, [me]);
  useEffect(() => { loadExpiring(); }, [loadExpiring]);
  const markContacted = async (c: CaseRow, on: boolean) => {
    const r = await fetch('/api/av/cases/remind', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ caseKey: c.caseKey, contacted: on }),
    }).catch(() => null);
    if (r?.ok) loadExpiring();
  };
  const daysLeft = daysLeftOf;
  const openExpiring = () => {
    presetCaseFilter({ warranty: ['soon'] }, { k: 'expire', dir: 'asc' });
    setView({ name: 'avlibrary', sub: 'cases' });
  };

  return (
    <>
      <TrainingReminder />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2,minmax(0,220px)) 1fr', gap: 20, marginBottom: 20, alignItems: 'center' }}>
        <div className="kpi" style={{ padding: '18px 20px' }} data-testid="tasks-overdue-n">
          <div className="kpi-label">{t('已逾期', 'Overdue')}</div>
          <div className="tnum" style={{ fontSize: 32, fontWeight: 600, color: overdueN ? 'var(--danger)' : 'var(--success)', marginTop: 6, lineHeight: 1 }}>{overdueN}</div>
        </div>
        <div className="kpi" style={{ padding: '18px 20px' }} data-testid="tasks-week-n">
          <div className="kpi-label">{t('本周内到期', 'Due this week')}</div>
          <div className="tnum" style={{ fontSize: 32, fontWeight: 600, color: 'var(--navy900)', marginTop: 6, lineHeight: 1 }}>{weekN}</div>
        </div>
        <div style={{ display: 'flex', gap: 10, justifySelf: 'end', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('一周以后的任务不显示，到时间自然出现；要看全部请去项目排期。', 'Tasks due later than a week are hidden until then — see the project schedule for everything.')}</span>
          <div className="searchbox" style={{ background: 'var(--card)', width: 220 }}>
            <Icon name="search" size={15} />
            <input placeholder={t('按项目搜索…', 'Search by project…')} value={q} onChange={(e) => setQ(e.target.value)} data-testid="tasks-search" />
          </div>
        </div>
      </div>

      {/* REQ-074:「等我处理」只放等自己的步骤;PD / BD 的提醒(做完这一步或 7 天后消失) */}
      <WaitingOnMe limit={6} hideEmpty />
      <NudgeTodos />
      {/* REQ-076:确认周报(负责 PM)、两周没有进展(负责 / 后备 PM) */}
      <WeeklyTodos />

      {/* REQ-071 / 064:我负责的项目里,阶段快开始了会议还没记录 → 约会议 */}
      <MeetingTodos />
      {/* REQ-071 / 065:过了意见截止时间还没汇总发确认的轮 */}
      <RoundTodos />
      {/* REQ-071 / 066:已确认的资料又来了新版本,还没选处理方式;「保持原日期」第二天客户还没回复 */}
      <MatTodos />
      {/* REQ-080:带教人 —— 填本周带教记录(周五起)、可以放手、没进步 */}
      <CoachTodos />
      {/* REQ-087:带教人 / PD / BD 新给我加的额外培训内容(只提醒一次) */}
      {/* REQ-092:我的个人计划定稿了 / 被改动了(点「知道了」消失;只在平台内) */}
      <PlanTodos />
      {/* REQ-095:给我 / 给我带的人加了补训(只在平台内提醒,点「知道了」消失) */}
      <FixTodos />
      <ExtraTodos />
      {/* REQ-097:知识库文档改版了,请重读(打开过新版后自动消失) */}
      <KbRereadTodos />
      {/* REQ-069:团队培训规划的负责人 —— 待回复的要求、要交的每月反馈、每季度第一周向 WB 讲进展和计划 */}
      <TeamTrainTodos />
      {/* REQ-070:项目结束评分卡、Sales 的季度反馈、晋级提示 */}
      <Kpi070Todos />

      {/* REQ-063:修改轮标成应收费 → 这个项目的 Sales(没记 Sales 时所有 Sales)48 小时内出 revised quotation */}
      {me.role === 'sales' && <RevQuoteList mode="sales" />}
      {/* REQ-066:设计变更「另开变更单收费」→ Sales 48 小时内出 revised quotation */}
      {me.role === 'sales' && <MatQuoteList mode="sales" />}

      {(expiring.length > 0 || contacted.length > 0) && (
        <div className="panel clip" style={{ marginBottom: 18, borderColor: 'var(--warning)' }} data-testid="warranty-remind">
          <div className="panel-head" style={{ background: '#fdf6e9' }}>
            <span className="panel-title"><Icon name="alert" style={{ color: 'var(--warning)' }} />
              {t('保修 7 天内到期 · 联系客户续保 / 回访', 'Warranty expiring within 7 days · contact the client')}
              <span className="badge" style={{ background: 'var(--warning)', color: '#fff', marginLeft: 6 }}>{expiringTotal}</span>
            </span>
            <button className="btn-line" style={{ padding: '3px 10px', fontSize: 12 }} onClick={openExpiring}>
              {t('在历史案例里看全部', 'Open in past projects')}
            </button>
          </div>
          {expiring.length === 0 && (
            <div style={{ padding: '11px 20px', borderTop: '1px solid var(--row-line)', fontSize: 12.5, color: 'var(--success)' }}>
              {t('7 天内到期的屏都已联系过。', 'Every screen expiring within 7 days has been followed up.')}
            </div>
          )}
          {expiring.slice(0, 6).map((c) => {
            const d = daysLeft(c.expire);
            return (
              <div key={c.caseKey} className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
                onClick={openExpiring}>
                <span className="badge" style={{ background: '#fdf0da', color: 'var(--warning)', flexShrink: 0 }}>
                  {d === 0 ? t('今天到期', 'expires today') : t(`${d} 天后到期`, `in ${d}d`)}
                </span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{c.name}</Ell>
                  <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>
                    {c.client || '—'}
                    {c.widthMm && c.heightMm ? ` · ${Math.round(c.widthMm)} × ${Math.round(c.heightMm)} mm` : ''}
                    {` · ${t('到期', 'expires')} ${fmtDate(parseISO(c.expire))}`}
                  </div>
                </div>
                <button className="btn-line" style={{ padding: '3px 10px', fontSize: 12, flexShrink: 0 }} data-testid="mark-contacted"
                  title={t('联系过客户后点这里,这一轮到期就不再提醒', 'Click once the client has been contacted; no more reminders for this expiry')}
                  onClick={(e) => { e.stopPropagation(); markContacted(c, true); }}>
                  {t('已联系', 'Contacted')}
                </button>
                <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
              </div>
            );
          })}
          {contacted.length > 0 && (
            <div style={{ borderTop: '1px solid var(--row-line)', padding: '8px 20px', fontSize: 12 }}>
              <button onClick={() => setShowContacted(!showContacted)} data-testid="toggle-contacted"
                style={{ border: 0, background: 'none', color: 'var(--text2)', cursor: 'pointer', font: 'inherit', padding: 0 }}>
                {showContacted ? '▾ ' : '▸ '}{t(`另有 ${contacted.length} 块本轮已联系`, `${contacted.length} more already contacted`)}
              </button>
              {showContacted && contacted.map((c) => (
                <div key={c.caseKey} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0 0 14px', color: 'var(--text2)' }}>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    {c.name} · {t('到期', 'expires')} {fmtDate(parseISO(c.expire))} · {c.contactedBy} {c.contactedAt ? fmtDate(new Date(c.contactedAt)) : ''}
                  </span>
                  <button className="btn-line" style={{ padding: '1px 8px', fontSize: 11.5 }} onClick={() => markContacted(c, false)}>
                    {t('撤销', 'Undo')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* task list (left) + project info panel (right) */}
      <div className="grid-2col" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.7fr) minmax(260px,1fr)', gap: 18, alignItems: 'start' }}>
        <div className="panel clip">
          <div className="table-head" style={{ display: 'grid', gridTemplateColumns: GRID, gap: 12 }}>
            <div /><div>{t('任务', 'Task')}</div><div>{t('到期', 'Due')}</div><div>{t('状态', 'Status')}</div><div />
          </div>
          {shown.length === 0 && (
            <div style={{ padding: 34, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }} data-testid="tasks-empty">
              ✓ {needle ? t('没有匹配的待办。', 'No matching tasks.') : t('没有逾期或一周内到期的任务。', 'Nothing overdue or due this week.')}
              {me.role === 'member' ? t('(成员只看被指派👤给自己的任务)', ' (Members see only tasks assigned 👤 to them.)') : ''}
            </div>
          )}
          {groups.filter((g) => g.rows.length).map((g) => (<React.Fragment key={g.key}>
          <div style={{ padding: '8px 18px', fontSize: 11.5, fontWeight: 700, color: g.key === 'overdue' ? 'var(--danger)' : 'var(--text2)', background: 'var(--hover-bg)', borderBottom: '1px solid var(--row-line)' }} data-testid={`tasks-group-${g.key}`}>
            {g.title} · {g.rows.length}
          </div>
          {g.rows.map((x) => {
            const over = x.group === 'overdue';
            const xi = `${x.p.id}-${x.pi}-${x.i}`;
            const rowEd = canRowEdit(me, x.p, x.r);
            const active = sel === x.p.id;
            return (
              <div key={xi} className="row-hover" style={{
                display: 'grid', gridTemplateColumns: GRID, gap: 12, alignItems: 'center',
                padding: '13px 18px', borderBottom: '1px solid var(--row-line)',
                borderLeft: `3px solid ${active ? 'var(--navy700)' : over ? 'var(--danger)' : 'transparent'}`,
                background: active ? 'var(--hover-bg)' : undefined,
              }}>
                {/* REQ-064:对应的会议没记录,这个阶段不能在这里勾成完成(原因写在提示里) */}
                <button className={`ckbox ${rowEd && !gateWhy(x) ? '' : 'locked'}`} title={gateWhy(x) || undefined} data-testid="task-ck" data-locked={gateWhy(x) ? '1' : '0'}
                  onClick={rowEd && !gateWhy(x) ? () => dispatch(x.p.id, { type: 'toggleDone', pkg: x.pi, idx: x.i }, { onError: (m) => setToast(`⚠ ${m}`) }) : gateWhy(x) ? () => setToast(`🔒 ${gateWhy(x)}`) : undefined} />
                <div style={{ minWidth: 0, cursor: 'pointer' }} onClick={() => setSel(x.p.id)}>
                  <Ell style={{ fontSize: 13, fontWeight: 500, display: 'flex', alignItems: 'center', gap: 6 }}>
                    {x.r.assignee && <Avatar name={x.r.assignee} size={20} />}
                    {lang === 'zh' ? x.r.task : x.r.taskEn || x.r.task}
                  </Ell>
                  <Ell style={{ fontSize: 11, color: 'var(--text2)' }}>
                    {x.p.name}{x.p.packages.length > 1 ? ` · ${svcName(x.svc, lang)}` : ''}
                  </Ell>
                </div>
                <div className="tnum" style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 500, color: over ? 'var(--danger)' : 'var(--text2)' }}>
                  {over && <Icon name="alert" size={12} />}
                  {fmtDate(x.d.end).slice(0, 6)}
                  {over && <span style={{ fontSize: 11 }} data-testid="tasks-overdue-days">{t(`逾期 ${x.overdueDays} 天`, `${x.overdueDays}d over`)}</span>}
                </div>
                <div><Pill m={TM[x.r.status]} /></div>
                <button aria-label="Open project" onClick={() => openProject(x.p.id)}
                  style={{ width: 28, height: 28, borderRadius: 7, border: '1px solid var(--border)', background: 'var(--card)', color: 'var(--text2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="edit" size={12} />
                </button>
              </div>
            );
          })}
          </React.Fragment>))}
        </div>

        {/* right: selected project info (REQ-004 #15/#7) */}
        <ProjectInfoPanel p={selP} onOpen={openProject} />
      </div>
    </>
  );
}

function ProjectInfoPanel({ p, onOpen }: { p: Project | null; onOpen: (id: string) => void }) {
  const { t, lang } = useLang();
  const t0 = todayMid();
  if (!p) {
    return (
      <div className="panel" style={{ padding: 26, textAlign: 'center', color: 'var(--text2)', fontSize: 12.5, position: 'sticky', top: 12 }}>
        {t('点选左侧任务,在此查看所属项目信息。', 'Select a task to see its project here.')}
      </div>
    );
  }
  const stage = projStage(p);
  const done = stage === 'complete' || stage === 'invoice';
  const h = done ? 'completed' : projectHealth(p);
  const sp = schedProgress(p);
  const del = parseISO(p.delivery);
  const daysLeft = del ? Math.round((del.getTime() - t0.getTime()) / 86400000) : null;
  const st = STAGES[stageIdx(stage)];
  const Row = ({ k, v }: { k: string; v: React.ReactNode }) => (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '7px 0', borderTop: '1px solid var(--row-line)', fontSize: 12.5 }}>
      <span style={{ color: 'var(--text2)' }}>{k}</span><span style={{ fontWeight: 500, textAlign: 'right' }}>{v}</span>
    </div>
  );
  return (
    <div className="panel" style={{ padding: '16px 18px', position: 'sticky', top: 12 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 4 }}>
        <span style={{ fontSize: 15.5, fontWeight: 700, color: 'var(--navy900)' }}>{p.name}</span>
      </div>
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', margin: '8px 0 4px' }}>
        <span className="badge" style={{ background: 'var(--hover-bg)', color: stageColor(stage) }}><span className="bdot" style={{ background: stageColor(stage) }} />{lang === 'zh' ? st[1] : st[2]}</span>
        <Pill m={HM[h]} />
      </div>
      <div style={{ marginTop: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text2)', marginBottom: 4 }}>
          <span>{t('排期进度', 'Schedule')}</span><span className="tnum">{sp.done}/{sp.total} · {sp.pct}%</span>
        </div>
        <div style={{ height: 7, borderRadius: 4, background: 'var(--row-line)', overflow: 'hidden' }}>
          <div style={{ width: `${sp.pct}%`, height: '100%', background: 'var(--navy700)', borderRadius: 4 }} />
        </div>
      </div>
      <div style={{ marginTop: 8 }}>
        <Row k={t('客户', 'Client')} v={p.client || '—'} />
        <Row k={t('负责人', 'PM')} v={(p.owners || []).join(', ') || '—'} />
        <Row k={t('总包', 'Main Con')} v={p.parties?.mainContractor || '—'} />
        <Row k={t('交付日', 'Delivery')} v={<span className="tnum">{del ? fmtDate(del) : '—'}{daysLeft != null && <span style={{ color: daysLeft < 0 ? 'var(--danger)' : 'var(--text2)', marginLeft: 6 }}>{daysLeft < 0 ? t(`逾期 ${-daysLeft} 天`, `${-daysLeft}d over`) : t(`剩 ${daysLeft} 天`, `${daysLeft}d left`)}</span>}</span>} />
        <Row k={t('服务', 'Services')} v={p.services.map((s) => svcName(s, lang)).join(', ')} />
      </div>
      <button className="btn-navy sm" style={{ width: '100%', justifyContent: 'center', marginTop: 12 }} onClick={() => onOpen(p.id)}>
        {t('打开项目详情', 'Open project')} →
      </button>
    </div>
  );
}

/* REQ-062:培训的提醒(只在平台内)—— 学员:自己超过建议时间的关;带教人 / PD / BD:待我评估几项。点了去「新人培训」 */
function TrainingReminder() {
  const { go, setView } = useStore();
  const { lang, t } = useLang();
  /* REQ-093:我自己还没做的入职定级步骤(摸底测验、管理案例题)/ PD / BD 给我发起的管理测评 */
  const n100 = useNotice100();   // REQ-100:管理案例题等我打分 / 等我填结果 / 我自己的已打分(一人一行)
  const [r, setR] = React.useState<{ late: { zh: string; en: string; days: number }[]; queue: number; prob: { user: string; weeks: number; eng?: boolean }[]; place: { kind: 'entry' | 'review' | 'eng'; steps: ('probe' | 'case')[] }[]; fix: number; behav: number; quarter: string } | null>(null);
  React.useEffect(() => {
    let alive = true;
    fetch('/api/train').then((x) => (x.ok ? x.json() : null)).then((b) => {
      if (!alive || !b) return;
      const late = (b.mine?.stages || []).filter((s: { overdueDays: number }) => s.overdueDays > 0)
        .map((s: { def: { zh: string; en: string }; sid: string; overdueDays: number }) => ({ zh: `关 ${stageNo(s.sid)} ${s.def.zh}`, en: `Stage ${stageNo(s.sid)} ${s.def.en || s.def.zh}`, days: s.overdueDays }));
      /* REQ-068:学习期到了还没出关的新人(只有 PD / BD 拿得到)—— 等他们决定延长还是结束试用。REQ-092:每个人按自己的学习期(没有个人计划的按默认的) */
      set100(b.notice100);
      /* REQ-100:单列出来的那几条(管理案例题待打分)不再重复算在「待我评估 N 项」里 */
      /* REQ-107:工程师路径上等我做的(定级结果可以填了、交上来等签核、转正的 PD 面谈)也算进「待我评估」;学习期到了的工程师写「还没转正」 */
      setR({ late, queue: queueRest(b.queue, b.notice100) + ((b.eng?.queue || []) as { ready: boolean }[]).filter((q) => q.ready).length,
        prob: (b.probation || []).map((x: { user: string; weeks?: number; line?: string }) => ({ user: x.user, weeks: x.weeks || b.config?.exit?.weeks || 12, eng: x.line === 'eng' })), place: pendingMine(b.place?.mine || []),
        /* REQ-095:等我确认的补训建议;本季度还没打管理行为分的人(只提醒) */
        fix: (b.fix?.pending || []).length, behav: (b.fix?.behav?.due || []).length, quarter: String(b.fix?.quarter || '').replace('-', ' ') });
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const has100 = countN100(n100) > 0;
  /* 只有「我的管理案例题已打分」这一种 → 去自己的成长档案;有要评估 / 要处理的 → 照旧到「待我评估」 */
  const mineOnly = n100.scored.length > 0 && !n100.score.length && !n100.result.length && !(r && (r.queue || r.fix || r.behav || r.prob.length));
  if (!r || (!r.late.length && !r.queue && !r.prob.length && !r.place.length && !r.fix && !r.behav && !has100)) return null;
  return (
    <div className="panel" data-testid="training-reminder" style={{ padding: '10px 18px', marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', background: '#fbf3e6', borderColor: '#f0d9a8' }}>
      <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }}>🎓 {t('培训', 'Training')}</span>
      {r.late.length > 0 && <span style={{ fontSize: 12.5, color: '#98342b' }}>{t('超过建议时间:', 'Past the suggested date: ')}{r.late.map((x) => `${lang === 'zh' ? x.zh : x.en}(${t(`${x.days} 天`, `${x.days}d`)})`).join(' · ')}</span>}
      {r.place.map((x) => (
        <span key={x.kind} style={{ fontSize: 12.5, color: '#8a5a08' }} data-testid="training-place" data-kind={x.kind}>
          {/* REQ-108:工程师的关 E0 里 PD 勾选多出来的那两步 */}
          {x.kind === 'entry' ? t('入职定级还没做:', 'Placement — still to do: ') : x.kind === 'eng' ? t('关 E0 还没做:', 'Stage E0 — still to do: ') : t('管理测评还没做:', 'Management review — still to do: ')}
          {x.steps.map((k) => (k === 'probe' ? (x.kind === 'eng' ? t('SOP 基础摸底测验', 'SOP baseline quiz') : t('业务摸底测验', 'baseline quiz')) : t('管理案例题', 'management case'))).join(t('、', ', '))}
        </span>
      ))}
      <Lines100 n={n100} />
      {r.queue > 0 && <span data-testid="training-queue" data-n={r.queue} style={{ fontSize: 12.5, color: '#8a5a08' }}>{t(`待我评估 ${r.queue} 项`, `${r.queue} waiting for your assessment`)}</span>}
      {r.fix > 0 && <span style={{ fontSize: 12.5, color: '#8a5a08' }} data-testid="training-fix">{t(`补训建议待确认 ${r.fix} 条`, `${r.fix} remedial suggestion${r.fix > 1 ? 's' : ''} to confirm`)}</span>}
      {r.behav > 0 && <span style={{ fontSize: 12.5, color: '#8a5a08' }} data-testid="training-behav">{t(`${r.quarter} 还有 ${r.behav} 人没打管理行为分`, `${r.behav} ${r.behav > 1 ? 'people' : 'person'} without management behaviour scores for ${r.quarter}`)}</span>}
      {r.prob.length > 0 && <span style={{ fontSize: 12.5, color: '#98342b' }} data-testid="training-prob">{t(`学习期到了还没${r.prob.every((x) => x.eng) ? '转正' : r.prob.some((x) => x.eng) ? '出关 / 转正' : '出关'}:${r.prob.map((x) => `${x.user}(共 ${x.weeks} 周)`).join('、')} —— 请决定延长还是结束试用`, `Learning period over, not ${r.prob.every((x) => x.eng) ? 'confirmed' : r.prob.some((x) => x.eng) ? 'through / confirmed' : 'through'} yet: ${r.prob.map((x) => `${x.user} (${x.weeks} weeks)`).join(', ')} — please extend or end the probation`)}</span>}
      <div style={{ flex: 1 }} />
      {/* REQ-096:自己有要做的(超时的关、定级步骤)→ 自己的成长档案(?v=training 现在落在那里);只有要评估 / 要处理的 → 直接到「待我评估」 */}
      <button className="btn-line sm" data-testid="training-go" onClick={() => (r.late.length || r.place.length || mineOnly ? go('training') : setView({ name: 'training', sub: 'review' }))}>{t('去看看', 'Open')} →</button>
    </div>
  );
}
