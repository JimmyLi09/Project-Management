'use client';

import React, { useMemo, useState } from 'react';
import { useStore, useWho } from '../store';
import { canAdmin, canEditRecordIn, isFull } from '@/lib/permissions';
import { canRemovePkg, removalPlan, PKG_REASON_MAX } from '@/lib/pkgRemove';
import { SVC, svcName, svcColor } from '@/lib/templates';
import { fmtDate, parseISO, pkgSuffix } from '@/lib/project';
import { useLang } from '@/lib/i18n';
import { Icon } from '../ui';
import {
  baseDefOf, hasRecordDef, statusFamily, statusMeta, defaultStatus, recordVal, fieldVal, isIncomplete, fieldsOf, FIELD_TYPES, formulaText, optionLabel,
  isDerivedKey, isOverridden, derivedVal, ledSizeIssues,
  type FieldDef, type FieldType, type RegisterDef,
} from '@/lib/records';
import type { AvDerived } from '@/lib/records';
import { extraRowsOf, jobGroups, rowsFromPaste, JOB_HEAD_EN, JOB_HEAD_ZH, type JobField } from '@/lib/jobRecord';
import { isHw } from '@/lib/jobFormat';
import type { JobRow, Project, ServicePackage } from '@/lib/types';
import JobRecordExport from './JobRecordExport';
import KbLinks from '../KbLinks';
import { fieldGroupTerm } from '@/lib/terms';
import { MakerChip } from '../Maker077';
import { goneHome, goneRows, lockQty, pkgAfterLock, qtyCmp, qtyTotals, recDiffs, sumText } from '@/lib/qty102';
import { DiffTag, GoneTag, HO_BG, QtyCompare, QtyLockNote, SumDiff } from './Qty102';
import type { QtyLock, QtyLockRow } from '@/lib/types';

/* ===== REQ-049 · Job Record = 一张 4 栏表 / REQ-053 · 硬件回到登记表 =====
   软件业务(效果图、动画、沙盘、无人机…):4 栏表 Service Item / Detail / Quantity / Special Notes,和 Sales 报价表一致,
   按业务分组(同类两份显示「LED × 2」),每组「＋ 加一行」,每个业务至少保留 1 行;可以从 Excel 粘贴。
   硬件业务(LED、投影、TV、MAXHUB、灯箱、AV、弱电、光伏,以登记表管理里的分类为准;REQ-059 起 3D VR/720 是软件):
   每份服务包一张登记表卡(LED ① / LED ②),字段直接改、公式自动算;下面可选加几行 4 栏「额外项目」。
   页面顺序:上面软件,下面硬件;项目只有一类就只显示那一块。 */
export default function JobRecordTab({ p }: { p: Project }) {
  const { lang, t } = useLang();
  const { me, jobFormats } = useStore();
  const canEd = canEditRecordIn(me, p);   // REQ-051: 再过权限表;REQ-073:Sales 也能改
  const [exporting, setExporting] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [legacyOpen, setLegacyOpen] = useState(false);
  const hwPkgs = p.packages.map((pk, i) => ({ pk, i })).filter(({ pk }) => isHw(pk.svc, jobFormats));
  /* REQ-102:交接后整个删掉的业务(行也一起删了)—— 交接时的那几行还要列得出来,给它留一组 */
  const swGroups = useMemo(() => {
    const gs = jobGroups(p, { hw: false, ov: jobFormats });
    for (const r of goneRows(p)) {
      if ('pk' in goneHome(p, r, jobFormats)) continue;   // 硬件的额外项目行:列在它那张登记表卡下面
      if (!gs.some((g) => g.svc === r.svc)) gs.push({ svc: r.svc, count: 0, inProject: p.packages.some((x) => x.svc === r.svc), rows: [] });
    }
    return gs;
  }, [p, jobFormats]);

  /* 旧字段:软件业务里登记表还有值的才列出来(硬件的就在上面的登记表卡上) */
  const legacy = p.packages.map((pk, i) => ({ pk, i })).filter(({ pk }) => !isHw(pk.svc, jobFormats) &&
    hasRecordDef(pk.svc) && Object.entries(pk.record || {}).some(([k, v]) => k !== 'status' && k !== 'updatedAt' && String(v ?? '').trim()));

  if (exporting) return <JobRecordExport p={p} onClose={() => setExporting(false)} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12.5, color: 'var(--text2)', flex: 1, minWidth: 240 }}>
          {t('软件业务（效果图、动画、沙盘…）是 4 栏表，和 Sales 报价表一致；硬件业务（LED、投影、TV…）是登记表卡，字段直接改，下面可选加几行 4 栏额外项目。分类由 PD / BD 在「项目档案 → 登记表管理」里定。',
             'Software services (CGI, animation, scale model…) use the 4-column table, same as the sales quotation; hardware services (LED, projector, TV…) use a register card you edit in place, with optional 4-column extra items. PD / BD set the type under Registers → Register management.')}
        </div>
        {canEd && swGroups.length > 0 && (
          <button className="btn-line sm" onClick={() => setPasteOpen(true)} data-testid="job-paste-btn">
            📋 {t('从报价单粘贴', 'Paste from quotation')}
          </button>
        )}
        <button className="btn-line sm" onClick={() => setExporting(true)} data-testid="job-export">
          <Icon name="download" size={13} />{t('下载', 'Download')}
        </button>
      </div>

      {/* REQ-102:数量对比(PM 提交完成包时核对过才有),折叠块 */}
      <QtyCompare p={p} fold testid="qty-compare-job" />

      {/* REQ-032: 同步自项目创建的信息 —— 表格化、始终只读,它跟着项目走 */}
      <div className="panel clip">
        <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--row-line)', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span className="panel-title" style={{ fontSize: 14 }}>{t('项目信息', 'Project info')}</span>
          <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }}>
            {t('同步自项目创建 · 只读', 'Synced from the project · read-only')}
          </span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>
            {t('要改?项目名 / 报价号 / 客户在页面抬头点一下改;交付日在「概览 · 交付核算」;PM 在「概览 · 项目团队」。',
               'To edit: name / quote no. / client in the page header; delivery date under Overview · Delivery Check; PM under Overview · Assigned Team.')}
          </span>
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <tbody>
            {([
              [t('项目名称', 'Project name'), p.name],
              [t('客户', 'Client'), p.client || '—'],
              [t('报价号', 'Quotation no.'), p.quotationNo || '—'],
              [t('PM', 'PM'), (p.owners || []).join(' / ') || '—'],
              [t('交付日期', 'Delivery'), p.delivery ? fmtDate(parseISO(p.delivery)) : '—'],
              [t('服务', 'Services'), p.services.map((k) => svcName(k, lang)).join(', ') || '—'],
            ] as [string, string][]).map(([k, v], i) => (
              <tr key={i}>
                <th style={cellK}>{k}</th>
                <td style={cellV}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* REQ-102:「交接时」那一栏是什么时候锁的 */}
      <QtyLockNote p={p} />

      {swGroups.length > 0 && (
        <>
          <SectionHead kind="sw" />
          <JobTable p={p} canEd={canEd} groups={swGroups} />
        </>
      )}

      {hwPkgs.length > 0 && (
        <>
          <SectionHead kind="hw" />
          {hwPkgs.map(({ pk, i }) => <HwCard key={pk.id || i} p={p} pk={pk} pkgIdx={i} canEd={canEd} />)}
        </>
      )}

      <ServicesBar p={p} canEd={canEd} />

      {legacy.length > 0 && (
        <div className="panel" style={{ padding: '10px 16px' }} data-testid="job-legacy">
          <button className="link-button" style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }} onClick={() => setLegacyOpen((v) => !v)} data-testid="job-legacy-toggle">
            {legacyOpen ? '▾' : '▸'} {t(`旧字段（只读）· ${legacy.length} 份业务`, `Old fields (read-only) · ${legacy.length} services`)}
          </button>
          <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 4 }}>
            {t('改版前这几项软件业务登记表里填的字段，原样保留供查历史；上线时有值的字段已经各转成了上面的一行。',
              'Fields from these software services\' registers before the change, kept for reference; each filled field became a row above at go-live.')}
          </div>
          {legacyOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
              {legacy.map(({ pk, i }) => <RecordCard key={i} p={p} pk={pk} pkgIdx={i} def={baseDefOf(pk.svc)} canEd={false} legacy />)}
            </div>
          )}
        </div>
      )}

      {pasteOpen && <PasteModal p={p} onClose={() => setPasteOpen(false)} />}
    </div>
  );
}

/* REQ-053:「软件 · 制作类 · 4 栏」/「硬件 · 安装类 · 登记表」小标题 */
function SectionHead({ kind }: { kind: 'sw' | 'hw' }) {
  const { t } = useLang();
  const sw = kind === 'sw';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '4px 0 -6px', flexWrap: 'wrap' }} data-testid={`job-sec-${kind}`}>
      <span style={{ fontSize: 14.5, fontWeight: 700, color: 'var(--navy900)' }}>{sw ? t('软件 · 制作类', 'Software · production') : t('硬件 · 安装类', 'Hardware · installation')}</span>
      <span className="badge" style={sw ? { background: '#e8eff9', color: '#2c5aa0', fontWeight: 700 } : { background: '#fdf1e6', color: '#b85c1e', fontWeight: 700 }}>
        {sw ? t('4 栏', '4 columns') : t('登记表', 'Register')}
      </span>
      <span style={{ fontSize: 12, color: 'var(--text2)' }}>
        {sw ? t('Service Item / Detail / Quantity / Special Notes，和 Sales 报价表一致', 'Service Item / Detail / Quantity / Special Notes, same as the sales quotation')
          : t('每份一张卡；同类两份分开两张（LED ① / LED ②）', 'One card per package; two of the same type get two cards (LED ① / LED ②)')}
      </span>
    </div>
  );
}

/* ---------- 4 栏表 ---------- */
const COL_W = ['20%', '34%', '12%', 'auto'];
const COL_W_LOCK = ['17%', '26%', '10%', '12%', '13%', 'auto'];   // REQ-102:多了「交接时」「和交接时比」两栏
const FIELDS: JobField[] = ['item', 'detail', 'qty', 'note'];

function JobTable({ p, canEd, groups }: { p: Project; canEd: boolean; groups: ReturnType<typeof jobGroups> }) {
  const { dispatch, setToast, me, jobFormats } = useStore();
  const { lang, t } = useLang();
  const [rmIdx, setRmIdx] = useState<number | null>(null);   // REQ-079:最后一行的 × → 删除业务确认框
  const head = JOB_HEAD_EN;
  const svcsInProject = groups.filter((g) => g.inProject).map((g) => g.svc);
  /* REQ-102:交接时锁过 → Quantity 左边「交接时」(灰、只读)、右边「和交接时比」;交接后删掉的行灰色列在那个业务的最后;每个业务一行合计 */
  const lock = p.qtyLock;
  const gone = lock ? goneRows(p).filter((r) => !('pk' in goneHome(p, r, jobFormats))) : [];
  const span = (canEd ? 5 : 4) + (lock ? 2 : 0);

  /* 在表上粘贴 Excel 复制的几栏(带 Tab):整段按行追加,不填进某一格 */
  async function onPaste(e: React.ClipboardEvent) {
    if (!canEd) return;
    const text = e.clipboardData.getData('text/plain');
    if (!/\t/.test(text)) return;   // 只是一段普通文字:照常贴进格子
    e.preventDefault();
    const n = rowsFromPaste(text, p).length;
    if (!n) { setToast(t('没有认出可以导入的行', 'No rows recognised')); return; }
    if (await dispatch(p.id, { type: 'pasteJobRows', text })) setToast(t(`已从报价单追加 ${n} 行`, `${n} rows added from the quotation`));
  }

  /* REQ-079:点某个业务最后一行的 × —— PD / BD 直接问要不要删整个业务;别人提示找 PD / BD */
  function remove(r: JobRow, inProject: boolean, count: number) {
    if (inProject && count <= 1) {
      const pis = p.packages.map((pk, i) => (pk.svc === r.svc ? i : -1)).filter((i) => i >= 0);
      const rm = pis.length ? canRemovePkg(me, p, pis[0]) : { show: false, ok: false };
      if (!rm.show) { setToast(t('这是这个业务的最后一行。删除业务请找 PD / BD', 'This is the last row of this service. Ask PD / BD to remove the service')); return; }
      if (!rm.ok) { setToast(`⚠ ${rm.why}`); return; }
      if (pis.length > 1) { setToast(t(`这项业务有 ${pis.length} 份：要删其中一份，点组标题上的「删除这个业务」`, `This service has ${pis.length} packages — use “Remove this service” on the group heading to remove one`)); return; }
      setRmIdx(pis[0]);
      return;
    }
    dispatch(p.id, { type: 'removeJobRow', id: r.id });
  }

  const th: React.CSSProperties = { padding: '9px 10px', fontSize: 11, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--text2)', background: 'var(--hover-bg)', textAlign: 'left' };
  const td: React.CSSProperties = { padding: '5px 6px', borderTop: '1px solid var(--row-line)', verticalAlign: 'top', fontSize: 13 };
  return (
    <div className="panel clip" onPaste={onPaste} data-testid="job-table" data-lock={lock ? '1' : '0'}>
      {/* 多了两栏以后手机上放不下:表在自己这一块里横向滚,页面不撑宽 */}
      <div style={lock ? { overflowX: 'auto' } : undefined}>
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', ...(lock ? { minWidth: 760 } : {}) }}>
        <colgroup>{(lock ? COL_W_LOCK : COL_W).map((w, i) => <col key={i} style={{ width: w }} />)}{canEd && <col style={{ width: 34 }} />}</colgroup>
        <thead>
          <tr>
            {head.map((h, i) => (
              <React.Fragment key={i}>
                {lock && i === 2 && <th style={th} data-testid="qty-ho-head">{t('交接时', 'At handover')} 🔒</th>}
                <th style={th}>{h}{lang === 'zh' && <span style={{ fontWeight: 500, marginLeft: 4, textTransform: 'none' }}>{JOB_HEAD_ZH[i]}</span>}</th>
                {lock && i === 2 && <th style={th} data-testid="qty-cmp-head">{t('和交接时比', 'vs handover')}</th>}
              </React.Fragment>
            ))}
            {canEd && <th style={th} />}
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <React.Fragment key={g.svc || '_'}>
              <tr data-testid={`job-group-${g.svc || 'none'}`}>
                <td colSpan={span} style={{ padding: '7px 10px', background: '#faf8f4', borderTop: '1px solid var(--row-line)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, color: 'var(--navy900)', flex: 1, flexWrap: 'wrap' }}>
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: g.svc ? svcColor(g.svc) : '#aaa' }} />
                    {g.svc ? svcName(g.svc, lang) : t('未对应业务', 'Not matched to a service')}
                    {g.count > 1 && <span>× {g.count}</span>}
                    {g.svc && !g.inProject && <span style={{ fontWeight: 400, color: 'var(--text2)' }}>{t('（项目里已没有这项业务）', '(service no longer in the project)')}</span>}
                    <span style={{ fontWeight: 400, color: 'var(--text2)' }}>· {t(`${g.rows.length} 行`, `${g.rows.length} rows`)}</span>
                    {/* REQ-077:制作方(同类业务有几份时各一个) */}
                    {g.svc && g.inProject && p.packages.map((pk, pi) => (pk.svc === g.svc ? <MakerChip key={pi} p={p} pkgIdx={pi} suffix={g.count > 1} /> : null))}
                  </span>
                  {canEd && g.inProject && (
                    <button className="btn-line sm" style={{ padding: '2px 9px', whiteSpace: 'nowrap' }} data-testid={`job-add-${g.svc}`}
                      onClick={() => dispatch(p.id, { type: 'addJobRow', svc: g.svc })}>＋ {t('加一行', 'Add row')}</button>
                  )}
                  {/* REQ-079:组标题右边「删除这个业务」(只有 PD / BD 看得到;同类有几份时每份一个) */}
                  {g.svc && g.inProject && p.packages.map((pk, pi) => (pk.svc === g.svc
                    ? <RemovePkgButton key={pi} p={p} pkgIdx={pi} kind="group" suffix={g.count > 1} /> : null))}
                  </div>
                </td>
              </tr>
              {g.rows.map((r) => (
                <tr key={r.id} data-testid="job-row" data-svc={g.svc}>
                  {FIELDS.map((f) => (
                    <React.Fragment key={f}>
                    {lock && f === 'qty' && <HoCell lock={lock} id={r.id} style={td} />}
                    <td style={td}>
                      {canEd
                        ? <Cell row={r} field={f} p={p} />
                        : <div style={{ padding: '4px 4px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: r[f] ? 'var(--text)' : '#b6bfc9' }}>{r[f] || '—'}</div>}
                      {f === 'item' && canEd && !g.inProject && (
                        <select className="in sm" style={{ marginTop: 4, width: '100%' }} value="" data-testid="job-move"
                          onChange={(e) => e.target.value && dispatch(p.id, { type: 'editJobRow', id: r.id, field: 'svc', value: e.target.value })}>
                          <option value="">{t('归到业务…', 'Move to service…')}</option>
                          {svcsInProject.map((s) => <option key={s} value={s}>{svcName(s, lang)}</option>)}
                        </select>
                      )}
                    </td>
                    {lock && f === 'qty' && <td style={{ ...td, paddingTop: 9 }} data-testid="qty-cmp"><DiffTag c={qtyCmp(lockQty(lock, r.id), r.qty)} /></td>}
                    </React.Fragment>
                  ))}
                  {canEd && (
                    <td style={{ ...td, textAlign: 'center' }}>
                      <button title={t('删除这一行', 'Delete this row')} data-testid="job-del" style={{ color: 'var(--danger)', fontWeight: 700, padding: '4px 6px' }}
                        onClick={() => remove(r, g.inProject, g.rows.length)}>×</button>
                    </td>
                  )}
                </tr>
              ))}
              {lock && gone.filter((r) => r.svc === g.svc).map((r) => <GoneRow key={r.id} r={r} style={td} canEd={canEd} />)}
              {lock && (g.rows.length > 0 || gone.some((r) => r.svc === g.svc)) && (
                <TotalRow svc={g.svc} style={td} canEd={canEd}
                  pairs={[...g.rows.map((r) => ({ ho: lockQty(lock, r.id), now: r.qty as string | null })), ...gone.filter((r) => r.svc === g.svc).map((r) => ({ ho: r.qty as string | null, now: null }))]} />
              )}
            </React.Fragment>
          ))}
        </tbody>
      </table>
      </div>
      {rmIdx !== null && p.packages[rmIdx] && <RemovePkgModal p={p} pkgIdx={rmIdx} onClose={() => setRmIdx(null)} />}
      <div style={{ padding: '8px 12px', fontSize: 11.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>
        {t('Quantity 是文字，可以写「2」「180s」「1 set」「5 spots」。从 Excel 复制报价单的几栏，直接在表上 Ctrl+V 就按行追加。',
          'Quantity is free text — "2", "180s", "1 set", "5 spots". Copy columns from the quotation in Excel and press Ctrl+V on the table to append them.')}
      </div>
      {/* REQ-035 内嵌调用:这几种业务下挂的知识库文档 */}
      {groups.filter((g) => g.inProject).map((g) => <KbLinks key={g.svc} svc={g.svc} compact />)}
    </div>
  );
}

function Cell({ row, field, p }: { row: JobRow; field: JobField; p: Project }) {
  const { dispatch } = useStore();
  const { t } = useLang();
  const ph: Record<JobField, [string, string]> = {
    item: ['如 Perspectives', 'e.g. Perspectives'], detail: ['如 Hero - with surrounding', 'e.g. Hero - with surrounding'],
    qty: ['如 2 / 180s', 'e.g. 2 / 180s'], note: ['', ''],
  };
  const save = (v: string) => { if (v !== row[field]) dispatch(p.id, { type: 'editJobRow', id: row.id, field, value: v }); };
  const common = {
    className: 'in sm', defaultValue: row[field], placeholder: t(...ph[field]),
    'data-testid': `job-cell-${field}`, style: { width: '100%' } as React.CSSProperties,
  };
  const k = `${row.id}:${field}:${row[field]}`;   // 别人改了 / 服务端回来的值不同 → 重新挂载显示新值
  /* 多行的两栏按内容给高度(最多 6 行),长说明不用点进去才看得全 */
  const per = field === 'detail' ? 46 : 40;
  const rows = Math.min(6, String(row[field] || '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / per)), 0) || 1);
  return field === 'note' || field === 'detail'
    ? <textarea key={k} {...common} rows={rows} style={{ ...common.style, minHeight: 30, resize: 'vertical' }} onBlur={(e) => save(e.target.value)} />
    : <input key={k} {...common} onBlur={(e) => save(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

/* ===== REQ-102 · 4 栏表 / 额外项目表里多出来的格子 ===== */
/* 「交接时」:灰底、只读(没有输入框,也没有改它的接口) */
function HoCell({ lock, id, style }: { lock: QtyLock; id: string; style: React.CSSProperties }) {
  const { t } = useLang();
  const v = lockQty(lock, id);
  return (
    <td style={{ ...style, background: HO_BG, color: '#6b6558', paddingTop: 9, paddingLeft: 9, wordBreak: 'break-word' }} data-testid="qty-ho"
      title={v === null ? t('交接时还没有这一行', 'This row did not exist at handover') : t('交接时锁定的数量，不能改', 'Locked at handover — cannot be changed')}>
      {v === null ? '—' : v === '' ? <span style={{ color: '#b6bfc9' }}>{t('（空）', '(blank)')}</span> : v}
    </td>
  );
}
/* 交接时有、后来删掉的行:灰色,只读 */
function GoneRow({ r, style, canEd }: { r: QtyLockRow; style: React.CSSProperties; canEd: boolean }) {
  const grey: React.CSSProperties = { ...style, color: '#8d877b', background: '#fbfaf8', paddingTop: 9, paddingBottom: 8, paddingLeft: 9, wordBreak: 'break-word' };
  return (
    <tr data-testid="qty-gone-row" data-svc={r.svc}>
      <td style={grey}>{r.item || '—'}</td>
      <td style={{ ...grey, whiteSpace: 'pre-wrap' }}>{r.detail || '—'}</td>
      <td style={{ ...grey, background: HO_BG }} data-testid="qty-ho">{r.qty || '—'}</td>
      <td style={grey}>—</td>
      <td style={grey}><GoneTag /></td>
      <td style={grey} />
      {canEd && <td style={grey} />}
    </tr>
  );
}
/* 每个业务一行合计(只合计能算成数字的格子) */
function TotalRow({ pairs, style, canEd, svc }: { pairs: { ho: string | null; now: string | null }[]; style: React.CSSProperties; canEd: boolean; svc: string }) {
  const { t } = useLang();
  const x = qtyTotals(pairs);
  const b: React.CSSProperties = { ...style, fontWeight: 700, paddingTop: 8, paddingBottom: 8, paddingLeft: 9 };
  return (
    <tr data-testid="qty-total" data-svc={svc} data-ho={x.ho} data-now={x.now}>
      <td colSpan={2} style={b}>{t('合计', 'Total')} <span style={{ fontWeight: 400, fontSize: 11.5, color: 'var(--text2)' }}>{t('（只合计数字）', '(numbers only)')}</span></td>
      <td style={{ ...b, background: HO_BG }} className="tnum">{sumText(x.ho, x.hoN)}</td>
      <td style={b} className="tnum">{sumText(x.now, x.nowN)}</td>
      <td style={b}><SumDiff d={x.d} /></td>
      <td style={b} />
      {canEd && <td style={b} />}
    </tr>
  );
}
/* 硬件登记表:这个字段和交接时不一样 —— 鼠标停一下 / 点一下看交接时的值 */
function RecDiffChip({ f, ho, open, onToggle }: { f: FieldDef; ho: string; open: boolean; onToggle: () => void }) {
  const { lang, t } = useLang();
  const v = ho ? optionLabel(f, ho, lang) : t('（空）', '(blank)');
  const tip = t(`交接时：${v}`, `At handover: ${v}`);
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginTop: 3 }}>
      <button type="button" data-testid="qty-rec-diff" data-key={f.key} title={tip} onClick={onToggle}
        style={{ padding: '1px 7px', borderRadius: 999, fontSize: 11, fontWeight: 600, background: '#fdf1e6', color: '#8a4b12', border: 0, cursor: 'pointer', whiteSpace: 'nowrap' }}>
        {t('和交接时不一样', 'Differs from handover')}
      </button>
      {open && <span data-testid="qty-rec-ho" style={{ fontSize: 11.5, color: '#6b6558' }}>{tip}</span>}
    </span>
  );
}

/* ===== REQ-053 · 硬件登记表卡 =====
   和上线前项目里的「资料」卡一样的字段和分组,但直接在卡上改:文本 / 数字失焦保存,下拉 / 日期选了就存;
   公式字段跟着输入实时重算(ƒ)。状态在卡头选。LED 多一个尺寸自检。下面是可选的 4 栏「额外项目」。 */
function HwCard({ p, pk, pkgIdx, canEd }: { p: Project; pk: ServicePackage; pkgIdx: number; canEd: boolean }) {
  const { dispatch, me, recordFields, avDerived, setToast, jobFormats } = useStore();
  const { lang, t } = useLang();
  const [fieldEdit, setFieldEdit] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [hoOpen, setHoOpen] = useState<string | null>(null);   // REQ-102:点开了哪个字段的「交接时」
  const base = baseDefOf(pk.svc);
  const fields = useMemo(() => fieldsOf(base, recordFields), [base, recordFields]);
  const def: RegisterDef = { ...base, fields };
  const rec = pk.record;
  const derived = avDerived[p.id];
  const merged = { ...(rec || {}), ...draft };
  const status = (rec?.status as string) || defaultStatus(def.kind);
  const sm = statusMeta(def.kind, status);
  const incomplete = fields.length > 0 && isIncomplete(def, rec, undefined, p);
  const updated = rec?.updatedAt ? new Date(rec.updatedAt as number) : null;
  const shown = (f: FieldDef) => (f.key in draft ? draft[f.key] : fieldVal(f, rec, p, derived));
  const extras = extraRowsOf(p, pk);
  /* REQ-102:这份登记表里和交接时不一样的字段;这张卡下面交接后删掉的额外项目行 */
  const lock = p.qtyLock;
  const recDiff = lock ? recDiffs(p, jobFormats).filter((x) => x.pk === (pk.id || `#${pkgIdx}`)) : [];
  const diffOf = (key: string) => recDiff.find((x) => x.key === key);
  const hiddenDiff = recDiff.filter((x) => !fields.some((f) => f.key === x.key));
  const goneHere = lock ? goneRows(p).filter((r) => { const h = goneHome(p, r, jobFormats); return 'pk' in h && h.pk === pk; }) : [];

  async function save(key: string, v: string, fix?: { key: string; from: string; to: string } | 'ignore') {
    const f = fields.find((x) => x.key === key);
    const was = f ? fieldVal(f, rec, p, derived) : String(rec?.[key] ?? '');
    if (v === was && !fix) { setDraft((d) => { const n = { ...d }; delete n[key]; return n; }); return; }
    const ok = await dispatch(p.id, { type: 'setRecord', pkg: pkgIdx, patch: { [key]: v }, ...(fix ? { fix } : {}) });
    if (ok) setDraft((d) => { const n = { ...d }; delete n[key]; return n; });
  }

  /* LED 尺寸自检:数量 L / H 可能是方案配置带过来的,按页面上显示的值算 */
  const dimField = (k: string) => fields.find((f) => f.key === k);
  const sizeIssues = pk.svc === 'led' && !String(rec?.dimCheckIgnored ?? '').trim()
    ? ledSizeIssues(Object.fromEntries(['dimL', 'dimH', 'qtyL', 'qtyH'].map((k) => [k, dimField(k) ? shown(dimField(k)!) : '']))) : [];

  async function onExtraPaste(e: React.ClipboardEvent) {
    if (!canEd) return;
    const text = e.clipboardData.getData('text/plain');
    if (!/\t/.test(text)) return;
    e.preventDefault();
    const n = rowsFromPaste(text, p).length;
    if (!n) { setToast(t('没有认出可以导入的行', 'No rows recognised')); return; }
    if (await dispatch(p.id, { type: 'pasteJobRows', text, pk: pk.id })) setToast(t(`已追加 ${n} 行额外项目`, `${n} extra rows added`));
  }

  const th: React.CSSProperties = { padding: '7px 8px', fontSize: 10.5, fontWeight: 700, letterSpacing: '.04em', textTransform: 'uppercase', color: 'var(--text2)', background: 'var(--hover-bg)', textAlign: 'left' };
  const td: React.CSSProperties = { padding: '4px 5px', borderTop: '1px solid var(--row-line)', verticalAlign: 'top', fontSize: 13 };
  return (
    <div className="panel clip" data-testid="hw-card" data-svc={pk.svc}>
      <div className="panel-head" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ width: 10, height: 10, borderRadius: '50%', background: svcColor(pk.svc) }} />
        <span className="panel-title" data-testid="hw-card-title">
          {svcName(pk.svc, lang)}
          {pkgSuffix(p, pkgIdx) && <span style={{ color: 'var(--bronze)', marginLeft: 6 }}>{pkgSuffix(p, pkgIdx)}</span>}
          <span style={{ color: 'var(--text2)', fontWeight: 400 }}> · {t('资料', 'Record')}</span>
        </span>
        {pkgAfterLock(p, pk) && <DiffTag c={{ kind: 'new' }} testid="qty-pkg-new" />}
        <MakerChip p={p} pkgIdx={pkgIdx} />
        {incomplete && <span className="badge" style={{ background: '#fef3c7', color: '#92600a', fontSize: 10.5 }}><Icon name="alert" size={11} />{t('资料不完整', 'incomplete')}</span>}
        <div style={{ flex: 1 }} />
        {canAdmin(me) && (
          <button className="btn-line sm" style={fieldEdit ? { borderColor: 'var(--navy700)', color: 'var(--navy900)', fontWeight: 600 } : undefined}
            onClick={() => setFieldEdit(!fieldEdit)} data-testid="hw-fields-btn">
            {fieldEdit ? t('完成', 'Done') : t('增减字段', 'Edit fields')}
          </button>
        )}
        {canEd ? (
          <select className="in sm" value={status} style={{ width: 'auto', color: sm[3], fontWeight: 600 }} data-testid="hw-status"
            onChange={(e) => save('status', e.target.value)}>
            {statusFamily(def.kind).map((s2) => <option key={s2[0]} value={s2[0]}>● {lang === 'zh' ? s2[1] : s2[2]}</option>)}
          </select>
        ) : (
          <span className="badge" style={{ background: 'var(--hover-bg)', color: sm[3] }}><span className="bdot" style={{ background: sm[3] }} />{lang === 'zh' ? sm[1] : sm[2]}</span>
        )}
        {/* REQ-059:资料卡右上角删除业务(REQ-053 改成登记表卡时漏了,补回来);REQ-079:「删除这个业务」,只有 PD / BD */}
        <RemovePkgButton p={p} pkgIdx={pkgIdx} kind="card" />
      </div>

      {fieldEdit && <FieldEditor svc={pk.svc} builtin={base.fields} current={fields} onClose={() => setFieldEdit(false)} />}

      {fields.length === 0 ? (
        <div style={{ padding: '14px 18px', fontSize: 12.5, color: 'var(--danger)' }} data-testid="hw-no-fields">
          {t('还没有字段，需要先建', 'No fields yet — create them first')}
          {canAdmin(me) && !fieldEdit && <button className="btn-line sm" style={{ marginLeft: 10 }} onClick={() => setFieldEdit(true)}>＋ {t('建字段', 'Create fields')}</button>}
        </div>
      ) : (
        <div style={{ padding: '2px 0 6px' }}>
          {groupFields(fields).map(([gname, gfields]) => (
            <div key={gname || '_'}>
              {gname && <div style={{ padding: '10px 18px 4px', fontSize: 11, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--text2)' }}>{fieldGroupTerm(gname, lang)}</div>}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: '0 18px', padding: '0 18px' }}>
                {gfields.map((f) => {
                  const isF = f.type === 'formula';
                  const val = isF ? formulaText(f, fields, merged, derived) : shown(f);
                  const missing = !isF && f.required && !String(val).trim();
                  const key = !!f.highlight || isF;
                  const bad = sizeIssues.some((x) => x.key === f.key);
                  return (
                    <div key={f.key} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '5px 0', borderBottom: '1px solid var(--row-line)', minWidth: 0, gridColumn: f.type === 'textarea' ? '1 / -1' : undefined }}>
                      <span style={{ flex: '0 0 40%', fontSize: 12, color: key ? 'var(--navy900)' : 'var(--text2)', fontWeight: key ? 700 : 600 }}>
                        {lang === 'zh' ? f.zh : f.en}
                        {f.required && <span style={{ color: 'var(--danger)' }}> *</span>}
                        {isF && <span title={f.formula} style={{ marginLeft: 5, fontSize: 10, color: 'var(--bronze)' }}>ƒ</span>}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13 }} data-testid={`hw-f-${f.key}`}>
                        {isF ? <b className="tnum" style={{ color: val === '—' ? '#b6bfc9' : 'var(--navy900)' }}>{val}</b>
                          : canEd ? <InlineField f={f} value={String(val)} lang={lang} bad={bad || missing}
                              onDraft={(v) => setDraft((d) => ({ ...d, [f.key]: v }))} onCommit={(v) => save(f.key, v)} />
                          : val ? <FieldValue f={f} val={String(val)} lang={lang} /> : <span style={{ color: '#b6bfc9' }}>—</span>}
                        <DerivedMark fkey={f.key} rec={rec} d={derived} />
                        {diffOf(f.key) && <RecDiffChip f={f} ho={diffOf(f.key)!.ho} open={hoOpen === f.key} onToggle={() => setHoOpen(hoOpen === f.key ? null : f.key)} />}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* REQ-102:不在这张卡上显示的字段(PD / BD 后来去掉了)也和交接时不一样 —— 列一行,免得漏看 */}
      {hiddenDiff.length > 0 && (
        <div data-testid="qty-rec-hidden" style={{ margin: '4px 18px 6px', fontSize: 11.5, color: '#8a4b12' }}>
          {t('卡上没列出的字段里，和交接时不一样的：', 'Fields not shown on this card that differ from the handover: ')}
          {hiddenDiff.map((x) => (lang === 'zh' ? `${x.key}（${x.ho || '空'} → ${x.now || '空'}）` : `${x.key} (${x.ho || 'blank'} → ${x.now || 'blank'})`)).join(lang === 'zh' ? '、' : ', ')}
        </div>
      )}

      {sizeIssues.map((x) => (
        <div key={x.key} data-testid="hw-size-warn" style={{ margin: '6px 18px', background: '#fdf1e6', border: '1px solid #f0c9a5', color: '#7c3a10', borderRadius: 8, padding: '7px 10px', fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ flex: 1, minWidth: 220 }}>
            ⚠ {x.key === 'dimL'
              ? t(`长 ${x.dim} mm ÷ 数量 L ${x.qty} = 每块 ${x.per} mm，不像正常箱体尺寸。`, `Length ${x.dim} mm ÷ Qty L ${x.qty} = ${x.per} mm per cabinet — not a usual cabinet size.`)
              : t(`高 ${x.dim} mm ÷ 数量 H ${x.qty} = 每块 ${x.per} mm，不像正常箱体尺寸。`, `Height ${x.dim} mm ÷ Qty H ${x.qty} = ${x.per} mm per cabinet — not a usual cabinet size.`)}
            {x.fix ? <b> {t(`是不是 ${x.fix}？`, `Did you mean ${x.fix}?`)}</b> : null}
          </span>
          {canEd && x.fix ? (
            <button className="btn-line sm" data-testid="hw-size-fix" onClick={() => save(x.key, String(x.fix), { key: lang === 'zh' ? (dimField(x.key)?.zh || x.key) : (dimField(x.key)?.en || x.key), from: String(x.dim), to: String(x.fix) })}>
              {t(`改成 ${x.fix}`, `Change to ${x.fix}`)}
            </button>
          ) : null}
          {canEd && <button className="btn-line sm" data-testid="hw-size-ignore" onClick={() => save('dimCheckIgnored', '1', 'ignore')}>{t('没错，忽略', 'Correct, ignore')}</button>}
        </div>
      ))}

      {/* 额外项目:报价单上登记表没有的(安装、运输、保养…),可以一行都没有 */}
      <div style={{ borderTop: '1px dashed var(--row-line)', marginTop: 8, padding: '8px 18px 12px' }} onPaste={onExtraPaste} data-testid="hw-extra">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <b style={{ fontSize: 12.5, color: 'var(--navy900)' }}>{t('额外项目', 'Extra items')}</b>
          <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1 }}>{t('4 栏 · 可选 · 记报价单上登记表没有的项目（安装、运输、保养…）；也可以从 Excel 复制 4 栏在这里 Ctrl+V', '4 columns · optional · items on the quotation the register does not cover (installation, transport, maintenance…); you can also paste 4 columns from Excel here')}</span>
          {canEd && <button className="btn-line sm" style={{ whiteSpace: 'nowrap' }} data-testid="hw-extra-add" onClick={() => dispatch(p.id, { type: 'addJobRow', svc: pk.svc, pk: pk.id })}>＋ {t('加一行', 'Add row')}</button>}
        </div>
        {extras.length > 0 || goneHere.length > 0 ? (
          <div style={lock ? { overflowX: 'auto' } : undefined}>
          <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', marginTop: 6, ...(lock ? { minWidth: 720 } : {}) }} data-testid="hw-extra-table" data-lock={lock ? '1' : '0'}>
            <colgroup>{(lock ? COL_W_LOCK : COL_W).map((w, i) => <col key={i} style={{ width: w }} />)}{canEd && <col style={{ width: 34 }} />}</colgroup>
            <thead>
              <tr>
                {JOB_HEAD_EN.map((h, i) => (
                  <React.Fragment key={i}>
                    {lock && i === 2 && <th style={th} data-testid="qty-ho-head">{t('交接时', 'At handover')} 🔒</th>}
                    <th style={th}>{h}</th>
                    {lock && i === 2 && <th style={th} data-testid="qty-cmp-head">{t('和交接时比', 'vs handover')}</th>}
                  </React.Fragment>
                ))}
                {canEd && <th style={th} />}
              </tr>
            </thead>
            <tbody>
              {extras.map((r) => (
                <tr key={r.id} data-testid="hw-extra-row">
                  {FIELDS.map((f) => (
                    <React.Fragment key={f}>
                    {lock && f === 'qty' && <HoCell lock={lock} id={r.id} style={td} />}
                    <td style={td}>
                      {canEd ? <Cell row={r} field={f} p={p} />
                        : <div style={{ padding: '4px 4px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: r[f] ? 'var(--text)' : '#b6bfc9' }}>{r[f] || '—'}</div>}
                    </td>
                    {lock && f === 'qty' && <td style={{ ...td, paddingTop: 9 }} data-testid="qty-cmp"><DiffTag c={qtyCmp(lockQty(lock, r.id), r.qty)} /></td>}
                    </React.Fragment>
                  ))}
                  {canEd && (
                    <td style={{ ...td, textAlign: 'center' }}>
                      <button title={t('删除这一行', 'Delete this row')} data-testid="hw-extra-del" style={{ color: 'var(--danger)', fontWeight: 700, padding: '4px 6px' }}
                        onClick={() => dispatch(p.id, { type: 'removeJobRow', id: r.id })}>×</button>
                    </td>
                  )}
                </tr>
              ))}
              {lock && goneHere.map((r) => <GoneRow key={r.id} r={r} style={td} canEd={canEd} />)}
              {lock && (
                <TotalRow svc={pk.svc} style={td} canEd={canEd}
                  pairs={[...extras.map((r) => ({ ho: lockQty(lock, r.id), now: r.qty as string | null })), ...goneHere.map((r) => ({ ho: r.qty as string | null, now: null }))]} />
              )}
            </tbody>
          </table>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{t('没有额外项目。硬件可以一行都没有。', 'No extra items. A hardware service can have none.')}</div>
        )}
      </div>

      <KbLinks svc={pk.svc} compact />
      <div style={{ padding: '7px 18px', fontSize: 11, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>
        {t('最后更新', 'Updated')} {updated ? `${updated.toLocaleDateString()} ${updated.toTimeString().slice(0, 5)}` : '—'}
      </div>
    </div>
  );
}

/* 卡上就地改的一格:文本 / 数字 / 多行失焦保存,下拉 / 日期选了就存;Esc 放弃 */
function InlineField({ f, value, lang, bad, onDraft, onCommit }: {
  f: FieldDef; value: string; lang: 'zh' | 'en'; bad?: boolean; onDraft: (v: string) => void; onCommit: (v: string) => void;
}) {
  const style: React.CSSProperties = { width: '100%', ...(bad ? { borderColor: '#e0a070', background: '#fff7ef' } : {}) };
  if (f.type === 'select') {
    const opts = f.options || [];
    const legacy = value && !opts.some((o) => o[0] === value);
    return (
      <select className="in sm" value={value} style={style} onChange={(e) => { onDraft(e.target.value); onCommit(e.target.value); }}>
        <option value="">—</option>
        {opts.map((o) => <option key={o[0]} value={o[0]}>{lang === 'zh' ? o[1] : o[2]}</option>)}
        {legacy && <option value={value}>{value}（{lang === 'zh' ? '原值' : 'existing'}）</option>}
      </select>
    );
  }
  if (f.type === 'date') return <input className="in sm" type="date" value={value} style={{ ...style, maxWidth: 190 }} onChange={(e) => { onDraft(e.target.value); onCommit(e.target.value); }} />;
  const common = {
    className: 'in sm', value, style,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onDraft(e.target.value),
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => onCommit(e.target.value),
  };
  if (f.type === 'textarea') return <textarea {...common} style={{ ...style, minHeight: 34, resize: 'vertical' }} />;
  return <input {...common} type={f.type === 'number' ? 'number' : 'text'} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />;
}

/* 打开一个框粘贴:先预览会追加哪些行、归到哪个业务,再确认 */
function PasteModal({ p, onClose }: { p: Project; onClose: () => void }) {
  const { dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const rows = useMemo(() => (text.trim() ? rowsFromPaste(text, p) : []), [text, p]);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 820 }}>
        <h2>{t('从报价单粘贴', 'Paste from quotation')}</h2>
        <div className="msub">{t('在 Excel 里选中报价单的 Service Item / Detail / Quantity / Special Notes 几栏（3 栏也行：没有 Quantity），复制后粘贴到下面。按行追加；Service Item 对得上已有业务的归到那一组，Service Item 空着的接上一行。',
          'In Excel, select the Service Item / Detail / Quantity / Special Notes columns (3 also works — no Quantity), copy, and paste below. Rows are appended; a Service Item matching a service goes to that group, a blank one continues the row above.')}</div>
        <textarea className="in" style={{ width: '100%', minHeight: 120, fontFamily: 'monospace', fontSize: 12 }} value={text}
          onChange={(e) => setText(e.target.value)} placeholder={t('在这里 Ctrl+V', 'Ctrl+V here')} data-testid="job-paste-area" />
        {rows.length > 0 && (
          <div style={{ maxHeight: 260, overflow: 'auto', marginTop: 10, border: '1px solid var(--row-line)', borderRadius: 6 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
              <tbody>
                <tr>{['', ...JOB_HEAD_EN].map((h, i) => <th key={i} style={{ textAlign: 'left', padding: '5px 7px', background: 'var(--hover-bg)' }}>{h || t('归到', 'Goes to')}</th>)}</tr>
                {rows.map((r) => (
                  <tr key={r.id} style={{ borderTop: '1px solid var(--row-line2)' }}>
                    <td style={{ padding: '4px 7px', whiteSpace: 'nowrap', color: r.svc ? svcColor(r.svc) : 'var(--danger)', fontWeight: 600 }}>{r.svc ? svcName(r.svc, lang) : t('未对应', 'not matched')}</td>
                    <td style={{ padding: '4px 7px' }}>{r.item}</td><td style={{ padding: '4px 7px' }}>{r.detail}</td>
                    <td style={{ padding: '4px 7px' }}>{r.qty}</td><td style={{ padding: '4px 7px', whiteSpace: 'pre-wrap' }}>{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="modal-actions">
          <span style={{ flex: 1, fontSize: 12, color: 'var(--text2)' }}>{text.trim() ? t(`认出 ${rows.length} 行`, `${rows.length} rows recognised`) : ''}</span>
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={!rows.length || busy} data-testid="job-paste-go"
            onClick={async () => {
              setBusy(true);
              const ok = await dispatch(p.id, { type: 'pasteJobRows', text });
              setBusy(false);
              if (ok) { setToast(t(`已从报价单追加 ${rows.length} 行`, `${rows.length} rows added from the quotation`)); onClose(); }
            }}>{busy ? t('处理中…', 'Working…') : t(`追加 ${rows.length} 行`, `Append ${rows.length} rows`)}</button>
        </div>
      </div>
    </div>
  );
}

/* REQ-059:删业务的确认框多说一句 —— AV 数据按「项目 + 业务线」存,删业务不删它 */
const AV_KEEP_ZH = 'AV 方案 / 成本里这条业务线的数据不删，加回这个业务就有。';
const AV_KEEP_EN = 'AV design / cost data for this line is kept — add the service back and it comes back.';

/* ---------- REQ-079:删除一份业务的入口(只有 PD / BD) ----------
   group:软件 4 栏表组标题右边;card:硬件登记表卡 / 资料卡标题右边;bar:「这个项目的业务」里的 ×。
   谁能删由 canRemovePkg 定(和后端同一个判断):看不到就不出;不能删(只剩一个业务)就置灰,悬停说为什么。 */
function RemovePkgButton({ p, pkgIdx, kind, suffix }: { p: Project; pkgIdx: number; kind: 'group' | 'card' | 'bar'; suffix?: boolean }) {
  const { me } = useStore();
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const rm = canRemovePkg(me, p, pkgIdx);
  if (!rm.show) return null;
  const testid = kind === 'card' ? `job-card-del-${pkgIdx}` : kind === 'group' ? `job-group-del-${pkgIdx}` : `job-pkg-del-${pkgIdx}`;
  const label = t('删除这个业务', 'Remove this service') + (suffix && pkgSuffix(p, pkgIdx) ? ' ' + pkgSuffix(p, pkgIdx) : '');
  const btn = kind === 'bar'
    ? <button title={rm.ok ? t('删除这个业务', 'Remove this service') : rm.why} aria-label={rm.ok ? undefined : rm.why} disabled={!rm.ok}
        style={{ marginLeft: 4, color: rm.ok ? 'var(--danger)' : 'var(--text3, #b8b2a7)', fontWeight: 700, cursor: rm.ok ? 'pointer' : 'not-allowed' }}
        onClick={() => setOpen(true)} data-testid={testid}>×</button>
    : <button className="btn-line sm" title={rm.ok ? undefined : rm.why} aria-label={rm.ok ? undefined : rm.why} disabled={!rm.ok}
        style={{ padding: '2px 9px', whiteSpace: 'nowrap', color: 'var(--danger)', borderColor: '#f0c9c4', ...(rm.ok ? {} : { opacity: 0.55, cursor: 'not-allowed' }) }}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }} data-testid={testid}>✕ {label}</button>;
  return (
    <>
      {rm.ok ? btn : <span title={rm.why}>{btn}</span>}
      {open && <RemovePkgModal p={p} pkgIdx={pkgIdx} onClose={() => setOpen(false)} />}
    </>
  );
}

/* REQ-079:删除业务确认框 —— 写明会一起处理什么;原因必填(后端同样要求) */
function RemovePkgModal({ p, pkgIdx, onClose }: { p: Project; pkgIdx: number; onClose: () => void }) {
  const { dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const pk = p.packages[pkgIdx];
  if (!pk) return null;
  const name = svcName(pk.svc, lang) + (pkgSuffix(p, pkgIdx) ? ' ' + pkgSuffix(p, pkgIdx) : '');
  const plan = removalPlan(p, pkgIdx);
  const ok = !!reason.trim() && !busy;
  async function go() {
    if (!reason.trim()) return;
    setBusy(true);
    const r = await dispatch(p.id, { type: 'removeServicePackage', pkg: pkgIdx, reason: reason.trim() }, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (r) { setToast(t(`已删除业务「${name}」`, `Removed “${name}”`)); onClose(); }
  }
  const li: React.CSSProperties = { margin: '3px 0' };
  return (
    <div className="overlay" data-testid="pkg-rm-modal" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
        <h2 style={{ margin: '0 0 10px', fontSize: 16 }}>{t(`删除业务「${name}」？`, `Remove “${name}”?`)}</h2>
        <div style={{ fontSize: 13, lineHeight: 1.65, marginBottom: 14 }}>
          <div style={{ color: 'var(--text2)' }}>{t('会一起处理：', 'This also:')}</div>
          <ul style={{ margin: '4px 0 8px', paddingLeft: 20 }} data-testid="pkg-rm-what">
            {plan.rows.length > 0 && <li style={li} data-testid="pkg-rm-rows" data-n={plan.rows.length}>{t(`Job Record 里这个业务的 ${plan.rows.length} 行一起删掉`, `deletes this service’s ${plan.rows.length} Job Record row(s)`)}</li>}
            {plan.hw && <li style={li}>{t('Job Record 里这张登记表卡去掉；额外项目行留着', 'removes its Job Record register card; its extra rows stay')}</li>}
            {!plan.hw && plan.sameLeft && <li style={li}>{t('Job Record 里这项业务的行留给同类的另一份', 'its Job Record rows stay with the other package of the same service')}</li>}
            <li style={li}>{t(`它的排期（${plan.stages} 个阶段）一起删掉`, `deletes its schedule (${plan.stages} phase(s))`)}</li>
            <li style={li}>{t(`信息清单里只属于它的 ${plan.own} 项移到「已移除的项」，可以恢复；共用的项保留`, `moves its ${plan.own} checklist-only item(s) to “Removed” (restorable); shared items stay`)}</li>
            <li style={li}>{t(AV_KEEP_ZH, AV_KEEP_EN)}</li>
            <li style={li}>{t('记进项目日志：谁、哪个业务、原因。删除后不能撤销。', 'Logged in the project log: who, which service and why. This cannot be undone.')}</li>
          </ul>
          <label style={{ display: 'block', fontWeight: 600, marginBottom: 4 }}>{t('原因（必填）', 'Reason (required)')}</label>
          <textarea className="in" style={{ width: '100%', minHeight: 60 }} value={reason} maxLength={PKG_REASON_MAX} data-testid="pkg-rm-reason" autoFocus
            placeholder={t('例如：客户取消动画', 'e.g. The client cancelled the animation')} onChange={(e) => setReason(e.target.value)} />
          {!reason.trim() && <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 4 }} data-testid="pkg-rm-need">{t('写了原因才能删', 'Give a reason to remove it')}</div>}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <button className="btn-line" onClick={onClose} disabled={busy} data-testid="pkg-rm-cancel">{t('取消', 'Cancel')}</button>
          <button className="btn-navy" style={{ background: ok ? 'var(--danger)' : undefined, borderColor: ok ? 'var(--danger)' : undefined }} disabled={!ok} onClick={go} data-testid="pkg-rm-go">
            {busy ? t('删除中…', 'Removing…') : t('删除', 'Remove')}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------- 这个项目的业务:加 / 删(制作过程中范围变了) ---------- */
function ServicesBar({ p, canEd }: { p: Project; canEd: boolean }) {
  const { dispatch, me } = useStore();
  const { lang, t } = useLang();
  const [svc, setSvc] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const countOf = (k: string) => p.packages.filter((x) => x.svc === k).length;
  return (
    <div className="panel" style={{ padding: '12px 16px', borderStyle: 'dashed' }} data-testid="job-services">
      <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{t('这个项目的业务', 'Services in this project')}</span>
        {p.packages.map((pk, i) => (
          <span key={i} className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }}>
            <span className="bdot" style={{ background: svcColor(pk.svc) }} />
            {svcName(pk.svc, lang)}{pkgSuffix(p, i) ? ' ' + pkgSuffix(p, i) : ''}
            <RemovePkgButton p={p} pkgIdx={i} kind="bar" />
          </span>
        ))}
      </div>
      {/* REQ-079:Sales / PM 看到一行说明 */}
      {canEd && !isFull(me) && (
        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 8 }} data-testid="job-rm-note">
          {t('删除业务只有 PD / BD 能做。项目要减少业务，请找 PD / BD。', 'Only PD / BD can remove a service. If the project drops a service, ask PD / BD.')}
        </div>
      )}
      {canEd && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap', marginTop: 10, paddingTop: 10, borderTop: '1px dashed var(--row-line)' }}>
          <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>＋ {t('添加业务', 'Add service')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('软件业务加一组 1 行（Service Item 预填业务名）；硬件业务加一张登记表卡；排期和信息清单照常生成', 'A software service adds one row (Service Item pre-filled); a hardware service adds a register card; its schedule and checklist are created as usual')}</span>
          <div style={{ flex: 1 }} />
          <select className="in sm" value={svc} onChange={(e) => setSvc(e.target.value)} style={{ width: 'auto' }} data-testid="job-add-svc">
            <option value="">{t('— 选择业务 —', '— select service —')}</option>
            {Object.keys(SVC).map((k) => <option key={k} value={k}>{svcName(k, lang)}{countOf(k) ? t(`（已有 ${countOf(k)} 份）`, ` (${countOf(k)} existing)`) : ''}</option>)}
          </select>
          <input className="in sm" style={{ width: 150 }} value={label} onChange={(e) => setLabel(e.target.value)}
            placeholder={t('实例名(可空)', 'Instance name (optional)')}
            title={t('同类多份时用来区分,例如「大堂 LED」「入口 LED」;留空则按 ①②③ 标号', 'Distinguishes multiple of the same type, e.g. "Lobby LED"; blank falls back to ①②③')} />
          <button className="btn-navy sm" disabled={busy || !svc} data-testid="job-add-svc-go"
            onClick={async () => {
              setBusy(true);
              await dispatch(p.id, { type: 'addServicePackage', svc, patch: {}, asNew: true, label: label.trim() });
              setBusy(false); setSvc(''); setLabel('');
            }}>{busy ? t('添加中…', 'Adding…') : t('添加', 'Add')}</button>
        </div>
      )}
    </div>
  );
}

function RecordCard({ p, pk, pkgIdx, def: baseDef, canEd, register, legacy }: {
  p: Project; pk: ServicePackage; pkgIdx: number; def: RegisterDef; canEd: boolean; legacy?: boolean;
  register?: (idx: number, api: { begin: () => void; save: () => Promise<void>; cancel: () => void } | null) => void;
}) {
  const { dispatch, me, recordFields, avDerived } = useStore();
  const { lang, t } = useLang();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  /* REQ-023: 字段可由用户增减 —— 把覆盖并进 def,下游 def.fields 自动跟着走 */
  const [fieldEdit, setFieldEdit] = useState(false);
  const def = useMemo<RegisterDef>(() => ({ ...baseDef, fields: fieldsOf(baseDef, recordFields) }), [baseDef, recordFields]);

  const rec = pk.record;
  /* REQ-039:这个项目 LED 方案配置算出来的那几个数 */
  const derived = avDerived[p.id];
  const status = (rec?.status as string) || defaultStatus(def.kind);
  const incomplete = isIncomplete(def, rec, undefined, p);
  const fam = statusFamily(def.kind);

  function begin() {
    const d: Record<string, string> = { status };
    def.fields.forEach((f) => { if (f.type !== 'formula') d[f.key] = fieldVal(f, rec, p, derived); });
    setDraft(d);
    setEditing(true);
  }
  async function save() {
    setBusy(true);
    const ok = await dispatch(p.id, { type: 'setRecord', pkg: pkgIdx, patch: draft });
    setBusy(false);
    if (ok) setEditing(false);
  }
  const set = (k: string, v: string) => setDraft((d) => ({ ...d, [k]: v }));

  /* REQ-032: 把本卡的 进入编辑 / 保存 / 取消 交给页面级「总编辑」调度。
     依赖里带上 rec 与 def.fields —— 字段或值变了要重新注册,
     否则总编辑保存的会是旧闭包里的 draft 初值。 */
  const beginRef = React.useRef(begin), saveRef = React.useRef(save);
  beginRef.current = begin; saveRef.current = save;
  React.useEffect(() => {
    if (!register || !canEd) return;
    register(pkgIdx, {
      begin: () => beginRef.current(),
      save: async () => { await saveRef.current(); },
      cancel: () => setEditing(false),
    });
    return () => register(pkgIdx, null);
  }, [register, canEd, pkgIdx]);

  const sm = statusMeta(def.kind, status);
  const updated = rec?.updatedAt ? new Date(rec.updatedAt as number) : null;

  return (
    <div className="panel clip">
      <div className="panel-head" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ width: 10, height: 10, borderRadius: 3, background: svcColor(pk.svc) }} />
        {/* REQ-026: 同类有多份时,标题带上实例名或 ①②③ */}
        <span className="panel-title">
          {svcName(pk.svc, lang)}
          {pkgSuffix(p, pkgIdx) && <span style={{ color: 'var(--bronze)', marginLeft: 6 }}>{pkgSuffix(p, pkgIdx)}</span>}
          <span style={{ color: 'var(--text2)', fontWeight: 400 }}> · {t('资料', 'Record')}</span>
        </span>
        {!def.confirmed && (
          <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b', fontSize: 10.5 }}>{t('列待PD确认', 'cols draft')}</span>
        )}
        {incomplete && !editing && (
          <span className="badge" style={{ background: '#fef3c7', color: '#92600a', fontSize: 10.5 }}><Icon name="alert" size={11} />{t('资料不完整', 'incomplete')}</span>
        )}
        <div style={{ flex: 1 }} />
        {!editing && (
          <span className="badge" style={{ background: 'var(--hover-bg)', color: sm[3] }}>
            <span className="bdot" style={{ background: sm[3] }} />{lang === 'zh' ? sm[1] : sm[2]}
          </span>
        )}
        {/* REQ-032: 卡片上不再各放一个编辑按钮 —— 整页只留顶部那一个「总编辑」,
            需求方明确否掉了分块编辑。 */}
        {/* REQ-023: 字段定义是全局的(改一次影响该服务类型所有项目),只给 PD/BD */}
        {canAdmin(me) && !editing && !legacy && (
          <button className="btn-line sm" style={fieldEdit ? { borderColor: 'var(--navy700)', color: 'var(--navy900)', fontWeight: 600 } : undefined}
            onClick={() => setFieldEdit(!fieldEdit)}>
            {fieldEdit ? t('完成', 'Done') : t('增减字段', 'Edit fields')}
          </button>
        )}
        {/* REQ-026: 删除这一份业务。REQ-059:谁能删由 canRemovePkg 定(和后端同一个判断) */}
        {!editing && !legacy && <RemovePkgButton p={p} pkgIdx={pkgIdx} kind="card" />}
      </div>

      {fieldEdit && !editing && <FieldEditor svc={baseDef.svc} builtin={baseDef.fields} current={def.fields} onClose={() => setFieldEdit(false)} />}

      {!editing ? (
        /* REQ-027: 按分组渲染,组内两列 —— 尺寸/数量/计算这些相关字段聚在一块,
           不再一长条竖着散开。没设分组的字段归到最前面的「未分组」里照旧显示。 */
        <div style={{ padding: '2px 0 6px' }}>
          {groupFields(def.fields).map(([gname, gfields]) => (
            <div key={gname || '_'}>
              {gname && (
                <div style={{ padding: '10px 18px 4px', fontSize: 11, fontWeight: 700, letterSpacing: '.05em', textTransform: 'uppercase', color: 'var(--text2)' }}>
                  {/* REQ-041: 出厂分组名是「中文 English」混排的一串,EN 下只留英文 */}
                  {fieldGroupTerm(gname, lang)}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(260px,1fr))', gap: '0 18px', padding: '0 18px' }}>
                {gfields.map((f) => {
                  const isF = f.type === 'formula';
                  const val = isF ? formulaText(f, def.fields, rec, derived) : fieldVal(f, rec, p, derived);
                  const missing = !isF && f.required && !val.trim();
                  /* REQ-039: 关键信息粗体 —— 公式算出来的结果本来就是重点,一并加粗 */
                  const key = !!f.highlight || isF;
                  return (
                    <div key={f.key} style={{ display: 'flex', gap: 10, alignItems: 'baseline', padding: '7px 0', borderBottom: '1px solid var(--row-line)', minWidth: 0 }}>
                      <span style={{ flex: '0 0 40%', fontSize: 12, color: key ? 'var(--navy900)' : 'var(--text2)', fontWeight: key ? 700 : 600 }}>
                        {lang === 'zh' ? f.zh : f.en}
                        {f.required && <span style={{ color: 'var(--danger)' }}> *</span>}
                        {isF && <span title={f.formula} style={{ marginLeft: 5, fontSize: 10, color: 'var(--bronze)' }}>ƒ</span>}
                      </span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: key ? 700 : 400, background: missing ? 'var(--hl-cell, #fef3c7)' : undefined }}>
                        {isF
                          ? <b className="tnum" style={{ color: val === '—' ? '#b6bfc9' : 'var(--navy900)' }}>{val}</b>
                          : val ? <FieldValue f={f} val={val} lang={lang} />
                          : <span style={{ color: missing ? '#b8860b' : '#b6bfc9', fontWeight: 400 }}>{missing ? t('待补充', 'to fill') : '—'}</span>}
                        {/* REQ-039:这个数是方案配置带过来的,还是人改过的 */}
                        <DerivedMark fkey={f.key} rec={rec} d={derived} />
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div style={{ padding: '4px 0' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              <tr>
                <th style={cellK}>{t('状态', 'Status')}</th>
                <td style={cellV}>
                  <select className="in sm" value={draft.status || ''} onChange={(e) => set('status', e.target.value)} style={{ maxWidth: 220 }}>
                    {fam.map((s) => <option key={s[0]} value={s[0]}>{lang === 'zh' ? s[1] : s[2]}</option>)}
                  </select>
                </td>
              </tr>
              {def.fields.map((f) => (
                <tr key={f.key}>
                  <th style={f.highlight ? { ...cellK, color: 'var(--navy900)', fontWeight: 700 } : cellK}>
                    {lang === 'zh' ? f.zh : f.en}{f.required && <span style={{ color: 'var(--danger)' }}> *</span>}
                    {f.type === 'formula' && <span title={f.formula} style={{ marginLeft: 5, fontSize: 10, color: 'var(--bronze)' }}>ƒ</span>}
                  </th>
                  <td style={cellV}>
                    {/* REQ-027: 公式字段是算出来的,编辑态也不给手填 —— 随着上面的
                        源字段边改边重算,所见即保存后的值。 */}
                    {f.type === 'formula' ? (
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                        <b className="tnum">{formulaText(f, def.fields, { ...(rec || {}), ...draft })}</b>
                        <span style={{ fontSize: 11, color: 'var(--text2)' }}>= {f.formula}</span>
                      </span>
                    ) : (
                      <FieldInput f={f} val={draft[f.key] || ''} onChange={(v) => set(f.key, v)} lang={lang} />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* 保存 / 取消 统一放在页面顶部,这里不再重复一套 */}
        </div>
      )}

      {/* REQ-035 内嵌调用:这个业务类型下挂的知识库文档,就地列出来 */}
      {!editing && !legacy && <KbLinks svc={pk.svc} compact />}

      {updated && !editing && (
        <div style={{ padding: '8px 18px', fontSize: 11, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }}>
          {t('最后更新', 'Updated')} {updated.toLocaleDateString()} {updated.toTimeString().slice(0, 5)}
        </div>
      )}
    </div>
  );
}

function FieldValue({ f, val, lang }: { f: FieldDef; val: string; lang: 'zh' | 'en' }) {
  if (f.type === 'url') return <a href={val} target="_blank" rel="noreferrer" style={{ color: 'var(--info)', wordBreak: 'break-all' }}>{val}</a>;
  if (f.type === 'textarea') return <span style={{ whiteSpace: 'pre-wrap' }}>{val}</span>;
  /* REQ-039: 下拉显示选项名而不是存的 key */
  if (f.type === 'select') return <span>{optionLabel(f, val, lang)}</span>;
  return <span>{val}</span>;
}

function FieldInput({ f, val, onChange, lang }: { f: FieldDef; val: string; onChange: (v: string) => void; lang: 'zh' | 'en' }) {
  if (f.type === 'textarea') return <textarea className="in sm" value={val} onChange={(e) => onChange(e.target.value)} style={{ minHeight: 52 }} />;
  if (f.type === 'select') {
    /* REQ-039: 一个字段从文本改成下拉之后,老数据的值多半不在选项里。
       把它补成一个选项显示出来,不然编辑一进来就是空的 —— 存下去等于把
       历史值抹了。用户重新选一个新选项就自然覆盖掉。 */
    const opts = f.options || [];
    const legacy = val && !opts.some((o) => o[0] === val);
    return (
      <select className="in sm" value={val} onChange={(e) => onChange(e.target.value)} style={{ maxWidth: 220 }}>
        <option value="">—</option>
        {opts.map((o) => <option key={o[0]} value={o[0]}>{lang === 'zh' ? o[1] : o[2]}</option>)}
        {legacy && <option value={val}>{val}（{lang === 'zh' ? '原值' : 'existing'}）</option>}
      </select>
    );
  }
  if (f.type === 'number') return <input className="in sm" type="number" value={val} onChange={(e) => onChange(e.target.value)} style={{ maxWidth: 190 }} />;
  return <input className="in sm" type={f.type === 'date' ? 'date' : 'text'} value={val} onChange={(e) => onChange(e.target.value)} style={f.type === 'date' ? { maxWidth: 190 } : undefined} />;
}

const cellK: React.CSSProperties = { textAlign: 'left', width: '32%', padding: '10px 18px', fontSize: 12.5, fontWeight: 600, color: 'var(--text2)', borderTop: '1px solid var(--row-line)', verticalAlign: 'top' };
const cellV: React.CSSProperties = { padding: '10px 18px', fontSize: 13, borderTop: '1px solid var(--row-line)' };


/* ===== REQ-023 — 每个服务类型的字段增减 / 改名 / 换类型 / 排序 =====
   改的是「服务类型」级别的定义:同一类型下所有项目的 Job Record 与项目档案
   登记表都跟着变(需求要的同源)。字段值挂在各项目自己的 record 上,这里只改
   列定义,不动任何已填的数据 —— 删列时值还在库里,把列加回来数据就回来了。 */
export function FieldEditor({ svc, builtin, current, onClose }: {
  svc: string; builtin: FieldDef[]; current: FieldDef[]; onClose: () => void;
}) {
  const { setToast, refreshRecordFields } = useStore();
  const { lang, t } = useLang();
  const [rows, setRows] = useState<FieldDef[]>(() => current.map((f) => ({ ...f })));
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const builtinKeys = new Set(builtin.map((f) => f.key));

  const patch = (i: number, up: Partial<FieldDef>) =>
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...up } : r)));

  function addField() {
    const name = prompt(t('新字段名称(中文)', 'New field name'), '');
    if (!name || !name.trim()) return;
    /* key 用来在 record 里存值,必须字母开头且唯一 —— 自动生成,避免用户手填出错 */
    let base = 'f' + name.trim().replace(/[^A-Za-z0-9]/g, '') .slice(0, 20);
    if (base === 'f') base = 'field';
    let key = base, n = 2;
    const used = new Set(rows.map((r) => r.key));
    while (used.has(key)) key = base + n++;
    setRows((rs) => [...rs, { key, zh: name.trim(), en: name.trim(), type: 'text' }]);
  }

  function removeField(i: number) {
    const f = rows[i];
    const msg = builtinKeys.has(f.key)
      ? t(`「${f.zh}」是内置字段。删除后该服务类型的所有项目(Job Record 与项目档案)都不再显示这一列。\n已填的数据不会被删除,把字段加回来就会重新出现。确定删除?`,
          `"${f.zh}" is a built-in column. Removing it hides it for every project of this service type. Existing values are kept and reappear if you add it back. Remove?`)
      : t(`删除字段「${f.zh}」?已填的数据保留,加回来即可恢复显示。`, `Remove "${f.zh}"? Values are kept and reappear if you add it back.`);
    if (!confirm(msg)) return;
    setRows((rs) => rs.filter((_, k) => k !== i));
  }

  async function save() {
    setBusy(true);
    const res = await fetch('/api/record-fields', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ svc, fields: rows }),
    });
    setBusy(false);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) { setToast(d.error || t('保存失败', 'Save failed')); return; }
    await refreshRecordFields();
    setToast(t('字段已更新 — 该业务下所有项目一致', 'Fields updated across this service'));
    onClose();
  }

  async function restore() {
    if (!confirm(t('恢复成出厂默认字段?你的自定义字段定义会丢失(已填数据保留)。', 'Restore the built-in columns? Your custom definitions are lost (values kept).'))) return;
    setBusy(true);
    const res = await fetch(`/api/record-fields?svc=${encodeURIComponent(svc)}`, { method: 'DELETE' });
    setBusy(false);
    if (!res.ok) { setToast(t('恢复失败', 'Restore failed')); return; }
    await refreshRecordFields();
    setToast(t('已恢复默认字段', 'Restored built-in columns'));
    onClose();
  }

  return (
    <div style={{ padding: '14px 18px', background: 'var(--hover-bg)', borderTop: '1px solid var(--row-line)', borderBottom: '1px solid var(--row-line)' }}>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', marginBottom: 10 }}>
        {t('改的是这个业务类型的列定义 —— 保存后,该业务下所有项目的 Job Record 与「项目档案」登记表都会一致。已填的数据不会被删。',
           'These columns apply to every project of this service type, in both Job Record and Project Registers. Existing values are never deleted.')}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 7 }}>
        {rows.map((f, i) => (
          <div key={f.key}
            onDragOver={(e) => { if (drag !== null) e.preventDefault(); }}
            onDrop={(e) => {
              e.preventDefault();
              if (drag === null || drag === i) return;
              setRows((rs) => { const c = [...rs]; const [m] = c.splice(drag, 1); c.splice(i, 0, m); return c; });
              setDrag(null);
            }}
            style={{
              display: 'grid', gridTemplateColumns: '18px minmax(120px,1.4fr) minmax(110px,1.2fr) 116px 128px 28px',
              gap: 8, alignItems: 'center', background: 'var(--card, #fff)',
              border: '1px solid var(--border)', borderRadius: 8, padding: '7px 9px',
              opacity: drag === i ? 0.45 : 1,
            }}>
            <span draggable onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
              title={t('拖动排序', 'Drag to reorder')}
              style={{ cursor: 'grab', color: 'var(--text2)', userSelect: 'none', fontSize: 13, textAlign: 'center' }}>⠿</span>
            <input className="in sm" value={f.zh} placeholder={t('中文名', 'Name (ZH)')}
              onChange={(e) => patch(i, { zh: e.target.value })} />
            <input className="in sm" value={f.en} placeholder={t('英文名', 'Name (EN)')}
              onChange={(e) => patch(i, { en: e.target.value })} />
            <select className="in sm" value={f.type}
              onChange={(e) => {
                const type = e.target.value as FieldType;
                patch(i, {
                  type,
                  options: type === 'select' ? (f.options && f.options.length ? f.options : [['optionA', '选项A', 'Option A']]) : undefined,
                  formula: type === 'formula' ? (f.formula || '') : undefined,
                  decimals: type === 'formula' ? (f.decimals ?? 2) : undefined,
                });
              }}>
              {FIELD_TYPES.map(([v, zh, en]) => <option key={v} value={v}>{lang === 'zh' ? zh : en}</option>)}
            </select>
            <label style={{ fontSize: 11.5, display: 'inline-flex', gap: 5, alignItems: 'center', color: 'var(--text2)' }}>
              <input type="checkbox" checked={!!f.required} onChange={(e) => patch(i, { required: e.target.checked })} />
              {t('必填', 'Req.')}
              {/* REQ-039: 关键信息加粗显示 */}
              <input type="checkbox" checked={!!f.highlight} onChange={(e) => patch(i, { highlight: e.target.checked })}
                title={t('标为关键信息 —— 在资料卡和登记表里加粗显示', 'Mark as key info — shown in bold')} />
              {t('重点', 'Key')}
            </label>
            <button className="btn-line sm danger" title={t('删除字段', 'Remove field')} onClick={() => removeField(i)}>✕</button>

            {f.type === 'select' && (
              <div style={{ gridColumn: '2 / -1', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: 'var(--text2)' }}>{t('选项(逗号分隔)', 'Options (comma-separated)')}</span>
                <input className="in sm" style={{ flex: 1, minWidth: 200 }}
                  value={(f.options || []).map((o) => o[1]).join(', ')}
                  placeholder="360, 720, VR, AR"
                  onChange={(e) => patch(i, {
                    options: e.target.value.split(',').map((x) => x.trim()).filter(Boolean)
                      .map((x) => [x, x, x] as [string, string, string]),
                  })} />
              </div>
            )}

            {/* REQ-027: 公式字段 —— 表达式由你自己填,系统不写死任何一条 */}
            {f.type === 'formula' && (
              <div style={{ gridColumn: '2 / -1', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, color: 'var(--bronze)', fontWeight: 700 }}>ƒ =</span>
                <input className="in sm" style={{ flex: 1, minWidth: 220, fontFamily: 'ui-monospace, monospace' }}
                  value={f.formula || ''} placeholder="L * H / 1000000"
                  onChange={(e) => patch(i, { formula: e.target.value })} />
                <span style={{ fontSize: 11, color: 'var(--text2)' }}>{t('小数位', 'Decimals')}</span>
                <input className="in sm" type="number" min={0} max={6} style={{ width: 60 }}
                  value={f.decimals ?? 2} onChange={(e) => patch(i, { decimals: Math.max(0, Math.min(6, parseInt(e.target.value) || 0)) })} />
              </div>
            )}
            {f.type === 'formula' && (
              <div style={{ gridColumn: '2 / -1', fontSize: 11, color: 'var(--text2)' }}>
                {t('可用字段:', 'Available fields: ')}
                {rows.filter((r) => r.key !== f.key && r.type !== 'formula').map((r) => r.key).join(' · ') || t('（先加几个数字字段）', '(add number fields first)')}
                <span style={{ marginLeft: 8 }}>{t('只支持 + - * / 与括号。', 'Only + - * / and parentheses.')}</span>
              </div>
            )}

            {/* 分组名:同组字段在资料卡里聚成一块、组内两列 */}
            <div style={{ gridColumn: '2 / -1', display: 'flex', gap: 6, alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: 'var(--text2)' }}>{t('分组', 'Group')}</span>
              <input className="in sm" style={{ maxWidth: 200 }} value={f.group || ''}
                placeholder={t('留空 = 不分组', 'blank = ungrouped')}
                list="rf-groups"
                onChange={(e) => patch(i, { group: e.target.value })} />
            </div>
          </div>
        ))}
      </div>

      <datalist id="rf-groups">
        {[...new Set(rows.map((r) => r.group).filter(Boolean))].map((g) => <option key={g} value={g!} />)}
      </datalist>

      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn-line sm" style={{ borderStyle: 'dashed' }} onClick={addField}>＋ {t('新增字段', 'Add field')}</button>
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" onClick={restore} disabled={busy}>↺ {t('恢复默认', 'Restore default')}</button>
        <button className="btn-line sm" onClick={onClose} disabled={busy}>{t('取消', 'Cancel')}</button>
        <button className="btn-navy sm" onClick={save} disabled={busy || rows.length === 0}>
          {busy ? t('保存中…', 'Saving…') : t('保存字段', 'Save fields')}
        </button>
      </div>
    </div>
  );
}


/* REQ-027: 按 group 归拢字段,保持原顺序;未分组的排最前面 */
function groupFields(fields: FieldDef[]): [string, FieldDef[]][] {
  const order: string[] = [];
  const map = new Map<string, FieldDef[]>();
  fields.forEach((f) => {
    const g = f.group || '';
    if (!map.has(g)) { map.set(g, []); order.push(g); }
    map.get(g)!.push(f);
  });
  order.sort((a, b) => (a === '' ? -1 : b === '' ? 1 : 0));   // 未分组的置顶,其余保持出现顺序
  return order.map((g) => [g, map.get(g)!]);
}

/* REQ-039:资料卡上数量 L/H、电源线、数据线由 LED 方案配置带过来。带过来的标
   一个淡淡的「配」;人改过、且和带过来的不一样,标「已人工调整」,把原来那个
   数留在 hover 里 —— 不留就没人知道改之前是多少,也没法判断该信哪个。 */
function DerivedMark({ fkey, rec, d }: { fkey: string; rec: ServicePackage['record']; d?: AvDerived }) {
  const { t } = useLang();
  if (!d || !isDerivedKey(fkey)) return null;
  const dv = derivedVal(fkey, d);
  if (dv == null) return null;
  const when = new Date(d.at).toLocaleDateString();
  if (isOverridden(fkey, rec, d)) {
    return (
      <span className="badge" data-testid="derived-override"
        title={t(`方案配置算出来是 ${dv}(${d.packVersion} · ${when})`, `Configuration computed ${dv} (${d.packVersion} · ${when})`)}
        style={{ background: '#fdf3eb', color: '#8A4A17', marginLeft: 6 }}>
        {t('已人工调整', 'edited')}
      </span>
    );
  }
  if (recordVal(rec, fkey).trim()) return null;
  return (
    <span className="badge" data-testid="derived-auto"
      title={t(`来自 LED 方案配置(${d.packVersion} · ${when})`, `From the LED configuration (${d.packVersion} · ${when})`)}
      style={{ background: 'var(--hover-bg)', color: 'var(--text2)', marginLeft: 6 }}>
      {t('配', 'auto')}
    </span>
  );
}
