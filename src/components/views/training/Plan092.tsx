'use client';

/* ===== REQ-092 · 个人计划(按周) =====
   - PlanBlock   一个人的计划:现在的那一份(草稿 / 进行中)+ 历史计划。
                 学员(我的培训最上面):只读,草稿写着「计划还没定稿」;
                 带教人 / PD / BD(待我评估,选中一个人以后):建草稿、自动排一版、把「可以排的」放进某一周、挪、去掉;
                 定稿、定稿以后加减和改学习期只有 PD / BD(按钮按接口给的 can 显示,接口那边再判一次)。
   - PlanNotice  「我的培训」里:我的计划定稿了 / 被改动了,点「知道了」消失。
   - PlanTodos   「我的待办」里同一条提醒(只在平台内)。
   格子:列 = 第 1 周 … 第 N 周,行 = 业务关 / 管理模块 / 技能模块 / 补训(REQ-095)/ 额外内容 / 1 对 1(固定显示,不记完成)/ 出关考核。
   补训(REQ-095)不存在计划的项里:评估人确认以后排进下一周,可以挪(带教人、PD / BD),不能从这里去掉(完成靠再评,或 PD / BD 写原因关掉);
   还没排进哪一周的在格子上面的「待补训」里。
   完成没完成是从关卡、模块、课程、额外内容现算的,这里没有手动勾的地方。落后只是提醒,不挡任何东西。
   REQ-098:格子最上面多一行「改进项」(每月 1 对 1 定的那一句,落在那个月的各周上;没有计划时显示在这一块顶上);
   KPI 建议补训 / 改进项带进来的管理模块标「来自 KPI」「来自改进项」;没有定稿计划时这些模块在「待补训」里(有草稿时可以点一下排进某一周)。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { DAY } from '@/lib/train';
import { KIND_ROWS, PLAN_WEEKS, TEAM_ROW, weekStart, type PlanAvail, type PlanCell, type PlanKind, type PlanView } from '@/lib/plan092';
import { localDay } from '@/lib/localDate';
import { fixCellId, fixIdOfCell } from '@/lib/fix095';
import { FROM_TEXT, RESULT_TEXT, improveSpans, improveTop, monthOf, type Improve } from '@/lib/kpi098';
import { fmtDay, type Bundle } from './shared';
import { useMine } from '../../mine096';

const GREEN = '#0f6a48', RED = '#98342b', AMBER = '#a8690b', BLUE = '#2c5aa0';
type Run = (b: Record<string, unknown>) => Promise<boolean>;
type Pick = { type: 'item'; id: number } | { type: 'avail'; kind: PlanKind; ref: string };
export interface PlanPair { cur: PlanView | null; past: PlanView[] }

const md = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
const noteText = (n: PlanCell['note'], t: (zh: string, en: string) => string, live: boolean) =>
  (n === 'open' ? (live ? t('还没开给他', 'not opened yet') : t('定稿时开', 'opens on finalise')) : n === 'roster' ? (live ? t('还不在名单里', 'not on the list yet') : t('定稿时进名单', 'joins the list on finalise')) : '');

function Chip({ c, picked, onPick, canDrag }: { c: PlanCell; picked: boolean; onPick?: () => void; canDrag: boolean }) {
  const { lang, t } = useLang();
  const [bg, fg, bd] = c.done ? ['#e6f2ec', GREEN, '#bfe0d0'] : c.late > 0 ? ['#fdecea', RED, '#f3c4be'] : c.gone || c.absent ? ['#f1efea', '#8A8478', 'var(--border)'] : ['#fff', 'var(--text)', 'var(--border)'];
  /* REQ-099:团队培训那一行已经写着「团队培训」,格子里只写内容 */
  const label = c.kind === 'team' ? (lang === 'zh' ? c.zh : c.en || c.zh).replace(/^(团队培训:|Team training: )/, '') : lang === 'zh' ? c.zh : c.en || c.zh;
  return (
    <div data-testid="plan-chip" data-kind={c.kind} data-ref={c.ref} data-week={c.week} data-done={c.done ? '1' : '0'} data-late={c.late} data-id={c.id} data-absent={c.absent ? '1' : '0'}
      draggable={canDrag} onDragStart={canDrag ? (e) => { e.dataTransfer.setData('text/plain', String(c.id)); onPick?.(); } : undefined}
      onClick={onPick} role={onPick ? 'button' : undefined}
      style={{ padding: '5px 8px', borderRadius: 8, fontSize: 12, lineHeight: 1.35, background: bg, color: fg, border: picked ? '2px solid var(--navy900)' : `1px solid ${bd}`, cursor: onPick ? 'pointer' : 'default', textDecoration: c.gone ? 'line-through' : undefined }}>
      {c.done ? '✓ ' : ''}{label}
      {c.kind === 'team' && c.done && <div style={{ fontSize: 10.5, fontWeight: 600 }} data-testid="plan-team-attended">{t('参加了', 'Attended')}</div>}
      {c.absent && <div style={{ fontSize: 10.5, fontWeight: 700, color: AMBER }} data-testid="plan-team-absent" title={t('不算落后;带教人可以另外安排', 'Not counted as behind — the mentor can arrange a catch-up')}>{t('没参加', 'Did not attend')}</div>}
      {c.late > 0 && <div style={{ fontSize: 11, fontWeight: 700 }} data-testid="plan-late">{t(`落后 ${c.late} 周`, `${c.late} week${c.late > 1 ? 's' : ''} behind`)}</div>}
      {c.from && <div style={{ fontSize: 10.5, color: BLUE, fontWeight: 600 }} data-testid="plan-from" data-from={c.from}>{t(FROM_TEXT[c.from].zh, FROM_TEXT[c.from].en)}</div>}
      {c.note && <div style={{ fontSize: 10.5, color: AMBER }}>{noteText(c.note, t, false)}</div>}
      {c.gone && <div style={{ fontSize: 10.5 }}>{t('已经不存在', 'no longer exists')}</div>}
    </div>
  );
}

/* REQ-098:一条改进项(月份、一句话、对应的模块、改善了没有) */
const monthShort = (m: string, lang: 'zh' | 'en') => (lang === 'zh' ? `${Number(m.slice(5))} 月` : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1]);
function ImproveChip({ x }: { x: Improve }) {
  const { lang, t } = useLang();
  return (
    <div data-testid="plan-improve" data-month={x.month} data-mod={x.mod} data-result={x.result} style={{ padding: '5px 8px', borderRadius: 8, fontSize: 12, lineHeight: 1.4, background: '#f3f7fd', border: '1px solid #cfdcf0', color: 'var(--text)' }}>
      <b style={{ color: BLUE }}>{monthShort(x.month, lang)}</b> · {x.item}
      {x.mod && <span className="badge" style={{ marginLeft: 6, background: '#e8eff9', color: BLUE }}>{x.mod} {lang === 'zh' ? x.modZh : x.modEn || x.modZh}</span>}
      {x.result && <span className="badge" style={{ marginLeft: 6, background: x.result === 'yes' ? '#e6f2ec' : '#fdf3e3', color: x.result === 'yes' ? GREEN : AMBER }}>{t(RESULT_TEXT[x.result].zh, RESULT_TEXT[x.result].en)}</span>}
    </div>
  );
}

/* 一张按周的格子(只读或可排) */
function Grid({ p, pick, setPick, onDropWeek, improve = [] }: { p: PlanView; pick: Pick | null; setPick?: (x: Pick | null) => void; onDropWeek?: (week: number) => void; improve?: Improve[] }) {
  const { lang, t } = useLang();
  const weeks = Array.from({ length: p.weeks }, (_, i) => i + 1);
  const live = p.status === 'active';
  /* REQ-099:「团队培训」一行只在有场次落在这份计划里时才画(场次是团队培训规划那边排的,这里不能挪) */
  /* REQ-107:工程师的计划 —— 排的是关 E1 – E3(ref 以 eng. 开头)和转正,行名跟着换 */
  const engPlan = p.cells.some((c) => c.kind === 'stage' && c.ref.startsWith('eng.'));
  const base = KIND_ROWS.filter((r) => r.kind !== 'exit' || p.novice || p.cells.some((c) => c.kind === 'exit'))
    .map((r) => (!engPlan ? r : r.kind === 'stage' ? { ...r, zh: '工程师的关', en: 'Engineer stages' } : r.kind === 'exit' ? { ...r, zh: '转正', en: 'Confirmation' } : r));
  const at = base.findIndex((r) => r.kind === 'skill') + 1;
  const rows: { kind: PlanCell['kind']; zh: string; en: string }[] = p.cells.some((c) => c.kind === 'team') ? [...base.slice(0, at), TEAM_ROW, ...base.slice(at)] : base;
  const canPickItem = (c: PlanCell) => !!setPick && p.can.move && c.kind !== 'extra' && c.kind !== 'exit' && c.kind !== 'team' && !(c.kind === 'fix' && c.done);   // REQ-095:补训可以挪;已经完成的不用挪了
  const head: React.CSSProperties = { position: 'sticky', left: 0, background: '#faf9f6', zIndex: 1, textAlign: 'left', padding: '8px 10px', fontSize: 12, fontWeight: 700, color: 'var(--navy900)', borderTop: '1px solid var(--row-line)', whiteSpace: 'nowrap', verticalAlign: 'top' };
  const colBg = (w: number) => (live && w === p.week ? '#f3f7fd' : live && w < p.week ? '#fbfaf8' : '#fff');
  const drop = (w: number) => (onDropWeek && pick ? {
    onClick: () => onDropWeek(w), onDragOver: (e: React.DragEvent) => e.preventDefault(), onDrop: (e: React.DragEvent) => { e.preventDefault(); onDropWeek(w); },
  } : onDropWeek ? { onDragOver: (e: React.DragEvent) => e.preventDefault(), onDrop: (e: React.DragEvent) => { e.preventDefault(); onDropWeek(w); } } : {});
  const one = (
    <tr key="1on1" data-testid="plan-row" data-kind="1on1">
      <th style={head}>{t('1 对 1', '1-on-1')}<div style={{ fontSize: 10.5, fontWeight: 400, color: 'var(--text2)' }}>{t('每周一次,不记完成', 'weekly, not tracked')}</div></th>
      {weeks.map((w) => <td key={w} style={{ padding: 6, borderTop: '1px solid var(--row-line)', borderLeft: '1px solid var(--row-line)', background: colBg(w), fontSize: 11.5, color: 'var(--text2)' }} data-testid="plan-1on1">{t('1 对 1', '1-on-1')}</td>)}
    </tr>
  );
  return (
    <div style={{ overflowX: 'auto' }} data-testid="plan-grid" data-plan={p.id}>
      <table style={{ borderCollapse: 'collapse', minWidth: 100 + p.weeks * 112, width: '100%' }}>
        <thead>
          <tr>
            <th style={{ ...head, borderTop: 'none', minWidth: 92 }} />
            {weeks.map((w) => (
              <th key={w} data-testid="plan-col" data-week={w} data-now={live && w === p.week ? '1' : '0'} {...drop(w)}
                style={{ padding: '8px 8px', fontSize: 12, textAlign: 'left', minWidth: 112, borderLeft: '1px solid var(--row-line)', background: colBg(w), cursor: onDropWeek && pick ? 'copy' : undefined, color: 'var(--navy900)' }}>
                {t(`第 ${w} 周`, `Week ${w}`)}{live && w === p.week ? <span className="badge" style={{ marginLeft: 6, background: '#dbe7f7', color: '#1f4e8c' }}>{t('本周', 'now')}</span> : null}
                <div style={{ fontSize: 10.5, fontWeight: 400, color: 'var(--text2)' }}>{md(weekStart(p.start, w))} – {md(weekStart(p.start, w) + 6 * DAY)}</div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* REQ-098:改进项 —— 落在那个月的各周上(一周算哪个月看周四);这份计划的周数里没有改进项就不画这一行 */}
          {(() => {
            const spans = improveSpans(p.start, p.weeks, improve.map((x) => x.month));
            if (!spans.length) return null;
            const tds: React.ReactNode[] = [];
            for (let w = 1; w <= p.weeks; w++) {
              const sp = spans.find((x) => x.from === w);
              if (sp) {
                const x = improve.find((i) => i.month === sp.month)!;
                tds.push(<td key={w} colSpan={sp.to - sp.from + 1} data-testid="plan-improve-cell" data-from={sp.from} data-to={sp.to} data-month={sp.month} style={{ padding: 6, borderTop: '1px solid var(--row-line)', borderLeft: '1px solid var(--row-line)', verticalAlign: 'top' }}><ImproveChip x={x} /></td>);
                w = sp.to;
              } else tds.push(<td key={w} style={{ padding: 6, borderTop: '1px solid var(--row-line)', borderLeft: '1px solid var(--row-line)', background: colBg(w) }} />);
            }
            return (
              <tr key="improve" data-testid="plan-row" data-kind="improve">
                <th style={head}>{t('改进项', 'Improvement item')}<div style={{ fontSize: 10.5, fontWeight: 400, color: 'var(--text2)' }}>{t('每月 1 对 1 定的', 'from the monthly 1-on-1')}</div></th>
                {tds}
              </tr>
            );
          })()}
          {rows.flatMap((r) => {
            const tr = (
              <tr key={r.kind} data-testid="plan-row" data-kind={r.kind}>
                <th style={head}>{lang === 'zh' ? r.zh : r.en}{r.kind === 'team' && <div style={{ fontSize: 10.5, fontWeight: 400, color: 'var(--text2)' }}>{t('团队培训规划里排的', 'from Team training')}</div>}</th>
                {weeks.map((w) => (
                  <td key={w} data-testid="plan-cell" data-kind={r.kind} data-week={w} {...drop(w)}
                    style={{ padding: 6, borderTop: '1px solid var(--row-line)', borderLeft: '1px solid var(--row-line)', background: colBg(w), verticalAlign: 'top', cursor: onDropWeek && pick ? 'copy' : undefined }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {p.cells.filter((c) => c.kind === r.kind && c.week === w).map((c) => (
                        <Chip key={c.id} c={c} picked={pick?.type === 'item' && pick.id === c.id} canDrag={canPickItem(c)}
                          onPick={canPickItem(c) ? () => setPick!(pick?.type === 'item' && pick.id === c.id ? null : { type: 'item', id: c.id }) : undefined} />
                      ))}
                    </div>
                  </td>
                ))}
              </tr>
            );
            return r.kind === 'extra' ? [tr, one] : [tr];   // 「1 对 1」排在额外内容下面、出关考核上面
          })}
        </tbody>
      </table>
    </div>
  );
}

function statusLine(p: PlanView, t: (zh: string, en: string) => string) {
  const wk = p.status !== 'active' ? '' : p.week === 0 ? t(' · 还没开始', ' · not started yet') : p.week > p.weeks ? t(` · 已经过了最后一周(第 ${p.week} 周)`, ` · past the last week (week ${p.week})`) : t(` · 现在第 ${p.week} 周`, ` · now in week ${p.week}`);
  return t(`${p.startDay}(周一)开始 · 共 ${p.weeks} 周${wk}`, `Starts Mon ${p.startDay} · ${p.weeks} weeks${wk}`);
}
const endText = (p: PlanView, t: (zh: string, en: string) => string) => ({
  exit: t('出关(转正)时自动结束', 'ended automatically on confirmation'), prob: t('试用结束时自动结束', 'ended automatically when the probation ended'),
  manual: t(`${p.endedBy} 结束`, `ended by ${p.endedBy}`),
} as Record<string, string>)[p.endReason] || '';

export function PlanBlock({ user, data, b, run, mine }: { user: string; data: PlanPair | undefined; b: Bundle; run: Run; mine?: boolean }) {
  const { lang, t } = useLang();
  const p = data?.cur || null, past = data?.past || [];
  const canCreate = !mine && (b.me.admin || b.me.mentees.includes(user));
  const [start, setStart] = useState(localDay());
  const [weeks, setWeeks] = useState(PLAN_WEEKS.def);
  const [pick, setPick] = useState<Pick | null>(null);
  const [setOpen, setSetOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [pastOpen, setPastOpen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPick(null); setSetOpen(false); setLogOpen(false); setPastOpen(null); }, [user, p?.id]);
  const go = async (body: Record<string, unknown>) => { if (busy) return false; setBusy(true); const ok = await run(body); setBusy(false); return ok; };
  const okWeeks = Number.isInteger(weeks) && weeks >= PLAN_WEEKS.min && weeks <= PLAN_WEEKS.max;
  /* REQ-095:已经加了、还没排进哪一周的补训(没有计划时也列出来) */
  const waiting = ((mine ? b.fix?.mine : b.fix?.people?.[user]) || []).filter((f) => f.status === 'open' && f.week == null);
  /* REQ-098:改进项;来自 KPI / 改进项、还没排进计划的模块 */
  const k98 = (mine ? b.k98?.mine : b.k98?.people?.[user]) || { improve: [], wait: [] };
  const topImprove = !p ? improveTop(k98.improve, monthOf(Date.now())) : [];
  const picked = p && pick ? (pick.type === 'item' ? p.cells.find((c) => c.id === pick.id) || waiting.map((f) => ({ zh: f.zh, en: f.en })).find((_, i) => fixCellId(waiting[i].id) === pick.id) : p.avail.find((a) => a.kind === pick.kind && a.ref === pick.ref)) : null;
  const dropWeek = async (w: number) => {
    if (!p || !pick) return;
    const fix = pick.type === 'item' ? fixIdOfCell(pick.id) : null;   // REQ-095:补训的格子存在补训项自己身上
    const ok = fix != null ? await go({ op: 'fixPlace', id: fix, week: w })
      : pick.type === 'item' ? await go({ op: 'planMove', plan: p.id, item: pick.id, week: w }) : await go({ op: 'planAdd', plan: p.id, kind: pick.kind, ref: pick.ref, week: w });
    if (ok) setPick(null);
  };
  const interactive = !!p && (p.can.move || p.can.edit);
  const waitStrip = (waiting.length > 0 || k98.wait.length > 0) && (
    <div data-testid="plan-wait" style={{ padding: '8px 18px', background: '#f3f7fd', borderTop: '1px solid var(--row-line)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
      <b style={{ color: 'var(--navy900)' }}>🩹 {t('待补训', 'Remedial — waiting')}</b>
      <span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{!p ? t('还没有计划;建了计划以后可以排进某一周', 'No plan yet; these can be placed in a week once there is one')
        : interactive && p.can.move ? t('还没排进哪一周:点一条,再点格子里的某一周', 'Not placed in a week yet: click one, then a week in the grid') : t('还没排进哪一周', 'Not placed in a week yet')}</span>
      {waiting.map((f) => {
        const id = fixCellId(f.id), can = interactive && !!p?.can.move, on = pick?.type === 'item' && pick.id === id;
        return (
          <div key={f.id} role={can ? 'button' : undefined} data-testid="plan-wait-chip" data-id={f.id} onClick={can ? () => setPick(on ? null : { type: 'item', id }) : undefined}
            style={{ padding: '5px 8px', borderRadius: 8, fontSize: 12, background: '#fff', cursor: can ? 'pointer' : 'default', border: on ? '2px solid var(--navy900)' : '1px dashed var(--border)' }}>{lang === 'zh' ? f.zh : f.en || f.zh}</div>
        );
      })}
      {/* REQ-098:KPI 建议补训 / 改进项开的模块,还没排进计划 —— 就是「可以排的」里的那个模块,有草稿(或 PD / BD 对着定稿的计划)时点一下再点某一周 */}
      {k98.wait.map((m) => {
        const can = !!p && p.can.edit && p.avail.some((a) => a.kind === 'mod' && a.ref === m.id), on = pick?.type === 'avail' && pick.kind === 'mod' && pick.ref === m.id;
        return (
          <div key={`k${m.id}`} role={can ? 'button' : undefined} data-testid="plan-wait-kpi" data-id={m.id} data-from={m.from} onClick={can ? () => setPick(on ? null : { type: 'avail', kind: 'mod', ref: m.id }) : undefined}
            style={{ padding: '5px 8px', borderRadius: 8, fontSize: 12, background: '#fff', cursor: can ? 'pointer' : 'default', border: on ? '2px solid var(--navy900)' : '1px dashed var(--border)' }}>
            {m.id} {lang === 'zh' ? m.zh : m.en || m.zh} <span style={{ fontSize: 10.5, color: BLUE, fontWeight: 600 }}>· {t(FROM_TEXT[m.from].zh, FROM_TEXT[m.from].en)}</span>
          </div>
        );
      })}
    </div>
  );
  const groups = (list: PlanAvail[]) => {
    const eng = list.some((a) => a.kind === 'stage' && a.ref.startsWith('eng.'));   // REQ-107
    return KIND_ROWS.map((r) => ({ r: !eng ? r : r.kind === 'stage' ? { ...r, zh: '工程师的关', en: 'Engineer stages' } : r.kind === 'exit' ? { ...r, zh: '转正', en: 'Confirmation' } : r, items: list.filter((a) => a.kind === r.kind) })).filter((g) => g.items.length);
  };
  const weekField = (v: number, on: (n: number) => void, tid: string) => (
    <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}>{t('学习期', 'Learning period')}
      <input className="in sm" type="number" min={PLAN_WEEKS.min} max={PLAN_WEEKS.max} style={{ width: 64 }} value={Number.isFinite(v) ? v : ''} onChange={(e) => on(Math.round(Number(e.target.value)))} data-testid={tid} />
      {t(`周(${PLAN_WEEKS.min} – ${PLAN_WEEKS.max})`, `weeks (${PLAN_WEEKS.min} – ${PLAN_WEEKS.max})`)}
    </label>
  );

  return (
    <div className="panel clip" data-testid="plan-block" data-user={user} data-status={p?.status || 'none'}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{mine ? t('我的个人计划', 'My personal plan') : t('个人计划', 'Personal plan')}</span>
        {p && <span className="badge" data-testid="plan-status" style={p.status === 'draft' ? { background: '#fbf0dc', color: AMBER } : { background: '#e6f2ec', color: GREEN }}>{p.status === 'draft' ? t('草稿 · 还没定稿', 'Draft · not finalised') : t('进行中', 'In progress')}</span>}
        {p && <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="plan-weeks-text">{statusLine(p, t)}</span>}
        <span style={{ flex: 1 }} />
        {p && p.status === 'draft' && p.can.edit && <button className="btn-line sm" disabled={busy} data-testid="plan-auto" onClick={() => { if (!p.cells.some((c) => c.kind !== 'extra' && c.kind !== 'exit' && c.kind !== 'fix') || confirm(t('按现在的情况重新排一版?现在排的会被替换。', 'Arrange again from the current situation? The current arrangement will be replaced.'))) go({ op: 'planAuto', plan: p.id }); }}>⚙ {t('按现在的情况自动排一版', 'Arrange automatically')}</button>}
        {p?.can.edit && <button className="btn-line sm" data-testid="plan-set-open" onClick={() => { setSetOpen(!setOpen); setStart(p.startDay); setWeeks(p.weeks); }}>{t('改开始日期 / 学习期', 'Change start / length')}</button>}
        {p?.can.final && <button className="btn-navy sm" disabled={busy} data-testid="plan-final" onClick={() => { if (confirm(t(`定稿 ${user} 的计划?定稿后他会收到提醒;计划里还没开的模块会开给他、还不在名单里的技能模块会把他加进名单。`, `Finalise ${user}'s plan? They will be notified; modules in the plan that are not open yet will be opened for them, and they will be added to the list of any skill module in the plan.`))) go({ op: 'planFinal', plan: p.id }); }}>✓ {t('定稿', 'Finalise')}</button>}
        {p?.can.end && <button className="btn-line sm danger" disabled={busy} data-testid="plan-end" onClick={() => { if (confirm(p.status === 'draft' ? t('放弃这份草稿?', 'Discard this draft?') : t(`结束 ${user} 的这份计划?结束后进「历史计划」,可以再建新的。`, `End ${user}'s plan? It moves to Past plans and a new one can be created.`))) go({ op: 'planEnd', plan: p.id }); }}>{p.status === 'draft' ? t('放弃草稿', 'Discard draft') : t('结束这份计划', 'End this plan')}</button>}
      </div>

      {!p && topImprove.length > 0 && (
        <div data-testid="plan-improve-top" style={{ padding: '10px 18px', background: '#f8fafd', borderBottom: '1px solid var(--row-line)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }}>
          <b style={{ color: 'var(--navy900)' }}>{t('改进项', 'Improvement item')}</b>
          <span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{t('每月 1 对 1 定的', 'from the monthly 1-on-1')}</span>
          {topImprove.map((x) => <ImproveChip key={x.month} x={x} />)}
        </div>
      )}
      {!p && (
        <div style={{ padding: '14px 18px', fontSize: 13 }} data-testid="plan-none">
          <div style={{ color: 'var(--text2)' }}>{mine ? t('还没有计划。带教人或 PD / BD 给你排了以后会显示在这里。', 'No plan yet. It appears here once your mentor or PD / BD has arranged one.') : t('还没有计划。', 'No plan yet.')}</div>
          {canCreate && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
              <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}>{t('从哪一周开始', 'Starting week')}
                <input className="in sm" type="date" value={start} onChange={(e) => setStart(e.target.value)} data-testid="plan-start" /></label>
              {weekField(weeks, setWeeks, 'plan-weeks')}
              <button className="btn-line sm" disabled={!okWeeks || busy} data-testid="plan-create" onClick={() => go({ op: 'planCreate', user, start, weeks })}>＋ {t('建计划(空的草稿)', 'Create a plan (empty draft)')}</button>
              <button className="btn-navy sm" disabled={!okWeeks || busy} data-testid="plan-create-auto" onClick={() => go({ op: 'planCreate', user, start, weeks, auto: true })}>⚙ {t('建计划并按现在的情况自动排一版', 'Create and arrange automatically')}</button>
              <span style={{ fontSize: 11.5, color: 'var(--text2)', flexBasis: '100%' }}>{t('选哪一天都从那一周的周一算。建出来的是草稿,PD / BD 定稿后才生效;定稿前这个人的学习期、提醒照旧。', 'Any date counts from the Monday of that week. This creates a draft; it only takes effect once PD / BD finalise it — until then the learning period and reminders stay as they are.')}</span>
            </div>
          )}
        </div>
      )}

      {!p && waitStrip}

      {p && (
        <>
          {mine && p.status === 'draft' && <div style={{ padding: '10px 18px', background: '#fbf3e6', color: '#8a5a08', fontSize: 12.5 }} data-testid="plan-draft-note">📝 {t('计划还没定稿 —— 下面是草稿,定稿前可能还会改。定稿后你会在「我的待办」里收到一条提醒。', 'The plan is not finalised yet — below is a draft that may still change. You will get a note under My tasks once it is finalised.')}</div>}
          <div style={{ padding: '8px 18px', fontSize: 11.5, color: 'var(--text2)' }} data-testid="plan-meta">
            {t(`${p.createdBy} 建于 ${fmtDay(p.createdAt)}`, `Created by ${p.createdBy} on ${fmtDay(p.createdAt)}`)}{p.finalAt ? t(` · ${p.finalBy} 定稿于 ${fmtDay(p.finalAt)}`, ` · finalised by ${p.finalBy} on ${fmtDay(p.finalAt)}`) : ''}
            {' · '}{t('完成与否自动算;落后只是提醒,不挡任何关卡。', 'Completion is worked out automatically; being behind is only a reminder and blocks nothing.')}
            {!mine && p.status === 'active' && !p.can.edit && p.can.move ? ` ${t('定稿后你可以把一项挪到别的周;加减项、改学习期请找 PD / BD。', 'After finalising you may move an item to another week; ask PD / BD to add or remove items or change the length.')}${p.can.end ? '' : t('新人的计划出关时自动结束,提前结束也请找 PD / BD。', ' A new joiner’s plan ends automatically on confirmation; ask PD / BD to end it earlier.')}` : ''}
          </div>
          {setOpen && p.can.edit && (
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '8px 18px', background: '#faf9f6' }} data-testid="plan-set">
              <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center' }}>{t('开始日期', 'Start date')}<input className="in sm" type="date" value={start} onChange={(e) => setStart(e.target.value)} data-testid="plan-set-start" /></label>
              {weekField(weeks, setWeeks, 'plan-set-weeks')}
              <button className="btn-navy sm" disabled={!okWeeks || busy} data-testid="plan-set-ok" onClick={async () => { if (await go({ op: 'planSet', plan: p.id, start, weeks })) setSetOpen(false); }}>{t('保存', 'Save')}</button>
              <button className="btn-line sm" onClick={() => setSetOpen(false)}>{t('取消', 'Cancel')}</button>
              <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('学习期改短了,排在后面的项会挪到新的最后一周;出关考核永远在最后一周。', 'If the period gets shorter, later items move to the new last week; the exit assessment always sits in the last week.')}</span>
            </div>
          )}
          {interactive && pick && picked && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '8px 18px', background: '#eef4fc', fontSize: 12.5 }} data-testid="plan-pick">
              <b>{lang === 'zh' ? picked.zh : picked.en || picked.zh}</b>
              <span>{pick.type === 'item' ? t('—— 点格子里的某一周把它挪过去,或者选:', '— click a week in the grid to move it there, or choose:') : t('—— 点格子里的某一周把它放进去,或者选:', '— click a week in the grid to place it, or choose:')}</span>
              <select className="in sm" value="" onChange={(e) => { if (e.target.value) dropWeek(Number(e.target.value)); }} data-testid="plan-pick-week">
                <option value="">{t('— 第几周 —', '— week —')}</option>
                {Array.from({ length: p.weeks }, (_, i) => i + 1).map((w) => <option key={w} value={w}>{t(`第 ${w} 周`, `Week ${w}`)}</option>)}
              </select>
              {pick.type === 'item' && fixIdOfCell(pick.id) != null && <span style={{ color: 'var(--text2)' }} data-testid="plan-pick-fix">{t('补训完成靠再评;不用补了请 PD / BD 在「管理行为评分与补训」里写原因关掉。', 'A remedial item completes on re-assessment; if it is no longer needed, PD / BD close it with a reason under “Management behaviour and remedial items”.')}</span>}
              {pick.type === 'item' && fixIdOfCell(pick.id) == null && p.can.edit && <button className="btn-line sm danger" disabled={busy} data-testid="plan-pick-del" onClick={async () => { if (await go({ op: 'planDel', plan: p.id, item: pick.id })) setPick(null); }}>{t('从计划里去掉', 'Remove from the plan')}</button>}
              <button className="btn-line sm" onClick={() => setPick(null)}>{t('取消', 'Cancel')}</button>
            </div>
          )}
          {waitStrip}
          <div style={{ display: 'flex', gap: 0, alignItems: 'stretch', flexWrap: 'wrap', borderTop: '1px solid var(--row-line)' }}>
            {p.can.edit && (
              <div style={{ flex: '0 0 196px', maxWidth: '100%', padding: '10px 12px', borderRight: '1px solid var(--row-line)', background: '#faf9f6' }} data-testid="plan-avail-box">
                <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy900)', marginBottom: 6 }}>{t('可以排的', 'Available to schedule')}</div>
                {p.avail.length === 0 && <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('没有了:还没过的都排进去了。', 'Nothing left: everything not yet passed is scheduled.')}</div>}
                {groups(p.avail).map((g) => (
                  <div key={g.r.kind} style={{ marginBottom: 8 }}>
                    <div style={{ fontSize: 11, color: 'var(--text2)', marginBottom: 3 }}>{lang === 'zh' ? g.r.zh : g.r.en}</div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {g.items.map((a) => {
                        const on = pick?.type === 'avail' && pick.kind === a.kind && pick.ref === a.ref;
                        return (
                          <div key={a.kind + a.ref} role="button" data-testid="plan-avail" data-kind={a.kind} data-ref={a.ref} draggable
                            onDragStart={(e) => { e.dataTransfer.setData('text/plain', `${a.kind}:${a.ref}`); setPick({ type: 'avail', kind: a.kind, ref: a.ref }); }}
                            onClick={() => setPick(on ? null : { type: 'avail', kind: a.kind, ref: a.ref })}
                            style={{ padding: '5px 8px', borderRadius: 8, fontSize: 12, background: '#fff', cursor: 'pointer', border: on ? '2px solid var(--navy900)' : '1px dashed var(--border)' }}>
                            {lang === 'zh' ? a.zh : a.en || a.zh}
                            {a.note && <div style={{ fontSize: 10.5, color: AMBER }}>{noteText(a.note, t, p.status === 'active')}{p.status === 'active' ? t(',排进来就开 / 进名单', ' — scheduling it opens it / adds them to the list') : ''}</div>}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
                <div style={{ fontSize: 11, color: 'var(--text2)' }}>{t('点一项再点某一周(或者直接拖过去)。', 'Click an item, then a week (or drag it there).')}</div>
              </div>
            )}
            <div style={{ flex: 1, minWidth: 0 }}>
              <Grid p={p} pick={pick} setPick={interactive ? setPick : undefined} onDropWeek={interactive ? dropWeek : undefined} improve={k98.improve} />
            </div>
          </div>
          <div style={{ padding: '8px 18px', borderTop: '1px solid var(--row-line)' }}>
            <button className="btn-line sm" data-testid="plan-log-open" onClick={() => setLogOpen(!logOpen)}>{logOpen ? '▾' : '▸'} {t(`改动记录(${p.log.length})`, `Change log (${p.log.length})`)}</button>
            {logOpen && <LogList p={p} />}
          </div>
        </>
      )}

      {past.length > 0 && (
        <div style={{ padding: '8px 18px', borderTop: '1px solid var(--row-line)' }} data-testid="plan-past-box">
          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy900)', marginBottom: 4 }}>{t(`历史计划(${past.length})`, `Past plans (${past.length})`)}<span style={{ fontWeight: 400, color: 'var(--text2)' }}> · {t('只读', 'read-only')}</span></div>
          {past.map((h) => (
            <div key={h.id} data-testid="plan-past" data-id={h.id} data-reason={h.endReason}>
              <button className="btn-line sm" style={{ margin: '3px 0' }} data-testid="plan-past-open" onClick={() => setPastOpen(pastOpen === h.id ? null : h.id)}>
                {pastOpen === h.id ? '▾' : '▸'} {t(`${h.startDay} 开始 · 共 ${h.weeks} 周 · ${fmtDay(h.endedAt)} ${endText(h, t)} · 完成 ${h.cells.filter((c) => c.done).length} / ${h.cells.length} 项`, `Started ${h.startDay} · ${h.weeks} weeks · ${fmtDay(h.endedAt)} ${endText(h, t)} · ${h.cells.filter((c) => c.done).length} / ${h.cells.length} items done`)}
              </button>
              {pastOpen === h.id && <><Grid p={h} pick={null} improve={k98.improve} /><LogList p={h} /></>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LogList({ p }: { p: PlanView }) {
  const { lang } = useLang();
  return (
    <div style={{ marginTop: 6, fontSize: 12 }} data-testid="plan-log">
      {p.log.map((l) => (
        <div key={l.id} data-testid="plan-log-row" data-by={l.by} style={{ display: 'flex', gap: 10, padding: '4px 0', borderTop: '1px solid var(--row-line)' }}>
          <span style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>{new Date(l.at).toLocaleString()}</span>
          <b style={{ whiteSpace: 'nowrap' }}>{l.by}</b>
          <span>{lang === 'zh' ? l.zh : l.en || l.zh}</span>
        </div>
      ))}
    </div>
  );
}

/* 「超过建议时间」里的行:定稿的计划里落后的项(只提醒) */
export function PlanLateRows({ b, onOpen }: { b: Bundle; onOpen: (user: string) => void }) {
  const { lang, t } = useLang();
  return (
    <>
      {(b.planLate || []).map((o) => (
        <div key={`p${o.item}`} data-testid="overdue-plan" data-user={o.user} data-kind={o.kind} data-late={o.late} style={{ display: 'flex', gap: 10, padding: '10px 18px', borderTop: '1px solid var(--row-line)', fontSize: 13, alignItems: 'center' }}>
          <b>{o.user}</b><span>{t('个人计划', 'Personal plan')} · {t(`第 ${o.week} 周`, `week ${o.week}`)} · {o.kind === 'fix' ? t('补训 · ', 'Remedial · ') : ''}{lang === 'zh' ? o.zh : o.en || o.zh}</span>
          <div style={{ flex: 1 }} />
          <button className="btn-line sm" data-testid="overdue-plan-open" onClick={() => onOpen(o.user)}>{t('去看', 'Open')}</button>
          <span className="badge" style={{ background: '#fdecea', color: RED }}>{t(`落后 ${o.late} 周`, `${o.late} week${o.late > 1 ? 's' : ''} behind`)}</span>
        </div>
      ))}
    </>
  );
}

type Note = NonNullable<Bundle['planNote']>;
function NoteBody({ n }: { n: Note }) {
  const { lang, t } = useLang();
  return (
    <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
      <b>{n.kind === 'final' ? t(`${n.by} 把你的个人计划定稿了`, `${n.by} finalised your personal plan`) : t(`${n.by} 改了你的个人计划`, `${n.by} changed your personal plan`)}</b>
      {n.changes.length > 0 && <span style={{ color: 'var(--text2)', marginLeft: 8 }}>{n.kind === 'final' ? t('之后的改动:', 'Changes since: ') : ''}{n.changes.map((c) => (lang === 'zh' ? c.zh : c.en || c.zh)).join(lang === 'zh' ? ';' : '; ')}</span>}
    </div>
  );
}

/* 「我的培训」:计划定稿 / 被改动的提醒(和「我的待办」里是同一条) */
export function PlanNotice({ b, run }: { b: Bundle; run: Run }) {
  const { t } = useLang();
  if (!b.planNote) return null;
  return (
    <div className="panel" data-testid="plan-notice" data-kind={b.planNote.kind} style={{ padding: '10px 18px', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', background: '#eef4fc', borderColor: '#cbd9ef' }}>
      <span>🗓</span><NoteBody n={b.planNote} />
      <button className="btn-line sm" data-testid="plan-notice-ack" onClick={() => run({ op: 'planAck' })}>{t('知道了', 'Got it')}</button>
    </div>
  );
}

/* 「我的待办」:同一条提醒(只在平台内,不发邮件 / 微信) */
export function PlanTodos() {
  const mine = useMine();   // REQ-096:有成长档案的人 = 「我的成长」里的「个人计划」
  const { t } = useLang();
  const [n, setN] = useState<Note | null>(null);
  const load = useCallback(() => { fetch('/api/train-plan').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setN(j.note || null); }).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);
  if (!n) return null;
  const ack = async () => {
    const r = await fetch('/api/train-plan', { method: 'POST' }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j) setN(j.note || null); else load();
  };
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#cbd9ef' }} data-testid="plan-todos">
      <div className="panel-head"><span className="panel-title">🗓 {t('我的个人计划', 'My personal plan')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{mine.has ? t('在「我的成长 → 个人计划」里随时看得到', 'Always available under My growth → Personal plan') : t('在「我的培训」最上面随时看得到', 'Always available at the top of My training')}</span></div>
      <div className="row-hover" data-testid="plan-todo" data-kind={n.kind} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
        <NoteBody n={n} />
        <button className="btn-line sm" data-testid="plan-todo-ack" onClick={ack}>{t('知道了', 'Got it')}</button>
        <button className="btn-line sm" data-testid="plan-todo-go" onClick={async () => { await ack(); mine.open('plan'); }}>{t('去看 →', 'Open →')}</button>
      </div>
    </div>
  );
}
