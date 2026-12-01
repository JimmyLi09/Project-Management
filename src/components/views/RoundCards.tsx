'use client';

/* ===== REQ-065 · 修改记录:一轮记一条(含各方意见)=====
   一张卡片 = 一轮修改:小样版本和发出日期、各方意见(按来源分段、可传附件)、意见截止时间、原因、重点标注、共约几条。
   状态:收集各方意见 → 已发客户确认 → 客户已确认 · 制作中 → 已出图(出图时填内部查出几处错误)。
   发客户确认之后不能再加意见,再来的记到下一轮。轮次和收费沿用 REQ-063(第 1、2 轮免费,第 3 轮 E5,第 4 轮起收费)。
   谁能做什么按 lib/permissions.ts(canRecordRev 等)显示按钮,后端同样拦。 */
import React, { useEffect, useRef, useState } from 'react';
import { useStore, useWho } from '../store';
import { useLang } from '@/lib/i18n';
import { canEditRev, canQuoteRev, canRecordRev, canWaiveRev } from '@/lib/permissions';
import { FEE_TEXT, quoteOverdue, roundMap, type RevCause, type RevRules, type Revision } from '@/lib/revisions';
import {
  CAUSES, STATUS, canStartRound, commentParts, dueText, feeTag, lateOpen, mailBVars, missingSources, nextRoundNo, partsOf, pastDue, roundsOf, sourcesOf,
  srcName, statusIdx, summary,
} from '@/lib/revRounds';
import { mailBody, renderMail, type MailTplState } from '@/lib/mailTpl';
import { fmtSize } from '@/lib/kbPreview';
import { localDay } from '@/lib/localDate';
import type { Project, ServicePackage } from '@/lib/types';
import type { KbDoc } from '@/lib/kb';
import { FEE_STYLE } from './RevisionsTab';
import MailTick from './MailTick070';

const RED = '#b91c1c';
const addDays = (day: string, n: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return localDay(d); };
const TONE: Record<string, { bg: string; color: string }> = {
  free: { bg: '#e6f2ec', color: '#0f6a48' }, e5: { bg: '#fbf0dc', color: '#a8690b' }, charge: { bg: '#fde4e4', color: RED }, none: { bg: 'var(--hover-bg)', color: 'var(--text2)' },
};
const th: React.CSSProperties = { textAlign: 'left', padding: '7px 12px', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 12.5, borderTop: '1px solid var(--row-line)', verticalAlign: 'top' };

/* 平台带出邮件用的文字(知识库里的那一篇,没有就是默认文字) */
let mailCache: Promise<MailTplState[]> | null = null;
function useMailStates(): MailTplState[] | null {
  const [st, setSt] = useState<MailTplState[] | null>(null);
  useEffect(() => {
    mailCache ||= fetch('/api/mail-templates').then((r) => (r.ok ? r.json() : { templates: [] })).then((j) => (j.templates || []) as MailTplState[]).catch(() => []);
    let alive = true;
    mailCache.then((x) => { if (alive) setSt(x); });
    return () => { alive = false; };
  }, []);
  return st;
}

export default function RoundsSection({ p, pk, pi, rules, e5 }: { p: Project; pk: ServicePackage; pi: number; rules: RevRules; e5: KbDoc | null }) {
  const { me, dispatch, setToast, roundRules } = useStore();
  const { lang, t } = useLang();
  const rounds = roundsOf(pk);
  const rm = roundMap(pk);
  const canAdd = canRecordRev(me, p);
  const next = nextRoundNo(pk);
  const sm = summary(pk);
  const [starting, setStarting] = useState(false);
  const [form, setForm] = useState({ sample: '', date: localDay(), dueDate: addDays(localDay(), 4), dueTime: roundRules.dueTime });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const latest = rounds[rounds.length - 1];
  const cur = open ?? (latest && latest.status !== 'delivered' ? latest.id : '');
  const versionNo = rounds.length + 1 + sm.legacy;   // 小样版本的默认叫法:第几版(老记录也算发过的版本)

  async function start() {
    setBusy(true);
    const dueTime = roundRules.dueTimes.includes(form.dueTime) ? form.dueTime : roundRules.dueTime;
    const ok = await dispatch(p.id, { type: 'roundStart', pkg: pi, sample: form.sample.trim() || t(`第 ${versionNo} 版小样`, `Sample v${versionNo}`), date: form.date, dueDate: form.dueDate, dueTime }, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (!ok) return;
    setStarting(false); setOpen(null);
    setForm({ sample: '', date: localDay(), dueDate: addDays(localDay(), 4), dueTime: roundRules.dueTime });
    setToast(next >= rules.chargeFrom
      ? t(`第 ${next} 轮起收费：已给 Sales 一条待办「${rules.quoteHours} 小时内出 revised quotation」`, `Round ${next} is chargeable: Sales now has a to-do to send a revised quotation within ${rules.quoteHours} h`)
      : next === rules.e5Round ? t(`第 ${next} 轮：请发 E5「第 ${next} 轮提醒」邮件`, `Round ${next}: please send the E5 “round ${next} reminder” email`)
        : t(`已开始第 ${next} 轮`, `Round ${next} started`));
  }

  return (
    <div data-testid={`rounds-${pi}`}>
      {/* 小结:共几轮、各原因几轮、重点标注、内部查出错误 */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', padding: '10px 18px', borderBottom: '1px solid var(--row-line)' }} data-testid="round-summary">
        {CAUSES.map((c) => (
          <span key={c.key} className="badge" data-testid={`round-sum-${c.key}`} style={{ background: c.bg, color: c.fg }}>{lang === 'zh' ? c.zh : c.en} {sm.byCause[c.key]}</span>
        ))}
        <span className="badge" data-testid="round-sum-key" style={{ background: sm.key ? RED : 'var(--hover-bg)', color: sm.key ? '#fff' : 'var(--text2)' }}>★ {t('重点标注', 'Major changes')} {sm.key}</span>
        <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="round-sum-errors">{t(`内部查出错误 ${sm.errors} 处`, `${sm.errors} error(s) found internally`)}</span>
        <div style={{ flex: 1 }} />
        {canAdd && !starting && canStartRound(pk) && (
          <button className="btn-navy sm" data-testid={`round-start-${pi}`}
            onClick={() => { setForm({ sample: '', date: localDay(), dueDate: addDays(localDay(), 4), dueTime: roundRules.dueTime }); setStarting(true); }}>
            {t(`发出新一版小样 · 开始第 ${next} 轮`, `New sample sent · start round ${next}`)}
          </button>
        )}
        {canAdd && !canStartRound(pk) && <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="round-start-wait">{t('这一轮出图后才能开始下一轮', 'Deliver this round before starting the next')}</span>}
      </div>

      {starting && (
        <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--row-line)', background: 'var(--hover-bg)', display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }} data-testid="round-form">
          <label style={lab}>{t('小样版本', 'Sample version')}
            <input className="in sm" style={{ width: 170 }} value={form.sample} data-testid="round-sample" placeholder={t(`第 ${versionNo} 版小样`, `Sample v${versionNo}`)} onChange={(e) => setForm({ ...form, sample: e.target.value })} />
          </label>
          <label style={lab}>{t('发出日期', 'Sent on')}
            <input className="in sm" type="date" style={{ width: 150 }} value={form.date} data-testid="round-date" onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </label>
          <label style={lab}>{t('意见截止日期', 'Comments due')}
            <input className="in sm" type="date" style={{ width: 150 }} value={form.dueDate} data-testid="round-due-date" onChange={(e) => setForm({ ...form, dueDate: e.target.value })} />
          </label>
          <label style={lab}>{t('截止时间', 'Cut-off time')}
            <select className="in sm" style={{ width: 'auto' }} value={roundRules.dueTimes.includes(form.dueTime) ? form.dueTime : roundRules.dueTime} data-testid="round-due-time" onChange={(e) => setForm({ ...form, dueTime: e.target.value })}>
              {roundRules.dueTimes.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          <button className="btn-navy sm" data-testid="round-start-ok" disabled={busy || !form.date || !form.dueDate} onClick={start}>{t(`开始第 ${next} 轮`, `Start round ${next}`)}</button>
          <button className="btn-line sm" onClick={() => setStarting(false)}>{t('取消', 'Cancel')}</button>
          <span style={{ fontSize: 11.5, color: next >= rules.chargeFrom ? RED : next === rules.e5Round ? '#a8690b' : 'var(--text2)', width: '100%' }} data-testid="round-form-hint">
            {next >= rules.chargeFrom
              ? t(`第 ${next} 轮起收费：开始后自动给 Sales 一条待办「${rules.quoteHours} 小时内出 revised quotation」。`, `Round ${next} is chargeable: starting it gives Sales a to-do to send a revised quotation within ${rules.quoteHours} h.`)
              : next === rules.e5Round ? t(`第 ${next} 轮：开始后请发 E5「第 ${next} 轮提醒」邮件。`, `Round ${next}: send the E5 “round ${next} reminder” email after starting.`)
                : t(`第 ${next} 轮：免费。截止前各方的意见都收进这一轮，截止后才来的进下一轮。`, `Round ${next}: free. Comments from every party before the cut-off go into this round; later ones go into the next.`)}
          </span>
        </div>
      )}

      {[...rounds].reverse().map((r) => (
        <RoundCard key={r.id} p={p} pk={pk} pi={pi} r={r} round={rm.get(r.id)} rules={rules} e5={e5} last={r === latest}
          open={cur === r.id} onToggle={() => setOpen(cur === r.id ? '' : r.id)} />
      ))}
    </div>
  );
}
const lab: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 3, fontSize: 11.5, color: 'var(--text2)' };

function RoundCard({ p, pk, pi, r, round, rules, e5, last, open, onToggle }: {
  p: Project; pk: ServicePackage; pi: number; r: Revision; round: number | undefined; rules: RevRules; e5: KbDoc | null; last: boolean; open: boolean; onToggle: () => void;
}) {
  const { me, dispatch, setToast, setView, refresh, roundRules } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const mails = useMailStates();
  const can = canRecordRev(me, p);
  const full = me.role === 'director' || me.role === 'bd';
  const st = STATUS[statusIdx(r.status)];
  const collecting = r.status === 'collecting';
  const editable = can && (r.status !== 'delivered' || full);
  const tag = feeTag(round, rules);
  const miss = missingSources(r);
  const srcs = sourcesOf(r);
  const [busy, setBusy] = useState(false);
  const [src, setSrc] = useState(srcs[0]?.id || '');
  const [text, setText] = useState('');
  const [date, setDate] = useState(localDay());
  const [other, setOther] = useState('');
  const [errors, setErrors] = useState('');
  const [mailOpen, setMailOpen] = useState(false);
  const [waive, setWaive] = useState(false);
  const [reason, setReason] = useState('');
  const [keyHand, setKeyHand] = useState(false);
  const [keyText, setKeyText] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileSrc, setFileSrc] = useState('');
  const now = Date.now();
  const due = pastDue(r, now);
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const no = round ? t(`第 ${round} 轮`, `Round ${round}`) : t('内部', 'Internal');

  const act = async (a: Parameters<typeof dispatch>[1], ok?: string) => {
    setBusy(true);
    const done = await dispatch(p.id, a, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (done && ok) setToast(ok);
    return done;
  };
  async function addComment() {
    let target = src;
    if (src === '__other') {
      if (!other.trim()) return;
      if (!(await act({ type: 'roundAddSource', pkg: pi, id: r.id, name: other.trim() }))) return;
      /* 新来源的 id 是服务器给的:保存意见时按名字找(dispatch 之后 store 里的项目已更新,下一次渲染才拿得到,所以这里只加来源,意见请再点一次) */
      setToast(t(`已加一个来源：${other.trim()}。在「来源」里选它，再记意见`, `Source added: ${other.trim()}. Pick it under Source, then record the comment`));
      setOther(''); setSrc(srcs[0]?.id || '');
      return;
    }
    if (!text.trim()) return;
    const a = collecting
      ? { type: 'roundComment' as const, pkg: pi, id: r.id, src: target, text, date }
      : { type: 'roundLate' as const, pkg: pi, id: r.id, src: target, text, date };
    if (await act(a, collecting ? t('已记入本轮', 'Added to this round') : t('已记到下一轮（下一轮开始时自动带过去）', 'Deferred to the next round (carried over when it starts)'))) setText('');
    target = '';
  }
  async function upload(f: File | undefined) {
    if (!f || !fileSrc) return;
    setBusy(true);
    const fd = new FormData();
    fd.append('file', f); fd.append('pkg', String(pi)); fd.append('rev', r.id); fd.append('src', fileSrc);
    const res = await fetch(`/api/projects/${p.id}/rev-files`, { method: 'POST', body: fd });
    const j = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) { setToast(`⚠ ${j.error || t('上传失败', 'Upload failed')}`); return; }
    await refresh();
    setToast(t('附件已加', 'Attachment added'));
  }
  async function removeFile(fid: string) {
    if (!confirm(t('删除这个附件？', 'Remove this attachment?'))) return;
    const res = await fetch(`/api/rev-files/${fid}`, { method: 'DELETE' });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { setToast(`⚠ ${j.error || t('删除失败', 'Delete failed')}`); return; }
    await refresh();
  }
  const mail = mails ? renderMail(mailBody(mails, 'B'), mailBVars(pk, r)) : '';
  const toggleCause = (k: RevCause) => {
    const cur = r.causes || [];
    const nextCauses = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
    if (!nextCauses.length) { setToast(t('原因至少选一个', 'Pick at least one cause')); return; }
    act({ type: 'roundEdit', pkg: pi, id: r.id, causes: nextCauses });
  };
  const keyIsListed = !r.key || roundRules.keyFlags.some((k) => k.zh === r.key || k.en === r.key);

  return (
    <div data-testid="round-card" data-round={round ?? ''} data-status={r.status} data-key={r.key ? '1' : '0'} data-fee={r.fee || ''}
      style={{ borderTop: '1px solid var(--row-line)', borderLeft: r.key ? `4px solid ${RED}` : '4px solid transparent', background: r.key ? '#fffafa' : undefined }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '10px 18px', cursor: 'pointer' }} onClick={onToggle} data-testid="round-head">
        <span className="badge" data-testid="round-no" style={{ background: 'var(--navy900)', color: '#fff' }}>{no}</span>
        <span className="badge" data-testid="round-fee-tag" data-tone={tag.tone} style={{ background: TONE[tag.tone].bg, color: TONE[tag.tone].color }}>{L(tag.zh, tag.en)}</span>
        {r.fee && r.fee !== 'free' && (
          <span className="badge" data-testid="round-fee" style={{ background: FEE_STYLE[r.fee].bg, color: FEE_STYLE[r.fee].color }}>{lang === 'zh' ? FEE_TEXT[r.fee][0] : FEE_TEXT[r.fee][1]}</span>
        )}
        <b style={{ fontSize: 13.5 }}>{r.sample}</b>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t(`${r.date.slice(5)} 发出`, `sent ${r.date.slice(5)}`)}</span>
        <span className="badge" data-testid="round-status" style={{ background: st.bg, color: st.fg }}>{L(st.zh, st.en)}</span>
        {r.key && <span className="badge" data-testid="round-key" style={{ background: RED, color: '#fff' }}>★ {r.key}</span>}
        <div style={{ flex: 1 }} />
        {r.status === 'delivered'
          ? <span style={{ fontSize: 12 }} data-testid="round-errors">{t('内部查出', 'Internal check:')} <b style={{ color: (r.errors || 0) > 2 ? RED : 'var(--text)' }}>{r.errors ?? 0}</b> {t('处错误', 'error(s)')}</span>
          : <span style={{ fontSize: 12, color: collecting && due ? RED : 'var(--text2)', fontWeight: collecting && due ? 700 : 400 }} data-testid="round-due" data-past={collecting && due ? '1' : '0'}>
              {t('意见截止', 'Comments due')} {dueText(r)}{collecting && due ? t(' · 已过', ' · passed') : ''}
            </span>}
        <span style={{ fontSize: 12, color: 'var(--info)' }}>{open ? t('收起', 'Collapse') : t('展开', 'Expand')}</span>
      </div>

      {open && (
        <div style={{ padding: '0 18px 14px' }}>
          {/* 第 3 轮:E5 提醒 */}
          {round === rules.e5Round && (
            <div data-testid="round-e5" style={{ fontSize: 12, color: '#a8690b', background: '#fdf6ea', border: '1px solid #f0d9a8', borderRadius: 8, padding: '8px 12px', marginBottom: 10 }}>
              ⚠ {t(`第 ${rules.e5Round} 轮：请发 E5「第 ${rules.e5Round} 轮提醒」邮件，告诉客户下一轮起收费`, `Round ${rules.e5Round}: send the E5 “round ${rules.e5Round} reminder” email — the next round is chargeable`)}{' '}
              {e5
                ? <button data-testid="round-e5-link" style={{ color: 'var(--info)', textDecoration: 'underline' }} onClick={() => setView({ name: 'knowledge', sub: `doc:${e5.id}` })}>{t('看模板', 'Open template')}</button>
                : <span style={{ color: 'var(--text2)' }}>{t('（知识库里还没有标题含「E5」的邮件模板）', '(no knowledge-base doc with “E5” in its title yet)')}</span>}
              {/* REQ-070:发完勾「已发」 */}
              <div style={{ marginTop: 6 }}>
                <MailTick mail="E5" tick={r.e5} can={can} onChange={(on) => act({ type: 'mailTick', mail: 'E5', pkg: pi, id: r.id, on }, on ? t('已记下 E5 已发', 'E5 marked as sent') : t('已取消', 'Unticked'))} />
              </div>
            </div>
          )}
          {/* 收费轮:报价状态(Sales、PD / BD) */}
          {r.fee && r.fee !== 'free' && (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12, marginBottom: 10 }} data-testid="round-fee-row">
              <span style={{ color: 'var(--text2)' }}>{t('收费', 'Charge')}：</span>
              <b>{lang === 'zh' ? FEE_TEXT[r.fee][0] : FEE_TEXT[r.fee][1]}</b>
              {quoteOverdue(r, rules, now) && <b data-testid="round-overdue" style={{ color: 'var(--danger)' }}>{t(`已超过 ${rules.quoteHours} 小时`, `Over ${rules.quoteHours} h`)}</b>}
              {r.fee === 'waived' && r.waiveReason && <span style={{ color: 'var(--text2)' }}>{t('原因', 'Reason')}：{r.waiveReason}</span>}
              {r.fee === 'due' && canQuoteRev(me, p) && <button className="btn-line sm" data-testid="round-quote" disabled={busy} onClick={() => act({ type: 'setRevFee', pkg: pi, id: r.id, fee: 'quoted' }, t('已标「已出报价」', 'Marked as quoted'))}>{t('已出报价', 'Quoted')}</button>}
              {r.fee === 'quoted' && canQuoteRev(me, p) && <button className="btn-line sm" data-testid="round-confirm-fee" disabled={busy} onClick={() => act({ type: 'setRevFee', pkg: pi, id: r.id, fee: 'confirmed' }, t('已标「客户已确认」', 'Marked as confirmed'))}>{t('客户已确认收费', 'Client confirmed the charge')}</button>}
              {r.fee !== 'waived' && canWaiveRev(me, p) && !waive && <button className="btn-line sm" data-testid="round-waive" onClick={() => { setWaive(true); setReason(''); }}>{t('免收', 'Waive')}</button>}
              {waive && (
                <>
                  <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={reason} data-testid="round-waive-reason" placeholder={t('免收原因（必填）', 'Reason for waiving (required)')} onChange={(e) => setReason(e.target.value)} />
                  <button className="btn-navy sm" data-testid="round-waive-ok" disabled={busy || !reason.trim()} onClick={async () => { if (await act({ type: 'setRevFee', pkg: pi, id: r.id, fee: 'waived', reason }, t('已批准免收', 'Charge waived'))) setWaive(false); }}>{t('确认免收', 'Waive')}</button>
                  <button className="btn-line sm" onClick={() => setWaive(false)}>{t('取消', 'Cancel')}</button>
                </>
              )}
            </div>
          )}

          {/* 各方意见 */}
          <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid var(--row-line)', borderRadius: 8 }} data-testid="round-parts">
            <thead>
              <tr>
                <th style={{ ...th, width: 120 }}>{t('来源', 'Source')}</th>
                <th style={th}>{t('这一轮的意见', 'Comments this round')}</th>
                <th style={{ ...th, width: 86 }}>{t('收到', 'Received')}</th>
                <th style={{ ...th, width: 250 }}>{t('附件（原件、标注图）', 'Attachments (originals, mark-ups)')}</th>
              </tr>
            </thead>
            <tbody>
              {srcs.filter((s) => partsOf(r).some((x) => x.src === s.id && (x.none || x.text.trim() || (x.files || []).length))).map((s) => {
                const part = partsOf(r).find((x) => x.src === s.id)!;
                return (
                  <tr key={s.id} data-testid="round-part" data-src={s.id}>
                    <td style={td}><b>{L(s.zh, s.en)}</b></td>
                    <td style={td}>
                      {part.none ? <span style={{ color: 'var(--text2)' }} data-testid="round-none">{t('本轮无意见', 'No comments this round')}
                        {collecting && can && <button style={{ marginLeft: 8, color: 'var(--info)', fontSize: 11.5 }} onClick={() => act({ type: 'roundNoComment', pkg: pi, id: r.id, src: s.id, on: false })}>{t('撤销', 'Undo')}</button>}</span>
                        : <span style={{ whiteSpace: 'pre-wrap' }} data-testid="round-part-text">{part.text}</span>}
                    </td>
                    <td style={td} className="tnum">{part.date ? part.date.slice(5) : '—'}</td>
                    <td style={td}>
                      {(part.files || []).map((f) => (
                        <div key={f.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }} data-testid="round-file">
                          <a href={`/api/rev-files/${f.id}`} style={{ color: 'var(--info)', textDecoration: 'underline', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${f.name} · ${who(f.by)}`}>📎 {f.name}</a>
                          <span style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>{fmtSize(f.size)}</span>
                          {can && (full || f.by === me.name) && <button style={{ color: 'var(--danger)' }} title={t('删除', 'Remove')} data-testid="round-file-del" onClick={() => removeFile(f.id)}>✕</button>}
                        </div>
                      ))}
                      {can && r.status !== 'delivered' && (
                        <button className="btn-line sm" style={{ marginTop: (part.files || []).length ? 4 : 0, height: 26, fontSize: 11.5 }} disabled={busy} data-testid="round-file-add"
                          onClick={() => { setFileSrc(s.id); fileRef.current?.click(); }}>＋ {t('附件', 'Attach')}</button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {!partsOf(r).some((x) => x.none || x.text.trim()) && (
                <tr><td style={{ ...td, color: 'var(--text2)' }} colSpan={4}>{t('这一轮还没有记意见。', 'No comments recorded for this round yet.')}</td></tr>
              )}
            </tbody>
          </table>
          <input ref={fileRef} type="file" hidden data-testid="round-file-input" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />

          {/* 还没给意见的来源 */}
          {collecting && miss.length > 0 && (
            <div data-testid="round-missing" style={{ marginTop: 8, fontSize: 12, color: '#7a4a12', background: '#fdf6ea', border: '1px solid #f0d9a8', borderRadius: 8, padding: '8px 12px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <span>{t('还没收到意见：', 'No comments yet from: ')}<b>{miss.map((s) => L(s.zh, s.en)).join(lang === 'zh' ? '、' : ', ')}</b>{t(' —— 截止前去追，或注明「本轮无意见」', ' — chase them before the cut-off, or mark “no comments this round”')}</span>
              {can && miss.map((s) => (
                <button key={s.id} className="btn-line sm" style={{ height: 26, fontSize: 11.5 }} disabled={busy} data-testid={`round-none-${s.id}`}
                  onClick={() => act({ type: 'roundNoComment', pkg: pi, id: r.id, src: s.id, on: true })}>{L(s.zh, s.en)}：{t('本轮无意见', 'none')}</button>
              ))}
            </div>
          )}

          {/* 记意见:收集中记进本轮;发客户确认之后只能记到下一轮 */}
          {can && r.status !== 'delivered' && (
            <div style={{ marginTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-start' }} data-testid="round-add">
              <select className="in sm" style={{ width: 'auto' }} value={src} data-testid="round-src" onChange={(e) => setSrc(e.target.value)}>
                {srcs.map((s) => <option key={s.id} value={s.id}>{L(s.zh, s.en)}</option>)}
                {collecting && <option value="__other">{t('＋ 其他来源…', '＋ Another source…')}</option>}
              </select>
              {src === '__other'
                ? <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={other} data-testid="round-other" placeholder={t('来源名称，如：灯光顾问', 'Source name, e.g. Lighting consultant')} onChange={(e) => setOther(e.target.value)} />
                : (
                  <>
                    <textarea className="in" style={{ flex: 1, minWidth: 260, minHeight: 40 }} value={text} data-testid="round-text"
                      placeholder={collecting ? t('这个来源这一轮的意见（多次给的接在同一段后面）', 'This source’s comments this round (later ones are appended)') : t('已发客户确认后又来的意见 —— 记到下一轮', 'A comment that arrived after confirmation was sent — goes into the next round')}
                      onChange={(e) => setText(e.target.value)} />
                    <input className="in sm" type="date" style={{ width: 146 }} value={date} data-testid="round-cdate" aria-label={t('收到日期', 'Received on')} onChange={(e) => setDate(e.target.value)} />
                  </>
                )}
              <button className={collecting ? 'btn-navy sm' : 'btn-line sm'} disabled={busy || (src === '__other' ? !other.trim() : !text.trim() || !date)} data-testid={collecting ? 'round-comment-add' : 'round-late-add'} onClick={addComment}>
                {src === '__other' ? t('加这个来源', 'Add source') : collecting ? t('记入本轮', 'Add to this round') : t('记到下一轮', 'Defer to next round')}
              </button>
              {!collecting && (
                <span style={{ fontSize: 11.5, color: RED, width: '100%' }} data-testid="round-late-hint">
                  {t('这一轮已发客户确认，不能再加意见；再来的意见记到下一轮（下一轮开始时自动带过去）。', 'This round has been sent for confirmation and takes no more comments; later ones are deferred to the next round (carried over when it starts).')}
                </span>
              )}
            </div>
          )}
          {lateOpen(r).length > 0 && (
            <div style={{ marginTop: 8, fontSize: 12, border: '1px dashed #f0c9c4', borderRadius: 8, padding: '8px 12px' }} data-testid="round-late-list">
              <b style={{ color: RED }}>{t(`已记到下一轮的意见（${lateOpen(r).length}）`, `Deferred to the next round (${lateOpen(r).length})`)}</b>
              {lateOpen(r).map((l) => <div key={l.id} style={{ marginTop: 3 }}>[{srcName(r, l.src, lang)}] {l.text} <span style={{ color: 'var(--text2)' }}>· {l.date.slice(5)} · {who(l.by)}</span></div>)}
            </div>
          )}

          {/* 原因 / 重点标注 / 共约几条 */}
          <div style={{ marginTop: 12, display: 'flex', gap: 14, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }} data-testid="round-causes">
              <span style={{ color: 'var(--text2)', fontSize: 12 }}>{t('原因', 'Cause')}</span>
              {CAUSES.map((c) => {
                const on = (r.causes || []).includes(c.key);
                return (
                  <button key={c.key} disabled={!editable || busy} data-testid={`round-cause-${c.key}`} data-on={on ? '1' : '0'} onClick={() => toggleCause(c.key)}
                    style={{ borderRadius: 999, padding: '3px 10px', fontSize: 12, fontWeight: 600, border: `1px solid ${on ? c.fg : 'var(--border)'}`, background: on ? c.bg : '#fff', color: on ? c.fg : 'var(--text2)', cursor: editable ? 'pointer' : 'default' }}>
                    {on ? '✓ ' : ''}{L(c.zh, c.en)}
                  </button>
                );
              })}
            </span>
            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <span style={{ color: 'var(--text2)', fontSize: 12 }}>{t('重点标注', 'Major change')}</span>
              {editable ? (
                keyHand ? (
                  <>
                    <input className="in sm" style={{ width: 200 }} autoFocus value={keyText} data-testid="round-key-text" placeholder={t('手写，如：屋顶花园取消', 'Type it, e.g. roof garden removed')} onChange={(e) => setKeyText(e.target.value)} />
                    <button className="btn-line sm" disabled={busy || !keyText.trim()} data-testid="round-key-ok" onClick={async () => { if (await act({ type: 'roundEdit', pkg: pi, id: r.id, key: keyText.trim() })) { setKeyHand(false); setKeyText(''); } }}>{t('标上', 'Flag')}</button>
                    <button className="btn-line sm" onClick={() => setKeyHand(false)}>{t('取消', 'Cancel')}</button>
                  </>
                ) : (
                  <select className="in sm" style={{ width: 'auto', maxWidth: 230 }} data-testid="round-key-select" disabled={busy} value={r.key || ''}
                    onChange={(e) => { if (e.target.value === '__hand') { setKeyHand(true); setKeyText(''); } else act({ type: 'roundEdit', pkg: pi, id: r.id, key: e.target.value }); }}>
                    <option value="">{t('— 无 —', '— none —')}</option>
                    {roundRules.keyFlags.map((k) => <option key={k.id} value={lang === 'zh' ? k.zh : k.en || k.zh}>{L(k.zh, k.en)}</option>)}
                    {!keyIsListed && <option value={r.key}>{r.key}</option>}
                    <option value="__hand">{t('手写…', 'Type one…')}</option>
                  </select>
                )
              ) : <b>{r.key || '—'}</b>}
            </span>
            <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              <span style={{ color: 'var(--text2)', fontSize: 12 }}>{t('共约', 'About')}</span>
              {editable
                ? <input className="in sm" type="number" min={0} max={9999} style={{ width: 70 }} data-testid="round-count" defaultValue={r.count ?? ''} key={`c${r.count ?? ''}`}
                    onBlur={(e) => { const v = e.target.value.trim(); if (v === String(r.count ?? '')) return; act({ type: 'roundEdit', pkg: pi, id: r.id, count: v === '' ? null : Number(v) }); }} />
                : <b>{r.count ?? '—'}</b>}
              <span style={{ color: 'var(--text2)', fontSize: 12 }}>{t('条', 'items')}</span>
            </span>
          </div>

          {/* 重点标注 + 客户设计变更:去清单与排期处理新版资料和交付日期(REQ-066) */}
          {r.key && (r.causes || []).includes('design') && r.status !== 'delivered' && (
            <div data-testid="round-design-hint" style={{ marginTop: 10, fontSize: 12, color: RED, background: '#fff6f4', border: '1px solid #f0c9c4', borderRadius: 8, padding: '8px 12px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {t(`这一轮有「${r.key}」+ 客户设计变更：到「信息清单 / 排期」处理新版资料和交付日期`, `This round has “${r.key}” plus a client design change: handle the new revision and the delivery date under Checklist / Schedule`)}
              <button className="btn-line sm" data-testid="round-design-go" onClick={() => setView({ name: 'project', pid: p.id, tab: 'checklist', pkg: pi })}>{t('去处理 →', 'Go →')}</button>
            </div>
          )}

          {/* 按状态的下一步 */}
          {can && (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="round-actions">
              {collecting && (
                <button className="btn-navy sm" data-testid="round-send" disabled={busy || !commentParts(r).length}
                  onClick={async () => { if (await act({ type: 'roundSend', pkg: pi, id: r.id }, t('已记为「已发客户确认」。邮件 B 在下面，请复制后自己发出', 'Marked as sent for confirmation. Email B is below — copy it and send it yourself'))) setMailOpen(true); }}>
                  {t('汇总各方意见 · 发客户确认', 'Consolidate · send to client for confirmation')}
                </button>
              )}
              {collecting && !commentParts(r).length && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('先记至少一方的意见', 'Record comments from at least one party first')}</span>}
              {(r.status === 'collecting' || r.status === 'sent') && commentParts(r).length > 0 && (
                <button className="btn-line sm" data-testid="round-mail-btn" onClick={() => setMailOpen(!mailOpen)}>{mailOpen ? t('收起邮件', 'Hide email') : t('看邮件 B', 'Show email B')}</button>
              )}
              {r.status === 'sent' && (
                <button className="btn-navy sm" data-testid="round-client-ok" disabled={busy} onClick={() => act({ type: 'roundClientOk', pkg: pi, id: r.id }, t('客户已确认，交给制作', 'Client confirmed — handed to production'))}>{t('客户已确认 · 交给制作', 'Client confirmed · hand to production')}</button>
              )}
              {r.status === 'confirmed' && (
                <>
                  <span style={{ fontSize: 12.5 }}>{t('发客户前检查：内部查出', 'Check before sending: internal check found')}</span>
                  <input className="in sm" type="number" min={0} max={999} style={{ width: 64 }} value={errors} data-testid="round-errors-input" onChange={(e) => setErrors(e.target.value)} />
                  <span style={{ fontSize: 12.5 }}>{t('处错误', 'error(s)')}</span>
                  <button className="btn-navy sm" data-testid="round-deliver" disabled={busy || errors.trim() === '' || !/^\d+$/.test(errors.trim())}
                    onClick={async () => { if (await act({ type: 'roundDeliver', pkg: pi, id: r.id, errors: Number(errors) }, t('已出图', 'Marked as delivered'))) setErrors(''); }}>{t('记录 · 已出图', 'Record · delivered')}</button>
                  {(errors.trim() === '' || !/^\d+$/.test(errors.trim())) && <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="round-deliver-why">{t('填了查出几处错误才能记（没有就填 0）', 'Enter how many errors were found to record it (0 if none)')}</span>}
                </>
              )}
              <div style={{ flex: 1 }} />
              {full && last && r.status !== 'collecting' && (
                <button className="btn-line sm" data-testid="round-back" disabled={busy} title={t('点错了的时候退回上一个状态（只有 PD / BD）', 'Step back one status if something was clicked by mistake (PD / BD only)')}
                  onClick={() => act({ type: 'roundBack', pkg: pi, id: r.id }, t('已撤回一步', 'Stepped back'))}>↶ {t('撤回一步', 'Step back')}</button>
              )}
              {last && canEditRev(me, p, r) && (
                <button className="btn-line sm danger" data-testid="round-del" disabled={busy}
                  onClick={() => { if (confirm(t(`删除${no}？这一轮记的各方意见都会删掉。`, `Delete ${no}? All comments recorded in it are removed.`))) act({ type: 'deleteRevision', pkg: pi, id: r.id }, t('已删除', 'Deleted')); }}>✕ {t('删这一轮', 'Delete round')}</button>
              )}
            </div>
          )}

          {/* 邮件 B:按来源列出各方意见 + 重点标注。PM 自己发,平台只记「已发」 */}
          {mailOpen && (
            <div style={{ marginTop: 10 }} data-testid="round-mail">
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
                <b style={{ fontSize: 12.5 }}>{t('邮件 B · 本轮修改确认', 'Email B · round comment confirmation')}</b>
                <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('自动带出各方意见；文字在知识库「总览 / 通用 → F」里改。请复制后自己发，平台只记「已发」。', 'Comments are filled in automatically; edit the wording under Knowledge base → Overview → F. Copy and send it yourself — the platform only records that it was sent.')}</span>
                <div style={{ flex: 1 }} />
                <button className="btn-line sm" data-testid="round-mail-copy" onClick={async () => { try { await navigator.clipboard.writeText(mail); setToast(t('已复制', 'Copied')); } catch { setToast(t('复制不了，请手动选中复制', 'Could not copy — select the text manually')); } }}>{t('复制', 'Copy')}</button>
              </div>
              <pre data-testid="round-mail-body" style={{ margin: 0, fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: 'var(--hover-bg)', border: '1px solid var(--row-line)', borderRadius: 8, padding: '10px 12px' }}>{mail || t('加载中…', 'Loading…')}</pre>
            </div>
          )}

          <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 10 }}>
            {t('记录人', 'Recorded by')} {who(r.by)} · {localDay(new Date(r.at))}
            {r.sentBy ? ` · ${t('发确认', 'sent')} ${who(r.sentBy)} ${localDay(new Date(r.sentAt || 0))}` : ''}
            {r.okBy ? ` · ${t('客户确认', 'confirmed')} ${who(r.okBy)} ${localDay(new Date(r.okAt || 0))}` : ''}
            {r.outBy ? ` · ${t('出图', 'delivered')} ${who(r.outBy)} ${localDay(new Date(r.outAt || 0))}` : ''}
          </div>
        </div>
      )}
    </div>
  );
}
