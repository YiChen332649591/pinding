---
name: gameplug-i18n-migrate
display_name: 硬编码文案抽表接入 GM028
description: 把游戏项目里写死的中文文案抽成 GM028 中英文文案表并接入语言切换。适用于用户说「把硬编码文案转成语言表 / 接入 GM028 做中英切换 / 抽文案做多语言 / 检查还有没有写死的中文」等场景；负责扫描硬编码、建文案键表、替换静态 DOM 与动态 Canvas 文案、语言切换与验收，不负责改玩法或视觉设计。
---

# 游戏插拔平台 · 硬编码文案抽表接入 GM028（`gameplug-i18n-migrate`）

**GM028 只负责运行时的文案表、语言切换和界面刷新；把写死的文案扫出来、建键、替换成 `i18n.t(...)` 是 AI 的改造工作，就是本技能。**

本文路径均相对仓库根目录（`.`）；目标项目根目录记为 `<项目根>`。

## 铁律

1. **默认中文完全不变**：改造后不改默认文案、变量结果、布局和玩法；只把硬编码换成查表。
2. **只抽玩家可见文本**：日志 `console.log`、代码注释、调试文本、URL、存档键、CSS 类名、模块名、数据键名不抽。
3. **单一文案来源**：所有键集中在一个 `i18n/gm028_texts.js`，业务代码只写键，不散落多处注册。
4. **键名不用中文、不用序号**：统一 `领域.对象.字段`，如 `menu.start`、`hud.score`、`dialog.shop.buy`。
5. **带变量的句子用占位符**：如 `得分：{score}` / `Score: {score}`，禁止把中文句子拆成几段拼起来翻译。
6. **不静默漏译**：必需语言（默认 `zh-CN`、`en`）缺键或空字符串算失败；缺翻译先补上再交付。
7. **只动目标项目**：不修改 `GM028` 标准包核心，不顺手改别的界面或玩法。
8. **先扫后改、改完再扫**：改完必须扫描零硬编码残留（白名单除外）+ 覆盖校验通过 + 真实切换语言验收。

## 标准包位置

- 契约与 API：`游戏登记汇总/模块包/通用模块/GM028/README.md`、`module.json`（接口 `i18n.text`）。
- 浏览器核心：`游戏登记汇总/模块包/通用模块/GM028/standard/web/gm028_i18n_text_core.js`。
- 演示页：`游戏登记汇总/模块包/通用模块/GM028/standard/web/index.html`。

## 第 1 步：确认项目与 GM028 是否已接入

1. 确认目标项目根（通常 `导出包/...` 或 `游戏库/...` 或用户指定目录），读项目入口 `index.html` 和主 JS。
2. 查项目里有没有 GM028 核心：`vendor/GM028/gm028_i18n_text_core.js`、`标准模块/GM028/...` 或 `index.html` 已引用 `gm028_i18n_text_core.js`。
3. 没接入时：把标准包核心原样复制到 `vendor/GM028/gm028_i18n_text_core.js`，在 `index.html` 中**先于**业务脚本引入：
   ```html
   <script src="vendor/GM028/gm028_i18n_text_core.js"></script>
   ```
   核心保持原样，不改内部实现；项目已有别的放置习惯（如 `标准模块/GM028/`）就沿用项目习惯。

## 第 2 步：扫描硬编码候选

```powershell
python skills/gameplug-i18n-migrate/scripts/scan_hardcoded_text.py "<项目根>" --out "<项目根>\i18n_scan_report.json"
```

脚本扫描 `.html/.htm/.js/.mjs/.css`，列出候选：`html-text`（HTML 文本）、`attr:placeholder/title/aria-label/alt`、`js-string`、`css-content`。默认跳过 `vendor/`、`GM028/`、`i18n/`、`node_modules/`、`构建目录` 等。

- 逐条判断是否玩家可见：菜单、按钮、标题、HUD、提示、弹窗、结算、道具/技能名和说明、Canvas 绘制文字 → **抽**。
- `console` 日志、异常信息、注释、`localStorage` 键、URL、内部 ID/状态键 → **不抽**。
- 确实不用抽的少量中文（品牌名、专有名词）写进白名单文件 `i18n/allow_hardcoded.txt`（每行一个正则，`#` 开头为注释），复扫时用 `--allow "i18n/allow_hardcoded.txt"`。

## 第 3 步：建文案表

新建 `<项目根>/i18n/gm028_texts.js`，内容必须是**严格 JSON 对象**（键和字符串都用双引号、无尾逗号），便于脚本校验：

```js
window.GM028_TEXTS = {
  "menu.start": { "zh-CN": "开始游戏", "en": "Start Game" },
  "hud.score": { "zh-CN": "得分：{score}", "en": "Score: {score}" },
  "dialog.shop.buy": { "zh-CN": "购买", "en": "Buy" }
};
```

- `zh-CN` 必须与改造前页面上的原中文逐字一致。
- `en` 填准确英文；拿不准的专有名词保持项目既有译法，缺译不要交付。
- 每个键在表里只出现一次；占位符 `{name}` 在各语言中集合必须一致。
- 如项目规范要求拆成两个文件，可用 `i18n/gm028_texts.json`（同样结构），并在页面里通过内联脚本赋值给 `window.GM028_TEXTS`；优先单文件，双击 `file://` 打开也能用。

## 第 4 步：注册并接上

在 `index.html` 里按顺序加载：GM028 核心 → `i18n/gm028_texts.js` → 业务脚本；在业务脚本最前面（第一次渲染前）注册：

```js
const i18n = new GM028.TextTable(
  { "zh-CN": "中文", en: "English" },
  "zh-CN",
  { storage: window.localStorage, storageKey: "<游戏名>.lang" }
);
i18n.registerBatch(window.GM028_TEXTS);
```

- `storageKey` 每个游戏独立，避免多个小游戏串语言。
- 已有全局 i18n/语言变量就复用同一个实例，不要再建第二个 `TextTable`。

## 第 5 步：替换硬编码

### 1. 静态 HTML

保留原中文作为无脚本兜底，加 `data-i18n` 键；属性按类型加标记：

```html
<button data-i18n="menu.start">开始游戏</button>
<input data-i18n-placeholder="game.mailPlaceholder" placeholder="输入兑换码…">
<span data-i18n-title="menu.start" title="开始游戏"></span>
<span data-i18n-attr="title:menu.start;aria-label:menu.start"></span>
```

注册后调用一次：`i18n.bindDom(document);`

### 2. 动态 DOM 与弹窗

把字符串替换为 `i18n.t("key", { name: value })`，用 `textContent` 写入；切语言后重渲染动态内容：

```js
i18n.onChange(function (ev) {
  document.documentElement.lang = ev.language;
  renderDialog();
});
```

### 3. Canvas / 绘图文字

Canvas 不能用 `data-i18n`：绘制时统一 `i18n.t("hud.score", { score })`，在 `onChange` 里重绘 HUD/场景文字：

```js
i18n.onChange(function () { drawHud(); drawScene(); });
```

### 4. 拼接禁忌

`"剩余 " + n + " 次"` 改成 `i18n.t("hud.rest", { n })`，表里写 `剩余 {n} 次` / `{n} left`；不要保留半截中文拼接。

## 第 6 步：语言切换开关

- 页面有设置区时：`i18n.mountSwitcher(document.getElementById("langSlot"), { id: "langSel" });`。
- 已有自定义语言按钮/下拉就调用 `i18n.setLanguage("en")` / `i18n.toggleLanguage()`，不重复造控件。
- `onChange` 里同步 `document.documentElement.lang = ev.language`，并重绘 Canvas、弹窗、顶部状态栏等动态文本。

## 第 7 步：验收（必须全过）

1. **复扫零残留**：
   ```powershell
   python skills/gameplug-i18n-migrate/scripts/scan_hardcoded_text.py "<项目根>" --allow "<项目根>\i18n\allow_hardcoded.txt" --fail-on-found
   ```
   候选应为 0；白名单里的每个正则都要在报告/说明里写清理由。
2. **文案表覆盖校验**：
   ```powershell
   python skills/gameplug-i18n-migrate/scripts/check_i18n_coverage.py "<项目根>" --table "i18n/gm028_texts.js" --strict
   ```
   要求：使用到的键全部存在、`zh-CN`/`en` 都不缺、占位符一致、没有多余未用键（确实预留的键说明理由）。
3. **真实运行**：
   - 默认打开中文，页面与改造前逐项一致；
   - 切到 English，全部静态/动态文案刷新且无中文残留（白名单除外）、无布局溢出；
   - 刷新后语言保持；切回中文正常；
   - 控制台 0 报错。
4. **交付**：报告改了哪些文件、键数、替换处数、白名单残留数；按 `deliver-changed-files` 用 `present_files` 发出改动文件卡片。

## 常见问题

| 现象 | 原因 | 处理 |
| :--- | :--- | :--- |
| 切语言后弹窗/Canvas 还是中文 | 只在启动时渲染一次，没监听 `onChange` | 在 `onChange` 里重绘动态部分 |
| `data-i18n` 元素切换后空白 | 键不存在或注册顺序在 `bindDom` 之后 | 先 `registerBatch` 再 `bindDom`；用覆盖脚本查缺键 |
| 英文句子单词顺序不对 | 把中文句子拆成多段拼接翻译 | 改成一个带 `{占位符}` 的完整句子 |
| 多个小游戏互相串语言 | `storageKey` 相同 | 改为 `<游戏名>.lang` |
| 校验脚本报文案表解析失败 | JS 对象用了单引号、尾逗号或未加引号的键 | 改成严格 JSON 对象写在 `window.GM028_TEXTS = { ... };` 里 |