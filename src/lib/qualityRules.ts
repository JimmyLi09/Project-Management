/* ===== REQ-070 · 质量分的规则(跟着 KPI 规则版本走:KpiRules.quality)=====
   单独一个文件:kpi.ts(规则校验)和 quality.ts(算分)都要用,避免互相 import。
   · 5 个指标的权重,合计必须是 100;
   · 「修改轮数(PM 原因)」换算:平均每个项目 ≤ pmFull 轮 = 100 分,≥ pmZero 轮 = 0 分,中间按比例;
   · 晋级线 line(质量分 ≥ 75)、关注线 watch(60)、积分连续几个季度 quarters(2);
   · 流程执行里两封邮件的期限:M1 开完后 e1Days 个工作日内发 E1;第 3 轮开始后 e5Days 个工作日内发 E5。
   REQ-098(JM 1222):多两样,只给「建议补训」用,**不参与算分**:
   · 短板线 weak:某一项的得分低于它 = 短板。出厂 = 关注线;老的规则版本里没有这一项 → 用那一版自己的关注线;
   · 对应表 fixMap:5 项各对应哪几个管理模块(附录 H),PD / BD 可以改;某一项留空 = 这一项不出建议。 */
export type QKey = 'gate' | 'pmRounds' | 'recover' | 'process' | 'sz';
export const Q_KEYS: QKey[] = ['gate', 'pmRounds', 'recover', 'process', 'sz'];
export const Q_DEFS: Record<QKey, { zh: string; en: string; howZh: string; howEn: string; srcZh: string; srcEn: string }> = {
  gate: { zh: '闸门准时率', en: 'Gate on-time rate', howZh: '每个确认节点按时完成的比例；客户设计变更、资料逾期造成的延期不算', howEn: 'Share of sign-off gates completed on time; delays caused by client design changes or late materials are not counted', srcZh: '排期 + 延期记录', srcEn: 'Schedule + delay records' },
  pmRounds: { zh: '修改轮数（PM 原因）', en: 'Revision rounds (PM cause)', howZh: '平均每个项目有几轮修改标了「PM 交代有误」；客户和制作原因不算', howEn: 'Average rounds per project marked “PM briefing error”; client and production causes are not counted', srcZh: '修改记录', srcEn: 'Revision records' },
  recover: { zh: '修改费回收率', en: 'Revision fee recovery', howZh: '应收费的轮数里，客户已确认收费的比例', howEn: 'Share of chargeable rounds the client has confirmed', srcZh: '修改记录', srcEn: 'Revision records' },
  process: { zh: '流程执行', en: 'Process compliance', howZh: '3 次交接会议按时开 + E1 / B / DC / E4 / E5 按时发出的比例', howEn: 'Share of the 3 handover meetings held on time and E1 / B / DC / E4 / E5 sent on time', srcZh: '平台记录', srcEn: 'Platform records' },
  sz: { zh: '深圳组长评分', en: 'Shenzhen team-lead score', howZh: '这个项目用到的各组组长各打 3 题（1 – 5 分），取平均。组长没有账号：FW 收齐后在平台上按组填', howEn: 'Each Shenzhen team lead on the project scores 3 questions (1 – 5), averaged. Leads have no accounts — FW enters them by group', srcZh: '项目结束评分卡', srcEn: 'Project-end scorecards' },
};
export const qName = (k: QKey, lang: 'zh' | 'en') => (lang === 'zh' ? Q_DEFS[k].zh : Q_DEFS[k].en);

export interface QualityRules {
  weights: Record<QKey, number>;
  pmFull: number;
  pmZero: number;
  line: number;
  watch: number;
  quarters: number;
  e1Days: number;
  e5Days: number;
  weak: number;                        // REQ-098:短板线
  fixMap: Record<QKey, string[]>;      // REQ-098:质量分的项 → 建议补训的管理模块
}
/* REQ-098 · 附录 H:质量分 5 项 → 建议补训的模块 */
export const DEFAULT_FIXMAP_098: Record<QKey, string[]> = { gate: ['M2', 'M4'], pmRounds: ['M7'], recover: ['M7'], process: ['M3'], sz: ['M3', 'M7'] };
export const FIXMAP_MAX_098 = 6;
const MOD_ID_RE = /^M\d{1,2}$/;
export const DEFAULT_QUALITY: QualityRules = {
  weights: { gate: 30, pmRounds: 15, recover: 20, process: 15, sz: 20 },
  pmFull: 0.2, pmZero: 1.2, line: 75, watch: 60, quarters: 2, e1Days: 2, e5Days: 1,
  weak: 60, fixMap: DEFAULT_FIXMAP_098,
};
export const qWeightSum = (w: Record<QKey, number>) => Q_KEYS.reduce((a, k) => a + (Number(w[k]) || 0), 0);

const n1 = (v: unknown, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.round(n * 10) / 10 : d; };
/* 没传(老的规则版本里没有这一块)= 出厂值。传了就校验:权重合计必须 100 */
export function validateQuality(raw: unknown): { ok: true; rules: QualityRules } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, rules: JSON.parse(JSON.stringify(DEFAULT_QUALITY)) as QualityRules };
  const r = raw as Partial<QualityRules>;
  const weights = {} as Record<QKey, number>;
  for (const k of Q_KEYS) {
    const v = Number((r.weights || {})[k] ?? DEFAULT_QUALITY.weights[k]);
    if (!Number.isFinite(v) || v < 0 || v > 100) return { ok: false, error: `「${Q_DEFS[k].zh}」的权重填 0 – 100 / Weight of “${Q_DEFS[k].en}” must be 0 – 100` };
    weights[k] = Math.round(v * 10) / 10;
  }
  const sum = Math.round(qWeightSum(weights) * 10) / 10;
  if (sum !== 100) return { ok: false, error: `质量分 5 个指标的权重加起来必须是 100%（现在是 ${sum}%） / The five quality weights must add up to 100% (now ${sum}%)` };
  const pmFull = n1(r.pmFull, DEFAULT_QUALITY.pmFull), pmZero = n1(r.pmZero, DEFAULT_QUALITY.pmZero);
  if (pmFull < 0 || pmZero > 50 || pmZero <= pmFull) return { ok: false, error: '修改轮数（PM 原因）：0 分线要大于满分线 / Revision rounds (PM cause): the zero-score line must be above the full-score line' };
  const line = n1(r.line, DEFAULT_QUALITY.line), watch = n1(r.watch, DEFAULT_QUALITY.watch);
  if (line <= 0 || line > 100 || watch < 0 || watch >= line) return { ok: false, error: '晋级线要在 1 – 100，关注线要低于晋级线 / The promotion line must be 1 – 100 and the watch line below it' };
  const int = (v: unknown, d: number) => { const n = Number(v ?? d); return Number.isInteger(n) ? n : NaN; };
  const quarters = int(r.quarters, DEFAULT_QUALITY.quarters), e1Days = int(r.e1Days, DEFAULT_QUALITY.e1Days), e5Days = int(r.e5Days, DEFAULT_QUALITY.e5Days);
  if (!(quarters >= 1 && quarters <= 8)) return { ok: false, error: '积分连续几个季度：填 1 – 8 / Consecutive quarters must be 1 – 8' };
  if (!(e1Days >= 0 && e1Days <= 30) || !(e5Days >= 0 && e5Days <= 30)) return { ok: false, error: 'E1 / E5 的期限填 0 – 30 个工作日 / E1 / E5 deadlines must be 0 – 30 working days' };
  /* REQ-098:短板线、对应表。老版本没有 → 短板线 = 这一版的关注线,对应表 = 附录 H */
  const weak = r.weak === undefined || r.weak === null ? watch : n1(r.weak, NaN);
  if (!(weak >= 0 && weak <= 100)) return { ok: false, error: '短板线填 0 – 100 / The weak-item line must be 0 – 100' };
  const fixMap = {} as Record<QKey, string[]>;
  const rawMap = r.fixMap as Partial<Record<QKey, unknown>> | undefined | null;
  if (rawMap !== undefined && rawMap !== null && (typeof rawMap !== 'object' || Array.isArray(rawMap))) return { ok: false, error: '建议补训的对应表格式不对 / Invalid remedial mapping' };
  for (const k of Q_KEYS) {
    const v = rawMap ? rawMap[k] : undefined;
    if (v === undefined) { fixMap[k] = rawMap ? [] : [...DEFAULT_FIXMAP_098[k]]; continue; }
    if (!Array.isArray(v)) return { ok: false, error: `「${Q_DEFS[k].zh}」对应的模块格式不对 / Invalid modules for “${Q_DEFS[k].en}”` };
    const ids = [...new Set(v.map((x) => String(x ?? '').trim()))];
    if (ids.some((x) => !MOD_ID_RE.test(x))) return { ok: false, error: `「${Q_DEFS[k].zh}」对应的模块只能选管理模块(编号是 M 加数字,例如 M3) / “${Q_DEFS[k].en}” can only map to management modules (ids like M3)` };
    if (ids.length > FIXMAP_MAX_098) return { ok: false, error: `「${Q_DEFS[k].zh}」最多对应 ${FIXMAP_MAX_098} 个模块 / “${Q_DEFS[k].en}” can map to at most ${FIXMAP_MAX_098} modules` };
    fixMap[k] = ids;
  }
  return { ok: true, rules: { weights, pmFull, pmZero, line, watch, quarters, e1Days, e5Days, weak, fixMap } };
}

/* 平均每个项目几轮「PM 交代有误」→ 0 – 100 分(越低越好) */
export function pmRoundsScore(avg: number | null, q: Pick<QualityRules, 'pmFull' | 'pmZero'>): number | null {
  if (avg === null) return null;
  if (avg <= q.pmFull) return 100;
  if (avg >= q.pmZero) return 0;
  return Math.round(((q.pmZero - avg) / (q.pmZero - q.pmFull)) * 100);
}
