/* ===== REQ-081 · 能力矩阵:每个业务 8 个动作明细与升级建议(纯函数,前后端共用) =====
   能力矩阵每个「人 × 业务」的格子后面有 8 个动作,每个动作一个等级:0 未做过 / 1 看过 / 2 指导下做 / 3 独立做。
   动作明细是判断的依据:达到条件时系统「建议」升到某一级,不自动改等级,也不自动降级。
   - 谁能点动作的等级:带教人(只对自己带的人)、PD / BD;本人只读。
   - 谁能改能力矩阵的等级:仍然只有 PD / BD(REQ-062)。有建议时带教人可以「申请升级」,PD / BD 点「采纳」才改;PD / BD 也可以不等申请直接采纳。
   - 「可带教」不出建议,仍由 PD / BD 指定。小测验、带教人签核照旧;派项目限制仍然只看格子的等级。
   8 个动作的文字和升级建议的条件在「规则设置 → 每周带教」里改,这里只有出厂值;7 个业务共用一套。 */
import { lvName } from './train';

export const ACT_N = 8;
export const ACT_TEXT_MAX = 60;
export const ACT_LEVELS: [string, string][] = [['未做过', 'Never done'], ['看过', 'Watched'], ['指导下做', 'With guidance'], ['独立做', 'On their own']];
export const actLevelName = (v: number, lang: 'zh' | 'en') => ACT_LEVELS[Math.max(0, Math.min(3, v))][lang === 'zh' ? 0 : 1];
export interface SkillRules {
  acts: { zh: string; en: string }[];   // 8 个动作的文字
  aware: number;       // 8 个动作都 ≥ 几 → 建议「了解」
  assist: number;      // 8 个动作都 ≥ 几 → 建议「可协助」
  indepFull: number;   // 至少几个到「独立做」(3)……
  indepRest: number;   // ……其余都 ≥ 几 → 建议「可独立」
}
export const DEFAULT_SKILL_RULES: SkillRules = {
  acts: [
    { zh: '读懂资料，列出缺项', en: 'Read the material and list what is missing' },
    { zh: '写交代单给深圳', en: 'Write the brief for Shenzhen' },
    { zh: '排期，并和深圳确认', en: 'Schedule and confirm it with Shenzhen' },
    { zh: '把各方意见汇总成清单', en: 'Consolidate everyone’s comments into one list' },
    { zh: '向客户专业地解释', en: 'Explain professionally to the client' },
    { zh: '客户提新要求时给两个方案', en: 'Offer two options when the client asks for something new' },
    { zh: '设计变更：当天发邮件、改日期', en: 'Design change: email and re-date the same day' },
    { zh: '发出前自查，并标明 WIP / 待确认 / Final', en: 'Self-check before sending; mark WIP / For confirmation / Final' },
  ],
  aware: 1, assist: 2, indepFull: 6, indepRest: 2,
};
const int = (x: unknown) => (typeof x === 'number' && Number.isInteger(x) ? x : typeof x === 'string' && /^\d+$/.test(x.trim()) ? Number(x.trim()) : NaN);
/* REQ-106:工程师能力矩阵是 6 个动作,规则的结构一样 —— n = 动作的个数,def = 没填时用的出厂值(不传 = 原来 PM 的 8 个) */
export function validateSkillRules(x: unknown, n: number = ACT_N, def: SkillRules = DEFAULT_SKILL_RULES): { ok: true; rules: SkillRules } | { ok: false; error: string } {
  const v = (x && typeof x === 'object' ? x : {}) as Partial<SkillRules>;
  const src = Array.isArray(v.acts) ? v.acts : def.acts;
  if (src.length !== n) return { ok: false, error: `动作要正好 ${n} 个 / There must be exactly ${n} actions` };
  const acts: { zh: string; en: string }[] = [];
  for (const a of src) {
    const zh = String((a as { zh?: unknown })?.zh ?? '').replace(/\s+/g, ' ').trim(), en = String((a as { en?: unknown })?.en ?? '').replace(/\s+/g, ' ').trim();
    if (!zh) return { ok: false, error: '每个动作都要有中文 / Every action needs its Chinese text' };
    if (zh.length > ACT_TEXT_MAX || en.length > ACT_TEXT_MAX * 2) return { ok: false, error: `动作的文字太长(中文最多 ${ACT_TEXT_MAX} 字) / The action text is too long (${ACT_TEXT_MAX} Chinese characters at most)` };
    acts.push({ zh, en });
  }
  const r = { aware: int(v.aware ?? def.aware), assist: int(v.assist ?? def.assist), indepFull: int(v.indepFull ?? def.indepFull), indepRest: int(v.indepRest ?? def.indepRest) };
  if (!(r.aware >= 1 && r.aware <= 3)) return { ok: false, error: '「了解」的条件:每个动作至少要到 1 – 3 / “Aware”: every action must reach 1 to 3' };
  if (!(r.assist >= r.aware && r.assist <= 3)) return { ok: false, error: '「可协助」的条件不能比「了解」低,最高 3 / “Can assist” cannot be lower than “Aware” and is 3 at most' };
  if (!(r.indepFull >= 1 && r.indepFull <= n)) return { ok: false, error: `「可独立」要几个动作到「独立做」:1 – ${n} / “Independent”: 1 to ${n} actions on their own` };
  if (!(r.indepRest >= r.assist && r.indepRest <= 3)) return { ok: false, error: '「可独立」其余动作的条件不能比「可协助」低,最高 3 / “Independent”: the rest cannot be lower than “Can assist” and is 3 at most' };
  return { ok: true, rules: { acts, ...r } };
}

/* 没填的动作 = 0 */
export const fillActs = (acts: Partial<Record<number, number>> | number[] | undefined, n: number = ACT_N): number[] =>
  Array.from({ length: n }, (_, i) => { const v = Array.isArray(acts) ? acts[i] : acts?.[i + 1]; return typeof v === 'number' && v >= 0 && v <= 3 ? v : 0; });
export const hasActs = (acts: number[]) => acts.some((x) => x > 0);

/* 升级建议:最高到「可独立」(3);没到任何条件 = null。只是建议 —— 比现在的等级高才显示 */
export function suggestLevel(acts: number[], r: SkillRules): 1 | 2 | 3 | null {
  if (!acts.length || acts.length !== r.acts.length) return null;
  const min = Math.min(...acts), full = acts.filter((x) => x === 3).length;
  if (full >= r.indepFull && min >= r.indepRest) return 3;
  if (min >= r.assist) return 2;
  if (min >= r.aware) return 1;
  return null;
}
/* 建议比现在的等级高才算有建议 */
export const liveSuggest = (acts: number[], level: number, r: SkillRules): 1 | 2 | 3 | null => { const s = suggestLevel(acts, r); return s != null && s > level ? s : null; };
/* 「8 个动作里 6 个到「独立做」,其余不低于「指导下做」→ 建议升到「可独立」」 */
export function suggestReason(acts: number[], s: number, r: SkillRules, lang: 'zh' | 'en'): string {
  const full = acts.filter((x) => x === 3).length, n = acts.length;
  const L = (v: number) => actLevelName(v, lang), to = lvName(s, lang);
  if (lang === 'zh') {
    if (s === 3) return `${n} 个动作里 ${full} 个到「${L(3)}」，其余不低于「${L(r.indepRest)}」→ 建议升到「${to}」`;
    return `${n} 个动作都不低于「${L(s === 2 ? r.assist : r.aware)}」→ 建议升到「${to}」`;
  }
  if (s === 3) return `${full} of ${n} actions are “${L(3)}” and the rest are at least “${L(r.indepRest)}” → suggest “${to}”`;
  return `All ${n} actions are at least “${L(s === 2 ? r.assist : r.aware)}” → suggest “${to}”`;
}
/* 写进评估记录(skill_log)的原因:「依据:动作明细(…)」—— 存中文一句,和别的日志一样 */
export const adoptReason = (acts: number[], s: number, r: SkillRules, applicant?: string) =>
  `依据：动作明细（${suggestReason(acts, s, r, 'zh').replace(/\s*→.*$/, '')}）${applicant ? `；${applicant} 申请` : ''}`;
/* 规则的一句话(页面下面的说明) */
/* quiz = 末尾那句「小测验和带教人签核照旧」(PM 的矩阵有;REQ-106 工程师的矩阵没有这回事,不带) */
export const rulesText = (r: SkillRules, lang: 'zh' | 'en', quiz = true) => (lang === 'zh'
  ? `${r.acts.length} 个动作都 ≥ ${r.aware} → 了解；都 ≥ ${r.assist} → 可协助；至少 ${r.indepFull} 个到 3 且其余 ≥ ${r.indepRest} → 可独立。「可带教」仍由 PD / BD 指定。${quiz ? '小测验和带教人签核照旧。' : ''}`
  : `All ${r.acts.length} actions ≥ ${r.aware} → Aware; all ≥ ${r.assist} → Can assist; at least ${r.indepFull} at 3 and the rest ≥ ${r.indepRest} → Independent. “Can mentor” is still set by PD / BD.${quiz ? ' Quizzes and mentor sign-off are unchanged.' : ''}`);

/* ── 给页面的数据 ── */
export type ReqStatus = 'pending' | 'approved' | 'rejected' | 'void';
export interface SkillReq { id: number; user: string; biz: string; from: number; to: number; status: ReqStatus; by: string; at: number; decidedBy: string; decidedAt: number | null; note: string }
export interface SkillCell {
  acts: number[];                 // 8 个动作的等级
  by: string; at: number;         // 最近一次是谁、什么时候改的
  suggest: 1 | 2 | 3 | null;      // 比现在的等级高的建议
  req: SkillReq | null;           // 还在等 PD / BD 处理的申请
  last: SkillReq | null;          // 最近一次处理完的申请(采纳 / 不采纳)
}
