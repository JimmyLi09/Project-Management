import { NextRequest, NextResponse } from 'next/server';
import { insertKpiRules } from '@/server/db';
import { kpiRuleVersions, setSince063, since063 } from '@/server/kpiRules';
import { currentUser } from '@/server/session';
import { canAdmin, identityOf } from '@/lib/permissions';
import { DEFAULT_KPI_RULES, validateKpiRules } from '@/lib/kpi';
import { getDb } from '@/server/db';
import { getSwitches, scopeOf, since070Day } from '@/server/kpi070';
import { getConfig, getPositions, trainUsers } from '@/server/trainStore';
import { listFor } from '@/server/training';
import { Q_KEYS } from '@/lib/qualityRules';
import { hasProfile096 } from '@/server/profile096';

/* REQ-037: KPI 规则。
   GET  — 所有登录用户(每个人的 KPI 看板都要按规则算分)。REQ-063 起顺带回修改记录的上线日。
   POST — 仅 PD / BD:权重和阈值是全公司口径。写新版本,老版本留着。
          REQ-063:只带 since063(不带 rules)= 改修改记录的上线日(不是规则版本,不留历史)。 */
export async function GET() {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  /* REQ-070:上线日、两个开关(PM 看自己一行 / Sales 看全部)、这个人能不能进 KPI 看板 */
  const d = getDb(), sw = getSwitches(d);
  /* REQ-085:职位清单(名字、下一级)—— 区间按职位存,显示区间、级别下拉都要它;只是职位的名字,所有登录用户都给 */
  return NextResponse.json({ versions: kpiRuleVersions(), builtin: DEFAULT_KPI_RULES, since063: since063(), since070: since070Day(d), kpi070: sw, kpiScope: scopeOf(identityOf(user), sw),
    positions: getPositions(d).map((p) => ({ key: p.key, name: p.name, next: p.next, line: p.line })),   // REQ-105:带上线
    /* REQ-096:这个账号有没有成长档案(「PM 成长」第一个页签出不出现)。只是一个是 / 否 */
    growthProfile: hasProfile096(d, user),
    /* REQ-101:页签还要看的两样(都只是一个是 / 否)—— 名下有没有带教对象(有 = 多一个「我带的人」);
       有没有 REQ-036 指派给他的旧培训路径(没有成长档案的账号有了才留「培训 › 我的培训」) */
    growthMentor: trainUsers(d).some((u) => u.mentor === user.name && !u.deleted),
    growthLegacy: !canAdmin(identityOf(user)) && listFor(identityOf(user)).paths.length > 0,
    /* REQ-098:「质量分的项 → 建议补训的模块」对应表可以选的管理模块(名字、停用没有)。只给 PD / BD(只有他们改规则) */
    mods: canAdmin(identityOf(user)) ? getConfig(d).mods.map((m) => ({ id: m.id, zh: m.zh, en: m.en || m.zh, off: !!m.off })) : [] });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: '未登录' }, { status: 401 });
  if (!canAdmin(identityOf(user))) return NextResponse.json({ error: '仅 PD / BD 可修改 KPI 规则' }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { rules?: unknown; effectiveFrom?: string; note?: string; since063?: string } | null;
  if (body && body.since063 !== undefined && body.rules === undefined) {
    const day = String(body.since063 || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NextResponse.json({ error: '上线日格式应为 YYYY-MM-DD' }, { status: 400 });
    setSince063(day);
    return NextResponse.json({ ok: true, since063: day });
  }
  /* REQ-085:加出来的职位也有区间,报错时用职位的名字 */
  const v = validateKpiRules(body?.rules, Object.fromEntries(getPositions(getDb()).map((p) => [p.key, p.name])));
  if (!v.ok) return NextResponse.json({ error: v.error }, { status: 400 });
  /* REQ-098:对应表里的模块要在模块库里 */
  const modIds = new Set(getConfig(getDb()).mods.map((m) => m.id));
  const gone = [...new Set(Q_KEYS.flatMap((k) => v.rules.quality.fixMap[k]))].filter((id) => !modIds.has(id));
  if (gone.length) return NextResponse.json({ error: `建议补训的对应表里有模块库里没有的模块：${gone.join('、')} / The remedial mapping uses modules that are not in the module library: ${gone.join(', ')}` }, { status: 400 });
  const eff = String(body?.effectiveFrom || '').slice(0, 10);
  if (eff && !/^\d{4}-\d{2}-\d{2}$/.test(eff)) return NextResponse.json({ error: '生效日格式应为 YYYY-MM-DD' }, { status: 400 });

  const version = insertKpiRules(JSON.stringify(v.rules), eff, String(body?.note || '').slice(0, 200), user.name);
  return NextResponse.json({ ok: true, version, versions: kpiRuleVersions() });
}
