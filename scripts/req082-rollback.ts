/* ===== REQ-082 回退:情境卡(卡片库、抽题记录)=====
   什么时候用:REQ-082 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-082 加了:
   - 2 张表:coach_cards(卡片库)、coach_draws(每次抽题一行);
   - 周记录 coach_weeks 的 2 个字段:card_title(打分时那张卡的标题)、draft(只有情境题得分、别的还没填);
   - app_settings 里 2 行:seed082(出厂 10 张卡导入过了)、rules082(0 – 3 分的说明;PD / BD 保存过才有)。
   **只退代码不行**:旧代码不认识「只有情境题得分」的周(draft = 1),会把它当成一条完整的记录(复述 0 / 0、插手 0 次)。
   所以退代码前要先跑这个脚本。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req082-rollback-<时间>.db,把卡片、抽题记录、设置、会被改到的周记录写进报告
              (data\migrations\082-cards-rollback-<时间>.md)和一份 JSON,然后:
              1. 删掉「只有情境题得分」的周记录(draft = 1 的行;分数在报告和 JSON 里);
              2. 其余周记录的 card、card_title 清空,去掉 card_title、draft 这两个字段;
              3. 删掉这 2 张表和这 2 行设置。
   **已经保存过的周记录里的情境题得分不退**:它本来就是带教记录的一项(REQ-080),只是不再显示抽的是哪张卡。
   用法:pm2 stop audax → scripts\req082-rollback.bat [--apply] → 退代码 → 启动。 */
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
const TABLES = ['coach_cards', 'coach_draws'];
const KEYS = ['seed082', 'rules082'];
const COLS = ['card_title', 'draft'];
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const dump: Record<string, unknown[]> = {};
  for (const t of TABLES) dump[t] = has(t) ? d.prepare(`SELECT * FROM ${t}`).all() : [];
  const sets = has('app_settings') ? (d.prepare(`SELECT key, value FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).all(...KEYS) as { key: string; value: string }[]) : [];
  const wcols = has('coach_weeks') ? (d.prepare('PRAGMA table_info(coach_weeks)').all() as { name: string }[]).map((c) => c.name) : [];
  const mine = COLS.filter((c) => wcols.includes(c));
  type W = { user: string; week: string; scenario: number | null; card: string; card_title?: string; draft?: number };
  const weeks = (has('coach_weeks') ? d.prepare('SELECT * FROM coach_weeks ORDER BY user, week').all() : []) as W[];
  const drafts = weeks.filter((w) => w.draft);
  const carded = weeks.filter((w) => !w.draft && (w.card || w.card_title));
  type C = { id: string; seq: number; situation: string; explain: string; plan_a: string; plan_b: string; project: string; biz: string; active: number; by: string };
  type R = { user: string; week: string; card: string; title: string; score: number | null; by: string };
  const cards = dump.coach_cards as C[], draws = dump.coach_draws as R[];
  const lines = [
    `- 表 coach_cards:${has('coach_cards') ? `${cards.length} 张卡(停用 ${cards.filter((c) => !c.active).length} 张)` : '没有这张表'}`,
    `- 表 coach_draws:${draws.length} 次抽题(打了分的 ${draws.filter((r) => r.score != null).length} 次)`,
    `- 周记录 coach_weeks:「只有情境题得分」的 ${drafts.length} 条;记了抽的是哪张卡的 ${carded.length} 条;多出来的字段 ${mine.length ? mine.join('、') : '没有'}`,
    `- 设置(app_settings ${KEYS.join(' / ')}):${sets.length ? sets.map((x) => x.key).join('、') : '没有'}`,
    `- ${apply ? '已' : '--apply 时(先备份、写报告和 JSON)'}删掉「只有情境题得分」的 ${drafts.length} 条周记录、清空其余周记录里的卡片、去掉这 ${mine.length} 个字段、删掉这 2 张表和设置`,
    '- 已经保存过的周记录里的情境题得分、别的带教记录:不动',
  ];
  console.log(`REQ-082 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req082-rollback.bat --apply');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req082-rollback-${stamp}.db`);
  await d.backup(backup);
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `082-cards-rollback-${stamp}.md`);
  const json = path.join(out, `082-cards-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ at: now.toISOString(), tables: dump, settings: sets, draftWeeks: drafts, cardedWeeks: carded }, null, 1));
  const md = [
    `# REQ-082 回退报告 · ${stamp}`, '',
    `- 数据库:${DB}`, `- 备份:${backup}`, `- 全部内容(JSON):${json}`, '', ...lines, '',
    '## 删掉的周记录(只有情境题得分的)', '',
    '| 人 | 周 | 情境题得分 | 抽的卡 |', '|---|---|---|---|',
    ...drafts.map((w) => `| ${cell(w.user)} | ${w.week} | ${w.scenario ?? '—'} | ${cell(w.card_title || w.card)} |`),
    ...(drafts.length ? [] : ['| (没有) | | | |']), '',
    '## 清掉了「抽的是哪张卡」的周记录(得分留着)', '',
    '| 人 | 周 | 情境题得分 | 抽的卡 |', '|---|---|---|---|',
    ...carded.map((w) => `| ${cell(w.user)} | ${w.week} | ${w.scenario ?? '—'} | ${cell(w.card_title || w.card)} |`),
    ...(carded.length ? [] : ['| (没有) | | | |']), '',
    '## 卡片库', '',
    '| # | 情况 | 怎么解释 | 方案 A | 方案 B | 项目 | 业务 | 停用 | 最后改的人 |', '|---|---|---|---|---|---|---|---|---|',
    ...cards.map((c) => `| ${c.seq} | ${cell(c.situation)} | ${cell(c.explain)} | ${cell(c.plan_a)} | ${cell(c.plan_b)} | ${cell(c.project) || '—'} | ${cell(c.biz) || '通用'} | ${c.active ? '' : '停用'} | ${cell(c.by) || '出厂'} |`),
    ...(cards.length ? [] : ['| (没有) | | | | | | | | |']), '',
    '## 抽题记录', '',
    '| 人 | 周 | 卡 | 得分 | 抽题的人 |', '|---|---|---|---|---|',
    ...draws.map((r) => `| ${cell(r.user)} | ${r.week} | ${cell(r.title)} | ${r.score ?? '没打分'} | ${cell(r.by)} |`),
    ...(draws.length ? [] : ['| (没有) | | | | |']), '',
    '## 0 – 3 分的说明', '', sets.find((x) => x.key === 'rules082') ? '```json\n' + sets.find((x) => x.key === 'rules082')!.value + '\n```' : '没有保存过(用的是出厂值)', '',
  ].join('\n');
  fs.writeFileSync(report, md);
  d.transaction(() => {
    if (has('coach_weeks')) {
      if (wcols.includes('draft')) d.exec('DELETE FROM coach_weeks WHERE draft = 1');
      if (wcols.includes('card')) d.exec("UPDATE coach_weeks SET card = '' WHERE card <> ''");
      for (const c of mine) d.exec(`ALTER TABLE coach_weeks DROP COLUMN ${c}`);
    }
    for (const t of TABLES) d.exec(`DROP TABLE IF EXISTS ${t}`);
    if (has('app_settings')) for (const k of KEYS) d.prepare('DELETE FROM app_settings WHERE key = ?').run(k);
  })();
  d.close();
  console.log('');
  console.log(`备份:${backup}`);
  console.log(`报告:${report}`);
  console.log(`JSON:${json}`);
  console.log('回退完成。现在可以退代码、启动。');
}
main().catch((e) => { console.error(e); process.exit(1); });
