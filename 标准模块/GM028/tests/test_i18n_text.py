# -*- coding: utf-8 -*-
import importlib.util, unittest
from pathlib import Path

P = Path(__file__).resolve().parents[1] / "standard" / "python" / "main.py"
spec = importlib.util.spec_from_file_location("gm028", P)
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)


class BrokenStore:
    def get_item(self, key):
        raise RuntimeError("denied")

    def set_item(self, key, value):
        raise RuntimeError("denied")


class TestTextTable(unittest.TestCase):
    def test_version(self):
        self.assertTrue(gm.VERSION >= "1.1.0")

    def test_register_and_get(self):
        c = gm.TextTable(); self.assertTrue(c.register_text("start", {"zh-CN": "开始", "en": "Start"})["ok"]); self.assertEqual(c.get_text("start"), "开始")

    def test_switch_language(self):
        c = gm.TextTable(); c.register_text("start", {"zh-CN": "开始", "en": "Start"}); self.assertTrue(c.set_language("en")["ok"]); self.assertEqual(c.get_text("start"), "Start")

    def test_unknown_language(self):
        c = gm.TextTable(); self.assertFalse(c.set_language("ja")["ok"]); self.assertEqual(c.language, "zh-CN")

    def test_same_language_no_event(self):
        c = gm.TextTable(); events = []; c.on_change(events.append); r = c.set_language("zh-CN"); self.assertTrue(r["ok"]); self.assertFalse(r["changed"]); self.assertEqual(events, [])

    def test_missing_key_returns_key(self):
        c = gm.TextTable(); self.assertEqual(c.get_text("nope"), "nope"); self.assertEqual(c.view_state()["misses"], 1)

    def test_fallback_to_default_language(self):
        c = gm.TextTable(); c.register_text("k", {"zh-CN": "中文"}); self.assertEqual(c.get_text("k", "en"), "中文")

    def test_placeholder_vars(self):
        c = gm.TextTable(); c.register_text("score", {"zh-CN": "得分：{score}", "en": "Score: {score}"}); self.assertEqual(c.get_text("score", "en", {"score": 9}), "Score: 9"); self.assertEqual(c.t("score", {"score": 9}, "zh-CN"), "得分：9")

    def test_merge_existing_key(self):
        c = gm.TextTable(); c.register_text("k", {"zh-CN": "甲"}); c.register_text("k", {"en": "A"}); self.assertEqual(c.get_text("k", "en"), "A"); self.assertEqual(c.get_text("k", "zh-CN"), "甲")

    def test_invalid_values(self):
        c = gm.TextTable(); self.assertFalse(c.register_text("", {"zh-CN": "x"})["ok"]); self.assertFalse(c.register_text("k", "x")["ok"]); self.assertFalse(c.register_batch([])["ok"])

    def test_batch_has_key_unregister(self):
        c = gm.TextTable(); r = c.register_batch({"a": {"zh-CN": "甲", "en": "A"}, "b": {"zh-CN": "乙", "en": "B"}, "bad": "x"})
        self.assertTrue(r["ok"]); self.assertEqual(r["count"], 2); self.assertEqual(r["skipped"], 1); self.assertTrue(c.has_key("a")); self.assertTrue(c.unregister_text("a")["ok"]); self.assertFalse(c.has_key("a")); self.assertFalse(c.unregister_text("a")["ok"])

    def test_listener_and_unsubscribe(self):
        c = gm.TextTable(); c.register_text("start", {"zh-CN": "开始", "en": "Start"}); events = []; off = c.on_change(events.append)
        c.set_language("en"); c.set_language("zh-CN"); off(); c.set_language("en")
        self.assertEqual(len(events), 2); self.assertEqual(events[0]["language"], "en"); self.assertEqual(events[0]["previous"], "zh-CN"); self.assertEqual(events[1]["language"], "zh-CN")

    def test_toggle_language(self):
        c = gm.TextTable(); self.assertEqual(c.toggle_language()["language"], "en"); self.assertEqual(c.toggle_language()["language"], "zh-CN")

    def test_persist_and_restore(self):
        store = {}; c = gm.TextTable(options={"storage": store, "storage_key": "lang"}); c.set_language("en")
        self.assertEqual(store.get("lang"), "en"); c2 = gm.TextTable(options={"storage": store, "storage_key": "lang"}); self.assertEqual(c2.language, "en")
        c3 = gm.TextTable(); self.assertTrue(c3.restore_language(store, "lang")["ok"]); self.assertEqual(c3.language, "en")
        self.assertFalse(c3.restore_language(store, "nope")["ok"]); self.assertFalse(c3.restore_language({"lang": "ja"}, "lang")["ok"])

    def test_custom_storage_object(self):
        class Mem:
            def __init__(self): self.d = {}
            def get_item(self, k): return self.d.get(k)
            def set_item(self, k, v): self.d[k] = v
        st = Mem(); c = gm.TextTable(options={"storage": st, "storage_key": "l"}); c.set_language("en"); self.assertEqual(st.get_item("l"), "en"); self.assertEqual(gm.TextTable(options={"storage": st, "storage_key": "l"}).language, "en")

    def test_storage_errors_do_not_throw(self):
        bad = BrokenStore(); c = gm.TextTable(options={"storage": bad, "storage_key": "l"}); self.assertEqual(c.language, "zh-CN"); self.assertFalse(c.persist_language(bad, "l")["ok"])

    def test_export_copy_and_list(self):
        c = gm.TextTable(); c.register_text("a", {"zh-CN": "甲", "en": "A"}); ex = c.export_texts(); ex["a"]["en"] = "X"
        self.assertEqual(c.get_text("a", "en"), "A"); self.assertEqual(c.list_texts("en")["a"], "A"); self.assertEqual(c.list_language_options()[0]["code"], "zh-CN")

    def test_demo(self):
        r = gm.demo(); self.assertEqual(r["zh"], "开始游戏"); self.assertEqual(r["en"], "Start Game"); self.assertEqual(r["restored_language"], "en")


if __name__ == "__main__":
    unittest.main()