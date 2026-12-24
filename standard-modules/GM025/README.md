# GM025 · 对局流程与全局状态（流程控制器与行动时间线通用模板）

`generic:run-flow` · 标准包 v1.0.0 · 模块定义 v0.1.0 · 状态 `verified`

把一局游戏的「全局运行状态」「标题 → 开局 → 对局 → 层间 → 结算」的流程切换，以及「谁在什么时候先行动」的行动时间线，抽成不依赖表现层、不依赖引擎的纯逻辑底座。UI、地图、角色、战斗、存档都只通过接口读写状态，不直接改流程内部字段。

- 逻辑入口（Python 标准库）：`standard/python/main.py`
- 同算法 JS 核心（浏览器 / Node 通用 UMD）：`standard/web/gm025_run_flow_core.js`
- 演示页（`file://` 可直开，无外链）：`standard/web/index.html`
- 单测：`tests/test_run_flow.py`、`tests/test_run_flow_core.js`

## 提供接口

| 接口 | 承载对象 | 说明 |
| --- | --- | --- |
| `run.flow` | `RunState` + `FlowController` | 统一对局流程与全局状态：阶段迁移、开局/续局、换层、层间、胜负结算、锁定、事件队列、流程历史、快照保存与恢复 |
| `turn.schedule` | `TurnScheduler` | 行动时间线调度：行动者登记、时间累计与消耗、延迟、按 `(time 升序, priority 降序, seq 升序)` 稳定出队、快照续算 |

无必填依赖（`requires: []`）；`RunState` 快照可与 `GM001 save.state` 组合保存，`TurnScheduler` 可在回合节点由战斗/行动模块调用。

## 一、RunState · 全局对局状态

一局游戏的纯数据容器，不绑定职业、地图或渲染。

| 字段 | 说明 |
| --- | --- |
| `run_id` | 本局标识 |
| `mode` | 玩法模式（默认 `normal`） |
| `seed` | 随机种子 |
| `version` | 运行状态版本（int ≥ 1） |
| `status` | `idle` / `running` / `won` / `lost` / `abandoned` |
| `depth` | 当前层深（int ≥ 1） |
| `branch` | 分支编号（int ≥ 0） |
| `level_id` | 当前关卡标识（默认按 `depth-branch` 生成） |
| `generated_levels` | 已生成过的关卡键列表，供「该层是否已生成」查询，避免重复生成 |
| `counters` | 数值计数器表（击杀/回合/金币等），只接受有限数字 |
| `flags` | 布尔标志表（是否见过商人/是否解锁捷径等） |
| `vars` | 任意 JSON 值变量表，写入与读取均为深拷贝，互不串改 |
| `rules` | 已启用规则名集合（如 `hardcore`、`daily`） |
| `outcome` | 结算附加信息 |

主要操作：`begin_run(options)`（重置进度并记录起始层）、`finish(status, outcome)`、`set_depth(...)`、`level_key()`、`mark_level_generated()` / `has_level_generated()`、`set_counter` / `add_counter` / `get_counter` / `has_counter`、`set_flag` / `get_flag` / `toggle_flag`、`set_var` / `get_var` / `delete_var`、`enable_rule` / `disable_rule` / `has_rule`、`snapshot()`、`from_snapshot(data)`。

## 二、FlowController · 对局流程

默认阶段：`title`（标题）、`setup`（开局设置）、`playing`（对局中）、`interlude`（层间）、`result`（结算）。

默认迁移表（`动作 = from → to`）：

| 动作 | 迁移 |
| --- | --- |
| `open_setup` | `title → setup` |
| `cancel_setup` | `setup → title` |
| `start_run` | `title/setup/result → playing`（对 `RunState` 执行 `begin_run`） |
| `continue_run` | `playing → playing`（要求 `run.status == "running"`，不重置进度） |
| `enter_interlude` | `playing → interlude` |
| `resume_playing` | `interlude → playing` |
| `descend` | `playing/interlude → playing`（`depth + 1`，`branch` 可指定，默认 0） |
| `ascend` | `playing/interlude → playing`（`depth - 1`，`depth <= 1` 抛 `min_depth`） |
| `enter_level` | `playing/interlude → playing`（直接跳到指定 `depth/branch/level_id`） |
| `win` / `lose` / `abandon` | `playing/interlude → result`（`finish` 对应状态，可带 `outcome`） |
| `return_title` | `result → title` |

可通过 `register_state(name)`、`register_transition(action, from, to)` 扩充自己的阶段与迁移规则；`can(action)` 判断当前是否可迁移；`next_phase(action)` 仅返回目标阶段而不执行。`lock(reason)` 后任何迁移都抛 `state_locked`，直到 `unlock()`；`start_run` 先完成阶段与参数校验再改 `RunState`，失败无副作用。

每次成功迁移都会产生事件并压入流程历史（`history()`），由 `drain_events()` 一次性取走并清空。事件类型：`flow_transition`、`run_started`、`run_continued`、`level_changed`、`run_finished`。消费方据此播放场景切换、加载界面或驱动任务，不在控制器里做表现逻辑。

## 三、TurnScheduler · 行动时间线

SPD `Actor` 的纯逻辑抽象：每个行动者持有 `id / time / priority / seq`，初始 `now = 0`，每登记一个行动者 `_next_seq` 递增，保证同时间同优先级下先到先行动。

- `add(id, {time=0, priority=-100})`、`remove(id)`、`has(id)`、`get(id)`、`clear()`
- `spend(id, amount)`：该行动者时间前进 `amount`（≥ 0）
- `postpone(id, amount)`：仅当 `time < now + amount` 时推到 `now + amount`
- `set_time(id, time)`、`reset_time(id)`
- `peek()`：返回当前最早应行动者；`next()`：不自动推进时间，把 `now` 设为该行动者的 `time`、`turn_count + 1`，返回 `{id, time, priority, seq, step}` 并重新排队
- `entries()`：完整排序视图；`snapshot()` / `restore()` / `from_snapshot()`

排序键固定为 `(time 升序, priority 降序, seq 升序)`。默认参考优先级：`VFX 100 > HERO 0 > BLOB -10 > MOB -20 > BUFF -30 > DEFAULT -100`。

## 四、快照

| 快照 | schema | 说明 |
| --- | --- | --- |
| `RunState.snapshot()` | `gameplug.run_state_snapshot/1.0` | 单局全局状态，可放存档 |
| `FlowController.snapshot()` | `gameplug.flow_snapshot/1.0` | 阶段 + 内嵌 `run` 快照 + 历史 + 阶段定义与迁移表 + 锁定状态 |
| `TurnScheduler.snapshot()` | `gameplug.turn_schedule_snapshot/1.0` | `now`、`turn_count`、`next_seq` 与行动者列表 |

快照均为纯 JSON 值；恢复时校验 schema 与字段类型，不合法统一抛 `RunFlowError('bad_snapshot', ...)`，恢复后可继续推进并得到与未中断时一致的结果（双端固定向量已验证）。

## 五、错误码

`RunFlowError` 携带 `code` 与 `message`：`invalid_state`、`invalid_opts`、`invalid_name`、`invalid_value`、`invalid_flow`、`duplicate_state`、`duplicate_transition`、`unknown_state`、`state_locked`、`invalid_transition`、`not_running`、`min_depth`、`duplicate_actor`、`invalid_actor`、`unknown_actor`、`invalid_amount`、`bad_snapshot`。

## 六、双端一致与验收

Python 与 JS 为同一算法逐行对应：类名与 snake_case 方法同名，JS 额外提供静态 `from_snapshot`；UMD 导出 `window.GameplugRunFlow`（Node 走 `module.exports`）。

- 2026-12-21 Python 3.13 单测 **31/31** 通过；`python main.py demo` / `--selftest` 可运行
- 2026-12-21 Node v22 单测 **33/33** 通过
- 双端固定向量比对（demo、完整流程序列、自定义状态与 payload、行动时间线、恢复、错误码）：`PARITY OK`
- 无头 Edge `file://` 三组探针 **24×3 = 72/72** 通过、0 控制台报错；564 CSS px 窄屏 **24/24** 通过；截图目检布局正常
- `ModulePackageManager.validate_manifest` errors=[]；通用模块校验脚本通过

## 七、来源模块（6 条）

| 来源 | 模块 | 抽取内容 |
| --- | --- | --- |
| pixel-dungeon | M427 地牢核心流程（`Dungeon.java`） | 静态全局运行状态、init/newLevel/resetLevel/switchLevel、胜负结算 → `RunState` 全局字段与 `FlowController` 开局/换层/结算 |
| pixel-dungeon | M462 场景与标题流程（`scenes/`） | Title / Start / Interlevel / Game / Rankings 场景切换与 DESCEND/ASCEND/CONTINUE/RESET → 默认阶段迁移表与层间动作 |
| VVVVVV | M475 游戏总控与流程（`Game.cpp`） | setstate / incstate / setstatedelay / lockstate / unlockstate / updatestate 数字状态机 → 可锁定、可延迟、可动作驱动的 `FlowController` |
| shattered-pixel-dungeon | M563 地牢核心流程（`Dungeon.java`） | depth / branch / seed / chapters、init / newLevel / resetLevel / switchLevel / fail / win → `RunState` 与流程动作 |
| shattered-pixel-dungeon | M574 行动时间线调度（`Actor.java`） | time / priority / seq，TICK=1、spend / postpone / clearTime 与优先级顺序 → `TurnScheduler` |
| shattered-pixel-dungeon | M610 场景与流程切换（`scenes/`） | 标题/职业/主场景/层间/图鉴/结算场景切换 → 统一阶段机与 `enter_interlude` / `resume_playing` / `return_title` |

## 八、边界

- 只做流程与状态的纯逻辑，不含渲染、输入、场景资源加载与过渡动画；表现层订阅事件自行处理
- 不负责地图生成、战斗结算与存档介质；`generated_levels` 只记是否生成，生成什么由关卡模块决定
- 行动时间线是离散回合调度器，不处理实时帧循环、物理与动画帧；`next()` 不自动推进时间
- 流程历史与事件队列为内存结构，默认随快照保存；未内置持久化与跨进程同步
- 自定义阶段/迁移须由调用方保证与默认动作不冲突；只定义声明过的动作，不执行任意脚本

## 九、运行

```powershell
python standard\python\main.py demo
python -m unittest discover -s tests -p "test_run_flow.py" -v
node tests\test_run_flow_core.js
```

浏览器直接打开 `standard/web/index.html`：页签一「对局流程与全局状态」可走标题→开局→层间→换层→胜负结算、锁定/解锁、保存恢复与一键演示，并直接编辑计数器/标志/规则/JSON 变量；页签二「行动时间线」可添加行动者、推进、消耗/延迟/移除并查看时间条与排序预览。