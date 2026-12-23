# 需求:左边菜单四项合成「PM 成长」;4 个内置职位改名;Sales 不看 KPI

- **需求编号**:REQ-090
- **所属系统**:Project-Management(项目协作台 · 导航 / 新人培训 / KPI 看板)
- **状态**:已确认
- **创建日期**:2026-12-22
- **优先级**:P1
- **来源**:
  - JM 1222:「重点把知识库,新人培训,KPI 看板,以及团队培训计划这四个部分做成可以互相关联的部分。」选定:左边菜单**合成一个「PM 成长」**;**Sales 可以不用看** KPI;白板上「平台上现在叫 PM Director,统一改成 Project Director 吗?」答:**改**。
- **原型**:`docs/requirements/assets/090-099-PM成长_四块关联_原型_v2.html`,左边菜单和顶上页签;「⑤ KPI 看板」。
- **关联**:总览 `_总览-1222-PM成长整合.md`;REQ-051(权限表)、REQ-070(KPI 开关)、REQ-080(页签记在网址里)、REQ-083(培训页签谁看得到)、REQ-085(职位清单)。

## 1. 现状(查代码确认,main `6d18bfc`)
- 左边菜单(`src/components/App.tsx`)有四项:`knowledge` 知识库、`training` 新人培训、`teamtrain` 团队培训规划、`kpi` KPI 看板。前三项所有账号都有;KPI 看板 PD / BD 有,PM / Sales 看开关(`kpiScope`)。
- KPI 开关(`kpi070store.ts` 的 `pmOwn`、`salesAll`):服务器上现在两个都是开。PM 进 KPI 看板看到 `KpiLimited`(只有自己的质量分);Sales 看到全部 PM 的质量分,并在这一页填「Sales 季度反馈」(`SalesFbForm`);「我的待办」里有填反馈的提醒(`Kpi070Todos`)。
- 新人培训的页签记在网址里(`?v=training&s=coach`)。
- 4 个内置职位(`src/lib/pos085.ts`):Project Coordinator、PM、Senior PM、PM Director,key 是 `coord / pm / senior / director`;名称存在 `tr_config` 的 `positions` 一行里,内置的不能改名。`train.ts` 的 `PM_LEVELS`、`kpi.ts` 的 `PM_LEVEL_NAME` 也写着这几个名字。

## 2. 功能说明

### 2.1 菜单
- 左边菜单的「知识库」「新人培训」「团队培训规划」「KPI 看板」四项去掉,换成一项「**PM 成长**」(英文 PM Growth),位置在原来「知识库」那里。
- 点进去,页面顶上一排页签:

  | 页签 | 内容 | 谁看得到 |
  |---|---|---|
  | 知识库 | 原「知识库」整页 | 和现在一样(所有账号) |
  | 培训(PD / BD 显示「培训管理」) | 原「新人培训」整页,它自己的子页签在下面第二排 | 和现在一样(REQ-083 的规则) |
  | 团队培训规划 | 原「团队培训规划」整页 | 和现在一样(所有账号) |
  | KPI 看板 | 原「KPI 看板」整页 | PD / BD |
  | 我的 KPI | 原 `KpiLimited`(只有自己的质量分) | PM,且「PM 看自己的」开关开着。**过渡用**:REQ-096 做完后并进「我的成长」,这个页签去掉 |

- 进「PM 成长」默认打开的页签:PD / BD = 培训管理;其他人 = 培训(REQ-096 做完后都改成成长档案 / 我的成长)。
- 页签记在网址里,刷新、收藏、手机书签都能回到同一页。**旧网址继续能用**:`?v=knowledge`、`?v=training`(含 `&s=coach`、`&s=coach:名字` 等)、`?v=teamtrain`、`?v=kpi` 自动落到新位置的同一页。
- 平台里指向这四页的入口(总览、我的待办里的「去看」、知识库里的情境卡入口、团队培训规划里的链接等)都要落到新位置。
- 四个模块页面本身的内容、权限、接口这一条都不动。

### 2.2 Sales 不看 KPI
- Sales 不再能进 KPI 看板:没有页签,直接打网址显示「没有权限」,质量分的接口对 Sales 不下发 PM 的分数。
- 「规则设置 · KPI 规则」里「Sales 看全部」这个开关去掉;已存的值不删,只是不再读。
- **Sales 季度反馈照填**(它是质量分的材料,不能断):入口改到「我的待办」里那条提醒,点开直接是反馈表;Sales 只看得到自己填过的,看不到任何分数。

### 2.3 职位改名
- 4 个内置职位只改显示名,key 不变:

  | key | 原来 | 改成 |
  |---|---|---|
  | coord | Project Coordinator | Project Coordinator(不变) |
  | pm | PM | Project Manager |
  | senior | Senior PM | Senior Project Manager |
  | director | PM Director | Project Director |

- 平台上所有显示职位级别的地方(能力矩阵、管理职位、晋级条件、KPI 看板、规则设置的级别区间、提示文案)跟着变,中英文界面都用这几个英文名。
- 升级时把已存的职位清单里这 3 个内置职位的名称更新一次;自己加的职位(Engineer 等)不动;每个人的职位级别(存的是 key)不动。
- 用户管理里每个人手填的「职位」文字(例如 JM 的「Senior PM」)不是这个字段,不改。

### 2.4 数据
- 不加表。升级时改一次 `tr_config.positions` 里 3 个名称(先备份原值)。
- 回退脚本:把 3 个名称改回去。菜单和 Sales 的改动退代码即可。

## 3. 验收标准
- [ ] 任何账号:左边菜单没有「知识库」「新人培训」「团队培训规划」「KPI 看板」,有「PM 成长」;菜单其他项的顺序不变。
- [ ] 总监 PD:顶上 4 个页签(知识库、培训管理、团队培训规划、KPI 看板),每页内容和升级前一样。
- [ ] JM(PM):知识库、培训、团队培训规划、我的 KPI;「我的 KPI」里只有自己的质量分。把「PM 看自己的」开关关掉后,「我的 KPI」消失。
- [ ] Candy(Sales):只有知识库、培训、团队培训规划;直接打 `?v=kpi` 显示没有权限;调质量分接口拿不到任何 PM 的分数。
- [ ] Candy 的「我的待办」里有季度反馈的提醒,点开能填、能保存;PD 在 KPI 看板里看得到她填的。
- [ ] 旧网址 `?v=knowledge`、`?v=training&s=coach`、`?v=teamtrain`、`?v=kpi` 都打开对应的页;手机上原来存的「每周带教」书签还能用。
- [ ] 总览、我的待办、知识库里原来跳到这四页的入口都还能跳到。
- [ ] 能力矩阵、管理职位、晋级条件、KPI 看板里显示 Project Manager、Senior Project Manager、Project Director;JM、Skye、Kian Lim 仍是 Senior(key `senior`),区间 90 – 120 不变;Engineer 不变。
- [ ] 升级前后,每个人的关卡状态、能力矩阵、KPI 数字完全一样。
- [ ] 所有新文案中英两套。回退脚本在测试库跑一遍:3 个名称回到原来的。

## 4. 落地说明
(开发完成后由 Claude Code 补。)
