/* ===== REQ-069 回退:团队培训规划(深圳制作团队 / 新加坡 PM 团队)=====
   什么时候用:REQ-069 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-069 只加了 4 张新表和 app_settings 里 2 行,原来的表一个字没改,所以只退代码也能照常跑。新写的东西(旧代码都不认识、不读):
     - 新表:tp_requests(要求)、tp_plans(计划,含谁参加了)、tp_feedback(每月反馈)、tp_briefings(每季度向 WB 讲过的记录)
     - app_settings:rules069(两块的负责人、深圳的组、回复和反馈的期限、目标;PD / BD 保存过才有)、req069Since(上线时间)
   退回旧代码以后:侧栏没有「团队培训规划」,总览没有「培训要求未回复 / 培训反馈未交」,负责人的待办里没有这几条;其他功能不受影响。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req069-rollback-<时间>.db,把要求、计划、反馈、设置写进报告(data\migrations\069-teamtrain-rollback-<时间>.md)和一份 JSON。**数据不动**。
     --apply --strip:另外删掉 app_settings 的 rules069 / req069Since(内容在 JSON 里)。4 张新表和里面的记录都留着(旧代码不读;重新上线后接着用)。
                     注意:删了 req069Since,重新上线时「上线时间」会重新记成那一天(之前的月份不再要求交反馈)。
   用法:pm2 stop audax → scripts\req069-rollback.bat [--apply [--strip]] → 退代码 → 启动。 */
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
const strip = apply && args.includes('--strip');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const KEYS = ['rules069', 'req069Since'];
const BLOCK: Record<string, string> = { sz: '深圳制作团队', sg: '新加坡 PM 团队' };
const REQ: Record<string, string> = { open: '待回复', planned: '已排进计划', done: '已完成', withdrawn: '已撤回' };
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const dayOf = (ms: number | null) => { if (!ms) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parse = (s: string) => { try { return JSON.parse(s); } catch { return s; } };
const list = (s: string) => { const v = parse(s); return Array.isArray(v) ? v.map((x) => (x === '*' ? '全员' : String(x))).join('、') : ''; };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const all = <T,>(sql: string, ...p: unknown[]): T[] => d.prepare(sql).all(...p) as T[];
  const reqs = has('tp_requests') ? all<{ id: number; block: string; by: string; content: string; at: number; status: string; reply: string; replied_by: string; replied_at: number | null; plan_id: number | null }>('SELECT * FROM tp_requests ORDER BY at, id') : [];
  const plans = has('tp_plans') ? all<{ id: number; block: string; month: string; week: number; content: string; audience: string; note: string; status: string; done_at: number | null; attended: string; request_id: number | null; by: string; at: number; deleted_at: number | null }>('SELECT * FROM tp_plans ORDER BY block, month, week, id') : [];
  const fbs = has('tp_feedback') ? all<{ block: string; month: string; did: string; effect: string; issues: string; next: string; by: string; at: number }>('SELECT * FROM tp_feedback ORDER BY block, month') : [];
  const briefs = has('tp_briefings') ? all<{ block: string; quarter: string; at: number; by: string }>('SELECT * FROM tp_briefings ORDER BY quarter, block') : [];
  const sets = has('app_settings') ? all<{ key: string; value: string }>(`SELECT key, value FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`, ...KEYS) : [];
  const rules = sets.find((x) => x.key === 'rules069');
  const since = Number(sets.find((x) => x.key === 'req069Since')?.value) || null;
  const owners = rules ? ((parse(rules.value) as { owners?: Record<string, string> }).owners || {}) : {};
  const live = plans.filter((p) => !p.deleted_at);
  const lines = [
    `- 要求:${reqs.length} 条(待回复 ${reqs.filter((r) => r.status === 'open').length}、已排进计划 ${reqs.filter((r) => r.status === 'planned').length}、已完成 ${reqs.filter((r) => r.status === 'done').length}、已撤回 ${reqs.filter((r) => r.status === 'withdrawn').length})→ 留着(旧代码不读)`,
    `- 计划:${live.length} 场(已完成 ${live.filter((p) => p.status === 'done').length});另有删掉的 ${plans.length - live.length} 场 → 留着(旧代码不读)`,
    `- 每月反馈:${fbs.length} 份;每季度向 WB 讲过的记录:${briefs.length} 条 → 留着(旧代码不读)`,
    `- 设置(app_settings rules069):${rules ? `深圳负责人 ${owners.sz || '没指定'}、新加坡负责人 ${owners.sg || '没指定'}` : '没改过(用出厂值,负责人还没指定)'}${rules ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着(旧代码不读)') : ''}`,
    `- 上线时间(app_settings req069Since):${dayOf(since)}${since ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着') : ''}`,
  ];
  console.log(`REQ-069 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req069-rollback.bat --apply(要连设置一起去掉加 --strip)');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req069-rollback-${stamp}.db`);
  await d.backup(backup);
  if (strip && has('app_settings')) d.prepare(`DELETE FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).run(...KEYS);
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `069-teamtrain-rollback-${stamp}.md`);
  const json = path.join(out, `069-teamtrain-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({
    settings: Object.fromEntries(sets.map((x) => [x.key, parse(x.value)])),
    requests: reqs,
    plans: plans.map((p) => ({ ...p, audience: parse(p.audience), attended: parse(p.attended) })),
    feedback: fbs, briefings: briefs,
  }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-069 团队培训规划 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '退回旧代码以后:侧栏没有「团队培训规划」,总览没有「培训要求未回复 / 培训反馈未交」,负责人的待办里没有这几条;其他功能不受影响。',
    strip ? '设置已删;重新上线后要恢复,把上面 JSON 里 settings 的两项按 key 放回 app_settings(rules069 是 JSON 文本,req069Since 是毫秒时间)。要求、计划、反馈没有动。'
      : '设置留着:旧代码不读也不改它们,重新上线后接着用。', '',
    '## 要求', '',
    reqs.length ? '| 哪一块 | 谁提的 | 日期 | 要求 | 状态 | 回复 | 谁回复 |\n|---|---|---|---|---|---|---|\n' + reqs.map((r) => `| ${BLOCK[r.block] || r.block} | ${cell(r.by)} | ${dayOf(r.at)} | ${cell(r.content)} | ${REQ[r.status] || r.status} | ${cell(r.reply) || '—'} | ${cell(r.replied_by) || '—'} |`).join('\n') : '(没有)', '',
    '## 计划', '',
    live.length ? '| 哪一块 | 时间 | 内容 | 对象 | 状态 | 参加的 |\n|---|---|---|---|---|---|\n' + live.map((p) => `| ${BLOCK[p.block] || p.block} | ${p.month}${p.week ? ` 第 ${p.week} 周` : ''} | ${cell(p.content)} | ${cell(list(p.audience))}${p.note ? `(${cell(p.note)})` : ''} | ${p.status === 'done' ? `已完成 ${dayOf(p.done_at)}` : '未开始'} | ${cell(list(p.attended)) || '—'} |`).join('\n') : '(没有)', '',
    '## 每月反馈', '',
    fbs.length ? '| 哪一块 | 月份 | 做了什么 | 效果 | 问题 | 下月计划 | 谁交的 | 日期 |\n|---|---|---|---|---|---|---|---|\n' + fbs.map((f) => `| ${BLOCK[f.block] || f.block} | ${f.month} | ${cell(f.did)} | ${cell(f.effect)} | ${cell(f.issues)} | ${cell(f.next)} | ${cell(f.by)} | ${dayOf(f.at)} |`).join('\n') : '(没有)', '',
    '## 每季度向 WB 讲过的记录', '',
    briefs.length ? '| 哪一块 | 季度 | 谁 | 日期 |\n|---|---|---|---|\n' + briefs.map((b) => `| ${BLOCK[b.block] || b.block} | ${b.quarter} | ${cell(b.by)} | ${dayOf(b.at)} |`).join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
