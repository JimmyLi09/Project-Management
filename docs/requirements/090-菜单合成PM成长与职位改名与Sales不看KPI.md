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

分支 `feat/req090-pm-growth-nav`(base main `8dc4f1f`)。**不加表、不加字段**;数据上只有一件事:升级时把已存的职位清单里 3 个内置职位的名称改一次(原值留底,有回退脚本)。

### 4.1 做了什么(对着第 2 节)

**菜单**
- 左边菜单的四项换成一项「PM 成长 / PM Growth」,就在原来「知识库」的位置;其他项和顺序不动(用升级前、升级后两个版本各开一遍,逐个账号比过)。
- 进去以后顶上一排页签(`src/components/GrowthTabs.tsx`;谁看得到哪几个由 `src/lib/growth090.ts` 的 `growthTabs` 一处决定,页面和单元测试用同一份):

  | 账号 | 页签 |
  |---|---|
  | PD / BD(含 FW) | 知识库、培训管理、团队培训规划、KPI 看板 |
  | PM(开关开着) | 知识库、培训、团队培训规划、我的 KPI |
  | PM(开关关着)、Sales、Finance、Engineer、其他 | 知识库、培训、团队培训规划 |

- 默认页签:都是培训(PD / BD 叫「培训管理」)。页面标题跟着页签变:「PM 成长 · 培训管理」「PM 成长 · 我的 KPI」……;副标题还是那一页原来的。
- 培训自己的子页签(我的培训、待我评估、每周带教……)在下面第二排,和以前一样。
- 四个模块页面本身(内容、权限、接口)没有改;用升级前后两个版本对同一份库取数,PD / JM / Alice Lee / Eric / Candy 的 `/api/train`、`/api/kb`、`/api/team-training`、`/api/coach`、`/api/coach-cards`、`/api/kpi-quality`、`/api/kpi-rules`、`/api/train-biz`、`/api/kpi-quality/todo` 返回逐字比过,除了职位名称(和接口里带的「现在几点」)一个字不差。

**Sales 不看 KPI**
- `src/server/kpi070.ts` 的 `scopeOf`:Sales 一律没有范围 → 质量分接口 `GET /api/kpi-quality` 对 Sales 是 **403**(「Sales 不看 KPI 看板;季度反馈在「我的待办」里填」),`/api/kpi-rules` 下发的 `kpiScope` 是空。页面上没有 KPI 页签,直接打 `?v=kpi` 或 `?v=mykpi` 显示「没有权限」。
- 「规则设置 · KPI 规则」里「Sales 看全部」的勾去掉了,只剩「PM 看自己的」。`app_settings` 里 `kpi070` 那一行存着的 `salesAll` **没有删**,以后保存「PM 看自己的」时也原样带着(退回旧代码,Sales 又能看,和升级前一样)。
- **Sales 季度反馈照填**:入口在「我的待办」里「季度反馈(给 PM)」这一块(`Kpi070Todos.tsx`)。上个季度还有没填的 → 黄底提醒、带数字、表直接展开;都填了 → 收着,点「查看 / 修改」再开。列出所有在用的 PM,填过的打 ✓,点开能看到自己上次填的、可以改。本季度和上个季度可以切。这一块不显示任何分数。
- KPI 看板原来给 Sales 的那张反馈表拿掉了(Sales 进不来);PD / BD 在 KPI 看板点开某个 PM,照旧看得到「Sales 的反馈」。

**职位改名**
- `src/lib/pos085.ts` 的内置清单、`train.ts` 的 `PM_LEVELS`、`kpi.ts` 的 `PM_LEVEL_NAME`、REQ-062 迁移报告里的名字、几处提示文案都改成 Project Manager / Senior Project Manager / Project Director。key(`coord / pm / senior / director`)、季度积分区间、晋级条件、可当带教人、下一级都没动。
- 升级时(`src/server/req090.ts` 的 `migrate090`,在 `db.ts` 里 REQ-087 之后调用,只跑一次):把 `tr_config` 里 `positions` 这一行存着的 3 个名称改掉。**只改「key 是这 3 个、名称正好是旧名字」的**;Coordinator、Engineer、PD / BD 自己加的职位不碰。原来那一行的值存在 `meta` 的 `mig.req090.positionsPrev`,另写一份 `data\migrations\090-positions-<时间>.md`。库里还没有这一行(从没点过「管理职位」的保存)时什么都不做 —— 页面本来就按代码里的名字显示。
- 用户管理里每个人手填的「职位」文字不改(侧栏左下角名字下面那一行,例如 JM 的「Senior PM」,就是这个字段)。

**回退**
- `scripts\req090-rollback.bat`(`.ts`):不带参数只报告;`--apply` 先在线备份到 `data\backups\pre-req090-rollback-<时间>.db`,把 3 个名称改回去(只改现在正好是新名字的),去掉「已经改过」的记号,写报告和 JSON。升级之后 PD / BD 在「管理职位」里加的职位、改的设置都留着。菜单和 Sales 的改动没有数据,退代码就回去。

### 4.2 由开发决定的 / 文档没写到的(★ = 请确认)

1. **网址**:四页的网址**没有换**,还是 `?v=knowledge`、`?v=training&s=…`、`?v=teamtrain&s=…`、`?v=kpi` —— 它们现在就是「PM 成长」里那一页的网址,所以旧书签、手机书签、站内所有入口都不用改,也不存在「跳转」这一步。新加两个:`?v=growth`(= 侧栏那一项,打开默认页签)、`?v=mykpi`(PM 的「我的 KPI」)。PM 打开旧的 `?v=kpi` 落在「我的 KPI」。
2. **Sales 读回自己填的反馈**:原来是从 KPI 看板的数据里带出来的,Sales 进不了看板以后要另给一个口子 → 新接口 `GET /api/kpi-quality/sales-fb`,**只给 Sales**(其他角色 403),只返回 3 样:可填的季度、在用的 PM 名单、她自己填过的。保存还是原来的 `POST /api/kpi-quality {op:'salesFb'}`,没有改。
3. ★ **「我的待办」里这一块一直在**(只要平台上有 PM):文档只写了「提醒」。提醒只在上个季度有没填的时候出现;但只留提醒的话,Sales 填完以后就没有地方看、改自己填过的,本季度的也没处填,所以平时留一行收着的「季度反馈(给 PM)· 已填 x / y 位」。如果只想要提醒、不想平时占一行,告诉我。
4. **「PM 看自己的」关掉以后**:PM 没有「我的 KPI」页签;直接打 `?v=kpi` 显示「没有权限 ·「我的 KPI」还没有对 PM 开放(规则设置 → KPI 规则 →「PM 看自己的」)」;接口 403(原来就是)。
5. **Finance、Engineer(member)、viewer**:和升级前一样没有 KPI 页签(原来菜单里就没有这一项),接口 403。
6. **改了两个旧测试文件**(按设计):`req070server.test.ts`(Sales 现在是 403;开关只管 `pmOwn`)、`req085.test.ts`(内置职位的名字)。其他测试一条没动。
7. **「新人培训」这四个字**:菜单和页签上没有了。页面里描述新人期的句子(例如团队培训规划里「新人培训:第 3 / 12 周」)是内容不是菜单,按「四个模块页面本身不动」没有改;指路的文案(「在 新人培训 → … 里」)都改成了「PM 成长 → 培训 → …」。

### 4.3 升级前后对数(总览 §4:每个人的关卡状态、级别、KPI 数字完全一样)

- 新加一个只读脚本 `scripts\req090-snapshot.bat`(`.ts`),**REQ-090 – 099 每一条都用它**:把数据库在线备份到系统临时目录,在副本上按平台自己的算法(PD 打开「培训管理」和「KPI 看板」拿到的数)导出每个人的关卡 / 步骤状态、各业务级别、职位级别、带教人、新人期、出关考核 4 项、晋级检查,和 KPI 看板每一行(积分、5 个指标、质量分、区间、晋级三条件)。正式的库一个字节不写,不用停平台。
  - 不带参数:导出一份到 `data\migrations\090-snapshot-<时间>.json`。
  - `--like <之前那份>`:按之前那份的时间点再导出一份并逐项比(「第几周」「超了几天」这类跟时间走的数才比得了);有不一样的一行一行列出来,并以错误码退出。
  - `--compare A B`:只比两份。
- **这次怎么验的**:用升级前的代码(main `8dc4f1f`)通过接口造了两份库 ——「几乎空」(照服务器现在的样子:FW、JM、Skye、Kian Lim、Beatrice、Alice Lee、Kai Sheng、Dylan、Candy、Fiona、Eric;三位新人关 0 超过 17 天;题库 0 题;知识库 10 篇;KPI 两个开关都开)和「有数据」(另加演示数据、题库、定级、过关 / 没过的模块分、轨道、Sales 反馈、每月改进项、季度评估)。两份都补了带原因的修改记录,让 KPI 看板有质量分可比。先用**升级前的代码**导出,再用**这一版代码**在同一份库上导出并比:

  | 库 | 人数 | KPI 行数 | 结果 |
  |---|---|---|---|
  | 几乎空 | 7 → 7 | 4 → 4 | 完全一样 ✓ |
  | 有数据 | 9 → 9 | 5 → 5 | 完全一样 ✓ |

- **要知道的一点**:脚本用的是「磁盘上现在这一版代码」的算法。在服务器上,「更新前跑一次 → 更新 → 带 `--like` 再跑一次」比的是**新旧两版代码在同一份真实数据上算出来的数**,前提是更新前那一次用的是旧代码 —— 而这个脚本是 REQ-090 才带进来的。所以 REQ-090 这一次在服务器上没法做「旧代码 vs 新代码」的对比(这一步我在测试库上做了,见上表);从 REQ-091 起,每次更新前先跑一次,更新后带 `--like` 再跑,就是真数据上的新旧对比。REQ-090 上线后先跑一次、留一份底。

### 4.4 测试

- 单元测试:`src/lib/__tests__/req090.test.ts` 8 条(各角色的页签、旧网址落在哪、Sales 接口 403 且 `salesAll` 存值不丢、Sales 反馈 填 / 读回 / PD 看得到 / 别人调读回接口 403、名称对应表、升级只改该改的、回退、没有那一行时什么都不做)。
- 全部单元测试 `npm test`:**718 条全过**(原 710 条 + 新 8 条;含 REQ-061 / 062 / 068 / 069 / 070 / 080 – 088 的全部用例)。`tsc` 无错,`next build` 通过。
- 端到端(Playwright,新旧两个版本各起一个服务对着比;「几乎空」「有数据」两份库各跑一遍):**128 / 128、128 / 128 全过**。覆盖验收清单每一条:
  - 8 个账号(pd、fw、jm、skye、candy、fin、eric、alice)的菜单:没有那四项、有「PM 成长」、其他项和顺序与升级前逐项一样。
  - 每个账号看到的页签;PD 的页签文字、默认页、标题;JM 的叫「培训」。
  - 接口返回和升级前逐字比(4.1 里列的那些)。
  - 旧网址 6 个 + `?v=training&s=coach:Alice Lee` + `?v=teamtrain&s=sg`;手机 390 宽「每周带教」书签能用、不横向滚动。
  - JM「我的 KPI」只有自己一行(页面和接口);PD 在规则设置里关掉开关 → 页签消失、`?v=kpi` 没有权限、接口 403;再打开 → 回来。库里存的是 `{pmOwn:false, salesAll:true}`(`salesAll` 没丢)。
  - Candy:`?v=kpi`、`?v=mykpi` 没有权限;质量分接口 403(升级前是 200、看全部);Finance / Engineer 403;读回接口对 PD / PM / Finance / Engineer 403。
  - Candy 在「我的待办」填 Skye 的反馈 → 保存 → 打 ✓ → 再点开内容还在 → PD 的 KPI 看板数据和页面上都看得到这条。
  - 入口:总览「本月 3 个数」→ KPI 看板;我的待办的培训提醒 → 培训;知识库的情境卡入口 → 培训 · 情境卡;团队培训规划里某个人的「每周带教 →」→ 培训 · 每周带教;KPI 看板「KPI 标准说明」→ 知识库。**没点到的两个**:总览 / 我的待办里的「团队培训提醒」和「每周带教提醒」—— 两份测试库里当时都没有这两条提醒,所以没有点;它们跳去的网址(`?v=teamtrain&s=…`、`?v=training&s=coach…`)本身都测过,代码也没改。
  - 职位名:能力矩阵(JM、Skye、Kian Lim = Senior Project Manager,key 仍是 `senior`;Beatrice = Project Manager;Dylan 没有级别;下拉里没有旧名字)、管理职位(4 个内置不能改名,Senior 90 – 120,Engineer 可改)、晋级条件、KPI 看板、规则设置的级别区间。
  - 英文界面:PM Growth;Knowledge / Training admin(PM 是 Training)/ Team training / KPI Board / My KPI;No access;Quarterly feedback。
  - 升级的数据:3 个名称改了、原值留底、每个人的职位级别一个没动、没有多出表、`salesAll` 存值还在。
  - 回退脚本在测试库跑了一遍:不带参数不写库;`--apply` 后 3 个名称回到 PM / Senior PM / PM Director,Engineer 不动,有备份和报告;再用**升级前的代码**起服务:正常,职位名是旧的,Sales 又能看 KPI,她在新版里填的反馈还在。

### 4.5 截图(`docs/requirements/assets/090-截图/`)

| 文件 | 内容 |
|---|---|
| `090-01-菜单-PD.png` | 左边菜单只剩「PM 成长」一项 |
| `090-02-PD-培训管理.png` | PD:4 个页签,默认「培训管理」,子页签在第二排 |
| `090-03-手机-每周带教.png` | 手机 390 宽,旧书签 `?v=training&s=coach` |
| `090-04-JM-我的KPI.png` | JM「我的 KPI」只有自己一行 |
| `090-05-规则设置-开关.png` | KPI 规则里只剩「PM 看自己的」 |
| `090-06-Candy-没有权限.png` | Sales 直接打 `?v=kpi` |
| `090-07-Candy-待办-季度反馈.png` | Sales 在「我的待办」里填季度反馈 |
| `090-07b-PD-看到Sales的反馈.png` | PD 在 KPI 看板里看到她填的 |
| `090-08-能力矩阵-职位名.png`、`090-09-管理职位.png`、`090-10-KPI看板-职位名.png` | 新的职位名称 |
| `090-11-英文.png` | 英文界面 |

### 4.6 上线后

- 只跑 `scripts\update.bat`,确认 `.next\BUILD_ID` 是今天的;用 pd 登录一次(升级那一下这时才发生),看 `data\migrations\090-positions-<时间>.md`。
- 跑一次 `scripts\req090-snapshot.bat` 留底(给后面 REQ-091 起的对比用)。
- 没有要做的设置。要告诉同事的两句话见 `上线操作单.md`「〇·三十二」。
