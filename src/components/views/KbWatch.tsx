'use client';

/* ===== REQ-072 · 知识库:流程和「重点注意」分开 =====
   · WatchPanel   某个业务的「重点注意」:红色的一条一条(一条 = 一篇文档,标题就是那句话),可以挂项目例子;
                  下面带上「所有业务通用 · 重点注意」(总览 / 通用 × W)。
   · AgendaPanel  3 份会议议程:从 REQ-064「规则设置 · 交接会议」的模板现读,不在知识库里另外维护。
   · MailPanel    E1 加的一段、B、DC × 4:平台带出邮件用的文字。PD / BD 点「放进知识库去改」生成一篇文档,之后改那一篇。
   · TplInfo      打开一篇邮件模板文档时:说明它是哪一封、能用哪些占位、用示例值填出来是什么样。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { WATCH_SEC, bizDef, type KbBiz } from '@/lib/bizMap';
import { DEFAULT_WATCH } from '@/lib/watchDefaults';
import { MAIL_TPLS, mailTpl, renderMail, sampleVars, unknownVars, type MailTplState } from '@/lib/mailTpl';
import { excerpt, type KbDoc } from '@/lib/kb';
import { canEditKb } from '@/lib/permissions';
import type { MeetingTpl } from '@/lib/meetings';
import { CardsLink } from '../Card082';

const RED = '#b91c1c';
const byCreated = (a: KbDoc, b: KbDoc) => a.createdAt - b.createdAt || a.id.localeCompare(b.id);
export const watchDocs = (docs: KbDoc[], biz: string) => docs.filter((d) => d.biz === biz && d.sec === WATCH_SEC).sort(byCreated);

function WatchList({ list, onOpen, startAt = 1 }: { list: KbDoc[]; onOpen: (id: string) => void; startAt?: number }) {
  const { lang, t } = useLang();
  return (
    <>
      {list.map((d, i) => (
        <button key={d.id} onClick={() => onOpen(d.id)} data-testid="kb-watch-item" data-id={d.id}
          style={{ display: 'flex', gap: 12, alignItems: 'flex-start', width: '100%', textAlign: 'left', padding: '11px 18px', borderTop: '1px solid var(--row-line)', background: 'none' }}>
          <span style={{ width: 24, height: 24, borderRadius: 999, background: '#fde4e4', color: RED, fontSize: 12, fontWeight: 800, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>{i + startAt}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--navy900)' }} data-testid="kb-watch-title">{lang === 'en' && d.titleEn ? d.titleEn : d.title}</div>
            {d.body.trim() && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 3 }}>{excerpt(d.body)}</div>}
            {d.anchors.example && (
              <div style={{ fontSize: 12, color: '#7a4a12', marginTop: 4 }} data-testid="kb-watch-example">
                <b>{t('例', 'Example')}</b>{d.anchors.example.project ? ` · ${d.anchors.example.project}` : ''}{d.anchors.example.note ? `：${d.anchors.example.note}` : ''}
              </div>
            )}
          </div>
          {d.attachments.length > 0 && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>📎 {d.attachments.length}</span>}
        </button>
      ))}
    </>
  );
}

export function WatchPanel({ docs, biz, onOpen, onChanged }: { docs: KbDoc[]; biz: KbBiz; onOpen: (id: string) => void; onChanged: () => Promise<void> }) {
  const { me, setToast } = useStore();
  const { lang, t } = useLang();
  const b = bizDef(biz)!;
  const mine = useMemo(() => watchDocs(docs, biz), [docs, biz]);
  const common = useMemo(() => (biz === 'overview' ? [] : watchDocs(docs, 'overview')), [docs, biz]);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [proj, setProj] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const full = me.role === 'director' || me.role === 'bd';
  const defaults = DEFAULT_WATCH[biz] || [];
  const name = biz === 'overview' ? t('所有业务通用', 'All services') : (lang === 'zh' ? b.zh : b.en);

  async function add() {
    if (!text.trim()) return;
    setBusy(true);
    const r = await fetch('/api/kb', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: text.trim(), category: 'process', tags: ['重点注意'], body: '', biz, sec: WATCH_SEC, anchors: { example: { project: proj, note } } }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${j.error || t('没加上', 'Could not add')}`); return; }
    setText(''); setProj(''); setNote(''); setAdding(false);
    await onChanged();
    setToast(t('已加一条重点注意', 'Watch-out added'));
  }
  async function loadDefaults() {
    setBusy(true);
    const r = await fetch('/api/kb/watch-defaults', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ biz }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${j.error || t('载入失败', 'Could not load')}`); return; }
    await onChanged();
    setToast(t(`已载入 ${j.created} 条，可以随便改 / 删`, `${j.created} items loaded — edit or delete them freely`));
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="kb-watch">
      <div className="panel clip" style={{ borderColor: '#f0c9c4' }}>
        <div className="panel-head" style={{ background: '#fff6f4', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span className="panel-title" style={{ color: RED }}>★ {name} · {t('重点注意', 'Watch-outs')}
            <span className="badge" data-testid="kb-watch-count" style={{ background: RED, color: '#fff', marginLeft: 8 }}>{mine.length}</span>
          </span>
          <span style={{ fontSize: 12, color: 'var(--text2)', flex: 1, minWidth: 220 }}>
            {t('出过问题、最容易错的地方。M2 / M3 会议上逐条过；新人小测验从这里出题。流程里不写注意事项，都放这里。',
               'Where things have gone wrong and are easiest to get wrong. Go through them in the M2 / M3 meetings; trainee quizzes draw on them. The flow pages carry no watch-outs — they all live here.')}
          </span>
          {canEditKb(me) && <button className="btn-navy sm" data-testid="kb-watch-add" onClick={() => setAdding(!adding)}>＋ {t('加一条', 'Add one')}</button>}
        </div>
        {adding && (
          <div style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--hover-bg)' }}>
            <input className="in sm" autoFocus value={text} data-testid="kb-watch-text" placeholder={t('一句话写清楚要注意什么（之后可以打开补充说明、加附件）', 'One sentence on what to watch out for (open it later to add detail or attachments)')} onChange={(e) => setText(e.target.value)} />
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <input className="in sm" style={{ width: 220 }} value={proj} data-testid="kb-watch-proj" placeholder={t('项目例子：哪个项目（可不填）', 'Example: which project (optional)')} onChange={(e) => setProj(e.target.value)} />
              <input className="in sm" style={{ flex: 1, minWidth: 240 }} value={note} data-testid="kb-watch-note" placeholder={t('出了什么事（可不填）', 'What happened (optional)')} onChange={(e) => setNote(e.target.value)} />
              <button className="btn-navy sm" disabled={busy || !text.trim()} data-testid="kb-watch-save" onClick={add}>{t('加上', 'Add')}</button>
              <button className="btn-line sm" onClick={() => setAdding(false)}>{t('取消', 'Cancel')}</button>
            </div>
          </div>
        )}
        {/* REQ-082:情境卡不放进知识库的文档列表,在「所有业务通用 · 重点注意」里给一个入口 */}
        {biz === 'overview' && <CardsLink />}
        <WatchList list={mine} onOpen={onOpen} />
        {mine.length === 0 && (
          <div style={{ padding: '22px 18px', borderTop: '1px solid var(--row-line)', fontSize: 13, color: 'var(--text2)', display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }} data-testid="kb-watch-empty">
            <span>{t('这个业务还没有「重点注意」。', 'No watch-outs for this service yet.')}</span>
            {full && defaults.length > 0 && (
              <button className="btn-line sm" disabled={busy} data-testid="kb-watch-defaults" onClick={loadDefaults}>
                {t(`载入默认内容（${defaults.length} 条，之后可改可删）`, `Load the default items (${defaults.length}; edit or delete them later)`)}
              </button>
            )}
          </div>
        )}
      </div>
      {biz !== 'overview' && (
        <div className="panel clip" data-testid="kb-watch-common">
          <div className="panel-head" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span className="panel-title" style={{ color: RED }}>★ {t('所有业务通用 · 重点注意', 'All services · watch-outs')}
              <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)', marginLeft: 8 }}>{common.length}</span>
            </span>
            <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('在「总览 / 通用 · 重点注意」里维护', 'Maintained under Overview · Watch-outs')}</span>
          </div>
          <CardsLink />
          <WatchList list={common} onOpen={onOpen} />
          {common.length === 0 && <div style={{ padding: '16px 18px', borderTop: '1px solid var(--row-line)', fontSize: 12.5, color: 'var(--text2)' }}>{t('还没有。切到「总览 / 通用」的「重点注意」去加。', 'None yet. Add them under Overview · Watch-outs.')}</div>}
        </div>
      )}
    </div>
  );
}

/* ---------- 3 份会议议程(从 REQ-064 的会议模板同步) ---------- */
export function AgendaPanel({ biz }: { biz: KbBiz }) {
  const { me, meetingRules, setView } = useStore();
  const { lang, t } = useLang();
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  /* 总览:M1、M2 各业务一样,拿效果图那一套做代表;M3 各业务不同,列出名称和时间 */
  const set: MeetingTpl[] = meetingRules.sets[biz === 'overview' ? 'persp' : biz] || [];
  const shown = biz === 'overview' ? set.filter((x) => x.key !== 'M3') : set;
  const full = me.role === 'director' || me.role === 'bd';
  return (
    <div className="panel clip" data-testid="kb-agenda">
      <div className="panel-head" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title">{t('会议议程', 'Meeting agendas')}</span>
        <span style={{ fontSize: 12, color: 'var(--text2)', flex: 1 }}>
          {t('从「规则设置 · 交接会议」的模板自动同步，这里不单独维护。', 'Synced from the templates under Rules · Handover meetings; not maintained here.')}
        </span>
        {full && <button className="btn-line sm" data-testid="kb-agenda-rules" onClick={() => setView({ name: 'rules', sub: 'meet' })}>{t('去改模板', 'Edit templates')} →</button>}
      </div>
      {shown.map((m) => (
        <div key={m.key} style={{ padding: '11px 18px', borderTop: '1px solid var(--row-line)' }} data-testid="kb-agenda-meeting" data-key={m.key}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {/^M[123]$/.test(m.key) && <span className="badge" style={{ background: 'var(--navy900)', color: '#fff' }}>{m.key}</span>}
            <b style={{ fontSize: 13.5 }}>{L(m.zh, m.en)}</b>
            <span style={{ fontSize: 12, color: 'var(--text2)' }}>{L(m.whenZh, m.whenEn)} · {L(m.whoZh, m.whoEn)}</span>
          </div>
          <ol style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 12.5, lineHeight: 1.75 }}>
            {m.agenda.map((a) => <li key={a.id} data-testid="kb-agenda-item">{L(a.zh, a.en)}</li>)}
          </ol>
          {(m.outZh || m.outEn) && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }}>{t('会后', 'Afterwards')}：{L(m.outZh, m.outEn)}</div>}
        </div>
      ))}
      {biz === 'overview' && (
        <div style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', fontSize: 12.5, color: 'var(--text2)' }} data-testid="kb-agenda-m3-note">
          <b style={{ color: 'var(--text)' }}>M3</b> {t('各业务不同，切到那个业务的「B 交接 + 制作流程」看：', 'differs per service — open that service’s section B to see it: ')}
          {Object.entries(meetingRules.sets).map(([k, list]) => { const m3 = list.find((x) => x.key === 'M3'); const bd = bizDef(k); return m3 && bd ? `${L(bd.zh, bd.en)} = ${L(m3.zh, m3.en)}` : ''; }).filter(Boolean).join(lang === 'zh' ? '；' : '; ')}
        </div>
      )}
    </div>
  );
}

/* ---------- 邮件模板:E1 加的一段、B、DC × 4 ---------- */
export function useMailStates(): [MailTplState[] | null, () => Promise<void>] {
  const [st, setSt] = useState<MailTplState[] | null>(null);
  const load = React.useCallback(async () => {
    const r = await fetch('/api/mail-templates');
    if (r.ok) setSt((await r.json()).templates as MailTplState[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  return [st, load];
}
const pre: React.CSSProperties = { margin: 0, fontSize: 12.5, lineHeight: 1.7, whiteSpace: 'pre-wrap', fontFamily: 'inherit', background: 'var(--hover-bg)', border: '1px solid var(--row-line)', borderRadius: 8, padding: '10px 12px' };

export function MailPanel({ onOpen, onChanged }: { onOpen: (id: string) => void; onChanged: () => Promise<void> }) {
  const { me, setToast } = useStore();
  const { lang, t } = useLang();
  const [states, reload] = useMailStates();
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = me.role === 'director' || me.role === 'bd';
  async function toKb(key: string) {
    setBusy(true);
    const r = await fetch('/api/mail-templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${j.error || t('失败', 'Failed')}`); return; }
    await reload(); await onChanged();
    onOpen(j.doc.id);
  }
  return (
    <div className="panel clip" data-testid="kb-mail">
      <div className="panel-head" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title">{t('平台带出的邮件', 'Emails the platform generates')}</span>
        <span style={{ fontSize: 12, color: 'var(--text2)', flex: 1 }}>
          {t('文字以知识库为准：放进知识库的那一篇怎么写，平台就怎么带出；没放进知识库的用平台默认文字。', 'The knowledge base wins: once a template is in the knowledge base the platform uses that text; otherwise it uses the built-in wording.')}
        </span>
      </div>
      {MAIL_TPLS.map((m) => {
        const s = states?.find((x) => x.key === m.key);
        const open = openKey === m.key;
        const body = s?.body || m.body;
        return (
          <div key={m.key} style={{ borderTop: '1px solid var(--row-line)' }} data-testid="kb-mail-row" data-key={m.key} data-in-kb={s?.docId ? '1' : '0'}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 18px', flexWrap: 'wrap' }}>
              <span className="badge" style={{ background: 'var(--navy900)', color: '#fff' }}>{m.code}</span>
              <div style={{ flex: 1, minWidth: 220 }}>
                <b style={{ fontSize: 13.5 }}>{lang === 'zh' ? m.zh : m.en}</b>
                <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{lang === 'zh' ? m.whenZh : m.whenEn} · {lang === 'zh' ? m.usedZh : m.usedEn}</div>
              </div>
              {s?.docId
                ? <span className="badge" data-testid="kb-mail-src" style={{ background: '#e6f2ec', color: '#0f6a48' }}>{t('用知识库里的', 'From the knowledge base')}{s.updatedBy ? ` · ${s.updatedBy}` : ''}</span>
                : <span className="badge" data-testid="kb-mail-src" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }}>{t('平台默认文字', 'Built-in wording')}</span>}
              <button className="btn-line sm" data-testid="kb-mail-toggle" onClick={() => setOpenKey(open ? null : m.key)}>{open ? t('收起', 'Hide') : t('看文字', 'Show text')}</button>
              {s?.docId && <button className="btn-line sm" data-testid="kb-mail-open" onClick={() => onOpen(s.docId!)}>{t('打开这一篇', 'Open the document')} →</button>}
              {!s?.docId && full && <button className="btn-navy sm" disabled={busy || !states} data-testid="kb-mail-tokb" onClick={() => toKb(m.key)}>{t('放进知识库去改', 'Put into the knowledge base to edit')}</button>}
            </div>
            {open && <div style={{ padding: '0 18px 12px' }}><pre style={pre} data-testid="kb-mail-body">{body}</pre></div>}
          </div>
        );
      })}
    </div>
  );
}

/* 打开一篇邮件模板文档:说明 + 占位 + 用示例值填出来的样子(正文按原样显示,不走 Markdown) */
export function TplInfo({ d }: { d: KbDoc }) {
  const { lang, t } = useLang();
  const m = mailTpl(d.anchors.tpl);
  if (!m) return null;
  const bad = unknownVars(m, d.body);
  return (
    <div data-testid="kb-tpl-info" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="panel" style={{ padding: '10px 14px', background: '#eef4fb', borderColor: '#cfdff1', fontSize: 12.5, lineHeight: 1.7 }}>
        <b>{t(`这一篇是邮件「${m.code} ${m.zh}」的正文。`, `This document is the body of email “${m.code} ${m.en}”.`)}</b>{' '}
        {t('平台带出这封邮件时用这里的文字 —— 改了保存，平台马上跟着变。', 'The platform uses this text when it generates the email — save a change and the platform follows at once.')}
        <br />{lang === 'zh' ? m.whenZh : m.whenEn} · {lang === 'zh' ? m.usedZh : m.usedEn}
        {m.vars.length > 0 && (
          <div style={{ marginTop: 6 }} data-testid="kb-tpl-vars">
            {t('可以用的占位（平台会换成实际的值）：', 'Placeholders you can use (the platform fills in the real values): ')}
            {m.vars.map((v) => <span key={v.name} style={{ marginRight: 12, whiteSpace: 'nowrap' }}><code>{`{{${v.name}}}`}</code> {lang === 'zh' ? v.zh : v.en}</span>)}
            <div style={{ color: 'var(--text2)' }}>{t('{{#名字}}…{{/名字}} 包起来的一段，只在这个值不为空时出现。', 'Text wrapped in {{#name}}…{{/name}} only appears when that value is not empty.')}</div>
          </div>
        )}
        {bad.length > 0 && (
          <div style={{ marginTop: 6, color: RED, fontWeight: 600 }} data-testid="kb-tpl-bad">
            {t(`正文里有这封邮件没有的占位，发出去会原样显示：${bad.map((x) => `{{${x}}}`).join('、')}`, `The body uses placeholders this email does not have — they will show as typed: ${bad.map((x) => `{{${x}}}`).join(', ')}`)}
          </div>
        )}
      </div>
      <div>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t('正文', 'Body')}</div>
        <pre style={pre} data-testid="kb-tpl-body">{d.body}</pre>
      </div>
      {m.vars.length > 0 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>{t('用示例值填出来的样子', 'Filled in with sample values')}</div>
          <pre style={{ ...pre, background: '#fff' }} data-testid="kb-tpl-sample">{renderMail(d.body, sampleVars(m))}</pre>
        </div>
      )}
    </div>
  );
}
