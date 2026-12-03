/* ===== REQ-076 回退:周报草稿 / 两周没有进展 =====
   什么时候用:REQ-076 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-076 只加了一张表 weekly_drafts(每周的草稿和确认记录)和 app_settings 里 2 行(rules076 = 生成时间 / PD 从周几起看到未确认 / 几天没有进展;
   req076Since = 上线时间)。PM 确认过的周报写在项目的 p.update 里(字段和原来一样)—— 回退**不动** p.update,退回旧代码照旧显示。
   项目日志里多出的「已联系客户」「确认了本周周报」两种记录也留着(旧代码显示当时写好的中文那句)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req076-rollback-<时间>.db,把草稿和确认记录、设置写进报告(data\migrations\076-weekly-rollback-<时间>.md)
              和一份 JSON,然后**删掉 weekly_drafts 表和这 2 行设置**(需求文档 §2.9)。项目、别的表不动。
   用法:pm2 stop audax → scripts\req076-rollback.bat [--apply] → 退代码 → 启动。 */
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
const KEYS = ['rules076', 'req076Since'];
const FIELD: Record<string, string> = { done: '本周完成', nextNodes: '接下来两周的节点', risks: '风险', clientPending: '等客户的', needDirector: '需要 PD 定的', budget: '预算 / 报价' };
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const when = (ms: number | null) => { if (!ms) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const parse = (s: string | null) => { try { return s ? JSON.parse(s) : null; } catch { return s; } };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  type Row = { id: number; project_id: string; week: string; pm: string; draft: string; generated_at: number; confirmed_at: number | null; confirmed_by: string | null; final: string | null; changed: string };
  const rows = has('weekly_drafts') ? (d.prepare('SELECT * FROM weekly_drafts ORDER BY week, project_id').all() as Row[]) : [];
  const sets = has('app_settings') ? (d.prepare(`SELECT key, value FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).all(...KEYS) as { key: string; value: string }[]) : [];
  const names = new Map<string, string>();
  if (has('projects')) for (const r of d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[]) { try { names.set(r.id, JSON.parse(r.data).name || r.id); } catch { names.set(r.id, r.id); } }
  const confirmed = rows.filter((r) => r.confirmed_at);
  const lines = [
    `- 表 weekly_drafts:${has('weekly_drafts') ? `${rows.length} 份草稿(确认过 ${confirmed.length} 份,${new Set(rows.map((r) => r.week)).size} 周)` : '没有这张表'}${has('weekly_drafts') ? (apply ? ' → 删表(内容在 JSON 里)' : ' → --apply 时删表') : ''}`,
    `- 设置(app_settings ${KEYS.join(' / ')}):${sets.length ? sets.map((x) => x.key).join('、') : '都没有'}${sets.length ? (apply ? ' → 删除(内容在 JSON 里)' : ' → --apply 时删除') : ''}`,
    '- 项目里确认过的周报(p.update)、项目日志:不动',
  ];
  console.log(`REQ-076 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req076-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req076-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `076-weekly-rollback-${stamp}.md`);
  const json = path.join(out, `076-weekly-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({
    settings: Object.fromEntries(sets.map((x) => [x.key, parse(x.value)])),
    drafts: rows.map((r) => ({ ...r, draft: parse(r.draft), final: parse(r.final), changed: parse(r.changed) })),
  }, null, 2), 'utf8');
  d.transaction(() => {
    if (has('weekly_drafts')) d.exec('DROP TABLE weekly_drafts');
    if (has('app_settings')) d.prepare(`DELETE FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).run(...KEYS);
  })();
  d.close();
  fs.writeFileSync(report, [
    '# REQ-076 周报草稿 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '退回旧代码以后:没有周报草稿和「确认周报」待办、没有「两周没有进展」提示,「周报未更新」回到按最后一次修改算;PM 确认过的周报内容照旧在向上汇报里。',
    '重新上线 REQ-076 时表会自动重建,本周草稿重新生成;要恢复规则,在「规则设置 → 周报与进展」里重新存一次。', '',
    '## 确认记录', '',
    confirmed.length ? '| 项目 | 周 | 负责 PM | 谁确认的 | 什么时候 | 改了哪几栏 |\n|---|---|---|---|---|---|\n' + confirmed.map((r) => `| ${cell(names.get(r.project_id) || r.project_id)} | ${r.week} | ${cell(r.pm)} | ${cell(r.confirmed_by)} | ${when(r.confirmed_at)} | ${cell(((parse(r.changed) as string[]) || []).map((f) => FIELD[f] || f).join('、') || '没改')} |`).join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
