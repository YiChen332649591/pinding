/* GM057 通用设置面板（暗潮地牢同款开关设置页）· v1.0.0 浏览器 / Node 共用核心（UMD 经典脚本）
 * 接口：IF-101 settings.panel
 * 作用｜把「设置」面板做成跨游戏可复用的通用模块：设置项定义/默认值/校验、Web Storage 持久化、
 *       只读视图、暗潮地牢同款金色标题 + 开关行 + 返回 + 底部说明的 DOM 挂载层。
 * 输入｜mount({ doc, storage, storageKey, items, credit, onApply, onBack, onEvent, startOpen })
 * 输出｜{ open, close, isOpen, toggle, set, refresh, apply, getSettings, getViewModel, destroy, store, overlay }
 * 说明｜默认 4 项与暗潮地牢设置面板逐项一致；宿主可传 items 只保留自己支持的项（例如只保留 sound）。
 *      核心不依赖任何第三方库；Node 端只使用纯逻辑/store/renderPanelHtml，不调用 mount。
 */
(function (root, factory) {
  "use strict";
  var api = factory(root || globalThis);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM057Settings = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  var SCHEMA = "gameplug.settings_panel/1.0";
  var MODULE_ID = "generic:settings-panel";
  var MODULE_CODE = "GM057";
  var VERSION = "1.0.0";
  var STORAGE_KEY = "gm057_settings_v1";
  var DEFAULT_CREDIT = "美术素材 Kenney Tiny Dungeon（CC0）· 字体 站酷小薇（OFL）· 音效为程序实时合成";

  // 与《暗潮地牢》showSettings 的四项逐项一致：
  // 音效(bool,true)、伤害数字(bool,true)、华丽特效(high/low，默认 high)、自动释放主动道具(bool,false)
  var DEFAULT_ITEMS = [
    { key: "sound", label: "音效", desc: "", kind: "bool", "default": true },
    { key: "numbers", label: "伤害数字", desc: "", kind: "bool", "default": true },
    { key: "fx", label: "华丽特效", desc: "关闭可提升低端机流畅度", kind: "enum", "default": "high", onValue: "high", offValue: "low" },
    { key: "autoCast", label: "自动释放主动道具", desc: "敌人密集或血量低时自动使用", kind: "bool", "default": false }
  ];

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }
  function trimText(v) { return typeof v === "string" ? v : (v === undefined || v === null ? "" : String(v)); }

  function normalizeItems(items) {
    var src = Array.isArray(items) && items.length ? items : DEFAULT_ITEMS;
    var out = [];
    for (var i = 0; i < src.length; i++) {
      var it = src[i];
      if (!isObj(it) || typeof it.key !== "string" || !it.key) continue;
      var kind = it.kind === "enum" ? "enum" : "bool";
      var item = {
        key: it.key,
        label: trimText(it.label || it.key),
        desc: trimText(it.desc),
        kind: kind
      };
      if (kind === "enum") {
        item.onValue = it.onValue === undefined ? "on" : it.onValue;
        item.offValue = it.offValue === undefined ? "off" : it.offValue;
        item["default"] = it["default"] === undefined ? item.onValue : it["default"];
        if (item["default"] !== item.onValue && item["default"] !== item.offValue) item["default"] = item.onValue;
      } else {
        item["default"] = !!it["default"];
      }
      out.push(item);
    }
    return out.length ? out : clone(DEFAULT_ITEMS);
  }

  function defaultItems() { return clone(DEFAULT_ITEMS); }

  function defaults(items) {
    var list = normalizeItems(items);
    var out = {};
    for (var i = 0; i < list.length; i++) out[list[i].key] = list[i]["default"];
    return out;
  }

  function normalize(raw, items) {
    var list = normalizeItems(items);
    var src = isObj(raw) ? raw : {};
    var out = {};
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      var val = src[it.key];
      if (it.kind === "enum") {
        if (val === undefined || val === null) out[it.key] = it["default"];
        else if (val === it.onValue || val === it.offValue) out[it.key] = val;
        else if (val === true) out[it.key] = it.onValue;
        else if (val === false) out[it.key] = it.offValue;
        else out[it.key] = it["default"];
      } else {
        out[it.key] = (val === undefined || val === null) ? !!it["default"] : !!val;
      }
    }
    return out;
  }

  function findItem(key, items) {
    var list = normalizeItems(items);
    for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i];
    return null;
  }

  function valueOn(item, value) {
    if (item.kind === "enum") return value !== item.offValue;
    return !!value;
  }

  function isOn(settings, key, items) {
    var list = normalizeItems(items);
    var it = findItem(key, list);
    if (!it) return false;
    var norm = normalize(settings, list);
    return valueOn(it, norm[key]);
  }

  function toggle(settings, key, items) {
    var list = normalizeItems(items);
    var out = normalize(settings, list);
    var it = findItem(key, list);
    if (!it) return out;
    if (it.kind === "enum") out[key] = out[key] === it.onValue ? it.offValue : it.onValue;
    else out[key] = !out[key];
    return out;
  }

  function setValue(settings, key, value, items) {
    var list = normalizeItems(items);
    var out = normalize(settings, list);
    var it = findItem(key, list);
    if (!it) return out;
    if (it.kind === "enum") {
      if (value === true) out[key] = it.onValue;
      else if (value === false) out[key] = it.offValue;
      else if (value === it.onValue || value === it.offValue) out[key] = value;
    } else {
      out[key] = !!value;
    }
    return out;
  }

  function buildViewModel(settings, options) {
    var opts = isObj(options) ? options : {};
    var list = normalizeItems(opts.items);
    var st = normalize(settings, list);
    var rows = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      rows.push({
        key: it.key,
        label: it.label,
        desc: it.desc,
        kind: it.kind,
        role: "switch",
        value: st[it.key],
        on: valueOn(it, st[it.key])
      });
    }
    return {
      schema: SCHEMA,
      title: trimText(opts.title === undefined ? "设置" : opts.title),
      items: rows,
      backLabel: trimText(opts.backLabel === undefined ? "返回" : opts.backLabel),
      credit: opts.credit === undefined ? DEFAULT_CREDIT : trimText(opts.credit)
    };
  }

  function esc(v) {
    return String(v === undefined || v === null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function renderPanelHtml(settings, options) {
    var vm = buildViewModel(settings, options);
    var html = '<div class="gm057-panel" role="dialog" aria-modal="true" aria-labelledby="gm057-settings-title">';
    html += '<div class="gm057-h2" id="gm057-settings-title">' + esc(vm.title) + '</div>';
    for (var i = 0; i < vm.items.length; i++) {
      var row = vm.items[i];
      html += '<button class="gm057-tog' + (row.on ? " on" : "") + '" type="button" data-gm057-key="' + esc(row.key) + '" role="switch" aria-checked="' + (row.on ? "true" : "false") + '">' +
        '<div><b>' + esc(row.label) + '</b><small>' + esc(row.desc) + '</small></div><i></i></button>';
    }
    html += '<button class="gm057-btn gm057-back" type="button" data-gm057-action="back">' + esc(vm.backLabel) + '</button>';
    if (vm.credit) html += '<div class="gm057-note gm057-credit">' + esc(vm.credit) + '</div>';
    html += '</div>';
    return html;
  }

  // 与《暗潮地牢》设置面板同款视觉；全部类名带 gm057- 前缀，避免污染宿主页面样式。
  var CSS_TEXT = [
    ".gm057-overlay{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-start;justify-content:center;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:calc(16px + env(safe-area-inset-top)) calc(14px + env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) calc(14px + env(safe-area-inset-left));background:radial-gradient(ellipse at 50% 30%,rgba(22,15,30,.92),rgba(4,2,8,.97));touch-action:pan-y;box-sizing:border-box}",
    ".gm057-overlay[hidden]{display:none!important}",
    ".gm057-overlay *,.gm057-overlay *::before,.gm057-overlay *::after{box-sizing:border-box}",
    ".gm057-panel{position:relative;width:100%;max-width:420px;margin:auto;display:flex;flex-direction:column;gap:11px;color:#e6dac2;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;animation:gm057-pin .22s ease-out}",
    "@keyframes gm057-pin{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}",
    ".gm057-h2{font-family:var(--gf,'GameFont','Songti SC','STSong',serif);font-size:30px;letter-spacing:6px;text-align:center;background:linear-gradient(180deg,#fffaf0,#efcb7c 60%,#b8843a);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 3px rgba(0,0,0,.85));margin:0 0 2px}",
    ".gm057-tog{display:flex;align-items:center;gap:10px;padding:13px 14px;border-radius:8px;text-align:left;background:linear-gradient(180deg,rgba(32,25,42,.9),rgba(16,12,22,.9));border:1px solid rgba(255,255,255,.06);color:#e6dac2;font:inherit;cursor:pointer;appearance:none;-webkit-appearance:none;margin:0;width:100%}",
    ".gm057-tog:active{transform:translateY(1px)}",
    ".gm057-tog div{flex:1;display:flex;flex-direction:column;min-width:0}",
    ".gm057-tog b{font-family:var(--gf,'GameFont','Songti SC','STSong',serif);font-weight:400;font-size:16px;letter-spacing:1px;line-height:1.35}",
    ".gm057-tog small{color:#9c907c;font-size:11px;line-height:1.35}",
    ".gm057-tog i{flex:none;width:42px;height:22px;border-radius:11px;background:#2a2430;border:1px solid rgba(255,255,255,.12);position:relative;transition:background .2s}",
    ".gm057-tog i::after{content:'';position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#8a8090;transition:left .2s}",
    ".gm057-tog.on i{background:linear-gradient(180deg,#e2b25c,#9a6a26);border-color:#ffe0a0}",
    ".gm057-tog.on i::after{left:22px;background:#fff6dc}",
    ".gm057-btn{position:relative;display:block;width:100%;padding:12px 10px;border-radius:8px;font-family:var(--gf,'GameFont','Songti SC','STSong',serif);font-size:17px;letter-spacing:3px;color:#f0e2c4;background:linear-gradient(180deg,rgba(44,34,58,.96),rgba(18,13,24,.96));border:1px solid rgba(255,255,255,.18);box-shadow:inset 0 1px rgba(255,255,255,.07),0 3px 8px rgba(0,0,0,.45);cursor:pointer;appearance:none;-webkit-appearance:none;margin:0}",
    ".gm057-btn:active{transform:translateY(1px) scale(.99)}",
    ".gm057-btn.gm057-back{margin-top:2px}",
    ".gm057-note{font-size:12px;color:#9c907c;text-align:center;line-height:1.45}",
    ".gm057-credit{font-size:10.5px;opacity:.75}"
  ].join("");

  function ensureStyles(doc) {
    if (!doc) return null;
    var old = doc.getElementById("gm057-settings-style");
    if (old) return old;
    var style = doc.createElement("style");
    style.id = "gm057-settings-style";
    style.textContent = CSS_TEXT;
    (doc.head || doc.documentElement || doc.body).appendChild(style);
    return style;
  }

  function createMemoryStorage() {
    var data = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
      setItem: function (k, v) { data[k] = String(v); },
      removeItem: function (k) { delete data[k]; },
      clear: function () { data = {}; },
      _dump: function () { return clone(data); }
    };
  }

  function pickStorage(storage) {
    if (storage && typeof storage.getItem === "function" && typeof storage.setItem === "function") return storage;
    try {
      if (root && root.localStorage) {
        root.localStorage.getItem("__gm057_probe__");
        return root.localStorage;
      }
    } catch (e) {}
    return createMemoryStorage();
  }

  function createStore(options) {
    var opts = isObj(options) ? options : {};
    var list = normalizeItems(opts.items);
    var storageKey = typeof opts.storageKey === "string" && opts.storageKey ? opts.storageKey : STORAGE_KEY;
    var storage = pickStorage(opts.storage);
    var subs = [];
    var state = load();
    save();

    function load() {
      var raw = null;
      try { raw = JSON.parse(storage.getItem(storageKey) || "null"); } catch (e) { raw = null; }
      state = normalize(raw, list);
      return state;
    }
    function save() {
      try { storage.setItem(storageKey, JSON.stringify(state)); } catch (e) {}
    }
    function emit(type, extra) {
      var evt = { type: type, settings: clone(state) };
      if (extra) for (var k in extra) if (Object.prototype.hasOwnProperty.call(extra, k)) evt[k] = extra[k];
      var copy = subs.slice();
      for (var i = 0; i < copy.length; i++) {
        try { copy[i](evt, clone(state)); } catch (e) {}
      }
    }
    function get() { return clone(state); }
    function set(key, value) {
      var it = findItem(key, list);
      if (!it) return { ok: false, reason: "unknown_key", key: key, settings: get() };
      var next;
      if (it.kind === "enum") {
        if (value !== true && value !== false && value !== it.onValue && value !== it.offValue) {
          return { ok: false, reason: "invalid_value", key: key, settings: get() };
        }
        next = setValue(state, key, value, list);
      } else {
        next = setValue(state, key, value, list);
      }
      var changed = next[key] !== state[key];
      state = next;
      if (changed) { save(); emit("setting_changed", { key: key, value: state[key], on: valueOn(it, state[key]) }); }
      return { ok: true, changed: changed, key: key, value: state[key], on: valueOn(it, state[key]), settings: get() };
    }
    function toggleSettingKey(key) {
      var it = findItem(key, list);
      if (!it) return { ok: false, reason: "unknown_key", key: key, settings: get() };
      var next = toggle(state, key, list);
      var changed = next[key] !== state[key];
      state = next;
      if (changed) { save(); emit("setting_changed", { key: key, value: state[key], on: valueOn(it, state[key]) }); }
      return { ok: true, changed: changed, key: key, value: state[key], on: valueOn(it, state[key]), settings: get() };
    }
    function reset() {
      state = defaults(list);
      save();
      emit("settings_reset", {});
      return get();
    }
    function replace(raw) {
      state = normalize(raw, list);
      save();
      emit("settings_replaced", {});
      return get();
    }
    function subscribe(fn) {
      if (typeof fn !== "function") return function () {};
      subs.push(fn);
      return function () {
        var idx = subs.indexOf(fn);
        if (idx >= 0) subs.splice(idx, 1);
      };
    }
    function snapshot() {
      return { schema: SCHEMA, module: MODULE_CODE, storageKey: storageKey, items: clone(list), settings: get() };
    }
    function reload() { load(); emit("settings_loaded", {}); return get(); }

    return {
      get: get,
      settings: get,
      set: set,
      toggle: toggleSettingKey,
      reset: reset,
      replace: replace,
      reload: reload,
      subscribe: subscribe,
      snapshot: snapshot,
      storageKey: function () { return storageKey; },
      items: function () { return clone(list); }
    };
  }

  function mount(options) {
    var opts = isObj(options) ? options : {};
    var doc = opts.doc || (root && root.document) || null;
    if (!doc || !doc.createElement) throw new Error("GM057Settings.mount 需要浏览器 document 或传入 doc");
    var list = normalizeItems(opts.items);
    var store = opts.store && typeof opts.store.get === "function" ? opts.store : createStore({
      storage: opts.storage, storageKey: opts.storageKey, items: list
    });
    ensureStyles(doc);
    var host = opts.container || doc.body || doc.documentElement;
    var overlay = doc.createElement("div");
    overlay.className = "gm057-overlay";
    overlay.setAttribute("data-gm057-root", "1");
    overlay.hidden = !opts.startOpen;
    var renderOpts = {
      title: opts.title, items: list, backLabel: opts.backLabel,
      credit: opts.credit === undefined ? "" : opts.credit
    };
    var destroyed = false;
    var isOpenState = false;

    function getViewModel() { return buildViewModel(store.get(), renderOpts); }
    function render() { overlay.innerHTML = renderPanelHtml(store.get(), renderOpts); }
    function call(name, arg1, arg2) {
      if (typeof opts[name] !== "function") return undefined;
      try { return opts[name](arg1, arg2); } catch (e) { return undefined; }
    }
    function apply(reason) {
      var st = store.get();
      call("onApply", st, reason || null);
      return st;
    }
    function open() {
      if (destroyed) return false;
      isOpenState = true;
      overlay.hidden = false;
      render();
      var st = store.get();
      call("onEvent", { type: "panel_opened", settings: st });
      return true;
    }
    function close(reason) {
      if (destroyed) return false;
      var was = isOpenState;
      isOpenState = false;
      overlay.hidden = true;
      var st = store.get();
      if (was) call("onEvent", { type: "panel_closed", reason: reason || "program", settings: st });
      call("onBack", st, { reason: reason || "program" });
      return true;
    }
    function toggleKey(key) {
      var res = store.toggle(key);
      if (!res.ok) return res;
      apply({ key: key, value: res.value, on: res.on, source: "toggle" });
      if (isOpenState) render();
      call("onEvent", { type: "setting_changed", key: key, value: res.value, on: res.on, settings: store.get() });
      return res;
    }
    function setKey(key, value) {
      var res = store.set(key, value);
      if (!res.ok) return res;
      apply({ key: key, value: res.value, on: res.on, source: "set" });
      if (isOpenState) render();
      call("onEvent", { type: "setting_changed", key: key, value: res.value, on: res.on, settings: store.get() });
      return res;
    }
    function refresh() { if (isOpenState) render(); return getViewModel(); }
    function onOverlayClick(ev) {
      var t = ev && ev.target;
      if (!t || !t.closest) return;
      var keyEl = t.closest("[data-gm057-key]");
      if (keyEl && overlay.contains(keyEl)) { toggleKey(keyEl.getAttribute("data-gm057-key")); return; }
      var backEl = t.closest('[data-gm057-action="back"]');
      if (backEl && overlay.contains(backEl)) close("back");
    }
    function onKeydown(ev) {
      if (!isOpenState) return;
      if (ev && (ev.key === "Escape" || ev.key === "Esc" || ev.keyCode === 27)) {
        if (typeof ev.preventDefault === "function") ev.preventDefault();
        if (typeof ev.stopPropagation === "function") ev.stopPropagation();
        close("escape");
      }
    }
    overlay.addEventListener("click", onOverlayClick);
    doc.addEventListener("keydown", onKeydown, true);
    host.appendChild(overlay);
    render();

    var api = {
      open: open,
      close: close,
      isOpen: function () { return isOpenState; },
      toggle: toggleKey,
      set: setKey,
      refresh: refresh,
      apply: apply,
      getSettings: function () { return store.get(); },
      getViewModel: getViewModel,
      reset: function () { var st = store.reset(); apply({ source: "reset" }); if (isOpenState) render(); return st; },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        isOpenState = false;
        overlay.removeEventListener("click", onOverlayClick);
        doc.removeEventListener("keydown", onKeydown, true);
        if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      },
      overlay: overlay,
      store: store
    };

    if (opts.applyOnMount !== false) apply({ source: "mount" });
    if (opts.startOpen) {
      isOpenState = true;
      overlay.hidden = false;
      render();
      call("onEvent", { type: "panel_opened", settings: store.get() });
    }
    return api;
  }

  return {
    SCHEMA: SCHEMA,
    MODULE_ID: MODULE_ID,
    MODULE_CODE: MODULE_CODE,
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    DEFAULT_CREDIT: DEFAULT_CREDIT,
    DEFAULT_ITEMS: clone(DEFAULT_ITEMS),
    CSS_TEXT: CSS_TEXT,
    defaultItems: defaultItems,
    normalizeItems: normalizeItems,
    defaults: defaults,
    normalize: normalize,
    isOn: isOn,
    toggle: toggle,
    setValue: setValue,
    buildViewModel: buildViewModel,
    viewModel: buildViewModel,
    renderPanelHtml: renderPanelHtml,
    panelHtml: renderPanelHtml,
    ensureStyles: ensureStyles,
    createMemoryStorage: createMemoryStorage,
    createStore: createStore,
    mount: mount
  };
});