'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useJump } from '../useJump';
import { useStore, useWho } from '../store';
import {
  deliverySlack, fmtDate, infoProgress, isRiskDismissed, nextFreeze, overdueItems, parseISO,
  pkgProgress, pkgStart, planDates, plannedFinish, projectHealth, projPoints,
  projStage, riskKey, schedProgress, todayMid, pkgSuffix,
} from '@/lib/project';
import { rulePoints, ruleFor } from '@/lib/points';
import {
  canAssign, canCommercial, canCreate, canDecide, canDelete, canEdit, canEditFinance, isFull,
  canSeeWorkflow, canSeeWorkflowTimeline, canSeeHandoverBlock, canSeeCompletionBlock,
  canSeeVerifyBlock, canSeeFinanceBlock, isPM, canMeta, canMarkInvoice, canEditIn, canSeeModule, isArchivedFor, pmLocked,
} from '@/lib/permissions';
import { hasInteriorGroup, interiorAuto, interiorOn } from '@/lib/interior';
import { DIFF, STAGES, stageIdx, svcColor, svcName } from '@/lib/templates';
import { contactRoleTerm, diffTerm, fieldGroupTerm } from '@/lib/terms';
import { CONTACT_ROLES as ROLE_DEFS, roleKeyOf } from '@/lib/contactRoles';
import { useLang } from '@/lib/i18n';
import { logText, type LogLike } from '@/lib/logmsg';
import { Avatar, Ell, HM, Icon, Pill, ProgressBar, TM } from '../ui';
import ScheduleTab from './ScheduleTab';
import ChecklistTab from './ChecklistTab';
import JobRecordTab from './JobRecordTab';
import { QtyCompare, QtyStep, QtyStepDone, useQtyStep } from './Qty102';
import { hasCompare } from '@/lib/qty102';
import RevisionsTab, { ReasonMeeting } from './RevisionsTab';
import { ProjectMatRisks, ProjectMeetingRisks, ProjectRoundRisks, useProjectMatRiskCount, useProjectMeetingRiskCount, useProjectRoundRiskCount } from '../RiskBoard';
import ScoreCards070 from './ScoreCards070';
import { clientRounds, needsReasonMeeting } from '@/lib/revisions';
import ExportOverlay from './ExportOverlay';
import TransferModal from '../TransferModal';
import { GateNote, gateText, useAssignCheck } from '../AssignHint';
import { bizLabel } from '@/lib/train';
import TeamEditor, { checksFor, teamOk, useTeamLoad, type TeamValue } from '../TeamEditor';
import { complexityName, needsBackup, teamLine } from '@/lib/team067';
import InvoiceModal from '../InvoiceModal';
import { ApproachBanner } from './ApproachList';
import { isApproach } from '@/lib/approach';
import type { Project, ProjectContact } from '@/lib/types';

export default function ProjectDetail() {
  const { allProjects: projects, view, setView, me, dispatch, removeProject, go, users, refresh, openProject, setToast, rulesFor } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const [exportScope, setExportScope] = useState<null | 'all' | 'schedule' | 'checklist'>(null);
  const [transferFrom, setTransferFrom] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);   // REQ-028
  const [quoting, setQuoting] = useState(false);     // REQ-031
  const [clienting, setClienting] = useState(false); // REQ-039
  /* REQ-044: 信息清单的服务标签(筛选),默认「全部」 */
  const [clScope, setClScope] = useState<string>('all');
  const p = projects.find((x) => x.id === view.pid);
  if (!p) {
    return <div className="panel" style={{ padding: 40, textAlign: 'center', color: 'var(--text2)' }}>{t('项目加载中…', 'Loading project…')}</div>;
  }

  const ed = canEdit(me, p);
  /* REQ-038: 这个项目按它创建时生效的那一版积分规则计分 */
  const pts = projPoints(p, rulesFor(p.created));
  const rawTab = view.tab || 'overview';
  /* REQ-048:排期页 pkg = -1 是「全部业务 · 总览」 */
  const pkgIdx = view.pkg === -1 ? -1 : Math.max(0, Math.min(view.pkg || 0, p.packages.length - 1));
  const stage = projStage(p);
  const done = stage === 'complete' || stage === 'invoice';
  const h = done ? 'completed' : projectHealth(p);
  const ci = stageIdx(stage);
  const del = parseISO(p.delivery);
  const t0 = todayMid();
  const daysLeft = del ? Math.round((del.getTime() - t0.getTime()) / 86400000) : null;

  /* REQ-048:从标签点进排期先看总览(多个业务时);从概览点某个业务进来的直接到那个业务(onSchedule) */
  const setTab = (tb: 'overview' | 'schedule' | 'checklist' | 'jobrecord' | 'revisions') =>
    setView({ ...view, tab: tb, ...(tb === 'schedule' && tab !== 'schedule' ? { pkg: p.packages.length > 1 ? -1 : 0 } : {}) });
  /* REQ-051: 权限表里「不可见」的标签不出现;直接打网址进来的落回概览 */
  const seeTab = { overview: true, schedule: canSeeModule(me, 'schedule'), checklist: canSeeModule(me, 'checklist'), jobrecord: canSeeModule(me, 'record'),
    revisions: !isApproach(p) };   // REQ-063:修改记录 —— 能看这个项目的人都能看;售前记录还没有客户修改,不显示
  const tab = seeTab[rawTab] ? rawTab : 'overview';
  const revTotal = p.packages.reduce((a, pk) => a + clientRounds(pk), 0);

  return (
    <>
      {/* REQ-054:售前记录 —— 未编号 / 已并入 / 未成交,和「转为正式项目」 */}
      <ApproachBanner p={p} />
      {/* REQ-057:PM / Engineer 打开进了开票 / 收尾的项目 —— 说清楚为什么只读、谁在跟进 */}
      {pmLocked(me, p) && (
        <div className="panel" data-testid="pmclosed-banner" style={{ padding: '10px 16px', marginBottom: 14, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', background: '#F6F7F9', borderColor: '#D8DCE2' }}>
          <span className="badge" style={{ background: '#eef1f4', color: '#51606f' }}>📦 {t('已归档(PM 已收尾)', 'Archived (closed by PM)')}</span>
          <span style={{ fontSize: 12.5, color: 'var(--text2)', flex: 1, minWidth: 260 }}>
            {t('这个项目已进入开票 / 收尾,由 Sales / Finance 跟进。你可以查看,但不能修改排期、清单、Job Record。',
               'This project is in invoicing / close-out and is followed up by Sales / Finance. You can view it, but the schedule, checklist and Job Record can no longer be edited.')}
          </span>
        </div>
      )}
      {/* header card */}
      <div className="panel" style={{ padding: '22px 24px 0', marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap', paddingBottom: 18 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              {/* REQ-028: 详情页不再显示系统编号(与 REQ-025 列表一致,编号只是不显示、
                  数据仍在);项目名可就地改 —— 副本改名、打错字都不用重建项目。 */}
              {renaming ? (
                <input
                  className="in"
                  autoFocus
                  aria-label={t('项目名', 'Project name')}
                  defaultValue={p.name}
                  maxLength={120}
                  style={{ fontSize: 20, fontWeight: 600, color: 'var(--navy900)', minWidth: 280, maxWidth: 520 }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { setRenaming(false); return; }
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (!v) { setToast(t('项目名不能为空', 'Project name cannot be empty')); e.target.value = p.name; setRenaming(false); return; }
                    if (v !== p.name) await dispatch(p.id, { type: 'renameProject', name: v });
                    setRenaming(false);
                  }}
                />
              ) : (
                <h1 style={{ fontSize: 22, fontWeight: 600, color: 'var(--navy900)', letterSpacing: '-.01em', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span
                    onClick={() => canMeta(me, p) && setRenaming(true)}
                    title={canMeta(me, p) ? t('点击改名', 'Click to rename') : undefined}
                    style={{ cursor: canMeta(me, p) ? 'text' : 'default' }}>
                    {p.name}
                  </span>
                  {canMeta(me, p) && (
                    <button onClick={() => setRenaming(true)} title={t('改名', 'Rename')}
                      style={{ fontSize: 13, color: 'var(--text2)', padding: '2px 4px', lineHeight: 1 }}>✎</button>
                  )}
                </h1>
              )}
              <Pill m={HM[h]} />
              {isArchivedFor(p, me) && <span className="badge" style={{ background: '#eef1f4', color: '#51606f' }}>📦 {t('已归档', 'Archived')}</span>}
            </div>
            <div style={{ fontSize: 13.5, color: 'var(--text2)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {/* REQ-039: 客户名以前建完项目就改不了了(Job Record 那张只读表却在
                  显示它)。和报价号一样,点一下就地改。 */}
              {clienting ? (
                <input
                  className="in sm"
                  autoFocus
                  aria-label={t('客户', 'Client')}
                  defaultValue={p.client || ''}
                  maxLength={120}
                  style={{ width: 200 }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { setClienting(false); return; }
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v !== (p.client || '')) await dispatch(p.id, { type: 'setClient', value: v });
                    setClienting(false);
                  }}
                />
              ) : (
                <button
                  onClick={() => canMeta(me, p) && setClienting(true)}
                  title={canMeta(me, p) ? t('点击修改客户', 'Click to edit the client') : undefined}
                  style={{ fontSize: 13.5, color: p.client ? 'var(--text2)' : '#b6bfc9', cursor: canMeta(me, p) ? 'text' : 'default', padding: 0 }}>
                  {p.client || (canMeta(me, p) ? t('＋ 客户', '＋ client') : '—')}
                </button>
              )}
              <span>
                {/* REQ-067:标题下面「负责 X · 后备 Y」(所有人都看得到);同一个项目还有别的负责人时跟在后面 */}
                · <span data-testid="team-line">{teamLine(p, lang, who) || `PM ${t('未指派', 'unassigned')}`}</span>
                {(p.owners || []).length > 1 ? <> · PM {(p.owners || []).slice(1).join(', ')}</> : null}
                {/* REQ-043: 工程师和 PM 并排 —— 指派了才显示,老项目这一栏是空的 */}
                {p.engineer ? <> · {t('工程师', 'Engineer')} {p.engineer}</> : null}
                {p.start ? <> · {t('起', 'from')} {fmtDate(parseISO(p.start))}</> : null}
              </span>
              {/* REQ-031: 报价单号 —— 点一下就地改,不填就显示占位 */}
              <span style={{ color: 'var(--border)' }}>·</span>
              {quoting ? (
                <input
                  className="in sm"
                  autoFocus
                  aria-label={t('报价单号', 'Quotation number')}
                  defaultValue={p.quotationNo || ''}
                  maxLength={60}
                  placeholder="Q-2026-0123"
                  style={{ width: 170 }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') { setQuoting(false); return; }
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  }}
                  onBlur={async (e) => {
                    const v = e.target.value.trim();
                    if (v !== (p.quotationNo || '')) await dispatch(p.id, { type: 'setQuotationNo', value: v });
                    setQuoting(false);
                  }}
                />
              ) : (
                <button
                  onClick={() => canMeta(me, p) && setQuoting(true)}
                  title={canMeta(me, p) ? t('点击填写 / 修改报价单号', 'Click to set the quotation number') : undefined}
                  style={{ fontSize: 13.5, color: p.quotationNo ? 'var(--text2)' : '#b6bfc9', cursor: canMeta(me, p) ? 'text' : 'default', padding: 0 }}>
                  {t('报价号', 'Quote')} {p.quotationNo || (canMeta(me, p) ? t('＋ 填写', '＋ add') : '—')}
                </button>
              )}
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
              {p.services.map((k) => <span key={k} className="svc-chip" style={{ color: svcColor(k), padding: '3px 9px', fontSize: 11.5 }}>{svcName(k, lang)}</span>)}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 22, alignItems: 'flex-start' }}>
            <div style={{ textAlign: 'right' }}>
              <div className="mini-label">{t('交付', 'Delivery')}</div>
              <div className="tnum" style={{ fontSize: 22, fontWeight: 600, color: daysLeft !== null && daysLeft < 0 && !done ? 'var(--danger)' : 'var(--navy900)' }}>
                {del ? fmtDate(del).slice(0, 6) : '—'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text2)' }}>
                {daysLeft === null ? t('未设交付日', 'no delivery date')
                  : done ? t('已完成', 'completed')
                  : daysLeft >= 0 ? t(`还剩 ${daysLeft} 天`, `${daysLeft} days left`)
                  : t(`逾期 ${-daysLeft} 天`, `${-daysLeft} days over`)}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <button className="btn-line sm" onClick={() => setExportScope('all')}><Icon name="download" size={13} />{t('导出', 'Export')}</button>
              {/* REQ-012: duplicate this project (whole / schedule only / checklist only) */}
              {canCreate(me) && (
                <button className="btn-line sm" onClick={() => setCopyOpen(true)}>⧉ {t('复制项目', 'Copy project')}</button>
              )}
              {/* REQ-045: 旧的「标记开票 / 撤销开票」并进概览里阶段 5 的「已开 Invoice」卡片 */}
              {canAssign(me, p) && (
                <button className="btn-line sm" onClick={() => dispatch(p.id, { type: 'setArchived', value: !p.archived })}>
                  📦 {p.archived ? t('取消归档', 'Unarchive') : t('归档', 'Archive')}
                </button>
              )}
              {canDelete(me) && (
                <button className="btn-line sm danger" onClick={async () => {
                  if (confirm(t('确认删除此项目?对所有协作成员生效。', 'Delete this project for everyone?'))) { if (await removeProject(p.id)) go('projects'); }
                }}>{t('删除', 'Delete')}</button>
              )}
            </div>
          </div>
        </div>
        <div className="detail-tabs">
          <button className={`detail-tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>{t('概览', 'Overview')}</button>
          {seeTab.schedule && <button className={`detail-tab ${tab === 'schedule' ? 'active' : ''}`} onClick={() => setTab('schedule')} data-testid="tab-schedule">{t('排期', 'Schedule')}</button>}
          {seeTab.checklist && <button className={`detail-tab ${tab === 'checklist' ? 'active' : ''}`} onClick={() => setTab('checklist')} data-testid="tab-checklist">{t('信息清单', 'Checklist')}</button>}
          {seeTab.jobrecord && <button className={`detail-tab ${tab === 'jobrecord' ? 'active' : ''}`} onClick={() => setTab('jobrecord')} data-testid="tab-jobrecord">{t('Job Record', 'Job Record')}</button>}
          {seeTab.revisions && (
            <button className={`detail-tab ${tab === 'revisions' ? 'active' : ''}`} onClick={() => setTab('revisions')} data-testid="tab-revisions">
              {t('修改记录', 'Revisions')}
              {revTotal > 0 && <span className="badge tnum" style={{ marginLeft: 6, background: 'var(--hover-bg)', color: 'var(--text2)', padding: '1px 7px', fontSize: 11 }}>{revTotal}</span>}
            </button>
          )}
        </div>
      </div>

      {/* lifecycle steps */}
      <div className="stage-steps">
        {STAGES.map((s, i) => (
          <div key={s[0]} className={`stage-step ${i < ci ? 'done' : i === ci ? 'cur' : ''}`}>
            <span className="num">{i + 1}</span>{lang === 'zh' ? s[1] : s[2]}
          </div>
        ))}
      </div>

      {/* REQ-062:上线后新指派过负责 PM 的项目 —— 哪个业务还没有到「可协助」的负责 PM(提醒,不拦) */}
      {(p.capGaps || []).length > 0 && (
        <div className="panel" data-testid="cap-gap" style={{ padding: '10px 16px', marginBottom: 14, background: '#fbf0dc', borderColor: '#f0d9a8', color: '#8a5a08', fontSize: 13 }}>
          ⚠ {lang === 'zh'
            ? `${(p.capGaps || []).map((b) => bizLabel(b, 'zh')).join('、')} 还没有到「可协助」的负责 PM。`
            : `No lead PM has reached “Can assist” in ${(p.capGaps || []).map((b) => bizLabel(b, 'en')).join(', ')} yet.`}
        </div>
      )}

      {/* PD/BD management bar */}
      {canAssign(me, p) && (
        <div className="panel" style={{ padding: '14px 20px', marginBottom: 20, display: 'flex', gap: 20, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="mini-label">PM</span>
            {(p.owners || []).map((n) => (
              <span key={n} className="chip" style={{ height: 30 }}>
                {/* 重点人员:PM 姓名加粗突出 (名字加粗) */}
                <Avatar name={n} size={18} /><b style={{ fontWeight: 700, color: 'var(--navy900)' }}>{n}</b>
                <button style={{ color: 'var(--text2)', fontWeight: 700 }} onClick={() => dispatch(p.id, { type: 'removeOwner', name: n })}>✕</button>
              </span>
            ))}
            <button className="btn-line sm" onClick={() => setAssignOpen(true)}>+ {t('指派', 'Assign')}</button>
            {(p.owners || []).length > 0 && (
              <button className="btn-line sm" title={t('休假/离职时把项目移交他人', 'Hand the project to someone else')}
                onClick={() => {
                  let f = p.owners[0];
                  if (p.owners.length > 1) {
                    const pick = prompt(t(`转出哪位?(${p.owners.join(' / ')})`, `Transfer from whom? (${p.owners.join(' / ')})`), p.owners[0]);
                    if (!pick || !p.owners.includes(pick.trim())) return;
                    f = pick.trim();
                  }
                  setTransferFrom(f);
                }}>⇄ {t('转交', 'Transfer')}</button>
            )}
          </div>
          {/* REQ-043: 项目工程师 —— 一个项目一个人。这一栏决定他看不看得见、
              改不改得动这个项目,所以和指派 PM 同一档权限(PD/BD)。 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mini-label">{t('工程师', 'Engineer')}</span>
            <select className="in sm" style={{ minWidth: 130 }} value={p.engineer || ''}
              data-testid="engineer-select"
              onChange={(e) => dispatch(p.id, { type: 'setEngineer', name: e.target.value })}>
              <option value="">{t('未指派', 'unassigned')}</option>
              {users.filter((u) => u.role === 'member' || u.role === 'pm').map((u) => (
                <option key={u.name} value={u.name}>{u.name}</option>
              ))}
              {/* 已指派的人后来改了角色 / 停用了,也得让这一栏显示得出他来 */}
              {p.engineer && !users.some((u) => u.name === p.engineer) && <option value={p.engineer}>{who(p.engineer)}</option>}
            </select>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mini-label">{t('难度', 'Difficulty')}</span>
            <select className="in sm" value={p.difficulty} onChange={(e) => dispatch(p.id, { type: 'setDiff', value: e.target.value })}>
              {Object.keys(DIFF).map((k) => <option key={k} value={k}>{diffTerm(k, lang)}</option>)}
            </select>
          </div>
          {/* REQ-038: 积分默认按「积分规则」算(见下方积分卡)。这里手填等于人工
              盖过规则 —— 所以标出来,并留一个回到自动的入口。 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mini-label">{t('积分', 'Points')}</span>
            <input type="number" min={0} className="in sm" style={{ width: 70 }} defaultValue={pts} key={pts}
              title={p.pointsManual ? t('手填,已盖过积分规则', 'Manual — overrides the points rules') : t('按积分规则自动算出;在这里填数会盖过规则', 'From the points rules; typing here overrides them')}
              onBlur={(e) => { const v = parseInt(e.target.value) || 0; if (v !== pts) dispatch(p.id, { type: 'setPoints', value: v }); }} />
            {p.pointsManual && (
              <button className="btn-line sm" title={t('改回按积分规则自动计算', 'Go back to the rule-based score')}
                onClick={() => dispatch(p.id, { type: 'setPoints', value: null })}>↺ {t('按规则', 'Auto')}</button>
            )}
          </div>
        </div>
      )}
      {/* REQ-067:复杂度 + 负责 PM + 后备 PM + PM 负荷 —— 只有 PD / BD(含 FW)看得到、能改 */}
      {canAssign(me, p) && <TeamPanel p={p} />}
      {/* REQ-022: 售后卡片对 PM 整块隐藏后,「接受交接」这个按钮也跟着没了。
          给被指派的 PM 一条独立的接单横幅 —— 他要的只是这一个动作,
          不需要为此把整套售后流程重新摆到他面前。 */}
      {!isApproach(p) && <HandoverInbox p={p} />}
      {/* REQ-070:项目进了「开票 / 收尾」→ 结束评分卡(PM 自评 / JM 评分 / 深圳组长评分) */}
      {!isApproach(p) && <ScoreCards070 p={p} />}

      {!ed && !pmLocked(me, p) && (
        <div className="panel" style={{ padding: '11px 18px', marginBottom: 20, fontSize: 12.5, color: 'var(--text2)', display: 'flex', gap: 8, alignItems: 'center' }}>
          <Icon name="lock" size={14} />
          {me.role === 'sales'
            ? t('销售视角:可编辑售前 / 开票与商业信息、Job Record;信息清单、排期只读。', 'Sales view: presales / invoice / commercial info and the Job Record are editable; checklist and schedule are read-only.')
            : me.role === 'member'
            ? t('团队成员:仅可勾选指派给你(👤)的任务。', 'Member: you can only tick tasks assigned 👤 to you.')
            /* REQ-043: PM 只会在「被指派了一行任务、但不是这个项目的负责人」时
               走到这里 —— 说清楚是哪一种只读,别让他以为是权限坏了。 */
            : isPM(me)
            ? t('非你管理的项目 · 只读(服务端按角色强制)。', 'Not a project you manage · read-only (enforced server-side).')
            : t('你对此项目为只读(服务端按角色强制)。', 'Read-only for you (enforced server-side).')}
        </div>
      )}

      {/* key by project + package only. Rows/items carry stable ids and are keyed
          individually inside each tab, so adding/removing/reordering no longer
          remounts the whole tab (which was resetting edit mode — D9) yet still
          avoids the DOM-reuse bugs A1/A2. Switching package/project remounts fresh. */}
      {tab === 'overview' && <OverviewTab p={p} onSchedule={(pkg) => setView({ ...view, tab: 'schedule', pkg })} />}
      {tab === 'schedule' && (
        <ScheduleTab
          key={`${p.id}:${pkgIdx}`}
          p={p} pkgIdx={pkgIdx} onExport={() => setExportScope('schedule')} onPkg={(i) => setView({ ...view, pkg: i })}
        />
      )}
      {tab === 'checklist' && (
        <ChecklistTab
          key={p.id}
          p={p} scope={clScope} onScope={setClScope} onExport={() => setExportScope('checklist')}
        />
      )}
      {tab === 'jobrecord' && <JobRecordTab key={p.id} p={p} />}
      {tab === 'revisions' && <RevisionsTab key={p.id} p={p} />}
      {exportScope && <ExportOverlay p={p} scope={exportScope} clScope={exportScope === 'checklist' ? clScope : 'all'} onClose={() => setExportScope(null)} />}
      {transferFrom && (
        <TransferModal from={transferFrom} pid={p.id} onClose={() => setTransferFrom(null)} />
      )}
      {copyOpen && (
        <CopyProjectModal p={p} onClose={() => setCopyOpen(false)}
          onDone={async (newId) => { setCopyOpen(false); await refresh(); openProject(newId); }}
          onError={(m) => setToast(m)} />
      )}
      {assignOpen && (
        <AssignModal pid={p.id}
          candidates={users.filter((u) => u.role !== 'viewer' && !(p.owners || []).includes(u.name)).map((u) => u.name)}
          onClose={() => setAssignOpen(false)}
          onAssign={(name) => { dispatch(p.id, { type: 'addOwner', name }); setAssignOpen(false); }}
        />
      )}
    </>
  );
}

/* ===== REQ-067 · 负责 / 后备 PM(只有 PD / BD)=====
   老项目复杂度先空着(总览提示补);标准和复杂项目要后备 PM。保存 = setTeam(服务端同一套检查)。 */
function TeamPanel({ p }: { p: Project }) {
  const { dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const svcs = useMemo(() => (p.packages || []).map((k) => k.svc), [p.packages]);
  const load = useTeamLoad(p.id, svcs);
  const saved: TeamValue = { complexity: p.complexity || '', lead: (p.owners || [])[0] || '', backup: p.backupPm || '', reason: '' };
  const [v, setV] = useState<TeamValue>(saved);
  const savedKey = JSON.stringify(saved);
  useEffect(() => { setV(JSON.parse(savedKey)); }, [savedKey]);
  const [open, setOpen] = useState(!p.complexity);
  const [busy, setBusy] = useState(false);
  const cs = checksFor(load, v, svcs);
  const dirty = JSON.stringify({ ...v, reason: '' }) !== savedKey;
  async function save() {
    setBusy(true);
    const ok = await dispatch(p.id, { type: 'setTeam', complexity: v.complexity as never, lead: v.lead, backup: v.backup, reason: v.reason }, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (ok) { setToast(t(`已保存：负责 ${v.lead}${v.backup ? ` · 后备 ${v.backup}` : ''}`, `Saved: lead ${v.lead}${v.backup ? ` · backup ${v.backup}` : ''}`)); setOpen(false); }
  }
  return (
    <div className="panel" data-testid="team-panel" style={{ padding: '12px 20px', marginBottom: 20 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title" style={{ fontSize: 14 }}>{t('负责 / 后备 PM', 'Lead / backup PM')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只有 PD / BD 看得到', 'PD / BD only')}</span>
        <span className="badge" data-testid="team-cx-now" style={{ background: p.complexity === 'complex' ? '#fde4e4' : 'var(--hover-bg)', color: p.complexity === 'complex' ? '#b91c1c' : 'var(--text2)' }}>
          {t('复杂度', 'Complexity')} · {complexityName(p.complexity, lang)}
        </span>
        <span style={{ fontSize: 12.5 }}>{teamLine(p, lang) || t('还没指派负责 PM', 'No lead PM yet')}</span>
        {needsBackup(p.complexity) && !p.backupPm && <span className="badge" style={{ background: '#fdf1e6', color: '#b85c1e' }} data-testid="team-no-backup">{t('没有后备 PM', 'No backup PM')}</span>}
        <span style={{ flex: 1 }} />
        <button className="btn-line sm" data-testid="team-toggle" onClick={() => setOpen(!open)}>{open ? t('收起', 'Collapse') : t('指派 / 修改', 'Assign / edit')}</button>
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          <TeamEditor svcs={svcs} pid={p.id} value={v} onChange={setV} load={load} followers={p.trainees || []} />
          <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
            {(() => { const off = busy || !load || !dirty || !teamOk(cs, v); return (
              <button className="btn-navy sm" data-testid="team-save" disabled={off} style={off ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} onClick={save}>{t('保存', 'Save')}</button>
            ); })()}
            <button className="btn-line sm" disabled={busy} onClick={() => { setV(saved); setOpen(false); }}>{t('取消', 'Cancel')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ===== REQ-062:跟项目 / 协助成员 =====
   新人实战用:跟项目 = 只读;协助 = 和编辑授权一样能改。不算负责 PM,不计 KPI、积分。
   PD / BD,或这个人的带教人(要能编辑这个项目)可以加、可以移除 —— 后端同样判。 */
function Trainees({ p }: { p: Project }) {
  const { me, users, dispatch } = useStore();
  const { t } = useLang();
  const who = useWho();
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'shadow' | 'assist'>('shadow');
  const list = p.trainees || [];
  const canManage = isFull(me) || canEdit(me, p);
  if (!list.length && !canManage) return null;
  const cands = users.filter((u) => u.role === 'pm' && !(p.owners || []).includes(u.name) && !list.some((x) => x.name === u.name)).map((u) => u.name);
  return (
    <div data-testid="trainees" style={{ marginTop: 6 }}>
      {list.map((x) => (
        <div key={x.name} data-testid="trainee-row" data-name={x.name} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0', borderTop: '1px solid var(--row-line2)' }}>
          <Avatar name={x.name} size={30} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>{who(x.name)}</div>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{x.mode === 'assist' ? t('协助 · 新人实战(能编辑,不计 KPI / 积分)', 'Assisting · trainee (can edit, no KPI / points)') : t('跟项目 · 新人实战(只读,不计 KPI / 积分)', 'Shadowing · trainee (read-only, no KPI / points)')}</div>
          </div>
          {canManage && <button className="btn-line sm" data-testid="trainee-remove" onClick={() => dispatch(p.id, { type: 'removeTrainee', name: x.name })}>✕</button>}
        </div>
      ))}
      {canManage && cands.length > 0 && (
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', paddingTop: 10, borderTop: '1px solid var(--row-line2)', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('新人实战', 'Trainee')}</span>
          <select className="in sm" value={name} onChange={(e) => setName(e.target.value)} data-testid="trainee-name" style={{ minWidth: 120 }}>
            <option value="">{t('— 选人 —', '— pick —')}</option>
            {cands.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select className="in sm" value={mode} onChange={(e) => setMode(e.target.value as 'shadow' | 'assist')} data-testid="trainee-mode">
            <option value="shadow">{t('跟项目(只读)', 'Shadow (read-only)')}</option>
            <option value="assist">{t('协助(能编辑)', 'Assist (can edit)')}</option>
          </select>
          <button className="btn-line sm" disabled={!name} data-testid="trainee-add"
            onClick={async () => { if (await dispatch(p.id, { type: 'addTrainee', name, mode })) setName(''); }}>＋ {t('加入', 'Add')}</button>
        </div>
      )}
    </div>
  );
}

/* D15: assign PM via an account dropdown (same shape as the transfer modal),
   instead of a raw prompt() that made you type the name. */
function AssignModal({ pid, candidates, onClose, onAssign }: { pid: string; candidates: string[]; onClose: () => void; onAssign: (name: string) => void }) {
  const { t, lang } = useLang();
  const [name, setName] = useState('');
  /* REQ-062:没到「可协助」的人,派项目限制打开时选不了(标 ✗),关着只提醒(标 ⚠) */
  const chk = useAssignCheck({ pid }, candidates);
  const blocked = !!name && !!chk.results[name]?.blocked;
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 420 }}>
        <h2>{t('指派 PM', 'Assign PM')}</h2>
        <div className="msub">{t('从账号中选择负责人加入本项目。', 'Pick an account to add as a PM on this project.')}</div>
        <div className="field">
          <label>{t('选择账号', 'Choose account')}</label>
          <select className="in" value={name} onChange={(e) => setName(e.target.value)} autoFocus data-testid="assign-select">
            <option value="">{t('— 请选择 —', '— select —')}</option>
            {candidates.map((n) => {
              const g = gateText(n, chk.results[n], chk.gate, lang);
              return <option key={n} value={n}>{g ? `${g.tone === 'block' ? '✗' : '⚠'} ` : ''}{n}</option>;
            })}
          </select>
          {name && <GateNote name={name} r={chk.results[name]} gate={chk.gate} testid="assign-gate" />}
        </div>
        {candidates.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('没有可指派的账号(都已在项目中)。', 'No accounts left to assign (all already on the project).')}</div>}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={!name || blocked} onClick={() => onAssign(name)} data-testid="assign-ok">{t('确认指派', 'Assign')}</button>
        </div>
      </div>
    </div>
  );
}

/* ===== REQ-045 — 阶段 5「开票 / 收尾」:已开 Invoice → 自动归档 =====
   Finance / Sales / PD / BD 有按钮;PM / Engineer 只在开过票后看到一行结果。
   项目到「完成」才出现(和原来的「标记开票」一样);旧开关标过「已开票」但没有号的,
   在这里补号。 */
function InvoiceCard({ p }: { p: Project }) {
  const { me, dispatch, setToast } = useStore();
  const { t } = useLang();
  const who = useWho();   // REQ-051: 已删除的人显示「(已删除)」
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const inv = p.invoiceClose;
  const issued = inv?.invoiceStatus === 'issued';
  const legacy = !issued && !!p.invoiced;           // 旧「已开票」开关,缺号
  const can = canMarkInvoice(me, p);
  const late = stageIdx(projStage(p)) >= stageIdx('complete');
  if (!issued && !legacy && !(late && can)) return null;

  async function undo() {
    const r = prompt(t('撤回开票的原因(选填)', 'Why withdraw the invoice? (optional)'), '');
    if (r === null) return;
    setBusy(true);
    const ok = await dispatch(p.id, { type: 'undoInvoice', reason: r });
    setBusy(false);
    if (ok) setToast(t('已撤回开票', 'Invoice withdrawn') + (p.archiveReason === 'invoiced' ? t(',项目回到项目列表', ' — the project is back in the list') : ''));
  }

  return (
    <div className="panel" data-testid="invoice-card" style={{ padding: '14px 20px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span className="panel-title" style={{ fontSize: 14 }}>{t('阶段 5 · 开票 / 收尾', 'Stage 5 · Invoice / close-out')}</span>
        <div style={{ flex: 1 }} />
        {issued ? (
          <>
            <span data-testid="invoice-status" style={{ fontSize: 13 }}>
              <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--success)' }}>{t('已开 Invoice', 'Invoice issued')}</span>{' '}
              <b className="tnum">{inv!.invoiceRef}</b>
              <span style={{ color: 'var(--text2)' }}> · {t('开票日期', 'issued')} {inv!.issuedDate ? fmtDate(parseISO(inv!.issuedDate)) : '—'}{inv!.issuedBy ? ` · ${who(inv!.issuedBy)}` : ''}</span>
            </span>
            {can && <button className="btn-line sm" data-testid="invoice-undo" disabled={busy} onClick={undo}>{t('撤回开票', 'Withdraw invoice')}</button>}
          </>
        ) : legacy ? (
          <>
            <span style={{ fontSize: 12.5, color: 'var(--warning)' }}>{t('已标「已开票」,但缺 Invoice 号 —— 补号后自动归档', 'Marked invoiced but no invoice number — add it to archive the project')}</span>
            {can && <button className="btn-navy sm" data-testid="invoice-open" onClick={() => setOpen(true)}>{t('补 Invoice 号', 'Add invoice number')}</button>}
            {can && <button className="btn-line sm" data-testid="invoice-undo" disabled={busy} onClick={undo}>{t('撤回开票', 'Withdraw invoice')}</button>}
          </>
        ) : (
          <>
            <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('项目已到收尾,开了 Invoice 之后点这里,项目会自动归档。', 'Once the invoice is out, click here — the project archives itself.')}</span>
            <button className="btn-navy sm" data-testid="invoice-open" onClick={() => setOpen(true)}>{t('已开 Invoice', 'Invoice issued')}</button>
          </>
        )}
      </div>
      {open && <InvoiceModal p={p} onClose={() => setOpen(false)} onDone={(r) => setToast(t(`已归档 · ${r}`, `Archived · ${r}`))} />}
    </div>
  );
}

/* ===== REQ-022 — 给 PM 的接单横幅 =====
   售后工作流整块对 PM 不可见,但「接受交接」是 PM 必须做的动作。
   这里只露出他需要的那一件事:简报 + 一个接单按钮。 */
function HandoverInbox({ p }: { p: Project }) {
  const { me, dispatch } = useStore();
  const { t } = useLang();
  const who = useWho();   // REQ-051: 已删除的人显示「(已删除)」
  const [busy, setBusy] = useState(false);
  const jumpRef = useJump('accept');   // REQ-074:PM 从「等我处理」点「接受交接」进来 → 滚到这里
  const h = p.handover;
  /* 只给被指派的那位 PM;PD/BD 在售后卡片里本来就能接 */
  if (!isPM(me) || !h || h.status !== 'submitted' || h.assignedPmId !== me.name) return null;

  return (
    <div className="panel" ref={jumpRef} data-testid="handover-inbox" style={{ padding: '14px 18px', marginBottom: 20, borderLeft: '3px solid var(--bronze)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)' }}>
          📥 {t('这个项目交接给你了', 'This project was handed to you')}
        </span>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>
          {who(h.submittedBy)} · {h.submittedAt ? fmtDate(new Date(h.submittedAt)) : ''}
        </span>
        <div style={{ flex: 1 }} />
        <button className="btn-navy sm" disabled={busy}
          onClick={async () => { setBusy(true); await dispatch(p.id, { type: 'acceptHandover' }); setBusy(false); }}>
          ✓ {t('接受交接,开始制作', 'Accept → start production')}
        </button>
      </div>
      {h.salesBrief && (
        <div style={{ marginTop: 10, fontSize: 12.5, whiteSpace: 'pre-wrap', background: 'var(--hover-bg)', borderRadius: 8, padding: '9px 11px' }}>
          {h.salesBrief}
        </div>
      )}
    </div>
  );
}

/* REQ-012: copy a project — whole thing, or just its schedule / checklist.
   The copy always starts clean: new NO., stage back to 售前, every status,
   date, remark and the whole post-sales workflow reset server-side. */
function CopyProjectModal({ p, onClose, onDone, onError }: {
  p: Project; onClose: () => void; onDone: (id: string) => void; onError: (msg: string) => void;
}) {
  const { t } = useLang();
  const [mode, setMode] = useState<'entire' | 'schedule' | 'checklist'>('entire');
  const [busy, setBusy] = useState(false);
  const MODES: [typeof mode, string, string, string, string][] = [
    ['entire', '复制整个项目', 'Copy entire project', '服务、排期、信息清单、联系人、服务内容全部带走(不含 Job Record 与进度)。', 'Services, schedule, checklist, contacts and scope — progress and Job Record excluded.'],
    ['schedule', '仅复制排期', 'Schedule only', '只带走各服务的阶段与周期,信息清单留空。', 'Only the phases/durations per service; the checklist starts empty.'],
    ['checklist', '仅复制信息清单', 'Checklist only', '只带走分类与信息项,排期留空。', 'Only categories and items; the schedule starts empty.'],
  ];

  async function run() {
    setBusy(true);
    const res = await fetch('/api/projects/copy', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceId: p.id, mode }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok || !data.project) { onError(data.error || t('复制失败', 'Copy failed')); return; }
    onDone(data.project.id);
  }

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 520 }}>
        <h2>{t('复制项目', 'Copy project')}</h2>
        <div className="msub">{t(`以「${p.name}」为模板新建一个项目。`, `Create a new project from "${p.name}".`)}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '4px 0 6px' }}>
          {MODES.map(([k, zh, en, dzh, den]) => (
            <label key={k} style={{
              display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', cursor: 'pointer',
              border: `1px solid ${mode === k ? 'var(--navy700)' : 'var(--border)'}`, borderRadius: 8,
              background: mode === k ? '#f2f6fd' : undefined,
            }}>
              <input type="radio" name="copy-mode" checked={mode === k} onChange={() => setMode(k)} style={{ marginTop: 3 }} />
              <span>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }}>{t(zh, en)}</span>
                <span style={{ display: 'block', fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>{t(dzh, den)}</span>
              </span>
            </label>
          ))}
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>
          {t('副本会拿到新的项目编号,阶段回到「售前」,所有状态/日期/备注/图片清空。',
             'The copy gets a new NO., returns to the Presales stage, and every status, date, note and photo is cleared.')}
        </div>
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose} disabled={busy}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" onClick={run} disabled={busy}>{busy ? t('复制中…', 'Copying…') : t('创建副本', 'Create copy')}</button>
        </div>
      </div>
    </div>
  );
}

/* ===== REQ-038: 这个项目的积分怎么来的 =====
   规则本身在「规则设置 · 积分规则」里定,是全公司口径;这里只做两件事:
   ① 把每份业务落到哪一档、几分摊开给人看(不是一个凭空的总分);
   ② 自动判不出来的(资料卡里没那个数、或落到 LED 3–7 这种区间档上),
      让 PM 就地选 —— 需求写的「无法自动判定时由 PM 选档」就是这里。 */
function PointsPanel({ p, canEd }: { p: Project; canEd: boolean }) {
  const { lang, t } = useLang();
  const { dispatch, rulesFor } = useStore();
  const rules = rulesFor(p.created);
  const { total, parts } = rulePoints(rules, p);
  const pending = parts.filter((x) => x.needsPick).length;
  const shown = projPoints(p, rules);
  /* 一份业务都没落到档上 —— 规则还接管不了,显示的是旧口径的分 */
  const fallback = !p.pointsManual && !parts.some((x) => x.source !== 'none');

  return (
    <div className="panel" style={{ padding: 20 }}>
      <div className="panel-title" style={{ fontSize: 15, marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>
        {t('积分明细', 'Points breakdown')}
        <span className="tnum" style={{ marginLeft: 'auto', fontSize: 18, fontWeight: 700, color: 'var(--navy900)' }}>{shown}</span>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', marginBottom: 10 }}>
        {p.pointsManual
          ? t(`当前是手填分,已盖过下面按规则算出的 ${total} 分。`, `Manual score in force — overrides the rule-based ${total}.`)
          : fallback
            ? t('下面各业务都还没落到档上,暂时按旧口径(难度 × 业务数)显示。选完档就按规则算。',
                'No package is tiered yet, so the legacy score (difficulty × services) still shows. Pick tiers below and the rules take over.')
            : t('按「规则设置 · 积分规则」自动计算。', 'Computed from Rules · Points rules.')}
        {pending > 0 && <b style={{ color: '#b8860b' }}> {t(`还有 ${pending} 项待选档。`, ` ${pending} still need a tier.`)}</b>}
      </div>

      {p.packages.map((pk, i) => {
        const rule = ruleFor(rules, pk.svc);
        const part = parts[i];
        const label = svcName(pk.svc, lang) + (pkgSuffix(p, i) ? ' ' + pkgSuffix(p, i) : '');
        if (!rule) return (
          <div key={i} style={{ display: 'flex', gap: 8, padding: '8px 0', borderTop: '1px solid var(--row-line2)', fontSize: 12.5 }}>
            <span style={{ flex: 1 }}>{label}</span>
            <span style={{ color: 'var(--text2)' }}>{t('未定积分规则', 'no rule')}</span>
          </div>
        );
        const tier = part.tier;
        const range = tier && tier.min != null && tier.max != null;
        return (
          <div key={i} style={{ padding: '9px 0', borderTop: '1px solid var(--row-line2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: svcColor(pk.svc), flexShrink: 0 }} />
              <span style={{ flex: 1, minWidth: 0 }}>{label}</span>
              <span className="tnum" style={{ fontWeight: 700, color: part.needsPick ? '#b8860b' : 'var(--navy900)' }}>
                {part.needsPick ? t('待选', 'pick') : part.points}
              </span>
              {part.source === 'auto' && (
                <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)', fontSize: 10 }}
                  title={rule.metric ? t(`按资料卡的「${rule.metric.zh}」自动落档`, `auto-tiered from "${rule.metric.en}"`) : undefined}>
                  {t('自动', 'auto')}
                </span>
              )}
            </div>
            {canEd && (
              <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, flexWrap: 'wrap' }}>
                <select className="in sm" style={{ flex: 1, minWidth: 150 }} value={pk.pointTier?.id || ''}
                  onChange={(e) => dispatch(p.id, { type: 'setPkgTier', pkg: i, id: e.target.value })}>
                  <option value="">{t('— 自动判档 —', '— auto —')}</option>
                  {rule.tiers.map((tr) => (
                    <option key={tr.id} value={tr.id}>
                      {(lang === 'zh' ? tr.zh : tr.en)} · {tr.min != null ? `${tr.min}–${tr.max}` : tr.points}
                    </option>
                  ))}
                </select>
                {range && (
                  <input className="in sm" type="number" step={0.5} min={tier!.min} max={tier!.max} style={{ width: 76 }}
                    title={t(`区间 ${tier!.min}–${tier!.max},按规模 / 复杂度选一个分值`, `Range ${tier!.min}–${tier!.max} — pick by scale / complexity`)}
                    key={String(pk.pointTier?.value)} defaultValue={pk.pointTier?.value ?? ''}
                    placeholder={`${tier!.min}–${tier!.max}`}
                    onBlur={(e) => {
                      const v = Number(e.target.value);
                      if (!Number.isFinite(v) || !e.target.value) return;
                      dispatch(p.id, { type: 'setPkgTier', pkg: i, id: tier!.id, value: v });
                    }} />
                )}
              </div>
            )}
          </div>
        );
      })}
      {p.packages.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)', padding: '8px 0' }}>{t('此项目暂无业务。', 'No services yet.')}</div>}
    </div>
  );
}

function OverviewTab({ p, onSchedule }: { p: Project; onSchedule: (pkg: number) => void }) {
  const { lang, t } = useLang();
  const who = useWho();   // REQ-051: 已删除的人显示「(已删除)」
  const { dispatch, me, users, rulesFor, kpiRules } = useStore();
  const canEd = canEdit(me, p);
  /* REQ-063:同一个服务包客户修改累计 ≥ N 轮(规则里的数,默认 3)→ 开原因会。登记过就不再出现 */
  const meetPks = p.packages.map((pk, pi) => ({ pk, pi })).filter((x) => needsReasonMeeting(x.pk, kpiRules.rev));
  /* REQ-051: 概览里各块分属不同模块 —— 风险 = 项目,交付日 / Buffer = 排期,联系人 = 通讯录 */
  const edRisk = canEditIn(me, p, 'projects');
  const edSched = canEditIn(me, p, 'schedule');
  const sp = schedProgress(p);
  const ip = infoProgress(p);
  const od = overdueItems(p); // already excludes dismissed risks
  const nf = nextFreeze(p);
  const slack = deliverySlack(p);
  const fin = plannedFinish(p);
  const t0 = todayMid();
  const [logOpen, setLogOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const log = p.log || [];

  /* each risk carries a stable key so it can be marked 已处理 (dismissed) */
  const risks: { key: string; title: string; detail: string; color: string; icon: string }[] = [];
  od.forEach((o) => risks.push({
    key: riskKey('od', o.pi, o.idx),
    title: t(`${o.row.task} 逾期 ${o.days} 天`, `${o.row.taskEn || o.row.task} — ${o.days}d overdue`),
    detail: `${svcName(o.pkg.svc, lang)} · ${t('应完成', 'due')} ${fmtDate(o.due)}`,
    color: 'var(--danger)', icon: 'alert',
  }));
  p.packages.forEach((pk, pi) => pk.schedule.forEach((r, i) => {
    if (r.status === 'block' && !isRiskDismissed(p, riskKey('bl', pi, i))) risks.push({
      key: riskKey('bl', pi, i),
      title: t(`${r.task} 受阻`, `${r.taskEn || r.task} — blocked`),
      detail: `${svcName(pk.svc, lang)}${r.note ? ' · ' + r.note : ''}`,
      color: 'var(--warning)', icon: 'clock',
    });
  }));
  if (nf && !risks.length) risks.push({
    key: '', // the "next freeze" hint is informational, not a clearable risk
    /* REQ-041: phase 只有中文,EN 下退到任务的英文名 —— 「Next freeze point: 信息」
       那种半截英文比什么都别扭。 */
    title: t(`下一冻结点:${nf.row.phase}`, `Next freeze point: ${nf.row.taskEn || nf.row.phase}`),
    detail: `${svcName(nf.svc, lang)}${nf.date ? ' · ' + fmtDate(nf.date) : ''} — ${t('冻结前须客户确认', 'client sign-off required before freeze')}`,
    color: 'var(--bronze)', icon: 'lock',
  });

  const team = [...new Set(p.packages.flatMap((pk) => pk.schedule.map((r) => r.assignee)).filter(Boolean))];
  const meetRiskN = useProjectMeetingRiskCount(p.id);
  const roundRiskN = useProjectRoundRiskCount(p.id);
  const matRiskN = useProjectMatRiskCount(p.id);   // REQ-066
  const openRiskCount = risks.filter((r) => r.key).length + meetPks.length + meetRiskN + roundRiskN + matRiskN;
  const dismissedKeys = p.dismissedRisks || [];

  return (
    <div className="grid-2col" style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr', gap: 20, alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 20, minWidth: 0 }}>
        {/* REQ-054:售前记录没有交接 / 完工 / 开票 —— 先转为正式项目 */}
        {isApproach(p) ? (
          <div className="panel" style={{ padding: '14px 20px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="approach-workflow-note">
            {t('售前记录:指派 PM、交接、完工、开 Invoice 请先「转为正式项目」。', 'Approach record: PM assignment, handover, completion and invoicing open once it is converted to a formal project.')}
          </div>
        ) : (<>
          <InvoiceCard p={p} />
          <WorkflowPanel p={p} users={users} me={me} dispatch={dispatch} />
        </>)}
        <div className="panel clip">
          <div className="panel-head" style={{ padding: '16px 22px' }}>
            <span className="panel-title" style={{ fontSize: 15 }}>{t('服务包', 'Service Packages')}</span>
            {/* REQ-058:信息清单含不含室内部分(项目里有室内资料组才显示) */}
            {hasInteriorGroup(p) && (
              <span className="badge" data-testid="ov-interior" style={{ background: interiorOn(p) ? '#efe9f8' : 'var(--hover-bg)', color: interiorOn(p) ? '#6B4E9E' : 'var(--text2)', fontSize: 11 }}>
                {interiorOn(p) ? (interiorAuto(p) && !p.includeInterior ? t('含室内(自动)', 'Interior included (auto)') : t('含室内', 'Interior included')) : t('不含室内', 'No interior')}
              </span>
            )}
            <span className="tnum" style={{ fontSize: 12.5, color: 'var(--text2)' }}>{sp.done}/{sp.total} · {sp.pct}%</span>
          </div>
          {p.packages.map((pk, pi) => {
            const pr = pkgProgress(pk);
            const pd = planDates(pk, pkgStart(p, pk));
            let end: Date | null = null;
            for (let i = pd.length - 1; i >= 0; i--) if (pd[i]) { end = pd[i]!.end; break; }
            const pkOver = pk.schedule.some((r, i) => r.status !== 'done' && pd[i] && pd[i]!.end < t0);
            const st = pr.pct >= 100 ? TM.done : pkOver ? TM.block : pr.pct > 0 ? TM.wip : TM.todo;
            return (
              <div key={pi} className="row-hover" onClick={() => onSchedule(pi)}
                style={{ display: 'grid', gridTemplateColumns: '1.4fr 34px 1fr 110px', gap: 14, alignItems: 'center', padding: '15px 22px', borderBottom: '1px solid var(--row-line)', cursor: 'pointer' }}>
                <div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }}>{svcName(pk.svc, lang)}</div>
                  <div className="tnum" style={{ fontSize: 11.5, color: 'var(--text2)' }}>
                    {pkgStart(p, pk) ? fmtDate(parseISO(pkgStart(p, pk))).slice(0, 6) : '—'} → {pk.delivery ? fmtDate(parseISO(pk.delivery)).slice(0, 6) : end ? fmtDate(end).slice(0, 6) : '—'} · {pk.buffer || 0}d buffer
                  </div>
                </div>
                <div>{pk.owner ? <Avatar name={pk.owner} size={28} /> : null}</div>
                <ProgressBar pct={pr.pct} color={svcColor(pk.svc)} />
                <div style={{ justifySelf: 'end' }}><Pill m={st} /></div>
              </div>
            );
          })}
        </div>

        <div className="panel clip">
          <div className="panel-head" style={{ padding: '16px 22px' }}>
            <span className="panel-title" style={{ fontSize: 15 }}>{t('风险与受阻', 'Risks & Blockers')}</span>
            <span style={{ fontSize: 12, color: 'var(--text2)' }}>{openRiskCount} {t('项', 'open')}</span>
          </div>
          {/* REQ-064:交接会议未开 / 破例开工 */}
          <ProjectMeetingRisks pid={p.id} />
          {/* REQ-065:本轮意见未发确认 / 重点修改 */}
          <ProjectRoundRisks pid={p.id} />
          <ProjectMatRisks pid={p.id} />
          {meetPks.map(({ pk, pi }) => (
            <div key={`meet-${pi}`} data-testid="risk-reason-meeting" style={{ display: 'flex', gap: 12, padding: '15px 22px', borderBottom: '1px solid var(--row-line)', alignItems: 'flex-start' }}>
              <span style={{ color: 'var(--warning)', flexShrink: 0, marginTop: 1, display: 'flex' }}><Icon name="alert" size={16} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                  {t(`${p.name} · ${svcName(pk.svc, 'zh')}修改已 ${clientRounds(pk)} 轮 → 开原因会`, `${p.name} · ${svcName(pk.svc, 'en')}: ${clientRounds(pk)} revision rounds → hold a review meeting`)}
                </div>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2, marginBottom: 6 }}>
                  {t('找出客户反复修改的原因;开完写一句结论,这条就消失(同一个服务包只提醒一次)。', 'Find out why the client keeps revising; log a one-line conclusion to clear this (shown once per service).')}
                </div>
                <ReasonMeeting p={p} pi={pi} pk={pk} rules={kpiRules.rev} compact />
              </div>
            </div>
          ))}
          {risks.length === 0 && meetPks.length === 0 && meetRiskN === 0 && roundRiskN === 0 && matRiskN === 0 && <div style={{ padding: 22, textAlign: 'center', fontSize: 13, color: 'var(--text2)' }}>{t('无逾期与受阻 — 按计划进行。', 'No open risks — on track.')}</div>}
          {risks.slice(0, 8).map((r, i) => (
            <div key={i} style={{ display: 'flex', gap: 12, padding: '15px 22px', borderBottom: '1px solid var(--row-line)', alignItems: 'flex-start' }}>
              <span style={{ color: r.color, flexShrink: 0, marginTop: 1, display: 'flex' }}><Icon name={r.icon} size={16} /></span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>{r.title}</div>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{r.detail}</div>
              </div>
              {edRisk && r.key && (
                <button className="btn-line sm" style={{ flexShrink: 0 }} title={t('标记为已处理,从风险列表清除', 'Mark handled and clear from the risk list')}
                  onClick={() => dispatch(p.id, { type: 'dismissRisk', key: r.key })}>✓ {t('已处理', 'Handled')}</button>
              )}
            </div>
          ))}
          {dismissedKeys.length > 0 && (
            <div style={{ padding: '10px 22px', fontSize: 12, color: 'var(--text2)', display: 'flex', alignItems: 'center', gap: 8, background: 'var(--hover-bg)' }}>
              <span>{t(`已忽略 ${dismissedKeys.length} 项风险`, `${dismissedKeys.length} risk(s) dismissed`)}</span>
              {edRisk && (
                <button className="btn-line sm" onClick={() => dismissedKeys.forEach((k) => dispatch(p.id, { type: 'restoreRisk', key: k }))}>
                  ↺ {t('全部恢复', 'Restore all')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="panel" style={{ padding: 20 }}>
          <div className="panel-title" style={{ fontSize: 15, marginBottom: 14 }}>{t('交付核算', 'Delivery Check')}</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13 }}>
            <Row k={t('计划完成', 'Planned finish')} v={fin ? fmtDate(fin) : '—'} />
            {/* REQ-039: 交付日 / Buffer 之前只有建项目时能填。Job Record 那张只读表
                在显示交付日,总得有个地方改得动 —— 就在这里改。 */}
            {edSched ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ color: 'var(--text2)' }}>{t('交付日', 'Required delivery')}</span>
                <input className="in sm" type="date" aria-label={t('交付日', 'Required delivery')}
                  style={{ width: 152 }} value={p.delivery || ''}
                  onChange={(e) => dispatch(p.id, { type: 'setDelivery', value: e.target.value })} />
              </div>
            ) : <Row k={t('交付日', 'Required delivery')} v={p.delivery ? fmtDate(parseISO(p.delivery)) : '—'} />}
            {edSched ? (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ color: 'var(--text2)' }}>Buffer</span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {/* 数字框按 onBlur 存 —— 逐键触发的话每敲一位就是一次版本写入 */}
                  <input className="in sm" type="number" min={0} max={365} aria-label="Buffer"
                    style={{ width: 74 }} key={p.buffer || 0} defaultValue={p.buffer || 0}
                    onBlur={(e) => {
                      const v = Math.max(0, Math.min(365, parseInt(e.target.value) || 0));
                      if (v !== (p.buffer || 0)) dispatch(p.id, { type: 'setBuffer', value: v });
                    }} />
                  <span style={{ color: 'var(--text2)', fontSize: 12 }}>{t('天', 'days')}</span>
                </span>
              </div>
            ) : <Row k="Buffer" v={t(`${p.buffer || 0} 天`, `${p.buffer || 0} days`)} />}
            <Row k={t('信息确认', 'Info checklist')} v={`${ip.done}/${ip.total} · ${ip.pct}%`} />
            <Row k={t('积分', 'Points')} v={String(projPoints(p, rulesFor(p.created)))} />
            <div style={{ borderTop: '1px solid var(--row-line)', paddingTop: 10, fontWeight: 600, color: slack === null ? 'var(--text2)' : slack >= 0 ? 'var(--success)' : 'var(--danger)' }}>
              {slack === null ? t('填交付日后自动核算', 'Set a delivery date to auto-check')
                : slack >= 0 ? t(`✓ 富余 ${slack} 天(含 buffer)`, `✓ ${slack} days slack (incl. buffer)`)
                : t(`⚠ 超出 ${-slack} 天 — 需压缩或提前拿资料`, `⚠ ${-slack} days over — compress or get info earlier`)}
            </div>
          </div>
        </div>

        <PointsPanel p={p} canEd={canEd} />

        <div className="panel" style={{ padding: 20 }}>
          <div className="panel-title" style={{ fontSize: 15, marginBottom: 8 }}><Icon name="users" style={{ color: 'var(--navy700)' }} />{t('项目团队', 'Assigned Team')}</div>
          {(p.owners || []).map((n) => (
            <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0', borderTop: '1px solid var(--row-line2)' }}>
              <Avatar name={n} size={30} />
              <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600 }}>{who(n)}</div><div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('项目经理', 'Project Manager')}</div></div>
            </div>
          ))}
          {team.map((n) => (
            <div key={n} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 0', borderTop: '1px solid var(--row-line2)' }}>
              <Avatar name={n} size={30} />
              <div style={{ flex: 1 }}><div style={{ fontSize: 13, fontWeight: 600 }}>{who(n)}</div><div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('制作', 'Production')}</div></div>
              <span className="tnum" style={{ fontSize: 11.5, color: 'var(--text2)' }}>
                {p.packages.reduce((a, pk) => a + pk.schedule.filter((r) => r.assignee === n && r.status !== 'done').length, 0)} {t('项未完成', 'open')}
              </span>
            </div>
          ))}
          {(p.owners || []).length === 0 && team.length === 0 && !(p.trainees || []).length && <div style={{ fontSize: 12.5, color: 'var(--text2)', padding: '8px 0' }}>{t('尚未指派人员', 'No one assigned yet')}</div>}
          <Trainees p={p} />
        </div>

        {/* R5-2 联系人 · REQ-030: 默认只读展示,点「编辑」才进编辑态 */}
        {canSeeModule(me, 'contacts') && <ContactsPanel p={p} canEd={canEditIn(me, p, 'contacts')} />}

        <div className="panel" style={{ padding: 20 }}>
          <div className="panel-title" style={{ fontSize: 15, marginBottom: 8, cursor: 'pointer' }} onClick={() => setLogOpen(!logOpen)}>
            {t('操作记录', 'Recent Activity')}
            <span className="tnum" style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text2)', fontWeight: 500 }}>{log.length}</span>
          </div>
          {(logOpen ? log.slice(0, 20) : log.slice(0, 5)).map((e, i) => (
            <div key={i} style={{ display: 'flex', gap: 11, padding: '8px 0', borderTop: '1px solid var(--row-line2)' }}>
              <Avatar name={e.by} size={24} />
              <div style={{ flex: 1, lineHeight: 1.4, minWidth: 0 }}>
                <div style={{ fontSize: 12.5 }}><b style={{ fontWeight: 600 }}>{who(e.by)}</b> {logText(e, lang)}</div>
                <div className="tnum" style={{ fontSize: 11, color: 'var(--text2)' }}>{fmtDate(new Date(e.at))} {new Date(e.at).toTimeString().slice(0, 5)}</div>
              </div>
            </div>
          ))}
          {log.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)', padding: '8px 0' }}>{t('暂无操作记录', 'No activity yet')}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {log.length > 5 && (
              <button className="btn-line sm" onClick={() => setLogOpen(!logOpen)}>
                {logOpen ? t('收起', 'Collapse') : t(`查看更多 (${log.length})`, `Show more (${log.length})`)}
              </button>
            )}
            <button className="btn-line sm" onClick={() => setHistoryOpen(true)} title={t('永久审计记录(不受 200 条上限影响)', 'Permanent audit trail (not capped)')}>
              🗂 {t('完整历史', 'Full history')}
            </button>
          </div>
        </div>
      </div>
      {historyOpen && <HistoryModal pid={p.id} onClose={() => setHistoryOpen(false)} />}
    </div>
  );
}

/* v2.2 Version 1A · S2 — post-sales workflow panel (handover step live;
   completion / approval / finance land in later stages). */
const PROD_LABEL: Record<string, [string, string, string]> = {
  in_progress: ['进行中', 'In progress', 'var(--info)'],
  completion_review: ['完成审核中', 'Completion review', 'var(--warning)'],
  production_completed: ['制作完成', 'Production completed', 'var(--success)'],
};
const COMM_LABEL: Record<string, [string, string, string]> = {
  not_ready: ['未就绪', 'Not ready', 'var(--text2)'],
  pending_invoice: ['待开票', 'Pending invoice', 'var(--warning)'],
  invoiced: ['已开票', 'Invoiced', 'var(--info)'],
  payment_pending: ['收款中', 'Payment pending', 'var(--warning)'],
  payment_received: ['已收款', 'Payment received', 'var(--success)'],
  overdue: ['逾期', 'Overdue', 'var(--danger)'],
};

function WorkflowPanel({ p, users, me, dispatch }: {
  p: Project; users: import('@/lib/types').User[]; me: import('@/lib/permissions').Identity;
  dispatch: (pid: string, a: import('@/server/actions').ProjectAction) => Promise<boolean>;
}) {
  const { lang, t } = useLang();
  const who = useWho();   // REQ-051: 已删除的人显示「(已删除)」
  /* REQ-074:从「等我处理」/「代办」点进来(view.sub === 'wf')→ 滚到这一块 */
  const wfRef = useJump('wf');
  const h = p.handover;
  const canSubmit = canCommercial(me, p);
  const isAssignedPm = !!h && me.name === h.assignedPmId;
  const pmNames = users.filter((u) => u.role === 'pm' || u.role === 'member' || u.role === 'director' || u.role === 'bd').map((u) => u.name);
  const [brief, setBrief] = useState('');
  const [pm, setPm] = useState('');
  const [busy, setBusy] = useState(false);
  /* REQ-062:接单 PM 会成为负责 PM —— 同样看派项目限制 */
  const chk = useAssignCheck({ pid: p.id }, canSubmit ? pmNames : []);
  const pmBlocked = !!pm && !!chk.results[pm]?.blocked && !(p.owners || []).includes(pm);
  const pmOpt = (n: string) => { const g = (p.owners || []).includes(n) ? null : gateText(n, chk.results[n], chk.gate, lang); return <option key={n} value={n}>{g ? `${g.tone === 'block' ? '✗' : '⚠'} ` : ''}{n}</option>; };
  const cr = p.completionReview;
  const sv = p.salesVerification;
  const inv = p.invoiceClose;
  const pr = p.paymentRisk;
  const canEd = canEdit(me, p);
  const canApprove = canDecide(me);
  const canFin = canEditFinance(me);
  const [cSummary, setCSummary] = useState('');
  const [cLinks, setCLinks] = useState('');
  /* REQ-102:提交完成包第一步「核对数量」;qtyOk = 这一步过了 */
  const q102 = useQtyStep(p);
  const [qtyOk, setQtyOk] = useState(false);
  const [pdNote, setPdNote] = useState('');
  /* REQ-022: 交接块「接收后收起」的展开状态 + 提交到接收之间的修改态 */
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [editHandover, setEditHandover] = useState(false);
  const [scopeOk, setScopeOk] = useState(true);
  const [jobOk, setJobOk] = useState(true);
  const [invAllowed, setInvAllowed] = useState(true);
  const [varNote, setVarNote] = useState('');
  const [varAffects, setVarAffects] = useState(false);
  const prodDone = p.productionStatus === 'production_completed';

  const prod = PROD_LABEL[p.productionStatus || 'in_progress'];
  const comm = COMM_LABEL[p.commercialStatus || 'not_ready'];
  const badge = (l: [string, string, string]) => (
    <span className="badge" style={{ background: 'var(--hover-bg)', color: l[2] }}>
      <span className="bdot" style={{ background: l[2] }} />{lang === 'zh' ? l[0] : l[1]}
    </span>
  );

  /* REQ-067:Sales 提交时不指定 PM(PD / BD 指派);PD / BD 自己提交可以直接选 */
  const canPick = canAssign(me, p);
  const lead = (p.owners || [])[0] || '';
  async function submit() {
    setBusy(true);
    await dispatch(p.id, { type: 'submitHandover', salesBrief: brief, ...(canPick && pm ? { assignedPmId: pm } : {}) } as never);
    setBusy(false);
  }

  /* §5.1 six-step timeline — each step derives done/current/pending from block timestamps */
  const dz = (ts?: number) => (ts ? fmtDate(new Date(ts)).slice(0, 6) : '');
  const steps: { zh: string; en: string; done: boolean; at: string; who: string }[] = [
    { zh: '交接', en: 'Handover', done: !!h && h.status === 'accepted', at: dz(h?.submittedAt), who: who(h?.submittedBy) },
    { zh: '完成包', en: 'Completion', done: !!cr && (cr.status === 'submitted' || cr.approval?.status === 'approved'), at: dz(cr?.submittedAt), who: who(cr?.submittedBy) },
    { zh: 'PD 审批', en: 'PD approval', done: cr?.approval?.status === 'approved', at: dz(cr?.approval?.decidedAt), who: who(cr?.approval?.pdId) },
    { zh: 'Sales 核对', en: 'Sales verify', done: sv?.status === 'verified', at: dz(sv?.at), who: who(sv?.by) },
    { zh: '开票', en: 'Invoice', done: inv?.invoiceStatus === 'issued', at: '', who: inv?.invoiceRef || '' },
    { zh: '收款', en: 'Payment', done: inv?.paymentStatus === 'received', at: '', who: '' },
  ];
  const curIdx = steps.findIndex((s) => !s.done);

  /* ===== REQ-022 — 按角色决定这张卡片露出多少 =====
     PM 整块不见(连时间线也不留),其余角色只看到自己要动手的那几块。
     ④⑤⑥(核对/开票/收款)再叠一条阶段闸:项目没做完就没有可核对的东西。 */
  const lateStage = stageIdx(projStage(p)) >= stageIdx('complete');
  const seeHandover   = canSeeHandoverBlock(me);
  const seeCompletion = canSeeCompletionBlock(me);
  const seeVerify     = canSeeVerifyBlock(me) && lateStage;
  const seeFinance    = canSeeFinanceBlock(me) && lateStage;
  const anyBlock = seeHandover || seeCompletion || seeVerify || seeFinance;
  /* 一块都看不到、时间线也不给,就整张卡片不渲染(不占位、不留空白) */
  if (!canSeeWorkflow(me) || (!anyBlock && !canSeeWorkflowTimeline(me))) return null;

  return (
    <div className="panel" style={{ padding: 20 }} ref={wfRef} id="wf-panel" data-testid="wf-panel">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <span className="panel-title" style={{ fontSize: 15 }}>{t('售后工作流', 'Post-sales workflow')}</span>
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--text2)' }}>{t('制作', 'Production')}</span>{badge(prod)}
        <span style={{ fontSize: 11, color: 'var(--text2)' }}>{t('商业', 'Commercial')}</span>{badge(comm)}
      </div>

      {/* six-step progress timeline */}
      <div style={{ display: 'flex', alignItems: 'flex-start', overflowX: 'auto', gap: 0, marginBottom: 16, padding: '2px 0' }}>
        {steps.map((s, i) => {
          const isCur = i === curIdx;
          const color = s.done ? 'var(--success)' : isCur ? 'var(--bronze)' : 'var(--border)';
          const txt = s.done ? 'var(--navy900)' : isCur ? 'var(--bronze)' : 'var(--text2)';
          return (
            <div key={i} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 78, flex: 1, position: 'relative' }}>
              {i > 0 && <div style={{ position: 'absolute', top: 8, left: 'calc(-50% + 9px)', width: 'calc(100% - 18px)', height: 2, background: steps[i - 1].done ? 'var(--success)' : 'var(--border)' }} />}
              <div style={{ width: 18, height: 18, borderRadius: '50%', border: `2px solid ${color}`, background: s.done ? 'var(--success)' : 'var(--card)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1, flexShrink: 0 }}>
                {s.done && <span style={{ color: '#fff', fontSize: 10, lineHeight: 1 }}>✓</span>}
                {isCur && !s.done && <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--bronze)' }} />}
              </div>
              <div style={{ fontSize: 10.5, fontWeight: s.done || isCur ? 700 : 500, color: txt, marginTop: 5, textAlign: 'center', whiteSpace: 'nowrap' }}>{i + 1}. {lang === 'zh' ? s.zh : s.en}</div>
              {(s.at || s.who) && <Ell className="tnum" style={{ fontSize: 9.5, color: 'var(--text2)', marginTop: 1, textAlign: 'center', maxWidth: 76 }}>{[s.who, s.at].filter(Boolean).join(' · ')}</Ell>}
            </div>
          );
        })}
      </div>

      {/* Step 1 — Sales → PM handover (REQ-022: Sales / PD·BD only) */}
      {seeHandover && (h && h.status === 'accepted' && !handoverOpen ? (
        /* REQ-022: PM 接收之后「交接即结束」—— 收成一行摘要,想看再展开。
           提交到接收之间不收,那段时间 Sales 还要能改。 */
        <div style={{ border: '1px solid var(--row-line)', borderRadius: 10, padding: '11px 14px', display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--success)', fontWeight: 600, fontSize: 12.5 }}>✓ {t('已交接给', 'Handed to')} {who(h.assignedPmId)}</span>
          <span style={{ fontSize: 12, color: 'var(--text2)' }}>
            · {who(h.submittedBy)} {h.submittedAt ? fmtDate(new Date(h.submittedAt)) : ''}
          </span>
          <div style={{ flex: 1 }} />
          <button className="btn-line sm" onClick={() => setHandoverOpen(true)}>{t('展开', 'Expand')}</button>
        </div>
      ) : (
      <div style={{ border: '1px solid var(--row-line)', borderRadius: 10, padding: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>① {t('交接:Sales → PM', 'Handover: Sales → PM')}</span>
          <div style={{ flex: 1 }} />
          {h && h.status === 'accepted' && (
            <button className="btn-line sm" onClick={() => setHandoverOpen(false)}>{t('收起', 'Collapse')}</button>
          )}
        </div>

        {(!h || h.status === 'not_started') && (
          canSubmit ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              <textarea className="in" placeholder={t('交接简报:范围 / 商务要点 / 客户注意事项…', 'Handover brief: scope / commercials / client notes…')}
                value={brief} onChange={(e) => setBrief(e.target.value)} style={{ minHeight: 64 }} />
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                {canPick ? (
                  <select className="in sm" value={pm} onChange={(e) => setPm(e.target.value)} style={{ minWidth: 180 }} data-testid="handover-pm">
                    <option value="">{lead ? t(`— 交给负责 PM ${lead} —`, `— to the lead PM ${lead} —`) : t('— 提交后再指派 —', '— assign after submitting —')}</option>
                    {pmNames.map(pmOpt)}
                  </select>
                ) : (
                  <span style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="handover-pm-note">
                    {lead ? t(`提交后交给负责 PM ${who(lead)}`, `Goes to the lead PM ${who(lead)}`) : t('提交后由 PD / BD 指派负责 PM', 'PD / BD assign the lead PM after you submit')}
                  </span>
                )}
                <button className="btn-navy sm" disabled={busy || (canPick && !!pm && pmBlocked)} onClick={submit} data-testid="handover-submit">{t('提交交接', 'Submit handover')}</button>
              </div>
              {canPick && pm && !(p.owners || []).includes(pm) && <GateNote name={pm} r={chk.results[pm]} gate={chk.gate} testid="handover-gate" />}
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('等待 Sales 发起交接。', 'Waiting for Sales to start the handover.')}</div>
          )
        )}

        {h && h.status === 'submitted' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 12.5 }} data-testid="handover-status">
              {h.assignedPmId
                ? <>{t('已交接给', 'Handed to')} <b style={{ color: 'var(--navy900)' }}>{who(h.assignedPmId)}</b> · <span style={{ color: 'var(--warning)' }}>{t('待接单', 'awaiting acceptance')}</span></>
                : <span style={{ color: 'var(--warning)', fontWeight: 600 }}>{t('待 PD / BD 指派负责 PM', 'Waiting for PD / BD to assign the lead PM')}{canPick ? t('（在上面「负责 / 后备 PM」里指派）', ' (use “Lead / backup PM” above)') : ''}</span>}
              <span style={{ color: 'var(--text2)' }}> · {who(h.submittedBy)} {fmtDate(new Date(h.submittedAt))}</span>
            </div>
            {h.salesBrief && <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', background: 'var(--hover-bg)', borderRadius: 8, padding: '9px 11px' }}>{h.salesBrief}</div>}
            {!!h.assignedPmId && (isAssignedPm || isFull(me)) && (
              <button className="btn-navy sm" style={{ alignSelf: 'flex-start' }} onClick={() => dispatch(p.id, { type: 'acceptHandover' })}>
                ✓ {t('接受交接,进入生产', 'Accept handover → Production')}
              </button>
            )}
            {/* REQ-022: 提交到接收之间 Sales 仍可修改简报 / 换人 */}
            {canSubmit && (editHandover ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9, borderTop: '1px solid var(--row-line)', paddingTop: 10 }}>
                <textarea className="in" value={brief} onChange={(e) => setBrief(e.target.value)} style={{ minHeight: 64 }}
                  placeholder={t('交接简报:范围 / 商务要点 / 客户注意事项…', 'Handover brief: scope / commercials / client notes…')} />
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  {/* REQ-067:换 PM 只有 PD / BD;Sales 只改简报 */}
                  {canPick && (
                    <select className="in sm" value={pm} onChange={(e) => setPm(e.target.value)} style={{ minWidth: 180 }}>
                      <option value="">{t('— 指派接单 PM —', '— assign PM —')}</option>
                      {pmNames.map(pmOpt)}
                    </select>
                  )}
                  <button className="btn-navy sm" disabled={busy || (canPick && ((!pm && !!h.assignedPmId) || pmBlocked))}
                    onClick={async () => {
                      setBusy(true);
                      /* 走 editHandover 而不是 submitHandover —— 后者一个工作流版本
                         只允许提交一次(防重复提交),改内容不该消耗那把钥匙。 */
                      const ok = await dispatch(p.id, { type: 'editHandover', salesBrief: brief, ...(canPick && pm ? { assignedPmId: pm } : {}) } as never);
                      setBusy(false);
                      if (ok) setEditHandover(false);
                    }}>{t('保存修改', 'Save changes')}</button>
                  <button className="btn-line sm" onClick={() => setEditHandover(false)}>{t('取消', 'Cancel')}</button>
                </div>
                {pm && !(p.owners || []).includes(pm) && <GateNote name={pm} r={chk.results[pm]} gate={chk.gate} />}
              </div>
            ) : (
              <button className="btn-line sm" style={{ alignSelf: 'flex-start' }} data-testid="handover-edit"
                title={canPick ? t('PM 接收前还可以改简报或换人', 'Editable until the PM accepts') : t('PM 接收前还可以改简报', 'The brief is editable until the PM accepts')}
                onClick={() => { setBrief(h.salesBrief || ''); setPm(h.assignedPmId || ''); setEditHandover(true); }}>
                ✎ {t('修改交接', 'Edit handover')}
              </button>
            ))}
          </div>
        )}

        {h && h.status === 'accepted' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ fontSize: 12.5, color: 'var(--success)', fontWeight: 600 }}>
              ✓ {t('已接单 · 进入生产', 'Accepted · in production')}
              <span style={{ color: 'var(--text2)', fontWeight: 400 }}> · {who(h.assignedPmId)} {h.briefingAt ? fmtDate(new Date(h.briefingAt)) : ''}</span>
            </div>
            {h.salesBrief && <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', background: 'var(--hover-bg)', borderRadius: 8, padding: '9px 11px' }}>{h.salesBrief}</div>}
          </div>
        )}
      </div>
      ))}

      {/* Step 2 — completion package + PD approval (REQ-022: PD / BD only；
          PM 的提交入口已移到排期页底部 CompletionCard) */}
      {seeCompletion && h && h.status === 'accepted' && cr && (
        <div style={{ border: '1px solid var(--row-line)', borderRadius: 10, padding: 14, marginTop: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)', marginBottom: 8 }}>
            ② {t('完成包 + PD 审批', 'Completion package + PD approval')}
          </div>

          {cr.status !== 'submitted' && cr.approval?.status !== 'approved' && (
            canEd ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                {cr.approval?.status === 'changes_requested' || cr.approval?.status === 'rejected' ? (
                  <div style={{ fontSize: 12.5, color: 'var(--danger)', background: '#fbe9e7', borderRadius: 8, padding: '8px 11px' }}>
                    {t('PD 退回', 'Returned by PD')}{cr.approval.note ? ' — ' + cr.approval.note : ''} · {t('请修正后重新提交', 'fix and resubmit')}
                  </div>
                ) : null}
                {q102.need && !qtyOk ? (
                  <QtyStep q={q102} onDone={() => setQtyOk(true)} />
                ) : (
                  <>
                    {q102.need && <QtyStepDone q={q102} onBack={() => setQtyOk(false)} />}
                    {q102.need && <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t('第 2 步：完成说明', 'Step 2: Completion notes')}</b>}
                    <textarea className="in" placeholder={t('完成说明:交付了什么 / 版本 / 备注…', 'What was delivered / version / notes…')}
                      value={cSummary} onChange={(e) => setCSummary(e.target.value)} style={{ minHeight: 56 }} />
                    <input className="in sm" placeholder={t('成品链接 / 路径(可多行)', 'Deliverable links / paths')}
                      value={cLinks} onChange={(e) => setCLinks(e.target.value)} />
                    <button className="btn-navy sm" style={{ alignSelf: 'flex-start' }} disabled={busy} data-testid="wf-completion-submit"
                      onClick={async () => {
                        if (q102.need && q102.missing) { setQtyOk(false); return; }
                        setBusy(true);
                        const ok = await dispatch(p.id, { type: 'submitCompletion', summary: cSummary, links: cLinks, ...(q102.need ? { qty: q102.payload } : {}) });
                        setBusy(false);
                        if (ok) { setQtyOk(false); q102.reset(); }
                      }}>
                      {t('提交完成包', 'Submit completion package')}
                    </button>
                  </>
                )}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('等待 PM 提交完成包。', 'Waiting for the PM to submit the completion package.')}</div>
            )
          )}

          {cr.status === 'submitted' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: 12.5 }}>
                <span style={{ color: 'var(--warning)' }}>{t('待 PD 审批', 'Awaiting PD approval')}</span>
                <span style={{ color: 'var(--text2)' }}> · {who(cr.submittedBy)} {fmtDate(new Date(cr.submittedAt))}</span>
              </div>
              {cr.summary && <div style={{ fontSize: 12.5, whiteSpace: 'pre-wrap', background: 'var(--hover-bg)', borderRadius: 8, padding: '9px 11px' }}>{cr.summary}</div>}
              {cr.links && <div style={{ fontSize: 12, color: 'var(--navy700)', whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>🔗 {cr.links}</div>}
              {/* REQ-102:PD / BD 审批时看的数量对比(交接时 ↔ PM 填的实际完成) */}
              <QtyCompare p={p} testid="qty-compare-pack" />
              {canApprove && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 7, borderTop: '1px solid var(--row-line)', paddingTop: 10 }}>
                  <input className="in sm" placeholder={t('批复 / 退回原因(退回时必填)', 'Decision note (required when returning)')} value={pdNote} onChange={(e) => setPdNote(e.target.value)} />
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button className="btn-navy sm" onClick={() => dispatch(p.id, { type: 'decideCompletion', decision: 'approved', note: pdNote })}>{t('批准', 'Approve')}</button>
                    <button className="btn-line sm" onClick={() => { if (!pdNote.trim()) { alert(t('请填写退回原因', 'Please add a reason')); return; } dispatch(p.id, { type: 'decideCompletion', decision: 'changes_requested', note: pdNote }); }}>{t('要求修改', 'Request changes')}</button>
                    <button className="btn-line sm danger" onClick={() => { if (!pdNote.trim()) { alert(t('请填写退回原因', 'Please add a reason')); return; } dispatch(p.id, { type: 'decideCompletion', decision: 'rejected', note: pdNote }); }}>{t('驳回', 'Reject')}</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {cr.approval?.status === 'approved' && (
            <div style={{ fontSize: 12.5, color: 'var(--success)', fontWeight: 600 }}>
              ✓ {t('PD 已批准 · 制作完成', 'PD approved · production completed')}
              <span style={{ color: 'var(--text2)', fontWeight: 400 }}> · {who(cr.approval.pdId)} {cr.approval.decidedAt ? fmtDate(new Date(cr.approval.decidedAt)) : ''}</span>
              {cr.approval.note ? <span style={{ color: 'var(--text2)', fontWeight: 400 }}> — {cr.approval.note}</span> : null}
              <div style={{ fontSize: 11.5, color: 'var(--text2)', fontWeight: 400, marginTop: 4 }}>{t('等待 Sales 核对后开票(下一阶段)。', 'Awaiting Sales verification before invoicing (next stage).')}</div>
            </div>
          )}
        </div>
      )}

      {/* Step 3 — Sales verify (REQ-022: Sales / PD·BD，且项目已进入「完成」阶段) */}
      {seeVerify && prodDone && sv && (
        <div style={{ border: '1px solid var(--row-line)', borderRadius: 10, padding: 14, marginTop: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)', marginBottom: 8 }}>③ {t('Sales 核对', 'Sales verification')}</div>
          {/* REQ-102:Sales 核对范围时,数量对比就在旁边 —— 多做了的对应变更报价,少做了的对应最终发票 */}
          {hasCompare(p) && <div style={{ marginBottom: 10 }}><QtyCompare p={p} testid="qty-compare-verify" /></div>}
          {sv.status === 'verified' ? (
            <div style={{ fontSize: 12.5, color: 'var(--success)', fontWeight: 600 }}>
              ✓ {t('已核对', 'Verified')} · {sv.finalInvoiceAllowed ? t('允许开票', 'invoice allowed') : t('暂不开票', 'invoice held')}
              <span style={{ color: 'var(--text2)', fontWeight: 400 }}> · {who(sv.by)} {sv.at ? fmtDate(new Date(sv.at)) : ''}</span>
            </div>
          ) : canCommercial(me, p) ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {sv.variationStatus === 'reapproval' && <div style={{ fontSize: 12, color: 'var(--danger)' }}>{t('有 Variation 待重新审批,核对暂不可用。', 'A variation needs re-approval before verifying.')}</div>}
              <label style={{ fontSize: 12.5, display: 'flex', gap: 7, alignItems: 'center' }}><input type="checkbox" checked={scopeOk} onChange={(e) => setScopeOk(e.target.checked)} /> {t('交付范围与报价一致', 'Scope matches quote')}</label>
              <label style={{ fontSize: 12.5, display: 'flex', gap: 7, alignItems: 'center' }}><input type="checkbox" checked={jobOk} onChange={(e) => setJobOk(e.target.checked)} /> {t('Job Order 已更新', 'Job order updated')}</label>
              <label style={{ fontSize: 12.5, display: 'flex', gap: 7, alignItems: 'center', fontWeight: 600 }}><input type="checkbox" checked={invAllowed} onChange={(e) => setInvAllowed(e.target.checked)} /> {t('允许开具最终发票', 'Allow final invoice')}</label>
              <button className="btn-navy sm" style={{ alignSelf: 'flex-start' }} disabled={sv.variationStatus === 'reapproval'}
                onClick={() => dispatch(p.id, { type: 'salesVerify', scopeMatches: scopeOk, jobOrderUpdated: jobOk, finalInvoiceAllowed: invAllowed })}>{t('确认核对', 'Confirm verification')}</button>
              <div style={{ borderTop: '1px dashed var(--row-line)', paddingTop: 8, marginTop: 2 }}>
                <div className="mini-label" style={{ marginBottom: 5 }}>{t('提出 Variation(范围/报价变更)', 'Raise a Variation')}</div>
                <input className="in sm" placeholder={t('变更说明', 'Variation note')} value={varNote} onChange={(e) => setVarNote(e.target.value)} style={{ marginBottom: 6 }} />
                <label style={{ fontSize: 12, display: 'flex', gap: 7, alignItems: 'center', marginBottom: 6 }}><input type="checkbox" checked={varAffects} onChange={(e) => setVarAffects(e.target.checked)} /> {t('影响报价/范围/交付日(需重走 PD 审批)', 'Affects quote/scope/date (re-approval)')}</label>
                <button className="btn-line sm" onClick={() => { if (!varNote.trim()) { alert(t('请填写变更说明', 'Add a note')); return; } dispatch(p.id, { type: 'raiseVariation', affectsQuote: varAffects, note: varNote }); }}>{t('提交 Variation', 'Submit variation')}</button>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('等待 Sales 核对。', 'Waiting for Sales to verify.')}</div>
          )}
        </div>
      )}

      {/* Step 4 — Finance: invoice + payment status (REQ-022: Finance 可操作，Sales / PD·BD 只读) */}
      {seeFinance && sv && sv.status === 'verified' && sv.finalInvoiceAllowed && inv && (
        <div style={{ border: '1px solid var(--row-line)', borderRadius: 10, padding: 14, marginTop: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)', marginBottom: 4 }}>④ {t('Finance 开票 / 收款', 'Finance: invoice / payment')}</div>
          <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 10 }}>{t('仅记录状态与单号,不记金额(以现有 Finance 系统为准)。', 'Status & reference only — no amounts (source of truth is your Finance system).')}</div>
          {canFin ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <FinIn label={t('发票号 Invoice Ref', 'Invoice Ref')} v={inv.invoiceRef} onSave={(x) => dispatch(p.id, { type: 'editFinance', field: 'invoiceRef', value: x })} />
              <FinIn label={t('开票日期', 'Issued date')} v={inv.issuedDate} type="date" onSave={(x) => dispatch(p.id, { type: 'editFinance', field: 'issuedDate', value: x })} />
              <FinIn label={t('到期日 Due date', 'Payment due')} v={inv.dueDate} type="date" onSave={(x) => dispatch(p.id, { type: 'editFinance', field: 'dueDate', value: x })} />
              <FinIn label={t('备注 Finance note', 'Finance note')} v={inv.financeNote} onSave={(x) => dispatch(p.id, { type: 'editFinance', field: 'financeNote', value: x })} />
              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', borderTop: '1px solid var(--row-line)', paddingTop: 9 }}>
                <span className="mini-label">{t('开票', 'Invoice')}: <b>{inv.invoiceStatus}</b></span>
                {inv.invoiceStatus !== 'issued' && <button className="btn-navy sm" onClick={() => dispatch(p.id, { type: 'setInvoiceStatus', value: 'issued', reason: '' })}>{t('开票 Issue', 'Issue')}</button>}
                {inv.invoiceStatus === 'issued' && <button className="btn-line sm danger" onClick={() => { const r = prompt(t('作废原因', 'Cancellation reason')); if (r) dispatch(p.id, { type: 'setInvoiceStatus', value: 'cancelled', reason: r }); }}>{t('作废', 'Cancel')}</button>}
              </div>
              {inv.invoiceStatus === 'issued' && (
                <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className="mini-label">{t('收款', 'Payment')}: <b>{inv.paymentStatus}</b></span>
                  {['partial', 'received', 'overdue'].map((s) => (
                    <button key={s} className="btn-line sm" onClick={() => dispatch(p.id, { type: 'setPaymentStatus', value: s as any })}>{s}</button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>
              {t('发票', 'Invoice')}: <b>{inv.invoiceRef || '—'}</b> · {inv.invoiceStatus} · {t('收款', 'Payment')}: {inv.paymentStatus}
              {inv.dueDate ? ` · ${t('到期', 'due')} ${inv.dueDate}` : ''}
              <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 4 }}>{t('仅 Finance 可编辑。', 'Finance only can edit.')}</div>
            </div>
          )}
        </div>
      )}

      {/* Payment Risk — non-blocking banner + control
          (REQ-022: 属于售后商业信息,跟着开票/收款那一闸走) */}
      {seeFinance && pr && (pr.level !== 'none' || canCommercial(me, p)) && (
        <div style={{ borderRadius: 10, padding: '10px 14px', marginTop: 12, background: pr.level === 'high' ? '#fbe9e7' : pr.level === 'watch' ? '#fbf0dc' : 'var(--hover-bg)', border: '1px solid var(--row-line)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12.5, fontWeight: 700, color: pr.level === 'high' ? '#b23a32' : pr.level === 'watch' ? '#a8690b' : 'var(--text2)' }}>
              {t('收款风险', 'Payment risk')}: {pr.level === 'none' ? t('无', 'none') : pr.level === 'watch' ? t('关注', 'watch') : t('高', 'high')}
              {pr.depositRequired ? ` · ${t('定金', 'deposit')} ${pr.depositStatus}` : ''}
            </span>
            <div style={{ flex: 1 }} />
            {canCommercial(me, p) && (
              <select className="in sm" style={{ width: 'auto' }} value={pr.level} onChange={(e) => dispatch(p.id, { type: 'setPaymentRisk', depositRequired: pr.depositRequired, depositStatus: pr.depositStatus, level: e.target.value as any })}>
                <option value="none">{t('无风险', 'none')}</option><option value="watch">{t('关注', 'watch')}</option><option value="high">{t('高风险', 'high')}</option>
              </select>
            )}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 3 }}>{t('提示用,不阻断流程。', 'Advisory only — does not block the workflow.')}</div>
        </div>
      )}
    </div>
  );
}

/* small finance field with blur-to-save */
function FinIn({ label, v, type, onSave }: { label: string; v: string; type?: string; onSave: (x: string) => void }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11, color: 'var(--text2)' }}>
      {label}
      <input className="in sm" type={type || 'text'} defaultValue={v} key={v}
        onBlur={(e) => e.target.value !== v && onSave(e.target.value)} />
    </label>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
      <span style={{ color: 'var(--text2)' }}>{k}</span>
      <span className="tnum" style={{ fontWeight: 600 }}>{v}</span>
    </div>
  );
}

function HistoryModal({ pid, onClose }: { pid: string; onClose: () => void }) {
  const { lang, t } = useLang();
  const who = useWho();   // REQ-051: 已删除的人显示「(已删除)」
  const [entries, setEntries] = useState<(LogLike & { at: number; by: string })[] | null>(null);
  React.useEffect(() => {
    fetch(`/api/projects/${pid}/audit`).then((r) => r.ok ? r.json() : { entries: [] }).then((d) => setEntries(d.entries));
  }, [pid]);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 620 }}>
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 6 }}>
          <h2 style={{ margin: 0 }}>{t('完整操作历史', 'Full activity history')}</h2>
          <div style={{ flex: 1 }} />
          <button className="btn-line sm" onClick={onClose}>{t('关闭', 'Close')}</button>
        </div>
        <div className="msub">{t('永久审计记录,不受项目内 200 条上限限制。', 'Permanent audit trail — not subject to the 200-entry in-project cap.')}</div>
        {entries === null && <div style={{ color: 'var(--text2)', fontSize: 13, padding: 12 }}>{t('加载中…', 'Loading…')}</div>}
        {entries && entries.length === 0 && <div style={{ color: 'var(--text2)', fontSize: 13, padding: 12 }}>{t('暂无记录', 'No entries')}</div>}
        {entries && entries.map((e, i) => (
          <div key={i} style={{ display: 'flex', gap: 11, padding: '9px 0', borderTop: '1px solid var(--row-line2)' }}>
            <Avatar name={e.by} size={24} />
            <div style={{ flex: 1, lineHeight: 1.4, minWidth: 0 }}>
              <div style={{ fontSize: 12.5 }}><b style={{ fontWeight: 600 }}>{who(e.by)}</b> {logText(e, lang)}</div>
              <div className="tnum" style={{ fontSize: 11, color: 'var(--text2)' }}>{fmtDate(new Date(e.at))} {new Date(e.at).toTimeString().slice(0, 5)}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ===== REQ-030 — 项目详情·联系人 =====
   原来一进来就是一排输入框,容易误改也显得杂乱。改成默认只读展示,
   点「编辑」整块一起进编辑态(和 Job Record 的「总编辑」一个思路),
   保存 / 取消明确。角色改成下拉,选「其他」再手填。 */
/* REQ-052:下拉存键(developer = 原「客户」,改名「发展商 / Developer」),显示时翻译 */
const CONTACT_ROLES: [string, string][] = ROLE_DEFS.map((r) => [r.key, r.en]);

function ContactsPanel({ p, canEd }: { p: Project; canEd: boolean }) {
  const { dispatch, setToast, projects } = useStore();
  const { lang, t } = useLang();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProjectContact[]>([]);
  const [busy, setBusy] = useState(false);

  const list = p.contacts || [];

  /* 公司下拉的选项 = 全平台已经录过的公司名。没有单独一张「公司表」,
     也不该为这个建一张 —— 录过一次就进下拉,这已经够用了。
     大小写/前后空格不同视作同一家,显示时用第一次录入的写法。 */
  const knownCompanies = useMemo(() => {
    const seen = new Map<string, string>();
    for (const pr of projects) {
      for (const c of pr.contacts || []) {
        const name = String(c.company || '').trim();
        if (!name) continue;
        const key = name.toLowerCase();
        if (!seen.has(key)) seen.set(key, name);
      }
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  }, [projects]);

  function begin() {
    setDraft(list.map((c) => ({ ...c })));
    setEditing(true);
  }
  type CField = 'role' | 'company' | 'person' | 'phone' | 'email';
  const set = (i: number, field: CField, v: string) =>
    setDraft((d) => d.map((c, k) => (k === i ? { ...c, [field]: v } : c)));

  /* 服务端的联系人动作是「按下标逐条改」,没有整块替换的 action。
     这里在保存时把差异拆成 添加 / 逐字段修改 / 删除 依次下发 ——
     删除从后往前,免得前面的删掉后后面的下标全串位。 */
  async function save() {
    setBusy(true);
    try {
      for (let i = list.length; i < draft.length; i++) {
        if (!(await dispatch(p.id, { type: 'addContact' }))) throw new Error('add');
      }
      for (let i = list.length - 1; i >= draft.length; i--) {
        if (!(await dispatch(p.id, { type: 'removeContact', idx: i }))) throw new Error('remove');
      }
      const fields: CField[] = ['role', 'company', 'person', 'phone', 'email'];
      for (let i = 0; i < draft.length; i++) {
        const was = list[i];
        for (const f of fields) {
          const v = String(draft[i][f] ?? '');
          if (!was || String(was[f] ?? '') !== v) {
            if (!(await dispatch(p.id, { type: 'editContact', idx: i, field: f, value: v }))) throw new Error('edit');
          }
        }
      }
      setEditing(false);
    } catch {
      setToast(t('保存联系人时出错,请刷新后重试', 'Could not save contacts — refresh and try again'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel" style={{ padding: 20 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span className="panel-title" style={{ fontSize: 15 }}>{t('联系人', 'Contacts')}</span>
        <div style={{ flex: 1 }} />
        {canEd && !editing && (
          <button className="btn-line sm" onClick={begin}><Icon name="edit" size={13} />{t('编辑', 'Edit')}</button>
        )}
      </div>

      {!editing ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {list.map((c, ci) => (
            <div key={ci} style={{ borderTop: ci ? '1px solid var(--row-line2)' : 'none', paddingTop: ci ? 12 : 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>
                {c.company || c.person || '—'}
                {c.role && <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--text2)' }}> · {contactRoleTerm(c.role, lang)}</span>}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text2)' }}>
                {[c.person, c.phone, c.email].filter(Boolean).join(' · ') || t('无联系方式', 'no contact details')}
              </div>
            </div>
          ))}
          {list.length === 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>
              {t('暂无联系人。', 'No contacts yet.')}
              {canEd && <button style={{ color: 'var(--navy700)', fontWeight: 600, marginLeft: 6 }} onClick={begin}>{t('去添加', 'Add one')}</button>}
            </div>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {draft.map((c, ci) => (
            <div key={ci} style={{ borderTop: ci ? '1px solid var(--row-line2)' : 'none', paddingTop: ci ? 12 : 0, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 7 }}>
              <RoleSelect value={c.role} onChange={(v) => set(ci, 'role', v)} />
              {/* 0917 变更单:公司也改下拉。选项来自全平台已经录过的公司名 ——
                  同一个建筑师 / 总包会在很多项目里反复出现,每次重打一遍
                  既费事又容易打出三种写法。选「其他」照样手填。 */}
              <PickOrType value={c.company} options={knownCompanies} placeholder={t('公司', 'Company')}
                onChange={(v) => set(ci, 'company', v)} />
              <input className="in sm" value={c.person} placeholder={t('联系人', 'Contact person')} onChange={(e) => set(ci, 'person', e.target.value)} />
              <input className="in sm" value={c.phone} placeholder={t('电话', 'Phone')} onChange={(e) => set(ci, 'phone', e.target.value)} />
              <input className="in sm" style={{ gridColumn: '1 / -1' }} value={c.email} placeholder={t('邮箱', 'Email')} onChange={(e) => set(ci, 'email', e.target.value)} />
              <button className="btn-line sm danger" style={{ justifySelf: 'start' }}
                onClick={() => setDraft((d) => d.filter((_, k) => k !== ci))}>✕ {t('删除', 'Remove')}</button>
            </div>
          ))}
          <button className="btn-line sm" style={{ borderStyle: 'dashed', alignSelf: 'flex-start' }}
            onClick={() => setDraft((d) => [...d, { role: '', company: '', person: '', phone: '', email: '' }])}>
            + {t('添加联系人', 'Add contact')}
          </button>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', borderTop: '1px solid var(--row-line)', paddingTop: 12 }}>
            <button className="btn-line sm" onClick={() => setEditing(false)} disabled={busy}>{t('取消', 'Cancel')}</button>
            <button className="btn-navy sm" onClick={save} disabled={busy}>{busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* 角色下拉:命中固定枚举就选枚举,否则落到「其他」并露出手填框 ——
   老数据里那些手打的角色不会因为换成下拉就丢掉。 */
function RoleSelect({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { lang, t } = useLang();
  /* REQ-041: 下拉里显示的名字与只读态那一行走同一个词条。REQ-052:存键;旧数据里的「客户 Client」
     这类标签上线时已改成键,万一还有也认得(roleKeyOf),手填的原样保留 */
  return <PickOrType value={roleKeyOf(value)} placeholder={t('角色', 'Role')}
    options={CONTACT_ROLES.map(([k]) => k)} labelOf={(v) => contactRoleTerm(v, lang)}
    onChange={onChange} />;
}

/* 下拉 + 「其他(手填)」。值不在选项里(老数据手打的)就直接进手填态,
   不会因为换成下拉把已有内容丢掉 —— 这是 REQ-030 定下的规矩,
   0917 变更单把公司也纳进来,所以抽成一个共用件。 */
function PickOrType({ value, options, placeholder, labelOf, onChange }: {
  value: string; options: string[]; placeholder: string;
  labelOf?: (v: string) => string; onChange: (v: string) => void;
}) {
  const { t } = useLang();
  const known = options.includes(value);
  const [other, setOther] = useState(!known && !!value);
  if (other || options.length === 0) {
    return (
      <div style={{ display: 'flex', gap: 5 }}>
        <input className="in sm" style={{ minWidth: 0 }} value={value} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)} />
        {options.length > 0 && (
          <button className="btn-line sm" title={t('回到下拉选择', 'Back to the list')}
            onClick={() => { setOther(false); onChange(''); }}>↺</button>
        )}
      </div>
    );
  }
  return (
    <select className="in sm" value={known ? value : ''}
      onChange={(e) => { if (e.target.value === '__other') { setOther(true); onChange(''); } else onChange(e.target.value); }}>
      <option value="">— {placeholder} —</option>
      {options.map((o) => <option key={o} value={o}>{labelOf ? labelOf(o) : o}</option>)}
      <option value="__other">{t('其他(手填)', 'Other (type it)')}</option>
    </select>
  );
}
