/* ===== REQ-102 · Job Record:锁定交接时的数量;收尾时填实际完成;两边对比 =====
   1. Sales 提交交接成功时,把 Job Record 锁一份(p.qtyLock):全部 4 栏行(软件的行、硬件的额外项目行)+ 每份服务包的登记表。
      PM 接单之前:重新保存交接、Job Record 有任何改动,都重新锁一次(以接单那一刻为准)。
      PM 接单之后:frozenAt 记上时间,这一份永远不变 —— 没有任何动作能改它(PD / BD 也不行)。
   2. Job Record 页:Quantity 左边多一栏「交接时」,右边多一栏「和交接时比」(规则见 qtyCmp)。
   3. PM 提交完成包:第一步「核对数量」,逐行填「实际完成」,和交接时不一样的要写原因。存在 p.qtyDone,不改 Job Record 的 Quantity。
   4. 对比表(交接时 / 实际完成 / 差 / 原因)读的就是 p.qtyDone。
   这个文件只有规则,前后端共用;没有界面、不读库。 */

import { isHw, type JobFormatMap } from './jobFormat';
import type { JobRow, Project, QtyDone, QtyDoneRow, QtyLock, QtyLockRec, QtyLockRow, QtyRecDiff, ServicePackage } from './types';

export const QTY_FIN_MAX = 80;    // 和 Job Record 的 Quantity 一样长
export const QTY_WHY_MAX = 200;
export const QTY_LOG_MAX = 20;    // 以前提交的留多少份

/* ---------- 数量怎么比 ---------- */

/* 能不能当数字:「2」「2.5」「-1」「1,200」算;「180s」「1 set」「」不算 */
const NUM = /^[+-]?(\d+(\.\d+)?|\.\d+)$/;
const THOUSANDS = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/;
export function numOf(x: unknown): number | null {
  const s = String(x ?? '').trim();
  if (NUM.test(s)) return Number(s);
  if (THOUSANDS.test(s)) return Number(s.replace(/,/g, ''));
  return null;
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;

/* new = 交接后新增(交接时没有这一行);same = 一样(留空);num = 两边都是数字,d = 现在 − 交接时;text = 不是数字、文字不一样 */
export type QtyCmp = { kind: 'new' } | { kind: 'same' } | { kind: 'num'; d: number } | { kind: 'text' };
export function qtyCmp(ho: string | null | undefined, now: string | null | undefined): QtyCmp {
  if (ho === null || ho === undefined) return { kind: 'new' };
  const a = numOf(ho), b = numOf(now);
  if (a !== null && b !== null) {
    const d = round(b - a);
    return d ? { kind: 'num', d } : { kind: 'same' };
  }
  return String(ho).trim() === String(now ?? '').trim() ? { kind: 'same' } : { kind: 'text' };
}
/* +1 / −1(减号用「−」,和文档一致) */
export const fmtDiff = (d: number) => (d > 0 ? '+' : '−') + String(Math.abs(round(d)));

/* 合计:只合计能算成数字的格子。n = 合计了几格 */
export function sumNum(values: (string | null | undefined)[]): { sum: number; n: number } {
  let sum = 0, n = 0;
  for (const v of values) { const x = numOf(v); if (x !== null) { sum += x; n++; } }
  return { sum: round(sum), n };
}

/* Job Record 页一个业务的合计:交接时 / 现在 各自只合计能算成数字的格子(删掉的行「现在」= null,不算) */
export function qtyTotals(pairs: { ho: string | null; now: string | null }[]): { ho: number; now: number; d: number; hoN: number; nowN: number } {
  const a = sumNum(pairs.map((x) => x.ho)), b = sumNum(pairs.map((x) => x.now));
  return { ho: a.sum, now: b.sum, d: round(b.sum - a.sum), hoN: a.n, nowN: b.n };
}
/* 合计那一格显示什么:这一栏一个数字都没有(全是文字,例如「180s」)→「—」,免得看成「做了 0」 */
export const sumText = (sum: number, n: number) => (n ? String(sum) : '—');

/* ---------- 锁一份 ---------- */

const pkKey = (pk: ServicePackage, i: number) => pk.id || `#${i}`;
/* 登记表:有值的字段才记(空 = 没有);updatedAt 是系统记的时间,不算内容。字段按名字排序,两份好比较 */
function recOf(pk: ServicePackage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(pk.record || {}).sort()) {
    if (k === 'updatedAt') continue;
    const s = String(pk.record![k] ?? '');
    if (s.trim()) out[k] = s;
  }
  return out;
}
const lockRow = (r: JobRow): QtyLockRow => ({ id: r.id, svc: r.svc, item: r.item, detail: r.detail, qty: r.qty, ...(r.pk ? { pk: r.pk } : {}) });

export function snap102(p: Pick<Project, 'packages' | 'jobRecord'>): { rows: QtyLockRow[]; recs: QtyLockRec[] } {
  return {
    rows: (p.jobRecord || []).map(lockRow),
    recs: (p.packages || []).map((pk, i) => ({ pk: pkKey(pk, i), svc: pk.svc, ...(pk.label ? { label: pk.label } : {}), rec: recOf(pk) })),
  };
}
const sameSnap = (a: { rows: QtyLockRow[]; recs: QtyLockRec[] }, b: { rows: QtyLockRow[]; recs: QtyLockRec[] }) =>
  JSON.stringify([a.rows, a.recs]) === JSON.stringify([b.rows, b.recs]);

/* 每次项目有改动之后跑一遍(服务端 applyAction 的最后、批量导入之后):
   - 交接已提交、PM 还没接单:没锁过就锁;锁过、Job Record 变了就重新锁(lock / relock);
   - PM 接单了、还没冻结:最后对一次,然后冻结(freeze)—— 之后这个函数什么都不做;
   - 没走交接(not_started):什么都不做。
   返回这次做了什么(写日志用);null = 没动。 */
export function syncLock102(p: Project, now: number): 'lock' | 'relock' | 'freeze' | null {
  const h = p.handover;
  if (!h) return null;
  const lock = p.qtyLock;
  if (lock?.frozenAt) return null;
  if (h.status === 'submitted') {
    const s = snap102(p);
    if (!lock) { p.qtyLock = { at: now, by: h.submittedBy || '', ...s }; return 'lock'; }
    if (sameSnap(lock, s)) return null;
    lock.rows = s.rows; lock.recs = s.recs; lock.at = now;
    if (h.submittedBy) lock.by = h.submittedBy;
    delete lock.backfill;   // 按正常规则重新锁过了,不再是「上线时补锁」
    return 'relock';
  }
  if (h.status === 'accepted' && lock) {
    const s = snap102(p);
    if (!sameSnap(lock, s)) { lock.rows = s.rows; lock.recs = s.recs; lock.at = now; }
    lock.frozenAt = now;
    delete lock.backfill;   // PM 是按这一份接的单
    return 'freeze';
  }
  return null;
}

/* ---------- 上线时补锁(REQ-102 §2.6) ----------
   已经交接过(handover.status 不是 not_started)、完成包还没批准、Job Record 有内容的项目:把现在的 Job Record 当作「交接时」锁一次,标 backfill。
   「有内容」= 有 4 栏行,或者有一份硬件登记表填了字段(硬件项目的 Job Record 就是登记表)。
   o 是库里原样的项目 JSON(不过 migrate(),免得把读时兜底的东西写进库)。返回补锁的结果;不用补返回 null。 */
export function backfill102(o: Project, now: number, ov?: JobFormatMap): { rows: number; recs: number; frozen: boolean } | null {
  if (!o || o.qtyLock) return null;
  const st = o.handover?.status;
  if (st !== 'submitted' && st !== 'accepted') return null;
  if (o.completionReview?.status === 'approved' || o.completionReview?.approval?.status === 'approved') return null;
  if (!Array.isArray(o.packages)) return null;
  const s = snap102(o);
  const hwRecs = s.recs.filter((r) => isHw(r.svc, ov) && Object.keys(r.rec).some((k) => k !== 'status' && k !== 'dimCheckIgnored')).length;
  if (!s.rows.length && !hwRecs) return null;
  const frozen = st === 'accepted';
  o.qtyLock = { at: now, by: o.handover?.submittedBy || '', ...s, backfill: true, ...(frozen ? { frozenAt: now } : {}) };
  return { rows: s.rows.length, recs: hwRecs, frozen };
}

/* ---------- Job Record 页 ---------- */

/* 交接时有、现在已经删掉的行(按锁定时的顺序) */
export function goneRows(p: Pick<Project, 'jobRecord' | 'qtyLock'>): QtyLockRow[] {
  const lock = p.qtyLock;
  if (!lock) return [];
  const ids = new Set((p.jobRecord || []).map((r) => r.id));
  return lock.rows.filter((r) => !ids.has(r.id));
}
/* 删掉的那一行现在该列在哪:硬件业务、项目里还有这个业务 → 那一份登记表卡的额外项目下面(那一份删了就归第一份);
   其余 → 4 栏表里它那个业务的最后(项目里已经没有这个业务也照样列出来) */
export function goneHome(p: Pick<Project, 'packages'>, r: QtyLockRow, ov?: JobFormatMap): { pk: ServicePackage } | { svc: string } {
  const same = (p.packages || []).filter((x) => x.svc === r.svc);
  if (same.length && isHw(r.svc, ov)) return { pk: (r.pk && same.find((x) => x.id === r.pk)) || same[0] };
  return { svc: r.svc };
}
export const lockQty = (lock: QtyLock | undefined, id: string): string | null => {
  const r = lock?.rows.find((x) => x.id === id);
  return r ? r.qty : null;
};

/* 硬件登记表里和交接时不一样的字段。状态(进行到哪一步)和「尺寸自检已忽略」的记号不算内容。
   交接时还没有的那份服务包(交接后新增的业务)不逐字段标 —— 页面上整张卡标「交接后新增」。 */
const REC_SKIP = new Set(['status', 'updatedAt', 'dimCheckIgnored']);
export function recDiffs(p: Pick<Project, 'packages' | 'qtyLock'>, ov?: JobFormatMap): QtyRecDiff[] {
  const lock = p.qtyLock;
  if (!lock) return [];
  const out: QtyRecDiff[] = [];
  (p.packages || []).forEach((pk, i) => {
    if (!isHw(pk.svc, ov)) return;
    const h = lock.recs.find((x) => x.pk === pkKey(pk, i));
    if (!h) return;
    const cur = recOf(pk);
    for (const k of new Set([...Object.keys(h.rec), ...Object.keys(cur)])) {
      if (REC_SKIP.has(k)) continue;
      const a = (h.rec[k] ?? '').trim(), b = (cur[k] ?? '').trim();
      if (a !== b) out.push({ pk: h.pk, svc: pk.svc, ...(pk.label ? { label: pk.label } : {}), key: k, ho: a, now: b });
    }
  });
  return out;
}
/* 这份服务包是不是交接后才加的 */
export const pkgAfterLock = (p: Pick<Project, 'packages' | 'qtyLock'>, pk: ServicePackage): boolean => {
  const lock = p.qtyLock;
  if (!lock) return false;
  const i = (p.packages || []).indexOf(pk);
  return !lock.recs.some((x) => x.pk === pkKey(pk, i));
};

/* ---------- 提交完成包 · 核对数量 ---------- */

/* 要核对的行:现在的 4 栏行(按 Job Record 的顺序),再加交接后删掉的行。
   「实际完成」默认:交接时有的行 = 交接时的数量;交接后新增的行 = 现在的 Quantity;交接后删掉的行 = 0。
   上一次提交过(PD 退回后重新提交):带出上一次填的数和原因。没锁过 = 没有要核对的。 */
export function qtyDraft(p: Pick<Project, 'jobRecord' | 'qtyLock' | 'qtyDone'>): QtyDoneRow[] {
  const lock = p.qtyLock;
  if (!lock) return [];
  const ho = new Map(lock.rows.map((r) => [r.id, r]));
  const last = new Map((p.qtyDone?.rows || []).map((r) => [r.id, r]));
  const out: QtyDoneRow[] = (p.jobRecord || []).map((r) => {
    const h = ho.get(r.id), l = last.get(r.id);
    const was = h ? h.qty : null;
    return { id: r.id, svc: r.svc, item: r.item, detail: r.detail, ho: was, fin: l ? l.fin : was !== null ? was : r.qty, why: l ? l.why : '', ...(r.pk ? { pk: r.pk } : {}) };
  });
  for (const h of goneRows(p)) {
    const l = last.get(h.id);
    out.push({ id: h.id, svc: h.svc, item: h.item, detail: h.detail, ho: h.qty, fin: l ? l.fin : '0', why: l ? l.why : '', gone: true, ...(h.pk ? { pk: h.pk } : {}) });
  }
  return out;
}
/* 这一行要不要写原因:交接后新增的行一定要;其余看「实际完成」和「交接时」一不一样 */
export const needWhy = (r: Pick<QtyDoneRow, 'ho' | 'fin'>) => r.ho === null || qtyCmp(r.ho, r.fin).kind !== 'same';
export const qtyMissing = (rows: QtyDoneRow[]) => rows.filter((r) => needWhy(r) && !r.why.trim()).length;
export const qtyDiffCount = (rows: QtyDoneRow[]) => rows.filter(needWhy).length;

export const QTY_NEED_MSG = '请先核对数量:逐行确认「实际完成」,再提交完成包 / Check the quantities first — confirm “Actually completed” for each row, then submit';
export const qtyMissMsg = (n: number) => `还有 ${n} 行和交接时不一样,要写原因 / ${n} row${n === 1 ? '' : 's'} differ from the handover — give a reason for each`;

/* 服务端:把页面交上来的「实际完成 / 原因」套到要核对的行上(页面没交的行用默认值),不一样又没写原因的 → miss。
   行是服务端自己按锁定的那份和现在的 Job Record 算的,页面只能填 fin / why —— 「交接时」那一栏改不了。 */
export function buildDone102(p: Project, input: unknown, by: string, now: number, ov?: JobFormatMap): { done: QtyDone } | { miss: number } {
  const rows = qtyDraft(p);
  const got = new Map<string, { fin?: unknown; why?: unknown }>();
  if (Array.isArray(input)) {
    for (const x of input) if (x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string') got.set((x as { id: string }).id, x as { fin?: unknown; why?: unknown });
  }
  for (const r of rows) {
    const x = got.get(r.id);
    if (!x) continue;
    if (x.fin !== undefined && x.fin !== null) r.fin = String(x.fin).replace(/[\r\n]+/g, ' ').trim().slice(0, QTY_FIN_MAX);
    if (x.why !== undefined && x.why !== null) r.why = String(x.why).replace(/[\r\n]+/g, ' ').trim().slice(0, QTY_WHY_MAX);
  }
  const miss = qtyMissing(rows);
  if (miss) return { miss };
  return { done: { at: now, by, rows, recs: recDiffs(p, ov) } };
}
/* 存:上一次的挪进 qtyDoneLog 留作记录,这一次的成为 qtyDone */
export function putDone102(p: Project, done: QtyDone) {
  if (p.qtyDone) p.qtyDoneLog = [...(p.qtyDoneLog || []), p.qtyDone].slice(-QTY_LOG_MAX);
  p.qtyDone = done;
}

/* ---------- 分组和合计(核对那一步、对比表、Job Record 页共用) ---------- */

export interface QtyGroup<T> { svc: string; rows: T[]; ho: number; fin: number; d: number; n: number; hoN: number; finN: number }
/* 按业务分组(按第一次出现的顺序;同一业务里删掉的行排最后),每组一行合计:ho / fin 各自只合计能算成数字的格子 */
export function qtyGroups<T extends { svc: string; gone?: boolean }>(rows: T[], hoOf: (r: T) => string | null, finOf: (r: T) => string | null): QtyGroup<T>[] {
  const out: QtyGroup<T>[] = [];
  for (const r of rows) {
    let g = out.find((x) => x.svc === r.svc);
    if (!g) { g = { svc: r.svc, rows: [], ho: 0, fin: 0, d: 0, n: 0, hoN: 0, finN: 0 }; out.push(g); }
    g.rows.push(r);
  }
  for (const g of out) {
    g.rows = [...g.rows.filter((r) => !r.gone), ...g.rows.filter((r) => r.gone)];
    const a = sumNum(g.rows.map(hoOf)), b = sumNum(g.rows.map(finOf));
    g.ho = a.sum; g.fin = b.sum; g.d = round(b.sum - a.sum); g.n = Math.max(a.n, b.n); g.hoN = a.n; g.finN = b.n;
  }
  return out;
}
export const doneGroups = (rows: QtyDoneRow[]) => qtyGroups(rows, (r) => r.ho, (r) => r.fin);

/* 对比表要不要显示:PM 确认过,而且有行或者有登记表的差别 */
export const hasCompare = (p: Pick<Project, 'qtyDone'>) => !!p.qtyDone && (p.qtyDone.rows.length > 0 || p.qtyDone.recs.length > 0);
