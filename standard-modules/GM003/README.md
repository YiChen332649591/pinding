# GM003 角色属性（数值属性底座）· v2.0 标准包

通用模块 `GM003` 的 **v2.0 可拼装标准件**：`gameplug.module/2.0` 标准模块包，提供 `unit.stats`（IF-023）接口，含纯 Python 无界面逻辑入口、经典 JS 核心、单元测试与 HTML 演示界面。

- 契约 ID：`generic:unit-stats`
- 归属接口：`unit.stats`（`get` / `setBase` / `setBonus` / `addBonus` / `getPanelModel` / `formatBasisPoints` / `formatMultiplier`）
- 口径：base（基础）/ bonus（加成）/ final（最终）三段；所有百分比、概率、倍率均为万分比整数（分母固定 10000，禁止小数）：100=1%、500=5%、10000=100%（1.0 倍）、15000=150%（1.5 倍）；概率类 `crit_rate / tenacity / dodge` 封顶 0..10000，`crit_damage` 与 `*_bonus_pct` 可超过 10000
- 公式：`final = max(0, round((base + bonus) × (10000 + bonus_pct) / 10000))`
- 边界：碰撞体 / 胶囊体 / 受击盒 / 受击判定 / 无敌帧不属于本模块（2D 碰撞走 `grid.collision`）

## 目录

```
GM003/
  module.json
  README.md
  standard/python/main.py          # UnitStats / format_basis_points / format_multiplier / CLI
  standard/web/gm003_stats_core.js # 浏览器 / Node 通用经典 JS 核心（GM003Core）
  standard/web/index.html          # 独立演示界面（file:// 双击即开，加载 gm003_stats_core.js）
  tests/test_unit_stats.py         # 16 项 unittest
  tests/test_stats_core.js         # 14 项 Node 自测
```

## 无界面数值测试

```powershell
cd .\游戏登记汇总\模块包\通用模块\GM003
python standard\python\main.py demo
python tests\test_unit_stats.py
```

```python
import sys
sys.path.insert(0, r".\游戏登记汇总\模块包\通用模块\GM003\standard\python")
import main as gm003
st = gm003.UnitStats(base={"attack": 120, "defense": 60, "max_health": 1000})
st.add_bonus({"attack": 10, "attack_bonus_pct": 1500})
print(st.get()["final"])
print(st.get_panel_model())
```

## 经典 JS 核心（浏览器 / Node 通用）

`standard\web\gm003_stats_core.js` 是 UMD 经典脚本（浏览器挂 `globalThis.GM003Core`，Node 可直接 `require`），口径与 Python 版一致：`createUnitStats({ base, bonus, onChange })` 返回 `get / compute / setBase / setBonus / addBonus / subscribe / getPanelModel`（含蛇形别名）；导出 `BP_DENOMINATOR / RULES / BASE_DEFAULTS / BONUS_DEFAULTS / formatBasisPoints / formatMultiplier` 与 `UnitStats` 构造器。`standard\web\index.html` 已改为加载该核心，不再内联一份属性逻辑。

```powershell
node tests\test_stats_core.js
```

```javascript
const { createUnitStats } = require('./standard/web/gm003_stats_core.js');
const stats = createUnitStats({ base: { attack: 120, defense: 60, max_health: 1000 } });
stats.addBonus({ attack: 10, attack_bonus_pct: 1500 });
console.log(stats.get().final, stats.getPanelModel());
```

## 平台目录

`server.py` 的 `AssemblyManager._catalog_modules()` 自动扫描 `模块包/通用模块/GM*/module.json`，本包进入拼装目录：`key=generic:GM003`、`module_id=generic:unit-stats`、`provides=['unit.stats']`、`pluggable=true`、`readonly=true`（标准包只读，可复制为衍生模块后修改）。

## 界面

双击 `standard\web\index.html` 即开：8 项属性卡、base/bonus/final 明细表、默认基础/示例加成预设、基础与加成输入表单（setBase/setBonus/addBonus）、口径说明与变化事件日志（界面逻辑走 `gm003_stats_core.js`）。