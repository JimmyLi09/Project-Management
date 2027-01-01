'use client';

/* ===== REQ-108 · PM 的内容,工程师要不要做 =====
   PickTable108    「路径与评分表 › 工程师路径」页最上面的勾选表和改动记录。只有 PD / BD 拿得到数据(b.picks;别人是 null → 不画,接口 403)。
   PickedPanel108  一个工程师那里「PD 另外勾选的 PM 内容」:勾了的每一项和状态(还没做 / 进行中 / 通过)。
                   PM 的关、PM 的出关考核可以点开:本人在里面做,带教人、PD / BD 在里面看和签核(和 PM 做的时候是同一套页面)。
                   brief = 成长档案里那一块:只列每一项和状态。
   没做完只显示「还没做」,不挡工程师自己的关卡和转正(文档 2.2)。 */
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import type { PersonView, StageView } from '@/lib/train';
import { PICK_GROUPS, pickGroupName, pickStateName, picksOpen, type PickRow, type PickState } from '@/lib/picks108';
import type { PlaceView } from '@/lib/place093';
import { PlaceDetail, PlaceRows } from './Place093';
import { fmtDay, td, th, trainAct, type Bundle } from './shared';

const TONE: Record<PickState, [string, string]> = {
  todo: ['#f1efea', '#5b564c'], doing: ['#fbf0dc', '#8a5a00'], passed: ['#e6f2ec', '#0f6a48'], skipped: ['#f0eaf8', '#7A4FB5'], on: ['#e8eef7', '#1f3a66'],
};
const hint: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)' };

/* 开关:键盘、读屏都认得(role="switch") */
function Switch({ on, disabled, onClick, label, testid, k }: { on: boolean; disabled?: boolean; onClick: () => void; label: string; testid: string; k: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={onClick} data-testid={testid} data-key={k} data-on={on ? '1' : '0'}
      style={{ width: 40, height: 22, borderRadius: 11, border: 'none', padding: 0, flex: '0 0 auto', cursor: disabled ? 'wait' : 'pointer', position: 'relative',
        background: on ? 'var(--navy900)' : '#c9c4b8', transition: 'background .15s', opacity: disabled ? 0.6 : 1 }}>
      <span style={{ position: 'absolute', top: 2, left: on ? 20 : 2, width: 18, height: 18, borderRadius: 9, background: '#fff', transition: 'left .15s', boxShadow: '0 1px 2px rgba(0,0,0,.25)' }} />
    </button>
  );
}

export function PickTable108({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [busy, setBusy] = useState('');
  const [log, setLog] = useState(false);
  const [ask, setAsk] = useState(false);
  const p = b.picks;
  if (!p) return null;
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const run = async (body: Record<string, unknown>, ok: string) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setToast(ok);
    return true;
  };
  const flip = async (key: string, on: boolean, name: string) => {
    setBusy(key);
    await run({ op: 'pickSet', key, on }, on ? t(`已勾上:${name}`, `On: ${name}`) : t(`已取消:${name}`, `Off: ${name}`));
    setBusy('');
  };
  const isDefault = p.items.every((x) => x.on === x.def);
  return (
    <div className="panel clip" data-testid="pick-table" data-n={p.items.length} data-on={p.nOn} data-default={isDefault ? '1' : '0'}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{t('PM 的内容,工程师要不要做', 'PM content — should engineers do it?')}</span>
        <span className="badge" style={{ background: '#e8eef7', color: '#1f3a66' }} data-testid="pick-count">{t(`开着 ${p.nOn} / ${p.items.length} 项`, `${p.nOn} of ${p.items.length} on`)}</span>
        <span style={{ flex: 1 }} />
        <button className="btn-line sm" data-testid="pick-log-open" onClick={() => setLog(!log)}>{log ? t('收起改动记录', 'Hide the change log') : t(`改动记录(${p.log.length})`, `Change log (${p.log.length})`)}</button>
        {!isDefault && <button className="btn-line sm" data-testid="pick-reset" onClick={() => setAsk(true)}>↺ {t('恢复出厂', 'Restore defaults')}</button>}
      </div>
      <div style={{ padding: '8px 18px 10px', ...hint, lineHeight: 1.6 }} data-testid="pick-note">
        {t(`这张表对所有工程师一样(现在工程师线上 ${p.engineers} 人)。勾上的项出现在每个工程师成长路径的「PD 另外勾选的 PM 内容」和成长档案里,评分方式和 PM 做的时候一样;没做完只显示「还没做」,不挡工程师自己的关卡和转正。取消勾选:做过的记录保留,还没做的不再显示;重新勾上,以前做过的直接算数。只给某一个人加内容,用「额外培训内容」或者直接给他开模块。`,
          `This table is the same for every engineer (${p.engineers} on the engineer line now). Items switched on appear under “PM content added by PD” in each engineer’s path and in their growth profile, scored the same way as for PMs; an unfinished item only shows “Not done yet” and never blocks the engineer’s own stages or confirmation. Switching an item off keeps what was done and hides what was not; switching it back on counts earlier work. To add content for one person only, use “Extra training content” or open a module for them.`)}
      </div>
      {ask && (
        <div style={{ padding: '10px 18px', background: '#fdf3dc', color: '#8a5a00', fontSize: 12.5, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid="pick-reset-ask">
          <span style={{ flex: '1 1 240px' }}>{t('回到出厂的勾选:只开「关 1 · SOP 基础认知」「M0 五问汇报 + 四问授权」两项。已经做了的记录都保留;每一项的改动都会记下来。', 'Back to the default ticks: only “Stage 1 · SOP foundations” and “M0” stay on. Everything already done is kept, and each change is logged.')}</span>
          <button className="btn-navy sm" data-testid="pick-reset-ok" onClick={async () => { if (await run({ op: 'pickReset' }, t('已恢复出厂', 'Defaults restored'))) setAsk(false); }}>{t('恢复出厂', 'Restore defaults')}</button>
          <button className="btn-line sm" onClick={() => setAsk(false)}>{t('取消', 'Cancel')}</button>
        </div>
      )}
      {log && (
        <div style={{ borderTop: '1px solid var(--row-line)' }} data-testid="pick-log" data-n={p.log.length}>
          {p.log.length === 0
            ? <div style={{ padding: '12px 18px', ...hint }}>{t('还没有改过。', 'No changes yet.')}</div>
            : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr><th style={th}>{t('哪天', 'Date')}</th><th style={th}>{t('谁', 'Who')}</th><th style={th}>{t('哪一项', 'Item')}</th><th style={th}>{t('开还是关', 'On / off')}</th></tr></thead>
                  <tbody>
                    {p.log.map((x) => (
                      <tr key={x.id} data-testid="pick-log-row" data-key={x.key} data-on={x.on ? '1' : '0'}>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDay(x.at)}</td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{x.by}</td>
                        <td style={td}>{L(x.zh, x.en)}</td>
                        <td style={{ ...td, color: x.on ? '#0f6a48' : '#98342b', fontWeight: 600, whiteSpace: 'nowrap' }}>{x.on ? t('开', 'On') : t('关', 'Off')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
        </div>
      )}
      {PICK_GROUPS.map((g) => {
        const items = p.items.filter((x) => x.group === g.key);
        if (!items.length) return null;
        return (
          <div key={g.key} data-testid="pick-group" data-group={g.key} data-n={items.length}>
            <div style={{ padding: '7px 18px', fontSize: 12, fontWeight: 700, color: 'var(--text2)', background: '#faf9f6', borderTop: '1px solid var(--row-line)' }}>{L(g.zh, g.en)}</div>
            {items.map((x) => (
              <div key={x.key} data-testid="pick-item" data-key={x.key} data-on={x.on ? '1' : '0'} data-def={x.def ? '1' : '0'}
                style={{ padding: '9px 18px', borderTop: '1px solid var(--row-line)', display: 'flex', gap: '6px 12px', alignItems: 'center', flexWrap: 'wrap' }}>
                <Switch on={x.on} disabled={busy === x.key} label={L(x.zh, x.en)} testid="pick-sw" k={x.key} onClick={() => flip(x.key, !x.on, L(x.zh, x.en))} />
                <span style={{ flex: '1 1 220px', minWidth: 0, fontSize: 13, fontWeight: 600, color: 'var(--navy900)' }} data-testid="pick-name">
                  {L(x.zh, x.en)}
                  {x.def && <span className="badge" style={{ marginLeft: 6, background: '#f1efea', color: '#5b564c', fontWeight: 400 }}>{t('出厂开', 'On by default')}</span>}
                </span>
                <span style={{ flex: '2 1 260px', minWidth: 0, fontSize: 12, color: 'var(--text2)' }} data-testid="pick-eff">
                  {t('勾上以后:', 'When on: ')}{L(x.effZh, x.effEn)}
                  {x.tipZh && <span style={{ display: 'block', color: '#8a5a00', marginTop: 2 }} data-testid="pick-tip">💡 {L(x.tipZh, x.tipEn || '')}</span>}
                </span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/* v           这个人的 PersonView(职位级别在工程师线上;picks.rows = 勾了的每一项)
   self        本人在看(能做);不是本人 = 带教人、PD / BD(看、签核)
   renderStage 点开一关时画什么(PM 的那一套关卡详情,由调用的页面传进来);exit 同理(PM 的出关考核那一块)
   brief       成长档案里那一块:只列状态,不展开;onGo = 点「去关卡里看」 */
export function PickedPanel108({ v, self, renderStage, exit, brief, onGo }: {
  v: PersonView; self: boolean; renderStage?: (s: StageView) => React.ReactNode; exit?: React.ReactNode; brief?: boolean; onGo?: () => void;
}) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState<string | null>(null);
  const rows = v.picks?.rows || [];
  if (!rows.length) return null;
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const left = picksOpen(rows);
  const where = (r: PickRow): string => {
    if (r.kind === 'place') return t('在关 E0 里做(定级结果要等它做完,或者 PD / BD 写原因跳过)', 'Done inside Stage E0 (the placement waits for it, unless PD / BD skip it with a reason)');
    if (r.kind === 'mod') return self ? t('在「我的管理模块」里做', 'Done under “My management modules”') : t('在下面的管理模块里看、打分', 'Reviewed and scored in the management modules below');
    return '';
  };
  const canOpen = (r: PickRow) => !brief && ((r.kind === 'stage' && !!renderStage && v.stages.some((s) => s.key === r.ref)) || (r.kind === 'exit' && !!exit));
  return (
    <div className="panel clip" data-testid={brief ? 'pf-picked' : 'picked-panel'} data-user={v.user} data-n={rows.length} data-left={left}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
        <span className="panel-title">{brief ? t('PD 勾选的 PM 内容', 'PM content ticked by PD') : t('PD 另外勾选的 PM 内容', 'PM content added by PD')}</span>
        <span className="badge" style={{ background: left ? TONE.doing[0] : TONE.passed[0], color: left ? TONE.doing[1] : TONE.passed[1] }} data-testid="picked-left">
          {left ? t(`${left} 项还没做完`, `${left} not finished`) : t('都做完了', 'All done')}
        </span>
        <span style={{ ...hint, flex: '1 1 240px' }}>{t('评分方式和 PM 做的时候一样。没做完只显示「还没做」,不挡工程师自己的关卡和转正。', 'Scored the same way as for PMs. An unfinished item only shows “Not done yet”; it never blocks the engineer’s own stages or confirmation.')}</span>
        {brief && onGo && <button className="btn-line sm" data-testid="pf-picked-go" onClick={onGo}>{self ? t('去关卡里做', 'Do them under Stages') : t('去关卡里看', 'See them under Stages')} →</button>}
      </div>
      {rows.map((r) => {
        const can = canOpen(r);
        const isOpen = open === r.key && can;
        const w = brief ? '' : where(r);
        return (
          <div key={r.key} data-testid="picked-row" data-key={r.key} data-kind={r.kind} data-state={r.state} style={{ borderTop: '1px solid var(--row-line)' }}>
            <div style={{ padding: '9px 18px', display: 'flex', gap: '4px 10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <span style={{ flex: '1 1 220px', minWidth: 0 }}>
                <b style={{ fontSize: 13, color: 'var(--navy900)' }} data-testid="picked-name">{L(r.zh, r.en)}</b>
                <span style={{ ...hint, marginLeft: 6 }}>{pickGroupName(r.group, lang)}</span>
                {!brief && <span style={{ display: 'block', ...hint, marginTop: 2 }}>{L(r.effZh, r.effEn)}{w ? ` · ${w}` : ''}</span>}
              </span>
              <span className="badge" data-testid="picked-state" style={{ background: TONE[r.state][0], color: TONE[r.state][1] }}>{r.state === 'passed' ? '✓ ' : ''}{pickStateName(r.state, lang)}</span>
              {can && <button className="btn-line sm" data-testid="picked-open" data-key={r.key} onClick={() => setOpen(isOpen ? null : r.key)}>{isOpen ? t('收起', 'Close') : self && r.state !== 'passed' ? t('去做', 'Open') : t('看', 'View')}</button>}
            </div>
            {isOpen && (
              <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }} data-testid="picked-detail" data-key={r.key}>
                {r.kind === 'stage' ? renderStage!(v.stages.find((s) => s.key === r.ref)!) : exit}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* 工程师的关 E0 里多出来的那两步(勾选表「入职定级」那一组:SOP 基础摸底测验、管理案例题)。
   本人:在这里做;带教人、PD / BD:看结果、给案例题打分,PD / BD 可以写原因跳过。做完(或跳过)以后才能填定级结果 —— 接口也查。 */
export function E0Extra108({ pv, b, onData, self }: { pv: PlaceView; b: Bundle; onData: (b: Bundle) => void; self: boolean }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data);
    return true;
  };
  return (
    <div data-testid="eng-e0-extra" data-user={pv.user} data-status={pv.status} style={{ borderTop: '1px solid var(--row-line)', padding: '10px 16px 4px' }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#1f3a66' }}>{t('PD 另外勾选的(PM 的内容)', 'Added by PD (PM content)')}</div>
      <div style={{ ...hint, marginTop: 2, marginBottom: 4 }}>
        {pv.status === 'open'
          ? t('下面这几步做完(或者 PD / BD 写原因跳过)以后,才能填定级结果。', 'The placement can be recorded once the steps below are done (or PD / BD skip them with a reason).')
          : t('定级结果已经填了,下面是当时的结果。', 'The placement has been recorded; these are the results from then.')}
      </div>
      {self ? <PlaceRows pv={pv} b={b} onData={onData} /> : <PlaceDetail pv={pv} b={b} run={run} />}
    </div>
  );
}
