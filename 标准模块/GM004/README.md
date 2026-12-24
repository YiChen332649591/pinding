# GM004 玩家角色（玩家控制角色通用模板）· v2.0 标准包

这是通用模块 `GM004` 的 **v2.0 可拼装标准件**：把「所有玩家控制角色」的公共底座做成一份独立的 `gameplug.module/2.0` 标准模块包，带无界面 Python 逻辑入口、插槽参考适配器、单元测试和 HTML 演示界面，已通过平台 `ModulePackageManager.validate_manifest` 静态门禁并接入平台拼装目录。

- 当前版本：标准包 **v1.1.0** / 定义 **v0.2.0**（v1.1 在 movement 适配器内置通用跳跃控制器，接口 IF-024 v1.1）
- 契约 ID：`generic:player-character`
- 归属：`player.unit`、`player.buff` 核心接口常开
- 默认插槽：`stats`（`unit.stats` → GM003，万分比整数），默认启用并内置绑定属性适配器
- 可开关插槽共 11 个：`stats` / `movement`（IF-024 `player.input`，参考输入适配器已建，含跳跃）/ `collision` / `weapon` / `damage` / `status` / `boon` / `meta` / `save` / `hud` / `audio`
- 插槽接线：`bindSlot(key, adapter)` 绑定、`enableSlot(key, adapter?)` 启用、`getSlotBinding(key)` 查询、`invokeSlot(key, method, args)` 调用、`unbindSlot(key)` 解绑；`disableSlot` 保留绑定
- 边界：碰撞体、胶囊体、受击盒、受击判定、无敌帧不进模板；2D 碰撞走 `grid.collision` 插槽

## 目录

```
GM004/
  module.json                        # gameplug.module/2.0 清单（provides: player.unit / player.buff）
  README.md
  standard/
    python/main.py                   # 纯标准库逻辑入口（PlayerCharacter / PlayerRuntime / init / register / CLI）
    python/slot_adapters.py          # IF-024 player.input 参考输入适配器（PlayerInputAdapter，含通用跳跃）
    web/index.html                   # 独立演示界面（双击即开，经典脚本加载同目录 gm004_core.js）
    web/gm004_core.js                # 参考 JS 核心的浏览器经典脚本版本（file:// 可用，自动生成）
  tests/test_player_character.py     # 77 项 unittest
```

## 快速开始（无界面数值测试）

```powershell
cd .\游戏登记汇总\模块包\通用模块\GM004

# 内置演示：属性、技能、Buff、回合、手动/自动触发
python standard\python\main.py demo

# 按指令数组跑无界面流程
python standard\python\main.py run --name 测试角色 --max-health 120 --max-mana 50 --mana 30 --position '{"x":0,"y":0}' --commands '[{"type":"chooseAction","name":"Attack"},{"type":"performTurn"},{"type":"damage","amount":20}]'
```

Python 里直接调用（含插槽绑定/调用）：

```python
import sys
sys.path.insert(0, r".\游戏登记汇总\模块包\通用模块\GM004\standard\python")
import main as gm004
from slot_adapters import PlayerInputAdapter

player = gm004.PlayerCharacter({"name": "勇者", "max_health": 120, "max_mana": 60, "mana": 20})
player.add_stats_bonus({"attack_bonus_pct": 1500, "max_health_bonus_pct": 1000})
player.add_buff("Rage", {"passTurn": lambda ctx: {"tick": 1}, "trigger": lambda ctx: {"bonus": 5}})
player.choose_action("Attack", {"target": "dummy"})
print(player.perform_turn())
print(player.get_stats()["final"])   # 万分比整数口径

# 绑定 movement 插槽（IF-024 player.input，含跳跃）
adapter = PlayerInputAdapter({"speed": 180, "jump_profile": "platformer"})
player.enable_slot("movement", adapter)
print(player.invoke_slot("movement", "set_input", [{"move_x": 1, "move_y": 0}])["result"]["moving"])
print(player.invoke_slot("movement", "jump", [])["result"]["vertical_velocity"])  # 720
print(player.invoke_slot("movement", "tick", [0.1])["result"]["height"])       # 起跳后离地高度
for _ in range(120):
    st = player.invoke_slot("movement", "tick", [1 / 60])["result"]
    if st["is_grounded"]:
        break
print(player.get_slot_binding("movement"))
# 也支持 dispatch：{"type":"invokeSlot","key":"movement","method":"move_to","args":[{"x":3,"y":4}]}
```

逻辑口径与 `游戏登记汇总/模块包/通用模块/adapters/GM004_player_core.js` 一致；Python 版按标准包规范实现为 `player.unit` / `player.buff` 提供方，并通过标准壳 `register(context)` 报告 `module.ready`。

## 插槽接线速查（Python / JS 同名对应）

| 方法（Python snake_case / JS camelCase） | 作用 | 输入 | 输出 |
|---|---|---|---|
| `bind_slot` / `bindSlot` | 只绑定适配器，不改启用状态；发 `slot_bound` | `key`, `adapter` | `SlotState[]`（含 `bound`） |
| `unbind_slot` / `unbindSlot` | 解绑适配器，保留启用状态；发 `slot_unbound` | `key` | `SlotState[]` |
| `get_slot_binding` / `getSlotBinding` | 查绑定状态与适配器方法名 | `key` | `{key, interface, provider, enabled, bound, methods}` 或 `null` |
| `invoke_slot` / `invokeSlot` | 调用已启用且已绑定适配器的方法；发 `slot_invoked` | `key`, `method`, `args?` | `{ok:true, key, method, result}` |
| `enable_slot(key, adapter?)` / `enableSlot(key, adapter?)` | 可选先绑定再启用；发 `slot_changed` | `key`, `adapter?` | `SlotState[]` |
| `disable_slot` / `disableSlot` | 关闭但保留绑定，重开无需重绑 | `key` | `SlotState[]` |

- `stats` 内置适配器方法：`addBonus / get / setBase / setBonus / snapshot`。
- `movement` 参考适配器：Python `set_input / move_to / set_path / stop / set_selected / set_facing / get_state / jump / release_jump / tick / set_grounded / set_jump_profile / set_jump_config / reset_jump / drain_events`；JS `setInput / moveTo / setPath / stop / setSelected / setFacing / getState / jump / releaseJump / tick / setGrounded / setJumpProfile / setJumpConfig / resetJump / drainEvents`。
- 规则：`invokeSlot` 要求插槽已启用且已绑定，否则抛错；`args` 必须是数组；`options.slotAdapters`（构造参数）可初始化静默绑定（不触发 `slot_bound`）。

## 主角跳跃（movement 插槽 · IF-024 v1.1）

`movement` 参考适配器内置通用跳跃控制器，宿主按需选预设或覆盖参数，不需要改角色核心：

| 预设 `jump_profile` | 适用场景 | 主要参数 |
|---|---|---|
| `platformer`（默认） | 跳跃平台类 | 重力 2000、起跳速度 720、可变跳高截断 0.45、土狼 0.10s、缓冲 0.12s、1 段跳 |
| `side_racer` | 横版竞速 | 重力 2600、起跳速度 780、固定弧线（不可变跳高）、土狼 0.06s、缓冲 0.10s、1 段跳 |
| `side_rpg` | 横版 RPG | 重力 2200、起跳速度 640、可变跳高截断 0.50、土狼 0.10s、缓冲 0.12s、1 段跳 |

- 调用：`jump()` 按下起跳（空中自动判定多段跳或写入缓冲）、`release_jump()` 松开截断可变跳高、`tick(dt)` 推进重力/落地、`set_grounded(bool)` 由宿主报告落地/走下平台、`set_jump_profile(name)` 切预设、`set_jump_config({...})` 自定义（`max_jumps` / `gravity` / `jump_velocity` / `max_fall_speed` / `variable_jump` / `jump_cut_multiplier` / `coyote_time` / `jump_buffer` / `air_jump_multiplier`，支持多段跳）。
- 输入：`set_input({"jump": true})` 按下（边沿触发，长按不重复起跳）、`{"jump": false}` 松开；`jump_pressed: true` 为一次按下别名。
- 状态：`height`（离地高度 px）、`vertical_velocity`（向上为正）、`jump_phase`（grounded / rising / falling）、`is_grounded`、`jumps_used / jumps_remaining`、`coyote_timer`、`jump_buffer_timer`、`last_air_time / last_max_height`、`last_jump_result` 及当前预设参数。
- 事件（`drain_events()`）：`jump_started` / `air_jump` / `jump_cut` / `jump_apex` / `jump_landed` / `jump_buffered` / `jump_buffer_expired` / `jump_rejected` / `jump_profile_changed`；可接 GM021 动作状态机（jump / fall / land）或音效表现。
- 边界：适配器只管垂直跳跃弧线与跳跃输入语义；水平位移、平台几何碰撞与地面高度由宿主 / 场景碰撞负责。`set_grounded(False)` 表示走下平台，会消耗地面跳并开启土狼时间；真正落地由宿主调 `set_grounded(True)`（平地正常跳跃会在 `height<=0` 自动落地）。
- 预留分支：当前只做通用基础跳跃 + 三种参数预设；后续若要拆「平台跳跃」「横版竞速」「横版 RPG」专用分支，可在这些预设和事件之上外挂墙跳 / 冲刺 / 加速带 / 空中攻击等扩展，不需要改基础跳跃口径或新建重复主模块。

## 平台目录与配方

- `AssemblyManager._catalog_modules()` 已自动扫描 `模块包/通用模块/GM*/module.json`；GM004 目录条目：`key=generic:GM004`、`source=generic`、`game_name=通用模块`、`pluggable=true`、`package_path=游戏登记汇总/模块包/通用模块/GM004`。
- 拼装配方：`.\游戏登记汇总\拼装配方\gm004-player-character.json`（id `gm004-player-character`，名称「GM004 玩家角色通用模板」，节点 `generic:GM004`，默认参数 `name=Player / max_health=100 / mana=0 / max_mana=0 / seed=0`）。

## 界面

双击 `standard\web\index.html` 即可打开（不需要本地 HTTP 服务）：生命/魔法条、11 个槽位开关、属性 base/bonus/final 表、统一可用技能列表（Action / Sense / Buff）、事件日志。界面是纯渲染层，逻辑来自同目录 `gm004_core.js`（由参考核心转为经典脚本，`file://` 可直接加载）。修改 `adapters/GM004_player_core.js` 或 `adapters/GM004_player_panel.html` 后需重跑工作区构建脚本重新生成 `gm004_core.js` / `index.html`，不要手改生成文件。

## 测试与门禁

```powershell
python tests\test_player_character.py     # 77 项，全通过
```

- 平台 v2.0 门禁：`ModulePackageManager.validate_manifest` 校验通过（`schema=gameplug.module/2.0`、`language.status=verified`、`contract.status=complete`、逻辑/界面入口存在、Python 入口可编译、`files` 全部存在）。
- 验证基线：2026-12-19 核心为 Python unittest 68/68、Node JS 自测 121/121、Python/JS 同场景 18 步对照 0 差异、无头 Edge `file://` 49/49、0 控制台报错；2026-12-24 v1.1 跳跃扩展后 Python unittest **77/77**、Node 参考适配器跳跃对拍 **9/9**（含 GM004 JS 核心 `invokeSlot` 起跳→tick→落地全链路），平台目录 `pluggable=true`；界面未改动。
- 该包不替换原 `通用模块/GM004.json`（定义与契约）和 `通用模块/adapters/`（参考适配）；三者关系见 `通用模块/README.md`。