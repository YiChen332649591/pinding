# GM019 场景美术表现（场景素材包绑定与图块、背景、装饰通用模板）v0.2.0

- 模块编号：`GM019` · 模块 ID：`generic:scene-art`
- 提供接口：`scene.art`（IF-065） / `scene.art.view`（IF-066）
- 依赖：`requires=[]`（纯数据内核，不依赖 GM001–GM022）
- 标准语言：`python+html`（Python 3 纯标准库 + JavaScript UMD + 原生 Canvas 演示页）
- 标准包状态：`verified`，只读；改需求先复制为衍生模块
- 版本：**v0.2.0（P0 + P1 完成）** — P1 在 P0 基础上补齐自动图块（Wang16 / 墙角）、动画图块与 `tick(dt)`、视差 / 重复平铺 / 重复带 / 九宫格背景、昼夜多主题组、`tile_overrides_by_scene`、光照 / 迷雾遮罩描述、素材预加载计划。

## 定位与边界

GM019 只做一件事：**把「场景几何」翻译成「有序的绘制描述列表」**。宿主 / 渲染层把 `SceneArtView.items` 按顺序直接画出来即可。

- 上游输入：`GM008` 场景 / 关卡提供 `SceneGeometryView`（`id / width / height / tile_size / blocked_tiles / tiles?`）；素材路径与解码由宿主负责。
- 本模块产出：`SceneArtView`（`gameplug.scene_art_view/1.0`），固定顺序 `background → floor → floor_decor → obstacle → overlay → lighting`，每项是 `SceneDrawItem`（`source_rect / dest_rect / clip_rect / opacity / tint / flip_x / flip_y / tile / fallback / fallback_reason / always_visible / sort_order`；光照项另带 `mask{kind,blend}`）。
- 明确不做：不加载图片、不创建 `Image` / `Canvas`、不访问文件系统或网络、不读时钟 / 随机数；不做场景逻辑、碰撞、寻路、8 层排序、镜头算法、角色与动态实体、HUD、3D / 着色器 / 天气、存档 / 联机。P1 的视差、动画、昼夜切换均由宿主把 `time` / `parallax_offset` / 主题键传入，核心保持确定性纯函数。
- 与 GM009 的分工：GM009 负责场景**表现编排（Y 排序 / 绘制调度）**；GM019 只提供场景静态底图与光照遮罩的素材绑定、图块 / 背景 / 装饰 / 覆盖层的绘制描述，不改 GM009。
- 与 GM017 的分工：GM017 拥有相机并裁剪出世界坐标 `visible_rect`，GM019 只按传入的 `visible_rect` 做闭区间相交过滤，不读相机、不缩放坐标；视差偏移 `parallax_offset` 同样由宿主（可取自 GM017 相机）传入。
- 与 GM018 的分工：GM018 画角色 / 怪物帧动画；GM019 不画任何动态实体。`decorations` 是静态场景道具（火把、门、晶石等），不代表可交互单位或碰撞体；动画图块只描述场景地板 / 墙体自身的帧切换。
- 与 GM011 / 皮肤包的分工：GM019 不生成皮肤包文件、不写资源；素材包定义 `SceneAssetPackDef` 由宿主或工具侧提供；`preload_plan` 只输出待加载资源清单，解码 / 缓存由宿主适配层完成。

## 最小接入（Python / JS）

```python
from main import create_scene_art

sys_ = create_scene_art()
sys_.register_pack(pack)  # assets / tilesets / themes / theme_sets 整包原子登记
sys_.bind_scene({"scene_id": "room_entry", "pack_id": "dungeon_stone_cc0", "theme_id": "dungeon_stone"})

view = sys_.build_draw_list(scene_geometry, {"visible_rect": {"x": 0, "y": 0, "width": 512, "height": 320}})
# view["items"] 按 background → floor → floor_decor → obstacle → overlay → lighting 顺序画
# item["fallback"] 非空时宿主即可画兜底矩形（永不黑屏）
# P1：宿主每帧 sys_.tick(dt)，传 options.time / options.parallax_offset；切换昼夜 sys_.apply_theme_set(scene_id, set_id, key)
```

```js
// 浏览器：<script src="gm019_scene_art_core.js"></script> → window.GM019
// Node：const GM = require("./gm019_scene_art_core.js");
const sys = GM.createSceneArt();
sys.registerPack(pack);
sys.bindScene({ scene_id: "room_entry", pack_id: "dungeon_stone_cc0", theme_id: "dungeon_stone" });
const view = sys.buildDrawList(scene, { visible_rect: { x: 0, y: 0, width: 512, height: 320 } });
```

- Python 方法为 `snake_case`（`register_pack`、`bind_scene`、`build_draw_list`、`tile_rect`、`tick`、`apply_theme_set`、`preload_plan`、`drain_events`、`get_summary` 等）；JS 同时提供 `snake_case` 与 `camelCase` 两套入口，口径一致。
- 构造配置非法时抛 `SceneArtError(code, field, message)`；其余操作失败统一返回 `{ok:false, error, field, message}`，**失败零副作用**（不改注册表 / 绑定 / `revision` / 事件队列 / `animation_time`）。
- CLI：`python standard/python/main.py --demo` 输出 P0 确定性演示 JSON，`--demo-p1` 输出 P1 动态演示 JSON；JS `demoRun()` / `demoP1Run()` 分别与其逐键对拍一致。

## 配置与默认值

| 项 | 默认值 | 说明 |
| --- | --- | --- |
| `schema` | `gameplug.scene_art_config/1.0` | 不符 `invalid_config` |
| `max_packs / max_assets / max_tilesets / max_themes` | `32 / 1024 / 256 / 256` | 正整数，超限 `registry_limit_reached` |
| `max_events` | `256` | 事件队列上限，满了丢最旧并 `dropped_events += 1` |
| `strict_unknown_fields` | `true` | 严格拒绝配置 / 包 / 素材 / 图块集 / 主题 / 主题组 / 场景 / options 的未知字段 |
| `default_fallback` | `null` | 全局兜底色板覆盖（可部分覆盖） |

默认兜底色板：`background_fill=#0a1222`、`floor_even=#101b2f`、`floor_odd=#0e182a`、`grid_line=null`、`wall_fill=#1b2942`、`wall_stroke=#3e577b`、`stroke_width=1`。主题可自带 `fallback` 局部覆盖；优先级：主题 `fallback` > 全局 `default_fallback` > 内置默认。坐标统一为**世界坐标，x 向右、y 向下**；浮点输出统一保留 6 位小数；比较容差 `EPS=1e-9`。

## 四层数据模型（P0 + P1 字段）

1. **SceneAssetPackDef**（`schema=gameplug.scene_asset_pack/1.0`）：`id / name / version / license / assets[] / tilesets[] / themes[] / theme_sets[] / tags[] / meta{}`。`register_pack` 先完整校验 `assets → tilesets → themes → theme_sets`，全部通过才一次性落地（原子登记）；任何一项失败整包不生效。新增错误码 `invalid_theme_set` / `duplicate_theme_set` / `unknown_theme` / `theme_not_in_pack`。
2. **SceneAssetDef**：`id` 唯一非空、`src` 非空字符串（核心不透明处理，不判断路径或 URL）、`width / height` 可空且 >0、`kind="image"`、`tags[]`、`meta{}`。素材 ID 全局唯一（含跨包）。
3. **TilesetDef**：`id / asset_id / tile_width / tile_height / columns? / rows? / count? / start=0 / margin=0 / spacing=0 / order="row_major" / animations[] / meta{}`。素材宽高已知时可自动推导 `columns` / `rows`；`count` 不得超过 `columns*rows`。若素材宽高已知，切图矩形越界报 `frame_out_of_bounds`。
   - 切图公式（`index ∈ [0, count-1]`）：`cell = start + index`；`col = cell % columns`；`row = floor(cell / columns)`；`x = margin + col * (tile_width + spacing)`；`y = margin + row * (tile_height + spacing)`；源矩形 `{x, y, width: tile_width, height: tile_height}`。
   - **P1 动画图块** `animations[]`：`{id, frames[], frame_duration, loop=true, start=0, meta{}}`；`frames` 非空且每个帧索引在 `[0, count)`（越界 `frame_out_of_bounds`），`id` 不可重复，`frame_duration > 0`，`start` 为帧数组下标。引用方式：`@animation_id` 或 `tile_aliases` 映射到 `@animation_id`。构建时 `step = floor(max(0, time) / frame_duration + 1e-9)`；`loop=true` 取 `(start + step) % len(frames)`，非循环取 `min(start + step, len(frames)-1)`；输出 `tile.index = frames[fi]` 并附带 `tile.animation_id`、`tile.animation_frame = fi`。
4. **SceneThemeDef**：`id / name / tileset_id / tiles{floor,wall,border?} / tile_aliases{} / tile_overrides{} / tile_overrides_by_scene{} / auto_tile_rules[] / border{enabled,width,tile} / backgrounds[] / decorations{scene_id|"*": [...]} / overlays{scene_id|"*": [...]} / lighting_masks{scene_id|"*": [...]} / fallback{} / tags[] / meta{}`。
   - `tile_aliases`：别名（非纯数字字符串）→ 图块索引或 `@animation_id`。
   - `tile_overrides` 与 **P1 `tile_overrides_by_scene`**：`"tx,ty"` → 图块索引 / `@animation_id` 或 `null / "empty" / "-1"`（留空跳过）。按场景合并顺序：`theme.tile_overrides` → `tile_overrides_by_scene["*"]` → `tile_overrides_by_scene[scene_id]`（后者覆盖前者）；仅在未提供显式 `scene.tiles` 时生效。
   - **P1 自动图块** `auto_tile_rules[]`：`{id, kind: "wang16" | "wall_corner", target: "wall" | "floor" (默认 wall), tiles: {"0".."15": ref}, default?, out_of_bounds_matches=false}`；`id` 唯一。仅对「非显式 `scene.tiles`」的格子生效；按目标类型取第一条匹配规则；16 位邻接掩码按 **北=1、东=2、南=4、西=8** 计算（`wall` 目标看邻居是否为 obstacle，`floor` 目标看邻居是否为 floor；越界邻居用 `out_of_bounds_matches`）；`tiles[mask]` 缺省用 `default`，再缺省沿用原图块。`summary.auto_tiled_items` 统计经规则算出合法图块的数量。
   - `BackgroundDef`：`id / asset_id / fit / rect? / opacity=1 / tint? / always_visible=true / parallax? / nine_slice?`；`rect` 默认整场景，且不得超出场景。**P1 `fit` 共 8 种**：`stretch | cover | contain | center | repeat | repeat_x | repeat_y | nine_slice`。
     - `repeat`：按素材原尺寸 `aw×ah` 在 `rect` 内平铺并 `clip_rect=rect`；`repeat_x`：按 `rect` 高度等比缩放到 `dh=rh`、`dw=aw*(rh/ah)` 横向循环并裁剪；`repeat_y`：按 `rect` 宽度等比缩放到 `dw=rw`、`dh=ah*(rw/aw)` 纵向循环并裁剪；不足一格部分按 `clip_rect` 裁掉。每块输出独立项 `bg:<id>#<seq>`，`sort_order = 背景声明序 + seq*0.001`。
     - `nine_slice`：必须同时提供 `nine_slice{left,top,right,bottom}`（≥0 且 `left+right < aw`、`top+bottom < ah`，否则 `invalid_theme`），`rect` 宽高也不得小于边距和；输出 3×3 共 9 项 `bg:<id>#0..8`（行优先），`clip_rect=rect`；`fit=nine_slice` 缺边距或非 `nine_slice` 带边距均报 `invalid_theme`。
     - **P1 视差** `parallax{x_factor, y_factor, scroll_x, scroll_y}`（均可省略默认 0）：`offset_x = -(parallax_offset.x * x_factor + time * scroll_x)`，`offset_y = -(parallax_offset.y * y_factor + time * scroll_y)`；偏移叠加到背景 `dest_rect`，此时 `clip_rect` 固定为背景 `rect`（`stretch/contain` 也补裁剪）；平铺模式按偏移取正模循环。素材宽高未知时仍退化为 `stretch`（不报错）。
   - `DecorDef`：`id / asset_id 或 tileset_id+tile_index 二选一 / x / y / width? / height? / anchor={x:0.5,y:0.5} / flip_x / flip_y / opacity / tint? / channel=floor_decor|overlay / sort_order=0 / always_visible=false`。
   - `OverlayDef`：`id / x / y / width / height / fill / stroke? / stroke_width / opacity / always_visible=true / sort_order=0`；纯色矩形，正常绘制项，不是缺素材兜底。
   - **P1 光照 / 迷雾遮罩** `lighting_masks{scene_id|"*": LightMaskDef[]}`：`{id, asset_id, x, y, width?, height?, anchor={0.5,0.5}, opacity=1, kind: "light"|"fog"|"darkness" (默认 fog), blend: "normal"|"multiply"|"screen"|"add"|"overlay" (默认 light→screen，其余→multiply), always_visible=false, sort_order=0, meta{}}`。缺素材时该项返回 `fallback.type="rect"`（`fill="rgba(0,0,0,0.35)"`）并标 `fallback_reason="missing_asset"`；实际混合绘制由宿主按 `mask.blend` 执行。
   - 场景键 `scene_id` 命中时用专属装饰 / 覆盖层 / 光照，否则回退到 `"*"` 列表。

## 逐格布局、通道与绘制规则

- **逐格优先级**：`scene.tiles`（显式数值）> `theme.tile_overrides_by_scene[scene_id]` > `theme.tile_overrides_by_scene["*"]` > `theme.tile_overrides` > `theme.border`（`enabled=true` 的外圈 `width` 格）> `scene.blocked_tiles` → `wall` / 其余 → `floor`；自动图块规则只对非显式格子生效。显式 `tiles` 可传 2D 数组（`height × width`）或扁平数组（`width*height`）。
- **值解析**：整数直接作索引；字符串查 `tile_aliases` 或直接 `@animation_id`；`null` / `"empty"` / `"-1"` 表示显式留空（该格不输出绘制项）；其他非法类型 / 未知别名 / 纯数字字符串 / 越界只让该格 `tile_out_of_range` 兜底（存在动画或自动规则时仍保持该口径），不中断整张地图。
  - 口径说明：PRD 第 8.3 节曾写 `tiles` 非法值可能报 `invalid_scene`，第 9.4 节与 8.4 节固定口径为「单格 `tile_out_of_range` 兜底、不中断整图」；本实现按 **9.4 固定口径**执行并冻结在模块契约中。
- **输出顺序**：`background`（声明顺序；平铺 / 九宫格按子项序号）→ `floor`（ty 升序、tx 升序）→ `floor_decor`（`sort_order` 升序，相同按声明顺序）→ `obstacle`（ty 升序、tx 升序）→ `overlay`（`sort_order` 升序，相同按声明顺序；装饰 overlay 与纯色 overlay 按 sort_order 合并）→ `lighting`（P1 追加，`sort_order` 升序，相同按声明顺序）。`items[]` 与 `summary` 计数一致。
- **ID 规则**：地板 `floor:<tx>,<ty>`、墙体 `wall:<tx>,<ty>`、背景 `bg:<id>`（平铺 / 九宫格子项 `bg:<id>#<seq>`）、装饰 `decor:<id>`、覆盖层 `overlay:<id>`、光照 `light:<id>`。每格地板 / 障碍项含 `tile={tx,ty,index, ...}`，`dest_rect` 为 `{tx*tile_size, ty*tile_size, tile_size, tile_size}`。
- **背景适配**：`stretch` 填满 `rect`、`clip_rect=null`；`cover` 取 `scale=max(rw/aw, rh/ah)` 等比覆盖居中且 `clip_rect=rect`；`contain` 取 `scale=min(rw/aw, rh/ah)` 等比缩进居中且 `clip_rect=null`；`center` 原尺寸居中且 `clip_rect=rect`；`repeat/repeat_x/repeat_y/nine_slice` 见上节；支持多层背景按声明顺序叠放。
- **装饰锚点**：`w = width ?? 源宽`、`h = height ?? 源高`；`dest_rect = {x: x - w*anchor.x, y: y - h*anchor.y, width: w, height: h}`；`flip_x / flip_y` 由宿主在 `dest_rect` 内镜像；`floor_decor` 画在地板之后、障碍之前。
- **覆盖层**：输出 `channel="overlay"`、`asset_id=null`、`source_rect=null`、`fallback={type:"rect", fill, stroke, stroke_width}`、`fallback_reason=null`；宿主按 `fill / stroke / opacity` 绘制，核心不解释颜色字符串。
- **光照遮罩输出**：`channel="lighting"`、`id="light:<id>"`、`mask={kind, blend}`、`sort_order` 排序；`summary.lighting_items` 计数；宿主按通道绘制在地板 / 障碍 / 覆盖层之后，按 `mask.blend` 选混合模式（Canvas 映射参考：multiply→multiply、screen→screen、add→lighter、overlay→overlay、normal→source-over）。
- **可选视口过滤**：`options.visible_rect={x,y,width,height}`（有限数且宽高 >0）时，仅保留 `dest_rect` 与 `visible_rect` 闭区间相交的项（容差 `1e-9`）；`always_visible=true` 的项始终保留；不传时输出全场景且 `summary.visible_rect=null`；`summary.culled_items` 记录被裁掉的数量。
- **P1 options**：`options.time`（数字 ≥0，省略用系统 `animation_time`）与 `options.parallax_offset={x,y}`（有限数）；`strict_unknown_fields=true` 时其他键报 `invalid_option`。`build_draw_list` 返回 `view.time` 与 `view.parallax_offset`、`summary.time / animated_items / auto_tiled_items / lighting_items`。
- **P1 动画时间推进**：`tick(dt)` 校验有限数 ≥0（否则 `invalid_dt`）；`dt > 0` 时 `animation_time = round6(animation_time + dt)` 并 `revision += 1`；`dt == 0` 不改状态；返回 `{ok:true, animation_time, revision}`。`reset_runtime()` 把 `animation_time` 归零。

## P1 主题组与预加载

- **ThemeSetDef**（包内 `theme_sets[]`，schema 仍为 `gameplug.scene_asset_pack/1.0`）：`{id, name, themes: {key: theme_id}, default}`；`id` 唯一，`themes` 非空且主题必须属于本包（跨包 `theme_not_in_pack`、未知 `unknown_theme`），`default` 必须是 `themes` 的键。典型用于昼夜组 `{id:"dungeon_daynight", themes:{day:"dungeon_p1_day", night:"dungeon_p1_night"}, default:"day"}`。
  - 查询：`get_theme_set(set_id)` / `list_theme_sets(pack_id?)` 返回深拷贝（不含内部 `pack_id` 字段）；`resolve_theme_set(set_id, key?)` 返回 `{ok, set_id, key, theme_id, pack_id}`，`key` 省略用 `default`，未知名 `unknown_theme_key`，未知组 `unknown_theme_set`。
  - 应用：`apply_theme_set(scene_id, set_id, key?)` 要求场景已绑定（`unknown_scene_binding`）；若目标主题与当前相同返回 `{ok:true, changed:false, ...}` 不重绑；不同则走 `rebind_scene` 发 `scene_bound(rebound:true)` 并返回 `{ok:true, changed:true, ..., rebound:true}`。`reset()` 清空主题组。
- **预加载 / 图集缓存适配**：`preload_plan(pack_id?)` 返回 `{schema:"gameplug.scene_art_preload/1.0", pack_id, asset_count, assets:[{asset_id, src, width, height, tags}]}`，按资产 ID 去重；不传 `pack_id` 输出全部已登记素材；未知包返回 `unknown_pack`。宿主按清单解码图片并可自行建图集缓存；核心不读文件、不缓存位图。
- **get_summary 新增字段**：`theme_set_count`、`animation_time`；`last_build` 为最近一次构建摘要（含 P1 新计数）。

## 缺素材兜底与事件

- **未绑定场景** → `placeholder_binding`：背景 1 项 + 每格地板棋盘格矩形项 + 每阻挡格障碍项（每格都是 `fallback.type="rect"`，偶格 `floor_even`、奇格 `floor_odd`），全部标 `fallback_reason="placeholder_binding"`。
- **已绑定但引用损坏**：`missing_pack`（包缺失）/ `missing_theme`（主题缺失）走整图兜底；`missing_tileset` / `missing_asset`（图块集或其素材缺失）走逐格兜底；单格越界 / 别名非法仅该格 `tile_out_of_range` 兜底；装饰 / 光照素材缺失只影响该项，标 `missing_asset` / `missing_tileset` 并给兜底矩形。
- 视图级 `fallback_reason` 取首个原因，优先级：`placeholder_binding > missing_pack > missing_theme > missing_tileset > missing_asset > tile_out_of_range`；`summary.fallback_items` 统计带 `fallback_reason` 的绘制项数量（含 P1 光照项）。
- **5 类事件**（`{type, revision, payload}`，按发生顺序，`max_events` 满丢最旧）：
  - `pack_registered{pack_id,name,asset_count,tileset_count,theme_count}`
  - `pack_unregistered{pack_id}`
  - `scene_bound{scene_id,pack_id,theme_id,rebound}`（`bind_scene` 为 `false`，`rebind_scene` / `apply_theme_set` 为 `true`）
  - `scene_unbound{scene_id,pack_id,theme_id}`
  - `fallback_used{scene_id,fallback_reason,fallback_items}`（一次构建最多 1 条）
- `build_draw_list` 是纯查询：不修改注册表 / 绑定 / 场景入参 / `revision`，仅在走兜底时记录 `fallback_used` 事件并更新 `last_build` 摘要。

## 失败码（28 个）

P0 23 个：`invalid_config`、`invalid_pack`、`duplicate_pack`、`unknown_pack`、`pack_in_use`、`invalid_asset`、`duplicate_asset`、`unknown_asset`、`invalid_tileset`、`duplicate_tileset`、`unknown_tileset`、`frame_out_of_bounds`、`invalid_theme`、`duplicate_theme`、`unknown_theme`、`theme_not_in_pack`、`invalid_scene_binding`、`scene_already_bound`、`unknown_scene_binding`、`invalid_scene`、`invalid_option`、`tile_out_of_range`、`registry_limit_reached`。
P1 新增 5 个：`invalid_dt`、`invalid_theme_set`、`duplicate_theme_set`、`unknown_theme_set`、`unknown_theme_key`。

- `unregister_pack` 仅当包内没有主题被场景绑定时允许，否则 `pack_in_use`。
- `bind_scene` 重复绑定同一 `scene_id` 返回 `scene_already_bound`（不覆盖），覆盖请用 `rebind_scene`。
- `tile_rect` 未知图块集 `unknown_tileset`，索引越界 / 负数 `tile_out_of_range`；在 `build_draw_list` 中越界只做该格兜底不抛错。
- 所有失败不改变内部状态、不增 `revision`、不发事件、不改事件队列、不改 `animation_time`。

## 双核 API 与只读接口

- **Python**：`SceneArtSystem` / `SceneArtError` / `create_scene_art(config?)` / `demo_pack()` / `demo_scene()` / `demo_run()` / `demo_p1_pack()` / `demo_p1_scene()` / `demo_p1_run()`；导出常量 `SCHEMA / MODULE_ID / MODULE_CODE / MODULE_NAME / VERSION / PROVIDES / REQUIRES / CONFIG_SCHEMA / PACK_SCHEMA / VIEW_SCHEMA / PRELOAD_SCHEMA / EPS / FIT_MODES / BLEND_MODES / LIGHT_KINDS / FALLBACK_REASON_ORDER / EVENT_TYPES / FAIL_REASONS / DEFAULT_FALLBACK / DEFAULT_CONFIG`。
- **JS**：`window.GM019` 或 `module.exports`；导出 `SceneArtError / SceneArtSystem / create_scene_art / createSceneArt / demo_pack / demoPack / demo_scene / demoScene / demo_run / demoRun / demo_p1_pack / demoP1Pack / demo_p1_scene / demoP1Scene / demo_p1_run / demoP1Run` 与上述常量，`snake_case` 与 `camelCase` 方法双入口。
- **注册查询**：`get_pack / list_packs / get_asset / list_assets / get_tileset / list_tilesets / get_theme / list_themes / get_theme_set / list_theme_sets / tile_rect`；`get_theme` 会把 `tile_overrides` / `tile_overrides_by_scene` 输出规范化列表，`@动画` 引用原样保留（帧列表由 `get_tileset` 的 `animations` 给出，`tile_aliases` 中的别名值同口径保留）。
- **P1 动态与主题**：`tick(dt)`、`resolve_theme_set(set_id, key?)`、`apply_theme_set(scene_id, set_id, key?)`、`preload_plan(pack_id?)`。
- **绑定**：`bind_scene / rebind_scene / unbind_scene / get_scene_binding / list_scene_bindings`。
- **构建与视图**：`build_draw_list(scene, options?)`（options：`visible_rect? / time? / parallax_offset?`）、`get_summary()`（含 `schema / module_id / version / revision / pack_count / asset_count / tileset_count / theme_count / theme_set_count / animation_time / binding_count / events_total / pending_events / dropped_events / last_build`）、`drain_events()`。
- **重置**：`reset_runtime()` 清绑定 / 事件 / `last_build` / `revision` / `animation_time` 并保留注册表（含主题组）；`reset()` 全清。
- 所有 `get_* / list_* / build_draw_list / get_summary / drain_events` 返回深拷贝；输入对象登记时深拷贝；修改外部对象或返回值不影响内部状态。

## 测试与验收记录

- Python：`tests/test_scene_art_core.py` **59/59 通过**（P0 47 项：配置 / 兜底色板 / 整包原子登记 / 重复与上限 / 图块集自动推导与越界 / 主题校验 / 绑定与重绑 / 未绑定占位 / 逐格优先级 / 显式 tiles 2D 与扁平 / 单格越界 / 4 种背景 fit / 装饰锚点排序 / 覆盖层 / `visible_rect` 闭区间裁剪 / 缺引用兜底与原因优先级 / 深拷贝与零副作用 / 事件与重置 / `demo_run` 稳定；P1 新增 12 项：动画校验与别名 / 帧推进与 tick 非 loop / 越界 / 自动图块 Wang16 与 wall_corner 及校验 / `tile_overrides_by_scene` 优先级 / repeat·repeat_x·repeat_y·nine_slice 与边距边界 / 视差公式与裁剪 / 九宫格校验 / 光照图层与缺素材兜底及裁剪 / 主题组注册应用与错误清理 / `preload_plan` / `demo_p1_run`）。
- Node：`tests/test_scene_art_core.js` **63/63 通过**（含 `snake_case` / `camelCase` 双入口对拍、P0 `--parity` 与 Python `demo_run` 逐键一致、P1 13 个用例与 `--demo-p1` 与 Python `demo_p1_run` 逐键一致）。
- 演示页 `standard/web/index.html`：原生 Canvas、`file://` 直开、加载 4 张真实 CC0 素材（320×192 tileset、640×480 背景、石门、晶石，全部加载成功 0 失败）。P0 场景全部保留：入口大厅（默认 tiles + overrides 留空外圈露出背景）、储藏室（显式 2D tiles + 别名 + null/`empty` 留空 + 覆盖层）、精英房（2 个覆盖层）、未绑定兜底、故障演练（主题 / 图块集 / 图集素材缺失 + 单格越界）、背景 4 种 fit 切换、`visible_rect` 裁剪、通道筛选、画布与列表真实点击选中、详情、事件日志、系统摘要、跨模块适配边界卡片。P1 新增动态房 `p1_dynamic`：白天 / 夜晚主题组切换、动画开关（真实 rAF 驱动 `tick(dt)`，暂停冻结）、视差滑块（`parallax_offset` 0..64）、自动图块 Wang16、`tile_overrides_by_scene` 覆盖、repeat_x 岩带、九宫格石门面板、夜晚光照 / 迷雾遮罩（`lighting` 通道 + `mask` 详情 + 混合模式映射）、预加载资源清单卡片、`visible_rect` 裁剪；桌面双栏 / ≤980 单列 / ≤520 统计 2 列。
- 真实浏览器验收（P1）：`verify_gm019_p1.py` 经 Edge CDP 原路径 `file://` 真实点击 / 勾选 / 切场景 / 切昼夜 / 切动画 / 拖视差 / 选光照项 / 切 `visible_rect` / 重置，**41/41 通过、0 控制台报错、0 异常、0 error 日志**；输出 9 张全流程截图到 `.\导出包\测试\GM019P1验收截图\` 并逐张目检：P0 入口 / 精英房 / 储藏室 / 未绑定 / 故障演练回归、P1 白天、动画运行（时间推进且水格帧变化）、视差、夜晚（光照 2 项 + 雾 / 光遮罩）、光照详情 `mask` 行、`visible_rect` 裁剪、重置回 P0 均正常。P0 历史验收 45/45、17 张截图保留在 `.\导出包\测试\GM019验收截图\`。
- 验收方式说明：`headless-page-verify/scripts/verify.py` 会复制 HTML 到临时目录，导致本页相对路径的真实图片素材失效，因此本页采用 CDP 原路径验收，截图与报告落在上述目录。

## 演示页与跨模块适配

- 打开方式：浏览器直接打开 `standard/web/index.html`（无需服务器、无外部 CDN、无 localStorage / 网络请求）。
- 上游：`GM008` 场景 / 关卡提供 `SceneGeometryView`（`id / width / height / tile_size / blocked_tiles / tiles?`）；`GM017` 相机提供世界坐标 `visible_rect`，并可提供 `parallax_offset`（也可直接用相机位置作为偏移）。
- 下游：宿主渲染层按 `items` 顺序绘制；素材解码失败时直接按 `item.fallback` 画兜底矩形；`GM009` 可把 `SceneDrawItem` 作为静态背景层接入自身绘制调度；`GM018` 角色与动态实体由宿主叠在场景之上，GM019 不参与角色排序；`lighting` 层由宿主按 `mask.blend` 混合绘制。
- 预加载：宿主调用 `preload_plan(pack_id?)` 拿资源清单（`gameplug.scene_art_preload/1.0`），自行解码 / 建图集缓存 / 失败兜底；GM019 不读文件、不持有图片对象。

## 来源与借鉴说明

- 模块来源候选：`ksanadock/microverse/M110`「场景家具预制件」（`游戏库/Microverse/scene/prefab`：`Chair.tscn / BackChair.tscn / FrontChair.tscn / Desk.tscn`，Godot 场景预制件：`Sprite2D` 引用 `asset/singleObjects/...32x32*.png` + `CollisionShape2D` 32×32）。**许可**：Microverse 仓库 `LICENSE` 为 MIT License，Copyright (c) 2025 KsanaDock（已保留许可与版权声明）。**借鉴方式**：仅吸收「场景里的静态道具以可复用预制件描述（素材 + 位置 + 尺寸）」这一概念，未复制任何 GDScript / tscn 源码或数据结构；GM019 的素材包 / 图块集 / 主题 / 主题组 / 自动图块 / 动画图块 / 九宫格 / 视差 / 平铺 / 光照遮罩 / 锚点 / 排序 / 兜底 / 双核 / 演示页均为本包自研。原游戏源码不改。
- 演示页真实素材（**只在演示页通过相对路径引用，不复制进标准包**）：`.\素材库\开源UI\superpowers-asset-packs\`（Sparklin Labs / Pixel-boy，**CC0 1.0 Universal**，见该目录 `LICENSE.txt`）。使用内容与方式：
  - `medieval-fantasy/background-elements/0-tileset.png`（320×192，20×12 格，16×16 图块）：`floor=43`、`wood=44`、`wall=161`、`corner=160`、火把装饰 `tile 176`；P1 动画图块 `water_flow` 取同图集帧 `[37, 38, 57, 58]`（水池动画，`frame_duration=0.25` 循环）；Wang16 自动图块映射使用同图集 `160/161/163/164` 等墙体块；
  - `rpg-battle-system/backgrounds/24.png`（640×480）：场景背景图，P0 用于 4 种 `fit` 实测，P1 作为 `main` 视差背景（白天 / 夜晚同图 + `tint`）；
  - `medieval-fantasy/background-elements/1.png`（30×29）：石门 / 拱门装饰 `prop_gate`，P1 用作九宫格背景 `gate_panel`（`nine_slice` 边距 8）与夜晚门灯光照贴图 `gate_glow`；
  - `medieval-fantasy/background-elements/10.png`（14×13）：晶石装饰 `prop_rock`，P1 用作 `repeat_x` 底部岩带。
- 以上引用按照 `dev-change-guard` 记录：来源、使用内容、使用方式、许可均已写明；CC0 素材可商用，MIT 仅概念参考且已保留声明。

## 已知边界与后续

- 不加载图片 / 不校验证书 / 不解析 CSS 颜色字符串；素材路径与解码、颜色绘制由宿主负责；光照遮罩只输出描述，不执行像素级光照渲染。
- P1 已实现：自动图块（Wang16 / wall_corner）、动画图块与 `tick(dt)`、视差 / 滚动 / 重复平铺 / 重复带 / 九宫格背景（共 8 种 fit）、昼夜 / 多主题组、`tile_overrides_by_scene`、光照 / 迷雾遮罩描述、`preload_plan` 预加载清单；不包含图集打包器 / 图片缓存实现。
- 不做碰撞、寻路、场景切换、动态实体、存档与联机；`grid_line=null` 仅作为可配置兜底色板字段保留（当前仅默认值，不绘制额外网格线，网格由宿主自行决定）。
- PRD 第 8.3 节与第 9.4 节关于 `tiles` 非法值的冲突已按第 9.4 节固定口径冻结：单格非法只做该格 `tile_out_of_range` 兜底，不报 `invalid_scene`。本 README 与 `module.json` 记录该口径。
- P2 再议（不承诺）：图集打包 / 缓存实现、更复杂的 47 邻域自动图块、逐帧光照动画、3D / 着色器 / 天气；当前不实现。