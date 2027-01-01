'use client';

/* ===== REQ-071 · 总览「风险与受阻」(跨项目)+「我的待办」里的会议待办 =====
   每一种提醒跟着它依赖的需求加进来。现在有(REQ-064):
   · 会议未开 —— 卡的阶段开始日前 N 个工作日(默认 3)会议还没记录;
   · 破例开工 —— 没开会就由 PD / BD 破例开始了(会议补记后消失);
   · 老项目(上线前建的)不强制补会议:只在这里灰色提示一行,不进 PM 的待办。
   REQ-065 加的:
   · 本轮意见未发确认 —— 过了意见截止时间,这一轮还在「收集各方意见」(负责 PM 的待办里同时有一条「汇总发确认」);
   · 重点修改 —— 某一轮加了重点标注(出图后消失)。
   REQ-066 加的:
   · 新版资料未处理 —— 已确认的资料又收到一版,还没选处理方式(负责 PM 的待办里同时有一条「处理新版资料」;处理后消失);
   · 待办里还有:选了「保持原日期」第二天客户还没回复;选了「另开变更单收费」Sales 48 小时内出 revised quotation。
   REQ-067 加的:
   · 没有后备 PM —— 标准 / 复杂项目没有指定后备 PM,合成一条显示个数;上线前的老项目还没定复杂度的一并列出(只有 PD / BD 看到)。
   REQ-069 加的(最后一种):
   · 培训要求未回复 / 培训反馈未交 —— 团队培训规划里,负责人超过 N 个工作日(默认 5)没回复要求,或过了每月 N 号(默认 5)没交上个月的反馈;
     回复 / 交了以后消失。PD / BD 看两块的,负责人看自己那一块的;负责人的「我的待办」里同时有对应的待办。点一下跳到团队培训规划那一块。
   一个项目一行(同一个项目缺几次会议合在一起写)。
   看得到哪些项目跟着项目列表走:PM 只有自己的项目,PD / BD(含 FW)、Sales 全部。点一下跳到项目的排期页。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { meetingAlerts, meetingTodos, type MeetingAlert } from '@/lib/meetings';
import { dueText, roundAlerts, roundTodos, statusIdx, STATUS, type RoundAlert } from '@/lib/revRounds';
import { matAlerts, matQuoteTodos, matTodos, shortDay, type MatAlert } from '@/lib/delays';
import { canQuoteRev, isFull } from '@/lib/permissions';
import { teamAlerts } from '@/lib/team067';
import { blockName, monthLabel, quarterLabel, type TpAlert, type TpTodo } from '@/lib/teamTrain';
import { projectSales } from '@/lib/revisions';
import { svcName } from '@/lib/templates';
import { fmtDate, parseISO } from '@/lib/project';
import type { Project } from '@/lib/types';
import { Ell, Icon } from './ui';
import { IdleRiskRow, useIdleCount } from './Weekly076';

type T = (zh: string, en: string) => string;
const kindTag = (k: string) => (k === 'M12' ? 'M1 + M2' : /^M[123]$/.test(k) ? k : '');
function useMeetingAlerts(): MeetingAlert[] {
  const { projects, meetingRules, since064 } = useStore();
  return useMemo(() => meetingAlerts(projects, meetingRules, undefined, since064), [projects, meetingRules, since064]);
}
/* REQ-065:修改记录的提醒(过了截止时间没发确认 / 重点标注) */
function useRoundAlerts(): RoundAlert[] {
  const { projects } = useStore();
  return useMemo(() => roundAlerts(projects, Date.now()), [projects]);
}
/* REQ-066:新版资料的提醒(没选处理方式 / 客户没回复 / 待 Sales 报价) */
function useMatAlerts(): MatAlert[] {
  const { projects, kpiRules } = useStore();
  return useMemo(() => matAlerts(projects, Date.now(), kpiRules.rev.quoteHours), [projects, kpiRules]);
}
const matName = (a: MatAlert, lang: 'zh' | 'en') => `${lang === 'zh' ? a.c.zh : a.c.en || a.c.zh} v${a.c.ver}`;
function matLine(a: MatAlert, lang: 'zh' | 'en', t: T) {
  if (a.type === 'reply') return t(`${matName(a, 'zh')}：选了「保持原日期」，客户还没回复优先做哪些（已 ${a.days} 天）—— 追一下，回复后点「客户已回复」`, `${matName(a, 'en')}: date kept, but the client has not replied with priorities (${a.days} d) — chase, then mark “Client replied”`);
  if (a.type === 'quote') return t(`${matName(a, 'zh')}：另开变更单收费，${a.days} 小时前转给 Sales`, `${matName(a, 'en')}: chargeable variation, passed to Sales ${a.days} h ago`);
  return t(`${matName(a, 'zh')}（${shortDay(a.c.date, 'zh')}收到）还没有选处理方式${a.days > 0 ? ` · 已 ${a.days} 天` : ' · 今天收到'}`,
    `${matName(a, 'en')} (received ${shortDay(a.c.date, 'en')}) — handling not chosen yet${a.days > 0 ? ` · ${a.days} d` : ' · received today'}`);
}
const matSvc = (a: MatAlert, lang: 'zh' | 'en') => (a.pi >= 0 && a.p.packages[a.pi] ? ` · ${svcName(a.p.packages[a.pi].svc, lang)}` : '');
const roundNo = (a: RoundAlert, t: T) => (a.round ? t(`第 ${a.round} 轮`, `Round ${a.round}`) : t('内部一轮', 'Internal round'));
function roundLine(a: RoundAlert, lang: 'zh' | 'en', t: T) {
  const st = STATUS[statusIdx(a.r.status)];
  return a.type === 'unsent'
    ? t(`${roundNo(a, t)}「${a.r.sample}」意见截止 ${dueText(a.r)} 已过，还在收集各方意见 —— 汇总后发客户确认`, `${roundNo(a, t)} “${a.r.sample}”: the comment cut-off (${dueText(a.r)}) has passed and it is still collecting — consolidate and send to the client for confirmation`)
    : t(`${roundNo(a, t)}「${a.r.sample}」：★ ${a.r.key}（${st.zh}）`, `${roundNo(a, t)} “${a.r.sample}”: ★ ${a.r.key} (${st.en})`);
}
const meetName = (a: MeetingAlert, lang: 'zh' | 'en') => `${kindTag(a.s.kind)} ${lang === 'zh' ? a.s.zh : a.s.en}`.trim();
/* REQ-078:M1 / M2 讲整个项目 —— 一个项目几条提醒合成一行时按业务去重(不再「沙盘模型、LED、LED」) */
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

/* REQ-069:团队培训规划的提醒和待办(服务器按人给:PD / BD 两块都有,负责人只有自己那一块)。
   REQ-101:只给 PD / BD(负责人也只能是 PD / BD 了)—— 别人不去取(接口对别人是 403) */
interface TpAlertData { risks: TpAlert[]; todos: TpTodo[]; replyDays: number; feedbackDay: number }
function useTpAlerts(): TpAlertData | null {
  const { me } = useStore();
  const full = isFull(me);
  const [d, setD] = useState<TpAlertData | null>(null);
  useEffect(() => {
    if (!full) { setD(null); return; }
    let alive = true;
    fetch('/api/team-training/alerts').then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.risks) setD(j as TpAlertData); }).catch(() => {});
    return () => { alive = false; };
  }, [full]);
  return d;
}
const months = (ms: string[] | undefined, lang: 'zh' | 'en') => (ms || []).map((m) => monthLabel(m, lang)).join(lang === 'zh' ? '、' : ', ');
function tpLine(a: TpAlert, d: TpAlertData, lang: 'zh' | 'en', t: T) {
  if (a.type === 'feedback') return t(`${months(a.months, 'zh')}的反馈过了 ${d.feedbackDay} 号还没交`, `Feedback for ${months(a.months, 'en')} was due by the ${d.feedbackDay}th and is not in`);
  const day = a.at ? fmtDate(new Date(a.at)) : '';
  return t(`${a.n} 条要求超过 ${d.replyDays} 个工作日没回复；最久的一条是 ${a.by} ${day} 提的，已超 ${a.over} 个工作日`,
    `${a.n} request(s) unanswered for more than ${d.replyDays} working days; the oldest is from ${a.by} (${day}), ${a.over} working day(s) overdue`);
}
function TpRows({ d }: { d: TpAlertData }) {
  const { setView } = useStore();
  const { lang, t } = useLang();
  return (
    <>
      {d.risks.map((a) => (
        <div key={`tp-${a.block}-${a.type}`} className="row-hover" data-testid="risk-item" data-type={`tp-${a.type}`} data-block={a.block}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'teamtrain', sub: a.block })}>
          <span className="badge" style={{ flexShrink: 0, background: '#fde4e4', color: '#b91c1c' }}>{a.type === 'reply' ? t('培训要求未回复', 'Training request not answered') : t('培训反馈未交', 'Training feedback not submitted')}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{t('团队培训规划', 'Team training plan')} · {blockName(a.block, lang)} · {t('负责人', 'Owner')} {a.owner || t('还没指定', 'not set')}</Ell>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="tp-alert-text">{tpLine(a, d, lang, t)}</div>
          </div>
          <span style={{ fontSize: 12, color: 'var(--info)', flexShrink: 0 }}>{a.type === 'reply' ? t('去回复 →', 'Reply →') : t('去看 →', 'Open →')}</span>
        </div>
      ))}
    </>
  );
}

/* REQ-067:没有后备 PM / 还没定复杂度(只有 PD / BD) */
function TeamRow() {
  const { projects, me, setView } = useStore();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const a = useMemo(() => teamAlerts(projects), [projects]);
  if (!isFull(me) || (!a.noBackup.length && !a.noComplexity.length)) return null;
  const list = [...a.noBackup.map((p) => ({ p, k: 'b' })), ...a.noComplexity.map((p) => ({ p, k: 'c' }))];
  return (
    <div data-testid="risk-item" data-type="team-backup" style={{ borderTop: '1px solid var(--row-line)' }}>
      <div className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', cursor: 'pointer' }} onClick={() => setOpen(!open)}>
        <span className="badge" style={{ flexShrink: 0, background: '#fdf1e6', color: '#b85c1e' }}>{t('没有后备 PM', 'No backup PM')}</span>
        <div style={{ minWidth: 0, flex: 1, fontSize: 13 }} data-testid="team-alert-text">
          {a.noBackup.length > 0 && <b style={{ color: 'var(--navy900)' }}>{t(`${a.noBackup.length} 个标准 / 复杂项目没有指定后备 PM`, `${a.noBackup.length} standard / complex project(s) have no backup PM`)}</b>}
          {a.noBackup.length > 0 && a.noComplexity.length > 0 && <span style={{ color: 'var(--text2)' }}>{t('；', '; ')}</span>}
          {a.noComplexity.length > 0 && <span style={{ color: 'var(--text2)' }}>{t(`${a.noComplexity.length} 个项目还没定复杂度（上线前就在做的不强制，由 PD / BD 补）`, `${a.noComplexity.length} project(s) have no complexity yet (earlier projects are not forced — PD / BD fill it in)`)}</span>}
          <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只有 PD / BD 看到 · 点开列出项目', 'PD / BD only · click to list the projects')}</div>
        </div>
        <span style={{ fontSize: 12, color: 'var(--info)', flexShrink: 0 }}>{open ? t('收起', 'Hide') : t('展开', 'Show')}</span>
      </div>
      {open && list.map(({ p, k }) => (
        <div key={`${k}-${p.id}`} className="row-hover" data-testid="team-alert-project" data-pid={p.id} data-kind={k}
          style={{ display: 'flex', gap: 10, padding: '7px 22px 7px 48px', fontSize: 12.5, cursor: 'pointer', borderTop: '1px dashed var(--row-line)' }}
          onClick={() => setView({ name: 'project', pid: p.id, tab: 'overview' })}>
          <Ell style={{ flex: 1, fontWeight: 600, color: 'var(--navy900)' }}>{p.name}</Ell>
          <span style={{ color: 'var(--text2)' }}>{k === 'b' ? t('没有后备 PM', 'no backup PM') : t('没定复杂度', 'complexity not set')}</span>
          <span style={{ color: 'var(--info)' }}>{t('去指派 →', 'Assign →')}</span>
        </div>
      ))}
    </div>
  );
}

export function RiskBoard() {
  const { setView, projects, me } = useStore();
  const { lang, t } = useLang();
  const teamN = useMemo(() => { if (!isFull(me)) return 0; const a = teamAlerts(projects); return a.noBackup.length || a.noComplexity.length ? 1 : 0; }, [projects, me]);
  const alerts = useMeetingAlerts();
  const groups = useMemo(() => groupAlerts(alerts), [alerts]);
  const rounds = useRoundAlerts();
  const matAll = useMatAlerts();
  const mats = useMemo(() => matAll.filter((a) => a.type === 'new'), [matAll]);
  const tp = useTpAlerts();
  const tpN = tp ? tp.risks.length : 0;
  const idleN = useIdleCount() ? 1 : 0;   // REQ-076:「两周没有进展」合成一条(只有 PD / BD)
  const [all, setAll] = useState(false);
  if (!groups.length && !rounds.length && !mats.length && !teamN && !tpN && !idleN) return null;
  const hard = groups.filter((g) => g.type !== 'soft').length + rounds.length + mats.length + tpN + idleN;
  const total = groups.length + rounds.length + mats.length + teamN + tpN + idleN;
  const matsShown = all ? mats : mats.slice(0, 8);
  const roundsShown = all ? rounds : rounds.slice(0, Math.max(0, 8 - matsShown.length));
  const shown = all ? groups : groups.slice(0, Math.max(0, 8 - matsShown.length - roundsShown.length));
  return (
    <div className="panel clip" style={{ marginBottom: 20, borderColor: hard ? '#f0c9c4' : 'var(--border)' }} data-testid="risk-board">
      <div className="panel-head" style={{ background: hard ? '#fff6f4' : 'var(--hover-bg)' }}>
        <span className="panel-title"><Icon name="alert" style={{ color: hard ? 'var(--danger)' : 'var(--text2)' }} />{t('风险与受阻', 'Risks & blockers')}
          <span className="badge" data-testid="risk-count" style={{ background: hard ? 'var(--danger)' : 'var(--text2)', color: '#fff', marginLeft: 6 }}>{total}</span>
        </span>
      </div>
      {/* REQ-076:两周没有进展 —— 合成一条,点开按 PM 列项目、天数、最近一次做了什么 */}
      <IdleRiskRow />
      <TeamRow />
      {tp && tpN > 0 && <TpRows d={tp} />}
      {matsShown.map((a) => (
        <div key={`m-${a.c.id}`} className="row-hover" data-testid="risk-item" data-type="mat-new" data-pid={a.p.id}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'project', pid: a.p.id, tab: 'checklist' })}>
          <span className="badge" style={{ flexShrink: 0, background: a.overdue ? '#b91c1c' : '#fde4e4', color: a.overdue ? '#fff' : '#b91c1c' }}>{t('新版资料未处理', 'New revision not handled')}</span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{a.p.name}{matSvc(a, lang)}</Ell>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{matLine(a, lang, t)}</div>
          </div>
          <span style={{ fontSize: 12, color: 'var(--info)', flexShrink: 0 }}>{t('去处理 →', 'Handle →')}</span>
        </div>
      ))}
      {roundsShown.map((a) => (
        <div key={`r-${a.r.id}-${a.type}`} className="row-hover" data-testid="risk-item" data-type={`round-${a.type}`} data-pid={a.p.id}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'project', pid: a.p.id, tab: 'revisions', pkg: a.pi })}>
          <span className="badge" style={{ flexShrink: 0, background: a.type === 'key' ? '#b91c1c' : '#fde4e4', color: a.type === 'key' ? '#fff' : '#b91c1c' }}>
            {a.type === 'key' ? t('★ 重点修改', '★ Major change') : t('本轮意见未发确认', 'Round not sent for confirmation')}
          </span>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{a.p.name} · {svcName(a.pk.svc, lang)}</Ell>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{roundLine(a, lang, t)}</div>
          </div>
          <span style={{ fontSize: 12, color: 'var(--info)', flexShrink: 0 }}>{t('去看 →', 'Open →')}</span>
        </div>
      ))}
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
              <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{g.p.name} · {[...new Set(g.items.flatMap((a) => a.s.pkgs.map((x) => svcName(x.pk.svc, lang))))].join(lang === 'zh' ? '、' : ', ')}</Ell>
              <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{sub}</div>
            </div>
            <span style={{ fontSize: 12, color: 'var(--info)', flexShrink: 0 }}>{t('去记录 →', 'Record →')}</span>
          </div>
        );
      })}
      {total - teamN - tpN - idleN > 8 && (
        <div style={{ padding: '9px 22px', borderTop: '1px solid var(--row-line)' }}>
          <button style={{ fontSize: 12, color: 'var(--info)' }} data-testid="risk-more" onClick={() => setAll(!all)}>
            {all ? t('收起', 'Show fewer') : t(`展开全部 ${total} 条`, `Show all ${total}`)}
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

/* REQ-065 · 我的待办:我负责的项目里,过了意见截止时间还没「汇总发确认」的轮 */
export function RoundTodos() {
  const { me, setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useRoundAlerts();
  const todos = useMemo(() => roundTodos(alerts, me), [alerts, me]);
  if (!todos.length) return null;
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0c9c4' }} data-testid="round-todos">
      <div className="panel-head" style={{ background: '#fff6f4' }}>
        <span className="panel-title"><Icon name="flag" style={{ color: 'var(--danger)' }} />{t('汇总各方意见 · 发客户确认', 'Consolidate comments · send for confirmation')}
          <span className="badge" style={{ background: 'var(--danger)', color: '#fff', marginLeft: 6 }}>{todos.length}</span>
        </span>
      </div>
      {todos.map((a) => (
        <div key={a.r.id} className="row-hover" data-testid="round-todo" data-pid={a.p.id}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'project', pid: a.p.id, tab: 'revisions', pkg: a.pi })}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{a.p.name} · {svcName(a.pk.svc, lang)}</Ell>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{roundLine(a, lang, t)}</div>
          </div>
          <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
        </div>
      ))}
    </div>
  );
}

/* 项目详情「概览 · 风险与受阻」里这个项目自己的修改记录提醒 */
export function ProjectRoundRisks({ pid }: { pid: string }) {
  const { setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useRoundAlerts().filter((a) => a.p.id === pid);
  return (
    <>
      {alerts.map((a) => (
        <div key={`rr-${a.r.id}-${a.type}`} data-testid="risk-round" data-type={a.type} style={{ display: 'flex', gap: 12, padding: '15px 22px', borderBottom: '1px solid var(--row-line)', alignItems: 'flex-start' }}>
          <span style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 1, display: 'flex' }}><Icon name="alert" size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{a.type === 'key' ? t('★ 重点修改', '★ Major change') : t('本轮意见未发确认', 'Round not sent for confirmation')}</div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{svcName(a.pk.svc, lang)} · {roundLine(a, lang, t)}</div>
          </div>
          <button className="btn-line sm" style={{ flexShrink: 0 }} onClick={() => setView({ name: 'project', pid, tab: 'revisions', pkg: a.pi })}>{t('去看 →', 'Open →')}</button>
        </div>
      ))}
    </>
  );
}
export const useProjectRoundRiskCount = (pid: string) => useRoundAlerts().filter((a) => a.p.id === pid).length;

/* REQ-066 · 我的待办(负责 PM):处理新版资料;选了「保持原日期」第二天客户还没回复 */
export function MatTodos() {
  const { me, setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useMatAlerts();
  const todos = useMemo(() => matTodos(alerts, me), [alerts, me]);
  if (!todos.length) return null;
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0c9c4' }} data-testid="mat-todos">
      <div className="panel-head" style={{ background: '#fff6f4' }}>
        <span className="panel-title"><Icon name="flag" style={{ color: 'var(--danger)' }} />{t('处理新版资料', 'New material revisions to handle')}
          <span className="badge" style={{ background: 'var(--danger)', color: '#fff', marginLeft: 6 }}>{todos.length}</span>
        </span>
      </div>
      {todos.map((a) => (
        <div key={`${a.c.id}-${a.type}`} className="row-hover" data-testid="mat-todo" data-type={a.type} data-pid={a.p.id}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'project', pid: a.p.id, tab: 'checklist' })}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>
              {a.type === 'reply' ? t(`追客户回复优先项 · ${a.p.name}`, `Chase the client’s priorities · ${a.p.name}`) : t(`处理新版资料 · ${a.p.name}`, `Handle the new revision · ${a.p.name}`)}{matSvc(a, lang)}
            </Ell>
            <div style={{ fontSize: 11.5, color: a.overdue ? 'var(--danger)' : 'var(--text2)' }}>{matLine(a, lang, t)}</div>
          </div>
          <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
        </div>
      ))}
    </div>
  );
}

/* REQ-066 · 另开变更单收费 → Sales 的待办(mode = 'sales':项目的 Sales 或项目没记 Sales);
   PD / BD 的总览只看超过时限还没出的(mode = 'overdue')。时限用 REQ-063 规则里的「报价时限」(默认 48 小时) */
export function MatQuoteList({ mode }: { mode: 'sales' | 'overdue' }) {
  const { me, allUsers, kpiRules, dispatch, setView, setToast } = useStore();
  const { lang, t } = useLang();
  const alerts = useMatAlerts();
  const [busy, setBusy] = useState('');
  const items = useMemo(() => (mode === 'sales'
    ? matQuoteTodos(alerts, me.name, (p) => projectSales(p, allUsers))
    : alerts.filter((a) => a.type === 'quote' && a.overdue)), [alerts, mode, me.name, allUsers]);
  if (!items.length) return null;
  const hours = kpiRules.rev.quoteHours;
  const over = items.filter((x) => x.overdue).length;
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: over ? 'var(--danger)' : '#f0d9a8' }} data-testid={mode === 'sales' ? 'mat-quote-todo' : 'mat-quote-overdue'}>
      <div className="panel-head" style={{ background: over ? '#fdeeee' : '#fbf3e6' }}>
        <span className="panel-title">
          <Icon name="flag" style={{ color: over ? 'var(--danger)' : 'var(--bronze)' }} />
          {mode === 'sales'
            ? t(`设计变更单待出 revised quotation(${hours} 小时内)`, `Design-change variations awaiting a revised quotation (within ${hours} h)`)
            : t(`超过 ${hours} 小时还没出报价的设计变更单`, `Design-change variations still unquoted after ${hours} h`)}
          <span className="badge" style={{ background: over ? 'var(--danger)' : 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{items.length}</span>
        </span>
      </div>
      {items.map((a) => (
        <div key={a.c.id} data-testid="mat-quote-item" data-overdue={a.overdue ? '1' : '0'} className="row-hover"
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
          onClick={() => setView({ name: 'project', pid: a.p.id, tab: 'checklist' })}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <Ell style={{ fontSize: 13, fontWeight: 600, color: a.overdue ? 'var(--danger)' : 'var(--navy900)' }}>
              {t(`${a.p.name}${matSvc(a, 'zh')} · ${matName(a, 'zh')}：${hours} 小时内出 revised quotation`, `${a.p.name}${matSvc(a, 'en')} · ${matName(a, 'en')}: send a revised quotation within ${hours} h`)}
            </Ell>
            <div style={{ fontSize: 11.5, color: a.overdue ? 'var(--danger)' : 'var(--text2)' }}>
              {a.overdue ? t(`已过 ${a.days} 小时`, `${a.days} h ago — overdue`) : t(`${a.days} 小时前转来（已确认的资料更新，需要重做）`, `passed over ${a.days} h ago (a confirmed material was updated; rework needed)`)}
              {a.c.done?.stageZh ? ` · ${t('影响', 'affects')}「${lang === 'zh' ? a.c.done.stageZh : a.c.done.stageEn}」` : ''}
            </div>
          </div>
          {canQuoteRev(me, a.p) && (
            <button className="btn-line sm" data-testid="mat-quote-done" disabled={busy === a.c.id}
              onClick={async (e) => {
                e.stopPropagation();
                setBusy(a.c.id);
                const ok = await dispatch(a.p.id, { type: 'matQuote', change: a.c.id }, { onError: (m) => setToast(`⚠ ${m}`) });
                setBusy('');
                if (ok) setToast(t('已标「已出报价」', 'Marked as quoted'));
              }}>{t('已出报价', 'Quoted')}</button>
          )}
        </div>
      ))}
    </div>
  );
}

/* 项目详情「概览 · 风险与受阻」里这个项目自己的新版资料提醒 */
export function ProjectMatRisks({ pid }: { pid: string }) {
  const { setView } = useStore();
  const { lang, t } = useLang();
  const alerts = useMatAlerts().filter((a) => a.p.id === pid && a.type !== 'quote');
  return (
    <>
      {alerts.map((a) => (
        <div key={`mr-${a.c.id}-${a.type}`} data-testid="risk-mat" data-type={a.type} style={{ display: 'flex', gap: 12, padding: '15px 22px', borderBottom: '1px solid var(--row-line)', alignItems: 'flex-start' }}>
          <span style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 1, display: 'flex' }}><Icon name="alert" size={16} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{a.type === 'reply' ? t('客户还没回复优先做哪些', 'Client has not replied with priorities') : t('新版资料未处理', 'New revision not handled')}</div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{matLine(a, lang, t)}</div>
          </div>
          <button className="btn-line sm" style={{ flexShrink: 0 }} onClick={() => setView({ name: 'project', pid, tab: 'checklist' })}>{t('去处理 →', 'Handle →')}</button>
        </div>
      ))}
    </>
  );
}
export const useProjectMatRiskCount = (pid: string) => useMatAlerts().filter((a) => a.p.id === pid && a.type !== 'quote').length;

/* REQ-069 · 我的待办(只有负责人有):待回复的要求、要交的每月反馈、每季度第一周向 WB 讲上季度进展和本季度计划 */
export function TeamTrainTodos() {
  const { setView } = useStore();
  const { lang, t } = useLang();
  const d = useTpAlerts();
  if (!d || !d.todos.length) return null;
  const text = (x: TpTodo): [string, string] => {
    if (x.type === 'reply') return [t(`回复培训要求 · ${blockName(x.block, 'zh')}`, `Reply to training requests · ${blockName(x.block, 'en')}`),
      t(`${x.n} 条要求待回复（${d.replyDays} 个工作日内）${x.late ? ' · 已有超期的' : ''}`, `${x.n} request(s) waiting for a reply (within ${d.replyDays} working days)${x.late ? ' · some are overdue' : ''}`)];
    if (x.type === 'feedback') return [t(`交每月反馈 · ${blockName(x.block, 'zh')}`, `Submit monthly feedback · ${blockName(x.block, 'en')}`),
      t(`${months(x.months, 'zh')}的反馈${x.late ? `已过 ${d.feedbackDay} 号还没交` : `请在 ${x.due ? `${Number(x.due.slice(5, 7))}/${Number(x.due.slice(8, 10))}` : `${d.feedbackDay} 号`} 前交`}：做了什么 · 效果 · 问题 · 下月计划`,
        `Feedback for ${months(x.months, 'en')} ${x.late ? `was due by the ${d.feedbackDay}th` : `is due by ${x.due ? `${Number(x.due.slice(5, 7))}/${Number(x.due.slice(8, 10))}` : `the ${d.feedbackDay}th`}`}: what was done · effect · issues · next month`)];
    return [t(`向 WB 讲上季度进展和本季度计划 · ${blockName(x.block, 'zh')}`, `Present last quarter's progress and this quarter's plan to WB · ${blockName(x.block, 'en')}`),
      t(`${x.quarter ? quarterLabel(x.quarter, 'zh') : ''}第一周，15 分钟；讲完在团队培训规划里点「已讲」${x.late ? ' · 第一周已过' : ''}`, `First week of ${x.quarter ? quarterLabel(x.quarter, 'en') : 'the quarter'}, 15 minutes; then mark it done on the team training page${x.late ? ' · the first week has passed' : ''}`)];
  };
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0d9a8' }} data-testid="tp-todos">
      <div className="panel-head" style={{ background: '#fbf3e6' }}>
        <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('团队培训规划', 'Team training plan')}
          <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{d.todos.length}</span>
        </span>
      </div>
      {d.todos.map((x) => {
        const [title, sub] = text(x);
        return (
          <div key={`${x.block}-${x.type}`} className="row-hover" data-testid="tp-todo" data-type={x.type} data-block={x.block} data-late={x.late ? '1' : '0'}
            style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
            onClick={() => setView({ name: 'teamtrain', sub: x.block })}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{title}</Ell>
              <div style={{ fontSize: 11.5, color: x.late ? 'var(--danger)' : 'var(--text2)' }}>{sub}</div>
            </div>
            <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
          </div>
        );
      })}
    </div>
  );
}
