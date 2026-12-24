---
name: gameplug-module-decompose
display_name: 游戏拆解成模块
description: 游戏插拔平台的游戏逆向拆解流程：把游戏库里的游戏源码拆成功能模块，写入 游戏登记汇总/modules.json，让「模块库」能按项目、范围、角色、标签检索并供拼装/打包使用。也覆盖新建/登记通用模块 GM### 的必走流程（登记 → PRD → 总开发表 → 校验 → 通知项目）。用户说「拆解游戏 / 拆解功能 / 形成模块 / 拆模块 / 给这个游戏补模块 / 这个游戏还没拆 / 做一个通用模块 / 新建标准模块」时使用。只写模块索引，不改游戏源码。
---

# 游戏插拔平台 · 游戏拆解成模块（`gameplug-module-decompose`）

把 `游戏库/` 里的游戏工程拆成可检索的功能模块，写入 `游戏登记汇总/modules.json`。**只创建/更新模块索引与梳理工作簿，不改游戏源码，不改 `library.json` 里的游戏属性（只回填 `sub_tables`）。** 本文路径均相对仓库根目录。

## 输入与产物

- 输入：`游戏登记汇总/library.json` 中已下载/登记的游戏 + `游戏库/<目录>` 源码。
- 产物 1：`游戏登记汇总/modules.json` 的 `games`（项目根与属性）和 `items`（模块条目）。
- 产物 2（必做）：`游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx` —— 总表 + 逐文件类/方法明细，**第二个 sheet 固定为 `01_README中文译文`**（整篇 README 中文译文/原文）。
- 产物 3：把产物 2 的相对路径写入该游戏在 `library.json` 的 `sub_tables`，再重写 `游戏登记汇总/游戏主登记表.xlsx`。
- 不产出：不改 `index.html` 的 JS/CSS，不写适配表 `adapters/`，不改 `interfaces.json`（除非用户明确要求补接口/适配）。

## 铁律

1. **先备份**：改 `modules.json` 前复制一份到临时目录（不要放进项目目录）。
2. **先查后拆**：先看该游戏 `game_id` 是否已有模块；有就补缺，不重复追加、不重排旧条目的 `code`。
3. **编号接续**：读现有 `items` 里最大的 `M###` 编号，新模块从下一个号继续编。**不要每个游戏都从 M001 重编**，否则 `code` 冲突。
4. **只索引真实文件**：每个模块的 `rel` 必须对应工程里真实存在的文件或目录；`path = games[game_id].root + "/" + rel`（统一正斜杠）。
5. **不编造**：`desc` 按真实源码/README 写，读不到就不写；不要猜测没看到的玩法。
6. **scope / role 必须匹配**，标签必须用页面左侧筛选器认得的词（见下表）。
7. **xlsx 第二个 sheet 必须是 `01_README中文译文`**，不能省略或换成摘要。

## 前置门禁：先筛查已有主模块（必做，先于新建）

每次拆出一条 `functional` 功能模块，或收到「通用模块标准化 / 新功能入库」请求，必须先筛查再决定归并还是新建，禁止跳过比对直接建 GM：

1. **机械召回（脚本）**：先跑筛查脚本（默认按脚本位置定位仓库根目录，云电脑可设 `GAMEPLUG_ROOT`）：
   ```powershell
   python skills/gameplug-module-decompose/scripts/screen_existing_modules.py --name "<功能名>" --desc "<功能说明>" --tags "<标签1,标签2>" --provides "<接口key或留空>" --out "<筛查记录.json>"
   ```
   输出 `likely_existing` / `needs_ai_review` / `likely_new`，以及 GM 主模块候选、接口候选、同功能来源模块候选（来源条目已带 `generic_id` 表示已归属）。
2. **AI 语义判定（必须）**：脚本只做召回，最终由 AI 逐条读候选的 summary / 契约 / 已有标准包后判定：
   - **命中已有主供应模块** → **不新建 GM**，归并到已有主模块：扩展该 GM 的 contract（operations/events/data_model）与 v2.0 标准包（Python + JS + 演示页 + 双语言单测），把新来源 `module_id` 加进该 GM 的 `sources`，在 `modules.json` 对应来源条目回填 `generic_id`，跑回归后同步 `GM###.json` / `index.json` / `系统登记.xlsx`。
   - **未命中** → 才允许新建默认 GM 模块：先在 `interfaces.json` 登记或复用接口 key（IF-xxx）并在模块填 `provides`，保证可连接、可调用；再生成 7 文件 v2.0 标准包并过 manifest 门禁与演示页验收。
3. **留痕**：筛查结果与 AI 判定结论（命中哪个主模块 / 归并还是新建 / 理由）写入筛查记录或项目记忆，没有筛查记录的新增 GM 视为流程不完整。
4. **新建后通知各项目**：新建 GM 的标准包、`index.json`、`GM###.json`、登记表都完成并通过校验后，转 `skills/gameplug-new-module-adoption/SKILL.md`，向最近关心的 1 个项目提问是否使用该通用模块；标准包没做完不要提前问。

一句话分工：**脚本负责机械扫描不漏候选，AI 负责语义判同与归并/新建决策，校验脚本负责兜底结构与回挂。**

## 通用模块新建 / 登记完整流程（硬门禁，禁止等用户提醒）

新建或补完任何一个通用模块 `GM###`，必须按下面顺序全部做完，少一步都不算完成；不要等用户提醒「第一步要登记」「PRD 要放到位」「总开发表只有编号」。

1. **筛查与立项**：先按上面的「前置门禁」跑 `screen_existing_modules.py`，确认不是已有模块重复新建；领下一个可用 `GM###` 号。
2. **建标准包**：`模块包/通用模块/GM###/` 至少含 `module.json`、`README.md`、Python / JS 核心、演示页、双语言测试；`module.json` 的 `contract.provides` 必须先有 `interfaces.json` 接口 key。
3. **第一步：登记（必须最先做）**
   - `模块包/通用模块/GM###.json`：`schema=gameplug.generic_module/1.0`，含完整字段与至少 1 条 `sources`。
   - `模块包/通用模块/index.json`：追加条目，`count` 与 `updated_at` 同步。
   - `游戏登记汇总/modules.json`：来源模块条目必须挂 `generic_id` 指回 `generic:xxx`（多个来源逐个挂）。
   - `游戏登记汇总/系统登记.xlsx`「标准模块登记」：必须新增/更新该 `GM###` 一行。
   - `游戏登记汇总/interfaces.json`：复用或新增接口 key（`IF-xxx`）。
4. **第二步：PRD 落位（登记完马上做，不能空着）**
   - 主展示目录：`游戏登记汇总/模块包/通用模块/模块PRD/功能标准块GM### 功能名PRD.md`。
   - 同步镜像：`项目PRD/子标准模块/` 与 `<LOCAL_MEMORY_DIR>
   - 命名：`功能标准块` + `GM###` + 功能名 + `PRD`；同一模块有多版本才在文件名加 `V0.1` 这类版本号。
5. **展示名统一**：所有登记处展示名一律 `GM### 功能名`（例：`GM058 数据表装载与索引`、`GM070 三选一抽选`）；`generic:xxx` 只允许出现在 `id` 列，不能拿编号或 `generic:xxx` 充当模块名。至少同步：`module.json`、`GM###.json`、`index.json`、`系统登记.xlsx`、`游戏模块标准化总开发表.xlsx`。
6. **同步总开发表**：`游戏登记汇总/游戏模块标准化总开发表.xlsx` 的「标准模块台账」「模块能力与缺口」「来源回挂明细」「总览」必须按最新模块数同步；台账编号列要显示「GM### 功能名」而不是只有 `GM###` / `generic:xxx`。
7. **一条命令兜底**（若 WPS 正打开 `游戏模块标准化总开发表.xlsx`，先关闭该文件窗口释放锁，再运行）：
   ```powershell
   python skills/gameplug-module-decompose/scripts/register_generic_module.py
   python 游戏登记汇总/模块包/通用模块/validate_generic_modules.py
   ```
   `register_generic_module.py` 自动补 `GM###.json`、`index.json`、展示名、`系统登记.xlsx`、总开发表、PRD 三处落位与 `modules.json` 来源回挂；`validate_generic_modules.py` 必须 0 错误。
8. **通知项目**：登记 + PRD + 校验全部通过后，再转 `skills/gameplug-new-module-adoption/SKILL.md` 自动进入待询问；不要在登记没完成时提前问。

## 字段规范（`gameplug.modules/1.1`）

`games[<game_id>]`：
```json
{
  "name": "游戏名",
  "root": "游戏库/目录名",
  "facets": {
    "language": ["Python"], "platform": ["电脑端"], "medium": ["本地程序"],
    "dimension": ["2D"], "genre": ["未分类"], "mode": ["未判定"]
  },
  "updated_at": 1797500000000
}
```
- `game_id` 必须与 `library.json` 的 key 一致（GitHub 仓库如 `owner/repo`，本地游戏如 `local:游戏名`）。
- `facets` 直接照抄 `library.json` 对应游戏条目的 `language / platform / medium / dimension / genre / mode`（单值包成数组，多值原样）。
- `root` 是游戏工程根相对仓库根目录的路径（如 `游戏库/开心消消乐/py-icehappy-master`）。

`items[]` 每条模块：
```json
{
  "id": "<game_id>/M042", "code": "M042", "game_id": "<game_id>",
  "name": "模块名", "rel": "相对游戏根的路径或目录", "path": "游戏库/.../文件",
  "is_dir": false, "kind": "source", "tags": ["入口启动"],
  "desc": "一句话说明它提供什么功能", "provides": [], "requires": [],
  "version": "1.0", "created_at": 1797500000000, "updated_at": 1797500000000,
  "scope": "functional", "role": "入口"
}
```
- `kind`：文件用 `"source"`，目录用 `"directory"`。
- `provides` / `requires` 填 `interfaces.json` 里的标准接口 key；不确定/不适用就留 `[]`。
- `created_at` / `updated_at` 用毫秒时间戳。

## 范围与角色（`scope` / `role` 只能从这两组选）

| scope | 含义 | 可用 role |
|---|---|---|
| `engineering` | 工程目录/辅助文件 | 文档、依赖、素材、许可、源码、工具 |
| `functional` | 功能模块 | 入口、底座、数据表、玩法系统、表现、界面 |

## 标签库（只用下列词，页面左侧「拼装内容（筛模块）」才会命中）

- **内容对象**：玩家角色、怪物、武器弹道、物品遗物
- **玩法系统**：移动AI、战斗射击、升级成长、奖励掉落、局内构筑、场景关卡、难度节奏、存档进度、音频反馈、UI交互
- **工程结构**：入口启动、核心底座、数据配置、渲染表现、素材文档工具

一个模块可给 1~3 个标签；`desc` 里写清为什么贴这个标签。

## 拆解步骤

1. **定位游戏**：在 `library.json` 找到目标条目，确认 `id`、`local_path`、`relative_path`、语言/平台/类型。
2. **看目录**：列出源码树，排除 `node_modules` / `.git` / `__pycache__` / `.idea` / `.godot` / `.vscode` / 测试文件；先读 README、入口文件和主脚本。
3. **分两类拆**：
   - **工程目录类**（`engineering`）：README/文档、依赖配置、素材目录（图片/音频/字体）、许可、构建/工具脚本目录。每类 1 条，`is_dir` 按真实类型。
   - **功能模块类**（`functional`）：按“功能”而不是机械按每个小文件。典型：入口主循环、核心底座、配置/数据表、玩法系统、渲染表现、界面 UI。
     - 一个文件承担一个功能 → 一条模块，`rel` 指该文件。
     - 一个大文件里塞了多种功能（如 `manager.py`）→ 按功能拆成多条模块，`rel` 都可指同一文件，但 `name`/`desc`/`role` 各不相同。
     - 一堆零碎文件属于同一功能（一组 UI 组件、一组小技能）→ 可合并成一条模块，`rel` 指入口文件或目录；重要的再单列。
     - 目录模块用 `is_dir: true`，`kind: "directory"`。
4. **给每个模块写**：`name`（短中文名）、`desc`（做什么、含哪些主要类/函数/能力）、`tags`、`scope`、`role`，必要时 `provides`/`requires`。
5. **写回 `modules.json`**：先 `json.loads` 读原文，只追加新条目、更新 `updated_at`，再以 `ensure_ascii=False, indent=2` 写回。旧条目不要改（除非用户明确要求修正）。
6. **生成源码目录与类方法梳理 xlsx（必做，别漏）**：
   - 路径：`游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx`。
   - 总表固定顺序（前 4 个 sheet）：
     1. `00_文件目录`（列：`# | 层级 | 文件 | 类型 | 行数 | 大小KB | 职责 | 主要导出 / 内容 | 明细 sheet（条目数） | 备注`）
     2. `01_README中文译文`（**强制，必须是第二个 sheet**；整篇 README 的中文译文，不能只写摘要或目录；原文为中文则标注“原文即中文”并完整收录；保留标题层级、列表、表格、代码块和链接地址）
     3. `02_核心口径`（列：`量 / 概念 | 含义 | 计算 / 出处 | 用在哪儿 | 代码位置`）
     4. `03_模块与调用链`（列：`# | 链路 / 主题 | 参与文件（按调用顺序） | 说明`）
   - 每个源码文件一个明细 sheet（sheet 名 ≤31 字符且唯一）：第 1 行 `路径　·　N 行　·　职责`，第 2 行 `共 N 项（类 / 方法 / 函数 / 常量）；行号对应源码。`，第 4 行表头 `# | 类型 | 名称 | 所属 | 行号 | 参数 / 签名 | 作用 | 原注释 / 设计要点`。
   - 明细可用 AST/正则从真实源码提取（类、构造函数、方法、函数、类型、信号、常量、变量），`行号` 写起止行，`作用` 优先用源码 docstring/上方注释；没有注释再按函数名/所属文件职责补写。
   - 生成后检查：`wb.sheetnames[1] == "01_README中文译文"` 且该表正文非空；每个明细 sheet 非空、sheet 名无重复、行号不超源码行数。
7. **回填登记**：把该 xlsx 相对路径追加进 `library.json` 对应条目的 `sub_tables`（保持已有项不丢），再重写 `游戏主登记表.xlsx`（在仓库根目录执行 `import server; server.write_master_xlsx(server.DB.favorites_all())`）。
8. **校验**：在仓库根目录运行自带脚本，必须 0 错误：
   ```powershell
   python skills/gameplug-module-decompose/scripts/validate_modules.py
   ```
9. **接口/页面验收**：
   - `GET http://127.0.0.1:8765/api/modules` 能返回新游戏与新条目数；
   - 打开「模块库」确认项目卡出现、模块卡片数量对、无控制台报错。
10. **交付**：交付修改后的 `modules.json`、新生成的梳理 xlsx（以及 `library.json`/主登记表如更新），并说明各游戏新增模块数与明细 sheet 数。

## 配套脚本

- `scripts/register_generic_module.py`：通用模块登记 / 名称统一 / 系统登记 / 总开发表 / PRD 三处落位 / `modules.json` 来源回挂的一站式同步脚本；每次新建或补完 GM### 后运行，再跑 `validate_generic_modules.py`。

- `scripts/screen_existing_modules.py`：拆模块前置筛查脚本，按功能名/说明/标签/接口 key 召回已有 GM 主模块、接口与同功能来源模块候选；只做机械召回，不替代 AI 判定。

- `scripts/validate_modules.py`：只读校验 `modules.json`（字段、id/code 去重、scope/role、tags 白名单、root/path 是否存在、path 与 root/rel 是否一致）。默认按脚本位置向上定位仓库根目录，也可传 `modules.json` 路径或设 `GAMEPLUG_ROOT`。
  ```powershell
  python skills/gameplug-module-decompose/scripts/validate_modules.py
  ```

## 使用顺序

```text
gameplug-game-register（登记 + README 译文/源码梳理工作簿）
  → 本 skill（拆模块写 modules.json + 校验）
  → gameplug-data-normalize（数据标准化）
```