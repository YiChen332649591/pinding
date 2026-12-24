# -*- coding: utf-8 -*-
"""GM057 通用设置面板 Python 标准逻辑单测（纯 unittest，无第三方依赖）"""
import json
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "standard", "python"))

import main as G  # noqa: E402


class TestSettingsPanel(unittest.TestCase):
    def test_constants(self):
        self.assertEqual(G.MODULE_CODE, "GM057")
        self.assertEqual(G.MODULE_ID, "generic:settings-panel")
        self.assertEqual(G.SCHEMA, "gameplug.settings_panel/1.0")
        self.assertEqual(G.VERSION, "1.0.0")

    def test_default_items_match_darktide_panel(self):
        items = G.default_items()
        self.assertEqual([i["key"] for i in items], ["sound", "numbers", "fx", "autoCast"])
        self.assertEqual([i["label"] for i in items], ["音效", "伤害数字", "华丽特效", "自动释放主动道具"])
        self.assertEqual(items[0]["desc"], "")
        self.assertEqual(items[1]["desc"], "")
        self.assertEqual(items[2]["desc"], "关闭可提升低端机流畅度")
        self.assertEqual(items[3]["desc"], "敌人密集或血量低时自动使用")
        self.assertEqual(items[2]["kind"], "enum")
        self.assertEqual(items[2]["default"], "high")

    def test_defaults_and_normalize_none(self):
        expected = {"sound": True, "numbers": True, "fx": "high", "autoCast": False}
        self.assertEqual(G.defaults(), expected)
        self.assertEqual(G.normalize_settings(None), expected)

    def test_normalize_invalid_falls_back(self):
        self.assertEqual(
            G.normalize_settings({"sound": False, "numbers": 0, "fx": "low", "autoCast": 1}),
            {"sound": False, "numbers": False, "fx": "low", "autoCast": True},
        )
        self.assertEqual(
            G.normalize_settings({"fx": "wat", "sound": None}),
            {"sound": True, "numbers": True, "fx": "high", "autoCast": False},
        )
        self.assertEqual(G.normalize_settings({"fx": True})["fx"], "high")
        self.assertEqual(G.normalize_settings({"fx": False})["fx"], "low")

    def test_is_on(self):
        st = G.normalize_settings({"sound": False, "fx": "low"})
        self.assertFalse(G.is_on(st, "sound"))
        self.assertFalse(G.is_on(st, "fx"))
        self.assertTrue(G.is_on(st, "numbers"))
        self.assertTrue(G.is_on({"fx": "high"}, "fx"))
        self.assertFalse(G.is_on(st, "nope"))

    def test_toggle_pure(self):
        a = G.normalize_settings(None)
        b = G.toggle_setting(a, "sound")
        self.assertTrue(a["sound"])
        self.assertFalse(b["sound"])
        self.assertTrue(b["numbers"])
        c = G.toggle_setting(b, "fx")
        self.assertEqual(c["fx"], "low")
        self.assertEqual(G.toggle_setting(c, "fx")["fx"], "high")
        self.assertEqual(G.toggle_setting(a, "unknown"), a)

    def test_set_setting(self):
        st = G.normalize_settings(None)
        self.assertTrue(G.set_setting(st, "autoCast", 1)["autoCast"])
        self.assertEqual(G.set_setting(st, "fx", False)["fx"], "low")
        self.assertEqual(G.set_setting(st, "fx", True)["fx"], "high")
        self.assertEqual(G.set_setting(st, "fx", "low")["fx"], "low")
        self.assertEqual(G.set_setting(st, "fx", "bad")["fx"], "high")

    def test_view_model(self):
        vm = G.build_view_model({"sound": False, "fx": "low"})
        self.assertEqual(vm["schema"], G.SCHEMA)
        self.assertEqual(vm["title"], "设置")
        self.assertEqual(vm["backLabel"], "返回")
        self.assertEqual(len(vm["items"]), 4)
        self.assertEqual([(i["key"], i["on"]) for i in vm["items"]],
                         [("sound", False), ("numbers", True), ("fx", False), ("autoCast", False)])
        self.assertEqual(vm["items"][0]["role"], "switch")
        self.assertEqual(vm["items"][2]["desc"], "关闭可提升低端机流畅度")

    def test_custom_items_only_sound(self):
        items = [{"key": "sound", "label": "音效", "desc": "", "kind": "bool", "default": True}]
        self.assertEqual(G.defaults(items), {"sound": True})
        self.assertEqual(G.normalize_settings({"sound": False, "numbers": False}, items), {"sound": False})
        self.assertEqual(G.toggle_setting({"sound": True}, "sound", items), {"sound": False})
        vm = G.build_view_model({"sound": True}, {"items": items, "credit": ""})
        self.assertEqual(len(vm["items"]), 1)
        self.assertEqual(vm["items"][0]["key"], "sound")
        self.assertEqual(vm["credit"], "")

    def test_store_defaults_and_persist(self):
        mem = G.MemoryStorage()
        store = G.SettingsStore(storage=mem, storage_key="test_key")
        self.assertEqual(store.get(), {"sound": True, "numbers": True, "fx": "high", "autoCast": False})
        self.assertEqual(json.loads(mem.get_item("test_key")), store.get())

    def test_store_toggle_persists_across_instances(self):
        mem = G.MemoryStorage()
        a = G.SettingsStore(storage=mem, storage_key="persist_key")
        r1 = a.toggle("sound")
        self.assertTrue(r1["ok"])
        self.assertFalse(r1["value"])
        self.assertFalse(r1["on"])
        r2 = a.toggle("fx")
        self.assertEqual(r2["value"], "low")
        self.assertFalse(r2["on"])
        b = G.SettingsStore(storage=mem, storage_key="persist_key")
        self.assertEqual(b.get(), {"sound": False, "numbers": True, "fx": "low", "autoCast": False})
        self.assertTrue(b.toggle("sound")["value"])
        self.assertTrue(G.SettingsStore(storage=mem, storage_key="persist_key").get()["sound"])

    def test_store_unknown_key_and_invalid_enum_no_side_effect(self):
        mem = G.MemoryStorage()
        store = G.SettingsStore(storage=mem, storage_key="safe_key")
        before = mem.get_item("safe_key")
        r1 = store.set("nope", 1)
        self.assertFalse(r1["ok"])
        self.assertEqual(r1["reason"], "unknown_key")
        r2 = store.set("fx", "ultra")
        self.assertFalse(r2["ok"])
        self.assertEqual(r2["reason"], "invalid_value")
        self.assertEqual(mem.get_item("safe_key"), before)
        self.assertEqual(store.get(), {"sound": True, "numbers": True, "fx": "high", "autoCast": False})

    def test_store_set_bool_and_enum(self):
        store = G.SettingsStore(storage=G.MemoryStorage())
        r = store.set("autoCast", 1)
        self.assertTrue(r["ok"])
        self.assertTrue(r["value"])
        self.assertTrue(r["on"])
        r2 = store.set("fx", False)
        self.assertEqual(r2["value"], "low")
        self.assertFalse(r2["on"])
        r3 = store.set("fx", True)
        self.assertEqual(r3["value"], "high")
        self.assertTrue(r3["on"])

    def test_store_reset_replace_reload(self):
        mem = G.MemoryStorage()
        store = G.SettingsStore(storage=mem, storage_key="reset_key")
        store.toggle("sound")
        store.toggle("numbers")
        store.reset()
        self.assertEqual(store.get(), {"sound": True, "numbers": True, "fx": "high", "autoCast": False})
        store.replace({"sound": False, "fx": "low", "extra": 1})
        self.assertEqual(store.get(), {"sound": False, "numbers": True, "fx": "low", "autoCast": False})
        mem.set_item("reset_key", json.dumps({"sound": True, "numbers": False, "fx": "high", "autoCast": True}))
        store.reload()
        self.assertEqual(store.get(), {"sound": True, "numbers": False, "fx": "high", "autoCast": True})

    def test_store_corrupt_json_falls_back(self):
        mem = G.MemoryStorage()
        mem.set_item("bad_key", "{not json")
        store = G.SettingsStore(storage=mem, storage_key="bad_key")
        self.assertEqual(store.get(), {"sound": True, "numbers": True, "fx": "high", "autoCast": False})
        mem.set_item("arr_key", "[1,2,3]")
        self.assertEqual(G.SettingsStore(storage=mem, storage_key="arr_key").get(), G.defaults())

    def test_store_subscribe_and_unsubscribe(self):
        store = G.SettingsStore(storage=G.MemoryStorage())
        events = []
        off = store.subscribe(lambda evt: events.append((evt["type"], evt.get("key", ""), evt["settings"]["sound"])))
        store.toggle("sound")
        store.toggle("nope")
        store.reset()
        off()
        store.toggle("sound")
        self.assertEqual([e[0] for e in events], ["setting_changed", "settings_reset"])
        self.assertEqual(events[0][1:], ("sound", False))

    def test_store_snapshot_deep_copy(self):
        store = G.SettingsStore(storage=G.MemoryStorage(), storage_key="snap_key")
        snap = store.snapshot()
        self.assertEqual(snap["schema"], G.SCHEMA)
        self.assertEqual(snap["module"], "GM057")
        self.assertEqual(snap["storageKey"], "snap_key")
        self.assertEqual(len(snap["items"]), 4)
        snap["settings"]["sound"] = False
        snap["items"][0]["label"] = "changed"
        self.assertTrue(store.get()["sound"])
        self.assertEqual(store.items[0]["label"], "音效")
        self.assertIsInstance(json.dumps(snap, ensure_ascii=False), str)

    def test_store_custom_sound_only(self):
        items = [{"key": "sound", "label": "音效", "desc": "", "kind": "bool", "default": True}]
        mem = G.MemoryStorage()
        store = G.SettingsStore(storage=mem, storage_key="sound_only", items=items)
        self.assertEqual(store.get(), {"sound": True})
        self.assertFalse(store.set("numbers", False)["ok"])
        store.toggle("sound")
        self.assertEqual(json.loads(mem.get_item("sound_only")), {"sound": False})

    def test_store_view_model_and_demo(self):
        store = G.SettingsStore(storage=G.MemoryStorage())
        vm = store.view_model()
        self.assertEqual([i["key"] for i in vm["items"]], ["sound", "numbers", "fx", "autoCast"])
        demo = G.demo_run()
        self.assertTrue(demo[0]["open"])
        self.assertEqual([x["toggle"] for x in demo[1:]], ["sound", "fx", "autoCast", "numbers"])
        self.assertTrue(all(x["result"]["ok"] for x in demo[1:]))


if __name__ == "__main__":
    unittest.main(verbosity=2)