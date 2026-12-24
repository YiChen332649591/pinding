#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM022 攻击判定 Python 核心单元测试（纯标准库 unittest）。"""
import copy
import json
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "standard", "python"))
import main as gm  # noqa: E402


def make_def(did="d1", shape=None, **kw):
    d = {
        "id": did,
        "name": did,
        "shape": shape or {"type": "circle", "radius": 10},
        "offset": {"x": 0, "y": 0},
        "motion": {"mode": "attached"},
        "lifetime_seconds": None,
        "max_distance": None,
        "faction": "all",
        "exclude_source": False,
        "max_hits_per_target": 1,
        "rehit_interval": None,
        "max_targets": None,
        "stop_on_first_hit": False,
        "payload": {},
        "tags": ["test"],
        "meta": {},
    }
    d.update(kw)
    return d


def target(tid="c", x=0.0, y=0.0, hurtboxes=None, **kw):
    t = {"id": tid, "team": "enemy", "x": x, "y": y}
    if hurtboxes is not None:
        t["hurtboxes"] = hurtboxes
    t.update(kw)
    return t


def start(sys_, def_id, x=0.0, y=0.0, direction=0.0, **kw):
    init = {
        "def_id": def_id,
        "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
        "position": {"x": x, "y": y},
        "direction_deg": direction,
    }
    init.update(kw)
    return sys_.start_attack(init)


class GM022CoreTests(unittest.TestCase):
    def setUp(self):
        self.sys = gm.create_attack_hit_system()
        self.sys.register_attack_def(make_def("d1", {"type": "circle", "radius": 10}))

    # 1
    def test_constants_and_default_config(self):
        self.assertEqual(gm.MODULE_CODE, "GM022")
        self.assertEqual(gm.MODULE_ID, "generic:attack-hit")
        self.assertEqual(gm.PROVIDES, ["combat.hit", "combat.hit.view"])
        self.assertEqual(gm.REQUIRES, [])
        self.assertEqual(gm.CONFIG_SCHEMA, "gameplug.attack_hit_config/1.0")
        self.assertEqual(gm.VIEW_SCHEMA, "gameplug.attack_hit_view/1.0")
        self.assertEqual(gm.create_attack_hit_system().config["max_attacks"], 256)
        self.assertEqual(gm.create_attack_hit_system().config["default_hurtbox_radius"], 14.0)

    # 2
    def test_config_invalid_matrix(self):
        cases = [[], "x", {"schema": "bad"}, {"max_attack_defs": 0}, {"max_attacks": -1},
                 {"max_events": 0}, {"default_hurtbox_radius": 0}, {"strict_unknown_fields": 1},
                 {"unknown": 1}]
        for cfg in cases:
            with self.assertRaises(gm.AttackHitError) as ctx:
                gm.create_attack_hit_system(cfg)
            self.assertEqual(ctx.exception.code, "invalid_config", cfg)
        strict_ok = gm.create_attack_hit_system({"strict_unknown_fields": False, "unknown": 1})
        self.assertFalse(strict_ok.config["strict_unknown_fields"])

    # 3
    def test_config_limits(self):
        s = gm.create_attack_hit_system({"max_attack_defs": 1, "max_attacks": 1, "max_events": 2})
        self.assertTrue(s.register_attack_def(make_def("a"))["ok"])
        self.assertEqual(s.register_attack_def(make_def("b"))["error"], "attack_def_limit_reached")
        self.assertTrue(start(s, "a")["ok"])
        self.assertEqual(start(s, "a")["error"], "attack_limit_reached")
        # 失败不消耗自动 ID：结束后下一次仍是 atk_2
        s.end_attack("atk_1")
        self.assertEqual(start(s, "a")["attack"]["attack_id"], "atk_2")
        s2 = gm.create_attack_hit_system({"max_events": 2})
        s2.register_attack_def(make_def("a"))
        start(s2, "a")
        start(s2, "a")
        s2.tick(0.1, [target("c", 0, 0)])
        self.assertEqual(s2.get_summary()["pending_events"], 2)
        self.assertGreaterEqual(s2.get_summary()["dropped_events"], 1)
        # strict_unknown_fields=false 时定义里的未知字段被忽略
        s3 = gm.create_attack_hit_system({"strict_unknown_fields": False})
        r3 = s3.register_attack_def(dict(make_def("loose"), extra_field=1))
        self.assertTrue(r3["ok"])
        self.assertNotIn("extra_field", r3["def"])

    # 4
    def test_default_templates(self):
        defs = gm.create_default_attack_defs()
        self.assertEqual([d["id"] for d in defs], [
            "melee_slash_sector", "melee_thrust_capsule", "aoe_circle", "aoe_rect",
            "arrow_linear", "piercing_bolt", "whirlwind_multi"])
        by = {d["id"]: d for d in defs}
        self.assertEqual(by["melee_slash_sector"]["shape"], {"type": "sector", "radius": 48.0, "angle_deg": 120.0})
        self.assertEqual(by["melee_slash_sector"]["offset"], {"x": 4.0, "y": 0.0})
        self.assertEqual(by["arrow_linear"]["motion"], {"mode": "linear", "speed": 420.0})
        self.assertEqual(by["arrow_linear"]["max_distance"], 360.0)
        self.assertTrue(by["arrow_linear"]["stop_on_first_hit"])
        self.assertEqual(by["piercing_bolt"]["max_targets"], 4)
        self.assertEqual(by["whirlwind_multi"]["max_hits_per_target"], 4)
        self.assertEqual(by["whirlwind_multi"]["rehit_interval"], 0.25)
        for d in defs:
            self.assertTrue(self.sys.register_attack_def(d)["ok"])

    # 5
    def test_default_template_options(self):
        only = gm.create_default_attack_defs({"only": ["arrow_linear", "aoe_circle"]})
        self.assertEqual([d["id"] for d in only], ["aoe_circle", "arrow_linear"])
        exc = gm.create_default_attack_defs({"exclude": ["aoe_rect", "whirlwind_multi"]})
        self.assertEqual(len(exc), 5)
        ov = gm.create_default_attack_defs({"overrides": {"aoe_circle": {"shape": {"type": "circle", "radius": 30}}}})
        self.assertEqual({d["id"]: d for d in ov}["aoe_circle"]["shape"]["radius"], 30.0)
        extra = make_def("custom_extra")
        ex = gm.create_default_attack_defs({"extra": [extra]})
        self.assertEqual(ex[-1]["id"], "custom_extra")
        # 纯函数，不自动注册
        self.assertEqual(self.sys.get_summary()["attack_defs"], 1)

    # 6
    def test_default_template_options_invalid(self):
        bad = ["x", {"unknown": 1}, {"only": "aoe_circle"}, {"only": ["nope"]},
               {"exclude": [1]}, {"overrides": []}, {"overrides": {"nope": {}}},
               {"extra": [{"id": "bad"}]}]
        for opt in bad:
            with self.assertRaises(gm.AttackHitError) as ctx:
                gm.create_default_attack_defs(opt)
            self.assertEqual(ctx.exception.code, "invalid_argument", opt)

    # 7
    def test_attack_def_validation_matrix(self):
        base = make_def("v1")
        self.assertTrue(self.sys.register_attack_def(base)["ok"])
        bads = [
            {"id": ""}, {"shape": {"type": "triangle"}}, {"shape": {"type": "circle", "radius": 0}},
            {"shape": {"type": "rect", "width": 10, "height": 0}},
            {"shape": {"type": "sector", "radius": 10, "angle_deg": 0}},
            {"shape": {"type": "sector", "radius": 10, "angle_deg": 361}},
            {"shape": {"type": "capsule", "length": 0, "radius": 2}},
            {"offset": {"x": 1e999}}, {"motion": {"mode": "homing"}},
            {"motion": {"mode": "linear", "speed": 0}},
            {"lifetime_seconds": 0}, {"max_distance": 100},
            {"motion": {"mode": "linear", "speed": 10}, "max_distance": -1},
            {"faction": "neutrals"}, {"exclude_source": 1}, {"max_hits_per_target": 0},
            {"max_hits_per_target": 2}, {"max_hits_per_target": 2, "rehit_interval": 0},
            {"max_hits_per_target": 1, "rehit_interval": 0.2},
            {"max_targets": 0}, {"stop_on_first_hit": 1},
            {"max_hits_per_target": 2, "rehit_interval": 0.2, "stop_on_first_hit": True},
            {"payload": []}, {"tags": [1]}, {"meta": []}, {"unknown": 1},
        ]
        for patch in bads:
            d = copy.deepcopy(base)
            d.update(patch)
            res = self.sys.register_attack_def(d)
            self.assertFalse(res["ok"], patch)
            self.assertEqual(res["error"], "invalid_attack_def", patch)

    # 8
    def test_register_duplicate_remove_in_use(self):
        r = self.sys.register_attack_def(make_def("d1"))
        self.assertEqual(r["error"], "duplicate_attack_def")
        before = self.sys.revision
        start(self.sys, "d1")
        self.assertEqual(self.sys.remove_attack_def("d1")["error"], "attack_def_in_use")
        self.assertEqual(self.sys.revision, before + 1)
        self.assertEqual(self.sys.remove_attack_def("nope")["error"], "unknown_attack_def")
        self.assertTrue(self.sys.end_attack("atk_1")["ok"])
        self.assertEqual(self.sys.remove_attack_def("d1"),
                         {"ok": True, "def_id": "d1", "removed": True, "revision": before + 3})
        self.assertIsNone(self.sys.get_attack_def("d1"))
        self.assertFalse(self.sys.has_attack_def("d1"))

    # 9
    def test_start_attack_basic_and_auto_ids(self):
        res = self.sys.start_attack({
            "def_id": "d1", "source": {"id": "hero", "x": 5, "y": 6, "team": "hero"},
            "direction_deg": 450, "payload": {"damage_pool": {"physical": 3}},
        })
        self.assertTrue(res["ok"])
        v = res["attack"]
        self.assertEqual(v["attack_id"], "atk_1")
        self.assertEqual(v["direction_deg"], 90.0)
        self.assertEqual(v["source"], {"id": "hero", "team": "hero", "x": 5.0, "y": 6.0})
        self.assertEqual(v["position"], {"x": 5.0, "y": 6.0})
        self.assertTrue(v["active"])
        self.assertEqual(v["revision"], 0)
        self.assertEqual(v["payload"], {"damage_pool": {"physical": 3}})
        res2 = self.sys.start_attack({"attack_id": "custom", "def_id": "d1",
                                      "source": {"id": "hero", "x": 1, "y": 2}, "direction_deg": -90})
        self.assertEqual(res2["attack"]["direction_deg"], 270.0)
        res3 = self.sys.start_attack({"def_id": "d1", "source": {"id": "hero", "x": 1, "y": 2}})
        self.assertEqual(res3["attack"]["attack_id"], "atk_2")
        self.assertEqual(res3["attack"]["direction_deg"], 0.0)

    # 10
    def test_start_attack_validation(self):
        base = {"def_id": "d1", "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                "position": {"x": 0, "y": 0}}
        cases = [
            (None, "invalid_attack"), ([], "invalid_attack"), ({"unknown": 1, **base}, "invalid_attack"),
            ({"def_id": "", "source": base["source"]}, "invalid_attack"),
            ({"def_id": "nope", "source": base["source"]}, "unknown_attack_def"),
            ({"def_id": "d1", "source": "x"}, "invalid_attack"),
            ({"def_id": "d1", "source": {"id": "h", "x": "a", "y": 0}}, "invalid_position"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "position": "x"}, "invalid_position"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "position": {"x": 0}}, "invalid_position"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "direction_deg": "x"}, "invalid_position"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "active": 1}, "invalid_attack"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "payload": []}, "invalid_attack"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "lifetime_seconds": 0}, "invalid_attack"),
            ({"def_id": "d1", "source": {"id": "h", "x": 0, "y": 0}, "max_distance": 50}, "invalid_attack"),
        ]
        for init, code in cases:
            res = self.sys.start_attack(init)
            self.assertFalse(res["ok"], (init, code))
            self.assertEqual(res["error"], code, init)
        self.assertTrue(start(self.sys, "d1", attack_id="dup")["ok"])
        self.assertEqual(start(self.sys, "d1", attack_id="dup")["error"], "attack_exists")
        self.assertEqual(self.sys.get_summary()["active_attacks"], 1)

    # 11
    def test_offset_rotates_with_direction(self):
        self.sys.register_attack_def(make_def("off", {"type": "circle", "radius": 5}, offset={"x": 10, "y": 0}))
        start(self.sys, "off", x=0, y=0, direction=90)
        # 中心在 (0,10)
        hits = self.sys.tick(0.01, [target("hit", 0, 14, [{"type": "circle", "radius": 1}])])
        self.assertEqual([h["target_id"] for h in hits], ["hit"])
        self.sys.reset_runtime()
        start(self.sys, "off", x=0, y=0, direction=90)
        hits = self.sys.tick(0.01, [target("miss", 10, 0, [{"type": "circle", "radius": 1}])])
        self.assertEqual(hits, [])

    # 12
    def test_circle_circle(self):
        cases = [
            (target("t", 15, 0, [{"type": "circle", "radius": 5}]), True),   # 相切
            (target("t", 15.001, 0, [{"type": "circle", "radius": 5}]), False),
            (target("t", 10, 0, [{"type": "circle", "radius": 5}]), True),
            (target("t", 0, 0), True),  # 默认圆半径 14
        ]
        for t, expected in cases:
            self.sys.reset_runtime()
            start(self.sys, "d1", x=0, y=0)
            hits = self.sys.tick(0.01, [t])
            self.assertEqual(bool(hits), expected, t)

    # 13
    def test_circle_rect(self):
        self.sys.register_attack_def(make_def("cr", {"type": "circle", "radius": 5}))
        hb = [{"id": "box", "type": "rect", "width": 10, "height": 10, "offset_x": 10}]
        # 矩形中心 (10,0) => left 5, right 15；圆心 (0,0) 距离 5 => 相切命中
        start(self.sys, "cr", x=0, y=0)
        self.assertEqual(len(self.sys.tick(0.01, [target("t", 0, 0, hb)])), 1)
        self.sys.reset_runtime()
        start(self.sys, "cr", x=-0.001, y=0)
        self.assertEqual(self.sys.tick(0.01, [target("t", 0, 0, hb)]), [])

    # 14
    def test_rect_rect(self):
        self.sys.register_attack_def(make_def("rr", {"type": "rect", "width": 20, "height": 10}))
        # 攻击盒 x[-10,10] y[-5,5]
        for hb, expected in [
            ([{"type": "rect", "width": 10, "height": 10, "offset_x": 14}], True),   # 相切
            ([{"type": "rect", "width": 10, "height": 10, "offset_x": 15.001}], False),
            ([{"type": "rect", "width": 4, "height": 4, "offset_x": 0, "offset_y": 0}], True),
            ([{"type": "circle", "radius": 2, "offset_x": 12}], True),
            ([{"type": "circle", "radius": 1, "offset_x": 11.1}], False),
        ]:
            self.sys.reset_runtime()
            start(self.sys, "rr", x=0, y=0)
            hits = self.sys.tick(0.01, [target("t", 0, 0, hb)])
            self.assertEqual(bool(hits), expected, hb)

    # 15
    def test_sector_circle_and_facing(self):
        self.sys.register_attack_def(make_def("sc", {"type": "sector", "radius": 50, "angle_deg": 90}))
        # 90° 扇形，朝 +x，半角 45°
        cases = [
            (target("in", 30, 0, [{"type": "circle", "radius": 1}]), True),
            (target("edge", 30, 30, [{"type": "circle", "radius": 1}]), True),   # 正好 45°
            (target("out", 30, 32, [{"type": "circle", "radius": 1}]), False),   # 46.8° 但半径 1 离边 0.5? 边线距离 = 30*sin(1.8°)=0.94>1? 见下单独算
            (target("behind", -30, 0, [{"type": "circle", "radius": 1}]), False),
            (target("far", 60, 0, [{"type": "circle", "radius": 1}]), False),
            (target("vertex", 0, 0, [{"type": "circle", "radius": 2}]), True),
            (target("arc", 50, 0, [{"type": "circle", "radius": 1}]), True),
        ]
        for t, expected in cases:
            self.sys.reset_runtime()
            start(self.sys, "sc", x=0, y=0, direction=0)
            hits = self.sys.tick(0.01, [t])
            if t["id"] == "out":
                # 圆心角 atan2(32,30)=46.85°；到边界射线距离 = 30*sin(1.85°)+? 近似 0.97 > 1? 实际上点 (30,32) 到 45° 线距离 |32-30|/sqrt2=1.414>1 -> 不命中
                self.assertFalse(bool(hits))
            else:
                self.assertEqual(bool(hits), expected, t)
        # 朝下 90°
        self.sys.reset_runtime()
        start(self.sys, "sc", x=0, y=0, direction=90)
        self.assertEqual(len(self.sys.tick(0.01, [target("down", 0, 30, [{"type": "circle", "radius": 1}])])), 1)
        self.sys.reset_runtime()
        start(self.sys, "sc", x=0, y=0, direction=90)
        self.assertEqual(self.sys.tick(0.01, [target("right", 30, 0, [{"type": "circle", "radius": 1}])]), [])
        # 360° 等价圆
        self.sys.reset_runtime()
        self.sys.register_attack_def(make_def("full", {"type": "sector", "radius": 30, "angle_deg": 360}))
        start(self.sys, "full", x=0, y=0, direction=0)
        self.assertEqual(len(self.sys.tick(0.01, [target("behind", -25, 0, [{"type": "circle", "radius": 1}])])), 1)

    # 16
    def test_sector_rect_cases(self):
        self.sys.register_attack_def(make_def("sr", {"type": "sector", "radius": 50, "angle_deg": 90}))
        def run(hb, x=0, y=0):
            self.sys.reset_runtime()
            start(self.sys, "sr", x=x, y=y, direction=0)
            return len(self.sys.tick(0.01, [target("t", 0, 0, hb)])) == 1
        # 角在扇形内
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 20, "offset_y": 2}]))
        # 扇形顶点在矩形内
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 0, "offset_y": 0}]))
        # 边相交（矩形位于扇形边界上）
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 20, "offset_y": 22}]))
        # 圆弧穿过矩形（矩形跨过半径 50 的弧）
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 50, "offset_y": 0}]))
        # 矩形完全包住扇形
        self.sys.reset_runtime()
        self.sys.register_attack_def(make_def("sr_big", {"type": "sector", "radius": 20, "angle_deg": 90}))
        start(self.sys, "sr_big", x=0, y=0, direction=0)
        self.assertEqual(len(self.sys.tick(0.01, [target("t", 10, 0, [{"type": "rect", "width": 100, "height": 100}])])), 1)
        # 远离
        self.assertFalse(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 20, "offset_y": 60}]))
        # 在反方向
        self.assertFalse(run([{"type": "rect", "width": 10, "height": 10, "offset_x": -20, "offset_y": 0}]))
        # 旋转 180°
        self.sys.reset_runtime()
        self.sys.register_attack_def(make_def("sr2", {"type": "sector", "radius": 50, "angle_deg": 90}))
        start(self.sys, "sr2", x=0, y=0, direction=180)
        self.assertEqual(len(self.sys.tick(0.01, [target("t", -20, 0, [{"type": "rect", "width": 10, "height": 10}])])), 1)

    # 17
    def test_capsule_circle(self):
        self.sys.register_attack_def(make_def("cc", {"type": "capsule", "length": 40, "radius": 5}))
        # 胶囊轴 x[-20,20]，半径 5
        cases = [
            (target("t", 0, 9, [{"type": "circle", "radius": 4}]), True),    # 距离 9 <= 9 相切
            (target("t", 0, 9.01, [{"type": "circle", "radius": 4}]), False),
            (target("t", 26, 0, [{"type": "circle", "radius": 1}]), True),   # 端点半圆 20+5+1=26
            (target("t", 26.01, 0, [{"type": "circle", "radius": 1}]), False),
            (target("t", 25.4, 25.4, [{"type": "circle", "radius": 1}]), False),
        ]
        for t, expected in cases:
            self.sys.reset_runtime()
            start(self.sys, "cc", x=0, y=0, direction=0)
            self.assertEqual(bool(self.sys.tick(0.01, [t])), expected, t)
        # 朝下
        self.sys.reset_runtime()
        start(self.sys, "cc", x=0, y=0, direction=90)
        self.assertEqual(len(self.sys.tick(0.01, [target("t", 0, 24, [{"type": "circle", "radius": 1}])])), 1)

    # 18
    def test_capsule_rect(self):
        self.sys.register_attack_def(make_def("cr", {"type": "capsule", "length": 40, "radius": 5}))
        def run(hb, dir_=0):
            self.sys.reset_runtime()
            start(self.sys, "cr", x=0, y=0, direction=dir_)
            return len(self.sys.tick(0.01, [target("t", 0, 0, hb)])) == 1
        # 轴 y=0，x[-20,20]，半径 5；矩形 y[5,15] 相切
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_y": 10, "offset_x": 0}]))
        # 矩形 y[5.01,15.01] 分离
        self.assertFalse(run([{"type": "rect", "width": 10, "height": 10, "offset_y": 10.01, "offset_x": 0}]))
        # 线段直接穿过矩形内部
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 0, "offset_y": 0}]))
        # 端点外部靠近矩形
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 29, "offset_y": 0}]))
        self.assertFalse(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 36, "offset_y": 0}]))
        # 旋转 90° 后轴 x=0 y[-20,20]
        self.assertTrue(run([{"type": "rect", "width": 10, "height": 10, "offset_x": 10, "offset_y": 0}], 90))

    # 19
    def test_hurtboxes_default_and_multi_order(self):
        self.sys.register_attack_def(make_def("r", {"type": "circle", "radius": 20}))
        start(self.sys, "r", x=0, y=0)
        hits = self.sys.tick(0.01, [target("t", 0, 0)])
        self.assertEqual(hits[0]["target_hurtbox_id"], "default")
        # 多受击盒：数组顺序首个相交
        self.sys.reset_runtime()
        hbs = [{"id": "far", "type": "circle", "radius": 2, "offset_x": 10},
               {"id": "near", "type": "circle", "radius": 2, "offset_x": 0},
               {"id": "also", "type": "circle", "radius": 2, "offset_x": 2}]
        start(self.sys, "r", x=0, y=0)
        hits = self.sys.tick(0.01, [target("t", 0, 0, hbs)])
        self.assertEqual(hits[0]["target_hurtbox_id"], "far")
        # 仅第二个相交
        self.sys.reset_runtime()
        hbs2 = [{"id": "a", "type": "circle", "radius": 2, "offset_x": 100},
                {"id": "b", "type": "circle", "radius": 2, "offset_x": 5}]
        start(self.sys, "r", x=0, y=0)
        hits = self.sys.tick(0.01, [target("t", 0, 0, hbs2)])
        self.assertEqual(hits[0]["target_hurtbox_id"], "b")

    # 20
    def test_target_validation_zero_side_effect(self):
        start(self.sys, "d1", x=0, y=0)
        self.sys.drain_events()
        before_rev = self.sys.revision
        before_attacks = self.sys.list_attacks()
        bads = [
            "x", [target("t", 0, 0), target("t", 1, 0)],
            [{"id": "", "x": 0, "y": 0}], [{"id": "t", "x": "a", "y": 0}],
            [{"id": "t", "x": 0, "y": 0, "alive": 1}],
            [{"id": "t", "x": 0, "y": 0, "hurtboxes": "x"}],
            [{"id": "t", "x": 0, "y": 0, "hurtboxes": [{"type": "circle", "radius": 0}]}],
            [{"id": "t", "x": 0, "y": 0, "hurtboxes": [{"type": "rect", "width": 1, "height": 0}]}],
            [{"id": "t", "x": 0, "y": 0, "hurtboxes": [{"type": "box"}]}],
        ]
        for b in bads:
            res = self.sys.tick(0.1, b)
            self.assertIsInstance(res, dict)
            self.assertEqual(res["error"], "invalid_target", b)
        self.assertEqual(self.sys.revision, before_rev)
        self.assertEqual(self.sys.list_attacks(), before_attacks)
        self.assertEqual(self.sys.get_summary()["failed_ticks"], len(bads))
        self.assertEqual(self.sys.drain_events(), [])

    # 21
    def test_filters_faction_alive_source(self):
        self.sys.register_attack_def(make_def("opp", {"type": "circle", "radius": 100}, faction="opponents", exclude_source=True))
        ts = [
            target("enemy", 10, 0, team="enemy"),
            target("enemy2", 11, 0, team="enemy"),
            target("ally", 12, 0, team="hero"),
            target("noteam", 13, 0, team=None),
            target("dead", 14, 0, team="enemy", alive=False),
            target("hero", 0, 0, team="hero"),
        ]
        start(self.sys, "opp", x=0, y=0)
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["enemy", "enemy2", "noteam"])
        # allies 只打同队
        self.sys.reset_runtime()
        self.sys.register_attack_def(make_def("allies", {"type": "circle", "radius": 100}, faction="allies"))
        start(self.sys, "allies", x=0, y=0)
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["hero", "ally"])
        # exclude_source false 可打自己
        self.sys.reset_runtime()
        self.sys.register_attack_def(make_def("self", {"type": "circle", "radius": 100}, faction="all", exclude_source=False))
        start(self.sys, "self", x=0, y=0)
        hits = self.sys.tick(0.01, ts)
        self.assertEqual(len(hits), 5)
        self.assertTrue(any(h["target_id"] == "hero" for h in hits))

    # 22
    def test_candidate_sort_and_hit_order(self):
        self.sys.register_attack_def(make_def("big", {"type": "circle", "radius": 100}))
        ts = [target("b", 20, 0), target("a", 20, 0), target("near", 5, 0), target("c", 30, 0)]
        start(self.sys, "big", x=0, y=0)
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["near", "a", "b", "c"])
        self.assertEqual([h["hit_order"] for h in hits], [1, 2, 3, 4])

    # 23
    def test_stop_on_first_hit_and_max_targets(self):
        self.sys.register_attack_def(make_def("single", {"type": "circle", "radius": 100},
                                               stop_on_first_hit=True, max_targets=3))
        ts = [target("b", 20, 0), target("a", 20, 0), target("near", 5, 0)]
        start(self.sys, "single", x=0, y=0)
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["near"])
        events = self.sys.drain_events()
        self.assertEqual([e["type"] for e in events],
                         ["attack_started", "attack_hit", "attack_stopped", "attack_ended"])
        self.assertEqual(events[2]["payload"]["reason"], "first_hit")
        self.assertEqual(events[3]["payload"]["reason"], "stopped_on_hit")
        self.assertTrue(events[3]["payload"]["stopped"])
        self.assertIsNone(self.sys.get_attack_view("atk_1"))
        # max_targets
        self.sys.register_attack_def(make_def("max2", {"type": "circle", "radius": 100}, max_targets=2))
        start(self.sys, "max2", x=0, y=0)
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["near", "a"])
        events = self.sys.drain_events()
        self.assertEqual(events[-2]["payload"]["reason"], "max_targets")
        self.assertEqual(events[-1]["payload"]["reason"], "stopped_on_max_targets")
        self.assertEqual(len(self.sys.list_attacks()), 0)

    # 24
    def test_single_dedup_and_active_toggle_keeps_table(self):
        start(self.sys, "d1", x=0, y=0)
        t = target("t", 5, 0)
        self.assertEqual(len(self.sys.tick(0.1, [t])), 1)
        self.assertEqual(self.sys.tick(0.1, [t]), [])
        self.assertTrue(self.sys.set_attack_active("atk_1", False)["changed"])
        self.assertEqual(self.sys.tick(0.1, [t]), [])
        self.assertTrue(self.sys.set_attack_active("atk_1", True)["changed"])
        self.assertEqual(self.sys.tick(0.1, [t]), [])  # 去重表保留
        self.assertEqual(self.sys.get_attack_view("atk_1")["hit_table"]["t"]["count"], 1)
        # 同值幂等
        r = self.sys.set_attack_active("atk_1", True)
        self.assertFalse(r["changed"])

    # 25
    def test_multi_hit_interval(self):
        self.sys.register_attack_def(make_def("whirl", {"type": "circle", "radius": 100},
                                               max_hits_per_target=4, rehit_interval=0.25, lifetime_seconds=2.0))
        start(self.sys, "whirl", x=0, y=0)
        t = target("t", 5, 0)
        hits_by_tick = []
        all_hits = []
        for _ in range(20):
            hits = self.sys.tick(0.05, [t])
            hits_by_tick.append(len(hits))
            all_hits.extend(hits)
        self.assertEqual([i for i, n in enumerate(hits_by_tick) if n], [0, 5, 10, 15])
        self.assertEqual(len(all_hits), 4)
        self.assertEqual([h["target_hit_count"] for h in all_hits], [1, 2, 3, 4])
        self.assertEqual([h["repeat"] for h in all_hits], [False, True, True, True])
        self.assertEqual([h["hit_order"] for h in all_hits], [1, 2, 3, 4])

    # 26
    def test_linear_motion_active_false_and_max_distance(self):
        self.sys.register_attack_def(make_def("arrow", {"type": "circle", "radius": 5},
                                               motion={"mode": "linear", "speed": 100}, max_distance=50.0))
        start(self.sys, "arrow", x=0, y=0, direction=0, active=False)
        self.sys.tick(0.2, [target("t", 20, 0)])
        v = self.sys.get_attack_view("atk_1")
        self.assertAlmostEqual(v["position"]["x"], 20.0)
        self.assertAlmostEqual(v["traveled"], 20.0)
        self.assertEqual(v["total_hits"], 0)
        # 0.3 后到 x=50，达到 max_distance 先结束不判定
        hits = self.sys.tick(0.3, [target("t", 50, 0)])
        self.assertEqual(hits, [])
        self.assertIsNone(self.sys.get_attack_view("atk_1"))
        events = self.sys.drain_events()
        self.assertEqual(events[-1]["payload"]["reason"], "max_distance")
        self.assertFalse(events[-1]["payload"]["stopped"])

    # 27
    def test_lifetime_priority_and_dt0(self):
        self.sys.register_attack_def(make_def("life", {"type": "circle", "radius": 5},
                                               motion={"mode": "linear", "speed": 100},
                                               max_distance=10.0, lifetime_seconds=0.1))
        start(self.sys, "life", x=0, y=0)
        hits = self.sys.tick(0.1, [target("t", 10, 0)])
        self.assertEqual(hits, [])
        ev = self.sys.drain_events()
        self.assertEqual(ev[-1]["payload"]["reason"], "lifetime")
        # dt=0 不推进不判定
        start(self.sys, "life", x=0, y=0)
        self.assertEqual(self.sys.tick(0.0, [target("t", 0, 0)]), [])
        v = self.sys.get_attack_view("atk_2")
        self.assertEqual(v["elapsed"], 0.0)
        self.assertEqual(v["total_hits"], 0)

    # 28
    def test_host_driven_attached_position_sync(self):
        self.sys.register_attack_def(make_def("hd", {"type": "circle", "radius": 10}, motion={"mode": "host_driven"}))
        start(self.sys, "hd", x=0, y=0)
        self.sys.tick(0.1, [target("t", 100, 0)])
        self.assertEqual(self.sys.get_attack_view("atk_1")["position"], {"x": 0.0, "y": 0.0})
        r = self.sys.set_attack_position("atk_1", {"x": 100, "y": 0, "direction_deg": 180})
        self.assertTrue(r["ok"])
        self.assertEqual(r["direction_deg"], 180.0)
        hits = self.sys.tick(0.1, [target("t", 100, 0)])
        self.assertEqual(len(hits), 1)

    # 29
    def test_set_position_does_not_reset_traveled(self):
        self.sys.register_attack_def(make_def("lin", {"type": "circle", "radius": 5},
                                               motion={"mode": "linear", "speed": 50}, max_distance=100.0))
        start(self.sys, "lin", x=0, y=0)
        self.sys.tick(0.2, [])
        self.assertAlmostEqual(self.sys.get_attack_view("atk_1")["traveled"], 10.0)
        r = self.sys.set_attack_position("atk_1", {"x": 0, "y": 0})
        self.assertTrue(r["ok"])
        self.assertAlmostEqual(self.sys.get_attack_view("atk_1")["traveled"], 10.0)
        self.assertEqual(self.sys.set_attack_position("nope", {"x": 0, "y": 0})["error"], "unknown_attack")
        self.assertEqual(self.sys.set_attack_position("atk_1", {"x": 0})["error"], "invalid_position")

    # 30
    def test_tick_invalid_dt(self):
        start(self.sys, "d1", x=0, y=0)
        self.sys.drain_events()
        before_rev = self.sys.revision
        before_attacks = self.sys.list_attacks()
        for dt in [-0.1, 60.1, float("nan"), float("inf"), "x", None, True]:
            res = self.sys.tick(dt, [])
            self.assertIsInstance(res, dict)
            self.assertEqual(res["error"], "invalid_dt", dt)
        self.assertEqual(self.sys.revision, before_rev)
        self.assertEqual(self.sys.list_attacks(), before_attacks)
        self.assertEqual(self.sys.get_summary()["failed_ticks"], 7)
        self.assertEqual(self.sys.drain_events(), [])

    # 31
    def test_tick_zero_active_no_change(self):
        before = self.sys.get_summary()
        self.assertEqual(self.sys.tick(0.1, [target("t", 0, 0)]), [])
        self.assertEqual(self.sys.get_summary()["revision"], before["revision"])
        self.assertEqual(self.sys.get_summary()["tick_calls"], before["tick_calls"] + 1)
        # 空目标列表 active 攻击也推进 revision
        start(self.sys, "d1", x=0, y=0)
        rev = self.sys.revision
        self.assertEqual(self.sys.tick(0.1, []), [])
        self.assertEqual(self.sys.revision, rev + 1)

    # 32
    def test_events_envelope_order_and_setters_silent(self):
        self.sys.register_attack_def(make_def("ev", {"type": "circle", "radius": 100}, lifetime_seconds=0.5))
        start(self.sys, "ev", x=0, y=0)
        self.sys.drain_events()
        self.sys.set_attack_active("atk_1", False)
        self.sys.set_attack_position("atk_1", {"x": 1, "y": 1})
        self.assertEqual(self.sys.drain_events(), [])
        self.sys.set_attack_active("atk_1", True)
        hits = self.sys.tick(0.1, [target("t", 0, 0)])
        self.assertEqual(len(hits), 1)
        rev1 = self.sys.revision
        evs1 = self.sys.drain_events()
        self.assertEqual([e["type"] for e in evs1], ["attack_hit"])
        self.sys.tick(0.5, [target("t", 0, 0)])
        evs2 = self.sys.drain_events()
        self.assertEqual([e["type"] for e in evs2], ["attack_ended"])
        evs = evs1 + evs2
        for e in evs:
            self.assertEqual(set(e.keys()), {"seq", "type", "revision", "attack_id", "payload"})
            self.assertEqual(e["payload"]["attack_id"], "atk_1")
        self.assertEqual(evs1[0]["revision"], rev1)
        self.assertEqual(evs2[0]["revision"], self.sys.revision)
        self.assertEqual(evs2[0]["payload"]["reason"], "lifetime")
        self.assertEqual(self.sys.get_summary()["attacks_ended"], 1)

    # 33
    def test_event_queue_overflow_drain_clone(self):
        s = gm.create_attack_hit_system({"max_events": 1})
        s.register_attack_def(make_def("a", {"type": "circle", "radius": 100}))
        s.drain_events()
        start(s, "a")
        s.tick(0.01, [target("t", 0, 0)])
        self.assertEqual(s.get_summary()["pending_events"], 1)
        self.assertEqual(s.get_summary()["dropped_events"], 1)
        evs = s.drain_events()
        self.assertEqual(evs[0]["type"], "attack_hit")
        evs[0]["payload"]["target_id"] = "hacked"
        self.assertEqual(s.drain_events(), [])
        # 原始视图不受影响
        start(s, "a")
        s.tick(0.01, [target("t2", 1, 0)])
        self.assertEqual(s.drain_events()[0]["payload"]["target_id"], "t2")

    # 34
    def test_query_hits_readonly(self):
        self.sys.register_attack_def(make_def("q", {"type": "circle", "radius": 100}, lifetime_seconds=1.0))
        start(self.sys, "q", x=0, y=0)
        ts = [target("b", 20, 0), target("a", 5, 0)]
        before = self.sys.get_view()
        pre = self.sys.query_hits("atk_1", ts)
        self.assertEqual([h["target_id"] for h in pre], ["a", "b"])
        self.assertEqual(self.sys.get_view(), before)
        self.assertEqual(self.sys.drain_events()[0]["type"], "attack_started")
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["a", "b"])
        self.assertEqual([h["hit_order"] for h in pre], [h["hit_order"] for h in hits])
        self.assertEqual(self.sys.query_hits("atk_1", ts), [])  # 已命中不重复
        self.sys.set_attack_active("atk_1", False)
        self.assertEqual(self.sys.query_hits("atk_1", ts), [])
        self.assertEqual(self.sys.query_hits("nope", ts)["error"], "unknown_attack")

    # 35
    def test_view_summary_deep_copy_and_revision(self):
        start(self.sys, "d1", x=0, y=0, payload={"nested": {"a": [1, 2]}})
        v = self.sys.get_attack_view("atk_1")
        v["position"]["x"] = 999
        v["payload"]["nested"]["a"].append(3)
        v["hit_table"]["x"] = 1
        fresh = self.sys.get_attack_view("atk_1")
        self.assertEqual(fresh["position"]["x"], 0)
        self.assertEqual(fresh["payload"]["nested"]["a"], [1, 2])
        self.assertNotIn("x", fresh["hit_table"])
        # start_attack 返回深拷贝
        res = start(self.sys, "d1", x=1, y=1)
        res["attack"]["position"]["x"] = 888
        self.assertEqual(self.sys.get_view()["attacks"][1]["position"]["x"], 1.0)
        # tick 事件 revision 与系统一致；tick 前系统 revision +1
        rev0 = self.sys.revision
        self.sys.tick(0.01, [target("t", 0, 0)])
        self.assertEqual(self.sys.revision, rev0 + 1)
        view = self.sys.get_view()
        self.assertEqual(view["schema"], gm.VIEW_SCHEMA)
        self.assertEqual(view["module_id"], gm.MODULE_ID)
        self.assertEqual(view["summary"]["active_attacks"], 2)
        self.assertEqual(view["summary"]["revision"], rev0 + 1)

    # 36
    def test_end_attack_and_by_source(self):
        start(self.sys, "d1", x=0, y=0, attack_id="a1")
        start(self.sys, "d1", x=0, y=0, attack_id="a2",
              source={"id": "other", "x": 0, "y": 0, "team": "enemy"})
        self.sys.drain_events()
        r = self.sys.end_attack("a1", "cancel")
        self.assertEqual(r["reason"], "cancel")
        self.assertEqual(self.sys.end_attack("a1")["error"], "unknown_attack")
        self.assertEqual(self.sys.end_attack("a2", 123)["error"], "invalid_argument")
        evs = self.sys.drain_events()
        self.assertEqual(evs[-1]["payload"]["reason"], "cancel")
        r2 = self.sys.end_attacks_by_source("other", "source_ended")
        self.assertEqual(r2["ended_count"], 1)
        self.assertEqual(r2["attack_ids"], ["a2"])
        self.assertEqual(self.sys.end_attacks_by_source("none")["ended_count"], 0)
        self.assertEqual(self.sys.end_attacks_by_source("")["error"], "invalid_argument")

    # 37
    def test_reset_runtime_and_reset(self):
        start(self.sys, "d1", x=0, y=0)
        self.sys.tick(0.01, [target("t", 0, 0)])
        r = self.sys.reset_runtime()
        self.assertTrue(r["ok"])
        self.assertEqual(self.sys.list_attacks(), [])
        self.assertTrue(self.sys.has_attack_def("d1"))
        self.assertEqual(self.sys.revision, 0)
        self.assertEqual(self.sys.get_summary()["attacks_started"], 0)
        self.sys.reset()
        self.assertFalse(self.sys.has_attack_def("d1"))
        self.assertEqual(self.sys.list_attack_defs(), [])
        # 自动 id 重新从 1
        self.sys.register_attack_def(make_def("d1"))
        self.assertEqual(start(self.sys, "d1")["attack"]["attack_id"], "atk_1")

    # 38
    def test_gm021_window_and_gm007_adapter_scenario(self):
        """模拟宿主：GM021 第 3 帧窗口开判定 → GM022 命中 → GM007 扣血 → 目标死亡后跳过。"""
        self.sys.register_attack_def(gm.create_default_attack_defs({"only": ["melee_slash_sector"]})[0])
        # A 持 B 剑：source=hero，payload 带 damage_pool；C1、C2 在扇形内
        hp = {"c1": 10, "c2": 30}
        ts = [target("c1", 34, 0, team="enemy", hurtboxes=[{"id": "body", "type": "circle", "radius": 12}]),
              target("c2", 34, 18, team="enemy", hurtboxes=[{"id": "body", "type": "circle", "radius": 12}])]
        # 帧 0..2 startup：active=false 创建
        start(self.sys, "melee_slash_sector", x=0, y=0, active=False,
              payload={"damage_pool": {"physical": 10, "magical": 0, "true": 0}, "weapon_id": "B"})
        self.assertEqual(self.sys.tick(0.25, ts), [])  # 到第 3 帧前无判定
        # 第 3 帧 hitbox 窗口：开启判定
        self.assertTrue(self.sys.set_attack_active("atk_1", True)["ok"])
        hits = self.sys.tick(0.02, ts)
        self.assertEqual({h["target_id"] for h in hits}, {"c1", "c2"})
        # 宿主交 GM007：简化结算
        for h in hits:
            dmg = h["payload"]["damage_pool"]["physical"]
            hp[h["target_id"]] -= dmg
        self.assertEqual(hp, {"c1": 0, "c2": 20})
        # 窗口关闭
        self.assertEqual(self.sys.tick(0.2, ts), [])
        self.assertTrue(self.sys.end_attack("atk_1", "window_closed")["ok"])
        # C1 死亡后 alive=false，再次新攻击不会命中
        ts2 = [dict(ts[0], alive=False), ts[1]]
        start(self.sys, "melee_slash_sector", x=0, y=0)
        hits2 = self.sys.tick(0.01, ts2)
        self.assertEqual([h["target_id"] for h in hits2], ["c2"])

    # 39
    def test_demo_run_structure(self):
        out = gm.demo_run()
        self.assertEqual(len(out["defs"]), 7)
        self.assertEqual(set(out["scenarios"].keys()),
                         {"sector", "circle", "rect", "capsule", "arrow", "pierce", "whirlwind"})
        self.assertEqual(len(out["scenarios"]["sector"]["hits"]), 2)
        self.assertEqual(out["scenarios"]["arrow"]["hits"][0]["target_id"], "c1")
        self.assertEqual(out["scenarios"]["whirlwind"]["hits"][-1]["target_hit_count"], 4)
        self.assertEqual(out["summary"]["active_attacks"], 0)
        self.assertEqual(out["summary"]["attack_defs"], 7)
        # 可 JSON 序列化
        json.dumps(out)



def t3(tid, x=0.0, y=0.0, z=0.0, hurtboxes=None, **kw):
    t = {"id": tid, "team": "enemy", "x": x, "y": y, "z": z}
    if hurtboxes is not None:
        t["hurtboxes"] = hurtboxes
    t.update(kw)
    return t


class GM022P1Tests(unittest.TestCase):
    def setUp(self):
        self.sys = gm.create_attack_hit_system()
        self.sys.register_attack_def(make_def(
            "bolt", {"type": "circle", "radius": 3},
            motion={"mode": "linear", "speed": 20}, lifetime_seconds=5.0, max_distance=100.0,
            faction="opponents", payload={"damage": 5}))
        self.sys.register_attack_def(make_def(
            "ball3", {"type": "sphere", "radius": 8},
            motion={"mode": "static"}, faction="opponents", payload={"damage": 2}))
        self.sys.register_attack_def(make_def(
            "cap3", {"type": "capsule3d", "length": 20, "radius": 5},
            motion={"mode": "linear", "speed": 10}, lifetime_seconds=5.0, max_distance=100.0,
            faction="opponents", payload={"damage": 2}))

    # P1-1
    def test_p1_constants_and_snapshot_schema(self):
        self.assertEqual(gm.VERSION, "0.2.0")
        self.assertEqual(gm.SNAPSHOT_SCHEMA, "gameplug.attack_hit_snapshot/1.0")
        for t in ("sphere", "capsule3d"):
            self.assertIn(t, gm.SHAPE_TYPES)
            self.assertIn(t, gm.HURTBOX_TYPES)
        for t in ("rect", "circle", "segment"):
            self.assertIn(t, gm.BLOCKER_TYPES)
        for t in ("on_hit", "on_stop", "on_end"):
            self.assertIn(t, gm.SPLIT_TRIGGERS)
        for t in ("attack", "hit_point"):
            self.assertIn(t, gm.SPLIT_SPAWN_AT)
        self.assertIn("attack_split", gm.EVENT_TYPES)
        self.assertIn("invalid_blocker", gm.FAIL_REASONS)
        self.assertIn("invalid_snapshot", gm.FAIL_REASONS)
        self.assertEqual(gm.DEFAULT_CONFIG["max_split_depth"], 2)

    def test_p1_config_max_split_depth(self):
        self.assertEqual(gm.create_attack_hit_system({"max_split_depth": 0}).config["max_split_depth"], 0)
        for bad in (-1, True, 1.5, "2"):
            with self.assertRaises(gm.AttackHitError) as ctx:
                gm.create_attack_hit_system({"max_split_depth": bad})
            self.assertEqual(ctx.exception.code, "invalid_config", bad)

    def test_p1_shape_and_hurtbox_validation(self):
        bad_defs = [
            {"id": "x1", "shape": {"type": "sphere"}},
            {"id": "x2", "shape": {"type": "sphere", "radius": 0}},
            {"id": "x3", "shape": {"type": "capsule3d", "length": 10}},
            {"id": "x4", "shape": {"type": "capsule3d", "length": 0, "radius": 2}},
            {"id": "x5", "shape": {"type": "sphere", "radius": 2, "angle_deg": 30}},
        ]
        for d in bad_defs:
            r = self.sys.register_attack_def(d)
            self.assertEqual(r.get("error"), "invalid_attack_def", d)
        s = self.sys
        st = s.start_attack({"attack_id": "b3", "def_id": "ball3",
                             "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                             "position": {"x": 0, "y": 0, "z": 5}, "elevation_deg": 10,
                             "direction_deg": 0})
        self.assertTrue(st["ok"])
        self.assertEqual(st["attack"]["position"], {"x": 0.0, "y": 0.0, "z": 5.0})
        self.assertEqual(st["attack"]["elevation_deg"], 10.0)
        bad_targets = [
            [{"id": "a", "x": 0, "y": 0, "z": 0, "hurtboxes": [{"id": "b", "type": "sphere"}]}],
            [{"id": "a", "x": 0, "y": 0, "z": 0, "hurtboxes": [{"id": "b", "type": "capsule3d", "radius": 2}]}],
            [{"id": "a", "x": 0, "y": 0, "hurtboxes": [{"id": "b", "type": "sphere", "radius": 2, "bogus": 3}]}],
        ]
        for ts in bad_targets:
            r = s.tick(0.0, ts)
            self.assertEqual(r["error"], "invalid_target", ts)
        for z in ("bad", None):
            r = self.sys.start_attack({"attack_id": "badz", "def_id": "ball3",
                                       "source": {"id": "hero", "x": 0, "y": 0, "team": "hero", "z": z}})
            self.assertEqual(r["error"], "invalid_position")

    def test_p1_sphere_hits_sphere_hurtbox_and_implicit(self):
        st = self.sys.start_attack({"attack_id": "s3", "def_id": "ball3",
                                    "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                                    "position": {"x": 0, "y": 0, "z": 10}, "direction_deg": 0})
        self.assertTrue(st["ok"])
        ts = [
            t3("a", 0, 0, 14, [{"id": "body", "type": "sphere", "radius": 5}]),
            t3("b", 0, 0, 25, [{"id": "body", "type": "circle", "radius": 5}]),
            t3("c", 0, 0, 0),
            t3("d", 0, 0, 30, [{"id": "body", "type": "capsule3d", "radius": 2, "length": 6}]),
        ]
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["a", "c"])
        self.assertEqual(hits[0]["hit_point"], {"x": 0.0, "y": 0.0, "z": 14.0})
        self.assertEqual(hits[0]["dimension"], "3d")
        self.assertEqual(hits[0]["distance"], 4.0)
        self.assertEqual(hits[1]["target_hurtbox_id"], "default")
        self.assertEqual(hits[1]["distance"], 10.0)
        self.assertEqual(hits[1]["dimension"], "3d")

    def test_p1_capsule3d_static_and_vertical_hurtbox(self):
        self.sys.register_attack_def(make_def(
            "cap_static", {"type": "capsule3d", "length": 20, "radius": 5},
            motion={"mode": "static"}, faction="opponents"))
        st = self.sys.start_attack({"attack_id": "cs", "def_id": "cap_static",
                                    "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                                    "position": {"x": 0, "y": 0, "z": 0},
                                    "direction_deg": 0, "elevation_deg": 0})
        self.assertTrue(st["ok"])
        hit_t = t3("vt", 15, 0, 0, [{"id": "body", "type": "capsule3d", "radius": 2, "length": 10}])
        miss_t = t3("far", 15, 30, 0, [{"id": "body", "type": "sphere", "radius": 2}])
        hits = self.sys.tick(0.01, [hit_t, miss_t])
        self.assertEqual([h["target_id"] for h in hits], ["vt"])
        self.assertEqual(hits[0]["hit_point"], {"x": 15.0, "y": 0.0, "z": 0.0})
        self.assertEqual(hits[0]["distance"], 15.0)

    def test_p1_capsule3d_linear_elevation_motion_and_hit(self):
        st = self.sys.start_attack({"attack_id": "c3", "def_id": "cap3",
                                    "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                                    "position": {"x": 0, "y": 0, "z": 10},
                                    "direction_deg": 0, "elevation_deg": -30})
        self.assertTrue(st["ok"])
        ts = [
            t3("hit", 10, 0, 7, [{"id": "body", "type": "sphere", "radius": 3}]),
            t3("miss", 10, 0, 30, [{"id": "body", "type": "sphere", "radius": 3}]),
        ]
        hits = self.sys.tick(1.0, ts)
        self.assertEqual([h["target_id"] for h in hits], ["hit"])
        self.assertEqual(hits[0]["dimension"], "3d")
        self.assertTrue(abs(hits[0]["distance"] - 2.4072638499159713) < 1e-9)
        v = self.sys.get_attack_view("c3")
        self.assertTrue(abs(v["position"]["x"] - 8.660254037844387) < 1e-9)
        self.assertTrue(abs(v["position"]["z"] - 5.0) < 1e-9)
        self.assertEqual(v["elevation_deg"], -30.0)
        q = self.sys.query_hits("c3", ts)
        self.assertEqual(q, [])
        self.assertEqual(self.sys.get_attack_view("c3")["elapsed"], 1.0)

    def test_p1_elevation_and_3d_position_validation(self):
        for elev in (-91, 91, "x"):
            r = self.sys.start_attack({"attack_id": "bad", "def_id": "cap3",
                                       "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                                       "elevation_deg": elev})
            self.assertEqual(r["error"], "invalid_position", elev)
        r = self.sys.start_attack({"attack_id": "p3", "def_id": "ball3",
                                   "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                                   "position": {"x": 1, "y": 2, "z": 3}})
        self.assertTrue(r["ok"])
        rp = self.sys.set_attack_position("p3", {"x": 4, "y": 5, "z": 6, "elevation_deg": 20})
        self.assertTrue(rp["ok"])
        self.assertEqual(rp["position"]["z"], 6.0)
        self.assertNotIn("elevation_deg", rp)
        rp2 = self.sys.set_attack_position("p3", {"x": 4, "y": 5, "z": 6, "elevation_deg": 100})
        self.assertEqual(rp2["error"], "invalid_position")
        self.assertEqual(self.sys.get_attack_view("p3")["position"]["z"], 6.0)

    def test_p1_2d_isolated_from_3d_hurtbox(self):
        self.sys.register_attack_def(make_def("c2", {"type": "circle", "radius": 12}, faction="opponents"))
        start(self.sys, "c2", 0, 0, 0, attack_id="two")
        ts = [t3("s3d", 5, 0, 0, [{"id": "b", "type": "sphere", "radius": 5}]),
              t3("c2d", 5, 0, 0, [{"id": "b", "type": "circle", "radius": 5}])]
        hits = self.sys.tick(0.01, ts)
        self.assertEqual([h["target_id"] for h in hits], ["c2d"])
        self.assertNotIn("dimension", hits[0])
        self.assertEqual(hits[0]["hit_point"], {"x": 5.0, "y": 0.0})
        v = self.sys.get_attack_view("two")
        self.assertEqual(v["position"], {"x": 0.0, "y": 0.0})
        self.assertEqual(v["source"], {"id": "hero", "team": "hero", "x": 0.0, "y": 0.0})
        self.assertNotIn("elevation_deg", v)
        self.assertEqual(v["split_depth"], 0)

    # P1-2 split
    def test_p1_split_validation_matrix(self):
        base = {"id": "sp", "shape": {"type": "circle", "radius": 5}}
        bad_splits = [
            {"trigger": "bad", "children": [{"def_id": "d1"}]},
            {"trigger": "on_hit", "children": []},
            {"trigger": "on_hit", "children": [{"def_id": "d1"}] * 9},
            {"trigger": "on_hit", "children": [{}]},
            {"trigger": "on_hit", "children": [{"def_id": "d1", "angle_offset_deg": "x"}]},
            {"trigger": "on_hit", "children": [{"def_id": "d1"}], "inherit_payload": 1},
            {"trigger": "on_hit", "children": [{"def_id": "d1"}], "spawn_at": "moon"},
            {"trigger": "on_hit", "children": [{"def_id": "d1"}], "extra": 1},
        ]
        for sp in bad_splits:
            d = dict(base)
            d["split"] = sp
            r = self.sys.register_attack_def(d)
            self.assertEqual(r.get("error"), "invalid_attack_def", sp)
        b1 = dict(base, id="sp_bad")
        b1["split"] = {"trigger": "on_hit", "children": [{"def_id": "d1"}]}
        r = self.sys.register_attack_def(b1)
        self.assertTrue(r["ok"])
        st = self.sys.start_attack({"attack_id": "sp_bad1", "def_id": "sp_bad",
                                    "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        self.assertEqual(st["error"], "unknown_attack_def")
        b2 = dict(base, id="sp_ok")
        b2["split"] = {"trigger": "on_hit", "children": [{"def_id": "bolt"}]}
        r = self.sys.register_attack_def(b2)
        self.assertTrue(r["ok"])
        self.assertEqual(r["def"]["split"]["spawn_at"], "attack")
        self.assertTrue(r["def"]["split"]["inherit_payload"])

    def test_p1_split_on_hit_spawn_at_hit_point(self):
        self.sys.register_attack_def(make_def("child", {"type": "circle", "radius": 4},
                                              motion={"mode": "linear", "speed": 10},
                                              lifetime_seconds=2.0, max_distance=40.0,
                                              faction="opponents", payload={"damage": 1}))
        self.sys.register_attack_def(make_def(
            "parent", {"type": "circle", "radius": 15}, motion={"mode": "static"},
            stop_on_first_hit=True, faction="opponents", payload={"damage": 7},
            split={"trigger": "on_hit", "spawn_at": "hit_point", "inherit_payload": True,
                   "children": [{"def_id": "child", "angle_offset_deg": -20},
                                {"def_id": "child", "angle_offset_deg": 20}]}))
        st = self.sys.start_attack({"attack_id": "par", "def_id": "parent",
                                    "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                                    "direction_deg": 0})
        self.assertTrue(st["ok"])
        ts = [target("t", 20, 0, [{"id": "body", "type": "circle", "radius": 5}])]
        hits = self.sys.tick(0.01, ts)
        self.assertEqual(len(hits), 1)
        self.assertEqual(hits[0]["target_id"], "t")
        self.assertFalse(self.sys.has_attack("par"))
        self.assertTrue(self.sys.has_attack("atk_1"))
        self.assertTrue(self.sys.has_attack("atk_2"))
        c1 = self.sys.get_attack_view("atk_1")
        c2 = self.sys.get_attack_view("atk_2")
        self.assertEqual(c1["split_depth"], 1)
        self.assertEqual(c1["position"], {"x": 20.0, "y": 0.0})
        self.assertEqual(c1["direction_deg"], 340.0)
        self.assertEqual(c2["direction_deg"], 20.0)
        self.assertEqual(c1["payload"], {"damage": 7})
        self.assertEqual(c1["lifetime_seconds"], 2.0)
        evs = self.sys.drain_events()
        self.assertEqual([e["type"] for e in evs], [
            "attack_started", "attack_hit", "attack_split", "attack_started",
            "attack_started", "attack_stopped", "attack_ended"])
        sp = evs[2]["payload"]
        self.assertEqual(sp["parent_attack_id"], "par")
        self.assertEqual(sp["trigger"], "on_hit")
        self.assertEqual(sp["child_attack_ids"], ["atk_1", "atk_2"])
        self.assertEqual(sp["child_def_ids"], ["child", "child"])
        self.assertEqual(sp["position"], {"x": 20.0, "y": 0.0})
        self.assertEqual(sp["split_depth"], 1)
        self.assertEqual(evs[5]["payload"]["reason"], "first_hit")
        self.assertEqual(evs[6]["payload"]["reason"], "stopped_on_hit")
        self.assertEqual(self.sys.get_summary()["split_children_spawned"], 2)
        hits2 = self.sys.tick(0.1, ts)
        self.assertEqual(len(hits2), 2)
        self.assertTrue(all(h["target_id"] == "t" for h in hits2))
        self.assertTrue(all(abs(h["distance"] - 1.0) < 1e-9 for h in hits2))

    def test_p1_split_on_hit_spawn_at_attack_and_payload_switch(self):
        self.sys.register_attack_def(make_def("ch", {"type": "circle", "radius": 4},
                                              motion={"mode": "linear", "speed": 10},
                                              faction="opponents", payload={"damage": 3}))
        self.sys.register_attack_def(make_def(
            "par", {"type": "circle", "radius": 15}, motion={"mode": "static"},
            stop_on_first_hit=True, faction="opponents", payload={"damage": 99},
            split={"trigger": "on_hit", "spawn_at": "attack", "inherit_payload": False,
                   "children": [{"def_id": "ch"}]}))
        self.sys.start_attack({"attack_id": "p", "def_id": "par",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "direction_deg": 0})
        self.sys.tick(0.01, [target("t", 20, 0, [{"id": "body", "type": "circle", "radius": 5}])])
        self.assertFalse(self.sys.has_attack("p"))
        c = self.sys.get_attack_view("atk_1")
        self.assertEqual(c["position"], {"x": 0.0, "y": 0.0})
        self.assertEqual(c["payload"], {"damage": 3})

    def test_p1_split_on_end_and_manual_end_not_trigger(self):
        self.sys.register_attack_def(make_def("ch", {"type": "circle", "radius": 4},
                                              motion={"mode": "linear", "speed": 10},
                                              faction="opponents"))
        for trig in ("on_end", "on_stop", "on_hit"):
            did = "par_" + trig
            self.sys.register_attack_def(make_def(
                did, {"type": "circle", "radius": 5}, motion={"mode": "static"},
                lifetime_seconds=0.1, faction="opponents",
                split={"trigger": trig, "children": [{"def_id": "ch"}]}))
        self.sys.start_attack({"attack_id": "pe", "def_id": "par_on_end",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        self.sys.tick(0.1, [])
        self.assertFalse(self.sys.has_attack("pe"))
        self.assertTrue(self.sys.has_attack("atk_1"))
        self.sys.end_attack("atk_1", "cleanup")
        self.sys.start_attack({"attack_id": "ps", "def_id": "par_on_stop",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        self.sys.end_attack("ps", "manual")
        self.assertFalse(self.sys.has_attack("atk_2"))
        self.sys.start_attack({"attack_id": "pe2", "def_id": "par_on_hit",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        self.sys.tick(0.1, [])
        self.assertFalse(self.sys.has_attack("atk_2"))

    def test_p1_split_depth_and_max_attacks_limit(self):
        self.sys.register_attack_def(make_def("grand", {"type": "circle", "radius": 10},
                                              motion={"mode": "static"}, faction="opponents"))
        self.sys.register_attack_def(make_def(
            "mid", {"type": "circle", "radius": 10}, motion={"mode": "static"},
            stop_on_first_hit=True, faction="opponents",
            split={"trigger": "on_hit", "children": [{"def_id": "grand"}]}))
        self.sys.register_attack_def(make_def(
            "top", {"type": "circle", "radius": 10}, motion={"mode": "static"},
            stop_on_first_hit=True, faction="opponents",
            split={"trigger": "on_hit", "children": [{"def_id": "mid"}]}))
        self.sys.start_attack({"attack_id": "d0", "def_id": "top",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        ts = [target("t", 10, 0, [{"id": "body", "type": "circle", "radius": 3}])]
        self.sys.tick(0.01, ts)
        self.assertEqual(self.sys.get_attack_view("atk_1")["split_depth"], 1)
        self.sys.tick(0.01, ts)
        self.assertEqual(self.sys.get_attack_view("atk_2")["split_depth"], 2)
        self.sys.tick(0.01, ts)
        self.assertTrue(self.sys.has_attack("atk_2"))
        self.assertFalse(self.sys.has_attack("atk_3"))
        self.assertEqual(self.sys.get_summary()["split_children_spawned"], 2)
        s2 = gm.create_attack_hit_system({"max_attacks": 2})
        s2.register_attack_def(make_def("ch2", {"type": "circle", "radius": 2},
                                        motion={"mode": "static"}, faction="opponents"))
        s2.register_attack_def(make_def(
            "par2", {"type": "circle", "radius": 15}, motion={"mode": "static"},
            stop_on_first_hit=True, faction="opponents",
            split={"trigger": "on_hit", "children": [{"def_id": "ch2"}, {"def_id": "ch2"}, {"def_id": "ch2"}]}))
        s2.start_attack({"attack_id": "p2", "def_id": "par2",
                         "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        s2.tick(0.01, [target("t", 10, 0, [{"id": "body", "type": "circle", "radius": 3}])])
        self.assertEqual(s2.get_summary()["active_attacks"], 1)
        self.assertEqual(s2.get_summary()["split_children_spawned"], 1)

    # P1-3 blockers
    def test_p1_blockers_validation_matrix(self):
        bad = [
            "x", [1], [{"id": "w", "type": "hex", "x": 0, "y": 0}],
            [{"id": "w", "type": "rect", "x": 0, "y": 0, "width": 0, "height": 5}],
            [{"id": "w", "type": "rect", "x": 0, "y": 0, "width": 5, "height": -1}],
            [{"id": "w", "type": "circle", "x": 0, "y": 0, "radius": 0}],
            [{"id": "w", "type": "circle", "x": 0, "y": 0, "radius": 1, "width": 2}],
            [{"id": "w", "type": "segment", "x1": 0, "y1": 0, "x2": 1, "y2": 1, "x3": 0}],
            [{"id": "w", "type": "segment", "x1": 0, "y1": 0, "x2": 0, "y2": 0}],
            [{"id": "", "type": "circle", "x": 0, "y": 0, "radius": 1}],
        ]
        self.sys.start_attack({"attack_id": "b", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        for bl in bad:
            r = self.sys.tick(0.1, [], bl)
            self.assertEqual(r.get("error"), "invalid_blocker", bl)
        self.assertEqual(self.sys.get_summary()["failed_ticks"], len(bad))
        dup = [{"id": "w", "type": "circle", "x": 5, "y": 0, "radius": 1},
               {"id": "w", "type": "circle", "x": 6, "y": 0, "radius": 1}]
        self.assertEqual(self.sys.tick(0.1, [], dup)["error"], "invalid_blocker")
        ok = [{"id": "r1", "type": "rect", "x": 15, "y": 0, "width": 4, "height": 60},
              {"id": "c1", "type": "circle", "x": 20, "y": 0, "radius": 2},
              {"id": "s1", "type": "segment", "x1": 30, "y1": -5, "x2": 30, "y2": 5}]
        self.assertEqual(self.sys.tick(0.01, [], ok), [])
        self.assertEqual(self.sys.get_summary()["failed_ticks"], len(bad) + 1)

    def test_p1_blocker_rect_stops_bolt_and_hits_before_wall(self):
        self.sys.start_attack({"attack_id": "b", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "position": {"x": 0, "y": 0}, "direction_deg": 0,
                               "payload": {"damage": 5}})
        ts = [target("before", 11, 0, [{"id": "body", "type": "circle", "radius": 4}]),
              target("behind", 25, 0, [{"id": "body", "type": "circle", "radius": 4}])]
        wall = [{"id": "wall", "type": "rect", "x": 15, "y": 0, "width": 4, "height": 60}]
        hits = self.sys.tick(1.0, ts, wall)
        self.assertEqual([h["target_id"] for h in hits], ["before"])
        self.assertFalse(self.sys.has_attack("b"))
        evs = self.sys.drain_events()
        self.assertEqual([e["type"] for e in evs], [
            "attack_started", "attack_hit", "attack_stopped", "attack_ended"])
        self.assertEqual(evs[2]["payload"]["reason"], "blocked")
        self.assertEqual(evs[2]["payload"]["blocker_id"], "wall")
        self.assertEqual(evs[3]["payload"]["reason"], "blocked")
        self.assertTrue(evs[3]["payload"]["stopped"])
        self.assertEqual(evs[3]["payload"]["blocker_id"], "wall")
        s = self.sys.get_summary()
        self.assertEqual(s["blocked_stops"], 1)
        self.assertEqual(s["attacks_stopped"], 1)
        self.assertEqual(s["attacks_ended"], 1)

    def test_p1_blocker_circle_segment_pad_and_tie(self):
        self.sys.start_attack({"attack_id": "b", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "position": {"x": 0, "y": 0}, "direction_deg": 0})
        bl = [{"id": "seg", "type": "segment", "x1": 2, "y1": -50, "x2": 2, "y2": 50}]
        self.sys.tick(0.1, [], bl)
        self.assertFalse(self.sys.has_attack("b"))
        evs = self.sys.drain_events()
        self.assertEqual(evs[-1]["payload"]["blocker_id"], "seg")
        s2 = gm.create_attack_hit_system()
        s2.register_attack_def(make_def("bolt2", {"type": "circle", "radius": 3},
                                        motion={"mode": "linear", "speed": 20}, faction="opponents"))
        s2.start_attack({"attack_id": "t", "def_id": "bolt2",
                         "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        tie = [{"id": "b_first", "type": "circle", "x": 10, "y": 0, "radius": 2},
               {"id": "b_second", "type": "circle", "x": 10, "y": 0, "radius": 2}]
        s2.tick(1.0, [], tie)
        ev2 = s2.drain_events()
        self.assertEqual(ev2[-1]["payload"]["blocker_id"], "b_first")

    def test_p1_blocker_ignored_non_linear_and_inactive_still_blocked(self):
        self.sys.register_attack_def(make_def("st", {"type": "circle", "radius": 3},
                                              motion={"mode": "static"}, faction="opponents"))
        self.sys.start_attack({"attack_id": "st1", "def_id": "st",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        wall = [{"id": "wall", "type": "rect", "x": 0, "y": 0, "width": 100, "height": 100}]
        self.assertEqual(self.sys.tick(0.1, [], wall), [])
        self.assertTrue(self.sys.has_attack("st1"))
        self.sys.end_attack("st1")
        self.sys.drain_events()
        self.sys.start_attack({"attack_id": "bb", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "position": {"x": 0, "y": 0}, "direction_deg": 0, "active": False})
        self.sys.tick(1.0, [], wall)
        self.assertFalse(self.sys.has_attack("bb"))
        self.assertEqual(self.sys.get_summary()["blocked_stops"], 1)
        evs = self.sys.drain_events()
        self.assertEqual([e["type"] for e in evs], ["attack_started", "attack_stopped", "attack_ended"])

    # P1-4 snapshot / reconcile
    def test_p1_snapshot_export_shape_and_roundtrip(self):
        self.sys.start_attack({"attack_id": "arb", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "position": {"x": 0, "y": 0}, "direction_deg": 0})
        self.sys.register_attack_def(make_def("par", {"type": "circle", "radius": 15},
                                              motion={"mode": "static"}, stop_on_first_hit=True,
                                              faction="opponents",
                                              split={"trigger": "on_hit", "spawn_at": "hit_point",
                                                     "children": [{"def_id": "bolt"}]}))
        self.sys.start_attack({"attack_id": "par1", "def_id": "par",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "direction_deg": 0})
        ts = [target("t", 20, 0, [{"id": "body", "type": "circle", "radius": 5}])]
        self.sys.tick(0.1, ts)
        snap = self.sys.export_snapshot()
        self.assertEqual(snap["schema"], gm.SNAPSHOT_SCHEMA)
        self.assertEqual(snap["module_id"], gm.MODULE_ID)
        self.assertEqual(snap["version"], gm.VERSION)
        self.assertEqual(snap["revision"], self.sys.revision)
        self.assertEqual(snap["def_order"], ["bolt", "ball3", "cap3", "par"])
        self.assertEqual(sorted(snap.keys()), sorted([
            "schema", "module_id", "version", "revision", "config", "defs",
            "def_order", "attacks", "attack_order", "next_attack_seq", "counters"]))
        self.assertEqual(len(snap["attacks"]), 2)
        self.assertEqual(sorted(snap["counters"].keys()), sorted([
            "tick_calls", "failed_ticks", "total_events", "dropped_events",
            "attacks_started", "hits_total", "attacks_stopped", "attacks_ended",
            "split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total"]))
        s2 = gm.create_attack_hit_system()
        imp = s2.import_snapshot(copy.deepcopy(snap))
        self.assertTrue(imp["ok"])
        self.assertEqual(imp["revision"], snap["revision"])
        self.assertEqual(imp["attack_defs"], 4)
        self.assertEqual(imp["attacks"], 2)
        self.assertEqual(s2.drain_events(), [])
        self.assertEqual(s2._event_seq, 0)
        h1 = self.sys.tick(0.1, ts)
        h2 = s2.tick(0.1, ts)
        self.assertEqual([h["target_id"] for h in h1], [h["target_id"] for h in h2])
        self.assertEqual(s2.export_snapshot()["attacks"], self.sys.export_snapshot()["attacks"])
        v2 = s2.get_attack_view("arb")
        self.assertEqual(v2["position"], {"x": 4.0, "y": 0.0})
        self.assertEqual(v2["source"], {"id": "hero", "team": "hero", "x": 0.0, "y": 0.0})

    def test_p1_snapshot_validation_matrix(self):
        self.sys.start_attack({"attack_id": "a", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        self.sys.tick(0.1, [])
        self.sys.end_attack("a", "x")
        self.sys.start_attack({"attack_id": "b", "def_id": "ball3",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "position": {"x": 0, "y": 0, "z": 2}})
        snap = self.sys.export_snapshot()
        muts = []
        for key, val in (("schema", "bad"), ("module_id", "bad"), ("version", 1),
                         ("revision", -1), ("defs", "x"), ("def_order", []),
                         ("attacks", "x"), ("attack_order", []), ("next_attack_seq", 0),
                         ("counters", {}), ("config", {"max_attacks": 0})):
            s = copy.deepcopy(snap); s[key] = val; muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0].pop("split_done"); muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["source"].pop("z"); muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["position"].pop("z"); muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["hit_table"] = {"x": {"count": 0, "last_elapsed": 0}}; muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["elevation_deg"] = 99; muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["last_hit_point"] = {"x": 0, "y": 0, "z": 0, "w": 1}; muts.append(s)
        s = copy.deepcopy(snap); s["counters"]["reconciles_total"] = -1; muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["def_id"] = "missing"; muts.append(s)
        s = copy.deepcopy(snap); s["attacks"][0]["def_id"] = "ball3"; s["attacks"][0]["max_distance"] = 5; muts.append(s)
        s = copy.deepcopy(snap); s["attack_order"] = ["b", "b"]; muts.append(s)
        self.assertEqual(len(muts), 21)
        for i, bad in enumerate(muts):
            before = self.sys.export_snapshot()
            r = self.sys.import_snapshot(bad)
            self.assertEqual(r.get("error"), "invalid_snapshot", ("case", i))
            self.assertEqual(self.sys.export_snapshot(), before)
        self.assertEqual(self.sys.import_snapshot(None)["error"], "invalid_snapshot")

    def test_p1_snapshot_preserves_hit_table_and_split_state(self):
        self.sys.start_attack({"attack_id": "h", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                               "position": {"x": 0, "y": 0}, "direction_deg": 0})
        ts = [target("t", 8, 0, [{"id": "body", "type": "circle", "radius": 6}])]
        self.sys.tick(0.5, ts)
        snap = self.sys.export_snapshot()
        att = snap["attacks"][0]
        self.assertEqual(att["hit_table"], {"t": {"count": 1, "last_elapsed": 0.5}})
        self.assertEqual(att["unique_targets"], ["t"])
        self.assertEqual(att["total_hits"], 1)
        self.assertEqual(att["last_hit_point"], {"x": 8.0, "y": 0.0})
        self.assertEqual(att["source"], {"id": "hero", "team": "hero", "x": 0.0, "y": 0.0, "z": 0.0})
        self.assertEqual(att["position"], {"x": 10.0, "y": 0.0, "z": 0.0})
        s2 = gm.create_attack_hit_system()
        self.assertTrue(s2.import_snapshot(snap)["ok"])
        v = s2.get_attack_view("h")
        self.assertEqual(v["hit_table"]["t"]["count"], 1)
        self.assertEqual(v["revision"], att["revision"])
        self.assertEqual(s2.tick(0.01, ts), [])

    def test_p1_reconcile_prediction_success_and_continue(self):
        init = {"attack_id": "r1", "def_id": "bolt",
                "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"},
                "position": {"x": 0, "y": 0}, "direction_deg": 0}
        srv = gm.create_attack_hit_system()
        srv.register_attack_def(make_def("bolt", {"type": "circle", "radius": 3},
                                         motion={"mode": "linear", "speed": 20},
                                         lifetime_seconds=5.0, max_distance=100.0, faction="opponents"))
        srv.start_attack(init)
        srv.tick(0.5, [])
        snap = srv.export_snapshot()
        pred = gm.create_attack_hit_system()
        pred.register_attack_def(make_def("bolt", {"type": "circle", "radius": 3},
                                          motion={"mode": "linear", "speed": 20},
                                          lifetime_seconds=5.0, max_distance=100.0, faction="opponents"))
        frames = [
            {"dt": 0.1, "targets": []},
            {"dt": 0.5, "targets": [target("far", 20, 0, [{"id": "body", "type": "circle", "radius": 5}])]},
        ]
        rec = pred.reconcile_prediction(snap, frames, {"collect_events": True})
        self.assertTrue(rec["ok"])
        self.assertEqual(rec["frames_replayed"], 2)
        self.assertEqual([h["target_id"] for h in rec["hits"]], ["far"])
        self.assertEqual(rec["server_revision"], snap["revision"])
        self.assertEqual(rec["revision"], snap["revision"] + 2)
        self.assertEqual([e["type"] for e in rec["replay_events"]], ["attack_hit"])
        self.assertEqual(rec["attacks"], 1)
        self.assertEqual(pred.get_summary()["reconciles_total"], 1)
        self.assertEqual(pred.get_summary()["replay_frames_total"], 2)
        s2 = gm.create_attack_hit_system()
        s2.import_snapshot(snap)
        s2.tick(0.1, [])
        h_ref = s2.tick(0.5, [target("far", 20, 0, [{"id": "body", "type": "circle", "radius": 5}])])
        self.assertEqual([h["target_id"] for h in h_ref], ["far"])
        self.assertTrue(s2.has_attack("r1"))

    def test_p1_reconcile_collect_events_false_and_empty_frames(self):
        init = {"attack_id": "r1", "def_id": "bolt",
                "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}}
        srv = gm.create_attack_hit_system()
        srv.register_attack_def(make_def("bolt", {"type": "circle", "radius": 3},
                                         motion={"mode": "linear", "speed": 20}, faction="opponents"))
        srv.start_attack(init)
        snap = srv.export_snapshot()
        pred = gm.create_attack_hit_system()
        frames = [{"dt": 0.5, "targets": [target("near", 10, 0, [{"id": "b", "type": "circle", "radius": 10}])]}]
        rec = pred.reconcile_prediction(snap, frames, {"collect_events": False})
        self.assertTrue(rec["ok"])
        self.assertEqual(rec["replay_events"], [])
        self.assertEqual(len(pred._events), 1)
        evs = pred.drain_events()
        self.assertEqual([e["type"] for e in evs], ["attack_hit"])
        rec2 = pred.reconcile_prediction(snap, [], None)
        self.assertTrue(rec2["ok"])
        self.assertEqual(rec2["frames_replayed"], 0)
        self.assertEqual(rec2["hits"], [])
        self.assertEqual(rec2["replay_events"], [])
        self.assertEqual(pred.get_summary()["reconciles_total"], 1)
        self.assertEqual(pred.get_summary()["replay_frames_total"], 0)

    def test_p1_reconcile_prevalidation_is_atomic(self):
        srv = gm.create_attack_hit_system()
        srv.register_attack_def(make_def("bolt", {"type": "circle", "radius": 3},
                                         motion={"mode": "linear", "speed": 20}, faction="opponents"))
        snap = srv.export_snapshot()
        srv.start_attack({"attack_id": "b", "def_id": "bolt",
                          "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        srv.tick(0.1, [])
        before = srv.export_snapshot()
        t_ok = [target("t", 5, 0, [{"id": "b", "type": "circle", "radius": 2}])]
        cases = [
            (snap, "x", None, "invalid_argument"),
            (snap, [{"dt": 0.1}], "bad", "invalid_argument"),
            (snap, [{"dt": 0.1, "raw": 1}], None, "invalid_argument"),
            (snap, [{"dt": -1}], None, "invalid_dt"),
            (snap, [{"dt": "x"}], None, "invalid_dt"),
            (snap, [{"dt": 0.1, "targets": "bad"}], None, "invalid_target"),
            (snap, [{"dt": 0.1, "blockers": "bad"}], None, "invalid_blocker"),
            (snap, [{"dt": 0.1, "blockers": [{"id": "w", "type": "circle"}]}], None, "invalid_blocker"),
            (None, [{"dt": 0.1}], None, "invalid_snapshot"),
        ]
        for sn, frames, opts, code in cases:
            r = srv.reconcile_prediction(sn, frames, opts)
            self.assertEqual(r.get("error"), code, (frames, opts))
            self.assertEqual(srv.export_snapshot(), before)
            self.assertEqual(srv.get_summary()["reconciles_total"], 0)
        for bad_opt in ({"collect_events": 1}, {"extra": 1}):
            r = srv.reconcile_prediction(snap, [{"dt": 0.1}], bad_opt)
            self.assertEqual(r.get("error"), "invalid_argument", bad_opt)
        r = srv.reconcile_prediction(snap, [{"dt": 0.1, "targets": t_ok}], {})
        self.assertTrue(r["ok"])

    def test_p1_reset_runtime_clears_new_counters_keeps_defs(self):
        self.sys.start_attack({"attack_id": "b", "def_id": "bolt",
                               "source": {"id": "hero", "x": 0, "y": 0, "team": "hero"}})
        self.sys.tick(1.0, [], [{"id": "w", "type": "circle", "x": 5, "y": 0, "radius": 2}])
        self.sys.reconcile_prediction(self.sys.export_snapshot(), [], None)
        self.assertEqual(self.sys.get_summary()["blocked_stops"], 1)
        r = self.sys.reset_runtime()
        self.assertTrue(r["ok"])
        s = self.sys.get_summary()
        for k in ("split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total"):
            self.assertEqual(s[k], 0, k)
        self.assertEqual(s["active_attacks"], 0)
        self.assertEqual(s["attack_defs"], 3)
        self.sys.reset()
        self.assertEqual(self.sys.get_summary()["attack_defs"], 0)

    def test_p1_demo_run_p1_scenarios(self):
        out = gm.demo_run()
        p1 = out["p1_scenarios"]
        self.assertEqual(set(p1.keys()), {"3d_sphere", "3d_capsule", "split", "blocked", "reconcile", "summary"})
        self.assertEqual([h["target_id"] for h in p1["3d_sphere"]["hits"]], ["t3d_a", "t3d_c"])
        self.assertEqual(p1["3d_sphere"]["hit_dimensions"], ["3d", "3d"])
        self.assertEqual([h["target_id"] for h in p1["3d_capsule"]["hits"]], ["cap_hit"])
        self.assertEqual(p1["split"]["active_after"], 2)
        self.assertIn("attack_split", p1["split"]["events"])
        self.assertEqual([h["target_id"] for h in p1["blocked"]["hits"]], ["before_wall"])
        self.assertEqual(p1["reconcile"]["events"], ["attack_hit", "attack_stopped", "attack_ended"])
        self.assertEqual(p1["summary"]["split_children_spawned"], 2)
        self.assertEqual(p1["summary"]["blocked_stops"], 1)
        json.dumps(out)


if __name__ == "__main__":
    unittest.main(verbosity=2)