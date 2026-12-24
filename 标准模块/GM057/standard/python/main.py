# -*- coding: utf-8 -*-
"""GM057 通用设置面板（暗潮地牢同款开关设置页）· v1.0.0 Python 标准逻辑入口
接口：IF-101 settings.panel
作用｜与 standard/web/gm057_settings_panel_core.js 同口径：设置项定义/默认值/校验、
      Web Storage 风格持久化、只读视图模型；不依赖第三方库、不依赖 DOM。
输入｜SettingsStore(storage=None, storage_key=..., items=None)、normalize_settings 等
输出｜SettingsStore.get/set/toggle/reset/replace/snapshot/view_model
"""
from __future__ import annotations

import copy
import json

SCHEMA = "gameplug.settings_panel/1.0"
MODULE_ID = "generic:settings-panel"
MODULE_CODE = "GM057"
VERSION = "1.0.0"
STORAGE_KEY = "gm057_settings_v1"
DEFAULT_CREDIT = "美术素材 Kenney Tiny Dungeon（CC0）· 字体 站酷小薇（OFL）· 音效为程序实时合成"

DEFAULT_ITEMS = [
    {"key": "sound", "label": "音效", "desc": "", "kind": "bool", "default": True},
    {"key": "numbers", "label": "伤害数字", "desc": "", "kind": "bool", "default": True},
    {"key": "fx", "label": "华丽特效", "desc": "关闭可提升低端机流畅度", "kind": "enum",
     "default": "high", "on_value": "high", "off_value": "low"},
    {"key": "autoCast", "label": "自动释放主动道具", "desc": "敌人密集或血量低时自动使用",
     "kind": "bool", "default": False},
]


def default_items():
    return copy.deepcopy(DEFAULT_ITEMS)


def normalize_items(items=None):
    src = items if isinstance(items, list) and items else DEFAULT_ITEMS
    out = []
    for raw in src:
        if not isinstance(raw, dict) or not isinstance(raw.get("key"), str) or not raw.get("key"):
            continue
        kind = "enum" if raw.get("kind") == "enum" else "bool"
        item = {
            "key": raw["key"],
            "label": str(raw.get("label") or raw["key"]),
            "desc": "" if raw.get("desc") is None else str(raw.get("desc")),
            "kind": kind,
        }
        if kind == "enum":
            item["onValue"] = "on" if raw.get("onValue", raw.get("on_value")) is None else raw.get("onValue", raw.get("on_value"))
            item["offValue"] = "off" if raw.get("offValue", raw.get("off_value")) is None else raw.get("offValue", raw.get("off_value"))
            default = raw.get("default", item["onValue"])
            if default not in (item["onValue"], item["offValue"]):
                default = item["onValue"]
            item["default"] = default
        else:
            item["default"] = bool(raw.get("default", False))
        out.append(item)
    return copy.deepcopy(out) if out else copy.deepcopy(DEFAULT_ITEMS)


def defaults(items=None):
    out = {}
    for item in normalize_items(items):
        out[item["key"]] = item["default"]
    return out


def _find_item(key, items=None):
    for item in normalize_items(items):
        if item["key"] == key:
            return item
    return None


def normalize_settings(raw=None, items=None):
    """把任意输入归一化为合法设置对象；缺失/非法值回落到默认值。"""
    lst = normalize_items(items)
    src = raw if isinstance(raw, dict) else {}
    out = {}
    for item in lst:
        val = src.get(item["key"])
        if item["kind"] == "enum":
            if val is None:
                out[item["key"]] = item["default"]
            elif val in (item["onValue"], item["offValue"]):
                out[item["key"]] = val
            elif val is True:
                out[item["key"]] = item["onValue"]
            elif val is False:
                out[item["key"]] = item["offValue"]
            else:
                out[item["key"]] = item["default"]
        else:
            out[item["key"]] = bool(item["default"]) if val is None else bool(val)
    return out


def is_on(settings, key, items=None):
    lst = normalize_items(items)
    item = _find_item(key, lst)
    if not item:
        return False
    norm = normalize_settings(settings, lst)
    if item["kind"] == "enum":
        return norm[key] != item["offValue"]
    return bool(norm[key])


def toggle_setting(settings, key, items=None):
    """返回翻转后的新字典；未知 key 返回归一化副本，不抛异常。"""
    lst = normalize_items(items)
    out = normalize_settings(settings, lst)
    item = _find_item(key, lst)
    if not item:
        return out
    if item["kind"] == "enum":
        out[key] = item["offValue"] if out[key] == item["onValue"] else item["onValue"]
    else:
        out[key] = not out[key]
    return out


def set_setting(settings, key, value, items=None):
    lst = normalize_items(items)
    out = normalize_settings(settings, lst)
    item = _find_item(key, lst)
    if not item:
        return out
    if item["kind"] == "enum":
        if value is True:
            out[key] = item["onValue"]
        elif value is False:
            out[key] = item["offValue"]
        elif value in (item["onValue"], item["offValue"]):
            out[key] = value
    else:
        out[key] = bool(value)
    return out


def build_view_model(settings=None, options=None):
    opts = options if isinstance(options, dict) else {}
    lst = normalize_items(opts.get("items"))
    st = normalize_settings(settings, lst)
    rows = []
    for item in lst:
        val = st[item["key"]]
        on = (val != item["offValue"]) if item["kind"] == "enum" else bool(val)
        rows.append({
            "key": item["key"], "label": item["label"], "desc": item["desc"],
            "kind": item["kind"], "role": "switch", "value": val, "on": on,
        })
    credit = DEFAULT_CREDIT if opts.get("credit") is None else str(opts.get("credit") or "")
    return {
        "schema": SCHEMA,
        "title": "设置" if opts.get("title") is None else str(opts.get("title")),
        "items": rows,
        "backLabel": "返回" if opts.get("backLabel") is None else str(opts.get("backLabel")),
        "credit": credit,
    }


class MemoryStorage:
    """Web Storage 同形接口的内存实现。"""

    def __init__(self):
        self._data = {}

    def get_item(self, key):
        return self._data.get(key)

    def set_item(self, key, value):
        self._data[key] = str(value)

    def remove_item(self, key):
        self._data.pop(key, None)

    def clear(self):
        self._data.clear()


class _PyStorageAdapter:
    """把 Python 风格 get_item/set_item 适配为 JS 风格 getItem/setItem（同时兼容两者）。"""

    def __init__(self, storage=None):
        self.s = storage if storage is not None else MemoryStorage()

    def _get(self, key):
        fn = getattr(self.s, "get_item", None) or getattr(self.s, "getItem", None)
        return fn(key) if fn else None

    def _set(self, key, value):
        fn = getattr(self.s, "set_item", None) or getattr(self.s, "setItem", None)
        if fn:
            fn(key, value)


class SettingsStore:
    """设置存储：load/normalize/persist/subscribe，与 JS GM057Settings.createStore 同口径。"""

    def __init__(self, storage=None, storage_key=None, items=None, options=None):
        self.items = normalize_items(items)
        self.storage_key = storage_key or STORAGE_KEY
        self.storage = _PyStorageAdapter(storage)
        self._subs = []
        self._state = self._load()
        self._save()

    def _load(self):
        raw = None
        try:
            text = self.storage._get(self.storage_key)
            raw = json.loads(text) if text else None
        except Exception:
            raw = None
        self._state = normalize_settings(raw, self.items)
        return copy.deepcopy(self._state)

    def _save(self):
        try:
            self.storage._set(self.storage_key, json.dumps(self._state, ensure_ascii=False))
        except Exception:
            pass

    def _emit(self, event_type, extra=None):
        evt = {"type": event_type, "settings": copy.deepcopy(self._state)}
        if extra:
            evt.update(extra)
        for fn in list(self._subs):
            try:
                fn(copy.deepcopy(evt))
            except Exception:
                pass

    def get(self):
        return copy.deepcopy(self._state)

    def set(self, key, value):
        item = _find_item(key, self.items)
        if not item:
            return {"ok": False, "reason": "unknown_key", "key": key, "settings": self.get()}
        if item["kind"] == "enum" and not isinstance(value, bool) and value not in (item["onValue"], item["offValue"]):
            return {"ok": False, "reason": "invalid_value", "key": key, "settings": self.get()}
        nxt = set_setting(self._state, key, value, self.items)
        changed = nxt[key] != self._state[key]
        self._state = nxt
        if changed:
            self._save()
            self._emit("setting_changed", {"key": key, "value": self._state[key],
                                           "on": is_on(self._state, key, self.items)})
        return {"ok": True, "changed": changed, "key": key, "value": self._state[key],
                "on": is_on(self._state, key, self.items), "settings": self.get()}

    def toggle(self, key):
        item = _find_item(key, self.items)
        if not item:
            return {"ok": False, "reason": "unknown_key", "key": key, "settings": self.get()}
        nxt = toggle_setting(self._state, key, self.items)
        changed = nxt[key] != self._state[key]
        self._state = nxt
        if changed:
            self._save()
            self._emit("setting_changed", {"key": key, "value": self._state[key],
                                           "on": is_on(self._state, key, self.items)})
        return {"ok": True, "changed": changed, "key": key, "value": self._state[key],
                "on": is_on(self._state, key, self.items), "settings": self.get()}

    def reset(self):
        self._state = defaults(self.items)
        self._save()
        self._emit("settings_reset")
        return self.get()

    def replace(self, raw):
        self._state = normalize_settings(raw, self.items)
        self._save()
        self._emit("settings_replaced")
        return self.get()

    def reload(self):
        self._load()
        self._emit("settings_loaded")
        return self.get()

    def subscribe(self, fn):
        if not callable(fn):
            return lambda: None
        self._subs.append(fn)

        def unsubscribe():
            if fn in self._subs:
                self._subs.remove(fn)
        return unsubscribe

    def view_model(self, options=None):
        opts = dict(options or {})
        opts.setdefault("items", self.items)
        return build_view_model(self._state, opts)

    def snapshot(self):
        return {"schema": SCHEMA, "module": MODULE_CODE, "storageKey": self.storage_key,
                "items": copy.deepcopy(self.items), "settings": self.get()}


def create_store(storage=None, storage_key=None, items=None):
    return SettingsStore(storage=storage, storage_key=storage_key, items=items)


def demo_run():
    store = SettingsStore()
    log = [{"open": True, "settings": store.get(), "model": store.view_model()}]
    for key in ("sound", "fx", "autoCast", "numbers"):
        log.append({"toggle": key, "result": store.toggle(key)})
    return log


if __name__ == "__main__":
    print(json.dumps(demo_run(), ensure_ascii=False, indent=2))