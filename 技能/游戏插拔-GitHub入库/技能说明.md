---
name: gameplug-github-intake
display_name: GitHub 下载登记归类
description: 游戏插拔平台的 GitHub 项目入库标准流程：按关键词/标签检索候选 → 预览并判断游戏/工具/资料 → 调用本地平台自动下载、解压、归档到游戏库 → 轮询状态 → 校验类型与自动推断属性 → 写入 library.json 与主登记表 → 把游戏项目交接给游戏登记、源码梳理与模块拆解。用户说「下载这个 GitHub 项目 / 把这个仓库收进来 / GitHub 搜索下载登记归类 / 重下失败项目」时使用。
---

# 游戏插拔平台 · GitHub 下载登记归类（`gameplug-github-intake`）

负责把 **GitHub 来源**的项目从候选变成平台里的正式登记记录：下载 zip → 解压到 `游戏库/<仓库名>/` → 判断 `game / tool / reference / unknown` → 推断语言/平台/介质/维度/类型/模式 → 写入 `游戏登记汇总/library.json` 与 `游戏登记汇总/游戏主登记表.xlsx`。

本 skill 只做「GitHub 入库和归类」这一段；游戏正式登记后的源码梳理工作簿按 `gameplug-game-register`，拆模块按 `gameplug-module-decompose`。**不修改游戏源码**。

## 前置条件

- 平台服务已启动：仓库根目录运行 `python server.py`，默认地址 `http://127.0.0.1:8765`（可用 `GAMEPLUG_URL` 覆盖）。
- 脚本只用 Python 标准库，路径：`skills/gameplug-github-intake/scripts/github_intake.py`。
- 平台未登录 GitHub 时搜索接口约 10 次/分钟容易 403；需要更高额度时设置环境变量 `GITHUB_TOKEN` 后重启服务。
- 单仓库 zip 上限 `MAX_ZIP_MB = 300`，超过会被平台拒绝下载。

## 流程总览

```text
检索候选（可选） → 仓库预览 / 去重 → 下载解压（自动管线） → 判断与纠正 kind → 属性校验 → 登记完成
                                                               │
                                                               ├─ game → gameplug-game-register（源码梳理 + README 译文 xlsx）
                                                               │           → gameplug-module-decompose（拆模块）
                                                               └─ tool / reference / unknown → 归档留存即可
```

## 步骤

### 1. 检索候选（用户没给具体仓库时）

- 页面：「检索收藏」页；接口：
  - `GET /api/search?q=<关键词>&language=<语言>&sort=stars&chinese=1&new=1&active=1&stars100=1&noarchive=1&page=1`
  - `GET /api/search-tags` 取当前标签库（分组标签，可点选组合）
- 候选字段看：`full_name`、`description`、`topics`、`kind`、`language`、`stars`、`archived`、`size_kb`、`license`、`pushed_at`。
- 筛选建议：排除 `archived=true`、空仓库、描述明显是教程/资料清单的项目；`kind` 只是自动粗判，必须看描述与 topics 复核。
- 把候选的 `owner/repo` 或 GitHub 链接交给下一步。

### 2. 预览与去重（下载前必做）

```powershell
python skills/gameplug-github-intake/scripts/github_intake.py owner/repo --preview
python skills/gameplug-github-intake/scripts/github_intake.py --list
```

- 预览接口：`GET /api/repo/meta?repo=owner/repo`（只拉 GitHub 元信息并粗判 `kind`，不下载）。
- 去重规则：登记主键是 `id = repo.lower()`。已存在记录时：
  - `status == done`：直接复用，不重复下载；
  - `status == error`：用 `--redownload` 重下（先看失败原因，必要时清理 `游戏库/_tmp` 残包）；
  - 正在排队/下载/解压：只轮询等待，不重复 `add`。

### 3. 下载、解压、归档

```powershell
# 标准：只下载并登记，使用自动判断的类型与属性
python skills/gameplug-github-intake/scripts/github_intake.py owner/repo

# 已确认类型时顺手纠正（可选项：game / tool / reference / unknown）
python skills/gameplug-github-intake/scripts/github_intake.py owner/repo --kind game

# 失败记录重下
python skills/gameplug-github-intake/scripts/github_intake.py owner/repo --redownload

# 需要机读结果（AI 后续消费）时
python skills/gameplug-github-intake/scripts/github_intake.py owner/repo --json
```

脚本内部走平台接口：

1. `POST /api/favorite/add {"repo": "owner/repo"}`（或已存在时走 `POST /api/favorite/redownload {"id": "owner/repo"}`），异步启动管线；
2. 轮询 `GET /api/favorites`，状态依次为 `pending → fetching → downloading → extracting → done`，失败为 `error` 并带 `status_msg`；
3. 下载 zip 到 `游戏库压缩包/<名称>.zip`，解压到 `游戏库/<仓库名>/`；
4. `status == done` 表示完成归位；**下载管线不会自动生成源码梳理工作簿，也不会自动拆模块**。

不要绕过平台脚本直接手动放压缩包或改 `library.json`（特殊修复除外）。

### 4. 判断收录类型（game / tool / reference / unknown）

平台判定函数 `classify_repo_kind(info)` 按名称 + 描述 + topics 关键词顺序匹配，优先级：

| 顺序 | kind | 判定线索（命中即归入） |
| :---: | :--- | :--- |
| 1 | `reference` | awesome、roadmap、tutorial、教程、指南、图谱、面试、cheatsheet、速查、学习路线、资料、书籍、阅读清单 |
| 2 | `tool` | framework、library、toolkit、sdk、cli、boilerplate、template、脚手架、开发框架、工具、插件、游戏引擎、game engine、自动化测试、navigation mesh、pathfinding、编辑器 |
| 3 | `game` | game、游戏、小游戏、独立游戏、roguelike、rpg、platformer、shooter、卡牌、肉鸽、playable、game jam、模拟经营、解谜、塔防、real-time-strategy、command-and-conquer、即时战略、回合制 |
| 4 | `unknown` | 以上都没命中 |

人工复核时看三处：GitHub 仓库描述 + topics、README 首段、仓库目录里有没有可运行的游戏入口（如 `index.html`、`main.py`、`project.godot`）。判断错了用脚本 `--kind <类型>` 或页面修改，调用 `POST /api/favorite/kind {"id": "owner/repo", "kind": "..."}`：

- 改为 `game`：平台会用名称/描述/topics/语言重新推断平台、介质、维度、类型、模式；
- 改为 `tool / reference / unknown`：平台/介质/维度/类型/模式写中性值（未判定/未分类），只保留语言字段。

### 5. 属性推断与校验

- `kind == game` 时，下载管线调用 `classify(info)` 推断：`language`、`platform`、`medium`、`dimension`、`genre`、`mode`、`engine`；读不出来的写 `未知` / `未判定` / `未分类`。
- `kind != game` 时只保留 `language`，其余属性为中性值（`未判定` / `未分类`）。
- 完成标准（脚本会自动检查并输出 `[注意]`）：
  - `status == done`；
  - `relative_path` 在 `游戏库/` 下且目录真实存在；
  - `archive` 在 `游戏库压缩包/` 下；
  - 主登记表已有对应行；
  - 归类与属性无未判定项；有未判定项时核对 README/源码人工补齐，或通过 `--kind` 纠正类型。
- 仅凭 README/描述仍判断不出的语言/类型等，保留中性值，**不要编造**。

### 6. 交接下一步

- `kind == game`：读取 `skills/gameplug-game-register/SKILL.md`，生成《<游戏名>_源码目录与类方法梳理.xlsx》（第 2 个 sheet 必须是 `01_README中文译文`），回填 `sub_tables` 后；再读 `skills/gameplug-module-decompose/SKILL.md` 拆模块写 `modules.json`。最后才进入 `gameplug-data-normalize`。
- `kind == tool / reference / unknown`：作为工具或资料归档在游戏库即可，不进入拆模块流程（除非人工复核后改回 `game`）。
- 下载失败的记录保留在 `library.json` 中为 `status=error`，不要伪装成 `done`；把 `status_msg` 告诉用户。

## 失败排查

| 现象 | 处理 |
| :--- | :--- |
| `HTTP 403`（搜索） | GitHub 搜索限流，等一分钟再试；或设置 `GITHUB_TOKEN` 后重启服务 |
| `HTTP 404` | 仓库不存在/已删除/私有，检查 `owner/repo` 拼写 |
| `status=error` 且 `status_msg` 提到 zip / BadZipFile / 不完整 | 网络中断或 codeload 限速：清理 `游戏库/_tmp` 残包后 `--redownload` |
| `status=error` 且 `status_msg` 提到 300 MB | 仓库过大，平台不下载，换候选 |
| 脚本报无法连接本地服务 | 在仓库根目录运行 `python server.py`，确认 8765 端口可访问 |
| `kind=unknown` | 看 README/描述人工判定，用 `--kind` 或页面改类型 |
| 属性为「未判定/未分类」 | 核对 README/topics/源码后补齐；`--kind game` 可触发重新推断 |

## 常用接口速查

| 方法 | 路径 | 作用 |
| :--- | :--- | :--- |
| GET | `/api/search?q=...&language=...&sort=stars&chinese=1&new=1&active=1&stars100=1&noarchive=1&page=1` | GitHub 关键词检索（返回候选与粗判 kind） |
| GET | `/api/search-tags` | 标签库分组与标签 |
| GET | `/api/repo/meta?repo=owner/repo` | 单仓库预览，不下载 |
| GET | `/api/favorites` | 当前登记库全部记录（含 status / kind / 属性 / 路径） |
| POST | `/api/favorite/add {"repo": "owner/repo"}` | 新增并异步启动下载管线；已存在返回 `existed:true` |
| POST | `/api/favorite/redownload {"id": "owner/repo"}` | 重下失败/需要刷新的远程仓库记录 |
| POST | `/api/favorite/kind {"id": "owner/repo", "kind": "game"}` | 纠正收录类型并重算/重置属性 |

## 自检清单

- [ ] 下载前已预览并检查过是否重复（`id = repo.lower()`）。
- [ ] 等待到 `status == done`，并确认 `relative_path` 目录真实存在，才报“已入库”。
- [ ] `kind` 已复核；不是看库里搜到的关键词就直接当真。
- [ ] 游戏项目已经交接给 `gameplug-game-register`，不是只写了 `library.json` 就算完。
- [ ] 失败记录保留 `error` 并说明原因，没有手改成 `done`。
- [ ] 没有修改游戏源码，没有手工伪造成 `library.json` 字段。