/* ===== REQ-087 · 只给某一个人加的额外培训内容 =====
   三种:读文档(本人自己勾;指定了知识库文档的要先打开过)、实操任务(带教人签核)、讲解(带教人按「讲解 Presentation」评分表打分,
   没通过可以再打,每次都留着)。可以填建议完成日期,超过只提醒。
   不影响:过关、转正条件、出关考核、能力矩阵的级别、晋级条件、派项目限制 —— 这些都不读这张表。
   这里只放页面和服务器都要用的纯函数和类型(不碰库)。 */

export const EXTRA_KINDS = ['doc', 'task', 'present'] as const;
export type ExtraKind = typeof EXTRA_KINDS[number];
export const isExtraKind = (x: unknown): x is ExtraKind => (EXTRA_KINDS as readonly string[]).includes(x as string);
export const EXTRA_TEXT_MAX = 120;

export interface ExtraScore { scores: { s: number; c: string }[]; avg: number; passed: boolean; comment: string; by: string; at: number }
export interface ExtraItem {
  id: number; user: string; text: string; kind: ExtraKind;
  docId: string; docTitle: string; docRead: boolean;   // docRead:本人打开过这篇文档没有
  due: string;                                         // 建议完成日期 YYYY-MM-DD,空 = 没填
  status: 'todo' | 'done';
  addedBy: string; addedAt: number; doneBy: string; doneAt: number | null;
  comment: string;                                     // 实操任务签核时的评语
  scores: ExtraScore[];                                // 讲解每一次的打分(先后顺序)
  overdueDays: number;                                 // 超过建议完成日期几天(已完成 / 没填 / 没超 = 0)
  seen: boolean;                                       // 本人在「我的待办」里点过「知道了」
}
/* 「超过建议时间」列表里的一行(和关卡的那几行分开放,旧的字段不动) */
export interface ExtraLate { id: number; user: string; text: string; kind: ExtraKind; due: string; days: number }

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
export function validDay(s: string): boolean {
  const m = DAY.exec(s);
  if (!m) return false;
  const t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
}
const utc = (s: string) => { const m = DAY.exec(s)!; return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
/* 按日历天算:建议完成日期是昨天 → 1 天 */
export function lateDays(due: string, today: string): number {
  if (!validDay(due) || !validDay(today)) return 0;
  return Math.max(0, Math.round((utc(today) - utc(due)) / 86400000));
}
export const textLen = (s: string) => Array.from(s).length;

export const EXTRA_KIND_NAME: Record<ExtraKind, { zh: string; en: string }> = {
  doc: { zh: '读文档', en: 'Reading' },
  task: { zh: '实操任务', en: 'Practical task' },
  present: { zh: '讲解', en: 'Presentation' },
};
export const EXTRA_KIND_HINT: Record<ExtraKind, { zh: string; en: string }> = {
  doc: { zh: '本人自己勾「我读完了」;指定了文档的,要先打开过', en: 'The learner ticks “I have read it”; if a document is set, they must open it first' },
  task: { zh: '带教人签核(可以写一句评语)', en: 'Signed off by the mentor (optional comment)' },
  present: { zh: '带教人按「讲解 Presentation」评分表打分;没通过可以再打', en: 'Scored by the mentor on the Presentation rubric; can be rescored if not passed' },
};
