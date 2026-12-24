/* GM016 通用面板 · 可选 form 内容适配器（GM015 表单体渲染，body-only）v0.1.0
 * 只消费 GM015 核心 / get_view_model() / set_draft_value()，不修改 GM015 标准包。
 * 在面板 body 内渲染分组页签 + 字段，不渲染 GM015 自带标题与工具栏；动作栏由 GM016 footer 接管。
 */
(function (root, factory) {
  "use strict";
  var api = factory(root || globalThis);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM016FormAdapter = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function hasKey(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function sameValue(a, b) {
    if (typeof a === "boolean" || typeof b === "boolean") {
      return typeof a === "boolean" && typeof b === "boolean" && a === b;
    }
    if (typeof a === "number" && typeof b === "number") return a === b;
    return a === b;
  }

  function createFormAdapter(form, options) {
    var doc = (root && root.document) ? root.document : (typeof document !== "undefined" ? document : null);
    var opts = isObj(options) ? options : {};
    var labels = isObj(opts.labels) ? opts.labels : {};
    var bodyEl = null;
    var activeGroup = null;
    var suppress = false;
    var mounted = false;
    var unsubscribe = null;
    var lastFormRevision = null;
    var lastError = "";

    function make(tag, cls, text) {
      var el = doc.createElement(tag);
      if (cls) el.className = cls;
      if (text !== undefined && text !== null) el.textContent = String(text);
      return el;
    }
    function clear(el) {
      while (el.firstChild) el.removeChild(el.firstChild);
    }
    function optionLabel(field, opt) {
      var map = labels[field.key];
      if (isObj(map) && hasKey(map, String(opt))) return String(map[String(opt)]);
      return String(opt);
    }
    function setSuppressed(fn) {
      suppress = true;
      var res;
      try { res = fn(); } finally { suppress = false; }
      return res;
    }
    function subscribeForm() {
      if (typeof form.subscribe !== "function") return;
      var sub = form.subscribe(function () {
        if (mounted && !suppress) render();
      });
      if (typeof sub === "function") unsubscribe = sub;
      else if (sub && typeof sub.unsubscribe === "function") unsubscribe = sub.unsubscribe;
    }
    function showNotice(text, isError) {
      lastError = "";
      if (!bodyEl) return;
      var el = bodyEl.querySelector("[data-gm015-notice]");
      if (el) {
        el.textContent = text || "";
        el.className = "gm015-notice" + (isError ? " is-error" : "");
      }
    }
    function renderRow(field) {
      var row = make("div", "gm015-row" + (field.is_dirty ? " is-dirty" : ""));
      row.setAttribute("data-gm015-key", field.key);
      var label = make("div", "gm015-label");
      label.appendChild(make("strong", "", field.name));
      var sub = field.key + " · " + field.type + " · " + field.control;
      if (field.description) sub += " · " + field.description;
      label.appendChild(make("small", "", sub));
      row.appendChild(label);
      var box = make("div", "gm015-control");
      var input;
      if (field.control === "switch") {
        var sw = make("label", "gm015-switch");
        input = make("input");
        input.type = "checkbox";
        input.checked = !!field.value;
        input.disabled = !!field.disabled;
        input.setAttribute("data-gm015-input", field.key);
        sw.appendChild(input);
        sw.appendChild(make("span", "gm015-switch-text", field.value ? "开" : "关"));
        input.addEventListener("change", function () {
          var res = setSuppressed(function () { return form.set_draft_value(field.key, input.checked); });
          if (res && res.ok) render(); else showNotice("写入草稿失败：" + (res && res.reason), true);
        });
        box.appendChild(sw);
      } else if (field.control === "select") {
        input = make("select", "gm015-input");
        input.setAttribute("data-gm015-input", field.key);
        input.disabled = !!field.disabled;
        field.options.forEach(function (opt, idx) {
          var o = make("option", "", optionLabel(field, opt));
          o.value = String(idx);
          if (sameValue(opt, field.value)) o.selected = true;
          input.appendChild(o);
        });
        input.addEventListener("change", function () {
          var idx = Number(input.value);
          var val = field.options[idx];
          var res = setSuppressed(function () { return form.set_draft_value(field.key, val); });
          if (res && res.ok) render(); else showNotice("写入草稿失败：" + (res && res.reason), true);
        });
        box.appendChild(input);
      } else if (field.control === "slider") {
        input = make("input", "gm015-range");
        input.type = "range";
        input.min = field.min;
        input.max = field.max;
        input.step = field.step;
        input.value = field.value;
        input.disabled = !!field.disabled;
        input.setAttribute("data-gm015-input", field.key);
        var out = make("span", "gm015-range-out", field.value);
        input.addEventListener("input", function () { out.textContent = String(input.value); });
        input.addEventListener("change", function () {
          var res = setSuppressed(function () { return form.set_draft_value(field.key, Number(input.value)); });
          if (res && res.ok) render(); else showNotice("写入草稿失败：" + (res && res.reason), true);
        });
        box.appendChild(input);
        box.appendChild(out);
      } else if (field.control === "stepper" || field.control === "number") {
        input = make("input", "gm015-input gm015-number");
        input.type = "number";
        if (field.min !== null && field.min !== undefined) input.min = field.min;
        if (field.max !== null && field.max !== undefined) input.max = field.max;
        input.step = field.control === "stepper" ? "1" : "any";
        input.value = field.value;
        input.disabled = !!field.disabled;
        input.setAttribute("data-gm015-input", field.key);
        input.addEventListener("change", function () {
          var raw = input.value.trim();
          if (raw === "") { showNotice(field.name + " 不能为空", true); input.value = String(field.value); return; }
          var res = setSuppressed(function () { return form.set_draft_value(field.key, Number(raw)); });
          if (res && res.ok) render();
          else { showNotice(field.name + " 输入无效（" + (res && res.reason) + "）", true); input.value = String(field.value); }
        });
        box.appendChild(input);
      } else {
        input = make("input", "gm015-input gm015-text");
        input.type = "text";
        input.value = field.value;
        input.placeholder = field.placeholder || "";
        if (field.max_length !== null && field.max_length !== undefined) input.maxLength = field.max_length;
        input.disabled = !!field.disabled;
        input.setAttribute("data-gm015-input", field.key);
        input.addEventListener("change", function () {
          var res = setSuppressed(function () { return form.set_draft_value(field.key, input.value); });
          if (res && res.ok) render();
          else { showNotice(field.name + " 输入无效（" + (res && res.reason) + "）", true); input.value = String(field.value); }
        });
        box.appendChild(input);
      }
      row.appendChild(box);
      return row;
    }

    function render() {
      if (!mounted || !bodyEl || !doc) return;
      var view = form.get_view_model ? form.get_view_model() : null;
      if (!view) {
        clear(bodyEl);
        bodyEl.appendChild(make("div", "gm015-empty", opts.emptyText || "未加载表单 Schema"));
        lastFormRevision = null;
        return;
      }
      lastFormRevision = view.revision;
      var exists = view.groups.some(function (g) { return g.id === activeGroup; });
      if (!activeGroup || !exists) activeGroup = view.groups.length ? view.groups[0].id : null;
      clear(bodyEl);
      var inner = make("div", "gm015-form-body");
      inner.setAttribute("data-gm015-form", view.form_id);
      if (view.groups.length > 1) {
        var tabs = make("div", "gm015-tabs");
        tabs.setAttribute("role", "tablist");
        view.groups.forEach(function (group) {
          var dirty = group.items.some(function (it) { return it.is_dirty; });
          var tab = make("button", "gm015-tab" + (group.id === activeGroup ? " is-active" : "") + (dirty ? " is-dirty" : ""),
            group.label + " (" + group.items.length + ")" + (dirty ? " •" : ""));
          tab.type = "button";
          tab.setAttribute("role", "tab");
          tab.setAttribute("data-gm015-group", group.id);
          tab.addEventListener("click", function () { activeGroup = group.id; render(); });
          tabs.appendChild(tab);
        });
        inner.appendChild(tabs);
      }
      var active = null;
      for (var gi = 0; gi < view.groups.length; gi++) {
        if (view.groups[gi].id === activeGroup) { active = view.groups[gi]; break; }
      }
      var panel = make("div", "gm015-panel");
      panel.setAttribute("role", "tabpanel");
      if (active && active.description) panel.appendChild(make("p", "gm015-group-desc", active.description));
      if (!active || !active.items.length) {
        panel.appendChild(make("p", "gm015-empty", "这个分组暂无字段"));
      } else {
        active.items.forEach(function (field) { panel.appendChild(renderRow(field)); });
      }
      inner.appendChild(panel);
      var notice = make("p", "gm015-notice", lastError);
      notice.setAttribute("data-gm015-notice", "");
      inner.appendChild(notice);
      bodyEl.appendChild(inner);
    }

    function update(content, ctx) {
      if (!mounted) return;
      var v = form.get_view_model ? form.get_view_model() : null;
      if (!v) { render(); return; }
      if (v.revision !== lastFormRevision) render();
    }
    function unmount() {
      mounted = false;
      if (typeof unsubscribe === "function") { try { unsubscribe(); } catch (e) { /* ignore */ } }
      unsubscribe = null;
      if (bodyEl && bodyEl.parentNode) clear(bodyEl);
      bodyEl = null;
      activeGroup = null;
      lastFormRevision = null;
    }
    function setActiveGroup(gid) {
      var v = form.get_view_model ? form.get_view_model() : null;
      if (!v || !v.groups.some(function (g) { return g.id === gid; })) return false;
      activeGroup = gid;
      render();
      return true;
    }

    return {
      mount: function (el, content, ctx) {
        if (!doc || !el || !form || typeof form.get_view_model !== "function") return null;
        bodyEl = el;
        mounted = true;
        activeGroup = null;
        if (!unsubscribe) subscribeForm();
        render();
        return {
          update: update,
          unmount: unmount,
          refresh: render,
          getActiveGroup: function () { return activeGroup; },
          setActiveGroup: setActiveGroup
        };
      },
      update: update,
      unmount: unmount,
      refresh: render,
      getActiveGroup: function () { return activeGroup; },
      setActiveGroup: setActiveGroup
    };
  }

  return {
    createFormAdapter: createFormAdapter,
    create_form_adapter: createFormAdapter
  };
});