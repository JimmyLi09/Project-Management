# 需求：Sales 可以编辑所有项目的 Job Record；权限表如实显示

- **需求编号**：REQ-073
- **所属系统**：Project-Management（项目协作台 · Job Record / 用户与权限）
- **状态**：已确认
- **创建日期**：2026-12-01
- **优先级**：P1（Sales 现在改不了 Job Record，影响日常使用）
- **来源**：
  - JM 1201：「sales（包括 Candy）的账号，也需要可以编辑 Job Record 的信息。本身设置了权限，但是不可以。」附截图：以 Sales 登录 199-Miltonia EC，Job Record 页没有任何编辑入口；权限表里「销售 × 项目档案 / Job Record」是「可编辑」。
  - JM 1201 选定：
    - Sales 能改的范围：**只有 Job Record**（信息清单、排期不开放）；
    - 哪些项目：**所有项目**；
    - 财务角色：**不开放**，只开放 Sales；权限表改成显示实际情况。
- **原型**：无（只改权限，不改界面布局）。
- **关联**：REQ-051（按角色的权限表）、REQ-049 / REQ-053（Job Record）、REQ-054（售前接洽）、REQ-057（PM 收尾归档）、REQ-059（删业务）。

## 1. 现状（查代码确认，main `ce84618`）
- Job Record 的编辑入口用 `canEditIn(me, p, 'record')`，等于 `canEdit(u, p) && canEditModule(u, 'record')`（`src/lib/permissions.ts`）。
- `canEdit(u, p)` 只对这些人为真：PD / BD、项目负责 PM（`owners`）、项目工程师（`engineer`）、`p.perm` 里的人、REQ-062 的「协助」成员。**Sales 不在其中。**
- 所以权限表（REQ-051）里把「销售 × 项目档案 / Job Record」设成「可编辑」也没有用：权限表只是上限，`canEdit` 这一关过不去。
- 权限表下方的说明写着「想让某个人改某个项目，在项目里给他『编辑授权』」，但 **`p.perm` 在平台上没有任何入口**（新建项目时是空数组，没有任何动作会写它）。也就是说，现在没有办法让一个 Sales 账号编辑 Job Record。
- 后端同样：`addJobRow`、`editJobRow`、`removeJobRow`、`pasteJobRows`、`setRecord`、`addScopeItem`、`editScopeItem`、`removeScopeItem`、`addServicePackage` 都是 `if (!canEdit(u, p)) throw`（`src/server/actions.ts`）。
- 例外：`removeServicePackage` 走 `canRemovePkg`，Sales 本来就能删业务（REQ-059）。所以出现了截图里的情况：Sales 看得到「删除业务」，却改不了任何一格。
- 权限表里另外几格也是同样的问题（显示「可编辑」，实际任何项目都改不了）：销售 × 信息清单、销售 × 排期、财务 × Job Record、财务 × 信息清单、财务 × 排期。

## 2. 功能说明

### 2.1 Sales 可以编辑 Job Record
- 新增一个判断（建议 `canEditRecord(u, p)`，放在 `src/lib/permissions.ts`，前后端共用）：
  - 权限表里这个角色的「项目档案 / Job Record」是「可编辑」；**并且**
  - 不是已关闭的售前记录（REQ-054，对所有人只读）；**并且**
  - 满足下面任意一条：
    - 原来的 `canEdit(u, p)` 为真（PD / BD、负责 PM、项目工程师、协助成员，行为不变）；
    - **角色是 Sales**。
- **范围是所有项目**：正式项目和进行中的售前接洽记录，不管是谁建的、负责 PM 是谁。任何 Sales 账号都一样（包括 Candy）。
- **Sales 能做的**（原来 PM 能在 Job Record 里做的那些）：
  - 软件 4 栏表：改单元格、加行、删行、从 Excel 粘贴；
  - 硬件登记表卡片：改字段、「额外项目」加 / 改 / 删行、尺寸提示里的「改成 …」和「没错，忽略」；
  - 加业务（服务包）；删业务照 REQ-059 不变；
  - 「项目档案」页里的行内编辑和「新增记录」。
- 对应的后端动作改用新判断：`addJobRow`、`editJobRow`、`removeJobRow`、`pasteJobRows`、`setRecord`、`addScopeItem`、`editScopeItem`、`removeScopeItem`、`addServicePackage`。
- 前端所有用 `canEditIn(me, p, 'record')` 决定 Job Record 能不能改的地方同步改（`JobRecordTab.tsx`、`RegistersView.tsx`、`RegisterTable.tsx`）。`ScheduleTab.tsx` 里那一处是排期的链接，不改。
- **权限表仍然是上限**：PD / BD 把「销售 × 项目档案 / Job Record」改成「只读」或「不可见」，Sales 就改不了。现在这一格默认是「可编辑」，所以升级后 Sales 直接可以改，不用再设置。
- 每次修改照旧写操作日志（记是谁改的）。

### 2.2 不变的部分
- **信息清单、排期**：Sales 仍然只能看。
- **积分档（`setPkgTier`）**：仍然只有 PD / BD、负责 PM、项目工程师能选。
- **财务、只读角色**：Job Record 仍然只能看。
- **PM / Engineer**：规则一个字不变，包括「只能改自己的项目」（REQ-043）和进了「5 开票 / 收尾」后只读（REQ-057）。Sales 不受 REQ-057 影响，开票阶段仍然可以改 Job Record。
- **已归档的项目**：沿用现在的做法，不因为这次改动多开或多关任何入口。

### 2.3 权限表如实显示
- 原则：**表里显示的最高权限不能超过这个角色实际能做到的。** 对每个「角色 × 模块」，如果按现有细则这个角色在任何项目上都改不了这个模块的任何内容，这一格最高只能是「只读」：
  - 不再提供「可编辑」选项；
  - 库里已经存成「可编辑」的，显示和判断都按「只读」处理，不用迁移数据。
- 按现在的代码，这样的格子是：销售 × 信息清单、销售 × 排期、财务 × Job Record、财务 × 信息清单、财务 × 排期。**以代码为准再核一遍**，有出入的写进落地说明。
- 这一条**只改显示和选项，不改变任何人现在实际能做的事**。
- 表下方的说明改掉：删去「想让某个人改某个项目，在项目里给他『编辑授权』」这句（平台没有这个入口），改成如实的说法，例如「PM / Engineer 只能改自己负责的项目；Sales 可以改所有项目的 Job Record，信息清单和排期只读」。中英两套。

### 2.4 数据
- 不加表、不加字段、不迁移，所以不需要回退脚本；退代码即可恢复原来的行为。

### 2.5 不做
- 不做「编辑授权」的界面（按项目给某个人单独开权限）。
- 不开放 Sales 改信息清单和排期。
- 不做「Sales 改了 Job Record 通知 PM」。要查是谁改的，看项目的操作日志。

## 3. 验收标准
**Sales 能改**
- [ ] 以 Sales（Candy）登录，打开 199-Miltonia EC 的 Job Record：
  - 软件 4 栏表可以改单元格、加行、删行、粘贴，刷新后还在；
  - LED 登记表卡片的字段可以改，「额外项目」可以加行；
  - 可以加一个业务；
  - 操作日志里记的是 Candy。
- [ ] Sales 打开一个别人建的、负责 PM 是别人的项目：同样可以改 Job Record。
- [ ] Sales 在「项目档案」页：行内编辑和「新增记录」可用。
- [ ] Sales 打开进行中的售前接洽记录：Job Record 可以改；已关闭的售前记录：只读，接口 403。
- [ ] 项目进了「5 开票 / 收尾」：Sales 仍然可以改 Job Record；负责 PM 只读（和现在一样）。

**其他不变**
- [ ] Sales 在同一个项目的信息清单、排期：没有编辑入口；直接调 `setClStatus`、`editSched` 返回 403。
- [ ] Sales 调 `setPkgTier` 返回 403。
- [ ] 财务、只读角色打开 Job Record：没有编辑入口；调 `editJobRow` 返回 403。
- [ ] 不是负责人的 PM：和升级前一样看不到这个项目。
- [ ] PD 在权限表把「销售 × 项目档案 / Job Record」改成「只读」并保存：Sales 的编辑入口消失，接口 403；改回「可编辑」后恢复。
- [ ] **权限矩阵对照测试**：对所有角色 × `ACTION_MODULE` 里的所有动作，升级前后「允许 / 拒绝」的结果完全一致，唯一的差别是 Sales 在 2.1 列出的 9 个动作上从拒绝变成允许。

**权限表**
- [ ] 销售 × 信息清单、销售 × 排期、财务 × Job Record、财务 × 信息清单、财务 × 排期：显示「只读」，下拉里没有「可编辑」。
- [ ] 销售 × 项目档案 / Job Record 仍是「可编辑」，可以改成只读或不可见。
- [ ] 表下方的说明不再提「编辑授权」，中英两套。
- [ ] 点「恢复默认」后，上面这些格子仍然符合如实显示的原则。

## 4. 落地说明
（开发完成后由 Claude Code 补：实际改动、如实显示核对出的格子清单、自测和回归结果。）
