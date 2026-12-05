'use client';

/* ===== REQ-064 · 项目详情 · 交接会议(排期的上方)=====
   每次会议一张卡片:议程(勾选)、要点(必填)、会议日期、记录人。议程逐项勾完并填了要点才能「记录 · 会议已开」;
   记录后只读,PD / BD 可以改。会议没记录,对应的阶段不能标为「进行中 / 已完成」(PD / BD 可以破例开工,要写原因)。
   一次会议可以讲几个业务(默认按规则里的分组),项目里可以改哪几个业务一起开。
   模板(会议、议程)在「规则设置 · 交接会议」里由 PD / BD 维护;PM 在这里只做三件事:
   点选议程、给本项目加一条、从可选会议库给本项目新增一次会议(新增的不卡阶段)。
   REQ-078:M1、M2(和合并卡)整个项目一张,不能改业务;M2 只讲深圳做的业务;旧项目几条合成一张时每一次记录都列出来。
   第三方做的业务单独一行说明(不需要 M2;M1 一起开;现场会照开)。 */
import React, { useMemo, useState } from 'react';
import { useStore, useWho } from '../store';
import { useLang } from '@/lib/i18n';
import {
  GATE_KEYS, canAddMeeting, canEditMeeting, canRecordMeeting, gateEnforced, gateKinds, gateRowIdx, kindLabel, meetBizOf, meetingHeld, missingMeetings, planSessions, tplsOf,
  type GateKey, type Session,
} from '@/lib/meetings';
import { isStageRow } from '@/lib/scheduleSync';
import { bizName } from '@/lib/bizMap';
import { canRecordRev, pmLocked } from '@/lib/permissions';
import MailTick from './MailTick070';
import { svcColor, svcName } from '@/lib/templates';
import { pkgSuffix } from '@/lib/project';
import { localDay } from '@/lib/localDate';
import type { Project } from '@/lib/types';
import { isThird } from '@/lib/maker077';

const pkName = (p: Project, pi: number, lang: 'zh' | 'en') => `${svcName(p.packages[pi].svc, lang)}${pkgSuffix(p, pi) ? ` ${pkgSuffix(p, pi)}` : ''}`;
const kindTag = (k: string) => (k === 'M12' ? 'M1 + M2' : /^M[123]$/.test(k) ? k : '＋');
/* 备注草稿的键:第一次动一张卡之后它的 key 会从 v:… 变成存下来的 id,所以按「种类 + 第一个业务」记 */
const draftKey = (s: Session) => (s.project ? `p:${s.kind}` : s.lib || !s.pkgs.length ? s.key : `${s.kind}:${s.pkgs[0].pk.id}`);

export default function MeetingsPanel({ p }: { p: Project }) {
  const { me, meetingRules: rules, since064, dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const sessions = useMemo(() => planSessions(p, rules), [p, rules]);
  const [open, setOpen] = useState<string | null>(null);   // 展开哪一张(草稿键)
  const [libKey, setLibKey] = useState('');
  if (!sessions.length) return null;
  const locked = pmLocked(me, p);
  const enforced = p.packages.some((pk) => gateEnforced(p, pk, since064));
  const left = sessions.filter((s) => !s.done && !s.lib).length;
  const firstOpen = sessions.find((s) => !s.done && !s.lib);
  const cur = open ?? (firstOpen ? draftKey(firstOpen) : '');
  const third = p.packages.map((pk, pi) => ({ pk, pi })).filter(({ pk }) => isThird(pk));

  return (
    <div style={{ marginBottom: 16 }} data-testid="meetings">
      <div className="panel" style={{ padding: '12px 18px', marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title" style={{ fontSize: 15 }}>{t('交接会议', 'Handover meetings')}</span>
        <span className="badge" data-testid="meet-left" style={{ background: left ? '#fbf0dc' : '#e6f2ec', color: left ? '#a8690b' : '#0f6a48' }}>
          {left ? t(`还有 ${left} 次没记录`, `${left} not recorded yet`) : t('都已记录', 'All recorded')}
        </span>
        <span style={{ fontSize: 12, color: 'var(--text2)', flex: 1, minWidth: 260 }}>
          {enforced
            ? t('会议没有记录，对应的阶段不能标为「进行中 / 已完成」。议程逐项勾完并写了要点才能记录。', 'A stage cannot be marked In progress / Done until its meeting is recorded. Tick every agenda item and write the key points to record a meeting.')
            : t('这个项目是会议功能上线前建的：会议可以补记，不卡阶段。', 'This project was created before meetings went live: you can record them, but they do not block stages.')}
        </span>
        {canAddMeeting(me, p) && !locked && rules.library.length > 0 && (
          <span style={{ display: 'inline-flex', gap: 6 }}>
            <select className="in sm" style={{ width: 'auto' }} value={libKey} data-testid="meet-lib" onChange={(e) => setLibKey(e.target.value)}>
              <option value="">{t('＋ 新增会议（从可选会议库选）', '＋ Add a meeting (from the library)')}</option>
              {rules.library.map((l) => <option key={l.key} value={l.key}>{lang === 'zh' ? l.zh : l.en || l.zh}</option>)}
            </select>
            <button className="btn-line sm" data-testid="meet-lib-add" disabled={!libKey}
              onClick={async () => { if (await dispatch(p.id, { type: 'meetAdd', lib: libKey }, { onError: (m) => setToast(`⚠ ${m}`) })) { setLibKey(''); setToast(t('已加到这个项目。新增的会议不卡阶段', 'Added to this project. Added meetings do not gate a stage')); } }}>
              {t('加到本项目', 'Add')}
            </button>
          </span>
        )}
      </div>
      {/* REQ-078:第三方做的业务 —— 不需要 M2,M1 一起开;现场会(LED / 投影、中控)照开 */}
      {third.length > 0 && (
        <div className="panel" style={{ padding: '9px 18px', marginBottom: 10, fontSize: 12.5, background: '#faf8f4' }} data-testid="meet-third">
          <span className="badge" style={{ background: '#f0ebf7', color: '#6b4e9e', marginRight: 8 }}>{t('第三方', 'Third party')}</span>
          {third.map(({ pk, pi }) => `${pkName(p, pi, lang)}${pk.makerName ? `（${pk.makerName}）` : ''}`).join(lang === 'zh' ? '、' : ', ')}
          <span style={{ color: 'var(--text2)', marginLeft: 8 }}>{t('不需要 M2；M1 一起开；现场会（LED / 投影、中控等的进场安装前）第三方也照开。', 'No M2 needed; included in M1; site meetings (before LED / projection / show-control installation) still apply to third parties.')}</span>
        </div>
      )}
      {sessions.map((s) => (
        <MeetingCard key={draftKey(s)} p={p} s={s} open={cur === draftKey(s)} onToggle={() => setOpen(cur === draftKey(s) ? '' : draftKey(s))} locked={locked} />
      ))}
    </div>
  );
}

function MeetingCard({ p, s, open, onToggle, locked }: { p: Project; s: Session; open: boolean; onToggle: () => void; locked: boolean }) {
  const { me, dispatch, setToast, setView, meetingRules: rules } = useStore();
  const { lang, t } = useLang();
  const who = useWho();
  const can = !locked && canRecordMeeting(me, p, s.kind);
  const canPd = canEditMeeting(me);
  const d = s.stored?.done;
  const [note, setNote] = useState('');
  const [date, setDate] = useState(localDay());
  const [own, setOwn] = useState('');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);   // 在改哪一次记录(会议 id)
  const [regroup, setRegroup] = useState(false);
  const all = s.agenda.every((a) => a.ticked);
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const run = async (a: Parameters<typeof dispatch>[1], ok?: string) => {
    setBusy(true);
    const r = await dispatch(p.id, a, { onError: (m) => setToast(`⚠ ${m}`) });
    setBusy(false);
    if (r && ok) setToast(ok);
    return r;
  };
  const ids = s.pkgs.map((x) => x.pk.id!);
  /* 这次会议还能并进来 / 分出去的业务:模板里有这种会议、还没开过的 */
  const cand = s.project ? [] : p.packages.map((pk, pi) => ({ pk, pi })).filter(({ pk }) => !!pk.id && (s.lib
    || (s.covers.every((k) => tplsOf(rules, pk.svc).some((x) => x.key === k)) && !s.covers.some((k) => meetingHeld(p, pk.id, k))
      && (!s.gates.includes('m3') || gateRowIdx(pk, 'm3', rules) >= 0))));

  /* REQ-078:合成一张的卡,每一次记录都列出来(日期从早到晚) */
  const recs = s.records && s.records.length ? s.records : d && s.stored ? [{ id: s.stored.id, done: d }] : [];
  const e1 = s.e1 ?? s.stored?.e1;
  return (
    <div className="panel clip" style={{ marginBottom: 10 }} data-testid="meet-card" data-kind={s.kind} data-done={s.done ? '1' : '0'} data-project={s.project ? '1' : '0'} data-records={recs.length} data-pkgs={s.pkgs.map((x) => x.pk.svc).join('+')}>
      <div className="panel-head" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', cursor: 'pointer' }} onClick={onToggle}>
        <span className="badge" style={{ background: 'var(--navy900)', color: '#fff' }}>{kindTag(s.kind)}</span>
        <b style={{ fontSize: 13.5 }}>{L(s.zh, s.en)}</b>
        {s.project && <span className="badge" data-testid="meet-scope" style={{ background: '#efece6', color: '#6b6558' }}>{s.kind === 'M2' ? t('深圳做的业务', 'Shenzhen-made services') : t('整个项目', 'Whole project')}</span>}
        {s.pkgs.map(({ pk, pi }) => (
          <span key={pk.id} className="badge" style={{ background: 'var(--hover-bg)', color: svcColor(pk.svc) }}>{pkName(p, pi, lang)}</span>
        ))}
        {s.lib && <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text2)' }}>{t('本项目新增 · 不卡阶段', 'Added for this project · no gate')}</span>}
        {d
          ? <span className="badge" data-testid="meet-state" style={{ background: '#e6f2ec', color: '#0f6a48' }}>✓ {t('已开', 'Held')} · {d.date}{recs.length > 1 ? t(`（${recs.length} 次记录）`, ` (${recs.length} records)`) : ''}</span>
          : <span className="badge" data-testid="meet-state" style={{ background: '#fbf0dc', color: '#a8690b' }}>{t('未开', 'Not held')}</span>}
        {/* REQ-070:M1 开完后 E1 发没发,收起来也看得到 */}
        {d && s.stored && !s.lib && s.covers.includes('M1') && (
          <span className="badge" data-testid="meet-e1" data-on={e1 ? '1' : '0'} style={e1 ? { background: '#e6f2ec', color: '#0f6a48' } : { background: '#fbf0dc', color: '#a8690b' }}>
            {e1 ? t('E1 已发 ✓', 'E1 sent ✓') : t('E1 还没勾「已发」', 'E1 not ticked as sent')}</span>
        )}
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('时间', 'When')}：{L(s.whenZh, s.whenEn)}</span>
        <span style={{ fontSize: 12, color: 'var(--info)' }}>{open ? t('收起', 'Collapse') : t('展开', 'Expand')}</span>
      </div>
      {open && (
        <>
          <Row label={t('参加', 'Attendees')} bg>{L(s.whoZh, s.whoEn)}</Row>
          <Row label={t('业务', 'Services')}>
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {!regroup && s.pkgs.map(({ pk, pi }) => <span key={pk.id}>{pkName(p, pi, lang)}</span>).reduce<React.ReactNode[]>((a, x, i) => (i ? [...a, '、', x] : [x]), [])}
              {!regroup && can && !d && cand.length > 1 && (
                <button className="btn-line sm" data-testid="meet-regroup" onClick={() => setRegroup(true)}>{t('改哪几个业务一起开', 'Change which services share this meeting')}</button>
              )}
              {regroup && (
                <>
                  {cand.map(({ pk, pi }) => {
                    const on = ids.includes(pk.id!);
                    return (
                      <label key={pk.id} style={{ display: 'inline-flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
                        <input type="checkbox" checked={on} disabled={busy || (on && ids.length === 1)} data-testid={`meet-pkg-${pk.svc}`}
                          onChange={() => run({ type: 'meetSetPkgs', key: s.key, pkgs: on ? ids.filter((x) => x !== pk.id) : [...ids, pk.id!] })} />
                        {pkName(p, pi, lang)}
                      </label>
                    );
                  })}
                  <button className="btn-line sm" onClick={() => setRegroup(false)}>{t('好了', 'Done')}</button>
                  <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('去掉的业务会另出一张卡，单独开。', 'A service you untick gets its own card and its own meeting.')}</span>
                </>
              )}
            </span>
          </Row>
          {/* REQ-072:M2 / M3 会议上逐条过这个业务的「重点注意」(知识库) */}
          {!s.lib && (s.covers.includes('M2') || s.covers.includes('M3')) && (
            <Row label={t('重点', 'Watch')}>
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ color: 'var(--text2)' }}>{t('会上逐条过知识库的「重点注意」：', 'Go through the knowledge base watch-outs in the meeting: ')}</span>
                {[...new Set(s.pkgs.map((x) => meetBizOf(x.pk.svc)))].map((b) => (
                  <button key={b} className="btn-line sm" data-testid={`meet-watch-${b}`} style={{ color: '#b91c1c', borderColor: '#f0c9c4' }}
                    onClick={(e) => { e.stopPropagation(); setView({ name: 'knowledge', sub: `watch:${b}` }); }}>★ {bizName(b, lang)}</button>
                ))}
                <button className="btn-line sm" data-testid="meet-watch-overview" style={{ color: '#b91c1c', borderColor: '#f0c9c4' }}
                  onClick={(e) => { e.stopPropagation(); setView({ name: 'knowledge', sub: 'watch:overview' }); }}>★ {t('所有业务通用', 'All services')}</button>
              </span>
            </Row>
          )}
          <Row label={t('议程', 'Agenda')} top>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '4px 16px' }}>
              {s.agenda.map((a) => (
                <label key={a.id} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 12.5, cursor: d || !can ? 'default' : 'pointer' }}>
                  <input type="checkbox" checked={a.ticked} disabled={!!d || !can || busy} data-testid="meet-tick"
                    onChange={(e) => run({ type: 'meetTick', key: s.key, item: a.id, on: e.target.checked })} />
                  <span>
                    {L(a.zh, a.en)}
                    {a.own && <span style={{ color: 'var(--text2)' }}> 〔{t('本项目', 'this project')}〕</span>}
                    {a.own && !d && can && (
                      <button style={{ color: 'var(--danger)', marginLeft: 6 }} title={t('去掉这一条', 'Remove')} onClick={(e) => { e.preventDefault(); run({ type: 'meetRemoveAgenda', key: s.key, item: a.id }); }}>✕</button>
                    )}
                  </span>
                </label>
              ))}
            </div>
            {!d && can && (
              <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                <input className="in sm" style={{ flex: 1, maxWidth: 420 }} value={own} data-testid="meet-own" placeholder={t('＋ 只给本项目加一条（不改模板）', '＋ Add an item for this project only (template unchanged)')}
                  onChange={(e) => setOwn(e.target.value)} />
                <button className="btn-line sm" data-testid="meet-own-add" disabled={busy || !own.trim()}
                  onClick={async () => { if (await run({ type: 'meetAddAgenda', key: s.key, text: own })) setOwn(''); }}>{t('加一条', 'Add')}</button>
              </div>
            )}
          </Row>
          <Row label={t('要点', 'Key points')} top>
            {recs.map((r, ri) => editing === r.id ? null : (
              <div key={r.id} data-testid="meet-record-item" style={ri ? { borderTop: '1px dashed var(--row-line)', marginTop: 8, paddingTop: 8 } : undefined}>
                {recs.length > 1 && <div style={{ fontSize: 11.5, fontWeight: 600, marginBottom: 2 }}>{t(`第 ${ri + 1} 次 · 会议日期 ${r.done.date}`, `Record ${ri + 1} · held ${r.done.date}`)}</div>}
                <div style={{ whiteSpace: 'pre-wrap' }} data-testid="meet-note-text">{r.done.note}</div>
                <div style={{ fontSize: 11, color: 'var(--text2)', marginTop: 3 }}>
                  {t('记录人', 'Recorded by')} {who(r.done.by)} · {localDay(new Date(r.done.at))}{r.done.editedBy ? ` · ${t('改过', 'edited')} ${who(r.done.editedBy)}` : ''}
                  {recs.length > 1 && canPd && !editing && (
                    <button className="btn-line sm" style={{ marginLeft: 8 }} data-testid="meet-edit-rec" onClick={() => { setNote(r.done.note); setDate(r.done.date); setEditing(r.id); }}>{t('改这一次', 'Edit this one')}</button>
                  )}
                </div>
              </div>
            ))}
            {((!d && can) || editing) && (
              <textarea className="in" style={{ width: '100%', minHeight: 56 }} value={note} data-testid="meet-note"
                placeholder={t('这次会议定下来的要点、注意事项（会后发讨论组）', 'Key points and watch-outs agreed in the meeting (post them to the group chat afterwards)')}
                onChange={(e) => setNote(e.target.value)} />
            )}
            {!d && !can && <span style={{ color: 'var(--text2)' }}>—</span>}
          </Row>
          {/* REQ-070:M1 开完后发 E1 —— 发完勾「已发」 */}
          {d && s.stored && !s.lib && s.covers.includes('M1') && (
            <Row label={t('邮件', 'Email')}>
              <MailTick mail="E1" tick={e1} can={!locked && canRecordRev(me, p)} busy={busy}
                onChange={(on) => run({ type: 'mailTick', mail: 'E1', meeting: s.stored!.id, on }, on ? t('已记下 E1 已发', 'E1 marked as sent') : t('已取消', 'Unticked'))} />
            </Row>
          )}
          <Row label={t('会后', 'After')}>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', width: '100%' }}>
              <span style={{ flex: 1, minWidth: 200 }}>{L(s.outZh, s.outEn)}</span>
              {!d && can && (
                <>
                  <input className="in sm" type="date" style={{ width: 148 }} value={date} data-testid="meet-date" aria-label={t('会议日期', 'Meeting date')} onChange={(e) => setDate(e.target.value)} />
                  <button className="btn-navy sm" data-testid="meet-record" disabled={busy || !all || !note.trim() || !date}
                    onClick={async () => { if (await run({ type: 'meetRecord', key: s.key, date, note }, t(`${s.zh} 已记录`, `${s.en} recorded`))) setNote(''); }}>
                    {t('记录 · 会议已开', 'Record · meeting held')}
                  </button>
                  <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="meet-why">
                    {!all ? t('议程逐项勾完才能记录', 'Tick every agenda item to record') : !note.trim() ? t('写了要点才能记录', 'Write the key points to record') : ''}
                  </span>
                  {s.stored && !s.stored.done && (
                    <button className="btn-line sm" title={t('清掉勾选和加的议程，回到默认的分组', 'Clear ticks and added items; back to the default grouping')}
                      onClick={() => run({ type: 'meetRemove', id: s.stored!.id })}>{s.lib ? t('去掉这次会议', 'Remove this meeting') : t('重置', 'Reset')}</button>
                  )}
                </>
              )}
              {d && canPd && !editing && recs.length <= 1 && (
                <button className="btn-line sm" data-testid="meet-edit" onClick={() => { setNote(d.note); setDate(d.date); setEditing(s.stored!.id); }}>{t('改要点 / 日期', 'Edit key points / date')}</button>
              )}
              {editing && d && (
                <>
                  <input className="in sm" type="date" style={{ width: 148 }} value={date} onChange={(e) => setDate(e.target.value)} />
                  <button className="btn-navy sm" data-testid="meet-edit-save" disabled={busy || !note.trim()}
                    onClick={async () => { if (await run({ type: 'meetEdit', id: editing, note, date }, t('已保存', 'Saved'))) { setEditing(null); setNote(''); } }}>{t('保存', 'Save')}</button>
                  <button className="btn-line sm" onClick={() => { setEditing(null); setNote(''); }}>{t('取消', 'Cancel')}</button>
                </>
              )}
            </span>
          </Row>
        </>
      )}
    </div>
  );
}

function Row({ label, children, bg, top }: { label: string; children: React.ReactNode; bg?: boolean; top?: boolean }) {
  return (
    <div style={{ display: 'flex', gap: 10, padding: '9px 18px', borderTop: '1px solid var(--row-line)', alignItems: top ? 'flex-start' : 'center', background: bg ? 'var(--hover-bg)' : undefined, fontSize: 12.5 }}>
      <span style={{ width: 56, flexShrink: 0, color: 'var(--text2)', fontSize: 12 }}>{label}</span>
      <div style={{ flex: 1, minWidth: 0 }}>{children}</div>
    </div>
  );
}

/* 单个业务的排期上方:会议和阶段的关系(M1 → M2 → 阶段 … → M3 → 阶段)、哪个阶段现在被卡住、破例开工、PD / BD 改卡在哪个阶段 */
export function GateStrip({ p, pkgIdx }: { p: Project; pkgIdx: number }) {
  const { me, meetingRules: rules, since064, dispatch, setToast } = useStore();
  const { lang, t } = useLang();
  const pk = p.packages[pkgIdx];
  const [why, setWhy] = useState<GateKey | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  if (!pk || !planSessions(p, rules).length) return null;
  const enforced = gateEnforced(p, pk, since064);
  const canPd = canEditMeeting(me);
  const stages = pk.schedule.map((r, i) => ({ r, i })).filter((x) => isStageRow(x.r));
  const gi = Object.fromEntries(GATE_KEYS.map((g) => [g, gateRowIdx(pk, g, rules)])) as Record<GateKey, number>;
  const kindsOf = (g: GateKey) => gateKinds(pk, g, rules);   // REQ-078:第三方做的业务 m12 只要 M1,别的只要现场会
  const lab = (k: string) => kindLabel(rules, pk.svc, k, lang);   // M1 / M2 / M3,或自定义会议的名称
  const over = (g: GateKey) => (pk.gateOverrides || []).find((o) => o.gate === g);
  const held = (g: GateKey) => kindsOf(g).every((k) => meetingHeld(p, pk.id, k));
  const nm = (r: { task: string; taskEn: string; phase: string }) => (lang === 'en' ? r.taskEn || r.task : r.task) || r.phase;
  const short = (x: string) => (x.length > 26 ? `${x.slice(0, 26)}…` : x);
  const box = (key: string, node: React.ReactNode, tone: 'ok' | 'cur' | 'lock') => (
    <span key={key} style={{ border: `1px solid ${tone === 'ok' ? 'var(--success)' : tone === 'cur' ? 'var(--navy900)' : 'var(--row-line)'}`, background: tone === 'ok' ? '#e6f2ec' : '#fff',
      opacity: tone === 'lock' ? 0.6 : 1, borderRadius: 8, padding: '4px 9px', fontSize: 12, whiteSpace: 'nowrap' }}>{node}</span>
  );
  const parts: React.ReactNode[] = [];
  stages.forEach(({ r, i }, n) => {
    for (const g of GATE_KEYS) {
      if (gi[g] !== i || !kindsOf(g).length) continue;   // 这一道这个业务不用开会(第三方的非现场会)
      const ok = held(g), ov = over(g);
      parts.push(box(`g${g}`, <span data-testid={`gate-${g}`} data-ok={ok ? '1' : ov ? 'o' : '0'}>
        <b>{kindsOf(g).map(lab).join(' · ')}</b> {ok ? t('已开', 'held') : ov ? t('破例开工', 'overridden') : t('未开', 'not held')}
      </span>, ok ? 'ok' : 'cur'));
      parts.push(<span key={`a${g}`} style={{ color: 'var(--text2)' }}>→</span>);
    }
    const miss = enforced ? missingMeetings(p, pk, i, rules) : [];
    const st = r.status === 'done' ? t('已完成', 'done') : r.status === 'wip' ? t('进行中', 'in progress') : r.status === 'block' ? t('受阻', 'blocked')
      : miss.length ? `🔒 ${t('先开', 'needs')} ${miss.flatMap((m) => (lang === 'zh' ? m.zh : m.en)).join(' · ')}` : t('未开始', 'not started');
    parts.push(box(`s${i}`, <span data-testid={`gate-stage-${n + 1}`} data-locked={miss.length && r.status === 'todo' ? '1' : '0'}>P{n + 1} {short(nm(r))} · <span style={{ color: 'var(--text2)' }}>{st}</span></span>,
      r.status === 'done' ? 'ok' : r.status === 'wip' ? 'cur' : miss.length ? 'lock' : 'cur'));
    if (n < stages.length - 1) parts.push(<span key={`n${i}`} style={{ color: 'var(--text2)' }}>→</span>);
  });
  /* 现在能破例的:卡着、会议没开、还没破例过 */
  const blocked = GATE_KEYS.filter((g) => enforced && gi[g] >= 0 && kindsOf(g).length > 0 && !held(g) && !over(g));

  return (
    <div className="panel" style={{ padding: '10px 16px', marginBottom: 12 }} data-testid="gate-strip">
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, color: 'var(--text2)', marginRight: 4 }}>{t('会议和阶段', 'Meetings & stages')}</span>
        {parts}
      </div>
      {(blocked.length > 0 || GATE_KEYS.some(over) || canPd) && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginTop: 8, fontSize: 12 }}>
          {blocked.map((g) => (
            <span key={g} style={{ color: 'var(--danger)' }} data-testid={`gate-why-${g}`}>
              {t(`${kindsOf(g).filter((k) => !meetingHeld(p, pk.id, k)).map(lab).join('、')} 还没开，「${short(nm(pk.schedule[gi[g]]))}」不能开始`,
                `${kindsOf(g).filter((k) => !meetingHeld(p, pk.id, k)).map(lab).join(', ')} not held yet — “${short(nm(pk.schedule[gi[g]]))}” cannot start`)}
              {canPd && why !== g && (
                <button className="btn-line sm" style={{ marginLeft: 8 }} data-testid={`gate-override-${g}`} onClick={() => { setWhy(g); setReason(''); }}>{t('破例开工（写原因）', 'Start without the meeting (give a reason)')}</button>
              )}
            </span>
          ))}
          {GATE_KEYS.map((g) => over(g) && (
            <span key={`o${g}`} style={{ color: '#a8690b' }} data-testid={`gate-overridden-${g}`}>
              {t(`${kindsOf(g).map(lab).join('、')} 破例开工`, `${kindsOf(g).map(lab).join(', ')} overridden`)}（{over(g)!.by} · {localDay(new Date(over(g)!.at))}）：{over(g)!.reason}
            </span>
          ))}
          {canPd && <button className="btn-line sm" style={{ marginLeft: 'auto' }} data-testid="gate-edit" onClick={() => setEdit(!edit)}>{edit ? t('收起', 'Close') : t('改卡在哪个阶段', 'Change gated stages')}</button>}
        </div>
      )}
      {why && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, color: 'var(--text2)' }}>{t('破例开工的原因（必填，记入项目日志和总览）', 'Reason (required; goes into the project log and the overview)')}</span>
          <input className="in sm" style={{ flex: 1, minWidth: 240 }} value={reason} data-testid="gate-override-reason" onChange={(e) => setReason(e.target.value)} />
          <button className="btn-navy sm" data-testid="gate-override-ok" disabled={busy || !reason.trim()}
            onClick={async () => {
              setBusy(true);
              const ok = await dispatch(p.id, { type: 'gateOverride', pkg: pkgIdx, gate: why, reason }, { onError: (m) => setToast(`⚠ ${m}`) });
              setBusy(false);
              if (ok) { setWhy(null); setToast(t('已破例开工，记入项目日志和总览', 'Override recorded in the project log and the overview')); }
            }}>{t('确认破例开工', 'Confirm')}</button>
          <button className="btn-line sm" onClick={() => setWhy(null)}>{t('取消', 'Cancel')}</button>
        </div>
      )}
      {edit && canPd && (
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', marginTop: 8, flexWrap: 'wrap', fontSize: 12 }}>
          {GATE_KEYS.map((g) => (
            <label key={g} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
              {kindsOf(g).map(lab).join(' · ')} {t('卡在', 'gates')}
              <select className="in sm" style={{ width: 'auto', maxWidth: 260 }} data-testid={`gate-row-${g}`} value={gi[g] >= 0 ? pk.schedule[gi[g]].id || '' : ''}
                onChange={(e) => dispatch(p.id, { type: 'setGateRow', pkg: pkgIdx, gate: g, row: e.target.value }, { onError: (m) => setToast(`⚠ ${m}`) })}>
                <option value="">{t('不卡', 'no stage')}</option>
                {stages.map(({ r }, n) => <option key={r.id || n} value={r.id || ''}>P{n + 1} {short(nm(r))}</option>)}
              </select>
              {t('前', '')}
            </label>
          ))}
          <span style={{ color: 'var(--text2)' }}>{t('只改这个项目的这个业务；默认值在「规则设置 · 交接会议」。', 'Changes this service in this project only; defaults are in Rules · Handover meetings.')}</span>
        </div>
      )}
    </div>
  );
}
