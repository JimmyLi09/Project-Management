'use client';

/* ===== REQ-082 · 新人培训 →「情境卡」页签 =====
   客户面前最常见的情况,每张卡是「怎么解释 + 两个方案」。所有 PM 可读(用来学);带教人、PD / BD 可以新增、修改、停用。
   带教人、PD / BD 在最上面给自己带的人「抽一题」打分(和「每周带教」里的是同一个);本人只看得到自己答过的题。
   数据走 /api/coach-cards(这个人能看到什么由后端定)。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store';
import { useLang } from '@/lib/i18n';
import { TRAIN_BIZ, bizLabel } from '@/lib/train';
import { mdOf } from '@/lib/coach080';
import { CARD_MAX, cardText, drawTitle, scoreLine, type Card, type CardInput, type Draw } from '@/lib/card082';
import { CardView, DrawBox, useCards, type CardActFn, type CardData } from '../../Card082';

const EMPTY: CardInput = { situation: '', explain: '', planA: '', planB: '', situationEn: '', explainEn: '', planAEn: '', planBEn: '', project: '', biz: '' };

export default function Cards({ who, onWho }: { who: string; onWho: (name: string) => void }) {
  const { t } = useLang();
  const { data, err, act } = useCards();
  if (err) return <div className="panel" style={{ padding: 24, color: 'var(--danger)', fontSize: 13 }}>{err}</div>;
  if (!data) return <div className="panel" style={{ padding: 30, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('加载中…', 'Loading…')}</div>;
  return <CardsInner data={data} act={act} who={who} onWho={onWho} />;
}

function DrawList({ list, cards, testid }: { list: Draw[]; cards: Card[]; testid: string }) {
  const { lang, t } = useLang();
  if (!list.length) return null;
  return (
    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 4 }} data-testid={testid}>
      {list.map((x) => (
        <div key={x.id} style={{ display: 'flex', gap: 10, fontSize: 12.5, alignItems: 'baseline' }} data-testid={`${testid}-row`}>
          <span className="tnum" style={{ color: 'var(--text2)', whiteSpace: 'nowrap' }}>{mdOf(x.week)}</span>
          <span style={{ flex: 1, minWidth: 0 }}>{drawTitle(x.title, cards.find((c) => c.id === x.card), lang)}</span>
          <b className="tnum" style={{ whiteSpace: 'nowrap' }}>{t(`${x.score} 分`, `${x.score}`)}</b>
        </div>
      ))}
    </div>
  );
}

function CardForm({ init, id, act, onDone }: { init: CardInput; id?: string; act: CardActFn; onDone: () => void }) {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [f, setF] = useState<CardInput>(init);
  /* REQ-097:这张卡可以挂一篇知识库文档(选填);那篇文档的「相关情境卡」里会列出这张卡 */
  const [docId, setDocId] = useState<string>((init as Partial<Card>).docId || '');
  const [docs, setDocs] = useState<{ id: string; title: string }[]>([]);
  useEffect(() => {
    fetch('/api/kb').then((r) => (r.ok ? r.json() : null)).then((j) => setDocs(((j?.docs || []) as { id: string; title: string }[]).map((x) => ({ id: x.id, title: x.title })))).catch(() => {});
  }, []);
  const [en, setEn] = useState(!!(init.situationEn || init.explainEn || init.planAEn || init.planBEn));
  const [busy, setBusy] = useState(false);
  const ok = !!(f.situation.trim() && f.explain.trim() && f.planA.trim() && f.planB.trim());
  async function save() {
    setBusy(true);
    const r = await act(id ? { op: 'edit', id, ...f, docId } : { op: 'add', ...f, docId });
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
    setToast(id ? t('已保存', 'Saved') : t('已新增一张情境卡', 'Scenario card added'));
    onDone();
  }
  const field = (k: keyof CardInput, label: string, max: number, testid: string, ph = '', area = false) => (
    <label className="card-field"><span>{label}</span>
      {area
        ? <textarea className="in" rows={2} value={f[k]} maxLength={max} data-testid={testid} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        : <input className="in" value={f[k]} maxLength={max} data-testid={testid} placeholder={ph} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </label>
  );
  return (
    <div className="card-form" data-testid="card-form">
      {field('situation', t('情况（一句话）', 'Situation (one sentence)'), CARD_MAX.situation, 'card-f-situation', t('例如：客户要求提前几天交', 'e.g. The client asks for delivery a few days early'))}
      {field('explain', t('怎么解释', 'How to explain'), CARD_MAX.explain, 'card-f-explain', '', true)}
      {field('planA', t('方案 A', 'Option A'), CARD_MAX.plan, 'card-f-plana')}
      {field('planB', t('方案 B', 'Option B'), CARD_MAX.plan, 'card-f-planb')}
      <div className="card-form-row">
        {field('project', t('来自哪个项目（可不填）', 'From which project (optional)'), CARD_MAX.project, 'card-f-project')}
        <label className="card-field"><span>{t('关联业务（不选 = 通用）', 'Service (none = general)')}</span>
          <select className="in" value={f.biz} data-testid="card-f-biz" onChange={(e) => setF({ ...f, biz: e.target.value })}>
            <option value="">{t('通用', 'General')}</option>
            {TRAIN_BIZ.map((b) => <option key={b.key} value={b.key}>{lang === 'zh' ? b.zh : b.en}</option>)}
          </select>
        </label>
      </div>
      <label className="card-field"><span>{t('挂一篇知识库文档（可不选）', 'Attach a knowledge-base document (optional)')}</span>
        <select className="in" value={docId} data-testid="card-f-doc" onChange={(e) => setDocId(e.target.value)}>
          <option value="">{t('不挂', 'None')}</option>
          {docId && !docs.some((x) => x.id === docId) && <option value={docId}>{(init as Partial<Card>).docTitle || docId}</option>}
          {docs.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
      </label>
      <button type="button" className="btn-line sm" style={{ alignSelf: 'flex-start' }} data-testid="card-f-en-toggle" onClick={() => setEn(!en)}>{en ? t('收起英文', 'Hide English') : t('＋ 英文（可不填，英文界面没填的显示中文）', '＋ English (optional; the Chinese shows when left blank)')}</button>
      {en && (
        <>
          {field('situationEn', 'Situation (English)', CARD_MAX.situation * 2, 'card-f-situation-en')}
          {field('explainEn', 'How to explain (English)', CARD_MAX.explain * 2, 'card-f-explain-en', '', true)}
          {field('planAEn', 'Option A (English)', CARD_MAX.plan * 2, 'card-f-plana-en')}
          {field('planBEn', 'Option B (English)', CARD_MAX.plan * 2, 'card-f-planb-en')}
        </>
      )}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn-navy" disabled={busy || !ok} data-testid="card-save" onClick={save}>{id ? t('保存', 'Save') : t('新增', 'Add')}</button>
        <button className="btn-line" disabled={busy} data-testid="card-cancel" onClick={onDone}>{t('取消', 'Cancel')}</button>
        {!ok && <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('情况、怎么解释、两个方案都要填', 'Situation, how to explain and both options are required')}</span>}
      </div>
    </div>
  );
}

function CardsInner({ data, act, who, onWho }: { data: CardData; act: CardActFn; who: string; onWho: (name: string) => void }) {
  const { setView } = useStore();   // REQ-097:卡片上挂的知识库文档,点了打开那一篇
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<string | null>(null);   // 卡片 id;'new' = 新增
  const p = data.people.find((x) => x.name === who) || data.people[0] || null;
  const bizUsed = useMemo(() => TRAIN_BIZ.filter((b) => data.cards.some((c) => c.biz === b.key)), [data.cards]);
  const list = data.cards.filter((c) => filter === 'all' || (filter === 'general' ? !c.biz : c.biz === filter));
  const nActive = data.cards.filter((c) => c.active).length;
  const answered = (c: Card) => data.mine.filter((x) => x.card === c.id);
  async function toggle(c: Card) {
    if (c.active && !confirm(t('停用这张卡？停用后不会再被抽到；以前的记录留着，以后可以重新启用。', 'Disable this card? It will no longer be drawn; earlier records are kept and it can be enabled again.'))) return;
    const r = await act({ op: 'toggle', id: c.id, active: !c.active });
    if (!r.ok) setToast(`⚠ ${r.error}`);
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="cards-tab">
      <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>
        {t('客户面前最常见的情况，每张卡是「怎么解释 + 两个方案」。每周一对一抽一题，新人先答，带教人打分。卡片由带教人维护，项目复盘时可以新增。',
          'The most common situations in front of the client; each card is “how to explain + two options”. Draw one at the weekly one-to-one: the trainee answers first, the mentor scores. Mentors maintain the cards and can add one after a project review.')}
      </div>

      {/* 带教人、PD / BD:给自己带的人抽题 */}
      {data.me.edit && data.people.length > 0 && (
        <>
          <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="cards-people">
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)', marginRight: 4 }}>{t('给谁抽题', 'Draw for')}</span>
            {data.people.map((x) => (
              <button key={x.name} className={`chip${p?.name === x.name ? ' active' : ''}`} data-testid="cards-person" data-name={x.name} onClick={() => onWho(x.name)}>
                {x.name}{x.draw?.score != null ? ` · ${t(`本周 ${x.draw.score} 分`, `${x.draw.score} this week`)}` : ''}
              </button>
            ))}
          </div>
          {p && <DrawBox key={p.name} data={data} act={act} user={p.name} />}
          {p && p.recent.length > 0 && (
            <div className="panel" style={{ padding: '12px 16px' }}>
              <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t(`${p.name} 最近答过的题`, `Cards ${p.name} answered recently`)}</b>
              <DrawList list={p.recent} cards={data.cards} testid="cards-recent" />
            </div>
          )}
        </>
      )}

      {/* 本人:自己答过的题(只有自己的) */}
      {data.mine.length > 0 && (
        <div className="panel" style={{ padding: '12px 16px' }} data-testid="cards-mine-panel">
          <b style={{ fontSize: 13, color: 'var(--navy900)' }}>{t('我答过的题', 'Cards I have answered')}</b>
          <span style={{ fontSize: 11.5, color: 'var(--text2)', marginLeft: 8 }}>{scoreLine(data.rules, lang)}</span>
          <DrawList list={data.mine} cards={data.cards} testid="cards-mine" />
        </div>
      )}

      {/* 卡片库 */}
      <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)', marginRight: 4 }}>{t('卡片库', 'Card library')}</span>
        <button className={`chip${filter === 'all' ? ' active' : ''}`} data-testid="cards-filter-all" onClick={() => setFilter('all')}>{t('全部', 'All')} <span style={{ opacity: 0.6, marginLeft: 3 }}>{data.cards.length}</span></button>
        {bizUsed.length > 0 && <button className={`chip${filter === 'general' ? ' active' : ''}`} data-testid="cards-filter-general" onClick={() => setFilter('general')}>{t('通用', 'General')}</button>}
        {bizUsed.map((b) => <button key={b.key} className={`chip${filter === b.key ? ' active' : ''}`} data-testid={`cards-filter-${b.key}`} onClick={() => setFilter(b.key)}>{lang === 'zh' ? b.zh : b.en}</button>)}
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="cards-count">{data.me.edit && nActive !== data.cards.length ? t(`共 ${data.cards.length} 张，${data.cards.length - nActive} 张停用`, `${data.cards.length} cards, ${data.cards.length - nActive} disabled`) : t(`共 ${data.cards.length} 张`, `${data.cards.length} cards`)}</span>
        {data.me.edit && <button className="btn-navy sm" data-testid="card-add" onClick={() => setEditing(editing === 'new' ? null : 'new')}>＋ {t('新增情境卡', 'Add a card')}</button>}
      </div>
      {editing === 'new' && <div className="panel" style={{ padding: '14px 16px' }}><CardForm init={EMPTY} act={act} onDone={() => setEditing(null)} /></div>}
      {list.map((c, i) => {
        const mine = answered(c);
        return (
          <div key={c.id} className="panel card-item" style={{ padding: '12px 16px', opacity: c.active ? 1 : 0.62 }} data-testid="card-item" data-id={c.id} data-active={c.active ? '1' : '0'}>
            {editing === c.id
              ? <CardForm init={c} id={c.id} act={act} onDone={() => setEditing(null)} />
              : (
                <>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                    <b style={{ fontSize: 14, color: 'var(--navy900)', flex: 1, minWidth: 200, lineHeight: 1.45 }} data-testid="card-situation">{i + 1}. {cardText(c, lang).situation}</b>
                    {!c.active && <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }} data-testid="card-off">{t('已停用', 'Disabled')}</span>}
                    {mine.length > 0 && <span className="badge" style={{ background: '#e6f2ec', color: '#0f6a48' }} data-testid="card-mine">{t(`我答过 · ${mine[0].score} 分`, `Answered · ${mine[0].score}`)}</span>}
                    {data.me.edit && (
                      <span style={{ display: 'inline-flex', gap: 6 }}>
                        <button className="btn-line sm" data-testid="card-edit" onClick={() => setEditing(c.id)}>{t('修改', 'Edit')}</button>
                        <button className="btn-line sm" data-testid="card-toggle" onClick={() => toggle(c)}>{c.active ? t('停用', 'Disable') : t('重新启用', 'Enable')}</button>
                      </span>
                    )}
                  </div>
                  <div style={{ marginTop: 7 }}><CardView c={c} /></div>
                  {c.docId && c.docTitle && (
                    <button type="button" data-testid="card-doc" data-doc={c.docId} onClick={() => setView({ name: 'knowledge', sub: `doc:${c.docId}` })}
                      style={{ background: 'none', padding: 0, marginTop: 6, fontSize: 12.5, fontWeight: 600, color: 'var(--info)', textAlign: 'left' }}>📄 {c.docTitle} →</button>
                  )}
                </>
              )}
          </div>
        );
      })}
      {!list.length && <div className="panel" style={{ padding: 22, fontSize: 13, color: 'var(--text2)' }}>{t('这一类还没有卡片。', 'No cards here yet.')}</div>}
    </div>
  );
}
