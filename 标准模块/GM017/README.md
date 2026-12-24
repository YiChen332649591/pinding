# GM017 摄像机（2D 镜头与视口裁剪通用模板）v0.1.0

纯数据 2D 镜头内核。宿主提供视口像素尺寸与每帧 `dt`，GM017 负责相机中心、跟随 / 死区 / 瞬移、缩放、边界约束、坐标投影、只读 CameraView、事件与 AABB 视口裁剪。**不绘制、不读时钟、不轮询实体、不碰存档，也不修改 GM009。**

- 模块 ID：`generic:camera-2d` ｜ 编号：`GM017` ｜ 契约：`camera.control / camera.view / camera.cull`（IF-054～IF-056）｜ requires：无
- 文件：
  - `standard/python/main.py` — Python 3 纯标准库核心
  - `standard/web/gm017_camera_core.js` — JS UMD 核心（浏览器 / Node 同源）
  - `standard/web/index.html` — 原生 Canvas 深色演示页（`file://` 可直开，无外部依赖）
  - `tests/test_camera_core.py` / `tests/test_camera_core.js` — 各 30 项，JS 支持 `--parity` 与 Python 对拍

## 最小接入（Python / JS）

```python
from main import create_camera

cam = create_camera({
    "viewport": {"width": 960, "height": 600},
    "position": {"x": 900, "y": 560},
    "zoom": 1, "zoom_min": 0.5, "zoom_max": 3,
    "mode": "follow",
    "follow": {"smoothing": 6, "deadzone": {"width": 180, "height": 110}, "teleport_distance": 760},
    "bounds": {"x": 0, "y": 0, "width": 1920, "height": 1200},
    "cull_margin": 40,
})

cam.set_target({"target_id": "hero", "x": 1260, "y": 700})
cam.tick(1 / 60)
view = cam.get_view()
cam.cull_items([{"id": "slime1", "bounds": {"x": 1000, "y": 620, "width": 64, "height": 64}}])
events = cam.drain_events()
```

```js
const cam = GM017Core.createCamera({ /* 同上 */ });
cam.setTarget({ target_id: "hero", x: 1260, y: 700 }); // 也支持 set_target
cam.tick(1 / 60);
const view = cam.getView();
```

宿主循环建议：读输入 → `set_target` → `set_mode` / `pan_by` / `zoom_by` → `tick(dt)` → `get_view()` 渲染 → `cull_items()` → `drain_events()`。

## 配置字段

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `viewport` | `{width:1280,height:720}` | 屏幕像素，`>0` 有限数；可只传一个字段 |
| `position` | `{x:0,y:0}` | 初始相机中心（= base）；创建时不隐式夹紧，首次 `tick` / 位置类操作 / `set_bounds` 后约束 |
| `zoom` | `1` | 当前缩放，须在 `[zoom_min, zoom_max]` |
| `zoom_min` / `zoom_max` | `0.25` / `4` | 正有限数，`min <= max` |
| `zoom_smoothing` | `10` | 缩放平滑速率（1/秒），`0` 立即；`>=0` 有限数 |
| `mode` | `"fixed"` | `fixed / follow / manual / scripted` |
| `follow` | 见下 | 可部分缺省 |
| `follow.smoothing` | `8` | 跟随平滑速率 `>=0`；`0` 立即 |
| `follow.deadzone` | `{width:0,height:0,offset_x:0,offset_y:0}` | 死区宽高 `>=0`；`0×0` 等价直接跟随目标；`offset` 为死区中心相对 base 的偏移 |
| `follow.offset` | `{x:0,y:0}` | 目标构图偏移，`focus = target + offset` |
| `follow.teleport_distance` | `0` | `>=0`；`0` 关闭；`>0` 且 base 到 focus 距离 `>` 阈值时本帧瞬移到 desired 并发 `camera_snapped` |
| `bounds` | `null` | `{x,y,width,height}`，`width/height > 0`；传时必须四字段齐全 |
| `bounds_behavior` | `"clamp"` | `clamp` 夹紧；`none` 关闭边界约束 |
| `snap` | `"none"` | P0 仅 `none`；`integer` 配置返回 `invalid_config`，`set_snap` 返回 `unsupported_feature` |
| `cull_margin` | `64` | 全局裁剪外扩，世界单位 `>=0` |

未知顶层 / 子字段、非 `bounds` 字段传 `null`、非有限数、越界均构造失败抛 `CameraError(code="invalid_config")`（JS `new CameraError(...)`）。`create_camera()` 无参用默认配置；`reset()` 回到创建时归一化配置并清空事件与计数（`revision=0`，首次操作后变 `1`）。

## 核心公式

- 可见矩形：`width = viewport.width / zoom`，`height = viewport.height / zoom`，左上角 `effective - (width/2, height/2)`，其中 `effective` 为施加边界后的实际相机中心（`base` 自身始终是未夹紧逻辑位置）。
- 投影：`render = {scale: zoom, offset_x: vw/2 - effective.x*zoom, offset_y: vh/2 - effective.y*zoom, center: effective}`；`world_to_screen(p) = (p - effective) * zoom + viewport/2`；`screen_to_world(s) = s / zoom + effective - viewport/(2*zoom)`。
- 跟随（仅 `follow` 且存在 target）：`focus = target + follow.offset`；死区中心 `c = base + deadzone.offset`，允许范围 `[c.x±w/2, c.y±h/2]`。`focus` 超出时 `desired = base + (focus - 最近死区边界)`，否则 `desired = base`（因此目标在死区内不会因 offset 漂移）。`teleport` 触发则 `base = desired`；否则 `alpha = 1 - exp(-smoothing*dt)`，`base += (desired - base) * alpha`。
- 边界（`clamp` 且 `bounds != null`）：`hw = viewport.width/(2*zoom)`、`hh = viewport.height/(2*zoom)`；若 `bounds.width >= 2*hw` 则 `base.x ∈ [bounds.x+hw, bounds.x+bounds.width-hw]`，否则 `base.x = bounds.x + bounds.width/2`；y 同理。
- 缩放：`zoom_by(delta, {smooth})` 以当前值（立即）或 `target_zoom`（平滑）线性加 `delta` 后夹到 `[zoom_min, zoom_max]`；平滑到达或边界夹紧时发 `camera_zoom_changed`。

## 方法（Python 方法与 JS camelCase 别名一一对应）

| 方法 | 返回 / 说明 |
| --- | --- |
| `set_viewport(width, height)` | 校验 `>0`；变化发 `camera_viewport_changed`；立即重新约束边界 |
| `set_bounds(bounds)` | `null` 或四字段矩形；立即约束；变化发 `camera_bounds_changed` |
| `set_bounds_behavior(mode)` | `clamp / none`；变化发 `camera_bounds_changed`；切回 `clamp` 时重新约束 |
| `set_follow_config(cfg)` | 部分更新 `smoothing / deadzone / offset / teleport_distance`；不改变当前位置 |
| `set_zoom_limits(min, max)` | 校验正有限、`min<=max`、当前 `zoom` 在新范围内；只更新 `zoom_min/zoom_max`，不隐式夹紧 `zoom` / `target_zoom` |
| `set_cull_margin(margin)` | `>=0` 有限数 |
| `set_mode(mode)` | 切模式；同值无变化；变化发 `camera_mode_changed{from,to}`，保留 target |
| `set_target(target \| null)` | 对象要求 `target_id` 非空字符串与有限 `x/y`，可选 `vx/vy`，未知字段忽略；`target_id` 变化才发 `camera_target_changed{from_target_id,to_target_id}`；同 ID 坐标更新静默但下次 tick 生效 |
| `set_position(x, y)` | 手动设定 base，不改 mode；立即边界夹紧；净位置不变则 `changed:false` |
| `pan_by(dx, dy, options?)` | `space="world"`（默认）或 `"screen"`（除以 zoom）；不改 mode；立即边界夹紧 |
| `set_zoom(value, options?)` | 严格范围：越界返回 `zoom_out_of_range` 且零副作用；`smooth:false` 立即设 `zoom=target_zoom` 发 `reason:"set"`，随后按新半视口夹紧；`smooth:true` 仅设 `target_zoom` 发 `reason:"target"` |
| `zoom_by(delta, options?)` | 线性相加并夹紧；默认 `smooth:false`；当前 / 目标值未变则无事件 |
| `tick(dt)` | 校验有限且 `>=0`；成功 `tick_count+1`（`dt=0` 也计数但不改状态、不清 flags）；依次执行缩放平滑、跟随 / 瞬移、缩放感知边界夹紧；同一次 tick 多变化只 `revision+1` |
| `get_visible_rect(options?)` | 返回纯矩形；非法 `margin`（含 `null`）返回 `{ok:false,error:"invalid_margin"}` |
| `world_to_screen(x, y)` / `screen_to_world(x, y)` | 纯查询，不改状态 |
| `cull_items(items, options?)` | 见下 |
| `get_view()` | 返回 `CameraView`：`schema/module_id/version/revision/mode/base/effective/zoom/target_zoom/viewport/visible_rect/target_id/bounds/bounds_hit/snap/render/effects` |
| `drain_events()` | 返回事件数组深拷贝并清空队列 |
| `get_summary()` | `revision/mode/target_id/has_bounds/zoom/visible_rect/tick_count/cull_count/pending_event_count/effect_count` |
| `reset()` | 回默认 / 创建配置，清目标、事件、flags、`tick_count/cull_count/seq=0`、`revision=0` |

**P1 预留**（统一返回 `{ok:false,error:"unsupported_feature",feature,planned:"P1"}`）：`apply_effect / clear_effects / push_override / pop_override / list_overrides / save_view_preset / restore_view_preset` 以及 `set_snap("integer")`。

## 裁剪 `cull_items`

```json
{
  "schema": "gameplug.cull_result/1.0",
  "module_id": "generic:camera-2d",
  "version": "0.1.0",
  "ok": true,
  "revision": 3,
  "rect": {"x": 0, "y": 0, "width": 960, "height": 600},
  "margin": 40,
  "visible_ids": ["slime1", "hud_hp"],
  "visible_count": 2,
  "culled_count": 1,
  "total_count": 3
}
```

- 参数：`items: [{id, bounds:{x,y,width,height}, always_visible?, margin?}]`；`options.margin` 省略或 `null` 用配置 `cull_margin`，显式 `0` 不留边。
- 规则：`always_visible:true` 直接入选；否则 `item.bounds` 各方向扩 `item.margin ?? 0`，与 `visible_rect` 各方向扩 `effective_margin` 后的矩形做**闭区间** AABB 相交（边界相接算可见）。
- 校验顺序：`invalid_items` → `invalid_margin` → 逐项 `invalid_item(index)` → `duplicate_item_id(index)`；失败零副作用、保持输入顺序、不改输入。
- 注意：`bounds` 是目标左上角 + 宽高的世界 AABB（中心点锚点需宿主先换算）。

## 事件（信封 `{seq, type, revision, payload}`）

`seq` 从 1 单调递增；`revision` 为事件发生后的相机版本；`payload` 深拷贝；失败不产生事件；`reset` 清空队列并把 `seq` 归零。

| 事件 | 触发 | payload |
| --- | --- | --- |
| `camera_mode_changed` | 模式变化 | `{from, to}` |
| `camera_target_changed` | `target_id` 变化 / 清除 | `{from_target_id, to_target_id}` |
| `camera_viewport_changed` | viewport 变化 | `{from_width, from_height, to_width, to_height}` |
| `camera_bounds_changed` | `bounds` / `bounds_behavior` 变化 | `{bounds, bounds_behavior, previous_bounds, previous_behavior}` |
| `camera_zoom_changed` | 立即设定、平滑目标、平滑到达或夹紧 | `{from, to, target_zoom, reason: "set" \| "target" \| "smoothing" \| "clamp"}` |
| `camera_bounds_hit` | 操作 / tick 实际改变 base 且被夹紧 | `{axes: ["x" \| "y", ...], base, requested, effective, bounds}` |
| `camera_snapped` | 瞬移吸附 | `{from:{x,y}, to:{x,y}, distance}` |

## 16 个失败码

`invalid_config`（构造抛 `CameraError`，含 `field`）、`invalid_argument`、`invalid_viewport`、`invalid_bounds`、`invalid_mode`、`invalid_target`、`invalid_position`、`invalid_zoom`、`zoom_out_of_range`、`invalid_follow`、`invalid_dt`、`invalid_margin`、`invalid_items`、`invalid_item`（含 `index`）、`duplicate_item_id`（含 `index`）、`unsupported_feature`。运行期失败统一 `{ok:false,error,...}`，不改可观察状态、不发事件、不递增计数。失败码权威表见 `interfaces.json` IF-054。

## 演示页与测试

```powershell
# 演示页：双击 standard/web/index.html 即可；或静态托管
# Python 核心单测
python tests\test_camera_core.py
# JS 核心单测 + 与 Python 对拍
node tests\test_camera_core.js --parity
# Python CLI 演示摘要
python standard\python\main.py --demo
```

演示页 1460×1020 验收 36 组断言全部通过、0 控制台报错（2026-12-20 无头 Edge）；Python 30/30、JS 30/30 + parity 1/1。

## 边界与待补（P1）

- 不绘制、不管 GM009 的 8 层 / 纵深 / 插值 / cue，不碰 GM008 碰撞与实体列表，不碰存档 / 输入 / 设置 / 面板。
- P1：鼠标定点锚定缩放、`zoom_to_fit`、像素对齐 `snap=integer`、震屏 / offset / zoom pulse 效果、模式覆盖栈、多目标优先级、前瞻 lookahead、视角预设持久化、空间索引裁剪。
- 标准包落地记录见 `通用模块/GM017.json` 与 `interfaces.json` IF-054～IF-056。