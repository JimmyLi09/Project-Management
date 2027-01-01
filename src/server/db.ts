import { remapContactRoles, toRoleKey } from '@/lib/contactRoles';
import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Project, Role, User } from '@/lib/types';
import { migrate } from '@/lib/project';
import { getBuiltinTemplate, SVC, svcName, type Template } from '@/lib/templates';
import { applyProjField, projSourceOf } from '@/lib/records';
import { logZh, type LogParams } from '@/lib/logmsg';
import { newLogEntries, type LogMark } from '@/lib/logDiff';
import { cleanSynonyms, DEFAULT_SYNONYMS, getSynonyms, migrationReport, setSynonyms, type ProjectMigration } from '@/lib/checklistMerge';
import { defaultPermTable, permDiff, sanitizePermTable, setServerPermSource, type PermTable } from '@/lib/permTable';
import { cleanJobFormats, formatOf, setServerJobFormatSource, type JobFormat, type JobFormatMap } from '@/lib/jobFormat';
import { handOverWork, renameInProject } from '@/lib/peopleRefs';
import { migrateProject048, type Mig048Entry } from '@/lib/mig048';
import { migrateProject049, type Mig049Entry } from '@/lib/mig049';
import { migrateProject050, report050, type Mig050Entry } from '@/lib/mig050';
import { hw053, migrateProject053, report053, type Mig053Entry } from '@/lib/mig053';
import { closeUserSessions, ensureUsageTables, pruneUsage } from './usageStore';
import { ensureKb061, importMapIfMissing } from './kbStore';
import { ensure062, ensure068, ensure084, ensure085, prefillPmLevels, rename068, seed062 } from './trainStore';
import { ensure069, markSince069, rename069 } from './teamTrain';
import { ensure070, markSince070, migratePromo070, rename070 } from './kpi070store';
import { ensure074, rename074 } from './nudges';
import { ensure076, rename076 } from './weekly076';
import { ensure080, rename080 } from './coach080';
import { ensure081, rename081 } from './skill081';
import { ensure106, rename106 } from './eng106';
import { ensure107, migrate107, rename107 } from './path107';
import { ensure108, rename108 } from './picks108';
import { ensure082, rename082 } from './card082';
import { ensure087, rename087 } from './extra087';
import { migrate090 } from './req090';
import { ensure091, migrate091, rename091 } from './mods091';
import { ensure092, rename092 } from './plan092';
import { ensure093, rename093 } from './place093';
import { ensure095, rename095 } from './fix095';
import { ensure100, rename100 } from './notice100';
import { migrate101, rename101 } from './scope101';
import { migrate102 } from './qty102';
import { migrate105 } from './req105';
import { ensure103 } from './grid103';
import { syncLock102 } from '@/lib/qty102';
import { ensure097, rename097 } from './kb097store';
import { ensure098, rename098 } from './kpi098store';
import { DEFAULT_MODULES } from '@/lib/train068cfg';
import { migrateMaker077, stampProjectMakers } from './maker077';
import { APPROVE_058, apply058, LEGACY_058, MIG_058, plan058, report058, SYN_KEY as SYN_KEY_058 } from '@/lib/mig058';
import { isApproach } from '@/lib/approach';
import { applyMig054, approachFails, MIG054_DEFAULT_IDS, planMig054, report054 } from '@/lib/mig054';
import { tplNamesFrom } from '@/lib/checklistScope';
import { blankRow, clip as clipJob, ensureJobRows, MAX_JOB_ROWS, serviceItemOf, svcForItem, svcFromName } from '@/lib/jobRecord';
import { baseDefOf, fieldsOf, type FieldDef, type FieldOverrides } from '@/lib/records';
import { isLegacyFlow } from '@/lib/legacyStages';
import { TPL } from '@/lib/templates';
import { localDay } from '@/lib/localDate';
import { SINCE_KEY_063 } from '@/lib/revisions';

/* On serverless platforms (Vercel) the project directory is read-only and
   ephemeral — keep the demo database in /tmp there. */
const DATA_DIR =
  process.env.AUDAX_DATA_DIR ||
  (process.env.VERCEL ? '/tmp/audax-data' : path.join(process.cwd(), 'data'));

let db: Database.Database | null = null;

/* Where uploads that live beside the database go (AV-015 judged images). */
export const dataDir = () => DATA_DIR;

export function getDb(): Database.Database {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new Database(path.join(DATA_DIR, 'audax.db'));
  try {
    return setupDb(db);
  } catch (e) {
    /* 上线迁移没走完(备份失败 / 某一步出错):不带着半迁移的数据接着服务 —— 那样正常的保存会把读时的
       兜底结果存进库,后面的一次性迁移就跳过或盖掉内容。关掉连接,下一个请求重新试;页面会报错,
       日志里有原因(多半是磁盘满 / data\backups 没有写权限)。 */
    console.error('[迁移] 数据库初始化 / 上线迁移没完成,网站暂不服务(数据没动,修好原因后 pm2 restart audax):', e);
    try { db.close(); } catch { /* 已经关了 */ }
    db = null;
    idsBackfilled = false;
    serialsBackfilled = false;
    throw e;
  }
}

function setupDb(db: Database.Database): Database.Database {
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS templates (
      svc TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL,
      updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      at INTEGER NOT NULL,
      by TEXT NOT NULL,
      text TEXT NOT NULL,
      k TEXT,
      p TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_project ON audit_log(project_id, at DESC);
    /* v2.2 §4.4 [P0-1]: idempotency ledger — one row per (project, action,
       workflow version). The UNIQUE constraint blocks duplicate submissions. */
    CREATE TABLE IF NOT EXISTS workflow_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id TEXT NOT NULL,
      action_type TEXT NOT NULL,
      workflow_version INTEGER NOT NULL,
      actor_id TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      UNIQUE(project_id, action_type, workflow_version)
    );
  `);
  migrateSchema(db);
  /* REQ-061:库里还没有首页流程地图时,把仓库里的 SOP Map v5 导入成第一版(找不到文件就跳过,首页提示 PD / BD 上传) */
  try { importMapIfMissing(db, process.cwd(), Date.now()); } catch (e) { console.warn('[REQ-061] 导入流程地图失败:', e); }
  seedIfEmpty(db);
  maybeSeedDemo(db);
  migrateTemplates058(db);      // REQ-058:模板覆盖换清单 / 同义项补新的 —— 有要改的,等 scripts\req058-dryrun 预演确认过才跑
  loadSynonyms(db);
  /* 顺序有讲究:migrate() 读项目时会兜底补日历(048)、补 Job Record 默认行(049)、合并清单(044)。
     谁先把兜底结果存进库,后面的一次性迁移就以为「已经有了」而跳过(没备份、没报告、旧字段也没转成行)。
     所以 048 / 049 最先跑(它们只认原始数据,和清单无关;048 的整库备份也就是升级前的原样),
     再 044 合并清单,050 要等清单合成一张之后,backfillIds 放最后。 */
  migrateSchedules048(db);
  migrateJobRecord049(db);
  migrateJobRecord053(db);      // REQ-053:要删行时,等 scripts\req053-dryrun 预演确认过才跑
  migrateSharedChecklist(db);   // REQ-044:要在 backfillIds 之前 —— 它读项目时也会顺手合并,那样就没有报告了
  migrateChecklist050(db);
  migrateApproach054(db);       // REQ-054:要改编号时,等 scripts\req054-dryrun 预演确认过才跑;放在补编号之前
  backfillIds(db);
  backfillSerials(db);
  migrateInvoiceArchive(db);
  migrateContactRoles(db);
  setup062(db);
  setup063(db);
  setup064(db);
  setup065(db);
  setup070(db);
  setup077(db);
  /* REQ-105:职位分两条线 —— 职位清单补上「线」、加 Junior Engineer / Senior Engineer、Engineer 的下一级设成 Senior Engineer;
     给工程师线加出厂的晋级条件。放在 setup062 之后(那时培训配置的 promo 才预置好)。不改任何人的职位级别。
     只跑一次,原值留在 meta,报告写到 data/migrations;不加表、不加字段 */
  try { migrate105(db, DATA_DIR, Date.now()); } catch (e) { console.warn('[REQ-105] 职位分两条线的升级没做成(下次启动再试):', e); }
  /* REQ-107:不改数据,只写一份报告(谁从这次起走工程师路径)。要在 REQ-105 的升级后面:那时才有工程师线 */
  try { migrate107(db, DATA_DIR, Date.now()); } catch (e) { console.warn('[REQ-107] 工程师路径的升级报告没写成(不影响使用):', e); }
  /* REQ-102:已经交接过、完成包还没批准、Job Record 有内容的项目,把现在的 Job Record 当作「交接时」锁一份(标「上线时补锁」)。
     放在所有项目迁移之后(那时 Job Record 的行才是最终的样子)。只加一个字段、只跑一次,报告写到 data/migrations */
  try { migrate102(db, DATA_DIR, Date.now()); } catch (e) { console.warn('[REQ-102] 交接数量补锁没做成(下次启动再试):', e); }
  scheduleBackups(db);
  scheduleUsagePrune(db);
  return db;
}

/* REQ-060: 登录与使用记录只留 12 个月 —— 启动时清一次,之后每天一次 */
let usagePruneScheduled = false;
function scheduleUsagePrune(d: Database.Database) {
  if (usagePruneScheduled) return;
  usagePruneScheduled = true;
  const run = () => {
    try {
      const r = pruneUsage(d, Date.now());
      if (r.sessions || r.days) console.log(`[REQ-060] 清理 12 个月以前的登录记录 ${r.sessions} 段、使用时长 ${r.days} 天`);
    } catch (e) { console.warn('[REQ-060] 清理登录记录失败:', e); }
  };
  run();
  const timer = setInterval(run, 24 * 60 * 60 * 1000);
  (timer as unknown as { unref?: () => void }).unref?.();
}

/* One-time pass so migrate()'s freshly-assigned item/row ids get persisted;
   otherwise every read would mint new random ids and break stable React keys
   (edit mode would drop on the 30s poll). Runs cheaply — only saves rows that
   actually gained ids. */
let idsBackfilled = false;
function backfillIds(d: Database.Database) {
  if (idsBackfilled) return;
  idsBackfilled = true;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
  for (const r of rows) {
    let obj: any;
    try { obj = JSON.parse(r.data); } catch { continue; }
    const badItem = (it: any) => !it.id || it.shot !== undefined || !Array.isArray(it.shots) || (Array.isArray(obj.checklist) && !Array.isArray(it.svcs));
    const need = (obj.packages || []).some((pk: any) =>
      (pk.schedule || []).some((x: any) => !x.id) ||
      (pk.checklist || []).some((g: any) => (g.items || []).some(badItem)))
      /* REQ-044: 项目上的共用清单也一样 —— 按 id 定位的动作要求 id 稳定 */
      || (obj.checklist || []).some((g: any) => (g.items || []).some(badItem));
    if (!need) continue;
    const m = migrate(obj);
    const { updatedAt: _drop, ...data } = m as any;
    upd.run(JSON.stringify(data), r.id);
  }
}

/* REQ-006: assign a sequential project NO. to any project missing one, in
   creation order, continuing from the current max. Runs once at startup. */
let serialsBackfilled = false;
function backfillSerials(d: Database.Database) {
  if (serialsBackfilled) return;
  serialsBackfilled = true;
  const rows = d.prepare('SELECT id, data FROM projects ORDER BY created_at ASC').all() as { id: string; data: string }[];
  const parsed: { id: string; o: any }[] = [];
  let max = 0;
  for (const r of rows) {
    let o: any;
    try { o = JSON.parse(r.data); } catch { continue; }
    parsed.push({ id: r.id, o });
    if (typeof o.serial === 'number' && o.serial > max) max = o.serial;
  }
  const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
  for (const { id, o } of parsed) {
    if (typeof o.serial === 'number' && o.serial > 0) continue;
    /* REQ-054:售前记录不占编号 —— 以前 AV 立项询价建的项目一重启就在这里拿到了号(049 就是这么来的) */
    if (isApproach(o)) continue;
    o.serial = ++max;
    const { updatedAt: _u, version: _v, ...data } = o;
    upd.run(JSON.stringify(data), id);
  }
}

/* REQ-045 上线时一次性整理(meta 里记一笔,只跑一次 —— 之后 PD / BD 手动取消归档的
   不会被再归回去):已开票(invoiceStatus=issued)且有 Invoice 号、还没归档的项目 →
   自动归档,原因 invoiced,每个项目写一条日志。只标了旧「已开票」没有号的不动,
   由项目列表顶部的「缺 Invoice 号」清单交给 PD / BD 补。不删任何数据。 */
const MIG_045 = 'mig.req045.invoiceArchive';
function migrateInvoiceArchive(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_045)) return;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const audit = d.prepare('INSERT INTO audit_log (project_id, at, by, text, k, p) VALUES (?, ?, ?, ?, ?, ?)');
  const now = Date.now();
  const done: string[] = [];
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      const inv = o.invoiceClose;
      const ref = String(inv?.invoiceRef || '').trim();
      if (o.archived || inv?.invoiceStatus !== 'issued' || !ref) continue;
      o.archived = true;
      o.archivedAt = now;
      o.archivedBy = '系统';
      o.archiveReason = 'invoiced';
      o.invoiced = true;
      const k = 'proj.invoiceArchiveMig', params = { ref };
      o.log = Array.isArray(o.log) ? o.log : [];
      o.log.unshift({ at: now, by: '系统', text: logZh(k, params), k, p: params });
      if (o.log.length > 200) o.log.length = 200;
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, r.id);
      audit.run(r.id, now, '系统', logZh(k, params), k, JSON.stringify(params));
      done.push(`${o.name || r.id} (${ref})`);
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_045, JSON.stringify({ at: now, archived: done.length }));
  })();
  if (done.length) console.log(`[REQ-045] 已开 Invoice 的项目自动归档 ${done.length} 个:${done.join('、')}`);
}

/* ===== REQ-062 上线:预置培训内容 + 按「职位」预填 PM 级别(各只做一次) =====
   预置:新人主线、7 条业务路径、评分表、及格线、6 个月课程、晋级条件 —— tr_config 里已有的部分不重复建。
   PM 级别:只给 PM 角色、只填空的,认不出来的留空;填了谁写到 data/migrations/062-pm-level-<时间>.md。
   出错不影响启动(培训页会用默认值)。 */
function setup062(d: Database.Database) {
  const now = Date.now();
  try {
    const added = seed062(d, now);
    if (added.length) console.log(`[REQ-062] 预置培训内容:${added.join(', ')}`);
  } catch (e) { console.warn('[REQ-062] 预置培训内容失败:', e); }
  let filled: ReturnType<typeof prefillPmLevels> = null;
  try { filled = prefillPmLevels(d, now); } catch (e) { console.warn('[REQ-062] 预填 PM 级别失败:', e); }
  if (!filled || !filled.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
    const file = path.join(dir, `062-pm-level-${stamp}.md`);
    const lines = ['# REQ-062 按「职位」预填 PM 级别 · 上线报告', '', `时间:${t.toLocaleString('zh-CN')}`, '',
      `PM 角色共 ${filled.length} 人:预填 ${filled.filter((x) => x.level).length} 人,认不出来留空 ${filled.filter((x) => !x.level).length} 人。只写了新加的 pm_level 列,「职位」原样不动。`,
      '请 PD / BD 在「新人培训 → 能力矩阵」里逐个核对、补上留空的。', '', '| 姓名 | 职位 | 预填的 PM 级别 |', '|---|---|---|',
      ...filled.map((x) => `| ${x.name} | ${x.position || '(空)'} | ${x.level ? ({ coord: 'Project Coordinator', pm: 'Project Manager', senior: 'Senior Project Manager', director: 'Project Director' } as Record<string, string>)[x.level] : '(留空)'} |`)];
    fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    console.log(`[REQ-062] 按职位预填 PM 级别:${filled.filter((x) => x.level).length} / ${filled.length} 人,报告 ${file}`);
  } catch (e) { console.warn('[REQ-062] 预填报告没写成(数据已写,不影响使用):', e); }
}

/* ===== REQ-063 修改记录:记下上线日 =====
   「平均修改轮数」只把上线日(含)之后交接的项目 0 轮按 0 算;上线前交接的老项目要记过至少一轮才算进来。
   第一次启动新版本时把当天写进 app_settings(只写一次,已有就不动);PD / BD 可在「规则设置 · KPI 规则」里改。
   只加一行设置,不碰任何旧数据。 */
function setup063(d: Database.Database) {
  try {
    const row = d.prepare('SELECT value FROM app_settings WHERE key = ?').get(SINCE_KEY_063) as { value: string } | undefined;
    if (row?.value) return;
    const day = localDay();
    d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(SINCE_KEY_063, day);
    console.log(`[REQ-063] 记下修改记录的上线日:${day}`);
  } catch (e) { console.warn('[REQ-063] 记上线日失败(KPI 看板按「全是老项目」算平均修改轮数):', e); }
}

/* ===== REQ-064 交接会议:记下上线时间 =====
   这之后建的项目 / 加的业务,会议没记录对应的阶段不能开始;之前的老项目只显示卡片和提醒,不拦。
   只写一次(已有就不动);只加一行设置,不碰任何旧数据。 */
/* ===== REQ-065 修改记录的附件表 =====
   各方意见的原件 / 标注图:一行一个文件(base64,和知识库附件一样的存法),挂在 项目 / 服务包 / 哪一轮 / 哪个来源 上。
   只加一张表,不动任何旧表、旧数据。读写在 server/revFiles.ts。 */
function setup065(d: Database.Database) {
  try {
    d.exec(`CREATE TABLE IF NOT EXISTS rev_files (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      pkg_id TEXT NOT NULL DEFAULT '',
      rev_id TEXT NOT NULL,
      src TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      mime TEXT NOT NULL DEFAULT '',
      size INTEGER NOT NULL DEFAULT 0,
      data TEXT NOT NULL,
      by TEXT NOT NULL DEFAULT '',
      at INTEGER NOT NULL
    )`);
    d.exec('CREATE INDEX IF NOT EXISTS rev_files_project ON rev_files (project_id)');
  } catch (e) { console.warn('[REQ-065] 建附件表失败(修改记录暂时不能传附件):', e); }
}

function setup064(d: Database.Database) {
  try {
    const row = d.prepare('SELECT value FROM app_settings WHERE key = ?').get('req064Since') as { value: string } | undefined;
    if (row?.value) return;
    d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('req064Since', String(Date.now()));
    console.log(`[REQ-064] 记下交接会议的上线时间:${localDay()}(这之后新建的项目才卡阶段)`);
  } catch (e) { console.warn('[REQ-064] 记上线时间失败(会议只显示、不卡阶段):', e); }
}

/* ===== REQ-070 上线:记下上线时间(只记一次);把晋级条件里的能力矩阵换成新标准(只做一次,先整库备份) =====
   上线时间:E1 / E4 / E5 的「已发」勾选、项目结束评分卡的待办都只算这之后的。
   晋级条件:JM 1130 定,只保留「新人培训 → 晋级条件」一处,能力矩阵那几条换成 REQ-070 的数字。备份不成就不改(下次启动再试),不影响启动。 */
function setup070(d: Database.Database) {
  try { markSince070(d, Date.now()); } catch (e) { console.warn('[REQ-070] 记上线时间失败:', e); }
  try { migratePromo070(d, DATA_DIR, Date.now()); } catch (e) { console.warn(e instanceof Error ? e.message : e); }
}

/* ===== REQ-077 上线:给已有项目每个业务按出厂默认表补上制作方(只做一次,先整库备份、写报告;见 server/maker077.ts)。
   备份不成就不补(下次启动再试),不影响启动;没补上的业务读的时候按出厂值看,存项目时也会按默认表补上。 */
function setup077(d: Database.Database) {
  try { migrateMaker077(d, DATA_DIR, Date.now()); } catch (e) { console.warn(e instanceof Error ? e.message : e); }
}

/* ===== REQ-052 联系人角色改存键 =====
   上线时一次性:「客户 Client」→ developer(界面显示「发展商 / Developer」),
   「总包 Main-con」「总包 Main Con」→ 同一个 maincon,其它固定角色也换成键。手填的不动。
   meta 记一笔只跑一次;改了哪些写到 data/migrations/052-contact-roles-<时间>.md。
   回退:scripts/req052-rollback.bat(键 → 旧标签)。 */
const MIG_052 = 'mig.req052.contactRoles';
function migrateContactRoles(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_052)) return;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const now = Date.now();
  const done: { name: string; changes: { from: string; to: string }[] }[] = [];
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      const changes = remapContactRoles(o.contacts, toRoleKey);
      if (!changes.length) continue;
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, r.id);
      done.push({ name: o.name || r.id, changes });
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_052, JSON.stringify({ at: now, projects: done.length, contacts: done.reduce((a, x) => a + x.changes.length, 0) }));
  })();
  if (!done.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
    const file = path.join(dir, `052-contact-roles-${stamp}.md`);
    const lines = ['# REQ-052 联系人角色改存键 · 上线迁移报告', '', `时间:${t.toLocaleString('zh-CN')}`, '',
      `共 ${done.length} 个项目、${done.reduce((a, x) => a + x.changes.length, 0)} 条联系人。「客户 Client」→ developer(显示「发展商」);两种「总包」写法 → maincon。手填的角色没动。`, '',
      '回退:先 pm2 stop audax,再跑 scripts\\req052-rollback.bat。', '',
      ...done.map((x) => `- ${x.name}:${x.changes.map((c) => `${c.from} → ${c.to}`).join('、')}`)];
    fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    console.log(`[REQ-052] 联系人角色改存键:${done.length} 个项目,报告 ${file}`);
  } catch (e) {
    console.warn('[REQ-052] 迁移报告没写成(数据已迁移,不影响使用):', e);
  }
}

/* ===== REQ-048 每个业务一份日历(阶段 = 阶段行)· 上线迁移 =====
   规则见 lib/mig048.ts。先把整个库备份一份(VACUUM INTO,同步、在线安全),再在一个事务里改,
   最后出报告。模板管理里 CGI / 动画的排期如果还是某一版老出厂模板的原样,换成新的默认阶段
   (改过的不动,报告里提一句);原来那份存在 meta 的 mig.req048.tplPrev,回退脚本用。 */
const MIG_048 = 'mig.req048.schedule';
function migrateSchedules048(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_048)) return;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const tpls = d.prepare("SELECT svc, data FROM templates WHERE svc IN ('cgi', 'ani')").all() as { svc: string; data: string }[];
  const now = Date.now();
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  let backup = '';
  if (rows.length || tpls.length) {
    try {
      const dir = path.join(DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      backup = path.join(dir, `pre-req048-${stamp}.db`);
      d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    } catch (e) {
      /* 备份不成就不迁移,也不带着没迁移的数据开站(见 getDb) */
      throw new Error(`[REQ-048] 迁移前备份失败,这次不迁移:${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const done: Mig048Entry[] = [];
  const tplNotes: string[] = [];
  const tplPrev: Record<string, string> = {};
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      if (!Array.isArray(o.packages)) continue;   // 更老的结构:读的时候 migrate() 会补
      const got = migrateProject048(o, now, () => crypto.randomBytes(6).toString('hex'));
      if (!got.length) continue;
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, r.id);
      done.push(...got);
    }
    for (const x of tpls) {
      let tpl: Template;
      try { tpl = JSON.parse(x.data) as Template; } catch { continue; }
      const names = (tpl.schedule || []).map((row) => String(row[2] || ''));
      if (isLegacyFlow(x.svc, names)) {
        tplPrev[x.svc] = x.data;
        d.prepare('UPDATE templates SET data = ?, updated_at = ?, updated_by = ? WHERE svc = ?')
          .run(JSON.stringify({ ...tpl, schedule: TPL[x.svc].schedule }), now, 'REQ-048', x.svc);
        tplNotes.push(`- 模板管理「${SVC[x.svc]?.label || x.svc}」的排期是老出厂模板原样,换成新的默认阶段(信息清单没动)。`);
      } else {
        tplNotes.push(`- 模板管理「${SVC[x.svc]?.label || x.svc}」的排期改过,**没动**;要用新默认阶段,在模板管理点「恢复默认」。`);
      }
    }
    if (Object.keys(tplPrev).length) d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('mig.req048.tplPrev', JSON.stringify(tplPrev));
    const n = (k: Mig048Entry['kind']) => done.filter((x) => x.kind === k).length;
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_048, JSON.stringify({
      at: now, backup, packages: done.length, fromRows: n('fromRows'), rowsFromCal: n('rowsFromCal'), conflict: n('conflict'),
      adjusted: done.reduce((a, x) => a + x.adjusted, 0), templates: Object.keys(tplPrev),
    }));
  })();
  if (!done.length && !tplNotes.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `048-schedule-${stamp}.md`);
    const kindZh = { fromRows: '用阶段行生成日历', rowsFromCal: '用日历重写阶段行', conflict: '两边都有内容 · 以阶段行为准,原日历进存档' };
    const n = (k: Mig048Entry['kind']) => done.filter((x) => x.kind === k).length;
    const lines = ['# REQ-048 排期按业务分开、去掉经典模式 · 上线迁移报告', '', `时间:${t.toLocaleString('zh-CN')}`,
      `迁移前备份:${backup || '(库是空的,没备份)'}`, '',
      `共 ${done.length} 份业务:用阶段行生成日历 ${n('fromRows')} 份、用日历重写阶段行 ${n('rowsFromCal')} 份、两边都有内容 ${n('conflict')} 份。`,
      '阶段行上的负责人、状态、备注一个都没动;「用阶段行生成日历」的业务,日历上的日期就是行上的日期(按日历天算)。',
      '「日期调整」= 原来几行有重叠或空档,日历只能首尾相接,这几行在日历上的日期和原来差了几天 —— 下次在日历上保存时以日历为准,保存前行上的日期不变。',
      '「无日期」= 原来 0 周、又没填日期的阶段(多是「信息收集」),日历上各给了 1 天,排在第一个有日期的阶段之前。', '',
      ...(tplNotes.length ? ['## 模板管理', '', ...tplNotes, ''] : []),
      '## 每份业务', '', '| 项目 | 业务 | 做了什么 | 阶段数 | 有日期 | 日期调整 | 无日期 |', '|---|---|---|---|---|---|---|',
      ...done.map((x) => `| ${x.project.replace(/\|/g, '/')} | ${x.pkg} | ${kindZh[x.kind]} | ${x.stages} | ${x.dated ? '是' : '否'} | ${x.adjusted || ''} | ${x.undated || ''} |`),
      '', '回退:先 pm2 stop audax,再跑 scripts\\req048-rollback.bat(不带参数只报告;--apply 才写库)。'];
    fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    console.log(`[REQ-048] 排期迁移:${done.length} 份业务,报告 ${file}`);
  } catch (e) {
    console.warn('[REQ-048] 迁移报告没写成(数据已迁移,不影响使用):', e);
  }
}

/* ===== REQ-050 信息清单不重复 · 上线迁移 =====
   「名字(#2)」这类重复项和原项合成一行:规格项同一行每份一格,项目级只留一条(其余进这一项的修改记录)。
   规则在 lib/mig050.ts(和预演脚本 scripts/req050-dryrun 同一份)。先整库备份(VACUUM INTO),
   一个事务里改,出报告 data/migrations/050-checklist-<时间>.md。每个项目只跑一次(mig050)。 */
const MIG_050 = 'mig.req050.checklist';
function migrateChecklist050(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_050)) return;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const now = Date.now();
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  /* 模板管理里 PD 存过的模板:写明了范围的照它;模板里有、规格项表里没有的算项目级 */
  const saved: Record<string, Template> = {};
  try {
    for (const r of d.prepare('SELECT svc, data FROM templates').all() as { svc: string; data: string }[]) {
      try { saved[r.svc] = JSON.parse(r.data) as Template; } catch { /* 坏行忽略 */ }
    }
  } catch { /* 老库还没有这张表 */ }
  const tplNames = tplNamesFrom(saved);
  let backup = '';
  if (rows.length) {
    try {
      const dir = path.join(DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      backup = path.join(dir, `pre-req050-${stamp}.db`);
      d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    } catch (e) {
      /* 备份不成就不迁移,也不带着没迁移的数据开站(见 getDb) */
      throw new Error(`[REQ-050] 迁移前备份失败,这次不迁移:${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const done: Mig050Entry[] = [];
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      if (!Array.isArray(o.packages) || !Array.isArray(o.checklist)) continue;   // 更老的结构:读的时候 migrate() 会先合成一张
      const got = migrateProject050(o, { tplNames, at: now });
      if (!got) continue;
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, r.id);
      done.push(got);
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_050, JSON.stringify({
      at: now, backup, projects: done.length,
      changed: done.filter((m) => m.families.length || m.blank.length).length,
      merged: done.reduce((a, m) => a + m.families.length, 0),
      problems: done.reduce((a, m) => a + m.problems.length, 0),
    }));
  })();
  if (!done.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `050-checklist-${stamp}.md`);
    const md = report050(done, { title: 'REQ-050 信息清单不重复 · 上线迁移报告', when: t.toLocaleString('zh-CN'), db: `迁移前备份:${backup || '(库是空的,没备份)'}` });
    fs.writeFileSync(file, md + '\n回退:先 pm2 stop audax,再跑 scripts\\req050-rollback.bat(不带参数只报告;--apply 才写库,会先备份)。\n', 'utf8');
  } catch (e) { console.warn('[REQ-050] 迁移报告写不出来:', e); }
}

/* ===== REQ-049 Job Record 4 栏表 · 上线迁移 =====
   旧登记表字段(pk.record)里有值的,一个字段转成一行(规则见 lib/mig049.ts);原数据一个不动。
   先整库备份(VACUUM INTO),一个事务里改,出报告 data/migrations/049-jobrecord-<时间>.md。 */
const MIG_049 = 'mig.req049.jobRecord';
function migrateJobRecord049(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_049)) return;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const now = Date.now();
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  /* 字段定义 = 出厂 + PD / BD 在「增减字段」里改过的(record_fields 表) */
  const ov: FieldOverrides = {};
  try {
    for (const r of d.prepare('SELECT svc, fields FROM record_fields').all() as { svc: string; fields: string }[]) {
      try { ov[r.svc] = JSON.parse(r.fields) as FieldDef[]; } catch { /* 坏行忽略 */ }
    }
  } catch { /* 老库还没有这张表 */ }
  const defsFor = (svc: string) => fieldsOf(baseDefOf(svc), ov);
  let backup = '';
  if (rows.length) {
    try {
      const dir = path.join(DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      backup = path.join(dir, `pre-req049-${stamp}.db`);
      d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    } catch (e) {
      /* 备份不成就不迁移,也不带着没迁移的数据开站(见 getDb) */
      throw new Error(`[REQ-049] 迁移前备份失败,这次不迁移:${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const done: Mig049Entry[] = [];
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      if (!Array.isArray(o.packages)) continue;   // 更老的结构:读的时候 migrate() 会补
      const got = migrateProject049(o, defsFor, now);
      if (!got) continue;
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, r.id);
      done.push(got);
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_049, JSON.stringify({
      at: now, backup, projects: done.length, rows: done.reduce((a, x) => a + x.rows, 0),
    }));
  })();
  if (!done.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `049-jobrecord-${stamp}.md`);
    const total = done.reduce((a, x) => a + x.rows, 0);
    const lines = ['# REQ-049 Job Record 改为 4 栏 · 上线迁移报告', '', `时间:${t.toLocaleString('zh-CN')}`,
      `迁移前备份:${backup || '(库是空的,没备份)'}`, '',
      `共 ${done.length} 个项目,旧登记表字段 / 服务内容转成 ${total} 行。原来的字段一个没动,Job Record 下方「旧字段(只读)」照旧能看。`,
      '规则:Service Item = 业务英文名;Detail = 字段名;数量类的值进 Quantity,其余进 Special Notes。没有值的业务给 1 行预填业务名。',
      '没转的:状态、更新时间、公式字段(由别的字段算出来)、项目名 / 客户联系人 / 交付日(存在项目上)。', '',
      '| 项目 | 转成几行 | 各业务 |', '|---|---|---|',
      ...done.map((x) => `| ${x.project.replace(/\|/g, '/')} | ${x.rows} | ${Object.entries(x.bySvc).map(([k, n]) => `${SVC[k]?.label || k} ${n}`).join('、') || '—'} |`),
      '', '回退:先 pm2 stop audax,再跑 scripts\\req049-rollback.bat(不带参数只报告;--apply 才写库,会先把 4 栏表导出成 CSV)。'];
    fs.writeFileSync(file, lines.join('\n') + '\n', 'utf8');
    console.log(`[REQ-049] Job Record 迁移:${done.length} 个项目、${total} 行,报告 ${file}`);
  } catch (e) {
    console.warn('[REQ-049] 迁移报告没写成(数据已迁移,不影响使用):', e);
  }
}

/* ===== REQ-053 硬件回到登记表 · 上线迁移 =====
   删掉硬件业务里 049 拆出来、没人改过的 4 栏行和只预填了业务名的空行;改过 / 新加的留下当「额外项目」。
   规则在 lib/mig053.ts(和 scripts/req053-dryrun 同一份)。
   **要删行时必须先预演、确认**:scripts\req053-dryrun.bat 出报告,JM 看过后 scripts\req053-dryrun.bat --approve
   在库里记一笔(mig.req053.approved),这里才真跑 —— 050 那次是正式迁移先跑、预演后跑,预演显示 0。
   没有要删的(新装的库、049 之前的老库)直接跑完记标记。先整库备份,删掉的行存进 jobRecordLegacy053,出报告。 */
const MIG_053 = 'mig.req053.jobRecord';
export const APPROVE_053 = 'mig.req053.approved';
export const LED_DIMH_OLD = { zh: 'Width 宽 (mm)', en: 'Width (mm)' };
function migrateJobRecord053(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_053)) return;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const ov: FieldOverrides = {};
  try {
    for (const r of d.prepare('SELECT svc, fields FROM record_fields').all() as { svc: string; fields: string }[]) {
      try { ov[r.svc] = JSON.parse(r.fields) as FieldDef[]; } catch { /* 坏行忽略 */ }
    }
  } catch { /* 老库还没有这张表 */ }
  let fm: JobFormatMap = {};
  const fr = d.prepare('SELECT value FROM meta WHERE key = ?').get('job.formats') as { value: string } | undefined;
  if (fr) { try { fm = cleanJobFormats(JSON.parse(fr.value), (k) => !!SVC[k]); } catch { /* 当默认 */ } }
  const opts = (at: number) => ({ defsFor: (svc: string) => fieldsOf(baseDefOf(svc), ov), isHw: hw053((svc: string) => formatOf(svc, fm) === 'hw'), at });
  /* 先在副本上数一遍:要删几行 */
  let toRemove = 0;
  for (const r of rows) {
    let o: any;
    try { o = JSON.parse(r.data); } catch { continue; }
    if (!Array.isArray(o.packages)) continue;
    const m = migrateProject053(o, opts(0));
    if (m) toRemove += m.split.length + m.blank.length;
  }
  const approved = d.prepare('SELECT value FROM meta WHERE key = ?').get(APPROVE_053) as { value: string } | undefined;
  if (toRemove && !approved) {
    console.log(`[REQ-053] 有 ${toRemove} 行硬件的 4 栏行要删 —— 等预演确认:先跑 scripts\\req053-dryrun.bat,JM 看过报告后 scripts\\req053-dryrun.bat --approve,再 pm2 restart audax。在那之前这些行显示在登记表卡下的「额外项目」里。`);
    return;
  }
  const now = Date.now();
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  let backup = '';
  if (rows.length) {
    try {
      const dir = path.join(DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      backup = path.join(dir, `pre-req053-${stamp}.db`);
      d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    } catch (e) {
      /* 备份不成就不迁移,也不带着没迁移的数据开站(见 getDb) */
      throw new Error(`[REQ-053] 迁移前备份失败,这次不迁移:${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const done: Mig053Entry[] = [];
  let ledLabel = '';
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      if (!Array.isArray(o.packages)) continue;
      const got = migrateProject053(o, opts(now));
      if (!got) continue;
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, r.id);
      done.push(got);
    }
    /* LED 的「Width 宽 (mm)」改名「Height 高 (mm)」:PD 在增减字段里存过 LED 那一套的,覆盖表里也改(只改还是旧名的那一格) */
    const led = ov.led;
    const f = led && led.find((x) => x.key === 'dimH' && (x.zh === LED_DIMH_OLD.zh || x.en === LED_DIMH_OLD.en));
    if (led && f) {
      d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run('mig.req053.ledFieldsPrev', JSON.stringify(led));
      const next = led.map((x) => (x === f ? { ...x, zh: x.zh === LED_DIMH_OLD.zh ? 'Height 高 (mm)' : x.zh, en: x.en === LED_DIMH_OLD.en ? 'Height (mm)' : x.en } : x));
      d.prepare('UPDATE record_fields SET fields = ?, updated_at = ?, updated_by = ? WHERE svc = ?').run(JSON.stringify(next), now, 'REQ-053', 'led');
      ledLabel = 'LED 登记表(增减字段里存过的那一套)的「Width 宽 (mm)」改名为「Height 高 (mm)」,原来那份在 meta 的 mig.req053.ledFieldsPrev';
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_053, JSON.stringify({
      at: now, backup, projects: done.length,
      split: done.reduce((a, m) => a + m.split.length, 0), blank: done.reduce((a, m) => a + m.blank.length, 0),
      kept: done.reduce((a, m) => a + m.kept.length, 0), problems: done.reduce((a, m) => a + m.problems.length, 0),
      approved: approved ? JSON.parse(approved.value) : null, ledLabel: !!ledLabel,
    }));
  })();
  if (!done.length && !ledLabel) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `053-jobrecord-${stamp}.md`);
    const md = report053(done, { title: 'REQ-053 Job Record 硬件回到登记表 · 上线迁移报告', when: t.toLocaleString('zh-CN'), db: `迁移前备份:${backup || '(库是空的,没备份)'}`, ledLabel });
    fs.writeFileSync(file, md + '\n回退:先 pm2 stop audax,再跑 scripts\\req053-rollback.bat(不带参数只报告;--apply 才写库,会先备份)。\n', 'utf8');
    console.log(`[REQ-053] 硬件回到登记表:${done.length} 个项目,报告 ${file}`);
  } catch (e) { console.warn('[REQ-053] 迁移报告写不出来:', e); }
}

/* ===== REQ-054 售前接洽 · 上线迁移 =====
   AV 立项询价建的项目去掉编号、变回售前记录。规则在 lib/mig054.ts(和 scripts/req054-dryrun 同一份)。
   **要改编号时必须先预演、确认**:scripts\req054-dryrun.bat 出报告,JM 看过后
   scripts\req054-dryrun.bat --approve [--include 046] 在库里记一笔(mig.req054.approved,带确认过的项目 id),
   这里才真跑,而且只改确认过、此刻仍然符合条件的那几个。没有要改的(新装的库)直接记标记。
   先整库备份,原编号存进 approach.legacySerial,出报告。 */
const MIG_054 = 'mig.req054.approach';
export const APPROVE_054 = 'mig.req054.approved';
function migrateApproach054(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_054)) return;
  const rows = d.prepare('SELECT id, data FROM projects ORDER BY created_at ASC').all() as { id: string; data: string }[];
  const list: Project[] = [];
  for (const r of rows) { try { const o = JSON.parse(r.data); if (o && Array.isArray(o.packages)) list.push(o); } catch { /* 坏行跳过 */ } }
  const ar = d.prepare('SELECT value FROM meta WHERE key = ?').get(APPROVE_054) as { value: string } | undefined;
  let approved: { at: number; by?: string; ids: string[]; report?: string } | null = null;
  if (ar) { try { approved = JSON.parse(ar.value); } catch { approved = null; } }
  const plan = planMig054(list, approved ? approved.ids.filter((x) => !MIG054_DEFAULT_IDS.includes(x)) : []);
  const want = plan.filter((r) => r.action === 'change' && (!approved || approved.ids.includes(r.id)));
  if (want.length && !approved) {
    console.log(`[REQ-054] 有 ${want.length} 个项目要去掉编号、改为售前记录(${want.map((r) => String(r.serial).padStart(3, '0')).join('、')})—— 等预演确认:先跑 scripts\\req054-dryrun.bat,JM 看过报告后 scripts\\req054-dryrun.bat --approve,再 pm2 restart audax。在那之前编号不动。`);
    return;
  }
  const now = Date.now();
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  let backup = '';
  if (want.length) {
    try {
      const dir = path.join(DATA_DIR, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      backup = path.join(dir, `pre-req054-${stamp}.db`);
      d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    } catch (e) {
      throw new Error(`[REQ-054] 迁移前备份失败,这次不迁移:${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const changed: { id: string; name: string; serial: number }[] = [];
  d.transaction(() => {
    for (const r of want) {
      const o = list.find((x) => x.id === r.id)!;
      if (approachFails(o).length) continue;   // 预演之后又有了负责人 / 交接之类:不改
      const was = applyMig054(o, now);
      const { updatedAt: _u, version: _v, ...data } = o;
      upd.run(JSON.stringify(data), now, o.id);
      changed.push({ id: o.id, name: o.name, serial: was });
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_054, JSON.stringify({ at: now, backup, changed, approved }));
  })();
  if (!changed.length && !want.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `054-approach-${stamp}.md`);
    const after = planMig054(list, approved ? approved.ids : []).map((r) => (changed.some((c) => c.id === r.id) ? { ...r, action: 'change' as const, why: '已去掉编号,改为售前记录' } : r));
    let max = 0;
    for (const o of list) if (typeof o.serial === 'number' && o.serial > max) max = o.serial;
    const md = report054(after, { title: 'REQ-054 售前接洽 · 上线迁移报告', when: t.toLocaleString('zh-CN'), db: `迁移前备份:${backup || '(没有要改的,没备份)'}`, next: max + 1 });
    fs.writeFileSync(file, md + '\n回退:先 pm2 stop audax,再跑 scripts\\req054-rollback.bat(不带参数只报告;--apply 才写库,会先备份)。\n', 'utf8');
    console.log(`[REQ-054] 售前接洽:${changed.length} 个项目去掉编号(${changed.map((c) => String(c.serial).padStart(3, '0')).join('、') || '无'}),报告 ${file}`);
  } catch (e) { console.warn('[REQ-054] 迁移报告写不出来:', e); }
}

/* ===== REQ-058 模板覆盖:只把清单部分换成新的(排期保留),PD 存过的同义项补上新的 =====
   没有要改的(新装的库、没人覆盖过):直接记标记。有要改的:要先跑 scripts\req058-dryrun.bat、JM 看过报告后 --approve,
   这里才真改 —— 先整库备份,原覆盖值和原同义项存进 meta templatesLegacy058,出报告。已有项目的清单一个字都不动。 */
function migrateTemplates058(d: Database.Database) {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_058)) return;
  const overrides: { svc: string; data: Template }[] = [];
  for (const r of d.prepare('SELECT svc, data FROM templates').all() as { svc: string; data: string }[]) {
    try { overrides.push({ svc: r.svc, data: JSON.parse(r.data) as Template }); } catch { /* 坏行不动 */ }
  }
  const synRow = d.prepare('SELECT value FROM meta WHERE key = ?').get(SYN_KEY_058) as { value: string } | undefined;
  let saved: string[][] | null = null;
  if (synRow) { try { saved = JSON.parse(synRow.value); } catch { saved = null; } }
  const plan = plan058(overrides, saved);
  const now = Date.now();
  const setMeta = d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  if (!plan.templates.length && !plan.synonyms) {
    setMeta.run(MIG_058, JSON.stringify({ at: now, none: true }));
    return;
  }
  const approved = d.prepare('SELECT value FROM meta WHERE key = ?').get(APPROVE_058) as { value: string } | undefined;
  if (!approved) {
    console.log(`[REQ-058] 有 ${plan.templates.length} 个业务模板要换清单${plan.synonyms ? '、同义项要补新的' : ''} —— 等预演确认:先跑 scripts\\req058-dryrun.bat,JM 看过报告后 scripts\\req058-dryrun.bat --approve,再 pm2 restart audax。在那之前这几个业务新建项目时还是旧清单。`);
    return;
  }
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  let backup = '';
  try {
    const dir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    backup = path.join(dir, `pre-req058-${stamp}.db`);
    d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
  } catch (e) {
    throw new Error(`[REQ-058] 迁移前备份失败,这次不迁移:${e instanceof Error ? e.message : String(e)}`);
  }
  const byId = new Map(overrides.map((o) => [o.svc, o.data]));
  d.transaction(() => {
    setMeta.run(LEGACY_058, JSON.stringify({
      at: now, backup,
      templates: Object.fromEntries(plan.templates.map((e) => [e.svc, byId.get(e.svc)])),
      synonyms: plan.synonyms ? saved : undefined,
    }));
    const upd = d.prepare('UPDATE templates SET data = ?, updated_at = ?, updated_by = ? WHERE svc = ?');
    for (const e of plan.templates) upd.run(JSON.stringify(apply058(byId.get(e.svc)!, e)), now, 'REQ-058', e.svc);
    if (plan.synonyms) setMeta.run(SYN_KEY_058, JSON.stringify(plan.synonyms.after));
    setMeta.run(MIG_058, JSON.stringify({ at: now, backup, templates: plan.templates.map((e) => e.svc), synonyms: !!plan.synonyms, approved: JSON.parse(approved.value) }));
  })();
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const md = report058(plan, { title: 'REQ-058 信息清单模板 · 上线迁移报告', when: t.toLocaleString('zh-CN'), db: `迁移前备份:${backup}`, names: (k) => svcName(k, 'zh') });
    fs.writeFileSync(path.join(dir, `058-templates-${stamp}.md`), md + '\n回退:先 pm2 stop audax,再跑 scripts\\req058-rollback.bat(不带参数只报告;--apply 才写库,会先备份)。\n', 'utf8');
  } catch (e) { console.warn('[REQ-058] 迁移报告写不出来:', e); }
  console.log(`[REQ-058] 模板覆盖已换清单:${plan.templates.map((e) => e.svc).join(', ') || '无'}${plan.synonyms ? ';同义项已补新的' : ''}`);
}

/* ===== REQ-044 一个项目一张信息清单 =====
   同义项:PD / BD 在模板管理里维护,存在 meta 表 cl.synonyms;没存过就用默认那份。 */
const SYN_KEY = 'cl.synonyms';
function loadSynonyms(d: Database.Database) {
  const row = d.prepare('SELECT value FROM meta WHERE key = ?').get(SYN_KEY) as { value: string } | undefined;
  try { setSynonyms(row ? JSON.parse(row.value) : null); } catch { setSynonyms(null); }
}
export function getChecklistSynonyms(): { list: string[][]; custom: boolean; defaults: string[][] } {
  const d = getDb();
  const custom = !!d.prepare('SELECT 1 FROM meta WHERE key = ?').get(SYN_KEY);
  return { list: getSynonyms(), custom, defaults: DEFAULT_SYNONYMS };
}
export function saveChecklistSynonyms(list: unknown): string[][] {
  const clean = cleanSynonyms(list);
  getDb().prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(SYN_KEY, JSON.stringify(clean));
  setSynonyms(clean);
  return clean;
}
export function resetChecklistSynonyms() {
  getDb().prepare('DELETE FROM meta WHERE key = ?').run(SYN_KEY);
  setSynonyms(null);
}

/* 上线迁移(每次启动检查一遍,只处理还是老结构的项目):各服务包的清单合成项目一张,
   原样备份进 checklistLegacy;每个项目写一条日志;报告写到
   data/migrations/044-checklist-merge-<时间>.md 给 PD 抽查。规则和预演工具
   (scripts/req044-dryrun.ts)是同一份代码。不删任何数据。 */
function migrateSharedChecklist(d: Database.Database) {
  const rows = d.prepare('SELECT id, data FROM projects ORDER BY created_at ASC').all() as { id: string; data: string }[];
  const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
  const audit = d.prepare('INSERT INTO audit_log (project_id, at, by, text, k, p) VALUES (?, ?, ?, ?, ?, ?)');
  const done: ProjectMigration[] = [];
  const now = Date.now();
  d.transaction(() => {
    for (const r of rows) {
      let o: any;
      try { o = JSON.parse(r.data); } catch { continue; }
      if (Array.isArray(o.checklist)) continue;
      /* 只存清单这一项改动:migrate() 顺手补的日历 / Job Record 默认行不落库,
         留给 048 / 049 的一次性迁移(它们万一这次没跑成,下次启动还认得出是老数据) */
      const hadJob = Array.isArray(o.jobRecord);
      const hadCal = (o.packages || []).map((pk: any) => !!(pk && pk.calendar && Array.isArray(pk.calendar.stages) && pk.calendar.stages.length));
      let m: ProjectMigration | null = null;
      const p = migrate(o, { onChecklistMigrated: (x) => { m = x; } });
      if (!m) continue;
      if (!hadJob) delete (p as any).jobRecord;
      p.packages.forEach((pk, i) => { if (!hadCal[i]) delete (pk as any).calendar; });
      const mm = m as ProjectMigration;
      done.push(mm);
      const k = 'cl.sharedMig', params = { from: mm.sourceItems, to: mm.items };
      p.log = Array.isArray(p.log) ? p.log : [];
      p.log.unshift({ at: now, by: '系统', text: logZh(k, params), k, p: params });
      if (p.log.length > 200) p.log.length = 200;
      const { updatedAt: _u, version: _v, ...data } = p;
      upd.run(JSON.stringify(data), now, r.id);
      audit.run(r.id, now, '系统', logZh(k, params), k, JSON.stringify(params));
    }
  })();
  if (!done.length) return;
  try {
    const dir = path.join(DATA_DIR, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
    const file = path.join(dir, `044-checklist-merge-${stamp}.md`);
    fs.writeFileSync(file, migrationReport(done, { title: 'REQ-044 共用信息清单 · 上线迁移报告', when: t.toLocaleString('zh-CN'), db: path.join(DATA_DIR, 'audax.db'), synonyms: getSynonyms() }), 'utf8');
    console.log(`[REQ-044] 信息清单合成一张:${done.length} 个项目,报告 ${file}`);
  } catch (e) {
    console.warn('[REQ-044] 迁移报告没写成(数据已迁移,不影响使用):', e);
  }
}

/* next project NO. — one past the current max across all projects */
export function nextProjectSerial(): number {
  const rows = getDb().prepare('SELECT data FROM projects').all() as { data: string }[];
  let max = 0;
  for (const r of rows) {
    let o: any;
    try { o = JSON.parse(r.data); } catch { continue; }
    if (typeof o.serial === 'number' && o.serial > max) max = o.serial;
  }
  return max + 1;
}

/* ---- built-in daily backups (local/server deployments) ----
   Snapshot data/audax.db → data/backups/audax-YYYY-MM-DD.db once per day,
   keep the last 30. OS-independent: no cron/task scheduler needed. */
const BACKUP_KEEP_DAYS = 30;
let backupsScheduled = false;

function scheduleBackups(d: Database.Database) {
  if (backupsScheduled || process.env.VERCEL || process.env.AUDAX_NO_BACKUP === '1') return;
  backupsScheduled = true;
  const run = () => { backupNow(d).catch((e) => console.warn('[backup] failed:', e)); };
  run(); // on startup
  const timer = setInterval(run, 6 * 60 * 60 * 1000); // re-check every 6h
  (timer as unknown as { unref?: () => void }).unref?.();
}

async function backupNow(d: Database.Database) {
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const today = localDay();
  const target = path.join(dir, `audax-${today}.db`);
  if (!fs.existsSync(target)) {
    await d.backup(target); // online-safe snapshot via SQLite backup API
    prune(dir);
  }
  /* offsite copy: point AUDAX_BACKUP_DIR at a NAS / synced-drive folder and
     every daily snapshot is mirrored there too */
  const offsite = process.env.AUDAX_BACKUP_DIR;
  if (offsite) {
    try {
      fs.mkdirSync(offsite, { recursive: true });
      const dest = path.join(offsite, `audax-${today}.db`);
      if (!fs.existsSync(dest)) {
        fs.copyFileSync(target, dest);
        prune(offsite);
      }
    } catch (e) {
      console.warn('[backup] offsite copy failed:', e);
    }
  }
}

function prune(dir: string) {
  const cutoff = Date.now() - BACKUP_KEEP_DAYS * 86400000;
  for (const f of fs.readdirSync(dir)) {
    if (!/^audax-\d{4}-\d{2}-\d{2}\.db$/.test(f)) continue;
    const full = path.join(dir, f);
    if (fs.statSync(full).mtimeMs < cutoff) fs.unlinkSync(full);
  }
}

function maybeSeedDemo(d: Database.Database) {
  // Lazy import to avoid a require cycle (demo.ts imports hashPassword from here).
  const { shouldSeedDemo, seedDemo } = require('./demo') as typeof import('./demo');
  if (!shouldSeedDemo()) return;
  const n = (d.prepare('SELECT COUNT(*) AS c FROM projects').get() as { c: number }).c;
  if (n === 0) seedDemo(d);
}

/* ---- additive schema migrations for existing databases ---- */
function migrateSchema(d: Database.Database) {
  const cols = (d.prepare('PRAGMA table_info(users)').all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes('email')) d.exec("ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('position')) d.exec("ALTER TABLE users ADD COLUMN position TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('must_change_pw')) d.exec('ALTER TABLE users ADD COLUMN must_change_pw INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('disabled')) d.exec('ALTER TABLE users ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0');
  if (!cols.includes('avatar')) d.exec("ALTER TABLE users ADD COLUMN avatar TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('point_cap')) d.exec('ALTER TABLE users ADD COLUMN point_cap INTEGER NOT NULL DEFAULT 0');
  /* REQ-051: 删除用户 = 先转交工作,再打上删除时间。行不删 —— 历史记录里的名字还要认得出是谁,
     显示「(已删除)」。0 = 没删 */
  if (!cols.includes('deleted_at')) d.exec('ALTER TABLE users ADD COLUMN deleted_at INTEGER NOT NULL DEFAULT 0');
  /* REQ-060: 登录记录(user_sessions)和每人每天使用分钟数(user_activity_daily) —— 新表,不动旧表 */
  ensureUsageTables(d);
  /* REQ-051: 不属于某个项目的管理操作(改权限表、删除用户)记在这里;项目里的照旧进 audit_log */
  d.exec(`CREATE TABLE IF NOT EXISTS admin_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    by TEXT NOT NULL,
    text TEXT NOT NULL,
    k TEXT,
    p TEXT
  )`);
  /* v2.2 §4.2 [P0-3]: optimistic-lock version on projects */
  const pcols = (d.prepare('PRAGMA table_info(projects)').all() as { name: string }[]).map((c) => c.name);
  if (!pcols.includes('version')) d.exec('ALTER TABLE projects ADD COLUMN version INTEGER NOT NULL DEFAULT 0');
  /* 操作日志 i18n:审计表补两列放词条 key 与参数。已经部署的库里这张表是老
     结构,CREATE TABLE IF NOT EXISTS 补不上,得单独 ALTER。两列都可空 ——
     老行保持 NULL,显示时退回它们自己的 text。 */
  const acols = (d.prepare('PRAGMA table_info(audit_log)').all() as { name: string }[]).map((c) => c.name);
  if (!acols.includes('k')) d.exec('ALTER TABLE audit_log ADD COLUMN k TEXT');
  if (!acols.includes('p')) d.exec('ALTER TABLE audit_log ADD COLUMN p TEXT');
  /* REQ-016: simple global key-value settings (e.g. export company notes) */
  d.exec('CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT \'\')');
  /* REQ-012: user-saved schedule/checklist snippets. Named user_templates so it
     never collides with `templates` (the per-service production template admin). */
  /* REQ-023: 每个服务类型的资料卡字段定义(覆盖 lib/records.ts 里的出厂默认) */
  d.exec(`CREATE TABLE IF NOT EXISTS record_fields (
    svc TEXT PRIMARY KEY,
    fields TEXT NOT NULL,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT ''
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS user_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  )`);
  /* REQ-035: 知识库。正文是 Markdown;每次保存把「上一版」压进 kb_versions,
     所以历史可看可回退。附件单独一张表,别把文档行撑大。 */
  d.exec(`CREATE TABLE IF NOT EXISTS kb_docs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    title_en TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'other',
    tags TEXT NOT NULL DEFAULT '[]',
    body TEXT NOT NULL DEFAULT '',
    anchors TEXT NOT NULL DEFAULT '{}',
    attachments TEXT NOT NULL DEFAULT '[]',
    version INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS kb_versions (
    doc_id TEXT NOT NULL,
    version INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    at INTEGER NOT NULL,
    by TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (doc_id, version)
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS kb_files (
    id TEXT PRIMARY KEY,
    doc_id TEXT NOT NULL,
    name TEXT NOT NULL,
    mime TEXT NOT NULL DEFAULT '',
    data TEXT NOT NULL
  )`);
  /* REQ-061: 业务 × 板块两列、附件上传人、Office 预览表、流程地图版本表 —— 只加列加表,老数据不动 */
  ensureKb061(d);
  /* REQ-036: 新人培训。路径定义一张表,每人每路径的进度一张表,
     每次考核的成绩单独留痕(需求要「记录成绩与尝试次数」)。 */
  d.exec(`CREATE TABLE IF NOT EXISTS training_paths (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    title_en TEXT NOT NULL DEFAULT '',
    role TEXT NOT NULL DEFAULT '',
    assignees TEXT NOT NULL DEFAULT '[]',
    steps TEXT NOT NULL DEFAULT '[]',
    quiz TEXT NOT NULL DEFAULT '[]',
    pass_score INTEGER NOT NULL DEFAULT 80,
    admin_only INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    updated_by TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS training_progress (
    path_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    done TEXT NOT NULL DEFAULT '[]',
    done_at TEXT NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 0,
    best_score REAL,
    passed_quiz INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (path_id, user_name)
  )`);
  d.exec(`CREATE TABLE IF NOT EXISTS training_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    path_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    score REAL NOT NULL,
    passed INTEGER NOT NULL DEFAULT 0,
    at INTEGER NOT NULL
  )`);
  /* REQ-062: 新人培训改版 —— users 加 pm_level / mentor / novice_start 三列,新表见 trainStore.ts;老的三张表不动 */
  ensure062(d);
  /* REQ-068: 出关考核 —— 只加 4 张表(综合笔试、评审打分、试用期状态和记录),见 trainStore.ts */
  ensure068(d);
  /* REQ-069: 团队培训规划 —— 只加 4 张表(要求、计划、每月反馈、季度汇报),并记下上线时间(从这个月起才要交反馈) */
  ensure069(d);
  try { markSince069(d, Date.now()); } catch (e) { console.warn('[REQ-069] 记上线时间失败:', e); }
  /* REQ-070: KPI 质量分 —— 只加 4 张表(项目结束评分卡、Sales 季度反馈、季度评估结果、月度改进项) */
  ensure070(d);
  /* REQ-074: 「提醒」—— 只加一张表 nudges(PD / BD 在「等别人 · 我可以代办」里点的提醒) */
  ensure074(d);
  /* REQ-076: 周报草稿 —— 只加一张表 weekly_drafts(一个项目一周一份,确认记录也在这里);p.update 不动 */
  ensure076(d);
  /* REQ-080: 每周带教 —— 只加 4 张表(周记录、随手记、带教名单、提醒的「知道了」) */
  ensure080(d);
  /* REQ-081: 能力矩阵的 8 个动作明细 —— 只加 3 张表(动作等级、改动记录、带教人的升级申请);skill_levels / skill_log 不动 */
  ensure081(d);
  ensure106(d);   // REQ-106:工程师能力矩阵的 5 张表(只加表)
  ensure107(d);   // REQ-107:工程师成长路径的 3 张表(只加表)
  ensure108(d);   // REQ-108:「PM 的内容,工程师要不要做」勾选表的改动记录(只加表)
  /* REQ-082:情境卡(卡片库 coach_cards、抽题记录 coach_draws;出厂 10 张卡只导一次)。只加表 */
  ensure082(d);
  /* REQ-084:题库用 Excel 上传 —— 只加一张备份表 tr_quiz_bak(每份题库被上传 / 恢复改动之前的题) */
  ensure084(d);
  /* REQ-085:职位清单(tr_config 里多一行 positions)。第一次启动写入「原来的 4 个 + Engineer」;不改任何人的职位级别 */
  ensure085(d);
  /* REQ-087:只给某一个人加的额外培训内容 —— 只加一张表 tr_extra(不影响过关、转正、级别、晋级、派项目限制) */
  ensure087(d);
  /* REQ-090:3 个内置职位改名 —— 把 tr_config.positions 里存的名字改一次(原值留在 meta,报告写到 data/migrations);不加表 */
  try { migrate090(d, DATA_DIR, Date.now()); } catch (e) { console.warn('[REQ-090] 内置职位改名没做成(页面上照样显示新名字,下次启动再试):', e); }
  /* REQ-092:个人计划 —— 只加 3 张表(计划、计划里的项、改动记录);升级时不替任何人建计划,所以每个人的学习期、提醒时间和升级前一样 */
  ensure092(d);
  /* REQ-091:模块库的 3 张新表;升级时各做一次 —— 已通过原 3 个必修模块的人记「算满足」、课程编号 M1 – M6 / PS → S1 – S7 */
  ensure091(d);
  try {
    const stored = (d.prepare("SELECT value FROM tr_config WHERE key = 'modules'").get() as { value: string } | undefined)?.value;
    let taskIds = DEFAULT_MODULES.map((x) => x.id);
    try { const arr = stored ? (JSON.parse(stored) as { id: string }[]) : null; if (Array.isArray(arr) && arr.length) taskIds = arr.map((x) => x.id); } catch { /* 用出厂的 3 个 */ }
    migrate091(d, DATA_DIR, taskIds, Date.now());
  } catch (e) { console.warn('[REQ-091] 升级时的两件事没做成(下次启动再试):', e); }
  /* REQ-093:入职定级五步 —— 只加 4 张表(摸底成绩、案例题作答和评分、跳过记录、在职测评)+ 定级结果表 4 个字段(要修的模块、技能模块、学习期、生成的计划)。
     已经定过级的人那 4 个字段是空的,业务、起步级别、评语一个字不动;升级时不替任何人做任何事 */
  ensure093(d);
  ensure095(d);   // REQ-095:管理行为评分、补训项、补训提醒(只加 3 张表)
  ensure097(d);   // REQ-097:kb_reads 加 2 个字段(版本、最近打开时间)、情境卡加 1 个字段(挂的文档)、提醒重读一张表。只加
  ensure098(d);   // REQ-098:建议补训点过的结果、改进项多出来的(对应模块、改善了没有)。只加 2 张表
  ensure100(d, Date.now());   // REQ-100:管理案例题「已打分」本人看过没有(只加 1 张小表)+ 记这个功能上线的时间
  ensure103(d);   // REQ-103:信息清单表格「多显示哪几栏」的个人设置(只加 1 张小表)
  /* REQ-101:团队培训规划的负责人只能是 PD / BD —— 不是 PD / BD 的那一块改成唯一的总监 PD(没有 / 有多个 = 留空)。
     只跑一次,原值留在 meta,报告写到 data/migrations;不加表、不加字段 */
  try { migrate101(d, DATA_DIR, Date.now()); } catch (e) { console.warn('[REQ-101] 团队培训负责人的升级没做成(下次启动再试):', e); }
  /* REQ-037: KPI 规则。和积分规则同一套做法 —— 只增不改,带生效日。 */
  d.exec(`CREATE TABLE IF NOT EXISTS kpi_rules (
    version INTEGER PRIMARY KEY AUTOINCREMENT,
    rules TEXT NOT NULL,
    effective_from TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  )`);
  /* REQ-038: 积分规则。只增不改 —— 每次保存写一个新版本,老版本留着,
     历史项目按它创建时生效的那一版计分。 */
  d.exec(`CREATE TABLE IF NOT EXISTS point_rules (
    version INTEGER PRIMARY KEY AUTOINCREMENT,
    rules TEXT NOT NULL,
    effective_from TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    created_by TEXT NOT NULL DEFAULT ''
  )`);
}

/* ---- REQ-035: 知识库 ---- */
export interface KbRow {
  id: string; title: string; title_en: string; category: string; tags: string; body: string;
  anchors: string; attachments: string; version: number;
  updated_at: number; updated_by: string; created_at: number; created_by: string;
  biz?: string | null; sec?: string | null;   // REQ-061:业务 × 板块,老文档为空(未归类)
}
export interface KbVersionRow { doc_id: string; version: number; title: string; body: string; summary: string; at: number; by: string }

export function listKbDocs(): KbRow[] {
  return getDb().prepare('SELECT * FROM kb_docs ORDER BY updated_at DESC').all() as KbRow[];
}
export function getKbDoc(id: string): KbRow | undefined {
  return getDb().prepare('SELECT * FROM kb_docs WHERE id = ?').get(id) as KbRow | undefined;
}
export function insertKbDoc(r: KbRow) {
  getDb().prepare(`INSERT INTO kb_docs
      (id, title, title_en, category, tags, body, anchors, attachments, version, updated_at, updated_by, created_at, created_by, biz, sec)
      VALUES (@id, @title, @title_en, @category, @tags, @body, @anchors, @attachments, @version, @updated_at, @updated_by, @created_at, @created_by, @biz, @sec)`)
    .run({ ...r, biz: r.biz ?? null, sec: r.sec ?? null });
}
export function updateKbDoc(r: KbRow) {
  getDb().prepare(`UPDATE kb_docs SET title=@title, title_en=@title_en, category=@category, tags=@tags,
      body=@body, anchors=@anchors, attachments=@attachments, version=@version,
      updated_at=@updated_at, updated_by=@updated_by, biz=@biz, sec=@sec WHERE id=@id`)
    .run({ ...r, biz: r.biz ?? null, sec: r.sec ?? null });
}
export function deleteKbDoc(id: string) {
  const d = getDb();
  d.prepare('DELETE FROM kb_versions WHERE doc_id = ?').run(id);
  d.prepare('DELETE FROM kb_previews WHERE file_id IN (SELECT id FROM kb_files WHERE doc_id = ?)').run(id);   // REQ-061
  d.prepare('DELETE FROM kb_files WHERE doc_id = ?').run(id);
  d.prepare('DELETE FROM kb_docs WHERE id = ?').run(id);
}
export function listKbVersions(docId: string): KbVersionRow[] {
  return getDb().prepare('SELECT doc_id, version, title, body, summary, at, by FROM kb_versions WHERE doc_id = ? ORDER BY version DESC')
    .all(docId) as KbVersionRow[];
}
export function insertKbVersion(v: KbVersionRow) {
  getDb().prepare('INSERT INTO kb_versions (doc_id, version, title, body, summary, at, by) VALUES (@doc_id, @version, @title, @body, @summary, @at, @by)').run(v);
}
/* 附件另存一张表:文档行本身要频繁读列表,别让 base64 把它撑大 */
export function insertKbFile(docId: string, id: string, name: string, mime: string, data: string, uploadedBy?: string) {
  getDb().prepare('INSERT OR REPLACE INTO kb_files (id, doc_id, name, mime, data, uploaded_by) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, docId, name, mime, data, uploadedBy ?? null);
}
/* uploaded_by:REQ-061 起记上传人;老附件为空(只有 PD / BD 能删) */
export function getKbFile(id: string): { id: string; doc_id: string; name: string; mime: string; data: string; uploaded_by: string | null } | undefined {
  return getDb().prepare('SELECT * FROM kb_files WHERE id = ?').get(id) as never;
}
export function deleteKbFile(id: string) {
  getDb().prepare('DELETE FROM kb_previews WHERE file_id = ?').run(id);   // REQ-061:转好的预览跟着删
  getDb().prepare('DELETE FROM kb_files WHERE id = ?').run(id);
}

/* ---- REQ-036: 新人培训 ---- */
export interface TrainingPathRow {
  id: string; title: string; title_en: string; role: string; assignees: string; steps: string; quiz: string;
  pass_score: number; admin_only: number; updated_at: number; updated_by: string; created_at: number; created_by: string;
}
export interface TrainingProgressRow {
  path_id: string; user_name: string; done: string; done_at: string;
  attempts: number; best_score: number | null; passed_quiz: number; updated_at: number;
}

export const listTrainingPaths = (): TrainingPathRow[] =>
  getDb().prepare('SELECT * FROM training_paths ORDER BY created_at ASC').all() as TrainingPathRow[];
export const getTrainingPath = (id: string): TrainingPathRow | undefined =>
  getDb().prepare('SELECT * FROM training_paths WHERE id = ?').get(id) as TrainingPathRow | undefined;
export function insertTrainingPath(r: TrainingPathRow) {
  getDb().prepare(`INSERT INTO training_paths
    (id, title, title_en, role, assignees, steps, quiz, pass_score, admin_only, updated_at, updated_by, created_at, created_by)
    VALUES (@id, @title, @title_en, @role, @assignees, @steps, @quiz, @pass_score, @admin_only, @updated_at, @updated_by, @created_at, @created_by)`).run(r);
}
export function updateTrainingPath(r: TrainingPathRow) {
  getDb().prepare(`UPDATE training_paths SET title=@title, title_en=@title_en, role=@role, assignees=@assignees,
    steps=@steps, quiz=@quiz, pass_score=@pass_score, admin_only=@admin_only,
    updated_at=@updated_at, updated_by=@updated_by WHERE id=@id`).run(r);
}
export function deleteTrainingPath(id: string) {
  const d = getDb();
  d.prepare('DELETE FROM training_attempts WHERE path_id = ?').run(id);
  d.prepare('DELETE FROM training_progress WHERE path_id = ?').run(id);
  d.prepare('DELETE FROM training_paths WHERE id = ?').run(id);
}
export const listTrainingProgress = (): TrainingProgressRow[] =>
  getDb().prepare('SELECT * FROM training_progress').all() as TrainingProgressRow[];
export const getTrainingProgress = (pathId: string, user: string): TrainingProgressRow | undefined =>
  getDb().prepare('SELECT * FROM training_progress WHERE path_id = ? AND user_name = ?').get(pathId, user) as TrainingProgressRow | undefined;
export function upsertTrainingProgress(r: TrainingProgressRow) {
  getDb().prepare(`INSERT INTO training_progress (path_id, user_name, done, done_at, attempts, best_score, passed_quiz, updated_at)
    VALUES (@path_id, @user_name, @done, @done_at, @attempts, @best_score, @passed_quiz, @updated_at)
    ON CONFLICT(path_id, user_name) DO UPDATE SET done=@done, done_at=@done_at, attempts=@attempts,
      best_score=@best_score, passed_quiz=@passed_quiz, updated_at=@updated_at`).run(r);
}
export function insertTrainingAttempt(pathId: string, user: string, score: number, passed: boolean) {
  getDb().prepare('INSERT INTO training_attempts (path_id, user_name, score, passed, at) VALUES (?, ?, ?, ?, ?)')
    .run(pathId, user, score, passed ? 1 : 0, Date.now());
}
export const listTrainingAttempts = (pathId?: string): { id: number; path_id: string; user_name: string; score: number; passed: number; at: number }[] =>
  (pathId
    ? getDb().prepare('SELECT * FROM training_attempts WHERE path_id = ? ORDER BY at DESC').all(pathId)
    : getDb().prepare('SELECT * FROM training_attempts ORDER BY at DESC LIMIT 500').all()) as never;

/* ---- REQ-038: 积分规则版本 ---- */
export interface PointRuleRow {
  version: number; rules: string; effective_from: string; note: string; created_at: number; created_by: string;
}
export function listPointRules(): PointRuleRow[] {
  return getDb().prepare('SELECT * FROM point_rules ORDER BY version ASC').all() as PointRuleRow[];
}
/* ---- REQ-037: KPI 规则版本(结构与积分规则一致) ---- */
export function listKpiRules(): PointRuleRow[] {
  return getDb().prepare('SELECT * FROM kpi_rules ORDER BY version ASC').all() as PointRuleRow[];
}
export function insertKpiRules(rulesJson: string, effectiveFrom: string, note: string, by: string): number {
  const info = getDb()
    .prepare('INSERT INTO kpi_rules (rules, effective_from, note, created_at, created_by) VALUES (?, ?, ?, ?, ?)')
    .run(rulesJson, effectiveFrom, note, Date.now(), by);
  return Number(info.lastInsertRowid);
}

export function insertPointRules(rulesJson: string, effectiveFrom: string, note: string, by: string): number {
  const info = getDb()
    .prepare('INSERT INTO point_rules (rules, effective_from, note, created_at, created_by) VALUES (?, ?, ?, ?, ?)')
    .run(rulesJson, effectiveFrom, note, Date.now(), by);
  return Number(info.lastInsertRowid);
}

/* ---- REQ-012: user-saved templates (schedule / checklist snippets) ---- */
export interface UserTemplate { id: number; type: string; name: string; payload: string; created_at: number; created_by: string }
export function listUserTemplates(type?: string): UserTemplate[] {
  const d = getDb();
  return (type
    ? d.prepare('SELECT * FROM user_templates WHERE type = ? ORDER BY created_at DESC').all(type)
    : d.prepare('SELECT * FROM user_templates ORDER BY created_at DESC').all()) as UserTemplate[];
}
export function getUserTemplate(id: number): UserTemplate | undefined {
  return getDb().prepare('SELECT * FROM user_templates WHERE id = ?').get(id) as UserTemplate | undefined;
}
export function saveUserTemplate(type: string, name: string, payload: string, by: string): UserTemplate {
  const now = Date.now();
  const info = getDb()
    .prepare('INSERT INTO user_templates (type, name, payload, created_at, created_by) VALUES (?, ?, ?, ?, ?)')
    .run(type, name, payload, now, by);
  return { id: Number(info.lastInsertRowid), type, name, payload, created_at: now, created_by: by };
}
export function deleteUserTemplate(id: number) {
  getDb().prepare('DELETE FROM user_templates WHERE id = ?').run(id);
}

/* ---- REQ-023: per-service record field schema (overrides lib/records.ts) ----
   One row per service type. Job Record and Project Registers both read this,
   so a change in either place shows up in both — that's the "同源" the spec
   asks for. Field *values* stay on each project's packages[i].record. */
export function listRecordFields(): Record<string, unknown> {
  const rows = getDb().prepare('SELECT svc, fields FROM record_fields').all() as { svc: string; fields: string }[];
  const out: Record<string, unknown> = {};
  rows.forEach((r) => { try { out[r.svc] = JSON.parse(r.fields); } catch { /* 坏行忽略,回落到出厂默认 */ } });
  return out;
}
export function setRecordFields(svc: string, fieldsJson: string, by: string) {
  getDb()
    .prepare(`INSERT INTO record_fields (svc, fields, updated_at, updated_by) VALUES (?, ?, ?, ?)
              ON CONFLICT(svc) DO UPDATE SET fields = excluded.fields, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(svc, fieldsJson, Date.now(), by);
}
export function resetRecordFields(svc: string) {
  getDb().prepare('DELETE FROM record_fields WHERE svc = ?').run(svc);
}

/* ---- REQ-016: global app settings (key-value) ---- */
export function getSetting(key: string): string {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : '';
}
export function setSetting(key: string, value: string) {
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
    .run(key, value);
}

/* ---- secret for session signing (persisted so sessions survive restarts) ---- */
export function getSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  // Demo deployments run multiple ephemeral instances that each get their own
  // /tmp database — a fixed demo secret keeps logins valid across instances.
  // Set SESSION_SECRET in production.
  if (process.env.VERCEL) return 'audax-demo-session-secret-set-SESSION_SECRET-in-prod';
  const d = getDb();
  const row = d.prepare('SELECT value FROM meta WHERE key = ?').get('session_secret') as { value: string } | undefined;
  if (row) return row.value;
  const secret = crypto.randomBytes(32).toString('hex');
  d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('session_secret', secret);
  return secret;
}

/* ---- password hashing (scrypt, no native deps beyond node) ---- */
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const check = crypto.scryptSync(pw, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(check, 'hex'));
}

/* ---- users ---- */
export function getUserByUsername(username: string) {
  return getDb()
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(username) as (User & { password_hash: string }) | undefined;
}
/* Sign-in accepts the username or the email address. */
export function getUserByLogin(login: string) {
  return getDb()
    .prepare("SELECT * FROM users WHERE username = ? OR (email != '' AND lower(email) = ?)")
    .get(login, login.toLowerCase()) as (User & { password_hash: string }) | undefined;
}
export function getUserByEmail(email: string) {
  return getDb()
    .prepare("SELECT * FROM users WHERE email != '' AND lower(email) = ?")
    .get(email.toLowerCase()) as (User & { password_hash: string }) | undefined;
}
const USER_COLS = 'id, username, name, role, email, position, must_change_pw AS mustChangePassword, disabled, avatar, point_cap AS pointCap, deleted_at AS deletedAt';
function rowToUser(r: Record<string, unknown> | undefined): User | undefined {
  if (!r) return undefined;
  return {
    id: r.id as number, username: r.username as string, name: r.name as string, role: r.role as Role,
    email: (r.email as string) || '', position: (r.position as string) || '',
    mustChangePassword: !!r.mustChangePassword, disabled: !!r.disabled,
    avatar: (r.avatar as string) || undefined,
    pointCap: (r.pointCap as number) || 0,
    ...(r.deletedAt ? { deletedAt: r.deletedAt as number } : {}),
  };
}
export function getUserById(id: number) {
  return rowToUser(getDb().prepare(`SELECT ${USER_COLS} FROM users WHERE id = ?`).get(id) as Record<string, unknown> | undefined);
}
export function listUsers(): User[] {
  return (getDb().prepare(`SELECT ${USER_COLS} FROM users ORDER BY id`).all() as Record<string, unknown>[]).map((r) => rowToUser(r)!);
}
export function createUser(
  username: string, password: string, name: string, role: Role,
  email = '', position = '', mustChangePassword = false,
): User {
  const info = getDb()
    .prepare('INSERT INTO users (username, password_hash, name, role, email, position, must_change_pw, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(username, hashPassword(password), name, role, email, position, mustChangePassword ? 1 : 0, Date.now());
  return { id: Number(info.lastInsertRowid), username, name, role, email, position, mustChangePassword, disabled: false };
}

/* Change a user's own password (verifies the current one). Clears the
   force-change flag. */
export function changePassword(id: number, currentPw: string, newPw: string): { ok: boolean; error?: string } {
  const row = getDb().prepare('SELECT password_hash FROM users WHERE id = ?').get(id) as { password_hash: string } | undefined;
  if (!row) return { ok: false, error: '用户不存在' };
  if (!verifyPassword(currentPw, row.password_hash)) return { ok: false, error: '当前密码错误' };
  getDb().prepare('UPDATE users SET password_hash = ?, must_change_pw = 0 WHERE id = ?').run(hashPassword(newPw), id);
  return { ok: true };
}
/* PD/BD resets someone's password; forces a change on their next login. */
export function resetPassword(id: number, newPw: string) {
  getDb().prepare('UPDATE users SET password_hash = ?, must_change_pw = 1 WHERE id = ?').run(hashPassword(newPw), id);
}
export function setUserDisabled(id: number, disabled: boolean) {
  getDb().prepare('UPDATE users SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, id);
  /* REQ-060: 停用时他还开着的段在最后一次活动那里结束,标「已停用」 */
  if (disabled) closeUserSessions(getDb(), id, 'disabled', Date.now());
}

/* ---- projects (stored as JSON documents; all mutations happen server-side) ----
   `updatedAt` is injected on read (from the row) for client conflict hints and
   stripped again before persisting. */
export function listProjects(): Project[] {
  const rows = getDb().prepare('SELECT data, updated_at, version FROM projects ORDER BY created_at DESC').all() as { data: string; updated_at: number; version: number }[];
  return rows.map((r) => {
    const p = migrate(JSON.parse(r.data));
    p.updatedAt = r.updated_at;
    p.version = r.version;
    return p;
  });
}
export function getProject(id: string): Project | undefined {
  const row = getDb().prepare('SELECT data, updated_at, version FROM projects WHERE id = ?').get(id) as { data: string; updated_at: number; version: number } | undefined;
  if (!row) return undefined;
  const p = migrate(JSON.parse(row.data));
  p.updatedAt = row.updated_at;
  p.version = row.version;
  return p;
}
/* REQ-077:存项目时,给还没有制作方的服务包(新建项目、加业务、复制、售前转正式…)按当时的「制作方默认」表补上 */
const stampMakers077 = (p: Project) => { try { stampProjectMakers(getDb(), p); } catch (e) { console.warn('[REQ-077] 补制作方失败:', e); } };
export function insertProject(p: Project) {
  stampMakers077(p);
  const { updatedAt: _u, version: _v, ...data } = p;
  getDb()
    .prepare('INSERT INTO projects (id, data, created_at, updated_at, version) VALUES (?, ?, ?, ?, 1)')
    .run(p.id, JSON.stringify(data), p.created, Date.now());
  p.version = 1;
}
export function saveProject(p: Project): number {
  const now = Date.now();
  stampMakers077(p);
  const { updatedAt: _u, version: _v, ...data } = p;
  /* keep bumping version so the optimistic-lock counter stays meaningful even
     for the legacy (non-CAS) save path */
  getDb()
    .prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?')
    .run(JSON.stringify(data), now, p.id);
  p.updatedAt = now;
  return now;
}

/* v2.2 §4.5 [P0-3]: compare-and-swap save. Writes only if the row's version
   still equals `expectedVersion`; returns the new version on success or null
   on a stale write (caller re-reads and asks the user to reconfirm). */
export function saveProjectCAS(p: Project, expectedVersion: number): number | null {
  const now = Date.now();
  stampMakers077(p);
  const { updatedAt: _u, version: _v, ...data } = p;
  const info = getDb()
    .prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?')
    .run(JSON.stringify(data), now, p.id, expectedVersion);
  if (info.changes === 0) return null; // stale — someone else wrote in between
  p.updatedAt = now;
  p.version = expectedVersion + 1;
  return p.version;
}

/* v2.2 §4.4 [P0-1]: record a workflow action's idempotency key. Returns false
   if this (project, action, workflowVersion) was already recorded — the caller
   must then abort (don't create a second task/notification). */
export function recordWorkflowAction(projectId: string, actionType: string, workflowVersion: number, actorId: string): boolean {
  try {
    getDb()
      .prepare('INSERT INTO workflow_actions (project_id, action_type, workflow_version, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(projectId, actionType, workflowVersion, actorId, Date.now());
    return true;
  } catch (e: any) {
    if (String(e?.code || '').includes('CONSTRAINT') || /UNIQUE/.test(String(e?.message))) return false;
    throw e;
  }
}
export function listWorkflowActions(projectId: string) {
  return getDb()
    .prepare('SELECT action_type, workflow_version, actor_id, created_at FROM workflow_actions WHERE project_id = ? ORDER BY created_at')
    .all(projectId) as { action_type: string; workflow_version: number; actor_id: string; created_at: number }[];
}

/* v2.2 §4.4+§4.5: commit a workflow submission atomically — insert the
   idempotency key AND save projects.data with a version CAS, in one
   transaction. Returns 'ok', 'duplicate' (already submitted) or 'stale'
   (someone else wrote in between → caller re-reads and reconfirms). */
export function commitWorkflowAction(p: Project, actionType: string, actorId: string, expectedVersion: number, workflowVersion: number): 'ok' | 'duplicate' | 'stale' {
  const d = getDb();
  const now = Date.now();
  const wfv = workflowVersion; // the version the action acted on (before any rollback bump)
  const { updatedAt: _u, version: _v, ...data } = p;
  const json = JSON.stringify(data);
  const tx = d.transaction(() => {
    try {
      d.prepare('INSERT INTO workflow_actions (project_id, action_type, workflow_version, actor_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(p.id, actionType, wfv, actorId, now);
    } catch (e: any) {
      if (String(e?.code || '').includes('CONSTRAINT') || /UNIQUE/.test(String(e?.message))) throw new Error('__DUP__');
      throw e;
    }
    const info = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?')
      .run(json, now, p.id, expectedVersion);
    if (info.changes === 0) throw new Error('__STALE__');
  });
  try {
    tx();
    p.updatedAt = now; p.version = expectedVersion + 1;
    return 'ok';
  } catch (e: any) {
    if (e?.message === '__DUP__') return 'duplicate';
    if (e?.message === '__STALE__') return 'stale';
    throw e;
  }
}
export function deleteProject(id: string) {
  getDb().prepare('DELETE FROM projects WHERE id = ?').run(id);
}

/* §6: cross-project register CSV import — ALL-OR-NOTHING. Each row identifies an
   existing project by name; we ensure a package of `svc` and merge the record
   patch. Runs in one transaction: if ANY row fails to resolve a project, the
   whole batch rolls back and nothing is written (no partial/corrupt import). */
export function importRegisterRecords(
  svc: string,
  rows: { project: string; patch: Record<string, string> }[],
  actor: string,
): { updated: number } {
  const d = getDb();
  const now = Date.now();
  const run = d.transaction(() => {
    const all = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
    const byName = new Map<string, { id: string; p: Project }>();
    const dupName = new Set<string>();   // 项目名不要求唯一:重名的对不上是哪一个,不能猜
    for (const r of all) {
      const p = migrate(JSON.parse(r.data));
      if (p.archived || isApproach(p)) continue;   // REQ-054:售前记录不参与按项目名 / 编号对项目(147-Senja Close 售前和 007 同名)
      const key = (p.name || '').trim().toLowerCase();
      if (key && byName.has(key)) dupName.add(key);
      if (key && !byName.has(key)) byName.set(key, { id: r.id, p });
    }
    const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
    let updated = 0;
    rows.forEach((row, i) => {
      const key = String(row.project || '').trim().toLowerCase();
      if (!key) throw new Error(`第 ${i + 1} 行:缺少项目名称`);
      if (dupName.has(key)) throw new Error(`第 ${i + 1} 行:有不止一个项目叫「${row.project}」,这一类登记表按项目名对,对不上是哪一个(导入已全部撤销)`);
      const hit = byName.get(key);
      if (!hit) throw new Error(`第 ${i + 1} 行:未找到项目「${row.project}」(导入已全部撤销)`);
      const p = hit.p;
      let pk = p.packages.find((x) => x.svc === svc);
      if (!pk) {
        pk = { id: 'pk' + crypto.randomBytes(6).toString('hex'), svc, start: '', delivery: '', buffer: 0, owner: '', status: 'active', schedule: [] };
        p.packages.push(pk);
        if (!Array.isArray(p.services)) p.services = [];
        if (!p.services.includes(svc)) p.services.push(svc);
      }
      const rec: Record<string, string | number | undefined> = { ...(pk.record || {}) };
      const notes: { k: string; p?: LogParams }[] = [];
      for (const [k, v] of Object.entries(row.patch || {})) {
        if (k === 'updatedAt') continue;
        /* 0922 变更单:与项目同源的那几列,导入时也得落到项目字段上 ——
           塞进 record 的话读的时候根本读不到,等于这一列白导。 */
        const src = projSourceOf(k);
        if (src) {
          const r = applyProjField(p, src, String(v ?? ''));
          if (!r.ok) throw new Error(`第 ${i + 1} 行:${r.error}(导入已全部撤销)`);
          if (r.log) notes.push(r.log);
          continue;
        }
        rec[k] = String(v ?? '').slice(0, 2000);
      }
      rec.updatedAt = now;
      pk.record = rec;
      const entries = [
        { at: now, by: actor, text: logZh('record.import', { svc }), k: 'record.import', p: { svc } as LogParams },
        ...notes.map((n) => ({ at: now, by: actor, text: logZh(n.k, n.p), k: n.k, p: n.p as LogParams })),
      ];
      p.log = [...entries, ...((p.log as { at: number; by: string; text: string }[]) || [])].slice(0, 200);
      /* REQ-049:新加的业务也要有 Job Record 那 1 行 —— 不存的话每次读都补一行新 id 的,改 / 删都对不上 */
      ensureJobRows(p);
      syncLock102(p, now);   // REQ-102:PM 还没接单的,交接时的那份跟着重新锁;接了单的不变
      const { updatedAt: _u, version: _v, ...pdata } = p;
      upd.run(JSON.stringify(pdata), now, hit.id);
      updated++;
    });
    return updated;
  });
  const updated = run();
  return { updated };
}

/* REQ-049: 项目档案导入 Job Record 4 栏行 —— 同样全有或全无。
   每行按项目名称(或项目编号)找项目;业务取这一行的「业务」栏,没有就用页签上的业务
   (页签是「全部」时按 Service Item 对),任何业务都行,不再限内置登记表。
   项目里还没有这项业务的,先给它加一份(和原来的登记表导入一样),再把行追加到那一组末尾;
   那一组只有 1 行空白预填行的,直接顶掉它。 */
export function importJobRows(
  tabSvc: string,
  rows: { project?: string; no?: string; svc?: string; item?: string; detail?: string; qty?: string; note?: string }[],
  actor: string,
): { updated: number; rows: number } {
  const d = getDb();
  const now = Date.now();
  const run = d.transaction(() => {
    const all = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
    const byName = new Map<string, { id: string; p: Project }>();
    const byNo = new Map<string, { id: string; p: Project }>();
    const dupName = new Set<string>();   // 项目名不要求唯一:重名的只能按项目编号对
    for (const r of all) {
      const p = migrate(JSON.parse(r.data));
      if (p.archived || isApproach(p)) continue;   // REQ-054:售前记录不参与按项目名 / 编号对项目(147-Senja Close 售前和 007 同名)
      const key = (p.name || '').trim().toLowerCase();
      if (key && byName.has(key)) dupName.add(key);
      if (key && !byName.has(key)) byName.set(key, { id: r.id, p });
      if (p.serial) byNo.set(String(p.serial), { id: r.id, p });
    }
    const touched = new Map<string, { p: Project; n: number; svcs: Set<string> }>();
    rows.forEach((row, i) => {
      const at = `第 ${i + 1} 行`;
      const no = String(row.no || '').trim().replace(/^0+/, '');
      const name = String(row.project || '').trim().toLowerCase();
      if (!no && !name) throw new Error(`${at}:缺少项目名称(导入已全部撤销)`);
      if (!(no && byNo.get(no)) && name && dupName.has(name)) throw new Error(`${at}:有不止一个项目叫「${row.project}」,请在「项目编号」一栏填编号(导入已全部撤销)`);
      const hit = (no && byNo.get(no)) || (name && byName.get(name)) || null;
      if (!hit) throw new Error(`${at}:未找到项目「${row.project || row.no}」(导入已全部撤销)`);
      const p = hit.p;
      const item = clipJob(row.item, 200), detail = clipJob(row.detail, 2000), qty = clipJob(row.qty, 80), note = clipJob(row.note, 2000);
      if (!item && !detail && !qty && !note) return;
      const svc = svcFromName(row.svc || '') || (tabSvc && tabSvc !== 'all' ? tabSvc : '') || svcForItem(item, p) || svcFromName(item);
      if (!svc || !SVC[svc]) throw new Error(`${at}:认不出业务「${row.svc || item}」(导入已全部撤销)`);
      if (!p.packages.some((x) => x.svc === svc)) {
        p.packages.push({ id: 'pk' + crypto.randomBytes(6).toString('hex'), svc, start: '', delivery: '', buffer: 0, owner: '', status: 'active', schedule: [] });
        if (!Array.isArray(p.services)) p.services = [];
        if (!p.services.includes(svc)) p.services.push(svc);
      }
      ensureJobRows(p);
      const list = p.jobRecord!;
      if (list.length >= MAX_JOB_ROWS) throw new Error(`${at}:项目「${p.name}」超过 ${MAX_JOB_ROWS} 行(导入已全部撤销)`);
      const r = blankRow(svc, { item: item || serviceItemOf(svc), detail, qty, note });
      const same = list.filter((x) => x.svc === svc);
      if (same.length === 1 && !same[0].detail && !same[0].qty && !same[0].note && same[0].item === serviceItemOf(svc)) list.splice(list.indexOf(same[0]), 1, r);
      else list.splice(same.length ? list.indexOf(same[same.length - 1]) + 1 : list.length, 0, r);
      const t = touched.get(hit.id) || { p, n: 0, svcs: new Set<string>() };
      t.n++; t.svcs.add(svc);
      touched.set(hit.id, t);
    });
    const upd = d.prepare('UPDATE projects SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?');
    let total = 0;
    for (const [id, { p, n, svcs }] of touched) {
      const lp = { n, svc: [...svcs].join(', ') } as LogParams;
      const entry = { at: now, by: actor, text: logZh('job.import', lp), k: 'job.import', p: lp };
      p.log = [entry, ...((p.log as { at: number; by: string; text: string }[]) || [])].slice(0, 200);
      syncLock102(p, now);   // REQ-102:同上
      const { updatedAt: _u, version: _v, ...pdata } = p;
      upd.run(JSON.stringify(pdata), now, id);
      appendAudit(id, [entry]);
      total += n;
    }
    return { updated: touched.size, rows: total };
  });
  return run();
}

/* ---- permanent audit trail (project logs are capped at 200 in-document;
        every entry is also appended here and never rotated) ---- */
export function appendAudit(projectId: string, entries: { at: number; by: string; text: string; k?: string; p?: LogParams }[]) {
  if (!entries.length) return;
  const ins = getDb().prepare('INSERT INTO audit_log (project_id, at, by, text, k, p) VALUES (?, ?, ?, ?, ?, ?)');
  for (const e of entries) ins.run(projectId, e.at, e.by, e.text, e.k ?? null, e.p ? JSON.stringify(e.p) : null);
}
/* 一次动作之后:把项目动态(p.log)里这次新加的条目写进 audit_log,返回写了几条。
   mark = 动作之前 markLog(p.log) 记下的。不能用「动态变长了几条」来算 —— 满 200 条以后长度不再变,会一条都不记(lib/logDiff.ts)。 */
export function auditNew(projectId: string, p: { log?: Project['log'] }, mark: LogMark): number {
  const added = newLogEntries(p.log, mark as LogMark<NonNullable<Project['log']>[number]>);
  appendAudit(projectId, added);
  return added.length;
}
/* AV-016 · 自动保存的日志要合并:同一人、同一页(同一个 key + 参数)10 分钟内的连续草稿
   只记一条 —— 上一条就是它的话,把那条的时间挪到现在,不再新增一行 */
const MERGE_MS = 10 * 60 * 1000;
export function appendAuditMerged(projectId: string, e: { at: number; by: string; text: string; k: string; p?: LogParams },
  /* 同一页但参数会变的(01 改了哪几项):给出怎么把上一条和这一条合成一条 */
  combine?: (prev: LogParams | undefined) => { text: string; p: LogParams }) {
  const d = getDb();
  const p = e.p ? JSON.stringify(e.p) : null;
  /* 看的是「这个人」在这个项目上的上一条:两个人同时在改时,别人的日志夹在中间也不打断合并(复查 #68) */
  const last = d.prepare('SELECT id, at, by, k, p FROM audit_log WHERE project_id = ? AND by = ? ORDER BY at DESC, id DESC LIMIT 1')
    .get(projectId, e.by) as { id: number; at: number; by: string; k: string | null; p: string | null } | undefined;
  if (last && last.k === e.k && (combine || last.p === p) && e.at - last.at < MERGE_MS) {
    if (combine) {
      const c = combine(last.p ? JSON.parse(last.p) as LogParams : undefined);
      d.prepare('UPDATE audit_log SET at = ?, text = ?, p = ? WHERE id = ?').run(e.at, c.text, JSON.stringify(c.p), last.id);
    } else d.prepare('UPDATE audit_log SET at = ? WHERE id = ?').run(e.at, last.id);
    return;
  }
  appendAudit(projectId, [e]);
}
/* AV-017 步骤条 / 工作台的「最近更新」:这个项目最后一条 AV 日志,一次查到 */
export function lastAvAudit(projectId: string): { at: number; by: string; text: string; k?: string; p?: LogParams } | null {
  const r = getDb().prepare("SELECT at, by, text, k, p FROM audit_log WHERE project_id = ? AND k LIKE 'av.%' ORDER BY at DESC, id DESC LIMIT 1")
    .get(projectId) as { at: number; by: string; text: string; k: string; p: string | null } | undefined;
  return r ? { at: r.at, by: r.by, text: r.text, k: r.k, ...(r.p ? { p: JSON.parse(r.p) as LogParams } : {}) } : null;
}
export function listAudit(projectId: string, limit = 1000) {
  const rows = getDb()
    .prepare('SELECT at, by, text, k, p FROM audit_log WHERE project_id = ? ORDER BY at DESC LIMIT ?')
    .all(projectId, limit) as { at: number; by: string; text: string; k: string | null; p: string | null }[];
  /* 老行的 k / p 是 NULL —— 显示时就退回 text,和写它们的时候一模一样 */
  return rows.map((r) => ({
    at: r.at, by: r.by, text: r.text,
    ...(r.k ? { k: r.k } : {}),
    ...(r.p ? { p: JSON.parse(r.p) as LogParams } : {}),
  }));
}

/* ---- editable production templates (override built-ins; new projects only) ---- */
export function getTemplateOverride(svc: string): Template | null {
  const row = getDb().prepare('SELECT data FROM templates WHERE svc = ?').get(svc) as { data: string } | undefined;
  if (!row) return null;
  try { return JSON.parse(row.data) as Template; } catch { return null; }
}
export function getEffectiveTemplate(svc: string): Template {
  return getTemplateOverride(svc) || getBuiltinTemplate(svc);
}
export function saveTemplateOverride(svc: string, tpl: Template, by: string) {
  if (!SVC[svc]) throw new Error('unknown service');
  getDb()
    .prepare('INSERT INTO templates (svc, data, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(svc) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(svc, JSON.stringify(tpl), Date.now(), by);
}
export function resetTemplateOverride(svc: string) {
  getDb().prepare('DELETE FROM templates WHERE svc = ?').run(svc);
}
export function listTemplateOverrides(): { svc: string; updated_at: number; updated_by: string }[] {
  return getDb().prepare('SELECT svc, updated_at, updated_by FROM templates').all() as { svc: string; updated_at: number; updated_by: string }[];
}

/* ---- user editing (PD/BD); renames propagate to project ownership &
        assignments because matching is by name ---- */
export function updateUser(
  id: number,
  fields: { name?: string; email?: string; position?: string; role?: Role; pointCap?: number },
): User | undefined {
  const u = getUserById(id);
  if (!u) return undefined;
  const name = fields.name !== undefined ? fields.name : u.name;
  const email = fields.email !== undefined ? fields.email : u.email;
  const position = fields.position !== undefined ? fields.position : u.position;
  const role = fields.role !== undefined ? fields.role : u.role;
  const pointCap = fields.pointCap !== undefined ? Math.max(0, Math.round(fields.pointCap)) : (u.pointCap || 0);
  getDb()
    .prepare('UPDATE users SET name = ?, email = ?, position = ?, role = ?, point_cap = ? WHERE id = ?')
    .run(name, email, position, role, pointCap, id);
  if (name !== u.name) propagateRename(u.name, name);
  return { ...u, name, email, position, role, pointCap };
}

/* C6: store a compressed avatar dataURL (or clear it with ''). */
export function setUserAvatar(id: number, avatar: string): User | undefined {
  const u = getUserById(id);
  if (!u) return undefined;
  getDb().prepare('UPDATE users SET avatar = ? WHERE id = ?').run(avatar, id);
  return { ...u, avatar: avatar || undefined };
}

/* 改名:项目里按名字记的所有「职责」都跟着改(清单表见 lib/peopleRefs.ts),培训的指派 / 进度也跟着走。
   日志、收料记录这类「当时是谁做的」不改。一个事务里做完,中途出错就全不改。
   REQ-051 补全:以前漏了信息清单负责人、交接给谁、培训。 */
function propagateRename(oldName: string, newName: string) {
  const d = getDb();
  d.transaction(() => {
    for (const p of listProjects()) if (renameInProject(p, oldName, newName) > 0) saveProject(p);
    const paths = d.prepare('SELECT id, assignees FROM training_paths').all() as { id: string; assignees: string }[];
    for (const r of paths) {
      let list: unknown;
      try { list = JSON.parse(r.assignees || '[]'); } catch { continue; }
      if (!Array.isArray(list) || !list.includes(oldName)) continue;
      const next = [...new Set(list.map((n) => (n === oldName ? newName : n)))];
      d.prepare('UPDATE training_paths SET assignees = ? WHERE id = ?').run(JSON.stringify(next), r.id);
    }
    /* 进度按 (path_id, user_name) 唯一:新名字万一已经有一行(同名的人?)就别覆盖 */
    d.prepare('UPDATE OR IGNORE training_progress SET user_name = ? WHERE user_name = ?').run(newName, oldName);
    d.prepare('UPDATE training_attempts SET user_name = ? WHERE user_name = ?').run(newName, oldName);
    /* REQ-062:新培训的记录、能力矩阵、带教关系、课程名单 */
    for (const t of ['tr_tracks', 'tr_placement', 'tr_marks', 'tr_passes', 'skill_levels', 'tr_attend', 'tr_promo', 'kb_reads']) {
      d.prepare(`UPDATE OR IGNORE ${t} SET user = ? WHERE user = ?`).run(newName, oldName);
    }
    d.prepare('UPDATE tr_assess SET user = ? WHERE user = ?').run(newName, oldName);
    d.prepare('UPDATE skill_log SET user = ? WHERE user = ?').run(newName, oldName);
    d.prepare('UPDATE users SET mentor = ? WHERE mentor = ?').run(newName, oldName);
    rename068(d, oldName, newName);   // REQ-068:综合笔试、试用期状态、评审打分、带教人 / 评审人名单
    rename069(d, oldName, newName);   // REQ-069:团队培训的负责人、谁提的要求、新加坡计划里的人
    rename070(d, oldName, newName);   // REQ-070:评分卡、Sales 反馈、季度评估、月度改进项里的名字
    rename074(d, oldName, newName);   // REQ-074:提醒里谁提醒的、发给谁
    rename076(d, oldName, newName);   // REQ-076:周报草稿的负责 PM、谁确认的
    rename080(d, oldName, newName);   // REQ-080:每周带教的记录、随手记、名单、知道了
    rename081(d, oldName, newName);   // REQ-081:动作明细、改动记录、升级申请
    rename106(d, oldName, newName);   // REQ-106:工程师能力矩阵的级别、记录、动作明细、申请
    rename107(d, oldName, newName);   // REQ-107:工程师成长路径的定级、方向、每一步的记录
    rename108(d, oldName, newName);   // REQ-108:勾选表改动记录里的名字
    rename082(d, oldName, newName);   // REQ-082:抽题记录、情境卡的修改人
    rename087(d, oldName, newName);   // REQ-087:额外培训内容的本人、谁加的、谁完成的、每次打分的人
    rename091(d, oldName, newName);   // REQ-091:开模块、过关检查、算满足的记录
    rename092(d, oldName, newName);   // REQ-092:个人计划的本人、谁建的 / 定稿 / 结束、每一项和每条改动记录的人
    rename093(d, oldName, newName);   // REQ-093:摸底成绩、案例题作答(本人、谁打的分)、跳过记录、在职测评
    rename095(d, oldName, newName);   // REQ-095:管理行为评分(本人、谁打的)、补训项(本人、谁评的 / 确认 / 关掉)、提醒、评分人名单
    rename100(d, oldName, newName);   // REQ-100:「已打分」看过的记录
    rename101(d, oldName, newName);   // REQ-101:团队培训负责人升级记录里的名字
    rename097(d, oldName, newName);   // REQ-097:提醒重读(发给谁、谁改的)
    rename098(d, oldName, newName);   // REQ-098:建议补训(谁、谁点的)、改进项多出来的(谁、谁选的)
    const cr = d.prepare("SELECT value FROM tr_config WHERE key = 'courses'").get() as { value: string } | undefined;
    if (cr && cr.value.includes(JSON.stringify(oldName))) {
      try {
        const cs = JSON.parse(cr.value) as { participants?: string[] }[];
        for (const c of cs) if (Array.isArray(c.participants)) c.participants = [...new Set(c.participants.map((n) => (n === oldName ? newName : n)))];
        d.prepare("UPDATE tr_config SET value = ? WHERE key = 'courses'").run(JSON.stringify(cs));
      } catch { /* 课程名单坏了就不动 */ }
    }
  })();
}

/* ===== REQ-051 删除用户:先转交,再删 =====
   · 项目职责(PM / 工程师 / 编辑授权 / 服务包负责人 / 待接收的交接)→ to.projects
   · 没完成的排期任务 → to.tasks;没确认的信息清单项 → to.checklist
   · 已完成 / 已确认的、日志、收料记录:保留原名,显示「(已删除)」
   · 账号行不删,打上 deleted_at(同时停用)—— 登录、会话、指派下拉都认这个
   一个事务:转交和删除要么都成,要么都不成。 */
export function deleteUserWithHandover(id: number, to: { projects: string; tasks: string; checklist: string }, by: string):
  { projects: number; tasks: number; checklist: number; touched: number } | undefined {
  const u = getUserById(id);
  if (!u || u.deletedAt) return undefined;
  const d = getDb();
  const total = { projects: 0, tasks: 0, checklist: 0, touched: 0 };
  d.transaction(() => {
    const now = Date.now();
    for (const p of listProjects()) {
      const c = handOverWork(p, u.name, to);
      if (!c.projects && !c.tasks && !c.checklist) continue;
      const got = [c.projects && to.projects, c.tasks && to.tasks, c.checklist && to.checklist].filter(Boolean) as string[];
      const params = { from: u.name, who: [...new Set(got)].join('、'), n: c.projects + c.tasks + c.checklist };
      const e = { at: now, by, text: logZh('user.handover', params), k: 'user.handover', p: params };
      p.log = p.log || [];
      p.log.unshift(e);
      if (p.log.length > 200) p.log.length = 200;
      saveProject(p);
      appendAudit(p.id, [e]);
      total.projects += c.projects; total.tasks += c.tasks; total.checklist += c.checklist; total.touched++;
    }
    d.prepare('UPDATE users SET deleted_at = ?, disabled = 1 WHERE id = ?').run(now, id);
    closeUserSessions(d, id, 'disabled', now);   // REQ-060
    appendAdminLog(by, 'user.delete', { name: u.name, toP: to.projects, toT: to.tasks, toC: to.checklist, n: total.touched });
  })();
  return total;
}

/* ===== REQ-051 管理日志(不属于某个项目的操作) ===== */
export function appendAdminLog(by: string, k: string, p?: LogParams) {
  getDb().prepare('INSERT INTO admin_log (at, by, text, k, p) VALUES (?, ?, ?, ?, ?)')
    .run(Date.now(), by, logZh(k, p), k, p ? JSON.stringify(p) : null);
}
export function listAdminLog(limit = 200): { at: number; by: string; text: string; k?: string; p?: LogParams }[] {
  const rows = getDb().prepare('SELECT at, by, text, k, p FROM admin_log ORDER BY at DESC, id DESC LIMIT ?')
    .all(limit) as { at: number; by: string; text: string; k: string | null; p: string | null }[];
  return rows.map((r) => ({ at: r.at, by: r.by, text: r.text, ...(r.k ? { k: r.k } : {}), ...(r.p ? { p: JSON.parse(r.p) as LogParams } : {}) }));
}

/* ===== REQ-051 权限表:存在 meta 表 perm.table =====
   没存过 = 默认值(= 现在代码的规则)。读出来一律过 sanitize:旧版本、手改、缺格都夹回 [下限, 上限]。
   服务端一次请求里会问很多遍,缓存 2 秒;保存时立刻失效。 */
const PERM_KEY = 'perm.table';
let permCache: { at: number; t: PermTable } | null = null;
export function getPermTable(): PermTable {
  if (permCache && Date.now() - permCache.at < 2000) return permCache.t;
  const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(PERM_KEY) as { value: string } | undefined;
  let t = defaultPermTable();
  if (row) { try { t = sanitizePermTable(JSON.parse(row.value)); } catch { /* 坏了就当默认 */ } }
  permCache = { at: Date.now(), t };
  return t;
}
/* 保存并记日志(每格一条);返回改了几格 */
export function savePermTable(raw: unknown, by: string): { table: PermTable; changed: number } {
  const before = getPermTable();
  const next = sanitizePermTable(raw);
  const diff = permDiff(before, next);
  if (!diff.length) return { table: before, changed: 0 };
  const d = getDb();
  d.transaction(() => {
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(PERM_KEY, JSON.stringify(next));
    for (const c of diff) appendAdminLog(by, 'perm.change', { role: c.role, mod: c.module, lvFrom: c.from, lvTo: c.to });
  })();
  permCache = { at: Date.now(), t: next };
  return { table: next, changed: diff.length };
}
setServerPermSource(getPermTable);

/* ===== REQ-053 · 每种业务的 Job Record 格式(硬件 = 登记表 / 软件 = 4 栏)=====
   默认值在 lib/jobFormat.ts;PD / BD 在「登记表管理」里改过的存 meta(job.formats),只存和默认不一样的。
   改格式只是换显示方式,pk.record 和 4 栏行两种数据都不动。 */
const JOB_FMT_KEY = 'job.formats';
let jobFmtCache: { at: number; m: JobFormatMap } | null = null;
export function getJobFormats(): JobFormatMap {
  if (jobFmtCache && Date.now() - jobFmtCache.at < 2000) return jobFmtCache.m;
  const row = getDb().prepare('SELECT value FROM meta WHERE key = ?').get(JOB_FMT_KEY) as { value: string } | undefined;
  let m: JobFormatMap = {};
  if (row) { try { m = cleanJobFormats(JSON.parse(row.value), (k) => !!SVC[k]); } catch { /* 坏了就当默认 */ } }
  jobFmtCache = { at: Date.now(), m };
  return m;
}
export function setJobFormat(svc: string, format: JobFormat, by: string): JobFormatMap {
  const before = getJobFormats();
  const from = formatOf(svc, before);
  const next = cleanJobFormats({ ...before, [svc]: format }, (k) => !!SVC[k]);
  if (from === format) return before;
  const d = getDb();
  d.transaction(() => {
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(JOB_FMT_KEY, JSON.stringify(next));
    appendAdminLog(by, 'job.format', { svc, fmtFrom: from, fmtTo: format });
  })();
  jobFmtCache = { at: Date.now(), m: next };
  return next;
}
setServerJobFormatSource(getJobFormats);

/* ---- default accounts so the system is usable out of the box ---- */
function seedIfEmpty(d: Database.Database) {
  const count = (d.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  if (count > 0) return;
  /* On real deployments the default accounts must change their password on
     first login; on the throwaway demo (Vercel) skip that friction. */
  const force = process.env.VERCEL || process.env.AUDAX_DEMO === '1' ? 0 : 1;
  const seed = d.prepare('INSERT INTO users (username, password_hash, name, role, must_change_pw, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const defaults: [string, string, string, Role][] = [
    ['pd', 'audax123', '总监 PD', 'director'],
    ['bd', 'audax123', 'BD', 'bd'],
    ['sales', 'audax123', '销售 Sales', 'sales'],
  ];
  for (const [username, pw, name, role] of defaults) {
    seed.run(username, hashPassword(pw), name, role, force, Date.now());
  }
}
