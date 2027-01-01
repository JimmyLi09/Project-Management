'use client';

/* ===== REQ-066 · 信息清单:资料版本 + 「收到新版本」=====
   · 版本:一项资料收过几版(v1、v2 …,各带收到日期)—— 就是 REQ-042 的收料记录,从早到晚数;
   · 状态是「已确认」的资料多一个按钮「收到新版本」:当场填影响哪个阶段、需要多做几天、处理方式,
     平台带出邮件 DC(4 种写法),PM 自己发,点「确认 · 邮件已发」后才生效;
   · 先只记了一版、还没选处理方式的(「先记下」或直接加了一条收料记录):标「新版本未处理」,
     总览「风险与受阻」和负责 PM 的待办里同时出现,处理后消失。 */
import React, { useMemo, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { canEditIn, canQuoteRev } from '@/lib/permissions';
import { cellSvc, type ClFields } from '@/lib/clCells';
import {
  MAT_HOWS, calDelivery, calDone, changesOf, dcMailKey, doneStages, mailDay, pendingFor, planErrText, shortDay, tryAdjust, versionsOf,
} from '@/lib/delays';
import { dayDiff, maxExtendAlone } from '@/features/schedule-planner/domain/overlap';
import type { LocalDate } from '@/features/schedule-planner/domain/schedule';
import { localDay } from '@/lib/localDate';
import { mailBody, renderMail } from '@/lib/mailTpl';
import { pkgSuffix } from '@/lib/project';
import { isStageRow } from '@/lib/scheduleSync';
import { svcName } from '@/lib/templates';
import { useMailStates } from '../useMailTpls';
import type { ChecklistItem, MatChange, MatHow, Project } from '@/lib/types';

/* 阶段名常常是一整句(「Angle stage:出 wireframe 草图…」),邮件和下拉里只留冒号前面那一段 */
export const shortStage = (name: string) => (name.split(/[：:]/)[0] || name).trim().slice(0, 40);
const chip: React.CSSProperties = { fontSize: 11, padding: '1px 7px', borderRadius: 9, background: 'var(--hover-bg)', color: 'var(--text2)', whiteSpace: 'nowrap' };

/* 行上:版本标签、未处理的标记、按钮、处理之后的跟进(客户回复 / Sales 报价) */
/* REQ-103:compact = 放在清单表格的格子里 —— 版本只写 v1、v2(日期和文件名在鼠标提示里,最新日期表格里另有一栏),按钮的字短一点,一行放得下 */
export function MatBar({ p, it, c, cell, canEd, open, onToggle, compact }: {
  p: Project; it: ChecklistItem; c: ClFields; cell?: string; canEd: boolean; open: boolean; onToggle: () => void; compact?: boolean;
}) {
  const { me, dispatch, setToast } = useStore();
  const { t } = useLang();
  const vs = versionsOf(c);
  const pend = pendingFor(p, it.id || '', cell);
  const canMat = canEd && canEditIn(me, p, 'schedule');
  /* 最近处理过的那一条(保持原日期 / 收费的还要跟进) */
  const last = changesOf(p).filter((x) => x.item === it.id && (x.cell || '') === (cell || '') && x.done).slice(-1)[0];
  const days = pend ? Math.max(0, dayDiff(localDay(new Date(pend.at)) as LocalDate, localDay() as LocalDate)) : 0;
  const k = `${it.id}${cell ? '-' + cell : ''}`;
  if (!vs.length && !pend) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, alignItems: 'flex-start' }} data-testid={`mat-bar-${k}`}>
      {vs.length > 0 && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }} data-testid={`mat-versions-${k}`}>
          {vs.map((v, i) => (
            <span key={v.rc} data-testid="mat-ver" title={compact ? [v.date, v.file].filter(Boolean).join(' · ') || undefined : v.file || undefined}
              style={i === vs.length - 1 ? { ...chip, background: 'var(--navy900)', color: '#fff' } : chip}>
              v{v.n}{v.date && !compact ? ` · ${v.date.slice(5)}` : ''}
            </span>
          ))}
        </div>
      )}
      {pend && (
        <span className="badge" data-testid={`mat-pending-${k}`} style={{ background: '#fde4e4', color: '#b91c1c' }}>
          {days > 0 ? t(`新版本未处理 · 已 ${days} 天`, `New revision not handled · ${days} d`) : t('新版本未处理 · 今天收到', 'New revision not handled · received today')}
        </span>
      )}
      {canMat && (pend || c.status === 'confirmed') && (
        <button className={pend ? 'btn-navy sm' : 'btn-line sm'} data-testid={`mat-btn-${k}`} onClick={onToggle}
          title={compact ? (pend ? t('处理这个新版本', 'Handle this revision') : t('收到新版本', 'New revision received')) : undefined}>
          {open ? t('收起', 'Close') : pend ? (compact ? t('处理新版本', 'Handle') : t('处理这个新版本', 'Handle this revision')) : compact ? t('新版本', 'New rev.') : t('收到新版本', 'New revision received')}
        </button>
      )}
      {last?.done?.how === 'keep' && (
        last.reply
          ? <span style={{ fontSize: 11.5, color: 'var(--success)' }} data-testid={`mat-replied-${k}`}>✓ {t(`v${last.ver} 保持原日期 · 客户已回复优先项`, `v${last.ver} date kept · client replied`)}</span>
          : (
            <span style={{ fontSize: 11.5, color: '#a8690b', display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }} data-testid={`mat-wait-reply-${k}`}>
              {t(`v${last.ver} 保持原日期 · 等客户回复优先做哪些`, `v${last.ver} date kept · waiting for the client’s priorities`)}
              {canMat && (
                <button className="btn-line sm" data-testid={`mat-reply-${k}`}
                  onClick={async () => { const ok = await dispatch(p.id, { type: 'matReply', change: last.id }, { onError: (m) => setToast(`⚠ ${m}`) }); if (ok) setToast(t('已记下：客户已回复', 'Recorded: client replied')); }}>
                  {t('客户已回复', 'Client replied')}
                </button>
              )}
            </span>
          )
      )}
      {last?.done?.how === 'charge' && (
        last.quote
          ? <span style={{ fontSize: 11.5, color: 'var(--success)' }} data-testid={`mat-quoted-${k}`}>✓ {t(`v${last.ver} 变更单 · 已出 revised quotation`, `v${last.ver} variation · revised quotation sent`)}</span>
          : (
            <span style={{ fontSize: 11.5, color: '#a8690b', display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }} data-testid={`mat-wait-quote-${k}`}>
              {t(`v${last.ver} 另开变更单 · 等 Sales 出 revised quotation`, `v${last.ver} variation · waiting for Sales’ revised quotation`)}
              {canQuoteRev(me, p) && (
                <button className="btn-line sm" data-testid={`mat-quote-${k}`}
                  onClick={async () => { const ok = await dispatch(p.id, { type: 'matQuote', change: last.id }, { onError: (m) => setToast(`⚠ ${m}`) }); if (ok) setToast(t('已标「已出报价」', 'Marked as quoted')); }}>
                  {t('已出报价', 'Quoted')}
                </button>
              )}
            </span>
          )
      )}
    </div>
  );
}

/* 行下面展开的表单 */
export function MatForm({ p, it, cell, cellName, onClose }: { p: Project; it: ChecklistItem; cell?: string; cellName?: string; onClose: () => void }) {
  const { dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const mails = useMailStates();
  const pend: MatChange | undefined = pendingFor(p, it.id || '', cell);
  const holder = (cell ? it.cells?.[cell] : it) as ClFields | undefined;
  /* 这项资料哪些业务用得到(分格的项就是那一格的业务 / 那一份) */
  const pkgIdxs = useMemo(() => {
    const all = p.packages.map((_, i) => i);
    if (cell) { const own = all.filter((i) => p.packages[i].id === cell); if (own.length) return own; const svc = cellSvc(p, cell); return all.filter((i) => p.packages[i].svc === svc); }
    const hit = all.filter((i) => !it.svcs?.length || it.svcs.includes(p.packages[i].svc));
    return hit.length ? hit : all;
  }, [p, it, cell]);
  const [pi, setPi] = useState(pkgIdxs[0] ?? 0);
  const pk = p.packages[pi];
  const stages = useMemo(() => {
    if (!pk) return [];
    const done = doneStages(pk);
    if (pk.calendar?.stages.length) return pk.calendar.stages.map((s, i) => ({ id: s.id, zh: s.name, en: s.nameEn || s.name, done: done.has(i) }));
    return pk.schedule.filter((r) => r.id && isStageRow(r)).map((r) => ({ id: r.id!, zh: r.task, en: r.taskEn || r.task, done: r.status === 'done' }));
  }, [pk]);
  /* 默认选正在做的那个阶段;没有就第一个没完成的 */
  const firstOpen = useMemo(() => {
    const wip = pk?.schedule.find((r) => r.status === 'wip' && stages.some((s) => s.id === r.id && !s.done));
    return wip?.id || stages.find((s) => !s.done)?.id || stages[0]?.id || '';
  }, [pk, stages]);
  const [stage, setStage] = useState('');
  const sid = stages.some((s) => s.id === stage) ? stage : firstOpen;
  const [days, setDays] = useState(2);
  const [how, setHow] = useState<MatHow>('adjust');
  const [cascade, setCascade] = useState(true);
  const [date, setDate] = useState(localDay());
  const [file, setFile] = useState('');
  const [busy, setBusy] = useState(false);

  const vs = holder ? versionsOf(holder) : [];
  const ver = pend ? pend.ver : vs.length + 1;
  const got = pend ? pend.date : date;
  const st = stages.find((s) => s.id === sid);
  const sched = !!pk && calDone(pk.calendar);
  const trial = how === 'adjust' && pk && st ? tryAdjust(pk, st.id, days, cascade) : null;
  const cur = pk ? calDelivery(pk.calendar) : '';
  const delta = trial?.ok ? trial.delta : 0;
  const to = trial?.ok ? trial.to : cur;
  const mailKey = dcMailKey(how, delta);
  const stageName = st ? shortStage(st.en || st.zh) : '';
  const mail = mails ? renderMail(mailBody(mails, mailKey), { item: it.en || it.zh, rev: ver, stage: stageName, newDate: mailDay(to), date: mailDay(cur) }) : '';
  const idx = pk?.calendar?.stages.findIndex((s) => s.id === sid) ?? -1;
  const maxAlone = pk && sched && idx >= 0 ? maxExtendAlone(pk.calendar!.boundaries as LocalDate[], pk.calendar!.stages, pk.calendar!.starts, idx) : null;
  const problem = !st ? t('这份业务还没有阶段。', 'This service has no stages yet.')
    : how === 'adjust' && trial && !trial.ok ? planErrText(trial.error, lang)
      : !pend && got < (vs[vs.length - 1]?.date || '') ? t('新版本的收到日期不能早于上一版。', 'The new revision cannot be dated before the previous one.') : '';

  async function confirm() {
    if (!st || problem) return;
    setBusy(true);
    const ok = await dispatch(p.id, {
      type: 'matHandle', ...(pend ? { change: pend.id } : { item: it.id!, ...(cell ? { cell } : {}), rec: { date, fileName: file } }),
      pkg: pi, stage: st.id, days, how, ...(how === 'adjust' ? { cascade } : {}),
    }, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (!ok) return;
    setToast(how === 'adjust'
      ? (delta > 0 ? t(`交付日期顺延 ${delta} 天，延期原因记为「客户设计变更」`, `Delivery moved ${delta} d later; delay recorded as “client design change”`) : t('阶段已延长，交付日期不变', 'Stage extended; delivery date unchanged'))
      : how === 'keep' ? t('已记录。等客户确认优先项；明天还没回复会再提醒', 'Recorded. Waiting for the client’s priorities — you will be reminded tomorrow if there is no reply')
        : t('已转 Sales：48 小时内出 revised quotation', 'Passed to Sales: revised quotation within 48 hours'));
    onClose();
  }
  async function later() {
    setBusy(true);
    const ok = await dispatch(p.id, { type: 'addReceipt', item: it.id!, ...(cell ? { cell } : {}), rec: { date, fileName: file, status: 'received' } }, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (ok) { setToast(t('已记下这一版。还没选处理方式 —— 会出现在总览和你的待办里', 'Revision recorded. Handling not chosen yet — it now shows on the overview and in your tasks')); onClose(); }
  }

  const lab: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)' };
  const on = { background: 'var(--navy900)', borderColor: 'var(--navy900)' };
  return (
    <div data-testid="mat-form" data-item={it.id} style={{ padding: '14px 24px 16px 44px', background: '#faf8f4', borderBottom: '1px solid var(--row-line)' }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <b style={{ fontSize: 13.5, color: 'var(--navy900)' }} data-testid="mat-form-title">
          {lang === 'zh' ? it.zh : it.en || it.zh}{cellName ? ` · ${cellName}` : ''} · v{ver}
          <span style={{ fontWeight: 400, color: 'var(--text2)' }}> {t(`（${shortDay(got, 'zh')}收到）`, ` (received ${shortDay(got, 'en')})`)}</span>
        </b>
        {!pend && (
          <>
            <span style={lab}>{t('收到日期', 'Received on')}</span>
            <input type="date" className="in sm" style={{ width: 140 }} value={date} max={localDay()} onChange={(e) => setDate(e.target.value || localDay())} data-testid="mat-date" />
            <input className="in sm" style={{ width: 220 }} value={file} onChange={(e) => setFile(e.target.value)} placeholder={t('文件名（选填）', 'File name (optional)')} data-testid="mat-file" maxLength={200} />
          </>
        )}
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        {pkgIdxs.length > 1 && (
          <>
            <span style={lab}>{t('业务', 'Service')}</span>
            <select className="in sm" value={pi} onChange={(e) => { setPi(Number(e.target.value)); setStage(''); }} data-testid="mat-pkg">
              {pkgIdxs.map((i) => <option key={i} value={i}>{svcName(p.packages[i].svc, lang)}{pkgSuffix(p, i) ? ' ' + pkgSuffix(p, i) : ''}</option>)}
            </select>
          </>
        )}
        <span style={lab}>{t('影响阶段', 'Stage affected')}</span>
        <select className="in sm" style={{ maxWidth: 300 }} value={sid} onChange={(e) => setStage(e.target.value)} data-testid="mat-stage">
          {stages.map((s, i) => (
            <option key={s.id} value={s.id} disabled={how === 'adjust' && s.done}>
              {String(i + 1).padStart(2, '0')} {shortStage(lang === 'zh' ? s.zh : s.en)}{s.done ? t('（已完成，不顺延）', ' (done — not moved)') : ''}
            </option>
          ))}
        </select>
        <span style={lab}>{t('需要多做', 'Extra work')}</span>
        <input type="number" className="in sm" min={0} max={60} style={{ width: 64 }} value={days} data-testid="mat-days"
          onChange={(e) => setDays(Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))))} />
        <span style={lab}>{t('天', 'days')}</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
        {MAT_HOWS.map((h) => (
          <button key={h.key} className={`chip ${how === h.key ? 'active' : ''}`} style={how === h.key ? on : undefined} onClick={() => setHow(h.key)} data-testid={`mat-how-${h.key}`}>
            {t(h.zh, h.en)}
          </button>
        ))}
      </div>
      {how === 'adjust' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8, alignItems: 'center' }}>
          <button className={`chip ${cascade ? 'active' : ''}`} style={cascade ? on : undefined} onClick={() => setCascade(true)} data-testid="mat-cascade-1">{t('后面的阶段一起顺延', 'Shift the later stages too')}</button>
          <button className={`chip ${!cascade ? 'active' : ''}`} style={!cascade ? on : undefined} onClick={() => setCascade(false)} data-testid="mat-cascade-0">{t('只延长这一段（和下一阶段多重合）', 'Extend this stage only (more overlap with the next)')}</button>
          {!cascade && maxAlone !== null && <span style={lab}>{t(`最多 ${maxAlone} 天`, `up to ${maxAlone} d`)}</span>}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
        <b style={{ fontSize: 12.5 }}>{t('邮件 DC · 设计变更', 'Email DC · design change')}</b>
        <span style={{ ...lab, flex: 1 }}>{t('自动带出资料名、版本号、受影响阶段、日期；文字在知识库「总览 / 通用 → F」里改。请复制后自己发。', 'Material, revision, stage and date are filled in; edit the wording under Knowledge base → Overview → F. Copy and send it yourself.')}</span>
        <button className="btn-line sm" data-testid="mat-mail-copy" onClick={async () => { try { await navigator.clipboard.writeText(mail); setToast(t('已复制', 'Copied')); } catch { setToast(t('复制不了，请手动选中复制', 'Could not copy — select the text manually')); } }}>{t('复制', 'Copy')}</button>
      </div>
      <pre data-testid="mat-mail" data-key={mailKey} style={{ margin: 0, fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: '#fff', border: '1px solid var(--row-line)', borderRadius: 8, padding: '10px 12px' }}>{mail || t('加载中…', 'Loading…')}</pre>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, flexWrap: 'wrap' }}>
        <button className="btn-navy sm" data-testid="mat-confirm" disabled={busy || !!problem || !st} onClick={confirm}>{t('确认 · 邮件已发', 'Confirm · email sent')}</button>
        {!pend && <button className="btn-line sm" data-testid="mat-later" disabled={busy} onClick={later} title={t('只记下收到了这一版，处理方式稍后再选（当天没选会出现在总览）', 'Only record the revision now and choose the handling later (it shows on the overview if not chosen the same day)')}>{t('先记下，稍后处理', 'Record now, handle later')}</button>}
        <button className="btn-line sm" data-testid="mat-cancel" onClick={onClose}>{t('取消', 'Cancel')}</button>
        <span style={{ fontSize: 12, color: problem ? 'var(--danger)' : 'var(--text2)' }} data-testid="mat-preview">
          {problem ? problem
            : how === 'adjust'
              ? (!sched ? '' : delta > 0
                ? <>{t('交付日期', 'Delivery')} {shortDay(cur, lang)} → <b style={{ color: '#b85c1e' }}>{shortDay(to, lang)}</b>{t(`（顺延 ${delta} 天）`, ` (${delta} d later)`)}</>
                : t('交付日期不变，只是阶段多重合几天', 'Delivery date unchanged — the stages just overlap more'))
              : how === 'keep' ? t('交付日期不变；等客户今天回复优先项，没回复的话明天系统再提醒', 'Delivery unchanged; the client should reply today with priorities — you will be reminded tomorrow if not')
                : t('交付日期不变；给 Sales 一条待办「48 小时内出 revised quotation」', 'Delivery unchanged; Sales gets a task “revised quotation within 48 hours”')}
        </span>
      </div>
    </div>
  );
}
