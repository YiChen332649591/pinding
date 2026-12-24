# GM057 通用设置面板（settings.panel）标准包 v1.0.0

把《暗潮地牢》的设置面板做成跨游戏可复用的通用模块：**默认四项与暗潮地牢逐项一致**（音效、伤害数字、华丽特效、自动释放主动道具），金色标题 + 开关行 + 返回 + 底部说明的同款视觉，并通过 Web Storage 保存状态。宿主游戏可以只传自己支持的 `items`（例如只保留 `sound`），不出现假开关。

纯标准库 Python 入口与浏览器 / Node 通用 JS 核心口径一致，另附独立演示页与双语言单测。

## 包内容

- `module.json`（v2.0 标准包清单）
- `README.md`
- `standard/python/main.py`（`SettingsStore` / `create_store` / `build_view_model` / `toggle_setting` / `set_setting` / `demo_run`）
- `standard/web/gm057_settings_panel_core.js`（`GM057Settings.createStore` / `mount` / `buildViewModel` / `renderPanelHtml`）
- `standard/web/index.html`（暗潮同款设置面板演示页，`file://` 可直开）
- `tests/test_settings_panel.py`
- `tests/test_settings_panel_core.js`

## 能力与接口

- 接口 key：`settings.panel`（IF-101）
- 入口对象（JS）：`GM057Settings`；入口类（Python）：`SettingsStore`
- 默认存储 key：`gm057_settings_v1`（宿主可覆盖 `storageKey`）
- 默认四项（与《暗潮地牢》`showSettings` 逐项一致）：

| key | 标签 | 类型 | 默认值 | 副说明 |
|---|---|---|---|---|
| `sound` | 音效 | 开关 | 开 | — |
| `numbers` | 伤害数字 | 开关 | 开 | — |
| `fx` | 华丽特效 | 枚举 high/low | `high`（开） | 关闭可提升低端机流畅度 |
| `autoCast` | 自动释放主动道具 | 开关 | 关 | 敌人密集或血量低时自动使用 |

主要操作（JS 写法 / Python 写法）：

| 用途 | JS | Python |
|---|---|---|
| 纯函数：默认值 / 归一化 / 切换 / 设值 / 是否开 | `defaults` / `normalize` / `toggle` / `setValue` / `isOn` | `defaults` / `normalize_settings` / `toggle_setting` / `set_setting` / `is_on` |
| 只读视图 / 面板 HTML | `buildViewModel` / `renderPanelHtml` | `build_view_model` |
| 持久化 store | `createStore({storage, storageKey, items})` | `SettingsStore(storage=…, storage_key=…, items=…)` |
| store 读写 | `get` / `set` / `toggle` / `reset` / `replace` / `reload` / `subscribe` / `snapshot` | 同名 snake_case |
| 浏览器挂载 | `mount({doc, storage, storageKey, items, credit, onApply, onBack, onEvent, startOpen})` | —（Python 仅无界面逻辑） |

`mount()` 返回 `{open, close, isOpen, toggle, set, refresh, apply, getSettings, getViewModel, reset, destroy, overlay, store}`。点击开关即调用 `store.toggle` → `onApply(settings, {key, value, on, source:"toggle"})` 并重绘面板，同时触发 `onEvent({type:"setting_changed", …})`；点「返回」或按 Esc 调 `onBack(settings, {reason})`。样式全部以 `gm057-` 前缀隔离，`z-index:9999` 固定覆盖层，不影响宿主布局。

## 接入宿主示例（只保留音效项）

```js
const panel = GM057Settings.mount({
  items: [{ key: "sound", label: "音效", desc: "", kind: "bool", default: true }],
  storageKey: "mengguai_settings_v1",
  onApply(settings) { sfx.on = GM057Settings.isOn(settings, "sound"); }
});
document.getElementById("btnSettings").addEventListener("click", () => panel.open());
```

完整四项直接不传 `items`；挂载前请确保 `<script src="vendor/gm057_settings_panel_core.js"></script>`。

## 关键口径

1. **归一化**：缺省/非法值回落默认值；枚举项接受 `high/low` 或布尔（`true→high`、`false→low`）；布尔项强制转 bool。未知 key 的 `set/toggle` 返回 `{ok:false, reason:"unknown_key"}` 且零副作用；枚举非法值返回 `{ok:false, reason:"invalid_value"}`。
2. **持久化**：store 创建时读取存储（损坏 JSON / 非对象回落默认值），归一化后立即写回；`toggle/set/reset/replace` 均同步 `storage.setItem`；重建 store 读同一 `storageKey` 即恢复状态；`reload()` 重新从存储读取。
3. **事件**：`subscribe(fn)` 收到 `{type:"setting_changed", key, value, on, settings}` 或 `{type:"settings_reset"/"settings_replaced"/"settings_loaded", settings}`，返回退订函数。
4. **渲染**：面板结构为标题 `.gm057-h2` → 每项 `.gm057-tog`（`role="switch"`、`aria-checked`、开启加 `.on`）→ `.gm057-back` → `.gm057-credit`；所有文本做 HTML 转义；`credit` 为空不渲染底部说明。
5. **默认挂载行为**：`applyOnMount` 默认 true（挂载即调一次 `onApply` 让宿主同步音效/画质），`startOpen` 默认 false。`credit` 在 `mount` 里默认空，需要暗潮同款底部说明时显式传 `GM057Settings.DEFAULT_CREDIT`。

## 与其它通用模块的衔接

- `GM014` 设置功能盘点：明确「设置面板 UI」归独立模块，本模块即该面板。
- `GM016` 面板壳：宿主已有 PANELS 栈（如萌怪围城 / 三间地牢的暂停/开始浮层）时，设置面板用本模块自带 overlay 独立挂载，避免被暂停弹窗每帧 `sync` 覆盖；关闭后回到原游戏界面。
- `GM027` 音效合成：`onApply` 里把 `settings.sound` 同步到 `Sfx.on` 即可静音/恢复。
- 存档系统：本模块只持久化设置项（独立 key），不读写游戏进度存档。

## 单测

- Node：24/24（`node tests/test_settings_panel_core.js`）
- Python：19/19（`python tests/test_settings_panel.py`）
- 清单门禁：`ModulePackageManager.validate_manifest(GM057)` → `errors=[]`

## 来源与筛查判定

- 先用 `screen_existing_modules.py` 召回：`GM014 设置功能盘点` 明确设置面板 UI 归独立模块；`GM016` 是面板壳；`GM027` 是音效合成；均不含「设置开关页 + 状态保存」。
- AI 判定：**新建 GM057**，接口 `settings.panel`（IF-101），来源 `local:暗潮地牢/M037 游戏 UI` 与 `local:暗潮试炼/M078 游戏 UI`（`src/ui/ui.js` 的 `showSettings`），在 `modules.json` 回挂 `generic_id = generic:settings-panel`。

## 已接入宿主（2026-12-24 实测）

| 游戏 | 版本 | 存储 key | items | 入口 | 验收 |
|---|---|---|---|---|---|
| 萌怪围城 | v22 | `mengguai_settings_v1` | 仅 `sound` | 标题页「设置」按钮 `#btnSettingsTitle`；暂停弹窗「设置」按钮 `#btnSettingsPause`（放在继续游戏与放弃返回营地之间） | 无头 Edge 32/32，0 页面报错；`node test_core.js` 139 项全过 |
| 三间地牢 ARPG | v7 | `arpg_settings_v1` | 仅 `sound` | 开始界面「设置」按钮 `#btn-settings-title`；HUD 操作区「设置」按钮 `#btn-settings-hud`（暂停按钮左侧） | 无头 Edge 32/32，0 页面报错；`node test_dungeon_core.js` 15/15 全过 |

两游戏都把 `vendor/gm057_settings_panel_core.js` 作为普通脚本加载，挂载时只传自己支持的 `sound` 项（不出现假开关），`onApply` 里同步 `sfx.on`；设置面板打开时宿主键盘处理器直接返回，防止快捷键穿透。GM057 自带 overlay 不进 GM016 `PANELS` 栈，因此不会被暂停弹窗每帧 `sync` 覆盖；关闭设置后回到原暂停画面且游戏保持暂停。

## 边界与未包含

- 不负责具体设置项的业务实现（画质渲染、自动施放逻辑、音效播放）：只负责面板 UI、状态存储与 `onApply` 通知。
- 不读写游戏存档、不做云同步与账号体系。
- 不包含多语言切换与键位重绑定 UI（宿主可传自定义 `items` 扩展单项开关）。