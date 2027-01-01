'use client';

/* ===== REQ-094 · 晋级路线(每级 4 段说明)、每一关并排的管理模块 / 1 对 1 提问 / 案例、知识库的「关键节点」「特别要注意」=====
   · LadderCard   「路径与评分表 · 晋级路线」最上面:职位顺着「下一级」排一排,点一个看这一级的 6 行(4 段说明 PD / BD 可改;区间、晋级条件是平台原有的,只读)
                  REQ-105:两条线(PM 线 / 工程师线)并排,窄屏上下排;两条线互不相通;工程师线不看 KPI,没有季度分区间
   · KbBlocks     业务关卡上方的两块:内容现读知识库(只有标题,点了打开那一篇),不另存
   · SideMods / SideFoot / SideModal   路径页每一关右边的管理模块、下面的 1 对 1 提问和案例;PD / BD 按「业务 × 关」改
   · StageSide    学员(和带教人看学员)在一关的详情里看到的那一块;参考方案只有带教人、评审人、PD / BD 拿得到(接口就不给别人)
   这些都只是说明:不改过关规则,管理模块过没过不卡这一关。 */
import React, { useEffect, useState } from 'react';
import { useStore } from '../../store';
import { useLang } from '@/lib/i18n';
import { LEVELS, bizLabel, stageNo, type StageId } from '@/lib/train';
import { POS_ROWS, ladderOrder, promoLines, type KbLite, type PosText, type SideStage, type SideStageId, type SideView } from '@/lib/ladder094';
import { POS_LINES, lineOfPos, type PosLine } from '@/lib/pos085';
import { DocPeek } from './DocPeek';
import { fieldL, td, trainAct, type Bundle, type PosInfo } from './shared';

const AMBER = { background: '#fbf0dc', color: '#a8690b' };
const TODO = ({ id }: { id?: string }) => { const { t } = useLang(); return <span className="badge" data-testid={id || 'todo-tag'} style={{ ...AMBER, fontSize: 11 }}>{t('待补充', 'To be added')}</span>; };
const stageName = (sid: string, lang: 'zh' | 'en') => (lang === 'zh' ? `关 ${stageNo(sid as StageId)}` : `Stage ${stageNo(sid as StageId)}`);

/* ── 晋级路线 ── */
export function LadderCard({ b, onData }: { b: Bundle; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const admin = b.me.admin;
  /* REQ-105:每条线各排各的(「下一级」只在同一条线里) */
  const lines = POS_LINES.map((l) => ({ l, order: ladderOrder((b.positions as (PosInfo & { key: string })[]).filter((p) => lineOfPos(p) === l.key)) }));
  const order = lines.flatMap((x) => x.order);
  const [sel, setSel] = useState<string>(order[0]?.pos.key || '');
  const [edit, setEdit] = useState<PosText | null>(null);
  const cur = order.find((x) => x.pos.key === sel) || order[0];
  useEffect(() => { setEdit(null); }, [sel]);
  if (!cur) return null;
  const pos = cur.pos;
  const side: PosLine = lineOfPos(pos);
  const text = b.posinfo?.[pos.key];
  const peopleAt = (key: string) => b.users.filter((u) => u.pmLevel === key).map((u) => u.name);
  const nameOf = (key: string) => b.positions.find((p) => p.key === key)?.name || key;
  const next = pos.next && b.positions.some((p) => p.key === pos.next) ? pos.next : '';
  const rule = next ? b.config.promo.find((p) => p.from === pos.key) : null;
  const crit = promoLines(rule, lang, (k) => bizLabel(k, lang), (v) => LEVELS[v]?.[lang === 'zh' ? 'zh' : 'en'] || '');
  const save = async (body: Record<string, unknown>, msg: string) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return; }
    onData(r.data); setEdit(null); setToast(msg);
  };
  const cell = (x: (typeof order)[number]) => {
    const names = peopleAt(x.pos.key);
    const on = x.pos.key === pos.key;
    return (
      /* 箭头和它前面的职位包在一起:窄屏换行时箭头跟着职位走,不会单独掉到下一行开头 */
      <div key={x.pos.key} style={{ display: 'flex', gap: 8, alignItems: 'stretch', flex: '1 1 130px', minWidth: 120, maxWidth: x.arrow ? 284 : 260 }}>
        <button data-testid="ladder-pos" data-key={x.pos.key} data-line={x.line ? '1' : '0'} data-side={lineOfPos(x.pos)} data-active={on ? '1' : '0'} onClick={() => setSel(x.pos.key)}
          style={{ flex: '1 1 auto', minWidth: 0, textAlign: 'left', padding: '10px 12px', borderRadius: 10, cursor: 'pointer',
            border: on ? '2px solid var(--navy900)' : x.line ? '1px solid var(--border)' : '1px dashed var(--border)', background: on ? '#f4f7fb' : '#fff' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy900)' }} data-testid="ladder-name">{x.pos.name}</div>
          <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 4, lineHeight: 1.5 }} data-testid="ladder-people">{names.length ? names.join(lang === 'zh' ? '、' : ', ') : '—'}</div>
        </button>
        {x.arrow && <span aria-hidden style={{ alignSelf: 'center', color: 'var(--text2)', fontSize: 16, flex: 'none' }}>→</span>}
      </div>
    );
  };
  return (
    <div className="panel clip" data-testid="ladder">
      <div className="panel-head" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span className="panel-title">{t('晋级路线', 'Career ladder')}</span>
        <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('点一个职位看这一级的说明。季度分区间和晋级条件是平台原有的(区间在「能力矩阵 → 管理职位」里改,晋级条件在下面改)。', 'Click a position to see what the level means. The score band and promotion criteria are the platform’s existing ones (edit the band under “Matrix → Manage positions”, the criteria below).')}</span>
      </div>
      {/* 两条线并排(窄屏自动上下排) */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 340px), 1fr))', gap: 12, padding: '12px 16px 4px' }} data-testid="ladder-row">
        {lines.map(({ l, order: ord }) => {
          const online = ord.filter((x) => x.line), offline = ord.filter((x) => !x.line);
          return (
            <div key={l.key} data-testid="ladder-line" data-line={l.key} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: '10px 12px', background: l.key === 'eng' ? '#f7faf8' : '#f8f9fc', minWidth: 0 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 8 }}>
                <b style={{ fontSize: 13, color: 'var(--navy900)' }} data-testid="ladder-line-name">{t(l.zh, l.en)}</b>
                <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{l.key === 'eng'
                  ? t('看技术方向和带教,不看 KPI', 'Technical directions and mentoring — no KPI')
                  : t('看 PM 能力矩阵、带教和 KPI', 'PM matrix, mentoring and KPI')}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'stretch' }}>
                {online.map(cell)}
                {offline.length > 0 && online.length > 0 && <span style={{ alignSelf: 'center', fontSize: 11.5, color: 'var(--text2)', padding: '0 4px' }}>{t('不在晋级线上:', 'Not on the ladder:')}</span>}
                {offline.map(cell)}
                {ord.length === 0 && <span style={{ fontSize: 12.5, color: 'var(--text2)' }} data-testid="ladder-line-empty">{t('这条线上还没有职位(在「能力矩阵 → 管理职位」里加)', 'No positions on this line yet (add them under “Matrix → Manage positions”)')}</span>}
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ padding: '4px 16px 10px', fontSize: 11.5, color: 'var(--text2)' }} data-testid="ladder-sep">
        {t('两条线互不相通:一个职位的「下一级」只能是同一条线上的职位;从一条线换到另一条线是转岗(在能力矩阵里改职位级别,要二次确认),原来那条线上的记录都留着。',
          'The two lines do not connect: a position’s next level is always on the same line. Moving a person from one line to the other is a transfer (change the position level in the matrix — you are asked to confirm) and the records from the line they leave are kept.')}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }} data-testid="ladder-table" data-key={pos.key}>
          <tbody>
            <tr>
              <td style={{ ...td, width: 170, fontWeight: 700, color: 'var(--navy900)' }} colSpan={2}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <span data-testid="ladder-title">{pos.name}</span>
                  <span className="badge" data-testid="ladder-title-line" style={{ background: side === 'eng' ? '#e6f2ec' : '#e7effa', color: side === 'eng' ? '#0f6a48' : '#2c5aa0', fontSize: 11 }}>{t(POS_LINES.find((x) => x.key === side)!.zh, POS_LINES.find((x) => x.key === side)!.en)}</span>
                  <div style={{ flex: 1 }} />
                  {admin && !edit && <button className="btn-line sm" data-testid="posinfo-edit" onClick={() => setEdit({ ...(text as PosText) })}>✎ {t('编辑这 4 段说明', 'Edit the 4 descriptions')}</button>}
                  {admin && !edit && text?.custom && <button className="btn-line sm" data-testid="posinfo-reset"
                    onClick={() => { if (window.confirm(t(`把「${pos.name}」的 4 段说明恢复成出厂的?现在填的会被换掉。`, `Restore the factory descriptions for “${pos.name}”? What is there now will be replaced.`))) save({ op: 'posInfoReset', pos: pos.key }, t('已恢复出厂内容', 'Factory text restored')); }}>{t('恢复出厂', 'Restore factory text')}</button>}
                  {admin && edit && <>
                    <button className="btn-line sm" onClick={() => setEdit(null)}>{t('取消', 'Cancel')}</button>
                    <button className="btn-navy sm" data-testid="posinfo-save" onClick={() => save({ op: 'posInfoSave', pos: pos.key, value: edit }, t('已保存', 'Saved'))}>{t('保存', 'Save')}</button>
                  </>}
                </div>
              </td>
            </tr>
            {POS_ROWS.map((r) => {
              const zh = text?.[`${r.k}Zh`] || '', en = text?.[`${r.k}En`] || '';
              const show = lang === 'zh' ? zh || en : en || zh;
              return (
                <tr key={r.k} data-testid="ladder-row-text" data-k={r.k}>
                  <td style={{ ...td, width: 170, color: 'var(--text2)', fontWeight: 600, verticalAlign: 'top' }}>{t(r.zh, r.en)}</td>
                  <td style={td}>
                    {edit ? (
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>
                        <textarea className="in sm" rows={2} value={edit[`${r.k}Zh`]} data-testid={`posinfo-${r.k}-zh`} placeholder={t('中文(空着 = 待补充)', 'Chinese (blank = to be added)')} onChange={(e) => setEdit({ ...edit, [`${r.k}Zh`]: e.target.value })} />
                        <textarea className="in sm" rows={2} value={edit[`${r.k}En`]} data-testid={`posinfo-${r.k}-en`} placeholder="English" onChange={(e) => setEdit({ ...edit, [`${r.k}En`]: e.target.value })} />
                      </div>
                    ) : show ? <span data-testid="ladder-text" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{show}</span> : <TODO />}
                  </td>
                </tr>
              );
            })}
            <tr data-testid="ladder-band">
              <td style={{ ...td, color: 'var(--text2)', fontWeight: 600 }}>{t('季度分区间', 'Quarterly score band')}</td>
              <td style={td}>{side === 'eng' ? <span style={{ color: 'var(--text2)' }} data-testid="ladder-band-na">{t('不设(工程师线不进 PM 的 KPI)', 'None (the engineer line is not in the PM KPI)')}</span>
                : pos.band ? <span className="tnum">{pos.band.lo} – {pos.band.hi}</span> : <span style={{ color: 'var(--text2)' }}>{t('没有设区间', 'No band set')}</span>}</td>
            </tr>
            <tr data-testid="ladder-promo" data-state={!next ? 'nonext' : crit.length ? 'ok' : 'todo'}>
              <td style={{ ...td, color: 'var(--text2)', fontWeight: 600, verticalAlign: 'top' }}>{t('晋级到下一级的条件', 'Criteria for the next level')}</td>
              <td style={td}>
                {!next ? <span style={{ color: 'var(--text2)' }}>{t('没有下一级', 'No next level')}</span> : (
                  <>
                    <div style={{ fontWeight: 600 }}>{pos.name} → {nameOf(next)}</div>
                    {crit.length ? crit.map((x, i) => <div key={i} data-testid="ladder-crit" style={{ marginTop: 2 }}>· {x}</div>) : <span className="badge" style={{ ...AMBER, fontSize: 11, marginTop: 4 }}>{t('还没填', 'Not set')}</span>}
                  </>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── 知识库的两块:关键节点(B、D 板块的文档)、特别要注意(W 板块的条目) ── */
function KbList({ list, onOpen }: { list: KbLite[]; onOpen: (id: string) => void }) {
  const { lang } = useLang();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginTop: 4 }}>
      {list.map((x) => (
        <button key={x.id} data-testid="kb-doc" data-id={x.id} onClick={() => onOpen(x.id)}
          style={{ textAlign: 'left', background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'var(--navy900)', fontSize: 12.5, textDecoration: 'underline', textUnderlineOffset: 3 }}>
          {lang === 'zh' ? x.title : x.titleEn || x.title}
        </button>
      ))}
    </div>
  );
}
export function KbBlocks({ b, biz, compact, onOpened }: { b: Bundle; biz: string; compact?: boolean; onOpened?: () => void }) {
  const { lang, t } = useLang();
  const { setView } = useStore();
  const [peek, setPeek] = useState<string | null>(null);
  const kb = b.kbNodes?.[biz];
  if (!kb) return null;   // PD / BD 后来加的业务:知识库里没有它的板块
  const empty = (sec: string) => (
    <div style={{ fontSize: 12.5, color: 'var(--text2)', marginTop: 4, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <span data-testid="kb-empty">{t('知识库里还没有', 'Nothing in the knowledge base yet')}</span>
      {b.me.admin && <button className="btn-line sm" data-testid="kb-go" data-sec={sec} onClick={() => setView({ name: 'knowledge', sub: `sec:${biz}:${sec}` })}>{t('去录入', 'Add it')} →</button>}
    </div>
  );
  const name = bizLabel(biz, lang);
  return (
    <div data-testid="kb-blocks" data-biz={biz} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: compact ? 10 : 16 }}>
      <div data-testid="kb-nodes">
        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{t(`${name}的关键节点`, `${name} — key checkpoints`)}
          <span style={{ fontWeight: 400, color: 'var(--text2)', fontSize: 11.5, marginLeft: 6 }}>{t('知识库 B、D 板块', 'knowledge base, sections B and D')}</span></div>
        {kb.nodes.length ? <KbList list={kb.nodes} onOpen={setPeek} /> : empty('B')}
      </div>
      <div data-testid="kb-watch">
        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy900)' }}>{t('特别要注意', 'Watch-outs')}
          <span style={{ fontWeight: 400, color: 'var(--text2)', fontSize: 11.5, marginLeft: 6 }}>{t('知识库 W 重点注意', 'knowledge base, section W')}</span></div>
        {kb.watch.length ? <KbList list={kb.watch} onOpen={setPeek} /> : empty('W')}
      </div>
      {peek && <DocPeek id={peek} onClose={() => { setPeek(null); onOpened?.(); }} />}
    </div>
  );
}

/* ── 路径页:一关右边的「管理模块」栏 ── */
const modLabel = (b: Bundle, id: string, lang: 'zh' | 'en') => {
  const m = b.config.mods.find((x) => x.id === id);
  return m ? `${id} ${lang === 'zh' ? m.zh : m.en || m.zh}` : id;
};
export function SideMods({ b, biz, sid, canEdit, onData }: { b: Bundle; biz: string; sid: SideStageId; canEdit: boolean; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const [open, setOpen] = useState(false);
  const s = b.side?.[biz]?.[sid];
  if (!s) return null;
  return (
    <div data-testid="side-mods" data-biz={biz} data-sid={sid} data-custom={s.custom ? '1' : '0'}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 11.5, fontWeight: 700, color: 'var(--text2)', marginTop: 4 }}>
        <span>{t('管理模块 · 同时修', 'Management modules to take alongside')}</span>
        <div style={{ flex: 1 }} />
        {canEdit && <button className="btn-line sm" data-testid="side-edit" onClick={() => setOpen(true)}>✎ {t('改', 'Edit')}</button>}
      </div>
      {s.mods.length ? s.mods.map((id) => {
        const m = b.config.mods.find((x) => x.id === id);
        const out = m ? (lang === 'zh' ? m.outZh || m.outEn : m.outEn || m.outZh) : '';
        /* 后面带上这个模块的产出:附录 E「管理侧的检查」就是对着它做过关检查(在模块库里做,不卡这一关) */
        return (
          <div key={id} data-testid="side-mod" data-id={id} style={{ fontSize: 12.5, padding: '3px 0', opacity: m?.off ? 0.6 : 1 }}>
            <span data-testid="side-mod-name">{modLabel(b, id, lang)}</span>{m?.off ? t('(已停用)', ' (switched off)') : ''}
            {out && <span style={{ color: 'var(--text2)', fontSize: 11.5 }} data-testid="side-mod-out"> · {t('产出', 'deliverable')} {out}</span>}
          </div>
        );
      }) : <div style={{ fontSize: 12.5, padding: '3px 0', color: 'var(--text2)' }} data-testid="side-mods-none">{t('这一关没有建议同时修的模块', 'No modules suggested for this stage')}</div>}
      <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 2 }}>{t('只修个人计划里排到的;过关检查在模块库里做,过没过不卡这一关', 'Only those in the personal plan are taken; the pass check is done in the module library and never blocks this stage')}</div>
      {open && <SideModal b={b} biz={biz} sid={sid} init={s} onClose={() => setOpen(false)} onData={(x) => { onData(x); setOpen(false); }} />}
    </div>
  );
}
/* 路径页:一关下面的 1 对 1 提问和案例(这一页只有 PD / BD 看得到,参考方案照常显示) */
export function SideFoot({ b, biz, sid }: { b: Bundle; biz: string; sid: SideStageId }) {
  const { lang, t } = useLang();
  const s = b.side?.[biz]?.[sid];
  if (!s) return null;
  const L = (zh: string, en: string) => (lang === 'zh' ? zh || en : en || zh);
  const ask = L(s.askZh, s.askEn), cs = L(s.caseZh, s.caseEn), key = L(s.keyZh, s.keyEn);
  return (
    <div data-testid="side-foot" style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--border)', fontSize: 12.5, lineHeight: 1.65 }}>
      <div data-testid="side-ask"><b>{t('1 对 1 的固定提问', '1-on-1 question')}:</b>{ask || <span style={{ color: 'var(--text2)' }}>{t('没有', 'None')}</span>}</div>
      {cs && <div data-testid="side-case" style={{ marginTop: 4 }}><b>{t('本关案例', 'Case for this stage')}:</b>{cs}</div>}
      {cs && key && <div data-testid="side-key" style={{ marginTop: 4, padding: '6px 10px', background: '#f6f4ee', borderRadius: 8 }}><b>{t('参考方案', 'Reference answer')}</b><span style={{ color: 'var(--text2)', fontSize: 11.5 }}> {t('(只有带教人、PD / BD 看得到)', '(mentors and PD / BD only)')}</span><div style={{ whiteSpace: 'pre-wrap' }}>{key}</div></div>}
    </div>
  );
}

function SideModal({ b, biz, sid, init, onClose, onData }: { b: Bundle; biz: string; sid: SideStageId; init: SideView; onClose: () => void; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [v, setV] = useState<SideStage>({ mods: init.mods, askZh: init.askZh, askEn: init.askEn, caseZh: init.caseZh, caseEn: init.caseEn, keyZh: init.keyZh, keyEn: init.keyEn });
  const [busy, setBusy] = useState(false);
  const run = async (body: Record<string, unknown>, msg: string) => {
    setBusy(true);
    const r = await trainAct(body);
    setBusy(false);
    if (!r.ok) { setToast(r.error); return; }
    setToast(msg); onData(r.data);
  };
  const toggle = (id: string) => setV((x) => ({ ...x, mods: x.mods.includes(id) ? x.mods.filter((y) => y !== id) : [...x.mods, id] }));
  const area = (k: keyof SideStage, rows: number, ph: string) => <textarea className="in sm" rows={rows} value={v[k] as string} placeholder={ph} data-testid={`side-${k}`} onChange={(e) => setV({ ...v, [k]: e.target.value })} />;
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 760, maxHeight: '88vh', overflow: 'auto' }} data-testid="side-modal">
        <h2 style={{ marginBottom: 4 }}>{bizLabel(biz, lang)} · {stageName(sid, lang)}</h2>
        <div className="msub">{t('只改这个业务的这一关。这些只是给带教人和学员看的说明,不改过关规则。', 'This changes only this stage of this service. It is guidance for mentors and learners and does not change how the stage is passed.')}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10 }}>
          <div style={fieldL}>{t('同时修的管理模块', 'Management modules to take alongside')}
            <div style={{ display: 'flex', gap: '6px 14px', flexWrap: 'wrap', fontWeight: 400, color: 'var(--text)' }}>
              {b.config.mods.filter((m) => !m.off || v.mods.includes(m.id)).map((m) => (
                <label key={m.id} style={{ display: 'flex', gap: 4, alignItems: 'center', fontSize: 12.5 }}>
                  <input type="checkbox" checked={v.mods.includes(m.id)} data-testid="side-mod-pick" data-id={m.id} onChange={() => toggle(m.id)} />{m.id} {lang === 'zh' ? m.zh : m.en || m.zh}{m.off ? t('(已停用)', ' (switched off)') : ''}
                </label>
              ))}
            </div>
          </div>
          <div style={fieldL}>{t('1 对 1 的固定提问(一句话)', '1-on-1 question (one sentence)')}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>{area('askZh', 2, '中文')}{area('askEn', 2, 'English')}</div>
          </div>
          <div style={fieldL}>{t('本关案例:题目(选填)', 'Case for this stage (optional)')}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>{area('caseZh', 3, '中文')}{area('caseEn', 3, 'English')}</div>
          </div>
          <div style={fieldL}>{t('本关案例:参考方案(只有带教人、PD / BD 看得到)', 'Reference answer (mentors and PD / BD only)')}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 6 }}>{area('keyZh', 3, '中文')}{area('keyEn', 3, 'English')}</div>
          </div>
        </div>
        <div className="modal-actions">
          {init.custom && <button className="btn-line" disabled={busy} data-testid="side-reset" style={{ marginRight: 'auto' }}
            onClick={() => { if (window.confirm(t('把这一关恢复成出厂内容?现在填的会被换掉。', 'Restore the factory content for this stage? What is there now will be replaced.'))) run({ op: 'sideReset', biz, sid }, t('已恢复出厂内容', 'Factory content restored')); }}>{t('恢复出厂', 'Restore factory content')}</button>}
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={busy} data-testid="side-save" onClick={() => run({ op: 'sideSave', biz, sid, value: v }, t('已保存', 'Saved'))}>{t('保存', 'Save')}</button>
        </div>
      </div>
    </div>
  );
}

/* ── 学员(或带教人看学员)在一关的详情里看到的:建议同时修的模块(计划里有的标出来,点了到模块库)、1 对 1 会问的问题、案例题目;
      参考方案只有 b.me.keys(带教人、评审人、PD / BD)的数据里有;下面是这个业务在知识库里的关键节点和注意事项 ── */
export function StageSide({ b, user, biz, sid, onOpened }: { b: Bundle; user: string; biz: string; sid: string; onOpened?: () => void }) {
  const { lang, t } = useLang();
  const { setView } = useStore();
  const s = b.side?.[biz]?.[sid as SideStageId];
  if (!s) return null;
  const mine = user === b.me.name;
  const plan = (mine ? b.myPlan?.cur : b.plans?.[user]?.cur) || null;
  const inPlan = new Map((plan?.cells || []).filter((c) => c.kind === 'mod' && !c.gone).map((c) => [c.ref, c.week]));
  const L = (zh: string, en: string) => (lang === 'zh' ? zh || en : en || zh);
  const ask = L(s.askZh, s.askEn), cs = L(s.caseZh, s.caseEn), key = L(s.keyZh, s.keyEn);
  return (
    <div data-testid="stage-side" data-biz={biz} data-sid={sid} style={{ marginTop: 12, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 10, background: '#fbfaf7', fontSize: 12.5, lineHeight: 1.65 }}>
      <div style={{ fontWeight: 700, color: 'var(--navy900)' }}>{t('这一关建议同时修的管理模块', 'Management modules suggested alongside this stage')}
        <span style={{ fontWeight: 400, color: 'var(--text2)', fontSize: 11.5, marginLeft: 6 }}>{mine ? t('不卡这一关;实际修哪几个看你的个人计划', 'They never block this stage; your personal plan decides which ones you take') : t('不卡这一关;实际修哪几个看个人计划', 'They never block this stage; the personal plan decides which ones are taken')}</span></div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
        {s.mods.length ? s.mods.map((id) => {
          const wk = inPlan.get(id);
          return (
            /* REQ-101:模块库只有 PD / BD —— 别人这里只是一个名字,点了不跳(自己要修的模块在「管理模块」那一块打开) */
            <button key={id} className="chip" data-testid="stage-side-mod" data-id={id} data-plan={wk != null ? '1' : '0'} data-link={b.me.admin ? '1' : '0'} disabled={!b.me.admin}
              title={b.me.admin ? t('到模块库看这个模块', 'Open this module in the module library') : undefined}
              onClick={b.me.admin ? () => setView({ name: 'training', sub: `mods:${id}` }) : undefined}
              style={{ ...(wk != null ? { borderColor: 'var(--navy900)', background: '#eef3fa', fontWeight: 600 } : {}), ...(b.me.admin ? {} : { cursor: 'default', opacity: 1 }) }}>
              {modLabel(b, id, lang)}{wk != null ? <span style={{ marginLeft: 6, fontSize: 11, color: '#2F6FB0' }}>{mine ? t(`在你的计划里 · 第 ${wk} 周`, `in your plan · week ${wk}`) : t(`在计划里 · 第 ${wk} 周`, `in the plan · week ${wk}`)}</span> : null}
            </button>
          );
        }) : <span style={{ color: 'var(--text2)' }}>{t('这一关没有', 'None for this stage')}</span>}
      </div>
      {ask && <div data-testid="stage-side-ask" style={{ marginTop: 8 }}><b>{mine ? t('1 对 1 会问', 'In the 1-on-1 you will be asked') : t('1 对 1 会问', '1-on-1 question')}:</b>{ask}</div>}
      {cs && <div data-testid="stage-side-case" style={{ marginTop: 4 }}><b>{t('本关案例', 'Case for this stage')}:</b>{cs}</div>}
      {cs && key && b.me.keys && <div data-testid="stage-side-key" style={{ marginTop: 4, padding: '6px 10px', background: '#f1eee6', borderRadius: 8 }}><b>{t('参考方案', 'Reference answer')}</b><span style={{ color: 'var(--text2)', fontSize: 11.5 }}> {t('(只有带教人、PD / BD 看得到)', '(mentors and PD / BD only)')}</span><div style={{ whiteSpace: 'pre-wrap' }}>{key}</div></div>}
      {b.kbNodes?.[biz] && <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px dashed var(--border)' }}><KbBlocks b={b} biz={biz} compact onOpened={onOpened} /></div>}
    </div>
  );
}
