'use client';

/* ===== REQ-071 · 总览顶部「每月看的数」(只有 PD / BD,含 FW)=====
   前 3 个是 REQ-063 的(按时交付率、平均修改轮数、修改费回收率,和 KPI 看板「本月」同一个算法);
   后面跟着依赖的需求一个一个加:
   · 内部查出错误数(REQ-065):本月每次出图平均查出几处,旁边是上月;
   · 截止后插进来的修改(REQ-065):本月有几次「已发客户确认之后又来的意见,被记到下一轮」。
   · 延期天数(按原因)(REQ-066):本月记的延期记录,天数分 客户设计变更 / 资料逾期 / 内部。 */
import React, { useMemo } from 'react';
import { useStore } from './store';
import { useLang } from '@/lib/i18n';
import { companyCards, periodOf } from '@/lib/kpi';
import { monthStats, prevMonth } from '@/lib/revRounds';
import { monthDelays } from '@/lib/delays';
import { localDay } from '@/lib/localDate';
import { DelaySentence } from './Overdue075';

export default function MonthNumbers() {
  const { me, projects, kpiRules, since063, setView } = useStore();
  const { t } = useLang();
  const full = me.role === 'director' || me.role === 'bd';
  const month = localDay().slice(0, 7);
  const cards = useMemo(() => companyCards(projects, periodOf('month'), since063), [projects, since063]);
  const cur = useMemo(() => monthStats(projects, month), [projects, month]);
  const prev = useMemo(() => monthStats(projects, prevMonth(month)), [projects, month]);
  const dl = useMemo(() => monthDelays(projects, month), [projects, month]);
  const dlPrev = useMemo(() => monthDelays(projects, prevMonth(month)), [projects, month]);
  if (!full) return null;
  const tg = kpiRules.targets;
  const col = (v: number | null, good: boolean) => (v == null ? 'var(--text2)' : good ? 'var(--success)' : 'var(--danger)');
  const items: { key: string; title: string; value: string; color: string; sub: string }[] = [
    { key: 'onTime', title: t('按时交付率', 'On-time delivery'), value: cards.onTime.pct == null ? '—' : `${cards.onTime.pct}%`, color: col(cards.onTime.pct, (cards.onTime.pct ?? 0) >= tg.onTime),
      sub: cards.onTime.all ? t(`本月完工 ${cards.onTime.all} 个，${cards.onTime.hit} 个准时 · 目标 ≥ ${tg.onTime}%`, `${cards.onTime.all} finished, ${cards.onTime.hit} on time · target ≥ ${tg.onTime}%`) : t('本月没有完工的项目', 'Nothing finished this month') },
    { key: 'rounds', title: t('平均修改轮数', 'Avg revision rounds'), value: cards.rounds.avg == null ? '—' : cards.rounds.avg.toFixed(1), color: col(cards.rounds.avg, (cards.rounds.avg ?? 0) <= tg.rounds),
      sub: cards.rounds.pkgs ? t(`${cards.rounds.pkgs} 个服务包共 ${cards.rounds.sum} 轮 · 目标 ≤ ${tg.rounds}`, `${cards.rounds.pkgs} services, ${cards.rounds.sum} rounds · target ≤ ${tg.rounds}`) : t('本月没有可统计的服务包', 'No service to count this month') },
    { key: 'recover', title: t('修改费回收率', 'Revision fee recovery'), value: cards.recover.pct == null ? '—' : `${cards.recover.pct}%`, color: col(cards.recover.pct, (cards.recover.pct ?? 0) >= tg.recover),
      sub: cards.recover.total ? t(`应收费 ${cards.recover.total} 轮，已确认 ${cards.recover.confirmed} · 目标 ≥ ${tg.recover}%`, `${cards.recover.total} chargeable, ${cards.recover.confirmed} confirmed · target ≥ ${tg.recover}%`) : t('本月没有应收费的修改', 'No chargeable round this month') },
    { key: 'errors', title: t('内部查出错误数', 'Errors found internally'), value: cur.avgErrors == null ? '—' : t(`${cur.avgErrors} 处 / 次`, `${cur.avgErrors} / delivery`), color: 'var(--navy900)',
      sub: `${cur.outs ? t(`本月出图 ${cur.outs} 次，共 ${cur.errors} 处`, `${cur.outs} deliveries, ${cur.errors} errors this month`) : t('本月还没有出图的轮', 'No delivered round this month')} · ${t('上月', 'last month')} ${prev.avgErrors == null ? '—' : prev.avgErrors}` },
    { key: 'delay', title: t('延期天数（按原因）', 'Delay days (by reason)'), value: t(`${dl.total} 天`, `${dl.total} d`), color: dl.internal ? 'var(--danger)' : 'var(--navy900)',
      sub: `${t(`客户设计变更 ${dl.client} · 资料逾期 ${dl.material} · 内部 ${dl.internal}`, `client change ${dl.client} · late material ${dl.material} · internal ${dl.internal}`)} · ${t(`本月 ${dl.n} 条记录`, `${dl.n} record(s) this month`)} · ${t('上月', 'last month')} ${dlPrev.total}` },
    { key: 'late', title: t('截止后插进来的修改', 'Comments after the cut-off'), value: t(`${cur.late} 次`, String(cur.late)), color: cur.late ? 'var(--danger)' : 'var(--navy900)',
      sub: `${t('已发客户确认之后又来的意见，记到下一轮的次数', 'Comments that arrived after confirmation was sent and were deferred')} · ${t('上月', 'last month')} ${prev.late}` },
  ];
  return (
    <div className="panel" style={{ padding: '14px 18px', marginBottom: 20 }} data-testid="month-numbers">
      <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', marginBottom: 10, flexWrap: 'wrap' }}>
        <span className="panel-title" style={{ fontSize: 14 }}>{t('每月看的数', 'Numbers to watch each month')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`${month} · 只有 PD / BD 看到 · 每个人的明细在`, `${month} · PD / BD only · per-person detail on the`)} <button style={{ color: 'var(--info)', textDecoration: 'underline' }} onClick={() => setView({ name: 'kpi' })}>{t('KPI 看板', 'KPI board')}</button></span>
      </div>
      {/* REQ-075:上方一句延期原因(本月到目前 + 上月),点开看明细 */}
      <DelaySentence />
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        {items.map((x) => (
          <div key={x.key} data-testid={`mn-${x.key}`} style={{ border: '1px solid var(--row-line)', borderRadius: 10, padding: '10px 12px' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{x.title}</div>
            <div style={{ fontSize: 22, fontWeight: 700, color: x.color, margin: '2px 0' }} data-testid="mn-value">{x.value}</div>
            <div style={{ fontSize: 11, color: 'var(--text2)', lineHeight: 1.5 }} data-testid="mn-sub">{x.sub}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
