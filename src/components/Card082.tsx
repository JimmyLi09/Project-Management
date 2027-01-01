'use client';

/* ===== REQ-082 · 情境卡:几个页面共用的部件 =====
   - useCards        读 /api/coach-cards、发操作
   - CardView        一张卡:情况、怎么解释、两个方案、来自哪个项目
   - DrawBox         「抽一题」:随机出一张 → 对方先答(参考答案先收着)→ 带教人打 0 – 3 分 → 写进这个人本周的带教记录
   - titleOf         历史记录里的卡片标题(按界面语言)
   - CardRulesPanel  规则设置 → 每周带教 → 0 – 3 分的说明(只有 PD / BD)
   - CardsLink       知识库「★ 所有业务通用 · 重点注意」里的入口 */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { isFull } from '@/lib/permissions';
import { bizLabel } from '@/lib/train';
import { DEFAULT_CARD_RULES, SCORE_TEXT_MAX, cardText, drawTitle, scoreLine, scoreText, type Card, type CardRules, type Draw } from '@/lib/card082';

export interface CardPerson { name: string; draw: Draw | null; recent: Draw[] }
export interface CardData {
  me: { name: string; admin: boolean; edit: boolean };
  rules: CardRules; week: string; now: number;
  cards: Card[]; people: CardPerson[]; mine: Draw[];
  /* REQ-101:带教人拿到的 cards 只有本周抽到的那几张 —— 库里有没有能抽的卡、以前抽过的卡的标题另外给 */
  hasCards?: boolean; seen?: Record<string, { situation: string; situationEn: string }>;
}
export type CardActFn = (body: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; error: string }>;

/* scope:'lib' = 整个卡片库(只有 PD / BD;「情境卡」页签、规则设置);'draw' = 每周带教里的「抽一题」(带教人、PD / BD)。REQ-101 */
export function useCards(scope: 'lib' | 'draw' = 'lib') {
  const [data, setData] = useState<CardData | null>(null);
  const [err, setErr] = useState('');
  const url = scope === 'draw' ? '/api/coach-cards?scope=draw' : '/api/coach-cards';
  const load = useCallback(async () => {
    try {
      const r = await fetch(url);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErr(j.error || 'error'); return; }
      setData(j as CardData);
    } catch { setErr('error'); }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  const act: CardActFn = useCallback(async (body) => {
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: j.error || `HTTP ${r.status}` };
      setData(j as CardData);
      return { ok: true };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  }, [url]);
  return { data, err, act, reload: load };
}

/* ── 一张卡的内容 ── */
export function CardView({ c, answer = true }: { c: Card; answer?: boolean }) {
  const { lang, t } = useLang();
  const x = cardText(c, lang);
  const lab: React.CSSProperties = { fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginRight: 8, whiteSpace: 'nowrap' };
  return (
    <>
      {answer && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, fontSize: 13, lineHeight: 1.55 }} data-testid="card-answer">
          <div><span style={lab}>{t('怎么解释', 'How to explain')}</span>{x.explain}</div>
          <div><span style={lab}>{t('方案 A', 'Option A')}</span>{x.planA}</div>
          <div><span style={lab}>{t('方案 B', 'Option B')}</span>{x.planB}</div>
        </div>
      )}
      {(c.project || c.biz) && (
        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 5 }} data-testid="card-meta">
          {[c.biz ? bizLabel(c.biz, lang) : '', c.project ? t(`来自项目：${c.project}`, `From project: ${c.project}`) : ''].filter(Boolean).join(' · ')}
        </div>
      )}
    </>
  );
}

/* ── 抽一题 ── */
export function DrawBox({ data, act, user, onScored }: { data: CardData; act: CardActFn; user: string; onScored?: (score: number) => void }) {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const p = data.people.find((x) => x.name === user);
  const dr = p?.draw || null;
  useEffect(() => { setOpen(false); }, [dr?.id]);
  if (!p) return null;
  const card = dr ? data.cards.find((c) => c.id === dr.card) || null : null;
  const hasCards = data.hasCards ?? data.cards.some((c) => c.active);
  async function go() {
    setBusy(true);
    const r = await act({ op: 'draw', user });
    setBusy(false);
    if (!r.ok) setToast(`⚠ ${r.error}`);
  }
  async function mark(k: number) {
    if (!dr) return;
    setBusy(true);
    const r = await act({ op: 'score', draw: dr.id, score: k });
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
    setToast(t(`已记 ${k} 分，写进 ${user} 本周的带教记录`, `Scored ${k} — written into ${user}’s record for this week`));
    onScored?.(k);
  }
  return (
    <div className="panel" style={{ padding: '14px 16px' }} data-testid="draw-box" data-user={user}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 14, color: 'var(--navy900)' }}>{t('本周情境题', 'This week’s scenario')}</b>
        <span style={{ fontSize: 12, color: 'var(--text2)', flex: 1, minWidth: 180 }}>{t('抽一题 → 让对方先答 → 打分。分数写进本周带教记录的「情境题得分」。', 'Draw one → let them answer first → score. The score goes into this week’s “scenario score”.')}</span>
        <button className={dr ? 'btn-line draw-go' : 'btn-navy draw-go'} disabled={busy || !hasCards} data-testid="draw-go" onClick={go}>{dr ? t('换一题', 'Draw another') : t('抽一题', 'Draw a card')}</button>
      </div>
      {!hasCards && <div style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 8 }}>{t('卡片库里还没有可以抽的卡。', 'There are no cards to draw yet.')}</div>}
      {dr && (
        <div style={{ marginTop: 10, padding: '11px 13px', border: '1px solid #ead7b8', borderLeft: '4px solid #b85c1e', borderRadius: 8, background: '#fdf8ee' }} data-testid="draw-card" data-card={dr.card} data-score={dr.score ?? ''}>
          <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--navy900)', lineHeight: 1.45 }} data-testid="draw-title">{card ? cardText(card, lang).situation : dr.title}</div>
          {card && (
            <div style={{ marginTop: 8 }}>
              <button className="btn-line sm" data-testid="draw-answer-toggle" onClick={() => setOpen(!open)}>{open ? t('收起参考答案', 'Hide the reference answer') : t('看参考答案（对方答完再看）', 'Show the reference answer (after they answer)')}</button>
              {open && <div style={{ marginTop: 8 }}><CardView c={card} /></div>}
            </div>
          )}
          <div className="draw-scores" data-testid="draw-scores">
            {[0, 1, 2, 3].map((k) => (
              <button key={k} className={`draw-score${dr.score === k ? ' on' : ''}`} disabled={busy} data-testid={`draw-score-${k}`} onClick={() => mark(k)}>
                <b className="tnum">{k}</b><span>{scoreText(data.rules, k, lang)}</span>
              </button>
            ))}
          </div>
          {dr.score != null && <div style={{ fontSize: 12, color: '#0f6a48', marginTop: 8 }} data-testid="draw-done">✓ {t(`已记 ${dr.score} 分，写进本周带教记录。点别的分数可以改。`, `Scored ${dr.score} and written into this week’s record. Tap another score to change it.`)}</div>}
        </div>
      )}
    </div>
  );
}

/* 历史记录里的卡片标题(按界面语言;卡片改过字 / 没有英文时照原样) */
export const titleOf = (data: CardData | null, cardId: string, title: string, lang: 'zh' | 'en') => drawTitle(title, data?.cards.find((c) => c.id === cardId) || data?.seen?.[cardId], lang);

/* ── 规则设置:0 – 3 分的说明 ── */
export function CardRulesPanel() {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const { data, act } = useCards();
  const [v, setV] = useState<CardRules>(DEFAULT_CARD_RULES);
  const [busy, setBusy] = useState(false);
  const rules = data?.rules;
  useEffect(() => { if (rules) setV(rules); }, [rules]);
  if (!data || !rules) return null;
  const dirty = JSON.stringify(v) !== JSON.stringify(rules);
  const set = (i: number, k: 'zh' | 'en', val: string) => setV({ scores: v.scores.map((s, j) => (j === i ? { ...s, [k]: val } : s)) });
  async function save() {
    setBusy(true);
    const r = await act({ op: 'rules', rules: v });
    setBusy(false);
    setToast(r.ok ? t('情境题评分说明已保存', 'Scenario score descriptions saved') : `⚠ ${r.error}`);
  }
  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="card-rules">
      <div className="panel-title" style={{ fontSize: 14 }}>{t('情境题 · 0 – 3 分各是什么意思', 'Scenario cards · what each score from 0 to 3 means')}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>{t('带教人抽题后打分时看到的说明。「能不能放手」里情境题的目标分在上面「每周带教」那一块改。',
        'What the mentor sees when scoring a drawn card. The scenario target used by “ready to let go” is set in the Weekly coaching block above.')}</div>
      {v.scores.map((s, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5 }}>
          <span className="tnum" style={{ width: 34, color: 'var(--text2)', fontSize: 12.5 }}>{t(`${i} 分`, `${i}`)}</span>
          <input className="in sm" style={{ flex: 1, minWidth: 0 }} value={s.zh} maxLength={SCORE_TEXT_MAX} data-testid={`card-score-zh-${i}`} onChange={(e) => set(i, 'zh', e.target.value)} />
          <input className="in sm" style={{ flex: 1, minWidth: 0 }} value={s.en} maxLength={SCORE_TEXT_MAX * 2} placeholder="English" data-testid={`card-score-en-${i}`} onChange={(e) => set(i, 'en', e.target.value)} />
        </div>
      ))}
      <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 10 }} data-testid="card-rule-text">{scoreLine(v, lang)}</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <button className="btn-navy" data-testid="card-rules-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => setV(DEFAULT_CARD_RULES)} data-testid="card-rules-default">{t('载入出厂默认', 'Load defaults')}</button>
      </div>
    </div>
  );
}

/* ── 知识库「★ 所有业务通用 · 重点注意」里的入口(情境卡不放进知识库的文档列表)── */
export function CardsLink() {
  const { me, setView } = useStore();
  const { t } = useLang();
  if (!isFull(me)) return null;   // REQ-101:卡片库只有 PD / BD(以前 PM 也有这个入口)
  return (
    <button data-testid="kb-cards-link" onClick={() => setView({ name: 'training', sub: 'cards' })}
      style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', textAlign: 'left', padding: '10px 18px', borderTop: '1px solid var(--row-line)', background: '#fdf8ee', fontSize: 13 }}>
      <span style={{ fontWeight: 700, color: '#8a5a08' }}>{t('情境卡', 'Scenario cards')}</span>
      <span style={{ color: 'var(--text2)', flex: 1 }}>{t('客户面前常见的情况：怎么解释 + 两个方案。在「成长与培训 → 培训 → 情境卡」里。', 'Common situations in front of the client: how to explain + two options. Under Growth & Training → Training → Scenario cards.')}</span>
      <span style={{ color: '#8a5a08', whiteSpace: 'nowrap' }}>{t('去看', 'Open')} →</span>
    </button>
  );
}
