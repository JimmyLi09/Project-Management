/* ===== REQ-105 · 升级时一次性:职位分两条线(PM 线 / 工程师线) =====
   JM 12-27 / 12-31:Engineer 和 PM 完全分开;工程师线三级 Junior Engineer → Engineer → Senior Engineer。
   只动培训配置(tr_config)里的 3 行,别的表一行不碰;不改任何人的职位级别、账号角色、带教人:
   · positions:每个职位补上「线」(原来的 4 个和 PD / BD 自己加的 = PM 线,engineer = 工程师线);加 2 个职位;Engineer 的下一级设成 Senior Engineer;
   · promo:给工程师线上「有下一级、还没有晋级条件」的职位各加一条出厂的晋级条件(附录 B);已有的一条不动;
   · posinfo:只有「沿用了 PD / BD 之前自己加的同名职位」时才写(把附录 A 的 4 段说明预填给那个职位;它已经有自己的说明就不写)。
   改之前这 3 行原来的值整行存进 meta(mig.req105.prev),改了什么记在 mig.req105.lines,报告写到 data/migrations;只跑一次。
   回退:scripts/req105-rollback(有人在用新加的职位时停下、列出是谁,不硬删)。
   只用传进来的库(不 import db.ts)。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import { ENGINEER, JR_ENGINEER, SR_ENGINEER, lineLabel, lineOfPos, normPositions, upgrade105, type Position, type Upgrade105 } from '@/lib/pos085';
import { DEFAULT_POS_TEXT, normPosStore, type PosText } from '@/lib/ladder094';
import { DEFAULT_PROMO, ENG_PROMO_105, type Promo } from '@/lib/train';

type Db = Database.Database;
export const MIG_105 = 'mig.req105.lines';
export const MIG_105_PREV = 'mig.req105.prev';
const ROWS = ['positions', 'promo', 'posinfo'] as const;
type RowKey = typeof ROWS[number];
export type Prev105 = Record<RowKey, string | null>;

export interface EngPerson { name: string; role: string; level: string; disabled: boolean }
export interface Mig105 {
  at: number;
  added: string[];                         // 新加的职位(key)
  reused: Upgrade105['reused'];            // 沿用的同名职位
  nextChanged: Upgrade105['nextChanged'];  // 「下一级」被改了的
  engineerMissing: boolean;
  promoAdded: string[];                    // 新加的晋级条件(id)
  promoRowCreated: boolean;                // 升级前库里没有 promo 这一行(用的是出厂值)
  posinfoAdded: Record<string, PosText>;   // 预填了 4 段说明的职位(key → 写进去的内容)
  posinfoRowCreated: boolean;
  engPeople: EngPerson[];                  // 升级后职位级别在工程师线上的人
}

const readRow = (d: Db, key: string) => (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
const writeRow = (d: Db, key: string, value: string, now: number) =>
  d.prepare('INSERT INTO tr_config (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by')
    .run(key, value, now, '系统 System');
const parse = <T,>(s: string | null, fb: T): T => { if (s == null) return fb; try { return JSON.parse(s) as T; } catch { return fb; } };
const getMeta = (d: Db, key: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value ?? null;
const stampOf = (now: number) => { const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0'); return `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`; };
const store = (list: Position[], line: boolean) => JSON.stringify(list.map((p) => ({ key: p.key, name: p.name, mentor: p.mentor, next: p.next, ...(line ? { line: p.line } : {}) })));
const hasCol = (d: Db, col: string) => (d.prepare('PRAGMA table_info(users)').all() as { name: string }[]).some((c) => c.name === col);
type URow = { name: string; role: string; pm_level: string; disabled: number; deleted_at: number | null };
const userRows = (d: Db): URow[] => (hasCol(d, 'pm_level')
  ? d.prepare(`SELECT name, role, pm_level, ${hasCol(d, 'disabled') ? 'disabled' : '0 AS disabled'}, ${hasCol(d, 'deleted_at') ? 'deleted_at' : 'NULL AS deleted_at'} FROM users ORDER BY id`).all() as URow[]
  : []);
/* 职位级别在工程师线上的人(已删除的账号不算) */
export function engPeople105(d: Db, list = normPositions(parse<unknown>(readRow(d, 'positions'), null))): EngPerson[] {
  const eng = new Set(list.filter((p) => p.line === 'eng').map((p) => p.key));
  return userRows(d).filter((u) => !u.deleted_at && eng.has(u.pm_level)).map((u) => ({ name: u.name, role: u.role, level: u.pm_level, disabled: !!u.disabled }));
}

/* 给工程师线上「有下一级、还没有晋级条件」的 Junior Engineer / Engineer 各加一条出厂的晋级条件 */
function addPromo(promo: Promo[], list: Position[], jrKey: string, engKey: string): { promo: Promo[]; added: string[] } {
  const out = [...promo], added: string[] = [];
  const ids = new Set(promo.map((p) => p.id));
  const add = (from: string, def: Omit<Promo, 'from' | 'to'>) => {
    const p = list.find((x) => x.key === from);
    if (!p || !p.next || out.some((x) => x.from === from)) return;
    let id = def.id;
    for (let n = 2; ids.has(id); n++) id = `${def.id}-${n}`;
    ids.add(id);
    out.push({ ...JSON.parse(JSON.stringify(def)), id, from, to: p.next });
    added.push(id);
  };
  if (jrKey) add(jrKey, ENG_PROMO_105[0]);
  if (engKey) add(engKey, ENG_PROMO_105[1]);
  return { promo: out, added };
}

const posLabel = (list: { key: string; name: string }[], key: string) => (key ? list.find((p) => p.key === key)?.name || key : '(没有)');
const ROLE_ZH: Record<string, string> = { director: '总监 PD', bd: 'BD', sales: 'Sales', pm: 'PM', member: '成员', viewer: '只读', finance: '财务' };

export function report105(rec: Mig105, before: Position[], after: Position[], prev: Prev105, now: number): string {
  const name = (k: string) => posLabel(after, k) === k ? posLabel(before, k) : posLabel(after, k);
  const pmRole = rec.engPeople.filter((u) => u.role === 'pm');
  return ['# REQ-105 职位分两条线(PM 线 / 工程师线)· 上线报告', '', `时间:${new Date(now).toLocaleString('zh-CN')}`, '',
    'JM 2026-12-27 / 12-31 定:Engineer 和 PM 完全分开;工程师线三级 Junior Engineer → Engineer → Senior Engineer;这次不做工程师 KPI,先从 PM 的 KPI 里拿掉。',
    '升级只动了培训配置里的职位清单、晋级条件(只加)。**没有改任何人的职位级别、账号角色、带教人**;KPI 的记录(季度数字、评分卡、每月改进项)一行没删。', '',
    '## 职位清单', '',
    '| 职位 | 线 | 下一级 | 可当带教人 | 这次 |', '|---|---|---|---|---|',
    ...after.map((p) => `| ${p.name} | ${lineLabel(p.line, 'zh')} | ${p.next ? name(p.next) : '—'} | ${p.mentor ? '是' : '否'} | ${[
      rec.added.includes(p.key) ? '新加' : '',
      rec.reused.some((r) => r.key === p.key) ? `沿用之前自己加的同名职位(原来算${lineLabel(rec.reused.find((r) => r.key === p.key)!.was, 'zh')})` : '',
      ...rec.nextChanged.filter((c) => c.key === p.key).map((c) => `下一级:${posLabel(before, c.from)} → ${c.to ? name(c.to) : '(没有)'}`),
    ].filter(Boolean).join(';') || '只补上「线」'} |`), '',
    ...(rec.engineerMissing ? ['清单里没有 Engineer(之前被删掉了):没有加回来。工程师线上只有这次加的职位,要不要再加 Engineer 由 PD / BD 在「管理职位」里定。', ''] : []),
    ...(rec.nextChanged.some((c) => c.from && before.find((p) => p.key === c.key) && lineOfPos(before.find((p) => p.key === c.from) || { key: '' }) !== after.find((p) => p.key === c.key)?.line)
      ? ['两条线互不相通:「下一级」原来指到另一条线上的,已经按上表改掉。', ''] : []),
    '## 晋级条件', '',
    rec.promoAdded.length ? `给工程师线加了 ${rec.promoAdded.length} 条出厂的晋级条件(附录 B):${rec.promoAdded.join('、')}。原来的晋级条件没有动。` : '没有加晋级条件(工程师线上的职位已经有自己的晋级条件,或者没有下一级)。',
    '「技术方向」和「技术测验」这两种条件现在由 PD / BD 手动确认;晋级条件里没有 KPI 分数;系统只列条件满足没有,不自动晋级。', '',
    ...(Object.keys(rec.posinfoAdded).length ? [`给沿用的职位预填了 4 段说明(附录 A):${Object.keys(rec.posinfoAdded).map(name).join('、')}。`, ''] : []),
    '## 升级后在工程师线上的人', '',
    ...(rec.engPeople.length
      ? ['| 姓名 | 账号角色 | 职位级别 |', '|---|---|---|', ...rec.engPeople.map((u) => `| ${u.name}${u.disabled ? '(已停用)' : ''} | ${ROLE_ZH[u.role] || u.role} | ${name(u.level)} |`), '',
        '这些人从这次升级起:不出现在 PM 的 KPI 看板(项目分值、质量分、季度评估、每月 1 对 1 的名单),不出「建议补训」,不进管理行为「该打分的人」名单,自己的成长档案里没有 KPI 这一块。',
        '他们以前的 KPI 记录都留在库里;把职位级别改回 PM 线上的职位就重新出现,数字和之前一样。账号角色、项目里的权限、排期、周报、交接会议都不受影响。', '',
        '### 哪些汇总数因此变了', '',
        `- KPI 看板列出的人:少了上面 ${rec.engPeople.length} 人里原来列出来的(有项目数据的才会列出来)。`,
        pmRole.length
          ? `- 团队质量分平均值(团队培训规划顶部那个数;只算账号角色是 PM、算得出质量分的人):上面有 ${pmRole.length} 人账号角色是 PM(${pmRole.map((u) => u.name).join('、')}),他们不再算进去,**平均值可能变**。`
          : '- 团队质量分平均值(团队培训规划顶部那个数;只算账号角色是 PM、算得出质量分的人):上面没有人的账号角色是 PM,**平均值不变**。',
        pmRole.length
          ? `- Sales 季度反馈、季度评估、每月 1 对 1 可选的 PM 名单:少了 ${pmRole.map((u) => u.name).join('、')}。`
          : '- Sales 季度反馈、季度评估、每月 1 对 1 可选的 PM 名单:不变(名单只列账号角色是 PM 的人)。',
        '- PM 线上每个人自己的 KPI 数字、排名:算法没有动,数字不变。',
        '', '要看具体数字:升级前、升级后各跑一次 `scripts\\req090-snapshot.bat`(第二次带 `--like <第一次的文件>`),会列出「工程师线的人不再出现在 PM KPI 里」这一类和前后的汇总数。', '']
      : ['没有人。以后 PD / BD 把谁的职位级别选成工程师线上的职位(要二次确认),那个人就不再出现在 PM 的 KPI 里;改回 PM 线就重新出现。', '']),
    '## 留底和回退', '',
    '职位清单、晋级条件、职位说明这 3 行原来的值(也存在数据库 meta 表的 mig.req105.prev 里):', '', '```json', JSON.stringify(prev, null, 1), '```', '',
    '回退:先 `pm2 stop audax`,再跑 `scripts\\req105-rollback.bat`(先看预览),确认后加 `--apply`。新加的职位如果已经有人在用,脚本会停下并列出是谁,不硬删。', ''].join('\n');
}

export function migrate105(d: Db, dataDir: string, now: number): { rec: Mig105; report: string } | null {
  if (getMeta(d, MIG_105)) return null;
  const setMeta = d.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const prev = Object.fromEntries(ROWS.map((k) => [k, readRow(d, k)])) as Prev105;
  const raw = parse<unknown>(prev.positions, null);
  const before = normPositions(raw);
  const up = upgrade105(raw);
  const byKey = (k: string) => (k ? up.list.find((p) => p.key === k) || null : null);
  const jr = byKey(up.jr), sr = byKey(up.sr), eng = byKey(ENGINEER.key);
  /* 晋级条件:库里没有 promo 这一行 = 一直用的出厂值,这次连出厂的 3 条一起存进去(读出来和以前一样) */
  const promo0 = prev.promo == null ? (JSON.parse(JSON.stringify(DEFAULT_PROMO)) as Promo[]) : parse<Promo[]>(prev.promo, []);
  const { promo, added: promoAdded } = Array.isArray(promo0) ? addPromo(promo0, up.list, jr?.key || '', eng?.key || '') : { promo: promo0, added: [] };
  /* 4 段说明:只给「沿用的同名职位」预填(key 不是出厂的那个,按 key 找不到出厂说明);它已经有自己的说明就不写 */
  const info = normPosStore(parse<unknown>(prev.posinfo, {}));
  const posinfoAdded: Record<string, PosText> = {};
  for (const [p, def] of [[jr, JR_ENGINEER], [sr, SR_ENGINEER]] as const) {
    if (p && p.key !== def.key && !info[p.key] && DEFAULT_POS_TEXT[def.key]) posinfoAdded[p.key] = DEFAULT_POS_TEXT[def.key];
  }
  const rec: Mig105 = {
    at: now, added: up.added, reused: up.reused, nextChanged: up.nextChanged, engineerMissing: up.engineerMissing,
    promoAdded, promoRowCreated: prev.promo == null && promoAdded.length > 0,
    posinfoAdded, posinfoRowCreated: prev.posinfo == null && Object.keys(posinfoAdded).length > 0,
    engPeople: engPeople105(d, up.list),
  };
  d.transaction(() => {
    setMeta.run(MIG_105_PREV, JSON.stringify(prev));
    writeRow(d, 'positions', store(up.list, true), now);
    if (promoAdded.length) writeRow(d, 'promo', JSON.stringify(promo), now);
    if (Object.keys(posinfoAdded).length) writeRow(d, 'posinfo', JSON.stringify({ ...info, ...posinfoAdded }), now);
    setMeta.run(MIG_105, JSON.stringify(rec));
  })();
  let report = '';
  try {
    const dir = path.join(dataDir, 'migrations');
    fs.mkdirSync(dir, { recursive: true });
    report = path.join(dir, `105-position-lines-${stampOf(now)}.md`);
    fs.writeFileSync(report, report105(rec, before, up.list, prev, now), 'utf8');
    console.log(`[REQ-105] 职位分两条线:新加 ${up.added.map((k) => posLabel(up.list, k)).join('、') || '(无)'};工程师线上的人 ${rec.engPeople.map((u) => u.name).join('、') || '(无)'}。报告 ${report}`);
  } catch (e) { console.warn('[REQ-105] 升级报告没写成(职位清单已改,不影响使用):', e); }
  return { rec, report };
}

/* 回退(apply = false 只看不写):
   · 新加的职位:有人在用(账号没删除;已停用的也算)→ 停下(blocked),一行不改;没人在用 → 从清单里拿掉;
   · 「下一级」:升级时改过、现在还是升级写的那个值 → 改回原来的;指着被拿掉的职位的 → 清空;
   · 所有职位去掉「线」(旧版本只有一条线);升级后 PD / BD 加的职位、改的名字 / 可当带教人都留着;
   · 晋级条件:升级时加的那几条拿掉;被拿掉的职位自己的那一条也拿掉(旧版本不认不在清单里的职位);别的条目里只有新版本认的 eng 一项去掉;
   · 4 段说明:升级时预填、之后没改过的拿掉;
   · 去掉「已经升级过」的记号(下次启动新版会再升级一次)。 */
export interface Rollback105 {
  ran: boolean;
  rec: Mig105 | null;
  blocked: { key: string; name: string; users: string[] }[];        // 新加的职位还有人在用
  removed: { key: string; name: string }[];                          // 会拿掉的职位
  nextRestored: { key: string; name: string; from: string; to: string }[];   // 下一级:现在 → 回退后
  promoRemoved: { id: string; from: string }[];
  promoEdited: string[];                                              // 升级后被改过的出厂晋级条件(会一起拿掉,内容导出在 JSON 里)
  posinfoRemoved: string[];
  posinfoKept: string[];                                              // 升级后改过的说明:留着
  engNow: EngPerson[];                                                // 现在在工程师线上的人(回退后旧版本会把他们重新算进 PM 的 KPI)
  after: { positions: string | null; promo: string | null; posinfo: string | null };
  now: Prev105;
}
export function rollback105(d: Db, apply: boolean, now = Date.now()): Rollback105 {
  const rec = parse<Mig105 | null>(getMeta(d, MIG_105), null);
  const prev = parse<Prev105 | null>(getMeta(d, MIG_105_PREV), null);
  const cur = Object.fromEntries(ROWS.map((k) => [k, readRow(d, k)])) as Prev105;
  const list = normPositions(parse<unknown>(cur.positions, null));
  const out: Rollback105 = {
    ran: !!rec, rec, blocked: [], removed: [], nextRestored: [], promoRemoved: [], promoEdited: [], posinfoRemoved: [], posinfoKept: [],
    engNow: engPeople105(d, list), after: { ...cur }, now: cur,
  };
  if (!rec) return out;
  const users = userRows(d).filter((u) => !u.deleted_at);
  const gone = new Set<string>();
  for (const k of rec.added) {
    const p = list.find((x) => x.key === k);
    if (!p) continue;   // 升级后 PD / BD 已经自己删掉了
    const using = users.filter((u) => u.pm_level === k).map((u) => (u.disabled ? `${u.name}(已停用)` : u.name));
    if (using.length) out.blocked.push({ key: k, name: p.name, users: using });
    else { gone.add(k); out.removed.push({ key: k, name: p.name }); }
  }
  if (out.blocked.length) { out.removed = []; return out; }
  /* 职位清单 */
  const kept = list.filter((p) => !gone.has(p.key)).map((p) => ({ ...p }));
  for (const p of kept) {
    const ch = rec.nextChanged.find((c) => c.key === p.key);
    const was = p.next;
    if (ch && p.next === ch.to) p.next = ch.from && kept.some((x) => x.key === ch.from) ? ch.from : '';
    else if (p.next && gone.has(p.next)) p.next = '';
    if (p.next !== was) out.nextRestored.push({ key: p.key, name: p.name, from: was, to: p.next });
  }
  /* 升级前库里没有这一行(一直用出厂值)、回退后又正好是出厂值 → 这一行是升级时建的,拿掉(和升级前一模一样);下面两行同理 */
  const hadNo = (k: RowKey) => !!prev && prev[k] == null;
  out.after.positions = cur.positions == null ? null : store(kept, false);
  if (hadNo('positions') && out.after.positions === store(normPositions(null), false)) out.after.positions = null;
  /* 晋级条件 */
  const promo = parse<Promo[]>(cur.promo, []);
  if (cur.promo != null && Array.isArray(promo)) {
    const next: Promo[] = [];
    for (const p of promo) {
      const mine = rec.promoAdded.includes(p.id);
      if (mine || gone.has(p.from)) {
        out.promoRemoved.push({ id: p.id, from: p.from });
        const def = ENG_PROMO_105.find((x) => p.id === x.id || p.id.startsWith(`${x.id}-`));
        const body = (x: Partial<Promo>) => JSON.stringify([x.matrix || [], x.mentees || 0, x.kpi || null, (x.manual || []).map((m) => [m.id, m.zh, m.en]), x.eng ? [x.eng.dirs.map((r) => [r.level, r.need]), x.eng.mentees, x.eng.exam] : null]);
        if (mine && (!def || body(p) !== body(def))) out.promoEdited.push(p.id);
        continue;
      }
      const q = { ...p };
      delete q.eng;
      if (q.to && gone.has(q.to)) q.to = '';
      next.push(q);
    }
    out.after.promo = hadNo('promo') && JSON.stringify(next) === JSON.stringify(DEFAULT_PROMO) ? null : JSON.stringify(next);
  }
  /* 4 段说明 */
  const info = normPosStore(parse<unknown>(cur.posinfo, {}));
  if (cur.posinfo != null) {
    const next = { ...info };
    for (const [k, v] of Object.entries(rec.posinfoAdded || {})) {
      if (!next[k]) continue;
      if (JSON.stringify(next[k]) === JSON.stringify(v)) { delete next[k]; out.posinfoRemoved.push(k); } else out.posinfoKept.push(k);
    }
    out.after.posinfo = hadNo('posinfo') && !Object.keys(next).length ? null : JSON.stringify(next);
  }
  if (!apply) return out;
  d.transaction(() => {
    for (const k of ROWS) {
      const v = out.after[k];
      if (v == null) { if (cur[k] != null) d.prepare('DELETE FROM tr_config WHERE key = ?').run(k); } else if (v !== cur[k]) writeRow(d, k, v, now);
    }
    d.prepare('DELETE FROM meta WHERE key IN (?, ?)').run(MIG_105, MIG_105_PREV);
  })();
  return out;
}
