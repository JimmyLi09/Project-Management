/* ===== REQ-091 · 模块库:管理模块 M0 – M8(并入原必修模块)、技能模块 S1 – S7(原 6 个月课程)=====
   纯计算和出厂内容,前后端、单元测试都用;不碰数据库。

   管理模块:
   · 出厂 9 个(附录 B);PD / BD 可以改文字、挂教材、新增(编号接着往下排)、停用。
   · M3、M5、M7 各带一个「实操任务」= 原必修模块 m3、m2、m1(cfg.modules 里的任务说明、评分表、评分要点原样留着,打分还是 moduleScore)。
   · 一个人的一个模块怎么算过关:过关检查过了(带教人 / PD / BD 对照过关标准点「过关」,必须写依据);带实操任务的还要实操任务评分通过。
   · 谁要修:M0、M3、M5、M7 —— 所有在新人期的人(出关考核的前提);其余由带教人 / PD / BD「开模块」。
   · 出关考核的前提:原来「3 个必修模块通过」→「M0、M3、M5、M7 通过」。
     JM 12/23:升级前已经通过原来 3 个必修模块的人,这一条默认算满足(出关考核的状态和升级前一样);
     PD / BD(含 FW)可以对任何人把这一条在「算满足」和「按实际算」之间改,要写原因,每次留记录。
   管理模块过没过不卡业务关卡(只有上面这 4 个卡出关考核)。

   技能模块:原来 7 门课程只改编号(M1 – M6、PS → S1 – S7);课程的 id、课次、点名、考核、学员名单都不动。 */

export interface MMod {
  id: string;                 // M0、M1…… 新增的接着往下排
  zh: string; en: string;
  outZh: string; outEn: string;       // 产出
  passZh: string; passEn: string;     // 过关标准
  noteZh: string; noteEn: string;     // 说明(选填)
  docs: string[];                     // 教材:知识库文档 id,0 到多篇
  task: string;                       // 带的实操任务 = cfg.modules 里的 id(m1 / m2 / m3);没有 = ''
  off?: boolean;                      // 停用
}

/* 出关考核的前提、不能停用;原必修模块并进哪个 */
export const CORE_MODS = ['M0', 'M3', 'M5', 'M7'] as const;
export const isCoreMod = (id: string) => (CORE_MODS as readonly string[]).includes(id);
export const TASK_OF: Record<string, string> = { M3: 'm3', M5: 'm2', M7: 'm1' };
export const MOD_OF_TASK: Record<string, string> = { m3: 'M3', m2: 'M5', m1: 'M7' };

const m = (id: string, zh: string, en: string, outZh: string, outEn: string, passZh: string, passEn: string, noteZh = '', noteEn = ''): MMod =>
  ({ id, zh, en, outZh, outEn, passZh, passEn, noteZh, noteEn, docs: [], task: TASK_OF[id] || '' });

export const DEFAULT_MODS: MMod[] = [
  m('M0', '五问汇报 + 四问授权', 'Five-question report + four-question delegation', '—（所有人必修）', '— (compulsory for everyone)',
    '能说出五问和四问，并用在一次真实汇报上', 'Can state the five questions and the four questions, and has used them in one real report'),
  m('M1', '项目目标与需求', 'Project goals and requirements', 'Project Brief', 'Project Brief', '六项齐全并经确认', 'All six items present and confirmed'),
  m('M2', '规划与拆解', 'Planning and breakdown', 'WBS + Programme', 'WBS + Programme', '有负责人和日期、标出关键路径、留缓冲', 'Owners and dates set, critical path marked, buffer allowed'),
  m('M3', '协作与沟通', 'Collaboration and communication', 'Meeting Minutes + Action List', 'Meeting Minutes + Action List',
    '当天发出、行动有人有日期', 'Sent the same day; every action has an owner and a date',
    '并入原必修模块「客户沟通」：模拟一次客户会议（主持、记录、当天发 E2）', 'Includes the former compulsory module “Client communication”: a simulated client meeting (chair, take notes, send E2 the same day)'),
  m('M4', '风险与问题', 'Risks and issues', 'Risk & Issue Register', 'Risk & Issue Register', '前三大风险有触发条件、措施、负责人', 'The top three risks each have a trigger, a response and an owner'),
  m('M5', '决策与解决问题', 'Decisions and problem solving', 'Decision Paper', 'Decision Paper', '五问格式、两个方案、明确建议', 'Five-question format, two options, a clear recommendation',
    '并入原必修模块「专业评估」：客户提要求先判断可行性（3 个案例）', 'Includes the former compulsory module “Professional assessment”: judge feasibility before agreeing to a client request (3 cases)'),
  m('M6', '供应商与交付', 'Suppliers and delivery', 'Recovery Plan', 'Recovery Plan', '写清关键路径影响、保住交付日期或升级', 'States the impact on the critical path; protects the delivery date or escalates'),
  m('M7', '客户变更与范围', 'Client changes and scope', 'Change Log', 'Change Log', '三项影响 + 客户书面确认', 'Three impacts stated + written client confirmation',
    '并入原必修模块「意见转指令」：把客户原话改写成编号清单（30 分钟）', 'Includes the former compulsory module “Turning comments into instructions”: rewrite the client\'s words as a numbered list (30 minutes)'),
  m('M8', '复盘与改善', 'Review and improvement', 'Project Close-out', 'Project Close-out', '验收、缺陷、文件齐全 + 一条改进', 'Acceptance, defects and documents complete + one improvement'),
];

const MOD_ID = /^M(\d{1,3})$/;
export const modNo = (id: string) => { const x = MOD_ID.exec(id); return x ? Number(x[1]) : -1; };
export const nextModId = (list: Pick<MMod, 'id'>[], used: string[] = []) => `M${Math.max(-1, ...list.map((x) => modNo(x.id)), ...used.map(modNo)) + 1}`;
const str = (x: unknown, n: number) => String(x ?? '').trim().slice(0, n);

/* 读配置:只留认识的字段;编号不合规、重复的丢掉;4 个出关前提的模块一定在、不能停用;实操任务的对应固定(不能改挂) */
export function normMods(raw: unknown): MMod[] {
  const seen = new Set<string>();
  const out: MMod[] = [];
  for (const x of Array.isArray(raw) ? (raw as Partial<MMod>[]) : []) {
    const id = str(x?.id, 8);
    if (!MOD_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    const zh = str(x.zh, 80), en = str(x.en, 120);
    if (!zh && !en) continue;
    out.push({
      id, zh: zh || en, en: en || zh, outZh: str(x.outZh, 200), outEn: str(x.outEn, 200), passZh: str(x.passZh, 400), passEn: str(x.passEn, 400), noteZh: str(x.noteZh, 600), noteEn: str(x.noteEn, 600),
      docs: [...new Set((Array.isArray(x.docs) ? x.docs : []).map((y) => str(y, 60)).filter(Boolean))].slice(0, 20),
      task: TASK_OF[id] || '', ...(x.off && !isCoreMod(id) ? { off: true } : {}),
    });
  }
  for (const d of DEFAULT_MODS) if (isCoreMod(d.id) && !seen.has(d.id)) out.push({ ...d });
  return out.sort((a, b) => modNo(a.id) - modNo(b.id));
}

/* ── 每个人 ── */
export type CheckResult = 'ask' | 'pass' | 'fail';   // ask = 本人点「做完了,请检查」
export interface ModCheck { id: number; user: string; mod: string; result: CheckResult; basis: string; by: string; at: number }
export interface ModOpen { mod: string; by: string; at: number }
export interface ModWaive { mode: 'met' | 'actual'; reason: string; by: string; at: number; auto: boolean }
export interface PersonMods { opens: ModOpen[]; checks: ModCheck[]; waive: ModWaive | null }
export const EMPTY_MODS: PersonMods = { opens: [], checks: [], waive: null };

export type ModState = 'todo' | 'waiting' | 'failed' | 'passed';
export type TaskState = 'none' | 'todo' | 'passed' | 'failed';
export interface ModView {
  id: string; zh: string; en: string; off: boolean; core: boolean;
  on: boolean;                       // 这个人要修(或者修过)这个模块
  required: boolean;                 // 出关前提的 4 个,而且这个人在新人期(不用开)
  opened: ModOpen | null;            // 谁、什么时候给他开的
  state: ModState;                   // 还没开始 / 等带教人检查 / 没过 / 已过关
  check: 'none' | CheckResult;       // 最近一次过关检查
  task: string; taskState: TaskState;
  history: ModCheck[];               // 每一次都留着(时间正序)
  picked?: boolean;                  // REQ-108:PD / BD 在勾选表里开给所有工程师的(不是单独开给他的)
}

/* 一个模块在一个人那里的状态。最近一次「过关 / 没过」说了算(点错了可以再记一次,每次都留记录);实操任务沿用原来的规则(通过过一次就是通过)。
   novicePeriod = 这个人现在在新人期(还没转正、试用没结束):出关前提的 4 个模块他都要修。
   升级前就通过了实操任务、还没做过关检查的:状态是「还没开始」(页面上写「还差过关检查」),不是「等带教人检查」—— 没有人欠着这一步。 */
export function modViews(mods: MMod[], pm: PersonMods, taskStates: Record<string, 'todo' | 'passed' | 'failed' | undefined>, taskTried: Record<string, boolean | undefined>, novicePeriod: boolean): ModView[] {
  return mods.map((d) => {
    const history = pm.checks.filter((c) => c.mod === d.id).sort((a, b) => a.at - b.at || a.id - b.id);
    const last = history[history.length - 1];
    const check = last ? last.result : 'none';
    /* 实操任务在 cfg.modules 里找不到(PD / BD 把它删了)= 这个模块没有实操任务 */
    const hasTask = !!d.task && taskStates[d.task] !== undefined;
    const taskState: TaskState = !hasTask ? 'none' : taskStates[d.task] || 'todo';
    const taskOk = !hasTask || taskState === 'passed';
    const opened = pm.opens.find((o) => o.mod === d.id) || null;
    const core = isCoreMod(d.id);
    const required = core && novicePeriod;
    const state: ModState = check === 'pass' && taskOk ? 'passed'
      : check === 'fail' || (hasTask && taskState === 'failed') ? 'failed'
      : check === 'ask' || check === 'pass' ? 'waiting' : 'todo';   // 等带教人:本人提交了,或者过关检查过了、实操任务还没评分
    return {
      id: d.id, zh: d.zh, en: d.en, off: !!d.off, core, required, opened, state, check, task: hasTask ? d.task : '', taskState, history,
      on: required || !!opened || history.length > 0 || (hasTask && !!taskTried[d.task]),
    };
  });
}

/* 出关考核的前提这一条:出关前提的模块都过关;PD / BD 定了「算满足」就直接满足 */
export interface CoreCheck { met: boolean; got: number; need: number; ids: string[]; waived: boolean; auto: boolean }
export function coreCheck(views: ModView[], waive: ModWaive | null): CoreCheck {
  const core = views.filter((v) => v.core);
  const got = core.filter((v) => v.state === 'passed').length;
  const waived = waive?.mode === 'met';
  return { met: waived || (core.length > 0 && got === core.length), got, need: core.length, ids: core.map((v) => v.id), waived, auto: waived && !!waive?.auto };
}

/* ── 技能模块的编号:原 7 门课程 M1 – M6、PS → S1 – S7(只是显示的编号,课程的 id 不变) ── */
export const SKILL_CODE: Record<string, string> = { M1: 'S1', M2: 'S2', M3: 'S3', M4: 'S4', M5: 'S5', M6: 'S6', PS: 'S7' };
export const OLD_COURSE_CODE: Record<string, string> = { M1: 'M1', M2: 'M2', M3: 'M3', M4: 'M4', M5: 'M5', M6: 'M6', PS: 'PS' };
/* 存着的课程清单:7 门内置课程的编号正好还是旧的 → 改成新的('to');回退时反过来('from')。别的一个字不动 */
export function recodeCourses<T extends { id: string; code: string }>(list: T[], dir: 'to' | 'from'): { list: T[]; changed: { id: string; from: string; to: string }[] } {
  const changed: { id: string; from: string; to: string }[] = [];
  const out = list.map((c) => {
    const oldC = OLD_COURSE_CODE[c.id], newC = SKILL_CODE[c.id];
    if (!oldC || !newC) return c;
    const [a, b] = dir === 'to' ? [oldC, newC] : [newC, oldC];
    if (c.code !== a) return c;
    changed.push({ id: c.id, from: a, to: b });
    return { ...c, code: b };
  });
  return { list: out, changed };
}
