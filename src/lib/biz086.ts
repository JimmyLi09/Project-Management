/* ===== REQ-086 · 7 个业务以外,PD / BD 可以再加培训业务 =====
   纯计算,服务端、页面和单元测试共用:
   · 名字的检查(中文必填、最多 20 个字;English 可以不填 = 用中文;不能和已有的业务重名 —— 全角 / 半角、大小写、空格不算差别)
   · key 的生成:x + 5 位小写字母 / 数字,不和 7 个业务、G、overview、other、main、已有的新业务撞
   · 一条标准路径(和 7 个业务的结构一样,PD / BD 在「路径与评分表」里改):
       关 2 → 了解:读资料(几篇知识库文档由 PD / BD 选)+ 小测验
       关 3-1 → 可协助:跟 1 个项目 + 模拟接 brief + 模拟写邮件
       关 3-2 → 可独立:协助 1 个项目 + 独立带 1 个项目 + 项目复盘讲解
   新加的业务不进:新人期全业务轮岗、转正条件、综合笔试抽题、入职自评问卷、派项目限制、知识库的业务分类。 */
import { KB_BIZ } from './bizMap';
import { TRAIN_BIZ_KEYS, type TStage, type XBiz } from './train';
import { ROTATION_DUE_DAY } from './train068cfg';

export const BIZX_CFG_KEY = 'bizx';          // tr_config 里的一行
export const NAME_MAX = 20;                  // 中文名最多 20 个字
export const NAME_EN_MAX = 40;               // English 最多 40 个字符(文档没写,开发定)
export const BIZX_MAX = 30;                  // 最多加 30 个(开发定)
export const RESERVED_KEYS = new Set<string>([...TRAIN_BIZ_KEYS, 'G', 'overview', 'other', 'main']);
export type Msg = { zh: string; en: string };

/* 比名字:全角 / 半角、大小写、空格都不算差别(和 REQ-084 认题库名的规则一样) */
export const nameKey = (s: string) => String(s ?? '').normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const clip = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
export const charLen = (s: string) => [...s].length;

export interface XBizRow extends XBiz { stages: TStage[]; at: number; by: string }

/* 已有的业务(7 个 + 「总览」「其他业务」+ 新加的;改名时不算自己) */
function taken(list: XBiz[], self?: string): { zh: string; en: string }[] {
  return [...KB_BIZ.map((b) => ({ zh: b.zh, en: b.en })), ...list.filter((x) => x.key !== self).map((x) => ({ zh: x.zh, en: x.en || x.zh }))];
}
/* 检查名字;没问题返回 null。zh / en 先去掉首尾空格、连续空格并成一个 */
export function checkBizName(list: XBiz[], zh0: unknown, en0: unknown, self?: string): Msg | null {
  const zh = clip(zh0), en = clip(en0);
  if (!zh) return { zh: '中文名必填', en: 'A Chinese name is required' };
  if (charLen(zh) > NAME_MAX) return { zh: `中文名最多 ${NAME_MAX} 个字`, en: `The Chinese name can be at most ${NAME_MAX} characters` };
  if (charLen(en) > NAME_EN_MAX) return { zh: `English 最多 ${NAME_EN_MAX} 个字符`, en: `The English name can be at most ${NAME_EN_MAX} characters` };
  const all = taken(list, self);
  for (const n of [zh, en || zh]) {
    const hit = all.find((b) => nameKey(b.zh) === nameKey(n) || nameKey(b.en) === nameKey(n));
    if (hit) return { zh: `和已有的业务「${hit.zh}」重名了,换一个名字`, en: `That name is already used by the service “${hit.en}” — pick another name` };
  }
  return null;
}
export const cleanName = (zh: unknown, en: unknown) => ({ zh: clip(zh), en: clip(en) || clip(zh) });

/* key:x + 5 位小写字母 / 数字 */
export function newBizKey(used: Iterable<string>, rnd: () => number = Math.random): string {
  const taken = new Set([...RESERVED_KEYS, ...used]);
  for (let i = 0; i < 1000; i++) {
    let k = 'x';
    for (let j = 0; j < 5; j++) k += '0123456789abcdefghijklmnopqrstuvwxyz'[Math.floor(rnd() * 36) % 36];
    if (!taken.has(k)) return k;
  }
  throw new Error('生成不了新的业务编号 / Could not create a new service key');
}
export const isBizxKey = (k: unknown): k is string => typeof k === 'string' && /^x[0-9a-z]{5}$/.test(k) && !RESERVED_KEYS.has(k);

/* 标准路径(名字放进步骤文字里;改名时 renameStages 把旧名字换成新名字) */
export function customStages(zh: string, en0: string): TStage[] {
  const en = en0 || zh;
  return [
    { id: 's2', zh: '读资料', en: 'Reading', dueDay: ROTATION_DUE_DAY, upZh: `${zh} → 了解`, upEn: `${en} → Aware`,
      steps: [{ id: 'read', kind: 'doc', docIds: [], zh: `读资料:${zh}的知识库文档(读哪几篇由 PD / BD 选)`, en: `Read the ${en} knowledge-base documents (chosen by PD / BD)` }],
      gate: [{ id: 'quiz', kind: 'quiz', zh: `${zh} 小测验`, en: `${en} quiz` }] },
    { id: 's3', zh: '跟项目', en: 'Shadow a project', dueDay: 45, upZh: `${zh} → 可协助`, upEn: `${en} → Can assist`,
      steps: [{ id: 'shadow', kind: 'task', project: 'shadow', zh: `跟 1 个${zh}的真实项目(参加交接会、看完每个确认节点)`, en: `Shadow 1 real ${en} project (join the handover, follow every sign-off)` }],
      gate: [
        { id: 'brief', kind: 'sim', rubric: 'simBrief', zh: '模拟接 brief', en: 'Simulation: take a brief' },
        { id: 'email', kind: 'sim', rubric: 'simEmail', zh: '模拟写邮件', en: 'Simulation: write an email' },
      ] },
    { id: 's4', zh: '独立带项目', en: 'Run a project', dueDay: 90, upZh: `${zh} → 可独立`, upEn: `${en} → Independent`,
      steps: [
        { id: 'assist', kind: 'task', project: 'assist', zh: '协助 1 个项目:至少负责 2 个节点(如收资料、发小样)', en: 'Assist on 1 project: own at least 2 milestones (e.g. collect info, send samples)' },
        { id: 'lead', kind: 'task', project: 'owner', zh: `独立带 1 个 Coordinator 级${zh}项目,带教人旁听`, en: `Lead 1 coordinator-level ${en} project with your mentor sitting in` },
      ],
      gate: [{ id: 'review', kind: 'present', rubric: 'present', zh: '项目复盘讲解:做了什么、哪里出问题、修改了几轮、下次怎么做', en: 'Project review: what was done, what went wrong, how many rounds, what to do next time' }] },
  ];
}
/* 改名:这条路径的文字里出现的旧名字换成新名字(中文换中文、English 换 English);别的不动 */
export function renameStages(stages: TStage[], from: { zh: string; en: string }, to: { zh: string; en: string }): TStage[] {
  const rz = (s: string) => (from.zh && from.zh !== to.zh ? s.split(from.zh).join(to.zh) : s);
  const re = (s: string) => (from.en && from.en !== to.en ? s.split(from.en).join(to.en) : s);
  return stages.map((s) => ({
    ...s, zh: rz(s.zh), en: re(s.en), upZh: rz(s.upZh), upEn: re(s.upEn),
    steps: s.steps.map((x) => ({ ...x, zh: rz(x.zh), en: re(x.en) })),
    gate: s.gate.map((x) => ({ ...x, zh: rz(x.zh), en: re(x.en) })),
  }));
}
/* 这个业务的记录用到的 key 前缀(tr_assess / tr_marks / tr_passes / tr_quiz 的 key 都是「业务.关.步骤」) */
export const keyPrefix = (biz: string) => `${biz}.`;

/* 不能删的原因(删之前查到的用量);都是 0 才能删 */
export interface BizUsage { levels: number; tracks: number; records: number; quiz: number; acts: number; promo: number }
export function delBlockers(u: BizUsage): Msg[] {
  const out: Msg[] = [];
  if (u.levels) out.push({ zh: `${u.levels} 人在这个业务上有级别或级别记录`, en: `${u.levels} people have a level or level history in it` });
  if (u.tracks) out.push({ zh: `${u.tracks} 人开了这条路径`, en: `${u.tracks} people have this track open` });
  if (u.records) out.push({ zh: `有 ${u.records} 条学习 / 评估记录`, en: `${u.records} learning / assessment records exist` });
  if (u.acts) out.push({ zh: `有 ${u.acts} 条动作明细 / 升级申请`, en: `${u.acts} action details / upgrade requests exist` });
  if (u.quiz) out.push({ zh: `题库里有 ${u.quiz} 题`, en: `its question bank has ${u.quiz} questions` });
  if (u.promo) out.push({ zh: `${u.promo} 条晋级条件用到了它`, en: `${u.promo} promotion rule(s) use it` });
  return out;
}
