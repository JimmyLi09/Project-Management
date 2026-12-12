/* ===== REQ-085 回退:职位可以增加 + 添加培训人员 =====
   什么时候用:REQ-085 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-085 没有加表、没有加字段,只多了这些数据:
     ① tr_config 里 key = 'positions' 的一行(职位清单:原来 4 个 + Engineer + PD / BD 自己加的);
     ② users.pm_level 里可能出现新职位的 key(例如 engineer)—— 旧代码只认原来 4 个;
     ③ 晋级条件(tr_config 的 promo)里可能多了「新职位 → 它的下一级」的条目;
     ④ KPI 规则版本(kpi_rules)的 bands 里可能多了新职位的区间。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req085-rollback-<时间>.db,把下面要动的内容写进报告
              (data\migrations\085-positions-rollback-<时间>.md)和一份 JSON(原样全文),然后:
       · 用了新职位的人:职位级别清空(名单在报告里,重新上线后照着选回去);
       · 删掉 positions 这一行(职位清单;原来 4 个是代码里写死的,不受影响);
       · 晋级条件:from 是新职位的条目删掉;原来 4 个职位的条目,下一级被改成了新职位的,改回出厂的下一级(条件留着,报告里列出来请核对);
       · KPI 规则:现在生效的那一版(和定在以后生效的版本)里有新职位区间的,各追加一版去掉这些区间的(别的规则一个字不动;旧版本留着)。
     不动:手动加进培训名单的人(带教人、新人期开始日)、所有培训记录、原来 4 个职位的区间(在「管理职位」里改过的 = 正常的 KPI 规则版本,留着)。
     退了以后回到旧规则:带教人资格 = PD / BD 或 Senior PM / PM Director(PM 角色);「下一级」= Coordinator → PM → Senior PM → PM Director。
   用法:pm2 stop audax → scripts\req085-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const parse = <T,>(s: string | undefined, fb: T): T => { try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; } };

const BUILTIN: Record<string, { name: string; next: string; mentor: boolean }> = {
  coord: { name: 'Project Coordinator', next: 'pm', mentor: false },
  pm: { name: 'PM', next: 'senior', mentor: false },
  senior: { name: 'Senior PM', next: 'director', mentor: true },
  director: { name: 'PM Director', next: '', mentor: true },
};
const isBuiltin = (k: string) => Object.prototype.hasOwnProperty.call(BUILTIN, k);

type Pos = { key: string; name?: string; mentor?: boolean; next?: string };
type Promo = { id?: string; from: string; to: string; [k: string]: unknown };
type RuleRow = { version: number; rules: string; effective_from: string; note: string };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const cfgRow = (key: string) => (has('tr_config') ? (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(key) as { value: string } | undefined) : undefined);

  /* ① 职位清单 */
  const posRow = cfgRow('positions');
  const positions = parse<Pos[]>(posRow?.value, []).filter((p) => p && typeof p.key === 'string');
  const nameOf = (k: string) => positions.find((p) => p.key === k)?.name || BUILTIN[k]?.name || k;
  const custom = positions.filter((p) => !isBuiltin(p.key));
  const builtinChanged = positions.filter((p) => isBuiltin(p.key) && ((p.next ?? BUILTIN[p.key].next) !== BUILTIN[p.key].next || (typeof p.mentor === 'boolean' && p.mentor !== BUILTIN[p.key].mentor)));

  /* ② 用了新职位的人(已删除的账号也清:旧代码不认这个值) */
  const users = (d.prepare("SELECT name, role, position, pm_level, mentor, novice_start, deleted_at FROM users WHERE pm_level <> ''").all() as { name: string; role: string; position: string; pm_level: string; mentor: string; novice_start: number | null; deleted_at: number | null }[])
    .filter((u) => !isBuiltin(u.pm_level));

  /* ③ 晋级条件 */
  const promoRow = cfgRow('promo');
  const promo = parse<Promo[]>(promoRow?.value, []);
  const promoDrop = promo.filter((p) => !isBuiltin(String(p.from)));
  const promoFix = promo.filter((p) => isBuiltin(String(p.from)) && !isBuiltin(String(p.to)));
  const promoNext: Promo[] = promo.filter((p) => isBuiltin(String(p.from)))
    .map((p) => (isBuiltin(String(p.to)) ? p : { ...p, to: BUILTIN[p.from].next }))
    .filter((p) => p.to);   // PM Director 出厂没有下一级:指向新职位的那一条只能删

  /* ④ KPI 规则:今天生效的那一版 + 定在以后生效的版本(挑法和程序里一样:按版本号从小到大,最后一个生效日 <= 今天的) */
  const rules = (has('kpi_rules') ? d.prepare('SELECT version, rules, effective_from, note FROM kpi_rules ORDER BY version ASC').all() : []) as RuleRow[];
  let cur: RuleRow | undefined = rules[0];
  for (const r of rules) if (!r.effective_from || r.effective_from <= today) cur = r;
  const extraKeys = (r: RuleRow | undefined) => Object.keys(parse<{ bands?: Record<string, unknown> }>(r?.rules, {}).bands || {}).filter((k) => !isBuiltin(k));
  const strip = (r: RuleRow) => { const o = parse<{ bands?: Record<string, unknown> }>(r.rules, {}); for (const k of extraKeys(r)) delete o.bands![k]; return JSON.stringify(o); };
  const curExtra = extraKeys(cur);
  const later = rules.filter((r) => r.effective_from > today && r !== cur);
  const laterExtra = later.filter((r) => extraKeys(r).length);
  /* 追加「今天生效」的一版会盖掉定在以后的版本(版本号更大),所以只要追加了,后面的都要原样再存一遍 */
  const writeRules = !!cur && (curExtra.length > 0 || laterExtra.length > 0);

  const lines = [
    `- 职位清单(tr_config.positions):${posRow ? `${positions.length} 个职位,其中新加的 ${custom.length} 个(${custom.map((p) => p.name || p.key).join('、') || '无'})` : '没有这一行(REQ-085 没上过线,或者已经回退过)'}`,
    `- 用了新职位的人:${users.length} 人 —— ${apply ? '职位级别已清空' : '--apply 时职位级别清空'}(名单在下面)`,
    `- 晋级条件:from 是新职位的 ${promoDrop.length} 条${apply ? '已删' : '要删'};下一级指向新职位、要改回出厂下一级的 ${promoFix.length} 条`,
    `- KPI 规则:现在生效的是第 ${cur?.version ?? '—'} 版,里面有新职位的区间 ${curExtra.length} 个(${curExtra.map(nameOf).join('、') || '无'})${writeRules ? `;${apply ? '已' : '要'}追加 ${1 + later.length} 版去掉这些区间的(旧版本留着)` : ';不用动'}`,
    `- 原来 4 个职位里改过「可当带教人 / 下一级」的:${builtinChanged.length} 个(${builtinChanged.map((p) => BUILTIN[p.key].name).join('、') || '无'})—— 退回后按旧代码写死的规则`,
    '- 不动:手动加进培训名单的人(带教人、新人期开始日)、所有培训记录、原来 4 个职位的区间',
  ];
  console.log(`REQ-085 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (users.length) console.log(`  职位级别要清空的人:${users.map((u) => `${u.name}(${nameOf(u.pm_level)})`).join('、')}`);
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req085-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req085-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `085-positions-rollback-${stamp}.md`);
  const json = path.join(out, `085-positions-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({
    at: now.toISOString(), positions, users, promoBefore: promo, promoAfter: promoNext,
    kpiRules: { current: cur?.version ?? null, bandsRemoved: Object.fromEntries([cur, ...later].filter(Boolean).map((r) => [r!.version, Object.fromEntries(extraKeys(r).map((k) => [k, parse<{ bands?: Record<string, unknown> }>(r!.rules, {}).bands![k]]))])) },
  }, null, 1));
  const bandOf = (k: string) => { const b = parse<{ bands?: Record<string, { lo: number; hi: number } | null> }>(cur?.rules, {}).bands?.[k]; return b ? `${b.lo} – ${b.hi}` : '不设'; };
  const md = [
    `# REQ-085 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 原样全文(JSON):${json}`, '', ...lines, '',
    '## 职位清单(回退前)', '',
    '| 职位 | key | 季度积分区间 | 可当带教人 | 下一级 | 是不是新加的 |', '|---|---|---|---|---|---|',
    ...positions.map((p) => `| ${cell(nameOf(p.key))} | ${cell(p.key)} | ${bandOf(p.key)} | ${p.mentor ? '是' : '否'} | ${p.next ? cell(nameOf(p.next)) : '没有'} | ${isBuiltin(p.key) ? '原来的' : '**新加的(已删)**'} |`),
    ...(positions.length ? [] : ['| (没有) | | | | | |']), '',
    '## 职位级别被清空的人(重新上线后照这张表选回去)', '',
    '| 姓名 | 角色 | 原来的职位级别 | 带教人(不动) | 账号状态 |', '|---|---|---|---|---|',
    ...users.map((u) => `| ${cell(u.name)} | ${cell(u.role)} | ${cell(nameOf(u.pm_level))} | ${cell(u.mentor) || '—'} | ${u.deleted_at ? '已删除' : '在用'} |`),
    ...(users.length ? [] : ['| (没有) | | | | |']), '',
    '## 晋级条件', '',
    '| 条目 | 处理 |', '|---|---|',
    ...promoDrop.map((p) => `| ${cell(nameOf(String(p.from)))} → ${cell(nameOf(String(p.to)))} | 已删(全文在 JSON 里) |`),
    ...promoFix.map((p) => `| ${cell(nameOf(String(p.from)))} → ${cell(nameOf(String(p.to)))} | ${BUILTIN[p.from].next ? `下一级改回 ${BUILTIN[BUILTIN[p.from].next].name},条件留着 —— **请 PD / BD 核对这一条的条件还对不对**` : '已删(PM Director 出厂没有下一级)'} |`),
    ...(promoDrop.length + promoFix.length ? [] : ['| (没有要动的) | |']), '',
  ].join('\n');
  fs.writeFileSync(report, md);

  d.transaction(() => {
    const ts = Date.now();
    for (const u of users) d.prepare('UPDATE users SET pm_level = ? WHERE name = ? AND pm_level = ?').run('', u.name, u.pm_level);
    if (posRow) d.prepare("DELETE FROM tr_config WHERE key = 'positions'").run();
    if (promoRow && JSON.stringify(promoNext) !== JSON.stringify(promo)) {
      d.prepare("UPDATE tr_config SET value = ?, updated_at = ?, updated_by = ? WHERE key = 'promo'").run(JSON.stringify(promoNext), ts, 'REQ-085 回退');
    }
    if (writeRules && cur) {
      const ins = d.prepare('INSERT INTO kpi_rules (rules, effective_from, note, created_at, created_by) VALUES (?, ?, ?, ?, ?)');
      ins.run(strip(cur), today, 'REQ-085 回退:去掉新职位的积分区间', ts, 'REQ-085 回退');
      for (const r of later) ins.run(strip(r), r.effective_from, `${r.note ? `${r.note} · ` : ''}REQ-085 回退:去掉新职位的积分区间`.slice(0, 200), ts, 'REQ-085 回退');
    }
  })();
  d.close();
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
