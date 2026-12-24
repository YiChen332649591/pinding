#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM016 通用面板 · Python 核心单元测试（unittest，含 GM014+GM015 链路与 Node 对拍）"""
import importlib.util
import json
import math
import pathlib
import subprocess
import sys
import unittest

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(ROOT / "standard" / "python"))
import main as gm016  # noqa: E402

GM014_MAIN = ROOT.parent / "GM014" / "standard" / "python" / "main.py"
_spec14 = importlib.util.spec_from_file_location("gm014_main_for_gm016", str(GM014_MAIN))
gm014 = importlib.util.module_from_spec(_spec14)
_spec14.loader.exec_module(gm014)

GM015_MAIN = ROOT.parent / "GM015" / "standard" / "python" / "main.py"
_spec15 = importlib.util.spec_from_file_location("gm015_main_for_gm016", str(GM015_MAIN))
gm015 = importlib.util.module_from_spec(_spec15)
_spec15.loader.exec_module(gm015)

NODE_TEST = HERE / "test_panel_host_core.js"


def def_modal(pid="m", **extra):
    d = {"id": pid, "title": "面板 " + pid, "kind": "modal"}
    d.update(extra)
    return d


def def_floating(pid="f", **extra):
    d = {"id": pid, "title": "浮层 " + pid, "kind": "floating"}
    d.update(extra)
    return d


def def_drawer(pid="d", **extra):
    d = {"id": pid, "title": "抽屉 " + pid, "kind": "drawer"}
    d.update(extra)
    return d


def make_host(*defs):
    h = gm016.create_panel_host()
    for d in defs:
        res = h.register_panel(d)
        assert res["ok"], res
    h.drain_events()
    return h


class TestGM016PanelHost(unittest.TestCase):
    # ---------- 定义与注册 ----------
    def test_01_defaults_modal_drawer_floating(self):
        h = gm016.create_panel_host()
        h.register_panel({"id": "m"})
        got = h.get_panel_def("m")
        self.assertEqual(got["schema"], "gameplug.panel_def/1.0")
        self.assertEqual(got["title"], "")
        self.assertEqual(got["kind"], "modal")
        self.assertTrue(got["modal"])
        self.assertEqual(got["width"], "480px")
        self.assertEqual(got["height"], "auto")
        self.assertIsNone(got["position"])
        self.assertTrue(got["closable"])
        self.assertTrue(got["backdrop_close"])
        self.assertTrue(got["escape_close"])
        self.assertEqual(got["content"], {"type": "empty", "renderer": None, "view": None, "data": None, "meta": {}})
        self.assertEqual(got["actions"], [])
        self.assertEqual(got["meta"], {})
        h.register_panel({"id": "d", "kind": "drawer"})
        got_d = h.get_panel_def("d")
        self.assertTrue(got_d["modal"])
        self.assertEqual(got_d["width"], "420px")
        self.assertEqual(got_d["height"], "100vh")
        self.assertTrue(got_d["backdrop_close"])
        h.register_panel({"id": "f", "kind": "floating"})
        got_f = h.get_panel_def("f")
        self.assertFalse(got_f["modal"])
        self.assertEqual(got_f["width"], "320px")
        self.assertEqual(got_f["height"], "auto")
        self.assertFalse(got_f["backdrop_close"])
        self.assertTrue(got_f["escape_close"])
        h.register_panel({"id": "d2", "kind": "drawer", "modal": False, "closable": False})
        got_d2 = h.get_panel_def("d2")
        self.assertFalse(got_d2["modal"])
        self.assertFalse(got_d2["backdrop_close"])
        self.assertFalse(got_d2["escape_close"])

    def test_02_panel_def_validation(self):
        h = make_host()
        rev = h.get_revision()
        self.assertEqual(h.register_panel("x")["reason"], "invalid_argument")
        self.assertEqual(h.register_panel({})["reason"], "invalid_panel_id")
        self.assertEqual(h.register_panel({"id": "   "})["reason"], "invalid_panel_id")
        self.assertEqual(h.register_panel({"id": 5})["reason"], "invalid_panel_id")
        self.assertEqual(h.register_panel({"id": "a", "kind": "popup"})["reason"], "unsupported_panel_kind")
        self.assertEqual(h.register_panel({"id": "a", "kind": ""})["reason"], "unsupported_panel_kind")
        bad = h.register_panel({"id": "a", "unknown": 1})
        self.assertEqual(bad["reason"], "invalid_panel_def")
        self.assertEqual(bad["field"], "unknown")
        self.assertEqual(h.register_panel({"id": "a", "title": 3})["field"], "title")
        self.assertEqual(h.register_panel({"id": "a", "modal": False})["field"], "modal")
        self.assertEqual(h.register_panel({"id": "a", "width": -1})["field"], "width")
        self.assertEqual(h.register_panel({"id": "a", "height": ""})["field"], "height")
        self.assertEqual(h.register_panel({"id": "a", "position": {"x": 1}})["field"], "position.y")
        self.assertEqual(h.register_panel({"id": "a", "position": {"x": 1, "y": 2, "z": 3}})["field"], "position.z")
        self.assertEqual(h.register_panel({"id": "a", "closable": 1})["field"], "closable")
        self.assertEqual(h.register_panel({"id": "a", "meta": []})["field"], "meta")
        self.assertEqual(h.register_panel({"id": "a", "schema": "x"})["field"], "schema")
        self.assertEqual(h.get_revision(), rev)
        self.assertEqual(h.drain_events(), [])

    def test_03_content_and_action_validation(self):
        h = make_host()
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "weird"}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "form", "renderer": " "}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "custom", "data": float("nan")}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "custom", "view": []}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "custom", "meta": []}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "custom", "extra": 1}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", actions={}))["reason"], "invalid_action_def")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "", "label": "x"}]))["reason"], "invalid_action_def")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "x", "label": ""}]))["reason"], "invalid_action_def")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "x", "label": "X", "kind": "link"}]))["field"], "actions[0].kind")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "x", "label": "X", "disabled": 1}]))["field"], "actions[0].disabled")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "x", "label": "X", "visible": "yes"}]))["field"], "actions[0].visible")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "x", "label": "X", "payload": math.inf}]))["reason"], "invalid_action_def")
        self.assertEqual(h.register_panel(def_modal("a", actions=[{"id": "x", "label": "X", "extra": 1}]))["field"], "actions[0].extra")
        dup = h.register_panel(def_modal("a", actions=[{"id": "x", "label": "X"}, {"id": "x", "label": "Y"}]))
        self.assertEqual(dup["reason"], "duplicate_action_id")
        self.assertEqual(dup["action_id"], "x")
        # empty 内容归一化掉冗余字段
        ok = h.register_panel(def_modal("b", content={"type": "empty", "renderer": "x", "meta": {"a": 1}}))
        self.assertTrue(ok["ok"])
        self.assertEqual(h.get_panel_def("b")["content"], {"type": "empty", "renderer": None, "view": None, "data": None, "meta": {}})
        # form 默认 renderer
        ok2 = h.register_panel(def_modal("c", content={"type": "form"}))
        self.assertTrue(ok2["ok"])
        self.assertEqual(h.get_panel_def("c")["content"]["renderer"], "form.renderer")

    def test_04_duplicate_and_zero_side_effects(self):
        h = make_host(def_modal("a"))
        rev = h.get_revision()
        h.drain_events()
        self.assertEqual(h.register_panel(def_modal("a"))["reason"], "panel_exists")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "bad"}))["reason"], "invalid_content")
        self.assertEqual(h.get_revision(), rev)
        self.assertEqual(len(h.list_panel_defs()), 1)
        self.assertEqual(h.drain_events(), [])

    def test_05_deep_copy_isolation(self):
        raw = def_modal("a", content={"type": "custom", "data": {"list": [1, 2]}},
                        actions=[{"id": "go", "label": "Go", "payload": {"x": 1}}], meta={"m": [1]})
        h = gm016.create_panel_host()
        h.register_panel(raw)
        raw["title"] = "被改了"
        raw["content"]["data"]["list"].append(3)
        raw["actions"][0]["payload"]["x"] = 9
        got = h.get_panel_def("a")
        self.assertEqual(got["title"], "面板 a")
        self.assertEqual(got["content"]["data"]["list"], [1, 2])
        self.assertEqual(got["actions"][0]["payload"]["x"], 1)
        got["title"] = "返回值被改了"
        got["content"]["data"]["list"].append(9)
        got["meta"]["m"].append(2)
        again = h.get_panel_def("a")
        self.assertEqual(again["title"], "面板 a")
        self.assertEqual(again["content"]["data"]["list"], [1, 2])
        self.assertEqual(again["meta"]["m"], [1])
        listed = h.list_panel_defs()
        listed[0]["title"] = "x"
        self.assertEqual(h.get_panel_def("a")["title"], "面板 a")
        self.assertIsNone(h.get_panel_def("missing"))

    # ---------- 打开 / 栈 / 模态 / 焦点 ----------
    def test_06_empty_view_model(self):
        h = gm016.create_panel_host()
        view = h.get_view_model()
        self.assertEqual(view["schema"], "gameplug.panel_view/1.0")
        self.assertEqual(view["schema_version"], 1)
        self.assertEqual(view["module_id"], "generic:panel-host")
        self.assertEqual(view["version"], "0.1.0")
        self.assertEqual(view["revision"], 0)
        self.assertIsNone(view["active_panel_id"])
        self.assertFalse(view["input_blocked"])
        self.assertEqual(view["stack"], [])
        self.assertEqual(view["summary"], {"registered_count": 0, "open_count": 0, "modal_open_count": 0,
                                           "blocked_count": 0, "stack_depth": 0})
        h.register_panel(def_modal("a"))
        view = h.get_view_model()
        self.assertEqual(view["summary"]["registered_count"], 1)
        self.assertEqual(view["revision"], 1)

    def test_07_open_modal_and_events(self):
        h = make_host(def_modal("settings", title="设置"))
        rev = h.get_revision()
        res = h.open_panel("settings")
        self.assertEqual(res, {"ok": True, "panel_id": "settings", "already_open": False,
                               "focused": True, "active_panel_id": "settings"})
        self.assertEqual(h.get_revision(), rev + 1)
        view = h.get_view_model()
        self.assertEqual(view["active_panel_id"], "settings")
        self.assertTrue(view["input_blocked"])
        self.assertEqual([x["panel_id"] for x in view["stack"]], ["settings"])
        item = view["stack"][0]
        self.assertTrue(item["is_active"])
        self.assertFalse(item["blocked"])
        self.assertEqual(item["layout"], {"width": "480px", "height": "auto", "position": None})
        events = h.drain_events()
        self.assertEqual([e["type"] for e in events], ["panel_opened", "panel_focused"])
        self.assertEqual(events[0]["payload"], {"panel_id": "settings", "kind": "modal", "modal": True,
                                                "active_panel_id": "settings", "stack": ["settings"]})
        self.assertEqual(events[1]["payload"], {"panel_id": "settings", "previous_panel_id": None,
                                                "cause": "open", "active_panel_id": "settings"})
        self.assertEqual([e["seq"] for e in events], [2, 3])

    def test_08_drawer_default_and_modal_false(self):
        h = make_host(def_drawer("d1"), def_drawer("d2", modal=False))
        h.open_panel("d1")
        self.assertTrue(h.is_input_blocked())
        self.assertEqual(h.get_view_model()["stack"][0]["modal"], True)
        h.close_panel("d1", "program")
        h.open_panel("d2")
        self.assertFalse(h.is_input_blocked())
        self.assertEqual(h.get_view_model()["stack"][0]["modal"], False)

    def test_09_floating_default(self):
        h = make_host(def_floating("f1"), def_floating("f2"))
        h.open_panel("f1")
        self.assertFalse(h.is_input_blocked())
        h.open_panel("f2")
        self.assertEqual(h.get_stack(), ["f1", "f2"])
        self.assertEqual(h.get_active_panel(), "f2")
        self.assertFalse(h.is_input_blocked())

    def test_10_open_already_active_noop(self):
        h = make_host(def_modal("a"))
        h.open_panel("a")
        rev = h.get_revision()
        h.drain_events()
        res = h.open_panel("a", {"content": {"type": "custom", "data": {"ignored": True}}})
        self.assertEqual(res, {"ok": True, "panel_id": "a", "already_open": True,
                               "focused": False, "active_panel_id": "a"})
        self.assertEqual(h.get_revision(), rev)
        self.assertEqual(h.drain_events(), [])
        self.assertEqual(h.get_view_model()["stack"][0]["content"]["type"], "empty")

    def test_11_focus_two_nonmodal(self):
        h = make_host(def_floating("a", content={"type": "custom", "data": {"v": 1}}),
                      def_floating("b", content={"type": "custom", "data": {"v": 2}}))
        h.open_panel("a")
        h.open_panel("b")
        rev = h.get_revision()
        h.drain_events()
        res = h.focus_panel("a")
        self.assertEqual(res, {"ok": True, "panel_id": "a", "already_active": False, "active_panel_id": "a"})
        self.assertEqual(h.get_stack(), ["b", "a"])
        self.assertEqual(h.get_revision(), rev + 1)
        events = h.drain_events()
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["type"], "panel_focused")
        self.assertEqual(events[0]["payload"], {"panel_id": "a", "previous_panel_id": "b",
                                                "cause": "focus", "active_panel_id": "a"})
        view = h.get_view_model()
        contents = {x["panel_id"]: x["content"]["data"] for x in view["stack"]}
        self.assertEqual(contents, {"a": {"v": 1}, "b": {"v": 2}})
        # 已是活动
        same = h.focus_panel("a")
        self.assertEqual(same, {"ok": True, "panel_id": "a", "already_active": True})

    def test_12_blocked_panel_rules(self):
        h = make_host(def_floating("low", actions=[{"id": "x", "label": "X"}]),
                      def_modal("top"))
        h.open_panel("low")
        h.open_panel("top")
        self.assertTrue(h.get_view_model()["stack"][0]["blocked"])
        self.assertEqual(h.focus_panel("low")["reason"], "panel_blocked")
        self.assertEqual(h.request_action("low", "x")["reason"], "panel_blocked")
        self.assertEqual(h.request_close("low", "close_button")["reason"], "panel_blocked")
        self.assertEqual(h.request_close("low", "backdrop")["reason"], "panel_blocked")
        # set_content 对被阻塞面板允许
        res = h.set_content("low", {"type": "custom", "data": {"tick": 2}})
        self.assertTrue(res["ok"])
        self.assertTrue(res["changed"])
        # 程序关闭被阻塞面板允许
        res2 = h.close_panel("low", "program")
        self.assertTrue(res2["ok"])
        self.assertEqual(h.get_active_panel(), "top")

    def test_13_modal_blocking_and_stack(self):
        h = make_host(def_modal("m1"), def_modal("m2"), def_floating("f"))
        h.drain_events()
        h.open_panel("m1")
        h.drain_events()
        blocked = h.open_panel("f")
        self.assertEqual(blocked["reason"], "modal_blocking")
        self.assertEqual(h.drain_events(), [])
        h.open_panel("m2")
        view = h.get_view_model()
        self.assertEqual([x["panel_id"] for x in view["stack"]], ["m1", "m2"])
        self.assertEqual([x["blocked"] for x in view["stack"]], [True, False])
        self.assertEqual([x["is_active"] for x in view["stack"]], [False, True])
        self.assertEqual(view["summary"]["modal_open_count"], 2)
        self.assertEqual(view["summary"]["blocked_count"], 1)
        self.assertTrue(view["input_blocked"])
        h.drain_events()
        res = h.close_panel("m2", "program")
        self.assertEqual(res["active_panel_id"], "m1")
        events = h.drain_events()
        self.assertEqual([e["type"] for e in events], ["panel_closed", "panel_focused"])
        self.assertEqual(events[1]["payload"], {"panel_id": "m1", "previous_panel_id": "m2",
                                                "cause": "close", "active_panel_id": "m1"})
        self.assertTrue(h.is_input_blocked())
        # 模态可以压在非模态上
        h.open_panel("m1")
        self.assertEqual(h.get_stack(), ["m1"])

    def test_14_close_only_panel(self):
        h = make_host(def_modal("a"))
        h.open_panel("a")
        h.drain_events()
        rev = h.get_revision()
        res = h.close_panel("a", "program")
        self.assertEqual(res, {"ok": True, "panel_id": "a", "closed": True,
                               "reason": "program", "active_panel_id": None})
        self.assertEqual(h.get_revision(), rev + 1)
        self.assertIsNone(h.get_active_panel())
        self.assertFalse(h.is_input_blocked())
        self.assertEqual(h.get_stack(), [])
        events = h.drain_events()
        self.assertEqual([e["type"] for e in events], ["panel_closed"])
        self.assertEqual(events[0]["payload"], {"panel_id": "a", "reason": "program", "was_active": True,
                                                "active_panel_id": None, "stack": []})
        self.assertEqual(h.close_panel(None, "program")["reason"], "no_open_panel")
        self.assertEqual(h.request_close(None, "close_button")["reason"], "no_open_panel")

    def test_15_close_bottom_nonactive(self):
        h = make_host(def_floating("a"), def_floating("b"))
        h.open_panel("a")
        h.open_panel("b")
        h.drain_events()
        rev = h.get_revision()
        res = h.close_panel("a", "program")
        self.assertTrue(res["ok"])
        self.assertEqual(h.get_active_panel(), "b")
        self.assertEqual(h.get_stack(), ["b"])
        self.assertEqual(h.get_revision(), rev + 1)
        events = h.drain_events()
        self.assertEqual([e["type"] for e in events], ["panel_closed"])
        self.assertFalse(events[0]["payload"]["was_active"])

    def test_16_toggle_panel(self):
        h = make_host(def_floating("f"))
        self.assertEqual(h.toggle_panel("missing")["reason"], "unknown_panel")
        res = h.toggle_panel("f")
        self.assertTrue(res["ok"])
        self.assertFalse(res["already_open"])
        self.assertEqual(h.get_stack(), ["f"])
        res2 = h.toggle_panel("f")
        self.assertTrue(res2["ok"])
        self.assertTrue(res2["closed"])
        self.assertEqual(res2["reason"], "close_button")
        self.assertEqual(h.get_stack(), [])
        # 已开非活动 -> 聚焦
        h.open_panel("f")
        h.register_panel(def_floating("g"))
        h.open_panel("g")
        res3 = h.toggle_panel("f")
        self.assertEqual(res3, {"ok": True, "panel_id": "f", "already_active": False, "active_panel_id": "f"})
        # 被阻塞 -> panel_blocked
        h.register_panel(def_modal("m"))
        h.open_panel("m")
        self.assertEqual(h.toggle_panel("f")["reason"], "panel_blocked")
        resm = h.toggle_panel("m")
        self.assertTrue(resm["ok"])
        self.assertTrue(resm["closed"])
        self.assertEqual(resm["reason"], "close_button")
        self.assertEqual(h.get_active_panel(), "f")

    # ---------- 关闭策略 ----------
    def test_17_closable_false(self):
        h = make_host(def_modal("locked", closable=False, backdrop_close=False, escape_close=False))
        h.open_panel("locked")
        self.assertEqual(h.request_close("locked", "close_button")["reason"], "not_closable")
        self.assertEqual(h.request_close("locked", "backdrop")["reason"], "not_closable")
        self.assertEqual(h.request_close("locked", "escape")["reason"], "not_closable")
        self.assertTrue(h.close_panel("locked", "program")["ok"])
        h.open_panel("locked")
        self.assertTrue(h.close_panel("locked", "action")["ok"])

    def test_18_backdrop_and_escape_disabled(self):
        h = make_host(def_modal("a", backdrop_close=False, escape_close=False))
        h.open_panel("a")
        self.assertEqual(h.request_close("a", "backdrop")["reason"], "backdrop_close_disabled")
        self.assertEqual(h.request_close("a", "escape")["reason"], "escape_close_disabled")
        self.assertTrue(h.request_close("a", "close_button")["ok"])
        # 成功关闭后 active null
        self.assertIsNone(h.get_active_panel())

    def test_19_close_reason_and_nonactive_ui(self):
        h = make_host(def_floating("a"), def_floating("b"))
        h.open_panel("a")
        h.open_panel("b")
        self.assertEqual(h.request_close("b", "bogus")["reason"], "invalid_close_reason")
        self.assertEqual(h.close_panel("b", "close_button")["reason"], "invalid_close_reason")
        self.assertEqual(h.request_close("a", "backdrop")["reason"], "panel_blocked")
        self.assertEqual(h.request_close("a", "escape")["reason"], "panel_blocked")
        # 非活动面板 close_button 允许关闭
        self.assertTrue(h.request_close("a", "close_button")["ok"])
        self.assertEqual(h.get_active_panel(), "b")
        self.assertEqual(h.request_close("missing", "close_button")["reason"], "unknown_panel")
        self.assertEqual(h.request_close("a", "close_button")["reason"], "panel_not_open")
        self.assertEqual(h.close_panel("missing", "program")["reason"], "unknown_panel")
        self.assertEqual(h.close_panel("a", "program")["reason"], "panel_not_open")

    def test_20_program_close_blocked(self):
        h = make_host(def_modal("m1"), def_modal("m2"))
        h.open_panel("m1")
        h.open_panel("m2")
        h.drain_events()
        res = h.close_panel("m1", "program")
        self.assertTrue(res["ok"])
        self.assertEqual(h.get_active_panel(), "m2")
        self.assertEqual(h.get_stack(), ["m2"])
        events = h.drain_events()
        self.assertEqual([e["type"] for e in events], ["panel_closed"])
        self.assertFalse(events[0]["payload"]["was_active"])

    # ---------- 内容 / 动作 / 视图 / 事件 ----------
    def test_21_set_content_changed_and_same(self):
        h = make_host(def_modal("a"))
        h.open_panel("a")
        h.drain_events()
        rev = h.get_revision()
        res = h.set_content("a", {"type": "custom", "renderer": "demo", "data": {"a": 1, "b": 2}})
        self.assertEqual(res, {"ok": True, "panel_id": "a", "changed": True})
        self.assertEqual(h.get_revision(), rev + 1)
        events = h.drain_events()
        self.assertEqual([e["type"] for e in events], ["panel_content_changed"])
        self.assertEqual(events[0]["payload"]["content"],
                         {"type": "custom", "renderer": "demo", "view": None, "data": {"a": 1, "b": 2}, "meta": {}})
        # 相同内容不同键顺序 -> changed false
        res2 = h.set_content("a", {"data": {"b": 2, "a": 1}, "renderer": "demo", "type": "custom"})
        self.assertEqual(res2, {"ok": True, "panel_id": "a", "changed": False})
        self.assertEqual(h.get_revision(), rev + 1)
        self.assertEqual(h.drain_events(), [])
        # 返回值隔离
        view = h.get_view_model()
        view["stack"][0]["content"]["data"]["a"] = 99
        self.assertEqual(h.get_view_model()["stack"][0]["content"]["data"]["a"], 1)

    def test_22_set_content_blocked_and_failures(self):
        h = make_host(def_floating("low"), def_modal("top"))
        self.assertEqual(h.set_content("low", {"type": "custom"})["reason"], "panel_not_open")
        self.assertEqual(h.set_content("missing", {"type": "custom"})["reason"], "unknown_panel")
        self.assertEqual(h.set_content(123, {"type": "custom"})["reason"], "invalid_argument")
        h.open_panel("low")
        self.assertEqual(h.set_content("low", {"type": "bad"})["reason"], "invalid_content")
        h.open_panel("top")
        self.assertTrue(h.set_content("low", {"type": "custom", "data": {"bg": True}})["changed"])
        self.assertEqual(h.set_content("low", {"type": "custom", "data": {"bg": True}})["changed"], False)

    def test_23_request_action_success(self):
        h = make_host(def_modal("a", actions=[
            {"id": "ok", "label": "确定", "kind": "danger", "payload": {"n": [1, 2]}},
        ]))
        h.open_panel("a")
        h.drain_events()
        rev = h.get_revision()
        view_before = h.get_view_model()
        res = h.request_action("a", "ok")
        self.assertEqual(res, {"ok": True, "panel_id": "a", "action_id": "ok",
                               "action_kind": "danger", "label": "确定", "payload": {"n": [1, 2]}})
        self.assertEqual(h.get_revision(), rev)
        self.assertEqual(h.get_stack(), ["a"])
        self.assertEqual(h.get_view_model(), view_before)
        events = h.drain_events()
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["type"], "panel_action_requested")
        self.assertEqual(events[0]["payload"], {"panel_id": "a", "action_id": "ok",
                                                "action_kind": "danger", "label": "确定", "payload": {"n": [1, 2]}})
        # 返回值 payload 隔离
        res["payload"]["n"].append(3)
        self.assertEqual(h.get_panel_def("a")["actions"][0]["payload"]["n"], [1, 2])

    def test_24_request_action_failures(self):
        h = make_host(def_modal("a", actions=[
            {"id": "dis", "label": "禁用", "disabled": True},
            {"id": "hid", "label": "隐藏", "visible": False},
        ]), def_floating("low", actions=[{"id": "x", "label": "X"}]))
        self.assertEqual(h.request_action("a", "x")["reason"], "panel_not_open")
        h.open_panel("a")
        self.assertEqual(h.request_action("a", "nope")["reason"], "unknown_action")
        self.assertEqual(h.request_action("a", "dis")["reason"], "action_disabled")
        self.assertEqual(h.request_action("a", "hid")["reason"], "action_disabled")
        self.assertEqual(h.request_action("missing", "x")["reason"], "unknown_panel")
        self.assertEqual(h.request_action(1, "x")["reason"], "invalid_argument")
        self.assertEqual(h.request_action("a", 5)["reason"], "invalid_argument")
        # 被阻塞优先于 unknown_action
        h.close_panel("a", "program")
        h.open_panel("low")
        h.open_panel("a")
        self.assertEqual(h.request_action("low", "nope")["reason"], "panel_blocked")

    def test_25_view_model_summary_and_isolation(self):
        h = make_host(def_modal("m1"), def_modal("m2"), def_floating("f"), def_drawer("d"))
        h.open_panel("f")
        h.open_panel("m1")
        view = h.get_view_model()
        self.assertEqual(view["summary"], {"registered_count": 4, "open_count": 2, "modal_open_count": 1,
                                           "blocked_count": 1, "stack_depth": 2})
        self.assertTrue(view["input_blocked"])
        self.assertEqual([x["panel_id"] for x in view["stack"]], ["f", "m1"])
        stats = h.get_stats()
        for key, val in view["summary"].items():
            self.assertEqual(stats[key], val)
        self.assertEqual(stats["active_panel_id"], "m1")
        self.assertEqual(stats["revision"], h.get_revision())
        view["stack"].clear()
        view["summary"]["open_count"] = 99
        self.assertEqual(len(h.get_view_model()["stack"]), 2)
        self.assertEqual(h.get_view_model()["summary"]["open_count"], 2)

    def test_26_subscribe_drain_and_errors(self):
        h = make_host(def_modal("a"))
        self.assertEqual(h.subscribe("nope")["reason"], "invalid_argument")
        seen = []
        sub1 = h.subscribe(lambda ev: seen.append(ev))
        self.assertTrue(sub1["ok"])
        self.assertTrue(callable(sub1["unsubscribe"]))

        def boom(ev):
            raise RuntimeError("boom")

        sub2 = h.subscribe(boom)
        seen2 = []
        sub3 = h.subscribe(lambda ev: seen2.append(ev))
        h.open_panel("a")
        self.assertEqual(len(seen), 2)
        self.assertEqual(len(seen2), 2)
        self.assertEqual([e["type"] for e in seen], ["panel_opened", "panel_focused"])
        seen[0]["payload"]["stack"].append("hacked")
        self.assertEqual(seen2[0]["payload"]["stack"], ["a"])
        events = h.drain_events()
        self.assertEqual(len(events), 2)
        self.assertEqual([e["seq"] for e in events], [2, 3])
        self.assertEqual(h.drain_events(), [])
        self.assertEqual(h.get_event_count(), 3)
        # 退订幂等，后续事件 seq 不回退
        sub1["unsubscribe"]()
        sub1["unsubscribe"]()
        sub2["unsubscribe"]()
        h.close_panel("a", "program")
        self.assertEqual(len(seen), 2)
        self.assertEqual(len(seen2), 3)
        events2 = h.drain_events()
        self.assertEqual(events2[0]["seq"], 4)
        sub3["unsubscribe"]()

    def test_27_gm014_gm015_chain(self):
        reg = gm014.create_settings_registry()
        reg.register_settings(gm014.DEMO_DEFS)
        form = gm015.create_form_renderer()
        self.assertTrue(form.load_schema(reg.get_view_state())["ok"])
        host = gm016.create_panel_host()
        host.register_panel({
            "id": "settings", "kind": "modal", "title": "设置", "modal": True,
            "content": {"type": "form", "renderer": "form.renderer", "view": form.get_view_model()},
            "actions": [
                {"id": "apply", "label": "应用修改", "kind": "primary"},
                {"id": "cancel", "label": "取消", "kind": "secondary"},
                {"id": "reset", "label": "恢复默认", "kind": "ghost"},
            ],
        })
        seen = []
        host.subscribe(lambda ev: seen.append(ev["type"]))
        host.open_panel("settings")
        self.assertTrue(form.set_draft_value("fxTier", "high")["ok"])
        snap = host.set_content("settings", {"type": "form", "renderer": "form.renderer",
                                             "view": form.get_view_model()})
        self.assertTrue(snap["changed"])
        host.drain_events()
        seen.clear()
        applied = {"done": False}

        def on_event(ev):
            if ev["type"] == "panel_action_requested" and ev["payload"]["action_id"] == "apply":
                req = form.request_apply()
                if req["ok"] and req["has_changes"]:
                    reg.set_values(req["patch"])
                    form.accept_applied()
                    host.close_panel("settings", "action")
                    applied["done"] = True

        unsub = host.subscribe(on_event)["unsubscribe"]
        res = host.request_action("settings", "apply")
        self.assertTrue(res["ok"])
        self.assertTrue(applied["done"])
        self.assertEqual(reg.get_value("fxTier"), "high")
        self.assertFalse(form.is_dirty())
        self.assertEqual(host.get_stack(), [])
        events = host.drain_events()
        self.assertEqual([e["type"] for e in events],
                         ["panel_action_requested", "panel_closed"])
        unsub()

    def test_28_cancel_and_reset_chain(self):
        reg = gm014.create_settings_registry()
        reg.register_settings(gm014.DEMO_DEFS)
        form = gm015.create_form_renderer()
        form.load_schema(reg.get_view_state())
        host = gm016.create_panel_host()
        host.register_panel({
            "id": "settings", "kind": "modal", "title": "设置",
            "content": {"type": "form", "renderer": "form.renderer", "view": form.get_view_model()},
            "actions": [
                {"id": "apply", "label": "应用修改", "kind": "primary"},
                {"id": "cancel", "label": "取消", "kind": "secondary"},
                {"id": "reset", "label": "恢复默认", "kind": "ghost"},
            ],
        })
        reset_log = []

        def on_event(ev):
            if ev["type"] != "panel_action_requested":
                return
            action = ev["payload"]["action_id"]
            if action == "cancel":
                form.revert_all()
                host.close_panel("settings", "action")
            elif action == "reset":
                req = form.request_reset("all")
                reset_log.append(req)
                reg.reset_all()
                form.load_schema(reg.get_view_state())
                host.set_content("settings", {"type": "form", "renderer": "form.renderer",
                                              "view": form.get_view_model()})

        unsub = host.subscribe(on_event)["unsubscribe"]
        host.open_panel("settings")
        form.set_draft_value("fxTier", "low")
        host.request_action("settings", "reset")
        self.assertEqual(len(reset_log), 1)
        self.assertTrue(reset_log[0]["ok"])
        self.assertEqual(reg.get_value("fxTier"), "medium")
        self.assertFalse(form.is_dirty())
        self.assertEqual(host.get_stack(), ["settings"])
        self.assertEqual(host.get_view_model()["stack"][0]["content"]["view"]["dirty"], False)
        form.set_draft_value("fxTier", "high")
        host.request_action("settings", "cancel")
        self.assertEqual(form.get_draft_value("fxTier"), "medium")
        self.assertEqual(form.get_view_model()["dirty"], False)
        self.assertEqual(host.get_stack(), [])
        unsub()

    def test_29_confirm_dialog_chain(self):
        h = make_host(def_modal("confirm", title="确认", content={"type": "custom", "renderer": "confirm.text",
                                                                "data": {"text": "退出？"}},
                                actions=[{"id": "confirm", "label": "确定退出", "kind": "danger"},
                                         {"id": "cancel", "label": "取消", "kind": "secondary"},
                                         {"id": "off", "label": "停用", "disabled": True}]))
        h.open_panel("confirm")
        # 没有监听者时动作不会自动关闭
        h.request_action("confirm", "confirm")
        self.assertEqual(h.get_stack(), ["confirm"])
        h.drain_events()
        handled = []

        def on_event(ev):
            if ev["type"] == "panel_action_requested" and ev["payload"]["action_id"] == "confirm":
                handled.append(ev["payload"])
                h.close_panel("confirm", "action")

        unsub = h.subscribe(on_event)["unsubscribe"]
        res = h.request_action("confirm", "confirm")
        self.assertTrue(res["ok"])
        self.assertEqual(len(handled), 1)
        self.assertEqual(handled[0]["action_kind"], "danger")
        self.assertEqual(h.get_stack(), [])
        h.open_panel("confirm")
        self.assertEqual(h.request_action("confirm", "off")["reason"], "action_disabled")
        unsub()

    def test_30_parity_with_node(self):
        out = subprocess.check_output(["node", str(NODE_TEST), "--parity"], text=True, encoding="utf-8")
        js_demo = json.loads(out)
        py_demo = gm016.demo_run()
        self.assertEqual(py_demo, js_demo)
        self.assertEqual(py_demo["module_id"], "generic:panel-host")
        self.assertEqual(py_demo["version"], "0.1.0")

    def test_31_reserved_interfaces(self):
        h = make_host()
        for name in ("open_panel_instance", "dock_panel", "set_panel_animation", "set_theme_tokens",
                     "set_focus_trap", "load_content_async", "export_ui_state", "import_ui_state"):
            res = getattr(h, name)()
            self.assertEqual(res["ok"], False)
            self.assertEqual(res["supported"], False)
            self.assertEqual(res["status"], "reserved")
            self.assertEqual(res["reason"], "reserved_feature")
            self.assertEqual(res["feature"], name)
            self.assertEqual(res["policy"], "P1")
        for name in ("arrange_windows", "set_window_drag_resize", "set_nested_container"):
            res = getattr(h, name)()
            self.assertEqual(res["policy"], "P2")
            self.assertEqual(res["reason"], "reserved_feature")

    def test_32_open_override_and_options_validation(self):
        h = make_host(def_modal("a", content={"type": "custom", "data": {"v": "def"}}))
        self.assertEqual(h.open_panel("a", "x")["reason"], "invalid_argument")
        self.assertEqual(h.open_panel("a", {"bad": 1})["reason"], "invalid_argument")
        self.assertEqual(h.open_panel("a", {"content": {"type": "bad"}})["reason"], "invalid_content")
        # options.content 在校验 unknown_panel 之前
        self.assertEqual(h.open_panel("missing", {"content": {"type": "bad"}})["reason"], "invalid_content")
        self.assertEqual(h.open_panel("missing")["reason"], "unknown_panel")
        h.open_panel("a", {"content": {"type": "custom", "data": {"v": "override"}}})
        self.assertEqual(h.get_view_model()["stack"][0]["content"]["data"], {"v": "override"})
        self.assertEqual(h.get_panel_def("a")["content"]["data"], {"v": "def"})
        h.close_panel("a", "program")
        h.open_panel("a")
        self.assertEqual(h.get_view_model()["stack"][0]["content"]["data"], {"v": "def"})

    def test_33_validation_order(self):
        h = make_host(def_modal("a", content={"type": "custom", "data": {"v": 1}}))
        # invalid_panel_id 优先于 unsupported_kind
        self.assertEqual(h.register_panel({"id": "", "kind": "bad"})["reason"], "invalid_panel_id")
        # unsupported_panel_kind 优先于 unknown field
        self.assertEqual(h.register_panel({"id": "x", "kind": "bad", "nope": 1})["reason"], "unsupported_panel_kind")
        # 已存在 id 但 content 非法 -> invalid_content 优先于 panel_exists
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "bad"}))["reason"], "invalid_content")
        # 重复 action id 与 invalid action 同时存在时 invalid_action_def 优先
        self.assertEqual(h.register_panel(def_modal("b", actions=[
            {"id": "x", "label": "X"}, {"id": "x", "label": "Y"}, {"id": "", "label": "Z"}]))["reason"],
                         "invalid_action_def")
        # request_action invalid_argument 优先
        self.assertEqual(h.request_action("", "x")["reason"], "invalid_argument")
        # close reason invalid 优先于 no_open_panel
        self.assertEqual(h.request_close(None, "bad")["reason"], "invalid_close_reason")
        self.assertEqual(h.close_panel(None, "bad")["reason"], "invalid_close_reason")
        # request_close invalid_argument panel id 优先于 invalid reason
        self.assertEqual(h.request_close(123, "bad")["reason"], "invalid_argument")

    def test_34_json_cycle_and_functions(self):
        h = make_host()
        cyc = {}
        cyc["self"] = cyc
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "custom", "data": cyc}))["reason"], "invalid_content")
        self.assertEqual(h.register_panel(def_modal("a", meta=cyc))["reason"], "invalid_panel_def")
        self.assertEqual(h.register_panel(def_modal("a", content={"type": "custom", "data": (1, 2)}))["reason"], "invalid_content")
        view = h.get_view_model()
        self.assertTrue(math.isfinite(view["revision"]))

    def test_35_close_program_by_default_and_event_seq(self):
        h = make_host(def_modal("a"))
        h.open_panel("a")
        events = h.drain_events()
        self.assertEqual([e["seq"] for e in events], [2, 3])
        h.close_panel()
        events2 = h.drain_events()
        self.assertEqual([e["seq"] for e in events2], [4])
        self.assertEqual(events2[0]["payload"]["reason"], "program")
        self.assertEqual(h.get_event_count(), 4)
        self.assertEqual(h.drain_events(), [])


if __name__ == "__main__":
    unittest.main(verbosity=2)