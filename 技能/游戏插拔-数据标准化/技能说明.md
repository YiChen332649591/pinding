---
name: gameplug-data-normalize
description: 游戏插拔平台的数据标准化一键清洗流程。按每游戏一份清洗配置表（normalize_configs/<code>.json），从 js_esm / csv / json 数据源只读提取静态数据/配置表，统一字段/枚举/ID，输出标准 JSON、校验报告和按项目存放的 CSV 数据表，并刷新平台「数据标准化」页。用户说「清洗数据 / 标准化 / 数据标准化中心 / 重跑标准化 / 导出 CSV / 给某游戏补标准化表」时使用。不修改原镜像源码。
---

# 游戏插拔平台 · 数据标准化（`gameplug-data-normalize`）

## 铁律
- **只读**：只读取游戏镜像源码或 CSV/JSON 数据源，绝不写回镜像；平台产物写到 `游戏登记汇总/normalized/<code>/`、`游戏登记汇总/reports/` 与根目录 `CSV数据/<游戏名>/`。
- **配置驱动**：清洗规则在 `游戏登记汇总/normalize_configs/<code>.json`（schema `gameplug.normalize_config/1.0`）；新增表或新游戏只改配置，不改 Python。
- **不动游戏逻辑**：函数型字段（`cost(lvl)`、`proc`、`reward_bonus`、`redOf()`、事件 `spawn/interact`）不强行序列化，标 `null` 或写进报告 `info`，留给适配器。
- **不猜字段**：映射规则必须能指向源码真实导出与符号；读不到就报 error，不编造。
- 语言/平台、2D/3D、类型模式是游戏级标签；玩家/怪物/武器/奖励/升级等是拼装分面。

## 统一执行入口（Skill 与平台按钮共用同一套脚本）
所有一键清洗/导出都走仓库根目录的 `normalize_cli.py`；平台「重新标准化」「🗂 导出 CSV」「下载当前表 CSV」按钮调用同一个 `server.normalize_game(code)` / `server.export_normalized_csv(code)`，所以 Skill 与按钮结果一致。

```powershell
cd <仓库根目录>
# 按配置重跑一个项目（写标准 JSON + 报告 + CSV）
python normalize_cli.py run --code G001
# 跑所有有清洗配置的项目
python normalize_cli.py run --all
# 只把已有标准 JSON 一键导出为 CSV（不重跑源码）
python normalize_cli.py export-csv --code G001
# 查看状态（不写文件）
python normalize_cli.py status --code G001
# 列出所有清洗配置
python normalize_cli.py configs
```
- 任一命令加 `--json` 输出机器可读结果；`run` 有 error 时退出码非 0。
- 等价 HTTP 接口（平台在跑时也可用）：
  - `POST /api/normalize/run` body `{"code":"G001"}`
  - `POST /api/normalized/export-csv` body `{"code":"G001"}`
  - `GET /api/normalized?code=G001`
  - `GET /api/normalized/csv?code=G001&table=weapons`

### 页面验收
打开 `http://127.0.0.1:8765`（不能 `file://`）→「数据标准化」检查表芯片、问题列表与下载按钮。改了 `server.py` 后必须先重启服务。

## 表清单（示例：暗潮地牢 G001）
| 表 | 源码文件 | 导出符号 | 行数 |
|---|---|---|---|
| monsters | src/data/enemies.js | ENEMIES/ELITES/SPECIALS/BOSSES | 22 |
| weapons | src/data/weapons.js | WEAPONS | 12 |
| statuses | src/data/status.js | STATUS/REACTIONS | 10 |
| boons | src/data/boons.js | BOONS/LEGENDS | 17 |
| pacts | src/data/pacts.js | PACTS | 10 |
| meta | src/data/meta.js | META | 10 |
| relics | src/data/relics.js | RELICS | 37 |
| affixes | src/data/affixes.js | AFFIXES | 30 |
| rares | src/data/rares.js | RARES | 13 |
| perks | src/data/perks.js | PERKS | 9 |
| sets | src/data/sets.js | SETS | 7 |
| actives | src/data/actives.js | ACTIVES | 8 |
| artifacts | src/data/artifacts.js | RED_WEAPONS | 8 |
| config | src/config.js | CONFIG/RARITY | 157 |
| events | src/game/events.js | EVENTS | 7 |

示例总数：15 张表 357 行，0 错误、1 警告（pacts 缺 reward_bonus）、55 提示。掉落/商店/宝箱（`src/game/rewards.js` 的 `buildOffers/rollChest/buildShop/...`）是动态生成器，不在静态清洗范围，走代码适配器。

## 清洗配置怎么写（新表 / 新游戏）
1. 复制示例配置 `normalize_configs/G001.json` 为 `normalize_configs/<code>.json`，改 `code / game_id / name / root`（`root` 相对仓库根目录）。
2. 每张表写：
   - `table / label / source_file`（相对 `root`）、`symbols`（js_esm 导出名）、`summary_text`、`fields`（标准字段元数据）。
   - `source_type`：`js_esm`（默认）/ `csv` / `json`；省略时按文件后缀推断。
   - `recipe.type`：`list`（数组逐条）、`dict_entries`（对象按 key 转行）、`flatten_config`（嵌套对象按点路径拍平）、`composite`（多个 part 拼一张表）、`regex_blocks`（JS 正则抽对象）。
   - 字段规格：`source_id / name / kind / id_format / fields[{out, op|from, ...}] / summary` 模板；op 支持 `get / mods / present_keys / flags_late / affix_map / tiers / tiers_summary / list / bool / equals / first / nonnull_choice / tag_compose / js_num / js_str / js_has_keys / js_string_list`。
   - 校验：`checks[{op,field,level,message,...}]`（`null / both_null / all_not_null / not_null / kind_not_and_null / empty / equals_null / config_empty`）、`global_issues`、`rules`。
3. **CSV 数据源**：写 `"source_type": "csv"`，`source_file` 指向 CSV；用 `csv_types` 指定列类型，如 `{"damage":"number","traits":"string[]","projectile_count":"int"}`；数组/对象单元格按 JSON 字符串解析，第一行是表头，编码 UTF-8（带/不带 BOM 均可）。
4. 跑 `normalize_game(code)` 或 `POST /api/normalize/run {"code":"<code>"}`，再核对 `normalized/<code>/`、`reports/` 与 `CSV数据/<游戏名>/`。
5. 平台页面表芯片来自 `NORM_LABELS`；新游戏未加中文标签时回退显示表名。

## 产物规范
- 标准表 schema `gameplug.normalized/1.0`：`table/label/game_id/code/name/source{file,symbols,read_only}/fields/items/sheets/csv{file,encoding,nested,rows,columns}/updated_at`；item 带稳定 `id`（`<code>:<namespace>:<source_id>`）、`kind`、`summary`、`source_file`。
- 校验报告 schema `gameplug.normalize_report/1.0`：`summary{source_rows,normalized_rows,errors,warnings,infos}`、`rules[]`、`issues[{item_id,field,level,message}]`。
- 标准 JSON：`游戏登记汇总/normalized/<code>/<table>.json`。
- 校验报告：`游戏登记汇总/reports/<code>_<table>_report.json`。
- CSV 数据表：`CSV数据/<游戏名>/<table>.csv`（UTF-8-SIG；数组/对象字段存 JSON 字符串；可由页面「下载当前表 CSV」或项目卡「🗂 导出 CSV」导出）。

## 接口速查
- `GET /api/normalized?code=G001`
- `POST /api/normalize/run` body `{"code":"G001"}`（重跑并写 JSON + CSV）
- `GET /api/normalized/csv?code=G001&table=weapons`（下载单表 CSV）
- `POST /api/normalized/export-csv` body `{"code":"G001"}`（把该项目全部标准 JSON 一键导成 CSV）

## 边界
- 本流程只做客户端数据标准化，不写库、不改镜像、不生成新工程；真正复制并生成新游戏项目是后续拼装阶段的事。
- 报告里的 warning/info 不是失败，但 error 必须修完。
- 所有 CSV 按项目文件夹存放于根目录 `CSV数据/`；`CSV数据/` 已加入 `.gitignore`，不随 git 存档。