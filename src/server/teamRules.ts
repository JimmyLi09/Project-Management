/* ===== REQ-067:项目成员的规则(「复杂」的参考定义、每人同时最多带几个复杂项目)=====
   存在 app_settings.rules067(PD / BD 在「规则设置 · 项目成员」里改);没存过 = 出厂值。 */
import { getSetting, setSetting } from './db';
import { DEFAULT_TEAM_RULES, validateTeamRules, type TeamRules } from '@/lib/team067';

export const RULES_KEY_067 = 'rules067';
export function getTeamRules(): TeamRules {
  const raw = getSetting(RULES_KEY_067);
  if (!raw) return DEFAULT_TEAM_RULES;
  try { const v = validateTeamRules(JSON.parse(raw)); if (v.ok) return v.rules; } catch { /* 坏了回落到出厂值 */ }
  return DEFAULT_TEAM_RULES;
}
export function saveTeamRules(rules: TeamRules) { setSetting(RULES_KEY_067, JSON.stringify(rules)); }
