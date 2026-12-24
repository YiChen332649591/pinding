# GM020 怪物感知与行为（巡逻、警戒、主动被动、追击与脱战通用模板）v0.3.0

2D / 2.5D 游戏共用的「怪物感知与行为决策」纯数据内核。宿主登记怪物档案（`EnemyProfile`）并创建实例（`EnemyBehavior`），每帧把 `dt` 与目标快照（玩家 / 其他单位）传入 `tick`；GM020 负责巡逻路线、警戒发现、主动 / 被动差异、反应延迟、追击与丢失宽限、脱战 leash、受击挑衅、强制目标、回家与恢复巡逻，输出确定的决策对象（`mode / move_goal / speed_kind / reason / path / ...`）与 15 类事件。v0.2.0 落地 P1 子集：**视锥视野（FOV）+ 朝向 + LOS 遮挡槽、仇恨表、群体呼叫**；v0.3.0 补齐 P1：**听觉与潜行、`investigate / search`、目标优先级槽、Boss 阶段 `set_profile`、快照导入导出、`patrol_waypoint_reached`、寻路槽 `set_path_provider`**，P0 默认行为与接口保持向后兼容。**它只发移动意图、不移动任何角色，不算伤害、不做真实寻路 / 碰撞 / 动画 / 渲染 / 真实时钟 / 持久化。**

- 模块 ID：`generic:enemy-behavior` ｜ 编号：`GM020` ｜ 接口：`enemy.behavior / enemy.behavior.view`（IF-063 / IF-064）｜ requires：无
- 文件（7 个）：
  - `standard/python/main.py` — Python 3 纯标准库核心（`--demo` 输出确定性 JSON）
  - `standard/web/gm020_enemy_behavior_core.js` — JS UMD 核心（浏览器 `window.GM020` / Node 同源，snake_case 与 camelCase 方法别名）
  - `standard/web/index.html` — 原生 Canvas 深色演示页（`file://` 可直开，只引用同目录核心，无外部 CDN / 图片 / 字体）
  - `tests/test_enemy_behavior_core.py` — 71 项 Python unittest
  - `tests/test_enemy_behavior_core.js` — 70 项 Node assert（含 Python `demo_run` 对拍）
- 跨模块分工：**宿主**负责移动玩家 / 怪物、碰撞与场景约束，并按决策移动怪物后回写 `set_position`；**GM005 敌人角色**保存位置与存活并调用 `mark_dead`；**GM021 动作状态机**按 `decision.mode / speed_kind / in_attack_range` 播放 idle / walk / run / attack 动画；**GM022 攻击判定**在 `in_attack_range=true` 时打开攻击窗口做几何命中；**GM007 伤害结算**在玩家打中怪物后把伤害结果回调 `on_damaged(id, attacker, amount)` 处理挑衅与仇恨；**GM006 技能系统**可用 `force_target` 强制指定目标。GM020 自身不实现这些模块的内部逻辑。

## 最小接入（Python / JS）

```python
from main import create_enemy_behavior_system, create_default_profiles

sys_ = create_enemy_behavior_system()
for p in create_default_profiles():
    sys_.register_profile(p)

sys_.create_behavior({"id": "sk1", "profile_id": "skeleton_active",
                      "home": {"x": 480.0, "y": 340.0}})

# 每帧：GM020 只做决策
d = sys_.tick("sk1", 1 / 60, [
    {"id": "player", "x": 560.0, "y": 300.0, "team": "hero", "alive": True},
])
# 宿主按模式走：
#   patrol/patrol_move    → 巡逻速度走向 d["move_goal"]
#   chase + chase_target  → 追击速度走向 d["move_goal"]（d["target_id"] 为目标）
#   chase + in_attack_range → 停下，交给 GM021 / GM022 处理攻击表现与命中
#   return + return_home  → 回家速度走回 d["move_goal"]
if d.get("move_goal"):
    nx, ny = d["move_goal"]["x"], d["move_goal"]["y"]   # 宿主实际会做碰撞 / 限位
    sys_.set_position("sk1", {"x": nx, "y": ny})        # 回写位置（+revision，不发事件）

for ev in sys_.drain_events():   # state_changed / alerted / target_acquired / ...
    print(ev["type"], ev["behavior_id"], ev["payload"])
```

```js
const sys = GM020.create_enemy_behavior_system();
GM020.create_default_profiles().forEach(p => sys.register_profile(p));
sys.create_behavior({ id: "bat1", profile_id: "cave_bat_passive", home: { x: 120, y: 120 } });
const d = sys.tick("bat1", 1 / 60, targets);   // 合法返回 Decision；非法返回 {ok:false,error}
sys.set_position("bat1", { x: 130, y: 120 });  // 或 sys.setPosition(...)
const evs = sys.drain_events();
```

推荐宿主循环：输入 / 物理移动 → 为每个实例 `tick(id, dt, targets)` → 用返回决策驱动宿主移动（或攻击窗口）→ `set_position` 回写移动后的位置 → `drain_events()` 给表现 / 动作状态机 / 日志。**不要跳过 `set_position` 又期望警戒圈 / 脱战判断跟着动**——所有半径都以核心内最新 `position` 为准。

## P1 接入（视锥 / 仇恨表 / 群体呼叫）

```python
sys_.set_los_provider(lambda a, b: not wall_blocks(a, b))   # 宿主提供视线判断：True=可见
sys_.register_profile({
    "id": "seer", "initiative": "active", "team": "monster",
    "alert_radius": 190.0, "chase_radius": 280.0, "attack_range": 36.0,
    "perception": {"shape": "cone", "fov_degrees": 90.0, "requires_los": True},
    "threat_table": {"enabled": True, "decay_per_second": 0.5, "switch_ratio": 1.2, "max_entries": 8},
    "social_aggro": {"enabled": True, "radius": 170.0},
})
sys_.create_behavior({"id": "m1", "profile_id": "seer",
                      "home": {"x": 600.0, "y": 120.0}, "facing": {"x": 0.0, "y": 1.0}})
sys_.set_facing("m1", {"x": -1.0, "y": 0.0})       # 改朝向（非零向量，自动归一化）
sys_.add_threat("m1", "player", 5.0, "hit")         # 手动威胁值
sys_.on_damaged("m1", player_snapshot, 12.0)       # 受击；threat_table 开启时自动累计仇恨
table = sys_.get_threat_table("m1")                 # [{target_id, threat}] 按 (-threat, target_id) 排序
```

- **感知 `perception`**：`shape` 为 `circle`（默认，360°）或 `cone`（扇形，默认 `fov_degrees=120`，范围 `0 < fov <= 360`）；`requires_los` 默认 `false`，开启后对每个候选调用 `set_los_provider(provider)` 注入的 `provider(from{x,y}, to{x,y})`，假值 / 异常 / 未提供均视为遮挡。FOV 只作用于 idle / patrol / alert 的候选发现与保持；进入 chase 后不会因为朝向背对而丢目标。
- **朝向 `facing`**：`create_behavior` 可传初始 `facing`（非零向量，默认 `(1,0)` 向右）；`set_facing(id, raw)` 运行期修改，非法返回 `invalid_facing`；视图新增 `facing`。
- **仇恨表 `threat_table`**：默认 `{enabled:false, decay_per_second:0.0, switch_ratio:1.2, max_entries:16}`；`switch_ratio >= 1.0`、`max_entries` 1..256。`add_threat(id, target_id, amount=1.0, reason="manual")` 增/建条目（关闭返回 `applied=false, reason="threat_disabled"`，满表 `reason="threat_table_full"`，非法 `invalid_threat`），发 `threat_changed`。`on_damaged` 的 `amount` 可选（负数/非数 `invalid_threat`，默认 1.0）在 `provoke_on_damage` 启用且未超 leash 时累计仇恨；`force_target` 自动加 1.0（reason `"forced"`）。`tick(dt)` 按 `decay_per_second * dt` 衰减，≤ EPS 删除；`chase` 开始时按排序表选有效候选（排除自身 / 死亡 / 同队 / 超出 `chase_radius`），当 `v > cur + EPS` 且 `v + EPS >= cur * switch_ratio` 才切换目标并发 `target_acquired{reason:"threat", previous_target_id}`，等值不切防抖。脱战 / `clear_target` / `mark_dead` 清空仇恨表。
- **群体呼叫 `social_aggro`**：默认 `{enabled:false, radius:0}`，开启时 `radius > 0`。处于 chase 的实例在 tick 决策后 / `on_damaged` / `force_target` 时，若尚未为当前目标呼叫过，则遍历同队、存活、非自身、距离 ≤ radius 的实例：已追同一目标者只记入 helpers，其余被置为 chase、锁定目标、同步 `last_known_position`，各发 `state_changed(reason:"called_for_help") / alerted(will_engage:true) / target_acquired(reason:"called_for_help")`（带 `caller_id`）；呼叫者追加 `call_for_help{caller_id, target_id, radius, helpers[]}`。`help_called_for` 避免同目标重复呼叫，新目标 / 失去目标 / 清空后复位；`team=null` 不呼叫任何同伴。
- **视图新增**：`BehaviorView` 增加 `facing`、`threat_table`（排序后的 `[{target_id, threat}]`）；决策对象字段不变。v0.2.0 阶段事件 10 类（新增 `threat_changed / call_for_help`）、失败码 17 个（新增 `invalid_facing / invalid_los_provider / invalid_threat`）；v0.3.0 扩展后总计 15 类事件 / 21 个失败码 / 8 个状态（见下节）。`reset()` 清空 LOS provider，`reset_runtime()` 保留。

## v0.3.0 完整 P1 接入（听觉 / 搜索 / 选择器 / Boss 阶段 / 快照 / 路点 / 寻路槽）

```python
# 听觉与潜行：有效听觉半径 = hearing_radius * noise_level / (1 + stealth)
sys_.register_profile({
    "id": "listener", "initiative": "active", "alert_radius": 90.0, "chase_radius": 260.0,
    "perception": {"shape": "circle", "requires_los": False, "hearing_radius": 190.0},
    "search": {"enabled": True, "duration": 2.5},
})
sys_.tick("listen1", 0.1, [{"id": "noise", "x": 90, "y": 150, "team": "hero",
                            "noise_level": 2.0, "stealth": 0.0}])
# → noise_heard → investigate（前往声源）→ search 2.5s → search_finished → return

sys_.set_target_selector("sel1", {"mode": "lowest_hp"})             # nearest / lowest_hp / highest_threat / tag_priority
sys_.set_target_selector("sel1", {"mode": "tag_priority", "tag_order": ["healer", "dummy", "boss", "player"]})
sys_.set_target_selector("sel1", None)                               # 清除运行期覆盖，回到档案默认
sys_.set_profile("boss1", "boss_phase2", {"phase_tag": "phase2_enraged"})  # Boss 阶段切换，保留位置 / id
snap = sys_.export_snapshot()                                         # 纯数据 dict（schema=gameplug.enemy_behavior_snapshot/1.0）
sys_.import_snapshot(snap)                                           # 全量替换，严格校验，失败 invalid_snapshot + field
sys_.set_path_provider(lambda bid, pos, goal: [{"x": pos["x"], "y": pos["y"]}, goal])  # 宿主寻路槽 → decision.path
```

- **听觉与潜行**：`perception.hearing_radius >= 0`（默认 `0`）；目标快照新增 `stealth >= 0`（默认 0）、`noise_level >= 0`（默认 0）、`tags`（字符串数组）、`priority`（有限数）、`hp`（`>= 0` 或 `null`）；非法一律 `invalid_target`。有效听觉半径 = `hearing_radius * noise_level / (1 + stealth)`（noise_level=0 听到距离为 0）；只响应非己方、存活、非自身且 `dist(position, target) <= effective_range + EPS` 的噪音，**忽略 FOV 与 LOS**；发 `noise_heard{target_id, position, distance, noise_level, stealth, effective_range}` → `state_changed(..., reason="noise_heard")` → `investigate`，`mode="investigate"`、`reason="investigate_noise"`、`move_goal=声源坐标`、`speed_kind="patrol"`；已在 `arrive_epsilon` 内直接进 `search`（`search.enabled=true`）；`investigate` 中再次听到噪音会更新声源；被动怪同样响应噪音，听到后看到可见目标再按主动 / 被动规则转 `alert / chase / noticed`。
- **`investigate` / `search`**：`search:{enabled:false, duration:2.0}`；到达声源且 `enabled=true` → `search_started{position, duration}` → `state_changed(investigate→search, reason="search_started")`，`mode="search"`、`reason="searching"`、`move_goal=null`，`timers.search_remaining` 到期发 `search_finished{position, duration}` → `state_changed(search→return, reason="search_timeout")` → `return_started{reason:"search_timeout"}`；`search.enabled=false` 到达后直接 `return`；`search` 中看到可见目标按主动 / 被动 / 仇恨 / 群体呼叫规则处理，再次听到噪音会更新声源并重置计时。**追击失联**：`out_of_chase_range` / `target_missing` 且 `search.enabled=true` 且存在 `last_known_position` 时，先 `target_lost`，再转 `investigate`（`reason="search_last_known"`）或直接 `search`；`out_of_leash / target_dead / clear_target` 仍直接 `return`。
- **目标优先级槽 `target_selector`**：档案字段 `{mode: "nearest" | "lowest_hp" | "highest_threat" | "tag_priority", tag_order: []}`，`mode` 可用字符串简写；`tag_priority` 要求非空 `tag_order`（非空字符串数组）。运行期 `set_target_selector(behavior_id, selector)` 覆盖当前实例（`None` 清除；非法 `invalid_selector`，未知 `unknown_behavior`，死亡 `behavior_dead`）。排序键：`nearest` 距离、id；`lowest_hp` 有 `hp` 优先、`hp` 低、距离、id（无 hp 排最后）；`highest_threat` 仇恨表值高、距离、id；`tag_priority` 在 `tag_order` 中靠前的 tag 优先、`-priority`、距离、id。视图新增 `target_selector`。
- **Boss 阶段 `set_profile(behavior_id, profile_id, options=None)`**：`options` 仅允许 `phase_tag`（非空字符串或 `None`；类型非法 `invalid_phase_tag`；未知 option `invalid_profile`）；未知档案 `unknown_profile`、死亡 `behavior_dead`。成功保留 `id / home / position / facing / meta / revision / tick_count`，按新档案重置状态 / 目标 / 仇恨 / 计时器 / 巡逻进度、清空 `selector_override`；`options.phase_tag` 省略或为 `None` 时回落到新档案自身的 `phase_tag`；发 `profile_switched{from_profile_id, to_profile_id, phase_tag, from_state, to_state}`，状态变化时再发 `state_changed(reason="profile_switched")`；视图新增 `phase_tag`。
- **快照 `export_snapshot(behavior_id=None)` / `import_snapshot(snapshot)`**：导出 `{schema:"gameplug.enemy_behavior_snapshot/1.0", version, revision, profiles[], behaviors[]}` 纯数据（指定 id 只导出该实例但带全部 profiles；未知 id `unknown_behavior`）；导入严格校验 schema / 顶层字段 / profiles 重新归一化与去重 / 每个 behavior 必须且只能含 27 个 `SNAPSHOT_BEHAVIOR_KEYS` / 类型与引用 / 数量上限，失败统一 `invalid_snapshot` + `field` 零副作用；成功替换全部 profiles 与 behaviors、清空事件与计数器、保留 `_los_provider` 与 `_path_provider`，返回 `{ok, profile_count, behavior_count, revision}`。
- **巡逻路点 `patrol_waypoint_reached`**：route 巡逻首次到达当前路点时发 `{index, goal, mode:"route", wait_seconds}`；实例 `patrol_reached` 去重（单点 route 只发一次）；推进下一路点 / 离开巡逻 / `alert` / `chase` / `return` / `dead` / `set_profile` 时复位。
- **寻路槽 `set_path_provider(provider)`**：`provider(behavior_id, position, goal)` 可调用或 `None/null`，否则 `invalid_path_provider`；`_compute_path` 调用失败 / 非数组返回 `[]`，只保留 `{x,y}` 有限的点（最多 512）；`decision.path` 为只读路径点数组（无 provider 或 `move_goal=null` 时为 `null`）；`reset()` 清空，`reset_runtime()` 保留。
- **扩展后的状态 / 事件 / 失败码**：状态 8 个（新增 `investigate / search`）；事件 15 类（新增 `noise_heard / search_started / search_finished / patrol_waypoint_reached / profile_switched`）；失败码 21 个（新增 `invalid_selector / invalid_snapshot / invalid_phase_tag / invalid_path_provider`）；决策对象新增 `path`，视图新增 `target_selector / phase_tag / timers.search_remaining`。

## 配置、档案与巡逻

`create_enemy_behavior_system(config?)` 顶层字段严格校验（未知字段默认拒绝）；构造失败抛 `EnemyBehaviorError(code="invalid_config", field=...)`：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `schema` | `gameplug.enemy_behavior_config/1.0` | 可选；提供时必须一致 |
| `max_profiles` | `64` | 已登记档案上限，超出 `profile_limit_reached` |
| `max_behaviors` | `512` | 同时存在行为实例上限，超出 `behavior_limit_reached` |
| `max_events` | `512` | 事件队列上限，满了丢最旧并 `dropped_events += 1` |
| `arrive_epsilon` | `2.0` | 巡逻到点 / 回到 home 的判定容差（`> 0`） |
| `strict_unknown_fields` | `true` | 档案 / 巡逻 / 行为初始化 / 位置是否拒绝未知字段 |

运行期失败统一返回 `{ok:false, error, field?, message?}`，**零副作用**（不改实例状态 / 位置 / revision / 事件，仅在 `tick` 失败时累加 `tick_calls / failed_ticks` 诊断计数）。21 个失败码：`invalid_config / invalid_profile / duplicate_profile / unknown_profile / profile_limit_reached / invalid_behavior / behavior_exists / unknown_behavior / invalid_position / invalid_target / invalid_dt / behavior_dead / invalid_legacy_definition / behavior_limit_reached / invalid_facing / invalid_los_provider / invalid_threat / invalid_selector / invalid_snapshot / invalid_phase_tag / invalid_path_provider`。

**EnemyProfile**（`register_profile(raw)`；成功后深拷贝隔离）：

| 字段 | 规则 / 默认 | 说明 |
| --- | --- | --- |
| `id` | 非空字符串且唯一 | 重复 `duplicate_profile` |
| `name` | 可选字符串，默认同 `id` | 展示名 |
| `initiative` | `active` / `passive`，必填 | 主动怪可凭视野进入追击；被动怪只告警，不会凭视野追 |
| `alert_radius` | `> 0` | 警戒 / 发现半径（以怪物当前位置为圆心） |
| `chase_radius` | 缺省 `1.5 * alert_radius`，且 `>= alert_radius` | 追击 / 丢失判定半径 |
| `leash_radius` | `null` 或 `>= alert_radius` | 脱战半径（以 `home` 为圆心）；`null` 不限制 |
| `attack_range` | `null` 或 `> 0` | 仅用于输出 `in_attack_range` 提示，不做命中 |
| `alert_delay` | `>= 0`，默认 `0` | 警戒到锁定追击的反应时间（主动）；被动为单次提醒冷却窗口 |
| `forget_delay` | `>= 0`，默认 `0` | 目标超出 `chase_radius` 后的丢失宽限时间 |
| `provoke_on_damage` | 布尔，默认 `true` | 受击是否挑衅；木桩等可设 `false` |
| `team` | `null` 或字符串；空串归一为 `null` | 同 team 且均非空的目标不会被感知 / 追击 |
| `patrol` | 对象，缺省 `{mode:"none"}` | 巡逻配置（见下） |
| `perception` | 缺省 `{shape:"circle", fov_degrees:360.0, requires_los:false, hearing_radius:0.0}` | 视锥 / 360° 视野、LOS 开关与听觉半径 `hearing_radius >= 0`（v0.3.0） |
| `threat_table` | 缺省 `{enabled:false, decay_per_second:0.0, switch_ratio:1.2, max_entries:16}` | 仇恨表开关与参数 |
| `social_aggro` | 缺省 `{enabled:false, radius:0.0}` | 群体呼叫开关与半径 |
| `search` | 缺省 `{enabled:false, duration:2.0}` | v0.3.0 `investigate` 到达后是否进入 `search` 及搜索时长（`> 0`） |
| `target_selector` | 缺省 `{mode:"nearest", tag_order:[]}` | v0.3.0 目标优先级槽；`mode` 可写字符串简写，`tag_priority` 要求非空 `tag_order` |
| `phase_tag` | 缺省 `null`；`null` 或非空字符串 | v0.3.0 Boss 阶段标记，随视图输出，可由 `set_profile` 覆盖 |
| `tags` | 字符串数组，默认 `[]` | 元信息，不参与行为判定 |
| `meta` | 对象，默认 `{}` | 宿主数据，原样深拷贝透传 |

**巡逻 `patrol`**：

- `mode`：`none`（原地待机）/ `radius`（围绕 `home` 半径巡逻，`radius > 0`）/ `route`（沿路径点巡逻，`route` 非空且最多 256 个点）。
- `radius` 模式不得给非空 `route`；`route` 模式 `radius` 必须为 0 / 省略；`start_index` 默认 `0`，非 `route` 模式必须为 `0`。
- 路径点 `{x, y, wait_seconds?}`，`wait_seconds >= 0`，缺省继承全局 `wait_seconds`（默认 `0`）。`loop`：`pingpong`（默认，到端点反向）或 `loop`（循环回起点）。

**行为初始化 `create_behavior(init)`**：严格字段 `id, profile_id, home, position?, facing?, meta?`；`home` / `position` 仅 `{x, y}` 有限数；`facing` 为非零二维向量并自动归一化（默认 `(1,0)`，非法 `invalid_facing`）；`id` 重复 `behavior_exists`；`profile_id` 不存在 `unknown_profile`；未知字段 `invalid_behavior`。初始状态：`patrol.mode != none` → `patrol`（radius 初始目标 `(home.x + radius, home.y)`；route 初始目标 `route[start_index]`，`dir=1`），否则 `idle`。

**4 个默认档案**（`create_default_profiles()` 纯函数，返回深拷贝，不自动注册；P1 新字段取默认值，P0 行为完全一致）：

| 档案 ID | 定位 | alert / chase / leash / attack | alert_delay / forget_delay | 挑衅 / team | 巡逻 |
| --- | --- | --- | --- | --- | --- |
| `skeleton_active` | 主动骷髅 | 220 / 380 / null / 46 | 0.35 / 1.2 | true / `monster` | radius 90，wait 1.5 |
| `skeleton_elite_active` | 主动精英骷髅 | 240 / 460 / 420 / 54 | 0.4 / 1.5 | true / `monster` | radius 90，wait 1.2 |
| `cave_bat_passive` | 被动洞穴蝙蝠 | 160 / 280 / 260 / 34 | 0.6 / 2.0 | true / `monster` | route pingpong（默认）4 点 `(120,120),(280,120),(280,224),(120,224)`，每点 wait 0.8 |
| `training_dummy_static` | 被动训练木桩 | 80 / 120 / null / null | 0 / 0 | false / null | none（idle） |

## 状态与规则

状态集合：`idle / alert / patrol / investigate / search / chase / return / dead`。所有距离与计时输出四舍五入到 6 位小数；坐标比较使用 `EPS = 1e-9`。目标快照校验：`id` 非空且不重复、`x / y` 有限数、`alive` 布尔默认 `true`、`team` 为 `null` 或字符串（空串归一为 `null`）、`meta` 对象、`stealth >= 0`（默认 0）、`noise_level >= 0`（默认 0）、`tags` 字符串数组、`priority` 有限数、`hp` 为 `null` 或 `>= 0` 有限数，非法字段值 `invalid_target`；`targets` 必须为数组。视野候选跳过 `alive=false`、`id == behavior.id`、同非空 `team` 的目标；取距离 `<= alert_radius + EPS` 且通过 FOV / LOS 判定者，再由有效目标优先级槽（默认 `nearest`：距离、`target.id` 升序）选出目标；听觉候选同理但只按有效听觉半径，不看 FOV / LOS。`investigate` / `search` 状态规则见上文 v0.3.0 接入节。

- **主动怪发现**：在 base（idle/patrol）发现候选 → `state_changed(old→alert, reason="alerted")` + `alerted{target_id, distance, will_engage:true}`；当帧不扣 `alert_delay`（`alert_remaining = alert_delay`），决策为 `alert / alert_waiting`。之后处于 alert 的每个 tick 才扣 `dt`；到期锁定 chase → `state_changed(alert→chase, reason="sighted")` + `target_acquired{target_id, distance, reason:"sighted"}`。`alert_delay <= EPS` 时同帧连续完成 alert → chase。alert 中每帧重新选最近候选：候选切换则重置 `alert_remaining` 并再发 `alerted(will_engage:true)`，同帧再扣当前 `dt`；候选不存在则回到原 base（保留巡逻进度）并 `state_changed(alert→base, reason="alert_lost")`。进入 chase 后若配置 `threat_table.enabled`，自动发起 `_auto_help` 群体呼叫。
- **被动怪发现**：`alert_delay > 0` 且为新候选（`noticed_target_id` 不同）→ `state_changed(old→alert, reason="alerted")` + `alerted{will_engage:false}`，决策 `alert / alert_waiting`（`move_goal=null`，不移动、不锁定目标）；超时后 `state_changed(alert→base, reason="alert_timeout")`，保留 `noticed_target_id`，玩家未离开 `alert_radius` 前不重复提醒 / 不重复进入 alert。`alert_delay=0` 时仅发一次 `alerted(will_engage:false)`，留在 base 原巡逻 / 待机决策。被动怪永远不凭视野进入 chase，只能由 `on_damaged` / `force_target` 进入。
- **追击**：按优先级判定：① 目标 `alive=false` → `target_dead`；② 启用 leash 且 `dist(position, home) > leash_radius + EPS` → `leash_exceeded` 后 `out_of_leash`；③ 目标存在且存活：刷新 `last_known_position`，`dist > chase_radius` 时累计 `lost_elapsed += dt`，`forget_delay <= EPS` 或 `lost_elapsed >= forget_delay - EPS` 即丢失 `out_of_chase_range`，否则宽限中 `reason="target_lost_wait"`、`move_goal=last_known_position`；回到 `chase_radius` 内 `lost_elapsed=0`；④ 目标缺失：宽限累计 `lost_elapsed`，超时 `target_missing`（宽限中 `move_goal=last_known_position`、`distance_to_target=null`）。正常追击：`attack_range != null` 且 `dist <= attack_range + EPS` 时 `in_attack_range=true`、`move_goal=null`、`reason="in_attack_range"`；否则 `move_goal=目标坐标`、`reason="chase_target"`。`speed_kind` 在 chase 中恒为 `"chase"`。仇恨表开启时，chase 开始处先按威胁值决定是否切换目标（见 P1 接入）。
- **丢失转脱战**：统一事件顺序 `target_lost` → `state_changed(chase→return)` → `return_started`（leash 触发时最前多一条 `leash_exceeded`）；当帧决策立即为 `return / return_home / move_goal=home / speed_kind="return"`。`target_dead` 与 `manual` 清除同样走这三条事件；同时清空目标仇恨表与 `help_called_for`。
- **回家**：`return` 的下一 tick 检查 `dist(position, home) <= arrive_epsilon + EPS`：满足则清空目标 / 计时 / `noticed_target_id`，重置巡逻进度到初始，按档案是否有巡逻决定 `resumed_state`（`patrol` 或 `idle`），事件顺序 `home_reached{position, home, resumed_state}` → `state_changed(return→resumed, reason="home_reached")`，当帧决策为新 base；否则 `return / return_home` 持续朝 `home` 移动。
- **巡逻**：等待中先扣 `dt`（仅 `dt > 0`），仍 `> EPS` 返回 `patrol_wait`（`move_goal=null`、`speed_kind=null`）；等待归零后单点 route 永久 `patrol_wait` 原地 hold，其余推进到下一航点并返回 `patrol_move`。不在等待且到达当前目标（`<= arrive_epsilon + EPS`）时取航点等待（radius 用全局 `wait_seconds`，route 用点 `wait_seconds`）：大于 `EPS` 则设置 `wait_remaining = max(0, wp_wait - dt)` 并返回 `patrol_wait`，否则同帧推进下一航点。radius 到点翻转 `dir` 并设新目标 `(home.x + dir*radius, home.y)`，`patrol_progress.index` 恒 0；route `pingpong` 到末点 / 首点反向，`loop` 取模循环且 `dir=1`。
- **`tick(id, dt, targets?)`**：校验顺序 `unknown_behavior → invalid_dt（有限数且 >=0，不接受 bool/NaN）→ invalid_target`。`dt=0` 不推进计时器 / 不增加 `tick_count`，但仍可发生状态 / 目标转换；`dt>0` 时 tick 开始使实例 `revision + 1`、`tick_count + 1`、系统 `revision + 1`，同 tick 事件共享该 revision。`dt=0` 仅在产生事件或状态签名变化时递增 revision。`dead` 后 `tick` 返回 `dead` 决策，不改变 revision / `tick_count` / 事件。仇恨衰减只在 `dt>0` 时按 `decay_per_second * dt` 扣减，≤ EPS 删除条目，不发衰减事件。
- **事件**：信封固定 `{type, revision, behavior_id, payload}`（无 `seq`）；15 类：`state_changed{from,to,reason}`、`alerted{target_id,distance,will_engage}`、`target_acquired{target_id,distance,reason}`、`target_lost{target_id,reason}`、`provoked{attacker_id,distance}`、`leash_exceeded{distance,leash_radius,target_id}`、`return_started{reason}`、`home_reached{position,home,resumed_state}`、`threat_changed{target_id,threat,previous_threat,reason,top_target_id}`、`call_for_help{caller_id,target_id,radius,helpers}`、`noise_heard{target_id,position,distance,noise_level,stealth,effective_range}`、`search_started{position,duration}`、`search_finished{position,duration}`、`patrol_waypoint_reached{index,goal,mode,wait_seconds}`、`profile_switched{from_profile_id,to_profile_id,phase_tag,from_state,to_state}`。`max_events` 满时丢最旧并累计 `dropped_events`；`events_total` 为累计产生数；`drain_events()` 清空 pending 并返回深拷贝。
- **决策对象**：`id, profile_id, mode, target_id, alert_target_id, move_goal, in_attack_range, speed_kind, reason, distance_to_target, distance_from_home, path, revision, tick_count`。`mode` 可为 `idle / alert / patrol / investigate / search / chase / return / dead`；常见 `reason`：`patrol_move / patrol_wait / alert_waiting / chase_target / in_attack_range / target_lost_wait / investigate_noise / search_last_known / searching / return_home / idle / dead / provoked / forced`。`speed_kind`：`patrol / chase / return / null`（`investigate` / `search` 用 `patrol` 档）。`path` 为宿主 `set_path_provider` 提供的只读路径点数组或 `null`。
- **视图**：`BehaviorView{schema, module_id, version, id, profile_id, profile, home, position, facing, threat_table, target_selector, phase_tag, state, target_id, alert_target_id, last_known_position, timers{alert_remaining, lost_elapsed, wait_remaining, search_remaining}, patrol_progress{mode, index, dir, goal}, last_decision, revision, tick_count, meta}`；`get_view(id)` / `list_views()` / `get_behavior(id)` / `list_behaviors()` 均为深拷贝；`get_summary()` 返回 `profile_count, behavior_count, states{idle,alert,patrol,investigate,search,chase,return,dead}, revision, events_total, pending_events, dropped_events, tick_calls, failed_ticks`。

## 控制接口

- `set_position(id, {x, y})`：宿主回写移动后的位置；成功 `revision + 1`、系统 revision + 1、不发事件、不直接改 `last_decision`（下一 tick 重新算）；无效位置 `invalid_position`、未知 `unknown_behavior`。
- `set_facing(id, raw_facing)`：设置朝向；`raw_facing` 必须为非零有限 `{x, y}`，自动归一化；成功 `{ok:true, facing, revision}`，未知 id `unknown_behavior`，非法 `invalid_facing`（不改状态）。
- `set_los_provider(provider)`：注入视线遮挡函数（Python callable / JS function 或 `None/null`），签名 `(from{x,y}, to{x,y}) -> bool`，真值表示可见；非法 `invalid_los_provider`；成功 `{ok:true, has_provider:bool}`；仅在 `perception.requires_los=true` 时调用，异常 / 假值视为遮挡；`reset()` 清空，`reset_runtime()` 保留。
- `set_path_provider(provider)`（v0.3.0）：注入寻路回调（callable 或 `None/null`，否则 `invalid_path_provider`），签名 `(behavior_id, position{x,y}, goal{x,y}) -> [{x,y}, ...]`；每 tick 有 `move_goal` 时调用，异常 / 非数组回退 `[]`，非对象或非有限坐标点丢弃，最多 512 点；结果写入 `decision.path`（只读），无 provider 或 `move_goal=null` 为 `None/null`；`reset()` 清空，`reset_runtime()` 保留。
- `on_damaged(id, attacker, amount=None)`：校验 attacker 快照（同目标快照规则）；dead 返回 `behavior_dead`；`provoke_on_damage=false` 返回 `{ok:true, provoked:false, reason:"provoke_disabled", decision}` 且不增 revision；处于 `return` 且启用 leash 且 attacker 距 home `> leash_radius + EPS` 时返回 `{ok:true, provoked:false, reason:"out_of_leash", decision}` 且不增 revision；否则（若 `threat_table.enabled` 先累计 `amount`（默认 1.0，负数 / 非数 `invalid_threat`，先发 `threat_changed`））锁定 attacker 进入 chase：原状态非 chase 先发 `state_changed(old→chase, reason="provoked")`，随后恒发 `provoked{attacker_id,distance}` 与 `target_acquired{target_id,distance,reason:"provoked"}`，`revision + 1`，返回 `{ok:true, provoked:true, decision}`（`decision.reason="provoked"`，即使已在攻击范围内；threat_table 开启时返回值多 `threat`，并可能触发 `call_for_help`）。
- `force_target(id, target)`：校验 target 快照与 dead；若 `threat_table.enabled` 自动给该目标加 1.0（`reason="forced"`，先发 `threat_changed`）；原状态非 chase 发 `state_changed(old→chase, reason="forced")`，再发 `target_acquired(reason="forced")`，并可能触发 `call_for_help`；返回 decision 本身（`reason="forced"`，非 `{ok:...}` 包装），失败时返回统一错误对象。
- `add_threat(id, target_id, amount=1.0, reason="manual")`：增加威胁值；`target_id` 非空字符串、`amount` 有限数且 `>= 0`（否则 `invalid_threat`），dead 返回 `behavior_dead`；未启用返回 `{ok:true, applied:false, reason:"threat_disabled", threat:null, top_target_id:null}`；表满且新目标返回 `reason:"threat_table_full"`；成功返回 `{ok:true, applied:true, target_id, threat, top_target_id, revision}` 并发 `threat_changed`。
- `get_threat_table(id)`：返回按 `(-threat, target_id)` 排序的 `[{target_id, threat}]`（深拷贝）；未启用 / 空表返回 `[]`；未知 id 返回 `None/null`。
- `clear_target(id, reason="manual")`：`reason` 空 / 非字符串回退 `"manual"`；dead 或处于 `idle/patrol/return` 且 `target_id==null && alert_target_id==null` 时幂等返回当前决策；否则若有 `target_id` 先发 `target_lost(reason)`，清空目标 / 警戒 / 计时 / noticed / 仇恨表 / `help_called_for`，置 `return`（原状态非 return 时发 `state_changed(old→return, reason)`），再发 `return_started{reason}`，返回 `return` 决策。`home_reached` 留到下一 tick 触发。
- `mark_dead(id)`：dead 幂等返回 view；否则若有 `target_id` 先发 `target_lost(reason="target_dead")`，清空目标 / 计时 / 巡逻进度（goal=null,index=0,dir=1）/ 仇恨表 / `help_called_for`，发 `state_changed(old→dead, reason="dead")`，返回 view。死亡后 `on_damaged` / `force_target` / `add_threat` 返回 `behavior_dead`。
- `set_target_selector(id, selector)`（v0.3.0）：运行期覆盖目标优先级槽；`selector` 为模式字符串或 `{mode, tag_order}`，`None` 清除覆盖；非法 `invalid_selector`，未知 `unknown_behavior`，死亡 `behavior_dead`；成功 `revision + 1`，返回 `{ok:true, selector, override, revision}`。
- `set_profile(id, profile_id, options=None)`（v0.3.0）：Boss 阶段切档案；`options` 只接受 `phase_tag`（`None` 或非空字符串，否则 `invalid_phase_tag`；未知字段 `invalid_profile`）；未知档案 `unknown_profile`，死亡 `behavior_dead`；保留 `id/home/position/facing/meta/revision/tick_count`，重置状态 / 目标 / 仇恨 / 计时器 / 巡逻进度并清 `selector_override`，`phase_tag` 省略 / `None` 时回落到新档案 `phase_tag`，发 `profile_switched`，状态变化再发 `state_changed(reason="profile_switched")`；返回 `{ok:true, id, profile_id, phase_tag, state, decision, view}`。
- `export_snapshot(behavior_id=None)` / `import_snapshot(snapshot)`（v0.3.0）：导出纯数据 `{schema:"gameplug.enemy_behavior_snapshot/1.0", version, revision, profiles, behaviors}`；未知 `behavior_id` 返回 `unknown_behavior`。导入严格校验（顶层只允许 `schema/version/revision/profiles/behaviors`；profiles 重新归一化且 id 不重复；每个 behavior 27 个必填字段且不得有未知字段；类型 / 引用 / 上限），失败 `{error:"invalid_snapshot", field, ...}` 零副作用；成功替换 profiles / behaviors、清空事件与计数器、保留 LOS / path provider，返回 `{ok:true, profile_count, behavior_count, revision}`。
- `get_profile(id)` / `get_behavior(id)` / `get_view(id)` 未知返回 `None/null`；`get_decision(id)` 未知返回 `unknown_behavior` 错误；`reset_runtime()` 清空实例 / 事件 / 计数 / revision 但保留档案、LOS provider 与 path provider；`reset()` 连档案与 provider 全清。

## 旧定义兼容映射

- `from_legacy_monster(monsterDef, options?)`：纯函数，不隐式注册。要求 `id` 非空；`ai` 缺省 `"chaser"`，仅支持 `chaser | dummy`；`aggro_range` 缺省 `160` 且 `> 0`；`patrol_radius` 缺省 `0` 且 `>= 0`；`attack_range` 可选 `> 0`；`profile_id` 缺省 `<id>_legacy`。`chaser` → `active`，`alert = aggro`，`chase = 1.5*aggro`，`alert_delay / forget_delay = 0`，`provoke_on_damage = true`，`patrol = radius(patrol_radius>0) 或 none`；`dummy` → `passive`，`alert = max(aggro, 1)`，`chase = 1.5*alert`，`provoke_on_damage = false`，`patrol = none`，`attack_range` 仍透传。生成档案带 `tags=["legacy"]`、`meta={"legacy_ai":...}`。成功直接返回 profile 对象；失败返回 `{ok:false, error:"invalid_legacy_definition", field, message}`。
- `from_legacy_behavior(monsterDef, options?)`：需 `options.home`，`behavior_id` 缺省 `monsterDef.id`，`position` 缺省 `home`；成功返回 `{ok:true, profile, behavior_id, init:{id, profile_id, home, position, meta}}`，非法 `home/position` 返回 `invalid_position`，其余初始化错误返回 `invalid_behavior` / `invalid_legacy_definition`。

## 演示页与跨模块适配

`standard/web/index.html` 原生 Canvas 深色演示页，`file://` 直开、只引用同目录 `gm020_enemy_behavior_core.js`、无外部资源；**演示页只调用核心接口并读取视图，不另写行为决策逻辑**。页面标题 v0.3.0，页头显示 13 档案 / 11 实例；含 P0 回归区 + v0.2 P1 区 + 新增「v0.3.0 完整 P1 实验室」卡片。

- 场景（720×480 世界坐标，canvas 1440×960 2× 绘制）：13 个档案（4 默认 + 9 演示 P1 档案 `seer_fov / threat_guard / howl_leader / howl_ally / p1_listener / p1_selector / p1_boss1 / p1_boss2 / p1_patrol`）与 11 个实例：`sk1 骷髅战士 A`（主动 radius 巡逻）、`bat1 洞穴蝙蝠 B`（被动 route 巡逻）、`dummy1 训练木桩 C`（不挑衅）、`seer1 视锥祭司 D`（FOV 90° + LOS + 遮挡墙）、`threat1 仇恨卫士 E`（仇恨表，可攻击 player 与 `bait`）、`howl1 群狼头领 F` + `fang1 群狼 G`（群体呼叫半径 170）、`listen1 听觉斥候 H`（听觉半径 190 + 搜索 2.5s，位于 `(250,130)`）、`sel1 选择器哨兵 I`（4 种目标优先级槽，位于 `(480,150)`）、`boss1 双阶段首领 J`（p1_boss1 ↔ p1_boss2，位于 `(120,400)`）、`patrol1 巡逻狼 K`（route loop 3 点 + 0.6s 等待，位于 `(200,430)`）；玩家 `player` 初始 `(480,40)`，陪练假人 `bait` `(640,430)`，选择器候选 `straw`（HP20 / dummy）与 `warden`（HP120 / boss），遮挡墙 `LOS_WALL` `(540,200,160,12)`；听觉 / 选择器 / 寻路演示各自隔离候选（噪音源只喂给 listen1，straw/warden 只喂给 sel1），避免全场怪物追练功桩或声源。
- 画面：网格场景、玩家 / 陪练假人 / 11 只怪物（不同形状 / 配色，死亡灰化打叉）、选中怪高亮环、警戒圈 / 追击圈 / 脱战圈 / 攻击范围圈 / 听觉圈、朝向箭头与视锥扇形、遮挡墙、巡逻路线与路点、`move_goal` 连线 / 目标连线、`in_attack_range` 红弧、听觉有效半径圈、噪音源、寻路 `path` 青绿折线、事件闪光环（含 call_for_help / threat_changed / noise_heard / search_* / patrol_waypoint_reached / profile_switched）、`PAUSED` 徽标与图例。
- 交互：`WASD` / 方向键或点击地面移动玩家；点击怪物或列表行选中；`Space` 挑衅选中怪（`on_damaged`）；`C` 清除目标；`F` 旋转选中怪朝向 90°；`Q` 对玩家 +5 仇恨、`E` 对假人 +8 仇恨；`H` 头狼群体呼叫；`N` 敲击噪音（noise=2, stealth=0, 3s）、`B` 潜行噪音（noise=1, stealth=3, 3s）；`G` 切换 Boss 阶段；`T` 寻路槽开关；`P` 暂停 / 继续；`R` 重置；`1~7` 选中前 7 个实例。工具栏与「v0.3.0 完整 P1 实验室」卡片提供 6 组 11 个按钮：敲击噪音 / 潜行噪音、最近 / 最低血 / 最高仇恨 / 标签优先、切换 Boss 阶段、导出快照 / 导入快照、巡逻狼到下一路点、切换寻路槽。
- 实验室数据：听觉斥候 `p1_listener`（circle、requires_los=false、hearing_radius=190、alert_radius=90、chase_radius=260、search enabled duration=2.5），噪音源固定 `(90,150)`；`p1_selector`（alert_radius=360、threat_table enabled、switch_ratio=1000、4 候选 player/bait/straw/warden 初始仇恨 3/4/1/12），四种模式依次锁定 player / straw / warden / bait；Boss 在 `p1_boss1`（phase1, idle）与 `p1_boss2`（phase2_enraged, patrol）间切换；快照按钮导出缓存再导入并比对往返一致；`patrol1` 路点 `(200,430),(360,450),(480,420)` loop、wait 0.6s；寻路槽注入 3 点折线 provider，关闭即 `path=null`。
- 右栏：11 个怪物实例列表及状态徽标；选中行为视图新增 `selSearch`（听觉 / 搜索 / search 计时）、`selSelector`（选择器 / 阶段）、`selPath`（寻路路径）；14 格系统摘要（含 investigate / search）；事件流 15 类着色；跨模块适配边界新增 v0.3.0 说明；桌面双栏，≤980px 单列，≤520px 移动端单列无横向溢出。
- 适配参考（不修改其他模块内部）：GM005 写位置 / `mark_dead`；GM021 按 `decision.mode / speed_kind / in_attack_range` 请求 idle / walk / run / investigate / search / attack 动画；GM022 在 `in_attack_range=true` 时打开攻击判定窗口；GM007 伤害结果回调 `on_damaged(id, attacker, amount)`；GM006 / 剧情脚本可用 `force_target`、`set_profile`、`set_target_selector`；宿主提供 `set_los_provider`、`set_path_provider` 并同步 `set_facing`；脱战 / 调查 / 搜索 / 回家由 GM020 决策、宿主移动。
- 探针：`window.__gm020Demo` 暴露 `state / summary / view / views / decision / profiles / selectMonster / attackSelected / rotateSelectedFacing / addThreat / callHelpDemo / clearSelected / killSelected / triggerNoise / applySelector / cycleBossPhase / exportSnapshot / importSnapshot / advancePatrolNext / togglePath / getSnapshotCache / setPaused / togglePause / reset / step / setPlayerPos / movePlayerTo / setMonsterPos / worldToClient / clientToWorld / monsterClientPoint / playerClientPoint / logs`（`core` 为当前核心实例只读访问）。

## 边界

- 不移动任何角色（只输出 `move_goal / speed_kind` 决策，宿主移动后 `set_position` 回写）；不做几何寻路 / A* / 避障 / 碰撞 / 地形阻挡：**寻路只提供 `set_path_provider` 槽位**（宿主返回路径点 → 只读 `decision.path`，不改 `move_goal`），视线遮挡只提供 `set_los_provider` 槽位，均由宿主 / GM008 / 物理层实现。
- 不结算伤害 / 血量 / 护盾 / 击退 / 死亡动画（归 GM007 / GM005 / GM021）；不做动作帧窗口与动画播放（归 GM021 / GM018）；不做技能冷却 / 资源 / 技能效果 / Boss 技能循环（归 GM006 / GM013；`set_profile` 只切行为档案与 `phase_tag`）；不做渲染 / 音效 / 镜头（归宿主 / GM018）；不做真实时钟（只吃 `dt`）；不做持久化 / 联机 / 帧同步预测 / 3D。
- 听觉只消费目标快照上的 `noise_level / stealth`，不扫描音频 / 声源实体 / 场景；`investigate / search` 只按声源或 `last_known_position` 做行为状态与移动目标，不查找隐身单位；`target_selector` 只在已通过视野 / 仇恨过滤的候选里按优先级选一个，不替代感知。
- 主动 / 被动通过 `initiative` + `alert_delay` + `will_engage` 表达；不含「中立怪」「召唤物」「阵营外交关系 / 编队保持」；同 team 跳过；仇恨表、听觉、群体呼叫只处理宿主传入的目标快照与已登记实例，不自行扫描外部实体表。
- **v0.3.0 已补齐原 P1 剩余项**：听觉 / 潜行、`investigate / search`、目标优先级槽、`export_snapshot / import_snapshot`、Boss 阶段 `set_profile`、`patrol_waypoint_reached`、寻路 / 路径槽参考均已实现并有双核测试与演示。后续 P2 / 未做：3D 球形与胶囊感知、子母弹 / 场景阻挡联调（属 GM022）、服务端帧同步预测补偿、跨游戏第二套配置验证（潜行 / MMO 拉怪）。
- 巡逻 `route` 上限 256 点；行为档案上限 64、实例上限 512、事件队列 512（可配置，但受严格校验）；`decision.path` 最多 512 点。

## 来源与借鉴说明

- 来源：`olistic/warriorjs`（本地 `.\游戏库\warriorjs`），模块 `M184 近战单位`，源文件 `libs/units/src/MeleeUnit.ts`（MIT License，Copyright (c) 2015-present Matías Olivera；保留 MIT 许可与版权声明）。该文件仅 20 行：基于 `turn.feel(direction).getUnit()` 发现敌对且未束缚的单位后立即 `turn.attack(direction)`。
- 使用内容：只借鉴「单位在感知范围内发现敌对单位后主动接敌」的单点思路，抽象为 `initiative="active"` + `alert_radius` 警戒发现 → `alert_delay` 反应延迟 → `chase` 追击。
- 使用方式：概念级参考，重写为纯数据 2D 状态机内核与事件 / 视图协议；**未复制任何源码、类名、数据结构或文本**，也不吸收 WarriorJS 的回合制 `Turn`、`feel` 相邻格、方向枚举、单位攻击或束缚机制。M184 登记为 `generic:enemy-behavior` 来源回挂；PRD 原文引用的 `local:暗潮试炼/M064` 经核查其 `behaviors.js` 为武器行为（bullet/chain）而非怪物 AI，故不采用。

## 验收记录

- **Python unittest**：71/71 通过（P0 48 项 + P1 23 项）；`python standard/python/main.py --demo` 可用（13 个确定性 cases：`active / dummy / legacy / p1_boss / p1_fov / p1_hearing / p1_path / p1_patrol / p1_selector / p1_snapshot / p1_social / p1_threat / passive`）。
- **Node**：70 passed / 0 failed；测试 49 内置 `--parity` 调 Python `demo_run` 逐键对拍一致（13 cases，容差 1e-9，0 diff）；覆盖听觉 / 潜行 / investigate / search / 四种选择器 / set_profile / 快照往返与严格报错 / patrol_waypoint_reached / path_provider / camelCase 别名。
- **真实 Edge CDP 浏览器（2026-12-20/21，无头 + 实时 rAF + 真实键盘 / 鼠标点击）**：`SUMMARY 31/31 shots=15 errors=0`，0 JS 异常 / 0 控制台 error。覆盖：页面就绪（13 档案 / 11 实例 / rAF 运行）；P0 回归（`Space` 挑衅 `sk1` 进入 chase、暂停 `P`）；潜行噪音 `noise=1 stealth=3` 有效半径 47.5 → `listen1` 保持 idle；敲击噪音 `noise=2 stealth=0` 有效 380 → `noise_heard` → investigate → search → search_finished → return → idle 全事件链（含 `search_remaining` 计时）；四种选择器真实点击按钮分别锁定 `player / straw / warden / bait`；Boss `set_profile` 在 `p1_boss1 / phase1 / idle` ↔ `p1_boss2 / phase2_enraged / patrol` 间切换；快照 `export_snapshot` / `import_snapshot` 往返后 `views` 深度一致；`patrol1` 两次到下一路点 `patrol_waypoint_reached` 各 +1（单次去重）；寻路槽开启 `decision.path` 为 3 点折线、关闭为 `null`；键盘 `G / T / N`；移动端 390×844 单列无横向溢出；实验室卡片 6 组 11 按钮完整可见可点。
- **验收截图（15 张，全部目检）**：`.\导出包\测试\GM020验收截图\gm020_v030_01_desktop_initial.png`、`02_p0_sk1_chase.png`、`03_listen_stealth_ignored.png`、`04_listen_investigate.png`、`05_listen_search.png`、`06_listen_return.png`、`07_selector_lowest.png`、`08_selector_highest_threat.png`、`09_boss_phase2.png`、`10_snapshot_roundtrip.png`、`11_patrol_waypoint.png`、`12_path_provider.png`、`13_mobile_initial.png`、`14_mobile_lab_noise.png`、`15_desktop_lab_panel.png`。报告：`.\导出包\测试\GM020验收截图\GM020_v0.3.0_验收报告.md`。
- **真实测试中发现并修复的问题**：① 噪音源与选择器候选（`straw / warden`）最初被放进全场怪物快照，导致群狼 / 双阶段首领把声源或练功桩当可见实体追击 → 改为每个 tick 按实例隔离快照（噪音源只喂给 `listen1`，`straw / warden` 只喂给 `sel1`），复测后除 `listen1` 与本身主动追玩家的 `sel1` 外其余怪物保持 idle / patrol；② `tag_priority` 选择器传裸数组被拒 → 按接口规范改为 `{mode:"tag_priority", tag_order:[...]}`；③ 截图目检确认移动端 390 宽实验室卡片按钮换行清晰、右栏事件流无裁切、`investigate / search` 配色可辨。
- **平台门禁**：全部通过——`ModulePackageManager.validate_manifest`（v0.3.0 / 7 文件 / 0 errors）；`AssemblyManager._catalog_modules` 可见 `generic:GM020` v0.3.0（327 条目录中 1 条）；`plan` / `graph_plan`（1 节点 / 0 错误 / 0 警告 / valid true）；`list_recipes` 19 个通用配方（`gm020-enemy-behavior` 节点 v0.3.0）；`InterfaceDB.all()` 66 条（IF-063 / IF-064 存在）；`validate_generic_modules.py` 与 `validate_modules.py` 全过；改前备份到 `.\游戏登记汇总\备份\系统登记_20261221_000729.xlsx`、`游戏模块标准化总开发表_20261221_000729.xlsx`，`系统登记.xlsx` 与 `游戏模块标准化总开发表.xlsx` 的 GM020 行与总览已同步 v0.3.0 并回读校验通过。
