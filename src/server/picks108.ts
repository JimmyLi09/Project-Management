/* ===== REQ-108 ·「PM 的内容,工程师要不要做」勾选表 —— 库、权限、操作 =====
   只加 1 张表、1 行配置(只用传进来的库,不 import db.ts):
   - ep_pick_log        每次改动记一行:哪一项、开还是关、谁、哪天
   - tr_config.engpicks 只存和出厂不一样的那几项;没改过 = 没有这一行(出厂:只开「关 1 · SOP 基础认知」「M0」)
   这张表对所有工程师一样;勾上以后的效果在各自的模块里(viewOf / 管理行为 / 每周带教 / 团队培训 / 个人计划 / 入职定级),
   这里给它们一个读法:picksOf(整张表)、pickFlag(单看一项开没开)。
   **不删任何记录**:去掉一项的勾,做过的记录都留在原来的表里(评估记录里看得到),只是不再显示、不再要求;再勾上,之前做过的算数。
   权限:只有 PD / BD(含 FW)能看、能改这张表(别人接口 403、大包里也不下发);
         每个工程师自己那几项的状态(v.picks)跟着他的路径走 —— 本人、带教人、PD / BD 看得到。 */
import type Database from 'better-sqlite3';
import { bad, deny } from './trainErr';
import { getPositions, trainUsers } from './trainStore';
import { isEngLevel } from '@/lib/pos085';
import type { TrainConfig } from '@/lib/train';
import { PICKS_KEY, PICK_CASE, PICK_PROBE, normPicks, pickIsOn, pickItems, picksOn, setPick, type PickItem, type PickLog, type PickPlace, type PickStore, type PickTable } from '@/lib/picks108';

type Db = Database.Database;
type Body = Record<string, unknown>;
export const TABLES_108 = ['ep_pick_log'] as const;
const LOG_SHOWN = 30;

export function ensure108(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS ep_pick_log (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, zh TEXT NOT NULL DEFAULT '', en TEXT NOT NULL DEFAULT '',
      "on" INTEGER NOT NULL, at INTEGER NOT NULL, by TEXT NOT NULL DEFAULT '');
  `);
}
const parse = <T,>(v: string | null | undefined, dflt: T): T => { try { return v ? (JSON.parse(v) as T) : dflt; } catch { return dflt; } };
const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const cfgRow = (d: Db) => (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(PICKS_KEY) as { value: string } | undefined)?.value ?? null;

/* ── 读 ── */
export interface Picks { items: PickItem[]; store: PickStore; on: Set<string> }
export function picksOf(d: Db, cfg: Pick<TrainConfig, 'mods' | 'courses'>): Picks {
  const items = pickItems(cfg);
  const store = normPicks(parse<unknown>(cfgRow(d), null), items);
  return { items, store, on: picksOn(store, items) };
}
/* 单看一项(出厂是「关」的那几项:管理行为、出关考核、技能模块、每周带教、团队培训、定级的两步)—— 不用先读整份培训配置 */
export type PickFlag = 'behav' | 'exit' | 'skill' | 'coach' | 'team' | 'place.probe' | 'place.case';
export const pickFlag = (d: Db, key: PickFlag): boolean => hasTable(d, 'tr_config') && parse<Record<string, unknown>>(cfgRow(d), {})?.[key] === true;

/* 关 E0 里 PM 的那两步(SOP 基础摸底测验、管理案例题)这个人有没有、做到哪了。记录就是 REQ-093 那几张表里的(同一份题、同一套打分)。
   有这一步 = 这一项勾着,而且他做过 / 被跳过(换到工程师线以前做的也算)、或者还没定级。已经定完级的人不受后来勾上的影响(null = 没有这一步) */
export function engE0(d: Db, user: string, on: Set<string>, placed: boolean): PickPlace {
  if (!hasTable(d, 'tr_probe') || !hasTable(d, 'tr_case_ans') || !hasTable(d, 'tr_place_skip')) return { probe: null, case: null };
  const skip = new Set((d.prepare('SELECT step FROM tr_place_skip WHERE user = ?').all(user) as { step: string }[]).map((r) => r.step));
  const probed = !!d.prepare('SELECT 1 FROM tr_probe WHERE user = ?').get(user);
  const ans = d.prepare("SELECT submitted_at, scores FROM tr_case_ans WHERE user = ? AND kind = 'entry' ORDER BY id DESC LIMIT 1").get(user) as { submitted_at: number | null; scores: string | null } | undefined;
  const sent = !!ans && ans.submitted_at != null;
  /* 没勾的那一步不显示(做过 / 跳过的记录不删,在成长档案的「评估记录」里;重新勾上直接算数,文档 2.3)。
     勾着的:做过 / 跳过 → 照样显示;没做 → 还没定级的要做,已经定完级的不再加 */
  return {
    probe: !on.has(PICK_PROBE) ? null : probed ? 'done' : skip.has('probe') ? 'skipped' : !placed ? 'todo' : null,
    case: !on.has(PICK_CASE) ? null : sent && ans!.scores ? 'done' : sent ? 'doing' : skip.has('case') ? 'skipped' : ans ? 'doing' : !placed ? 'todo' : null,
  };
}

function write(d: Db, store: PickStore, by: string, now: number) {
  if (!Object.keys(store).length) { d.prepare('DELETE FROM tr_config WHERE key = ?').run(PICKS_KEY); return; }
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(PICKS_KEY, JSON.stringify(store), now, by);
}
const addLog = (d: Db, it: PickItem, on: boolean, by: string, now: number) =>
  d.prepare('INSERT INTO ep_pick_log (key, zh, en, "on", at, by) VALUES (?, ?, ?, ?, ?, ?)').run(it.key, it.zh, it.en, on ? 1 : 0, now, by);
export function pickLog(d: Db, limit = LOG_SHOWN): PickLog[] {
  if (!hasTable(d, 'ep_pick_log')) return [];
  return (d.prepare('SELECT id, key, zh, en, "on" AS state, at, by FROM ep_pick_log ORDER BY id DESC LIMIT ?').all(limit) as { id: number; key: string; zh: string; en: string; state: number; at: number; by: string }[])
    .map((r) => ({ id: r.id, key: r.key, zh: r.zh, en: r.en, on: !!r.state, at: r.at, by: r.by }));
}

/* ── 操作(只有 PD / BD)── */
export const OPS_108 = new Set(['pickSet', 'pickReset']);
export function act108(d: Db, me: { name: string; admin: boolean }, cfg: Pick<TrainConfig, 'mods' | 'courses'>, op: string, b: Body, now: number): unknown {
  if (!me.admin) throw deny('只有 PD / BD 可以改这张勾选表', 'Only PD / BD can change this table');
  const p = picksOf(d, cfg);
  if (op === 'pickSet') {
    const it = p.items.find((x) => x.key === String(b.key ?? ''));
    if (!it) throw bad('勾选表里没有这一项', 'There is no such item in the table');
    if (typeof b.on !== 'boolean') throw bad('要说明是开还是关', 'Say whether the item is on or off');
    if (pickIsOn(p.store, it) === b.on) return { ok: true, changed: 0 };
    d.transaction(() => { write(d, setPick(p.store, it, b.on as boolean), me.name, now); addLog(d, it, b.on as boolean, me.name, now); })();
    return { ok: true, changed: 1 };
  }
  if (op === 'pickReset') {   // 回到出厂:只开「关 1 · SOP 基础认知」「M0」。每一项改动各记一行
    const diff = p.items.filter((it) => pickIsOn(p.store, it) !== it.def);
    d.transaction(() => { for (const it of diff) addLog(d, it, it.def, me.name, now); write(d, {}, me.name, now); })();
    return { ok: true, changed: diff.length };
  }
  throw bad('不认识的操作', 'Unknown action');
}

/* ── 给页面的(只给 PD / BD;别人 = null,大包里没有这一块)── */
export function table108(d: Db, me: { admin: boolean }, cfg: Pick<TrainConfig, 'mods' | 'courses'>): PickTable | null {
  if (!me.admin) return null;
  const p = picksOf(d, cfg);
  const positions = getPositions(d);
  return {
    items: p.items.map((it) => ({ ...it, on: p.on.has(it.key) })),
    log: pickLog(d),
    nOn: p.on.size,
    engineers: trainUsers(d).filter((u) => !u.deleted && !u.disabled && isEngLevel(positions, u.pmLevel)).length,
  };
}

/* 用户改名:改动记录里的名字跟着改。在 db.ts 改名的那个事务里调 */
export function rename108(d: Db, oldName: string, newName: string) {
  if (hasTable(d, 'ep_pick_log')) d.prepare('UPDATE ep_pick_log SET by = ? WHERE by = ?').run(newName, oldName);
}

/* ── 回退(scripts/req108-rollback.ts 用)──
   REQ-108 只加了 1 张表(改动记录)、1 行配置(改过才有)。回退 = 导出以后删掉它们;别的表一个字不动。
   **改过勾选表时默认停下**(删了就回到出厂的两项,改动记录也没有了),列出现在和出厂不一样的那几项;带 force 才删(JSON 里有一份)。
   回退不动的:工程师照着勾选表做过的 PM 内容(关 1、业务的「了解」、管理模块、出关考核、摸底 / 案例题、管理行为分、每周带教、团队培训)
   —— 都记在 PM 原来的表里,旧版本本来就认(在「PM 路径上的历史记录」里看得到)。 */
export interface Rollback108 {
  tables: { name: string; rows: number }[];
  cfg: string | null;
  changed: { key: string; on: boolean }[];   // 现在和出厂不一样的
  blocked: boolean; ran: boolean;
  dump: Record<string, unknown[]>;
}
export function rollback108(d: Db, o: { apply: boolean; force?: boolean }): Rollback108 {
  const has = new Set((d.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
  const mine = TABLES_108.filter((t) => has.has(t));
  const dump: Record<string, unknown[]> = Object.fromEntries(mine.map((t) => [t, d.prepare(`SELECT * FROM ${t}`).all()]));
  const cfg = has.has('tr_config') ? cfgRow(d) : null;
  const changed = Object.entries(parse<Record<string, unknown>>(cfg, {}) || {}).filter(([, v]) => typeof v === 'boolean').map(([key, v]) => ({ key, on: v as boolean }));
  const out: Rollback108 = {
    tables: mine.map((t) => ({ name: t, rows: dump[t].length })), cfg, changed,
    blocked: (changed.length > 0 || mine.some((t) => dump[t].length > 0)) && !o.force,
    ran: mine.length > 0 || cfg != null, dump,
  };
  if (!o.apply || out.blocked || !out.ran) return out;
  d.transaction(() => {
    for (const t of mine) d.exec(`DROP TABLE ${t}`);
    if (cfg != null) d.prepare('DELETE FROM tr_config WHERE key = ?').run(PICKS_KEY);
  })();
  return out;
}
