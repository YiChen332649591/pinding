# -*- coding: utf-8 -*-
import importlib.util
import json
import math
import unittest
from pathlib import Path

P = Path(__file__).resolve().parents[1] / "standard" / "python" / "main.py"
spec = importlib.util.spec_from_file_location("gm056", P)
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)


def make(with_defaults=True, config=None):
    return gm.create_muzzle_sync(config=config, with_defaults=with_defaults)


class TestMuzzleSync(unittest.TestCase):
    def assertClose(self, a, b, eps=1e-6):
        self.assertTrue(abs(a - b) <= eps, "%r != %r (eps=%r)" % (a, b, eps))

    # 1
    def test_version_and_default_weapons(self):
        self.assertEqual(gm.VERSION, "1.0.0")
        ms = make()
        self.assertEqual(ms.list_weapons(), ["pistol", "rifle", "shotgun", "twin_cannon", "staff"])
        w = ms.get_weapon("pistol")
        self.assertEqual(w["hand"], {"x": 24.0, "y": -8.6})
        self.assertEqual(w["muzzles"], [{"x": 27.0, "y": -5.0, "angle_deg": 0.0}])
        self.assertIsNone(ms.get_weapon("nope"))

    # 2
    def test_register_weapon_validation(self):
        ms = make(with_defaults=False)
        bad = [
            "x", None, {},
            {"id": "  "}, {"id": "w", "hand": "no"}, {"id": "w", "hand": {"x": "a", "y": 0}},
            {"id": "w", "muzzles": []}, {"id": "w", "muzzles": [{"x": 1}]},
            {"id": "w", "muzzles": [{"x": 1, "y": 2}] * 9},
            {"id": "w", "muzzles": [{"x": float("nan"), "y": 0}]},
            {"id": "w", "muzzles": [{"x": 1, "y": float("inf")}]},
            {"id": "w", "pellets": 0}, {"id": "w", "pellets": 65}, {"id": "w", "pellets": 1.5}, {"id": "w", "pellets": True},
            {"id": "w", "spread_deg": -1}, {"id": "w", "spread_deg": 361},
            {"id": "w", "recoil": -0.1}, {"id": "w", "flash_duration": 0}, {"id": "w", "speed": -1},
            {"id": "w", "flip_y_left": "yes"}, {"id": "w", "bullet_radius": -1},
        ]
        for spec in bad:
            r = ms.register_weapon(spec)
            self.assertFalse(r["ok"], "should reject %r" % (spec,))
        self.assertEqual(ms.list_weapons(), [])
        self.assertEqual(ms.events, [])

    # 3
    def test_register_defaults_overwrite_remove(self):
        ms = make(with_defaults=False)
        r = ms.register_weapon({"id": " w "})
        self.assertTrue(r["ok"])
        w = r["weapon"]
        self.assertEqual(w["id"], "w")
        self.assertEqual(w["hand"], {"x": 0.0, "y": 0.0})
        self.assertEqual(w["muzzles"], [{"x": 20.0, "y": 0.0, "angle_deg": 0.0}])
        self.assertTrue(w["flip_y_left"])
        self.assertEqual(w["recoil"], 3.0)
        self.assertEqual(w["flash_duration"], 0.07)
        self.assertEqual(w["pellets"], 1)
        self.assertEqual(w["spread_deg"], 0.0)
        self.assertEqual(w["bullet_radius"], 4.0)
        self.assertEqual(w["speed"], 600.0)
        self.assertEqual(w["name"], "w")
        # 单枪管写法 muzzle:{} 也接受
        r2 = ms.register_weapon({"id": "solo", "muzzle": {"x": 10, "y": -2, "angle_deg": 5}})
        self.assertEqual(r2["weapon"]["muzzles"], [{"x": 10.0, "y": -2.0, "angle_deg": 5.0}])
        r3 = ms.register_weapon({"id": "w", "name": "改版", "recoil": 1})
        self.assertTrue(r3["replaced"])
        self.assertEqual(ms.get_weapon("w")["name"], "改版")
        self.assertEqual(ms.get_weapon("w")["recoil"], 1.0)
        self.assertTrue(ms.remove_weapon("solo")["ok"])
        self.assertFalse(ms.remove_weapon("solo")["ok"])
        ms.set_actor("h", {"x": 0, "y": 0, "weapon_id": "w"})
        self.assertEqual(ms.remove_weapon("w")["reason"], "weapon_in_use")

    # 4
    def test_weapon_copy_isolation(self):
        ms = make()
        w = ms.get_weapon("pistol")
        w["hand"]["x"] = 999
        w["muzzles"][0]["x"] = 999
        self.assertEqual(ms.get_weapon("pistol")["hand"]["x"], 24.0)
        self.assertEqual(ms.get_weapon("pistol")["muzzles"][0]["x"], 27.0)

    # 5
    def test_actor_validation(self):
        ms = make()
        self.assertEqual(ms.set_actor("", {"x": 0, "y": 0, "weapon_id": "pistol"})["reason"], "invalid_actor_id")
        self.assertEqual(ms.set_actor("h", None)["reason"], "invalid_pose")
        self.assertEqual(ms.set_actor("h", {"x": float("nan"), "y": 0, "weapon_id": "pistol"})["reason"], "invalid_position")
        self.assertEqual(ms.set_actor("h", {"x": 0, "y": 0, "facing": 0, "weapon_id": "pistol"})["reason"], "invalid_facing")
        self.assertEqual(ms.set_actor("h", {"x": 0, "y": 0, "weapon_id": "nope"})["reason"], "unknown_weapon")
        self.assertEqual(ms.set_actor("h", {"x": 0, "y": 0, "weapon_id": "pistol", "aim_angle": "x"})["reason"], "invalid_aim_angle")
        self.assertEqual(ms.actors, {})
        r = ms.set_actor("h", {"x": 10, "y": 20, "weapon_id": "pistol"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["actor"]["facing"], 1)
        self.assertIsNone(r["actor"]["aim_angle"])
        self.assertEqual(r["actor"]["x"], 10.0)

    # 6
    def test_hand_mirroring_and_move(self):
        ms = make()
        ms.set_actor("h", {"x": 100, "y": 200, "facing": 1, "weapon_id": "pistol"})
        v = ms.get_view("h")
        self.assertClose(v["hand"]["x"], 124.0)
        self.assertClose(v["hand"]["y"], 191.4)
        ms.set_facing("h", -1)
        v = ms.get_view("h")
        self.assertClose(v["hand"]["x"], 76.0)
        self.assertClose(v["hand"]["y"], 191.4)
        ms.move_actor("h", 0, 0)
        v = ms.get_view("h")
        self.assertClose(v["hand"]["x"], -24.0)
        self.assertClose(v["hand"]["y"], -8.6)
        self.assertFalse(ms.move_actor("nope", 0, 0)["ok"])
        self.assertFalse(ms.move_actor("h", float("inf"), 0)["ok"])

    # 7
    def test_muzzle_right_facing(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        m = ms.muzzle_world("h")
        self.assertTrue(m["ok"])
        self.assertClose(m["primary"]["x"], 51.0)
        self.assertClose(m["primary"]["y"], -13.6)
        self.assertEqual(m["angle_deg"], 0.0)
        self.assertEqual(m["flip_y"], 1)
        self.assertEqual(m["primary"]["barrel"], 0)

    # 8
    def test_muzzle_four_directions_and_flip(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "pistol"})
        # 上 90°
        m = ms.muzzle_world("h", {"angle_deg": 90})
        self.assertClose(m["primary"]["x"], 29.0)
        self.assertClose(m["primary"]["y"], 18.4)
        self.assertEqual(m["flip_y"], 1)
        # 左 180°：朝左翻转，枪口关于手 x 镜像，y 与朝右一致
        m = ms.muzzle_world("h", {"angle_deg": 180})
        self.assertClose(m["primary"]["x"], -3.0)
        self.assertClose(m["primary"]["y"], -13.6)
        self.assertEqual(m["flip_y"], -1)
        # 下 270°
        m = ms.muzzle_world("h", {"angle_deg": 270})
        self.assertClose(m["primary"]["x"], 19.0)
        self.assertClose(m["primary"]["y"], -35.6)
        self.assertEqual(m["flip_y"], 1)

    # 9
    def test_flip_disabled(self):
        ms = make()
        ms.register_weapon({"id": "noflip", "hand": {"x": 24, "y": -8.6}, "muzzles": [{"x": 27, "y": -5}], "flip_y_left": False})
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "noflip"})
        m = ms.muzzle_world("h", {"angle_deg": 180})
        self.assertEqual(m["flip_y"], 1)
        self.assertClose(m["primary"]["x"], -3.0)
        self.assertClose(m["primary"]["y"], -3.6)

    # 10
    def test_multi_barrel_geometry(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "twin_cannon"})
        m = ms.muzzle_world("h")
        self.assertEqual(len(m["muzzles"]), 2)
        self.assertClose(m["muzzles"][0]["x"], 56.0)
        self.assertClose(m["muzzles"][0]["y"], -14.6)
        self.assertClose(m["muzzles"][1]["x"], 56.0)
        self.assertClose(m["muzzles"][1]["y"], -2.6)
        self.assertEqual(m["muzzles"][0]["barrel"], 0)
        self.assertEqual(m["muzzles"][1]["barrel"], 1)
        self.assertEqual(m["primary"], m["muzzles"][0])

    # 11
    def test_set_aim_and_target(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "pistol"})
        r = ms.set_aim("h", target={"x": 100, "y": 0})
        self.assertTrue(r["ok"])
        self.assertClose(r["angle"], 0.0)
        r = ms.set_aim("h", target={"x": 0, "y": 100})
        self.assertClose(r["angle"], math.pi / 2)
        self.assertClose(ms.get_view("h")["angle"], math.pi / 2)
        r = ms.set_aim("h", angle_deg=180)
        self.assertClose(r["angle"], math.pi)
        r = ms.set_aim("h", angle=0.5)
        self.assertClose(r["angle"], 0.5)
        self.assertEqual(ms.set_aim("h")["reason"], "no_angle")
        self.assertEqual(ms.set_aim("nope", angle=0)["reason"], "unknown_actor")
        self.assertEqual(ms.set_aim("h", target={"x": "a", "y": 0})["reason"], "invalid_target")

    # 12
    def test_fire_default_facing_right_and_left(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "pistol"})
        shot = ms.fire("h")
        self.assertTrue(shot["ok"])
        self.assertClose(shot["angle"], 0.0)
        b = shot["bullets"][0]
        self.assertClose(b["x"], 51.0)
        self.assertClose(b["y"], -13.6)
        self.assertEqual(shot["muzzle"]["x"], b["x"])
        self.assertEqual(shot["muzzle"]["y"], b["y"])
        self.assertClose(b["vx"], 620.0)
        self.assertClose(b["vy"], 0.0)
        self.assertFalse(b["clamped"])
        # 朝左默认瞄准 π，手镜像、枪口翻转
        ms.set_facing("h", -1)
        ms.actors["h"]["aim_angle"] = None
        shot = ms.fire("h")
        self.assertClose(shot["angle"], math.pi)
        b = shot["bullets"][0]
        self.assertClose(b["x"], -51.0)
        self.assertClose(b["y"], -13.6)
        self.assertClose(b["vx"], -620.0)
        self.assertClose(b["vy"], 0.0)

    # 13
    def test_fire_turns_weapon_to_target_and_bullet_matches_muzzle(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        shot = ms.fire("h", {"target": {"x": 100, "y": 100}})
        self.assertClose(shot["angle"], math.pi / 4)
        self.assertClose(ms.get_view("h")["angle"], math.pi / 4)
        expected = ms.muzzle_world("h")["primary"]
        b = shot["bullets"][0]
        self.assertClose(b["x"], expected["x"])
        self.assertClose(b["y"], expected["y"])
        self.assertClose(b["angle"], math.pi / 4)
        self.assertClose(b["vx"], 620.0 * math.cos(math.pi / 4))
        self.assertClose(b["vy"], 620.0 * math.sin(math.pi / 4))

    # 14
    def test_fire_turn_false_keeps_aim_but_bullet_from_new_angle_muzzle(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        shot = ms.fire("h", {"angle_deg": 90, "turn": False})
        self.assertClose(shot["angle"], math.pi / 2)
        self.assertClose(ms.get_view("h")["angle"], 0.0)
        expected = ms.muzzle_world("h", {"angle_deg": 90})["primary"]
        b = shot["bullets"][0]
        self.assertClose(b["x"], expected["x"])
        self.assertClose(b["y"], expected["y"])
        self.assertClose(b["x"], 29.0)
        self.assertClose(b["y"], 18.4)

    # 15
    def test_shotgun_pellets_from_same_muzzle(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "shotgun"})
        shot = ms.fire("h", {"angle_deg": 0})
        self.assertEqual(len(shot["bullets"]), 5)
        self.assertEqual(shot["clamped"], 0)
        angles = []
        for i, b in enumerate(shot["bullets"]):
            self.assertEqual(b["index"], i)
            self.assertEqual(b["barrel"], 0)
            self.assertClose(b["x"], 64.0)
            self.assertClose(b["y"], -13.6)
            self.assertEqual(b["muzzle"], {"x": 64.0, "y": -13.6})
            angles.append(b["angle_deg"])
        for got, want in zip(angles, [-8.0, -4.0, 0.0, 4.0, 8.0]):
            self.assertClose(got, want)
        self.assertClose(sum(angles), 0.0)
        b0 = shot["bullets"][0]
        self.assertClose(b0["vx"], 560.0 * math.cos(math.radians(-8)))
        self.assertClose(b0["vy"], 560.0 * math.sin(math.radians(-8)))

    # 16
    def test_pellets_and_spread_overrides(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "pistol"})
        shot = ms.fire("h", {"angle_deg": 0, "pellets": 3, "spread_deg": 0})
        self.assertEqual(len(shot["bullets"]), 3)
        self.assertEqual([round(b["angle_deg"], 6) for b in shot["bullets"]], [0.0, 0.0, 0.0])
        shot = ms.fire("h", {"angle_deg": 0, "pellets": 3, "spread_deg": 20})
        self.assertEqual([b["angle_deg"] for b in shot["bullets"]], [-10.0, 0.0, 10.0])

    # 17
    def test_multi_barrel_fire_alternates(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "twin_cannon"})
        shot = ms.fire("h", {"angle_deg": 0})
        self.assertEqual(len(shot["bullets"]), 2)
        b0, b1 = shot["bullets"]
        self.assertEqual(b0["barrel"], 0)
        self.assertEqual(b1["barrel"], 1)
        self.assertClose(b0["x"], 56.0)
        self.assertClose(b0["y"], -14.6)
        self.assertClose(b1["x"], 56.0)
        self.assertClose(b1["y"], -2.6)
        shot3 = ms.fire("h", {"angle_deg": 0, "pellets": 3})
        self.assertEqual([b["barrel"] for b in shot3["bullets"]], [0, 1, 0])
        self.assertEqual(shot3["muzzle"], {"x": 56.0, "y": -14.6})

    # 18
    def test_near_target_clamp(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        # 远目标：不截，子弹在枪口
        shot = ms.fire("h", {"target": {"x": 200, "y": 0, "radius": 20}})
        b = shot["bullets"][0]
        self.assertFalse(b["clamped"])
        self.assertClose(b["x"], 51.0)
        self.assertClose(b["y"], -13.6)
        # 贴脸目标：枪口越过目标边缘 → 截到目标身前
        shot = ms.fire("h", {"target": {"x": 60, "y": 0, "radius": 20}})
        b = shot["bullets"][0]
        self.assertTrue(b["clamped"])
        self.assertClose(b["x"], 36.0)
        self.assertClose(b["y"], 0.0)
        self.assertClose(math.hypot(b["x"] - 60, b["y"]), 24.0)
        self.assertEqual(b["muzzle"], {"x": 51.0, "y": -13.6})
        self.assertEqual(shot["clamped"], 1)
        # 自定义 clearance
        shot = ms.fire("h", {"target": {"x": 60, "y": 0, "radius": 20}, "clearance": 0})
        self.assertClose(shot["bullets"][0]["x"], 40.0)
        # 关掉截取
        shot = ms.fire("h", {"target": {"x": 60, "y": 0, "radius": 20}, "near_clamp": False})
        self.assertFalse(shot["bullets"][0]["clamped"])
        self.assertClose(shot["bullets"][0]["x"], 51.0)

    # 19
    def test_near_target_clamp_diagonal_and_shotgun(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "weapon_id": "shotgun"})
        shot = ms.fire("h", {"target": {"x": 30, "y": 30, "radius": 10}})
        limit = math.hypot(30, 30) - 10 - 4
        self.assertEqual(shot["clamped"], 5)
        for b in shot["bullets"]:
            self.assertTrue(b["clamped"])
            self.assertClose(math.hypot(b["x"], b["y"]), limit)
            self.assertGreaterEqual(math.hypot(b["x"] - 30, b["y"] - 30), 14.0 - 1e-6)

    # 20
    def test_clamp_at_zero_and_overlap(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        shot = ms.fire("h", {"target": {"x": 10, "y": 0, "radius": 20}})
        b = shot["bullets"][0]
        self.assertTrue(b["clamped"])
        self.assertClose(b["x"], 0.0)
        self.assertClose(b["y"], 0.0)

    # 21
    def test_recoil_flash_and_tick(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        v0 = ms.get_view("h")
        self.assertIsNone(v0["flash"])
        self.assertEqual(v0["recoil_px"], 0.0)
        self.assertClose(v0["muzzle"]["x"], 51.0)
        shot = ms.fire("h")
        self.assertClose(shot["bullets"][0]["x"], v0["muzzle"]["x"])
        self.assertClose(shot["bullets"][0]["y"], v0["muzzle"]["y"])
        v = ms.get_view("h")
        self.assertTrue(v["flash"]["active"])
        self.assertClose(v["flash"]["t"], 0.07)
        self.assertClose(v["flash"]["alpha"], 1.0)
        self.assertClose(v["recoil_px"], 3.0)
        self.assertClose(v["muzzle"]["x"], 48.0)          # 后坐把画出来的枪口往回拉 3px
        self.assertClose(v["muzzle"]["y"], -13.6)
        self.assertClose(v["rest_muzzle"]["x"], 51.0)
        r = ms.tick(0.035)
        self.assertTrue(r["ok"])
        v = ms.get_view("h")
        self.assertClose(v["recoil_px"], 1.5)
        self.assertClose(v["muzzle"]["x"], 49.5)
        self.assertClose(v["flash"]["alpha"], 0.5)
        r = ms.tick(0.05)
        self.assertEqual(r["ended"], ["h"])
        v = ms.get_view("h")
        self.assertIsNone(v["flash"])
        self.assertEqual(v["recoil_px"], 0.0)
        self.assertClose(v["muzzle"]["x"], 51.0)
        self.assertClose(v["muzzle"]["y"], -13.6)
        self.assertEqual(ms.stats["flashes_started"], 1)

    # 22
    def test_equip_swaps_weapon_and_clears_flash(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        ms.fire("h")
        r = ms.equip("h", "rifle")
        self.assertTrue(r["ok"])
        v = ms.get_view("h")
        self.assertIsNone(v["flash"])
        self.assertEqual(v["weapon_id"], "rifle")
        self.assertClose(v["muzzle"]["x"], 68.0)   # 24 + 44
        self.assertClose(v["muzzle"]["y"], -12.6)  # -8.6 - 4
        self.assertEqual(ms.equip("h", "nope")["reason"], "unknown_weapon")
        self.assertEqual(ms.equip("nope", "rifle")["reason"], "unknown_actor")

    # 23
    def test_tick_invalid(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "weapon_id": "pistol"})
        for bad in (-0.1, float("nan"), float("inf"), "x", None):
            r = ms.tick(bad)
            self.assertFalse(r["ok"], "dt=%r" % (bad,))
        self.assertEqual(ms.stats["ticks"], 0)
        self.assertTrue(ms.tick(0)["ok"])
        self.assertEqual(ms.stats["ticks"], 1)

    # 24
    def test_beam_origin_is_muzzle(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "staff"})
        bm = ms.beam("h", {"range": 300})
        self.assertTrue(bm["ok"])
        m = ms.muzzle_world("h")["primary"]
        self.assertClose(bm["origin"]["x"], m["x"])
        self.assertClose(bm["origin"]["y"], m["y"])
        self.assertClose(bm["origin"]["x"], 66.0)   # 24 + 42
        self.assertClose(bm["origin"]["y"], -11.6)  # -8.6 - 3
        self.assertClose(bm["end"]["x"], 366.0)
        self.assertClose(bm["end"]["y"], -11.6)
        self.assertIsNone(ms.get_view("h")["flash"])
        shot = ms.fire("h", {"angle_deg": 0})
        self.assertClose(shot["bullets"][0]["x"], bm["origin"]["x"])
        self.assertClose(shot["bullets"][0]["y"], bm["origin"]["y"])
        # 转向目标后光束起点仍是新角度下的枪口
        bm2 = ms.beam("h", {"range": 100, "target": {"x": 0, "y": 100}})
        exp = ms.muzzle_world("h")["primary"]
        self.assertClose(bm2["origin"]["x"], exp["x"])
        self.assertClose(bm2["origin"]["y"], exp["y"])
        self.assertClose(bm2["origin"]["x"], 27.0)
        self.assertClose(bm2["origin"]["y"], 33.4)
        self.assertClose(bm2["end"]["y"], 133.4)
        for bad in ({}, {"range": 0}, {"range": -5}, {"range": "x"}):
            self.assertEqual(ms.beam("h", bad)["reason"], "invalid_range")

    # 25
    def test_failures_have_zero_side_effects(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        before = json.dumps(ms.snapshot(), sort_keys=True)
        n_events = len(ms.events)
        cases = [
            ms.fire("nope"), ms.fire("h", {"target": "x"}), ms.fire("h", {"target": {"x": "a", "y": 0}}),
            ms.fire("h", {"target": {"x": 1, "y": 0, "radius": -1}}),
            ms.fire("h", {"near_clamp": "yes"}), ms.fire("h", {"clearance": -1}),
            ms.fire("h", {"pellets": 0}), ms.fire("h", {"spread_deg": 400}), ms.fire("h", {"speed": -1}),
            ms.fire("h", {"turn": 1}), ms.fire("h", {"angle": float("nan")}),
            ms.muzzle_world("h", {"recoil_px": -1}), ms.muzzle_world("nope"),
            ms.set_actor("h", {"x": 0, "y": 0, "weapon_id": "nope"}),
        ]
        for r in cases:
            self.assertFalse(r["ok"])
        self.assertEqual(json.dumps(ms.snapshot(), sort_keys=True), before)
        self.assertEqual(len(ms.events), n_events)

    # 26
    def test_events_sequence_and_drain(self):
        ms = make(with_defaults=False)
        ms.register_weapon({"id": "gun", "muzzles": [{"x": 10, "y": 0}]})
        ms.set_actor("h", {"x": 0, "y": 0, "weapon_id": "gun"})
        ms.set_aim("h", angle_deg=0)
        ms.fire("h")
        ms.tick(1)
        evs = ms.drain_events()
        self.assertEqual([e["type"] for e in evs], ["weapon_registered", "actor_set", "aim_changed", "flash_started", "fire", "flash_ended"])
        self.assertEqual([e["seq"] for e in evs], [1, 2, 3, 4, 5, 6])
        self.assertEqual(ms.drain_events(), [])
        ms.fire("h")
        self.assertEqual(ms.events[0]["seq"], 1)

    # 27
    def test_multiple_actors_independent(self):
        ms = make()
        ms.set_actor("a", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        ms.set_actor("b", {"x": 100, "y": 50, "facing": -1, "aim_angle": math.pi, "weapon_id": "rifle"})
        sa = ms.fire("a")
        vb = ms.get_view("b")
        self.assertIsNone(vb["flash"])
        self.assertClose(vb["muzzle"]["x"], 100 - 24 - 44)
        self.assertClose(vb["muzzle"]["y"], 50 - 8.6 - 4)
        self.assertClose(sa["bullets"][0]["x"], 51.0)
        sb = ms.fire("b")
        self.assertClose(sb["bullets"][0]["x"], 32.0)
        self.assertClose(sb["bullets"][0]["y"], 37.4)
        va = ms.get_view("a")
        self.assertEqual(va["weapon_id"], "pistol")
        self.assertClose(va["muzzle"]["x"], 48.0)  # a 自己仍处于后坐中

    # 28
    def test_snapshot_json_and_reset(self):
        ms = make()
        ms.set_actor("h", {"x": 1, "y": 2, "weapon_id": "pistol"})
        ms.fire("h", {"angle_deg": 10})
        snap = ms.snapshot()
        text = json.dumps(snap, ensure_ascii=False)
        self.assertTrue(len(text) > 50)
        self.assertEqual(snap["version"], "1.0.0")
        self.assertEqual(snap["stats"]["fires"], 1)
        self.assertEqual(snap["stats"]["bullets"], 1)
        self.assertIn("h", snap["actors"])
        ms.reset()
        self.assertEqual(ms.weapons, {})
        self.assertEqual(ms.actors, {})
        self.assertEqual(ms.stats["fires"], 0)
        self.assertEqual(ms.events, [])

    # 29
    def test_move_actor_updates_muzzle(self):
        ms = make()
        ms.set_actor("h", {"x": 0, "y": 0, "facing": 1, "aim_angle": 0, "weapon_id": "pistol"})
        self.assertClose(ms.muzzle_world("h")["primary"]["x"], 51.0)
        ms.move_actor("h", 100, 50)
        m = ms.muzzle_world("h")["primary"]
        self.assertClose(m["x"], 151.0)
        self.assertClose(m["y"], 36.4)
        v = ms.get_view("h")
        self.assertClose(v["hand"]["x"], 124.0)
        self.assertClose(v["hand"]["y"], 41.4)

    # 30
    def test_deterministic(self):
        def run_once():
            ms = make()
            ms.set_actor("h", {"x": 13, "y": -7, "facing": 1, "weapon_id": "shotgun"})
            ms.fire("h", {"target": {"x": 70, "y": 30, "radius": 18}})
            ms.tick(0.02)
            return json.dumps(ms.snapshot(), sort_keys=True), json.dumps(ms.drain_events(), sort_keys=True)
        self.assertEqual(run_once(), run_once())


if __name__ == "__main__":
    unittest.main()