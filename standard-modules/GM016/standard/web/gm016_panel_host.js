/* GM016 通用面板（面板壳与页面栈通用模板）· v0.1.0 浏览器 / Node 共用核心（UMD 经典脚本）
 * 接口：IF-051 panel.host / IF-052 panel.stack / IF-053 panel.view
 * 与 standard/python/main.py 同口径；请用 Node tests/test_panel_host_core.js --parity 核对。
 * 仅当存在 DOM 时提供 mountPanelHost() 最小绑定层；样式与主题由宿主页面负责。
 */
(function (root, factory) {
  "use strict";
  var api = factory(root || globalThis);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM016Core = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:panel-host";
  var MODULE_CODE = "GM016";
  var MODULE_NAME = "通用面板（面板壳与页面栈通用模板）";
  var VERSION = "0.1.0";
  var PROVIDES = ["panel.host", "panel.stack", "panel.view"];
  var REQUIRES = [];

  var PANEL_DEF_SCHEMA = "gameplug.panel_def/1.0";
  var PANEL_VIEW_SCHEMA = "gameplug.panel_view/1.0";

  var PANEL_KINDS = ["modal", "drawer", "floating"];
  var CONTENT_TYPES = ["empty", "form", "custom"];
  var ACTION_KINDS = ["primary", "secondary", "danger", "ghost"];
  var UI_CLOSE_REASONS = ["close_button", "backdrop", "escape"];
  var PROGRAM_CLOSE_REASONS = ["program", "action"];

  var DEFAULT_WIDTH = { modal: "480px", drawer: "420px", floating: "320px" };
  var DEFAULT_HEIGHT = { modal: "auto", drawer: "100vh", floating: "auto" };

  var EVENT_TYPES = [
    "panel_registered",
    "panel_opened",
    "panel_focused",
    "panel_closed",
    "panel_content_changed",
    "panel_action_requested"
  ];

  var FAIL_REASONS = [
    "invalid_argument",
    "invalid_panel_id",
    "invalid_panel_def",
    "unsupported_panel_kind",
    "invalid_content",
    "invalid_action_def",
    "duplicate_action_id",
    "panel_exists",
    "unknown_panel",
    "unknown_action",
    "action_disabled",
    "no_open_panel",
    "panel_not_open",
    "panel_blocked",
    "modal_blocking",
    "not_closable",
    "backdrop_close_disabled",
    "escape_close_disabled",
    "invalid_close_reason"
  ];

  var RESERVED_FEATURES = {
    open_panel_instance: "P1",
    dock_panel: "P1",
    set_panel_animation: "P1",
    set_theme_tokens: "P1",
    set_focus_trap: "P1",
    load_content_async: "P1",
    export_ui_state: "P1",
    import_ui_state: "P1",
    arrange_windows: "P2",
    set_window_drag_resize: "P2",
    set_nested_container: "P2"
  };

  var PANEL_DEF_KEYS = [
    "schema", "id", "title", "description", "kind", "modal", "width", "height",
    "position", "closable", "backdrop_close", "escape_close", "content", "actions", "meta"
  ];
  var CONTENT_KEYS = ["type", "renderer", "view", "data", "meta"];
  var ACTION_KEYS = ["id", "label", "kind", "disabled", "visible", "payload"];

  function hasKey(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function isNumber(v) { return typeof v === "number" && Number.isFinite(v); }
  function fail(reason, extra) {
    var out = { ok: false, reason: reason };
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  function validPanelId(v) { return typeof v === "string" && v.trim().length > 0; }
  function deepClone(v) {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(deepClone);
    var out = {};
    Object.keys(v).forEach(function (k) { out[k] = deepClone(v[k]); });
    return out;
  }
  function jsonClone(value, seen) {
    var stack = seen || [];
    if (value === null) return { ok: true, value: null };
    var t = typeof value;
    if (t === "string" || t === "boolean") return { ok: true, value: value };
    if (t === "number") return Number.isFinite(value) ? { ok: true, value: value } : { ok: false };
    if (Array.isArray(value)) {
      if (stack.indexOf(value) >= 0) return { ok: false };
      stack.push(value);
      var arr = [];
      for (var i = 0; i < value.length; i++) {
        var r = jsonClone(value[i], stack);
        if (!r.ok) { stack.pop(); return { ok: false }; }
        arr.push(r.value);
      }
      stack.pop();
      return { ok: true, value: arr };
    }
    if (isObj(value)) {
      if (stack.indexOf(value) >= 0) return { ok: false };
      stack.push(value);
      var out = {};
      var keys = Object.keys(value);
      for (var j = 0; j < keys.length; j++) {
        var key = keys[j];
        var rv = jsonClone(value[key], stack);
        if (!rv.ok) { stack.pop(); return { ok: false }; }
        out[key] = rv.value;
      }
      stack.pop();
      return { ok: true, value: out };
    }
    return { ok: false };
  }
  function jsonObjectOrNull(value) {
    var r = jsonClone(value);
    if (!r.ok || !isObj(r.value)) return { ok: false };
    return { ok: true, value: r.value };
  }
  function jsonEqual(a, b) {
    if (typeof a === "boolean" || typeof b === "boolean") return typeof a === "boolean" && typeof b === "boolean" && a === b;
    if (a === null || b === null) return a === null && b === null;
    if (isNumber(a) && isNumber(b)) return a === b;
    if (typeof a === "string" || typeof b === "string") return typeof a === "string" && typeof b === "string" && a === b;
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!jsonEqual(a[i], b[i])) return false;
      return true;
    }
    if (isObj(a) && isObj(b)) {
      var ka = Object.keys(a), kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (var j = 0; j < ka.length; j++) {
        if (!hasKey(b, ka[j])) return false;
        if (!jsonEqual(a[ka[j]], b[ka[j]])) return false;
      }
      return true;
    }
    return false;
  }

  function normalizeDimension(raw, field) {
    if (raw === null) return { ok: true, value: null };
    if (isNumber(raw)) {
      if (raw <= 0) return fail("invalid_panel_def", { field: field });
      return { ok: true, value: raw };
    }
    if (typeof raw === "string") {
      if (!raw.trim()) return fail("invalid_panel_def", { field: field });
      return { ok: true, value: raw };
    }
    return fail("invalid_panel_def", { field: field });
  }

  function normalizeContent(raw, path) {
    var base = path || "content";
    if (!isObj(raw)) return fail("invalid_content", { field: base });
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (CONTENT_KEYS.indexOf(keys[i]) < 0) return fail("invalid_content", { field: base + "." + keys[i] });
    }
    var ctype = hasKey(raw, "type") ? raw.type : "empty";
    if (typeof ctype !== "string" || CONTENT_TYPES.indexOf(ctype) < 0) return fail("invalid_content", { field: base + ".type" });
    if (ctype === "empty") {
      return { ok: true, value: { type: "empty", renderer: null, view: null, data: null, meta: {} } };
    }
    var renderer;
    if (hasKey(raw, "renderer") && raw.renderer !== null) {
      if (typeof raw.renderer !== "string" || !raw.renderer.trim()) return fail("invalid_content", { field: base + ".renderer" });
      renderer = raw.renderer;
    } else if (ctype === "form") {
      renderer = "form.renderer";
    } else {
      renderer = null;
    }
    var view = null;
    if (hasKey(raw, "view") && raw.view !== null) {
      var rv = jsonObjectOrNull(raw.view);
      if (!rv.ok) return fail("invalid_content", { field: base + ".view" });
      view = rv.value;
    }
    var data = null;
    if (hasKey(raw, "data")) {
      var rd = jsonClone(raw.data);
      if (!rd.ok) return fail("invalid_content", { field: base + ".data" });
      data = rd.value;
    }
    var meta = {};
    if (hasKey(raw, "meta")) {
      var rm = jsonObjectOrNull(raw.meta);
      if (!rm.ok) return fail("invalid_content", { field: base + ".meta" });
      meta = rm.value;
    }
    return { ok: true, value: { type: ctype, renderer: renderer, view: view, data: data, meta: meta } };
  }

  function normalizeActions(raw) {
    if (!Array.isArray(raw)) return fail("invalid_action_def", { field: "actions" });
    var actions = [];
    for (var i = 0; i < raw.length; i++) {
      var base = "actions[" + i + "]";
      var item = raw[i];
      if (!isObj(item)) return fail("invalid_action_def", { field: base });
      var keys = Object.keys(item);
      for (var k = 0; k < keys.length; k++) {
        if (ACTION_KEYS.indexOf(keys[k]) < 0) return fail("invalid_action_def", { field: base + "." + keys[k] });
      }
      if (typeof item.id !== "string" || !item.id.trim()) return fail("invalid_action_def", { field: base + ".id" });
      if (typeof item.label !== "string" || !item.label.trim()) return fail("invalid_action_def", { field: base + ".label" });
      var kind = hasKey(item, "kind") ? item.kind : "secondary";
      if (typeof kind !== "string" || ACTION_KINDS.indexOf(kind) < 0) return fail("invalid_action_def", { field: base + ".kind" });
      var disabled = hasKey(item, "disabled") ? item.disabled : false;
      if (typeof disabled !== "boolean") return fail("invalid_action_def", { field: base + ".disabled" });
      var visible = hasKey(item, "visible") ? item.visible : true;
      if (typeof visible !== "boolean") return fail("invalid_action_def", { field: base + ".visible" });
      var payload = null;
      if (hasKey(item, "payload")) {
        var rp = jsonClone(item.payload);
        if (!rp.ok) return fail("invalid_action_def", { field: base + ".payload" });
        payload = rp.value;
      }
      actions.push({ id: item.id, label: item.label, kind: kind, disabled: disabled, visible: visible, payload: payload });
    }
    var seen = {};
    for (var a = 0; a < actions.length; a++) {
      if (hasKey(seen, actions[a].id)) return fail("duplicate_action_id", { action_id: actions[a].id, field: "actions" });
      seen[actions[a].id] = true;
    }
    return { ok: true, value: actions };
  }

  function normalizePanelDef(raw) {
    if (!isObj(raw)) return fail("invalid_argument", { field: "panel_def" });
    if (typeof raw.id !== "string" || !raw.id.trim()) return fail("invalid_panel_id", { field: "id" });
    var kind = hasKey(raw, "kind") ? raw.kind : "modal";
    if (typeof kind !== "string" || PANEL_KINDS.indexOf(kind) < 0) return fail("unsupported_panel_kind", { field: "kind" });
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (PANEL_DEF_KEYS.indexOf(keys[i]) < 0) return fail("invalid_panel_def", { field: keys[i] });
    }
    if (hasKey(raw, "schema") && raw.schema !== PANEL_DEF_SCHEMA) return fail("invalid_panel_def", { field: "schema" });
    var title = hasKey(raw, "title") ? raw.title : "";
    if (typeof title !== "string") return fail("invalid_panel_def", { field: "title" });
    var description = hasKey(raw, "description") ? raw.description : "";
    if (typeof description !== "string") return fail("invalid_panel_def", { field: "description" });
    var defaultModal = kind !== "floating";
    var modal = defaultModal;
    if (hasKey(raw, "modal")) {
      if (typeof raw.modal !== "boolean") return fail("invalid_panel_def", { field: "modal" });
      if (kind === "modal" && raw.modal === false) return fail("invalid_panel_def", { field: "modal" });
      modal = raw.modal;
    }
    var width, height;
    if (hasKey(raw, "width")) {
      var rw = normalizeDimension(raw.width, "width");
      if (!rw.ok) return rw;
      width = rw.value;
    } else {
      width = DEFAULT_WIDTH[kind];
    }
    if (hasKey(raw, "height")) {
      var rh = normalizeDimension(raw.height, "height");
      if (!rh.ok) return rh;
      height = rh.value;
    } else {
      height = DEFAULT_HEIGHT[kind];
    }
    var position = null;
    if (hasKey(raw, "position") && raw.position !== null) {
      var pos = raw.position;
      if (!isObj(pos)) return fail("invalid_panel_def", { field: "position" });
      var pkeys = Object.keys(pos);
      for (var p = 0; p < pkeys.length; p++) {
        if (pkeys[p] !== "x" && pkeys[p] !== "y") return fail("invalid_panel_def", { field: "position." + pkeys[p] });
      }
      if (!hasKey(pos, "x") || !isNumber(pos.x)) return fail("invalid_panel_def", { field: "position.x" });
      if (!hasKey(pos, "y") || !isNumber(pos.y)) return fail("invalid_panel_def", { field: "position.y" });
      position = { x: pos.x, y: pos.y };
    }
    var closable = hasKey(raw, "closable") ? raw.closable : true;
    if (typeof closable !== "boolean") return fail("invalid_panel_def", { field: "closable" });
    var backdropClose = modal;
    if (hasKey(raw, "backdrop_close")) {
      if (typeof raw.backdrop_close !== "boolean") return fail("invalid_panel_def", { field: "backdrop_close" });
      backdropClose = raw.backdrop_close;
    }
    var escapeClose = closable;
    if (hasKey(raw, "escape_close")) {
      if (typeof raw.escape_close !== "boolean") return fail("invalid_panel_def", { field: "escape_close" });
      escapeClose = raw.escape_close;
    }
    var meta = {};
    if (hasKey(raw, "meta")) {
      var rmeta = jsonObjectOrNull(raw.meta);
      if (!rmeta.ok) return fail("invalid_panel_def", { field: "meta" });
      meta = rmeta.value;
    }
    var content;
    if (hasKey(raw, "content")) {
      var rc = normalizeContent(raw.content, "content");
      if (!rc.ok) return rc;
      content = rc.value;
    } else {
      content = { type: "empty", renderer: null, view: null, data: null, meta: {} };
    }
    var actions;
    if (hasKey(raw, "actions")) {
      var ra = normalizeActions(raw.actions);
      if (!ra.ok) return ra;
      actions = ra.value;
    } else {
      actions = [];
    }
    return {
      ok: true,
      value: {
        schema: PANEL_DEF_SCHEMA,
        id: raw.id,
        title: title,
        description: description,
        kind: kind,
        modal: modal,
        width: width,
        height: height,
        position: position,
        closable: closable,
        backdrop_close: backdropClose,
        escape_close: escapeClose,
        content: content,
        actions: actions,
        meta: meta
      }
    };
  }

  function PanelHost() {
    if (!(this instanceof PanelHost)) return new PanelHost();
    this._defs = {};
    this._defOrder = [];
    this._stack = [];
    this._contents = {};
    this._active = null;
    this._revision = 0;
    this._seq = 0;
    this._events = [];
    this._subscribers = [];
  }

  PanelHost.prototype._emit = function (eventType, payload) {
    this._seq += 1;
    var event = { seq: this._seq, type: eventType, payload: deepClone(payload) };
    this._events.push(event);
    var subs = this._subscribers.slice();
    for (var i = 0; i < subs.length; i++) {
      try { subs[i](deepClone(event)); } catch (e) { /* 回调异常隔离 */ }
    }
    return event;
  };
  PanelHost.prototype._isBlocked = function (panelId) {
    var idx = this._stack.indexOf(panelId);
    if (idx < 0) return false;
    for (var i = idx + 1; i < this._stack.length; i++) {
      if (this._defs[this._stack[i]].modal === true) return true;
    }
    return false;
  };
  PanelHost.prototype._hasModalOpen = function () {
    for (var i = 0; i < this._stack.length; i++) {
      if (this._defs[this._stack[i]].modal === true) return true;
    }
    return false;
  };
  PanelHost.prototype._closeCommon = function (panelId, closeReason) {
    var wasActive = this._active === panelId;
    var idx = this._stack.indexOf(panelId);
    if (idx >= 0) this._stack.splice(idx, 1);
    delete this._contents[panelId];
    this._active = this._stack.length ? this._stack[this._stack.length - 1] : null;
    this._revision += 1;
    this._emit("panel_closed", {
      panel_id: panelId,
      reason: closeReason,
      was_active: wasActive,
      active_panel_id: this._active,
      stack: this._stack.slice()
    });
    if (wasActive && this._stack.length) {
      this._emit("panel_focused", {
        panel_id: this._active,
        previous_panel_id: panelId,
        cause: "close",
        active_panel_id: this._active
      });
    }
    return { ok: true, panel_id: panelId, closed: true, reason: closeReason, active_panel_id: this._active };
  };

  PanelHost.prototype.register_panel = function (panelDef) {
    var norm = normalizePanelDef(panelDef);
    if (!norm.ok) return norm;
    var panelId = norm.value.id;
    if (hasKey(this._defs, panelId)) return fail("panel_exists", { panel_id: panelId });
    this._defs[panelId] = norm.value;
    this._defOrder.push(panelId);
    this._revision += 1;
    this._emit("panel_registered", { panel_id: panelId });
    return { ok: true, panel_id: panelId };
  };
  PanelHost.prototype.get_panel_def = function (panelId) {
    if (typeof panelId !== "string" || !hasKey(this._defs, panelId)) return null;
    return deepClone(this._defs[panelId]);
  };
  PanelHost.prototype.list_panel_defs = function () {
    var self = this;
    return this._defOrder.map(function (id) { return deepClone(self._defs[id]); });
  };

  PanelHost.prototype.open_panel = function (panelId, options) {
    if (!validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    var override = null, hasContent = false;
    if (options !== undefined && options !== null) {
      if (!isObj(options)) return fail("invalid_argument", { field: "options" });
      var okeys = Object.keys(options);
      for (var i = 0; i < okeys.length; i++) {
        if (okeys[i] !== "content") return fail("invalid_argument", { field: "options." + okeys[i] });
      }
      if (hasKey(options, "content")) {
        var rc = normalizeContent(options.content, "options.content");
        if (!rc.ok) return rc;
        override = rc.value;
        hasContent = true;
      }
    }
    if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
    var definition = this._defs[panelId];
    if (this._stack.indexOf(panelId) >= 0) {
      if (this._isBlocked(panelId)) return fail("panel_blocked", { panel_id: panelId });
      if (this._active === panelId) {
        return { ok: true, panel_id: panelId, already_open: true, focused: false, active_panel_id: panelId };
      }
      var previous = this._active;
      this._stack.splice(this._stack.indexOf(panelId), 1);
      this._stack.push(panelId);
      this._active = panelId;
      this._revision += 1;
      this._emit("panel_focused", {
        panel_id: panelId, previous_panel_id: previous, cause: "focus", active_panel_id: panelId
      });
      return { ok: true, panel_id: panelId, already_open: true, focused: true, active_panel_id: panelId };
    }
    if (definition.modal === false && this._hasModalOpen()) return fail("modal_blocking", { panel_id: panelId });
    var prev = this._active;
    var content = hasContent ? deepClone(override) : deepClone(definition.content);
    this._stack.push(panelId);
    this._contents[panelId] = content;
    this._active = panelId;
    this._revision += 1;
    this._emit("panel_opened", {
      panel_id: panelId,
      kind: definition.kind,
      modal: definition.modal,
      active_panel_id: panelId,
      stack: this._stack.slice()
    });
    this._emit("panel_focused", {
      panel_id: panelId, previous_panel_id: prev, cause: "open", active_panel_id: panelId
    });
    return { ok: true, panel_id: panelId, already_open: false, focused: true, active_panel_id: panelId };
  };

  PanelHost.prototype.toggle_panel = function (panelId, options) {
    if (!validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
    if (this._stack.indexOf(panelId) < 0) return this.open_panel(panelId, options);
    if (this._active === panelId) return this.request_close(panelId, "close_button");
    return this.focus_panel(panelId);
  };

  PanelHost.prototype.request_close = function (panelId, reason) {
    if (panelId === undefined) panelId = null;
    if (reason === undefined) reason = "close_button";
    if (panelId !== null && !validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    if (typeof reason !== "string") return fail("invalid_argument", { field: "reason" });
    if (UI_CLOSE_REASONS.indexOf(reason) < 0) return fail("invalid_close_reason", { close_reason: reason });
    if (panelId === null) {
      if (!this._stack.length) return fail("no_open_panel");
      panelId = this._stack[this._stack.length - 1];
    } else {
      if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
      if (this._stack.indexOf(panelId) < 0) return fail("panel_not_open", { panel_id: panelId });
    }
    if (this._isBlocked(panelId)) return fail("panel_blocked", { panel_id: panelId });
    if (panelId !== this._active && (reason === "backdrop" || reason === "escape")) {
      return fail("panel_blocked", { panel_id: panelId });
    }
    var definition = this._defs[panelId];
    if (definition.closable === false) return fail("not_closable", { panel_id: panelId });
    if (reason === "backdrop" && definition.backdrop_close === false) {
      return fail("backdrop_close_disabled", { panel_id: panelId });
    }
    if (reason === "escape" && definition.escape_close === false) {
      return fail("escape_close_disabled", { panel_id: panelId });
    }
    return this._closeCommon(panelId, reason);
  };

  PanelHost.prototype.close_panel = function (panelId, reason) {
    if (panelId === undefined) panelId = null;
    if (reason === undefined) reason = "program";
    if (panelId !== null && !validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    if (typeof reason !== "string") return fail("invalid_argument", { field: "reason" });
    if (PROGRAM_CLOSE_REASONS.indexOf(reason) < 0) return fail("invalid_close_reason", { close_reason: reason });
    if (panelId === null) {
      if (!this._stack.length) return fail("no_open_panel");
      panelId = this._stack[this._stack.length - 1];
    } else {
      if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
      if (this._stack.indexOf(panelId) < 0) return fail("panel_not_open", { panel_id: panelId });
    }
    return this._closeCommon(panelId, reason);
  };

  PanelHost.prototype.focus_panel = function (panelId) {
    if (!validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
    if (this._stack.indexOf(panelId) < 0) return fail("panel_not_open", { panel_id: panelId });
    if (this._active === panelId) return { ok: true, panel_id: panelId, already_active: true };
    if (this._isBlocked(panelId)) return fail("panel_blocked", { panel_id: panelId });
    var previous = this._active;
    this._stack.splice(this._stack.indexOf(panelId), 1);
    this._stack.push(panelId);
    this._active = panelId;
    this._revision += 1;
    this._emit("panel_focused", {
      panel_id: panelId, previous_panel_id: previous, cause: "focus", active_panel_id: panelId
    });
    return { ok: true, panel_id: panelId, already_active: false, active_panel_id: panelId };
  };
  PanelHost.prototype.get_stack = function () { return this._stack.slice(); };
  PanelHost.prototype.get_active_panel = function () { return this._active; };
  PanelHost.prototype.is_input_blocked = function () {
    return this._active !== null && this._defs[this._active].modal === true;
  };

  PanelHost.prototype.set_content = function (panelId, content) {
    if (!validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
    if (this._stack.indexOf(panelId) < 0) return fail("panel_not_open", { panel_id: panelId });
    var rc = normalizeContent(content, "content");
    if (!rc.ok) return rc;
    if (jsonEqual(this._contents[panelId], rc.value)) return { ok: true, panel_id: panelId, changed: false };
    this._contents[panelId] = rc.value;
    this._revision += 1;
    this._emit("panel_content_changed", { panel_id: panelId, content: deepClone(rc.value) });
    return { ok: true, panel_id: panelId, changed: true };
  };

  PanelHost.prototype.request_action = function (panelId, actionId) {
    if (!validPanelId(panelId)) return fail("invalid_argument", { field: "panel_id" });
    if (typeof actionId !== "string") return fail("invalid_argument", { field: "action_id" });
    if (!hasKey(this._defs, panelId)) return fail("unknown_panel", { panel_id: panelId });
    if (this._stack.indexOf(panelId) < 0) return fail("panel_not_open", { panel_id: panelId });
    if (this._isBlocked(panelId)) return fail("panel_blocked", { panel_id: panelId });
    var actions = this._defs[panelId].actions;
    var action = null;
    for (var i = 0; i < actions.length; i++) {
      if (actions[i].id === actionId) { action = actions[i]; break; }
    }
    if (!action) return fail("unknown_action", { panel_id: panelId, action_id: actionId });
    if (action.disabled === true || action.visible === false) {
      return fail("action_disabled", { panel_id: panelId, action_id: actionId });
    }
    var payload = {
      panel_id: panelId,
      action_id: actionId,
      action_kind: action.kind,
      label: action.label,
      payload: deepClone(action.payload)
    };
    this._emit("panel_action_requested", payload);
    var result = { ok: true };
    var cloned = deepClone(payload);
    Object.keys(cloned).forEach(function (k) { result[k] = cloned[k]; });
    return result;
  };

  PanelHost.prototype.get_view_model = function () {
    var stackItems = [];
    var blockedCount = 0, modalOpenCount = 0;
    for (var i = 0; i < this._stack.length; i++) {
      var panelId = this._stack[i];
      var definition = this._defs[panelId];
      var blocked = false;
      for (var j = i + 1; j < this._stack.length; j++) {
        if (this._defs[this._stack[j]].modal === true) { blocked = true; break; }
      }
      if (blocked) blockedCount += 1;
      if (definition.modal === true) modalOpenCount += 1;
      stackItems.push({
        panel_id: panelId,
        title: definition.title,
        description: definition.description,
        kind: definition.kind,
        modal: definition.modal,
        layout: {
          width: deepClone(definition.width),
          height: deepClone(definition.height),
          position: deepClone(definition.position)
        },
        closable: definition.closable,
        backdrop_close: definition.backdrop_close,
        escape_close: definition.escape_close,
        content: deepClone(this._contents[panelId]),
        actions: deepClone(definition.actions),
        meta: deepClone(definition.meta),
        is_active: this._active === panelId,
        blocked: blocked
      });
    }
    var openCount = this._stack.length;
    return {
      schema: PANEL_VIEW_SCHEMA,
      schema_version: 1,
      module_id: MODULE_ID,
      version: VERSION,
      revision: this._revision,
      active_panel_id: this._active,
      input_blocked: this.is_input_blocked(),
      stack: stackItems,
      summary: {
        registered_count: this._defOrder.length,
        open_count: openCount,
        modal_open_count: modalOpenCount,
        blocked_count: blockedCount,
        stack_depth: openCount
      }
    };
  };
  PanelHost.prototype.get_revision = function () { return this._revision; };
  PanelHost.prototype.get_stats = function () {
    var view = this.get_view_model();
    var s = view.summary;
    return {
      registered_count: s.registered_count,
      open_count: s.open_count,
      modal_open_count: s.modal_open_count,
      blocked_count: s.blocked_count,
      stack_depth: s.stack_depth,
      active_panel_id: this._active,
      revision: this._revision
    };
  };
  PanelHost.prototype.get_event_count = function () { return this._seq; };
  PanelHost.prototype.subscribe = function (callback) {
    if (typeof callback !== "function") return fail("invalid_argument", { field: "callback" });
    var subs = this._subscribers;
    subs.push(callback);
    var active = true;
    return {
      ok: true,
      unsubscribe: function () {
        if (!active) return undefined;
        active = false;
        var idx = subs.indexOf(callback);
        if (idx >= 0) subs.splice(idx, 1);
        return undefined;
      }
    };
  };
  PanelHost.prototype.drain_events = function () {
    var out = deepClone(this._events);
    this._events = [];
    return out;
  };
  PanelHost.prototype._reserved = function (feature) {
    var policy = RESERVED_FEATURES[feature] || "P1";
    return {
      ok: false, supported: false, status: "reserved", reason: "reserved_feature",
      feature: feature, policy: policy
    };
  };
  Object.keys(RESERVED_FEATURES).forEach(function (name) {
    PanelHost.prototype[name] = function () { return this._reserved(name); };
  });

  var CAMEL_ALIASES = {
    registerPanel: "register_panel",
    getPanelDef: "get_panel_def",
    listPanelDefs: "list_panel_defs",
    openPanel: "open_panel",
    togglePanel: "toggle_panel",
    requestClose: "request_close",
    closePanel: "close_panel",
    focusPanel: "focus_panel",
    getStack: "get_stack",
    getActivePanel: "get_active_panel",
    isInputBlocked: "is_input_blocked",
    setContent: "set_content",
    requestAction: "request_action",
    getViewModel: "get_view_model",
    getRevision: "get_revision",
    getStats: "get_stats",
    getEventCount: "get_event_count",
    drainEvents: "drain_events",
    openPanelInstance: "open_panel_instance",
    dockPanel: "dock_panel",
    setPanelAnimation: "set_panel_animation",
    setThemeTokens: "set_theme_tokens",
    setFocusTrap: "set_focus_trap",
    loadContentAsync: "load_content_async",
    exportUiState: "export_ui_state",
    importUiState: "import_ui_state",
    arrangeWindows: "arrange_windows",
    setWindowDragResize: "set_window_drag_resize",
    setNestedContainer: "set_nested_container"
  };
  Object.keys(CAMEL_ALIASES).forEach(function (alias) {
    PanelHost.prototype[alias] = function () {
      var fn = this[CAMEL_ALIASES[alias]];
      return fn.apply(this, arguments);
    };
  });

  function createPanelHost() { return new PanelHost(); }

  /* ---------- 最小 DOM 绑定层（仅在存在 DOM 时使用） ---------- */
  function mountPanelHost(container, host, options) {
    var doc = root && root.document ? root.document : (typeof document !== "undefined" ? document : null);
    if (!doc) return fail("invalid_argument");
    if (typeof container === "string") {
      try { container = doc.querySelector(container); } catch (e) { container = null; }
    }
    if (!container || typeof container.appendChild !== "function") return fail("invalid_argument");
    if (!host || typeof host.get_view_model !== "function" || typeof host.subscribe !== "function") {
      return fail("invalid_argument");
    }
    var opts = isObj(options) ? options : {};
    var labels = {
      close: "关闭",
      closeTitle: "关闭面板",
      empty: "暂无内容",
      missing: "缺少内容适配器",
      dialog: "面板"
    };
    if (isObj(opts.labels)) Object.keys(opts.labels).forEach(function (k) { labels[k] = opts.labels[k]; });
    var contentAdapters = isObj(opts.contentAdapters) ? opts.contentAdapters : {};
    if (opts.formAdapter && !contentAdapters["form.renderer"]) contentAdapters["form.renderer"] = opts.formAdapter;
    var handleEscape = opts.handle_escape !== false;
    var destroyed = false;
    var bodyNodes = {};
    var adapterStates = {};

    function make(tag, cls, text) {
      var el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (text !== undefined && text !== null) el.textContent = String(text);
      return el;
    }
    function unmountAdapter(panelId) {
      var st = adapterStates[panelId];
      if (!st) return;
      try {
        if (st.handle && typeof st.handle.unmount === "function") st.handle.unmount();
        else if (st.handle && typeof st.handle.destroy === "function") st.handle.destroy();
        else if (st.adapter && typeof st.adapter.unmount === "function") st.adapter.unmount(bodyNodes[panelId]);
      } catch (e) { /* 适配器清理异常隔离 */ }
      delete adapterStates[panelId];
    }
    function clearNode(el) {
      while (el.firstChild) el.removeChild(el.firstChild);
    }
    function resolveAdapter(content) {
      if (content.type === "form") {
        var fkey = content.renderer || "form.renderer";
        return { key: fkey, adapter: contentAdapters[fkey] || contentAdapters["form"] || null };
      }
      if (content.type === "custom") {
        var ckey = content.renderer || "custom";
        return { key: ckey, adapter: contentAdapters[ckey] || (content.renderer ? null : contentAdapters["custom"]) || null };
      }
      return { key: "empty", adapter: null };
    }
    function mountContent(panelId, bodyEl, panel) {
      var content = panel.content;
      if (content.type === "empty") {
        unmountAdapter(panelId);
        clearNode(bodyEl);
        bodyEl.appendChild(make("div", "gm016-content-empty", labels.empty));
        return;
      }
      var resolved = resolveAdapter(content);
      if (!resolved.adapter) {
        unmountAdapter(panelId);
        clearNode(bodyEl);
        var missing = make("div", "gm016-content-missing", labels.missing + "：" + resolved.key);
        missing.setAttribute("data-gm016-missing", resolved.key);
        bodyEl.appendChild(missing);
        return;
      }
      var ctx = { panel_id: panelId, panel: panel, host: host, labels: labels };
      var st = adapterStates[panelId];
      if (st && st.adapter === resolved.adapter && st.key === resolved.key) {
        if (st.handle && typeof st.handle.update === "function") {
          try { st.handle.update(content, ctx); } catch (e) { /* 适配器更新异常隔离 */ }
        }
        return;
      }
      unmountAdapter(panelId);
      clearNode(bodyEl);
      var handle = null;
      try {
        if (typeof resolved.adapter === "function") handle = resolved.adapter(bodyEl, content, ctx);
        else if (typeof resolved.adapter.mount === "function") handle = resolved.adapter.mount(bodyEl, content, ctx);
        else if (typeof resolved.adapter.render === "function") handle = resolved.adapter.render(bodyEl, content, ctx);
      } catch (e) {
        clearNode(bodyEl);
        bodyEl.appendChild(make("div", "gm016-content-missing", labels.missing + "：" + resolved.key));
        return;
      }
      adapterStates[panelId] = { key: resolved.key, adapter: resolved.adapter, handle: handle };
    }

    function applyDialogStyle(dialog, panel) {
      var layout = panel.layout || {};
      if (typeof layout.width === "number") dialog.style.width = layout.width + "px";
      else if (typeof layout.width === "string") dialog.style.width = layout.width;
      if (typeof layout.height === "number") dialog.style.height = layout.height + "px";
      else if (typeof layout.height === "string") dialog.style.height = layout.height;
      if (panel.kind === "floating" && layout.position) {
        dialog.style.left = layout.position.x + "px";
        dialog.style.top = layout.position.y + "px";
      }
    }

    function render() {
      if (destroyed) return;
      var view = host.get_view_model();
      if (!view || !Array.isArray(view.stack)) return;
      var openIds = {};
      view.stack.forEach(function (p) { openIds[p.panel_id] = true; });
      Object.keys(adapterStates).forEach(function (pid) { if (!openIds[pid]) unmountAdapter(pid); });
      Object.keys(bodyNodes).forEach(function (pid) {
        if (!openIds[pid]) { unmountAdapter(pid); delete bodyNodes[pid]; }
      });
      clearNode(container);
      var hostEl = make("div", "gm016-host");
      hostEl.setAttribute("data-gm016-revision", String(view.revision));
      view.stack.forEach(function (panel, index) {
        var panelId = panel.panel_id;
        var wrapCls = "gm016-panel gm016-kind-" + panel.kind;
        if (panel.is_active) wrapCls += " is-active";
        if (panel.blocked) wrapCls += " is-blocked";
        if (panel.modal) wrapCls += " is-modal";
        var wrapper = make("div", wrapCls);
        wrapper.setAttribute("data-gm016-panel", panelId);
        wrapper.style.zIndex = String(100 + index);
        if (panel.modal) {
          var backdrop = make("div", "gm016-backdrop");
          backdrop.setAttribute("data-gm016-backdrop", panelId);
          backdrop.addEventListener("click", function () {
            if (panel.is_active) host.request_close(panelId, "backdrop");
          });
          wrapper.appendChild(backdrop);
        }
        var dialog = make("div", "gm016-dialog");
        dialog.setAttribute("role", "dialog");
        if (panel.modal) dialog.setAttribute("aria-modal", "true");
        dialog.setAttribute("aria-label", panel.title || labels.dialog);
        applyDialogStyle(dialog, panel);
        var header = make("div", "gm016-header");
        var heading = make("div", "gm016-heading");
        var title = make("h2", "gm016-title", panel.title || "");
        title.setAttribute("data-gm016-title", panelId);
        heading.appendChild(title);
        if (panel.description) {
          var desc = make("p", "gm016-desc", panel.description);
          desc.setAttribute("data-gm016-desc", panelId);
          heading.appendChild(desc);
        }
        header.appendChild(heading);
        if (panel.closable) {
          var closeBtn = make("button", "gm016-close", "×");
          closeBtn.type = "button";
          closeBtn.setAttribute("aria-label", labels.close);
          closeBtn.setAttribute("title", labels.closeTitle);
          closeBtn.setAttribute("data-gm016-close", panelId);
          closeBtn.addEventListener("click", function () { host.request_close(panelId, "close_button"); });
          header.appendChild(closeBtn);
        }
        dialog.appendChild(header);

        var bodyEl = bodyNodes[panelId];
        if (!bodyEl) {
          bodyEl = make("div", "gm016-body");
          bodyEl.setAttribute("data-gm016-body", panelId);
          bodyNodes[panelId] = bodyEl;
        }
        dialog.appendChild(bodyEl);

        var footer = make("div", "gm016-footer");
        var visibleActions = 0;
        panel.actions.forEach(function (action) {
          if (!action.visible) return;
          visibleActions += 1;
          var btn = make("button", "gm016-action gm016-action-" + action.kind, action.label);
          btn.type = "button";
          btn.setAttribute("data-gm016-action", panelId + "|" + action.id);
          btn.setAttribute("data-action-id", action.id);
          if (action.disabled) btn.disabled = true;
          btn.addEventListener("click", function () { host.request_action(panelId, action.id); });
          footer.appendChild(btn);
        });
        if (visibleActions > 0) {
          dialog.appendChild(footer);
        } else {
          footer.className = "gm016-footer gm016-footer-empty";
        }
        wrapper.appendChild(dialog);
        hostEl.appendChild(wrapper);
        mountContent(panelId, bodyEl, panel);
      });
      container.appendChild(hostEl);
    }

    function onKeyDown(ev) {
      if (destroyed || !handleEscape) return;
      var key = ev && (ev.key || ev.keyCode);
      if (key !== "Escape" && key !== "Esc" && key !== 27) return;
      var view = host.get_view_model();
      if (view && view.active_panel_id) host.request_close(null, "escape");
    }
    if (handleEscape && typeof doc.addEventListener === "function") {
      doc.addEventListener("keydown", onKeyDown);
    }
    var sub = host.subscribe(function () { render(); });
    var unsubscribe = sub && sub.ok && typeof sub.unsubscribe === "function" ? sub.unsubscribe : null;
    render();

    function unmount() {
      if (destroyed) return;
      destroyed = true;
      try { if (unsubscribe) unsubscribe(); } catch (e) { /* ignore */ }
      if (typeof doc.removeEventListener === "function") doc.removeEventListener("keydown", onKeyDown);
      Object.keys(adapterStates).forEach(function (pid) { unmountAdapter(pid); });
      Object.keys(bodyNodes).forEach(function (pid) { delete bodyNodes[pid]; });
      clearNode(container);
    }

    return { ok: true, render: render, unmount: unmount, host: host };
  }

  /* ---------- 演示 / 对拍脚本 ---------- */
  function demoDefs() {
    return [
      {
        id: "settings",
        title: "设置",
        kind: "modal",
        modal: true,
        content: {
          type: "form",
          renderer: "form.renderer",
          view: { form_id: "demo_settings", revision: 1, summary: { field_count: 3 } }
        },
        actions: [
          { id: "apply", label: "应用修改", kind: "primary" },
          { id: "cancel", label: "取消", kind: "secondary" },
          { id: "reset", label: "恢复默认", kind: "ghost" }
        ]
      },
      {
        id: "saves",
        title: "存档槽",
        kind: "drawer",
        content: { type: "custom", renderer: "save.slots", data: { slots: ["槽位 1", "槽位 2"] } },
        actions: [
          { id: "save", label: "保存", kind: "primary" },
          { id: "delete", label: "删除", kind: "danger", disabled: true }
        ]
      },
      {
        id: "debug",
        title: "调试面板",
        kind: "floating",
        width: 300,
        position: { x: 24, y: 24 },
        content: { type: "custom", renderer: "debug.info", data: { tick: 1 } },
        actions: [
          { id: "refresh", label: "刷新", kind: "secondary" },
          { id: "hidden", label: "隐藏按钮", visible: false },
          { id: "disabled_btn", label: "禁用按钮", disabled: true }
        ],
        meta: { owner: "demo" }
      },
      {
        id: "note",
        title: "便签",
        kind: "floating",
        width: "260px",
        height: "auto",
        content: { type: "custom", renderer: "note.text", data: { text: "浮层便签" } }
      },
      {
        id: "confirm",
        title: "确认退出",
        kind: "modal",
        content: { type: "custom", renderer: "confirm.text", data: { text: "当前进度可能丢失，确定退出？" } },
        actions: [
          { id: "confirm", label: "确定退出", kind: "danger" },
          { id: "cancel", label: "取消", kind: "secondary" }
        ]
      },
      {
        id: "locked",
        title: "不可关闭面板",
        kind: "modal",
        closable: false,
        backdrop_close: false,
        escape_close: false,
        actions: [{ id: "force", label: "程序关闭", kind: "danger" }]
      }
    ];
  }

  function demoRun() {
    var host = createPanelHost();
    var steps = {};
    var defs = demoDefs();
    for (var i = 0; i < defs.length; i++) {
      var res = host.register_panel(defs[i]);
      if (!res.ok) return { register_error: res };
    }
    steps.open_settings = host.open_panel("settings");
    steps.open_confirm = host.open_panel("confirm");
    steps.focus_blocked = host.focus_panel("settings");
    steps.open_nonmodal_blocked = host.open_panel("note");
    steps.action_blocked = host.request_action("settings", "apply");
    steps.close_confirm = host.close_panel("confirm", "action");
    steps.focus_settings_already = host.focus_panel("settings");
    steps.close_settings = host.close_panel("settings", "program");
    steps.open_debug = host.open_panel("debug");
    steps.open_note = host.open_panel("note");
    steps.focus_debug = host.focus_panel("debug");
    steps.open_saves = host.open_panel("saves");
    steps.close_blocked_note = host.request_close("note", "close_button");
    steps.close_saves_backdrop = host.request_close("saves", "backdrop");
    steps.open_confirm_again = host.open_panel("confirm");
    steps.open_debug_blocked = host.open_panel("debug");
    steps.action_debug_blocked = host.request_action("debug", "refresh");
    steps.close_confirm_again = host.close_panel("confirm", "action");
    steps.set_content = host.set_content("debug", {
      type: "custom", renderer: "debug.info", data: { tick: 2 }
    });
    steps.set_content_same = host.set_content("debug", {
      type: "custom", renderer: "debug.info", data: { tick: 2 }
    });
    steps.action_refresh = host.request_action("debug", "refresh");
    steps.action_disabled = host.request_action("debug", "disabled_btn");
    steps.action_hidden = host.request_action("debug", "hidden");
    steps.close_debug_escape = host.request_close("debug", "escape");
    steps.close_note_program = host.close_panel("note", "program");
    steps.close_empty = host.request_close(null, "close_button");
    steps.toggle_missing = host.toggle_panel("missing");
    steps.toggle_saves = host.toggle_panel("saves");
    steps.toggle_saves_close = host.toggle_panel("saves");
    steps.reserved_instance = host.open_panel_instance("debug");
    steps.reserved_dock = host.dock_panel("debug");
    var events = host.drain_events();
    return {
      module_id: MODULE_ID,
      version: VERSION,
      schema: PANEL_VIEW_SCHEMA,
      steps: steps,
      events: events,
      final_revision: host.get_revision(),
      final_view: host.get_view_model(),
      final_stats: host.get_stats(),
      event_count: host.get_event_count()
    };
  }

  return {
    SCHEMA: SCHEMA,
    MODULE_ID: MODULE_ID,
    MODULE_CODE: MODULE_CODE,
    MODULE_NAME: MODULE_NAME,
    VERSION: VERSION,
    PROVIDES: PROVIDES,
    REQUIRES: REQUIRES,
    PANEL_DEF_SCHEMA: PANEL_DEF_SCHEMA,
    PANEL_VIEW_SCHEMA: PANEL_VIEW_SCHEMA,
    PANEL_KINDS: PANEL_KINDS,
    CONTENT_TYPES: CONTENT_TYPES,
    ACTION_KINDS: ACTION_KINDS,
    UI_CLOSE_REASONS: UI_CLOSE_REASONS,
    PROGRAM_CLOSE_REASONS: PROGRAM_CLOSE_REASONS,
    EVENT_TYPES: EVENT_TYPES,
    FAIL_REASONS: FAIL_REASONS,
    RESERVED_FEATURES: RESERVED_FEATURES,
    PanelHost: PanelHost,
    createPanelHost: createPanelHost,
    create_panel_host: createPanelHost,
    mountPanelHost: mountPanelHost,
    mount_panel_host: mountPanelHost,
    demoDefs: demoDefs,
    demo_defs: demoDefs,
    demoRun: demoRun,
    demo_run: demoRun
  };
});