'use client';

/* ===== REQ-106 · 工程师能力矩阵(人 × 技术方向) =====
   「培训管理 › 能力矩阵」里的「工程师」子页,只有 PD / BD(含 FW)看得到整张(接口 403)。
   行 = 职位级别在工程师线上的人;列 = 没有停用的技术方向;另有职位级别、带教人、晋级条件。
   操作和 PM 的能力矩阵一个做法:点一格 → 6 个动作明细(带教人、PD / BD 点)+ 升级建议(不自动改级别)+ 手动改级别(必须写原因)+ 记录;
   「初始化」一次填多格;「管理技术方向」加 / 改名 / 停用;「编辑动作」改 6 个动作的文字和升级建议的条件。
   另:EngRow —— 一个人的那一行,放在成长档案里(本人只读;带教人、PD / BD 可以点动作)。 */
import React, { useCallback, useEffect, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { LEVELS, lvName } from '@/lib/train';
import { ACT_TEXT_MAX, hasActs, type SkillRules } from '@/lib/skill081';
import {
  DEFAULT_ENG_RULES, DIR_NAME_EN_MAX, DIR_NAME_MAX, ENG_ACT_N, ENG_DIR_MAX, ENG_LEVEL_HOW, activeDirs, dirLabel, engCount, engSourceName, oldPmText,
  type EngDir, type EngLogRow, type OldPmLevel,
} from '@/lib/eng106';
import { crossesLine, lineChangeAsk, posName, sideOf } from '@/lib/pos085';
import { ActsPanel, type ActFn, type ActsData } from '../../Skill081';
import { LvBadge, PosOptions, td, th, trainAct, type Bundle, type MatrixRow } from './shared';

export interface EngData extends ActsData {
  dirs: EngDir[];
  people: Record<string, ActsData['people'][string] & { pmLevel: string; mentor: string; position: string; old: OldPmLevel[] }>;
  log: EngLogRow[];
}

/* 读 /api/eng-matrix(who 不传 = 整张,只有 PD / BD;传名字 = 这个人的一行)、发操作 */
export function useEng(who?: string) {
  const [data, setData] = useState<EngData | null>(null);
  const [denied, setDenied] = useState(false);
  const url = `/api/eng-matrix${who ? `?user=${encodeURIComponent(who)}` : ''}`;
  const load = useCallback(async () => {
    try {
      const r = await fetch(url);
      if (r.ok) { setData(await r.json()); setDenied(false); } else { setData(null); setDenied(r.status === 403); }
    } catch { /* 拿不到就不显示 */ }
  }, [url]);
  useEffect(() => { load(); }, [load]);
  const act: ActFn = useCallback(async (body) => {
    try {
      const r = await fetch('/api/eng-matrix', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, view: who || 'all' }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) return { ok: false, error: j.error || `HTTP ${r.status}` };
      if (j.people) setData(j as EngData);
      return { ok: true };
    } catch (e) { return { ok: false, error: (e as Error).message }; }
  }, [who]);
  return { data, act, reload: load, denied };
}
type Eng = ReturnType<typeof useEng>;

const RULES_HINT: [string, string] = ['规则（PD / BD 可在工程师能力矩阵的「编辑动作」里改）：', 'Rules (PD / BD can edit them under “Edit actions” in the engineer matrix): '];

/* 格子下面的小字:有申请 / 有建议 / 有明细 */
function CellNote({ c }: { c: ActsData['people'][string]['cells'][string] | undefined }) {
  const { lang, t } = useLang();
  if (!c) return null;
  if (c.req) return <div data-testid="eng-cell-req" style={{ fontSize: 10.5, color: '#a8690b', marginTop: 2, whiteSpace: 'nowrap' }}>{t(`${c.req.by} 申请 ${lvName(c.req.to, 'zh')}`, `${c.req.by}: ${lvName(c.req.to, 'en')}?`)}</div>;
  if (c.suggest) return <div data-testid="eng-cell-suggest" style={{ fontSize: 10.5, color: '#0f6a48', marginTop: 2, whiteSpace: 'nowrap' }}>↑ {t('建议', 'Suggest')} {lvName(c.suggest, lang)}</div>;
  return hasActs(c.acts) ? <div data-testid="eng-cell-has" style={{ fontSize: 10.5, color: 'var(--text2)', marginTop: 2 }}>{t('有明细', 'details')}</div> : null;
}

/* 一格的级别变化记录 */
function LogList({ log }: { log: EngLogRow[] }) {
  const { lang, t } = useLang();
  return (
    <>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text2)', margin: '8px 0 4px' }}>{t('级别变化', 'Level changes')}</div>
      {log.length === 0 && <div style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="eng-log-empty">{t('还没有记录。', 'No changes yet.')}</div>}
      {log.map((r) => (
        <div key={r.id} data-testid="eng-log-row" data-source={r.source} style={{ fontSize: 12.5, padding: '5px 0', borderTop: '1px solid var(--row-line2)' }}>
          {new Date(r.at).toLocaleDateString()} · {lvName(r.from, lang)} → <b>{lvName(r.to, lang)}</b> · {engSourceName(r.source, lang)} · {r.by}
          {r.reason && <span style={{ color: 'var(--text2)' }}> · {t('原因:', 'Reason: ')}{r.reason}</span>}
        </div>
      ))}
    </>
  );
}

function CellModal({ eng, user, dir, onClose, onLevel }: { eng: Eng; user: string; dir: string; onClose: () => void; onLevel: () => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const data = eng.data!;
  const p = data.people[user];
  const cur = p?.levels[dir] || 0;
  const [lv, setLv] = useState(cur);
  const [reason, setReason] = useState('');
  useEffect(() => { setLv(cur); }, [cur]);
  if (!p) return null;
  const label = dirLabel(data.dirs, dir, lang);
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 760, maxHeight: '86vh', overflow: 'auto' }} data-testid="eng-cell-modal" data-user={user} data-dir={dir}>
        <h2>{user} · {label} <LvBadge v={cur} /></h2>
        <div style={{ margin: '4px 0 12px', padding: '12px 14px', border: '1px solid var(--row-line)', borderRadius: 10 }} data-testid="eng-cell-acts">
          <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text2)', marginBottom: 8 }}>{t(`${data.rules.acts.length} 个动作 · 升级的依据`, `${data.rules.acts.length} actions · the basis for an upgrade`)}</div>
          <ActsPanel data={data} act={eng.act} user={user} biz={dir} field="dir" label={label} rulesHint={RULES_HINT} onLevel={onLevel} />
        </div>
        <LogList log={data.log.filter((r) => r.user === user && r.dir === dir)} />
        {data.me.admin && (
          <div style={{ marginTop: 14, borderTop: '1px solid var(--row-line)', paddingTop: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }} data-testid="eng-adjust">
            <span style={{ fontSize: 12.5, fontWeight: 700 }}>{t('手动调整', 'Manual change')}</span>
            <select className="in sm" style={{ width: 'auto' }} value={lv} onChange={(e) => setLv(Number(e.target.value))} data-testid="eng-adj-level">
              {LEVELS.map((l) => <option key={l.v} value={l.v}>{lang === 'zh' ? l.zh : l.en}</option>)}
            </select>
            <input className="in sm" style={{ flex: 1, minWidth: 200 }} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={t('原因(必填)', 'Reason (required)')} data-testid="eng-adj-reason" />
            <button className="btn-navy sm" disabled={!reason.trim() || lv === cur} data-testid="eng-adj-save" onClick={async () => {
              const r = await eng.act({ op: 'level', user, dir, level: lv, reason });
              if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
              setReason(''); onLevel(); setToast(t('级别已保存,记录里多了一条', 'Level saved — one more entry in the record'));
            }}>{t('保存', 'Save')}</button>
            {!reason.trim() && lv !== cur && <span style={{ fontSize: 11.5, color: '#98342b', flexBasis: '100%' }} data-testid="eng-adj-need">{t('要写原因才能保存。', 'A reason is required to save.')}</span>}
          </div>
        )}
        <div className="modal-actions"><button className="btn-line" data-testid="eng-cell-close" onClick={onClose}>{t('关闭', 'Close')}</button></div>
      </div>
    </div>
  );
}

/* 管理技术方向:加 / 改名 / 停用 / 启用(不能删:已有的级别和记录要留着) */
function DirsModal({ eng, onClose, onChange }: { eng: Eng; onClose: () => void; onChange: () => void }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const dirs = eng.data!.dirs;
  const [edit, setEdit] = useState<Record<string, { zh: string; en: string }>>({});
  const [zh, setZh] = useState('');
  const [en, setEn] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    const r = await eng.act(body);
    setBusy(false);
    if (!r.ok) { setToast(`⚠ ${r.error}`); return false; }
    setToast(ok); onChange(); return true;
  };
  const live = activeDirs(dirs).length;
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 640, maxHeight: '86vh', overflow: 'auto' }} data-testid="eng-dirs-modal">
        <h2>{t('管理技术方向', 'Manage technical directions')}</h2>
        <div className="msub">{t('停用的方向不再出现在矩阵、新的定级和成长路径里;已有的级别和记录都留着,重新启用就恢复。不能删除。晋级条件只数没有停用的方向。',
          'A disabled direction no longer appears in the matrix, new placements or growth paths; existing levels and records are kept and return when it is enabled again. Directions cannot be deleted. Promotion conditions count enabled directions only.')}</div>
        {dirs.map((x) => {
          const e = edit[x.key] || { zh: x.zh, en: x.en };
          const dirty = e.zh !== x.zh || e.en !== x.en;
          return (
            <div key={x.key} data-testid="eng-dir-row" data-dir={x.key} data-off={x.off ? '1' : '0'} style={{ display: 'flex', gap: 6, alignItems: 'center', padding: '7px 0', borderTop: '1px solid var(--row-line2)', flexWrap: 'wrap', opacity: x.off ? 0.7 : 1 }}>
              <input className="in sm" style={{ flex: '1 1 150px', minWidth: 0 }} value={e.zh} maxLength={DIR_NAME_MAX} data-testid="eng-dir-zh" onChange={(ev) => setEdit({ ...edit, [x.key]: { ...e, zh: ev.target.value } })} />
              <input className="in sm" style={{ flex: '1 1 150px', minWidth: 0 }} value={e.en} maxLength={DIR_NAME_EN_MAX} placeholder="English" data-testid="eng-dir-en" onChange={(ev) => setEdit({ ...edit, [x.key]: { ...e, en: ev.target.value } })} />
              {x.off && <span className="badge" style={{ background: '#f1efea', color: '#8A8478' }}>{t('已停用', 'Disabled')}</span>}
              <button className="btn-line sm" disabled={busy || !dirty || !e.zh.trim()} data-testid="eng-dir-save" onClick={async () => {
                if (await run({ op: 'dirRename', dir: x.key, zh: e.zh, en: e.en }, t('已改名', 'Renamed'))) setEdit(({ [x.key]: _, ...rest }) => rest);
              }}>{t('改名', 'Rename')}</button>
              <button className="btn-line sm" disabled={busy || (!x.off && live <= 1)} data-testid="eng-dir-off" title={!x.off && live <= 1 ? t('至少要留一个没有停用的技术方向', 'At least one direction must stay enabled') : undefined}
                onClick={() => {
                  if (!x.off && !window.confirm(t(`停用「${x.zh}」?这一列不再出现在矩阵里,也不再算进晋级条件;已有的级别和记录都留着,重新启用就恢复。`, `Disable “${x.en || x.zh}”? The column leaves the matrix and stops counting toward promotion; existing levels and records are kept and return when it is enabled again.`))) return;
                  run({ op: 'dirOff', dir: x.key, off: !x.off }, x.off ? t('已启用', 'Enabled') : t('已停用', 'Disabled'));
                }}>{x.off ? t('启用', 'Enable') : t('停用', 'Disable')}</button>
            </div>
          );
        })}
        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--row-line)', flexWrap: 'wrap' }} data-testid="eng-dir-add">
          <input className="in sm" style={{ flex: '1 1 150px', minWidth: 0 }} value={zh} maxLength={DIR_NAME_MAX} placeholder={t('新方向的名字,如「音响」', 'New direction, e.g. “Audio”')} data-testid="eng-dir-new-zh" onChange={(e) => setZh(e.target.value)} />
          <input className="in sm" style={{ flex: '1 1 150px', minWidth: 0 }} value={en} maxLength={DIR_NAME_EN_MAX} placeholder={t('English(可不填)', 'English (optional)')} data-testid="eng-dir-new-en" onChange={(e) => setEn(e.target.value)} />
          <button className="btn-navy sm" disabled={busy || !zh.trim() || dirs.length >= ENG_DIR_MAX} data-testid="eng-dir-new-go" onClick={async () => {
            if (await run({ op: 'dirAdd', zh, en }, t('已添加,所有人在这个方向上都是「未学」', 'Added — everyone starts at “Not started” in it'))) { setZh(''); setEn(''); }
          }}>＋ {t('添加', 'Add')}</button>
        </div>
        <div className="modal-actions"><button className="btn-line" data-testid="eng-dirs-close" onClick={onClose}>{t('关闭', 'Close')}</button></div>
      </div>
    </div>
  );
}

/* 编辑动作:6 个动作的文字(所有方向用同一份)、升级建议的条件 */
function RulesModal({ eng, onClose }: { eng: Eng; onClose: () => void }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const rules = eng.data!.rules;
  const [v, setV] = useState<SkillRules>(rules);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(v) !== JSON.stringify(rules);
  const num = (k: 'aware' | 'assist' | 'indepFull' | 'indepRest', min: number, max: number) => (
    <input type="number" min={min} max={max} className="in sm" style={{ width: 64 }} value={v[k]} data-testid={`eng-rule-${k}`} onChange={(e) => setV({ ...v, [k]: Math.round(Number(e.target.value) || 0) })} />
  );
  const setAct = (i: number, k: 'zh' | 'en', x: string) => setV({ ...v, acts: v.acts.map((a, j) => (j === i ? { ...a, [k]: x } : a)) });
  const row: React.CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5, marginTop: 6 };
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 760, maxHeight: '86vh', overflow: 'auto' }} data-testid="eng-rules-modal">
        <h2>{t('编辑动作', 'Edit actions')}</h2>
        <div className="msub">{t(`所有技术方向共用这 ${ENG_ACT_N} 个动作。动作的等级:0 未做过 / 1 看过 / 2 指导下做 / 3 独立做。达到下面的条件时系统给出「建议」,PD / BD 点「采纳」才改级别;「可带教」不出建议,由 PD / BD 指定。`,
          `All technical directions share these ${ENG_ACT_N} actions. Action levels: 0 never done / 1 watched / 2 with guidance / 3 on their own. When a condition below is met the system suggests a level; it changes only when PD / BD adopt it. “Can mentor” is never suggested — PD / BD set it.`)}</div>
        {v.acts.map((a, i) => (
          <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5, flexWrap: 'wrap' }}>
            <span className="tnum" style={{ width: 18, color: 'var(--text2)', fontSize: 12.5 }}>{i + 1}.</span>
            <input className="in sm" style={{ flex: '1 1 220px', minWidth: 0 }} value={a.zh} maxLength={ACT_TEXT_MAX} data-testid={`eng-act-zh-${i + 1}`} onChange={(e) => setAct(i, 'zh', e.target.value)} />
            <input className="in sm" style={{ flex: '1 1 220px', minWidth: 0 }} value={a.en} maxLength={ACT_TEXT_MAX * 2} placeholder="English" data-testid={`eng-act-en-${i + 1}`} onChange={(e) => setAct(i, 'en', e.target.value)} />
          </div>
        ))}
        <div style={{ ...row, marginTop: 14 }}>{t(`${ENG_ACT_N} 个动作都 ≥`, `All ${ENG_ACT_N} actions ≥`)} {num('aware', 1, 3)} → <b>{t('建议「了解」', 'suggest “Aware”')}</b></div>
        <div style={row}>{t(`${ENG_ACT_N} 个动作都 ≥`, `All ${ENG_ACT_N} actions ≥`)} {num('assist', 1, 3)} → <b>{t('建议「可协助」', 'suggest “Can assist”')}</b></div>
        <div style={row}>{t('至少', 'At least')} {num('indepFull', 1, ENG_ACT_N)} {t('个到 3(独立做),其余 ≥', 'at 3 (on their own) and the rest ≥')} {num('indepRest', 1, 3)} → <b>{t('建议「可独立」', 'suggest “Independent”')}</b></div>
        <div className="modal-actions">
          <button className="btn-line" disabled={busy} data-testid="eng-rules-default" onClick={() => setV(DEFAULT_ENG_RULES)}>{t('载入出厂默认', 'Load defaults')}</button>
          <button className="btn-line" data-testid="eng-rules-close" onClick={onClose}>{t('关闭', 'Close')}</button>
          <button className="btn-navy" disabled={busy || !dirty} data-testid="eng-rules-save" onClick={async () => {
            setBusy(true);
            const r = await eng.act({ op: 'rules', rules: v });
            setBusy(false);
            if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
            setToast(t('已保存', 'Saved')); onClose();
          }}>{t('保存', 'Save')}</button>
        </div>
      </div>
    </div>
  );
}

/* 矩阵下面:每一级的意思(附录 C)+ 6 个动作 */
export function EngLevelHow({ rules }: { rules: SkillRules }) {
  const { lang, t } = useLang();
  return (
    <div className="panel clip" data-testid="eng-how">
      <div className="panel-head"><span className="panel-title">{t('每一级的意思', 'What each level means')}</span><span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('所有技术方向都一样;级别名称和 PM 的能力矩阵一样', 'The same for every technical direction; level names match the PM matrix')}</span></div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>{t('级别', 'Level')}</th><th style={th}>{t('怎么到', 'How it is reached')}</th></tr></thead>
          <tbody>
            {ENG_LEVEL_HOW.map((x) => (
              <tr key={x.v} data-testid="eng-how-row" data-lv={x.v}><td style={{ ...td, whiteSpace: 'nowrap' }}><LvBadge v={x.v} small /></td><td style={{ ...td, whiteSpace: 'normal' }}>{lang === 'zh' ? x.zh : x.en}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ padding: '10px 16px', borderTop: '1px solid var(--row-line)', fontSize: 12.5 }} data-testid="eng-how-acts">
        <b style={{ color: 'var(--text2)' }}>{t(`每个方向 ${rules.acts.length} 个动作(带教人、PD / BD 逐个点):`, `${rules.acts.length} actions per direction (set one by one by the mentor or PD / BD):`)}</b>
        <ol style={{ margin: '6px 0 0', paddingLeft: 20, display: 'grid', gap: 3 }}>
          {rules.acts.map((a, i) => <li key={i} data-testid="eng-how-act">{lang === 'zh' ? a.zh : a.en || a.zh}</li>)}
        </ol>
      </div>
    </div>
  );
}

export default function EngMatrix({ b, onData, focus, onPromo, onAdd }: {
  b: Bundle; onData: (b: Bundle) => void; focus?: string;
  onPromo: (row: MatrixRow) => void; onAdd: () => void;
}) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const eng = useEng();
  const [cell, setCell] = useState<{ user: string; dir: string } | null>(null);
  const [init, setInit] = useState(false);
  const [grid, setGrid] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('');
  const [dirsOpen, setDirsOpen] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const data = eng.data;
  /* 待办跳过来(focus = 名字:方向):数据到了以后打开那一格,只开一次 */
  const [opened, setOpened] = useState('');
  useEffect(() => {
    if (!focus || !data || opened === focus) return;
    const i = focus.lastIndexOf(':');
    const user = i < 0 ? focus : focus.slice(0, i), dir = i < 0 ? '' : focus.slice(i + 1);
    setOpened(focus);
    if (data.people[user] && activeDirs(data.dirs).some((x) => x.key === dir)) setCell({ user, dir });
  }, [focus, data, opened]);
  /* 职位级别 / 带教人在「PM」那一张里也能改:名单变了就重新读一次 */
  const sig = (b.matrix || []).map((r) => `${r.name}|${r.pmLevel}|${r.mentor}`).join(',');
  const reload = eng.reload;
  useEffect(() => { reload(); }, [sig, reload]);
  const refreshTrain = async () => { const r = await fetch('/api/train'); if (r.ok) onData(await r.json()); };
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); return true;
  };
  if (eng.denied) return <div className="panel" style={{ padding: 24, color: 'var(--text2)' }} data-testid="eng-denied">{t('没有权限:工程师能力矩阵只有 PD / BD 能看。', 'No access: only PD / BD can see the engineer matrix.')}</div>;
  if (!data) return <div className="panel" style={{ padding: 24, color: 'var(--text2)' }}>{t('加载中…', 'Loading…')}</div>;
  const cols = activeDirs(data.dirs);
  const rows = (b.matrix || []).filter((r) => data.people[r.name]);
  const mentors = b.users.filter((u) => u.eligible);
  const changed = Object.entries(grid).filter(([k, v]) => { const [u, dir] = k.split('|'); return (data.people[u]?.levels[dir] || 0) !== v; });
  const off = data.dirs.filter((x) => x.off);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="eng-matrix-page">
      <div className="panel clip">
        <div className="panel-head" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('工程师能力矩阵(人 × 技术方向)', 'Engineer matrix (people × technical directions)')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('点格子看动作明细和记录', 'Click a cell for actions and history')}</span>
          {/* 图例和按钮是一组:放不下时整组换到下一行、靠右,不散开 */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end', marginLeft: 'auto' }}>
          {LEVELS.map((l) => <LvBadge key={l.v} v={l.v} small />)}
          <button className="btn-line sm" data-testid="eng-init-toggle" disabled={!rows.length} onClick={() => { setInit(!init); setGrid({}); }}>{init ? t('退出初始化', 'Leave set-up') : t('初始化', 'Initialise')}</button>
          <button className="btn-line sm" data-testid="eng-dirs-open" onClick={() => setDirsOpen(true)}>{t('管理技术方向', 'Manage directions')}</button>
          <button className="btn-line sm" data-testid="eng-rules-open" onClick={() => setRulesOpen(true)}>{t('编辑动作', 'Edit actions')}</button>
          <button className="btn-navy sm" data-testid="eng-add-open" onClick={onAdd}>＋ {t('添加人员', 'Add a person')}</button>
          </div>
        </div>
        {init && (
          <div style={{ padding: '10px 16px', display: 'flex', gap: 8, alignItems: 'center', background: '#fbf3e6', flexWrap: 'wrap' }} data-testid="eng-init-bar">
            <span style={{ fontSize: 12.5 }}>{t('直接在格子里选级别;原因统一填一次。', 'Pick levels in the cells; one reason covers them all.')}</span>
            <input className="in sm" style={{ flex: 1, minWidth: 220 }} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={t('原因,如「上线初始化(按 12 月评估)」', 'Reason, e.g. “Go-live set-up (December review)”')} data-testid="eng-init-reason" />
            <button className="btn-navy sm" disabled={!changed.length} data-testid="eng-init-save" onClick={async () => {
              const r = await eng.act({ op: 'init', reason, rows: changed.map(([k, v]) => { const [user, dir] = k.split('|'); return { user, dir, level: v }; }) });
              if (!r.ok) { setToast(`⚠ ${r.error}`); return; }
              setInit(false); setGrid({}); setReason(''); refreshTrain();
            }}>{t(`保存 ${changed.length} 格`, `Save ${changed.length} cells`)}</button>
          </div>
        )}
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 560 + cols.length * 120, borderCollapse: 'collapse' }} data-testid="eng-matrix">
            <thead>
              <tr>
                <th style={th}>{t('成员', 'Member')}</th>
                <th style={th}>{t('职位级别', 'Position level')}</th>
                <th style={th}>{t('带教人', 'Mentor')}</th>
                {cols.map((x) => <th key={x.key} style={{ ...th, textAlign: 'center' }} data-testid="eng-col" data-dir={x.key}>{lang === 'zh' ? x.zh : x.en || x.zh}</th>)}
                <th style={th} />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const p = data.people[r.name];
                return (
                  <tr key={r.name} data-testid="eng-row" data-name={r.name}>
                    <td style={{ ...td, minWidth: 110 }}><b>{r.name}</b>{r.position && <div style={{ fontSize: 11, color: 'var(--text2)' }}>{t('职位:', 'Title: ')}{r.position}</div>}
                      {p.old.length > 0 && <div style={{ fontSize: 11, color: 'var(--text2)' }} data-testid="eng-old" title={oldPmText(p.old, lang)}>{t(`备查:PM 矩阵里有 ${p.old.length} 格`, `For reference: ${p.old.length} in the PM matrix`)}</div>}</td>
                    <td style={td}>
                      <select className="in sm" style={{ width: 'auto', minWidth: 120 }} value={r.pmLevel} data-testid="eng-pm-level" data-side={sideOf(b.positions, r.pmLevel)}
                        onChange={(e) => {
                          const to = e.target.value, cross = crossesLine(b.positions, r.pmLevel, to);
                          if (cross && !window.confirm(lineChangeAsk(b.positions, r.name, r.pmLevel, to, lang))) return;
                          run({ op: 'setPmLevel', user: r.name, level: to, ...(cross ? { confirm: true } : {}) });
                        }}>
                        <option value="">—</option>
                        <PosOptions positions={b.positions} />
                      </select>
                    </td>
                    <td style={td}>
                      <select className="in sm" style={{ width: 'auto', minWidth: 90 }} value={r.mentor} data-testid="eng-mentor" onChange={(e) => run({ op: 'setMentor', user: r.name, mentor: e.target.value })}>
                        <option value="">—</option>
                        {r.mentor && !mentors.some((m) => m.name === r.mentor) && <option value={r.mentor}>{r.mentor}{t('(不能再新指定)', ' (no new mentees)')}</option>}
                        {mentors.filter((m) => m.name !== r.name).map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
                      </select>
                    </td>
                    {cols.map((x) => {
                      const k = `${r.name}|${x.key}`;
                      const v = grid[k] ?? p.levels[x.key] ?? 0;
                      return (
                        <td key={x.key} style={{ ...td, textAlign: 'center' }}>
                          {init
                            ? <select className="in sm" style={{ width: 'auto' }} value={v} data-testid="eng-init-cell" data-user={r.name} data-dir={x.key} onChange={(e) => setGrid({ ...grid, [k]: Number(e.target.value) })}>
                                {LEVELS.map((l) => <option key={l.v} value={l.v}>{lang === 'zh' ? l.zh : l.en}</option>)}
                              </select>
                            : <button data-testid="eng-cell" data-user={r.name} data-dir={x.key} data-lv={v} style={{ background: 'none', padding: 0, cursor: 'pointer' }} onClick={() => setCell({ user: r.name, dir: x.key })}>
                                <LvBadge v={v} small /><CellNote c={p.cells[x.key]} />
                              </button>}
                        </td>
                      );
                    })}
                    <td style={td}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', whiteSpace: 'nowrap' }}>
                        <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="eng-indep" data-n={engCount(p.levels, data.dirs, 3)}>{t(`可独立 ${engCount(p.levels, data.dirs, 3)} 个`, `${engCount(p.levels, data.dirs, 3)} independent`)}</span>
                        {r.promo ? <button className="btn-line sm" style={{ whiteSpace: 'nowrap' }} data-testid="eng-promo-open" onClick={() => onPromo(r)}>{t('晋级条件', 'Promotion')}</button>
                          : r.promoState === 'todo' ? <span data-testid="eng-promo-state" data-state="todo" style={{ fontSize: 11.5, color: '#a8690b' }}>{t('还没设置晋级条件', 'No promotion criteria yet')}</span> : null}
                        {r.removable && (
                          <button className="btn-line sm danger" data-testid="eng-remove" title={t('移出培训名单', 'Remove from the training list')} onClick={async () => {
                            if (!confirm(t(`把 ${r.name} 移出培训名单?还没有任何培训记录,移出后带教人和新人期会清掉,账号本身不动。`, `Remove ${r.name} from the training list? There are no training records yet; the mentor and induction start are cleared, the account itself is untouched.`))) return;
                            if (await run({ op: 'removePerson', user: r.name })) setToast(t(`${r.name} 已移出`, `${r.name} removed`));
                          }}>{t('移出', 'Remove')}</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {rows.length === 0 && (
                <tr><td colSpan={4 + cols.length} style={{ ...td, textAlign: 'center', color: 'var(--text2)', whiteSpace: 'normal' }} data-testid="eng-empty">
                  {t('还没有人在工程师线上。到「PM」那一张把某个人的职位级别改成工程师线的职位(Junior Engineer / Engineer / Senior Engineer),或者点「添加人员」。',
                    'Nobody is on the engineer line yet. On the “PM” matrix change someone’s position level to an engineer-line position (Junior Engineer / Engineer / Senior Engineer), or click “Add a person”.')}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ padding: '9px 16px', borderTop: '1px solid var(--row-line)', fontSize: 11.5, color: 'var(--text2)', lineHeight: 1.6 }} data-testid="eng-note">
          {t('工程师线的人原来在 PM 的能力矩阵里的级别没有删、也没有搬过来:这里从「未学」开始,由 PD / BD 初始化;原来的级别在成长档案里有一行「备查」,「派项目限制」也还按原来的算。换回 PM 线,两边的数据都在。',
            'Levels that engineer-line people had in the PM matrix were neither deleted nor copied here: this matrix starts at “Not started” and PD / BD initialise it; the old levels are shown as a “for reference” line in the growth profile, and the assignment rule still uses them. Moving someone back to the PM line keeps both sets of data.')}
          {off.length > 0 && <span data-testid="eng-off-note"> {t(`已停用的方向(${off.length} 个):${off.map((x) => x.zh).join('、')} —— 不显示、不算进晋级条件,记录都在。`, `Disabled directions (${off.length}): ${off.map((x) => x.en || x.zh).join(', ')} — hidden and not counted toward promotion; their records are kept.`)}</span>}
        </div>
      </div>
      <EngLevelHow rules={data.rules} />
      {cell && data.people[cell.user] && <CellModal eng={eng} user={cell.user} dir={cell.dir} onClose={() => setCell(null)} onLevel={refreshTrain} />}
      {dirsOpen && <DirsModal eng={eng} onClose={() => setDirsOpen(false)} onChange={refreshTrain} />}
      {rulesOpen && <RulesModal eng={eng} onClose={() => setRulesOpen(false)} />}
    </div>
  );
}

/* 成长档案里:这个人的那一行。本人只读;带教人、PD / BD 可以点开一个方向点动作(带教人有建议时可以申请,PD / BD 采纳)。 */
export function EngRow({ user, onChange, onMatrix }: { user: string; onChange?: () => void; onMatrix?: () => void }) {
  const { lang, t } = useLang();
  const eng = useEng(user);
  const [dir, setDir] = useState('');
  const data = eng.data;
  const p = data?.people[user];
  if (eng.denied) return <div className="panel" style={{ padding: '12px 16px', fontSize: 12.5, color: 'var(--text2)' }} data-testid="pf-eng-denied">{t('没有权限看这个人的工程师能力矩阵。', 'No access to this person’s engineer matrix.')}</div>;
  if (!data || !p) return null;
  const cols = activeDirs(data.dirs);
  const open = cols.some((x) => x.key === dir) ? dir : '';
  return (
    <div className="panel" style={{ padding: '12px 16px' }} data-testid="pf-eng" data-user={user} data-can-edit={p.canEdit ? '1' : '0'}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {cols.map((x) => {
          const c = p.cells[x.key];
          return (
            <button key={x.key} type="button" data-testid="pf-eng-dir" data-dir={x.key} data-lv={p.levels[x.key] || 0} data-open={open === x.key ? '1' : '0'} aria-expanded={open === x.key}
              onClick={() => setDir(open === x.key ? '' : x.key)}
              style={{ display: 'inline-flex', gap: 6, alignItems: 'center', padding: '5px 10px', border: `1px solid ${open === x.key ? 'var(--navy900)' : 'var(--border)'}`, borderRadius: 8, fontSize: 12.5, background: 'var(--card)', cursor: 'pointer', color: 'var(--text)' }}>
              {lang === 'zh' ? x.zh : x.en || x.zh}<LvBadge v={p.levels[x.key] || 0} small />
              {c?.req ? <span style={{ fontSize: 10.5, color: '#a8690b' }}>{t('已申请', 'requested')}</span> : c?.suggest ? <span style={{ fontSize: 10.5, color: '#0f6a48' }}>↑ {lvName(c.suggest, lang)}</span> : null}
            </button>
          );
        })}
        {data.me.admin && onMatrix && <button type="button" className="btn-line sm" data-testid="pf-eng-go" style={{ marginLeft: 'auto' }} onClick={onMatrix}>{t('去工程师能力矩阵改 →', 'Edit in the engineer matrix →')}</button>}
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 8 }} data-testid="pf-eng-hint">
        {p.canEdit ? t(`点一个方向展开 ${data.rules.acts.length} 个动作,逐个点等级;达到条件时出现升级建议,级别由 PD / BD 采纳后才变。`, `Click a direction to open its ${data.rules.acts.length} actions and set each one; a suggestion appears when a condition is met, and the level changes only when PD / BD adopt it.`)
          : t(`点一个方向看 ${data.rules.acts.length} 个动作(由带教人、PD / BD 填,只读)。`, `Click a direction to see its ${data.rules.acts.length} actions (set by the mentor or PD / BD; read-only).`)}
      </div>
      {open && (
        <div style={{ marginTop: 10, paddingTop: 12, borderTop: '1px solid var(--row-line)' }} data-testid="pf-eng-acts" data-dir={open}>
          <ActsPanel data={data} act={eng.act} user={user} biz={open} field="dir" label={dirLabel(data.dirs, open, lang)} rulesHint={RULES_HINT} onLevel={onChange} />
        </div>
      )}
      {/* 备查:原来在 PM 的能力矩阵里的级别(有才显示;没删、没搬) */}
      {p.old.length > 0 && <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--row-line)' }} data-testid="pf-eng-old" data-n={p.old.length}>{oldPmText(p.old, lang)}</div>}
    </div>
  );
}
