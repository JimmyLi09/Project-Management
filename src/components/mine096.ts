'use client';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { hasProfile } from '@/lib/growth090';

/* REQ-096:原来的「我的培训」对有成长档案的账号(培训名单里的人、带教人、PD / BD)来说搬进了「我的成长」。
   文案里提到这一页、「去看 →」这类入口都用这里的 —— 没有成长档案的账号(Sales、Finance…)还是原来的「我的培训」。 */
export function useMine() {
  const { me, growthProfile, setView } = useStore();
  const { t } = useLang();
  const has = hasProfile(me, !!growthProfile);
  return {
    has,
    name: has ? t('我的成长', 'My growth') : t('我的培训', 'My training'),
    /* block:成长档案里的哪一块(stages / plan / assess …);不带名字 = 自己的档案 */
    open: (block?: string) => setView(has ? { name: 'profile', sub: block ? `#${block}` : undefined } : { name: 'training', sub: 'mine' }),
  };
}
