'use client';

import React, { useEffect, useState } from 'react';
import ChecklistGrid from './ChecklistGrid';
import { ReceivingLog } from './ReceiptLog';
import { useStore, useWho } from '../store';
import { canEditIn, isFull } from '@/lib/permissions';
import { hasInteriorGroup, interiorAuto, isInteriorGroup } from '@/lib/interior';
import { getBuiltinTemplate, svcColor, svcName } from '@/lib/templates';
import { todayMid } from '@/lib/project';
import { ALL, clGroups, clStats, projectSvcs, type ClScope } from '@/lib/sharedChecklist';
import { cellLabel } from '@/lib/clCells';
import { cleanCols103, COLS103_DEFAULT, PREF_COLS_103, type Cols103 } from '@/lib/grid103';
import { useLang } from '@/lib/i18n';
import { CM, Icon, Pill } from '../ui';
import FragmentBar from '../FragmentBar';
import type { ChecklistItem, ChecklistStatus, Project } from '@/lib/types';

/* REQ-044: 一个项目一张信息清单。上面一排服务标签只是筛选(默认「全部」),
   在任一标签下改,别的标签看到的是同一条数据。 */
export default function ChecklistTab({ p, scope, onScope, onExport }: {
  p: Project; scope: ClScope; onScope: (s: ClScope) => void; onExport: () => void;
}) {
  const { me, dispatch, users, setToast } = useStore();
  const { lang, t } = useLang();
  /* 「更多操作」:分类改名 / 删除、这一项哪些业务需要、同步 / 单独填、从默认项里选、恢复默认、已移除的项。
     REQ-103:改格子、加一行、拖动排序、删除不用先点它(表格里直接做) */
  const [editMode, setEditMode] = useState(false);
  const [lightbox, setLightbox] = useState<string | null>(null);
  /* REQ-042: 两套视图 —— 对外清单(每项只看最新)/ 内部收料记录(全部记录+路径)。
     展开某一项看它的全部收料历史时记下它的 id。 */
  const [view, setView] = useState<'external' | 'log'>('external');
  const [openRec, setOpenRec] = useState<{ id: string; cell?: string } | null>(null);
  /* REQ-050: 改回同步时选以哪一格为准 */
  const [syncPick, setSyncPick] = useState<string | null>(null);
  const ed = canEditIn(me, p, 'checklist');   // REQ-051: 再过权限表
  const assigneeNames = users.filter((u) => u.role !== 'viewer').map((u) => u.name);
  const today = todayMid();
  const svcs = projectSvcs(p);
  const short = (k: string) => svcName(k, lang).replace(/^其他\s*/, '');
  const scopeName = scope === ALL ? t('全部服务合计 · 同步项只算一次,分格的按格算', 'All services · synced items once, split items per cell') : svcName(scope, lang);
  const flat = !!p.noCategories;   // REQ-044: 项目级开关

  /* REQ-103:「多显示」哪几栏记在这个人自己的账号上(换一个浏览器登录还是这样) */
  const [gcols, setGcols] = useState<Cols103>(COLS103_DEFAULT);
  useEffect(() => {
    let live = true;
    fetch(`/api/prefs?k=${PREF_COLS_103}`).then((r) => (r.ok ? r.json() : null)).then((d) => { if (live && d) setGcols(cleanCols103(d.value)); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const toggleCol = (k: keyof Cols103) => {
    const next = { ...gcols, [k]: !gcols[k] };
    setGcols(next);
    fetch('/api/prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: PREF_COLS_103, value: next }) })
      .then((r) => { if (!r.ok) throw new Error(); })
      .catch(() => setToast(t('这次没记住显示哪几栏,刷新后会回到原来的样子', 'Could not save the column choice — it will reset on refresh')));
  };

  /* REQ-003: overdue = 未收到(pending) 且已过截止日。已收到/需修改/已确认等
     都不算逾期(资料已到位或已在处理),避免把「已收到」误报成逾期。
     REQ-044: 按当前标签算 */
  const st = clStats(p, scope, today);
  /* REQ-058:「包含室内部分」开关 —— 项目里有室内资料组、又不是 3D VR/720 / 单元模型(自动包含)时才出;PM / PD / BD 能改 */
  const intShow = hasInteriorGroup(p) && !interiorAuto(p);
  const intEd = ed && (isFull(me) || me.role === 'pm');
  const intN = (p.checklist || []).filter(isInteriorGroup).reduce((n, g) => n + g.items.length, 0);
  const doneN = st.done, totalN = st.total, pendingN = st.pending, overdueN = st.overdue, pct = st.pct;
  const removedN = (p.checklistRemoved || []).length;

  /* 「添加信息项」的常用默认项:当前标签对应服务的模板;「全部」下是所有服务的 */
  function defaultsForGroup(group: string, groupEn: string): { zh: string; en: string }[] {
    const out: { zh: string; en: string }[] = [];
    (scope === ALL ? svcs : [scope]).forEach((k) => {
      const tg = getBuiltinTemplate(k).checklist.find((g) => g[0] === group || g[1] === groupEn);
      (tg ? tg[3] : []).forEach(([zh, en]) => { if (!out.some((x) => x.zh === zh)) out.push({ zh, en }); });
    });
    return out;
  }

  return (
    <>
      {/* REQ-044: 「全部」+ 各服务。服务标签只是筛选 */}
      {svcs.length > 1 && (
        <div data-testid="cl-scope-tabs" style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 16 }}>
          <button className={`chip ${scope === ALL ? 'active' : ''}`} data-scope={ALL}
            style={scope === ALL ? { background: 'var(--navy900)', borderColor: 'var(--navy900)' } : undefined}
            onClick={() => onScope(ALL)}>{t('全部', 'All')}</button>
          {svcs.map((k) => (
            <button key={k} className={`chip ${scope === k ? 'active' : ''}`} data-scope={k}
              style={scope === k ? { background: svcColor(k), borderColor: svcColor(k) } : undefined}
              onClick={() => onScope(k)}>
              {svcName(k, lang)}
            </button>
          ))}
        </div>
      )}

      {/* KPI cards (image7) */}
      <div className="kpi-grid" style={{ marginBottom: 16, display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 14 }}>
        <div className="kpi" style={{ padding: '18px 20px', display: 'flex', alignItems: 'center', gap: 16 }}>
          <div style={{ flex: 1 }}>
            <div className="kpi-label">{t('完成率', 'Completion rate')}</div>
            <div className="tnum" style={{ fontSize: 30, fontWeight: 600, color: 'var(--navy900)', marginTop: 4, lineHeight: 1 }}>{pct}%</div>
            <div data-testid="cl-kpi-done" style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 5 }}>{t(`${doneN} / ${totalN} 项已确认`, `${doneN} / ${totalN} confirmed`)}{svcs.length > 1 ? ` · ${scopeName}` : ''}</div>
          </div>
          <Ring pct={pct} />
        </div>
        <div className="kpi" style={{ padding: '18px 20px' }}>
          <div className="kpi-label">{t('待处理项', 'Pending items')}</div>
          <div className="tnum" data-testid="cl-kpi-pending" style={{ fontSize: 30, fontWeight: 600, color: pendingN ? 'var(--warning)' : 'var(--navy900)', marginTop: 4, lineHeight: 1 }}>{pendingN}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 5 }}>{svcs.length > 1 ? scopeName : t('全部栏目合计', 'across all sections')}</div>
        </div>
        <div className="kpi" style={{ padding: '18px 20px' }}>
          <div className="kpi-label">{t('已逾期项', 'Overdue items')}</div>
          <div className="tnum" data-testid="cl-kpi-overdue" style={{ fontSize: 30, fontWeight: 600, color: overdueN ? 'var(--danger)' : 'var(--navy900)', marginTop: 4, lineHeight: 1 }}>{overdueN}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 5 }}>{svcs.length > 1 ? scopeName : t('需要跟进', 'require action')}</div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="cl-grid-hint">
          {ed
            ? t('点格子直接改,离开格子就保存 · Enter 下一行 · Tab 右边一格 · Esc 放弃', 'Click a cell to edit; it saves when you leave it · Enter = next row · Tab = next cell · Esc = undo')
            : t('你对信息清单是只读的,不能改', 'You have read-only access to the checklist')}
        </div>
        <div style={{ flex: 1 }} />
        {intShow && (
          <label className="btn-line sm" data-testid="cl-interior" title={t('不包含时「室内资料」这一组不显示、不计数、不导出;已填的状态和收料记录都留着', 'When off, the “From Interior” group is hidden, not counted and not exported; its statuses and receipts are kept')}
            style={{ cursor: intEd ? 'pointer' : 'default', display: 'inline-flex', gap: 6, alignItems: 'center', ...(p.includeInterior ? { borderColor: 'var(--navy700)', color: 'var(--navy900)', fontWeight: 600 } : {}) }}>
            <input type="checkbox" checked={!!p.includeInterior} disabled={!intEd} data-testid="cl-interior-box"
              onChange={(e) => dispatch(p.id, { type: 'setIncludeInterior', value: e.target.checked })} />
            {t('包含室内部分', 'Include interior')}
            {!p.includeInterior && <span style={{ fontWeight: 400, color: 'var(--text2)' }}>{t(`(已隐藏 ${intN} 项)`, `(${intN} hidden)`)}</span>}
          </label>
        )}
        {ed && editMode && (
          <button className="btn-line sm" style={{ color: 'var(--danger)' }}
            title={scope === ALL
              ? t('用各服务的默认模板重建整张清单(当前的项移到「已移除的项」,可恢复)', 'Rebuild the whole checklist from the default templates (current items move to “Removed”, restorable)')
              : t('用默认模板恢复这个服务的清单(只属于它的项移到「已移除的项」,共用项保留)', 'Reset this service’s items from the template (its own items move to “Removed”; shared items stay)')}
            onClick={() => {
              const msg = scope === ALL
                ? t('用各服务的默认模板重建整张清单?当前所有信息项会移到「已移除的项」(可恢复)。', 'Rebuild the whole checklist from the default templates? All current items move to “Removed” (restorable).')
                : t(`用默认模板恢复「${svcName(scope, 'zh')}」的清单?只属于它的项会移到「已移除的项」(可恢复),和别的服务共用的项保留。`, `Reset “${svcName(scope, 'en')}” from the template? Its own items move to “Removed” (restorable); shared items stay.`);
              if (confirm(msg)) dispatch(p.id, { type: 'resetChecklist', scope });
            }}>
            ↺ {t('恢复默认', 'Reset')}
          </button>
        )}
        {ed && view === 'external' && (
          <button className="btn-line sm" data-testid="cl-paste-help"
            onClick={() => setToast(t('在 Excel 里选中几行几栏复制,回到这里点一下要开始填的那一格,按 Ctrl+V;会先让你确认再写入', 'Copy a block of cells in Excel, click the cell to start from here, press Ctrl+V — you confirm before anything is written'))}>
            {t('从 Excel 粘贴', 'Paste from Excel')}
          </button>
        )}
        {ed && <button className="btn-line sm" data-testid="cl-manage" style={editMode ? { borderColor: 'var(--navy700)', color: 'var(--navy900)', fontWeight: 600 } : undefined} onClick={() => setEditMode(!editMode)}
          title={t('分类改名 / 删除、这一项哪些业务需要、同步 / 单独填、从默认项里选、恢复默认、已移除的项', 'Rename / delete categories, which services need an item, sync / separate, pick from defaults, reset, removed items')}>{editMode ? t('收起更多操作', 'Hide more actions') : t('更多操作', 'More actions')}</button>}
        {/* REQ-014: category mode toggle */}
        {ed && (
          <label className="btn-line sm" style={{ cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}
            title={t('开启后清单不分分类,仅 信息项/状态/日期/备注', 'Flat list — Item / Status / Date / Remark only')}>
            <input type="checkbox" checked={flat} onChange={(e) => dispatch(p.id, { type: 'setNoCategories', value: e.target.checked })} />
            {t('无固定分类', 'No categories')}
          </label>
        )}
        <button className="btn-line sm" onClick={onExport}><Icon name="download" size={13} />{t('导出 Excel', 'Export Excel')}</button>
        {view === 'external' && (
          <span data-testid="cl-cols" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 12, color: 'var(--text2)' }}>
            {t('多显示', 'Show more')}
            <button className={`chip ${gcols.owner ? 'active' : ''}`} style={{ height: 30 }} data-testid="cl-col-owner" aria-pressed={gcols.owner} onClick={() => toggleCol('owner')}>{t('负责人', 'Owner')}</button>
            <button className={`chip ${gcols.ref ? 'active' : ''}`} style={{ height: 30 }} data-testid="cl-col-ref" aria-pressed={gcols.ref} onClick={() => toggleCol('ref')}>{t('参考图', 'Reference')}</button>
          </span>
        )}
      </div>

      {/* REQ-042: 对外清单 / 内部收料记录 两套视图 */}
      <div className="detail-tabs" style={{ borderTop: 'none', marginBottom: 4 }}>
        <button className={`detail-tab${view === 'external' ? ' active' : ''}`} onClick={() => setView('external')}
          title={t('给顾问 / 客户看的:每项只显示最新状态,不含服务器路径与内部备注',
                   'For consultants / clients: latest status per item, no server paths or internal remarks')}>
          {t('对外清单', 'External checklist')}
        </button>
        <button className={`detail-tab${view === 'log' ? ' active' : ''}`} onClick={() => setView('log')}
          title={t('团队内部用:每项的全部收料记录,含路径与备注', 'Internal: every receiving record with paths and remarks')}>
          {t('内部收料记录', 'Receiving log')}
        </button>
      </div>

      {view === 'log' ? (
        <ReceivingLog p={p} scope={scope} canEd={ed}
          onOpenItem={(id, cell) => { setView('external'); setOpenRec({ id, cell }); }} />
      ) : (
      <>
      {/* REQ-012: import this package's checklist from another project / a saved template */}
      {ed && <FragmentBar p={p} pkgIdx={0} scope={scope} kind="checklist" />}

      {/* REQ-103:一项一行的表格 */}
      <ChecklistGrid p={p} scope={scope} ed={ed} manage={editMode} cols={gcols}
        openRec={openRec} setOpenRec={setOpenRec} onLightbox={setLightbox} onSyncPick={setSyncPick}
        history={(it, close) => <ItemHistory it={it} onClose={close} />}
        addPanel={(g, gi) => (
          <AddItemPanel
            defaults={defaultsForGroup(g.group, g.groupEn)}
            present={g.items.map((it) => it.zh)}
            svcs={svcs} initial={scope === ALL ? svcs : [scope]} short={short}
            onAdd={(items, sv) => dispatch(p.id, { type: 'addItem', gi, items, svcs: sv })}
            onBlank={(sv) => dispatch(p.id, { type: 'addItem', gi, svcs: sv })}
          />
        )} />

      {editMode && ed && (
        <button className="btn-line" style={{ width: '100%', marginTop: 16, justifyContent: 'center', borderStyle: 'dashed' }}
          onClick={() => {
            const nm = prompt(t('新栏目名称(中文):', 'New section name:'), t('特殊需求', 'Special requirements'));
            if (nm) dispatch(p.id, { type: 'addGroup', name: nm, svcs: scope === ALL ? svcs : [scope] });
          }}>+ {t('添加新栏目', 'Add section')}</button>
      )}

      {/* REQ-044: 删服务包 / 删分类 / 删项 / 套用模板换下来的项都在这里,可恢复 */}
      {editMode && ed && removedN > 0 && <RemovedItems p={p} scope={scope} />}
      {!editMode && ed && removedN > 0 && (
        <button className="btn-line sm" style={{ marginTop: 12 }} data-testid="cl-removed-open" onClick={() => setEditMode(true)}>
          {t(`已移除的项 (${removedN}) · 可恢复`, `Removed items (${removedN}) · restorable`)}
        </button>
      )}

      </>
      )}

      <datalist id="cl-owner-names">{assigneeNames.map((n) => <option key={n} value={n} />)}</datalist>

      {syncPick && (() => {
        const it = clGroups(p).flatMap((g) => g.items).find((x) => x.id === syncPick);
        return it?.cells ? <SyncPickModal p={p} it={it} onClose={() => setSyncPick(null)} /> : null;
      })()}

      {lightbox && (
        <div className="overlay" onClick={() => setLightbox(null)}>
          <img src={lightbox} alt="" style={{ maxWidth: '92vw', maxHeight: '92vh', borderRadius: 8, boxShadow: '0 12px 48px rgba(0,0,0,.55)' }} />
        </div>
      )}
    </>
  );
}

/* small completion ring for the KPI card */
function Ring({ pct }: { pct: number }) {
  const r = 22, c = 2 * Math.PI * r, off = c * (1 - pct / 100);
  const col = pct >= 100 ? '#16865B' : pct >= 60 ? 'var(--navy700)' : '#D98A12';
  return (
    <svg width={56} height={56} viewBox="0 0 56 56" style={{ flexShrink: 0 }}>
      <circle cx="28" cy="28" r={r} fill="none" stroke="var(--row-line)" strokeWidth="6" />
      <circle cx="28" cy="28" r={r} fill="none" stroke={col} strokeWidth="6" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={off} transform="rotate(-90 28 28)" />
    </svg>
  );
}

/* B3: add-item panel — pick from the service's default library, or a blank item. */
function AddItemPanel({ defaults, present, svcs, initial, short, onAdd, onBlank }: {
  defaults: { zh: string; en: string }[];
  present: string[];
  svcs: string[]; initial: string[]; short: (k: string) => string;   // REQ-044: 新项挂哪些服务
  onAdd: (items: { zh: string; en: string }[], svcs: string[]) => void;
  onBlank: (svcs: string[]) => void;
}) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [sv, setSv] = useState<string[]>(initial);
  const presentSet = new Set(present);
  const avail = defaults.filter((d) => !presentSet.has(d.zh));

  if (!open) {
    return (
      <div style={{ padding: '12px 20px' }}>
        <button className="btn-line sm" onClick={() => { setPicked({}); setSv(initial); setOpen(true); }}>+ {t('添加信息项', 'Add item')}</button>
      </div>
    );
  }
  const chosen = avail.filter((d) => picked[d.zh]);
  return (
    <div style={{ padding: '12px 20px', background: 'var(--hover-bg)', borderTop: '1px solid var(--row-line)' }}>
      {avail.length > 0 ? (
        <>
          <div className="mini-label" style={{ marginBottom: 8, color: 'var(--text2)', fontSize: 11.5 }}>
            {t('从常用默认项勾选(可多选):', 'Tick common default items (multi-select):')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
            {avail.map((d) => (
              <label key={d.zh} style={{
                display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, cursor: 'pointer',
                border: '1px solid var(--border)', borderRadius: 7, padding: '5px 10px',
                background: picked[d.zh] ? '#e7eefb' : 'var(--card-bg, #fff)', borderColor: picked[d.zh] ? '#8fb0e8' : 'var(--border)',
              }}>
                <input type="checkbox" checked={!!picked[d.zh]} onChange={() => setPicked((s) => ({ ...s, [d.zh]: !s[d.zh] }))} />
                {lang === 'zh' ? d.zh : d.en || d.zh}
              </label>
            ))}
          </div>
        </>
      ) : (
        <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 10 }}>{t('默认项已全部添加。', 'All default items are already added.')}</div>
      )}
      {svcs.length > 1 && (
        <div data-testid="cl-add-svcs" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5, marginBottom: 10 }}>
          <span style={{ color: 'var(--text2)', fontSize: 11.5 }}>{t('适用服务', 'Applies to')}:</span>
          {svcs.map((k) => (
            <label key={k} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', cursor: 'pointer' }}>
              <input type="checkbox" checked={sv.includes(k)} data-svc={k}
                onChange={() => setSv((x) => (x.includes(k) ? x.filter((y) => y !== k) : [...x, k]))} />
              {short(k)}
            </label>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn-navy sm" disabled={!chosen.length || !sv.length}
          onClick={() => { onAdd(chosen, sv); setOpen(false); }}>
          + {t('添加所选', 'Add selected')}{chosen.length ? ` (${chosen.length})` : ''}
        </button>
        <button className="btn-line sm" disabled={!sv.length} onClick={() => { onBlank(sv); setOpen(false); }}>+ {t('自定义空白项', 'Blank custom item')}</button>
        <button className="btn-line sm" onClick={() => setOpen(false)}>{t('取消', 'Cancel')}</button>
      </div>
    </div>
  );
}

/* REQ-044: 已移除的项(可恢复)。删服务包、删分类、删项、套用模板 / 恢复默认换下来的都在这 */
function RemovedItems({ p, scope }: { p: Project; scope: ClScope }) {
  const { dispatch } = useStore();
  const { lang, t } = useLang();
  const who = useWho();   // REQ-051
  const [open, setOpen] = useState(false);
  const list = p.checklistRemoved || [];
  const why = (r: string) => (r.startsWith('svc:') ? t(`删了业务 ${svcName(r.slice(4), 'zh')}`, `service ${svcName(r.slice(4), 'en')} removed`)
    : r === 'group' ? t('删了分类', 'section deleted') : r === 'reset' ? t('套用模板 / 恢复默认', 'template applied') : t('移除', 'removed'));
  return (
    <div className="panel" data-testid="cl-removed" style={{ marginTop: 16, padding: '12px 18px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <b style={{ fontSize: 13 }}>{t('已移除的项', 'Removed items')} ({list.length})</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('不会真的删掉,随时可以恢复', 'Nothing is deleted — restore any time')}</span>
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" data-testid="cl-removed-toggle" onClick={() => setOpen(!open)}>{open ? t('收起', 'Collapse') : t('展开', 'Show')}</button>
      </div>
      {open && (
        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
          {list.slice(0, 200).map((r) => (
            <div key={r.item.id} data-testid="cl-removed-row" style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, borderTop: '1px solid var(--row-line)', paddingTop: 5 }}>
              <span style={{ fontWeight: 600 }}>{lang === 'zh' ? r.item.zh : r.item.en || r.item.zh}</span>
              <span style={{ color: 'var(--text2)' }}>{lang === 'zh' ? r.group : r.groupEn || r.group} · {why(r.reason)} · {who(r.by)}</span>
              <div style={{ flex: 1 }} />
              <button className="btn-line sm" data-testid="cl-restore" onClick={() => dispatch(p.id, { type: 'restoreClItem', item: r.item.id!, scope })}>{t('恢复', 'Restore')}</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* REQ-050: 一项的修改记录 —— 合并重复项、改回同步、删掉一份业务时没被采用的那一份,原样在这里 */
function ItemHistory({ it, onClose }: { it: ChecklistItem; onClose: () => void }) {
  const { lang, t } = useLang();
  const who = useWho();
  const list = it.history || [];
  const st = (s?: string) => (s ? (lang === 'zh' ? CM[s as ChecklistStatus]?.zh : CM[s as ChecklistStatus]?.label) || s : '—');
  return (
    <div data-testid="cl-history" style={{ padding: '12px 24px 16px 44px', background: '#f7f8fb', borderBottom: '1px solid var(--row-line)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--navy900)' }}>{t('修改记录', 'History')} ({list.length})</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('没被采用的内容和收料记录都留在这里,不会丢。', 'Versions that were not kept stay here with their records — nothing is lost.')}</span>
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" onClick={onClose}>{t('收起', 'Close')}</button>
      </div>
      {list.map((h, i) => (
        <div key={i} data-testid="cl-history-row" style={{ borderTop: '1px solid var(--row-line)', padding: '7px 0', fontSize: 12.5 }}>
          <div style={{ color: 'var(--text2)', fontSize: 11.5 }}>{new Date(h.at).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-GB')} · {who(h.by) || (lang === 'zh' ? '系统' : 'System')}{h.cell ? ` · ${h.cell}` : ''}</div>
          <div>{lang === 'zh' ? h.text : historyEn(h)}</div>
          {h.data && (
            <div style={{ marginTop: 4, display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12, color: 'var(--text)' }}>
              <span>{t('状态', 'Status')}: <b>{st(h.data.status)}</b></span>
              {h.data.received && <span>📄 {h.data.received}</span>}
              {h.data.date && <span>{t('日期', 'Date')}: {h.data.date}</span>}
              {h.data.owner && <span>{t('负责人', 'Owner')}: {who(h.data.owner)}</span>}
              {h.data.remark && <span style={{ whiteSpace: 'pre-wrap' }}>{t('备注', 'Remark')}: {h.data.remark}</span>}
              {(h.data.receipts || []).length > 0 && (
                <span>{t('收料记录', 'Records')}: {(h.data.receipts || []).map((r) => `${r.date || '—'} ${r.fileName || ''}`.trim()).join(' · ')}</span>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
const historyEn = (h: { k: string; cell?: string }) => ({
  'mig050.merge': `Duplicate merged at go-live; this version${h.cell ? ` (${h.cell})` : ''} was not kept and is saved here.`,
  'mode.sync': `Synced again; the ${h.cell || 'other'} version was not kept and is saved here.`,
  'mode.sep': 'Switched to filling separately per service — each started with a copy.',
  'cell.drop': `The ${h.cell || ''} cell was removed (instance deleted / one service left); its content is saved here.`,
  'cell.import': 'An imported cell clashed with an existing one; the imported version is saved here.',
} as Record<string, string>)[h.k] || 'History entry';

/* REQ-050: 改回同步 —— 选以哪个业务那份为准,其余的进修改记录 */
function SyncPickModal({ p, it, onClose }: { p: Project; it: ChecklistItem; onClose: () => void }) {
  const { dispatch } = useStore();
  const { lang, t } = useLang();
  const keys = Object.keys(it.cells || {});
  const [from, setFrom] = useState(keys[0]);
  const [busy, setBusy] = useState(false);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 560 }} data-testid="cl-sync-modal">
        <h2>{t('改回同步', 'Sync again')} · {lang === 'zh' ? it.zh : it.en || it.zh}</h2>
        <div className="msub">{t('几个业务改回共用一份。选以哪个业务那份为准;其余几份的内容和收料记录原样留在这一项的修改记录里,不会丢。',
          'The services will share one record again. Pick the version to keep; the others (with their records) stay in this item’s history.')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '12px 0 16px' }}>
          {keys.map((k) => {
            const c = it.cells![k];
            return (
              <label key={k} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 10px', border: `1px solid ${from === k ? 'var(--navy700)' : 'var(--border)'}`, borderRadius: 8, cursor: 'pointer' }}>
                <input type="radio" name="cl-sync-from" checked={from === k} onChange={() => setFrom(k)} data-testid={`cl-sync-from-${k}`} />
                <b style={{ minWidth: 80 }}>{cellLabel(p, k, lang)}</b>
                <Pill m={CM[c.status]} />
                <span style={{ fontSize: 12, color: 'var(--text2)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {[c.received, c.remark].filter(Boolean).join(' · ') || '—'} · {t(`${(c.receipts || []).length} 条记录`, `${(c.receipts || []).length} records`)}
                </span>
              </label>
            );
          })}
        </div>
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={busy} data-testid="cl-sync-go"
            onClick={async () => { setBusy(true); const ok = await dispatch(p.id, { type: 'setClMode', item: it.id!, mode: 'sync', from }); setBusy(false); if (ok) onClose(); }}>
            {t(`以「${cellLabel(p, from, 'zh')}」为准,改回同步`, `Keep ${cellLabel(p, from, 'en')} and sync`)}
          </button>
        </div>
      </div>
    </div>
  );
}
