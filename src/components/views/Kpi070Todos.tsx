'use client';

/* ===== REQ-070 ·「我的待办」里的几条 =====
   PM:收尾的项目还没填自评;PD / BD:还没填 JM 评分 / 深圳组长评分、有人晋级三条件都满足了(只提示,不自动晋级);
   Sales:季度反馈。
   REQ-090(JM 1222):Sales 不再进 KPI 看板,季度反馈只在这里填 —— 上个季度还有没填的就提醒(带数字),
   点开直接是反馈表;填过的打 ✓、可以再改;只读得回自己填过的(/api/kpi-quality/sales-fb),看不到任何分数。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { Ell, Icon } from '../ui';
import type { SalesFb, Todo070 } from '@/server/kpi070';
import { SalesFbForm, quarterText } from './Kpi070';

interface Own { quarters: string[]; pms: string[]; mine: SalesFb[] }

export default function Kpi070Todos() {
  const { me, setView, openProject } = useStore();
  const { lang, t } = useLang();
  const sales = me.role === 'sales';
  const [todos, setTodos] = useState<Todo070[]>([]);
  const [own, setOwn] = useState<Own | null>(null);
  const [quarter, setQuarter] = useState('');
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    const r = await fetch('/api/kpi-quality/todo').catch(() => null);
    if (r?.ok) setTodos(((await r.json()).todos || []) as Todo070[]);
    if (!sales) return;
    const o = await fetch('/api/kpi-quality/sales-fb').catch(() => null);
    if (o?.ok) setOwn((await o.json()) as Own);
  }, [sales]);
  useEffect(() => { load(); }, [load]);
  const fb = todos.find((x) => x.type === 'salesFb');
  const rest = todos.filter((x) => x.type !== 'salesFb');
  /* 有提醒的那个季度默认打开;没有提醒时收着,点「查看 / 修改」再开 */
  const q = quarter || fb?.quarter || own?.quarters[0] || '';
  const shown = open || !!fb;
  if (!rest.length && !(sales && own && own.quarters.length)) return null;
  const text = (x: Todo070): [string, string] => {
    if (x.type === 'card.pm') return [t(`填项目结束自评 · ${x.project}`, `Fill in the project-end self-review · ${x.project}`), t('3 个问题，5 分钟；是下次月度一对一的材料，不计分', '3 questions, 5 minutes; material for the next monthly one-to-one, not scored')];
    if (x.type === 'card.jm') return [t(`填 JM 评分 · ${x.project}`, `Fill in the JM review · ${x.project}`), t('客户沟通 · 时间控制 · 按流程执行；季度评估会用', 'Client communication · time control · following the process; used in the quarterly review')];
    if (x.type === 'card.sz') return [t(`填深圳组长评分 · ${x.project}`, `Enter the Shenzhen team-lead scores · ${x.project}`), t('FW 收齐后按组填；进质量分「深圳组长评分」', 'Entered by FW, by group; counts towards the quality score')];
    return [t(`晋级三条件都满足：${(x.names || []).join('、')}`, `All three promotion conditions met: ${(x.names || []).join(', ')}`), t('积分、质量分、能力矩阵都达标。系统只提示，级别由 PD / BD 定', 'Points, quality score and competency matrix all met. This is only a prompt — PD / BD set the level')];
  };
  const doneIn = (qq: string) => (own ? own.pms.filter((n) => own.mine.some((x) => x.pm === n && x.quarter === qq)).length : 0);
  return (
    <>
      {rest.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 18, borderColor: '#f0d9a8' }} data-testid="kq-todos">
          <div className="panel-head" style={{ background: '#fbf3e6' }}>
            <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('KPI · 评分卡', 'KPI · scorecards')}
              <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }}>{rest.length}</span>
            </span>
          </div>
          {rest.map((x, i) => {
            const [title, subText] = text(x);
            return (
              <div key={i} className="row-hover" data-testid="kq-todo" data-type={x.type} data-pid={x.pid || ''}
                style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 20px', borderTop: '1px solid var(--row-line)', cursor: 'pointer' }}
                onClick={() => (x.pid ? openProject(x.pid) : setView({ name: 'kpi' }))}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Ell style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }}>{title}</Ell>
                  <div style={{ fontSize: 11.5, color: 'var(--text2)' }}>{subText}</div>
                </div>
                <Icon name="back" size={15} style={{ transform: 'rotate(180deg)', color: 'var(--text2)' }} />
              </div>
            );
          })}
        </div>
      )}
      {sales && own && own.quarters.length > 0 && (
        <div className="panel clip" style={{ marginBottom: 18, borderColor: fb ? '#f0d9a8' : undefined }} data-testid="kq-todo-fb" data-n={fb?.n || 0}>
          <div className="panel-head" style={{ background: fb ? '#fbf3e6' : undefined, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="panel-title"><Icon name="flag" style={{ color: 'var(--bronze)' }} />{t('季度反馈（给 PM）', 'Quarterly feedback (for PMs)')}
              {fb ? <span className="badge" style={{ background: 'var(--bronze)', color: '#fff', marginLeft: 6 }} data-testid="kq-fb-left">{fb.n}</span> : null}
            </span>
            <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1, minWidth: 180 }} data-testid="kq-fb-note">
              {fb
                ? t(`${quarterText(fb.quarter || '', 'zh')} 还有 ${fb.n} 位 PM 没填：${(fb.names || []).join('、')}`, `${quarterText(fb.quarter || '', 'en')}: ${fb.n} PM(s) still to do — ${(fb.names || []).join(', ')}`)
                : t(`${quarterText(q, 'zh')} 已填 ${doneIn(q)} / ${own.pms.length} 位。这里只有你自己填的；不显示任何分数。`, `${quarterText(q, 'en')}: ${doneIn(q)} of ${own.pms.length} done. Only your own entries are shown here; no scores.`)}
            </span>
            {!fb && (
              <button type="button" className="chip" data-testid="kq-fb-open" onClick={() => setOpen(!open)}>{open ? t('收起', 'Hide') : t('查看 / 修改', 'View / edit')}</button>
            )}
          </div>
          {shown && (
            <div style={{ padding: '10px 12px 12px' }}>
              {own.quarters.length > 1 && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '0 6px 10px' }}>
                  {own.quarters.map((qq) => (
                    <button key={qq} type="button" className={`chip ${q === qq ? 'active' : ''}`} data-testid="kq-fb-quarter" data-quarter={qq} onClick={() => setQuarter(qq)}>
                      {quarterText(qq, lang)} · {doneIn(qq)} / {own.pms.length}
                    </button>
                  ))}
                </div>
              )}
              <SalesFbForm key={q} quarter={q} pms={own.pms} mine={own.mine} onDone={load} />
            </div>
          )}
        </div>
      )}
    </>
  );
}
