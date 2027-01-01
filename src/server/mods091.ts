/* ===== REQ-091 · 模块库:存取、操作(权限在这里判)、升级时做的两件事 =====
   只加表、加配置,原来的表一行不改(课程清单里 7 个编号除外,见下面第 2 件,原值留底):
   - tr_config 里 key = 'mods' 的一行:管理模块库(PD / BD 保存了才有;没有 = 出厂的 M0 – M8)
   - tr_mod_open    给谁开了哪个模块(谁开的、什么时候;取消了记 off_at,不删行)
   - tr_mod_check   过关检查的每一次(ask 本人请检查 / pass 过关 / fail 没过;依据;谁、什么时候)
   - tr_mod_waive   出关前提「M0、M3、M5、M7 通过」对某个人算不算满足的每一次决定(met 算满足 / actual 按实际算;原因;谁、什么时候)
   实操任务(原必修模块 m1 – m3)的打分还在 tr_assess(key = mod.<id>),没有动。

   升级时(只做一次,meta 里记着):
   1. mig.req091.grand:升级那一刻已经通过原来 3 个必修模块的人,各记一条「算满足」(auto = 1)——
      出关考核的前提、解锁状态和升级前一样(JM 12/23:默认算满足,PD / FW 可以改)。
   2. mig.req091.courses:课程清单(tr_config 的 courses)里 7 门内置课程的编号 M1 – M6、PS 改成 S1 – S7;
      只改正好还是旧编号的,原来那一行的值存在 mig.req091.coursesPrev。课程的 id、课次、名单、点名、考核都不动。

   操作(POST /api/train):
   - modAsk    本人:「做完了,请检查」(可以贴链接)
   - modCheck  带教人(只对自己带的人)、PD / BD:过关 / 没过,必须写依据
   - modOpen / modClose  带教人(只对自己带的人)、PD / BD:开模块 / 取消(修过的不能取消)
   - modWaive  PD / BD:出关前提算满足 / 按实际算,必须写原因
   - modSave / modOff / modDel  PD / BD:改模块的文字和教材、新增(编号接着往下排)、停用、删除(有人修过的不能删)
   其他人 403。 */
import type Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { bad, deny, locked } from './trainErr';
import { DEFAULT_MODS, isCoreMod, nextModId, normMods, recodeCourses, type CheckResult, type MMod, type ModCheck, type ModOpen, type ModWaive, type PersonMods } from '@/lib/mods091';

type Db = Database.Database;
type Body = Record<string, unknown>;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const j = <T,>(v: string | undefined, f: T): T => { try { return v ? (JSON.parse(v) as T) : f; } catch { return f; } };

export const MODS_CFG_KEY = 'mods';
export const MIG_091_GRAND = 'mig.req091.grand';
export const MIG_091_COURSES = 'mig.req091.courses';
export const MIG_091_COURSES_PREV = 'mig.req091.coursesPrev';
export const OPS_091 = new Set(['modAsk', 'modCheck', 'modOpen', 'modClose', 'modWaive', 'modSave', 'modOff', 'modDel']);

export function ensure091(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS tr_mod_open (user TEXT NOT NULL, mod TEXT NOT NULL, by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, off_at INTEGER, off_by TEXT NOT NULL DEFAULT '', PRIMARY KEY (user, mod));
    CREATE TABLE IF NOT EXISTS tr_mod_check (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, mod TEXT NOT NULL, result TEXT NOT NULL, basis TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS tr_mod_check_user ON tr_mod_check(user);
    CREATE TABLE IF NOT EXISTS tr_mod_waive (id INTEGER PRIMARY KEY AUTOINCREMENT, user TEXT NOT NULL, mode TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', by TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, auto INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS tr_mod_waive_user ON tr_mod_waive(user);
  `);
}

/* 给一个人开一个模块(已经开着的不动;取消过的重新开)。「开模块」和 REQ-092 个人计划定稿时用的是同一个动作 */
export function openModFor(d: Db, who: string, mod: string, by: string, now: number) {
  d.prepare('INSERT INTO tr_mod_open (user, mod, by, at) VALUES (?, ?, ?, ?) ON CONFLICT(user, mod) DO UPDATE SET by = excluded.by, at = excluded.at, off_at = NULL, off_by = \'\' WHERE tr_mod_open.off_at IS NOT NULL')
    .run(who, mod, by, now);
}

/* ── 模块库 ── */
export function readMods(d: Db): MMod[] {
  const r = d.prepare('SELECT value FROM tr_config WHERE key = ?').get(MODS_CFG_KEY) as { value: string } | undefined;
  if (!r) return JSON.parse(JSON.stringify(DEFAULT_MODS)) as MMod[];
  const list = normMods(j<unknown>(r.value, []));
  return list.length ? list : (JSON.parse(JSON.stringify(DEFAULT_MODS)) as MMod[]);
}
function writeMods(d: Db, list: MMod[], by: string, now: number) {
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(MODS_CFG_KEY, JSON.stringify(normMods(list)), now, by);
}

/* ── 每个人 ── */
const rowCheck = (r: Record<string, unknown>): ModCheck => ({ id: r.id as number, user: r.user as string, mod: r.mod as string, result: r.result as CheckResult, basis: (r.basis as string) || '', by: (r.by as string) || '', at: r.at as number });
const rowWaive = (r: Record<string, unknown>): ModWaive & { id: number; user: string } => ({ id: r.id as number, user: r.user as string, mode: r.mode === 'met' ? 'met' : 'actual', reason: (r.reason as string) || '', by: (r.by as string) || '', at: r.at as number, auto: !!r.auto });
const hasTables = (d: Db) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tr_mod_check'").get();
export function loadMods(d: Db, user: string): PersonMods {
  if (!hasTables(d)) return { opens: [], checks: [], waive: null };
  const opens = (d.prepare('SELECT mod, by, at FROM tr_mod_open WHERE user = ? AND off_at IS NULL ORDER BY at').all(user) as ModOpen[]);
  const checks = (d.prepare('SELECT * FROM tr_mod_check WHERE user = ? ORDER BY at, id').all(user) as Record<string, unknown>[]).map(rowCheck);
  const w = d.prepare('SELECT * FROM tr_mod_waive WHERE user = ? ORDER BY at DESC, id DESC LIMIT 1').get(user) as Record<string, unknown> | undefined;
  return { opens, checks, waive: w ? (({ mode, reason, by, at, auto }) => ({ mode, reason, by, at, auto }))(rowWaive(w)) : null };
}
export const waiveLog = (d: Db, users?: Set<string>) => (d.prepare('SELECT * FROM tr_mod_waive ORDER BY at DESC, id DESC LIMIT 500').all() as Record<string, unknown>[]).map(rowWaive).filter((r) => !users || users.has(r.user));
/* 这个模块有没有人修过 / 开着(有 = 不能删,只能停用) */
export function modUsed(d: Db, mod: MMod): boolean {
  if (d.prepare('SELECT 1 FROM tr_mod_check WHERE mod = ? LIMIT 1').get(mod.id) || d.prepare('SELECT 1 FROM tr_mod_open WHERE mod = ? AND off_at IS NULL LIMIT 1').get(mod.id)) return true;   // 开了又取消、没留下记录的不算修过
  return !!mod.task && !!d.prepare('SELECT 1 FROM tr_assess WHERE key = ? LIMIT 1').get(`mod.${mod.task}`);
}

/* 用户改名:三张表跟着改(在 db.ts 改名的那个事务里调) */
export function rename091(d: Db, oldName: string, newName: string) {
  if (!hasTables(d)) return;
  d.prepare('UPDATE OR IGNORE tr_mod_open SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE tr_mod_open SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE tr_mod_open SET off_by = ? WHERE off_by = ?').run(newName, oldName);
  d.prepare('UPDATE tr_mod_check SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE tr_mod_check SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE tr_mod_waive SET user = ? WHERE user = ?').run(newName, oldName);
  d.prepare('UPDATE tr_mod_waive SET by = ? WHERE by = ?').run(newName, oldName);
}

/* ── 操作 ── */
export interface Ctx091 {
  me: { name: string; admin: boolean };
  canReview: (who: string) => boolean;       // PD / BD,或者是这个人的带教人
  inTraining: (who: string) => boolean;      // 「待我评估」里选得到的人(培训名单里、有新人期 / 带教人 / 业务路径)
  /* 这个人现在的模块状态(按最新的数据现算) */
  viewOf: (who: string) => { id: string; on: boolean; required: boolean; off: boolean; check: string; state: string; history: unknown[]; taskState: string; task: string; picked?: boolean; opened?: unknown }[];
}
export function act091(d: Db, c: Ctx091, op: string, b: Body, now: number): unknown {
  const needAdmin = () => { if (!c.me.admin) throw deny('只有 PD / BD 可以做这一步', 'Only PD / BD can do this'); };
  const mods = readMods(d);
  const modOf = (id: string) => { const x = mods.find((y) => y.id === id); if (!x) throw bad('没有这个模块', 'No such module'); return x; };
  switch (op) {
    /* —— 本人:做完了,请检查 —— */
    case 'modAsk': {
      const def = modOf(s(b.mod, 8));
      const v = c.viewOf(c.me.name).find((x) => x.id === def.id);
      if (!v?.on) throw locked('这个模块还没有开给你', 'This module has not been opened for you');   // 停用只是不再给新的人开:已经在修的人可以做完
      if (v.check === 'pass') throw bad('这个模块的过关检查已经过了', 'The check for this module is already passed');
      if (v.check === 'ask') throw bad('已经提交过了，等带教人检查', 'Already submitted — waiting for your mentor');
      d.prepare('INSERT INTO tr_mod_check (user, mod, result, basis, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(c.me.name, def.id, 'ask', s(b.note, 1000), c.me.name, now);
      return { ok: true };
    }
    /* —— 带教人 / PD / BD:过关检查 —— */
    case 'modCheck': {
      const who = s(b.user, 60);
      if (!c.canReview(who)) throw deny('只能给自己带的人做过关检查', 'You can only check people you mentor');
      const def = modOf(s(b.mod, 8));
      const result = b.result === 'pass' ? 'pass' : b.result === 'fail' ? 'fail' : null;
      if (!result) throw bad('请选「过关」或「没过」', 'Choose Passed or Not passed');
      const basis = s(b.basis, 1000);
      if (basis.length < 2) throw bad('要写一句依据（可以贴链接）', 'Write one line of evidence (a link is fine)');
      const v = c.viewOf(who).find((x) => x.id === def.id);
      if (!v?.on) throw locked('先给这个人开这个模块', 'Open this module for this person first');
      d.prepare('INSERT INTO tr_mod_check (user, mod, result, basis, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(who, def.id, result, basis, c.me.name, now);
      return { ok: true, result };
    }
    /* —— 带教人 / PD / BD:开模块 / 取消 —— */
    case 'modOpen': {
      const who = s(b.user, 60);
      if (!c.canReview(who)) throw deny('只能给自己带的人开模块', 'You can only open modules for people you mentor');
      const def = modOf(s(b.mod, 8));
      if (def.off) throw locked('这个模块已经停用', 'This module is switched off');
      if (!c.inTraining(who)) throw bad('这个人不在培训名单里', 'This person is not on the training list');
      const v = c.viewOf(who).find((x) => x.id === def.id);
      if (v?.required) throw bad('这个模块新人期的人本来就要修，不用开', 'Everyone in the induction takes this module already');
      openModFor(d, who, def.id, c.me.name, now);
      return { ok: true };
    }
    case 'modClose': {
      const who = s(b.user, 60);
      if (!c.canReview(who)) throw deny('只能改自己带的人的模块', 'You can only change modules for people you mentor');
      const def = modOf(s(b.mod, 8));
      const v = c.viewOf(who).find((x) => x.id === def.id);
      if (v?.picked && !v.opened) throw bad('这个模块是 PD / BD 在勾选表里开给所有工程师的，不是单独开给他的；要去掉请到「路径与评分表 › 工程师路径」页顶上的勾选表', 'This module is on for every engineer in the PM-content table, not opened for this person alone; to remove it, use the table at the top of Paths & rubrics › Engineer path');
      if (!v?.on || v.required) throw bad('这个模块不是开给他的', 'This module was not opened for this person');
      if (v.history.length || (v.task && v.taskState !== 'todo')) throw locked('已经修过了（有检查或打分记录），不能取消', 'Already started (there are check or score records) — it cannot be withdrawn');
      d.prepare('UPDATE tr_mod_open SET off_at = ?, off_by = ? WHERE user = ? AND mod = ? AND off_at IS NULL').run(now, c.me.name, who, def.id);
      return { ok: true };
    }
    /* —— PD / BD:出关前提「M0、M3、M5、M7 通过」算满足 / 按实际算 —— */
    case 'modWaive': {
      needAdmin();
      const who = s(b.user, 60);
      if (!c.inTraining(who)) throw bad('这个人不在培训名单里', 'This person is not on the training list');
      const mode = b.mode === 'met' ? 'met' : b.mode === 'actual' ? 'actual' : null;
      if (!mode) throw bad('请选「算满足」或「按实际算」', 'Choose Counted as met or By actual results');
      const reason = s(b.reason, 500);
      if (reason.length < 2) throw bad('要写原因', 'Give a reason');
      d.prepare('INSERT INTO tr_mod_waive (user, mode, reason, by, at, auto) VALUES (?, ?, ?, ?, ?, 0)').run(who, mode, reason, c.me.name, now);
      return { ok: true, mode };
    }
    /* —— PD / BD:模块库 —— */
    case 'modSave': {
      needAdmin();
      const x = (b.mod || {}) as Partial<MMod>;
      const id = s(x.id, 8);
      const zh = s(x.zh, 80), en = s(x.en, 120);
      if (!zh && !en) throw bad('模块名称不能空', 'The module needs a name');
      if (!s(x.passZh, 400) && !s(x.passEn, 400)) throw bad('过关标准不能空', 'The pass standard cannot be empty');
      const docs = [...new Set((Array.isArray(x.docs) ? x.docs : []).map((y) => s(y, 60)).filter(Boolean))].slice(0, 20);
      const known = new Set((d.prepare('SELECT id FROM kb_docs').all() as { id: string | number }[]).map((r) => String(r.id)));
      const missing = docs.filter((y) => !known.has(y));
      if (missing.length) throw bad('有的教材在知识库里找不到了，请重新选', 'Some reading no longer exists in the knowledge base — pick again');
      const next: MMod = { id, zh: zh || en, en: en || zh, outZh: s(x.outZh, 200), outEn: s(x.outEn, 200), passZh: s(x.passZh, 400), passEn: s(x.passEn, 400), noteZh: s(x.noteZh, 600), noteEn: s(x.noteEn, 600), docs, task: '' };
      if (!id) {
        if (mods.length >= 60) throw bad('模块太多了（最多 60 个）', 'Too many modules (60 at most)');
        next.id = nextModId(mods, (d.prepare('SELECT DISTINCT mod FROM tr_mod_check UNION SELECT DISTINCT mod FROM tr_mod_open').all() as { mod: string }[]).map((r) => r.mod));
        writeMods(d, [...mods, next], c.me.name, now);
        return { ok: true, id: next.id };
      }
      const old = modOf(id);
      writeMods(d, mods.map((y) => (y.id === id ? { ...next, task: old.task, ...(old.off ? { off: true } : {}) } : y)), c.me.name, now);
      return { ok: true, id };
    }
    case 'modOff': {
      needAdmin();
      const def = modOf(s(b.mod, 8));
      const off = !!b.off;
      if (off && isCoreMod(def.id)) throw locked('这个模块是出关考核的前提，不能停用', 'This module is an exit-assessment prerequisite and cannot be switched off');
      writeMods(d, mods.map((y) => (y.id === def.id ? { ...y, off: off || undefined } : y)), c.me.name, now);
      return { ok: true, off };
    }
    case 'modDel': {
      needAdmin();
      const def = modOf(s(b.mod, 8));
      if (isCoreMod(def.id)) throw locked('这个模块是出关考核的前提，不能删', 'This module is an exit-assessment prerequisite and cannot be deleted');
      if (modUsed(d, def)) throw locked('有人修过或正在修这个模块，不能删，只能停用', 'Someone has taken or is taking this module — it can only be switched off, not deleted');
      writeMods(d, mods.filter((y) => y.id !== def.id), c.me.name, now);
      return { ok: true };
    }
    default: throw bad('不认识的操作', 'Unknown action');
  }
}

/* ── 升级时做的两件事(各只做一次) ── */
const metaGet = (d: Db, k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value;
const metaPut = (d: Db, k: string, v: string) => d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(k, v);
const stampOf = (now: number) => { const t = new Date(now), p = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}`; };

/* 升级那一刻已经通过原来全部必修模块的人(按旧规则:每个模块至少有一条 passed)*/
export function grandfathered(d: Db, taskIds: string[]): string[] {
  if (!taskIds.length) return [];
  const rows = d.prepare("SELECT user, key FROM tr_assess WHERE key LIKE 'mod.%' AND status = 'passed' GROUP BY user, key").all() as { user: string; key: string }[];
  const by = new Map<string, Set<string>>();
  for (const r of rows) (by.get(r.user) || by.set(r.user, new Set()).get(r.user)!).add(r.key.slice(4));
  return [...by.entries()].filter(([, set]) => taskIds.every((t) => set.has(t))).map(([u]) => u).sort();
}
/* 知识库文档、情境卡里还写着旧的课程编号 / 「6 个月课程」的地方。只列出来给 PD / BD 自己改 —— 人写的内容不替他改(只读)。 */
const OLD_REF = /(?:\bM[1-6]\s*[·:：、\-—]?\s*(?:3ds|Max|彩平|SU\b|建模|实体模型|AI\b|mood|SOP|checklist|课程|课\b))|6\s*个月课程|6-month (?:course|curriculum)|\bPS\s*后期/i;
export function oldCodeMentions(d: Db): { where: string; id: string; title: string; hit: string }[] {
  const out: { where: string; id: string; title: string; hit: string }[] = [];
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const cut = (text: string) => { const m = OLD_REF.exec(text); return m ? text.slice(Math.max(0, m.index - 12), m.index + m[0].length + 18).replace(/\s+/g, ' ') : ''; };
  try {
    if (has('kb_docs')) for (const r of d.prepare('SELECT id, title, title_en, body FROM kb_docs').all() as { id: string; title: string; title_en: string; body: string }[]) {
      const hit = cut(`${r.title}\n${r.title_en}\n${r.body}`);
      if (hit) out.push({ where: '知识库文档', id: r.id, title: r.title, hit });
    }
    if (has('coach_cards')) for (const r of d.prepare('SELECT id, seq, situation, explain, plan_a, plan_b, situation_en, explain_en, plan_a_en, plan_b_en FROM coach_cards').all() as Record<string, string | number>[]) {
      const hit = cut(['situation', 'explain', 'plan_a', 'plan_b', 'situation_en', 'explain_en', 'plan_a_en', 'plan_b_en'].map((k) => String(r[k] || '')).join('\n'));
      if (hit) out.push({ where: '情境卡', id: String(r.id), title: `#${r.seq} ${String(r.situation).slice(0, 24)}`, hit });
    }
  } catch { /* 表结构对不上就不列,不影响升级 */ }
  return out;
}
export function migrate091(d: Db, dataDir: string, taskIds: string[], now: number): { grand: string[] | null; courses: { id: string; from: string; to: string }[] | null } {
  const out: { grand: string[] | null; courses: { id: string; from: string; to: string }[] | null } = { grand: null, courses: null };
  const lines: string[] = [];
  d.transaction(() => {
    if (!metaGet(d, MIG_091_GRAND)) {
      const names = grandfathered(d, taskIds);
      const ins = d.prepare('INSERT INTO tr_mod_waive (user, mode, reason, by, at, auto) VALUES (?, ?, ?, ?, ?, 1)');
      for (const n of names) ins.run(n, 'met', '升级前已通过原来的 3 个必修模块 / Passed the 3 former compulsory modules before the upgrade', '系统 System', now);
      metaPut(d, MIG_091_GRAND, JSON.stringify({ at: now, names }));
      out.grand = names;
      lines.push('## 1. 出关前提「M0、M3、M5、M7 通过」默认算满足的人', '',
        names.length ? `升级前已经通过原来 3 个必修模块的 ${names.length} 人，各记了一条「算满足」（出关考核的前提和升级前一样）：${names.join('、')}。` : '升级前没有人通过全部 3 个必修模块，没有要记的。',
        'PD / BD 可以在「待我评估」里选中这个人，在「出关考核」那一块 4 条前提的下面，把这一条改成「按实际算」（要写原因，每次留记录）。', '');
    }
    if (!metaGet(d, MIG_091_COURSES)) {
      const r = d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string } | undefined;
      const list = j<{ id: string; code: string }[]>(r?.value, []);
      const { list: next, changed } = recodeCourses(Array.isArray(list) ? list : [], 'to');
      if (r && changed.length) {
        metaPut(d, MIG_091_COURSES_PREV, r.value);
        d.prepare("UPDATE tr_config SET value = ? WHERE key = 'courses'").run(JSON.stringify(next));
      }
      metaPut(d, MIG_091_COURSES, JSON.stringify({ at: now, changed }));
      out.courses = changed;
      lines.push('## 2. 技能模块的编号（原「6 个月课程」）', '',
        changed.length ? `课程清单里 ${changed.length} 门的编号改了：${changed.map((x) => `${x.from} → ${x.to}`).join('、')}。课次、学员名单、点名、考核记录都没有动。原来那一行的值存在 meta 的 ${MIG_091_COURSES_PREV}。` : '课程清单里没有要改的编号（已经是新的，或者这几门的编号被改过）。', '');
    }
  })();
  if (lines.length) {
    const old = oldCodeMentions(d);
    lines.push('## 3. 还写着旧编号的地方（只列出来，没有改）', '',
      old.length ? '下面这些是人写的内容，里面还有旧的课程编号（M1 – M6、PS）或「6 个月课程」。平台不替人改，请 PD / BD 打开看一下，要改的手动改成 S1 – S7 / 技能模块：' : '知识库文档、情境卡里没有找到旧的课程编号（M1 – M6、PS）或「6 个月课程」。',
      ...(old.length ? ['', '| 在哪 | 标题 | 写着 |', '|---|---|---|', ...old.slice(0, 200).map((x) => `| ${x.where} | ${x.title.replace(/\|/g, '/')} | …${x.hit.replace(/\|/g, '/')}… |`)] : []), '',
      '注意：项目里的交接会议也叫 M1 / M2 / M3（Sales → PM 交接会、启动会、细节会），那是另一样东西，没有改。', '');
    try {
      const dir = path.join(dataDir, 'migrations');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `091-modules-${stampOf(now)}.md`), ['# REQ-091 模块库 · 升级时做的事', '', `时间：${new Date(now).toISOString()}`, '', ...lines, '回退：`scripts\\req091-rollback.bat`（先备份）。', ''].join('\n'));
    } catch { /* 报告写不出来不影响升级 */ }
  }
  return out;
}

/* 回退(scripts/req091-rollback 用):课程编号改回去;去掉模块库的配置;三张新表由脚本导出后删掉 */
export function rollback091(d: Db, apply: boolean): { courses: { id: string; from: string; to: string }[]; modsRow: boolean; counts: Record<string, number>; marks: string[] } {
  const r = d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string } | undefined;
  const { list: next, changed } = recodeCourses(j<{ id: string; code: string }[]>(r?.value, []), 'from');
  const modsRow = !!d.prepare('SELECT 1 FROM tr_config WHERE key = ?').get(MODS_CFG_KEY);
  const counts: Record<string, number> = {};
  for (const t of ['tr_mod_open', 'tr_mod_check', 'tr_mod_waive']) counts[t] = d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1;
  const marks = [MIG_091_GRAND, MIG_091_COURSES, MIG_091_COURSES_PREV].filter((k) => metaGet(d, k) != null);
  if (apply) {
    d.transaction(() => {
      if (r && changed.length) d.prepare("UPDATE tr_config SET value = ? WHERE key = 'courses'").run(JSON.stringify(next));
      d.prepare('DELETE FROM tr_config WHERE key = ?').run(MODS_CFG_KEY);
      for (const t of ['tr_mod_open', 'tr_mod_check', 'tr_mod_waive']) d.exec(`DROP TABLE IF EXISTS ${t}`);
      for (const k of marks) d.prepare('DELETE FROM meta WHERE key = ?').run(k);
    })();
  }
  return { courses: changed, modsRow, counts, marks };
}
