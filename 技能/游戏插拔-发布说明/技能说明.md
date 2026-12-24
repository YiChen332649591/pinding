---
name: gameplug-release-readme
display_name: 发布构建 README 规则
description: 游戏插拔平台「发布构建 → 第二步 · 制作 README」以及 GitHub 开源发布说明的生成、硬校验与检查规则：中英双语、只写发布清单里已勾选的功能、插件/项目和标准块，不包含任何清单上未上传/未勾选的功能、插件或游戏项目，不输出未包含名单，永不写「发布构建 / Release Build」；英文区禁止出现任何中文字样，个人工作台英文口令使用 `cow and horse`；生成 README 必须先过本规则校验，有问题直接作废。改 README 生成逻辑、重新生成 README 或检查发布说明时使用。
---

# 发布构建 README 规则（`gameplug-release-readme`）

管「发布构建 → 第二步 · 制作 README」生成的 `关于Github/发布配置/发布README.md`。本文件路径均相对仓库根目录（`.`）。

## 什么时候用

- 要点击或重新制作「发布构建 → 第二步 · 制作 README」时。
- 要改 `release_builder.py` 里的 README 生成逻辑 / 模板 / 附带标准块说明时。
- 要检查 `关于Github/发布配置/发布README.md` 有没有泄露未勾选内容时。

## 铁律

1. **只写本版本实际包含的内容**：README 只列已启用功能、随包游戏项目、随包标准块与数据目录说明。
   - 不输出「## 本版本未包含」、被裁功能名单、被裁二级功能名、内部 TODO。
   - **永不写「发布构建」/「Release Build」**：即使发布清单勾选了 `release`（发布构建），生成 README 时也要经 `_readme_visible_groups()` 按 `README_HIDDEN_TAB_IDS = {"release"}` 过滤掉，中英文功能清单都不出现；`_validate_release_readme()` 同时把「发布构建」「Release Build」作为 `README_BANNED_TERMS` 硬拦截，出现即作废。
   - 发布清单 JSON 里可以保留 `disabled_names`，但它是内部字段，**不得渲染进 README**。
   - 仓库边界只按类别说明不附带什么（如游戏源码、下载压缩包、本地素材、API Key），不点名具体被裁功能。
2. **不包含任何清单上未上传/未勾选的功能、插件或者游戏项目**：唯一白名单是本次 `关于Github/发布配置/发布清单.json` 里实际勾选、且不属于隐藏页签（`README_HIDDEN_TAB_IDS`）的：
   - 已启用功能：`groups[].name` 与 `groups[].children[].name`（先剔除 `release`/发布构建），英文区对应 `README_GROUP_EN` / `README_TAB_EN` 的英文名；
   - 已勾选游戏项目：`projects[].name`（含 `kind: plugin` 的插件类项目）；
   - 已勾选标准块：`standard_modules[].code`。
   以下内容一律不得出现在 README（中英文区都算）：`disabled_names` 里的被裁功能、`功能清单.json` 中有但本次没勾选的功能、`list_release_projects()` 里未勾选的项目（含插件类项目）、`list_release_standard_modules()` 里未勾选的标准块，以及游戏库里任何其他项目名。
   - 「随包游戏项目」小节只列本次勾选随包的项目，这是唯一允许出现项目名的位置。
   - 「随包标准块」的说明若点名其他项目，按分句剔除该句，只保留中性能力描述；只剩项目引用则整条说明省略，只留编号、名称、版本和路径。
   - 不要改标准块元数据来「碰巧」避开：过滤与拦截必须在 README 生成/校验层，这样以后新增标准块或项目也不会漏。
   - 例外说明：`docs`（文档）分组被勾选时，中英文 README 固定附带平台内置隐藏入口说明：中文行 `README_WORKBENCH_LINE_ZH`（「个人工作台：在任意搜索栏输入“cow and horse”“打工人模式”或“牛马打工人”任一口令，将进入个人工作台模式，分常驻和隐藏功能，建议接入 AI 后自行根据需求进行开发」）；英文行 `README_WORKBENCH_LINE_EN`（`Personal Workbench: Enter the command “cow and horse” in any search bar to enter Personal Workbench mode. It has persistent and hidden features; it is recommended to connect AI and develop it according to your needs.`）。这是已随平台代码包含的功能说明，不属于未勾选内容。
3. **不点名其他项目**：README 里不出现未随包的项目名、来源游戏名、游戏库里的其他项目名，也不用《》书名号带出其他游戏。
4. **中英双语（必须，英文在上）**：README 固定先输出英文正文（`# GamePlug Platform` 开头），再用 `---` 分隔输出中文正文。中英文必须成对覆盖同一份勾选清单；英文功能名/说明固定取 `README_GROUP_EN` / `README_TAB_EN` / `README_TAB_DESC_EN`，标准块英文名取 `README_MODULE_NAME_EN`（无映射才回退中文原名），随包项目英文名与英文文件夹名取 `README_PROJECT_EN`，不自由扩写、不加入未勾选内容。**英文区不允许出现任何中文字样**（含中文目录名、项目名、路径）；英文个人工作台命令行固定为 `README_WORKBENCH_LINE_EN`：触发口令用 `cow and horse`，校验读取英文区并检查 `Personal Workbench` 与 `cow and horse` 同时存在。
5. **不泄露内部路径、密钥、个人数据**：不写本机绝对路径、`AI配置/`、API Key、个人下载包与个人精选数据。
6. **生成 README 必须先过本 Skill 的硬校验，有问题就作废**：
   - `make_release_readme()` 生成 Markdown 后、写盘之前，必须调用 `_validate_release_readme(markdown, cfg)`；校验不过直接抛 `ReleaseError`，**不生成 README，并删除旧的 `发布README.md`（作废）**。
   - `release_stage_state()` 对已有 README 做同一校验；不通过返回 `readme_current: false`、`readme_errors: [...]`，界面不能当成已制作。
   - `build_release()` 采用已有 README 或现场生成 README 时再次校验；不通过直接 `ReleaseError`，不打包（生成路径会先删掉半成品构建目录）。
   - 手工检查用 `scripts/check_release_readme.py`，它直接调用同一个 `_validate_release_readme()`，不是另一套宽松规则。

## 当前生成结构

`_generate_readme()` 输出顺序固定（英文在上、中文在下）：

1. `# GamePlug Platform`（英文区）
2. 英文简介
3. Version / Runtime / Start / Repository boundary
4. `## Features Included in This Release`（同一勾选清单的英文映射）
5. `## Bundled Game Projects`（有勾选项目时；`<details>` 折叠）
6. `## Bundled Standard Modules (Generic Modules)`（有勾选标准块时；`<details>` 折叠）
7. `## Data Directory Notes`
8. `---` 分隔线 + `# 游戏插拔平台（GamePlug）`（中文区，与英文区同顺序）
9. 中文简介
10. 版本 / 运行方式 / 启动 / 仓库边界
11. `## 本版本已启用功能`（来自 `功能清单.json` 勾选结果）
12. `## 随包游戏项目`（有勾选项目时；`<details>` 折叠）
13. `## 随包标准块（通用模块）`（有勾选标准块时；`<details>` 折叠）
14. `## 数据目录说明`

个人工作台说明只在 `docs`（文档）分组被勾选时出现：英文区插在 `Docs` 子项末尾（口令使用 `cow and horse`，不出现中文），中文区插在 `docs` 子项末尾。

功能清单生成前先经 `_readme_visible_groups()` 过滤：`release`（发布构建）即使勾选也不出现在中英文 README；过滤后空掉的分组整组省略。

README 生成并通过硬校验后写 `关于Github/发布配置/发布README.md`，并随打包步骤写入发布包的 `README.md`。

## 实现位置

- `release_builder.py`
  - `_release_project_names()`：读取 `游戏登记汇总/library.json` 的已登记项目名，供过滤/校验使用。
  - `README_GROUP_EN` / `README_TAB_EN` / `README_TAB_DESC_EN` / `README_MODULE_NAME_EN` / `README_RELEASE_NAME_EN`：中英双语映射表（功能组、二级页签、页签说明、已勾选标准块英文名、发布版英文名，如“开源发布版”→“Open Source Release”）。
  - `README_WORKBENCH_LINE_ZH` / `README_WORKBENCH_LINE_EN`：个人工作台中英文固定说明，英文使用口令 `cow and horse` 且不含中文。
  - `README_HIDDEN_TAB_IDS` / `README_BANNED_TERMS` / `_readme_visible_groups()`：隐藏页签过滤（`release`）与 README 禁止词（「发布构建」「Release Build」）；生成用的功能清单和校验白名单都先过这层过滤。
  - `_all_release_project_names()`：合并游戏库与 `list_release_projects()` 的项目名（含插件类项目）。
  - `_release_desc_mentions_project()`：判断一段文字是否出现《》、或其他项目名。
  - `_sanitize_release_desc()`：按 `；` / `。` 分句，剔除点名其他项目的分句，清理截断省略号并限制 140 字。
  - `_generate_readme()`：拼装中英双语发布 README；中文标准块说明走 `_sanitize_release_desc()`，英文区用英文映射表。
  - `_validate_release_readme(markdown, cfg)`：硬校验（禁用段、禁止词「发布构建 / Release Build」、禁用功能名及其英文名、中英文功能清单标签是否越界、英文版是否缺失与个人工作台双语要求、GM 编号是否都勾选、随包项目清单与全文未勾选项目名）。
  - `_validate_release_readme_or_raise()`：校验不过抛 `ReleaseError`。
  - `make_release_readme()`：第二步接口，生成 → 硬校验 → 通过才写 `发布README.md`；不通过删旧文件并报错。
  - `release_stage_state()`：返回 `readme_current` 与 `readme_errors`。
  - `build_release()`：打包前再次硬校验。
- 接口：`POST /api/release/readme`（`server.py`），页面入口为「发布构建 → 第二步 · 制作 README」。

## 验收清单

改完或重新生成后逐项确认：

- [ ] README 中搜不到「本版本未包含」，搜不到 `disabled_names` 里的任何被裁功能名。
- [ ] README 中搜不到「发布构建」与「Release Build」，即使发布清单勾选了 `release` 也不出现。
- [ ] 「本版本已启用功能」里的每个一级/二级功能都在发布清单勾选列表内。
- [ ] README 为中英双语：含 `# GamePlug Platform` 与 `## Features Included in This Release`，英文功能清单的每个一级/二级标签都在勾选列表对应英文映射内。
- [ ] 英文区个人工作台行存在，且同时包含 `Personal Workbench` 与 `cow and horse`；英文区没有任何中文字样。
- [ ] README 出现的 `GMxxx` 编号都在 `standard_modules` 勾选列表内；没有未勾选项目、插件类项目或《》游戏标题。
- [ ] 随包项目只出现在「随包游戏项目」/`Bundled Game Projects` 小节。
- [ ] 自检脚本通过：`python skills/gameplug-release-readme/scripts/check_release_readme.py`
- [ ] 已重启本地服务，并通过 `POST /api/release/readme` 重新生成当前 `发布README.md`；若校验失败，当前 README 必须已被作废（不存在或 `readme_current=false`）。