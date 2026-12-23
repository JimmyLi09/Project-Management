/* ===== REQ-099 · 团队培训规划 ↔ 个人计划:凑数据的那一层(接口调;server/teamTrain.ts 不 import 这里)=====
   - lib099        模块库(管理 + 技能)和知识库文档的标题 —— 团队培训那边排计划时选、列表里显示
   - candidates099 现在每个模块有哪些人「算数」:新加坡那一块的成员(在用的 PM 账号)里,
                   这个模块在他定稿(进行中)的个人计划里、或在他的「待补训」里,并且还没过关。草稿里的不算。
                   「待补训」= REQ-098 来自 KPI / 改进项、开着、还没排进计划的模块 + REQ-095 已经加了、还没排进哪一周的补训带的模块。
   - syncAuto099   按 lib/team099.autoSync 的结果生成 / 更新 / 撤回系统汇总的要求。幂等:数据没变就什么都不写。
                   什么时候跑:培训那边每次操作之后(/api/train、/api/kpi-quality 的 POST)、打开团队培训规划时(/api/team-training)。
   - hints099      带教人做过关检查时的提示:这个人参加过的、挂了这个模块的最近一场 */
import type Database from 'better-sqlite3';
import { autoContent, autoSync, attendedHints, libOf, parseRef, refOf, type AutoReq, type Lib099, type LibMod, type TeamHint } from '@/lib/team099';
import type { TrainConfig } from '@/lib/train';
import { getConfig, viewOf } from './trainStore';
import { activePlan, openPlan, skillStates } from './plan092';
import { fromTags098 } from './kpi098store';
import { autoCreate, autoReqs, autoUpdate, autoWithdraw, getTpRules, pmPeople, teamFor } from './teamTrain';

type Db = Database.Database;
const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const j = <T,>(v: string | null | undefined, dft: T): T => { try { return v ? (JSON.parse(v) as T) : dft; } catch { return dft; } };

export const libMods099 = (cfg: TrainConfig): LibMod[] => libOf(cfg.mods || [], cfg.courses || []);
export function lib099(d: Db, cfg: TrainConfig = getConfig(d)): Lib099 {
  const docs = hasTable(d, 'kb_docs') ? (d.prepare('SELECT id, title FROM kb_docs ORDER BY title').all() as { id: string; title: string }[]) : [];
  return { mods: libMods099(cfg), docs };
}

export function candidates099(d: Db, cfg: TrainConfig, now: number): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const add = (ref: string, who: string) => { const l = (out[ref] ||= []); if (!l.includes(who)) l.push(who); };
  const hasFix = hasTable(d, 'tr_fix');
  for (const who of pmPeople(d)) {
    const act = activePlan(d, who), open = openPlan(d, who);
    const from = fromTags098(d, who);
    const fixes = hasFix ? (d.prepare("SELECT mods, plan, week FROM tr_fix WHERE user = ? AND status = 'open'").all(who) as { mods: string; plan: number | null; week: number | null }[]) : [];
    const inAct = (act?.items || []).filter((x) => x.kind === 'mod' || x.kind === 'skill');
    if (!inAct.length && !Object.keys(from).length && !fixes.length) continue;   // 这个人什么都没有,不用算他的关卡
    const v = viewOf(d, who, now, cfg);
    const mods = v.exit?.mods || [];
    const passed = (id: string) => mods.find((m) => m.id === id)?.state === 'passed';
    /* 定稿的计划里的管理模块、技能模块 */
    let skills: ReturnType<typeof skillStates> | null = null;
    for (const it of inAct) {
      if (it.kind === 'mod') { if (cfg.mods.some((m) => m.id === it.ref) && !passed(it.ref)) add(refOf('mod', it.ref), who); continue; }
      skills ||= skillStates(d, cfg, who, v.levels);
      const c = skills.find((x) => x.id === it.ref);
      if (c && !c.done) add(refOf('skill', it.ref), who);
    }
    /* 待补训:来自 KPI / 改进项、开着、还没过关、不在现在那份计划(草稿或定稿)里的 */
    const inOpen = (id: string) => !!open && open.items.some((x) => x.kind === 'mod' && x.ref === id);
    for (const id of Object.keys(from)) { const m = mods.find((x) => x.id === id); if (m && m.on && m.state !== 'passed' && !inOpen(id)) add(refOf('mod', id), who); }
    /* REQ-095 已经加了的补训带的模块:排在定稿的计划里、或还没排进哪一周(待补训)的算;排在草稿里的不算 */
    for (const f of fixes) {
      const placed = !!open && f.plan === open.id && f.week != null && f.week >= 1 && f.week <= open.weeks;
      if (placed && open!.status !== 'active') continue;
      for (const id of j<string[]>(f.mods, [])) if (cfg.mods.some((m) => m.id === id) && !passed(id)) add(refOf('mod', id), who);
    }
  }
  return out;
}

export function syncAuto099(d: Db, now: number, cfg: TrainConfig = getConfig(d)): { created: number[]; updated: number[]; withdrawn: number[] } {
  const res = { created: [] as number[], updated: [] as number[], withdrawn: [] as number[] };
  if (!hasTable(d, 'tp_requests')) return res;
  const lib = libMods099(cfg);
  const live = new Set(lib.filter((m) => !m.off).map((m) => m.ref));
  const cands = Object.fromEntries(Object.entries(candidates099(d, cfg, now)).filter(([ref]) => live.has(ref)));   // 停用的模块不再汇总
  const reqs: AutoReq[] = autoReqs(d).filter((r) => (r.mods || []).length && parseRef(r.mods![0]))
    .map((r) => ({ id: r.id, ref: r.mods![0], status: r.status as AutoReq['status'], people: r.people || [] }));
  const plan = autoSync(cands, reqs, getTpRules(d).autoMin);
  if (!plan.create.length && !plan.update.length && !plan.withdraw.length) return res;
  d.transaction(() => {
    for (const x of plan.create) res.created.push(autoCreate(d, x.ref, x.people, autoContent(lib, x.ref, x.people), now));
    for (const x of plan.update) { autoUpdate(d, x.id, x.people, autoContent(lib, reqs.find((r) => r.id === x.id)!.ref, x.people)); res.updated.push(x.id); }
    for (const id of plan.withdraw) { autoWithdraw(d, id); res.withdrawn.push(id); }
  })();
  return res;
}
/* 接口里用:出了错不能挡住本来的操作(汇总只是顺手做的) */
export function trySync099(d: Db, now: number) { try { syncAuto099(d, now); } catch (e) { console.error('[req099] sync failed', e); } }

/* 过关检查时的提示:管理模块 id → 他参加过的最近一场 */
export function hints099(d: Db, user: string): Record<string, TeamHint> {
  const all = attendedHints(teamFor(d, user));
  return Object.fromEntries(Object.entries(all).map(([ref, h]) => [parseRef(ref), h] as const).filter(([p]) => p?.kind === 'mod').map(([p, h]) => [p!.id, h]));
}
