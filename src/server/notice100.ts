/* ===== REQ-100 · 管理案例题交了以后的提醒(服务端)=====
   · 不改任何原有的表和规则:谁能打分、五问都打才能保存、定级结果保存(或这次测评结束)以后分数不能再改 —— 都还是 REQ-093 的那一套。
   · 只加一张小表 tr_seen100(谁、哪一份作答、看到的是哪一次打的分、什么时候看的)和一个设置 since100(这个功能上线的时间)。
     上线前打过的分不给本人补出「已打分」那一行。
   · 提醒是现算的,不存;「谁先打完大家的一起消失」就是因为大家算的是同一份现状。 */
import type Database from 'better-sqlite3';
import { emptyN100, pickN100, unseen100, type Fact100, type N100, type N100Item } from '../lib/notice100';
import type { TrainConfig } from '../lib/train';
import { placeViews, readCases } from './place093';
import { getConfig, trainUsers, viewOf } from './trainStore';

type Db = Database.Database;
export const SEEN_TABLE_100 = 'tr_seen100';
export const SINCE_KEY_100 = 'since100';

const hasTable = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);

export function ensure100(d: Db, now: number) {
  d.exec(`CREATE TABLE IF NOT EXISTS ${SEEN_TABLE_100} (user TEXT NOT NULL, ans INTEGER NOT NULL, scored_at INTEGER NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (user, ans))`);
  if (hasTable(d, 'app_settings') && !d.prepare('SELECT 1 FROM app_settings WHERE key = ?').get(SINCE_KEY_100)) {
    d.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(SINCE_KEY_100, String(now));
  }
}
export const since100 = (d: Db): number => {
  if (!hasTable(d, 'app_settings')) return 0;
  return Number((d.prepare('SELECT value FROM app_settings WHERE key = ?').get(SINCE_KEY_100) as { value: string } | undefined)?.value) || 0;
};

/* 现在有哪些「交了、这一次还没结束」的案例题。只算可能要提醒的那几个人(交了没打分的、在职测评打了分还没填结果的),
   每个人用和页面同一个 placeViews 算,所以和「待我评估」「入职定级」页签看到的永远一致。
   listed = 培训名单里的人(和「待我评估」同一份:server/train062.ts 的 matrixPeople),调用的人传进来 */
export function facts100(d: Db, now: number, listed: ReadonlySet<string>, cfg: TrainConfig = getConfig(d)): Fact100[] {
  if (!hasTable(d, 'tr_case_ans')) return [];
  const users = trainUsers(d);
  const active = new Set(users.filter((u) => !u.disabled && !u.deleted).map((u) => u.name));
  const cand = (d.prepare(`SELECT DISTINCT a.user AS user FROM tr_case_ans a LEFT JOIN tr_review r ON r.id = a.review
    WHERE a.submitted_at IS NOT NULL AND (a.scores IS NULL OR (a.kind = 'review' AND r.status = 'open'))`).all() as { user: string }[]).map((r) => r.user).filter((n) => listed.has(n));
  if (!cand.length) return [];
  const cases = readCases(d, cfg.mods.map((m) => m.id));
  const out: Fact100[] = [];
  for (const name of cand) {
    const u = users.find((x) => x.name === name)!;
    for (const pv of placeViews(d, cfg, cases, viewOf(d, name, now, cfg), false)) {
      const c = pv.case;
      if (pv.status !== 'open' || !c.id || (c.state !== 'submitted' && c.state !== 'scored')) continue;
      out.push({
        user: name, mentor: u.mentor && active.has(u.mentor) ? u.mentor : '',
        entry: pv.kind !== 'review', review: pv.review, ans: c.id, open: true,   // REQ-108:工程师关 E0 里的案例题(kind = eng)和入职定级一样,打完分就没有「结果待填」
        state: c.state, submittedAt: c.submittedAt || 0, scoredBy: c.scoredBy, scoredAt: c.scoredAt, total: c.total,
      });
    }
  }
  return out;
}

/* 本人:打完分、他还没看过的(入职定级的那一份 + 每次没取消的在职测评的那一份) */
function scoredMine(d: Db, me: string): N100Item[] {
  if (!hasTable(d, 'tr_case_ans') || !hasTable(d, SEEN_TABLE_100)) return [];
  const since = since100(d);
  const rows = d.prepare(`SELECT a.id, a.kind, a.review, a.total, a.scores, a.scored_at, r.status AS rstatus FROM tr_case_ans a LEFT JOIN tr_review r ON r.id = a.review
    WHERE a.user = ? AND a.submitted_at IS NOT NULL ORDER BY a.id DESC`).all(me) as { id: number; kind: string; review: number | null; total: number | null; scores: string | null; scored_at: number | null; rstatus: string | null }[];
  const seen = new Map((d.prepare(`SELECT ans, scored_at FROM ${SEEN_TABLE_100} WHERE user = ?`).all(me) as { ans: number; scored_at: number }[]).map((r) => [r.ans, r.scored_at]));
  const latest = new Set<string>();
  const out: N100Item[] = [];
  for (const r of rows) {
    const key = r.kind === 'review' ? `r${r.review}` : 'entry';
    if (latest.has(key)) continue;   // 页面上显示的是每一次的最后一份
    latest.add(key);
    if (r.kind === 'review' && r.rstatus === 'cancelled') continue;
    if (!r.scores || !unseen100(r.scored_at, since, seen.get(r.id))) continue;
    out.push({ kind: 'scored', user: me, entry: r.kind !== 'review', review: r.kind === 'review' ? r.review : null, ans: r.id, at: r.scored_at || 0, total: r.total });
  }
  return out.sort((a, b) => a.at - b.at || a.ans - b.ans);
}

/* 我现在的提醒。canReview = 我能给谁打分(带的人;PD / BD:所有人)—— 不能打分的人不会收到别人的提醒 */
export function notices100(d: Db, me: { name: string; admin: boolean; mentees: string[] }, now: number, listed: ReadonlySet<string>, cfg?: TrainConfig): N100 {
  const out = emptyN100();
  const facts = facts100(d, now, listed, cfg).filter((f) => me.admin || me.mentees.includes(f.user));
  Object.assign(out, pickN100(facts, me));
  out.scored = scoredMine(d, me.name);
  return out;
}

/* 本人打开了自己的成长档案:现在这几条「已打分」记成看过了 */
export function markSeen100(d: Db, me: string, now: number): number {
  const list = scoredMine(d, me);
  const put = d.prepare(`INSERT INTO ${SEEN_TABLE_100} (user, ans, scored_at, at) VALUES (?, ?, ?, ?) ON CONFLICT(user, ans) DO UPDATE SET scored_at = excluded.scored_at, at = excluded.at`);
  for (const n of list) put.run(me, n.ans, n.at, now);
  return list.length;
}

/* 改名:跟着改 */
export function rename100(d: Db, oldName: string, newName: string) {
  if (!hasTable(d, SEEN_TABLE_100)) return;
  d.prepare(`UPDATE ${SEEN_TABLE_100} SET user = ? WHERE user = ?`).run(newName, oldName);
}

/* 回退:删那张小表和 since100 这个设置。两样都只是「提醒看过没有」,删了不丢任何打分、作答、定级结果 */
export function rollback100(d: Db, apply: boolean): { table: boolean; rows: number; since: number } {
  const table = hasTable(d, SEEN_TABLE_100);
  const rows = table ? (d.prepare(`SELECT COUNT(*) AS n FROM ${SEEN_TABLE_100}`).get() as { n: number }).n : 0;
  const since = since100(d);
  if (apply) {
    d.exec(`DROP TABLE IF EXISTS ${SEEN_TABLE_100}`);
    if (hasTable(d, 'app_settings')) d.prepare('DELETE FROM app_settings WHERE key = ?').run(SINCE_KEY_100);
  }
  return { table, rows, since };
}
