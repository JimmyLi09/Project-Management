/* ===== REQ-065:修改记录的规则(意见截止时间、意见来源、重点标注的选项)=====
   存在 app_settings.rules065(一份 JSON,PD / BD 在「规则设置 · 修改记录」里改);没存过 = 出厂值。
   没有版本:改了只影响以后新建的轮(每一轮新建时把来源存在自己身上)。 */
import { getSetting, setSetting } from './db';
import { DEFAULT_ROUND_RULES, validateRoundRules, type RoundRules } from '@/lib/revRounds';

export const RULES_KEY_065 = 'rules065';
export function getRoundRules(): RoundRules {
  const raw = getSetting(RULES_KEY_065);
  if (!raw) return DEFAULT_ROUND_RULES;
  try { const v = validateRoundRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_ROUND_RULES;
}
export function saveRoundRules(rules: RoundRules) { setSetting(RULES_KEY_065, JSON.stringify(rules)); }
