# 需求：全部正式项目导出一份总表（Excel），一个项目一行，栏照公司原来的总表

- **需求编号**：REQ-089
- **所属系统**：Project-Management（项目协作台 · 项目）
- **状态**：已确认
- **创建日期**：2026-12-18
- **优先级**：P1
- **来源**：
  - JM 1218（附两张截图：平台「项目」页；公司原来的 Excel 总表，栏是 Month / Job No / Quotation No / Client Company / Company Type / Person In Charge (client) / Project Works / Items / Project Point / Project Level / Sales Person / Project Manager (PIC) / Deposit (预付款) / Intermediate Deadline / Deadline / Remark）：「所有的 projects，需要可以 export to a overall report. main column will be like reference image. 先探讨内容，再输出。」
  - JM 1218 选定：**一个项目一行**；积分写合计、中间节点写最近的一个、Deadline 写最晚的交付日；Job No 底色**按平台的健康度**；**固定导出全部正式项目**；Remark **取最新的周报**；月份按**交付月份**；**拿掉 Project Level**；**只有 PD / BD** 能导出。原型里「我按这样理解的」几条，JM 1218 回复「这样可以」。
- **原型**：`docs/requirements/assets/089-项目总表导出_原型_v1.html`（右上角切换 PD / FW / PM / Sales；点「导出总表」看预览、下载示例 Excel）；导出结果的样子：`docs/requirements/assets/089-项目总表_Excel示例.xlsx`（数据是示意）。
- **关联**：REQ-031（报价单号）、REQ-038（项目积分）、REQ-052（联系人角色）、REQ-054（售前接洽不算正式项目）、REQ-055（Excel 导出的做法：点了才加载 exceljs）、REQ-067（后备 PM）、REQ-076（周报草稿）、REQ-088（已删除的账号）。

## 1. 现状（查代码确认，main `145cd23`）
- 平台没有跨项目的总表。「项目档案」（`RegistersView.tsx`）按业务导出 Job Record 4 栏行的 CSV；项目里的「Job Record 整份下载」（`JobRecordExport.tsx`）只导一个项目。
- 总表要用的数据都已经在平台上：
  - 编号 `projCode(p)`、项目名 `p.name`、报价单号 `p.quotationNo`（一个项目一个）、客户 `p.client`；
  - 联系人 `p.contacts[]`（`company / person / phone / role`，角色存键，`contactRoleLabel` 显示）；
  - 业务 `p.packages[].svc`（`svcName`），各业务交付日 `pk.delivery`，项目交付日 `p.delivery`；
  - 积分 `projPoints(p, rules)`（`lib/project.ts`，和平台显示的同一个数）；
  - 负责 PM `p.owners[0]`、后备 PM `p.backupPm`；
  - 发起交接的 Sales `p.handover.submittedBy`（平台没有单独的 Sales 栏）；
  - 定金 `p.paymentRisk.depositRequired / depositStatus`；
  - 排期阶段 `pk.schedule[]` + `planDates`；
  - 健康度 `projectHealth(p)`（ok / risk / over），项目页把阶段是完成 / 开票的显示成「已完成」（`ProjectsView.tsx`、`ui.tsx` 的 `HM`）；
  - 归档 `p.archived / archivedAt / archiveReason`；售前接洽 `isApproach(p)`；
  - 周报草稿表 `weekly_drafts`（`draft` / `final` 里有 6 栏，含 `clientPending`「等客户的」、`nextNodes`「接下来两周的节点」）。
- Excel 导出已有做法：`lib/exportXlsx.ts` + 点按钮时才 `import('exceljs')`（REQ-055）。

## 2. 功能说明

### 2.1 入口和权限
- 「项目」页右上（正式项目 / 售前接洽那一排最右边）加「**⬇ 导出总表**」。只有 PD / BD（含 FW）看得到。
- 点了先弹出**预览**（和 Excel 同一份数据、同一个样子），右上「下载 Excel」「关闭」。
- 数据由服务端按权限整理好再给页面（总表要用到周报草稿，页面上没有），接口只给 PD / BD，其他人 403。接口路径由开发决定。

### 2.2 范围和排序
- **固定导出全部正式项目**：进行中 + 已归档。不管项目页上选了什么业务、负责人、搜索。
- 不导：售前接洽（`isApproach`）、已关闭的售前记录。
- 一个项目一行。按**交付月份**分组（项目交付日 `p.delivery`；没有就取各业务交付日里最晚的）：从早到晚，同一个月里按交付日排；没有任何交付日的放最后一组「未定 TBD」。

### 2.3 栏（14 栏，表头固定英文，和参考表一样）

| # | 表头 | 内容 |
|---|---|---|
| A | Month | 交付月份，如「Dec 2026」；同一个月的项目合并成一格；最后一组「未定 TBD」 |
| B | Job No | `编号-项目名`（和项目页一样的写法） |
| C | Quotation No | `p.quotationNo`，空就空着 |
| D | Client Company | `p.client` |
| E | Company Type | 联系人里公司名和 `p.client` 一样（不分大小写、去掉首尾空格）的第一位，取他的角色（Developer / Main contractor …）；找不到就空着 |
| F | Person In Charge (client) | 同一位联系人：姓名，换行，电话；找不到就空着 |
| G | Project Works / Items | 项目里全部业务的名字，一行一个，顺序和项目里一样；同一业务有多份写实例名 |
| H | Project Point | 项目积分合计（`projPoints`，和平台显示的同一个数）；没有就「—」 |
| I | Sales Person | `p.handover.submittedBy`；还没发起交接就空着 |
| J | Project Manager (PIC) | 负责 PM；有后备 PM 的第二行写「后备 X」；没有负责 PM 写「（未指派）」 |
| K | Deposit (预付款) | 不需要定金 →「不用」；需要：待收 / 已收；没有这块数据 →「—」 |
| L | Intermediate Deadline | 全部业务里**最近的一个还没标完成的排期阶段**：「19 Dec · 阶段名」（多个业务时阶段名后加「（业务名）」）。已经过期没标完成的也算（就是最早的那个）。没有就「—」 |
| M | Deadline | 各业务交付日里最晚的一个（没有就用项目交付日），如「22 Dec 2026」；没有就「—」 |
| N | Remark | 见 2.4 |

- 格子里的内容跟着导出时的界面语言（中文界面「待收 / 已收」，英文界面「Pending / Received」；日期都用「22 Dec 2026」这种写法）。
- 已删除的账号（REQ-088）：名字照写，后面加「（已删除）」。

### 2.4 Remark
- 进行中的项目：这个项目**最新一周**的周报 —— 有 PM 确认过的就用确认的（`final`），没有就用草稿（`draft`）。取「等客户的」第一句，前面写「等客户：」；再换行写「接下来：」+「接下来两周的节点」第一句。两栏都是空 / 「无」就写「—」。
- 已归档的项目：「已归档 2026-11-28（已开 Invoice）」或「（手动归档）」。
- 还没有任何周报的：「（还没有周报）」。

### 2.5 样子（照参考表和示例 Excel）
- 表头：浅灰底、粗体；F 栏表头红字；L 栏表头橙底，M 栏表头红底白字，N 栏表头黄底。
- **Job No 底色 = 健康度**（和项目页「健康」那一栏同一套判断）：正常 绿、预警 黄、逾期 红、已完成（阶段是完成 / 开票，没归档）浅灰蓝；**已归档 灰底，整行其他格灰字**。
- **Company Type 底色**：Developer 绿，Main contractor 橙，其他不上色。
- 细边框、顶端对齐、自动换行，行高按内容；冻结表头和前两栏；表头带筛选；打印 A3 横向、一页宽、每页重复表头。
- 第二张表「说明 Notes」：底色的意思、范围（全部正式项目，不含售前接洽）、排序、导出时间和谁导的。
- 文件名：`Audax_Project_Report_YYYY-MM-DD.xlsx`。所有格子写成文字（不变成公式，参照 REQ-055 的 `csvCell` 做法）。

### 2.6 数据
- 只读，不加表、不加字段，不改任何数据。不需要回退脚本，退代码即可。

### 2.7 不做
- Project Level 这一栏（JM 1218 拿掉）。
- 一个业务一个报价单号、项目上单独记 Sales（平台没有这两样数据，这次不加）。
- 按筛选导出、CSV 格式。

## 3. 验收标准
- [ ] PD、BD、FW 登录：「项目」页有「⬇ 导出总表」；PM、Sales、Finance 登录没有；用 PM / Sales 账号直接调接口 403。
- [ ] 点「导出总表」先看到预览，14 栏，表头英文；点「下载 Excel」得到 `Audax_Project_Report_<今天>.xlsx`，和预览一样。
- [ ] 行数 = 正式项目数（进行中 + 已归档）；售前接洽一条都没有。在项目页先选了某个业务 / 负责人，导出的还是全部。
- [ ] 按交付月份分组、月份那一格合并；没有交付日的在最后「未定 TBD」。
- [ ] 一个有 3 个业务的项目：G 栏 3 行业务名；H 是积分合计，和项目里显示的一样；L 是最近一个没完成的阶段；M 是最晚的交付日。
- [ ] Job No 底色和项目页「健康」一致（找正常、预警、逾期、已完成各一个对）；已归档的灰底灰字。
- [ ] 联系人里有客户公司的：E、F 有角色、姓名电话，Developer 绿底、Main contractor 橙底；没有的空着。
- [ ] 有后备 PM 的 J 栏两行；没有负责 PM 的写「（未指派）」；发起过交接的 I 栏有 Sales 名字。
- [ ] Remark：PM 确认过周报的项目用确认的内容；只有草稿的用草稿；已归档写归档日期和原因；新项目写「（还没有周报）」。
- [ ] 格子里以 `=`、`+`、`-` 开头的内容（如「+65 6123 0001」）在 Excel 里是文字，不是公式。
- [ ] 打开 Excel：冻结表头和前两栏、表头能筛选；打印预览是 A3 横向一页宽；第二张表「说明 Notes」在。
- [ ] 切到英文界面导出：表头一样，内容是英文（Pending / Received、Delayed …）。
- [ ] 导出前后数据库没有任何变化。

## 4. 落地说明
（开发完成后由 Claude Code 补。）
