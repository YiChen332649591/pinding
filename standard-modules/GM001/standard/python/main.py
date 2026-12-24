#!/usr/bin/env python3
"""GM001 本地存档系统 · v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM001.json；接口 IF-013 save.state。
参考适配：游戏登记汇总/模块包/通用模块/adapters/GM001_web-localstorage.js。
本文件沿用同一容错口径：缺档 / 损坏 / 读失败回默认值，写失败返回 ok=false 不抛异常。
"""

from __future__ import annotations

import argparse
import copy
import json
import sys
import time
from pathlib import Path

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:save-core"
MODULE_CODE = "GM001"
MODULE_NAME = "本地存档系统（存读档底座）"
VERSION = "1.0.0"
PROVIDES = ["save.state"]


def _is_plain_dict(v):
    return isinstance(v, dict)


class MemoryStorage:
    """键值存储适配器：与 Web localStorage 同接口（get_item / set_item / remove_item / keys）。"""

    def __init__(self, initial=None):
        self._data = {}
        if isinstance(initial, dict):
            for k, v in initial.items():
                self._data[str(k)] = str(v)

    def get_item(self, key):
        return self._data.get(str(key))

    def set_item(self, key, value):
        self._data[str(key)] = str(value)

    def remove_item(self, key):
        self._data.pop(str(key), None)

    def keys(self):
        return list(self._data.keys())


class JsonFileStorage:
    """单文件 JSON 键值存储：把整个键值映射保存在一个 JSON 文件里，适合无界面测试与 Node 端复用。"""

    def __init__(self, path):
        self.path = Path(path)
        self._data = {}
        self._load()

    def _load(self):
        if not self.path.exists():
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            if isinstance(raw, dict):
                self._data = {str(k): str(v) for k, v in raw.items() if isinstance(v, str)}
        except Exception:
            self._data = {}

    def _flush(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(json.dumps(self._data, ensure_ascii=False, indent=2), encoding="utf-8")

    def get_item(self, key):
        return self._data.get(str(key))

    def set_item(self, key, value):
        self._data[str(key)] = str(value)
        self._flush()

    def remove_item(self, key):
        self._data.pop(str(key), None)
        self._flush()

    def keys(self):
        return list(self._data.keys())


class SaveStore:
    """本地存档底座，方法名对应契约 load / save / clear / listSlots。"""

    def __init__(
        self,
        key="game_save",
        version=1,
        slot_mode="single",
        defaults=None,
        validate=None,
        storage=None,
        now_ms=None,
        on_event=None,
        **kwargs,
    ):
        if "slotMode" in kwargs and slot_mode == "single":
            slot_mode = kwargs.get("slotMode") or "single"
        if "onEvent" in kwargs and on_event is None:
            on_event = kwargs.get("onEvent")
        self.key = str(key or "game_save")
        self.version = version if isinstance(version, (int, float)) and not isinstance(version, bool) else 1
        self.multi = str(slot_mode or "single") == "multi"
        self.defaults = defaults if callable(defaults) else None
        self.validate = validate if callable(validate) else None
        self.storage = storage if storage is not None else MemoryStorage()
        self._now_ms = now_ms if callable(now_ms) else (lambda: int(time.time() * 1000))
        self.on_event = on_event if callable(on_event) else None
        self.prefix = self.key + "__"

    def _emit(self, event_type, payload):
        if self.on_event is None:
            return
        try:
            self.on_event(event_type, payload)
        except Exception:
            pass

    def _storage_key(self, slot):
        if not self.multi:
            return self.key
        name = "" if slot is None else str(slot).strip()
        if not name:
            raise ValueError("bad_slot")
        return self.prefix + name

    def _fallback(self):
        data = {}
        if self.defaults is not None:
            try:
                data = self.defaults()
            except Exception:
                data = {}
        if not _is_plain_dict(data):
            return {}
        try:
            return json.loads(json.dumps(data, ensure_ascii=False))
        except Exception:
            return {}

    def load(self, slot=None):
        try:
            k = self._storage_key(slot)
        except Exception:
            r = {"ok": False, "data": self._fallback(), "error": "bad_slot"}
            self._emit("load_completed", r)
            return r
        try:
            raw = self.storage.get_item(k)
        except Exception:
            r = {"ok": False, "data": self._fallback(), "error": "read_failed"}
            self._emit("load_completed", r)
            return r
        if raw is None:
            r = {"ok": False, "data": self._fallback(), "error": "not_found"}
            self._emit("load_completed", r)
            return r
        try:
            data = json.loads(raw)
        except Exception:
            r = {"ok": False, "data": self._fallback(), "error": "corrupt"}
            self._emit("load_completed", r)
            return r
        if not _is_plain_dict(data):
            r = {"ok": False, "data": self._fallback(), "error": "corrupt"}
            self._emit("load_completed", r)
            return r
        base = self._fallback()
        merged = dict(base)
        merged.update(data)
        if self.validate is not None:
            try:
                cleaned = self.validate(copy.deepcopy(merged), copy.deepcopy(base))
                merged = cleaned if _is_plain_dict(cleaned) else base
            except Exception:
                r = {"ok": False, "data": base, "error": "corrupt"}
                self._emit("load_completed", r)
                return r
        r = {"ok": True, "data": merged}
        self._emit("load_completed", r)
        return r

    def save(self, data, slot=None):
        try:
            k = self._storage_key(slot)
        except Exception:
            r = {"ok": False, "error": "bad_slot"}
            self._emit("save_completed", r)
            return r
        if not _is_plain_dict(data):
            r = {"ok": False, "error": "invalid_data"}
            self._emit("save_completed", r)
            return r
        try:
            payload = dict(data)
        except Exception:
            r = {"ok": False, "error": "invalid_data"}
            self._emit("save_completed", r)
            return r
        if "version" not in payload and "v" not in payload:
            payload["version"] = self.version
        if "updated_at" not in payload:
            payload["updated_at"] = self._now_ms()
        try:
            raw = json.dumps(payload, ensure_ascii=False)
        except Exception:
            r = {"ok": False, "error": "not_serializable"}
            self._emit("save_completed", r)
            return r
        try:
            self.storage.set_item(k, raw)
            r = {"ok": True}
            self._emit("save_completed", r)
            return r
        except Exception:
            r = {"ok": False, "error": "write_failed"}
            self._emit("save_completed", r)
            return r

    def clear(self, slot=None):
        try:
            k = self._storage_key(slot)
        except Exception:
            return {"ok": False, "error": "bad_slot"}
        try:
            self.storage.remove_item(k)
            return {"ok": True}
        except Exception:
            return {"ok": False, "error": "write_failed"}

    def _describe(self, name, raw):
        try:
            info = json.loads(raw)
        except Exception:
            info = None
        o = info if _is_plain_dict(info) else {}
        saved = o.get("updated_at", o.get("timestamp", o.get("t", None)))
        ver = o.get("version", o.get("v", None))
        return {"slot": name, "saved_at": saved, "version": ver, "bytes": len(raw)}

    def list_slots(self):
        slots = []
        try:
            if not self.multi:
                raw = self.storage.get_item(self.key)
                if raw is not None:
                    slots.append(self._describe("default", raw))
            else:
                for k in self.storage.keys():
                    if isinstance(k, str) and k.startswith(self.prefix):
                        raw = self.storage.get_item(k)
                        if raw is not None:
                            slots.append(self._describe(k[len(self.prefix):], raw))
        except Exception:
            return {"ok": False, "slots": [], "error": "read_failed"}
        slots.sort(key=lambda s: float(s.get("saved_at") or 0), reverse=True)
        return {"ok": True, "slots": slots}

    # 契约别名（JS 风格，便于对照）
    listSlots = list_slots


def create_save_store(options=None):
    return SaveStore(**(options or {}))


def demo():
    now = [1797646979000]
    store = SaveStore(key="demo_save", defaults=lambda: {"mid": {}, "best_score": 0}, now_ms=lambda: now[0])
    out = []
    out.append({"op": "load_empty", "result": store.load()})
    out.append({"op": "save", "result": store.save({"version": 1, "meta": {"level": 2}, "best_score": 120})})
    out.append({"op": "load", "result": store.load()})
    out.append({"op": "list_slots", "result": store.list_slots()})
    out.append({"op": "clear", "result": store.clear()})
    out.append({"op": "load_after_clear", "result": store.load()})
    print(json.dumps(out, ensure_ascii=False, indent=2))


def run_commands(commands):
    store = SaveStore(storage=MemoryStorage(), key="cli_save", defaults=lambda: {})
    results = []
    for cmd in commands or []:
        op = cmd.get("op") or cmd.get("type") or ""
        if op == "load":
            results.append({"op": op, "result": store.load(cmd.get("slot"))})
        elif op == "save":
            results.append({"op": op, "result": store.save(cmd.get("data"), cmd.get("slot"))})
        elif op == "clear":
            results.append({"op": op, "result": store.clear(cmd.get("slot"))})
        elif op == "listSlots":
            results.append({"op": op, "result": store.list_slots()})
        else:
            results.append({"op": op, "error": "unknown_op"})
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description="GM001 本地存档系统 · v2.0 标准包")
    sub = parser.add_subparsers(dest="cmd")
    sub.add_parser("demo")
    rp = sub.add_parser("run")
    rp.add_argument("--commands", default="[]")
    args = parser.parse_args(argv)
    if args.cmd == "run":
        print(json.dumps(run_commands(json.loads(args.commands)), ensure_ascii=False, indent=2))
    else:
        demo()


if __name__ == "__main__":
    main()