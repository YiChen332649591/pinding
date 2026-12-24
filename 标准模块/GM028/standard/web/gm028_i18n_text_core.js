/* GM028 中英文文案表（i18n.text）标准 JS 核心：浏览器 / Node 通用；含语言持久化、变更通知、DOM 绑定与语言切换控件。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GM028 = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = "1.1.0";
  const DEFAULT_LANGUAGES = { "zh-CN": "中文", en: "English" };

  class TextTable {
    constructor(languages, defaultLanguage, options) {
      options = options || {};
      this.languages = Object.assign({}, languages || DEFAULT_LANGUAGES);
      this.defaultLanguage = defaultLanguage || ("zh-CN" in this.languages ? "zh-CN" : (Object.keys(this.languages)[0] || "zh-CN"));
      if (!(this.defaultLanguage in this.languages)) this.languages[this.defaultLanguage] = this.defaultLanguage;
      this.language = this.defaultLanguage;
      this.texts = {};
      this.misses = 0;
      this.revision = 0;
      this._listeners = [];
      this.storage = options.storage || null;
      this.storageKey = options.storageKey || options.storage_key || "";
      if (this.storage && this.storageKey) this.restoreLanguage(this.storage, this.storageKey);
    }

    registerText(key, values) {
      if (typeof key !== "string" || !key.trim() || !values || typeof values !== "object" || Array.isArray(values)) return { ok: false, reason: "invalid_text" };
      key = key.trim();
      const cur = Object.assign({}, this.texts[key] || {});
      let changed = !(key in this.texts);
      for (const lang of Object.keys(values)) {
        if (typeof values[lang] !== "string") continue;
        if (cur[lang] !== values[lang]) { cur[lang] = values[lang]; changed = true; }
        if (!(lang in this.languages)) this.languages[lang] = lang;
      }
      this.texts[key] = cur;
      if (changed) this.revision += 1;
      return { ok: true, key, languages: Object.keys(cur).sort() };
    }

    registerBatch(texts) {
      if (!texts || typeof texts !== "object" || Array.isArray(texts)) return { ok: false, reason: "invalid_batch", count: 0, skipped: 0 };
      let count = 0, skipped = 0;
      for (const key of Object.keys(texts)) {
        const r = this.registerText(key, texts[key]);
        if (r.ok) count += 1; else skipped += 1;
      }
      return { ok: true, count, skipped };
    }

    hasKey(key) { return Object.prototype.hasOwnProperty.call(this.texts, key); }

    unregisterText(key) {
      if (!this.hasKey(key)) return { ok: false, reason: "missing_key", key };
      delete this.texts[key];
      this.revision += 1;
      return { ok: true, key };
    }

    listLanguages() { return Object.keys(this.languages).sort(); }
    listLanguageOptions() { return Object.keys(this.languages).map(code => ({ code, label: this.languages[code] })); }
    currentLanguage() { return this.language; }

    setLanguage(lang, opts) {
      opts = opts || {};
      if (!(lang in this.languages)) return { ok: false, reason: "unknown_language", language: this.language };
      const prev = this.language;
      const changed = prev !== lang;
      if (changed) { this.language = lang; this.revision += 1; }
      if (opts.persist !== false) this.persistLanguage(this.storage, this.storageKey);
      if (changed && opts.silent !== true) this._emit({ type: "language", language: lang, previous: prev, revision: this.revision });
      return { ok: true, language: lang, changed };
    }

    toggleLanguage() {
      const codes = Object.keys(this.languages);
      if (!codes.length) return { ok: false, reason: "no_language", language: this.language };
      const i = codes.indexOf(this.language);
      return this.setLanguage(codes[(i + 1) % codes.length]);
    }

    onChange(fn) {
      if (typeof fn !== "function") return function () {};
      this._listeners.push(fn);
      const self = this;
      return function () {
        const i = self._listeners.indexOf(fn);
        if (i >= 0) self._listeners.splice(i, 1);
      };
    }

    _emit(event) {
      const list = this._listeners.slice();
      for (let i = 0; i < list.length; i += 1) {
        try { list[i](event); } catch (e) { /* 单个监听器异常不阻断其他监听器 */ }
      }
    }

    fallback(key, lang) { return this.getText(key, lang); }

    getText(key, lang, vars) {
      const use = lang || this.language;
      const entry = this.texts[key];
      if (!entry) { this.misses += 1; return key; }
      let text = entry[use];
      if (text == null) text = entry[this.defaultLanguage];
      if (text == null) text = key;
      if (vars && typeof text === "string") {
        for (const k of Object.keys(vars)) text = text.split("{" + k + "}").join(String(vars[k]));
      }
      return text;
    }

    t(key, vars, lang) { return this.getText(key, lang, vars); }

    listTexts(lang) {
      const use = lang || this.language, out = {};
      for (const k of Object.keys(this.texts).sort()) out[k] = this.getText(k, use);
      return out;
    }

    exportTexts() {
      const out = {};
      for (const k of Object.keys(this.texts)) {
        out[k] = Object.assign({}, this.texts[k]);
        for (const lang of Object.keys(out[k])) if (typeof out[k][lang] !== "string") delete out[k][lang];
      }
      return out;
    }

    restoreLanguage(storage, key) {
      const st = storage || this.storage, k = key || this.storageKey;
      if (!st || !k) return { ok: false, reason: "no_storage", language: this.language };
      let raw;
      try { raw = st.getItem(k); } catch (e) { return { ok: false, reason: "storage_error", language: this.language }; }
      if (raw == null || raw === "") return { ok: false, reason: "empty", language: this.language };
      if (!(raw in this.languages)) return { ok: false, reason: "unknown_language", language: this.language };
      if (raw !== this.language) {
        const prev = this.language;
        this.language = raw;
        this.revision += 1;
        this._emit({ type: "language", language: raw, previous: prev, revision: this.revision, source: "restore" });
      }
      return { ok: true, language: raw };
    }

    persistLanguage(storage, key) {
      const st = storage || this.storage, k = key || this.storageKey;
      if (!st || !k) return { ok: false, reason: "no_storage" };
      try { st.setItem(k, this.language); return { ok: true, key: k, language: this.language }; }
      catch (e) { return { ok: false, reason: "storage_error", key: k }; }
    }

    viewState() {
      return {
        language: this.language,
        default_language: this.defaultLanguage,
        languages: this.listLanguages(),
        keys: Object.keys(this.texts).length,
        misses: this.misses,
        revision: this.revision,
        listeners: this._listeners.length
      };
    }

    applyDom(root) {
      let scope = root;
      if (!scope) {
        if (typeof document === "undefined") return { ok: false, reason: "no_dom", updated: 0, language: this.language };
        scope = document;
      }
      if (typeof scope.querySelectorAll !== "function") return { ok: false, reason: "invalid_root", updated: 0, language: this.language };
      let updated = 0;
      const each = function (selector, fn) {
        const nodes = scope.querySelectorAll(selector) || [];
        for (let i = 0; i < nodes.length; i += 1) fn(nodes[i]);
      };
      each("[data-i18n]", el => {
        const key = el.getAttribute("data-i18n");
        if (!key) return;
        el.textContent = this.getText(key);
        updated += 1;
      });
      each("[data-i18n-attr]", el => {
        const specs = String(el.getAttribute("data-i18n-attr") || "").split(/[;,]/);
        for (let i = 0; i < specs.length; i += 1) {
          const part = specs[i].trim(); if (!part) continue;
          const pos = part.indexOf(":"); if (pos <= 0) continue;
          const attr = part.slice(0, pos).trim(), key = part.slice(pos + 1).trim();
          if (!attr || !key) continue;
          el.setAttribute(attr, this.getText(key));
          updated += 1;
        }
      });
      ["title", "placeholder", "aria-label", "alt"].forEach(attr => {
        each("[data-i18n-" + attr + "]", el => {
          const key = el.getAttribute("data-i18n-" + attr);
          if (!key) return;
          el.setAttribute(attr, this.getText(key));
          updated += 1;
        });
      });
      return { ok: true, updated, language: this.language };
    }

    bindDom(root, opts) {
      opts = opts || {};
      const handle = { active: true, unbind: function () {} };
      const refresh = () => this.applyDom(root);
      refresh();
      const off = this.onChange(function () { if (handle.active) refresh(); });
      handle.refresh = refresh;
      handle.unbind = function () {
        if (!handle.active) return;
        handle.active = false;
        off();
      };
      return handle;
    }

    mountSwitcher(container, options) {
      options = options || {};
      const doc = options.document || (container && container.ownerDocument) || (typeof document !== "undefined" ? document : null);
      if (!doc || typeof doc.createElement !== "function") return null;
      const select = doc.createElement("select");
      let cls = "gm028-lang-switch";
      if (options.className) cls += " " + options.className;
      select.className = cls;
      if (options.id) select.id = options.id;
      const aria = options.ariaLabel || options.label || "Language / 语言";
      if (typeof select.setAttribute === "function") select.setAttribute("aria-label", aria);
      const opts = this.listLanguageOptions();
      for (let i = 0; i < opts.length; i += 1) {
        const o = doc.createElement("option");
        o.value = opts[i].code;
        o.textContent = opts[i].label;
        select.appendChild(o);
      }
      select.value = this.language;
      if (typeof select.setAttribute === "function") select.setAttribute("data-current", this.language);
      const onSelChange = () => {
        const v = select.value;
        if (v && v !== this.language) this.setLanguage(v);
      };
      if (typeof select.addEventListener === "function") select.addEventListener("change", onSelChange);
      const off = this.onChange(ev => {
        if (select.value !== ev.language) select.value = ev.language;
        if (typeof select.setAttribute === "function") select.setAttribute("data-current", ev.language);
      });
      if (container && typeof container.appendChild === "function") container.appendChild(select);
      const oldUnbind = select._gm028Unbind;
      select._gm028Unbind = function () {
        off();
        if (typeof select.removeEventListener === "function") select.removeEventListener("change", onSelChange);
        if (typeof oldUnbind === "function") oldUnbind();
      };
      return select;
    }
  }

  return { VERSION, TextTable };
});