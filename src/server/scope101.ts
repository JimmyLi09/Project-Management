/* ===== REQ-101 · 服务端:页签用的两个 flag、团队培训负责人的一次性升级和回退 =====
   不加表、不加字段。只动一处旧值:app_settings.rules069 里的负责人(不是 PD / BD 的那一块)。
   · 改之前把这一行原来的值整行存进 meta(mig.req101.rulesPrev),改了什么记在 meta(mig.req101.owners),报告写到 data/migrations;
   · 只改 owners 这一个字段,这一行里别的(分组、期限、目标、几个人自动汇总)一个字不动;
   · 只跑一次(meta 记一笔)。回退:scripts/req101-rollback。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { fixOwners, restoreOwners, type OwnerChange, type OwnerUser } from '@/lib/scope101';

type Db = Database.Database;
export const MIG_101 = 'mig.req101.owners';
export const MIG_101_PREV = 'mig.req101.rulesPrev';
const RULES_KEY = 'rules069';   // = server/teamTrain.ts 的 RULES_KEY_069(这里不 import 它,免得 db.ts 启动时多拉一串)
const BLOCK_ZH: Record<string, string> = { sz: '深圳', sg: '新加坡' };

const readRules = (d: Db) => (d.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY) as { value: string } | undefined)?.value || '';
const writeRules = (d: Db, value: string) => d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(RULES_KEY, value);
const parse = (s: string): Record<string, unknown> | null => { try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null; } catch { return null; } };
const ownersOf = (o: Record<string, unknown> | null): Record<string, string> => {
  const x = (o?.owners && typeof o.owners === 'object' ? o.owners : {}) as Record<string, unknown>;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : '']));
};
const allUsers = (d: Db): OwnerUser[] => (d.prepare('SELECT name, role, disabled, deleted_at FROM users').all() as { name: string; role: string; disabled: number; deleted_at: number }[])
  .map((u) => ({ name: u.name, role: u.role, disabled: !!u.disabled, deleted: !!u.deleted_at }));
const stampOf = (now: number) => { const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`; };
export const ownerLine101 = (c: OwnerChange) => `${BLOCK_ZH[c.block] || c.block}负责人:${c.from} → ${c.to || '(留空)'}`;

/* 升级(只跑一次):负责人不是 PD / BD 的那一块 → 唯一的总监 PD;有多个或没有 → 留空 */
export function migrate101(d: Db, dataDir: string, now: number): { changes: OwnerChange[]; report: string } | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_101)) return null;
  const setMeta = d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const raw = readRules(d);
  const obj = parse(raw);
  const users = allUsers(d);
  const { owners, changes } = fixOwners(ownersOf(obj), users);
  if (!obj || !changes.length) { setMeta.run(MIG_101, JSON.stringify({ at: now, none: true })); return null; }
  d.transaction(() => {
    setMeta.run(MIG_101_PREV, raw);
    writeRules(d, JSON.stringify({ ...obj, owners: { ...(obj.owners as Record<string, unknown>), ...owners } }));
    setMeta.run(MIG_101, JSON.stringify({ at: now, changes }));
  })();
  let report = '';
  try {
    const dir = path.join(dataDir, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    report = path.join(dir, `101-team-owner-${stampOf(now)}.md`);
    const directors = users.filter((u) => u.role === 'director' && !u.disabled && !u.deleted).map((u) => u.name);
    fs.writeFileSync(report, ['# REQ-101 团队培训规划的负责人只能是 PD / BD · 上线报告', '', `时间:${new Date(now).toLocaleString('zh-CN')}`, '',
      'JM 2026-12-30 定:团队培训规划的页面和接口只给 PD / BD(含 FW),负责人只能选 PD / BD 的账号。',
      '升级时:某一块的负责人不是 PD / BD → 改成「角色是总监 PD 的账号」(只有一个时);有多个或没有 → 留空。负责人本来就是 PD / BD 的、本来就空着的没有动。',
      '只改了「负责人」这一项;分组、期限、目标、要求、计划、反馈一个字没动,别人以前提的要求照常显示提的人。', '',
      `现在角色是总监 PD、在用的账号:${directors.length ? directors.join('、') : '(没有)'}`, '',
      ...changes.map((c) => `- ${ownerLine101(c)}`), '',
      ...(changes.some((c) => !c.to) ? ['留空的那一块现在没有人能回复要求、排计划、交反馈,请 PD / BD 到「规则设置 › 团队培训」指定负责人。', ''] : []),
      '团队培训规则这一行原来的值(回退用,也存在数据库 meta 表的 mig.req101.rulesPrev 里):', '', '```json', raw, '```', '',
      '回退:先 `pm2 stop audax`,再跑 `scripts\\req101-rollback.bat --apply`(把负责人改回原来的人;PD / BD 升级后又改过的那一块不动)。', ''].join('\n'), 'utf8');
    console.log(`[REQ-101] 团队培训规划的负责人:${changes.map(ownerLine101).join(';')}。报告 ${report}`);
  } catch (e) { console.warn('[REQ-101] 升级报告没写成(负责人已改,不影响使用):', e); }
  return { changes, report };
}

/* 回退:升级时改过的那一块,现在还是升级写的那个人 → 改回原来的人;PD / BD 后来又改过的不动(列在 kept 里)。
   apply = false 只看不写。去掉「已经升级过」的记号(下次启动新版会再升级一次)。 */
export function rollback101(d: Db, apply: boolean): { changes: OwnerChange[]; restored: OwnerChange[]; kept: (OwnerChange & { now: string })[]; prev: string; ran: boolean } {
  const rec = parse((d.prepare('SELECT value FROM meta WHERE key = ?').get(MIG_101) as { value: string } | undefined)?.value || '');
  const prev = (d.prepare('SELECT value FROM meta WHERE key = ?').get(MIG_101_PREV) as { value: string } | undefined)?.value || '';
  const changes = (Array.isArray(rec?.changes) ? rec!.changes : []) as OwnerChange[];
  const raw = readRules(d);
  const obj = parse(raw);
  const r = restoreOwners(ownersOf(obj), changes);
  if (apply) {
    d.transaction(() => {
      if (obj && r.restored.length) writeRules(d, JSON.stringify({ ...obj, owners: { ...(obj.owners as Record<string, unknown>), ...r.owners } }));
      d.prepare('DELETE FROM meta WHERE key IN (?, ?)').run(MIG_101, MIG_101_PREV);
    })();
  }
  return { changes, restored: r.restored, kept: r.kept, prev, ran: !!rec };
}

/* 用户改名:升级记录里的名字跟着改(回退时才对得上);rules069 里的负责人由 rename069 改 */
export function rename101(d: Db, oldName: string, newName: string) {
  const row = d.prepare('SELECT value FROM meta WHERE key = ?').get(MIG_101) as { value: string } | undefined;
  const rec = parse(row?.value || '');
  if (!rec || !Array.isArray(rec.changes)) return;
  const changes = (rec.changes as OwnerChange[]).map((c) => ({ ...c, from: c.from === oldName ? newName : c.from, to: c.to === oldName ? newName : c.to }));
  d.prepare('UPDATE meta SET value = ? WHERE key = ?').run(JSON.stringify({ ...rec, changes }), MIG_101);
}
