/* ===== REQ-079(取代 REQ-059 §4):删除一份业务只有 PD / BD =====
   前端(删除按钮、最后一行的 ×、说明)和后端(removeServicePackage)用同一个判断。
   - PD / BD(FW 用的是 PD / BD 账号)可以删;
   - Sales、PM(包括还没开工的业务)、其他角色都不能删,接口 403;
   照旧的限制:只剩一份业务不能删;REQ-054 已关闭的售前记录只读。
   原因必填(前后端都拦),记进项目日志。
   删除时排期、信息清单(只属于它的项进「已移除的项」)、硬件「额外项目」行的处理照旧;
   软件 4 栏表里这个业务的行一起删(JM 1205 定的;同类业务还有别的份时留给那一份)。
   REQ-059 的「PM 只能删没开工的」不再用,pkgStarted 留着给别处判断「开工了没有」。 */
import type { ChecklistItem, ClCell, Project, ServicePackage } from './types';
import { canEditModule, isFull, type Identity } from './permissions';
import { isClosedApproach } from './approach';
import { clGroups, instOf } from './sharedChecklist';
import { isHw } from './jobFormat';

export const PKG_STARTED_MSG = '这个业务已经开工 / 已收到资料，请找 Sales / PD 删除 / This service has started or has received information — ask Sales / PD to remove it';   // REQ-059,已不用
export const PKG_LAST_MSG = '至少保留一个业务 / Keep at least one service';
export const PKG_PDBD_MSG = '删除业务只有 PD / BD 能做 / Only PD / BD can remove a service';
export const PKG_REASON_MSG = '请写删除这个业务的原因 / Give a reason for removing this service';
export const PKG_REASON_MAX = 200;

/* 收到过东西:状态不是「待收 / 不适用」,或者有收料记录 / 填过收到了什么 */
const touched = (x: Pick<ChecklistItem, 'status' | 'received' | 'receipts'> | ClCell | undefined) =>
  !!x && ((x.status !== 'pending' && x.status !== 'na') || !!(x.receipts && x.receipts.length) || !!String(x.received || '').trim());

/* 这份业务开工了没有 */
export function pkgStarted(p: Project, pkgIdx: number): boolean {
  const pk: ServicePackage | undefined = p.packages[pkgIdx];
  if (!pk) return false;
  if (pk.schedule.some((r) => r.status === 'wip' || r.status === 'done')) return true;
  const inst = instOf(p, pkgIdx);
  const sameLeft = p.packages.some((x, i) => i !== pkgIdx && x.svc === pk.svc);
  for (const g of clGroups(p)) {
    for (const it of g.items) {
      const svcs = it.svcs || [];
      /* 只属于它的项:同类只有这一份时,只标了这个业务的项;同类有几份时,记着是这一份(inst)的项 —— 和删除时移进「已移除的项」的是同一批 */
      const own = (inst && it.inst === inst && svcs.includes(pk.svc)) || (!sameLeft && svcs.length === 1 && svcs[0] === pk.svc);
      if (own && (touched(it) || Object.values(it.cells || {}).some(touched))) return true;
      /* REQ-050 分格:规格项这一份的那一格、单独填时这个业务的那一格,也只属于它 */
      if (pk.id && touched(it.cells?.[pk.id])) return true;
      if (!sameLeft && touched(it.cells?.[pk.svc])) return true;
    }
  }
  return false;
}

/* show:显示删除入口;ok:能不能删;why:不能删时的提示(置灰时悬停显示,后端也用这句) */
export function canRemovePkg(u: Identity, p: Project, pkgIdx: number): { show: boolean; ok: boolean; why?: string; last?: boolean } {
  if (isClosedApproach(p) || !p.packages[pkgIdx]) return { show: false, ok: false };
  if (!isFull(u) || !canEditModule(u, 'projects')) return { show: false, ok: false, why: PKG_PDBD_MSG };
  if (p.packages.length <= 1) return { show: true, ok: false, why: PKG_LAST_MSG, last: true };
  return { show: true, ok: true };
}

/* 删这一份会一起处理什么 —— 确认框上写的数和后端做的是同一份:
   rows:软件 4 栏表里要一起删的行(同类还有别的份、或者是硬件业务时不删,硬件的「额外项目」行照旧留着);
   stages:排期阶段数;own:信息清单里只属于它、要移进「已移除的项」的项数 */
export function removalPlan(p: Project, pkgIdx: number): { rows: string[]; stages: number; own: number; hw: boolean; sameLeft: boolean } {
  const pk = p.packages[pkgIdx];
  if (!pk) return { rows: [], stages: 0, own: 0, hw: false, sameLeft: false };
  const hw = isHw(pk.svc);
  const sameLeft = p.packages.some((x, j) => j !== pkgIdx && x.svc === pk.svc);
  const rows = hw || sameLeft ? [] : (p.jobRecord || []).filter((r) => r.svc === pk.svc).map((r) => r.id);
  const own = sameLeft ? 0 : (p.checklist || []).reduce((n, g) => n + g.items.filter((it) => (it.svcs || []).length === 1 && it.svcs![0] === pk.svc).length, 0);
  return { rows, stages: pk.schedule.length, own, hw, sameLeft };
}
