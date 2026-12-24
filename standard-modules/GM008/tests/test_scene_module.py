#!/usr/bin/env python3
"""GM008 场景（2D 空间与场景运行时通用模板）Python 标准包单测。

覆盖：契约常量；场景归一化与非法输入；系统创建与事件；可行走查询；实体注册 / 移动 / 移除；
区域进入离开与 trigger once；传送门切换与实体迁移；交互点距离校验；巡逻路线与预留接口；
tick / reset / 订阅 / 深拷贝隔离 / 只读视图；内置 demo。
"""

import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "standard" / "python"))

import main as gm008  # noqa: E402


def base_scene(**overrides):
    d = {
        "id": "test_scene",
        "name": "测试场景",
        "tile_size": 20,
        "width": 10,
        "height": 8,
        "blocked_tiles": [[2, 2]],
        "spawn_points": [{"id": "start", "name": "起点", "x": 20, "y": 20}],
        "portals": [],
        "areas": [],
        "interactables": [],
        "patrol_routes": [],
    }
    d.update(overrides)
    return d


def make_system(scene=None, **opts):
    scene = scene or base_scene()
    options = {"system_id": "test-scene", "scenes": [scene], "start_scene": scene["id"]}
    options.update(opts)
    return gm008.create_scene_system(options)


def event_types(events):
    return [e["type"] for e in events]


class ContractTests(unittest.TestCase):
    def test_constants_and_contract(self):
        self.assertEqual(gm008.SCHEMA, "gameplug.module/2.0")
        self.assertEqual(gm008.MODULE_ID, "generic:scene-core")
        self.assertEqual(gm008.MODULE_CODE, "GM008")
        self.assertEqual(gm008.VERSION, "0.2.0")
        self.assertEqual(gm008.AREA_ZONE_TYPES, ("normal", "pvp", "pve", "build"))
        self.assertEqual(gm008.PROVIDES, ["scene.catalog", "scene.runtime", "scene.view"])
        self.assertEqual(len(gm008.RULES), 10)
        self.assertIn("scene_loaded", gm008.EVENT_TYPES)
        self.assertIn("trigger_fired", gm008.EVENT_TYPES)
        self.assertIn("portal_used", gm008.EVENT_TYPES)
        self.assertIn("interact_requested", gm008.EVENT_TYPES)
        self.assertEqual(gm008.RESERVED_FEATURES["pathfinding"], "reserved")
        self.assertEqual(gm008.RESERVED_FEATURES["line_of_sight"], "reserved")
        self.assertEqual(gm008.RESERVED_FEATURES["third_dimension"], "not_in_scope")

    def test_default_scenes_are_valid_and_portal_spawn_resolved(self):
        norm = gm008.normalize_scene_system()
        self.assertEqual(norm["start_scene"], "dungeon_corridor")
        self.assertEqual([s["id"] for s in norm["scenes"]], ["dungeon_corridor", "branch_room"])
        corridor = norm["scenes"][0]
        self.assertEqual((corridor["width_px"], corridor["height_px"]), (512.0, 320.0))
        self.assertEqual(corridor["portals"][0]["target_spawn"], "entry")
        branch = norm["scenes"][1]
        self.assertEqual(branch["portals"][0]["target_spawn"], "start")
        self.assertEqual(branch["interactables"][0]["kind"], "key")


class NormalizeTests(unittest.TestCase):
    def test_normalize_scene_defaults_and_copy(self):
        raw = base_scene()
        raw["blocked_tiles"] = [[2, 2], [2, 2], [3, 3]]
        sc = gm008.normalize_scene(raw)
        self.assertEqual(sc["tile_size"], 20.0)
        self.assertEqual(sc["blocked_tiles"], [[2, 2], [3, 3]])
        self.assertEqual(sc["spawn_points"][0]["tx"], 1)
        self.assertEqual(sc["spawn_points"][0]["ty"], 1)
        self.assertEqual(gm008.normalize_scene({"id": "mini", "width": 2, "height": 2})["tile_size"], 32.0)
        raw["blocked_tiles"].append([4, 4])
        self.assertEqual(sc["blocked_tiles"], [[2, 2], [3, 3]])

    def test_normalize_scene_rejects_invalid_values(self):
        with self.assertRaises(TypeError):
            gm008.normalize_scene([])
        bad_cases = [
            {"id": ""},
            {"id": "x", "width": 0, "height": 4},
            {"id": "x", "width": 4, "height": 4, "tile_size": 0},
            {"id": "x", "width": 4, "height": 4, "blocked_tiles": [[4, 0]]},
            {"id": "x", "width": 4, "height": 4, "blocked_tiles": [[1]]},
            {"id": "x", "width": 4, "height": 4, "blocked_tiles": [[0, 0]], "spawn_points": [{"id": "s", "x": 0, "y": 0}]},
            {"id": "x", "width": 4, "height": 4, "portals": [{"id": "p", "x": 16, "y": 16, "target_scene": "y", "radius": 0}]},
            {"id": "x", "width": 4, "height": 4, "areas": [{"id": "a", "x": 0, "y": 0, "width": 2, "height": 2, "kind": "boss"}]},
            {"id": "x", "width": 4, "height": 4, "areas": [{"id": "a", "x": 0, "y": 0, "width": 999, "height": 2}]},
            {"id": "x", "width": 4, "height": 4, "interactables": [{"id": "i", "x": 999, "y": 1}]},
            {"id": "x", "width": 4, "height": 4, "patrol_routes": [{"id": "r", "points": []}]},
            {"id": "x", "width": 4, "height": 4, "patrol_routes": [{"id": "r", "points": [[999, 1]]}]},
            {"id": "x", "width": 4, "height": 4, "meta": []},
        ]
        for case in bad_cases:
            with self.subTest(case=case):
                with self.assertRaises((TypeError, ValueError)):
                    gm008.normalize_scene(case)

    def test_normalize_scene_rejects_duplicate_ids(self):
        cases = [
            {"spawn_points": [{"id": "s", "x": 20, "y": 20}, {"id": "s", "x": 20, "y": 20}]},
            {"portals": [
                {"id": "p", "x": 20, "y": 20, "target_scene": "other"},
                {"id": "p", "x": 20, "y": 20, "target_scene": "other"},
            ]},
            {"areas": [
                {"id": "a", "x": 0, "y": 0, "width": 20, "height": 20},
                {"id": "a", "x": 20, "y": 0, "width": 20, "height": 20},
            ]},
            {"interactables": [
                {"id": "i", "x": 20, "y": 20},
                {"id": "i", "x": 40, "y": 20},
            ]},
            {"patrol_routes": [
                {"id": "r", "points": [[0, 0]]},
                {"id": "r", "points": [[20, 20]]},
            ]},
        ]
        for overrides in cases:
            with self.subTest(overrides=overrides):
                with self.assertRaises(ValueError):
                    gm008.normalize_scene(base_scene(**overrides))

    def test_normalize_system_validation(self):
        with self.assertRaises(ValueError):
            gm008.normalize_scene_system({"scenes": [], "start_scene": "a"})
        with self.assertRaises(ValueError):
            gm008.normalize_scene_system({"scenes": [base_scene()], "start_scene": "missing"})
        with self.assertRaises(ValueError):
            gm008.normalize_scene_system({"scenes": [base_scene(), base_scene()]})
        with self.assertRaises(ValueError):
            gm008.normalize_scene_system({"scenes": [base_scene(portals=[
                {"id": "p", "x": 20, "y": 20, "target_scene": "missing"}
            ])]})
        with self.assertRaises(ValueError):
            gm008.normalize_scene_system({"scenes": [base_scene(portals=[
                {"id": "p", "x": 20, "y": 20, "target_scene": "test_scene", "target_spawn": "missing"}
            ])]})
        # target_spawn 省略时自动取目标场景第一个出生点
        target = base_scene(id="target_scene", spawn_points=[{"id": "entry", "x": 20, "y": 20}])
        source = base_scene(portals=[{"id": "p", "x": 20, "y": 20, "target_scene": "target_scene"}])
        norm = gm008.normalize_scene_system({"scenes": [source, target], "start_scene": "test_scene"})
        self.assertEqual(norm["scenes"][0]["portals"][0]["target_spawn"], "entry")


class RuntimeTests(unittest.TestCase):
    def test_creation_events_and_scene_summaries(self):
        system = make_system()
        events = system.drain_events()
        self.assertEqual(event_types(events), ["scene_created", "scene_loaded"])
        self.assertEqual(events[1]["payload"]["scene_id"], "test_scene")
        self.assertIsNone(events[1]["payload"]["previous_scene_id"])
        summaries = system.list_scenes()
        self.assertEqual(len(summaries), 1)
        self.assertEqual(summaries[0]["width_px"], 200.0)
        self.assertEqual(summaries[0]["spawn_count"], 1)
        self.assertEqual(system.active_scene_id, "test_scene")
        d = system.get_scene_def()
        self.assertEqual(d["id"], "test_scene")
        d["blocked_tiles"].append([9, 9])
        self.assertEqual(system.get_blocked_tiles(), [[2, 2]])
        self.assertIsNone(system.get_scene_def("missing"))
        self.assertIsNone(system.get_scene_summary("missing"))

    def test_walkability_and_tile_queries(self):
        system = gm008.create_scene_system()
        system.drain_events()
        self.assertTrue(system.is_walkable(0, 0))
        self.assertFalse(system.is_walkable(-1, 0))
        self.assertFalse(system.is_walkable(512, 0))
        self.assertFalse(system.is_walkable(0, 320))
        self.assertFalse(system.is_walkable(240, 208))  # 默认 blocked_tiles 含 [7,6]
        self.assertFalse(system.is_walkable(250, 210))
        self.assertTrue(system.is_walkable(100, 100))
        self.assertFalse(system.is_walkable("x", 100))
        self.assertEqual(system.get_tile_at(240, 208), {"tx": 7, "ty": 6, "blocked": True})
        self.assertEqual(system.get_tile_at(100, 100), {"tx": 3, "ty": 3, "blocked": False})
        self.assertIsNone(system.get_tile_at(512, 0))
        self.assertIsNone(system.get_tile_at("a", 0))
        blocked = system.get_blocked_tiles()
        blocked.append([0, 0])
        self.assertNotEqual(system.get_blocked_tiles(), blocked)

    def test_register_entity_and_event_order(self):
        system = make_system()
        system.drain_events()
        res = system.register_entity("hero", {"name": "主角", "tags": ["player"]})
        self.assertTrue(res["ok"])
        self.assertEqual(res["entity"]["x"], 20.0)
        self.assertEqual(res["entity"]["y"], 20.0)
        self.assertEqual(res["entity"]["areas"], [])
        self.assertEqual(event_types(system.drain_events()), ["entity_added"])
        self.assertEqual(system.drain_events(), [])
        # duplicate / 非法位置
        self.assertEqual(system.register_entity("hero"), {"ok": False, "reason": "entity_exists"})
        self.assertEqual(system.register_entity("h2", {"x": 20}), {"ok": False, "reason": "invalid_position"})
        self.assertEqual(system.register_entity("h3", {"x": 40, "y": 40}), {"ok": False, "reason": "blocked"})
        self.assertEqual(system.register_entity("h4", {"x": -1, "y": 20}), {"ok": False, "reason": "out_of_bounds"})
        with self.assertRaises(TypeError):
            system.register_entity("h5", {"x": 20, "y": 20, "tags": ["ok", 1]})
        self.assertIsNone(system.get_entity("missing"))
        self.assertEqual(len(system.list_entities()), 1)

    def test_register_without_spawn_points(self):
        system = make_system(scene=base_scene(spawn_points=[]))
        self.assertEqual(system.register_entity("hero"), {"ok": False, "reason": "no_spawn_point"})
        res = system.register_entity("hero", {"x": 20, "y": 20})
        self.assertTrue(res["ok"])
        self.assertIsNone(system.get_spawn_point())
        self.assertIsNone(system.get_spawn_point("missing"))

    def test_register_in_area_emits_area_entered(self):
        scene = base_scene(areas=[
            {"id": "z1", "name": "区", "kind": "zone", "x": 0, "y": 0, "width": 100, "height": 100},
            {"id": "t1", "name": "触发", "kind": "trigger", "once": True, "x": 0, "y": 0, "width": 100, "height": 100},
        ])
        system = make_system(scene=scene)
        system.drain_events()
        res = system.register_entity("hero", {"x": 20, "y": 20})
        self.assertTrue(res["ok"])
        self.assertEqual(res["entity"]["areas"], ["z1", "t1"])
        self.assertEqual(event_types(system.drain_events()),
                         ["entity_added", "area_entered", "area_entered", "trigger_fired"])

    def test_move_entity_blocked_and_area_transitions(self):
        scene = base_scene(areas=[
            {"id": "left", "kind": "zone", "x": 0, "y": 0, "width": 40, "height": 160},
            {"id": "right", "kind": "zone", "x": 60, "y": 0, "width": 100, "height": 160},
        ])
        system = make_system(scene=scene)
        system.register_entity("hero")
        system.drain_events()
        self.assertEqual(system.get_entity_areas("hero"), ["left"])
        system.drain_events()
        res = system.move_entity("hero", 80, 20)
        self.assertTrue(res["ok"])
        self.assertEqual(res["entered_areas"], ["right"])
        self.assertEqual(res["exited_areas"], ["left"])
        self.assertEqual(event_types(system.drain_events()),
                         ["entity_moved", "area_exited", "area_entered"])
        # 被障碍阻挡
        res = system.move_entity("hero", 40, 40)
        self.assertEqual(res, {"ok": False, "reason": "blocked"})
        ev = system.drain_events()
        self.assertEqual(event_types(ev), ["movement_blocked"])
        self.assertEqual(ev[0]["payload"]["reason"], "blocked")
        self.assertEqual(system.get_entity("hero")["x"], 80.0)
        # 越界 / 未知实体
        self.assertEqual(system.move_entity("hero", -1, 20), {"ok": False, "reason": "out_of_bounds"})
        system.drain_events()
        self.assertEqual(system.move_entity("nobody", 20, 20), {"ok": False, "reason": "unknown_entity"})
        # 原地移动不发 entity_moved
        self.assertTrue(system.move_entity("hero", 80, 20)["ok"])
        self.assertEqual(system.drain_events(), [])

    def test_area_queries_and_remove_entity(self):
        system = gm008.create_scene_system()
        system.register_entity("hero")
        system.move_entity("hero", 400, 112)
        system.drain_events()
        self.assertEqual(system.get_entity_areas("hero"), ["hall_zone", "hall_trigger"])
        self.assertEqual([a["id"] for a in system.get_areas_at(400, 112)], ["hall_zone", "hall_trigger"])
        self.assertEqual(system.get_areas_at(0, 0), [])
        self.assertEqual(len(system.get_entities_in_area("hall_zone")), 1)
        self.assertIsNone(system.get_entities_in_area("missing"))
        self.assertEqual(len(system.get_entities_in_rect({"x": 380, "y": 100, "width": 30, "height": 30})), 1)
        self.assertEqual(system.get_entities_in_rect({"x": 0, "y": 0, "width": 10, "height": 10}), [])
        with self.assertRaises(ValueError):
            system.get_entities_in_rect({"x": 0, "y": 0, "width": 0, "height": 10})
        self.assertIsNone(system.get_entity_areas("missing"))
        # remove
        res = system.remove_entity("hero")
        self.assertTrue(res["ok"])
        self.assertEqual(set(res["exited_areas"]), {"hall_zone", "hall_trigger"})
        ev = system.drain_events()
        self.assertEqual(event_types(ev), ["area_exited", "area_exited", "entity_removed"])
        self.assertEqual(system.remove_entity("hero"), {"ok": False, "reason": "unknown_entity"})
        self.assertEqual(system.list_entities(), [])

    def test_trigger_once_fires_only_once_across_reentry(self):
        system = gm008.create_scene_system()
        system.drain_events()
        system.register_entity("hero", {"x": 400, "y": 112})
        ev = system.drain_events()
        self.assertEqual(event_types(ev), ["entity_added", "area_entered", "area_entered", "trigger_fired"])
        view = system.get_view_state()
        trig = next(a for a in view["areas"] if a["id"] == "hall_trigger")
        self.assertTrue(trig["fired"])
        system.move_entity("hero", 200, 150)
        system.drain_events()
        system.move_entity("hero", 400, 112)
        ev = system.drain_events()
        self.assertIn("area_entered", event_types(ev))
        self.assertNotIn("trigger_fired", event_types(ev))
        self.assertEqual(event_types(ev).count("trigger_fired"), 0)

    def test_non_once_trigger_fires_every_entry(self):
        scene = base_scene(areas=[{"id": "t1", "kind": "trigger", "once": False, "x": 40, "y": 20, "width": 40, "height": 40}])
        system = make_system(scene=scene)
        system.register_entity("hero")
        system.drain_events()
        system.move_entity("hero", 50, 30)
        self.assertEqual(event_types(system.drain_events()), ["entity_moved", "area_entered", "trigger_fired"])
        system.move_entity("hero", 20, 20)
        system.drain_events()
        system.move_entity("hero", 50, 30)
        self.assertEqual(event_types(system.drain_events()), ["entity_moved", "area_entered", "trigger_fired"])
        view = system.get_view_state()
        self.assertTrue(view["areas"][0]["fired"])

    def test_portal_range_use_and_scene_switch(self):
        system = gm008.create_scene_system()
        system.register_entity("hero", {"name": "主角", "tags": ["player"]})
        system.drain_events()
        self.assertEqual(system.use_portal("to_branch", "hero"), {"ok": False, "reason": "out_of_range"})
        self.assertEqual(system.use_portal("missing", "hero"), {"ok": False, "reason": "unknown_portal"})
        self.assertEqual(system.use_portal("to_branch", "nobody"), {"ok": False, "reason": "unknown_entity"})
        self.assertEqual(system.get_portals_in_range("hero"), [])
        self.assertIsNone(system.find_nearby_portal("hero"))
        system.move_entity("hero", 472, 112)
        near = system.get_portals_in_range("hero")
        self.assertEqual(len(near), 1)
        self.assertEqual(near[0]["id"], "to_branch")
        self.assertEqual(system.find_nearby_portal("hero")["distance"], 0.0)
        system.drain_events()
        res = system.use_portal("to_branch", "hero")
        self.assertTrue(res["ok"])
        self.assertEqual(res["from_scene"], "dungeon_corridor")
        self.assertEqual(res["to_scene"], "branch_room")
        self.assertEqual(res["spawn_id"], "entry")
        self.assertEqual((res["x"], res["y"]), (48.0, 48.0))
        self.assertEqual(res["entity"]["id"], "hero")
        self.assertEqual(res["entity"]["name"], "主角")
        self.assertEqual(res["entity"]["tags"], ["player"])
        self.assertEqual((res["entity"]["x"], res["entity"]["y"]), (48.0, 48.0))
        self.assertEqual(system.active_scene_id, "branch_room")
        self.assertEqual(event_types(system.drain_events()), ["portal_used", "scene_loaded", "entity_added"])
        self.assertEqual(system.get_view_state()["scene_id"], "branch_room")

    def test_load_scene_clears_entities_and_validates(self):
        system = gm008.create_scene_system()
        system.register_entity("hero")
        system.drain_events()
        self.assertEqual(system.load_scene("missing"), {"ok": False, "reason": "unknown_scene"})
        self.assertEqual(system.load_scene("branch_room", {"spawn_id": "missing"}), {"ok": False, "reason": "unknown_spawn"})
        self.assertEqual(system.list_entities().__len__(), 1)
        res = system.load_scene("branch_room", {"spawn_id": "entry"})
        self.assertTrue(res["ok"])
        self.assertEqual(res["previous_scene_id"], "dungeon_corridor")
        self.assertEqual(res["spawn_id"], "entry")
        self.assertEqual(system.list_entities(), [])
        ev = system.drain_events()
        self.assertEqual(event_types(ev), ["scene_loaded"])
        self.assertEqual(ev[0]["payload"]["previous_scene_id"], "dungeon_corridor")

    def test_interactables_and_range(self):
        system = gm008.create_scene_system()
        system.register_entity("hero")
        self.assertIsNone(system.find_nearby_interactable("hero"))
        self.assertEqual(system.request_interact("hero", "clue_1"), {"ok": False, "reason": "out_of_range"})
        self.assertEqual(system.request_interact("nobody", "clue_1"), {"ok": False, "reason": "unknown_entity"})
        system.move_entity("hero", 400, 112)
        near = system.get_interactables_in_range("hero")
        self.assertEqual(len(near), 1)
        self.assertEqual(near[0]["id"], "clue_1")
        self.assertEqual(near[0]["distance"], 0.0)
        system.drain_events()
        res = system.request_interact("hero", "clue_1")
        self.assertTrue(res["ok"])
        self.assertEqual(res["interactable"]["kind"], "clue")
        self.assertEqual(event_types(system.drain_events()), ["interact_requested"])
        self.assertEqual(system.request_interact("hero", "missing"), {"ok": False, "reason": "unknown_interactable"})
        system.move_entity("hero", 370, 112)  # 距 400,112 为 30 > 24
        self.assertEqual(system.request_interact("hero", "clue_1"), {"ok": False, "reason": "out_of_range"})
        self.assertEqual(system.get_interactables_in_range("missing"), [])

    def test_patrol_routes_and_copy_isolation(self):
        system = gm008.create_scene_system()
        routes = system.list_patrol_routes()
        self.assertEqual([r["id"] for r in routes], ["skeleton_patrol"])
        route = system.get_patrol_route("skeleton_patrol")
        route["points"][0][0] = 9999
        self.assertEqual(system.get_patrol_route("skeleton_patrol")["points"][0], [320.0, 112.0])
        self.assertIsNone(system.get_patrol_route("missing"))
        branch_route = system.get_patrol_route("guard_loop")  # 当前场景没有
        self.assertIsNone(branch_route)
        system.load_scene("branch_room")
        self.assertEqual(system.get_patrol_route("guard_loop")["loop"], True)

    def test_reserved_queries(self):
        system = make_system()
        p = system.find_path(20, 20, 100, 100)
        self.assertEqual(p, {"supported": False, "status": "reserved", "feature": "pathfinding", "reason": "not_implemented"})
        los = system.check_line_of_sight(20, 20, 100, 100)
        self.assertEqual(los["supported"], False)
        self.assertEqual(los["feature"], "line_of_sight")
        with self.assertRaises(TypeError):
            system.find_path("x", 0, 0, 0)
        with self.assertRaises(ValueError):
            system.check_line_of_sight(0, 0, None, 0)

    def test_tick_and_reset(self):
        system = gm008.create_scene_system()
        system.drain_events()
        self.assertEqual(system.tick(0.5)["tick"], 0.5)
        self.assertEqual(system.tick(0.25)["tick"], 0.75)
        with self.assertRaises(ValueError):
            system.tick(-0.1)
        with self.assertRaises(TypeError):
            system.tick("x")
        system.register_entity("hero", {"x": 400, "y": 112})
        system.move_entity("hero", 472, 112)
        system.load_scene("branch_room")
        system.drain_events()
        view = system.reset()
        self.assertEqual(view["tick"], 0.0)
        self.assertEqual(view["scene_id"], "dungeon_corridor")
        self.assertEqual(view["entities"], [])
        self.assertTrue(all(not a["fired"] for a in view["areas"]))
        self.assertEqual(system.active_scene_id, "dungeon_corridor")
        ev = system.drain_events()
        self.assertEqual(event_types(ev), ["scene_reset", "scene_loaded"])

    def test_subscribe_unsubscribe_and_event_copy_isolation(self):
        system = make_system()
        system.drain_events()
        seen = []
        seen_bad = []

        def bad_cb(ev):
            seen_bad.append(ev["type"])
            raise RuntimeError("boom")

        def cb(ev):
            seen.append(ev["type"])
            if ev["type"] == "entity_added":
                ev["payload"]["x"] = 999

        unsub_bad = system.subscribe(bad_cb)
        unsub = system.subscribe(cb)
        system.register_entity("hero")
        self.assertEqual(seen, ["entity_added"])
        self.assertEqual(seen_bad, ["entity_added"])
        queued = system.drain_events()
        self.assertEqual(len(queued), 1)
        self.assertEqual(queued[0]["payload"]["x"], 20.0)  # 回调修改的是副本
        unsub()
        unsub_bad()
        system.register_entity("hero2")
        self.assertEqual(seen, ["entity_added"])
        self.assertEqual(seen_bad, ["entity_added"])
        with self.assertRaises(TypeError):
            system.subscribe("not-callable")

    def test_view_copy_isolation(self):
        system = gm008.create_scene_system()
        system.register_entity("hero", {"x": 400, "y": 112})
        view = system.get_view_state()
        self.assertEqual(view["scene_id"], "dungeon_corridor")
        self.assertEqual(view["reserved"], gm008.RESERVED_FEATURES)
        self.assertEqual([e["id"] for e in view["entities"]], ["hero"])
        self.assertTrue(any(a["id"] == "hall_trigger" and a["fired"] for a in view["areas"]))
        view["blocked_tiles"].append([0, 0])
        view["entities"][0]["x"] = 999
        view["areas"][0]["name"] = "被改"
        fresh = system.get_view_state()
        self.assertEqual(fresh["blocked_tiles"], [[7, 6]])
        self.assertEqual(fresh["entities"][0]["x"], 400.0)
        self.assertEqual(fresh["areas"][0]["name"], "左侧走廊")

    def test_event_queue_is_isolated(self):
        system = make_system()
        ev1 = system.drain_events()
        self.assertEqual(len(ev1), 2)
        self.assertEqual(system.drain_events(), [])
        ev1[0]["payload"]["scenes"].append("hack")
        ev1[1]["payload"]["scene_id"] = "hack"
        system.reset()
        ev2 = system.drain_events()
        self.assertEqual(ev2[0]["type"], "scene_reset")
        self.assertEqual(ev2[1]["payload"]["scene_id"], "test_scene")


class AreaZoneTypeTests(unittest.TestCase):
    def test_zone_type_territory_and_events(self):
        scene = base_scene(areas=[
            {"id": "pvp_zone", "name": "PVP 区", "kind": "zone", "zone_type": "pvp",
             "x": 0, "y": 0, "width": 40, "height": 40},
            {"id": "pve_zone", "name": "PVE 区", "kind": "zone", "zone_type": "pve",
             "x": 40, "y": 0, "width": 40, "height": 40},
            {"id": "build_zone", "name": "建造区", "kind": "zone", "zone_type": "build",
             "territory_id": "territory_1", "x": 80, "y": 0, "width": 100, "height": 100},
            {"id": "normal_zone", "name": "普通区", "kind": "zone",
             "x": 0, "y": 60, "width": 200, "height": 80},
        ])
        norm = gm008.normalize_scene(scene)
        self.assertEqual(norm["areas"][0]["zone_type"], "pvp")
        self.assertEqual(norm["areas"][1]["zone_type"], "pve")
        self.assertEqual(norm["areas"][2]["zone_type"], "build")
        self.assertEqual(norm["areas"][2]["territory_id"], "territory_1")
        self.assertEqual(norm["areas"][3]["zone_type"], "normal")
        self.assertIsNone(norm["areas"][3]["territory_id"])

        system = make_system(scene)
        system.drain_events()
        reg = system.register_entity("hero", {"x": 10, "y": 10})
        self.assertTrue(reg["ok"])
        ev = [e for e in system.drain_events() if e["type"] == "area_entered"]
        self.assertEqual(len(ev), 1)
        self.assertEqual(ev[0]["payload"]["zone_type"], "pvp")
        self.assertIsNone(ev[0]["payload"]["territory_id"])
        self.assertEqual([a["id"] for a in system.get_entity_zones("hero")], ["pvp_zone"])
        self.assertIsNone(system.get_entity_zones("missing"))

        system.move_entity("hero", 50, 10)
        ev = system.drain_events()
        exited = next(e for e in ev if e["type"] == "area_exited")
        entered = next(e for e in ev if e["type"] == "area_entered")
        self.assertEqual(exited["payload"]["zone_type"], "pvp")
        self.assertEqual(entered["payload"]["zone_type"], "pve")
        self.assertEqual(system.get_entity_zones("hero")[0]["id"], "pve_zone")

        system.move_entity("hero", 90, 10)
        entered_build = next(e for e in system.drain_events() if e["type"] == "area_entered")
        self.assertEqual(entered_build["payload"]["zone_type"], "build")
        self.assertEqual(entered_build["payload"]["territory_id"], "territory_1")
        build = next(a for a in system.get_entity_zones("hero") if a["id"] == "build_zone")
        self.assertEqual(build["territory_id"], "territory_1")

    def test_zone_type_invalid_and_empty_values(self):
        bad = base_scene(areas=[
            {"id": "a", "kind": "zone", "zone_type": "boss", "x": 0, "y": 0, "width": 20, "height": 20}
        ])
        with self.assertRaises(ValueError):
            gm008.normalize_scene(bad)
        norm = gm008.normalize_scene(base_scene(areas=[
            {"id": "a", "kind": "zone", "zone_type": "", "territory_id": "", "x": 0, "y": 0, "width": 20, "height": 20}
        ]))
        self.assertEqual(norm["areas"][0]["zone_type"], "normal")
        self.assertIsNone(norm["areas"][0]["territory_id"])


class DemoTest(unittest.TestCase):
    def test_demo_run(self):
        out = gm008.demo_run()
        self.assertTrue(out["ok"])
        self.assertEqual(out["scene_id"], "branch_room")
        self.assertTrue(out["moved"]["ok"])
        self.assertTrue(out["interact"]["ok"])
        self.assertTrue(out["portal"]["ok"])
        self.assertIn("interact_requested", out["events"])
        self.assertIn("portal_used", out["events"])
        self.assertEqual(out["view"]["scene_id"], "branch_room")
        self.assertEqual(out["view"]["entities"][0]["id"], "hero")


if __name__ == "__main__":
    unittest.main(verbosity=2)