/* ===== REQ-107 · 工程师的成长路径、题库、转正 —— 纯函数,前后端和单元测试共用 =====
   职位级别在工程师线上的人(REQ-105),新人期走工程师自己的路径(附录 D):
     关 E0 入职定级 → 关 E1 基础 → 关 E2 跟勘测和画图 → 关 E3 独立出方案 → 转正
   · 走哪条路径不存:每次按「职位级别在哪条线上」现算。所以改到工程师线的那一刻就换过来,改回 PM 线 PM 路径从原来的进度接着走,
     两边的记录都留着(工程师路径的在 ep_ 开头的 3 张新表里;PM 路径的表一行不动)。
   · 关卡是固定的 5 个,步骤也是固定的(不能增减);PD / BD 可以改每一步的文字、建议时间、每个方向挂哪些知识库文档、测验的及格线。
   · 级别不在这里存:过了关就往工程师能力矩阵(REQ-106)里写一条来源是「关卡」的记录,只升不降。
     转正的前提也只看那张矩阵:至少 1 个方向「可独立」、另 1 个至少「可协助」(只数没有停用的方向)。 */
import { activeDirs, dirLabel, type EngDir } from './eng106';
import type { Msg } from './biz086';

export const ENG_PATH_KEY = 'engpath';   // tr_config 里的一行(PD / BD 改过才有;没有 = 出厂的附录 D)
export const E_STAGES = ['e0', 'e1', 'e2', 'e3', 'ex'] as const;
export type EStageId = typeof E_STAGES[number];
export interface EStepDef { id: string; zh: string; en: string }
export interface EStageDef { id: EStageId; zh: string; en: string; whenZh: string; whenEn: string; steps: EStepDef[]; resultZh: string; resultEn: string }
export interface EngPathCfg { stages: EStageDef[]; docs: Record<string, string[]>; pass: { quiz: number; exam: number } }

export const E_PASS_DEF = 80;
export const E_WEEKS = { min: 4, max: 16, def: 8 };
export const E_DIRS = { min: 1, max: 4, hint: 2 };
export const E_SELF_MAX = 4;          // 自评 0 – 4
export const E_PLACE_MAX = 2;         // 定级时最高给到「可协助」
export const E_AWARE = 1, E_ASSIST = 2, E_INDEP = 3;
export const E_DOCS_MAX = 20;         // 一个方向最多挂 20 篇文档(和 REQ-086 一样)
export const E_TXT_MAX = 300;         // 一段文字最多 300 个字
export const E_TASKS = ['survey', 'drawing', 'equip'] as const;   // 关 E2 的三样
/* 定级时能选的起步级别(职位清单里还在、而且在工程师线上的才能选) */
export const E_START_KEYS = ['jr_engineer', 'engineer'];

/* 附录 D(逐字;括号里的需求编号不显示在页面上) */
export const DEFAULT_ENG_PATH: EngPathCfg = {
  stages: [
    {
      id: 'e0', zh: '入职定级', en: 'Placement', whenZh: '入职 1 周内', whenEn: 'Within the first week',
      steps: [
        { id: 'self', zh: '自评:4 个技术方向各会到什么程度(0 – 4)', en: 'Self-assessment: how far along they are in each of the 4 technical directions (0 – 4)' },
        { id: 'talk', zh: '面谈:带教人签核', en: 'Interview: signed off by the mentor' },
        { id: 'test', zh: '技术摸底测验(工程师题库,只记分,不设通过线;题库空或不需要时 PD / BD 可以跳过,写原因)', en: 'Technical placement test (engineer question bank; scored only, no pass mark; PD / BD can skip it with a reason when the bank is empty or the test is not needed)' },
        { id: 'place', zh: '带教人填定级结果:起步级别(Junior Engineer / Engineer)、先学哪几个方向(1 – 4 个,建议 2 个)、学习期(4 – 16 周,默认 8)', en: 'The mentor records the placement: starting level (Junior Engineer / Engineer), which directions to learn first (1 – 4, 2 suggested) and the learning period (4 – 16 weeks, 8 by default)' },
      ],
      resultZh: '自动生成个人计划草稿,PD / FW 定稿。', resultEn: 'A personal plan draft is created automatically; PD / FW finalise it.',
    },
    {
      id: 'e1', zh: '基础', en: 'Basics', whenZh: '第 1 – 2 周', whenEn: 'Weeks 1 – 2',
      steps: [
        { id: 'docs', zh: '读知识库:所选方向的流程、清单、关键节点、重点注意(每个方向挂哪些文档由 PD / BD 设)', en: 'Read the knowledge base: process, checklists, key points and cautions for the chosen directions (PD / BD decide which documents each direction links to)' },
        { id: 'av', zh: '学会用 AV 方案成本平台出一份方案(带教人签核)', en: 'Learn to produce a proposal on the AV proposal costing platform (signed off by the mentor)' },
        { id: 'quiz', zh: '每个所选方向的产品基础测验(8 题,80 分及格)', en: 'Product basics quiz for each chosen direction (8 questions, pass mark 80)' },
      ],
      resultZh: '测验通过的方向 →「了解」', resultEn: 'Directions whose quiz is passed → “Aware”',
    },
    {
      id: 'e2', zh: '跟勘测和画图', en: 'Surveys and drawings', whenZh: '每个所选方向各做一遍', whenEn: 'Once for each chosen direction',
      steps: [
        { id: 'survey', zh: '跟一次现场勘测,自己填勘测清单', en: 'Join one site survey and fill in the survey checklist yourself' },
        { id: 'drawing', zh: '照一个真实项目画一份施工图纸', en: 'Draw one set of construction drawings from a real project' },
        { id: 'equip', zh: '列一份设备清单,和供应商核对一次参数和交期', en: 'List the equipment and check the specs and lead times with the supplier once' },
      ],
      resultZh: '三样都签核的方向 →「可协助」', resultEn: 'Directions with all three signed off → “Can assist”',
    },
    {
      id: 'e3', zh: '独立出方案', en: 'Independent proposal', whenZh: '至少 1 个方向', whenEn: 'At least 1 direction',
      steps: [
        { id: 'solo', zh: '独立完成一个项目的勘测 + 技术方案 + 图纸 + 设备下单前核对;带教人只审不改(签核时勾「没有替他改」);PD / BD 抽查', en: 'Complete one project’s survey + technical proposal + drawings + pre-order equipment check independently; the mentor reviews without correcting (and ticks “I did not correct it for them” when signing off); PD / BD spot-check' },
      ],
      resultZh: '这个方向 →「可独立」', resultEn: 'That direction → “Independent”',
    },
    {
      id: 'ex', zh: '转正', en: 'Confirmation', whenZh: '学习期结束前', whenEn: 'Before the learning period ends',
      steps: [
        { id: 'exam', zh: '技术笔试(工程师题库,80 分及格)', en: 'Technical written exam (engineer question bank, pass mark 80)' },
        { id: 'talk', zh: 'PD 面谈(PD / BD 签核)', en: 'Interview with PD (signed off by PD / BD)' },
      ],
      resultZh: '状态「已转正」;职位级别 = 定级时选的那一级(PD / BD 可改)', resultEn: 'Status “Confirmed”; position level = the level chosen at placement (PD / BD can change it)',
    },
  ],
  docs: {},
  pass: { quiz: E_PASS_DEF, exam: E_PASS_DEF },
};
export const ePre: Msg = { zh: '前提:至少 1 个方向「可独立」、另 1 个「可协助」', en: 'Prerequisite: at least 1 direction “Independent” and another “Can assist”' };
export const eStageNo = (id: EStageId) => (id === 'ex' ? '' : id.toUpperCase());
/* 页面上关的名字:关 E0 · 入职定级;转正就是「转正」 */
export const eStageName = (s: Pick<EStageDef, 'id' | 'zh' | 'en'>, lang: 'zh' | 'en') =>
  (s.id === 'ex' ? (lang === 'zh' ? s.zh : s.en || s.zh) : lang === 'zh' ? `关 ${eStageNo(s.id)} · ${s.zh}` : `Stage ${eStageNo(s.id)} · ${s.en || s.zh}`);

const clip = (s: unknown, max = E_TXT_MAX) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max * 2);
const passOf = (x: unknown, def: number) => { const n = Math.round(Number(x)); return Number.isFinite(n) && n >= 1 && n <= 100 ? n : def; };
const copy = (c: EngPathCfg): EngPathCfg => JSON.parse(JSON.stringify(c)) as EngPathCfg;

/* 库里存的那一行 → 配置。关和步骤永远是出厂那几个(按 id 对);没存、存坏了的那一段 = 出厂的文字 */
export function normEngPath(raw: unknown): EngPathCfg {
  const out = copy(DEFAULT_ENG_PATH);
  if (!raw || typeof raw !== 'object') return out;
  const r = raw as { stages?: unknown; docs?: unknown; pass?: { quiz?: unknown; exam?: unknown } };
  const txt = (v: unknown, def: string) => (typeof v === 'string' && clip(v) ? clip(v) : def);
  for (const st of out.stages) {
    const x = (Array.isArray(r.stages) ? r.stages : []).find((y) => (y as { id?: unknown })?.id === st.id) as Partial<EStageDef> | undefined;
    if (!x) continue;
    st.zh = txt(x.zh, st.zh); st.en = txt(x.en, st.en);
    st.whenZh = txt(x.whenZh, st.whenZh); st.whenEn = txt(x.whenEn, st.whenEn);
    st.resultZh = txt(x.resultZh, st.resultZh); st.resultEn = txt(x.resultEn, st.resultEn);
    for (const sp of st.steps) {
      const y = (Array.isArray(x.steps) ? x.steps : []).find((z) => (z as { id?: unknown })?.id === sp.id) as Partial<EStepDef> | undefined;
      if (y) { sp.zh = txt(y.zh, sp.zh); sp.en = txt(y.en, sp.en); }
    }
  }
  if (r.docs && typeof r.docs === 'object') {
    for (const [k, v] of Object.entries(r.docs as Record<string, unknown>)) {
      if (!/^[a-z][0-9a-z]{1,11}$/.test(k) || !Array.isArray(v)) continue;
      const ids = [...new Set(v.map((x) => String(x || '')).filter(Boolean))].slice(0, E_DOCS_MAX);
      if (ids.length) out.docs[k] = ids;
    }
  }
  out.pass = { quiz: passOf(r.pass?.quiz, E_PASS_DEF), exam: passOf(r.pass?.exam, E_PASS_DEF) };
  return out;
}
export const isDefaultEngPath = (c: EngPathCfg) => JSON.stringify(c) === JSON.stringify(DEFAULT_ENG_PATH);

/* PD / BD 保存「工程师路径」时的检查:中文必填、每段最多 300 个字、及格线 1 – 100、文档只能挂在现有的方向上。
   关和步骤不能增减:按 id 对,多出来的不认,少了的那一段不动 */
export function cleanEngPath(input: unknown, cur: EngPathCfg, dirKeys: string[]): { cfg: EngPathCfg } | { err: Msg } {
  const out = copy(cur);
  const r = (input && typeof input === 'object' ? input : {}) as { stages?: unknown; docs?: unknown; pass?: { quiz?: unknown; exam?: unknown } };
  const one = (v: unknown, def: string, what: Msg, need: boolean): string | Msg => {
    if (v === undefined) return def;
    const s = String(v ?? '').replace(/\s+/g, ' ').trim();
    if (!s && need) return { zh: `${what.zh}不能空着`, en: `${what.en} cannot be empty` };
    if ([...s].length > E_TXT_MAX) return { zh: `${what.zh}最多 ${E_TXT_MAX} 个字`, en: `${what.en} can be at most ${E_TXT_MAX} characters` };
    return s;
  };
  for (const st of out.stages) {
    const x = (Array.isArray(r.stages) ? r.stages : []).find((y) => (y as { id?: unknown })?.id === st.id) as Partial<EStageDef> | undefined;
    if (!x) continue;
    const nm = { zh: `「${eStageName(st, 'zh')}」`, en: `“${eStageName(st, 'en')}”` };
    const set = (k: 'zh' | 'en' | 'whenZh' | 'whenEn' | 'resultZh' | 'resultEn', what: Msg, need: boolean): Msg | null => {
      const v = one(x[k], st[k], { zh: `${nm.zh}的${what.zh}`, en: `${what.en} of ${nm.en}` }, need);
      if (typeof v !== 'string') return v;
      st[k] = v; return null;
    };
    const e = set('zh', { zh: '名称', en: 'The name' }, true) || set('en', { zh: '英文名称', en: 'The English name' }, false)
      || set('whenZh', { zh: '建议时间', en: 'The suggested time' }, false) || set('whenEn', { zh: '英文建议时间', en: 'The English suggested time' }, false)
      || set('resultZh', { zh: '过关结果', en: 'The result' }, false) || set('resultEn', { zh: '英文过关结果', en: 'The English result' }, false);
    if (e) return { err: e };
    for (const [i, sp] of st.steps.entries()) {
      const y = (Array.isArray(x.steps) ? x.steps : []).find((z) => (z as { id?: unknown })?.id === sp.id) as Partial<EStepDef> | undefined;
      if (!y) continue;
      const what = { zh: `${nm.zh}第 ${i + 1} 步的文字`, en: `The text of step ${i + 1} of ${nm.en}` };
      const zh = one(y.zh, sp.zh, what, true);
      if (typeof zh !== 'string') return { err: zh };
      const en = one(y.en, sp.en, { zh: `${what.zh}(English)`, en: `${what.en} (English)` }, false);
      if (typeof en !== 'string') return { err: en };
      sp.zh = zh; sp.en = en;
    }
  }
  if (r.docs !== undefined) {
    if (!r.docs || typeof r.docs !== 'object' || Array.isArray(r.docs)) return { err: { zh: '挂的文档不对', en: 'Invalid linked documents' } };
    const docs: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(r.docs as Record<string, unknown>)) {
      if (!dirKeys.includes(k)) return { err: { zh: '没有这个技术方向', en: 'No such technical direction' } };
      if (!Array.isArray(v)) return { err: { zh: '挂的文档不对', en: 'Invalid linked documents' } };
      const ids = [...new Set(v.map((x) => String(x || '')).filter(Boolean))];
      if (ids.length > E_DOCS_MAX) return { err: { zh: `一个方向最多挂 ${E_DOCS_MAX} 篇文档`, en: `A direction can link at most ${E_DOCS_MAX} documents` } };
      if (ids.length) docs[k] = ids;
    }
    out.docs = docs;
  }
  if (r.pass !== undefined) {
    for (const k of ['quiz', 'exam'] as const) {
      if (r.pass?.[k] === undefined) continue;
      const n = Number(r.pass[k]);
      if (!Number.isInteger(n) || n < 1 || n > 100) return { err: { zh: '及格线要是 1 – 100 的整数', en: 'The pass mark must be a whole number from 1 to 100' } };
      out.pass[k] = n;
    }
  }
  return { cfg: out };
}

/* ── 工程师题库(REQ-084 的那一套上传 / 预览 / 保存 / 备份照用,只是多了这几份) ──
   技术摸底一份、每个技术方向一份产品基础、转正笔试一份。方向是现算的:REQ-106 里加一个方向,这里自动多一份空的 */
export const ENG_BANK_PLACE = 'eng.place';
export const ENG_BANK_EXAM = 'eng.exam';
export const engDirBank = (dir: string) => `eng.dir.${dir}`;
export const isEngBank = (key: string) => key === ENG_BANK_PLACE || key === ENG_BANK_EXAM || /^eng\.dir\.[a-z][0-9a-z]{1,11}$/.test(key);
export interface EngBank { key: string; zh: string; en: string; kind: 'place' | 'dir' | 'exam'; dir?: string; off?: boolean; alias?: string[] }
export function engBanks(dirs: EngDir[]): EngBank[] {
  return [
    { key: ENG_BANK_PLACE, kind: 'place', zh: '工程师 · 技术摸底', en: 'Engineer · Technical placement test', alias: ['技术摸底', 'Technical placement test'] },
    ...dirs.map((x): EngBank => ({ key: engDirBank(x.key), kind: 'dir', dir: x.key, zh: `工程师 · 产品基础 · ${x.zh}`, en: `Engineer · Product basics · ${x.en || x.zh}`, ...(x.off ? { off: true } : {}) })),
    { key: ENG_BANK_EXAM, kind: 'exam', zh: '工程师 · 转正笔试', en: 'Engineer · Confirmation exam', alias: ['转正笔试', 'Confirmation exam'] },
  ];
}

/* ── 一个人的数据 → 给页面的样子 ── */
export interface ERec {
  id: number; user: string; key: string; kind: string; status: string; score: number | null;
  note: string; project: string; path: string; comment: string; data: unknown; at: number; by: string; doneAt: number | null; doneBy: string;
}
export interface EPlace { level: string; dirs: string[]; weeks: number; levels: Record<string, number>; comment: string; by: string; at: number; plan: number | null }
export type EStatus = 'none' | 'novice' | 'confirmed' | 'ended';
export interface EngData {
  user: string; mentor: string; noviceStart: number | null; status: EStatus;
  place: EPlace | null;
  dirs: string[];                       // 选的方向(定级时选的 + 后来加开的),按加的先后
  recs: ERec[];                         // 时间正序
  levels: Record<string, number>;      // 工程师能力矩阵里的级别
  bank: Record<string, { n: number; pass: number | null }>;   // 每份工程师题库现在几题、自己的及格线
  titles: Record<string, string>;      // 知识库里还在的文档:id → 标题
}
export type EState = 'locked' | 'todo' | 'submitted' | 'returned' | 'passed' | 'failed' | 'waived' | 'exempt' | 'nobank' | 'nodocs' | 'scored';
export type EKind = 'self' | 'talk' | 'test' | 'place' | 'docs' | 'av' | 'quiz' | 'task' | 'solo' | 'exam' | 'xtalk';
const DONE = new Set<EState>(['passed', 'waived', 'exempt', 'nodocs', 'scored']);
export const eDone = (s: EState) => DONE.has(s);
export interface EStepView {
  key: string; id: string; dir: string; kind: EKind; zh: string; en: string; state: EState;
  score: number | null;                 // 测验:最好的一次
  bank: string; n: number; pass: number | null;   // 测验:哪份题库、现在几题、及格线(摸底没有及格线)
  docs: { id: string; title: string }[];
  history: ERec[];
}
export interface EDirView { dir: string; level: number; steps: EStepView[]; done: boolean }
export interface EStageView extends EStageDef { status: 'locked' | 'open' | 'passed'; list: EStepView[]; dirs: EDirView[] }
export interface EngView {
  user: string; mentor: string; noviceStart: number | null; status: EStatus;
  live: boolean;                        // 还在新人期(能做、能签);已转正 / 试用结束 = 只读
  place: EPlace | null; dirs: string[]; more: string[];   // more:还能加开的方向
  levels: Record<string, number>;
  pre: { indep: number; assist: number; met: boolean };
  stages: EStageView[];
  now: EStageId;                        // 现在在哪一关(第一关没过的)
}

export const ePreOf = (levels: Record<string, number>, dirs: EngDir[]) => {
  const act = activeDirs(dirs);
  const indep = act.filter((x) => (levels[x.key] || 0) >= E_INDEP).length;
  const assist = act.filter((x) => (levels[x.key] || 0) >= E_ASSIST).length;
  return { indep, assist, met: indep >= 1 && assist >= 2 };
};
export const eStepKey = (stage: EStageId, id: string, dir = '') => (stage === 'e2' ? `e2.${dir}.${id}` : dir ? `${stage}.${id}.${dir}` : `${stage}.${id}`);

export function engView(cfg: EngPathCfg, allDirs: EngDir[], d: EngData): EngView {
  const act = activeDirs(allDirs);
  const dirs = d.dirs.filter((k) => act.some((x) => x.key === k));
  const lv = (k: string) => d.levels[k] || 0;
  const hist = (key: string) => d.recs.filter((r) => r.key === key);
  const def = (sid: EStageId) => cfg.stages.find((s) => s.id === sid)!;
  const stepDef = (sid: EStageId, id: string) => def(sid).steps.find((s) => s.id === id)!;
  const placed = !!d.place;
  const pre = ePreOf(d.levels, allDirs);
  const mk = (sid: EStageId, id: string, kind: EKind, dir: string, state: (h: ERec[]) => EState, extra: Partial<EStepView> = {}): EStepView => {
    const key = eStepKey(sid, id, dir), h = hist(key), sd = stepDef(sid, id);
    return { key, id, dir, kind, zh: sd.zh, en: sd.en, state: state(h), score: null, bank: '', n: 0, pass: null, docs: [], history: h, ...extra };
  };
  const last = (h: ERec[]) => h[h.length - 1];
  const anyPassed = (h: ERec[]) => h.some((r) => r.status === 'passed');
  const best = (h: ERec[]) => { const s = h.filter((r) => r.kind === 'quiz' && r.score != null).map((r) => r.score as number); return s.length ? Math.max(...s) : null; };
  const taskState = (h: ERec[]): EState => (anyPassed(h) ? 'passed' : last(h)?.status === 'submitted' ? 'submitted' : last(h)?.status === 'returned' ? 'returned' : 'todo');
  const quizState = (bank: string, h: ERec[], exempt: boolean): EState =>
    (anyPassed(h) ? 'passed' : h.some((r) => r.kind === 'waive') ? 'waived' : exempt ? 'exempt' : !(d.bank[bank]?.n) ? 'nobank' : last(h)?.status === 'failed' ? 'failed' : 'todo');
  const quizExtra = (bank: string, h: ERec[], pass: number | null): Partial<EStepView> => ({ bank, n: d.bank[bank]?.n || 0, pass: pass == null ? null : d.bank[bank]?.pass ?? pass, score: best(h) });

  /* 关 E0 */
  const self = mk('e0', 'self', 'self', '', (h) => (h.length ? 'passed' : 'todo'));
  const talk = mk('e0', 'talk', 'talk', '', (h) => (anyPassed(h) ? 'passed' : 'todo'));
  const testKey = eStepKey('e0', 'test');
  const test = mk('e0', 'test', 'test', '', (h) => (h.some((r) => r.kind === 'quiz') ? 'scored' : h.some((r) => r.kind === 'waive') ? 'waived' : !(d.bank[ENG_BANK_PLACE]?.n) ? 'nobank' : 'todo'),
    quizExtra(ENG_BANK_PLACE, hist(testKey), null));
  const ready = eDone(self.state) && eDone(talk.state) && eDone(test.state);
  const place = mk('e0', 'place', 'place', '', () => (placed ? 'passed' : ready ? 'todo' : 'locked'));
  const e0: EStageView = { ...def('e0'), status: placed ? 'passed' : 'open', list: [self, talk, test, place], dirs: [] };

  /* 关 E1:AV 平台一步(不分方向)+ 每个方向读文档、产品基础测验 */
  const lock = <T extends EStepView>(s: T): T => (placed ? s : { ...s, state: 'locked' });
  const av = lock(mk('e1', 'av', 'av', '', (h) => (anyPassed(h) ? 'passed' : last(h)?.status === 'submitted' ? 'submitted' : 'todo')));
  const e1Dirs: EDirView[] = dirs.map((k) => {
    const docs = (cfg.docs[k] || []).filter((id) => d.titles[id] != null).map((id) => ({ id, title: d.titles[id] }));
    const rd = mk('e1', 'docs', 'docs', k, (h) => (!docs.length ? 'nodocs' : last(h)?.status === 'done' ? 'passed' : 'todo'), { docs });
    const bank = engDirBank(k), qk = eStepKey('e1', 'quiz', k);
    const qz = mk('e1', 'quiz', 'quiz', k, (h) => quizState(bank, h, lv(k) >= E_AWARE), quizExtra(bank, hist(qk), cfg.pass.quiz));
    return { dir: k, level: lv(k), steps: [rd, qz], done: eDone(rd.state) && eDone(qz.state) };
  });
  const e1: EStageView = { ...def('e1'), status: !placed ? 'locked' : eDone(av.state) && e1Dirs.every((x) => x.done) ? 'passed' : 'open', list: [av], dirs: e1Dirs };

  /* 关 E2:每个方向三样,互不影响。这个方向已经到「可协助」(定级时给的、PD / BD 手动调的)= 没交的那几样不用做了 */
  const e2Dirs: EDirView[] = dirs.map((k) => {
    const raw = E_TASKS.map((id) => mk('e2', id, 'task', k, taskState));
    const all = raw.every((s) => s.state === 'passed');
    const steps = raw.map((s) => (!all && lv(k) >= E_ASSIST && s.state !== 'passed' && s.state !== 'submitted' ? { ...s, state: 'exempt' as EState } : s));
    return { dir: k, level: lv(k), steps, done: steps.every((s) => eDone(s.state)) };
  });
  const e2: EStageView = { ...def('e2'), status: !placed ? 'locked' : e2Dirs.length > 0 && e2Dirs.every((x) => x.done) ? 'passed' : 'open', list: [], dirs: e2Dirs };

  /* 关 E3:这个方向到了「可协助」才能交;通过 →「可独立」。至少 1 个方向 */
  const e3Dirs: EDirView[] = dirs.map((k) => {
    const s = mk('e3', 'solo', 'solo', k, (h) => {
      const t = taskState(h);
      return t === 'passed' ? 'passed' : lv(k) >= E_INDEP && t !== 'submitted' ? 'exempt' : lv(k) < E_ASSIST && t !== 'submitted' ? 'locked' : t;
    });
    return { dir: k, level: lv(k), steps: [s], done: eDone(s.state) };
  });
  const e3: EStageView = { ...def('e3'), status: !placed ? 'locked' : e3Dirs.some((x) => x.done) ? 'passed' : 'open', list: [], dirs: e3Dirs };

  /* 转正:前提不满足 = 两项都是灰的 */
  const xk = eStepKey('ex', 'exam');
  const exam = mk('ex', 'exam', 'exam', '', (h) => { const q = quizState(ENG_BANK_EXAM, h, false); return eDone(q) ? q : !placed || !pre.met ? 'locked' : q; }, quizExtra(ENG_BANK_EXAM, hist(xk), cfg.pass.exam));
  const xtalk = mk('ex', 'talk', 'xtalk', '', (h) => (last(h)?.status === 'passed' ? 'passed' : !placed || !pre.met ? 'locked' : last(h)?.status === 'failed' ? 'failed' : 'todo'));
  const ex: EStageView = { ...def('ex'), status: d.status === 'confirmed' ? 'passed' : placed && pre.met ? 'open' : 'locked', list: [exam, xtalk], dirs: [] };

  const stages = [e0, e1, e2, e3, ex];
  return {
    user: d.user, mentor: d.mentor, noviceStart: d.noviceStart, status: d.status, live: d.status === 'novice',
    place: d.place, dirs, more: placed ? act.filter((x) => !dirs.includes(x.key)).map((x) => x.key) : [],
    levels: Object.fromEntries(act.map((x) => [x.key, lv(x.key)])), pre, stages,
    now: (stages.find((s) => s.status !== 'passed') || ex).id,
  };
}
export function eStep(v: EngView, key: string): { stage: EStageView; step: EStepView } | null {
  for (const stage of v.stages) {
    for (const step of [...stage.list, ...stage.dirs.flatMap((x) => x.steps)]) if (step.key === key) return { stage, step };
  }
  return null;
}
/* 这个方向在这个人这里有没有记录(没有记录的才能「移除」) */
export const eDirUsed = (v: EngView, dir: string) => v.stages.some((s) => s.dirs.some((x) => x.dir === dir && x.steps.some((st) => st.history.length > 0)));

/* ── 个人计划(REQ-092)里引用的「关」:关 E1、每个方向的关 E2、关 E3(转正用计划里原来的「出关考核」那一格) ── */
export interface ESrcStage { key: string; track: 'eng'; sid: string; zh: string; en: string; status: 'locked' | 'open' | 'passed' }
export function engSrcStages(v: EngView, dirs: EngDir[]): ESrcStage[] {
  if (!v.place) return [];
  const st = (id: EStageId) => v.stages.find((s) => s.id === id)!;
  const e1 = st('e1'), e2 = st('e2'), e3 = st('e3');
  return [
    { key: 'eng.e1', track: 'eng', sid: 'e1', zh: eStageName(e1, 'zh'), en: eStageName(e1, 'en'), status: e1.status },
    ...e2.dirs.map((x): ESrcStage => ({ key: `eng.e2.${x.dir}`, track: 'eng', sid: 'e2', zh: `关 E2 · ${dirLabel(dirs, x.dir, 'zh')}`, en: `Stage E2 · ${dirLabel(dirs, x.dir, 'en')}`, status: x.done ? 'passed' : 'open' })),
    { key: 'eng.e3', track: 'eng', sid: 'e3', zh: eStageName(e3, 'zh'), en: eStageName(e3, 'en'), status: e3.status },
  ];
}
export const E_EXIT_NAME: Msg = { zh: '转正', en: 'Confirmation' };

/* ── 「待我评估」里工程师的事 ──
   place  等定级结果(ready = 前三步都好了,可以填了)
   av / task / solo  学员交了、等签核
   xtalk  转正的 PD 面谈(只给 PD / BD;前提满足了才出现,ready = 笔试也过了) */
export interface EQueueItem { user: string; kind: 'place' | 'av' | 'task' | 'solo' | 'xtalk'; stage: EStageId; key: string; dir: string; id: number; zh: string; en: string; at: number; ready: boolean; note: string; project: string; path: string }
export function engQueue(v: EngView, admin: boolean): EQueueItem[] {
  if (!v.live) return [];
  const out: EQueueItem[] = [];
  for (const s of v.stages) {
    for (const st of [...s.list, ...s.dirs.flatMap((x) => x.steps)]) {
      const base = { user: v.user, stage: s.id, key: st.key, dir: st.dir, zh: st.zh, en: st.en };
      const l = st.history[st.history.length - 1];
      if (st.kind === 'place' && st.state !== 'passed') out.push({ ...base, kind: 'place', id: 0, at: v.noviceStart || 0, ready: st.state === 'todo', note: '', project: '', path: '' });
      else if ((st.kind === 'av' || st.kind === 'task' || st.kind === 'solo') && st.state === 'submitted' && l) out.push({ ...base, kind: st.kind, id: l.id, at: l.at, ready: true, note: l.note, project: l.project, path: l.path });
      else if (st.kind === 'xtalk' && st.state === 'todo' && admin) out.push({ ...base, kind: 'xtalk', id: 0, at: v.noviceStart || 0, ready: eDone(s.list[0].state), note: '', project: '', path: '' });
    }
  }
  return out;
}

/* 接口下发的工程师这一块(b.eng):看得到的人才有 —— 本人在工程师路径上、带着工程师的带教人、PD / BD;别的人是 null */
export interface EngBundle {
  cfg: EngPathCfg; dirs: EngDir[];
  mine: EngView | null;                           // 我自己的路径
  queue: EQueueItem[];                            // 「待我评估」里工程师的事
  banks: (EngBank & { n: number })[];             // 工程师题库各几题(只给 PD / BD)
  starts: { key: string; name: string }[];        // 定级时能选的起步级别
}

/* 步骤状态的名字 */
export const eStateName = (s: EState, lang: 'zh' | 'en') => {
  const m: Record<EState, [string, string]> = {
    locked: ['还没到', 'Not yet'], todo: ['还没做', 'To do'], submitted: ['等签核', 'Waiting for sign-off'], returned: ['被退回', 'Returned'],
    passed: ['通过', 'Passed'], failed: ['没通过', 'Not passed'], waived: ['算通过', 'Counted as passed'], exempt: ['已达到,不用做', 'Already reached — not needed'],
    nobank: ['题库还没有题', 'The question bank is empty'], nodocs: ['还没有挂文档', 'No documents linked yet'], scored: ['已记分', 'Scored'],
  };
  return m[s][lang === 'zh' ? 0 : 1];
};

/* ── 「PM 路径上的历史记录」(成长档案里默认收起、只读):换到工程师线以前在 PM 路径上留下的东西,一条不删,原样列出来 ── */
export interface PmHistStep { zh: string; en: string; state: string; n: number; last: { status: string; score: number | null; at: number; by: string; comment: string; note: string } | null }
export interface PmHistStage { key: string; no: string; biz: string; zh: string; en: string; status: string; at: number | null; steps: PmHistStep[] }
export interface PmHist {
  stages: PmHistStage[];
  place: { at: number; by: string; bizs: string[]; comment: string } | null;
  mods: { id: string; zh: string; en: string; state: string }[];
  exit: { exam: string; caseItem: string; retro: string } | null;
  n: { marks: number; assess: number; passes: number; tracks: number };
}
export const pmStepState = (s: string, lang: 'zh' | 'en') => {
  const m: Record<string, [string, string]> = {
    todo: ['没做', 'Not done'], done: ['做了', 'Done'], empty: ['没有内容', 'Nothing to do'], submitted: ['交了,没签核', 'Submitted, not signed off'], returned: ['被退回', 'Returned'],
    booked: ['约了,没评', 'Booked, not assessed'], passed: ['通过', 'Passed'], failed: ['没通过', 'Not passed'], noquiz: ['题库没有题', 'Empty question bank'],
    locked: ['没解锁', 'Locked'], open: ['进行中', 'In progress'], exempt: ['免修', 'Exempt'], running: ['考试中', 'In progress'], waiting: ['等带教人检查', 'Waiting for the mentor'],
  };
  return (m[s] || [s, s])[lang === 'zh' ? 0 : 1];
};
