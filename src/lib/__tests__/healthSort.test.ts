/* 项目列表「健康」列排序。原来的排序表键是 ontrack / watch / late,和真正的健康值
   ok / risk / over 对不上:「正常」和「逾期」都落到兜底的 9,排在一起分不开。 */
import test from 'node:test';
import assert from 'node:assert/strict';

(globalThis as { require?: unknown }).require = (id: string) => { throw new Error(`unexpected require ${id}`); };
const { newProject, projectHealth, HEALTH_ORDER } = await import('../project.ts');
type Project = import('../types.ts').Project;

const pad = (n: number) => String(n).padStart(2, '0');
const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

/* 一个业务;end = 各阶段计划结束日相对今天(负数 = 已经过了);block = 把第一行标成卡住 */
let seq = 0;
function proj(end: number, block = false): Project {
  const p = newProject({ name: `P${++seq}`, client: 'C', services: ['cgi'], start: day(-60), owners: [] } as never) as Project;
  p.packages[0].schedule.filter((r) => !r.kind).forEach((r, i) => {
    r.s = day(end - 3); r.e = day(end); r.weeks = 1;
    r.status = block && i === 0 ? 'block' : 'todo';
  });
  return p;
}

/* 和 ProjectList 的比较函数同一个写法:dir 1 = 第一次点(▲),-1 = 第二次点(▼) */
const sortBy = <T>(xs: T[], rank: (x: T) => number, dir: 1 | -1) =>
  [...xs].sort((a, b) => (rank(a) < rank(b) ? -dir : rank(a) > rank(b) ? dir : 0));

test('排序表覆盖全部健康值,每个值名次不同(不会再有值落到兜底)', () => {
  assert.deepEqual(Object.keys(HEALTH_ORDER).sort(), ['completed', 'ok', 'over', 'risk']);
  assert.equal(new Set(Object.values(HEALTH_ORDER)).size, 4);
});

test('真实项目:逾期 / 预警 / 正常 各自分开,第一次点逾期在最前', () => {
  const over = proj(-5), risk = proj(30, true), ok = proj(30);
  assert.equal(projectHealth(over), 'over');
  assert.equal(projectHealth(risk), 'risk');
  assert.equal(projectHealth(ok), 'ok');

  const list = [ok, over, risk];
  const rank = (p: Project) => HEALTH_ORDER[projectHealth(p)];
  assert.deepEqual(sortBy(list, rank, 1).map(projectHealth), ['over', 'risk', 'ok']);
  assert.deepEqual(sortBy(list, rank, -1).map(projectHealth), ['ok', 'risk', 'over']);
});

test('第一次点:逾期 → 预警 → 正常 → 已完成;第二次点反过来;同一档保持原顺序', () => {
  const hs = ['ok#1', 'completed#1', 'over#1', 'risk#1', 'ok#2', 'over#2'];
  const rank = (s: string) => HEALTH_ORDER[s.split('#')[0] as keyof typeof HEALTH_ORDER];
  assert.deepEqual(sortBy(hs, rank, 1), ['over#1', 'over#2', 'risk#1', 'ok#1', 'ok#2', 'completed#1']);
  assert.deepEqual(sortBy(hs, rank, -1), ['completed#1', 'ok#1', 'ok#2', 'risk#1', 'over#1', 'over#2']);
});
