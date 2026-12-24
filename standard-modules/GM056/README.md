# GM056 枪口锚点与投射物同步（combat.muzzle）标准包 v1.0.0

2D 俯视角下武器「握把 → 枪口 → 子弹头」的**唯一几何来源**。画出来的枪口位置和子弹出生点在同一个函数里算出来，杜绝「枪画在这、子弹从别处冒出来」两张皮。

纯标准库 Python 入口与浏览器 / Node 通用 JS 核心口径一致，另附 Canvas 演示页与双语言单测。

## 包内容

- `module.json`（v2.0 标准包清单）
- `README.md`
- `standard/python/main.py`（`MuzzleSync` / `create_muzzle_sync` / `default_weapons`）
- `standard/web/gm056_muzzle_sync_core.js`（`GM056.MuzzleSync` / `createMuzzleSync` / `defaultWeapons`）
- `standard/web/index.html`（暗色 Canvas 演示页，`file://` 可直开）
- `tests/test_muzzle_sync.py`
- `tests/test_muzzle_sync_core.js`

## 能力与接口

- 接口 key：`combat.muzzle`（IF-100）
- 入口类（Python）：`MuzzleSync`；入口对象（JS）：`GM056.MuzzleSync`
- 标准逻辑入口：`standard/python/main.py`
- 标准界面入口：`standard/web/index.html`（不依赖服务器与外部库，双击即开）

主要操作（Python 写法 / JS 写法）：

| 用途 | Python | JS |
|---|---|---|
| 构造 | `create_muzzle_sync(config=None, with_defaults=True)` | `GM056.createMuzzleSync(config, withDefaults)` |
| 登记/查询/移除武器 | `register_weapon` / `get_weapon` / `list_weapons` / `remove_weapon` | `registerWeapon` / `getWeapon` / `listWeapons` / `removeWeapon` |
| 登记/移动/转身/换武器 | `set_actor` / `move_actor` / `set_facing` / `equip` | `setActor` / `moveActor` / `setFacing` / `equip` |
| 瞄准 | `set_aim(actor_id, angle=…, angle_deg=…, target={x,y})` | `setAim(actorId, {angle, angle_deg, target})` |
| 枪口世界坐标（渲染与出膛共用） | `muzzle_world(actor_id, opts)` | `muzzleWorld(actorId, opts)` |
| 开火出膛 | `fire(actor_id, opts)` | `fire(actorId, opts)` |
| 光束 / 火焰起点 | `beam(actor_id, {range, …})` | `beam(actorId, {range, …})` |
| 时间推进（后坐力/火光衰减） | `tick(dt)` | `tick(dt)` |
| 渲染只读视图 | `get_view(actor_id)` | `getView(actorId)` |
| 快照 / 事件 | `snapshot()` / `drain_events()` | `snapshot()` / `drainEvents()` |

所有失败返回 `{ok: false, reason: "…"}` 且零副作用（不改状态、不记事件、不推进统计）。

## 几何口径（核心，双语言逐行一致）

1. **握把（手位）**：`hand = actor.pos + (facing * hand.x, hand.y)`。`facing = ±1` 只镜像 x，y 不镜像。
2. **枪口**：武器局部坐标以握把为原点、枪口朝 `+x`。世界坐标：
   ```
   flip_y = -1  当 flip_y_left 且 cos(angle) < -1e-12；否则 +1
   tx = muzzle.x - recoil_px
   ty = muzzle.y * flip_y
   mx = hand.x + cos(angle) * tx - sin(angle) * ty
   my = hand.y + sin(angle) * tx + cos(angle) * ty
   ```
   朝左（`cos<0`）时上下翻转，握把始终在下方；`-1e-12` 阈值让正上/正下（90°/270°）不因浮点误差误翻。
3. **子弹头 = 枪口**：`fire()` 的每个子弹 `x/y` 直接取 `muzzle_world(recoil_px=0)` 的同一 `barrel` 枪口点，`angle` 为该枪口方向（基础瞄准角 + 枪管 `angle_deg` + 霰弹扇形偏移），`vx/vy` 沿该方向。渲染层画枪、画火光也读同一份 `get_view()`。
4. **瞄准角优先级**：`opts.angle / angle_deg` ＞ `opts.target`（从角色中心指向目标）＞ 角色 `aim_angle` ＞ 朝向默认（朝右 0°、朝左 180°）。`fire()` 默认把角色 `aim_angle` 转向本次开火方向（`turn:false` 可关）。
5. **贴脸截取**（`near_clamp`，默认开，需传 `target:{x,y,radius}`）：当枪口到角色中心的距离 > `到目标中心距离 - target.radius - clearance(默认4)` 时，出生点沿弹道截到 `角色中心 + 方向 * max(0, limit)`，避免枪口越过贴脸目标、子弹从目标背后出生打不中。被截的子弹 `clamped=true`，`muzzle` 字段仍记录原枪口。
6. **后坐力与火光**：开火后 `flash.t = flash_duration`；`get_view()` 的 `recoil_px = recoil * clamp(flash.t / flash.duration, 0, 1)`，画出来的枪和当前枪口 `view.muzzle` 一起沿枪管回缩，火光画在 `view.muzzle`；子弹出生在开火瞬间的静止枪口 `rest_muzzle`。`tick(dt)` 扣减 `flash.t`，归零后 `flash=null`、枪口回到 `rest_muzzle`。
7. **多枪管**：`muzzles[]` 可配多根枪管（每根可带 `angle_deg`）；多弹丸按 `i % 枪管数` 轮流从各枪管出膛。
8. **霰弹扇形**：`pellets > 1` 且 `spread_deg > 0` 时，第 i 发偏移 `-spread/2 + spread*i/(pellets-1)`；全部从同一枪口（单枪管时）出生。
9. **光束 / 火焰**：`beam()` 的 `origin` 与 `fire()` 用同一个静止枪口点，`end = origin + range * (cos angle, sin angle)`。

## 默认武器（内置 5 把示例，数值取自《萌怪围城》实机）

| id | 名称 | 手位 hand | 枪口 muzzles（局部） | pellets / spread | 备注 |
|---|---|---|---|---|---|
| `pistol` | 手枪 | (24, -8.6) | (27, -5) | 1 / 0° | 基础单发 |
| `rifle` | 步枪 | (24, -8.6) | (44, -4) | 1 / 0° | 长枪管 |
| `shotgun` | 霰弹枪 | (24, -8.6) | (40, -5) | 5 / 16° | 5 弹丸同一枪口扇形 |
| `twin_cannon` | 双管机炮 | (24, -8.6) | (32, -6) + (32, 6) | 2 / 0° | 双枪管交替出膛 |
| `staff` | 法杖 | (24, -8.6) | (42, -3) | 1 / 0° | 可接 `beam()` 光束起点 |

## 快速使用

Python：

```python
import importlib.util
spec = importlib.util.spec_from_file_location("gm", r"standard/python/main.py")
gm = importlib.util.module_from_spec(spec); spec.loader.exec_module(gm)

ms = gm.create_muzzle_sync()
ms.set_actor("hero", {"x": 0, "y": 0, "facing": 1, "weapon_id": "pistol"})
shot = ms.fire("hero", {"target": {"x": 60, "y": 0, "radius": 20}})   # 贴脸 → 自动截取
b = shot["bullets"][0]                                              # b["x"], b["y"] 就是子弹头出生点
view = ms.get_view("hero")                                          # 画枪/画火光的同一份枪口
```

浏览器 / Node：

```js
const { MuzzleSync, createMuzzleSync } = require("./standard/web/gm056_muzzle_sync_core.js");
const ms = createMuzzleSync();
ms.setActor("hero", { x: 0, y: 0, facing: 1, weapon_id: "pistol" });
const shot = ms.fire("hero", { target: { x: 60, y: 0, radius: 20 } });
const view = ms.getView("hero");
```

## 与其它通用模块的衔接

- `GM022 combat.hit`：把 `fire()` 产出的子弹 `x/y/angle/vx/vy` 交给 GM022 的弹道攻击实例做命中判定（本模块不判定命中）。
- `GM007 combat.damage`：命中后由 GM007 结算伤害（本模块不结算伤害）。
- `GM018 actor.art` / `GM021 actor.action`：人物位置、朝向、动作由它们驱动；每帧把位置/朝向同步给 `move_actor` / `set_facing`，渲染时读取 `get_view()` 的 `hand / angle / flip_y / recoil_px / muzzle / flash`。
- `GM008 scene.runtime`：场景坐标即本模块的 `x/y` 坐标系（2D 俯视角，原点左上、y 向下）。

## 单测

- Python：30/30（`python -m unittest discover -s tests -p "test_*.py"`）
- Node：30/30（`node tests/test_muzzle_sync_core.js`）
- 双核对拍：同一场景（转身 + 霰弹 + 贴脸 + tick + 再开火）Python 与 JS 快照/事件逐字段一致（6 位小数）
- 界面验收：无头 Edge 真实鼠标键盘回放 45/45 断言通过、0 控制台报错（5 把武器逐一切枪用空格/鼠标点击出手；逐枪管出生误差 0.00px——双管机炮两根枪管各对各的；后坐=设定值、火光计时=flash_duration；朝左翻转、贴脸截取、光束起点=枪口）
- 清单门禁：`ModulePackageManager.validate_manifest(GM056)` → `errors=[]`

## 来源与筛查判定

- 先用 `screen_existing_modules.py` 召回候选：最高分 `GM022 攻击判定 combat.hit`（纯数据命中判定，summary 明确「不做表现」，不产出握把/枪口几何）；`GM048` 是第一人称 3D 视图模型；其余不相关。
- AI 判定：2D 俯视角握把/枪口锚点与投射物出生点对齐不属于命中判定，也不属于第一人称，**新建 GM056**。
- 来源模块归并：`local:暗潮地牢/M036 武器外观绘制`、`local:暗潮试炼/M077 武器外观绘制`（`src/render/weaponArt.js`，参考其 `TIP` 枪口长度表与枪口火光锚点思路），在 `modules.json` 回挂 `generic_id = generic:muzzle-sync`。

## 边界与未包含

- 不做命中判定、伤害结算、冷却与弹药管理（归 GM022 / GM007 / 武器系统）。
- 不做逐帧动画、图集切帧与贴图加载（归 GM018 / GM026）。
- 不自动识别精灵图里的手位像素：`hand` 与每把武器的 `muzzles[]` 由接入方按自己的美术模型给出（本包默认值只是示例）。
- 不做抛物线、追踪弹转向、碰撞反弹与物理引擎（归投射物运动层）。
- 不做 3D / 第一人称（归 GM048）。
- 不做输入映射与操控（WASD/鼠标只是演示页的交互壳）。