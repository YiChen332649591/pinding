# GM018 角色美术表现（角色与怪物素材绑定及帧动画通用模板）v0.1.0

纯数据 2D 角色 / 怪物美术表现内核。宿主登记素材元数据（`src` 字符串，不加载图片）、外观（片段 + 状态映射）、绑定角色，每帧传入 `dt`；GM018 负责帧动画状态机、事件帧、受击闪白 / 翻转 / 缩放 / 染色 / 透明度修饰、兜底占位，并输出只读 `DrawItem` 绘制描述给 Canvas / 引擎 / GM009 实体层绘制。

- 模块 ID：`generic:actor-art` ｜ 编号：`GM018` ｜ 契约：`actor.art / actor.art.view`（IF-057 / IF-058）｜ requires：无
- 文件：
  - `standard/python/main.py` — Python 3 纯标准库核心（`--demo` 可运行）
  - `standard/web/gm018_actor_art_core.js` — JS UMD 核心（浏览器 `window.GM018Core` / Node 同源，snake_case 与 camelCase 双入口）
  - `standard/web/index.html` — 原生 Canvas 深色演示页（`file://` 可直开，无外部 CDN，本地 CC0 素材）
  - `tests/test_actor_art_core.py` — 38 项 unittest
  - `tests/test_actor_art_core.js` — 33 项 Node assert，支持 `--parity` 与 Python `demo_run` 对拍

## 最小接入（Python / JS）

```python
from main import create_actor_art

art = create_actor_art({"max_events": 256})
art.register_asset({"id": "hero_sheet", "src": "assets/hero.png", "width": 1092, "height": 615})
art.register_appearance({
    "id": "hero_swordsman", "kind": "player",
    "draw_size": {"width": 146, "height": 98}, "anchor": {"x": 0.5, "y": 0.95},
    "clips": {
        "idle": {"asset_id": "hero_sheet", "grid": {"frame_width": 182, "frame_height": 123, "count": 6},
                 "fps": 8, "loop_mode": "loop", "priority": 0, "interruptible": True},
        "attack": {"asset_id": "hero_sheet", "grid": {"frame_width": 182, "frame_height": 123, "start": 6, "count": 6},
                   "fps": 12, "loop_mode": "once_return", "next_state": "idle",
                   "priority": 20, "interruptible": False,
                   "events": [{"frame": 3, "name": "attack_hit_frame", "payload": {"power": 1}}]},
        "dead": {"asset_id": "hero_sheet", "single": True, "fps": 2,
                 "loop_mode": "once_hold", "priority": 100, "interruptible": False},
    },
    "states": {
        "idle": {"clip_id": "idle"}, "attack": {"clip_id": "attack"}, "dead": {"clip_id": "dead"},
    },
    "fallback": {"shape": "circle", "radius": 18, "fill": "#2b7de9", "label": "P"},
})
art.bind_actor({"actor_id": "hero", "appearance_id": "hero_swordsman"})
art.set_state("hero", "attack")
art.tick(1 / 60)
items = art.get_draw_list()        # 宿主按 DrawItem 绘制
events = art.drain_events()        # frame_event / state_changed / clip_finished ...
```

```js
const art = GM018Core.createActorArt({ /* 同上 */ });
art.registerAsset({ id: "skeleton_png", src: "assets/skeleton.png", width: 13, height: 11 });
art.registerAppearance({ /* 同上 */ });
art.bindActor({ actor_id: "hero", appearance_id: "hero_swordsman" });
art.setState("hero", "attack");
art.tick(1 / 60);
const items = art.getDrawList();
const events = art.drainEvents();
```

宿主循环建议：逻辑决定状态 → `set_state` / `play_clip` → `tick(dt)` → `get_draw_list()` 交给 Canvas / 引擎 → `drain_events()` 做命中提示 / 音效 / 飘字。

## 配置与对象

`create_actor_art(config?)` 顶层字段（严格校验，未知字段默认拒绝）：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `schema` | `gameplug.actor_art_config/1.0` | 配置 schema |
| `default_state` | `"idle"` | 外观未指定 `default_state` 时的默认状态 |
| `max_events` | `256` | 事件队列上限，超限丢最旧并 `dropped_events += 1` |
| `max_actors` | `1024` | 已绑定角色上限 |
| `max_registered` | `512` | 资产 / 外观各自登记上限 |
| `strict_unknown_fields` | `true` | 严格未知字段校验；构造失败抛 `ActorArtError(code="invalid_config", field=...)` |

- **AssetDef**：`id, src, width?, height?, kind="image", tags[], meta{}`。`src` 不透明（任意非空字符串原样保存）；核心不加载 / 不解码。
- **AppearanceDef**：`id, name?, kind(player/enemy/npc/other), clips, states, default_state?, draw_size?, anchor{x=0.5,y=0.5}, fallback?, placeholder?, tags[], meta{}`。
- **ClipDef**：`asset_id, frames[] | grid{} | single:true, frame_width?/frame_height?, fps=8, loop_mode=loop, next_state?, priority=0, interruptible=true, events[{frame,name,payload}]`。
  - `single:true` 整张素材一帧；`grid{frame_width,frame_height,columns?,rows?,start=0,count?,margin=0,spacing=0,order=row_major|column_major}`；`frames[{x,y,width,height,duration?}]`。
  - 每帧有效时长 `duration ?? 1/fps`；帧矩形必须落在素材宽高内，否则 `frame_out_of_bounds`。
- **StateBinding**：`clip_id, priority(0–100), interruptible, loop_mode?, next_state?, restart_on_enter?`；`dead` 状态强制 `priority=100 / interruptible=false / loop_mode=once_hold`。

## 状态机、tick 与事件

- `bind_actor({actor_id, appearance_id, placeholder?, initialState?})`：`appearance_id:null` 为占位绑定（仅发 `actor_bound{placeholder:true}`，`set_state` 返回 `unknown_state`、`play_clip` 返回 `unknown_clip`）；真实绑定发 `actor_bound → state_changed(reason="initial") → clip_started → 第 0 帧 frame_event`。
- `set_state(actor_id, state, {restart=false, force=false, speed?})`：
  - 同状态默认 no-op（`changed:false`），`restart:true` 从第 0 帧重播并发 `state_changed(reason="restart")`；
  - 目标优先级低于当前、当前 `interruptible=false` 且当前片段未播完时返回 `transition_rejected`；`force:true` 可强切；
  - `dead` 为终态：非 `force` 切离 / `dead` 同状态 `restart:true` 返回 `actor_dead`。
- `play_clip(actor_id, clip_id, options?)`：只切当前片段并保持 `state` 不变，受 `dead` 保护；选项 `restart / force / speed / stateName`。
- `tick(dt)` / `tick_actor(actor_id, dt)`：`dt` 非负有限数，`dt=0` no-op；`dt_eff = dt * speed`（闪白计时仍按真实 `dt`，不乘 `speed`）；`paused=true` 冻结片段与闪白。
  - `loop`：末帧回第 0 帧，`loop_count += 1`，发 `clip_looped` 再发第 0 帧事件；
  - `once_return`：播完 `finished=true` → `clip_finished` → `state_changed(reason="auto_return")` → `clip_started`（目标状态为 `next_state` 或 `default_state`，剩余时间继续推进）；
  - `once_hold`：播完停末帧并保持 `finished=true`，后续 `tick` 不再推进；直到 `set_state(restart/force)` / `play_clip` / `rebind_actor` / `reset_runtime`。
- 事件 7 类：`actor_bound, actor_unbound, state_changed, clip_started, frame_event, clip_looped, clip_finished`，信封 `{seq,type,revision,actor_id,payload}`；`drain_events()` 返回深拷贝并清空；`trigger_flash` 不发事件。

## 绘制描述 DrawItem 与公式

`get_draw_list()` 按绑定顺序返回：

`actor_id, appearance_id, state, clip_id, frame_index, asset_id, source_rect{x,y,width,height}|null, dest_size{width,height}|null, offset{x,y}, anchor{x,y}, rotation=0, flip_x, flip_y, opacity, tint, flash{color,alpha,strength}|null, visible, fallback, fallback_reason, revision`

- 基准尺寸 `base_w = draw_size?.width ?? source_rect.width`（高同理）；
- `dest_size = base * actor.scale`；
- `offset.x = -dest_size.width * anchor.x`，`offset.y = -dest_size.height * anchor.y`；
- 宿主目标左上角 = `(逻辑 x + offset.x, 逻辑 y + offset.y)`；`flip_x / flip_y` 在目标矩形内绕中心镜像；
- `flash.alpha = alpha * max(0, 1 - elapsed/duration)`，`strength = max(0, 1 - elapsed/duration)`；
- 兜底优先级：`placeholder_binding` → `missing_state` → `missing_clip` → `missing_asset`；兜底时 `source_rect / dest_size=null`、`offset={0,0}`，仍返回 `fallback` 样式与 `actor_id / state`；
- 核心不负责图片加载失败检测：宿主加载 `AssetDef.src` 失败时可绘制 `get_appearance(appearance_id).fallback`，或改为占位绑定；演示页对 `missing_sheet` 做了宿主回退示例。

## 其余方法

| 方法 | 说明 |
| --- | --- |
| `register_asset / get_asset / list_assets / unregister_asset` | 素材元数据登记；被片段引用时 `unregister_asset` 返回 `asset_in_use` |
| `register_appearance / get_appearance / list_appearances / unregister_appearance` | 外观登记；被角色绑定时 `unregister_appearance` 返回 `appearance_in_use` |
| `rebind_actor / unbind_actor / list_actors / get_actor / get_actor_view` | 绑定管理；`rebind_actor` 重置运行态并重新发初始事件 |
| `pause_actor / resume_actor` | 暂停 / 恢复单个角色；返回 `{ok,changed,actor_id,paused,revision}` |
| `set_speed(actor_id, speed>=0)`、`set_transform(actor_id, {scale>0,flip_x,flip_y,opacity 0–1,tint})` | 必填 / 可选字段全量校验后原子应用，非法 `invalid_option` 零副作用 |
| `trigger_flash(actor_id, {color="#ffffff", alpha=0.8, duration=0.08})` / `clear_flash` | 覆盖现有闪白并重置计时；重复触发以后一次为准 |
| `get_summary / get_view / get_event_count / drain_events` | 只读摘要 / `ActorArtView`（`gameplug.actor_art_view/1.0`）/ 事件 |
| `reset_runtime()` / `reset()` | 仅清运行态（保留已登记素材与外观） / 全清 |

失败返回 `{"ok": false, "error": code, "field"?: ..., ...}`，构造期配置错误抛 `ActorArtError`；所有运行期失败零副作用（不改状态、不发事件、不增 revision / 计数）。24 个失败码见 `module.json` 与 `main.py` 的 `FAIL_REASONS`。

## 演示页与验收

直接双击 `standard/web/index.html`（`file://`）即可打开演示页：

- 本地 CC0 素材（`素材库/开源UI/superpowers-asset-packs`）：`warrior2/sprite-sheet-183-123.png`（真实 6 列 × 5 行精灵表：idle 帧 0–5、attack 帧 6–11、hit 帧 21–24、dead 帧 23–24 + 24 末帧）；`skeleton.png`（13×11）与 `king skeleton.png`（32×25）作为一次性贴图放大显示。
- 页面展示 5 个角色：`hero` 剑士（真实帧动画）、`skeleton` 骷髅、`elite` 精英骷髅、`placeholder` 占位绑定（蓝圆 P）、`broken` 宿主机模拟缺素材回退（红圆 !）；可切换当前角色与 `idle / attack / hit / dead`、受击闪白、水平翻转、强制复活、暂停全部、速度循环、重置全部；点击画布也可选中角色。
- 右侧面板实时显示选中角色状态、角色绑定列表、事件流、`DrawItem` JSON、模块摘要；`window.__GM018Demo` 提供 `step(dt)` / `renderNow()` / `status()` 等探针方法。
- 说明：演示页是宿主绘制适配参考，不属于纯数据核心；GIF 未直接使用（统一用 PNG 精灵表 / 单帧图）。

### 已跑验收（2026-12-20）

- Python：`python tests\test_actor_art_core.py` → **38/38 通过**
- Node：`node tests\test_actor_art_core.js` → **33/33 通过**；`node tests\test_actor_art_core.js --parity` → **1/1 通过**（与 Python `demo_run` 容差 `1e-9`）
- 无头 Edge `verify.py`（`file://`、0 控制台报错）：冒烟 16/16、完整交互 25/25（不可打断拦截 / 受击闪白 / 暂停冻结 / 翻转 / 速度 / dead once_hold 与 actor_dead / 强制复活 / 占位兜底 / 缺素材回退 / 重置）、受击闪白 4/4、骷髅攻击 5/5、移动端 6/6
- 真实 CDP 浏览器（1440×1300 + 390×844 移动端模拟、真实鼠标点击 + 实时 rAF）：**14/14 通过**，0 JS 异常 / 0 控制台 error；截图目检桌面 idle / attack / skeleton / dead / 闪白与移动端 390 布局正常

## 边界与 P1

- 不做：图片加载 / 解码 / 缓存、Canvas / DOM / WebGL 创建、实际 `drawImage`、层排序 / 场景插值 / 镜头裁剪（GM009 / GM017 / 宿主）、命中判定 / 伤害（GM006 / GM007 / GM022）、逻辑动作状态机（GM021）、输入 / 碰撞 / 寻路 / 存档 / 联机。
- P1 预留（当前未提供）：多图层 / 装备武器覆盖、8 方向片段集、过渡混合、`portrait` 头像、`mark_asset_unavailable` 与 `flash_started` 事件。
- 与 GM017 一样，核心 `requires=[]`，不 import / 不调用 GM001–GM017；三间地牢首接联调不在本包阶段执行。