/* ===== REQ-067 · 项目成员:复杂度、后备 PM =====
   纯函数,前后端、单元测试都用。
   · 复杂度:简单 / 标准 / 复杂。PD / BD(含 FW)人工判断,系统不自动算;「复杂」的参考定义在规则设置里改文字。
     老项目没有这一位 = 还没定(总览提示 PD / BD 补),和原来的「难度」(积分用)是两回事,两个都留(JM 1130)。
   · 负责 PM = owners[0](项目的第一个负责人);后备 PM = backupPm。标准和复杂项目必须有后备 PM。
   · 指派时的 4 种提示(原型):
       等级不够      —— 复杂项目的负责 PM 每个业务都要「可独立」(JM 1130);其他项目沿用 REQ-062「至少一个业务可协助」;
                       后备 PM 每个业务至少「可协助」。跟 REQ-062「派项目限制」开关走:开着 = 红(不能保存),关着 = 只提醒(JM 1130);
       已带复杂项目  —— 黄:写原因后可以保存。上限按 PM 级别在规则设置里改(默认都是 1;JM 1130「看 PM 资质和公司项目情况再定」);
       没有后备      —— 红(标准 / 复杂项目);
       后备和负责相同 —— 红。
   · 「在带」:当负责 PM、还没进「完成 / 开票」、没归档的正式项目(售前记录不算)。 */
import { ASSIST, INDEPENDENT, bizLabel, lvName, projectBizs, PM_LEVELS } from './train';
import { isApproach } from './approach';
import type { Project } from './types';

type Lang = 'zh' | 'en';
export type Complexity = 'simple' | 'standard' | 'complex';
export const COMPLEXITIES: { key: Complexity; zh: string; en: string }[] = [
  { key: 'simple', zh: '简单', en: 'Simple' },
  { key: 'standard', zh: '标准', en: 'Standard' },
  { key: 'complex', zh: '复杂', en: 'Complex' },
];
export const isComplexity = (x: unknown): x is Complexity => COMPLEXITIES.some((c) => c.key === x);
export const complexityName = (c: string | undefined, lang: Lang) => { const f = COMPLEXITIES.find((x) => x.key === c); return f ? (lang === 'zh' ? f.zh : f.en) : (lang === 'zh' ? '未定' : 'Not set'); };
export const needsBackup = (c: string | undefined) => c === 'standard' || c === 'complex';

/* ---------- 规则设置 ---------- */
export type LevelKey = 'coord' | 'pm' | 'senior' | 'director' | 'none';
export const LEVEL_KEYS: LevelKey[] = ['coord', 'pm', 'senior', 'director', 'none'];
export const levelKeyName = (k: LevelKey, lang: Lang) => (k === 'none' ? (lang === 'zh' ? '未设级别' : 'No level set') : PM_LEVELS.find((x) => x.v === k)?.[lang] || k);
export interface TeamRules {
  defZh: string;                          // 「复杂」的参考定义(显示在复杂度旁边)
  defEn: string;
  maxComplex: Record<LevelKey, number>;   // 每人同时最多带几个复杂项目(按 PM 级别)
}
export const DEFAULT_TEAM_RULES: TeamRules = {
  defZh: '全套项目，或顾问 ≥ 3 方，或图量 ≥ 15 张',
  defEn: 'A full-package project, or 3 or more consultants, or 15 or more images',
  maxComplex: { coord: 1, pm: 1, senior: 1, director: 1, none: 1 },
};
export function validateTeamRules(raw: unknown): { ok: true; rules: TeamRules } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<TeamRules>;
  const defZh = String(r.defZh ?? '').trim().slice(0, 200), defEn = String(r.defEn ?? '').trim().slice(0, 300);
  if (!defZh || !defEn) return { ok: false, error: '「复杂」的参考定义中英文都要写 / Write the complex-project definition in both languages' };
  const maxComplex = {} as Record<LevelKey, number>;
  for (const k of LEVEL_KEYS) {
    const v = Number((r.maxComplex as Record<string, unknown> | undefined)?.[k] ?? DEFAULT_TEAM_RULES.maxComplex[k]);
    if (!Number.isInteger(v) || v < 0 || v > 20) return { ok: false, error: '复杂项目上限填 0 – 20 的整数 / The complex-project limit must be a whole number from 0 to 20' };
    maxComplex[k] = v;
  }
  return { ok: true, rules: { defZh, defEn, maxComplex } };
}
export const maxComplexFor = (rules: TeamRules, pmLevel: string) =>
  rules.maxComplex[(LEVEL_KEYS as string[]).includes(pmLevel) ? (pmLevel as LevelKey) : 'none'];

/* ---------- 在带 ---------- */
export const leadOf = (p: Pick<Project, 'owners'>) => (p.owners || [])[0] || '';
const CLOSED = new Set(['complete', 'invoice']);
export const isActive = (p: Project) => !p.archived && !isApproach(p) && !CLOSED.has(p.stage);
export interface Load { complex: number; total: number; backup: number }
export function loadOf(projects: Project[], name: string, exceptPid?: string): Load {
  const out: Load = { complex: 0, total: 0, backup: 0 };
  for (const p of projects) {
    if (p.id === exceptPid || !isActive(p)) continue;
    if (leadOf(p) === name) { out.total += 1; if (p.complexity === 'complex') out.complex += 1; }
    if (p.backupPm === name) out.backup += 1;
  }
  return out;
}

/* ---------- 指派检查 ---------- */
export interface Person { name: string; role: string; pmLevel: string; levels: Record<string, number> }
export type CheckKind = 'noComplexity' | 'noLead' | 'leadLevel' | 'leadAssist' | 'backupLevel' | 'noBackup' | 'same' | 'complexLoad';
export type Tone = 'red' | 'yellow' | 'note';
export interface TeamCheck { kind: CheckKind; tone: Tone; zh: string; en: string }
const fullRole = (role: string) => role === 'director' || role === 'bd';
const names = (bizs: string[], lang: Lang) => bizs.map((b) => bizLabel(b, lang)).join(lang === 'zh' ? '、' : ', ');
const levelsText = (p: Person, bizs: string[], lang: Lang) => bizs.map((b) => `${bizLabel(b, lang)}${lang === 'zh' ? '' : ' '}「${lvName(p.levels[b] || 0, lang)}」`).join(lang === 'zh' ? '、' : ', ');

export function teamChecks(o: {
  complexity: string | undefined; lead: Person | null; backup: Person | null; svcs: string[];
  gate: boolean; leadComplex: number; maxComplex: number;
}): TeamCheck[] {
  const out: TeamCheck[] = [];
  const bizs = projectBizs(o.svcs);
  const lvTone: Tone = o.gate ? 'red' : 'note';
  const tail = (zh: string, en: string) => (o.gate ? [zh, en] : [`${zh}（派项目限制没开，只提醒）`, `${en} (assignment limits are off — reminder only)`]);
  if (!isComplexity(o.complexity)) out.push({ kind: 'noComplexity', tone: 'red', zh: '请选复杂度。', en: 'Choose the complexity.' });
  if (!o.lead) out.push({ kind: 'noLead', tone: 'red', zh: '请选负责 PM。', en: 'Choose the lead PM.' });
  const L = o.lead, B = o.backup;
  if (L && !fullRole(L.role) && bizs.length) {
    if (o.complexity === 'complex') {
      const below = bizs.filter((b) => (L.levels[b] || 0) < INDEPENDENT);
      if (below.length) {
        const [zh, en] = tail(
          `${L.name} 在${levelsText(L, below, 'zh')}。复杂项目的负责 PM 必须在每个业务都「可独立」。新人可以加为「跟项目成员」。`,
          `${L.name} is ${levelsText(L, below, 'en')}. The lead PM of a complex project must be “Independent” in every service. A trainee can join as a shadow member.`);
        out.push({ kind: 'leadLevel', tone: lvTone, zh, en });
      }
    } else if (Math.max(0, ...bizs.map((b) => L.levels[b] || 0)) < ASSIST) {
      const [zh, en] = tail(`${L.name} 在${names(bizs, 'zh')}上还没到「可协助」，不能当负责 PM。`, `${L.name} has not reached “Can assist” in ${names(bizs, 'en')}, so cannot be the lead PM.`);
      out.push({ kind: 'leadAssist', tone: lvTone, zh, en });
    }
  }
  if (L && o.complexity === 'complex' && o.leadComplex >= o.maxComplex) {
    out.push({ kind: 'complexLoad', tone: 'yellow',
      zh: `${L.name} 已经在带 ${o.leadComplex} 个复杂项目。每人同时最多 ${o.maxComplex} 个；PD / BD 可以破例，要写原因。`,
      en: `${L.name} already leads ${o.leadComplex} complex project(s). The limit is ${o.maxComplex} at a time; PD / BD can make an exception with a reason.` });
  }
  if (needsBackup(o.complexity) && !B) out.push({ kind: 'noBackup', tone: 'red', zh: '标准和复杂项目必须指定后备 PM。', en: 'Standard and complex projects need a backup PM.' });
  if (B && L && B.name === L.name) out.push({ kind: 'same', tone: 'red', zh: '后备 PM 不能和负责 PM 是同一个人。', en: 'The backup PM cannot be the same person as the lead PM.' });
  if (B && (!L || B.name !== L.name) && !fullRole(B.role) && bizs.length) {
    const below = bizs.filter((b) => (B.levels[b] || 0) < ASSIST);
    if (below.length) {
      const [zh, en] = tail(`后备 PM ${B.name} 在${levelsText(B, below, 'zh')}。后备 PM 在每个业务至少要「可协助」。`,
        `Backup PM ${B.name} is ${levelsText(B, below, 'en')}. A backup PM must be at least “Can assist” in every service.`);
      out.push({ kind: 'backupLevel', tone: lvTone, zh, en });
    }
  }
  return out;
}
export const blocking = (cs: TeamCheck[]) => cs.filter((c) => c.tone === 'red');
export const needsReason = (cs: TeamCheck[]) => cs.some((c) => c.tone === 'yellow');

/* ---------- 总览「没有后备 PM」(只有 PD / BD 看到)---------- */
export interface TeamAlert { noBackup: Project[]; noComplexity: Project[] }
export function teamAlerts(projects: Project[]): TeamAlert {
  const act = projects.filter((p) => isActive(p) && (p.owners || []).length > 0);
  return {
    noBackup: act.filter((p) => needsBackup(p.complexity) && !p.backupPm),
    noComplexity: act.filter((p) => !isComplexity(p.complexity)),
  };
}

/* 项目卡片 / 列表标题下面那一行(所有人都看得到) */
export const teamLine = (p: Pick<Project, 'owners' | 'backupPm'>, lang: Lang, who: (n: string) => string = (n) => n) => {
  const l = leadOf(p);
  if (!l && !p.backupPm) return '';
  return lang === 'zh'
    ? `负责 ${l ? who(l) : '—'}${p.backupPm ? ` · 后备 ${who(p.backupPm)}` : ''}`
    : `Lead ${l ? who(l) : '—'}${p.backupPm ? ` · Backup ${who(p.backupPm)}` : ''}`;
};

/* 不是 PD / BD 的人拿到的项目:复杂度只留「简单」(交接会议 M1 + M2 合并要用),标准 / 复杂、破例记录都不下发 */
export function redactTeam<T extends Project>(p: T): T {
  if (!p.complexity && !p.teamOverrides) return p;
  const q = { ...p };
  if (q.complexity !== 'simple') delete q.complexity;
  delete q.teamOverrides;
  return q;
}
