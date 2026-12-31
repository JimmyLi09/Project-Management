/* ===== REQ-082 · 情境卡:客户常见情况的卡片库与每周抽题(纯函数,前后端共用) =====
   - 一张卡:情况(一句话)、怎么解释、两个方案(A / B)、来自哪个项目(可空);可以选关联业务(空 = 通用)。
     中文是主要的,英文可以不填(英文界面没填英文的就显示中文)。
   - 每周抽题:带教人点「抽一题」随机出一张,对方先答,带教人打 0 – 3 分。
     同一个人最近 4 周答过的不重复;卡不够时再重复。停用的卡不会被抽到。
   - 分数写进这个人本周的带教记录(REQ-080 的「情境题得分」),并记下抽的是哪张卡。
   - 0 – 3 分各是什么意思的说明文字在「规则设置 → 每周带教」里改,这里只有出厂值。
   权限:卡片 —— 带教人、PD / BD 可以增改、停用;所有 PM 可读。抽题、打分 —— 这个人的带教人、PD / BD;本人看不到别人的得分。 */
import { addWeeks } from './coach080';
import { isTrainBiz } from './train';

export const CARD_MAX = { situation: 120, explain: 400, plan: 300, project: 80 } as const;
export interface CardInput {
  situation: string; explain: string; planA: string; planB: string;                  // 中文(主要的)
  situationEn: string; explainEn: string; planAEn: string; planBEn: string;          // 英文(可不填)
  project: string;                                                                    // 来自哪个项目(可空)
  biz: string;                                                                        // 关联业务(空 = 通用)
}
export interface Card extends CardInput { id: string; seq: number; active: boolean; by: string; at: number; docId?: string; docTitle?: string }   // REQ-097:docId = 挂的知识库文档(选填)

const one = (x: unknown) => String(x ?? '').replace(/\s+/g, ' ').trim();
/* 存库前检查:情况、怎么解释、两个方案都要填 */
export function cleanCard(x: Record<string, unknown>): { ok: true; card: CardInput } | { ok: false; error: string } {
  const c: CardInput = {
    situation: one(x.situation), explain: one(x.explain), planA: one(x.planA), planB: one(x.planB),
    situationEn: one(x.situationEn), explainEn: one(x.explainEn), planAEn: one(x.planAEn), planBEn: one(x.planBEn),
    project: one(x.project), biz: one(x.biz),
  };
  if (!c.situation) return { ok: false, error: '「情况」要填(一句话) / “Situation” is required (one sentence)' };
  if (!c.explain) return { ok: false, error: '「怎么解释」要填 / “How to explain” is required' };
  if (!c.planA || !c.planB) return { ok: false, error: '两个方案(A、B)都要填 / Both options (A and B) are required' };
  if (c.situation.length > CARD_MAX.situation || c.situationEn.length > CARD_MAX.situation * 2) return { ok: false, error: `「情况」最多 ${CARD_MAX.situation} 字 / “Situation” is limited to ${CARD_MAX.situation} characters` };
  if (c.explain.length > CARD_MAX.explain || c.explainEn.length > CARD_MAX.explain * 2) return { ok: false, error: `「怎么解释」最多 ${CARD_MAX.explain} 字 / “How to explain” is limited to ${CARD_MAX.explain} characters` };
  for (const k of ['planA', 'planB'] as const) {
    if (c[k].length > CARD_MAX.plan || c[`${k}En`].length > CARD_MAX.plan * 2) return { ok: false, error: `方案最多 ${CARD_MAX.plan} 字 / An option is limited to ${CARD_MAX.plan} characters` };
  }
  if (c.project.length > CARD_MAX.project) return { ok: false, error: `「来自哪个项目」最多 ${CARD_MAX.project} 字 / “From which project” is limited to ${CARD_MAX.project} characters` };
  if (c.biz && !isTrainBiz(c.biz)) return { ok: false, error: '没有这个业务 / Unknown service' };
  return { ok: true, card: c };
}
/* 按界面语言取文字:英文界面没填英文的显示中文 */
export const cardText = (c: CardInput, lang: 'zh' | 'en') => (lang === 'zh'
  ? { situation: c.situation, explain: c.explain, planA: c.planA, planB: c.planB }
  : { situation: c.situationEn || c.situation, explain: c.explainEn || c.explain, planA: c.planAEn || c.planA, planB: c.planBEn || c.planB });

/* 历史记录里的卡片标题:留的是打分时的中文「情况」。英文界面:这张卡还在、中文没改过、又填了英文 → 显示英文;否则照原样显示 */
export const drawTitle = (title: string, c: Pick<CardInput, 'situation' | 'situationEn'> | null | undefined, lang: 'zh' | 'en') =>
  (lang === 'en' && c && c.situation === title && c.situationEn ? c.situationEn : title);

/* ── 0 – 3 分的说明(规则设置里可改)── */
export interface ScoreText { zh: string; en: string }
export interface CardRules { scores: ScoreText[] }   // 下标 = 分数
export const SCORE_TEXT_MAX = 60;
export const DEFAULT_CARD_RULES: CardRules = { scores: [
  { zh: '答不出', en: 'No answer' },
  { zh: '有解释没方案', en: 'Explains, but no option' },
  { zh: '有解释和一个方案', en: 'Explains and gives one option' },
  { zh: '解释专业且给两个方案', en: 'Explains professionally and gives two options' },
] };
export function validateCardRules(x: unknown): { ok: true; rules: CardRules } | { ok: false; error: string } {
  const src = (x && typeof x === 'object' ? (x as { scores?: unknown }).scores : null);
  if (!Array.isArray(src) || src.length !== 4) return { ok: false, error: '0 – 3 分各要有一句说明 / Each score from 0 to 3 needs a description' };
  const scores: ScoreText[] = [];
  for (let i = 0; i < 4; i++) {
    const zh = one((src[i] as ScoreText | undefined)?.zh), en = one((src[i] as ScoreText | undefined)?.en);
    if (!zh) return { ok: false, error: `${i} 分的说明不能空 / The description for score ${i} cannot be empty` };
    if (zh.length > SCORE_TEXT_MAX || en.length > SCORE_TEXT_MAX * 2) return { ok: false, error: `说明最多 ${SCORE_TEXT_MAX} 字 / A description is limited to ${SCORE_TEXT_MAX} characters` };
    scores.push({ zh, en });
  }
  return { ok: true, rules: { scores } };
}
export const scoreText = (r: CardRules, s: number, lang: 'zh' | 'en') => { const x = r.scores[s]; return x ? (lang === 'zh' ? x.zh : x.en || x.zh) : ''; };
/* 「0 答不出 · 1 有解释没方案 · 2 有解释和一个方案 · 3 解释专业且给两个方案」 */
export const scoreLine = (r: CardRules, lang: 'zh' | 'en') => [0, 1, 2, 3].map((s) => `${s} ${scoreText(r, s, lang)}`).join(' · ');
export const validScore = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= 3;

/* ── 抽题 ── */
export interface Draw { id: number; user: string; week: string; card: string; title: string; score: number | null; by: string; at: number }
export type DrawLite = Pick<Draw, 'card' | 'week' | 'score' | 'at'>;
export const NO_REPEAT_WEEKS = 4;
/* 从没停用的卡里随机出一张。
   「答过」= 打了分的;只抽出来没打分的(换掉的题)不算答过,但这一周里换题时不会再出同一张。
   一层一层放宽,前一层没有卡可抽才用后一层:
   1. 这周和前面 4 周都没答过、这周也没抽出来过;
   2. 最近 4 周(这周 + 前 3 周)没答过、这周也没抽出来过 —— 「连续抽 4 周不重复」靠这一层保证(卡 ≥ 4 张时);
   3. 最近 4 周没答过,只要不是刚抽出来的那张;
   4. 卡不够了:只要不是刚抽出来的那张;
   5. 只有一张卡。 */
export function pickCard(active: string[], draws: DrawLite[], thisWeek: string, rand: () => number = Math.random): string | null {
  if (!active.length) return null;
  const mine = draws.filter((x) => x.week <= thisWeek);
  const answered = (since: string) => new Set(mine.filter((x) => x.score != null && x.week >= since).map((x) => x.card));
  const wide = answered(addWeeks(thisWeek, -NO_REPEAT_WEEKS)), four = answered(addWeeks(thisWeek, -(NO_REPEAT_WEEKS - 1)));
  const now = new Set(mine.filter((x) => x.week === thisWeek).map((x) => x.card));
  const last = [...mine].sort((a, b) => a.at - b.at).pop()?.card;
  const tiers = [
    active.filter((c) => !wide.has(c) && !now.has(c)),
    active.filter((c) => !four.has(c) && !now.has(c)),
    active.filter((c) => !four.has(c) && c !== last),
    active.filter((c) => c !== last),
    active,
  ];
  const pool = tiers.find((t) => t.length > 0)!;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}

/* ── 谁能改卡片、谁能读 ──
   改:PD / BD、带教人(能力矩阵里是某个人的「带教人」)。读:PD / BD、PM、带教人、在带教名单里的人。 */
export interface CardMe { name: string; role: string; admin: boolean; mentor: boolean; coached: boolean }
/* REQ-101:整个卡片库(看、新增、修改、停用)只有 PD / BD;带教人只能给自己带的人抽题、打分 —— 只看得到抽到的那一张。
   以前:带教人也能增改、所有 PM 都能看整个库。 */
export const canEditCards = (me: CardMe) => me.admin;
export const canReadCards = (me: CardMe) => me.admin;
export const canDrawCards = (me: CardMe) => me.admin || me.mentor;

/* ── 出厂的 10 张卡(文档 §4;JM 还没逐条核对,上线后带教人在平台上直接改)── */
const seed = (situation: string, explain: string, planA: string, planB: string, situationEn: string, explainEn: string, planAEn: string, planBEn: string): CardInput =>
  ({ situation, explain, planA, planB, situationEn, explainEn, planAEn, planBEn, project: '', biz: '' });
export const SEED_CARDS: CardInput[] = [
  seed('客户说「更高级一点」，没有具体意见', '先问清：指材质、灯光还是配景？请对方给 1–2 张参考图', '出两个方向的小样请对方选', '对方给参考图后再改',
    'The client says “make it more premium” but gives no specific comment', 'Ask first: do they mean materials, lighting or entourage? Ask for 1–2 reference images', 'Produce small samples in two directions and let them choose', 'Revise once they have sent reference images'),
  seed('意见截止并确认后，又来新意见', '说明这一轮已按确认的清单在做，新意见会完整记录', '记入下一轮', '必须插入的话，交付日期顺延 X 天',
    'New comments arrive after the cut-off was confirmed', 'Explain that this round is being done to the confirmed list and that the new comments will be recorded in full', 'Put them into the next round', 'If they must go in now, the delivery date moves back by X days'),
  seed('已经第 3 轮，客户还要继续改', '说明合同含 2 轮，第 3 轮已提醒，第 4 轮起收费', '这一轮把意见一次收齐', '由 Sales 出调整报价后继续',
    'It is already round 3 and the client wants more changes', 'Explain that the contract includes 2 rounds, a reminder was given at round 3, and rounds from the 4th on are charged', 'Collect all comments in one go this round', 'Continue after Sales issues a revised quotation'),
  seed('设计变更了，但客户说日期不能动', '说明新版影响哪个阶段、需要多做几天', '调整日期', '保持日期，请对方今天确认优先做哪些',
    'The design has changed but the client says the date cannot move', 'Explain which stage the new version affects and how many extra days it needs', 'Adjust the date', 'Keep the date and ask them to confirm today what to do first'),
  seed('建筑师和开发商的意见互相矛盾', '不自己选。把两条并排列出，请拍板的人定', '按开发商', '按建筑师；请今天回复，否则这一条先不动',
    'The architect’s and the developer’s comments contradict each other', 'Do not choose yourself. List the two side by side and ask the decision-maker to decide', 'Follow the developer', 'Follow the architect; ask for a reply today, otherwise this item stays as it is'),
  seed('客户要求提前几天交', '先不答应。对照排期和深圳确认后，当天书面答复', '先交重点的 2–3 张', '全部按原日期',
    'The client asks for delivery a few days early', 'Do not agree on the spot. Check the schedule, confirm with Shenzhen, and reply in writing the same day', 'Deliver the 2–3 key images first', 'Everything on the original date'),
  seed('发的是 progress，客户当成成品挑细节', '说明这一版是确认方向（角度 / 氛围），细节在下一阶段', '这次只确认方向', '细节意见一并记下，下阶段处理',
    'You sent a progress version and the client picks at details as if it were final', 'Explain that this version is to confirm the direction (angle / mood); details come in the next stage', 'Confirm only the direction this time', 'Note the detail comments as well and handle them in the next stage'),
  seed('客户说屏幕上颜色不对', '说明不同屏幕显示有差异，以校色屏或打样为准', '提供色号对照', '约当面在同一块屏上看',
    'The client says the colour looks wrong on screen', 'Explain that screens display differently; a calibrated screen or a printed proof is the reference', 'Provide a colour-code comparison', 'Arrange to look at it together on the same screen'),
  seed('客户绕过 PM 直接找深圳或 Sales', '不责怪。请对方把意见同时发给 PM，说明分开给容易漏', '建一个群统一收', 'PM 每天固定时间汇总确认',
    'The client bypasses the PM and goes straight to Shenzhen or Sales', 'Do not blame. Ask them to copy the PM on every comment and explain that comments given separately are easily missed', 'Set up one group chat to collect everything', 'The PM consolidates and confirms at a fixed time every day'),
  seed('客户要求免费多加一张图', '说明报价范围是几张，加图涉及建模和渲染时间', '由 Sales 报加图费用', '在现有图里调整角度代替',
    'The client asks for one more image free of charge', 'Explain how many images the quotation covers and that an extra image means modelling and rendering time', 'Sales quotes the fee for the extra image', 'Adjust an angle among the existing images instead'),
];
