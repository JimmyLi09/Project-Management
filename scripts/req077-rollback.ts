/* ===== REQ-077 回退:业务制作方(深圳 / 第三方) =====
   什么时候用:REQ-077 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-077 往每个服务包加了两位(pk.maker = 'sz' | 'third'、pk.makerName = 第三方公司名),
   app_settings 加了 rules077(制作方默认表),meta 记了一笔上线补标(mig.req077.maker)。
   项目日志里「改制作方」的记录留着(旧代码显示当时写好的那句中文)。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req077-rollback-<时间>.db,把每个项目每个业务的制作方、默认表、上线记录
              写进报告(data\migrations\077-maker-rollback-<时间>.md)和一份 JSON,然后**去掉这两位、删掉 rules077 和上线记录**
              (需求文档 §2.5)。项目的其他内容、别的表不动。
     注意:之后如果重新上线 REQ-077,会按出厂默认表重新补标;之前手工改过的制作方在 JSON 里,需要的话照着再改。
   用法:pm2 stop audax → scripts\req077-rollback.bat [--apply] → 退代码 → 启动。 */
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
const RULES = 'rules077', MIG = 'mig.req077.maker';
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

type Pk = { id?: string; svc: string; label?: string; maker?: string; makerName?: string };
async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const projects: { id: string; name: string; data: any; pkgs: Pk[] }[] = [];
  for (const r of d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[]) {
    let o: any; try { o = JSON.parse(r.data); } catch { continue; }
    const pkgs: Pk[] = (Array.isArray(o.packages) ? o.packages : []).filter((pk: Pk) => pk && ('maker' in pk || 'makerName' in pk));
    if (pkgs.length) projects.push({ id: r.id, name: String(o.name || r.id), data: o, pkgs });
  }
  const nPk = projects.reduce((a, p) => a + p.pkgs.length, 0);
  const nThird = projects.reduce((a, p) => a + p.pkgs.filter((k) => k.maker === 'third').length, 0);
  const rules = has('app_settings') ? (d.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES) as { value: string } | undefined) : undefined;
  const mig = has('meta') ? (d.prepare('SELECT value FROM meta WHERE key = ?').get(MIG) as { value: string } | undefined) : undefined;
  const lines = [
    `- 服务包上的制作方:${projects.length} 个项目、${nPk} 个业务(第三方 ${nThird} 个、深圳 ${nPk - nThird} 个)${nPk ? (apply ? ' → 去掉这两位(原值在 JSON 里)' : ' → --apply 时去掉') : ''}`,
    `- 制作方默认表(app_settings ${RULES}):${rules ? '有' : '没有(用的是出厂值)'}${rules ? (apply ? ' → 删除(内容在 JSON 里)' : ' → --apply 时删除') : ''}`,
    `- 上线补标记录(meta ${MIG}):${mig ? '有' : '没有'}${mig ? (apply ? ' → 删除' : ' → --apply 时删除') : ''}`,
    '- 项目的其他内容、项目日志(「改制作方」的记录)、别的表:不动',
  ];
  console.log(`REQ-077 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req077-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req077-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `077-maker-rollback-${stamp}.md`);
  const json = path.join(out, `077-maker-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({
    rules077: rules ? JSON.parse(rules.value) : null,
    migration: mig ? JSON.parse(mig.value) : null,
    projects: projects.map((p) => ({ id: p.id, name: p.name, packages: p.pkgs.map((k) => ({ id: k.id, svc: k.svc, label: k.label || '', maker: k.maker, makerName: k.makerName })) })),
  }, null, 2), 'utf8');
  /* 报告里的第三方清单要在去掉字段之前取(p.pkgs 和要改的是同一批对象) */
  const thirdRows = projects.flatMap((p) => p.pkgs.filter((k) => k.maker === 'third').map((k) => `| ${cell(p.name)} | ${cell(k.svc)}${k.label ? ` · ${cell(k.label)}` : ''} | ${cell(k.makerName || '—')} |`));
  const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
  d.transaction(() => {
    for (const p of projects) {
      for (const pk of p.data.packages as Pk[]) { delete pk.maker; delete pk.makerName; }
      upd.run(JSON.stringify(p.data), p.id);
    }
    if (rules) d.prepare('DELETE FROM app_settings WHERE key = ?').run(RULES);
    if (mig) d.prepare('DELETE FROM meta WHERE key = ?').run(MIG);
  })();
  d.close();
  fs.writeFileSync(report, [
    '# REQ-077 业务制作方 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '退回旧代码以后:平台又把所有业务都当深圳做(内部查出错误数、制作一次通过率、深圳组长评分全部都算)。',
    '重新上线 REQ-077 时会按出厂默认表重新补标;之前手工改过的(下表)需要的话再改一次。', '',
    '## 第三方的业务(回退前)', '',
    thirdRows.length ? '| 项目 | 业务 | 公司名 |\n|---|---|---|\n' + thirdRows.join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
