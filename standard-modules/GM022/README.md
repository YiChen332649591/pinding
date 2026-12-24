# GM022 攻击判定（近战、范围与弹道命中判定通用模板）v0.2.0

2D / 2.5D / 3D 战斗共用的「攻击几何命中判定」纯数据内核（P0 2D 命中判定 + P1 3D 球形/胶囊、子母弹分裂、场景阻挡、服务端预测补偿）。宿主（或联机服务端）登记 `AttackDef`（攻击形状 / 伤害池 / 标签），在放招 / 开火时 `start_attack` 创建攻击实例，每帧传入 `dt` 与全部目标的受击盒快照；GM022 负责按几何判命中、过滤阵营 / 自己 / 已死亡目标、单段去重 / 多段间隔 / 最大目标 / 首次命中停止、推进线性弹道并输出确定性的 `HitResult[]` 与事件。它不结算伤害、不控制角色动作、不做技能冷却、不做地图/寻路、不做表现与绘制（v0.2.0 支持宿主传入 blockers[] 做弹道阻挡扫掠，并支持纯数据快照与预测补偿）。

- 模块 ID：`generic:attack-hit` ｜ 编号：`GM022` ｜ 契约：`combat.hit / combat.hit.view`（IF-061 / IF-062）｜ requires：无
- 文件：
  - `standard/python/main.py` — Python 3 纯标准库核心（`--demo` 输出确定性 JSON）
  - `standard/web/gm022_attack_hit_core.js` — JS UMD 核心（浏览器 `window.GM022` / Node 同源，snake_case 与 camelCase 双入口）
  - `standard/web/index.html` — 原生 Canvas 深色演示页（`file://` 可直开，无外部 CDN / 图片 / 字体；P0 模板演示 + v0.2.0 P1 实验室五演示）
  - `tests/test_attack_hit_core.py` — 64 项 Python unittest（P0 39 + P1 25）
  - `tests/test_attack_hit_core.js` — 58 项 Node assert（P0 32 + P1 26，含 `--parity` 模式与 Python `demo_run` P0+P1 对拍）
- 接口编号说明：GM022 PRD v0.1 拟 IF-065 / IF-066 时尚未落地 GM021 实际编号；按当前 `interfaces.json` 连续编号实际落为 **IF-061 / IF-062**。
- 四层分工：**GM021** 动作帧窗口 / `frame_event` → **GM022** 几何命中 + 伤害池透传 → **GM007** `apply_damage` 伤害结算 → **GM021 / GM018** 受击 / 倒地 / 死亡表现与动画。A 携带 B 武器打 C 时，武器 B 不是独立角色：它提供 `AttackDef`，`source` 是 A（可把 `weapon_id` 放 `payload`）；只有飞行剑气 / 炮台等持续存在的攻击体才需要独立 `attack_id`。

## 最小接入（Python / JS）

```python
from main import create_attack_hit_system, create_default_attack_defs

sys_ = create_attack_hit_system()
for d in create_default_attack_defs():
    sys_.register_attack_def(d)

# 释放一次扇形近战（A 携带 B 武器打 C：source 是 A，武器信息放 payload）
res = sys_.start_attack({
    "def_id": "melee_slash_sector",
    "source": {"id": "hero", "x": 190.0, "y": 320.0, "team": "hero"},
    "position": {"x": 190.0, "y": 320.0},
    "direction_deg": 0.0,
    "active": True,
    "payload": {"weapon_id": "iron_sword"},
})
hits = sys_.tick(1 / 60, [
    {"id": "c1", "team": "enemy", "x": 242.0, "y": 295.0,
     "hurtboxes": [{"id": "body", "type": "circle", "radius": 16.0}]},
])
for h in hits:                 # HitResult：命中 + payload.damage_pool 交给 GM007
    print(h["target_id"], h["target_hurtbox_id"], h["hit_order"], h["repeat"], h["payload"])
events = sys_.drain_events()   # attack_started / attack_hit / attack_stopped / attack_ended
```

```js
const sys = GM022.create_attack_hit_system();
GM022.create_default_attack_defs().forEach(d => sys.register_attack_def(d));
const res = sys.start_attack({
  def_id: "arrow_linear",
  source: { id: "hero", x: 190, y: 320, team: "hero" },
  direction_deg: 0,
  payload: { weapon_id: "short_bow" }
});
const hits = sys.tick(1 / 60, targets);   // 合法返回 HitResult[]；非法返回 {ok:false,error}
```

推荐宿主循环：GM021 帧窗口 `frame_event`（如 `attack_swing`）或 GM006 技能释放 → `start_attack` → 每帧喂入目标受击盒快照 → `tick(dt, targets)` → 把 `HitResult[]` 透传给 GM007 `apply_damage` → `drain_events()` 同步给表现 / 音效 / 镜头；命中硬直由宿主发 GM021 `request_action("hit")`。

## 配置与 `AttackDef`

`create_attack_hit_system(config?)` 顶层字段（严格校验，未知字段默认拒绝；构造失败抛 `AttackHitError(code="invalid_config", field=...)`）：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `schema` | `gameplug.attack_hit_config/1.0` | 可选；提供时必须一致 |
| `max_attack_defs` | `128` | 已登记攻击定义上限，超出 `attack_def_limit_reached` |
| `max_attacks` | `256` | 同时活跃攻击实例上限，超出 `attack_limit_reached` |
| `max_events` | `1024` | 事件队列上限，溢出丢最旧并 `dropped_events += 1` |
| `default_hurtbox_radius` | `14.0` | 受击盒圆未给 `radius` 时的默认半径（> 0） |
| `strict_unknown_fields` | `true` | 定义 / 攻击初始化 / 位置 / 受击盒的未知字段是否拒绝 |

- **AttackDef**：`id, name?, shape, offset?, motion?, lifetime_seconds?, max_distance?, faction="opponents", exclude_source=true, max_hits_per_target=1, rehit_interval=0.0, max_targets=null, stop_on_first_hit=false, payload={}, tags[], meta{}`。
  - `shape`：`circle{radius>0}` / `rect{width>0,height>0}` / `sector{radius>0, angle_deg in (0,360]}` / `capsule{length>0, radius>0}`（胶囊总长 `length` 含两端，轴长 `length-2*radius` 不强制非负，按端点距离公式判定）。
  - `offset`：`{x, y}`，随 `direction_deg` 旋转后加到实例 `position` 得形状中心（sector 为顶点）。
  - `motion`：`attached`（宿主随角色用 `set_attack_position` 同步，默认）/ `static`（位置固定）/ `linear{speed>0}`（每 tick 沿方向 `speed*dt` 位移，`active=false` 仍移动）/ `host_driven`（宿主自行 `set_attack_position`）。
  - `lifetime_seconds`：`> 0` 或 `null`（不按时间过期）；`max_distance`：仅 `linear` 可设 `> 0` 或 `null`；缺省均为 `null`。
  - `max_hits_per_target >= 1` 整数；`max_hits_per_target > 1` 时 `rehit_interval` 必填且 `> 0`（单段时不得提供）；多段再次命中需 `elapsed - last_elapsed >= rehit_interval - EPS`；`max_targets` 为正整数或 `null`；`stop_on_first_hit=true` 优先于 `max_targets`，且与多段（`max_hits_per_target > 1`）互斥。
  - `payload` 可携带 `damage_pool{physical,magical,true}`、`weapon_id`、`skill_id` 等 JSON 对象；`tags` 为字符串数组。
- **默认 7 模板**：`create_default_attack_defs(options?)` 纯函数，**不自动注册**；`options` 支持 `only` / `exclude`（列表中的 ID 必须存在；可同时给，先只留 only 再排除 exclude）、`overrides{id:{...}}`（仅可覆盖已知模板）、`extra[]`（追加并校验）；非法选项抛 `AttackHitError("invalid_argument", ...)`。
- **AttackInit**：`attack_id?`（缺省自动 `atk_1, atk_2…`；指定重复 `attack_exists`）、`def_id`、`source{id,x,y,team?,direction_deg?}`、`position?{x,y}`（缺省用 source 坐标）、`direction_deg?`（缺省 source.direction_deg 再缺省 0）、`active?=true`、`payload?`（缺省用定义 payload 深拷贝；给定时整体覆盖）、`lifetime_seconds?`、`max_distance?`（仅 linear）。
- 运行期失败统一返回 `{ok:false, error, field?, message?}` 且**零副作用**（不消耗自动 `attack_id` / revision / 事件）；`get_attack_def` 未知返回 `null`，`remove_attack_def` 使用中返回 `attack_def_in_use`。

## 默认 7 模板

| 模板 ID | 形状 | 运动 | 寿命 / 上限 | 阵营 / 排除自己 | 命中规则 | 伤害池 / 标签 |
| --- | --- | --- | --- | --- | --- | --- |
| `melee_slash_sector` | sector R48 · 120° · offset(4,0) | attached | 0.5s | opponents / 是 | 每目标 1 击 | physical 10 · `melee`, `sector` |
| `melee_thrust_capsule` | capsule 长 70 · R14 | attached | 0.5s | opponents / 是 | 每目标 1 击 | physical 12 · `melee`, `capsule` |
| `aoe_circle` | circle R96 | static | 0.5s | opponents / 是 | 每目标 1 击 | magical 14 · `aoe`, `circle` |
| `aoe_rect` | rect 80 × 160 | static | 0.5s | opponents / 是 | 每目标 1 击 | magical 8 · `aoe`, `rect` |
| `arrow_linear` | capsule 长 16 · R5 | linear speed 420 | 2s / 360 | opponents / 是 | 每目标 1 击，max_targets 1，`stop_on_first_hit=true` | physical 8 · `projectile`, `pierce0` |
| `piercing_bolt` | circle R8 | linear speed 480 | 1.5s / 420 | opponents / 是 | 每目标 1 击，max_targets 4，不停止 | physical 9 · `projectile`, `pierce4` |
| `whirlwind_multi` | circle R56 | attached | 1.0s | opponents / 是 | 每目标最多 4 击，间隔 0.25s | physical 6 · `melee`, `multi_hit` |

## 几何与命中顺序

- 世界坐标 **x 向右、y 向下**；`direction_deg` 归一化到 `[0, 360)`，`0° = +x`，顺时针增大；坐标比较容差 `EPS = 1e-9`，**相切 / 边界重叠算命中**。
- 8 类相交：shape × hurtbox ∈ {circle, rect, sector, capsule} × {circle, rect}。sector 扇区顶点为形状中心，`angle_deg=360` 等价整圆。
- 目标快照：`{id, team?, x, y, alive?=true, hurtboxes:[{id?, type:"circle", radius?, offset_x?, offset_y?} | {id?, type:"rect", width, height, offset_x?, offset_y?}]}`。每个受击盒世界中心 = `(target.x + offset_x, target.y + offset_y)`；目标 `hurtboxes` 省略或空数组时自动补 1 个 `id="default"` 的圆（半径 `default_hurtbox_radius`，偏移 0）；目标 ID 重复 / 非法快照 `invalid_target`；`alive=false` 被跳过。
- 阵营过滤：`source.team` 与 `target.team` 均非空且相等视为同阵营；`opponents` 仅打不同阵营（team 缺失视为不同阵营），`allies` 仅打同阵营，`all` 不过滤；`exclude_source=true` 且 `target.id == source.id` 先排除。
- 候选：每个符合条件的目标取**数组顺序首个**相交受击盒；`hit_point` 统一取该受击盒世界中心；`distance` 取攻击形状中心（sector 为顶点）到受击盒中心的欧氏距离。候选按 `(distance, target_id, hurtbox_index)` 升序排序。
- 多段：`target_hit_count` 为该目标累计命中次数，`repeat = target_hit_count > 1`；`hit_order` 为本次实例累计命中序号（从 1 起）；`hit_table[target_id] = {count, last_elapsed}`。
- 停止：`stop_on_first_hit=true` 优先于 `max_targets`；`attack_stopped` 后再发 `attack_ended(stopped=true)`；`max_targets` 按**不同目标数**（`hit_targets`）判断，不按多段累计数。

## `tick`、事件与视图

- `tick(dt, targets?)`：`dt` 必须是 `[0, 60]` 有限数；非法 `invalid_dt` 返回错误且整次零副作用（仅 `tick_calls += 1 / failed_ticks += 1`）。`targets` 非法（非数组 / 元素非对象 / id 缺失或重复 / hurtbox 非法等）`invalid_target`，同样零副作用（在 `dt` 校验之后、消耗 `dt=0` 之前）。
- 顺序：校验 → `dt == 0` 返回 `[]` → 无活跃实例返回 `[]` → 系统 `revision += 1` → 按创建顺序处理每个实例：实例 `revision += 1` → `elapsed += dt` → `linear` 位移（`active=false` 仍移动）→ 若 `lifetime` 到期 / `max_distance` 达限：先发 `attack_ended(stopped=false)` 并移除，本 tick 不判定 → 若 `active` 判定候选 → 发 `attack_hit` → 若触发停止发 `attack_stopped → attack_ended(stopped=true)` 并移除。单 tick 内全部事件共享系统 `revision`。
- 多段跨 tick：`rehit_interval` 以实例 `elapsed` 差判定，AOE 新进入的目标也会命中（每目标最多 `max_hits_per_target` 次）。
- 事件信封：`{seq, type, revision, attack_id, payload}`；4 类：
  - `attack_started{attack_id, def_id, source_id, position, direction_deg, active, shape_type}`
  - `attack_hit{attack_id, def_id, source_id, target_id, target_hurtbox_id, hit_order, target_hit_count, repeat, hit_point, distance, elapsed}`
  - `attack_stopped{attack_id, def_id, source_id, reason:"first_hit"|"max_targets", hit_targets_count, total_hits}`
  - `attack_ended{attack_id, def_id, source_id, reason, stopped, elapsed, traveled, hit_targets_count, total_hits}`
- `HitResult`：`{attack_id, def_id, source_id, target_id, target_hurtbox_id, hit_order, target_hit_count, repeat, hit_point{x,y}, distance, elapsed, tags[], payload, revision}`；JS 附 camel 别名（`attackId, defId, sourceId, targetId, targetHurtboxId, hitOrder, targetHitCount, hitPoint`）。
- 只读视图：`get_attack_view(id)` / `list_attacks()` 返回 `AttackView{schema, attack_id, def_id, source, position, direction_deg, active, shape, offset, motion, elapsed, lifetime_seconds, max_distance, traveled, hit_table, hit_targets, total_hits, payload, tags, revision}`；`get_view()` 返回 `{schema, module_id, version, revision, attacks[], summary}`；`get_summary()` 返回 `attack_defs, active_attacks, attack_count, attacks_started, hits_total, attacks_stopped, attacks_ended, total_events, pending_events, dropped_events, revision, tick_calls, failed_ticks` 等。全部输入输出深拷贝隔离。
- `query_hits(dt, targets?)` 纯查询：不修改实例 `elapsed / 位移 / hit_table / revision / 计数 / 事件`，使用当前时刻 + 传入 `dt` 评估，返回 `HitResult[]`（含当前 `attack_id`、`def_id` 等）。
- 控制：`set_attack_active(id, active)`（同值幂等，不重置 `elapsed / hit_table / position`，不产生位移/事件，revision 仅在变化时 +1）；`set_attack_position(id, {x, y, direction_deg?})`（同值幂等；`attached` / `host_driven` 用；不自动同步 `source.x/y`）；`end_attack(id, reason)` / `end_attacks_by_source(source_id, reason)` 发 `attack_ended`；`reset_runtime()` 清活跃实例 / 事件 / 计数 / revision 保留已登记定义；`reset()` 全清。
- 14 个失败码：`invalid_config / invalid_attack_def / duplicate_attack_def / unknown_attack_def / attack_def_in_use / attack_def_limit_reached / invalid_attack / attack_exists / unknown_attack / attack_limit_reached / invalid_position / invalid_argument / invalid_dt / invalid_target`。

## P1 能力（v0.2.0）

P1 在 P0 基础上新增四项完整能力，Python 与 JS 双核同口径，全部有单测与 `demo_run` 场景：

- **3D 球形 / 胶囊**：`shape.type` 新增 `sphere{radius}` / `capsule3d{length,radius}`，目标受击盒新增 `sphere{offset_x,offset_y,offset_z,radius}` / `capsule3d{offset_x,offset_y,offset_z,length,radius}`（竖直沿 Z）。攻击支持 `elevation_deg`（-90..90 俯仰），方向向量 `dir3D=(cos e·cos y, cos e·sin y, sin e)`，`capsule3d` 中轴 = 中心 ± `length/2·dir3D`。命中结果 `hit_point` 带 `x/y/z`，事件与 HitResult 带 `dimension="3d"`；2D 与 3D 受击盒维度隔离，implicit 默认受击盒在 3D 下为同半径默认球（id `default`）。
- **子母弹分裂 `split`**：`AttackDef.split = {trigger: "on_hit"|"on_stop"|"on_end", spawn_at: "attack"|"hit_point", inherit_payload, children: [{def_id, angle_deg, offset_x?, offset_y?}]}`，`children` 1..8 枚，子 def 在 `start_attack` 时校验存在；`on_hit` 在父命中后、父 stopped/ended 前生成，`on_stop` 在父 ended 后生成，`on_end` 只在自然 `lifetime_seconds/max_distance` 结束时生成；分裂深度受 `max_split_depth=2` 限制；发 `attack_split{parent_attack_id, trigger, child_attack_ids, child_def_ids, position, direction_deg, split_depth}`，统计 `split_children_spawned`。
- **场景阻挡 `blockers[]`**：`tick(dt, targets, blockers)` 新增 `blockers[]`，支持 `rect{id,x,y,width,height}` / `circle{id,x,y,radius}` / `segment{id,x1,y1,x2,y2}`。只对 `linear` 弹道做 XY 扫掠求交；碰撞 pad：`circle/sphere/capsule/capsule3d` 取 `radius`，其余 0；最多 40 次二分求首次接触。被挡后本 tick 已判定的命中仍生效，随后发 `attack_stopped(reason="blocked", blocker_id)` 与 `attack_ended(reason="blocked", stopped=true, blocker_id)`，统计 `blocked_stops`；非法 `blockers` 返回 `invalid_blocker` 且零副作用；`active=false` 的 linear 仍可被阻挡终止。
- **快照与预测补偿**：`export_snapshot()` 返回 `gameplug.attack_hit_snapshot/1.0` 纯数据（`schema/version/revision/attack_defs/attacks/counters` 等）；`import_snapshot(snapshot)` 严格校验后原子替换，失败 `invalid_snapshot + field` 零副作用，成功清空事件队列并重置事件序号；`reconcile_prediction(server_snapshot, frames, options)` 先整体预校验 `frames`（键仅 `dt/targets/blockers`）再原子执行：导入权威快照 → 逐帧重放 → 返回 `{ok, server_revision, frames_replayed, revision, hits, replay_events, attacks}`，统计 `reconciles_total / replay_frames_total`；`options.collect_events=true` 时附带重放事件克隆。

失败码由 P0 的 14 个扩展为 **16 个**：新增 `invalid_blocker`、`invalid_snapshot`。事件由 4 类扩展为 **5 类**：新增 `attack_split`。配置新增 `max_split_depth`（默认 2）。

## 演示页与跨模块适配

`standard/web/index.html` 原生 Canvas 深色演示页（v0.2.0），`file://` 直开、只引用同目录 `gm022_attack_hit_core.js`、无外部资源；**演示页只调用核心接口并读取视图，不另写几何判定逻辑**。

- P0 区（保留全量回归）：7 个模板按钮 + 键盘 `1–7`，`Space` 释放、`A` 开关 active、`W` GM021 窗口驱动、`S` GM006 技能与冷却、`P` 暂停、`R` 重置、拖拽目标、点击瞄准；核心摘要面板 16 格（新增 `split_children_spawned / blocked_stops / reconciles_total / replay_frames_total`）。
- v0.2.0「P1 实验室」：独立核心实例 `p1Sys`，5 个真实演示按钮 + 重置按钮 + 指标 4 格 + 详情 + P1 日志：
  - `① 3D 球形`：侧视（X–Z 投影）发射 `sphere R16`，命中 3D 球受击盒与竖直 `capsule3d` 受击盒，低处 / 高处目标 miss，`hit_point.z` 保留。
  - `② 3D 胶囊俯仰`：`capsule3d` + `elevation=-14°` 斜向弹道，命中不同 z 高度目标，高处 miss 目标不命中。
  - `③ 子母弹分裂`：母弹 `on_hit / hit_point` 触发 3 枚扇形子弹，继承母弹伤害 8，日志含 `attack_split children=[atk_1,atk_2,atk_3] depth=1`。
  - `④ 场景阻挡`：箭矢命中墙前目标后被 `wall_center` 矩形阻挡截停，墙后目标 HP 不变，原因 `blocked`。
  - `⑤ 预测回滚重放`：权威快照 rev=4（x≈210）覆盖本地旧预测 rev=3，重放 3 帧 → rev=7，命中 `recon_target` 1 次；时间线展示 本地预测 → 权威快照 → 回滚后。
- 探针：`window.__gm022Demo`（P0，原有 `state / cast / step / freeze / setDirection / moveTarget / toggleActive / toggleWindowMode / skillCast / reset / logs / targetClientPoint`）；新增 `window.__gm022P1Demo`（`run(kind) / state() / step() / summary() / logs() / reset()`，`kind ∈ sphere3d | capsule3d | split | blocked | reconcile`）。
- 适配参考（不修改其他模块内部）：GM021 动作帧窗口驱动 `start_attack(active:false) → set_attack_active(true) → end_attack("window_closed")`；GM006 技能带 `payload.skill_id` 调 `start_attack`；GM007 `apply_damage` 读 `HitResult.payload.damage_pool`；GM008 / 物理层提供墙体 `blockers[]`（GM022 只做扫掠，不维护地图）；联机服务端用 `export_snapshot / import_snapshot / reconcile_prediction` 做预测补偿；A 携带 B 武器打 C 仍为 `source=A + payload.weapon_id=B`。
- 页面布局：桌面双栏，≤980px 单列，390px 移动端单列无横向溢出；P1 画布标签、命中标记、计时线与 toast 均做过目检修正（切换演示清空旧 toast，命中间距堆叠，阻挡/回滚标注避让）。

## 边界

- 不计算伤害 / 暴击 / 闪避 / 护盾 / 击退（归 GM007 / GM004 / GM005）；不控制角色动作、移动、输入（归 GM021 / 宿主）；不做技能冷却 / 资源 / 技能效果（归 GM006 / GM013）；不做动画帧 / 受击表现 / 音效 / 镜头（归 GM018 / 宿主）；不做持久化 / 联机传输 / 真实时钟 / 随机数。
- 地图、地形、寻路、视线遮挡仍归 GM008 / 物理层：v0.2.0 的 `blockers[]` 只对宿主传入的 rect/circle/segment 做线性弹道 XY 扫掠，不维护地图、不做 A* / 导航网格 / 扇形视线遮挡，也不做大规模阻挡空间索引。
- `attached` 不自动跟随角色：宿主在角色移动后调用 `set_attack_position`，或每次新的近战动作重新 `start_attack`。
- 3D 仅覆盖球形 / 胶囊命中几何与 3D 受击盒，不做 3D 刚体物理 / 骨骼 / 网格三角面碰撞；无追踪弹 / 抛物线 / 反弹 / 持续伤害光环周期（除 `rehit_interval`）。
- 快照 `export_snapshot / import_snapshot / reconcile_prediction` 只做内存纯数据往返与本地帧重放，不做网络协议 / 延迟抖动模拟 / 服务端进程。
- 子母弹 `children` 上限 8、分裂深度上限 2；事件队列默认 1024；失败统一零副作用（`invalid_blocker` / `invalid_snapshot` 不改变实例、计数与事件）。

## 验收记录

- Python unittest：64/64 通过（P0 39 + P1 25）；`python main.py --demo` 可用（P0 7 场景 + `p1_scenarios` 五场景 `3d_sphere / 3d_capsule / split / blocked / reconcile` 及 summary）。
- Node：58 passed / 0 failed；`node tests/test_attack_hit_core.js` 内置 `--parity` 与 Python `demo_run` P0+P1 对拍一致（容差 1e-9）。
- 无头 Edge（P0 历史基线）：冒烟 30/30、完整交互 98/98、窄屏 17/17（合计 145/145），0 控制台报错。
- 真实 CDP 浏览器（Edge 无头 + 本地 HTTP + 实时 rAF + 真实鼠标点击 + 状态等待截图）：
  - P1 验收 19/19 通过，0 JS 异常 / 0 控制台 error；20 张截图目检（P1 桌面初始、3D 球形命中/完成、3D 胶囊命中/完成、子母弹分裂/散开/完成、场景阻挡命中/截停/完成、预测回滚前/后/完成、重置、390×844 移动端初始/3D/分裂/回滚 + P0 圆 AOE 回归）。目检后修掉旧 toast 残留、标签重叠、阻挡提示压字、回滚时间线被 toast 遮挡等问题并重跑通过。
  - P0 全量回归 42/42 通过，33 张截图，0 JS 异常 / 0 error（7 模板、圆/矩形/胶囊/扇形/箭矢/穿透/旋风多段、GM021 窗口、GM006 技能冷却、暂停/恢复/重置、390 移动端）。
- 平台门禁：`ModulePackageManager.validate_manifest` → `errors=[]`（`generic:attack-hit` v0.2.0，7 files）；`validate_generic_modules.py` 通过；`validate_modules.py` 通过；平台目录 `generic:GM022` 可发现、只读可拼装；`AssemblyManager.plan / graph_plan`（配方 `gm022-attack-hit.json`）valid=true、errors=0、warnings=0；接口 IF-061 / IF-062 保持登记。
- 验收截图：`.\导出包\测试\GM022验收截图\`（P1 20 张 `gm022_p1_01..20_*.png`；P0 33 张 `gm022_cdp_*.png`）；验收报告见同目录 `GM022_v0.2.0_验收报告.md`。
