/* REQ-089 · 全部正式项目导出一份总表(Excel),一个项目一行,14 栏照公司原来的总表。
   这里测每一栏的取值规则(文档 §2.3 / 2.4 / 2.5)和权限、只读;Excel 用 exceljs 生成再读回来核对版式。
   测试数据尽量像真的:有已归档(开 Invoice / 手动)、有后备 PM、有没交付日的、有同类业务两份的、
   联系人里没有客户公司的、有 PM 确认过和只有草稿的周报、有售前接洽(开着的、未成交的)和已转正式的、有已删除的账号。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-089-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { getDb, createUser, insertProject, listProjects, listUsers, deleteUser } = await import('../../server/db.ts') as typeof import('../../server/db.ts') & { deleteUser?: unknown };
const { pointRulesFor } = await import('../../server/kpiRules.ts');
const R = await import('../../server/report089.ts');
const L = await import('../report089.ts');
const { buildReportXlsx } = await import('../report089Xlsx.ts');
const { newProject, projPoints, projectHealth, projStage, listHealth } = await import('../project.ts');
const { localDay } = await import('../localDate.ts');
type Project = import('../types.ts').Project;
type ReportRow = import('../report089.ts').ReportRow;
void deleteUser;

const d = getDb();
const CJK = /[㐀-鿿]/;
const DAY = 86400000;
const NOW = Date.now();
const day = (n: number) => localDay(new Date(NOW + n * DAY));
const T0 = new Date(`${day(0)}T00:00:00`);
const dmy = (iso: string) => L.fmtDMY(new Date(`${iso}T00:00:00`));
const dm = (iso: string) => L.fmtDM(new Date(`${iso}T00:00:00`));

for (const [u, n, r] of [['pd', '总监 PD', 'director'], ['fw', 'Fengwen', 'director'], ['bd', 'BD', 'bd'], ['jm', 'JM', 'pm'], ['skye', 'Skye', 'pm'], ['kai', 'Kai Sheng', 'pm'],
  ['candy', 'Candy', 'sales'], ['sophie', 'Sophie', 'sales'], ['fin', 'Fiona', 'finance'], ['eng', 'Eric', 'member'], ['old', 'Old Sales', 'sales']] as const) createUser(`t089_${u}`, 'audax123', n, r);
/* 已删除的账号(REQ-051 / 088):直接在库里标 deleted_at —— 名字照写,后面加「(已删除)」 */
d.prepare("UPDATE users SET deleted_at = ? WHERE name = 'Old Sales'").run(NOW - 3 * DAY);

/* ---------- 造项目 ---------- */
let serial = 200;
function mk(o: { name: string; client: string; services: string[]; delivery?: string; start?: string; owners?: string[]; quotationNo?: string } & Partial<Project>): Project {
  const { name, client, services, delivery = '', start = day(-30), owners = ['JM'], quotationNo = '', ...rest } = o;
  const p = newProject({ name, client, services, start, delivery, owners, quotationNo } as never);
  p.serial = ++serial;
  Object.assign(p, rest);
  return p;
}
type RowSpec = [task: string, s: string, e: string, status?: 'todo' | 'wip' | 'done' | 'block', kind?: 'milestone' | 'holiday'];
function sched(p: Project, pi: number, rows: RowSpec[]) {
  const tpl = p.packages[pi].schedule[0];
  p.packages[pi].schedule = rows.map(([task, s, e, status = 'todo', kind], i) => ({ ...tpl, id: `r${pi}_${i}`, no: String(i + 1), task, taskEn: `${task} EN`, s, e, weeks: 1, status, freeze: false, ...(kind ? { kind } : {}) }));
  delete (p.packages[pi] as { calendar?: unknown }).calendar;
}
const contact = (role: string, company: string, person = '', phone = '') => ({ role, company, person, phone, email: '' });

/* A · 进行中,交付在 +20 天;客户联系人(大小写、空格不同也算)= Developer;3 个业务(两份 LED,一份有实例名);
   后备 PM;Sales 发起过交接;定金待收;周报:上周 PM 确认过、这周只有草稿(用最新一周 = 这周的草稿) */
const A = mk({ name: 'Angullia Prive', client: 'ANGULLIA PRIME PTE LTD', services: ['cgi', 'led', 'led'], delivery: day(20), quotationNo: 'QN26-210', backupPm: 'Skye' });
A.contacts = [contact('architect', 'ANGULLIA PRIME PTE LTD ', 'Arch Guy', '+65 1111'), contact('developer', '  angullia prime pte ltd', 'Ms Lim', '+65 6123 0210'), contact('maincon', 'Other Co', 'Mr X', '+65 2222')];
A.packages[1].label = '大堂';
A.packages.forEach((pk, i) => { pk.delivery = day(10 + i * 5); });   // 业务交付日最晚 = +20
sched(A, 0, [['白模', day(-10), day(-3), 'done'], ['初稿', day(-2), day(6)], ['终稿', day(7), day(15)]]);
sched(A, 1, [['交客户：样板确认', day(2), day(2), 'todo', 'milestone'], ['进场安装', day(4), day(9)]]);
sched(A, 2, [['调试', day(12), day(14)]]);
A.handover = { status: 'accepted', salesBrief: '', assignedPmId: 'JM', submittedBy: 'Candy', submittedAt: NOW - 20 * DAY, briefingAt: NOW - 19 * DAY };
A.paymentRisk = { depositRequired: true, depositStatus: 'pending', level: 'none', resolvedAt: 0 };

/* B · 逾期(一个阶段过了结束日没标完成);客户是总包;只有项目交付日;没有后备 PM;定金已收;周报 PM 确认过 */
const B = mk({ name: 'Phoenix Contact', client: 'Blackfort Pte Ltd', services: ['scale'], delivery: day(25), owners: ['Kai Sheng'] });
B.contacts = [contact('maincon', 'Blackfort Pte Ltd', 'Mr Ng', '+65 6123 0176')];
sched(B, 0, [['材料确认', day(-8), day(-4)], ['白模', day(-3), day(10)]]);
B.handover = { status: 'accepted', salesBrief: '', assignedPmId: 'Kai Sheng', submittedBy: 'Sophie', submittedAt: NOW - 40 * DAY, briefingAt: NOW - 39 * DAY };
B.paymentRisk = { depositRequired: true, depositStatus: 'received', level: 'watch', resolvedAt: 0 };

/* C · 预警(受阻);联系人里没有客户公司;不需要定金;没有任何周报(也没写过 p.update) */
const C = mk({ name: '7 Jalan Girang', client: 'LSZ International Pte Ltd', services: ['cgi'], delivery: day(15), owners: ['Skye'] });
C.contacts = [contact('architect', 'SAA Architects', 'Mr Tan', '+65 6123 0207')];
sched(C, 0, [['后期成图', day(1), day(12), 'block']]);
C.paymentRisk = { depositRequired: false, depositStatus: 'none', level: 'none', resolvedAt: 0 };

/* D · 已完成(完成包已提交,没归档);交付在上个月;手填的联系人角色;Sales 是已删除的账号 */
const D = mk({ name: 'Upper Thomson Scale Model', client: 'Wee Hur Thomson', services: ['scale'], delivery: day(-35), owners: ['Skye'] });
D.contacts = [contact('Project Owner', 'Wee Hur Thomson', 'Mr Goh', '+65 6123 0136')];
sched(D, 0, [['交付', day(-40), day(-36)]]);
D.handover = { status: 'accepted', salesBrief: '', assignedPmId: 'Skye', submittedBy: 'Old Sales', submittedAt: NOW - 90 * DAY, briefingAt: NOW - 89 * DAY };
D.completionReview = { status: 'submitted', summary: '', links: '', submittedBy: 'Skye', submittedAt: NOW - 30 * DAY, approval: { pdId: '', status: 'pending', note: '', decidedAt: 0 } };

/* E · 已归档(开 Invoice 自动归档);交付在 2 个月前 */
const E = mk({ name: 'Showflat Animation', client: 'Example Development Pte Ltd', services: ['ani'], delivery: day(-60), owners: ['Skye'] });
E.contacts = [contact('developer', 'Example Development Pte Ltd', 'Ms Ong', '+65 6123 0158')];
sched(E, 0, [['出片', day(-70), day(-62)]]);
E.archived = true; E.archivedAt = new Date(`${day(-50)}T10:00:00`).getTime(); E.archiveReason = 'invoiced';

/* F · 已归档(手动);同一个月(和 E 同一个交付日);项目名里带公司自己的编号「165-」(平台编号另有一个)*/
const F = mk({ name: '165-Dover Marketing Rendering', client: 'Qingjian', services: ['scale'], delivery: day(-60), owners: ['Kai Sheng'] });
F.archived = true; F.archivedAt = new Date(`${day(-45)}T10:00:00`).getTime(); F.archiveReason = 'manual';

/* G · 没有任何交付日、没有负责 PM、只有后备 PM;电话以「+」开头、内容以「=」开头(Excel 里要是文字);周报草稿上线前 PM 写过 p.update */
const G = mk({ name: '=Woodlands LED Screen', client: 'Sim Lian JV', services: ['led'], owners: [], backupPm: 'JM' });
G.contacts = [contact('developer', 'Sim Lian JV', '-Mr Lee', '+65 6123 0209')];
G.update = { ...G.update, clientPending: '尺寸图还没给。另外灯位也要确认', nextNodes: '· 12/30 现场会\n· 1/5 出图', by: 'JM', at: NOW - 2 * DAY };

/* H · 没交付日、新项目,没有编号(serial 0)、没有积分(手填 0) */
const H = mk({ name: '嘉義川城建設', client: 'TTAD 天子創意', services: ['cgi'], owners: [] });
H.serial = 0; H.points = 0; H.pointsManual = true;
sched(H, 0, []);   // 还没排期

/* I · 项目交付日空,只有业务交付日(取最晚的那个当月份) */
const I = mk({ name: 'Paya Lebar Kit', client: 'PL Dev', services: ['saleskit', 'brochure'], owners: ['JM'] });
I.packages[0].delivery = day(8); I.packages[1].delivery = day(9);
sched(I, 0, [['设计', day(1), day(5)]]); sched(I, 1, [['印刷', day(3), day(8)]]);

/* 售前接洽:开着的、未成交的 —— 不导;已转正式的 —— 要导 */
const AP1 = mk({ name: 'AV 询价 1', client: 'Q1', services: ['av'], owners: [] });
AP1.serial = undefined; AP1.approach = { status: 'open', source: 'av', createdAt: NOW - 5 * DAY };
const AP2 = mk({ name: 'AV 询价 2', client: 'Q2', services: ['av'], owners: [] });
AP2.serial = undefined; AP2.approach = { status: 'lost', source: 'av', createdAt: NOW - 50 * DAY, lostAt: NOW - 40 * DAY, lostBy: 'BD', lostReason: '价格' };
const CV = mk({ name: 'AV Converted Hall', client: 'Hall Co', services: ['av'], delivery: day(20), owners: ['JM'] });
CV.approach = { status: 'converted', source: 'av', createdAt: NOW - 60 * DAY, convertedAt: NOW - 30 * DAY, convertedBy: 'BD' };

const ALL = [A, B, C, D, E, F, G, H, I, AP1, AP2, CV];
for (const p of ALL) insertProject(p);

/* 周报草稿(REQ-076 的表):A 上周确认过、这周只有草稿;B 这周 PM 确认过 */
const draft = (zhWait: string, zhNext: string, enWait: string, enNext: string) => JSON.stringify({
  zh: { done: '· 无', nextNodes: zhNext, risks: '· 无', clientPending: zhWait, needDirector: '· 无', budget: '· 无' },
  en: { done: '· None', nextNodes: enNext, risks: '· None', clientPending: enWait, needDirector: '· None', budget: '· None' },
});
const ins = d.prepare('INSERT INTO weekly_drafts (project_id, week, pm, draft, generated_at, confirmed_at, confirmed_by, final, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
ins.run(A.id, day(-7), 'JM', draft('· 上周的等客户', '· 上周的节点', '· last week wait', '· last week next'), NOW - 7 * DAY, NOW - 6 * DAY, 'JM',
  JSON.stringify({ clientPending: '上周确认的等客户', nextNodes: '上周确认的节点' }), '[]');
ins.run(A.id, day(0), 'JM', draft('· 第 2 轮意见：已发客户确认（12/10），客户未回复\n· 资料未收到 2 项', '· CGI 静帧 初稿：12/12 – 12/20', '· round 2: sent for confirmation (12/10), no reply yet', '· CGI draft: 12/12 – 12/20'), NOW - DAY, null, null, null, '[]');
ins.run(B.id, day(0), 'Kai Sheng', draft('· 无', '· 无', '· None', '· None'), NOW - DAY, NOW - 3600000, 'Kai Sheng',
  JSON.stringify({ clientPending: '· LED 尺寸图还没给', nextNodes: '· 12/30 进场安装前现场会\n· 1/8 白模确认' }), '["clientPending","nextNodes"]');

/* ---------- 取一份 ---------- */
const PD = { name: '总监 PD', role: 'director' as const };
const opts = (lang: 'zh' | 'en') => ({ projects: listProjects(), users: listUsers(), rulesFor: pointRulesFor(), lang, now: NOW });
const zh = R.reportFor(d, PD, opts('zh'));
const en = R.reportFor(d, PD, opts('en'));
const row = (b: { rows: ReportRow[] }, p: Project) => b.rows.find((r) => r.pid === p.id)!;
const stored = (p: Project) => listProjects().find((x) => x.id === p.id)!;

test('范围:全部正式项目(进行中 + 已归档,含售前转正式的);售前接洽(开着的、未成交的)一条都没有', () => {
  const formal = [A, B, C, D, E, F, G, H, I, CV];
  assert.equal(zh.rows.length, formal.length);
  assert.deepEqual(new Set(zh.rows.map((r) => r.pid)), new Set(formal.map((p) => p.id)));
  assert.equal(zh.total, 10);
  assert.equal(zh.archived, 2);
  assert.equal(zh.by, '总监 PD');
});

test('月份:项目交付日的月份;没有就取业务交付日里最晚的;都没有的放最后「未定 TBD」;同一个月连在一起、按交付日排', () => {
  const keys = zh.rows.map((r) => r.monthKey);
  assert.deepEqual(keys, [...keys].sort((a, b) => (a === 'TBD' ? '9999' : a).localeCompare(b === 'TBD' ? '9999' : b)), '按月份从早到晚');
  assert.equal(row(zh, A).month, L.fmtMonth(new Date(`${day(20)}T00:00:00`)));
  assert.equal(row(zh, I).month, L.fmtMonth(new Date(`${day(9)}T00:00:00`)), '项目交付日空 → 业务里最晚的 +9');
  assert.equal(row(zh, I).day, day(9));
  assert.deepEqual(zh.rows.slice(-2).map((r) => r.pid).sort(), [G.id, H.id].sort(), '没有交付日的在最后');
  assert.equal(row(zh, G).month, '未定 TBD');
  assert.equal(row(en, G).month, 'TBD');
  /* 合并:同一个月一组 */
  const spans = L.monthSpans(zh.rows);
  assert.equal(spans.reduce((n, [, c]) => n + c, 0), zh.rows.length);
  for (const [i, n] of spans) for (let k = i; k < i + n; k++) assert.equal(zh.rows[k].monthKey, zh.rows[i].monthKey);
  /* 不写死「这一格正好 2 行」:D 的交付日是今天 − 35 天,E、F 是今天 − 60 天 —— 每个月有几天(比如 12-31 到 1-4)这三个会落在同一个月,
     那一格就是 3 行。要验的是 E、F 挨在一起、而且在同一格里 */
  const ei = zh.rows.findIndex((r) => r.pid === E.id), fi = zh.rows.findIndex((r) => r.pid === F.id);
  assert.equal(Math.abs(ei - fi), 1, 'E、F 同一个交付日 → 挨在一起');
  assert.ok(spans.some(([i, n]) => i <= Math.min(ei, fi) && Math.max(ei, fi) < i + n), 'E、F 同一个交付日 → 合并成一格');
  /* 同一个月按交付日 */
  for (const [i, n] of spans) for (let k = i + 1; k < i + n; k++) assert.ok(zh.rows[k - 1].day <= zh.rows[k].day);
});

test('B Job No = 项目名(和项目页显示的一样,不加平台编号 —— REQ-028 追加;1218 修)', () => {
  /* 有平台编号、项目名里又带公司自己编号的:只写项目名,不会变成「206-165-…」 */
  assert.ok(F.serial && F.serial > 0);
  assert.equal(row(zh, F).job, '165-Dover Marketing Rendering');
  assert.equal(row(en, F).job, '165-Dover Marketing Rendering');
  assert.equal(row(zh, A).job, 'Angullia Prive', '有平台编号的项目:Job No = 项目名');
  assert.equal(row(zh, H).job, '嘉義川城建設');
  /* 每一行都是项目名本身;平台的 3 位编号哪一栏都不出现 */
  for (const b of [zh, en]) for (const r of b.rows) {
    const p = stored(ALL.find((x) => x.id === r.pid)!);
    assert.equal(r.job, p.name);
    const code = String(p.serial || 0).padStart(3, '0');
    if (p.serial) for (const k of L.REPORT_KEYS) assert.ok(!r[k].startsWith(`${code}-`) && !r[k].includes(` ${code}-`), `${p.name} ${k}: ${r[k]}`);
  }
});

test('C 报价单号;D 客户', () => {
  assert.equal(row(zh, A).qn, 'QN26-210');
  assert.equal(row(zh, B).qn, '');
  assert.equal(row(zh, A).client, 'ANGULLIA PRIME PTE LTD');
});

test('E / F 联系人:公司名和客户一样(不分大小写、去掉首尾空格)的第一位;找不到就空着', () => {
  /* A 的第一位同名联系人是建筑师(名字后面多一个空格)—— 按规则取它 */
  assert.equal(row(zh, A).ctype, 'Architect');
  assert.equal(row(zh, A).pic, 'Arch Guy\n+65 1111');
  assert.equal(row(zh, B).ctype, 'Main contractor');
  assert.equal(row(zh, B).ctKey, 'maincon');
  assert.equal(row(zh, B).pic, 'Mr Ng\n+65 6123 0176');
  assert.equal(row(zh, E).ctype, 'Developer');
  assert.equal(row(zh, E).ctKey, 'developer');
  assert.equal(row(zh, C).ctype, '', '联系人里没有客户公司');
  assert.equal(row(zh, C).pic, '');
  assert.equal(row(zh, D).ctype, 'Project Owner', '手填的角色原样');
  assert.equal(row(en, B).ctype, 'Main contractor', '英文界面一样');
  /* 只有公司、没有人名电话的那一行(新建项目时只填了客户)*/
  assert.equal(row(zh, I).ctype, 'Developer');
  assert.equal(row(zh, I).pic, '');
});

test('G 全部业务一行一个,顺序和项目里一样;同一业务有多份写实例名', () => {
  assert.equal(row(zh, A).works, 'CGI 静帧\nLED 大堂\nLED ②');
  assert.equal(row(en, A).works, 'CGI\nLED 大堂\nLED ②');
  assert.equal(row(zh, B).works, '沙盘模型');
});

test('H 项目积分 = projPoints(和平台显示的同一个数);没有就「—」', () => {
  const rf = pointRulesFor();
  for (const p of [A, B, C, D, E, I]) assert.equal(row(zh, p).points, String(projPoints(stored(p), rf(p.created))), p.name);
  assert.ok(Number(row(zh, A).points) > 0);
  assert.equal(row(zh, H).points, '—');
});

test('I 发起交接的 Sales;J 负责 PM + 第二行「后备 X」;没有负责 PM 写「(未指派)」;已删除的账号加「(已删除)」', () => {
  assert.equal(row(zh, A).sales, 'Candy');
  assert.equal(row(zh, C).sales, '', '没发起交接');
  assert.equal(row(zh, D).sales, 'Old Sales（已删除）');
  assert.equal(row(en, D).sales, 'Old Sales (deleted)');
  assert.equal(row(zh, A).pm, 'JM\n后备 Skye');
  assert.equal(row(en, A).pm, 'JM\nBackup Skye');
  assert.equal(row(zh, B).pm, 'Kai Sheng');
  assert.equal(row(zh, H).pm, '（未指派）');
  assert.equal(row(en, H).pm, '(Unassigned)');
  assert.equal(row(zh, G).pm, '（未指派）\n后备 JM');
});

test('K 定金:不用 / 待收 / 已收;中英两套', () => {
  assert.equal(row(zh, A).deposit, '待收');
  assert.equal(row(zh, B).deposit, '已收');
  assert.equal(row(zh, C).deposit, '不用');
  assert.equal(row(en, A).deposit, 'Pending');
  assert.equal(row(en, B).deposit, 'Received');
  assert.equal(row(en, C).deposit, 'Not needed');
  const p = { ...stored(C) } as Project; delete (p as { paymentRisk?: unknown }).paymentRisk;
  assert.equal(L.depositOf(p, 'zh'), '—', '没有这块数据');
});

test('L 最近一个没标完成的排期阶段(按结束日;过期没完成的也算);多个业务时加业务名;红字节点不算;已归档「—」', () => {
  /* A:白模(done)跳过;交客户的红字节点(+2)不算;最早结束的没完成阶段 = CGI 初稿(+6),早于 LED 进场安装(+9) */
  assert.equal(row(zh, A).mid, `${dm(day(6))} · 初稿（CGI 静帧）`);
  assert.equal(row(en, A).mid, `${dm(day(6))} · 初稿 EN (CGI)`);
  /* B:材料确认 -4 天就该结束、没标完成 → 算它(最早) */
  assert.equal(row(zh, B).mid, `${dm(day(-4))} · 材料确认`, '一个业务不加业务名');
  assert.equal(row(zh, C).mid, `${dm(day(12))} · 后期成图`, '受阻的也算没完成');
  assert.equal(row(zh, E).mid, '—', '已归档');
  assert.equal(row(zh, H).mid, '—', '没有排期日期');
});

test('M 业务交付日里最晚的;没有就用项目交付日;都没有「—」', () => {
  assert.equal(row(zh, A).deadline, dmy(day(20)));
  assert.equal(row(zh, B).deadline, dmy(day(25)), '业务没填 → 项目交付日');
  assert.equal(row(zh, I).deadline, dmy(day(9)));
  assert.equal(row(zh, G).deadline, '—');
  assert.match(row(zh, A).deadline, /^\d{2} [A-Z][a-z]{2} \d{4}$/);
});

test('N Remark:最新一周(PM 确认过的用确认的,只有草稿的用草稿);已归档写日期和原因;没有周报「(还没有周报)」', () => {
  /* A:最新一周 = 这周,只有草稿 → 用草稿(中文界面中文那份),各取第一句 */
  assert.equal(row(zh, A).remark, '等客户：第 2 轮意见：已发客户确认（12/10），客户未回复\n接下来：CGI 静帧 初稿：12/12 – 12/20');
  assert.equal(row(en, A).remark, 'Waiting on client: round 2: sent for confirmation (12/10), no reply yet\nNext: CGI draft: 12/12 – 12/20');
  /* B:这周 PM 确认过 → 用确认的(不是草稿里的「无」) */
  assert.equal(row(zh, B).remark, '等客户：LED 尺寸图还没给\n接下来：12/30 进场安装前现场会');
  assert.equal(row(en, B).remark, 'Waiting on client: LED 尺寸图还没给\nNext: 12/30 进场安装前现场会', 'PM 写的内容原样');
  assert.equal(row(zh, C).remark, '（还没有周报）');
  assert.equal(row(en, C).remark, '(No weekly update yet)');
  assert.equal(row(zh, E).remark, `已归档 ${day(-50)}（已开 Invoice）`);
  assert.equal(row(zh, F).remark, `已归档 ${day(-45)}（手动归档）`);
  assert.equal(row(en, F).remark, `Archived ${day(-45)} (archived manually)`);
  /* G:没有草稿那一行,但 PM 写过周报(p.update)→ 用它;一行里有两句只要第一句 */
  assert.equal(row(zh, G).remark, '等客户：尺寸图还没给\n接下来：12/30 现场会');
  /* 两栏都是「无」 */
  assert.equal(L.remarkOf(stored(C), 'zh', { week: day(0), draft: JSON.parse(draft('· 无', '· 无', '· None', '· None')), final: null, confirmedAt: null }), '—');
  /* 确认以后又在项目里直接改过周报:用改过的 */
  const p = stored(B);
  p.update = { ...p.update, clientPending: '确认后改过的', nextNodes: '', at: NOW };
  assert.equal(L.remarkOf(p, 'zh', { week: day(0), draft: JSON.parse(draft('· 无', '· 无', '· None', '· None')), final: { clientPending: '旧的' }, confirmedAt: NOW - 3600000 }), '等客户：确认后改过的');
  assert.equal(L.firstSentence('· 无\n· 第二行'), '第二行');
  assert.equal(L.firstSentence('Rendering due. Then VR.'), 'Rendering due');
});

test('Job No 底色 = 项目页「健康」同一个判断;已完成浅灰蓝;已归档灰底', () => {
  assert.equal(row(zh, A).health, 'ok');
  assert.equal(row(zh, B).health, 'over');
  assert.equal(row(zh, C).health, 'risk');
  assert.equal(row(zh, D).health, 'completed');
  assert.equal(row(zh, E).health, 'archived');
  assert.equal(row(zh, F).health, 'archived');
  for (const p of [A, B, C, D, G, H, I, CV]) {
    const s = stored(p);
    const st = projStage(s);
    assert.equal(row(zh, p).health, st === 'complete' || st === 'invoice' ? 'completed' : projectHealth(s), p.name);
    assert.equal(row(zh, p).health, listHealth(s));
  }
  assert.deepEqual([L.HEALTH_FILL.ok, L.HEALTH_FILL.risk, L.HEALTH_FILL.over, L.HEALTH_FILL.archived], ['2EA44F', 'FFFF33', 'FF3333', 'D9D9D9']);
});

test('权限:只有 PD / BD(含 FW);PM、Sales、Finance、Engineer 403,提示中英两段', () => {
  for (const me of [{ name: 'Fengwen', role: 'director' }, { name: 'BD', role: 'bd' }] as const) assert.equal(R.reportFor(d, me, opts('zh')).rows.length, 10);
  for (const me of [{ name: 'JM', role: 'pm' }, { name: 'Candy', role: 'sales' }, { name: 'Fiona', role: 'finance' }, { name: 'Eric', role: 'member' }] as const) {
    assert.throws(() => R.reportFor(d, me, opts('zh')), (e: unknown) => {
      assert.ok(e instanceof R.ReportError);
      assert.equal(e.status, 403);
      const [a, b] = e.message.split(' / Only');
      assert.match(a, CJK); assert.doesNotMatch(b, CJK);
      return true;
    }, me.name);
  }
});

test('英文界面:表头一样,格子里没有界面中文(用户填的内容除外)', () => {
  const userText = new Set(['嘉義川城建設', 'TTAD 天子創意', 'LED 尺寸图还没给', '12/30 进场安装前现场会', 'AV 询价']);
  for (const r of en.rows) {
    for (const k of ['month', 'ctype', 'points', 'sales', 'pm', 'deposit', 'deadline'] as const) assert.doesNotMatch(r[k].replace(/嘉義川城建設/, ''), CJK, `${r.job} ${k}`);
    if (![B.id, G.id].includes(r.pid)) assert.doesNotMatch(r.remark, CJK, `${r.job} remark`);
    if (r.pid !== A.id && r.pid !== C.id) assert.doesNotMatch(r.mid.replace(/ · .*$/, ''), CJK);
  }
  void userText;
  assert.equal(L.REPORT_HEAD.length, 14);
  assert.ok(!L.REPORT_HEAD.includes('Project Level' as never), '拿掉了 Project Level');
  for (const [k, v] of L.reportNotes('en', { at: NOW, by: 'BD', total: 3, archived: 1 })) { assert.doesNotMatch(k, CJK); assert.doesNotMatch(v, CJK); }
  for (const [, v] of L.reportNotes('zh', { at: NOW, by: 'BD', total: 3, archived: 1 }).slice(0, -1)) assert.match(v, CJK);
});

test('Excel:14 栏、月份合并、冻结、筛选、底色、表头颜色、A3 横向一页宽、每页重复表头;「+65…」「=…」是文字;第二张表「说明 Notes」', async () => {
  const buf = await buildReportXlsx(ExcelJS as never, zh.rows, { lang: 'zh', at: NOW, by: '总监 PD', total: zh.total, archived: zh.archived });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet('Projects')!;
  assert.ok(ws);
  assert.equal(ws.rowCount, zh.rows.length + 1);
  assert.deepEqual(L.REPORT_HEAD.map((_, i) => ws.getRow(1).getCell(i + 1).value), [...L.REPORT_HEAD]);
  /* 冻结表头和前两栏 */
  assert.equal(ws.views[0].state, 'frozen');
  assert.equal((ws.views[0] as { xSplit: number }).xSplit, 2);
  assert.equal((ws.views[0] as { ySplit: number }).ySplit, 1);
  /* 筛选 */
  assert.equal(ws.autoFilter, `A1:N${zh.rows.length + 1}`);
  /* 打印:A3(8)横向、一页宽、每页重复表头 */
  assert.equal(ws.pageSetup.paperSize, 8);
  assert.equal(ws.pageSetup.orientation, 'landscape');
  assert.equal(ws.pageSetup.fitToWidth, 1);
  assert.equal(ws.pageSetup.fitToHeight, 0);
  assert.equal(ws.pageSetup.printTitlesRow, '1:1');
  /* 表头颜色:F 红字;L 橙底;M 红底白字;N 黄底;其余浅灰 */
  const h = (c: string) => ws.getCell(`${c}1`);
  const fg = (c: ExcelJS.Cell) => (c.fill as ExcelJS.FillPattern | undefined)?.fgColor?.argb;
  assert.equal(fg(h('A')), 'FFD9D9D9');
  assert.equal(h('F').font.color?.argb, 'FFFF0000');
  assert.equal(fg(h('L')), 'FFFF9933');
  assert.equal(fg(h('M')), 'FFFF3333');
  assert.equal(h('M').font.color?.argb, 'FFFFFFFF');
  assert.equal(fg(h('N')), 'FFFFFF00');
  /* 每一行:和预览同一份;Job No 底色 = 健康度;已归档整行灰字;Company Type 底色 */
  zh.rows.forEach((r, i) => {
    const xr = ws.getRow(i + 2);
    assert.equal(fg(xr.getCell(2)), 'FF' + L.HEALTH_FILL[r.health], r.job);
    L.REPORT_KEYS.forEach((k, ci) => {
      if (k === 'month') return;
      const c = xr.getCell(ci + 1);
      assert.equal(c.value ?? '', r[k], `${r.job} ${k}`);
      assert.equal(c.type, r[k] ? ExcelJS.ValueType.String : ExcelJS.ValueType.Null, `${r.job} ${k} 是文字`);
      assert.equal(c.alignment?.wrapText, true);
      assert.equal(c.alignment?.vertical, 'top');
      if (r.health === 'archived' && k !== 'job') assert.equal(c.font.color?.argb, 'FF808080');
    });
    const ct = fg(xr.getCell(5));
    assert.equal(ct, r.ctKey === 'developer' ? 'FF2EA44F' : r.ctKey === 'maincon' ? 'FFFF9933' : undefined, `${r.job} Company Type 底色`);
    assert.ok((xr.height || 0) >= 18);
  });
  /* 月份合并 */
  const merges = (ws.model as { merges: string[] }).merges;
  const spans = L.monthSpans(zh.rows).filter(([, n]) => n > 1);
  assert.equal(merges.length, spans.length);
  for (const [i, n] of spans) assert.ok(merges.includes(`A${i + 2}:A${i + 1 + n}`));
  /* 「+65 …」「=…」「-Mr Lee」是文字,不是公式 */
  const gi = zh.rows.findIndex((r) => r.pid === G.id) + 2;
  assert.equal(ws.getCell(`B${gi}`).type, ExcelJS.ValueType.String);
  assert.equal(ws.getCell(`B${gi}`).value, '=Woodlands LED Screen');
  const fi = zh.rows.findIndex((r) => r.pid === F.id) + 2;
  assert.equal(ws.getCell(`B${fi}`).value, '165-Dover Marketing Rendering', 'Excel 里 Job No 也是项目名');
  assert.equal(ws.getCell(`F${gi}`).value, '-Mr Lee\n+65 6123 0209');
  assert.equal(ws.getCell(`F${gi}`).type, ExcelJS.ValueType.String);
  const raw = L.reportRow({ ...stored(G), serial: 0, name: '=SUM(1,2)' } as Project, { lang: 'zh', rulesPoints: () => 0 });
  const b2 = await buildReportXlsx(ExcelJS as never, [raw], { lang: 'zh', at: NOW, by: 'x', total: 1, archived: 0 });
  const w2 = new ExcelJS.Workbook(); await w2.xlsx.load(b2);
  assert.equal(w2.getWorksheet('Projects')!.getCell('B2').type, ExcelJS.ValueType.String);
  assert.equal(w2.getWorksheet('Projects')!.getCell('B2').value, '=SUM(1,2)');
  /* 第二张表 */
  const notes = wb.getWorksheet('说明 Notes')!;
  assert.ok(notes);
  assert.match(String(notes.getCell('B1').value), /浅灰蓝 = 已完成/);
  assert.match(String(notes.getCell('B3').value), /全部正式项目 10 个（进行中 8 \+ 已归档 2）/);
  assert.match(String(notes.getCell('B6').value), /总监 PD$/);
  const en2 = await buildReportXlsx(ExcelJS as never, en.rows, { lang: 'en', at: NOW, by: 'BD', total: en.total, archived: en.archived });
  const w3 = new ExcelJS.Workbook(); await w3.xlsx.load(en2);
  assert.ok(w3.getWorksheet('Notes'));
  assert.equal(L.reportFileName(NOW), `Audax_Project_Report_${day(0)}.xlsx`);
});

test('只读:取总表前后,库里每一张表一行不变(不生成周报草稿、不改项目)', () => {
  const tables = (d.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name);
  const snap = () => JSON.stringify(tables.map((t) => [t, d.prepare(`SELECT * FROM "${t}"`).all()]));
  const before = snap();
  R.reportFor(d, PD, opts('zh'));
  R.reportFor(d, { name: 'BD', role: 'bd' }, opts('en'));
  try { R.reportFor(d, { name: 'JM', role: 'pm' }, opts('zh')); } catch { /* 403 */ }
  assert.equal(snap(), before);
  assert.equal((d.prepare('SELECT COUNT(*) n FROM weekly_drafts').get() as { n: number }).n, 3, '没有生成这一周的草稿');
  void T0;
});
