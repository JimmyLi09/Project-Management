/* ===== REQ-085 · 职位清单(原来写死的 4 个 PM 级别 → 可以增加) =====
   纯计算,页面、服务端、单元测试都用。
   · users.pm_level 继续存职位的 key;原来 4 个 key(coord / pm / senior / director)不变、不能改名、不能删;
   · 每个职位:名称、可不可以当带教人、下一级是谁。季度积分区间不存在这里 —— 只存一份,在 KPI 规则的 bands 里(跟着规则版本走);
   · 晋级条件还在培训配置的 promo 里:每个有「下一级」的职位一条(from = 这个职位,to = 它的下一级)。
   REQ-105(JM 12-27 / 12-31):职位分两条线 —— PM 线、工程师线,互不相通。
   · 每个职位多一个属性 line;原来的 4 个固定在 PM 线;「下一级」只能是同一条线上的职位;
   · 一个人算不算工程师,只看他的职位级别在哪条线上(不看账号角色,也不看用户管理里手填的「职位」);没选职位级别 = 和以前一样(按 PM 这边算)。 */

export type PosLine = 'pm' | 'eng';
export interface Position { key: string; name: string; mentor: boolean; next: string; builtin: boolean; line: PosLine }
/* 页面上到处要用的那一小份:key、名字、下一级(REQ-105 起带上线) */
export interface PosLite { key: string; name: string; next: string; line?: PosLine }
export const POS_LINES: { key: PosLine; zh: string; en: string }[] = [
  { key: 'pm', zh: 'PM 线', en: 'PM line' },
  { key: 'eng', zh: '工程师线', en: 'Engineer line' },
];
export const isPosLine = (x: unknown): x is PosLine => x === 'pm' || x === 'eng';
export const lineLabel = (line: PosLine, lang: 'zh' | 'en') => POS_LINES.find((l) => l.key === line)![lang];

export const BUILTIN_POSITIONS: Position[] = [
  { key: 'coord', name: 'Project Coordinator', mentor: false, next: 'pm', builtin: true, line: 'pm' },
  { key: 'pm', name: 'Project Manager', mentor: false, next: 'senior', builtin: true, line: 'pm' },
  { key: 'senior', name: 'Senior Project Manager', mentor: true, next: 'director', builtin: true, line: 'pm' },
  { key: 'director', name: 'Project Director', mentor: true, next: '', builtin: true, line: 'pm' },
];
/* REQ-090(JM 1222):3 个内置职位改了显示名,key 不变。升级时把库里存的名字也改一次(server/req090.ts),回退脚本改回去。 */
export const POS_RENAME_090: Record<string, { from: string; to: string }> = {
  pm: { from: 'PM', to: 'Project Manager' },
  senior: { from: 'Senior PM', to: 'Senior Project Manager' },
  director: { from: 'PM Director', to: 'Project Director' },
};
export const BUILTIN_KEYS = BUILTIN_POSITIONS.map((p) => p.key);
export const isBuiltinPos = (key: string) => BUILTIN_KEYS.includes(key);
/* 升级时自动加的那一个:区间空、不可当带教人、没有下一级,等 PD / BD 填(REQ-105 升级时把下一级设成 Senior Engineer) */
export const ENGINEER: Position = { key: 'engineer', name: 'Engineer', mentor: false, next: '', builtin: false, line: 'eng' };
/* REQ-105 升级时加的两个(工程师线出厂三级:Junior Engineer → Engineer → Senior Engineer)。不是内置职位:可以改名;没人在用可以删 */
export const JR_ENGINEER: Position = { key: 'jr_engineer', name: 'Junior Engineer', mentor: false, next: 'engineer', builtin: false, line: 'eng' };
export const SR_ENGINEER: Position = { key: 'sr_engineer', name: 'Senior Engineer', mentor: true, next: '', builtin: false, line: 'eng' };
export const POS_MAX = 30;        // 清单最多 30 个职位
export const POS_NAME_MAX = 40;   // 名称最多 40 个字

export const defaultPositions = (): Position[] => BUILTIN_POSITIONS.map((p) => ({ ...p }));
export const posOf = <T extends { key: string }>(list: T[], key: string): T | null => list.find((p) => p.key === key) || null;
export const posName = (list: { key: string; name: string }[], key: string) => posOf(list, key)?.name || '';
/* 这个职位在哪条线上('' = 清单里没有这个职位)。库里还没存「线」的(REQ-105 之前加的):engineer 是工程师线,别的都是 PM 线 */
export const lineOfPos = (p: { key: string; line?: unknown }): PosLine => (isPosLine(p.line) ? p.line : p.key === ENGINEER.key ? 'eng' : 'pm');
/* 下面几个只看 key 和线,页面上各种形状的职位清单都能传 */
type LineList = { key: string; name?: string; line?: unknown }[];
export const lineOf = (list: LineList, key: string): PosLine | '' => { const p = posOf(list, key); return p ? lineOfPos(p) : ''; };
/* 这个职位级别是不是在工程师线上(没选职位级别、职位已经不在清单里 = 不是) */
export const isEngLevel = (list: LineList, level: string | null | undefined) => !!level && lineOf(list, level) === 'eng';
/* 一个人现在算哪一边:职位级别在工程师线上 = 工程师这边;其余(包括没选)= PM 这边 */
export const sideOf = (list: LineList, level: string | null | undefined): PosLine => (isEngLevel(list, level) ? 'eng' : 'pm');
/* 把职位级别从 from 改成 to 是不是换了一边(转岗,要二次确认) */
export const crossesLine = (list: LineList, from: string | null | undefined, to: string | null | undefined) => sideOf(list, from) !== sideOf(list, to);
/* 换线(转岗)时页面上问的那一句。from 空 = 以前没选职位级别(在 PM 这边) */
export function lineChangeAsk(list: LineList, who: string, from: string | null | undefined, to: string | null | undefined, lang: 'zh' | 'en'): string {
  const side = sideOf(list, to);
  const nm = (k: string | null | undefined, zh: boolean) => (k && posOf(list, k)?.name) || (zh ? '没选' : 'not set');
  if (lang === 'zh') {
    return [
      `把 ${who} 的职位级别从「${nm(from, true)}」(${lineLabel(sideOf(list, from), 'zh')})改成「${nm(to, true)}」(${lineLabel(side, 'zh')})= 转岗。`,
      side === 'eng'
        ? '· 转到工程师线以后:不再出现在 PM 的 KPI 看板、每月 1 对 1、季度评估、Sales 季度反馈、管理行为打分名单里;成长档案里没有 KPI 这一块。'
        : '· 转到 PM 线以后:重新出现在 PM 的 KPI 看板和各个名单里,以前的 KPI 记录都还在。',
      '· 原来那条线上的记录(KPI、培训、能力矩阵)都留着,改回去就重新出现。',
      '· 账号角色、项目里的权限、带教人都不变。',
      '确定转岗?',
    ].join('\n');
  }
  return [
    `Changing ${who} from “${nm(from, false)}” (${lineLabel(sideOf(list, from), 'en')}) to “${nm(to, false)}” (${lineLabel(side, 'en')}) is a transfer to the other line.`,
    side === 'eng'
      ? '· On the engineer line they no longer appear on the PM KPI board, the monthly 1-on-1, quarterly review, Sales quarterly feedback or management-behaviour scoring lists, and their growth profile has no KPI section.'
      : '· On the PM line they appear on the PM KPI board and lists again; their earlier KPI records are all still there.',
    '· Records from the line they leave (KPI, training, matrix) are kept and show again if they are moved back.',
    '· Account role, project permissions and mentor do not change.',
    'Go ahead with the transfer?',
  ].join('\n');
}
/* 下一级(指向的职位已经不在清单里、或者不在同一条线上 = 没有下一级) */
export const posNext = (list: PosLite[], key: string) => {
  const p = posOf(list, key), n = p?.next || '';
  const t = n ? posOf(list, n) : null;
  return p && t && lineOfPos(t) === lineOfPos(p) ? n : '';
};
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
    if (name) out.push({ key, name, mentor: !!p.mentor, next: typeof p.next === 'string' ? p.next : '', builtin: false, line: lineOfPos({ key, line: p.line }) });
  }
  const by = new Map(out.map((p) => [p.key, p]));
  /* 下一级:不能是自己、要在清单里、要在同一条线上(REQ-105:两条线互不相通) */
  for (const p of out) if (p.next === p.key || by.get(p.next)?.line !== p.line) p.next = '';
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
    /* REQ-105:线。原来的 4 个固定 PM 线;新加的职位必须选;已有的职位不带这一项 = 不改 */
    if (p.line !== undefined && p.line !== null && !isPosLine(p.line)) throw err('职位清单不对', 'Invalid position list');
    if (builtin && p.line && p.line !== 'pm') throw err(`「${old!.name}」是原来的职位,只能在 PM 线上`, `“${old!.name}” is one of the original positions and stays on the PM line`);
    if (!old && !isPosLine(p.line)) throw err(`「${name || '新职位'}」要选在哪条线上(PM 线 / 工程师线)`, `Choose a line for “${name || 'the new position'}” (PM line / Engineer line)`);
    const line: PosLine = builtin ? 'pm' : isPosLine(p.line) ? p.line : old!.line;
    if (builtin && name !== old!.name) throw err(`「${old!.name}」是原来的职位,不能改名`, `“${old!.name}” is one of the original positions and cannot be renamed`);
    if (!name) throw err('职位名称要填', 'Give every position a name');
    if (name.length > POS_NAME_MAX) throw err(`职位名称最多 ${POS_NAME_MAX} 个字`, `A position name is ${POS_NAME_MAX} characters at most`);
    const nk = nameKey(name);
    if (names.has(nk)) throw err(`已经有「${names.get(nk)}」这个职位了,不能重名`, `There is already a position called “${names.get(nk)}”`);
    names.set(nk, name);
    out.push({ key, name, mentor: !!p.mentor, next: String(p.next ?? ''), builtin, line });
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
    /* REQ-105:两条线互不相通 */
    const t = out.find((x) => x.key === p.next)!;
    if (t.line !== p.line) {
      throw err(`「${p.name}」在${lineLabel(p.line, 'zh')}上,下一级只能选同一条线上的职位(「${t.name}」在${lineLabel(t.line, 'zh')}上)`,
        `“${p.name}” is on the ${lineLabel(p.line, 'en')}; its next level must be on the same line (“${t.name}” is on the ${lineLabel(t.line, 'en')})`);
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

/* ── REQ-105 升级(纯计算):给清单补上「线」、加工程师线的两个职位、Engineer 的下一级设成 Senior Engineer ──
   raw = 库里 positions 那一行现在的内容(REQ-105 之前没有 line)。不改任何职位的名字、可不可以当带教人;PM 线上的「下一级」不动。
   · 已经有同名的职位(PD / BD 自己加过「Senior Engineer」/「Junior Engineer」)→ 不再加一个重名的,就用那一个(挪到工程师线);
   · Engineer 的下一级:空的 → Senior Engineer;已经是工程师线上的职位 → 不动;指到别的线上 → 改成 Senior Engineer(报告里写);
   · Junior Engineer 的下一级:新加的 = Engineer;沿用已有的那一个时,只有它的下一级空着、或者指到别的线上才设成 Engineer。 */
export interface Upgrade105 {
  list: Position[];
  added: string[];                                           // 这次新加的职位的 key
  reused: { key: string; name: string; was: PosLine }[];     // 沿用了已有的同名职位(was = 它原来算哪条线)
  nextChanged: { key: string; name: string; from: string; to: string }[];   // 「下一级」被改了的(from / to 是 key,'' = 没有)
  engineerMissing: boolean;                                  // 清单里没有 engineer(PD / BD 删掉了):不加回来,只在报告里写
  jr: string; sr: string;                                    // 工程师线上 Junior / Senior Engineer 这两个职位的 key(新加的或沿用的;'' = 没加成)
}
export function upgrade105(raw: unknown): Upgrade105 {
  const before = normPositions(raw);
  const list = before.map((p) => ({ ...p }));
  const added: string[] = [], reused: Upgrade105['reused'] = [], nextChanged: Upgrade105['nextChanged'] = [];
  const rawNext = new Map((Array.isArray(raw) ? (raw as Partial<Position>[]) : []).filter((p) => p && typeof p.key === 'string').map((p) => [p.key as string, typeof p.next === 'string' ? p.next : '']));
  const byName = (name: string) => list.find((p) => !p.builtin && nameKey(p.name) === nameKey(name)) || null;
  const take = (def: Position): Position | null => {
    const same = byName(def.name);
    if (same) { if (same.key !== def.key || same.line !== 'eng') reused.push({ key: same.key, name: same.name, was: same.line }); same.line = 'eng'; return same; }
    if (list.some((p) => p.key === def.key) || list.length >= POS_MAX) return null;   // key 被占了、或者清单满了:不加(报告里看得出来)
    const p = { ...def, next: '' };
    list.push(p); added.push(p.key);
    return p;
  };
  const eng = list.find((p) => p.key === ENGINEER.key) || null;
  if (eng) eng.line = 'eng';
  const sr = take(SR_ENGINEER), jr = take(JR_ENGINEER);
  const setNext = (p: Position | null, to: Position | null) => {
    if (!p || !to || p.key === to.key) return;
    const old = rawNext.get(p.key) || '';
    const t = old ? list.find((x) => x.key === old) : null;
    if (t && t.line === 'eng' && t.key !== p.key) { p.next = old; return; }   // 已经指着工程师线上的职位:不动
    /* 不能绕成圈:to 顺着下一级走不能回到 p */
    for (let k = to.key, n = 0; k && n < POS_MAX; n++) { if (k === p.key) return; k = list.find((x) => x.key === k)?.next || ''; }
    p.next = to.key;
  };
  setNext(eng, sr);
  setNext(jr, eng);
  /* 下一级不在同一条线上的清掉(两条线互不相通);和升级前不一样的都记下来 */
  const by = new Map(list.map((p) => [p.key, p]));
  for (const p of list) {
    if (p.next && by.get(p.next)?.line !== p.line) p.next = '';
    const old = rawNext.get(p.key) || '';
    const was = old && old !== p.key && by.has(old) ? old : '';   // 升级前实际生效的下一级(指着不存在的职位 = 没有)
    if (was !== p.next && !added.includes(p.key)) nextChanged.push({ key: p.key, name: p.name, from: was, to: p.next });
  }
  return { list, added, reused, nextChanged, engineerMissing: !eng, jr: jr?.key || '', sr: sr?.key || '' };
}
