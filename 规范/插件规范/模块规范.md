# 游戏插拔平台 · 模块清单规范（module.json）

- 规范版本：`gameplug.module/1.0`
- 适用：可导入平台的本地模块包（文件夹或 `.zip`）
- 机器可读校验：`规范/插件规范/module.schema.json`（JSON Schema draft-07），平台服务端 `server.py` 的 `PluginManager.validate_manifest()` 按同一套规则做严格校验
- 平台内位置：模块包导入后存放在 `游戏登记汇总/插件库/<id>/`，启停状态存 `游戏登记汇总/plugin_state.json`
- 边界：导入、启用、停用、删除都只操作平台自己的插件库，**不修改 `游戏库/` 下任何原游戏目录**
- 入口语言：`entry` 只做包内相对路径与存在性校验，不限制扩展名；示例包用 `index.js`，Python 插件可用 `main.py`。平台当前**只管理插件包，不执行插件代码**，Python 插件清单与入口模板可在「拼装画布 → 配方 JSON（代码）」右侧复制。

## 1. 模块包目录长什么样

一个模块包 = 一个文件夹，根目录必须有 `module.json`：

```
gameplug.example.spawn-director/
├─ module.json          ← 必需：模块清单
├─ index.js             ← entry 指向的入口文件（示例；实际内容由模块自行决定）
└─ assets/              ← resources 里声明的资源（可选）
   └─ icon.svg
```

打包成 `.zip` 时，`module.json` 可以在压缩包根目录，也可以整体套一层文件夹（平台会自动识别唯一的顶层目录）。

## 2. module.json 字段

| 字段 | 必需 | 类型 | 说明 |
|---|---|---|---|
| `schema` | 是 | string | 固定为 `gameplug.module/1.0` |
| `id` | 是 | string | 全局唯一模块 ID：小写字母开头，只含小写字母/数字/`.`/`_`/`-`，长度 3–64 |
| `name` | 是 | string | 显示名称，1–80 字符 |
| `version` | 是 | string | 语义化版本 `主.次.修订`，如 `1.0.0`；可带 `-预发布` / `+构建号` |
| `entry` | 是 | string | 入口文件相对路径，必须在模块包内真实存在；禁止绝对路径和 `..` |
| `type` | 是 | string | 模块类型：`data`（数据）、`logic`（逻辑）、`ui`（界面）、`adapter`（适配器）、`asset`（素材）、`tool`（工具）、`bundle`（组合包） |
| `description` | 否 | string | 一句话说明 |
| `author` | 否 | string | 作者 / 维护者 |
| `license` | 否 | string | 许可证标识，如 `MIT`、`CC-BY-4.0` |
| `tags` | 否 | string[] | 标签，如 `["怪物","数据表"]` |
| `provides` | 否 | string[] | 对外提供的标准接口 key（引用 `游戏登记汇总/interfaces.json`，如 `monster.catalog`）；接口字典里没有的 key 会给出提示但不阻止安装 |
| `requires` | 否 | Dep[] | 依赖的其他模块；见下 |
| `conflicts` | 否 | Conflict[] | 与哪些模块不能同时启用；见下 |
| `permissions` | 否 | string[] | 声明权限，只能从白名单选：`game:read`、`game:write`、`data:read`、`data:write`、`network`、`ui`、`ai` |
| `resources` | 否 | string[] | 随包资源相对路径（文件或目录），必须在包内真实存在；禁止绝对路径和 `..` |

### Dep（requires 的一项）

```json
{ "id": "gameplug.example.monster-catalog", "version": "^1.0.0", "optional": false }
```

- `id`：依赖模块 ID（必需）
- `version`：版本范围，缺省 `*`（任意版本）。支持：`*`、精确版本 `1.2.3`、比较 `>=1.0.0` `<=2.0.0` `>1.0.0` `<2.0.0` `=1.2.3`、脱字符 `^1.2.0`、波浪号 `~1.2.0`，多个条件用英文逗号分隔，如 `>=1.0.0, <2.0.0`
- `optional`：是否可选，缺省 `false`。可选依赖缺失只提示、不阻止启用
- 允许直接写字符串 `"gameplug.example.monster-catalog"` 作为简写，等价于 `{ "id": "...", "version": "*" }`

### Conflict（conflicts 的一项）

```json
{ "id": "gameplug.example.legacy-director", "version": "*" }
```

- 表示 `id` 在该版本范围内时不能与本模块同时启用；`version` 缺省 `*`
- 同样允许直接写模块 ID 字符串简写

## 3. 平台校验规则

### 安装（导入）时
- JSON 解析失败、`schema` 不符、缺必需字段、字段类型不对、`id` 或 `version` 格式不合法、`entry` 或 `resources` 指向包外/不存在、权限不在白名单、依赖或冲突声明不合法 → **清单错误，拒绝安装**
- 同一 `id` 已安装且处于启用状态 → 拒绝覆盖导入，需先停用
- 同一 `id` 已安装且未启用 → 允许用新包覆盖
- 仅产生提示（不影响安装）的情况：在 `interfaces.json` 里找不到 `provides` / `requires` 的接口 key；清单里有未识别字段

### 启用时
- 必需依赖未安装 → 阻止，提示“缺少依赖 X”
- 必需依赖已安装但版本不满足范围 → 阻止，提示“依赖 X 版本不满足：需要 …，已安装 …”
- 必需依赖已安装但未启用 → 阻止，提示“依赖 X 尚未启用”
- 与已启用的模块互相声明冲突（任一方向声明即算），且版本在冲突范围内 → 阻止，提示与谁冲突
- 本模块清单不合法 → 阻止

### 停用时
- 如果有已启用模块把它当作必需依赖 → 阻止停用，提示先停用依赖方
- 否则从 `plugin_state.json` 移除；不改模块包文件本身

### 删除时
- 只有未启用的模块可以删除，删除的是 `游戏登记汇总/插件库/<id>/`

## 4. 启停状态存储

`游戏登记汇总/plugin_state.json`：

```json
{
  "schema": "gameplug.plugin_state/1.0",
  "enabled": ["gameplug.example.monster-catalog", "gameplug.example.spawn-director"],
  "updated_at": 1797480000000
}
```

## 5. 最小合法示例

```json
{
  "schema": "gameplug.module/1.0",
  "id": "gameplug.example.monster-catalog",
  "name": "示例：怪物清单提供模块",
  "version": "1.0.0",
  "entry": "index.js",
  "type": "data",
  "description": "提供一个最小怪物清单，演示 module.json 与接口声明。",
  "tags": ["怪物", "数据表", "示例"],
  "provides": ["monster.catalog"],
  "requires": [],
  "conflicts": [],
  "permissions": ["data:read"],
  "resources": ["assets/icon.svg"]
}
```

可直接导入的示例包放在 `规范/插件规范/示例模块/` 下。

## 6. 平台接口

- `GET /api/plugins`：已安装模块列表 + 校验结果 + 启停状态 + 阻塞原因
- `POST /api/plugins/import` `{ "path": "相对项目根或绝对路径（文件夹或 .zip）" }`
- `POST /api/plugins/toggle` `{ "id": "模块 ID", "enabled": true | false }`
- `POST /api/plugins/remove` `{ "id": "模块 ID" }`（仅未启用模块可删除）

---

## 8. v2.0 标准模块包（v0.43）

v0.43 起，游戏模块与插件统一升级为 `gameplug.module/2.0` 标准模块包；旧版 `gameplug.module/1.0` 插件仍可导入/启停/查看，但拼装门禁默认拦截，需升级后才可参与生成新项目。

### 8.1 目录

游戏模块包放在 `游戏登记汇总/模块包/<游戏码>/<模块码>/`：

```
module.json
standard/python/main.py     # 标准逻辑入口（Python，可定义 register(context)）
standard/web/index.html     # 标准界面入口（HTML/JS）
```

插件包仍放在 `游戏登记汇总/插件库/<id>/`，同样使用 `module.json` v2 清单与 `standard/` 目录。

### 8.2 module.json v2 字段

| 字段 | 必需 | 说明 |
|---|---|---|
| `schema` | 是 | 固定 `gameplug.module/2.0` |
| `id` | 是 | 全局唯一模块 ID，如 `game:G001/M007` 或插件 ID |
| `name` / `version` | 是 | 显示名与语义化版本 |
| `origin` | 否 | `game` / `plugin` |
| `source` | 否 | 来源信息：游戏模块记录 `game_id / game_code / module_code / rel / sha256`；插件可记录来源与入口 |
| `language` | 是 | `{source, standard, status}`；`standard` 必须为 `python+html`，`status` 取 `raw` / `converted` / `verified` |
| `contract` | 是 | `{status, entry:{logic,ui}, provides, requires}`；`status` 取 `complete` / `partial` / `missing` |
| `params` | 否 | 默认参数对象 |
| `files` | 否 | 随包文件清单（相对路径，必须存在且不得越界） |

### 8.3 插拔门禁规则

平台 `ModulePackageManager` 与 `AssemblyManager` 在目录、规划、保存配方和生成项目四处统一校验：

1. 模块包存在 `module.json` 且 `validate_manifest()` 无错误；
2. `language.status == "verified"`（`raw` 原始语言、`converted` 已初转未验证均拦截）；
3. `contract.status == "complete"`，且 `entry.logic`（Python）与 `entry.ui`（HTML）在包内真实存在；
4. Python 逻辑入口通过 `compile()` 语法检查（静态检查，不执行模块代码）；
5. 有 `requires` 的节点在规划/专业连线中必须有对应接口或依赖连线。

生成新项目时不再复制原游戏镜像，而是复制 `游戏登记汇总/模块包/标准壳/` 并按拓扑序装配每个已验证模块包的 `standard/`；生成阶段仍不执行模块或插件代码，运行 `python app.py` 时才加载模块。
