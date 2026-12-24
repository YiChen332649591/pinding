#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM018 角色美术表现 · Python 核心测试（unittest）"""
import copy
import math
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "standard", "python"))
import main as gm018  # noqa: E402


def base_asset(**kw):
    d = {"id": "sheet", "src": "assets/sheet.png", "width": 64, "height": 32}
    d.update(kw)
    return d


def base_appearance(**kw):
    clips = {
        "idle": {
            "asset_id": "sheet",
            "grid": {"frame_width": 16, "frame_height": 16, "count": 2},
            "fps": 4, "loop_mode": "loop", "priority": 0, "interruptible": True,
            "events": [
                {"frame": 0, "name": "idle_enter"},
                {"frame": 1, "name": "blink", "payload": {"deep": True}},
            ],
        },
        "walk": {
            "asset_id": "sheet",
            "frames": [
                {"x": 0, "y": 0, "width": 16, "height": 16},
                {"x": 16, "y": 0, "width": 16, "height": 16},
            ],
            "fps": 4, "loop_mode": "loop", "priority": 10, "interruptible": True,
        },
        "attack": {
            "asset_id": "sheet",
            "frames": [
                {"x": 0, "y": 0, "width": 16, "height": 16},
                {"x": 16, "y": 0, "width": 16, "height": 16},
                {"x": 32, "y": 0, "width": 16, "height": 16},
            ],
            "fps": 10, "loop_mode": "once_return", "next_state": "idle",
            "priority": 20, "interruptible": False,
            "events": [{"frame": 1, "name": "attack_hit_frame", "payload": {"power": 1}}],
        },
        "hit": {
            "asset_id": "sheet", "single": True, "frame_width": 16, "frame_height": 16,
            "fps": 2, "loop_mode": "once_return", "next_state": "idle",
            "priority": 30, "interruptible": True,
        },
        "dead": {
            "asset_id": "sheet",
            "frames": [
                {"x": 0, "y": 16, "width": 16, "height": 16},
                {"x": 16, "y": 16, "width": 16, "height": 16},
            ],
            "fps": 2, "loop_mode": "once_hold", "priority": 100, "interruptible": False,
        },
    }
    states = {
        "idle": {"clip_id": "idle", "priority": 0, "interruptible": True},
        "walk": {"clip_id": "walk", "priority": 10, "interruptible": True},
        "attack": {"clip_id": "attack", "priority": 20, "interruptible": False},
        "hit": {"clip_id": "hit", "priority": 30, "interruptible": True},
        "dead": {"clip_id": "dead", "priority": 100, "interruptible": False, "loop_mode": "once_hold"},
    }
    d = {
        "id": "hero", "name": "英雄", "kind": "player",
        "draw_size": {"width": 32, "height": 32},
        "clips": clips, "states": states,
    }
    d.update(kw)
    return d


def make_env(config=None):
    art = gm018.create_actor_art(config)
    art.register_asset(base_asset())
    assert art.register_appearance(base_appearance())["ok"]
    return art


class TestGM018Core(unittest.TestCase):
    def test_01_constants_and_defaults(self):
        self.assertEqual(gm018.MODULE_CODE, "GM018")
        self.assertEqual(gm018.MODULE_ID, "generic:actor-art")
        self.assertEqual(gm018.PROVIDES, ["actor.art", "actor.art.view"])
        art = gm018.create_actor_art()
        self.assertEqual(art.config["schema"], "gameplug.actor_art_config/1.0")
        self.assertEqual(art.config["max_events"], 256)
        self.assertEqual(art.config["max_actors"], 1024)
        self.assertEqual(art.config["max_registered"], 512)
        self.assertTrue(art.config["strict_unknown_fields"])
        self.assertEqual(art.get_view()["schema"], "gameplug.actor_art_view/1.0")
        self.assertEqual(art.get_view()["revision"], 0)

    def test_02_invalid_config(self):
        for bad in [{"bad": 1}, {"schema": "x"}, {"max_events": 0}, {"max_actors": True}, {"strict_unknown_fields": 1}]:
            with self.assertRaises(gm018.ActorArtError) as cm:
                gm018.create_actor_art(bad)
            self.assertEqual(cm.exception.code, "invalid_config")
        art = gm018.create_actor_art({"strict_unknown_fields": False, "whatever": 1})
        self.assertFalse(art.config["strict_unknown_fields"])

    def test_03_asset_register_get_list_deepcopy(self):
        art = gm018.create_actor_art()
        res = art.register_asset(base_asset(tags=["角色"]))
        self.assertTrue(res["ok"])
        self.assertEqual(res["asset"]["kind"], "image")
        self.assertEqual(res["revision"], 1)
        art.get_asset("sheet")["width"] = 999
        self.assertEqual(art.get_asset("sheet")["width"], 64)
        art.list_assets()[0]["src"] = "changed"
        self.assertEqual(art.get_asset("sheet")["src"], "assets/sheet.png")
        self.assertIsNone(art.get_asset("missing"))

    def test_04_asset_validation_and_duplicate(self):
        art = gm018.create_actor_art()
        bads = [
            {}, {"id": "a"}, {"id": "a", "src": "s", "kind": "gif"},
            {"id": "a", "src": "s", "width": 0}, {"id": "a", "src": "s", "height": -1},
            {"id": "a", "src": "s", "tags": [1]}, {"id": "a", "src": "s", "meta": {"x": float("nan")}},
            {"id": "a", "src": "s", "unknown": 1},
        ]
        for bad in bads:
            r = art.register_asset(bad)
            self.assertFalse(r["ok"], bad)
            self.assertEqual(r["error"], "invalid_asset", bad)
        self.assertTrue(art.register_asset({"id": "a", "src": "s"})["ok"])
        self.assertEqual(art.register_asset({"id": "a", "src": "s2"})["error"], "duplicate_asset")
        self.assertEqual(art.revision, 1)

    def test_05_asset_optional_dims_and_grid_requirement(self):
        art = gm018.create_actor_art()
        self.assertTrue(art.register_asset({"id": "nodim", "src": "x"})["ok"])
        r = art.register_appearance({
            "id": "app", "clips": {"idle": {"asset_id": "nodim", "grid": {"frame_width": 16, "frame_height": 16}}},
            "states": {"idle": {"clip_id": "idle"}},
        })
        self.assertEqual(r["error"], "invalid_clip")
        r2 = art.register_appearance({
            "id": "app2", "clips": {"idle": {"asset_id": "nodim", "single": True, "frame_width": 16, "frame_height": 16}},
            "states": {"idle": {"clip_id": "idle"}},
        })
        self.assertTrue(r2["ok"])
        self.assertEqual(r2["appearance"]["clips"]["idle"]["frames"][0]["width"], 16.0)

    def test_06_appearance_dict_and_list_forms(self):
        art = make_env()
        app = art.get_appearance("hero")
        self.assertEqual(app["default_state"], "idle")
        self.assertEqual(list(app["clips"].keys()), ["idle", "walk", "attack", "hit", "dead"])
        self.assertEqual(app["fallback"]["shape"], "circle")
        self.assertEqual(app["fallback"]["fill"], "#8a94a6")
        self.assertEqual(app["fallback"]["label"], "")
        # list form + no idle -> first state default
        r = art.register_appearance({
            "id": "list_app", "kind": "enemy",
            "clips": [{"id": "stand", "asset_id": "sheet", "single": True}],
            "states": {"stand": {"clip_id": "stand"}},
        })
        self.assertTrue(r["ok"])
        self.assertEqual(r["appearance"]["default_state"], "stand")
        dup = art.register_appearance({
            "id": "dup", "clips": [
                {"id": "a", "asset_id": "sheet", "single": True},
                {"id": "a", "asset_id": "sheet", "single": True},
            ], "states": {"a": {"clip_id": "a"}},
        })
        self.assertEqual(dup["error"], "duplicate_clip")

    def test_07_clip_validation_and_bounds(self):
        art = gm018.create_actor_art()
        art.register_asset(base_asset())
        cases = [
            {"id": "c", "asset_id": "nope", "single": True},
            {"id": "c", "asset_id": "sheet", "single": True, "frames": [{"width": 1, "height": 1}]},
            {"id": "c", "asset_id": "sheet", "frames": [{"x": 60, "y": 0, "width": 16, "height": 16}]},
            {"id": "c", "asset_id": "sheet", "frames": [{"x": 0, "y": 0, "width": 16, "height": 16, "duration": 0}]},
            {"id": "c", "asset_id": "sheet", "grid": {"frame_width": 16, "frame_height": 16, "count": 99}},
            {"id": "c", "asset_id": "sheet", "grid": {"frame_width": 16, "frame_height": 16, "order": "zigzag"}},
            {"id": "c", "asset_id": "sheet", "frames": [], "fps": 4},
            {"id": "c", "asset_id": "sheet", "frames": [{"x": 0, "y": 0, "width": 16, "height": 16}], "events": [{"frame": 1, "name": "x"}]},
        ]
        expected = ["unknown_asset", "invalid_clip", "frame_out_of_bounds", "invalid_clip",
                    "invalid_clip", "invalid_clip", "invalid_clip", "invalid_clip"]
        for clip, err in zip(cases, expected):
            r = art.register_appearance({"id": "a", "clips": {"c": clip}, "states": {"s": {"clip_id": "c"}}})
            self.assertEqual(r["error"], err, clip)

    def test_08_state_map_validation(self):
        art = gm018.create_actor_art()
        art.register_asset(base_asset())
        good_clip = {"asset_id": "sheet", "single": True}
        bad_maps = [
            ({"s": {"clip_id": "missing"}}, "unknown_clip"),
            ({"s": {"clip_id": "c", "next_state": "nope"}}, "invalid_state_map"),
            ({"s": {"clip_id": "c"}, "dead": {"clip_id": "c", "priority": 50, "interruptible": False, "loop_mode": "once_hold"}}, "invalid_state_map"),
            ({"s": {"clip_id": "c", "priority": 101}}, "invalid_state_map"),
            ({"s": {"clip_id": "c", "interruptible": 1}}, "invalid_state_map"),
        ]
        for states, err in bad_maps:
            r = art.register_appearance({"id": "a" + err, "clips": {"c": good_clip}, "states": states})
            self.assertEqual(r["error"], err, states)
        r = art.register_appearance({
            "id": "bad_default", "clips": {"c": good_clip}, "states": {"s": {"clip_id": "c"}}, "default_state": "missing",
        })
        self.assertEqual(r["error"], "invalid_state_map")

    def test_09_grid_math_row_and_column_major(self):
        art = gm018.create_actor_art()
        art.register_asset({"id": "g", "src": "g.png", "width": 70, "height": 40})
        # margin 2, spacing 2, fw 16, fh 16 -> cols floor((70-4+2)/18)=3, rows floor((40-4+2)/18)=2
        r = art.register_appearance({
            "id": "app", "clips": {
                "row": {"asset_id": "g", "grid": {"frame_width": 16, "frame_height": 16, "margin": 2, "spacing": 2, "count": 4}},
                "col": {"asset_id": "g", "grid": {"frame_width": 16, "frame_height": 16, "margin": 2, "spacing": 2, "columns": 3, "rows": 2, "count": 4, "order": "column_major", "start": 1}},
            }, "states": {"row": {"clip_id": "row"}},
        })
        self.assertTrue(r["ok"])
        row = r["appearance"]["clips"]["row"]["frames"]
        self.assertEqual([(f["x"], f["y"]) for f in row[:4]], [(2.0, 2.0), (20.0, 2.0), (38.0, 2.0), (2.0, 20.0)])
        col = r["appearance"]["clips"]["col"]["frames"]
        # cells 1,2,3,4 column-major with 2 rows: cell1 row1 col0; cell2 row0 col1; cell3 row1 col1; cell4 row0 col2
        self.assertEqual([(f["x"], f["y"]) for f in col], [(2.0, 20.0), (20.0, 2.0), (20.0, 20.0), (38.0, 2.0)])

    def test_10_style_placeholder_fallback_inheritance(self):
        art = make_env()
        r = art.register_appearance(base_appearance(
            id="styled", placeholder={"shape": "rect", "width": 30, "height": 12, "fill": "#123456", "label": "Z"},
        ))
        self.assertTrue(r["ok"])
        self.assertEqual(r["appearance"]["fallback"]["shape"], "rect")
        self.assertEqual(r["appearance"]["fallback"]["fill"], "#123456")
        self.assertEqual(r["appearance"]["fallback"]["label"], "Z")
        r2 = art.register_appearance(base_appearance(
            id="styled2", placeholder={"fill": "#abcdef"},
            fallback={"shape": "circle", "fill": "#000000", "label": "F"},
        ))
        self.assertEqual(r2["appearance"]["fallback"]["fill"], "#000000")
        self.assertEqual(r2["appearance"]["fallback"]["label"], "F")
        for bad in [{"shape": "triangle"}, {"radius": 0}, {"opacity": 1.2}, {"stroke": ""}, {"fill": ""}]:
            r3 = art.register_appearance(base_appearance(id="badstyle", fallback=bad))
            self.assertEqual(r3["error"], "invalid_appearance", bad)

    def test_11_bind_events_order_and_frame0_event(self):
        art = make_env()
        r = art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        self.assertTrue(r["ok"])
        self.assertEqual((r["state"], r["clip_id"]), ("idle", "idle"))
        evs = art.drain_events()
        self.assertEqual([e["type"] for e in evs], ["actor_bound", "state_changed", "clip_started", "frame_event"])
        self.assertEqual(evs[0]["payload"], {"actor_id": "hero", "appearance_id": "hero", "placeholder": False, "rebound": False, "initial_state": "idle"})
        self.assertEqual(evs[1]["payload"]["reason"], "initial")
        self.assertEqual(evs[2]["payload"]["clip_id"], "idle")
        self.assertEqual(evs[3]["payload"]["name"], "idle_enter")
        self.assertEqual(evs[3]["revision"], r["revision"])

    def test_12_placeholder_binding(self):
        art = make_env()
        r = art.bind_actor({"actor_id": "p1", "appearance_id": None})
        self.assertTrue(r["ok"] and r["placeholder"])
        evs = art.drain_events()
        self.assertEqual([e["type"] for e in evs], ["actor_bound"])
        self.assertTrue(evs[0]["payload"]["placeholder"])
        self.assertEqual(art.set_state("p1", "idle")["error"], "unknown_state")
        self.assertEqual(art.play_clip("p1", "idle")["error"], "unknown_clip")
        draw = art.get_draw_list()[0]
        self.assertEqual(draw["fallback_reason"], "placeholder_binding")
        self.assertEqual(draw["fallback"]["label"], "p1")
        self.assertIsNone(draw["state"])
        self.assertIsNone(draw["source_rect"])
        r2 = art.bind_actor({"actor_id": "p2", "appearance_id": None, "placeholder": {"fill": "#ff0000", "label": "E"}})
        self.assertTrue(r2["ok"])
        d2 = [d for d in art.get_draw_list() if d["actor_id"] == "p2"][0]
        self.assertEqual(d2["fallback"]["fill"], "#ff0000")
        self.assertEqual(d2["fallback"]["label"], "E")

    def test_13_bind_errors_and_limits(self):
        art = make_env()
        self.assertEqual(art.bind_actor({"actor_id": "", "appearance_id": "hero"})["error"], "invalid_actor")
        self.assertEqual(art.bind_actor({"actor_id": "x", "appearance_id": "nope"})["error"], "unknown_appearance")
        self.assertEqual(art.bind_actor({"actor_id": "x", "appearance_id": "hero", "initialState": "nope"})["error"], "unknown_state")
        self.assertEqual(art.bind_actor({"actor_id": "x", "appearance_id": "hero", "bad": 1})["error"], "invalid_actor")
        self.assertTrue(art.bind_actor({"actor_id": "x", "appearance_id": "hero", "initialState": "walk"})["ok"])
        self.assertEqual(art.bind_actor({"actor_id": "x", "appearance_id": "hero"})["error"], "duplicate_actor")
        small = make_env({"max_actors": 1})
        self.assertTrue(small.bind_actor({"actor_id": "a", "appearance_id": "hero"})["ok"])
        self.assertEqual(small.bind_actor({"actor_id": "b", "appearance_id": "hero"})["error"], "actor_limit_reached")

    def test_14_unbind_and_rebind(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.drain_events()
        art.set_transform("hero", {"scale": 2, "flip_x": True, "opacity": 0.5})
        r = art.rebind_actor("hero", {"appearance_id": "hero", "initialState": "walk"})
        self.assertTrue(r["ok"] and r["rebound"])
        evs = art.drain_events()
        self.assertEqual([e["type"] for e in evs], ["actor_bound", "state_changed", "clip_started"])
        self.assertEqual(evs[0]["payload"]["rebound"], True)
        self.assertEqual(evs[1]["payload"]["reason"], "rebind")
        self.assertEqual(evs[1]["payload"]["from_state"], "idle")
        cur = art.get_actor("hero")
        self.assertEqual(cur["state"], "walk")
        self.assertEqual(cur["scale"], 1.0)
        self.assertFalse(cur["flip_x"])
        self.assertEqual(cur["opacity"], 1.0)
        self.assertEqual(art.rebind_actor("hero", {"appearance_id": None})["ok"], True)
        self.assertEqual(art.get_actor("hero")["is_placeholder"], True)
        self.assertEqual(art.rebind_actor("missing", {"appearance_id": "hero"})["error"], "unknown_actor")
        art.drain_events()
        u = art.unbind_actor("hero")
        self.assertTrue(u["ok"])
        self.assertIsNone(art.get_actor("hero"))
        self.assertEqual(art.drain_events()[0]["type"], "actor_unbound")
        self.assertEqual(art.unbind_actor("hero")["error"], "unknown_actor")

    def test_15_set_state_priority_and_restart(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.drain_events()
        # idle -> walk (higher) accepted
        self.assertTrue(art.set_state("hero", "walk")["ok"])
        # walk -> attack accepted
        r = art.set_state("hero", "attack")
        self.assertTrue(r["ok"])
        art.drain_events()
        # same state default no-op
        rev_before = art.revision
        noop = art.set_state("hero", "attack")
        self.assertTrue(noop["ok"] and not noop["changed"])
        self.assertEqual(art.revision, rev_before)
        self.assertEqual(len(art.drain_events()), 0)
        # low priority while noninterruptible and not finished -> rejected
        rej = art.set_state("hero", "walk")
        self.assertEqual(rej["error"], "transition_rejected")
        # force accepted
        f = art.set_state("hero", "walk", {"force": True})
        self.assertTrue(f["ok"] and f["forced"])
        evs = art.drain_events()
        self.assertEqual(evs[0]["type"], "state_changed")
        self.assertEqual(evs[0]["payload"]["forced"], True)
        # same state restart
        art.set_state("hero", "attack", {"force": True})
        art.drain_events()
        rr = art.set_state("hero", "attack", {"restart": True, "speed": 2})
        self.assertTrue(rr["ok"] and rr["restart"] and "changed" in rr and rr["changed"])
        evs = art.drain_events()
        self.assertEqual(evs[0]["payload"]["reason"], "restart")
        self.assertEqual(evs[1]["payload"]["restart"], True)
        self.assertEqual(art.get_actor("hero")["speed"], 2.0)

    def test_16_finished_or_interruptible_allows_lower_priority(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.set_state("hero", "walk")
        # walk interruptible True -> idle accepted lower
        self.assertTrue(art.set_state("hero", "idle")["ok"])
        art.set_state("hero", "attack")
        art.tick(1.0)  # attack finishes and auto returns idle
        self.assertEqual(art.get_actor("hero")["state"], "idle")
        # hit is interruptible and priority 30; lower attack from hit after finished? hit once_return -> just test attack->hit accepted
        self.assertTrue(art.set_state("hero", "hit")["ok"])
        # hit auto returns after 1s; tick 0.6 -> finished and auto idle
        art.tick(0.6)
        self.assertEqual(art.get_actor("hero")["state"], "idle")

    def test_17_dead_terminal_and_play_clip_protection(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        self.assertTrue(art.set_state("hero", "dead")["ok"])
        self.assertEqual(art.set_state("hero", "idle")["error"], "actor_dead")
        self.assertEqual(art.set_state("hero", "dead", {"restart": True})["error"], "actor_dead")
        self.assertEqual(art.play_clip("hero", "idle")["error"], "actor_dead")
        self.assertTrue(art.set_state("hero", "dead")["changed"] is False)
        self.assertTrue(art.set_state("hero", "idle", {"force": True})["ok"])
        self.assertEqual(art.get_actor("hero")["state"], "idle")

    def test_18_play_clip_keeps_state_and_frame0_events(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero", "initialState": "walk"})
        art.drain_events()
        r = art.play_clip("hero", "attack", {"stateName": "ignored"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["state"], "walk")
        self.assertEqual(r["clip_id"], "attack")
        evs = art.drain_events()
        self.assertEqual(evs[0]["type"], "clip_started")
        self.assertEqual(evs[0]["payload"]["state"], "walk")
        # unknown clip / invalid options
        self.assertEqual(art.play_clip("hero", "nope")["error"], "unknown_clip")
        self.assertEqual(art.play_clip("hero", "idle", {"bad": 1})["error"], "invalid_option")

    def test_19_tick_frame_boundary_and_large_dt(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})  # idle frames 0.25s each, 2 frames -> loop .5s
        art.drain_events()
        # exact boundary to frame 1
        r = art.tick(0.25)
        self.assertTrue(r["changed"])
        cur = art.get_actor("hero")
        self.assertEqual((cur["frame_index"], cur["frame_elapsed"], cur["loop_count"]), (1, 0.0, 0))
        evs = art.drain_events()
        self.assertEqual([e["payload"]["name"] for e in evs if e["type"] == "frame_event"], ["blink"])
        # loop exact end (0.25 to end of frame1) -> loop_count 1 frame 0
        art.tick(0.25)
        cur = art.get_actor("hero")
        self.assertEqual((cur["frame_index"], cur["frame_elapsed"], cur["loop_count"]), (0, 0.0, 1))
        evs = art.drain_events()
        self.assertEqual([e["type"] for e in evs], ["clip_looped", "frame_event"])
        self.assertEqual(evs[-1]["payload"]["name"], "idle_enter")
        # large dt 1.1s from frame0: crosses two loops (0.5*2=1.0) + 0.1 -> frame0 elapsed 0.1, loop_count 3
        art.tick(1.1)
        cur = art.get_actor("hero")
        self.assertEqual(cur["loop_count"], 3)
        self.assertEqual(cur["frame_index"], 0)
        self.assertAlmostEqual(cur["frame_elapsed"], 0.1, places=9)
        self.assertAlmostEqual(cur["elapsed"], 1.6, places=9)

    def test_20_once_return_auto_return_and_leftover(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.set_state("hero", "attack")  # 3 frames * 0.1 = 0.3s -> idle
        art.drain_events()
        r = art.tick(0.3 + 0.15)  # auto return then 0.15 into idle frame0
        self.assertTrue(r["changed"])
        cur = art.get_actor("hero")
        self.assertEqual(cur["state"], "idle")
        self.assertEqual(cur["clip_id"], "idle")
        self.assertEqual(cur["frame_index"], 0)
        self.assertAlmostEqual(cur["frame_elapsed"], 0.15, places=9)
        evs = art.drain_events()
        types = [e["type"] for e in evs]
        self.assertIn("clip_finished", types)
        i = types.index("clip_finished")
        self.assertEqual(evs[i]["payload"]["next_state"], "idle")
        self.assertEqual(types[i + 1:i + 4], ["state_changed", "clip_started", "frame_event"])
        self.assertEqual(evs[i + 1]["payload"]["reason"], "auto_return")
        self.assertFalse(evs[i + 1]["payload"]["forced"])

    def test_21_once_hold_finishes_and_stops(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.set_state("hero", "dead")
        art.drain_events()
        art.tick(1.0)  # two frames * 0.5
        cur = art.get_actor("hero")
        self.assertTrue(cur["finished"])
        self.assertEqual(cur["state"], "dead")
        self.assertEqual(cur["frame_index"], 1)
        self.assertEqual(cur["frame_elapsed"], 0.5)
        self.assertAlmostEqual(cur["elapsed"], 1.0, places=9)
        evs = art.drain_events()
        self.assertEqual([e["type"] for e in evs], ["clip_finished"])
        self.assertEqual(evs[0]["payload"]["loop_mode"], "once_hold")
        self.assertIsNone(evs[0]["payload"]["next_state"])
        rev = art.revision
        r2 = art.tick(5.0)
        self.assertFalse(r2["changed"])
        self.assertEqual(art.revision, rev)
        self.assertEqual(art.drain_events(), [])

    def test_22_pause_speed_zero_and_dt_zero(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.trigger_flash("hero", {"duration": 0.2})
        art.pause_actor("hero")
        rev = art.revision
        self.assertFalse(art.tick(0.1)["changed"])
        self.assertEqual(art.revision, rev)
        self.assertEqual(art.get_actor("hero")["frame_elapsed"], 0.0)
        self.assertIsNotNone(art.get_actor("hero")["flash"])
        self.assertTrue(art.resume_actor("hero")["changed"])
        self.assertFalse(art.resume_actor("hero")["changed"])
        # speed 0 freezes clip but flash advances
        art.set_speed("hero", 0)
        r = art.tick(0.1)
        self.assertTrue(r["changed"])  # flash elapsed changed
        self.assertEqual(art.get_actor("hero")["frame_elapsed"], 0.0)
        self.assertAlmostEqual(art.get_actor("hero")["flash"]["elapsed"], 0.1, places=9)
        self.assertEqual(art.set_speed("hero", -1)["error"], "invalid_option")
        # dt 0 no-op, still tick_count++
        tc = art.tick_count
        r0 = art.tick(0)
        self.assertTrue(r0["ok"] and not r0["changed"])
        self.assertEqual(art.tick_count, tc + 1)
        self.assertEqual(art.tick(-0.1)["error"], "invalid_dt")
        self.assertEqual(art.tick(float("nan"))["error"], "invalid_dt")

    def test_23_flash_lifecycle_and_draw(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        r = art.trigger_flash("hero", {"color": "#ffffff", "alpha": 0.8, "duration": 0.2})
        self.assertTrue(r["ok"])
        self.assertTrue(r["flash"]["active"])
        art.tick(0.05)
        d = art.get_draw_list()[0]
        self.assertEqual(d["flash"]["color"], "#ffffff")
        self.assertAlmostEqual(d["flash"]["strength"], 0.75, places=9)
        self.assertAlmostEqual(d["flash"]["alpha"], 0.6, places=9)
        art.tick(0.15)  # reaches duration -> cleared
        self.assertIsNone(art.get_actor("hero")["flash"])
        self.assertIsNone(art.get_draw_list()[0]["flash"])
        self.assertFalse(art.clear_flash("hero")["changed"])
        self.assertTrue(art.trigger_flash("hero", {"color": {"r": 255}})["ok"])
        self.assertTrue(art.clear_flash("hero")["changed"])
        for bad in [{"color": ""}, {"color": 123}, {"alpha": 2}, {"alpha": True}, {"duration": 0}, {"bad": 1}]:
            self.assertEqual(art.trigger_flash("hero", bad)["error"], "invalid_option", bad)

    def test_24_transform_and_draw_rect(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        d0 = art.get_draw_list()[0]
        self.assertEqual(d0["source_rect"], {"x": 0.0, "y": 0.0, "width": 16.0, "height": 16.0})
        self.assertEqual(d0["dest_size"], {"width": 32.0, "height": 32.0})
        self.assertEqual(d0["offset"], {"x": -16.0, "y": -16.0})
        self.assertEqual(d0["rotation"], 0.0)
        self.assertTrue(d0["visible"])
        r = art.set_transform("hero", {"scale": 1.5, "flip_x": True, "opacity": 0.5, "tint": {"r": 255, "g": 0, "b": 0}})
        self.assertTrue(r["ok"] and r["changed"])
        d1 = art.get_draw_list()[0]
        self.assertEqual(d1["dest_size"], {"width": 48.0, "height": 48.0})
        self.assertEqual(d1["offset"], {"x": -24.0, "y": -24.0})
        self.assertTrue(d1["flip_x"])
        self.assertEqual(d1["opacity"], 0.5)
        self.assertEqual(d1["tint"], {"r": 255, "g": 0, "b": 0})
        self.assertTrue(d1["visible"])
        art.set_transform("hero", {"opacity": 0})
        self.assertFalse(art.get_draw_list()[0]["visible"])
        # no change
        self.assertFalse(art.set_transform("hero", {"opacity": 0})["changed"])
        # failed validation atomic
        before = art.get_actor("hero")
        rev = art.revision
        for bad in [{"scale": 0}, {"flip_x": 1}, {"opacity": 1.2}, {"tint": [1, 2]}, {"bad": 1}, {"scale": 2, "opacity": -1}]:
            self.assertEqual(art.set_transform("hero", bad)["error"], "invalid_option", bad)
        self.assertEqual(art.get_actor("hero"), before)
        self.assertEqual(art.revision, rev)

    def test_25_fallback_paths(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        # defensive missing asset
        del art._assets["sheet"]
        d = art.get_draw_list()[0]
        self.assertEqual(d["fallback_reason"], "missing_asset")
        self.assertIsNone(d["asset_id"])
        self.assertIsNone(d["source_rect"])
        self.assertEqual(d["fallback"]["shape"], "circle")
        self.assertIsNotNone(d["state"])
        self.assertIsNotNone(d["clip_id"])
        # restore asset, force missing clip / missing state via defensively tampering
        art._assets["sheet"] = {"id": "sheet", "src": "x", "width": 64.0, "height": 32.0, "kind": "image", "tags": [], "meta": {}}
        art._actors["hero"]["clip_id"] = "nope"
        self.assertEqual(art.get_draw_list()[0]["fallback_reason"], "missing_clip")
        art._actors["hero"]["clip_id"] = "idle"
        art._actors["hero"]["state"] = "nope"
        self.assertEqual(art.get_draw_list()[0]["fallback_reason"], "missing_state")

    def test_26_unregister_and_registry_limits(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        self.assertEqual(art.unregister_asset("sheet")["error"], "asset_in_use")
        self.assertEqual(art.unregister_appearance("hero")["error"], "appearance_in_use")
        self.assertEqual(art.unregister_asset("nope")["error"], "unknown_asset")
        self.assertEqual(art.unregister_appearance("nope")["error"], "unknown_appearance")
        art.unbind_actor("hero")
        self.assertTrue(art.unregister_appearance("hero")["ok"])
        self.assertTrue(art.unregister_asset("sheet")["ok"])
        self.assertEqual(art.list_assets(), [])
        small = gm018.create_actor_art({"max_registered": 1})
        self.assertTrue(small.register_asset(base_asset())["ok"])
        self.assertEqual(small.register_asset(base_asset(id="two"))["error"], "registry_limit_reached")

    def test_27_event_queue_drop_and_drain(self):
        art = make_env({"max_events": 2})
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        # bind emits 4 events -> 2 dropped
        self.assertEqual(art.dropped_events, 2)
        self.assertEqual(art.get_event_count(), 2)
        evs = art.drain_events()
        self.assertEqual([e["type"] for e in evs], ["clip_started", "frame_event"])
        self.assertEqual(art.get_event_count(), 0)
        self.assertEqual(art.drain_events(), [])
        self.assertEqual(art.get_summary()["dropped_events"], 2)

    def test_28_summary_and_view(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.bind_actor({"actor_id": "puppet"})
        art.bind_actor({"actor_id": "hero2", "appearance_id": "hero", "initialState": "walk"})
        art.pause_actor("hero2")
        view = art.get_view()
        self.assertEqual(view["schema"], "gameplug.actor_art_view/1.0")
        self.assertEqual(view["module_id"], "generic:actor-art")
        self.assertEqual(len(view["actors"]), 3)
        s = art.get_summary()
        self.assertEqual(s["registered_assets"], 1)
        self.assertEqual(s["registered_appearances"], 1)
        self.assertEqual(s["bound_actors"], 3)
        self.assertEqual(s["placeholder_actors"], 1)
        self.assertEqual(s["paused_actors"], 1)
        self.assertEqual(s["state_counts"], {"idle": 1, "walk": 1})
        art.drain_events()
        # deepcopy isolation of view
        view["actors"][0]["state"] = "mutated"
        self.assertEqual(art.get_actor("hero")["state"], "idle")

    def test_29_reset_runtime_and_reset(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.tick(0.3)
        art.reset_runtime()
        self.assertEqual(art.list_actors(), [])
        self.assertEqual(art.get_asset("sheet")["id"], "sheet")
        self.assertIsNotNone(art.get_appearance("hero"))
        self.assertEqual(art.revision, 0)
        self.assertEqual(art.tick_count, 0)
        art.reset()
        self.assertEqual(art.list_assets(), [])
        self.assertEqual(art.list_appearances(), [])

    def test_30_failure_zero_side_effects(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        rev = art.revision
        tc = art.tick_count
        snap = art.get_actor("hero")
        self.assertEqual(art.tick(-1)["error"], "invalid_dt")
        self.assertEqual(art.tick_actor("nope", 0.1)["error"], "unknown_actor")
        self.assertEqual(art.set_state("hero", "idle", {"speed": -1})["error"], "invalid_option")
        self.assertEqual(art.set_transform("hero", {"scale": -1})["error"], "invalid_option")
        self.assertEqual(art.trigger_flash("hero", {"duration": -1})["error"], "invalid_option")
        self.assertEqual(art.revision, rev)
        self.assertEqual(art.tick_count, tc)
        self.assertEqual(art.get_actor("hero"), snap)

    def test_31_json_compat_rejects_bad_meta_payload_tint(self):
        art = gm018.create_actor_art()
        art.register_asset(base_asset())
        self.assertEqual(art.register_asset(base_asset(id="nan", meta={"x": float("inf")}))["error"], "invalid_asset")
        cyc = {}
        cyc["self"] = cyc
        self.assertEqual(art.register_asset(base_asset(id="cyc", meta=cyc))["error"], "invalid_asset")
        r = art.register_appearance(base_appearance(
            id="badjson",
            clips={"idle": {"asset_id": "sheet", "single": True, "events": [{"frame": 0, "name": "e", "payload": {"x": float("nan")}}]}},
            states={"idle": {"clip_id": "idle"}},
        ))
        self.assertEqual(r["error"], "invalid_clip")
        art.register_appearance(base_appearance())
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        self.assertEqual(art.set_transform("hero", {"tint": {"x": float("nan")}})["error"], "invalid_option")

    def test_32_deep_copy_inputs(self):
        art = gm018.create_actor_art()
        asset = base_asset(meta={"k": [1]})
        art.register_asset(asset)
        asset["meta"]["k"].append(2)
        self.assertEqual(art.get_asset("sheet")["meta"], {"k": [1]})
        app = base_appearance()
        art.register_appearance(app)
        app["clips"]["idle"]["fps"] = 999
        self.assertEqual(art.get_appearance("hero")["clips"]["idle"]["fps"], 4.0)
        got = art.get_appearance("hero")
        got["clips"]["idle"]["fps"] = 123
        self.assertEqual(art.get_appearance("hero")["clips"]["idle"]["fps"], 4.0)
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero"})
        art.set_transform("hero", {"tint": {"a": [1]}})
        tint = {"a": [2]}
        art.set_transform("hero", {"tint": tint})
        tint["a"].append(3)
        self.assertEqual(art.get_actor("hero")["tint"], {"a": [2]})

    def test_33_frame_elapsed_with_custom_duration_and_speed(self):
        art = gm018.create_actor_art()
        art.register_asset(base_asset())
        art.register_appearance({
            "id": "custom", "clips": {
                "c": {"asset_id": "sheet", "frames": [
                    {"x": 0, "y": 0, "width": 16, "height": 16, "duration": 0.4},
                    {"x": 16, "y": 0, "width": 16, "height": 16, "duration": 0.1},
                ], "loop_mode": "loop"},
            }, "states": {"s": {"clip_id": "c"}},
        })
        art.bind_actor({"actor_id": "a", "appearance_id": "custom"})
        art.set_speed("a", 2)
        art.tick(0.1)  # effective 0.2 into 0.4 frame
        cur = art.get_actor("a")
        self.assertEqual(cur["frame_index"], 0)
        self.assertAlmostEqual(cur["frame_elapsed"], 0.2, places=9)
        art.tick(0.1)  # effective 0.2 -> exactly end frame0 -> frame1 elapsed 0
        cur = art.get_actor("a")
        self.assertEqual((cur["frame_index"], cur["frame_elapsed"]), (1, 0.0))

    def test_34_demo_run_and_determinism(self):
        d1 = gm018.demo_run()
        d2 = gm018.demo_run()
        self.assertEqual(d1, d2)
        s = d1["steps"]
        self.assertTrue(s["bind_hero"]["ok"])
        self.assertEqual(s["move_rejected"]["error"], "transition_rejected")
        self.assertTrue(s["dead"]["ok"])
        self.assertEqual(s["dead_leave"]["error"], "actor_dead")
        self.assertEqual(s["play_dead"]["error"], "actor_dead")
        self.assertGreater(len(s["events"]), 8)
        names = [e["payload"].get("name") for e in s["events"] if e["type"] == "frame_event"]
        self.assertIn("attack_hit_frame", names)
        self.assertEqual(s["summary"]["bound_actors"], 2)

    def test_35_clip_without_frame0_event_and_empty_events(self):
        art = gm018.create_actor_art()
        art.register_asset(base_asset())
        art.register_appearance({
            "id": "a", "clips": {"c": {"asset_id": "sheet", "single": True}},
            "states": {"s": {"clip_id": "c"}},
        })
        art.bind_actor({"actor_id": "x", "appearance_id": "a"})
        self.assertEqual([e["type"] for e in art.drain_events()], ["actor_bound", "state_changed", "clip_started"])

    def test_36_tick_actor_only_one(self):
        art = make_env()
        art.bind_actor({"actor_id": "a", "appearance_id": "hero"})
        art.bind_actor({"actor_id": "b", "appearance_id": "hero"})
        art.drain_events()
        r = art.tick_actor("a", 0.25)
        self.assertTrue(r["changed"])
        self.assertEqual(art.get_actor("a")["frame_index"], 1)
        self.assertEqual(art.get_actor("b")["frame_index"], 0)
        self.assertEqual([e["actor_id"] for e in art.drain_events()], ["a"])

    def test_37_walk_loop_and_interruptible(self):
        art = make_env()
        art.bind_actor({"actor_id": "hero", "appearance_id": "hero", "initialState": "walk"})
        self.assertTrue(art.set_state("hero", "idle")["ok"])  # walk interruptible -> lower accepted
        self.assertTrue(art.set_state("hero", "hit")["ok"])
        # hit priority 30 interruptible true; attack lower but hit interruptible -> accepted
        self.assertTrue(art.set_state("hero", "attack")["ok"])
        self.assertEqual(art.get_actor("hero")["state"], "attack")

    def test_38_clip_next_state_validation(self):
        art = gm018.create_actor_art()
        art.register_asset(base_asset())
        r = art.register_appearance({
            "id": "bad", "clips": {"c": {"asset_id": "sheet", "single": True, "loop_mode": "once_return", "next_state": "ghost"}},
            "states": {"s": {"clip_id": "c"}},
        })
        self.assertEqual(r["error"], "invalid_state_map")


if __name__ == "__main__":
    unittest.main(verbosity=2)