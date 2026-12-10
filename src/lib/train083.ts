/* REQ-083 · 新人培训的管理内容只给 PD / BD(含 FW:FW 的账号就是 PD 权限,不新增角色)。
   PM 只剩「我的培训」;带着人的再多一个「待我评估」(REQ-080 / 082 的「每周带教」「情境卡」各按各的规则,不在这里管)。
   这里只放前后端共用、不碰数据库的两件事:谁算管理的人;给其他人的路径配置只留用得到的部分。 */
import type { TrainConfig } from './train';

/* 能力矩阵、路径与评分表(含题库、出关考核设置、晋级条件、带教人和评审人)、6 个月课程、其他培训管理:只有 PD / BD。
   「能不能当带教人」(Senior PM / PM Director)不再让人多看到任何东西。 */
export const canManageTraining = (me: { admin: boolean }) => me.admin;

/* 不是 PD / BD 的人拿到的路径配置:只留「我的培训」「待我评估」用得到的部分。
   tracks = 自己和自己带的人正在走的路径('main' 和业务 key):带教人打分时要按步骤找到用哪张评分表。
   · 没在走的路径不给;
   · 6 个月课程只给自己参加的那几门,名单里只留自己(别人在不在名单里不给);
   · 晋级条件、带教人名单不给;出关考核由谁评(「我的培训」里写着)照旧;
   · 评分表、及格线、出关考核、必修模块照旧(答案和评分要点另按 REQ-068 的 redactKeys 规则,调用的人先处理好)。
   不改传进来的 cfg。 */
export function configForLearner(cfg: TrainConfig, me: string, tracks: Iterable<string>): TrainConfig {
  const keep = new Set(tracks);
  const courses = cfg.courses.filter((c) => c.participants.includes(me)).map((c) => ({ ...c, participants: [me] }));
  return {
    ...cfg,
    main: keep.has('main') ? cfg.main : [],
    biz: Object.fromEntries(Object.entries(cfg.biz).filter(([k]) => keep.has(k))),
    courses,
    coursesNote: courses.length ? cfg.coursesNote : { zh: '', en: '' },
    promo: [],
    assessors: { ...cfg.assessors, mentors: [] },
  };
}
