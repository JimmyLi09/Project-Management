'use client';

/* ===== REQ-102 · 交接数量 ↔ 完成数量(界面) =====
   DiffTag       「和交接时比」那一格:+1 / −1 / 不一样 / 交接后新增(一样 = 空)
   QtyLockNote   Job Record 页上「交接时的数量是什么时候锁的」那一行
   useQtyStep    提交完成包第一步「核对数量」的状态(两处提交入口共用:排期页底部、项目流程块)
   QtyStep       核对数量那张表 + 「确认数量,继续」
   QtyCompare    对比表(Job Record 页最上面、完成包、Sales 核对三处是同一个)
   规则都在 lib/qty102.ts;这里不算数。 */

import React, { useMemo, useState } from 'react';
import { useStore, useWho } from '../store';
import { useLang } from '@/lib/i18n';
import { svcColor, svcName } from '@/lib/templates';
import { fmtDate, pkgSuffix } from '@/lib/project';
import { baseDefOf, fieldsOf, optionLabel } from '@/lib/records';
import { doneGroups, fmtDiff, hasCompare, needWhy, qtyCmp, qtyDiffCount, qtyDraft, qtyMissing, sumText, QTY_FIN_MAX, QTY_WHY_MAX, type QtyCmp } from '@/lib/qty102';
import type { Project, QtyDoneRow } from '@/lib/types';

const tagStyle = (bg: string, fg: string): React.CSSProperties => ({
  display: 'inline-block', padding: '1px 7px', borderRadius: 999, fontSize: 11.5, fontWeight: 600, background: bg, color: fg, whiteSpace: 'nowrap',
});
export const qtyTh: React.CSSProperties = { padding: '7px 8px', fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--text2)', background: 'var(--hover-bg)', textAlign: 'left', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '6px 8px', borderTop: '1px solid var(--row-line)', verticalAlign: 'top', fontSize: 13, wordBreak: 'break-word' };
const GREY = '#6b6558';
export const HO_BG = '#f6f3ee';

/* 「和交接时比」:一样 = 什么都不显示 */
export function DiffTag({ c, testid = 'qty-diff' }: { c: QtyCmp; testid?: string }) {
  const { t } = useLang();
  if (c.kind === 'same') return null;
  if (c.kind === 'new') return <span data-testid={testid} data-kind="new" style={tagStyle('#e6eefb', '#1f4f9c')}>{t('交接后新增', 'Added after handover')}</span>;
  if (c.kind === 'text') return <span data-testid={testid} data-kind="text" style={tagStyle('#fdf1e6', '#8a4b12')}>{t('不一样', 'Different')}</span>;
  return <span data-testid={testid} data-kind="num" data-d={c.d} className="tnum" style={tagStyle(c.d > 0 ? '#fdf1e6' : '#fbe9e7', c.d > 0 ? '#8a4b12' : '#a3271b')}>{fmtDiff(c.d)}</span>;
}
export function GoneTag() {
  const { t } = useLang();
  return <span data-testid="qty-gone-tag" style={tagStyle('#eceae6', GREY)}>{t('交接后删除', 'Removed after handover')}</span>;
}
/* 合计那一格的差:两边都是数字的合计,差多少 */
export function SumDiff({ d }: { d: number }) {
  return d ? <span data-testid="qty-sum-diff" data-d={d} className="tnum" style={tagStyle(d > 0 ? '#fdf1e6' : '#fbe9e7', d > 0 ? '#8a4b12' : '#a3271b')}>{fmtDiff(d)}</span> : null;
}

/* Job Record 页:「交接时」那一栏是什么时候、谁锁的 */
export function QtyLockNote({ p }: { p: Project }) {
  const { t } = useLang();
  const who = useWho();
  const lock = p.qtyLock;
  if (!lock) return null;
  const date = fmtDate(new Date(lock.at));
  const by = lock.by ? who(lock.by) : 'Sales';
  return (
    <div data-testid="qty-lock-note" data-backfill={lock.backfill ? '1' : '0'} data-frozen={lock.frozenAt ? '1' : '0'}
      style={{ fontSize: 12, color: GREY, background: HO_BG, border: '1px solid #e7e1d6', borderRadius: 8, padding: '8px 12px', display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <span>🔒</span>
      <span style={{ flex: 1, minWidth: 220 }}>
        {lock.backfill
          ? <><b style={{ color: 'var(--navy900)' }}>{t('交接时的数量：上线时补锁', 'Handover quantities: locked at go-live')}</b>{t(`（${date}）—— 这个项目在这项功能上线前已经交接，按上线那一刻的 Job Record 锁了一份。`, ` (${date}) — this project was handed over before this feature went live, so the Job Record as it stood at go-live was locked.`)}</>
          : <><b style={{ color: 'var(--navy900)' }}>{t('交接时的数量', 'Handover quantities')}</b>{t(`：${by} 提交交接时锁定（${date}）。`, `: locked when ${by} submitted the handover (${date}).`)}</>}
        {' '}
        {lock.frozenAt
          ? t('PM 已接单，这一份不再变，谁也改不了。', 'The PM has accepted — this copy is final and nobody can change it.')
          : t('PM 接单前，Job Record 有改动会重新锁一次；接单后不再变。', 'Until the PM accepts, any Job Record change re-locks it; after that it is final.')}
        {' '}
        {t('Quantity 照常可以改，旁边标出和交接时差多少。', 'Quantity stays editable; the difference from the handover shows next to it.')}
      </span>
    </div>
  );
}

/* ---------- 提交完成包 · 第一步「核对数量」 ---------- */

/* 行 = 服务端同一套规则现算(交接时锁的那份 + 现在的 Job Record),只把这个人改过的「实际完成 / 原因」套上去 ——
   填到一半别人改了 Job Record,表跟着变,填过的不丢 */
export function useQtyStep(p: Project) {
  const [edits, setEdits] = useState<Record<string, { fin?: string; why?: string }>>({});
  const rows = useMemo(() => qtyDraft(p).map((r) => ({ ...r, ...(edits[r.id] || {}) })), [p, edits]);
  return {
    need: !!p.qtyLock && rows.length > 0,
    rows,
    missing: qtyMissing(rows),
    diff: qtyDiffCount(rows),
    set: (id: string, patch: { fin?: string; why?: string }) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } })),
    reset: () => setEdits({}),
    payload: rows.map(({ id, fin, why }) => ({ id, fin, why })),
  };
}
export type QtyStepState = ReturnType<typeof useQtyStep>;

export function QtyStep({ q, onDone, onCancel }: { q: QtyStepState; onDone: () => void; onCancel?: () => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const groups = doneGroups(q.rows);
  function go() {
    if (q.missing) { setToast(t(`还有 ${q.missing} 行和交接时不一样，要写原因`, `${q.missing} row${q.missing === 1 ? '' : 's'} differ from the handover — give a reason for each`)); return; }
    onDone();
  }
  return (
    <div data-testid="qty-step" style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t('第 1 步：核对数量', 'Step 1: Check quantities')}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>
          {t('「实际完成」默认带出交接时的数，改成实际做的；和交接时不一样的要写一句原因。', '“Actually completed” starts from the handover quantity — change it to what was really done; rows that differ need a one-line reason.')}
        </span>
      </div>
      <div style={{ overflowX: 'auto', border: '1px solid var(--row-line)', borderRadius: 8 }}>
        <table data-testid="qty-check-table" style={{ width: '100%', minWidth: 640, borderCollapse: 'collapse' }}>
          <thead>
            <tr>
              <th style={{ ...qtyTh, minWidth: 112 }}>Service Item</th>
              <th style={{ ...qtyTh, minWidth: 120 }}>Detail</th>
              <th style={{ ...qtyTh, width: 84 }}>{t('交接时', 'At handover')}</th>
              <th style={{ ...qtyTh, width: 110 }}>{t('实际完成', 'Actually completed')}</th>
              <th style={{ ...qtyTh, width: 96 }}>{t('差', 'Diff')}</th>
              <th style={{ ...qtyTh, minWidth: 170 }}>{t('原因（不一样的必须写）', 'Reason (required if different)')}</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <React.Fragment key={g.svc || '_'}>
                <tr>
                  <td colSpan={6} style={{ ...td, background: '#faf8f4', fontWeight: 700, color: 'var(--navy900)', fontSize: 12.5 }}>
                    <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: g.svc ? svcColor(g.svc) : '#aaa', marginRight: 7 }} />
                    {g.svc ? svcName(g.svc, lang) : t('未对应业务', 'Not matched to a service')}
                  </td>
                </tr>
                {g.rows.map((r) => {
                  const need = needWhy(r);
                  return (
                    <tr key={r.id} data-testid="qty-check-row" data-id={r.id} data-need={need ? '1' : '0'} style={{ background: need ? '#fffaf2' : undefined }}>
                      <td style={{ ...td, color: r.gone ? GREY : undefined }}>{r.item || '—'}</td>
                      <td style={{ ...td, color: r.gone ? GREY : undefined, whiteSpace: 'pre-wrap' }}>{r.detail || '—'}{r.gone && <div style={{ marginTop: 3 }}><GoneTag /></div>}</td>
                      <td style={{ ...td, color: GREY, background: HO_BG }} data-testid="qty-check-ho">{r.ho === null ? '—' : r.ho || <span style={{ color: '#b6bfc9' }}>{t('（空）', '(blank)')}</span>}</td>
                      <td style={td}>
                        <input className="in sm" style={{ width: '100%' }} value={r.fin} maxLength={QTY_FIN_MAX} data-testid="qty-fin"
                          aria-label={t('实际完成', 'Actually completed')} onChange={(e) => q.set(r.id, { fin: e.target.value })} />
                      </td>
                      <td style={td}><DiffTag c={qtyCmp(r.ho, r.fin)} testid="qty-check-diff" /></td>
                      <td style={td}>
                        {need ? (
                          <input className="in sm" style={{ width: '100%', borderColor: r.why.trim() ? undefined : '#e7a36a' }} value={r.why} maxLength={QTY_WHY_MAX} data-testid="qty-why"
                            placeholder={t('例如：客户加了 1 张 / 客户取消', 'e.g. client added 1 / client cancelled')} onChange={(e) => q.set(r.id, { why: e.target.value })} />
                        ) : <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('一样', 'Same')}</span>}
                      </td>
                    </tr>
                  );
                })}
                <tr data-testid="qty-check-total" data-svc={g.svc}>
                  <td colSpan={2} style={{ ...td, fontWeight: 700 }}>{t('合计', 'Total')}</td>
                  <td style={{ ...td, fontWeight: 700 }} className="tnum">{sumText(g.ho, g.hoN)}</td>
                  <td style={{ ...td, fontWeight: 700 }} className="tnum">{sumText(g.fin, g.finN)}</td>
                  <td style={td}><SumDiff d={g.d} /></td>
                  <td style={td} />
                </tr>
              </React.Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>
        {t('数量写的是文字（例如「180s」「1 set」）时不算差值，只标「不一样」，也不进合计。这里填的只记在对比表里，不改 Job Record 的 Quantity。',
          'When a quantity is text (“180s”, “1 set”) no difference is calculated — it just shows “Different” and is left out of the totals. What you enter here is kept in the comparison only; it does not change the Job Record quantity.')}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn-navy sm" onClick={go} data-testid="qty-step-ok">{t('确认数量，继续', 'Confirm quantities and continue')}</button>
        {onCancel && <button className="btn-line sm" onClick={onCancel}>{t('取消', 'Cancel')}</button>}
        {q.missing > 0 && <span data-testid="qty-step-miss" style={{ fontSize: 12, color: '#8a4b12' }}>{t(`还有 ${q.missing} 行要写原因`, `${q.missing} row${q.missing === 1 ? '' : 's'} still need a reason`)}</span>}
      </div>
    </div>
  );
}
/* 第一步过了以后,第二步上面的一行小结 */
export function QtyStepDone({ q, onBack }: { q: QtyStepState; onBack: () => void }) {
  const { t } = useLang();
  return (
    <div data-testid="qty-step-done" style={{ fontSize: 12.5, color: 'var(--success)', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={{ fontWeight: 600 }}>✓ {t('数量已核对', 'Quantities checked')}</span>
      <span style={{ color: 'var(--text2)' }}>{q.diff ? t(`${q.rows.length} 行，其中 ${q.diff} 行和交接时不一样`, `${q.rows.length} rows, ${q.diff} different from the handover`) : t(`${q.rows.length} 行，都和交接时一样`, `${q.rows.length} rows, all the same as the handover`)}</span>
      <button className="link-button" style={{ fontSize: 12 }} onClick={onBack} data-testid="qty-step-back">{t('← 返回核对数量', '← Back to quantities')}</button>
    </div>
  );
}

/* ---------- 对比表 ---------- */

export function QtyCompare({ p, fold, testid = 'qty-compare' }: { p: Project; fold?: boolean; testid?: string }) {
  const { lang, t } = useLang();
  const who = useWho();
  const { recordFields } = useStore();
  const done = p.qtyDone;
  const diff = done ? qtyDiffCount(done.rows) : 0;
  const [open, setOpen] = useState(!fold || diff > 0 || (done?.recs.length || 0) > 0);
  if (!done || !hasCompare(p)) return null;
  const groups = doneGroups(done.rows);
  const fieldOf = (svc: string, key: string) => fieldsOf(baseDefOf(svc), recordFields).find((f) => f.key === key);
  const pkgName = (svc: string, pkId: string) => {
    const i = p.packages.findIndex((x) => x.id === pkId);
    const sfx = i >= 0 ? pkgSuffix(p, i) : '';
    return svcName(svc, lang) + (sfx ? ` · ${sfx}` : '');
  };
  const sum = diff ? t(`${diff} 行和交接时不一样`, `${diff} row${diff === 1 ? '' : 's'} differ from the handover`) : done.rows.length ? t('都和交接时一样', 'all the same as the handover') : '';
  return (
    <div className="panel clip" data-testid={testid} data-diff={diff} data-open={open ? '1' : '0'}>
      <div style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {fold
          ? <button className="link-button" style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }} onClick={() => setOpen((v) => !v)} data-testid={`${testid}-toggle`}>{open ? '▾' : '▸'} {t('数量对比', 'Quantity comparison')}</button>
          : <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t('数量对比', 'Quantity comparison')}</b>}
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('交接时 ↔ 实际完成', 'At handover ↔ actually completed')}</span>
        <span data-testid="qty-compare-by" style={tagStyle('#e3f3e8', '#1d6b3a')}>{t('PM 已确认', 'Confirmed by PM')} · {who(done.by)} · {fmtDate(new Date(done.at))}</span>
        {p.qtyLock?.backfill && <span data-testid="qty-compare-backfill" style={tagStyle(HO_BG, GREY)}>{t('交接时 = 上线时补锁', 'Handover = locked at go-live')}</span>}
        {sum && <span style={{ fontSize: 12, color: diff ? '#8a4b12' : 'var(--text2)' }}>{sum}</span>}
      </div>
      {open && done.rows.length > 0 && (
        <div style={{ overflowX: 'auto', borderTop: '1px solid var(--row-line)' }}>
          <table data-testid="qty-compare-table" style={{ width: '100%', minWidth: 560, borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                <th style={{ ...qtyTh, minWidth: 112 }}>Service Item</th>
                <th style={{ ...qtyTh, minWidth: 120 }}>Detail</th>
                <th style={{ ...qtyTh, width: 84 }}>{t('交接时', 'At handover')}</th>
                <th style={{ ...qtyTh, width: 96 }}>{t('实际完成', 'Actually completed')}</th>
                <th style={{ ...qtyTh, width: 96 }}>{t('差', 'Diff')}</th>
                <th style={{ ...qtyTh, minWidth: 120 }}>{t('原因', 'Reason')}</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <React.Fragment key={g.svc || '_'}>
                  <tr>
                    <td colSpan={6} style={{ ...td, background: '#faf8f4', fontWeight: 700, color: 'var(--navy900)', fontSize: 12.5 }}>
                      <span style={{ display: 'inline-block', width: 9, height: 9, borderRadius: 3, background: g.svc ? svcColor(g.svc) : '#aaa', marginRight: 7 }} />
                      {g.svc ? svcName(g.svc, lang) : t('未对应业务', 'Not matched to a service')}
                    </td>
                  </tr>
                  {g.rows.map((r: QtyDoneRow) => (
                    <tr key={r.id} data-testid="qty-compare-row" data-id={r.id}>
                      <td style={{ ...td, color: r.gone ? GREY : undefined }}>{r.item || '—'}</td>
                      <td style={{ ...td, color: r.gone ? GREY : undefined, whiteSpace: 'pre-wrap' }}>{r.detail || '—'}{r.gone && <div style={{ marginTop: 3 }}><GoneTag /></div>}</td>
                      <td style={{ ...td, color: GREY }} className="tnum">{r.ho === null ? '—' : r.ho || <span style={{ color: '#b6bfc9' }}>{t('（空）', '(blank)')}</span>}</td>
                      <td style={{ ...td, fontWeight: 700 }} className="tnum">{r.fin || <span style={{ color: '#b6bfc9', fontWeight: 400 }}>{t('（空）', '(blank)')}</span>}</td>
                      <td style={td}><DiffTag c={qtyCmp(r.ho, r.fin)} testid="qty-compare-diff" /></td>
                      <td style={{ ...td, color: r.why ? undefined : '#b6bfc9' }}>{r.why || '—'}</td>
                    </tr>
                  ))}
                  <tr data-testid="qty-compare-total" data-svc={g.svc} data-ho={g.ho} data-fin={g.fin}>
                    <td colSpan={2} style={{ ...td, fontWeight: 700 }}>{t('合计', 'Total')}</td>
                    <td style={{ ...td, fontWeight: 700 }} className="tnum">{sumText(g.ho, g.hoN)}</td>
                    <td style={{ ...td, fontWeight: 700 }} className="tnum">{sumText(g.fin, g.finN)}</td>
                    <td style={td}><SumDiff d={g.d} /></td>
                    <td style={td} />
                  </tr>
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && done.recs.length > 0 && (
        <div style={{ borderTop: '1px solid var(--row-line)', padding: '9px 14px 11px' }} data-testid="qty-compare-recs">
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)', marginBottom: 5 }}>{t('硬件登记表里和交接时不一样的字段', 'Hardware register fields that differ from the handover')}</div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 480, borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={qtyTh}>{t('业务', 'Service')}</th>
                  <th style={qtyTh}>{t('字段', 'Field')}</th>
                  <th style={qtyTh}>{t('交接时', 'At handover')}</th>
                  <th style={qtyTh}>{t('提交完成包时', 'At completion')}</th>
                </tr>
              </thead>
              <tbody>
                {done.recs.map((x) => {
                  const f = fieldOf(x.svc, x.key);
                  const show = (v: string) => (v ? (f ? optionLabel(f, v, lang) : v) : <span style={{ color: '#b6bfc9' }}>{t('（空）', '(blank)')}</span>);
                  return (
                    <tr key={`${x.pk}:${x.key}`} data-testid="qty-compare-rec" data-key={x.key}>
                      <td style={td}>{pkgName(x.svc, x.pk)}</td>
                      <td style={td}>{f ? (lang === 'zh' ? f.zh : f.en) : x.key}</td>
                      <td style={{ ...td, color: GREY }}>{show(x.ho)}</td>
                      <td style={{ ...td, fontWeight: 600 }}>{show(x.now)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {open && (
        <div style={{ padding: '7px 14px', fontSize: 11.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>
          {t('以 PM 最近一次提交完成包时填的为准，只读。文字数量（「180s」「1 set」）不算差值、不进合计。',
            'Shows what the PM entered at the latest completion submission; read-only. Text quantities (“180s”, “1 set”) get no difference and are left out of the totals.')}
        </div>
      )}
    </div>
  );
}
