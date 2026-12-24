# -*- coding: utf-8 -*-
"""GM026 美术资源登记与加载（asset.registry）标准逻辑：资源清单、按需解析与缺失占位。"""
import json
VERSION = "1.0.0"

class AssetRegistry:
    def __init__(self, manifest=None):
        self.assets = {}
        self.loaded = []
        self.missing = []
        if manifest:
            self.load_manifest(manifest)

    def register_asset(self, key, spec):
        if not isinstance(key, str) or not key.strip() or not isinstance(spec, dict):
            return {"ok": False, "reason": "invalid_asset"}
        path = str(spec.get("path") or "")
        item = {
            "key": key.strip(), "path": path, "kind": str(spec.get("kind") or "image"),
            "width": int(spec.get("width") or 0), "height": int(spec.get("height") or 0),
            "meta": dict(spec.get("meta") or {}),
        }
        self.assets[item["key"]] = item
        return {"ok": True, "asset": dict(item)}

    def load_manifest(self, items):
        pairs = []
        if isinstance(items, dict):
            pairs = list(items.items())
        elif isinstance(items, (list, tuple)):
            pairs = [(it.get("key"), it) for it in items if isinstance(it, dict) and it.get("key")]
        ok_count = 0
        for key, spec in pairs:
            if self.register_asset(key, spec)["ok"]:
                ok_count += 1
        return {"ok": True, "loaded": ok_count, "count": len(self.assets)}

    def get_asset(self, key):
        item = self.assets.get(key)
        return dict(item) if item else None

    def has_asset(self, key):
        return key in self.assets

    def list_assets(self, kind=None):
        out = []
        for key in sorted(self.assets):
            item = self.assets[key]
            if kind is None or item["kind"] == kind:
                out.append(dict(item))
        return out

    def resolve(self, key):
        item = self.assets.get(key)
        if item is None:
            if key not in self.missing:
                self.missing.append(key)
            return {"ok": True, "key": key, "source": "placeholder", "asset": None,
                    "placeholder": {"kind": "image", "width": 64, "height": 64, "color": "#334155", "label": key}}
        if key not in self.loaded:
            self.loaded.append(key)
        return {"ok": True, "key": key, "source": "asset", "asset": dict(item), "placeholder": None}

    def view_state(self):
        kinds = {}
        for item in self.assets.values():
            kinds[item["kind"]] = kinds.get(item["kind"], 0) + 1
        return {"assets": len(self.assets), "kinds": kinds, "loaded": list(self.loaded), "missing": list(self.missing)}

def demo():
    c = AssetRegistry({"hero": {"path": "hero.png", "kind": "image", "width": 64, "height": 64}})
    return {"hero": c.resolve("hero"), "missing": c.resolve("nope"), "state": c.view_state()}

if __name__ == "__main__":
    print(json.dumps(demo(), ensure_ascii=False, indent=2))
