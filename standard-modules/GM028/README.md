# GM028 中英文文案表（游戏内本地化与中英切换通用模块）

- 接口：`i18n.text`
- 版本：v2.0 标准包 · **1.1.0**（verified）
- 定位：给游戏内全部玩家可见文本做**中英文双语本地化**：文案键值表集中管理、运行中切换语言并立刻刷新界面、记住玩家上次语言、缺失文案回退，业务代码只写文本键不写死文案。
- 适用对象：三间地牢 ARPG、萌怪围城，以及所有需要中英切换的 HTML/Canvas 小游戏。

## 核心能力（v1.1.0 新增能力加粗）

1. `registerText` / `registerBatch` / `getText` / `t` / `setLanguage` / `listLanguages` / `fallback`
2. **语言切换通知**：`onChange(fn)` 订阅语言变化，返回取消订阅函数；切换语言自动通知所有监听器
3. **持久化**：构造时传 `{ storage, storageKey }` 自动恢复上次语言，`setLanguage` 自动写入；`restoreLanguage` / `persistLanguage` 可单独调用（localStorage 不可用时静默降级，不抛错）
4. **DOM 绑定**：`bindDom(root)` 扫描 `data-i18n` 文本、`data-i18n-attr` 多属性、`data-i18n-placeholder` / `-title` / `-aria-label` / `-alt`，切换语言自动刷新，`handle.unbind()` 解除
5. **语言下拉开关**：`mountSwitcher(container, { id, className, ariaLabel })` 一键在页面里生成中/英语言下拉框并双向同步
6. **批量与导出**：`registerBatch` 批量注册、`hasKey` / `unregisterText`、`exportTexts` 导出文案表用于打包或校对
7. **互切**：`toggleLanguage()` 按声明顺序在中/英之间轮换
8. 缺失语言回退默认语言，缺失键回退键名并累计 `misses`；`{name}` 占位符替换

## 标准包文件

- `module.json` — v2.0 清单（1.1.0）
- `README.md` — 本文件
- `standard/python/main.py` — 纯 Python 3 标准逻辑入口（与 JS 核心 API 对等，除 DOM 方法）
- `standard/web/gm028_i18n_text_core.js` — 浏览器 / Node 通用经典脚本（UMD，`window.GM028.TextTable`）
- `standard/web/index.html` — 可直接双击打开的演示页（模拟游戏内文案 + 语言下拉 + 实时状态）
- `tests/test_i18n_text.py` — Python 单测 18/18
- `tests/test_i18n_text_core.js` — Node 单测 19/19

## 接入游戏（三步）

### 1. 建表并注册中英文文案

```js
const i18n = new GM028.TextTable(
  { "zh-CN": "中文", en: "English" }, "zh-CN",
  { storage: window.localStorage, storageKey: "my_game.lang" }
);
i18n.registerBatch({
  "menu.start":    { "zh-CN": "开始游戏", en: "Start Game" },
  "hud.score":     { "zh-CN": "得分：{score}", en: "Score: {score}" },
  "hud.hp":        { "zh-CN": "生命", en: "HP" }
});
```

### 2. HTML 静态文案打标记，调一次绑定

```html
<button data-i18n="menu.start">开始游戏</button>
<input data-i18n-placeholder="game.mailPlaceholder" placeholder="输入兑换码…">
<span data-i18n-attr="title:menu.start;aria-label:menu.start"></span>
```

```js
const domBind = i18n.bindDom(document);   // 立即刷新 + 切换语言自动刷新
```

### 3. 加语言切换开关 + 刷新 Canvas 动态文本

```js
const select = i18n.mountSwitcher(document.getElementById("langSlot"), { id: "langSel" });
i18n.onChange(function (ev) {
  document.documentElement.lang = ev.language;   // 更新 <html lang>
  drawHud();                                     // Canvas 里用 i18n.t("hud.score", {score}) 重新绘制
});
```

- Canvas 内部文字无法用 DOM 标记：统一调 `i18n.t(key, vars)` 取值，在 `onChange` 里重绘。
- 存档、设置页里的语言项可调用 `i18n.setLanguage("en")`；弹窗/结算卡动态文本也在 `onChange` 里重建。
- 新开一个游戏时按 `storageKey: "<游戏名>.lang"` 区分，避免多个游戏互相串语言。

## 使用方式（不接游戏，单独跑）

- Python：`from standard.python.main import TextTable`（或按文件路径加载），运行 `python tests/test_i18n_text.py`。
- JavaScript：Node `require("./standard/web/gm028_i18n_text_core.js")`；浏览器加载核心脚本后用 `GM028.TextTable`。
- 演示页：浏览器打开 `standard/web/index.html`，下拉框或按钮切换中英，查看文字/占位符/`title` 同步刷新与刷新后语言保持。

## 验收记录

- 2026-12-24：JS 单测 19/19，Python 单测 18/18；无头 Edge 演示页 19 项断言全过（DOM 文案、placeholder、title 属性、变量文案、localStorage 持久化与恢复、按钮切回、互切、缺失键、重置），0 控制台报错。

## 边界

- 不做机器翻译、语言包网络下载、字体排版引擎、富文本渲染与 ICU 复数/日期规则（当前占位符仅 `{name}` 替换）。
- 不负责具体界面布局：界面壳归 GM016 等界面模块；本模块只管文案取用、语言切换、刷新和记忆。