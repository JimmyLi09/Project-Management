/* ===== REQ-089 · 项目总表:服务端整理好再给页面(要读周报草稿表,页面上没有)=====
   只读:只 SELECT,不生成本周草稿(不调 ensureWeekly)、不改项目、不写日志 —— 导出前后数据库一个字不变。
   只给 PD / BD(含 FW),其他人 403(接口那边判)。 */
import type Database from 'better-sqlite3';
import type { Project, User } from '@/lib/types';
import { goneNames } from '@/lib/gone088';
import { isFull, type Identity } from '@/lib/permissions';
import { projPoints } from '@/lib/project';
import type { PointRules } from '@/lib/points';
import { reportCounts, reportRows, type ReportRow, type WeeklyLatest } from '@/lib/report089';
import type { Draft, WField } from '@/lib/weekly076';

type Db = Database.Database;
const parse = <T,>(s: string | null, fb: T): T => { try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; } };

/* 每个项目最新一周的那一行(week 是「YYYY-MM-DD」,按字面排就是按时间排) */
export function latestWeekly(d: Db): Map<string, WeeklyLatest> {
  const out = new Map<string, WeeklyLatest>();
  let rows: { project_id: string; week: string; draft: string; final: string | null; confirmed_at: number | null }[] = [];
  try {
    rows = d.prepare('SELECT project_id, week, draft, final, confirmed_at FROM weekly_drafts ORDER BY project_id, week').all() as typeof rows;
  } catch { return out; }   // 表还没建(REQ-076 之前的库)= 都没有周报
  for (const r of rows) {
    out.set(r.project_id, {
      week: r.week,
      draft: parse<Draft>(r.draft, { zh: {}, en: {} } as Draft),
      final: r.confirmed_at ? parse<Partial<Record<WField, string>>>(r.final, {}) : null,
      confirmedAt: r.confirmed_at || null,
    });
  }
  return out;
}

export interface ReportBundle { rows: ReportRow[]; at: number; by: string; lang: 'zh' | 'en'; total: number; archived: number }
export function buildReport(d: Db, o: { projects: Project[]; users: Pick<User, 'name' | 'deletedAt'>[]; rulesFor: (createdAt: number) => PointRules; lang: 'zh' | 'en'; by: string; now: number }): ReportBundle {
  const rows = reportRows(o.projects, {
    lang: o.lang,
    rulesPoints: (p) => projPoints(p, o.rulesFor(p.created)),
    gone: goneNames(o.users),
    weekly: latestWeekly(d),
  });
  return { rows, at: o.now, by: o.by, lang: o.lang, ...reportCounts(rows) };
}

export class ReportError extends Error { constructor(message: string, public status = 400) { super(message); } }
/* 接口用的入口:先判权限(只有 PD / BD,含 FW),其他人 403 */
export function reportFor(d: Db, me: Identity, o: Omit<Parameters<typeof buildReport>[1], 'by'>): ReportBundle {
  if (!isFull(me)) throw new ReportError('只有 PD / BD 能导出项目总表 / Only PD / BD can export the project report', 403);
  return buildReport(d, { ...o, by: me.name });
}
