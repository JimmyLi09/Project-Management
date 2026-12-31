/* ===== REQ-095 · 管理行为五项评分表;补训对应表;评估没过 → 建议补训(评估人确认后才加进计划)=====
   纯计算,不碰数据库。

   三样东西:
   1. 管理行为五项(第 4 张评分表):需求管理、计划与控制、沟通协调、问题解决、交付意识,每项 1 – 5 分;
      通过线读平台现有的那一份(平均 ≥ 3.5 且没有一项低于 3)。一个人一个季度一条,季度内可以改。
      不进晋级条件、不进 KPI、不影响过关和级别。
   2. 补训对应表:没过的项 → 补训动作 → 加进计划的模块 → 再评方式。出厂 9 行(附录 G),PD / BD 可以增、改、停用。
      对应表里没有的项用兜底:「按带教人的意见重做」,不加模块,再评 = 重新评这一张表 / 重考。
   3. 补训项:一次评估记成「没过」时,系统按对应表给出**建议**(status = suggest);
      带教人或 PD / BD 看了以后「加进计划」(可以先改补训动作和模块)或「不加」—— JM 12/23 定:不自动加,评估人看了再加。
      加了以后(open):开对应的模块、排进个人计划的下一周(没有进行中的计划就留在「待补训」里)、本人和带教人各一条提醒。
      对应的再评通过时自动完成;PD / BD 可以手动关掉(必须写原因)。

   出厂内容(五项的文字、对应表)写在这里,PD / BD 保存过才写进设置(tr_config.fix095);没存过 = 出厂内容。 */
import type { RubricKey } from './train';

/* ── 管理行为五项 ── */
export const BEHAV_N = 5;
export type FixRubric = RubricKey | 'behav';
export const FIX_RUBRICS: FixRubric[] = ['present', 'simBrief', 'simEmail', 'behav'];
export const isFixRubric = (x: unknown): x is FixRubric => typeof x === 'string' && (FIX_RUBRICS as string[]).includes(x);
export interface BehavRubric { zh: string; en: string; items: { zh: string; en: string }[] }
export const DEFAULT_BEHAV: BehavRubric = {
  zh: '管理行为五项', en: 'Five management behaviours',
  items: [
    { zh: '需求管理', en: 'Requirements management' },
    { zh: '计划与控制', en: 'Planning and control' },
    { zh: '沟通协调', en: 'Communication and coordination' },
    { zh: '问题解决', en: 'Problem solving' },
    { zh: '交付意识', en: 'Delivery mindset' },
  ],
};
export const BEHAV_TEXT_MAX = 200;
const str = (x: unknown, n: number) => (typeof x === 'string' ? x : '').trim().slice(0, n);
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});

/* 读存着的五项:永远是 5 项;缺的、空的用出厂的 */
export function normBehav(raw: unknown): BehavRubric {
  const r = obj(raw);
  const items = Array.isArray(r.items) ? r.items : [];
  return {
    zh: str(r.zh, 60) || DEFAULT_BEHAV.zh, en: str(r.en, 60) || DEFAULT_BEHAV.en,
    items: DEFAULT_BEHAV.items.map((d, i) => { const x = obj(items[i]); const zh = str(x.zh, BEHAV_TEXT_MAX); return zh ? { zh, en: str(x.en, BEHAV_TEXT_MAX) } : { ...d }; }),
  };
}
/* PD / BD 保存五项的文字:5 项都要有中文(英文可以空);不合规矩的抛「中文 / English」 */
export function cleanBehav(raw: unknown): BehavRubric {
  const r = obj(raw);
  const items = Array.isArray(r.items) ? r.items : [];
  if (items.length !== BEHAV_N) throw new Error(`管理行为评分表固定 ${BEHAV_N} 项 / The management behaviour rubric always has ${BEHAV_N} items`);
  const out = items.map((x, i) => {
    const o = obj(x);
    const zh = typeof o.zh === 'string' ? o.zh.trim() : '', en = typeof o.en === 'string' ? o.en.trim() : '';
    if (!zh) throw new Error(`第 ${i + 1} 项要写中文 / Item ${i + 1} needs Chinese text`);
    if (zh.length > BEHAV_TEXT_MAX || en.length > BEHAV_TEXT_MAX) throw new Error(`第 ${i + 1} 项太长了(最多 ${BEHAV_TEXT_MAX} 字) / Item ${i + 1} is too long (max ${BEHAV_TEXT_MAX} characters)`);
    return { zh, en };
  });
  return { zh: str(r.zh, 60) || DEFAULT_BEHAV.zh, en: str(r.en, 60) || DEFAULT_BEHAV.en, items: out };
}

/* ── 季度 ── */
export const quarterKey = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`; };
export const quarterText = (q: string) => q.replace('-', ' ');   // 2026-Q4 → 2026 Q4(中英一样)

/* 一条管理行为评分(一个人一个季度一条) */
export interface BehavScore {
  id: number; user: string; quarter: string; scores: number[]; avg: number; passed: boolean; comment: string;
  by: string; at: number;                 // 最后一次保存
  firstBy: string; firstAt: number;       // 这个季度第一次打
  items: { zh: string; en: string }[];    // 打分时五项的文字(以后改了文字,这条记录还是当时的)
}
/* 这个人这个季度该不该打:有职位级别、在培训名单里;新人要到关 3-2(任何一个业务的关 3-2 解锁了)才开始 */
export const behavDue = (p: { level: boolean; novice: boolean; at32: boolean }) => p.level && (!p.novice || p.at32);

/* ── 补训对应表 ── */
export type FixOn = 'quiz' | 'rubric';
export type Recheck = 'retake' | 'rescore' | 'sign' | 'next';
export const RECHECKS: Recheck[] = ['retake', 'rescore', 'sign', 'next'];
export interface FixRow {
  id: string;
  on: FixOn;                 // quiz = 业务测验不及格;rubric = 某张评分表的某一项低于通过线里的「最低分」
  biz: string;               // on = quiz:'' = 所有业务,或者只管某一个业务
  rubric: FixRubric | '';    // on = rubric:哪张评分表
  item: number;              // on = rubric:第几项(从 0 数)
  zh: string; en: string;    // 补训动作
  mods: string[];            // 加进计划的模块
  recheck: Recheck;          // 再评方式
  off: boolean;              // 停用
}
const row = (id: string, on: FixOn, rubric: FixRubric | '', item: number, zh: string, en: string, mods: string[], recheck: Recheck): FixRow => ({ id, on, biz: '', rubric, item, zh, en, mods, recheck, off: false });
/* 出厂 9 行 = 附录 G(评分表的「第几项」对着出厂的评分表:讲解第 2 项「流程清楚」、接 brief 第 1 项「资料问全」、写邮件第 4 项「2 小时内转意见」) */
export const DEFAULT_FIXMAP: FixRow[] = [
  row('G1', 'quiz', '', -1, '重读该业务 B / C / D，带教人口头抽 3 个错题', 'Re-read sections B / C / D for this service; the mentor asks about 3 of the wrong answers', [], 'retake'),
  row('G2', 'rubric', 'present', 1, '再跟一次该业务的交接会，画出阶段和确认节点', 'Sit in on one more handover meeting for this service and draw the stages and sign-off points', [], 'rescore'),
  row('G3', 'rubric', 'simBrief', 0, '对照该业务资料清单逐项练一遍', 'Practise item by item against this service’s information checklist', ['M1'], 'rescore'),
  row('G4', 'rubric', 'simEmail', 3, '在真实项目上连续 3 次按时转意见，带教人签核', 'On a real project, pass on client comments on time 3 times in a row; the mentor signs off', [], 'sign'),
  row('G5', 'rubric', 'behav', 0, '补交 Project Brief 或 Change Log', 'Hand in a Project Brief or a Change Log', ['M1', 'M7'], 'next'),
  row('G6', 'rubric', 'behav', 1, '补交 WBS 或 Risk Register', 'Hand in a WBS or a Risk Register', ['M2', 'M4'], 'next'),
  row('G7', 'rubric', 'behav', 2, '主持一次会议并当天发纪要', 'Chair one meeting and send the minutes the same day', ['M3'], 'next'),
  row('G8', 'rubric', 'behav', 3, '用五问补交一份 Decision Paper', 'Hand in a Decision Paper written with the five questions', ['M5', 'M6'], 'next'),
  row('G9', 'rubric', 'behav', 4, '补交一份 Project Close-out', 'Hand in a Project Close-out', ['M8'], 'next'),
];
export const FALLBACK = { zh: '按带教人的意见重做', en: 'Redo it following your mentor’s feedback' };
export const FIX_TEXT_MAX = 300;
export const FIX_MODS_MAX = 6;
const MOD_RE = /^M\d{1,2}$/;

/* 这一类「没过的项」可以选哪几种再评方式(第一个是默认的) */
export const rechecksFor = (on: FixOn, rubric: FixRubric | ''): Recheck[] => (on === 'quiz' ? ['retake', 'sign'] : rubric === 'behav' ? ['next', 'sign'] : ['rescore', 'sign']);
/* 再评方式写成字。whole = 整张表(平均分不够、没有哪一项低于最低分) */
export function recheckText(r: Recheck, rubric: FixRubric | '', whole = false): { zh: string; en: string } {
  if (r === 'retake') return { zh: '重考', en: 'Retake the quiz' };
  if (r === 'sign') return { zh: '带教人签核', en: 'Mentor sign-off' };
  if (r === 'next') return { zh: '下季度重打', en: 'Scored again next quarter' };
  if (whole) return { zh: '重新评这一张表', en: 'Assessed again on this rubric' };
  return rubric === 'present' ? { zh: '重讲', en: 'Present again' } : { zh: '重演', en: 'Run the simulation again' };
}

function normRow(x: unknown): FixRow | null {
  const o = obj(x);
  const id = str(o.id, 20), zh = str(o.zh, FIX_TEXT_MAX);
  const on: FixOn | null = o.on === 'quiz' ? 'quiz' : o.on === 'rubric' ? 'rubric' : null;
  if (!id || !zh || !on) return null;
  const rubric: FixRubric | '' = on === 'rubric' && isFixRubric(o.rubric) ? o.rubric : '';
  if (on === 'rubric' && !rubric) return null;
  const item = on === 'rubric' && Number.isInteger(o.item) && (o.item as number) >= 0 ? (o.item as number) : -1;
  if (on === 'rubric' && item < 0) return null;
  const allowed = rechecksFor(on, rubric);
  const seen = new Set<string>();
  return {
    id, on, biz: on === 'quiz' ? str(o.biz, 40) : '', rubric, item, zh, en: str(o.en, FIX_TEXT_MAX),
    mods: (Array.isArray(o.mods) ? o.mods : []).map((m) => String(m)).filter((m) => MOD_RE.test(m) && !seen.has(m) && (seen.add(m), true)).slice(0, FIX_MODS_MAX),
    recheck: allowed.includes(o.recheck as Recheck) ? (o.recheck as Recheck) : allowed[0],
    off: o.off === true,
  };
}
/* 读存着的对应表:没存过(不是数组)= 出厂的 9 行 */
export function normFixMap(raw: unknown): FixRow[] {
  if (!Array.isArray(raw)) return DEFAULT_FIXMAP.map((r) => ({ ...r, mods: [...r.mods] }));
  const seen = new Set<string>();
  return raw.map(normRow).filter((r): r is FixRow => !!r && !seen.has(r.id) && (seen.add(r.id), true));
}
/* 同一个「没过的项」:on + 业务 / 评分表 + 第几项 */
export const targetOf = (r: Pick<FixRow, 'on' | 'biz' | 'rubric' | 'item'>) => (r.on === 'quiz' ? `quiz:${r.biz}` : `rubric:${r.rubric}:${r.item}`);
export const nextRowId = (rows: FixRow[]) => { let n = 1; while (rows.some((r) => r.id === `R${n}`)) n++; return `R${n}`; };

export interface FixRowCtx { modIds: string[]; lens: Record<FixRubric, number>; bizKeys: string[]; rows: FixRow[] }
/* PD / BD 加 / 改一行。id 空 = 新的一行。不合规矩的抛「中文 / English」 */
export function cleanFixRow(raw: unknown, c: FixRowCtx): FixRow {
  const o = obj(raw);
  const id = str(o.id, 20);
  const old = id ? c.rows.find((r) => r.id === id) : undefined;
  if (id && !old) throw new Error('对应表里没有这一行 / No such row in the table');
  const on: FixOn | null = o.on === 'quiz' ? 'quiz' : o.on === 'rubric' ? 'rubric' : null;
  if (!on) throw new Error('请选「没过的项」 / Choose what was failed');
  let biz = '', rubric: FixRubric | '' = '', item = -1;
  if (on === 'quiz') {
    biz = str(o.biz, 40);
    if (biz && !c.bizKeys.includes(biz)) throw new Error('没有这个业务 / No such service');
  } else {
    if (!isFixRubric(o.rubric)) throw new Error('请选评分表 / Choose a rubric');
    rubric = o.rubric;
    item = Number.isInteger(o.item) ? (o.item as number) : -1;
    if (item < 0 || item >= c.lens[rubric]) throw new Error('请选这张评分表里的一项 / Choose an item of this rubric');
  }
  const zh = typeof o.zh === 'string' ? o.zh.trim() : '', en = typeof o.en === 'string' ? o.en.trim() : '';
  if (!zh) throw new Error('请写补训动作 / Describe the remedial action');
  if (zh.length > FIX_TEXT_MAX || en.length > FIX_TEXT_MAX) throw new Error(`补训动作太长了(最多 ${FIX_TEXT_MAX} 字) / The remedial action is too long (max ${FIX_TEXT_MAX} characters)`);
  const mods = cleanFixMods(o.mods, c.modIds);
  const allowed = rechecksFor(on, rubric);
  if (!allowed.includes(o.recheck as Recheck)) throw new Error('这一项不能用这种再评方式 / This way of re-assessing does not fit this item');
  const out: FixRow = { id: id || nextRowId(c.rows), on, biz, rubric, item, zh, en, mods, recheck: o.recheck as Recheck, off: old ? old.off : false };
  if (c.rows.some((r) => r.id !== out.id && targetOf(r) === targetOf(out))) throw new Error('这一项在对应表里已经有一行了，改那一行 / This item already has a row — edit that one');
  return out;
}
export function cleanFixMods(raw: unknown, modIds: string[]): string[] {
  const list = [...new Set((Array.isArray(raw) ? raw : []).map((m) => String(m)))];
  const badMod = list.find((m) => !modIds.includes(m));
  if (badMod) throw new Error(`模块库里没有 ${badMod.slice(0, 20)} / There is no module ${badMod.slice(0, 20)} in the library`);
  if (list.length > FIX_MODS_MAX) throw new Error(`最多选 ${FIX_MODS_MAX} 个模块 / Choose at most ${FIX_MODS_MAX} modules`);
  return list;
}

/* ── 一次评估里没过的项 ── */
export type FixSrc = 'quiz' | 'rubric' | 'behav';
/* 评分表:哪几项低于最低分;通过了 = [];没通过但没有哪一项低于最低分(平均分不够)= [-1](整张表) */
export function failIdx(scores: number[], pass: { avg: number; min: number }): number[] {
  if (!scores.length) return [];
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const low = scores.map((s, i) => (s < pass.min ? i : -1)).filter((i) => i >= 0);
  return low.length ? low : avg >= pass.avg - 1e-9 ? [] : [-1];
}
/* 补训项的「项」:同一个人同一个项只留一条没完成的 */
export const itemKey = (src: FixSrc, step: string, idx: number) => (src === 'behav' ? `b:${idx}` : src === 'quiz' ? `q:${step}` : `r:${step}:${idx}`);
export interface Suggest { row: string; zh: string; en: string; mods: string[]; recheck: Recheck }
/* 按对应表给一条建议。对应表里没有(或者那一行停用了)→ 兜底 */
export function suggestFor(map: FixRow[], f: { src: FixSrc; biz: string; rubric: FixRubric | ''; idx: number }, modIds?: string[]): Suggest {
  const live = map.filter((r) => !r.off);
  const hit = f.src === 'quiz'
    ? (f.biz ? live.find((r) => r.on === 'quiz' && r.biz === f.biz) || live.find((r) => r.on === 'quiz' && !r.biz) : undefined)   // 业务测验:先找这个业务自己的一行,再找通用的;主线的测验(关 1)没有对应的行
    : f.idx >= 0 ? live.find((r) => r.on === 'rubric' && r.rubric === f.rubric && r.item === f.idx) : undefined;
  if (hit) return { row: hit.id, zh: hit.zh, en: hit.en, mods: hit.mods.filter((m) => !modIds || modIds.includes(m)), recheck: hit.recheck };
  return { row: '', zh: FALLBACK.zh, en: FALLBACK.en, mods: [], recheck: f.src === 'quiz' ? 'retake' : f.src === 'behav' ? 'next' : 'rescore' };
}

/* 评分表某一项的短名字:出厂的写法是「流程清楚:从交接到…」→「流程清楚」;没有冒号的取前 16 个字 */
export function shortItem(text: string): string {
  const t = (text || '').trim();
  const i = t.search(/[:：]/);
  if (i > 0 && i <= 24) return t.slice(0, i).trim();
  return t.length > 24 ? `${t.slice(0, 24)}…` : t;
}

/* ── 补训项 ── */
export type FixStatus = 'suggest' | 'open' | 'done' | 'closed' | 'skipped' | 'void';
/* suggest 建议(等评估人确认);open 已加(进行中);done 完成(再评通过 / 签核);closed PD / BD 手动关掉;
   skipped 评估人看了决定不加;void 建议还没确认,这一项就已经再评通过了(不用补了) */
export const fixLive = (s: FixStatus) => s === 'suggest' || s === 'open';
export const fixOver = (s: FixStatus) => s === 'done' || s === 'closed';
export interface FixView {
  id: number; user: string; item: string; src: FixSrc; step: string; rubric: FixRubric | ''; idx: number;
  ref: number | null;                        // 哪一次评估(测验 / 评分表:tr_assess.id;管理行为:tr_behav.id)
  titleZh: string; titleEn: string;         // 哪次评估、哪一项、几分
  row: string;                               // 对应表里的哪一行('' = 兜底)
  zh: string; en: string; mods: string[]; recheck: Recheck; recheckZh: string; recheckEn: string;
  status: FixStatus;
  at: number; by: string;                    // 评估是什么时候、谁评的(测验 = 本人)
  confirmedBy: string; confirmedAt: number | null;
  opened: string[];                          // 确认时实际给他开了的模块
  plan: number | null; week: number | null;  // 排在哪份计划的第几周(null = 待补训)
  planWeeks: number | null;                  // 这个人现在那份计划(草稿或进行中)共几周;没有计划 = null
  doneAt: number | null; doneBy: string; doneHow: '' | 'auto' | 'sign' | 'manual'; reason: string;
  can: { confirm: boolean; sign: boolean; close: boolean; place: boolean };
}
/* 「我的待办」里的一条:给我 / 我带的人加了补训 */
export interface FixNote { id: number; user: string; titleZh: string; titleEn: string; zh: string; en: string; mods: string[]; recheckZh: string; recheckEn: string; by: string; at: number; week: number | null }
/* 页面数据里 REQ-095 的那一块(GET /api/train 的 fix) */
export interface FixBundle {
  quarter: string;                    // 现在是哪个季度(2026-Q4)
  behav: {
    rubric: BehavRubric;
    scorers: string[];                // 评分人名单(只给 PD / BD)
    can: string[];                    // 我能给谁打管理行为分
    due: { user: string; mentor: string; novice: boolean; eng?: boolean }[];   // 本季度还没打的人(我能打的);eng:REQ-108 工程师线上的人(PD 勾了「管理行为五项评分」才会在这里)
    mine: BehavScore[];               // 我自己的(按季度倒序)
    people: Record<string, BehavScore[]>;   // 我能评估 / 能打分的人的
  };
  map: FixRow[] | null;               // 补训对应表(PD / BD、带教人;别人是 null)
  tab: boolean;                       // 有没有「评估与补训」页签
  mine: FixView[];                    // 我自己已经加了的补训(建议、没加的不给本人)
  people: Record<string, FixView[]>;  // 我能评估的人的(含建议)
  pending: FixView[];                 // 等我确认的建议
  notes: FixNote[];                   // 「我的待办」里的提醒
}
/* 计划格子的 id:额外内容用 -id(REQ-087),补训项用 -(FIX_CELL + id),两种都不在 tr_plan_item 里 */
export const FIX_CELL = 1_000_000;
export const fixCellId = (id: number) => -(FIX_CELL + id);
export const fixIdOfCell = (cell: number) => (cell <= -FIX_CELL ? -cell - FIX_CELL : null);
/* 确认时排到第几周:进行中的计划 → 下一周(计划已经到最后一周 / 已经超期 → 最后一周;还没开始 → 第 1 周) */
export const fixWeek = (weekNow: number, weeks: number) => Math.min(Math.max(weekNow + 1, 1), weeks);
