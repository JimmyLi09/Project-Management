'use client';

/* ===== REQ-096 · 成长档案里「关卡」那一块:带教人、PD / BD 看一个人 =====
   原来在「待我评估」里点名字后展开的那一段,原样搬过来(功能、test id 都没变):
   这个人的关卡(只读进度)、不用提交的实操直接签核、开下一级业务路径、每周带教的趋势图、额外培训内容、管理模块(过关检查、实操任务打分、开模块)。
   个人计划、管理行为评分与补训在成长档案里各有自己的一块,不在这里。
   没有关卡的人(已转正、没开业务路径的在职 PM):一句话 + 还是可以开业务路径、开管理模块。 */
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { TRAIN_BIZ_KEYS, bizLabel, type PersonView, type StageView } from '@/lib/train';
import { StageDetail, StageGrid, PersonHeader } from './Mine';
import { ExitPanel, NoviceBoard } from './Exit068';
import { PersonMods } from './PersonMods091';
import { CoachPeek } from '../../Coach080';
import { stageLabel, trainAct, type Bundle } from './shared';
import { BizModal } from './Biz086';
import { ExtraBlock } from './Extra087';
import { EngPath107 } from './EngPath107';
import { E0Extra108, PickedPanel108 } from './Picks108';
const ADD_BIZ = '__add__';   // REQ-086:「选业务」下拉里的「+ 添加业务…」

export function PersonStages({ b, person, onData }: { b: Bundle; person: PersonView; onData: (b: Bundle) => void }) {
  const { lang, t } = useLang();
  const { setToast } = useStore();
  const [sel, setSel] = useState<string | null>(null);
  const [newBiz, setNewBiz] = useState('');
  const [addBiz, setAddBiz] = useState(false);
  const [comment, setComment] = useState('');
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); setComment('');
    return true;
  };
  const cur = person.stages.find((s) => s.key === sel) || person.stages.find((s) => s.status === 'open') || person.stages[0] || null;
  /* REQ-107:职位级别在工程师线上的人 —— 工程师的关 E0 – E3、转正(签核、定级、加开方向都在这一块里);
     PM 的关卡、开业务路径、每周带教的趋势图不出现(每周带教是给 PM 的,文档 2.8)。额外培训内容照旧;开给他的管理模块(有才显示)照旧。 */
  /* 一关里还没签核的实操步骤:带教人、PD / BD 可以直接签核(学员没提交也行) */
  const signRows = (sg: StageView) => (sg.status === 'open' ? sg.steps.filter((st) => st.def.kind === 'task' && !st.def.project && st.state !== 'done').map((st) => (
    <div key={st.key} className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={{ fontSize: 12.5 }}>{stageLabel(sg, lang)} · <b>{lang === 'zh' ? st.def.zh : st.def.en}</b></span>
      <div style={{ flex: 1 }} />
      <input className="in sm" value={comment} onChange={(e) => setComment(e.target.value)} placeholder={t('评语(选填)', 'Comment (optional)')} />
      <button className="btn-navy sm" data-testid="sign-task" data-key={st.key} onClick={() => run({ op: 'signTask', user: person.user, key: st.key, comment })}>✓ {t('直接签核', 'Sign off')}</button>
    </div>
  )) : null);
  if (person.line === 'eng') {
    const mods = (person.exit?.mods || []).filter((m) => m.on);
    /* REQ-108:关 E0 里 PD 勾选多出来的那两步(kind = 'eng');PD 另外勾选的 PM 内容(PM 的关在里面点开看、签核) */
    const e0 = (b.place?.rows || []).find((x) => x.kind === 'eng' && x.user === person.user) || null;
    return (
      <>
        {person.eng
          ? <EngPath107 v={person.eng} b={b} onData={onData} e0Extra={e0 ? <E0Extra108 pv={e0} b={b} onData={onData} self={false} /> : null} />
          : <div className="panel" style={{ padding: '14px 18px', fontSize: 13, color: 'var(--text2)' }} data-testid="pf-no-stages">{t(`${person.user} 现在不在新人期。工程师的成长路径(关 E0 – E3、转正)在新人期开始以后出现。`, `${person.user} is not in the induction. The engineer path (Stages E0 – E3 and confirmation) appears once the induction starts.`)}</div>}
        <PickedPanel108 v={person} self={false}
          renderStage={(s) => <><StageDetail v={person} s={s} b={b} readOnly onData={onData} />{signRows(s)}</>}
          exit={person.exit && person.picks?.rows.some((r) => r.kind === 'exit') ? <ExitPanel v={person} b={b} mentor run={run} onData={onData} picked /> : undefined} />
        <ExtraBlock b={b} user={person.user} onData={onData} />
        {mods.length > 0 && <PersonMods user={person.user} mods={person.exit?.mods || []} tasks={person.exit?.modules || []} b={b} mentor run={run} />}
      </>
    );
  }
  return (
    <>
      {person.stages.length > 0
        ? <PersonHeader v={person} />
        : <div className="panel" style={{ padding: '14px 18px', fontSize: 13, color: 'var(--text2)' }} data-testid="pf-no-stages">{t(`${person.user} 现在不在新人期,也没有加开的业务路径,所以没有关卡。可以在下面给他开一条业务路径,或者开管理模块。`, `${person.user} is not in the induction and has no extra service tracks, so there are no stages. You can open a service track or a management module below.`)}</div>}
      <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{t('开下一级业务路径(新人期之外加开业务):', 'Open another service track (outside the induction): ')}</span>
        <select className="in sm" value={newBiz} onChange={(e) => { if (e.target.value === ADD_BIZ) setAddBiz(true); else setNewBiz(e.target.value); }} data-testid="open-track-biz">
          <option value="">{t('— 选业务 —', '— service —')}</option>
          {TRAIN_BIZ_KEYS.filter((k) => !person.tracks.includes(k)).map((k) => <option key={k} value={k}>{bizLabel(k, lang)}</option>)}
          {/* REQ-086:PD / BD 加的业务(停用了的不能再开)排在 7 个后面;最下面「+ 添加业务…」只给 PD / BD */}
          {(b.config.bizx || []).filter((x) => !x.off && !person.tracks.includes(x.key)).map((x) => <option key={x.key} value={x.key}>{bizLabel(x.key, lang)}</option>)}
          {b.me.admin && <option value={ADD_BIZ} data-testid="open-track-add">{t('+ 添加业务…', '+ Add a service…')}</option>}
        </select>
        <button className="btn-line sm" disabled={!newBiz} data-testid="open-track" onClick={async () => { if (await run({ op: 'openTrack', user: person.user, biz: newBiz })) setNewBiz(''); }}>＋ {t('开路径', 'Open track')}</button>
        <span style={{ flex: 1 }} />
        {/* REQ-080:评审时看这个人每周带教的 4 张趋势图(只有带教人、PD / BD 拿得到数据) */}
        <CoachPeek user={person.user} />
      </div>
      {addBiz && <BizModal list={b.config.bizx || []} onClose={() => setAddBiz(false)} onDone={(nb, key) => { onData(nb); setAddBiz(false); setNewBiz(key); }} />}
      {/* REQ-087:只给这个人加的额外培训内容(不影响过关) */}
      <ExtraBlock b={b} user={person.user} onData={onData} />
      {person.novice
        ? <NoviceBoard v={person} b={b} sel={cur?.key || null} onSel={setSel} mentor onData={onData} detail={cur ? <StageDetail v={person} s={cur} b={b} readOnly onData={onData} /> : null}
            mods={<PersonMods user={person.user} mods={person.exit?.mods || []} tasks={person.exit?.modules || []} b={b} mentor run={run} />} />
        : person.stages.length > 0 && <StageGrid v={person} sel={cur?.key || null} onSel={setSel} />}
      {cur && (
        <>
          {!person.novice && <StageDetail v={person} s={cur} b={b} readOnly onData={onData} />}
          {signRows(cur)}
        </>
      )}
      {/* REQ-091:不在新人期的人 —— 开给他的管理模块(过关检查、实操任务打分、开模块)放在关卡下面 */}
      {!person.novice && <PersonMods user={person.user} mods={person.exit?.mods || []} tasks={person.exit?.modules || []} b={b} mentor run={run} />}
    </>
  );
}
