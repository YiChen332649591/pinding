---
name: gameplug-game-register
display_name: 游戏登记
description: 游戏插拔平台的游戏登记标准流程：把下载或解压后的新游戏登记进 游戏登记汇总/library.json 与 游戏主登记表.xlsx，并生成《游戏名_源码目录与类方法梳理.xlsx》——第二个 sheet 必须是 README 中文译文，同时包含文件目录、核心口径、模块与调用链、逐源码文件类方法明细，最后回填 sub_tables。用户说「登记这个游戏 / 新游戏入库 / 补游戏登记 / 做游戏登记 / 生成源码梳理表」时使用。只读游戏源码，不修改镜像。
---

# 游戏插拔平台 · 游戏登记（`gameplug-game-register`）

把 `游戏库/` 里的新游戏正式登记进平台，并产出配套的**源码目录与类方法梳理工作簿**。这是「拆解成模块」之前的前置步骤；登记做完后，再按 `skills/gameplug-module-decompose/SKILL.md` 拆模块。

本文路径均相对仓库根目录。

## 输入与产物

- 输入：`游戏库/<目录>` 中已下载/解压的游戏工程（README、源码、配置、素材、许可）。
- 产物 1：`游戏登记汇总/library.json` 中该游戏的登记条目（已存在则补齐字段，不重复新建）。
- 产物 2（必做）：`游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx`。
- 产物 3：把产物 2 的相对路径追加进该游戏 `library.json` 的 `sub_tables`，并重写 `游戏登记汇总/游戏主登记表.xlsx`。
- 边界：只读游戏源码，**不改镜像文件**；不改 `modules.json` / `interfaces.json` / `adapters/`（那是拆解与对接步骤的事）。

## 铁律

1. **第二个 sheet 必须是 README 中文译文**：sheet 名固定 `01_README中文译文`，位置固定在第 2 个（索引 1），正文必须是整篇 README 的中文版本，不能只放摘要、目录或前几段。
2. **翻译忠实完整**：逐段翻译，保留原文的标题层级、列表、表格、代码块、图片与链接地址；技术名词保留英文（如 Godot、JavaScript、Player.js）。原文本来就是中文（或已有官方中文 README）时，完整收录原文，并在表头注明「原文即中文」。
3. **登记与梳理表两样都要出**：不能只写 `library.json` 不生成 xlsx；也不能只生成 xlsx 不回填 `sub_tables` 与主登记表。
4. **幂等**：重复登记同一游戏时，更新已有条目与已有工作簿，不重复建条目、不重复追加相同 `sub_tables` 路径。
5. **信息以真实材料为准**：README、源码、配置里读不到的不编造；语言/类型等推断不出就留空或用中性值。

## 梳理工作簿结构（固定顺序）

路径：`游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx`

| 顺序 | sheet 名 | 内容 |
|---|---|---|
| 1 | `00_文件目录` | 全部文件清单：`# \| 层级 \| 文件 \| 类型 \| 行数 \| 大小KB \| 职责 \| 主要导出 / 内容 \| 明细 sheet（条目数） \| 备注` |
| 2 | `01_README中文译文` | **强制**：第 1 行 `《游戏名》README 中文译文`，第 2 行 `原文：README.md · N 行 · 源语言：中文/英文`，第 3 行说明，第 5 行起逐行放中文译文/中文原文 |
| 3 | `02_核心口径` | `量 / 概念 \| 含义 \| 计算 / 出处 \| 用在哪儿 \| 代码位置` |
| 4 | `03_模块与调用链` | `# \| 链路 / 主题 \| 参与文件（按调用顺序） \| 说明` |
| 5+ | 每个源码文件一张明细 sheet | 第 1 行 `路径　·　N 行　·　职责`；第 2 行 `共 N 项（类 / 方法 / 函数 / 常量）；行号对应源码。`；第 4 行表头 `# \| 类型 \| 名称 \| 所属 \| 行号 \| 参数 / 签名 \| 作用 \| 原注释 / 设计要点` |

- 明细 sheet 名 ≤31 字符且唯一；可用源码文件名或目录缩写（如 `config`、`core_grid`、`ai_AIAgent`）。
- 明细从真实源码提取：Python 用 `ast`；GDScript 按 `class_name/extends/signal/enum/const/var/func`；TypeScript 按 `class`/方法/`function`/`type`/`interface`/`const`。
- `行号` 写起止行（如 `40–184`）；`作用` 优先用源码 docstring / 上方注释，没有注释再按函数名与文件职责补写。
- 不要把依赖目录（`node_modules`、`.git`、`.godot`、`__pycache__` 等）和测试文件算进源码明细，可在备注说明。

## 登记步骤

1. **确认工程位置**：确认游戏目录在 `游戏库/<目录>` 下且已解压；找到工程根（如 `游戏库/<目录>/<子目录>`）。统计 `README*` 与源码文件。
2. **采集登记字段**：名称、来源（本地 / GitHub）、编程语言、操作平台、运行介质、表现形式、游戏类型、游戏模式、引擎、简介、本地目录、压缩包、源码根。
3. **写入 `library.json`**：
   - 先读现文件，已有同 `id`/`code` 则更新字段，不新建；新条目编号接续现有 `G###`。
   - 字段值以数组为主（`language/platform/medium/dimension/genre/mode`）；`updated_at` 用毫秒时间戳。
   - 写入前备份到临时目录；以 `ensure_ascii=False, indent=2` 写回。
4. **翻译 README**：
   - 定位工程根 `README.md`（若只有 `README_EN.md` 就翻它并注明）。
   - 英文 README 全文翻译为中文；中文 README 完整收录并注明原文即中文。
   - 校验：标题、章节、代码块、链接、图片地址齐全，没有漏段。
5. **生成梳理 xlsx**：
   - 按上面「固定顺序」生成 `00 → 01_README中文译文 → 02_核心口径 → 03_模块与调用链 → 逐文件明细`。
   - 目录行与明细条目均基于真实文件统计。
6. **回填登记**：
   - `library.json` 对应条目的 `sub_tables` 追加 `游戏登记汇总/游戏各项目源码目录与类方法梳理/<游戏名>_源码目录与类方法梳理.xlsx`（去重）。
   - 在仓库根目录重写主登记表：`import server; server.write_master_xlsx(server.DB.favorites_all())`。
7. **校验**：
   ```python
   from openpyxl import load_workbook
   wb = load_workbook(xlsx, read_only=True)
   assert wb.sheetnames[1] == "01_README中文译文", wb.sheetnames[:4]
   ws = wb["01_README中文译文"]
   assert ws.max_row > 5 and any(ws.cell(r, 1).value for r in range(5, min(ws.max_row, 12) + 1))
   ```
   - 确认 `library.json` 的 `sub_tables` 有该 xlsx 路径；
   - 确认 `游戏主登记表.xlsx` 对应行「子表」列出现该路径；
   - 确认所有明细 sheet 非空、无重复命名。
8. **交付**：交付新 xlsx、`library.json`、`游戏主登记表.xlsx`；说明 README 源语言、译文行数与明细 sheet 数。
9. **下一步**：需要拆模块时，按 `skills/gameplug-module-decompose/SKILL.md` 写 `modules.json`。

## 使用顺序

```text
下载/解压 → 本 skill（登记 + 梳理工作簿，第 2 sheet = README 中文译文）
          → gameplug-module-decompose（拆模块写 modules.json）
          → gameplug-data-normalize（数据标准化配置与一键清洗）
```