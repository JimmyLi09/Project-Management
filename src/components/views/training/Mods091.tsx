'use client';

/* ===== REQ-091 · 模块库 =====
   代替原来的「6 个月课程」页签;「路径与评分表」里的「必修模块」那一块也搬到这里。两组:
   - 管理模块 M0 – M8(PD / BD 可以改文字、挂教材、新增、停用;有人修过的不能删;M0、M3、M5、M7 是出关考核前提,不能停用)。
     M3、M5、M7 各带一个实操任务 = 原来的必修模块 m3、m2、m1(任务说明、演练题、评分表、评分要点原样,在这里改)。
   - 技能模块 S1 – S7 = 原来的 7 门课程(课次、点名、考核、学员名单都不变,只是编号和叫法变了)。
   谁看得到:PD / BD 能改;带教人只读、看得到评分要点;其他人只读、看不到评分要点和演练题(后端不下发,沿用原来的遮挡规则)。
   学员名单、点名、考核记录照 REQ-083 只给 PD / BD;别的人只看到技能模块的清单,自己参加的在「我的培训」里。 */
import React, { useEffect, useMemo, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { isCoreMod, type MMod, type ModState } from '@/lib/mods091';
import type { TModule } from '@/lib/train068cfg';
import { fieldL, td, th, trainAct, type Bundle } from './shared';
import { useMine } from '../../mine096';
import { ContentBlock, type Content } from './Paths068';
import { modLabel } from './PersonMods091';
import Courses from './Courses';
import { DocPeek } from './DocPeek';

const GREY = '#8A8478';
type KbLite = { id: string; title: string };
const BLANK: MMod = { id: '', zh: '', en: '', outZh: '', outEn: '', passZh: '', passEn: '', noteZh: '', noteEn: '', docs: [], task: '' };

function ModForm({ init, docs, titles, onSave, onCancel }: { init: MMod; docs: KbLite[] | null; titles: Record<string, string>; onSave: (m: MMod) => Promise<boolean>; onCancel: () => void }) {
  const { t } = useLang();
  const [d, setD] = useState<MMod>(init);
  const [add, setAdd] = useState('');
  const inp = (k: 'zh' | 'en' | 'outZh' | 'outEn' | 'passZh' | 'passEn' | 'noteZh' | 'noteEn', label: string, area?: boolean) => (
    <label style={{ ...fieldL, flex: 1, minWidth: 240 }}>{label}
      {area
        ? <textarea className="in" style={{ minHeight: 60, fontSize: 12.5, fontFamily: 'inherit' }} value={d[k]} data-testid={`mod-f-${k}`} onChange={(e) => setD({ ...d, [k]: e.target.value })} />
        : <input className="in sm" value={d[k]} data-testid={`mod-f-${k}`} onChange={(e) => setD({ ...d, [k]: e.target.value })} />}
    </label>
  );
  const title = (id: string) => docs?.find((x) => x.id === id)?.title || titles[id] || id;
  return (
    <div style={{ padding: '12px 18px', background: '#fbf3e6', display: 'flex', flexDirection: 'column', gap: 10, borderTop: '1px solid var(--row-line)' }} data-testid="mod-form">
      <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{init.id ? t(`编辑 ${init.id}`, `Edit ${init.id}`) : t('新增管理模块(编号接着往下排)', 'New management module (the next number is assigned)')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{inp('zh', t('名称(中文)', 'Name (Chinese)'))}{inp('en', 'Name (English)')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{inp('outZh', t('产出(中文)', 'Deliverable (Chinese)'))}{inp('outEn', 'Deliverable (English)')}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{inp('passZh', t('过关标准(中文)', 'Pass standard (Chinese)'), true)}{inp('passEn', 'Pass standard (English)', true)}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{inp('noteZh', t('说明(选填,中文)', 'Notes (optional, Chinese)'), true)}{inp('noteEn', 'Notes (optional, English)', true)}</div>
      <div style={fieldL}>
        {t('教材(知识库文档,可以挂 0 到多篇)', 'Reading (knowledge-base documents, none or several)')}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontWeight: 400 }}>
          {d.docs.map((id) => (
            <span key={id} className="badge" data-testid="mod-f-doc" data-id={id} style={{ background: 'var(--card)', border: '1px solid var(--border)', color: 'var(--text)' }}>
              📄 {title(id)} <button style={{ background: 'none', border: 0, cursor: 'pointer', color: '#98342b', padding: 0 }} title={t('拿掉', 'Remove')} onClick={() => setD({ ...d, docs: d.docs.filter((x) => x !== id) })}>✕</button>
            </span>
          ))}
          <select className="in sm" style={{ maxWidth: 320 }} value={add} data-testid="mod-f-doc-pick" onChange={(e) => { const id = e.target.value; if (id && !d.docs.includes(id)) setD({ ...d, docs: [...d.docs, id] }); setAdd(''); }}>
            <option value="">{docs ? t('＋ 挂一篇知识库文档…', '＋ Attach a knowledge-base document…') : t('加载中…', 'Loading…')}</option>
            {(docs || []).filter((x) => !d.docs.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn-navy sm" data-testid="mod-f-save" onClick={async () => { if (await onSave(d)) onCancel(); }}>{t('保存', 'Save')}</button>
        <button className="btn-line sm" onClick={onCancel}>{t('取消', 'Cancel')}</button>
      </div>
    </div>
  );
}

export default function ModLibrary({ b, onData, focus }: { b: Bundle; onData: (b: Bundle) => void; focus?: string }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const minePage = useMine();   // REQ-096:「我的成长」或「我的培训」
  const admin = b.me.admin;
  const [open, setOpen] = useState<string | null>(focus || null);
  /* REQ-094:从关卡里点一个模块过来(网址里带着模块编号)—— 展开它、滚到它那里 */
  useEffect(() => {
    if (!focus) return;
    setOpen(focus);
    document.querySelector(`[data-testid="mmod"][data-id="${focus.replace(/[^A-Za-z0-9]/g, '')}"]`)?.scrollIntoView({ block: 'center' });
  }, [focus]);
  const [edit, setEdit] = useState<string | null>(null);   // 模块 id;'' = 新增
  const [peek, setPeek] = useState<string | null>(null);
  const [docs, setDocs] = useState<KbLite[] | null>(null);
  const [noteEdit, setNoteEdit] = useState<{ zh: string; en: string } | null>(null);
  const L = (zh: string, en: string) => (lang === 'zh' ? zh : en || zh);
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); return true;
  };
  /* 挂教材用的知识库文档清单:只在 PD / BD 打开编辑时取一次 */
  useEffect(() => {
    if (!admin || edit == null || docs) return;
    fetch('/api/kb').then((r) => (r.ok ? r.json() : null)).then((j) => setDocs(((j?.docs || []) as KbLite[]).map((x) => ({ id: x.id, title: x.title })))).catch(() => setDocs([]));
  }, [admin, edit, docs]);
  /* 「在谁那里」:我看得到的人里(PD / BD = 所有人;带教人 = 自己带的;其他人 = 自己),谁要修 / 修过这个模块 */
  const holders = useMemo(() => {
    const map: Record<string, { user: string; state: ModState; taskState: string }[]> = {};
    const seen = new Set<string>();
    for (const p of b.people) { seen.add(p.user); for (const m of p.exit?.mods || []) if (m.on) (map[m.id] ||= []).push({ user: p.user, state: m.state, taskState: m.taskState }); }
    if (!seen.has(b.me.name)) for (const m of b.myMods) (map[m.id] ||= []).push({ user: b.me.name, state: m.state, taskState: m.taskState });
    return map;
  }, [b]);
  const saveTask = (id: string) => async (c: Content) => run({ op: 'config', part: 'modules', value: b.config.modules.map((m): TModule => (m.id === id ? { ...m, ...c, descZh: c.descZh || '', descEn: c.descEn || '', keyZh: c.keyZh || '', keyEn: c.keyEn || '' } : m)) });
  const mods = b.config.mods;
  const mine = new Set(b.config.courses.filter((c) => c.participants.includes(b.me.name)).map((c) => c.id));
  const examText = (e: string) => (e === 'pass' ? t('考核:通过 / 未通过', 'Assessment: pass / fail') : e === 'rubric' ? t('考核:讲解评分表', 'Assessment: presentation rubric') : e === 'auto' ? t('不单独打分:实体模型到「可独立」就算完成', 'No separate score: done when Scale models reach “Independent”') : t('没有考核', 'No assessment'));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }} data-testid="mod-library">
      {/* ── 管理模块 ── */}
      <div className="panel clip" data-testid="mmods">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('管理模块', 'Management modules')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1, minWidth: 240 }}>
            {t('每个模块做出一样东西,带教人或 PD / BD 对照「过关标准」做过关检查。M0、M3、M5、M7 新人期都要修,是出关考核的前提;别的模块由带教人或 PD / BD 给某个人开,不卡任何关卡。没有课次和点名。',
              'Each module produces one deliverable that the mentor or PD / BD checks against the pass standard. M0, M3, M5 and M7 are taken by everyone in the induction and are exit-assessment prerequisites; the others are opened for a person by the mentor or PD / BD and gate nothing. No lessons, no attendance.')}
          </span>
          {admin && edit !== '' && <button className="btn-navy sm" data-testid="mod-add" onClick={() => { setEdit(''); setOpen(null); }}>＋ {t('新增模块', 'New module')}</button>}
        </div>
        {edit === '' && <ModForm init={BLANK} docs={docs} titles={b.modDocs} onCancel={() => setEdit(null)} onSave={(m) => run({ op: 'modSave', mod: m })} />}
        {mods.map((m) => {
          const who = holders[m.id] || [];
          const tdef = m.task ? b.config.modules.find((x) => x.id === m.task) : undefined;
          const used = b.modUsed.includes(m.id), core = isCoreMod(m.id);
          const isOpen = open === m.id;
          if (edit === m.id) return <ModForm key={m.id} init={m} docs={docs} titles={b.modDocs} onCancel={() => setEdit(null)} onSave={(x) => run({ op: 'modSave', mod: x })} />;
          return (
            <div key={m.id} data-testid="mmod" data-id={m.id} data-off={m.off ? '1' : '0'} style={{ borderTop: '1px solid var(--row-line)', opacity: m.off ? 0.6 : 1 }}>
              <div style={{ padding: '12px 18px' }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span className="badge tnum" style={{ background: 'var(--navy900)', color: '#fff', fontWeight: 700 }}>{m.id}</span>
                  <b style={{ fontSize: 13.5, color: 'var(--navy900)' }} data-testid="mmod-name">{L(m.zh, m.en)}</b>
                  {core && <span className="badge" style={{ background: '#e6eef8', color: '#2F6FB0' }} data-testid="mmod-core">{t('出关考核前提', 'Exit prerequisite')}</span>}
                  {tdef && <span className="badge" style={{ background: 'var(--hover-bg)', color: 'var(--text)' }} data-testid="mmod-hastask">{t('带实操任务', 'Has a practical task')}</span>}
                  {m.off && <span className="badge" style={{ background: '#f1efea', color: GREY }} data-testid="mmod-off">{t('已停用', 'Switched off')}</span>}
                  <div style={{ flex: 1 }} />
                  <button className="btn-line sm" data-testid="mmod-open" onClick={() => setOpen(isOpen ? null : m.id)}>{isOpen ? t('收起', 'Hide') : t('展开', 'Details')}</button>
                  {admin && <button className="btn-line sm" data-testid="mmod-edit" onClick={() => { setEdit(m.id); setOpen(null); }}>✎ {t('编辑', 'Edit')}</button>}
                  {admin && !core && <button className="btn-line sm" data-testid="mmod-toggle" onClick={() => run({ op: 'modOff', mod: m.id, off: !m.off })}>{m.off ? t('启用', 'Switch on') : t('停用', 'Switch off')}</button>}
                  {admin && !core && !used && <button className="btn-line sm danger" data-testid="mmod-del" onClick={() => { if (window.confirm(t(`删除 ${m.id}「${m.zh}」?还没有人修过,删了不留记录。`, `Delete ${m.id} “${m.en || m.zh}”? Nobody has taken it, so nothing is kept.`))) run({ op: 'modDel', mod: m.id }); }}>{t('删除', 'Delete')}</button>}
                </div>
                <div style={{ fontSize: 12.5, marginTop: 6, lineHeight: 1.7, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '2px 18px' }}>
                  <div><span style={{ color: 'var(--text2)', fontWeight: 600 }}>{t('产出', 'Deliverable')}</span>　<span data-testid="mmod-out">{L(m.outZh, m.outEn)}</span></div>
                  <div><span style={{ color: 'var(--text2)', fontWeight: 600 }}>{t('过关标准', 'Pass standard')}</span>　<span data-testid="mmod-pass">{L(m.passZh, m.passEn)}</span></div>
                </div>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }} data-testid="mmod-who">
                  <span style={{ fontWeight: 600 }}>{t('在谁那里', 'With')}</span>
                  {who.length === 0 ? <span>{t('现在没有人在修', 'nobody at the moment')}</span> : who.map((w) => {
                    const [txt, color, bg] = modLabel(w, t);
                    return <span key={w.user} className="badge" data-testid="mmod-holder" data-user={w.user} data-state={w.state} style={{ background: bg, color, height: 22, fontSize: 11 }}>{w.user} · {txt}</span>;
                  })}
                </div>
                {m.docs.length > 0 && (
                  <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 4 }} data-testid="mmod-docs">
                    <span style={{ fontWeight: 600 }}>{t('教材', 'Reading')}</span>　{m.docs.map((id, i) => (
                      <React.Fragment key={id}>{i > 0 && ' · '}<button style={{ background: 'none', border: 0, padding: 0, color: 'var(--navy700, #2c5aa0)', cursor: 'pointer', fontSize: 12 }} data-testid="mmod-doc" onClick={() => setPeek(id)}>📄 {b.modDocs[id] || id}</button></React.Fragment>
                    ))}
                  </div>
                )}
                {isOpen && (
                  <div style={{ marginTop: 8, fontSize: 12.5, lineHeight: 1.7 }} data-testid="mmod-detail">
                    {L(m.noteZh, m.noteEn).trim() ? <div data-testid="mmod-note"><span style={{ color: 'var(--text2)', fontWeight: 600 }}>{t('说明', 'Notes')}</span>　{L(m.noteZh, m.noteEn)}</div> : null}
                    {m.docs.length === 0 && <div style={{ color: 'var(--text2)' }}>{t('还没有挂教材。', 'No reading attached yet.')}{admin ? t('点「编辑」可以挂知识库文档。', ' Use Edit to attach knowledge-base documents.') : ''}</div>}
                    {!tdef && <div style={{ color: 'var(--text2)' }}>{t('这个模块没有实操任务:过关检查过了就算过关。', 'This module has no practical task: it is passed once the check is passed.')}</div>}
                    {admin && used && !core && <div style={{ color: 'var(--text2)' }} data-testid="mmod-used">{t('有人修过或正在修,不能删,只能停用。', 'Someone has taken or is taking it — it can be switched off but not deleted.')}</div>}
                    {core && <div style={{ color: 'var(--text2)' }}>{t('出关考核的前提,不能停用、不能删。', 'An exit-assessment prerequisite — it cannot be switched off or deleted.')}</div>}
                  </div>
                )}
              </div>
              {/* 实操任务 = 原来的必修模块:任务说明、演练题、评分表、评分要点(以前在「路径与评分表」里) */}
              {isOpen && tdef && (
                <div style={{ background: 'var(--hover-bg)' }} data-testid="mmod-task">
                  <ContentBlock id={tdef.id} c={tdef} tagText={t('实操任务', 'Practical task')} admin={admin} keys={b.me.keys} hasDesc hasKey onSave={saveTask(tdef.id)} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ── 技能模块 ── */}
      <div className="panel clip" data-testid="smods">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' }}>
          <span className="panel-title">{t('技能模块', 'Skill modules')}</span>
          <span style={{ fontSize: 11.5, color: 'var(--text2)', flex: 1, minWidth: 240 }}>
            {t('原来的 7 门课程,编号改成 S1 – S7,课次、点名、考核、学员名单都不变。不是固定的一套:谁修哪几门看学员名单。', 'The former 7 courses, renumbered S1 – S7; lessons, attendance, assessments and participant lists are unchanged. Not a fixed set: the participant lists decide who takes what.')}
          </span>
        </div>
        <div style={{ padding: '10px 18px', fontSize: 12.5, color: 'var(--text2)', borderTop: '1px solid var(--row-line)' }} data-testid="smods-note">
          {noteEdit ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <input className="in sm" value={noteEdit.zh} data-testid="smods-note-zh" onChange={(e) => setNoteEdit({ ...noteEdit, zh: e.target.value })} placeholder={t('说明(中文)', 'Note (Chinese)')} />
              <input className="in sm" value={noteEdit.en} data-testid="smods-note-en" onChange={(e) => setNoteEdit({ ...noteEdit, en: e.target.value })} placeholder="Note (English)" />
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn-navy sm" data-testid="smods-note-save" onClick={async () => { if (await run({ op: 'config', part: 'coursesNote', value: noteEdit })) setNoteEdit(null); }}>{t('保存', 'Save')}</button>
                <button className="btn-line sm" onClick={() => setNoteEdit(null)}>{t('取消', 'Cancel')}</button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span data-testid="smods-note-text">{L(b.config.coursesNote.zh, b.config.coursesNote.en)}</span>
              {admin && <button className="btn-line sm" data-testid="smods-note-edit" onClick={() => setNoteEdit({ ...b.config.coursesNote })}>✎ {t('改说明', 'Edit note')}</button>}
            </div>
          )}
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="smods-list">
            <thead><tr>
              <th style={th}>{t('编号', 'No.')}</th><th style={th}>{t('技能模块', 'Skill module')}</th><th style={th}>{t('课次', 'Lessons')}</th><th style={th}>{t('考核', 'Assessment')}</th>
              {!admin && <th style={th}>{t('我', 'Me')}</th>}
            </tr></thead>
            <tbody>
              {b.skills.map((c) => (
                <tr key={c.id} data-testid="smod" data-id={c.id} data-code={c.code}>
                  <td style={td}><span className="badge tnum" style={{ background: 'var(--hover-bg)', color: 'var(--text)', fontWeight: 700 }}>{c.code}</span></td>
                  <td style={td}><b>{L(c.zh, c.en)}</b></td>
                  <td style={td} className="tnum">{c.lessons ? t(`${c.lessons} 课`, `${c.lessons}`) : '—'}</td>
                  <td style={td}>{examText(c.exam)}</td>
                  {!admin && <td style={td} data-testid="smod-mine">{mine.has(c.id) ? <span style={{ color: '#0f6a48', fontWeight: 600 }}>✓ {t(`我在修(进度在「${minePage.name}」)`, `I take this (progress in ${minePage.name})`)}</span> : <span style={{ color: 'var(--text2)' }}>—</span>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {/* 学员名单、点名、考核:只有 PD / BD(REQ-083 不变),就是原来「6 个月课程」那一页 */}
      {admin && <Courses b={b} onData={onData} bare />}
      {peek && <DocPeek id={peek} onClose={() => setPeek(null)} />}
    </div>
  );
}
