/* ===== REQ-090 · 升级时一次性:库里存的 3 个内置职位名称改成新名字 =====
   JM 1222:PM → Project Manager、Senior PM → Senior Project Manager、PM Director → Project Director。只改显示名,key 不变。
   页面上显示的内置职位名字本来就按代码里的常量(lib/pos085.ts 的 normPositions),这里把 tr_config.positions 里存的那 3 个
   名字也改成一样的,库里和页面上对得上。
   · 只认内置的 3 个 key,而且存的名字正好是原来那个才改;自己加的职位(Engineer 等)、可当带教人、下一级都不动;
   · 每个人的职位级别(users.pm_level 存的是 key)不动;
   · 改之前把这一行原来的值存进 meta(mig.req090.positionsPrev),报告写到 data/migrations;只跑一次(meta 记一笔)。
   回退:scripts/req090-rollback(把 3 个名字改回去,去掉记号)。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { POS_RENAME_090 } from '@/lib/pos085';

type Db = Database.Database;
export const MIG_090 = 'mig.req090.positions';
export const MIG_090_PREV = 'mig.req090.positionsPrev';
export const POS_ROW_090 = 'positions';
export interface Renamed090 { key: string; from: string; to: string }

/* dir = 'to':旧名字 → 新名字(升级);'from':新名字 → 旧名字(回退)。名字对不上的不碰 */
export function renameStored090(raw: unknown, dir: 'to' | 'from'): { list: unknown[]; changed: Renamed090[] } {
  if (!Array.isArray(raw)) return { list: [], changed: [] };
  const changed: Renamed090[] = [];
  const list = raw.map((p) => {
    const o = p as { key?: unknown; name?: unknown } | null;
    const r = o && typeof o.key === 'string' ? POS_RENAME_090[o.key] : undefined;
    if (!o || !r) return p;
    const [a, b] = dir === 'to' ? [r.from, r.to] : [r.to, r.from];
    if (o.name !== a) return p;
    changed.push({ key: o.key as string, from: a, to: b });
    return { ...o, name: b };
  });
  return { list, changed };
}

const readRow = (d: Db) => d.prepare('SELECT value FROM tr_config WHERE key = ?').get(POS_ROW_090) as { value: string } | undefined;
const parse = (s: string): unknown => { try { return JSON.parse(s); } catch { return null; } };
const stampOf = (now: number) => { const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`; };

export function migrate090(d: Db, dataDir: string, now: number): { changed: Renamed090[]; report: string } | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_090)) return null;
  const setMeta = d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const row = readRow(d);
  const { list, changed } = renameStored090(row ? parse(row.value) : null, 'to');
  if (!row || !changed.length) { setMeta.run(MIG_090, JSON.stringify({ at: now, none: true })); return null; }
  d.transaction(() => {
    setMeta.run(MIG_090_PREV, row.value);
    d.prepare('UPDATE tr_config SET value = ?, updated_at = ?, updated_by = ? WHERE key = ?').run(JSON.stringify(list), now, '系统 System', POS_ROW_090);
    setMeta.run(MIG_090, JSON.stringify({ at: now, changed }));
  })();
  let report = '';
  try {
    const dir = path.join(dataDir, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    report = path.join(dir, `090-positions-${stampOf(now)}.md`);
    fs.writeFileSync(report, ['# REQ-090 3 个内置职位改名 · 上线报告', '', `时间:${new Date(now).toLocaleString('zh-CN')}`, '',
      'JM 2026-12-22 定:平台上的职位名统一成全称。只改显示名,key 不变;每个人的职位级别(存的是 key)、季度积分区间、晋级条件、可当带教人、下一级都没有动;自己加的职位没有动。', '',
      '| key | 原来 | 改成 |', '|---|---|---|', ...changed.map((c) => `| ${c.key} | ${c.from} | ${c.to} |`), '',
      '职位清单这一行原来的值(回退用,也存在数据库 meta 表的 mig.req090.positionsPrev 里):', '', '```json', row.value, '```', '',
      '回退:`scripts\\req090-rollback.bat --apply`(把这 3 个名字改回去)。', ''].join('\n'), 'utf8');
    console.log(`[REQ-090] 内置职位改名:${changed.map((c) => `${c.from} → ${c.to}`).join(';')}。报告 ${report}`);
  } catch (e) { console.warn('[REQ-090] 改名报告没写成(名字已改,不影响使用):', e); }
  return { changed, report };
}

/* 回退:把 3 个名字改回去(只改现在正好是新名字的),去掉「已经改过」的记号。apply = false 只看不写。
   升级之后 PD / BD 在「管理职位」里加的职位、改的可当带教人 / 下一级都保留(不用留底的那份整行覆盖)。 */
export function rollback090(d: Db, apply: boolean, now = Date.now()): { changed: Renamed090[]; prev: string } {
  const row = readRow(d);
  const { list, changed } = renameStored090(row ? parse(row.value) : null, 'from');
  const prev = row ? row.value : '';
  if (!apply) return { changed, prev };
  d.transaction(() => {
    if (row && changed.length) d.prepare('UPDATE tr_config SET value = ?, updated_at = ?, updated_by = ? WHERE key = ?').run(JSON.stringify(list), now, '系统 System', POS_ROW_090);
    d.prepare('DELETE FROM meta WHERE key IN (?, ?)').run(MIG_090, MIG_090_PREV);
  })();
  return { changed, prev };
}
