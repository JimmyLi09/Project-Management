'use client';

/* ===== REQ-084 · 题库用 Excel 上传 =====
   「路径与评分表 → 出关考核 → 题库」这一块里新加的:
   - 标题栏两个按钮:下载 Excel 模板、上传 Excel;
   - 上传后先预览(每一行的检查结果),选保存方式,确认了才保存;整份替换要再确认一次,写明是哪几份;
   - 题库表格下面:每份题库「最近一次上传前的版本」,可以一键恢复。
   只有 PD / BD(含 FW)会渲染这些;接口那边别人一律 403。 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import type { BackupInfo, UploadMode, UploadPreview, UploadResult } from '@/lib/train084';
import { td, th } from './shared';

const RED = '#98342b', GREEN = '#1f7a4d';
const tag = (bg: string, color: string): React.CSSProperties => ({ display: 'inline-block', padding: '1px 8px', borderRadius: 10, fontSize: 11.5, background: bg, color, lineHeight: 1.7 });

async function send(file: File, fields: Record<string, string>): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> {
  const form = new FormData();
  form.append('file', file);
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const r = await fetch('/api/train/quiz/upload', { method: 'POST', body: form }).catch(() => null);
  if (!r) return { ok: false, error: '网络错误 / Network error' };
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, data: j } : { ok: false, error: (j as { error?: string }).error || '上传失败 / Upload failed' };
}

/* 标题栏的两个按钮 + 预览弹窗 */
export function BankUploadButtons({ onSaved }: { onSaved: () => void }) {
  const { lang, t } = useLang();
  const pick = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <a className="btn-line sm" data-testid="bank-template" href={`/api/train/quiz/template?lang=${lang}`} download={t('题库模板.xlsx', 'Question bank template.xlsx')}
        title={t('第一列的下拉里是现在平台上所有的测验', 'The list in column 1 holds every quiz on the platform right now')}>⬇ {t('下载 Excel 模板', 'Download Excel template')}</a>
      <button className="btn-navy sm" data-testid="bank-upload" onClick={() => pick.current?.click()}>⬆ {t('上传 Excel', 'Upload Excel')}</button>
      <input ref={pick} type="file" accept=".xlsx" style={{ display: 'none' }} data-testid="bank-file"
        onChange={(e) => { const f = e.target.files?.[0] || null; e.target.value = ''; if (f) setFile(f); }} />
      {file && <UploadModal file={file} onClose={() => setFile(null)} onSaved={onSaved} />}
    </>
  );
}

function UploadModal({ file, onClose, onSaved }: { file: File; onClose: () => void; onSaved: () => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [mode, setMode] = useState<UploadMode>('append');
  const [p, setP] = useState<UploadPreview | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const bankName = (b: { zh: string; en: string }) => (lang === 'zh' ? b.zh : b.en);

  /* 预览:只读文件、只检查,不保存。换保存方式要重新查一遍(整份替换不判「已有」) */
  const preview = useCallback(async (m: UploadMode) => {
    setBusy(true); setErr(''); setConfirm(false);
    const r = await send(file, { action: 'preview', mode: m });
    setBusy(false);
    if (!r.ok) { setP(null); setErr(r.error); return; }
    setP(r.data as UploadPreview);
  }, [file]);
  useEffect(() => { preview('append'); }, [preview]);

  async function save() {
    if (!p) return;
    if (p.mode === 'replace' && !confirm) { setConfirm(true); return; }
    setBusy(true);
    const r = await send(file, { action: 'save', mode: p.mode, skipBad: p.bad ? '1' : '', confirm: p.mode === 'replace' ? '1' : '', expect: p.expect });
    setBusy(false);
    if (!r.ok) { setErr(r.error); setConfirm(false); return; }
    const res = r.data as UploadResult;
    const per = res.banks.map((b) => `${bankName(b)} ${b.add}`).join(t('、', ', '));
    setToast(t(`已导入 ${res.added} 题:${per}${res.skipped ? `;跳过有问题的 ${res.skipped} 行` : ''}${res.dup ? `;已有的 ${res.dup} 行没有重复加` : ''}`,
      `${res.added} question(s) imported: ${per}${res.skipped ? `; ${res.skipped} problem row(s) skipped` : ''}${res.dup ? `; ${res.dup} already in the bank` : ''}`));
    onSaved(); onClose();
  }

  const radio = (m: UploadMode, zh: string, en: string) => (
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, cursor: busy ? 'default' : 'pointer' }}>
      <input type="radio" name="bank-up-mode" data-testid="bank-up-mode" data-mode={m} checked={mode === m} disabled={busy} onChange={() => { setMode(m); preview(m); }} />
      <span>{t(zh, en)}</span>
    </label>
  );
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 900 }} data-testid="bank-up-modal">
        <h2>{t('预览', 'Preview')}:{file.name}</h2>
        <div className="msub" style={{ marginBottom: 10 }}>{t('现在只是预览,还没有保存。确认了才会写进题库。', 'This is only a preview — nothing has been saved yet. Questions go into the banks once you confirm.')}</div>
        {err && <div className="login-err" data-testid="bank-up-err" style={{ whiteSpace: 'pre-wrap' }}>{err}</div>}
        {busy && !p && <div style={{ fontSize: 13, color: 'var(--text2)', padding: '18px 0' }}>{t('正在检查文件…', 'Checking the file…')}</div>}
        {p && (
          <>
            <div data-testid="bank-up-sum" data-total={p.total} data-ok={p.ok} data-bad={p.bad} data-dup={p.dup} style={{ fontSize: 13.5, marginBottom: 8 }}>
              {t(`共 ${p.total} 行`, `${p.total} row(s)`)} · <b style={{ color: GREEN }}>{t(`${p.ok} 题可以导入`, `${p.ok} can be imported`)}</b> · <b style={{ color: p.bad ? RED : 'var(--text2)' }}>{t(`${p.bad} 行有问题`, `${p.bad} with problems`)}</b>
              {p.dup > 0 && <> · <span style={{ color: 'var(--text2)' }}>{t(`${p.dup} 行已有,跳过`, `${p.dup} already in the bank — skipped`)}</span></>}
            </div>
            <div style={{ overflow: 'auto', maxHeight: '38vh', border: '1px solid var(--border)', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 640 }} data-testid="bank-up-table">
                <thead><tr>
                  <th style={{ ...th, position: 'sticky', top: 0, background: 'var(--card)' }}>{t('行', 'Row')}</th>
                  <th style={{ ...th, position: 'sticky', top: 0, background: 'var(--card)' }}>{t('题库', 'Bank')}</th>
                  <th style={{ ...th, position: 'sticky', top: 0, background: 'var(--card)' }}>{t('题目', 'Question')}</th>
                  <th style={{ ...th, position: 'sticky', top: 0, background: 'var(--card)' }}>{t('答案', 'Answer')}</th>
                  <th style={{ ...th, position: 'sticky', top: 0, background: 'var(--card)' }}>{t('检查', 'Check')}</th>
                </tr></thead>
                <tbody>
                  {p.rows.map((r) => (
                    <tr key={r.row} data-testid="bank-up-row" data-row={r.row} data-status={r.status} style={r.status === 'bad' ? { background: '#fdf3f1' } : undefined}>
                      <td style={td} className="tnum">{r.row}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{r.bank || <i style={{ color: RED }}>{t('(空)', '(empty)')}</i>}</td>
                      <td style={{ ...td, minWidth: 220 }}>{r.q || <i style={{ color: RED }}>{t('(空)', '(empty)')}</i>}</td>
                      <td style={td}>{r.answer}</td>
                      <td style={td}>
                        {r.status === 'ok' && <span style={tag('#e6f4ec', GREEN)}>{t('可以', 'OK')}</span>}
                        {r.status === 'dup' && <span style={tag('var(--row-line2)', 'var(--text2)')}>{t('已有,跳过', 'Already in the bank — skipped')}</span>}
                        {r.status === 'bad' && r.problems.map((x, i) => <span key={i} style={{ ...tag('#fdecea', RED), marginRight: 4 }}>{lang === 'zh' ? x.zh : x.en}</span>)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14 }}>
              <div style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600 }}>{t('这次上传的题怎么放?', 'How should these questions be saved?')}</div>
              {radio('append', '加在现有题的后面(推荐)', 'Add after the existing questions (recommended)')}
              {radio('replace', '整份替换 —— 文件里出现的那几份题库,原来的题全部换掉(旧题留一份备份,可以恢复)', 'Replace whole banks — for the banks in this file, all existing questions are replaced (the old ones are backed up and can be restored)')}
            </div>
            {p.banks.length > 0 && (
              <div data-testid="bank-up-banks" style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 8, lineHeight: 1.8 }}>
                {p.banks.map((b) => <span key={b.key} data-key={b.key} data-before={b.before} data-after={b.after} style={{ marginRight: 14, whiteSpace: 'nowrap' }}>{bankName(b)}:{t(`${b.before} → ${b.after} 题`, `${b.before} → ${b.after}`)}</span>)}
              </div>
            )}
            {p.ok === 0 && <div style={{ fontSize: 12.5, color: RED, marginTop: 8 }} data-testid="bank-up-none">{t('没有可以导入的题。', 'There is nothing to import.')}</div>}

            {confirm && (
              <div data-testid="bank-up-confirm" style={{ marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#fdecea', color: RED, fontSize: 13, lineHeight: 1.7 }}>
                <b>{t('整份替换,请再确认一次:', 'Replacing whole banks — please confirm once more:')}</b>{' '}
                {t(`${p.banks.map((b) => `${b.zh}(现在 ${b.before} 题 → 换成 ${b.add} 题)`).join('、')}这 ${p.banks.length} 份题库原来的题会被全部换掉。旧题留一份备份,可以在题库下面「最近一次上传前的版本」里恢复。其他题库不动。`,
                  `All existing questions in these ${p.banks.length} bank(s) will be replaced: ${p.banks.map((b) => `${b.en} (${b.before} now → ${b.add})`).join(', ')}. The old questions are backed up and can be restored under “Version before the last upload”. Other banks are not touched.`)}
              </div>
            )}
          </>
        )}
        <div className="modal-actions" style={{ flexWrap: 'wrap' }}>
          <button className="btn-line sm" data-testid="bank-up-cancel" disabled={busy && !!p} onClick={() => (confirm ? setConfirm(false) : onClose())}>
            {confirm ? t('返回', 'Back') : p && p.bad ? t('取消,回去改文件', 'Cancel and fix the file') : t('取消', 'Cancel')}
          </button>
          {p && (
            <button className="btn-navy sm" data-testid="bank-up-save" disabled={busy || p.ok === 0} onClick={save}
              style={p.ok === 0 ? { opacity: 0.45, cursor: 'default' } : undefined}>
              {confirm ? t(`确定,替换这 ${p.banks.length} 份题库`, `Yes, replace these ${p.banks.length} bank(s)`)
                : p.ok === 0 ? t('没有可以导入的题', 'Nothing to import')
                : p.bad ? t(`跳过有问题的 ${p.bad} 行,导入其余 ${p.ok} 题`, `Skip the ${p.bad} problem row(s) and import the other ${p.ok}`)
                  : t(`导入 ${p.ok} 题`, `Import ${p.ok} question(s)`)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/* 题库表格下面:每份题库最近一次上传(或恢复)之前的版本,可以恢复。tick 变了就重新取 */
export function BankBackups({ tick, onRestored }: { tick: string; onRestored: () => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [list, setList] = useState<BackupInfo[]>([]);
  const [ask, setAsk] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    fetch('/api/train/quiz/backup').then(async (r) => { const j = await r.json().catch(() => ({})); if (live && r.ok) setList((j as { backups: BackupInfo[] }).backups || []); });
    return () => { live = false; };
  }, [tick]);
  if (!list.length) return null;
  const name = (b: BackupInfo) => (lang === 'zh' ? b.zh : b.en);
  const what = (b: BackupInfo) => (b.kind === 'restore' ? t('恢复之前的版本', 'Version before the restore') : b.kind === 'replace' ? t('上传(整份替换)之前的版本', 'Version before the upload (replace)') : t('上传(加在后面)之前的版本', 'Version before the upload (append)'));
  async function restore(b: BackupInfo) {
    setBusy(true);
    const r = await fetch('/api/train/quiz/backup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.id }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false); setAsk(null);
    if (!r || !r.ok) { setToast((j as { error?: string }).error || t('恢复失败', 'Restore failed')); return; }
    setList((j as { backups: BackupInfo[] }).backups || []);
    setToast(t(`${name(b)} 已恢复成 ${b.n} 题的那一版`, `${name(b)} restored to the version with ${b.n} question(s)`));
    onRestored();
  }
  return (
    <div data-testid="bank-bak" style={{ borderTop: '1px solid var(--row-line)', padding: '10px 18px 14px' }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 4 }}>
        <b style={{ fontSize: 12.5 }}>{t('最近一次上传前的版本', 'Version before the last upload')}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('每份题库被上传改动之前的题都留了一份;恢复只换这一份题库的题,及格线和已经考过的成绩不动', 'The questions of each bank are kept before an upload changes them; restoring only swaps that bank’s questions — pass marks and past results stay as they are')}</span>
      </div>
      {list.map((b) => (
        <div key={b.id} data-testid="bank-bak-row" data-key={b.key} data-kind={b.kind} data-n={b.n} data-now={b.now} style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, padding: '6px 0', borderTop: '1px solid var(--row-line)' }}>
          <b style={{ minWidth: 120 }}>{name(b)}</b>
          <span>{what(b)}:<b className="tnum">{b.n}</b> {t('题', 'question(s)')} <span style={{ color: 'var(--text2)' }}>({t(`现在 ${b.now} 题`, `${b.now} now`)})</span></span>
          <span style={{ color: 'var(--text2)' }}>{b.by} · {new Date(b.at).toLocaleString()}{b.file ? ` · ${b.file}` : ''}</span>
          <div style={{ flex: 1 }} />
          {ask === b.id ? (
            <span data-testid="bank-bak-confirm" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', color: RED }}>
              {t(`把「${b.zh}」现在的 ${b.now} 题换回这一版的 ${b.n} 题?现在的题也会留一份。`, `Swap the ${b.now} question(s) now in “${b.en}” back to this version’s ${b.n}? The current ones are kept too.`)}
              <button className="btn-line sm" disabled={busy} onClick={() => setAsk(null)}>{t('不了', 'No')}</button>
              <button className="btn-navy sm" data-testid="bank-bak-ok" disabled={busy} onClick={() => restore(b)}>{t('确定恢复', 'Restore')}</button>
            </span>
          ) : (
            <button className="btn-line sm" data-testid="bank-bak-restore" onClick={() => setAsk(b.id)}>↩ {t('恢复', 'Restore')}</button>
          )}
        </div>
      ))}
    </div>
  );
}
