/* ===== REQ-108 · 工程师版成长档案的「评估记录」(只读,不写库) =====
   文档 2.4:工程师关卡的签核、测验、级别变化;勾选的 PM 内容的评估。
   - 工程师自己的:定级(ep_place)、每一步的签核 / 测验 / 算通过(ep_rec)、技术方向的级别变化(eng_log)。
   - PM 的内容:勾选表里那 24 项对应的记录 —— 关 E0 多出来的两步、关 1 和业务的「了解」、管理模块的过关检查、PM 的出关考核。
     取消勾选以后做过的照样列(标「已取消勾选」,文档 2.3);没做过的不列。
   一条 = 一次评估的结果,新的在前。PM 线的人、没选职位级别的人没有这一份(null)。 */
import type Database from 'better-sqlite3';
import { readDirs } from './eng106';
import { engViewOf, onEngLine } from './path107';
import { picksOf } from './picks108';
import { getPositions, pickedStagesOf, pmViewOf } from './trainStore';
import { dirLabel, engSourceName } from '@/lib/eng106';
import { eStageName, pmStepState } from '@/lib/path107';
import { E0_EXTRA, PICK_BEHAV, PICK_CASE, PICK_EXIT, PICK_PROBE, type EngAssess } from '@/lib/picks108';
import { posName } from '@/lib/pos085';
import { lvName, type TrainConfig } from '@/lib/train';

type Db = Database.Database;
const has = (d: Db, t: string) => !!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const parse = <T,>(s: string | null | undefined, fb: T): T => { try { return s ? JSON.parse(s) as T : fb; } catch { return fb; } };

export function engAssess108(d: Db, user: string, cfg: TrainConfig, now: number): EngAssess[] | null {
  if (!onEngLine(d, user)) return null;
  const out: EngAssess[] = [];
  const dirs = readDirs(d);
  const dn = (k: string, lang: 'zh' | 'en') => dirLabel(dirs, k, lang);
  const positions = getPositions(d);

  /* —— 工程师自己的 —— */
  if (has(d, 'ep_place')) {
    for (const r of d.prepare('SELECT level, dirs, weeks, comment, by, at FROM ep_place WHERE user = ? ORDER BY id').all(user) as { level: string; dirs: string; weeks: number; comment: string; by: string; at: number }[]) {
      const ds = parse<string[]>(r.dirs, []);
      out.push({ src: 'place', zh: '关 E0 · 定级结果', en: 'Stage E0 · Placement', tone: 'ok', at: r.at, by: r.by, note: r.comment || '',
        resZh: `${posName(positions, r.level)} · ${ds.map((k) => dn(k, 'zh')).join('、')} · 学习期 ${r.weeks} 周`,
        resEn: `${posName(positions, r.level)} · ${ds.map((k) => dn(k, 'en')).join(', ')} · ${r.weeks}-week learning period` });
    }
  }
  const ev = engViewOf(d, user);
  if (ev) {
    for (const sg of ev.stages) {
      for (const st of [...sg.list, ...sg.dirs.flatMap((x) => x.steps)]) {
        for (const h of st.history) {
          if (!['quiz', 'sign', 'task', 'waive'].includes(h.kind) || h.status === 'submitted') continue;
          const sc = h.score != null ? ` ${h.score}` : '';
          const [rz, re, tone]: [string, string, EngAssess['tone']] = h.status === 'passed' ? [`通过${sc ? `(${h.score} 分)` : ''}`, `Passed${sc ? ` (${h.score})` : ''}`, 'ok']
            : h.status === 'failed' ? [`没通过${sc ? `(${h.score} 分)` : ''}`, `Not passed${sc ? ` (${h.score})` : ''}`, 'bad']
            : h.status === 'returned' ? ['退回', 'Returned', 'bad']
            : h.status === 'waived' ? [st.kind === 'test' ? '跳过' : '算通过', st.kind === 'test' ? 'Skipped' : 'Counted as passed', 'info']
            : [`${h.score ?? ''} 分(只记分)`, `${h.score ?? ''} (score only)`, 'info'];
          out.push({ src: 'eng', tone, at: h.doneAt ?? h.at, by: h.doneBy || h.by, note: h.comment || (h.status === 'waived' ? h.note : '') || '',
            zh: `${eStageName(sg, 'zh')} · ${st.zh}${st.dir ? ` · ${dn(st.dir, 'zh')}` : ''}`, en: `${eStageName(sg, 'en')} · ${st.en || st.zh}${st.dir ? ` · ${dn(st.dir, 'en')}` : ''}`, resZh: rz, resEn: re });
        }
      }
    }
  }
  if (has(d, 'eng_log')) {
    for (const r of d.prepare('SELECT dir, from_level, to_level, source, reason, at, by FROM eng_log WHERE user = ? ORDER BY id').all(user) as { dir: string; from_level: number; to_level: number; source: string; reason: string; at: number; by: string }[]) {
      out.push({ src: 'level', tone: r.to_level >= r.from_level ? 'ok' : 'bad', at: r.at, by: r.by, note: r.reason || '',
        zh: `级别变化 · ${dn(r.dir, 'zh')}`, en: `Level change · ${dn(r.dir, 'en')}`,
        resZh: `${lvName(r.from_level, 'zh')} → ${lvName(r.to_level, 'zh')}(${engSourceName(r.source, 'zh')})`, resEn: `${lvName(r.from_level, 'en')} → ${lvName(r.to_level, 'en')} (${engSourceName(r.source, 'en')})` });
    }
  }

  /* —— 勾选的 PM 内容 —— */
  const p = picksOf(d, cfg);
  const off = (key: string) => (p.on.has(key) ? {} : { off: true });
  const item = (key: string) => p.items.find((x) => x.key === key);
  if (has(d, 'tr_probe') && has(d, 'tr_case_ans') && has(d, 'tr_place_skip')) {
    const pr = d.prepare('SELECT score, right, total, at FROM tr_probe WHERE user = ?').get(user) as { score: number; right: number; total: number; at: number } | undefined;
    if (pr) out.push({ src: 'pm', tone: 'info', at: pr.at, by: user, note: '', zh: `关 E0 · ${E0_EXTRA.probe.zh}`, en: `Stage E0 · ${E0_EXTRA.probe.en}`, resZh: `${pr.score} 分(答对 ${pr.right} / ${pr.total},只记分)`, resEn: `${pr.score} (${pr.right} / ${pr.total} right, score only)`, ...off(PICK_PROBE) });
    const cs = d.prepare("SELECT total, comment, scored_by, scored_at FROM tr_case_ans WHERE user = ? AND kind = 'entry' AND scores IS NOT NULL ORDER BY id DESC LIMIT 1").get(user) as { total: number | null; comment: string; scored_by: string; scored_at: number | null } | undefined;
    if (cs && cs.scored_at) out.push({ src: 'pm', tone: 'info', at: cs.scored_at, by: cs.scored_by, note: cs.comment || '', zh: `关 E0 · ${E0_EXTRA.case.zh}`, en: `Stage E0 · ${E0_EXTRA.case.en}`, resZh: `${cs.total ?? 0} / 10 分`, resEn: `${cs.total ?? 0} / 10`, ...off(PICK_CASE) });
    for (const r of d.prepare('SELECT step, reason, by, at FROM tr_place_skip WHERE user = ? ORDER BY id').all(user) as { step: string; reason: string; by: string; at: number }[]) {
      if (r.step !== 'probe' && r.step !== 'case') continue;
      out.push({ src: 'pm', tone: 'info', at: r.at, by: r.by, note: r.reason || '', zh: `关 E0 · ${E0_EXTRA[r.step].zh}`, en: `Stage E0 · ${E0_EXTRA[r.step].en}`, resZh: '跳过', resEn: 'Skipped', ...off(r.step === 'probe' ? PICK_PROBE : PICK_CASE) });
    }
  }
  const stageItems = p.items.filter((x) => x.kind === 'stage');
  for (const sg of pickedStagesOf(d, user, stageItems.map((x) => x.ref), now, cfg)) {
    const it = stageItems.find((x) => x.ref === sg.key);
    if (!it) continue;
    for (const st of [...sg.steps, ...sg.gate]) {
      const l = st.history[st.history.length - 1];
      if (!l || l.status === 'submitted' || l.status === 'booked') continue;
      const ok = l.status === 'passed' || l.status === 'approved';
      out.push({ src: 'pm', tone: ok ? 'ok' : l.status === 'failed' || l.status === 'returned' ? 'bad' : 'info', at: l.doneAt ?? l.at, by: l.doneBy || l.by, note: l.comment || '',
        zh: `${it.zh} · ${st.def.zh}`, en: `${it.en} · ${st.def.en || st.def.zh}`,
        resZh: `${l.status === 'approved' ? '签核通过' : pmStepState(l.status, 'zh')}${l.score != null ? `(${l.score} 分)` : ''}`, resEn: `${l.status === 'approved' ? 'Signed off' : pmStepState(l.status, 'en')}${l.score != null ? ` (${l.score})` : ''}`, ...off(it.key) });
    }
    if ((sg.status === 'passed' || sg.status === 'exempt') && sg.passedAt) {
      out.push({ src: 'pm', tone: 'ok', at: sg.passedAt, by: '', note: '', zh: it.zh, en: it.en, resZh: sg.status === 'exempt' ? '免修' : '这一关通过', resEn: sg.status === 'exempt' ? 'Exempt' : 'Stage passed', ...off(it.key) });
    }
  }
  const pm = pmViewOf(d, user, now, cfg);
  for (const m of pm.exit?.mods || []) {
    const it = p.items.find((x) => x.kind === 'mod' && x.ref === m.id);
    for (const h of m.history) {
      const ok = h.result === 'pass';
      out.push({ src: 'pm', tone: ok ? 'ok' : 'bad', at: h.at, by: h.by, note: h.basis || '', zh: `${m.id} ${m.zh} · 过关检查`, en: `${m.id} ${m.en || m.zh} · Completion check`,
        resZh: ok ? '过关' : '没过', resEn: ok ? 'Passed' : 'Not passed', ...(it ? off(it.key) : {}) });
    }
  }
  const x = pm.exit;
  if (x) {
    const exitName = item(PICK_EXIT);
    const tag = exitName ? off(PICK_EXIT) : {};
    for (const a of x.exam.attempts) {
      if (a.doneAt == null) continue;
      out.push({ src: 'pm', tone: a.passed ? 'ok' : 'bad', at: a.doneAt, by: user, note: '', zh: 'PM 的出关考核 · 综合笔试', en: 'PM exit assessment · Written exam',
        resZh: `${a.passed ? '通过' : '没通过'}(${a.score ?? 0} 分)`, resEn: `${a.passed ? 'Passed' : 'Not passed'} (${a.score ?? 0})`, ...tag });
    }
    for (const [list, zh, en] of [[x.caseItem.history, 'PM 的出关考核 · 案例演练', 'PM exit assessment · Case exercise'], [x.retro.history, 'PM 的出关考核 · 实战复盘', 'PM exit assessment · Project retrospective']] as const) {
      for (const a of list) {
        if (a.status !== 'passed' && a.status !== 'failed') continue;
        out.push({ src: 'pm', tone: a.status === 'passed' ? 'ok' : 'bad', at: a.doneAt ?? a.at, by: a.doneBy || a.by, note: a.comment || '', zh, en,
          resZh: `${a.status === 'passed' ? '通过' : '没通过'}${a.score != null ? `(平均 ${a.score})` : ''}`, resEn: `${a.status === 'passed' ? 'Passed' : 'Not passed'}${a.score != null ? ` (average ${a.score})` : ''}`, ...tag });
      }
    }
  }
  /* 管理行为五项评分(每季度一条;勾选表里关掉以后「管理行为」那一块不再显示,已打的分留在这里) */
  if (has(d, 'tr_behav')) {
    for (const r of d.prepare('SELECT quarter, avg, passed, comment, by, at FROM tr_behav WHERE user = ? ORDER BY id').all(user) as { quarter: string; avg: number; passed: number; comment: string; by: string; at: number }[]) {
      const q = r.quarter.replace('-', ' ');
      out.push({ src: 'pm', tone: r.passed ? 'ok' : 'bad', at: r.at, by: r.by, note: r.comment || '', zh: `管理行为五项评分 · ${q}`, en: `Five management behaviours · ${q}`,
        resZh: `平均 ${r.avg}`, resEn: `Average ${r.avg}`, ...off(PICK_BEHAV) });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
