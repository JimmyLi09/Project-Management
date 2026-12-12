'use client';

/* ===== REQ-086 · 7 个业务以外加培训业务:添加 / 改名的弹窗、改名 / 停用 / 删除的按钮(都只有 PD / BD 看得到) =====
   入口两个:「待我评估」→「开下一级业务路径」的「选业务」下拉最下面「+ 添加业务…」;「路径与评分表」业务按钮最后「+ 添加业务」。
   权限前后端都判:页面只给 PD / BD 这几个按钮,接口(POST /api/train op = bizAdd / bizRename / bizOff / bizDel)别人调是 403。 */
import React, { useState } from 'react';
import { useLang } from '@/lib/i18n';
import { useStore } from '../../store';
import { charLen, checkBizName, NAME_EN_MAX, NAME_MAX, type XBizRow } from '@/lib/biz086';
import type { XBiz } from '@/lib/train';
import { trainAct, type Bundle } from './shared';

/* 添加(x 不传)/ 改名(x = 要改的那个业务)。onDone 拿到最新的数据和这个业务的 key */
export function BizModal({ list, x, onClose, onDone }: { list: XBiz[]; x?: XBiz; onClose: () => void; onDone: (b: Bundle, key: string) => void }) {
  const { lang, t } = useLang();
  const [zh, setZh] = useState(x?.zh || '');
  const [en, setEn] = useState(x && x.en !== x.zh ? x.en : '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const local = zh.trim() || en.trim() ? checkBizName(list, zh, en, x?.key) : null;   // 页面先查一遍(服务端还会再查)
  const save = async () => {
    setBusy(true);
    const r = await trainAct(x ? { op: 'bizRename', key: x.key, zh, en } : { op: 'bizAdd', zh, en });
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    onDone(r.data, (r.data.result as XBizRow).key);
  };
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" style={{ maxWidth: 460 }} data-testid="biz-modal">
        <h2>{x ? t('业务改名', 'Rename the service') : t('添加业务', 'Add a service')}</h2>
        <div className="msub">{x
          ? t('路径里写着旧名字的地方会一起换成新名字;级别、题库、记录都不变。', 'The old name is replaced in this track\'s step texts; levels, questions and records stay as they are.')
          : t('加了以后:自动生成一条 3 关的标准路径(可以在「路径与评分表」里改)、能力矩阵多一列、多一份「<业务名> 小测验」。不算进新人期轮岗、转正条件、综合笔试、自评问卷和派项目限制。', 'Adds a standard 3-stage track (editable under Paths & rubrics), a column in the competency matrix and a “<name> quiz” bank. It is not part of the induction rotation, the confirmation criteria, the written exam, the self-assessment or the assignment rule.')}</div>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, marginTop: 10 }}>
          <span>{t('中文名', 'Chinese name')} <b style={{ color: 'var(--danger)' }}>*</b> <span style={{ color: 'var(--text2)' }}>{charLen(zh.trim())} / {NAME_MAX}</span></span>
          <input className="in" value={zh} maxLength={NAME_MAX + 5} autoFocus data-testid="biz-zh" placeholder={t('例如:灯箱', 'e.g. 灯箱')} onChange={(e) => { setZh(e.target.value); setErr(''); }} />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12.5, marginTop: 10 }}>
          <span>English <span style={{ color: 'var(--text2)' }}>{t('(可以不填,不填就用中文名)', '(optional — the Chinese name is used if blank)')}</span></span>
          <input className="in" value={en} maxLength={NAME_EN_MAX + 5} data-testid="biz-en" placeholder="e.g. Lightbox" onChange={(e) => { setEn(e.target.value); setErr(''); }} />
        </label>
        {(err || local) && <div style={{ color: 'var(--danger)', fontSize: 12.5, marginTop: 8 }} data-testid="biz-err">{err || (lang === 'zh' ? local!.zh : local!.en)}</div>}
        <div className="modal-actions">
          <button className="btn-line" onClick={onClose}>{t('取消', 'Cancel')}</button>
          <button className="btn-navy" disabled={busy || !zh.trim() || !!local} data-testid="biz-save" onClick={save}>{x ? t('保存', 'Save') : t('添加', 'Add')}</button>
        </div>
      </div>
    </div>
  );
}

/* 「路径与评分表」选中一个新加的业务时:改名、停用 / 启用、删除(删不了的,服务端写明原因) */
export function BizTools({ b, x, onData, onDeleted }: { b: Bundle; x: XBiz; onData: (b: Bundle) => void; onDeleted: () => void }) {
  const { t } = useLang();
  const { setToast } = useStore();
  const [rename, setRename] = useState(false);
  const run = async (body: Record<string, unknown>) => {
    const r = await trainAct(body);
    if (!r.ok) { setToast(r.error); return false; }
    onData(r.data); return true;
  };
  return (
    <div className="panel" style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 12.5 }} data-testid="biz-tools">
      <span style={{ color: 'var(--text2)' }}>{x.off
        ? t('已停用:不能再给人开这条路径;已经开了的继续做;能力矩阵里这一列保留。', 'Disabled: it cannot be opened for anyone else; tracks already open carry on; the matrix column stays.')
        : t('这是 PD / BD 加的业务:不算进新人期轮岗、转正条件、综合笔试、自评问卷和派项目限制。', 'Added by PD / BD: not part of the induction rotation, confirmation criteria, written exam, self-assessment or assignment rule.')}</span>
      <div style={{ flex: 1 }} />
      <button className="btn-line sm" data-testid="biz-rename" onClick={() => setRename(true)}>✎ {t('改名', 'Rename')}</button>
      <button className="btn-line sm" data-testid="biz-off" onClick={() => run({ op: 'bizOff', key: x.key, off: !x.off })}>{x.off ? t('重新启用', 'Enable again') : t('停用', 'Disable')}</button>
      <button className="btn-line sm danger" data-testid="biz-del" onClick={async () => {
        if (!window.confirm(t(`删除「${x.zh}」?只有没有任何人学过、题库是空的业务才能删。`, `Delete “${x.en || x.zh}”? Only a service nobody has started and whose bank is empty can be deleted.`))) return;
        if (await run({ op: 'bizDel', key: x.key })) onDeleted();
      }}>{t('删除', 'Delete')}</button>
      {rename && <BizModal list={b.config.bizx || []} x={x} onClose={() => setRename(false)} onDone={(nb) => { onData(nb); setRename(false); }} />}
    </div>
  );
}
