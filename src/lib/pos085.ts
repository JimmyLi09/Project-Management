/* ===== REQ-085 · 职位清单(原来写死的 4 个 PM 级别 → 可以增加) =====
   纯计算,页面、服务端、单元测试都用。
   · users.pm_level 继续存职位的 key;原来 4 个 key(coord / pm / senior / director)不变、不能改名、不能删;
   · 每个职位:名称、可不可以当带教人、下一级是谁。季度积分区间不存在这里 —— 只存一份,在 KPI 规则的 bands 里(跟着规则版本走);
   · 晋级条件还在培训配置的 promo 里:每个有「下一级」的职位一条(from = 这个职位,to = 它的下一级)。 */

export interface Position { key: string; name: string; mentor: boolean; next: string; builtin: boolean }
/* 页面上到处要用的那一小份:key、名字、下一级 */
export interface PosLite { key: string; name: string; next: string }

export const BUILTIN_POSITIONS: Position[] = [
  { key: 'coord', name: 'Project Coordinator', mentor: false, next: 'pm', builtin: true },
  { key: 'pm', name: 'Project Manager', mentor: false, next: 'senior', builtin: true },
  { key: 'senior', name: 'Senior Project Manager', mentor: true, next: 'director', builtin: true },
  { key: 'director', name: 'Project Director', mentor: true, next: '', builtin: true },
];
/* REQ-090(JM 1222):3 个内置职位改了显示名,key 不变。升级时把库里存的名字也改一次(server/req090.ts),回退脚本改回去。 */
export const POS_RENAME_090: Record<string, { from: string; to: string }> = {
  pm: { from: 'PM', to: 'Project Manager' },
  senior: { from: 'Senior PM', to: 'Senior Project Manager' },
  director: { from: 'PM Director', to: 'Project Director' },
};
export const BUILTIN_KEYS = BUILTIN_POSITIONS.map((p) => p.key);
export const isBuiltinPos = (key: string) => BUILTIN_KEYS.includes(key);
/* 升级时自动加的那一个:区间空、不可当带教人、没有下一级,等 PD / BD 填 */
export const ENGINEER: Position = { key: 'engineer', name: 'Engineer', mentor: false, next: '', builtin: false };
export const POS_MAX = 30;        // 清单最多 30 个职位
export const POS_NAME_MAX = 40;   // 名称最多 40 个字

export const defaultPositions = (): Position[] => BUILTIN_POSITIONS.map((p) => ({ ...p }));
export const posOf = <T extends { key: string }>(list: T[], key: string): T | null => list.find((p) => p.key === key) || null;
export const posName = (list: { key: string; name: string }[], key: string) => posOf(list, key)?.name || '';
/* 下一级(指向的职位已经不在清单里 = 没有下一级) */
export const posNext = (list: PosLite[], key: string) => { const n = posOf(list, key)?.next || ''; return n && posOf(list, n) ? n : ''; };
export const nextMap = (list: PosLite[]): Record<string, string> => Object.fromEntries(list.map((p) => [p.key, posNext(list, p.key)]));
export const isPosKey = (list: Position[], x: unknown): x is string => x === '' || (typeof x === 'string' && list.some((p) => p.key === x));
/* 能当带教人:PD / BD 永远可以;其他人看他的职位有没有勾「可当带教人」(不再写死 Senior PM / PM Director,也不再限 PM 角色) */
export const canMentorBy = (list: Position[], u: { role: string; pmLevel?: string }) =>
  u.role === 'director' || u.role === 'bd' || !!posOf(list, u.pmLevel || '')?.mentor;

const nameKey = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const KEY_RE = /^[a-z][a-z0-9_]{1,23}$/;
export function newPosKey(used: Iterable<string>, rand: () => number = Math.random): string {
  const taken = new Set(used);
  for (;;) {
    const k = `p${rand().toString(36).slice(2, 9).padEnd(7, '0')}`;
    if (!taken.has(k)) return k;
  }
}

/* 从库里读出来的清单:坏了、缺了都补成能用的。原来的 4 个永远在(名字固定),后面是加出来的 */
export function normPositions(raw: unknown): Position[] {
  const arr = Array.isArray(raw) ? (raw as Partial<Position>[]) : [];
  const got = new Map<string, Partial<Position>>();
  for (const p of arr) if (p && typeof p.key === 'string' && KEY_RE.test(p.key) && !got.has(p.key)) got.set(p.key, p);
  const out: Position[] = BUILTIN_POSITIONS.map((b) => {
    const s = got.get(b.key);
    return { ...b, mentor: s && typeof s.mentor === 'boolean' ? s.mentor : b.mentor, next: s && typeof s.next === 'string' ? s.next : b.next };
  });
  for (const [key, p] of got) {
    if (isBuiltinPos(key) || out.length >= POS_MAX) continue;
    const name = String(p.name ?? '').trim().slice(0, POS_NAME_MAX);
    if (name) out.push({ key, name, mentor: !!p.mentor, next: typeof p.next === 'string' ? p.next : '', builtin: false });
  }
  const keys = new Set(out.map((p) => p.key));
  for (const p of out) if (p.next === p.key || !keys.has(p.next)) p.next = '';
  return out;
}

const err = (zh: string, en: string) => new Error(`${zh} / ${en}`);

/* 保存清单前的检查(不查「有没有人在用」—— 那要看库,在服务端查)。prev = 现在的清单。
   返回新清单;removed = 这次被删掉的 key。 */
export function cleanPositions(input: unknown, prev: Position[]): { list: Position[]; removed: string[] } {
  const arr = Array.isArray(input) ? (input as Partial<Position>[]) : null;
  if (!arr) throw err('职位清单不对', 'Invalid position list');
  if (arr.length > POS_MAX) throw err(`职位最多 ${POS_MAX} 个`, `${POS_MAX} positions at most`);
  const out: Position[] = [];
  const seen = new Set<string>(), names = new Map<string, string>();
  for (const p0 of arr) {
    const p = (p0 || {}) as Partial<Position>;
    const key = String(p.key ?? '');
    if (!KEY_RE.test(key) || seen.has(key)) throw err('职位清单不对', 'Invalid position list');
    seen.add(key);
    const old = posOf(prev, key);
    const builtin = isBuiltinPos(key);
    const name = String(p.name ?? '').replace(/\s+/g, ' ').trim();
    if (builtin && name !== old!.name) throw err(`「${old!.name}」是原来的职位,不能改名`, `“${old!.name}” is one of the original positions and cannot be renamed`);
    if (!name) throw err('职位名称要填', 'Give every position a name');
    if (name.length > POS_NAME_MAX) throw err(`职位名称最多 ${POS_NAME_MAX} 个字`, `A position name is ${POS_NAME_MAX} characters at most`);
    const nk = nameKey(name);
    if (names.has(nk)) throw err(`已经有「${names.get(nk)}」这个职位了,不能重名`, `There is already a position called “${names.get(nk)}”`);
    names.set(nk, name);
    out.push({ key, name, mentor: !!p.mentor, next: String(p.next ?? ''), builtin });
  }
  for (const b of BUILTIN_POSITIONS) if (!seen.has(b.key)) throw err(`「${b.name}」是原来的职位,不能删`, `“${b.name}” is one of the original positions and cannot be deleted`);
  /* 原来的 4 个排在前面、顺序不变;加出来的按交上来的顺序 */
  const list = [...BUILTIN_KEYS.map((k) => out.find((p) => p.key === k)!), ...out.filter((p) => !p.builtin)];
  for (const p of list) {
    if (!p.next) continue;
    if (p.next === p.key) throw err(`「${p.name}」的下一级不能是自己`, `“${p.name}” cannot be its own next level`);
    if (!seen.has(p.next)) {
      const gone = posOf(prev, p.next);   // 指向的职位这次被删了
      if (gone) throw err(`「${gone.name}」是「${p.name}」的下一级,不能删。先把「${p.name}」的下一级改掉`, `“${gone.name}” is the next level of “${p.name}” and cannot be deleted. Change the next level of “${p.name}” first`);
      throw err(`「${p.name}」的下一级不在清单里`, `The next level of “${p.name}” is not in the list`);
    }
  }
  /* 下一级不能绕成一圈(A → B → A) */
  for (const p of list) {
    const walked = new Set<string>([p.key]);
    for (let k = p.next; k; k = posOf(list, k)?.next || '') {
      if (walked.has(k)) throw err(`「${p.name}」的下一级绕回来了,请检查「下一级」这一列`, `The next levels starting from “${p.name}” form a loop — please check the “Next level” column`);
      walked.add(k);
    }
  }
  return { list, removed: prev.filter((p) => !seen.has(p.key)).map((p) => p.key) };
}

/* 季度积分区间(交上来的):两格都空 = 不设;只填一格、上限不大于下限都不行 */
export type Band = { lo: number; hi: number };
export function cleanBands(input: unknown, list: Position[]): Record<string, Band | null> {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, { lo?: unknown; hi?: unknown } | null | undefined>;
  const out: Record<string, Band | null> = {};
  const blank = (x: unknown) => x === null || x === undefined || String(x).trim() === '';
  for (const p of list) {
    const b = o[p.key];
    if (!b || (blank(b.lo) && blank(b.hi))) { out[p.key] = null; continue; }
    if (blank(b.lo) || blank(b.hi)) throw err(`「${p.name}」的积分区间要两格都填(或者两格都空着 = 不设区间)`, `Fill in both ends of the range for “${p.name}” (or leave both empty for no range)`);
    const lo = Number(b.lo), hi = Number(b.hi);
    if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < 0 || hi > 1e6) throw err(`「${p.name}」的积分区间不对`, `Invalid range for “${p.name}”`);
    if (hi <= lo) throw err(`「${p.name}」的区间上限要大于下限`, `The upper end of the range for “${p.name}” must be above the lower end`);
    out[p.key] = { lo, hi };
  }
  return out;
}
export const sameBands = (a: Record<string, Band | null | undefined>, b: Record<string, Band | null | undefined>, keys: string[]) =>
  keys.every((k) => { const x = a[k] || null, y = b[k] || null; return (!x && !y) || (!!x && !!y && x.lo === y.lo && x.hi === y.hi); });

/* 一个人的「晋级条件」显示什么:
   unset  没有职位级别 → 「先选职位级别」(不再默认按 Coordinator 算)
   nonext 这个职位没有下一级 → 不显示
   todo   设了下一级但还没填条件 → 「还没设置晋级条件」
   ok     有 */
export type PromoState = 'unset' | 'nonext' | 'todo' | 'ok';
export function promoStateOf(list: PosLite[], promo: { from: string }[], level: string): PromoState {
  if (!level || !posOf(list, level)) return 'unset';
  if (!posNext(list, level)) return 'nonext';
  return promo.some((p) => p.from === level) ? 'ok' : 'todo';
}
