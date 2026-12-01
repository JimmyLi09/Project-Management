/* ===== REQ-072 · 邮件模板(E1 加的一段、B 本轮修改确认、DC 设计变更 4 种写法;REQ-066 加:确认节点邮件的一段)=====
   平台带出邮件时用这里的文字:知识库里有对应的那一篇(PD / BD 点「放进知识库去改」生成,文档上带 anchors.tpl)
   就用那一篇的正文,没有就用下面的出厂文字。**改了知识库,平台带出的内容跟着变。**
   正文里的占位:{{名字}} 换成平台给的值;{{#名字}}…{{/名字}} 这一段只在这个值不为空时出现。
   认不出的占位原样留着(PD / BD 写错了一眼能看到)。纯函数,前后端、单元测试都用。 */

export type MailKey = 'E1.round' | 'B' | 'DC.date' | 'DC.absorb' | 'DC.keep' | 'DC.charge' | 'CF.basis';

export interface MailVar { name: string; zh: string; en: string; sample: string }
export interface MailTpl {
  key: MailKey;
  code: string;                     // 邮件代号:E1 / B / DC
  zh: string; en: string;           // 名称
  whenZh: string; whenEn: string;   // 什么时候发
  usedZh: string; usedEn: string;   // 平台在哪里带出
  body: string;                     // 出厂正文(英文在前、中文在后)
  vars: MailVar[];
}

const V = (name: string, zh: string, en: string, sample: string): MailVar => ({ name, zh, en, sample });
const DC_VARS = [
  V('item', '资料名称', 'Material name', 'landscape plan'),
  V('rev', '第几版', 'Revision number', '2'),
  V('stage', '受影响的阶段', 'Stage affected', 'Mood & angle stage'),
];

export const MAIL_TPLS: MailTpl[] = [
  {
    key: 'E1.round', code: 'E1', zh: '启动邮件 · 加一段「每轮意见汇总和截止」', en: 'Kick-off email · added paragraph “consolidated comments and cut-off”',
    whenZh: 'M1 交接会后发 E1 时，把这一段加进去', whenEn: 'Add this paragraph when sending E1 after the M1 handover meeting',
    usedZh: 'PM 发 E1 时复制', usedEn: 'Copied by the PM when sending E1',
    body: 'To make sure none of your comments are missed, we consolidate all comments received from all parties (developer, architect, ID, landscape and others) for each round into one list by an agreed cut-off, and confirm it back to you before our team starts. Comments received after the cut-off will go into the next round. Rounds 1–2 are included; we will remind you at round 3.\n\n为确保每一方的意见都不被遗漏，每一轮我们会在约定的截止时间前把各方（开发商、建筑师、室内、景观等）的意见汇总成一份清单，与您确认后再开始修改。截止后收到的意见归入下一轮。第 1、2 轮包含在合同内，第 3 轮我们会提醒。',
    vars: [],
  },
  {
    key: 'B', code: 'B', zh: '本轮修改确认', en: 'Round comment confirmation',
    whenZh: '每一轮意见截止后发', whenEn: 'Sent after the comment cut-off of each round',
    usedZh: '平台在「修改记录」里带出', usedEn: 'Generated on the project’s Revisions tab',
    body: 'Dear __,\nBelow is the consolidated comment list for Round {{round}} from all parties. Kindly confirm so our team can proceed. Marked-up files are attached.\n以下是第 {{round}} 轮各方意见的汇总，请确认，确认后我们开始修改。标注文件见附件。\n\n{{comments}}{{#key}}\n\n★ Major change / 重点：{{key}}{{/key}}\n\nComments received after {{cutoff}} will go into the next round.\nRounds 1–2 are included; from Round 4 onwards revisions are chargeable.\n{{cutoff}} 之后收到的意见归入下一轮。第 1、2 轮包含在合同内，第 4 轮起收费。',
    vars: [
      V('round', '第几轮', 'Round number', '2'),
      V('comments', '各方意见，一方一行：[来源] 意见', 'Comments, one line per party: [source] comment', '[Developer]  Facade stone warmer\n[Architect]  Canopy 300 mm lower\n[Landscape]  Replace palm trees at the drop-off'),
      V('key', '重点标注（没有就整段不出现）', 'Major-change note (the whole line is dropped when empty)', 'Facade redesigned'),
      V('cutoff', '本轮意见截止的日期和时间', 'Cut-off date and time of this round', '02-Dec 15:00'),
    ],
  },
  {
    key: 'DC.date', code: 'DC', zh: '设计变更 · 调整交付日期', en: 'Design change · delivery date moves',
    whenZh: '收到新版资料当天；处理方式 = 调整日期，交付日期顺延', whenEn: 'The day a new revision arrives; handling = adjust dates, delivery moves',
    usedZh: '平台在「信息清单 / 排期」里按处理方式带出', usedEn: 'Generated from the checklist / schedule by the handling chosen',
    body: 'Thank you for the updated {{item}} received (rev. {{rev}}). The update affects {{stage}}.\nTo keep the quality consistent, the revised delivery date will be {{newDate}}.\nIf the original date must be kept, please let us know today so we can discuss which items to prioritise.\n\n感谢发来更新的资料（第 {{rev}} 版）。此次更新影响「{{stage}}」。\n为保证质量，交付日期将调整为 {{newDate}}。\n如果必须保持原定日期，请今天告知，我们一起商量优先完成哪些内容。',
    vars: [...DC_VARS, V('newDate', '调整后的交付日期', 'Revised delivery date', '18-Dec')],
  },
  {
    key: 'DC.absorb', code: 'DC', zh: '设计变更 · 阶段并行消化，交付日期不变', en: 'Design change · absorbed by overlapping stages, date unchanged',
    whenZh: '收到新版资料当天；处理方式 = 调整日期，只延长这一段（和下一阶段重合）', whenEn: 'The day a new revision arrives; handling = adjust dates, only this stage is extended (overlaps the next)',
    usedZh: '平台在「信息清单 / 排期」里按处理方式带出', usedEn: 'Generated from the checklist / schedule by the handling chosen',
    body: 'Thank you for the updated {{item}} received (rev. {{rev}}). The update affects {{stage}}; we will absorb it by running stages in parallel, and the delivery date remains {{date}}.\nPlease note that further revisions at this stage may affect the delivery date.\n\n感谢发来更新的资料（第 {{rev}} 版）。此次更新影响「{{stage}}」，我们通过阶段并行来消化，交付日期仍为 {{date}}。\n请留意：此阶段如再有更新，可能影响交付日期。',
    vars: [...DC_VARS, V('date', '交付日期（不变）', 'Delivery date (unchanged)', '14-Dec')],
  },
  {
    key: 'DC.keep', code: 'DC', zh: '设计变更 · 保持原日期，请客户今天确认优先做哪些', en: 'Design change · keep the date, client confirms priorities today',
    whenZh: '收到新版资料当天；处理方式 = 保持原日期', whenEn: 'The day a new revision arrives; handling = keep the original date',
    usedZh: '平台在「信息清单 / 排期」里按处理方式带出', usedEn: 'Generated from the checklist / schedule by the handling chosen',
    body: 'Thank you for the updated {{item}} received (rev. {{rev}}). To keep the delivery date unchanged, we will need to prioritise.\nKindly confirm today which views / items must follow the new revision; the rest will follow the previous revision.\n\n感谢发来更新的资料（第 {{rev}} 版）。如需保持原定交付日期，我们需要分先后。\n请今天确认哪些角度 / 内容必须按新版做，其余按上一版完成。',
    vars: DC_VARS.slice(0, 2),
  },
  {
    key: 'DC.charge', code: 'DC', zh: '设计变更 · 另开变更单收费', en: 'Design change · chargeable variation',
    whenZh: '收到新版资料当天；处理方式 = 另开变更单收费（转 Sales）', whenEn: 'The day a new revision arrives; handling = chargeable variation (to Sales)',
    usedZh: '平台在「信息清单 / 排期」里按处理方式带出', usedEn: 'Generated from the checklist / schedule by the handling chosen',
    body: 'Thank you for the updated {{item}} received (rev. {{rev}}). As the confirmed model needs to be reworked, a revised quotation will follow within 48 hours.\n\n感谢发来更新的资料（第 {{rev}} 版）。由于已确认的模型需要重做，我们会在 48 小时内发出调整后的报价。',
    vars: DC_VARS.slice(0, 2),
  },
  /* REQ-066:确认节点的邮件里带出「以 X 月 X 日版为准」—— 平台按信息清单列出已确认资料各自最新一版的日期,PM 复制进确认邮件 */
  {
    key: 'CF.basis', code: 'CF', zh: '确认节点邮件 · 加一段「以 X 月 X 日版为准」', en: 'Confirmation email · added paragraph “based on the revision dated …”',
    whenZh: '每个确认节点发确认邮件时，把这一段加进去', whenEn: 'Add this paragraph when sending the confirmation email at each confirmation point',
    usedZh: '平台在项目「排期」页按信息清单带出，PM 复制', usedEn: 'Generated on the project’s Schedule tab from the checklist; copied by the PM',
    body: 'This confirmation is based on the following material revisions. Any later revision will be handled as a design change.\n{{materials}}\n\n本次确认以下列资料版本为准；之后再更新的资料按设计变更处理。\n{{materialsZh}}',
    vars: [
      V('materials', '已确认的资料（英文），一项一行：资料名 — rev. 第几版（日期）', 'Confirmed materials in English, one per line: name — rev. N (date)', '· Architectural CAD + 3D model — rev. 2 (17-Nov)\n· Landscape plan — rev. 1 (06-Nov)'),
      V('materialsZh', '已确认的资料（中文），一项一行：资料名 —— 以 X 月 X 日版为准', 'Confirmed materials in Chinese, one per line', '· 建筑 CAD + 3D 模型 —— 以 11 月 17 日版为准（第 2 版）\n· 景观平面 —— 以 11 月 6 日版为准（第 1 版）'),
    ],
  },
];
export const MAIL_KEYS = MAIL_TPLS.map((t) => t.key);
export const isMailKey = (x: unknown): x is MailKey => typeof x === 'string' && (MAIL_KEYS as string[]).includes(x);
export const mailTpl = (k: string | null | undefined) => MAIL_TPLS.find((t) => t.key === k);

/* 把值填进正文。vars 里没有的占位原样留着 */
export function renderMail(body: string, vars: Record<string, string | number | null | undefined>): string {
  const val = (k: string) => { const v = vars[k]; return v == null ? '' : String(v); };
  const has = (k: string) => Object.prototype.hasOwnProperty.call(vars, k);
  return String(body || '')
    .replace(/\{\{#([\w.]+)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (m, k: string, inner: string) => (has(k) ? (val(k).trim() ? inner : '') : m))
    .replace(/\{\{([\w.]+)\}\}/g, (m, k: string) => (has(k) ? val(k) : m));
}
/* 用占位的示例值填一遍(知识库里预览用) */
export const sampleVars = (t: MailTpl): Record<string, string> => Object.fromEntries(t.vars.map((v) => [v.name, v.sample]));
/* 正文里用到、但这封邮件没有的占位(PD / BD 改模板时提醒写错了) */
export function unknownVars(t: MailTpl, body: string): string[] {
  const known = new Set(t.vars.map((v) => v.name));
  const out = new Set<string>();
  for (const m of String(body || '').matchAll(/\{\{[#/]?([\w.]+)\}\}/g)) if (!known.has(m[1])) out.add(m[1]);
  return [...out];
}

/* 平台实际用的那一份:知识库里的 / 出厂的 */
export interface MailTplState { key: MailKey; body: string; docId: string | null; updatedBy?: string; updatedAt?: number }
export const mailBody = (states: MailTplState[] | null | undefined, key: MailKey): string =>
  states?.find((s) => s.key === key)?.body || mailTpl(key)!.body;
