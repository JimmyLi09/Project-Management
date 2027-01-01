/* ===== REQ-084 · 题库用 Excel 上传(服务端)=====
   下载模板 → 填 → 上传 → 预览 → 保存;保存前给每一份被改动的题库留备份,可以恢复。
   · 全部只有 PD / BD(含 FW):下载模板、预览、保存、看备份、恢复,别人一律 403(REQ-083 的 canMaintainQuiz);
   · 预览不写库;保存时把文件再读一遍、再查一遍(和预览是同一个 checkRows),在一个事务里写:要么都进、要么都不进;
   · 只加一张表 tr_quiz_bak:每份题库每次被上传 / 恢复改动之前的题,原样存一行(不删、不改);
   · 及格线不动;tr_passes(过关记录)、tr_exam(综合笔试当时的题目快照)都不碰,已经考过的成绩不变。 */
import { engBankRefs } from './path107';
import ExcelJS from 'exceljs';
import type Database from 'better-sqlite3';
import { getDb } from './db';
import type { User } from '@/lib/types';
import { bad, deny, locked, TrainError } from './trainErr';
import { canMaintainQuiz, meOf } from './train062';
import { getConfig, getQuiz, saveQuiz, viewOf, type BakRow } from './trainStore';
import type { QuizQuestion } from '@/lib/training';
import {
  HELP_BANKS_TITLE, HELP_COLS, HELP_NOTES, HELP_SAMPLES, HELP_SAMPLE_TITLE, HELP_TITLE, X_HEADS, X_HELP, X_MAX_BYTES, X_MAX_ROWS, X_SHEET,
  bankList, cellText, checkRows, expectOf, nameKey, newIds,
  type BackupInfo, type BankRef, type CheckResult, type UploadMode, type UploadPreview, type UploadResult, type XRow,
} from '@/lib/train084';

type Db = Database.Database;
type Who = Pick<User, 'name' | 'role'>;
export interface UpFile { name: string; buf: Buffer }

/* 权限:和「维护题库」一样 —— 只有 PD / BD;自己还在新人期(还要考综合笔试)的人不给看答案 */
function guard(user: Who, now: number, answers = true) {
  const d = getDb();
  const me = meOf(d, user);
  if (!canMaintainQuiz(me)) throw deny('只有 PD / BD 可以上传和恢复题库', 'Only PD / BD can upload and restore question banks');
  const cfg = getConfig(d);
  if (answers && viewOf(d, me.name, now, cfg).exit?.status === 'novice') throw deny('你还在新人期,要考综合笔试,不能看题库的答案', 'You are still in the induction and will sit the written exam, so you cannot see the answers');
  /* REQ-107:工程师题库也用这个上传(「题库」那一列写「工程师 · 技术摸底」「工程师 · 产品基础 · LED」「工程师 · 转正笔试」) */
  return { d, me, cfg, list: [...bankList(cfg), ...engBankRefs(d).map((b) => ({ key: b.key, zh: b.zh, en: b.en, ...(b.alias ? { alias: b.alias } : {}) }))] };
}

/* ── 模板 ── */
const HEAD_FILL = { type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb: 'FFEFEBE2' } };
const THIN = { style: 'thin' as const, color: { argb: 'FFD9D4CA' } };
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const WIDTHS = [26, 46, 22, 22, 22, 22, 8, 46, 22, 22, 22, 22];

export async function templateXlsx(user: Who, lang: 'zh' | 'en' = 'zh', now = Date.now()): Promise<Buffer> {
  const { d, list } = guard(user, now, false);
  const names = list.map((b) => (lang === 'en' ? b.en : b.zh));
  const wb = new ExcelJS.Workbook();
  wb.created = new Date(now);

  /* 第一张表「题库」:只有表头,一行一题。整列设成文本,「1/2」「M1 / M2 / M3」不会被 Excel 改成日期 */
  const ws = wb.addWorksheet(X_SHEET, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = X_HEADS.map((h, i) => ({ header: h, width: WIDTHS[i], style: { numFmt: '@', alignment: { vertical: 'top', wrapText: true }, font: { name: 'Arial', size: 10 } } }));
  ws.getRow(1).eachCell((c) => { c.font = { name: 'Arial', size: 10, bold: true }; c.fill = HEAD_FILL; c.border = BOX; });

  /* 第二张表「说明」:每一列怎么填、注意事项、两行示例、现在平台上的题库(第一列的下拉引用这一段) */
  const hp = wb.addWorksheet(X_HELP);
  hp.columns = [{ width: 30 }, { width: 62 }, { width: 62 }, ...WIDTHS.slice(3).map((w) => ({ width: Math.min(w, 24) }))];
  const wrap = { vertical: 'top' as const, wrapText: true };
  const line = (cells: string[], bold = false) => {
    const r = hp.addRow(cells);
    r.eachCell((c) => { c.font = { name: 'Arial', size: 10, bold }; c.alignment = wrap; });
    return r;
  };
  const title = (zh: string, en: string) => { hp.addRow([]); const r = hp.addRow([`${zh} / ${en}`]); r.getCell(1).font = { name: 'Arial', size: 11, bold: true }; return r; };
  const r0 = hp.addRow([`${HELP_TITLE.zh} / ${HELP_TITLE.en}`]);
  r0.getCell(1).font = { name: 'Arial', size: 14, bold: true };
  hp.addRow([]);
  line(['列 / Column', '怎么填', 'How to fill it in'], true).eachCell((c) => { c.fill = HEAD_FILL; c.border = BOX; });
  for (const c of HELP_COLS) line([c.col, c.zh, c.en]).eachCell((x) => { x.border = BOX; });
  hp.addRow([]);
  for (const n of HELP_NOTES) line(['·', n.zh, n.en]);
  title(HELP_SAMPLE_TITLE.zh, HELP_SAMPLE_TITLE.en);
  line([...X_HEADS], true).eachCell((c) => { c.fill = HEAD_FILL; c.border = BOX; });
  HELP_SAMPLES.forEach((s, i) => line([names[Math.min(i ? 0 : 1, names.length - 1)], ...s.slice(1)]).eachCell((c) => { c.border = BOX; }));
  title(HELP_BANKS_TITLE.zh, HELP_BANKS_TITLE.en);
  line([lang === 'en' ? 'Bank (as in the list)' : '题库(下拉里的名字)', lang === 'en' ? '中文名' : 'English', '现在几题 / Questions now'], true).eachCell((c) => { c.fill = HEAD_FILL; c.border = BOX; });
  const first = hp.rowCount + 1;
  for (const b of list) {
    const r = line([lang === 'en' ? b.en : b.zh, lang === 'en' ? b.zh : b.en, '']);
    r.getCell(3).value = getQuiz(d, b.key).questions.length;
    r.eachCell((c) => { c.border = BOX; });
  }
  const last = hp.rowCount;

  /* 下拉:题库 = 「说明」表里那一段名字(引用一段格子,名字里有逗号、清单再长都不怕);答案 = A / B / C / D */
  const end = X_MAX_ROWS + 1;
  /* 一整段设一条(exceljs 的类型里没写 worksheet.dataValidations,运行时一直有) */
  const dv = (ws as unknown as { dataValidations: { add(range: string, v: ExcelJS.DataValidation): void } }).dataValidations;
  dv.add(`A2:A${end}`, {
    type: 'list', allowBlank: true, formulae: [`${X_HELP}!$A$${first}:$A$${last}`],
    showErrorMessage: true, errorStyle: 'error', errorTitle: '题库 / Bank', error: '请从下拉里选题库 / Pick a bank from the list',
  });
  dv.add(`G2:G${end}`, {
    type: 'list', allowBlank: true, formulae: ['"A,B,C,D"'],
    showErrorMessage: true, errorStyle: 'error', errorTitle: '答案 / Answer', error: '答案只能填 A / B / C / D / The answer must be A, B, C or D',
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* ── 读上传的文件 ── */
/* 解开以后有多大(读 zip 的目录,不解压):一个很小的压缩包可以解出很大的内容,先挡掉 */
function unzippedSize(buf: Buffer): number {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0 || eocd + 22 > buf.length) return -1;
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16), total = 0;
  for (let i = 0; i < n; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) return -1;
    total += buf.readUInt32LE(p + 24);
    p += 46 + buf.readUInt16LE(p + 28) + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return total;
}
const MAX_UNZIPPED = 40 * 1024 * 1024;

export async function readXlsx(file: UpFile): Promise<XRow[]> {
  const { name, buf } = file;
  if (/\.xls$/i.test(name) || (buf.length >= 4 && buf.readUInt32BE(0) === 0xd0cf11e0)) {
    throw bad('这是旧版的 .xls 文件。请用平台的模板(.xlsx)填好再上传,或在 Excel 里「另存为 .xlsx」', 'This is an old .xls file. Please use the platform template (.xlsx), or “Save As .xlsx” in Excel');
  }
  if (!/\.xlsx$/i.test(name)) throw bad('只收 .xlsx 文件。请用「下载 Excel 模板」下载的模板来填', 'Only .xlsx files are accepted. Please fill in the template from “Download Excel template”');
  if (buf.length > X_MAX_BYTES) throw bad('文件超过 2 MB,太大了。请分成几个文件上传', 'The file is larger than 2 MB. Please split it into several files');
  const unz = buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50 ? unzippedSize(buf) : -1;
  if (unz < 0) throw bad('这个文件打不开,不是有效的 .xlsx。请用平台的模板重新填', 'This file cannot be opened — it is not a valid .xlsx. Please start again from the platform template');
  if (unz > MAX_UNZIPPED) throw bad('这个文件里的内容太多,不像是题库模板。请用平台的模板重新填', 'This file holds far too much data to be a question bank template. Please start again from the platform template');
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]); }
  catch { throw bad('这个文件打不开,不是有效的 .xlsx。请用平台的模板重新填', 'This file cannot be opened — it is not a valid .xlsx. Please start again from the platform template'); }
  const ws = wb.getWorksheet(X_SHEET) || wb.worksheets[0];
  if (!ws) throw bad('文件里没有表。请用平台的模板重新填', 'The file has no sheet. Please start again from the platform template');
  const text = (r: ExcelJS.Row, i: number) => { try { return cellText(r.getCell(i).text); } catch { return ''; } };
  const head = X_HEADS.map((_, i) => text(ws.getRow(1), i + 1));
  const wrong = X_HEADS.map((h, i) => (nameKey(h) === nameKey(head[i]) ? '' : `${String.fromCharCode(65 + i)}1`)).filter(Boolean);
  if (wrong.length) {
    throw bad(`第 1 行的表头和模板不一样(${wrong.join('、')})。表头不能改,请重新下载模板,把题目贴进去再上传`,
      `The header in row 1 does not match the template (${wrong.join(', ')}). The header must not be changed — please download the template again and paste your questions into it`);
  }
  const rows: XRow[] = [];
  ws.eachRow({ includeEmpty: false }, (r, n) => {
    if (n < 2) return;
    const cells = X_HEADS.map((_, i) => text(r, i + 1));
    if (cells.some(Boolean)) rows.push({ row: n, cells });
  });
  if (!rows.length) throw bad('文件里没有题目(第 2 行起都是空的)', 'There are no questions in the file (everything from row 2 down is empty)');
  if (rows.length > X_MAX_ROWS) throw bad(`文件里有 ${rows.length} 行,超过了一次最多 ${X_MAX_ROWS} 行。请分成几个文件上传`, `The file has ${rows.length} rows — more than the ${X_MAX_ROWS} allowed at once. Please split it into several files`);
  return rows;
}

const modeOf = (m: unknown): UploadMode => (m === 'replace' ? 'replace' : 'append');
function check(d: Db, list: BankRef[], rows: XRow[], mode: UploadMode): CheckResult {
  const existing: Record<string, QuizQuestion[]> = {};
  for (const b of list) existing[b.key] = getQuiz(d, b.key).questions;
  return checkRows(rows, list, existing, mode);
}
/* 发给页面的预览:一行一条,不带拼好的题(页面用不着) */
const slim = (file: string, r: CheckResult): UploadPreview => ({
  file, mode: r.mode, total: r.total, ok: r.ok, bad: r.bad, dup: r.dup, expect: expectOf(r), banks: r.banks,
  rows: r.rows.map((x) => ({ row: x.row, bank: x.bank, key: x.key, q: x.q, answer: x.answer, status: x.status, problems: x.problems })),
});

/* 预览:只读文件、只查,不写库 */
export async function previewUpload(user: Who, file: UpFile, mode: unknown, now = Date.now()): Promise<UploadPreview> {
  const { d, list } = guard(user, now);
  return slim(file.name, check(d, list, await readXlsx(file), modeOf(mode)));
}

const rawQuiz = (d: Db, key: string) => d.prepare('SELECT questions FROM tr_quiz WHERE key = ?').get(key) as { questions: string } | undefined;
const batchId = (now: number) => `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
function backup(d: Db, batch: string, key: string, kind: BakRow['kind'], nAfter: number, file: string, by: string, now: number) {
  const raw = rawQuiz(d, key);
  const before = getQuiz(d, key).questions.length;
  d.prepare('INSERT INTO tr_quiz_bak (batch, key, kind, questions, had, n_before, n_after, file, at, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(batch, key, kind, raw?.questions ?? '[]', raw ? 1 : 0, before, nAfter, file.slice(0, 200), now, by);
}

/* 保存:文件再读一遍、再查一遍;一个事务。
   opts.skipBad  有问题的行跳过(不给就不存);
   opts.confirm  整份替换要再确认一次;
   opts.expect   预览时看到的「行数 / 可导入 / 有问题 / 已有」,对不上说明题库在预览之后变了,让他重新预览 */
export async function saveUpload(user: Who, file: UpFile, opts: { mode?: unknown; skipBad?: boolean; confirm?: boolean; expect?: string }, now = Date.now()): Promise<UploadResult> {
  const { d, me, list } = guard(user, now);
  const mode = modeOf(opts.mode);
  const rows = await readXlsx(file);
  let out: UploadResult | null = null;
  d.transaction(() => {
    const r = check(d, list, rows, mode);
    if (opts.expect != null && opts.expect !== '' && opts.expect !== expectOf(r)) throw locked('题库在你预览之后有变化,请重新预览再保存', 'The banks changed after your preview — please preview again before saving');
    if (r.bad && !opts.skipBad) throw bad(`有 ${r.bad} 行有问题。回去改文件,或者选「跳过有问题的行」`, `${r.bad} row(s) have problems. Fix the file, or choose to skip those rows`);
    if (!r.ok) throw bad('没有可以导入的题', 'There is nothing to import');
    if (mode === 'replace' && !opts.confirm) throw bad('整份替换要再确认一次', 'Replacing whole banks needs a second confirmation');
    const batch = batchId(now);
    for (const b of r.banks) {
      const cur = getQuiz(d, b.key);
      const add = r.rows.filter((x) => x.key === b.key && x.status === 'ok').map((x) => x.question!);
      const keep = mode === 'append' ? cur.questions : [];
      const ids = newIds(add.length, cur.questions.map((q) => q.id));   // 整份替换也避开旧编号:旧题的作答记录不会对到新题上
      backup(d, batch, b.key, mode, keep.length + add.length, file.name, me.name, now);
      saveQuiz(d, b.key, [...keep, ...add.map((q, i) => ({ id: ids[i], ...q }))], cur.passScore, me.name, now);   // 及格线不动
    }
    out = { batch, mode, added: r.ok, skipped: r.bad, dup: r.dup, banks: r.banks };
  })();
  return out as unknown as UploadResult;
}

/* ── 备份:每份题库「最近一次改动前的版本」,可以恢复 ── */
const latest = (d: Db) => d.prepare('SELECT * FROM tr_quiz_bak WHERE id IN (SELECT MAX(id) FROM tr_quiz_bak GROUP BY key) ORDER BY at DESC, id DESC').all() as BakRow[];
const parse = (s: string): QuizQuestion[] => { try { const x = JSON.parse(s); return Array.isArray(x) ? x : []; } catch { return []; } };
export function listBackups(user: Who, now = Date.now()): BackupInfo[] {
  const { d, list } = guard(user, now);
  return latest(d).map((r) => {
    const b = list.find((x) => x.key === r.key);
    return { id: r.id, key: r.key, zh: b?.zh || r.key, en: b?.en || r.key, kind: r.kind, n: parse(r.questions).length, now: getQuiz(d, r.key).questions.length, file: r.file, at: r.at, by: r.by };
  });
}
/* 恢复:把这份题库换回备份里的题。换之前现在的题也留一份(kind = restore),所以恢复错了还能换回去。及格线不动 */
export function restoreBackup(user: Who, id: unknown, now = Date.now()) {
  const { d, me } = guard(user, now);
  const row = d.prepare('SELECT * FROM tr_quiz_bak WHERE id = ?').get(Number(id)) as BakRow | undefined;
  if (!row) throw new TrainError('没有这份备份 / No such backup', 404);
  d.transaction(() => {
    const top = d.prepare('SELECT MAX(id) AS id FROM tr_quiz_bak WHERE key = ?').get(row.key) as { id: number };
    if (top.id !== row.id) throw locked('这份题库后来又改动过,请刷新后再看', 'This bank has been changed again since — please refresh and look again');
    const old = parse(row.questions), cur = getQuiz(d, row.key);
    backup(d, batchId(now), row.key, 'restore', old.length, '', me.name, now);
    saveQuiz(d, row.key, old, cur.passScore, me.name, now);
  })();
  return { key: row.key, n: parse(row.questions).length };
}
