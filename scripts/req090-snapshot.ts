/* ===== REQ-090 – 099 · 升级前后对一遍:每个人的关卡状态、级别、出关考核、KPI 数字 =====
   总览 §4:「升级前后每个人的关卡状态、级别、KPI 数字完全一样」。这个脚本把这些数导出来,两次导出的结果逐项比。
   **只读**:先把数据库在线备份到系统临时目录,在那份副本上算;正式的 data\audax.db 一个字节都不写。不用停平台。
   算法就是平台自己的(PD 打开「培训管理」和「KPI 看板」拿到的数),所以「用哪个版本的代码跑」= 「按哪个版本的规则算」。

   用法:
     scripts\req090-snapshot.bat                    导出一份 → data\migrations\090-snapshot-<时间>.json
     scripts\req090-snapshot.bat --like <旧.json>   导出一份,按旧那份的时间点算(「第几周」「超过几天」才比得了),然后直接和它比
     scripts\req090-snapshot.bat --compare A B      只比两份已经导出的
   建议的做法(每上线一批做一次):更新前跑一次 → 更新(scripts\update.bat)→ 再跑一次,带 --like <更新前那份>。
   结果「完全一样」才算通过;有不一样的会一行一行列出来(谁、哪一项、之前 → 之后)。

   REQ-105(职位分两条线)起:职位级别在工程师线上的人不进 PM 的 KPI,他们的晋级条件也换成工程师线的 —— 这是预期的变化。
   REQ-107(工程师的成长路径)起:工程师线上的人新人期走工程师路径(关 E0 – E3、转正),PM 的关卡和出关考核对他们不再算
   (库里 PM 路径上的记录一条没删)—— 这也是预期的变化。
   所以对比分两类列:
     ① 工程师线的人:KPI 那一行没有了、晋级条件变了、PM 的关卡和出关考核不再算 —— 单独列出来,标「预期」,不算不一样;
     ② 其余的(PM 线的人、没选职位级别的人的任何一项;工程师线的人的业务级别、带教人、新人期开始日期)—— 必须完全一样。
   另外列出因此变了的汇总数(之前 → 之后):KPI 看板行数、团队质量分平均值(只算账号角色是 PM、算得出质量分的人)。 */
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

type Snap = { at: string; now: number; db: string; people: Record<string, unknown>; kpi: Record<string, unknown>; quarter: string;
  eng?: string[];                    // REQ-105 起:职位级别在工程师线上的人(旧版本导出的没有这一项)
  roles?: Record<string, string> };  // REQ-105 起:每个账号的角色(算团队平均值要用;升级不改账号角色,所以之前那份没有时用之后那份的)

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
/* 团队质量分平均值:和平台「团队培训规划」顶上那个数同一个算法 —— 账号角色是 PM、算得出质量分的人,四舍五入 */
function teamAvg(s: Snap, roles: Record<string, string>): number | null {
  const xs = Object.entries(s.kpi).filter(([n, r]) => roles[n] === 'pm' && (r as { total: number | null }).total != null).map(([, r]) => (r as { total: number }).total);
  return xs.length ? Math.round(xs.reduce((x, y) => x + y, 0) / xs.length) : null;
}
function report(a: Snap, b: Snap, an: string, bn: string): number {
  const all = compare(a, b);
  /* REQ-105:工程师线的人 —— KPI 那一行、晋级条件的变化是预期的,单独列 */
  const eng = [...new Set([...(a.eng || []), ...(b.eng || [])])].sort();
  /* REQ-107:工程师线的人 —— PM 的关卡(stages)、出关考核(exit)不再算,也是预期的 */
  const pmPath = (n: string, line: string) => line.startsWith(`people › ${n} › stages`) || line.startsWith(`people › ${n} › exit`);
  const expected = (line: string) => eng.some((n) => line.startsWith(`kpi › ${n} › `) || line.startsWith(`kpi › ${n}:`) || line.startsWith(`people › ${n} › promo`) || pmPath(n, line));
  const engDiff = all.filter(expected), diff = all.filter((l) => !expected(l));
  console.log(`之前:${an}(${a.at})`);
  console.log(`之后:${bn}(${b.at})`);
  if (a.now !== b.now) console.log('注意:两份不是按同一个时间点算的,「第几周」「超过几天」「本季度」可能因为日子不同而不一样。用 --like <之前那份> 重新导出再比。');
  console.log(`人数:${Object.keys(a.people).length} → ${Object.keys(b.people).length};KPI 行数:${Object.keys(a.kpi).length} → ${Object.keys(b.kpi).length}`);
  if (eng.length) {
    console.log('');
    console.log(`① 工程师线的人(职位级别在工程师线上,${eng.length} 人:${eng.join('、')})—— 不进 PM 的 KPI、晋级条件换成工程师线的、新人期走工程师路径(PM 的关卡和出关考核不再算),属于预期:`);
    for (const n of eng) {
      const mine = engDiff.filter((l) => l.startsWith(`kpi › ${n} › `) || l.startsWith(`kpi › ${n}:`) || l.startsWith(`people › ${n} › `));
      const had = n in a.kpi, has = n in b.kpi;
      const path = mine.filter((l) => pmPath(n, l)).length;
      console.log(`  ${n}:KPI 那一行 ${had ? '有' : '没有'} → ${has ? '有' : '没有'}${had && !has ? '(从 PM 的 KPI 里消失;库里的 KPI 记录没有删)' : ''};晋级条件变了 ${mine.filter((l) => l.startsWith(`people › ${n} › promo`)).length} 处;PM 的关卡和出关考核变了 ${path} 处${path ? '(换到工程师路径;PM 路径上的记录没有删)' : ''}`);
    }
    if (args.includes('--verbose')) engDiff.forEach((l) => console.log(`    ${l}`));
    else if (engDiff.length) console.log(`  (一共 ${engDiff.length} 处;加 --verbose 逐项列出)`);
    /* 因此变了的汇总数 */
    const roles = b.roles || a.roles || null;
    console.log('  汇总数(之前 → 之后):');
    console.log(`    KPI 看板行数:${Object.keys(a.kpi).length} → ${Object.keys(b.kpi).length}`);
    if (roles) {
      const x = teamAvg(a, roles), y = teamAvg(b, roles);
      const gone = eng.filter((n) => roles[n] === 'pm' && n in a.kpi && !(n in b.kpi));
      console.log(`    团队质量分平均值(账号角色是 PM、算得出质量分的人):${x ?? '—'} → ${y ?? '—'}${x === y ? '(没变)' : gone.length ? `(少算了 ${gone.join('、')})` : ''}`);
    } else console.log('    团队质量分平均值:这两份快照里没有账号角色,算不了(用新版脚本重新导出「之后」那份)');
    console.log('');
    console.log('② 其余的(PM 线的人、没选职位级别的人;工程师线的人的业务级别、带教人、新人期开始日期):');
  }
  if (!diff.length) { console.log(eng.length ? '结果:完全一样 ✓(工程师线的人的变化见 ①,属于预期)' : '结果:完全一样 ✓'); return 0; }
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
  /* REQ-105:谁在工程师线上(只看职位级别)、每个账号的角色 */
  const { engNames } = await import('../src/server/trainStore.ts');
  const eng = [...engNames(d)].sort();
  const roles = Object.fromEntries((d.prepare('SELECT name, role FROM users WHERE COALESCE(deleted_at, 0) = 0 ORDER BY id').all() as { name: string; role: string }[]).map((u) => [u.name, u.role]));
  try { d.close(); } catch { /* ignore */ }
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* 临时目录删不掉不要紧 */ }
  return { at: new Date().toISOString(), now, db: src, people, kpi, quarter: kb.quarter, eng, roles };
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
  console.log(`培训名单 ${Object.keys(snap.people).length} 人;KPI ${Object.keys(snap.kpi).length} 行(${snap.quarter});工程师线 ${snap.eng?.length || 0} 人${snap.eng?.length ? `(${snap.eng.join('、')})` : ''}。没有改数据库。`);
  if (base) { console.log(''); process.exit(report(base, snap, like!, file)); }
  console.log('更新之后再跑一次:scripts\\req090-snapshot.bat --like "<这份文件>"');
}
main().catch((e) => { console.error(e); process.exit(1); });
