/* ===== REQ-068 · 新人培训:必修模块、出关考核的预置内容和参数 =====
   内容来自 docs/requirements/assets/068-新人培训_考核内容_v2.docx(第 2 – 4 部分 + 附录要点)。
   这里只放类型和默认值(不引用 lib/train.ts,免得循环引用)。PD / BD 在「路径与评分表」里改,改了才写库(tr_config 的 modules / exit / assessors)。
   「答案与评分要点」(key)和必修模块的演练题(brief)只给 PD / BD、带教人、评审人看,不下发给学员(服务端剥掉);
   综合案例演练的题目(case.brief)学员要等出关考核解锁后才看得到(提前发题,准备 4 份文件)。 */

export interface Bi { zh: string; en: string }
/* 评分表:每项 1 – 5 分,带 1 / 3 / 5 分的参考描述 */
export interface RubricX { items: (Bi & { a: [Bi, Bi, Bi] })[] }
/* 必修模块:desc 一句话说明(学员看得到);brief 演练题(限时做的,带教人当场发,不提前给学员看);key 答案与评分要点 */
export interface TModule { id: string; zh: string; en: string; descZh: string; descEn: string; briefZh: string; briefEn: string; rubric: RubricX; keyZh: string; keyEn: string }
export interface ExitCfg {
  weeks: number;                                                    // 新人期共几周;到这一周还没出关,提醒 PD / BD
  exam: { nG: number; nBiz: number; minutes: number; pass: number };  // 综合笔试:通用抽几题、每个业务抽几题、限时、及格分
  case: { zh: string; en: string; briefZh: string; briefEn: string; rubric: RubricX; keyZh: string; keyEn: string; reviewers: number };   // reviewers:评审名单空着时要几位 PD / BD 打分
  retro: { zh: string; en: string; briefZh: string; briefEn: string; rubric: RubricX; avg: number };
}
/* 带教人、评审人名单(姓名)。空 = 用默认规则:
   mentors 空 → PD / BD、Senior PM / PM Director 都可以当带教人(REQ-062 的规则);
   case 空 → 任意 exit.case.reviewers 位 PD / BD;填了 → 名单里每个人都要打分;
   retro 空 → 学员的带教人或 PD / BD;填了 → 名单里任意一位。 */
export interface Assessors { mentors: string[]; case: string[]; retro: string[] }

const a = (zh1: string, en1: string, zh3: string, en3: string, zh5: string, en5: string): [Bi, Bi, Bi] => [{ zh: zh1, en: en1 }, { zh: zh3, en: en3 }, { zh: zh5, en: en5 }];

export const DEFAULT_MODULES: TModule[] = [
  {
    id: 'm1', zh: '意见转指令', en: 'Turning comments into instructions',
    descZh: '把客户的原话改写成编号清单（标位置、可执行），30 分钟，带教人按评分表打分', descEn: 'Rewrite the client\'s raw comments as a numbered, actionable list (with view and position) in 30 minutes; scored by your mentor',
    briefZh: `**任务**：下面是客户在 WhatsApp 和邮件里发来的原话。30 分钟内把它改写成一份可以发给客户确认、再交给深圳的修改清单。

> "Hi, boss saw the images last night. The building looks a bit dull leh, can make it more premium? Also the pool one — too empty. And why the sky so dark, we said evening not night right? Landscape consultant will send new planting tmr, but for now just carry on. View 3 the fins colour is wrong I think, please check with architect drawing. Need everything by Friday ok."

> "One more thing — the drop-off canopy, architect changed the design last week, did you get the new drawing? Please update. And add more people, lifestyle feel."

**要求**

1. 每条一行，标清是哪个角度、哪个位置；
2. 写成制作人员可以直接执行的话；
3. 模糊的地方（如 more premium）列成「需要客户澄清的问题」，不要自己猜；
4. 标出哪几条是客户设计变更、会不会影响交付日期；
5. 指出这里面有没有 PM 自己的失误。`,
    briefEn: `**Task**: below are the client's raw messages from WhatsApp and email. In 30 minutes, rewrite them as a revision list that can be confirmed by the client and then handed to Shenzhen.

> "Hi, boss saw the images last night. The building looks a bit dull leh, can make it more premium? Also the pool one — too empty. And why the sky so dark, we said evening not night right? Landscape consultant will send new planting tmr, but for now just carry on. View 3 the fins colour is wrong I think, please check with architect drawing. Need everything by Friday ok."

> "One more thing — the drop-off canopy, architect changed the design last week, did you get the new drawing? Please update. And add more people, lifestyle feel."

**Requirements**

1. One line per item, with view and position;
2. Wording the production team can act on directly;
3. List vague points (e.g. "more premium") as questions for the client — do not guess;
4. Mark which items are client design changes and whether the delivery date is affected;
5. Say whether any item is the PM's own error.`,
    rubric: { items: [
      { zh: '每条有角度和位置', en: 'View and position on every item', a: a('大多没有', 'Mostly missing', '大部分有', 'On most items', '全部有', 'On every item') },
      { zh: '写法可以直接执行', en: 'Directly actionable wording', a: a('照抄原话', 'Copies the client\'s words', '部分可执行', 'Partly actionable', '全部可执行', 'Fully actionable') },
      { zh: '模糊点列成问题，不猜', en: 'Vague points raised as questions', a: a('自己猜了', 'Guessed', '列出一部分', 'Some listed', '全部列出并给选项', 'All listed, with options') },
      { zh: '识别设计变更和日期影响', en: 'Design changes and date impact identified', a: a('没发现', 'Not spotted', '发现但没说影响', 'Spotted, impact not stated', '发现并提出处理方式', 'Spotted, with a way to handle it') },
      { zh: '识别天空「黄昏 / 夜景」可能是内部交代错', en: 'Dusk vs night spotted as a possible internal error', a: a('没发现', 'Not spotted', '发现', 'Spotted', '发现并说明怎么核对', 'Spotted, and says how to check') },
    ] },
    keyZh: `**参考清单**

| # | 角度 / 位置 | 修改内容 | 原因 |
|---|---|---|---|
| 1 | View 04（黄昏） | 天空改回黄昏（现在是夜景）。先核对上一次的清单：客户当时写的是 evening。 | PM 交代有误（待核对） |
| 2 | View 03 | 立面格栅颜色对照建筑师图纸的色号核对并修正。 | 制作失误（待核对） |
| 3 | 落客区雨棚 | 按建筑师上周的新图更新。先确认：新图是否已收到、是哪一版。 | 客户设计变更 → 走 DC |
| 4 | 泳池角度 | 增加家私和人物。需要客户给参考或从我们的 2 个方案里选。 | 客户意见 |
| 5 | 全部角度 | 增加人物、生活感：每个角度的数量和类型由我们提方案，客户确认。 | 客户意见 |

**需要客户澄清**：① "more premium" 指什么 —— 材质更亮、灯光更暖、还是配景更高档？请给 1 – 2 张参考图。② 景观新种植平面明天才到："carry on" 是指按旧版完成、之后不再改，还是到了再改？如果到了再改，周五的日期要调整。③ 周五要的是全部成图，还是先交哪几张？`,
    keyEn: `**Reference list**

| # | View / position | Instruction | Cause |
|---|---|---|---|
| 1 | View 04 (dusk) | Sky back to dusk (currently night). Check the previous list first: the client wrote "evening". | PM briefing error (to be checked) |
| 2 | View 03 | Check fin colour against the architect's colour code and correct. | Production error (to be checked) |
| 3 | Drop-off canopy | Update canopy to last week's new drawing. First confirm whether it was received and which revision. | Client design change → DC process |
| 4 | Pool view | Add furniture and people. Client to give a reference or choose from our 2 options. | Client comment |
| 5 | All views | More people / lifestyle: we propose number and type per view; client confirms. | Client comment |

**Questions for the client**: (1) what does "more premium" mean — glossier materials, warmer lighting or richer entourage? Please share 1 – 2 references. (2) The new planting plan arrives tomorrow: does "carry on" mean finish on the old version with no later change, or revise when it arrives? If the latter, Friday must move. (3) Does Friday mean all finals, or which images first?`,
  },
  {
    id: 'm2', zh: '专业评估', en: 'Professional judgement',
    descZh: '客户提要求时先判断可行性（时间、像素、资料够不够）再答复；3 个案例演练', descEn: 'Judge feasibility (time, resolution, information) before replying to a client request; three worked cases',
    briefZh: `**任务**：下面 3 个情况，各用 5 分钟口头回答：能不能做、需要什么条件、怎么答复客户。带教人按评分表打分。

1. 客户周三下午说：周五要 7 张效果图成图。现在角度刚 shortlist，AI 小样还没开始，景观资料只有概念图。
   **要你判断**：时间够不够（对照标准周期）；缺哪些资料；可以给客户哪两个方案。
2. 动画预演已锁定、单帧做了一半，客户想加一段 20 秒的会所室内镜头，并把成片从 1080 改成 4K。
   **要你判断**：哪些属于合同外；对时间和费用的影响；谁来报价、你先发什么。
3. 1:100 实体模型已做到 70%，建筑师发来新立面，3 栋楼的阳台栏杆全部改了。售楼处两周后开放。
   **要你判断**：能不能改、改到什么程度；浪费的部分怎么处理；怎么跟客户说日期。`,
    briefEn: `**Task**: for each of the 3 situations, answer orally in 5 minutes: can it be done, under what conditions, and how you would reply to the client. Your mentor scores against the sheet.

1. Wednesday afternoon: the client wants 7 final perspectives by Friday. Angles were just shortlisted, AI drafts have not started, landscape is concept only.
   **You must judge**: is the time enough against the standard durations; what information is missing; which two options to offer.
2. Animation preview is locked and stills are half done. The client wants a new 20-second clubhouse interior shot and 4K instead of 1080.
   **You must judge**: what is outside the contract; time and cost impact; who quotes and what you send first.
3. A 1:100 model is 70 % done. The architect issues new elevations: balcony railings change on all 3 blocks. The gallery opens in two weeks.
   **You must judge**: can it change and how far; how to handle the wastage; what to tell the client about the date.`,
    rubric: { items: [
      { zh: '先判断再答复，不当场答应', en: 'Judges before answering; no instant yes', a: a('直接答应', 'Says yes at once', '犹豫但答应', 'Hesitates but agrees', '说明要核对什么、何时答复', 'States what to check and when to reply') },
      { zh: '用到标准周期和确认节点', en: 'Uses standard durations and gates', a: a('没提', 'Not mentioned', '大致提到', 'Roughly mentioned', '准确引用', 'Quoted accurately') },
      { zh: '指出缺的资料 / 前置条件', en: 'Names missing information / prerequisites', a: a('没有', 'None', '部分', 'Some', '完整', 'Complete') },
      { zh: '给客户两个可选方案', en: 'Offers the client two workable options', a: a('没有方案', 'No option', '一个', 'One', '两个且讲清代价', 'Two, with the cost of each') },
      { zh: '知道什么要转 Sales / PD', en: 'Knows what goes to Sales / PD', a: a('自己决定', 'Decides alone', '知道要转', 'Knows to pass it on', '知道转给谁、带什么信息', 'Knows to whom, and with what information') },
    ] },
    keyZh: `**要点**

1. 不够：7 张的 AI 小样要 3 – 5 天、后期 5 – 7 天。缺种植平面、建筑材质色号、每个角度的效果要求、像素要求。方案 A：周五先交 2 – 3 张重点角度的小样，成图另定日期；方案 B：全部 7 张按标准周期，给出新日期。不当场答应，说明今天内书面答复。
2. 新增镜头和 4K 都在合同外。预演已锁定，加镜头要重做脚本、预演、单帧；4K 另计渲染时间和费用。PM 不报价：当天告诉 Sales，Sales 48 小时内出 revised quotation；PM 先发 DC 邮件说明影响和新日期。
3. 先问工厂：70% 时立面已装，改栏杆 = 拆立面，有损坏风险。浪费的部分拍照报给业务。给客户两个选择：按新图改（新日期 + 费用），或按原图完成、开放后再换（如可行）。提醒客户：只接受最终 BP 图。`,
    keyEn: `**Key points**

1. Not enough: AI drafts for 7 images need 3 – 5 days and post 5 – 7 days. Missing planting plan, material codes, mood per angle, pixel spec. Option A: 2 – 3 key drafts by Friday, finals on a new date; Option B: all 7 on standard durations with a new date. No instant yes; written reply today.
2. Both the new shot and 4K are outside the contract. With the preview locked, a new shot means script, preview and stills again; 4K adds render time and cost. The PM does not quote: inform Sales the same day, Sales issues a revised quotation within 48 hours; the PM first sends the DC email with impact and new date.
3. Ask the factory first: at 70 % the façades are fixed, so changing railings means removing them, with damage risk. Photograph the wastage and report to Sales. Two options for the client: rebuild to the new drawings (new date + cost), or finish to the old drawings and replace after opening if feasible. Remind the client that only final BP drawings are accepted.`,
  },
  {
    id: 'm3', zh: '客户沟通', en: 'Client communication',
    descZh: '模拟一次客户会议：主持、记录、当天发会议纪要 E2', descEn: 'A mock client meeting: chair it, take notes and send the minutes (E2) the same day',
    briefZh: `**任务**：模拟一次 20 分钟的客户会议。带教人扮客户，另一位同事扮建筑师。新人主持、记录，会后 2 小时内发出会议纪要（E2）。

**场景**：效果图第 2 版小样审阅会。客户会做三件事：

1. 当场提 6 – 8 条零散意见，其中 2 条互相矛盾；
2. 要求把交图日期提前 3 天；
3. 建筑师中途说立面材质「可能还会调」。`,
    briefEn: `**Task**: a 20-minute mock client meeting. Your mentor plays the client, a colleague plays the architect. The trainee chairs, takes notes and sends the minutes (E2) within 2 hours.

**Scenario**: review of the 2nd draft of perspectives. The client will:

1. give 6 – 8 scattered comments, two of which conflict;
2. ask to bring delivery forward by 3 days;
3. the architect mentions the façade material "may still change".`,
    rubric: { items: [
      { zh: '开场说明议程和今天要定什么', en: 'Opens with agenda and decisions needed', a: a('没有', 'None', '说了议程', 'Agenda only', '议程 + 要定的事项', 'Agenda and the decisions needed') },
      { zh: '当场复述并确认每条意见', en: 'Repeats back and confirms each comment', a: a('只记不问', 'Notes only', '部分复述', 'Some repeated', '逐条复述', 'Every one repeated') },
      { zh: '发现矛盾的意见并请客户定', en: 'Spots conflicting comments and asks the client to decide', a: a('没发现', 'Not spotted', '发现没处理', 'Spotted, not handled', '当场请客户定', 'Asks the client to decide on the spot') },
      { zh: '对提前日期和「可能还会调」的回应', en: 'Response to the earlier date and “may still change”', a: a('答应 / 忽略', 'Agrees or ignores', '说要回去看', 'Says they will check', '说明影响，约定答复时间和版本', 'Explains the impact; agrees a reply time and version') },
      { zh: '会议纪要：2 小时内、编号、有负责人和日期', en: 'Minutes: within 2 h, numbered, owner and date', a: a('没发 / 超时', 'Not sent or late', '发了但不全', 'Sent but incomplete', '按时且完整', 'On time and complete') },
    ] },
    keyZh: '', keyEn: '',
  },
];

export const DEFAULT_EXIT: ExitCfg = {
  weeks: 12,
  exam: { nG: 6, nBiz: 2, minutes: 30, pass: 80 },
  case: {
    zh: '综合案例演练', en: 'Integrated case', reviewers: 2,
    briefZh: `**项目简报**：Riverfront Residences（虚构）。3 栋 18 层住宅 + 1 栋会所，约 420 个单位。发展商要求售楼处在 10 周后开放。

| 业务 | 内容 |
|---|---|
| 效果图 | 12 张：外景 5（日 3、黄昏 2）、景观 4、室内公共区 3；另加 6 张彩平。用于楼书和 5 m 围板。 |
| 动画 | 2 分钟，1080p；售楼处 LED 上播放，也放进 Sales Kit。 |
| 实体模型 | 1:100 总体模型 1 座，带灯光分区控制；1:25 单位模型 2 座。 |
| Sales Kit | iPad 版；含区位、总图、户型、图库、720 样板间（2 个户型）。 |
| LED | 售楼处主墙 4.8 m × 2.7 m，P2.5，含铁架和电脑；中控平板控制 LED 和模型灯光。 |

**已知情况**

1. 顾问 4 方（建筑、室内、景观、灯光），由发展商的市场部对接；
2. 建筑图已到 WP 批准版，景观只有概念图，预计第 3 周出种植平面；
3. 售楼处由另一家承包商施工，第 8 周通电，入口门宽 2.1 m、高 2.4 m；
4. 合同含 2 轮免费修改；
5. 发展商要求每周一次进度更新。

**要交的 4 份文件**

1. **交接清单**：M1 会上你要向 Sales 问清的问题；每个业务还缺哪些资料、向谁要、什么时候要到；
2. **楼盘总排期**：一张 10 周的图，5 个业务都在上面；标出业务之间谁等谁、哪些阶段可以重合、3 次会议放在哪；
3. **邮件节点表**：每个业务在哪个节点发哪封邮件（E1、U、E2、E5、DC 等）、发给谁；
4. **风险清单**：至少 8 条具体风险，每条写：什么时候会发生、怎么提前处理、谁负责。

**讲解 20 分钟 + 问答 10 分钟。** 评审会现场加一个变化（例如：第 5 周景观方案重做），请你当场说怎么处理。题目提前 3 个工作日发给你。`,
    briefEn: `**Project brief**: Riverfront Residences (fictional). Three 18-storey blocks plus a clubhouse, about 420 units. The developer wants the sales gallery open in 10 weeks.

| Scope | Details |
|---|---|
| Perspectives | 12 images: 5 exterior (3 day, 2 dusk), 4 landscape, 3 interior common areas; plus 6 colour plans. For brochure and a 5 m hoarding. |
| Animation | 2 minutes, 1080p; plays on the gallery LED and inside the Sales Kit. |
| Scale model | One 1:100 overall model with zoned lighting; two 1:25 unit models. |
| Sales Kit | iPad; location, site plan, floor plans, gallery, 720 show units (2 types). |
| LED | Main wall 4.8 m × 2.7 m, P2.5, with bracket and PC; a tablet controls LED and model lighting. |

**Known facts**

1. Four consultants (architect, ID, landscape, lighting), coordinated by the developer's marketing team;
2. Architectural drawings are WP-approved, landscape is concept only with planting plan expected in week 3;
3. The gallery is built by another contractor, power on in week 8, entrance door 2.1 m wide × 2.4 m high;
4. The contract includes 2 free revision rounds;
5. The developer wants a weekly progress update.

**Four documents to submit**

1. **Handover checklist**: questions for Sales at M1; missing information per scope, from whom and by when;
2. **Master schedule**: one 10-week chart with all 5 scopes; show dependencies, overlapping stages and where the 3 meetings sit;
3. **Email milestone table**: which email at which gate for each scope (E1, U, E2, E5, DC …) and to whom;
4. **Risk list**: at least 8 specific risks: when it may happen, how to prevent it, owner.

**20-minute presentation + 10-minute Q&A.** The panel will add one change on the spot (e.g. landscape redesigned in week 5) and ask how you would handle it. The brief is issued 3 working days ahead.`,
    rubric: { items: [
      { zh: '交接清单完整', en: 'Handover checklist complete', a: a('只列了自己知道的', 'Only what they already know', '覆盖 5 个业务', 'Covers all 5 scopes', '覆盖 5 个业务，有负责人和日期', 'All 5 scopes, with owners and dates') },
      { zh: '总排期标出依赖', en: 'Schedule shows dependencies', a: a('5 条各排各的', 'Five separate schedules', '标出部分依赖', 'Some dependencies shown', '依赖、重合、倒推日期都对', 'Dependencies, overlaps and back-planned dates all right') },
      { zh: '邮件节点正确', en: 'Email milestones correct', a: a('多处错', 'Several wrong', '基本对', 'Mostly right', '全部对，且有收件人', 'All right, with recipients') },
      { zh: '风险清单具体', en: 'Risks are specific', a: a('空泛（如「可能延期」）', 'Vague (e.g. “may be late”)', '具体但没对策', 'Specific, no mitigation', '具体、有对策、有负责人', 'Specific, with mitigation and owner') },
      { zh: '讲解清楚，现场变化处理得当', en: 'Clear presentation; handles the on-the-spot change', a: a('讲不清', 'Unclear', '讲清但变化处理不了', 'Clear, but cannot handle the change', '讲清，并按 DC 流程处理变化', 'Clear, and handles the change through the DC process') },
    ] },
    keyZh: `**评审看什么**

1. LED 最先动：生产 + 老化 + 海运 2 – 3 周，要从第 8 周通电倒推下单日，第 1 – 2 周就要图纸签字。
2. 实体模型：门宽 2.1 m 决定模型怎么分块；只按最终 BP 图开料；送到时机 = 售楼处收尾。
3. Sales Kit 等效果图、动画、720：这些要先完成；上架审核 2 – 4 周要预留。
4. 中控等两样：LED 的视频文件名定稿、模型灯光分区定稿。
5. 景观第 3 周才有种植平面：景观角度的 AI 小样排在后面；建筑外景可以先做（阶段重合）。
6. 4 方顾问：要求市场部一次汇总意见；E1 里写明每天截止时间和 2 轮免费修改。
7. M1 / M2 / M3 的位置：每个业务各自的 M3（效果图后期前、动画单帧前、模型开料前、LED 进场前）。
8. 现场变化（景观重做）：加重点标注 → DC 邮件 → 三种处理方式选一种 → 告诉 Sales。`,
    keyEn: `**What the panel looks for**

1. LED starts first: production, burn-in and 2 – 3 weeks of sea freight; work back from power-on in week 8, so drawings must be signed in weeks 1 – 2.
2. Scale model: the 2.1 m door decides how the model is split; cut only to final BP drawings; deliver when the gallery is at finishing stage.
3. The Sales Kit waits for perspectives, animation and 720; allow 2 – 4 weeks for store review.
4. Show control waits for final video file names and final model lighting zones.
5. Planting plan arrives in week 3: landscape views go later; exterior views can start earlier (overlapping stages).
6. Four consultants: ask marketing for one consolidated set; state the daily cut-off and 2 free rounds in E1.
7. Where M1 / M2 / M3 sit: each scope has its own M3 (before post, before stills, before cutting, before installation).
8. On-the-spot change (landscape redesign): key flag → DC email → choose one of three options → inform Sales.`,
  },
  retro: {
    zh: '实战复盘', en: 'Project retrospective', avg: 3.5,
    briefZh: `讲自己独立带的那个项目，15 分钟。按下面 6 个问题准备，每个问题一页。

1. 项目是什么：业务、规模、客户、原定和实际交付日期
2. 3 次交接会议各定了什么；哪些要点后来证明是对的、哪些漏了
3. 改了几轮、几次；按原因分（客户意见 / 设计变更 / 我交代有误 / 制作失误）各几次
4. 延期了几天，原因是什么；我当时发了哪封邮件、什么时候发的
5. 我自己做错的一件事，和它造成的后果
6. 如果重做一次，我会改的 3 件事`,
    briefEn: `Present the project you led on your own, 15 minutes. Prepare one page for each of the 6 questions below.

1. What was the project: scope, size, client, planned vs actual delivery date
2. What was decided at the 3 handover meetings; which points proved right and which were missed
3. How many rounds and revisions; split by cause (client comments / design change / my briefing error / production error)
4. Days of delay and why; which email I sent and when
5. One thing I got wrong, and its consequence
6. Three things I would do differently`,
    rubric: { items: [
      { zh: '用数字和日期说话', en: 'Uses numbers and dates', a: a('只有感受', 'Impressions only', '部分有数', 'Some figures', '每一点都有数', 'Figures on every point') },
      { zh: '分得清原因', en: 'Separates causes correctly', a: a('都说是客户的问题', 'Blames the client for everything', '分了但不准', 'Split, but not accurate', '分得准，有证据（邮件 / 记录）', 'Accurate, with evidence (emails / records)') },
      { zh: '说得出自己的失误', en: 'Names own mistakes', a: a('没有', 'None', '说了但很轻', 'Named, but played down', '具体，且讲了后果', 'Specific, with the consequence') },
      { zh: '改进项具体可执行', en: 'Improvements are concrete', a: a('空话', 'Empty words', '具体但没法检查', 'Concrete, but cannot be checked', '具体，下个项目能检查', 'Concrete, and checkable on the next project') },
    ] },
  },
};

export const DEFAULT_ASSESSORS: Assessors = { mentors: [], case: [], retro: [] };

/* 关 2 全业务轮岗里多一项现场任务的 3 个业务(带教人勾选) */
export const SITE_TASKS: Record<string, Bi> = {
  model: { zh: '看一次工厂进度照', en: 'Review one set of factory progress photos' },
  led: { zh: '跟一次现场安装', en: 'Attend one on-site installation' },
  control: { zh: '看一次现场联调', en: 'Attend one on-site commissioning' },
};
export const ROTATION_DUE_DAY = 35;   // 关 2 第 2 – 5 周
export const G_BANK_KEY = 'exit.G';   // 通用规则题库(只用于综合笔试)
