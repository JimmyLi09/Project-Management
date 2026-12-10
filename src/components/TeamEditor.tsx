'use client';

/* ===== REQ-067 · 复杂度 + 负责 PM + 后备 PM(只有 PD / BD,含 FW 看得到)=====
   项目里「负责 / 后备 PM」那一块和新建项目(PD / BD 建)共用。
   旁边显示 PM 负荷:级别、这个项目各业务的能力等级、在带的复杂项目、在带的项目总数、当后备的项目(接口 /api/team-load,只给 PD / BD)。
   4 种提示和服务端同一个函数(lib/team067 teamChecks):红 = 不能保存;黄 = 写原因后可以保存;只提醒 = 派项目限制没开。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from './store';
import { LEVELS, bizLabel } from '@/lib/train';
import { COMPLEXITIES, blocking, needsReason, teamChecks, type Complexity, type TeamCheck, type TeamRules } from '@/lib/team067';

export interface TeamValue { complexity: Complexity | ''; lead: string; backup: string; reason: string }
interface LoadPerson { name: string; role: string; pmLevel: string; levels: Record<string, number>; complex: number; total: number; backup: number; max: number }
interface LoadResp { gate: boolean; rules: TeamRules; bizs: string[]; people: LoadPerson[] }

const lvTag = (v: number, lang: 'zh' | 'en') => {
  const l = LEVELS[Math.max(0, Math.min(4, v))];
  return <span className="badge" style={{ background: l.bg, color: l.color, fontWeight: 600 }}>{lang === 'zh' ? l.zh : l.en}</span>;
};

/* 读 PM 负荷(pid 给了就不算这个项目本身) */
export function useTeamLoad(pid: string | undefined, svcs: string[]): LoadResp | null {
  const [d, setD] = useState<LoadResp | null>(null);
  const key = `${pid || ''}|${svcs.join(',')}`;
  useEffect(() => {
    let alive = true;
    fetch('/api/team-load', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid, svcs }) })
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (alive) setD(j); }).catch(() => { if (alive) setD(null); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return d;
}

/* allowNoLead:新建项目时可以先不选负责 PM(之后在项目里指派)—— 那时只要求选了复杂度 */
export function checksFor(load: LoadResp | null, v: TeamValue, svcs: string[], allowNoLead = false): TeamCheck[] {
  if (!load) return [];
  if (allowNoLead && !v.lead) return v.complexity ? [] : teamChecks({ complexity: undefined, lead: null, backup: null, svcs, gate: load.gate, leadComplex: 0, maxComplex: 1 }).filter((c) => c.kind === 'noComplexity');
  const who = (n: string) => (n ? load.people.find((x) => x.name === n) || { name: n, role: '', pmLevel: '', levels: {}, complex: 0, total: 0, backup: 0, max: 1 } : null);
  const L = who(v.lead), B = who(v.backup);
  return teamChecks({ complexity: v.complexity || undefined, lead: L, backup: B, svcs, gate: load.gate, leadComplex: L?.complex || 0, maxComplex: L?.max ?? 1 });
}
export const teamOk = (cs: TeamCheck[], v: TeamValue) => !blocking(cs).length && (!needsReason(cs) || !!v.reason.trim());

export default function TeamEditor({ svcs, pid, value, onChange, load, followers, allowNoLead = false }: {
  svcs: string[]; pid?: string; value: TeamValue; onChange: (v: TeamValue) => void; load: LoadResp | null;
  followers?: { name: string; mode: string }[]; allowNoLead?: boolean;
}) {
  const { lang, t } = useLang();
  const { posLabel } = useStore();
  /* REQ-085:职位的名字按职位清单(不只原来 4 个);上限还是按 REQ-067 的 5 格算,新加的职位落在「未设级别」那一格 */
  const levelName = (k: string) => posLabel(k) || t('未设级别', 'No level');
  const checks = useMemo(() => checksFor(load, value, svcs, allowNoLead), [load, value, svcs, allowNoLead]);
  const set = (k: Partial<TeamValue>) => onChange({ ...value, ...k });
  if (!load) return <div style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('读取中…', 'Loading…')}</div>;
  const people = load.people;
  const L = people.find((x) => x.name === value.lead);
  const lab: React.CSSProperties = { width: 96, flexShrink: 0, fontSize: 12, color: 'var(--text2)' };
  const row: React.CSSProperties = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '6px 0' };
  const on = { background: 'var(--navy900)', borderColor: 'var(--navy900)', color: '#fff' };
  const yellow = needsReason(checks);
  return (
    <div data-testid="team-editor" data-pid={pid || ''}>
      <div style={row}>
        <span style={lab}>{t('复杂度', 'Complexity')}</span>
        {COMPLEXITIES.map((c) => (
          <button key={c.key} className={`chip ${value.complexity === c.key ? 'active' : ''}`} style={value.complexity === c.key ? on : undefined}
            data-testid={`team-cx-${c.key}`} onClick={() => set({ complexity: c.key })}>{t(c.zh, c.en)}</button>
        ))}
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="team-def">{t(`复杂 = ${load.rules.defZh}（PD / BD 在规则设置里改）`, `Complex = ${load.rules.defEn} (PD / BD change this in Rules)`)}</span>
      </div>
      <div style={row}>
        <span style={lab}>{t('负责 PM', 'Lead PM')}</span>
        <select className="in sm" style={{ minWidth: 160 }} value={value.lead} onChange={(e) => set({ lead: e.target.value })} data-testid="team-lead">
          <option value="">{allowNoLead ? t('— 先不指派 —', '— assign later —') : t('— 选人 —', '— pick —')}</option>
          {people.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
          {value.lead && !L && <option value={value.lead}>{value.lead}</option>}
        </select>
        {L && load.bizs.map((b) => <span key={b} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 11.5 }}>{bizLabel(b, lang)} {lvTag(L.levels[b] || 0, lang)}</span>)}
        {L && <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{levelName(L.pmLevel)}</span>}
      </div>
      <div style={row}>
        <span style={lab}>{t('后备 PM', 'Backup PM')}{value.complexity === 'standard' || value.complexity === 'complex' ? ' *' : ''}</span>
        <select className="in sm" style={{ minWidth: 160 }} value={value.backup} onChange={(e) => set({ backup: e.target.value })} data-testid="team-backup">
          <option value="">{t('— 未指定 —', '— none —')}</option>
          {people.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}
          {value.backup && !people.some((x) => x.name === value.backup) && <option value={value.backup}>{value.backup}</option>}
        </select>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('每个业务至少「可协助」。后备 PM 能看到并操作这个项目的修改记录和排期（含交接会议），M1 交接会一起参加。', 'At least “Can assist” in every service. The backup PM can see and work on this project’s revisions and schedule (incl. handover meetings) and joins the M1 meeting.')}</span>
      </div>
      {followers && (
        <div style={row}>
          <span style={lab}>{t('跟项目成员', 'Shadow members')}</span>
          {followers.length ? followers.map((f) => <span key={f.name} className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text)' }} data-testid="team-follower">{f.name}{f.mode === 'assist' ? t(' · 协助', ' · assisting') : ''}</span>)
            : <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('没有', 'None')}</span>}
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('新人在下面「跟项目 / 协助」里加：能看项目、能参加会议，不能记修改意见。', 'Add trainees under “Shadow / assist” below: they can see the project and attend meetings, but cannot record revision comments.')}</span>
        </div>
      )}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '8px 0' }} data-testid="team-msgs">
        {checks.map((c, i) => (
          <div key={i} data-testid="team-msg" data-kind={c.kind} data-tone={c.tone}
            style={{ fontSize: 12.5, borderRadius: 8, padding: '7px 11px', color: c.tone === 'red' ? '#b91c1c' : '#8a5a08', background: c.tone === 'red' ? '#fde4e4' : c.tone === 'yellow' ? '#fbf0dc' : '#fdf7ee' }}>
            {c.tone === 'red' ? '✗' : '⚠'} {lang === 'zh' ? c.zh : c.en}
          </div>
        ))}
        {!checks.length && value.lead && value.complexity && (
          <div data-testid="team-ok" style={{ fontSize: 12.5, borderRadius: 8, padding: '7px 11px', color: '#0f6a48', background: '#e6f2ec' }}>
            ✓ {t(`可以保存：负责 ${value.lead}${value.backup ? ` · 后备 ${value.backup}` : ''}`, `Ready to save: lead ${value.lead}${value.backup ? ` · backup ${value.backup}` : ''}`)}
          </div>
        )}
        {yellow && (
          <input className="in sm" value={value.reason} onChange={(e) => set({ reason: e.target.value })} maxLength={300} data-testid="team-reason"
            placeholder={t('破例原因（必填）：例如 客户指定这位 PM', 'Reason for the exception (required), e.g. the client asked for this PM')} />
        )}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5, minWidth: 560 }} data-testid="team-load">
          <thead><tr style={{ color: 'var(--text2)', fontSize: 11.5, textAlign: 'left' }}>
            <th style={{ padding: '6px 8px' }}>{t('PM 现在的负荷', 'PM workload now')}</th>
            <th style={{ padding: '6px 8px' }}>{t('级别', 'Level')}</th>
            {load.bizs.map((b) => <th key={b} style={{ padding: '6px 8px' }}>{bizLabel(b, lang)}</th>)}
            <th style={{ padding: '6px 8px' }}>{t('在带的复杂项目', 'Complex projects led')}</th>
            <th style={{ padding: '6px 8px' }}>{t('在带的项目总数', 'Projects led')}</th>
            <th style={{ padding: '6px 8px' }}>{t('当后备', 'As backup')}</th>
          </tr></thead>
          <tbody>
            {people.filter((x) => x.role === 'pm').map((x) => (
              <tr key={x.name} data-testid="team-load-row" data-name={x.name} style={{ borderTop: '1px solid var(--row-line)', background: x.name === value.lead || x.name === value.backup ? 'var(--hover-bg)' : undefined }}>
                <td style={{ padding: '6px 8px', fontWeight: 600 }}>{x.name}</td>
                <td style={{ padding: '6px 8px' }}>{levelName(x.pmLevel)}</td>
                {load.bizs.map((b) => <td key={b} style={{ padding: '6px 8px' }}>{lvTag(x.levels[b] || 0, lang)}</td>)}
                <td style={{ padding: '6px 8px', color: x.complex >= x.max ? '#a8690b' : undefined }} data-testid="team-load-complex"><b>{x.complex}</b> / {x.max}</td>
                <td style={{ padding: '6px 8px' }} data-testid="team-load-total">{x.total}</td>
                <td style={{ padding: '6px 8px' }}>{x.backup}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
