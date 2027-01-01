/* ===== REQ-108 ·「PM 的内容,工程师要不要做」勾选表 —— 清单、存法、一个工程师那里每一项的状态(纯函数) =====
   清单 = 附录 E 的 24 项,分 6 组。出厂只开 2 项:「关 1 · SOP 基础认知」「M0 五问汇报 + 四问授权」。
   - 管理模块那一组跟着模块库走(REQ-091 加了模块 → 多一行,默认关;删了 → 少一行);别的组是固定的。
   - 这张表对所有工程师一样;存在 tr_config.engpicks,只存「和出厂不一样」的那几项(没改过就没有这一行)。
   每一项勾上以后的效果(附录 E 最右一栏)不在这里做 —— 这里只管「有哪些项、开没开、这个人做到哪了」。 */
import { TRAIN_BIZ_KEYS, bizLabel, type StageView } from './train';
import type { ExitView } from './train068';

export const PICKS_KEY = 'engpicks';
export type PickGroup = 'place' | 'base' | 'biz' | 'mod' | 'score' | 'other';
export const PICK_GROUPS: { key: PickGroup; zh: string; en: string }[] = [
  { key: 'place', zh: '入职定级', en: 'Placement' },
  { key: 'base', zh: '基础认知', en: 'Foundations' },
  { key: 'biz', zh: 'PM 的 7 个业务关卡', en: 'The 7 PM service stages' },
  { key: 'mod', zh: '管理模块', en: 'Management modules' },
  { key: 'score', zh: '评分和考核', en: 'Scoring and assessment' },
  { key: 'other', zh: '其他', en: 'Other' },
];
export const pickGroupName = (g: PickGroup, lang: 'zh' | 'en') => { const x = PICK_GROUPS.find((y) => y.key === g); return x ? (lang === 'zh' ? x.zh : x.en) : g; };

/* kind:place 关 E0 里多一步 / stage PM 的一关 / mod 一个管理模块 / exit PM 的出关考核 / list 进某个名单(没有「做完」这一说) */
export type PickKind = 'place' | 'stage' | 'mod' | 'exit' | 'list';
export interface PickItem {
  key: string; group: PickGroup; kind: PickKind; ref: string;   // ref:stage = 关的 key(s1 / <业务>.s2);mod = 模块 id;place = probe / case
  zh: string; en: string; def: boolean;
  effZh: string; effEn: string;         // 勾上以后(附录 E 最右一栏)
  tipZh?: string; tipEn?: string;       // 页面上多一句提示(M6)
}
export const PICK_PROBE = 'place.probe', PICK_CASE = 'place.case', PICK_S1 = 's1', PICK_BEHAV = 'behav', PICK_EXIT = 'exit', PICK_SKILL = 'skill', PICK_COACH = 'coach', PICK_TEAM = 'team';
export const pickBiz = (biz: string) => `biz.${biz}`;
export const pickMod = (id: string) => `mod.${id}`;
const BIZ_ZH: Record<string, string> = { led: '(PM 版:怎么带这类项目)', control: '(PM 版)' };
const BIZ_EN: Record<string, string> = { led: ' (PM version: how to run this kind of project)', control: ' (PM version)' };

/* mods:模块库(停用的也列 —— 标出来,勾了也不生效);courses:技能模块(只用编号拼「S1 – S7」) */
export function pickItems(cfg: { mods?: { id: string; zh: string; en: string; off?: boolean }[]; courses?: { code?: string }[] }): PickItem[] {
  const codes = (cfg.courses || []).map((c) => c.code || '').filter(Boolean);
  const span = codes.length > 1 ? ` ${codes[0]} – ${codes[codes.length - 1]}` : codes.length ? ` ${codes[0]}` : '';
  const E0 = { effZh: '关 E0 多这一步(可由 PD / BD 跳过)', effEn: 'Adds this step to Stage E0 (PD / BD can skip it)' };
  const BIZ = { effZh: '这个业务的「了解」那一段(读 B / C / D + 小测验)加给工程师;通过后记在他原来的 PM 能力矩阵里', effEn: 'Adds the “Aware” part of this service (read B / C / D + the quiz) for engineers; passing is recorded in their PM competency matrix' };
  const MOD = { effZh: '这个模块开给每个工程师(过关检查同 PM)', effEn: 'Opens this module for every engineer (same pass check as for PMs)' };
  return [
    { key: PICK_PROBE, group: 'place', kind: 'place', ref: 'probe', def: false, zh: 'SOP 基础摸底测验(10 题,只记分)', en: 'SOP baseline quiz (10 questions, scored only)', ...E0 },
    { key: PICK_CASE, group: 'place', kind: 'place', ref: 'case', def: false, zh: '管理案例题(五问,20 分钟)', en: 'Management case (five questions, 20 minutes)', ...E0 },
    { key: PICK_S1, group: 'base', kind: 'stage', ref: 's1', def: true, zh: '关 1 · SOP 基础认知:流程地图、交接会议怎么开、基础测验', en: 'Stage 1 · SOP foundations: the process map, how to run a handover meeting, the basics quiz',
      effZh: '关 E1 里多这几步', effEn: 'Adds these steps to Stage E1' },
    ...(TRAIN_BIZ_KEYS as string[]).map((b): PickItem => ({ key: pickBiz(b), group: 'biz', kind: 'stage', ref: `${b}.s2`, def: false,
      zh: `${bizLabel(b, 'zh')}${BIZ_ZH[b] || ''}`, en: `${bizLabel(b, 'en')}${BIZ_EN[b] || ''}`, ...BIZ })),
    ...(cfg.mods || []).map((m): PickItem => ({ key: pickMod(m.id), group: 'mod', kind: 'mod', ref: m.id, def: m.id === 'M0', zh: `${m.id} ${m.zh}`, en: `${m.id} ${m.en || m.zh}`, ...MOD,
      ...(m.id === 'M6' ? { tipZh: '和工程师的「供应商」职责有关,可以考虑勾', tipEn: 'Related to the engineer’s supplier duties — worth considering' } : {}),
      ...(m.off ? { tipZh: '这个模块在模块库里停用了,勾了也不会开给新的人', tipEn: 'This module is disabled in the library — ticking it opens it for nobody new' } : {}) })),
    { key: PICK_BEHAV, group: 'score', kind: 'list', ref: '', def: false, zh: '管理行为五项评分(每季度)', en: 'Management behaviour scores, five items (quarterly)',
      effZh: '工程师进「该打分的人」名单', effEn: 'Engineers join the list of people to be scored' },
    { key: PICK_EXIT, group: 'score', kind: 'exit', ref: '', def: false, zh: 'PM 的出关考核:综合笔试、案例演练、实战复盘', en: 'The PM exit assessment: written exam, case exercise, project retrospective',
      effZh: '转正前多这三项(不替代工程师自己的转正条件)', effEn: 'Adds these three items before confirmation (they do not replace the engineer’s own confirmation conditions)' },
    { key: PICK_SKILL, group: 'other', kind: 'list', ref: '', def: false, zh: `技能模块${span}`, en: `Skill modules${span}`, effZh: '可以排进工程师的个人计划', effEn: 'Can be scheduled in an engineer’s personal plan' },
    { key: PICK_COACH, group: 'other', kind: 'list', ref: '', def: false, zh: 'PM 的每周带教记录(4 个数)和情境卡', en: 'The PM weekly coaching record (4 numbers) and scenario cards',
      effZh: '带教人可以给工程师记每周带教、抽情境卡', effEn: 'Mentors can keep weekly coaching records and draw scenario cards for engineers' },
    { key: PICK_TEAM, group: 'other', kind: 'list', ref: '', def: false, zh: '算进「新加坡 PM 团队」的团队培训名单', en: 'Counted in the “Singapore PM team” team-training list',
      effZh: '排团队培训时能选到工程师;场次进他的个人计划', effEn: 'Engineers can be chosen when scheduling team training; sessions appear in their personal plans' },
  ];
}

/* 关 E0 里多出来的那两步的名字(页面、报错都用这一份) */
export const E0_EXTRA: Record<'probe' | 'case', { zh: string; en: string }> = {
  probe: { zh: 'SOP 基础摸底测验', en: 'SOP baseline quiz' },
  case: { zh: '管理案例题', en: 'Management case' },
};

/* ── 存法:只存和出厂不一样的。{ 'mod.M6': true, 's1': false } ── */
export type PickStore = Record<string, boolean>;
export function normPicks(raw: unknown, items: PickItem[]): PickStore {
  const out: PickStore = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const it of items) {
    const v = (raw as Record<string, unknown>)[it.key];
    if (typeof v === 'boolean' && v !== it.def) out[it.key] = v;
  }
  return out;
}
export const pickIsOn = (store: PickStore, it: PickItem) => store[it.key] ?? it.def;
export const picksOn = (store: PickStore, items: PickItem[]): Set<string> => new Set(items.filter((it) => pickIsOn(store, it)).map((it) => it.key));
/* 改一项:回到出厂值就把这一项从存的里面拿掉 */
export function setPick(store: PickStore, it: PickItem, on: boolean): PickStore {
  const next = { ...store };
  if (on === it.def) delete next[it.key]; else next[it.key] = on;
  return next;
}
export interface PickLog { id: number; key: string; zh: string; en: string; on: boolean; at: number; by: string }
/* 给 PD / BD 的勾选表 */
export interface PickTable { items: (PickItem & { on: boolean })[]; log: PickLog[]; nOn: number; engineers: number }

/* ── 一个工程师那里:勾了的每一项和状态 ── */
export type PickState = 'todo' | 'doing' | 'passed' | 'skipped' | 'on';
export interface PickRow { key: string; group: PickGroup; kind: PickKind; ref: string; zh: string; en: string; state: PickState; effZh: string; effEn: string }
export const PICK_STATE: Record<PickState, [string, string]> = {
  todo: ['还没做', 'Not done yet'], doing: ['进行中', 'In progress'], passed: ['通过', 'Passed'], skipped: ['已跳过', 'Skipped'], on: ['已开', 'On'],
};
export const pickStateName = (s: PickState, lang: 'zh' | 'en') => PICK_STATE[s][lang === 'zh' ? 0 : 1];
const stageState = (s: StageView): PickState => {
  if (s.status === 'passed' || s.status === 'exempt') return 'passed';
  return [...s.steps, ...s.gate].some((st) => st.history.length > 0 || !['todo', 'empty', 'noquiz'].includes(st.state)) ? 'doing' : 'todo';
};
/* place:关 E0 里那两步现在的样子(没有 = 这个人不用做:已经定完级,当时没有这一步) */
export interface PickPlace { probe: 'todo' | 'done' | 'skipped' | null; case: 'todo' | 'doing' | 'done' | 'skipped' | null }
export function pickRows(items: PickItem[], on: Set<string>, v: { stages: StageView[]; exit?: ExitView }, place: PickPlace | null): PickRow[] {
  const out: PickRow[] = [];
  const x = v.exit;
  for (const it of items) {
    if (!on.has(it.key)) continue;
    const row = (state: PickState) => out.push({ key: it.key, group: it.group, kind: it.kind, ref: it.ref, zh: it.zh, en: it.en, state, effZh: it.effZh, effEn: it.effEn });
    if (it.kind === 'stage') { const s = v.stages.find((y) => y.key === it.ref); if (s) row(stageState(s)); continue; }
    if (it.kind === 'mod') {
      const m = x?.mods.find((y) => y.id === it.ref);
      if (m && m.on) row(m.state === 'passed' ? 'passed' : m.state === 'todo' && !m.history.length ? 'todo' : 'doing');
      continue;
    }
    if (it.kind === 'exit') {
      if (!x || x.status === 'none') continue;
      const all = [x.exam, x.caseItem, x.retro];
      const touched = all.some((i) => i.history.length > 0) || x.exam.attempts.length > 0;
      if (x.status !== 'novice' && !touched) continue;   // 已经转正、当时没做:不再要求
      row(all.every((i) => i.state === 'passed') ? 'passed' : touched ? 'doing' : 'todo');
      continue;
    }
    if (it.kind === 'place') {
      const st = it.ref === 'probe' ? place?.probe : place?.case;
      if (st == null) continue;
      row(st === 'done' ? 'passed' : st === 'skipped' ? 'skipped' : st === 'doing' ? 'doing' : 'todo');
      continue;
    }
    row('on');
  }
  return out;
}
/* 有「做完」这一说的那几项里,还没通过的(页面上的小数字用;不挡任何东西) */
export const picksOpen = (rows: PickRow[]) => rows.filter((r) => r.state === 'todo' || r.state === 'doing').length;

/* ── 工程师版成长档案的「评估记录」:一条 = 一次评估的结果 ──
   src:place 定级 / eng 工程师关卡的签核、测验 / level 技术方向的级别变化 / pm 勾选的 PM 内容的评估;off = 这一项现在取消勾选了(记录保留) */
export interface EngAssess {
  src: 'place' | 'eng' | 'level' | 'pm';
  zh: string; en: string; resZh: string; resEn: string;
  tone: 'ok' | 'bad' | 'info';
  at: number; by: string; note: string; off?: boolean;
}
