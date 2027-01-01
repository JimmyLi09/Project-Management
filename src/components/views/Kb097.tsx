'use client';

/* ===== REQ-097 · 知识库:「项目管理工作法」标签、每篇文档右边的「关联」、改版提醒重读 =====
   - MethodTab:总览 × G 的文档按 PD / BD 排的顺序列出来;空的时候显示要录入哪些(附录 J)。
   - LinksAside:用在 / 相关情境卡 / 谁读过 / 改版(都是接口算好的,这里只画)。
   - KbRereadTodos:「我的待办」里「《文档名》改版了,请重读」;RereadBlock:成长档案的「提醒」块。 */
import { monthLabel } from '@/lib/teamTrain';
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { useMine } from '../mine096';
import { isFull } from '@/lib/permissions';
import { bizLabel, stageNo } from '@/lib/train';
import type { KbDoc } from '@/lib/kb';
import {
  METHOD_TODO, MY_READ_TEXT, READ_TEXT, isMethodDoc, moveOrder, sortMethod,
  type DocLinks, type KbMeta, type MethodTodo, type ReadState, type Reread, type UsedIn,
} from '@/lib/kb097';

export const EMPTY_META: KbMeta = { admin: false, stale: [], reread: [], need: [], order: [] };
/* 列表页要的那几样(我读的是旧版的文档、我的提醒、空板块提示、工作法文档的顺序) */
export function useKbMeta() {
  const [meta, setMeta] = useState<KbMeta>(EMPTY_META);
  const reload = useCallback(async () => {
    const r = await fetch('/api/kb/links').catch(() => null);
    if (r?.ok) setMeta(await r.json());
  }, []);
  useEffect(() => { reload(); }, [reload]);
  return { meta, setMeta, reload };
}

const fmtDay = (ms: number) => new Date(ms).toLocaleDateString();
const READ_STYLE: Record<ReadState, React.CSSProperties> = {
  cur: { background: '#e6f2ec', color: '#0f6a48' },
  old: { background: '#fdf1e6', color: '#b85c1e' },
  none: { background: 'var(--hover-bg)', color: 'var(--text2)' },
};

/* 文档列表里的小标记:对我来说「改版后还没重读」 */
export function StaleBadge() {
  const { t } = useLang();
  return <span className="badge" data-testid="kb-doc-stale" style={READ_STYLE.old} title={t('你上次读的是旧版', 'You last read an older version')}>{t('改版了 · 还没重读', 'Revised · not re-read')}</span>;
}
/* 板块旁边的「关 N 要读」(只有 PD / BD 拿得到数据) */
export function SecNeedBadge({ stages }: { stages: string[] }) {
  const { t } = useLang();
  if (!stages.length) return null;
  return (
    <span data-testid="kb-sec-need" title={t('培训要读这个板块,但里面还没有文档', 'Training reads this section, but it has no documents yet')}
      style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 700, padding: '1px 6px', borderRadius: 999, background: '#fdecea', color: '#98342b', whiteSpace: 'nowrap' }}>
      {stages.map((s) => t(`关 ${s} 要读`, `Stage ${s} reading`)).join(' · ')}
    </span>
  );
}

/* ───────────── 「项目管理工作法」标签 ───────────── */
export function MethodTab({ docs, meta, onMeta, onNew, row }: {
  docs: KbDoc[]; meta: KbMeta; onMeta: (m: KbMeta) => void; onNew: (title: string) => void;
  row: (d: KbDoc) => React.ReactNode;
}) {
  const { me, setToast } = useStore();
  const { lang, t } = useLang();
  const admin = isFull(me);
  const [busy, setBusy] = useState(false);
  const list = sortMethod(docs.filter(isMethodDoc), meta.order);
  const have = (x: MethodTodo) => !!x.title && list.some((d) => d.title.trim() === x.title);
  const todo = METHOD_TODO.filter((x) => !have(x));

  async function move(id: string, dir: -1 | 1) {
    const ids = moveOrder(list.map((d) => d.id), id, dir);
    setBusy(true);
    const r = await fetch('/api/kb/links', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'order', ids }) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    setBusy(false);
    if (!r?.ok) { setToast(j.error || t('保存失败', 'Save failed')); return; }
    onMeta(j as KbMeta);
  }

  const todoTable = (
    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }} data-testid="kb-method-todo">
      <thead>
        <tr style={{ textAlign: 'left', color: 'var(--text2)', fontSize: 11.5 }}>
          <th style={th}>{t('文档', 'Document')}</th><th style={th}>{t('内容', 'What it covers')}</th><th style={th}>{t('用在', 'Used in')}</th><th style={th} />
        </tr>
      </thead>
      <tbody>
        {todo.map((x) => (
          <tr key={x.zh} data-testid="kb-method-todo-row">
            <td style={{ ...td, fontWeight: 700, whiteSpace: 'nowrap' }}>{lang === 'zh' ? x.zh : x.en}</td>
            <td style={td}>{lang === 'zh' ? x.whatZh : x.whatEn}</td>
            <td style={{ ...td, color: 'var(--text2)' }}>{lang === 'zh' ? x.useZh : x.useEn}</td>
            <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>
              <button className="btn-line sm" data-testid="kb-method-add" onClick={() => onNew(x.title)}>{t('去新增', 'Add it')} →</button>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="kb-method">
      <div className="panel" style={{ padding: '12px 16px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 240, fontSize: 12.5, color: 'var(--text2)' }}>
          {t('怎么做项目管理:五问汇报、三级授权、PM 标准工作法、各管理模块的教材。就是知识库里「总览 / 通用 › G 员工培训」这个板块的文档,在「业务流程」那边也看得到同一批。',
            'How we run projects: the five-question report, the three authority levels, the standard PM method, and the reading for each management module. These are the documents in “Overview › G Staff training” — the same ones show under Business processes.')}
        </div>
        {admin && <button className="btn-navy sm" data-testid="kb-method-new" onClick={() => onNew('')}>＋ {t('新增工作法文档', 'New method document')}</button>}
      </div>

      {list.length === 0 && (
        admin ? (
          <div className="panel clip" data-testid="kb-method-empty">
            <div className="panel-head"><span className="panel-title">{t('还没有内容 —— 要录入的文档', 'Nothing here yet — documents to add')}</span>
              <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('正文在培训手册里,由 JM / PD 录入', 'The text is in the training handbook; JM / PD enter it')}</span></div>
            {todoTable}
          </div>
        ) : (
          <div className="panel" style={{ padding: 34, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }} data-testid="kb-method-empty">{t('还没有内容。', 'Nothing here yet.')}</div>
        )
      )}

      {list.length > 0 && (
        <div className="panel clip" data-testid="kb-method-list">
          {list.map((d, i) => (
            <div key={d.id} style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--row-line)' }} data-testid="kb-method-row" data-id={d.id}>
              <div style={{ flex: 1, minWidth: 0 }}>{row(d)}</div>
              {admin && (
                <span style={{ display: 'inline-flex', gap: 4, padding: '0 14px 0 4px' }}>
                  <button className="btn-line sm" disabled={busy || i === 0} data-testid="kb-method-up" title={t('往上挪', 'Move up')} onClick={() => move(d.id, -1)}>↑</button>
                  <button className="btn-line sm" disabled={busy || i === list.length - 1} data-testid="kb-method-down" title={t('往下挪', 'Move down')} onClick={() => move(d.id, 1)}>↓</button>
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {list.length > 0 && admin && todo.length > 0 && (
        <div className="panel clip" data-testid="kb-method-more">
          <div className="panel-head"><span className="panel-title">{t('还没录入的', 'Still to add')}</span>
            <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('按标题对;只有 PD / BD 看得到这一块', 'Matched by title; only PD / BD see this')}</span></div>
          {todoTable}
        </div>
      )}
    </div>
  );
}
const th: React.CSSProperties = { padding: '8px 16px', fontWeight: 600, borderBottom: '1px solid var(--row-line)' };
const td: React.CSSProperties = { padding: '9px 16px', borderBottom: '1px solid var(--row-line)', verticalAlign: 'top', lineHeight: 1.5 };

/* ───────────── 每篇文档右边的「关联」 ───────────── */
const blockTitle: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', letterSpacing: 0.3, marginBottom: 6 };
const linkBtn: React.CSSProperties = { background: 'none', padding: 0, textAlign: 'left', color: 'var(--info)', fontWeight: 600, fontSize: 12.5, lineHeight: 1.5 };

export function LinksAside({ docId, tick, onHistory }: { docId: string; tick: number; onHistory: () => void }) {
  const { me, setView } = useStore();
  const { lang, t } = useLang();
  const mine = useMine();
  const admin = isFull(me);
  const [x, setX] = useState<DocLinks | null>(null);
  useEffect(() => {
    if (!tick) return;   // 等文档那一次读取(它会记「打开过」)回来再取,状态才是新的
    let dead = false;
    fetch(`/api/kb/${docId}/links`).then((r) => (r.ok ? r.json() : null)).then((j) => { if (!dead && j) setX(j as DocLinks); }).catch(() => {});
    return () => { dead = true; };
  }, [docId, tick]);

  const usedLabel = (u: UsedIn): string => {
    if (u.kind === 'stage') {
      const where = u.track === 'main' ? t('新人主线', 'Main track') : bizLabel(u.track, lang);
      const how = u.how === 'docset' ? t(`板块阅读(${u.sec})`, `section reading (${u.sec})`) : u.how === 'map' ? t('读流程地图', 'read the process map') : t('读资料', 'reading');
      return t(`${where} · 关 ${stageNo(u.sid)} · ${how}`, `${where} · Stage ${stageNo(u.sid)} · ${how}`);
    }
    if (u.kind === 'mod') return `${t('管理模块', 'Management module')} ${u.id} · ${lang === 'zh' ? u.zh : u.en}${u.off ? t('(已停用)', ' (disabled)') : ''}`;
    if (u.kind === 'team') return `${t('团队培训', 'Team training')} · ${u.block === 'sz' ? t('深圳', 'Shenzhen') : t('新加坡', 'Singapore')} · ${monthLabel(u.month, lang, true)}${u.week ? ` W${u.week}` : ''} · ${u.content}`;
    return `${t('额外培训内容', 'Extra training item')} · ${u.user}:${u.text}${u.done ? t('(已完成)', ' (done)') : ''}`;
  };
  const go = (u: UsedIn): (() => void) | null => {
    if (u.kind === 'stage') return admin ? () => setView({ name: 'training', sub: `paths:t-${u.track}` }) : mine.has ? () => mine.open('stages') : null;
    /* REQ-101:模块库、团队培训规划只有 PD / BD 能打开 —— 别人这两种只是一行字(团队培训的那一行:自己被排进去的,到「我的成长」的团队培训那一块) */
    if (u.kind === 'mod') return admin ? () => setView({ name: 'training', sub: `mods:${u.id}` }) : null;
    if (u.kind === 'team') return admin ? () => setView({ name: 'teamtrain', sub: u.block === 'sg' ? 'sg' : 'sz' }) : mine.has ? () => mine.open('team') : null;
    return u.user === me?.name ? () => mine.open('stages') : () => setView({ name: 'profile', sub: `${u.user}#stages` });
  };

  return (
    <aside className="panel kb-bar" data-testid="kb-links" style={{ flex: '0 1 300px', minWidth: 240, padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)' }}>{t('关联', 'Links')}</div>
      {!x && <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('加载中…', 'Loading…')}</div>}
      {x && (
        <>
          <div data-testid="kb-used">
            <div style={blockTitle}>{t('用在', 'Used in')}</div>
            {x.used.length === 0 && x.extraMore === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="kb-used-none">{t('培训里还没有用到', 'Not used in training yet')}</div>}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {x.used.map((u, i) => {
                const f = go(u);
                return f
                  ? <button key={i} style={linkBtn} data-testid="kb-used-item" data-kind={u.kind} onClick={f}>{usedLabel(u)} →</button>
                  : <span key={i} style={{ fontSize: 12.5, lineHeight: 1.5 }} data-testid="kb-used-item" data-kind={u.kind}>{usedLabel(u)}</span>;
              })}
              {x.extraMore > 0 && <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="kb-used-more">{t(`另有 ${x.extraMore} 条额外培训内容指定了它(给别人的)`, `${x.extraMore} more extra training item(s) point here (for other people)`)}</span>}
            </div>
            {x.quiz && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 6 }} data-testid="kb-quiz-n">{t(`「${bizLabel(x.quiz.biz, 'zh')}」的小测验:${x.quiz.n} 题`, `${bizLabel(x.quiz.biz, 'en')} quiz: ${x.quiz.n} question(s)`)}</div>}
          </div>

          {x.cards && (
            <div data-testid="kb-cards">
              <div style={blockTitle}>{t('相关情境卡', 'Related scenario cards')}</div>
              {x.cards.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="kb-cards-none">{t('还没有。在情境卡里填上关联业务,或者直接挂这篇文档。', 'None yet. Set the linked service on a card, or attach this document to it.')}</div>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {x.cards.map((c) => (
                  <button key={c.id} style={linkBtn} data-testid="kb-card-item" data-id={c.id} data-via={c.via} onClick={() => setView({ name: 'training', sub: 'cards' })}>
                    {c.seq}. {lang === 'zh' ? c.title : c.titleEn || c.title}
                    {c.via === 'doc' && <span style={{ color: 'var(--text2)', fontWeight: 500 }}> · {t('挂了这篇', 'attached')}</span>} →
                  </button>
                ))}
              </div>
            </div>
          )}

          <div data-testid="kb-readers">
            <div style={blockTitle}>{t('谁读过', 'Who has read it')}</div>
            <div style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="badge" data-testid="kb-read-mine" data-state={x.mine} style={READ_STYLE[x.mine]}>{t(MY_READ_TEXT[x.mine][0], MY_READ_TEXT[x.mine][1])}</span>
              {x.need && <span style={{ color: 'var(--text2)', fontSize: 11.5 }} data-testid="kb-read-need">{t('培训里要读这篇', 'Training asks you to read this')}</span>}
            </div>
            {x.readers && (
              <div style={{ marginTop: 8 }} data-testid="kb-reader-list">
                <div style={{ fontSize: 11.5, color: 'var(--text2)', marginBottom: 4 }}>
                  {x.readers.length
                    ? (admin ? t(`要读这篇的 ${x.readers.length} 个人`, `${x.readers.length} people need to read this`) : t(`你带的人里要读这篇的 ${x.readers.length} 个`, `${x.readers.length} of your mentees need to read this`))
                    : (admin ? t('现在没有人需要读这篇', 'Nobody needs to read this right now') : t('你带的人里现在没有人需要读这篇', 'None of your mentees needs to read this right now'))}
                </div>
                {x.readers.map((r) => (
                  <div key={r.name} data-testid="kb-reader" data-name={r.name} data-state={r.state} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0', fontSize: 12.5 }}>
                    <button style={{ ...linkBtn, flex: 1, color: 'var(--text)' }} onClick={() => setView({ name: 'profile', sub: r.name })}>{r.name}</button>
                    <span className="badge" style={READ_STYLE[r.state]}>{t(READ_TEXT[r.state][0], READ_TEXT[r.state][1])}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div data-testid="kb-ver">
            <div style={blockTitle}>{t('改版', 'Revisions')}</div>
            <div style={{ fontSize: 12.5 }}>{t(`第 ${x.ver.version} 版 · ${fmtDay(x.ver.at)} · ${x.ver.by}`, `Version ${x.ver.version} · ${fmtDay(x.ver.at)} · ${x.ver.by}`)}</div>
            <button style={{ ...linkBtn, marginTop: 4 }} data-testid="kb-ver-history" onClick={onHistory}>{t('看历史版本', 'See earlier versions')} →</button>
          </div>
        </>
      )}
    </aside>
  );
}

/* ───────────── 「我的待办」:改版了,请重读 ───────────── */
function RereadRows({ list, testid }: { list: Reread[]; testid: string }) {
  const { setView } = useStore();
  const { lang, t } = useLang();
  return (
    <>
      {list.map((r) => {
        const title = lang === 'zh' ? r.title : r.titleEn || r.title;
        return (
          <div key={r.docId} className="row-hover" data-testid={testid} data-id={r.docId} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 22px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 220, fontSize: 13 }}>
              <b>{t(`《${title}》改版了,请重读`, `“${title}” was revised — please read it again`)}</b>
              <span style={{ color: 'var(--text2)', fontSize: 11.5 }}> · {t(`第 ${r.ver} 版 · ${r.by} · ${fmtDay(r.at)}`, `version ${r.ver} · ${r.by} · ${fmtDay(r.at)}`)}</span>
            </div>
            <button className="btn-line sm" data-testid={`${testid}-go`} onClick={() => setView({ name: 'knowledge', sub: `doc:${r.docId}` })}>{t('打开 →', 'Open →')}</button>
          </div>
        );
      })}
    </>
  );
}
export function KbRereadTodos() {
  const { t } = useLang();
  const [list, setList] = useState<Reread[]>([]);
  useEffect(() => { fetch('/api/kb/links').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) setList((j as KbMeta).reread || []); }).catch(() => {}); }, []);
  if (!list.length) return null;
  return (
    <div className="panel clip" style={{ marginBottom: 18, borderColor: '#cbd9ef' }} data-testid="kb-reread-todos">
      <div className="panel-head"><span className="panel-title">📖 {t('知识库文档改版了', 'Knowledge-base documents were revised')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('打开过新版后这条自动消失', 'It disappears once you open the new version')}</span></div>
      <RereadRows list={list} testid="kb-reread-todo" />
    </div>
  );
}
/* 成长档案的「提醒」块:这个人还没重读的文档(没有就不显示这一块) */
export function RereadBlock({ list, self, name }: { list: Reread[]; self: boolean; name: string }) {
  const { t } = useLang();
  if (!list.length) return null;
  return (
    <div className="panel clip" data-testid="pf-reread">
      <div className="panel-head"><span style={{ fontSize: 11.5, color: 'var(--text2)' }}>
        {self ? t('这几篇知识库文档改版了,请重读。打开过新版后自动消失。', 'These knowledge-base documents were revised — please read them again. Each one disappears once you open the new version.')
          : t(`这几篇知识库文档改版了,${name} 还没重读(本人打开过新版后自动消失)。`, `These knowledge-base documents were revised and ${name} has not read them again yet (each disappears once they open the new version).`)}
      </span></div>
      <RereadRows list={list} testid="pf-reread-row" />
    </div>
  );
}
