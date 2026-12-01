'use client';

/* ===== REQ-070 ·「已发」勾选(E1 启动邮件 / E4 大图前提醒 / E5 第 3 轮提醒)=====
   这三封是在邮箱里发的,平台不知道发没发 —— 发完在这里勾一下,记下谁、哪天勾的。KPI「流程执行」按期限内有没有勾来算。
   谁能勾:PD / BD、项目负责 PM、后备 PM(接口同样判)。勾错了可以取消。 */
import React from 'react';
import { useLang } from '@/lib/i18n';
import { useWho } from '../store';
import { localDay } from '@/lib/localDate';

export default function MailTick({ mail, tick, can, busy, onChange, hint }: {
  mail: 'E1' | 'E4' | 'E5'; tick?: { at: number; by: string } | null; can: boolean; busy?: boolean; onChange: (on: boolean) => void; hint?: string;
}) {
  const { t } = useLang();
  const who = useWho();
  const name = mail === 'E1' ? t('E1 启动邮件', 'E1 kick-off email') : mail === 'E4' ? t('E4 大图前提醒', 'E4 pre-final notice') : t('E5 第 3 轮提醒', 'E5 3rd-round notice');
  return (
    <label data-testid={`mail-tick-${mail}`} data-on={tick ? '1' : '0'} style={{ display: 'inline-flex', gap: 7, alignItems: 'center', fontSize: 12.5, cursor: can ? 'pointer' : 'default', flexWrap: 'wrap' }}>
      <input type="checkbox" checked={!!tick} disabled={!can || busy} data-testid="mail-tick-box" onChange={(e) => onChange(e.target.checked)} />
      <b style={{ color: tick ? '#0f6a48' : 'var(--navy900)' }}>{name} {t('已发', 'sent')}</b>
      <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="mail-tick-info">
        {tick ? `${who(tick.by)} · ${localDay(new Date(tick.at))}` : hint || t('发完在这里勾一下（KPI「流程执行」按它算）', 'Tick here once sent (counted in the KPI “process” indicator)')}
      </span>
    </label>
  );
}
