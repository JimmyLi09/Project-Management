/* ===== REQ-074 回退:「等我处理」/「等别人 · 我可以代办」/ 提醒 =====
   什么时候用:REQ-074 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-074 只加了一张表 nudges(PD / BD 点的「提醒」)和 app_settings 里一行 rules074(等几天标红;PD / BD 保存过才有),
   原来的表一个字没改,所以只退代码也能照常跑(旧代码不读这两样)。
   退回旧代码以后:总览又是原来的「需要我处理(工作流)」(PD / BD 能做的步骤都列),没有「等别人 · 我可以代办」,
   我的待办里没有「PD / BD 的提醒」;其他功能不受影响。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req074-rollback-<时间>.db,把提醒和设置写进报告(data\migrations\074-queue-rollback-<时间>.md)
              和一份 JSON,然后**删掉 nudges 表和 rules074 这一行**(需求文档 §2.6 定的;内容在 JSON 里)。别的表不动。
   用法:pm2 stop audax → scripts\req074-rollback.bat [--apply] → 退代码 → 启动。 */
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
const STEP: Record<string, string> = { handover: '发起交接', accept: '接受交接', submit: '提交完成包', verify: 'Sales 核对', invoice: '开具发票', payment: '更新收款状态' };
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const when = (ms: number) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const parse = (s: string) => { try { return JSON.parse(s); } catch { return s; } };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const rows = has('nudges') ? (d.prepare('SELECT * FROM nudges ORDER BY at, id').all() as { id: number; project_id: string; step: string; targets: string; by: string; at: number; expires_at: number }[]) : [];
  const rule = has('app_settings') ? (d.prepare("SELECT value FROM app_settings WHERE key = 'rules074'").get() as { value: string } | undefined) : undefined;
  const names = new Map<string, string>();
  if (has('projects')) for (const r of d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[]) { try { names.set(r.id, JSON.parse(r.data).name || r.id); } catch { names.set(r.id, r.id); } }
  const live = rows.filter((r) => r.expires_at > Date.now());
  const lines = [
    `- 表 nudges:${has('nudges') ? `${rows.length} 条提醒(其中 ${live.length} 条还没过 7 天)` : '没有这张表'}${has('nudges') ? (apply ? ' → 删表(内容在 JSON 里)' : ' → --apply 时删表') : ''}`,
    `- 设置(app_settings rules074):${rule ? `等 ${(parse(rule.value) as { lateDays?: number }).lateDays ?? '?'} 天标红` : '没改过(用出厂值 7 天)'}${rule ? (apply ? ' → 删除(内容在 JSON 里)' : ' → --apply 时删除') : ''}`,
    '- 其他表:不动',
  ];
  console.log(`REQ-074 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req074-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req074-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `074-queue-rollback-${stamp}.md`);
  const json = path.join(out, `074-queue-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ settings: rule ? { rules074: parse(rule.value) } : {}, nudges: rows.map((r) => ({ ...r, targets: parse(r.targets) })) }, null, 2), 'utf8');
  d.transaction(() => {
    if (has('nudges')) d.exec('DROP TABLE nudges');
    if (has('app_settings')) d.prepare("DELETE FROM app_settings WHERE key = 'rules074'").run();
  })();
  d.close();
  fs.writeFileSync(report, [
    '# REQ-074 等我处理 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '退回旧代码以后:总览又是原来的「需要我处理(工作流)」,没有「等别人 · 我可以代办」,我的待办里没有「PD / BD 的提醒」;其他功能不受影响。',
    '重新上线 REQ-074 时 nudges 表会自动重建(空表);要恢复「等几天标红」,在「规则设置 → 等我处理」里重新存一次。', '',
    '## 提醒', '',
    rows.length ? '| 项目 | 步骤 | 发给 | 谁提醒的 | 时间 |\n|---|---|---|---|---|\n' + rows.map((r) => `| ${cell(names.get(r.project_id) || r.project_id)} | ${STEP[r.step] || r.step} | ${cell([].concat(parse(r.targets) as never).join('、'))} | ${cell(r.by)} | ${when(r.at)} |`).join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
