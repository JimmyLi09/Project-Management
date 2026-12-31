/* ===== REQ-051 · 「不可见」的模块,接口也不给数据 =====
   权限表里某个模块对这个角色是「不可见」时,项目接口回给他的那份项目里把这块拿掉 ——
   只在前端藏起来、接口照样回数据,等于没设。

   拿掉的是内容,不是结构:排期行还在(状态、日期、负责人照旧,项目进度、谁在这个项目上
   都还算得出来),只是任务名和备注清空;清单 / 联系人 / Job Record / 开票信息整块清空。
   写操作不会受影响 —— 服务端改的永远是数据库里那份完整的,而且这些模块「不可见」时
   它的写操作本来就被权限表挡住了。 */

import type { Identity } from './permissions';
import { canSeeModule, isFull } from './permissions';
import { redactTeam } from './team067';
import type { Project } from './types';

export function redactProject<T extends Project>(u: Identity, p: T): T {
  const hide = {
    schedule: !canSeeModule(u, 'schedule'),
    checklist: !canSeeModule(u, 'checklist'),
    record: !canSeeModule(u, 'record'),
    contacts: !canSeeModule(u, 'contacts'),
    finance: !canSeeModule(u, 'finance'),
  };
  /* REQ-067:复杂度(标准 / 复杂)、破例记录、复杂度和后备 PM 的日志只给 PD / BD */
  if (!Object.values(hide).some(Boolean)) {
    if (isFull(u)) return p;
    const r = redactTeam(p);
    const hl = logHiddenFor(u);
    return (r.log || []).some((e) => hl(e.k)) ? { ...r, log: (r.log || []).filter((e) => !hl(e.k)) } : r;
  }
  const q = JSON.parse(JSON.stringify(isFull(u) ? p : redactTeam(p))) as T;
  if (hide.schedule) {
    (q.packages || []).forEach((pk) => {
      pk.schedule = (pk.schedule || []).map((r) => ({ ...r, task: '', taskEn: '', note: '', delayNote: '' }));
      /* 日历的阶段名、备注也是排期内容(REQ-048 起它就是排期本体),一样清空;分界点留着 */
      if (pk.calendar) {
        pk.calendar = { ...pk.calendar, stages: pk.calendar.stages.map((st) => ({ ...st, name: '', nameEn: '', note: '' })), archives: [] };
        delete pk.calendar.flowUndo;   // 「换成新阶段」的撤销备份:整份旧阶段 + 行
      }
      delete pk.scheduleLegacy;
      delete pk.mig048;   // 048 迁移的回退备份(原来的行 / 日历,含任务名、备注、负责人)
    });
  }
  if (hide.checklist) {
    q.checklist = [];
    (q.packages || []).forEach((pk) => { if (pk.checklist) pk.checklist = []; });
    delete q.checklistLegacy;
    delete q.checklistLegacy050;   // REQ-050
    delete q.checklistRemoved;
  }
  if (hide.record) {
    (q.packages || []).forEach((pk) => {
      if (pk.record) pk.record = { ...(pk.record.status ? { status: pk.record.status } : {}), ...(pk.record.updatedAt ? { updatedAt: pk.record.updatedAt } : {}) };
      pk.scopeItems = [];
      pk.resourceLinks = '';
    });
    q.jobRecord = [];   // REQ-049:Job Record 4 栏表
    delete q.jobRecordLegacy053;   // REQ-053:迁移删掉的那些行(回退用)
    /* REQ-102:交接时锁的那份、PM 核对的结果 —— 都是 Job Record 的内容,看不到 Job Record 的人不下发 */
    delete q.qtyLock;
    delete q.qtyDone;
    delete q.qtyDoneLog;
  }
  if (hide.contacts) {
    q.contacts = [];
    q.parties = { mainContractor: '', architect: '', landscape: '', interior: '', creative: '' };
  }
  if (hide.finance) {
    delete q.invoiceClose;
    delete q.paymentRisk;
  }
  const hiddenLog = logHiddenFor(u);
  q.log = (q.log || []).filter((e) => !hiddenLog(e.k));
  return q;
}

/* 日志里属于「不可见」模块的条目也拿掉(项目里的 200 条和永久审计记录都用这一条)。
   老日志没有 key,分不出是哪块的,原样留着。 */
export function logHiddenFor(u: Identity): (k?: string) => boolean {
  const h = (m: Parameters<typeof canSeeModule>[1]) => !canSeeModule(u, m);
  const schedule = h('schedule'), checklist = h('checklist'), record = h('record'), contacts = h('contacts'), finance = h('finance');
  const team = !isFull(u);   // REQ-067
  return (k?: string) => !!k && (
    (team && /^team\./.test(k)) ||
    (schedule && /^(sched|cal)\./.test(k))
    || (checklist && /^(cl|frag)\./.test(k))
    || (record && /^(record|job)\./.test(k))
    || (contacts && /^contact\./.test(k))
    || (finance && (/^fin\./.test(k) || /^proj\.(invoice|uninvoiced)/.test(k))));
}

export const redactProjects = <T extends Project>(u: Identity, ps: T[]): T[] => ps.map((p) => redactProject(u, p));
