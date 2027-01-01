/* ===== REQ-100 · 管理案例题交了以后的提醒(纯计算,页面、服务端、单元测试都用)=====
   三种提醒:
   · score  有人交了管理案例题、还没打分 → 给他的带教人;没有带教人(或带教人的账号已经停用 / 删除)→ 所有 PD / BD(含 FW),谁先打完大家的一起消失;
            有带教人的,PD / BD 仍然能在「待我评估」里代打(原有能力),但不另外提醒。
   · result 在职测评的案例题打完分了、结果(要修的模块 + 学习期)还没填 → 给打分的那个人。
            入职定级打完分以后是「等定级」,原来就有提醒(待我评估里的「带教人填定级结果」、PD / BD 要处理的「等定级 N 人」),不重复出一行。
   · scored 本人:带教人 / PD / BD 打完分了 → 「已打分 x / 10」,他打开自己的成长档案后消失(重新打过分会再出现一次)。
   提醒只在平台内,不发邮件。规则不按人名写:只看带教关系和是不是 PD / BD。 */
import { CASE_FULL } from './place093';

export type N100Kind = 'score' | 'result' | 'scored';
export interface N100Item {
  kind: N100Kind;
  user: string;            // 交题的人(scored:就是本人)
  entry: boolean;          // true = 入职定级第 3 步;false = 在职的人做的一次测评
  review: number | null;   // 在职测评的编号(入职定级没有)
  ans: number;             // 那一份作答的编号(打分面板、「看过了」都按它)
  at: number;              // score:提交时间;result / scored:打分时间
  total: number | null;    // 已打分才有
}
export interface N100 { score: N100Item[]; result: N100Item[]; scored: N100Item[] }
export const emptyN100 = (): N100 => ({ score: [], result: [], scored: [] });
export const countN100 = (n: N100 | null | undefined) => (n ? n.score.length + n.result.length + n.scored.length : 0);

/* 一份交了的案例题(服务端从入职定级 / 在职测评的现状里整理出来) */
export interface Fact100 {
  user: string;
  mentor: string;          // 这个人的带教人;'' = 没有,或者带教人的账号已经停用 / 删除
  entry: boolean; review: number | null; ans: number;
  open: boolean;           // 这一次定级 / 测评还没结束
  state: 'submitted' | 'scored';
  submittedAt: number; scoredBy: string; scoredAt: number | null; total: number | null;
}
export interface Me100 { name: string; admin: boolean }

/* 「待打分」提醒给不给我:有带教人 → 只给带教人;没有 → 所有 PD / BD。自己交的题不提醒自己 */
export const remindsMe = (f: Pick<Fact100, 'user' | 'mentor'>, me: Me100) => f.user !== me.name && (f.mentor ? f.mentor === me.name : me.admin);

/* 我的「待打分」「结果待填」两种(本人的「已打分」另算,要查「看过了没有」) */
export function pickN100(facts: Fact100[], me: Me100): Pick<N100, 'score' | 'result'> {
  const score: N100Item[] = [], result: N100Item[] = [];
  for (const f of facts) {
    if (!f.open) continue;
    const base = { user: f.user, entry: f.entry, review: f.review, ans: f.ans };
    if (f.state === 'submitted' && remindsMe(f, me)) score.push({ ...base, kind: 'score', at: f.submittedAt, total: null });
    if (f.state === 'scored' && !f.entry && f.scoredBy === me.name && f.user !== me.name) result.push({ ...base, kind: 'result', at: f.scoredAt || 0, total: f.total });
  }
  const byTime = (a: N100Item, b: N100Item) => a.at - b.at || a.ans - b.ans;
  return { score: score.sort(byTime), result: result.sort(byTime) };
}

/* 本人「已打分」那一行出不出:上线以后打的分、而且打完以后他还没打开过自己的成长档案 */
export const unseen100 = (scoredAt: number | null, since: number, seenScoredAt: number | undefined) =>
  scoredAt != null && scoredAt >= since && (seenScoredAt == null || seenScoredAt < scoredAt);

/* ── 文字(中英两套)。day = 页面上已经格式化好的日期 ── */
export type Lang100 = 'zh' | 'en';
export const scoreLine = (user: string, day: string, lang: Lang100) => (lang === 'zh' ? `管理案例题待打分:${user}(${day})` : `Management case to score: ${user} (${day})`);
export const resultLine = (user: string, lang: Lang100) => (lang === 'zh' ? `管理测评结果待填:${user}` : `Management review result to record: ${user}`);
export const scoredLine = (total: number | null, lang: Lang100) => (lang === 'zh' ? `管理案例题已打分:${total ?? '—'} / ${CASE_FULL}` : `Your management case has been scored: ${total ?? '—'} / ${CASE_FULL}`);
export const bellLine = (user: string, lang: Lang100) => (lang === 'zh' ? `${user} 交了管理案例题,等你打分` : `${user} submitted a management case — waiting for your score`);
export function lineOf(n: N100Item, lang: Lang100, day: string): string {
  return n.kind === 'score' ? scoreLine(n.user, day, lang) : n.kind === 'result' ? resultLine(n.user, lang) : scoredLine(n.total, lang);
}
/* 铃铛里的一条:待打分用口语的那一句,其余和别处一样 */
export const bellText = (n: N100Item, lang: Lang100, day: string) => (n.kind === 'score' ? bellLine(n.user, lang) : lineOf(n, lang, day));

/* 点了去哪里:那个人的成长档案,并直接打开打分面板(#score)/ 结果那一步(#result);本人的「已打分」→ 自己的成长档案的那一块。
   成长档案的网址:?v=profile&s=<名字>#<块>。 */
export const SCORE_HASH = 'score', RESULT_HASH = 'result';
export const subOf100 = (n: Pick<N100Item, 'kind' | 'user'>) => (n.kind === 'scored' ? '#place' : `${n.user}#${n.kind === 'score' ? SCORE_HASH : RESULT_HASH}`);

/* 成长档案顶上「PD / BD 要处理的」多出来的两项 */
const uniq = (a: string[]) => [...new Set(a)];
export function todos100(n: N100 | null | undefined): { key: 'mcase' | 'mresult'; zh: string; en: string; n: number; sub: string }[] {
  if (!n) return [];
  const out: { key: 'mcase' | 'mresult'; zh: string; en: string; n: number; sub: string }[] = [];
  const s = uniq(n.score.map((x) => x.user)), r = uniq(n.result.map((x) => x.user));
  if (s.length) out.push({ key: 'mcase', n: s.length, zh: `管理案例题待打分 ${s.length} 人:${s.join('、')}`, en: `Management cases to score (${s.length}): ${s.join(', ')}`, sub: subOf100(n.score[0]) });
  if (r.length) out.push({ key: 'mresult', n: r.length, zh: `管理测评结果待填:${r.join('、')}`, en: `Management review results to record: ${r.join(', ')}`, sub: subOf100(n.result[0]) });
  return out;
}

/* 「待我评估 N 项」里不再重复算已经单列出来的那几条(queue 里 kind = mcase、而且在我的「待打分」里的) */
export function queueRest(queue: { kind: string; id?: number }[] | null | undefined, n: N100 | null | undefined): number {
  const mine = new Set((n?.score || []).map((x) => x.ans));
  return (queue || []).filter((q) => !(q.kind === 'mcase' && mine.has(q.id || 0))).length;
}
