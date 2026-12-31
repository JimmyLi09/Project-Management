/* ===== REQ-095 · 管理行为五项评分;补训对应表;评估没过 → 建议补训 → 评估人确认后加进计划:存取、操作(权限在这里判)、回退 =====
   只加 3 张表 + 1 个设置项,别的一行不改:
   - tr_behav     管理行为评分:一个人一个季度一条(季度内可以改,跨季度的都留着)
   - tr_fix       补训项:suggest(建议,等评估人确认)→ open(已加)→ done(再评通过 / 签核)/ closed(PD / BD 手动关)
                  或 suggest → skipped(评估人决定不加)/ void(还没确认就已经再评通过了)
                  排在个人计划的第几周也存在这里(plan / week),不往 tr_plan_item 里写
   - tr_fix_note  「我的待办」里的提醒:加了补训以后本人和带教人各一条,点「知道了」消失
   - tr_config.fix095  { map?: 补训对应表, behav?: 五项的文字, scorers?: 管理行为评分人名单 } —— PD / BD 改过哪一样才有哪一样;没有 = 出厂内容

   谁能做什么:
   - 打管理行为分:PD / BD(不能给自己打);「管理行为评分人」名单里的人只能给自己带的人打
   - 确认 / 不加一条建议、给「带教人签核」的补训签核、把补训排到某一周:这个人的带教人、PD / BD(不能是本人)
   - 手动关掉一条补训(必须写原因):只有 PD / BD
   - 改补训对应表、五项的文字、评分人名单:只有 PD / BD
   - 看:本人看自己的分数、评语和已经加了的补训;带教人、PD / BD 看自己能评估的人的全部

   这些都不改过关、级别、晋级条件、KPI。只对升级后的评估生效(钩子只在新的评估记下来的时候跑)。

   操作(POST /api/train):behavScore / fixConfirm / fixSkip / fixSign / fixClose / fixPlace / fixAck / fixRowSave / fixRowOff / behavSave / behavScorers。 */
import type Database from 'better-sqlite3';
import { bad, deny, locked } from './trainErr';
import { activePlan, logPlan, openPlan } from './plan092';
import { bizLabel, rubricResult, stageNo, type TrainConfig, type TStep } from '@/lib/train';
import type { ModView } from '@/lib/mods091';
import { weekNow, type SrcFix } from '@/lib/plan092';
import {
  BEHAV_N, cleanBehav, cleanFixMods, cleanFixRow, failIdx, fixWeek, itemKey, normBehav, normFixMap, quarterKey, quarterText, recheckText, shortItem, suggestFor,
  type BehavRubric, type BehavScore, type FixBundle, type FixNote, type FixRow, type FixRubric, type FixSrc, type FixStatus, type FixView, type Recheck,
} from '@/lib/fix095';

type Db = Database.Database;
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const j = <T,>(x: unknown, fb: T): T => { try { const v = JSON.parse(String(x ?? '')); return (v ?? fb) as T; } catch { return fb; } };

export const FIX_CFG_KEY = 'fix095';
export const OPS_095 = new Set(['behavScore', 'fixConfirm', 'fixSkip', 'fixSign', 'fixClose', 'fixPlace', 'fixAck', 'fixRowSave', 'fixRowOff', 'behavSave', 'behavScorers']);
export const TABLES_095 = ['tr_behav', 'tr_fix', 'tr_fix_note'];

const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const hasTables = (d: Db) => hasTable(d, 'tr_fix');

export function ensure095(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_behav (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, quarter TEXT NOT NULL, scores TEXT NOT NULL, avg REAL NOT NULL, passed INTEGER NOT NULL,
      comment TEXT NOT NULL DEFAULT '', items TEXT NOT NULL DEFAULT '[]', by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, first_by TEXT NOT NULL DEFAULT '', first_at INTEGER NOT NULL, UNIQUE (user, quarter));
    CREATE TABLE IF NOT EXISTS tr_fix (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, item TEXT NOT NULL, src TEXT NOT NULL, step TEXT NOT NULL DEFAULT '', rubric TEXT NOT NULL DEFAULT '', idx INTEGER NOT NULL DEFAULT -1,
      title_zh TEXT NOT NULL DEFAULT '', title_en TEXT NOT NULL DEFAULT '', row TEXT NOT NULL DEFAULT '', zh TEXT NOT NULL, en TEXT NOT NULL DEFAULT '', mods TEXT NOT NULL DEFAULT '[]', recheck TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'suggest', ref INTEGER, ref_q TEXT NOT NULL DEFAULT '', score REAL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '',
      confirmed_by TEXT NOT NULL DEFAULT '', confirmed_at INTEGER, opened TEXT NOT NULL DEFAULT '[]', plan INTEGER, week INTEGER,
      done_at INTEGER, done_by TEXT NOT NULL DEFAULT '', done_how TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '');
    CREATE INDEX IF NOT EXISTS tr_fix_user ON tr_fix(user);
    CREATE TABLE IF NOT EXISTS tr_fix_note (fix INTEGER NOT NULL, user TEXT NOT NULL, at INTEGER NOT NULL, ack_at INTEGER, PRIMARY KEY (fix, user));
  `);
}

/* ── 设置:对应表、五项的文字、评分人名单(一行,三样各自可有可无) ── */
export interface Cfg095 { map: FixRow[]; behav: BehavRubric; scorers: string[]; saved: { map: boolean; behav: boolean; scorers: boolean } }
export function readCfg095(d: Db): Cfg095 {
  const r = d.prepare('SELECT value FROM tr_config WHERE key = ?').get(FIX_CFG_KEY) as { value: string } | undefined;
  const raw = j<Record<string, unknown>>(r?.value, {});
  const scorers = Array.isArray(raw.scorers) ? [...new Set(raw.scorers.map((x) => String(x)).filter(Boolean))] : [];
  return { map: normFixMap(raw.map), behav: normBehav(raw.behav), scorers, saved: { map: Array.isArray(raw.map), behav: !!raw.behav, scorers: Array.isArray(raw.scorers) } };
}
function savePart(d: Db, part: 'map' | 'behav' | 'scorers', value: unknown, by: string, now: number) {
  const r = d.prepare('SELECT value FROM tr_config WHERE key = ?').get(FIX_CFG_KEY) as { value: string } | undefined;
  const raw = j<Record<string, unknown>>(r?.value, {});
  raw[part] = value;
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(FIX_CFG_KEY, JSON.stringify(raw), now, by);
}

/* ── 管理行为评分 ── */
type BRow = { id: number; user: string; quarter: string; scores: string; avg: number; passed: number; comment: string; items: string; by: string; at: number; first_by: string; first_at: number };
const toBehav = (r: BRow): BehavScore => ({ id: r.id, user: r.user, quarter: r.quarter, scores: j<number[]>(r.scores, []), avg: r.avg, passed: !!r.passed, comment: r.comment, by: r.by, at: r.at, firstBy: r.first_by, firstAt: r.first_at, items: j<{ zh: string; en: string }[]>(r.items, []) });
/* 一批人的评分记录(每个人按季度倒序) */
export function behavOf(d: Db, users: string[]): Record<string, BehavScore[]> {
  const out: Record<string, BehavScore[]> = {};
  if (!hasTable(d, 'tr_behav') || !users.length) return out;
  const want = new Set(users);
  for (const r of d.prepare('SELECT * FROM tr_behav ORDER BY quarter DESC, id DESC').all() as BRow[]) if (want.has(r.user)) (out[r.user] ||= []).push(toBehav(r));
  return out;
}

/* ── 补训项 ── */
type FRow = {
  id: number; user: string; item: string; src: FixSrc; step: string; rubric: string; idx: number; title_zh: string; title_en: string; row: string; zh: string; en: string; mods: string; recheck: Recheck;
  status: FixStatus; ref: number | null; ref_q: string; score: number | null; at: number; by: string; confirmed_by: string; confirmed_at: number | null; opened: string; plan: number | null; week: number | null;
  done_at: number | null; done_by: string; done_how: string; reason: string;
};
export interface FixCan { review: boolean; admin: boolean }   // review:我是这个人的带教人或 PD / BD,而且不是本人
type Cur = { id: number; weeks: number } | null;
function toFix(r: FRow, can: FixCan, cur: Cur): FixView {
  const rt = recheckText(r.recheck, r.rubric as FixRubric | '', r.row === '' || r.idx < 0);
  const placed = !!cur && r.plan === cur.id && r.week != null && r.week >= 1 && r.week <= cur.weeks;   // 学习期改短了、排的那一周没有了 → 回到「待补训」
  return {
    id: r.id, user: r.user, item: r.item, src: r.src, step: r.step, rubric: r.rubric as FixRubric | '', idx: r.idx, ref: r.ref, titleZh: r.title_zh, titleEn: r.title_en || r.title_zh, row: r.row,
    zh: r.zh, en: r.en, mods: j<string[]>(r.mods, []), recheck: r.recheck, recheckZh: rt.zh, recheckEn: rt.en, status: r.status, at: r.at, by: r.by,
    confirmedBy: r.confirmed_by, confirmedAt: r.confirmed_at, opened: j<string[]>(r.opened, []),
    /* 排在「现在的那一份计划」里才算排了;原来那份计划结束了 → 回到「待补训」。已经完成的留着当时的周数 */
    plan: r.status === 'open' ? (placed ? r.plan : null) : r.plan, week: r.status === 'open' ? (placed ? r.week : null) : r.week, planWeeks: cur ? cur.weeks : null,
    doneAt: r.done_at, doneBy: r.done_by, doneHow: (['auto', 'sign', 'manual'].includes(r.done_how) ? r.done_how : '') as FixView['doneHow'], reason: r.reason,
    can: { confirm: r.status === 'suggest' && can.review, sign: r.status === 'open' && r.recheck === 'sign' && can.review, close: r.status === 'open' && can.admin, place: r.status === 'open' && can.review && !!cur },
  };
}
const fixRows = (d: Db, where: string, ...args: unknown[]) => (hasTables(d) ? (d.prepare(`SELECT * FROM tr_fix WHERE ${where} ORDER BY id DESC`).all(...args) as FRow[]) : []);
const getFix = (d: Db, id: number) => (hasTables(d) ? (d.prepare('SELECT * FROM tr_fix WHERE id = ?').get(id) as FRow | undefined) : undefined);
const curPlanOf = (d: Db, user: string): Cur => { const p = openPlan(d, user); return p ? { id: p.id, weeks: p.weeks } : null; };
/* 一个人的补训项(新的在前;最多 100 条) */
export function fixesOf(d: Db, user: string, can: FixCan): FixView[] {
  const cur = curPlanOf(d, user);
  return fixRows(d, 'user = ?', user).slice(0, 100).map((r) => toFix(r, can, cur));
}
/* 个人计划的格子用:已经加了的补训(进行中 / 完成 / 关掉),连同它排在哪份计划的第几周 */
export function srcFixes(d: Db, user: string): SrcFix[] {
  return fixRows(d, "user = ? AND status IN ('open', 'done', 'closed') AND plan IS NOT NULL AND week IS NOT NULL", user)
    .map((r) => ({ id: r.id, zh: r.zh, en: r.en, done: r.status !== 'open', plan: r.plan, week: r.week }));
}

/* 一步是什么:哪条路径、哪一关、这一步的定义(key = [业务.]关.步骤) */
export function stepInfo(cfg: TrainConfig, key: string): { track: string; sid: string; def: TStep; gate: boolean } | null {
  const p = key.split('.');
  const [track, sid, id] = p.length === 3 ? p : p.length === 2 ? ['main', p[0], p[1]] : ['', '', ''];
  const stage = (track === 'main' ? cfg.main : cfg.biz[track] || []).find((x) => x.id === sid);
  if (!stage) return null;
  const st = stage.steps.find((x) => x.id === id), g = stage.gate.find((x) => x.id === id);
  return st || g ? { track, sid, def: (st || g) as TStep, gate: !st } : null;
}
const stepTitle = (cfg: TrainConfig, key: string, lang: 'zh' | 'en') => {
  const i = stepInfo(cfg, key);
  if (!i) return key;
  const head = `${lang === 'zh' ? '关' : 'Stage'} ${stageNo(i.sid as Parameters<typeof stageNo>[0])}`;
  const name = lang === 'zh' ? i.def.zh : i.def.en || i.def.zh;
  const biz = i.track !== 'main' ? bizLabel(i.track, lang) : '';
  return `${head}${biz && !name.includes(biz) ? ` · ${biz}` : ''} · ${name}`;   // 步骤名里已经带业务名的(「效果图 小测验」)不再重复写一遍
};

interface NewFix { user: string; src: FixSrc; step: string; biz: string; rubric: FixRubric | ''; idx: number; score: number; titleZh: string; titleEn: string; ref: number | null; refQ: string; at: number; by: string }
/* 给一条建议(同一个人同一个项已经有一条没完成的 → 不重复加) */
function addSuggest(d: Db, map: FixRow[], modIds: string[], o: NewFix) {
  const item = itemKey(o.src, o.step, o.idx);
  if (d.prepare("SELECT 1 FROM tr_fix WHERE user = ? AND item = ? AND status IN ('suggest', 'open')").get(o.user, item)) return;
  const sg = suggestFor(map, o, modIds);
  d.prepare(`INSERT INTO tr_fix (user, item, src, step, rubric, idx, title_zh, title_en, row, zh, en, mods, recheck, status, ref, ref_q, score, at, by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'suggest', ?, ?, ?, ?, ?)`)
    .run(o.user, item, o.src, o.step, o.rubric, o.idx, o.titleZh, o.titleEn, sg.row, sg.zh, sg.en, JSON.stringify(sg.mods), sg.recheck, o.ref, o.refQ, o.score, o.at, o.by);
}
const finish = (d: Db, id: number, status: FixStatus, how: string, by: string, now: number, reason = '') =>
  d.prepare('UPDATE tr_fix SET status = ?, done_at = ?, done_by = ?, done_how = ?, reason = ? WHERE id = ?').run(status, now, by, how, reason.slice(0, 500), id);

/* ── 钩子:一次测验 / 一次评分表打分记下来以后(只对升级后的评估生效) ── */
export function onQuiz095(d: Db, o: { cfg: TrainConfig; user: string; key: string; score: number; passScore: number; passed: boolean; ref: number; now: number }) {
  if (!hasTables(d)) return;
  const info = stepInfo(o.cfg, o.key);
  if (!info || info.def.kind !== 'quiz') return;
  if (o.passed) {   // 重考及格:建议还没确认的作废;已经加了、再评方式是「重考」的自动完成(「带教人签核」的等签核)
    for (const f of fixRows(d, "user = ? AND item = ? AND status IN ('suggest', 'open')", o.user, itemKey('quiz', o.key, -1))) {
      if (f.status === 'suggest') finish(d, f.id, 'void', 'auto', '', o.now);
      else if (f.recheck === 'retake') finish(d, f.id, 'done', 'auto', '', o.now);
    }
    return;
  }
  const c = readCfg095(d);
  addSuggest(d, c.map, o.cfg.mods.map((m) => m.id), {
    user: o.user, src: 'quiz', step: o.key, biz: info.track === 'main' ? '' : info.track, rubric: '', idx: -1, score: o.score,
    titleZh: `${stepTitle(o.cfg, o.key, 'zh')}：${o.score} 分（及格 ${o.passScore}）`, titleEn: `${stepTitle(o.cfg, o.key, 'en')}: ${o.score} (pass mark ${o.passScore})`,
    ref: o.ref, refQ: '', at: o.now, by: o.user,
  });
}
export function onRubric095(d: Db, o: { cfg: TrainConfig; user: string; key: string; scores: number[]; passed: boolean; avg: number; ref: number; by: string; now: number }) {
  if (!hasTables(d)) return;
  const info = stepInfo(o.cfg, o.key);
  const rk = info?.def.rubric;
  if (!info || !rk || !o.cfg.rubrics[rk]) return;
  const pass = o.cfg.pass;
  /* 这一步原来没完成的补训:这次那一项 ≥ 最低分(整张表的 = 这次通过了)→ 建议作废 / 「重讲、重演」的自动完成 */
  for (const f of fixRows(d, "user = ? AND src = 'rubric' AND step = ? AND status IN ('suggest', 'open')", o.user, o.key)) {
    const ok = f.idx < 0 ? o.passed : (o.scores[f.idx] ?? 0) >= pass.min;
    if (!ok) continue;
    if (f.status === 'suggest') finish(d, f.id, 'void', 'auto', '', o.now);
    else if (f.recheck === 'rescore') finish(d, f.id, 'done', 'auto', '', o.now);
  }
  if (o.passed) return;
  const c = readCfg095(d);
  const items = o.cfg.rubrics[rk].items;
  for (const idx of failIdx(o.scores, pass)) {
    const zh = idx < 0 ? `平均 ${o.avg}（通过线 ${pass.avg}）` : `「${shortItem(items[idx]?.zh || '')}」${o.scores[idx]} 分`;
    const en = idx < 0 ? `average ${o.avg} (pass line ${pass.avg})` : `“${shortItem(items[idx]?.en || items[idx]?.zh || '')}” scored ${o.scores[idx]}`;
    addSuggest(d, c.map, o.cfg.mods.map((m) => m.id), {
      user: o.user, src: 'rubric', step: o.key, biz: info.track === 'main' ? '' : info.track, rubric: rk, idx, score: idx < 0 ? o.avg : o.scores[idx],
      titleZh: `${stepTitle(o.cfg, o.key, 'zh')}：${zh}`, titleEn: `${stepTitle(o.cfg, o.key, 'en')}: ${en}`, ref: o.ref, refQ: '', at: o.now, by: o.by,
    });
  }
}

/* ── 「我的待办」:给我 / 我带的人加了补训,我还没点「知道了」(补训已经完成 / 关掉的不再提醒) ── */
export function fixNotes(d: Db, me: string): FixNote[] {
  if (!hasTables(d)) return [];
  const rows = d.prepare("SELECT f.* FROM tr_fix_note n JOIN tr_fix f ON f.id = n.fix WHERE n.user = ? AND n.ack_at IS NULL AND f.status = 'open' ORDER BY f.id").all(me) as FRow[];
  return rows.map((r) => { const v = toFix(r, { review: false, admin: false }, curPlanOf(d, r.user)); return { id: v.id, user: v.user, titleZh: v.titleZh, titleEn: v.titleEn, zh: v.zh, en: v.en, mods: v.mods, recheckZh: v.recheckZh, recheckEn: v.recheckEn, by: v.confirmedBy, at: v.confirmedAt || v.at, week: v.week }; });
}
export function ackFix(d: Db, me: string, id: number | null, now: number) {
  if (!hasTables(d)) return;
  if (id == null) d.prepare('UPDATE tr_fix_note SET ack_at = ? WHERE user = ? AND ack_at IS NULL').run(now, me);
  else d.prepare('UPDATE tr_fix_note SET ack_at = ? WHERE user = ? AND fix = ? AND ack_at IS NULL').run(now, me, id);
}

/* ── 页面数据 ── */
export interface RosterRow { name: string; level: boolean; novice: boolean; at32: boolean; mentor: string; eng?: boolean; engLine?: boolean }   // eng:REQ-105 职位级别在工程师线上、不进打分名单;engLine:REQ-108 在工程师线上(勾了「管理行为」时照常进名单,名单里标出来)
export interface Ctx095 {
  me: { name: string; admin: boolean; mentees: string[] };
  cfg: TrainConfig;
  canReview: (who: string) => boolean;         // PD / BD,或者是这个人的带教人
  roster: () => RosterRow[];                   // 培训名单里的人(能力矩阵里、账号没停用没删除)—— 要算每个人走到哪一关,只在列「本季度还没打的人」时用
  inRoster: (who: string) => boolean;
  isEng?: (who: string) => boolean;            // REQ-105:职位级别在工程师线上(不进管理行为打分名单)
  mentorOf: (who: string) => string;
  mods: (who: string) => ModView[];            // 这个人的管理模块现在的状态
  openMod: (who: string, mod: string) => void;
  userNames: () => string[];                   // 没停用、没删除的账号(评分人名单从这里选)
}
/* 我能不能给这个人打管理行为分 */
export const canScoreBehav = (me: Ctx095['me'], scorers: string[], who: string) => who !== me.name && (me.admin || (scorers.includes(me.name) && me.mentees.includes(who)));

export function bundle095(d: Db, c: Ctx095, o: { reviewable: string[]; now: number }): FixBundle {
  const cfg = readCfg095(d);
  const me = c.me.name;
  const q = quarterKey(o.now);
  /* REQ-105:职位级别在工程师线上的人不进「可以打分的人」「本季度还没打的人」(以前打过的分留着、照常显示) */
  const mayScore = c.me.admin || cfg.scorers.includes(me) ? c.roster().filter((p) => !p.eng && canScoreBehav(c.me, cfg.scorers, p.name)) : [];
  const seen = [...new Set([...o.reviewable.filter((n) => n !== me), ...mayScore.map((p) => p.name)])];
  const scores = behavOf(d, [...seen, me]);
  const reviewOf = (who: string): FixCan => ({ review: who !== me && c.canReview(who), admin: c.me.admin && who !== me });
  const people = Object.fromEntries(seen.map((n) => [n, fixesOf(d, n, reviewOf(n))]).filter(([, v]) => (v as FixView[]).length));
  return {
    quarter: q,
    behav: {
      rubric: cfg.behav,
      scorers: c.me.admin ? cfg.scorers : [],
      can: mayScore.map((p) => p.name),
      /* 本季度还没打的人:有职位级别、在培训名单里;新人到了关 3-2 才开始 */
      due: mayScore.filter((p) => p.level && (!p.novice || p.at32) && !(scores[p.name] || []).some((x) => x.quarter === q)).map((p) => ({ user: p.name, mentor: p.mentor, novice: p.novice, ...(p.engLine ? { eng: true } : {}) })),
      mine: scores[me] || [],
      people: Object.fromEntries(seen.map((n) => [n, scores[n] || []]).filter(([, v]) => (v as BehavScore[]).length)),
    },
    /* 对应表、「评估与补训」页签:REQ-101 起只有 PD / BD(以前带教人也看得到)。
       带教人确认 / 不加补训建议在「待我评估」顶上做,建议里已经带着补训动作和模块,用不到对应表 */
    map: c.me.admin ? cfg.map : null,
    tab: c.me.admin,
    /* 我自己的:只有已经加了的(建议、没加的、作废的不给本人看) */
    mine: fixesOf(d, me, { review: false, admin: false }).filter((f) => f.status === 'open' || f.status === 'done' || f.status === 'closed'),
    people,
    /* 等我确认的建议 */
    pending: Object.values(people).flat().filter((f) => (f as FixView).status === 'suggest' && (f as FixView).can.confirm) as FixView[],
    notes: fixNotes(d, me),
  };
}
export type Bundle095 = FixBundle;

/* ── 操作 ── */
export function act095(d: Db, c: Ctx095, op: string, b: Body, now: number): unknown {
  const me = c.me.name;
  const needAdmin = () => { if (!c.me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };
  const wrap = <T,>(fn: () => T): T => { try { return fn(); } catch (e) { if (e instanceof Error && !(e as { status?: number }).status) { const [zh, ...en] = e.message.split(' / '); throw bad(zh, en.join(' / ') || zh); } throw e; } };
  const cfg = readCfg095(d);
  const modIds = c.cfg.mods.map((m) => m.id);

  if (op === 'fixAck') { ackFix(d, me, b.id == null ? null : Math.round(Number(b.id)), now); return { ok: true }; }

  if (op === 'behavScore') {
    const who = s(b.user, 60);
    if (who === me) throw deny('不能给自己打分', 'You cannot score yourself');
    if (!canScoreBehav(c.me, cfg.scorers, who)) throw deny(c.me.admin ? '不能给自己打分' : '你不在「管理行为评分人」名单里，或者这个人不是你带的', c.me.admin ? 'You cannot score yourself' : 'You are not a management behaviour scorer, or this is not someone you mentor');
    if (!c.inRoster(who)) throw bad('这个人不在培训名单里（或账号已停用）', 'This person is not on the training list (or the account is disabled)');
    if (c.isEng?.(who)) throw deny(`${who} 的职位级别在工程师线上，不在管理行为打分名单里`, `${who}’s position level is on the engineer line and is not on the management behaviour scoring list`);
    const raw = Array.isArray(b.scores) ? b.scores.slice(0, BEHAV_N).map((x) => Math.round(Number(x))) : [];
    if (raw.length !== BEHAV_N) throw bad(`${BEHAV_N} 项都要打分`, `Score all ${BEHAV_N} items`);
    const r = rubricResult(raw, c.cfg.pass);
    if (!r.valid) throw bad('每项 1 – 5 分', 'Each item is scored 1 – 5');
    const q = quarterKey(now), comment = s(b.comment, 2000), items = JSON.stringify(cfg.behav.items);
    let id = 0;
    d.transaction(() => {
      const old = d.prepare('SELECT id FROM tr_behav WHERE user = ? AND quarter = ?').get(who, q) as { id: number } | undefined;
      if (old) { id = old.id; d.prepare('UPDATE tr_behav SET scores = ?, avg = ?, passed = ?, comment = ?, items = ?, by = ?, at = ? WHERE id = ?').run(JSON.stringify(raw), r.avg, r.passed ? 1 : 0, comment, items, me, now, id); }
      else id = Number(d.prepare('INSERT INTO tr_behav (user, quarter, scores, avg, passed, comment, items, by, at, first_by, first_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(who, q, JSON.stringify(raw), r.avg, r.passed ? 1 : 0, comment, items, me, now, me, now).lastInsertRowid);
      /* 原来没完成的补训:那一项这次 ≥ 最低分 → 建议作废;已经加了的要等「下一次打分」(跨了季度)才自动完成 —— 同一季度里改分不算再评 */
      for (const f of fixRows(d, "user = ? AND src = 'behav' AND status IN ('suggest', 'open')", who)) {
        const ok = f.idx < 0 ? r.passed : raw[f.idx] >= c.cfg.pass.min;
        if (!ok) continue;
        if (f.status === 'suggest') finish(d, f.id, 'void', 'auto', '', now);
        else if (f.recheck === 'next' && f.ref_q < q) finish(d, f.id, 'done', 'auto', '', now);
      }
      if (!r.passed) for (const idx of failIdx(raw, c.cfg.pass)) {
        const it = cfg.behav.items[idx];
        addSuggest(d, cfg.map, modIds, {
          user: who, src: 'behav', step: '', biz: '', rubric: 'behav', idx, score: idx < 0 ? r.avg : raw[idx],
          titleZh: idx < 0 ? `管理行为：平均 ${r.avg}（通过线 ${c.cfg.pass.avg}，${quarterText(q)}）` : `管理行为 · ${shortItem(it.zh)}：${raw[idx]} 分（${quarterText(q)}）`,
          titleEn: idx < 0 ? `Management behaviour: average ${r.avg} (pass line ${c.cfg.pass.avg}, ${quarterText(q)})` : `Management behaviour · ${shortItem(it.en || it.zh)}: ${raw[idx]} (${quarterText(q)})`,
          ref: id, refQ: q, at: now, by: me,
        });
      }
    })();
    return { id, quarter: q, avg: r.avg, passed: r.passed, suggest: fixRows(d, "user = ? AND status = 'suggest'", who).map((f) => f.id) };
  }

  if (op === 'fixConfirm' || op === 'fixSkip' || op === 'fixSign' || op === 'fixClose' || op === 'fixPlace') {
    const f = getFix(d, Math.round(Number(b.id)));
    if (!f) throw bad('找不到这条补训', 'Remedial item not found');
    if (f.user === me) throw deny('不能处理自己的补训', 'You cannot handle your own remedial item');
    if (op === 'fixClose') needAdmin();
    else if (!c.canReview(f.user)) throw deny('只能处理自己带的人的补训', 'You can only handle remedial items of people you mentor');

    if (op === 'fixConfirm') {
      if (f.status !== 'suggest') throw locked('这条建议已经处理过了', 'This suggestion has already been handled');
      const zh = b.zh == null ? f.zh : s(b.zh, 1000), en = b.en == null ? f.en : s(b.en, 1000);
      if (!zh) throw bad('请写补训动作', 'Describe the remedial action');
      if (zh.length > 300 || en.length > 300) throw bad('补训动作太长了（最多 300 字）', 'The remedial action is too long (max 300 characters)');
      const mods = b.mods == null ? j<string[]>(f.mods, []).filter((m) => modIds.includes(m)) : wrap(() => cleanFixMods(b.mods, modIds));
      const opened: string[] = [];
      let week: number | null = null, plan: number | null = null;
      d.transaction(() => {
        /* 开模块:已经过关的、已经开着的、本来就要修的、停用的不动 */
        const mv = c.mods(f.user);
        for (const id of mods) {
          const m = mv.find((x) => x.id === id), def = c.cfg.mods.find((x) => x.id === id);
          if (!def || def.off || (m && (m.on || m.state === 'passed'))) continue;
          c.openMod(f.user, id); opened.push(id);
        }
        /* 有进行中(定稿)的计划:排进下一周;没有:留在「待补训」里 */
        const p = activePlan(d, f.user);
        if (p) { plan = p.id; week = fixWeek(weekNow(p.start, now), p.weeks); }
        d.prepare("UPDATE tr_fix SET status = 'open', zh = ?, en = ?, mods = ?, confirmed_by = ?, confirmed_at = ?, opened = ?, plan = ?, week = ? WHERE id = ?").run(zh, en, JSON.stringify(mods), me, now, JSON.stringify(opened), plan, week, f.id);
        /* 提醒:本人一条;带教人一条(带教人自己确认的就不用提醒他了) */
        const mentor = c.mentorOf(f.user);
        const put = d.prepare('INSERT OR IGNORE INTO tr_fix_note (fix, user, at) VALUES (?, ?, ?)');
        put.run(f.id, f.user, now);
        if (mentor && mentor !== me && mentor !== f.user) put.run(f.id, mentor, now);
        if (p) logPlan(d, p.id, me, now, 'fix',
          `加了补训：${zh}（第 ${week} 周；${f.title_zh}）${opened.length ? `；开了模块 ${opened.join('、')}` : ''}`,
          `Added a remedial item: ${en || zh} (week ${week}; ${f.title_en || f.title_zh})${opened.length ? `; opened ${opened.length > 1 ? 'modules' : 'module'} ${opened.join(', ')}` : ''}`);
      })();
      return { id: f.id, opened, plan, week };
    }
    if (op === 'fixSkip') {
      if (f.status !== 'suggest') throw locked('这条建议已经处理过了', 'This suggestion has already been handled');
      finish(d, f.id, 'skipped', 'manual', me, now, s(b.reason, 500));
      return { id: f.id };
    }
    if (f.status !== 'open') throw locked('这条补训已经结束了', 'This remedial item is already finished');
    if (op === 'fixSign') {
      if (f.recheck !== 'sign') throw bad('这条补训不是靠签核完成的', 'This remedial item is not completed by a sign-off');
      finish(d, f.id, 'done', 'sign', me, now, s(b.comment, 500));
      return { id: f.id };
    }
    if (op === 'fixClose') {
      const reason = s(b.reason, 500);
      if (reason.length < 2) throw bad('手动关掉要写原因', 'Give a reason for closing it manually');
      finish(d, f.id, 'closed', 'manual', me, now, reason);
      return { id: f.id };
    }
    /* fixPlace:排到现在那份计划(草稿或进行中)的某一周;week 空 = 放回「待补训」 */
    const p = openPlan(d, f.user);
    if (!p) throw locked('这个人现在没有个人计划', 'This person has no personal plan at the moment');
    if (b.week == null || b.week === '') { d.prepare('UPDATE tr_fix SET plan = NULL, week = NULL WHERE id = ?').run(f.id); return { id: f.id, week: null }; }
    const w = Math.round(Number(b.week));
    if (!Number.isInteger(w) || w < 1 || w > p.weeks) throw bad(`周数要在 1 – ${p.weeks} 之间`, `The week must be between 1 and ${p.weeks}`);
    d.prepare('UPDATE tr_fix SET plan = ?, week = ? WHERE id = ?').run(p.id, w, f.id);
    return { id: f.id, week: w };
  }

  /* —— 下面只有 PD / BD —— */
  needAdmin();
  if (op === 'fixRowSave') {
    const lens = { ...Object.fromEntries(Object.entries(c.cfg.rubrics).map(([k, r]) => [k, r.items.length])), behav: BEHAV_N } as Record<FixRubric, number>;
    const row = wrap(() => cleanFixRow(b.row, { modIds, lens, bizKeys: Object.keys(c.cfg.biz), rows: cfg.map }));
    savePart(d, 'map', cfg.map.some((r) => r.id === row.id) ? cfg.map.map((r) => (r.id === row.id ? row : r)) : [...cfg.map, row], me, now);
    return { id: row.id };
  }
  if (op === 'fixRowOff') {
    const id = s(b.id, 20);
    if (!cfg.map.some((r) => r.id === id)) throw bad('对应表里没有这一行', 'No such row in the table');
    savePart(d, 'map', cfg.map.map((r) => (r.id === id ? { ...r, off: b.off !== false } : r)), me, now);
    return { id };
  }
  if (op === 'behavSave') { savePart(d, 'behav', wrap(() => cleanBehav(b.value)), me, now); return { ok: true }; }
  if (op === 'behavScorers') {
    const all = c.userNames();
    const names = [...new Set((Array.isArray(b.names) ? b.names : []).map((x) => s(x, 60)).filter(Boolean))];
    const unknown = names.find((n) => !all.includes(n));
    if (unknown) throw bad(`没有这个账号（或已停用）：${unknown}`, `No such account (or it is disabled): ${unknown}`);
    savePart(d, 'scorers', names, me, now);
    return { ok: true };
  }
  throw bad('不认识的操作', 'Unknown action');
}

/* 账号改名:三张表里的名字、评分人名单一起改 */
export function rename095(d: Db, oldName: string, newName: string) {
  if (!hasTables(d)) return;
  for (const [t, cols] of [['tr_behav', ['user', 'by', 'first_by']], ['tr_fix', ['user', 'by', 'confirmed_by', 'done_by']], ['tr_fix_note', ['user']]] as [string, string[]][])
    for (const col of cols) d.prepare(`UPDATE ${t} SET ${col} = ? WHERE ${col} = ?`).run(newName, oldName);
  const r = d.prepare('SELECT value FROM tr_config WHERE key = ?').get(FIX_CFG_KEY) as { value: string } | undefined;
  const raw = j<Record<string, unknown>>(r?.value, {});
  if (Array.isArray(raw.scorers) && raw.scorers.includes(oldName)) {
    raw.scorers = raw.scorers.map((x) => (x === oldName ? newName : x));
    d.prepare('UPDATE tr_config SET value = ? WHERE key = ?').run(JSON.stringify(raw), FIX_CFG_KEY);
  }
}

/* 回退:删 3 张表、删掉设置那一行(调用的人先导出)。评估记录(tr_assess)、关卡、级别、个人计划的项(tr_plan_item)、
   确认补训时顺手开的模块(tr_mod_open,是 REQ-091 的数据)都不动。 */
export function rollback095(d: Db, apply: boolean): { counts: Record<string, number>; byStatus: Record<string, number>; cfgRow: boolean; opened: { user: string; mods: string[] }[] } {
  const counts: Record<string, number> = {};
  for (const t of TABLES_095) counts[t] = hasTable(d, t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1;
  const byStatus = hasTables(d) ? Object.fromEntries((d.prepare('SELECT status, COUNT(*) n FROM tr_fix GROUP BY status').all() as { status: string; n: number }[]).map((r) => [r.status, r.n])) : {};
  const opened = hasTables(d) ? (d.prepare("SELECT user, opened FROM tr_fix WHERE opened != '[]'").all() as { user: string; opened: string }[]).map((r) => ({ user: r.user, mods: j<string[]>(r.opened, []) })).filter((r) => r.mods.length) : [];
  const cfgRow = !!d.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(FIX_CFG_KEY);
  if (apply) d.transaction(() => {
    for (const t of TABLES_095) d.exec(`DROP TABLE IF EXISTS ${t}`);
    d.prepare('DELETE FROM tr_config WHERE key = ?').run(FIX_CFG_KEY);
  })();
  return { counts, byStatus, cfgRow, opened };
}
