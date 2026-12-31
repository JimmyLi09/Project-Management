/* ===== REQ-062 · 新人培训新加的存储 =====
   只加列、加表,REQ-036 的 training_paths / training_progress / training_attempts 一点不动。
   - users 加 3 列:pm_level(PM 级别)、mentor(带教人姓名)、novice_start(新人期开始时间,空 = 不在新人期)
   - tr_config   路径的关卡结构、评分表、及格线、6 个月课程、晋级条件(一个部分一行,JSON)
   - tr_quiz     测验题库(按步骤 key,一份一行;答案只在维护接口里出现)
   - tr_tracks   这个人开了哪几个业务路径(定级时选的 2 – 3 个 + 之后「开下一级路径」)
   - tr_placement 入职定级(自评 + 带教人定的业务和起步级别)
   - tr_marks    学员自己勾的步骤(自评问卷、读文档、板块阅读)
   - tr_assess   每一次评估 / 提交:实操签核、测验成绩、讲解 / 模拟演练的评分(每次一行,留全部记录)
   - tr_passes   过关记录(过了就不再受后来新增文档等影响)
   - skill_levels / skill_log  能力矩阵(人 × 业务)及每次变化的日志
   - tr_attend   6 个月课程点名;tr_promo 晋级条件里 PD / BD 手动勾的项
   - kb_reads    谁打开过知识库的哪篇文档(板块阅读要「都打开过才能勾」)
   函数都带 d,单元测试用内存库直接调。 */
import type Database from 'better-sqlite3';
import {
  DAY, DEFAULT_COURSES_NOTE, LEVELS, RUBRIC_KEYS, STAGE_TARGET, TRAIN_BIZ_KEYS, defaultBizStages, defaultConfig, isTrainBiz,
  personView, pmLevelFromPosition, readyToPass, rotStage, setBizNames,
  type Assess, type Course, type KbIndex, type Lv, type PersonView, type Placement, type Promo, type PromoEng, type QuizInfo, type StageId, type StepKind,
  type TStage, type TStep, type TrainConfig, type TrainData,
  pickedStages,
} from '@/lib/train';
import { BANK_SETS, bankKeyOf, exitView, type ExamAttempt, type ExitData, type PanelScore, type ProbStatus, type Probation } from '@/lib/train068';
import { DEFAULT_ASSESSORS, DEFAULT_EXIT, DEFAULT_MODULES, type Assessors, type Bi, type ExitCfg, type RubricX, type TModule } from '@/lib/train068cfg';
import type { QuizQuestion } from '@/lib/training';
import { ENGINEER, defaultPositions, isEngLevel, normPositions, posName, posNext, type Position } from '@/lib/pos085';
import { loadMods, readMods } from './mods091';
import { activePlan, autoEndPlan, planSrc } from './plan092';
import { onEngLine, shape107 } from './path107';
import { engE0, picksOf } from './picks108';
import { stageDues } from '@/lib/plan092';
import { BIZX_CFG_KEY, customStages, isBizxKey, type XBizRow } from '@/lib/biz086';

type Db = Database.Database;
const j = <T,>(s: string | null | undefined, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };

export const GATE_KEY = 'assignGate062';
export const PREFILL_KEY = 'req062.pmLevelPrefill';
export const SEED_KEY = 'req062.seeded';

export function ensure062(d: Db) {
  const cols = (d.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('pm_level')) d.exec("ALTER TABLE users ADD COLUMN pm_level TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('mentor')) d.exec("ALTER TABLE users ADD COLUMN mentor TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('novice_start')) d.exec('ALTER TABLE users ADD COLUMN novice_start INTEGER');
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_config (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS tr_quiz (key TEXT PRIMARY KEY, questions TEXT NOT NULL DEFAULT '[]', pass_score INTEGER, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS tr_tracks (user TEXT NOT NULL, biz TEXT NOT NULL, opened_at INTEGER NOT NULL, opened_by TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', PRIMARY KEY (user, biz));
    CREATE TABLE IF NOT EXISTS tr_placement (user TEXT PRIMARY KEY, self TEXT NOT NULL DEFAULT '{}', bizs TEXT NOT NULL DEFAULT '[]', levels TEXT NOT NULL DEFAULT '{}', comment TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS tr_marks (user TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL DEFAULT 'null', at INTEGER NOT NULL, PRIMARY KEY (user, key));
    CREATE TABLE IF NOT EXISTS tr_assess (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, key TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL,
      scores TEXT, score INTEGER, comment TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '',
      at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', done_at INTEGER, done_by TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS tr_assess_user ON tr_assess(user, key);
    CREATE TABLE IF NOT EXISTS tr_passes (user TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, via TEXT NOT NULL DEFAULT 'pass', PRIMARY KEY (user, key));
    CREATE TABLE IF NOT EXISTS skill_levels (user TEXT NOT NULL, biz TEXT NOT NULL, level INTEGER NOT NULL, source TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT '', PRIMARY KEY (user, biz));
    CREATE TABLE IF NOT EXISTS skill_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, biz TEXT NOT NULL, from_level INTEGER NOT NULL, to_level INTEGER NOT NULL,
      source TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS tr_attend (course TEXT NOT NULL, lesson TEXT NOT NULL, user TEXT NOT NULL, status TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', PRIMARY KEY (course, lesson, user));
    CREATE TABLE IF NOT EXISTS tr_promo (user TEXT NOT NULL, item TEXT NOT NULL, done INTEGER NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', PRIMARY KEY (user, item));
    CREATE TABLE IF NOT EXISTS kb_reads (user TEXT NOT NULL, doc_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user, doc_id));
  `);
}

/* REQ-068 新加的表(只加表):
   - tr_exam           出关考核综合笔试的每一次:抽到的题(连答案一起存一份快照,判分不受后来改题影响)、开始 / 截止 / 交卷时间、成绩
   - tr_panel          综合案例演练每位评审各自的打分(都打完才出结果,结果记在 tr_assess 那一条上)
   - tr_probation      试用期状态:extended 延长到哪天 / confirmed 已转正 / ended 试用结束;没有这一行 = 正常在新人期
   - tr_probation_log  每次变化的记录
   必修模块、案例、复盘、笔试的结果都记在 REQ-062 的 tr_assess 里(key = mod.<id> / exit.case / exit.retro / exit.exam)。 */
export function ensure068(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_exam (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, qs TEXT NOT NULL, started_at INTEGER NOT NULL, due_at INTEGER NOT NULL,
      done_at INTEGER, right_n INTEGER, total INTEGER NOT NULL, score INTEGER, passed INTEGER, late INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS tr_exam_user ON tr_exam(user);
    CREATE TABLE IF NOT EXISTS tr_panel (assess_id INTEGER NOT NULL, reviewer TEXT NOT NULL, scores TEXT NOT NULL, comment TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, PRIMARY KEY (assess_id, reviewer));
    CREATE TABLE IF NOT EXISTS tr_probation (user TEXT PRIMARY KEY, status TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', until INTEGER, note TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS tr_probation_log (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, action TEXT NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '', until INTEGER, note TEXT NOT NULL DEFAULT '');
  `);
}

/* ── 配置:一部分一行。首次启动写预置,已有的不重复建 ──
   REQ-068 多 4 个部分(rot 关 2 全业务轮岗、modules 必修模块、exit 出关考核、assessors 带教人 / 评审人名单):
   默认值在代码里,升级不写库,PD / BD 保存了才有这一行。
   rot:原来 biz 里的关 2 定义留着不动(旧代码还认),新代码的关 2 只读 rot(没有这一行 = 默认的轮岗定义)。 */
const SEED_PARTS = ['main', 'biz', 'rubrics', 'pass', 'courses', 'coursesNote', 'promo'] as const;
const CONFIG_PARTS = [...SEED_PARTS, 'rot', 'modules', 'exit', 'assessors'] as const;
export type ConfigPart = typeof CONFIG_PARTS[number];
export const isConfigPart = (x: unknown): x is ConfigPart => (CONFIG_PARTS as readonly string[]).includes(x as string);

export function seed062(d: Db, now: number, by = '系统 System'): string[] {
  const def = defaultConfig();
  const added: string[] = [];
  const ins = d.prepare('INSERT OR IGNORE INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)');
  for (const k of SEED_PARTS) if (ins.run(k, JSON.stringify(def[k]), now, by).changes) added.push(k);
  return added;
}

/* ── REQ-086:7 个以外加的业务。tr_config 里 key = 'bizx' 的一行(旧代码不认这个 key,读配置时会跳过):
   [{ key, zh, en, off, stages, at, by }] —— 名字、停用、它自己的路径都在这一行里,7 个业务的 biz / rot 两行不碰 ── */
const normXRow = (x: Partial<XBizRow>): XBizRow | null => (x && isBizxKey(x.key) && typeof x.zh === 'string' && x.zh
  ? { key: x.key, zh: x.zh, en: String(x.en || '') || x.zh, ...(x.off ? { off: true } : {}), stages: Array.isArray(x.stages) && x.stages.length ? x.stages : customStages(x.zh, String(x.en || '')), at: Number(x.at) || 0, by: String(x.by || '') }
  : null);
const parseBizx = (v: string | undefined): XBizRow[] => j<Partial<XBizRow>[]>(v, []).map(normXRow).filter((x): x is XBizRow => !!x);
export function readBizx(d: Db): XBizRow[] {
  return parseBizx((d.prepare('SELECT value FROM tr_config WHERE key = ?').get(BIZX_CFG_KEY) as { value: string } | undefined)?.value);
}
export function writeBizx(d: Db, list: XBizRow[], by: string, now: number) {
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(BIZX_CFG_KEY, JSON.stringify(list.map((x) => ({ key: x.key, zh: x.zh, en: x.en, ...(x.off ? { off: true } : {}), stages: x.stages, at: x.at, by: x.by }))), now, by);
  setBizNames(list);
}

export function getConfig(d: Db): TrainConfig {
  const def = defaultConfig();
  const rows = d.prepare('SELECT key, value FROM tr_config').all() as { key: string; value: string }[];
  const cfg = { ...def } as TrainConfig;
  let rot: Record<string, TStage> = {};
  let bizx: XBizRow[] = [];
  for (const r of rows) {
    if (r.key === 'rot') rot = j(r.value, {});
    else if (r.key === BIZX_CFG_KEY) bizx = parseBizx(r.value);
    else if (isConfigPart(r.key)) (cfg as unknown as Record<string, unknown>)[r.key] = j(r.value, (def as unknown as Record<string, unknown>)[r.key]);
  }
  for (const b of TRAIN_BIZ_KEYS) {
    const st = cfg.biz[b] || defaultBizStages(b);
    cfg.biz[b] = [rot[b] || rotStage(b), ...st.filter((x) => x.id !== 's2')];
  }
  /* REQ-086:新加的业务排在 7 个后面;它们的路径放进 cfg.biz(页面、题库表、Excel 模板都按 cfg.biz 走) */
  cfg.bizx = bizx.map((x) => ({ key: x.key, zh: x.zh, en: x.en, ...(x.off ? { off: true } : {}) }));
  if (bizx.length) cfg.biz = { ...cfg.biz, ...Object.fromEntries(bizx.map((x) => [x.key, x.stages])) };
  setBizNames(cfg.bizx);
  if (!Array.isArray(cfg.modules) || !cfg.modules.length) cfg.modules = def.modules;
  cfg.mods = readMods(d);   // REQ-091:管理模块库(没有这一行 = 出厂的 M0 – M8)
  cfg.exit = { ...def.exit, ...cfg.exit, exam: { ...def.exit.exam, ...(cfg.exit?.exam || {}) }, case: { ...def.exit.case, ...(cfg.exit?.case || {}) }, retro: { ...def.exit.retro, ...(cfg.exit?.retro || {}) } };
  cfg.assessors = { ...def.assessors, ...(cfg.assessors || {}) };
  return cfg;
}

/* 保存前的清洗:只留认识的字段、截长度;步骤 id 不能重复 */
const str = (x: unknown, n = 300) => String(x ?? '').trim().slice(0, n);
const STEP_KIND_SET = new Set<StepKind>(['self', 'doc', 'docset', 'task', 'quiz', 'present', 'sim', 'placement']);
function cleanStep(x: unknown, gate: boolean): TStep {
  const s = (x || {}) as Partial<TStep>;
  const kind = STEP_KIND_SET.has(s.kind as StepKind) ? (s.kind as StepKind) : gate ? 'present' : 'doc';
  const out: TStep = { id: str(s.id, 30) || Math.random().toString(36).slice(2, 8), kind, zh: str(s.zh), en: str(s.en) };
  if (kind === 'doc') {
    if (s.map) out.map = true;
    else if (Array.isArray(s.docIds)) out.docIds = [...new Set(s.docIds.map((x) => str(x, 40)).filter(Boolean))].slice(0, 20);   // REQ-086:几篇文档
    else out.docId = str(s.docId, 40);
  }
  if (kind === 'docset') { out.biz = str(s.biz, 20) || 'cur'; out.sec = str(s.sec, 2); }
  if (kind === 'present' || kind === 'sim') out.rubric = (RUBRIC_KEYS as string[]).includes(String(s.rubric)) ? s.rubric : kind === 'present' ? 'present' : 'simBrief';
  if (kind === 'task' && (s.project === 'shadow' || s.project === 'assist' || s.project === 'owner')) out.project = s.project;
  if (kind === 'task' && s.late) out.late = true;
  if (kind === 'quiz' && s.passScore != null && Number.isFinite(Number(s.passScore))) out.passScore = Math.max(0, Math.min(100, Math.round(Number(s.passScore))));
  return out;
}
function cleanStages(x: unknown, ids: StageId[]): TStage[] {
  const arr = Array.isArray(x) ? x : [];
  return ids.map((id) => {
    const s = (arr.find((y) => (y as TStage)?.id === id) || {}) as Partial<TStage>;
    const steps = (Array.isArray(s.steps) ? s.steps : []).slice(0, 30).map((y) => cleanStep(y, false));
    const gate = (Array.isArray(s.gate) ? s.gate : []).slice(0, 10).map((y) => cleanStep(y, true));
    const seen = new Set<string>();
    for (const st of [...steps, ...gate]) { if (seen.has(st.id)) throw new Error(`步骤 id「${st.id}」重复 / Duplicate step id “${st.id}”`); seen.add(st.id); }
    const due = Number(s.dueDay);
    return { id, zh: str(s.zh, 60) || id, en: str(s.en, 60), dueDay: Number.isFinite(due) ? Math.max(1, Math.min(400, Math.round(due))) : 30,
      upZh: str(s.upZh, 120), upEn: str(s.upEn, 120), steps, gate };
  });
}
const bi = (x: unknown, n: number): Bi => ({ zh: str((x as Bi)?.zh, n), en: str((x as Bi)?.en, n) });
function cleanRubricX(x: unknown, min: number): RubricX {
  const items = (Array.isArray((x as RubricX)?.items) ? (x as RubricX).items : []).slice(0, 8).map((it) => {
    const an = Array.isArray(it?.a) ? it.a : [];
    return { ...bi(it, 300), a: [bi(an[0], 200), bi(an[1], 200), bi(an[2], 200)] as [Bi, Bi, Bi] };
  }).filter((it) => it.zh || it.en);
  if (items.length < min) throw new Error(`评分表至少要 ${min} 项 / A scoring sheet needs at least ${min} item(s)`);
  return { items };
}
const int = (x: unknown, lo: number, hi: number, what: string) => {
  const n = Number(x);
  if (!Number.isInteger(n) || n < lo || n > hi) throw new Error(`${what}要填 ${lo} – ${hi} 的整数 / ${what}: a whole number from ${lo} to ${hi}`);
  return n;
};
const names = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).map((n) => str(n, 60)).filter(Boolean))].slice(0, 30);
/* positions:REQ-085 的职位清单(晋级条件的 from / to 要在清单里)。不传 = 出厂的 4 个
   bizx:REQ-086 新加的业务的 key(晋级条件的矩阵条件可以选到)。不传 = 只有 7 个 */
export function cleanPart(part: ConfigPart, v: unknown, positions: Position[] = defaultPositions(), bizx: string[] = []): unknown {
  switch (part) {
    case 'rot': {
      const o = (v || {}) as Record<string, unknown>;
      return Object.fromEntries(TRAIN_BIZ_KEYS.map((b) => [b, cleanStages([o[b] ?? rotStage(b)], ['s2'])[0]]));
    }
    case 'modules': {
      const arr = (Array.isArray(v) ? v : []).slice(0, 8).map((m0) => {
        const m = (m0 || {}) as Partial<TModule>;
        const id = str(m.id, 20).replace(/[^A-Za-z0-9_-]/g, '') || 'm' + Math.random().toString(36).slice(2, 7);
        return { id, ...bi(m, 80), descZh: str(m.descZh, 300), descEn: str(m.descEn, 300), briefZh: str(m.briefZh, 8000), briefEn: str(m.briefEn, 8000), rubric: cleanRubricX(m.rubric, 1), keyZh: str(m.keyZh, 8000), keyEn: str(m.keyEn, 8000) } as TModule;
      });
      if (!arr.length) throw new Error('至少要有 1 个实操任务 / At least one practical task is needed');
      if (new Set(arr.map((m) => m.id)).size !== arr.length) throw new Error('模块 id 重复 / Duplicate module id');
      if (arr.some((m) => !m.zh || !m.en)) throw new Error('模块名称中英文都要写 / Give every module a Chinese and an English name');
      return arr;
    }
    case 'exit': {
      const o = (v || {}) as Partial<ExitCfg>;
      const ex = (o.exam || {}) as Partial<ExitCfg['exam']>, c = (o.case || {}) as Partial<ExitCfg['case']>, r = (o.retro || {}) as Partial<ExitCfg['retro']>;
      const exam = { nG: int(ex.nG, 0, 50, '通用题数 / General questions'), nBiz: int(ex.nBiz, 0, 20, '每个业务题数 / Questions per service'),
        minutes: int(ex.minutes, 5, 240, '限时(分钟)/ Time limit (min)'), pass: int(ex.pass, 0, 100, '及格分 / Pass mark') };
      if (exam.nG + exam.nBiz < 1) throw new Error('综合笔试至少要抽 1 题 / The written exam needs at least one question');
      const avg = Number(r.avg);
      if (!(avg >= 1 && avg <= 5)) throw new Error('实战复盘的及格平均分填 1 – 5 / The retrospective pass average must be 1 – 5');
      return {
        weeks: int(o.weeks, 1, 52, '新人期周数 / Induction weeks'), exam,
        case: { ...bi(c, 80), zh: str(c.zh, 80) || DEFAULT_EXIT.case.zh, en: str(c.en, 80) || DEFAULT_EXIT.case.en, briefZh: str(c.briefZh, 8000), briefEn: str(c.briefEn, 8000),
          rubric: cleanRubricX(c.rubric, 1), keyZh: str(c.keyZh, 8000), keyEn: str(c.keyEn, 8000), reviewers: int(c.reviewers, 1, 5, '评审人数 / Number of assessors') },
        retro: { zh: str(r.zh, 80) || DEFAULT_EXIT.retro.zh, en: str(r.en, 80) || DEFAULT_EXIT.retro.en, briefZh: str(r.briefZh, 8000), briefEn: str(r.briefEn, 8000),
          rubric: cleanRubricX(r.rubric, 1), avg: Math.round(avg * 10) / 10 },
      } as ExitCfg;
    }
    case 'assessors': {
      const o = (v || {}) as Partial<Assessors>;
      return { mentors: names(o.mentors), case: names(o.case), retro: names(o.retro) } as Assessors;
    }
    case 'main': return cleanStages(v, ['s0', 's1']);
    case 'biz': {
      const o = (v || {}) as Record<string, unknown>;
      return Object.fromEntries(TRAIN_BIZ_KEYS.map((b) => [b, cleanStages(o[b] ?? defaultBizStages(b), ['s2', 's3', 's4'])]));
    }
    case 'rubrics': {
      const o = (v || {}) as Record<string, { zh?: unknown; en?: unknown; items?: unknown }>;
      return Object.fromEntries(RUBRIC_KEYS.map((k) => {
        const r = o[k] || {};
        const items = (Array.isArray(r.items) ? r.items : []).slice(0, 4).map((it) => ({ zh: str((it as { zh?: unknown })?.zh), en: str((it as { en?: unknown })?.en) }));
        if (items.length !== 4) throw new Error('每张评分表要 4 项 / Each rubric needs 4 items');
        return [k, { zh: str(r.zh, 60), en: str(r.en, 60), items }];
      }));
    }
    case 'pass': {
      const o = (v || {}) as { avg?: unknown; min?: unknown; quiz?: unknown };
      const avg = Number(o.avg), min = Number(o.min), quiz = Number(o.quiz);
      if (!(avg >= 1 && avg <= 5) || !(min >= 1 && min <= 5) || !(quiz >= 0 && quiz <= 100)) throw new Error('及格线不对 / Invalid pass marks');
      return { avg: Math.round(avg * 10) / 10, min: Math.round(min), quiz: Math.round(quiz) };
    }
    case 'courses': {
      const arr = Array.isArray(v) ? v : [];
      return arr.slice(0, 30).map((c0) => {
        const c = (c0 || {}) as Partial<Course>;
        const exam = c.exam === 'rubric' || c.exam === 'auto' || c.exam === 'none' ? c.exam : 'pass';
        return {
          id: str(c.id, 20) || Math.random().toString(36).slice(2, 8), code: str(c.code, 10), zh: str(c.zh, 80), en: str(c.en, 80), exam,
          ...(exam === 'auto' ? { autoBiz: isTrainBiz(c.autoBiz) ? c.autoBiz : 'model' } : {}),
          lessons: (Array.isArray(c.lessons) ? c.lessons : []).slice(0, 30).map((l, i) => ({ id: str((l as { id?: unknown })?.id, 20) || `L${i + 1}`, zh: str((l as { zh?: unknown })?.zh, 80), en: str((l as { en?: unknown })?.en, 80) })),
          participants: [...new Set((Array.isArray(c.participants) ? c.participants : []).map((n) => str(n, 60)).filter(Boolean))].slice(0, 100),
        } as Course;
      });
    }
    case 'coursesNote': { const o = (v || {}) as { zh?: unknown; en?: unknown }; return { zh: str(o.zh, 300) || DEFAULT_COURSES_NOTE.zh, en: str(o.en, 300) }; }
    case 'promo': {
      const arr = Array.isArray(v) ? v : [];
      /* REQ-085:每个有「下一级」的职位一条(原来固定 3 条);from / to 是职位的 key,同一个职位只能有一条 */
      const ok = new Set(positions.map((l) => l.key));
      const froms = new Set<string>();
      return arr.slice(0, 40).map((p0) => {
        const p = (p0 || {}) as Partial<Promo>;
        const from = String(p.from);
        if (!ok.has(from) || p.to === from) throw new Error('晋级条件的职位不对 / Invalid positions in promotion rules');
        if (froms.has(from)) throw new Error(`「${posName(positions, from)}」有两条晋级条件,只能留一条 / “${posName(positions, from)}” has two sets of promotion rules — keep one`);
        froms.add(from);
        /* to 以职位清单里的「下一级」为准。这个职位现在没有下一级(条目留着不用):to 留原来的;原来指的职位已经删了就清空 */
        const to = posNext(positions, from) || (ok.has(String(p.to)) ? String(p.to) : '');
        /* REQ-105:工程师线的职位 —— 没有 KPI 分数、不看 PM 的能力矩阵;条件是技术方向、带过几名工程师、手动确认项、技术测验 */
        if (isEngLevel(positions, from)) {
          const e = (p.eng || {}) as Partial<PromoEng>;
          return {
            id: str(p.id, 30) || `${from}-${to}`, from, to, matrix: [], mentees: 0, kpi: null,
            /* 手动确认项的 id 不能和「技术方向」「技术测验」那两种手动确认的记号(d0、d1…、exam)撞上 */
            manual: (Array.isArray(p.manual) ? p.manual : []).slice(0, 10).map((m, i) => { const id = str(m?.id, 20) || `m${i}`; return { id: /^(d\d+|exam)$/.test(id) ? `m_${id}`.slice(0, 20) : id, zh: str(m?.zh, 120), en: str(m?.en, 120) }; }).filter((m) => m.zh || m.en),
            eng: {
              dirs: (Array.isArray(e.dirs) ? e.dirs : []).slice(0, 4).map((r) => ({ level: Math.max(1, Math.min(4, Math.round(Number(r?.level) || 3))) as Lv, need: Math.max(1, Math.min(20, Math.round(Number(r?.need) || 1))) })),
              mentees: Math.max(0, Math.min(10, Math.round(Number(e.mentees) || 0))),
              exam: !!e.exam,
            },
          } as Promo;
        }
        return {
          id: str(p.id, 30) || `${from}-${to}`, from, to,
          matrix: (Array.isArray(p.matrix) ? p.matrix : []).slice(0, 10).map((r) => {
            const bizs = (Array.isArray(r?.bizs) ? r.bizs : []).filter((k: unknown) => isTrainBiz(k) || bizx.includes(k as string));
            const level = Math.max(1, Math.min(4, Math.round(Number(r?.level) || 3)));
            return { bizs, level, need: Math.max(1, Math.min(bizs.length || 1, Math.round(Number(r?.need) || 1))) };
          }).filter((r) => r.bizs.length),
          mentees: Math.max(0, Math.min(10, Math.round(Number(p.mentees) || 0))),
          kpi: p.kpi && Number.isFinite(Number(p.kpi.min)) ? { min: Math.max(0, Math.min(1000, Number(p.kpi.min))), quarters: Math.max(1, Math.min(8, Math.round(Number(p.kpi.quarters) || 2))) } : null,
          manual: (Array.isArray(p.manual) ? p.manual : []).slice(0, 10).map((m, i) => ({ id: str(m?.id, 20) || `m${i}`, zh: str(m?.zh, 120), en: str(m?.en, 120) })).filter((m) => m.zh || m.en),
        } as Promo;
      });
    }
  }
}
export function setConfigPart(d: Db, part: ConfigPart, value: unknown, by: string, now: number) {
  const xs = readBizx(d);
  const clean = cleanPart(part, value, getPositions(d), xs.map((x) => x.key));
  const put = d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by');
  if (part === 'biz') {
    /* REQ-068:页面交上来的 7 条业务路径里,关 2 存到 rot;biz 这一行里原来的关 2 定义原样留着(旧代码还认它) */
    const next = clean as Record<string, TStage[]>;
    const old = j<Record<string, TStage[]>>((d.prepare("SELECT value FROM tr_config WHERE key = 'biz'").get() as { value: string } | undefined)?.value, {});
    /* REQ-086:新加的业务的路径(交上来里有的才换),存回 bizx 那一行 */
    const o = (value || {}) as Record<string, unknown>;
    const nextX = xs.map((x) => (o[x.key] !== undefined ? { ...x, stages: cleanStages(o[x.key], ['s2', 's3', 's4']) } : x));
    d.transaction(() => {
      put.run('rot', JSON.stringify(Object.fromEntries(TRAIN_BIZ_KEYS.map((b) => [b, next[b].find((x) => x.id === 's2')]))), now, by);
      put.run('biz', JSON.stringify(Object.fromEntries(TRAIN_BIZ_KEYS.map((b) => [b, [(old[b] || []).find((x) => x.id === 's2') || next[b].find((x) => x.id === 's2'), ...next[b].filter((x) => x.id !== 's2')]]))), now, by);
      if (xs.length && JSON.stringify(nextX) !== JSON.stringify(xs)) writeBizx(d, nextX, by, now);
    })();
    return { ...next, ...Object.fromEntries(nextX.map((x) => [x.key, x.stages])) };
  }
  put.run(part, JSON.stringify(clean), now, by);
  return clean;
}

/* ── PM 级别:上线时按「职位」文字预填一次(只给 PM 角色,只填空的) ── */
export function prefillPmLevels(d: Db, now: number): { name: string; position: string; level: string }[] | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(PREFILL_KEY)) return null;
  const rows = d.prepare("SELECT name, position, pm_level FROM users WHERE role = 'pm'").all() as { name: string; position: string; pm_level: string }[];
  const out: { name: string; position: string; level: string }[] = [];
  d.transaction(() => {
    for (const r of rows) {
      if (r.pm_level) continue;
      const lv = pmLevelFromPosition(r.position);
      out.push({ name: r.name, position: r.position, level: lv });
      if (lv) d.prepare('UPDATE users SET pm_level = ? WHERE name = ? AND pm_level = \'\'').run(lv, r.name);
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(PREFILL_KEY, JSON.stringify({ at: now, filled: out.filter((x) => x.level).length, blank: out.filter((x) => !x.level).length }));
  })();
  return out;
}

/* ── 人 ── */
export interface TUser { name: string; role: string; position: string; pmLevel: string; mentor: string; noviceStart: number | null; disabled: boolean; deleted: boolean }
export function trainUsers(d: Db): TUser[] {
  return (d.prepare('SELECT name, role, position, pm_level, mentor, novice_start, disabled, deleted_at FROM users ORDER BY id').all() as
    { name: string; role: string; position: string; pm_level: string; mentor: string; novice_start: number | null; disabled: number; deleted_at: number }[])
    .map((r) => ({ name: r.name, role: r.role, position: r.position || '', pmLevel: r.pm_level || '', mentor: r.mentor || '', noviceStart: r.novice_start ?? null, disabled: !!r.disabled, deleted: !!r.deleted_at }));
}
export const trainUser = (d: Db, name: string) => trainUsers(d).find((u) => u.name === name);
export const setPmLevel = (d: Db, name: string, lv: string) => d.prepare('UPDATE users SET pm_level = ? WHERE name = ?').run(lv, name);
export const setMentor = (d: Db, name: string, mentor: string) => d.prepare('UPDATE users SET mentor = ? WHERE name = ?').run(mentor, name);
export const setNoviceStart = (d: Db, name: string, at: number | null) => d.prepare('UPDATE users SET novice_start = ? WHERE name = ?').run(at, name);

/* ── 一个人的全部培训数据 ── */
export const rowToAssess = (r: Record<string, unknown>): Assess => ({
  id: r.id as number, user: r.user as string, key: r.key as string, kind: r.kind as string, status: r.status as Assess['status'],
  scores: j(r.scores as string, null), score: (r.score as number | null) ?? null, comment: (r.comment as string) || '', note: (r.note as string) || '',
  project: (r.project as string) || '', at: r.at as number, by: (r.by as string) || '', doneAt: (r.done_at as number | null) ?? null, doneBy: (r.done_by as string) || '',
});
export function loadData(d: Db, name: string): TrainData {
  const u = trainUser(d, name);
  const pl = d.prepare('SELECT * FROM tr_placement WHERE user = ?').get(name) as { self: string; bizs: string; levels: string; comment: string; at: number; by: string } | undefined;
  return {
    user: name, role: u?.role || '', mentor: u?.mentor || '', noviceStart: u?.noviceStart ?? null,
    tracks: (d.prepare('SELECT biz, opened_at, opened_by, source FROM tr_tracks WHERE user = ? ORDER BY opened_at, biz').all(name) as { biz: string; opened_at: number; opened_by: string; source: string }[])
      .map((t) => ({ biz: t.biz, openedAt: t.opened_at, openedBy: t.opened_by, source: t.source })),
    placement: pl ? { self: j(pl.self, {}), bizs: j(pl.bizs, []), levels: j(pl.levels, {}), comment: pl.comment, at: pl.at, by: pl.by } : null,
    levels: Object.fromEntries((d.prepare('SELECT biz, level, source, updated_at FROM skill_levels WHERE user = ?').all(name) as { biz: string; level: number; source: string; updated_at: number }[])
      .map((r) => [r.biz, { level: r.level, source: r.source, at: r.updated_at }])),
    marks: Object.fromEntries((d.prepare('SELECT key, data, at FROM tr_marks WHERE user = ?').all(name) as { key: string; data: string; at: number }[]).map((r) => [r.key, { data: j(r.data, null), at: r.at }])),
    assess: (d.prepare('SELECT * FROM tr_assess WHERE user = ? ORDER BY at, id').all(name) as Record<string, unknown>[]).map(rowToAssess),
    passes: Object.fromEntries((d.prepare('SELECT key, at, via FROM tr_passes WHERE user = ?').all(name) as { key: string; at: number; via: string }[]).map((r) => [r.key, { at: r.at, via: r.via }])),
    reads: Object.fromEntries((d.prepare('SELECT doc_id, at FROM kb_reads WHERE user = ?').all(name) as { doc_id: string; at: number }[]).map((r) => [r.doc_id, r.at])),
  };
}
export const levelsOf = (d: Db, name: string): Record<string, number> =>
  Object.fromEntries((d.prepare('SELECT biz, level FROM skill_levels WHERE user = ?').all(name) as { biz: string; level: number }[]).map((r) => [r.biz, r.level]));
export const allLevels = (d: Db) => d.prepare('SELECT user, biz, level, source, updated_at, updated_by FROM skill_levels').all() as { user: string; biz: string; level: number; source: string; updated_at: number; updated_by: string }[];
export const skillLog = (d: Db, user?: string) => (user
  ? d.prepare('SELECT * FROM skill_log WHERE user = ? ORDER BY at DESC, id DESC').all(user)
  : d.prepare('SELECT * FROM skill_log ORDER BY at DESC, id DESC LIMIT 2000').all()) as { id: number; user: string; biz: string; from_level: number; to_level: number; source: string; reason: string; ref: string; at: number; by: string }[];

/* ── 写 ── */
export function setMark(d: Db, user: string, key: string, on: boolean, data: unknown, now: number) {
  if (on) d.prepare('INSERT INTO tr_marks (user, key, data, at) VALUES (?, ?, ?, ?) ON CONFLICT(user, key) DO UPDATE SET data = excluded.data, at = excluded.at').run(user, key, JSON.stringify(data ?? null), now);
  else d.prepare('DELETE FROM tr_marks WHERE user = ? AND key = ?').run(user, key);
}
export function addAssess(d: Db, a: { user: string; key: string; kind: string; status: string; scores?: unknown; score?: number | null; comment?: string; note?: string; project?: string; by: string; at: number; doneAt?: number | null; doneBy?: string }): number {
  return Number(d.prepare(`INSERT INTO tr_assess (user, key, kind, status, scores, score, comment, note, project, at, by, done_at, done_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(a.user, a.key, a.kind, a.status, a.scores == null ? null : JSON.stringify(a.scores), a.score ?? null, (a.comment || '').slice(0, 2000), (a.note || '').slice(0, 4000), a.project || '', a.at, a.by, a.doneAt ?? null, a.doneBy || '').lastInsertRowid);
}
export const getAssess = (d: Db, id: number) => { const r = d.prepare('SELECT * FROM tr_assess WHERE id = ?').get(id) as Record<string, unknown> | undefined; return r ? rowToAssess(r) : undefined; };
export function finishAssess(d: Db, id: number, o: { status: string; scores?: unknown; comment?: string; by: string; at: number }) {
  d.prepare('UPDATE tr_assess SET status = ?, scores = COALESCE(?, scores), comment = ?, done_at = ?, done_by = ? WHERE id = ?')
    .run(o.status, o.scores == null ? null : JSON.stringify(o.scores), (o.comment || '').slice(0, 2000), o.at, o.by, id);
}
export function addTrack(d: Db, user: string, biz: string, by: string, source: string, now: number) {
  d.prepare('INSERT OR IGNORE INTO tr_tracks (user, biz, opened_at, opened_by, source) VALUES (?, ?, ?, ?, ?)').run(user, biz, now, by, source);
}
export function savePlacement(d: Db, user: string, p: Omit<Placement, 'at' | 'by'>, by: string, now: number) {
  d.prepare(`INSERT INTO tr_placement (user, self, bizs, levels, comment, at, by) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user) DO UPDATE SET self = excluded.self, bizs = excluded.bizs, levels = excluded.levels, comment = excluded.comment, at = excluded.at, by = excluded.by`)
    .run(user, JSON.stringify(p.self), JSON.stringify(p.bizs), JSON.stringify(p.levels), p.comment.slice(0, 2000), now, by);
}
/* 改级别并记日志。raiseOnly = 自动升级 / 定级:不把已有的更高级别降下来 */
export function setLevel(d: Db, o: { user: string; biz: string; level: number; source: string; reason?: string; ref?: string; by: string; at: number; raiseOnly?: boolean }): boolean {
  const lv = Math.max(0, Math.min(LEVELS.length - 1, Math.round(o.level)));
  const cur = (d.prepare('SELECT level FROM skill_levels WHERE user = ? AND biz = ?').get(o.user, o.biz) as { level: number } | undefined)?.level ?? 0;
  if (lv === cur || (o.raiseOnly && lv < cur)) return false;
  d.prepare(`INSERT INTO skill_levels (user, biz, level, source, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user, biz) DO UPDATE SET level = excluded.level, source = excluded.source, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(o.user, o.biz, lv, o.source, o.at, o.by);
  d.prepare('INSERT INTO skill_log (user, biz, from_level, to_level, source, reason, ref, at, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(o.user, o.biz, cur, lv, o.source, (o.reason || '').slice(0, 500), o.ref || '', o.at, o.by);
  return true;
}
export const markRead = (d: Db, user: string, docId: string, now: number) =>
  d.prepare('INSERT INTO kb_reads (user, doc_id, at) VALUES (?, ?, ?) ON CONFLICT(user, doc_id) DO NOTHING').run(user, docId, now);
export const setAttend = (d: Db, course: string, lesson: string, user: string, status: string, by: string, now: number) =>
  d.prepare('INSERT INTO tr_attend (course, lesson, user, status, at, by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(course, lesson, user) DO UPDATE SET status = excluded.status, at = excluded.at, by = excluded.by').run(course, lesson, user, status, now, by);
export const listAttend = (d: Db) => d.prepare('SELECT course, lesson, user, status, at, by FROM tr_attend').all() as { course: string; lesson: string; user: string; status: string; at: number; by: string }[];
export const setPromoCheck = (d: Db, user: string, item: string, done: boolean, by: string, now: number) =>
  d.prepare('INSERT INTO tr_promo (user, item, done, at, by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user, item) DO UPDATE SET done = excluded.done, at = excluded.at, by = excluded.by').run(user, item, done ? 1 : 0, now, by);
export const promoChecks = (d: Db, user: string): Record<string, boolean> =>
  Object.fromEntries((d.prepare('SELECT item, done FROM tr_promo WHERE user = ?').all(user) as { item: string; done: number }[]).map((r) => [r.item, !!r.done]));

/* ── 测验题库 ── */
export function quizInfo(d: Db): QuizInfo {
  return Object.fromEntries((d.prepare('SELECT key, questions, pass_score FROM tr_quiz').all() as { key: string; questions: string; pass_score: number | null }[])
    .map((r) => [r.key, { n: j<unknown[]>(r.questions, []).length, passScore: r.pass_score }]));
}
export function getQuiz(d: Db, key: string): { questions: QuizQuestion[]; passScore: number | null; updatedAt: number | null; updatedBy: string } {
  const r = d.prepare('SELECT questions, pass_score, updated_at, updated_by FROM tr_quiz WHERE key = ?').get(key) as { questions: string; pass_score: number | null; updated_at: number; updated_by: string } | undefined;
  return { questions: j(r?.questions, []), passScore: r?.pass_score ?? null, updatedAt: r?.updated_at ?? null, updatedBy: r?.updated_by || '' };
}
export function saveQuiz(d: Db, key: string, questions: QuizQuestion[], passScore: number | null, by: string, now: number) {
  d.prepare(`INSERT INTO tr_quiz (key, questions, pass_score, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET questions = excluded.questions, pass_score = excluded.pass_score, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(key, JSON.stringify(questions), passScore, now, by);
}

/* ── REQ-085 · 职位清单 ──
   存在 tr_config 里 key = 'positions' 的一行(旧代码不认这个 key,读配置时会跳过)。
   升级时只做一件事:这一行还没有 → 写入「原来的 4 个 + Engineer」。不改任何人的职位级别。 */
export const POS_KEY = 'positions';
export function getPositions(d: Db): Position[] {
  const r = d.prepare('SELECT value FROM tr_config WHERE key = ?').get(POS_KEY) as { value: string } | undefined;
  return r ? normPositions(j(r.value, [])) : defaultPositions();
}
export function putPositions(d: Db, list: Position[], by: string, now: number) {
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(POS_KEY, JSON.stringify(list.map((p) => ({ key: p.key, name: p.name, mentor: p.mentor, next: p.next, line: p.line }))), now, by);   // REQ-105:多存一项 line
}
/* REQ-105:职位级别在工程师线上的人(名字)。这些人不进 PM 的 KPI、建议补训、管理行为打分名单;没选职位级别的人不算 */
export const engNames = (d: Db, users: { name: string; pmLevel: string }[] = trainUsers(d), positions: Position[] = getPositions(d)): Set<string> =>
  new Set(users.filter((u) => isEngLevel(positions, u.pmLevel)).map((u) => u.name));
export function ensure085(d: Db, now = Date.now()): boolean {
  if (d.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(POS_KEY)) return false;
  putPositions(d, [...defaultPositions(), { ...ENGINEER }], '系统 System', now);
  return true;
}
/* 这个人有没有培训记录(级别、业务路径、勾选、评估、过关、课程、每周带教…)。有记录的人不能「移出」 */
const RECORD_TABLES = ['skill_levels', 'skill_log', 'skill_acts', 'skill_act_log', 'skill_reqs', 'eng_levels', 'eng_log', 'eng_acts', 'eng_act_log', 'eng_reqs', 'ep_place', 'ep_dirs', 'ep_rec', 'tr_tracks', 'tr_marks', 'tr_assess', 'tr_passes', 'tr_exam',
  'tr_placement', 'tr_probation', 'tr_probation_log', 'tr_promo', 'tr_attend', 'coach_weeks', 'coach_tally', 'coach_draws', 'coach_members', 'coach_acks'];
export function hasTrainRecords(d: Db, name: string): boolean {
  const have = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
  return RECORD_TABLES.some((t) => have.has(t) && !!d.prepare(`SELECT 1 FROM ${t} WHERE user = ? LIMIT 1`).get(name));
}

/* REQ-084 · 题库用 Excel 上传:只加一张备份表。每份题库每次被上传 / 恢复改动之前的题原样存一行(不删、不改) */
export interface BakRow { id: number; batch: string; key: string; kind: 'append' | 'replace' | 'restore'; questions: string; had: number; n_before: number; n_after: number; file: string; at: number; by: string }
export function ensure084(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_quiz_bak (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch TEXT NOT NULL,                 -- 同一次上传 / 恢复改到的几份题库是同一个 batch
      key TEXT NOT NULL,                   -- 哪一份题库(tr_quiz.key)
      kind TEXT NOT NULL,                  -- append 加在后面 / replace 整份替换 / restore 恢复
      questions TEXT NOT NULL,             -- 改动之前的题(tr_quiz.questions 原样)
      had INTEGER NOT NULL DEFAULT 1,      -- 改动之前 tr_quiz 里有没有这一行
      n_before INTEGER NOT NULL, n_after INTEGER NOT NULL,
      file TEXT NOT NULL DEFAULT '',       -- 上传的文件名
      at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS tr_quiz_bak_key ON tr_quiz_bak(key, id);
  `);
}

/* ── 知识库「业务 × 板块」的文档清单(板块阅读用) ── */
export function kbIndex(d: Db): KbIndex {
  const has = (d.prepare('PRAGMA table_info(kb_docs)').all() as { name: string }[]).some((c) => c.name === 'biz');
  if (!has) return {};
  const out: KbIndex = {};
  for (const r of d.prepare('SELECT id, title, biz, sec FROM kb_docs WHERE biz IS NOT NULL AND sec IS NOT NULL ORDER BY updated_at DESC').all() as { id: string; title: string; biz: string; sec: string }[]) {
    ((out[r.biz] ||= {})[r.sec] ||= []).push({ id: r.id, title: r.title });
  }
  return out;
}
export const mapDocId062 = (d: Db) => ((d.prepare("SELECT value FROM meta WHERE key = 'kb.mapDoc'").get() as { value: string } | undefined)?.value) || null;

/* ── 算 + 自动记过关 / 升级 ──
   每次有人改了某个学员的东西,调一次:学习步骤和评估都齐了的关记「过关」,对应业务自动升级(不降)。 */
/* REQ-086:「读资料」选了几篇文档的,要文档标题(知识库里删掉的那篇不再算) */
const usesDocIds = (cfg: TrainConfig) => Object.values(cfg.biz).some((ss) => ss.some((s) => s.steps.some((x) => x.kind === 'doc' && Array.isArray(x.docIds))))
  || cfg.main.some((s) => s.steps.some((x) => x.kind === 'doc' && Array.isArray(x.docIds)));
export const kbTitles = (d: Db): Record<string, string> => Object.fromEntries((d.prepare('SELECT id, title FROM kb_docs').all() as { id: string; title: string }[]).map((r) => [r.id, r.title]));
/* REQ-107:工程师线上的人不走 PM 的关卡和出关考核 —— viewOf 给的是去掉 PM 那一段、挂上工程师路径(eng)的样子;
   pmViewOf 是原来的算法,一个字没动(PM 线的人两个结果一样;「PM 路径上的历史记录」、改回 PM 线以后用的就是它)。 */
export function viewOf(d: Db, user: string, now: number, cfg = getConfig(d)): PersonView {
  const pm = pmViewOf(d, user, now, cfg);
  if (!onEngLine(d, user)) return pm;
  /* REQ-108:PD 在勾选表里勾的 PM 内容。勾了的 PM 的关(关 1、业务的「了解」)用 PM 的同一套算法现算,只是不看 PM 的前一关、没有「建议第 N 天」 */
  const p = picksOf(d, cfg);
  const stages = pickedStagesOf(d, user, p.items.filter((it) => it.kind === 'stage' && p.on.has(it.key)).map((it) => it.ref), now, cfg);
  return shape107(d, pm, now, { items: p.items, on: p.on, stages, e0: (placed) => engE0(d, user, p.on, placed) });
}
/* PM 的某几关(关 1、业务的「了解」)在一个人那里现在的样子 —— 不看 PM 的前一关、没有「建议第 N 天」(REQ-108) */
export const pickedStagesOf = (d: Db, user: string, keys: string[], now: number, cfg = getConfig(d)) =>
  (keys.length ? pickedStages(cfg, loadData(d, user), kbIndex(d), quizInfo(d), mapDocId062(d), now, usesDocIds(cfg) ? kbTitles(d) : undefined, keys) : []);
export function pmViewOf(d: Db, user: string, now: number, cfg = getConfig(d)): PersonView {
  const data = loadData(d, user);
  const qi = quizInfo(d);
  const v = personView(cfg, data, kbIndex(d), qi, mapDocId062(d), now, usesDocIds(cfg) ? kbTitles(d) : undefined);
  /* REQ-068:必修模块、出关考核、试用期状态。已转正 / 试用结束的人不再提醒「超过建议时间」 */
  /* REQ-092:有定稿的个人计划的人 —— 新人的「第几周 / 共几周」按计划的学习期、从计划第 1 周的周一算 */
  const plan = activePlan(d, user);
  v.exit = exitView(cfg, data, v, { ...loadExit(d, user, qi), plan: plan ? { start: plan.start, weeks: plan.weeks } : null }, now);
  if (v.exit.status === 'confirmed' || v.exit.status === 'ended') for (const st of v.stages) st.overdueDays = 0;
  /* REQ-092:排进计划的关,「建议完成时间」= 排的那一周的周末;没排进去的关照旧按「建议第 N 天」。只是提醒,过关规则不变 */
  if (plan) {
    const dues = stageDues(plan);
    for (const st of v.stages) {
      const x = dues[st.key];
      if (!x) continue;
      st.due = x.due; st.planWeek = x.week;
      st.overdueDays = st.status === 'open' && now > x.due ? Math.floor((now - x.due) / DAY) + 1 : 0;
    }
  }
  return v;
}

/* ── REQ-068:试用期、综合笔试、评审打分 ── */
export function getProbation(d: Db, user: string): Probation | null {
  const r = d.prepare('SELECT status, at, by, until, note FROM tr_probation WHERE user = ?').get(user) as { status: string; at: number; by: string; until: number | null; note: string } | undefined;
  return r ? { status: r.status as ProbStatus, at: r.at, by: r.by, until: r.until ?? null, note: r.note || '' } : null;
}
export function setProbation(d: Db, user: string, o: { status: ProbStatus; by: string; at: number; until?: number | null; note?: string }) {
  d.prepare(`INSERT INTO tr_probation (user, status, at, by, until, note) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(user) DO UPDATE SET status = excluded.status, at = excluded.at, by = excluded.by, until = excluded.until, note = excluded.note`)
    .run(user, o.status, o.at, o.by, o.until ?? null, (o.note || '').slice(0, 1000));
  d.prepare('INSERT INTO tr_probation_log (user, action, at, by, until, note) VALUES (?, ?, ?, ?, ?, ?)').run(user, o.status, o.at, o.by, o.until ?? null, (o.note || '').slice(0, 1000));
  /* REQ-092:出关(转正)/ 试用结束 → 这个人进行中的个人计划自动结束、存档 */
  if (o.status === 'confirmed' || o.status === 'ended') {
    autoEndPlan(d, user, o.by, o.at, o.status === 'confirmed' ? 'exit' : 'prob', () => { const cfg = getConfig(d); return planSrc(d, cfg, viewOf(d, user, o.at, cfg), []); });
  }
}
export const probationLog = (d: Db, user?: string) => (user
  ? d.prepare('SELECT * FROM tr_probation_log WHERE user = ? ORDER BY at, id').all(user)
  : d.prepare('SELECT * FROM tr_probation_log ORDER BY at DESC, id DESC LIMIT 500').all()) as { id: number; user: string; action: string; at: number; by: string; until: number | null; note: string }[];

export interface ExamQ extends QuizQuestion { set: string }
const rowToExam = (r: Record<string, unknown>): ExamAttempt => ({
  id: r.id as number, startedAt: r.started_at as number, dueAt: r.due_at as number, doneAt: (r.done_at as number | null) ?? null, right: (r.right_n as number | null) ?? null,
  total: r.total as number, score: (r.score as number | null) ?? null, passed: r.passed == null ? null : !!r.passed, late: !!r.late,
});
export const listExams = (d: Db, user: string): ExamAttempt[] => (d.prepare('SELECT * FROM tr_exam WHERE user = ? ORDER BY started_at, id').all(user) as Record<string, unknown>[]).map(rowToExam);
export function addExam(d: Db, user: string, qs: ExamQ[], now: number, dueAt: number): number {
  return Number(d.prepare('INSERT INTO tr_exam (user, qs, started_at, due_at, total) VALUES (?, ?, ?, ?, ?)').run(user, JSON.stringify(qs), now, dueAt, qs.length).lastInsertRowid);
}
export function getExam(d: Db, id: number): (ExamAttempt & { user: string; qs: ExamQ[] }) | undefined {
  const r = d.prepare('SELECT * FROM tr_exam WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return r ? { ...rowToExam(r), user: r.user as string, qs: j<ExamQ[]>(r.qs as string, []) } : undefined;
}
export function finishExam(d: Db, id: number, o: { right: number; score: number; passed: boolean; late: boolean; at: number }) {
  d.prepare('UPDATE tr_exam SET done_at = ?, right_n = ?, score = ?, passed = ?, late = ? WHERE id = ? AND done_at IS NULL').run(o.at, o.right, o.score, o.passed ? 1 : 0, o.late ? 1 : 0, id);
}
export const listPanel = (d: Db, assessIds: number[]): PanelScore[] => (assessIds.length
  ? (d.prepare(`SELECT assess_id, reviewer, scores, comment, at FROM tr_panel WHERE assess_id IN (${assessIds.map(() => '?').join(',')}) ORDER BY at`).all(...assessIds) as { assess_id: number; reviewer: string; scores: string; comment: string; at: number }[])
    .map((r) => ({ assess: r.assess_id, reviewer: r.reviewer, scores: j(r.scores, []), comment: r.comment, at: r.at }))
  : []);
export const addPanel = (d: Db, assess: number, reviewer: string, scores: { s: number; c: string }[], comment: string, now: number) =>
  d.prepare('INSERT INTO tr_panel (assess_id, reviewer, scores, comment, at) VALUES (?, ?, ?, ?, ?)').run(assess, reviewer, JSON.stringify(scores), comment.slice(0, 2000), now);
/* 各题库现在有几题(key → 题数):通用 exit.G + 7 个业务的关 2 小测验 */
export const bankCounts = (qi: QuizInfo): Record<string, number> => Object.fromEntries(BANK_SETS.map((s) => [bankKeyOf(s), qi[bankKeyOf(s)]?.n || 0]));
export function loadExit(d: Db, user: string, qi: QuizInfo = quizInfo(d)): ExitData {
  const ids = (d.prepare("SELECT id FROM tr_assess WHERE user = ? AND key = 'exit.case'").all(user) as { id: number }[]).map((r) => r.id);
  return { probation: getProbation(d, user), exams: listExams(d, user), panel: listPanel(d, ids), bank: bankCounts(qi), mods: loadMods(d, user) };   // mods:REQ-091
}
/* 用户改名:068 的表和名单跟着改(笔试、试用期状态和记录、还没出结果的评审打分、带教人 / 评审人名单)。在 db.ts 改名的那个事务里调 */
export function rename068(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE tr_exam SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE OR IGNORE tr_probation SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE tr_probation_log SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE OR IGNORE tr_panel SET reviewer = ? WHERE reviewer = ?').run(newName, oldName);
  const r = d.prepare("SELECT value FROM tr_config WHERE key = 'assessors'").get() as { value: string } | undefined;
  if (r && r.value.includes(JSON.stringify(oldName))) {
    const a = j<Partial<Assessors>>(r.value, {});
    const fix = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).map((n) => (n === oldName ? newName : n)))];
    d.prepare("UPDATE tr_config SET value = ? WHERE key = 'assessors'").run(JSON.stringify({ mentors: fix(a.mentors), case: fix(a.case), retro: fix(a.retro) }));
  }
}

/* 三项考核都通过 → 已转正;职位级别还空着的 PM 定为 Project Coordinator(已经有级别的不动)。
   REQ-085:新人期不再只给 PM。不是 PM 角色的人(例如 Engineer)职位级别空着就留空,不替他定成 Coordinator —— 由 PD / BD 自己选。 */
export function confirmIfDone(d: Db, user: string, now: number): boolean {
  const v = viewOf(d, user, now);
  if (!v.exit || v.exit.status !== 'novice' || !v.exit.allPassed) return false;
  d.transaction(() => {
    const row = d.prepare('SELECT pm_level, role FROM users WHERE name = ?').get(user) as { pm_level: string; role: string } | undefined;
    const lv = row?.pm_level || '', isPm = row?.role === 'pm';
    setProbation(d, user, { status: 'confirmed', by: '系统 System', at: now,
      note: lv ? `出关考核三项通过(职位级别保持 ${posName(getPositions(d), lv) || lv})` : isPm ? '出关考核三项通过,定为 Project Coordinator' : '出关考核三项通过(职位级别还没选,请 PD / BD 选)' });
    if (!lv && isPm) d.prepare("UPDATE users SET pm_level = 'coord' WHERE name = ? AND pm_level = ''").run(user);
  })();
  return true;
}
export function reconcile(d: Db, user: string, by: string, now: number): { passed: string[]; raised: string[] } {
  const cfg = getConfig(d);
  const passed: string[] = [], raised: string[] = [];
  for (let i = 0; i < 6; i++) {
    const v = viewOf(d, user, now, cfg);
    const ready = readyToPass(v);
    if (!ready.length) break;
    d.transaction(() => {
      for (const s of ready) {
        d.prepare('INSERT OR IGNORE INTO tr_passes (user, key, at, via) VALUES (?, ?, ?, ?)').run(user, s.key, now, 'pass');
        passed.push(s.key);
        const target = STAGE_TARGET[s.sid];
        if (target != null && s.track !== 'main' && setLevel(d, { user, biz: s.track, level: target, source: 'auto', ref: s.key, by, at: now, raiseOnly: true })) raised.push(s.track);
      }
    })();
  }
  confirmIfDone(d, user, now);
  return { passed, raised };
}
export const gateOn = (d: Db) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(GATE_KEY) as { value: string } | undefined)?.value) === '1';
