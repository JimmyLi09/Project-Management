/* ===== REQ-094 · 每关并排的管理模块 / 1 对 1 提问 / 案例;晋级路线每级 4 段说明:读写 + 操作(权限在这里判) =====
   只用传进来的库(不 import db.ts)。不建表、不加字段:两样内容各是 tr_config 里的一行(key = side / posinfo),
   PD / BD 第一次保存时才写;没有这一行 = 全部按出厂值(lib/ladder094.ts)。旧代码不认识这两个 key,不读也不动。
   权限:保存 —— 只有 PD / BD(含 FW);其他人接口 403。看 —— 由 train062.ts 的 bundle 定(参考方案只给带教人、评审人、PD / BD)。 */
import type Database from 'better-sqlite3';
import { bad, deny } from './trainErr';
import {
  NODE_SECS, WATCH_SEC_094, cleanPosText, cleanSideStage, isSideStage, kbNodesOf, normPosStore, normSideStore,
  type KbNodes, type PosTextStore, type SideStore,
} from '@/lib/ladder094';

type Db = Database.Database;
type Body = Record<string, unknown>;
export const SIDE_CFG_KEY = 'side';
export const POSINFO_CFG_KEY = 'posinfo';
export const CFG_KEYS_094 = [SIDE_CFG_KEY, POSINFO_CFG_KEY];
export const OPS_094 = new Set(['sideSave', 'sideReset', 'posInfoSave', 'posInfoReset']);

const j = <T,>(s: string | undefined, fb: T): T => { try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; } };
const row = (d: Db, key: string) => (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(key) as { value: string } | undefined)?.value;
const put = (d: Db, key: string, value: unknown, by: string, now: number) =>
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(key, JSON.stringify(value), now, by);

export const readSide = (d: Db): SideStore => normSideStore(j<unknown>(row(d, SIDE_CFG_KEY), {}));
export const readPosInfo = (d: Db): PosTextStore => normPosStore(j<unknown>(row(d, POSINFO_CFG_KEY), {}));

/* 知识库里每个业务的「关键节点」(B、D)和「特别要注意」(W):每次现读,不另存 */
export function kbNodes(d: Db, bizKeys: string[]): Record<string, KbNodes> {
  const cols = (d.prepare('PRAGMA table_info(kb_docs)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('biz') || !cols.includes('sec')) return kbNodesOf([], bizKeys);
  const en = cols.includes('title_en') ? 'title_en' : "''";
  const rows = d.prepare(`SELECT id, title, ${en} AS titleEn, biz, sec FROM kb_docs WHERE biz IS NOT NULL AND sec IN (${[...NODE_SECS, WATCH_SEC_094].map(() => '?').join(',')}) ORDER BY created_at, id`)
    .all(...NODE_SECS, WATCH_SEC_094) as { id: string; title: string; titleEn: string | null; biz: string; sec: string }[];
  return kbNodesOf(rows.map((r) => ({ ...r, titleEn: r.titleEn || '' })), bizKeys);
}

export interface Ctx094 {
  me: { name: string; admin: boolean };
  bizKeys: string[];        // 现在有的业务(7 个 + PD / BD 加的)
  modIds: string[];         // 模块库里现在有的管理模块
  posKeys: string[];        // 职位清单
}

export function act094(d: Db, c: Ctx094, op: string, b: Body, now: number): unknown {
  if (!c.me.admin) throw deny('只有 PD / BD 可以改', 'Only PD / BD can change this');
  switch (op) {
    case 'sideSave': case 'sideReset': {
      const biz = String(b.biz || ''), sid = b.sid;
      if (!c.bizKeys.includes(biz)) throw bad('没有这个业务', 'No such service');
      if (!isSideStage(sid)) throw bad('只有关 2、关 3-1、关 3-2 有这几项', 'Only stages 2, 3-1 and 3-2 have these');
      const store = readSide(d);
      if (op === 'sideReset') {   // 恢复出厂:把这一格从存的里去掉
        if (!store[biz]?.[sid]) return null;
        delete store[biz]![sid];
        if (!Object.keys(store[biz]!).length) delete store[biz];
      } else {
        let v;
        try { v = cleanSideStage(b.value, c.modIds); } catch (e) { throw bad(...splitMsg(e)); }
        (store[biz] ||= {})[sid] = v;
      }
      put(d, SIDE_CFG_KEY, store, c.me.name, now);
      return null;
    }
    case 'posInfoSave': case 'posInfoReset': {
      const pos = String(b.pos || '');
      if (!c.posKeys.includes(pos)) throw bad('职位清单里没有这个职位', 'No such position');
      const store = readPosInfo(d);
      if (op === 'posInfoReset') {
        if (!store[pos]) return null;
        delete store[pos];
      } else {
        try { store[pos] = cleanPosText(b.value); } catch (e) { throw bad(...splitMsg(e)); }
      }
      put(d, POSINFO_CFG_KEY, store, c.me.name, now);
      return null;
    }
    default: throw bad('不认识的操作', 'Unknown action');
  }
}
/* lib 里抛的是「中文 / English」一整句;bad() 要分开的两段 */
function splitMsg(e: unknown): [string, string] {
  const m = (e as Error).message || '';
  const i = m.indexOf(' / ');
  return i < 0 ? [m, m] : [m.slice(0, i), m.slice(i + 3)];
}
