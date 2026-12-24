# GM001 本地存档系统（存读档底座）· v2.0 标准包

通用模块 `GM001` 的 **v2.0 可拼装标准件**：`gameplug.module/2.0` 标准模块包，提供 `save.state`（IF-013）接口，含纯 Python 无界面逻辑入口、经典 JS 核心、单元测试与 HTML 演示界面。

- 契约 ID：`generic:save-core`
- 归属接口：`save.state`（`load` / `save` / `clear` / `listSlots`）
- 容错口径：缺档 → `not_found` + 默认值副本；损坏/非对象 → `corrupt` + 默认值副本；读失败 → `read_failed`；写失败 → `write_failed`；不抛异常
- 模式：`single` 单存档 / `multi` 多存档槽（键前缀 `<key>__<slot>`）

## 目录

```
GM001/
  module.json
  README.md
  standard/python/main.py          # SaveStore / MemoryStorage / JsonFileStorage / CLI
  standard/web/gm001_save_core.js  # 浏览器 / Node 通用经典 JS 核心（GM001Core）
  standard/web/index.html          # 独立演示界面（file:// 双击即开，localStorage + 内存兜底，加载 gm001_save_core.js）
  tests/test_save_store.py         # 20 项 unittest
  tests/test_save_store_core.js    # 21 项 Node 自测
```

## 无界面数值测试

```powershell
cd .\游戏登记汇总\模块包\通用模块\GM001
python standard\python\main.py demo
python tests\test_save_store.py
```

```python
import sys
sys.path.insert(0, r".\游戏登记汇总\模块包\通用模块\GM001\standard\python")
import main as gm001
store = gm001.SaveStore(key="my_save", defaults=lambda: {"meta": {}, "best_score": 0})
store.save({"meta": {"level": 2}, "best_score": 120})
print(store.load())
print(store.list_slots())
```

## 经典 JS 核心（浏览器 / Node 通用）

`standard\web\gm001_save_core.js` 是 UMD 经典脚本（浏览器挂 `globalThis.GM001Core`，Node 可直接 `require`），与 Python 版同一容错口径：`createSaveStore({ key, version, slotMode, defaults, validate, storage, now, onEvent })` 返回 `load / save / clear / listSlots`（含 `list_slots` 别名）；另导出 `createMemoryStorage()` 与 `SaveStore` 构造器。`standard\web\index.html` 已改为加载该核心，不再内联一份存档逻辑。

```powershell
node tests\test_save_store_core.js
```

```javascript
const { createSaveStore, createMemoryStorage } = require('./standard/web/gm001_save_core.js');
const store = createSaveStore({ key: 'my_save', storage: createMemoryStorage(), defaults: () => ({ best_score: 0 }) });
store.save({ best_score: 10 });
console.log(store.load());
```

## 平台目录

`server.py` 的 `AssemblyManager._catalog_modules()` 自动扫描 `模块包/通用模块/GM*/module.json`，本包进入拼装目录：`key=generic:GM001`、`module_id=generic:save-core`、`provides=['save.state']`、`pluggable=true`、`readonly=true`（标准包只读，可复制为衍生模块后修改）。

## 界面

双击 `standard\web\index.html` 即开：存档键/模式/槽位/payload 编辑，读取、保存、列表、删除按钮，存档槽表与事件日志（界面逻辑走 `gm001_save_core.js`）。