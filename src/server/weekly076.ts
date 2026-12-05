/* ===== REQ-076 · 周报草稿的表、生成、确认、规则(只用传进来的库,不 import db.ts,避免互相 import)=====
   新表 weekly_drafts:一个项目一周一行(UNIQUE (project_id, week) —— 重复启动 / 重复访问也不会生成第二份)。
     draft = 系统写的 6 栏(中英两套,JSON);确认时记 confirmed_at / confirmed_by、写进 p.update 的那 6 栏(final)、哪几栏改过(changed)。
     没确认、下一周又生成了 → 这一行留着(就是「上周未确认」的记录),草稿不写进 p.update。
   app_settings:rules076(生成日 / 时间、PD 从周几起看到「未经 PM 确认」、几天没有进展算)、req076Since(上线时间)。
   p.update 的字段不变,只有 PM(或后备 PM、PD / BD)点「确认」才写进去。 */
import type Database from 'better-sqlite3';
import type { Project } from '@/lib/types';
import { isFull, type Identity } from '@/lib/permissions';
import {
  DEFAULT_WEEKLY_RULES, WEEKLY_FIELDS, buildDraft, canDraft, changedFields, idleInfo, idleWhat, leadOf, needsWeekly, pdFrom, toUpdateText,
  validateWeeklyRules, weekOf, type Draft, type DraftCtx, type WField, type WeeklyRules,
} from '@/lib/weekly076';

type Db = Database.Database;
export const RULES_KEY_076 = 'rules076';
export const SINCE_KEY_076 = 'req076Since';

export function ensure076(d: Db) {
  d.exec(`CREATE TABLE IF NOT EXISTS weekly_drafts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    week TEXT NOT NULL,
    pm TEXT NOT NULL DEFAULT '',
    draft TEXT NOT NULL,
    generated_at INTEGER NOT NULL,
    confirmed_at INTEGER,
    confirmed_by TEXT,
    final TEXT,
    changed TEXT NOT NULL DEFAULT '[]',
    UNIQUE (project_id, week)
  )`);
}
const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
const putSetting = (d: Db, key: string, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
export function markSince076(d: Db, now: number) { if (!setting(d, SINCE_KEY_076)) putSetting(d, SINCE_KEY_076, String(now)); }
export const since076 = (d: Db): number => Number(setting(d, SINCE_KEY_076)) || 0;
export function getWeeklyRules(d: Db): WeeklyRules {
  const raw = setting(d, RULES_KEY_076);
  if (!raw) return DEFAULT_WEEKLY_RULES;
  try { const v = validateWeeklyRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_WEEKLY_RULES;
}
export const saveWeeklyRules = (d: Db, r: WeeklyRules) => putSetting(d, RULES_KEY_076, JSON.stringify(r));

export interface DraftRow { id: number; project_id: string; week: string; pm: string; draft: string; generated_at: number; confirmed_at: number | null; confirmed_by: string | null; final: string | null; changed: string }
const parse = <T,>(s: string | null, fb: T): T => { try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; } };
export const rowDraft = (r: DraftRow): Draft => parse<Draft>(r.draft, { zh: {}, en: {} } as Draft);
export const rowChanged = (r: DraftRow): WField[] => parse<WField[]>(r.changed, []);
export const draftOf = (d: Db, pid: string, week: string) => d.prepare('SELECT * FROM weekly_drafts WHERE project_id = ? AND week = ?').get(pid, week) as DraftRow | undefined;

/* 生成这一周的草稿:进行中的项目里还没有这一周那一行的,写一行(INSERT OR IGNORE:并发 / 重复启动也只有一份) */
export function generateWeek(d: Db, projects: Project[], ctx: Omit<DraftCtx, 'rules'>): { week: string; made: number } {
  const rules = getWeeklyRules(d);
  const wk = weekOf(ctx.now, rules);
  const ins = d.prepare('INSERT OR IGNORE INTO weekly_drafts (project_id, week, pm, draft, generated_at) VALUES (?, ?, ?, ?, ?)');
  const have = new Set((d.prepare('SELECT project_id FROM weekly_drafts WHERE week = ?').all(wk.key) as { project_id: string }[]).map((r) => r.project_id));
  const s076 = since076(d);
  let made = 0;
  d.transaction(() => {
    for (const p of projects) {
      if (have.has(p.id) || !needsWeekly(p)) continue;
      /* 每个项目单独 try:一个项目出错只记日志(写项目名)、跳过它,别的项目照常生成 ——
         以前一个项目抛错,整个事务回滚,所有项目都没有草稿。出错的项目下次(5 分钟后)再试 */
      try {
        const draft = buildDraft(p, { ...ctx, rules, since076: s076 });
        made += ins.run(p.id, wk.key, leadOf(p), JSON.stringify(draft), ctx.now).changes;
      } catch (e) {
        console.warn(`[REQ-076] 生成周报草稿失败:项目「${p.name}」(${p.id}),这个项目跳过,别的项目照常生成:`, e);
      }
    }
  })();
  return { week: wk.key, made };
}

/* 最近一次确认的时间:确认过的周报里最晚的;上线之前没有确认这回事 —— 上线前改过的周报(p.update.at)也算 */
export function lastConfirm(d: Db, p: Project, since: number): number | null {
  const r = d.prepare('SELECT MAX(confirmed_at) t FROM weekly_drafts WHERE project_id = ? AND confirmed_at IS NOT NULL').get(p.id) as { t: number | null };
  const pre = p.update?.at && since && p.update.at < since ? p.update.at : 0;
  const t = Math.max(r?.t || 0, pre);
  return t || null;
}

export type WeekStatus = 'confirmed' | 'pending' | 'unconfirmed' | 'none';
export interface WeekItem {
  pid: string; status: WeekStatus; lastConfirm: number | null; confirmedBy: string; changed: WField[];
  draft?: Draft; canConfirm: boolean;
}
/* 已确认以后又直接改了 p.update(editUpdate):「改过的栏」跟着更新(按现在的 p.update 和草稿比) */
function refreshChanged(d: Db, row: DraftRow, p: Project): WField[] {
  if (!row.confirmed_at || !p.update?.at || p.update.at <= row.confirmed_at) return rowChanged(row);
  const cur = Object.fromEntries(WEEKLY_FIELDS.map((f) => [f, String((p.update as unknown as Record<string, string>)[f] ?? '')])) as Record<WField, string>;
  const ch = changedFields(rowDraft(row), cur);
  if (JSON.stringify(ch) !== row.changed) d.prepare('UPDATE weekly_drafts SET changed = ? WHERE id = ?').run(JSON.stringify(ch), row.id);
  return ch;
}
export function weekItems(d: Db, me: Identity, projects: Project[], now: number): { rules: WeeklyRules; week: { key: string; start: number; end: number; pdFrom: number }; items: WeekItem[] } {
  const rules = getWeeklyRules(d);
  const wk = weekOf(now, rules);
  const pf = pdFrom(wk, rules);
  const since = since076(d);
  const items: WeekItem[] = projects.map((p) => {
    if (!needsWeekly(p)) return { pid: p.id, status: 'none', lastConfirm: null, confirmedBy: '', changed: [], canConfirm: false };
    const row = draftOf(d, p.id, wk.key);
    const lc = lastConfirm(d, p, since);
    const mine = canDraft(me, p);
    const confirmed = !!row?.confirmed_at || (!!lc && lc >= wk.start);
    return {
      pid: p.id,
      status: confirmed ? 'confirmed' : now < pf ? 'pending' : 'unconfirmed',
      lastConfirm: lc, confirmedBy: row?.confirmed_by || (confirmed ? p.update?.by || '' : ''),
      changed: row ? refreshChanged(d, row, p) : [],
      /* 草稿只给负责 PM、后备 PM、PD / BD */
      ...(row && mine ? { draft: rowDraft(row) } : {}),
      canConfirm: mine && !!row,
    };
  });
  return { rules, week: { ...wk, pdFrom: pf }, items };
}
/* 本月 PM 改得最多的栏(只给 PD / BD) */
export function monthChanged(d: Db, now: number): Record<WField, number> {
  const t = new Date(now), from = new Date(t.getFullYear(), t.getMonth(), 1).getTime();
  const out = Object.fromEntries(WEEKLY_FIELDS.map((f) => [f, 0])) as Record<WField, number>;
  for (const r of d.prepare('SELECT changed FROM weekly_drafts WHERE confirmed_at IS NOT NULL AND confirmed_at >= ?').all(from) as { changed: string }[]) {
    for (const f of parse<WField[]>(r.changed, [])) if (f in out) out[f]++;
  }
  return out;
}
/* 两周没有进展:PD / BD 看所有进行中的项目,PM 只看自己负责 / 后备的;其他人没有 */
export function idleList(me: Identity, projects: Project[], now: number, rules: WeeklyRules, golive = 0) {
  const out: { pid: string; name: string; lead: string; backup: string; days: number; since: number; whatZh: string; whatEn: string }[] = [];
  for (const p of projects) {
    if (!isFull(me) && leadOf(p) !== me.name && !(p.owners || []).includes(me.name) && p.backupPm !== me.name) continue;
    if (!isFull(me) && me.role !== 'pm' && me.role !== 'member') continue;
    const x = idleInfo(p, now, rules, golive);
    if (!x?.idle) continue;
    out.push({ pid: p.id, name: p.name, lead: leadOf(p), backup: p.backupPm || '', days: x.days, since: x.since, whatZh: idleWhat(x.entry, 'zh', x.src), whatEn: idleWhat(x.entry, 'en', x.src) });
  }
  return out.sort((a, b) => b.days - a.days);
}

export class WeeklyError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
/* 确认:6 栏写进 p.update(by = 确认的人、at = 现在),记下哪几栏改过。返回要保存的项目(调用方负责存库 + 写日志) */
export function confirmWeek(d: Db, me: Identity, p: Project, fields: Record<string, unknown>, now: number): { changed: WField[]; week: string } {
  if (!canDraft(me, p)) throw new WeeklyError('只有负责 PM、后备 PM、PD / BD 能确认周报 / Only the lead PM, backup PM or PD / BD can confirm', 403);
  if (!needsWeekly(p)) throw new WeeklyError('这个项目不需要周报 / This project does not need a weekly update', 400);
  const rules = getWeeklyRules(d);
  const wk = weekOf(now, rules);
  const row = draftOf(d, p.id, wk.key);
  if (!row) throw new WeeklyError('这一周的草稿还没生成,刷新一下 / This week’s draft is not ready — refresh', 409);
  const clean: Record<WField, string> = {} as Record<WField, string>;
  for (const f of WEEKLY_FIELDS) {
    const v = fields[f];
    if (typeof v !== 'string') throw new WeeklyError('6 栏都要有 / All six fields are required', 400);
    clean[f] = v.replace(/\r/g, '').slice(0, 4000);
  }
  const changed = changedFields(rowDraft(row), clean);
  p.update = p.update || ({} as Project['update']);
  for (const f of WEEKLY_FIELDS) (p.update as unknown as Record<string, string>)[f] = toUpdateText(clean[f]);
  p.update.by = me.name;
  p.update.at = now;
  d.prepare('UPDATE weekly_drafts SET confirmed_at = ?, confirmed_by = ?, final = ?, changed = ? WHERE id = ?')
    .run(now, me.name, JSON.stringify(clean), JSON.stringify(changed), row.id);
  return { changed, week: wk.key };
}
export function rename076(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE weekly_drafts SET pm = ? WHERE pm = ?').run(newName, oldName);
  d.prepare('UPDATE weekly_drafts SET confirmed_by = ? WHERE confirmed_by = ?').run(newName, oldName);
}
