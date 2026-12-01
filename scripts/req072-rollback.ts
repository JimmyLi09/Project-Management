/* ===== REQ-072 回退:知识库「重点注意」板块、邮件模板、项目例子 =====
   什么时候用:REQ-072 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-072 没有加表、没有加列,升级时也不往库里写任何东西。上线后人工产生的新东西只有:
     - 归在板块 W(重点注意)的文档 —— 旧代码不认识 W:这些文档还看得到、读得了,但编辑保存时会被拒(「板块不对」);
     - 文档 anchors 里的 tpl(邮件模板标记)、example(项目例子)—— 旧代码不读;在旧代码里编辑保存那篇文档会把这两项丢掉。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req072-rollback-<时间>.db;把板块 W 的文档改成「只有业务、没有板块」
              (文档本身、正文、附件、版本一个字不动),这样旧代码里可以正常编辑;
              原来哪些文档在 W、哪些带邮件模板标记 / 项目例子,写进报告 data\migrations\072-kb-rollback-<时间>.md 和同名 .json。
     --restore <那个 .json>:重新上线后把这些文档放回板块 W,并把丢了的邮件模板标记 / 项目例子补回去(已有的不覆盖)。
   用法:pm2 stop audax → scripts\req072-rollback.bat [--apply] → 退代码 → 启动。 */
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
const ri = args.indexOf('--restore');
const restoreFile = ri >= 0 ? args[ri + 1] : '';
const DB = args.find((a, i) => !a.startsWith('--') && i !== ri + 1) || path.join(DATA, 'audax.db');

type Row = { id: string; title: string; biz: string | null; sec: string | null; anchors: string };
type Saved = { id: string; title: string; biz: string | null; watch: boolean; tpl?: string; example?: { project: string; note: string } };
const parse = (s: string): { tpl?: string; example?: { project: string; note: string } } & Record<string, unknown> => { try { return JSON.parse(s) || {}; } catch { return {}; } };
const cellText = (s: string) => String(s || '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const write = apply || !!restoreFile;
  const d = new Database(DB, write ? {} : { readonly: true });
  const hasBiz = (d.prepare('PRAGMA table_info(kb_docs)').all() as { name: string }[]).some((c) => c.name === 'sec');
  if (!hasBiz) { console.log('这个库还没有「业务 × 板块」(REQ-061 没上过),没有要回退的。'); d.close(); return; }

  if (restoreFile) {
    if (!fs.existsSync(restoreFile)) { console.error(`找不到文件:${restoreFile}`); process.exit(1); }
    const saved = (JSON.parse(fs.readFileSync(restoreFile, 'utf8')) as { docs: Saved[] }).docs || [];
    const bdir = path.join(DATA, 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const backup = path.join(bdir, `pre-req072-restore-${stamp}.db`);
    await d.backup(backup);
    let nSec = 0, nAnch = 0, gone = 0;
    d.transaction(() => {
      for (const x of saved) {
        const r = d.prepare('SELECT id, title, biz, sec, anchors FROM kb_docs WHERE id = ?').get(x.id) as Row | undefined;
        if (!r) { gone++; continue; }
        /* 只放回还没有重新归板块的;业务被改过的也不动 */
        if (x.watch && !r.sec && r.biz === x.biz) { d.prepare("UPDATE kb_docs SET sec = 'W' WHERE id = ?").run(x.id); nSec++; }
        const a = parse(r.anchors);
        let ch = false;
        if (x.tpl && !a.tpl) { a.tpl = x.tpl; ch = true; }
        if (x.example && !a.example) { a.example = x.example; ch = true; }
        if (ch) { d.prepare('UPDATE kb_docs SET anchors = ? WHERE id = ?').run(JSON.stringify(a), x.id); nAnch++; }
      }
    })();
    d.close();
    console.log(`REQ-072 恢复 · 数据库 ${DB}`);
    console.log(`- 放回板块 W(重点注意):${nSec} 篇;补回邮件模板标记 / 项目例子:${nAnch} 篇;已经被删掉的:${gone} 篇`);
    console.log(`恢复前备份:${backup}`);
    return;
  }

  const rows = d.prepare('SELECT id, title, biz, sec, anchors FROM kb_docs').all() as Row[];
  const saved: Saved[] = [];
  for (const r of rows) {
    const a = parse(r.anchors);
    const watch = r.sec === 'W';
    if (!watch && !a.tpl && !a.example) continue;
    saved.push({ id: r.id, title: r.title, biz: r.biz, watch, ...(a.tpl ? { tpl: a.tpl } : {}), ...(a.example ? { example: a.example } : {}) });
  }
  const nW = saved.filter((x) => x.watch).length, nTpl = saved.filter((x) => x.tpl).length, nEx = saved.filter((x) => x.example).length;
  const lines = [
    `- 板块 W(重点注意)的文档:${nW} 篇${apply ? ' → 改成「只有业务、没有板块」(文档内容不动)' : ''}`,
    `- 带邮件模板标记的文档:${nTpl} 篇;带项目例子的文档:${nEx} 篇 → 不动(旧代码不读;在旧代码里编辑保存那一篇会丢掉这两项,所以原样记进 JSON)`,
  ];
  console.log(`REQ-072 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req072-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req072-rollback-${stamp}.db`);
  await d.backup(backup);
  d.prepare("UPDATE kb_docs SET sec = NULL WHERE sec = 'W'").run();
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `072-kb-rollback-${stamp}.md`);
  const json = path.join(out, `072-kb-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ docs: saved }, null, 2), 'utf8');
  fs.writeFileSync(report, [
    '# REQ-072 知识库「重点注意」/ 邮件模板 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样记录(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '文档的标题、正文、附件、版本历史都没动。旧代码里这些文档在各自的业务下面,板块是空的。',
    `重新上线后:\`scripts\\req072-rollback.bat --restore "${json}"\` 把它们放回「重点注意」,并补回丢了的邮件模板标记 / 项目例子。`, '',
    '## 文档', '',
    saved.length ? '| 文档 | 业务 | 原来在重点注意 | 邮件模板 | 项目例子 |\n|---|---|---|---|---|\n' + saved.map((x) => `| ${cellText(x.title)} | ${x.biz || ''} | ${x.watch ? '是' : ''} | ${x.tpl || ''} | ${x.example ? cellText(`${x.example.project} ${x.example.note}`) : ''} |`).join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
