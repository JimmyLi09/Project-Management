'use client';

/* ===== REQ-090 ·「PM 成长」顶上那一排页签 =====
   知识库 / 培训(PD / BD 叫「培训管理」)/ 团队培训规划 / KPI 看板(PD / BD)/ 我的 KPI(PM,开关开着才有;过渡用,REQ-096 并进「我的成长」)。
   每个页签就是原来那一页,网址也还是原来的(?v=knowledge / training / teamtrain / kpi),所以刷新、收藏、手机书签都回到同一页。
   培训自己的子页签(我的培训、待我评估、每周带教…)在它下面第二排,由 TrainingView 自己画。 */
import React from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { growthTabs, type GrowthTab } from '@/lib/growth090';

export default function GrowthTabs({ active }: { active: GrowthTab | null }) {
  const { me, kpiScope, go } = useStore();
  const { lang } = useLang();
  return (
    <div className="growth-tabs" data-testid="growth-tabs" role="tablist" aria-label={lang === 'zh' ? 'PM 成长' : 'PM Growth'}>
      {growthTabs(me, kpiScope).map((x) => (
        <button key={x.view} type="button" role="tab" aria-selected={active === x.view}
          className={`growth-tab${active === x.view ? ' active' : ''}`} data-testid={`growth-tab-${x.view}`} onClick={() => go(x.view)}>
          {lang === 'zh' ? x.zh : x.en}
        </button>
      ))}
    </div>
  );
}
