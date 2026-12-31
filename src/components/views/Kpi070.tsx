'use client';

/* ===== REQ-070 · KPI 看板:质量分(5 个指标)、修改轮数按原因、晋级三条件、季度评估 =====
   数据全部从 /api/kpi-quality 拿(服务器按这个人能看的范围给):
     PD / BD(含 FW)看全部,另外有:制作一次通过率、季度评估(系统给建议、手动选结果)、每月的改进项、Sales 的反馈、评分卡;
     Sales(开关打开后)看全部的质量分,在这里给每个 PM 填季度反馈;
     PM(开关打开后)只有自己一行、自己的自评和改进项。
   点一行展开「原始值 × 权重 = 得分」,每一项由哪些记录算出来的都列出来。 */
import { DelaySentence } from '../Overdue075';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { BAND_TEXT, quarterOf } from '@/lib/kpi';
import { CoachMonthNexts } from '../Coach080';
import { CARD_DEFS, PROC_KINDS, REVIEW_RESULTS, SALES_FB_Q, type ReviewResult } from '@/lib/quality';
import { Q_DEFS, Q_KEYS, qName, type QKey, type QualityRules } from '@/lib/qualityRules';
import type { Card, Monthly, RowOut, SalesFb } from '@/server/kpi070';
import type { Board098, Improve } from '@/lib/kpi098';
import { ImproveRows, MonthlyForm, SugList } from './Kpi098';

export interface Bundle070 {
  me: { name: string; role: string; admin: boolean; scope: 'all' | 'own' };
  since070: string; today: string; period: { from: string; to: string }; quarter: string;
  switches: { pmOwn: boolean; salesAll: boolean };
  q: QualityRules;
  rows: RowOut[];
  firstPass: { month: string; outs: number; clean: number; pct: number | null }[];
  cards: (Card & { projectName: string })[];
  salesFb: SalesFb[];
  monthly: Monthly[];
  pms: string[];
  groups: { id: string; zh: string; en: string }[];
  x98?: Board098;   // REQ-098:建议补训、改进项的模块和「改善了没有」、点名字能打开谁的成长档案
}
export async function kqPost(body: Record<string, unknown>): Promise<{ ok: true; data: Partial<Bundle070> } | { ok: false; error: string }> {
  const r = await fetch('/api/kpi-quality', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) return { ok: false, error: '网络错误 / Network error' };
  const j = await r.json().catch(() => ({}));
  return r.ok ? { ok: true, data: j as Partial<Bundle070> } : { ok: false, error: (j as { error?: string }).error || '操作失败 / Failed' };
}

const GREEN = '#2f7a5b', RED = '#b91c1c', AMBER = '#b85c1e', BLUE = '#2c5aa0';
const th: React.CSSProperties = { textAlign: 'left', padding: '9px 12px', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', borderBottom: '1px solid var(--row-line)', whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '10px 12px', fontSize: 12.5, borderTop: '1px solid var(--row-line)', verticalAlign: 'top' };
const sub: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)' };
const off = (dis: boolean): React.CSSProperties | undefined => (dis ? { opacity: 0.45, cursor: 'not-allowed' } : undefined);
const qColor = (v: number | null, q: QualityRules) => (v === null ? 'var(--text2)' : v >= q.line ? GREEN : v >= q.watch ? AMBER : RED);
const pctText = (v: number | null) => (v === null ? '—' : `${v}%`);
const md = (iso: string) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');
export const quarterText = (q: string, lang: 'zh' | 'en') => (lang === 'zh' ? `${q.slice(0, 4)} 年第 ${q.slice(6)} 季度` : `Q${q.slice(6)} ${q.slice(0, 4)}`);
const monthText = (m: string, lang: 'zh' | 'en') => (lang === 'zh' ? `${m.slice(0, 4)} 年 ${Number(m.slice(5))} 月` : `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1]} ${m.slice(0, 4)}`);

/* 5 分制的打分按钮 */
export function Score5({ value, onChange, testid }: { value: number; onChange: (n: number) => void; testid?: string }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4 }} data-testid={testid}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" data-testid="score" data-n={n} data-on={value === n ? '1' : '0'} onClick={() => onChange(n)}
          style={{ width: 26, height: 26, borderRadius: 13, fontSize: 12, fontWeight: 700, border: '1px solid var(--border)', background: value === n ? 'var(--navy900)' : '#fff', color: value === n ? '#fff' : 'var(--text2)' }}>{n}</button>
      ))}
    </span>
  );
}

/* 一个指标的原始值(一句话) */
function rawOf(r: RowOut, k: QKey, t: (zh: string, en: string) => string): string {
  if (k === 'gate') return r.gate.all ? t(`${r.gate.all} 个确认节点，${r.gate.hit} 个按时 = ${r.gate.pct}%`, `${r.gate.hit} of ${r.gate.all} gates on time = ${r.gate.pct}%`) : t('这期没有到期的确认节点', 'No gates due in this period');
  if (k === 'pmRounds') return r.rounds.projects ? t(`「PM 交代有误」${r.rounds.pm} 轮 ÷ ${r.rounds.projects} 个项目 = ${r.rounds.avg} 轮 / 项目`, `${r.rounds.pm} “PM briefing error” round(s) ÷ ${r.rounds.projects} project(s) = ${r.rounds.avg} per project`) : t('这期没有带原因的修改记录', 'No revision rounds with causes in this period');
  if (k === 'recover') return r.recover.fee.total ? t(`应收费 ${r.recover.fee.total} 轮，客户已确认 ${r.recover.fee.confirmed} 轮 = ${r.recover.pct}%`, `${r.recover.fee.confirmed} of ${r.recover.fee.total} chargeable rounds confirmed = ${r.recover.pct}%`) : t('这期没有应收费的轮', 'No chargeable rounds in this period');
  if (k === 'process') return r.process.all ? t(`该做的 ${r.process.all} 项，${r.process.hit} 项按时 = ${r.process.pct}%`, `${r.process.hit} of ${r.process.all} items on time = ${r.process.pct}%`) : t('这期没有到期的会议和邮件', 'No meetings or emails due in this period');
  return r.sz.avg !== null ? t(`${r.sz.projects} 个项目的组长评分平均 ${r.sz.avg} / 5`, `Average ${r.sz.avg} / 5 over ${r.sz.projects} project(s)`) : t('这期还没有填过深圳组长评分', 'No Shenzhen team-lead scores entered in this period');
}

function CauseBand({ r }: { r: RowOut }) {
  const { t } = useLang();
  const total = r.rounds.client + r.rounds.pm + r.rounds.prod;
  if (!total) return <span style={sub}>—</span>;
  const seg = (n: number, bg: string) => (n ? <div style={{ width: `${(n / total) * 100}%`, background: bg, height: '100%' }} /> : null);
  return (
    <div data-testid="kq-causes" data-client={r.rounds.client} data-pm={r.rounds.pm} data-prod={r.rounds.prod} style={{ minWidth: 150 }}>
      <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: '#eee' }}>{seg(r.rounds.client, '#7fa3d1')}{seg(r.rounds.pm, RED)}{seg(r.rounds.prod, '#b9b2a3')}</div>
      <div style={{ ...sub, marginTop: 3, whiteSpace: 'nowrap' }}>{t('客户', 'Client')} {r.rounds.client} · <b style={{ color: r.rounds.pm ? RED : undefined }}>PM {r.rounds.pm}</b> · {t('制作', 'Production')} {r.rounds.prod}</div>
    </div>
  );
}

function PromoCell({ r, q }: { r: RowOut; q: QualityRules }) {
  const { t } = useLang();
  const { posLabel } = useStore();
  /* REQ-085:PM 角色,或者有职位级别的人(例如 Engineer)—— 不再只认 PM 角色 */
  if (r.role !== 'pm' && !posLabel(r.level)) return <span style={sub}>—</span>;
  if (r.novice) return <span style={sub}>{t('新人期', 'Induction')}</span>;
  const p = r.promo;
  if (!p.next) return <span style={sub}>{!r.level ? t('未设级别', 'Level not set') : r.level === 'director' ? t('已经是最高一级', 'Already at the top level') : t('这个职位没有下一级', 'No next level for this position')}</span>;
  const line = (ok: boolean | null, zh: string, en: string, k: string) => (
    <div key={k} data-testid="kq-cond" data-key={k} data-met={ok === null ? '' : ok ? '1' : '0'} style={{ fontSize: 11.5, color: ok ? GREEN : 'var(--text2)', whiteSpace: 'nowrap' }}>{ok ? '✓' : '○'} {t(zh, en)}</div>
  );
  return (
    <div data-testid="kq-promo" data-all={p.all ? '1' : '0'}>
      {line(p.points, p.need === null ? `积分：上一级不设区间` : `积分连续 ${q.quarters} 季 ≥ ${p.need}`, p.need === null ? 'Points: no range for the next level' : `Points ≥ ${p.need} for ${q.quarters} quarters`, 'points')}
      {line(p.quality, `质量分 ≥ ${q.line}`, `Quality score ≥ ${q.line}`, 'quality')}
      {line(p.matrix, '能力矩阵达标', 'Competency matrix met', 'matrix')}
      {p.all && <span className="badge" data-testid="kq-promo-all" style={{ background: '#e8eff9', color: BLUE, fontWeight: 700, marginTop: 3 }}>{t('三项满足 · 提示 PD / BD', 'All three met · flagged to PD / BD')}</span>}
    </div>
  );
}

/* 展开的一行:逐项「原始值 × 权重 = 得分」+ 每一项的记录 + (PD / BD)季度评估、改进项、反馈、评分卡 */
function Breakdown({ b, r, act, onClose, onData }: { b: Bundle070; r: RowOut; act: (body: Record<string, unknown>) => Promise<boolean>; onClose: () => void; onData: (data: Record<string, unknown>) => void }) {
  const { lang, t } = useLang();
  const { openProject } = useStore();
  const admin = b.me.admin;
  const rv = r.review || null;
  const [result, setResult] = useState<string>(rv?.result || '');
  const [note, setNote] = useState(rv?.note || '');
  const month = b.today.slice(0, 7);
  /* REQ-098:改进项带上对应的模块和「改善了没有」(x98 里的);没有 x98 时就是原来那几行 */
  const imp: Improve[] = b.x98?.improve?.[r.name] || b.monthly.filter((m) => m.pm === r.name).map((m) => ({ month: m.month, item: m.item, by: m.by, mod: '', modZh: '', modEn: '', how: '' as const, result: '' as const, resultBy: '' }));
  const pids = new Set(r.projects.map((p) => p.id));
  const cards = b.cards.filter((c) => pids.has(c.project));
  const fbs = b.salesFb.filter((x) => x.pm === r.name);
  const sug = REVIEW_RESULTS.find((x) => x.key === r.suggest);
  const gname = (id: string) => { const g = (b.groups || []).find((x) => x.id === id); return g ? (lang === 'zh' ? g.zh : g.en) : id; };
  return (
    <div className="panel clip" data-testid="kq-detail" data-name={r.name}>
      <div className="panel-head" style={{ gap: 10, flexWrap: 'wrap', justifyContent: 'flex-start' }}>
        <span className="panel-title">{r.name} · {t('质量分怎么算出来的', 'How the quality score is worked out')}</span>
        <div style={{ flex: 1 }} />
        <button className="btn-line sm" onClick={onClose}>{t('收起', 'Close')}</button>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
          <thead><tr><th style={th}>{t('指标', 'Indicator')}</th><th style={th}>{t('原始值', 'Raw value')}</th><th style={th}>{t('分数', 'Score')}</th><th style={th}>{t('权重', 'Weight')}</th><th style={th}>{t('得分', 'Points')}</th></tr></thead>
          <tbody>
            {r.parts.map((p) => (
              <tr key={p.key} data-testid="kq-part" data-key={p.key} data-score={p.score ?? ''} data-pts={p.pts ?? ''} style={{ opacity: p.score === null ? 0.6 : 1 }}>
                <td style={{ ...td, fontWeight: 600, whiteSpace: 'nowrap' }}>{qName(p.key, lang)}</td>
                <td style={td}>{rawOf(r, p.key, t)}{p.key === 'pmRounds' && p.score !== null ? <div style={sub}>{t(`≤ ${b.q.pmFull} 轮 = 100 分，≥ ${b.q.pmZero} 轮 = 0 分，中间按比例`, `≤ ${b.q.pmFull} = 100, ≥ ${b.q.pmZero} = 0, linear in between`)}</div> : null}</td>
                <td style={td} className="tnum">{p.score === null ? '—' : p.score}</td>
                <td style={td} className="tnum">{p.score === null ? t('不计', 'n/a') : `${p.used}%`}{p.score !== null && p.used !== p.weight ? <div style={sub}>{t(`规则里是 ${p.weight}%`, `${p.weight}% in the rules`)}</div> : null}</td>
                <td style={td} className="tnum">{p.pts === null ? '—' : p.pts}</td>
              </tr>
            ))}
            <tr>
              <td style={{ ...td, fontWeight: 700 }} colSpan={4}>{t('质量分', 'Quality score')}
                <span style={{ ...sub, fontWeight: 400 }}> · {r.novice ? t('新人期不算质量分', 'Not scored during induction') : r.parts.some((p) => p.score === null) ? t('没有数据的指标不计，它的权重按比例分给其余几项', 'Indicators with no data are left out; their weight is shared among the rest') : t('各项得分相加', 'Sum of the points')}</span></td>
              <td style={td}><b className="tnum" data-testid="kq-detail-total" style={{ fontSize: 16, color: qColor(r.total, b.q) }}>{r.total ?? '—'}</b></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 0, borderTop: '1px solid var(--row-line)' }}>
        <div style={{ padding: '12px 16px' }} data-testid="kq-gates">
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>{t(`确认节点（${r.gate.hit} / ${r.gate.all} 按时）`, `Gates (${r.gate.hit} / ${r.gate.all} on time)`)}</div>
          {r.gate.items.length === 0 && <div style={sub}>{t('没有', 'None')}</div>}
          {r.gate.items.map((g, i) => (
            <div key={i} style={{ fontSize: 12, padding: '3px 0', display: 'flex', gap: 8 }}>
              <span style={{ color: g.hit ? GREEN : RED, fontWeight: 700 }}>{g.hit ? '✓' : '✗'}</span>
              <span style={{ flex: 1, minWidth: 0 }}><button style={{ color: 'var(--info)' }} onClick={() => openProject(g.pid)}>{g.project}</button> · {lang === 'zh' ? g.stage : g.stageEn}
                <div style={sub}>{t(`应完成 ${md(g.due)}`, `Due ${md(g.due)}`)}{g.excused ? t(`（含客户 / 资料原因顺延 ${g.excused} 天）`, ` (incl. ${g.excused} d for client / material reasons)`) : ''} · {g.done ? t(`${md(g.done)} 完成`, `done ${md(g.done)}`) : t('还没完成', 'not done yet')}</div></span>
            </div>
          ))}
        </div>
        <div style={{ padding: '12px 16px', borderLeft: '1px solid var(--row-line)' }} data-testid="kq-procs">
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>{t(`流程执行（${r.process.hit} / ${r.process.all} 按时）`, `Process (${r.process.hit} / ${r.process.all} on time)`)}
            <span style={{ fontWeight: 400 }}> · {PROC_KINDS.filter((k) => r.process.by[k.key].all).map((k) => `${lang === 'zh' ? k.zh : k.en} ${r.process.by[k.key].hit}/${r.process.by[k.key].all}`).join(' · ')}</span></div>
          {r.process.items.length === 0 && <div style={sub}>{t('没有', 'None')}</div>}
          {r.process.items.map((x, i) => (
            <div key={i} style={{ fontSize: 12, padding: '3px 0', display: 'flex', gap: 8 }} data-testid="kq-proc" data-kind={x.kind} data-hit={x.hit ? '1' : '0'}>
              <span style={{ color: x.hit ? GREEN : RED, fontWeight: 700 }}>{x.hit ? '✓' : '✗'}</span>
              <span style={{ flex: 1, minWidth: 0 }}><button style={{ color: 'var(--info)' }} onClick={() => openProject(x.pid)}>{x.project}</button> · {lang === 'zh' ? x.zh : x.en}
                <span style={sub}> · {md(x.day)}{x.due && x.due !== x.day ? t(`（期限 ${md(x.due)}）`, ` (due ${md(x.due)})`) : ''}</span></span>
            </div>
          ))}
        </div>
      </div>
      {/* 月度一对一 / 季度评估的材料(PD / BD);PM 自己只看到改进项和自评 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', borderTop: '1px solid var(--row-line)' }}>
        <div style={{ padding: '12px 16px' }} data-testid="kq-monthly">
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>{t('每月一对一 · 下个月改 1 件事（不打分）', 'Monthly one-to-one · one thing to improve (not scored)')}</div>
          {admin && r.role === 'pm' && <MonthlyForm key={`${r.name}-${month}`} pm={r.name} month={month} list={imp} mods={b.x98?.mods || []} onDone={onData} />}
          <ImproveRows list={imp} pm={r.name} admin={admin} month={month} onDone={admin && r.role === 'pm' ? onData : undefined} />
          {!imp.length && <div style={sub}>{t('还没有记过', 'Nothing recorded yet')}</div>}
          {/* REQ-080:每周带教里这个月定过的「下周只改一件事」—— 只读,给当月改进项做参考(没有带教记录的人不显示) */}
          {r.role === 'pm' && <CoachMonthNexts user={r.name} month={month} />}
          {cards.filter((c) => c.kind === 'pm').map((c) => (
            <div key={c.id} style={{ fontSize: 12, marginTop: 8 }} data-testid="kq-pmcard"><b>{t('自评', 'Self-review')} · {c.projectName}</b>
              <div style={sub}>{CARD_DEFS.pm.q.map((x, i) => `${lang === 'zh' ? x.zh : x.en} ${c.s[i]}`).join(' · ')}</div><div>{c.text}</div></div>
          ))}
        </div>
        {admin && r.role === 'pm' && (
          <div style={{ padding: '12px 16px', borderLeft: '1px solid var(--row-line)' }} data-testid="kq-review">
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 6 }}>{t(`季度评估 · ${quarterText(b.quarter, 'zh')}（JM + FW + SC）`, `Quarterly review · ${quarterText(b.quarter, 'en')} (JM + FW + SC)`)}</div>
            <div style={{ fontSize: 12, marginBottom: 6 }}>{t('系统建议：', 'System suggests: ')}
              {sug ? <span className="badge" data-testid="kq-suggest" data-key={sug.key} style={{ background: sug.bg, color: sug.fg, fontWeight: 700 }}>{lang === 'zh' ? sug.zh : sug.en}</span> : <span style={sub} data-testid="kq-suggest" data-key="">{t('没有质量分，给不了建议', 'No quality score, so no suggestion')}</span>}
              {sug ? <span style={sub}> · {lang === 'zh' ? sug.ruleZh : sug.ruleEn}</span> : null}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <select className="in sm" style={{ width: 'auto' }} value={result} onChange={(e) => setResult(e.target.value)} data-testid="kq-review-result">
                <option value="">{t('（还没定）', '(not set)')}</option>
                {REVIEW_RESULTS.map((x) => <option key={x.key} value={x.key}>{lang === 'zh' ? x.zh : x.en}</option>)}
              </select>
              <input className="in sm" style={{ flex: 1, minWidth: 160 }} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder={t('备注（选填）', 'Note (optional)')} data-testid="kq-review-note" />
              <button className="btn-navy sm" data-testid="kq-review-save" onClick={() => act({ op: 'review', quarter: b.quarter, pm: r.name, result, note })}>{t('保存', 'Save')}</button>
            </div>
            {rv && <div style={{ ...sub, marginTop: 4 }} data-testid="kq-review-saved">{t(`已定：${REVIEW_RESULTS.find((x) => x.key === rv.result)?.zh}（${rv.by}）`, `Set: ${REVIEW_RESULTS.find((x) => x.key === rv.result)?.en} (${rv.by})`)}</div>}
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', margin: '10px 0 4px' }}>{t('Sales 的反馈（不计入质量分）', 'Feedback from Sales (not in the quality score)')}</div>
            {fbs.length === 0 && <div style={sub}>{t('这个季度还没有', 'None this quarter yet')}</div>}
            {fbs.map((x) => (
              <div key={x.by} style={{ fontSize: 12, marginBottom: 6 }} data-testid="kq-fb-row"><b>{x.by}</b> · {x.score} / 5
                {SALES_FB_Q.map((qq, i) => <div key={i} style={sub}>{lang === 'zh' ? qq.zh : qq.en}：<span style={{ color: 'var(--text)' }}>{x.t[i]}</span></div>)}</div>
            ))}
            <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', margin: '10px 0 4px' }}>{t('项目结束评分卡', 'Project-end scorecards')}</div>
            {cards.filter((c) => c.kind !== 'pm').length === 0 && <div style={sub}>{t('还没有', 'None yet')}</div>}
            {cards.filter((c) => c.kind !== 'pm').map((c) => (
              <div key={c.id} style={{ fontSize: 12, padding: '2px 0' }} data-testid="kq-card-row" data-kind={c.kind}>
                <button style={{ color: 'var(--info)' }} onClick={() => openProject(c.project)}>{c.projectName}</button> · {c.kind === 'jm' ? t('JM 评分', 'JM review') : t(`深圳组长（${gname(c.grp)}）`, `Shenzhen lead (${gname(c.grp)})`)}：{CARD_DEFS[c.kind].q.map((x, i) => `${lang === 'zh' ? x.zh : x.en} ${c.s[i]}`).join(' · ')}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/* Sales:每季度给每个 PM 填一张反馈。REQ-090 起只放在「我的待办」里(Sales 不再进 KPI 看板) */
export function SalesFbForm({ quarter, pms, mine, onDone }: { quarter: string; pms: string[]; mine: SalesFb[]; onDone: () => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [pm, setPm] = useState('');
  const [tx, setTx] = useState(['', '', '']);
  const [score, setScore] = useState(0);
  const pick = (name: string) => { setPm(name); const old = mine.find((x) => x.pm === name && x.quarter === quarter); setTx(old ? [...old.t] : ['', '', '']); setScore(old ? old.score : 0); };
  const ok = !!pm && tx.every((x) => x.trim()) && score > 0;
  return (
    <div className="panel" style={{ padding: '14px 18px' }} data-testid="kq-salesfb">
      <div className="panel-title" style={{ fontSize: 14 }}>{t(`季度反馈 · ${quarterText(quarter, 'zh')}`, `Quarterly feedback · ${quarterText(quarter, 'en')}`)}</div>
      <div style={{ ...sub, margin: '4px 0 10px' }}>{t('每个季度给每位 PM 填一张，评估会上作参考，不计入质量分。填过的可以再改。', 'One per PM each quarter. It is reference material for the review meeting and does not count towards the quality score. You can change it later.')}</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
        {pms.map((n) => { const done = mine.some((x) => x.pm === n && x.quarter === quarter); return (
          <button key={n} type="button" className={`chip ${pm === n ? 'active' : ''}`} data-testid="kq-fb-pm" data-name={n} data-done={done ? '1' : '0'} onClick={() => pick(n)}>{n}{done ? ' ✓' : ''}</button>
        ); })}
        {pms.length === 0 && <span style={sub}>{t('还没有 PM 账号', 'No PM accounts yet')}</span>}
      </div>
      {pm && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {SALES_FB_Q.map((q, i) => (
            <label key={i} style={{ display: 'flex', flexDirection: 'column', gap: 3, fontSize: 12, color: 'var(--text2)', fontWeight: 600 }}>{lang === 'zh' ? q.zh : q.en}
              <input className="in sm" value={tx[i]} maxLength={1000} data-testid={`kq-fb-t${i + 1}`} onChange={(e) => setTx(tx.map((x, k) => (k === i ? e.target.value : x)))} /></label>
          ))}
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--text2)', fontWeight: 600 }}>{t('总体（1 – 5 分）', 'Overall (1 – 5)')}</span><Score5 value={score} onChange={setScore} testid="kq-fb-score" />
            <button className="btn-navy sm" disabled={!ok} style={off(!ok)} data-testid="kq-fb-save"
              onClick={async () => { const r = await kqPost({ op: 'salesFb', quarter, pm, t1: tx[0], t2: tx[1], t3: tx[2], score }); if (!r.ok) { setToast(`⚠ ${r.error}`); return; } setToast(t(`已保存对 ${pm} 的反馈`, `Feedback for ${pm} saved`)); setPm(''); onDone(); }}>{t('保存', 'Save')}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function QualityBoard({ period, standalone, tick }: { period?: { from: string; to: string }; standalone?: boolean; tick?: number }) {
  const { lang, t } = useLang();
  const { setToast, go, posLabel, setView } = useStore();
  const [b, setB] = useState<Bundle070 | null>(null);
  const [err, setErr] = useState('');
  const [own, setOwn] = useState<{ from: string; to: string } | null>(null);
  const [openName, setOpenName] = useState<string | null>(null);
  const [how, setHow] = useState(false);
  const p = period || own;
  const load = useCallback(async () => {
    const r = await fetch(`/api/kpi-quality${p ? `?from=${p.from}&to=${p.to}` : ''}`).catch(() => null);
    if (!r) { setErr(t('加载失败', 'Could not load')); return; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { setErr(j.error || t('加载失败', 'Could not load')); return; }
    setErr(''); setB(j as Bundle070);
  }, [p?.from, p?.to]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load, tick]);   // tick:上面那张表改了谁的职位级别(REQ-105 换线),这里跟着重新读
  const act = async (body: Record<string, unknown>) => {
    const r = await kqPost({ ...body, ...(p ? { from: p.from, to: p.to } : {}) });
    if (!r.ok) { setToast(`⚠ ${r.error}`); return false; }
    if (r.data.rows) setB(r.data as Bundle070); else await load();
    setToast(t('已保存', 'Saved'));
    return true;
  };
  /* REQ-098:建议补训、改进项那几个按钮做完以后 —— 接口带回了最新的看板就直接用,没有就重新拿 */
  const onData = (data: Record<string, unknown>) => { if (data.rows && !p) setB(data as unknown as Bundle070); else load(); };
  const shift = (n: number) => {
    if (!b) return;
    const d = new Date(`${b.period.from}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n * 3);
    const q = quarterOf(d.toISOString().slice(0, 10));
    setOwn({ from: q.from, to: q.to }); setOpenName(null);
  };
  const rows = useMemo(() => (b ? [...b.rows].sort((x, y) => (y.total ?? -1) - (x.total ?? -1) || x.name.localeCompare(y.name)) : []), [b]);
  if (err) return <div className="panel" style={{ padding: 28, color: 'var(--danger)' }} data-testid="kq-error">{err}</div>;
  if (!b) return <div className="panel" style={{ padding: 30, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }}>{t('加载中…', 'Loading…')}</div>;
  const open = rows.find((r) => r.name === openName) || null;
  const ex = rows.find((r) => r.total !== null) || null;
  const ownOnly = b.me.scope === 'own';
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="kq-board" data-scope={b.me.scope}>
      {standalone && (
        <div className="panel" style={{ padding: '10px 16px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn-line sm" data-testid="kq-q-prev" onClick={() => shift(-1)}>‹</button>
          <b style={{ fontSize: 13 }} data-testid="kq-period">{b.period.from} → {b.period.to}</b>
          <button className="btn-line sm" data-testid="kq-q-next" onClick={() => shift(1)}>›</button>
          <span className="badge" data-testid="kq-scope" style={{ background: 'var(--hover-bg)', color: 'var(--text2)', fontWeight: 600 }}>{ownOnly ? t('你只看到自己这一行', 'You only see your own row') : t('你可以看全部 PM 的质量分', 'You can see every PM’s quality score')}</span>
        </div>
      )}
      {/* KPI 怎么评 */}
      {/* REQ-075:「质量分」上方同一句延期原因(和总览「每月看的数」上方那一句一样) */}
      <DelaySentence testid="kq-delay-sentence" />
      <div className="panel clip" data-testid="kq-how">
        <div className="panel-head" style={{ cursor: 'pointer', justifyContent: 'flex-start', gap: 10 }} onClick={() => setHow(!how)}>
          <span className="panel-title">{t('KPI 怎么评', 'How KPIs are assessed')}</span>
          <span style={sub}>{t('数据平台自动算，人只做三件事：填评分卡、开会看、定级', 'The platform does the maths; people do three things: fill in scorecards, review in meetings, set levels')}</span>
          <div style={{ flex: 1 }} /><span style={{ fontSize: 12, color: 'var(--info)' }}>{how ? t('收起', 'Hide') : t('展开', 'Show')}</span>
        </div>
        {how && (
          <div style={{ padding: '4px 16px 14px' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
              {([
                [t('每个项目结束', 'When a project ends'), t('3 张评分卡，5 分钟：PM 自评 · JM · 深圳组长（FW 代填）', '3 scorecards, 5 minutes: PM self-review · JM · Shenzhen leads (entered by FW)')],
                [t('每月 · 一对一', 'Monthly · one-to-one'), t('JM 和每个 PM 30 分钟，看 5 个指标，定下个月改 1 件事；不打分', 'JM and each PM for 30 minutes: look at the 5 indicators and agree one thing to improve; not scored')],
                [t('每季度 · 评估会', 'Quarterly · review'), t('JM + FW + SC，1 小时。SC 带 Sales 的反馈；看项目分值和质量分；结果：正常 / 关注 / 需改进 / 提名晋级', 'JM + FW + SC, 1 hour. SC brings Sales feedback; look at project score and quality score; result: on track / watch / needs improvement / nominate')],
                [t('每半年 · 定级', 'Half-yearly · levels'), t('WB + JM。三个条件连续满足才晋级；系统只提示，不自动晋级', 'WB + JM. Promotion needs all three conditions; the system only flags, it never promotes automatically')],
              ] as [string, string][]).map(([a, c], i) => (
                <div key={i} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px' }}><div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{i + 1}. {a}</div><div style={{ ...sub, marginTop: 4, lineHeight: 1.6 }}>{c}</div></div>
              ))}
            </div>
            {/* 算一遍:拿这个周期里质量分最高的那个人(PM 自己看 = 他自己)当例子 */}
            {ex && (
              <div data-testid="kq-example" style={{ marginTop: 10, border: '1px dashed var(--border)', borderRadius: 10, padding: '10px 12px', fontSize: 12.5, lineHeight: 1.9 }}>
                <b style={{ color: 'var(--navy900)' }}>{t(`算一遍 · 以 ${ex.name} 为例`, `Worked example · ${ex.name}`)}</b>
                <div>{ex.parts.filter((x) => x.score !== null).map((x, i) => (
                  <span key={x.key}>{i ? ' ＋ ' : ''}{qName(x.key, lang)} <b className="tnum">{x.score}</b> × {x.used}% = <b className="tnum">{x.pts}</b></span>
                ))} ＝ <b className="tnum" style={{ color: qColor(ex.total, b.q) }}>{t(`质量分 ${ex.total}`, `quality score ${ex.total}`)}</b></div>
                {ex.parts.some((x) => x.score === null) && <div style={sub}>{t(`${ex.parts.filter((x) => x.score === null).map((x) => qName(x.key, 'zh')).join('、')}这期没有数据，不计，权重按比例分给其余几项。`, `${ex.parts.filter((x) => x.score === null).map((x) => qName(x.key, 'en')).join(', ')}: no data in this period, left out; the weight is shared among the rest.`)}</div>}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10, fontSize: 12 }}>
              {REVIEW_RESULTS.map((x) => <span key={x.key}><span className="badge" style={{ background: x.bg, color: x.fg, fontWeight: 700 }}>{lang === 'zh' ? x.zh : x.en}</span> <span style={sub}>{lang === 'zh' ? x.ruleZh : x.ruleEn}</span></span>)}
            </div>
            <div style={{ ...sub, marginTop: 8 }}>{t(`晋级线 ${b.q.line} 分，关注线 ${b.q.watch} 分。点下面任何一行，可以看到这个人的质量分是怎么一项一项算出来的。`, `Promotion line ${b.q.line}, watch line ${b.q.watch}. Click any row below to see how that person’s score is built up item by item.`)}</div>
          </div>
        )}
      </div>
      {/* 5 个指标 */}
      <div className="panel clip" data-testid="kq-indicators">
        <div className="panel-head" style={{ justifyContent: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <span className="panel-title">{t('质量分的 5 个指标', 'The 5 quality indicators')}</span>
          <span style={sub}>{t('「量」看项目分值（季度积分，没变）；「质」看质量分。客户原因的延期和修改不扣 PM 的分', 'Volume = project score (quarterly points, unchanged); quality = this score. Client-caused delays and revisions do not count against the PM')}</span>
          <div style={{ flex: 1 }} />
          {b.me.admin && <button className="btn-line sm" onClick={() => go('rules')} data-testid="kq-goto-rules">⚙ {t('权重在 KPI 规则里改', 'Weights are set in KPI rules')}</button>}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 760 }}>
            <thead><tr><th style={th}>{t('指标', 'Indicator')}</th><th style={th}>{t('怎么算', 'How it is worked out')}</th><th style={th}>{t('权重', 'Weight')}</th><th style={th}>{t('数据来源', 'Source')}</th></tr></thead>
            <tbody>
              {Q_KEYS.map((k) => (
                <tr key={k} data-testid="kq-ind" data-key={k}>
                  <td style={{ ...td, fontWeight: 600, whiteSpace: 'nowrap' }}>{qName(k, lang)}</td>
                  <td style={{ ...td, color: 'var(--text2)' }}>{lang === 'zh' ? Q_DEFS[k].howZh : Q_DEFS[k].howEn}</td>
                  <td style={td}><b className="tnum" data-testid="kq-weight">{b.q.weights[k]}%</b></td>
                  <td style={{ ...td, color: 'var(--text2)', whiteSpace: 'nowrap' }}>{lang === 'zh' ? Q_DEFS[k].srcZh : Q_DEFS[k].srcEn}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {open && <Breakdown key={`${open.name}-${b.period.from}`} b={b} r={open} act={act} onClose={() => setOpenName(null)} onData={onData} />}

      <div className="panel clip" style={{ overflowX: 'auto' }}>
        <div className="panel-head" style={{ justifyContent: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
          <span className="panel-title">{b.period.from} → {b.period.to}</span>
          <span style={sub} data-testid="kq-who">{ownOnly ? t('PM 只看自己这一行', 'A PM only sees their own row') : t('PD / BD / FW、Sales 看全部', 'PD / BD / FW and Sales see everyone')}</span>
        </div>
        {rows.length === 0 ? <div style={{ padding: 28, textAlign: 'center', color: 'var(--text2)', fontSize: 13 }} data-testid="kq-empty">{t('这个周期还没有可以算质量分的记录。', 'Nothing to score in this period yet.')}</div> : (
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1180 }} data-testid="kq-table">
            <thead>
              <tr>
                <th style={th}>PM</th>
                <th style={th}>{t('项目分值 / 区间', 'Project score / range')}</th>
                {Q_KEYS.map((k) => <th key={k} style={th}>{k === 'pmRounds' ? t('修改轮数 · 按原因', 'Revision rounds · by cause') : qName(k, lang)}</th>)}
                <th style={th}>{t('质量分', 'Quality score')}</th>
                <th style={th}>{t('晋级三条件', 'Promotion conditions')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => { const sugs = b.x98?.sugs?.[r.name] || []; const weak = (k: QKey) => (b.x98?.marks?.[r.name]?.includes(k) ? <span className="badge" data-testid="kq-weak-mark" data-key={k} title={t(`${b.quarter.replace('-', ' ')} 这一项低于短板线 ${b.x98?.weak}`, `Below the weak-item line ${b.x98?.weak} in ${b.quarter.replace('-', ' ')}`)} style={{ marginLeft: 6, background: '#fdecea', color: RED, fontWeight: 700 }}>{t('短板', 'Weak')}</span> : null); return (
                <React.Fragment key={r.name}>
                <tr data-testid="kq-row" data-name={r.name} data-total={r.total ?? ''} data-novice={r.novice ? '1' : '0'} style={{ cursor: 'pointer', background: openName === r.name ? 'var(--hover-bg)' : undefined }} onClick={() => setOpenName(openName === r.name ? null : r.name)}>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{b.x98?.profiles?.includes(r.name)
                    ? <button type="button" data-testid="kq-name" title={t('打开成长档案', 'Open the growth profile')} onClick={(e) => { e.stopPropagation(); setView({ name: 'profile', sub: `${r.name}#kpi` }); }}
                      style={{ background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 700, color: 'var(--navy900)', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}>{r.name}</button>
                    : <b>{r.name}</b>}
                    <div style={sub} data-testid="kq-level">{r.role === 'pm' || posLabel(r.level) ? (posLabel(r.level) || t('未设级别', 'Level not set')) : r.role}{r.novice ? t(' · 新人期', ' · induction') : ''}</div></td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }} data-testid="kq-points">{r.role !== 'pm' && !posLabel(r.level) ? <span style={sub}>—</span> : <><b className="tnum">{r.quarter.points}</b>
                    <div style={sub}>{r.quarter.lo === null ? (lang === 'zh' ? BAND_TEXT[r.quarter.band][0] : BAND_TEXT[r.quarter.band][1]) : `${r.quarter.lo} – ${r.quarter.hi} · ${lang === 'zh' ? BAND_TEXT[r.quarter.band][0] : BAND_TEXT[r.quarter.band][1]}`}</div></>}</td>
                  <td style={td} data-testid="kq-gate"><b className="tnum">{pctText(r.gate.pct)}</b>{weak('gate')}{r.gate.all ? <div style={sub}>{r.gate.hit} / {r.gate.all}</div> : null}</td>
                  <td style={td} data-testid="kq-pmrounds"><CauseBand r={r} />{weak('pmRounds')}{r.scores.pmRounds !== null ? <div style={sub}>{t(`PM 原因 ${r.rounds.avg} 轮 / 项目 → ${r.scores.pmRounds} 分`, `PM cause ${r.rounds.avg} per project → ${r.scores.pmRounds}`)}</div> : null}</td>
                  <td style={td} data-testid="kq-recover"><b className="tnum">{pctText(r.recover.pct)}</b>{weak('recover')}{r.recover.fee.total ? <div style={sub}>{r.recover.fee.confirmed} / {r.recover.fee.total}</div> : null}</td>
                  <td style={td} data-testid="kq-process"><b className="tnum">{pctText(r.process.pct)}</b>{weak('process')}{r.process.all ? <div style={sub}>{r.process.hit} / {r.process.all}</div> : null}</td>
                  <td style={td} data-testid="kq-sz"><b className="tnum">{r.sz.avg === null ? '—' : r.sz.avg}</b>{weak('sz')}{r.sz.avg !== null ? <div style={sub}>{t(`${r.sz.projects} 个项目`, `${r.sz.projects} project(s)`)}</div> : null}</td>
                  <td style={td}>{r.novice ? <span className="badge" data-testid="kq-total" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }}>{t('新人期不算', 'Not scored in induction')}</span>
                    : <b className="tnum" data-testid="kq-total" style={{ fontSize: 18, color: qColor(r.total, b.q) }}>{r.total ?? '—'}</b>}</td>
                  <td style={td}><PromoCell r={r} q={b.q} /></td>
                </tr>
                {sugs.length > 0 && (
                  <tr data-testid="kq-sug-row" data-name={r.name}>
                    <td colSpan={9} style={{ padding: '6px 12px 10px 12px', background: '#fffdf8' }}>
                      <SugList sugs={sugs} can={!!b.x98?.can?.includes(r.name)} self={r.name === b.me.name} admin={b.me.admin} onDone={onData} />
                    </td>
                  </tr>
                )}
                </React.Fragment>
              ); })}
            </tbody>
          </table>
        )}
      </div>

      {b.me.admin && (
        <div className="panel clip" data-testid="kq-firstpass">
          <div className="panel-head" style={{ justifyContent: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
            <span className="panel-title">{t('制作一次通过率（按月）', 'Production first-pass rate (monthly)')}</span>
            <span style={sub}>{t('= 内部查出错误数为 0 的出图次数 ÷ 出图总次数。只有 PD / BD（含 FW）看到；「制作失误」不进 PM 的质量分', '= outputs with 0 internal errors ÷ all outputs. PD / BD (incl. FW) only; production errors never count towards a PM’s quality score')}</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, padding: 14 }}>
            {b.firstPass.map((m) => (
              <div key={m.month} data-testid="kq-fp" data-month={m.month} data-pct={m.pct ?? ''} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: '8px 12px' }}>
                <div style={sub}>{monthText(m.month, lang)}</div>
                <div className="tnum" style={{ fontSize: 20, fontWeight: 700, color: 'var(--navy900)' }}>{pctText(m.pct)}</div>
                <div style={sub}>{m.outs ? t(`出图 ${m.outs} 次，${m.clean} 次没有错`, `${m.clean} of ${m.outs} outputs clean`) : t('没有出图', 'No outputs')}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      <div style={{ ...sub, lineHeight: 1.8, padding: '0 4px' }}>
        <div>· {t('确认节点 = 排期里标了冻结点的阶段；一个都没标的业务每个阶段都算。应完成日 = 原计划的结束日 + 客户设计变更 / 资料逾期顺延的天数；内部原因的延期算在 PM 头上。', 'A gate is a stage flagged as a freeze point; where a service has none flagged, every stage counts. Due = the baseline end date + days moved for client design changes / late materials; internally caused delays count against the PM.')}</div>
        <div>· {t('没有原因标记的老修改记录不计入「修改轮数（PM 原因）」；上线前就做完、或者上线前就该完成的阶段不计入闸门准时率。', 'Earlier revision records without a cause are not counted in “Revision rounds (PM cause)”; stages finished before go-live, or already due before go-live, are not counted in the gate rate.')}</div>
        <div>· {t('新人期不算质量分。系统只提示「三项满足」，不自动晋级，级别仍由 PD / BD 设。能力矩阵达标的标准在「成长与培训 → 培训管理 → 路径与评分表 → 晋级条件」里改。', 'No quality score during induction. The system only flags “all three met” — it never promotes automatically; PD / BD set levels. The matrix standard is edited under Growth & Training → Training admin → Paths & rubrics → Promotion.')}</div>
      </div>
    </div>
  );
}

/* PM(「PM 看自己的」开关打开后)在「PM 成长 → 我的 KPI」看到的:只有自己的质量分这一块。REQ-090:Sales 不再进来 */
export default function KpiLimited() {
  return <QualityBoard standalone />;
}
