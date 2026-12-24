/* GM016 通用面板 · 通用面板能力适配层（GM016PanelCapability）v0.1.0
 * 作用｜把 GM016Core 的 PanelHost（注册 / 页面栈 / 模态阻断 / 内容版本 / 事件）统一接到宿主已有 DOM 挂载点，
 *       两游戏共用同一套面板能力；不合并业务面板、不注入主题 CSS，业务内容与视觉壳仍由各游戏适配器提供。
 * 输入｜{ core?: GM016Core, doc?: document, hideClass?: 'hidden' }
 * 输出｜{ register, open, sync, close, closeAll, isOpen, getActivePanel, getStack, getView, getHost, getStats, destroy }
 * 约定｜register({ id, kind, modal, closable, backdrop_close, escape_close, target, render, onShow, onHide, meta })
 *       render(targetEl, data, ctx) 在面板打开或内容变化时调用；onHide(targetEl, ctx) 在面板关闭后调用。
 */
(function (root, factory) {
  "use strict";
  var api = factory(root || globalThis);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM016PanelCapability = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function dataSig(data) {
    if (data === undefined) data = null;
    try { return JSON.stringify(data); } catch (e) { return String(data); }
  }
  function cloneData(data) {
    if (data === null || data === undefined) return null;
    try { return JSON.parse(JSON.stringify(data)); } catch (e) { return null; }
  }

  function create(options) {
    var opts = isObj(options) ? options : {};
    var core = opts.core || (root && root.GM016Core);
    if (!core || typeof core.createPanelHost !== "function") {
      throw new Error("GM016PanelCapability 需要先加载 GM016Core");
    }
    var doc = opts.doc || (root && root.document) || null;
    var host = core.createPanelHost();
    var panels = {};
    var panelOrder = [];
    var revSeq = 0;
    var dirty = false;
    var batching = 0;
    var applying = false;
    var destroyed = false;
    var hideClass = (typeof opts.hideClass === "string" && opts.hideClass) ? opts.hideClass : "hidden";

    function targetOf(panel) {
      var t = panel.target;
      if (typeof t === "function") {
        try { t = t(); } catch (e) { t = null; }
      }
      if (typeof t === "string" && doc && typeof doc.getElementById === "function") t = doc.getElementById(t);
      return t || null;
    }
    function makeCtx(panelId, content, activeId, view) {
      return {
        core: core,
        host: host,
        panel_id: panelId,
        is_active: panelId === activeId,
        content: content || null,
        view: view || null
      };
    }
    function markStaleUnderSharedTargets(stack) {
      for (var i = 0; i < stack.length; i++) {
        var pi = panels[stack[i].panel_id];
        if (!pi) continue;
        var ti = targetOf(pi);
        if (!ti) continue;
        for (var j = i + 1; j < stack.length; j++) {
          var pj = panels[stack[j].panel_id];
          if (!pj) continue;
          if (targetOf(pj) === ti) {
            pi.rendered = false;
            pi.lastSig = null;
            break;
          }
        }
      }
    }
    function renderPanel(panel, target, stackItem, activeId, view) {
      var content = stackItem.content || { type: "empty", renderer: null, view: null, data: null, meta: {} };
      var sig = dataSig(content.data) + "|" + dataSig(content.meta);
      if (panel.rendered && panel.lastSig === sig) return;
      if (typeof panel.cleanup === "function") {
        try { panel.cleanup(); } catch (e) { /* 清理异常隔离 */ }
        panel.cleanup = null;
      }
      var ret = null;
      if (typeof panel.render === "function") {
        ret = panel.render(target, content.data === undefined ? null : content.data, makeCtx(panel.id, content, activeId, view));
        if (typeof ret === "function") panel.cleanup = ret;
        else if (ret && typeof ret.unmount === "function") panel.cleanup = function () { ret.unmount(); };
      }
      panel.rendered = true;
      panel.lastSig = sig;
    }
    function applyView() {
      dirty = false;
      if (destroyed || !doc) return;
      applying = true;
      try {
        var view = host.get_view_model();
        var stack = (view && view.stack) || [];
        var activeId = view ? view.active_panel_id : null;
        var openMap = {};
        var openTargets = [];
        var i, j, panel, target;
        for (i = 0; i < stack.length; i++) {
          openMap[stack[i].panel_id] = stack[i];
          panel = panels[stack[i].panel_id];
          if (!panel) continue;
          target = targetOf(panel);
          if (target && openTargets.indexOf(target) < 0) openTargets.push(target);
        }
        // 关闭已不在栈内的面板：清理内容；共享挂载点仍被其他面板使用时不清空
        for (i = 0; i < panelOrder.length; i++) {
          panel = panels[panelOrder[i]];
          if (!panel || openMap[panel.id] || !panel.wasOpen) continue;
          target = targetOf(panel);
          if (typeof panel.cleanup === "function") {
            try { panel.cleanup(); } catch (e) { /* 清理异常隔离 */ }
            panel.cleanup = null;
          }
          if (target && openTargets.indexOf(target) < 0) {
            if (typeof panel.onHide === "function") {
              try { panel.onHide(target, makeCtx(panel.id, null, activeId, view)); } catch (e) { /* 关闭回调异常隔离 */ }
            }
            if (target.classList) target.classList.add(hideClass);
          }
          panel.wasOpen = false;
          panel.rendered = false;
          panel.lastSig = null;
          panel.lastRequestSig = null;
        }
        // 同一挂载点只渲染栈顶面板；被盖住的下层面板下次露出时重渲染
        markStaleUnderSharedTargets(stack);
        var topPanels = [];
        for (i = 0; i < stack.length; i++) {
          panel = panels[stack[i].panel_id];
          if (!panel) continue;
          target = targetOf(panel);
          if (!target) continue;
          var found = -1;
          for (j = 0; j < topPanels.length; j++) if (topPanels[j].target === target) { found = j; break; }
          if (found >= 0) topPanels[found] = { panel: panel, target: target, item: stack[i] };
          else topPanels.push({ panel: panel, target: target, item: stack[i] });
        }
        for (i = 0; i < topPanels.length; i++) {
          var entry = topPanels[i];
          panel = entry.panel;
          target = entry.target;
          if (target.classList) target.classList.remove(hideClass);
          if (!panel.wasOpen) {
            panel.wasOpen = true;
            if (typeof panel.onShow === "function") {
              try { panel.onShow(target, makeCtx(panel.id, entry.item.content, activeId, view)); } catch (e) { /* 打开回调异常隔离 */ }
            }
          }
          renderPanel(panel, target, entry.item, activeId, view);
        }
      } finally {
        applying = false;
      }
    }
    function schedule() {
      dirty = true;
      if (batching === 0 && !applying) applyView();
    }
    function runBatch(fn) {
      batching += 1;
      var result;
      try {
        result = fn();
      } finally {
        batching -= 1;
      }
      if (batching === 0 && dirty && !applying) applyView();
      return result;
    }
    var sub = host.subscribe(function () { schedule(); });

    function register(spec) {
      if (!isObj(spec) || typeof spec.id !== "string" || !spec.id.trim()) {
        return { ok: false, reason: "invalid_panel_adapter" };
      }
      var id = spec.id;
      if (panels[id]) return { ok: false, reason: "panel_exists", panel_id: id };
      var def = {
        id: id,
        title: typeof spec.title === "string" ? spec.title : "",
        description: typeof spec.description === "string" ? spec.description : "",
        kind: spec.kind || "modal",
        content: { type: "custom", renderer: id, data: null, meta: { capability: "gm016-panel-capability" } }
      };
      if (typeof spec.modal === "boolean") def.modal = spec.modal;
      if (typeof spec.closable === "boolean") def.closable = spec.closable;
      if (typeof spec.backdrop_close === "boolean") def.backdrop_close = spec.backdrop_close;
      if (typeof spec.escape_close === "boolean") def.escape_close = spec.escape_close;
      if (spec.width !== undefined) def.width = spec.width;
      if (spec.height !== undefined) def.height = spec.height;
      if (spec.position !== undefined) def.position = spec.position;
      if (isObj(spec.meta)) def.meta = spec.meta;
      var res = host.register_panel(def);
      if (!res || !res.ok) return res;
      panels[id] = {
        id: id,
        target: spec.target || null,
        render: typeof spec.render === "function" ? spec.render : null,
        onShow: typeof spec.onShow === "function" ? spec.onShow : null,
        onHide: typeof spec.onHide === "function" ? spec.onHide : null,
        cleanup: null,
        wasOpen: false,
        rendered: false,
        lastSig: null,
        lastRequestSig: null
      };
      panelOrder.push(id);
      return res;
    }

    function closeOthers(keepId) {
      var stack = host.get_stack();
      for (var i = stack.length - 1; i >= 0; i--) {
        if (stack[i] !== keepId) host.close_panel(stack[i], "program");
      }
    }

    function open(panelId, data, options) {
      var panel = panels[panelId];
      if (!panel) return { ok: false, reason: "unknown_panel_adapter", panel_id: panelId };
      if (destroyed) return { ok: false, reason: "destroyed" };
      var o = isObj(options) ? options : {};
      var rawData = data === undefined ? null : data;
      var sig = dataSig(rawData);
      return runBatch(function () {
        if (o.replace) closeOthers(panelId);
        var stack = host.get_stack();
        var isOpen = stack.indexOf(panelId) >= 0;
        var payload = cloneData(rawData);
        if (payload === null) payload = {};
        if (!isObj(payload)) payload = { value: payload };
        if (isOpen) {
          if (!o.force && panel.lastRequestSig === sig && host.get_active_panel() === panelId) {
            return { ok: true, panel_id: panelId, unchanged: true, active_panel_id: panelId };
          }
          payload.__rev = ++revSeq;
          panel.lastRequestSig = sig;
          host.focus_panel(panelId);
          return host.set_content(panelId, { type: "custom", renderer: panelId, data: payload });
        }
        payload.__rev = ++revSeq;
        panel.lastRequestSig = sig;
        return host.open_panel(panelId, { content: { type: "custom", renderer: panelId, data: payload } });
      });
    }

    function sync(panelId, shouldOpen, data, options) {
      if (!shouldOpen) return close(panelId);
      return open(panelId, data, options);
    }

    function close(panelId) {
      if (!panels[panelId]) return { ok: false, reason: "unknown_panel_adapter", panel_id: panelId };
      if (host.get_stack().indexOf(panelId) < 0) return { ok: true, panel_id: panelId, already_closed: true };
      return runBatch(function () { return host.close_panel(panelId, "program"); });
    }

    function closeAll() {
      if (!host.get_stack().length) return { ok: true, closed: 0 };
      var count = 0;
      return runBatch(function () {
        while (host.get_stack().length) {
          host.close_panel(null, "program");
          count += 1;
        }
        return { ok: true, closed: count };
      });
    }

    function destroy() {
      if (destroyed) return;
      closeAll();
      destroyed = true;
      try { if (sub && typeof sub.unsubscribe === "function") sub.unsubscribe(); } catch (e) { /* ignore */ }
    }

    return {
      register: register,
      open: open,
      sync: sync,
      close: close,
      closeAll: closeAll,
      isOpen: function (panelId) { return host.get_stack().indexOf(panelId) >= 0; },
      getActivePanel: function () { return host.get_active_panel(); },
      getStack: function () { return host.get_stack(); },
      getView: function () { return host.get_view_model(); },
      getHost: function () { return host; },
      getStats: function () { return host.get_stats(); },
      destroy: destroy
    };
  }

  return { create: create, version: "0.1.0" };
});