import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "standard" / "python"))
import main as gm001  # noqa: E402


class BoomStorage(gm001.MemoryStorage):
    def __init__(self, where):
        super().__init__()
        self.where = where

    def get_item(self, key):
        if self.where == "read":
            raise RuntimeError("read boom")
        return super().get_item(key)

    def set_item(self, key, value):
        if self.where == "write":
            raise RuntimeError("write boom")
        return super().set_item(key, value)

    def remove_item(self, key):
        if self.where == "write":
            raise RuntimeError("write boom")
        return super().remove_item(key)


class SaveStoreTest(unittest.TestCase):
    def test_missing_returns_default_copy_and_not_found(self):
        events = []
        store = gm001.SaveStore(defaults=lambda: {"meta": {}, "best_score": 0}, on_event=lambda t, p: events.append((t, p)))
        r = store.load()
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "not_found")
        self.assertEqual(r["data"], {"meta": {}, "best_score": 0})
        r["data"]["best_score"] = 99
        self.assertEqual(store.load()["data"]["best_score"], 0)
        self.assertEqual([e[0] for e in events], ["load_completed", "load_completed"])

    def test_save_adds_version_updated_at_and_roundtrip(self):
        store = gm001.SaveStore(defaults=lambda: {"meta": {}, "best_score": 0}, now_ms=lambda: 12345)
        self.assertEqual(store.save({"meta": {"level": 2}, "best_score": 8}), {"ok": True})
        r = store.load()
        self.assertTrue(r["ok"])
        self.assertEqual(r["data"]["version"], 1)
        self.assertEqual(r["data"]["updated_at"], 12345)
        self.assertEqual(r["data"]["best_score"], 8)

    def test_save_respects_existing_v_and_timestamp(self):
        store = gm001.SaveStore(key="k", version=3)
        store.save({"v": 2, "timestamp": 77, "x": 1})
        r = store.load()
        self.assertEqual(r["data"]["v"], 2)
        self.assertNotIn("version", r["data"])
        self.assertEqual(r["data"]["timestamp"], 77)
        self.assertIn("updated_at", r["data"])

    def test_invalid_data(self):
        store = gm001.SaveStore()
        for bad in (None, [], "x", 3):
            r = store.save(bad)
            self.assertEqual(r, {"ok": False, "error": "invalid_data"})

    def test_not_serializable(self):
        store = gm001.SaveStore()
        self.assertEqual(store.save({"x": object()}), {"ok": False, "error": "not_serializable"})

    def test_corrupt_json_and_non_object(self):
        storage = gm001.MemoryStorage({"k": "{bad"})
        store = gm001.SaveStore(key="k", storage=storage, defaults=lambda: {"a": 1})
        r = store.load()
        self.assertFalse(r["ok"])
        self.assertEqual(r["error"], "corrupt")
        self.assertEqual(r["data"], {"a": 1})
        storage.set_item("k", "[1,2]")
        self.assertEqual(store.load()["error"], "corrupt")
        storage.set_item("k", "null")
        self.assertEqual(store.load()["error"], "corrupt")

    def test_merge_defaults_with_saved_fields(self):
        storage = gm001.MemoryStorage({"k": json.dumps({"best_score": 50})})
        store = gm001.SaveStore(key="k", storage=storage, defaults=lambda: {"meta": {"lv": 1}, "best_score": 0})
        r = store.load()
        self.assertTrue(r["ok"])
        self.assertEqual(r["data"], {"meta": {"lv": 1}, "best_score": 50})

    def test_validate_transform_and_throw(self):
        storage = gm001.MemoryStorage({"k": json.dumps({"gold": -3})})
        store = gm001.SaveStore(key="k", storage=storage, defaults=lambda: {"gold": 0}, validate=lambda d, b: {"gold": max(0, int(d["gold"]))})
        self.assertEqual(store.load()["data"], {"gold": 0})
        store2 = gm001.SaveStore(key="k", storage=storage, defaults=lambda: {"gold": 9}, validate=lambda d, b: (_ for _ in ()).throw(ValueError("bad")))
        r = store2.load()
        self.assertEqual(r["error"], "corrupt")
        self.assertEqual(r["data"], {"gold": 9})

    def test_validate_non_dict_falls_back(self):
        storage = gm001.MemoryStorage({"k": json.dumps({"gold": 1})})
        store = gm001.SaveStore(key="k", storage=storage, defaults=lambda: {"gold": 5}, validate=lambda d, b: "oops")
        self.assertEqual(store.load()["data"], {"gold": 5})

    def test_defaults_throw_or_non_dict(self):
        self.assertEqual(gm001.SaveStore(defaults=lambda: (_ for _ in ()).throw(ValueError())).load()["data"], {})
        self.assertEqual(gm001.SaveStore(defaults=lambda: [1]).load()["data"], {})

    def test_read_failed_and_write_failed(self):
        store = gm001.SaveStore(key="k", storage=BoomStorage("read"))
        r = store.load()
        self.assertEqual(r["error"], "read_failed")
        self.assertEqual(store.list_slots(), {"ok": False, "slots": [], "error": "read_failed"})
        s2 = gm001.SaveStore(key="k", storage=BoomStorage("write"))
        self.assertEqual(s2.save({"a": 1}), {"ok": False, "error": "write_failed"})
        self.assertEqual(s2.clear(), {"ok": False, "error": "write_failed"})

    def test_multi_slots_and_bad_slot(self):
        store = gm001.SaveStore(key="g", slot_mode="multi")
        self.assertEqual(store.load()["error"], "bad_slot")
        self.assertEqual(store.save({"a": 1})["error"], "bad_slot")
        self.assertEqual(store.clear()["error"], "bad_slot")
        self.assertEqual(store.save({"a": 1}, "s1"), {"ok": True})
        self.assertEqual(store.save({"a": 2}, "s2"), {"ok": True})
        self.assertEqual(store.load("s1")["data"]["a"], 1)
        self.assertEqual(store.load("s2")["data"]["a"], 2)
        store.clear("s1")
        self.assertEqual(store.load("s1")["error"], "not_found")

    def test_list_slots_single_and_multi(self):
        now = [1000]
        store = gm001.SaveStore(key="k", now_ms=lambda: now[0])
        self.assertEqual(store.list_slots(), {"ok": True, "slots": []})
        store.save({"x": 1})
        res = store.list_slots()
        self.assertTrue(res["ok"])
        self.assertEqual(len(res["slots"]), 1)
        s = res["slots"][0]
        self.assertEqual(s["slot"], "default")
        self.assertEqual(s["saved_at"], 1000)
        self.assertEqual(s["version"], 1)
        self.assertGreater(s["bytes"], 0)

        multi = gm001.SaveStore(key="g", slot_mode="multi", now_ms=lambda: now[0])
        multi.save({"x": 1}, "old")
        now[0] = 2000
        multi.save({"x": 2}, "new")
        slots = multi.list_slots()["slots"]
        self.assertEqual([s["slot"] for s in slots], ["new", "old"])
        self.assertEqual(slots[0]["saved_at"], 2000)

    def test_list_slots_corrupt_entry_describes_none(self):
        storage = gm001.MemoryStorage({"k": "not json"})
        store = gm001.SaveStore(key="k", storage=storage)
        s = store.list_slots()["slots"][0]
        self.assertIsNone(s["saved_at"])
        self.assertIsNone(s["version"])
        self.assertEqual(s["bytes"], len("not json"))

    def test_list_slots_legacy_timestamp_and_v(self):
        storage = gm001.MemoryStorage({"k": json.dumps({"v": 4, "t": 55})})
        s = gm001.SaveStore(key="k", storage=storage).list_slots()["slots"][0]
        self.assertEqual(s["saved_at"], 55)
        self.assertEqual(s["version"], 4)

    def test_clear_existing_and_missing(self):
        store = gm001.SaveStore(key="k")
        store.save({"a": 1})
        self.assertEqual(store.clear(), {"ok": True})
        self.assertEqual(store.load()["error"], "not_found")
        self.assertEqual(store.clear(), {"ok": True})

    def test_listener_error_isolated(self):
        seen = []
        def bad(t, p):
            seen.append(t)
            raise RuntimeError("listener boom")
        store = gm001.SaveStore(key="k", on_event=bad)
        self.assertEqual(store.save({"a": 1}), {"ok": True})
        r = store.load()
        self.assertTrue(r["ok"])
        self.assertEqual(seen, ["save_completed", "load_completed"])

    def test_json_file_storage_persists(self):
        with tempfile.TemporaryDirectory() as td:
            path = Path(td) / "store.json"
            s1 = gm001.SaveStore(key="k", storage=gm001.JsonFileStorage(path))
            s1.save({"best_score": 42})
            s2 = gm001.SaveStore(key="k", storage=gm001.JsonFileStorage(path))
            r = s2.load()
            self.assertTrue(r["ok"])
            self.assertEqual(r["data"]["best_score"], 42)
            s2.clear()
            self.assertEqual(gm001.SaveStore(key="k", storage=gm001.JsonFileStorage(path)).load()["error"], "not_found")

    def test_map_style_and_create_helper(self):
        store = gm001.create_save_store({"key": "k", "storage": gm001.MemoryStorage(), "slotMode": "multi"})
        self.assertTrue(store.multi)
        self.assertEqual(store.save({"a": 1}, "s")["ok"], True)
        self.assertEqual(store.listSlots()["slots"][0]["slot"], "s")

    def test_run_commands_unknown_op(self):
        res = gm001.run_commands([{"op": "save", "data": {"x": 1}}, {"op": "load"}, {"op": "bogus"}])
        self.assertEqual(res[0]["result"], {"ok": True})
        self.assertTrue(res[1]["result"]["ok"])
        self.assertEqual(res[2]["error"], "unknown_op")


if __name__ == "__main__":
    unittest.main(verbosity=2)