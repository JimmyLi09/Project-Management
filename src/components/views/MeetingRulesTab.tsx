'use client';

/* ===== REQ-064 · 规则设置 ·「交接会议」=====
   PD / BD(含 FW)在这里定:
   · 每个业务的 3 次会议(M1 / M2 / M3)叫什么、什么时候开、谁参加、会后做什么、议程有哪几条;还可以给某个业务加会议种类;
   · 可选会议库(PM 在项目里按需加,不卡阶段);
   · 各业务的会议卡在第几个阶段前(0 = 不卡);
   · 哪些业务一起开一次会;简单项目 M1 和 M2 是否合并;提前几个工作日提醒;M1 在接单后几个工作日内。
   保存后对所有项目立即生效;已经记录的会议留着当时的议程,不跟着变。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import { useLang } from '@/lib/i18n';
import { SVC, svcColor, svcName } from '@/lib/templates';
import { bizName } from '@/lib/bizMap';
import {
  DEFAULT_GATES, DEFAULT_MEETING_RULES, FALLBACK_GATE, MEET_BIZ,
  type MeetingRules, type MeetingTpl, type TplGate,
} from '@/lib/meetings';
import { Icon } from '../ui';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
/* 比较两份规则是否一样:键的顺序不算(服务器清洗后键的顺序和出厂值不一样) */
const stable = (x: unknown): string => JSON.stringify(x, (_k, v) => (v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v as Record<string, unknown>).sort().map((k) => [k, (v as Record<string, unknown>)[k]])) : v));
const lbl: React.CSSProperties = { fontSize: 11.5, color: 'var(--text2)', marginBottom: 3 };
const cell: React.CSSProperties = { padding: '8px 12px', borderTop: '1px solid var(--row-line)', fontSize: 12.5, verticalAlign: 'middle' };

interface StageName { name: string; nameEn?: string }

export default function MeetingRulesTab() {
  const { me, meetingRules, refreshMeetingRules, setToast } = useStore();
  const { lang, t } = useLang();
  const isAdmin = me.role === 'director' || me.role === 'bd';
  const [draft, setDraft] = useState<MeetingRules>(() => clone(meetingRules));
  const [biz, setBiz] = useState<string>('persp');
  const [busy, setBusy] = useState(false);
  const [stages, setStages] = useState<Record<string, StageName[]>>({});

  /* 别人保存过 / 刚载入:没有改动时跟着最新的规则走 */
  const base = useMemo(() => stable(meetingRules), [meetingRules]);
  const [seenBase, setSeenBase] = useState(base);
  const dirty = stable(draft) !== seenBase;
  useEffect(() => {
    if (base === seenBase) return;
    if (!dirty) setDraft(clone(meetingRules));
    setSeenBase(base);
  }, [base]); // eslint-disable-line react-hooks/exhaustive-deps

  /* 各业务当前生效模板的阶段名(「卡在第几个阶段前」的下拉用) */
  useEffect(() => {
    let alive = true;
    Promise.all(Object.keys(SVC).map((svc) =>
      fetch(`/api/templates/stages?svc=${encodeURIComponent(svc)}`).then((r) => (r.ok ? r.json() : null)).then((j) => [svc, (j?.stages || []) as StageName[]] as const).catch(() => [svc, [] as StageName[]] as const),
    )).then((rows) => { if (alive) setStages(Object.fromEntries(rows)); });
    return () => { alive = false; };
  }, []);

  const patch = (up: Partial<MeetingRules>) => setDraft((d) => ({ ...d, ...up }));
  const patchSet = (b: string, f: (list: MeetingTpl[]) => MeetingTpl[]) => setDraft((d) => ({ ...d, sets: { ...d.sets, [b]: f(d.sets[b] || []) } }));
  const patchLib = (f: (list: MeetingTpl[]) => MeetingTpl[]) => setDraft((d) => ({ ...d, library: f(d.library) }));

  async function save() {
    setBusy(true);
    const r = await fetch('/api/meeting-rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rules: draft }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${j.error || t('保存失败', 'Save failed')}`); return; }
    setDraft(clone(j.rules as MeetingRules));
    setSeenBase(stable(j.rules));
    await refreshMeetingRules();
    setToast(t('会议规则已保存，所有项目立即生效', 'Meeting rules saved — they apply to all projects now'));
  }

  /* 分组:每个业务选「第几组」;同一组的业务默认一起开会 */
  const groupOf = (b: string) => Math.max(0, draft.groups.findIndex((g) => g.includes(b)));
  function setGroup(b: string, gi: number) {
    const groups = draft.groups.map((g) => g.filter((x) => x !== b));
    while (groups.length <= gi) groups.push([]);
    groups[gi].push(b);
    patch({ groups: groups.filter((g) => g.length) });
  }

  /* 把这个业务的 M1 / M2 套用到其他所有业务(M1、M2 各业务讲的一样,不用改 8 遍) */
  function copyM12() {
    const src = (draft.sets[biz] || []).filter((x) => x.key === 'M1' || x.key === 'M2');
    setDraft((d) => {
      const sets = { ...d.sets };
      for (const b of MEET_BIZ) {
        if (b === biz) continue;
        sets[b] = (sets[b] || []).map((x) => { const s = src.find((y) => y.key === x.key); return s ? clone(s) : x; });
      }
      return { ...d, sets };
    });
    setToast(t('M1、M2 已套用到所有业务（还没保存）', 'M1 and M2 copied to every business (not saved yet)'));
  }

  const gateVal = (svc: string) => draft.gates[svc] || DEFAULT_GATES[svc] || FALLBACK_GATE;   // REQ-078:存过的规则里没有的业务按出厂值
  const setGate = (svc: string, g: 'm12' | 'm3', v: number) => patch({ gates: { ...draft.gates, [svc]: { ...gateVal(svc), [g]: v } } });
  const stageLabel = (svc: string, n: number) => {
    const s = stages[svc]?.[n - 1];
    const nm = s ? (lang === 'zh' ? s.name : s.nameEn || s.name) : '';
    return t(`第 ${n} 个阶段前`, `Before stage ${n}`) + (nm ? ` · ${nm}` : '');
  };
  const stageCount = (svc: string) => Math.max(stages[svc]?.length || 0, gateVal(svc).m12, gateVal(svc).m3, 4);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }} data-testid="meet-rules">
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="panel-title" style={{ fontSize: 15 }}>{t('交接会议', 'Handover meetings')}</span>
          {dirty && <span className="badge" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('有改动没保存', 'Unsaved changes')}</span>}
          <div style={{ flex: 1 }} />
          {isAdmin && (
            <>
              <button className="btn-line sm" data-testid="mr-reset" onClick={() => setDraft(clone(DEFAULT_MEETING_RULES))}>{t('载入出厂默认', 'Load defaults')}</button>
              <button className="btn-line sm" disabled={!dirty} onClick={() => setDraft(clone(meetingRules))}>{t('放弃改动', 'Discard')}</button>
              <button className="btn-navy sm" data-testid="mr-save" disabled={!dirty || busy} onClick={save}>{busy ? t('保存中…', 'Saving…') : t('保存', 'Save')}</button>
            </>
          )}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 8, lineHeight: 1.7 }}>
          {t('开始制作前开 3 次会：M1 Sales → PM 交接会、M2 PM → 深圳 启动会、M3 渲染 / 后期前 细节会。会议没有记录，它卡的那个阶段不能标「进行中 / 已完成」（PD / BD 可以破例，要写原因）。',
             'Three meetings before production: M1 Sales → PM handover, M2 PM → Shenzhen kick-off, M3 pre-render / post-production detail meeting. Until a meeting is recorded, the stage it gates cannot be set to “In progress / Done” (PD / BD can override with a reason).')}
          <br />
          {t('这里改的是模板：保存后所有项目里还没记录的会议立即按新模板显示；已经记录的会议保留当时的议程。上线前建的老项目只显示会议卡片，不拦阶段。',
             'These are templates: after saving, meetings not yet recorded follow the new template at once; recorded meetings keep the agenda they were held with. Projects created before go-live only show the cards — their stages are not blocked.')}
          {!isAdmin && <><br /><b>{t('只有总监 / BD 能改这里，你现在是只读。', 'Read-only — only the director / BD can change these rules.')}</b></>}
        </div>
      </div>

      {/* ---- 通用 ---- */}
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14, marginBottom: 10 }}>{t('通用设置', 'General')}</div>
        <div style={{ display: 'flex', gap: 26, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <input type="checkbox" data-testid="mr-merge" checked={draft.mergeM1M2} disabled={!isAdmin} onChange={(e) => patch({ mergeM1M2: e.target.checked })} />
            <span>{t('简单项目 M1 和 M2 合并成一次开', 'Simple projects: hold M1 and M2 as one meeting')}</span>
          </label>
          <div>
            <div style={lbl}>{t('阶段开始前几个工作日提醒「会议未开」', 'Remind “meeting not held” this many working days before the stage starts')}</div>
            <input className="in sm" type="number" min={0} max={60} style={{ width: 80 }} data-testid="mr-remind" disabled={!isAdmin}
              value={draft.remindDays} onChange={(e) => patch({ remindDays: Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))) })} />
          </div>
          <div>
            <div style={lbl}>{t('M1 在接单后几个工作日内', 'M1 within this many working days of the order')}</div>
            <input className="in sm" type="number" min={0} max={60} style={{ width: 80 }} data-testid="mr-m1days" disabled={!isAdmin}
              value={draft.m1Days} onChange={(e) => patch({ m1Days: Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))) })} />
          </div>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 8 }}>
          {t('「简单 / 复杂」由 PD / BD 在指派 PM 时定（REQ-067）；没定复杂度的项目按 3 次会议走。', '“Simple / complex” is set by PD / BD when assigning the PM (REQ-067); projects without a complexity use all three meetings.')}
        </div>
      </div>

      {/* ---- 一起开会的业务 ---- */}
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('哪些业务一起开会', 'Businesses that share a meeting')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 10px' }}>
          {t('只用于 M3 和自定义会议：同一组的业务，一个项目里默认开一次会就算都开了（比如效果图、动画、VR 讲的是一样的东西），项目里 PM 还可以按情况改。M1、M2 不分组，整个项目各开一次（M2 只讲深圳做的业务）。',
             'Only for M3 and custom meetings: businesses in the same group share one meeting per project by default (e.g. CGI, animation and VR cover the same things), and the PM can still regroup inside a project. M1 and M2 are not grouped — one each for the whole project (M2 covers the Shenzhen-made services only).')}
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          {MEET_BIZ.map((b) => (
            <div key={b} style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '7px 10px', display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12.5, fontWeight: 600 }}>{bizName(b, lang)}</span>
              <select className="in sm" data-testid={`mr-group-${b}`} disabled={!isAdmin} value={groupOf(b)} onChange={(e) => setGroup(b, Number(e.target.value))}>
                {Array.from({ length: MEET_BIZ.length }, (_, i) => <option key={i} value={i}>{t(`第 ${i + 1} 组`, `Group ${i + 1}`)}</option>)}
              </select>
            </div>
          ))}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 10 }} data-testid="mr-groups-text">
          {draft.groups.map((g, i) => `${t(`第 ${i + 1} 组：`, `Group ${i + 1}: `)}${g.map((b) => bizName(b, lang)).join(lang === 'zh' ? '、' : ', ')}`).join(lang === 'zh' ? '　|　' : '  |  ')}
        </div>
      </div>

      {/* ---- 卡在哪个阶段前 ---- */}
      <div className="panel clip">
        <div className="panel-head"><span className="panel-title">{t('会议卡在哪个阶段前', 'Which stage each meeting gates')}</span></div>
        <div style={{ padding: '10px 18px', fontSize: 11.5, color: 'var(--text2)', lineHeight: 1.7 }}>
          {t('按各业务排期模板里「第几个阶段」算。M1、M2 没记录，这个阶段不能开始；M3 同理。新建业务时就定下来，之后在项目里插入 / 删除阶段不会错位；PD / BD 可以在项目排期页改某个项目卡的阶段。这里改了只影响以后新建的业务。',
             'Counted by stage position in each service’s schedule template. The stage cannot start until M1 and M2 (or M3) are recorded. The gated stage is pinned when a service is added, so inserting / deleting stages later does not shift it; PD / BD can change it per project on the schedule tab. Changes here affect services added from now on.')}
        </div>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: 'var(--hover-bg)' }}>
              <th style={{ ...cell, textAlign: 'left', borderTop: 'none' }}>{t('业务', 'Service')}</th>
              <th style={{ ...cell, textAlign: 'left', borderTop: 'none' }}>{t('M1、M2 卡在', 'M1 & M2 gate')}</th>
              <th style={{ ...cell, textAlign: 'left', borderTop: 'none' }}>{t('M3 卡在', 'M3 gates')}</th>
            </tr>
          </thead>
          <tbody>
            {Object.keys(SVC).map((svc) => (
              <tr key={svc}>
                <td style={cell}>
                  <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: svcColor(svc), marginRight: 7 }} />
                  <b>{svcName(svc, lang)}</b>
                  {!draft.gates[svc] && <span style={{ color: 'var(--text2)', marginLeft: 6, fontSize: 11 }}>{DEFAULT_GATES[svc] ? t('（出厂默认）', '(factory default)') : t('（通用默认）', '(generic default)')}</span>}
                </td>
                {(['m12', 'm3'] as const).map((g) => (
                  <td key={g} style={cell}>
                    <select className="in sm" style={{ maxWidth: 300 }} data-testid={`mr-gate-${svc}-${g}`} disabled={!isAdmin}
                      value={gateVal(svc)[g]} onChange={(e) => setGate(svc, g, Number(e.target.value))}>
                      <option value={0}>{t('不卡', 'Not gated')}</option>
                      {Array.from({ length: stageCount(svc) }, (_, i) => <option key={i + 1} value={i + 1}>{stageLabel(svc, i + 1)}</option>)}
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* ---- 各业务的会议模板 ---- */}
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <span className="panel-title" style={{ fontSize: 14 }}>{t('会议模板（按业务）', 'Meeting templates (per business)')}</span>
          <div style={{ flex: 1 }} />
          {isAdmin && <button className="btn-line sm" data-testid="mr-copy-m12" onClick={copyM12}>{t('把这里的 M1、M2 套用到所有业务', 'Copy this M1 & M2 to every business')}</button>}
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {MEET_BIZ.map((b) => (
            <button key={b} data-testid={`mr-biz-${b}`} className={biz === b ? 'btn-navy sm' : 'btn-line sm'} onClick={() => setBiz(b)}>{bizName(b, lang)}</button>
          ))}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {(draft.sets[biz] || []).map((tpl, ti) => (
            <TplEditor key={`${biz}-${tpl.key}`} tpl={tpl} fixed={['M1', 'M2', 'M3'].includes(tpl.key)} lib={false} disabled={!isAdmin}
              onChange={(up) => patchSet(biz, (list) => list.map((x, k) => (k === ti ? { ...x, ...up } : x)))}
              onRemove={() => patchSet(biz, (list) => list.filter((_, k) => k !== ti))} />
          ))}
        </div>
        {isAdmin && (
          <button className="btn-line sm" style={{ marginTop: 12 }} data-testid="mr-tpl-add"
            onClick={() => patchSet(biz, (list) => [...list, { key: `x${uid()}`, zh: '新会议', en: 'New meeting', whenZh: '', whenEn: '', whoZh: '', whoEn: '', outZh: '', outEn: '', gate: '', agenda: [{ id: `a${uid()}`, zh: '议程 1', en: 'Agenda item 1' }] }])}>
            <Icon name="plus" size={13} />{t(`给「${bizName(biz, 'zh')}」加一种会议`, `Add a meeting for ${bizName(biz, 'en')}`)}
          </button>
        )}
      </div>

      {/* ---- 可选会议库 ---- */}
      <div className="panel" style={{ padding: '14px 18px' }}>
        <div className="panel-title" style={{ fontSize: 14 }}>{t('可选会议库', 'Optional meeting library')}</div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', margin: '4px 0 12px' }}>
          {t('PM 在项目排期页「从会议库添加」里选，按需加；不卡阶段。', 'PMs pick from here with “Add from library” on a project’s schedule tab, as needed; these never gate a stage.')}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {draft.library.map((tpl, ti) => (
            <TplEditor key={tpl.key} tpl={tpl} fixed={false} lib disabled={!isAdmin}
              onChange={(up) => patchLib((list) => list.map((x, k) => (k === ti ? { ...x, ...up } : x)))}
              onRemove={() => patchLib((list) => list.filter((_, k) => k !== ti))} />
          ))}
        </div>
        {isAdmin && (
          <button className="btn-line sm" style={{ marginTop: 12 }} data-testid="mr-lib-add"
            onClick={() => patchLib((list) => [...list, { key: `lib-${uid()}`, zh: '新的可选会议', en: 'New optional meeting', whenZh: '', whenEn: '', whoZh: '', whoEn: '', outZh: '', outEn: '', gate: '', agenda: [{ id: `a${uid()}`, zh: '议程 1', en: 'Agenda item 1' }] }])}>
            <Icon name="plus" size={13} />{t('加一种可选会议', 'Add an optional meeting')}
          </button>
        )}
      </div>
    </div>
  );
}

/* 一种会议:名称 / 时间 / 参加 / 会后(中英各一份)+ 议程。M1 / M2 / M3 不能删、卡哪个阶段是固定的 */
function TplEditor({ tpl, fixed, lib, disabled, onChange, onRemove }: {
  tpl: MeetingTpl; fixed: boolean; lib: boolean; disabled: boolean;
  onChange: (up: Partial<MeetingTpl>) => void; onRemove: () => void;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const field = (zhKey: keyof MeetingTpl, enKey: keyof MeetingTpl, zh: string, en: string) => (
    <div style={{ display: 'grid', gridTemplateColumns: '88px 1fr 1fr', gap: 8, alignItems: 'center' }}>
      <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t(zh, en)}</span>
      <input className="in sm" disabled={disabled} placeholder="中文" data-testid={`mr-${String(zhKey)}`} value={String(tpl[zhKey] ?? '')} onChange={(e) => onChange({ [zhKey]: e.target.value } as Partial<MeetingTpl>)} />
      <input className="in sm" disabled={disabled} placeholder="English" data-testid={`mr-${String(enKey)}`} value={String(tpl[enKey] ?? '')} onChange={(e) => onChange({ [enKey]: e.target.value } as Partial<MeetingTpl>)} />
    </div>
  );
  const gateText = (g: TplGate) => (g === 'm12' ? t('卡第一个制作阶段（和 M1、M2 一样）', 'Gates the first production stage (like M1 & M2)') : g === 'm3' ? t('卡 M3 那个阶段', 'Gates the M3 stage') : t('不卡阶段', 'Does not gate a stage'));
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }} data-testid="mr-tpl" data-key={tpl.key}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: 'var(--hover-bg)', cursor: 'pointer' }} onClick={() => setOpen(!open)} data-testid="mr-tpl-head">
        {fixed && <span className="badge" style={{ background: 'var(--navy900)', color: '#fff' }}>{tpl.key}</span>}
        <b style={{ fontSize: 13.5 }}>{t(tpl.zh, tpl.en || tpl.zh)}</b>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t(`${tpl.agenda.length} 条议程`, `${tpl.agenda.length} agenda items`)} · {gateText(tpl.gate)}</span>
        {!lib && tpl.site && <span className="badge" data-testid="mr-tpl-site-badge" style={{ background: '#f0ebf7', color: '#6b4e9e' }}>{t('现场会 · 第三方也要开', 'Site meeting · third parties too')}</span>}
        <div style={{ flex: 1 }} />
        {!fixed && !disabled && (
          <button className="btn-line sm danger" data-testid="mr-tpl-del" onClick={(e) => { e.stopPropagation(); onRemove(); }}>{t('删除', 'Delete')}</button>
        )}
        <span style={{ fontSize: 12, color: 'var(--info)' }}>{open ? t('收起', 'Collapse') : t('展开编辑', 'Edit')}</span>
      </div>
      {open && (
        <div style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          {field('zh', 'en', '名称', 'Name')}
          {field('whenZh', 'whenEn', '时间', 'When')}
          {field('whoZh', 'whoEn', '参加', 'Who')}
          {field('outZh', 'outEn', '会后', 'Afterwards')}
          {!fixed && !lib && (
            <div style={{ display: 'grid', gridTemplateColumns: '88px 1fr', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('卡阶段', 'Gate')}</span>
              <select className="in sm" style={{ maxWidth: 360 }} disabled={disabled} data-testid="mr-tpl-gate" value={tpl.gate} onChange={(e) => onChange({ gate: e.target.value as TplGate })}>
                <option value="">{gateText('')}</option>
                <option value="m12">{gateText('m12')}</option>
                <option value="m3">{gateText('m3')}</option>
              </select>
            </div>
          )}
          {/* REQ-078:第三方做的业务要不要开这次会(M1 一律要开,M2 一律不开,所以这两个不给选) */}
          {!lib && tpl.key !== 'M1' && tpl.key !== 'M2' && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}>
              <input type="checkbox" disabled={disabled} data-testid="mr-tpl-site" checked={!!tpl.site} onChange={(e) => onChange({ site: e.target.checked })} />
              {t('现场会 · 第三方做的业务也要开、也卡阶段（不勾 = 第三方做的业务不用开）', 'Site meeting — third-party services must hold it too and it gates their stage (unticked = third parties skip it)')}
            </label>
          )}
          <div style={{ fontSize: 12, fontWeight: 600, marginTop: 6 }}>{t('议程（开会时逐条勾，全部勾完才能记录）', 'Agenda (ticked one by one in the meeting; all must be ticked to record it)')}</div>
          {tpl.agenda.map((a, ai) => (
            <div key={a.id} style={{ display: 'grid', gridTemplateColumns: '24px 1fr 1fr 34px', gap: 8, alignItems: 'center' }} data-testid="mr-agenda">
              <span style={{ fontSize: 12, color: 'var(--text2)', textAlign: 'right' }}>{ai + 1}</span>
              <input className="in sm" disabled={disabled} placeholder="中文" data-testid="mr-agenda-zh" value={a.zh}
                onChange={(e) => onChange({ agenda: tpl.agenda.map((x, k) => (k === ai ? { ...x, zh: e.target.value } : x)) })} />
              <input className="in sm" disabled={disabled} placeholder="English" data-testid="mr-agenda-en" value={a.en}
                onChange={(e) => onChange({ agenda: tpl.agenda.map((x, k) => (k === ai ? { ...x, en: e.target.value } : x)) })} />
              {!disabled && (
                <button className="btn-line sm danger" style={{ padding: 0, width: 34, justifyContent: 'center' }} data-testid="mr-agenda-del" title={t('删掉这条', 'Remove')}
                  onClick={() => onChange({ agenda: tpl.agenda.filter((_, k) => k !== ai) })}>×</button>
              )}
            </div>
          ))}
          {!disabled && (
            <div>
              <button className="btn-line sm" data-testid="mr-agenda-add" onClick={() => onChange({ agenda: [...tpl.agenda, { id: `a${uid()}`, zh: '', en: '' }] })}>
                <Icon name="plus" size={13} />{t('加一条议程', 'Add an agenda item')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
