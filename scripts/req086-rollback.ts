/* ===== REQ-086 回退:7 个以外加的培训业务 =====
   什么时候用:REQ-086 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-086 没有加表、没有加字段,只多了这些数据(都按新业务的 key 存,key 是 x + 5 位字母数字,和原来 7 个业务不会混):
     ① tr_config 里 key = 'bizx' 的一行(新业务的名字、停用、它们自己的路径);
     ② 原来的表里,业务 = 新业务的行:skill_levels / skill_log(级别和升级记录)、tr_tracks(开的路径)、
        tr_assess / tr_marks / tr_passes(学习、评估、过关记录,key 以「<业务>.」开头)、tr_quiz / tr_quiz_bak(题库和它的上传备份)、
        skill_acts / skill_act_log / skill_reqs(REQ-081 的动作明细和升级申请);
     ③ 晋级条件(tr_config 的 promo)的矩阵条件里可能选了新业务。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req086-rollback-<时间>.db,把要删的行原样写进 JSON(data\migrations\086-train-biz-rollback-<时间>.json)
              和一份报告(.md),然后:删掉 ② 里这些行和 ① 这一行;③ 里把新业务从条件里拿掉(拿掉后没有业务的那条条件删掉,「至少几个」不超过剩下的个数)。
     不动:原来 7 个业务的路径、级别、题库、记录;知识库(「读资料」选的文档还在知识库里,谁打开过也还在)。
   用法:pm2 stop audax → scripts\req086-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const parse = <T,>(s: string | undefined, fb: T): T => { try { return s ? (JSON.parse(s) as T) : fb; } catch { return fb; } };
const SEVEN = ['persp', 'anim', 'model', 'digital', 'saleskit', 'led', 'control'];
const isX = (k: unknown): k is string => typeof k === 'string' && /^x[0-9a-z]{5}$/.test(k) && !SEVEN.includes(k);

type XRow = { key: string; zh?: string; en?: string; off?: boolean };
type Promo = { id?: string; from: string; to: string; matrix?: { bizs: string[]; level: number; need: number }[]; [k: string]: unknown };
/* 按业务列存的表(biz 列)和按 key 前缀存的表(key 列) */
const BY_BIZ = ['skill_levels', 'skill_log', 'tr_tracks', 'skill_acts', 'skill_act_log', 'skill_reqs'];
const BY_KEY = ['tr_assess', 'tr_marks', 'tr_passes', 'tr_quiz', 'tr_quiz_bak'];

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const cfgRow = (key: string) => (has('tr_config') ? (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(key) as { value: string } | undefined) : undefined);

  /* ① 新业务 */
  const xRow = cfgRow('bizx');
  const list = parse<XRow[]>(xRow?.value, []).filter((x) => x && isX(x.key));
  const keys = list.map((x) => x.key);
  const nameOf = (k: string) => { const x = list.find((y) => y.key === k); return x ? `${x.zh || k}${x.en && x.en !== x.zh ? ` / ${x.en}` : ''}` : k; };

  /* ② 各表里属于新业务的行 */
  const rows: Record<string, Record<string, unknown>[]> = {};
  for (const t of BY_BIZ) if (has(t)) rows[t] = keys.length ? d.prepare(`SELECT * FROM ${t} WHERE biz IN (${keys.map(() => '?').join(',')})`).all(...keys) as Record<string, unknown>[] : [];
  for (const t of BY_KEY) if (has(t)) rows[t] = keys.flatMap((k) => d.prepare(`SELECT * FROM ${t} WHERE key LIKE ?`).all(`${k}.%`) as Record<string, unknown>[]);
  const count = (t: string) => rows[t]?.length || 0;
  const people = new Set([...(rows.skill_levels || []), ...(rows.tr_tracks || [])].map((r) => String(r.user)));
  const quizN = (rows.tr_quiz || []).reduce((a, r) => a + parse<unknown[]>(String(r.questions), []).length, 0);

  /* ③ 晋级条件 */
  const promoRow = cfgRow('promo');
  const promo = parse<Promo[]>(promoRow?.value, []);
  const promoNext: Promo[] = promo.map((p) => {
    if (!Array.isArray(p.matrix) || !p.matrix.some((r) => (r.bizs || []).some((b) => keys.includes(b)))) return p;
    return { ...p, matrix: p.matrix.map((r) => { const bizs = (r.bizs || []).filter((b) => !keys.includes(b)); return { ...r, bizs, need: Math.max(1, Math.min(bizs.length || 1, r.need)) }; }).filter((r) => r.bizs.length) };
  });
  const promoTouched = promo.filter((p, i) => JSON.stringify(p) !== JSON.stringify(promoNext[i]));

  const lines = [
    `- 新加的业务(tr_config.bizx):${xRow ? `${list.length} 个(${list.map((x) => `${nameOf(x.key)}${x.off ? ' · 已停用' : ''}`).join('、') || '无'})` : '没有这一行(REQ-086 没上过线,或者已经回退过)'}`,
    `- 有级别或开了路径的人:${people.size} 人(${[...people].join('、') || '无'})`,
    `- ${apply ? '已删' : '要删'}的行:${[...BY_BIZ, ...BY_KEY].filter((t) => has(t)).map((t) => `${t} ${count(t)}`).join(',')}(题库里一共 ${quizN} 题)`,
    `- 晋级条件里用到新业务的:${promoTouched.length} 条${promoTouched.length ? `(${promoTouched.map((p) => `${p.from} → ${p.to}`).join('、')})—— ${apply ? '已' : '要'}把新业务从条件里拿掉` : ''}`,
    '- 不动:原来 7 个业务的路径、级别、题库、记录;知识库的文档和谁打开过',
  ];
  console.log(`REQ-086 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req086-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req086-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `086-train-biz-rollback-${stamp}.md`);
  const json = path.join(out, `086-train-biz-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), bizx: parse(xRow?.value, null), rows, promoBefore: promo, promoAfter: promoNext }, null, 1));
  const lvRows = (rows.skill_levels || []) as { user: string; biz: string; level: number }[];
  const md = [
    `# REQ-086 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 删掉的行原样全文(JSON):${json}`, '', ...lines, '',
    '## 新加的业务', '',
    '| 业务 | key | 状态 |', '|---|---|---|',
    ...list.map((x) => `| ${cell(nameOf(x.key))} | ${x.key} | ${x.off ? '已停用' : '在用'} |`),
    ...(list.length ? [] : ['| (没有) | | |']), '',
    '## 删掉的级别(重新上线后要的话照这张表在能力矩阵里调回去)', '',
    '| 姓名 | 业务 | 级别 |', '|---|---|---|',
    ...lvRows.map((r) => `| ${cell(r.user)} | ${cell(nameOf(r.biz))} | ${r.level} |`),
    ...(lvRows.length ? [] : ['| (没有) | | |']), '',
  ].join('\n');
  fs.writeFileSync(report, md);

  d.transaction(() => {
    for (const t of BY_BIZ) if (has(t) && keys.length) d.prepare(`DELETE FROM ${t} WHERE biz IN (${keys.map(() => '?').join(',')})`).run(...keys);
    for (const t of BY_KEY) if (has(t)) for (const k of keys) d.prepare(`DELETE FROM ${t} WHERE key LIKE ?`).run(`${k}.%`);
    if (xRow) d.prepare("DELETE FROM tr_config WHERE key = 'bizx'").run();
    if (promoRow && promoTouched.length) d.prepare("UPDATE tr_config SET value = ?, updated_at = ?, updated_by = ? WHERE key = 'promo'").run(JSON.stringify(promoNext), Date.now(), 'REQ-086 回退');
  })();
  d.close();
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
