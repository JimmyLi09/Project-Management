'use client';

/* ===== REQ-091 · 出关考核前提里「管理模块」那一条:算满足 / 按实际算 =====
   JM 12/23:升级前已经通过原来 3 个必修模块的人默认算满足(出关考核的状态和升级前一样),PD / FW 可以改。
   单独一个文件:出关考核那一块(Exit068.tsx)要用它,而 PersonMods091.tsx 又要用 Exit068.tsx 里的评分表,分开放不会互相引用。 */
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import type { ModWaive } from '@/lib/mods091';
import { fmtDay, type Bundle } from './shared';

type Run = (b: Record<string, unknown>) => Promise<boolean>;

/* 出关考核前提里「管理模块」那一条:是不是被 PD / BD 定成「算满足」。
   谁都看得到现在是哪种(学员、带教人看到一句说明);只有 PD / BD(含 FW)能改,要写原因,每次留记录。 */
export function WaiveLine({ user, waive, met, b, run }: { user: string; waive: ModWaive | null; met: boolean; b: Bundle; run: Run }) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const admin = b.me.admin;
  const on = waive?.mode === 'met';
  if (!admin && !on) return null;
  const log = admin ? b.waiveLog.filter((r) => r.user === user) : [];
  const to = on ? 'actual' : 'met';
  return (
    <div style={{ padding: '8px 18px', borderTop: '1px solid var(--row-line)', fontSize: 12, color: 'var(--text2)' }} data-testid="waive-line" data-mode={on ? 'met' : 'actual'}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span data-testid="waive-text">
          {on
            ? (waive!.auto
              ? t('管理模块这一条:升级前已经通过原来的 3 个必修模块,算满足(PD / BD 可以改成按实际算)。', 'Management modules: this person had passed the 3 former compulsory modules before the upgrade, so the item counts as met (PD / BD can switch it to actual results).')
              : t(`管理模块这一条:${waive!.by} 在 ${fmtDay(waive!.at)} 定为算满足 —— ${waive!.reason}`, `Management modules: counted as met by ${waive!.by} on ${fmtDay(waive!.at)} — ${waive!.reason}`))
            : waive
              ? t(`管理模块这一条:按实际算(${waive.by} 在 ${fmtDay(waive.at)} 改的 —— ${waive.reason})`, `Management modules: by actual results (set by ${waive.by} on ${fmtDay(waive.at)} — ${waive.reason})`)
              : t('管理模块这一条:按实际算(M0、M3、M5、M7 都要过关)。', 'Management modules: by actual results (M0, M3, M5 and M7 must all be passed).')}
        </span>
        <div style={{ flex: 1 }} />
        {admin && !open && (on || !met) && <button className="btn-line sm" data-testid="waive-open" onClick={() => setOpen(true)}>{on ? t('改成按实际算', 'Switch to actual results') : t('改成算满足', 'Count as met')}</button>}
      </div>
      {admin && open && (
        <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="waive-form">
          <input className="in sm" style={{ flex: 1, minWidth: 240 }} value={reason} data-testid="waive-reason" onChange={(e) => setReason(e.target.value)} placeholder={t('原因(必填)', 'Reason (required)')} />
          <button className="btn-navy sm" disabled={reason.trim().length < 2} data-testid="waive-save" onClick={async () => { if (await run({ op: 'modWaive', user, mode: to, reason: reason.trim() })) { setOpen(false); setReason(''); } }}>{to === 'met' ? t('定为算满足', 'Count as met') : t('改成按实际算', 'Switch to actual results')}</button>
          <button className="btn-line sm" onClick={() => setOpen(false)}>{t('取消', 'Cancel')}</button>
        </div>
      )}
      {log.length > 0 && (
        <details style={{ marginTop: 6 }} data-testid="waive-log">
          <summary style={{ cursor: 'pointer' }}>{t(`修改记录(${log.length})`, `Change log (${log.length})`)}</summary>
          {log.map((r) => (
            <div key={r.id} data-testid="waive-log-row" style={{ padding: '2px 0' }}>
              {fmtDay(r.at)} · {r.auto ? t('升级时系统自动', 'System, at the upgrade') : r.by} · <b style={{ color: 'var(--text)' }}>{r.mode === 'met' ? t('算满足', 'Counted as met') : t('按实际算', 'By actual results')}</b> · {r.auto ? t('升级前已通过原来的 3 个必修模块', 'Passed the 3 former compulsory modules before the upgrade') : r.reason}
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
