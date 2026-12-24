#!/usr/bin/env python3
# -*- coding: utf-8 -*-
import copy
import json
import math
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "standard" / "python"))
import main as gm  # noqa: E402


def base_pack():
    return {
        "id": "p1",
        "name": "Pack 1",
        "assets": [
            {"id": "tiles", "src": "tiles.png", "width": 64, "height": 48},
            {"id": "bg", "src": "bg.png", "width": 640, "height": 480},
            {"id": "prop", "src": "prop.png", "width": 30, "height": 20},
        ],
        "tilesets": [
            {"id": "ts", "asset_id": "tiles", "tile_width": 16, "tile_height": 16, "columns": 4, "rows": 3, "count": 12}
        ],
        "themes": [
            {
                "id": "th", "name": "Theme", "tileset_id": "ts",
                "tiles": {"floor": 0, "wall": 1},
                "tile_aliases": {"floor": 0, "wall": 1, "cracked": 2},
                "border": {"enabled": False, "width": 1, "tile": 1},
                "backgrounds": [{"id": "main", "asset_id": "bg", "fit": "cover"}],
                "decorations": {
                    "room": [
                        {"id": "a", "asset_id": "prop", "x": 10, "y": 20, "sort_order": 2},
                        {"id": "b", "asset_id": "prop", "x": 50, "y": 60, "anchor": {"x": 0, "y": 0}, "sort_order": 1},
                    ],
                    "*": [{"id": "wide", "asset_id": "prop", "x": 100, "y": 100, "sort_order": 0}],
                },
                "overlays": {
                    "room": [{"id": "tint", "x": 0, "y": 0, "width": 100, "height": 80, "fill": "rgba(1,2,3,0.2)", "stroke": "#fff", "stroke_width": 2}],
                },
                "fallback": {"background_fill": "#000011"},
            }
        ],
    }


def scene(sid="room", w=8, h=6, ts=32, blocked=None, tiles=None):
    d = {"id": sid, "width": w, "height": h, "tile_size": ts, "blocked_tiles": blocked or []}
    if tiles is not None:
        d["tiles"] = tiles
    return d


def fresh(pack=None):
    s = gm.create_scene_art()
    r = s.register_pack(pack or base_pack())
    assert "error" not in r, r
    return s


class ConfigTests(unittest.TestCase):
    def test_default_config(self):
        s = gm.create_scene_art()
        cfg = s.config
        self.assertEqual(cfg["schema"], gm.CONFIG_SCHEMA)
        self.assertEqual((cfg["max_packs"], cfg["max_assets"], cfg["max_tilesets"], cfg["max_themes"], cfg["max_events"]), (32, 1024, 256, 256, 256))
        self.assertTrue(cfg["strict_unknown_fields"])

    def test_invalid_config_raises(self):
        for bad in ({"schema": "x"}, {"max_packs": 0}, {"max_events": 0}, {"strict_unknown_fields": 1}, {"foo": 1}, {"default_fallback": {"stroke_width": 0}}, []):
            with self.assertRaises(gm.SceneArtError) as ctx:
                gm.create_scene_art(bad)
            self.assertEqual(ctx.exception.code, "invalid_config")

    def test_default_fallback_override(self):
        s = gm.create_scene_art({"default_fallback": {"floor_even": "#111111", "wall_stroke": "#222222"}})
        v = s.build_draw_list(scene("unbound", w=2, h=1))
        self.assertEqual(v["fallback_reason"], "placeholder_binding")
        fl = [x for x in v["items"] if x["channel"] == "floor"]
        self.assertEqual(fl[0]["fallback"]["fill"], "#111111")
        self.assertEqual(fl[1]["fallback"]["fill"], gm.DEFAULT_FALLBACK["floor_odd"])
        self.assertEqual(s.fallback_base["wall_stroke"], "#222222")

    def test_theme_fallback_overrides_global(self):
        s = gm.create_scene_art({"default_fallback": {"wall_fill": "#111111"}})
        p = base_pack(); p["themes"][0]["fallback"] = None
        self.assertNotIn("error", s.register_pack(p))
        self.assertNotIn("error", s.bind_scene({"scene_id": "missing_asset_scene", "pack_id": "p1", "theme_id": "th"}))
        # remove asset indirectly: unknown binding not; test style precedence via placeholder theme fallback
        p2 = base_pack(); p2["id"] = "p2"; p2["tilesets"][0]["id"] = "ts2"; p2["tilesets"][0]["asset_id"] = "missing"; p2["themes"][0]["id"] = "th2"; p2["themes"][0]["tileset_id"] = "ts2"
        # register cannot accept missing asset; skip structural test; check _pick_style directly
        th = s.get_theme("th")
        th["fallback"] = {"wall_fill": "#333333"}
        self.assertEqual(s._pick_style(th)["wall_fill"], "#333333")
        self.assertEqual(s._pick_style(th)["wall_stroke"], gm.DEFAULT_FALLBACK["wall_stroke"])


class RegistryTests(unittest.TestCase):
    def test_register_atomic_success_and_events(self):
        s = gm.create_scene_art()
        r = s.register_pack(base_pack())
        self.assertEqual(r["asset_count"], 3); self.assertEqual(r["tileset_count"], 1); self.assertEqual(r["theme_count"], 1)
        self.assertEqual(s.revision, 1); self.assertEqual(len(s.list_assets()), 3); self.assertEqual(len(s.list_tilesets()), 1); self.assertEqual(len(s.list_themes()), 1)
        ev = s.drain_events()
        self.assertEqual(len(ev), 1); self.assertEqual(ev[0]["type"], "pack_registered"); self.assertEqual(ev[0]["revision"], 1)
        self.assertEqual(ev[0]["payload"], {"pack_id": "p1", "name": "Pack 1", "asset_count": 3, "tileset_count": 1, "theme_count": 1})
        self.assertEqual(s.drain_events(), [])

    def test_register_duplicate_pack(self):
        s = fresh()
        r = s.register_pack(base_pack())
        self.assertEqual(r["error"], "duplicate_pack"); self.assertEqual(s.revision, 1)

    def test_pack_validation_errors_atomic(self):
        cases = [
            ("notobj", "invalid_pack"),
            ({"id": "x", "foo": 1}, "invalid_pack"),
            ({"id": "x", "assets": [{"id": "a"}]}, "invalid_asset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s", "width": -1}]}, "invalid_asset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s", "kind": "font"}]}, "invalid_asset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s"}, {"id": "a", "src": "s2"}]}, "duplicate_asset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s"}], "tilesets": [{"id": "t", "asset_id": "missing", "tile_width": 16, "tile_height": 16}]}, "unknown_asset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s", "width": 32, "height": 32}], "tilesets": [{"id": "t", "asset_id": "a", "tile_width": 16, "tile_height": 16, "columns": 2, "rows": 2, "count": 4}, {"id": "t", "asset_id": "a", "tile_width": 16, "tile_height": 16, "columns": 2, "rows": 2, "count": 4}]}, "duplicate_tileset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s", "width": 32, "height": 32}], "tilesets": [{"id": "t", "asset_id": "a", "tile_width": 16, "tile_height": 16}], "themes": [{"id": "h", "tileset_id": "missing", "tiles": {"floor": 0, "wall": 1}}]}, "unknown_tileset"),
            ({"id": "x", "assets": [{"id": "a", "src": "s", "width": 32, "height": 32}], "tilesets": [{"id": "t", "asset_id": "a", "tile_width": 16, "tile_height": 16}], "themes": [{"id": "h", "tileset_id": "t", "tiles": {"floor": 0, "wall": 1}, "fallback": {"stroke_width": 0}}]}, "invalid_theme"),
        ]
        for pack, code in cases:
            s = gm.create_scene_art()
            r = s.register_pack(pack)
            self.assertEqual(r.get("error"), code, (pack, r))
            self.assertEqual(s.revision, 0); self.assertEqual(s.list_assets(), []); self.assertEqual(s.list_packs(), []); self.assertEqual(s.drain_events(), [])

    def test_duplicate_global_ids(self):
        s = fresh()
        p2 = base_pack(); p2["id"] = "p2"
        r = s.register_pack(p2)
        self.assertEqual(r["error"], "duplicate_asset")

    def test_pack_limits(self):
        s = gm.create_scene_art({"max_packs": 1, "max_assets": 3, "max_tilesets": 1, "max_themes": 1})
        self.assertNotIn("error", s.register_pack(base_pack()))
        p2 = base_pack(); p2["id"] = "p2"; p2["assets"] = [{"id": "z", "src": "z"}]; p2["tilesets"] = []; p2["themes"] = []
        self.assertEqual(s.register_pack(p2)["error"], "registry_limit_reached")
        s2 = gm.create_scene_art({"max_assets": 2})
        self.assertEqual(s2.register_pack(base_pack())["error"], "registry_limit_reached")

    def test_tileset_auto_derivation(self):
        s = gm.create_scene_art()
        p = {"id": "px", "assets": [{"id": "t", "src": "t.png", "width": 64, "height": 48}], "tilesets": [{"id": "auto", "asset_id": "t", "tile_width": 16, "tile_height": 16, "margin": 0, "spacing": 0, "start": 0}]}
        self.assertNotIn("error", s.register_pack(p))
        ts = s.get_tileset("auto")
        self.assertEqual((ts["columns"], ts["rows"], ts["count"]), (4, 3, 12))

    def test_tileset_derivation_margin_spacing(self):
        s = gm.create_scene_art()
        p = {"id": "px", "assets": [{"id": "t", "src": "t.png", "width": 64, "height": 64}], "tilesets": [{"id": "sp", "asset_id": "t", "tile_width": 16, "tile_height": 16, "margin": 4, "spacing": 2}]}
        self.assertNotIn("error", s.register_pack(p))
        ts = s.get_tileset("sp")
        # floor((64-8+2)/(16+2))=floor(58/18)=3 cols/rows
        self.assertEqual((ts["columns"], ts["rows"], ts["count"]), (3, 3, 9))
        r = s.tile_rect("sp", 4)
        self.assertEqual(r, {"x": 22.0, "y": 22.0, "width": 16.0, "height": 16.0})
        self.assertEqual(s.tile_rect("sp", -1)["error"], "tile_out_of_range")
        self.assertEqual(s.tile_rect("nope", 0)["error"], "unknown_tileset")

    def test_tileset_start_and_bounds(self):
        s = gm.create_scene_art()
        p = {"id": "px", "assets": [{"id": "t", "src": "t.png", "width": 64, "height": 32}], "tilesets": [{"id": "st", "asset_id": "t", "tile_width": 16, "tile_height": 16, "columns": 4, "rows": 2, "start": 2, "count": 6}]}
        self.assertNotIn("error", s.register_pack(p))
        self.assertEqual(s.tile_rect("st", 0), {"x": 32.0, "y": 0.0, "width": 16.0, "height": 16.0})
        self.assertEqual(s.tile_rect("st", 2), {"x": 0.0, "y": 16.0, "width": 16.0, "height": 16.0})
        self.assertEqual(s.tile_rect("st", 6)["error"], "tile_out_of_range")

    def test_frame_out_of_bounds(self):
        s = gm.create_scene_art()
        p = {"id": "px", "assets": [{"id": "t", "src": "t.png", "width": 48, "height": 32}], "tilesets": [{"id": "bad", "asset_id": "t", "tile_width": 16, "tile_height": 16, "columns": 4, "rows": 2, "count": 8}]}
        r = s.register_pack(p)
        self.assertEqual(r["error"], "frame_out_of_bounds"); self.assertEqual(s.revision, 0)

    def test_unknown_asset_size_no_bounds_check(self):
        s = gm.create_scene_art()
        p = {"id": "px", "assets": [{"id": "t", "src": "t.png"}], "tilesets": [{"id": "u", "asset_id": "t", "tile_width": 16, "tile_height": 16, "columns": 4, "count": 100}]}
        self.assertNotIn("error", s.register_pack(p))
        self.assertEqual(s.tile_rect("u", 99)["width"], 16.0)

    def test_unregister_pack(self):
        s = fresh()
        self.assertNotIn("error", s.bind_scene({"scene_id": "r", "pack_id": "p1", "theme_id": "th"}))
        r = s.unregister_pack("p1"); self.assertEqual(r["error"], "pack_in_use")
        self.assertNotIn("error", s.unbind_scene("r"))
        r = s.unregister_pack("p1"); self.assertEqual((r["removed_assets"], r["removed_tilesets"], r["removed_themes"]), (3, 1, 1))
        self.assertEqual(s.unregister_pack("p1")["error"], "unknown_pack")

    def test_list_get_queries_and_copy(self):
        s = fresh()
        self.assertIsNone(s.get_pack("none")); self.assertIsNone(s.get_asset("none")); self.assertIsNone(s.get_tileset("none")); self.assertIsNone(s.get_theme("none"))
        a = s.get_asset("tiles"); a["src"] = "hacked"; self.assertEqual(s.get_asset("tiles")["src"], "tiles.png")
        p = s.get_pack("p1"); p["assets"][0]["src"] = "x"; self.assertEqual(s.get_asset("tiles")["src"], "tiles.png")
        t = s.get_theme("th"); t["tile_aliases"]["floor"] = 9; self.assertEqual(s.get_theme("th")["tile_aliases"]["floor"], 0)
        self.assertEqual(len(s.list_packs()), 1); self.assertEqual(len(s.list_assets()), 3); self.assertEqual(len(s.list_tilesets()), 1); self.assertEqual(len(s.list_themes()), 1)


class ThemeValidationTests(unittest.TestCase):
    def test_alias_errors(self):
        for aliases in ({"1": 0}, {"": 0}, {"a": 99}, {"a": -1}):
            p = base_pack(); p["themes"][0]["tile_aliases"] = aliases
            r = gm.create_scene_art().register_pack(p)
            self.assertEqual(r["error"], "invalid_theme", aliases)

    def test_tiles_ref_errors(self):
        p = base_pack(); p["themes"][0]["tiles"] = {"floor": "nope", "wall": 1}
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")
        p = base_pack(); p["themes"][0]["tiles"] = {"floor": "7", "wall": 1}
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")
        p = base_pack(); p["themes"][0]["tiles"] = {"floor": 0, "wall": 99}
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "frame_out_of_bounds")

    def test_background_rect_and_fit_errors(self):
        p = base_pack(); p["themes"][0]["backgrounds"][0]["fit"] = "tile"
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")
        p = base_pack(); p["themes"][0]["backgrounds"][0]["rect"] = {"x": 0, "y": 0, "width": 0, "height": 10}
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")
        p = base_pack(); p["themes"][0]["backgrounds"].append({"id": "main", "asset_id": "bg"})
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")

    def test_decor_validation(self):
        bads = [
            {"id": "x", "asset_id": "prop", "tileset_id": "ts", "x": 0, "y": 0},
            {"id": "x", "x": 0, "y": 0},
            {"id": "x", "tileset_id": "ts", "x": 0, "y": 0},
            {"id": "x", "tileset_id": "ts", "tile_index": 99, "x": 0, "y": 0},
            {"id": "x", "asset_id": "prop", "x": 0, "y": 0, "anchor": {"x": 2, "y": 0}},
            {"id": "x", "asset_id": "prop", "x": 0, "y": 0, "channel": "other"},
        ]
        for d in bads:
            p = base_pack(); p["themes"][0]["decorations"] = {"room": [d]}
            r = gm.create_scene_art().register_pack(p)
            self.assertIn(r["error"], ("invalid_theme", "frame_out_of_bounds"), (d, r))

    def test_decor_duplicate_id_and_overlay_errors(self):
        p = base_pack(); p["themes"][0]["decorations"]["room"] = [{"id": "x", "asset_id": "prop", "x": 0, "y": 0}, {"id": "x", "asset_id": "prop", "x": 1, "y": 1}]
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")
        p = base_pack(); p["themes"][0]["overlays"]["room"] = [{"id": "o", "x": 0, "y": 0, "width": 0, "height": 10}]
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")
        p = base_pack(); p["themes"][0]["overlays"]["room"] = [{"id": "o", "x": 0, "y": 0, "width": 10, "height": 10}, {"id": "o", "x": 0, "y": 0, "width": 10, "height": 10}]
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")

    def test_auto_background_id(self):
        s = gm.create_scene_art()
        p = base_pack(); p["themes"][0]["backgrounds"] = [{"asset_id": "bg"}]
        self.assertNotIn("error", s.register_pack(p))
        self.assertEqual(s.get_theme("th")["backgrounds"][0]["id"], "bg_0")


class BindingTests(unittest.TestCase):
    def test_bind_rebind_unbind(self):
        s = fresh()
        r = s.bind_scene({"scene_id": "r", "pack_id": "p1", "theme_id": "th"})
        self.assertEqual(r, {"scene_id": "r", "pack_id": "p1", "theme_id": "th"})
        self.assertEqual(s.get_scene_binding("r")["theme_id"], "th")
        self.assertEqual(s.bind_scene({"scene_id": "r", "pack_id": "p1", "theme_id": "th"})["error"], "scene_already_bound")
        self.assertEqual(s.bind_scene({"scene_id": "x", "pack_id": "no", "theme_id": "th"})["error"], "unknown_pack")
        self.assertEqual(s.bind_scene({"scene_id": "x", "pack_id": "p1", "theme_id": "no"})["error"], "unknown_theme")
        p2 = base_pack(); p2["id"] = "p2"; p2["assets"][0]["id"] = "t2"; p2["assets"][1]["id"] = "b2"; p2["assets"][2]["id"] = "pr2"
        p2["tilesets"][0]["id"] = "ts2"; p2["tilesets"][0]["asset_id"] = "t2"; p2["themes"][0]["id"] = "th2"; p2["themes"][0]["tileset_id"] = "ts2"
        p2["themes"][0]["backgrounds"][0]["asset_id"] = "b2"; p2["themes"][0]["decorations"] = {}; p2["themes"][0]["overlays"] = {}
        self.assertNotIn("error", s.register_pack(p2))
        r = s.bind_scene({"scene_id": "x", "pack_id": "p1", "theme_id": "th2"})
        self.assertEqual(r["error"], "theme_not_in_pack")
        r = s.rebind_scene("r", {"pack_id": "p2", "theme_id": "th2"})
        self.assertEqual(r, {"scene_id": "r", "pack_id": "p2", "theme_id": "th2", "rebound": True})
        self.assertEqual(s.rebind_scene("none", {"pack_id": "p1", "theme_id": "th"})["error"], "unknown_scene_binding")
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["pack_registered", "scene_bound", "pack_registered", "scene_bound"])
        self.assertEqual(ev[-1]["payload"]["rebound"], True)
        r = s.unbind_scene("r"); self.assertEqual(r["unbound"], True)
        self.assertEqual(s.get_scene_binding("r"), None)
        self.assertEqual(s.unbind_scene("r")["error"], "unknown_scene_binding")

    def test_bind_invalid_args(self):
        s = fresh()
        for bad in (None, {}, {"scene_id": "r", "pack_id": "p1"}, {"scene_id": "", "pack_id": "p1", "theme_id": "th"}, {"scene_id": "r", "pack_id": "p1", "theme_id": "th", "x": 1}):
            self.assertEqual(s.bind_scene(bad)["error"], "invalid_scene_binding")


class BuildTests(unittest.TestCase):
    def test_unbound_placeholder_fallback(self):
        s = gm.create_scene_art()
        v = s.build_draw_list(scene("r", w=4, h=2, blocked=[[1, 0], [3, 1]]))
        self.assertEqual(v["fallback_reason"], "placeholder_binding")
        self.assertIsNone(v["pack_id"]); self.assertIsNone(v["theme_id"])
        self.assertEqual(v["summary"]["background_items"], 1)
        self.assertEqual(v["summary"]["floor_items"], 8)
        self.assertEqual(v["summary"]["obstacle_items"], 2)
        self.assertEqual(v["summary"]["fallback_items"], 11)
        self.assertEqual(v["items"][0]["id"], "bg:fallback")
        self.assertEqual(v["items"][0]["fallback"]["fill"], "#0a1222")
        floors = [x for x in v["items"] if x["channel"] == "floor"]
        self.assertEqual(floors[0]["id"], "floor:0,0"); self.assertEqual(floors[0]["fallback"]["fill"], "#101b2f")
        self.assertEqual(floors[1]["fallback"]["fill"], "#0e182a")
        walls = [x for x in v["items"] if x["channel"] == "obstacle"]
        self.assertEqual(walls[0]["id"], "wall:1,0"); self.assertEqual(walls[0]["fallback"]["fill"], "#1b2942"); self.assertEqual(walls[0]["fallback"]["stroke"], "#3e577b")
        ev = s.drain_events()
        self.assertEqual(len(ev), 1); self.assertEqual(ev[0]["type"], "fallback_used")
        self.assertEqual(ev[0]["payload"], {"scene_id": "r", "fallback_reason": "placeholder_binding", "fallback_items": 11})
        self.assertEqual(s.revision, 0)

    def test_default_tiles_blocked_and_order(self):
        s = fresh()
        s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=3, h=2, blocked=[[1, 0]]))
        self.assertIsNone(v["fallback_reason"])
        # order: bg, floor 0,0 ; 2,0 ; 0,1 ; 1,1 ; 2,1 ; floor_decor; obstacle wall 1,0; overlay
        channels = [x["channel"] for x in v["items"]]
        self.assertEqual(channels[0], "background")
        self.assertEqual([x["id"] for x in v["items"] if x["channel"] == "floor"], ["floor:0,0", "floor:2,0", "floor:0,1", "floor:1,1", "floor:2,1"])
        self.assertEqual(v["items"][-2]["id"], "wall:1,0")
        self.assertEqual(v["items"][-2]["tile"], {"tx": 1, "ty": 0, "index": 1})
        self.assertEqual(v["items"][-1]["id"], "overlay:tint")
        self.assertEqual(v["summary"], {"total_items": 10, "background_items": 1, "floor_items": 5, "floor_decor_items": 2, "obstacle_items": 1, "overlay_items": 1, "lighting_items": 0, "auto_tiled_items": 0, "animated_items": 0, "time": 0.0, "fallback_items": 0, "culled_items": 0, "visible_rect": None})
        self.assertEqual(v["modules"] if "modules" in v else v["module_id"], "generic:scene-art")
        self.assertEqual(v["schema"], gm.VIEW_SCHEMA); self.assertEqual(v["schema_version"], 1)

    def test_tile_overrides_and_border(self):
        s = fresh()
        p = base_pack()
        p["themes"][0]["tile_overrides"] = {"1,1": "cracked", "2,0": None}
        p["themes"][0]["border"] = {"enabled": True, "width": 1, "tile": "wall"}
        p["themes"][0]["decorations"] = {}; p["themes"][0]["overlays"] = {}
        s2 = gm.create_scene_art(); self.assertNotIn("error", s2.register_pack(p))
        s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s2.build_draw_list(scene("room", w=4, h=4, blocked=[[2, 2]]))
        floors = [x for x in v["items"] if x["channel"] == "floor"]
        walls = [x for x in v["items"] if x["channel"] == "obstacle"]
        self.assertIn("floor:1,2", [x["id"] for x in floors])
        self.assertNotIn("floor:2,0", [x["id"] for x in floors])
        self.assertEqual(next(x for x in floors if x["id"] == "floor:1,1")["tile"]["index"], 2)
        # border outer ring 12 minus skipped (2,0); interior blocked (2,2) -> walls 12 (11 ring + 1 blocked); floors 3
        self.assertEqual(len(walls), 12)
        self.assertEqual(len(floors), 3)
        self.assertEqual(sum(1 for x in walls if x["id"] == "wall:2,2"), 1)

    def test_explicit_tiles_flat_and_2d_priority(self):
        s = fresh()
        p = base_pack(); p["themes"][0]["tile_overrides"] = {"0,0": "cracked"}; p["themes"][0]["border"] = {"enabled": True, "width": 1, "tile": "wall"}; p["themes"][0]["decorations"] = {}; p["themes"][0]["overlays"] = {}
        s2 = gm.create_scene_art(); s2.register_pack(p); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        flat = [0, 1, "empty", None, "cracked", 0]
        v = s2.build_draw_list(scene("room", w=3, h=2, blocked=[[1, 1]], tiles=flat))
        floor_ids = [x["id"] for x in v["items"] if x["channel"] == "floor"]
        wall_ids = [x["id"] for x in v["items"] if x["channel"] == "obstacle"]
        self.assertEqual(floor_ids, ["floor:0,0", "floor:2,1"])
        self.assertEqual(wall_ids, ["wall:1,0", "wall:1,1"])  # index 1 == wall index -> obstacle
        # 2D same
        v2 = s2.build_draw_list(scene("room", w=3, h=2, tiles=[[0, 1, "empty"], [None, "cracked", 0]]))
        self.assertEqual([x["id"] for x in v2["items"] if x["channel"] == "floor"], ["floor:0,0", "floor:1,1", "floor:2,1"])

    def test_tile_out_of_range_cell_fallback(self):
        s = fresh()
        s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        p = base_pack(); p["themes"][0]["decorations"] = {}; p["themes"][0]["overlays"] = {}
        s2 = gm.create_scene_art(); s2.register_pack(p); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s2.build_draw_list(scene("room", w=2, h=1, tiles=[99, "nope"]))
        self.assertEqual(v["fallback_reason"], "tile_out_of_range")
        self.assertEqual(v["summary"]["fallback_items"], 2)
        self.assertTrue(all(x["fallback_reason"] == "tile_out_of_range" for x in v["items"] if x["channel"] == "floor"))
        self.assertEqual(v["summary"]["floor_items"], 2)

    def test_background_fits(self):
        s = fresh()
        s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        for fit, exp_dest, exp_clip in [
            ("stretch", (0.0, 0.0, 512.0, 320.0), None),
            ("cover", (0.0, -32.0, 512.0, 384.0), (0.0, 0.0, 512.0, 320.0)),
            ("contain", (42.666667, 0.0, 426.666667, 320.0), None),
            ("center", (-64.0, -80.0, 640.0, 480.0), (0.0, 0.0, 512.0, 320.0)),
        ]:
            p = base_pack(); p["themes"][0]["backgrounds"][0]["fit"] = fit
            s2 = gm.create_scene_art(); s2.register_pack(p); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
            v = s2.build_draw_list(scene("room", w=16, h=10))
            bg = v["items"][0]
            self.assertEqual(bg["source_rect"], {"x": 0.0, "y": 0.0, "width": 640.0, "height": 480.0})
            for k, val in zip(("x", "y", "width", "height"), exp_dest):
                self.assertAlmostEqual(bg["dest_rect"][k], val, places=5, msg=(fit, k))
            if exp_clip is None:
                self.assertIsNone(bg["clip_rect"])
            else:
                self.assertEqual(bg["clip_rect"], {"x": exp_clip[0], "y": exp_clip[1], "width": exp_clip[2], "height": exp_clip[3]})

    def test_background_unknown_size_degrades_stretch(self):
        s = gm.create_scene_art()
        p = base_pack(); p["assets"][1]["width"] = None; p["assets"][1]["height"] = None; p["themes"][0]["backgrounds"][0]["fit"] = "cover"
        s.register_pack(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=2, h=2))
        bg = v["items"][0]
        self.assertIsNone(bg["source_rect"]); self.assertIsNone(bg["clip_rect"])
        self.assertEqual(bg["dest_rect"], {"x": 0.0, "y": 0.0, "width": 64.0, "height": 64.0})

    def test_background_rect_outside_scene_error(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        p = base_pack(); p["themes"][0]["backgrounds"][0]["rect"] = {"x": 0, "y": 0, "width": 640, "height": 480}
        s2 = gm.create_scene_art(); s2.register_pack(p); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        r = s2.build_draw_list(scene("room", w=8, h=6))
        self.assertEqual(r["error"], "invalid_theme")

    def test_decoration_anchor_sort_and_source(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=4, h=3))
        decs = [x for x in v["items"] if x["channel"] == "floor_decor"]
        self.assertEqual([x["id"] for x in decs], ["decor:b", "decor:a"])
        b = decs[0]
        self.assertEqual(b["dest_rect"], {"x": 50.0, "y": 60.0, "width": 30.0, "height": 20.0})
        a = decs[1]
        self.assertEqual(a["dest_rect"], {"x": -5.0, "y": 10.0, "width": 30.0, "height": 20.0})
        self.assertEqual(a["source_rect"], {"x": 0.0, "y": 0.0, "width": 30.0, "height": 20.0})
        # tileset decoration
        p = base_pack(); p["themes"][0]["decorations"] = {"room": [{"id": "tile_prop", "tileset_id": "ts", "tile_index": 5, "x": 0, "y": 0, "width": 32, "height": 32, "flip_x": True, "opacity": 0.5, "tint": "#abc"}]}
        s2 = gm.create_scene_art(); s2.register_pack(p); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        d = [x for x in s2.build_draw_list(scene("room", w=2, h=2))["items"] if x["channel"] == "floor_decor"][0]
        self.assertEqual(d["source_rect"], {"x": 16.0, "y": 16.0, "width": 16.0, "height": 16.0})
        self.assertEqual(d["dest_rect"], {"x": -16.0, "y": -16.0, "width": 32.0, "height": 32.0})
        self.assertTrue(d["flip_x"]); self.assertEqual(d["opacity"], 0.5); self.assertEqual(d["tint"], "#abc")

    def test_wildcard_decorations_and_overlays(self):
        s = fresh(); s.bind_scene({"scene_id": "other", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("other", w=4, h=3))
        self.assertEqual([x["id"] for x in v["items"] if x["channel"] == "floor_decor"], ["decor:wide"])
        self.assertEqual([x["id"] for x in v["items"] if x["channel"] == "overlay"], [])

    def test_overlay_output(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=4, h=3))
        o = [x for x in v["items"] if x["channel"] == "overlay"][0]
        self.assertEqual(o["asset_id"], None); self.assertIsNone(o["source_rect"]); self.assertIsNone(o["fallback_reason"])
        self.assertEqual(o["fallback"]["type"], "rect"); self.assertEqual(o["fallback"]["fill"], "rgba(1,2,3,0.2)")
        self.assertEqual(o["fallback"]["stroke"], "#fff"); self.assertEqual(o["fallback"]["stroke_width"], 2.0)
        self.assertEqual(o["summary"] if "summary" in o else None, None)

    def test_visible_rect_filter(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        # scene 8x6 (256x192), visible rect covers 2x2 tiles top-left
        v = s.build_draw_list(scene("room", w=8, h=6), {"visible_rect": {"x": 0, "y": 0, "width": 64, "height": 64}})
        self.assertEqual(v["summary"]["visible_rect"], {"x": 0.0, "y": 0.0, "width": 64.0, "height": 64.0})
        self.assertEqual(v["summary"]["background_items"], 1)  # always_visible
        self.assertEqual(v["summary"]["overlay_items"], 1)  # always_visible
        # 闭区间相交：x=64/y=64 边界上的第 3 列/行也保留，故 3x3=9
        self.assertEqual(v["summary"]["floor_items"], 9)
        self.assertTrue(all(x["id"] in ("bg:main", "overlay:tint", "decor:a", "decor:b") or x["channel"] in ("floor", "obstacle") for x in v["items"]))
        self.assertGreater(v["summary"]["culled_items"], 0)
        self.assertEqual(v["summary"]["total_items"], sum(v["summary"][k] for k in ("background_items", "floor_items", "floor_decor_items", "obstacle_items", "overlay_items")))

    def test_visible_rect_errors_zero_side_effect(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        base = s.get_summary()
        for opts in ({"visible_rect": {"x": 0, "y": 0, "width": 0, "height": 10}}, {"visible_rect": {"x": 0, "y": 0, "width": 10}}, {"bad": 1}, []):
            r = s.build_draw_list(scene("room", w=4, h=3), opts)
            self.assertEqual(r["error"], "invalid_option", opts)
            self.assertEqual(s.get_summary(), base)

    def test_scene_validation(self):
        s = gm.create_scene_art()
        bads = [None, {}, scene("x", w=0), scene("x", w=1, h=1, ts=0), scene("x", w=2, h=2, blocked=[[2, 0]]), {"id": "x", "width": 2, "height": 2, "tile_size": 32, "width_px": 999}, scene("x", w=2, h=2, tiles=[0, 1]), scene("x", w=2, h=2, tiles=[[0], [0, 1]])]
        for sc in bads:
            self.assertEqual(s.build_draw_list(sc)["error"], "invalid_scene", sc)

    def test_border_too_wide_invalid_scene(self):
        s = gm.create_scene_art()
        p = base_pack(); p["themes"][0]["border"] = {"enabled": True, "width": 3, "tile": 1}
        s.register_pack(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        self.assertEqual(s.build_draw_list(scene("room", w=4, h=4))["error"], "invalid_scene")

    def test_missing_references_fallback_reasons(self):
        # missing pack/theme via direct internal state mutation only for resilience tests
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s.packs.pop("p1")
        v = s.build_draw_list(scene("room", w=2, h=1))
        self.assertEqual(v["fallback_reason"], "missing_pack"); self.assertEqual(v["summary"]["fallback_items"], 3)
        s2 = fresh(); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s2.themes.pop("th")
        v = s2.build_draw_list(scene("room", w=2, h=1))
        self.assertEqual(v["fallback_reason"], "missing_theme")
        s3 = fresh(); s3.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s3.tilesets.pop("ts")
        v = s3.build_draw_list(scene("room", w=2, h=1))
        self.assertEqual(v["fallback_reason"], "missing_tileset")
        s4 = fresh(); s4.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s4.assets.pop("tiles")
        v = s4.build_draw_list(scene("room", w=2, h=1))
        self.assertEqual(v["fallback_reason"], "missing_asset")

    def test_missing_decor_asset_per_item_fallback(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s.assets.pop("prop")
        v = s.build_draw_list(scene("room", w=2, h=2))
        self.assertEqual(v["fallback_reason"], "missing_asset")
        decs = [x for x in v["items"] if x["channel"] == "floor_decor"]
        self.assertEqual(len(decs), 2); self.assertTrue(all(x["fallback_reason"] == "missing_asset" for x in decs))
        self.assertEqual(v["summary"]["floor_items"], 4)

    def test_fallback_event_once_and_priority(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s.drain_events()
        v = s.build_draw_list(scene("room", w=2, h=1, tiles=[99, "bad"]))
        ev = s.drain_events()
        self.assertEqual(len(ev), 1); self.assertEqual(ev[0]["type"], "fallback_used"); self.assertEqual(ev[0]["payload"]["fallback_reason"], "tile_out_of_range")
        self.assertEqual(ev[0]["payload"]["fallback_items"], 2)

    def test_build_does_not_mutate_inputs(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        sc = scene("room", w=3, h=2, blocked=[[1, 1]], tiles=[0, 1, 2, 0, 1, 2])
        before = copy.deepcopy(sc)
        v = s.build_draw_list(sc)
        self.assertEqual(sc, before)
        v["items"].clear(); v["summary"]["floor_items"] = 999
        v2 = s.build_draw_list(sc)
        self.assertEqual(v2["summary"]["floor_items"], 4)
        self.assertEqual(v2["summary"]["obstacle_items"], 2)

    def test_config_deep_copy_and_reset(self):
        s = fresh(); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        s.build_draw_list(scene("room", w=2, h=1))
        self.assertIsNotNone(s.get_summary()["last_build"])
        s.reset_runtime()
        self.assertEqual(len(s.list_packs()), 1); self.assertEqual(s.list_scene_bindings(), []); self.assertEqual(s.revision, 0); self.assertIsNone(s.get_summary()["last_build"]); self.assertEqual(s.drain_events(), [])
        s.reset()
        self.assertEqual(s.list_packs(), []); self.assertEqual(len(s.list_assets()), 0)

    def test_max_events_drop(self):
        s = gm.create_scene_art({"max_events": 2})
        s.register_pack(base_pack())
        s.bind_scene({"scene_id": "r1", "pack_id": "p1", "theme_id": "th"})
        s.bind_scene({"scene_id": "r2", "pack_id": "p1", "theme_id": "th"})
        self.assertEqual(s.get_summary()["dropped_events"], 1)
        ev = s.drain_events(); self.assertEqual(len(ev), 2); self.assertEqual(ev[0]["payload"]["scene_id"], "r1"); self.assertEqual(ev[1]["payload"]["scene_id"], "r2")
        self.assertEqual(s.get_summary()["pending_events"], 0)

    def test_demo_run_stable(self):
        d1 = gm.demo_run(); d2 = gm.demo_run()
        self.assertEqual(d1, d2)
        self.assertEqual(d1["entry_summary"]["total_items"], 161)
        self.assertEqual(d1["unbound_summary"]["total_items"], 14)
        self.assertEqual(d1["elite_overlay"][0]["id"], "overlay:elite_tint")

    def test_error_side_effect_free(self):
        s = fresh()
        rev = s.revision; ev = s.drain_events()
        self.assertEqual(s.build_draw_list({})["error"], "invalid_scene")
        self.assertEqual(s.register_pack({"id": ""})["error"], "invalid_pack")
        self.assertEqual(s.revision, rev); self.assertEqual(s.drain_events(), [])


class P1Tests(unittest.TestCase):
    def anim_pack(self):
        p = base_pack()
        p["tilesets"][0]["animations"] = [
            {"id": "water", "frames": [3, 4, 5], "frame_duration": 0.25, "loop": True},
            {"id": "once", "frames": [6, 7], "frame_duration": 0.5, "loop": False, "start": 0},
        ]
        p["themes"][0]["tile_aliases"]["wave"] = "@water"
        p["themes"][0]["tile_aliases"]["once"] = "@once"
        return p

    def test_animations_validation_and_alias(self):
        s = fresh(self.anim_pack())
        self.assertEqual(s.get_theme("th")["tile_aliases"]["wave"], "@water")
        self.assertEqual(s.get_tileset("ts")["animations"][0]["frames"], [3, 4, 5])
        p = self.anim_pack(); p["tilesets"][0]["animations"][0]["frames"] = [3, 99]
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "frame_out_of_bounds")
        p = self.anim_pack(); p["tilesets"][0]["animations"][0]["frame_duration"] = 0
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_tileset")
        p = self.anim_pack(); p["tilesets"][0]["animations"].append({"id": "water", "frames": [1], "frame_duration": 1})
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_tileset")
        p = self.anim_pack(); p["themes"][0]["tile_aliases"]["bad"] = "@nope"
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")

    def test_tick_and_time_animation_frames(self):
        s = fresh(self.anim_pack())
        s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        sc = scene("room", w=3, h=1, blocked=[], tiles=["wave", "once", 0])
        v0 = s.build_draw_list(sc, {"time": 0})
        by0 = {x["id"]: x for x in v0["items"]}
        self.assertEqual(by0["floor:0,0"]["tile"], {"tx": 0, "ty": 0, "index": 3, "animation_id": "water", "animation_frame": 0})
        self.assertEqual(by0["floor:1,0"]["tile"], {"tx": 1, "ty": 0, "index": 6, "animation_id": "once", "animation_frame": 0})
        self.assertEqual(v0["summary"]["animated_items"], 2)
        self.assertEqual(v0["summary"]["time"], 0.0)
        v1 = s.build_draw_list(sc, {"time": 0.55})
        by1 = {x["id"]: x for x in v1["items"]}
        self.assertEqual(by1["floor:0,0"]["tile"]["index"], 5); self.assertEqual(by1["floor:0,0"]["tile"]["animation_frame"], 2)
        self.assertEqual(by1["floor:1,0"]["tile"]["index"], 7); self.assertEqual(by1["floor:1,0"]["tile"]["animation_frame"], 1)
        v2 = s.build_draw_list(sc, {"time": 10.0})
        by2 = {x["id"]: x for x in v2["items"]}
        self.assertEqual(by2["floor:0,0"]["tile"]["index"], 4); self.assertEqual(by2["floor:0,0"]["tile"]["animation_frame"], 1)  # 40 % 3 = 1
        self.assertEqual(by2["floor:1,0"]["tile"]["index"], 7)
        self.assertEqual(s.get_summary()["animation_time"], 0.0)  # options.time does not mutate
        t0 = s.tick(0.25); self.assertTrue(t0["ok"]); self.assertEqual(t0["animation_time"], 0.25)
        rev = s.revision
        self.assertEqual(s.tick(-1)["error"], "invalid_dt"); self.assertEqual(s.revision, rev)
        self.assertEqual({x["id"]: x for x in s.build_draw_list(sc)["items"]}["floor:0,0"]["tile"]["index"], 4)
        bad = s.build_draw_list(sc, {"time": -1}); self.assertEqual(bad["error"], "invalid_option")
        self.assertEqual(s.build_draw_list(sc, {"parallax_offset": {"x": "a", "y": 0}})["error"], "invalid_option")
        self.assertEqual(s.build_draw_list(sc, {"unknown": 1})["error"], "invalid_option")
        s.reset_runtime(); self.assertEqual(s.get_summary()["animation_time"], 0.0)

    def test_auto_tile_rules_wang_and_wall_corner(self):
        p = base_pack()
        p["themes"][0]["auto_tile_rules"] = [
            {"id": "w", "kind": "wang16", "target": "wall", "tiles": {"2": 5, "8": 6, "0": 7}, "default": 8}
        ]
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=4, h=3, blocked=[[1, 1], [2, 1]]))
        by = {x["id"]: x for x in v["items"]}
        self.assertEqual(by["wall:1,1"]["tile"]["index"], 5)  # east wall -> mask 2
        self.assertEqual(by["wall:2,1"]["tile"]["index"], 6)  # west wall -> mask 8
        self.assertEqual(by["floor:0,0"]["tile"]["index"], 0)
        self.assertEqual(v["summary"]["auto_tiled_items"], 2)
        # explicit scene.tiles and tile_overrides skip auto rules
        v2 = s.build_draw_list(scene("room", w=2, h=1, blocked=[], tiles=[1, 1]))
        self.assertEqual([x["tile"]["index"] for x in v2["items"] if x["channel"] == "obstacle"], [1, 1]); self.assertEqual(v2["summary"]["auto_tiled_items"], 0)
        p2 = base_pack()
        p2["themes"][0]["tile_overrides"] = {"0,0": 4}
        p2["themes"][0]["auto_tile_rules"] = [{"id": "w", "kind": "wang16", "target": "wall", "tiles": {"0": 5}, "default": 7}]
        s2 = fresh(p2); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v3 = s2.build_draw_list(scene("room", w=2, h=1, blocked=[[1, 0]]))
        by3 = {x["id"]: x for x in v3["items"]}
        self.assertEqual(by3["floor:0,0"]["tile"]["index"], 4)  # override skipped auto
        self.assertEqual(by3["wall:1,0"]["tile"]["index"], 5)  # isolated wall mask 0 (not oob)
        self.assertEqual(v3["summary"]["auto_tiled_items"], 1)
        # wall_corner on floor + wildcard floor neighbors
        p3 = base_pack()
        p3["themes"][0]["auto_tile_rules"] = [{"id": "f", "kind": "wall_corner", "target": "floor", "tiles": {"15": 9}, "default": 10}]
        s3 = fresh(p3); s3.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v4 = s3.build_draw_list(scene("room", w=3, h=3, blocked=[]))
        by4 = {x["id"]: x for x in v4["items"] if x["channel"] == "floor"}
        self.assertEqual(by4["floor:1,1"]["tile"]["index"], 9)
        self.assertEqual(by4["floor:0,0"]["tile"]["index"], 10)
        self.assertEqual(v4["summary"]["auto_tiled_items"], 9)
        # out_of_bounds_matches true
        p4 = base_pack()
        p4["themes"][0]["auto_tile_rules"] = [{"id": "w", "kind": "wang16", "target": "wall", "out_of_bounds_matches": True, "tiles": {"15": 11}, "default": 10}]
        s4 = fresh(p4); s4.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v5 = s4.build_draw_list(scene("room", w=1, h=1, blocked=[[0, 0]]))
        self.assertEqual({x["id"]: x for x in v5["items"]}["wall:0,0"]["tile"]["index"], 11)

    def test_auto_tile_rule_validation(self):
        bad_rules = [
            "x", {}, {"id": "a", "kind": "bad", "tiles": {"0": 1}},
            {"id": "a", "kind": "wang16", "tiles": {}},
            {"id": "a", "kind": "wang16", "tiles": {"16": 1}},
            {"id": "a", "kind": "wang16", "tiles": {"0": 99}},
            {"id": "a", "kind": "wang16", "tiles": {"0": 1}, "target": "sky"},
            {"id": "a", "kind": "wang16", "tiles": {"0": 1}, "out_of_bounds_matches": 1},
            {"id": "a", "kind": "wang16", "tiles": {"0": 1}, "x": 1},
        ]
        for r in bad_rules:
            p = base_pack(); p["themes"][0]["auto_tile_rules"] = [r]
            res = gm.create_scene_art().register_pack(p)
            self.assertIn(res.get("error"), ("invalid_theme", "frame_out_of_bounds"), r)
        p = base_pack(); p["themes"][0]["auto_tile_rules"] = [{"id": "a", "kind": "wang16", "tiles": {"0": 1}}, {"id": "a", "kind": "wang16", "tiles": {"0": 1}}]
        self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme")

    def test_tile_overrides_by_scene_priority(self):
        p = base_pack()
        p["themes"][0]["tile_overrides"] = {"0,0": 2, "3,0": 2}
        p["themes"][0]["tile_overrides_by_scene"] = {
            "*": {"0,0": 3},
            "room": {"0,0": 4, "1,0": None, "2,0": "cracked"},
        }
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=4, h=1, blocked=[]))
        ids = [x["id"] for x in v["items"] if x["channel"] == "floor"]
        self.assertEqual(ids, ["floor:0,0", "floor:2,0", "floor:3,0"])
        by = {x["id"]: x for x in v["items"]}
        self.assertEqual(by["floor:0,0"]["tile"]["index"], 4)
        self.assertEqual(by["floor:2,0"]["tile"]["index"], 2)
        self.assertEqual(by["floor:3,0"]["tile"]["index"], 2)
        s.bind_scene({"scene_id": "other", "pack_id": "p1", "theme_id": "th"})
        v2 = s.build_draw_list(scene("other", w=4, h=1, blocked=[]))
        self.assertEqual({x["id"]: x["tile"]["index"] for x in v2["items"] if x["channel"] == "floor"}["floor:0,0"], 3)
        self.assertEqual(s.get_theme("th")["tile_overrides_by_scene"]["room"]["1,0"], None)
        # explicit scene.tiles wins over all overrides
        v3 = s.build_draw_list(scene("room", w=2, h=1, blocked=[], tiles=[7, 8]))
        self.assertEqual([x["tile"]["index"] for x in v3["items"] if x["channel"] == "floor"], [7, 8])
        pbad = base_pack(); pbad["themes"][0]["tile_overrides_by_scene"] = {"": {"0,0": 1}}
        self.assertEqual(gm.create_scene_art().register_pack(pbad)["error"], "invalid_theme")
        pbad = base_pack(); pbad["themes"][0]["tile_overrides_by_scene"] = {"room": {"bad": 1}}
        self.assertEqual(gm.create_scene_art().register_pack(pbad)["error"], "invalid_theme")

    def test_background_repeat_modes_and_offsets(self):
        p = base_pack()
        p["assets"][1] = {"id": "bg", "src": "bg.png", "width": 16, "height": 16}
        p["themes"][0]["backgrounds"] = [{"id": "main", "asset_id": "bg", "fit": "repeat"}]
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=3, h=2, ts=32, blocked=[]))
        bgs = [x for x in v["items"] if x["channel"] == "background"]
        self.assertEqual(len(bgs), 24); self.assertEqual([x["id"] for x in bgs[:3]], ["bg:main#0", "bg:main#1", "bg:main#2"])
        self.assertEqual(bgs[0]["dest_rect"], {"x": 0.0, "y": 0.0, "width": 16.0, "height": 16.0})
        self.assertEqual(bgs[0]["clip_rect"], {"x": 0.0, "y": 0.0, "width": 96.0, "height": 64.0})
        p["themes"][0]["backgrounds"] = [{"id": "main", "asset_id": "bg", "fit": "repeat_x", "rect": {"x": 0, "y": 0, "width": 64, "height": 32}}]
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        vx = s.build_draw_list(scene("room", w=2, h=1, ts=32, blocked=[]))
        bx = [x for x in vx["items"] if x["channel"] == "background"]
        self.assertEqual(len(bx), 2); self.assertEqual(bx[0]["dest_rect"], {"x": 0.0, "y": 0.0, "width": 32.0, "height": 32.0})
        self.assertEqual(bx[1]["dest_rect"]["x"], 32.0)
        p["themes"][0]["backgrounds"] = [{"id": "main", "asset_id": "bg", "fit": "repeat_y", "rect": {"x": 0, "y": 0, "width": 32, "height": 64}}]
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        vy = s.build_draw_list(scene("room", w=2, h=2, ts=32, blocked=[]))
        by = [x for x in vy["items"] if x["channel"] == "background"]
        self.assertEqual(len(by), 2); self.assertEqual(by[0]["dest_rect"]["height"], 32.0); self.assertEqual(by[1]["dest_rect"]["y"], 32.0)
        # repeat offset wrapping via parallax host offset: offset = -10 mod 16 = 6 -> start x = -10
        p["themes"][0]["backgrounds"] = [{"id": "main", "asset_id": "bg", "fit": "repeat", "parallax": {"x_factor": 1}}]
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        # rect defaults full scene 64x32 => scene 2x1
        vr = s.build_draw_list(scene("room", w=2, h=1, blocked=[]), {"parallax_offset": {"x": 10, "y": 0}})
        xr = [x for x in vr["items"] if x["channel"] == "background"]
        self.assertEqual(xr[0]["dest_rect"]["x"], -10.0); self.assertEqual(xr[1]["dest_rect"]["x"], 6.0)
        self.assertEqual(len(xr), 10)

    def test_nine_slice_and_parallax_background(self):
        p = base_pack()
        p["assets"][1] = {"id": "bg", "src": "bg.png", "width": 32, "height": 32}
        p["themes"][0]["backgrounds"] = [{
            "id": "main", "asset_id": "bg", "fit": "nine_slice",
            "rect": {"x": 0, "y": 0, "width": 64, "height": 48},
            "nine_slice": {"left": 8, "top": 8, "right": 8, "bottom": 8},
            "parallax": {"x_factor": 0.5, "y_factor": 0.5, "scroll_x": 4, "scroll_y": 2},
        }]
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=2, h=2, blocked=[]), {"time": 0.5, "parallax_offset": {"x": 20, "y": 10}})
        bgs = [x for x in v["items"] if x["channel"] == "background"]
        self.assertEqual(len(bgs), 9)
        self.assertEqual([x["id"] for x in bgs], ["bg:main#%d" % i for i in range(9)])
        self.assertEqual(bgs[0]["source_rect"], {"x": 0.0, "y": 0.0, "width": 8.0, "height": 8.0})
        self.assertEqual(bgs[1]["source_rect"], {"x": 8.0, "y": 0.0, "width": 16.0, "height": 8.0})
        self.assertEqual(bgs[4]["source_rect"], {"x": 8.0, "y": 8.0, "width": 16.0, "height": 16.0})
        self.assertEqual(bgs[4]["dest_rect"], {"x": -4.0, "y": 2.0, "width": 48.0, "height": 32.0})
        self.assertEqual(bgs[0]["clip_rect"], {"x": 0.0, "y": 0.0, "width": 64.0, "height": 48.0})
        self.assertEqual(v["summary"]["background_items"], 9)
        self.assertEqual(v["time"], 0.5); self.assertEqual(v["parallax_offset"], {"x": 20.0, "y": 10.0})
        # margins exceed rect at build time
        p2 = base_pack(); p2["assets"][1] = {"id": "bg", "src": "bg.png", "width": 32, "height": 32}
        p2["themes"][0]["backgrounds"] = [{"id": "main", "asset_id": "bg", "fit": "nine_slice", "rect": {"x": 0, "y": 0, "width": 10, "height": 10}, "nine_slice": {"left": 8, "top": 8, "right": 8, "bottom": 8}}]
        s2 = fresh(p2); s2.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        self.assertEqual(s2.build_draw_list(scene("room", w=1, h=1, blocked=[]))["error"], "invalid_theme")

    def test_background_p1_validation(self):
        bads = [
            {"fit": "repeat", "parallax": {"x": 1}},
            {"fit": "repeat", "parallax": {"x_factor": "a"}},
            {"fit": "repeat", "nine_slice": {"left": 1, "top": 1, "right": 1, "bottom": 1}},
            {"fit": "nine_slice"},
            {"fit": "nine_slice", "nine_slice": {"left": 1, "top": 1, "right": 1}},
            {"fit": "nine_slice", "nine_slice": {"left": 31, "top": 1, "right": 1, "bottom": 1}},
            {"fit": "nine_slice", "nine_slice": {"left": -1, "top": 1, "right": 1, "bottom": 1}},
        ]
        for patch in bads:
            p = base_pack()
            b = {"id": "main", "asset_id": "bg"}
            b.update(patch)
            if patch.get("fit") == "nine_slice" and "nine_slice" in patch:
                p["assets"][1]["width"] = 32; p["assets"][1]["height"] = 32
            p["themes"][0]["backgrounds"] = [b]
            self.assertEqual(gm.create_scene_art().register_pack(p)["error"], "invalid_theme", patch)

    def test_lighting_masks_and_fallback(self):
        p = base_pack()
        p["themes"][0]["lighting_masks"] = {
            "room": [
                {"id": "lamp", "asset_id": "prop", "x": 32, "y": 32, "width": 40, "height": 30, "kind": "light"},
                {"id": "fog", "asset_id": "prop", "x": 0, "y": 0, "width": 64, "height": 64, "kind": "fog", "blend": "multiply", "always_visible": True, "sort_order": 2}
            ]
        }
        s = fresh(p); s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        v = s.build_draw_list(scene("room", w=2, h=1, blocked=[]))
        lights = [x for x in v["items"] if x["channel"] == "lighting"]
        self.assertEqual(len(lights), 2); self.assertEqual(v["items"][-1]["channel"], "lighting")
        self.assertEqual(lights[0]["id"], "light:lamp")
        self.assertEqual([x["id"] for x in lights], ["light:lamp", "light:fog"])
        lmap = {x["id"]: x for x in lights}
        self.assertEqual(lmap["light:lamp"]["mask"], {"kind": "light", "blend": "screen"})
        self.assertEqual(lmap["light:lamp"]["dest_rect"], {"x": 12.0, "y": 17.0, "width": 40.0, "height": 30.0})
        self.assertEqual(lmap["light:fog"]["mask"], {"kind": "fog", "blend": "multiply"})
        self.assertEqual(v["summary"]["lighting_items"], 2); self.assertEqual(v["summary"]["fallback_items"], 0)
        # cull: lamp not always_visible outside visible_rect gets culled, fog stays
        vc = s.build_draw_list(scene("room", w=2, h=1, blocked=[]), {"visible_rect": {"x": 100, "y": 0, "width": 32, "height": 32}})
        self.assertEqual([x["id"] for x in vc["items"] if x["channel"] == "lighting"], ["light:fog"])
        # missing asset fallback
        del s.assets["prop"]
        vm = s.build_draw_list(scene("room", w=2, h=1, blocked=[]))
        lm = [x for x in vm["items"] if x["channel"] == "lighting"]
        self.assertEqual(vm["fallback_reason"], "missing_asset")
        self.assertTrue(all(x["fallback_reason"] == "missing_asset" and x["asset_id"] is None for x in lm))
        self.assertEqual(lm[1]["fallback"]["width"], 64.0)
        # validation
        bads = [
            {"id": "x", "asset_id": "nope", "x": 0, "y": 0, "width": 10, "height": 10},
            {"id": "x", "asset_id": "prop", "x": 0, "y": 0, "width": 10, "height": 10, "kind": "bad"},
            {"id": "x", "asset_id": "prop", "x": 0, "y": 0, "width": 10, "height": 10, "blend": "bad"},
            {"id": "x", "asset_id": "prop", "x": 0, "y": 0, "width": 10, "height": 10, "anchor": {"x": 2, "y": 0}},
        ]
        for m in bads:
            pbad = base_pack(); pbad["themes"][0]["lighting_masks"] = {"room": [m]}
            res = gm.create_scene_art().register_pack(pbad)
            self.assertIn(res.get("error"), ("invalid_theme", "unknown_asset"), m)

    def test_theme_sets_and_apply(self):
        p = base_pack()
        p["themes"].append({"id": "th_night", "name": "Night", "tileset_id": "ts", "tiles": {"floor": 0, "wall": 1}, "backgrounds": [{"id": "main", "asset_id": "bg", "fit": "cover"}], "fallback": {"background_fill": "#000000"}})
        p["theme_sets"] = [{"id": "daynight", "name": "昼夜", "themes": {"day": "th", "night": "th_night"}}]
        s = fresh(p)
        self.assertEqual(s.get_theme_set("daynight")["default"], "day")
        self.assertEqual(len(s.list_theme_sets("p1")), 1); self.assertEqual(s.list_theme_sets("other"), [])
        r = s.resolve_theme_set("daynight")
        self.assertEqual(r, {"ok": True, "set_id": "daynight", "key": "day", "theme_id": "th", "pack_id": "p1"})
        self.assertEqual(s.resolve_theme_set("daynight", "night")["theme_id"], "th_night")
        self.assertEqual(s.resolve_theme_set("nope")["error"], "unknown_theme_set")
        self.assertEqual(s.resolve_theme_set("daynight", "dusk")["error"], "unknown_theme_key")
        s.bind_scene({"scene_id": "room", "pack_id": "p1", "theme_id": "th"})
        self.assertEqual(s.apply_theme_set("room", "daynight", "day")["changed"], False)
        rev = s.revision
        ap = s.apply_theme_set("room", "daynight", "night")
        self.assertTrue(ap["ok"]); self.assertTrue(ap["changed"]); self.assertEqual(ap["theme_id"], "th_night"); self.assertEqual(s.revision, rev + 1)
        self.assertEqual(s.get_scene_binding("room")["theme_id"], "th_night")
        ev = s.drain_events()
        self.assertEqual(ev[-1]["type"], "scene_bound"); self.assertTrue(ev[-1]["payload"]["rebound"])
        self.assertEqual(s.apply_theme_set("none", "daynight")["error"], "unknown_scene_binding")
        # validation errors
        p2 = base_pack(); p2["theme_sets"] = [{"id": "x", "themes": {"a": "nope"}}]
        self.assertEqual(gm.create_scene_art().register_pack(p2)["error"], "unknown_theme")
        p2 = base_pack(); p2["theme_sets"] = [{"id": "x", "themes": {"a": "th"}, "default": "b"}]
        self.assertEqual(gm.create_scene_art().register_pack(p2)["error"], "invalid_theme_set")
        p2 = base_pack(); p2["theme_sets"] = [{"id": "x", "themes": {"a": "th"}}, {"id": "x", "themes": {"a": "th"}}]
        self.assertEqual(gm.create_scene_art().register_pack(p2)["error"], "duplicate_theme_set")
        s.unbind_scene("room")
        self.assertNotIn("error", s.unregister_pack("p1"))
        self.assertEqual(s.list_theme_sets(), [])

    def test_preload_plan_and_summary_additions(self):
        s = fresh(self.anim_pack())
        pl = s.preload_plan("p1")
        self.assertEqual(pl["schema"], gm.PRELOAD_SCHEMA); self.assertEqual(pl["asset_count"], 3)
        self.assertEqual([a["asset_id"] for a in pl["assets"]], ["tiles", "bg", "prop"])
        self.assertEqual(pl["assets"][0]["src"], "tiles.png")
        self.assertEqual(s.preload_plan("nope")["error"], "unknown_pack")
        self.assertEqual(s.preload_plan()["asset_count"], 3)
        self.assertEqual(s.get_summary()["theme_set_count"], 0); self.assertEqual(s.get_summary()["animation_time"], 0.0)

    def test_demo_p1_run(self):
        d1 = gm.demo_p1_run(); d2 = gm.demo_p1_run()
        self.assertEqual(d1, d2)
        self.assertEqual(d1["v0_summary"]["auto_tiled_items"], 7)
        self.assertEqual(d1["v0_summary"]["animated_items"], 2)
        self.assertEqual(d1["v0_auto_wall"]["tile"]["index"], 164)
        self.assertEqual(d1["v1_water"]["tile"]["animation_id"], "water_flow")
        self.assertEqual(d1["v1_water"]["tile"]["animation_frame"], 3)
        self.assertEqual(d1["resolve_night"]["theme_id"], "dungeon_stone_p1_night")
        self.assertTrue(d1["apply_night"]["changed"])
        self.assertEqual(d1["v2_summary"]["lighting_items"], 1)
        self.assertEqual(d1["v2_light"]["mask"], {"kind": "fog", "blend": "multiply"})
        self.assertEqual(d1["preload"]["asset_count"], 4)
        self.assertEqual(d1["tick"]["animation_time"], 0.5)


if __name__ == "__main__":
    unittest.main(verbosity=2)