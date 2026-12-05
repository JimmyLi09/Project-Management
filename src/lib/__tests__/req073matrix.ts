/* REQ-073 · 权限矩阵(测试用,不是测试文件本身)
   所有角色 × 项目上的各种身份 × 项目状态 × 权限表的两种设置 × 每一个项目动作(ACTION_MODULE 里的全部,加上
   不在表里、只给 PD / BD 的那几个),逐个调 applyAction,记下结果:
     p = PermissionError(拒绝)   b = 售前记录已关闭 / 要先转正式项目(在权限之前就拦下,也是拒绝)
     v = ValidationError(过了权限、内容不对)   o = 成功   e = 其他错误(过了权限)
   「拒绝」= p、b;「允许」= o、v、e。
   这个文件只用升级前后都有的东西(applyAction、newProject、ACTION_MODULE、setServerPermSource / setPermSource),
   所以同一份可以放到上一版代码里跑,生成 fixtures/req073-matrix-before.json;req073.test.ts 拿现在的代码再跑一遍对照。 */
type AnyFn = (...a: never[]) => unknown;
export interface MatrixMods {
  applyAction: AnyFn;
  PermissionError: new (...a: never[]) => Error;
  ValidationError: new (...a: never[]) => Error;
  newProject: AnyFn;
  ACTION_MODULE: Record<string, string>;
  setServerPermSource: (fn: () => unknown) => void;
  setPermSource: (fn: () => unknown) => void;
  defaultPermTable: () => Record<string, Record<string, string>>;
}

export const ROLES = ['director', 'bd', 'sales', 'pm', 'member', 'finance', 'viewer'] as const;
/* 这个人和项目的关系 */
export const RELATIONS = ['none', 'owner', 'engineer', 'backup', 'assist', 'shadow', 'perm', 'assignee'] as const;
/* 项目状态:正常 / 进了开票收尾(PM 端只读)/ 开着的售前记录 / 已关闭的售前记录 / 已归档 */
export const STATES = ['active', 'invoice', 'approach', 'approachClosed', 'archived'] as const;
/* 权限表:出厂(上限)/ 可调的格子全部「只读」 */
export const VARIANTS = ['default', 'allRead'] as const;
/* 不在 ACTION_MODULE 里的(只给 PD / BD,不过表) */
export const EXTRA = ['setDiff', 'setPoints', 'addOwner', 'removeOwner', 'addTrainee', 'removeTrainee', 'setEngineer', 'transferProject', 'decideCompletion', 'setArchived', 'setTeam', 'setDecision', 'gateOverride', 'setGateRow'];

const U = 'Tester', OTHER = 'Owner PM';
/* 售前记录已关闭(只读)/ 售前记录要先转为正式项目 —— 这两句在 applyAction 开头、各动作的权限之前 */
const BLOCKED = /售前记录已关闭|售前记录请先转为正式项目/;
type P = Record<string, any>;   // eslint-disable-line @typescript-eslint/no-explicit-any

export function actionList(m: MatrixMods): string[] {
  return [...Object.keys(m.ACTION_MODULE).sort(), ...EXTRA.filter((x) => !(x in m.ACTION_MODULE))];
}

/* 一个铺好内容的项目:效果图 + LED 两份业务,排期、信息清单、收料、Job Record、服务内容、联系人、一轮修改、一条延期都有 */
function baseProject(m: MatrixMods): P {
  const p = m.newProject({ name: 'Matrix', client: 'C', services: ['cgi', 'led'], start: '2026-12-01', owners: [OTHER] } as never) as P;
  p.created = new Date('2026-11-20T10:00:00').getTime();
  const PD = { name: 'PD', role: 'director' };
  const run = (a: P) => { try { m.applyAction(PD as never, p as never, a as never, {} as never); } catch { /* 铺底失败就算了,两边一样 */ } };
  run({ type: 'addContact' });
  run({ type: 'editContact', idx: 0, field: 'person', value: 'Alice' });
  run({ type: 'addScopeItem', pkg: 0 });
  run({ type: 'addJobRow', svc: 'cgi' });
  const item = (p.checklist || [])[0]?.items?.[0];
  if (item) run({ type: 'addReceipt', item: item.id, rec: { date: '2026-12-01', status: 'received', fileName: 'a.dwg' } });
  run({ type: 'roundStart', pkg: 0, sample: 'v1', date: '2026-12-01', dueDate: '2026-12-03', dueTime: '' });
  run({ type: 'addRevision', pkg: 0, src: 'client', date: '2026-12-01', note: 'n' });
  return p;
}

function withRelation(base: P, rel: string): P {
  const p = JSON.parse(JSON.stringify(base)) as P;
  if (rel === 'owner') p.owners = [U];
  if (rel === 'engineer') p.engineer = U;
  if (rel === 'backup') p.backupPm = U;
  if (rel === 'assist' || rel === 'shadow') p.trainees = [{ name: U, mode: rel, at: 1, by: 'PD' }];
  if (rel === 'perm') p.perm = [U];
  if (rel === 'assignee') { const r = p.packages[0].schedule[0]; if (r) r.assignee = U; }
  return p;
}
function withState(p: P, st: string): P {
  if (st === 'invoice') p.invoiced = true;   // 没走流程的老项目打过「已开票」= 进了开票 / 收尾
  if (st === 'approach') p.approach = { status: 'open', at: 1, by: 'Sales' };
  if (st === 'approachClosed') p.approach = { status: 'lost', at: 1, by: 'Sales' };
  if (st === 'archived') { p.archived = true; p.archiveReason = 'manual'; }
  return p;
}

/* 每个动作一份「内容对得上」的参数(拿项目里现成的 id),这样「过了权限」多半就是真的做成了 */
function payload(type: string, p: P): P {
  const item = (p.checklist || [])[0]?.items?.[0]?.id || 'x';
  const item2 = (p.checklist || [])[0]?.items?.[1]?.id || item;
  const rc = (p.checklist || [])[0]?.items?.[0]?.receipts?.[0]?.id || 'x';
  const rev = (p.packages[0].revisions || []).find((r: P) => r.v === 2)?.id || 'x';
  const old = (p.packages[0].revisions || []).find((r: P) => r.v !== 2)?.id || 'x';
  const job = (p.jobRecord || [])[0]?.id || 'x';
  const stage = p.packages[0].calendar?.stages?.[0]?.id || 'x';
  const cal = p.packages[0].calendar || { stages: [], boundaries: [] };
  const map: Record<string, P> = {
    toggleDone: { pkg: 0, idx: 0 }, cycleStatus: { pkg: 0, idx: 0 }, setRowStatus: { pkg: 0, idx: 0, status: 'wip' },
    editSched: { pkg: 0, idx: 0, field: 'note', value: 'n' }, editSchedNum: { pkg: 0, idx: 0, field: 'weeks', value: 2 },
    addRow: { pkg: 0 }, removeRow: { pkg: 0, idx: 0 }, moveRow: { pkg: 0, idx: 1, dir: -1 }, reorderRow: { pkg: 0, from: 1, to: 0 },
    setPkgField: { pkg: 0, field: 'owner', value: 'x' }, setPkgBuffer: { pkg: 0, value: 1 }, reversePkg: { pkg: 0 }, reverseSchedule: {},
    setDelivery: { value: '2027-01-30' }, setBuffer: { value: 2 },
    saveCalendar: { pkg: 0, stages: cal.stages, boundaries: cal.boundaries, excludeHolidays: !!cal.excludeHolidays },
    calendarFlow: { pkg: 0, choice: 'keep' }, saveCalendarArchives: { pkg: 0, archives: [] }, addCustomNode: { pkg: 0, name: 'N', date: '2026-12-10', owner: '' },
    matHandle: { item, rec: { date: '2026-12-02' }, pkg: 0, stage, days: 0, how: 'keep' }, matReply: { change: 'x' }, voidDelay: { id: 'x', why: 'w' }, matQuote: { change: 'x' },
    setSchedStyle: { value: 'dates' }, addSpecialRow: { pkg: 0, kind: 'milestone', text: 'M', date: '2026-12-10' }, submitCompletion: { summary: 's', links: '' },
    setClStatus: { item, value: 'received' }, addReceipt: { item, rec: { date: '2026-12-02', status: 'received' } }, editReceipt: { item, id: rc, rec: { remark: 'r' } },
    removeReceipt: { item, id: rc }, editCl: { item, field: 'remark', value: 'r' }, setClMode: { item, mode: 'sync' }, setIncludeInterior: { value: true },
    renameGroup: { gi: 0, name: 'G' }, removeGroup: { gi: 0 }, setNoCategories: { value: true }, toggleHighlight: { item }, addItem: { gi: 0, items: [{ zh: '新', en: 'New' }] },
    removeItem: { item }, moveItem: { item: item2, dir: -1 }, reorderItem: { item: item2, to: item }, addGroup: { name: 'G2' }, resetChecklist: { scope: 'cgi' },
    setItemSvcs: { item, svcs: ['cgi'] }, restoreClItem: { item }, attachShot: { item, data: 'data:image/png;base64,iVBORw0KGgo=' }, removeShot: { item, shotIdx: 0 },
    renameProject: { name: 'Matrix 2' }, setQuotationNo: { value: 'Q-1' }, setClient: { value: 'C2' },
    setPkgTier: { pkg: 0, id: 't1' }, addScopeItem: { pkg: 0 }, editScopeItem: { pkg: 0, idx: 0, field: 'item', value: 'x' }, removeScopeItem: { pkg: 0, idx: 0 },
    setRecord: { pkg: 1, patch: { remark: 'r' } }, addServicePackage: { svc: 'tv', patch: {}, asNew: true }, removeServicePackage: { pkg: 1, reason: 'x' },   // REQ-079 起原因必填(升级前的代码不看这一位)
    addJobRow: { svc: 'cgi' }, editJobRow: { id: job, field: 'detail', value: 'd' }, removeJobRow: { id: job }, pasteJobRows: { text: 'CGI\tDetail\t1\tNote' },
    toggleInvoiced: {}, markInvoiced: { invoiceRef: 'INV-1', issuedDate: '2026-12-02' }, undoInvoice: { reason: 'r' }, editFinance: { field: 'financeNote', value: 'n' },
    setInvoiceStatus: { value: 'issued', reason: '' }, setPaymentStatus: { value: 'received' }, setPaymentRisk: { depositRequired: false, depositStatus: 'none', level: 'none' },
    addContact: {}, editContact: { idx: 0, field: 'phone', value: '1' }, removeContact: { idx: 0 },
    editUpdate: { field: 'done', value: 'd' }, dismissRisk: { key: 'k' }, restoreRisk: { key: 'k' },
    submitHandover: { salesBrief: 'b', assignedPmId: '' }, editHandover: { salesBrief: 'b', assignedPmId: '' }, acceptHandover: {},
    salesVerify: { scopeMatches: true, jobOrderUpdated: true, finalInvoiceAllowed: true }, raiseVariation: { affectsQuote: false, note: 'n' },
    addRevision: { pkg: 0, src: 'client', date: '2026-12-02', note: 'n' }, editRevision: { pkg: 0, id: old, note: 'n2' }, deleteRevision: { pkg: 0, id: old },
    setRevFee: { pkg: 0, id: rev, fee: 'quoted' }, reasonMeeting: { pkg: 0, note: 'n' },
    roundStart: { pkg: 0, sample: 'v2', date: '2026-12-02', dueDate: '2026-12-04', dueTime: '' }, roundEdit: { pkg: 0, id: rev, key: 'k' },
    roundComment: { pkg: 0, id: rev, src: 'dev', text: 't', date: '2026-12-02' }, roundPartEdit: { pkg: 0, id: rev, src: 'dev', text: 't' },
    roundNoComment: { pkg: 0, id: rev, src: 'dev', on: true }, roundAddSource: { pkg: 0, id: rev, name: 'S' }, roundLate: { pkg: 0, id: rev, src: 'dev', text: 't', date: '2026-12-05' },
    roundSend: { pkg: 0, id: rev }, roundClientOk: { pkg: 0, id: rev }, roundDeliver: { pkg: 0, id: rev, errors: 0 }, roundBack: { pkg: 0, id: rev },
    roundAttach: { pkg: 0, id: rev, src: 'dev' }, roundDetach: { pkg: 0, id: rev, src: 'dev', fileId: 'x' },
    meetTick: { key: `v:M1:${p.packages[0].id}`, item: 'x', on: true }, meetAddAgenda: { key: `v:M1:${p.packages[0].id}`, text: 't' }, meetRemoveAgenda: { key: `v:M1:${p.packages[0].id}`, item: 'x' },
    meetRecord: { key: `v:M1:${p.packages[0].id}`, date: '2026-12-02', note: 'n' }, meetEdit: { id: 'x', note: 'n' }, meetAdd: { lib: 'x' }, meetRemove: { id: 'x' },
    meetSetPkgs: { key: `v:M1:${p.packages[0].id}`, pkgs: [p.packages[0].id] }, mailTick: { mail: 'E4', pkg: 0, on: true },
    setDiff: { value: 'hard' }, setPoints: { value: 5 }, addOwner: { name: 'Someone' }, removeOwner: { name: OTHER }, addTrainee: { name: 'Someone', mode: 'shadow' },
    removeTrainee: { name: 'Someone' }, setEngineer: { name: 'Someone' }, transferProject: { from: OTHER, to: 'Someone', includeTasks: false },
    decideCompletion: { decision: 'approved', note: '' }, setArchived: { value: true }, setTeam: { complexity: 'simple', lead: OTHER }, setDecision: { field: 'dStatus', value: 'x' },
    gateOverride: { pkg: 0, gate: 'm12', reason: 'r' }, setGateRow: { pkg: 0, gate: 'm12', row: 'x' },
  };
  return { type, ...(map[type] || {}) };
}

function setTable(m: MatrixMods, variant: string) {
  const t = m.defaultPermTable();
  if (variant === 'allRead') for (const r of Object.keys(t)) for (const k of Object.keys(t[r])) t[r][k] = t[r][k] === 'none' ? 'none' : 'read';
  m.setServerPermSource(() => t);
  m.setPermSource(() => t);
}

export type Matrix = { actions: string[]; rows: Record<string, string> };
/* key = `${variant}|${state}|${role}|${relation}`,值 = 每个动作一个字母(顺序同 actions) */
export function permMatrix(m: MatrixMods): Matrix {
  const actions = actionList(m);
  const base = baseProject(m);
  const rows: Record<string, string> = {};
  try {
    for (const variant of VARIANTS) {
      setTable(m, variant);
      for (const st of STATES) for (const role of ROLES) for (const rel of RELATIONS) {
        const proj = withState(withRelation(base, rel), st);
        let s = '';
        for (const type of actions) {
          const p = JSON.parse(JSON.stringify(proj)) as P;
          try { m.applyAction({ name: U, role } as never, p as never, payload(type, p) as never, {} as never); s += 'o'; }
          catch (e) { s += e instanceof m.PermissionError ? 'p' : e instanceof m.ValidationError ? (BLOCKED.test((e as Error).message) ? 'b' : 'v') : 'e'; }
        }
        rows[`${variant}|${st}|${role}|${rel}`] = s;
      }
    }
  } finally { setTable(m, 'default'); }
  return { actions, rows };
}

/* 两张矩阵的差别:[行, 动作, 之前, 之后] —— 只看「允许 / 拒绝」变没变(p、b ↔ o、v、e) */
export function permDiffs(a: Matrix, b: Matrix): { row: string; action: string; before: string; after: string }[] {
  const out: { row: string; action: string; before: string; after: string }[] = [];
  const allow = (c: string) => (c === 'p' || c === 'b' ? 'deny' : 'allow');
  for (const row of new Set([...Object.keys(a.rows), ...Object.keys(b.rows)])) {
    for (const action of new Set([...a.actions, ...b.actions])) {
      const ca = a.rows[row]?.[a.actions.indexOf(action)] ?? '?', cb = b.rows[row]?.[b.actions.indexOf(action)] ?? '?';
      if ((ca === '?' ? '?' : allow(ca)) !== (cb === '?' ? '?' : allow(cb))) out.push({ row, action, before: ca, after: cb });
    }
  }
  return out;
}
