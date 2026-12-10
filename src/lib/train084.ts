/* ===== REQ-084 · 题库用 Excel 上传 =====
   纯计算,服务端和单元测试都用:
   · bankList    现在平台上有哪些测验(模板第一列的下拉、上传时认「题库」这一列)—— 每次按当前的路径配置现算,
                 路径里加了测验、REQ-086 加了业务,这里自动多出来;
   · checkRows   一行一题的检查(预览和保存用的是同一份结果);
   · 英文单独成列:保存时按现有的 biJoin 规则拼成「中文 | English」。题目里本来就有的「/」「|」原样留着 ——
     中文里紧挨着竖线的空格换成不断行空格(看起来一样),这样显示时不会被当成中英文的分隔。
   上传的都是单选题(2 – 4 个选项、1 个答案)。 */
import type { TStage } from './train';
import { biJoin, biSplit } from './train068';
import { G_BANK_KEY } from './train068cfg';
import type { QuizQuestion } from './training';

export const X_HEADS = ['题库', '题目', 'A', 'B', 'C', 'D', '答案', '题目 English', 'A English', 'B English', 'C English', 'D English'] as const;
export const X_SHEET = '题库';
export const X_HELP = '说明';
export const X_MAX_BYTES = 2 * 1024 * 1024;   // 文件最大 2 MB
export const X_MAX_ROWS = 500;                // 一个文件最多 500 行题目
/* 下面三个和「维护题库」保存时的限制一样(server/training.ts clean):超过了那边就存不了 */
export const BANK_MAX = 100;                  // 一份题库最多 100 题
export const Q_MAX = 500;                     // 题目(中英文拼起来)最多 500 个字符
export const OPT_MAX = 300;                   // 一个选项(中英文拼起来)最多 300 个字符
export const OPT_KEYS = ['A', 'B', 'C', 'D'] as const;

export type Msg = { zh: string; en: string };
export type UploadMode = 'append' | 'replace';
export interface BankRef { key: string; zh: string; en: string; alias?: string[] }
export const G_BANK_NAME: Msg = { zh: '通用规则(只用于综合笔试)', en: 'General rules (written exam only)' };

/* 比名字:全角 / 半角、大小写、空格都不算差别 */
export const nameKey = (s: string) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
/* 比题目:全角 / 半角、大小写、首尾和连续的空格不算差别 */
export const textKey = (s: string) => String(s ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
/* 一格里的文字:换行当空格、去掉看不见的零宽字符、去首尾空格 */
export const cellText = (s: unknown) => String(s ?? '').replace(/\r\n?|\n/g, ' ').replace(/[​﻿]/g, '').trim();

/* 现在平台上所有的测验:通用规则 + 主路径和各业务路径里的每一个「测验」步骤,名字和页面上一样 */
export function bankList(cfg: { main: TStage[]; biz: Record<string, TStage[]> }): BankRef[] {
  const out: BankRef[] = [{ key: G_BANK_KEY, ...G_BANK_NAME, alias: ['通用规则', 'General rules'] }];
  const add = (track: string, stages: TStage[]) => {
    for (const s of stages || []) for (const st of s.gate || []) {
      if (st.kind !== 'quiz') continue;
      const key = track === 'main' ? `${s.id}.${st.id}` : `${track}.${s.id}.${st.id}`;
      out.push({ key, zh: cellText(st.zh) || key, en: cellText(st.en) || cellText(st.zh) || key });
    }
  };
  add('main', cfg.main);
  for (const [b, stages] of Object.entries(cfg.biz || {})) add(b, stages);
  /* 两份测验同名(PD 自己加的测验可能起一样的名字):后面带上编号,下拉里才分得开 */
  for (const lang of ['zh', 'en'] as const) {
    const n = new Map<string, number>();
    for (const b of out) n.set(nameKey(b[lang]), (n.get(nameKey(b[lang])) || 0) + 1);
    for (const b of out) if ((n.get(nameKey(b[lang])) || 0) > 1) b[lang] = `${b[lang]} [${b.key}]`;
  }
  return out;
}
export function matchBank(name: string, list: BankRef[]): BankRef | null {
  const k = nameKey(name);
  if (!k) return null;
  return list.find((b) => nameKey(b.zh) === k || nameKey(b.en) === k || b.key.toLowerCase() === k)
    || list.find((b) => (b.alias || []).some((a) => nameKey(a) === k)) || null;
}

/* 中文里紧挨着竖线的空格换成不断行空格:biSplit 按第一个「 | 」分中英文,这样题目里自己的竖线不会被拆开 */
const NB = ' ';
export const keepPipe = (zh: string) => zh.replace(/ \|/g, `${NB}|`).replace(/\| /g, `|${NB}`);
export const joinBi = (zh: string, en: string) => biJoin(keepPipe(zh), en);

export interface XRow { row: number; cells: string[] }   // row = Excel 里的行号(表头是第 1 行);cells 按 X_HEADS 的顺序
export type RowStatus = 'ok' | 'dup' | 'bad';
export type NewQuestion = Omit<QuizQuestion, 'id'>;
export interface RowResult {
  row: number;
  bank: string;            // 文件里写的题库名称
  key: string | null;      // 认出来的题库
  q: string;
  answer: string;
  status: RowStatus;       // ok 可以导入 / dup 已有,跳过 / bad 有问题
  problems: Msg[];
  question: NewQuestion | null;
}
export interface BankChange { key: string; zh: string; en: string; before: number; add: number; after: number }
export interface CheckResult { mode: UploadMode; rows: RowResult[]; total: number; ok: number; bad: number; dup: number; banks: BankChange[] }

/* 发给页面的:预览(一行一条,不带拼好的题)、保存的结果、每份题库最近一次改动前的备份 */
export type PreviewRow = Omit<RowResult, 'question'>;
export interface UploadPreview extends Omit<CheckResult, 'rows'> { file: string; expect: string; rows: PreviewRow[] }
export interface UploadResult { batch: string; mode: UploadMode; added: number; skipped: number; dup: number; banks: BankChange[] }
export type BackupKind = 'append' | 'replace' | 'restore';
export interface BackupInfo { id: number; key: string; zh: string; en: string; kind: BackupKind; n: number; now: number; file: string; at: number; by: string }

/* 一行一题地查。existing = 每份题库现在的题(只用来判「已有」和 100 题的上限)。
   整份替换时旧题都要换掉,所以不判「已有」,上限也只数文件里的题。 */
export function checkRows(rows: XRow[], list: BankRef[], existing: Record<string, QuizQuestion[]>, mode: UploadMode): CheckResult {
  const seen = new Map<string, number>();       // 题库 + 题目 → 第一次出现在第几行
  const added = new Map<string, number>();      // 题库 → 这个文件里已经算进去几题
  const have = new Map<string, Set<string>>();  // 题库 → 现有题目的 textKey
  const haveOf = (key: string) => {
    if (!have.has(key)) {
      const s = new Set<string>();
      for (const q of existing[key] || []) { s.add(textKey(biSplit(q.q).zh)); s.add(textKey(q.q)); }
      have.set(key, s);
    }
    return have.get(key)!;
  };
  const out: RowResult[] = rows.map(({ row, cells }) => {
    const c = Array.from({ length: X_HEADS.length }, (_, i) => cellText(cells[i]));
    const [bankName, q, , , , , ansRaw, qEn] = c;
    const opt = OPT_KEYS.map((k, i) => ({ key: k as string, zh: c[2 + i], en: c[8 + i] }));
    const answer = ansRaw.normalize('NFKC').trim().toUpperCase();
    const problems: Msg[] = [];
    const bank = matchBank(bankName, list);
    if (!bankName) problems.push({ zh: '没有选题库', en: 'No bank chosen' });
    else if (!bank) problems.push({ zh: '题库名称认不出来', en: 'Unknown bank name' });
    if (!q) problems.push({ zh: '题目是空的', en: 'The question is empty' });
    for (const o of opt.slice(0, 2)) if (!o.zh) problems.push({ zh: `${o.key} 是空的(至少要有 A、B 两个选项)`, en: `${o.key} is empty (A and B are required)` });
    for (const o of opt.slice(2)) if (!o.zh && o.en) problems.push({ zh: `${o.key} 的英文填了,但 ${o.key} 是空的`, en: `“${o.key} English” is filled in but ${o.key} is empty` });
    if (!answer) problems.push({ zh: '还没填答案', en: 'No answer given' });
    else if (!(OPT_KEYS as readonly string[]).includes(answer)) problems.push({ zh: '答案只能填 A / B / C / D', en: 'The answer must be A, B, C or D' });
    else if (!opt.find((o) => o.key === answer)!.zh) problems.push({ zh: `答案 ${answer} 指向的选项是空的`, en: `Answer ${answer} points to an empty option` });
    const text = joinBi(q, qEn);
    if (text.length > Q_MAX) problems.push({ zh: `题目太长(中英文合起来最多 ${Q_MAX} 个字符)`, en: `The question is too long (${Q_MAX} characters at most, both languages together)` });
    const options = opt.filter((o) => o.zh).map((o) => ({ key: o.key, text: joinBi(o.zh, o.en) }));
    for (const o of options) if (o.text.length > OPT_MAX) problems.push({ zh: `${o.key} 太长(中英文合起来最多 ${OPT_MAX} 个字符)`, en: `${o.key} is too long (${OPT_MAX} characters at most, both languages together)` });

    let status: RowStatus = problems.length ? 'bad' : 'ok';
    if (status === 'ok' && bank) {
      const id = `${bank.key}\n${textKey(q)}`;
      const first = seen.get(id);
      if (first != null) { status = 'bad'; problems.push({ zh: `和第 ${first} 行重复(同一份题库里题目一样)`, en: `Same question as row ${first} in this bank` }); }
      else seen.set(id, row);
    }
    if (status === 'ok' && bank && mode === 'append' && haveOf(bank.key).has(textKey(q))) status = 'dup';
    if (status === 'ok' && bank) {
      const n = (mode === 'append' ? (existing[bank.key] || []).length : 0) + (added.get(bank.key) || 0);
      if (n >= BANK_MAX) { status = 'bad'; problems.push({ zh: `这份题库最多 ${BANK_MAX} 题,放不下了`, en: `This bank holds ${BANK_MAX} questions at most — no room left` }); }
      else added.set(bank.key, (added.get(bank.key) || 0) + 1);
    }
    return {
      row, bank: bankName, key: bank?.key || null, q, answer: ansRaw, status, problems,
      question: status === 'ok' ? { kind: 'single', q: text, options, answer: [answer] } : null,
    };
  });
  const banks: BankChange[] = list.filter((b) => added.get(b.key)).map((b) => {
    const before = (existing[b.key] || []).length, add = added.get(b.key) || 0;
    return { key: b.key, zh: b.zh, en: b.en, before, add, after: mode === 'append' ? before + add : add };
  });
  const count = (s: RowStatus) => out.filter((r) => r.status === s).length;
  return { mode, rows: out, total: out.length, ok: count('ok'), bad: count('bad'), dup: count('dup'), banks };
}

/* 新题的编号:和这份题库里已有的不重复 */
export function newIds(n: number, used: Iterable<string>, rand: () => number = Math.random): string[] {
  const taken = new Set(used), out: string[] = [];
  while (out.length < n) {
    const id = `x${rand().toString(36).slice(2, 10).padEnd(8, '0')}`;
    if (taken.has(id)) continue;
    taken.add(id); out.push(id);
  }
  return out;
}

/* 预览和保存之间题库有没有变:保存时把预览看到的数字带回来比一下 */
export const expectOf = (r: Pick<CheckResult, 'total' | 'ok' | 'bad' | 'dup'>) => `${r.total}/${r.ok}/${r.bad}/${r.dup}`;

/* ── 模板「说明」表的内容(中英两套都写在表里)── */
export const HELP_TITLE: Msg = { zh: '题库上传模板 · 怎么填', en: 'Question bank template · how to fill it in' };
export const HELP_COLS: { col: string; zh: string; en: string }[] = [
  { col: '题库', zh: '必填。从下拉里选(下拉里是平台上现在所有的测验)。一个文件可以同时放几份题库。', en: 'Required. Pick from the list (every quiz on the platform right now). One file can hold several banks.' },
  { col: '题目', zh: '必填。题目里可以有「/」「|」这些符号,原样保存。', en: 'Required. Symbols such as “/” and “|” inside the question are kept as they are.' },
  { col: 'A、B', zh: '必填。至少要有 A、B 两个选项。', en: 'Required. A and B must both be filled in.' },
  { col: 'C、D', zh: '可以空着。', en: 'Optional.' },
  { col: '答案', zh: '必填。下拉选 A / B / C / D,要指向一个填了内容的选项。', en: 'Required. Pick A / B / C / D — it must point to an option that is filled in.' },
  { col: '题目 English … D English', zh: '可以整列不填。不填就中英文都显示中文。英文单独写在这几列,不要和中文写在同一格里。', en: 'Optional. Leave blank and the Chinese text is shown in both languages. Write English in these columns only, not in the same cell as the Chinese.' },
];
export const HELP_NOTES: Msg[] = [
  { zh: `第一张表「${X_SHEET}」一行一题,从第 2 行开始填。不要改第 1 行的表头。`, en: `Sheet 1 “${X_SHEET}”: one question per row, starting at row 2. Do not change the header in row 1.` },
  { zh: `只收 .xlsx,文件最大 2 MB,最多 ${X_MAX_ROWS} 行;一份题库最多 ${BANK_MAX} 题。`, en: `Only .xlsx, 2 MB at most, ${X_MAX_ROWS} rows at most; one bank holds ${BANK_MAX} questions at most.` },
  { zh: '上传的都是单选题(2 – 4 个选项、1 个答案)。多选题、判断题在平台上「维护题库」里手动加。', en: 'Uploaded questions are all single choice (2 – 4 options, 1 answer). Add multiple-choice and true / false questions by hand under “Maintain” on the platform.' },
  { zh: '上传后先预览,确认了才保存。和题库里已有的题题目一样的,会自动跳过。', en: 'After uploading you see a preview first; nothing is saved until you confirm. A question that is already in the bank is skipped.' },
  { zh: '这张「说明」表里的内容(包括下面的示例)不会被导入。', en: 'Nothing on this “说明” sheet (including the examples below) is ever imported.' },
];
export const HELP_SAMPLE_TITLE: Msg = { zh: '示例(只是示范,不会被导入)', en: 'Examples (for illustration only — never imported)' };
/* 两行示例:一行中英文都填、4 个选项;一行只填中文、3 个选项。「题库」那一格用当前清单里的名字填 */
export const HELP_SAMPLES: string[][] = [
  ['', '交图时间要确认到多细?', '哪一天', '哪个月', '哪一周', '精确到钟点', 'D', 'How precise must the deadline be?', 'The day', 'The month', 'The week', 'The exact hour'],
  ['', '客户会议结束后,PM 当天要发什么?', '发票', '会议纪要 E2', '不用发', '', 'B', '', '', '', '', ''],
];
export const HELP_BANKS_TITLE: Msg = { zh: '现在平台上的题库(第一列下拉里的内容)', en: 'Banks on the platform right now (the choices in column 1)' };
