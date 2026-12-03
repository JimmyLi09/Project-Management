/* ===== REQ-074 · 「提醒」和「等我处理」的规则 =====
   只加一张表 nudges(谁、什么时候、提醒了哪个项目的哪一步、发给谁)和 app_settings 一行 rules074。
   提醒只在平台内(对方「我的待办」里一条),不发邮件、不发消息(JM 1203)。
   消失:对方做完这一步(项目不再卡在这一步)或者 7 天后 —— 读的时候按项目现在的状态算,不改表。
   只用传进来的库(不 import db.ts,避免互相 import)。 */
import type Database from 'better-sqlite3';
import type { Project, User } from '@/lib/types';
import { isFull, type Identity } from '@/lib/permissions';
import {
  DEFAULT_QUEUE_RULES, NUDGE_TTL, nudgeTargets, nudgedRecently, validateQueueRules, workflowStep,
  type Nudge, type QueueRules, type StepKey,
} from '@/lib/queue074';

type Db = Database.Database;
export const RULES_KEY_074 = 'rules074';

export function ensure074(d: Db) {
  d.exec(`CREATE TABLE IF NOT EXISTS nudges (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id TEXT NOT NULL,
    step TEXT NOT NULL,
    targets TEXT NOT NULL,
    by TEXT NOT NULL,
    at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS nudges_project ON nudges (project_id, step, at);`);
}

type Row = { id: number; project_id: string; step: string; targets: string; by: string; at: number; expires_at: number };
const toNudge = (r: Row): Nudge => {
  let targets: string[] = [];
  try { const v = JSON.parse(r.targets); if (Array.isArray(v)) targets = v.map(String); } catch { /* 坏了当没发给谁 */ }
  return { id: r.id, pid: r.project_id, step: r.step as StepKey, targets, by: r.by, at: r.at };
};
/* 没过期的提醒(7 天内) */
export function recentNudges(d: Db, now = Date.now()): Nudge[] {
  return (d.prepare('SELECT * FROM nudges WHERE expires_at > ? ORDER BY at DESC, id DESC').all(now) as Row[]).map(toNudge);
}
export function addNudge(d: Db, pid: string, step: StepKey, targets: string[], by: string, now = Date.now()): Nudge {
  const r = d.prepare('INSERT INTO nudges (project_id, step, targets, by, at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(pid, step, JSON.stringify(targets), by, now, now + NUDGE_TTL);
  return { id: Number(r.lastInsertRowid), pid, step, targets, by, at: now };
}
/* 改名:提醒里记的名字跟着改(谁提醒的、发给谁) */
export function rename074(d: Db, oldName: string, newName: string) {
  d.prepare('UPDATE nudges SET by = ? WHERE by = ?').run(newName, oldName);
  const rows = d.prepare('SELECT id, targets FROM nudges WHERE targets LIKE ?').all(`%${JSON.stringify(oldName).slice(1, -1)}%`) as { id: number; targets: string }[];
  const up = d.prepare('UPDATE nudges SET targets = ? WHERE id = ?');
  rows.forEach((r) => {
    try {
      const v = JSON.parse(r.targets);
      if (Array.isArray(v) && v.includes(oldName)) up.run(JSON.stringify(v.map((x: string) => (x === oldName ? newName : x))), r.id);
    } catch { /* 坏了不动 */ }
  });
}

const setting = (d: Db, key: string) => ((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined)?.value) || '';
export function getQueueRules(d: Db): QueueRules {
  const raw = setting(d, RULES_KEY_074);
  if (!raw) return DEFAULT_QUEUE_RULES;
  try { const v = validateQueueRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_QUEUE_RULES;
}
export function saveQueueRules(d: Db, rules: QueueRules) {
  d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(RULES_KEY_074, JSON.stringify(rules));
}

/* ---------- 接口用(/api/queue)---------- */
export class QueueError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
/* GET:规则 + 提醒。PD / BD 拿到所有没过期的提醒(按钮要知道「今天已提醒」);其他人只拿到发给自己的 */
export function queueBundle(d: Db, me: Identity, now = Date.now()): { rules: QueueRules; nudges: Nudge[] } {
  const all = recentNudges(d, now);
  return { rules: getQueueRules(d), nudges: isFull(me) ? all : all.filter((n) => n.targets.includes(me.name)) };
}
/* POST:
   { op: 'nudge', pid, step } —— 只有 PD / BD(含 FW);这个项目现在要卡在这一步、等的不是 PD / BD;同一项 24 小时内只能一次
   { op: 'rules', rules }      —— 只有 PD / BD */
export function act074(d: Db, me: Identity, body: Record<string, unknown>, now: number, find: (id: string) => Project | undefined, users: User[]) {
  const op = String(body.op || '');
  if (op === 'nudge') {
    if (!isFull(me)) throw new QueueError('只有 PD / BD 能提醒 / Only PD / BD can send a reminder', 403);
    const p = find(String(body.pid || ''));
    if (!p) throw new QueueError('项目不存在 / Project not found', 404);
    const s = workflowStep(p);
    if (!s || s.key !== body.step) throw new QueueError('这个项目已经不在这一步了,刷新一下 / The project has moved past this step — refresh', 409);
    if (s.waitsOn === 'pdbd') throw new QueueError('这一步在等 PD / BD,不用提醒 / This step waits on PD / BD', 400);
    if (nudgedRecently(recentNudges(d, now), p.id, s.key, now)) throw new QueueError('今天已提醒过(24 小时内只能提醒一次) / Already reminded in the last 24 hours', 409);
    const targets = nudgeTargets(s, users);
    if (!targets.length) throw new QueueError('没有可以提醒的人 / Nobody to remind', 400);
    return addNudge(d, p.id, s.key, targets, me.name, now);
  }
  if (op === 'rules') {
    if (!isFull(me)) throw new QueueError('只有 PD / BD 能改 / Only PD / BD can change this', 403);
    const v = validateQueueRules(body.rules);
    if (!v.ok) throw new QueueError(v.error, 400);
    saveQueueRules(d, v.rules);
    return v.rules;
  }
  throw new QueueError('未知操作 / Unknown operation', 400);
}
