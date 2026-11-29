'use client';

/* ===== REQ-071 · 总览「风险与受阻」(跨项目)+「我的待办」里的会议待办 =====
   每一种提醒跟着它依赖的需求加进来。现在有(REQ-064):
   · 会议未开 —— 卡的阶段开始日前 N 个工作日(默认 3)会议还没记录;
   · 破例开工 —— 没开会就由 PD / BD 破例开始了(会议补记后消失);
   · 老项目(上线前建的)不强制补会议:只在这里灰色提示一行,不进 PM 的待办。
   一个项目一行(同一个项目缺几次会议合在一起写)。
   看得到哪些项目跟着项目列表走:PM 只有自己的项目,PD / BD(含 FW)、Sales 全部。点一下跳到项目的排期页。 */
import React, { useMemo, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { meetingAlerts, meetingTodos, type MeetingAlert } from '@/lib/meetings';
import { svcName } from '@/lib/templates';
import { fmtDate, parseISO } from '@/lib/project';
import type { Project } from '@/lib/types';
import { Ell, Icon } from './ui';

type T = (zh: string, en: string) => string;
const kindTag = (k: string) => (k === 'M12' ? 'M1 + M2' : /^M[123]$/.test(k) ? k : '');
function useMeetingAlerts(): MeetingAlert[] {
  const { projects, meetingRules, since064 } = useStore();
  return useMemo(() => meetingAlerts(projects, meetingRules, undefined, since064), [projects, meetingRules, since064]);
}
const meetName = (a: MeetingAlert, lang: 'zh' | 'en') => `${kindTag(a.s.kind)} ${lang === 'zh' ? a.s.zh : a.s.en}`.trim();
const svcsOf = (a: MeetingAlert, lang: 'zh' | 'en') => a.s.pkgs.map((x) => svcName(x.pk.svc, lang)).join(lang === 'zh' ? '、' : ', ');
const whenOf = (a: MeetingAlert) => (a.start ? fmtDate(parseISO(a.start)) : '');
/* 阶段名常常是一整句(「Angle stage:出 wireframe 草图,筛选 shortlist 角度」),提醒里只留前面一段 */
const short = (x: string) => (x.length > 30 ? `${x.slice(0, 30)}…` : x);
/* 一条提醒的一句话 */
function line(a: MeetingAlert, lang: 'zh' | 'en', t: T) {
  const stage = short(lang === 'zh' ? a.stageZh : a.stageEn);
  return a.type === 'override'
    ? t(`${meetName(a, 'zh')} 没开就开始了「${stage}」（${a.by} 破例：${a.reason}）。补记会议后这条消失`,
      `“${stage}” was started without ${meetName(a, 'en')} (override by ${a.by}: ${a.reason}). Record the meeting to clear this`)
    : t(`${meetName(a, 'zh')} 还没记录；「${stage}」${whenOf(a)} 开始`, `${meetName(a, 'en')} not recorded yet; “${stage}” starts ${whenOf(a)}`);
}

/* 同一个项目几次会议卡的是同一个阶段(M1、M2)时合成一句:
   「M1 …、M2 … 还没记录;「阶段」日期 开始」/「M1 …、M2 … 没开就开始了「阶段」(谁 破例:原因)」 */
function groupText(items: MeetingAlert[], lang: 'zh' | 'en', t: T) {
  const by = new Map<string, MeetingAlert[]>();
  for (const a of items) { const k = `${a.type}|${a.stageZh}|${a.start}|${a.by || ''}|${a.reason || ''}`; by.set(k, [...(by.get(k) || []), a]); }
  return [...by.values()].map((list) => {
    const a = list[0];
    const zh = list.map((x) => meetName(x, 'zh')).join('、'), en = list.map((x) => meetName(x, 'en')).join(', ');
    return a.type === 'override'
      ? t(`${zh} 没开就开始了「${short(a.stageZh)}」（${a.by} 破例：${a.reason}）。补记会议后这条消失`,
        `“${short(a.stageEn)}” was started without ${en} (override by ${a.by}: ${a.reason}). Record the meeting to clear this`)
      : t(`${zh} 还没记录；「${short(a.stageZh)}」${whenOf(a)} 开始`, `${en} not recorded yet; “${short(a.stageEn)}” starts ${whenOf(a)}`);
  }).join(lang === 'zh' ? '；' : '; ');
}

/* 一个项目一行:破例开工 / 会议未开 / 老项目提示 各自一行 */
interface Group { p: Project; type: 'override' | 'due' | 'soft'; items: MeetingAlert[] }
function groupAlerts(alerts: MeetingAlert[]): Group[] {
  const out: Group[] = [];
  for (const a of alerts) {
    const type: Group['type'] = a.type === 'override' ? 'override' : a.soft ? 'soft' : 'due';
    const g = out.find((x) => x.p.id === a.p.id && x.type === type);
    if (g) g.items.push(a); else out.push({ p: a.p, type, items: [a] });
  }
  const rank = { override: 0, due: 1, soft: 2 };
  return out.sort((a, b) => rank[a.type] - rank[b.type]);
}

export function RiskBoard() {
  const { setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useMeetingAlerts();
  const groups = useMemo(() => groupAlerts(alerts), [alerts]);
  const [all, setAll] = useState(false);
  if (!groups.length) return null;
  const hard = groups.filter((g) => g.type !== 'soft').length;
  const shown = all ? groups : groups.slice(0, 8);
  return (
    <div className="panel clip" style={{ marginBottom: 20, borderColor: hard ? '#f0c9c4' : 'var(--border)' }} data-testid="risk-board">
      <div className="panel-head" style={{ background: hard ? '#fff6f4' : 'var(--hover-bg)' }}>
        <span className="panel-title"><Icon name="alert" style={{ color: hard ? 'var(--danger)' : 'var(--text2)' }} />{t('风险与受阻', 'Risks & blockers')}
          <span className="badge" data-testid="risk-count" style={{ background: hard ? 'var(--danger)' : 'var(--text2)', color: '#fff', marginLeft: 6 }}>{groups.length}</span>
        </span>
      </div>
      {shown.map((g) => {
        const first = g.items[0];
        const kinds = g.items.map((a) => kindTag(a.s.kind) || (lang === 'zh' ? a.s.zh : a.s.en)).join(lang === 'zh' ? '、' : ', ');
        const badge = g.type === 'override' ? t('破例开工 · 会议未开', 'Started without meeting')
          : g.type === 'soft' ? t(`老项目 · ${kinds} 未补`, `Earlier project · ${kinds} not recorded`)
            : t(`${kinds} 会议未开`, `${kinds} not held`);
        const tone = g.type === 'override' ? { background: '#fbf0dc', color: '#a8690b' } : g.type === 'soft' ? { background: 'var(--hover-bg)', color: 'var(--text2)' } : { background: '#fde4e4', color: '#b91c1c' };
        const sub = g.type === 'soft'
            ? t(`上线前建的项目，不强制补会议；要补可以直接记录。最近的阶段「${short(first.stageZh)}」${whenOf(first)} 开始`,
              `Created before meetings went live — recording is optional. Next gated stage “${short(first.stageEn)}” starts ${whenOf(first)}`)
            : groupText(g.items, lang, t);
        return (
          <div key={`${g.p.id}-${g.type}`} className="row-hover" data-testid="risk-item" data-type={`meeting-${g.type}`} data-pid={g.p.id}
            style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
            onClick={() => setView({ name: 'project', pid: g.p.id, tab: 'schedule', pkg: -1 })}>
            <span className="badge" style={{ flexShrink: 0, ...tone }}>{badge}</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{g.p.name} · {[...new Set(g.items.map((a) => svcsOf(a, lang)))].join(lang === 'zh' ? '、' : ', ')}</Ell>
              <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{sub}</div>
            </div>
            <span style={{ fontSize: 12, color: 'var(--info)', flexShrink: 0 }}>{t('去记录 →', 'Record →')}</span>
          </div>
        );
      })}
      {groups.length > 8 && (
        <div style={{ padding: '9px 22px', borderTop: '1px solid var(--row-line)' }}>
          <button style={{ fontSize: 12, color: 'var(--info)' }} data-testid="risk-more" onClick={() => setAll(!all)}>
            {all ? t('收起', 'Show fewer') : t(`展开全部 ${groups.length} 条`, `Show all ${groups.length}`)}
          </button>
        </div>
      )}
    </div>
  );
}

/* 我的待办:我负责的项目里「该约会议了」的(老项目不进待办) */
export function MeetingTodos() {
  const { me, setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useMeetingAlerts();
  const todos = useMemo(() => meetingTodos(alerts, me), [alerts, me]);
  const [all, setAll] = useState(false);
  if (!todos.length) return null;
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0d9a8' }} data-testid="meeting-todos">
      <div className="panel-head" style={{ background: '#fbf3e6' }}>
        <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('约会议', 'Meetings to arrange')}
          <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{todos.length}</span>
        </span>
      </div>
      {(all ? todos : todos.slice(0, 8)).map((a, i) => (
        <div key={i} className="row-hover" data-testid="meeting-todo" data-kind={a.s.kind} data-pid={a.p.id}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'project', pid: a.p.id, tab: 'schedule', pkg: -1 })}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>
              {t(`约 ${meetName(a, 'zh')} · ${a.p.name}`, `Arrange ${meetName(a, 'en')} · ${a.p.name}`)}
            </Ell>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{svcsOf(a, lang)} · {line(a, lang, t)}</div>
          </div>
          <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
        </div>
      ))}
      {todos.length > 8 && (
        <div style={{ padding: '9px 20px', borderTop: '1px solid var(--row-line)' }}>
          <button style={{ fontSize: 12, color: 'var(--info)' }} data-testid="meeting-todo-more" onClick={() => setAll(!all)}>
            {all ? t('收起', 'Show fewer') : t(`展开全部 ${todos.length} 条`, `Show all ${todos.length}`)}
          </button>
        </div>
      )}
    </div>
  );
}

/* 项目详情「概览 · 风险与受阻」里这个项目自己的会议提醒(老项目的只是提示,不算进风险数) */
export function ProjectMeetingRisks({ pid }: { pid: string }) {
  const { setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useMeetingAlerts().filter((a) => a.p.id === pid && !a.soft);
  return (
    <>
      {alerts.map((a, i) => (
        <div key={`mt-${i}`} data-testid="risk-meeting" data-type={a.type} style={{ display: 'flex', gap: 12, padding: '15px 22px', borderBottom: '1px solid var(--row-line)', alignItems: 'flex-start' }}>
          <span style={{ color: a.type === 'override' ? 'var(--warning)' : 'var(--danger)', flexShrink: 0, marginTop: 1, display: 'flex' }}><Icon name="alert" size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>
              {a.type === 'override' ? t('破例开工 · 会议未开', 'Started without meeting') : t(`${kindTag(a.s.kind) || a.s.zh} 会议未开`, `${kindTag(a.s.kind) || a.s.en} not held`)}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{svcsOf(a, lang)} · {line(a, lang, t)}</div>
          </div>
          <button className="btn-line sm" style={{ flexShrink: 0 }} onClick={() => setView({ name: 'project', pid, tab: 'schedule', pkg: -1 })}>{t('去记录 →', 'Record →')}</button>
        </div>
      ))}
    </>
  );
}
export const useProjectMeetingRiskCount = (pid: string) => useMeetingAlerts().filter((a) => a.p.id === pid && !a.soft).length;
