'use client';

/* ===== REQ-098 · KPI ↔ 培训:页面上多出来的几块 =====
   - SugList      建议补训(KPI 看板每个人那一行下面、成长档案的 KPI 块里是同一块):
                  「〈项〉N 分,低于短板线 L → 〈模块〉」+「加入计划」「这次不加」。能点的人:PD / BD、他的带教人;本人只看到「等带教人或 PD 决定」。
                  点过以后:已加入计划(排在第几周 / 在「待补训」里 / 已经过关没有加)、这次不加(PD / BD 可以撤销)。
   - MonthlyForm  KPI 看板展开一行里「每月一对一」:原来的一句话 + 选填「对应的模块」;记新的一条之前先问之前那条「改善了 / 还没有」。
   - ImproveRows  改进项的清单:月份、一句话、对应的模块、改善了没有(PD / BD 可以改)。
   - FixMapEditor 「规则设置 · KPI 规则 · 质量分」里的短板线和对应表(5 项各对应哪几个管理模块)。
   接口都是 /api/kpi-quality(服务器那边再判一次谁能做)。 */
import React, { useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { PASSED_HINT, RESULT_TEXT, askBefore, type Improve, type KpiSug, type ModHow } from '@/lib/kpi098';
import { FIXMAP_MAX_098, Q_KEYS, qName, type QKey, type QualityRules } from '@/lib/qualityRules';

const GREEN = '#2f7a5b', RED = '#b91c1c', AMBER = '#b85c1e';
const sub: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)' };
type Res = { ok: true; result: Record<string, unknown> | null; data: Record<string, unknown> } | { ok: false; error: string };
export async function post98(body: Record<string, unknown>): Promise<Res> {
  const r = await fetch('/api/kpi-quality', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, error: '网络错误 / Network error' };
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  return r.ok ? { ok: true, result: (j.result as Record<string, unknown>) || null, data: j } : { ok: false, error: (j.error as string) || '操作失败 / Failed' };
}
const md = (ms: number | null) => { if (!ms) return ''; const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };
const monthText = (m: string, lang: 'zh' | 'en') => (lang === 'zh' ? `${m.slice(0, 4)} 年 ${Number(m.slice(5))} 月` : `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`);
/* 报错是「中文 / English」一句:按语言取一半 */
const half = (m: string, lang: 'zh' | 'en') => { const i = m.indexOf(' / '); return i < 0 ? m : lang === 'zh' ? m.slice(0, i) : m.slice(i + 3); };

/* 加入计划以后每个模块去了哪里 */
function placedText(placed: { id: string; how: ModHow }[], week: number | null, t: (zh: string, en: string) => string): string {
  const ids = (h: ModHow) => placed.filter((x) => x.how === h).map((x) => x.id);
  const out: string[] = [];
  if (ids('added').length) out.push(t(`${ids('added').join('、')} 排在个人计划第 ${week} 周`, `${ids('added').join(', ')} scheduled in week ${week} of the personal plan`));
  if (ids('inplan').length) out.push(t(`${ids('inplan').join('、')} 本来就在计划里`, `${ids('inplan').join(', ')} already in the plan`));
  if (ids('queued').length) out.push(t(`${ids('queued').join('、')} 已开模块，在「待补训」里（没有定稿的个人计划）`, `${ids('queued').join(', ')} opened and waiting under “Remedial — waiting” (no finalised personal plan)`));
  if (ids('passed').length) out.push(t(`${ids('passed').join('、')} 已经过关，没有加`, `${ids('passed').join(', ')} already passed — not added`));
  if (ids('off').length) out.push(t(`${ids('off').join('、')} 已停用，没有加`, `${ids('off').join(', ')} disabled — not added`));
  return out.join(t('；', '; '));
}

/* ── 建议补训 ── */
export function SugList({ sugs, can, self, admin, onDone }: { sugs: KpiSug[]; can: boolean; self: boolean; admin: boolean; onDone: (data: Record<string, unknown>) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [busy, setBusy] = useState('');
  if (!sugs.length) return null;
  const go = async (s: KpiSug, op: 'fixAdd' | 'fixSkip' | 'fixUndo') => {
    if (busy) return;
    setBusy(`${s.item}.${op}`);
    const r = await post98({ op, quarter: s.quarter, pm: s.pm, item: s.item });
    setBusy('');
    if (!r.ok) { setToast(`⚠ ${half(r.error, lang)}`); return; }
    if (op === 'fixAdd') {
      const placed = (r.result?.placed as { id: string; how: ModHow }[]) || [];
      const live = placed.some((x) => x.how === 'added' || x.how === 'inplan' || x.how === 'queued');
      setToast(`${live ? t('已加入计划：', 'Added to the plan: ') : ''}${placedText(placed, (r.result?.week as number) ?? null, t)}${placed.some((x) => x.how === 'passed') ? ` — ${t(PASSED_HINT.zh, PASSED_HINT.en)}` : ''}`);
    } else setToast(op === 'fixSkip' ? t('这个季度这一项不再提示', 'This item will not be suggested again this quarter') : t('已撤销', 'Undone'));
    onDone(r.data);
  };
  const mods = (s: KpiSug) => s.mods.map((m) => `${m.id} ${lang === 'zh' ? m.zh : m.en || m.zh}`).join(t('、', ', '));
  return (
    <div data-testid="kq-sug" data-pm={sugs[0].pm} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {sugs.map((s) => {
        const name = qName(s.item, lang);
        const live = s.placed.some((x) => x.how === 'added' || x.how === 'inplan' || x.how === 'queued');
        return (
          <div key={s.item} data-testid="kq-sug-item" data-item={s.item} data-state={s.state} style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', fontSize: 12.5, lineHeight: 1.6 }}>
            <span className="badge" style={{ background: s.state === 'open' ? '#fdecea' : 'var(--hover-bg)', color: s.state === 'open' ? RED : 'var(--text2)', fontWeight: 700 }}>{t('建议补训', 'Suggested remedial')}</span>
            <span data-testid="kq-sug-text">
              <b>{name}</b> {t(`${s.score} 分，低于短板线 ${s.line}`, `${s.score}, below the weak-item line ${s.line}`)} → <b>{mods(s)}</b>
              <span style={sub}> · {s.quarter.replace('-', ' ')}</span>
            </span>
            {s.state === 'open' && can && (
              <>
                <button type="button" className="btn-navy sm" data-testid="kq-sug-add" disabled={!!busy} onClick={(e) => { e.stopPropagation(); go(s, 'fixAdd'); }}>{t('加入计划', 'Add to plan')}</button>
                <button type="button" className="btn-line sm" data-testid="kq-sug-skip" disabled={!!busy} onClick={(e) => { e.stopPropagation(); go(s, 'fixSkip'); }}>{t('这次不加', 'Not this time')}</button>
              </>
            )}
            {s.state === 'open' && !can && self && <span style={{ ...sub, color: AMBER }} data-testid="kq-sug-wait">{t('等带教人或 PD 决定', 'Waiting for your mentor or PD to decide')}</span>}
            {s.state === 'added' && (
              <span data-testid="kq-sug-done" style={{ color: live ? GREEN : 'var(--text2)', fontWeight: 600 }}>
                {live ? `✓ ${t('已加入计划', 'Added to the plan')}` : t('没有加', 'Nothing added')}
                <span style={{ ...sub, fontWeight: 400 }}> · {placedText(s.placed, s.week, t)} · {s.by} {md(s.at)}</span>
              </span>
            )}
            {s.state === 'added' && s.placed.some((x) => x.how === 'passed') && <span data-testid="kq-sug-hint" style={{ ...sub, color: AMBER }}>{t(PASSED_HINT.zh, PASSED_HINT.en)}</span>}
            {s.state === 'skipped' && (
              <span data-testid="kq-sug-skipped" style={sub}>{t('这次不加（本季度不再提示）', 'Not this time (no more prompts this quarter)')} · {s.by} {md(s.at)}
                {admin && !self && <button type="button" className="btn-line sm" style={{ marginLeft: 8 }} data-testid="kq-sug-undo" disabled={!!busy} onClick={(e) => { e.stopPropagation(); go(s, 'fixUndo'); }}>{t('撤销', 'Undo')}</button>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── 改进项的清单 ── */
export function ImproveRows({ list, pm, admin, month, onDone, max = 6 }: { list: Improve[]; pm: string; admin: boolean; month: string; onDone?: (data: Record<string, unknown>) => void; max?: number }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [busy, setBusy] = useState(false);
  const set = async (m: string, result: 'yes' | 'no' | '') => {
    if (busy) return;
    setBusy(true);
    const r = await post98({ op: 'monthlyResult', month: m, pm, result });
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${half(r.error, lang)}`); return; }
    setToast(t('已保存', 'Saved'));
    onDone?.(r.data);
  };
  return (
    <div data-testid="kq-improve" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
      {list.slice(0, max).map((m) => (
        <div key={m.month} data-testid="kq-improve-row" data-month={m.month} data-mod={m.mod} data-result={m.result} style={{ fontSize: 12, lineHeight: 1.6 }}>
          <b>{monthText(m.month, lang)}</b>{m.month === month ? <span style={sub}>{t('（本月）', ' (this month)')}</span> : null} · {m.item}
          {m.mod && <span className="badge" data-testid="kq-improve-mod" style={{ marginLeft: 6, background: '#e8eff9', color: '#2c5aa0' }}>{m.mod} {lang === 'zh' ? m.modZh : m.modEn || m.modZh}</span>}
          {m.result && <span className="badge" data-testid="kq-improve-result" style={{ marginLeft: 6, background: m.result === 'yes' ? '#e6f2ec' : '#fdf3e3', color: m.result === 'yes' ? GREEN : AMBER }}>{t(RESULT_TEXT[m.result].zh, RESULT_TEXT[m.result].en)}{m.resultBy ? ` · ${m.resultBy}` : ''}</span>}
          <span style={sub}> ({m.by})</span>
          {admin && onDone && m.month < month && (
            <span style={{ marginLeft: 6, whiteSpace: 'nowrap' }}>
              {(['yes', 'no'] as const).filter((x) => x !== m.result).map((x) => (
                <button key={x} type="button" className="btn-line sm" style={{ marginLeft: 4, padding: '1px 7px', fontSize: 11 }} data-testid={`kq-improve-set-${x}`} disabled={busy} onClick={() => set(m.month, x)}>{t(RESULT_TEXT[x].zh, RESULT_TEXT[x].en)}</button>
              ))}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/* ── 「每月一对一」的那一行输入(PD / BD)── */
export function MonthlyForm({ pm, month, list, mods, onDone }: { pm: string; month: string; list: Improve[]; mods: { id: string; zh: string; en: string }[]; onDone: (data: Record<string, unknown>) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const cur = list.find((m) => m.month === month) || null;
  const [item, setItem] = useState(cur?.item || '');
  const [mod, setMod] = useState(cur?.mod || '');
  const [prev, setPrev] = useState<'' | 'yes' | 'no'>('');
  const [busy, setBusy] = useState(false);
  /* 记新的一条(这个月还没有)之前,先回答之前最近的、还没回答的那一条 */
  const ask = !cur ? askBefore(list, month) : null;
  const same = item === (cur?.item || '') && mod === (cur?.mod || '');
  const need = !!ask && !!item.trim() && !prev;
  const dis = busy || same || need;
  const save = async () => {
    if (dis) return;
    setBusy(true);
    const r = await post98({ op: 'monthly', month, pm, item, mod, ...(ask && prev ? { prev } : {}) });
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${half(r.error, lang)}`); return; }
    const m = r.result?.mod as { id: string; how: ModHow; week: number | null } | null | undefined;
    setToast(m ? `${t('已保存', 'Saved')} · ${placedText([{ id: m.id, how: m.how }], m.week, t)}${m.how === 'passed' ? ` — ${t(PASSED_HINT.zh, PASSED_HINT.en)}` : ''}` : t('已保存', 'Saved'));
    setPrev('');
    onDone(r.data);
  };
  /* 已经选过、后来停用了的模块:下拉里还留着这一个(不能换成别的停用模块) */
  const opts = cur?.mod && !mods.some((m) => m.id === cur.mod) ? [{ id: cur.mod, zh: cur.modZh || cur.mod, en: cur.modEn || cur.mod }, ...mods] : mods;
  return (
    <div data-testid="kq-monthly-form" style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
      {ask && (
        <div data-testid="kq-monthly-ask" data-month={ask.month} style={{ fontSize: 12, padding: '6px 10px', borderRadius: 8, background: '#fdf8ec', border: '1px solid #f0e0b8', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{t(`先看 ${monthText(ask.month, 'zh')}那条：`, `First, the ${monthText(ask.month, 'en')} item: `)}<b>{ask.item}</b> — {t('改善了没有？', 'did it get better?')}</span>
          {(['yes', 'no'] as const).map((x) => (
            <button key={x} type="button" className={`chip ${prev === x ? 'active' : ''}`} data-testid={`kq-monthly-prev-${x}`} data-on={prev === x ? '1' : '0'} onClick={() => setPrev(prev === x ? '' : x)}>{t(RESULT_TEXT[x].zh, RESULT_TEXT[x].en)}</button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <input className="in sm" style={{ flex: 1, minWidth: 180 }} value={item} maxLength={1000} onChange={(e) => setItem(e.target.value)} placeholder={t(`${monthText(month, 'zh')}定的改进项`, `Improvement item set in ${monthText(month, 'en')}`)} data-testid="kq-monthly-input" />
        <select className="in sm" style={{ width: 'auto', maxWidth: 220 }} value={mod} onChange={(e) => setMod(e.target.value)} data-testid="kq-monthly-mod" title={t('选了模块：给他开这个模块，并排进个人计划', 'Choosing a module opens it for them and schedules it in the personal plan')}>
          <option value="">{t('对应的模块（选填）', 'Related module (optional)')}</option>
          {opts.map((m) => <option key={m.id} value={m.id}>{m.id} {lang === 'zh' ? m.zh : m.en || m.zh}</option>)}
        </select>
        <button className="btn-navy sm" data-testid="kq-monthly-save" disabled={dis} style={dis ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} onClick={save}>{t('保存', 'Save')}</button>
      </div>
      {need && <div style={{ ...sub, color: AMBER }} data-testid="kq-monthly-need">{t('先选上面那条「改善了」还是「还没有」，再保存新的一条', 'Choose “Improved” or “Not yet” for the item above before saving the new one')}</div>}
    </div>
  );
}

/* ── 规则设置:短板线 + 5 项 → 模块的对应表 ── */
export function FixMapEditor({ q, set, mods }: { q: QualityRules; set: (up: Partial<QualityRules>) => void; mods: { id: string; zh: string; en: string; off: boolean }[] }) {
  const { lang, t } = useLang();
  const toggle = (k: QKey, id: string) => {
    const cur = q.fixMap[k] || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    set({ fixMap: { ...q.fixMap, [k]: mods.map((m) => m.id).filter((x) => next.includes(x)).concat(next.filter((x) => !mods.some((m) => m.id === x))) } });
  };
  return (
    <div data-testid="kq-fixmap" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{t('建议补训（KPI 短板 → 管理模块）', 'Suggested remedial (weak KPI item → management modules)')}</div>
      <div style={sub}>{t('某一项的得分低于短板线，KPI 看板和成长档案里会出现「建议补训」，由 PD / BD 或带教人决定加不加进个人计划。系统不会自动加；不影响质量分怎么算。',
        'When an item scores below the weak-item line, a “Suggested remedial” line appears on the KPI board and in the growth profile; PD / BD or the mentor decide whether to add it to the personal plan. Nothing is added automatically, and the quality score itself is not affected.')}</div>
      <label style={{ fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>{t('短板线（某一项低于它 = 短板）', 'Weak-item line (an item below it counts as weak)')}
        <input className="in sm" type="number" min={0} max={100} style={{ width: 76 }} value={Number.isFinite(q.weak) ? q.weak : ''} onChange={(e) => set({ weak: e.target.value === '' ? NaN : Number(e.target.value) })} data-testid="kq-weak" />
        <span style={sub}>{t(`出厂 = 关注线（现在的关注线是 ${q.watch}）`, `Default = the watch line (now ${q.watch})`)}</span>
      </label>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ borderCollapse: 'collapse', width: '100%', minWidth: 560 }}>
          <thead><tr>
            <th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 11.5, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)' }}>{t('质量分的项', 'Quality item')}</th>
            <th style={{ textAlign: 'left', padding: '6px 10px', fontSize: 11.5, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)' }}>{t(`建议补训的模块（点一下选 / 取消，最多 ${FIXMAP_MAX_098} 个；不选 = 这一项不出建议）`, `Modules to suggest (click to toggle, up to ${FIXMAP_MAX_098}; none = no suggestion for this item)`)}</th>
          </tr></thead>
          <tbody>
            {Q_KEYS.map((k) => {
              const cur = q.fixMap[k] || [];
              const gone = cur.filter((id) => !mods.some((m) => m.id === id));
              return (
                <tr key={k} data-testid="kq-fixmap-row" data-key={k} data-mods={cur.join(',')}>
                  <td style={{ padding: '8px 10px', fontSize: 12.5, borderTop: '1px solid var(--row-line)', whiteSpace: 'nowrap', verticalAlign: 'top' }}><b>{qName(k, lang)}</b> <span style={sub}>({q.weights[k]}%)</span></td>
                  <td style={{ padding: '6px 10px', borderTop: '1px solid var(--row-line)' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {mods.filter((m) => !m.off || cur.includes(m.id)).map((m) => {
                        const on = cur.includes(m.id), full = !on && cur.length >= FIXMAP_MAX_098;
                        return (
                          <button key={m.id} type="button" className={`chip ${on ? 'active' : ''}`} data-testid="kq-fixmap-mod" data-id={m.id} data-on={on ? '1' : '0'} disabled={full} style={full ? { opacity: 0.4 } : undefined}
                            title={lang === 'zh' ? m.zh : m.en || m.zh} onClick={() => toggle(k, m.id)}>{m.id} {lang === 'zh' ? m.zh : m.en || m.zh}{m.off ? t('（已停用）', ' (disabled)') : ''}</button>
                        );
                      })}
                      {gone.map((id) => <button key={id} type="button" className="chip active" data-testid="kq-fixmap-mod" data-id={id} data-on="1" onClick={() => toggle(k, id)}>{id} {t('（模块库里没有了，点一下去掉）', '(no longer in the library — click to remove)')}</button>)}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
