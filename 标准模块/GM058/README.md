# GM058 数据表装载与索引（data.table）

## 1. 解决什么问题

游戏里的 CSV 数据表原先每个游戏各写一套：`parseCsv`、`cell`、`shortId`、`buildIndex`、`tables.js` 打包脚本，以及运行时按表/字段取值。GM058 把这些「读表」能力收成一个可复用标准模块，供所有基于 CSV 配置的游戏直接接入。

**边界**：GM058 只管数据表的装载、解析、索引、查询、校验与打包；不包含具体游戏业务表结构、不决定数值平衡、不负责渲染。

## 2. 标准入口

- JS 核心：`standard/web/gm058_data_table_core.js`（浏览器 `window.GM058` / Node `require`）
- Python 核心：`standard/python/main.py`
- 演示页：`standard/web/index.html`
- 测试：`tests/test_data_table_core.js`、`tests/test_data_table.py`

## 3. JS API

- `GM058.VERSION`
- `GM058.cell(v)`：单元格归一化：去空白、数字转 number、`true/false` 转 bool、JSON 文本转对象/数组、空值返回 `""`。
- `GM058.shortId(id)`：把 `G001:config:run.seconds` 这类长 ID 截成短 ID `run.seconds`。
- `GM058.parseCsv(text)`：RFC4180 风格 CSV 解析，支持 BOM、引号、转义双引号、字段内换行；返回 `{ok, columns, rows}`，失败时带 `reason`。
- `GM058.normalizeRow(row, columns)` / `GM058.normalizeSource(row, opts)`：按表头归一化一行。
- `GM058.createDataTables(options)`：建表器。`options.tables` 可直接传 `{表名: CSV文本 | 二维数组 | 对象数组 | JSON 文本 | {columns, rows} | 已归一化行数组}`；`options.config` 覆盖默认限制（`max_tables`、`max_rows_per_table`、`id_field`、`alias_fields` 等）；`options.idField` / `options.aliasFields` 可单独覆盖。
- 表对象方法：
  - `registerTable(name, source, opts)` / `loadAll(tables)`：`loadAll` 逐表 `replace: true` 重载；`registerTable` 可用 `opts.replace` 显式覆盖，或 `config.allow_duplicate_register` 放开默认不重复登记限制。
  - `hasTable(name)` / `names()` / `count(name)` / `row(name, id)` / `get(name, id)`：`row` 返回原行引用，`get` 返回拷贝；`id` 自动支持短 ID 与 `source_id` 别名。
  - `list(name)` / `filter(name, predicate)` / `byField(name, field, value)` / `buildSecondaryIndex(name, field, opts)`：`filter` 的第二个参数是函数；二级索引默认同一值可挂多行（`opts.multi: false` 时只留首行）。
  - `validate(rules)`：检查必填表（`requiredTables`）与必填字段（`requiredFields`）、空 ID、重复 ID 等（空 ID/重复 ID 在登记阶段直接拒绝并返回错误列表）。
  - `compatIndex()`：输出与旧版 `buildIndex(tables)` 兼容的 `{表名: {短ID: 行对象, source_id: 行对象}, _表名_list: [行对象]}` 结构，并保留空 `weapons` / `affixes` 占位。
  - `toObject()`：输出 `{表名: 归一化行数组}`，可直接喂给旧逻辑
  - `packJs(globalName, header)`：返回打包好的 `window.<globalName> = {...};` 脚本文本（字符串，调用方自行写文件）；`GM058.packTablesJs(tables, globalName, header)` 返回 `{ok, text, tables}` 并做整包校验
  - `snapshot()` / `restore(snap)`：状态快照与恢复
  - `drainEvents()`：取走注册/覆盖事件
- `GM058.buildIndex(tables)`：一次性把 `{表名: 原始行数组}` 转成旧版兼容索引，方便旧代码原地替换。

## 4. Python API

Python 版与 JS 版同口径，方法名为 snake_case：`cell`、`short_id`、`parse_csv`、`normalize_row`、`normalize_source`、`DataTableRegistry`（别名 `create_data_tables`）、`register_table`、`load_all`、`has_table`、`names`、`count`、`row`、`get`、`list`、`filter`、`build_secondary_index`、`by_field`、`validate`、`compat_index`、`to_object`、`snapshot`、`restore`、`pack_js`、`drain_events`。

## 5. 接入方式（《萌怪围城》）

`core.js` 启动时用 `GM058.createDataTables({sources: rawTables}).loadAll()` 建表器，再把 `idx` 设为 `tables.compatIndex()`：

- `buildIndex`、`cell`、`shortId`、`_list` 的手写实现删除，改为 `GM058` 调用或薄包装。
- `Game.prototype._cfg` / `_row` 继续可用；底层统一走 GM058 索引。
- 维护页「保存 CSV → 重建 tables.js」可直接调用 GM058 的解析与 `packJs` 能力，保证「维护改表→保存→运行游戏」同一套归一化规则。

## 6. 验证记录

- `node tests/test_data_table_core.js`：13/13 通过
- `python -m unittest discover -s tests -p "test_*.py"`：12/12 通过
- 与《萌怪围城》`test_core.js` 基线回归：139 项断言全过，12 分钟自动通关 `win t=773.817s kills=9060 lv=43 gold=3764`。