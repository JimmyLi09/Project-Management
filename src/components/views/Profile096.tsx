'use client';

/* ===== REQ-096 · 成长档案:一个人一页 =====
   「PM 成长」第一个页签:PD / BD 叫「成长档案」(顶上一排名字 = 培训名单里的所有人 + 「+ 添加」);其他人叫「我的成长」
   (带教人顶上是自己 + 自己带的人;名单里的其他人只有自己)。网址:?v=profile(默认的那个人)、?v=profile&s=<名字>。
   从上到下:PD / BD 要处理的(只有 PD / BD 看到)→ 基本信息 → 晋级路线 → 能力矩阵 → 入职定级 → 关卡 → KPI → 个人计划 → 评估记录 → 团队培训。
   这一页不加新功能:关卡 / 个人计划 / 管理行为评分与补训 / 入职定级都是原来的组件(test id 没变),数据还是 /api/train;
   基本信息、晋级路线、能力矩阵那一行、KPI、团队培训来自只读接口 /api/growth-profile(谁能看谁、KPI 给不给都由接口判)。
   空着的块写一句话,不留白。 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore, type View } from '../store';
import { RereadBlock } from './Kb097';
import { useLang } from '@/lib/i18n';
import { bizColor, bizLabel, lvName } from '@/lib/train';
import { BAND_TEXT } from '@/lib/kpi';
import { REVIEW_RESULTS } from '@/lib/quality';
import { PROFILE_BLOCKS, needsMentor, pdTodos, type ProfileData, type TeamRow } from '@/lib/profile096';
import LegacyTraining from './TrainingLegacy';
import KpiLimited from './Kpi070';
import MyTraining from './training/Mine';
import { PersonStages } from './training/Person096';
import { PlanBlock, PlanNotice } from './training/Plan092';
import { ImproveRows, SugList } from './Kpi098';
import { MyReviews, StepChips } from './training/Place093';
import { CaseBox100, mainAction, type Open100 } from './training/Case100';
import { RESULT_HASH, SCORE_HASH } from '@/lib/notice100';
import { set100 } from '../Notice100';
import { MyFix, PersonFix } from './training/Fix095';
import { AddPersonModal } from './training/Positions085';
import { EngRow } from './training/EngMatrix106';
import { PickedPanel108 } from './training/Picks108';
import type { EngAssess } from '@/lib/picks108';
import { pmStepState, type PmHist } from '@/lib/path107';
import { LvBadge, fmtDay, trainAct, type Bundle } from './training/shared';

const GREEN = '#0f6a48', RED = '#98342b', AMBER = '#a8690b', GREY = '#8A8478';
const BAND_COLOR: Record<string, string> = { below: 'var(--danger)', in: 'var(--success)', inNext: '#2c5aa0', above: '#2c5aa0', none: 'var(--text2)' };
const one: React.CSSProperties = { padding: '14px 18px', fontSize: 13, color: 'var(--text2)' };

/* 每一块的小标题 + 锚点(顶上「跳到」和别处带 #块 的链接用) */
/* REQ-108 · 工程师版的「评估记录」:哪天、哪一项、结果、谁评的、评语。手机宽度下表格在自己这一块里横向滚动,页面不撑宽 */
function EngAssessList({ list }: { list: EngAssess[] }) {
  const { lang, t } = useLang();
  const [all, setAll] = useState(false);
  const SRC: Record<EngAssess['src'], [string, string, string, string]> = {
    place: ['定级', 'Placement', '#e8eef7', '#1f3a66'], eng: ['工程师关卡', 'Engineer stage', '#e6f2ec', '#0f6a48'],
    level: ['级别变化', 'Level change', '#fbf0dc', '#8a5a00'], pm: ['PM 内容', 'PM content', '#f0eaf8', '#7A4FB5'],
  };
  const TONE: Record<EngAssess['tone'], string> = { ok: '#0f6a48', bad: '#98342b', info: 'var(--text)' };
  const cell: React.CSSProperties = { padding: '8px 12px', fontSize: 12.5, borderTop: '1px solid var(--row-line)', verticalAlign: 'top' };
  const head: React.CSSProperties = { textAlign: 'left', padding: '8px 12px', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', whiteSpace: 'nowrap' };
  const shown = all ? list : list.slice(0, 12);
  return (
    <div className="panel clip" data-testid="pf-eng-assess" data-n={list.length}>
      {list.length === 0
        ? <div style={{ padding: '14px 18px', fontSize: 13, color: 'var(--text2)' }} data-testid="pf-eng-assess-none">{t('还没有评估记录。工程师关卡的签核、测验、级别变化和 PD 勾选的 PM 内容的评估会记在这里。', 'No assessments yet. Engineer stage sign-offs, quizzes, level changes and assessments of the PM content ticked by PD are listed here.')}</div>
        : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 520 }}>
              <thead><tr><th style={head}>{t('哪天', 'Date')}</th><th style={head}>{t('哪一项', 'Item')}</th><th style={head}>{t('结果', 'Result')}</th><th style={head}>{t('谁', 'By')}</th></tr></thead>
              <tbody>
                {shown.map((x, i) => (
                  <tr key={i} data-testid="pf-eng-assess-row" data-src={x.src} data-tone={x.tone} data-off={x.off ? '1' : '0'}>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }}>{new Date(x.at).toLocaleDateString()}</td>
                    <td style={cell}>
                      <span className="badge" style={{ background: SRC[x.src][2], color: SRC[x.src][3], marginRight: 6 }}>{lang === 'zh' ? SRC[x.src][0] : SRC[x.src][1]}</span>
                      {lang === 'zh' ? x.zh : x.en || x.zh}
                      {x.off && <span className="badge" style={{ background: '#f1efea', color: '#5b564c', marginLeft: 6 }} data-testid="pf-eng-assess-off">{t('已取消勾选', 'No longer ticked')}</span>}
                      {x.note && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>{x.note}</div>}
                    </td>
                    <td style={{ ...cell, color: TONE[x.tone], fontWeight: 600 }}>{lang === 'zh' ? x.resZh : x.resEn || x.resZh}</td>
                    <td style={{ ...cell, whiteSpace: 'nowrap' }}>{x.by || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {list.length > 12 && <div style={{ padding: '8px 18px', borderTop: '1px solid var(--row-line)' }}><button type="button" className="btn-line sm" data-testid="pf-eng-assess-more" onClick={() => setAll(!all)}>{all ? t('只看最近 12 条', 'Show the latest 12') : t(`看全部 ${list.length} 条`, `Show all ${list.length}`)}</button></div>}
    </div>
  );
}

function Block({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section id={`pf-${id}`} data-testid={`pf-block-${id}`} style={{ display: 'flex', flexDirection: 'column', gap: 10, scrollMarginTop: 12 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', padding: '6px 2px 0' }}>
        <h3 style={{ margin: 0, fontSize: 14.5, fontWeight: 700, color: 'var(--navy900)' }}>{title}</h3>
        {hint && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{hint}</span>}
      </div>
      {children}
    </section>
  );
}

/* REQ-107 ·「PM 路径上的历史记录」:默认收起;展开 = 每一关每一步当时的状态、最后一条记录(只读) */
function PmHistBlock({ h }: { h: PmHist }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const total = h.n.marks + h.n.assess + h.n.passes + h.n.tracks + (h.place ? 1 : 0);
  return (
    <div className="panel clip" data-testid="pf-pmhist" data-open={open ? '1' : '0'} data-n={total}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start', padding: '12px 16px' }}>
        <button type="button" className="btn-line sm" onClick={() => setOpen(!open)} data-testid="pf-pmhist-toggle">{open ? '▾' : '▸'} {open ? t('收起', 'Hide') : t('展开', 'Show')}</button>
        <span style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="pf-pmhist-sum">
          {t(`学习步骤 ${h.n.marks} 条 · 评估 ${h.n.assess} 条 · 过关 ${h.n.passes} 条 · 业务路径 ${h.n.tracks} 条${h.place ? ' · 入职定级 1 条' : ''}`,
            `${h.n.marks} step record(s) · ${h.n.assess} assessment(s) · ${h.n.passes} stage pass(es) · ${h.n.tracks} service track(s)${h.place ? ' · 1 placement' : ''}`)}
        </span>
      </div>
      {open && (
        <div data-testid="pf-pmhist-body">
          {h.place && (
            <div style={{ padding: '8px 16px', fontSize: 12.5, borderTop: '1px solid var(--row-line)' }} data-testid="pf-pmhist-place">
              <b>{t('PM 的入职定级', 'PM placement')}</b> · {h.place.by} · {fmtDay(h.place.at)} · {h.place.bizs.map((k) => bizLabel(k, lang)).join('、') || '—'}{h.place.comment ? ` · ${h.place.comment}` : ''}
            </div>
          )}
          {h.stages.map((s) => (
            <div key={s.key} style={{ borderTop: '1px solid var(--row-line)' }} data-testid="pf-pmhist-stage" data-key={s.key} data-status={s.status}>
              <div style={{ padding: '8px 16px', background: '#faf9f6', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', fontSize: 12.5 }}>
                <b style={{ color: 'var(--navy900)' }}>{t(`关 ${s.no}`, `Stage ${s.no}`)} · {L(s.zh, s.en)}</b>
                <span style={{ color: 'var(--text2)' }}>{pmStepState(s.status, lang)}{s.at ? ` · ${fmtDay(s.at)}` : ''}</span>
              </div>
              {s.steps.map((st, i) => (
                <div key={i} style={{ padding: '6px 16px 6px 28px', fontSize: 12.5, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline', overflowWrap: 'anywhere' }} data-testid="pf-pmhist-step" data-state={st.state}>
                  <span style={{ flex: '1 1 200px', minWidth: 0 }}>{L(st.zh, st.en)}</span>
                  <span style={{ color: 'var(--text2)' }}>{pmStepState(st.state, lang)}{st.last ? ` · ${st.last.by} · ${fmtDay(st.last.at)}${st.last.score != null ? ` · ${st.last.score}` : ''}${st.last.comment ? ` · ${st.last.comment}` : ''}` : ''}{st.n > 1 ? t(`(共 ${st.n} 条)`, ` (${st.n} records)`) : ''}</span>
                </div>
              ))}
            </div>
          ))}
          {h.mods.length > 0 && (
            <div style={{ padding: '8px 16px', fontSize: 12.5, borderTop: '1px solid var(--row-line)' }} data-testid="pf-pmhist-mods">
              <b>{t('管理模块', 'Management modules')}</b>: {h.mods.map((m) => `${m.id} ${L(m.zh, m.en)}(${pmStepState(m.state, lang)})`).join(' · ')}
            </div>
          )}
          {h.exit && (
            <div style={{ padding: '8px 16px', fontSize: 12.5, borderTop: '1px solid var(--row-line)' }} data-testid="pf-pmhist-exit">
              <b>{t('出关考核', 'Exit assessment')}</b>: {t('综合笔试', 'Written exam')} {pmStepState(h.exit.exam, lang)} · {t('综合案例演练', 'Case exercise')} {pmStepState(h.exit.caseItem, lang)} · {t('首个项目复盘', 'First-project review')} {pmStepState(h.exit.retro, lang)}
            </div>
          )}
          {!h.place && h.stages.length === 0 && h.mods.length === 0 && !h.exit && <div style={{ padding: '10px 16px', fontSize: 12.5, color: 'var(--text2)' }}>{t('记录都在库里,但没有可以按关列出来的内容。', 'The records are kept, but there is nothing to list per stage.')}</div>}
        </div>
      )}
    </div>
  );
}

const monthText = (m: string, week: number, lang: 'zh' | 'en') => (lang === 'zh' ? `${m.slice(0, 4)} 年 ${Number(m.slice(5, 7))} 月${week ? ` 第 ${week} 周` : ''}` : `${m}${week ? ` · week ${week}` : ''}`);

export default function ProfileView() {
  const { lang, t } = useLang();
  const { view, setView, setTrainBiz, setToast, kpiScope } = useStore();
  const [b, setB] = useState<Bundle | null>(null);
  const [p, setP] = useState<ProfileData | null>(null);
  const [err, setErr] = useState('');
  const [denied, setDenied] = useState('');
  const [rev, setRev] = useState(0);
  const [addOpen, setAddOpen] = useState(false);
  const [detail, setDetail] = useState(false);   // KPI:看每一分怎么来的

  /* 网址里的人和块:s = 名字,或者 名字#块(别处跳过来直接到那一块)。旧网址 ?v=training / ?v=kpi 落到这里时没有名字 = 默认的那个人 */
  const raw = view.name === 'profile' ? view.sub || '' : '';
  const names = b?.profile?.names || [];
  const [who, block] = useMemo(() => {
    if (!raw || names.includes(raw)) return [raw, ''];
    const i = raw.lastIndexOf('#');
    return i >= 0 ? [raw.slice(0, i), raw.slice(i + 1)] : [raw, ''];   // 「#块」不带名字 = 自己的档案里的那一块
  }, [raw, names]);

  const onData = useCallback((x: Bundle) => { setTrainBiz(x?.config?.bizx); set100(x?.notice100); setB(x); setRev((n) => n + 1); }, [setTrainBiz]);
  useEffect(() => {
    let off = false;
    (async () => {
      const r = await fetch('/api/train');
      if (off) return;
      if (!r.ok) { setErr((await r.json().catch(() => ({}))).error || t('加载失败', 'Could not load')); return; }
      const x = (await r.json()) as Bundle;
      setTrainBiz(x?.config?.bizx); set100(x?.notice100); setB(x);
    })();
    return () => { off = true; };
  }, [t, setTrainBiz]);
  useEffect(() => {
    let off = false;
    (async () => {
      const r = await fetch(`/api/growth-profile${who ? `?user=${encodeURIComponent(who)}` : ''}`);
      if (off) return;
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setP(null); setDenied((j as { error?: string }).error || t('打不开这个人的成长档案', 'Cannot open this growth profile')); return; }
      setDenied(''); setP(j as ProfileData); setDetail(false);
    })();
    return () => { off = true; };
  }, [who, rev, t]);
  /* 带 #块 进来:数据到了以后滚到那一块 */
  useEffect(() => {
    if (!block || !p || !b) return;
    /* REQ-108:工程师关 E0 里的管理案例题在「关卡」那一块里打分 —— 从提醒点过来(#score)就滚到关卡 */
    const el = document.getElementById(`pf-${block}`) || (block === SCORE_HASH && p.ladder.side === 'eng' ? document.getElementById('pf-stages') : null);
    if (el) el.scrollIntoView({ block: 'start' });
  }, [block, p?.user, !!b]);   // eslint-disable-line react-hooks/exhaustive-deps

  /* REQ-098:建议补训点完以后(接口是 KPI 那边的):培训数据(个人计划、模块)和档案都重新拿一遍 */
  const reload098 = useCallback(async () => {
    const r = await fetch('/api/train').catch(() => null);
    if (r && r.ok) onData((await r.json()) as Bundle); else setRev((n) => n + 1);
  }, [onData]);
  const run = useCallback(async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data);
    return true;
  }, [onData, setToast]);

  /* REQ-100:本人打开了自己的成长档案 →「管理案例题已打分」那一行记成看过了(我的待办里就不再出现) */
  const unseen = p?.self && b ? (b.notice100?.scored || []).length : 0;
  useEffect(() => { if (unseen > 0) void run({ op: 'caseSeen' }); }, [unseen, run]);

  if (err) return <div className="panel" style={{ padding: 30, color: 'var(--danger)' }}>{err}</div>;
  if (!b || (!p && !denied)) return <div className="panel" style={{ padding: 34, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('加载中…', 'Loading…')}</div>;

  const admin = b.me.admin;
  const open = (n: string) => setView({ name: 'profile', sub: n });
  const go = (v: { name: string; sub?: string }) => setView(v as View);

  /* 顶上一排名字:PD / BD = 名单里所有人 + 「+ 添加」;带教人 = 自己 + 带的人;只有自己一个人时不画这一排 */
  const people = (admin || names.length > 1) && (
    <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-testid="pf-people">
      {names.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('培训名单里还没有人。', 'Nobody is on the training list yet.')}</span>}
      {names.map((n) => (
        <button key={n} type="button" className={`chip ${p?.user === n ? 'active' : ''}`} data-testid="pf-person" data-user={n} onClick={() => open(n)}>
          {n}{n === b.me.name ? <span style={{ fontSize: 11, opacity: 0.8 }}>· {t('我', 'me')}</span> : null}
        </button>
      ))}
      {admin && <button type="button" className="chip" data-testid="pf-add" style={{ borderStyle: 'dashed' }} onClick={() => setAddOpen(true)}>＋ {t('添加', 'Add')}</button>}
    </div>
  );
  const addModal = addOpen && <AddPersonModal b={b} onClose={() => setAddOpen(false)} onData={onData} />;

  /* 要处理的(只有 PD / BD;没有的不显示) */
  const todos = admin ? (() => {
    const m = b.matrix || [];
    const steps = [['main', b.config.main] as const, ...Object.entries(b.config.biz)].flatMap(([, stages]) => stages.flatMap((s) => [...s.steps, ...s.gate]));
    const quarter = b.fix?.quarter || '';
    return pdTodos({
      placing: (b.place?.rows || []).filter((x) => x.kind === 'entry' && x.status === 'open').map((x) => x.user),
      quizEmpty: (b.warn?.noquiz || []).length, quizAll: steps.filter((st) => st.kind === 'quiz').length,
      noLevel: m.filter((r) => r.promoState === 'unset').map((r) => r.name),
      noMentor: m.filter((r) => needsMentor(r, b.positions)).map((r) => r.name),
      drafts: Object.entries(b.plans || {}).filter(([, v]) => v.cur?.status === 'draft').map(([n]) => n),
      teamOpen: p?.teamOpen || 0,
      behavDue: (b.fix?.behav.due || []).map((x) => x.user),
      quarter: quarter.replace('-', ' '),
      notice: b.notice100,   // REQ-100
      /* REQ-108:工程师相关的 —— 等定级的工程师、工程师题库是空的(哪几份)、学习期到了还没转正的工程师 */
      engPlacing: (b.eng?.queue || []).filter((q) => q.kind === 'place').map((q) => q.user),
      engBanks: (b.eng?.banks || []).filter((x) => !x.off && x.n === 0).map((x) => ({ zh: x.zh, en: x.en })),
      engBankAll: (b.eng?.banks || []).filter((x) => !x.off).length,
      engLate: (b.probation || []).filter((x) => x.line === 'eng').map((x) => x.user),
    });
  })() : [];
  const todoRow = todos.length > 0 && (
    <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', background: '#fbf6ea', borderColor: '#ecdcb6' }} data-testid="pf-todo">
      <b style={{ fontSize: 12.5, color: AMBER }}>{t('PD / BD 要处理的', 'For PD / BD to handle')}</b>
      {todos.map((x) => (
        <button key={x.key} type="button" className="btn-line sm" data-testid="pf-todo-item" data-key={x.key} style={{ whiteSpace: 'normal', textAlign: 'left', height: 'auto', minHeight: 28, padding: '4px 10px' }}
          onClick={() => go(x.go)}>{lang === 'zh' ? x.zh : x.en} →</button>
      ))}
    </div>
  );

  if (!p) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {people}
        {todoRow}
        <div className="panel" style={{ padding: 28 }} data-testid="pf-denied">
          <b>{names.length === 0 && admin ? t('还没有人', 'Nobody yet') : t('打不开', 'Not available')}</b>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 6 }}>{denied}</div>
        </div>
        {addModal}
      </div>
    );
  }

  const self = p.self;
  const user = p.user;
  const person = self ? b.mine || b.profile.more.find((x) => x.user === user) || null : b.people.find((x) => x.user === user) || b.profile.more.find((x) => x.user === user) || null;
  const L = p.ladder;
  const entry = (self ? b.place?.mine : b.place?.rows)?.find((x) => x.kind === 'entry' && x.user === user) || null;
  const reviews = self ? [] : (b.place?.rows || []).filter((x) => x.kind === 'review' && x.user === user);
  const myReviews = self ? (b.place?.mine || []).filter((x) => x.kind === 'review') : [];
  /* REQ-100:从提醒点过来(网址 ?v=profile&s=<名字>#score / #result)→ 第一条对得上的那一份直接打开面板 */
  const want: Open100 = block === SCORE_HASH ? 'score' : block === RESULT_HASH ? 'result' : '';
  const autoPv = want && !self ? [...(entry ? [entry] : []), ...reviews].find((x) => mainAction(x) === want && (want === 'score' || x.kind === 'review')) : undefined;
  const autoFor = (pv: { kind: string; review: number | null }): Open100 => (autoPv && autoPv.kind === pv.kind && autoPv.review === pv.review ? want : '');
  /* 「入职定级」这一块只给做过或正在做定级(或管理测评)的人,文档 2.3 第 5 项;KPI 这一块看不到就整块没有(2.4) */
  const hasPlace = !!entry || reviews.length > 0 || myReviews.length > 0;
  /* 没做过入职定级、只做过管理测评的在职的人:这一块叫「管理测评」 */
  const placeTitle: [string, string] = entry ? ['入职定级', 'Placement'] : ['管理测评', 'Management review'];
  /* REQ-108 · 工程师版的档案:多一块「PD 勾选的 PM 内容」(没勾任何一项就没有);「团队培训」这一块和「管理行为」那一段,
     勾选表里对应的项开了才显示(关着的时候,以前留下的记录还在 —— 有记录就照样显示,一条不藏) */
  const engSide = L.side === 'eng';
  const picked = engSide && person?.line === 'eng' ? person.picks?.rows || [] : [];
  const showTeam = !engSide || !!p.engPicks?.team || p.team.todo.length > 0 || p.team.done.length > 0;
  /* 管理行为:关着的时候这一段不显示(已打的分在「评估记录」的表里,标「已取消勾选」);补训是另一回事 —— 有补训就照样显示 */
  const fixSeen = self ? !!b.fix && b.fix.mine.length > 0 : !!b.fix && (b.fix.people[user] || []).length > 0;
  const showBehav = !engSide || !!p.engPicks?.behav || fixSeen;
  const blocks = PROFILE_BLOCKS.filter((x) => (x.id !== 'kpi' || p.kpi) && (x.id !== 'place' || hasPlace) && (x.id !== 'team' || showTeam))
    .flatMap((x) => (x.id === 'stages' && picked.length ? [x, { id: 'picked', zh: 'PD 勾选的 PM 内容', en: 'PM content ticked by PD' }] : [x]))
    .map((x) => (x.id === 'place' ? { ...x, zh: placeTitle[0], en: placeTitle[1] } : x))
    /* REQ-097:「提醒」块(要重读的知识库文档)—— 有才显示 */
    .concat(p.reread.length ? [{ id: 'remind', zh: '提醒', en: 'Reminders' }] : [])
    /* REQ-107:换到工程师线以前在 PM 路径上留下的记录 —— 有才显示,默认收起,只读 */
    .concat(p.pmHistory ? [{ id: 'pmhist', zh: 'PM 路径上的历史记录', en: 'History on the PM path' }] : []);
  const modName = (id: string) => { const m = b.config.mods?.find((x) => x.id === id); return m ? `${id} ${lang === 'zh' ? m.zh : m.en || m.zh}` : id; };
  const k = p.kpi;
  /* REQ-098:没有计划、但有改进项或「待补训」的模块时,也画计划那一块(改进项显示在它顶上) */
  const hasMyPlan = !!(b.myPlan?.cur || (b.myPlan?.past || []).length > 0 || (b.mine && !admin) || (b.k98?.mine.improve.length || 0) > 0 || (b.k98?.mine.wait.length || 0) > 0);
  const hasMyFix = !!b.fix && (b.fix.behav.mine.length > 0 || b.fix.mine.length > 0);
  const lvCount = [4, 3, 2, 1].map((v) => [v, p.levels.filter((x) => x.level === v).length] as const).filter(([, n]) => n > 0);
  const teamLine = (r: TeamRow) => (
    <div key={r.id} data-testid="pf-team-row" data-id={r.id} data-status={r.status} data-attended={r.attended ? '1' : '0'} style={{ display: 'flex', gap: 10, padding: '8px 18px', borderTop: '1px solid var(--row-line)', fontSize: 13, alignItems: 'baseline', flexWrap: 'wrap' }}>
      <span style={{ fontSize: 12, color: 'var(--text2)', minWidth: 112 }}>{monthText(r.when.month, r.when.week, lang)}</span>
      <span style={{ flex: 1, minWidth: 160 }}>{r.content}
        {/* REQ-099:这一场挂的模块、教材 */}
        {((r.mods || []).length > 0 || (r.docs || []).length > 0) && (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', marginLeft: 8, alignItems: 'center' }} data-testid="pf-team-tags">
            {(r.mods || []).map((m) => <span key={m.ref} className="badge" data-testid="pf-team-mod" data-ref={m.ref} style={{ background: '#e8eff9', color: '#2F6FB0' }}>{m.code} {lang === 'zh' ? m.zh : m.en || m.zh}</span>)}
            {(r.docs || []).map((x) => <button type="button" key={x.id} data-testid="pf-team-doc" data-doc={x.id} style={{ fontSize: 11.5, color: 'var(--info)', textDecoration: 'underline', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }} onClick={() => go({ name: 'knowledge', sub: `doc:${x.id}` })}>📄 {x.title}</button>)}
          </span>
        )}
      </span>
      {r.status === 'todo'
        ? <span className="badge" style={{ background: '#fbf0dc', color: AMBER }}>{t('还没办', 'Not held yet')}</span>
        : r.attended
          ? <span className="badge" style={{ background: '#e6f2ec', color: GREEN }}>✓ {t('参加了', 'Attended')}</span>
          : <span className="badge" style={{ background: '#fdecea', color: RED }}>{t('没参加', 'Did not attend')}</span>}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }} data-testid="profile" data-user={user} data-self={self ? '1' : '0'}>
      {people}
      {todoRow}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 12 }} data-testid="pf-jump">
        <span style={{ color: 'var(--text2)' }}>{t('跳到:', 'Jump to: ')}</span>
        {blocks.map((x) => (
          <button key={x.id} type="button" className="btn-line sm" data-testid="pf-jump-item" data-block={x.id} style={{ padding: '2px 9px' }}
            onClick={() => document.getElementById(`pf-${x.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>{lang === 'zh' ? x.zh : x.en}</button>
        ))}
      </div>

      {/* ── 基本信息 ── */}
      <Block id="basic" title={t('基本信息', 'Basics')}>
        <div className="panel" style={{ padding: '14px 18px', display: 'flex', gap: '10px 28px', flexWrap: 'wrap', alignItems: 'center' }} data-testid="pf-basic">
          <div style={{ fontSize: 17, fontWeight: 700, color: 'var(--navy900)' }} data-testid="pf-name">{p.basic.name}{self && <span className="badge" style={{ marginLeft: 8, background: '#e6eef8', color: '#2F6FB0', fontSize: 11 }}>{t('我', 'me')}</span>}</div>
          <div style={{ fontSize: 13 }} data-testid="pf-level-name" data-level={p.basic.pmLevel}>
            <span style={{ color: 'var(--text2)' }}>{t('职位级别 ', 'Position level ')}</span>
            {p.basic.levelName ? <b>{p.basic.levelName}</b> : <b style={{ color: RED }}>{t('还没选', 'not chosen')}</b>}
            {p.basic.position && p.basic.position !== p.basic.levelName ? <span style={{ color: 'var(--text2)' }}> · {p.basic.position}</span> : null}
          </div>
          <div style={{ fontSize: 13 }} data-testid="pf-mentor">
            <span style={{ color: 'var(--text2)' }}>{t('带教人 ', 'Mentor ')}</span>{p.basic.mentor ? <b>{p.basic.mentor}</b> : <span style={{ color: 'var(--text2)' }}>{t('没有', 'none')}</span>}
          </div>
          <div style={{ fontSize: 13 }} data-testid="pf-period">
            <span style={{ color: 'var(--text2)' }}>{t('学习期 ', 'Learning period ')}</span>
            {p.basic.novice
              ? p.basic.novice.status === 'novice'
                ? <b>{t(`第 ${p.basic.novice.week} 周 / 共 ${p.basic.novice.weeks} 周${p.basic.novice.byPlan ? '(按个人计划)' : ''}`, `week ${p.basic.novice.week} of ${p.basic.novice.weeks}${p.basic.novice.byPlan ? ' (personal plan)' : ''}`)}</b>
                : <b>{p.basic.novice.status === 'confirmed' ? t('已转正', 'Confirmed') : t('试用已结束', 'Probation ended')}</b>
              : <span style={{ color: 'var(--text2)' }}>{t('不在新人期', 'not in the induction')}</span>}
            {p.basic.novice ? <span style={{ color: 'var(--text2)' }}> · {t('入职 ', 'joined ')}{fmtDay(p.basic.novice.start)}</span> : null}
          </div>
        </div>
      </Block>

      {/* ── 晋级路线 ── */}
      <Block id="ladder" title={t('晋级路线', 'Career ladder')} hint={t('系统只列条件满足没有,不自动晋级;级别由 PD / BD 设', 'The system only shows whether each condition is met; levels are set by PD / BD')}>
        <div className="panel" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12 }} data-testid="pf-ladder" data-state={L.state} data-side={L.side}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {/* REQ-105:每个人只看到自己那条线 */}
            <span className="badge" data-testid="pf-line" data-side={L.side} style={{ background: L.side === 'eng' ? '#e6f2ec' : '#e7effa', color: L.side === 'eng' ? '#0f6a48' : '#2c5aa0', fontSize: 11, marginRight: 4 }}>{L.side === 'eng' ? t('工程师线', 'Engineer line') : t('PM 线', 'PM line')}</span>
            {L.steps.filter((s) => s.line).map((s, i) => (
              <React.Fragment key={s.key}>
                {i > 0 && <span style={{ color: GREY }}>→</span>}
                <span data-testid="pf-step" data-key={s.key} data-cur={s.cur ? '1' : '0'} style={{ padding: '5px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: s.cur ? 700 : 500,
                  border: `1px solid ${s.cur ? 'var(--navy900)' : 'var(--border)'}`, background: s.cur ? 'var(--navy900)' : 'var(--card)', color: s.cur ? '#fff' : 'var(--text2)' }}>{s.name}{s.cur ? ` · ${t('现在', 'now')}` : ''}</span>
              </React.Fragment>
            ))}
            {L.steps.filter((s) => !s.line && s.cur).map((s) => (
              <span key={s.key} data-testid="pf-step" data-key={s.key} data-cur="1" style={{ padding: '5px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, marginLeft: 8, background: 'var(--navy900)', color: '#fff' }}>{s.name} · {t('现在', 'now')}</span>
            ))}
          </div>
          {L.state === 'nolevel' && (
            <div style={{ fontSize: 13, color: RED }} data-testid="pf-nolevel">
              {t('先选职位级别', 'Choose a position level first')}
              <span style={{ color: 'var(--text2)' }}> —— {admin ? t('选了以后这里才有定位和晋级条件。', 'the role description and promotion conditions appear once it is set.') : t('请 PD / BD 在能力矩阵里选;选了以后这里才有定位和晋级条件。', 'ask PD / BD to set it in the competency matrix; the role description and promotion conditions appear after that.')}</span>
              {admin && <button type="button" className="btn-line sm" data-testid="pf-nolevel-go" style={{ marginLeft: 8 }} onClick={() => go({ name: 'training', sub: `matrix:${user}` })}>{t('去能力矩阵选 →', 'Set it in the matrix →')}</button>}
            </div>
          )}
          {L.state !== 'nolevel' && (L.roleZh || L.decideZh) && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, fontSize: 12.5 }} data-testid="pf-role">
              {L.roleZh && <div><div style={{ color: 'var(--text2)', marginBottom: 2 }}>{t('定位', 'Role')}</div><div style={{ whiteSpace: 'pre-wrap' }}>{lang === 'zh' ? L.roleZh : L.roleEn || L.roleZh}</div></div>}
              {L.decideZh && <div><div style={{ color: 'var(--text2)', marginBottom: 2 }}>{t('能自己决定什么', 'What they can decide alone')}</div><div style={{ whiteSpace: 'pre-wrap' }}>{lang === 'zh' ? L.decideZh : L.decideEn || L.decideZh}</div></div>}
            </div>
          )}
          {L.side === 'eng' && <div style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="pf-eng-note">{t('工程师线不进 PM 的 KPI:这一页没有 KPI 这一块;晋级条件里也没有 KPI 分数。', 'The engineer line is not part of the PM KPI: this page has no KPI section and the promotion conditions include no KPI score.')}</div>}
          {L.state === 'top' && <div style={{ fontSize: 13, color: 'var(--text2)' }} data-testid="pf-top">{t('已经是晋级路线上的最高一级。', 'Already at the top of the ladder.')}</div>}
          {L.state === 'off' && <div style={{ fontSize: 13, color: 'var(--text2)' }} data-testid="pf-off">{t('这个职位不在晋级路线上,没有晋级条件。', 'This position is not on the career ladder, so there are no promotion conditions.')}</div>}
          {L.state === 'empty' && <div style={{ fontSize: 13, color: AMBER }} data-testid="pf-empty-promo">{t(`晋到「${L.nextName}」的条件还没填(PD / BD 在「路径与评分表 · 晋级路线」里填)。`, `The conditions for moving up to “${L.nextName}” are not filled in yet (PD / BD do that under Paths & rubrics · Ladder).`)}</div>}
          {L.state === 'ok' && (
            <div data-testid="pf-promo-list">
              <div style={{ fontSize: 12.5, color: 'var(--text2)', marginBottom: 4 }}>{t(`晋到「${L.nextName}」的条件:满足 ${L.items.filter((x) => x.met).length} / ${L.items.length} 条`, `Conditions for “${L.nextName}”: ${L.items.filter((x) => x.met).length} of ${L.items.length} met`)}</div>
              {L.items.map((x) => (
                <div key={x.id} data-testid="pf-promo" data-id={x.id} data-met={x.met === null ? 'na' : x.met ? '1' : '0'} style={{ display: 'flex', gap: 8, padding: '6px 0', borderTop: '1px solid var(--row-line)', fontSize: 13, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <b style={{ width: 18, color: x.met === null ? GREY : x.met ? GREEN : RED }}>{x.met === null ? '—' : x.met ? '✓' : '✗'}</b>
                  <span style={{ flex: 1, minWidth: 180 }}>{lang === 'zh' ? x.zh : x.en}</span>
                  <span style={{ fontSize: 12, color: 'var(--text2)' }} data-testid="pf-promo-now">{lang === 'zh' ? x.nowZh : x.nowEn}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Block>

      {/* ── 能力矩阵(这个人的那一行)。REQ-106:工程师线的人看工程师能力矩阵(技术方向),下面一行「备查」是原来在 PM 矩阵里的级别 ── */}
      {L.side === 'eng' && (
        <Block id="matrix" title={t('能力矩阵', 'Competency')} hint={t('技术方向和级别;每个方向 6 个动作', 'Technical directions and levels; 6 actions per direction')}>
          <EngRow user={user} onChange={() => setRev((n) => n + 1)} onMatrix={() => go({ name: 'training', sub: 'matrix:eng' })} />
        </Block>
      )}
      {L.side !== 'eng' && <Block id="matrix" title={t('能力矩阵', 'Competency')} hint={t('点一个业务 = 打开知识库里的这个业务', 'Click a service to open it in the knowledge base')}>
        <div className="panel" style={{ padding: '12px 16px', display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="pf-matrix">
          {p.levels.map((x) => (
            <button key={x.biz} type="button" disabled={!x.kb} data-testid="pf-level" data-biz={x.biz} data-lv={x.level}
              title={x.kb ? t('打开知识库里的这个业务', 'Open this service in the knowledge base') : undefined}
              onClick={() => go({ name: 'knowledge', sub: `biz:${x.biz}` })}
              style={{ display: 'inline-flex', gap: 6, alignItems: 'center', padding: '5px 10px', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12.5, background: 'var(--card)', cursor: x.kb ? 'pointer' : 'default', color: 'var(--text)' }}>
              <span className="bdot" style={{ background: bizColor(x.biz) }} />{bizLabel(x.biz, lang)}<LvBadge v={x.level} small />
            </button>
          ))}
          {admin && <button type="button" className="btn-line sm" data-testid="pf-matrix-go" style={{ marginLeft: 'auto' }} onClick={() => go({ name: 'training', sub: `matrix:${user}` })}>{t('去能力矩阵改 →', 'Edit in the matrix →')}</button>}
        </div>
      </Block>}

      {/* ── 入职定级 ── */}
      {hasPlace && <Block id="place" title={t(placeTitle[0], placeTitle[1])}>
        {entry ? (
          <div className="panel" style={{ padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="pf-place" data-status={entry.status}>
            <StepChips pv={entry} />
            {/* REQ-100:管理案例题那一步 —— 能给他打分的人在这里直接打分 / 看打分;结果回到「入职定级」那一步填 */}
            {!self && <CaseBox100 pv={entry} b={b} run={run} auto={autoFor(entry)} onPlace={() => go({ name: 'training', sub: 'place' })} />}
            {entry.result ? (
              <div style={{ fontSize: 12.5 }} data-testid="pf-place-result">
                <b>{t('定级结果', 'Result')}</b> · {t('主业务:', 'Main services: ')}{(entry.result.bizs || []).map((x) => bizLabel(x, lang)).join(lang === 'zh' ? '、' : ', ') || t('没选', 'none')}
                {Object.entries(entry.result.levels || {}).filter(([, v]) => v > 0).length > 0 && <> · {t('定的级别:', 'Levels set: ')}{Object.entries(entry.result.levels).filter(([, v]) => v > 0).map(([x, v]) => `${bizLabel(x, lang)}「${lvName(v, lang)}」`).join(lang === 'zh' ? '、' : ', ')}</>}
                {/* REQ-093 以前定的级没有「要修的模块」「学习期」这两项(库里是空的),不写「没有」 */}
                {entry.result.mods ? <> · {t('要修的模块:', 'Modules to take: ')}{entry.result.mods.map(modName).join(lang === 'zh' ? '、' : ', ') || t('没有', 'none')}</> : null}
                {entry.result.weeks ? <> · {t(`学习期 ${entry.result.weeks} 周`, `learning period ${entry.result.weeks} weeks`)}</> : null}
                <span style={{ color: 'var(--text2)' }}> · {entry.result.by} {fmtDay(entry.result.at)}</span>
                {entry.result.comment && <div>{t('评语:', 'Comment: ')}{entry.result.comment}</div>}
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>
                {self ? t('自评、摸底测验、案例题在下面「关卡」的关 0 里做;做完后带教人面谈、填定级。', 'Do the self-assessment, baseline quiz and case in stage 0 under “Stages” below; your mentor then holds the talk and records the placement.')
                  : t('还没定级。五步都在「培训 → 入职定级」里看和填。', 'Not placed yet. The five steps are viewed and recorded under Training → Placement.')}
              </div>
            )}
            {!self && <div><button type="button" className="btn-line sm" data-testid="pf-place-go" onClick={() => go({ name: 'training', sub: 'place' })}>{t('去入职定级 →', 'Open Placement →')}</button></div>}
          </div>
        ) : null}
        {self && <MyReviews b={b} onData={onData} />}
        {reviews.length > 0 && (
          <div className="panel" style={{ padding: '12px 18px', display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="pf-reviews">
            <b style={{ fontSize: 12.5 }}>{t('管理测评', 'Management reviews')}</b>
            {reviews.map((pv) => (
              <div key={pv.review} data-testid="pf-review" data-review={pv.review ?? ''} data-status={pv.status} style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--text2)' }}>{t(`${pv.openedBy} 在 ${fmtDay(pv.openedAt)} 发起`, `Started by ${pv.openedBy} on ${fmtDay(pv.openedAt)}`)}</span><StepChips pv={pv} />
                </div>
                {/* REQ-100:打分 / 填结果 / 看打分 —— 就在这一页 */}
                <CaseBox100 pv={pv} b={b} run={run} auto={autoFor(pv)} onPlace={() => go({ name: 'training', sub: 'place' })} />
              </div>
            ))}
          </div>
        )}
      </Block>}

      {/* ── 关卡(原来的「我的培训」;带教人、PD / BD 看一个人 = 原来「待我评估」里点名字后的那一段) ── */}
      <Block id="stages" title={t('关卡', 'Stages')} hint={person?.line === 'eng' || (self && b.eng?.mine) ? t('工程师路径:关 E0 – E3、转正', 'Engineer path: Stages E0 – E3 and confirmation') : self ? t('原来的「我的培训」', 'The former “My training”') : t('进度只读;签核、打分、开路径、加额外内容照旧', 'Progress is read-only; sign-off, scoring, opening tracks and extra items work as before')}>
        {self
          ? <MyTraining b={b} onData={onData} legacy={<LegacyTraining only="mine" />} inProfile />
          : person
            ? <PersonStages b={b} person={person} onData={onData} />
            : <div className="panel" style={one}>{t('没有这个人的关卡数据。', 'No stage data for this person.')}</div>}
      </Block>

      {/* ── PD 勾选的 PM 内容(REQ-108:工程师线上的人;勾了的每一项和状态;没勾任何一项时没有这一块)。做和签核在上面「关卡」里 ── */}
      {picked.length > 0 && person && (
        <Block id="picked" title={t('PD 勾选的 PM 内容', 'PM content ticked by PD')} hint={t('勾选表对所有工程师一样;没做完不挡工程师自己的关卡和转正', 'The same for every engineer; unfinished items never block the engineer’s own stages or confirmation')}>
          <PickedPanel108 v={person} self={self} brief onGo={() => document.getElementById('pf-stages')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
        </Block>
      )}

      {/* ── KPI(看不了的人接口不下发,这一块就不出现) ── */}
      {k && (
        <Block id="kpi" title={`KPI · ${k.label}`} hint={t('数字和 KPI 看板是同一份', 'The same numbers as on the KPI board')}>
          {k.state === 'novice' ? (
            <div className="panel" style={one} data-testid="pf-kpi" data-state="novice">{t('新人期没有季度分,也不算质量分;转正以后开始算。', 'There is no quarterly score and no quality score during the induction; both start after confirmation.')}</div>
          ) : (
            <div className="panel" style={{ padding: '14px 18px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }} data-testid="pf-kpi" data-state={k.state}>
              <div data-testid="pf-kpi-points">
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('季度积分(项目分值)', 'Quarterly points (project score)')}</div>
                {k.state === 'nolevel'
                  ? <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>{t('没有职位级别,不算季度积分。', 'No position level, so quarterly points are not counted.')}</div>
                  : <>
                      <div><b className="tnum" data-testid="pf-kpi-pts" style={{ fontSize: 24, color: 'var(--navy900)' }}>{k.points}</b></div>
                      <div style={{ fontSize: 12, color: BAND_COLOR[k.band] }} data-testid="pf-kpi-band" data-band={k.band}>{k.lo !== null ? `${t('区间', 'Range')} ${k.lo} – ${k.hi} · ` : ''}{lang === 'zh' ? BAND_TEXT[k.band][0] : BAND_TEXT[k.band][1]}</div>
                    </>}
              </div>
              <div data-testid="pf-kpi-quality">
                <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('质量分', 'Quality score')}</div>
                <div><b className="tnum" data-testid="pf-kpi-total" style={{ fontSize: 24, color: 'var(--navy900)' }}>{k.total ?? '—'}</b></div>
                {!k.has && <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('这个季度还没有算进来的项目。', 'No project counted this quarter yet.')}</div>}
                {k.parts.map((x) => (
                  <div key={x.key} data-testid="pf-kpi-part" data-key={x.key} style={{ display: 'flex', gap: 6, fontSize: 12, padding: '2px 0', alignItems: 'baseline' }}>
                    <span style={{ flex: 1 }}>{lang === 'zh' ? x.zh : x.en}{x.score !== null && typeof k.weak === 'number' && x.score < k.weak ? <span className="badge" data-testid="pf-kpi-weak" data-key={x.key} title={t(`低于短板线 ${k.weak}`, `Below the weak-item line ${k.weak}`)} style={{ marginLeft: 6, background: '#fdecea', color: '#b91c1c', fontWeight: 700 }}>{t('短板', 'Weak')}</span> : null}</span><b className="tnum">{x.score ?? '—'}</b><span style={{ color: 'var(--text2)', minWidth: 44, textAlign: 'right' }}>{t(`权重 ${x.weight}%`, `wt ${x.weight}%`)}</span>
                  </div>
                ))}
              </div>
              <div>
                {k.reviewSeen && (
                  <div data-testid="pf-kpi-review" style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('季度评估结果(只有 PD / BD 看到)', 'Quarterly review result (PD / BD only)')}</div>
                    {(() => { const r = k.review && REVIEW_RESULTS.find((x) => x.key === k.review!.result); return r
                      ? <span className="badge" data-result={r.key} style={{ background: r.bg, color: r.fg, fontSize: 12.5, marginTop: 4 }}>{lang === 'zh' ? r.zh : r.en}</span>
                      : <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>{t('这个季度还没评。', 'Not reviewed this quarter yet.')}</div>; })()}
                  </div>
                )}
                <div data-testid="pf-kpi-monthly">
                  <div style={{ fontSize: 12, color: 'var(--text2)' }}>{t('本月的改进项', 'This month’s improvement item')}</div>
                  {(() => { const m = (k.improve || []).find((x) => x.month === k.month); return m
                    ? <div style={{ fontSize: 13, marginTop: 4 }} data-testid="pf-kpi-monthly-now">{m.item}{m.mod ? <span className="badge" data-testid="pf-kpi-monthly-mod" style={{ marginLeft: 6, background: '#e8eff9', color: '#2c5aa0' }}>{m.mod} {lang === 'zh' ? m.modZh : m.modEn || m.modZh}</span> : null}</div>
                    : <div style={{ fontSize: 13, color: 'var(--text2)', marginTop: 4 }}>{t('这个月还没定。', 'Not set for this month yet.')}</div>; })()}
                  {/* REQ-098:最近几个月的(对应的模块、下一次问的「改善了没有」) */}
                  {(k.improve || []).some((x) => x.month !== k.month) && (
                    <div style={{ marginTop: 8 }} data-testid="pf-kpi-improve">
                      <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 2 }}>{t('最近几个月', 'Recent months')}</div>
                      <ImproveRows list={(k.improve || []).filter((x) => x.month !== k.month)} pm={p.user} admin={false} month={k.month} max={5} />
                    </div>
                  )}
                </div>
              </div>
              {/* REQ-098:建议补训(本季度某一项低于短板线)。PD / BD、带教人有两个按钮;本人只看 */}
              {(k.sugs || []).length > 0 && (
                <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--row-line)', paddingTop: 10 }} data-testid="pf-kpi-sugs">
                  <SugList sugs={k.sugs} can={k.sugCan} self={self} admin={admin} onDone={() => { reload098(); }} />
                </div>
              )}
              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {admin && <button type="button" className="btn-line sm" data-testid="pf-kpi-go" onClick={() => go({ name: 'kpi' })}>{t('去 KPI 看板 →', 'Open the KPI board →')}</button>}
                {self && kpiScope === 'own' && <button type="button" className="btn-line sm" data-testid="pf-kpi-detail" onClick={() => setDetail(!detail)}>{detail ? t('收起明细', 'Hide the detail') : t('看每一分怎么来的', 'See how each score is derived')}</button>}
              </div>
            </div>
          )}
          {/* 原来「我的 KPI」页签的内容(只有自己的质量分、可以点开看每一分怎么来的) */}
          {detail && self && kpiScope === 'own' && <div data-testid="pf-kpi-board"><KpiLimited /></div>}
        </Block>
      )}

      {/* ── 个人计划 ── */}
      <Block id="plan" title={t('个人计划', 'Personal plan')}>
        {self ? (
          <>
            <PlanNotice b={b} run={run} />
            {hasMyPlan
              ? <PlanBlock user={b.me.name} data={b.myPlan} b={b} run={run} mine />
              : <div className="panel" style={one} data-testid="pf-plan-none">{t('还没有个人计划。带教人或 PD / BD 建好、PD / BD 定稿以后会出现在这里。', 'No personal plan yet. It appears here once your mentor or PD / BD draft it and PD / BD finalise it.')}</div>}
          </>
        ) : <PlanBlock user={user} data={b.plans?.[user]} b={b} run={run} />}
      </Block>

      {/* ── 评估记录:业务级别、管理行为评分、补训 ── */}
      <Block id="assess" title={t('评估记录', 'Assessments')} hint={engSide ? t('工程师关卡的签核、测验、级别变化;PD 勾选的 PM 内容的评估', 'Engineer stage sign-offs, quizzes and level changes; assessments of the PM content ticked by PD') : t('管理行为评分和补训都不影响过关、级别、晋级条件和 KPI', 'Behaviour scores and remedial items never affect stages, levels, promotion or KPI')}>
        {/* REQ-108:工程师版 —— 一条 = 一次评估的结果,新的在前;取消勾选以后做过的照样列 */}
        {engSide && p.engAssess && <EngAssessList list={p.engAssess} />}
        {/* REQ-106:工程师线的人不显示 PM 能力矩阵的级别汇总(他们的级别看上面的工程师能力矩阵) */}
        {L.side !== 'eng' && <div className="panel" style={{ padding: '10px 18px', fontSize: 13 }} data-testid="pf-levels-sum">
          <span style={{ color: 'var(--text2)' }}>{t('业务级别:', 'Service levels: ')}</span>
          {lvCount.length ? lvCount.map(([v, n], i) => <span key={v}>{i > 0 ? ' · ' : ''}<LvBadge v={v} small /> {t(`${n} 个`, `× ${n}`)}</span>) : <span style={{ color: 'var(--text2)' }}>{t('还没有到「了解」的业务。', 'No service at “Aware” yet.')}</span>}
        </div>}
        {showBehav && (self
          ? hasMyFix ? <MyFix b={b} /> : <div className="panel" style={one} data-testid="pf-fix-none">{t('还没有管理行为评分,也没有补训。', 'No management behaviour scores and no remedial items yet.')}</div>
          : <PersonFix user={user} b={b} run={run} />)}
      </Block>

      {/* ── 团队培训 ── */}
      {showTeam && <Block id="team" title={t('团队培训', 'Team training')}>
        <div className="panel clip" data-testid="pf-team" data-expected={p.team.expected} data-attended={p.team.attended}>
          <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
            <span className="panel-title" data-testid="pf-team-sum">{t(`${p.team.quarter.replace('-', ' ')}:该参加 ${p.team.expected} 场,参加了 ${p.team.attended} 场`, `${p.team.quarter.replace('-', ' ')}: ${p.team.attended} of ${p.team.expected} sessions attended`)}</span>
            <div style={{ flex: 1 }} />
            {/* REQ-101:团队培训规划只有 PD / BD 能打开 —— 别人在这一块看自己(或带的人)被排进了哪一场 */}
            {admin && <button type="button" className="btn-line sm" data-testid="pf-team-go" onClick={() => go({ name: 'teamtrain' })}>{t('去团队培训规划 →', 'Open Team training →')}</button>}
          </div>
          {p.team.todo.length === 0 && p.team.done.length === 0 && <div style={one} data-testid="pf-team-none">{t('还没有排给这个人的团队培训。', 'No team training has been planned for this person yet.')}</div>}
          {p.team.todo.map(teamLine)}
          {p.team.done.map(teamLine)}
        </div>
      </Block>}

      {/* ── 提醒:要重读的知识库文档(REQ-097;没有就没有这一块) ── */}
      {p.reread.length > 0 && (
        <Block id="remind" title={t('提醒', 'Reminders')}>
          <RereadBlock list={p.reread} self={self} name={user} />
        </Block>
      )}
      {/* ── PM 路径上的历史记录(REQ-107:工程师线上的人;一条不删,默认收起,只读) ── */}
      {p.pmHistory && (
        <Block id="pmhist" title={t('PM 路径上的历史记录', 'History on the PM path')} hint={t('换到工程师线以前留下的;只读,一条没删。改回 PM 线的职位,PM 路径从这里接着走', 'Left from before the move to the engineer line; read-only, nothing deleted. Back on a PM-line position, the PM path resumes from here')}>
          <PmHistBlock h={p.pmHistory} />
        </Block>
      )}
      {addModal}
    </div>
  );
}
