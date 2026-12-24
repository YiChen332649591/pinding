/* GM001 本地存档系统 · 浏览器/Node 通用核心（经典脚本，file:// 可直接加载使用） */
(function (root, factory) {
  var api = factory(root);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GM001Core = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  var SCHEMA = 'gameplug.module/2.0';
  var MODULE_ID = 'generic:save-core';
  var MODULE_CODE = 'GM001';
  var MODULE_NAME = '本地存档系统（存读档底座）';
  var VERSION = '1.0.0';
  var PROVIDES = ['save.state'];

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function deepCopy(v) {
    return JSON.parse(JSON.stringify(v));
  }

  function createMemoryStorage(initial) {
    var data = {};
    if (initial && typeof initial === 'object' && !Array.isArray(initial)) {
      Object.keys(initial).forEach(function (k) { data[String(k)] = String(initial[k]); });
    }
    return {
      getItem: function (k) {
        return Object.prototype.hasOwnProperty.call(data, String(k)) ? data[String(k)] : null;
      },
      setItem: function (k, v) { data[String(k)] = String(v); },
      removeItem: function (k) { delete data[String(k)]; },
      key: function (i) {
        var keys = Object.keys(data);
        return i >= 0 && i < keys.length ? keys[i] : null;
      },
      keys: function () { return Object.keys(data); },
      get length() { return Object.keys(data).length; }
    };
  }

  function defaultStorage() {
    try {
      if (root && root.localStorage) {
        var probe = '__gm001_probe__';
        root.localStorage.setItem(probe, '1');
        root.localStorage.removeItem(probe);
        return root.localStorage;
      }
    } catch (_) { /* file:// 或隐私模式不可用时退回内存存储 */ }
    return createMemoryStorage();
  }

  function adaptStorage(storage) {
    if (!storage) return defaultStorage();
    var getItem = null;
    var setItem = null;
    var removeItem = null;
    var keyAt = null;
    var keysFn = null;
    var lengthFn = null;
    if (typeof storage.getItem === 'function') getItem = function (k) { return storage.getItem(k); };
    else if (typeof storage.get_item === 'function') getItem = function (k) { return storage.get_item(k); };
    if (typeof storage.setItem === 'function') setItem = function (k, v) { return storage.setItem(k, v); };
    else if (typeof storage.set_item === 'function') setItem = function (k, v) { return storage.set_item(k, v); };
    if (typeof storage.removeItem === 'function') removeItem = function (k) { return storage.removeItem(k); };
    else if (typeof storage.remove_item === 'function') removeItem = function (k) { return storage.remove_item(k); };
    if (typeof storage.key === 'function') keyAt = function (i) { return storage.key(i); };
    if (typeof storage.keys === 'function') keysFn = function () { return storage.keys(); };
    if (typeof storage.length === 'number') lengthFn = function () { return storage.length; };
    if (!getItem || !setItem || !removeItem) {
      throw new Error('createSaveStore 需要 storage（浏览器 localStorage 或同接口对象：getItem / setItem / removeItem / key / length）');
    }
    return {
      getItem: getItem,
      setItem: setItem,
      removeItem: removeItem,
      keys: function () {
        if (keysFn) return keysFn();
        var n = lengthFn ? Number(lengthFn()) || 0 : 0;
        var out = [];
        if (keyAt) {
          for (var i = 0; i < n; i++) {
            var k = keyAt(i);
            if (k !== null && k !== undefined) out.push(k);
          }
        }
        return out;
      },
      get length() { return lengthFn ? Number(lengthFn()) || 0 : 0; }
    };
  }

  function SaveStore(options) {
    options = options || {};
    this.key = String(options.key || 'game_save');
    var ver = options.version;
    this.version = (typeof ver === 'number' && isFinite(ver)) ? ver : 1;
    var slotMode = options.slotMode !== undefined ? options.slotMode : options.slot_mode;
    this.multi = String(slotMode || 'single') === 'multi';
    this.defaults = typeof options.defaults === 'function' ? options.defaults : null;
    this.validate = typeof options.validate === 'function' ? options.validate : null;
    this.storage = adaptStorage(options.storage);
    var nowFn = options.now || options.now_ms || options.nowMs;
    this._now = typeof nowFn === 'function' ? function () {
      var n = nowFn();
      return typeof n === 'number' && isFinite(n) ? n : Date.now();
    } : function () { return Date.now(); };
    var onEvent = options.onEvent || options.on_event;
    this._onEvent = typeof onEvent === 'function' ? onEvent : null;
    this.prefix = this.key + '__';
  }

  SaveStore.prototype._emit = function (type, payload) {
    if (!this._onEvent) return;
    try { this._onEvent(type, payload); } catch (_) { /* 监听器自己的错不影响存档 */ }
  };

  SaveStore.prototype._storageKey = function (slot) {
    if (!this.multi) return this.key;
    var name = slot == null ? '' : String(slot).trim();
    if (!name) throw new Error('bad_slot');
    return this.prefix + name;
  };

  SaveStore.prototype._fallback = function () {
    var data = {};
    if (this.defaults) {
      try { data = this.defaults(); } catch (_) { data = {}; }
    }
    if (!isPlainObject(data)) return {};
    try { return deepCopy(data); } catch (_) { return {}; }
  };

  SaveStore.prototype.load = function (slot) {
    var k;
    try { k = this._storageKey(slot); } catch (_) {
      var r0 = { ok: false, data: this._fallback(), error: 'bad_slot' };
      this._emit('load_completed', r0);
      return r0;
    }
    var raw;
    try { raw = this.storage.getItem(k); } catch (_) {
      var r1 = { ok: false, data: this._fallback(), error: 'read_failed' };
      this._emit('load_completed', r1);
      return r1;
    }
    if (raw === null || raw === undefined) {
      var r2 = { ok: false, data: this._fallback(), error: 'not_found' };
      this._emit('load_completed', r2);
      return r2;
    }
    var data;
    try { data = JSON.parse(raw); } catch (_) {
      var r3 = { ok: false, data: this._fallback(), error: 'corrupt' };
      this._emit('load_completed', r3);
      return r3;
    }
    if (!isPlainObject(data)) {
      var r4 = { ok: false, data: this._fallback(), error: 'corrupt' };
      this._emit('load_completed', r4);
      return r4;
    }
    var base = this._fallback();
    var merged = Object.assign({}, base, data);
    if (this.validate) {
      try {
        var cleaned = this.validate(deepCopy(merged), deepCopy(base));
        merged = isPlainObject(cleaned) ? cleaned : base;
      } catch (_) {
        var r5 = { ok: false, data: base, error: 'corrupt' };
        this._emit('load_completed', r5);
        return r5;
      }
    }
    var r6 = { ok: true, data: merged };
    this._emit('load_completed', r6);
    return r6;
  };

  SaveStore.prototype.save = function (data, slot) {
    var k;
    try { k = this._storageKey(slot); } catch (_) {
      var r0 = { ok: false, error: 'bad_slot' };
      this._emit('save_completed', r0);
      return r0;
    }
    if (!isPlainObject(data)) {
      var r1 = { ok: false, error: 'invalid_data' };
      this._emit('save_completed', r1);
      return r1;
    }
    var payload;
    try { payload = Object.assign({}, data); } catch (_) {
      var r2 = { ok: false, error: 'invalid_data' };
      this._emit('save_completed', r2);
      return r2;
    }
    if (payload.version === undefined && payload.v === undefined) payload.version = this.version;
    if (payload.updated_at === undefined) payload.updated_at = this._now();
    var raw;
    try { raw = JSON.stringify(payload); } catch (_) {
      var r3 = { ok: false, error: 'not_serializable' };
      this._emit('save_completed', r3);
      return r3;
    }
    try {
      this.storage.setItem(k, raw);
      var r4 = { ok: true };
      this._emit('save_completed', r4);
      return r4;
    } catch (_) {
      var r5 = { ok: false, error: 'write_failed' };
      this._emit('save_completed', r5);
      return r5;
    }
  };

  SaveStore.prototype.clear = function (slot) {
    var k;
    try { k = this._storageKey(slot); } catch (_) { return { ok: false, error: 'bad_slot' }; }
    try {
      this.storage.removeItem(k);
      return { ok: true };
    } catch (_) { return { ok: false, error: 'write_failed' }; }
  };

  SaveStore.prototype._describe = function (name, raw) {
    var info = null;
    try { info = JSON.parse(raw); } catch (_) { info = null; }
    var o = isPlainObject(info) ? info : {};
    var saved = o.updated_at !== undefined ? o.updated_at
      : (o.timestamp !== undefined ? o.timestamp : (o.t !== undefined ? o.t : null));
    var ver = o.version !== undefined ? o.version : (o.v !== undefined ? o.v : null);
    return { slot: name, saved_at: saved, version: ver, bytes: raw.length };
  };

  SaveStore.prototype.listSlots = function () {
    var self = this;
    var slots = [];
    try {
      if (!this.multi) {
        var raw = this.storage.getItem(this.key);
        if (raw !== null && raw !== undefined) slots.push(this._describe('default', raw));
      } else {
        var keys = this.storage.keys();
        keys.forEach(function (k) {
          if (typeof k === 'string' && k.indexOf(self.prefix) === 0) {
            var raw2 = self.storage.getItem(k);
            if (raw2 !== null && raw2 !== undefined) slots.push(self._describe(k.slice(self.prefix.length), raw2));
          }
        });
      }
    } catch (_) { return { ok: false, slots: [], error: 'read_failed' }; }
    slots.sort(function (a, b) { return (Number(b.saved_at) || 0) - (Number(a.saved_at) || 0); });
    return { ok: true, slots: slots };
  };

  SaveStore.prototype.list_slots = SaveStore.prototype.listSlots;

  function createSaveStore(options) {
    return new SaveStore(options || {});
  }

  return {
    SCHEMA: SCHEMA,
    MODULE_ID: MODULE_ID,
    MODULE_CODE: MODULE_CODE,
    MODULE_NAME: MODULE_NAME,
    VERSION: VERSION,
    PROVIDES: PROVIDES.slice(),
    SaveStore: SaveStore,
    createSaveStore: createSaveStore,
    createMemoryStorage: createMemoryStorage
  };
});