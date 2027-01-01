'use client';

/* ===== REQ-069 · 团队培训规划(和「新人培训」并列)=====
   两块,结构一样:深圳制作团队(负责人 FW,进展按组)、新加坡 PM 团队(负责人 JM,进展按人)。
   每块:顶部的数(本季度的值和目标)→ ① 要求 → ② 本季度计划 → ③ 进展 → ④ 每月反馈。
   REQ-101 起这一页只给 PD / BD(含 FW):看两块、提要求都是他们;别人以前提的要求留着。回复、排计划、标已完成、交反馈只有这一块的负责人(按钮只给负责人,接口同样判,别人 403)。
   数据从 /api/team-training 拿,操作 POST 同一个接口。
   REQ-099:① 新加坡那一块多「系统汇总」的要求(同一个模块在 N 个或更多人的个人计划 / 待补训里、都还没过关);
   ② 排计划时多两个选填:对应的模块、教材(知识库文档;选了模块默认带出模块的教材),列表里显示、可以点过去;
   ③ 「进展」里新加坡那一块的人名可以点到他的成长档案(能打开他档案的人才能点)。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useGone, useStore, useWho } from '../store';
import {
  ALL, BLOCKS, METRICS, REQ_STATUS, audienceText, blockName, monthLabel, monthsOfQuarter, planWhen, quarterLabel, shiftMonth, shiftQuarter,
  type Block, type FbState, type Member, type MetricKey, type TpAlert, type TpBriefing, type TpFeedback, type TpPlan, type TpRequest, type TpRules, type TpTodo,
} from '@/lib/teamTrain';
import { AUTO_BY, autoText, docsOfMods, modLabel, parseRef, type Lib099 } from '@/lib/team099';

interface BlockView {
  owner: string; ownerOff: boolean; members: Member[];
  requests: (TpRequest & { over: number; due: string })[];
  plans: TpPlan[];
  progress: (Member & { expected: number; attended: number })[];
  planDone: number; planTotal: number;
  feedback: { month: string; due: string; state: FbState; fb: TpFeedback | null }[];
  metrics: { key: MetricKey; value: number | null; target: number | null; met: boolean | null }[];
  brief: { quarter: string; due: boolean; done: TpBriefing | null };
}
export interface TpBundle {
  me: { name: string; admin: boolean; owns: Block[] };
  rules: TpRules; since: string; today: string; quarter: string; curQuarter: string; people: string[];
  train: Record<string, { status: string; week: number; weeks: number; aware: number; pmLevel: string }>;
  users: { name: string; role: string }[];
  blocks: Record<Block, BlockView>; alerts: TpAlert[]; todos: TpTodo[]; result?: unknown;
  lib?: Lib099;   // REQ-099:模块库(管理 + 技能)、知识库文档的标题
}
export async function tpAct(body: Record<string, unknown>): Promise<{ ok: true; data: TpBundle } | { ok: false; error: string }> {
  const r = await fetch('/api/team-training', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, error: '网络错误 / Network error' };
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, data: j as TpBundle } : { ok: false, error: (j as { error?: string }).error || '操作失败 / Failed' };
}

const GREEN = '#0f6a48', RED = '#98342b', AMBER = '#a8690b';
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '9px 12px', fontSize: 12.5, borderTop: '1px solid var(--row-line)', verticalAlign: 'top' };
const head: React.CSSProperties = { flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' };
const off = (dis: boolean): React.CSSProperties | undefined => (dis ? { opacity: 0.45, cursor: 'not-allowed' } : undefined);
const md = (iso: string) => `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}`;
const dayOf = (ms: number) => { const d = new Date(ms); return `${d.getMonth() + 1}/${d.getDate()}`; };

/* 对象 / 参加的人:一排可点的标签(全员 = 一个单独的标签) */
function Picker({ members, value, onChange, all, testid }: { members: Member[]; value: string[]; onChange: (v: string[]) => void; all?: boolean; testid: string }) {
  const { lang, t } = useLang();
  const isAll = value.includes(ALL);
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} data-testid={testid}>
      {all && <button type="button" className={`chip ${isAll ? 'active' : ''}`} data-testid="pick" data-id={ALL} data-on={isAll ? '1' : '0'} onClick={() => onChange(isAll ? [] : [ALL])}>{t('全员', 'Everyone')}</button>}
      {members.map((m) => {
        const on = !isAll && value.includes(m.id);
        return <button type="button" key={m.id} className={`chip ${on ? 'active' : ''}`} data-testid="pick" data-id={m.id} data-on={on ? '1' : '0'} style={isAll ? { opacity: 0.5 } : undefined}
          onClick={() => onChange(on ? value.filter((x) => x !== m.id) : [...value.filter((x) => x !== ALL), m.id])}>{lang === 'zh' ? m.zh : m.en}</button>;
      })}
    </div>
  );
}

/* 计划一行的表单(新加 / 修改 / 回复时排进计划) */
interface PlanDraft { month: string; week: number; content: string; audience: string[]; note: string; mods: string[]; docs: string[] }
const NO_LIB: Lib099 = { mods: [], docs: [] };
/* REQ-099:一场挂的模块和教材(列表里、成长档案里都这样画;可以点过去) */
export function SessionTags({ mods, docs, lib }: { mods: string[]; docs: string[]; lib: Lib099 }) {
  const { lang, t } = useLang();
  const { setView } = useStore();
  if (!mods.length && !docs.length) return null;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, alignItems: 'center' }} data-testid="tp-tags">
      {mods.map((ref) => {
        const p = parseRef(ref);
        return <button type="button" key={ref} className="badge" data-testid="tp-tag-mod" data-ref={ref} title={t('打开模块', 'Open the module')} style={{ background: '#e8eff9', color: '#2F6FB0', cursor: 'pointer', border: 'none' }}
          onClick={() => setView({ name: 'training', sub: p?.kind === 'mod' ? `mods:${p.id}` : 'mods' })}>{modLabel(lib.mods, ref, lang)}</button>;
      })}
      {docs.map((id) => {
        const doc = lib.docs.find((x) => x.id === id);
        return <button type="button" key={id} data-testid="tp-tag-doc" data-doc={id} title={t('打开这篇文档', 'Open this document')} style={{ fontSize: 11.5, color: 'var(--info)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          onClick={() => setView({ name: 'knowledge', sub: `doc:${id}` })}>📄 {doc ? doc.title : t('(文档已删除)', '(document deleted)')}</button>;
      })}
    </div>
  );
}
function PlanFields({ d, set, months, members, noContent, lib }: { d: PlanDraft; set: (d: PlanDraft) => void; months: string[]; members: Member[]; noContent?: boolean; lib: Lib099 }) {
  const { lang, t } = useLang();
  /* 可以选的模块:没停用的 + 这一场已经挂着的;点一下选 / 取消。新选一个模块时,把它挂的教材一起带出来(可以再去掉) */
  const pickable = lib.mods.filter((m) => !m.off || d.mods.includes(m.ref));
  const toggleMod = (ref: string) => {
    if (d.mods.includes(ref)) { set({ ...d, mods: d.mods.filter((x) => x !== ref) }); return; }
    set({ ...d, mods: [...d.mods, ref], docs: [...new Set([...d.docs, ...docsOfMods(lib.mods, [ref])])] });
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="plan-fields">
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="in sm" value={d.month} onChange={(e) => set({ ...d, month: e.target.value })} data-testid="plan-month">
          {months.map((m) => <option key={m} value={m}>{monthLabel(m, lang, true)}</option>)}
        </select>
        <select className="in sm" value={d.week} onChange={(e) => set({ ...d, week: Number(e.target.value) })} data-testid="plan-week">
          <option value={0}>{t('整月(不定周)', 'Whole month')}</option>
          {[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{t(`第 ${w} 周`, `Week ${w}`)}</option>)}
        </select>
        {!noContent && <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={d.content} maxLength={300} onChange={(e) => set({ ...d, content: e.target.value })} placeholder={t('内容:例如 出图自查表的使用', 'Session, e.g. using the pre-output checklist')} data-testid="plan-content" />}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('对象', 'Audience')}</span>
        <Picker members={members} value={d.audience} onChange={(audience) => set({ ...d, audience })} all testid="plan-audience" />
        <input className="in sm" style={{ width: 200 }} value={d.note} maxLength={100} onChange={(e) => set({ ...d, note: e.target.value })} placeholder={t('补充(选填):如 各组长 + 骨干', 'Note (optional), e.g. team leads')} data-testid="plan-note" />
      </div>
      {/* REQ-099:对应的模块、教材(都是选填) */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="plan-mods">
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('对应的模块(选填)', 'Modules (optional)')}</span>
        {pickable.length === 0 && <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('模块库里还没有模块', 'The module library is empty')}</span>}
        {pickable.map((m) => {
          const on = d.mods.includes(m.ref);
          return <button type="button" key={m.ref} className={`chip ${on ? 'active' : ''}`} data-testid="plan-mod" data-ref={m.ref} data-on={on ? '1' : '0'} title={lang === 'zh' ? m.zh : m.en} style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => toggleMod(m.ref)}>{m.code}{m.off ? t('(已停用)', ' (disabled)') : ''}</button>;
        })}
        {d.mods.length > 0 && <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="plan-mods-text">{d.mods.map((r) => modLabel(lib.mods, r, lang)).join(lang === 'zh' ? '、' : ', ')}</span>}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="plan-docs">
        <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('教材(选填)', 'Materials (optional)')}</span>
        {d.docs.map((id) => (
          <span key={id} className="badge" data-testid="plan-doc" data-doc={id} style={{ background: '#f1efea', color: 'var(--text)' }}>
            {lib.docs.find((x) => x.id === id)?.title || t('(文档已删除)', '(document deleted)')}
            <button type="button" data-testid="plan-doc-del" title={t('去掉', 'Remove')} style={{ marginLeft: 6, border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text2)' }} onClick={() => set({ ...d, docs: d.docs.filter((x) => x !== id) })}>×</button>
          </span>
        ))}
        <select className="in sm" style={{ maxWidth: 260 }} value="" data-testid="plan-doc-add" onChange={(e) => { if (e.target.value) set({ ...d, docs: [...d.docs, e.target.value] }); }}>
          <option value="">{lib.docs.length ? t('＋ 从知识库选一篇', '＋ Add a knowledge-base document') : t('知识库里还没有文档', 'The knowledge base is empty')}</option>
          {lib.docs.filter((x) => !d.docs.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
        </select>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('选了模块会带出模块挂的教材,可以去掉', 'Choosing a module adds its materials; remove any you do not need')}</span>
      </div>
    </div>
  );
}

function BlockPanel({ b, block, run }: { b: TpBundle; block: Block; run: (body: Record<string, unknown>) => Promise<boolean> }) {
  const { lang, t } = useLang();
  const { go, setView, me, posLabel } = useStore();
  const v = b.blocks[block];
  const mine = b.me.owns.includes(block);
  const months = [...new Set([...monthsOfQuarter(b.quarter), ...monthsOfQuarter(shiftQuarter(b.quarter, 1))])];
  const defMonth = months.includes(b.today.slice(0, 7)) ? b.today.slice(0, 7) : months[0];
  const lib = b.lib || NO_LIB;
  const blank = (): PlanDraft => ({ month: defMonth, week: 0, content: '', audience: [], note: '', mods: [], docs: [] });
  const [text, setText] = useState('');
  const [replyId, setReplyId] = useState<number | null>(null);
  const [reply, setReply] = useState('');
  const [withPlan, setWithPlan] = useState(true);
  const [rp, setRp] = useState<PlanDraft>(blank);
  const [adding, setAdding] = useState(false);
  const [np, setNp] = useState<PlanDraft>(blank);
  const [editId, setEditId] = useState<number | null>(null);
  const [ep, setEp] = useState<PlanDraft>(blank);
  const [doneId, setDoneId] = useState<number | null>(null);
  const [att, setAtt] = useState<string[]>([]);
  const [fbMonth, setFbMonth] = useState<string | null>(null);
  const [fb, setFb] = useState({ did: '', effect: '', issues: '', next: '' });
  const owner = v.owner || t('还没指定', 'not set');
  /* REQ-088: 计划里「对象」「参加」是记录,账号已删除的人名字照旧,后面标「（已删除）」(新加坡这一块按账号;深圳按组,不受影响) */
  const who = useWho();
  const { gone } = useGone();
  const shown: Member[] = block === 'sg' ? [...v.members, ...[...gone].filter((n) => !v.members.some((m) => m.id === n)).map((n) => ({ id: n, zh: who(n), en: who(n) }))] : v.members;
  const name = (id: string) => { const m = shown.find((x) => x.id === id); return m ? (lang === 'zh' ? m.zh : m.en) : id; };
  const metric = (k: MetricKey) => METRICS[block].find((m) => m.key === k)!;
  const planOk = (d: PlanDraft, needContent = true) => d.audience.length > 0 && (!needContent || !!d.content.trim());
  const fbOk = !!(fb.did.trim() && fb.effect.trim() && fb.issues.trim() && fb.next.trim());

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="tp-block" data-block={block} data-mine={mine ? '1' : '0'}>
      {(!v.owner || v.ownerOff) && (
        <div className="panel" style={{ padding: '10px 16px', background: '#fbf0dc', color: AMBER, fontSize: 12.5 }} data-testid="tp-noowner">
          {v.ownerOff ? t(`负责人 ${v.owner} 的账号已经停用,或者不再是 PD / BD,现在没有人能回复要求、排计划、交反馈。`, `The owner's account (${v.owner}) is no longer active, or is no longer PD / BD, so nobody can reply to requests, plan sessions or submit feedback.`)
            : t('这一块还没指定负责人,所以现在没有人能回复要求、排计划、交反馈。', 'This team has no training owner yet, so nobody can reply to requests, plan sessions or submit feedback.')}
          {b.me.admin ? <button className="btn-line sm" style={{ marginLeft: 8 }} onClick={() => setView({ name: 'rules', sub: 'teamtrain' })} data-testid="tp-goto-rules">{t('去指定负责人 →', 'Set the owner →')}</button> : t(' 请 PD / BD 在「规则设置 · 团队培训」里指定。', ' Ask PD / BD to set one under Rules · Team training.')}
        </div>
      )}
      {/* 每季度第一周:向 WB 讲上季度进展和本季度计划(负责人的待办) */}
      {mine && v.brief.due && (
        <div className="panel" style={{ padding: '10px 16px', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', background: v.brief.done ? '#e6f2ec' : '#fbf3e6' }} data-testid="tp-brief" data-done={v.brief.done ? '1' : '0'}>
          <span style={{ fontSize: 12.5, color: v.brief.done ? GREEN : 'var(--navy900)' }}>
            {v.brief.done ? t(`${quarterLabel(v.brief.quarter, 'zh')}:已向 WB 讲过上季度进展和本季度计划(${dayOf(v.brief.done.at)})`, `${quarterLabel(v.brief.quarter, 'en')}: last quarter's progress and this quarter's plan presented to WB (${dayOf(v.brief.done.at)})`)
              : t(`${quarterLabel(v.brief.quarter, 'zh')}第一周:用 15 分钟向 WB 讲上季度进展和本季度计划`, `First week of ${quarterLabel(v.brief.quarter, 'en')}: take 15 minutes to present last quarter's progress and this quarter's plan to WB`)}
          </span>
          <div style={{ flex: 1 }} />
          {!v.brief.done && <button className="btn-navy sm" data-testid="tp-briefed" onClick={() => run({ op: 'briefed', block, quarter: v.brief.quarter })}>✓ {t('已讲', 'Done')}</button>}
        </div>
      )}

      {/* 顶部的数 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }} data-testid="tp-tiles">
        {v.metrics.map((m) => {
          const def = metric(m.key);
          const unit = lang === 'zh' ? def.unitZh : def.unitEn;
          return (
            <div key={m.key} className="panel" style={{ padding: '14px 18px' }} data-testid="tp-tile" data-key={m.key} data-met={m.met === null ? '' : m.met ? '1' : '0'}>
              <div style={{ fontSize: 12, color: 'var(--text2)' }}>{lang === 'zh' ? def.zh : def.en} · {quarterLabel(b.quarter, lang)}</div>
              <div style={{ fontSize: 26, fontWeight: 700, margin: '4px 0', color: m.met === false ? RED : m.met ? GREEN : 'var(--navy900)' }} className="tnum" data-testid="tp-tile-value">
                {m.value === null ? '—' : m.value}{m.value !== null && unit ? <span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>{unit}</span> : null}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="tp-tile-target">
                {m.target === null ? t('目标:PD / BD 还没填', 'Target: not set by PD / BD yet') : `${t('目标', 'Target')} ${def.op === '<=' ? '≤' : '≥'} ${m.target}${unit === '%' ? '%' : ''}`}
                {m.value === null && (m.key === 'quality' ? t(' · 这个季度还没有算得出质量分的 PM', ' · no PM has a quality score this quarter yet') : t(' · 这个季度还没有出图记录', ' · no outputs recorded this quarter'))}
              </div>
            </div>
          );
        })}
        <div className="panel" style={{ padding: '14px 18px' }} data-testid="tp-tile" data-key="plan">
          <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('计划完成', 'Plan completed')} · {quarterLabel(b.quarter, lang)}</div>
          <div style={{ fontSize: 26, fontWeight: 700, margin: '4px 0', color: 'var(--navy900)' }} className="tnum" data-testid="tp-tile-value">{v.planDone} / {v.planTotal}<span style={{ fontSize: 13, fontWeight: 500, marginLeft: 4 }}>{t('场', 'sessions')}</span></div>
          <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`负责人 ${owner}`, `Owner: ${owner}`)}</div>
        </div>
      </div>

      {/* ① 要求 */}
      <div className="panel clip" data-testid="tp-requests">
        <div className="panel-head" style={head}>
          <span className="panel-title">{t('① 要求', '① Requests')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`PD / BD 可以提;负责人 ${b.rules.replyDays} 个工作日内回复`, `PD / BD can raise one; the owner replies within ${b.rules.replyDays} working days`)}</span>
          {block === 'sg' && <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="tp-auto-hint">· {t(`同一个模块在 ${b.rules.autoMin} 个或更多人的个人计划 / 待补训里、都还没过关时,系统会自动汇总成一条要求`, `When ${b.rules.autoMin} or more people have the same unpassed module in their personal plan or remedial queue, the system raises a request automatically`)}</span>}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
            <thead><tr><th style={th}>{t('谁提的', 'From')}</th><th style={th}>{t('要求', 'Request')}</th><th style={th}>{t('日期', 'Date')}</th><th style={th}>{t('状态', 'Status')}</th><th style={th}>{t(`${owner} 的回复`, `Reply from ${owner}`)}</th><th style={th} /></tr></thead>
            <tbody>
              {v.requests.length === 0 && <tr><td style={{ ...td, color: 'var(--text2)' }} colSpan={6} data-testid="tp-req-empty">{t('还没有要求。', 'No requests yet.')}</td></tr>}
              {v.requests.map((r) => {
                const s = REQ_STATUS[r.status as 'open' | 'planned' | 'done'];
                const plan = r.planId ? v.plans.find((p) => p.id === r.planId) : null;
                return (
                  <React.Fragment key={r.id}>
                    <tr data-testid="tp-req" data-id={r.id} data-status={r.status} data-by={r.by} data-over={r.over} data-auto={r.auto ? '1' : '0'} data-mod={r.auto ? (r.mods || [])[0] || '' : ''} data-people={r.auto ? (r.people || []).join('|') : ''}>
                      <td style={{ ...td, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.auto ? <span className="badge" data-testid="tp-req-auto" style={{ background: '#e8eff9', color: '#2F6FB0', fontWeight: 700 }}>{t(AUTO_BY, 'System summary')}</span> : r.by}</td>
                      <td style={{ ...td, minWidth: 220 }} data-testid="tp-req-content">
                        {r.auto && (r.mods || []).length ? (() => { const x = autoText(lib.mods, r.mods![0], r.people || []); return lang === 'zh' ? x.zh : x.en; })() : r.content}
                        {r.auto && <SessionTags mods={r.mods || []} docs={[]} lib={lib} />}
                      </td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>{dayOf(r.at)}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap' }}>
                        <span className="badge" data-testid="tp-req-status" style={{ background: s.bg, color: s.fg, fontWeight: 600 }}>{lang === 'zh' ? s.zh : s.en}</span>
                        {r.status === 'open' && (r.over > 0
                          ? <div style={{ fontSize: 11.5, color: RED, marginTop: 3 }} data-testid="tp-req-over">{t(`已超 ${r.over} 个工作日`, `${r.over} working day(s) overdue`)}</div>
                          : <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 3 }}>{t(`${md(r.due)} 前回复`, `reply by ${md(r.due)}`)}</div>)}
                      </td>
                      <td style={{ ...td, minWidth: 200 }} data-testid="tp-req-reply">{r.reply || '—'}{plan ? <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>{t(`排在 ${planWhen(plan, 'zh')}`, `Planned for ${planWhen(plan, 'en')}`)}</div> : null}</td>
                      <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                        {mine && r.status === 'open' && <button className="btn-navy sm" data-testid="tp-reply" onClick={() => {
                          setReplyId(replyId === r.id ? null : r.id); setReply(''); setWithPlan(true);
                          /* REQ-099:系统汇总的 —— 对象、模块、教材先带上那几个人、那个模块和它挂的教材(可以改) */
                          setRp(r.auto ? { ...blank(), content: (r.mods || []).map((x) => modLabel(lib.mods, x, lang)).join(lang === 'zh' ? '、' : ', '), audience: (r.people || []).filter((n) => v.members.some((m) => m.id === n)), mods: r.mods || [], docs: docsOfMods(lib.mods, r.mods || []) }
                            : { ...blank(), content: r.content.slice(0, 300) });
                        }}>{replyId === r.id ? t('收起', 'Close') : t('回复', 'Reply')}</button>}
                        {r.by === b.me.name && r.status === 'open' && <button className="btn-line sm" style={{ marginLeft: 6 }} data-testid="tp-withdraw" onClick={() => { if (confirm(t('撤回这条要求?', 'Withdraw this request?'))) run({ op: 'withdraw', id: r.id }); }}>{t('撤回', 'Withdraw')}</button>}
                      </td>
                    </tr>
                    {replyId === r.id && (
                      <tr><td colSpan={6} style={{ ...td, background: '#faf9f6' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="tp-reply-form">
                          <input className="in sm" value={reply} maxLength={1000} onChange={(e) => setReply(e.target.value)} placeholder={t('回复:例如 排进 12 月第 2 周', 'Reply, e.g. planned for week 2 of December')} data-testid="tp-reply-text" />
                          <label style={{ fontSize: 12.5, display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}>
                            <input type="checkbox" checked={withPlan} onChange={(e) => setWithPlan(e.target.checked)} data-testid="tp-reply-plan" />{t('排进计划(下面「② 本季度计划」自动多一行)', 'Add to the plan (a row is added under “② Plan” below)')}
                          </label>
                          {withPlan && <PlanFields d={rp} set={setRp} months={months} members={v.members} lib={lib} />}
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                            {(() => { const dis = !reply.trim() || (withPlan && !planOk(rp)); return (
                              <button className="btn-navy sm" disabled={dis} style={off(dis)} data-testid="tp-reply-ok"
                                onClick={async () => { if (await run({ op: 'reply', id: r.id, reply, ...(withPlan ? { plan: rp } : {}) })) setReplyId(null); }}>{withPlan ? t('回复并排进计划', 'Reply and plan') : t('只回复(不排进计划 → 已完成)', 'Reply only (not planned → done)')}</button>
                            ); })()}
                            {withPlan && !rp.audience.length && <span style={{ fontSize: 11.5, color: RED }}>{t('请选对象', 'Choose the audience')}</span>}
                          </div>
                        </div>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 8, padding: '12px 18px', borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }}>
          <input className="in sm" style={{ flex: 1, minWidth: 260 }} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} data-testid="tp-req-text"
            placeholder={block === 'sz' ? t(`给 ${owner} 提一条要求(针对制作):例如 收到意见清单后先复述理解,再开始改`, `Raise a request for ${owner} (about production), e.g. repeat back the comment list before starting`) : t(`给 ${owner} 提一条要求(针对 PM):例如 交代时把角度编号写清楚`, `Raise a request for ${owner} (about the PMs), e.g. state view numbers clearly when briefing`)} />
          <button className="btn-navy sm" disabled={!text.trim()} style={off(!text.trim())} data-testid="tp-req-add" onClick={async () => { if (await run({ op: 'request', block, content: text })) setText(''); }}>{t('提要求', 'Raise request')}</button>
        </div>
      </div>

      {/* ② 本季度计划 */}
      <div className="panel clip" data-testid="tp-plans">
        <div className="panel-head" style={head}>
          <span className="panel-title">{t('② 计划', '② Plan')} · {quarterLabel(b.quarter, lang)}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('负责人排;每场做完标「已完成」并选谁参加了', 'Set by the owner; mark each session done and choose who attended')}</span>
          <div style={{ flex: 1 }} />
          <b className="tnum" style={{ fontSize: 12.5 }} data-testid="tp-plan-count">{v.planDone} / {v.planTotal}</b>
          {mine && !adding && <button className="btn-line sm" data-testid="tp-plan-add" onClick={() => { setNp(blank()); setAdding(true); }}>＋ {t('加一场', 'Add a session')}</button>}
        </div>
        {adding && (
          <div style={{ padding: '12px 18px', background: '#faf9f6', display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="tp-plan-form">
            <PlanFields d={np} set={setNp} months={months} members={v.members} lib={lib} />
            <div style={{ display: 'flex', gap: 6 }}>
              <button className="btn-navy sm" disabled={!planOk(np)} style={off(!planOk(np))} data-testid="tp-plan-save" onClick={async () => { if (await run({ op: 'planAdd', block, ...np })) setAdding(false); }}>{t('保存', 'Save')}</button>
              <button className="btn-line sm" onClick={() => setAdding(false)}>{t('取消', 'Cancel')}</button>
            </div>
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 720 }}>
            <thead><tr><th style={th}>{t('时间', 'When')}</th><th style={th}>{t('内容', 'Session')}</th><th style={th}>{t('对象', 'Audience')}</th><th style={th}>{t('状态', 'Status')}</th><th style={th} /></tr></thead>
            <tbody>
              {v.plans.length === 0 && <tr><td style={{ ...td, color: 'var(--text2)' }} colSpan={5} data-testid="tp-plan-empty">{t('这个季度还没有排计划。', 'Nothing planned for this quarter yet.')}</td></tr>}
              {v.plans.map((p) => (
                <React.Fragment key={p.id}>
                  <tr data-testid="tp-plan" data-id={p.id} data-status={p.status} data-from={p.requestId || ''}>
                    <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 600 }}>{planWhen(p, lang)}</td>
                    <td style={{ ...td, minWidth: 220 }}>{p.content}{p.requestId ? <span style={{ fontSize: 11.5, color: 'var(--text2)' }}> · {v.requests.find((r) => r.id === p.requestId)?.auto ? t('来自系统汇总', 'from a system summary') : t('来自要求', 'from a request')}</span> : null}
                      <SessionTags mods={p.mods || []} docs={p.docs || []} lib={lib} />
                    </td>
                    <td style={td} data-testid="tp-plan-audience">{audienceText(p, shown, lang)}</td>
                    <td style={{ ...td, minWidth: 150 }}>
                      {p.status === 'done'
                        ? <><span className="badge" style={{ background: '#e6f2ec', color: GREEN, fontWeight: 600 }}>✓ {t('已完成', 'Done')}</span><div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 3 }} data-testid="tp-plan-attended">{t('参加:', 'Attended: ')}{p.attended.map(name).join(lang === 'zh' ? '、' : ', ')}</div></>
                        : <span className="badge" style={{ background: '#f1efea', color: '#5b564c' }}>{t('未开始', 'Not started')}</span>}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap', textAlign: 'right' }}>
                      {mine && p.status !== 'done' && <button className="btn-navy sm" data-testid="tp-plan-done" onClick={() => { setDoneId(doneId === p.id ? null : p.id); setAtt(p.audience.includes(ALL) ? v.members.map((m) => m.id) : p.audience); setEditId(null); }}>{t('标已完成', 'Mark done')}</button>}
                      {mine && p.status === 'done' && <button className="btn-line sm" data-testid="tp-plan-reopen" onClick={() => run({ op: 'planReopen', id: p.id })}>{t('改回未开始', 'Reopen')}</button>}
                      {mine && <button className="btn-line sm" style={{ marginLeft: 6 }} data-testid="tp-plan-edit" onClick={() => { setEditId(editId === p.id ? null : p.id); setEp({ month: p.month, week: p.week, content: p.content, audience: p.audience, note: p.note, mods: p.mods || [], docs: p.docs || [] }); setDoneId(null); }}>{t('改', 'Edit')}</button>}
                      {mine && (!p.requestId || v.requests.find((r) => r.id === p.requestId)?.auto) && <button className="btn-line sm danger" style={{ marginLeft: 6 }} data-testid="tp-plan-del" onClick={() => { if (confirm(t('删掉这一场?', 'Delete this session?'))) run({ op: 'planDelete', id: p.id }); }}>{t('删', 'Delete')}</button>}
                    </td>
                  </tr>
                  {doneId === p.id && (
                    <tr><td colSpan={5} style={{ ...td, background: '#faf9f6' }}>
                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }} data-testid="tp-done-form">
                        <span style={{ fontSize: 12.5 }}>{block === 'sz' ? t('哪几个组参加了:', 'Groups that attended:') : t('谁参加了:', 'Who attended:')}</span>
                        <Picker members={p.audience.includes(ALL) ? v.members : v.members.filter((m) => p.audience.includes(m.id))} value={att} onChange={setAtt} testid="tp-attended" />
                        <button className="btn-navy sm" disabled={!att.length} style={off(!att.length)} data-testid="tp-done-ok" onClick={async () => { if (await run({ op: 'planDone', id: p.id, attended: att })) setDoneId(null); }}>{t('确定', 'Confirm')}</button>
                      </div>
                    </td></tr>
                  )}
                  {editId === p.id && (
                    <tr><td colSpan={5} style={{ ...td, background: '#faf9f6' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="tp-edit-form">
                        <PlanFields d={ep} set={setEp} months={[...new Set([p.month, ...months])].sort()} members={v.members} lib={lib} />
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button className="btn-navy sm" disabled={!planOk(ep)} style={off(!planOk(ep))} data-testid="tp-edit-ok" onClick={async () => { if (await run({ op: 'planEdit', id: p.id, ...ep })) setEditId(null); }}>{t('保存', 'Save')}</button>
                          <button className="btn-line sm" onClick={() => setEditId(null)}>{t('取消', 'Cancel')}</button>
                        </div>
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* ③ 进展 */}
      <div className="panel clip" data-testid="tp-progress">
        <div className="panel-head" style={head}>
          <span className="panel-title">{t('③ 进展', '③ Progress')} · {quarterLabel(b.quarter, lang)}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{block === 'sz' ? t('按组看(深圳同事没有平台账号,由负责人填每场哪几个组参加了)', 'By group (Shenzhen colleagues have no accounts; the owner records which groups attended)') : t('按人看;和「培训」里的过关记录连在一起', 'By person; linked to each PM\'s Training record')}</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: 10, padding: 14 }}>
          {v.progress.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('还没有人。', 'Nobody yet.')}</div>}
          {v.progress.map((m) => {
            const tr = block === 'sg' ? b.train[m.id] : undefined;
            const pct = m.expected ? Math.round((m.attended / m.expected) * 100) : 0;
            return (
              <div key={m.id} data-testid="tp-member" data-id={m.id} data-attended={m.attended} data-expected={m.expected} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }}>
                  {/* REQ-099:新加坡那一块的人名可以点 → 他的成长档案(能打开他档案的人:PD / BD、带教人、本人) */}
                  {tr ? <button type="button" data-testid="tp-member-name" title={t('打开成长档案', 'Open the growth profile')} style={{ font: 'inherit', color: 'inherit', background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline', textDecorationStyle: 'dotted', textUnderlineOffset: 3 }} onClick={() => setView({ name: 'profile', sub: m.id })}>{lang === 'zh' ? m.zh : m.en}</button> : (lang === 'zh' ? m.zh : m.en)}{m.size ? <span style={{ fontWeight: 400, color: 'var(--text2)' }}> · {t(`${m.size} 人`, `${m.size} people`)}</span> : null}</div>
                <div style={{ fontSize: 12.5, margin: '4px 0' }} data-testid="tp-member-count">{t(`已参加 ${m.attended} / ${m.expected} 场`, `Attended ${m.attended} / ${m.expected}`)}</div>
                <div style={{ height: 6, borderRadius: 3, background: '#f1efea', overflow: 'hidden' }}><div style={{ width: `${pct}%`, height: '100%', background: pct >= 100 ? GREEN : 'var(--navy900)' }} /></div>
                {tr && (
                  <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 6 }} data-testid="tp-member-train">
                    {tr.status === 'confirmed' ? t('新人培训:已转正', 'Training: confirmed') : tr.status === 'novice' ? t(`新人培训:第 ${tr.week} / ${tr.weeks} 周 · ${tr.aware} / 7 个业务到了解`, `Training: week ${tr.week} of ${tr.weeks} · ${tr.aware} / 7 services at Aware`) : tr.status === 'ended' ? t('新人培训:试用结束', 'Training: probation ended') : t(`${tr.aware} / 7 个业务到了解`, `${tr.aware} / 7 services at Aware`)}
                    {tr.pmLevel && posLabel(tr.pmLevel) ? ` · ${posLabel(tr.pmLevel)}` : ''}
                    <button className="btn-line sm" style={{ marginLeft: 6, padding: '1px 8px' }} data-testid="tp-member-profile" onClick={() => setView({ name: 'profile', sub: m.id })}>{t('看 →', 'Open →')}</button>
                    {/* REQ-080:每周带教的记录和趋势在「新人培训」里,这里不另外填(本人跳到自己的成长档案「关卡」;REQ-096 以前是「我的培训」)。
                        「看 →」= 这个人的成长档案(这一行只有 PD / BD、带教人、本人看得到,正好是能打开他档案的人) */}
                    <button className="btn-line sm" style={{ marginLeft: 6, padding: '1px 8px' }} data-testid="tp-member-coach"
                      onClick={() => setView(m.id === me.name ? { name: 'profile', sub: '#stages' } : { name: 'training', sub: `coach:${m.id}` })}>{t('每周带教 →', 'Weekly coaching →')}</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* ④ 每月反馈 */}
      <div className="panel clip" data-testid="tp-feedback">
        <div className="panel-head" style={head}>
          <span className="panel-title">{t('④ 每月反馈', '④ Monthly feedback')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`负责人每月 ${b.rules.feedbackDay} 号前交上个月的反馈:做了什么 · 效果(用上面的数)· 问题 · 下月计划;提交后只读`, `By the ${b.rules.feedbackDay}th of each month the owner submits last month's feedback: what was done · effect (use the numbers above) · issues · next month; read-only once submitted`)}</span>
        </div>
        {v.feedback.length === 0 && <div style={{ padding: 16, fontSize: 12.5, color: 'var(--text2)' }} data-testid="tp-fb-empty">{t(`${monthLabel(b.today.slice(0, 7), 'zh')}的反馈在 ${md(`${shiftMonth(b.today.slice(0, 7), 1)}-${String(b.rules.feedbackDay).padStart(2, '0')}`)} 前交;这个月过完以后这里会出现填写的地方。`, `Feedback for ${monthLabel(b.today.slice(0, 7), 'en')} is due by ${md(`${shiftMonth(b.today.slice(0, 7), 1)}-${String(b.rules.feedbackDay).padStart(2, '0')}`)}; the form appears here once the month has ended.`)}</div>}
        {v.feedback.map((f) => (
          <div key={f.month} data-testid="tp-fb" data-month={f.month} data-state={f.state} style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <b style={{ fontSize: 13.5, color: 'var(--navy900)' }}>{monthLabel(f.month, lang, true)}</b>
              {f.state === 'done' ? <span className="badge" style={{ background: '#e6f2ec', color: GREEN, fontWeight: 600 }}>✓ {t('已交', 'Submitted')}</span>
                : f.state === 'late' ? <span className="badge" style={{ background: '#fdecea', color: RED, fontWeight: 600 }} data-testid="tp-fb-late">{t(`未交 · 已过 ${md(f.due)}`, `Not submitted · was due ${md(f.due)}`)}</span>
                : <span className="badge" style={{ background: '#fbf0dc', color: AMBER, fontWeight: 600 }}>{t(`未交 · ${md(f.due)} 前`, `Not submitted · due ${md(f.due)}`)}</span>}
              {f.fb && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{f.fb.by} · {dayOf(f.fb.at)}</span>}
              <div style={{ flex: 1 }} />
              {mine && f.state !== 'done' && <button className="btn-navy sm" data-testid="tp-fb-open" onClick={() => { setFbMonth(fbMonth === f.month ? null : f.month); setFb({ did: '', effect: '', issues: '', next: '' }); }}>{fbMonth === f.month ? t('收起', 'Close') : t('填反馈', 'Write feedback')}</button>}
            </div>
            {f.fb && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '6px 16px', marginTop: 8, fontSize: 12.5 }} data-testid="tp-fb-body">
                {([['did', t('做了什么', 'What was done')], ['effect', t('效果', 'Effect')], ['issues', t('问题', 'Issues')], ['next', t('下月计划', 'Next month')]] as const).map(([k, label]) => (
                  <div key={k}><div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)' }}>{label}</div><div style={{ whiteSpace: 'pre-wrap' }}>{f.fb![k]}</div></div>
                ))}
              </div>
            )}
            {fbMonth === f.month && !f.fb && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10 }} data-testid="tp-fb-form">
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 8 }}>
                  {([['did', t('做了什么', 'What was done'), t('例如 后期调色 2 场', 'e.g. two colour-grading sessions')], ['effect', t('效果(引用上面的数)', 'Effect (use the numbers above)'), t('例如 内部查出错误数 3.1 → 2.4', 'e.g. internal errors 3.1 → 2.4')],
                    ['issues', t('问题', 'Issues'), t('例如 模型组没参加', 'e.g. the modelling group did not attend')], ['next', t('下月计划', 'Next month'), t('例如 补模型组一场', 'e.g. a catch-up session for modelling')]] as const).map(([k, label, ph]) => (
                    <label key={k} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text2)', fontWeight: 600 }}>{label}
                      <textarea className="in" style={{ minHeight: 70, fontSize: 12.5, fontFamily: 'inherit', fontWeight: 400 }} value={fb[k]} maxLength={2000} placeholder={ph} data-testid={`tp-fb-${k}`} onChange={(e) => setFb({ ...fb, [k]: e.target.value })} />
                    </label>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                  <button className="btn-navy sm" disabled={!fbOk} style={off(!fbOk)} data-testid="tp-fb-submit"
                    onClick={async () => { if (confirm(t('提交后不能再改,确定提交?', 'This cannot be changed after submitting. Submit?')) && await run({ op: 'feedback', block, month: f.month, ...fb })) setFbMonth(null); }}>{t('提交(提交后只读)', 'Submit (read-only afterwards)')}</button>
                  {!fbOk && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('4 栏都要填', 'All four fields are required')}</span>}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TeamTrainView() {
  const { lang, t } = useLang();
  const { view, setView, setToast } = useStore();
  const [b, setB] = useState<TpBundle | null>(null);
  const [err, setErr] = useState('');
  const [quarter, setQuarter] = useState('');
  const block: Block = view.sub === 'sg' ? 'sg' : 'sz';
  const load = useCallback(async (q: string) => {
    const r = await fetch(`/api/team-training${q ? `?quarter=${q}` : ''}`);
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || t('加载失败', 'Could not load')); return; }
    setB(await r.json());
  }, [t]);
  useEffect(() => { load(quarter); }, [load, quarter]);
  const run = async (body: Record<string, unknown>) => {
    const r = await tpAct({ ...body, viewQuarter: b?.quarter });
    if (!r.ok) { setToast(r.error); return false; }
    setB(r.data);
    return true;
  };
  if (err) return <div className="panel" style={{ padding: 30, color: 'var(--danger)' }}>{err}</div>;
  if (!b) return <div className="panel" style={{ padding: 34, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('加载中…', 'Loading…')}</div>;
  const mine = b.me.owns.includes(block);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="tp-page">
      <div className="panel" style={{ padding: '12px 16px', fontSize: 12.5, color: 'var(--text2)', lineHeight: 1.7 }}>
        {t('深圳和新加坡各有一块培训规划与进展,结构一样。流程是一个循环:别人提要求 → 负责人回复并排进计划 → 按计划培训 → 每月出反馈。每块顶部挂着这块培训要改善的数,反馈要用数说话。',
          'Shenzhen and Singapore each have a training plan with the same structure. It is a loop: someone raises a request → the owner replies and plans it → training runs to plan → monthly feedback. Each team\'s target numbers sit at the top, and feedback should speak in those numbers.')}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        {BLOCKS.map((x) => (
          <button key={x.key} className={`chip ${block === x.key ? 'active' : ''}`} style={{ padding: '8px 14px', fontSize: 13 }} data-testid="tp-tab" data-block={x.key} onClick={() => setView({ ...view, name: 'teamtrain', sub: x.key })}>
            {blockName(x.key, lang)} · {t('负责人', 'Owner')} {b.rules.owners[x.key] || t('未指定', 'not set')}
          </button>
        ))}
        <span className="badge" data-testid="tp-role" data-mine={mine ? '1' : '0'} style={{ background: mine ? '#e6f2ec' : 'var(--hover-bg)', color: mine ? GREEN : 'var(--text2)', fontWeight: 600 }}>
          {mine ? t('你是这一块的负责人', 'You are this team\'s training owner') : t('你可以提要求、看进展', 'You can raise requests and follow progress')}
        </span>
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" data-testid="tp-q-prev" onClick={() => setQuarter(shiftQuarter(b.quarter, -1))}>‹</button>
        <b style={{ fontSize: 13 }} data-testid="tp-quarter">{quarterLabel(b.quarter, lang)}{b.quarter === b.curQuarter ? t('(本季度)', ' (this quarter)') : ''}</b>
        <button className="btn-line sm" data-testid="tp-q-next" onClick={() => setQuarter(shiftQuarter(b.quarter, 1))}>›</button>
        {b.quarter !== b.curQuarter && <button className="btn-line sm" onClick={() => setQuarter('')}>{t('回到本季度', 'This quarter')}</button>}
        {b.me.admin && <button className="btn-line sm" data-testid="tp-rules" onClick={() => setView({ name: 'rules', sub: 'teamtrain' })}>⚙ {t('负责人、分组、期限、目标', 'Owners, groups, deadlines, targets')}</button>}
      </div>
      <BlockPanel key={`${block}-${b.quarter}`} b={b} block={block} run={run} />
      <div className="panel" style={{ padding: '12px 16px', fontSize: 12, color: 'var(--text2)', lineHeight: 1.8 }}>
        <div>· {t('这一页只有 PD / BD(含 FW)看得到、能提要求。PM、Sales 有要求,告诉 PD / BD,由他们在这里提;以前别人提的要求都留着。', 'This page is for PD / BD only, and only they can raise requests. PMs and Sales pass their requests to PD / BD, who raise them here; requests raised by others earlier are kept.')}</div>
        <div>· {t(`负责人超过 ${b.rules.replyDays} 个工作日没回复要求、或过了 ${b.rules.feedbackDay} 号没交反馈:出现在总览「风险与受阻」。`, `If the owner has not replied within ${b.rules.replyDays} working days, or feedback is not in by the ${b.rules.feedbackDay}th, it shows under Risks & blockers on the overview.`)}</div>
        <div>· {t('每季度第一周,两位负责人各用 15 分钟向 WB 讲上季度进展和本季度计划。', 'In the first week of each quarter, each owner takes 15 minutes to present last quarter\'s progress and this quarter\'s plan to WB.')}</div>
        <div>· {t('深圳的进展按组记,不按人;深圳同事不需要平台账号。', 'Shenzhen progress is recorded by group, not by person; Shenzhen colleagues do not need accounts.')}</div>
      </div>
    </div>
  );
}
