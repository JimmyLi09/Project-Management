/* ===== REQ-064:交接会议的规则(模板、卡哪个阶段、分组、开关)和上线时间 =====
   规则存在 app_settings.rules064(一份 JSON,PD / BD 在「规则设置 · 交接会议」里改);没存过 = 出厂值。
   没有版本:模板改了只影响还没记录的会议 —— 已记录的会议把当时的议程存在项目里。
   上线时间 app_settings.req064Since(毫秒):这之后建的项目 / 加的业务才卡阶段,老项目只提示。 */
import { getSetting, setSetting } from './db';
import { DEFAULT_MEETING_RULES, validateMeetingRules, type MeetingRules } from '@/lib/meetings';

export const RULES_KEY_064 = 'rules064';
export const SINCE_KEY_064 = 'req064Since';

export function getMeetingRules(): MeetingRules {
  const raw = getSetting(RULES_KEY_064);
  if (!raw) return DEFAULT_MEETING_RULES;
  try { const v = validateMeetingRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_MEETING_RULES;
}
export function saveMeetingRules(rules: MeetingRules) { setSetting(RULES_KEY_064, JSON.stringify(rules)); }
export const since064 = (): number => Number(getSetting(SINCE_KEY_064)) || 0;
export const meetCtx = () => ({ rules: getMeetingRules(), since: since064() });
