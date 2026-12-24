# GM008 场景（2D 空间与场景运行时通用模板）· v2.0 标准模块包

> schema `gameplug.module/2.0` · id `generic:scene-core` · version `0.2.0` · 只读可拼装标准件

## 定位

2D 场景空间逻辑与场景运行时的通用底座：**第一版只做 2D 矩形场景 + 网格**，按「场景定义（静态数据）/ 场景运行时（逻辑 + 事件）/ 场景表现（独立渲染层）」三层拆开。

- **场景定义 `scene.catalog`**：矩形场景宽高格数 + 每格像素、障碍格 `blocked_tiles`、出生点、传送门、区域（`zone` / `trigger`，`zone` 可标 `zone_type = normal / pvp / pve / build` 与可选 `territory_id`）、交互点、巡逻路线静态数据、`meta`。
- **场景运行时 `scene.runtime`**：当前场景、实体坐标注册 / 移动 / 移除、边界 / 障碍阻挡、区域进入离开、`trigger` 与 `once`、传送门切换与实体迁移、交互点距离校验、事件总线（12 种事件）、`tick` / `reset`。
- **场景表现 `scene.view`**：渲染层只读 `get_view_state()` 与订阅事件；本模块不渲染、不持有镜头 / 光照 / 动画 / 物理。
- **不管什么**：生命 / 属性 / 技能 / 敌人 AI / 战斗结算 / 掉落 / 交互业务；这些仍走 GM003～GM007 或由接入方监听事件处理。
- **预留什么**：`find_path`（寻路）、`check_line_of_sight`（视线）只返回 `{supported: false, status: "reserved", ...}`；`third_dimension = "not_in_scope"`，3D 后置。
- **来源**：`暗潮地牢 M007 网格与碰撞底座`（reference）、`暗潮试炼 M048 网格与碰撞底座`（reference）、`Microverse M121 房间数据结构`（core）、`Microverse M122 房间管理`（core）；不改原游戏源码与原模块。

## 文件结构

```text
GM008/
├─ module.json                         ← 清单（id generic:scene-core）
├─ README.md
├─ standard/
│  ├─ python/main.py                   ← Python 标准逻辑入口（纯标准库，无界面）
│  └─ web/
│     ├─ gm008_scene_core.js           ← JS 核心（经典脚本，浏览器 file:// 与 Node 通用，暴露 GM008Core）
│     └─ index.html                    ← 独立演示界面（file:// 双击即开）
└─ tests/
   ├─ test_scene_module.py             ← 27 项 Python unittest
   └─ test_scene_core.js               ← 25 项 Node 自测
```

## 暂定规则（10 条）

1. **2D 矩形场景 + 网格**：`width / height` 是格数，`tile_size` 是像素 / 格（默认 32）；像素尺寸 `width_px = width × tile_size`、`height_px = height × tile_size`。坐标原点在左上角，x 向右、y 向下。
2. **边界与障碍**：场景外自动阻挡；`blocked_tiles` 是内部障碍格 `[[tx, ty]]`。`is_walkable(x, y)` 同时检查越界与障碍格；`get_tile_at(x, y)` 返回 `{tx, ty, blocked}`；非数字坐标按不可行走处理。
3. **定义与运行时分离**：`scene.catalog` 只保存静态定义并做归一化校验（id 唯一、出生点 / 传送门在可行走范围、区域 / 交互点 / 巡逻点不越界、传送门目标场景 / 出生点存在）；`scene.runtime` 只保存当前场景、实体坐标 / 区域缓存与已触发记录。
4. **场景只管坐标，不管战斗**：实体只存 `id / name / x / y / tags / areas`；生命 / 属性 / 技能 / AI / 战斗 / 掉落仍归 GM003～GM007。
5. **区域 zone / trigger**：区域是半开矩形 `[x, x + width) × [y, y + height)`；进入发 `area_entered`，离开发 `area_exited`；`kind` 只能是 `zone` 或 `trigger`；`zone` 的 `zone_type` 可为 `normal / pvp / pve / build`（默认 `normal`），`build` 可附 `territory_id` 作空间关联。GM008 只提供区域标签、查询与进出事件，不判定战斗规则、建造权限或领地归属。
6. **trigger once**：`trigger` 进入时发 `trigger_fired`；`once=true` 在一次系统运行周期内只触发一次，跨 `load_scene` 保持已触发；`reset` 清空全部已触发记录；只读视图每个 trigger 带 `fired` 标记。
7. **传送门**：`use_portal` 校验实体存在且在 `portal.radius` 内 → 发 `portal_used` → `load_scene(target_scene, {spawn_id: target_spawn})` → 把实体重新注册到目标出生点并保留 `name / tags`；`target_spawn` 省略时归一化阶段自动取目标场景第一个出生点。`load_scene` 本身只切场景并清空当前场景全部实体（发 `scene_loaded`），不重置 `tick` 与已触发记录。
8. **交互点只发事件**：`request_interact` 只校验实体 / 交互点存在且距离 `<= radius`，成功发 `interact_requested` 并返回 `{ok, interactable, distance}`；拾取、开门、对话、任务等业务逻辑由接入方监听处理。
9. **巡逻路线只存数据**：`patrol_routes` 只校验至少 1 个点且点在场景内，提供 `get_patrol_route / list_patrol_routes` 深拷贝查询；不驱动 AI 移动（敌人巡逻走 GM005）。
10. **只读视图与深拷贝**：`get_view_state()` 输出当前场景静态信息、障碍格、出生点、传送门、区域（含 `fired`）、交互点、巡逻路线、实体坐标 / 所属区域与 `reserved`；所有快照、配置、事件载荷均为深拷贝，订阅回调异常隔离。

## 输入 / 输出

- **SceneDef（`scene.catalog`）**：`id / name / tile_size / width / height / width_px / height_px / blocked_tiles / spawn_points / portals / areas / interactables / patrol_routes / meta`；`areas` 每项含 `id / name / kind / zone_type / territory_id / x / y / width / height / once`。
- **SceneSummary**：`id / name / tile_size / width / height / width_px / height_px / blocked_tile_count / spawn_count / portal_count / area_count / interactable_count / patrol_route_count`。
- **SceneEntityView**：`id / name / x / y / tx / ty / tags[] / areas[]`。
- **SceneViewState（`scene.view`）**：`system_id / version / scene_id / scene_name / scene_summary / tile_size / width / height / width_px / height_px / tick / blocked_tiles / spawn_points / portals / areas(含 fired) / interactables / patrol_routes / entities[] / reserved{pathfinding, line_of_sight, third_dimension}`。
- **常见失败返回**：`{ok: false, reason}`，不产生副作用；原因包括 `entity_exists / invalid_position / blocked / out_of_bounds / no_spawn_point / unknown_entity / unknown_scene / unknown_spawn / unknown_portal / unknown_target_scene / unknown_target_spawn / out_of_range / unknown_interactable`。
- **12 种事件**：`scene_created / scene_loaded / scene_reset / entity_added / entity_removed / entity_moved / movement_blocked / area_entered / area_exited / trigger_fired / portal_used / interact_requested`。

## 内置示例场景

| 场景 id | 名称 | 网格 / 像素 | 障碍格 | 出生点 | 传送门 | 区域 | 交互点 | 巡逻路线 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `dungeon_corridor` | 地牢走廊 | 16×10 / 512×320 | `[7,6]` | `start (64,160)`、`hall_spawn (352,112)` | `to_branch (472,112,r24)` → `branch_room/entry` | `corridor_zone`、`hub_zone`、`hall_zone`、`hall_trigger(trigger, once)` | `clue_1 (400,112,r24, clue)` | `skeleton_patrol`（循环，2 点） |
| `branch_room` | 分支房间 | 12×10 / 384×320 | `[5,6]`、`[6,6]` | `entry (48,48)`、`alt (48,256)` | `back_to_corridor (48,112,r24)` → `dungeon_corridor/start` | `branch_zone`、`treasure_trigger(trigger, once)` | `key (160,96)`、`treasure (208,96)`、`merchant_clue (288,96)` | `guard_loop`（循环，2 点） |

## 怎么用

### Python（无界面逻辑入口）

```powershell
python ".\游戏登记汇总\模块包\通用模块\GM008\standard\python\main.py" --demo
```

```python
from main import create_scene_system

sys = create_scene_system({"system_id": "demo"})
sys.drain_events()

# 注册实体：不传坐标取当前场景第一个出生点 start (64,160)
sys.register_entity("hero", {"name": "主角", "tags": ["player"]})

# 移动到线索旁：进入 hall_zone + hall_trigger，触发 once trigger
sys.move_entity("hero", 400, 112)
sys.request_interact("hero", "clue_1")

# 走到传送门旁并传送：场景切到 branch_room，主角落在 entry (48,48)
sys.move_entity("hero", 472, 112)
res = sys.use_portal("to_branch", "hero")
# res["ok"]=True, res["to_scene"]="branch_room", res["spawn_id"]="entry"

# 被障碍格阻挡：ok=False / reason="blocked"，发 movement_blocked
sys.move_entity("hero", 175, 210)

# 只读视图；预留接口
view = sys.get_view_state()
assert sys.find_path(0, 0, 100, 100)["status"] == "reserved"

# 重置：清实体 / 已触发记录 / tick，回到起始场景
sys.reset()
```

### JavaScript（核心 / 独立界面）

- 核心：`standard/web/gm008_scene_core.js` 以经典脚本加载，暴露 `window.GM008Core`（Node 下 `module.exports`）；提供 `SceneSystem / createSceneSystem / normalizeScene / normalizeSceneSystem / demoRun / DEFAULT_SCENES / RULES / EVENT_TYPES / RESERVED_FEATURES / DEFAULT_TILE_SIZE / DEFAULT_START_SCENE`；方法同时支持 snake_case 与 camelCase，当前场景可读 `activeSceneId` / `active_scene_id`。
- 界面：直接双击 `standard/web/index.html`（经典脚本，`file://` 可开），或在平台模块库点「打开界面」。界面含 SVG 2D 场景画布（网格 / 障碍格 / 区域 / 出生点 / 传送门 / 交互点 / 巡逻虚线 / 实体 token）、场景切换与重置、当前实体信息、快捷移动（含撞障碍格）、传送 / 交互按钮、动作结果、事件流、只读视图摘要与对象表、预留说明；通过 `window.__GM008Demo` 暴露 `system / moveSelectedTo / useNearestPortal / interactNearest / loadScene / resetSystem / getState` 供验收脚本读取。

### 常见扩展

- **新增场景**：`create_scene_system({"scenes": [sceneA, sceneB], "start_scene": "sceneA"})`；场景 id 唯一，传送门目标场景 / 出生点必须在目录中存在。
- **换网格大小 / 障碍**：场景 `tile_size / width / height / blocked_tiles`；第一版只支持整格障碍与矩形边界，不做连续碰撞。
- **加区域**：`areas` 里 `kind: "zone"` 或 `"trigger"`，`once: true/false`；`zone` 可加 `zone_type: "normal" | "pvp" | "pve" | "build"`，建造区可加 `territory_id: "territory_1"`；进入 / 离开事件与 `get_entity_zones(entity_id)` 会返回区域类型。触发器只发 `trigger_fired` 事件，触发后效果由外部订阅处理。
- **接渲染层**：只读 `get_view_state()` 与订阅事件；不要直接改返回快照或内部字段。
- **寻路 / 视线 / 3D**：当前只预留 `find_path / check_line_of_sight` 返回 `reserved` 与 `third_dimension=not_in_scope`；需要时另做导航模块或以本包复制衍生，不直接改只读标准包。

## 平台与登记

- 平台目录：`server.py` 的 `_catalog_modules()` 自动扫描 `模块包/通用模块/GM*/module.json`，本包以 `key=generic:GM008`、`source=generic`、`pluggable=true`、`readonly=true` 进入拼装目录。
- 配方：`游戏登记汇总/拼装配方/gm008-scene-core.json`（节点 `generic:GM008`，默认示例参数）。
- 接口：`interfaces.json` 新增 `IF-033 scene.catalog`、`IF-034 scene.runtime`、`IF-035 scene.view`，共 35 条。
- 来源模块回挂：`modules.json` 的 M007 / M048 / M121 / M122 增加 `generic_id: generic:scene-core`（其他字段不动）。
- 标准模块登记：`系统登记.xlsx`「标准模块登记」新增 GM008 行并同步标题 / 计数 / 筛选与 `00_口径`；`index.json` 通用模块 7→8。

## 验证

- Python unittest：`27/27` 通过（`tests/test_scene_module.py`，含契约 / 归一化 / 非法输入 / 区域 zone_type / 实体移动阻挡 / 区域与 once trigger / 传送门切换 / 交互点 / 巡逻路线 / 预留接口 / tick reset / 订阅与深拷贝隔离 / demo）。
- JS 核心自测：Node v22 `25/25` 通过（`tests/test_scene_core.js`）。
- 无头 Edge `file://` 界面验收：初始探针 `15/15`、流程探针 `33/33`，0 控制台报错；分支房间另做无头截图复核（工作区临时探针与截图，不交付）。
- `ModulePackageManager.validate_manifest(GM008)` → `errors=[]`（已复验）。
- `validate_generic_modules.py` 通过：通用模块 8 个 / 来源回挂 27 条，索引、定义、来源回挂、适配文件、接口 key 全部正常。
- `validate_modules.py` 通过：7 项目 / 303 模块，字段、编号、角色/标签、路径全部正常。
- 平台目录 `AssemblyManager._catalog_modules()`（`GET /api/assembly/catalog` 同源）：`generic:GM008` 已发现，`pluggable=true`、`readonly=true`、`package_ui_path=游戏登记汇总/模块包/通用模块/GM008/standard/web/index.html`；配方 `gm008-scene-core.json` 经 `AssemblyManager.graph_plan` 预演 `valid=true / errors=0`。

## 边界

- 不含寻路 / 视线 / 导航网格 / 光照 / 迷雾；`find_path`、`check_line_of_sight` 只预留 `reserved`。
- 不含 3D 场景 / 多楼层 / 高度地形；`third_dimension = not_in_scope`。
- 不含渲染 / 镜头 / 粒子 / 动画 / 物理；`scene.view` 只给只读快照和事件。
- 不含圆形 / 多边形连续碰撞、动态障碍、单向通行、高低差、挤压推开；只有矩形边界 + 整格 `blocked_tiles`。
- 不含圆形 / 多边形区域、条件触发（钥匙 / 计数 / 延迟）与触发效果脚本；`trigger_fired` 只发事件。
- 不含 PVP / PVE 战斗规则、掉落规则、建造权限、领地归属判定；GM008 只保存 `zone_type` / `territory_id` 标签并发出进出事件，规则由战斗 / 掉落 / 领地层等外部模块消费。
- 不含拾取 / 开门 / 对话 / 任务推进等交互业务；`interact_requested` 只发事件。
- 不含跨地图加载、条件门、过场动画；传送门只在同一场景系统内切到目标场景出生点。
- 不含敌人巡逻执行（走 GM005）；`patrol_routes` 只是静态点数据。
- 不含存档序列化（可由外部 `save.state` 消费只读快照）、不含网络同步 / 多人权威场景。

## 借鉴 / 引用记录

- 本包为自研实现，参考来源结构：暗潮地牢 `M007` / 暗潮试炼 `M048` 的网格与碰撞底座思路（`src/core/grid.js`）、Microverse `M121` `RoomData.gd`（房间数据结构：name / position / size / description / important_locations）与 `M122` `RoomManager.gd`（房间注册表、位置所在房间判断、重要位置查询）；未复制其实现代码；原游戏源码与许可证归原作者所有。
- 来源模块详见 `GM008.json` 的 `sources`。