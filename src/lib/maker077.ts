/* ===== REQ-077 · 每个业务的「制作方」:深圳 / 第三方 =====
   服务包上两位:pk.maker('sz' | 'third')、pk.makerName(第三方公司名,选填,最多 60 字)。
   · 默认表(规则设置 → 制作方默认,只有 PD / BD;存 app_settings.rules077):新建项目、加业务时按它填 ——
     服务端存项目时,给还没有 maker 的服务包按「当时的」默认表补上(server/maker077.ts 的 stampMakers),
     所以改默认表只影响以后新加的业务,已有业务不跟着变。
   · 旧项目:上线时按出厂默认表补一次(db.ts 的迁移,先整库备份、写报告)。
   · 谁能在项目里改:PD / BD、Sales、负责 PM(owners[0])、后备 PM(REQ-067;JM 1205 定)。还要过权限表「项目档案 / Job Record」;
     已关闭的售前记录谁都只读;REQ-057 PM 端已收尾的项目 PM 只读(Sales、PD / BD 照旧能改)。
   · 标成第三方:不算进深圳的数(内部查出错误数、制作一次通过率、深圳组长评分 —— 见 revRounds / teamTrain / quality),
     交接会议见 REQ-078。 */
import type { Project, ServicePackage } from './types';
import { canEditModule, isBackup, isFull, pmLocked, type Identity } from './permissions';
import { isClosedApproach } from './approach';
import { SVC } from './templates';

export type Maker = 'sz' | 'third';
export const MAKERS: Maker[] = ['sz', 'third'];
export const MAKER_NAME_MAX = 60;
/* 出厂默认(JM 1205):这 6 种深圳做,其余第三方 */
export const SZ_BY_DEFAULT = ['cgi', 'ani', 'scale', 'unitmodel', 'vrar', 'saleskit'];
export type MakerRules = Record<string, Maker>;
export const FACTORY_MAKER: MakerRules = Object.fromEntries(Object.keys(SVC).map((k) => [k, SZ_BY_DEFAULT.includes(k) ? 'sz' : 'third'])) as MakerRules;
export const MAKER_LABEL: Record<Maker, [string, string]> = { sz: ['深圳', 'Shenzhen'], third: ['第三方', 'Third party'] };

/* 默认表:只认 SVC 里有的业务;没写的按出厂值 */
export function validateMakerRules(raw: unknown): { ok: true; rules: MakerRules } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: '格式不对 / Invalid format' };
  const out: MakerRules = { ...FACTORY_MAKER };
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(k in SVC)) continue;
    if (v !== 'sz' && v !== 'third') return { ok: false, error: `「${SVC[k].label}」只能选深圳或第三方 / “${SVC[k].en}” must be Shenzhen or third party` };
    out[k] = v;
  }
  return { ok: true, rules: out };
}
/* 新加的业务按默认表;SVC 以外的业务(理论上没有)当深圳 —— 和上线前「全部算深圳」一致 */
export const defaultMaker = (rules: MakerRules, svc: string): Maker => rules[svc] || FACTORY_MAKER[svc] || 'sz';
/* 这个服务包现在是谁做。上线后每个服务包都有 maker;万一没有(还没存过),按出厂值看 */
export const makerOf = (pk: Pick<ServicePackage, 'svc' | 'maker'>): Maker => (pk.maker === 'sz' || pk.maker === 'third' ? pk.maker : defaultMaker(FACTORY_MAKER, pk.svc));
export const isThird = (pk: Pick<ServicePackage, 'svc' | 'maker'>) => makerOf(pk) === 'third';
/* 全部是第三方的项目(至少有一个业务):不需要深圳组长评分 */
export const allThird = (p: Pick<Project, 'packages'>) => (p.packages || []).length > 0 && (p.packages || []).every(isThird);
export const hasSz = (p: Pick<Project, 'packages'>) => (p.packages || []).some((pk) => !isThird(pk));

/* 给还没有制作方的服务包按默认表补上。返回补了几个(0 = 没动) */
export function stampMakers(p: Pick<Project, 'packages'>, rules: MakerRules): number {
  let n = 0;
  for (const pk of p.packages || []) {
    if (pk.maker === 'sz' || pk.maker === 'third') continue;
    pk.maker = defaultMaker(rules, pk.svc);
    n++;
  }
  return n;
}

/* 显示:「深圳」/「第三方 · 公司名」 */
export function makerText(pk: Pick<ServicePackage, 'svc' | 'maker' | 'makerName'>, lang: 'zh' | 'en'): string {
  const m = makerOf(pk);
  const base = MAKER_LABEL[m][lang === 'zh' ? 0 : 1];
  return m === 'third' && pk.makerName ? `${base} · ${pk.makerName}` : base;
}

/* 谁能改制作方(前端显示按钮、后端 setMaker 用同一个判断) */
export function canSetMaker(u: Identity, p: Project): boolean {
  if (isClosedApproach(p) || !canEditModule(u, 'record')) return false;
  if (isFull(u) || u.role === 'sales') return true;
  const lead = (p.owners || [])[0] === u.name;
  return (lead || isBackup(u, p)) && !pmLocked(u, p);
}
