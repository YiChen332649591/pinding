# -*- coding: utf-8 -*-
import importlib.util, unittest
from pathlib import Path
P = Path(__file__).resolve().parents[1] / "standard" / "python" / "main.py"
spec = importlib.util.spec_from_file_location("gm026", P); gm = importlib.util.module_from_spec(spec); spec.loader.exec_module(gm)

class TestAssetRegistry(unittest.TestCase):
    def test_register_and_get(self):
        c = gm.AssetRegistry(); r = c.register_asset("hero", {"path": "a.png", "kind": "image", "width": 10, "height": 20})
        self.assertTrue(r["ok"]); self.assertEqual(c.get_asset("hero")["path"], "a.png"); self.assertTrue(c.has_asset("hero"))
    def test_invalid_asset(self):
        c = gm.AssetRegistry(); self.assertFalse(c.register_asset("", {})["ok"]); self.assertFalse(c.register_asset("x", None)["ok"])
    def test_load_manifest_dict_and_list(self):
        c = gm.AssetRegistry({"a": {"path": "a.png"}}); self.assertEqual(c.load_manifest([{"key": "b", "path": "b.png"}])["loaded"], 1); self.assertEqual(len(c.list_assets()), 2)
    def test_list_filter_by_kind(self):
        c = gm.AssetRegistry({"a": {"path": "a.png", "kind": "image"}, "b": {"path": "b.ogg", "kind": "audio"}})
        self.assertEqual([x["key"] for x in c.list_assets("audio")], ["b"])
    def test_resolve_missing_placeholder(self):
        c = gm.AssetRegistry(); r = c.resolve("nope"); self.assertEqual(r["source"], "placeholder"); self.assertEqual(r["placeholder"]["label"], "nope"); self.assertEqual(c.missing, ["nope"])
    def test_resolve_tracks_loaded_once(self):
        c = gm.AssetRegistry({"a": {"path": "a.png"}}); c.resolve("a"); c.resolve("a"); self.assertEqual(c.loaded, ["a"]); self.assertEqual(c.view_state()["assets"], 1)
    def test_missing_not_duplicated(self):
        c = gm.AssetRegistry(); c.resolve("x"); c.resolve("x"); self.assertEqual(c.missing, ["x"])
    def test_get_missing_returns_none(self):
        c = gm.AssetRegistry(); self.assertIsNone(c.get_asset("none")); self.assertFalse(c.has_asset("none"))

if __name__ == "__main__": unittest.main()
