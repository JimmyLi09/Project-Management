'use client';

/* ===== REQ-062 · 新人培训页面的公共部分:数据类型、取数 / 提交、小组件 ===== */
import React, { useState } from 'react';
import type { TeamHint } from '@/lib/team099';
import type { K98Person } from '@/lib/kpi098';
import { useLang } from '@/lib/i18n';
import {
  LEVELS, STEP_KINDS, bizLabel, lvName, rubricResult, stageNo,
  type Assess, type PersonView, type PromoItem, type StageView, type StepView, type TrainConfig, type QuizInfo,
} from '@/lib/train';
import type { ProbAlert } from '@/lib/train068';
import type { ExtraItem, ExtraLate } from '@/lib/extra087';
import type { ModView, ModWaive } from '@/lib/mods091';
import type { PlanLate, PlanView } from '@/lib/plan092';
import type { CaseCfg, PlaceView } from '@/lib/place093';
import type { KbNodes, PosTextView, SideAll } from '@/lib/ladder094';
import type { FixBundle } from '@/lib/fix095';
import type { N100 } from '@/lib/notice100';
import type { EngBundle } from '@/lib/path107';
import type { PickTable } from '@/lib/picks108';
import { set100 } from '../../Notice100';
import { POS_LINES, lineOfPos, type PosLine } from '@/lib/pos085';

/* REQ-105:选职位的下拉,按线分两组(PM 线 / 工程师线)。只有一条线有职位时不分组 */
export function PosOptions({ positions }: { positions: { key: string; name: string; line?: unknown }[] }) {
  const { lang } = useLang();
  const groups = POS_LINES.map((l) => ({ l, list: positions.filter((p) => lineOfPos(p) === l.key) })).filter((g) => g.list.length);
  if (groups.length < 2) return <>{positions.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}</>;
  return <>{groups.map((g) => (
    <optgroup key={g.l.key} label={lang === 'zh' ? g.l.zh : g.l.en}>
      {g.list.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
    </optgroup>
  ))}</>;
}

export interface TUserLite { name: string; role: string; pmLevel?: string; eligible: boolean }
/* REQ-085:职位清单。key、名字谁都有;可当带教人、下一级、区间、谁在用、晋级条件填了没有只给 PD / BD(「管理职位」用) */
export type PromoState = 'unset' | 'nonext' | 'todo' | 'ok';
export interface PosInfo { key: string; name: string; mentor?: boolean; next?: string; builtin?: boolean; band?: { lo: number; hi: number } | null; users?: string[]; promo?: PromoState; line?: PosLine }
export interface Addable { name: string; role: string; position: string; pmLevel: string }
export interface QueueItem { user: string; kind: string; stage: string; key: string; id?: number; title: { zh: string; en: string }; at: number; project?: string; note?: string; ready?: boolean; self?: Record<string, string> | null }
export interface MatrixRow {
  name: string; role: string; position: string; pmLevel: string; mentor: string; noviceStart: number | null;
  levels: Record<string, number>; selected: string[]; noviceDone: boolean; assistCount: number; independentCount: number; overdueDays: number;
  teachHint: string[];
  exit: { status: string; week: number; weeks: number; overdueDays: number; aware: number; at: number | null } | null;   // REQ-068
  promo: { id: string; from: string; to: string; items: PromoItem[] } | null;
  /* REQ-085:没有晋级条件时显示什么(先选职位级别 / 还没设置 / 这个职位没有下一级);能不能「移出」 */
  promoState: PromoState; removable: boolean;
}
export interface LogRow { id: number; user: string; biz: string; from_level: number; to_level: number; source: string; reason: string; ref: string; at: number; by: string }
export interface Bundle {
  me: { name: string; role: string; pmLevel: string; admin: boolean; eligible: boolean; mentees: string[]; noviceStart: number | null; mentor: string; matrix: boolean; quiz: boolean; keys: boolean };
  gateOn: boolean;
  config: TrainConfig;
  /* REQ-068:各题库现在几题;到第 N 周还没出关的人(只给 PD / BD);已约的综合案例演练(谁打过分了) */
  bank: Record<string, number>;
  probation: ProbAlert[];
  /* REQ-087:额外培训内容 —— 我能管的人的(PD / BD:名单里所有人;带教人:带的人)、超过建议完成日期的、我自己的 */
  extras: ExtraItem[];
  extraLate: ExtraLate[];
  myExtras: ExtraItem[];
  /* REQ-092 个人计划:我能管的人的(现在的那一份 + 历史)、我自己的(只读)、定稿的计划里落后的项、我的计划定稿 / 被改动还没点「知道了」的那一条 */
  plans: Record<string, { cur: PlanView | null; past: PlanView[] }>;
  myPlan: { cur: PlanView | null; past: PlanView[] };
  planLate: PlanLate[];
  /* REQ-098:个人计划这一块多显示的 —— 每月改进项、「待补训」里来自 KPI / 改进项的模块(我能管的人的 + 我自己的) */
  k98?: { people: Record<string, K98Person>; mine: K98Person };
  t99?: Record<string, Record<string, TeamHint>>;   // REQ-099:过关检查时的提示 —— 人 → 管理模块 id → 他参加过的最近一场团队培训
  planable: string[];   // 能力矩阵里、还不在「在培训里的人」里的人:PD / BD 可以直接给他建计划(别人拿到的是空的)
  planNote: { plan: number; kind: 'final' | 'changed'; at: number; by: string; changes: { zh: string; en: string }[] } | null;
  /* REQ-093 入职定级:我能评估的人的五步 / 在职测评、我自己的、案例题库 + 评分细则(PD / BD 全的;带教人只有评分细则;别人是 null)、PD / BD 可以给谁做一次测评 */
  place: { rows: PlaceView[]; mine: PlaceView[]; cases: CaseCfg | null; can: string[] };
  notice100?: N100;   // REQ-100:管理案例题等我打分的、等我填结果的、我自己被打完分还没看的
  /* REQ-094:每个业务的关 2 / 3-1 / 3-2 建议同时修的管理模块、1 对 1 固定提问、本关案例(参考方案只有带教人、评审人、PD / BD 的数据里有);
     这些业务在知识库里的「关键节点」「特别要注意」(只有标题);晋级路线每个职位的 4 段说明(只给 PD / BD) */
  side: SideAll;
  kbNodes: Record<string, KbNodes>;
  posinfo: Record<string, PosTextView>;
  /* REQ-095:管理行为五项评分、补训(建议 / 已加)、补训对应表、「我的待办」里的补训提醒 */
  fix: FixBundle;
  /* REQ-096 成长档案:我能打开谁的档案;其中不在 people 里的人(没有关卡的在职 PM)的那一份 */
  profile: { names: string[]; more: PersonView[] };
  exitQueue: { user: string; id: number; kind: string; scored: string[]; need: number; mode: string; names: string[] }[];
  quizInfo: QuizInfo;
  warn: { noquiz: string[]; empty: string[] };
  mine: PersonView | null;
  /* REQ-083:自己 7 个业务的级别(只读)。原来 PM 在能力矩阵里看自己那一行,矩阵收回后放在「我的培训」;PD / BD 是 null(他们看矩阵) */
  myLevels: Record<string, number> | null;
  myProjects: Record<'shadow' | 'assist' | 'owner', { id: string; name: string; bizs: string[] }[]>;
  people: PersonView[];
  queue: QueueItem[];
  overdue: { user: string; stage: string; track: string; sid: string; title: { zh: string; en: string }; days: number; due: number | null }[];
  matrix: MatrixRow[] | null;
  log: LogRow[];
  assess: Assess[];
  courses: { attend: { course: string; lesson: string; user: string; status: string; at: number; by: string }[]; exams: Assess[]; autoLevels: Record<string, Record<string, number>> };
  /* REQ-091 模块库:我要修(或修过)的管理模块、出关前提是不是被 PD / BD 定成「算满足」、我的实操任务打分记录;
     技能模块的清单(只有定义,谁都看得到);管理模块挂的教材的标题;有人修过的模块(不能删)和「算满足 / 按实际算」的记录只给 PD / BD */
  myMods: ModView[];
  myWaive: ModWaive | null;
  myTasks: NonNullable<PersonView['exit']>['modules'];
  skills: { id: string; code: string; zh: string; en: string; lessons: number; exam: string }[];
  modDocs: Record<string, string>;
  modUsed: string[];
  waiveLog: (ModWaive & { id: number; user: string })[];
  users: TUserLite[];
  /* REQ-085:职位清单;「+ 添加人员」能选的账号(只给 PD / BD) */
  positions: PosInfo[];
  addable: Addable[];
  /* REQ-107:工程师的成长路径(本人在路径上、带着工程师、PD / BD 才有;别的人是 null) */
  eng: EngBundle | null;
  picks: PickTable | null;   // REQ-108:勾选表(只有 PD / BD 拿得到)
  result?: unknown;
}

export async function trainAct(body: Record<string, unknown>): Promise<{ ok: true; data: Bundle } | { ok: false; error: string }> {
  const r = await fetch('/api/train', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, error: '网络错误 / Network error' };
  const j = await r.json().catch(() => ({}));
  if (r.ok) set100((j as Bundle).notice100);   // REQ-100:培训里做完任何一步,铃铛 / 总览 / 我的待办上的提醒跟着变
  return r.ok ? { ok: true, data: j as Bundle } : { ok: false, error: (j as { error?: string }).error || '操作失败 / Failed' };
}

export const fmtDay = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleDateString() : '—');
/* 关卡格子上的「建议完成时间」。REQ-092:排进定稿的个人计划的关 = 排的那一周的周末(due 是下周一 0 点,显示成周日);其余照旧 */
export const dueLabel = (s: Pick<StageView, 'due' | 'planWeek'>, t: (zh: string, en: string) => string) =>
  (!s.due ? '' : s.planWeek != null ? t(`建议第 ${s.planWeek} 周末(${fmtDay(s.due - 1)})`, `by end of week ${s.planWeek} (${fmtDay(s.due - 1)})`) : `${t('建议', 'by')} ${fmtDay(s.due)}`);
export const dueText = (s: Pick<StageView, 'due' | 'planWeek'>, t: (zh: string, en: string) => string) => { const x = dueLabel(s, t); return x ? ` · ${x}` : ''; };

export function LvBadge({ v, small }: { v: number; small?: boolean }) {
  const { lang } = useLang();
  const l = LEVELS[Math.max(0, Math.min(4, v || 0))];
  return <span className="badge" data-lv={l.v} style={{ background: l.bg, color: l.color, fontWeight: 700, fontSize: small ? 11 : 12 }}>{lang === 'zh' ? l.zh : l.en}</span>;
}

export const stageLabel = (s: Pick<StageView, 'track' | 'sid' | 'def'>, lang: 'zh' | 'en') =>
  `${lang === 'zh' ? '关' : 'Stage'} ${stageNo(s.sid)} · ${lang === 'zh' ? s.def.zh : s.def.en || s.def.zh}${s.track !== 'main' ? ` · ${bizLabel(s.track, lang)}` : ''}`;

export function StatusTag({ s }: { s: StageView }) {
  const { t } = useLang();
  const m = {
    passed: [t('已过关', 'Passed'), '#e6f2ec', '#0f6a48'],
    exempt: [s.exemptBy === 'placement' ? t('定级免修', 'Exempt (placement)') : t('已达到', 'Already at level'), '#efe8f8', '#7A4FB5'],
    open: [s.overdueDays > 0 ? t(`进行中 · 超 ${s.overdueDays} 天`, `In progress · ${s.overdueDays}d late`) : t('进行中', 'In progress'), s.overdueDays > 0 ? '#fdecea' : '#fbf0dc', s.overdueDays > 0 ? '#98342b' : '#a8690b'],
    locked: [t('未解锁', 'Locked'), '#f1efea', '#8A8478'],
  }[s.status] as [string, string, string];
  return <span className="badge" data-testid="stage-status" data-status={s.status} style={{ background: m[1], color: m[2] }}>{m[0]}</span>;
}

export function stepStateText(st: StepView, t: (zh: string, en: string) => string): [string, string] {
  switch (st.state) {
    case 'done': return [st.def.kind === 'task' ? t('✓ 已签核', '✓ Signed off') : t('✓ 已完成', '✓ Done'), '#0f6a48'];
    case 'empty': return [t('✓ 板块里还没有文档(算完成)', '✓ No documents in this section yet (counts as done)'), '#0f6a48'];
    case 'submitted': return [t('⏳ 已提交,等带教人签核', '⏳ Submitted — waiting for your mentor'), '#a8690b'];
    case 'returned': return [t('↩ 被退回,改了再交', '↩ Returned — revise and resubmit'), '#98342b'];
    case 'booked': return [t('⏳ 已约,等带教人打分', '⏳ Booked — waiting for the score'), '#a8690b'];
    case 'passed': return [t('✓ 通过', '✓ Passed'), '#0f6a48'];
    case 'failed': return [t('✗ 没通过,可以再来', '✗ Not passed — try again'), '#98342b'];
    case 'noquiz': return [t('还没出题', 'No questions yet'), '#98342b'];
    default: return [t('未完成', 'To do'), 'var(--text2)'];
  }
}

export function KindTag({ st }: { st: StepView }) {
  const { lang } = useLang();
  const k = STEP_KINDS[st.def.kind];
  return <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{k.icon} {lang === 'zh' ? k.zh : k.en}</span>;
}

/* 一次评分(讲解 / 模拟演练 / 课程考核)的明细 */
export function ScoreLine({ a, rubric, cfg }: { a: Assess; rubric?: { items: { zh: string; en: string }[] }; cfg: TrainConfig }) {
  const { lang, t } = useLang();
  const sc = a.scores || [];
  const avg = sc.length ? Math.round((sc.reduce((x, y) => x + y.s, 0) / sc.length) * 10) / 10 : null;
  return (
    <div style={{ fontSize: 12, borderTop: '1px dashed var(--row-line)', paddingTop: 6, marginTop: 6 }} data-testid="score-line" data-status={a.status}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <b style={{ color: a.status === 'passed' ? '#0f6a48' : a.status === 'failed' ? '#98342b' : '#a8690b' }}>
          {a.status === 'passed' ? t('通过', 'Passed') : a.status === 'failed' ? t('未通过', 'Not passed') : a.status === 'booked' ? t('已约', 'Booked') : a.status}
        </b>
        {avg != null && <span data-testid="score-avg">{t('平均', 'Average')} {avg.toFixed(1)}</span>}
        {a.score != null && <span>{a.score} {t('分', 'pts')}</span>}
        <span style={{ color: 'var(--text2)' }}>{a.doneBy || a.by} · {new Date(a.doneAt || a.at).toLocaleString()}</span>
      </div>
      {sc.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '2px 10px', marginTop: 4 }}>
          {sc.map((x, i) => (
            <React.Fragment key={i}>
              <span style={{ color: 'var(--text2)' }}>{rubric?.items[i] ? (lang === 'zh' ? rubric.items[i].zh : rubric.items[i].en || rubric.items[i].zh) : `#${i + 1}`}{x.c ? ` — ${x.c}` : ''}</span>
              <b className="tnum" style={{ color: x.s < cfg.pass.min ? '#98342b' : 'var(--text)' }}>{x.s}</b>
            </React.Fragment>
          ))}
        </div>
      )}
      {a.comment && <div style={{ marginTop: 4 }}>{t('评语:', 'Comment: ')}{a.comment}</div>}
    </div>
  );
}

export const levelName = lvName;
/* 按步骤 key 找它的定义(讲解 / 模拟演练要知道用哪张评分表) */
export function findStep(cfg: TrainConfig, key: string) {
  const parts = key.split('.');
  const [track, sid, id] = parts.length === 2 ? ['main', parts[0], parts[1]] : [parts[0], parts[1], parts[2]];
  const stages = track === 'main' ? cfg.main : cfg.biz[track] || [];
  const st = stages.find((x) => x.id === sid);
  return st ? [...st.steps, ...st.gate].find((x) => x.id === id) || null : null;
}
export const sourceName = (s: string, lang: 'zh' | 'en') => ({
  init: ['初始化', 'Initial set-up'], placement: ['入职定级', 'Placement'], auto: ['过关自动升级', 'Passed a stage'], manual: ['手动调整', 'Manual change'],
  acts: ['采纳动作明细的建议', 'Adopted from action details'],   // REQ-081
} as Record<string, [string, string]>)[s]?.[lang === 'zh' ? 0 : 1] || s;

export const card: React.CSSProperties = { padding: '14px 18px' };
export const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)', whiteSpace: 'nowrap' };
export const td: React.CSSProperties = { padding: '9px 12px', fontSize: 12.5, borderTop: '1px solid var(--row-line)' };
export const fieldL: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--text2)', fontWeight: 600 };

/* 讲解 / 模拟演练 / 课程考核的评分表(原来在 Review.tsx 里;REQ-087 额外培训内容的讲解也用它,挪到这里) */
export function ScoreForm({ items, pass, onSubmit }: { items: { zh: string; en: string }[]; pass: { avg: number; min: number }; onSubmit: (scores: { s: number; c: string }[], comment: string) => void }) {
  const { lang, t } = useLang();
  const [sc, setSc] = useState<{ s: number; c: string }[]>(items.map(() => ({ s: 0, c: '' })));
  const [comment, setComment] = useState('');
  const r = rubricResult(sc.map((x) => x.s), pass);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }} data-testid="score-form">
      {items.map((it, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 90px 1fr', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 12.5 }}>{lang === 'zh' ? it.zh : it.en || it.zh}</span>
          <select className="in sm" value={sc[i].s || ''} data-testid="score-item" data-i={i} onChange={(e) => setSc(sc.map((x, k) => (k === i ? { ...x, s: Number(e.target.value) } : x)))}>
            <option value="">—</option>
            {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <input className="in sm" value={sc[i].c} placeholder={t('这一项的评语(选填)', 'Comment on this item (optional)')} onChange={(e) => setSc(sc.map((x, k) => (k === i ? { ...x, c: e.target.value } : x)))} />
        </div>
      ))}
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('总评(选填)', 'Overall comment (optional)')} />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        {r.valid && <span data-testid="score-preview" style={{ fontSize: 12.5, fontWeight: 700, color: r.passed ? '#0f6a48' : '#98342b' }}>
          {t('平均', 'Average')} {(Math.round(r.avg * 10) / 10).toFixed(1)} · {r.passed ? t('通过', 'Pass') : t('未通过', 'Not passed')}
          <span style={{ fontWeight: 400, color: 'var(--text2)' }}> ({t(`平均 ≥ ${pass.avg} 且没有一项低于 ${pass.min}`, `average ≥ ${pass.avg} and no item below ${pass.min}`)})</span>
        </span>}
        <div style={{ flex: 1 }} />
        <button className="btn-navy sm" disabled={!r.valid} data-testid="score-submit" onClick={() => onSubmit(sc, comment)}>{t('提交评分', 'Submit scores')}</button>
      </div>
    </div>
  );
}
