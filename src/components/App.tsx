'use client';

import React, { useEffect, useMemo, useState } from 'react';
import type { User } from '@/lib/types';
import type { PermTable } from '@/lib/permTable';
import { StoreProvider, useStore, type View } from './store';
import { allOverdue, awaitingPayment, fmtDate, isMyProject } from '@/lib/project';
import { myStep } from '@/lib/queue074';
import { canCreate, canSeeModule, canViewPrices, isFull, isArchivedFor } from '@/lib/permissions';
import type { PermModule } from '@/lib/permTable';
import { myTasks } from '@/lib/myTasks';
import { roleTerm } from '@/lib/terms';
import { useLang } from '@/lib/i18n';
import { Avatar, AvatarSrcProvider, Ell, Icon } from './ui';
import { MyUsageModal, useHeartbeat } from './views/UsageView';
import OverviewView from './views/OverviewView';
import ProjectsView, { NewProjectModal } from './views/ProjectsView';
import TeamView from './views/TeamView';
import MyTasksView from './views/MyTasksView';
import DirectorUpdateView from './views/DirectorUpdateView';
import StatsView from './views/StatsView';
import ContactsView from './views/ContactsView';
import RegistersView from './views/RegistersView';
import AvCostView from './views/AvCostView';
import AvHomeView from './views/AvHomeView';
import AvConfigView from './views/AvConfigView';
import AvCostQuoteView from './views/AvCostQuoteView';
import AvLibraryView from './views/AvLibraryView';
import AvInquiryView from './views/AvInquiryView';
import AvPricesView from './views/AvPricesView';
import PrjStudioView from './views/PrjStudioView';
import ElvStudioView from './views/ElvStudioView';
import PvStudioView from './views/PvStudioView';
import AvQuoteView from './views/AvQuoteView';
import AvCasesView from './views/AvCasesView';
import LedIngestView from './views/LedIngestView';
import LedStudioView from './views/LedStudioView';
import FinanceView from './views/FinanceView';
import UsersView from './views/UsersView';
import TemplatesView from './views/TemplatesView';
import RulesView from './views/RulesView';
import KnowledgeView from './views/KnowledgeView';
import TrainingView from './views/TrainingView';
import TeamTrainView from './views/TeamTrainView';
import KpiView from './views/KpiView';
import ProfileView from './views/Profile096';
import GrowthTabs from './GrowthTabs';
import { BellRows100, bellCount100, useNotice100 } from './Notice100';
import { growthTabs, growthView, hasProfile, inGrowth } from '@/lib/growth090';
import ProjectDetail from './views/ProjectDetail';
import AvFlow, { stepOf } from './views/AvFlow';

export default function App({ user, permTable }: { user: User; permTable?: PermTable }) {
  return (
    <StoreProvider user={user} permTable={permTable}>
      <Shell />
    </StoreProvider>
  );
}

const PAGE_META: Record<string, { title: [string, string]; sub: [string, string] }> = {
  overview: { title: ['总览', 'Overview'], sub: ['项目组合健康度、团队负载与优先事项', 'Portfolio health, team load and priorities'] },
  projects: { title: ['项目', 'Projects'], sub: ['全部项目 · 按服务与负责人筛选', 'All projects · filter by service and PM'] },
  team: { title: ['团队负载', 'Team Allocation'], sub: ['团队工作量与项目分配', 'Workload and assignments across the team'] },
  mytasks: { title: ['我的待办', 'My Tasks'], sub: ['已逾期和本周内到期的任务 · 按到期日排序', 'Overdue and due this week · sorted by due date'] },
  dupdate: { title: ['向上汇报', 'Director Update'], sub: ['每周汇报、风险与决策闭环', 'Weekly updates, risks and decisions'] },
  stats: { title: ['统计报表', 'Reports'], sub: ['项目统计 · 按 PM 的项目数与积分', 'Projects and points by PM'] },
  contacts: { title: ['通讯录', 'Contacts'], sub: ['所有客户、总包与联系人 · 可导出', 'All clients, contractors and contacts · exportable'] },
  registers: { title: ['项目档案', 'Registers'], sub: ['各项目 Job Record 汇总 · 硬件读登记表、软件读 4 栏表 · 可筛选导出', 'Every project\'s Job Record · hardware registers and software 4-column rows · filter & export'] },
  /* AV-017:四个合并页原来没有这几行,顶部标题一直显示「总览」 */
  avhome: { title: ['AV 工作台', 'AV Workbench'], sub: ['进行中的 AV 项目与各自卡在哪一步', 'Live AV projects and where each one stands'] },
  avconfig: { title: ['方案配置', 'Configuration'], sub: ['05 · 业务线在页内切换', '05 · Switch business lines in-page'] },
  avcostquote: { title: ['成本与报价 · 成本核算', 'Cost & quotation · Costing'], sub: ['06 · 单线成本 · 项目合并汇总', '06 · Line cost · project summary'] },
  avcostquote_quote: { title: ['成本与报价 · 报价审批', 'Cost & quotation · Quotation'], sub: ['07 · 合并报价 · PD / BD 审批', '07 · Quotation · PD / BD approval'] },
  avlibrary: { title: ['资料库 · 历史案例', 'Library · Past projects'], sub: ['LED 历史项目检索 · 保修与交付', 'Past LED projects · warranty and handover'] },
  avlibrary_prices: { title: ['资料库 · 价格库', 'Library · Price library'], sub: ['可编辑价格表 · 改价留痕', 'Editable prices · change history'] },
  avlibrary_prjconst: { title: ['资料库 · 投影常数', 'Library · Projection constants'], sub: ['PD 逐项确认 · 发布 prj@1.0', 'PD confirms each · publishes prj@1.0'] },
  avinquiry: { title: ['AV 立项询价', 'AV Inquiry'], sub: ['01 · 项目信息 · 业务线勾选 · 绑定规则包', '01 · Project, business lines and rule packs'] },
  prjstudio: { title: ['投影方案配置', 'Projection Configuration'], sub: ['05 · 投影 · 规则包 prj@0.2（融合组 × 投影面）', '05 · Projection · rule pack prj@0.2 (blend groups × faces)'] },
  elvstudio: { title: ['弱电方案配置', 'ELV Configuration'], sub: ['05 · 弱电 · 草案规则包 elv@0.1-draft', '05 · ELV · draft rule pack'] },
  pvstudio: { title: ['光伏方案配置', 'Solar PV Configuration'], sub: ['05 · 光伏 · 草案规则包 pv@0.1-draft', '05 · Solar PV · draft rule pack'] },
  avquote: { title: ['AV 报价审批', 'AV Quotation'], sub: ['07 · 合并报价 · PD / BD 审批', '07 · Quotation · PD / BD approval'] },
  avcost: { title: ['AV 成本核算', 'AV Costing'], sub: ['06 · 单线成本 · 项目合并汇总', '06 · Line cost · project summary'] },
  avcases: { title: ['AV 历史案例', 'AV Past Projects'], sub: ['LED 历史项目检索 · 关键词 · 点间距 · 面积', 'Past LED projects · keyword, pitch, area'] },
  avprices: { title: ['AV 价格库', 'AV Price Library'], sub: ['可编辑价格表 · 改价留痕 · 公司毛利下限', 'Editable prices · change history · margin floor'] },
  ledingest: { title: ['LED 图纸解析与校核', 'LED Drawing Review'], sub: ['02 图纸接入与分级 · 03 解析提取 · 04 人工校核', 'Intake & grading · extraction · human review'] },
  ledstudio: { title: ['LED 方案配置', 'LED Configuration'], sub: ['LED 词条 · 公式引擎 · 箱体拼接与线路出图', 'LED fields · formula engine · cabinet layout & wiring drawing'] },
  finance: { title: ['收款看板', 'Collections'], sub: ['开票与收款全局视图 · 逾期预警 · 可导出', 'Invoicing & payment across projects · overdue alerts · exportable'] },
  users: { title: ['用户与权限', 'Users & permissions'], sub: ['账号、角色与访问权限 · 只有 PD / BD 可以修改', 'Accounts, roles and access · PD / BD only'] },
  knowledge: { title: ['成长与培训 · 知识库', 'Growth & Training · Knowledge base'], sub: ['公司制度 / SOP / 培训资料 —— 可编辑、留版本、可导入导出', 'Company policies, SOPs and training material — versioned, importable and exportable'] },
  training: { title: ['成长与培训 · 培训', 'Growth & Training · Training'], sub: ['分阶段过关 · 带教人评估 · 能力矩阵(教材来自知识库)', 'Staged induction · mentor assessments · competency matrix — material lives in the knowledge base'] },
  teamtrain: { title: ['成长与培训 · 团队培训规划', 'Growth & Training · Team training plan'], sub: ['深圳制作团队 · 新加坡 PM 团队:要求 → 计划 → 进展 → 每月反馈', 'Shenzhen production · Singapore PMs: requests → plan → progress → monthly feedback'] },
  /* REQ-096:成长档案 / 我的成长(标题跟着页签的名字走) */
  profile: { title: ['成长与培训 · 成长档案', 'Growth & Training · Growth profiles'], sub: ['一个人一页:级别、关卡、KPI、个人计划、评估记录、团队培训', 'One page per person: level, stages, KPI, personal plan, assessments and team training'] },
  kpi: { title: ['成长与培训 · KPI 看板', 'Growth & Training · KPI Board'], sub: ['每月看 3 个数 · 项目分值(量)和质量分(质,5 个指标按原因算)· 可点开看每一分怎么来的', 'Three monthly numbers · project score (volume) and quality score (5 cause-based indicators) — click through to see how each score is derived'] },
  rules: { title: ['规则设置', 'Rules'], sub: ['积分规则:按业务分档、可改、留版本(来源《项目积分算法》)', 'Points rules: tiers per service, editable, versioned'] },
  templates: { title: ['模板管理', 'Templates'], sub: ['编辑生产排期与信息清单模板(仅影响之后新建的项目)', 'Edit schedule & checklist templates (affects new projects only)'] },
};

function Shell() {
  const { user, me, view, go, projects, allProjects, allUsers, setView, kpiScope, growthProfile, growthMentor, growthLegacy } = useStore();
  /* C6: name→photo map so every <Avatar> shows real uploaded photos
     (REQ-051: 用全部账号 —— 停用的人在历史记录里也还是他的头像) */
  const avatarMap = useMemo(() => {
    const m: Record<string, string> = {};
    allUsers.forEach((u) => { if (u.avatar) m[u.name] = u.avatar; });
    return m;
  }, [allUsers]);
  const { lang, setLang, t, dual, setDual } = useLang();
  const [showNew, setShowNew] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [showUsage, setShowUsage] = useState(false);   // REQ-060 我的使用记录
  useHeartbeat();   // REQ-060:在前台、5 分钟内有操作才每分钟报一次
  /* force a password change when the account is flagged (first login / after reset) */
  const [mustChange, setMustChange] = useState(!!user.mustChangePassword);
  /* bell shows only the current person's overdue items (A5 scoping) */
  const n100 = useNotice100(true);   // REQ-100:管理案例题等我打分 / 等我填结果(每分钟、切回窗口时再拿一次)
  const overdue = useMemo(() => (canSeeModule(me, 'schedule') ? allOverdue(projects.filter((p) => !isArchivedFor(p, me) && isMyProject(p, me))) : []), [projects, me]);

  useEffect(() => {
    if (!notifOpen) return;
    const close = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.notif-pop') && !t.closest('.bell-btn')) setNotifOpen(false);
    };
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [notifOpen]);

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    location.href = '/login';
  }

  const isProject = view.name === 'project';
  /* REQ-090:「PM 成长」里的页(成长档案 / 知识库 / 培训 / 团队培训规划 / KPI 看板)。growth.tab = 实际亮哪个页签;
     REQ-096:第一个页签是成长档案(有档案的账号才有);?v=kpi 对 PD / BD 是看板,对有档案的人落到成长档案,Sales 和其他人没有权限。
     不是 PD / BD、也不是 PM 角色的账号要等服务器说「有没有成长档案」(growthProfile),没拿到之前先不画,免得页签闪一下 */
  const profileOk = hasProfile(me, !!growthProfile);
  /* REQ-101:页签还要看「名下有没有带教对象」「有没有旧培训路径」(和 growthProfile 同一个接口回),所以不是 PD / BD 的人都等一下(以前 PM 角色不用等) */
  const growthFlags = { profile: profileOk, mentor: !!growthMentor, legacy: !!growthLegacy };
  const growthWait = inGrowth(view.name) && growthProfile === null && !isFull(me);
  const growth = inGrowth(view.name) && !growthWait ? growthView(view.name, me, kpiScope, { ...growthFlags, sub: view.sub }) : null;
  /* 合并页的标题随标签变(成本核算 / 报价审批、历史案例 / 价格库) */
  /* REQ-090:「PM 成长」里的页,标题 = PM 成长 · 页签的名字(PD / BD 的培训叫「培训管理」),副标题还是那一页原来的 */
  const growthMeta = growth && PAGE_META[growth.tab] ? (() => {
    const tab = growthTabs(me, kpiScope, growthFlags).find((x) => x.view === growth.tab);
    return tab ? { title: [`成长与培训 · ${tab.zh}`, `Growth & Training · ${tab.en}`] as [string, string], sub: PAGE_META[growth.tab].sub } : PAGE_META[growth.tab];
  })() : null;
  const meta = growthMeta
    || (view.name === 'avcostquote' && view.sub === 'quote' && PAGE_META.avcostquote_quote)
    || (view.name === 'avlibrary' && view.sub === 'prices' && PAGE_META.avlibrary_prices)
    || (view.name === 'avlibrary' && view.sub === 'prjconst' && PAGE_META.avlibrary_prjconst)
    || PAGE_META[view.name] || PAGE_META.overview;
  const inFlow = !!stepOf(view);
  const project = isProject ? allProjects.find((p) => p.id === view.pid) : undefined;   // REQ-054:售前记录也能打开

  /* REQ-051: 页面属于权限表的哪个模块。「不可见」的不出现在菜单里,直接打网址进来也只看到一句「没有权限」
     (数据那一层由接口挡:项目接口不下发、AV 接口直接拒绝) */
  const VIEW_MODULE: Partial<Record<View['name'], PermModule>> = {
    team: 'stats', stats: 'stats', kpi: 'stats', contacts: 'contacts', registers: 'record', finance: 'finance', users: 'users',
  };
  const moduleOf = (n: View['name']): PermModule | undefined => (AV_VIEWS.includes(n) ? 'avcost' : VIEW_MODULE[n]);
  /* REQ-070:KPI 看板对 PM / Sales 不走权限表的「统计」模块,走它自己的开关(kpiScope) */
  /* REQ-101:「PM 成长」里的页都走 growthView(团队培训规划、培训里收掉的子页签对不是 PD / BD 的人 = 没有权限) */
  const allowed = (n: View['name']) => { if (inGrowth(n)) return growthWait || growthView(n, me, kpiScope, { ...growthFlags, sub: n === view.name ? view.sub : undefined }).ok; const m = moduleOf(n); return !m || canSeeModule(me, m); };
  const navItem = (name: typeof view.name, icon: string, label: string, badge?: number) => (allowed(name) ? (
    <button className={`side-item ${view.name === name ? 'active' : ''}`} onClick={() => go(name)} data-testid={`nav-${name}`}>
      <Icon name={icon} size={17} />
      <span className="grow">{label}</span>
      {badge ? <span className="side-badge tnum">{badge}</span> : null}
    </button>
  ) : null);

  /* ===== 0929 改版:AV 收成一个分组 =====
     原来 10 个 AV 入口平铺在侧栏里,和项目、待办、档案挤在一起,一眼扫不完。
     现在收成一个可展开的父项 + 6 个子项。当前在 AV 模块里就自动展开;手动
     开合的状态记在浏览器里,不跟着刷新丢。 */
  const AV_VIEWS: View['name'][] = [
    'avhome', 'avinquiry', 'ledingest', 'avconfig', 'avcostquote', 'avlibrary',
    /* 老的单页入口(store 里已统一落到合并页上,见 normalizeView),
       所以也算在「人在 AV 模块里」之内 */
    'ledstudio', 'prjstudio', 'elvstudio', 'pvstudio', 'avcost', 'avquote', 'avcases', 'avprices',
  ];
  const inAv = AV_VIEWS.includes(view.name);
  /* 首屏一律按「收起」渲染,挂载后再读本地记的展开状态。
     不能在 useState 的初始化函数里读 localStorage:服务端没有它,算出来是收起;
     客户端首屏读到「展开」就多渲染一串子菜单 —— 两边 HTML 对不上,React 报
     #418 水合失败,整棵树退回客户端重画一遍。只要谁展开过一次 AV 分组,之后每次
     打开页面都会中招。与 lib/i18n.tsx 读语言偏好是同一个做法。 */
  const [avOpen, setAvOpen] = useState(false);
  useEffect(() => {
    try { if (localStorage.getItem('audax.avNavOpen') === '1') setAvOpen(true); }
    catch { /* 隐私模式 / 禁用存储:按收起走 */ }
  }, []);
  const toggleAv = () => {
    const next = !(avOpen || inAv);
    setAvOpen(next);
    try { localStorage.setItem('audax.avNavOpen', next ? '1' : '0'); } catch {}
  };
  const avSub = (name: View['name'], label: string, on?: boolean) => (
    <button key={name} className={(on ?? view.name === name) ? 'on' : ''} onClick={() => go(name)}>{label}</button>
  );

  /* REQ-052:和「我的待办」列表同一个函数(逾期 + 本周内;排除已归档、售前项目) */
  const myOpenCount = useMemo(() => myTasks(projects, me).length, [projects, me]);

  /* REQ-074:侧栏总览旁的数字 = 「等我处理」的条数(只算等自己的步骤,和总览那一块同一个函数) */
  const workflowCount = useMemo(
    () => projects.reduce((n, p) => n + (myStep(p, me) ? 1 : 0), 0),
    [projects, me],
  );

  /* collections badge — projects needing Finance eyes now (to invoice or overdue) */
  const financeAlertCount = useMemo(
    () => projects.reduce((n, p) => n + ((!p.archived || awaitingPayment(p)) && (p.commercialStatus === 'pending_invoice' || p.commercialStatus === 'overdue') ? 1 : 0), 0),
    [projects],
  );

  return (
    <AvatarSrcProvider map={avatarMap}>
    <div className="layout">
      <aside className="sidebar">
        <div className="side-logo">
          <div className="logo-mark"><span /></div>
          <div>
            <div className="logo-word">AUDAX</div>
            <div className="logo-sub">PROJECT PLATFORM</div>
          </div>
        </div>
        <nav className="side-nav">
          {navItem('overview', 'home', t('总览', 'Overview'), workflowCount)}
          {navItem('projects', 'grid', t('项目', 'Projects'))}
          {navItem('team', 'users', t('团队负载', 'Team Allocation'))}
          {navItem('mytasks', 'check', t('我的待办', 'My Tasks'), myOpenCount)}
          {navItem('dupdate', 'presentation', t('向上汇报', 'Director Update'))}
          {navItem('stats', 'trending', t('统计报表', 'Reports'))}
          {navItem('contacts', 'users', t('通讯录', 'Contacts'))}
          {navItem('registers', 'layers', t('项目档案', 'Registers'))}
          {canSeeModule(me, 'avcost') && <div className={`nav-group${avOpen || inAv ? ' open' : ''}${inAv ? ' here' : ''}`} data-testid="av-group">
            <button className="nav-group-head" onClick={toggleAv} aria-expanded={avOpen || inAv}>
              <Icon name="target" size={17} />
              <span className="grow" style={{ textAlign: 'left' }}>{t('AV 方案成本', 'AV Platform')}</span>
              <svg className="nav-group-caret" width="13" height="13" viewBox="0 0 14 14" fill="none"
                stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M5 3 L9.5 7 L5 11" /></svg>
            </button>
            {(avOpen || inAv) && (
              <div className="nav-sub" data-testid="av-subnav">
                {avSub('avhome', t('AV 工作台', 'Workbench'))}
                {avSub('avinquiry', t('立项询价', 'Inquiry'))}
                {avSub('ledingest', t('图纸校核', 'Drawing review'))}
                {avSub('avconfig', t('方案配置', 'Configuration'),
                  ['avconfig', 'ledstudio', 'prjstudio', 'elvstudio', 'pvstudio'].includes(view.name))}
                {canViewPrices(me) && avSub('avcostquote', t('成本与报价', 'Cost & quotation'),
                  ['avcostquote', 'avcost', 'avquote'].includes(view.name))}
                {canViewPrices(me) && avSub('avlibrary', t('资料库', 'Library'),
                  ['avlibrary', 'avcases', 'avprices'].includes(view.name))}
              </div>
            )}
          </div>}
          {(isFull(me) || me.role === 'finance') && navItem('finance', 'trending', t('收款看板', 'Collections'), financeAlertCount)}
          {isFull(me) && navItem('users', 'settings', t('用户与权限', 'Users & permissions'))}
          {/* REQ-090:知识库 / 新人培训 / 团队培训规划 / KPI 看板四项合成「PM 成长」一项,进去以后顶上一排页签(GrowthTabs) */}
          <button className={`side-item ${inGrowth(view.name) ? 'active' : ''}`} onClick={() => go('growth')} data-testid="nav-growth">
            <Icon name="book" size={17} />
            <span className="grow">{t('成长与培训', 'Growth & Training')}</span>
          </button>
          {isFull(me) && navItem('rules', 'settings', t('规则设置', 'Rules'))}
          {isFull(me) && navItem('templates', 'layers', t('模板管理', 'Templates'))}
        </nav>
        <div className="side-user">
          <Avatar name={user.name} size={34} />
          <div style={{ flex: 1, lineHeight: 1.2, minWidth: 0 }}>
            <div className="nm">{user.name}</div>
            <div className="rl">{user.position || roleTerm(user.role, lang)}</div>
          </div>
          <button title={t('我的使用记录', 'My usage')} onClick={() => setShowUsage(true)} style={{ color: 'var(--text2)', display: 'flex' }} data-testid="my-usage-btn">
            <Icon name="clock" size={15} />
          </button>
          <button title={t('修改密码', 'Change password')} onClick={() => setShowPw(true)} style={{ color: 'var(--text2)', display: 'flex' }}>
            <Icon name="lock" size={15} />
          </button>
          <button title={t('退出登录', 'Sign out')} onClick={logout} style={{ color: 'var(--text2)', display: 'flex' }}>
            <Icon name="logout" size={16} />
          </button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          {isProject ? (
            <>
              <button className="icon-btn" onClick={() => go('projects')} title={t('返回', 'Back')}><Icon name="back" /></button>
              <div>
                <div className="page-title">{project?.name || t('项目', 'Project')}</div>
                <div className="page-sub">{project?.client || ''}</div>
              </div>
            </>
          ) : (
            <div>
              <div className="page-title">{lang === 'zh' ? meta.title[0] : meta.title[1]}</div>
              <div className="page-sub">{lang === 'zh' ? meta.sub[0] : meta.sub[1]}</div>
            </div>
          )}
          <div style={{ flex: 1 }} />
          <div className="searchbox">
            <Icon name="search" size={16} />
            <input
              placeholder={t('搜索项目、客户、人员…', 'Search projects, people…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') go('projects'); }}
            />
          </div>
          <button
            className="icon-btn" title={t('切换语言', 'Switch language')}
            style={{ width: 'auto', padding: '0 12px', fontSize: 12.5, fontWeight: 700, color: 'var(--navy700)' }}
            onClick={() => setLang(lang === 'zh' ? 'en' : 'zh')}
          >
            {lang === 'zh' ? 'EN' : '中文'}
          </button>
          {/* REQ-041 双语并排开关 —— 管的是排期任务 / 清单信息项 / 模板卡片
              这些**内容**下面那行另一种语言的小字,不影响界面文案。
              中文模式默认开(对着中文图纸干活好核对),英文模式默认关
              (给客户看时下面挂一行中文不像话),点一下就改,记住选择。 */}
          <button
            className={`icon-btn${dual ? ' on' : ''}`}
            title={dual
              ? t('双语并排:开 —— 任务 / 信息项下面压一行英文。点一下收起来。',
                  'Bilingual: on — the other language sits under each task / item. Click to collapse it.')
              : t('双语并排:关 —— 只显示当前语言。点一下把另一种语言显示出来。',
                  'Bilingual: off — current language only. Click to show the other one too.')}
            aria-pressed={dual}
            style={{
              width: 'auto', padding: '0 10px', fontSize: 11, fontWeight: 700, letterSpacing: '.03em',
              color: dual ? 'var(--navy900)' : 'var(--text2)',
              borderColor: dual ? 'var(--navy700)' : undefined,
            }}
            onClick={() => setDual(!dual)}
          >
            {t('中/EN', 'ZH/EN')}
          </button>
          <button className="icon-btn bell-btn" aria-label="Notifications" onClick={(e) => { e.stopPropagation(); setNotifOpen(!notifOpen); }}>
            <Icon name="bell" />
            {(overdue.length > 0 || bellCount100(n100) > 0) && <span className="dot-badge" data-testid="bell-dot" />}
          </button>
          {canCreate(me) && (
            <button className="btn-navy" onClick={() => setShowNew(true)}>
              <Icon name="plus" size={16} /><span>{t('新建项目', 'New Project')}</span>
            </button>
          )}
        </header>

        {notifOpen && (
          <div className="notif-pop panel" style={{ position: 'absolute', top: 86, right: 32, width: 380, maxWidth: 'calc(100vw - 40px)', zIndex: 50, boxShadow: 'var(--shadow-lg)', overflow: 'hidden' }}>
            {/* REQ-100:有人交了管理案例题等我打分 / 等我填结果 —— 排在逾期项的上面;没有就不出这一段 */}
            {bellCount100(n100) > 0 && (
              <div data-testid="bell-training">
                <div className="panel-head" style={{ padding: '14px 18px' }}>
                  <span className="panel-title" style={{ fontSize: 14 }}>{t('培训 · 等我处理', 'Training · waiting on me')} <span className="tnum" style={{ color: '#8a5a08' }}>{bellCount100(n100)}</span></span>
                </div>
                <BellRows100 n={n100} onPick={() => setNotifOpen(false)} />
              </div>
            )}
            <div className="panel-head" style={{ padding: '14px 18px', borderTop: bellCount100(n100) > 0 ? '1px solid var(--row-line)' : undefined }}>
              <span className="panel-title" style={{ fontSize: 14 }}>{t('逾期提醒', 'Overdue')} <span className="tnum" style={{ color: 'var(--danger)' }}>{overdue.length}</span></span>
            </div>
            <div style={{ maxHeight: 340, overflow: 'auto' }}>
              {overdue.length === 0 ? (
                <div style={{ padding: 26, textAlign: 'center', color: 'var(--text2)', fontSize: 12.5 }}>✓ {t('暂无逾期项', 'All on schedule')}</div>
              ) : overdue.map((o, i) => (
                <div
                  key={i} className="row-hover"
                  style={{ padding: '12px 18px', borderTop: '1px solid var(--row-line)', cursor: 'pointer', display: 'flex', gap: 10 }}
                  onClick={() => { setNotifOpen(false); setView({ name: 'project', pid: o.p.id, tab: 'schedule', pkg: 0 }); }}
                >
                  <span className="badge" style={{ background: '#fbe9e7', color: '#b23a32', flexShrink: 0 }}>{t(`逾期 ${o.days} 天`, `${o.days}d late`)}</span>
                  <div style={{ minWidth: 0 }}>
                    <Ell style={{ fontSize: 13, fontWeight: 600 }}>{o.p.name}</Ell>
                    <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{o.row.task} · {t('应完成', 'due')} {fmtDate(o.due)}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <section className="content">
          <div className="content-inner">
            {growth && <GrowthTabs active={growth.ok ? growth.tab : null} />}
            {!allowed(view.name) || (view.name === 'users' && !isFull(me)) ? (
              <div className="panel" style={{ padding: 28 }} data-testid="no-access">
                <b>{t('没有权限', 'No access')}</b>
                <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 6 }}>
                  {view.name === 'users'
                    ? t('「用户与权限」只有 PD / BD 可以打开。', '"Users & permissions" is for PD / BD only.')
                    : view.name === 'profile'
                      ? t('成长档案只给培训名单里的人、带教人和 PD / BD。', 'Growth profiles are for people on the training list, their mentors and PD / BD.')
                      : view.name === 'teamtrain'
                        ? t('团队培训规划只有 PD / BD 可以打开。你被排进了哪一场,在「我的成长」的「团队培训」那一块看。', 'Team training is for PD / BD only. The sessions planned for you are in the Team training block of My growth.')
                      : view.name === 'training'
                        ? t('这一页(情境卡库、模块库、评估与补训)只有 PD / BD 可以打开。你自己的模块、补训在「我的成长」里;带的人在「我带的人」里。', 'This page (card library, module library, assessment & remedial) is for PD / BD only. Your own modules and remedial items are in My growth; your mentees are under My mentees.')
                      : growth
                        ? t('KPI 看板只有 PD / BD 可以打开。', 'The KPI board is for PD / BD only.')
                        : t('你的角色看不到这个模块（权限表由 PD / BD 设置）。', 'Your role can’t see this module (PD / BD set the permission table).')}
                </div>
              </div>
            ) : <>
            {view.name === 'overview' && <OverviewView />}
            {view.name === 'projects' && <ProjectsView search={search} />}
            {view.name === 'team' && <TeamView />}
            {view.name === 'mytasks' && <MyTasksView />}
            {view.name === 'dupdate' && <DirectorUpdateView />}
            {view.name === 'stats' && <StatsView />}
            {view.name === 'contacts' && <ContactsView />}
            {view.name === 'registers' && <RegistersView />}
            {view.name === 'avhome' && <AvHomeView />}
            {inFlow && (
              <AvFlow>
                {view.name === 'avconfig' && <AvConfigView />}
                {view.name === 'avcostquote' && <AvCostQuoteView />}
                {view.name === 'avinquiry' && <AvInquiryView />}
                {view.name === 'ledingest' && <LedIngestView />}
              </AvFlow>
            )}
            {view.name === 'avlibrary' && <AvLibraryView />}
            {view.name === 'ledstudio' && <LedStudioView />}
            {view.name === 'prjstudio' && <PrjStudioView />}
            {view.name === 'elvstudio' && <ElvStudioView />}
            {view.name === 'pvstudio' && <PvStudioView />}
            {view.name === 'avquote' && <AvQuoteView />}
            {view.name === 'avcases' && <AvCasesView />}
            {view.name === 'avcost' && <AvCostView />}
            {view.name === 'avprices' && <AvPricesView />}
            {view.name === 'finance' && <FinanceView />}
            {view.name === 'users' && <UsersView />}
            {growth?.tab === 'knowledge' && <KnowledgeView />}
            {growth?.tab === 'training' && <TrainingView />}
            {growth?.tab === 'teamtrain' && <TeamTrainView />}
            {growth?.tab === 'kpi' && <KpiView />}
            {growth?.tab === 'profile' && <ProfileView />}
            {view.name === 'rules' && <RulesView />}
            {view.name === 'templates' && <TemplatesView />}
            {view.name === 'project' && <ProjectDetail />}
            </>}
          </div>
        </section>
      </main>

      {showNew && <NewProjectModal onClose={() => setShowNew(false)} />}
      {showUsage && <MyUsageModal onClose={() => setShowUsage(false)} />}
      {(showPw || mustChange) && (
        <ChangePasswordModal
          forced={mustChange}
          onClose={() => setShowPw(false)}
          onDone={() => { setMustChange(false); setShowPw(false); }}
        />
      )}
      <Toast />
    </div>
    </AvatarSrcProvider>
  );
}

function ChangePasswordModal({ forced, onClose, onDone }: { forced: boolean; onClose: () => void; onDone: () => void }) {
  const { t } = useLang();
  const [cur, setCur] = useState('');
  const [nw, setNw] = useState('');
  const [nw2, setNw2] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (nw !== nw2) { setErr(t('两次输入的新密码不一致', 'New passwords do not match')); return; }
    if (nw.length < 6) { setErr(t('新密码至少 6 位', 'New password must be ≥6 chars')); return; }
    setBusy(true); setErr('');
    const res = await fetch('/api/auth/password', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: cur, newPassword: nw }),
    });
    setBusy(false);
    if (res.ok) onDone();
    else { const b = await res.json().catch(() => ({})); setErr(b.error || t('修改失败', 'Failed')); }
  }

  return (
    <div className="overlay" onClick={(e) => { if (!forced && e.target === e.currentTarget) onClose(); }}>
      <form className="modal" style={{ maxWidth: 400 }} onSubmit={submit}>
        <h2>{t('修改密码', 'Change password')}</h2>
        <div className="msub">
          {forced
            ? t('首次登录(或密码被重置),请先设置新密码。', 'First login (or your password was reset) — please set a new password.')
            : t('输入当前密码与新密码。', 'Enter your current and new password.')}
        </div>
        {err && <div className="login-err">{err}</div>}
        <div className="field"><label>{t('当前密码', 'Current password')}</label><input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoFocus required /></div>
        <div className="field"><label>{t('新密码(≥6位)', 'New password (≥6 chars)')}</label><input type="password" value={nw} onChange={(e) => setNw(e.target.value)} required /></div>
        <div className="field"><label>{t('确认新密码', 'Confirm new password')}</label><input type="password" value={nw2} onChange={(e) => setNw2(e.target.value)} required /></div>
        <div className="modal-actions">
          {!forced && <button type="button" className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>}
          <button className="btn-navy" disabled={busy}>{busy ? t('提交中…', 'Saving…') : t('确认修改', 'Change password')}</button>
        </div>
      </form>
    </div>
  );
}

/* transient bottom banner for conflict / info messages */
function Toast() {
  const { toast, setToast } = useStore();
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 6000);
    return () => clearTimeout(id);
  }, [toast, setToast]);
  if (!toast) return null;
  return (
    <div className="toast" onClick={() => setToast('')}>
      {toast}
    </div>
  );
}
