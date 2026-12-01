/* REQ-067 · 项目成员:复杂度、后备 PM。
   验收:4 种提示(等级不够 / 已带复杂项目 / 没有后备 / 后备和负责相同)都能触发,红的不能保存,黄的写原因后可以保存。
   另外:只有 PD / BD 能指派(接口 403);Sales 提交 → PD / BD 指派 → PM 接单;后备 PM 能操作修改记录和排期;
   复杂度、破例记录只下发给 PD / BD。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-067-'));
process.env.AUDAX_DATA_DIR = dir;
process.env.AUDAX_NO_BACKUP = '1';
(globalThis as { require?: unknown }).require = (id: string) => {
  if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
  throw new Error(`unexpected require ${id}`);
};

const { newProject } = await import('../project.ts');
const T = await import('../team067.ts');
const { DEFAULT_TEAM_RULES, blocking, isActive, leadOf, loadOf, maxComplexFor, needsReason, redactTeam, teamAlerts, teamChecks, teamLine, validateTeamRules } = T;
const { applyAction, transferInProject } = await import('../../server/actions.ts');
const { DEFAULT_REV_RULES } = await import('../revisions.ts');
const { DEFAULT_ROUND_RULES } = await import('../revRounds.ts');
const { DEFAULT_MEETING_RULES, mergeActive } = await import('../meetings.ts');
const { canEditIn, canRecordRev, canRowEdit, canSeeProject, visibleProjects } = await import('../permissions.ts');
const { redactProject } = await import('../permRedact.ts');
const { LOG_MSG, logText } = await import('../logmsg.ts');
const { pendingWorkflowAction } = await import('../project.ts');
type Project = import('../types.ts').Project;
type Person = import('../team067.ts').Person;

const PD = { name: 'PD', role: 'director' as const };
const BD = { name: 'BD', role: 'bd' as const };
const SALLY = { name: 'Sally', role: 'sales' as const };
const KEN = { name: 'Ken', role: 'pm' as const };
const SKYE = { name: 'Skye', role: 'pm' as const };
const ALICE = { name: 'Alice', role: 'pm' as const };
const DYLAN = { name: 'Dylan', role: 'member' as const };
const VERA = { name: 'Vera', role: 'viewer' as const };
const CJK = /[㐀-鿿]/;
const err = (n: string, re?: RegExp) => (e: Error) => e.constructor.name === n && (!re || re.test(e.message));
/* 原型里的 4 个人:Skye(Senior,效果图「可带教」,带着 1 个复杂项目)、Ken(PM,效果图「可独立」)、Alice(新人,「了解」)、Jason(新人)。
   效果图 = persp,动画 = anim */
const P: Record<string, Person> = {
  Skye: { name: 'Skye', role: 'pm', pmLevel: 'senior', levels: { persp: 4, anim: 3 } },
  Ken: { name: 'Ken', role: 'pm', pmLevel: 'pm', levels: { persp: 3, anim: 2 } },
  Alice: { name: 'Alice', role: 'pm', pmLevel: 'coord', levels: { persp: 1 } },
  Jason: { name: 'Jason', role: 'pm', pmLevel: 'coord', levels: { persp: 2 } },
  PD: { name: 'PD', role: 'director', pmLevel: '', levels: {} },
};
let seq = 0;
const proj = (svcs = ['cgi'], o: Partial<Project> = {}): Project => Object.assign(newProject({ name: `T${++seq}`, client: 'C', services: svcs, start: '2026-12-01', owners: [] } as never),
  { handover: { status: 'not_started', salesBrief: '', assignedPmId: '', submittedBy: '', submittedAt: 0, briefingAt: 0 } }, o);   // 交接块平时由读库时的迁移补上
/* 已经有人在带的复杂项目 */
const others: Project[] = [proj(['cgi'], { owners: ['Skye'], complexity: 'complex', backupPm: 'Ken' })];
function ctx(gate = true, rules = DEFAULT_TEAM_RULES) {
  return {
    warns: [] as string[],
    rev: DEFAULT_REV_RULES, round: DEFAULT_ROUND_RULES,
    team: { person: (n: string) => P[n] || null, gate: () => gate, rules: () => rules, load: (n: string, except?: string) => loadOf(others, n, except) },
  };
}
const team = (u: { name: string; role: string }, p: Project, o: Record<string, unknown>, c = ctx()) => applyAction(u as never, p, { type: 'setTeam', complexity: 'standard', lead: 'Ken', backup: 'Skye', ...o } as never, c);
const check = (o: Omit<Partial<Parameters<typeof teamChecks>[0]>, 'lead' | 'backup'> & { lead?: string | null; backup?: string | null }) => teamChecks({
  complexity: 'complex', svcs: ['cgi'], gate: true, leadComplex: 0, maxComplex: 1, ...o,
  lead: o.lead === undefined ? P.Ken : o.lead ? P[o.lead] : null,
  backup: o.backup === undefined ? P.Skye : o.backup ? P[o.backup] : null,
} as never);
const kinds = (cs: { kind: string; tone: string }[]) => cs.map((c) => `${c.kind}:${c.tone}`);

/* ---------- 4 种提示(纯函数) ---------- */

test('REQ-067 验收 · 4 种提示都能触发:等级不够(红)/ 已带复杂项目(黄)/ 没有后备(红)/ 后备和负责相同(红)', () => {
  assert.deepEqual(kinds(check({})), []);                                                     // Ken 可独立 + 后备 Skye:可以
  assert.deepEqual(kinds(check({ lead: 'Alice' })), ['leadLevel:red']);                        // 1 等级不够
  assert.match(check({ lead: 'Alice' })[0].zh, /Alice 在效果图「了解」。复杂项目的负责 PM 必须在每个业务都「可独立」。新人可以加为「跟项目成员」/);
  assert.deepEqual(kinds(check({ lead: 'Skye', backup: 'Ken', leadComplex: 1 })), ['complexLoad:yellow']);   // 2 已带 1 个复杂项目
  assert.match(check({ lead: 'Skye', backup: 'Ken', leadComplex: 1 })[0].zh, /已经在带 1 个复杂项目。每人同时最多 1 个；PD \/ BD 可以破例，要写原因/);
  assert.deepEqual(kinds(check({ backup: null })), ['noBackup:red']);                          // 3 没有后备
  assert.deepEqual(kinds(check({ complexity: 'standard', backup: null })), ['noBackup:red']);
  assert.deepEqual(kinds(check({ backup: 'Ken' })), ['same:red']);                             // 4 后备和负责相同
  /* 红的不能保存,黄的要写原因 */
  assert.equal(blocking(check({ lead: 'Alice' })).length, 1);
  assert.equal(needsReason(check({ lead: 'Skye', backup: 'Ken', leadComplex: 1 })), true);
  assert.equal(blocking(check({ lead: 'Skye', backup: 'Ken', leadComplex: 1 })).length, 0);
  /* 都有英文 */
  for (const c of [...check({ lead: 'Alice', backup: 'Alice' }), ...check({ lead: 'Skye', backup: null, leadComplex: 3 })]) assert.doesNotMatch(c.en, CJK, c.kind);
});

test('REQ-067 · 等级:复杂项目的负责 PM 每个业务都要「可独立」;其他项目沿用「至少一个业务可协助」;后备 PM 每个业务至少「可协助」', () => {
  /* 效果图 + 动画:Ken 动画只到「可协助」→ 复杂项目不行,标准项目可以 */
  assert.deepEqual(kinds(check({ svcs: ['cgi', 'ani'] })), ['leadLevel:red']);
  assert.match(check({ svcs: ['cgi', 'ani'] })[0].zh, /Ken 在动画「可协助」/);
  assert.deepEqual(kinds(check({ svcs: ['cgi', 'ani'], lead: 'Skye', backup: 'Ken' })), []);
  assert.deepEqual(kinds(check({ svcs: ['cgi', 'ani'], complexity: 'standard' })), []);
  /* 标准项目:Alice 一个业务都没到「可协助」→ 不行(REQ-062 原规则);Jason 到了 → 可以 */
  assert.deepEqual(kinds(check({ complexity: 'standard', lead: 'Alice' })), ['leadAssist:red']);
  assert.deepEqual(kinds(check({ complexity: 'standard', lead: 'Jason', backup: 'Ken' })), []);
  /* 后备 PM:Alice 不到「可协助」;Jason 动画没学 → 效果图 + 动画的项目不行 */
  assert.deepEqual(kinds(check({ complexity: 'standard', backup: 'Alice' })), ['backupLevel:red']);
  assert.deepEqual(kinds(check({ complexity: 'standard', svcs: ['cgi', 'ani'], backup: 'Jason' })), ['backupLevel:red']);
  assert.match(check({ complexity: 'standard', svcs: ['cgi', 'ani'], backup: 'Jason' })[0].zh, /后备 PM Jason 在动画「未学」/);
  /* PD / BD 不看等级;只有「其他业务」的项目不看等级 */
  assert.deepEqual(kinds(check({ lead: 'PD', backup: 'Ken' })), []);
  assert.deepEqual(kinds(check({ svcs: ['others'], lead: 'Alice', backup: 'Jason' })), []);
  /* 简单项目:不要求后备 */
  assert.deepEqual(kinds(check({ complexity: 'simple', backup: null })), []);
});

test('REQ-067 · 等级提示跟「派项目限制」开关走(JM 1130):关着只提醒;没有后备、后备和负责相同不看开关', () => {
  assert.deepEqual(kinds(check({ gate: false, lead: 'Alice', backup: 'Alice' })), ['leadLevel:note', 'same:red']);
  assert.match(check({ gate: false, lead: 'Alice' })[0].zh, /派项目限制没开，只提醒/);
  assert.deepEqual(kinds(check({ gate: false, complexity: 'standard', backup: 'Alice' })), ['backupLevel:note']);
  assert.deepEqual(kinds(check({ gate: false, backup: null })), ['noBackup:red']);
});

test('REQ-067 · 规则设置:「复杂」的参考定义可改;复杂项目上限按 PM 级别可改(默认都是 1)', () => {
  assert.equal(DEFAULT_TEAM_RULES.defZh, '全套项目，或顾问 ≥ 3 方，或图量 ≥ 15 张');
  assert.doesNotMatch(DEFAULT_TEAM_RULES.defEn, CJK);
  assert.deepEqual(Object.values(DEFAULT_TEAM_RULES.maxComplex), [1, 1, 1, 1, 1]);
  const r = validateTeamRules({ defZh: '全套', defEn: 'Full package', maxComplex: { senior: 2 } });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual([maxComplexFor(r.rules, 'senior'), maxComplexFor(r.rules, 'pm'), maxComplexFor(r.rules, ''), maxComplexFor(r.rules, 'weird')], [2, 1, 1, 1]);
  assert.equal(validateTeamRules({ defZh: '', defEn: 'x' }).ok, false);
  assert.equal(validateTeamRules({ defZh: 'x', defEn: 'x', maxComplex: { pm: -1 } }).ok, false);
  assert.equal(validateTeamRules({ defZh: 'x', defEn: 'x', maxComplex: { pm: 1.5 } }).ok, false);
  /* Senior 上限改成 2:Skye 带 1 个还可以再带,不出黄色 */
  assert.deepEqual(kinds(check({ lead: 'Skye', backup: 'Ken', leadComplex: 1, maxComplex: 2 })), []);
});

test('REQ-067 · 在带:当负责 PM、还没完成 / 开票、没归档的正式项目;复杂的单独数;当后备的另算', () => {
  const ps = [
    proj(['cgi'], { owners: ['Ken'], complexity: 'complex' }),
    proj(['cgi'], { owners: ['Ken', 'Skye'], complexity: 'standard', backupPm: 'Skye' }),
    proj(['cgi'], { owners: ['Skye', 'Ken'], complexity: 'complex' }),               // Ken 不是负责 PM
    proj(['cgi'], { owners: ['Ken'], complexity: 'complex', archived: true }),
    proj(['cgi'], { owners: ['Ken'], complexity: 'complex', stage: 'complete' }),
    proj(['cgi'], { owners: ['Ken'], complexity: 'complex', approach: { status: 'open' } as never }),
  ];
  assert.deepEqual(loadOf(ps, 'Ken'), { complex: 1, total: 2, backup: 0 });
  assert.deepEqual(loadOf(ps, 'Skye'), { complex: 1, total: 1, backup: 1 });
  assert.deepEqual(loadOf(ps, 'Ken', ps[0].id), { complex: 0, total: 1, backup: 0 });   // 不算正在改的这个项目
  assert.equal(isActive(ps[3]), false);
  assert.equal(leadOf(ps[2]), 'Skye');
});

/* ---------- 保存(接口) ---------- */

test('REQ-067 验收 · 保存:红的(等级不够 / 没有后备 / 后备和负责相同)→ 400、什么都不改;黄的不写原因 → 400,写了原因 → 保存并留记录', () => {
  const p = proj();
  const before = JSON.stringify(p);
  assert.throws(() => team(PD, p, { complexity: 'complex', lead: 'Alice' }), err('ValidationError', /可独立/));
  assert.throws(() => team(PD, p, { complexity: 'standard', backup: '' }), err('ValidationError', /必须指定后备 PM/));
  assert.throws(() => team(PD, p, { complexity: 'complex', backup: 'Ken' }), err('ValidationError', /不能和负责 PM 是同一个人/));
  assert.throws(() => team(PD, p, { complexity: 'nope' }), err('ValidationError', /复杂度/));
  assert.throws(() => team(PD, p, { lead: '' }), err('ValidationError', /负责 PM/));
  assert.throws(() => team(PD, p, { backup: 'Ghost' }), err('ValidationError', /找不到/));
  assert.equal(JSON.stringify(p), before);
  /* 黄:Skye 已经在带 1 个复杂项目 */
  assert.throws(() => team(BD, p, { complexity: 'complex', lead: 'Skye', backup: 'Ken' }), err('ValidationError', /破例原因/));
  assert.equal(JSON.stringify(p), before);
  team(BD, p, { complexity: 'complex', lead: 'Skye', backup: 'Ken', reason: '客户指定 Skye,Ken 做后备' });
  assert.deepEqual([p.complexity, leadOf(p), p.backupPm], ['complex', 'Skye', 'Ken']);
  assert.equal(p.teamOverrides!.length, 1);
  assert.deepEqual([p.teamOverrides![0].who, p.teamOverrides![0].n, p.teamOverrides![0].max, p.teamOverrides![0].reason, p.teamOverrides![0].by], ['Skye', 1, 1, '客户指定 Skye,Ken 做后备', 'BD']);
  assert.deepEqual(p.log.slice(0, 2).map((l) => l.k), ['team.override', 'team.set']);
  assert.ok(p.capCheckAt);
  /* 简单项目:不要后备也可以 */
  const q = proj();
  team(PD, q, { complexity: 'simple', lead: 'Jason', backup: '' });
  assert.deepEqual([q.complexity, leadOf(q), q.backupPm], ['simple', 'Jason', undefined]);
  /* 换负责 PM:新的排到 owners 第一位,原来的留着 */
  const r = proj(['cgi'], { owners: ['Jason', 'Ken'] });
  team(PD, r, { lead: 'Ken', backup: 'Skye' });
  assert.deepEqual(r.owners, ['Ken', 'Jason']);
  /* 派项目限制关着:等级不够只提醒(warns),可以保存 */
  const s = proj();
  const c = ctx(false);
  team(PD, s, { complexity: 'complex', lead: 'Jason', backup: 'Ken' }, c);
  assert.equal(leadOf(s), 'Jason');
  assert.equal(c.warns.length, 1);
  assert.match(c.warns[0], /只提醒/);
});

test('REQ-067 · 只有 PD / BD(含 FW)能指派:PM / Sales / 成员 / 只读 → 403', () => {
  const p = proj(['cgi'], { owners: ['Ken'] });
  for (const u of [KEN, SKYE, SALLY, DYLAN, VERA]) assert.throws(() => team(u as never, p, {}), err('PermissionError'), u.name);
  assert.equal(p.complexity, undefined);
  team(BD, p, {});
  assert.equal(p.complexity, 'standard');
  /* 售前记录不能指派(REQ-054 原规则) */
  const a = proj(['cgi'], { approach: { status: 'open' } as never });
  assert.throws(() => team(PD, a, {}), err('ValidationError', /先转为正式项目/));
});

test('REQ-067 · 交接:Sales 提交时不能指定 PM(403)→ PD / BD 指派 → PM 接单', () => {
  const p = proj();
  assert.throws(() => applyAction(SALLY, p, { type: 'submitHandover', salesBrief: 'b', assignedPmId: 'Ken' }), err('PermissionError', /Sales 不能指定 PM/));
  applyAction(SALLY, p, { type: 'submitHandover', salesBrief: '交接简报' } as never);
  assert.deepEqual([p.handover!.status, p.handover!.assignedPmId, p.owners], ['submitted', '', []]);
  assert.equal(p.log[0].k, 'wf.handoverSubmitNoPm');
  assert.deepEqual(pendingWorkflowAction(p, PD), { key: 'assignPm', label: '指派负责 PM', labelEn: 'Assign the lead PM' });
  assert.equal(pendingWorkflowAction(p, KEN), null);
  assert.throws(() => applyAction(PD, p, { type: 'acceptHandover' }), err('ValidationError', /还没指派 PM/));
  /* Sales 改简报可以,改 PM 不行 */
  applyAction(SALLY, p, { type: 'editHandover', salesBrief: '改过的简报' } as never);
  assert.equal(p.handover!.salesBrief, '改过的简报');
  assert.throws(() => applyAction(SALLY, p, { type: 'editHandover', salesBrief: 'x', assignedPmId: 'Ken' }), err('PermissionError'));
  /* PD 在「负责 / 后备 PM」里指派 → 接单 PM 跟着定 */
  team(PD, p, {});
  assert.equal(p.handover!.assignedPmId, 'Ken');
  assert.equal(p.log.find((l) => l.k === 'wf.handoverAssign')!.p!.to, 'Ken');
  assert.deepEqual(pendingWorkflowAction(p, KEN)?.key, 'accept');
  applyAction(KEN, p, { type: 'acceptHandover' });
  assert.equal(p.handover!.status, 'accepted');
  /* 项目已经有负责 PM(PD 建项目时指派了):Sales 提交就直接交给他 */
  const q = proj(['cgi'], { owners: ['Skye'] });
  applyAction(SALLY, q, { type: 'submitHandover', salesBrief: 'b' } as never);
  assert.equal(q.handover!.assignedPmId, 'Skye');
  /* PD / BD 提交时可以直接指定 */
  const r = proj();
  applyAction(PD, r, { type: 'submitHandover', salesBrief: 'b', assignedPmId: 'Ken' });
  assert.deepEqual([r.handover!.assignedPmId, r.owners], ['Ken', ['Ken']]);
});

test('REQ-067 · 后备 PM:看得到项目,能操作修改记录、排期、交接会议;清单、项目信息只读;不是后备的 PM 不行', () => {
  const p = proj(['cgi'], { owners: ['Ken'], backupPm: 'Skye', complexity: 'standard' });
  assert.equal(canSeeProject(SKYE, p), true);
  assert.equal(canSeeProject(ALICE, p), false);
  assert.deepEqual(visibleProjects(SKYE, [p]).length, 1);
  assert.equal(canEditIn(SKYE, p, 'schedule'), true);
  assert.equal(canEditIn(SKYE, p, 'checklist'), false);
  assert.equal(canRowEdit(SKYE, p, p.packages[0].schedule[0]), true);
  assert.equal(canRecordRev(SKYE, p), true);
  assert.equal(canRecordRev(ALICE, p), false);
  const cal = p.packages[0].calendar!;
  applyAction(SKYE, p, { type: 'saveCalendar', pkg: 0, stages: cal.stages, boundaries: cal.boundaries, excludeHolidays: false } as never);
  applyAction(SKYE, p, { type: 'setRowStatus', pkg: 0, idx: 0, status: 'wip' });
  applyAction(SKYE, p, { type: 'editSched', pkg: 0, idx: 0, field: 'note', value: '后备改的' } as never);
  applyAction(SKYE, p, { type: 'roundStart', pkg: 0, sample: 'v1', date: '2026-12-01', dueDate: '2026-12-03', dueTime: '' } as never, ctx());
  assert.equal(p.packages[0].revisions!.length, 1);
  assert.equal(p.packages[0].revisions![0].by, 'Skye');
  const it = p.checklist!.flatMap((g) => g.items)[0];
  assert.throws(() => applyAction(SKYE, p, { type: 'setClStatus', item: it.id!, value: 'received' }), err('PermissionError'));
  assert.throws(() => applyAction(SKYE, p, { type: 'renameProject', name: 'x' }), err('PermissionError'));
  assert.throws(() => applyAction(SKYE, p, { type: 'submitCompletion', summary: 'x', links: '' } as never), err('PermissionError'));
  for (const u of [ALICE, SALLY, DYLAN]) {
    assert.throws(() => applyAction(u as never, p, { type: 'saveCalendar', pkg: 0, stages: cal.stages, boundaries: cal.boundaries, excludeHolidays: false } as never), err('PermissionError'), u.name);
    assert.throws(() => applyAction(u as never, p, { type: 'roundStart', pkg: 0, sample: 'v2', date: '2026-12-01', dueDate: '2026-12-03', dueTime: '' } as never, ctx()), err('PermissionError'), u.name);
  }
  /* 不再是后备了 → 权限跟着没了 */
  team(PD, p, { complexity: 'standard', lead: 'Ken', backup: 'Jason' });
  assert.equal(canEditIn(SKYE, p, 'schedule'), false);
  assert.equal(canSeeProject(SKYE, p), false);
});

test('REQ-067 · 转交:负责 PM 转给谁,谁就是负责 PM(还在第一位);后备 PM 也跟着转;转完和负责是同一个人就清掉后备', () => {
  const p = proj(['cgi'], { owners: ['Ken', 'Jason'], backupPm: 'Skye' });
  transferInProject(p, 'PD', 'Ken', 'Alice', false);
  assert.deepEqual(p.owners, ['Alice', 'Jason']);
  transferInProject(p, 'PD', 'Skye', 'Ken', false);
  assert.equal(p.backupPm, 'Ken');
  transferInProject(p, 'PD', 'Alice', 'Ken', false);
  assert.deepEqual([p.owners, p.backupPm], [['Ken', 'Jason'], undefined]);
});

test('REQ-067 · 删除用户 / 改名:后备 PM 跟着交给接手人 / 改成新名字;删除前的「名下还有什么」算上后备', async () => {
  const { handOverWork, renameInProject, workOf } = await import('../peopleRefs.ts');
  const p = proj(['cgi'], { owners: ['Ken'], backupPm: 'Skye' });
  assert.deepEqual(workOf([p], 'Skye').projects, [p.id]);
  renameInProject(p, 'Skye', 'Skye Tan');
  assert.equal(p.backupPm, 'Skye Tan');
  handOverWork(p, 'Skye Tan', { projects: 'Jason', tasks: '', checklist: '' });
  assert.equal(p.backupPm, 'Jason');
  handOverWork(p, 'Jason', { projects: 'Ken', tasks: '', checklist: '' });   // 交给了负责 PM 本人 → 后备清掉
  assert.equal(p.backupPm, undefined);
  /* 拿掉负责 PM,下一个是后备 → 后备清掉;没有负责 PM 时不能把后备加成负责 */
  const q = proj(['cgi'], { owners: ['Ken', 'Skye'], backupPm: 'Skye' });
  applyAction(PD, q, { type: 'removeOwner', name: 'Ken' });
  assert.deepEqual([q.owners, q.backupPm], [['Skye'], undefined]);
  const r = proj(['cgi'], { owners: [], backupPm: 'Skye' });
  assert.throws(() => applyAction(PD, r, { type: 'addOwner', name: 'Skye' }), err('ValidationError', /同一个人/));
});

test('REQ-067 · 只有 PD / BD 看得到复杂度:别的角色拿到的项目里只留「简单」(交接会议合并要用),破例记录、相关日志都不给', () => {
  const p = proj(['cgi'], { owners: ['Skye'] });
  team(PD, p, { complexity: 'complex', lead: 'Skye', backup: 'Ken', reason: '破例' });
  for (const u of [PD, BD]) {
    const r = redactProject(u, p);
    assert.deepEqual([r.complexity, r.teamOverrides?.length, r.log.some((l) => l.k === 'team.set')], ['complex', 1, true], u.name);
  }
  for (const u of [KEN, SKYE, SALLY, VERA]) {
    const r = redactProject(u as never, p);
    assert.deepEqual([r.complexity, r.teamOverrides, r.log.some((l) => /^team\./.test(l.k || ''))], [undefined, undefined, false], u.name);
    assert.equal(r.backupPm, 'Ken');                     // 「负责 X · 后备 Y」所有人都看得到
  }
  const s = proj(['cgi'], { owners: ['Ken'] });
  team(PD, s, { complexity: 'simple', lead: 'Ken', backup: '' });
  assert.equal(redactProject(KEN, s).complexity, 'simple');
  assert.equal(redactTeam(proj()).complexity, undefined);
  /* REQ-064:简单项目 M1 + M2 合并成一次 */
  assert.equal(mergeActive(redactProject(KEN, s), DEFAULT_MEETING_RULES), true);
  assert.equal(mergeActive(redactProject(KEN, p), DEFAULT_MEETING_RULES), false);
});

test('REQ-067 / 071 · 总览「没有后备 PM」:标准 / 复杂项目没有后备的个数;还没定复杂度的老项目另算;卡片上「负责 X · 后备 Y」', () => {
  const ps = [
    proj(['cgi'], { owners: ['Ken'], complexity: 'complex' }),
    proj(['cgi'], { owners: ['Ken'], complexity: 'standard', backupPm: 'Skye' }),
    proj(['cgi'], { owners: ['Ken'], complexity: 'simple' }),
    proj(['cgi'], { owners: ['Ken'] }),                                        // 老项目:还没定复杂度
    proj(['cgi'], { owners: ['Ken'], complexity: 'standard', archived: true }),
    proj(['cgi'], { owners: [] , complexity: 'standard' }),                    // 还没指派负责 PM:不算
  ];
  const a = teamAlerts(ps);
  assert.deepEqual([a.noBackup.map((p) => p.id), a.noComplexity.map((p) => p.id)], [[ps[0].id], [ps[3].id]]);
  assert.equal(teamLine(ps[1], 'zh'), '负责 Ken · 后备 Skye');
  assert.equal(teamLine(ps[0], 'en'), 'Lead Ken');
  assert.equal(teamLine(proj(), 'zh'), '');
});

test('REQ-067 · 日志词条都有英文', () => {
  for (const k of ['team.set', 'team.override', 'team.rules', 'wf.handoverSubmitNoPm', 'wf.handoverAssign']) {
    assert.ok(LOG_MSG[k], k);
    assert.doesNotMatch(LOG_MSG[k][1], CJK, k);
  }
  assert.equal(logText({ k: 'team.set', p: { cplx: 'complex', lead: 'Ken', backup: 'Skye' }, text: '' }, 'en'), 'Complexity “Complex” · lead PM Ken · backup PM Skye');
});
