/* ===== REQ-090 – 099 · 升级前后对一遍:每个人的关卡状态、级别、出关考核、KPI 数字 =====
   总览 §4:「升级前后每个人的关卡状态、级别、KPI 数字完全一样」。这个脚本把这些数导出来,两次导出的结果逐项比。
   **只读**:先把数据库在线备份到系统临时目录,在那份副本上算;正式的 data\audax.db 一个字节都不写。不用停平台。
   算法就是平台自己的(PD 打开「培训管理」和「KPI 看板」拿到的数),所以「用哪个版本的代码跑」= 「按哪个版本的规则算」。

   用法:
     scripts\req090-snapshot.bat                    导出一份 → data\migrations\090-snapshot-<时间>.json
     scripts\req090-snapshot.bat --like <旧.json>   导出一份,按旧那份的时间点算(「第几周」「超过几天」才比得了),然后直接和它比
     scripts\req090-snapshot.bat --compare A B      只比两份已经导出的
   建议的做法(每上线一批做一次):更新前跑一次 → 更新(scripts\update.bat)→ 再跑一次,带 --like <更新前那份>。
   结果「完全一样」才算通过;有不一样的会一行一行列出来(谁、哪一项、之前 → 之后)。 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');
const pad = (n: number) => String(n).padStart(2, '0');
const t0 = new Date();
const stamp = `${t0.getFullYear()}${pad(t0.getMonth() + 1)}${pad(t0.getDate())}-${pad(t0.getHours())}${pad(t0.getMinutes())}${pad(t0.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const flag = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args.slice(i + 1).filter((a) => !a.startsWith('--')) : null; };

type Snap = { at: string; now: number; db: string; people: Record<string, unknown>; kpi: Record<string, unknown>; quarter: string };

/* 把两份快照摊平成「路径 → 值」再比 */
function flat(v: unknown, pre: string, out: Map<string, string>) {
  if (v && typeof v === 'object') {
    const ks = Array.isArray(v) ? v.map((_, i) => String(i)) : Object.keys(v as object).sort();
    if (!ks.length) out.set(pre, Array.isArray(v) ? '[]' : '{}');
    for (const k of ks) flat((v as Record<string, unknown>)[k], pre ? `${pre} › ${k}` : k, out);
  } else out.set(pre, JSON.stringify(v ?? null));
}
function compare(a: Snap, b: Snap): string[] {
  const fa = new Map<string, string>(), fb = new Map<string, string>();
  flat({ people: a.people, kpi: a.kpi, quarter: a.quarter }, '', fa);
  flat({ people: b.people, kpi: b.kpi, quarter: b.quarter }, '', fb);
  const out: string[] = [];
  for (const k of [...new Set([...fa.keys(), ...fb.keys()])].sort()) {
    const x = fa.get(k), y = fb.get(k);
    if (x !== y) out.push(`${k}:${x ?? '(没有)'} → ${y ?? '(没有)'}`);
  }
  return out;
}
function report(a: Snap, b: Snap, an: string, bn: string): number {
  const diff = compare(a, b);
  console.log(`之前:${an}(${a.at})`);
  console.log(`之后:${bn}(${b.at})`);
  if (a.now !== b.now) console.log('注意:两份不是按同一个时间点算的,「第几周」「超过几天」「本季度」可能因为日子不同而不一样。用 --like <之前那份> 重新导出再比。');
  console.log(`人数:${Object.keys(a.people).length} → ${Object.keys(b.people).length};KPI 行数:${Object.keys(a.kpi).length} → ${Object.keys(b.kpi).length}`);
  if (!diff.length) { console.log('结果:完全一样 ✓'); return 0; }
  console.log(`结果:有 ${diff.length} 处不一样 ✗`);
  diff.slice(0, 400).forEach((l) => console.log(`  ${l}`));
  if (diff.length > 400) console.log(`  …… 还有 ${diff.length - 400} 处`);
  return 1;
}
const readSnap = (f: string): Snap => JSON.parse(fs.readFileSync(f, 'utf8')) as Snap;

async function take(now: number): Promise<Snap> {
  const src = path.join(DATA, 'audax.db');
  if (!fs.existsSync(src)) { console.error(`找不到数据库:${src}`); process.exit(1); }
  /* 在线备份到临时目录,之后只动副本 */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audax-snap-'));
  const ro = new Database(src, { readonly: true });
  await ro.backup(path.join(tmp, 'audax.db'));
  ro.close();
  process.env.AUDAX_DATA_DIR = tmp;
  process.env.AUDAX_NO_BACKUP = '1';
  (globalThis as { require?: unknown }).require = (id: string) => {
    if (id === './demo') return { shouldSeedDemo: () => false, seedDemo: () => undefined };
    throw new Error(`unexpected require ${id}`);
  };
  const { getDb } = await import('../src/server/db.ts');
  const { bundle } = await import('../src/server/train062.ts');
  const { bundle070 } = await import('../src/server/kpi070.ts');
  const d = getDb();
  const pd = d.prepare("SELECT name, role FROM users WHERE role IN ('director', 'bd') AND COALESCE(disabled, 0) = 0 AND COALESCE(deleted_at, 0) = 0 ORDER BY role = 'director' DESC, id LIMIT 1").get() as { name: string; role: 'director' | 'bd' } | undefined;
  if (!pd) { console.error('库里没有能用的 PD / BD 账号,算不了。'); process.exit(1); }
  /* 培训:PD 看到的每个人的关卡、级别、出关考核 */
  type Step = { key: string; state: string };
  type Stage = { key: string; status: string; passedAt: number | null; exemptBy: string; due: number | null; overdueDays: number; steps: Step[]; gate: Step[] };
  type View = { user: string; mentor: string; noviceStart: number | null; novice: boolean; selected: string[]; levels: Record<string, number>; stages: Stage[]; noviceDone: boolean; assistCount: number; independentCount: number;
    exit?: { status: string; week: number; weeks: number; due: number | null; overdueDays: number; extendedTo: number | null; aware: number; unlocked: boolean; allPassed: boolean; checks: { id: string; met: boolean; got: number; need: number }[];
      modules: { id: string; state: string }[]; exam: { state: string }; caseItem: { state: string }; retro: { state: string } } };
  const tb = bundle(pd, now) as unknown as { mine: View | null; people: View[]; matrix: { name: string; pmLevel: string; mentor: string; levels: Record<string, number>; promoState: string; promo: { id: string; items: { id?: string; key?: string; met?: boolean; ok?: boolean }[] } | null; exit: unknown }[] | null };
  const people: Record<string, unknown> = {};
  const steps = (xs: Step[]) => Object.fromEntries(xs.map((s) => [s.key, s.state]));
  for (const v of [...(tb.mine ? [tb.mine] : []), ...tb.people]) {
    people[v.user] = {
      mentor: v.mentor, noviceStart: v.noviceStart, novice: v.novice, selected: [...v.selected].sort(), levels: v.levels,
      noviceDone: v.noviceDone, assistCount: v.assistCount, independentCount: v.independentCount,
      stages: Object.fromEntries(v.stages.map((s) => [s.key, { status: s.status, passedAt: s.passedAt, exemptBy: s.exemptBy, due: s.due, overdueDays: s.overdueDays, steps: steps(s.steps), gate: steps(s.gate) }])),
      exit: v.exit ? {
        status: v.exit.status, week: v.exit.week, weeks: v.exit.weeks, due: v.exit.due, overdueDays: v.exit.overdueDays, extendedTo: v.exit.extendedTo, aware: v.exit.aware,
        unlocked: v.exit.unlocked, allPassed: v.exit.allPassed, checks: Object.fromEntries(v.exit.checks.map((c) => [c.id, c.met])),
        exam: v.exit.exam.state, case: v.exit.caseItem.state, retro: v.exit.retro.state,
      } : null,
    };
  }
  /* 能力矩阵里的每个人(不在走路径的人也在这里):职位级别、各业务级别、晋级条件每一条满足没有 */
  for (const m of tb.matrix || []) {
    const cur = (people[m.name] || {}) as Record<string, unknown>;
    people[m.name] = { ...cur, pmLevel: m.pmLevel, mentor: m.mentor, levels: m.levels, promoState: m.promoState, promo: m.promo ? { id: m.promo.id, items: m.promo.items } : null, matrixExit: m.exit };
  }
  /* KPI:本季度(按 now)每一行的积分、区间、质量分 5 项、总分、建议、晋级三条件 */
  type Row = { name: string; level: string; novice: boolean; total: number | null; scores: Record<string, number | null>; quarter: { label: string; points: number; band: unknown; lo: number | null; hi: number | null }; promo: unknown; suggest: string | null; review?: { result: string } | null };
  const kb = bundle070(d, pd, { now }) as unknown as { rows: Row[]; quarter: string };
  const kpi: Record<string, unknown> = {};
  for (const r of kb.rows) kpi[r.name] = { level: r.level, novice: r.novice, total: r.total, scores: r.scores, quarter: r.quarter, promo: r.promo, suggest: r.suggest, review: r.review?.result ?? null };
  try { d.close(); } catch { /* ignore */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 临时目录删不掉不要紧 */ }
  return { at: new Date().toISOString(), now, db: src, people, kpi, quarter: kb.quarter };
}

async function main() {
  const cmp = flag('--compare');
  if (cmp) {
    if (cmp.length < 2) { console.error('用法:--compare <之前.json> <之后.json>'); process.exit(2); }
    process.exit(report(readSnap(cmp[0]), readSnap(cmp[1]), cmp[0], cmp[1]));
  }
  const like = flag('--like')?.[0];
  const base = like ? readSnap(like) : null;
  const snap = await take(base ? base.now : Date.now());
  const outDir = flag('--out')?.[0] || path.join(DATA, 'migrations');
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `090-snapshot-${stamp}.json`);
  fs.writeFileSync(file, JSON.stringify(snap, null, 1));
  console.log(`已导出:${file}`);
  console.log(`培训名单 ${Object.keys(snap.people).length} 人;KPI ${Object.keys(snap.kpi).length} 行(${snap.quarter})。没有改数据库。`);
  if (base) { console.log(''); process.exit(report(base, snap, like!, file)); }
  console.log('更新之后再跑一次:scripts\\req090-snapshot.bat --like "<这份文件>"');
}
main().catch((e) => { console.error(e); process.exit(1); });
