'use client';

/* ===== REQ-085 · 管理职位 + 添加人员(两个弹窗,都只有 PD / BD 打得开;后端同样只认 PD / BD) =====
   管理职位:每个职位一行 —— 名称、季度积分区间、可当带教人、下一级、晋级条件填了没有。
     · 原来的 4 个不能改名、不能删;加出来的没人在用、也没有别的职位把它当下一级时可以删;
     · 积分区间和「规则设置 · KPI 规则」里的是同一份:在这里改 = 存一个今天生效的新规则版本(别的规则原样带过去);
     · 晋级条件在「路径与评分表 → 晋级条件」里按职位填,这里只显示 已有 / 去填 / 不需要。
   添加人员:把一个已有的账号加进培训名单 —— 职位级别、带教人(必选)、要不要开始新人期。
   REQ-105:职位分两条线(PM 线 / 工程师线),互不相通 ——
     · 新加的职位必须选线;原来的 4 个固定在 PM 线;自己加的可以换线(有人在用 = 这些人一起转岗,保存时再问一次);
     · 「下一级」的下拉里只有同一条线上的职位;换线时,它和别的线之间的「下一级」自动清掉;
     · 工程师线上的职位不进 PM 的 KPI,不填积分区间(原来填过的原样留着);
     · 给一个人选另一条线上的职位 = 转岗,先问一句(接口同样要确认)。 */
import React, { useMemo, useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { POS_LINES, POS_MAX, POS_NAME_MAX, crossesLine, lineChangeAsk, lineLabel, lineOfPos, newPosKey, type PosLine } from '@/lib/pos085';
import { roleTerm } from '@/lib/terms';
import { ladderOrder } from '@/lib/ladder094';
import { PosOptions, td, th, trainAct, type Bundle } from './shared';

interface Row { key: string; name: string; mentor: boolean; next: string; builtin: boolean; lo: string; hi: string; users: string[]; isNew: boolean; line: PosLine }
const numStr = (x: number | null | undefined) => (x == null ? '' : String(x));

export function PositionsModal({ b, onClose, onData }: { b: Bundle; onClose: () => void; onData: (b: Bundle) => void }) {
  const { t } = useLang();
  const { setToast, refreshKpiRules, setView } = useStore();
  const init = useMemo<Row[]>(() => b.positions.map((p) => ({
    key: p.key, name: p.name, mentor: !!p.mentor, next: p.next || '', builtin: !!p.builtin, lo: numStr(p.band?.lo), hi: numStr(p.band?.hi), users: p.users || [], isNew: false, line: lineOfPos(p),
  })), [b.positions]);
  const [rows, setRows] = useState<Row[]>(init);
  /* REQ-105:每条线里按「下一级」串起来的顺序排(和晋级路线页一样);只按打开时的样子算一次,编辑时行不来回跳,新加的排在那条线最后 */
  const order = useMemo(() => POS_LINES.flatMap((l) => ladderOrder(init.filter((x) => x.line === l.key)).map((x) => x.pos.key)), [init]);
  const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? order.length : i; };
  const [name, setName] = useState('');
  const [newLine, setNewLine] = useState<PosLine | ''>('');   // 新职位在哪条线上:必须选
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(rows) !== JSON.stringify(init);
  const up = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const add = () => {
    const n = name.replace(/\s+/g, ' ').trim();
    if (!n) { setToast(t('先写职位名称', 'Type a position name first')); return; }
    if (n.length > POS_NAME_MAX) { setToast(t(`职位名称最多 ${POS_NAME_MAX} 个字`, `A position name is ${POS_NAME_MAX} characters at most`)); return; }
    if (rows.some((r) => r.name.normalize('NFKC').toLowerCase() === n.normalize('NFKC').toLowerCase())) { setToast(t(`已经有「${n}」这个职位了`, `There is already a position called “${n}”`)); return; }
    if (rows.length >= POS_MAX) { setToast(t(`职位最多 ${POS_MAX} 个`, `${POS_MAX} positions at most`)); return; }
    if (!newLine) { setToast(t('先选这个职位在哪条线上(PM 线 / 工程师线)', 'Choose a line for this position first (PM line / Engineer line)')); return; }
    setRows([...rows, { key: newPosKey(rows.map((r) => r.key)), name: n, mentor: false, next: '', builtin: false, lo: '', hi: '', users: [], isNew: true, line: newLine }]);
    setName(''); setNewLine('');
  };
  /* 换线:它自己的「下一级」、别的职位指向它的「下一级」,只要跨了线就清掉(两条线互不相通) */
  const setLine = (key: string, line: PosLine) => setRows((rs) => rs.map((r) => {
    if (r.key === key) { const nx = rs.find((x) => x.key === r.next); return { ...r, line, next: nx && nx.line === line ? r.next : '' }; }
    return r.next === key && r.line !== line ? { ...r, next: '' } : r;
  }));
  /* 有人在用的职位换了线 = 这些人一起转岗 */
  const moved = rows.filter((r) => { const was = init.find((x) => x.key === r.key); return !!was && was.line !== r.line && r.users.length > 0; });
  const save = async () => {
    if (moved.length && !window.confirm(t(
      `${moved.map((r) => `「${r.name}」还有 ${r.users.length} 人在用(${r.users.join('、')}),要挪到${lineLabel(r.line, 'zh')}`).join(';')}。\n挪过去 = 这些人一起转岗:转到工程师线的不再出现在 PM 的 KPI 里,转到 PM 线的重新出现;原来的记录都留着。\n确定保存?`,
      `${moved.map((r) => `“${r.name}” is held by ${r.users.length} (${r.users.join(', ')}) and is being moved to the ${lineLabel(r.line, 'en')}`).join('; ')}.\nMoving it transfers those people too: on the engineer line they leave the PM KPI, on the PM line they appear again; their earlier records are kept.\nSave?`))) return;
    setBusy(true);
    const r = await trainAct({
      op: 'positions',
      list: rows.map((x) => ({ key: x.key, name: x.name, mentor: x.mentor, next: x.next, line: x.line })),
      bands: Object.fromEntries(rows.map((x) => [x.key, x.lo.trim() === '' && x.hi.trim() === '' ? null : { lo: x.lo.trim(), hi: x.hi.trim() }])),
      ...(moved.length ? { confirm: true } : {}),
    });
    setBusy(false);
    if (!r.ok) { setToast(r.error); return; }
    onData(r.data);
    await refreshKpiRules();   // 区间和职位清单在全局也有一份(KPI 看板、规则设置)
    setToast(t('职位已保存', 'Positions saved'));
    onClose();
  };
  const tag = (bg: string, color: string): React.CSSProperties => ({ background: bg, color, fontSize: 11, whiteSpace: 'nowrap' });
  const num: React.CSSProperties = { width: 62, textAlign: 'right' };

  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget && !dirty) onClose(); }}>
      <div className="modal" style={{ maxWidth: 1140, width: '100%', maxHeight: '90vh', overflow: 'auto' }} data-testid="pos-modal">
        <h2>{t('管理职位', 'Manage positions')}</h2>
        <div className="msub">{t('每个职位各有一套:KPI 季度积分区间、能不能当带教人、下一级是谁。晋级条件(矩阵要求、带过几名新人等)在「路径与评分表 → 晋级条件」里按职位填。',
          'Each position has its own quarterly KPI score range, whether it can mentor, and its next level. Promotion criteria (matrix levels, mentees and so on) are set per position under “Paths & rubrics → Promotion criteria”.')}</div>
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ width: '100%', minWidth: 960, borderCollapse: 'collapse' }} data-testid="pos-table">
            <thead>
              <tr>
                <th style={th}>{t('职位', 'Position')}</th>
                <th style={th}>{t('线', 'Line')}</th>
                <th style={th}>{t('季度积分区间', 'Quarterly score range')}</th>
                <th style={{ ...th, textAlign: 'center' }}>{t('可当带教人', 'Can mentor')}</th>
                <th style={th}>{t('下一级', 'Next level')}</th>
                <th style={th}>{t('晋级条件', 'Promotion criteria')}</th>
                <th style={th} />
              </tr>
            </thead>
            <tbody>
              {POS_LINES.flatMap((l) => rows.filter((x) => x.line === l.key).sort((x, y) => rank(x.key) - rank(y.key))).map((p) => {
                const usedAsNext = rows.filter((x) => x.next === p.key);
                const eng = p.line === 'eng';
                const hasPromo = b.config.promo.some((x) => x.from === p.key);
                const noBand = p.lo.trim() === '' && p.hi.trim() === '';
                return (
                  <tr key={p.key} data-testid="pos-row" data-key={p.key} data-name={p.name} data-line={p.line}>
                    <td style={td}>
                      <input className="in sm" style={{ width: 170 }} value={p.name} disabled={p.builtin} maxLength={POS_NAME_MAX} data-testid="pos-name"
                        title={p.builtin ? t('原来的职位,不能改名', 'One of the original positions — cannot be renamed') : ''} onChange={(e) => up(p.key, { name: e.target.value })} />
                      {p.isNew && <span className="badge" style={{ ...tag('#e7effa', '#2c5aa0'), marginLeft: 6 }}>{t('新', 'New')}</span>}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {p.builtin ? <span data-testid="pos-line-fixed" title={t('原来的职位,固定在 PM 线上', 'One of the original positions — always on the PM line')}>{t('PM 线', 'PM line')}</span> : (
                        <select className="in sm" style={{ width: 'auto' }} value={p.line} data-testid="pos-line" onChange={(e) => setLine(p.key, e.target.value as PosLine)}>
                          {POS_LINES.map((l) => <option key={l.key} value={l.key}>{t(l.zh, l.en)}</option>)}
                        </select>
                      )}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>
                      {eng ? <span data-testid="pos-band-na" style={{ color: 'var(--text2)', fontSize: 12 }}>{t('不设(工程师线不进 PM 的 KPI)', 'None (the engineer line is not in the PM KPI)')}</span> : <>
                        <input className="in sm tnum" style={num} inputMode="decimal" value={p.lo} placeholder={t('最低', 'Min')} data-testid="pos-lo" onChange={(e) => up(p.key, { lo: e.target.value })} />
                        <span style={{ margin: '0 5px' }}>–</span>
                        <input className="in sm tnum" style={num} inputMode="decimal" value={p.hi} placeholder={t('最高', 'Max')} data-testid="pos-hi" onChange={(e) => up(p.key, { hi: e.target.value })} />
                        {noBand && <span className="badge" data-testid="pos-noband" style={{ ...tag(p.builtin ? '#f1efea' : '#fbf0dc', p.builtin ? '#8A8478' : '#a8690b'), marginLeft: 6 }}>{p.builtin ? t('不设区间', 'No range') : t('还没填', 'Not set')}</span>}
                      </>}
                    </td>
                    <td style={{ ...td, textAlign: 'center' }}>
                      <input type="checkbox" checked={p.mentor} data-testid="pos-mentor" onChange={(e) => up(p.key, { mentor: e.target.checked })} />
                    </td>
                    <td style={td}>
                      <select className="in sm" style={{ width: 'auto', minWidth: 150 }} value={p.next} data-testid="pos-next" onChange={(e) => up(p.key, { next: e.target.value })}>
                        <option value="">{t('没有下一级', 'No next level')}</option>
                        {rows.filter((x) => x.key !== p.key && x.line === p.line).map((x) => <option key={x.key} value={x.key}>{x.name}</option>)}   {/* REQ-105:只列同一条线上的 */}
                      </select>
                    </td>
                    <td style={td} data-testid="pos-promo" data-state={!p.next ? 'nonext' : hasPromo ? 'ok' : 'todo'}>
                      {!p.next ? <span className="badge" style={tag('#f1efea', '#8A8478')}>{t('不需要', 'Not needed')}</span>
                        : hasPromo ? <span className="badge" style={tag('#e6f2ec', '#0f6a48')}>{t('已有', 'Set')}</span>
                        : <button className="badge" style={{ ...tag('#fbf0dc', '#a8690b'), cursor: 'pointer', border: 'none' }} data-testid="pos-promo-go"
                            title={t('到「路径与评分表 → 晋级条件」里填', 'Fill it in under “Paths & rubrics → Promotion criteria”')}
                            onClick={() => { if (dirty) { setToast(t('先点「保存」,再去填晋级条件', 'Save first, then fill in the promotion criteria')); return; } onClose(); setView({ name: 'training', sub: 'paths:promo' }); }}>{t('去填 →', 'Fill in →')}</button>}
                    </td>
                    <td style={{ ...td, fontSize: 11.5, minWidth: 90, maxWidth: 150, lineHeight: 1.4 }}>
                      {p.builtin ? null
                        : p.users.length ? <span style={{ color: 'var(--text2)' }} data-testid="pos-inuse" title={p.users.join(', ')}>{t(`${p.users.length} 人在用`, `Used by ${p.users.length}`)}</span>
                        : usedAsNext.length ? <span style={{ color: 'var(--text2)' }} data-testid="pos-isnext">{t(`是「${usedAsNext[0].name}」的下一级`, `Next level of “${usedAsNext[0].name}”`)}</span>
                        : <button className="btn-line sm danger" data-testid="pos-del" onClick={() => setRows(rows.filter((x) => x.key !== p.key))}>{t('删除', 'Delete')}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <input className="in sm" style={{ flex: 1, minWidth: 200 }} value={name} maxLength={POS_NAME_MAX} placeholder={t('新职位名称,例如 Lead Engineer', 'New position, e.g. Lead Engineer')} data-testid="pos-new-name"
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add(); }} />
          <select className="in sm" style={{ width: 'auto' }} value={newLine} data-testid="pos-new-line" aria-label={t('在哪条线上', 'Which line')} onChange={(e) => setNewLine(e.target.value as PosLine | '')}>
            <option value="">{t('— 选线(必选)—', '— choose a line (required) —')}</option>
            {POS_LINES.map((l) => <option key={l.key} value={l.key}>{t(l.zh, l.en)}</option>)}
          </select>
          <button className="btn-line sm" data-testid="pos-add" onClick={add}>＋ {t('增加职位', 'Add position')}</button>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text2)', marginTop: 10, lineHeight: 1.7 }}>
          <div>· {t('积分区间和「规则设置 · KPI 规则」里的级别区间是同一份。在这里改了区间,会存成一个今天生效的新规则版本(别的规则不变)。两格都空着 = 不设区间,KPI 看板不显示「低于 / 区间内 / 高于」。',
            'The ranges here are the same ones as under “Rules · KPI rules”. Changing a range saves a new rule version effective today (nothing else in the rules changes). Leave both ends empty for no range — the KPI board then shows no “below / in / above”.')}</div>
          <div data-testid="pos-line-note">· {t('职位分两条线:PM 线和工程师线,互不相通 ——「下一级」只能选同一条线上的职位。新加的职位必须选线。工程师线上的人不进 PM 的 KPI,所以不填积分区间。把有人在用的职位挪到另一条线 = 这些人一起转岗,保存时会再问一次。',
            'Positions sit on two lines — the PM line and the engineer line — which do not connect: a next level must be on the same line. A new position must be given a line. People on the engineer line are not in the PM KPI, so those positions have no score range. Moving a position that people hold to the other line transfers those people too; you are asked again when saving.')}</div>
          <div>· {t('原来的 4 个职位不能改名、不能删。自己加的职位:有人在用、或者是别的职位的下一级时不能删。', 'The four original positions cannot be renamed or deleted. A position you added cannot be deleted while someone holds it or while it is another position\'s next level.')}</div>
          <div>· {t('「可当带教人」取消以后:已经在带的人不受影响,只是不能再被新指定。PD / BD 永远可以当带教人。', 'After “Can mentor” is unticked, current mentees are unaffected — the person just cannot be newly assigned. PD / BD can always mentor.')}</div>
        </div>
        <div className="modal-actions">
          <button className="btn-line" onClick={() => { if (!dirty || confirm(t('不保存就关闭?', 'Close without saving?'))) onClose(); }}>{dirty ? t('取消', 'Cancel') : t('关闭', 'Close')}</button>
          <button className="btn-navy" disabled={!dirty || busy} data-testid="pos-save" onClick={save}>{t('保存', 'Save')}</button>
        </div>
      </div>
    </div>
  );
}

export function AddPersonModal({ b, onClose, onData }: { b: Bundle; onClose: () => void; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [who, setWho] = useState(b.addable[0]?.name || '');
  const acct = b.addable.find((a) => a.name === who);
  const [level, setLevel] = useState<string | null>(null);   // null = 跟着所选账号现在的职位级别
  const [mentor, setMentor] = useState('');
  const [novice, setNovice] = useState(true);
  const [busy, setBusy] = useState(false);
  const lv = level ?? (acct?.pmLevel || '');
  const mentors = b.users.filter((u) => u.eligible && u.name !== who);
  const f: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, marginTop: 12 };
  const lab: React.CSSProperties = { fontSize: 12, fontWeight: 600, color: 'var(--text2)' };
  const radio: React.CSSProperties = { display: 'flex', gap: 6, alignItems: 'center', fontSize: 13 };
  const submit = async () => {
    if (!mentor) { setToast(t('请选带教人', 'Choose a mentor')); return; }
    /* REQ-105:选的职位和这个人现在的不在一条线上 = 转岗(以前没选级别的算 PM 这边),先问一句 */
    const cross = crossesLine(b.positions, acct?.pmLevel || '', lv);
    if (cross && !window.confirm(lineChangeAsk(b.positions, who, acct?.pmLevel || '', lv, lang))) return;
    setBusy(true);
    const r = await trainAct({ op: 'addPerson', user: who, level: lv, mentor, novice, ...(cross ? { confirm: true } : {}) });
    setBusy(false);
    if (!r.ok) { setToast(r.error); return; }
    onData(r.data);
    setToast(t(`${who} 已加入培训名单,带教人 ${mentor}`, `${who} added to the training list — mentor: ${mentor}`));
    onClose();
  };
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 480, width: '94vw' }} data-testid="add-modal">
        <h2>{t('添加人员', 'Add a person')}</h2>
        <div className="msub">{t('把一个已有的账号加进培训名单和能力矩阵。', 'Put an existing account on the training list and into the matrix.')}</div>
        {b.addable.length === 0 ? (
          <div style={{ padding: '18px 0', fontSize: 13, color: 'var(--text2)' }} data-testid="add-none">{t('能加的账号都已经在培训名单里了。要加新人,先到「用户管理」建账号。', 'Every eligible account is already on the training list. To add someone new, create the account under “Users” first.')}</div>
        ) : (
          <>
            <label style={f}>
              <span style={lab}>{t('账号', 'Account')}</span>
              <select className="in" value={who} data-testid="add-user" onChange={(e) => { setWho(e.target.value); setLevel(null); if (e.target.value === mentor) setMentor(''); }}>
                {b.addable.map((a) => <option key={a.name} value={a.name}>{a.name} · {a.position || roleTerm(a.role, lang)}</option>)}
              </select>
              <span style={{ fontSize: 11.5, color: 'var(--text2)' }}>{t('找不到人?先到「用户管理」建账号。已删除、已停用的账号、PD / BD、已经在名单里的人不在这里。', 'Cannot find someone? Create the account under “Users” first. Deleted or disabled accounts, PD / BD and people already on the list are not shown.')}</span>
            </label>
            <label style={f}>
              <span style={lab}>{t('职位级别', 'Position level')}</span>
              <select className="in" value={lv} data-testid="add-level" onChange={(e) => setLevel(e.target.value)}>
                <option value="">—</option>
                <PosOptions positions={b.positions} />
              </select>
              {lineOfPos(b.positions.find((p) => p.key === lv) || { key: '' }) === 'eng' && lv && <span style={{ fontSize: 11.5, color: 'var(--text2)' }} data-testid="add-eng-note">{t('工程师线:不进 PM 的 KPI(项目权限、排期、周报不受影响)。', 'Engineer line: not part of the PM KPI (project permissions, schedules and weekly reports are unaffected).')}</span>}
            </label>
            <label style={f}>
              <span style={lab}>{t('带教人(必选)', 'Mentor (required)')}</span>
              <select className="in" value={mentor} data-testid="add-mentor" onChange={(e) => setMentor(e.target.value)}>
                <option value="">{t('— 选带教人 —', '— choose a mentor —')}</option>
                {mentors.map((m) => <option key={m.name} value={m.name}>{m.name}</option>)}
              </select>
            </label>
            <div style={f}>
              <span style={lab}>{t('新人期', 'Induction')}</span>
              <label style={radio}><input type="radio" name="add-novice" checked={novice} data-testid="add-novice-yes" onChange={() => setNovice(true)} />{t('开始新人期(从今天起算,走关 0 → 出关考核)', 'Start the induction (from today: Stage 0 → exit assessment)')}</label>
              <label style={radio}><input type="radio" name="add-novice" checked={!novice} data-testid="add-novice-no" onChange={() => setNovice(false)} />{t('不走新人期(老员工,直接进矩阵)', 'No induction (existing staff — straight into the matrix)')}</label>
            </div>
          </>
        )}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{b.addable.length ? t('取消', 'Cancel') : t('关闭', 'Close')}</button>
          {b.addable.length > 0 && <button className="btn-navy" disabled={!mentor || busy} data-testid="add-save" title={!mentor ? t('请选带教人', 'Choose a mentor') : ''} onClick={submit}>{t('添加', 'Add')}</button>}
        </div>
      </div>
    </div>
  );
}
