> 2026-12-24 起：用户明确不要「新通用模块待询问」横幅与管模块红点，平台模块库页已移除该提示（后端 /api/module-adoption/* 接口保留）；新增 GM 后不再在界面弹待询问，勿再引导用户看该横幅。

---
name: gameplug-new-module-adoption
display_name: 新通用模块询问与发布勾选
description: 游戏插拔平台的新通用模块通知与发布会话流程：当标准模块库新增 GMxxx 通用模块、或模块标准化/登记完成时，向最近关心的项目提问是否使用该通用模块；并在「发布构建 → GitHub 发布」时确保新模块出现在模块勾选项里、按采用结论勾选并写入发布清单。用户说「有新模块了 / 新通用模块给个项目问问 / 这个项目用不用新模块 / GitHub 发布带上新模块」时使用。
---

# 游戏插拔平台 · 新通用模块询问与发布勾选（`gameplug-new-module-adoption`）

管两件事，串成一条线：

1. **新模块出现时**：找出新增的通用标准模块（`GMxxx`），只向**最近关心的 1 个项目**提问「要不要用这个通用模块」。
2. **GitHub 发布时**：在「发布构建 → 第一步 · 勾选并形成 JSON」里让新模块作为可勾选项出现，并按用户结论决定是否勾选、写入 `enabled_standard_modules`，再走三步发布。

本文路径均相对仓库根目录（`.`）。**只负责询问、记账和发布勾选核对，不擅自改项目代码，不擅自勾选发布项。**

## 铁律

1. **一问一项目**：每个新模块只先问最近关心的那 1 个项目；不要群发所有项目，不要拿模块库当公告板刷屏。
2. **先问再做**：用户没答「用」之前，不改项目代码、不往项目模块清单里写该模块，也不在发布配置里默认勾选它。
3. **「项目接入」和「发布包附带」分开**：
   - 项目接入 = 真按模块契约接进项目代码并验证，项目模块清单才记 `origin: "generic"`；
   - 发布包附带 = 只在发布页「附带标准块信息」里随包复制 `标准模块/GMxxx`，不代表项目已经用它。两种状态分别记 `adopted` / `bundled_only`。
4. **不重复打扰**：同一模块、同一项目的结论已经记账，就不重复提问；用户说「以后再说」记 `deferred`，下次只在用户主动提起或版本显著升级时再问。
5. **不硬编码模块清单**：发布页标准块列表由 `release_builder.list_release_standard_modules()` 动态扫描 `游戏登记汇总/模块包/通用模块/GM###/module.json` 得到，新模块不需要手写进前端或后端列表。

## 第 1 步：发现新通用模块

运行检查脚本（默认自动定位仓库根，也可设 `GAMEPLUG_ROOT` 或传 `--root`）：

```powershell
python skills/gameplug-new-module-adoption/scripts/check_new_modules.py
```

判定口径：

- **正式新模块**：`游戏登记汇总/模块包/通用模块/GM###/module.json` 存在、该 `GM###` 已进 `index.json`，且不在采用记录 `游戏登记汇总/通用模块采用记录.json` 的 `modules` 里。
- **待补齐**：`index.json` 有条目但缺 `module.json` → 发布页标准块勾选项里不会出现，**不当作正式新模块去问项目**；提示补包。反过来只有 `module.json`、还没进 `index.json` 或还没登记完成的，也只提示补齐，**不要提前问项目**。
- **不算新模块**：同一 `GM###` 只是改了版本/说明；或 `index.json` 已有且采用记录已登记过。
- 如果是在模块标准化流程里刚新建 GM：**标准包、`index.json`、`GM###.json`、登记表都完成并能通过校验后**，再进入本流程询问；建包做到一半不要提前问。

脚本无新增时会输出「新增通用模块：无」，直接结束，不要没话找话。

## 第 2 步：确定「最近关心的项目」

按优先级取第 1 个命中的，只选 1 个：

1. **当前对话/这次任务明确在弄的项目**（用户刚提到、刚改过的项目）。
2. **项目记忆 / 维护数据里最近活跃的项目**：`维护数据/维护项目.json` 的根目录、入口文件、`.gameplug/module_manifest.json`、以及 `维护数据/版本库/local_<项目名>` 的最新修改时间。
3. 脚本输出的 `recent_projects` 候选第 1 名（按上述文件时间兜底）。

拿不准时不要追问「你说的是哪个项目」占用一轮；先按最近项目问，并在句尾补一句兜底：

> 我先按最近在弄的《项目名》来问；如果是要问别的项目，直接告诉我项目名。

## 第 3 步：向最近项目提问

每个新模块单独问（一次多个新模块可以合并成一张小清单，但仍只对同一个项目问一遍）。话术简短口语化，必须包含：模块编号、中文名、接口/用途、要不要用。

```text
新通用模块出来了：GM076 模块名（接口：xxx.yyy）。
最近你在弄《项目名》，要不要用这个通用模块？
- 用：按模块契约接进项目并验证，后面发布时把 GM076 一起勾上
- 不用 / 以后再说
```

- 用户答「用」→ 记 `adopted` 意向前先确认是「接进项目」还是「只在发布包附带」；随后按该模块 `README.md` 与 `module.json` 的 `contract` 真实接入并验收，**没验证通过不要谎称已接入**。
- 用户答「不用」→ 记 `declined`。
- 用户答「以后再说」→ 记 `deferred`。
- 用户答「只在发布包带上，不进项目」→ 记 `bundled_only`。

## 第 4 步：记账

采用记录：`游戏登记汇总/通用模块采用记录.json`（schema `gameplug.generic_module_adoption/1.0`）。不要手动拼 JSON，用脚本写：

```powershell
# 已发问，等待答复
python skills/gameplug-new-module-adoption/scripts/check_new_modules.py --record GM076 --project-id "local:萌怪围城" --project-name "萌怪围城" --project-root "导出包/测试/萌怪围城" --status asked

# 用户答「用 / 不用 / 以后再说 / 仅随包附带」
python skills/gameplug-new-module-adoption/scripts/check_new_modules.py --record GM076 --project-id "local:萌怪围城" --project-name "萌怪围城" --project-root "导出包/测试/萌怪围城" --status adopted --note "按契约接入 xxx 接口"
python skills/gameplug-new-module-adoption/scripts/check_new_modules.py --record GM076 --project-id "local:萌怪围城" --status declined --note "用户说这个项目暂不需要"
python skills/gameplug-new-module-adoption/scripts/check_new_modules.py --record GM076 --project-id "local:萌怪围城" --status deferred
python skills/gameplug-new-module-adoption/scripts/check_new_modules.py --record GM076 --project-id "local:萌怪围城" --status bundled_only --note "只随发布包附带标准块"
```

状态只能是：`asked` / `adopted` / `declined` / `deferred` / `bundled_only`。首次建立记录时可用 `--init-baseline` 把当前所有可发布标准块标为已见基线（只做一次，不要每次运行都初始化）。

### 平台里的自动待办

新 GM 只要完成登记（`index.json` 有条目 + `GM###/module.json` 存在），平台会自动把「采用记录里没见过」的它算成待询问，**不需要登记脚本再手动调一次提醒接口**：

- 后端：`GET /api/module-adoption/status` 动态计算待办、最近关心项目、红点 `alert`；`POST /api/module-adoption/ack` 标记红点已看（写入采用记录 `ui_ack`）；`POST /api/module-adoption/record` 可选写结论。
- 前端：「管模块」页签挂小红点；进入「模块库」红点即消（ack），顶部待办条保留到该模块有结论为止；条上有「复制提问话术」按钮。
- 待办判定：模块在 `ledger.modules` 里没有记录 → `pending`（待问）；有记录但最新结论是 `asked` → `asked`（已问待答复）；`adopted` / `declined` / `deferred` / `bundled_only` 或基线已有模块 → 不再显示。用户答完后用第 4 步脚本记账，刷新模块库待办条即消失。

## 第 5 步：GitHub 发布时带上新模块勾选项

发布入口在页面「发布构建」页签，固定三步：**① 勾选并形成 JSON → ② 制作 README → ③ 打包 / 打包上传**（不能跳过或并成一步）。

### 1. 先确认新模块在勾选列表里

- 后端来源：`release_builder.list_release_standard_modules()` 动态扫描 `游戏登记汇总/模块包/通用模块/GM###/module.json`。
- 必要条件：`GM###/module.json` 存在且是合法 JSON；否则发布页不会出现该标准块。
- 页面已打开过旧列表时：刷新页面或重新进入「发布构建」页签（前端 `RELEASE.loaded` 缓存 `/api/release/manifest` 结果）。
- 检查命令（可选）：脚本输出会标「发布页标准块勾选可见：是/否」。

### 2. 在发布页勾选

位置：`发布构建` → `第一步 · 勾选并形成 JSON`。

- **全局标准块列表**：「附带标准块信息」→ 搜索框输入 `GM076` 或模块中文名 → 勾选对应复选框（界面文案是该模块的名称 + 编号/版本/标签/说明）。
- **项目卡片里的模块清单**：「附带游戏项目」→ 找到《项目名》卡片 → 展开「模块清单」→ 点击 `GM076 模块简称` 的 chip（`data-rel-mod-pick="GM076"`，点一下选中/取消）。这个 chip 只在项目真实接入后写进项目模块清单时才会出现：
  - 插拔制作项目：`.gameplug/module_manifest.json`（优先）或 `app_manifest.json` 的 `modules` 数组里有 `{"code": "GM076", ...}`；
  - 旧项目兜底：项目内文件名或 `index.html` 引用命中 `gm076` / `vendor/gm076`。
- 勾选规则：
  - `adopted` / 用户明确要求随包发布 → **勾选 GM076**；
  - `declined` / `deferred` / 还没答复 → **不默认勾选**，但保留可选项在列表里供用户自己点；
  - `bundled_only` → 只在「附带标准块信息」勾选，不要写成项目已接入。

### 3. 形成 JSON 并核对

- 点击「形成 JSON」，确认发布清单里 `enabled_standard_modules` 数组包含 `"GM076"`（预览 JSON 或 `关于Github/发布配置/发布清单.json` 都能看到）。
- 若改了勾选，必须重新「形成 JSON」→ 重新「制作 README」，再进入第三步。
- 第三步点「打包并上传」或在右侧「上传到 GitHub」用「上传当前选中构建到 GitHub」；也可先「打包」再单独上传最近构建。
- 发布包内应出现 `标准模块/GM076/`；证据以发布清单与构建记录为准，不要只说「应该带上了」。

## 常见问题定位

| 现象 | 原因 | 处理 |
| :--- | :--- | :--- |
| 发布页「附带标准块信息」找不到新模块 | 缺 `GM###/module.json`，或页面用的是旧缓存 | 补齐 `module.json`；刷新页面/重进页签重新加载 `/api/release/manifest` |
| 发布页能看到 GMxxx，但项目卡片「模块清单」里没有 | 项目清单没登记该模块，或项目文件里没有 `gmxxx` 引用 | 只有真实接入后才把条目写进 `.gameplug/module_manifest.json`；未接入就不要伪造进项目清单 |
| 勾选了标准块但形成 JSON 没有 | 勾选后没点「形成 JSON」，或之后又改了勾选 | 重新点「形成 JSON」，核对 `enabled_standard_modules` |
| 新模块已发布但项目实际没使用 | 把「随包附带」当成了「项目接入」 | 区分 `bundled_only` 与 `adopted`，按真实状态记账和说明 |