'use client';

/* ===== REQ-070 ·「我的待办」里的几条 =====
   PM:收尾的项目还没填自评;PD / BD:还没填 JM 评分 / 深圳组长评分、有人晋级三条件都满足了(只提示,不自动晋级);
   Sales:上个季度还没给哪几位 PM 填反馈(表单就放在这里 —— KPI 看板对 Sales 的开关关着时也能填)。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { Ell, Icon } from '../ui';
import type { SalesFb, Todo070 } from '@/server/kpi070';
import { SalesFbForm } from './Kpi070';

export default function Kpi070Todos() {
  const { me, setView, openProject } = useStore();
  const { t } = useLang();
  const [todos, setTodos] = useState<Todo070[]>([]);
  const [mine, setMine] = useState<SalesFb[]>([]);
  const load = useCallback(async () => {
    const r = await fetch('/api/kpi-quality/todo').catch(() => null);
    if (r?.ok) setTodos(((await r.json()).todos || []) as Todo070[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!todos.length) return null;
  const fb = todos.find((x) => x.type === 'salesFb');
  const rest = todos.filter((x) => x.type !== 'salesFb');
  const text = (x: Todo070): [string, string] => {
    if (x.type === 'card.pm') return [t(`填项目结束自评 · ${x.project}`, `Fill in the project-end self-review · ${x.project}`), t('3 个问题，5 分钟；是下次月度一对一的材料，不计分', '3 questions, 5 minutes; material for the next monthly one-to-one, not scored')];
    if (x.type === 'card.jm') return [t(`填 JM 评分 · ${x.project}`, `Fill in the JM review · ${x.project}`), t('客户沟通 · 时间控制 · 按流程执行；季度评估会用', 'Client communication · time control · following the process; used in the quarterly review')];
    if (x.type === 'card.sz') return [t(`填深圳组长评分 · ${x.project}`, `Enter the Shenzhen team-lead scores · ${x.project}`), t('FW 收齐后按组填；进质量分「深圳组长评分」', 'Entered by FW, by group; counts towards the quality score')];
    return [t(`晋级三条件都满足：${(x.names || []).join('、')}`, `All three promotion conditions met: ${(x.names || []).join(', ')}`), t('积分、质量分、能力矩阵都达标。系统只提示，级别由 PD / BD 定', 'Points, quality score and competency matrix all met. This is only a prompt — PD / BD set the level')];
  };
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
      {fb && me.role === 'sales' && (
        <div style={{ marginBottom: 18 }} data-testid="kq-todo-fb" data-n={fb.n}>
          <SalesFbForm quarter={fb.quarter || ''} pms={fb.names || []} mine={mine} onDone={() => { setMine([]); load(); }} />
        </div>
      )}
    </>
  );
}
