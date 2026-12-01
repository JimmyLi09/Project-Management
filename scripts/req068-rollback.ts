/* ===== REQ-068 回退:全业务轮岗、必修模块、出关考核 =====
   什么时候用:REQ-068 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-068 只加了 4 张表,REQ-062 的表和配置一个字没改,所以只退代码也能照常跑。新写的东西(旧代码都不认识、不读):
     - 新表:tr_exam(综合笔试每一次)、tr_panel(案例评审各自的打分)、tr_probation(试用期状态)、tr_probation_log
     - tr_config 多 4 行(PD / BD 保存过才有):rot(关 2 全业务轮岗的定义)、modules、exit、assessors
     - tr_quiz 多 1 行 exit.G(通用规则题库);导入的 7 份业务题库存在原来的关 2 小测验里(旧代码照常当小测验用)
     - tr_assess 里多的几种记录:mod.<id>(必修模块)、exit.exam / exit.case / exit.retro、<业务>.s2.site(现场任务)
   要注意的(报告里列出来):
     - 旧代码的关 2 是「所选业务 + 测验 + 讲解」:只在轮岗里学过的业务(不是主业务)旧页面上不显示,但已经升到的级别(了解)留在能力矩阵里;
     - 已转正的人:PM 级别(Project Coordinator)留着;旧代码没有「已转正」,仍然按「所选业务都到可协助 + 1 个可独立」显示新人期;
     - 带教人名单、评审人名单旧代码不认(回到 PD / BD、Senior PM / PM Director 都能当带教人)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req068-rollback-<时间>.db,把上面这些写进报告(data\migrations\068-exit-rollback-<时间>.md)和一份 JSON。**数据不动**。
     --apply --strip:另外删掉 tr_config 的 rot / modules / exit / assessors 和 tr_quiz 的 exit.G(内容在 JSON 里)。
                     考核记录、试用期状态、4 张新表都留着(旧代码不读;重新上线后接着用)。
   用法:pm2 stop audax → scripts\req068-rollback.bat [--apply [--strip]] → 退代码 → 启动。 */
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
const CFG_KEYS = ['rot', 'modules', 'exit', 'assessors'];
const G_KEY = 'exit.G';
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const dayOf = (ms: number | null) => { if (!ms) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const STATUS: Record<string, string> = { confirmed: '已转正', ended: '试用结束', extended: '延长' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const all = <T,>(sql: string, ...p: unknown[]): T[] => d.prepare(sql).all(...p) as T[];
  const prob = has('tr_probation') ? all<{ user: string; status: string; at: number; by: string; until: number | null; note: string }>('SELECT * FROM tr_probation ORDER BY at') : [];
  const probLog = has('tr_probation_log') ? all<Record<string, unknown>>('SELECT * FROM tr_probation_log ORDER BY at, id') : [];
  const exams = has('tr_exam') ? all<{ id: number; user: string; started_at: number; done_at: number | null; score: number | null; passed: number | null; late: number; total: number }>('SELECT id, user, started_at, done_at, score, passed, late, total FROM tr_exam ORDER BY started_at') : [];
  const panel = has('tr_panel') ? all<Record<string, unknown>>('SELECT * FROM tr_panel ORDER BY at') : [];
  const assess = has('tr_assess') ? all<{ id: number; user: string; key: string; kind: string; status: string; score: number | null; at: number; done_by: string }>(
    "SELECT id, user, key, kind, status, score, at, done_by FROM tr_assess WHERE key LIKE 'mod.%' OR key LIKE 'exit.%' OR key LIKE '%.s2.site' ORDER BY at, id") : [];
  const cfg = has('tr_config') ? all<{ key: string; value: string; updated_at: number; updated_by: string }>(`SELECT * FROM tr_config WHERE key IN (${CFG_KEYS.map(() => '?').join(',')})`, ...CFG_KEYS) : [];
  const gBank = has('tr_quiz') ? (d.prepare('SELECT key, questions, pass_score, updated_at, updated_by FROM tr_quiz WHERE key = ?').get(G_KEY) as { key: string; questions: string; updated_by: string } | undefined) : undefined;
  const gN = gBank ? (JSON.parse(gBank.questions || '[]') as unknown[]).length : 0;
  /* 只在轮岗里过关的业务:有 <业务>.s2 的过关记录,但这个业务不在这个人开的路径(tr_tracks)里 */
  const rotOnly = has('tr_passes') && has('tr_tracks') ? all<{ user: string; key: string; at: number }>(
    "SELECT p.user, p.key, p.at FROM tr_passes p WHERE p.key LIKE '%.s2' AND NOT EXISTS (SELECT 1 FROM tr_tracks t WHERE t.user = p.user AND t.biz = substr(p.key, 1, length(p.key) - 3)) ORDER BY p.user, p.key") : [];
  const confirmed = prob.filter((p) => p.status === 'confirmed');
  const lines = [
    `- 试用期状态:${prob.length} 人(已转正 ${confirmed.length}、试用结束 ${prob.filter((p) => p.status === 'ended').length}、延长中 ${prob.filter((p) => p.status === 'extended').length})→ 留着(旧代码不读)`,
    `- 综合笔试:${exams.length} 次;案例评审打分:${panel.length} 条;必修模块 / 出关考核 / 现场任务的记录:${assess.length} 条 → 留着(旧代码不读)`,
    `- 只在全业务轮岗里过关的业务:${rotOnly.length} 条(旧页面不显示这些业务的关 2,已经升到的级别留在能力矩阵里)`,
    `- 设置(tr_config):${cfg.length ? cfg.map((c) => c.key).join('、') : '没改过(用出厂值)'}${cfg.length ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着(旧代码不读)') : ''}`,
    `- 通用规则题库(tr_quiz ${G_KEY}):${gN} 题${gN ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着(旧代码不读)') : ''};7 份业务题库在原来的关 2 小测验里,不动`,
  ];
  console.log(`REQ-068 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req068-rollback.bat --apply(要连设置和通用题库一起去掉加 --strip)');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req068-rollback-${stamp}.db`);
  await d.backup(backup);
  if (strip) {
    d.transaction(() => {
      if (has('tr_config')) d.prepare(`DELETE FROM tr_config WHERE key IN (${CFG_KEYS.map(() => '?').join(',')})`).run(...CFG_KEYS);
      if (has('tr_quiz')) d.prepare('DELETE FROM tr_quiz WHERE key = ?').run(G_KEY);
    })();
  }
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `068-exit-rollback-${stamp}.md`);
  const json = path.join(out, `068-exit-rollback-${stamp}.json`);
  const parse = (s: string) => { try { return JSON.parse(s); } catch { return s; } };
  fs.writeFileSync(json, JSON.stringify({
    config: Object.fromEntries(cfg.map((c) => [c.key, { value: parse(c.value), updated_at: c.updated_at, updated_by: c.updated_by }])),
    gBank: gBank ? { ...gBank, questions: parse(gBank.questions) } : null,
    probation: prob, probationLog: probLog, exams, panel, assess, rotationOnly: rotOnly,
  }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-068 全业务轮岗 / 必修模块 / 出关考核 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '退回旧代码以后:关 2 又变回「所选业务 + 测验 + 讲解」(已经过了关 2 的照旧算过);没有必修模块和出关考核;带教人、评审人名单不起作用。',
    strip ? '设置和通用题库已删;重新上线后要恢复,用上面的 JSON(config 按 key 放回 tr_config,gBank 放回 tr_quiz)。考核记录、试用期状态没有动。'
      : '设置和题库留着:旧代码不读也不改它们,重新上线后接着用。', '',
    '## 试用期状态', '',
    prob.length ? '| 人 | 状态 | 日期 | 谁 | 延长到 | 说明 |\n|---|---|---|---|---|---|\n' + prob.map((p) => `| ${cell(p.user)} | ${STATUS[p.status] || p.status} | ${dayOf(p.at)} | ${cell(p.by)} | ${dayOf(p.until)} | ${cell(p.note)} |`).join('\n') : '(没有)', '',
    '## 综合笔试', '',
    exams.length ? '| 人 | 日期 | 成绩 | 结果 |\n|---|---|---|---|\n' + exams.map((e) => `| ${cell(e.user)} | ${dayOf(e.started_at)} | ${e.score ?? '—'} | ${e.done_at == null ? '没交卷' : e.passed ? '通过' : e.late ? '超时' : '未通过'} |`).join('\n') : '(没有)', '',
    '## 必修模块 / 综合案例演练 / 实战复盘 / 现场任务', '',
    assess.length ? '| 人 | 项目 | 结果 | 日期 | 谁评 |\n|---|---|---|---|---|\n' + assess.map((a) => `| ${cell(a.user)} | ${a.key} | ${a.status} | ${dayOf(a.at)} | ${cell(a.done_by)} |`).join('\n') : '(没有)', '',
    '## 只在全业务轮岗里过关的业务(旧页面不显示)', '',
    rotOnly.length ? '| 人 | 关 | 日期 |\n|---|---|---|\n' + rotOnly.map((r) => `| ${cell(r.user)} | ${r.key} | ${dayOf(r.at)} |`).join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
