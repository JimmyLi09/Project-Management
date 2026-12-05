/* ===== REQ-065 · 修改记录:一轮记一条(含各方意见)=====
   一条记录 = 一轮修改 = 发出去的一版小样收回来的所有意见。
   · 各方意见按来源分段(默认 5 个来源,PM 可以给本业务加);没给意见的来源标出来,可以注明「本轮无意见」。
   · 每轮一个意见截止时间;状态:收集各方意见 → 已发客户确认 → 客户已确认 · 制作中 → 已出图(出图时填内部查出几处错误)。
   · 发客户确认之后不能再加意见,再来的记到下一轮(late),下一轮新建时自动带过去。
   · 原因(多选):客户意见 / 客户设计变更 / PM 交代有误 / 制作失误。前两种 = 客户原因,这一轮计入收费轮数;
     只有后两种 = 内部原因,不计轮次、不收费(JM 1129)。轮次、收费状态沿用 REQ-063(revisions.ts)。
   · 老记录(没有 v)原样显示、原样计轮次,不迁移。
   这里只放纯函数(前后端、单元测试都用)。 */
import type { Project, ServicePackage } from './types';
import { revsOf, roundMap, type LateComment, type RevCause, type RevPart, type RevRules, type RevSource, type Revision, type RoundStatus } from './revisions';
import { localDay } from './localDate';
import { isThird } from './maker077';

export const CAUSES: { key: RevCause; zh: string; en: string; client: boolean; fg: string; bg: string }[] = [
  { key: 'client', zh: '客户意见', en: 'Client comments', client: true, fg: '#2c5aa0', bg: '#e8eff9' },
  { key: 'design', zh: '客户设计变更', en: 'Client design change', client: true, fg: '#b85c1e', bg: '#fdf1e6' },
  { key: 'pm', zh: 'PM 交代有误', en: 'PM briefing error', client: false, fg: '#b91c1c', bg: '#fde4e4' },
  { key: 'prod', zh: '制作失误', en: 'Production error', client: false, fg: '#6b6558', bg: '#f1eee8' },
];
export const CAUSE_KEYS = CAUSES.map((c) => c.key);
export const isCause = (x: unknown): x is RevCause => typeof x === 'string' && (CAUSE_KEYS as string[]).includes(x);
export const cleanCauses = (x: unknown): RevCause[] => CAUSE_KEYS.filter((k) => Array.isArray(x) && x.includes(k));
/* 原因 → REQ-063 的「来源」:含客户原因 = client(计轮次),只有内部原因 = internal */
export const srcOfCauses = (c: RevCause[]): 'client' | 'internal' => (c.some((k) => CAUSES.find((x) => x.key === k)?.client) ? 'client' : 'internal');
/* 老记录的原因:客户 → 「客户」(前两种里的哪一种不知道),内部 → 「内部」 */
export const legacyCause = (r: Revision, lang: 'zh' | 'en') => (r.src === 'client' ? (lang === 'zh' ? '客户' : 'Client') : (lang === 'zh' ? '内部' : 'Internal'));

export const STATUS: { key: RoundStatus; zh: string; en: string; fg: string; bg: string }[] = [
  { key: 'collecting', zh: '收集各方意见', en: 'Collecting comments', fg: '#15203a', bg: '#e3e9ee' },
  { key: 'sent', zh: '已发客户确认 · 等回复', en: 'Sent for confirmation · awaiting reply', fg: '#b85c1e', bg: '#fdf1e6' },
  { key: 'confirmed', zh: '客户已确认 · 制作中', en: 'Client confirmed · in production', fg: '#2c5aa0', bg: '#e8eff9' },
  { key: 'delivered', zh: '已出图', en: 'Delivered', fg: '#2f7a5b', bg: '#e6f2ec' },
];
export const statusIdx = (s: RoundStatus | undefined) => Math.max(0, STATUS.findIndex((x) => x.key === s));

/* ---------- 规则(规则设置 · 修改记录;存 app_settings.rules065) ---------- */
export interface RoundRules {
  dueTimes: string[];           // 意见截止时间的可选值(HH:MM)
  dueTime: string;              // 默认
  sources: RevSource[];         // 默认的意见来源
  keyFlags: RevSource[];        // 重点标注的选项(也可以手写)
}
export const DEFAULT_ROUND_RULES: RoundRules = {
  dueTimes: ['12:00', '15:00', '17:00'],
  dueTime: '15:00',
  sources: [
    { id: 'dev', zh: '开发商', en: 'Developer' },
    { id: 'arch', zh: '建筑师', en: 'Architect' },
    { id: 'id', zh: '室内设计', en: 'Interior designer' },
    { id: 'land', zh: '景观', en: 'Landscape' },
    { id: 'mkt', zh: '市场 / 广告', en: 'Marketing / agency' },
  ],
  keyFlags: [
    { id: 'facade', zh: '立面设计大规模修改', en: 'Facade redesigned' },
    { id: 'plan', zh: '户型 / 平面调整', en: 'Unit / floor-plan change' },
    { id: 'land', zh: '景观方案重做', en: 'Landscape scheme redone' },
    { id: 'angle', zh: '角度 / 镜头更换', en: 'Views / shots replaced' },
    { id: 'mat', zh: '材质整体更换', en: 'Materials replaced throughout' },
  ],
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const str = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
function cleanList(raw: unknown, def: RevSource[], max: number): RevSource[] | null {
  const out: RevSource[] = [];
  for (const x of (Array.isArray(raw) ? raw : def).slice(0, max)) {
    const id = str((x as RevSource)?.id, 40), zh = str((x as RevSource)?.zh, 60);
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !zh) return null;
    if (out.some((o) => o.id === id || o.zh === zh)) return null;
    out.push({ id, zh, en: str((x as RevSource)?.en, 80) });
  }
  return out;
}
export function validateRoundRules(raw: unknown): { ok: true; rules: RoundRules } | { ok: false; error: string } {
  const r = (raw || {}) as Partial<RoundRules>;
  const dueTimes = [...new Set((Array.isArray(r.dueTimes) ? r.dueTimes : DEFAULT_ROUND_RULES.dueTimes).map(String).filter((x) => HHMM.test(x)))].sort().slice(0, 8);
  if (!dueTimes.length) return { ok: false, error: '至少要有一个截止时间(如 15:00) / At least one cut-off time is needed (e.g. 15:00)' };
  const dueTime = HHMM.test(String(r.dueTime)) && dueTimes.includes(String(r.dueTime)) ? String(r.dueTime) : dueTimes.includes('15:00') ? '15:00' : dueTimes[0];
  const sources = cleanList(r.sources, DEFAULT_ROUND_RULES.sources, 20);
  if (!sources || !sources.length) return { ok: false, error: '意见来源要有名称、不能重复,至少一个 / Comment sources need a name, must be unique, at least one' };
  const keyFlags = cleanList(r.keyFlags, DEFAULT_ROUND_RULES.keyFlags, 30);
  if (!keyFlags) return { ok: false, error: '重点标注的选项要有名称、不能重复 / Major-change options need a name and must be unique' };
  return { ok: true, rules: { dueTimes, dueTime, sources, keyFlags } };
}

/* ---------- 一轮 ---------- */
export const isRound = (r: Revision | null | undefined): boolean => !!r && r.v === 2;
export const roundsOf = (pk: ServicePackage): Revision[] => revsOf(pk).filter(isRound);
export const lastRound = (pk: ServicePackage): Revision | null => { const l = roundsOf(pk); return l[l.length - 1] || null; };
export const partsOf = (r: Revision): RevPart[] => (Array.isArray(r.parts) ? r.parts : []);
export const sourcesOf = (r: Revision): RevSource[] => (Array.isArray(r.sources) ? r.sources : []);
export const srcName = (r: Revision, id: string, lang: 'zh' | 'en') => { const s = sourcesOf(r).find((x) => x.id === id); return s ? (lang === 'zh' ? s.zh : s.en || s.zh) : id; };
/* 这个来源有没有交代过:写了意见,或注明了「本轮无意见」 */
export const answered = (r: Revision, id: string) => partsOf(r).some((p) => p.src === id && (p.none || !!p.text.trim()));
/* 还没给意见的来源(黄色提示) */
export const missingSources = (r: Revision): RevSource[] => sourcesOf(r).filter((s) => !answered(r, s.id));
/* 写了意见的段(邮件 B 用;「本轮无意见」的不列) */
export const commentParts = (r: Revision): RevPart[] => partsOf(r).filter((p) => !p.none && p.text.trim());
export const lateOpen = (r: Revision): LateComment[] => (r.late || []).filter((l) => !l.movedTo);

/* 能不能开始新一轮:最新的一轮(新格式的)已出图了才行;没有新格式的轮(只有老记录 / 一条都没有)可以直接开 */
export function canStartRound(pk: ServicePackage): boolean {
  const l = lastRound(pk);
  return !l || l.status === 'delivered';
}
/* 新一轮会是第几轮(客户原因的才有轮次;老记录的客户轮也算在里面) */
export const nextRoundNo = (pk: ServicePackage) => revsOf(pk).filter((r) => r.src === 'client').length + 1;
/* 新一轮带出的来源:规则里的默认来源 + 这个业务以前各轮加过的 */
export function sourcesForNew(pk: ServicePackage, rules: RoundRules): RevSource[] {
  const out = rules.sources.map((s) => ({ ...s }));
  for (const r of roundsOf(pk)) for (const s of sourcesOf(r)) if (!out.some((o) => o.id === s.id || o.zh === s.zh)) out.push({ ...s });
  return out;
}

/* 截止时间到了吗(now 是本地时间的毫秒) */
export function dueMs(r: Revision): number | null {
  if (!r.dueDate) return null;
  const t = HHMM.test(r.dueTime || '') ? r.dueTime! : '23:59';
  const d = new Date(`${r.dueDate}T${t}:00`);
  return Number.isFinite(d.getTime()) ? d.getTime() : null;
}
export const pastDue = (r: Revision, now: number) => { const d = dueMs(r); return d !== null && now >= d; };
export const dueText = (r: Revision) => (r.dueDate ? `${r.dueDate.slice(5)} ${r.dueTime || ''}`.trim() : '');

/* 每条记录上的收费标签:免费 / 第 3 轮 · 发 E5 / 收费;内部原因的不计轮次 */
export function feeTag(n: number | undefined, rules: RevRules): { zh: string; en: string; tone: 'free' | 'e5' | 'charge' | 'none' } {
  if (!n) return { zh: '内部原因 · 不计轮次', en: 'Internal · not counted', tone: 'none' };
  if (n >= rules.chargeFrom) return { zh: '收费', en: 'Chargeable', tone: 'charge' };
  if (n === rules.e5Round) return { zh: `第 ${n} 轮 · 发 E5`, en: `Round ${n} · send E5`, tone: 'e5' };
  return { zh: '免费', en: 'Free', tone: 'free' };
}

/* 邮件 B 的占位值:各方意见一方一行 [来源]  意见 */
export function mailBVars(pk: ServicePackage, r: Revision): Record<string, string> {
  const n = roundMap(pk).get(r.id);
  return {
    round: n ? String(n) : '',
    comments: commentParts(r).map((p) => `[${srcName(r, p.src, 'en')}]  ${p.text.trim().replace(/\s*\n\s*/g, '; ')}`).join('\n'),
    key: r.key || '',
    cutoff: dueText(r),
  };
}

/* 一个业务的小结(页签顶上那一行) */
export function summary(pk: ServicePackage) {
  const all = revsOf(pk);
  const rounds = all.filter(isRound);
  return {
    rounds: all.filter((r) => r.src === 'client').length,
    byCause: Object.fromEntries(CAUSE_KEYS.map((k) => [k, rounds.filter((r) => (r.causes || []).includes(k)).length])) as Record<RevCause, number>,
    key: rounds.filter((r) => !!r.key).length,
    errors: rounds.reduce((a, r) => a + (r.status === 'delivered' ? r.errors || 0 : 0), 0),
    legacy: all.length - rounds.length,
  };
}

/* ---------- 提醒 / 待办 / 总览的数(REQ-071 里依赖 065 的) ---------- */
export interface RoundAlert {
  type: 'unsent' | 'key';           // unsent = 过了截止时间还在收集意见;key = 这一轮有重点标注(还没出图)
  p: Project; pi: number; pk: ServicePackage; r: Revision; round: number;
}
export function roundAlerts(projects: Project[], now: number): RoundAlert[] {
  const out: RoundAlert[] = [];
  for (const p of projects) {
    if (p.archived || p.stage === 'complete' || p.stage === 'invoice') continue;
    (p.packages || []).forEach((pk, pi) => {
      const rm = roundMap(pk);
      for (const r of roundsOf(pk)) {
        const round = rm.get(r.id) || 0;
        if (r.status === 'collecting' && pastDue(r, now)) out.push({ type: 'unsent', p, pi, pk, r, round });
        if (r.key && r.status !== 'delivered') out.push({ type: 'key', p, pi, pk, r, round });
      }
    });
  }
  return out;
}
/* 我的待办:我负责的项目里,过了截止时间还没「汇总发确认」的轮 */
export const roundTodos = (alerts: RoundAlert[], me: { name: string }) => alerts.filter((a) => a.type === 'unsent' && (a.p.owners || []).includes(me.name));

/* 总览的两个数(按月):
   · 内部查出错误数 = 这个月出图的轮,平均每次查出几处(REQ-077:只算深圳做的业务,第三方的不算);
   · 截止后插进来的修改 = 这个月有几次「已发客户确认之后又来的意见,被记到下一轮」。 */
export function monthStats(projects: Project[], month: string) {
  let outs = 0, errors = 0, late = 0;
  for (const p of projects) for (const pk of p.packages || []) for (const r of roundsOf(pk)) {
    if (!isThird(pk) && r.status === 'delivered' && r.outAt && localDay(new Date(r.outAt)).slice(0, 7) === month) { outs++; errors += r.errors || 0; }
    for (const l of r.late || []) if (localDay(new Date(l.at)).slice(0, 7) === month) late++;
  }
  return { outs, errors, avgErrors: outs ? Math.round((errors / outs) * 10) / 10 : null, late };
}
export const prevMonth = (month: string) => { const [y, m] = month.split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; };
