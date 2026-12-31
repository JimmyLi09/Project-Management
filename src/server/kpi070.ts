/* ===== REQ-070 · KPI 看板:质量分、项目结束评分卡、季度评估(服务器这一边)=====
   只加表、加设置:
     kq_cards      项目结束评分卡。kind = pm(PM 自评,grp = 这个 PM 的名字)/ jm(JM 评分,grp = '')/ sz(深圳组长评分,grp = 组的 id)
     kq_sales_fb   Sales 每季度对每个 PM 的反馈(评估会的材料,不计入质量分)
     kq_reviews    季度评估的结果(PD / BD 手动选;suggested = 当时系统给的建议)
     kq_monthly    每月一对一定的 1 个改进项
     app_settings  req070Since(上线时间,毫秒)、kpi070(开关:PM 看自己一行,默认关;salesAll 是 REQ-090 之前的「Sales 看全部」,值留着、不再读)
   谁能看质量分:PD / BD(含 FW)看全部;PM 只看自己一行 —— 有一个开关,默认关
   (JM 1130:REQ-063 时定过 KPI 看板只给 PD / BD,这次做成开关,PD / BD 自己决定什么时候开)。
   REQ-090(JM 1222):Sales 不看 KPI(接口 403);季度反馈照填,在「我的待办」里,只读得回自己填过的(salesOwnFb)。
   JM 评分、Sales 的反馈、季度评估结果只有 PD / BD 看得到。
   另:上线时一次性把「新人培训 → 晋级条件」里能力矩阵那几条换成 REQ-070 的数字(JM 1130 定),改之前整库备份,
   原来的存在 meta 里,报告写到 data/migrations。 */
import type Database from 'better-sqlite3';
import { inInvoiceStage, workflowStage } from '@/lib/closeout';
import { bandOf, kpiRulesForPeriod, quarterOf, recentQuarterPoints, pointsIn, type BandState, type Period } from '@/lib/kpi';
import { localDay } from '@/lib/localDate';
import { isFull, type Identity } from '@/lib/permissions';
import {
  CARD_DEFS, SINCE_KEY_070, computeQuality, firstPassMonths, isReviewResult, isScore, promoCheck, suggestReview,
  type CardKind, type PromoCheck, type QRow, type ReviewResult, type SzCard,
} from '@/lib/quality';
import type { QualityRules } from '@/lib/qualityRules';
import { promoChecklist, promoFor } from '@/lib/train';
import type { Project } from '@/lib/types';
import { getDb, listProjects } from './db';
import { kpiRuleVersions, pointRulesFor, since063 } from './kpiRules';
import { getMeetingRules, since064 } from './meetingRules';
import { getTpRules } from './teamTrain';
import { getSwitches, saveSwitches, since070, since070Day, type Switches } from './kpi070store';
import { engNames, getConfig, getPositions, getProbation, levelsOf, trainUsers } from './trainStore';
import { isEngLevel, nextMap, posOf } from '@/lib/pos085';
import { allThird } from '@/lib/maker077';

type Db = Database.Database;
export class KqError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const deny = (zh: string, en: string) => new KqError(`${zh} / ${en}`, 403);
const bad = (zh: string, en: string) => new KqError(`${zh} / ${en}`, 400);
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);

/* ---------- 读 ---------- */
export interface Card { id: number; project: string; kind: CardKind; grp: string; s: number[]; text: string; by: string; at: number; updatedAt: number | null }
const rowCard = (r: Record<string, unknown>): Card => ({
  id: r.id as number, project: r.project_id as string, kind: r.kind as CardKind, grp: (r.grp as string) || '', s: [r.s1, r.s2, r.s3].filter((x): x is number => typeof x === 'number'),
  text: (r.text as string) || '', by: r.by as string, at: r.at as number, updatedAt: (r.updated_at as number | null) ?? null,
});
export const listCards = (d: Db, project?: string): Card[] =>
  (project ? d.prepare('SELECT * FROM kq_cards WHERE project_id = ? ORDER BY id').all(project) : d.prepare('SELECT * FROM kq_cards ORDER BY id').all()).map((r) => rowCard(r as Record<string, unknown>));
export interface SalesFb { quarter: string; pm: string; by: string; t: string[]; score: number; at: number }
export const listSalesFb = (d: Db, quarter?: string): SalesFb[] =>
  ((quarter ? d.prepare('SELECT * FROM kq_sales_fb WHERE quarter = ? ORDER BY at').all(quarter) : d.prepare('SELECT * FROM kq_sales_fb ORDER BY at').all()) as Record<string, unknown>[])
    .map((r) => ({ quarter: r.quarter as string, pm: r.pm as string, by: r.by as string, t: [r.t1, r.t2, r.t3].map((x) => (x as string) || ''), score: r.score as number, at: r.at as number }));
export interface Review { quarter: string; pm: string; result: ReviewResult; note: string; suggested: string; by: string; at: number }
export const listReviews = (d: Db, quarter?: string): Review[] =>
  ((quarter ? d.prepare('SELECT * FROM kq_reviews WHERE quarter = ?').all(quarter) : d.prepare('SELECT * FROM kq_reviews').all()) as Review[]);
export interface Monthly { month: string; pm: string; item: string; by: string; at: number }
export const listMonthly = (d: Db, pm?: string): Monthly[] =>
  ((pm ? d.prepare('SELECT * FROM kq_monthly WHERE pm = ? ORDER BY month DESC').all(pm) : d.prepare('SELECT * FROM kq_monthly ORDER BY month DESC').all()) as Monthly[]);

/* 谁在新人期(REQ-068:开始了新人期、还没转正也没结束试用) */
export function noviceSet(d: Db): Set<string> {
  return new Set(trainUsers(d).filter((u) => u.noviceStart != null && !u.deleted).filter((u) => { const p = getProbation(d, u.name); return p?.status !== 'confirmed' && p?.status !== 'ended'; }).map((u) => u.name));
}

/* 看得到什么:all = 全部;own = 只有自己一行;null = 进不了 */
export type Scope = 'all' | 'own' | null;
export function scopeOf(me: Identity, sw: Switches): Scope {
  if (isFull(me)) return 'all';
  /* REQ-090(JM 1222):Sales 不看 KPI 看板。「Sales 看全部」存着的值不删,只是不再读(季度反馈在「我的待办」里填,见 salesOwnFb) */
  if (me.role === 'sales') return null;
  if (me.role === 'pm') return sw.pmOwn ? 'own' : null;
  return null;
}
const qKey = (day: string) => `${day.slice(0, 4)}-Q${Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1}`;
export const isQuarterKey = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-Q[1-4]$/.test(x);
export const quarterPeriod = (q: string): Period => quarterOf(`${q.slice(0, 4)}-${String((Number(q.slice(6)) - 1) * 3 + 1).padStart(2, '0')}-01`);
const isDay = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);

/* 项目进了「开票 / 收尾」(或者完工已经提交)= 可以填评分卡 */
export const cardOpen = (p: Project) => inInvoiceStage(p) || workflowStage(p) === 'complete';
/* 这个项目是哪天走到收尾的(完工提交 / Sales 核对里最早的一个);没有记录 = 0(没走过完工流程的老项目,不催评分卡) */
export function closingAt(p: Project): number {
  const ts = [p.completionReview?.submittedAt, p.salesVerification?.at].filter((x): x is number => typeof x === 'number' && x > 0);
  return ts.length ? Math.min(...ts) : 0;
}

export interface RowOut extends QRow {
  level: string;
  quarter: { label: string; points: number; band: BandState; lo: number | null; hi: number | null };
  promo: PromoCheck;
  suggest: ReviewResult | null;
  review?: Review | null;
}
/* 一个周期的质量分(每个负责过项目的人一行)。prev = 上一个季度的质量分(「连续 2 个季度」用,只在看一个季度时算) */
function rowsFor(d: Db, period: Period, now: number, names?: string[]): { rows: RowOut[]; q: QualityRules; rules: ReturnType<typeof kpiRulesForPeriod>; projects: Project[] } {
  const today = localDay(new Date(now));
  const projects = listProjects();
  const rules = kpiRulesForPeriod(kpiRuleVersions(), period, since063(), today);
  const q = rules.quality;
  /* REQ-105:职位级别在工程师线上的人不进 PM 的 KPI(这次不做工程师 KPI)。他们以前的记录都留在库里,改回 PM 线就重新算出来。
     每个人的一行只看他自己负责的项目,少列几个人不影响别人的数字 */
  const positions = getPositions(d);
  const all = trainUsers(d).filter((u) => !u.deleted && u.role !== 'viewer' && !isEngLevel(positions, u.pmLevel));
  const users = all.filter((u) => !names || names.includes(u.name));
  const cards: SzCard[] = listCards(d).filter((c) => c.kind === 'sz').map((c) => ({ project: c.project, grp: c.grp, s: c.s, at: c.at }));
  const base = { projects, cards, novice: noviceSet(d), meetingRules: getMeetingRules(), since064: since064(), since070: since070Day(d), rev: rules.rev, today };
  const qrows = computeQuality({ ...base, users, period, q });
  const quarter = quarterOf(period.to < today ? period.to : today);
  /* 上一个季度的质量分(用那个季度自己的规则版本) */
  const prevEnd = new Date(`${quarter.from}T00:00:00Z`); prevEnd.setUTCDate(0);
  const prevQ = quarterOf(prevEnd.toISOString().slice(0, 10));
  const prevRules = kpiRulesForPeriod(kpiRuleVersions(), prevQ, since063(), today);
  const prevRows = computeQuality({ ...base, users, period: prevQ, q: prevRules.quality, rev: prevRules.rev });
  const cfg = getConfig(d);
  const prf = pointRulesFor();
  /* REQ-085:职位清单。看板列哪些人、分数怎么算都不变;只是「只认 PM 角色」放宽成「PM 角色,或者有职位级别」——
     有职位级别的人按他的职位显示区间和晋级条件;「上一级」按职位清单里的「下一级」,不再按固定顺序。 */
  const next = nextMap(positions);
  const rows: RowOut[] = qrows.map((r, i) => {
    const u = users[i];
    const leveled = u.role === 'pm' || !!posOf(positions, u.pmLevel);
    const pts = leveled ? pointsIn(projects, u.name, quarter, prf) : 0;
    const band = bandOf(rules.bands, u.pmLevel, pts, next);
    const promoDef = leveled && u.pmLevel ? promoFor(cfg, u.pmLevel, positions) : null;
    const matrixItems = promoDef ? promoChecklist(promoDef, { levels: levelsOf(d, u.name), menteesDone: 0, manual: {} }).filter((x) => /^m\d+$/.test(x.id)) : [];
    const promo = promoCheck({
      level: leveled ? u.pmLevel : '', bands: rules.bands, q, quality: r.total, next,
      quarterPts: leveled ? recentQuarterPoints(projects, u.name, q.quarters, today, prf) : [],
      matrix: promoDef ? (matrixItems.length ? matrixItems.every((x) => x.met) : null) : null,
    });
    return {
      ...r, level: u.pmLevel,
      quarter: { label: quarter.label, points: pts, band: band.state, lo: band.lo, hi: band.hi },
      promo,
      suggest: u.role === 'pm' ? suggestReview({ quality: r.total, prevQuality: prevRows[i].total, band: band.state, promoAll: promo.all, q }) : null,
    };
  });
  return { rows, q, rules, projects };
}

/* REQ-098:一个季度的质量分行和那个季度用的质量分规则(建议补训按季度算,不跟着看板上选的周期)。就是 rowsFor,不另算 */
export function quarterRows(d: Db, quarter: string, now: number, names?: string[]): { rows: RowOut[]; q: QualityRules } {
  const { rows, q } = rowsFor(d, quarterPeriod(quarter), now, names);
  return { rows, q };
}

/* REQ-096:成长档案里 KPI 那一块 —— 一个人本季度的那一行。和看板默认打开时是同一个周期、同一个 rowsFor,不另算。
   谁能拿由成长档案那边判(lib/profile096 的 kpiSeen),这里不判权限 */
export function kpiRowOf(d: Db, name: string, now: number): { row: RowOut | null; quarter: string; q: QualityRules } {
  const today = localDay(new Date(now));
  const cur = quarterOf(today);
  const { rows, q } = rowsFor(d, { from: cur.from, to: cur.to }, now, [name]);
  return { row: rows.find((r) => r.name === name) || null, quarter: qKey(today), q };   // q:REQ-098 要这个季度的短板线和对应表
}

/* 看板要的全部数据(按这个人能看的范围给) */
export function bundle070(d: Db, me: Identity, o: { from?: string; to?: string; now: number }) {
  const sw = getSwitches(d);
  const scope = scopeOf(me, sw);
  /* REQ-105:自己的职位级别在工程师线上 → 没有 PM 的 KPI(接口也不给) */
  if (scope === 'own' && engNames(d).has(me.name)) throw deny('你的职位级别在工程师线上，不在 PM 的 KPI 里', 'Your position level is on the engineer line, which is not part of the PM KPI');
  if (!scope) throw deny(me.role === 'pm' ? 'KPI 还没有对 PM 开放（PD / BD 可以在规则设置里打开）' : me.role === 'sales' ? 'Sales 不看 KPI 看板；季度反馈在「我的待办」里填' : '只有 PD / BD 能看 KPI 看板',
    me.role === 'pm' ? 'KPI is not open to PMs yet (PD / BD can switch it on in Rules)' : me.role === 'sales' ? 'The KPI board is not available to Sales; fill in the quarterly feedback under My Tasks' : 'Only PD / BD can open the KPI board');
  const today = localDay(new Date(o.now));
  const cur = quarterOf(today);
  const period: Period = isDay(o.from) && isDay(o.to) && o.from <= o.to ? { from: o.from, to: o.to } : { from: cur.from, to: cur.to };
  const { rows, q, rules, projects } = rowsFor(d, period, o.now, scope === 'own' ? [me.name] : undefined);
  const admin = isFull(me);
  const quarter = qKey(period.to < today ? period.to : today);
  const shown = rows.filter((r) => scope === 'own' || r.has || (r.role === 'pm' && r.quarter.points > 0));
  const reviews = admin ? listReviews(d, quarter) : [];
  const out = shown.map((r) => (admin ? { ...r, review: reviews.find((x) => x.pm === r.name) || null } : r));
  const names = new Set(out.map((r) => r.name));
  const pid = new Map(projects.map((p) => [p.id, p.name]));
  const cards = listCards(d).filter((c) => pid.has(c.project));
  return {
    me: { name: me.name, role: me.role, admin, scope },
    since070: since070Day(d), today, period, quarter, switches: sw,
    q, bands: rules.bands,
    /* REQ-085:职位的名字和下一级(看板上显示职位级别、晋级到哪一级) */
    positions: getPositions(d).map((p) => ({ key: p.key, name: p.name, next: p.next, line: p.line })),   // REQ-105:带上线
    rows: out,
    /* 制作一次通过率:PD / BD(含 FW)看 */
    firstPass: admin ? firstPassMonths(projects, today, 6) : [],
    /* 评分卡:PD / BD 看全部(JM 评分只有他们看);PM 只看自己的自评 */
    cards: admin ? cards.map((c) => ({ ...c, projectName: pid.get(c.project) || '' })) : cards.filter((c) => c.kind === 'pm' && c.grp === me.name).map((c) => ({ ...c, projectName: pid.get(c.project) || '' })),
    salesFb: admin ? listSalesFb(d, quarter) : [],
    monthly: admin ? listMonthly(d).filter((m) => names.has(m.pm)).slice(0, 200) : scope === 'own' ? listMonthly(d, me.name).slice(0, 12) : [],
    /* 深圳的组(评分卡上显示组名;REQ-069 的分组) */
    groups: admin ? getTpRules(d).groups.map((g) => ({ id: g.id, zh: g.zh, en: g.en })) : [],
    /* 在用的 PM 名单:PD / BD(定季度评估、记改进项)要用;PM 自己不给(只看自己一行) */
    pms: admin ? activePms(d) : [],
  };
}

/* REQ-105:职位级别在工程师线上的人不在这个名单里(Sales 季度反馈、季度评估、每月 1 对 1 都按这个名单) */
const activePms = (d: Db) => { const eng = engNames(d); return trainUsers(d).filter((u) => u.role === 'pm' && !u.deleted && !u.disabled && !eng.has(u.name)).map((u) => u.name); };
/* 写 KPI 记录时:这个人要是 PM 角色、账号没删除、职位级别不在工程师线上 */
function needPm(d: Db, pm: string) {
  if (!trainUsers(d).some((u) => u.name === pm && u.role === 'pm' && !u.deleted)) throw bad('请选一位 PM', 'Choose a PM');
  if (engNames(d).has(pm)) throw bad(`${pm} 的职位级别在工程师线上，不在 PM 的 KPI 里`, `${pm}’s position level is on the engineer line, which is not part of the PM KPI`);
}
/* 上一个季度(已经结束、而且是上线之后结束的)的 key;不是 = '' */
function prevQuarterKey(d: Db, today: string): string {
  const cur = quarterOf(today);
  const prevEnd = new Date(`${cur.from}T00:00:00Z`); prevEnd.setUTCDate(0);
  const prev = prevEnd.toISOString().slice(0, 10);
  const since = since070(d);
  return since && prev >= localDay(new Date(since)) ? qKey(prev) : '';
}

/* REQ-090:Sales 不再进 KPI 看板,季度反馈在「我的待办」里填。这里给他读回自己填过的:
   quarters = 现在可以填的季度(上个季度 —— 要提醒的那个,和本季度);pms = 在用的 PM;mine = 他自己填过的(只有自己的)。
   没有任何分数(质量分、积分、别人的反馈都不在里面)。只给 Sales,其他角色 403。 */
export function salesOwnFb(d: Db, me: Identity, now: number): { quarters: string[]; pms: string[]; mine: SalesFb[] } {
  if (me.role !== 'sales') throw deny('这张反馈由 Sales 填', 'This feedback is filled in by Sales');
  const today = localDay(new Date(now));
  return {
    quarters: [prevQuarterKey(d, today), qKey(today)].filter(Boolean),
    pms: activePms(d),
    mine: listSalesFb(d).filter((x) => x.by === me.name).slice(-200),
  };
}

/* ---------- 写 ---------- */
type Body = Record<string, unknown>;
function scores(raw: unknown, n: number): number[] {
  const a = Array.isArray(raw) ? raw.map(Number) : [];
  if (a.length !== n || !a.every(isScore)) throw bad(`每题打 1 – 5 分，共 ${n} 题`, `Score each of the ${n} questions from 1 to 5`);
  return a;
}
export function act070(d: Db, me: Identity, b: Body, now: number): unknown {
  const op = s(b.op, 30);
  const admin = isFull(me);
  switch (op) {
    /* 项目结束评分卡 */
    case 'card': {
      const kind = s(b.kind, 4) as CardKind;
      if (!CARD_DEFS[kind]) throw bad('不认识的评分卡', 'Unknown scorecard');
      const p = listProjects().find((x) => x.id === s(b.project, 80));
      if (!p) throw bad('找不到这个项目', 'Project not found');
      if (kind === 'pm') { if (!(p.owners || []).includes(me.name)) throw deny('自评只有这个项目的负责 PM 自己填', 'Only the project’s lead PM fills in the self-review'); }
      else if (!admin) throw deny(kind === 'jm' ? 'JM 评分只有 PD / BD 能填' : '深圳组长评分由 PD / BD（FW）代填', kind === 'jm' ? 'Only PD / BD can fill in the JM review' : 'Shenzhen team-lead scores are entered by PD / BD (FW)');
      if (!cardOpen(p)) throw bad('项目进入「开票 / 收尾」后才填评分卡', 'Scorecards open once the project reaches invoicing / close-out');
      const def = CARD_DEFS[kind];
      const sc = scores(b.s, def.q.length);
      const text = s(b.text, 2000);
      if (def.text && !text) throw bad(`请写「${def.text.zh}」`, `Please answer “${def.text.en}”`);
      let grp = '';
      if (kind === 'pm') grp = me.name;
      if (kind === 'sz') {
        /* REQ-077:全部业务都是第三方做的项目不需要深圳组长评分 */
        if (allThird(p)) throw bad('这个项目全部是第三方做的，不需要深圳组长评分', 'Every service on this project is made by a third party — no Shenzhen team-lead scores needed');
        grp = s(b.grp, 40);
        if (!getTpRules(d).groups.some((g) => g.id === grp)) throw bad('请选是哪个组的组长打的分', 'Choose which team lead gave these scores');
      }
      d.prepare(`INSERT INTO kq_cards (project_id, kind, grp, s1, s2, s3, text, by, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, kind, grp) DO UPDATE SET s1 = excluded.s1, s2 = excluded.s2, s3 = excluded.s3, text = excluded.text, by = excluded.by, updated_at = excluded.at`)
        .run(p.id, kind, grp, sc[0], sc[1], sc[2] ?? null, text, me.name, now);
      return null;
    }
    case 'cardRemove': {
      if (!admin) throw deny('只有 PD / BD 能删评分卡', 'Only PD / BD can remove a scorecard');
      const r = d.prepare("SELECT id FROM kq_cards WHERE id = ? AND kind = 'sz'").get(Number(b.id));
      if (!r) throw bad('只能去掉填错组的深圳组长评分', 'Only a Shenzhen team-lead entry made for the wrong group can be removed');
      d.prepare('DELETE FROM kq_cards WHERE id = ?').run(Number(b.id));
      return null;
    }
    /* Sales 每季度对每个 PM 的反馈 */
    case 'salesFb': {
      if (me.role !== 'sales') throw deny('这张反馈由 Sales 填', 'This feedback is filled in by Sales');
      const quarter = s(b.quarter, 7), pm = s(b.pm, 60);
      const cur = qKey(localDay(new Date(now)));
      if (!isQuarterKey(quarter) || quarter > cur) throw bad('季度不对', 'Invalid quarter');
      needPm(d, pm);
      const t = [s(b.t1, 1000), s(b.t2, 1000), s(b.t3, 1000)];
      if (t.some((x) => !x)) throw bad('3 个问题都要写', 'Answer all three questions');
      const score = Number(b.score);
      if (!isScore(score)) throw bad('总体打 1 – 5 分', 'Give an overall score from 1 to 5');
      d.prepare(`INSERT INTO kq_sales_fb (quarter, pm, by, t1, t2, t3, score, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(quarter, pm, by) DO UPDATE SET t1 = excluded.t1, t2 = excluded.t2, t3 = excluded.t3, score = excluded.score, at = excluded.at`).run(quarter, pm, me.name, t[0], t[1], t[2], score, now);
      return null;
    }
    /* 季度评估的结果(PD / BD 手动选) */
    case 'review': {
      if (!admin) throw deny('季度评估的结果只有 PD / BD 能定', 'Only PD / BD can set the quarterly review result');
      const quarter = s(b.quarter, 7), pm = s(b.pm, 60);
      if (!isQuarterKey(quarter) || quarter > qKey(localDay(new Date(now)))) throw bad('季度不对', 'Invalid quarter');
      needPm(d, pm);
      if (b.result === '' || b.result === null) { d.prepare('DELETE FROM kq_reviews WHERE quarter = ? AND pm = ?').run(quarter, pm); return null; }
      if (!isReviewResult(b.result)) throw bad('结果选 正常 / 关注 / 需改进 / 提名晋级', 'Choose On track / Watch / Needs improvement / Nominate for promotion');
      const sug = rowsFor(d, quarterPeriod(quarter), now, [pm]).rows[0]?.suggest || '';
      d.prepare(`INSERT INTO kq_reviews (quarter, pm, result, note, suggested, by, at) VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(quarter, pm) DO UPDATE SET result = excluded.result, note = excluded.note, suggested = excluded.suggested, by = excluded.by, at = excluded.at`).run(quarter, pm, b.result, s(b.note, 2000), sug, me.name, now);
      return null;
    }
    /* 每月一对一:下个月的 1 个改进项 */
    case 'monthly': {
      if (!admin) throw deny('每月的改进项由 PD / BD 记', 'The monthly improvement item is recorded by PD / BD');
      const month = s(b.month, 7), pm = s(b.pm, 60), item = s(b.item, 1000);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw bad('月份不对', 'Invalid month');
      needPm(d, pm);
      if (!item) { d.prepare('DELETE FROM kq_monthly WHERE month = ? AND pm = ?').run(month, pm); return null; }
      d.prepare(`INSERT INTO kq_monthly (month, pm, item, by, at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(month, pm) DO UPDATE SET item = excluded.item, by = excluded.by, at = excluded.at`).run(month, pm, item, me.name, now);
      return null;
    }
    /* 开关:PM 看自己一行。REQ-090:「Sales 看全部」去掉了 —— 不再要求带这个值,存着的原样留着(不删、不改、不读) */
    case 'switches': {
      if (!admin) throw deny('只有 PD / BD 能改谁能看 KPI', 'Only PD / BD can change who can see KPI');
      const v = (b.switches || {}) as Partial<Switches>;
      if (typeof v.pmOwn !== 'boolean') throw bad('开关的值不对', 'Invalid switch values');
      saveSwitches(d, { pmOwn: v.pmOwn, salesAll: getSwitches(d).salesAll });
      return null;
    }
    default:
      throw bad('不认识的操作', 'Unknown action');
  }
}

/* ---------- 一个项目的评分卡(项目概览里那一块) ---------- */
export function projectCards(d: Db, me: Identity, projectId: string) {
  const p = listProjects().find((x) => x.id === projectId);
  if (!p) throw bad('找不到这个项目', 'Project not found');
  const admin = isFull(me), owner = (p.owners || []).includes(me.name);
  if (!admin && !owner) throw deny('只有 PD / BD 和这个项目的负责 PM 能看评分卡', 'Only PD / BD and the project’s lead PM can see its scorecards');
  const all = listCards(d, p.id);
  return {
    open: cardOpen(p), admin, owner,
    groups: getTpRules(d).groups.map((g) => ({ id: g.id, zh: g.zh, en: g.en })),
    /* PM 只拿到自己的自评;JM 评分、深圳组长评分是给 PD / BD 的 */
    cards: admin ? all : all.filter((c) => c.kind === 'pm' && c.grp === me.name),
    owners: p.owners || [],
  };
}

/* ---------- 我的待办 ---------- */
export interface Todo070 { type: 'card.pm' | 'card.jm' | 'card.sz' | 'salesFb' | 'promo'; pid?: string; project?: string; pm?: string; quarter?: string; n?: number; names?: string[] }
export function todos070(d: Db, me: Identity, now: number): Todo070[] {
  const out: Todo070[] = [];
  const since = since070(d);
  if (!since) return out;
  const admin = isFull(me);
  const today = localDay(new Date(now));
  if (admin || me.role === 'pm') {
    const cards = listCards(d);
    const has = (pid: string, kind: CardKind, grp?: string) => cards.some((c) => c.project === pid && c.kind === kind && (grp === undefined || c.grp === grp));
    /* REQ-105:评分卡是 PM 的 KPI 用的 —— 职位级别在工程师线上的人不催自评;负责人全是工程师线的项目不催 JM / 深圳评分(有一个 PM 线的负责人就照常催) */
    const eng = engNames(d);
    const engOnly = (p: Project) => (p.owners || []).length > 0 && (p.owners || []).every((n) => eng.has(n));
    /* 上线之后才走到收尾的项目;手动归档的不催 */
    for (const p of listProjects()) {
      if (!cardOpen(p) || closingAt(p) < since || (p.archived && p.archiveReason !== 'invoiced')) continue;
      if (me.role === 'pm' && !eng.has(me.name) && (p.owners || []).includes(me.name) && !has(p.id, 'pm', me.name)) out.push({ type: 'card.pm', pid: p.id, project: p.name });
      if (admin && !engOnly(p) && !has(p.id, 'jm')) out.push({ type: 'card.jm', pid: p.id, project: p.name });
      if (admin && !engOnly(p) && !has(p.id, 'sz') && !allThird(p)) out.push({ type: 'card.sz', pid: p.id, project: p.name });   // REQ-077:全部第三方的不催
    }
  }
  if (me.role === 'sales') {
    /* 上一个季度(已经结束、而且是上线之后结束的):还没填反馈的 PM */
    const quarter = prevQuarterKey(d, today);
    if (quarter) {
      const done = new Set(listSalesFb(d, quarter).filter((x) => x.by === me.name).map((x) => x.pm));
      const left = activePms(d).filter((n) => !done.has(n));
      if (left.length) out.push({ type: 'salesFb', quarter, n: left.length, names: left });
    }
  }
  if (admin) {
    const cur = quarterOf(today);
    const ready = rowsFor(d, { from: cur.from, to: cur.to }, now).rows.filter((r) => r.promo.all).map((r) => r.name);
    if (ready.length) out.push({ type: 'promo', n: ready.length, names: ready });
  }
  return out;
}

/* ---------- 给 REQ-069 团队培训规划顶部的两个数 ---------- */
/* 一个季度的:制作一次通过率(%)、质量分平均(所有算得出质量分的 PM 的平均) */
export function teamMetrics070(d: Db, quarter: string, now: number): { firstPass: number | null; quality: number | null } {
  if (!since070(d) || !isQuarterKey(quarter)) return { firstPass: null, quality: null };
  const period = quarterPeriod(quarter);
  const { rows, projects } = rowsFor(d, period, now);
  const totals = rows.filter((r) => r.role === 'pm' && r.total !== null).map((r) => r.total as number);
  const fp = firstPassMonths(projects, period.to, 3).reduce((a, m) => ({ outs: a.outs + m.outs, clean: a.clean + m.clean }), { outs: 0, clean: 0 });
  return { firstPass: fp.outs ? Math.round((fp.clean / fp.outs) * 100) : null, quality: totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null };
}

export { getDb };
export * from './kpi070store';
