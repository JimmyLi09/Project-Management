'use client';

/* ===== REQ-087 · 只给某一个人加的额外培训内容(不影响过关、转正、级别、晋级、派项目限制) =====
   - ExtraBlock   「待我评估」选中一个人后的「额外培训内容」:PD / BD 和这个人的带教人加、改、删、签核、打分
   - MyExtras     「我的培训」里本人看到的(没有就不显示):读文档类自己勾「我读完了」,其他两类等带教人
   - ExtraTodos   「我的待办」:新加给我的,通知一次(点「知道了」或「去看」以后不再出现)
   权限后端同样判(server/extra087.ts),这里只决定显示哪些按钮。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { EXTRA_KINDS, EXTRA_KIND_HINT, EXTRA_KIND_NAME, EXTRA_TEXT_MAX, textLen, type ExtraItem, type ExtraKind } from '@/lib/extra087';
import { ScoreForm, fmtDay, td, th, trainAct, type Bundle } from './shared';
import { DocPeek } from './DocPeek';
import { useMine } from '../../mine096';

function KindBadge({ k }: { k: ExtraKind }) {
  const { lang } = useLang();
  const c = { doc: ['#e8eff9', '#2c5aa0'], task: ['#fbf0dc', '#a8690b'], present: ['#efe8f8', '#7A4FB5'] }[k];
  return <span className="badge" data-testid="extra-kind" data-kind={k} style={{ background: c[0], color: c[1] }}>{EXTRA_KIND_NAME[k][lang]}</span>;
}

function StateCell({ x }: { x: ExtraItem }) {
  const { t } = useLang();
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {x.status === 'done'
        ? <span className="badge" data-testid="extra-status" data-status="done" style={{ background: '#e6f2ec', color: '#0f6a48' }}>{t('已完成', 'Done')}</span>
        : <span className="badge" data-testid="extra-status" data-status="todo" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('未完成', 'Not done')}</span>}
      {x.overdueDays > 0 && <span className="badge" data-testid="extra-late" style={{ background: '#fdecea', color: '#98342b' }}>{t(`已超 ${x.overdueDays} 天`, `${x.overdueDays} days late`)}</span>}
    </div>
  );
}

/* 讲解每一次的打分(都留着) */
function Scores({ x, items }: { x: ExtraItem; items: { zh: string; en: string }[] }) {
  const { lang, t } = useLang();
  if (!x.scores.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }} data-testid="extra-scores">
      {x.scores.map((a, i) => (
        <div key={i} data-testid="extra-score-row" data-passed={a.passed ? '1' : '0'} style={{ fontSize: 11.5, color: 'var(--text2)', lineHeight: 1.5 }}>
          <b style={{ color: a.passed ? '#0f6a48' : '#98342b' }}>{t(`第 ${i + 1} 次`, `Attempt ${i + 1}`)} · {t('平均', 'Average')} {(Math.round(a.avg * 10) / 10).toFixed(1)} · {a.passed ? t('通过', 'Pass') : t('未通过', 'Not passed')}</b>
          {' · '}{a.by} · {fmtDay(a.at)}
          <div>{a.scores.map((s, k) => `${lang === 'zh' ? items[k]?.zh || `第 ${k + 1} 项` : items[k]?.en || items[k]?.zh || `Item ${k + 1}`} ${s.s}${s.c ? `(${s.c})` : ''}`).join(lang === 'zh' ? ';' : '; ')}</div>
          {a.comment && <div>{t('总评:', 'Overall: ')}{a.comment}</div>}
        </div>
      ))}
    </div>
  );
}

/* 加 / 改的弹窗 */
export function ExtraModal({ user, item, onClose, onData }: { user: string; item?: ExtraItem; onClose: () => void; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [text, setText] = useState(item?.text || '');
  const [kind, setKind] = useState<ExtraKind>(item?.kind || 'doc');
  const [docId, setDocId] = useState(item?.docId || '');
  const [due, setDue] = useState(item?.due || '');
  const [q, setQ] = useState('');
  const [docs, setDocs] = useState<{ id: string; title: string; titleEn?: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const locked = !!item && item.scores.length > 0;   // 打过分的讲解不能改类型
  useEffect(() => {
    fetch('/api/kb').then((r) => (r.ok ? r.json() : null)).then((j) => setDocs(((j?.docs || []) as { id: string; title: string; titleEn?: string }[]).map((d) => ({ id: d.id, title: d.title, titleEn: d.titleEn })))).catch(() => setDocs([]));
  }, []);
  const name = (d: { title: string; titleEn?: string }) => (lang === 'en' && d.titleEn ? d.titleEn : d.title);
  const shown = (docs || []).filter((d) => d.id === docId || !q.trim() || `${d.title} ${d.titleEn || ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  const n = textLen(text.trim());
  const f: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, marginTop: 12 };
  const lab: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text2)' };
  async function submit() {
    if (!text.trim()) { setToast(t('请写培训内容', 'Describe the training item')); return; }
    setBusy(true);
    const r = await trainAct({ op: item ? 'extraEdit' : 'extraAdd', id: item?.id, user, text: text.trim(), kind, docId: kind === 'doc' ? docId : '', due });
    setBusy(false);
    if (!r.ok) { setToast(r.error); return; }
    onData(r.data);
    setToast(item ? t('已保存', 'Saved') : t(`已给 ${user} 添加培训内容`, `Training item added for ${user}`));
    onClose();
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 520, width: '94vw' }} data-testid="extra-modal">
        <h2>{item ? t('改培训内容', 'Edit training item') : t(`给 ${user} 添加培训内容`, `Add a training item for ${user}`)}</h2>
        <div className="msub">{t('只加给这一个人,别人不受影响;不影响过关、转正和级别。', 'For this person only — nobody else is affected, and it does not affect stages, confirmation or levels.')}</div>
        <label style={f}>
          <span style={lab}>{t('内容', 'Content')} <span style={{ fontWeight: 400, color: n > EXTRA_TEXT_MAX ? 'var(--danger)' : 'var(--text2)' }}>({n} / {EXTRA_TEXT_MAX})</span></span>
          <input className="in" value={text} maxLength={EXTRA_TEXT_MAX * 2} onChange={(e) => setText(e.target.value)} data-testid="extra-text" autoFocus
            placeholder={t('例如:跟一次 LED 现场安装并写总结', 'e.g. Join one LED installation on site and write a summary')} />
        </label>
        <div style={f}>
          <span style={lab}>{t('类型', 'Type')}</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {EXTRA_KINDS.map((k) => (
              <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'baseline', fontSize: 13, cursor: locked ? 'not-allowed' : 'pointer', opacity: locked && k !== kind ? 0.45 : 1 }}>
                <input type="radio" name="extra-kind" checked={kind === k} disabled={locked && k !== kind} onChange={() => setKind(k)} data-testid="extra-kind-opt" data-kind={k} />
                <span><b>{EXTRA_KIND_NAME[k][lang]}</b><span style={{ color: 'var(--text2)', fontSize: 12 }}> — {EXTRA_KIND_HINT[k][lang]}</span></span>
              </label>
            ))}
            {locked && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('已经打过分了,不能改类型。', 'Already scored — the type cannot change.')}</span>}
          </div>
        </div>
        {kind === 'doc' && (
          <div style={f}>
            <span style={lab}>{t('知识库文档(可以不指定;指定了的,本人要先打开过才能勾)', 'Knowledge-base document (optional; if set, the learner must open it before ticking)')}</span>
            <input className="in sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('搜文档标题', 'Search titles')} data-testid="extra-doc-search" />
            <select className="in" value={docId} onChange={(e) => setDocId(e.target.value)} data-testid="extra-doc">
              <option value="">{docs ? t('— 不指定 —', '— none —') : t('加载中…', 'Loading…')}</option>
              {shown.map((d) => <option key={d.id} value={d.id}>{name(d)}</option>)}
            </select>
          </div>
        )}
        <label style={f}>
          <span style={lab}>{t('建议完成日期(可以不填;超过只提醒)', 'Suggested date (optional; a reminder only)')}</span>
          <input className="in" type="date" value={due} onChange={(e) => setDue(e.target.value)} data-testid="extra-due" style={{ maxWidth: 200 }} />
        </label>
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={busy || !text.trim() || n > EXTRA_TEXT_MAX} data-testid="extra-save" onClick={submit}>{item ? t('保存', 'Save') : t('添加', 'Add')}</button>
        </div>
      </div>
    </div>
  );
}

const wrap: React.CSSProperties = { overflowX: 'auto' };
const table: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', minWidth: 720 };

/* 「待我评估」选中一个人后:额外培训内容 */
export function ExtraBlock({ b, user, onData }: { b: Bundle; user: string; onData: (b: Bundle) => void }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const list = b.extras.filter((x) => x.user === user);
  const can = user !== b.me.name && (b.me.admin || b.me.mentees.includes(user));
  const [modal, setModal] = useState<ExtraItem | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);   // `sign:<id>` / `score:<id>`
  const [comment, setComment] = useState('');
  const [peek, setPeek] = useState<string | null>(null);
  const rubric = b.config.rubrics.present;
  const run = async (body: Record<string, unknown>, ok: string) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setOpen(null); setComment(''); setToast(ok);
    return true;
  };
  return (
    <div className="panel clip" data-testid="extra-block" data-user={user}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="panel-title">{t('额外培训内容', 'Extra training items')}
          <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--text2)', marginLeft: 8 }}>{t(`只给 ${user} · 不影响过关`, `For ${user} only · does not affect passing`)}</span>
        </span>
        {can && <button className="btn-navy sm" data-testid="extra-add" onClick={() => setModal('new')}>＋ {t('添加培训内容', 'Add training item')}</button>}
      </div>
      {list.length === 0 ? (
        <div style={{ padding: '12px 18px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="extra-empty">{t('还没有额外内容。', 'No extra items yet.')}</div>
      ) : (
        <div style={wrap}>
          <table style={table}>
            <thead><tr>
              <th style={th}>{t('内容', 'Content')}</th><th style={th}>{t('类型', 'Type')}</th><th style={th}>{t('建议完成', 'Suggested by')}</th>
              <th style={th}>{t('谁加的', 'Added by')}</th><th style={th}>{t('状态', 'Status')}</th><th style={th} />
            </tr></thead>
            <tbody>
              {list.map((x) => (
                <React.Fragment key={x.id}>
                  <tr data-testid="extra-row" data-id={x.id} data-kind={x.kind} data-status={x.status}>
                    <td style={{ ...td, maxWidth: 340 }}>
                      <div style={{ fontWeight: 600 }} data-testid="extra-row-text">{x.text}</div>
                      {x.kind === 'doc' && x.docId && (
                        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>
                          <button className="linklike" style={{ background: 'none', border: 0, padding: 0, color: 'var(--navy700, #2c5aa0)', cursor: 'pointer', fontSize: 11.5 }} onClick={() => setPeek(x.docId)} data-testid="extra-doc-link">📄 {x.docTitle || x.docId}</button>
                          {x.status === 'todo' && <span data-testid="extra-doc-read"> · {x.docRead ? t(`${user} 已打开过`, `${user} has opened it`) : t(`${user} 还没打开`, `${user} has not opened it`)}</span>}
                        </div>
                      )}
                      {x.kind === 'task' && x.status === 'done' && x.comment && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>{t('评语:', 'Comment: ')}{x.comment}</div>}
                      {x.kind === 'present' && <Scores x={x} items={rubric.items} />}
                    </td>
                    <td style={td}><KindBadge k={x.kind} /></td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{x.due || '—'}</td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{x.addedBy}<div style={{ fontSize: 11, color: 'var(--text2)' }}>{fmtDay(x.addedAt)}</div></td>
                    <td style={td}><StateCell x={x} />{x.status === 'done' && <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 3 }}>{x.doneBy} · {fmtDay(x.doneAt)}</div>}</td>
                    <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                      {can && x.status === 'todo' && (
                        <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                          {x.kind === 'task' && <button className="btn-line sm" data-testid="extra-sign" onClick={() => { setOpen(open === `sign:${x.id}` ? null : `sign:${x.id}`); setComment(''); }}>{t('签核', 'Sign off')}</button>}
                          {x.kind === 'present' && <button className="btn-line sm" data-testid="extra-score" onClick={() => setOpen(open === `score:${x.id}` ? null : `score:${x.id}`)}>{x.scores.length ? t('再打一次', 'Score again') : t('打分', 'Score')}</button>}
                          {x.kind === 'doc' && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('等本人勾', 'Learner ticks it')}</span>}
                          <button className="btn-line sm" data-testid="extra-edit" onClick={() => setModal(x)}>{t('改', 'Edit')}</button>
                          <button className="btn-line sm danger" data-testid="extra-del"
                            onClick={() => { if (confirm(t(`删除「${x.text}」?`, `Delete “${x.text}”?`))) run({ op: 'extraDel', id: x.id }, t('已删除', 'Deleted')); }}>{t('删除', 'Delete')}</button>
                        </span>
                      )}
                    </td>
                  </tr>
                  {open === `sign:${x.id}` && (
                    <tr><td colSpan={6} style={{ ...td, background: '#faf9f6' }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} data-testid="extra-sign-comment" />
                        <button className="btn-navy sm" data-testid="extra-sign-ok" onClick={() => run({ op: 'extraSign', id: x.id, comment }, t('已签核', 'Signed off'))}>✓ {t('签核', 'Sign off')}</button>
                      </div>
                    </td></tr>
                  )}
                  {open === `score:${x.id}` && (
                    <tr><td colSpan={6} style={{ ...td, background: '#faf9f6' }}>
                      <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t(`按「${rubric.zh}」评分表打分`, `Scored on the “${rubric.en || rubric.zh}” rubric`)}</div>
                      <ScoreForm key={`${x.id}:${x.scores.length}`} items={rubric.items} pass={b.config.pass}
                        onSubmit={(scores, c) => run({ op: 'extraScore', id: x.id, scores, comment: c }, t('已记下这次打分', 'Scores recorded'))} />
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {modal && <ExtraModal user={user} item={modal === 'new' ? undefined : modal} onClose={() => setModal(null)} onData={onData} />}
      {peek && <DocPeek id={peek} onClose={() => setPeek(null)} />}
    </div>
  );
}

/* 「我的培训」里本人看到的额外培训内容(没有就不显示) */
export function MyExtras({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const [peek, setPeek] = useState<string | null>(null);
  const list = b.myExtras || [];
  if (!list.length) return null;
  const rubric = b.config.rubrics?.present;
  async function read(x: ExtraItem) {
    const r = await trainAct({ op: 'extraRead', id: x.id });
    if (!r.ok) { setToast(r.error); return; }
    onData(r.data);
    setToast(t('已勾选读完', 'Marked as read'));
  }
  return (
    <div className="panel clip" data-testid="my-extras">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8 }}>
        <span className="panel-title">{t('额外培训内容', 'Extra training items')}
          <span style={{ fontSize: 11.5, fontWeight: 400, color: 'var(--text2)', marginLeft: 8 }}>{t('带教人 / PD / BD 只给你加的,不影响过关和转正', 'Added for you by your mentor or PD / BD; they do not affect passing or confirmation')}</span>
        </span>
      </div>
      <div style={wrap}>
        <table style={{ ...table, minWidth: 640 }}>
          <thead><tr>
            <th style={th}>{t('内容', 'Content')}</th><th style={th}>{t('类型', 'Type')}</th><th style={th}>{t('建议完成', 'Suggested by')}</th>
            <th style={th}>{t('谁加的', 'Added by')}</th><th style={th}>{t('状态', 'Status')}</th><th style={th} />
          </tr></thead>
          <tbody>
            {list.map((x) => (
              <tr key={x.id} data-testid="my-extra-row" data-id={x.id} data-kind={x.kind} data-status={x.status}>
                <td style={{ ...td, maxWidth: 340 }}>
                  <div style={{ fontWeight: 600 }}>{x.text}</div>
                  {x.kind === 'doc' && x.docId && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>📄 {x.docTitle || x.docId}{x.status === 'todo' && !x.docRead && <span> · {t('先打开这篇文档,才能勾「我读完了」', 'Open this document before ticking “I have read it”')}</span>}</div>}
                  {x.kind === 'task' && x.status === 'done' && x.comment && <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>{t('评语:', 'Comment: ')}{x.comment}</div>}
                  {x.kind === 'present' && rubric && <Scores x={x} items={rubric.items} />}
                </td>
                <td style={td}><KindBadge k={x.kind} /></td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{x.due || '—'}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{x.addedBy}</td>
                <td style={td}><StateCell x={x} />{x.status === 'done' && <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 3 }}>{fmtDay(x.doneAt)}</div>}</td>
                <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
                  {x.status === 'todo' && x.kind === 'doc' && (
                    <span style={{ display: 'inline-flex', gap: 6 }}>
                      {x.docId && <button className="btn-line sm" data-testid="my-extra-open" onClick={() => setPeek(x.docId)}>📄 {t('打开文档', 'Open document')}</button>}
                      <button className="btn-navy sm" data-testid="my-extra-read" disabled={!!x.docId && !x.docRead}
                        title={x.docId && !x.docRead ? t('先打开这篇文档', 'Open the document first') : undefined}
                        style={x.docId && !x.docRead ? { opacity: 0.45, cursor: 'not-allowed' } : undefined} onClick={() => read(x)}>✓ {t('我读完了', 'I have read it')}</button>
                    </span>
                  )}
                  {x.status === 'todo' && x.kind === 'task' && <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="my-extra-wait">{t('等带教人签核', 'Waiting for your mentor to sign off')}</span>}
                  {x.status === 'todo' && x.kind === 'present' && <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="my-extra-wait">{t('等带教人打分', 'Waiting for your mentor to score')}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {peek && <DocPeek id={peek} onClose={async () => { setPeek(null); const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); }} />}
    </div>
  );
}

/* 「我的待办」:新加给我的额外培训内容(只通知一次;站内,不发邮件 / 微信) */
export function ExtraTodos() {
  const mine = useMine();   // REQ-096:有成长档案的人 = 「我的成长」里的「关卡」
  const { lang, t } = useLang();
  const [todos, setTodos] = useState<ExtraItem[]>([]);
  const load = useCallback(() => {
    fetch('/api/train-extra').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setTodos(j.todos || []); }).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!todos.length) return null;
  async function seen(ids: number[]) {
    const r = await fetch('/api/train-extra', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids }) }).catch(() => null);
    const j = r?.ok ? await r.json().catch(() => null) : null;
    if (j) setTodos(j.todos || []); else load();
  }
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#cbd9ef' }} data-testid="extra-todos">
      <div className="panel-head"><span className="panel-title">🎓 {t('新加的培训内容', 'New training items for you')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{mine.has ? t('只提醒一次;在「我的成长 → 关卡」里随时看得到', 'Shown once; always available under My growth → Stages') : t('只提醒一次;在「我的培训」里随时看得到', 'Shown once; always available under My training')}</span></div>
      {todos.map((x) => (
        <div key={x.id} className="row-hover" data-testid="extra-todo" data-id={x.id}
          style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
          <KindBadge k={x.kind} />
          <div style={{ minWidth: 0, flex: 1, fontSize: 13 }}>
            <b>{t(`${x.addedBy} 给你加了:`, `${x.addedBy} added: `)}</b>{x.text}
            {x.due && <span style={{ color: x.overdueDays > 0 ? 'var(--danger)' : 'var(--text2)', marginLeft: 8 }}>{x.overdueDays > 0 ? t(`建议 ${x.due} 前完成 · 已超 ${x.overdueDays} 天`, `suggested by ${x.due} · ${x.overdueDays} days late`) : t(`建议 ${x.due} 前完成`, `suggested by ${x.due}`)}</span>}
            <span style={{ color: 'var(--text2)', marginLeft: 8 }}>{lang === 'zh' ? '不影响过关' : 'does not affect passing'}</span>
          </div>
          <button className="btn-line sm" data-testid="extra-todo-ack" onClick={() => seen([x.id])}>{t('知道了', 'Got it')}</button>
          <button className="btn-line sm" data-testid="extra-todo-go" onClick={async () => { await seen(todos.map((y) => y.id)); mine.open('stages'); }}>{t('去看 →', 'Open →')}</button>
        </div>
      ))}
    </div>
  );
}
