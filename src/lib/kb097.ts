/* ===== REQ-097 · 知识库:两个标签、每篇文档的「关联」、谁读过、改版提醒重读(纯函数,页面和服务端共用) =====
   - 「项目管理工作法」= 总览 × G「员工培训」里的文档,按 PD / BD 排的顺序;空的时候显示要录入哪些(附录 J)。
   - 读没读过:每次打开记「最近一次打开的时间」和「打开时的版本号」。升级前的记录没有版本号 ——
     按「打开的时间」和「现在这一版是什么时候存的」比:之后没改过 = 读过现在这一版;改过 = 读的是旧版。
   - 「打开过才能勾」的老规则不看这些:读过任何一版都算打开过(还是看有没有那一行)。 */

export const METHOD_BIZ = 'overview';
export const METHOD_SEC = 'G';
export const isMethodDoc = (d: { biz?: string | null; sec?: string | null }) => d.biz === METHOD_BIZ && d.sec === METHOD_SEC;

/* 附录 J:「项目管理工作法」要录入的文档(只在这个标签还是空的时候显示;正文由 JM / PD 录,不是开发任务) */
export interface MethodTodo { zh: string; en: string; whatZh: string; whatEn: string; useZh: string; useEn: string; title: string }
export const METHOD_TODO: MethodTodo[] = [
  { zh: '五问汇报', en: 'Five-question report', title: '五问汇报',
    whatZh: '发生了什么、影响、已做、建议、需要的支持', whatEn: 'What happened, the impact, what has been done, what you suggest, the support you need',
    useZh: 'M0;定级第 3 步', useEn: 'M0; placement step 3' },
  { zh: '三级授权与四问自检', en: 'Three authority levels and the four-question self-check', title: '三级授权与四问自检',
    whatZh: 'Level 1 / 2 / 3 的定义和判断方法', whatEn: 'What Level 1 / 2 / 3 mean and how to tell which one applies',
    useZh: 'M0;晋级路线「能自己决定什么」', useEn: 'M0; “what you can decide yourself” on the ladder' },
  { zh: 'PM 标准工作法', en: 'The standard PM method', title: 'PM 标准工作法',
    whatZh: 'Understand → Define → Plan → Execute → Control → Deliver → Close', whatEn: 'Understand → Define → Plan → Execute → Control → Deliver → Close',
    useZh: '全部管理模块', useEn: 'Every management module' },
  { zh: '核心笔记', en: 'Core notes', title: '核心笔记',
    whatZh: '6 条日常做法 + 4 个《Making Things Happen》模型,共 10 条', whatEn: '6 everyday practices + 4 models from “Making Things Happen” — 10 in all',
    useZh: '复习', useEn: 'Revision' },
  { zh: '问答卡', en: 'Q&A cards', title: '问答卡',
    whatZh: '14 张,热身和复习用', whatEn: '14 cards for warm-up and revision',
    useZh: '每周带教', useEn: 'Weekly coaching' },
  { zh: '案例库', en: 'Case library', title: '案例库',
    whatZh: 'LED 延误、渲染后改角度、现场条件不具备,共 3 个', whatEn: 'LED delay, an angle changed after rendering, a site that was not ready — 3 cases',
    useZh: '关 3-1 / 3-2', useEn: 'Stages 3-1 / 3-2' },
  { zh: 'M1 – M8 教材', en: 'M1 – M8 reading', title: '',
    whatZh: '每个模块一篇:产出模板 + 过关标准', whatEn: 'One per module: the output template + the pass standard',
    useZh: '个人计划', useEn: 'Personal plan' },
];

/* ── 工作法文档的顺序:排过的按排的;没排过的(新加的)放后面,按建的先后 ── */
export function sortMethod<T extends { id: string; createdAt: number }>(docs: T[], order: string[]): T[] {
  const at = new Map(order.map((id, i) => [id, i]));
  return [...docs].sort((a, b) => {
    const x = at.get(a.id), y = at.get(b.id);
    if (x != null && y != null) return x - y;
    if (x != null) return -1;
    if (y != null) return 1;
    return a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1);
  });
}
/* 把一篇往上 / 往下挪一格;挪不动(已经在头 / 尾、不在里面)返回原样 */
export function moveOrder(ids: string[], id: string, dir: -1 | 1): string[] {
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const out = [...ids];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/* ── 读没读过 ── */
export type ReadState = 'cur' | 'old' | 'none';
export interface ReadRow { at: number; ver: number | null; lastAt: number | null }
/* doc.verAt = 现在这一版是什么时候存的(不是附件 / 标签变动的时间) */
export function readState(r: ReadRow | null | undefined, doc: { version: number; verAt: number }): ReadState {
  if (!r) return 'none';
  if (r.ver != null) return r.ver >= doc.version ? 'cur' : 'old';
  return r.at >= doc.verAt ? 'cur' : 'old';
}
export const READ_TEXT: Record<ReadState, [string, string]> = {
  cur: ['读过现在这一版', 'Read the current version'],
  old: ['读的是旧版', 'Read an older version'],
  none: ['还没读', 'Not read yet'],
};
export const MY_READ_TEXT: Record<ReadState, [string, string]> = {
  cur: ['我读过现在这一版', 'I have read the current version'],
  old: ['我读的是旧版', 'I read an older version'],
  none: ['我还没读', 'I have not read it yet'],
};

/* ── 「用在」:系统算出来的,不用人填 ── */
export interface UsedStage { kind: 'stage'; track: string; sid: string; step: string; how: 'doc' | 'docset' | 'map'; sec: string; zh: string; en: string }
export interface UsedMod { kind: 'mod'; id: string; zh: string; en: string; off: boolean }
export interface UsedTeam { kind: 'team'; id: number; block: string; month: string; week?: number; content: string }      // REQ-099:挂了这篇当教材的团队培训场次
export interface UsedExtra { kind: 'extra'; id: number; user: string; text: string; done: boolean }          // REQ-087 的额外培训内容
export type UsedIn = UsedStage | UsedMod | UsedTeam | UsedExtra;

export interface LinkCard { id: string; seq: number; title: string; titleEn: string; via: 'biz' | 'doc' }
export interface Reader { name: string; state: ReadState }
export interface DocLinks {
  used: UsedIn[];
  extraMore: number;                 // 另外还有几条额外培训内容指定了它(给别人的,名字不给)
  quiz: { biz: string; n: number } | null;   // 这个业务的小测验有几题(只按业务显示,题目不挂到文档)
  cards: LinkCard[] | null;          // null = 这个账号看不到情境卡
  readers: Reader[] | null;          // null = 只看自己的;PD / BD = 要读这篇的所有人;带教人 = 自己带的人里要读的
  mine: ReadState;                   // 我自己
  need: boolean;                     // 我要不要读这篇
  ver: { version: number; at: number; by: string };
}

/* 「请重读」的一条提醒(每人每篇只有一条) */
export interface Reread { docId: string; title: string; titleEn: string; ver: number; at: number; by: string }

/* 培训要用但还没有文档的板块(PD / BD 才有) */
export interface SecNeed { biz: string; sec: string; stage: string }   // stage = '1' / '2' / '3-1'…(关几)
export interface KbMeta {
  admin: boolean;
  stale: string[];                   // 对我来说「改版后还没重读」的文档
  reread: Reread[];                  // 我还没处理的「请重读」
  need: SecNeed[];                   // PD / BD:别人 = []
  order: string[];                   // 工作法文档的顺序
}
export const needOf = (need: SecNeed[], biz: string, sec: string) => need.filter((x) => x.biz === biz && x.sec === sec).map((x) => x.stage);
