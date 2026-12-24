# 拼钉（Pinding）

拼钉（代码与协议中沿用 GamePlug 作为功能/项目标识）一个本地运行的开源 AI 游戏制作与模块化拼装平台：
- **AI制作游戏**：从一句话游戏想法出发，由 AI 拆需求、选标准模块、规划画风与素材并一键生成新项目。
- **模块生成游戏**：也可以通过逆向开源游戏登记进库，由 AI 拆模块、对接接口、清洗数据，再用标准模块拼装成新游戏（纯模块拼装，无需AI辅助）。
缺素材时到制作工坊补齐；平台同时提供素材管理、可玩校验、数据标准化与工程打包导出。

- **当前版本**：v0.1.0 首个公开预览版：提供两个游戏项目生成案例，当前发布清单勾选 21 个标准模块。
- **README 版本**：当前版为 `README.md`；历史版本按版本保存在 [`历史版本/README版本/`](历史版本/README版本/)，发布分支或者补充版本时，请用AI制作一份README.zh-CN.md的文档，不胜感谢！
- **运行方式**：本机 Python 服务 + 浏览器大面板（默认 `http://127.0.0.1:8765`）
- **仓库边界**：平台代码与规范文档进入 Git；游戏源码、下载压缩包、登记数据与标准模块默认不进入 Git。

## 能做什么

- **AI 做游戏**：在「制作游戏 → 一键 AI」输入游戏想法，通过标准模块组合拼装并一键生成新项目。
游戏系统模块缺少时AI自动完成搭建，但稳定性不做保证。缺素材时到制作工坊按风格补齐（支持像素/高清美术、精灵表动画）。配置了平台 AI 时走真实模型，未配置时自动降级本地规则，流程仍可跑通。
- **找游戏**：搜索 GitHub 游戏项目。
- **管游戏**：管理本地根目录下的游戏库。
- **拆模块**：用 `modules.json`、`interfaces.json` 和适配表记录模块提供/需要的接口；按分类查看模块与源码入口。**拆解模块、模块链接/接口对接、数据清洗配置都需要 AI 参与**（见下文「AI 参与节点」）。
- **拼游戏**：两种模式。
**需求标签模式**：需求标签 → 推荐并勾选功能卡 → 自动补依赖与配对连线 → 专业节点画布 / 配方 JSON → 保存配方
**手动勾选模式**：勾选功能卡 → 自动补依赖与配对连线 → 专业节点画布 / 配方 JSON → 保存配方
  **从 `游戏登记汇总/模块包/标准壳/` 按拓扑序真实装配已验证的标准模块包**生成新项目（支持跨游戏混装，不再复制某个游戏的整个镜像）。
插拔门禁：只有 `language.status=verified` + `contract.status=complete` + Python/HTML 入口存在且语法通过的标准模块包才可参与拼装。
- **管素材**：跨项目浏览美术资源（含公共开源 UI 素材库）、音频资源和代码合成音效；按用途 / 来源两维筛选、使用AI辅助批量标注。
- **用工具**：游戏库末尾「辅助工具」目录页按 美术 / 音频 / 代码 / 角色合成 整理游戏制作辅助工具，显示许可、平台接入状态与能否一键调用。
- **理数据**：配置驱动的数据标准化，把游戏数据整理为统一 JSON、CSV 和校验报告。
- **转语言**：「语言转换」默认是全量文案本地化：扫描整个项目的 HTML/HTM、JS/TS/JSX/TSX/MJS/CJS、GDScript、Java、C#、C/C++/H/HPP、Lua、Go、Rust 与 CSS，默认全选可转换文件；每页 12 条仅用于显示、不限制处理数量，支持跨页保持选择与搜索；提供中文 / 英文 / 中英双语三种模式，生成 `i18n/gm028_texts.js` 文案键表及按需语言辅助文件（如 `GPI18n.java/cs`、`gp_i18n.hpp/lua/go/rs`、`gm028_texts.gd`），并把原文接入语言 key；执行前保存整批快照，输出已转换 / 待确认 / 跳过 / 失败四类结果，支持整批撤销。原 D11 源码移植（多编程语言 → Python 逻辑 + HTML/JS 界面）折叠保留在页底，产物仍写入 `转换产物/`、不改原项目。
- **导工程**：勾选文件与模块，连同拼装配方打成独立导出包（目录 + zip，附启动说明与版本清单）。
- **可追溯**：版本 / 分支 / 提交 / 回滚、一键存档快照。
- **切语言**：v0.51 起支持界面中 / 英切换。

## 功能一览

| 页签 / 模块 | 主要能力 |
| :--- | :--- |
| 检索收藏 | GitHub 关键词检索|
| 游戏库 | 根目录扫描与登记、类型筛选（全部 / 游戏 / 工具框架 / 资料 / 待确认）|
| 辅助工具 | 游戏库末尾目录页：按 美术 / 音频 / 代码 / 角色合成 筛选与搜索；卡片显示许可、平台接入状态、一键调用、仓库链接与标签；聚合 `游戏登记汇总/辅助工具.json` 与 `插件库` 中 `type=tool` 的已有外部工具登记 |
| 模块库 | 模块索引、标准接口字典、源码适配表、按范围与分类筛选、查看源码/目录；每张卡显示语言状态（未统一 / 待验证 / 已统一）、接口契约（缺接口 / 部分 / 完整）与可插拔/阻塞原因；范围新增「编辑模块」标签：左侧切换为《50 类子模块矩阵》36 个子系统筛选，勾选后展开第二栏「类 / 方法」列出对应模块的类与函数（多选按子系统分组排列） |
| 插件管理 | 按 `gameplug.module/1.0` 校验并导入旧版插件（v0.43 起旧版插件默认标记为不可插拔，需升级到 `gameplug.module/2.0` 标准模块包），启用/停用/删除，依赖与冲突检查 |
| 制作游戏 | 一键 AI 模式（输入游戏想法 → AI 生成需求/模块/画风与素材规划/验收清单 → 套用到拼装并一键生成新项目 → 缺素材到制作工坊补齐）；
手工模式：⓪ 需求标签 → ① 功能卡勾选（仅显示通过标准模块包门禁的可插拔模块）→ 自动配对 / ② 专业节点连线 / 配方 JSON / 参数与字段映射 → 从标准壳拼装标准模块包生成新项目 → 工程打包导出 |
| 游戏素材管理 | 美术资源（图片/图集/字体/代码绘制；含公共开源 UI 素材库，用途 UI / 场景 / 人物 / 字体 / 其他；来源 已有整合 / AI 生成 两维筛选、来源/公共库徽标、批量改用途/标签）、风格库（v0.47：上传风格参考图 → UI/人物/场景三维风格卡 → 风格样板 → 按维度匹配现有素材 → 确认挂风格标；卡片风格徽标 + 风格筛选；AI Key 可用真实图像接口，否则本地占位图）、换皮包 → 规格校验与前后预览 → 一键应用/备份/回滚/历史记录/zip 导出；校验预览列出缺失槽位可 AI 补缺，应用后历史记录可一键打包换皮成品 zip；v0.50：换皮包卡片、校验详情与 active 历史行可一键「▶ 运行预览」，`/skin-preview/` 虚拟覆盖 H5 工程运行）、代码引用（只读扫描 HTML/CSS/JS/TS/Python/Godot/图集引用，按资源→代码文件/行号/模块分组，缺失告警）、AI 耦合（建议预览与可编辑用途/槽位/模块 → 确认复制+写 `window.GP_ASSETS` 清单+可选 HTML 标记块 → 一键回滚/历史）、音频资源、AI 生成、素材复用复制与标注、制作工坊（v0.55：像素美术 / 高清美术 / 合成台 / 精灵表 · 像素动画 4 个入口，产物自动归入美术资源；v0.59：精灵表入口叠加去背 / 统一脚线 / 锁色板 / 质检，导出新增 Aseprite JSON 图集 / Godot SpriteFrames / animation.json 3.0 动画包）、项目美术包（v0.56：已锁定项目美术套 / 可复用半成品 / 新建 / 提取默认套 / 复制 / 关联到项目；制作游戏 → 美术资源共用数据） |
| 数据标准化 | 配置驱动的 `js_esm` / `csv` / `json` 数据源清洗，输出标准 JSON、CSV 与校验报告 |
| 语言转换 | 全量文案本地化（默认）：全项目扫描 HTML/HTM、JS/TS/JSX/TSX/MJS/CJS、GDScript、Java、C#、C/C++/H/HPP、Lua、Go、Rust 与 CSS，分页每页 12 条仅显示、全选跨页覆盖全部可转换文件；中文 / 英文 / 中英双语模式；文件分类（可转换 / 疑似 / 无文案 / 禁止修改 / 解析失败）；已有文案表增量合并、`i18n/gm028_texts.js` 与按需语言辅助文件生成、HTML 属性及源码字符串写回（日志/资源路径/常量/匹配模式等保守列待确认）；整批快照与撤销、四类结果与报告；AI 可用时返回结构化动作并由平台校验，未配置走本地规则路径。页底折叠保留 D11 工程语言转换（Python 逻辑 + HTML/JS 界面，输出 `转换产物/`，附校验与历史） |
| AI 接入 | OpenAI 兼容接口配置、连接测试、统一提示词试跑；Key 本地保存且页面只回显尾号 |
| 语言版本 | v0.51 起支持界面切换 |
| 缓存设置 | v0.52：配置组新增「缓存设置」页签 `#tab-cache`，可调「首轮扫描文件数」（1–5000，默认 500）与「缓存自动释放周期（天）」（1–30，默认 3），查看扫描/风格/引用/内存缓存状态，并支持立即释放全部缓存；素材页工具条新增「继续扫描」，项目筛选自动补扫当前项目下一批，刷新素材重置扫描缓存并重扫首轮 |
| 版本 | 分支与提交查看、切换与回滚 |

### 制作游戏工作流

```text
①自然语言制作游戏（别忘记接入API）
②手动模式
需求标签（可选）
   ↓ 自动推荐并预勾选
勾选功能卡（同一功能多项目聚合为一张卡）
   ↓ 自动补依赖 / 校验冲突 / 按接口配对
自动配对结果 ── 专业节点画布（手工连线、参数、字段映射）
   ↓                           ↓
保存拼装配方 JSON（gameplug.recipe/1.0）
   ↓
按配方生成新项目（标准壳 + 按拓扑序装配已验证的标准模块包；不复制原游戏镜像）
   ↓
工程打包导出（文件/模块勾选 + 配方 + 启动说明 + 版本清单）
```

## 快速开始

### 环境要求

- Python **3.10+**
- 现代浏览器（Chrome / Edge / Firefox / Safari）
- 可选：`openpyxl`（用于同步导出 `游戏主登记表.xlsx`；未安装时平台其余功能不受影响）

```powershell
pip install openpyxl
```

### 启动

**Windows**：双击项目根目录的 `启动平台.bat`（自动查找 Python、启动服务并打开浏览器；服务已在运行时只打开页面）。

或手动启动：

```powershell
python server.py
```

然后浏览器打开 **http://127.0.0.1:8765**。macOS / Linux 使用 `python3 server.py`。

> 不要直接双击 `index.html` 以 `file://` 方式打开：页面会提示红色警告条且无法调用本地接口，必须通过 `http://127.0.0.1:8765` 访问。

首次运行时，服务与面板会按需创建以下本地目录（均已在 `.gitignore` 中忽略）：

```text
游戏库/            游戏源码与本地项目
游戏库压缩包/      收藏时下载的原始压缩包
游戏登记汇总/      登记库、模块索引、接口字典、适配表、标准化数据、插件库、标准模块包（模块包/）、拼装配方等
CSV数据/           标准化 CSV 导出
导出包/            工程打包导出输出
转换产物/          语言转换输出（python/、web/、转换说明、convert_report.json）
AI配置/            AI 接口配置（含 API Key，不进 Git）
```

## 典型使用流程

1. **登记游戏**：在「检索收藏」搜索或粘贴仓库，先看候选卡片，再点「⬇ 自动下载」（或直接点「直接自动下载」）；AI 可先读 [`skills/gameplug-github-intake/SKILL.md`](skills/gameplug-github-intake/SKILL.md) 走完检索、预览去重、下载、类型判断与属性校验。也可以把本地工程放进 `游戏库/` 后在「游戏库」扫描登记。
2. **登记整理子表**：由本地 AI 按 [`skills/gameplug-game-register/SKILL.md`](skills/gameplug-game-register/SKILL.md) 为新游戏生成 `游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx`——**第 2 个 sheet 固定为 `01_README中文译文`**（整篇 README 的中文译文；中文原文则完整收录并注明），其余依次为文件目录、核心口径、模块与调用链和逐源码文件类方法明细；路径回填 `library.json` 的 `sub_tables` 并重写主登记表。这是拆解模块前的必做步骤。
3. **建立模块与接口**：由 AI（平台内接入或本地 AI 工作项目）读源码，拆出 `游戏登记汇总/modules.json` 模块、`interfaces.json` 标准接口对接与 `adapters/` 适配表，平台据此生成模块库与拼装目录。
4. **拼装游戏**：在「制作游戏」选需求标签或直接勾选功能卡（只列出通过门禁的可插拔标准模块包）→ 自动配对或进入专业节点画布 → 保存配方（存在未通过门禁或缺失接口的节点时不允许保存）→ 按配方从 `游戏登记汇总/模块包/标准壳/` 拼装生成新项目。
5. **管理素材与数据**：在「游戏素材管理」标注、复用或生成素材；在「数据标准化」清洗游戏数据。
6. **工程语言转换**：在「语言转换」选项目和源码文件（建议按模块分批，JS/TS 为试点），目标勾选 Python 逻辑 + HTML/JS 界面后点「开始转换」；配置了平台 AI 接入时由 AI 生成完整逻辑与界面，未配置或失败时自动回退本地规则初转骨架。产物在 `转换产物/<名称>_<时间>/`，校验结果、待办与说明见「转换说明.md」；转换结果纳入标准模块包 `standard/` 的流程尚未接通。
7. **导出工程**：在「工程打包导出」勾选文件与模块，生成导出目录和 zip。
8. **存档**：用顶栏「存档」或「版本」页签保存快照、查看提交与回滚。
9. **个人模式**：用工作台内任意搜索栏输入「存档」或「版本」页签保存快照、查看提交与回滚。

## AI Skills（必备技能包）

仓库根目录的 [`skills/`](skills/README.md) 收录了做这个项目必备的 5 个 AI 技能（公开版，路径全部相对仓库根目录；可直接挂到 AI 工作区 skills 目录，或让 AI 先读对应 `SKILL.md`）：

| 顺序 | Skill | 入口 | 作用 |
| :---: | :--- | :--- | :--- |
| 0 | 平台操作 `gameplug-platform-ops` | [`skills/gameplug-platform-ops/SKILL.md`](skills/gameplug-platform-ops/SKILL.md) | 启动服务、目录约定、页面页签、常用操作、接口速查与排错 |
| 1 | GitHub 下载登记归类 `gameplug-github-intake` | [`skills/gameplug-github-intake/SKILL.md`](skills/gameplug-github-intake/SKILL.md) | GitHub 检索候选、预览去重、自动下载解压、判断 `game/tool/reference`、校验属性并写 `library.json` 与主登记表 |
| 2 | 游戏登记 `gameplug-game-register` | [`skills/gameplug-game-register/SKILL.md`](skills/gameplug-game-register/SKILL.md) | 新游戏入库：写 `library.json`、生成源码梳理 xlsx（第 2 个 sheet 固定为 `01_README中文译文`）、回填 `sub_tables` 与主登记表 |
| 3 | 拆解成模块 `gameplug-module-decompose` | [`skills/gameplug-module-decompose/SKILL.md`](skills/gameplug-module-decompose/SKILL.md) | 读源码拆功能模块写 `modules.json`，自带 `scripts/validate_modules.py` 校验 |
| 4 | 数据标准化 `gameplug-data-normalize` | [`skills/gameplug-data-normalize/SKILL.md`](skills/gameplug-data-normalize/SKILL.md) | 写/改清洗配置，跑 `normalize_cli.py` 或平台按钮，输出标准 JSON / 校验报告 / CSV |

## AI 参与节点（重要）

本平台**不是纯规则自动化**：拆解模块、模块链接（接口对接）、数据清洗配置这些需要读源码做语义判断的环节，都需要 AI 参与。接入方式二选一：

1. **平台内接入 AI**：在「AI 接入」页配置 OpenAI 兼容接口（`base_url` / `model` / `api_key`），由平台按钮或后端接口调用模型；Key 只保存本机 `AI配置/ai_config.json`，不会进入 Git。
2. **本地 AI 工作项目部署**：在本地用 AI 工作区 / CLI，按 [`skills/`](skills/README.md) 里的技能读取源码并执行，把结果写回 `游戏登记汇总/`（`gameplug-github-intake` GitHub 下载登记归类、`gameplug-game-register` 游戏登记、`gameplug-module-decompose` 拆解成模块、`gameplug-data-normalize` 数据标准化、`gameplug-platform-ops` 平台操作）；平台页面只读取结果。

> 当前状态：平台内已具备 AI 配置、连接测试、统一提示词试跑，以及素材生成的 OpenAI 兼容图像接口调用；拆解、清洗、对接、连线目前主要由本地 AI 按 skill 执行并落盘，页面上的「一键 AI 拆解 / 对接」按钮尚未实现。

| 流程节点 | AI　接入 | AI 做什么 | 产出 / 落点 |
| :--- | :--- | :--- | :--- |
| 检索与类型判断 | 可选 | 判断仓库是游戏 / 工具框架 / 资料；翻译卡片简介 | 当前为规则分类 + 翻译接口，类型可手改 |
| 游戏登记与源码梳理 | **必需** | 登记元数据写 `library.json`；生成源码目录与类方法梳理 xlsx（第 2 个 sheet 为 `01_README中文译文`，英文 README 全文翻译，中文原文完整收录）；回填 `sub_tables` 与主登记表 | `游戏登记汇总/library.json`、`游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx`、`游戏主登记表.xlsx`（skill：`游戏登记`） |
| 下载后拆解模块 | **必需** | 读 README、入口和源码，按功能拆模块，写名称、描述、`scope`/`role`/`tags`、`provides`/`requires` | `游戏登记汇总/modules.json`（skill：`游戏拆解成模块`） |
| 模块链接 / 接口对接 | **必需** | 把真实源码符号和字段对到 `interfaces.json` 的标准接口 key，判断 `mapped` / `partial` / `gap` / `correction`，写字段映射 | `游戏登记汇总/adapters/<code>.json` + 模块 `provides`/`requires` |
| 数据清洗 / 标准化 | **必需（配置阶段）** | 读源码数据结构，写/改 `normalize_configs/<code>.json`，决定字段映射、枚举/ID 统一及哪些表走适配器 | `游戏登记汇总/normalize_configs/`；运行由确定性脚本 `normalize_cli.py` / 平台按钮执行，输出 `normalized/`、`reports/`、`CSV数据/` |
| 拼装 / 选卡与连线 | 可选（复杂对接建议） | 从需求推荐功能卡；专业画布生成连线、参数、字段映射和配方 JSON（规则配对只给候选） | `游戏登记汇总/拼装配方/<id>.json` |
| 素材复用与 AI 生成 | 可选 | 标注用途 / 标签 / License、写生成提示词；调用 `local_svg` / ComfyUI / OpenAI 图像接口 | `asset_meta.json`、`asset_generations.json`、项目素材目录 |
| 打包导出与验收 | 可选 | 检查勾选文件 / 模块、读启动说明与验收日志 | `导出包/<name>/` |

### 模块链接也需要 AI 吗？

需要。模块链接分两层：

- **key 级配对**（一个模块 `provides` 的接口 key 与另一个模块 `requires` 的 key 同名）可以由平台规则自动配对；
- **真实源码对接**（例如把 `enemies.js` 里的 `ELITES`、`hpSec` 映射为标准接口 `monster.catalog` 的 `hp`，并判断缺口/归类纠正）必须由 AI 读代码，产出适配表和字段映射。

## 标准模块包

游戏模块与插件统一使用 `gameplug.module/2.0` 标准模块包清单，目录为 `游戏登记汇总/模块包/<游戏码>/<模块码>/`：

```text
module.json
standard/python/main.py     # 标准逻辑入口（Python，可定义 register(context)）
standard/web/index.html     # 标准界面入口（HTML/JS）
```

`module.json` 至少包含 `schema / id / name / version / origin / source / language{source,standard,status} / contract{status,entry{logic,ui},provides,requires} / params / files`。语言标准固定为 `python+html`，状态按 `raw → converted → verified` 推进；接口契约分为 `complete / partial / missing`。

**插拔门禁**：`AssemblyManager.catalog()` 为目录中每个模块输出 `pluggable` 与 `blocked_reasons`；`plan / graph_plan / save_recipe / generate_project` 统一拦截未 `verified`、契约不是 `complete`、标准入口缺失或 Python 语法不通过、以及旧版 `gameplug.module/1.0` 插件的模块。模块库卡片显示语言/接口状态与阻塞原因；制作游戏列表只展示可插拔模块。

**当前发布清单勾选标准模块**：21 个。
### 两个可维护项目（首批登记）

| 项目 | 类型 | 数据文件 | 表数 |
| :--- | :--- | :--- | :--- |
| 三间地牢 ARPG `local:三间地牢ARPG` | 代码常量 | `导出包/测试/三间地牢ARPG/dungeon_core.js`（`HERO_DEFS` 4 英雄 / `ENEMY_DEFS` 6 怪含 Boss / `ROOMS` 3 房） | 3 |
| 萌怪围城 `local:萌怪围城` | CSV 表驱动 | `导出包/测试/萌怪围城/data/*.csv`（15 张：主动道具 / 词条 / 神兵 / 恩赐 / 全局配置 / 事件 / 局外成长 / 怪物 / 混沌契约 / 特权 / 稀有 / 奇物 / 套装 / 状态 / 武器；保存后自动重建 `data/tables.js`） | 15 |


- 常量解析：从 JS / HTML 源码抽 `const NAME = {…}` / `[…]` 字面量，用本机 node `new Function('return (' + 字面量 + ')')` 求真值；`BEHAVIOR_CONFIG` 的表达式引用（如 `CAVE_BUILD_COST`）按依赖再抽一次后代入求值；抽不到时按 `const NAME = …;` 原文落一行文本，不报错。
- 表结构：对象 → 一行 `{键: 值}`；数组 → 每项一行；单元格里对象 / 数组压成 JSON 字符串显示。


### 辅助工具目录页

- 位置：游戏库二级页签末尾 `游戏库 → 检索收藏 → 辅助工具`；顶栏其他分组未动。
- 数据：`游戏登记汇总/辅助工具.json` 的 4 个候选条目 + 自动汇总 `插件库` 中 `type=tool` 的 3 个外部工具登记，共 7 个（美术 2、音频 0、代码 3、角色合成 2）；接口 `GET /api/assist-tools`。
- 展示：分类筛选（全部 / 美术 / 音频 / 代码 / 角色合成）、关键词搜索、刷新；每张卡显示许可、平台接入状态（已接入平台 / 已登记（未接入）/ 未接入）、能否一键调用、仓库链接与标签。当前 0 个已接入、0 个可一键调用；3 个插件库工具为「已登记（未接入）」，TEngine 许可沿用登记显示「未确认」。

> **借鉴/引用记录**
> - 来源：`sparklinlabs/superpowers-asset-packs`（https://github.com/sparklinlabs/superpowers-asset-packs，快照 `e8674a03ab44`）；使用内容：`素材库/开源UI/superpowers-asset-packs/` 下 1555 张图片，保留原 `LICENSE.txt` 与 `README.md`；方式：直接导入/引用；许可：CC0 1.0。
> - 来源：`game-icons/icons`（https://github.com/game-icons/icons，快照 `82d948812bfe`）；使用内容：`素材库/开源UI/game-icons/` 下 4239 个 SVG 图标，保留原 `license.txt` 与作者目录；方式：直接导入/引用；许可：CC BY 3.0（需署名，`viscious-speed`、`zeromancer` 为 CC0 1.0）。
> - 来源：`sanderfrenken/Universal-LPC-Spritesheet-Character-Generator`、`AHEKOT/ComfyUI_VNCCS`、`guiguiyan930-source/game-ui-design-workflow`、`Yu-Rin-Chi2/free-game-ui-assets-plugin`；使用内容：辅助工具目录中「美术 / 角色合成」候选条目（只登记名称、简介、许可、标签，未复制代码/素材、未接入、未调用）；方式：候选/登记（待接入）；许可：GPL-3.0（代码）/ CC-BY-SA / GPL（素材）、MIT、MIT、CC0-1.0（插件代码，站点素材条款需单独核对）。
> - 来源：`AirtestProject/Airtest`、`recastnavigation/recastnavigation`、`Alex-Rachel/TEngine`；使用内容：辅助工具目录「代码」类条目复用 `插件库` 中 `type=tool` 的外部工具登记元数据（未复制代码、未运行）；方式：已登记（未接入）；许可：Apache-2.0 / Zlib / TEngine 未确认。

## 运行源代码游戏

游戏库卡片（本地目录存在的条目）按钮行第一项是「▶ 运行」，点击后按工程类型分流：

| 工程类型 | 识别依据 | 运行方式 |
| :--- | :--- | :--- |
| H5 网页 | 根目录有 `index.html` | 新标签页打开 `/game/<游戏码>/index.html`，由服务静态托管该工程目录（路径越界 403） |
| Python | 根目录有 `main.py` 或 `*.py` | 自动挑选能 `import` 到入口所需第三方库的解释器起子进程（优先 `GAMEPLUG_PYTHON` 环境变量），工作目录为工程根；同一游戏重复点提示已在运行 |
| Godot | 根目录有 `project.godot` | 调本机 Godot（`GAMEPLUG_GODOT` 环境变量或自动搜索 `Godot*/`）以 `--path <工程目录>` 启动 |
| Node/TS | 根目录有 `package.json` | 暂不支持，状态条提示原因 |
| 其他 | 找不到入口 | 提示找不到入口文件 |

- 接口：`POST /api/game/run`，请求体 `{"id": "<游戏码或记录 id>"}`，返回 `{ok, mode, url|pid, message}`。
- 子进程输出写到 `运行日志/<游戏码>_<python|godot>.log`（本地目录，不进 Git）。
- 失败状态（`status=error`）或本地目录不存在的游戏卡片不显示运行按钮。

## 插件规范

旧版本地插件格式为 `gameplug.module/1.0`，必需字段包括 `schema / id / name / version / entry / type`，可选 `description / author / license / tags / provides / requires / conflicts / permissions / resources`。v0.43 起旧版插件仍可查看与启停，但在统一升级为 `gameplug.module/2.0` 标准模块包前不参与拼装。

- 规范文档：[`规范/插件规范/MODULE_SPEC.md`](规范/插件规范/MODULE_SPEC.md)
- JSON Schema：[`规范/插件规范/module.schema.json`](规范/插件规范/module.schema.json)
- 示例模块：`规范/插件规范/示例模块/`（`monster-catalog`、`spawn-director`）

当前插件管理只做清单校验、文件复制、启停状态与依赖/冲突检查，**不执行插件或模块代码**。

## 数据标准化 CLI

平台按钮与命令行共用同一套标准化引擎：

```powershell
python normalize_cli.py configs                  # 查看已配置的项目
python normalize_cli.py run --code <项目编号>     # 运行标准化并导出 JSON / CSV / 报告
python normalize_cli.py run --all --json         # 运行全部配置
python normalize_cli.py export-csv --code <编号>  # 只导出 CSV
python normalize_cli.py status --code <编号>      # 查看标准化状态
```

## 目录结构

仓库内（进入 Git 的部分）：

```text
.
├─ index.html                 单文件前端大面板（内联 CSS / JS）
├─ server.py                  本地 HTTP 服务（Python 标准库 + 可选 openpyxl）
├─ normalize_cli.py           数据标准化统一 CLI 入口
├─ sprite_forge_bridge.py     ASF 切帧增强桥接层（去背 / 对位 / 锁色 / 质检 / 引擎导出）
├─ tools/
│  └─ sprite_forge/           vendor 的 agent-sprite-forge（MIT）确定性脚本 + 许可声明
├─ 项目数值表/CSV/language.csv 整句级界面文案表（id / 汉语 / 英语）
├─ 历史版本/README版本/                按版本留存的只读 README 快照与索引
├─ 启动平台.bat                Windows 一键启动
├─ 规范/                       所有规范的唯一目录（见 规范/README.md）
│  └─ 插件规范/
│     ├─ MODULE_SPEC.md        module.json 规范
│     ├─ module.schema.json    JSON Schema
│     └─ 示例模块/              示例插件包
├─ 项目PRD/PRD.md             产品需求与路线文档
├─ 提过需要记住的/             用户提过要记住的、列了还没做的待办与提示词
│  ├─ 待开发记录/              待办清单、未做功能归档、拆解笔记
│  └─ 提示词/                  沉淀的提示词
├─ 商业模式/                   商业化与产品模式讨论
├─ skills/                     AI 必备技能包（平台操作 / GitHub下载登记归类 / 游戏登记 / 拆解成模块 / 数据标准化）
├─ .gitignore
└─ README.md
```

仅在本地存在（不进入 Git）：

```text
游戏库/  游戏库压缩包/  游戏登记汇总/（含 模块包/标准壳/）  CSV数据/  导出包/  AI配置/  运行日志/
```

> `游戏登记汇总/模块包/` 是唯一模块总目录：`<游戏码>/<模块码>/` 为标准模块包，`通用模块/` 为通用模块定义，`标准壳/` 为生成新项目的统一运行底座（Python `app.py` + HTML/JS 页面壳）。

## 数据与安全

- 服务只监听 `127.0.0.1:8765`，不对外网开放。
- AI API Key 只写入本地 `AI配置/ai_config.json`，页面回显脱敏尾号，不会进入 Git。
- 文件访问接口限制在项目根目录内，拦截目录穿越。
- 仓库不包含第三方游戏源码、美术、音频或字体；如需公开或分发由本平台处理过的游戏内容，请先确认原项目许可证与素材授权。
- 「移出游戏库」只修改登记，不删除本地文件；「复制素材」只复制不移动源文件。

## 当前边界

- 拼装系统是**静态校验 + 文件装配生成**，生成阶段不执行模块或插件代码，也不修改任何原游戏源码；生成的新项目通过 `python app.py` 运行标准壳后才会加载模块。
- 拆解模块、模块链接/接口对接、数据清洗配置依赖 AI 语义判断；未接入 AI 时只能手工维护或用规则做粗版，平台内一键触发尚未实现。
- 「按配方生成新项目」从 `游戏登记汇总/模块包/标准壳/` 复制底座并按拓扑序复制每个已验证标准模块包的 `standard/` 到新项目，写出 `app_manifest.json`、`wiring.json`、`web/modules_manifest.js` 与 `.gameplug/applied_recipe.json` / `APPLIED_CHANGES.md`，然后登记到 `游戏库/`；跨游戏模块可混合装配。旧版“复制单个原游戏镜像生成新项目”的真实拼装路径已移除。
- 「语言转换」页签当前产物仍只写入 `转换产物/`，尚未按模块写回 `模块包/.../standard/` 并自动把状态推进为 `verified`；完整模块转换、分支/差异报告与行为对照测试仍待后续迭代。
- 工程打包导出为确定性复制打包，尚未做依赖裁剪与导出包运行对照。
- AI 图像生成支持内置 `local_svg`（离线可用）、本地 ComfyUI（默认 `http://127.0.0.1:8188`）与 OpenAI 兼容图像接口（需配置 Key）；后两者需对应服务可用。

## 参与贡献

欢迎提交 Issue 或 Pull Request。提交前请确认：

1. 不包含任何第三方游戏源码、美术、音频、字体或未获授权的素材；
2. 不包含 `AI配置/`、API Key、本地路径或 `游戏登记汇总/` 下的私有数据；
3. 改动前说明目标与验收方式，改动后同步更新相关文档；涉及版本发布时按 `历史版本/README版本/` 规则留存对应版本 READMERE和ADME.zh-CN.md。

## 许可证

本项目采用 [Apache License 2.0](LICENSE)（Copyright 2026 Pinding contributors），并附 [NOTICE](NOTICE) 归属与品牌声明。

**品牌与名称使用**：Apache-2.0 授权覆盖代码与文档，允许使用、修改、再分发和商用；「拼钉」「Pinding」名称、Logo 与官方发布渠道不随 Apache-2.0 授权，GamePlug 仅作为代码与协议中的功能/项目标识。再分发时请保留 `LICENSE`、`NOTICE` 与版权/归属声明，修改过的文件需注明已修改；修改或重新打包后的版本请改名并注明来源，不得暗示是官方发布，也不得未经许可使用「拼钉」「Pinding」名称或 Logo 做商业背书。

仓库内引用的第三方内容（如 `tools/sprite_forge/` 的 agent-sprite-forge、示例游戏使用的 Superpowers CC0 素材等）其权利归各自作者所有，并遵循各自的许可条款；详见 `LICENSE` 末尾的第三方说明与各目录随附的许可文件。
