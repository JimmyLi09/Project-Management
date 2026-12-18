'use client';

/* ===== REQ-089 · 项目总表:「⬇ 导出总表」按钮 + 预览 + 下载 Excel =====
   只有 PD / BD(含 FW)看得到按钮;数据由服务端 /api/project-report 整理(要用到周报草稿,页面上没有),
   其他人调接口 403。固定是全部正式项目(进行中 + 已归档),不跟项目页的筛选。
   预览和 Excel 用同一份行、同一套颜色;Excel 点了「下载 Excel」才加载 exceljs(和 REQ-055 一样,不进首屏)。
   只读:不改任何数据。 */
import React, { useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { isFull } from '@/lib/permissions';
import {
  ARCHIVED_FONT, CTYPE_FILL, HEAD_FILL, HEAD_LOOK, HEALTH_FILL, HEALTH_NAME, REPORT_HEAD, REPORT_KEYS, REPORT_WIDTH,
  monthSpans, reportFileName, type RHealth, type ReportRow,
} from '@/lib/report089';
import { useStore } from '../store';

interface Bundle { rows: ReportRow[]; at: number; by: string; lang: 'zh' | 'en'; total: number; archived: number }

export default function ReportButton() {
  const { me } = useStore();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  if (!isFull(me)) return null;
  return (
    <>
      <button className="btn-navy sm" data-testid="report-export" onClick={() => setOpen(true)}
        title={t('全部正式项目(进行中 + 已归档)一个项目一行,导出 Excel', 'All formal projects (in progress + archived), one row each, as Excel')}>
        ⬇ {t('导出总表', 'Export report')}
      </button>
      {open && <ReportPreview onClose={() => setOpen(false)} />}
    </>
  );
}

const LEGEND: RHealth[] = ['ok', 'risk', 'over', 'completed', 'archived'];
const hex = (c: string) => `#${c}`;

function ReportPreview({ onClose }: { onClose: () => void }) {
  const { lang, t } = useLang();
  const [data, setData] = useState<Bundle | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  /* 打开时取一次;切换中英文时按新语言重取(格子里的内容跟着界面语言) */
  useEffect(() => {
    let live = true;
    setData(null); setErr('');
    fetch(`/api/project-report?lang=${lang}`, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!live) return;
        if (!r.ok) setErr(String(j?.error || t('读取失败,请再试一次', 'Could not load — please try again')));
        else setData(j as Bundle);
      })
      .catch(() => { if (live) setErr(t('读取失败,请再试一次', 'Could not load — please try again')); });
    return () => { live = false; };
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  async function download() {
    if (!data || busy) return;
    setBusy(true); setErr('');
    try {
      /* 点了才加载 exceljs(体积不小),不进首屏 */
      const [mod, { buildReportXlsx }] = await Promise.all([import('exceljs'), import('@/lib/report089Xlsx')]);
      const m = mod as unknown as { default?: typeof mod };
      const X = m.default && 'Workbook' in m.default ? m.default : mod;
      const buf = await buildReportXlsx(X, data.rows, data);
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url; a.download = reportFileName(data.at);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      console.error(e);
      setErr(t('Excel 生成失败,请再试一次', 'Could not create the Excel file — please try again'));
    } finally {
      setBusy(false);
    }
  }

  const spans = new Map((data ? monthSpans(data.rows) : []).map(([i, n]) => [i, n]));
  const live = data ? data.total - data.archived : 0;
  const W = REPORT_WIDTH.map((w) => Math.round(w * 7.2));

  return (
    <div className="overlay" style={{ padding: 12 }} onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal" role="dialog" aria-label={t('项目总表 · 预览', 'Project report · preview')} data-testid="report-modal"
        style={{ maxWidth: 1320, maxHeight: '92vh', padding: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '14px 18px', borderBottom: '1px solid var(--border)' }}>
          <b style={{ fontSize: 15, color: 'var(--navy900)' }}>{t('项目总表 · 预览', 'Project report · preview')}</b>
          <span style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="report-count">
            {data ? t(`全部正式项目 · ${data.total} 个（进行中 ${live} · 已归档 ${data.archived}）· 一个项目一行`,
              `All formal projects · ${data.total} (${live} in progress · ${data.archived} archived) · one row per project`) : ''}
          </span>
          <div style={{ flex: 1 }} />
          <span style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 12, color: 'var(--text2)' }} data-testid="report-legend">
            {LEGEND.map((h) => (
              <span key={h} style={{ whiteSpace: 'nowrap' }}>
                <i style={{ display: 'inline-block', width: 12, height: 12, border: '1px solid #999', verticalAlign: -2, marginRight: 4, background: hex(HEALTH_FILL[h]) }} />
                {HEALTH_NAME[h][lang === 'en' ? 1 : 0]}
              </span>
            ))}
          </span>
          <button className="btn-navy sm" data-testid="report-download" disabled={!data || busy} onClick={download}>
            {busy ? t('生成中…', 'Creating…') : t('下载 Excel', 'Download Excel')}
          </button>
          <button className="btn-line sm" data-testid="report-close" disabled={busy} onClick={onClose}>{t('关闭', 'Close')}</button>
        </div>
        {err && <div role="alert" data-testid="report-error" style={{ padding: '10px 18px', color: 'var(--danger)', fontSize: 12.5 }}>{err}</div>}
        {!data && !err && <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('正在整理…', 'Loading…')}</div>}
        {data && (
          <div style={{ overflow: 'auto', flex: 1, minHeight: 0 }} data-testid="report-scroll">
            {data.rows.length === 0 ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('还没有正式项目。', 'No formal projects yet.')}</div>
            ) : (
              <table data-testid="report-table" style={{ borderCollapse: 'collapse', font: '11.5px/1.35 Arial, "Microsoft YaHei", sans-serif', tableLayout: 'fixed', width: W.reduce((a, b) => a + b, 0), background: '#fff', color: '#1f1f1f' }}>
                <colgroup>{W.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
                <thead>
                  <tr>
                    {REPORT_HEAD.map((h, i) => {
                      const look = HEAD_LOOK[i] || {};
                      return (
                        <th key={h} style={{ ...cell, position: 'sticky', top: 0, zIndex: 1, verticalAlign: 'bottom', fontWeight: 700, textAlign: 'left',
                          background: hex(look.fill || HEAD_FILL), color: look.color ? hex(look.color) : '#1f1f1f' }}>{h}</th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r, ri) => (
                    <tr key={r.pid} data-testid="report-row" data-health={r.health}>
                      {REPORT_KEYS.map((k) => {
                        if (k === 'month') {
                          const n = spans.get(ri);
                          if (!n) return null;   // 被上面合并掉的
                          return <td key={k} rowSpan={n} data-testid="report-month" style={{ ...cell, fontWeight: 700, background: '#fff' }}>{r.month}</td>;
                        }
                        const st: React.CSSProperties = { ...cell };
                        if (k === 'job') st.background = hex(HEALTH_FILL[r.health]);
                        if (k === 'ctype' && CTYPE_FILL[r.ctKey]) st.background = hex(CTYPE_FILL[r.ctKey]);
                        if (r.health === 'archived' && k !== 'job') st.color = hex(ARCHIVED_FONT);
                        return (
                          <td key={k} style={st} data-col={k}
                            title={k === 'job' ? HEALTH_NAME[r.health][lang === 'en' ? 1 : 0] : undefined}>{r[k]}</td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const cell: React.CSSProperties = { border: '1px solid #9a9a9a', padding: '4px 6px', verticalAlign: 'top', whiteSpace: 'pre-line', overflowWrap: 'anywhere' };
