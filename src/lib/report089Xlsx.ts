/* ===== REQ-089 · 项目总表的 Excel(和预览同一份行、同一个样子,版式照 089-项目总表_Excel示例.xlsx)=====
   第一张表 Projects:表头一行(英文,浅灰底粗体;F 红字,L 橙底,M 红底白字,N 黄底);一个项目一行;
     同一个月 A 栏合并;Job No 底色 = 健康度,已归档灰底、整行其他格灰字;Company Type:Developer 绿、Main contractor 橙;
     细边框、顶端对齐、自动换行、行高按内容;冻结表头和前两栏;表头带筛选;打印 A3 横向、一页宽、每页重复表头。
   第二张表「说明 Notes」:底色的意思、范围、排序、导出时间和谁导的。
   所有格子一律写成文字(「+65 …」「=…」不会变成公式);exceljs 由调用方传进来(点按钮时才 import),这里只引类型。 */
import type * as ExcelJSNS from 'exceljs';
import { clean } from './exportXlsx';
import {
  ARCHIVED_FONT, CTYPE_FILL, HEAD_FILL, HEAD_LOOK, HEALTH_FILL, REPORT_HEAD, REPORT_KEYS, REPORT_WIDTH,
  monthSpans, reportNotes, type ReportRow,
} from './report089';

type ExcelJSMod = typeof ExcelJSNS;
const FONT = 'Arial';
const argb = (hex: string) => 'FF' + hex.replace('#', '').toUpperCase();
const LINE = { style: 'thin' as const, color: { argb: 'FF808080' } };
const BOX = { top: LINE, left: LINE, bottom: LINE, right: LINE };
const solid = (hex: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: argb(hex) } });

/* 行高按内容估:每格按列宽折行(中日韩字算两个字宽),取最多的那一格 */
export function rowHeight(row: Record<string, string>, keys: readonly string[], widths: number[]): number {
  let lines = 1;
  keys.forEach((k, i) => {
    if (k === 'month') return;
    const per = Math.max(4, widths[i] - 1);
    const n = String(row[k] ?? '').split('\n').reduce((m, ln) => {
      const w = [...ln].reduce((a, ch) => a + (/[\u2E80-\uFFEF]/.test(ch) ? 2 : 1), 0);
      return m + Math.max(1, Math.ceil(w / per));
    }, 0);
    if (n > lines) lines = n;
  });
  return Math.max(18, lines * 13 + 5);
}

export interface ReportMeta { lang: 'zh' | 'en'; at: number; by: string; total: number; archived: number }

export async function buildReportXlsx(X: ExcelJSMod, rows: ReportRow[], meta: ReportMeta): Promise<ArrayBuffer> {
  const wb = new X.Workbook();
  wb.creator = 'Audax Visuals';
  wb.created = new Date(meta.at);
  const N = REPORT_HEAD.length;
  const last = String.fromCharCode(64 + N);   // N 栏
  const ws = wb.addWorksheet('Projects', {
    views: [{ state: 'frozen', xSplit: 2, ySplit: 1, topLeftCell: 'C2', activeCell: 'A1' }],
    pageSetup: {
      paperSize: 8 as unknown as ExcelJSNS.PaperSize /* A3(exceljs 的枚举里没写 A3,值就是 8) */, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 },
    },
    headerFooter: { oddFooter: '&L&8 Audax Project Report&R&8 &P / &N' },
  });
  ws.columns = REPORT_WIDTH.map((w) => ({ width: w }));

  /* 表头 */
  const head = ws.getRow(1);
  REPORT_HEAD.forEach((h, i) => {
    const c = head.getCell(i + 1);
    const look = HEAD_LOOK[i] || {};
    c.value = h;
    c.font = { name: FONT, size: 10, bold: true, color: { argb: argb(look.color || '000000') } };
    c.fill = solid(look.fill || HEAD_FILL);
    c.border = BOX;
    c.alignment = { vertical: 'bottom', wrapText: true };
  });
  head.height = 34;

  /* 一个项目一行 */
  rows.forEach((r, ri) => {
    const row = ws.getRow(ri + 2);
    const grey = r.health === 'archived';
    REPORT_KEYS.forEach((k, i) => {
      const c = row.getCell(i + 1);
      const v = clean(String(r[k] ?? ''));
      c.value = v === '' ? null : v;   // 一律文字;空着的格子真的空着(筛选里能选「空白」)
      const bold = k === 'month';
      const color = grey && k !== 'month' && k !== 'job' ? ARCHIVED_FONT : undefined;
      c.font = { name: FONT, size: 10, ...(bold ? { bold: true } : {}), ...(color ? { color: { argb: argb(color) } } : {}) };
      const fill = k === 'job' ? HEALTH_FILL[r.health] : k === 'ctype' ? CTYPE_FILL[r.ctKey] : undefined;
      if (fill) c.fill = solid(fill);
      c.border = BOX;
      c.alignment = { vertical: 'top', wrapText: true };
    });
    row.height = rowHeight(r as unknown as Record<string, string>, REPORT_KEYS, REPORT_WIDTH);
  });
  /* 同一个月 A 栏合并成一格 */
  for (const [i, n] of monthSpans(rows)) if (n > 1) ws.mergeCells(i + 2, 1, i + 1 + n, 1);

  ws.autoFilter = { from: 'A1', to: `${last}${Math.max(1, rows.length + 1)}` };
  ws.pageSetup.printTitlesRow = '1:1';

  /* 第二张表:说明 */
  const notes = wb.addWorksheet(meta.lang === 'zh' ? '说明 Notes' : 'Notes');
  notes.columns = [{ width: 22 }, { width: 96 }];
  reportNotes(meta.lang, meta).forEach(([k, v], i) => {
    const row = notes.getRow(i + 1);
    row.getCell(1).value = clean(k);
    row.getCell(1).font = { name: FONT, size: 10, bold: true };
    row.getCell(1).alignment = { vertical: 'top', wrapText: true };
    row.getCell(2).value = clean(v);
    row.getCell(2).font = { name: FONT, size: 10 };
    row.getCell(2).alignment = { vertical: 'top', wrapText: true };
  });

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
