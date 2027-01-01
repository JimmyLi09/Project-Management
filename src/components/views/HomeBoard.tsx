'use client';

/* ===== REQ-104 · 主页「项目看板」页签:筛选 → 6 张数字卡 → 点卡片展开的项目列表 → 3 张图 → 总览看板 + 团队负载 =====
   数全部现算(lib/board104.ts),不调接口、不存东西。颜色和文字用平台现有的健康度(HM);
   每个状态都有图标 + 文字,不只靠颜色;每张图有悬停 / 键盘焦点提示,也可以切成同样数字的表格。 */
import React, { useMemo, useState } from 'react';
import { useGone, useStore } from '../store';
import { isGoneKey } from '@/lib/gone088';
import { fmtDate, isMyProject, projectHealth, projStage, schedProgress } from '@/lib/project';
import { teamLoads } from '@/lib/alloc';
import { isArchivedFor } from '@/lib/permissions';
import { svcColor, svcName } from '@/lib/templates';
import { useLang } from '@/lib/i18n';
import { Avatar, Ell, healthColor, HM, Icon, Pill, ProgressBar } from '../ui';
import type { Project } from '@/lib/types';
import {
  board104, canFilterPm104, daysText104, filter104, filterOptions104, hasFilter104, H_ORDER_104, listRows104, pct104,
  scope104, scopeKind104, segLabel104, STAGE_ORDER_104,
  type Filter104, type HKey104, type Pick104, type Row104,
} from '@/lib/board104';

/* 图里每种健康度的填充色和段上文字的颜色。预警、逾期、正常用 HM 的主色;
   「已完成」用浅一级的灰:HM 的灰和绿色深浅太接近,挨在一条上分不开(色差检查过,见落地说明) */
const HV: Record<HKey104, { icon: string; fill: string; ink: string }> = {
  completed: { icon: 'flag', fill: '#9AA6B2', ink: '#0b0b0b' },
  ok: { icon: 'checkSm', fill: HM.ok.dot, ink: '#ffffff' },
  risk: { icon: 'alert', fill: HM.risk.dot, ink: '#0b0b0b' },
  over: { icon: 'clock', fill: HM.over.dot, ink: '#ffffff' },
};

/* 健康度的小图标(图标 + 底色;旁边一定跟着文字) */
/* solid = 用图里那一段的填充色做底(图例用它:一个标记同时带颜色和图标) */
export function HealthIcon({ k, size = 20, solid = false }: { k: HKey104; size?: number; solid?: boolean }) {
  return (
    <span className="hb-ico" aria-hidden="true" style={{ width: size, height: size, background: solid ? HV[k].fill : HM[k].bg, color: solid ? HV[k].ink : HM[k].fg }}>
      <Icon name={HV[k].icon} size={Math.round(size * 0.62)} />
    </span>
  );
}

interface Tip { value: string; label: string; x: number; y: number }

export default function HomeBoard({ f, setF }: { f: Filter104; setF: (f: Filter104) => void }) {
  const { projects, me, go, openProject, setView } = useStore();
  const { lang, t } = useLang();
  const { gone } = useGone();
  const [pick, setPick] = useState<Pick104 | null>(null);
  const [asTable, setAsTable] = useState<{ c1?: boolean; c2?: boolean; c3?: boolean }>({});
  const [tip, setTip] = useState<Tip | null>(null);

  const scope = useMemo(() => scope104(projects, me), [projects, me]);
  const opts = useMemo(() => filterOptions104(scope, gone), [scope, gone]);
  const canPm = canFilterPm104(me);
  /* 选过的人 / 业务后来不在范围里了(项目被归档、转交)→ 当作没选,不让页面停在一个空的筛选上 */
  const fx: Filter104 = { pm: canPm && f.pm && opts.pms.includes(f.pm) ? f.pm : undefined, svc: f.svc && opts.svcs.includes(f.svc) ? f.svc : undefined };
  const list = useMemo(() => filter104(scope, { pm: fx.pm, svc: fx.svc }), [scope, fx.pm, fx.svc]);
  const b = useMemo(() => board104(list), [list]);
  const hName = (k: HKey104) => (lang === 'zh' ? HM[k].zh : HM[k].label);
  const filtered = hasFilter104(fx);

  /* 悬停 / 键盘焦点的提示:数在前、名字在后 */
  const tipOn = (value: string, label: string) => ({
    tabIndex: 0,
    'aria-label': `${label}: ${value}`,
    onMouseEnter: (e: React.MouseEvent) => setTip({ value, label, x: e.clientX, y: e.clientY }),
    onMouseMove: (e: React.MouseEvent) => setTip({ value, label, x: e.clientX, y: e.clientY }),
    onMouseLeave: () => setTip(null),
    onFocus: (e: React.FocusEvent) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setTip({ value, label, x: r.left + Math.min(r.width / 2, 120), y: r.top }); },
    onBlur: () => setTip(null),
  });
  const nProj = (n: number) => t(`${n} 个`, `${n} project${n === 1 ? '' : 's'}`);
  const nStage = (n: number) => t(`${n} 个阶段`, `${n} stage${n === 1 ? '' : 's'}`);
  const pmOf = (p: Project) => (p.owners || []).join(lang === 'zh' ? '、' : ', ') || t('未指派', 'unassigned');
  const svcOf = (p: Project) => (p.services || []).map((k) => svcName(k, lang)).join(' · ');
  const toggle = (k: 'c1' | 'c2' | 'c3') => (
    <button className="btn-line sm hb-tv" data-testid={`hb-toggle-${k}`} aria-pressed={!!asTable[k]} onClick={() => setAsTable({ ...asTable, [k]: !asTable[k] })}>
      {asTable[k] ? t('看图', 'Chart') : t('看表格', 'Table')}
    </button>
  );
  const empty = <div className="hb-empty" data-testid="hb-empty">{t('还没有项目', 'No projects yet')}</div>;

  /* ---------- 数字卡 ---------- */
  const card = (k: Pick104, label: React.ReactNode, value: number, sub: string) => {
    const on = pick === k;
    return (
      <div key={k} className={`kpi hb-card ${on ? 'on' : ''}`} role="button" tabIndex={0} aria-expanded={on} data-testid={`hb-card-${k}`} data-n={value}
        title={t('点一下看是哪些项目,再点一下收起', 'Click to list these projects; click again to collapse')}
        onClick={() => setPick(on ? null : k)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPick(on ? null : k); } }}>
        <div className="hb-card-lb">{label}</div>
        <div className="kpi-value hb-card-v">{value}</div>
        <div className="kpi-delta" data-testid={`hb-card-sub-${k}`}>{sub}</div>
      </div>
    );
  };
  const picked: Row104[] = pick ? listRows104(b, pick) : [];
  const stMax = Math.max(b.stages.done, b.stages.wip, b.stages.todo, b.stages.over, 1);
  const stName: Record<(typeof STAGE_ORDER_104)[number], string> = {
    done: t('已完成', 'Done'), wip: t('进行中(含受阻)', 'In progress (incl. blocked)'), todo: t('未开始', 'Not started'), over: t('逾期未完成', 'Overdue, not done'),
  };

  return (
    <div data-testid="home-board">
      {/* 范围 + 筛选:一行,在卡片和图的上面,同时作用于它们 */}
      <div className="panel hb-filter" data-testid="hb-filter">
        <span className="hb-sub">{t('范围', 'Scope')}</span>
        <b data-testid="hb-scope" data-kind={scopeKind104(me)}>
          {scopeKind104(me) === 'all' ? t('全部正式项目(不含已归档)', 'All formal projects (archived not included)') : t(`${me.name} 参与的项目`, `Projects ${me.name} is on`)}
        </b>
        <span style={{ flex: 1 }} />
        {canPm && (
          <label className="hb-f">
            <span className="hb-sub">{t('负责 PM', 'Lead PM')}</span>
            <select className="in" data-testid="hb-f-pm" value={fx.pm || ''} onChange={(e) => { setPick(null); setF({ ...fx, pm: e.target.value || undefined }); }}>
              <option value="">{t('全部', 'All')}</option>
              {opts.pms.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <label className="hb-f">
          <span className="hb-sub">{t('业务', 'Service')}</span>
          <select className="in" data-testid="hb-f-svc" value={fx.svc || ''} onChange={(e) => { setPick(null); setF({ ...fx, svc: e.target.value || undefined }); }}>
            <option value="">{t('全部', 'All')}</option>
            {opts.svcs.map((k) => <option key={k} value={k}>{svcName(k, lang)}</option>)}
          </select>
        </label>
        {filtered && <button className="btn-line sm" data-testid="hb-f-clear" onClick={() => { setPick(null); setF({}); }}>{t('清除筛选', 'Clear filters')}</button>}
      </div>

      <div className="kpi-grid six hb-cards" data-testid="hb-cards">
        {card('all', t('正式项目', 'Formal projects'), b.n, t(`进行中 ${b.active}`, `${b.active} in progress`))}
        {H_ORDER_104.map((k) => card(k, <><HealthIcon k={k} />{hName(k)}</>, b.cnt[k], t(`占 ${b.share[k]}%`, `${b.share[k]}% of projects`)))}
        <div className="kpi hb-card hb-card-static" data-testid="hb-card-overall" data-done={b.stages.done} data-total={b.stages.total}>
          <div className="hb-card-lb">{t('整体进度', 'Overall progress')}</div>
          <div className="kpi-value hb-card-v">{b.overall}%</div>
          <div className="hb-meter" role="img" aria-label={t(`已完成 ${b.stages.done} / ${b.stages.total} 个阶段`, `${b.stages.done} of ${b.stages.total} stages done`)}>
            <i style={{ width: `${Math.min(100, b.overall)}%` }} />
          </div>
          <div className="kpi-delta" style={{ marginTop: 6 }}>{t(`已完成 ${b.stages.done} / ${b.stages.total} 个阶段`, `${b.stages.done} of ${b.stages.total} stages done`)}</div>
        </div>
      </div>

      {/* 点卡片展开的项目列表 */}
      {pick && (
        <div className="panel clip" style={{ marginBottom: 20 }} data-testid="hb-list" data-pick={pick} data-n={picked.length}>
          <div className="panel-head" style={{ padding: '12px 18px' }}>
            <span className="panel-title" style={{ fontSize: 14.5 }}>
              {pick === 'all' ? t('正式项目', 'Formal projects') : <><HealthIcon k={pick} />{hName(pick)}</>} · {nProj(picked.length)}
              <span className="hb-sub" style={{ fontWeight: 400 }}>{t('点一行打开项目', 'Click a row to open the project')}</span>
            </span>
            <button className="btn-line sm" data-testid="hb-list-close" onClick={() => setPick(null)}>{t('收起', 'Collapse')}</button>
          </div>
          {picked.length === 0 ? <div className="hb-empty">{t('这一类现在没有项目', 'No projects in this group')}</div> : (
            <div className="hb-scroll">
              <table className="hb-table wide">
                <thead><tr>
                  <th>{t('项目', 'Project')}</th><th>{t('负责 PM', 'Lead PM')}</th><th>{t('业务', 'Services')}</th><th>{t('健康度', 'Health')}</th>
                  <th className="num">{t('进度', 'Progress')}</th><th className="num">{t('离交付', 'To delivery')}</th>
                </tr></thead>
                <tbody>
                  {picked.map((r) => (
                    <tr key={r.p.id} className="row-hover" data-testid={`hb-row-${r.p.id}`} data-h={r.h} style={{ cursor: 'pointer' }} tabIndex={0}
                      onClick={() => openProject(r.p.id)} onKeyDown={(e) => { if (e.key === 'Enter') openProject(r.p.id); }}>
                      <td><b>{r.p.name}</b></td>
                      <td>{pmOf(r.p)}</td>
                      <td>{svcOf(r.p)}</td>
                      <td><Pill m={HM[r.h]} /></td>
                      <td className="num tnum">{r.pct}%</td>
                      <td className="num tnum" style={r.h !== 'completed' && r.days != null && r.days < 0 ? { color: 'var(--danger)', fontWeight: 600 } : undefined}>{daysText104(r, lang)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="hb-three" data-testid="hb-charts">
        {/* 图 1:健康度分布 —— 一条分成 4 段 */}
        <div className="panel hb-chart" data-testid="hb-c1">
          <div className="hb-head"><div className="hb-head-t"><h3>{t('健康度分布', 'Health distribution')}</h3></div>{toggle('c1')}</div>
          {b.n === 0 ? empty : asTable.c1 ? (
            <table className="hb-table" data-testid="hb-c1-table">
              <thead><tr><th>{t('健康度', 'Health')}</th><th className="num">{t('项目数', 'Projects')}</th><th className="num">{t('占比', 'Share')}</th></tr></thead>
              <tbody>{H_ORDER_104.map((k) => (
                <tr key={k} data-k={k}><td><span className="hb-lg1"><HealthIcon k={k} size={18} />{hName(k)}</span></td><td className="num tnum">{b.cnt[k]}</td><td className="num tnum">{b.share[k]}%</td></tr>
              ))}</tbody>
            </table>
          ) : (
            <>
              <div className="hb-seg" role="img" data-testid="hb-seg"
                aria-label={H_ORDER_104.map((k) => `${hName(k)} ${nProj(b.cnt[k])}, ${b.share[k]}%`).join('; ')}>
                {H_ORDER_104.filter((k) => b.cnt[k] > 0).map((k) => (
                  <div key={k} className="hb-seg-part" data-testid={`hb-seg-${k}`} data-n={b.cnt[k]} style={{ flex: `${b.cnt[k]} 1 0`, background: HV[k].fill, color: HV[k].ink }}
                    {...tipOn(`${nProj(b.cnt[k])} · ${b.share[k]}%`, hName(k))}>
                    {segLabel104(b.share[k])}
                  </div>
                ))}
              </div>
              <div className="hb-legend" data-testid="hb-legend">
                {H_ORDER_104.map((k) => (
                  <span key={k} className="hb-lg1" data-k={k}><HealthIcon k={k} size={18} solid />{hName(k)} <b className="tnum">{b.cnt[k]}</b></span>
                ))}
              </div>
            </>
          )}
        </div>

        {/* 图 2:项目进度 —— 进行中的项目,离交付最近的 8 个 */}
        <div className="panel hb-chart" data-testid="hb-c2">
          <div className="hb-head">
            <div className="hb-head-t">
              <h3>{t('项目进度', 'Project progress')}</h3>
              <span className="hb-sub">{b.top.length ? t(`进行中的项目,离交付最近的 ${b.top.length} 个`, `In progress, the ${b.top.length} closest to delivery`) : ''}</span>
            </div>
            {toggle('c2')}
          </div>
          {b.n === 0 ? empty : b.top.length === 0 ? <div className="hb-empty">{t('没有进行中的项目', 'No projects in progress')}</div> : asTable.c2 ? (
            <div className="hb-scroll">
              <table className="hb-table" data-testid="hb-c2-table">
                <thead><tr><th>{t('项目', 'Project')}</th><th>{t('健康度', 'Health')}</th><th className="num">{t('进度(已完成阶段)', 'Progress (stages done)')}</th><th className="num">{t('离交付', 'To delivery')}</th></tr></thead>
                <tbody>{b.top.map((r) => (
                  <tr key={r.p.id} data-pid={r.p.id}><td>{r.p.name}</td><td>{hName(r.h)}</td><td className="num tnum" data-pct={r.pct}>{r.pct}% · {r.done} / {r.total}</td><td className="num tnum">{daysText104(r, lang)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          ) : (
            <div className="hb-prog" data-testid="hb-prog">
              {b.top.map((r) => (
                <div key={r.p.id} className="hb-prog-row row-hover" data-testid={`hb-prog-${r.p.id}`} data-pct={r.pct} data-days={r.days ?? ''} role="button"
                  onClick={() => openProject(r.p.id)} onKeyDown={(e) => { if (e.key === 'Enter') openProject(r.p.id); }}
                  {...tipOn(`${r.pct}% · ${t(`已完成 ${r.done} / ${r.total} 个阶段`, `${r.done} of ${r.total} stages done`)}`,
                    `${r.p.name} · ${pmOf(r.p)} · ${hName(r.h)} · ${r.days == null ? t('没填交付日期', 'no delivery date') : r.days < 0 ? t(`交付日期已过 ${-r.days} 天`, `${-r.days} d past delivery`) : t(`离交付 ${r.days} 天`, `${r.days} d to delivery`)}`)}>
                  <span className="hb-prog-nm"><HealthIcon k={r.h} size={18} /><Ell style={{ fontWeight: 600 }}>{r.p.name}</Ell></span>
                  <span className="hb-track"><i style={{ width: `${Math.min(100, r.pct)}%` }} /></span>
                  <span className="hb-prog-pc tnum">{r.pct}%</span>
                </div>
              ))}
            </div>
          )}
          {b.more > 0 && (
            <div style={{ marginTop: 10 }}><a className="panel-link" data-testid="hb-more" data-n={b.more} onClick={() => go('projects')}>{t(`还有 ${b.more} 个,查看全部 →`, `${b.more} more — view all →`)}</a></div>
          )}
        </div>

        {/* 图 3:阶段状态 —— 4 根横条 */}
        <div className="panel hb-chart" data-testid="hb-c3">
          <div className="hb-head">
            <div className="hb-head-t">
              <h3>{t('阶段状态', 'Stage status')}</h3>
              <span className="hb-sub">{t('范围内所有项目的阶段加起来', 'All stages of the projects in scope')}</span>
            </div>
            {toggle('c3')}
          </div>
          {b.n === 0 ? empty : asTable.c3 ? (
            <table className="hb-table" data-testid="hb-c3-table">
              <thead><tr><th>{t('状态', 'Status')}</th><th className="num">{t('阶段数', 'Stages')}</th><th className="num">{t('占比', 'Share')}</th></tr></thead>
              <tbody>{STAGE_ORDER_104.map((k) => (
                <tr key={k} data-k={k}><td>{stName[k]}</td><td className="num tnum">{b.stages[k]}</td><td className="num tnum">{pct104(b.stages[k], b.stages.total)}%</td></tr>
              ))}</tbody>
            </table>
          ) : (
            <div className="hb-bars" data-testid="hb-bars">
              {STAGE_ORDER_104.map((k) => (
                <div key={k} className="hb-bar-row" data-testid={`hb-bar-${k}`} data-n={b.stages[k]}
                  {...tipOn(`${nStage(b.stages[k])} · ${pct104(b.stages[k], b.stages.total)}%`, stName[k])}>
                  <span className="hb-bar-lb">{k === 'over' && <HealthIcon k="over" size={16} />}{stName[k]}</span>
                  <span className="hb-bar-area">
                    <i className={`hb-bar ${k === 'over' ? 'over' : ''}`} style={{ width: `${(b.stages[k] / stMax) * 86}%` }} />
                    <span className="hb-bar-v tnum">{b.stages[k]}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="hb-note" data-testid="hb-c3-note">
            {t('「逾期未完成」= 计划结束日已过、还没标完成;和「待处理」页签那张卡上的「计划已过、没标完成」是同一个数。', '“Overdue, not done” = past the planned end date and not marked done — the same number as “past plan, not done” on the Needs action tab.')}
            {filtered && <> {t('(现在有筛选,这里只算筛选出来的项目。)', '(A filter is on, so this counts only the filtered projects.)')}</>}
            {' '}<a className="panel-link" style={{ whiteSpace: 'nowrap' }} data-testid="hb-go-todo" onClick={() => setView({ name: 'overview', sub: 'todo' })}>{t('去处理 →', 'Go to Needs action →')}</a>
          </div>
        </div>
      </div>

      {/* 原来主页上的「总览看板」「团队负载」原样搬到这里(不受上面的筛选影响) */}
      <div className="grid-2col" style={{ display: 'grid', gridTemplateColumns: '1.55fr 1fr', gap: 20, alignItems: 'start' }}>
        <MasterBoard />
        <TeamLoad />
      </div>

      {tip && (
        <div className="hb-tip" role="tooltip" data-testid="hb-tip" style={{ left: Math.max(8, Math.min(tip.x + 12, (typeof window === 'undefined' ? 9999 : window.innerWidth) - 268)), top: Math.max(8, tip.y - 54) }}>
          <b>{tip.value}</b><span>{tip.label}</span>
        </div>
      )}
    </div>
  );
}

/* ---------- 搬过来的两块(内容和原来主页上的一样) ---------- */
function MasterBoard() {
  const { projects, me, go, openProject } = useStore();
  const { t } = useLang();
  /* 和原来是同一个范围:自己看得到的、没归档、不在完成 / 开票阶段的,最近建的 6 个 */
  const boardList = useMemo(() => projects
    .filter((p) => { if (isArchivedFor(p, me) || !isMyProject(p, me)) return false; const s = projStage(p); return s !== 'complete' && s !== 'invoice'; })
    .sort((x, y) => y.created - x.created).slice(0, 6), [projects, me]);
  return (
    <div className="panel clip" data-testid="master-board">
      <div className="panel-head">
        <span className="panel-title">{t('总览看板', 'Master Board')}</span>
        <a className="panel-link" data-testid="master-board-all" onClick={() => go('projects')}>{t('查看全部 →', 'View all →')}</a>
      </div>
      {boardList.length === 0 && (
        <div style={{ padding: 30, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>
          {t('暂无进行中的项目 — 点右上角「新建项目」创建。', 'No active projects yet — use New Project to create one.')}
        </div>
      )}
      {boardList.map((p) => <BoardRow key={p.id} p={p} onOpen={() => openProject(p.id)} />)}
    </div>
  );
}

function TeamLoad() {
  const { projects, users, go, rulesFor } = useStore();
  const { t } = useLang();
  /* REQ-088: 已删除的账号不进这张表(合并的那条只在「团队负载」页出) */
  const { gone } = useGone();
  const loads = useMemo(() => teamLoads(projects, users, rulesFor, gone).filter((l) => !isGoneKey(l.name)).slice(0, 5), [projects, users, rulesFor, gone]);
  return (
    <div className="panel" data-testid="team-load">
      <div className="panel-head">
        <span className="panel-title"><Icon name="users" style={{ color: 'var(--navy700)' }} />{t('团队负载', 'Team Allocation')}</span>
        <a className="panel-link" data-testid="team-load-manage" onClick={() => go('team')}>{t('管理 →', 'Manage →')}</a>
      </div>
      <div style={{ padding: '8px 22px 16px' }}>
        {loads.length === 0 && <div style={{ padding: 18, color: 'var(--text2)', fontSize: 13 }}>{t('暂无 PM / 成员数据。', 'No PM / member data yet.')}</div>}
        {loads.map((a) => (
          <div key={a.name} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,150px) 1fr 66px', gap: 14, alignItems: 'center', padding: '11px 0', borderBottom: '1px solid var(--row-line2)' }}>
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
      className="row-hover hb-board-row"
      data-testid={`board-row-${p.id}`} data-pct={sp.pct}
      onClick={onOpen}
      style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.7fr) 34px minmax(70px,1.1fr) 108px', gap: 16, alignItems: 'center', padding: '15px 22px', borderBottom: '1px solid var(--row-line)', cursor: 'pointer' }}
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
