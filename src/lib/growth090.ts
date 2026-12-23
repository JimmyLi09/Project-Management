/* ===== REQ-090 ·「PM 成长」:左边菜单四项合成一项,顶上一排页签 =====
   纯计算,页面和单元测试用同一份。
   知识库 / 培训 / 团队培训规划 / KPI 看板四个页面本身没有动,网址也还是原来的
   (?v=knowledge、?v=training&s=coach、?v=teamtrain、?v=kpi)—— 只是外面套了一层页签,所以旧书签、平台里
   原来跳到这四页的入口都不用改。新加两个:?v=growth(进「PM 成长」,落到默认页签)、?v=mykpi(PM 的「我的 KPI」,过渡用)。 */
import { isFull, type Identity } from './permissions';

export type GrowthViewName = 'growth' | 'knowledge' | 'training' | 'teamtrain' | 'kpi' | 'mykpi';
export type GrowthTab = Exclude<GrowthViewName, 'growth'>;
export const GROWTH_VIEWS: readonly GrowthViewName[] = ['growth', 'knowledge', 'training', 'teamtrain', 'kpi', 'mykpi'];
export const inGrowth = (v: string): v is GrowthViewName => (GROWTH_VIEWS as readonly string[]).includes(v);
/* KPI 的范围(/api/kpi-rules 回的 kpiScope):all = PD / BD;own = PM 且「PM 看自己的」开着;null = 进不了 */
export type KpiScope = 'all' | 'own' | null;

/* 「我的 KPI」:只有 PM,而且「PM 看自己的」开着。Sales 不管范围传的是什么都没有 */
const hasMyKpi = (me: Identity, scope: KpiScope) => me.role === 'pm' && scope === 'own';

/* 这个人看得到哪几个页签(顺序就是页面上的顺序) */
export function growthTabs(me: Identity, scope: KpiScope): { view: GrowthTab; zh: string; en: string }[] {
  const full = isFull(me);
  return [
    { view: 'knowledge' as const, zh: '知识库', en: 'Knowledge' },
    full ? { view: 'training' as const, zh: '培训管理', en: 'Training admin' } : { view: 'training' as const, zh: '培训', en: 'Training' },
    { view: 'teamtrain' as const, zh: '团队培训规划', en: 'Team training' },
    ...(full ? [{ view: 'kpi' as const, zh: 'KPI 看板', en: 'KPI Board' }] : []),
    ...(!full && hasMyKpi(me, scope) ? [{ view: 'mykpi' as const, zh: '我的 KPI', en: 'My KPI' }] : []),
  ];
}

/* 进「PM 成长」默认打开哪个页签:PD / BD = 培训管理,其他人 = 培训(REQ-096 做完后改成成长档案 / 我的成长) */
export const growthDefault = (_me: Identity): GrowthTab => 'training';

/* 网址上的页面 → 实际亮哪个页签、能不能看。
   ?v=kpi:PD / BD 是看板;PM 落到「我的 KPI」(开关关着 = 没有权限);Sales 和其他人 = 没有权限。 */
export function growthView(v: GrowthViewName, me: Identity, scope: KpiScope): { tab: GrowthTab; ok: boolean } {
  if (v === 'growth') return { tab: growthDefault(me), ok: true };
  if (v === 'kpi' || v === 'mykpi') {
    if (isFull(me)) return { tab: 'kpi', ok: true };
    if (me.role === 'pm') return { tab: 'mykpi', ok: hasMyKpi(me, scope) };
    return { tab: 'kpi', ok: false };
  }
  return { tab: v, ok: true };
}
