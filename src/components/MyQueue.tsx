'use client';

/* ===== REQ-074 ·「等我处理」/「等别人 · 我可以代办」/ 提醒 =====
   · 等我处理:只放「等谁」是自己的步骤(lib/queue074.ts 的 workflowStep)—— PD / BD:指派负责 PM、审批完成包;
     Sales:发起交接、Sales 核对;PM:指派给自己的接受交接、自己项目的提交完成包(排期全部完成后才列出);
     Finance:开票、更新收款。每行写等了几天,≥ N 天(规则设置,默认 7)标红;等得最久的在上面。
   · 等别人 · 我可以代办(只有 PD / BD):默认收起(展开状态记在本机);按等的人分组;每一项「提醒」「代办」。
     提醒只在平台内(对方「我的待办」里一条),不发邮件、不发消息;同一项 24 小时内只能一次。
   · 我的待办里的「PD 提醒你」:对方做完这一步或者 7 天后自动消失。
   能不能做某一步的权限一个字没改:这里只决定显示在谁名下,动作照旧走原来的按钮和服务端判断。 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useGone, useStore, useWho } from './store';
import { GONE } from '@/lib/gone088';
import { useLang } from '@/lib/i18n';
import { canSeeWorkflow, isFull } from '@/lib/permissions';
import {
  DEFAULT_QUEUE_RULES, canProxy, groupOf, myStep, nudgeLive, nudgedRecently, waitDays, workflowStep,
  type Nudge, type QueueRules, type StepKey, type WaitGroup, type WorkflowStep,
} from '@/lib/queue074';
import type { Project } from '@/lib/types';
import { Ell, Icon } from './ui';

/* ---------- 规则 + 提醒(/api/queue),几个地方共用一份 ---------- */
type Bundle = { rules: QueueRules; nudges: Nudge[] };
let cache: Bundle | null = null;
const subs = new Set<(b: Bundle) => void>();
const publish = (b: Bundle) => { cache = b; subs.forEach((f) => f(b)); };
let inflight: Promise<void> | null = null;
function load(force = false) {
  if (inflight && !force) return inflight;
  inflight = fetch('/api/queue').then((r) => (r.ok ? r.json() : null)).then((j) => {
    if (j?.rules) publish({ rules: j.rules, nudges: Array.isArray(j.nudges) ? j.nudges : [] });
  }).catch(() => {}).finally(() => { inflight = null; });
  return inflight;
}
export function useQueue() {
  const [b, setB] = useState<Bundle>(cache || { rules: DEFAULT_QUEUE_RULES, nudges: [] });
  useEffect(() => { subs.add(setB); load(); return () => { subs.delete(setB); }; }, []);
  const post = useCallback(async (body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> => {
    const r = await fetch('/api/queue', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) { load(true); return { ok: false, error: j.error || 'error' }; }
    if (j.rules) publish({ rules: j.rules, nudges: Array.isArray(j.nudges) ? j.nudges : [] });
    return { ok: true };
  }, []);
  return { ...b, nudge: (pid: string, step: StepKey) => post({ op: 'nudge', pid, step }), saveRules: (rules: QueueRules) => post({ op: 'rules', rules }), reload: () => load(true) };
}

type T = (zh: string, en: string) => string;
const daysText = (d: number | null, t: T) => (d == null ? '' : t(`等了 ${d} 天`, `waiting ${d} d`));
const byDays = (a: { d: number | null }, b: { d: number | null }) => (a.d == null ? (b.d == null ? 0 : 1) : b.d == null ? -1 : b.d - a.d);
function useOpenStep() {
  const { setView, me } = useStore();
  /* 打开项目,跳到这一步的位置:PD / BD / Sales / Finance 的按钮都在概览的「售后工作流」;
     PM 看不到那一块(canSeeWorkflow)—— 接受交接在概览顶上的「这个项目交接给你了」,提交完成包在排期页最下面 */
  return (p: Project, s?: WorkflowStep | null) => {
    const step = s === undefined ? workflowStep(p) : s;
    if (canSeeWorkflow(me) || !step) return setView({ name: 'project', pid: p.id, tab: 'overview', pkg: 0, sub: 'wf' });
    if (step.key === 'submit') return setView({ name: 'project', pid: p.id, tab: 'schedule', pkg: 0, sub: 'submit' });
    return setView({ name: 'project', pid: p.id, tab: 'overview', pkg: 0, sub: step.key === 'accept' ? 'accept' : 'wf' });
  };
}
const LateTag = ({ d, late, t }: { d: number | null; late: number; t: T }) =>
  d != null && d >= late ? <span className="badge" data-testid="queue-late" style={{ background: '#fde4e4', color: 'var(--danger)', fontWeight: 600 }}>{t(`超过 ${late} 天`, `over ${late} d`)}</span> : null;

/* ---------- 等我处理 ---------- */
export function useMySteps() {
  const { projects, me } = useStore();
  return useMemo(() => {
    const now = Date.now();
    return projects.map((p) => ({ p, s: myStep(p, me) })).filter((x): x is { p: Project; s: WorkflowStep } => !!x.s)
      .map((x) => ({ ...x, d: waitDays(x.s.since, now) })).sort(byDays);
  }, [projects, me]);
}

export function WaitingOnMe({ limit = 8, hideEmpty = false }: { limit?: number; hideEmpty?: boolean }) {
  const { me } = useStore();
  const { lang, t } = useLang();
  const rows = useMySteps();
  const { rules } = useQueue();
  const open = useOpenStep();
  const [all, setAll] = useState(false);
  if (me.role === 'viewer' || (hideEmpty && !rows.length)) return null;
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <div className="panel clip" style={{ marginBottom: 20, borderColor: 'var(--bronze)' }} data-testid="queue-me">
      <div className="panel-head" style={{ background: '#fbf3e6' }}>
        <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('等我处理', 'Waiting on me')}
          <span className="badge" data-testid="queue-me-count" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{rows.length}</span></span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('只放这一步由你做的', 'Only steps that are yours to do')}</span>
      </div>
      {!rows.length && <div style={{ padding: '12px 22px', fontSize: 12.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }} data-testid="queue-me-empty">{t('现在没有等你处理的步骤 ✓', 'Nothing is waiting on you ✓')}</div>}
      {shown.map(({ p, s, d }) => (
        <div key={p.id} className="row-hover" data-testid={`queue-me-row-${p.id}`} data-step={s.key}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }} onClick={() => open(p, s)}>
          <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b', flexShrink: 0 }}>{lang === 'zh' ? s.label : s.labelEn}</span>
          <div style={{ minWidth: 0 }}>
            <Ell style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }}>{p.name}</Ell>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{p.client || '—'}</div>
          </div>
          <div style={{ flex: 1 }} />
          <span style={{ fontSize: 12, color: 'var(--text2)', whiteSpace: 'nowrap' }} data-testid="queue-me-days">{daysText(d, t)}</span>
          <LateTag d={d} late={rules.lateDays} t={t} />
          <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
        </div>
      ))}
      {rows.length > limit && (
        <button className="btn-line sm" style={{ margin: '8px 22px 12px' }} data-testid="queue-me-more" onClick={() => setAll(!all)}>
          {all ? t('收起', 'Show less') : t(`还有 ${rows.length - limit} 项…`, `+${rows.length - limit} more…`)}
        </button>
      )}
    </div>
  );
}

/* ---------- 等别人 · 我可以代办(只有 PD / BD)---------- */
const OPEN_KEY = 'audax:queue074:others';
const readOpen = () => { try { return localStorage.getItem(OPEN_KEY) === '1'; } catch { return false; } };
const roleTag = (g: WaitGroup) => (g.waitsOn === 'sales' ? ['Sales', '#e8eff9', '#2c5aa0'] : g.waitsOn === 'finance' ? ['Finance', '#f3ecf9', '#6B4E9E'] : ['PM', '#e6f2ec', '#2f7a5b']);

export function WaitingOnOthers() {
  const { projects, me, setToast } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const { rules, nudges, nudge } = useQueue();
  const openStep = useOpenStep();
  const [open, setOpen] = useState(false);
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { setOpen(readOpen()); }, []);
  /* REQ-088: 等的那位 PM 是已删除的账号 → 并进「已删除的账号」一组(提醒发不到人,所以只留「代办」) */
  const { gone } = useGone();
  const groups = useMemo(() => {
    const now = Date.now();
    const m = new Map<string, { g: WaitGroup; items: { p: Project; s: WorkflowStep; d: number | null }[] }>();
    projects.forEach((p) => {
      const s = workflowStep(p);
      if (!s || s.waitsOn === 'pdbd' || (s.waitsOn === 'pm' && s.who.includes(me.name))) return;   // 在等 PD / BD 的、在等我自己的 → 在「等我处理」里
      const g = groupOf(s, gone);
      const e = m.get(g.key) || { g, items: [] };
      e.items.push({ p, s, d: waitDays(s.since, now) });
      m.set(g.key, e);
    });
    return [...m.values()].map((e) => ({ ...e, items: e.items.sort(byDays) })).sort((a, b) => b.items.length - a.items.length);
  }, [projects, me.name, gone]);
  if (!isFull(me)) return null;
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const toggle = () => { const v = !open; setOpen(v); try { localStorage.setItem(OPEN_KEY, v ? '1' : '0'); } catch { /* 本机存不了就算了 */ } };
  async function doNudge(p: Project, s: WorkflowStep, name: string) {
    setBusy(`${p.id}:${s.key}`);
    const r = await nudge(p.id, s.key);
    setBusy('');
    setToast(r.ok ? t(`已提醒 ${name}(在对方「我的待办」里)`, `Reminder sent to ${name} (in their My Tasks)`) : `⚠ ${r.error}`);
  }
  return (
    <div className="panel clip" style={{ marginBottom: 20 }} data-testid="queue-others">
      <div className="panel-head row-hover" style={{ cursor: 'pointer' }} onClick={toggle} data-testid="queue-others-toggle">
        <span className="panel-title">{t('等别人 · 我可以代办', 'Waiting on others · I can step in')}
          <span className="badge" data-testid="queue-others-count" style={{ background: 'var(--hover-bg)', color: 'var(--text2)', marginLeft: 6 }}>{total}</span></span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1 }}>{t('这些步骤由 Sales / PM / Finance 做；你有权限，必要时可以代办', 'Sales / PM / Finance do these steps; you have the rights to step in when needed')}</span>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{open ? t('收起 ▲', 'Hide ▲') : t('展开 ▼', 'Show ▼')}</span>
      </div>
      {open && !groups.length && <div style={{ padding: '12px 22px', fontSize: 12.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>{t('没有在等别人的步骤。', 'Nothing is waiting on anyone else.')}</div>}
      {open && groups.map(({ g, items }) => {
        const [tag, bg, fg] = roleTag(g);
        const late = items.filter((x) => x.d != null && x.d >= rules.lateDays).length;
        const counts = [...new Set(items.map((x) => x.s.key))].map((k) => { const s = items.find((x) => x.s.key === k)!.s; return `${lang === 'zh' ? s.label : s.labelEn} ${items.filter((x) => x.s.key === k).length}`; }).join(' · ');
        const isGone = g.key === `pm:${GONE}`;
        const gid = isGone ? 'pm:gone' : g.key;
        const name = g.waitsOn === 'pm' && !isGone ? who(g.name) : lang === 'zh' ? g.name : g.nameEn;
        const isOpen = openGroup === g.key;
        return (
          <div key={g.key} data-testid={`queue-group-${gid}`}>
            <div className="row-hover" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
              onClick={() => setOpenGroup(isOpen ? null : g.key)} data-testid={`queue-group-head-${gid}`}>
              <span className="badge" style={{ background: bg, color: fg, fontWeight: 600 }}>{tag}</span>
              <b style={{ minWidth: 110, fontSize: 13 }}>{name}</b>
              <span style={{ flex: 1, fontSize: 12, color: 'var(--text2)' }} data-testid="queue-group-counts">{counts}</span>
              {late > 0 && <span className="badge" data-testid="queue-group-late" style={{ background: '#fde4e4', color: 'var(--danger)', fontWeight: 600 }}>{t(`${late} 项等了 ${rules.lateDays} 天以上`, `${late} waiting ${rules.lateDays}+ d`)}</span>}
              <span style={{ fontSize: 12, color: 'var(--text2)' }}>{isOpen ? '▲' : '▼'}</span>
            </div>
            {isOpen && items.map(({ p, s, d }) => {
              const sent = nudgedRecently(nudges, p.id, s.key);
              return (
                <div key={p.id} data-testid={`queue-item-${p.id}`} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 22px 9px 46px', borderTop: '1px solid var(--row-line)', background: 'var(--hover-bg)' }}>
                  <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b', flexShrink: 0 }}>{lang === 'zh' ? s.label : s.labelEn}</span>
                  <Ell style={{ flex: 1, fontSize: 13 }}>{p.name}</Ell>
                  <span style={{ fontSize: 12, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{daysText(d, t)}</span>
                  <LateTag d={d} late={rules.lateDays} t={t} />
                  {!isGone && <button className="btn-line sm" data-testid={`nudge-btn-${p.id}`} disabled={sent || busy === `${p.id}:${s.key}`}
                    title={sent ? t('24 小时内只能提醒一次', 'One reminder per 24 hours') : t('在对方「我的待办」里加一条提醒（不发邮件）', 'Adds a reminder to their My Tasks (no email)')}
                    onClick={() => doNudge(p, s, name)}>{sent ? t('今天已提醒', 'Reminded today') : t('提醒', 'Remind')}</button>}
                  {canProxy(s) && <button className="btn-line sm" data-testid={`proxy-btn-${p.id}`} onClick={() => openStep(p, s)}>{t('代办', 'Do it')}</button>}
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

/* ---------- 我的待办:「PD 提醒你」---------- */
export function NudgeTodos() {
  const { projects, me } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const { nudges } = useQueue();
  const open = useOpenStep();
  const rows = useMemo(() => {
    const byId = new Map(projects.map((p) => [p.id, p]));
    const now = Date.now();
    return nudges.filter((n) => n.targets.includes(me.name) && nudgeLive(n, byId.get(n.pid), now)).map((n) => ({ n, p: byId.get(n.pid)! }));
  }, [nudges, projects, me.name]);
  if (!rows.length) return null;
  const when = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0d9a8' }} data-testid="nudge-todos">
      <div className="panel-head" style={{ background: '#fffaf2' }}>
        <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('PD / BD 的提醒', 'Reminders from PD / BD')}
          <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{rows.length}</span></span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('做完这一步或 7 天后自动消失', 'Disappears once the step is done or after 7 days')}</span>
      </div>
      {rows.map(({ n, p }) => {
        const s = workflowStep(p)!;
        return (
          <div key={n.id} className="row-hover" data-testid={`nudge-todo-${p.id}`} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }} onClick={() => open(p)}>
            <span style={{ fontSize: 13 }}>{t(`${who(n.by)} 提醒你：`, `${who(n.by)} reminded you: `)}<b>{p.name}</b> · {lang === 'zh' ? s.label : s.labelEn}</span>
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{when(n.at)}</span>
            <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
          </div>
        );
      })}
    </div>
  );
}

/* ---------- 规则设置 ·「总览与待办」(PD / BD):REQ-074 等几天标红;REQ-075 每月一句少于几条不下结论 ---------- */
export function QueueRulesTab() {
  const { setToast } = useStore();
  const { t } = useLang();
  const { rules, saveRules } = useQueue();
  const [v, setV] = useState(String(rules.lateDays));
  const [m, setM] = useState(String(rules.minDelays));
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(String(rules.lateDays)); setM(String(rules.minDelays)); }, [rules.lateDays, rules.minDelays]);
  const dirty = v !== String(rules.lateDays) || m !== String(rules.minDelays);
  async function save() {
    setBusy(true);
    const r = await saveRules({ lateDays: Number(v), minDelays: Number(m) });
    setBusy(false);
    setToast(r.ok ? t('总览与待办的规则已保存', 'Overview & to-do rules saved') : `⚠ ${r.error}`);
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="queue-rules">
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('等我处理', 'Waiting on me')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>
          {t('总览「等我处理」「等别人 · 我可以代办」里，一步等了这么多天（含）就标红。', 'In “Waiting on me” and “Waiting on others” on the Overview, a step waiting this many days (or more) is marked red.')}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
          {t('等了', 'Mark red after')}
          <input type="number" min={1} max={60} className="in sm" style={{ width: 80 }} value={v} data-testid="queue-late-days" onChange={(e) => setV(e.target.value)} />
          {t('天标红', 'days')}
        </label>
      </div>
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('每月一句延期原因', 'Monthly delay sentence')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>
          {t('总览「每月看的数」和 KPI 看板「质量分」上方那一句：一个月的延期记录少于这么多条时，只写「还看不出规律」。', 'The sentence above “Numbers to watch each month” and the KPI quality score: with fewer records than this in a month it only says the records are too few to show a pattern.')}
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}>
          {t('少于', 'Fewer than')}
          <input type="number" min={1} max={20} className="in sm" style={{ width: 80 }} value={m} data-testid="queue-min-delays" onChange={(e) => setM(e.target.value)} />
          {t('条不下结论', 'records: no conclusion')}
        </label>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button className="btn-navy" data-testid="queue-rules-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => { setV(String(DEFAULT_QUEUE_RULES.lateDays)); setM(String(DEFAULT_QUEUE_RULES.minDelays)); }}>{t('载入出厂默认', 'Load defaults')}</button>
      </div>
    </div>
  );
}
