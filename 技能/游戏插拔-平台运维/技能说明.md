---
name: gameplug-platform-ops
display_name: 游戏插拔平台操作
description: 游戏插拔平台（GamePlug）的维护与操作手册：启动本地服务、目录约定、页面页签、常用操作、接口速查与排错。用于部署/启动平台、日常维护或排查服务与接口问题时使用。
---

# 游戏插拔平台操作（`gameplug-platform-ops`）

本地单机运行的模块化游戏拼装平台：`server.py`（Python 标准库 HTTP 服务，端口 `8765`）+ `index.html`（单文件大面板）。本文件里的路径都相对**仓库根目录**。

## 启动

```powershell
cd <仓库根目录>
python server.py
# 浏览器打开 http://127.0.0.1:8765
```

- 必须通过 `http://127.0.0.1:8765` 打开，不能直接 `file://` 打开 `index.html`。
- 改了 `server.py` 必须重启服务；重启前先清掉占用 `8765` 的旧进程。
- 依赖：Python 3.10+；导出主登记表需要 `openpyxl`（`pip install openpyxl`）。
- Windows 下也可以双击 `启动平台.bat`。

## 目录约定

| 路径 | 用途 |
| :--- | :--- |
| `游戏库/<游戏名>/` | 游戏工程目录（下载解压或本地放入）；按配方生成的新项目也落在这里，带 `.gameplug/applied_recipe.json` 与 `APPLIED_CHANGES.md` |
| `游戏库压缩包/<游戏名>.zip` | 收藏下载时保留的原始压缩包 |
| `游戏登记汇总/library.json` | 游戏登记真源（DB 门面层读写） |
| `游戏登记汇总/游戏主登记表.xlsx` | 主登记表（每次登记变更自动重写） |
| `游戏登记汇总/游戏各项目源码目录与类方法梳理/` | 各游戏源码梳理工作簿（第 2 个 sheet 固定为 `01_README中文译文`） |
| `游戏登记汇总/modules.json` | 模块索引（模块库、拼装、打包读取） |
| `游戏登记汇总/interfaces.json` | 标准接口字典 |
| `游戏登记汇总/adapters/` | 各游戏真实符号 → 标准接口的适配表 |
| `游戏登记汇总/normalize_configs/` | 数据标准化配置（每游戏一份） |
| `游戏登记汇总/normalized/`、`reports/` | 标准化 JSON 与校验报告 |
| `游戏登记汇总/plugins/`、`plugin_state.json` | 插件模块包与启停状态（对应界面「插件管理」） |
| `游戏登记汇总/拼装配方/` | 拼装配方 JSON（`<id>.json`，`gameplug.recipe/1.0`） |
| `游戏登记汇总/拼装槽位.json`、`拼装标签.json` | 功能卡/通用插槽节点与需求标签配置 |
| `规范/插件规范/` | `module.json` 规范（`MODULE_SPEC.md`、`module.schema.json`）与示例模块 |
| `normalize_cli.py` | 数据标准化统一 CLI 入口 |
| `CSV数据/<游戏名>/` | 按项目存放的标准化 CSV 导出 |
| `导出包/<包名>/<包名>.zip` | 工程打包导出产物 |
| `AI配置/ai_config.json` | 本地 AI 接口配置（含 API Key，`.gitignore` 忽略） |
| `skills/` | 本项目公开 AI skill 包 |

> 以上运行期目录/文件（`游戏库/`、`游戏登记汇总/`、`CSV数据/`、`导出包/`、`AI配置/` 等）已在 `.gitignore` 中，不进 Git。

## 面板页签

- **检索收藏**：GitHub 搜索 / 粘贴 `owner/repo` 生成候选卡 → 自动下载并解压登记；支持排序、中文/新项目筛选、分页、简介翻译、搜索标签库。
- **游戏库**：已登记游戏列表；支持类型筛选/手动改类型、自动翻译简介、浏览文件/读 README、打开子表/主登记表、导出 CSV、移出库。右上角「载入项目」默认不勾选。
- **模块库**：按项目 / 工程目录 / 功能模块及左侧标签筛选模块。
- **插件管理**：`module.json` 模块包导入、启停、删除、依赖与冲突校验。
- **AI 接入**：平台级 OpenAI 兼容接口配置、连接测试、提示词试跑（不执行插件代码、不做模型微调）。
- **数据标准化**：表芯片、规则、问题列表、重跑标准化、下载/导出 CSV。
- **制作游戏**：需求标签推荐 → 功能卡勾选/初学者模式 → 专业节点连线 → 配方 JSON → 节点参数与字段级映射 → 按配方生成新项目 → 工程打包导出。
- **游戏素材管理**：跨项目美术/音频索引、用途与许可标注、复制复用、AI 生成。
- **README / 版本 / 开发指导 / 顺序开发**：查看项目说明、Git 分支与回滚、能力清单与施工路线。

左侧筛选分两组：「拼装内容（筛模块）」与「游戏属性（筛游戏）」；多选同组取并集、跨组取交集。

## 常用操作

1. **登记新游戏**：把工程放到 `游戏库/`（或检索页自动下载）→ 读 `skills/gameplug-game-register/SKILL.md`，写 `library.json`、生成源码梳理工作簿（第 2 个 sheet `01_README中文译文`）、回填 `sub_tables` 并重写主登记表。
2. **拆解成模块**：读 `skills/gameplug-module-decompose/SKILL.md`，写 `游戏登记汇总/modules.json`，运行 `skills/gameplug-module-decompose/scripts/validate_modules.py` 校验。
3. **数据标准化**：读 `skills/gameplug-data-normalize/SKILL.md`，写配置并用 `normalize_cli.py` 或页面按钮执行。
4. **收藏 GitHub 项目**：检索页先看候选卡 → 点自动下载 → 拉信息 → 推断属性 → 下载 zip → 解压到 `游戏库/<仓库名>/` → 写主登记表。
5. **本地登记接口**：`POST /api/game/add-local`（`dir / name / language[] / platform[] / medium[] / dimension[] / genre[] / mode[] / engine / description / archive / sub_tables[]`）。
6. **文件管理**：游戏卡片「浏览文件 / 读 README」；支持改名、删除、系统程序打开，路径限定在仓库根目录内。

## 接口速查

- 检索/收藏：`GET /api/search`、`GET /api/repo/meta?repo=`、`GET /api/favorites`、`POST /api/favorite/add|redownload|open|remove|kind`、`GET /api/search-tags`、`POST /api/translate`、`POST /api/translate/batch`
- 登记/文件：`POST /api/game/add-local`、`POST /api/game/scan`、`POST /api/master/open`、`GET /api/fs/list|read|raw`、`POST /api/fs/rename|delete|open`
- 版本：`GET /api/versions`、`POST /api/versions/checkout`、`POST /api/archive`
- 模块/接口/适配：`GET /api/modules`、`GET /api/interfaces`、`GET /api/adapters`
- 标准化：`GET /api/normalized?code=`、`GET /api/normalized/csv?code=&table=`、`POST /api/normalize/run {code}`、`POST /api/normalized/export-csv {code}`
- 插件：`GET /api/plugins`、`POST /api/plugins/import {path}`、`POST /api/plugins/toggle {id,enabled}`、`POST /api/plugins/remove {id}`
- AI：`GET|POST /api/ai/config`、`POST /api/ai/test`、`POST /api/ai/chat`
- 拼装：`GET /api/assembly/catalog|recipes`、`POST /api/assembly/preview|save|delete|generate`
- 素材：`GET /api/assets`、`POST /api/assets/meta|copy|generate`
- 打包：`GET /api/package/tree?game_id=`、`POST /api/package/export`、`GET /api/package/download?name=`

## 排错与注意点

- 校验时在仓库根目录运行：`python skills/gameplug-module-decompose/scripts/validate_modules.py`。
- GitHub 下载走 `zip/refs/heads/<default_branch>`（`zipball/HEAD` 会 404）；未认证搜索有频率限制，可配 `GITHUB_TOKEN`。
- 生成新项目只复制来源镜像，不修改原镜像；重名返回 409，不覆盖已有目录。
- AI Key 只写本地 `AI配置/ai_config.json`，接口返回脱敏尾号；不要把 `AI配置/` 提交到 Git。
- 写主登记表依赖 `openpyxl`；平台运行期数据都在 `.gitignore` 中，克隆仓库后首次运行会按需重建空目录/文件。