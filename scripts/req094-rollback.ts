/* ===== REQ-094 回退:去掉「每关并排的管理模块 / 1 对 1 提问 / 案例」和「晋级路线每级 4 段说明」里 PD / BD 改过的内容 =====
   什么时候用:REQ-094 上线后要把**代码**退回去(退到 REQ-093),而且想把库里这两行也清掉。
   **不跑这个脚本也可以退代码**:REQ-094 没有建表、没有加字段、没有改任何旧数据,升级时也不写库;
     旧代码不认识这两行,不读也不动(留着也没有影响,以后再升级还能接着用)。
   REQ-094 加了什么:
     · tr_config 里最多多两行(PD / BD 保存过才有;没保存过 = 一直用的出厂内容,库里没有这两行):
         side     每个业务的关 2 / 3-1 / 3-2:同时修的管理模块、1 对 1 固定提问、本关案例和参考方案 —— 只存改过的那几格
         posinfo  每个职位的 4 段说明:定位 / 能自己决定什么 / 这一级学什么 / 怎么评 —— 只存改过的职位
   没有动过的:关卡(学习步骤、评估、通过线)、过关记录、级别、职位清单、季度分区间、晋级条件、管理模块、个人计划、每周带教记录、知识库、KPI。
   做什么:
     不带参数:只报告(这两行在不在、改过哪几格),不写库。
     --apply:先在线备份到 data\backups\pre-req094-rollback-<时间>.db;把这两行导出到 data\migrations\094-ladder-rollback-<时间>.json;
              删掉这两行;写一份报告。
     不动:其他所有表和配置。
   用法:pm2 stop audax → scripts\req094-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CFG_KEYS_094, POSINFO_CFG_KEY, SIDE_CFG_KEY } from '../src/server/ladder094.ts';
import { POS_ROWS, normPosStore, normSideStore } from '../src/lib/ladder094.ts';
import { TRAIN_BIZ } from '../src/lib/train.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const day = (ms: number | null | undefined) => { if (ms == null) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const BIZ: Record<string, string> = Object.fromEntries(TRAIN_BIZ.map((b) => [b.key, b.zh]));
const STAGE: Record<string, string> = { s2: '关 2', s3: '关 3-1', s4: '关 3-2' };

type Row = { key: string; value: string; updated_at: number | null; updated_by: string | null };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-094 回退 · 数据库 ${DB}`);
  const hasCfg = !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'tr_config'").get();
  const rows = (hasCfg ? d.prepare(`SELECT key, value, updated_at, updated_by FROM tr_config WHERE key IN (${CFG_KEYS_094.map(() => '?').join(',')})`).all(...CFG_KEYS_094) : []) as Row[];
  const get = (k: string) => rows.find((r) => r.key === k);
  const parse = (r: Row | undefined) => { try { return r ? JSON.parse(r.value) : {}; } catch { return {}; } };
  const side = normSideStore(parse(get(SIDE_CFG_KEY)));
  const pos = normPosStore(parse(get(POSINFO_CFG_KEY)));
  /* 职位、业务的名字:照页面显示的写(PD / BD 加的业务、加的职位从配置里读) */
  const cfgOf = (k: string) => { try { const r = hasCfg ? (d.prepare('SELECT value FROM tr_config WHERE key = ?').get(k) as { value: string } | undefined) : undefined; return r ? JSON.parse(r.value) : null; } catch { return null; } };
  const bizName = (k: string) => BIZ[k] || ((cfgOf('bizx') || []) as { key: string; zh: string }[]).find((x) => x.key === k)?.zh || k;
  const posList = ((cfgOf('positions') || []) as { key: string; name: string }[]);
  const posName = (k: string) => posList.find((p) => p.key === k)?.name || ({ coord: 'Project Coordinator', pm: 'Project Manager', senior: 'Senior Project Manager', director: 'Project Director', engineer: 'Engineer' } as Record<string, string>)[k] || k;
  const sideCells = Object.entries(side).flatMap(([b, ss]) => Object.keys(ss).map((s) => `${bizName(b)} ${STAGE[s] || s}`));
  const who = (r: Row | undefined) => (r ? `(最后一次保存:${r.updated_by || '—'},${day(r.updated_at)})` : '');
  const lines = [
    `- 每关并排的管理模块 / 1 对 1 提问 / 案例(tr_config.side):${get(SIDE_CFG_KEY) ? `有,改过 ${sideCells.length} 格:${sideCells.join('、') || '(现在都恢复成出厂了)'}${who(get(SIDE_CFG_KEY))}` : '没有这一行(一直用的出厂内容)'}`,
    `- 晋级路线每级 4 段说明(tr_config.posinfo):${get(POSINFO_CFG_KEY) ? `有,改过 ${Object.keys(pos).length} 个职位:${Object.keys(pos).map(posName).join('、') || '(现在都恢复成出厂了)'}${who(get(POSINFO_CFG_KEY))}` : '没有这一行(一直用的出厂内容)'}`,
    '- 关卡、过关记录、级别、职位清单、季度分区间、晋级条件、管理模块、个人计划、每周带教记录、知识库、KPI:不动',
  ];
  lines.forEach((l) => console.log(l));
  const nothing = !rows.length;
  if (!apply) {
    d.close();
    console.log('');
    console.log(nothing ? '没有要回退的。' : '这是预览,没有改库。确认要清掉:pm2 stop audax 后跑 scripts\\req094-rollback.bat --apply(不清也可以直接退代码,旧代码不读这两行)');
    return;
  }
  if (nothing) { d.close(); console.log(''); console.log('没有要回退的。'); return; }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req094-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `094-ladder-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, rows }, null, 1));
  d.transaction(() => { d.prepare(`DELETE FROM tr_config WHERE key IN (${CFG_KEYS_094.map(() => '?').join(',')})`).run(...CFG_KEYS_094); })();
  d.close();
  const cut = (x: string) => (x.length > 60 ? `${x.slice(0, 60)}…` : x).replace(/\|/g, '/').replace(/\n/g, ' ');
  const report = path.join(out, `094-ladder-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-094 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(删掉的两行的完整内容):${json}`, '', ...lines, '',
    '## 回退前:改过的关(每关并排的管理模块、1 对 1 提问、案例)', '',
    '| 业务 | 关 | 同时修的管理模块 | 1 对 1 提问 | 案例题目 | 参考方案 |', '|---|---|---|---|---|---|',
    ...Object.entries(side).flatMap(([b, ss]) => Object.entries(ss).map(([s, v]) => `| ${bizName(b)} | ${STAGE[s] || s} | ${v!.mods.join('、') || '(没有)'} | ${cut(v!.askZh) || '(没有)'} | ${cut(v!.caseZh) || '(没有)'} | ${v!.keyZh ? '有(见 JSON)' : '(没有)'} |`)),
    ...(sideCells.length ? [] : ['| (没有) | | | | | |']), '',
    '## 回退前:改过的职位(4 段说明)', '',
    `| 职位 | ${POS_ROWS.map((r) => r.zh).join(' | ')} |`, `|---|${POS_ROWS.map(() => '---').join('|')}|`,
    ...Object.entries(pos).map(([k, v]) => `| ${posName(k)} | ${POS_ROWS.map((r) => cut(v[`${r.k}Zh`]) || '(空)').join(' | ')} |`),
    ...(Object.keys(pos).length ? [] : [`| (没有) |${POS_ROWS.map(() => ' ').join('|')}|`]), '',
    '退回去以后:「路径与评分表」回到原来的样子(晋级条件在页面最下面),关卡里不再显示管理模块、1 对 1 提问和案例,每周带教里没有「1 对 1 提问」那一行。',
    '关卡、过关记录、级别、职位清单、季度分区间、晋级条件都没有动。',
    '以后再升级到 REQ-094:这两样回到出厂内容(附录 A、附录 E);回退前改过的内容不会自动回来,要的话照上面的 JSON 重新填。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、再启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
