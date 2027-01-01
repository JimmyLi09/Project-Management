/* ===== REQ-103 · 信息清单改成表格 —— 界面和服务端共用的规则(纯函数)=====
   · 数据还是原来那一份:一项一行;分格的项(规格项 / 单独填)每格一行,编号 3.1、3.2。
   · 只加一个字段 infoShots(Latest Info 的图片,和参考图 shots 分开存)和「多显示哪几栏」的个人设置。
   · 从 Excel 粘贴:先在这里算出「要改哪些格、要新加几行」(planPaste103),页面弹确认,确认后一次交给服务端。
     粘贴 = 逐格填写,走的是和手填一样的规则(填 Latest Info 自动变已收到等),不另起一套。 */
import { cellSvc, unitsOf, type ClFields } from './clCells';
import { clGroupHidden } from './interior';
import { clGroups, inScope } from './sharedChecklist';
import type { ChecklistGroup, ChecklistItem, ChecklistStatus, Project } from './types';

/* ── 多显示哪几栏(个人设置) ── */
export type Cols103 = { owner: boolean; ref: boolean };
export const COLS103_DEFAULT: Cols103 = { owner: false, ref: false };
export const PREF_COLS_103 = 'cl.cols';
export function cleanCols103(v: unknown): Cols103 {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  return { owner: o.owner === true, ref: o.ref === true };
}

/* ── 状态:6 种,顺序和下拉一样 ── */
export const STATUS103: { k: ChecklistStatus; zh: string; en: string; bg: string; fg: string }[] = [
  { k: 'pending', zh: '未收到', en: 'Pending', bg: '#fdecea', fg: '#b91c1c' },
  { k: 'received', zh: '已收到', en: 'Received', bg: '#eef4ff', fg: '#2c5aa0' },
  { k: 'confirmed', zh: '已确认', en: 'Approved', bg: '#e6f2ec', fg: '#2f7a5b' },
  { k: 'revision', zh: '需修订', en: 'Revision', bg: '#fdf1e6', fg: '#b85c1e' },
  { k: 'na', zh: '不适用', en: 'N/A', bg: '#f1eee8', fg: '#8a8478' },
  { k: 'rejected', zh: '退回', en: 'Rejected', bg: '#fdecea', fg: '#b91c1c' },
];
export const statusMeta103 = (k: string) => STATUS103.find((s) => s.k === k) || STATUS103[0];
export const isStatus103 = (v: unknown): v is ChecklistStatus => STATUS103.some((s) => s.k === v);

/* ── 行的颜色:未收到而且过了约定日期 → 浅红;需修订 → 浅橙;其他不上色(逾期口径 = REQ-003) ── */
export type Tone103 = 'late' | 'rev' | '';
export const TONE_BG_103: Record<Tone103, string> = { late: '#fdf0ee', rev: '#fdf5ec', '': '' };
const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function tone103(c: { status: ChecklistStatus; date?: string }, today: Date): Tone103 {
  if (c.status === 'revision') return 'rev';
  if (c.status === 'pending' && c.date && /^\d{4}-\d{2}-\d{2}/.test(c.date) && c.date.slice(0, 10) < isoDay(today)) return 'late';
  return '';
}

/* ── 表格的行 ── */
export type GridRow103 = {
  it: ChecklistItem; c: ClFields; cell?: string;
  key: string;        // 这一行的键:项 id + ':' + 格(不分格是空)
  no: string;         // 3 或 3.1
  first: boolean;     // 这一项的第一行(名字、拖动、删除只在第一行)
  gi: number;         // 在 clGroups(p) 里是第几组(加一行、粘贴新增用)
  tone: Tone103;
};
export type GridGroup103 = { gi: number; g: ChecklistGroup; n: number; conf: number; pct: number; rows: GridRow103[] };

/* 当前标签下的表:不显示的组(不含室内部分)、当前标签下一项都没有的组不出;编号整张清单连续 */
export function gridGroups103(p: Project, scope: string, today: Date): GridGroup103[] {
  const out: GridGroup103[] = [];
  let n = 0;
  clGroups(p).forEach((g, gi) => {
    if (clGroupHidden(p, g)) return;
    const rows: GridRow103[] = [];
    for (const it of g.items) {
      if (!inScope(it, scope)) continue;
      const units = unitsOf(p, it, scope);
      if (!units.length) continue;
      n++;
      units.forEach((u, i) => rows.push({
        it, c: u.c, cell: u.key, key: `${it.id || ''}:${u.key || ''}`,
        no: units.length > 1 ? `${n}.${i + 1}` : String(n), first: i === 0, gi, tone: tone103(u.c, today),
      }));
    }
    if (!rows.length) return;
    const app = rows.filter((r) => r.c.status !== 'na');
    const conf = app.filter((r) => r.c.status === 'confirmed').length;
    out.push({ gi, g, n: app.length, conf, pct: app.length ? Math.round((conf / app.length) * 100) : 0, rows });
  });
  return out;
}
/* 当前标签下每种状态几格(表格上面那一行小标签) */
export function statusCounts103(groups: GridGroup103[]): { total: number; by: Record<string, number> } {
  const by: Record<string, number> = {};
  let total = 0;
  for (const g of groups) for (const r of g.rows) { by[r.c.status] = (by[r.c.status] || 0) + 1; total++; }
  return { total, by };
}
/* 一格属于哪个业务(行首那道业务色用) */
export const rowSvc103 = (p: Pick<Project, 'packages'>, r: GridRow103) => (r.cell ? cellSvc(p, r.cell) : '');

/* ── 从 Excel 粘贴 ── */

/* Excel / Google Sheet 复制出来的文字:格之间是 Tab,行之间是换行;格里有换行、Tab、引号时整格用引号包住、引号写两遍 */
export function parseTsv103(text: string): string[][] {
  const s = String(text ?? '').replace(/\r\n?/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  const n = s.length;
  const endRow = () => { rows.push(row); row = []; };
  while (i <= n) {
    let cell = '';
    if (s[i] === '"') {
      /* 引号包住的格:找到不是「""」的那个引号;后面不是 Tab / 换行 / 结尾就当普通文字 */
      let j = i + 1, buf = '', closed = false;
      while (j < n) {
        if (s[j] === '"') {
          if (s[j + 1] === '"') { buf += '"'; j += 2; continue; }
          closed = true; j++; break;
        }
        buf += s[j++];
      }
      if (closed && (j >= n || s[j] === '\t' || s[j] === '\n')) { cell = buf; i = j; }
      else { j = i; while (j < n && s[j] !== '\t' && s[j] !== '\n') j++; cell = s.slice(i, j); i = j; }
    } else {
      let j = i;
      while (j < n && s[j] !== '\t' && s[j] !== '\n') j++;
      cell = s.slice(i, j); i = j;
    }
    row.push(cell);
    if (i >= n) { endRow(); break; }
    if (s[i] === '\n') endRow();
    i++;
    if (i >= n && s[n - 1] === '\n') break;   // 结尾那个换行不算多一行
  }
  while (rows.length && rows[rows.length - 1].every((c) => !c.trim())) rows.pop();
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  return rows.map((r) => (r.length < w ? [...r, ...Array(w - r.length).fill('')] : r));
}

/* 状态栏认中文、英文的状态名;认不出返回 null */
const STATUS_WORDS: Record<ChecklistStatus, string[]> = {
  pending: ['未收到', 'pending', '待收', '待提供', '未提供', '未收', 'notreceived', 'outstanding', 'tbc', '待定'],
  received: ['已收到', 'received', '收到', '已收'],
  confirmed: ['已确认', 'approved', 'confirmed', '确认', '已批准', 'approve', 'confirm'],
  revision: ['需修订', 'revision', '需修改', '修订', 'revise', 'torevise', 'amend', '待修订', '需要修订'],
  na: ['不适用', 'n/a', 'na', '不适用n/a', 'notapplicable', 'n.a.', 'n.a'],
  rejected: ['退回', 'rejected', '驳回', 'reject', 'returned', '已退回'],
};
export function status103(text: string): ChecklistStatus | null {
  const k = String(text ?? '').trim().toLowerCase().replace(/[\s　]+/g, '');
  if (!k) return null;
  for (const st of Object.keys(STATUS_WORDS) as ChecklistStatus[]) if (st === k || STATUS_WORDS[st].includes(k)) return st;
  return null;
}

/* 日期栏认常见的写法,返回 YYYY-MM-DD;认不出返回 null。
   a/b/年 这种分不清日月的:有一个大于 12 就按它定;都不大于 12 按 日/月(新加坡的写法) */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const monIdx = (s: string) => MONTHS.indexOf(s.toLowerCase().slice(0, 3)) + 1;
function ymd(y: number, m: number, d: number): string | null {
  if (y < 100) y += 2000;
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function date103(text: string, today: Date = new Date()): string | null {
  const s = String(text ?? '').trim().replace(/[\s　]+/g, ' ');
  if (!s) return null;
  const yr = today.getFullYear();
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T].*)?$/.exec(s))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{4}) ?年 ?(\d{1,2}) ?月 ?(\d{1,2}) ?[日号]?$/.exec(s))) return ymd(+m[1], +m[2], +m[3]);
  if ((m = /^(\d{1,2}) ?月 ?(\d{1,2}) ?[日号]?$/.exec(s))) return ymd(yr, +m[1], +m[2]);
  /* 24-Dec-2026 / 24 Dec 2026 / 24 December 26 / 24-Dec */
  if ((m = /^(\d{1,2})[- /.]?([A-Za-z]{3,9})\.?(?:[- /.,]+(\d{2}|\d{4}))?$/.exec(s)) && monIdx(m[2])) return ymd(m[3] ? +m[3] : yr, monIdx(m[2]), +m[1]);
  /* Dec 24, 2026 / December 24 2026 / Dec 24 */
  if ((m = /^([A-Za-z]{3,9})\.? ?(\d{1,2})(?:st|nd|rd|th)?(?:[ ,]+(\d{2}|\d{4}))?$/.exec(s)) && monIdx(m[1])) return ymd(m[3] ? +m[3] : yr, monIdx(m[1]), +m[2]);
  /* 24/12/2026 · 12/24/2026 · 24.12.26 · 24/12 */
  if ((m = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?$/.exec(s))) {
    const a = +m[1], b = +m[2], y = m[3] ? +m[3] : yr;
    return a > 12 ? ymd(y, b, a) : b > 12 ? ymd(y, a, b) : ymd(y, b, a);
  }
  return null;
}

/* 可以粘贴的栏(按页面从左到右的顺序)。# 、参考图不在里面;负责人那一栏打开了才有 */
export type PasteCol103 = 'desc' | 'status' | 'info' | 'date' | 'note' | 'owner';
export const pasteCols103 = (cols: Cols103): PasteCol103[] => ['desc', 'status', 'info', 'date', 'note', ...(cols.owner ? ['owner' as const] : [])];
export type PasteField103 = 'zh' | 'en' | 'status' | 'received' | 'date' | 'remark' | 'owner';
export type PasteEdit103 = { item: string; cell?: string; field: PasteField103; value: string };
export type PasteAdd103 = { zh: string; en: string; status?: ChecklistStatus; received?: string; date?: string; remark?: string; owner?: string };
export type PastePlan103 = {
  nRows: number; nCols: number;       // 将填 N 行 × M 栏
  edits: PasteEdit103[]; adds: PasteAdd103[];
  badStatus: number; badDate: number; // 没认出的格(不改)
  blank: number;                      // 空白的格(不会清掉原来的内容)
};
export const PASTE_MAX_ROWS_103 = 300;
const FIELD_OF: Record<Exclude<PasteCol103, 'desc'>, PasteField103> = { status: 'status', info: 'received', date: 'date', note: 'remark', owner: 'owner' };
const oneLine = (v: string) => v.replace(/\s*\n\s*/g, ' ').trim();

/* rows:从选中的那一行起、往下到可以填到的最后一行(同一分组里;不分类时到表尾)。
   col:选中的是哪一栏;descField:选中 Description 时点的是中文名还是英文名(往下各行填同一个)。 */
export function planPaste103(o: {
  rows: { item: string; cell?: string; first: boolean }[]; col: PasteCol103; descField: 'zh' | 'en';
  cols: PasteCol103[]; matrix: string[][]; today?: Date;
}): PastePlan103 {
  const from = Math.max(0, o.cols.indexOf(o.col));
  const use = o.cols.slice(from);
  const matrix = o.matrix.slice(0, PASTE_MAX_ROWS_103);
  const nCols = Math.min(use.length, matrix.reduce((m, r) => Math.max(m, r.length), 0));
  const plan: PastePlan103 = { nRows: matrix.length, nCols, edits: [], adds: [], badStatus: 0, badDate: 0, blank: 0 };
  matrix.forEach((line, ri) => {
    const target = o.rows[ri];
    const add: PasteAdd103 = { zh: '', en: '' };
    let any = false;
    for (let j = 0; j < nCols; j++) {
      const col = use[j];
      const raw = String(line[j] ?? '');
      const v = col === 'note' ? raw.replace(/\r/g, '').trim() : oneLine(raw);
      if (!v) { plan.blank++; continue; }
      let field: PasteField103, value = v;
      if (col === 'desc') {
        if (target && !target.first) continue;   // 分格的项:名字只在第一行
        field = o.descField;
      } else field = FIELD_OF[col];
      if (field === 'status') { const st = status103(v); if (!st) { plan.badStatus++; continue; } value = st; }
      if (field === 'date') { const d = date103(v, o.today); if (!d) { plan.badDate++; continue; } value = d; }
      if (target) {
        plan.edits.push({ item: target.item, ...(target.cell ? { cell: target.cell } : {}), field, value });
      } else {
        any = true;
        if (field === 'zh' || field === 'en') { add.zh = value; if (field === 'en') add.en = value; }
        else if (field === 'status') add.status = value as ChecklistStatus;
        else add[field] = value;
      }
    }
    if (!target && any) plan.adds.push(add);
  });
  return plan;
}
export const pasteCells103 = (plan: PastePlan103) => plan.edits.length + plan.adds.length;

/* ── 导出 Excel:图片放进格子里要知道宽高(从 dataURL 的文件头读,不用解码整张图) ── */
function b64bytes(b64: string, max: number): Uint8Array {
  const clean = b64.slice(0, Math.ceil(max / 3) * 4);
  if (typeof atob === 'function') {
    const bin = atob(clean.slice(0, clean.length - (clean.length % 4)));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(clean, 'base64'));
}
export function imgSize103(dataUrl: string): { w: number; h: number; ext: 'jpeg' | 'png' } | null {
  const m = /^data:image\/(jpeg|png);base64,/.exec(String(dataUrl || ''));
  if (!m) return null;
  const b64 = dataUrl.slice(m[0].length);
  try {
    if (m[1] === 'png') {
      const b = b64bytes(b64, 32);
      if (b.length < 24) return null;
      const w = (b[16] << 24) | (b[17] << 16) | (b[18] << 8) | b[19], h = (b[20] << 24) | (b[21] << 16) | (b[22] << 8) | b[23];
      return w > 0 && h > 0 ? { w, h, ext: 'png' } : null;
    }
    const b = b64bytes(b64, 256 * 1024);
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk === 0xff) { i++; continue; }
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) {
        const h = (b[i + 5] << 8) | b[i + 6], w = (b[i + 7] << 8) | b[i + 8];
        return w > 0 && h > 0 ? { w, h, ext: 'jpeg' } : null;
      }
      if (mk === 0xd8 || (mk >= 0xd0 && mk <= 0xd7) || mk === 0x01) { i += 2; continue; }
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
  } catch { /* 读不出来就当没有尺寸 */ }
  return null;
}
/* 图片在格子里排成几行:每张按高 thumbH 缩,超过格宽就换行。返回每张的位置和这一格要多高(像素) */
export function layoutImgs103(sizes: ({ w: number; h: number } | null)[], cellW: number, thumbH = 60, gap = 4): { boxes: { x: number; y: number; w: number; h: number }[]; height: number } {
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  let x = 0, y = 0;
  for (const s of sizes) {
    const ratio = s ? s.w / s.h : 4 / 3;
    let w = Math.round(thumbH * ratio), h = thumbH;
    if (w > cellW) { w = cellW; h = Math.max(8, Math.round(cellW / ratio)); }
    if (x > 0 && x + w > cellW) { x = 0; y += thumbH + gap; }
    boxes.push({ x, y, w, h });
    x += w + gap;
  }
  return { boxes, height: sizes.length ? y + thumbH : 0 };
}

/* 分组行上那一句:建筑资料 From Architect · 5 项 · 已确认 1 · 20% */
export function groupLine103(g: { group: string; groupEn: string }, st: { n: number; conf: number; pct: number }, lang: 'zh' | 'en'): string {
  const name = lang === 'zh' ? [g.group, g.groupEn].filter((x, i, a) => x && a.indexOf(x) === i).join(' ') : (g.groupEn || g.group);
  return lang === 'zh' ? `${name} · ${st.n} 项 · 已确认 ${st.conf} · ${st.pct}%` : `${name} · ${st.n} item${st.n === 1 ? '' : 's'} · ${st.conf} approved · ${st.pct}%`;
}

export type { ChecklistItem };
