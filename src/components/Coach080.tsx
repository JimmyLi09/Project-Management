'use client';

/* ===== REQ-080 · 每周带教:几个页面共用的部件 =====
   - useCoach        读 /api/coach、发操作
   - CoachCharts     4 张折线图(SVG,自己画,不引外部库):复述准确率 / 插手次数 / 客户面前自己处理 / 情境题得分,各一条目标线
   - MyCoach         「我的培训」里本人只读的两块:这周只改一件事、自己的 4 张图
   - CoachTodos      带教人的「我的待办」:填本周带教记录 / 可以放手 / 没进步
   - CoachRulesTab   规则设置 → 每周带教(只有 PD / BD)
   - CoachPeek       单看一个人的 4 张图(出关考核评审页的入口)
   - CoachMonthNexts 某个人某个月定的「下周只改一件事」(KPI 每月一对一的参考,只读) */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { bizLabel, lvName } from '@/lib/train';
import {
  DEFAULT_COACH_RULES, LINES, LINE_LABEL, LINE_UNIT, WEEKDAY, lineMax, lowIsGood, mdOf, nextsOfMonth, readyRuleText, series, stallText, targetOf, weekLabel,
  type CoachRules, type CoachTally, type CoachWeek, type LineKey, type Ready, type Stall, type TrendPoint,
} from '@/lib/coach080';

export interface CoachPerson {
  name: string; mentor: string; position: string; pmLevel: string; noviceStart: number | null; novice: boolean; manual: boolean; listed: boolean; canWrite: boolean;
  weeks: CoachWeek[]; tally: CoachTally; focus: { week: string; text: string } | null;
  ready: Ready & { remind: boolean }; stalls: (Stall & { remind: boolean })[];
  asks?: { zh: string; en: string; at: { biz: string; sid: string }[] }[];   // REQ-094:1 对 1 固定提问
}
export interface CoachData {
  me: { name: string; admin: boolean; coach: boolean };
  rules: CoachRules; week: string; now: number;
  people: CoachPerson[]; mine: CoachPerson | null; candidates: { name: string; mentor: string }[];
}
export type CoachTodo = { kind: 'fill' | 'ready' | 'stall'; week?: string; names?: string[]; user?: string; ref?: string; line?: LineKey; n?: number };

export function useCoach() {
  const [data, setData] = useState<CoachData | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    try {
      const r = await fetch('/api/coach');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'error'); return; }
      setData(j as CoachData);
    } catch { setErr('error'); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const act = useCallback(async (body: Record<string, unknown>): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      const r = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: j.error || `HTTP ${r.status}` };
      setData(j as CoachData);
      return { ok: true };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  }, []);
  return { data, err, act, reload: load };
}

/* ── 折线图 ── */
const LINE_COLOR: Record<LineKey, string> = { repeat: '#2c5aa0', intervene: '#b91c1c', self: '#2f7a5b', scenario: '#b85c1e' };
const fmtV = (v: number, k: LineKey) => (k === 'repeat' || k === 'self' ? String(Math.round(v)) : String(v));
export function CoachChart({ k, pts, rules }: { k: LineKey; pts: TrendPoint[]; rules: CoachRules }) {
  const { lang, t } = useLang();
  const target = targetOf(rules, k);
  const have = pts.filter((p): p is { week: string; v: number } => p.v != null);
  const max = lineMax(k) || Math.max(4, target + 1, ...have.map((p) => p.v));
  const W = 380, H = 150, L = 30, R = 14, T = 18, B = 26;
  const n = pts.length;
  const x = (i: number) => (n === 1 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const y = (v: number) => T + (1 - Math.min(v, max) / max) * (H - T - B);
  const path = pts.map((p, i) => (p.v == null ? null : `${x(i)},${y(p.v)}`)).filter(Boolean).join(' ');
  const every = n > 8 ? 2 : 1;
  const low = lowIsGood(k);
  return (
    <div className="panel" style={{ padding: '12px 14px' }} data-testid={`coach-chart-${k}`} data-points={have.length}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{lang === 'zh' ? LINE_LABEL[k][0] : LINE_LABEL[k][1]}{LINE_UNIT[k] ? ` ${LINE_UNIT[k]}` : k === 'scenario' ? ' 0 – 3' : ''}</b>
        {low && <span style={{ fontSize: 11, color: 'var(--text2)' }}>{t('越低越好', 'lower is better')}</span>}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--text2)' }} data-testid={`coach-target-${k}`}>{t('目标', 'Target')} {low ? '≤' : '≥'} {target}{LINE_UNIT[k]}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block', marginTop: 4 }} role="img"
        aria-label={`${lang === 'zh' ? LINE_LABEL[k][0] : LINE_LABEL[k][1]}: ${have.map((p) => `${mdOf(p.week)} ${fmtV(p.v, k)}`).join(', ')}`}>
        <line x1={L} y1={H - B} x2={W - R} y2={H - B} stroke="#e6e0d6" />
        <line x1={L} y1={T} x2={L} y2={H - B} stroke="#e6e0d6" />
        <text x={L - 5} y={y(max) + 4} fontSize="9.5" fill="#8a8477" textAnchor="end">{max}</text>
        <text x={L - 5} y={y(0) + 3} fontSize="9.5" fill="#8a8477" textAnchor="end">0</text>
        {/* 目标线 */}
        <line x1={L} y1={y(target)} x2={W - R} y2={y(target)} stroke="#8a8477" strokeDasharray="4 4" strokeWidth="1" />
        {have.length > 1 && <polyline points={path} fill="none" stroke={LINE_COLOR[k]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
        {pts.map((p, i) => (
          <g key={p.week}>
            {(i % every === (n - 1) % every) && <text x={x(i)} y={H - 9} fontSize="9.5" fill="#8a8477" textAnchor="middle">{mdOf(p.week)}</text>}
            {p.v != null && (
              <>
                <circle cx={x(i)} cy={y(p.v)} r="3.6" fill="#fff" stroke={LINE_COLOR[k]} strokeWidth="2" />
                <text x={x(i)} y={y(p.v) - 8} fontSize="10.5" fontWeight="600" fill={LINE_COLOR[k]} textAnchor="middle">{fmtV(p.v, k)}</text>
              </>
            )}
          </g>
        ))}
        {!have.length && <text x={W / 2} y={H / 2} fontSize="11.5" fill="#8a8477" textAnchor="middle">{t('还没有数据', 'No data yet')}</text>}
      </svg>
    </div>
  );
}
export function CoachCharts({ weeks, rules, until }: { weeks: CoachWeek[]; rules: CoachRules; until: string }) {
  return (
    <div className="coach-charts" data-testid="coach-charts">
      {LINES.map((k) => <CoachChart key={k} k={k} pts={series(weeks, k, until)} rules={rules} />)}
    </div>
  );
}

/* ── 我的培训(本人只读)── */
export function MyCoach() {
  const { t } = useLang();
  const { data } = useCoach();
  const p = data?.mine;
  if (!data || !p) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="my-coach">
      <div className="panel" style={{ padding: '14px 18px', borderColor: '#f0d9a8', background: '#fdf8ee' }} data-testid="my-coach-focus">
        <div style={{ fontSize: 12, fontWeight: 700, color: '#8a5a08' }}>{t('这周只改一件事', 'One thing to change this week')}</div>
        {p.focus
          ? <div style={{ fontSize: 15, fontWeight: 600, color: 'var(--navy900)', marginTop: 4 }}>{p.focus.text}</div>
          : <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>{t('带教人还没有定。', 'Your mentor has not set one yet.')}</div>}
        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 4 }}>
          {p.focus ? t(`带教人在 ${weekLabel(p.focus.week)} 那一周定的`, `Set by your mentor in the week of ${weekLabel(p.focus.week)}`) : t('每周一对一时由带教人定', 'Set by your mentor in the weekly one-on-one')}
          {' · '}{t('只读', 'read-only')}
        </div>
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{t('我的每周带教趋势', 'My weekly coaching trends')}
        <span style={{ fontWeight: 400, color: 'var(--text2)', marginLeft: 8 }}>{t('由带教人每周记录；只有你、带教人和 PD / BD 看得到', 'Recorded weekly by your mentor; only you, your mentor and PD / BD can see this')}</span>
      </div>
      <CoachCharts weeks={p.weeks} rules={data.rules} until={data.week} />
    </div>
  );
}

/* ── 我的待办(带教人)── */
export function CoachTodos() {
  const { setView, setToast } = useStore();
  const { lang, t } = useLang();
  const [todos, setTodos] = useState<CoachTodo[]>([]);
  /* REQ-081:PD / BD 多一种 —— 带教人的升级申请 */
  const [reqs, setReqs] = useState<{ id: number; user: string; biz: string; from: number; to: number; by: string; at: number }[]>([]);
  /* REQ-106:工程师能力矩阵的升级申请(也只有 PD / BD 有) */
  const [engReqs, setEngReqs] = useState<{ id: number; user: string; dir: string; zh: string; en: string; from: number; to: number; by: string; at: number }[]>([]);
  const load = useCallback(() => {
    fetch('/api/coach/todos').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) { setTodos(j.todos || []); setReqs(j.reqs || []); setEngReqs(j.engReqs || []); } }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!todos.length && !reqs.length && !engReqs.length) return null;
  const open = (who?: string) => setView({ name: 'training', sub: who ? `coach:${who}` : 'coach' });
  async function ack(x: CoachTodo) {
    const r = await fetch('/api/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'ack', user: x.user, kind: x.kind === 'ready' ? 'ready' : `stall.${x.line}`, ref: x.ref }) });
    if (!r.ok) setToast(`⚠ ${(await r.json().catch(() => ({}))).error || r.status}`);
    load();
  }
  const sep = lang === 'zh' ? '、' : ', ';
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0d9a8' }} data-testid="coach-todos">
      <div className="panel-head"><span className="panel-title">🧭 {t('每周带教', 'Weekly coaching')}</span><span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('系统只提示，不改任何等级；等级由 PD / BD 采纳后才变', 'Reminders never change a level; a level changes only when PD / BD adopt it')}</span></div>
      {reqs.map((x) => (
        <div key={`r${x.id}`} className="row-hover" data-testid="coach-todo" data-kind="req" data-user={x.user}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
          <span className="badge" style={{ flexShrink: 0, background: '#e8eff9', color: '#2c5aa0' }}>{t('升级申请', 'Upgrade request')}</span>
          <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
            <b>{x.user} · {bizLabel(x.biz, lang)}</b>{lang === 'zh' ? '：' : ': '}
            {t(`${x.by} 申请从「${lvName(x.from, 'zh')}」升到「${lvName(x.to, 'zh')}」`, `${x.by} requests “${lvName(x.from, 'en')}” → “${lvName(x.to, 'en')}”`)}
            <span style={{ color: 'var(--text2)', marginLeft: 8 }}>{t('依据：动作明细；采纳才改等级', 'Based on the action details; the level changes only if adopted')}</span>
          </div>
          <button className="btn-line sm" data-testid="coach-todo-go" onClick={() => setView({ name: 'training', sub: `matrix:${x.user}:${x.biz}` })}>{t('去看 →', 'Open →')}</button>
        </div>
      ))}
      {engReqs.map((x) => (
        <div key={`e${x.id}`} className="row-hover" data-testid="coach-todo" data-kind="engReq" data-user={x.user} data-dir={x.dir}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
          <span className="badge" style={{ flexShrink: 0, background: '#e6f2ec', color: '#0f6a48' }}>{t('升级申请 · 工程师', 'Upgrade request · engineer')}</span>
          <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
            <b>{x.user} · {lang === 'zh' ? x.zh : x.en || x.zh}</b>{lang === 'zh' ? '：' : ': '}
            {t(`${x.by} 申请从「${lvName(x.from, 'zh')}」升到「${lvName(x.to, 'zh')}」`, `${x.by} requests “${lvName(x.from, 'en')}” → “${lvName(x.to, 'en')}”`)}
            <span style={{ color: 'var(--text2)', marginLeft: 8 }}>{t('依据：6 个动作；采纳才改级别', 'Based on the 6 actions; the level changes only if adopted')}</span>
          </div>
          <button className="btn-line sm" data-testid="coach-todo-go" onClick={() => setView({ name: 'training', sub: `matrix:eng:${x.user}:${x.dir}` })}>{t('去看 →', 'Open →')}</button>
        </div>
      ))}
      {todos.map((x, i) => (
        <div key={i} className="row-hover" data-testid="coach-todo" data-kind={x.kind} data-user={x.user || ''}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
          <span className="badge" style={{ flexShrink: 0, ...(x.kind === 'fill' ? { background: '#fbf0dc', color: '#a8690b' } : x.kind === 'ready' ? { background: '#e6f2ec', color: '#0f6a48' } : { background: '#fde4e4', color: '#b91c1c' }) }}>
            {x.kind === 'fill' ? t('本周带教记录', 'This week’s record') : x.kind === 'ready' ? t('可以放手', 'Ready to let go') : t('没进步', 'No progress')}
          </span>
          <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
            {x.kind === 'fill' && <><b>{t('填本周带教记录：', 'Record this week: ')}</b>{(x.names || []).join(sep)}<span style={{ color: 'var(--text2)', marginLeft: 8 }}>{x.week ? weekLabel(x.week) : ''}</span></>}
            {x.kind === 'ready' && <><b>{x.user}</b>{t(`：连续 ${x.n} 周达标`, `: on target ${x.n} weeks in a row`)}<span style={{ color: 'var(--text2)', marginLeft: 8 }}>{t('去能力矩阵确认要不要升级；不自动升', 'Check the competency matrix; nothing is upgraded automatically')}</span></>}
            {x.kind === 'stall' && <><b>{x.user}</b>{lang === 'zh' ? '：' : ': '}{stallText({ line: x.line!, ref: x.ref || '', values: [] }, x.n || 3, lang)}<span style={{ color: 'var(--text2)', marginLeft: 8 }}>{t('换个带法试试', 'Try a different approach')}</span></>}
          </div>
          {x.kind !== 'fill' && <button className="btn-line sm" data-testid="coach-todo-ack" onClick={() => ack(x)}>{t('知道了', 'Got it')}</button>}
          <button className="btn-line sm" data-testid="coach-todo-go" onClick={() => open(x.kind === 'fill' ? x.names?.[0] : x.user)}>{x.kind === 'fill' ? t('去填 →', 'Record →') : t('去看 →', 'Open →')}</button>
        </div>
      ))}
    </div>
  );
}

/* ── 规则设置 → 每周带教 ── */
export function CoachRulesTab() {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const { data, act } = useCoach();
  const [v, setV] = useState<CoachRules>(DEFAULT_COACH_RULES);
  const [busy, setBusy] = useState(false);
  const rules = data?.rules;
  useEffect(() => { if (rules) setV(rules); }, [rules]);
  if (!data || !rules) return <div className="panel" style={{ padding: 24, color: 'var(--text2)', fontSize: 13 }}>{t('加载中…', 'Loading…')}</div>;
  const dirty = JSON.stringify(v) !== JSON.stringify(rules);
  const num = (k: keyof CoachRules, min: number, max: number, testid: string) => (
    <input type="number" min={min} max={max} className="in sm" style={{ width: 80 }} value={v[k]} data-testid={testid}
      onChange={(e) => setV({ ...v, [k]: Math.round(Number(e.target.value) || 0) })} />
  );
  async function save() {
    setBusy(true);
    const r = await act({ op: 'rules', rules: v });
    setBusy(false);
    setToast(r.ok ? t('每周带教的规则已保存', 'Weekly coaching rules saved') : `⚠ ${r.error}`);
  }
  const row: React.CSSProperties = { display: 'flex', gap: 6, alignItems: 'center' };
  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="coach-rules">
      <div className="panel-title" style={{ fontSize: 14 }}>{t('每周带教', 'Weekly coaching')}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 12px' }}>
        {t('带教人每周给每个人记 4 个数。下面是 4 张趋势图的目标线、「能不能放手」的标准和提醒日。系统只提示，不自动改任何等级。',
          'The mentor records four numbers per person each week. These are the target lines on the four trend charts, the “ready to let go” standard and the reminder day. The system only reminds; it never changes a level.')}
      </div>
      <div className="coach-rules-grid">
        <span>{t('复述准确率目标', 'Briefing-back accuracy target')}</span><span style={row}>≥ {num('repeatPct', 1, 100, 'coach-rule-repeat')}%</span>
        <span>{t('带教人插手次数上限', 'Mentor step-in limit')}</span><span style={row}>≤ {num('interveneMax', 0, 20, 'coach-rule-intervene')}{t('次 / 周', 'per week')}</span>
        <span>{t('情境题得分目标', 'Scenario score target')}</span><span style={row}>≥ {num('scenarioMin', 1, 3, 'coach-rule-scenario')}{t('分（0 – 3）', '(0 – 3)')}</span>
        <span>{t('客户面前自己处理的比例目标', 'Handled-alone target')}</span><span style={row}>≥ {num('selfPct', 1, 100, 'coach-rule-self')}%<span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{t('只画目标线，不参与「能不能放手」', 'target line only; not part of “ready to let go”')}</span></span>
        <span>{t('连续几周达标算「可以放手」', 'Weeks in a row on target = ready to let go')}</span><span style={row}>{num('streak', 2, 12, 'coach-rule-streak')}{t('周', 'weeks')}</span>
        <span>{t('连续几周没有改善算「没进步」', 'Weeks in a row without improvement = no progress')}</span><span style={row}>{num('stall', 2, 12, 'coach-rule-stall')}{t('周', 'weeks')}</span>
        <span>{t('每周几提醒带教人填本周记录', 'Remind the mentor to record on')}</span>
        <span style={row}>
          <select className="in sm" value={v.remindDay} data-testid="coach-rule-day" onChange={(e) => setV({ ...v, remindDay: Number(e.target.value) })}>
            {WEEKDAY.map((w, i) => <option key={i} value={i}>{lang === 'zh' ? w[0] : w[1]}</option>)}
          </select>
          <span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{t('从这一天到周日，还没填的人列在带教人的待办里', 'From this day to Sunday, people without a record are listed in the mentor’s to-dos')}</span>
        </span>
      </div>
      <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 12 }} data-testid="coach-rule-text">{t('现在的标准：', 'Current standard: ')}{readyRuleText(v, lang)}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn-navy" data-testid="coach-rules-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => setV(DEFAULT_COACH_RULES)} data-testid="coach-rules-default">{t('载入出厂默认', 'Load defaults')}</button>
      </div>
    </div>
  );
}

/* ── 单看一个人(没有权限时什么都不显示)── */
export function useCoachPerson(user: string | null) {
  const [d, setD] = useState<{ rules: CoachRules; week: string; person: CoachPerson } | null>(null);
  useEffect(() => {
    let alive = true;
    setD(null);
    if (!user) return;
    fetch(`/api/coach?user=${encodeURIComponent(user)}`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive && j?.person) setD(j); }).catch(() => {});
    return () => { alive = false; };
  }, [user]);
  return d;
}
/* 出关考核评审页:看这个人的 4 张图(弹窗,只读) */
export function CoachPeek({ user }: { user: string }) {
  const { t } = useLang();
  const d = useCoachPerson(user);
  const [open, setOpen] = useState(false);
  if (!d) return null;
  return (
    <>
      <button className="btn-line sm" data-testid="coach-peek" onClick={() => setOpen(true)}>📈 {t('每周带教的 4 张趋势图', 'Weekly coaching trends')}</button>
      {open && (
        <div className="overlay" data-testid="coach-peek-modal" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="modal" style={{ maxWidth: 860 }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', marginBottom: 10 }}>
              <h2 style={{ margin: 0, fontSize: 16 }}>{user} · {t('每周带教', 'Weekly coaching')}</h2>
              <div style={{ flex: 1 }} />
              <button className="btn-line sm" onClick={() => setOpen(false)}>{t('关闭', 'Close')}</button>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 10 }}>
              {d.person.weeks.length ? t(`共 ${d.person.weeks.length} 周记录`, `${d.person.weeks.length} week(s) recorded`) : t('带教人还没有记过', 'Nothing recorded yet')}
              {d.person.focus ? ` · ${t('这周只改一件事：', 'This week: ')}${d.person.focus.text}` : ''}
            </div>
            <CoachCharts weeks={d.person.weeks} rules={d.rules} until={d.week} />
          </div>
        </div>
      )}
    </>
  );
}
/* KPI 每月一对一:这个人这个月定的「下周只改一件事」(只读,给当月改进项做参考) */
export function CoachMonthNexts({ user, month }: { user: string; month: string }) {
  const { t } = useLang();
  const d = useCoachPerson(user);
  if (!d || (!d.person.listed && !d.person.weeks.length)) return null;
  const list = nextsOfMonth(d.person.weeks, month);
  return (
    <div style={{ marginTop: 8, padding: '8px 12px', background: '#faf8f4', borderRadius: 8, fontSize: 12.5 }} data-testid="kq-coach-nexts" data-n={list.length}>
      <div style={{ fontWeight: 600, color: 'var(--navy900)' }}>{t(`每周带教 · ${month} 定过的「下周只改一件事」`, `Weekly coaching · “one thing to change” set in ${month}`)}
        <span style={{ fontWeight: 400, color: 'var(--text2)', marginLeft: 6 }}>{t('只读，给当月改进项做参考', 'read-only, for reference')}</span></div>
      {list.length
        ? list.map((x) => <div key={x.week} data-testid="kq-coach-next" style={{ marginTop: 3 }}><span className="tnum" style={{ color: 'var(--text2)', marginRight: 8 }}>{mdOf(x.week)}</span>{x.text}</div>)
        : <div style={{ color: 'var(--text2)', marginTop: 3 }}>{t('这个月还没有', 'None this month')}</div>}
    </div>
  );
}
