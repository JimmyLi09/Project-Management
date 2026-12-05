/* ===== REQ-077 · 制作方:上线迁移、默认表、存项目时给新业务补上 =====
   只用传进来的库(不 import db.ts,避免互相 import)。
   · migrateMaker077:上线时一次(meta 记一笔):先整库备份(VACUUM INTO data/backups/pre-req077-<时间>.db,备份不成就不迁移、
     下次启动再试),一个事务里给已有项目每个还没有制作方的服务包按**出厂**默认表补上 pk.maker(不填公司名),
     报告写到 data/migrations/077-maker-<时间>.md(每个项目每个业务标成了什么、合计多少个第三方)。
     只往项目 JSON 里加这一位,别的一个字不动(不改 updated_at / version,项目列表的「最近更新」不会因为迁移变)。
   · 默认表存 app_settings.rules077(PD / BD 在规则设置里改);没存过 = 出厂值。
   · stampProjectMakers:存项目时(新建、加业务、复制、售前转正式…所有路径都经过 insertProject / saveProject)
     给还没有制作方的服务包按**当时的**默认表补上 —— 所以改默认表只影响以后新加的业务。 */
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { Project } from '@/lib/types';
import { FACTORY_MAKER, MAKER_LABEL, defaultMaker, stampMakers, validateMakerRules, type MakerRules } from '@/lib/maker077';
import { SVC } from '@/lib/templates';

type Db = Database.Database;
export const RULES_KEY_077 = 'rules077';
export const MIG_077 = 'mig.req077.maker';

export function getMakerRules(d: Db): MakerRules {
  try {
    const row = d.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY_077) as { value: string } | undefined;
    if (!row?.value) return FACTORY_MAKER;
    const v = validateMakerRules(JSON.parse(row.value));
    return v.ok ? v.rules : FACTORY_MAKER;
  } catch { return FACTORY_MAKER; }
}
export const saveMakerRules = (d: Db, r: MakerRules) =>
  d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(RULES_KEY_077, JSON.stringify(r));

export const stampProjectMakers = (d: Db, p: Pick<Project, 'packages'>) => stampMakers(p, getMakerRules(d));

export interface Mig077Entry { id: string; name: string; serial: string; pkgs: { svc: string; label: string; maker: 'sz' | 'third' }[] }
export function migrateMaker077(d: Db, dataDir: string, now: number): { done: boolean; projects: number; pkgs: number; third: number; backup: string; report: string } | null {
  if (d.prepare('SELECT 1 FROM meta WHERE key = ?').get(MIG_077)) return null;
  const rows = d.prepare('SELECT id, data FROM projects').all() as { id: string; data: string }[];
  const t = new Date(now), pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${t.getFullYear()}${pad(t.getMonth() + 1)}${pad(t.getDate())}-${pad(t.getHours())}${pad(t.getMinutes())}${pad(t.getSeconds())}`;
  /* 先看有没有要补的;没有就只记一笔 */
  const todo: { id: string; o: Record<string, unknown> & { packages: { svc: string; maker?: string; label?: string }[] } }[] = [];
  for (const r of rows) {
    let o: any;
    try { o = JSON.parse(r.data); } catch { continue; }
    if (!Array.isArray(o.packages)) continue;
    if (o.packages.some((pk: { maker?: string }) => pk.maker !== 'sz' && pk.maker !== 'third')) todo.push({ id: r.id, o });
  }
  let backup = '';
  if (todo.length) {
    try {
      const dir = path.join(dataDir, 'backups');
      fs.mkdirSync(dir, { recursive: true });
      backup = path.join(dir, `pre-req077-${stamp}.db`);
      d.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
    } catch (e) {
      throw new Error(`[REQ-077] 迁移前备份失败,这次不补制作方(下次启动再试):${e instanceof Error ? e.message : String(e)}`);
    }
  }
  const upd = d.prepare('UPDATE projects SET data = ? WHERE id = ?');
  const done: Mig077Entry[] = [];
  d.transaction(() => {
    for (const { id, o } of todo) {
      const entry: Mig077Entry = { id, name: String(o.name || id), serial: String(o.serial || ''), pkgs: [] };
      for (const pk of o.packages) {
        if (pk.maker === 'sz' || pk.maker === 'third') continue;
        pk.maker = defaultMaker(FACTORY_MAKER, pk.svc);
        entry.pkgs.push({ svc: pk.svc, label: String(pk.label || ''), maker: pk.maker as 'sz' | 'third' });
      }
      upd.run(JSON.stringify(o), id);
      done.push(entry);
    }
    d.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(MIG_077, JSON.stringify({
      at: now, backup, projects: done.length, pkgs: done.reduce((a, x) => a + x.pkgs.length, 0),
      third: done.reduce((a, x) => a + x.pkgs.filter((k) => k.maker === 'third').length, 0),
    }));
  })();
  const pkgs = done.reduce((a, x) => a + x.pkgs.length, 0), third = done.reduce((a, x) => a + x.pkgs.filter((k) => k.maker === 'third').length, 0);
  let report = '';
  if (done.length) {
    try {
      const dir = path.join(dataDir, 'migrations');
      fs.mkdirSync(dir, { recursive: true });
      report = path.join(dir, `077-maker-${stamp}.md`);
      const name = (svc: string) => SVC[svc]?.label || svc;
      const bySvc = new Map<string, { sz: number; third: number }>();
      for (const e of done) for (const k of e.pkgs) { const c = bySvc.get(k.svc) || { sz: 0, third: 0 }; c[k.maker]++; bySvc.set(k.svc, c); }
      const lines = [
        '# REQ-077 业务制作方 · 上线补标报告', '', `- 时间:${t.toLocaleString('zh-CN')}`, `- 迁移前备份:${backup}`,
        `- 共 ${done.length} 个项目、${pkgs} 个业务;标成「深圳」${pkgs - third} 个,「第三方」${third} 个(不填公司名)。`,
        '- 按出厂默认表:CGI 静帧、动画、沙盘模型、单元模型、3D VR/720、Sales Kit = 深圳;其余 = 第三方。',
        '- 只往每个服务包加了「制作方」这一位,别的一个字没动。PD / BD、负责 PM、后备 PM、Sales 之后可以在 Job Record 逐个改。',
        '- 回退:scripts\\req077-rollback.bat(只报告)/ --apply(去掉这一位和默认表设置)。', '',
        '## 按业务合计', '', '| 业务 | 深圳 | 第三方 |', '|---|---|---|',
        ...[...bySvc.entries()].map(([s, c]) => `| ${name(s)} | ${c.sz} | ${c.third} |`), '',
        '## 每个项目', '', '| 项目 | 编号 | 业务 → 制作方 |', '|---|---|---|',
        ...done.map((e) => `| ${e.name.replace(/\|/g, '/')} | ${e.serial || '—'} | ${e.pkgs.map((k) => `${name(k.svc)}${k.label ? `(${k.label.replace(/\|/g, '/')})` : ''} → ${MAKER_LABEL[k.maker][0]}`).join('、')} |`),
      ];
      fs.writeFileSync(report, lines.join('\n'), 'utf8');
    } catch (e) { console.warn('[REQ-077] 报告写不出来:', e); }
    console.log(`[REQ-077] 已给 ${done.length} 个项目的 ${pkgs} 个业务补上制作方(第三方 ${third} 个),报告:${report}`);
  }
  return { done: true, projects: done.length, pkgs, third, backup, report };
}
