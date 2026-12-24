#!/usr/bin/env python3
"""GM009 场景表现（2D 场景渲染通用模板）· Python 核心验收测试（unittest，纯标准库）。"""

from __future__ import annotations

import copy
import importlib.util
import json
import sys
import unittest
from pathlib import Path

BASE = Path(__file__).resolve().parents[1]
MAIN = BASE / "standard" / "python" / "main.py"
_spec = importlib.util.spec_from_file_location("gm009_main", MAIN)
gm9 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(gm9)


def sample_view():
    return copy.deepcopy(gm9.DEFAULT_DEMO_VIEW)


class GM009CoreTests(unittest.TestCase):
    def setUp(self):
        self.view = sample_view()

    def test_01_metadata_and_constants(self):
        self.assertEqual(gm9.MODULE_CODE, "GM009")
        self.assertEqual(gm9.MODULE_ID, "generic:scene-render-2d")
        self.assertEqual(gm9.PROVIDES, ["scene.render2d"])
        self.assertEqual(gm9.REQUIRES, ["scene.view"])
        self.assertEqual(gm9.RENDER_SCHEMA, "gameplug.scene_render2d/1.0")
        self.assertEqual(gm9.LAYER_ORDER, ["floor", "grid", "areas", "patrol_routes", "markers", "obstacles", "entities", "cues"])
        self.assertEqual(gm9.VERSION, "0.2.0")
        self.assertEqual(len(gm9.RULES), 14)
        self.assertIn("scene_loaded", gm9.EVENT_TYPES)
        self.assertEqual(gm9.DEFAULT_INTERPOLATION_SECONDS, 0.18)
        self.assertEqual(gm9.DEFAULT_CUE_TTL_SECONDS, 0.6)
        self.assertEqual(gm9.DEPTH_PRESET, "side_scroll")
        self.assertEqual(gm9.DEPTH_ROLES, ["far", "mid", "near", "foreground"])
        self.assertEqual(len(gm9.DEFAULT_DEPTH_LAYERS), 4)

    def test_02_normalize_copies_and_preserves_input(self):
        raw = sample_view()
        raw_snapshot = copy.deepcopy(raw)
        norm = gm9.normalize_view_state(raw)
        self.assertEqual(norm["scene_id"], "dungeon_corridor")
        self.assertEqual(norm["tile_size"], 32.0)
        norm["blocked_tiles"][0][0] = 99
        norm["entities"][0]["name"] = "被改"
        self.assertEqual(raw, raw_snapshot)
        self.assertEqual(raw["blocked_tiles"], [[7, 6]])
        self.assertEqual(raw["entities"][0]["name"], "主角")

    def test_03_normalize_defaults_for_minimal_view(self):
        norm = gm9.normalize_view_state({"scene_id": "tiny", "width": 4, "height": 3})
        self.assertEqual(norm["tile_size"], 32.0)
        self.assertEqual(norm["width_px"], 128.0)
        self.assertEqual(norm["height_px"], 96.0)
        self.assertEqual(norm["scene_name"], "tiny")
        for key in ("blocked_tiles", "spawn_points", "portals", "areas", "interactables", "patrol_routes", "entities"):
            self.assertEqual(norm[key], [])
        self.assertEqual(norm["reserved"]["third_dimension"], "not_in_scope")

    def test_04_normalize_invalid_inputs_raise(self):
        with self.assertRaises(TypeError):
            gm9.normalize_view_state([])
        with self.assertRaises(ValueError):
            gm9.normalize_view_state({"scene_id": "s", "width": 4, "height": 3, "tile_size": 0})
        with self.assertRaises(ValueError):
            gm9.normalize_view_state({"scene_id": "s", "width": 0, "height": 3})
        with self.assertRaises(ValueError):
            gm9.normalize_view_state({"scene_id": "s", "width": 4, "height": 3, "blocked_tiles": [[1]]})
        with self.assertRaises(ValueError):
            gm9.normalize_view_state({"width": 4, "height": 3})

    def test_05_initial_render_state_geometry_and_grid(self):
        r = gm9.create_scene_renderer(self.view)
        s = r.get_render_state()
        self.assertTrue(s["ready"])
        self.assertEqual(s["schema"], gm9.RENDER_SCHEMA)
        self.assertEqual(s["module_id"], gm9.MODULE_ID)
        self.assertEqual(s["source"], {
            "provider": "scene.view", "system_id": "gm008-demo", "view_version": "0.1.0",
            "scene_id": "dungeon_corridor", "tick": 0.0,
        })
        self.assertEqual(s["scene"], {
            "id": "dungeon_corridor", "name": "地牢走廊", "width": 16, "height": 10,
            "tile_size": 32.0, "width_px": 512.0, "height_px": 320.0, "tick": 0.0,
        })
        self.assertEqual(s["grid"]["vertical_lines"], [float(i * 32) for i in range(1, 16)])
        self.assertEqual(s["grid"]["horizontal_lines"], [float(i * 32) for i in range(1, 10)])
        self.assertEqual(s["layers"], gm9.LAYER_ORDER)
        self.assertEqual(s["options"], {
            "interpolation_seconds": 0.18, "cue_ttl_seconds": 0.6,
            "show_grid": True, "show_routes": True, "show_labels": True,
        })

    def test_06_render_state_counts_and_obstacles(self):
        r = gm9.create_scene_renderer(self.view)
        s = r.get_render_state()
        self.assertEqual(s["blocked_tiles"], [{"tx": 7, "ty": 6, "x": 224.0, "y": 192.0, "width": 32.0, "height": 32.0}])
        self.assertEqual(s["stats"]["blocked_tile_count"], 1)
        self.assertEqual(s["stats"]["area_count"], 4)
        self.assertEqual(s["stats"]["spawn_count"], 2)
        self.assertEqual(s["stats"]["portal_count"], 1)
        self.assertEqual(s["stats"]["interactable_count"], 1)
        self.assertEqual(s["stats"]["patrol_route_count"], 1)
        self.assertEqual(s["stats"]["entity_count"], 1)
        self.assertEqual(s["stats"]["interpolating_entity_count"], 0)
        self.assertEqual(s["stats"]["active_cue_count"], 0)
        self.assertEqual(s["reserved"]["pathfinding"], "reserved")

    def test_07_area_style_and_fired_state(self):
        r = gm9.create_scene_renderer(self.view)
        s = r.get_render_state()
        by_id = {a["id"]: a for a in s["areas"]}
        self.assertEqual(by_id["corridor_zone"]["style_key"], "zone")
        self.assertEqual(by_id["corridor_zone"]["center_x"], 96.0)
        self.assertEqual(by_id["hall_trigger"]["style_key"], "trigger")
        self.view["areas"][3]["fired"] = True
        r.set_view_state(self.view)
        s2 = r.get_render_state()
        self.assertEqual({a["id"]: a for a in s2["areas"]}["hall_trigger"]["style_key"], "trigger_fired")

    def test_08_patrol_route_segments_loop(self):
        r = gm9.create_scene_renderer(self.view)
        route = r.get_render_state()["patrol_routes"][0]
        self.assertEqual(route["id"], "skeleton_patrol")
        self.assertEqual(route["segments"], [
            {"x1": 320.0, "y1": 112.0, "x2": 448.0, "y2": 112.0},
            {"x1": 448.0, "y1": 112.0, "x2": 320.0, "y2": 112.0},
        ])
        self.view["patrol_routes"][0]["loop"] = False
        r.set_view_state(self.view)
        self.assertEqual(len(r.get_render_state()["patrol_routes"][0]["segments"]), 1)

    def test_09_render_state_snapshot_isolation(self):
        r = gm9.create_scene_renderer(self.view)
        s1 = r.get_render_state()
        s1["areas"][0]["name"] = "外部篡改"
        s1["entities"][0]["display_x"] = -999.0
        s2 = r.get_render_state()
        self.assertEqual(s2["areas"][0]["name"], "左侧走廊")
        self.assertEqual(s2["entities"][0]["display_x"], 64.0)

    def test_10_entity_color_and_fields(self):
        self.view["entities"].append({"id": "slime", "name": "史莱姆", "x": 96, "y": 128, "tags": ["enemy"], "areas": []})
        r = gm9.create_scene_renderer(self.view)
        ents = {e["id"]: e for e in r.get_render_state()["entities"]}
        self.assertEqual(ents["hero"]["color_key"], "player")
        self.assertEqual(ents["slime"]["color_key"], "enemy")
        self.assertEqual(ents["slime"]["tx"], 3)
        self.assertEqual(ents["slime"]["ty"], 4)
        self.assertEqual(ents["slime"]["display_x"], 96.0)
        self.assertFalse(ents["slime"]["interpolating"])

    def test_11_entity_interpolation_start_and_halfway(self):
        r = gm9.create_scene_renderer(self.view, {"interpolation_seconds": 0.2})
        self.view["entities"][0]["x"], self.view["entities"][0]["y"] = 128.0, 160.0
        s = r.set_view_state(self.view)
        hero = s["entities"][0]
        self.assertTrue(hero["interpolating"])
        self.assertEqual((hero["display_x"], hero["display_y"], hero["target_x"], hero["target_y"]), (64.0, 160.0, 128.0, 160.0))
        self.assertEqual(hero["progress"], 0.0)
        s2 = r.tick(0.1)
        hero2 = s2["entities"][0]
        self.assertTrue(hero2["interpolating"])
        self.assertAlmostEqual(hero2["progress"], 0.5)
        self.assertAlmostEqual(hero2["display_x"], 96.0)
        self.assertAlmostEqual(hero2["display_y"], 160.0)
        self.assertEqual(s2["stats"]["interpolating_entity_count"], 1)

    def test_12_entity_interpolation_completes(self):
        r = gm9.create_scene_renderer(self.view, {"interpolation_seconds": 0.2})
        self.view["entities"][0]["x"] = 128.0
        r.set_view_state(self.view)
        s = r.tick(0.25)
        hero = s["entities"][0]
        self.assertFalse(hero["interpolating"])
        self.assertEqual(hero["progress"], 1.0)
        self.assertEqual((hero["display_x"], hero["display_y"]), (128.0, 160.0))
        self.assertEqual(s["stats"]["interpolating_entity_count"], 0)

    def test_13_interpolation_zero_and_new_entity_immediate(self):
        r = gm9.create_scene_renderer(self.view, {"interpolation_seconds": 0})
        self.view["entities"][0]["x"] = 128.0
        s = r.set_view_state(self.view)
        self.assertFalse(s["entities"][0]["interpolating"])
        self.assertEqual(s["entities"][0]["display_x"], 128.0)
        r2 = gm9.create_scene_renderer(self.view, {"interpolation_seconds": 0.2})
        self.view["entities"].append({"id": "npc", "name": "NPC", "x": 200, "y": 120, "tags": [], "areas": []})
        s2 = r2.set_view_state(self.view)
        npc = {e["id"]: e for e in s2["entities"]}["npc"]
        self.assertFalse(npc["interpolating"])
        self.assertEqual(npc["display_x"], 200.0)

    def test_14_scene_switch_immediate_and_clears_cues(self):
        r = gm9.create_scene_renderer(self.view, {"interpolation_seconds": 0.2})
        r.handle_event({"type": "movement_blocked", "payload": {"entity_id": "hero", "to": {"x": 10, "y": 10}}})
        self.assertEqual(r.get_render_state()["stats"]["active_cue_count"], 1)
        branch = sample_view()
        branch.update({"scene_id": "branch_room", "scene_name": "分支房间", "width": 12, "width_px": 384.0,
                       "tile_size": 32.0, "blocked_tiles": [[5, 6]], "areas": [], "interactables": [],
                       "portals": [], "patrol_routes": [], "entities": [
                           {"id": "hero", "name": "主角", "x": 48, "y": 48, "tags": ["player"], "areas": []}]})
        s = r.set_view_state(branch)
        self.assertEqual(s["scene"]["id"], "branch_room")
        self.assertEqual(s["cues"], [])
        self.assertEqual(s["entities"][0]["display_x"], 48.0)
        self.assertFalse(s["entities"][0]["interpolating"])

    def test_15_movement_blocked_cue(self):
        r = gm9.create_scene_renderer(self.view, {"cue_ttl_seconds": 0.6})
        res = r.handle_event({"type": "movement_blocked", "payload": {"entity_id": "hero", "to": {"x": 245, "y": 210}, "reason": "blocked"}})
        self.assertTrue(res["ok"])
        cue = res["cue"]
        self.assertEqual(cue["kind"], "movement_blocked")
        self.assertEqual((cue["x"], cue["y"], cue["radius"], cue["shape"], cue["color_key"]), (245.0, 210.0, 18.0, "ring", "danger"))
        self.assertEqual(cue["target_id"], "hero")
        self.assertEqual(cue["label"], "移动阻挡")
        s = r.tick(0.3)
        self.assertAlmostEqual(s["cues"][0]["progress"], 0.5)
        self.assertAlmostEqual(s["cues"][0]["remaining"], 0.3)
        s2 = r.tick(0.31)
        self.assertEqual(s2["cues"], [])
        self.assertEqual(s2["stats"]["active_cue_count"], 0)

    def test_16_area_entered_zone_and_trigger(self):
        r = gm9.create_scene_renderer(self.view)
        res = r.handle_event({"type": "area_entered", "payload": {"entity_id": "hero", "area_id": "hub_zone", "kind": "zone"}})
        cue = res["cue"]
        self.assertEqual(cue["kind"], "area_entered")
        self.assertEqual(cue["shape"], "rect")
        self.assertEqual(cue["rect"], {"x": 176.0, "y": 96.0, "width": 144.0, "height": 144.0})
        self.assertEqual((cue["x"], cue["y"], cue["radius"], cue["color_key"]), (248.0, 168.0, 72.0, "accent"))
        res2 = r.handle_event({"type": "area_entered", "payload": {"entity_id": "hero", "area_id": "hall_trigger", "kind": "trigger"}})
        self.assertTrue(res2["ok"])
        self.assertIsNone(res2["cue"])

    def test_17_trigger_fired_cue(self):
        r = gm9.create_scene_renderer(self.view)
        res = r.handle_event({"type": "trigger_fired", "payload": {"entity_id": "hero", "area_id": "hall_trigger", "once": True}})
        cue = res["cue"]
        self.assertEqual(cue["kind"], "trigger_fired")
        self.assertEqual(cue["label"], "触发 · 连廊触发区")
        self.assertEqual(cue["rect"], {"x": 340.0, "y": 56.0, "width": 140.0, "height": 100.0})
        self.assertEqual(cue["color_key"], "gold")
        self.assertEqual(cue["target_id"], "hall_trigger")

    def test_18_portal_used_cues(self):
        r = gm9.create_scene_renderer(self.view)
        same = r.handle_event({"type": "portal_used", "payload": {"from_scene": "dungeon_corridor", "portal_id": "to_branch", "entity_id": "hero", "to_scene": "dungeon_corridor", "spawn_id": "start"}})
        self.assertEqual(same["cue"]["kind"], "portal_used")
        self.assertEqual((same["cue"]["x"], same["cue"]["y"]), (64.0, 160.0))
        self.assertEqual(same["cue"]["color_key"], "violet")
        branch = sample_view()
        branch.update({"scene_id": "branch_room", "scene_name": "分支房间", "width": 12, "height": 10, "width_px": 384.0, "height_px": 320.0,
                       "areas": [], "interactables": [], "patrol_routes": [], "entities": []})
        branch["spawn_points"] = [{"id": "entry", "name": "入口", "x": 48.0, "y": 48.0, "tx": 1, "ty": 1}]
        branch["portals"] = [{"id": "back_to_corridor", "name": "返回走廊", "x": 48, "y": 112, "radius": 24, "target_scene": "dungeon_corridor", "target_spawn": "start"}]
        r.set_view_state(branch)
        s = r.handle_event({"type": "portal_used", "payload": {"from_scene": "dungeon_corridor", "portal_id": "to_branch", "entity_id": "hero", "to_scene": "branch_room", "spawn_id": "entry"}})
        cue = s["cue"]
        self.assertEqual((cue["x"], cue["y"], cue["target_id"]), (48.0, 48.0, "entry"))
        self.assertEqual(cue["label"], "传送到达 · 入口")
        # 新场景中 portal_id 不匹配时，直接落到入口出生点；若当前视图仍是旧场景，则标在旧传送门。
        old = r.handle_event({"type": "portal_used", "payload": {"portal_id": "back_to_corridor", "to_scene": "dungeon_corridor", "spawn_id": "start"}})
        self.assertEqual((old["cue"]["x"], old["cue"]["y"], old["cue"]["target_id"]), (48.0, 112.0, "back_to_corridor"))

    def test_19_interact_requested_cue(self):
        r = gm9.create_scene_renderer(self.view)
        res = r.handle_event({"type": "interact_requested", "payload": {"entity_id": "hero", "interactable_id": "clue_1", "kind": "clue"}})
        cue = res["cue"]
        self.assertEqual(cue["kind"], "interact_requested")
        self.assertEqual(cue["label"], "交互 · 线索")
        self.assertEqual((cue["x"], cue["y"], cue["radius"], cue["color_key"]), (400.0, 112.0, 30.0, "green"))
        res2 = r.handle_event({"type": "interact_requested", "payload": {"interactable_id": "missing"}})
        self.assertTrue(res2["ok"])
        self.assertIsNone(res2["cue"])

    def test_20_non_cue_events_and_unknown_events(self):
        r = gm9.create_scene_renderer(self.view)
        for et in ("scene_loaded", "entity_added", "entity_removed", "entity_moved", "area_exited", "scene_reset"):
            payload = {"entity_id": "hero", "from": {"x": 64, "y": 160}, "to": {"x": 70, "y": 160}}
            res = r.handle_event({"type": et, "payload": payload})
            self.assertTrue(res["ok"])
            self.assertIsNone(res["cue"])
        self.assertEqual(r.get_render_state()["cues"], [])
        counts = r.get_event_counts()
        self.assertEqual(counts["entity_moved"], 1)
        self.assertEqual(r.handle_event("bad")["ok"], False)
        self.assertEqual(r.handle_event({"type": "unknown"}), {"ok": False, "reason": "unknown_event_type"})
        self.assertEqual(r.handle_event({"type": "unknown"})["reason"], "unknown_event_type")
        self.assertEqual(r.get_event_counts()["entity_moved"], 1)

    def test_21_tick_invalid(self):
        r = gm9.create_scene_renderer(self.view)
        with self.assertRaises(ValueError):
            r.tick(-0.1)
        with self.assertRaises(TypeError):
            r.tick("0.1")
        with self.assertRaises(ValueError):
            r.tick(float("nan"))
        r.tick(0)  # 0 合法

    def test_22_options_and_set_options(self):
        r = gm9.create_scene_renderer(self.view)
        with self.assertRaises(TypeError):
            gm9.create_scene_renderer(self.view, [])
        with self.assertRaises(ValueError):
            gm9.create_scene_renderer(self.view, {"interpolation_seconds": -1})
        with self.assertRaises(ValueError):
            gm9.create_scene_renderer(self.view, {"cue_ttl_seconds": -0.1})
        s = r.set_options({"show_grid": False, "interpolation_seconds": 0.5})
        self.assertFalse(s["options"]["show_grid"])
        self.assertEqual(s["options"]["interpolation_seconds"], 0.5)
        self.assertEqual(r.options["cue_ttl_seconds"], 0.6)

    def test_23_empty_state_and_reset(self):
        r = gm9.create_scene_renderer()
        s = r.get_render_state()
        self.assertFalse(s["ready"])
        self.assertIsNone(s["scene"])
        self.assertEqual(s["layers"], gm9.LAYER_ORDER)
        self.assertEqual(s["stats"]["entity_count"], 0)
        r2 = gm9.create_scene_renderer(self.view)
        r2.handle_event({"type": "movement_blocked", "payload": {"entity_id": "hero", "to": {"x": 10, "y": 10}}})
        out = r2.reset()
        self.assertFalse(out["ready"])
        self.assertEqual(r2.get_event_counts()["movement_blocked"], 0)
        r2.set_view_state(self.view, {"immediate": True})
        cue = r2.handle_event({"type": "movement_blocked", "payload": {"entity_id": "hero", "to": {"x": 10, "y": 10}}})["cue"]
        self.assertEqual(cue["id"], "cue-1")

    def test_24_demo_run_and_summary(self):
        demo = gm9.demo_run()
        self.assertTrue(demo["ready"])
        self.assertEqual(demo["scene_id"], "dungeon_corridor")
        self.assertEqual(demo["cue_kinds"], ["movement_blocked", "trigger_fired", "interact_requested"])
        self.assertEqual(demo["layer_count"], 8)
        self.assertTrue(demo["depth_enabled"])
        self.assertEqual(demo["depth_layer_count"], 4)
        self.assertEqual(demo["stats"]["active_cue_count"], 3)
        r = gm9.create_scene_renderer(self.view)
        r.handle_event({"type": "trigger_fired", "payload": {"area_id": "hall_trigger"}})
        summ = r.get_summary()
        self.assertEqual(summ["scene_id"], "dungeon_corridor")
        self.assertFalse(summ["depth_enabled"])
        self.assertEqual(summ["active_cue_kinds"], ["trigger_fired"])
        r.configure_depth({"enabled": True})
        self.assertTrue(r.get_summary()["depth_enabled"])
        self.assertEqual(r.get_summary()["depth_layer_count"], 4)

    def test_25_initial_cues_only_for_valid_events(self):
        r = gm9.create_scene_renderer()
        res = r.handle_event({"type": "trigger_fired", "payload": {"area_id": "hall_trigger"}})
        self.assertEqual(res, {"ok": True, "type": "trigger_fired", "cue": None})
        self.assertEqual(r.get_render_state()["cues"], [])
        self.assertEqual(r.get_event_counts()["trigger_fired"], 1)

    def test_26_js_python_demo_shape_consistency(self):
        s = gm9.create_scene_renderer(self.view).get_render_state()
        self.assertEqual(set(s.keys()), {
            "schema", "module_id", "version", "ready", "source", "scene", "grid", "layers",
            "blocked_tiles", "areas", "spawn_points", "portals", "interactables", "patrol_routes",
            "entities", "cues", "depth", "stats", "reserved", "options",
        })
        self.assertEqual(s["source"]["provider"], "scene.view")
        for key in ("blocked_tile_count", "interpolating_entity_count", "active_cue_count", "last_event_type"):
            self.assertIn(key, s["stats"])


    def test_27_depth_default_disabled_compatibility(self):
            r = gm9.create_scene_renderer(self.view)
            s = r.get_render_state()
            self.assertFalse(s["depth"]["enabled"])
            self.assertEqual(s["depth"]["layers"], [])
            self.assertEqual(s["depth"]["occluders"], [])
            self.assertFalse(s["depth"]["occlusion"]["enabled"])
            self.assertEqual(s["depth"]["occlusion"]["draw_order"], [])
            self.assertEqual(s["depth"]["stats"]["layer_count"], 0)
            self.assertEqual(s["stats"]["depth_layer_count"], 0)
            self.assertEqual(s["stats"]["depth_occluder_count"], 0)
            self.assertEqual(s["stats"]["depth_occluded_entity_count"], 0)
            for key in ("layer_id", "draw_z", "occluded_by"):
                self.assertNotIn(key, s["entities"][0])
            r.configure_depth({"enabled": True})
            r.configure_depth({"enabled": False, "layers": "ignored"})
            s2 = r.get_render_state()
            self.assertFalse(s2["depth"]["enabled"])
            self.assertEqual(s2["depth"]["layers"], [])
            self.assertNotIn("layer_id", s2["entities"][0])

    def test_28_depth_default_preset_atmosphere_and_detail(self):
            r = gm9.create_scene_renderer(self.view)
            r.configure_depth({"enabled": True})
            s = r.get_render_state()
            self.assertTrue(s["depth"]["enabled"])
            self.assertEqual(s["depth"]["preset"], "side_scroll")
            self.assertEqual(s["depth"]["entity_layer_id"], "near")
            self.assertEqual(s["depth"]["entity_width"], 24.0)
            self.assertEqual(s["depth"]["entity_height"], 32.0)
            layers = s["depth"]["layers"]
            self.assertEqual([l["id"] for l in layers], ["far", "mid", "near", "foreground"])
            self.assertEqual([l["order"] for l in layers], [0, 1, 2, 3])
            self.assertEqual([l["draw_z_base"] for l in layers], [0.0, 1000.0, 2000.0, 3000.0])
            far, mid, near, fg = layers
            self.assertEqual(far["role"], "far")
            self.assertEqual(far["tint"], "#7fa8d9")
            self.assertEqual(far["tint_alpha"], 0.35)
            self.assertEqual(far["contrast"], 0.55)
            self.assertEqual(far["detail_level"], 0.35)
            self.assertEqual(far["scale"], 0.7)
            self.assertEqual(far["opacity"], 0.85)
            self.assertFalse(far["occludes"])
            self.assertTrue(far["detail_reduced"])
            self.assertTrue(mid["detail_reduced"])
            self.assertFalse(near["detail_reduced"])
            self.assertFalse(fg["detail_reduced"])
            self.assertGreater(far["tint_alpha"], mid["tint_alpha"])
            self.assertGreater(mid["tint_alpha"], near["tint_alpha"])
            self.assertLess(far["contrast"], mid["contrast"])
            self.assertLess(mid["contrast"], near["contrast"])
            self.assertLess(far["scale"], mid["scale"])
            self.assertLess(mid["scale"], near["scale"])
            self.assertLess(near["scale"], fg["scale"])
            self.assertLess(far["detail_level"], mid["detail_level"])
            self.assertLess(mid["detail_level"], near["detail_level"])
            self.assertTrue(fg["occludes"])
            self.assertEqual(s["depth"]["occlusion"]["foreground_layer_ids"], ["foreground"])
            self.assertAlmostEqual(far["screen_width_px"], 512.0 * 0.7)
            self.assertAlmostEqual(fg["screen_width_px"], 512.0 * 1.15)
            self.assertAlmostEqual(far["screen_height_px"], 320.0 * 0.7)
            self.assertEqual(s["depth"]["stats"]["layer_count"], 4)
            self.assertEqual(s["depth"]["stats"]["foreground_layer_count"], 1)
            self.assertEqual(s["stats"]["depth_layer_count"], 4)
            hero = s["entities"][0]
            self.assertEqual(hero["layer_id"], "near")
            self.assertEqual(hero["depth"], 0.75)
            self.assertEqual(hero["draw_z"], 2160.0)
            self.assertEqual(hero["screen_x"], 64.0)
            self.assertEqual(hero["screen_y"], 160.0)
            self.assertEqual(hero["occluded_by"], [])

    def test_29_depth_parallax_camera_offsets(self):
            r = gm9.create_scene_renderer(self.view)
            r.configure_depth({"enabled": True})
            a = r.get_render_state()
            for layer in a["depth"]["layers"]:
                self.assertEqual(layer["offset_x"], 0.0)
                self.assertEqual(layer["offset_y"], 0.0)
            s = r.set_camera({"x": 100, "y": 40})
            layers = s["depth"]["layers"]
            self.assertAlmostEqual(layers[0]["offset_x"], -25.0)
            self.assertAlmostEqual(layers[0]["offset_y"], -6.0)
            self.assertAlmostEqual(layers[1]["offset_x"], -60.0)
            self.assertAlmostEqual(layers[1]["offset_y"], -18.0)
            self.assertAlmostEqual(layers[2]["offset_x"], -100.0)
            self.assertAlmostEqual(layers[2]["offset_y"], -40.0)
            self.assertAlmostEqual(layers[3]["offset_x"], -145.0)
            self.assertAlmostEqual(layers[3]["offset_y"], -46.0)
            self.assertEqual(s["depth"]["camera"], {"x": 100.0, "y": 40.0})
            self.assertEqual(s["entities"][0]["screen_x"], -36.0)
            self.assertAlmostEqual(s["entities"][0]["screen_y"], 120.0)
            self.assertEqual(s["entities"][0]["draw_z"], 2160.0)
            s2 = r.set_camera({"x": 10})
            self.assertEqual(s2["depth"]["camera"], {"x": 10.0, "y": 40.0})
            with self.assertRaises(TypeError):
                r.set_camera([])
            with self.assertRaises((ValueError, TypeError)):
                r.set_camera({"x": float("nan")})

    def test_32_depth_custom_layers_and_validation(self):
            norm = gm9.normalize_depth_config({"layers": [{"id": "a", "depth": 0.2}, {"id": "b", "depth": 0.8}]})
            self.assertTrue(norm["enabled"])
            self.assertEqual([l["role"] for l in norm["layers"]], ["far", "near"])
            self.assertEqual(norm["layers"][0]["name"], "a")
            self.assertAlmostEqual(norm["layers"][0]["parallax_x"], 0.49)
            self.assertAlmostEqual(norm["layers"][0]["scale"], 0.76)
            self.assertEqual(norm["layers"][0]["tint"], "#7fa8d9")
            self.assertAlmostEqual(norm["layers"][0]["tint_alpha"], 0.32)
            self.assertAlmostEqual(norm["layers"][0]["contrast"], 0.64)
            self.assertAlmostEqual(norm["layers"][0]["detail_level"], 0.48)
            self.assertAlmostEqual(norm["layers"][0]["opacity"], 0.84)
            self.assertFalse(norm["layers"][0]["occludes"])
            self.assertFalse(norm["layers"][1]["occludes"])
            self.assertEqual(norm["entity_layer_id"], "b")
            self.assertEqual(norm["camera"], {"x": 0.0, "y": 0.0})
            custom = gm9.normalize_depth_config({"layers": [{
                "id": "bg", "name": "自定义远景", "role": "far", "depth": 0.3, "parallax_x": 0.5,
                "parallax_y": 0.2, "scale": 0.6, "tint": "#112233", "tint_alpha": 0.4,
                "contrast": 0.6, "detail_level": 0.5, "opacity": 0.9, "occludes": False,
            }]})
            self.assertEqual(custom["layers"][0]["tint"], "#112233")
            self.assertEqual(custom["layers"][0]["name"], "自定义远景")
            self.assertEqual(custom["entity_layer_id"], "bg")
            with self.assertRaises(TypeError):
                gm9.normalize_depth_config([])
            bad_cases = [
                {"layers": []},
                {"layers": [{"id": "a"}, {"id": "a"}]},
                {"layers": [{"id": "a", "role": "sky"}]},
                {"layers": [{"id": "a", "depth": 1.2}]},
                {"layers": [{"id": "a", "scale": 0}]},
                {"layers": [{"id": "a", "tint": "blue"}]},
                {"layers": [{"id": "a", "tint_alpha": 1.5}]},
                {"layers": [{"id": "a", "contrast": -1}]},
                {"layers": [{"id": "a", "detail_level": 2}]},
                {"layers": [{"id": "a", "opacity": 2}]},
                {"layers": [{"id": "a"}], "entity_layer_id": "x"},
                {"layers": [{"id": "a"}], "occluders": {}},
                {"layers": [{"id": "a"}], "occluders": [{"id": "o", "y": 0, "width": 1, "height": 1}]},
                {"layers": [{"id": "a"}], "occluders": [{"id": "o", "layer_id": "x", "x": 0, "y": 0, "width": 1, "height": 1}]},
                {"layers": [{"id": "a"}], "occluders": [{"id": "o", "x": 0, "y": 0, "width": -1, "height": 1}]},
                {"layers": [{"id": "a"}], "entity_width": 0},
            ]
            for cfg in bad_cases:
                with self.assertRaises((ValueError, TypeError)):
                    gm9.normalize_depth_config(cfg)
            with self.assertRaises(TypeError):
                gm9.normalize_depth_config({"camera": "bad"})
            r = gm9.create_scene_renderer(self.view)
            r.configure_depth()
            self.assertEqual(len(r.get_render_state()["depth"]["layers"]), 4)

    def test_33_depth_occluder_normalization_and_screen_coords(self):
            r = gm9.create_scene_renderer(self.view)
            r.configure_depth({
                "enabled": True, "camera": {"x": 10, "y": 0},
                "occluders": [
                    {"id": "tree", "name": "前景大树", "layer_id": "foreground", "x": 20, "y": 100, "width": 80, "height": 120},
                    {"id": "rock", "x": 300, "y": 200, "width": 40, "height": 30, "layer_id": "near", "base_y": 230},
                ],
            })
            s = r.get_render_state()
            self.assertEqual(len(s["depth"]["occluders"]), 2)
            tree, rock = s["depth"]["occluders"]
            self.assertEqual(tree["layer_id"], "foreground")
            self.assertEqual(tree["base_y"], 220.0)
            self.assertEqual(tree["layer_order"], 3)
            self.assertEqual(tree["draw_z"], 3220.0)
            self.assertAlmostEqual(tree["screen_x"], 5.5)
            self.assertEqual(tree["screen_y"], 100.0)
            self.assertAlmostEqual(tree["screen_width"], 92.0)
            self.assertAlmostEqual(tree["screen_height"], 138.0)
            self.assertEqual(rock["layer_order"], 2)
            self.assertEqual(rock["draw_z"], 2230.0)
            self.assertEqual(rock["screen_x"], 290.0)
            self.assertEqual(rock["screen_y"], 200.0)
            self.assertEqual(rock["screen_width"], 40.0)
            self.assertEqual(rock["screen_height"], 30.0)
            hero = s["entities"][0]
            self.assertEqual(hero["screen_x"], 54.0)
            self.assertEqual(hero["occluded_by"], ["tree"])
            self.assertEqual(s["depth"]["occlusion"]["occluded_pairs"], [
                {"entity_id": "hero", "occluder_id": "tree", "layer_id": "foreground"},
            ])
            self.assertEqual(s["depth"]["occlusion"]["occluded_entity_ids"], ["hero"])
            self.assertEqual(
                [d["kind"] + ":" + d["id"] for d in s["depth"]["occlusion"]["draw_order"]],
                ["entity:hero", "occluder:rock", "occluder:tree"],
            )
            self.assertEqual(s["depth"]["stats"]["occluder_count"], 2)
            self.assertEqual(s["depth"]["stats"]["occluded_entity_count"], 1)
            self.assertEqual(s["stats"]["depth_occluder_count"], 2)
            self.assertEqual(s["stats"]["depth_occluded_entity_count"], 1)
            defaulted = gm9.normalize_depth_config({
                "enabled": True, "layers": [{"id": "bg"}],
                "occluders": [{"id": "o", "x": 1, "y": 2, "width": 3, "height": 4}],
            })
            self.assertEqual(defaulted["occluders"][0]["layer_id"], "bg")
            self.assertEqual(defaulted["occluders"][0]["base_y"], 6.0)

    def test_34_depth_occlusion_draw_order_and_pairs(self):
            r = gm9.create_scene_renderer(self.view)
            r.configure_depth({
                "enabled": True,
                "layers": [
                    {"id": "near", "role": "near", "depth": 0.6, "parallax_x": 1, "parallax_y": 1, "scale": 1,
                     "tint_alpha": 0, "contrast": 1, "detail_level": 1, "opacity": 1, "occludes": False},
                    {"id": "fg", "role": "foreground", "depth": 1, "parallax_x": 1.2, "parallax_y": 1, "scale": 1,
                     "tint_alpha": 0, "contrast": 1, "detail_level": 1, "opacity": 1, "occludes": True},
                ],
                "occluders": [
                    {"id": "back", "layer_id": "near", "x": 50, "y": 130, "width": 30, "height": 50, "base_y": 150},
                    {"id": "front", "layer_id": "near", "x": 50, "y": 130, "width": 30, "height": 50, "base_y": 170},
                    {"id": "fg_rock", "layer_id": "fg", "x": 50, "y": 150, "width": 20, "height": 20, "base_y": 0},
                ],
            })
            s = r.get_render_state()
            hero = s["entities"][0]
            self.assertEqual(hero["layer_id"], "near")
            self.assertEqual(hero["depth"], 0.6)
            self.assertEqual(hero["draw_z"], 160.0)
            self.assertEqual(hero["occluded_by"], ["front", "fg_rock"])
            self.assertEqual(s["depth"]["occlusion"]["foreground_layer_ids"], ["fg"])
            self.assertEqual(s["depth"]["occlusion"]["occluded_pairs"], [
                {"entity_id": "hero", "occluder_id": "front", "layer_id": "near"},
                {"entity_id": "hero", "occluder_id": "fg_rock", "layer_id": "fg"},
            ])
            self.assertEqual(
                [(d["id"], d["draw_z"]) for d in s["depth"]["occlusion"]["draw_order"]],
                [("back", 150.0), ("hero", 160.0), ("front", 170.0), ("fg_rock", 1000.0)],
            )

    def test_35_depth_snapshot_isolation_and_disable(self):
            cfg = {"enabled": True, "occluders": [{"id": "tree", "layer_id": "foreground", "x": 50, "y": 130, "width": 30, "height": 60}]}
            r = gm9.create_scene_renderer(self.view)
            r.configure_depth(cfg)
            cfg["enabled"] = False
            cfg["occluders"][0]["x"] = 999
            s1 = r.get_render_state()
            self.assertTrue(s1["depth"]["enabled"])
            self.assertEqual(s1["depth"]["occluders"][0]["x"], 50.0)
            self.assertEqual(s1["entities"][0]["occluded_by"], ["tree"])
            s1["depth"]["layers"][0]["parallax_x"] = 99
            s1["entities"][0]["occluded_by"].append("ghost")
            s1["depth"]["occluders"][0]["x"] = -5
            s2 = r.get_render_state()
            self.assertEqual(s2["depth"]["layers"][0]["parallax_x"], 0.25)
            self.assertEqual(s2["entities"][0]["occluded_by"], ["tree"])
            self.assertEqual(s2["depth"]["occluders"][0]["x"], 50.0)
            off = r.configure_depth({"enabled": False})
            self.assertFalse(off["depth"]["enabled"])
            self.assertEqual(off["depth"]["layers"], [])
            self.assertEqual(off["depth"]["occluders"], [])
            self.assertNotIn("layer_id", off["entities"][0])
            self.assertNotIn("occluded_by", off["entities"][0])
            self.assertEqual(off["stats"]["depth_occluded_entity_count"], 0)

    def test_36_depth_empty_state_and_reset(self):
            r = gm9.create_scene_renderer()
            e0 = r.get_render_state()
            self.assertFalse(e0["ready"])
            self.assertFalse(e0["depth"]["enabled"])
            self.assertEqual(e0["depth"]["layers"], [])
            self.assertFalse(e0["depth"]["occlusion"]["enabled"])
            r.configure_depth({"enabled": True})
            e1 = r.get_render_state()
            self.assertFalse(e1["ready"])
            self.assertTrue(e1["depth"]["enabled"])
            self.assertEqual(len(e1["depth"]["layers"]), 4)
            self.assertEqual(e1["depth"]["layers"][0]["screen_width_px"], 0.0)
            self.assertEqual(e1["depth"]["layers"][0]["offset_x"], 0.0)
            self.assertTrue(e1["depth"]["occlusion"]["enabled"])
            self.assertEqual(e1["depth"]["occlusion"]["draw_order"], [])
            self.assertEqual(e1["stats"]["depth_layer_count"], 4)
            self.assertEqual(e1["stats"]["depth_occluder_count"], 0)
            after_reset = r.reset()
            self.assertFalse(after_reset["ready"])
            self.assertTrue(after_reset["depth"]["enabled"])
            self.assertEqual(len(after_reset["depth"]["layers"]), 4)


def _load_gm008():
    p = BASE.parent / "GM008" / "standard" / "python" / "main.py"
    if not p.exists():
        return None
    spec = importlib.util.spec_from_file_location("gm008_main_for_gm009", p)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


class GM009IntegrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.gm8 = _load_gm008()
        if cls.gm8 is None:
            raise unittest.SkipTest("GM008 标准包不在同级目录，跳过联调")

    def test_30_real_scene_view_and_events(self):
        sys8 = self.gm8.create_scene_system()
        sys8.drain_events()
        sys8.register_entity("hero", {"name": "主角", "tags": ["player"]})
        sys8.drain_events()
        r = gm9.create_scene_renderer(sys8.get_view_state(), {"interpolation_seconds": 0.2, "cue_ttl_seconds": 0.6})
        s0 = r.get_render_state()
        self.assertEqual(s0["scene"]["id"], "dungeon_corridor")
        self.assertEqual(s0["entities"][0]["display_x"], 64.0)
        self.assertEqual(s0["blocked_tiles"][0]["tx"], 7)

        # 同场景移动：视图换坐标 -> 插值开始；area_entered(hub_zone) -> 区域 cue
        sys8.move_entity("hero", 180, 160)
        evs = sys8.drain_events()
        s1 = r.set_view_state(sys8.get_view_state())
        for ev in evs:
            r.handle_event(ev)
        hero = s1["entities"][0]
        self.assertTrue(hero["interpolating"])
        self.assertEqual((hero["display_x"], hero["target_x"]), (64.0, 180.0))
        s1b = r.get_render_state()
        self.assertEqual([c["kind"] for c in s1b["cues"]], ["area_entered"])
        # 从 corridor_zone 进入 hub_zone：zone 进入产生 cue
        self.assertTrue(any(c["kind"] == "area_entered" and c["target_id"] == "hub_zone" for c in s1b["cues"]))
        s2 = r.tick(0.1)
        self.assertAlmostEqual(s2["entities"][0]["display_x"], 122.0)
        s3 = r.tick(0.1)
        self.assertFalse(s3["entities"][0]["interpolating"])
        self.assertEqual(s3["entities"][0]["display_x"], 180.0)

        # 撞障碍格：movement_blocked -> danger cue
        sys8.move_entity("hero", 245, 210)
        evs = sys8.drain_events()
        r.set_view_state(sys8.get_view_state())
        blocked_cue = None
        for ev in evs:
            res = r.handle_event(ev)
            if ev["type"] == "movement_blocked":
                blocked_cue = res["cue"]
        self.assertIsNotNone(blocked_cue)
        self.assertEqual(blocked_cue["kind"], "movement_blocked")
        self.assertEqual((blocked_cue["x"], blocked_cue["y"]), (245.0, 210.0))

        # 走进触发区 + 交互：trigger_fired / interact_requested
        sys8.move_entity("hero", 400, 112)
        evs = sys8.drain_events()
        r.set_view_state(sys8.get_view_state())
        r.tick(0.3)
        kinds = []
        for ev in evs:
            res = r.handle_event(ev)
            if res.get("cue"):
                kinds.append(res["cue"]["kind"])
        self.assertIn("trigger_fired", kinds)
        self.assertIn("area_entered", kinds)
        res_it = sys8.request_interact("hero", "clue_1")
        self.assertTrue(res_it.get("ok"))
        evs_it = sys8.drain_events()
        it_cue = None
        for ev in evs_it:
            rr = r.handle_event(ev)
            if ev["type"] == "interact_requested":
                it_cue = rr["cue"]
        self.assertIsNotNone(it_cue)
        self.assertEqual(it_cue["kind"], "interact_requested")
        self.assertEqual(it_cue["target_id"], "clue_1")

        # 传送门跨场景：视图切到 branch_room，portal_used 事件标到新场景入口出生点
        sys8.move_entity("hero", 472, 112)
        sys8.drain_events()
        r.set_view_state(sys8.get_view_state())
        r.tick(0.3)
        sys8.drain_events()
        sys8.use_portal("to_branch", entity_id="hero")
        evs_portal = sys8.drain_events()
        r.set_view_state(sys8.get_view_state())
        portal_cue = None
        for ev in evs_portal:
            rr = r.handle_event(ev)
            if ev["type"] == "portal_used":
                portal_cue = rr["cue"]
        self.assertIsNotNone(portal_cue)
        self.assertEqual(portal_cue["kind"], "portal_used")
        self.assertEqual((portal_cue["x"], portal_cue["y"], portal_cue["target_id"]), (48.0, 48.0, "entry"))
        state_branch = r.get_render_state()
        self.assertEqual(state_branch["scene"]["id"], "branch_room")
        self.assertEqual(state_branch["entities"][0]["display_x"], 48.0)
        self.assertEqual(state_branch["blocked_tiles"][0]["tx"], 5)

    def test_31_two_demo_scenes_render_state(self):
        sys8 = self.gm8.create_scene_system()
        sys8.drain_events()
        sys8.register_entity("hero", {"name": "主角", "tags": ["player"]})
        r = gm9.create_scene_renderer(sys8.get_view_state())
        a = r.get_render_state()
        self.assertEqual((a["scene"]["width"], a["scene"]["height"]), (16, 10))
        sys8.load_scene("branch_room", {"spawn_id": "entry"})
        sys8.register_entity("hero", {"name": "主角", "tags": ["player"]})
        b = r.set_view_state(sys8.get_view_state())
        self.assertEqual(b["scene"]["name"], "分支房间")
        self.assertEqual(len(b["interactables"]), 3)
        self.assertEqual(len(b["grid"]["vertical_lines"]), 11)
        self.assertEqual(b["areas"][1]["style_key"], "trigger")

    def test_37_depth_with_real_gm008_view_keeps_geometry(self):
        sys8 = self.gm8.create_scene_system()
        sys8.drain_events()
        sys8.register_entity("hero", {"name": "主角", "tags": ["player"]})
        r = gm9.create_scene_renderer(sys8.get_view_state())
        r.configure_depth({
            "enabled": True, "camera": {"x": 32, "y": 0},
            "occluders": [{"id": "tree", "name": "前景大树", "layer_id": "foreground", "x": 40, "y": 130, "width": 40, "height": 80}],
        })
        s = r.get_render_state()
        self.assertEqual(s["scene"]["id"], "dungeon_corridor")
        self.assertEqual(s["entities"][0]["display_x"], 64.0)
        self.assertEqual(s["entities"][0]["screen_x"], 32.0)
        self.assertEqual(s["entities"][0]["draw_z"], 2160.0)
        self.assertEqual(s["entities"][0]["occluded_by"], ["tree"])
        self.assertEqual(s["blocked_tiles"][0]["tx"], 7)
        self.assertEqual(s["depth"]["layers"][0]["offset_x"], -8.0)
        self.assertAlmostEqual(s["depth"]["layers"][3]["offset_x"], -46.4)
        r.set_camera({"x": 0, "y": 0})
        self.assertEqual(r.get_render_state()["depth"]["layers"][0]["offset_x"], 0.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
