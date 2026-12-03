'use client';
/* REQ-074:从「等我处理」/「代办」点进项目时,滚到这一步所在的那一块(view.sub 带着它的名字:wf / accept / submit)。
   页面上方的卡片可能晚一点才渲染出来,所以过一会儿再对一次位置。 */
import { useEffect, useRef } from 'react';
import { useStore } from './store';

export function useJump<T extends HTMLElement = HTMLDivElement>(key: string) {
  const { view } = useStore();
  const ref = useRef<T>(null);
  useEffect(() => {
    if (view.name !== 'project' || view.sub !== key) return;
    const go = () => ref.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
    go();
    const t1 = setTimeout(go, 400), t2 = setTimeout(go, 1200);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [view.name, view.sub, view.pid, key]);
  return ref;
}
