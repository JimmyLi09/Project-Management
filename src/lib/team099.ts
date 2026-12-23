/* ===== REQ-099 · 团队培训规划 ↔ 个人计划(纯计算,前后端、单元测试都用)=====
   ① 自动汇总成「要求」(只有新加坡 PM 团队那一块):
      同一个模块(管理模块或技能模块)在 N 个或更多人的「定稿的个人计划 / 待补训」里、并且都还没过关 → 系统生成一条要求
      (谁提的 =「系统汇总」,带着模块和这几个人)。N 在「规则设置 · 团队培训」里,出厂 3。
      · 这个模块已经有一条「待回复」或「已排进计划、还没开」的系统要求 → 不再生成;名单变了就更新那一条的人名;
      · 人数降到 N 以下:还没回复的那条自动撤回;已经排进计划的不动;
      · 负责人回复「不排」、或这一场开完以后(那条要求 = 已完成):名单里的这些人不再为这个模块重复汇总 ——
        要再有 N 个「新的人」才会生成下一条(不然负责人刚回复完,下一秒又冒出同一条)。
   ② 场次挂模块和教材(两块都有,都是选填):模块 = 模块库里的管理模块 / 技能模块;教材 = 知识库文档(选了模块默认带出模块的教材)。
   ③ 和个人计划的联动(只有新加坡那一块,深圳按组、没有个人):
      场次不往个人计划里写东西 —— 计划的格子每次从团队培训那边现取(lib/plan092 的 planCells),所以改时间、改对象、删掉都自动跟着变;
      标「已完成」后:参加了的人那一格 = 完成;没参加的 = 「没参加」,不算落后。
      参加团队培训不等于模块过关:带教人做过关检查时,页面提示「他参加了 … 的团队培训」。 */
type Lang = 'zh' | 'en';

export const AUTO_BY = '系统汇总';                      // 存在 tp_requests.by 里(回退后老代码照样显示这四个字)
export const AUTO_BY_EN = 'System summary';

/* ── 模块的写法 ──
   管理模块 M4 → 'mod:M4';技能模块 S1 → 'skill:M1'(技能模块在库里的 id 是 M1 – M7、编号才是 S1 – S7,和管理模块的 id 会撞,所以带前缀) */
export type RefKind = 'mod' | 'skill';
export const refOf = (kind: RefKind, id: string) => `${kind}:${id}`;
export function parseRef(ref: unknown): { kind: RefKind; id: string } | null {
  const m = /^(mod|skill):(.{1,40})$/.exec(String(ref ?? ''));
  return m ? { kind: m[1] as RefKind, id: m[2] } : null;
}
/* 模块库里的一个模块(管理 + 技能合在一张单子里):code = 页面上的编号(M4 / S1) */
export interface LibMod { ref: string; kind: RefKind; code: string; zh: string; en: string; docs: string[]; off: boolean }
export interface LibDoc { id: string; title: string }
export interface Lib099 { mods: LibMod[]; docs: LibDoc[] }
export function libOf(mods: { id: string; zh: string; en?: string; docs?: string[]; off?: boolean }[], courses: { id: string; code: string; zh: string; en?: string }[]): LibMod[] {
  return [
    ...mods.map((m) => ({ ref: refOf('mod', m.id), kind: 'mod' as const, code: m.id, zh: m.zh, en: m.en || m.zh, docs: [...(m.docs || [])], off: !!m.off })),
    ...courses.map((c) => ({ ref: refOf('skill', c.id), kind: 'skill' as const, code: c.code || c.id, zh: c.zh, en: c.en || c.zh, docs: [], off: false })),
  ];
}
export const modLabel = (lib: LibMod[], ref: string, lang: Lang): string => {
  const m = lib.find((x) => x.ref === ref);
  return m ? `${m.code} ${lang === 'zh' ? m.zh : m.en || m.zh}`.trim() : parseRef(ref)?.id || ref;
};
/* 选了这几个模块时默认带出的教材(模块挂的文档;去重,顺序跟着模块) */
export const docsOfMods = (lib: LibMod[], refs: string[]): string[] => [...new Set(refs.flatMap((r) => lib.find((m) => m.ref === r)?.docs || []))];
export const MODS_MAX = 8, DOCS_MAX = 12;

/* ── 系统汇总的那一句(存进 content 的是「中文 / English」;页面按当前语言现拼) ── */
export function autoText(lib: LibMod[], ref: string, people: string[]): { zh: string; en: string } {
  const n = people.length;
  return {
    zh: `${n} 人的计划里都有 ${modLabel(lib, ref, 'zh')}（${people.join('、')}），建议排一场`,
    en: `${n} people have ${modLabel(lib, ref, 'en')} in their plans (${people.join(', ')}) — consider running a session`,
  };
}
export const autoContent = (lib: LibMod[], ref: string, people: string[]) => { const x = autoText(lib, ref, people); return `${x.zh} / ${x.en}`; };

/* ── 该生成 / 更新 / 撤回哪几条 ──
   cands:现在每个模块有哪些人算数(定稿的计划或待补训里有、还没过关;顺序 = 名单的顺序)
   reqs:现有的系统要求(撤回的不算):open 待回复;planned 已排进计划、还没开;done 已完成(回复了不排,或那一场开完了) */
export interface AutoReq { id: number; ref: string; status: 'open' | 'planned' | 'done'; people: string[] }
export interface AutoPlan { create: { ref: string; people: string[] }[]; update: { id: number; people: string[] }[]; withdraw: number[] }
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
export function autoSync(cands: Record<string, string[]>, reqs: AutoReq[], min: number): AutoPlan {
  const out: AutoPlan = { create: [], update: [], withdraw: [] };
  for (const ref of [...new Set([...Object.keys(cands), ...reqs.map((r) => r.ref)])].sort()) {
    const mine = reqs.filter((r) => r.ref === ref);
    const covered = new Set(mine.filter((r) => r.status === 'done').flatMap((r) => r.people));
    const now = (cands[ref] || []).filter((n) => !covered.has(n));
    const live = mine.filter((r) => r.status !== 'done');
    if (!live.length) { if (now.length >= min) out.create.push({ ref, people: now }); continue; }
    for (const r of live) {
      if (now.length < min) { if (r.status === 'open') out.withdraw.push(r.id); continue; }   // 已经排进计划的不动
      if (!same(r.people, now)) out.update.push({ id: r.id, people: now });
    }
  }
  return out;
}

/* ── 过关检查时的提示:他参加过的、挂了这个模块的最近一场 ── */
export interface TeamHint { id: number; month: string; week: number; content: string }
export function attendedHints(list: { id: number; month: string; week: number; content: string; done: boolean; attended: boolean; mods: string[] }[]): Record<string, TeamHint> {
  const out: Record<string, TeamHint> = {};
  const key = (x: { month: string; week: number; id: number }) => `${x.month}-${x.week || 9}-${String(x.id).padStart(9, '0')}`;
  for (const x of list) {
    if (!x.done || !x.attended) continue;
    for (const ref of x.mods) if (!out[ref] || key(out[ref]) < key(x)) out[ref] = { id: x.id, month: x.month, week: x.week, content: x.content };
  }
  return out;
}
