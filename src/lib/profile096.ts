/* ===== REQ-096 · 成长档案:一个人一页 =====
   纯计算和类型,页面、接口、单元测试用同一份。这一条不加表、不写库:把已有的数据放在一起看。
   · 谁看谁:PD / BD = 培训名单里的所有人;带教人 = 自己 + 自己带的人;名单里的其他人 = 只有自己;不在名单里的账号没有这一页。
   · KPI 这一块:PD / BD 都看得到;本人(PM)和他的带教人要「PM 看自己的」开关开着(REQ-070 原有的开关,同一个)。
     季度评估结果仍然只给 PD / BD(REQ-070 原有的规则,这一条没有放宽)。
   · 晋级条件:用平台现有的晋级条件核对(lib/train.ts 的 Promo),每一条后面写「现在怎么样」。 */
import type { PmHist } from './path107';
import type { EngAssess } from './picks108';
import { todos100, type N100 } from './notice100';
import type { Reread } from './kb097';
import type { Improve, KpiSug } from './kpi098';
import type { BandState } from './kpi';
import { engDirText, engExamText, engMenteesText, type Promo } from './train';
import type { QKey } from './qualityRules';
import type { ReviewResult } from './quality';

/* ── 谁看谁 ── */
export interface ProfileMe { name: string; admin: boolean; mentees: string[] }
/* 我能打开谁的档案(roster = 培训名单,按名单的顺序)。PD / BD:所有人;其他人:自己(在名单里才有)排第一,后面是自己带的人 */
export function profileNames(me: ProfileMe, roster: string[]): string[] {
  if (me.admin) return [...roster];
  const mine = roster.includes(me.name) ? [me.name] : [];
  return [...mine, ...roster.filter((n) => n !== me.name && me.mentees.includes(n))];
}
export const canOpenProfile = (me: ProfileMe, roster: string[], who: string) => profileNames(me, roster).includes(who);
/* KPI 这一块给不给:PD / BD 都给;开关开着时,PM 本人、带教人看自己带的人。别的都不给(接口不下发) */
export function kpiSeen(me: ProfileMe & { role: string }, who: string, pmOwn: boolean): boolean {
  if (me.admin) return true;
  if (!pmOwn) return false;
  return (me.name === who && me.role === 'pm') || me.mentees.includes(who);
}

/* ── 晋级条件:每一条现在满足没有 ── */
export interface PromoNow { id: string; zh: string; en: string; met: boolean | null; nowZh: string; nowEn: string }
export interface PromoNowIn {
  levels: Record<string, number>;
  menteesDone: number;
  manual: Record<string, boolean>;
  /* 最近几个已结束的季度的项目分值(最近的在前)。null = 这个人看不了 KPI(开关关着):不带数字 */
  quarters: { label: string; points: number }[] | null;
  novice: boolean;
  bizName: (k: string, lang: 'zh' | 'en') => string;
  levelName: (v: number, lang: 'zh' | 'en') => string;
  /* REQ-105 · 工程师线:名下带教的工程师线的人数 */
  engMentees?: number;
  /* REQ-106:这个人在没有停用的技术方向上的级别 —— 传了,「技术方向」那几条按工程师能力矩阵自动算 */
  engLevels?: Record<string, number>;
}
export function promoNow(p: Promo, o: PromoNowIn): PromoNow[] {
  const out: PromoNow[] = [];
  /* REQ-105 · 工程师线的晋级条件(没有 KPI、不看 PM 的能力矩阵)。「技术测验」由 PD / BD 手动确认;
     REQ-106:「技术方向」按工程师能力矩阵自动算(engLevels 没传 = 还是手动确认) */
  if (p.eng) {
    const tick = (k: string) => ({ met: !!o.manual[k], nowZh: o.manual[k] ? 'PD / BD 已确认' : 'PD / BD 还没确认', nowEn: o.manual[k] ? 'confirmed by PD / BD' : 'not confirmed by PD / BD yet' });
    const el = o.engLevels;
    p.eng.dirs.forEach((r, i) => {
      if (!el) { out.push({ id: `x.d${i}`, zh: engDirText(r, 'zh'), en: engDirText(r, 'en'), ...tick(`d${i}`) }); return; }
      const got = Object.values(el).filter((v) => v >= r.level).length;
      out.push({ id: `d${i}`, zh: engDirText(r, 'zh'), en: engDirText(r, 'en'), met: got >= r.need, nowZh: `现在 ${got} 个`, nowEn: `now ${got}` });
    });
    if (p.eng.mentees > 0) out.push({ id: 'engMentees', met: (o.engMentees || 0) >= p.eng.mentees, zh: engMenteesText(p.eng.mentees, 'zh'), en: engMenteesText(p.eng.mentees, 'en'), nowZh: `现在 ${o.engMentees || 0} 名`, nowEn: `now ${o.engMentees || 0}` });
    for (const m of p.manual) out.push({ id: `x.${m.id}`, zh: m.zh, en: m.en || m.zh, ...tick(m.id) });
    if (p.eng.exam) out.push({ id: 'x.exam', zh: engExamText('zh'), en: engExamText('en'), ...tick('exam') });
    return out;
  }
  p.matrix.forEach((r, i) => {
    const got = r.bizs.filter((b) => (o.levels[b] || 0) >= r.level).length;
    const all = r.need >= r.bizs.length;
    const lvZh = o.levelName(r.level, 'zh'), lvEn = o.levelName(r.level, 'en');
    /* 业务太多时不一个个列名字:「7 个业务里至少 3 个『可独立』」 */
    const long = r.bizs.length > 3;
    const namesZh = long ? `${r.bizs.length} 个业务` : r.bizs.map((b) => o.bizName(b, 'zh')).join(' / ');
    const namesEn = long ? `the ${r.bizs.length} services` : r.bizs.map((b) => o.bizName(b, 'en')).join(' / ');
    out.push({
      id: `m${i}`, met: got >= r.need,
      zh: all || r.bizs.length === 1 ? `${namesZh}${long ? '都到' : ''}「${lvZh}」` : `${namesZh}${long ? '里' : ' 中'}至少 ${r.need} 个「${lvZh}」`,
      en: all || r.bizs.length === 1 ? `${long ? 'All of ' : ''}${namesEn} at “${lvEn}”` : `At least ${r.need} of ${namesEn} at “${lvEn}”`,
      nowZh: `现在 ${got} 个`, nowEn: `now ${got}`,
    });
  });
  if (p.mentees > 0) out.push({ id: 'mentees', met: o.menteesDone >= p.mentees, zh: `带教 ${p.mentees} 名新人走完新人期`, en: `Mentored ${p.mentees} new joiner(s) through the induction`, nowZh: `现在 ${o.menteesDone} 名`, nowEn: `now ${o.menteesDone}` });
  for (const m of p.manual) out.push({ id: `x.${m.id}`, met: !!o.manual[m.id], zh: m.zh, en: m.en || m.zh, nowZh: o.manual[m.id] ? 'PD / BD 已确认' : 'PD / BD 还没确认', nowEn: o.manual[m.id] ? 'confirmed by PD / BD' : 'not confirmed by PD / BD yet' });
  if (p.kpi) {
    const zh = `连续 ${p.kpi.quarters} 个季度项目分值 ≥ ${p.kpi.min}`, en = `Project score ≥ ${p.kpi.min} for ${p.kpi.quarters} quarters in a row`;
    /* 看不了 KPI 的人(开关关着):不带分数、不说满足没有。新人期的人本来就没有季度分,写的是同一句说明 */
    if (!o.quarters) out.push({ id: 'kpi', met: null, zh, en, nowZh: o.novice ? '新人期还没有季度分' : 'KPI 还没有对 PM 开放,这里不显示分数', nowEn: o.novice ? 'no quarterly score during the induction' : 'KPI is not open to PMs, so no score is shown here' });
    else {
      /* 满足没有:和能力矩阵页的晋级条件是同一个算法(最近 N 个已结束的季度都 ≥ min),两处不会不一样 */
      const qs = o.quarters.slice(0, p.kpi.quarters);
      const none = o.novice && qs.every((q) => q.points === 0);   // 新人期没有季度分:写说明,不写「0 分」
      out.push({ id: 'kpi', met: qs.length >= p.kpi.quarters && qs.every((q) => q.points >= p.kpi!.min), zh, en,
        nowZh: none ? '新人期还没有季度分' : qs.length ? `最近:${qs.map((q) => `${q.label} ${q.points} 分`).join(' / ')}` : '还没有已结束的季度',
        nowEn: none ? 'no quarterly score during the induction' : qs.length ? `latest: ${qs.map((q) => `${q.label} ${q.points}`).join(' / ')}` : 'no finished quarter yet' });
    }
  }
  return out;
}

/* ── 接口回的一页 ── */
export type LadderState = 'nolevel' | 'top' | 'off' | 'empty' | 'ok';   // 没选职位级别 / 最高一级 / 不在晋级线上 / 这一级的条件还没填 / 有条件
export interface ProfileKpi {
  /* novice 新人期没有季度分;nolevel 没有职位级别、也不是 PM,不算季度分;ok 有数 */
  state: 'novice' | 'nolevel' | 'ok';
  quarter: string;                       // 2026-Q4
  label: string;                         // 2026 Q4
  points: number; band: BandState; lo: number | null; hi: number | null;
  has: boolean;                          // 这个季度有没有算进来的项目
  total: number | null;
  parts: { key: QKey; zh: string; en: string; score: number | null; weight: number }[];
  /* 季度评估结果:只有 PD / BD 拿得到(别人是 null) */
  review: { result: ReviewResult; by: string } | null;
  reviewSeen: boolean;
  monthly: { month: string; item: string }[];   // 每月 1 对 1 定的改进项(最近 3 个月,新的在前)
  month: string;                         // 本月 YYYY-MM
  /* REQ-098 */
  weak: number;                          // 短板线(这个季度那一版 KPI 规则里的)
  sugs: KpiSug[];                        // 本季度的建议补训(还没定的、已加入计划的、这次不加的)
  sugCan: boolean;                       // 我能不能替他点「加入计划 / 这次不加」(PD / BD、他的带教人;本人不能)
  improve: Improve[];                    // 改进项(最近 6 条,新的在前):带对应的模块、下一次问的「改善了没有」
}
export interface TeamRow {
  id: number; when: { month: string; week: number }; content: string; status: 'todo' | 'done'; attended: boolean; targeted: boolean;
  mods?: { ref: string; code: string; zh: string; en: string }[]; docs?: { id: string; title: string }[];   // REQ-099:这一场挂的模块、教材
}
export interface ProfileData {
  user: string; self: boolean; names: string[];
  basic: {
    name: string; role: string; position: string; pmLevel: string; levelName: string; mentor: string;
    /* 学习期:在新人期才有。week = 现在第几周,weeks = 共几周,byPlan = 周数来自定稿的个人计划 */
    novice: { start: number; week: number; weeks: number; byPlan: boolean; status: string } | null;
  };
  ladder: {
    side: 'pm' | 'eng';   // REQ-105:这个人在哪条线上(steps 只有这条线上的职位)
    steps: { key: string; name: string; cur: boolean; line: boolean; arrow: boolean }[];
    state: LadderState;
    roleZh: string; roleEn: string; decideZh: string; decideEn: string;
    nextName: string;
    items: PromoNow[];
  };
  levels: { biz: string; level: number; kb: boolean }[];   // kb = 知识库里有这个业务(可以点过去)
  kpi: ProfileKpi | null;                                   // null = 这个人看不了(不下发)
  team: { quarter: string; expected: number; attended: number; todo: TeamRow[]; done: TeamRow[] };
  /* 只给 PD / BD:等回复的团队培训要求有几条(「PD 要处理的」那一行用) */
  teamOpen: number | null;
  /* REQ-097:这个人还没重读的知识库文档(改版时勾了「提醒大家重读」的;打开过新版后自动消失) */
  reread: Reread[];
  /* REQ-107:工程师线上的人在 PM 路径上留下的记录(默认收起、只读)。没有记录 / 不在工程师线上 = null */
  pmHistory?: PmHist | null;
  /* REQ-108:工程师线上的人 —— 勾选表里「管理行为五项评分」「算进团队培训名单」开没开(这两块只有勾了才出现;以前打过的分、参加过的场次有就照常显示)。
     不在工程师线上 = null */
  engPicks?: { behav: boolean; team: boolean } | null;
  engAssess?: EngAssess[] | null;   // REQ-108:工程师版的「评估记录」(PM 线的人、没选职位级别的人 = null)
}

/* ── PD 要处理的(只有 PD / BD 看到;没有的不显示) ── */
export type TodoKey = 'place' | 'bank' | 'level' | 'mentor' | 'draft' | 'teamreq' | 'behav' | 'mcase' | 'mresult' | 'engplace' | 'engbank' | 'englate';
export interface TodoIn {
  placing: string[];        // 等定级的人
  quizEmpty: number;        // 还没有题的测验
  quizAll: number;          // 测验一共几个
  noLevel: string[];        // 职位级别没选的人
  noMentor: string[];       // 没有带教人的人
  drafts: string[];         // 计划还是草稿、等定稿的人
  teamOpen: number;         // 等回复的团队培训要求
  behavDue: string[];       // 本季度还没打管理行为分的人
  quarter: string;          // 2026 Q4
  notice?: N100 | null;     // REQ-100:管理案例题等我打分的、等我填结果的
  /* REQ-108:工程师的三行(没有就不显示) */
  engPlacing?: string[];                     // 等定级的工程师
  engBanks?: { zh: string; en: string }[];   // 工程师题库里还没有题的那几份
  engBankAll?: number;                       // 工程师题库一共几份
  engLate?: string[];                        // 学习期到了还没转正的工程师
}
export interface TodoItem { key: TodoKey; zh: string; en: string; n: number; go: { name: 'training' | 'profile' | 'teamtrain'; sub?: string } }
const list = (a: string[], lang: 'zh' | 'en') => a.join(lang === 'zh' ? '、' : ', ');
export function pdTodos(i: TodoIn): TodoItem[] {
  const out: TodoItem[] = [];
  /* REQ-100:管理案例题待打分、管理测评结果待填 —— 排在最前面;点了到那个人的成长档案并打开打分面板 / 结果那一步 */
  for (const x of todos100(i.notice)) out.push({ key: x.key, n: x.n, zh: x.zh, en: x.en, go: { name: 'profile', sub: x.sub } });
  if (i.placing.length) out.push({ key: 'place', n: i.placing.length, zh: `等定级 ${i.placing.length} 人:${list(i.placing, 'zh')}`, en: `Waiting for placement (${i.placing.length}): ${list(i.placing, 'en')}`, go: { name: 'training', sub: 'place' } });
  if (i.quizEmpty > 0) out.push({ key: 'bank', n: i.quizEmpty,
    zh: i.quizEmpty >= i.quizAll ? `题库还是空的(${i.quizAll} 个测验都没有题)` : `${i.quizEmpty} 个测验还没有题`,
    en: i.quizEmpty >= i.quizAll ? `The question bank is still empty (none of the ${i.quizAll} quizzes has questions)` : `${i.quizEmpty} ${i.quizEmpty > 1 ? 'quizzes have' : 'quiz has'} no questions yet`,
    go: { name: 'training', sub: 'paths' } });
  /* REQ-108:工程师的三行 —— 等定级的、题库空的(哪几份)、学习期到了还没转正的 */
  const ep = i.engPlacing || [], eb = i.engBanks || [], el = i.engLate || [];
  if (ep.length) out.push({ key: 'engplace', n: ep.length, zh: `等定级的工程师:${list(ep, 'zh')}`, en: `Engineers waiting for placement: ${list(ep, 'en')}`, go: { name: 'profile', sub: ep[0] } });
  if (eb.length) out.push({ key: 'engbank', n: eb.length,
    zh: eb.length >= (i.engBankAll || 0) ? `工程师题库还是空的(${eb.length} 份都没有题)` : `工程师题库还是空的 ${eb.length} 份:${list(eb.map((x) => x.zh), 'zh')}`,
    en: eb.length >= (i.engBankAll || 0) ? `The engineer question banks are still empty (none of the ${eb.length} has questions)` : `Engineer question banks still empty (${eb.length}): ${list(eb.map((x) => x.en), 'en')}`,
    go: { name: 'training', sub: 'paths' } });
  if (el.length) out.push({ key: 'englate', n: el.length, zh: `学习期到了还没转正的工程师:${list(el, 'zh')}`, en: `Engineers past the end of the learning period, not yet confirmed: ${list(el, 'en')}`, go: { name: 'profile', sub: el[0] } });
  if (i.noLevel.length) out.push({ key: 'level', n: i.noLevel.length, zh: `职位级别没选:${list(i.noLevel, 'zh')}`, en: `No position level: ${list(i.noLevel, 'en')}`, go: { name: 'training', sub: 'matrix' } });
  if (i.noMentor.length) out.push({ key: 'mentor', n: i.noMentor.length, zh: `没有带教人:${list(i.noMentor, 'zh')}`, en: `No mentor: ${list(i.noMentor, 'en')}`, go: { name: 'training', sub: 'matrix' } });
  if (i.drafts.length) out.push({ key: 'draft', n: i.drafts.length, zh: `个人计划等定稿:${list(i.drafts, 'zh')}`, en: `Personal plans to finalise: ${list(i.drafts, 'en')}`, go: { name: 'profile', sub: i.drafts[0] } });
  if (i.teamOpen > 0) out.push({ key: 'teamreq', n: i.teamOpen, zh: `团队培训要求等回复 ${i.teamOpen} 条`, en: `Team training requests waiting for a reply: ${i.teamOpen}`, go: { name: 'teamtrain' } });
  if (i.behavDue.length) out.push({ key: 'behav', n: i.behavDue.length, zh: `${i.quarter} 还没打管理行为分 ${i.behavDue.length} 人`, en: `${i.quarter}: ${i.behavDue.length} ${i.behavDue.length > 1 ? 'people have' : 'person has'} no management behaviour scores yet`, go: { name: 'training', sub: 'review' } });
  return out;
}
/* 「没有带教人的人」:名单里没有带教人、自己的职位又不是「可当带教人」、也不是不在晋级线上的职位(Engineer)的人。
   Senior、Director 自己带人,不用带教人;没选职位级别的人如果也没有带教人,两行都会出现 */
export function needsMentor(u: { mentor: string; pmLevel: string }, positions: { key: string; mentor?: boolean; next?: string }[]): boolean {
  if (u.mentor) return false;
  const p = positions.find((x) => x.key === u.pmLevel);
  if (!p) return true;
  if (p.mentor) return false;
  const onLine = !!p.next || positions.some((x) => x.next === p.key);
  return onLine;
}

/* 页面上各块的锚点(顶上一排「跳到」和别处的链接用) */
export const PROFILE_BLOCKS: { id: string; zh: string; en: string }[] = [
  { id: 'basic', zh: '基本信息', en: 'Basics' },
  { id: 'ladder', zh: '晋级路线', en: 'Career ladder' },
  { id: 'matrix', zh: '能力矩阵', en: 'Competency' },
  { id: 'place', zh: '入职定级', en: 'Placement' },
  { id: 'stages', zh: '关卡', en: 'Stages' },
  { id: 'kpi', zh: 'KPI', en: 'KPI' },
  { id: 'plan', zh: '个人计划', en: 'Personal plan' },
  { id: 'assess', zh: '评估记录', en: 'Assessments' },
  { id: 'team', zh: '团队培训', en: 'Team training' },
];
