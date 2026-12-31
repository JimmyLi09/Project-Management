'use client';

/* ===== REQ-081 · 能力矩阵的 8 个动作明细:几个页面共用的部件 =====
   - useSkill      读 /api/skill-acts、发操作
   - ActsPanel     一个「人 × 业务」格子的明细:8 个动作各 0 – 3 级、升级建议、申请 / 采纳 / 不采纳
   - PersonActs    「每周带教」页签里:选业务 → ActsPanel(带教人在这里点动作、申请升级;JM 1210 定)
   - MyActs        「我的培训」里本人只读的一块
   - SkillRulesPanel 规则设置 → 每周带教 里的第二块:8 个动作的文字、升级建议的条件(只有 PD / BD)
   等级只有 PD / BD 点「采纳」才改;带教人有建议时可以「申请升级」;系统不自动升级,也不自动降级。
   REQ-106:ActsPanel 也给工程师能力矩阵用(6 个动作、列是技术方向)—— 动作个数按 data.rules.acts 来,
   操作里的字段名用 field('biz' | 'dir'),格子的名字用 label;不传就是原来 PM 的样子。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { LEVELS, bizLabel, bizList, lvName } from '@/lib/train';
import {
  ACT_LEVELS, ACT_N, ACT_TEXT_MAX, DEFAULT_SKILL_RULES, fillActs, hasActs, rulesText, suggestReason, type SkillCell, type SkillRules,
} from '@/lib/skill081';

export interface SkillData {
  me: { name: string; admin: boolean };
  rules: SkillRules;
  people: Record<string, { canEdit: boolean; canApply: boolean; levels: Record<string, number>; cells: Record<string, SkillCell> }>;
}
export type ActFn = (body: Record<string, unknown>) => Promise<{ ok: true } | { ok: false; error: string }>;
/* ActsPanel 要的那一部分(PM 的 SkillData、工程师的那一份都满足) */
export type ActsData = Pick<SkillData, 'me' | 'rules' | 'people'>;

export function useSkill() {
  const [data, setData] = useState<SkillData | null>(null);
  const load = useCallback(async () => {
    try { const r = await fetch('/api/skill-acts'); if (r.ok) setData(await r.json()); } catch { /* 拿不到就不显示 */ }
  }, []);
  useEffect(() => { load(); }, [load]);
  const act: ActFn = useCallback(async (body) => {
    try {
      const r = await fetch('/api/skill-acts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: j.error || `HTTP ${r.status}` };
      setData(j as SkillData);
      return { ok: true };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  }, []);
  return { data, act, reload: load };
}
const emptyCell = (n: number): SkillCell => ({ acts: fillActs([], n), by: '', at: 0, suggest: null, req: null, last: null });
export const cellOf = (data: SkillData | null, user: string, biz: string): SkillCell | null => data?.people[user]?.cells[biz] || null;

function Lv({ v }: { v: number }) {
  const { lang } = useLang();
  const l = LEVELS[Math.max(0, Math.min(4, v))];
  return <span className="badge" style={{ background: l.bg, color: l.color }}>{lang === 'zh' ? l.zh : l.en}</span>;
}

/* 一个格子的明细。onLevel:采纳以后等级变了,让外面重新读一次能力矩阵 */
export function ActsPanel({ data, act, user, biz, onLevel, label, field = 'biz', rulesHint }: {
  data: ActsData; act: ActFn; user: string; biz: string; onLevel?: () => void;
  label?: string; field?: 'biz' | 'dir'; rulesHint?: [string, string];
}) {
  const { setToast } = useStore();
  const { lang, t } = useLang();
  const [busy, setBusy] = useState(false);
  const [rej, setRej] = useState<string | null>(null);
  const p = data.people[user];
  if (!p) return null;
  const c = p.cells[biz] || emptyCell(data.rules.acts.length);
  const level = p.levels[biz] || 0;
  const key = { [field]: biz };   // PM:{ biz };工程师:{ dir }
  const run = async (body: Record<string, unknown>, okMsg?: string) => {
    setBusy(true);
    const r = await act(body);
    setBusy(false);
    if (!r.ok) setToast(`⚠ ${r.error}`); else if (okMsg) setToast(okMsg);
    return r.ok;
  };
  const day = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString() : '');
  const adopt = async () => { if (await run({ op: 'adopt', user, ...key }, t('已采纳，等级已更新', 'Adopted — the level is updated'))) { setRej(null); onLevel?.(); } };
  return (
    <div data-testid="acts-panel" data-user={user} data-biz={biz} data-suggest={c.suggest ?? ''} data-req={c.req ? '1' : '0'}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
        <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{user} · {label ?? bizLabel(biz, lang)}</b>
        <span data-testid="acts-level"><Lv v={level} /></span>
        {c.at > 0 && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`最近改动：${c.by} · ${day(c.at)}`, `Last changed: ${c.by} · ${day(c.at)}`)}</span>}
      </div>
      {/* 升级建议 */}
      <div style={{ padding: '9px 12px', borderRadius: 8, background: c.suggest ? '#f2faf5' : '#faf8f4', border: `1px solid ${c.suggest ? '#b7dcc8' : 'var(--row-line)'}`, fontSize: 12.5, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }} data-testid="acts-suggest">
        {c.suggest
          ? <><span className="badge" style={{ background: '#e6f2ec', color: '#0f6a48' }}>↑ {t('建议', 'Suggest')} {lvName(c.suggest, lang)}</span><span style={{ flex: 1, minWidth: 200 }}>{suggestReason(c.acts, c.suggest, data.rules, lang)}</span></>
          : <span style={{ color: 'var(--text2)', flex: 1 }}>{hasActs(c.acts) ? t('还没到升级条件', 'Not at an upgrade condition yet') : t('还没有填明细（不填也可以，格子和原来一样）', 'No details yet (optional — the cell works as before)')}</span>}
        {c.suggest && data.me.admin && <button className="btn-navy sm" disabled={busy} data-testid="acts-adopt" onClick={adopt}>{t('采纳', 'Adopt')}</button>}
        {c.suggest && p.canApply && !c.req && <button className="btn-navy sm" disabled={busy} data-testid="acts-apply" onClick={() => run({ op: 'apply', user, ...key }, t('已申请，等 PD / BD 处理', 'Requested — waiting for PD / BD'))}>{t('申请升级', 'Request upgrade')}</button>}
      </div>
      {c.req && (
        <div style={{ marginTop: 6, padding: '8px 12px', borderRadius: 8, background: '#fdf8ee', fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid="acts-req">
          <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('升级申请', 'Upgrade request')}</span>
          <span style={{ flex: 1, minWidth: 200 }}>{t(`${c.req.by} 在 ${day(c.req.at)} 申请升到「${lvName(c.req.to, 'zh')}」，等 PD / BD 处理`, `${c.req.by} requested “${lvName(c.req.to, 'en')}” on ${day(c.req.at)} — waiting for PD / BD`)}</span>
          {data.me.admin && rej === null && <button className="btn-line sm" disabled={busy} data-testid="acts-reject" onClick={() => setRej('')}>{t('不采纳', 'Decline')}</button>}
          {data.me.admin && rej !== null && (
            <span style={{ display: 'flex', gap: 6, flex: '1 1 100%' }}>
              <input className="in sm" style={{ flex: 1 }} value={rej} maxLength={500} autoFocus placeholder={t('原因（必填），带教人看得到', 'Reason (required) — the mentor will see it')} data-testid="acts-reject-note" onChange={(e) => setRej(e.target.value)} />
              <button className="btn-line sm" disabled={busy || !rej.trim()} data-testid="acts-reject-go" onClick={async () => { if (await run({ op: 'reject', id: c.req!.id, note: rej })) setRej(null); }}>{t('确定不采纳', 'Decline')}</button>
              <button className="btn-line sm" onClick={() => setRej(null)}>{t('取消', 'Cancel')}</button>
            </span>
          )}
        </div>
      )}
      {!c.req && c.last && (
        <div style={{ marginTop: 6, fontSize: 12, color: c.last.status === 'rejected' ? '#b91c1c' : 'var(--text2)' }} data-testid="acts-last" data-status={c.last.status}>
          {c.last.status === 'rejected'
            ? t(`上一次申请（${c.last.by} · ${day(c.last.at)}）没有采纳 · ${c.last.decidedBy} · ${day(c.last.decidedAt)}：${c.last.note}`, `Last request (${c.last.by} · ${day(c.last.at)}) was declined · ${c.last.decidedBy} · ${day(c.last.decidedAt)}: ${c.last.note}`)
            : t(`上一次申请（${c.last.by} · ${day(c.last.at)}）已采纳 · ${c.last.decidedBy} · ${day(c.last.decidedAt)}`, `Last request (${c.last.by} · ${day(c.last.at)}) was adopted · ${c.last.decidedBy} · ${day(c.last.decidedAt)}`)}
        </div>
      )}
      {/* 动作(PM 8 个;工程师 6 个) */}
      <div style={{ marginTop: 10 }} data-testid="acts-rows">
        {data.rules.acts.map((a, i) => (
          <div key={i} className="acts-row" data-testid="acts-row" data-level={c.acts[i]}>
            <span style={{ fontSize: 13 }}><span className="tnum" style={{ color: 'var(--text2)', marginRight: 6 }}>{i + 1}.</span>{lang === 'zh' ? a.zh : a.en || a.zh}</span>
            {p.canEdit
              ? <span className="acts-btns">
                  {ACT_LEVELS.map((l, k) => (
                    <button key={k} className={`chip${c.acts[i] === k ? ' active' : ''}`} disabled={busy} data-testid={`acts-btn-${i + 1}-${k}`}
                      onClick={() => { if (c.acts[i] !== k) run({ op: 'set', user, ...key, act: i + 1, level: k }); }}>{k} {lang === 'zh' ? l[0] : l[1]}</button>
                  ))}
                </span>
              : <span className="badge" data-testid={`acts-ro-${i + 1}`} style={c.acts[i] === 3 ? { background: '#e6f2ec', color: '#0f6a48' } : c.acts[i] === 2 ? { background: '#fbf0dc', color: '#a8690b' } : { background: '#f1efea', color: '#5b564c' }}>
                  {c.acts[i]} {lang === 'zh' ? ACT_LEVELS[c.acts[i]][0] : ACT_LEVELS[c.acts[i]][1]}</span>}
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 8 }} data-testid="acts-rules-text">
        {rulesHint ? t(rulesHint[0], rulesHint[1]) : t('规则（可在规则设置里改）：', 'Rules (editable in Rules): ')}{rulesText(data.rules, lang, field === 'biz')}
        {' '}{t('等级只有 PD / BD 点「采纳」才改；系统不自动升级，也不自动降级。', 'A level changes only when PD / BD click “Adopt”; nothing is upgraded or downgraded automatically.')}
      </div>
    </div>
  );
}

/* 「每周带教」页签里:这个人各业务的动作明细 */
export function PersonActs({ user, onLevel }: { user: string; onLevel?: () => void }) {
  const { lang, t } = useLang();
  const { trainBiz } = useStore();
  const { data, act } = useSkill();
  const [biz, setBiz] = useState('');
  const p = data?.people[user];
  if (!data || !p) return null;
  /* REQ-086:7 个业务 + PD / BD 加的(停用了的只在有明细时出现) */
  const BIZ = bizList(trainBiz).filter((b) => !b.off || p.cells[b.key]);
  const first = BIZ.find((b) => p.cells[b.key]?.suggest) || BIZ.find((b) => p.cells[b.key] && hasActs(p.cells[b.key].acts)) || BIZ[0];
  const cur = biz || first.key;
  return (
    <div className="panel" style={{ padding: '14px 16px' }} data-testid="coach-acts" id="coach-acts">
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
        <b style={{ fontSize: 14, color: 'var(--navy900)' }}>{t('动作明细 · 升级的依据', 'Action details · the basis for an upgrade')}</b>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('每个业务 8 个动作，点一下切换等级。达到条件时出现「建议」；带教人可以申请，PD / BD 采纳后等级才变。', '8 actions per service — click to set a level. A suggestion appears when a condition is met; the mentor can request it and the level changes once PD / BD adopt it.')}</span>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0 12px' }} data-testid="acts-biz">
        {BIZ.map((b) => {
          const c = p.cells[b.key];
          return (
            <button key={b.key} className={`chip${cur === b.key ? ' active' : ''}`} data-testid={`acts-biz-${b.key}`} data-suggest={c?.suggest ?? ''} data-req={c?.req ? '1' : '0'} onClick={() => setBiz(b.key)}>
              {lang === 'zh' ? b.zh : b.en} · {lvName(p.levels[b.key] || 0, lang)}{c?.req ? ` · ${t('已申请', 'requested')}` : c?.suggest ? ` · ↑ ${lvName(c.suggest, lang)}` : c && hasActs(c.acts) ? ` · ${t('有明细', 'details')}` : ''}
            </button>
          );
        })}
      </div>
      <ActsPanel data={data} act={act} user={user} biz={cur} onLevel={onLevel} />
    </div>
  );
}

/* 「我的培训」:自己的动作明细(只读;没有填过的业务不显示) */
export function MyActs() {
  const { lang, t } = useLang();
  const { me, trainBiz } = useStore();
  const { data, act } = useSkill();
  const p = data?.people[me.name];
  if (!data || !p) return null;
  const bizs = bizList(trainBiz).filter((b) => p.cells[b.key] && hasActs(p.cells[b.key].acts));
  if (!bizs.length) return null;
  return (
    <div className="panel" style={{ padding: '14px 16px' }} data-testid="my-acts">
      <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy900)' }}>{t('我的动作明细', 'My action details')}
        <span style={{ fontWeight: 400, fontSize: 12, color: 'var(--text2)', marginLeft: 8 }}>{t('由带教人填 · 只读', 'Set by your mentor · read-only')}</span></div>
      {bizs.map((b) => (
        <div key={b.key} style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--row-line)' }} data-testid="my-acts-biz" data-biz={b.key}>
          <ActsPanel data={data} act={act} user={me.name} biz={b.key} />
        </div>
      ))}
      <div style={{ display: 'none' }}>{lang}</div>
    </div>
  );
}

/* 规则设置 → 每周带教:8 个动作的文字、升级建议的条件 */
export function SkillRulesPanel() {
  const { setToast } = useStore();
  const { t } = useLang();
  const { data, act } = useSkill();
  const [v, setV] = useState<SkillRules>(DEFAULT_SKILL_RULES);
  const [busy, setBusy] = useState(false);
  const rules = data?.rules;
  useEffect(() => { if (rules) setV(rules); }, [rules]);
  if (!data || !rules) return null;
  const dirty = JSON.stringify(v) !== JSON.stringify(rules);
  const num = (k: 'aware' | 'assist' | 'indepFull' | 'indepRest', min: number, max: number) => (
    <input type="number" min={min} max={max} className="in sm" style={{ width: 64 }} value={v[k]} data-testid={`skill-rule-${k}`} onChange={(e) => setV({ ...v, [k]: Math.round(Number(e.target.value) || 0) })} />
  );
  const setAct = (i: number, k: 'zh' | 'en', x: string) => setV({ ...v, acts: v.acts.map((a, j) => (j === i ? { ...a, [k]: x } : a)) });
  async function save() {
    setBusy(true);
    const r = await act({ op: 'rules', rules: v });
    setBusy(false);
    setToast(r.ok ? t('动作明细的规则已保存', 'Action-detail rules saved') : `⚠ ${r.error}`);
  }
  const row: React.CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, marginTop: 6 };
  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="skill-rules">
      <div className="panel-title" style={{ fontSize: 14 }}>{t('能力矩阵 · 8 个动作与升级建议', 'Competency matrix · 8 actions and upgrade suggestions')}</div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>{t('7 个业务共用这一套动作。动作的等级：0 未做过 / 1 看过 / 2 指导下做 / 3 独立做。达到下面的条件时系统给出「建议」，PD / BD 点「采纳」才改等级；「可带教」不出建议。',
        'All 7 services share these actions. Action levels: 0 never done / 1 watched / 2 with guidance / 3 on their own. When a condition below is met the system suggests a level; it changes only when PD / BD adopt it. “Can mentor” is never suggested.')}</div>
      {v.acts.map((a, i) => (
        <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5 }}>
          <span className="tnum" style={{ width: 18, color: 'var(--text2)', fontSize: 12.5 }}>{i + 1}.</span>
          <input className="in sm" style={{ flex: 1, minWidth: 0 }} value={a.zh} maxLength={ACT_TEXT_MAX} data-testid={`skill-act-zh-${i + 1}`} onChange={(e) => setAct(i, 'zh', e.target.value)} />
          <input className="in sm" style={{ flex: 1, minWidth: 0 }} value={a.en} maxLength={ACT_TEXT_MAX * 2} placeholder="English" data-testid={`skill-act-en-${i + 1}`} onChange={(e) => setAct(i, 'en', e.target.value)} />
        </div>
      ))}
      <div style={{ ...row, marginTop: 14 }}>{t(`${ACT_N} 个动作都 ≥`, `All ${ACT_N} actions ≥`)} {num('aware', 1, 3)} → <b>{t('建议「了解」', 'suggest “Aware”')}</b></div>
      <div style={row}>{t(`${ACT_N} 个动作都 ≥`, `All ${ACT_N} actions ≥`)} {num('assist', 1, 3)} → <b>{t('建议「可协助」', 'suggest “Can assist”')}</b></div>
      <div style={row}>{t('至少', 'At least')} {num('indepFull', 1, ACT_N)} {t('个到 3（独立做），其余 ≥', 'at 3 (on their own) and the rest ≥')} {num('indepRest', 1, 3)} → <b>{t('建议「可独立」', 'suggest “Independent”')}</b></div>
      <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
        <button className="btn-navy" data-testid="skill-rules-save" disabled={busy || !dirty} onClick={save}>{t('保存', 'Save')}</button>
        <button className="btn-line" disabled={busy} onClick={() => setV(DEFAULT_SKILL_RULES)} data-testid="skill-rules-default">{t('载入出厂默认', 'Load defaults')}</button>
      </div>
    </div>
  );
}
