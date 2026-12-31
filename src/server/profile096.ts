/* ===== REQ-096 · 成长档案(服务器端,只读) =====
   这一条不加表、不写库。一个人的一页里,关卡 / 个人计划 / 管理行为评分 / 补训 / 入职定级这些已经在 /api/train 的数据里
   (页面直接用原来的组件);这里只补那一页还缺的:基本信息、晋级路线和晋级条件现在满足没有、能力矩阵那一行、
   KPI 那一块(数字来自 KPI 看板同一个算法)、他的团队培训场次。
   谁看谁(lib/profile096 的 profileNames):PD / BD = 培训名单里的所有人;带教人 = 自己 + 自己带的人;名单里的其他人 = 自己;
   别人的档案接口一律 403。KPI 那一块看不了的人,接口不下发(kpi = null),晋级条件里的季度分也不带数字。 */
import { pmHistory107 } from './path107';
import { pickFlag } from './picks108';
import { engAssess108 } from './assess108';
import type Database from 'better-sqlite3';
import { listProjects } from './db';
import { getConfig, getPositions, levelsOf, promoChecks, trainUsers, viewOf } from './trainStore';
import { engPromoLevels } from './eng106';
import { ctx098, matrixPeople, meOf } from './train062';
import { profile098 } from './kpi098';
import { getSwitches } from './kpi070store';
import { kpiRowOf, listMonthly, listReviews, noviceSet } from './kpi070';
import { readPosInfo } from './ladder094';
import { loadTp, pmPeople } from './teamTrain';
import { lib099 } from './team099';
import { rereadOf } from './kb097';
import { pointRulesFor } from './kpiRules';
import { recentQuarterPoints } from '@/lib/kpi';
import { localDay } from '@/lib/localDate';
import { ladderOrder, posTextOf } from '@/lib/ladder094';
import { isEngLevel, posName, posNext, posOf, promoStateOf, sideOf } from '@/lib/pos085';
import { Q_DEFS } from '@/lib/qualityRules';
import { ALL, monthsOfQuarter, quarterOfMonth, sortPlans } from '@/lib/teamTrain';
import { TRAIN_BIZ_KEYS, allBizKeys, bizLabel, lvName, promoFor } from '@/lib/train';
import { kpiSeen, profileNames, promoNow, type LadderState, type ProfileData, type ProfileKpi, type TeamRow } from '@/lib/profile096';
import type { User } from '@/lib/types';

type Db = Database.Database;
export class ProfileError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
const deny = (zh: string, en: string) => new ProfileError(`${zh} / ${en}`, 403);
const bad = (zh: string, en: string) => new ProfileError(`${zh} / ${en}`, 400);

/* 培训名单(= 能力矩阵的行),和我能打开谁的档案 */
export function profileAccess(d: Db, user: Pick<User, 'name' | 'role'>) {
  const me = meOf(d, user);
  const users = trainUsers(d);
  const roster = matrixPeople(d, users);
  return { me, users, roster, names: profileNames(me, roster.map((u) => u.name)) };
}
/* 这个账号有没有成长档案(页签出不出现):PD / BD 一直有;其他人要自己在名单里、或者带着名单里的人 */
export const hasProfile096 = (d: Db, user: Pick<User, 'name' | 'role'>) => user.role === 'director' || user.role === 'bd' || profileAccess(d, user).names.length > 0;

export function profileFor(d: Db, user: Pick<User, 'name' | 'role'>, who: string | undefined, now: number): ProfileData {
  const { me, users, roster, names } = profileAccess(d, user);
  if (!me.admin && !names.length) throw deny('你不在培训名单里，没有成长档案', 'You are not on the training list, so there is no growth profile');
  const target = who || names[0] || '';
  if (!target) throw bad('培训名单里还没有人', 'Nobody is on the training list yet');
  if (!names.includes(target)) {
    if (me.admin) throw bad('这个人不在培训名单里（或账号已停用）', 'This person is not on the training list (or the account is disabled)');
    throw deny('只能看自己和自己带的人的成长档案', 'You can only open your own growth profile and those of the people you mentor');
  }
  const u = roster.find((x) => x.name === target)!;
  const cfg = getConfig(d);
  const positions = getPositions(d);
  const view = viewOf(d, target, now, cfg);
  const today = localDay(new Date(now));
  const levels = levelsOf(d, target);
  const sw = getSwitches(d);
  /* REQ-105:职位级别在工程师线上的人没有 PM 的 KPI —— 这一块对谁都不下发(本人、带教人、PD / BD);他以前的记录留在库里,改回 PM 线就又有了 */
  const side = sideOf(positions, u.pmLevel);
  const seeKpi = side !== 'eng' && kpiSeen(me, target, sw.pmOwn);
  const inNovice = noviceSet(d).has(target);

  /* 晋级路线:职位顺着「下一级」排;这一级的定位、能自己决定什么(REQ-094);到下一级的条件,每一条现在满足没有 */
  const pos = posOf(positions, u.pmLevel);
  const ps = promoStateOf(positions, cfg.promo, u.pmLevel);
  const onLine = !!pos && (!!posNext(positions, pos.key) || positions.some((p) => p.next === pos.key));
  const state: LadderState = ps === 'unset' ? 'nolevel' : ps === 'nonext' ? (onLine ? 'top' : 'off') : ps === 'todo' ? 'empty' : 'ok';
  const promo = promoFor(cfg, u.pmLevel, positions);
  const text = pos ? posTextOf(readPosInfo(d), pos.key) : null;
  let projects: ReturnType<typeof listProjects> | null = null;
  const projs = () => (projects ||= listProjects());
  const items = promo ? promoNow(promo, {
    levels,
    /* 和能力矩阵页同一个算法:带的新人里已转正的 */
    menteesDone: users.filter((x) => x.mentor === target).filter((x) => viewOf(d, x.name, now, cfg).exit?.status === 'confirmed').length,
    manual: Object.fromEntries(Object.entries(promoChecks(d, target)).filter(([k]) => k.startsWith(`${promo.id}.`)).map(([k, x]) => [k.slice(promo.id.length + 1), x])),
    quarters: promo.kpi && seeKpi ? recentQuarterPoints(projs(), target, promo.kpi.quarters, today, pointRulesFor()).map((q) => ({ label: q.label, points: q.points })) : null,
    /* REQ-105 · 工程师线:名下带教的工程师线的人(账号没删除的) */
    engMentees: users.filter((x) => x.mentor === target && !x.deleted && isEngLevel(positions, x.pmLevel)).length,
    /* REQ-106:「技术方向」那几条按工程师能力矩阵自动算(只数没有停用的方向) */
    engLevels: promo.eng ? engPromoLevels(d, target) : undefined,
    novice: inNovice,
    bizName: bizLabel, levelName: lvName,
  }) : [];

  /* KPI:看不了的人不下发 */
  let kpi: ProfileKpi | null = null;
  if (seeKpi) {
    const { row, quarter, q } = kpiRowOf(d, target, now);
    /* REQ-098:建议补训(本季度)、改进项的模块和「改善了没有」。新人期没有质量分 = 没有建议 */
    const x98 = profile098(d, ctx098(d, user, now, cfg), target, inNovice ? null : row, q, quarter);
    const leveled = u.role === 'pm' || !!pos;
    const base = { quarter, label: quarter.replace('-', ' '), month: today.slice(0, 7), reviewSeen: me.admin, weak: q.weak, sugs: x98.sugs, sugCan: x98.sugCan, improve: x98.improve };
    const monthly = listMonthly(d, target).slice(0, 3).map((m) => ({ month: m.month, item: m.item }));
    const rv = me.admin ? listReviews(d, quarter).find((x) => x.pm === target) || null : null;
    const review = rv ? { result: rv.result, by: rv.by } : null;
    if (inNovice || !row) kpi = { ...base, state: inNovice ? 'novice' : 'nolevel', points: 0, band: 'none', lo: null, hi: null, has: false, total: null, parts: [], review, monthly };
    else kpi = {
      ...base, state: leveled ? 'ok' : 'nolevel',
      points: row.quarter.points, band: row.quarter.band, lo: row.quarter.lo, hi: row.quarter.hi, has: row.has, total: row.total,
      parts: row.parts.map((p) => ({ key: p.key, zh: Q_DEFS[p.key].zh, en: Q_DEFS[p.key].en, score: p.score, weight: p.weight })),
      review, monthly,
    };
  }

  /* 团队培训:新加坡那一块里对象有他(或他参加过)的场次。REQ-099 做完以前读团队培训规划现有的「对象」和「参加了谁」 */
  const tp = loadTp(d);
  const everyone = new Set(pmPeople(d));
  const quarter = quarterOfMonth(today.slice(0, 7));
  const inQ = new Set(monthsOfQuarter(quarter));
  const mine = sortPlans(tp.plans.filter((p) => p.block === 'sg')).map((p) => {
    const targeted = p.audience.includes(target) || (p.audience.includes(ALL) && everyone.has(target));
    return { p, targeted, attended: p.status === 'done' && p.attended.includes(target) };
  }).filter((x) => x.targeted || x.attended);
  const lib = mine.some((x) => (x.p.mods || []).length || (x.p.docs || []).length) ? lib099(d, cfg) : { mods: [], docs: [] };   // REQ-099:这一场挂的模块、教材
  const row = (x: (typeof mine)[number]): TeamRow => ({
    id: x.p.id, when: { month: x.p.month, week: x.p.week }, content: x.p.content, status: x.p.status, attended: x.attended, targeted: x.targeted,
    mods: (x.p.mods || []).map((ref) => { const m = lib.mods.find((y) => y.ref === ref); return m ? { ref, code: m.code, zh: m.zh, en: m.en } : null; }).filter((y): y is NonNullable<typeof y> => !!y),
    docs: (x.p.docs || []).map((id) => lib.docs.find((y) => y.id === id)).filter((y): y is NonNullable<typeof y> => !!y),
  });
  const qRows = mine.filter((x) => inQ.has(x.p.month) && x.targeted);

  return {
    user: target, self: target === me.name, names,
    basic: {
      name: u.name, role: u.role, position: u.position, pmLevel: pos ? pos.key : '', levelName: pos ? posName(positions, pos.key) : '', mentor: u.mentor,
      novice: view.exit && view.exit.status !== 'none' && u.noviceStart != null ? { start: u.noviceStart, week: view.exit.week, weeks: view.exit.weeks, byPlan: !!view.exit.byPlan, status: view.exit.status } : null,
    },
    ladder: {
      /* REQ-105:只列这个人自己那条线上的职位(两条线互不相通);没选职位级别 = PM 线 */
      steps: ladderOrder(positions.filter((p) => p.line === side)).map((x) => ({ key: x.pos.key, name: x.pos.name, cur: !!pos && x.pos.key === pos.key, line: x.line, arrow: x.arrow })),
      side, state,
      roleZh: text?.roleZh || '', roleEn: text?.roleEn || '', decideZh: text?.decideZh || '', decideEn: text?.decideEn || '',
      nextName: pos ? posName(positions, posNext(positions, pos.key)) : '',
      items,
    },
    levels: allBizKeys(cfg).map((b) => ({ biz: b, level: levels[b] || 0, kb: (TRAIN_BIZ_KEYS as string[]).includes(b) })),
    kpi,
    team: {
      quarter, expected: qRows.length, attended: qRows.filter((x) => x.attended).length,
      todo: mine.filter((x) => x.p.status === 'todo' && x.targeted).map(row),
      done: mine.filter((x) => x.p.status === 'done').reverse().slice(0, 12).map(row),
    },
    teamOpen: me.admin ? tp.requests.filter((r) => r.status === 'open').length : null,
    reread: rereadOf(d, target),   // REQ-097:「提醒」块 —— 能打开这份档案的人都看得到
    engPicks: side === 'eng' ? { behav: pickFlag(d, 'behav'), team: pickFlag(d, 'team') } : null,   // REQ-108:工程师版档案里「管理行为」「团队培训」两块要不要出现
    engAssess: side === 'eng' ? engAssess108(d, target, cfg, now) : null,   // REQ-108:工程师版的「评估记录」
    pmHistory: pmHistory107(d, target, now),   // REQ-107:工程师线上的人在 PM 路径上留下的记录(只读;没有 = null,这一块不显示)
  };
}
