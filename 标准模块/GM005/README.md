# GM005 敌人角色（敌人 AI 通用模板）· v2.0 标准包

这是通用模块 `GM005` 的 **v2.0 可拼装标准件**：把「敌人 / 怪物角色」的公共底座做成一份独立的 `gameplug.module/2.0` 标准模块包，带无界面 Python 逻辑入口、浏览器核心、单元测试和可双击打开的 HTML 演示界面。把 `暗潮地牢` 的 `M014 怪物数据`、`M023 怪物行为/移动 AI` 当核心样板抽出来，不改地牢原项目源码。

- 契约 ID：`generic:enemy-character`
- 提供接口：`monster.catalog`、`monster.ai`、`enemy.unit`、`enemy.view`
- 状态机：`idle` / `patrol` / `chase` / `attack` / `stunned` / `dead`
- 5 个可选插槽：`stats`（GM003 `unit.stats`）/ `collision`（M007 `grid.collision`）/ `status`（M021 `combat.status`）/ `loot`（M029 `loot.table`）/ `audio`（M006 `audio.cue`），默认关闭，按需 `bindSlot` + `enableSlot`
- 边界：碰撞体、受击盒、寻路、关卡刷怪/波次、掉落结算、伤害公式、音效播放都不进核心；核心只负责找得到目标、追得上、打得中、能受击、能死、能发掉落事件

## 目录

```
GM005/
  module.json                        # gameplug.module/2.0 清单（provides: monster.catalog / monster.ai / enemy.unit / enemy.view）
  README.md
  standard/
    python/main.py                   # 纯标准库逻辑入口（EnemyCatalog / Enemy / create_enemy / demo_run / CLI）
    web/index.html                   # 独立演示界面（双击即开，经典脚本加载同目录 gm005_enemy_core.js）
    web/gm005_enemy_core.js          # 浏览器/Node 通用核心（file:// 可直开）
  tests/test_enemy_character.py      # 39 项 unittest
```

## 快速开始（无界面逻辑）

```powershell
cd .\游戏登记汇总\模块包\通用模块\GM005

# 内置最小演示：史莱姆 发现目标 → 追击 → Bite 攻击 → 受击死亡 → 掉落事件
python standard\python\main.py demo

# 列出内置怪物定义（monster.catalog）
python standard\python\main.py list
```

Python 里直接调用：

```python
import sys
sys.path.insert(0, r".\游戏登记汇总\模块包\通用模块\GM005\standard\python")
import main as gm005

enemy = gm005.create_enemy("skeleton", {
    "id": "skeleton-1",
    "position": {"x": 0, "y": 0},
    "seed": 42,
})
target = {"id": "player", "x": 300, "y": 0, "alive": True}
enemy.tick(0.5, target)       # 发现并追击（AI 输出 intent）
enemy.tick(0.5, target)       # 继续追近，进入攻击距离后下一 tick 自动放技能
print(enemy.get_ai_state())   # IF-005 monster.ai：monster_id / state / vx / vy / facing / target_id / intent
print(enemy.get_view_state()) # IF-026 enemy.view：anim / facing / hp_ratio_bp / hit_flash / status_icons / dead
enemy.apply_damage(999, "player")  # 只发 damaged / state_changed / died / loot_requested
print(enemy.drain_events())
```

- `EnemyCatalog` 实现 `monster.catalog`：`add / get / list / ids / has`；定义与运行时实例分离。
- 定义兼容旧字段：`hp → max_health`、`speed → move_speed`、`damage → attack`。
- `create_enemy(def_id, options=None, catalog=None)`：`options` 支持 `id / name / level / health / position / spawn_position / facing / seed / auto_move / hit_flash_duration / slot_adapters`。
- 强制锁定目标（跳过 `aggro_range`）：`set_target(target)` / `setTarget`；主动清除：`clear_target(reason)`。

## 状态机与 AI 口径

| 状态 | 触发条件 | 行为 |
|---|---|---|
| `idle` | 无目标且 `patrol_radius=0`，或 `ai="dummy"` | 原地等待，不发攻击事件 |
| `patrol` | 无目标且 `patrol_radius>0`、`move_speed>0` | 在出生点 `±patrol_radius` 水平往返 |
| `chase` | 已锁定目标且距离 `> attack_range` | 计算并输出 `intent.type="move"`；`auto_move=True` 时按 `move_speed` 直线位移兜底 |
| `attack` | 已锁定目标且距离 `<= attack_range` | 选一个冷却完毕且射程够的技能自动释放；全在冷却则 `intent.type="wait", reason="cooldown"` |
| `stunned` | `stun(duration)` 计时未结束 | 不移动、不攻击；眩晕结束后下一 tick 重新判定目标 |
| `dead` | `health <= 0` | 不再移动/追击/攻击，`tick` 无副作用 |

- **索敌/丢失**：目标进入 `aggro_range` 才锁定；已锁定目标离开 `1.5 × aggro_range` 或 `alive=false` 时丢失并清空 `target_id`。
- **AI 只出意图**：`get_ai_state()["intent"]` 固定输出 `move / attack / wait / stunned / dead`；`auto_move=False` 时只输出意图、坐标不动，交给 `grid.collision` 或外部移动模块执行。
- **技能统一列表**：`get_abilities()` 返回每个技能的 `name / kind="auto" / auto=True / description / cooldown / cooldown_remaining / ready / range / damage_bonus`（按名称排序）；`get_available_skills()` 只返回当前 `ready` 的技能。敌人技能默认全部 AI 自动释放；如要手动技能，由外部消费技能定义后再调用战斗模块。
- **事件只通知不结算**：核心只发事件，`drain_events()` / `drainEvents()` 取队列；`enemy_attack` 只描述技能、目标、伤害口径（`attack + damage_bonus`），不扣玩家血；`loot_requested` 只给出确定性 roll 结果，不掉实物。

### 主要事件

`spawned`、`target_acquired`、`target_lost`、`state_changed`、`enemy_moved`、`enemy_attack`、`damaged`、`healed`、`stunned`、`status_added`、`status_expired`、`status_removed`、`died`、`loot_requested`，以及插槽的 `slot_bound` / `slot_unbound` / `slot_changed` / `slot_invoked`。

### 渲染只读视图 `get_view_state()`（IF-026）

`anim`（`idle / walk / run / attack / stunned / dead`）、`state`、`facing`、`x / y`、`hp / max_hp`、`hp_ratio_bp`（万分比整数 0..10000）、`hit_flash`、`show_hp_bar`、`status_icons`、`target_id`、`dead`。渲染层只读这些字段，不反向改核心状态。

## 可选插槽（Python / JS 同名对应）

| 方法（Python snake_case / JS camelCase） | 作用 |
|---|---|
| `list_slots` / `listSlots` | 列出 5 个插槽及 enabled / bound |
| `bind_slot` / `bindSlot` | 只绑定适配器，不改启用状态；发 `slot_bound` |
| `unbind_slot` / `unbindSlot` | 解绑适配器，保留启用状态；发 `slot_unbound` |
| `get_slot_binding` / `getSlotBinding` | 返回 `{key, interface, provider, enabled, bound, methods}` |
| `invoke_slot` / `invokeSlot` | 仅当已启用且已绑定才调用；发 `slot_invoked`，`args` 必须是数组 |
| `enable_slot` / `enableSlot` | 启用（可一步先绑定再启用）；发 `slot_changed` |
| `disable_slot` / `disableSlot` | 关闭但保留绑定，重开不用重绑 |

5 个插槽默认 `enabled=false, bound=false`；`options.slot_adapters` 可初始化静默绑定（不触发 `slot_bound`）。核心不依赖任何插槽即可运行。

## 界面

双击 `standard\web\index.html` 即可打开（无需本地 HTTP 服务）：4 张怪物图鉴卡、Canvas 演示场地（点击可移动玩家目标、蓝虚线圈索敌范围、橙虚线圈攻击范围）、开始/暂停/单步/重置/受伤/眩晕/中毒/恢复玩家按钮、技能冷却表、5 个可选插槽开关、事件流、`enemy.view` 只读渲染表。初始为暂停状态，便于先看清界面再点「开始模拟」或「单步 0.5s」。

## 测试与门禁

```powershell
python tests\test_enemy_character.py    # 39 项，全通过
node -e "console.log(require('./standard/web/gm005_enemy_core.js').demoRun().snapshot)"  # JS 核心冒烟
```

- 验证基线（2026-12-19）：Python unittest 39/39；JS 核心自测 30/30；无头 Edge `file://` 界面 11/11、0 控制台报错；`ModulePackageManager.validate_manifest` errors=[]；`validate_generic_modules.py` 校验通过；平台目录 `pluggable=true`、`readonly=true`。
- 该包不替换原 `通用模块/GM005.json`（定义与契约）和 `通用模块/index.json`（通用模块索引）；三者关系见 `通用模块/README.md`。

## 借鉴/引用记录

- **来源**：`暗潮地牢` 源码，登记在 `游戏登记汇总/modules.json` 的 `local:暗潮地牢/M014`（怪物数据）、`local:暗潮地牢/M023`（怪物行为/移动 AI）。
- **使用内容**：M014 的怪物静态定义与图鉴结构（对应 `monster.catalog`）；M023 的追击/攻击行为状态字段（对应 `monster.ai` 的 `monster_id / state / vx / vy`）。另参考同项目已抽出的 `GM003` 万分比属性口径、以及 M021 状态效果、M025 关卡导演、M029 奖励掉落的边界划分。
- **使用方式**：抽取为独立标准包 `GM005`，不修改地牢原项目源码；定义扩展示例怪与技能/掉落表，运行时实例与事件/渲染视图重新设计；`modules.json` 中 M014、M023 回挂 `generic_id=generic:enemy-character`。
- **许可**：内部自研项目 `暗潮地牢`（本地登记 `local:暗潮地牢`），无外部第三方许可限制。