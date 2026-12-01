/* ===== REQ-070 回退:KPI 质量分、项目结束评分卡、季度评估 =====
   什么时候用:REQ-070 上线后要把**代码**退回去,又不想用更新前的快照覆盖数据库。
   REQ-070 加的东西(旧代码都不认识、不读,所以只退代码也能照常跑,KPI 看板回到原来的加权总分):
     - 新表:kq_cards(项目结束评分卡)、kq_sales_fb(Sales 季度反馈)、kq_reviews(季度评估结果)、kq_monthly(月度改进项)
     - app_settings:req070Since(上线时间)、kpi070(PM / Sales 能不能看 KPI 看板的两个开关)
     - 项目里多的字段:阶段的 startAt / doneAt、业务上的 e4、会议上的 e1、修改记录上的 e5(「已发」勾选)
     - KPI 规则的新版本里多一块 quality(质量分的权重);旧代码读的时候忽略
   **改过的一处**(上线时做的,JM 1130 定):「新人培训 → 晋级条件」里 coord-pm、pm-senior 的能力矩阵换成了 REQ-070 的数字。
     原来的整份存在 meta 的 mig.req070.promoPrev。旧代码照常读新的数字;要放回原来的,加 --promo。
   做什么:
     不带参数:只报告,不写库。
     --apply:先在线备份到 data\backups\pre-req070-rollback-<时间>.db,把评分卡、反馈、评估、设置、晋级条件(现在的和原来的)
              写进报告(data\migrations\070-kpi-rollback-<时间>.md)和一份 JSON。**数据不动**。
     --apply --promo:另外把晋级条件放回上线前的那一份(上线后 PD / BD 在页面上又改过的话,会被盖掉 —— 报告里两份都有)。
                     同时去掉「已经换过」的记号,下次上线 REQ-070 会再换一次。
     --apply --strip:另外删掉 app_settings 的 req070Since / kpi070(内容在 JSON 里)。4 张新表和里面的记录都留着。
   用法:pm2 stop audax → scripts\req070-rollback.bat [--apply [--promo] [--strip]] → 退代码 → 启动。 */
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
const promo = apply && args.includes('--promo');
const DB = args.find((a) => !a.startsWith('--')) || path.join(DATA, 'audax.db');
const KEYS = ['req070Since', 'kpi070'];
const MIG = 'mig.req070.promo', PREV = 'mig.req070.promoPrev';
const KIND: Record<string, string> = { pm: 'PM 自评', jm: 'JM 评分', sz: '深圳组长评分' };
const RESULT: Record<string, string> = { ok: '正常', watch: '关注', improve: '需改进', promote: '提名晋级' };
const LV = ['未学', '了解', '可协助', '可独立', '可带教'];
const cell = (s: unknown) => String(s ?? '').replace(/\|/g, '/').replace(/\s*\n\s*/g, ' ');
const dayOf = (ms: number | null) => { if (!ms) return '—'; const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parse = (s: string) => { try { return JSON.parse(s); } catch { return s; } };
type Req = { bizs: string[]; level: number; need: number };
const matrixText = (m: Req[] | undefined) => (m && m.length ? m.map((r) => (r.need >= r.bizs.length || r.bizs.length === 1 ? `${r.bizs.join(' / ')}「${LV[r.level] || r.level}」` : `${r.bizs.length} 个业务里至少 ${r.need} 个「${LV[r.level] || r.level}」`)).join(';') : '(没有)');

async function main() {
  if (!fs.existsSync(DB)) { console.error(`找不到数据库:${DB}`); process.exit(1); }
  const d = new Database(DB, apply ? {} : { readonly: true });
  const has = (t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const all = <T,>(sql: string, ...p: unknown[]): T[] => d.prepare(sql).all(...p) as T[];
  const cards = has('kq_cards') ? all<{ id: number; project_id: string; kind: string; grp: string; s1: number | null; s2: number | null; s3: number | null; text: string; by: string; at: number }>('SELECT * FROM kq_cards ORDER BY at, id') : [];
  const fbs = has('kq_sales_fb') ? all<{ quarter: string; pm: string; by: string; t1: string; t2: string; t3: string; score: number; at: number }>('SELECT * FROM kq_sales_fb ORDER BY quarter, pm, by') : [];
  const reviews = has('kq_reviews') ? all<{ quarter: string; pm: string; result: string; note: string; suggested: string; by: string; at: number }>('SELECT * FROM kq_reviews ORDER BY quarter, pm') : [];
  const monthly = has('kq_monthly') ? all<{ month: string; pm: string; item: string; by: string; at: number }>('SELECT * FROM kq_monthly ORDER BY month, pm') : [];
  const sets = has('app_settings') ? all<{ key: string; value: string }>(`SELECT key, value FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`, ...KEYS) : [];
  const meta = (k: string) => (has('meta') ? (d.prepare('SELECT value FROM meta WHERE key = ?').get(k) as { value: string } | undefined)?.value : undefined);
  const mig = meta(MIG), prevRaw = meta(PREV);
  const curRaw = has('tr_config') ? (d.prepare("SELECT value FROM tr_config WHERE key = 'promo'").get() as { value: string } | undefined)?.value : undefined;
  const cur = (curRaw ? parse(curRaw) : []) as { id: string; matrix: Req[] }[];
  const prev = (prevRaw ? parse(prevRaw) : []) as { id: string; matrix: Req[] }[];
  const changed = Array.isArray(prev) && Array.isArray(cur) ? prev.filter((p) => JSON.stringify(p.matrix) !== JSON.stringify(cur.find((c) => c.id === p.id)?.matrix)).map((p) => p.id) : [];
  /* 项目里的新字段(只数,不动) */
  const names = new Map<string, string>();
  let ticks = 0, stamps = 0;
  if (has('projects')) for (const r of all<{ id: string; data: string }>('SELECT id, data FROM projects')) {
    try {
      const o = JSON.parse(r.data) as { name?: string; meetings?: { e1?: unknown }[]; packages?: { e4?: unknown; schedule?: { startAt?: number; doneAt?: number }[]; revisions?: { e5?: unknown }[] }[] };
      names.set(r.id, o.name || r.id);
      ticks += (o.meetings || []).filter((m) => m.e1).length;
      for (const pk of o.packages || []) {
        if (pk.e4) ticks++;
        ticks += (pk.revisions || []).filter((x) => x.e5).length;
        stamps += (pk.schedule || []).filter((x) => x.startAt || x.doneAt).length;
      }
    } catch { /* 坏行跳过 */ }
  }
  const sw = (parse(sets.find((x) => x.key === 'kpi070')?.value || '{}') || {}) as { pmOwn?: boolean; salesAll?: boolean };
  const since = Number(sets.find((x) => x.key === 'req070Since')?.value) || null;
  const lines = [
    `- 项目结束评分卡:${cards.length} 张(PM 自评 ${cards.filter((c) => c.kind === 'pm').length}、JM 评分 ${cards.filter((c) => c.kind === 'jm').length}、深圳组长评分 ${cards.filter((c) => c.kind === 'sz').length})→ 留着(旧代码不读)`,
    `- Sales 季度反馈:${fbs.length} 张;季度评估结果:${reviews.length} 条;月度改进项:${monthly.length} 条 → 留着(旧代码不读)`,
    `- 项目里的「已发」勾选(E1 / E4 / E5):${ticks} 个;记了开始 / 做完时间的阶段:${stamps} 个 → 留着(旧代码不读)`,
    `- 开关(app_settings kpi070):PM 看自己一行 ${sw.pmOwn ? '开' : '关'}、Sales 看全部 ${sw.salesAll ? '开' : '关'};上线时间:${dayOf(since)}${sets.length ? (strip ? ' → 删除(内容在 JSON 里)' : ' → 留着(旧代码不读)') : ''}`,
    !prevRaw ? `- 晋级条件里的能力矩阵:上线时没有换过(${mig ? '当时已经是新数字,或者还没有晋级条件' : '还没上线过 REQ-070'})`
      : `- 晋级条件里的能力矩阵:上线时换成了 REQ-070 的数字(${changed.length ? changed.join('、') : '现在和上线前一样'})${promo ? ' → 放回上线前的那一份' : ' → 不动(旧代码照常读;要放回去加 --promo)'}`,
  ];
  console.log(`REQ-070 回退 · 数据库 ${DB}`);
  lines.forEach((l) => console.log(l));
  if (!apply) {
    d.close();
    console.log('');
    console.log('这是预览,没有改库。确认要回退:pm2 stop audax 后跑 scripts\\req070-rollback.bat --apply(晋级条件放回去加 --promo;连开关和上线时间一起去掉加 --strip)');
    return;
  }
  const bdir = path.join(DATA, 'backups');
  fs.mkdirSync(bdir, { recursive: true });
  const backup = path.join(bdir, `pre-req070-rollback-${stamp}.db`);
  await d.backup(backup);
  d.transaction(() => {
    if (promo && prevRaw && has('tr_config')) {
      d.prepare("UPDATE tr_config SET value = ?, updated_at = ?, updated_by = ? WHERE key = 'promo'").run(prevRaw, Date.now(), 'REQ-070 回退');
      d.prepare('DELETE FROM meta WHERE key = ?').run(MIG);
    }
    if (strip && has('app_settings')) d.prepare(`DELETE FROM app_settings WHERE key IN (${KEYS.map(() => '?').join(',')})`).run(...KEYS);
  })();
  d.close();
  const out = path.join(DATA, 'migrations');
  fs.mkdirSync(out, { recursive: true });
  const report = path.join(out, `070-kpi-rollback-${stamp}.md`);
  const json = path.join(out, `070-kpi-rollback-${stamp}.json`);
  fs.writeFileSync(json, JSON.stringify({ settings: Object.fromEntries(sets.map((x) => [x.key, parse(x.value)])), promoBeforeGoLive: prevRaw ? prev : null, promoNow: cur, cards, salesFeedback: fbs, reviews, monthly }, null, 2), 'utf8');
  const pn = (id: string) => cell(names.get(id) || id);
  fs.writeFileSync(report, [
    '# REQ-070 KPI 质量分 / 项目结束评分卡 · 回退报告', '', `- 时间:${now.toLocaleString('zh-CN')}`, `- 数据库:${DB}`, `- 回退前备份:${backup}`, `- 原样数据(JSON):${json}`, '',
    '## 做了什么', '', ...lines, '',
    '退回旧代码以后:KPI 看板回到原来的加权总分;PM / Sales 进不了 KPI 看板;项目页没有结束评分卡和「已发」勾选;团队培训规划顶部的「制作一次通过率」「质量分平均」显示「—」。其他功能不受影响。',
    promo ? '晋级条件已经放回上线前的那一份;下次上线 REQ-070 会再换成新数字(换之前照样先备份)。' : '晋级条件没有动。',
    strip ? '开关和上线时间已删;重新上线后开关回到默认(都关)、上线时间重新记成那一天。评分卡、反馈、评估没有动。' : '开关和上线时间留着,重新上线后接着用。', '',
    '## 晋级条件里的能力矩阵', '',
    !prevRaw ? '(上线时没有换过)' : '| 哪一级 | 上线前 | 现在(回退前) |\n|---|---|---|\n' + prev.map((p) => `| ${p.id} | ${cell(matrixText(p.matrix))} | ${cell(matrixText(cur.find((c) => c.id === p.id)?.matrix))} |`).join('\n'), '',
    '## 项目结束评分卡', '',
    cards.length ? '| 项目 | 哪一张 | 组 / 人 | 分数 | 文字 | 谁填的 | 日期 |\n|---|---|---|---|---|---|---|\n' + cards.map((c) => `| ${pn(c.project_id)} | ${KIND[c.kind] || c.kind} | ${cell(c.grp) || '—'} | ${[c.s1, c.s2, c.s3].filter((x) => x != null).join(' / ')} | ${cell(c.text) || '—'} | ${cell(c.by)} | ${dayOf(c.at)} |`).join('\n') : '(没有)', '',
    '## Sales 季度反馈', '',
    fbs.length ? '| 季度 | PM | Sales | 分数 | 配合 | 客户 | 报价 / 收费信息 |\n|---|---|---|---|---|---|---|\n' + fbs.map((f) => `| ${f.quarter} | ${cell(f.pm)} | ${cell(f.by)} | ${f.score} | ${cell(f.t1)} | ${cell(f.t2)} | ${cell(f.t3)} |`).join('\n') : '(没有)', '',
    '## 季度评估结果', '',
    reviews.length ? '| 季度 | PM | 结果 | 系统当时的建议 | 备注 | 谁定的 |\n|---|---|---|---|---|---|\n' + reviews.map((r) => `| ${r.quarter} | ${cell(r.pm)} | ${RESULT[r.result] || r.result} | ${RESULT[r.suggested] || r.suggested || '—'} | ${cell(r.note) || '—'} | ${cell(r.by)} |`).join('\n') : '(没有)', '',
    '## 月度改进项', '',
    monthly.length ? '| 月份 | PM | 改进项 | 谁记的 |\n|---|---|---|---|\n' + monthly.map((m) => `| ${m.month} | ${cell(m.pm)} | ${cell(m.item)} | ${cell(m.by)} |`).join('\n') : '(没有)', '',
  ].join('\n'), 'utf8');
  console.log('');
  console.log(`已回退。回退前备份:${backup}`);
  console.log(`报告:${report}`);
}
main().catch((e) => { console.error('回退失败:', e?.message || e); process.exit(1); });
