'use client';

/* ===== REQ-100 · 管理案例题的提醒(铃铛、总览、我的待办共用)=====
   数据来自 GET /api/train-notice(很小、只读);培训那边每次操作完(/api/train 返回的大包里带着同一份)顺手更新,
   所以打完分以后铃铛、总览上的提醒不用刷新就没了。铃铛所在的外框每分钟、以及窗口切回来时再拿一次 —— 别人交了题不用刷新也看得到。
   提醒只在平台内。 */
import React, { useEffect, useState } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { bellText, countN100, emptyN100, lineOf, subOf100, type N100, type N100Item } from '@/lib/notice100';

let cur: N100 = emptyN100();
let loaded = false;
let busy: Promise<void> | null = null;
const subs = new Set<(n: N100) => void>();
const same = (a: N100, b: N100) => JSON.stringify(a) === JSON.stringify(b);

/* 培训的大包到了:里面带着同一份提醒,直接用 */
export function set100(n: N100 | null | undefined) {
  if (!n || !Array.isArray(n.score)) return;
  loaded = true;
  if (same(cur, n)) return;
  cur = n;
  subs.forEach((f) => f(cur));
}
export function refresh100(): Promise<void> {
  if (busy) return busy;
  busy = fetch('/api/train-notice').then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) set100(j as N100); }).catch(() => undefined).finally(() => { busy = null; });
  return busy;
}

/* poll = 这个组件负责定时再拿(只有外框的铃铛开;别处只在自己出现时拿一次) */
export function useNotice100(poll = false): N100 {
  const [n, setN] = useState<N100>(cur);
  useEffect(() => {
    subs.add(setN);
    setN(cur);
    if (!loaded || !poll) void refresh100();
    return () => { subs.delete(setN); };
  }, [poll]);
  useEffect(() => {
    if (!poll) return;
    const tick = () => { if (document.visibilityState === 'visible') void refresh100(); };
    const id = window.setInterval(tick, 60000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
    return () => { window.clearInterval(id); window.removeEventListener('focus', tick); document.removeEventListener('visibilitychange', tick); };
  }, [poll]);
  return n;
}

const fmtDay = (ms: number) => (ms ? new Date(ms).toLocaleDateString() : '');
const AMBER = '#8a5a08', GREEN = '#0f6a48';

/* 点一条提醒:到那个人的成长档案,打分面板 / 结果那一步已经打开(本人的「已打分」→ 自己的档案) */
export function useGo100() {
  const { setView } = useStore();
  return (n: N100Item) => setView({ name: 'profile', sub: subOf100(n) });
}

/* 我的待办 › 培训那一块里的几行(一人一行) */
export function Lines100({ n }: { n: N100 }) {
  const { lang } = useLang();
  const go = useGo100();
  if (!countN100(n)) return null;
  return (
    <>
      {[...n.score, ...n.result, ...n.scored].map((x) => (
        <button key={`${x.kind}-${x.ans}`} type="button" data-testid="n100-line" data-kind={x.kind} data-user={x.user} onClick={() => go(x)}
          style={{ fontSize: 12.5, color: x.kind === 'scored' ? GREEN : AMBER, fontWeight: 600, background: 'none', border: 'none', padding: 0, cursor: 'pointer', textDecoration: 'underline', textAlign: 'left' }}>
          {lineOf(x, lang, fmtDay(x.at))}
        </button>
      ))}
    </>
  );
}

/* 总览:「等我处理」下面多出来的一块(没有就不画) */
export function Panel100() {
  const { lang, t } = useLang();
  const n = useNotice100();
  const go = useGo100();
  const list = [...n.score, ...n.result];   // 本人的「已打分」只在我的待办里
  if (!list.length) return null;
  return (
    <div className="panel clip" data-testid="n100-panel" style={{ marginBottom: 16 }}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">🎓 {t('培训 · 等我处理', 'Training · waiting on me')} <span className="badge tnum" style={{ background: '#fbf0dc', color: AMBER }}>{list.length}</span></span>
      </div>
      {list.map((x) => (
        <div key={`${x.kind}-${x.ans}`} className="row-hover" data-testid="n100-row" data-kind={x.kind} data-user={x.user} onClick={() => go(x)}
          style={{ padding: '10px 18px', borderTop: '1px solid var(--row-line)', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontSize: 13 }}>
          <span style={{ flex: 1, minWidth: 0 }}>{lineOf(x, lang, fmtDay(x.at))}</span>
          <span style={{ fontSize: 12, color: 'var(--info)', whiteSpace: 'nowrap' }}>{x.kind === 'score' ? t('去打分 →', 'Score it →') : t('去填结果 →', 'Record the result →')}</span>
        </div>
      ))}
    </div>
  );
}

/* 铃铛里的几条(放在逾期项的上面) */
export function BellRows100({ n, onPick }: { n: N100; onPick: () => void }) {
  const { lang, t } = useLang();
  const go = useGo100();
  const list = [...n.score, ...n.result];
  if (!list.length) return null;
  return (
    <>
      {list.map((x) => (
        <div key={`${x.kind}-${x.ans}`} className="row-hover" data-testid="n100-bell" data-kind={x.kind} data-user={x.user}
          style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', cursor: 'pointer', display: 'flex', gap: 10 }}
          onClick={() => { onPick(); go(x); }}>
          <span className="badge" style={{ background: '#fbf0dc', color: AMBER, flexShrink: 0 }}>{x.kind === 'score' ? t('待打分', 'To score') : t('结果待填', 'Result')}</span>
          <div style={{ minWidth: 0, fontSize: 13, fontWeight: 600 }}>{bellText(x, lang, fmtDay(x.at))}
            <div style={{ fontSize: 11.5, color: 'var(--text2)', fontWeight: 400 }}>{x.entry ? t('入职定级 · 管理案例题', 'Placement · management case') : t('管理测评', 'Management review')}{x.at ? ` · ${fmtDay(x.at)}` : ''}</div>
          </div>
        </div>
      ))}
    </>
  );
}
export const bellCount100 = (n: N100) => n.score.length + n.result.length;
