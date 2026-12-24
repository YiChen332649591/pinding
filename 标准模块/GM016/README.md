# GM016 通用面板（面板壳与页面栈通用模板）v0.1.0

> 通用标准模块 · 只读可拼装 · 接口 `IF-051 panel.host` / `IF-052 panel.stack` / `IF-053 panel.view` · 核心 `requires=[]`

## 一句话

把「一个界面面板」抽象成可注册的 `PanelDef` 加上一个运行时**单栈页面栈**，统一管理面板定义、打开 / 关闭 / 聚焦 / toggle、模态阻断、标题栏 / 内容插槽 / 动作栏、关闭策略、动作意图、只读 `PanelViewState` 与事件；**不保存设置值、不做表单校验、不碰存档、不执行业务、不做主题 / HUD / 路由 / 具体业务面板**。

## 为什么做它

GM014 管设置真源，GM015 管 Schema 表单体与草稿，但「弹窗 / 模态壳、页面栈、标题栏、动作栏、栈叠与焦点回退」此前留给每个宿主各自重写。跨 7 个游戏扫描后看到：存档界面管理器、设置窗口外壳、确认框、调试浮层、抽屉列表反复出现同一套生命周期问题——重复打开、模态遮挡下层、ESC 误关、动作按钮直接耦合业务。GM016 把这一层做成标准和最小绑定层，内容通过适配器插入，外壳和业务彻底分开。

## 接口

- `IF-051 panel.host`：PanelDef 注册、打开 / 关闭 / 聚焦 / toggle、内容更新、动作意图、事件、只读视图。
- `IF-052 panel.stack`：单栈单实例、模态阻断、焦点回退、栈查询。
- `IF-053 panel.view`：只读 `PanelViewState`（`gameplug.panel_view/1.0`）。

详细字段见 `游戏登记汇总/interfaces.json` IF-051～IF-053。

## 数据模型

### 1. `PanelDef`（`gameplug.panel_def/1.0`）

| 字段 | 类型 | 默认 | 说明 |
| --- | --- | --- | --- |
| `schema` | string | 可省略 | 若提供必须等于 `gameplug.panel_def/1.0` |
| `id` | string | 必填 | 唯一面板 ID，非空非纯空白 |
| `title` / `description` | string | `""` | 标题与说明 |
| `kind` | string | `"modal"` | `modal` / `drawer` / `floating` |
| `modal` | bool | `kind !== "floating"` | `modal` 强制 true；`drawer` 默认 true；`floating` 默认 false |
| `width` / `height` | number\|string\|null | 按 kind | modal `480px/auto`、drawer `420px/100vh`、floating `320px/auto`；正有限数字按 px |
| `position` | `{x,y}\|null` | `null` | 仅 floating 使用 |
| `closable` | bool | `true` | false 时 `request_close` 一律 `not_closable` |
| `backdrop_close` | bool | 跟随 `modal` | 遮罩点击是否关闭 |
| `escape_close` | bool | 跟随 `closable` | ESC 是否关闭 |
| `content` | `PanelContent` | 空内容 | 默认内容，打开时可用 `options.content` 覆盖 |
| `actions` | `PanelActionDef[]` | `[]` | 底部动作栏，id 面板内唯一 |
| `meta` | object | `{}` | 宿主自定义 JSON 对象 |

未知字段 / 类型错误 → `invalid_panel_def` 并带 `field`。

### 2. `PanelContent`

固定包含五个键：`type`（`empty / form / custom`，默认 `empty`）、`renderer`（string\|null；`form` 默认 `"form.renderer"`）、`view`（object\|null，通常放 GM015 `get_view_model()` 快照）、`data`（任意 JSON 值）、`meta`（JSON 对象）。`form` 只是语义约定，核心不 import GM015；`data/view/meta` 必须 JSON 兼容（拒绝函数、循环引用、NaN/Infinity）。

### 3. `PanelActionDef`

`id`（必填唯一）、`label`（必填非空）、`kind`（`primary / secondary / danger / ghost`，默认 secondary）、`disabled`（默认 false）、`visible`（默认 true）、`payload`（任意 JSON，默认 null）。`visible=false` 不渲染且不可请求；动作**不自动关闭**面板。

### 4. `PanelViewState`（`gameplug.panel_view/1.0`）

顶层：`schema / schema_version / module_id / version / revision / active_panel_id / input_blocked / stack / summary`。

- `stack[]`（底 → 顶）：`panel_id / title / description / kind / modal / layout{width,height,position} / closable / backdrop_close / escape_close / content / actions / meta / is_active / blocked`
- `summary`：`registered_count / open_count / modal_open_count / blocked_count / stack_depth`
- 每次 `get_view_model()` 深拷贝，外部修改不影响内部。

## 核心 API（Python `PanelHost` / JS `PanelHost`，JS 同时提供 camelCase）

### 构造与注册

- `create_panel_host()` / `createPanelHost()` / `PanelHost()` 创建空宿主
- `register_panel(def)` → `{ok, panel_id}`；失败零副作用
- `get_panel_def(panel_id)`（未注册返回 null，深拷贝） / `list_panel_defs()`

### 打开 / 切换 / 关闭

- `open_panel(panel_id, options?)`：`options` 仅允许 `{content?}`；新开压栈并成为活动面板；已开且非活动未阻塞 → 聚焦提升；已是活动面板 → `already_open:true, focused:false` 无事件；被阻塞 → `panel_blocked`；有模态时开非模态 → `modal_blocking`
- `toggle_panel(panel_id, options?)`：未开 → 打开；已开且活动 → `request_close(panel_id,"close_button")`；已开非活动 → 聚焦
- `request_close(panel_id=null, reason="close_button")`：UI 关闭意图，reason 只允许 `close_button / backdrop / escape`，受 `closable / backdrop_close / escape_close` 约束
- `close_panel(panel_id=null, reason="program")`：宿主 / 动作后关闭，reason 只允许 `program / action`，绕过 UI 策略且可关闭被阻塞面板
- 关闭活动面板后 `panel_closed` →（栈非空）`panel_focused(cause="close")`

### 焦点 / 内容 / 动作

- `focus_panel(panel_id)`：被阻塞返回 `panel_blocked`；非活动未阻塞面板提升到栈顶，`panel_focused(cause="focus")`
- `get_stack()` / `get_active_panel()` / `is_input_blocked()`
- `set_content(panel_id, content)`：内容深度比较相同返回 `changed:false` 不发事件；不同则替换并 `panel_content_changed`；被阻塞面板也允许后台刷新
- `request_action(panel_id, action_id)`：校验后只发 `panel_action_requested`（payload 含 `panel_id/action_id/action_kind/label/payload`）；不改栈 / revision，不自动关闭、不执行业务

### 视图 / 统计 / 事件

- `get_view_model()` / `get_revision()` / `get_stats()` / `get_event_count()`
- `subscribe(callback)` 返回 `{ok:true, unsubscribe}`；回调异常隔离；`drain_events()` 返回并清空队列，seq 不回退
- 6 类事件：`panel_registered`、`panel_opened`、`panel_focused`、`panel_closed`、`panel_content_changed`、`panel_action_requested`
- revision：注册 / 新开 / 聚焦变化 / 关闭 / 内容实际变化 +1；动作请求与失败操作不变

### 失败原因（19 个）

`invalid_argument`、`invalid_panel_id`、`invalid_panel_def`、`unsupported_panel_kind`、`invalid_content`、`invalid_action_def`、`duplicate_action_id`、`panel_exists`、`unknown_panel`、`unknown_action`、`action_disabled`、`no_open_panel`、`panel_not_open`、`panel_blocked`、`modal_blocking`、`not_closable`、`backdrop_close_disabled`、`escape_close_disabled`、`invalid_close_reason`

### 预留接口（P0 返回 reserved）

- P1：`open_panel_instance`、`dock_panel`、`set_panel_animation`、`set_theme_tokens`、`set_focus_trap`、`load_content_async`、`export_ui_state`、`import_ui_state`
- P2：`arrange_windows`、`set_window_drag_resize`、`set_nested_container`
- 统一返回 `{ok:false, supported:false, status:"reserved", reason:"reserved_feature", feature, policy}`

## 与 GM014 / GM015 的标准接入

GM016 核心不依赖 GM015 / GM014。可选配套 `gm016_form_adapter.js` 负责把 GM015 表单体挂进面板 body，只渲染表单体（分组页签 + 字段），**不渲染 GM015 自带标题 / 工具栏 / 页脚**；底部动作栏由 GM016 接管。

```js
const settings = GM014Core.createSettingsRegistry();
settings.register_settings(GM014Core.DEMO_DEFS);
const form = GM015Core.createFormRenderer();
form.load_schema(settings.get_view_state(), { title: "设置" });

const host = GM016Core.createPanelHost();
host.register_panel({
  id: "settings", kind: "modal", title: "设置",
  content: { type: "form", renderer: "form.renderer", view: form.get_view_model() },
  actions: [
    { id: "apply", label: "应用修改", kind: "primary" },
    { id: "cancel", label: "取消", kind: "secondary" },
    { id: "reset", label: "恢复默认", kind: "ghost" }
  ]
});
host.subscribe((ev) => {
  if (ev.type !== "panel_action_requested" || ev.payload.panel_id !== "settings") return;
  if (ev.payload.action_id === "apply") {
    const req = form.request_apply();
    if (req.ok) {
      if (req.has_changes) { settings.set_values(req.patch); form.accept_applied(); }
      host.close_panel("settings", "action");
    }
  } else if (ev.payload.action_id === "cancel") {
    form.revert_all(); host.close_panel("settings", "action");
  } else if (ev.payload.action_id === "reset") {
    form.request_reset("all"); settings.reset_all();
    form.load_schema(settings.get_view_state());
    host.set_content("settings", { type: "form", renderer: "form.renderer", view: form.get_view_model() });
  }
});

const adapter = GM016FormAdapter.createFormAdapter(form);
GM016Core.mountPanelHost(stageEl, host, {
  formAdapter: adapter,                   // 等价于 contentAdapters["form.renderer"]
  contentAdapters: { "save.slots": mySaveListAdapter },
  handle_escape: true
});
host.open_panel("settings");
```

设置值写入、重置、持久化归 GM014；表单草稿 / 校验 / patch 归 GM015；面板动作只发意图，宿主成功后调用 `close_panel(..., "action")`。

## 最小 DOM 绑定层（可选）

`GM016Core.mountPanelHost(container, host, options)` → `{ok:true, render(), unmount(), host}`，参数非法返回 `{ok:false, reason:"invalid_argument"}`。

- `options`：`labels`（close / closeTitle / empty / missing / dialog）、`contentAdapters`（按 `content.renderer` 或 `form`/`custom` 键）、`formAdapter`（快捷注入 `form.renderer`）、`handle_escape`（默认 true，监听 `document keydown Escape` 调 `request_close(null,"escape")`）
- 适配器形态：函数 `(bodyEl, content, ctx) → handle?`，或对象 `{mount(bodyEl,content,ctx), update?, unmount?}`；`handle` 可带 `update / unmount / destroy`；适配器异常隔离并降级占位
- 语义类名：`.gm016-host`、`.gm016-panel`、`.gm016-kind-modal|drawer|floating`、`.is-active`、`.is-blocked`、`.is-modal`、`.gm016-backdrop`、`.gm016-dialog`、`.gm016-header`、`.gm016-title`、`.gm016-desc`、`.gm016-close`、`.gm016-body`、`.gm016-footer`、`.gm016-action`、`.gm016-action-{kind}`、`.gm016-content-empty`、`.gm016-content-missing`
- 数据属性：`data-gm016-panel`、`data-gm016-backdrop`、`data-gm016-close`、`data-gm016-action="panel_id|action_id"`、`data-action-id`、`data-gm016-body`、`data-gm016-revision`
- body 容器按 `panel_id` 复用；仅在打开时挂载适配器、关闭时卸载，避免表单草稿 / 焦点丢失；缺失适配器渲染 `.gm016-content-missing` 不抛异常
- 不使用 `alert / prompt / confirm`，不注入主题 CSS；样式由宿主页面提供

`gm016_form_adapter.js`：`GM016FormAdapter.createFormAdapter(form, options)` → `{mount, update, unmount, refresh, getActiveGroup, setActiveGroup}`；只渲染 `.gm015-form-body`、`.gm015-tabs`（多分组）、`.gm015-panel`、`.gm015-row` 与六类控件；组件事件订阅 GM015 刷新草稿。

## 快速演示

```powershell
python '.\游戏登记汇总\模块包\通用模块\GM016\standard\python\main.py' --demo
python -m unittest discover -s '.\游戏登记汇总\模块包\通用模块\GM016\tests' -p test_panel_host.py -v
node '.\游戏登记汇总\模块包\通用模块\GM016\tests\test_panel_host_core.js'
node '.\游戏登记汇总\模块包\通用模块\GM016\tests\test_panel_host_core.js' --parity
```

演示页 `standard/web/index.html`（深色）：左舞台 + 右侧宿主状态 / `PanelViewState` / 事件日志 / 边界说明；按钮覆盖设置表单（modal + GM015 body-only）、存档槽抽屉（drawer + custom 内容）、调试浮层（floating + 动作 + 隐藏 / 禁用动作）、确认弹窗、不可关闭面板、栈叠模态、全部程序关闭；`window.__GM016Demo` 提供探针。相对脚本引用 GM014 / GM015 标准包（只读消费）。

## 文件

- `module.json` — 标准包清单（v0.1.0）
- `README.md` — 本说明
- `standard/python/main.py` — Python 纯标准库核心，CLI `--demo`
- `standard/web/gm016_panel_host.js` — 浏览器 / Node 共用 UMD 核心 + `mountPanelHost` + `demo_run`
- `standard/web/gm016_form_adapter.js` — 可选 GM015 form 内容适配器（body-only 表单体）
- `standard/web/index.html` — 深色标准演示页
- `tests/test_panel_host.py` — Python unittest 35 项（含 GM014+GM015 集成、Python/JS 对拍）
- `tests/test_panel_host_core.js` — Node 自测 36 项 + `--parity`

## 来源与边界

- 来源事实模块：`ksanadock/microverse/M140 存读档界面管理`（core，打开 / 关闭 / 数据刷新生命周期）、`ksanadock/microverse/M109 界面场景集合`（reference，多界面面板集合）；均回挂 `generic_id=generic:panel-host`。`E:\增量游戏\src\ui.js` 的 `#panelhost / UI.open / UI.close` 仅作平台外设计参考，不回挂。
- 仅借鉴「面板打开 / 关闭 / 刷新生命周期与多界面集合」形态；单栈模型、模态阻断、关闭策略、动作意图、视图 schema、事件队列、双核与 DOM 绑定层为自研，不复制源码。
- P1 预留：同 def 多实例、拖拽 / 缩放 / 停靠 / 布局预设、动画钩子、主题 token、i18n 文案表、键盘焦点陷阱、异步内容加载、可选 UI 状态快照。
- P2 预留：多窗口独立栈 / 分屏 / 嵌套面板容器契约、与宿主路由 / 场景层可选联动。