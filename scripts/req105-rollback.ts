/* ===== REQ-105 回退:职位清单、晋级条件回到「职位分两条线」之前的样子 =====
   什么时候用:REQ-105 上线后要把**代码**退回去(退到 REQ-104)。REQ-105 – 108 是一起上线的:要退先按 108 → 107 → 106 的顺序跑各自的回退,最后跑这个。
   REQ-105 没有加表、没有加字段;没有改任何人的职位级别、账号角色、带教人。只动过培训配置(tr_config)里的 3 行:
     positions  每个职位补了「线」、加了 Junior Engineer / Senior Engineer、Engineer 的下一级设成 Senior Engineer;
     promo      给工程师线加了出厂的晋级条件(附录 B);
     posinfo    只有沿用了之前自己加的同名职位时,给它预填了 4 段说明。
   这 3 行升级前的值整行存在 meta 表的 mig.req105.prev 里,改了什么记在 mig.req105.lines,报告在 data\migrations\105-position-lines-<时间>.md。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req105-rollback-<时间>.db;把现在的 3 行和升级记录导出到 data\migrations\105-position-lines-rollback-<时间>.json;
              拿掉升级时加的 2 个职位和出厂晋级条件、Engineer 的下一级改回原来的、所有职位去掉「线」;去掉「已经升级过」的记号;写一份报告。
   **新加的职位(Junior Engineer / Senior Engineer)还有人在用 → 停下,列出是谁,一行不改。** 先在「能力矩阵」里把这些人的职位级别改成别的,再跑。
   留着不动的:升级后 PD / BD 自己加的职位、改的名字和「可当带教人」;PD / BD 手动确认过的晋级条件(tr_promo);每个人的职位级别;KPI 的所有记录。
   退回去以后(旧版本只有一条线):现在在工程师线上的人(职位级别是 Engineer 等)会重新出现在 PM 的 KPI 看板、建议补训、管理行为打分名单里 —— 和 REQ-105 上线前一样。
   用法:pm2 stop audax → scripts\req105-rollback.bat [--apply] → 退代码 → 启动。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { MIG_105, MIG_105_PREV, rollback105 } from '../src/server/req105.ts';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const pad = (n: number) => String(n).padStart(2, '0');
const now = new Date();
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const DATA = process.env.AUDAX_DATA_DIR || path.join(process.cwd(), 'data');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const ROLE: Record<string, string> = { director: '总监 PD', bd: 'BD', sales: 'Sales', pm: 'PM', member: '成员', viewer: '只读', finance: '财务' };

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  console.log(`REQ-105 回退 · 数据库 ${DB}`);
  const hasT = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  if (!hasT('meta') || !hasT('tr_config')) { d.close(); console.log('这个库里没有 meta / tr_config 表,没有要回退的。'); return; }
  const n = (t: string) => (hasT(t) ? (d.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n : -1);
  const keep = ['users', 'tr_promo', 'kq_monthly', 'kq_reviews', 'kq_sales_fb', 'kq_cards', 'tr_behav'];
  const users = () => JSON.stringify(d.prepare('SELECT * FROM users ORDER BY id').all());
  const otherCfg = () => JSON.stringify(d.prepare("SELECT key, value FROM tr_config WHERE key NOT IN ('positions', 'promo', 'posinfo') ORDER BY key").all());
  const dry = rollback105(d, false);
  if (!dry.ran) { d.close(); console.log(`升级记录(meta 的 ${MIG_105}):没有(这个库没升级过 REQ-105,或者已经回退过)。`); console.log(''); console.log('没有要回退的。'); return; }
  const posName = (k: string) => { try { return ((JSON.parse(dry.now.positions || '[]') as { key: string; name: string }[]).find((p) => p.key === k)?.name) || k; } catch { return k; } };
  const lines = [
    `- 升级时新加的职位:${dry.rec!.added.map(posName).join('、') || '(没有)'}${dry.rec!.reused.length ? `;沿用的同名职位:${dry.rec!.reused.map((r) => r.name).join('、')}` : ''}`,
    `- 升级时加的晋级条件:${dry.rec!.promoAdded.join('、') || '(没有)'}`,
    `- 现在职位级别在工程师线上的人:${dry.engNow.map((u) => `${u.name}(${ROLE[u.role] || u.role},${posName(u.level)}${u.disabled ? ',已停用' : ''})`).join('、') || '(没有)'}`,
  ];
  lines.forEach((l) => console.log(l));
  if (dry.blocked.length) {
    console.log('');
    console.log('停下:升级时新加的职位还有人在用,不硬删 ——');
    for (const b of dry.blocked) console.log(`  「${b.name}」还有 ${b.users.length} 人在用:${b.users.join('、')}`);
    console.log('先启动平台,PD / BD 到「培训管理 › 能力矩阵」把这些人的职位级别改成别的(改到 PM 线要二次确认),再回来跑这个脚本。');
    console.log('没有改库。');
    d.close();
    if (apply) process.exit(1);
    return;
  }
  const plan = [
    `- 会拿掉的职位:${dry.removed.map((x) => x.name).join('、') || '(没有 —— PD / BD 已经自己删掉了)'}`,
    ...dry.nextRestored.map((c) => `- 「${c.name}」的下一级:${c.from ? posName(c.from) : '(没有)'} → ${c.to ? posName(c.to) : '(没有)'}`),
    '- 所有职位去掉「线」(旧版本只有一条线);升级后 PD / BD 自己加的职位、改的名字和「可当带教人」留着',
    `- 会拿掉的晋级条件:${dry.promoRemoved.map((x) => `${x.id}(${posName(x.from)})`).join('、') || '(没有)'}${dry.promoEdited.length ? `;其中 ${dry.promoEdited.join('、')} 升级后被改过 —— 也一起拿掉(旧版本不认工程师线的晋级条件),改过的内容导出在 JSON 里` : ''}`,
    ...(dry.posinfoRemoved.length ? [`- 会拿掉升级时预填的 4 段说明:${dry.posinfoRemoved.map(posName).join('、')}`] : []),
    ...(dry.posinfoKept.length ? [`- 升级后改过的 4 段说明留着:${dry.posinfoKept.map(posName).join('、')}`] : []),
    `- 不动:每个人的职位级别、账号角色、带教人(users ${n('users')} 行);PD / BD 手动确认过的晋级条件(tr_promo ${n('tr_promo')} 行);KPI 的记录(每月改进项 ${n('kq_monthly')} 行、季度评估 ${n('kq_reviews')} 行、Sales 反馈 ${n('kq_sales_fb')} 行、评分卡 ${n('kq_cards')} 行)`,
    ...(dry.engNow.length ? [`- 退回去以后:${dry.engNow.map((u) => u.name).join('、')} 会重新出现在 PM 的 KPI 看板、建议补训、管理行为打分名单里(旧版本只有一条线,和 REQ-105 上线前一样)`] : []),
  ];
  plan.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req105-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req105-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const json = path.join(out, `105-position-lines-rollback-${stamp}.json`);
  const metaRow = (k: string) => (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value || '';
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), db: DB, now: dry.now, [MIG_105]: metaRow(MIG_105), [MIG_105_PREV]: metaRow(MIG_105_PREV) }, null, 1));
  const before = keep.map(n), users0 = users(), cfg0 = otherCfg();
  const done = rollback105(d, true);
  const same = JSON.stringify(keep.map(n)) === JSON.stringify(before) && users() === users0 && otherCfg() === cfg0;
  const prev = (() => { try { return JSON.parse(metaRow(MIG_105_PREV) || 'null'); } catch { return null; } })();
  const exact = !!done.after.positions && done.rec && JSON.parse(json ? fs.readFileSync(json, 'utf8') : '{}')[MIG_105_PREV] ? done.after.positions === (JSON.parse(JSON.parse(fs.readFileSync(json, 'utf8'))[MIG_105_PREV]) as { positions: string | null }).positions : false;
  void prev;
  d.close();
  const report = path.join(out, `105-position-lines-rollback-${stamp}.md`);
  fs.writeFileSync(report, [
    `# REQ-105 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- JSON(回退前的职位清单、晋级条件、职位说明和升级记录):${json}`, '', ...lines, '', ...plan, '',
    `- 回退后的职位清单${exact ? ' ✓ 和升级前那一行一个字不差' : ':和升级前不完全一样(升级后 PD / BD 改过职位清单,改的部分留着)'}`,
    `- 每个人的职位级别 / 账号角色 / 带教人、手动确认过的晋级条件、KPI 的记录、培训配置别的行 ${same ? '✓ 和回退前一样' : '✗ 和回退前不一样,请用备份核对'}`, '',
    '以后再升级到 REQ-105:启动时会重新做一遍(加 2 个职位、补线、加出厂晋级条件),并再写一份上线报告。', '',
  ].join('\n'));
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log(`回退完成:拿掉 ${done.removed.length} 个职位、${done.promoRemoved.length} 条晋级条件${exact ? ';职位清单和升级前一个字不差' : ''}${same ? ';别的一个字没变' : ' —— 别的地方和回退前不一样,请用备份核对'}。现在可以退代码、启动旧版本。`);
}
main().catch((e) => { console.error(e); process.exit(1); });
