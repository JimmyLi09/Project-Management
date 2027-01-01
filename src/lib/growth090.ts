/* ===== REQ-090 ·「PM 成长」:左边菜单四项合成一项,顶上一排页签 =====
   纯计算,页面和单元测试用同一份。
   知识库 / 培训 / 团队培训规划 / KPI 看板四个页面本身没有动,网址也还是原来的
   (?v=knowledge、?v=training&s=coach、?v=teamtrain、?v=kpi)—— 只是外面套了一层页签,所以旧书签、平台里
   原来跳到这四页的入口都不用改。新加两个:?v=growth(进「PM 成长」,落到默认页签)、?v=mykpi(PM 的「我的 KPI」,过渡用;REQ-096 起落到成长档案)。 */
import { isFull, type Identity } from './permissions';
import { CLOSED_TABS, MENTOR_TABS, trainTabOf } from './scope101';

/* REQ-096:第一个页签 = 成长档案(PD / BD)/ 我的成长(培训名单里的其他人);「我的 KPI」页签没有了,PM 的 KPI 在成长档案里看。
   ?v=profile&s=<名字> = 直接打开某个人的档案。旧网址:?v=mykpi、PM 打开 ?v=kpi、?v=training(不带子页签)、?v=training&s=mine 都落到成长档案。
   profile = 这个账号有没有成长档案(PD / BD、培训名单里的人、带教人;Sales / Finance 这些不在名单里的账号没有) */
export type GrowthViewName = 'growth' | 'profile' | 'knowledge' | 'training' | 'teamtrain' | 'kpi' | 'mykpi';
export type GrowthTab = Exclude<GrowthViewName, 'growth' | 'mykpi'>;
export const GROWTH_VIEWS: readonly GrowthViewName[] = ['growth', 'profile', 'knowledge', 'training', 'teamtrain', 'kpi', 'mykpi'];
export const inGrowth = (v: string): v is GrowthViewName => (GROWTH_VIEWS as readonly string[]).includes(v);
/* KPI 的范围(/api/kpi-rules 回的 kpiScope):all = PD / BD;own = PM 且「PM 看自己的」开着;null = 进不了 */
export type KpiScope = 'all' | 'own' | null;

/* 「培训」页签点下去到哪:不带子页签的 ?v=training 现在是成长档案(原来的「我的培训」),所以页签自己带一个 s=home = 培训里的第一个子页签 */
export const TRAIN_HOME = 'home';
/* 这个账号有没有成长档案。PD / BD、PM 角色按角色就知道(不用等接口);其他角色看接口回的 flag(在培训名单里 / 带着人) */
export const hasProfile = (me: Identity, flag: boolean) => isFull(me) || me.role === 'pm' || flag;

/* REQ-101:页签还要看两样(都由接口回,不按人名、不按职位):
   mentor = 名下有带教对象;legacy = 有 REQ-036 指派给他的旧培训路径(没有成长档案的账号才用得到)。
   第三个参数原来是一个布尔(有没有成长档案),老的调用照旧。 */
export interface GrowthFlags { profile?: boolean; mentor?: boolean; legacy?: boolean; sub?: string }
const flagsOf = (x: boolean | GrowthFlags | undefined): GrowthFlags => (typeof x === 'object' && x ? x : { profile: !!x });

/* 这个人看得到哪几个页签(顺序就是页面上的顺序)。
   REQ-101:不是 PD / BD 的人没有「团队培训规划」;「培训」只剩两种 ——
   带教人的「我带的人」(待我评估、每周带教、入职定级);没有成长档案、但有旧培训路径的账号的「培训 › 我的培训」。 */
export function growthTabs(me: Identity, _scope: KpiScope, flags: boolean | GrowthFlags = false): { view: GrowthTab; sub?: string; zh: string; en: string }[] {
  const full = isFull(me);
  const f = flagsOf(flags);
  const profile = !!f.profile;
  if (full) return [
    ...(profile ? [{ view: 'profile' as const, zh: '成长档案', en: 'Growth profiles' }] : []),
    { view: 'knowledge' as const, zh: '知识库', en: 'Knowledge' },
    { view: 'training' as const, sub: TRAIN_HOME, zh: '培训管理', en: 'Training admin' },
    { view: 'teamtrain' as const, zh: '团队培训规划', en: 'Team training' },
    { view: 'kpi' as const, zh: 'KPI 看板', en: 'KPI Board' },
  ];
  return [
    ...(profile ? [{ view: 'profile' as const, zh: '我的成长', en: 'My growth' }] : []),
    { view: 'knowledge' as const, zh: '知识库', en: 'Knowledge' },
    ...(f.mentor ? [{ view: 'training' as const, sub: TRAIN_HOME, zh: '我带的人', en: 'My mentees' }]
      : !profile && f.legacy ? [{ view: 'training' as const, zh: '培训', en: 'Training' }] : []),
  ];
}

/* 进「PM 成长」默认打开哪个页签:有成长档案的人 = 成长档案 / 我的成长;
   没有的(Sales、Finance…)= 培训(REQ-101:有旧培训路径、或带着人才有这个页签),都没有 = 知识库 */
export const growthDefault = (me: Identity, flags: boolean | GrowthFlags = false): GrowthTab => {
  const f = flagsOf(flags);
  if (f.profile) return 'profile';
  return isFull(me) || f.mentor || f.legacy ? 'training' : 'knowledge';
};

/* 网址上的页面 → 实际亮哪个页签、能不能看。
   ?v=kpi:PD / BD 是看板;有成长档案的人落到成长档案(KPI 在里面;开关关着就没有那一块);Sales 和其他人 = 没有权限。
   ?v=training:不带子页签、或 s=mine(原来的「我的培训」)= 成长档案;没有成长档案的账号还是原来的培训页。
   REQ-101(不是 PD / BD 的人):
   - ?v=teamtrain、?v=training&s=cards / mods / fix(和旧的 s=courses)= 没有权限;
   - s=review / coach / place:带教人 = 「我带的人」;
   - 别的(没有这个子页签的人、s=matrix 这些 REQ-083 收掉的)照 REQ-083 的老规则落到「我的培训」:
     有成长档案 = 我的成长;没有成长档案、有旧培训路径 = 培训 › 我的培训;都没有 = 没有权限。 */
export function growthView(v: GrowthViewName, me: Identity, _scope: KpiScope, o: GrowthFlags = {}): { tab: GrowthTab; ok: boolean } {
  const profile = !!o.profile;
  if (v === 'growth') return { tab: growthDefault(me, o), ok: true };
  if (v === 'profile') return { tab: 'profile', ok: profile };
  if (v === 'kpi' || v === 'mykpi') {
    if (isFull(me)) return { tab: 'kpi', ok: true };
    if (profile) return { tab: 'profile', ok: true };
    return { tab: 'kpi', ok: false };
  }
  if (v === 'training' && profile && (!o.sub || o.sub === 'mine' || o.sub.startsWith('mine:'))) return { tab: 'profile', ok: true };
  if (isFull(me)) return { tab: v, ok: true };
  if (v === 'teamtrain') return { tab: 'teamtrain', ok: false };
  if (v === 'training') {
    const k = trainTabOf(o.sub);
    if ((CLOSED_TABS as string[]).includes(k)) return { tab: 'training', ok: false };
    if (o.mentor && (k === '' || k === TRAIN_HOME || (MENTOR_TABS as string[]).includes(k))) return { tab: 'training', ok: true };
    if (profile) return { tab: 'profile', ok: true };
    return { tab: 'training', ok: !!o.mentor || !!o.legacy };
  }
  return { tab: v, ok: true };
}
