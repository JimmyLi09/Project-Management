/* ===== REQ-089 · 全部正式项目导出一份总表(一个项目一行,14 栏照公司原来的 Excel 总表)=====
   这里是纯函数(前后端共用、能注入「今天」来测):每一栏怎么取、按交付月份怎么排。
   数据由服务端整理(server/report089.ts,要读周报草稿表),页面预览和 Excel 用同一份行。
   表头固定英文;格子里的内容跟着导出时的界面语言;日期一律「22 Dec 2026」这种写法。
   只读:不写任何数据。 */
import type { Project } from './types';
import { listHealth, parseISO, pkgStart, pkgSuffix, planDates, type Health } from './project';
import { localDay } from './localDate';
import { isApproach } from './approach';
import { svcName } from './templates';
import { CONTACT_ROLES, roleKeyOf } from './contactRoles';
import { NONE, type Draft, type WField } from './weekly076';

type L = 'zh' | 'en';
const pick = (lang: L, zh: string, en: string) => (lang === 'zh' ? zh : en);

/* ---------- 表头(固定英文,和参考表一样;拿掉了 Project Level)---------- */
export const REPORT_HEAD = [
  'Month', 'Job No', 'Quotation No', 'Client Company', 'Company Type', 'Person In Charge (client)', 'Project Works / Items',
  'Project Point', 'Sales Person', 'Project Manager (PIC)', 'Deposit (预付款)', 'Intermediate Deadline', 'Deadline', 'Remark',
] as const;
export const REPORT_KEYS = ['month', 'job', 'qn', 'client', 'ctype', 'pic', 'works', 'points', 'sales', 'pm', 'deposit', 'mid', 'deadline', 'remark'] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];
/* Excel 列宽(照示例 Excel) */
export const REPORT_WIDTH = [10, 30, 16, 28, 15, 22, 24, 9, 12, 20, 13, 26, 13, 40];

/* ---------- 底色(照参考表 / 示例 Excel;「已完成」是文档比原型多的一种)---------- */
export type RHealth = Health | 'completed' | 'archived';
export const HEALTH_FILL: Record<RHealth, string> = { ok: '2EA44F', risk: 'FFFF33', over: 'FF3333', completed: 'DCE6F1', archived: 'D9D9D9' };
export const HEALTH_NAME: Record<RHealth, [string, string]> = {
  ok: ['正常', 'On Track'], risk: ['预警', 'At Risk'], over: ['逾期', 'Delayed'], completed: ['已完成', 'Completed'], archived: ['已归档', 'Archived'],
};
export const CTYPE_FILL: Record<string, string> = { developer: '2EA44F', maincon: 'FF9933' };
export const ARCHIVED_FONT = '808080';
/* 表头:F 红字;L 橙底;M 红底白字;N 黄底;其余浅灰底 */
export const HEAD_LOOK: Record<number, { fill?: string; color?: string }> = { 5: { color: 'FF0000' }, 11: { fill: 'FF9933' }, 12: { fill: 'FF3333', color: 'FFFFFF' }, 13: { fill: 'FFFF00' } };
export const HEAD_FILL = 'D9D9D9';

export interface ReportRow {
  pid: string;
  monthKey: string;   // 'YYYY-MM';没有交付日 = 'TBD'
  day: string;        // 排序用的交付日 'YYYY-MM-DD'(没有 = '')
  serial: number;
  health: RHealth;
  ctKey: string;      // 联系人角色的键(developer / maincon / 手填的原文)
  month: string; job: string; qn: string; client: string; ctype: string; pic: string; works: string;
  points: string; sales: string; pm: string; deposit: string; mid: string; deadline: string; remark: string;
}

/* 周报:这个项目最新一周的那一行(weekly_drafts)。final = PM 确认的 6 栏(确认时写进 p.update) */
export interface WeeklyLatest { week: string; draft: Draft; final: Partial<Record<WField, string>> | null; confirmedAt: number | null }

export interface ReportCtx {
  lang: L;
  rulesPoints: (p: Project) => number;   // projPoints(p, rulesFor(p.created)) —— 和平台显示的同一个数
  gone?: ReadonlySet<string>;            // 已删除的账号(REQ-088):名字照写,加「(已删除)」
  weekly?: ReadonlyMap<string, WeeklyLatest>;
}

/* ---------- 日期 ---------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dd = (d: Date) => String(d.getDate()).padStart(2, '0');
export const fmtDMY = (d: Date) => `${dd(d)} ${MON[d.getMonth()]} ${d.getFullYear()}`;   // 22 Dec 2026
export const fmtDM = (d: Date) => `${dd(d)} ${MON[d.getMonth()]}`;                        // 19 Dec
export const fmtMonth = (d: Date) => `${MON[d.getMonth()]} ${d.getFullYear()}`;           // Dec 2026
export const tbdLabel = (lang: L) => pick(lang, '未定 TBD', 'TBD');

/* 各业务交付日里最晚的一个 */
function latestPkgDelivery(p: Project): Date | null {
  let best: Date | null = null;
  for (const pk of p.packages || []) {
    const d = parseISO(pk.delivery);
    if (d && (!best || d > best)) best = d;
  }
  return best;
}
/* A 栏 / 排序:项目交付日;没有就取各业务交付日里最晚的 */
export const monthDate = (p: Project): Date | null => parseISO(p.delivery) || latestPkgDelivery(p);
/* M 栏:各业务交付日里最晚的一个;没有就用项目交付日 */
export const deadlineDate = (p: Project): Date | null => latestPkgDelivery(p) || parseISO(p.delivery);

/* ---------- 名字 ---------- */
const nameOf = (n: string, lang: L, gone?: ReadonlySet<string>) => (n && gone?.has(n) ? n + pick(lang, '（已删除）', ' (deleted)') : n);

/* ---------- 各栏 ---------- */
/* B:只写项目名,和项目页显示的完全一样。REQ-028 追加(9/29)界面上全面隐藏平台编号 ——
   项目名里本来就带公司自己的编号(如「165-Dover Marketing Rendering」)。平台编号 serial 只用来排序,不显示。 */
export const jobNo = (p: Project) => p.name;

/* E / F:联系人里公司名和客户一样(不分大小写、去掉首尾空格)的第一位 */
const norm = (s: string | undefined) => String(s ?? '').trim().toLowerCase();
export function clientContact(p: Project) {
  const c = norm(p.client);
  if (!c) return null;
  return (p.contacts || []).find((x) => norm(x.company) === c) || null;
}
/* 角色写英文名(Developer / Main contractor …,和参考表、原型一样);手填的角色原样 */
export function companyType(role: string): { key: string; text: string } {
  const key = roleKeyOf(role);
  const def = CONTACT_ROLES.find((r) => r.key === key);
  return { key, text: def ? def.en : String(role ?? '').trim() };
}

/* G:全部业务,一行一个,顺序和项目里一样;同一业务有多份写实例名(和项目里一样:实例名 / ①②) */
export function worksOf(p: Project, lang: L): string {
  const pks = p.packages || [];
  if (!pks.length) return (p.services || []).map((k) => svcName(k, lang)).join('\n');
  return pks.map((pk, i) => svcName(pk.svc, lang) + (pkgSuffix(p, i) ? ' ' + pkgSuffix(p, i) : '')).join('\n');
}

/* J:负责 PM;有后备 PM 的第二行写「后备 X」;没有负责 PM 写「(未指派)」 */
export function pmOf(p: Project, lang: L, gone?: ReadonlySet<string>): string {
  const lead = (p.owners || [])[0];
  const first = lead ? nameOf(lead, lang, gone) : pick(lang, '（未指派）', '(Unassigned)');
  return p.backupPm ? `${first}\n${pick(lang, '后备', 'Backup')} ${nameOf(p.backupPm, lang, gone)}` : first;
}

/* K:不需要定金 →「不用」;需要:待收 / 已收;没有这块数据 →「—」 */
export function depositOf(p: Project, lang: L): string {
  const pr = p.paymentRisk;
  if (!pr) return '—';
  if (!pr.depositRequired) return pick(lang, '不用', 'Not needed');
  return pr.depositStatus === 'received' ? pick(lang, '已收', 'Received') : pick(lang, '待收', 'Pending');
}

/* L:全部业务里最近的一个还没标完成的排期阶段(按阶段的结束日;已经过期没标完成的也算 —— 就是最早的那个)。
   只算阶段行:「交客户」的红字节点、假期那种整行说明不算。多个业务时阶段名后加「(业务名)」 */
export function intermediate(p: Project, lang: L): { date: Date; text: string } | null {
  let best: { date: Date; start: Date; text: string } | null = null;
  const many = (p.packages || []).length > 1;
  (p.packages || []).forEach((pk, pi) => {
    const pd = planDates(pk, pkgStart(p, pk));
    pk.schedule.forEach((r, i) => {
      const d = pd[i];
      if (!d || r.kind || r.status === 'done') return;
      if (best && (d.end > best.date || (d.end.getTime() === best.date.getTime() && d.start >= best.start))) return;
      const task = lang === 'zh' ? r.task : r.taskEn || r.task;
      const svc = svcName(pk.svc, lang) + (pkgSuffix(p, pi) ? ' ' + pkgSuffix(p, pi) : '');
      best = { date: d.end, start: d.start, text: `${fmtDM(d.end)} · ${task}${many ? pick(lang, `（${svc}）`, ` (${svc})`) : ''}` };
    });
  });
  return best;
}

/* N:Remark。第一句 = 第一行(去掉前面的「· 」),一行里有几句的只要第一句;「无」/ 空 = 没有 */
export function firstSentence(s: string | undefined): string {
  for (const raw of String(s ?? '').replace(/\r/g, '').split('\n')) {
    const ln = raw.replace(/^\s*[·•\-*]\s*/, '').trim();
    if (!ln || ln === NONE[0].replace('· ', '') || ln === NONE[1].replace('· ', '')) continue;
    const cut = ln.split(/[。！？!?]|\.\s/)[0].trim();
    return cut || ln;
  }
  return '';
}
const ARCH_REASON: Record<string, [string, string]> = { invoiced: ['已开 Invoice', 'invoice issued'], manual: ['手动归档', 'archived manually'] };
export function remarkOf(p: Project, lang: L, weekly?: WeeklyLatest): string {
  if (p.archived) {
    const when = p.archivedAt ? ' ' + localDay(new Date(p.archivedAt)) : '';
    const why = p.archiveReason && ARCH_REASON[p.archiveReason] ? ARCH_REASON[p.archiveReason][lang === 'zh' ? 0 : 1] : '';
    return lang === 'zh' ? `已归档${when}${why ? `（${why}）` : ''}` : `Archived${when}${why ? ` (${why})` : ''}`;
  }
  let src: Partial<Record<WField, string>> | null = null;
  const upd = p.update as unknown as Partial<Record<WField, string>> | undefined;
  if (weekly) {
    if (weekly.confirmedAt) {
      /* PM 确认过:用确认的内容。确认以后又在项目里直接改过周报(p.update 更新)的,用改过的 */
      src = p.update?.at && p.update.at >= weekly.confirmedAt ? upd || null : weekly.final;
    } else src = weekly.draft?.[lang] || null;
  } else if (p.update?.at) {
    /* 周报草稿上线之前、PM 直接写的周报(没有草稿那一行)也算 */
    src = upd || null;
  }
  if (!src) return pick(lang, '（还没有周报）', '(No weekly update yet)');
  const wait = firstSentence(src.clientPending), next = firstSentence(src.nextNodes);
  const out = [
    wait ? pick(lang, `等客户：${wait}`, `Waiting on client: ${wait}`) : '',
    next ? pick(lang, `接下来：${next}`, `Next: ${next}`) : '',
  ].filter(Boolean);
  return out.length ? out.join('\n') : '—';
}

/* ---------- 一行 ---------- */
export function reportRow(p: Project, ctx: ReportCtx): ReportRow {
  const { lang, gone } = ctx;
  const md = monthDate(p), dl = deadlineDate(p);
  const contact = clientContact(p);
  const ct = contact ? companyType(contact.role) : { key: '', text: '' };
  const pts = ctx.rulesPoints(p);
  const mid = p.archived ? null : intermediate(p, lang);
  return {
    pid: p.id,
    monthKey: md ? localDay(md).slice(0, 7) : 'TBD',
    day: md ? localDay(md) : '',
    serial: p.serial || 0,
    health: p.archived ? 'archived' : listHealth(p),
    ctKey: ct.key,
    month: md ? fmtMonth(md) : tbdLabel(lang),
    job: jobNo(p),
    qn: (p.quotationNo || '').trim(),
    client: (p.client || '').trim(),
    ctype: ct.text,
    pic: contact ? [contact.person, contact.phone].map((x) => String(x ?? '').trim()).filter(Boolean).join('\n') : '',
    works: worksOf(p, lang),
    points: pts ? String(pts) : '—',
    sales: nameOf((p.handover?.submittedBy || '').trim(), lang, gone),
    pm: pmOf(p, lang, gone),
    deposit: depositOf(p, lang),
    mid: mid ? mid.text : '—',
    deadline: dl ? fmtDMY(dl) : '—',
    remark: remarkOf(p, lang, ctx.weekly?.get(p.id)),
  };
}

/* ---------- 全表:全部正式项目(进行中 + 已归档),不管页面上的筛选;售前接洽(含已关闭的)不导 ----------
   按交付月份从早到晚,同一个月按交付日,再按编号;没有任何交付日的放最后「未定 TBD」(按编号) */
export const reportScope = (projects: Project[]) => projects.filter((p) => !isApproach(p));
export function reportRows(projects: Project[], ctx: ReportCtx): ReportRow[] {
  const rows = reportScope(projects).map((p) => reportRow(p, ctx));
  const k = (r: ReportRow) => (r.monthKey === 'TBD' ? '9999-99' : r.monthKey);
  return rows.sort((a, b) => k(a).localeCompare(k(b)) || a.day.localeCompare(b.day) || a.serial - b.serial || a.job.localeCompare(b.job));
}
/* 同一个月的连着几行:A 栏合并成一格。返回每一组的 [第一行下标, 行数] */
export function monthSpans(rows: ReportRow[]): [number, number][] {
  const out: [number, number][] = [];
  rows.forEach((r, i) => {
    const last = out[out.length - 1];
    if (last && rows[last[0]].monthKey === r.monthKey) last[1]++;
    else out.push([i, 1]);
  });
  return out;
}
export const reportCounts = (rows: ReportRow[]) => ({ total: rows.length, archived: rows.filter((r) => r.health === 'archived').length });
export const reportFileName = (now: number) => `Audax_Project_Report_${localDay(new Date(now))}.xlsx`;

/* ---------- 第二张表「说明 Notes」 ---------- */
export function reportNotes(lang: L, meta: { at: number; by: string; total: number; archived: number }): [string, string][] {
  const t = new Date(meta.at);
  const when = `${localDay(t)} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
  return lang === 'zh' ? [
    ['底色 Job No', '绿 = 正常 · 黄 = 预警 · 红 = 逾期 · 浅灰蓝 = 已完成（阶段是完成 / 开票，还没归档）· 灰 = 已归档（整行灰字）；和项目页「健康」那一栏同一套判断'],
    ['底色 Company Type', '绿 = Developer · 橙 = Main contractor；其他角色不上色'],
    ['范围', `全部正式项目 ${meta.total} 个（进行中 ${meta.total - meta.archived} + 已归档 ${meta.archived}），不含售前接洽；不跟项目页的筛选`],
    ['排序', '按交付月份（项目交付日；没有就用业务里最晚的交付日），同一个月按交付日；没有交付日的在最后「未定 TBD」'],
    ['Remark', '最新一周的周报（PM 确认过的优先，没有就用草稿）：「等客户的」和「接下来两周的节点」各取第一句'],
    ['导出时间', `${when} · ${meta.by}`],
  ] : [
    ['Job No colour', 'Green = on track · Yellow = at risk · Red = delayed · Light blue-grey = completed (stage complete / invoicing, not archived yet) · Grey = archived (whole row in grey text); same rule as the Health column on the Projects page'],
    ['Company Type colour', 'Green = Developer · Orange = Main contractor; other roles are not coloured'],
    ['Scope', `All ${meta.total} formal projects (${meta.total - meta.archived} in progress + ${meta.archived} archived), approach records not included; page filters are ignored`],
    ['Order', 'By delivery month (project delivery date, else the latest service delivery date), then by date; projects with no delivery date are last under “TBD”'],
    ['Remark', 'Latest weekly update (the PM-confirmed one first, else the draft): first line of “Waiting on the client” and of “Next two weeks”'],
    ['Exported', `${when} · ${meta.by}`],
  ];
}
