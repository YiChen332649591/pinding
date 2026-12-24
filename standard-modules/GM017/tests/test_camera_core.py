#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM017 摄像机核心 · Python 验收测试（AC-01 ~ AC-17）。"""
import copy
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
CORE_DIR = os.path.join(HERE, "..", "standard", "python")
sys.path.insert(0, os.path.abspath(CORE_DIR))
import main as gm017  # noqa: E402


def dot(a, b):
    return a["x"] * b["x"] + a["y"] * b["y"]


class CameraCoreTests(unittest.TestCase):
    def assertNear(self, a, b, tol=1e-9):
        self.assertTrue(abs(a - b) <= tol, "%r != %r (tol %r)" % (a, b, tol))

    def assertRectNear(self, rect, expected, tol=1e-9):
        for key in ("x", "y", "width", "height"):
            self.assertNear(rect[key], expected[key], tol)

    def assertFailureZeroSideEffects(self, cam, fn, code):
        before_view = cam.get_view()
        before_summary = cam.get_summary()
        before_events = copy.deepcopy(cam._events)
        res = fn()
        self.assertFalse(res["ok"], res)
        self.assertEqual(res["error"], code, res)
        self.assertEqual(cam.get_view(), before_view)
        self.assertEqual(cam.get_summary(), before_summary)
        self.assertEqual(cam._events, before_events)

    # AC-01
    def test_01_default_construction_and_projection(self):
        cam = gm017.create_camera()
        view = cam.get_view()
        self.assertEqual(view["viewport"], {"width": 1280, "height": 720})
        self.assertEqual(view["base"], {"x": 0, "y": 0})
        self.assertEqual(view["effective"], {"x": 0, "y": 0})
        self.assertEqual(view["zoom"], 1)
        self.assertEqual(view["mode"], "fixed")
        self.assertIsNone(view["bounds"])
        self.assertEqual(view["target_id"], None)
        self.assertEqual(view["bounds_hit"], {"x": False, "y": False})
        self.assertEqual(view["snap"], "none")
        self.assertEqual(view["effects"], [])
        self.assertEqual(view["revision"], 0)
        self.assertRectNear(view["visible_rect"], {"x": -640, "y": -360, "width": 1280, "height": 720})
        p = cam.world_to_screen({"x": 0, "y": 0})
        self.assertTrue(p["ok"])
        self.assertNear(p["x"], 640)
        self.assertNear(p["y"], 360)
        w = cam.screen_to_world({"x": p["x"], "y": p["y"]})
        self.assertNear(w["x"], 0)
        self.assertNear(w["y"], 0)
        self.assertEqual(cam.drain_events(), [])
        summary = cam.get_summary()
        self.assertEqual(summary["tick_count"], 0)
        self.assertEqual(summary["cull_count"], 0)
        self.assertEqual(summary["pending_event_count"], 0)
        self.assertEqual(summary["effect_count"], 0)
        self.assertFalse(summary["has_bounds"])

    # AC-01 / 7.1
    def test_02_create_config_validation_throws_invalid_config(self):
        bad_configs = [
            None,
            [],
            "x",
            {"unknown": 1},
            {"viewport": None},
            {"viewport": {"width": 0, "height": 100}},
            {"viewport": {"width": 100, "height": -1}},
            {"viewport": {"width": 100, "height": 100, "extra": 1}},
            {"position": {"x": float("nan"), "y": 0}},
            {"zoom": 0},
            {"zoom": 10},
            {"zoom": 0.1, "zoom_min": 0.25},
            {"zoom_min": 3, "zoom_max": 2},
            {"zoom_smoothing": -1},
            {"mode": "zoom"},
            {"mode": None},
            {"follow": None},
            {"follow": {"unknown": 1}},
            {"follow": {"smoothing": -1}},
            {"follow": {"deadzone": {"width": -1}}},
            {"follow": {"offset": {"x": "a"}}},
            {"follow": {"teleport_distance": -1}},
            {"bounds": {"x": 0, "y": 0, "width": -1, "height": 10}},
            {"bounds": {"x": 0, "y": 0, "width": 10}},
            {"bounds": {"x": 0, "y": 0, "width": 10, "height": 10, "z": 0}},
            {"bounds_behavior": "push"},
            {"snap": "integer"},
            {"snap": "maybe"},
            {"cull_margin": -1},
            {"cull_margin": None},
        ]
        for raw in bad_configs:
            with self.subTest(raw=raw):
                with self.assertRaises(gm017.CameraError) as ctx:
                    gm017.create_camera(raw)
                self.assertEqual(ctx.exception.code, "invalid_config")
        # 显式 null 与省略不同：无参合法
        self.assertEqual(gm017.create_camera().get_view()["mode"], "fixed")

    def test_03_create_partial_nested_defaults_and_initial_no_events(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800},
            "position": {"x": 10},
            "follow": {"smoothing": 4},
            "bounds": None,
        })
        view = cam.get_view()
        self.assertEqual(view["viewport"], {"width": 800, "height": 720})
        self.assertEqual(view["base"], {"x": 10, "y": 0})
        self.assertEqual(view["mode"], "fixed")
        self.assertIsNone(view["bounds"])
        self.assertEqual(cam.drain_events(), [])
        self.assertEqual(view["revision"], 0)

    # AC-02
    def test_04_set_viewport_and_projection_roundtrip_matrix(self):
        cam = gm017.create_camera()
        r = cam.set_viewport({"width": 800, "height": 600})
        self.assertTrue(r["ok"] and r["changed"])
        self.assertEqual(cam.get_view()["visible_rect"], {"x": -400, "y": -300, "width": 800, "height": 600})
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["type"], "camera_viewport_changed")
        self.assertEqual(ev[-1]["payload"], {"width": 800, "height": 600})
        # 同值无变化
        rev = cam.get_view()["revision"]
        r2 = cam.set_viewport({"width": 800, "height": 600})
        self.assertFalse(r2["changed"])
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertEqual(cam.drain_events(), [])
        # 多组合互逆
        cam.set_position(123.5, -77.25)
        for zoom in (0.25, 0.5, 1, 2.7, 4):
            cam.set_zoom(zoom)
            for vp in ({"width": 800, "height": 600}, {"width": 1280, "height": 720}, {"width": 375, "height": 667}):
                cam.set_viewport(vp)
                for p in ({"x": 0, "y": 0}, {"x": 321.25, "y": -88.5}, {"x": -999, "y": 1500}):
                    s = cam.world_to_screen(p)
                    w = cam.screen_to_world({"x": s["x"], "y": s["y"]})
                    self.assertNear(w["x"], p["x"], 1e-7)
                    self.assertNear(w["y"], p["y"], 1e-7)
                view = cam.get_view()
                self.assertNear(view["visible_rect"]["width"], vp["width"] / zoom, 1e-7)
                self.assertNear(view["visible_rect"]["height"], vp["height"] / zoom, 1e-7)
                self.assertNear(view["render"]["scale"], zoom)
                self.assertNear(view["render"]["offset_x"], vp["width"] / 2 - view["effective"]["x"] * zoom)
                self.assertNear(view["render"]["offset_y"], vp["height"] / 2 - view["effective"]["y"] * zoom)

    def test_05_set_viewport_invalid_zero_side_effects(self):
        cam = gm017.create_camera({"viewport": {"width": 800, "height": 600}})
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_viewport(None), "invalid_argument")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_viewport({"width": 800}), "invalid_viewport")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_viewport({"width": 0, "height": 600}), "invalid_viewport")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_viewport({"width": 800, "height": 600, "dpr": 2}), "invalid_viewport")

    # AC-02 / 7.1 边界
    def test_06_bounds_clamp_zoom_aware_and_small_bounds_center(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "bounds": {"x": 0, "y": 0, "width": 2000, "height": 1000},
        })
        cam.set_position(0, 0)
        self.assertEqual(cam.get_view()["base"], {"x": 400, "y": 300})
        cam.set_position(5000, 5000)
        self.assertEqual(cam.get_view()["base"], {"x": 1600, "y": 700})
        ev = cam.drain_events()
        hit = ev[-1]
        self.assertEqual(hit["type"], "camera_bounds_hit")
        self.assertEqual(hit["payload"]["axes"], ["x", "y"])
        # zoom 2 -> hw 200 hh 150 => x in [200,1800], y in [150,850]
        cam.set_zoom(2)
        self.assertEqual(cam.get_view()["base"], {"x": 1600, "y": 700})
        cam.set_position(1900, 900)
        self.assertEqual(cam.get_view()["base"], {"x": 1800, "y": 850})
        # 边界比视口小：对应轴居中
        cam2 = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "bounds": {"x": 10, "y": 20, "width": 100, "height": 50},
        })
        self.assertEqual(cam2.get_view()["base"], {"x": 0, "y": 0})  # 创建时 base=config.position，不隐式夹紧
        cam2.tick(0.1)
        self.assertEqual(cam2.get_view()["base"], {"x": 60, "y": 45})
        cam2.set_position(999, 999)
        self.assertEqual(cam2.get_view()["base"], {"x": 60, "y": 45})

    def test_07_bounds_none_behavior_and_switch_clamp(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "bounds_behavior": "none",
            "bounds": {"x": 0, "y": 0, "width": 1000, "height": 800},
        })
        self.assertEqual(cam.get_view()["base"], {"x": 0, "y": 0})
        cam.set_position(-500, -500)
        self.assertEqual(cam.get_view()["base"], {"x": -500, "y": -500})
        r = cam.set_bounds_behavior("clamp")
        self.assertTrue(r["changed"])
        self.assertEqual(cam.get_view()["base"], {"x": 400, "y": 300})
        ev = cam.drain_events()
        self.assertEqual([e["type"] for e in ev], ["camera_bounds_hit"])
        self.assertEqual(ev[0]["payload"]["axes"], ["x", "y"])
        # 切回 none 不移动
        cam.set_bounds_behavior("none")
        self.assertEqual(cam.get_view()["base"], {"x": 400, "y": 300})
        self.assertEqual(cam.drain_events(), [])
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_bounds_behavior("bounce"), "invalid_config")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_bounds_behavior(None), "invalid_argument")

    def test_08_set_bounds_event_and_net_unchanged_no_hit(self):
        cam = gm017.create_camera({"viewport": {"width": 800, "height": 600}, "position": {"x": 500, "y": 500}})
        r = cam.set_bounds({"x": 0, "y": 0, "width": 1000, "height": 1000})
        self.assertTrue(r["changed"])
        # zoom 1: hw 400 hh 300; x in [400,600] y in [300,700], pos 500,500 inside -> no hit
        ev = cam.drain_events()
        self.assertEqual([e["type"] for e in ev], ["camera_bounds_changed"])
        self.assertEqual(cam.get_view()["bounds_hit"], {"x": False, "y": False})
        cam.set_position(900, 500)  # clamps to 600
        rev = cam.get_view()["revision"]
        self.assertEqual(cam.get_view()["base"]["x"], 600)
        self.assertEqual(cam.get_view()["bounds_hit"], {"x": True, "y": False})
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["type"], "camera_bounds_hit")
        self.assertEqual(ev[-1]["payload"]["axes"], ["x"])
        # 再次请求越界但夹紧回原位：净状态不变
        before_events = copy.deepcopy(cam._events)
        r2 = cam.set_position(2000, 500)
        self.assertFalse(r2["changed"])
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertEqual(cam.get_view()["base"]["x"], 600)
        self.assertEqual(cam._events, before_events)
        # 清空边界
        r3 = cam.set_bounds(None)
        self.assertTrue(r3["changed"])
        self.assertIsNone(cam.get_view()["bounds"])
        self.assertFalse(cam.get_summary()["has_bounds"])
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["type"], "camera_bounds_changed")
        self.assertIsNone(ev[-1]["payload"]["bounds"])

    # AC-03
    def test_09_manual_position_and_pan_world_screen(self):
        cam = gm017.create_camera({"mode": "manual", "viewport": {"width": 800, "height": 600}})
        r = cam.set_position(100, 50)
        self.assertTrue(r["changed"])
        self.assertEqual(cam.get_view()["base"], {"x": 100, "y": 50})
        self.assertEqual(cam.get_view()["mode"], "manual")
        self.assertEqual(cam.world_to_screen({"x": 100, "y": 50})["x"], 400)
        cam.set_zoom(2)
        cam.drain_events()
        r = cam.pan_by(100, -50, {"space": "screen"})
        self.assertEqual(cam.get_view()["base"], {"x": 150, "y": 25})
        self.assertEqual(cam.get_view()["mode"], "manual")
        r = cam.pan_by(10, 20)
        self.assertEqual(cam.get_view()["base"], {"x": 160, "y": 45})
        # 零位移不变
        rev = cam.get_view()["revision"]
        r = cam.pan_by(0, 0)
        self.assertFalse(r["changed"])
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertEqual(cam.drain_events(), [])
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_position(float("inf"), 0), "invalid_position")
        self.assertFailureZeroSideEffects(cam, lambda: cam.pan_by("a", 0), "invalid_position")
        self.assertFailureZeroSideEffects(cam, lambda: cam.pan_by(1, 1, {"space": "local"}), "invalid_argument")
        self.assertFailureZeroSideEffects(cam, lambda: cam.pan_by(1, 1, {"foo": 1}), "invalid_argument")

    # AC-04 / AC-05
    def test_10_follow_smoothing_formula_and_deadzone(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "position": {"x": 0, "y": 0},
            "mode": "follow",
            "follow": {"smoothing": 8, "deadzone": {"width": 0, "height": 0}, "offset": {"x": 0, "y": 0}},
        })
        cam.set_target({"target_id": "p", "x": 100, "y": 40})
        cam.drain_events()
        res = cam.tick(0.1)
        alpha = 1 - math.exp(-8 * 0.1)
        self.assertNear(res["base"]["x"], 100 * alpha)
        self.assertNear(res["base"]["y"], 40 * alpha)
        self.assertEqual(cam.get_view()["revision"], 2)  # set_target(1) + tick(1)
        # 死区：目标在死区内保持不动
        cam2 = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "mode": "follow",
            "follow": {"smoothing": 8, "deadzone": {"width": 100, "height": 60}, "offset": {"x": 0, "y": 0}},
        })
        cam2.set_target({"target_id": "p", "x": 20, "y": 10})
        cam2.drain_events()
        r = cam2.tick(0.5)
        self.assertEqual(r["base"], {"x": 0, "y": 0})
        self.assertFalse(r["changed"])
        # 超出死区：desired = base + (focus - 最近边界)
        cam2.set_target({"target_id": "p", "x": 80, "y": 40})
        cam2.tick(0.5)
        alpha2 = 1 - math.exp(-4)
        self.assertNear(cam2.get_view()["base"]["x"], (80 - 50) * alpha2)  # desired 30
        self.assertNear(cam2.get_view()["base"]["y"], (40 - 30) * alpha2)  # desired 10

    def test_11_follow_offsets_and_dt_zero_and_smoothing_zero(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "mode": "follow",
            "follow": {"smoothing": 0, "offset": {"x": 0, "y": 0}, "deadzone": {"width": 100, "height": 60, "offset_x": 0, "offset_y": 0}},
        })
        cam.set_target({"target_id": "p", "x": 20, "y": 10})
        cam.drain_events()
        # dt=0 不改变值但计数
        r = cam.tick(0)
        self.assertFalse(r["changed"])
        self.assertEqual(r["base"], {"x": 0, "y": 0})
        self.assertEqual(cam.get_summary()["tick_count"], 1)
        # 死区内即使 offset 非零也不漂移：focus 在死区内 desired=base
        cam2 = gm017.create_camera({
            "mode": "follow",
            "follow": {"smoothing": 0, "deadzone": {"width": 100, "height": 100, "offset_x": 10, "offset_y": -10}, "offset": {"x": 15, "y": 5}},
        })
        cam2.set_target({"target_id": "p", "x": 0, "y": 0})
        cam2.tick(0.1)
        self.assertEqual(cam2.get_view()["base"], {"x": 0, "y": 0})
        # 死区中心 (10,-10) 范围 x [50? no: 10±50 => -40..60], focus 15,5 在内部 -> 不动
        cam2.set_target({"target_id": "p", "x": 100, "y": 0})  # focus 115,5
        cam2.tick(0.1)
        # desired = base + (115 - 60) = 55, y 内
        self.assertEqual(cam2.get_view()["base"], {"x": 55, "y": 0})

    def test_12_follow_without_target_and_non_follow_modes(self):
        cam = gm017.create_camera({"mode": "follow"})
        cam.tick(0.2)
        self.assertEqual(cam.get_view()["base"], {"x": 0, "y": 0})
        cam.set_target({"target_id": "p", "x": 100, "y": 100})
        cam.set_mode("fixed")
        cam.drain_events()
        cam.tick(0.5)
        self.assertEqual(cam.get_view()["base"], {"x": 0, "y": 0})
        for mode in ("manual", "scripted"):
            cam.set_mode(mode)
            cam.tick(0.5)
            self.assertEqual(cam.get_view()["base"], {"x": 0, "y": 0})
        cam.set_target(None)
        self.assertEqual(cam.get_view()["target_id"], None)
        cam.set_mode("follow")
        cam.tick(0.5)
        self.assertEqual(cam.get_view()["base"], {"x": 0, "y": 0})

    def test_13_follow_teleport_snap_event(self):
        cam = gm017.create_camera({
            "mode": "follow",
            "follow": {"smoothing": 8, "teleport_distance": 300, "deadzone": {"width": 0, "height": 0}},
        })
        cam.set_target({"target_id": "p", "x": 100, "y": 0})
        cam.drain_events()
        r = cam.tick(0.1)
        self.assertTrue(r["changed"])
        self.assertNotEqual(r["base"]["x"], 100)  # 距离 100 <= 300，不瞬移
        ev = cam.drain_events()
        self.assertEqual(ev, [])
        # 目标跳到 1000：距离 > 300 -> 本帧直接吸附到 1000
        before_snap = cam.get_view()["base"]
        cam.set_target({"target_id": "p", "x": 1000, "y": 0})
        r = cam.tick(0.1)
        self.assertEqual(r["base"], {"x": 1000, "y": 0})
        ev = cam.drain_events()
        self.assertEqual(len(ev), 1)
        self.assertEqual(ev[0]["type"], "camera_snapped")
        self.assertEqual(ev[0]["payload"]["target_id"], "p")
        self.assertEqual(ev[0]["payload"]["to"], {"x": 1000, "y": 0})
        self.assertEqual(ev[0]["payload"]["from"], before_snap)
        # 距离恰好等于阈值：不瞬移（必须 >）
        cam2 = gm017.create_camera({"mode": "follow", "follow": {"smoothing": 0, "teleport_distance": 100}})
        cam2.set_target({"target_id": "p", "x": 100, "y": 0})
        cam2.drain_events()
        cam2.tick(0.1)
        ev2 = cam2.drain_events()
        self.assertEqual(ev2, [])
        self.assertEqual(cam2.get_view()["base"], {"x": 100, "y": 0})

    # AC-06 / AC-07
    def test_14_set_zoom_immediate_range_and_events(self):
        cam = gm017.create_camera({"viewport": {"width": 800, "height": 600}})
        r = cam.set_zoom(2)
        self.assertTrue(r["changed"])
        self.assertEqual(cam.get_view()["zoom"], 2)
        self.assertEqual(cam.get_view()["target_zoom"], 2)
        self.assertRectNear(cam.get_view()["visible_rect"], {"x": -200, "y": -150, "width": 400, "height": 300})
        ev = cam.drain_events()
        self.assertEqual([e["type"] for e in ev], ["camera_zoom_changed"])
        self.assertEqual(ev[0]["payload"], {"from": 1, "to": 2, "reason": "set"})
        rev = cam.get_view()["revision"]
        self.assertFalse(cam.set_zoom(2)["changed"])
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertEqual(cam.drain_events(), [])
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom(0), "invalid_zoom")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom(-1), "invalid_zoom")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom(10), "zoom_out_of_range")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom(1.5, {"smooth": "yes"}), "invalid_argument")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom(1.5, {"foo": 1}), "invalid_argument")

    def test_15_zoom_smooth_target_tick_arrival_and_zero_smoothing(self):
        cam = gm017.create_camera({"zoom_smoothing": 10})
        r = cam.set_zoom(2, {"smooth": True})
        self.assertTrue(r["changed"])
        self.assertEqual(cam.get_view()["zoom"], 1)
        self.assertEqual(cam.get_view()["target_zoom"], 2)
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["type"], "camera_zoom_changed")
        self.assertEqual(ev[-1]["payload"]["reason"], "target")
        # 中间 tick：zoom 趋近但不发事件
        cam.tick(0.05)
        alpha = 1 - math.exp(-0.5)
        self.assertNear(cam.get_view()["zoom"], 1 + alpha)
        self.assertEqual(cam.drain_events(), [])
        # 到达
        for _ in range(100):
            r = cam.tick(0.5)
            if cam.get_view()["zoom"] == 2:
                break
        self.assertEqual(cam.get_view()["zoom"], 2)
        ev = cam.drain_events()
        zev = [e for e in ev if e["type"] == "camera_zoom_changed"]
        self.assertEqual(len(zev), 1)
        self.assertEqual(zev[0]["payload"], {"from": zev[0]["payload"]["from"], "to": 2, "reason": "smoothing"})
        # zoom_smoothing=0：下一 tick 立即到达
        cam2 = gm017.create_camera({"zoom_smoothing": 0})
        cam2.set_zoom(3, {"smooth": True})
        cam2.drain_events()
        cam2.tick(0.001)
        self.assertEqual(cam2.get_view()["zoom"], 3)
        ev = cam2.drain_events()
        self.assertEqual(ev[-1]["type"], "camera_zoom_changed")
        self.assertEqual(ev[-1]["payload"]["reason"], "smoothing")

    def test_16_zoom_limits_and_zoom_by_clamping(self):
        cam = gm017.create_camera()
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom_limits(0, 2), "invalid_zoom")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom_limits(3, 2), "invalid_zoom")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_zoom_limits(2, 4), "invalid_zoom")  # 当前 zoom 1 不在范围
        r = cam.set_zoom_limits(0.5, 2)
        self.assertTrue(r["changed"])
        r = cam.zoom_by(10)  # clamp 到 max 2
        self.assertTrue(r["ok"] and r["changed"])
        self.assertEqual(cam.get_view()["zoom"], 2)
        self.assertTrue(cam.get_view()["visible_rect"])
        r = cam.zoom_by(-100)
        self.assertEqual(cam.get_view()["zoom"], 0.5)
        # 已是下限，再减无变化
        rev = cam.get_view()["revision"]
        r = cam.zoom_by(-1)
        self.assertFalse(r["changed"])
        self.assertEqual(cam.get_view()["revision"], rev)
        # smooth 基于 target_zoom
        cam.set_zoom(1, {"smooth": True})
        cam.drain_events()
        r = cam.zoom_by(0.5, {"smooth": True})
        self.assertEqual(r["target_zoom"], 1.5)
        self.assertEqual(cam.get_view()["zoom"], 0.5)

    def test_17_zoom_triggers_bounds_clamp_event_order(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "position": {"x": 400, "y": 300},
            "bounds": {"x": 0, "y": 0, "width": 1000, "height": 800},
        })
        self.assertEqual(cam.get_view()["base"], {"x": 400, "y": 300})
        cam.set_position(600, 500)
        cam.set_zoom(2)
        cam.drain_events()
        # 缩小到 0.5: hw=800 hh=600，边界比视口小 -> 该轴居中到 (500,400)
        r = cam.set_zoom(0.5)
        self.assertEqual(cam.get_view()["base"], {"x": 500, "y": 400})
        self.assertEqual(cam.get_view()["bounds_hit"], {"x": True, "y": True})
        ev = cam.drain_events()
        self.assertEqual([e["type"] for e in ev], ["camera_zoom_changed", "camera_bounds_hit"])
        self.assertEqual(ev[1]["payload"]["axes"], ["x", "y"])
        # 只命中单轴：放大到 2 后设置位置，让 x/y 超出
        cam.set_zoom(2)
        cam.drain_events()
        cam.set_position(900, 850)
        self.assertEqual(cam.get_view()["base"], {"x": 800, "y": 650})
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["payload"]["axes"], ["x", "y"])

    # AC-08
    def test_18_mode_and_target_events_iso_updates(self):
        cam = gm017.create_camera()
        r = cam.set_mode("follow")
        self.assertTrue(r["changed"])
        self.assertEqual(cam.get_view()["mode"], "follow")
        ev = cam.drain_events()
        self.assertEqual([e["type"] for e in ev], ["camera_mode_changed"])
        self.assertEqual(ev[0]["payload"], {"from": "fixed", "to": "follow"})
        rev = cam.get_view()["revision"]
        r = cam.set_mode("follow")
        self.assertFalse(r["changed"])
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_mode("bad"), "invalid_mode")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_mode(None), "invalid_mode")
        # target id 变化发事件
        target = {"target_id": "hero", "x": 10, "y": 20, "vx": 1, "debug": "ignored"}
        r = cam.set_target(target)
        self.assertTrue(r["changed_target_id"])
        self.assertEqual(cam.get_view()["target_id"], "hero")
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["type"], "camera_target_changed")
        self.assertEqual(ev[-1]["payload"], {"from_target_id": None, "to_target_id": "hero"})
        rev = cam.get_view()["revision"]
        # 同 id 更新坐标：不改 revision 不发事件
        r = cam.set_target({"target_id": "hero", "x": 99, "y": 88})
        self.assertFalse(r["changed_target_id"])
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertEqual(cam.drain_events(), [])
        # 清除
        r = cam.set_target(None)
        self.assertTrue(r["changed_target_id"])
        self.assertIsNone(cam.get_view()["target_id"])
        ev = cam.drain_events()
        self.assertEqual(ev[-1]["payload"], {"from_target_id": "hero", "to_target_id": None})
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_target({"target_id": "", "x": 0, "y": 0}), "invalid_target")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_target({"target_id": "a", "x": "0", "y": 0}), "invalid_target")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_target({"target_id": "a", "x": 0, "y": 0, "vx": float("nan")}), "invalid_target")
        self.assertFailureZeroSideEffects(cam, lambda: cam.set_target(42), "invalid_target")

    # AC-09 / AC-10 / AC-11
    def test_19_cull_items_order_always_visible_margins_and_boundary(self):
        cam = gm017.create_camera({"viewport": {"width": 800, "height": 600}, "cull_margin": 16})
        # visible_rect = [-400,-300,800,600]; with margin 16 => [-416,-316,832,632]
        items = [
            {"id": "far", "bounds": {"x": 5000, "y": 5000, "width": 10, "height": 10}},
            {"id": "inside", "bounds": {"x": 0, "y": 0, "width": 10, "height": 10}},
            {"id": "left_touch", "bounds": {"x": -426, "y": 0, "width": 10, "height": 10}},  # right=-416 exact touch
            {"id": "right_cross", "bounds": {"x": 415, "y": 0, "width": 1, "height": 1}},   # crosses 416? item.x=415 <= 416 -> visible
            {"id": "hud", "bounds": {"x": 9999, "y": 9999, "width": 0, "height": 0}, "always_visible": True},
            {"id": "point_touch", "bounds": {"x": -416, "y": -316, "width": 0, "height": 0}},
            {"id": "item_margin", "bounds": {"x": -500, "y": 0, "width": 10, "height": 10}, "margin": 80},  # right=-490+80=-410 >= -416
        ]
        snapshot = copy.deepcopy(items)
        res = cam.cull_items(items)
        self.assertTrue(res["ok"])
        self.assertEqual(res["visible_ids"], ["inside", "left_touch", "right_cross", "hud", "point_touch", "item_margin"])
        self.assertEqual(res["visible_count"], 6)
        self.assertEqual(res["culled_count"], 1)
        self.assertEqual(res["total_count"], 7)
        self.assertEqual(res["margin"], 16)
        self.assertEqual(res["revision"], cam.get_view()["revision"])
        self.assertEqual(items, snapshot)
        # 显式 margin=0：left_touch(-426..-416) 不相交 [-400,400]
        res2 = cam.cull_items(items, {"margin": 0})
        self.assertEqual(res2["margin"], 0)
        self.assertNotIn("left_touch", res2["visible_ids"])
        self.assertNotIn("point_touch", res2["visible_ids"])  # margin=0 时 (-416,-316) 在可见矩形外

    def test_20_cull_items_empty_and_global_margin_null_uses_config(self):
        cam = gm017.create_camera({"cull_margin": 32})
        res = cam.cull_items([])
        self.assertTrue(res["ok"])
        self.assertEqual(res["visible_ids"], [])
        self.assertEqual((res["visible_count"], res["culled_count"], res["total_count"]), (0, 0, 0))
        self.assertEqual(res["margin"], 32)
        self.assertEqual(cam.get_summary()["cull_count"], 1)
        res = cam.cull_items([], {"margin": None})
        self.assertEqual(res["margin"], 32)
        res = cam.cull_items([], {"margin": 0})
        self.assertEqual(res["margin"], 0)

    def test_21_cull_items_invalid_matrix_and_zero_side_effects(self):
        cam = gm017.create_camera()
        self.assertFailureZeroSideEffects(cam, lambda: cam.cull_items("bad"), "invalid_items")
        self.assertFailureZeroSideEffects(cam, lambda: cam.cull_items([], {"margin": -1}), "invalid_margin")
        self.assertFailureZeroSideEffects(cam, lambda: cam.cull_items([], {"margin": "x"}), "invalid_margin")
        self.assertFailureZeroSideEffects(cam, lambda: cam.cull_items([], {"foo": 1}), "invalid_margin")
        bad_items = [
            [None],
            [{"id": "", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}}],
            [{"id": "a", "bounds": None}],
            [{"id": "a", "bounds": {"x": 0, "y": 0, "width": -1, "height": 1}}],
            [{"id": "a", "bounds": {"x": 0, "y": 0, "width": 1}}],
            [{"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}, "always_visible": "yes"}],
            [{"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}, "margin": -1}],
            [{"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}}, {"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}}],
        ]
        for items in bad_items:
            with self.subTest(items=items):
                code = "duplicate_item_id" if len(items) == 2 else "invalid_item"
                self.assertFailureZeroSideEffects(cam, lambda it=items: cam.cull_items(it), code)
        self.assertEqual(cam.get_summary()["cull_count"], 0)

    def test_22_cull_validation_order_duplicate_after_item_validation(self):
        cam = gm017.create_camera()
        # 第一项合法重复 id，第二项非法 -> 应按逐项校验优先报 invalid_item
        res = cam.cull_items([
            {"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}},
            {"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}, "margin": -1},
        ])
        self.assertEqual(res["error"], "invalid_item")
        self.assertEqual(res["index"], 1)

    # AC-12 深拷贝隔离
    def test_23_view_and_input_deep_copy_isolation(self):
        cfg = {"viewport": {"width": 800, "height": 600}, "bounds": {"x": 0, "y": 0, "width": 1000, "height": 800}}
        cam = gm017.create_camera(cfg)
        cfg["viewport"]["width"] = 1
        cfg["bounds"]["width"] = 1
        self.assertEqual(cam.get_view()["viewport"]["width"], 800)
        self.assertEqual(cam.get_view()["bounds"]["width"], 1000)
        view = cam.get_view()
        view["base"]["x"] = 999
        view["visible_rect"]["x"] = 999
        view["render"]["center"]["x"] = 999
        view["bounds"]["x"] = 999
        view["bounds_hit"]["x"] = True
        view["effects"].append({"bad": True})
        self.assertNotEqual(cam.get_view()["base"]["x"], 999)
        self.assertNotEqual(cam.get_view()["bounds"]["x"], 999)
        self.assertEqual(cam.get_view()["effects"], [])
        # set_bounds / set_target 输入隔离
        b = {"x": 0, "y": 0, "width": 1200, "height": 900}
        cam.set_bounds(b)
        b["width"] = 1
        self.assertEqual(cam.get_view()["bounds"]["width"], 1200)
        cam.set_target({"target_id": "p", "x": 10, "y": 20})
        events = cam.drain_events()
        events[0]["payload"]["to_target_id"] = "HACK"
        events.append({"seq": 99})
        self.assertEqual(cam.get_summary()["pending_event_count"], 0)
        cam.set_target({"target_id": "p2", "x": 1, "y": 2})
        self.assertEqual(cam.drain_events()[0]["payload"]["from_target_id"], "p")
        cull_input = [{"id": "a", "bounds": {"x": 0, "y": 0, "width": 10, "height": 10}}]
        res = cam.cull_items(cull_input)
        cull_input[0]["bounds"]["x"] = 99999
        res["visible_ids"].append("HACK")
        res["rect"]["x"] = 999
        self.assertEqual(cull_input[0]["bounds"]["x"], 99999)
        self.assertNotEqual(cam.get_visible_rect()["x"], 999)
        self.assertEqual(cam.cull_items([{"id": "a", "bounds": {"x": 400, "y": 300, "width": 10, "height": 10}}])["visible_ids"], ["a"])

    # AC-13 事件与 revision
    def test_24_event_envelope_seq_drain_and_reset(self):
        cam = gm017.create_camera({"viewport": {"width": 800, "height": 600}, "position": {"x": 500, "y": 500}, "mode": "fixed"})
        cam.set_mode("follow")
        cam.set_target({"target_id": "p", "x": 50, "y": 50})
        cam.set_viewport({"width": 900, "height": 600})
        cam.set_bounds({"x": 0, "y": 0, "width": 2000, "height": 2000})
        ev = cam.drain_events()
        self.assertEqual([e["type"] for e in ev], ["camera_mode_changed", "camera_target_changed", "camera_viewport_changed", "camera_bounds_changed"])
        self.assertEqual([e["seq"] for e in ev], [1, 2, 3, 4])
        self.assertEqual([e["revision"] for e in ev], [1, 2, 3, 4])
        for e in ev:
            self.assertEqual(sorted(e.keys()), ["payload", "revision", "seq", "type"])
        self.assertEqual(cam.get_summary()["pending_event_count"], 0)
        self.assertEqual(cam.get_view()["revision"], 4)
        # seq 继续递增
        cam.set_target(None)
        ev2 = cam.drain_events()
        self.assertEqual(ev2[0]["seq"], 5)
        self.assertEqual(ev2[0]["revision"], 5)
        # reset 清空全部
        cam.tick(0.1)
        cam.cull_items([])
        r = cam.reset()
        self.assertEqual(r, {"ok": True})
        self.assertEqual(cam.get_view()["revision"], 0)
        self.assertEqual(cam.get_summary()["tick_count"], 0)
        self.assertEqual(cam.get_summary()["cull_count"], 0)
        self.assertEqual(cam.get_summary()["pending_event_count"], 0)
        cam.set_viewport({"width": 1000, "height": 500})
        ev3 = cam.drain_events()
        self.assertEqual(ev3[0]["seq"], 1)
        self.assertEqual(ev3[0]["revision"], 1)

    def test_25_reset_restores_initial_config_not_current(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "position": {"x": 100, "y": 50},
            "zoom": 2,
            "mode": "manual",
            "bounds": {"x": 0, "y": 0, "width": 1000, "height": 800},
            "cull_margin": 10,
        })
        cam.set_mode("follow")
        cam.set_target({"target_id": "p", "x": 500, "y": 500})
        cam.set_zoom(1)
        cam.set_position(0, 0)
        cam.set_bounds(None)
        cam.set_bounds_behavior("none")
        cam.set_cull_margin(99)
        cam.set_zoom_limits(0.5, 3)
        cam.set_follow_config({"smoothing": 1})
        cam.tick(0.1)
        cam.cull_items([])
        cam.reset()
        view = cam.get_view()
        self.assertEqual(view["viewport"], {"width": 800, "height": 600})
        self.assertEqual(view["base"], {"x": 100, "y": 50})
        self.assertEqual(view["zoom"], 2)
        self.assertEqual(view["target_zoom"], 2)
        self.assertEqual(view["mode"], "manual")
        self.assertEqual(view["bounds"], {"x": 0, "y": 0, "width": 1000, "height": 800})
        self.assertIsNone(view["target_id"])
        self.assertEqual(view["effects"], [])
        self.assertEqual(view["bounds_hit"], {"x": False, "y": False})
        # 初始配置的 cull_margin 也恢复
        self.assertEqual(cam.cull_items([])["margin"], 10)
        self.assertEqual(cam.set_zoom_limits(0.4, 4)["changed"], True)  # 初始 0.25/4 -> 0.4/4

    # AC-14 / AC-15 失败零副作用矩阵
    def test_26_failure_zero_side_effects_matrix_all_codes(self):
        cam = gm017.create_camera({
            "viewport": {"width": 800, "height": 600},
            "mode": "manual",
            "bounds": {"x": 0, "y": 0, "width": 2000, "height": 2000},
        })
        cam.tick(0.1)
        cam.drain_events()
        before = (cam.get_view(), cam.get_summary(), copy.deepcopy(cam._events))
        cases = [
            ("invalid_config", lambda: cam.set_bounds_behavior("bounce")),
            ("invalid_argument", lambda: cam.set_viewport("bad")),
            ("invalid_viewport", lambda: cam.set_viewport({"width": 0, "height": 100})),
            ("invalid_bounds", lambda: cam.set_bounds({"x": 0, "y": 0, "width": -1, "height": 100})),
            ("invalid_mode", lambda: cam.set_mode("nope")),
            ("invalid_target", lambda: cam.set_target({"target_id": "", "x": 0, "y": 0})),
            ("invalid_position", lambda: cam.set_position(float("nan"), 0)),
            ("invalid_zoom", lambda: cam.set_zoom(0)),
            ("zoom_out_of_range", lambda: cam.set_zoom(99)),
            ("invalid_follow", lambda: cam.set_follow_config({"unknown": 1})),
            ("invalid_dt", lambda: cam.tick(-0.1)),
            ("invalid_margin", lambda: cam.set_cull_margin(-1)),
            ("invalid_items", lambda: cam.cull_items({})),
            ("invalid_item", lambda: cam.cull_items([{"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}, "margin": -2}])),
            ("duplicate_item_id", lambda: cam.cull_items([
                {"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}},
                {"id": "a", "bounds": {"x": 0, "y": 0, "width": 1, "height": 1}},
            ])),
            ("unsupported_feature", lambda: cam.apply_effect({})),
            ("unsupported_feature", lambda: cam.set_snap("integer")),
            ("unsupported_feature", lambda: cam.push_override({})),
            ("unsupported_feature", lambda: cam.pop_override("x")),
            ("unsupported_feature", lambda: cam.list_overrides()),
            ("unsupported_feature", lambda: cam.save_view_preset("x")),
            ("unsupported_feature", lambda: cam.restore_view_preset("x")),
            ("unsupported_feature", lambda: cam.clear_effects()),
            ("invalid_argument", lambda: cam.screen_to_world({"x": object(), "y": 0})),
            ("invalid_argument", lambda: cam.world_to_screen({"x": float("inf"), "y": 0})),
            ("invalid_margin", lambda: cam.get_visible_rect({"margin": -1})),
            ("invalid_margin", lambda: cam.get_visible_rect({"margin": None})),
        ]
        for code, fn in cases:
            with self.subTest(code=code):
                self.assertFailureZeroSideEffects(cam, fn, code)
        self.assertEqual((cam.get_view(), cam.get_summary(), cam._events), before)

    def test_27_get_visible_rect_margins_and_projection_validation(self):
        cam = gm017.create_camera({"viewport": {"width": 800, "height": 600}})
        self.assertEqual(cam.get_visible_rect(), {"x": -400, "y": -300, "width": 800, "height": 600})
        rect = cam.get_visible_rect({"margin": 10})
        self.assertEqual(rect, {"x": -410, "y": -310, "width": 820, "height": 620})
        rect["x"] = 999
        self.assertEqual(cam.get_visible_rect()["x"], -400)
        rev = cam.get_view()["revision"]
        cam.get_visible_rect({"margin": 10})
        self.assertEqual(cam.get_view()["revision"], rev)
        self.assertEqual(cam.world_to_screen({"x": 10, "y": 20, "extra": 1})["ok"], True)
        self.assertEqual(cam.world_to_screen({"x": 10, "y": 20}, {"space": "screen"})["ok"], True)
        self.assertEqual(cam.world_to_screen({"x": 10, "y": 20}, {"space": "world"})["error"], "invalid_argument")
        self.assertEqual(cam.world_to_screen({"x": 10, "y": 20}, {"foo": 1})["error"], "invalid_argument")
        self.assertEqual(cam.world_to_screen({"x": 10})["error"], "invalid_argument")
        self.assertEqual(cam.screen_to_world(None)["error"], "invalid_argument")

    def test_28_tick_invalid_dt_does_not_increment_count(self):
        cam = gm017.create_camera()
        for bad in (-1, float("nan"), float("inf"), "0.1", None):
            r = cam.tick(bad)
            self.assertEqual(r["error"], "invalid_dt")
        self.assertEqual(cam.get_summary()["tick_count"], 0)

    def test_29_p1_reserved_methods_all_unsupported(self):
        cam = gm017.create_camera()
        for fn in (
            lambda: cam.apply_effect({"type": "shake"}),
            lambda: cam.clear_effects(),
            lambda: cam.push_override({"id": "o"}),
            lambda: cam.pop_override("o"),
            lambda: cam.list_overrides(),
            lambda: cam.save_view_preset("a"),
            lambda: cam.restore_view_preset("a"),
            lambda: cam.set_snap("integer"),
        ):
            r = fn()
            self.assertFalse(r["ok"])
            self.assertEqual(r["error"], "unsupported_feature")
        self.assertTrue(cam.set_snap("none")["ok"])

    def test_30_export_metadata_and_demo_run_structural(self):
        self.assertEqual(gm017.MODULE_ID, "generic:camera-2d")
        self.assertEqual(gm017.MODULE_CODE, "GM017")
        self.assertEqual(gm017.VERSION, "0.1.0")
        self.assertEqual(gm017.PROVIDES, ["camera.control", "camera.view", "camera.cull"])
        self.assertEqual(len(gm017.EVENT_TYPES), 7)
        self.assertEqual(len(gm017.FAIL_REASONS), 16)
        demo = gm017.demo_run()
        self.assertEqual(demo["module_id"], "generic:camera-2d")
        self.assertTrue(demo["t1"]["ok"] and demo["t4"]["ok"])
        self.assertIn("hero", demo["cull"]["visible_ids"])
        self.assertIn("hud", demo["cull"]["visible_ids"])
        self.assertNotIn("far", demo["cull"]["visible_ids"])
        self.assertGreater(demo["view"]["revision"], 0)
        self.assertEqual(demo["view"]["revision"], demo["summary"]["revision"])
        self.assertEqual(demo["events"], gm017.demo_run()["events"])


if __name__ == "__main__":
    unittest.main(verbosity=2)