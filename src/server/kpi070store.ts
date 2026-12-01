/* ===== REQ-070 · 建表、上线时间、两个开关、晋级条件的一次性替换、用户改名(只用传进来的库,不 import db.ts,避免互相 import)=====
   说明见 server/kpi070.ts。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { localDay } from '@/lib/localDate';
import { SINCE_KEY_070 } from '@/lib/quality';
import { TRAIN_BIZ_KEYS, type Promo, type PromoReq } from '@/lib/train';

type Db = Database.Database;
export const SWITCH_KEY_070 = 'kpi070';
export const MIG_070 = 'mig.req070.promo';
export const MIG_070_PREV = 'mig.req070.promoPrev';

export function ensure070(d: Db) {
  d.exec(`
    CREATE TABLE IF NOT EXISTS kq_cards (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, kind TEXT NOT NULL, grp TEXT NOT NULL DEFAULT '',
      s1 INTEGER, s2 INTEGER, s3 INTEGER, text TEXT NOT NULL DEFAULT '', by TEXT NOT NULL, at INTEGER NOT NULL, updated_at INTEGER, UNIQUE (project_id, kind, grp));
    CREATE TABLE IF NOT EXISTS kq_sales_fb (quarter TEXT NOT NULL, pm TEXT NOT NULL, by TEXT NOT NULL, t1 TEXT NOT NULL DEFAULT '', t2 TEXT NOT NULL DEFAULT '', t3 TEXT NOT NULL DEFAULT '',
      score INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (quarter, pm, by));
    CREATE TABLE IF NOT EXISTS kq_reviews (quarter TEXT NOT NULL, pm TEXT NOT NULL, result TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', suggested TEXT NOT NULL DEFAULT '',
      by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (quarter, pm));
    CREATE TABLE IF NOT EXISTS kq_monthly (month TEXT NOT NULL, pm TEXT NOT NULL, item TEXT NOT NULL, by TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (month, pm));
  `);
}
const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
const putSetting = (d: Db, key: string, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
export function markSince070(d: Db, now: number) { if (!setting(d, SINCE_KEY_070)) putSetting(d, SINCE_KEY_070, String(now)); }
export const since070 = (d: Db): number => Number(setting(d, SINCE_KEY_070)) || 0;
export const since070Day = (d: Db): string => { const v = since070(d); return v ? localDay(new Date(v)) : ''; };

export interface Switches { pmOwn: boolean; salesAll: boolean }
export function getSwitches(d: Db): Switches {
  try { const v = JSON.parse(setting(d, SWITCH_KEY_070) || '{}') as Partial<Switches>; return { pmOwn: v.pmOwn === true, salesAll: v.salesAll === true }; } catch { return { pmOwn: false, salesAll: false }; }
}
export const saveSwitches = (d: Db, v: Switches) => putSetting(d, SWITCH_KEY_070, JSON.stringify({ pmOwn: !!v.pmOwn, salesAll: !!v.salesAll }));

/* ---------- 上线时一次性:晋级条件里的能力矩阵换成 REQ-070 的数字 ---------- */
export const MATRIX_070: Record<string, PromoReq[]> = {
  'coord-pm': [{ bizs: [...TRAIN_BIZ_KEYS], level: 3, need: 3 }],                                              // 升 PM:3 个业务「可独立」
  'pm-senior': [{ bizs: [...TRAIN_BIZ_KEYS], level: 3, need: 5 }, { bizs: [...TRAIN_BIZ_KEYS], level: 4, need: 1 }],   // 升 Senior PM:5 个「可独立」+ 1 个「可带教」
};
/* 只换 coord-pm、pm-senior 这两条里的 matrix;带教人数、积分、手动勾的几条都不动。只跑一次(meta 记一笔)。
   改之前整库备份(备份不成就不改);原来的整份 promo 存在 meta 的 mig.req070.promoPrev,回退脚本用。 */
export function migratePromo070(d: Db, dataDir: string, now: number): { changed: string[]; backup: string; report: string } | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_070)) return null;
  const row = d.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string } | undefined;
  const setMeta = d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  let promo: Promo[] = [];
  try { promo = row ? (JSON.parse(row.value) as Promo[]) : []; } catch { promo = []; }
  const targets = Array.isArray(promo) ? promo.filter((p) => MATRIX_070[p.id] && JSON.stringify(p.matrix) !== JSON.stringify(MATRIX_070[p.id])) : [];
  if (!row || !targets.length) { setMeta.run(MIG_070, JSON.stringify({ at: now, none: true })); return null; }
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  const bdir = path.join(dataDir, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req070-${stamp}.db`);
  try { d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`); } catch (e) {
    throw new Error(`[REQ-070] 改晋级条件前备份失败,这次不改:${e instanceof Error ? e.message : String(e)}`);
  }
  const next = promo.map((p) => (MATRIX_070[p.id] ? { ...p, matrix: MATRIX_070[p.id] } : p));
  d.transaction(() => {
    setMeta.run(MIG_070_PREV, row.value);
    d.prepare("UPDATE tr_config SET value = ?, updated_at = ?, updated_by = ? WHERE key = 'promo'").run(JSON.stringify(next), now, '系统 System');
    setMeta.run(MIG_070, JSON.stringify({ at: now, backup, changed: targets.map((p) => p.id) }));
  })();
  let report = '';
  try {
    const dir = path.join(dataDir, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    report = path.join(dir, `070-promo-${stamp}.md`);
    const LV = ['未学', '了解', '可协助', '可独立', '可带教'];
    const line = (m: PromoReq[]) => (m.length ? m.map((r) => `${r.bizs.join(' / ')} 里至少 ${r.need} 个「${LV[r.level] || r.level}」`).join(';') : '(没有)');
    fs.writeFileSync(report, ['# REQ-070 晋级条件里的「能力矩阵达标」换成新标准 · 上线迁移报告', '', `时间:${t.toLocaleString('zh-CN')}`, `迁移前备份:${backup}`, '',
      'JM 2026-11-30 定:只保留「新人培训 → 晋级条件」这一处,上线时把能力矩阵那几条换成 REQ-070 的数字(升 PM = 3 个业务「可独立」;升 Senior PM = 5 个「可独立」+ 1 个「可带教」)。',
      '带教人数、积分条件、手动勾选的几条没有动。之后要改,PD / BD 在「新人培训 → 路径与评分表 → 晋级条件」里改。', '',
      '回退:先 pm2 stop audax,再跑 scripts\\req070-rollback.bat --apply --promo(把这一份设置放回去)。', '',
      ...targets.flatMap((p) => [`## ${p.id}`, '', `- 原来:${line(p.matrix)}`, `- 现在:${line(MATRIX_070[p.id])}`, '']),
    ].join('\n'), 'utf8');
    console.log(`[REQ-070] 晋级条件里的能力矩阵已换成新标准(${targets.map((p) => p.id).join('、')}),备份 ${backup},报告 ${report}`);
  } catch (e) { console.warn('[REQ-070] 迁移报告没写成(设置已经改了,不影响使用):', e); }
  return { changed: targets.map((p) => p.id), backup, report };
}


/* 用户改名:评分卡(谁填的自评)、Sales 反馈、季度评估、月度改进项里的 PM 名字跟着改 */
export function rename070(d: Db, oldName: string, newName: string) {
  d.prepare("UPDATE kq_cards SET grp = ? WHERE kind = 'pm' AND grp = ?").run(newName, oldName);
  d.prepare('UPDATE OR IGNORE kq_sales_fb SET pm = ? WHERE pm = ?').run(newName, oldName);
  d.prepare('UPDATE OR IGNORE kq_sales_fb SET by = ? WHERE by = ?').run(newName, oldName);
  d.prepare('UPDATE OR IGNORE kq_reviews SET pm = ? WHERE pm = ?').run(newName, oldName);
  d.prepare('UPDATE OR IGNORE kq_monthly SET pm = ? WHERE pm = ?').run(newName, oldName);
}
