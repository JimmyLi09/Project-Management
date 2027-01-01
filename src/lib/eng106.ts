/* ===== REQ-106 · 工程师能力矩阵(技术方向 × 动作)—— 纯函数,前后端和单元测试共用 =====
   工程师线的人(职位级别在工程师线上,REQ-105)有自己的一张能力矩阵:
   - 列 = 技术方向。出厂 4 个(附录 C):LED、投影(含融合)、电视 · MAXHUB、中控。PD / BD 可以加、改名、停用 / 启用
     (停用的方向这一列不显示、不算进晋级条件,已有的级别和记录留在库里,启用后恢复)。
   - 级别和 PM 的能力矩阵一样:0 未学 / 1 了解 / 2 可协助 / 3 可独立 / 4 可带教。
   - 每个方向 6 个动作(附录 C),所有方向用同一份清单,PD / BD 可以改文字。每个动作 0 – 3(未做过 / 看过 / 指导下做 / 独立做),
     和 PM 矩阵的 8 个动作一个做法(REQ-081):带教人、PD / BD 逐个点;达到条件时系统「建议」升到某一级,不自动改级别,也不自动降级。
   - 晋级条件里「N 个方向可独立」「1 个可带教」按这张矩阵自动算(只数没有停用的方向)。
   和 PM 的能力矩阵(skill_levels)是两份数据,互不影响:工程师线的人原来在 PM 矩阵里的级别不删、不搬,在成长档案里列一行「备查」。 */
import { lvName } from './train';
import { charLen, nameKey, type Msg } from './biz086';
import type { SkillRules } from './skill081';

export const ENG_ACT_N = 6;
export const ENG_DIR_MAX = 20;            // 最多 20 个技术方向(开发定)
export const DIR_NAME_MAX = 20;           // 中文名最多 20 个字(和 REQ-086 加业务一样)
export const DIR_NAME_EN_MAX = 40;
export const DIRS_CFG_KEY = 'engdirs';    // tr_config 里的一行(PD / BD 改过才有;没有 = 出厂 4 个)
export const ENG_RULES_KEY = 'rules106';  // app_settings 里的一行(PD / BD 改过才有;没有 = 出厂值)

export interface EngDir { key: string; zh: string; en: string; off?: boolean }
/* 附录 C */
export const DEFAULT_ENG_DIRS: EngDir[] = [
  { key: 'led', zh: 'LED', en: 'LED' },
  { key: 'prj', zh: '投影(含融合)', en: 'Projection (incl. blending)' },
  { key: 'tv', zh: '电视 · MAXHUB', en: 'TV · MAXHUB' },
  { key: 'ctrl', zh: '中控', en: 'Control system' },
];
export const BUILTIN_DIR_KEYS = DEFAULT_ENG_DIRS.map((x) => x.key);
/* 6 个动作(附录 C,逐字)。升级建议的条件沿用 REQ-081:都 ≥ 1 → 了解;都 ≥ 2 → 可协助;
   「可独立」原来是 8 个里 6 个到「独立做」、其余 ≥ 2 —— 6 个动作按同样的比例是 5 个(最多 1 个还没到「独立做」) */
export const DEFAULT_ENG_RULES: SkillRules = {
  acts: [
    { zh: '需求确认:尺寸、型号、内容来源、要不要融合 / 中控', en: 'Requirements: size, model, content source, whether blending / a control system is needed' },
    { zh: '现场勘测:尺寸、墙面和结构、电源、进场路线、环境光', en: 'Site survey: dimensions, wall and structure, power, access route, ambient light' },
    { zh: '技术方案:系统图、设备清单', en: 'Technical proposal: system diagram, equipment list' },
    { zh: '施工图纸:机位 / 铁架 / 线路的规格和数量,交给 Main Con 和电工', en: 'Construction drawings: specs and quantities of positions / frames / cabling, for the Main Con and electrician' },
    { zh: '设备选型和供应商对接:参数核对、生产周期倒推、备品', en: 'Equipment selection and suppliers: check the specs, plan back from lead times, spares' },
    { zh: '到货测试和按图核对:到货检查、铁架 / 支架 / 线路对图', en: 'Delivery test and check against drawings: incoming inspection; frames / brackets / cabling match the drawings' },
  ],
  aware: 1, assist: 2, indepFull: 5, indepRest: 2,
};
/* 每一级怎么到(附录 C;显示在矩阵下面) */
export const ENG_LEVEL_HOW: { v: number; zh: string; en: string }[] = [
  { v: 1, zh: '读完这个方向的知识库、通过产品基础测验', en: 'Has read this direction’s knowledge base and passed the product basics quiz' },
  { v: 2, zh: '跟过一次勘测、照真实项目画过一份图纸(带教人改过)、和供应商核对过一次设备清单', en: 'Has joined one site survey, drawn one set of drawings from a real project (corrected by the mentor) and checked one equipment list with a supplier' },
  { v: 3, zh: '独立完成一个项目的勘测 + 方案 + 图纸 + 设备核对,带教人只审不改', en: 'Has completed one project’s survey + proposal + drawings + equipment check independently; the mentor reviews without correcting' },
  { v: 4, zh: '能带 Junior Engineer 做这个方向,PD / BD 指定', en: 'Can mentor a Junior Engineer in this direction; set by PD / BD' },
];

/* 级别的来源(记在 eng_levels / eng_log 里) */
export const ENG_SOURCES = ['manual', 'init', 'acts', 'stage'] as const;
export type EngSource = typeof ENG_SOURCES[number];
export const engSourceName = (s: string, lang: 'zh' | 'en') => {
  const m: Record<string, [string, string]> = { manual: ['手动调整', 'Manual change'], init: ['初始化', 'Initial set-up'], acts: ['依据动作明细采纳', 'Adopted from the action details'], stage: ['关卡', 'Stage'] };
  return (m[s] || [s, s])[lang === 'zh' ? 0 : 1];
};

const clip = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
/* 库里存的那一行 → 技术方向清单;没存过、存坏了 = 出厂 4 个 */
export function normDirs(raw: unknown): EngDir[] {
  if (!Array.isArray(raw)) return DEFAULT_ENG_DIRS.map((x) => ({ ...x }));
  const out: EngDir[] = [];
  for (const x of raw as Partial<EngDir>[]) {
    const key = clip(x?.key), zh = clip(x?.zh);
    if (!/^[a-z][0-9a-z]{1,11}$/.test(key) || !zh || out.some((y) => y.key === key)) continue;
    out.push({ key, zh, en: clip(x?.en) || zh, ...(x?.off ? { off: true } : {}) });
  }
  return out.length ? out : DEFAULT_ENG_DIRS.map((x) => ({ ...x }));
}
export const activeDirs = (list: EngDir[]) => list.filter((x) => !x.off);
export const dirLabel = (list: EngDir[], key: string, lang: 'zh' | 'en') => { const x = list.find((y) => y.key === key); return x ? (lang === 'zh' ? x.zh : x.en || x.zh) : key; };
export const isDefaultDirs = (list: EngDir[]) => JSON.stringify(list) === JSON.stringify(DEFAULT_ENG_DIRS);

/* 名字的检查:中文必填、最多 20 个字;English 可以不填(= 用中文);不能和已有的方向(停用的也算)重名 —— 全角 / 半角、大小写、空格不算差别 */
export function checkDirName(list: EngDir[], zh0: unknown, en0: unknown, self?: string): Msg | null {
  const zh = clip(zh0), en = clip(en0);
  if (!zh) return { zh: '中文名必填', en: 'A Chinese name is required' };
  if (charLen(zh) > DIR_NAME_MAX) return { zh: `中文名最多 ${DIR_NAME_MAX} 个字`, en: `The Chinese name can be at most ${DIR_NAME_MAX} characters` };
  if (charLen(en) > DIR_NAME_EN_MAX) return { zh: `English 最多 ${DIR_NAME_EN_MAX} 个字符`, en: `The English name can be at most ${DIR_NAME_EN_MAX} characters` };
  for (const n of [zh, en || zh]) {
    const hit = list.find((d) => d.key !== self && (nameKey(d.zh) === nameKey(n) || nameKey(d.en || d.zh) === nameKey(n)));
    if (hit) return { zh: `和已有的技术方向「${hit.zh}」${hit.off ? '(已停用)' : ''}重名了,换一个名字`, en: `That name is already used by the direction “${hit.en || hit.zh}”${hit.off ? ' (disabled)' : ''} — pick another name` };
  }
  return null;
}
export const cleanDirName = (zh: unknown, en: unknown) => ({ zh: clip(zh), en: clip(en) || clip(zh) });
/* 新方向的 key:d + 5 位小写字母 / 数字(出厂 4 个的 key 不会撞:它们不是这个样子) */
export function newDirKey(used: Iterable<string>, rnd: () => number = Math.random): string {
  const taken = new Set([...BUILTIN_DIR_KEYS, ...used]);
  for (let i = 0; i < 1000; i++) {
    let k = 'd';
    for (let j = 0; j < 5; j++) k += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rnd() * 36) % 36];
    if (!taken.has(k)) return k;
  }
  throw new Error('生成不了新的技术方向编号 / Could not create a new direction key');
}

/* 晋级条件用:没有停用的方向里,到了这一级(或更高)的有几个。「可带教」也算到了「可独立」 */
export const engCount = (levels: Record<string, number>, dirs: EngDir[], level: number) => activeDirs(dirs).filter((x) => (levels[x.key] || 0) >= level).length;
/* 只留没有停用的方向的级别(给晋级条件、成长档案) */
export const activeLevels = (levels: Record<string, number>, dirs: EngDir[]): Record<string, number> => Object.fromEntries(activeDirs(dirs).map((x) => [x.key, levels[x.key] || 0]));

/* 「备查:原来在 PM 的能力矩阵里 ……」那一行。rows = 这个人在 PM 矩阵里不是「未学」的业务 */
export interface OldPmLevel { biz: string; zh: string; en: string; level: number }
export function oldPmText(rows: OldPmLevel[], lang: 'zh' | 'en'): string {
  if (lang === 'zh') return rows.length ? `备查:原来在 PM 的能力矩阵里 —— ${rows.map((r) => `${r.zh}「${lvName(r.level, 'zh')}」`).join('、')}(没有删,也没有搬过来;换回 PM 线就重新显示)` : '备查:原来在 PM 的能力矩阵里都是「未学」';
  return rows.length ? `For reference — previously in the PM matrix: ${rows.map((r) => `${r.en || r.zh} “${lvName(r.level, 'en')}”`).join(', ')} (kept as is, not copied over; shown again if they move back to the PM line)` : 'For reference — previously in the PM matrix: everything was “Not started”';
}

/* 给页面的一行 */
export interface EngLogRow { id: number; user: string; dir: string; from: number; to: number; source: string; reason: string; by: string; at: number }
