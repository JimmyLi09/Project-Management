/* ===== REQ-076 · 周报草稿什么时候生成 =====
   · 服务启动时(instrumentation.ts)、之后每 5 分钟、每次有人读项目列表 / 周报时,都看一眼「这一周」的草稿生成了没有;
     没有就补上(按项目逐个 INSERT OR IGNORE —— 同一个项目同一周只有一份,重复启动不重复生成)。
   · 所以周一 07:00 服务器没开、周二才启动,启动后就补生成本周的。
   · 出错只写日志,不影响别的功能。 */
import { getDb, listProjects } from './db';
import { getMeetingRules, since064 } from './meetingRules';
import { currentKpiRules } from './kpiRules';
import { generateWeek, markSince076 } from './weekly076';

export function ensureWeekly(now = Date.now()) {
  try {
    const d = getDb();
    markSince076(d, now);
    return generateWeek(d, listProjects(), { now, meetingRules: getMeetingRules(), since064: since064(), revRules: currentKpiRules().rev });
  } catch (e) {
    console.warn('[REQ-076] 生成周报草稿失败:', e);
    return null;
  }
}
const G = globalThis as { __weekly076?: ReturnType<typeof setInterval> };
export function startWeekly() {
  if (G.__weekly076) return;
  ensureWeekly();
  G.__weekly076 = setInterval(() => ensureWeekly(), 5 * 60 * 1000);
  G.__weekly076.unref?.();
}
