'use client';

/* ===== REQ-062 · 新人培训 =====
   页签(按身份出现):
   - 我的培训:新人主线 + 业务路径的关卡(学员);最下面「其他培训」= REQ-036 的老路径,功能不变
   - 待我评估:带教人(只有自己带的人)、PD / BD
   - 能力矩阵、路径与评分表、其他培训管理:REQ-083 起只有 PD / BD(含 FW)。
     以前 PM 看得到自己那一行矩阵和只读的路径、带教人能维护题库和点名、名单里的人有课程页签 —— 都收回了;
     PM 还用得到的两样放进了「我的培训」:自己各业务的级别、自己参加的课程(都只读)。后端同样不再把这些数据发给他们。
   - 模块库(REQ-091):代替原来的「6 个月课程」页签。管理模块 M0 – M8 + 技能模块 S1 – S7(= 原来的课程)。
     看得到培训的人都有这个页签:PD / BD 能改;带教人只读、看得到评分要点;其他人只读。学员名单、点名、考核还是只给 PD / BD。
     旧网址 ?v=training&s=courses 落到这个页签。
   - 评估与补训(REQ-095):带教人、PD / BD。统一的规则(只读)、补训对应表(PD / BD 可改)、补训一览;数字 = 等我确认的补训建议
   - 入职定级(REQ-093):带教人、PD / BD。五步的说明、在等定级的人、在职的人做一次测评、案例题库与评分细则
   - 每周带教(REQ-080):带教人、PD / BD;本人看自己的在「我的培训」里(只读)
   - 情境卡(REQ-082):所有 PM 可读;带教人、PD / BD 可以增改、抽题打分
   - REQ-096:有成长档案的账号(PD / BD、培训名单里的人、带教人)没有「我的培训」这个子页签了 —— 原来的内容在「成长档案 / 我的成长」的「关卡」那一块;
     ?v=training、?v=training&s=mine 由 App 直接送到成长档案。没有成长档案的账号(Sales、Finance、不在名单里的成员…)还是原来的「我的培训」
     (他们可能有指派给自己的「其他培训」)。PD / BD 自己被指派的「其他培训」放在「其他培训管理」页签的最下面。
   页签记在网址里(?v=training&s=coach 或 s=coach:名字),手机上可以把「每周带教」存成书签直接打开。
   数据都从 /api/train 一次拿(这个人能看到的范围由后端定),操作走 POST /api/train。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import LegacyTraining from './TrainingLegacy';
import MyTraining from './training/Mine';
import Review from './training/Review';
import Matrix from './training/Matrix';
import Paths from './training/Paths';
import ModLibrary from './training/Mods091';
import PlaceTab from './training/Place093';
import FixTab from './training/Fix095';
import Coach from './training/Coach';
import Cards from './training/Cards';
import { canManageTraining } from '@/lib/train083';
import { hasProfile } from '@/lib/growth090';
import type { Bundle } from './training/shared';

type Tab = 'mine' | 'review' | 'fix' | 'place' | 'coach' | 'cards' | 'matrix' | 'paths' | 'mods' | 'legacy';
const TABS: Tab[] = ['mine', 'review', 'fix', 'place', 'coach', 'cards', 'matrix', 'paths', 'mods', 'legacy'];
/* REQ-091:「6 个月课程」页签没有了,旧书签(s=courses)落到「模块库」 */
const OLD_TAB: Record<string, Tab> = { courses: 'mods' };

export default function TrainingView() {
  const { t } = useLang();
  const [b, setB] = useState<Bundle | null>(null);
  const [err, setErr] = useState('');
  /* REQ-080:页签和「每周带教」里选的人记在网址里(view.sub = 'coach' / 'coach:Alice'),别的页面可以直接跳过来 */
  const { view, setView, setTrainBiz, me, growthProfile } = useStore();
  const profile = hasProfile(me, !!growthProfile);   // REQ-096:有成长档案的账号没有「我的培训」子页签
  /* REQ-086:数据里带着新加的业务的名字,先放进 bizLabel 再画 */
  const onData = useCallback((x: Bundle) => { setTrainBiz(x?.config?.bizx); setB(x); }, [setTrainBiz]);
  const [subTab, subWho] = (() => { const x = view.sub || ''; const i = x.indexOf(':'); return i < 0 ? [x, ''] : [x.slice(0, i), x.slice(i + 1)]; })();
  const tab: Tab = OLD_TAB[subTab] || ((TABS as string[]).includes(subTab) ? (subTab as Tab) : 'mine');
  const setTab = useCallback((k: Tab, who?: string) => setView({ name: 'training', sub: who ? `${k}:${who}` : k }), [setView]);
  const load = useCallback(async () => {
    const r = await fetch('/api/train');
    if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || t('加载失败', 'Could not load')); return; }
    onData(await r.json());
  }, [t, onData]);
  useEffect(() => { load(); }, [load]);

  if (err) return <div className="panel" style={{ padding: 30, color: 'var(--danger)' }}>{err}</div>;
  if (!b) return <div className="panel" style={{ padding: 34, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('加载中…', 'Loading…')}</div>;

  const reviewer = b.me.admin || b.me.mentees.length > 0;
  const manage = canManageTraining(b.me);   // REQ-083:4 个管理页签只有 PD / BD(含 FW)
  const tabs: [Tab, string, number?][] = [
    ...(profile ? [] : [['mine', t('我的培训', 'My training')] as [Tab, string]]),
    ...(reviewer ? [['review', t('待我评估', 'To assess'), b.queue.length] as [Tab, string, number]] : []),
    /* REQ-095:评估与补训 —— 规则、补训对应表、补训一览。带教人、PD / BD;数字 = 等我确认的补训建议 */
    ...(b.fix?.tab ? [['fix', t('评估与补训', 'Assessment & remedial'), (b.fix.pending || []).length] as [Tab, string, number]] : []),
    /* REQ-093:入职定级(五步)+ 在职的人做一次测评。带教人、PD / BD;数字 = 在等定级的人 + 进行中的测评 */
    ...(reviewer ? [['place', t('入职定级', 'Placement'), (b.place?.rows || []).filter((x) => x.status === 'open').length] as [Tab, string, number]] : []),
    ...(reviewer ? [['coach', t('每周带教', 'Weekly coaching')] as [Tab, string]] : []),
    ...(reviewer || b.me.role === 'pm' || b.me.noviceStart != null ? [['cards', t('情境卡', 'Scenario cards')] as [Tab, string]] : []),
    ...(manage ? [
      ['matrix', t('能力矩阵', 'Competency matrix')] as [Tab, string],
      ['paths', t('路径与评分表 · 晋级路线', 'Paths & rubrics · Ladder')] as [Tab, string],   // REQ-094:晋级路线放在这一页最上面
    ] : []),
    ['mods', t('模块库', 'Module library')] as [Tab, string],
    ...(manage ? [['legacy', t('其他培训管理', 'Other training (manage)')] as [Tab, string]] : []),
  ];
  const cur = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];   // 网址里没有子页签(或 s=home)= 第一个

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="detail-tabs tr-tabs" style={{ borderTop: 'none' }}>
        {tabs.map(([k, label, n]) => (
          <button key={k} className={`detail-tab${cur === k ? ' active' : ''}`} data-testid={`tr-tab-${k}`} onClick={() => setTab(k)}>
            {label}{n ? <span className="badge tnum" style={{ marginLeft: 6, background: 'var(--navy900)', color: '#fff', padding: '1px 7px', fontSize: 11 }}>{n}</span> : null}
          </button>
        ))}
      </div>
      {cur === 'mine' && <MyTraining b={b} onData={onData} legacy={<LegacyTraining only="mine" />} />}
      {cur === 'review' && <Review b={b} onData={onData} />}
      {cur === 'fix' && <FixTab b={b} onData={onData} />}
      {cur === 'place' && <PlaceTab b={b} onData={onData} />}
      {cur === 'coach' && <Coach who={subWho} onWho={(n) => setTab('coach', n)} onMatrix={() => setTab('matrix')} />}
      {cur === 'cards' && <Cards who={subWho} onWho={(n) => setTab('cards', n)} />}
      {cur === 'matrix' && <Matrix b={b} onData={onData} focus={subWho} />}
      {cur === 'paths' && <Paths b={b} onData={onData} focus={subWho} />}
      {cur === 'mods' && <ModLibrary b={b} onData={onData} focus={subWho} />}
      {cur === 'legacy' && <LegacyTraining only="admin" />}
      {/* REQ-096:PD / BD 没有「我的培训」了,指派给他们自己的「其他培训」放在这里 */}
      {cur === 'legacy' && profile && (
        <div className="panel clip" data-testid="legacy-mine">
          <div className="panel-head"><span className="panel-title">{t('指派给我的其他培训', 'Other training assigned to me')}</span></div>
          <div style={{ padding: 14 }}><LegacyTraining only="mine" /></div>
        </div>
      )}
    </div>
  );
}
