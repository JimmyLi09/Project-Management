'use client';

/* ===== REQ-090 ·「PM 成长」顶上那一排页签 =====
   成长档案(PD / BD)/ 我的成长(培训名单里的其他人;REQ-096)/ 知识库 / 培训管理(PD / BD)/ 团队培训规划(PD / BD)/ KPI 看板(PD / BD)。
   REQ-101:不是 PD / BD 的人没有「团队培训规划」;「培训」只剩两种 —— 带教人的「我带的人」、没有成长档案但有旧培训路径的账号的「培训」。
   REQ-096:「我的 KPI」页签没有了(PM 的 KPI 在成长档案里看);没有成长档案的账号(Sales、Finance…)没有第一个页签。
   每个页签的网址还是原来的(?v=knowledge / training / teamtrain / kpi),新加 ?v=profile,所以刷新、收藏、手机书签都回到同一页。
   培训自己的子页签(待我评估、每周带教…)在它下面第二排,由 TrainingView 自己画。 */
import React from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { growthTabs, hasProfile, type GrowthTab } from '@/lib/growth090';

export default function GrowthTabs({ active }: { active: GrowthTab | null }) {
  const { me, kpiScope, growthProfile, growthMentor, growthLegacy, setView } = useStore();
  const { lang } = useLang();
  return (
    <div className="growth-tabs" data-testid="growth-tabs" role="tablist" aria-label={lang === 'zh' ? '成长与培训' : 'Growth & Training'}>
      {growthTabs(me, kpiScope, { profile: hasProfile(me, !!growthProfile), mentor: !!growthMentor, legacy: !!growthLegacy }).map((x) => (
        <button key={x.view} type="button" role="tab" aria-selected={active === x.view}
          className={`growth-tab${active === x.view ? ' active' : ''}`} data-testid={`growth-tab-${x.view}`} onClick={() => setView(x.sub ? { name: x.view, sub: x.sub } : { name: x.view })}>
          {lang === 'zh' ? x.zh : x.en}
        </button>
      ))}
    </div>
  );
}
