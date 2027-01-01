/* ===== REQ-085 · 管理职位 + 添加人员(服务端)=====
   全部只有 PD / BD(含 FW);调用方(train062 的 act)先查权限,这里只做事。
   · 职位清单:tr_config 的 positions 一行;原来 4 个不能改名、不能删;加出来的没人在用才能删;
   · 季度积分区间只存一份:KPI 规则的 bands。这里改 = 按现有的规则版本机制写一个新版本(今天生效),别的规则原样带过去;
   · 晋级条件还在培训配置的 promo 里:职位的「下一级」改了,对应那一条的 to 跟着改;职位删了,它自己那一条也删(别的条目指着它的,to 清空);
   · 添加人员 = 给一个已有账号填职位级别、带教人、(可选)新人期开始日 —— 都是 users 表原来就有的列;
   · 移出 = 清掉带教人和新人期开始日(只给不是 PM 角色、还没有任何培训记录的人)。账号本身、职位级别不动。 */
import type Database from 'better-sqlite3';
import { insertKpiRules } from './db';
import { currentKpiRules, kpiRuleVersions } from './kpiRules';
import { bad, TrainError } from './trainErr';
import { getConfig, getPositions, hasTrainRecords, putPositions, setMentor, setNoviceStart, setPmLevel, trainUsers, type TUser } from './trainStore';
import { validateKpiRules, type KpiRules } from '@/lib/kpi';
import { localDay } from '@/lib/localDate';
import type { Promo, TrainConfig } from '@/lib/train';
import {
  canMentorBy, cleanBands, cleanPositions, crossesLine, isBuiltinPos, isPosKey, lineLabel, posName, posNext, promoStateOf, sameBands, sideOf,
  type Band, type Position, type PromoState,
} from '@/lib/pos085';

type Db = Database.Database;
const s = (x: unknown, n = 200) => String(x ?? '').trim().slice(0, n);
const asBad = (e: unknown) => new TrainError(String((e as Error).message), 400);   // lib 里的报错已经是「中文 / English」

/* REQ-105:把一个人的职位级别换到另一条线上(转岗)要二次确认。没选职位级别算 PM 这边。
   页面先问一遍,确认了才带 confirm;不带就不改(接口直接调也一样)。原来那条线上的记录都留着,换回来就又看得到 */
export function needLineConfirm(list: Position[], who: string, from: string, to: string, confirmed: boolean) {
  if (!crossesLine(list, from, to) || confirmed) return;
  const a = sideOf(list, from), b = sideOf(list, to);
  throw bad(`把 ${who} 的职位级别从${lineLabel(a, 'zh')}(${posName(list, from) || '没选'})换到${lineLabel(b, 'zh')}(${posName(list, to) || '没选'})是转岗，要二次确认`,
    `Moving ${who} from the ${lineLabel(a, 'en')} (${posName(list, from) || 'no level'}) to the ${lineLabel(b, 'en')} (${posName(list, to) || 'no level'}) is a change of track and needs a second confirmation`);
}

export interface PositionInfo extends Position { band: Band | null; users: string[]; promo: PromoState }
/* 「管理职位」要的:每个职位现在的区间(今天生效的 KPI 规则)、谁在用(已删除的账号不算)、晋级条件填了没有 */
export function positionInfos(d: Db, cfg: TrainConfig, users: TUser[], now: number, list = getPositions(d)): PositionInfo[] {
  const bands = currentKpiRules(now).bands;
  return list.map((p) => ({
    ...p, band: bands[p.key] || null,
    users: users.filter((u) => !u.deleted && u.pmLevel === p.key).map((u) => u.name),
    promo: promoStateOf(list, cfg.promo, p.key),
  }));
}

/* 保存职位清单 + 积分区间(一个事务)。body = { list: [{ key, name, mentor, next }], bands: { key: { lo, hi } | null } } */
export function savePositions(d: Db, by: string, body: Record<string, unknown>, now: number) {
  const prev = getPositions(d);
  let list: Position[], removed: string[], bands: Record<string, Band | null>;
  try {
    ({ list, removed } = cleanPositions(body.list, prev));
    bands = cleanBands(body.bands, list);
  } catch (e) { throw asBad(e); }
  const users = trainUsers(d);
  for (const k of removed) {
    const p = prev.find((x) => x.key === k)!;
    const using = users.filter((u) => !u.deleted && u.pmLevel === k).map((u) => (u.disabled ? `${u.name}(已停用)` : u.name));
    if (using.length) {
      throw bad(`「${p.name}」还有 ${using.length} 人在用(${using.slice(0, 8).join('、')}),不能删。先把他们的职位级别改成别的`,
        `“${p.name}” is still used by ${using.length} people (${using.slice(0, 8).join(', ')}) and cannot be deleted. Change their position level first`);
    }
  }
  /* REQ-105:有人在用的职位换线 = 这些人一起转到另一条线上(工程师线的人不进 PM 的 KPI),要二次确认 */
  if (body.confirm !== true) {
    for (const p of list) {
      const old = prev.find((x) => x.key === p.key);
      if (!old || old.line === p.line) continue;
      const using = users.filter((u) => !u.deleted && u.pmLevel === p.key).map((u) => u.name);
      if (using.length) {
        throw bad(`「${p.name}」还有 ${using.length} 人在用(${using.slice(0, 8).join('、')})，把它从${lineLabel(old.line, 'zh')}挪到${lineLabel(p.line, 'zh')} = 这些人一起转过去，要二次确认`,
          `“${p.name}” is used by ${using.length} people (${using.slice(0, 8).join(', ')}); moving it from the ${lineLabel(old.line, 'en')} to the ${lineLabel(p.line, 'en')} moves them too and needs a second confirmation`);
      }
    }
  }
  const names = Object.fromEntries(list.map((p) => [p.key, p.name]));
  d.transaction(() => {
    /* ① 积分区间:和今天生效的那一版不一样才写新版本(只换 bands,别的规则原样带过去) */
    const cur = currentKpiRules(now);
    const keys = [...new Set([...list.map((p) => p.key), ...removed, ...Object.keys(cur.bands)])];
    const next: KpiRules['bands'] = {};
    for (const p of list) if (p.builtin || bands[p.key]) next[p.key] = bands[p.key];   // 原来的 4 个:空 = null(不设);加出来的:空 = 不存
    if (!sameBands(cur.bands, next, keys)) {
      const v = validateKpiRules({ ...cur, bands: next }, names);
      if (!v.ok) throw new TrainError(v.error, 400);
      const today = localDay(new Date(now));
      const diff = keys.filter((k) => !sameBands(cur.bands, next, [k]));   // 这次变了的那几个职位
      const changed = list.filter((p) => diff.includes(p.key)).map((p) => p.name);
      const note = `管理职位:改了积分区间(${[...changed, ...removed.filter((k) => diff.includes(k)).map((k) => `删除 ${posName(prev, k)}`)].join('、')})`.slice(0, 200);
      /* 已经存好、定在以后才生效的版本:新版本的版本号更大,会把它们盖掉。所以把它们原样再存一遍(只带上这次变了的区间),
         到了那天照常生效 —— 这里只改区间,不动别人排好的规则。 */
      const later = kpiRuleVersions().filter((x) => x.effectiveFrom > today).sort((a, b) => a.version - b.version);
      insertKpiRules(JSON.stringify(v.rules), today, note, by);
      for (const f of later) {
        const fb: KpiRules['bands'] = { ...f.rules.bands };
        for (const k of diff) { if (Object.prototype.hasOwnProperty.call(next, k)) fb[k] = next[k]; else delete fb[k]; }
        const fv = validateKpiRules({ ...f.rules, bands: fb }, names);
        if (!fv.ok) throw new TrainError(fv.error, 400);
        insertKpiRules(JSON.stringify(fv.rules), f.effectiveFrom, `${f.note ? `${f.note} · ` : ''}${note}`.slice(0, 200), by);
      }
    }
    /* ② 职位清单 */
    putPositions(d, list, by, now);
    /* ③ 晋级条件:下一级改了 → 那一条的 to 跟着改;职位删了 → 它自己那一条也删。其余原样 */
    const cfg = getConfig(d);
    const promo: Promo[] = cfg.promo.filter((p) => !removed.includes(p.from)).map((p) => {
      /* 没有下一级了:条目留着不用,to 留原来的;原来指的职位这次删了就清空(不留指向不存在的职位的条目) */
      const to = posNext(list, p.from) || (list.some((x) => x.key === p.to) ? p.to : '');
      return to !== p.to ? { ...p, to } : p;
    });
    if (JSON.stringify(promo) !== JSON.stringify(cfg.promo)) {
      d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
        .run('promo', JSON.stringify(promo), now, by);
    }
  })();
  return { positions: list };
}

/* 能加进培训名单的账号:还能用的(没删除、没停用)、不是 PD / BD、还不在名单里 */
export function addable(users: TUser[], inMatrix: Set<string>): TUser[] {
  return users.filter((u) => !u.deleted && !u.disabled && u.role !== 'director' && u.role !== 'bd' && !inMatrix.has(u.name));
}

/* 带教人行不行(和「指定带教人」同一条规则):名单填了只认名单;没填看职位的「可当带教人」;PD / BD 永远可以 */
export function checkMentor(d: Db, cfg: TrainConfig, who: string, mentor: string, positions = getPositions(d)) {
  if (mentor === who) throw bad('不能自己带自己', 'Cannot mentor yourself');
  const m = trainUsers(d).find((u) => u.name === mentor);
  const list = cfg.assessors.mentors;   // REQ-068:带教人名单填了,就只能指定名单里的人
  if (list.length && (!m || m.deleted || m.disabled || !list.includes(mentor))) throw bad('带教人要在「带教人名单」里(路径与评分表 → 带教人和评审人)', 'The mentor must be on the mentor list (Paths & rubrics → Mentors and assessors)');
  if (!m || m.deleted || m.disabled || (!list.length && !canMentorBy(positions, m))) throw bad('带教人要是 PD / BD,或者他的职位勾了「可当带教人」(能力矩阵 → 管理职位)', 'A mentor must be PD / BD, or hold a position marked “Can mentor” (Matrix → Manage positions)');
}

/* 添加人员。body = { user, level, mentor, novice }。返回要不要重算这个人的进度 */
export function addPerson(d: Db, cfg: TrainConfig, body: Record<string, unknown>, inMatrix: Set<string>, now: number): string {
  const who = s(body.user, 60), level = s(body.level, 30), mentor = s(body.mentor, 60);
  const users = trainUsers(d);
  const u = users.find((x) => x.name === who);
  if (!u || u.deleted) throw bad('没有这个账号', 'No such account');
  if (u.disabled) throw bad('这个账号已停用,不能添加', 'This account is disabled and cannot be added');
  if (u.role === 'director' || u.role === 'bd') throw bad('PD / BD 不用加进培训名单', 'PD / BD do not go on the training list');
  if (inMatrix.has(who)) throw bad(`${who} 已经在培训名单里了`, `${who} is already on the training list`);
  const positions = getPositions(d);
  if (!isPosKey(positions, level)) throw bad('职位级别不对', 'Invalid position level');
  if (!mentor) throw bad('请选带教人', 'Choose a mentor');
  checkMentor(d, cfg, who, mentor, positions);
  if (level !== u.pmLevel) needLineConfirm(positions, who, u.pmLevel, level, body.confirm === true);   // REQ-105:转岗要二次确认
  d.transaction(() => {
    if (level !== u.pmLevel) setPmLevel(d, who, level);
    setMentor(d, who, mentor);
    if (body.novice && u.noviceStart == null) setNoviceStart(d, who, now);
  })();
  return who;
}

/* 能不能移出:在名单里、不是 PM 角色(PM 本来就自动在矩阵里)、还没有任何培训记录 */
export const removable = (d: Db, u: TUser) => u.role !== 'pm' && !hasTrainRecords(d, u.name);
export function removePerson(d: Db, body: Record<string, unknown>, inMatrix: Set<string>) {
  const who = s(body.user, 60);
  const u = trainUsers(d).find((x) => x.name === who);
  if (!u || !inMatrix.has(who)) throw bad('这个人不在培训名单里', 'This person is not on the training list');
  if (u.role === 'pm') throw bad('PM 角色的账号本来就在能力矩阵里,不能移出', 'PM accounts are always in the matrix and cannot be removed');
  if (hasTrainRecords(d, who)) throw bad(`${who} 已经有培训记录了,不能移出(记录要留着)`, `${who} already has training records and cannot be removed (the records are kept)`);
  d.transaction(() => { setMentor(d, who, ''); setNoviceStart(d, who, null); })();
  return who;
}
export { isBuiltinPos };
