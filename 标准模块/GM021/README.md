# GM021 角色动作状态机（移动、跳跃、攻击、受击、倒地与死亡通用模板）v0.1.0

2D / 2.5D 玩家角色与怪物共用的「逻辑动作状态机 + 动作帧窗口」纯数据内核。登记动作集 `ActionSetDef`（8 个必选态 + 6 个可选态），绑定角色实例，由宿主每帧传入 `dt`；GM021 负责优先级 / 打断 / 取消窗口 / 无敌帧 / 霸体 / 输入缓冲、动作帧推进与确定性事件，输出只读 `ActionSnapshot`。它不移动角色、不做物理 / 碰撞 / 寻路、不做命中判定、不结算伤害、不绘制动画帧。

- 模块 ID：`generic:actor-action` ｜ 编号：`GM021` ｜ 契约：`actor.action / actor.action.view`（IF-059 / IF-060）｜ requires：无
- 文件：
  - `standard/python/main.py` — Python 3 纯标准库核心（`--demo` 输出确定性 JSON）
  - `standard/web/gm021_actor_action_core.js` — JS UMD 核心（浏览器 `window.GM021` / Node 同源，snake_case 与 camelCase 双入口）
  - `standard/web/index.html` — 原生 Canvas 深色演示页（`file://` 可直开，无外部资源）
  - `tests/test_actor_action_core.py` — 29 项 Python unittest
  - `tests/test_actor_action_core.js` — 30 项 Node assert（含 `--parity` 模式与 Python `demo_run` 对拍）
- 接口编号说明：GM021 PRD v0.1 拟 IF-063 / IF-064 时尚未有 GM018 实际编号；按当前 `interfaces.json` 连续编号实际落为 **IF-059 / IF-060**。

## 最小接入（Python / JS）

```python
from main import create_actor_action_system, create_default_action_set

sys_ = create_actor_action_system()                      # 默认配置
sys_.register_action_set(create_default_action_set())    # arpg_hero_default（14 态）
sys_.bind_actor({"actor_id": "hero", "action_set_id": "arpg_hero_default"})

res = sys_.request_action("hero", "attack", {"source": "input"})
# 宿主每帧：先按快照 can_move / move_speed_scale 自行移动，再推进动作
snap = sys_.tick("hero", 1 / 60)
events = sys_.drain_events()   # state_changed / action_started / frame_changed / window_* ...
if snap["invulnerable"]:
    pass  # 宿主 / GM007 查询是否可被命中；GM021 不扣血
```

```js
const sys = GM021.create_actor_action_system();
sys.register_action_set(GM021.create_default_action_set());
sys.bind_actor({ actor_id: "hero", action_set_id: "arpg_hero_default" });
sys.request_action("hero", "attack", { source: "input" });
const snap = sys.tick("hero", 1 / 60);
const events = sys.drain_events();
```

宿主循环建议：输入 / AI 决策 → `request_action` / `force_state` / `set_facing` → 读快照 `can_move / can_turn / move_speed_scale` 决定是否移动角色 → `tick(dt)` → `drain_events()` 同步给 GM018 / GM022 / GM006 / GM007 / 音效 / 镜头。

## 配置与对象

`create_actor_action_system(config?)` 顶层字段（严格校验，未知字段默认拒绝；构造失败抛 `ActorActionError(code="invalid_config", field=...)`）：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `schema` | `gameplug.actor_action_config/1.0` | 可选；提供时必须一致 |
| `max_action_sets` | `64` | 动作集上限 |
| `max_actors` | `512` | 角色实例上限 |
| `max_events` | `512` | 事件队列上限，溢出丢最旧并 `dropped_events += 1` |
| `default_fps` | `12` | 未提供 `frames` / `fps` 时的默认帧率 |
| `default_buffer_seconds` | `0.15` | 默认输入缓冲时长（秒）；0 表示默认关闭 |
| `max_buffered` | `1` | 每角色缓冲条数上限（P0 固定 1） |
| `strict_unknown_fields` | `true` | 动作集 / 请求选项未知字段是否拒绝 |

- **ActionSetDef**：`id, name?, default_state="idle", states[], tags[], meta{}`。`states` 至少 1 个且含默认状态；状态 ID 唯一（重复 `duplicate_action`）。
- **ActionDef**：`id, name?, category(locomotion/airborne/attack/reaction/downed/dead/other), loop_mode(loop/once_return/once_hold), frame_count? / frames[{duration}]? / fps?, priority(0..1000 整数), interruptible, windows[], frame_events[], next_state, airborne, can_move, can_turn, move_speed_scale>=0, tags[], meta{}`。
  - `frames` 支持不等长帧；未提供时按 `fps`（缺省 `default_fps`）生成等长帧；`frames.length` 与 `frame_count` 同时提供时必须一致。
  - `once_return` 必须指定 `next_state` 且不得自指；`dead` 不强制 loop_mode，但若配 `next_state` 必须为 `null`。
- **WindowDef**：`tag, start_frame, end_frame, cancel_into[](状态 ID 或 "*"), invulnerable?, super_armor?`；活跃条件 `start_frame <= frame_index < end_frame`。
- **FrameEventDef**：`frame, name, payload{}`；进入该帧时触发一次 `frame_event`。
- **ActorBindInit**：`actor_id, action_set_id, initial_state?=null, facing="right", meta{}`；绑定成功 system revision +1、实例 revision 0，不发事件。

## 默认模板 `arpg_hero_default`

`create_default_action_set(options?)` 生成 14 态 ARPG 默认动作集（`name="ARPG 主角默认动作集"`, `tags=["arpg","default"]`）。`options` 支持 `exclude`（仅可选态；删除后自动清理其他动作对它的 `cancel_into` 与 `next_state` 引用）、`include`（补回被排除的可选态）、`overrides`（局部改 priority / frames / fps / windows / frame_events 等）、`extra_states`（追加自定义状态）。

| 状态 | 类别 | 循环 | 帧 / fps | 优先级 | 关键窗口 / 语义 |
| --- | --- | --- | --- | --- | --- |
| `idle` | locomotion | loop | 4 @ 8 | 0 | 可移动 / 可转向 |
| `walk` | locomotion | loop | 6 @ 10 | 10 | speed 1，可移动 / 可转向 |
| `run` | locomotion | loop | 6 @ 12 | 10 | speed 1.5，可移动 / 可转向 |
| `jump` | airborne | once_return → idle | 6 @ 12 | 20 | airborne=true，可移动 / 可转向；窗口 `airborne[0,6)`、`landing[0,6)` cancel_into `[land, idle]` |
| `attack` | attack | once_return → idle | 8 @ 12 | 50 | can_move / can_turn=false，speed 0；`startup[0,3)`、`hitbox[3,5)`、`active[3,5)`、`recovery[5,8)`；frame 3 事件 `attack_swing` |
| `hit` | reaction | once_return → idle | 4 @ 12 | 70 | 受击硬直 |
| `knockdown` | downed | once_hold | 6 @ 10 | 80 | 窗口 `getup[0,6)` cancel_into `[getup]`；等外部请求起身 |
| `dead` | dead | once_hold | 6 @ 10 | 100 | 终态；仅 `reset_actor` 可复活 |
| `getup` | other | once_return → idle | 5 @ 12 | 60 | 窗口 `invuln[0,3)` invulnerable=true |
| `cast` | other | once_return → idle | 6 @ 12 | 50 | 窗口 `super_armor[0,4)` super_armor=true |
| `guard` | other | loop | 2 @ 8 | 30 | 防御姿态 |
| `dodge` | other | once_return → idle | 5 @ 14 | 55 | 窗口 `invuln[1,4)` invulnerable=true；`cancel[3,5)` cancel_into `[attack, walk, run]` |
| `fall` | airborne | loop | 2 @ 10 | 20 | airborne=true，可移动、不可转向、interruptible=true |
| `land` | other | once_return → idle | 3 @ 12 | 15 | interruptible=false，speed 0 |

## 请求、优先级与窗口规则

`request_action(actor_id, target, options?)` 校验顺序：actor 存在 → options 合法 → target 非空字符串 → target 存在（未知发 `action_rejected`）→ `dead` 拒绝 `actor_dead` → 同状态：`restart=true` 走 `same_restart`，否则 `same_action`（可取消窗口包含自身时接受）→ 活跃 `super_armor` 且目标为 reaction/downed 拒绝 `super_armor`（不缓冲；`dead` 仍可进入）→ `force=true` 绕过优先级 / 打断 / 取消 → 活跃取消窗口包含目标或 `"*"` 接受 `cancel_window` → 目标优先级 > 当前：目标为 reaction/downed/dead 接受 `reaction`，否则当前 `interruptible=true` 时接受 `interruptible` → 优先级 <= 当前：仅当前 `interruptible=true` 且目标非 reaction 类时接受 `interruptible` → 否则 `action_locked`：`options.buffer !== false` 且缓冲开启时存入 1 条缓冲（新请求覆盖旧缓冲并发 `action_buffered(replaced=true)`），返回 `{ok:false, buffered:true, reason:"buffered"}`。

- `options` 字段：`force=false, restart=false, facing=null, buffer=true, source="host"`；非法选项 `invalid_argument` / 非法朝向 `invalid_facing` 零副作用。
- `force_state(actor_id, state, options?)`：强制切换（仍拒绝已处于 `dead` 的实例；`dead` 目标仅 `force=false` 也不要求优先级）；同状态可强制重启。
- `set_facing(actor_id, facing, {force=false})`：当前 `can_turn=false` 且非 force 时返回 `action_locked`；成功改朝向 system / 实例 revision +1，不发事件。
- `set_paused(actor_id, bool)`：暂停后 tick 完全跳过（不扣缓冲、不推进时间、不增 `tick_count`、不改 revision），请求仍可切状态但时间不推进。
- `super_armor` 只挡 `reaction` / `downed`（`hit / knockdown`），不挡 `dead`；`getup / dodge` 的 `invulnerable` 窗口通过 `is_invulnerable` 与快照 `invulnerable` 暴露给宿主 / GM007。
- `reset_actor(actor_id, state?)`：从 `dead` 复位也允许；同状态只发 `action_started(source="reset")`，跨状态先 `state_changed(reason="reset")` 再 `action_started`；保留 `paused`。

## tick、缓冲与事件顺序

`tick(actor_id?, dt)`：支持 `tick(dt)`（推进全部已绑定角色，按 `actor_id` 码点升序返回快照数组）、`tick(actor_id, dt)`（返回单角色快照）、以及关键字形式 `tick(dt=...)`。`dt` 合法范围 `0 <= dt <= 60` 的有限数；负值 / NaN / Infinity / 超过 60 / 非数字 → `invalid_dt` 整批零副作用（`tick_calls += 1` 且 `failed_ticks += 1`）。每次 tick：

1. 若存在输入缓冲且未暂停：`dt>0` 时扣 `remaining`；`<= EPS` 过期并发 `action_buffer_expired`；否则用当前状态重试评估（`reason="buffered_retry"`，保留原 `source`），接受则清缓冲并切状态；`dt=0` 不扣时只重试缓冲。
2. 推进动作时间与帧：`dt=0` 且无缓冲变化时完全 no-op（不加 `tick_count` / revision）。
3. 帧边界事件顺序：`frame_changed` → `frame_event`（按定义顺序）→ `window_exited`（一条，tags 数组）→ `window_entered`（一条，tags 数组）。
4. `loop` 回绕只发帧 / 帧事件 / 窗口事件，不发 `action_finished` / `state_changed` / `action_started`。
5. `once_return` 播完：旧末帧活跃窗口 `window_exited` → `action_finished(reason="completed")` → `state_changed(reason="auto")` → `action_started(source="auto")` → 新动作 frame 0 帧事件 / 窗口进入；剩余 dt 丢弃；保留输入缓冲。
6. `once_hold` 播完：停末帧（`completed=true`，`action_elapsed` 封顶总时长，`frame_elapsed` 停末帧时长），仅发一次 `action_finished(completed)`；末帧窗口继续视为活跃；后续 tick 无事件，但未暂停且 `dt>0` 时仍 `tick_count+1`、revision +1。
7. 切换动作时事件顺序：旧活跃窗口 `window_exited` → 旧动作未 completed 时 `action_finished(cancelled)` → `state_changed` → `action_started` → 新动作 frame 0 `frame_event` → 新动作 frame 0 活跃窗口合并一条 `window_entered`；同状态 restart 仍发 `state_changed(from==to, reason="same_restart")` + `action_started`。
8. 每次 tick 内该 actor 若有变化，统一 bump 一次 system / actor revision，该 actor 本 tick 的事件（含缓冲消费与动作推进）共享同一 revision；事件信封 `{seq, type, revision, actor_id, payload}`（payload 内也带 `actor_id`）。

10 类事件：`state_changed, action_started, action_finished, frame_changed, frame_event, window_entered, window_exited, action_buffered, action_rejected, action_buffer_expired`。`drain_events()` 返回深拷贝并清空；队列 `max_events` 溢出丢最旧并计 `dropped_events`。

## 快照与其余方法

`ActionSnapshot`（`get_snapshot` / `tick` / `list_snapshots`）：`schema="gameplug.actor_action_view/1.0", module_id, version, actor_id, action_set_id, state, action_id, category, frame_index, frame_count, frame_elapsed, action_elapsed, action_duration, loop_mode, completed, facing, airborne, can_move, can_turn, move_speed_scale, invulnerable, super_armor, active_windows[{tag,invulnerable,super_armor}], cancel_targets[], buffer{target,remaining}|null, revision, tick_count, meta{}`；JS 快照另带 camelCase 别名（`frameIndex / actionElapsed / canMove / activeWindows / cancelTargets` 等），`get_summary(withAliases?)` 默认带 camel 别名。

| 方法 | 说明 |
| --- | --- |
| `register_action_set / get_action_set / list_action_sets / has_action_set / remove_action_set` | 动作集登记；重名 `action_set_exists`，使用中移除 `action_set_in_use`，上限 `action_set_limit_reached`；输入 / 输出深拷贝 |
| `create_default_action_set(options?)` | 生成默认 14 态模板（可选 exclude / include / overrides / extra_states） |
| `bind_actor / unbind_actor / has_actor / get_actor / list_actors` | 绑定与查询；重复 `actor_exists`，上限 `actor_limit_reached`，未知 `unknown_actor` |
| `request_action / force_state / clear_buffer / set_facing / set_paused / reset_actor` | 请求 / 强切 / 清缓冲 / 朝向 / 暂停 / 复位 |
| `tick(actor_id?, dt)` / `get_snapshot` / `list_snapshots` / `get_view` | 确定性推进与只读视图（`get_view` 输出 `gameplug.actor_action_view/1.0`，含 actors 与 summary） |
| `get_active_windows / is_window_active / is_invulnerable / has_super_armor / get_cancel_targets` | 窗口与许可查询；`get_cancel_targets` 任一活跃窗口含 `"*"` 时返回 `["*"]`，否则按动作集状态定义顺序去重 |
| `get_summary / drain_events / reset_runtime / reset` | 摘要 / 事件 / 仅清运行态（保留动作集）/ 全清 |

运行期失败统一返回 `{"ok": false, "error": code, ...}` 且零副作用（不改状态、不发事件、不增 revision / 计数）；共 21 个失败码（见 `module.json` / `main.py` 的 `FAIL_REASONS`）。`ActorActionError` 仅在构造配置 / `create_default_action_set` 非法选项等入口抛出。

## 演示页与验收

直接双击 `standard/web/index.html`（`file://`）即可打开演示页：

- 原生 Canvas 舞台：主角按 `ActionSnapshot` 绘制（攻击挥砍 / 受击闪红 / 闪避翻滚与无敌环 / 施法霸体护盾 / 防御盾 / 跳跃弧线 / 倒地起身 / 死亡标记），右侧训练木桩仅作视觉示意（GM021 不做命中 / 伤害）；页面不另写状态机，全部状态由 `GM021` 核心决定。
- 键盘：`←/→` 移动（长按保持 `walk`）、`Shift` 跑步、`Space` 跳跃、`J` 攻击、`K` 闪避、`H` 受击、`G` 倒地、`R` 起身、`X` 死亡、`Z` 重置、`C` 施法（霸体）；移动端另有按住式左移 / 右移 / 跑与动作按钮。
- 右侧面板：动作实例快照、动作帧条与窗口时间轴（startup / hitbox / active / recovery / invuln / super_armor 等）、当前活跃窗口与取消目标、输入缓冲状态、事件 / 缓冲日志、GM018 表现映射示例（`state_changed` / 快照 → `gm018.set_state`）。
- `window.__gm021Demo` 提供 `step(dt)` / `request` / `reset` / `logs()` 等探针方法；演示宿主移动仅为视觉演示（按快照 `can_move / move_speed_scale` 自行移动坐标，GM021 核心不改坐标）。

### 已跑验收（2026-12-20）

- Python：`python tests\test_actor_action_core.py` → **29/29 通过**
- Node：`node tests\test_actor_action_core.js` → **30/30 通过**（含与 Python `demo_run` 对拍 `demo_parity_python_js`，容差 `1e-9`）；`--parity` 模式同样 **30/30 通过**（以 `parity_python_js` 替换 `demo_parity_python_js`）
- 无头 Edge `verify.py`（`file://`、0 控制台报错）：冒烟 **26/26**、完整交互 **63/63**、窄屏 **15/15**，合计 **104/104 通过**（Windows 无头 Edge 有最小窗口宽度，390×844 真机视口由下方 CDP 模拟覆盖）
- 真实 CDP 浏览器（桌面 1440×1000 + 移动端 390×844 模拟、真实键盘 / 鼠标点击 + 实时 rAF）：**42/42 通过**，0 JS 异常、0 控制台 error；产出 **22 张**全流程截图（01 idle … 22 mobile_dead）已复制到 `.\导出包\测试\GM021验收截图` 并逐张目检：攻击 startup / active / recovery、缓冲 toast 与日志、闪避无敌与取消窗口、受击、倒地 once_hold、起身无敌、施法霸体与拒绝、防御、死亡终态 / 拒绝复活、重置、移动端攻击 / 行走 / 死亡布局与按钮正常

## 边界与 P1

- 不做：实际坐标移动 / 重力 / 跳跃位移曲线 / 碰撞 / 寻路（宿主 / GM008 / 物理）；攻击命中判定 / 弹道 / 多段去重（GM022）；伤害结算 / HP / 暴击闪避护盾（GM007 / GM004 / GM005）；技能冷却 / 资源 / 施法阶段（GM006）；AI 巡逻 / 警戒 / 追击 / 脱战（GM005 / GM020）；动画贴图加载 / 帧绘制 / 闪白 / DrawItem（GM018）；输入监听 / 存档 / 联机 / 3D / 骨骼动画（宿主）。
- 简单 2D 俯视角 / 黑暗地牢（如《三间地牢》v0.1.0）可完全不接 GM021，继续走 GM005 自带 `idle/patrol/chase/attack/stunned/dead`；GM001–GM018 旧标准包不改。
- P1 预留（当前未提供）：动作倍速 `speed`、系统级暂停、缓冲消费独立事件、多缓冲队列、骨骼 / 3D 适配、动作过渡混合（表现层归 GM018 / 宿主）。