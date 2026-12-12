'use client';

/* ===== REQ-076 · 周报草稿(PM 改后确认)、两周没有进展 —— 界面 =====
   · useWeekly:/api/weekly 的数据(规则、这一周、每个项目的周报状态 / 草稿、本月改得最多的栏、两周没有进展),几处共用一份;
   · WeeklyEditor:6 栏草稿,每栏下面写「来源」,改过的标黄、标题旁「你改了 N 栏」、「恢复草稿」「确认」;
   · WeeklyTodos:我的待办里「确认周报」(负责 PM)、「两周没有进展:联系客户或更新」(负责 / 后备 PM);
   · IdleRiskRow:总览「风险与受阻」里「N 个项目两周没有进展」(只有 PD / BD);
   · WeeklyRulesTab:规则设置 ·「周报与进展」(PD / BD)。
   只在平台内,不发邮件、不发消息。 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useGone, useStore, useWho } from './store';
import { groupFolded, isGoneKey } from '@/lib/gone088';
import { useLang } from '@/lib/i18n';
import { isFull } from '@/lib/permissions';
import {
  DEFAULT_WEEKLY_RULES, FIELD_LABEL, FIELD_SRC, WEEKDAY, WEEKLY_FIELDS, changedFields, leadOf,
  type Draft, type WField, type WeeklyRules,
} from '@/lib/weekly076';
import type { WeekItem } from '@/server/weekly076';
import type { Project } from '@/lib/types';
import { Ell, Icon } from './ui';

export interface IdleItem { pid: string; name: string; lead: string; backup: string; days: number; since: number; whatZh: string; whatEn: string }
interface Bundle { rules: WeeklyRules; week: { key: string; start: number; end: number; pdFrom: number }; items: WeekItem[]; stats?: Record<WField, number>; idle: IdleItem[] }
const EMPTY: Bundle = { rules: DEFAULT_WEEKLY_RULES, week: { key: '', start: 0, end: 0, pdFrom: 0 }, items: [], idle: [] };
let cache: Bundle | null = null;
const subs = new Set<(b: Bundle) => void>();
const publish = (b: Bundle) => { cache = b; subs.forEach((f) => f(b)); };
let inflight: Promise<void> | null = null;
function load(force = false) {
  if (inflight && !force) return inflight;
  inflight = fetch('/api/weekly').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.rules) publish(j as Bundle); }).catch(() => {}).finally(() => { inflight = null; });
  return inflight;
}
export function useWeekly() {
  const { projects } = useStore();
  const [b, setB] = useState<Bundle>(cache || EMPTY);
  useEffect(() => { subs.add(setB); return () => { subs.delete(setB); }; }, []);
  /* 项目有变化(别人改了排期、确认了…)就再拿一次 */
  const sig = useMemo(() => projects.map((p) => `${p.id}:${p.version || 0}`).join(','), [projects]);
  useEffect(() => { load(true); }, [sig]);
  const post = useCallback(async (body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; changed?: WField[] }> => {
    const r = await fetch('/api/weekly', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) return { ok: false, error: j.error || 'error' };
    if (j.rules) publish(j as Bundle);
    return { ok: true, changed: j.changed };
  }, []);
  const byPid = useMemo(() => new Map(b.items.map((x) => [x.pid, x])), [b.items]);
  return { ...b, byPid, reload: () => load(true), confirm: (pid: string, fields: Record<WField, string>) => post({ op: 'confirm', pid, fields }), saveRules: (rules: WeeklyRules) => post({ op: 'rules', rules }) };
}

type T = (zh: string, en: string) => string;
const md = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
/* 周报状态那一格 */
export function statusText(x: WeekItem | undefined, t: T): { text: string; tone: 'ok' | 'wait' | 'warn' | 'none' } {
  if (!x || x.status === 'none') return { text: t('不需要周报', 'No update needed'), tone: 'none' };
  if (x.status === 'confirmed') return { text: t(`PM 已确认${x.lastConfirm ? ' · ' + md(x.lastConfirm) : ''}`, `Confirmed by PM${x.lastConfirm ? ' · ' + md(x.lastConfirm) : ''}`), tone: 'ok' };
  if (x.status === 'pending') return { text: t('草稿 · 等 PM 确认', 'Draft · awaiting PM'), tone: 'wait' };
  return { text: t('草稿 · 未经 PM 确认', 'Draft · not confirmed by PM'), tone: 'warn' };
}
/* 超过 7 / 14 天的黄 / 红规则照旧,按最近一次确认算 */
export function staleOf(x: WeekItem | undefined, now: number, t: T): { cls: 'stale-ok' | 'stale-warn' | 'stale-bad' | 'none'; txt: string } {
  if (!x || x.status === 'none') return { cls: 'none', txt: t('不需要周报', 'no update needed') };
  if (!x.lastConfirm) return { cls: 'stale-bad', txt: t('还没确认过', 'never confirmed') };
  const days = Math.floor((now - x.lastConfirm) / 86400000);
  const txt = days <= 0 ? t('今天确认', 'confirmed today') : t(`${days} 天前确认`, `confirmed ${days}d ago`);
  return { cls: days > 14 ? 'stale-bad' : days > 7 ? 'stale-warn' : 'stale-ok', txt };
}
export const changedText = (x: WeekItem | undefined, lang: 'zh' | 'en', t: T) =>
  !x || x.status !== 'confirmed' ? '—' : x.changed.length ? x.changed.map((f) => FIELD_LABEL[f][lang === 'zh' ? 0 : 1]).join(lang === 'zh' ? '、' : ', ') : t('没改，直接确认', 'Confirmed as drafted');

/* ---------- 草稿编辑 / 确认 ---------- */
export function WeeklyEditor({ p, item, onClose }: { p: Project; item: WeekItem; onClose: () => void }) {
  const { setToast, refresh } = useStore();
  const { lang, t } = useLang();
  const { confirm, week } = useWeekly();
  const draft = item.draft as Draft;
  const base = draft[lang];
  const [v, setV] = useState<Record<WField, string>>(() => ({ ...base }));
  const [busy, setBusy] = useState(false);
  const changed = changedFields(draft, v);
  async function ok() {
    setBusy(true);
    const r = await confirm(p.id, v);
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
    setToast(t('已确认，本周已更新', 'Confirmed — this week is updated'));
    await refresh();
    onClose();
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} data-testid="weekly-editor">
      <div className="modal" style={{ maxWidth: 860 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
          <h2 style={{ margin: 0, fontSize: 17 }}>{p.name} · {t('周报草稿', 'Weekly update draft')}</h2>
          <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }}>{t(`系统生成 · 本周（${week.start ? md(week.start) : ''} 起）`, `System draft · week of ${week.start ? md(week.start) : ''}`)}</span>
          {changed.length > 0 && <span className="badge" data-testid="weekly-changed-n" style={{ background: '#fdf1e6', color: '#b85c1e', fontWeight: 700 }}>{t(`你改了 ${changed.length} 栏`, `You changed ${changed.length} field${changed.length > 1 ? 's' : ''}`)}</span>}
          <div style={{ flex: 1 }} />
          <button className="btn-line sm" data-testid="weekly-reset" onClick={() => setV({ ...base })} disabled={busy}>{t('恢复草稿', 'Restore draft')}</button>
          <button className="btn-navy sm" data-testid="weekly-confirm" onClick={ok} disabled={busy}>{t('确认', 'Confirm')}</button>
          <button className="btn-line sm" onClick={onClose}>{t('关闭', 'Close')}</button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 10 }}>{t('系统按平台数据写的草稿。改完点「确认」才算本周已更新；改过的栏标黄，PD 会看到你改了哪几栏（用来发现系统漏了什么）。', 'Drafted from platform data. Only “Confirm” counts as this week’s update; edited fields turn amber and PD sees which ones you changed.')}</div>
        {WEEKLY_FIELDS.map((f) => {
          const ch = changed.includes(f);
          return (
            <div key={f} style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: 10, padding: '9px 0', borderTop: '1px solid var(--row-line)' }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{t(...FIELD_LABEL[f])}</div>
                <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 3 }}>{t('来源：', 'Source: ')}{t(...FIELD_SRC[f])}</div>
              </div>
              <textarea className="in" data-testid={`weekly-f-${f}`} data-changed={ch ? '1' : '0'} value={v[f]} rows={Math.max(2, v[f].split('\n').length + 1)}
                style={{ width: '100%', resize: 'vertical', fontSize: 12.5, ...(ch ? { borderColor: '#b85c1e', background: '#fffaf2' } : {}) }}
                onChange={(e) => setV({ ...v, [f]: e.target.value })} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------- 我的待办 ---------- */
export function WeeklyTodos() {
  const { projects, me, dispatch, setView, setToast } = useStore();
  const { t } = useLang();
  const { byPid, idle, reload } = useWeekly();
  const [edit, setEdit] = useState<string | null>(null);
  const [contact, setContact] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const toConfirm = useMemo(() => projects.filter((p) => { const x = byPid.get(p.id); return x && x.canConfirm && x.status !== 'confirmed' && leadOf(p) === me.name; }), [projects, byPid, me.name]);
  const mineIdle = useMemo(() => idle.filter((x) => x.lead === me.name || x.backup === me.name || (projects.find((p) => p.id === x.pid)?.owners || []).includes(me.name)), [idle, me.name, projects]);
  const editP = edit ? projects.find((p) => p.id === edit) : undefined;
  async function sendContact(pid: string) {
    if (!note.trim()) { setToast(t('⚠ 请写一句联系的情况', '⚠ Write a line about the contact')); return; }
    const ok = await dispatch(pid, { type: 'contactClient', note: note.trim() });
    if (ok) { setContact(null); setNote(''); setToast(t('已记下：已联系客户（从今天重新算）', 'Logged: client contacted (count restarts today)')); reload(); }
  }
  if (!toConfirm.length && !mineIdle.length) return null;
  return (
    <>
      {toConfirm.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0d9a8' }} data-testid="weekly-todos">
          <div className="panel-head" style={{ background: '#fffaf2' }}>
            <span className="panel-title"><Icon name="clock" style={{ color: 'var(--bronze)' }} />{t('确认周报', 'Confirm weekly update')}
              <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{toConfirm.length}</span></span>
            <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('系统写好了草稿，改完点「确认」才算本周已更新', 'Drafts are ready — only “Confirm” counts as this week’s update')}</span>
          </div>
          {toConfirm.map((p) => (
            <div key={p.id} className="row-hover" data-testid={`weekly-todo-${p.id}`} onClick={() => setEdit(p.id)}
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}>
              <Ell style={{ flex: 1, fontSize: 13, fontWeight: 600 }}>{p.name}</Ell>
              <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('草稿 · 待确认', 'Draft · to confirm')}</span>
              <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
            </div>
          ))}
        </div>
      )}
      {mineIdle.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0c9c4' }} data-testid="idle-todos">
          <div className="panel-head" style={{ background: '#fff6f4' }}>
            <span className="panel-title"><Icon name="alert" style={{ color: 'var(--danger)' }} />{t('两周没有进展', 'No progress for two weeks')}
              <span className="badge" style={{ background: 'var(--danger)', color: '#fff', marginLeft: 6 }}>{mineIdle.length}</span></span>
          </div>
          {mineIdle.map((x) => (
            <div key={x.pid} data-testid={`idle-todo-${x.pid}`} style={{ padding: '11px 20px', borderTop: '1px solid var(--row-line)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ flex: 1, fontSize: 13 }}>{t(`${x.name} 两周没有进展：联系客户或更新`, `${x.name} — no progress for two weeks: contact the client or update`)}
                  <span style={{ fontSize: 11.5, color: 'var(--text2)' }}> · {t(`已 ${x.days} 天，最近一次 ${md(x.since)} ${x.whatZh}`, `${x.days} d, last ${md(x.since)} ${x.whatEn}`)}</span></span>
                <button className="btn-line sm" data-testid={`idle-contact-${x.pid}`} onClick={() => { setContact(contact === x.pid ? null : x.pid); setNote(''); }}>{t('已联系客户', 'Client contacted')}</button>
                <button className="btn-line sm" data-testid={`idle-sched-${x.pid}`} onClick={() => setView({ name: 'project', pid: x.pid, tab: 'schedule', pkg: 0 })}>{t('去更新排期', 'Update the schedule')}</button>
              </div>
              {contact === x.pid && (
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <input className="in sm" style={{ flex: 1 }} value={note} maxLength={500} data-testid={`idle-note-${x.pid}`} onChange={(e) => setNote(e.target.value)}
                    placeholder={t('写一句（必填），例如「客户说下周给立面」', 'One line (required), e.g. “client will send the elevations next week”')} />
                  <button className="btn-navy sm" data-testid={`idle-send-${x.pid}`} onClick={() => sendContact(x.pid)}>{t('记下', 'Log it')}</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {editP && byPid.get(editP.id)?.draft && <WeeklyEditor p={editP} item={byPid.get(editP.id)!} onClose={() => setEdit(null)} />}
    </>
  );
}

/* ---------- 总览「风险与受阻」里的一条(只有 PD / BD)---------- */
export function useIdleCount() {
  const { me } = useStore();
  const { idle } = useWeekly();
  return isFull(me) ? idle.length : 0;
}
export function IdleRiskRow() {
  const { me, setView } = useStore();
  const { t } = useLang();
  const who = useWho();
  const { idle } = useWeekly();
  const [open, setOpen] = useState(false);
  const { gone, label: goneText } = useGone();   // REQ-088: 负责 PM 是已删除账号的并成一组
  if (!isFull(me) || !idle.length) return null;
  const byPm = groupFolded(idle, (x) => x.lead, gone);
  return (
    <div data-testid="risk-item" data-type="idle">
      <div className="row-hover" style={{ display: 'flex', gap: 12, padding: '12px 22px', borderTop: '1px solid var(--row-line)', cursor: 'pointer', alignItems: 'center' }} onClick={() => setOpen(!open)} data-testid="idle-risk-head">
        <span className="badge" style={{ background: '#fde4e4', color: 'var(--danger)', fontWeight: 700 }}>{t('两周没有进展', 'No progress for two weeks')}</span>
        <span style={{ flex: 1, fontSize: 13, fontWeight: 600 }} data-testid="idle-risk-text">{t(`${idle.length} 个项目两周没有进展`, `${idle.length} project${idle.length > 1 ? 's have' : ' has'} had no progress for two weeks`)}</span>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{open ? '▲' : '▼'}</span>
      </div>
      {open && byPm.map(([pm, xs]) => (
        <div key={pm || '—'} data-testid={`idle-group-${isGoneKey(pm) ? 'gone' : pm || 'none'}`} style={{ padding: '6px 22px 8px 40px', background: 'var(--hover-bg)', borderTop: '1px solid var(--row-line)' }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>{isGoneKey(pm) ? goneText : pm ? who(pm) : t('未指派', 'Unassigned')}</div>
          {xs.map((x) => (
            <div key={x.pid} className="row-hover" data-testid={`idle-risk-${x.pid}`} style={{ display: 'flex', gap: 10, fontSize: 12.5, padding: '3px 0', cursor: 'pointer' }}
              onClick={() => setView({ name: 'project', pid: x.pid, tab: 'schedule', pkg: 0 })}>
              <Ell style={{ flex: 1 }}>{x.name}</Ell>
              <span style={{ color: 'var(--danger)', fontWeight: 600 }}>{t(`${x.days} 天`, `${x.days} d`)}</span>
              <span style={{ color: 'var(--text2)' }}>{t(`最近一次 ${md(x.since)} ${x.whatZh}`, `last ${md(x.since)} ${x.whatEn}`)}</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/* ---------- 向上汇报:本月 PM 改得最多的栏(只有 PD / BD)---------- */
export function MonthChanged() {
  const { me } = useStore();
  const { t } = useLang();
  const { stats } = useWeekly();
  if (!isFull(me) || !stats) return null;
  const rows = WEEKLY_FIELDS.map((f) => ({ f, n: stats[f] || 0 })).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="panel" style={{ padding: '14px 18px', marginTop: 20 }} data-testid="weekly-month-changed">
      <div className="panel-title" style={{ fontSize: 14 }}>{t('本月 PM 改得最多的栏', 'Fields PMs changed most this month')}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '3px 0 10px' }}>{t('系统草稿最常漏的地方（只统计，不自动改草稿规则）', 'Where the system draft misses most (counted only — the drafting rules are not changed automatically)')}</div>
      {rows.map(({ f, n }) => (
        <div key={f} style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '5px 0', fontSize: 12.5 }} data-testid={`mc-${f}`} data-n={n}>
          <span style={{ width: 130 }}>{t(...FIELD_LABEL[f])}</span>
          <div style={{ flex: 1, maxWidth: 260, height: 10, borderRadius: 5, background: 'var(--hover-bg)', overflow: 'hidden' }}><div style={{ width: `${(n / max) * 100}%`, height: '100%', background: '#b85c1e' }} /></div>
          <span style={{ color: 'var(--text2)', width: 40 }}>{t(`${n} 次`, `${n}`)}</span>
        </div>
      ))}
    </div>
  );
}

/* ---------- 规则设置 ·「周报与进展」(PD / BD)---------- */
export function WeeklyRulesTab() {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const { rules, saveRules } = useWeekly();
  const [v, setV] = useState<WeeklyRules>(rules);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setV(rules); }, [rules]);
  const dirty = JSON.stringify(v) !== JSON.stringify(rules);
  async function save() {
    setBusy(true);
    const r = await saveRules(v);
    setBusy(false);
    setToast(r.ok ? t('周报与进展的规则已保存', 'Weekly-update rules saved') : `⚠ ${r.error}`);
  }
  const day = (k: 'genDay' | 'pdDay', testid: string) => (
    <select className="in sm" value={v[k]} data-testid={testid} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })}>
      {WEEKDAY.map((w, i) => <option key={i} value={i}>{lang === 'zh' ? w[0] : w[1]}</option>)}
    </select>
  );
  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="weekly-rules">
      <div className="panel-title" style={{ fontSize: 14 }}>{t('周报与进展', 'Weekly updates & progress')}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 12px' }}>{t('系统每周给进行中的项目写一份周报草稿，PM 改后确认；进行中的项目太久没有进展会提示。只在平台内，不发邮件。', 'Each week the system drafts an update for every active project for the PM to edit and confirm; active projects with no progress for too long are flagged. In-platform only — no emails.')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: '230px auto', gap: '10px 14px', alignItems: 'center', fontSize: 12.5 }}>
        <span>{t('每周生成草稿', 'Generate drafts every')}</span>
        <span style={{ display: 'flex', gap: 8 }}>{day('genDay', 'weekly-gen-day')}<input type="time" className="in sm" value={v.genTime} data-testid="weekly-gen-time" onChange={(e) => setV({ ...v, genTime: e.target.value })} /></span>
        <span>{t('PD 看到「未经 PM 确认」从', 'PD sees “not confirmed by PM” from')}</span>
        <span>{day('pdDay', 'weekly-pd-day')}</span>
        <span>{t('多少天没有进展算', 'Days without progress')}</span>
        <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="number" min={3} max={90} className="in sm" style={{ width: 80 }} value={v.idleDays} data-testid="weekly-idle-days" onChange={(e) => setV({ ...v, idleDays: Math.round(Number(e.target.value) || 0) })} />{t('天', 'days')}</span>
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn-navy" data-testid="weekly-rules-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => setV(DEFAULT_WEEKLY_RULES)}>{t('载入出厂默认', 'Load defaults')}</button>
      </div>
    </div>
  );
}
