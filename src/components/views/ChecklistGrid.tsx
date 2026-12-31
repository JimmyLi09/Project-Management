'use client';

/* ===== REQ-103 · 信息清单的表格(对外清单)=====
   一项一行,像 Excel 一样:点格子就改,离开格子就保存(用的还是原来的保存动作 editCl / setClStatus …);
   Enter 到下一行同一栏,Tab 到右边一格,Esc 放弃这一格。
   Latest Info 那一格可以贴图(新字段 infoShots,和参考图分开);可以从 Excel 复制几行几栏粘贴进来(先确认再写)。
   数据还是平台原来那一份,规则在 lib/grid103.ts 和服务端,这里只管画和交互。 */
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ItemReceipts } from './ReceiptLog';
import { MatBar, MatForm } from './MatChange';
import { useStore, useWho } from '../store';
import { svcColor, svcName } from '@/lib/templates';
import { todayMid } from '@/lib/project';
import { ALL, clGroups, projectSvcs, type ClScope } from '@/lib/sharedChecklist';
import { cellLabel, type ClFields } from '@/lib/clCells';
import {
  gridGroups103, parseTsv103, pasteCells103, pasteCols103, planPaste103, rowSvc103, statusCounts103, statusMeta103, STATUS103,
  type Cols103, type GridGroup103, type GridRow103, type PasteCol103, type PastePlan103,
} from '@/lib/grid103';
import { useLang } from '@/lib/i18n';
import { Avatar } from '../ui';
import type { ChecklistGroup, ChecklistItem, ChecklistStatus, Project } from '@/lib/types';

type Open = { id: string; cell?: string } | null;
type T = (zh: string, en: string) => string;

/* 图片的处理沿用参考图的做法:压到 560 宽以内的 JPEG */
function imageToDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const rd = new FileReader();
    rd.onerror = () => reject(new Error('read'));
    rd.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('read'));
      img.onload = () => {
        const mx = 560;
        let w = img.width, h = img.height;
        if (w > mx) { h = Math.round((h * mx) / w); w = mx; }
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        try {
          c.getContext('2d')!.drawImage(img, 0, 0, w, h);
          resolve(c.toDataURL('image/jpeg', 0.6));
        } catch { reject(new Error('process')); }
      };
      img.src = e.target!.result as string;
    };
    rd.readAsDataURL(f);
  });
}
function imagesFrom(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const out: File[] = [];
  if (dt.files && dt.files.length) for (let i = 0; i < dt.files.length; i++) if (dt.files[i].type.startsWith('image/')) out.push(dt.files[i]);
  if (!out.length && dt.items) for (let i = 0; i < dt.items.length; i++) {
    const it = dt.items[i];
    if (it.kind === 'file' && it.type.startsWith('image/')) { const f = it.getAsFile(); if (f) out.push(f); }
  }
  return out;
}

/* Enter:到下一行的同一栏(分组行上没有格子,自然就跳过去了);已经是最后一行就只是离开这一格 */
function moveDown(el: HTMLElement) {
  const col = el.getAttribute('data-gx');
  const table = el.closest('table');
  if (!col || !table) return;
  const all = Array.from(table.querySelectorAll<HTMLElement>(`[data-gx="${col}"]`));
  const nx = all[all.indexOf(el) + 1];
  if (!nx) { el.blur(); return; }
  nx.focus();
  if (nx instanceof HTMLInputElement && nx.type === 'text') nx.select();
}
const composing = (e: React.KeyboardEvent) => e.nativeEvent.isComposing || e.keyCode === 229;

/* 一格文字:自己记着正在改的值;离开格子才保存;Esc 放回原值。
   没在改的时候跟着服务器的值走(比如填了 Latest Info,日期那一格自动变成今天) */
function useCell(value: string, save: (v: string) => Promise<boolean>) {
  const [v, setV] = useState(value);
  const dirty = useRef(false);
  const cur = useRef(v);
  cur.current = v;
  useEffect(() => { if (!dirty.current) setV(value); }, [value]);
  return {
    v,
    set: (x: string) => { dirty.current = true; setV(x); },
    commit: () => {
      if (!dirty.current) return;
      dirty.current = false;
      const now = cur.current;
      if (now === value) return;
      save(now).then((ok) => { if (!ok && !dirty.current) setV(value); });
    },
    cancel: () => { dirty.current = false; setV(value); },
  };
}
type CellProps = { gx: string; value: string; save: (v: string) => Promise<boolean>; placeholder?: string; testid?: string; className?: string; title?: string; tabIndex?: number };
function GxText({ gx, value, save, placeholder, testid, className, title, tabIndex, type = 'text', list }: CellProps & { type?: 'text' | 'date'; list?: string }) {
  const c = useCell(value, save);
  return (
    <input className={`${className || 'gx'}${type === 'date' && !c.v ? ' gx-empty' : ''}`} type={type} data-gx={gx} data-testid={testid} value={c.v} placeholder={placeholder} title={title} list={list} tabIndex={tabIndex}
      onChange={(e) => c.set(e.target.value)} onBlur={c.commit}
      onKeyDown={(e) => {
        if (composing(e)) return;
        if (e.key === 'Escape') { c.cancel(); e.currentTarget.blur(); }
        else if (e.key === 'Enter') { e.preventDefault(); moveDown(e.currentTarget); }
      }} />
  );
}
/* 备注可以换行(Alt / Shift + Enter);内容多了格子自己长高 */
function GxArea({ gx, value, save, placeholder, testid, hot }: CellProps & { hot?: boolean }) {
  const c = useCell(value, save);
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = '';
    if (c.v.length > 14 || c.v.includes('\n')) el.style.height = `${Math.min(el.scrollHeight + 2, 168)}px`;
  }, [c.v]);
  return (
    <textarea ref={ref} className={`gx${hot ? ' gx-hot' : ''}`} rows={1} data-gx={gx} data-testid={testid} value={c.v} placeholder={placeholder}
      onChange={(e) => c.set(e.target.value)} onBlur={c.commit}
      onKeyDown={(e) => {
        if (composing(e)) return;
        if (e.key === 'Escape') { c.cancel(); e.currentTarget.blur(); return; }
        if (e.key !== 'Enter') return;
        if (e.shiftKey) return;   // Shift + Enter:换行(浏览器自己处理)
        e.preventDefault();
        if (e.altKey) {           // Alt + Enter:和 Excel 一样在格子里换行
          const el = e.currentTarget, s = el.selectionStart, en = el.selectionEnd;
          const next = c.v.slice(0, s) + '\n' + c.v.slice(en);
          c.set(next);
          requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 1; });
        } else moveDown(e.currentTarget);
      }} />
  );
}

function Thumbs({ list, canDel, onOpen, onDel, testid, t }: { list: string[]; canDel: boolean; onOpen: (s: string) => void; onDel: (i: number) => void; testid: string; t: T }) {
  return (
    <>
      {list.map((s, i) => (
        <span key={i} className="gx-thumb" data-testid={testid}>
          <img src={s} alt="" title={t('点击放大', 'Click to enlarge')} onClick={() => onOpen(s)} />
          {canDel && <button tabIndex={-1} title={t('删除这张图', 'Remove this image')} data-testid={`${testid}-del`} onClick={() => onDel(i)}>✕</button>}
        </span>
      ))}
    </>
  );
}

export default function ChecklistGrid({ p, scope, ed, manage, cols, openRec, setOpenRec, onLightbox, onSyncPick, history, addPanel }: {
  p: Project; scope: ClScope; ed: boolean; manage: boolean; cols: Cols103;
  openRec: Open; setOpenRec: (o: Open) => void;
  onLightbox: (src: string) => void; onSyncPick: (id: string) => void;
  history: (it: ChecklistItem, close: () => void) => React.ReactNode;
  addPanel: (g: ChecklistGroup, gi: number) => React.ReactNode;
}) {
  const { dispatch, setToast } = useStore();
  const { lang, t, dual } = useLang();
  const who = useWho();
  const today = todayMid();
  const svcs = projectSvcs(p);
  const flat = !!p.noCategories;
  const short = (k: string) => svcName(k, lang).replace(/^其他\s*/, '');
  const groups = useMemo(() => gridGroups103(p, scope, today), [p, scope, today.getTime()]);   // eslint-disable-line react-hooks/exhaustive-deps
  const counts = statusCounts103(groups);
  const [collapsed, setCollapsed] = useState<Record<number, boolean>>({});
  const [openMat, setOpenMat] = useState<Open>(null);
  const [openHist, setOpenHist] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ gi: number; id: string } | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [paste, setPaste] = useState<{ plan: PastePlan103; gi: number; from: string; col: PasteCol103; group: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [focusNew, setFocusNew] = useState<number | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  const nCols = 6 + (cols.owner ? 1 : 0) + (cols.ref ? 1 : 0);
  const withCell = (cell?: string) => (cell ? { cell } : {});
  const sameOpen = (o: Open, r: GridRow103) => !!o && o.id === r.it.id && (o.cell || '') === (r.cell || '');
  const colName: Record<PasteCol103, string> = {
    desc: 'Description', status: 'Status', info: 'Latest Info', date: 'Latest Info Date', note: t('备注 / 下一步', 'Notes / next step'), owner: t('负责人', 'Owner'),
  };

  /* 改了一项共用的:提示一句别的业务也同步了(本来就是同一条) */
  const synced = (it: ChecklistItem) => {
    const all = it.svcs || [];
    if (!it.cells && all.length > 1 && all.some((k) => k !== scope)) setToast(t(`已同步到 ${all.map((k) => svcName(k, 'zh')).join('、')}`, `Synced to ${all.map((k) => svcName(k, 'en')).join(', ')}`));
  };
  const edit = (r: GridRow103, field: 'date' | 'remark' | 'zh' | 'en' | 'owner' | 'received', note = true) => (value: string) =>
    dispatch(p.id, { type: 'editCl', item: r.it.id!, field, value, ...(field === 'zh' || field === 'en' ? {} : withCell(r.cell)) }).then((ok) => { if (ok && note) synced(r.it); return ok; });
  const setStatus = (r: GridRow103, value: ChecklistStatus) =>
    dispatch(p.id, { type: 'setClStatus', item: r.it.id!, value, ...withCell(r.cell) }).then((ok) => { if (ok) synced(r.it); return ok; });
  async function attach(kind: 'info' | 'ref', r: GridRow103, files: File[]) {
    for (const f of files) {
      if (!f.type.startsWith('image/')) { alert(t('只支持图片文件', 'Only image files are supported')); continue; }
      let data: string;
      try { data = await imageToDataUrl(f); } catch { alert(t('无法读取图片', 'Could not read image')); continue; }
      await dispatch(p.id, { type: kind === 'info' ? 'attachInfoShot' : 'attachShot', item: r.it.id!, data, ...withCell(r.cell) });
    }
  }
  const filled = (c: ClFields) => c.status !== 'pending' || !!(c.received || c.remark || c.date) || !!(c.receipts || []).length || !!(c.shots || []).length || !!(c.infoShots || []).length;
  function removeItem(it: ChecklistItem) {
    const has = it.cells ? Object.values(it.cells).some(filled) : filled(it as ClFields);
    const shared = (it.svcs || []).length > 1;
    if ((has || shared) && !confirm(shared
      ? t(`「${it.zh}」是 ${(it.svcs || []).map(short).join('、')} 共用的,移除后这几个业务都没有这一项(可以在「已移除的项」恢复)。确定移除?`, `“${it.en || it.zh}” is shared by ${(it.svcs || []).map(short).join(', ')}. Removing it removes it for all of them (restorable from “Removed items”). Remove?`)
      : t(`「${it.zh}」已经填了内容,确定移除?(可以在「已移除的项」恢复)`, `“${it.en || it.zh}” has content. Remove it? (Restorable from “Removed items”.)`))) return;
    dispatch(p.id, { type: 'removeItem', item: it.id! }).then((ok) => ok && setToast(t('已移到「已移除的项」,可以恢复', 'Moved to “Removed items” — restorable')));
  }
  function addRow(gi: number) {
    dispatch(p.id, { type: 'addItem', gi, svcs: scope === ALL ? svcs : [scope] }).then((ok) => {
      if (!ok) return;
      setCollapsed((s) => ({ ...s, [gi]: false }));
      setFocusNew(gi);
      setToast(t('加了一行,直接在格子里填', 'Row added — type straight into the cells'));
    });
  }
  /* 新加的一行:光标放到它的名字上、全选,直接打字就是改名 */
  useEffect(() => {
    if (focusNew === null) return;
    const rows = tableRef.current?.querySelectorAll<HTMLElement>(`tr[data-gi="${focusNew}"]`);
    const el = rows && rows.length ? rows[rows.length - 1].querySelector<HTMLInputElement>('[data-gx="zh"]') : null;
    setFocusNew(null);
    if (el) { el.focus(); el.select(); el.scrollIntoView({ block: 'nearest' }); }
  }, [focusNew, p]);

  /* ── 从 Excel 粘贴 / 贴图 ── */
  const flatRows = groups.flatMap((g) => g.rows);
  function onPaste(e: React.ClipboardEvent) {
    if (!ed) return;
    const el = e.target as HTMLElement;
    const gx = el.getAttribute?.('data-gx');
    const key = el.closest?.('tr[data-row]')?.getAttribute('data-row');
    const row = flatRows.find((r) => r.key === key);
    if (!gx || !row) return;
    const text = e.clipboardData.getData('text/plain');
    /* 没有文字、只有图片:Latest Info 那一格贴的是「最新情况的图」,参考图那一格贴的是参考图。
       (从 Excel 复制格子时剪贴板里也带一张图,所以有文字就按文字算) */
    if (!text) {
      const imgs = imagesFrom(e.clipboardData);
      if (imgs.length && (gx === 'info' || gx === 'ref')) { e.preventDefault(); attach(gx, row, imgs); }
      return;
    }
    const matrix = parseTsv103(text);
    const multi = matrix.length > 1 || (matrix[0]?.length || 0) > 1;
    if (!multi) return;                                   // 只有一格:就是普通的粘贴
    if (gx === 'note' && !text.includes('\t')) return;    // 备注里贴几行字 = 文字
    if (gx === 'ref') return;
    e.preventDefault();
    const col: PasteCol103 = gx === 'zh' || gx === 'en' ? 'desc' : (gx as PasteCol103);
    const g = groups.find((x) => x.gi === row.gi)!;
    const pool = flat ? flatRows : g.rows;
    const rows = pool.slice(pool.indexOf(row)).map((r) => ({ item: r.it.id!, ...withCell(r.cell), first: r.first }));
    const last = flat ? flatRows[flatRows.length - 1] : row;
    const plan = planPaste103({ rows, col, descField: gx === 'en' ? 'en' : 'zh', cols: pasteCols103(cols), matrix, today });
    const lastG = groups.find((x) => x.gi === last.gi)!;
    setPaste({ plan, gi: last.gi, from: `#${row.no} ${lang === 'zh' ? row.it.zh : row.it.en || row.it.zh}`, col, group: lang === 'zh' ? lastG.g.group : lastG.g.groupEn || lastG.g.group });
  }
  function doPaste() {
    if (!paste || busy) return;
    const { plan, gi } = paste;
    setBusy(true);
    dispatch(p.id, { type: 'pasteCl', gi, svcs: scope === ALL ? svcs : [scope], edits: plan.edits, adds: plan.adds, rows: plan.nRows, cols: plan.nCols }).then((ok) => {
      setBusy(false);
      if (!ok) return;
      setPaste(null);
      const bad = [
        plan.badStatus ? t(`有 ${plan.badStatus} 格状态没认出`, `${plan.badStatus} status cell${plan.badStatus === 1 ? '' : 's'} not recognised`) : '',
        plan.badDate ? t(`有 ${plan.badDate} 格日期没认出`, `${plan.badDate} date cell${plan.badDate === 1 ? '' : 's'} not recognised`) : '',
      ].filter(Boolean).join(t(';', '; '));
      setToast(t(`已填 ${plan.nRows} 行 × ${plan.nCols} 栏,新加 ${plan.adds.length} 行`, `Filled ${plan.nRows} rows × ${plan.nCols} columns, ${plan.adds.length} new`) + (bad ? t(`;${bad}(没改)`, `; ${bad} (left unchanged)`) : ''));
    });
  }

  /* Tab:到右边一格(一行到头就是下一行的第一格),Shift + Tab 反过来。
     自己接管是因为日期格里浏览器会先在 月 / 日 / 年 三段之间跳,Description 一格里有中、英两行(英文名那一行点进去改,Tab 不停在上面) */
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || !tableRef.current) return;
    const el = e.target as HTMLElement;
    if (!el.getAttribute || !el.getAttribute('data-gx')) return;
    const all = Array.from(tableRef.current.querySelectorAll<HTMLElement>('[data-gx]')).filter((x) => x.tabIndex >= 0);
    let i = all.indexOf(el), nx: HTMLElement | undefined;
    if (i < 0) {   // 在英文名那一行:往右是 Status,往左回到中文名
      const zh = el.closest('td')?.querySelector<HTMLElement>('[data-gx="zh"]');
      i = zh ? all.indexOf(zh) : -1;
      if (i < 0) return;
      nx = e.shiftKey ? all[i] : all[i + 1];
    } else nx = all[i + (e.shiftKey ? -1 : 1)];
    if (!nx) return;   // 表的第一格 / 最后一格:照常离开表格
    e.preventDefault();
    nx.focus();
    if (nx instanceof HTMLInputElement && nx.type === 'text') nx.select();
  }

  const subOf = (it: ChecklistItem) => (lang === 'zh' ? it.sub : it.subEn || it.sub) || '';
  const secOf = (it: ChecklistItem) => (lang === 'zh' ? it.sec : it.secEn || it.sec) || '';

  function descCell(r: GridRow103) {
    const it = r.it;
    const shared = (it.svcs || []).length > 1;
    const sep = it.mode === 'sep' && !!it.cells;
    const histN = (it.history || []).length;
    const name = lang === 'zh' ? it.zh : it.en || it.zh;
    const marks = (
      <>
        {r.cell && <span className="gx-tag" data-testid="cl-cell-label" style={{ borderLeft: `3px solid ${svcColor(rowSvc103(p, r))}` }}>{cellLabel(p, r.cell, lang)}</span>}
        {r.first && it.cells && !sep && (
          <span className="gx-tag" data-testid="cl-inst" style={{ background: '#eef1fb', color: '#3b4f8f' }}
            title={t('同一业务的每一份各一格,各自有状态、内容和收料记录', 'One cell per instance of the service — each with its own status, content and records')}>{t('规格项', 'Spec')}</span>
        )}
        {r.first && sep && <span className="gx-tag" data-testid="cl-sep" style={{ background: '#fdf3e6', color: '#8f5b1d' }} title={t('每个业务各填各的', 'Each service fills its own')}>{t('单独填', 'Separate')}</span>}
        {r.first && !shared && svcs.length > 1 && !it.cells && <span className="gx-tag" data-testid="cl-only" title={t('只此业务', 'This service only')}>{short((it.svcs || [])[0] || '')}</span>}
        {r.first && shared && !sep && (
          <span className="gx-sync" data-testid="cl-sync-note" title={t('几个业务共用这一份,改一处各处同步', 'Shared by several services — one record, kept in sync')}>
            ↔ {t('同步到', 'Synced to')} {(it.svcs || []).map(short).join(' · ')}
          </span>
        )}
        {r.first && histN > 0 && (
          <button className="gx-lk" tabIndex={-1} data-testid={`cl-history-btn-${it.id}`}
            title={t('合并重复项、改回同步、删掉一份业务时没被采用的内容都在这里', 'Versions not kept when merging, re-syncing or removing an instance')}
            onClick={() => setOpenHist(openHist === it.id ? null : it.id || null)}>🕘 {histN}</button>
        )}
      </>
    );
    return (
      <td className="gx-c-desc" style={r.cell ? { boxShadow: `inset 3px 0 0 ${svcColor(rowSvc103(p, r))}` } : undefined}>
        {!r.first ? (
          <div className="gx-l2"><span className="gx-ro gx-dim">↳ {name}</span>{marks}</div>
        ) : ed ? (
          <>
            <GxText gx="zh" value={it.zh} save={edit(r, 'zh', false)} placeholder={t('信息项', 'Item (Chinese)')} testid={`cl-zh-${it.id}`} />
            <div className="gx-l2">
              <GxText gx="en" className="gx gx-en" value={it.en} save={edit(r, 'en', false)} placeholder="English" testid={`cl-en-${it.id}`} tabIndex={-1} />
              {marks}
            </div>
          </>
        ) : (
          <>
            <div className="gx-ro" data-testid={`cl-name-${it.id}`}>{name}</div>
            <div className="gx-l2"><span className="gx-ro gx-dim">{lang === 'zh' ? it.en : it.en ? it.zh : ''}</span>{marks}</div>
          </>
        )}
        {r.first && subOf(it) && <div className="gx-subline" data-testid="cl-sub">{subOf(it)}</div>}
        {/* 更多操作:这一项哪些业务需要、同步 / 单独填 */}
        {manage && ed && r.first && (
          <div className="gx-manage">
            {svcs.length > 1 && (
              <span data-testid={`cl-svcs-${it.id}`} style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                {t('适用业务', 'Applies to')}:
                {svcs.map((k) => {
                  const on = (it.svcs || []).includes(k);
                  return (
                    <label key={k} style={{ display: 'inline-flex', gap: 3, alignItems: 'center', cursor: 'pointer' }}>
                      <input type="checkbox" checked={on} data-svc={k} tabIndex={-1}
                        onChange={() => {
                          const next = on ? (it.svcs || []).filter((x) => x !== k) : [...(it.svcs || []), k];
                          if (!next.length) { setToast(t('至少留一个业务;不需要这一项就点行首的 ✕', 'Keep at least one service — use ✕ at the start of the row to remove the item')); return; }
                          dispatch(p.id, { type: 'setItemSvcs', item: it.id!, svcs: next });
                        }} />
                      {short(k)}
                    </label>
                  );
                })}
              </span>
            )}
            {shared && (!sep ? (
              <button className="gx-lk" tabIndex={-1} data-testid={`cl-mode-sep-${it.id}`}
                title={t('每个业务各填一份(先各复制一份现在的内容)', 'Fill separately per service (each starts with a copy of the current content)')}
                onClick={() => dispatch(p.id, { type: 'setClMode', item: it.id!, mode: 'sep' })}>⇉ {t('单独填', 'Fill separately')}</button>
            ) : (
              <button className="gx-lk" tabIndex={-1} data-testid={`cl-mode-sync-${it.id}`}
                title={t('几个业务改回共用一份,选以哪一份为准', 'Share one record again — pick which version to keep')}
                onClick={() => onSyncPick(it.id!)}>↔ {t('改回同步', 'Sync again')}</button>
            ))}
          </div>
        )}
      </td>
    );
  }

  function bodyRow(r: GridRow103, g: GridGroup103, ii: number) {
    const it = r.it, c = r.c;
    const k = `${it.id}${r.cell ? '-' + r.cell : ''}`;
    const m = statusMeta103(c.status);
    const info = c.infoShots || [];
    const refs = c.shots && c.shots.length ? c.shots : ((c as { shot?: string }).shot ? [(c as { shot?: string }).shot!] : []);
    const nRec = (c.receipts || []).length;
    const over = dragOver === it.id && drag && drag.gi === r.gi && drag.id !== it.id;
    const dnd = ed ? {
      onDragOver: (e: React.DragEvent) => { if (drag && drag.gi === r.gi) { e.preventDefault(); setDragOver(it.id || null); } },
      onDrop: (e: React.DragEvent) => {
        if (!drag) return;
        e.preventDefault();
        if (drag.gi === r.gi && drag.id !== it.id) dispatch(p.id, { type: 'reorderItem', item: drag.id, to: it.id! });
        setDrag(null); setDragOver(null);
      },
    } : {};
    const sec = r.first ? secOf(it) : '';
    const prev = g.rows[ii - 1];
    const items = g.rows.filter((x) => x.first);
    const idx = items.findIndex((x) => x.it === it);
    return (
      <React.Fragment key={r.key}>
        {sec && sec !== (prev ? secOf(prev.it) : '') && (
          <tr className="gx-sec" data-testid="cl-sec"><td colSpan={nCols}><div className="gx-stick">{sec}</div></td></tr>
        )}
        <tr className={`gx-r${r.tone === 'late' ? ' gx-late' : r.tone === 'rev' ? ' gx-rev' : ''}${over ? ' gx-over' : ''}${drag && drag.id === it.id ? ' gx-drag' : ''}`}
          data-testid={r.cell ? `cl-cell-${it.id}-${r.cell}` : `cl-row-${it.id}`} data-row={r.key} data-item={it.id} data-gi={r.gi} data-tone={r.tone} data-no={r.no}
          {...(r.cell ? { 'data-cell': cellLabel(p, r.cell, 'zh') } : {})} {...dnd}>
          {/* # */}
          <td className="gx-c-no">
            <span className="gx-n" data-testid="cl-no">{r.no}</span>
            {ed && r.first && (
              <span className="gx-tools">
                <span draggable className="gx-h" data-testid={`cl-drag-${it.id}`} title={t('拖动调整顺序(同一分类内)', 'Drag to reorder within this category')}
                  onDragStart={(e) => { setDrag({ gi: r.gi, id: it.id! }); e.dataTransfer.effectAllowed = 'move'; }}
                  onDragEnd={() => { setDrag(null); setDragOver(null); }}>⠿</span>
                <button tabIndex={-1} className="gx-del" data-testid={`cl-remove-${it.id}`} title={t('移除这一项(可在「已移除的项」恢复)', 'Remove this item (restorable from “Removed items”)')}
                  onClick={() => removeItem(it)}>✕</button>
              </span>
            )}
            {ed && manage && r.first && (
              <span className="gx-tools" style={{ visibility: 'visible' }}>
                <button tabIndex={-1} title={t('上移', 'Move up')} disabled={idx === 0} onClick={() => dispatch(p.id, { type: 'moveItem', item: it.id!, dir: -1, scope })}>▲</button>
                <button tabIndex={-1} title={t('下移', 'Move down')} disabled={idx === items.length - 1} onClick={() => dispatch(p.id, { type: 'moveItem', item: it.id!, dir: 1, scope })}>▼</button>
              </span>
            )}
          </td>
          {descCell(r)}
          {/* Status */}
          <td>
            {ed ? (
              <select className="gx-st" data-gx="status" data-testid={`cl-status-${k}`} value={c.status} style={{ background: m.bg, color: m.fg }}
                onChange={(e) => setStatus(r, e.target.value as ChecklistStatus)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); moveDown(e.currentTarget); } }}>
                {STATUS103.map((s) => <option key={s.k} value={s.k}>{lang === 'zh' ? s.zh : s.en}</option>)}
              </select>
            ) : (
              <span className="gx-st gx-st-ro" data-testid={`cl-status-ro-${k}`} data-status={c.status} style={{ background: m.bg, color: m.fg }}>{lang === 'zh' ? m.zh : m.en}</span>
            )}
            {r.tone === 'late' && <div className="gx-late-tip" data-testid="cl-late">{t('已过约定日期', 'Past the agreed date')}</div>}
          </td>
          {/* Latest Info:文字 = 收到内容;下面是最新情况的图片、记录、版本 */}
          <td data-testid={`cl-info-cell-${k}`}
            onDragOver={ed ? (e) => { if (!drag) e.preventDefault(); } : undefined}
            onDrop={ed ? (e) => { if (drag) return; const f = imagesFrom(e.dataTransfer); if (f.length) { e.preventDefault(); e.stopPropagation(); attach('info', r, f); } } : undefined}>
            {ed
              ? <GxText gx="info" value={c.received || ''} save={edit(r, 'received')} testid={`cl-info-${k}`} placeholder={t('收到了什么 / 最新情况', 'What was received / latest')}
                  title={t('填了以后自动变「已收到」并填今天;这一格里可以 Ctrl+V 贴截图', 'Filling this sets Received + today. Paste a screenshot here with Ctrl+V.')} />
              : <div className="gx-ro">{c.received || ''}</div>}
            {(
              <div className="gx-foot">
                <Thumbs list={info} canDel={ed} onOpen={onLightbox} t={t} testid="cl-info-img"
                  onDel={(i) => dispatch(p.id, { type: 'removeInfoShot', item: it.id!, idx: i, ...withCell(r.cell) })} />
                {ed && (
                  <label className="gx-lk gx-hov" data-testid={`cl-info-add-${k}`} title={t('选图片;也可以点一下这一格再 Ctrl+V,或把图片拖进来', 'Pick images — or click the cell and press Ctrl+V, or drag images in')}>
                    + {t('贴图', 'Image')}
                    <input type="file" accept="image/*" multiple tabIndex={-1} style={{ display: 'none' }}
                      onChange={(e) => { const f = e.target.files ? Array.from(e.target.files) : []; e.target.value = ''; attach('info', r, f); }} />
                  </label>
                )}
                {(nRec > 0 || ed) && (
                  <button tabIndex={-1} className={`gx-lk${nRec ? '' : ' gx-quiet gx-hov'}`} data-testid={`cl-rec-btn-${k}`}
                    title={t('查看 / 追加这一项的收料记录(多次收料不会互相覆盖)', 'View / append this item’s receiving records — versions never overwrite each other')}
                    onClick={() => setOpenRec(sameOpen(openRec, r) ? null : { id: it.id!, cell: r.cell })}>
                    {t('记录', 'Records')} ({nRec})
                  </button>
                )}
                <MatBar compact p={p} it={it} c={c} cell={r.cell} canEd={ed} open={sameOpen(openMat, r)}
                  onToggle={() => setOpenMat(sameOpen(openMat, r) ? null : { id: it.id!, cell: r.cell })} />
              </div>
            )}
          </td>
          {/* Latest Info Date */}
          <td>
            {ed
              ? <GxText gx="date" type="date" value={c.date || ''} save={edit(r, 'date')} testid={`cl-date-${k}`} />
              : <div className="gx-ro">{c.date || ''}</div>}
          </td>
          {/* 备注 / 下一步 */}
          <td>
            <div className="gx-note">
              {ed
                ? <GxArea gx="note" value={c.remark || ''} save={edit(r, 'remark')} testid={`cl-remark-${k}`} hot={!!c.highlight} placeholder={t('下一步 / 备注', 'Next step / note')} />
                : <div className={`gx-ro${c.highlight ? ' gx-hot' : ''}`} style={{ whiteSpace: 'pre-wrap' }} data-testid={`cl-remark-${k}`}>{c.remark || ''}</div>}
              {ed && (c.remark || c.highlight) && (
                <button tabIndex={-1} className="gx-star" title={c.highlight ? t('取消重点', 'Unmark important') : t('标为重点', 'Mark important')}
                  style={{ color: c.highlight ? '#D98A12' : '#c2cad3' }}
                  onClick={() => dispatch(p.id, { type: 'toggleHighlight', item: it.id!, ...withCell(r.cell) })}>{c.highlight ? '★' : '☆'}</button>
              )}
            </div>
          </td>
          {cols.owner && (
            <td data-testid={`cl-owner-cell-${k}`}>
              {ed
                ? <GxText gx="owner" value={c.owner || ''} save={edit(r, 'owner', false)} list="cl-owner-names" testid={`cl-owner-${k}`} placeholder={t('未指派', 'Unassigned')} />
                : c.owner ? <span className="gx-ro" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Avatar name={c.owner} size={20} />{who(c.owner)}</span> : null}
            </td>
          )}
          {cols.ref && (
            <td data-testid={`cl-ref-cell-${k}`}
              onDragOver={ed ? (e) => { if (!drag) e.preventDefault(); } : undefined}
              onDrop={ed ? (e) => { if (drag) return; const f = imagesFrom(e.dataTransfer); if (f.length) { e.preventDefault(); e.stopPropagation(); attach('ref', r, f); } } : undefined}>
              <div className="gx-foot" style={{ paddingTop: 3 }}>
                <Thumbs list={refs} canDel={ed} onOpen={onLightbox} t={t} testid="cl-ref-img"
                  onDel={(i) => dispatch(p.id, { type: 'removeShot', item: it.id!, shotIdx: i, ...withCell(r.cell) })} />
                {ed ? (
                  <label className="gx-lk" tabIndex={0} data-gx="ref" data-testid={`cl-ref-add-${k}`}
                    title={t('点击选择,或拖入 / 粘贴图片(可多张)', 'Click to select, or drag / paste images (multiple)')}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); moveDown(e.currentTarget); } }}>
                    + {t('加', 'Add')}
                    <input type="file" accept="image/*" multiple tabIndex={-1} style={{ display: 'none' }}
                      onChange={(e) => { const f = e.target.files ? Array.from(e.target.files) : []; e.target.value = ''; attach('ref', r, f); }} />
                  </label>
                ) : refs.length === 0 ? <span className="gx-dim" style={{ fontSize: 11.5 }}>{t('暂无参考图', 'No reference')}</span> : null}
              </div>
            </td>
          )}
        </tr>
        {/* 展开的:这一格的全部收料记录、收到新版本、修改记录 */}
        {sameOpen(openRec, r) && (
          <tr className="gx-x"><td colSpan={nCols}><div className="gx-stick">
            <ItemReceipts key={r.key} p={p} item={it.id!} cell={r.cell} cellName={r.cell ? cellLabel(p, r.cell, lang) : undefined}
              receipts={c.receipts || []} canEd={ed} onClose={() => setOpenRec(null)} />
          </div></td></tr>
        )}
        {sameOpen(openMat, r) && (
          <tr className="gx-x"><td colSpan={nCols}><div className="gx-stick">
            <MatForm key={`mat-${r.key}`} p={p} it={it} cell={r.cell} cellName={r.cell ? cellLabel(p, r.cell, lang) : undefined} onClose={() => setOpenMat(null)} />
          </div></td></tr>
        )}
        {openHist === it.id && r.first && (
          <tr className="gx-x"><td colSpan={nCols}><div className="gx-stick">{history(it, () => setOpenHist(null))}</div></td></tr>
        )}
      </React.Fragment>
    );
  }

  const lastGi = groups.length ? groups[groups.length - 1].gi : -1;
  return (
    <>
      <div className="gx-count" data-testid="cl-grid-count">
        <span>{t(`共 ${counts.total} 项`, `${counts.total} item${counts.total === 1 ? '' : 's'}`)}</span>
        {STATUS103.filter((s) => counts.by[s.k]).map((s) => (
          <span key={s.k} className="gx-tag" data-status={s.k} style={{ background: s.bg, color: s.fg }}>{lang === 'zh' ? s.zh : s.en} {counts.by[s.k]}</span>
        ))}
      </div>
      <div className="gx-wrap" data-testid="cl-grid-wrap">
        <table className={`gxt${cols.owner && cols.ref ? ' gx-w2' : cols.owner || cols.ref ? ' gx-w1' : ''}`} ref={tableRef} data-testid="cl-grid" data-ro={ed ? '0' : '1'} onPaste={onPaste} onKeyDown={onKeyDown}>
          <colgroup>
            <col className="gx-col-no" /><col className="gx-col-desc" /><col className="gx-col-st" /><col className="gx-col-info" /><col className="gx-col-date" /><col />
            {cols.owner && <col className="gx-col-owner" />}{cols.ref && <col className="gx-col-ref" />}
          </colgroup>
          <thead>
            <tr>
              <th className="gx-c-no">#</th>
              <th className="gx-c-desc">Description{lang === 'zh' ? ' 信息项' : ''}</th>
              <th>Status{lang === 'zh' ? ' 状态' : ''}</th>
              <th>Latest Info{lang === 'zh' ? ' 最新情况' : ''}</th>
              <th>Latest Info Date</th>
              <th>{t('备注 / 下一步', 'Notes / next step')}</th>
              {cols.owner && <th data-testid="cl-th-owner">{t('负责人', 'Owner')}</th>}
              {cols.ref && <th data-testid="cl-th-ref">{t('参考图', 'Reference')}</th>}
            </tr>
          </thead>
          {groups.length === 0 && (
            <tbody><tr><td colSpan={nCols} style={{ padding: '22px 16px', color: 'var(--text2)' }} data-testid="cl-grid-empty">
              {t('这个标签下还没有信息项。', 'No items under this tab yet.')}
              {ed && clGroups(p).length === 0 && (
                <button className="gx-lk" style={{ marginLeft: 10 }} data-testid="cl-add-first"
                  onClick={() => dispatch(p.id, { type: 'addGroup', name: t('特殊需求', 'Special requirements'), svcs: scope === ALL ? svcs : [scope] })}>+ {t('加一行', 'Add a row')}</button>
              )}
            </td></tr></tbody>
          )}
          {groups.map((g) => {
            const isCol = !flat && !!collapsed[g.gi];
            return (
              <tbody key={g.gi} data-testid="cl-group" data-key={g.g.key || ''} data-gi={g.gi}>
                {!flat && (
                  <tr className="gx-g" data-testid="cl-group-row">
                    <td colSpan={nCols}>
                      <div className="gx-stick gx-gin">
                        <button className="gx-gbtn" tabIndex={-1} data-testid="cl-group-toggle" onClick={() => setCollapsed((s) => ({ ...s, [g.gi]: !s[g.gi] }))}>
                          <span style={{ display: 'inline-block', transform: isCol ? 'rotate(-90deg)' : 'none', transition: 'transform .15s', color: 'var(--text2)', fontSize: 11 }}>▾</span>
                          <span style={{ width: 9, height: 9, borderRadius: 2, background: g.g.color, flexShrink: 0 }} />
                          <b>{lang === 'zh' ? g.g.group : g.g.groupEn || g.g.group}</b>
                          {(lang === 'zh' || dual) && <span className="gx-dim">{lang === 'zh' ? g.g.groupEn : g.g.group}</span>}
                          <span className="gx-dim" data-testid="cl-group-stat" data-n={g.n} data-conf={g.conf} data-pct={g.pct}>
                            · {t(`${g.n} 项 · 已确认 ${g.conf}`, `${g.n} item${g.n === 1 ? '' : 's'} · ${g.conf} approved`)} · <span style={g.pct >= 100 ? { color: 'var(--success)', fontWeight: 700 } : undefined}>{g.pct}%</span>
                          </span>
                        </button>
                        <span style={{ flex: 1 }} />
                        {ed && manage && (
                          <>
                            <button className="gx-lk" tabIndex={-1} title={t('重命名分类', 'Rename category')}
                              onClick={() => {
                                const name = prompt(t('分类名称(中)', 'Category name'), g.g.group);
                                if (name == null || !name.trim()) return;
                                const nameEn = prompt(t('分类名称(英,可空)', 'Category name (EN, optional)'), g.g.groupEn) ?? g.g.groupEn;
                                dispatch(p.id, { type: 'renameGroup', gi: g.gi, name: name.trim(), nameEn });
                              }}>✎ {t('改名', 'Rename')}</button>
                            <button className="gx-lk" tabIndex={-1} style={{ color: 'var(--danger)' }} title={t('删除分类', 'Delete category')}
                              onClick={() => {
                                const others = g.g.items.length - g.rows.filter((r) => r.first).length;
                                const msg = t(`删除分类「${g.g.group}」?它的 ${g.g.items.length} 个信息项会移到「已移除的项」(可恢复)${others ? `,其中 ${others} 项属于别的业务、当前标签下看不到` : ''}。`,
                                  `Delete category "${g.g.groupEn || g.g.group}"? Its ${g.g.items.length} items move to “Removed items” (restorable)${others ? `; ${others} of them belong to other services` : ''}.`);
                                if (confirm(msg)) dispatch(p.id, { type: 'removeGroup', gi: g.gi });
                              }}>✕ {t('删除分类', 'Delete')}</button>
                          </>
                        )}
                        {ed && <button className="gx-lk gx-add" tabIndex={-1} data-testid="cl-add-row" onClick={() => addRow(g.gi)}>+ {t('加一行', 'Add a row')}</button>}
                      </div>
                    </td>
                  </tr>
                )}
                {!isCol && g.rows.map((r, ii) => bodyRow(r, g, ii))}
                {!isCol && manage && ed && (
                  <tr className="gx-x"><td colSpan={nCols}><div className="gx-stick">{addPanel(g.g, g.gi)}</div></td></tr>
                )}
                {flat && ed && g.gi === lastGi && (
                  <tr className="gx-g"><td colSpan={nCols}><div className="gx-stick gx-gin">
                    <button className="gx-lk gx-add" tabIndex={-1} data-testid="cl-add-row" onClick={() => addRow(g.gi)}>+ {t('加一行', 'Add a row')}</button>
                  </div></td></tr>
                )}
              </tbody>
            );
          })}
        </table>
      </div>
      <div className="gx-legend" data-testid="cl-grid-legend">
        <b>{t('行的颜色', 'Row colours')}</b>
        <span className="gx-tag" style={{ background: '#fdecea', color: '#b91c1c' }}>{t('红', 'Red')}</span>{t('未收到而且已过约定日期', 'pending and past the agreed date')}
        <span className="gx-tag" style={{ background: '#fdf1e6', color: '#b85c1e' }}>{t('橙', 'Orange')}</span>{t('需修订。其他行不上色。', 'needs revision. Other rows are not coloured.')}
      </div>

      {paste && (
        <div className="overlay" onClick={() => !busy && setPaste(null)}>
          <div className="modal" style={{ maxWidth: 520 }} data-testid="cl-paste-modal" onClick={(e) => e.stopPropagation()}>
            <div style={{ padding: '20px 24px' }}>
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--navy900)', marginBottom: 10 }}>{t('从 Excel 粘贴', 'Paste from Excel')}</div>
              {pasteCells103(paste.plan) > 0 ? (
                <div style={{ fontSize: 14, fontWeight: 600 }} data-testid="cl-paste-msg" data-rows={paste.plan.nRows} data-cols={paste.plan.nCols} data-new={paste.plan.adds.length}>
                  {t(`将填 ${paste.plan.nRows} 行 × ${paste.plan.nCols} 栏,其中新加 ${paste.plan.adds.length} 行`,
                    `This fills ${paste.plan.nRows} row${paste.plan.nRows === 1 ? '' : 's'} × ${paste.plan.nCols} column${paste.plan.nCols === 1 ? '' : 's'}, adding ${paste.plan.adds.length} new row${paste.plan.adds.length === 1 ? '' : 's'}`)}
                </div>
              ) : (
                <div style={{ fontSize: 14, fontWeight: 600 }} data-testid="cl-paste-none">{t('复制的内容里没有可以填进去的格子。', 'Nothing in the copied cells can be filled in.')}</div>
              )}
              <div style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 8, lineHeight: 1.7 }}>
                <div>{t(`从「${paste.from}」的「${colName[paste.col]}」这一格起,按栏的顺序往右、往下填。`, `Starting at “${colName[paste.col]}” of “${paste.from}”, filling right and down in column order.`)}</div>
                {paste.plan.adds.length > 0 && <div data-testid="cl-paste-where">{t(`超出现有行的 ${paste.plan.adds.length} 行加在「${paste.group}」的末尾。`, `${paste.plan.adds.length} row${paste.plan.adds.length === 1 ? '' : 's'} beyond the existing ones will be added at the end of “${paste.group}”.`)}</div>}
                {paste.plan.badStatus > 0 && <div style={{ color: '#b85c1e', fontWeight: 600 }} data-testid="cl-paste-bad-status">{t(`有 ${paste.plan.badStatus} 格状态没认出,那${paste.plan.badStatus === 1 ? '一' : '几'}格不改。`, `${paste.plan.badStatus} status cell${paste.plan.badStatus === 1 ? ' was' : 's were'} not recognised and will be left unchanged.`)}</div>}
                {paste.plan.badDate > 0 && <div style={{ color: '#b85c1e', fontWeight: 600 }} data-testid="cl-paste-bad-date">{t(`有 ${paste.plan.badDate} 格日期没认出,那${paste.plan.badDate === 1 ? '一' : '几'}格不改。`, `${paste.plan.badDate} date cell${paste.plan.badDate === 1 ? ' was' : 's were'} not recognised and will be left unchanged.`)}</div>}
                {paste.plan.blank > 0 && <div>{t('空白的格子不会清掉原来的内容。', 'Blank cells do not clear what is already there.')}</div>}
                <div>{t('#、同步标记、收料记录、图片不会被粘贴改动。', '#, sync marks, receiving records and images are not changed by a paste.')}</div>
              </div>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 18 }}>
                <button className="btn-line" data-testid="cl-paste-cancel" disabled={busy} onClick={() => setPaste(null)}>{pasteCells103(paste.plan) > 0 ? t('取消', 'Cancel') : t('知道了', 'OK')}</button>
                {pasteCells103(paste.plan) > 0 && <button className="btn-navy" data-testid="cl-paste-ok" disabled={busy} onClick={doPaste}>{t('确认粘贴', 'Paste')}</button>}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
