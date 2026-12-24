# GM009 场景表现（2D 场景渲染通用模板）· v2.0 标准模块包

> schema `gameplug.module/2.0` · id `generic:scene-render-2d` · version `0.2.0` · 只读可拼装标准件

## 定位

2D 场景**只读表现层**通用模板：只消费 GM008 的 `scene.view` 快照与场景事件，输出纯数据 `SceneRenderState`。它不持有规则、不修改场景运行时、不调用 GM008 的任何写操作。

- **输入**：`SceneViewState`（GM008 `get_view_state()` 只读快照）+ GM008 事件（`entity_moved / movement_blocked / area_entered / trigger_fired / portal_used / interact_requested` 等）。
- **输出 `scene.render2d`**：可渲染的 `SceneRenderState`——几何 / 网格 / 障碍格 / 区域 / 巡逻路线线段 / 出生点·传送门·交互点标记 / 实体显示位置 / 事件 cue / 横版 2D 纵深 `depth` / 统计 / 预留 / 选项。
- **图层顺序固定 8 层**：`floor → grid → areas → patrol_routes → markers → obstacles → entities → cues`。
- **表现能力**：同场景实体显示坐标线性插值（默认 `0.18s`，新实体 / 场景切换立即就位）；5 类事件 feedback cue（默认 `0.6s` 衰减）：`movement_blocked` 阻挡点、zone 的 `area_entered` 区域高亮、`trigger_fired` 触发区高亮、`portal_used` 到达出生点 / 传送门高亮、`interact_requested` 交互点脉冲；`entity_moved` 只用插值表现，其余事件只记计数。
- **横版 2D 纵深（P1，默认关闭，按需 `configureDepth` 开启）**：预设 `side_scroll` 四层 `far → mid → near → foreground`（数组顺序即从远到近）：
  1. **多层视差**：每层屏幕偏移 `offset = -camera * parallax`，默认 `parallax_x = 0.25 / 0.6 / 1.0 / 1.45`（远慢近快）；
  2. **大气透视**：越远 `tint_alpha` 越高、`contrast` 越低、`opacity` 越低（默认近偏蓝 `#7fa8d9` / `#8fb3d9`）；
  3. **大小与细节**：越远 `scale` 越小、`detail_level` 越低（`detail_reduced = detail_level < 0.999`）；
  4. **前后遮挡**：`draw_z = layer.draw_z_base + y`（实体用 `display_y`，遮挡物用 `base_y`），遮挡物 `draw_z` 更高且屏幕矩形与实体包围盒（默认 24×32）重叠时写入 `entity.occluded_by` 与 `depth.occlusion.occluded_pairs`，`occludes=true` 的层列入 `foreground_layer_ids`。
- **不管什么**：不碰寻路 / 视线 / 物理 / 碰撞判定 / 伤害 / 正式摄像机（视口裁剪 / 缩放 / 跟随 / 平滑）/ 光照 / 迷雾 / 粒子 / 动画状态机 / HUD / 音效 / 资源加载 / 3D；不做游戏规则，不直接驱动 GM008，不修改场景状态。
- **依赖关系**：`requires: ["scene.view"]`；`provides: ["scene.render2d"]`（接口 `IF-036`）。演示界面由外部演示源（GM008 运行时）执行移动 / 传送 / 交互，再把最新视图和事件喂给 GM009；无同级 GM008 核心时界面用内置快照降级预览。
- **来源**：`暗潮地牢 M033 背景渲染`（reference）、`暗潮地牢 M034 Canvas 渲染器`（core）、`暗潮试炼 M074 背景渲染`（reference）、`暗潮试炼 M075 Canvas 渲染器`（core）；不改原游戏源码与原模块。

## 文件结构

```text
GM009/
├─ module.json                         ← 清单（id generic:scene-render-2d）
├─ README.md
├─ standard/
│  ├─ python/main.py                   ← Python 标准逻辑入口（纯标准库，无界面）
│  └─ web/
│     ├─ gm009_scene_render_core.js    ← JS 核心（经典脚本，浏览器 file:// 与 Node 通用，暴露 GM009Core）
│     └─ index.html                    ← 独立演示界面（file:// 双击即开，可读 GM008 运行时）
└─ tests/
   ├─ test_scene_render.py             ← 37 项 Python unittest
   └─ test_scene_render_core.js        ← 37 项 Node 自测
```

## 暂定规则（14 条）

1. **只读表现层**：GM009 只读消费 `scene.view`（GM008 `get_view_state()` 快照）与 GM008 事件，不保存规则、不回写运行时。
2. **坐标口径继承**：`tile_size / width / height / width_px / height_px` 完全继承 `scene.view`；表现层不重新解释碰撞、区域、传送门或交互。
3. **固定 8 层顺序**：`floor → grid → areas → patrol_routes → markers（出生点 / 传送门 / 交互点）→ obstacles → entities → cues`；渲染层按此顺序绘制。
4. **归一化不改入参**：`normalize_view_state` 深拷贝入参并补齐缺省数组 / 字段，非对象视图报错；不修改调用方传入的 `SceneViewState`。
5. **实体 token 插值**：同场景视图更新时，已存在实体从当前显示坐标向新目标坐标线性插值（默认 `0.18s`）；场景切换 / 新实体立即就位；`interpolation_seconds=0` 也立即就位。
6. **事件反馈 cue**：`movement_blocked`（阻挡点）、zone 的 `area_entered`（区域高亮）、`trigger_fired`（触发区高亮）、`portal_used`（优先标在新场景目标出生点，否则旧传送门）、`interact_requested`（交互点脉冲）；`entity_moved` 不再额外造 cue。
7. **tick 推进**：`tick(delta)` 推进插值与 cue 衰减，`delta` 必须为非负有限数字，否则报错；`cue.progress = 1 - remaining / duration`。
8. **纯数据快照**：`get_render_state()` 输出 `SceneRenderState`，所有返回快照相互独立（深拷贝），外部拿到的数据改了不会污染内部状态。
9. **不做游戏逻辑**：表现层不调用 move / use_portal / request_interact，不改变 GM008 状态；演示界面里的操作由外部演示源（GM008 运行时）执行。
10. **后置预留**：正式摄像机（视口裁剪 / 缩放 / 跟随 / 平滑）/ 光照 / 迷雾 / 粒子系统 / 动画状态机 / HUD / 资源加载 / 音效 / 伤害飘字 / 寻路 / 视线 / 3D 都后置；`reserved` 字段保留这些标记。
11. **纵深默认兼容**：默认 `depth.enabled=false`，旧字段与旧行为不变；`configure_depth(config)` / `configureDepth(config)` 启用，`enabled` 缺省 true，`layers` 省略时使用四层预设；非对象 / 空 layers / 重复 id / role 非法 / 数值越界 / 颜色非 `#rrggbb` 报错；`enabled=false` 忽略 layers / occluders 返回关闭态。
12. **视差规则**：层数组顺序即从远到近，`draw_z_base = order * 1000`；`offset_x = -camera.x * parallax_x`、`offset_y = -camera.y * parallax_y`；相机通过 `set_camera({x,y})` / `setCamera` 输入，可只改 x 或 y（null/undefined 保持原值）；不是正式摄像机模块。
13. **大气与细节推导**：层参数省略时按 `depth` 自动推导——`parallax_x=0.25+1.2*depth`、`parallax_y=0.15+0.95*depth`、`scale=0.7+0.3*depth`、`tint_alpha=0.4*(1-depth)`、`contrast=0.55+0.45*depth`、`detail_level=0.35+0.65*depth`、`opacity=0.8+0.2*depth`；`role` 省略时按 depth 分档（≤0.25 far / ≤0.55 mid / ≤0.85 near / 其余 foreground）。
14. **遮挡判定**：遮挡物字段 `id / name / layer_id / x / y / width / height / base_y`（`layer_id` 缺省取首个 `occludes=true` 层或最后一层；`base_y` 缺省 `y+height`）；按 `draw_z` 升序（同值按 kind、id）输出 `depth.occlusion.draw_order`；仅当 `occluder.draw_z > entity.draw_z` 且屏幕矩形相交（实体以 `screen_x/screen_y` 为中心、24×32 包围盒）才记遮挡；实体层 `entity_layer_id` 缺省取 `role=near` 的层，无则最后一层。

## 输入 / 输出

- **SceneRenderState（`scene.render2d`）**：`schema(gameplug.scene_render2d/1.0) / module_id / version / ready / source{provider,system_id,view_version,scene_id,tick} / scene{id,name,width,height,tile_size,width_px,height_px,tick} / grid{width,height,tile_size,width_px,height_px,vertical_lines[],horizontal_lines[]} / layers[]（8 层固定顺序） / blocked_tiles[{tx,ty,x,y,width,height}] / areas[{id,name,kind,x,y,width,height,once,fired,style_key,center_x,center_y}] / spawn_points[] / portals[] / interactables[] / patrol_routes[{id,name,loop,points,segments[{x1,y1,x2,y2}]}] / entities[{id,name,x,y,tx,ty,tags,areas,from_x,from_y,target_x,target_y,display_x,display_y,progress,interpolating,color_key,（纵深开启时追加）layer_id,depth,draw_z,screen_x,screen_y,occluded_by[]}] / cues[...] / depth{...} / stats{...,depth_layer_count,depth_occluder_count,depth_occluded_entity_count} / reserved{pathfinding,line_of_sight,third_dimension} / options{...}`。
- **depth 块**：`{enabled,preset,camera:{x,y},entity_layer_id,entity_width,entity_height,layers[],occluders[],occlusion:{enabled,foreground_layer_ids,draw_order,occluded_pairs,occluded_entity_ids},stats:{layer_count,foreground_layer_count,occluder_count,occluded_entity_count}}`；关闭态 `enabled=false` 其余为空数组/零值，`layers` 每项追加 `order,draw_z_base,offset_x,offset_y,screen_width_px,screen_height_px,detail_reduced`；`occluders` 每项追加 `layer_order,draw_z,screen_x,screen_y,screen_width,screen_height`；`occlusion.enabled` 等于 `depth.enabled`。
- **options 默认值**：`interpolation_seconds: 0.18`、`cue_ttl_seconds: 0.6`、`show_grid: true`、`show_routes: true`、`show_labels: true`。
- **纵深默认值**：`configureDepth()` 无参或 `null` 等价 `{enabled:true}`；预设 `side_scroll` 四层（far depth 0.1 / mid 0.4 / near 0.75 / foreground 1.0，仅 foreground `occludes:true`），`entity_layer_id` 缺省 `near`；`reset()` 保留 options 与 depth 配置；`demoRun()` 开启默认纵深并返回 `depth_enabled:true / depth_layer_count:4 / depth_occluded_entity_count:0`。
- **handle_event 返回**：`{ok, type, cue}`；未知 / 空事件返回 `{ok: false, reason}` 且不改变状态；无表现 cue 的事件 `cue: null`。
- **5 类 cue**：`movement_blocked`（shape `ring`，红色系）、zone `area_entered`（shape `rect`，蓝色系）、`trigger_fired`（shape `rect`，金色）、`portal_used`（shape `ring`，紫色）、`interact_requested`（shape `ring`，绿色）。
- **12 种可统计事件**：`scene_created / scene_loaded / scene_reset / entity_added / entity_removed / entity_moved / movement_blocked / area_entered / area_exited / trigger_fired / portal_used / interact_requested`。

## 怎么用

### Python（无界面逻辑入口）

```powershell
python ".\游戏登记汇总\模块包\通用模块\GM009\standard\python\main.py" --demo
```

```python
from main import create_scene_renderer, DEFAULT_DEMO_VIEW

# 传入 GM008 get_view_state() 的只读快照
renderer = create_scene_renderer(view_state, {"interpolation_seconds": 0.18, "cue_ttl_seconds": 0.6})

# 把 GM008 事件喂给表现层（不调用、也不修改 GM008）
renderer.handle_event({"type": "trigger_fired", "payload": {"area_id": "hall_trigger", "once": True}})

# 视图更新：同场景实体开始向新目标插值；场景切换立即就位并清 cues
renderer.set_view_state(next_view_state)
state = renderer.tick(0.25)          # 推进插值与 cue 衰减
data = renderer.get_render_state()   # → SceneRenderState（纯数据快照）

# 横版 2D 纵深（P1，默认关闭）：开启默认四层并改相机偏移
renderer.configure_depth({})                       # 等价 configure_depth({"enabled": True})
renderer.configure_depth({"enabled": True, "occluders": [
    {"id": "tree_fg", "name": "前景大树", "x": 66, "y": 120, "width": 58, "height": 150}
]})
renderer.set_camera({"x": 48, "y": 0})             # 只传 x 或 y 也可，null 保持原值
depth_view = renderer.get_render_state()["depth"]  # 层 offset / draw_z / occluders / occlusion
```

### JavaScript（核心 / 独立界面）

- 核心：`standard/web/gm009_scene_render_core.js` 以经典脚本加载，暴露 `window.GM009Core`（Node 下 `module.exports`）；导出 `SceneRenderer2D / createSceneRenderer / normalizeViewState / normalizeDepthConfig / normalize_depth_config / normalizeOptions / demoRun / DEFAULT_DEMO_VIEW / DEFAULT_INTERPOLATION_SECONDS / DEFAULT_CUE_TTL_SECONDS / DEFAULT_ENTITY_WIDTH / DEFAULT_ENTITY_HEIGHT / DEFAULT_DEPTH_LAYERS / DEPTH_PRESET / DEPTH_ROLES / DEPTH_LAYER_SPAN / LAYER_ORDER / EVENT_TYPES / OPTION_KEYS / RULES / SCHEMA / MODULE_ID / VERSION / PROVIDES / REQUIRES / RENDER_SCHEMA`；实例方法同时支持 snake_case 与 camelCase（`setViewState / configureDepth / setDepthConfig / depthConfig / setCamera / setOptions / handleEvent / tick / getRenderState / getEventCounts / getSummary / reset`）。
- 界面：直接双击 `standard/web/index.html`（经典脚本，`file://` 可开），或在平台模块库点「打开界面」。界面暗色主题：左侧 SVG 画布按 8 层固定顺序绘制；右侧场景下拉 / 载入 / 重置、按场景变化的 4 个快捷移动按钮、使用最近传送门、请求最近交互、手动 `tick +0.25s`、网格 / 路线 / 标签开关、最近结果、渲染统计、图层栈、**横版 2D 纵深区**（默认勾选的「启用纵深预设（4 层）」开关、镜头左移 / 右移按钮与相机读数，以及 4 格纵深摘要：预设 / 相机 / 遮挡物·实体层 / 被遮挡实体）；底部事件流与 `SceneRenderState` 统计 / 活动 cue 表。开启纵深时 SVG 追加 `depthSky` 大气渐变 + far / mid / near 三条视差背景带（`[data-depth-layer]`）与前景遮挡物（`[data-depth-occluder]`），游戏世界包在 `[data-depth-world="gameplay"]` 中随相机平移，关闭时走原 8 层平面路径。脚本会尝试加载同级兄弟 `../../../GM008/standard/web/gm008_scene_core.js` 作为演示源（只读消费其快照与事件），找不到时用内置快照降级预览；`window.__GM009Demo` 暴露 `mode / source / renderer / loadScene / resetSystem / moveHeroTo / useNearestPortal / requestNearestInteract / tick / getState / render / configureDepth / setCamera / demoDepth / depthState` 供验收脚本读取。

### 常见扩展

- **改插值 / cue 时长**：`create_scene_renderer(view, {"interpolation_seconds": 0.25, "cue_ttl_seconds": 0.8})`，或 `set_options(...)`。
- **接自己的渲染器**：只读 `get_render_state()`，按 `layers` 顺序遍历对应字段绘制；把 `set_view_state` 接到 `scene.view` 的刷新时机，把 `handle_event` 接到 GM008 事件回调；纵深开启时按 `depth.layers` 的 `offset_x/offset_y/scale/tint/tint_alpha/contrast/opacity/detail_level` 画背景层，按 `depth.occlusion.draw_order` 与 `entity.occluded_by` 处理前后遮挡。
- **自定义纵深层 / 遮挡物**：`configureDepth({enabled:true, layers:[{id:"bg", role:"far", depth:0.1}, {id:"fg", depth:1, occludes:true}], entity_layer_id:"fg", occluders:[{id:"rock_fg", x:40, y:100, width:30, height:50}]})`；层只写 `depth/role` 时其余参数按第 13 条自动推导；`setCamera({x})` / `setCamera({y})` 支持部分更新。
- **新场景**：GM009 不定义场景，直接把 GM008 的 `get_view_state()` 传进来即可；圆角房间 / 非网格地形等变化属于未来表现层扩展，第一版按矩形网格 + 8 层最小渲染。
- **添加表现细节**：可在表现层新增 cue 样式或动画（不改核心契约），但不要在此模块内改规则 / 改坐标 / 回写 GM008；需要新逻辑请另做模块。

## 平台与登记

- 平台目录：`server.py` 的 `_catalog_modules()` 自动扫描 `模块包/通用模块/GM*/module.json`，本包以 `key=generic:GM009`、`source=generic`、`pluggable=true`、`readonly=true` 进入拼装目录。
- 配方：`游戏登记汇总/拼装配方/gm009-scene-render-2d.json`（节点 `generic:GM009`，标量参数含 `depth_enabled_default:false / depth_preset:"side_scroll" / depth_entity_layer_default:"near" / depth_entity_width:24 / depth_entity_height:32`；四层默认详情保留在 `module.json`，version `0.2.0`）。
- 接口：`interfaces.json` `IF-036 scene.render2d` 字段说明补充 `depth` 块与实体纵深字段，仍为 36 条接口（未新增 key）。
- 来源模块回挂：`modules.json` 的 M033 / M034 / M074 / M075 保持 `generic_id: generic:scene-render-2d`。
- 标准模块登记：`系统登记.xlsx`「标准模块登记」GM009 行同步 v0.2.0 / 37 测试 / 验证结果；`GM009.json`、`index.json` 同步 0.2.0。

## 验证

- Python unittest：`37/37` 通过（`tests/test_scene_render.py`，含契约 / 归一化 / 非法输入 / 固定 8 层 / 插值 / 5 类 cue / tick / 深拷贝隔离 / 与 GM008 真实 Python 运行时联调 2 项 / demo / 纵深 P1 8 项）。
- JS 核心自测：Node v22 `37/37` 通过（`tests/test_scene_render_core.js`，同口径含纵深 P1 8 项与 GM008 JS 联调）。
- 无头 Edge `file://` 界面验收（2026-12-20）：真实 GM008 演示源主流程探针 `48/48`（纵深默认开启 4 层 / 3 条背景带 / 前景树遮挡 / 相机右移视差 -12·-28.8·-48·-69.6 / 世界层同步平移 / 关闭恢复平面 / 关闭重开 / 移动去遮挡 / 切场景灌木遮挡 / 重置恢复 / 0 控制台报错）；无同级 GM008 降级快照探针 `11/11`（降级模式纵深、移动、镜头、切场景、重置、关闭、0 报错）；截图目检布局正常（工作区临时探针与截图，不交付）。
- `ModulePackageManager.validate_manifest(GM009)` → `errors=[]`（2026-12-20 已复验，manifest version 0.2.0）。
- `validate_generic_modules.py` 通过：通用模块 13 个 / 来源回挂 41 条；索引、定义、来源回挂、适配文件、接口 key 全部正常（2026-12-20）。
- `validate_modules.py` 通过：7 项目 / 303 模块，字段、编号、角色 / 标签、路径全部正常（2026-12-20）。
- 平台目录 `AssemblyManager._catalog_modules()`：`generic:GM009` 自动发现（version 0.2.0），`pluggable=true`、`readonly=true`、`package_ui_path=游戏登记汇总/模块包/通用模块/GM009/standard/web/index.html`；配方 `gm009-scene-render-2d.json` 经 `AssemblyManager.graph_plan` 预演 `valid=true / errors=0 / warnings=0 / params=10`（2026-12-20）。

## 边界

- 不含寻路 / 视线 / 导航网格 / 物理 / 碰撞判定 / 伤害计算；这些留在 GM008 或未来专用模块。
- 不含正式摄像机（视口裁剪 / 缩放 / 跟随 / 平滑）；纵深层只接收 `camera{x,y}` 做视差偏移与遮挡排序，不做视口裁切。
- 不含光照 / 迷雾 / 粒子 / 动画状态机 / HUD / 音效 / 资源加载 / 3D；`reserved` 只保留标记。
- 不含任何写操作：不改 GM008 场景状态、不调用 move / use_portal / request_interact。
- 不含圆形 / 多边形房间，不含非网格地形；第一版按 `scene.view` 的矩形网格 + 固定 8 层做最小 2D 渲染。
- 不含游戏规则：传送、交互、触发、区域进入的判定都在 GM008；GM009 只根据事件加 cue、根据新快照做插值。
- 演示页的快捷操作与场景切换是演示壳的外部演示源行为，不属于 GM009 逻辑入口能力；演示页的纵深背景带与前景树 / 灌木是 SVG 最小示例绘制，不是资产加载能力。

## 借鉴 / 引用记录

- 本包为自研实现，参考来源结构：暗潮地牢 `M033` 背景渲染 / `M034` Canvas 渲染器、暗潮试炼 `M074` 背景渲染 / `M075` Canvas 渲染器（`src/render/background.js`、`src/render/renderer.js` 的场景背景层与统一绘制职责划分）；未复制其实现代码；原游戏源码与许可证归原作者所有。
- 来源模块详见 `GM009.json` 的 `sources`。