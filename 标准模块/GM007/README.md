# GM007 战斗结算（战斗与受击通用模板）· v2.0 标准模块包

> schema `gameplug.module/2.0` · id `generic:combat-core` · version `1.1.0` · 只读可拼装标准件

## 定位

所有战斗伤害 / 治疗 / 护盾 / 受击状态的通用结算底座：**伤害统一走 `apply_damage` 单一出口，运行时单位状态进 `combat.unit`，渲染层只读 `get_view_state()` / `combat.view`**。

- **伤害暂定池**：物理伤害 + 法术伤害 + 真实伤害（固定伤害）；`base_damage` / `amount` 继续作为物理伤害兼容入口。物理 + 法术部分吃暴击、防御、增伤/易伤；真实伤害保持固定。
- **结算顺序按游戏而定**：`pipeline` 可排列 `crit / dodge / defense / bonus`；默认暂定 `暴击 → 闪避 → 防御 → 增伤/易伤`，可按游戏改为闪避先、暴击后，或开启 `crit_guarantees_hit` 让暴击跳过闪避。暴击减免、抗性、百分比暴击等特殊规则后续按需求扩展。
- **核心接口常开**：`combat.damage`、`combat.unit`、`combat.view`
- **表现边界**：`hit_flash` 与 `floating_texts` 只给提示数据；`feel` 插槽（`combat.feel`）只预留打击感 6 层表现接口（命中时停 / 镜头震动 / 受击闪白 / 击退 / 粒子 / 伤害数字 / 分层音效），做不做另说，核心不实现动画 / 特效 / 音效。
- **逻辑 / 渲染分离**：逻辑层负责结算顺序、概率、数值、护盾、死亡与统计；渲染层只读状态快照和事件流
- **来源**：`warriorjs M163 近战攻击`（core）、`warriorjs M150 单位基类`（reference）、`mage M223 战斗与伤害结算`（reference）；不改原游戏源码与原模块。

## 文件结构

```text
GM007/
├─ module.json                         ← 清单（id generic:combat-core）
├─ README.md
├─ standard/
│  ├─ python/main.py                   ← Python 标准逻辑入口（纯标准库，无界面）
│  └─ web/
│     ├─ gm007_combat_core.js          ← JS 核心（经典脚本，浏览器 file:// 与 Node 通用，暴露 GM007Core）
│     └─ index.html                    ← 独立演示界面（file:// 双击即开）
└─ tests/test_combat_module.py         ← 32 项 unittest
```

## 暂定结算链（10 条规则）

1. **统一伤害出口**：`apply_damage(source_id, target_id, options)`；伤害池 = 物理 + 法术 + 真实（固定）；`physical_damage` / `magic_damage` / `true_damage` / `fixed_damage` 可分别传，未传 `physical_damage` 时 `base_damage` / `amount` 按物理兼容，否则取来源 `attack`。
2. **可配置顺序**：系统级 `CombatSystem({"pipeline": [...]})` 或单次 `options.pipeline` 排列 `crit / dodge / defense / bonus`；默认暂定 `crit → dodge → defense → bonus`。不传即用暂定顺序，游戏有特殊规则再改。
3. **暴击判定**：`roll < crit_rate / 10000` 判暴击，物理 + 法术部分乘 `crit_damage / 10000`（四舍五入，默认 `crit_damage=15000`）；`crit_override` 可固定分支。
4. **闪避判定**：`roll < dodge / 10000` 判闪避，返回 `is_dodged=true`、`amount=0`、`reason="dodged"`，发 `damage_dodged`；`dodge_override` / `guaranteed_hit` 可固定分支；`crit_guarantees_hit=true` 且已暴击时跳过闪避。
5. **减防御**：只作用物理 + 法术，`max(1, 当前可修正伤害 − target.defense)`；真实伤害不吃防御。
6. **增伤 / 易伤**：`round_half_up(可修正伤害 × (10000 + damage_bonus_bp + damage_taken_bp) / 10000)`，最低 1；再加回固定的真实伤害；`amount` 是护盾前最终伤害。
7. **护盾吸收**：`shield_absorbed` 先扣护盾，剩余 `hp_damage` 再扣 HP；两者分开记录。
8. **扣血与死亡**：HP 从正数降到 0 触发 `killed=true`、`overkill` 记录溢出伤害并发 `unit_died`；之后 `apply_damage` / `heal` 返回 `ok=false`、`reason="target_dead"`，死亡事件只触发一次。
9. **无敌格挡与提示**：`set_invulnerable(enabled, duration)` 开启无敌，受击返回 `blocked=true`、`reason="invulnerable"`、发 `damage_blocked`；`duration>0` 由 `tick(delta)` 倒计时到期并自动解除（发 `invulnerability_ended`）；命中后给 `hit_flash` 与 `floating_texts` 提示数据。
10. **插槽默认关闭**：`stats / status / weapon / skill / audio` 5 个可选插槽 + 预留 `feel` 插槽默认全部关闭，核心不绑定任何插槽也能独立运行；所有返回快照均为深拷贝。

**万分比整数口径**：`crit_rate / crit_damage / dodge / damage_bonus_bp / damage_taken_bp` 用万分比整数（分母 10000，15000 = 1.5×）。

## 输入 / 输出

- **DamageResult 输出**：`ok / source_id / target_id / amount / base_damage / physical_damage / magic_damage / true_damage / pipeline / pre_crit_damage / is_crit / is_dodged / blocked / reason / crit_multiplier / defense_reduction / damage_bonus_bp / damage_taken_bp / shield_absorbed / shield_before / shield_after / hp_damage / hp_before / hp_after / overkill / killed / damage_type / tags / seq`；保留 IF-007 四基础字段 `source_id / target_id / amount / is_crit`。
- **CombatUnitState**：`id / name / team(player/enemy/neutral) / hp / max_hp / shield / alive / invulnerable / invulnerable_remaining / stats{attack, defense, crit_rate, crit_damage, dodge, tenacity} / hit_flash / floating_texts[]`。
- **CombatViewState**：`system_id / tick / units[] / totals{damage_dealt, shield_absorbed, healed, kills, dodges, blocks, attacks, shoves} / float_texts[]`。
- **随机源**：`CombatSystem(options)` 支持 `seed`（内置 LCG，与 Python / JS 同序列）或 `rng`（可调用对象 / 带 `next()` 的自定义对象）；`reset()` 会复位种子。
- **成功 / 失败**：失败返回 `{ok: false, reason}`，不产生副作用；可能原因 `unknown_target / unknown_source / target_dead / invalid_unit / missing_caster / no_target` 等。

## 6 个可选插槽（默认关闭）

| 插槽 | 接口 | 可接模块 | 说明 |
| --- | --- | --- | --- |
| `stats` | `unit.stats` | GM003 | 攻击 / 防御 / 暴击 / 闪避 / 暴伤等属性来源 |
| `status` | `combat.status` | G001 / M021 | 冻结 / 眩晕 / 易伤等状态（核心只发伤害与死亡事件） |
| `weapon` | `combat.weapon` | G001 / M022 | 武器 / 弹道命中前运动与碰撞；命中后调用 `apply_damage` |
| `skill` | `skill.unit` | GM006 | 技能释放与冷却；核心通过 `apply_skill_release` 消费 `skill_released` |
| `audio` | `audio.cue` | G001 / M006 | 命中 / 暴击 / 闪避 / 击杀音效 cue |
| `feel` | `combat.feel` | 表现层（预留，`status=reserved`） | 打击感 6 层提示预留接口：命中时停 / 镜头震动 / 受击闪白 / 击退 / 粒子 / 伤害数字 / 分层音效；只定义契约，不实现表现 |

用法：`bind_slot(key, adapter)` 绑定 → `enable_slot(key)` 启用（或 `enable_slot(key, adapter)` 一步完成）→ `invoke_slot(key, method, args)` 调用；`disable_slot` 保留绑定、`unbind_slot` 保留启用状态；不打开不强制连线，核心没有插槽也能独立跑。

## 怎么用

### Python（无界面逻辑入口）

```powershell
python ".\游戏登记汇总\模块包\通用模块\GM007\standard\python\main.py" --demo
```

```python
from main import create_combat_system

sys = create_combat_system({"seed": 20261219, "system_id": "demo"})
sys.add_unit("sword", {"team": "player", "max_hp": 140, "attack": 24, "defense": 4, "crit_rate": 3500, "crit_damage": 16000})
sys.add_unit("guard", {"team": "enemy", "max_hp": 180, "shield": 30, "defense": 6, "dodge": 800})

r = sys.apply_damage("sword", "guard", {"base_damage": 24, "crit_override": True, "dodge_override": False})
# r["is_crit"]=True, r["amount"]=32, r["shield_absorbed"]=30, r["hp_damage"]=2, hp 180→178

# 物理 10 + 法术 6 + 真实 5；默认暂定顺序：暴击→闪避→防御→增伤
mixed = sys.apply_damage("sword", "guard", {
    "physical_damage": 10, "magic_damage": 6, "true_damage": 5,
    "crit_override": False, "dodge_override": False,
})
# 物理+法术 16 减防御 6 = 10，真实 5 固定，amount = 15

# 按游戏改顺序：闪避先、暴击后；暴击必命中可开 crit_guarantees_hit
sys2 = create_combat_system({"pipeline": ["dodge", "crit", "defense", "bonus"], "crit_guarantees_hit": True})

skill_payload = {"caster_id": "sword", "skill_id": "heavy_strike", "effects": [{"type": "damage", "damage": 45}]}
out = sys.apply_skill_release(skill_payload, target_ids=["guard"])
```

### JavaScript（核心 / 独立界面）

- 核心：`standard/web/gm007_combat_core.js` 以经典脚本加载，暴露 `window.GM007Core`（Node 下 `module.exports`）；提供 `CombatSystem / createCombatSystem / RandomSource / roundHalfUp / bpApply / normalizePipeline / normalizeUnit / extractStats / DEFAULT_DAMAGE_PIPELINE / PIPELINE_STAGES / BP_DENOMINATOR`，方法同时支持 snake_case 与 camelCase。
- 界面：直接双击 `standard/web/index.html`（经典脚本，`file://` 可开），或在平台模块库点「打开界面」。界面含 3 张战斗单位卡（剑士 / 地牢守卫 / 骷髅弓手）、普通攻击、必定暴击、测试闪避、技能伤害 45、敌人反击 22、治疗 35%、加护盾 25、无敌 2 秒、推进 0.5 秒、重置按钮、结算明细与公式、6 格统计、单位状态只读表、事件流、6 个插槽开关（含预留 `feel`）；通过 `window.__GM007Demo` 暴露 system / 选中目标 / 最近结果 / 事件流供验收脚本读取。

### 常见扩展

- **新增单位**：`add_unit({...})`，id 唯一；也可 `remove_unit` 移除。
- **接 GM003 属性**：把 `get_state()` 的 `final` 传给 `set_stats(target_id, stats)`，伤害公式自动用新属性。
- **接 GM006 技能**：订阅 `skill_released`，把事件 payload 交给 `apply_skill_release(payload, caster_id, target_ids)`；`damage / aoe_strike / explode / heal / heal_pct` 自动转结算（伤害 effect 可带 `physical_damage / magic_damage / true_damage / fixed_damage`），其他 effect 记入 `skipped_effects`。
- **改公式 / 顺序**：优先用 `pipeline` 与 `crit_guarantees_hit` 调整暂定流程；更特殊的暴击减免 / 抗性 / 百分比暴击等后续扩展或复制标准包为衍生模块后修改，不直接改只读标准包。

## 平台与登记

- 平台目录：`server.py` 的 `_catalog_modules()` 自动扫描 `模块包/通用模块/GM*/module.json`，本包以 `key=generic:GM007`、`source=generic`、`pluggable=true`、`readonly=true` 进入拼装目录。
- 配方：`游戏登记汇总/拼装配方/gm007-combat-core.json`（节点 `generic:GM007`，默认示例参数）。
- 接口：`interfaces.json` 中 `IF-007 combat.damage`（v1.2）保留原四字段并记录伤害池 / pipeline 扩展；`IF-030 combat.unit`、`IF-031 combat.view`；新增 `IF-032 combat.feel`（预留），共 32 条。
- 来源模块回挂：`modules.json` 的 M163 / M150 / M223 增加 `generic_id: generic:combat-core`（其他字段不动）。

## 验证

- Python unittest：`32/32` 通过（`tests/test_combat_module.py`，含伤害池 / 真实固定 / pipeline 顺序 / crit_guarantees_hit / 预留 feel 插槽）。
- JS 核心自测：Node v22 `20/20` 通过（`selftest_gm007.js`，工作区临时脚本，不交付）。
- 无头 Edge `file://` 界面验收：`23/23`，0 控制台报错（`verify_gm007_standard_web.mjs`，工作区临时脚本，不交付）；截图存工作区 `verify_gm007_standard_web/`。
- `ModulePackageManager.validate_manifest(GM007)` → `errors=[]`；`validate_generic_modules.py` 通过（7 个通用模块 / 23 条来源回挂）；`validate_modules.py` 通过（7 项目 / 303 模块）。
- 平台目录 `GET /api/assembly/catalog`：summary `generic_modules=7, composable=58, pluggable=9, readonly=9`，`generic:GM007` 可发现且 `pluggable=true`、`readonly=true`、`package_ui_path=游戏登记汇总/模块包/通用模块/GM007/standard/web/index.html`；配方预演 `POST /api/assembly/preview` 返回 `ok=true / valid=true`；`GET /api/assembly/recipes` 已收录 `gm007-combat-core`。

## 边界

- 不含动画、受击特效、飘字排版、屏幕震动、击退、粒子、音效播放；`feel`（`combat.feel`）只预留契约，`hit_flash` / `floating_texts` 只是提示数据。
- 不含攻击范围 / 朝向 / 弹道飞行 / 碰撞检测；命中后再调用 `apply_damage`。
- 不含状态效果（眩晕 / 冻结 / 易伤 / 持续伤害）；留给 `status` 插槽与后续通用状态模块。
- 不含属性成长 / 装备加成公式；属性来自单位自带 `stats` 或 GM003 `unit.stats` 的 `final`。
- 伤害类型暂定为物理 + 法术 + 真实（固定）；暴击减免、抗性、百分比暴击等暂未实现，后续按特殊需求扩展；`pipeline` 当前支持 `crit / dodge / defense / bonus` 四个阶段重排。
- 不含多段攻击 / 连击 / 反击 / 吸血 / 反伤等复合战斗规则；当前只提供标准伤害、治疗、护盾、无敌格挡与技能释放转结算。
- 不含联机 PVP 权威时钟 / 延迟补偿 / 服务端反作弊；单机权威结算底座。

## 借鉴/引用记录

- 本包为自研实现，参考来源结构：warriorjs `libs/abilities/src/Attack.ts`（攻击触发伤害事件）、`libs/core/src/Unit.ts`（单位生命 / 受击 / 事件模型）、mage `Mage/src/main/java/mage/game/combat`（战斗伤害集中结算与防止/替代效果顺序）；未复制其实现代码。
- 抖音【还没醒er】《Godot打击感怎么做?把这一刀拆成6层》（`https://v.douyin.com/KxyZBB4fV6E/`）：仅作为 `combat.feel` 预留接口的 6 层表现字段参考（命中时停 / 镜头震动 / 受击闪白 / 击退 / 粒子 / 伤害数字 / 分层音效），只读拆解、未采用其代码；许可未确认，仅作字段命名参考，不默认复制或商用。
- 来源模块见 `GM007.json` 的 `sources`；原游戏源码与许可证归原作者所有，本包不包含第三方源码。