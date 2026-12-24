#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM021 角色动作状态机 · Python 核心单元测试（AA-01 ~ AA-10 / A1 ~ A12 验收口径）。"""
import copy
import math
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "standard", "python")))
import main as core  # noqa: E402


def new_sys(config=None):
    s = core.create_actor_action_system(config)
    return s


def reg_default(s, **opts):
    d = core.create_default_action_set(opts or None)
    r = s.register_action_set(d)
    assert r["ok"], r
    return d


def bind_default(s, actor_id="hero", **extra):
    init = {"actor_id": actor_id, "action_set_id": "arpg_hero_default"}
    init.update(extra)
    r = s.bind_actor(init)
    assert r["ok"], r
    return r


def types(events):
    return [e["type"] for e in events]


def custom_minimal_set(sid="mini"):
    return {
        "id": sid,
        "default_state": "idle",
        "states": [
            {"id": "idle", "category": "locomotion", "loop_mode": "loop", "frame_count": 2, "fps": 10,
             "priority": 0, "interruptible": True, "can_move": True, "can_turn": True, "next_state": None},
            {"id": "walk", "category": "locomotion", "loop_mode": "loop", "frame_count": 2, "fps": 10,
             "priority": 10, "interruptible": True, "next_state": None},
            {"id": "attack", "category": "attack", "loop_mode": "once_return", "frame_count": 8, "fps": 10,
             "priority": 50, "interruptible": False, "next_state": "idle",
             "windows": [
                 {"tag": "startup", "start_frame": 0, "end_frame": 2},
                 {"tag": "active", "start_frame": 2, "end_frame": 4},
                 {"tag": "recovery", "start_frame": 4, "end_frame": 8,
                  "cancel_into": ["walk", "attack2", "walk"]},
             ]},
            {"id": "attack2", "category": "attack", "loop_mode": "once_return", "frame_count": 4, "fps": 10,
             "priority": 50, "interruptible": False, "next_state": "idle",
             "windows": [{"tag": "recovery", "start_frame": 2, "end_frame": 4, "cancel_into": ["*"]}]},
            {"id": "dodge", "category": "other", "loop_mode": "once_return", "frame_count": 6, "fps": 10,
             "priority": 55, "interruptible": False, "next_state": "idle",
             "windows": [{"tag": "invuln", "start_frame": 1, "end_frame": 3, "invulnerable": True}]},
            {"id": "hit", "category": "reaction", "loop_mode": "once_return", "frame_count": 2, "fps": 10,
             "priority": 70, "interruptible": False, "next_state": "idle"},
            {"id": "dead", "category": "dead", "loop_mode": "once_hold", "frame_count": 2, "fps": 10,
             "priority": 100, "interruptible": False, "next_state": None},
        ],
    }


class TestConfigAndRegistry(unittest.TestCase):
    def test_default_config(self):
        s = new_sys()
        c = s.config
        self.assertEqual(c["schema"], core.CONFIG_SCHEMA)
        self.assertEqual(c["max_action_sets"], 64)
        self.assertEqual(c["max_actors"], 512)
        self.assertEqual(c["max_events"], 512)
        self.assertEqual(c["default_fps"], 12.0)
        self.assertEqual(c["default_buffer_seconds"], 0.15)
        self.assertEqual(c["max_buffered"], 1)
        self.assertTrue(c["strict_unknown_fields"])
        self.assertEqual(s.revision, 0)
        self.assertEqual(s.get_summary()["action_sets"], 0)

    def test_config_invalid(self):
        bad = [
            [], "x", {"schema": "wrong"}, {"max_action_sets": 0}, {"max_actors": -1},
            {"max_events": 0}, {"max_buffered": 0}, {"default_fps": 0},
            {"default_fps": float("inf")}, {"default_buffer_seconds": -0.1},
            {"default_buffer_seconds": float("nan")}, {"max_actors": True},
            {"unknown_key": 1}, {"strict_unknown_fields": "yes"},
        ]
        for cfg in bad:
            with self.assertRaises(core.ActorActionError) as ctx:
                new_sys(cfg)
            self.assertEqual(ctx.exception.code, "invalid_config", cfg)
        # strict=false 放行未知字段
        s = new_sys({"strict_unknown_fields": False, "whatever": 1})
        self.assertFalse(s.config["strict_unknown_fields"])

    def test_register_default_and_queries(self):
        s = new_sys()
        d = core.create_default_action_set()
        self.assertEqual([x["id"] for x in d["states"]],
                         ["idle", "walk", "run", "jump", "attack", "hit", "knockdown", "dead",
                          "getup", "cast", "guard", "dodge", "fall", "land"])
        r = s.register_action_set(d)
        self.assertTrue(r["ok"])
        self.assertEqual(r["revision"], 1)
        self.assertTrue(s.has_action_set("arpg_hero_default"))
        self.assertIsNone(s.get_action_set("nope"))
        self.assertEqual(s.list_action_sets()[0]["id"], "arpg_hero_default")
        got = s.get_action_set("arpg_hero_default")
        st = {x["id"]: x for x in got["states"]}
        # 默认模板关键数值
        self.assertEqual((st["idle"]["frame_count"], st["idle"]["fps"], st["idle"]["loop_mode"]), (4, 8.0, "loop"))
        self.assertEqual((st["walk"]["frame_count"], st["walk"]["priority"], st["walk"]["move_speed_scale"]), (6, 10, 1.0))
        self.assertEqual((st["run"]["frame_count"], st["run"]["fps"], st["run"]["move_speed_scale"]), (6, 12.0, 1.5))
        self.assertEqual(st["jump"]["next_state"], "idle")
        self.assertTrue(st["jump"]["airborne"])
        self.assertEqual([w["tag"] for w in st["jump"]["windows"]], ["airborne", "landing"])
        self.assertEqual(st["attack"]["windows"][0]["tag"], "startup")
        self.assertEqual(st["attack"]["frame_events"], [{"frame": 3, "name": "attack_swing", "payload": {}}])
        self.assertEqual([w["tag"] for w in st["attack"]["windows"]], ["startup", "hitbox", "active", "recovery"])
        self.assertGreater(st["hit"]["priority"], st["attack"]["priority"])
        self.assertEqual(st["knockdown"]["loop_mode"], "once_hold")
        self.assertEqual(st["knockdown"]["windows"][0]["cancel_into"], ["getup"])
        self.assertEqual(st["dead"]["loop_mode"], "once_hold")
        self.assertIsNone(st["dead"]["next_state"])
        self.assertEqual(st["dead"]["priority"], 100)
        self.assertTrue(st["getup"]["windows"][0]["invulnerable"])
        self.assertTrue(st["cast"]["windows"][0]["super_armor"])
        self.assertEqual(st["dodge"]["windows"][1]["cancel_into"], ["attack", "walk", "run"])
        # 重复登记
        r2 = s.register_action_set(d)
        self.assertEqual(r2["error"], "action_set_exists")
        self.assertEqual(s.revision, 1)

    def test_default_template_options(self):
        # overrides 改优先级 / 窗口 / 帧
        d = core.create_default_action_set({"overrides": {
            "idle": {"priority": 7, "frames": [{"duration": 0.1}, {"duration": 0.2}]},
            "attack": {"priority": 60, "windows": [{"tag": "active", "start_frame": 1, "end_frame": 3,
                                                     "cancel_into": ["dodge"]}],
                       "frame_events": [{"frame": 1, "name": "swing"}]},
        }})
        st = {x["id"]: x for x in d["states"]}
        self.assertEqual(st["idle"]["frame_count"], 2)
        self.assertEqual([f["duration"] for f in st["idle"]["frames"]], [0.1, 0.2])
        self.assertEqual(st["idle"]["priority"], 7)
        self.assertEqual(st["attack"]["priority"], 60)
        self.assertEqual(st["attack"]["windows"][0]["tag"], "active")
        self.assertEqual(st["attack"]["frame_events"][0]["name"], "swing")
        # 裁剪可选态 getup → knockdown getup 窗口同步删除；裁剪 land → landing.cancel_into 过滤
        d2 = core.create_default_action_set({"exclude": ["getup", "land"]})
        st2 = {x["id"]: x for x in d2["states"]}
        self.assertNotIn("getup", st2)
        self.assertEqual(st2["knockdown"]["windows"], [])
        jump_w = {w["tag"]: w for w in st2["jump"]["windows"]}
        self.assertEqual(jump_w["landing"]["cancel_into"], ["idle"])
        # 必选态不可裁
        with self.assertRaises(core.ActorActionError) as ctx:
            core.create_default_action_set({"exclude": ["idle"]})
        self.assertEqual(ctx.exception.code, "invalid_argument")
        # extra_states
        d3 = core.create_default_action_set({"extra_states": [{
            "id": "attack2", "category": "attack", "loop_mode": "once_return", "frame_count": 4,
            "fps": 10, "priority": 50, "next_state": "idle",
        }]})
        self.assertIn("attack2", [x["id"] for x in d3["states"]])
        # 非法 options
        for opts in [[], {"nope": 1}, {"include": ["zzz"]}, {"overrides": {"zzz": {}}},
                     {"overrides": {"idle": []}}, {"include": ["idle"]}]:
            with self.assertRaises(core.ActorActionError) as ctx:
                core.create_default_action_set(opts)
            self.assertEqual(ctx.exception.code, "invalid_argument", opts)

    def test_register_validation_errors(self):
        s = new_sys()
        base = custom_minimal_set()

        def mutate(fn):
            d = copy.deepcopy(base)
            fn(d)
            return d

        cases = [
            ("not_dict", "invalid_action_set", lambda d: None),
            ("missing_id", "invalid_action_set", lambda d: d.pop("id")),
            ("empty_states", "invalid_action_set", lambda d: d.__setitem__("states", [])),
            ("unknown_set_key", "invalid_action_set", lambda d: d.__setitem__("zzz", 1)),
            ("missing_default", "missing_default_state", lambda d: d.__setitem__("default_state", "nope")),
            ("dup_action", "duplicate_action", lambda d: d["states"].append(copy.deepcopy(d["states"][0]))),
            ("bad_category", "invalid_action_def", lambda d: d["states"][0].__setitem__("category", "fly")),
            ("bad_loop", "invalid_action_def", lambda d: d["states"][0].__setitem__("loop_mode", "pingpong")),
            ("fc_zero", "invalid_action_def", lambda d: d["states"][0].__setitem__("frame_count", 0)),
            ("fc_bool", "invalid_action_def", lambda d: d["states"][0].__setitem__("frame_count", True)),
            ("fps_zero", "invalid_action_def", lambda d: d["states"][0].__setitem__("fps", 0)),
            ("frames_empty", "invalid_action_def", lambda d: d["states"][0].__setitem__("frames", [])),
            ("frame_dur_zero", "invalid_action_def", lambda d: d["states"][0].__setitem__("frames", [{"duration": 0}])),
            ("frames_mismatch", "invalid_action_def", lambda d: d["states"][0].__setitem__("frames", [{"duration": 0.1}])),
            ("priority_neg", "invalid_action_def", lambda d: d["states"][1].__setitem__("priority", -1)),
            ("priority_float", "invalid_action_def", lambda d: d["states"][1].__setitem__("priority", 1.5)),
            ("priority_over", "invalid_action_def", lambda d: d["states"][1].__setitem__("priority", 1001)),
            ("interruptible_nonbool", "invalid_action_def", lambda d: d["states"][0].__setitem__("interruptible", 1)),
            ("window_range", "invalid_action_def", lambda d: d["states"][2]["windows"][0].__setitem__("start_frame", 2)),
            ("window_end_over", "invalid_action_def", lambda d: d["states"][2]["windows"][0].__setitem__("end_frame", 99)),
            ("window_tag_empty", "invalid_action_def", lambda d: d["states"][2]["windows"][0].__setitem__("tag", "")),
            ("window_cancel_unknown", "invalid_action_def",
             lambda d: d["states"][2]["windows"][0].__setitem__("cancel_into", ["ghost"])),
            ("frame_event_oob", "invalid_action_def",
             lambda d: d["states"][2].__setitem__("frame_events", [{"frame": 8, "name": "x"}])),
            ("frame_event_noname", "invalid_action_def",
             lambda d: d["states"][2].__setitem__("frame_events", [{"frame": 1, "name": ""}])),
            ("next_self", "invalid_action_def", lambda d: d["states"][2].__setitem__("next_state", "attack")),
            ("next_unknown", "invalid_action_def", lambda d: d["states"][2].__setitem__("next_state", "ghost")),
            ("dead_loop", "invalid_action_def", lambda d: d["states"][6].__setitem__("loop_mode", "once_return")),
            ("dead_next", "invalid_action_def", lambda d: d["states"][6].__setitem__("next_state", "idle")),
            ("scale_neg", "invalid_action_def", lambda d: d["states"][0].__setitem__("move_speed_scale", -1)),
            ("unknown_action_key", "invalid_action_def", lambda d: d["states"][0].__setitem__("zzz", 1)),
            ("tags_nonlist", "invalid_action_def", lambda d: d["states"][0].__setitem__("tags", "x")),
            ("meta_nonobj", "invalid_action_def", lambda d: d["states"][0].__setitem__("meta", [])),
            ("meta_nan", "invalid_action_def", lambda d: d["states"][0].__setitem__("meta", {"x": float("nan")})),
        ]
        for name, code, fn in cases:
            with self.subTest(name=name):
                rev = s.revision
                raw = None if name == "not_dict" else mutate(fn)
                r = s.register_action_set(raw)
                self.assertFalse(r["ok"], name)
                self.assertEqual(r["error"], code, (name, r))
                self.assertEqual(s.revision, rev, name)
                self.assertEqual(s.list_action_sets(), [], name)

    def test_register_limits_and_remove(self):
        s = new_sys({"max_action_sets": 1})
        d = core.create_default_action_set()
        self.assertTrue(s.register_action_set(d)["ok"])
        r = s.register_action_set(custom_minimal_set("mini"))
        self.assertEqual(r["error"], "action_set_limit_reached")
        bind_default(s, "hero")
        r = s.remove_action_set("arpg_hero_default")
        self.assertEqual(r["error"], "action_set_in_use")
        self.assertTrue(s.unbind_actor("hero")["ok"])
        r = s.remove_action_set("arpg_hero_default")
        self.assertTrue(r["ok"])
        self.assertFalse(s.has_action_set("arpg_hero_default"))
        self.assertEqual(s.remove_action_set("arpg_hero_default")["error"], "unknown_action_set")

    def test_strict_false_ignores_unknown_action_keys(self):
        s = new_sys({"strict_unknown_fields": False})
        d = custom_minimal_set()
        d["extra_root"] = 1
        d["states"][0]["extra_action"] = {"x": 1}
        d["states"][0]["windows"] = [{"tag": "w", "start_frame": 0, "end_frame": 1, "zzz": 1}]
        r = s.register_action_set(d)
        self.assertTrue(r["ok"], r)


class TestBindingRequestRules(unittest.TestCase):
    def setUp(self):
        self.s = new_sys()
        reg_default(self.s)
        bind_default(self.s, "hero")

    def test_bind_initial_and_errors(self):
        s = self.s
        # bind 后初始快照
        snap = s.get_snapshot("hero")
        self.assertEqual(snap["schema"], core.VIEW_SCHEMA)
        self.assertEqual(snap["module_id"], core.MODULE_ID)
        self.assertEqual(snap["state"], "idle")
        self.assertEqual(snap["frame_index"], 0)
        self.assertEqual(snap["action_elapsed"], 0.0)
        self.assertIsNone(snap["buffer"])
        self.assertEqual(snap["revision"], 0)
        self.assertEqual(snap["tick_count"], 0)
        self.assertEqual(snap["facing"], "right")
        self.assertEqual(s.drain_events(), [])  # bind 不发事件
        self.assertEqual(s.revision, 2)  # register + bind
        # 指定初始态 / 朝向 / meta
        r = s.bind_actor({"actor_id": "mob", "action_set_id": "arpg_hero_default",
                          "initial_state": "run", "facing": "left", "meta": {"hp": 10}})
        self.assertTrue(r["ok"])
        self.assertEqual(r["actor"]["state"], "run")
        self.assertEqual(r["actor"]["facing"], "left")
        self.assertEqual(r["actor"]["meta"], {"hp": 10})
        self.assertEqual(r["actor"]["revision"], 0)
        self.assertEqual(s.drain_events(), [])
        # 重复
        self.assertEqual(s.bind_actor({"actor_id": "hero", "action_set_id": "arpg_hero_default"})["error"], "actor_exists")
        # 未知动作集 / 状态 / 朝向 / 入参
        self.assertEqual(s.bind_actor({"actor_id": "x", "action_set_id": "nope"})["error"], "unknown_action_set")
        self.assertEqual(s.bind_actor({"actor_id": "x", "action_set_id": "arpg_hero_default",
                                       "initial_state": "fly"})["error"], "unknown_state")
        self.assertEqual(s.bind_actor({"actor_id": "x", "action_set_id": "arpg_hero_default",
                                       "facing": "north"})["error"], "invalid_facing")
        self.assertEqual(s.bind_actor(None)["error"], "invalid_actor")
        self.assertEqual(s.bind_actor({"actor_id": "", "action_set_id": "arpg_hero_default"})["error"], "invalid_actor")
        self.assertEqual(s.bind_actor({"actor_id": "x", "action_set_id": "arpg_hero_default",
                                       "meta": []})["error"], "invalid_actor")
        self.assertEqual(s.bind_actor({"actor_id": "x", "action_set_id": "arpg_hero_default",
                                       "zzz": 1})["error"], "invalid_actor")
        # 上限
        s2 = new_sys({"max_actors": 1})
        reg_default(s2)
        bind_default(s2, "a")
        self.assertEqual(s2.bind_actor({"actor_id": "b", "action_set_id": "arpg_hero_default"})["error"],
                         "actor_limit_reached")
        # unbind
        self.assertTrue(s.unbind_actor("mob")["ok"])
        self.assertEqual(s.unbind_actor("mob")["error"], "unknown_actor")
        self.assertFalse(s.has_actor("mob"))
        self.assertIsNone(s.get_actor("mob"))
        self.assertEqual(s.get_snapshot("mob")["error"], "unknown_actor")
        self.assertFalse(s.is_window_active("mob", "x")["ok"])

    def test_priority_interrupt_chain(self):
        s = self.s
        s.drain_events()
        # idle -> walk 接受（interruptible 原因）
        r = s.request_action("hero", "walk", {"source": "input"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "interruptible")
        # walk -> run 同优先级且可打断
        r = s.request_action("hero", "run", {"source": "input", "facing": "left"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "interruptible")
        self.assertEqual(s.get_snapshot("hero")["facing"], "left")
        s.drain_events()
        # run -> attack
        r = s.request_action("hero", "attack", {"source": "input"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["state"], "attack")
        ev = s.drain_events()
        self.assertEqual(types(ev), ["action_finished", "state_changed", "action_started", "window_entered"])
        self.assertEqual(ev[0]["payload"]["reason"], "cancelled")
        self.assertEqual(ev[0]["payload"]["loop"], False)
        self.assertEqual(ev[1]["payload"], {"actor_id": "hero", "from": "run", "to": "attack", "reason": "interruptible"})
        self.assertEqual(ev[2]["payload"]["source"], "input")
        self.assertEqual(ev[3]["payload"]["tags"], ["startup"])
        # attack 中请求 walk 被锁并进入缓冲
        r = s.request_action("hero", "walk", {"source": "input"})
        self.assertFalse(r["ok"])
        self.assertTrue(r["buffered"])
        self.assertEqual(r["reason"], "buffered")
        self.assertEqual(s.get_snapshot("hero")["buffer"]["target"], "walk")
        self.assertEqual(types(s.drain_events()), ["action_buffered"])
        # attack 中 hit 反应类打断 attack
        r = s.request_action("hero", "hit", {"source": "damage"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "reaction")
        ev = s.drain_events()
        # 旧 attack 活跃窗口 startup 退出 + cancelled 等
        self.assertIn("window_exited", types(ev))
        self.assertEqual(ev[types(ev).index("state_changed")]["payload"], {
            "actor_id": "hero", "from": "attack", "to": "hit", "reason": "reaction"})
        # hit 中请求 attack（attack priority 50 < hit 70，hit 不可打断）
        r = s.request_action("hero", "attack", {"buffer": False})
        self.assertFalse(r["ok"])
        self.assertFalse(r["buffered"])
        self.assertEqual(r["reason"], "locked")
        self.assertEqual(r["error"], "action_locked")
        self.assertEqual(types(s.drain_events()), ["action_rejected"])
        # 同状态请求
        r = s.request_action("hero", "hit", {"buffer": False})
        self.assertFalse(r["ok"])
        self.assertEqual(r["reason"], "same_action")
        # restart 同状态
        s.drain_events()
        r = s.request_action("hero", "hit", {"restart": True})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "same_restart")
        self.assertEqual(s.get_snapshot("hero")["frame_index"], 0)
        ev = s.drain_events()
        self.assertEqual(types(ev)[:3], ["action_finished", "state_changed", "action_started"])
        self.assertEqual(ev[1]["payload"]["reason"], "same_restart")
        self.assertEqual(ev[1]["payload"]["from"], "hit")
        # force 强制切换（非 dead）
        r = s.request_action("hero", "walk", {"force": True})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "force")
        # dead 终态
        s.drain_events()
        r = s.request_action("hero", "dead", {"source": "damage"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "reaction")
        self.assertEqual(types(s.drain_events())[:3], ["action_finished", "state_changed", "action_started"])
        s.drain_events()
        r = s.request_action("hero", "idle")
        self.assertFalse(r["ok"])
        self.assertEqual(r["reason"], "actor_dead")
        self.assertEqual(r["error"], "actor_dead")
        self.assertEqual(types(s.drain_events()), ["action_rejected"])
        r = s.request_action("hero", "dead", {"force": True})
        self.assertEqual(r["reason"], "actor_dead")
        r = s.force_state("hero", "idle")
        self.assertEqual(r["error"], "actor_dead")
        # reset_actor 唯一复位口
        s.drain_events()
        r = s.reset_actor("hero")
        self.assertTrue(r["ok"])
        self.assertEqual(r["state"], "idle")
        ev = s.drain_events()
        self.assertEqual(types(ev), ["state_changed", "action_started"])
        self.assertEqual(ev[0]["payload"]["reason"], "reset")
        self.assertEqual(ev[1]["payload"]["source"], "reset")

    def test_unknown_target_and_options_errors(self):
        s = self.s
        s.drain_events()
        r = s.request_action("hero", "nope")
        self.assertFalse(r["ok"])
        self.assertEqual(r["reason"], "unknown_target")
        self.assertEqual(types(s.drain_events()), ["action_rejected"])
        r = s.request_action("hero", "walk", {"zzz": 1})
        self.assertEqual(r["error"], "invalid_argument")
        self.assertEqual(r["reason"], "invalid_argument")
        r = s.request_action("hero", "walk", {"facing": "north"})
        self.assertEqual(r["error"], "invalid_facing")
        r = s.request_action("nobody", "walk")
        self.assertEqual(r["error"], "unknown_actor")
        r = s.request_action("hero", "walk", "bad")
        self.assertEqual(r["error"], "invalid_argument")
        r = s.request_action("hero", "walk", {"force": 1})
        self.assertEqual(r["error"], "invalid_argument")
        # 失败零副作用
        self.assertEqual(s.get_snapshot("hero")["state"], "idle")
        self.assertEqual(s.get_snapshot("hero")["revision"], 0)
        self.assertEqual(s.revision, 2)

    def test_cancel_window_and_targets(self):
        s = new_sys({"default_buffer_seconds": 0})
        s.register_action_set(custom_minimal_set())
        s.bind_actor({"actor_id": "a", "action_set_id": "mini"})
        self.assertTrue(s.request_action("a", "attack")["ok"])
        # frame 0..1 startup: cancel_targets []
        self.assertEqual(s.get_cancel_targets("a"), [])
        self.assertTrue(s.tick("a", 0.2)["state"] == "attack")  # frame2 active [2,4)
        self.assertEqual(s.get_snapshot("a")["frame_index"], 2)
        self.assertEqual(s.get_cancel_targets("a"), [])
        # frame 4 recovery [4,8): cancel_targets 按动作集定义顺序 [attack2, walk] 去重
        s.tick("a", 0.2)
        snap = s.get_snapshot("a")
        self.assertEqual(snap["frame_index"], 4)
        self.assertEqual(snap["cancel_targets"], ["walk", "attack2"])  # 状态定义顺序：walk 在前
        # 窗口内请求 attack2（同优先级、不可打断）仍被接受 cancel_window
        r = s.request_action("a", "attack2", {"source": "input"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "cancel_window")
        # attack2 frame 2 recovery 带 "*"
        s.tick("a", 0.2)
        self.assertEqual(s.get_cancel_targets("a"), ["*"])
        snap = s.get_snapshot("a")
        self.assertIn("recovery", [w["tag"] for w in snap["active_windows"]])
        # "*" 下请求 dodge 接受
        r = s.request_action("a", "dodge")
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "cancel_window")
        # 窗口外请求 walk 被锁（dodge 不可打断，walk 优先级低）
        r = s.request_action("a", "walk")
        self.assertFalse(r["ok"])
        self.assertEqual(r["reason"], "locked")
        # 窗口边界 tick 0.1 -> frame1 invuln active
        s.tick("a", 0.1)
        self.assertTrue(s.is_invulnerable("a"))
        self.assertTrue(s.is_window_active("a", "invuln"))
        self.assertFalse(s.is_window_active("a", "nope"))
        s.tick("a", 0.2)  # frame3? elapsed 0.3 -> frame3, invuln [1,3) 已退出
        self.assertFalse(s.is_invulnerable("a"))
        self.assertEqual(s.is_window_active("a", "")["error"], "invalid_argument")

    def test_invuln_and_super_armor(self):
        s = self.s
        s.drain_events()
        # cast super_armor [0,4) = 0..0.3333s
        self.assertTrue(s.request_action("hero", "cast")["ok"])
        self.assertTrue(s.has_super_armor("hero"))
        self.assertTrue(s.is_window_active("hero", "super_armor"))
        s.drain_events()
        r = s.request_action("hero", "hit")
        self.assertFalse(r["ok"])
        self.assertEqual(r["reason"], "super_armor")
        self.assertEqual(types(s.drain_events()), ["action_rejected"])
        r = s.request_action("hero", "knockdown")
        self.assertEqual(r["reason"], "super_armor")
        r = s.request_action("hero", "walk", {"buffer": True})
        self.assertEqual(r["reason"], "buffered")  # super_armor 本身不缓冲，但 walk 被锁可缓冲
        s.clear_buffer("hero")
        s.drain_events()
        # dead 仍可进入 super_armor
        r = s.request_action("hero", "dead")
        self.assertTrue(r["ok"], r)
        self.assertEqual(r["reason"], "reaction")
        s.reset_actor("hero")
        s.drain_events()
        # force_state 绕过 super_armor
        self.assertTrue(s.request_action("hero", "cast")["ok"])
        self.assertTrue(s.has_super_armor("hero"))
        s.tick("hero", 0.4)  # cast 6/12=0.5, frame4 -> super_armor [0,4) 退出，仍 cast
        self.assertEqual(s.get_snapshot("hero")["state"], "cast")
        self.assertFalse(s.has_super_armor("hero"))
        self.assertTrue(s.force_state("hero", "hit")["ok"])
        self.assertEqual(s.get_snapshot("hero")["state"], "hit")
        # dodge invuln
        s.reset_actor("hero")
        self.assertTrue(s.request_action("hero", "dodge")["ok"])
        self.assertFalse(s.is_invulnerable("hero"))  # frame0
        s.tick("hero", 1.0 / 14.0 + 0.001)
        self.assertEqual(s.get_snapshot("hero")["frame_index"], 1)
        self.assertTrue(s.is_invulnerable("hero"))
        self.assertEqual(s.get_snapshot("hero")["active_windows"],
                         [{"tag": "invuln", "invulnerable": True, "super_armor": False}])

    def test_knockdown_getup_dead_chain(self):
        s = self.s
        s.drain_events()
        self.assertTrue(s.request_action("hero", "knockdown")["ok"])
        self.assertEqual(s.get_cancel_targets("hero"), ["getup"])
        # 倒地中 attack 被锁
        r = s.request_action("hero", "attack", {"buffer": False})
        self.assertEqual(r["reason"], "locked")
        # getup 通过取消窗口接受（优先级 60 < 80）
        r = s.request_action("hero", "getup")
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "cancel_window")
        self.assertTrue(s.is_invulnerable("hero"))
        # getup 播完 auto -> idle
        s.drain_events()
        s.tick("hero", 5.0 / 12.0 + 0.001)
        snap = s.get_snapshot("hero")
        self.assertEqual(snap["state"], "idle")
        ev = s.drain_events()
        self.assertIn("action_finished", types(ev))
        self.assertEqual(ev[types(ev).index("action_finished")]["payload"]["reason"], "completed")
        self.assertEqual(ev[types(ev).index("state_changed")]["payload"]["reason"], "auto")
        # knockdown once_hold 完整播放
        self.assertTrue(s.request_action("hero", "knockdown")["ok"])
        s.drain_events()
        snap = s.tick("hero", 0.6)
        self.assertEqual(snap["state"], "knockdown")
        self.assertTrue(snap["completed"])
        self.assertEqual(snap["frame_index"], 5)
        self.assertAlmostEqual(snap["action_elapsed"], 0.6)
        self.assertAlmostEqual(snap["frame_elapsed"], 0.1)
        ev = s.drain_events()
        self.assertEqual(types(ev)[-1], "action_finished")
        self.assertEqual(types(ev).count("frame_changed"), 5)
        self.assertEqual(ev[-1]["payload"]["reason"], "completed")
        # 后续 tick 不再发 action_finished
        snap2 = s.tick("hero", 0.5)
        self.assertTrue(snap2["completed"])
        self.assertEqual(s.get_snapshot("hero")["action_elapsed"], 0.6)
        self.assertEqual(s.drain_events(), [])
        # 倒地中 dead 可直接进入
        r = s.request_action("hero", "dead")
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "reaction")
        self.assertTrue(s.get_snapshot("hero")["state"] == "dead")

    def test_facing_and_move_permissions(self):
        s = self.s
        # walk / run 许可
        self.assertTrue(s.request_action("hero", "run")["ok"])
        snap = s.get_snapshot("hero")
        self.assertTrue(snap["can_move"])
        self.assertTrue(snap["can_turn"])
        self.assertEqual(snap["move_speed_scale"], 1.5)
        old_rev = s.revision
        s.drain_events()
        r = s.set_facing("hero", "up")
        self.assertTrue(r["ok"])
        self.assertEqual(r["changed"], True)
        self.assertEqual(s.revision, old_rev + 1)
        self.assertEqual(s.drain_events(), [])  # 不发事件
        self.assertEqual(s.get_snapshot("hero")["facing"], "up")
        r = s.set_facing("hero", "north")
        self.assertEqual(r["error"], "invalid_facing")
        # attack 不可转向
        self.assertTrue(s.request_action("hero", "attack")["ok"])
        snap = s.get_snapshot("hero")
        self.assertFalse(snap["can_move"])
        self.assertFalse(snap["can_turn"])
        r = s.set_facing("hero", "left")
        self.assertEqual(r["error"], "action_locked")
        r = s.set_facing("hero", "left", {"force": True})
        self.assertTrue(r["ok"])
        self.assertEqual(s.get_snapshot("hero")["facing"], "left")
        # request_action facing 无视旧 can_turn 直接改朝向
        self.assertTrue(s.request_action("hero", "attack", {"restart": True, "facing": "down"})["ok"])
        self.assertEqual(s.get_snapshot("hero")["facing"], "down")
        # jump
        s.reset_actor("hero")
        self.assertTrue(s.request_action("hero", "jump")["ok"])
        snap = s.get_snapshot("hero")
        self.assertTrue(snap["airborne"])
        self.assertTrue(s.is_window_active("hero", "airborne"))
        self.assertEqual(snap["cancel_targets"], ["idle", "land"])
        # force_state 落地结束跳跃
        self.assertTrue(s.force_state("hero", "land")["ok"])
        self.assertEqual(s.get_snapshot("hero")["state"], "land")
        self.assertFalse(s.get_snapshot("hero")["airborne"])
        # jump 中请求 land 自然结束（取消窗口）
        s.reset_actor("hero")
        self.assertTrue(s.request_action("hero", "jump")["ok"])
        r = s.request_action("hero", "land")
        self.assertTrue(r["ok"])
        self.assertEqual(r["reason"], "cancel_window")
        # 默认 idle walk 可转向
        s.reset_actor("hero")
        snap = s.get_snapshot("hero")
        self.assertTrue(snap["can_move"] and snap["can_turn"])

    def test_reset_actor_cases(self):
        s = self.s
        s.drain_events()
        # 同状态 reset 仍发 action_started(reset)
        r = s.reset_actor("hero")
        self.assertTrue(r["ok"])
        ev = s.drain_events()
        self.assertEqual(types(ev), ["action_started"])
        self.assertEqual(ev[0]["payload"]["source"], "reset")
        self.assertEqual(s.get_snapshot("hero")["state"], "idle")
        self.assertEqual(s.get_snapshot("hero")["tick_count"], 0)
        # 指定状态
        s.request_action("hero", "run")
        s.drain_events()
        r = s.reset_actor("hero", "walk")
        self.assertTrue(r["ok"])
        ev = s.drain_events()
        self.assertEqual(types(ev), ["state_changed", "action_started"])
        self.assertEqual(ev[0]["payload"], {"actor_id": "hero", "from": "run", "to": "walk", "reason": "reset"})
        self.assertEqual(s.reset_actor("hero", "ghost")["error"], "unknown_state")
        self.assertEqual(s.reset_actor("nobody")["error"], "unknown_actor")

    def test_force_state_cases(self):
        s = self.s
        s.drain_events()
        r = s.force_state("hero", "run", {"facing": "up", "source": "script"})
        self.assertTrue(r["ok"])
        self.assertEqual(r["state"], "run")
        self.assertEqual(s.get_snapshot("hero")["facing"], "up")
        ev = s.drain_events()
        self.assertEqual(types(ev), ["action_finished", "state_changed", "action_started"])
        self.assertEqual(ev[1]["payload"]["reason"], "force")
        self.assertEqual(ev[2]["payload"]["source"], "script")
        self.assertEqual(s.force_state("hero", "ghost")["error"], "unknown_state")
        self.assertEqual(s.force_state("hero", "idle", {"facing": "north"})["error"], "invalid_facing")
        self.assertEqual(s.force_state("hero", "idle", {"zzz": 1})["error"], "invalid_argument")
        self.assertEqual(s.force_state("nobody", "idle")["error"], "unknown_actor")


class TestTickWindowsEvents(unittest.TestCase):
    def setUp(self):
        self.s = new_sys({"default_buffer_seconds": 0.3})
        reg_default(self.s)
        bind_default(self.s, "hero")

    def test_once_return_full_timeline_and_events(self):
        s = self.s
        self.assertTrue(s.request_action("hero", "attack")["ok"])
        s.drain_events()
        # attack 8 @12 = 0.666666...; 每帧 1/12
        # 0.25 秒 -> frame 3 (elapsed 0.25 in [0.25,0.3333))
        snap = s.tick("hero", 0.25)
        self.assertEqual(snap["frame_index"], 3)
        self.assertAlmostEqual(snap["frame_elapsed"], 0.0)
        ev = s.drain_events()
        ts = types(ev)
        self.assertEqual(ts, ["frame_changed", "frame_changed", "frame_changed", "frame_event",
                              "window_exited", "window_entered"])
        self.assertEqual([e["payload"]["to_frame"] for e in ev if e["type"] == "frame_changed"], [1, 2, 3])
        self.assertEqual(ev[3]["payload"]["name"], "attack_swing")
        self.assertEqual(ev[4]["payload"]["tags"], ["startup"])
        self.assertEqual(ev[5]["payload"]["tags"], ["hitbox", "active"])
        # 继续 0.25 秒 -> elapsed 0.5 frame 6 (cum 6/12=0.5)
        snap = s.tick("hero", 0.25)
        self.assertEqual(snap["frame_index"], 6)
        self.assertEqual(snap["active_windows"], [{"tag": "recovery", "invulnerable": False, "super_armor": False}])
        ev = s.drain_events()
        self.assertEqual(types(ev), ["frame_changed", "frame_changed", "window_exited", "window_entered",
                                     "frame_changed"])
        self.assertEqual([e["payload"]["to_frame"] for e in ev if e["type"] == "frame_changed"], [4, 5, 6])
        self.assertEqual(ev[2]["payload"]["tags"], ["hitbox", "active"])
        self.assertEqual(ev[3]["payload"]["tags"], ["recovery"])
        # 到 0.6667 收尾：再 tick 0.166667 -> 到达 total? elapsed 0.666667; use remaining exact
        rem = snap["action_duration"] - snap["action_elapsed"]
        s.drain_events()
        snap = s.tick("hero", rem + 0.05)  # 剩余 dt 丢弃
        self.assertEqual(snap["state"], "idle")
        self.assertEqual(snap["frame_index"], 0)
        self.assertFalse(snap["completed"])
        self.assertEqual(snap["action_elapsed"], 0.0)
        ev = s.drain_events()
        ts = types(ev)
        # 跨越 frame6→7 的 frame_changed；旧 recovery 退出 → action_finished → state_changed(auto) → action_started(auto)
        self.assertEqual(ts, ["frame_changed", "window_exited", "action_finished", "state_changed", "action_started"])
        self.assertEqual(ev[0]["payload"]["to_frame"], 7)
        self.assertEqual(ev[1]["payload"]["action_id"], "attack")
        self.assertEqual(ev[1]["payload"]["tags"], ["recovery"])
        self.assertEqual(ev[2]["payload"]["reason"], "completed")
        self.assertEqual(ev[2]["payload"]["loop"], False)
        self.assertEqual(ev[3]["payload"]["reason"], "auto")
        self.assertEqual(ev[3]["payload"]["from"], "attack")
        self.assertEqual(ev[3]["payload"]["to"], "idle")
        self.assertEqual(ev[4]["payload"]["source"], "auto")
        # 剩余 dt 丢弃：idle 没有推进
        self.assertEqual(snap["tick_count"], 3)

    def test_loop_wrap_and_events(self):
        s = self.s
        s.drain_events()
        snap = s.tick("hero", 0.5)  # idle 4 @8 = 0.5 一圈回 0
        self.assertEqual(snap["state"], "idle")
        self.assertEqual(snap["frame_index"], 0)
        self.assertEqual(snap["completed"], False)
        ev = s.drain_events()
        ts = types(ev)
        # 0.5 秒正好一圈：0->1->2->3->回绕 0，共 4 次 frame_changed，不发完成事件
        self.assertEqual(ts, ["frame_changed", "frame_changed", "frame_changed", "frame_changed"])
        self.assertEqual([e["payload"]["to_frame"] for e in ev], [1, 2, 3, 0])
        # 再 tick 0.125 -> frame1
        snap = s.tick("hero", 0.125)
        self.assertEqual(snap["frame_index"], 1)
        # 大 dt 循环多圈：idle 0.5 一圈，tick 1.6 从 0.125 -> 1.725 总时间, 圈数
        s.drain_events()
        snap = s.tick("hero", 1.6)
        self.assertEqual(snap["state"], "idle")
        self.assertEqual(snap["completed"], False)
        ev = s.drain_events()
        self.assertNotIn("action_finished", types(ev))
        self.assertNotIn("state_changed", types(ev))
        self.assertNotIn("action_started", types(ev))
        # 期望 1.6 / 0.125 = 12.8 帧边界，跨 12 次边界 + 最后停在帧1? 从 frame1(0.125) 加1.6=1.725 mod0.5=0.225 -> frame1 (0.125<=0.225<0.25)
        self.assertEqual(snap["frame_index"], 1)
        self.assertAlmostEqual(snap["action_elapsed"], 0.225)
        self.assertEqual(len(ev), 12)
        self.assertTrue(all(e["type"] == "frame_changed" for e in ev))

    def test_nonuniform_frames_and_hold(self):
        s = new_sys({"default_buffer_seconds": 0})
        raw = {
            "id": "uneven", "default_state": "idle",
            "states": [
                {"id": "idle", "category": "locomotion", "loop_mode": "once_return",
                 "frames": [{"duration": 0.1}, {"duration": 0.3}, {"duration": 0.6}],
                 "priority": 0, "interruptible": True, "next_state": "hold",
                 "windows": [{"tag": "w0", "start_frame": 0, "end_frame": 1},
                             {"tag": "w1", "start_frame": 1, "end_frame": 3},
                             {"tag": "w2", "start_frame": 2, "end_frame": 3, "invulnerable": True}],
                 "frame_events": [{"frame": 1, "name": "e1", "payload": {"k": 1}}]},
                {"id": "hold", "category": "other", "loop_mode": "once_hold",
                 "frames": [{"duration": 0.2}, {"duration": 0.4}], "priority": 10,
                 "interruptible": False, "next_state": None},
            ],
        }
        self.assertTrue(s.register_action_set(raw)["ok"])
        self.assertTrue(s.bind_actor({"actor_id": "a", "action_set_id": "uneven"})["ok"])
        s.drain_events()
        snap = s.tick("a", 0.1)
        self.assertEqual(snap["frame_index"], 1)
        self.assertAlmostEqual(snap["frame_elapsed"], 0.0)
        ev = s.drain_events()
        self.assertEqual(types(ev), ["frame_changed", "frame_event", "window_exited", "window_entered"])
        self.assertEqual(ev[1]["payload"]["payload"], {"k": 1})
        self.assertEqual(ev[2]["payload"]["tags"], ["w0"])
        self.assertEqual(ev[3]["payload"]["tags"], ["w1"])
        # 0.3 -> frame2
        snap = s.tick("a", 0.3)
        self.assertEqual(snap["frame_index"], 2)
        self.assertTrue(snap["invulnerable"])
        # 0.6 -> 到 total 1.0 完成切 hold
        s.drain_events()
        snap = s.tick("a", 0.6 + 0.05)
        self.assertEqual(snap["state"], "hold")
        self.assertEqual(snap["frame_index"], 0)
        ev = s.drain_events()
        self.assertEqual(types(ev), ["window_exited", "action_finished", "state_changed", "action_started"])
        self.assertEqual(ev[0]["payload"]["tags"], ["w1", "w2"])
        # hold 0.6 total; tick 0.2 -> frame1
        s.drain_events()
        snap = s.tick("a", 0.2)
        self.assertEqual(snap["frame_index"], 1)
        snap = s.tick("a", 0.4)
        self.assertEqual(snap["state"], "hold")
        self.assertTrue(snap["completed"])
        self.assertAlmostEqual(snap["action_elapsed"], 0.6)
        ev = s.drain_events()
        self.assertEqual(types(ev).count("action_finished"), 1)
        self.assertEqual(types(ev)[-1], "action_finished")
        snap = s.tick("a", 0.5)
        self.assertEqual(types(s.drain_events()), [])
        self.assertEqual(snap["completed"], True)

    def test_invalid_dt_and_batch_tick(self):
        s = self.s
        s.bind_actor({"actor_id": "zoe", "action_set_id": "arpg_hero_default", "initial_state": "walk"})
        s.bind_actor({"actor_id": "amy", "action_set_id": "arpg_hero_default", "initial_state": "run"})
        s.drain_events()
        rev = s.revision
        for bad in [-0.1, float("nan"), float("inf"), -float("inf"), 60.001, "0.1", True, None]:
            r = s.tick("hero", bad)
            self.assertFalse(r["ok"])
            self.assertEqual(r["error"], "invalid_dt")
        self.assertEqual(s.revision, rev)
        self.assertEqual(s.list_snapshots()[0]["tick_count"], 0)
        self.assertEqual(s.drain_events(), [])
        self.assertEqual(s.tick("nobody", 0.1)["error"], "unknown_actor")
        # dt=60 合法
        s2 = new_sys()
        reg_default(s2)
        bind_default(s2, "h")
        self.assertTrue(s2.tick("h", 60)["schema"] == core.VIEW_SCHEMA)
        # batch 按 actor_id 字典序
        s.drain_events()
        arr = s.tick(0.12)
        self.assertIsInstance(arr, list)
        self.assertEqual([x["actor_id"] for x in arr], ["amy", "hero", "zoe"])
        ev = s.drain_events()
        self.assertGreaterEqual(len(ev), 2)
        self.assertEqual([x["tick_count"] for x in arr], [1, 1, 1])
        # 无 actor 批量 tick
        s3 = new_sys()
        self.assertEqual(s3.tick(0.1), [])

    def test_dt_zero_and_pause(self):
        s = self.s
        s.drain_events()
        snap0 = s.tick("hero", 0)
        self.assertEqual(snap0["tick_count"], 0)
        self.assertEqual(snap0["action_elapsed"], 0.0)
        self.assertEqual(s.revision, 2)
        self.assertEqual(s.drain_events(), [])
        # set_paused
        r = s.set_paused("hero", True)
        self.assertTrue(r["ok"])
        self.assertTrue(r["changed"])
        rev = s.revision
        snap = s.tick("hero", 0.3)
        self.assertEqual(snap["tick_count"], 0)
        self.assertEqual(snap["action_elapsed"], 0.0)
        self.assertEqual(s.revision, rev)
        # paused 仍可请求切换，切换后停 frame0
        self.assertTrue(s.request_action("hero", "run")["ok"])
        snap = s.tick("hero", 0.3)
        self.assertEqual(snap["state"], "run")
        self.assertEqual(snap["frame_index"], 0)
        self.assertEqual(snap["action_elapsed"], 0.0)
        self.assertFalse(s.set_paused("hero", "yes")["ok"])
        r = s.set_paused("hero", False)
        self.assertTrue(r["ok"])
        snap = s.tick("hero", 0.1)
        self.assertEqual(snap["frame_index"], 1)
        self.assertEqual(snap["tick_count"], 1)

    def test_input_buffer_expire_replace_consume_clear(self):
        s = self.s  # buffer 0.3
        # attack 0.6667; go to attack
        self.assertTrue(s.request_action("hero", "attack")["ok"])
        # 快进到 frame 7 前一点：t=0.6 -> frame7
        s.tick("hero", 0.6)
        s.drain_events()
        # 请求 walk 被锁，缓冲 0.3
        r = s.request_action("hero", "walk", {"source": "input"})
        self.assertFalse(r["ok"])
        self.assertTrue(r["buffered"])
        self.assertEqual(r["remaining"], 0.3)
        ev = s.drain_events()
        self.assertEqual(types(ev), ["action_buffered"])
        self.assertEqual(ev[0]["payload"], {"actor_id": "hero", "target": "walk", "remaining": 0.3, "replaced": False})
        # 新请求 run 覆盖
        r2 = s.request_action("hero", "run", {"source": "input"})
        self.assertTrue(r2["buffered"])
        self.assertTrue(r2["replaced"])
        ev = s.drain_events()
        self.assertEqual(ev[0]["payload"]["replaced"], True)
        self.assertEqual(s.get_snapshot("hero")["buffer"], {"target": "run", "remaining": 0.3})
        # clear_buffer
        r = s.clear_buffer("hero")
        self.assertTrue(r["cleared"])
        self.assertFalse(s.clear_buffer("hero")["cleared"])
        self.assertIsNone(s.get_snapshot("hero")["buffer"])
        # 缓冲在 attack 播完回 idle 后由下一个 tick 消费
        r = s.request_action("hero", "walk", {"source": "input"})
        self.assertTrue(r["buffered"])
        s.drain_events()
        # 当前 attack elapsed 0.6，剩 0.0666667；tick 0.05 仍在 attack，buffer 剩 0.25
        # tick 0.05: buffer retry still locked; advance to 0.65 (frame7/elapsed 0.65)
        snap = s.tick("hero", 0.05)
        self.assertEqual(snap["state"], "attack")
        self.assertAlmostEqual(snap["buffer"]["remaining"], 0.25)
        # tick 0.02: buffer retry locked; advance hits end -> auto idle, remaining dt discarded; buffer still 0.23
        snap = s.tick("hero", 0.02)
        self.assertEqual(snap["state"], "idle")
        self.assertIsNotNone(snap["buffer"])
        self.assertAlmostEqual(snap["buffer"]["remaining"], 0.23)
        s.drain_events()
        # tick 0.01: buffer retry accepted -> walk (buffered_retry), then walk advances 0.01
        snap = s.tick("hero", 0.01)
        self.assertEqual(snap["state"], "walk")
        self.assertIsNone(snap["buffer"])
        self.assertAlmostEqual(snap["action_elapsed"], 0.01)
        ev = s.drain_events()
        ts = types(ev)
        self.assertEqual(ts[:3], ["action_finished", "state_changed", "action_started"])
        self.assertEqual(ev[1]["payload"]["reason"], "buffered_retry")
        self.assertEqual(ev[2]["payload"]["source"], "input")
        self.assertEqual(ev[2]["payload"]["reason"], "buffered_retry")
        # 过期
        s2 = new_sys({"default_buffer_seconds": 0.15})
        reg_default(s2)
        bind_default(s2, "h")
        self.assertTrue(s2.request_action("h", "attack")["ok"])
        self.assertTrue(s2.request_action("h", "walk")["buffered"])
        s2.drain_events()
        snap = s2.tick("h", 0.15)  # 扣到 0 过期
        self.assertIsNone(snap["buffer"])
        ev = s2.drain_events()
        self.assertEqual(ev[0]["type"], "action_buffer_expired")
        self.assertEqual(ev[0]["payload"], {"actor_id": "h", "target": "walk", "remaining": 0})
        # buffer_seconds=0 关闭缓冲
        s3 = new_sys({"default_buffer_seconds": 0})
        reg_default(s3)
        bind_default(s3, "h")
        s3.request_action("h", "attack")
        s3.drain_events()
        r = s3.request_action("h", "walk")
        self.assertFalse(r["ok"])
        self.assertFalse(r["buffered"])
        self.assertEqual(r["reason"], "locked")
        self.assertEqual(types(s3.drain_events()), ["action_rejected"])
        # buffer:false 单次关闭
        s4 = new_sys({"default_buffer_seconds": 0.3})
        reg_default(s4)
        bind_default(s4, "hero")
        s4.request_action("hero", "attack")
        r = s4.request_action("hero", "walk", {"buffer": False})
        self.assertFalse(r["ok"])
        self.assertFalse(r["buffered"])
        self.assertEqual(r["reason"], "locked")
        r4 = s4.request_action("hero", "walk", {"buffer": False})
        self.assertEqual(r4["reason"], "locked")
        self.assertIsNone(s4.get_snapshot("hero")["buffer"])
        # super_armor / same_action / dead 不缓冲（即使 buffer=true）
        s4.reset_actor("hero")
        s4.request_action("hero", "cast")
        r = s4.request_action("hero", "hit")
        self.assertFalse(r["buffered"])
        self.assertEqual(r["reason"], "super_armor")
        s4.reset_actor("hero")
        s4.request_action("hero", "attack")
        r = s4.request_action("hero", "attack")
        self.assertFalse(r["buffered"])
        self.assertEqual(r["reason"], "same_action")

    def test_dt_zero_buffer_retry_without_deduct(self):
        s = new_sys({"default_buffer_seconds": 10})
        reg_default(s)
        bind_default(s, "h")
        self.assertTrue(s.request_action("h", "attack")["ok"])
        self.assertTrue(s.request_action("h", "walk")["buffered"])
        # 走完 attack -> idle，buffer 保留（10-0.7 >0）
        s.tick("h", 0.7)
        snap = s.get_snapshot("h")
        self.assertEqual(snap["state"], "idle")
        self.assertIsNotNone(snap["buffer"])
        rem_before = snap["buffer"]["remaining"]
        s.drain_events()
        # dt=0 重试缓冲并消费
        snap = s.tick("h", 0)
        self.assertEqual(snap["state"], "walk")
        self.assertIsNone(snap["buffer"])
        self.assertEqual(snap["tick_count"], 1)  # 之前一次有效 tick；dt=0 不增
        self.assertEqual(snap["action_elapsed"], 0.0)  # dt=0 不推进新动作时间
        ev = s.drain_events()
        self.assertEqual(ev[types(ev).index("state_changed")]["payload"]["reason"], "buffered_retry")
        self.assertLess(rem_before, 10)

    def test_events_bounded_and_deepcopy(self):
        s = new_sys({"max_events": 2})
        reg_default(s)
        bind_default(s, "h")
        s.request_action("h", "attack")
        s.tick("h", 0.25)
        ev = s.drain_events()
        self.assertEqual(len(ev), 2)
        self.assertGreater(s.dropped_events, 0)
        self.assertEqual(s.drain_events(), [])
        # 修改返回值不影响内部
        got = s.get_action_set("arpg_hero_default")
        got["states"][0]["priority"] = 999
        got["states"][0]["frames"][0]["duration"] = 99
        got2 = s.get_action_set("arpg_hero_default")
        self.assertEqual(got2["states"][0]["priority"], 0)
        self.assertEqual(got2["states"][0]["frames"][0]["duration"], 0.125)
        snap = s.get_snapshot("h")
        snap["meta"]["hack"] = 1
        snap["active_windows"].append({"tag": "x"})
        self.assertNotIn("hack", s.get_snapshot("h")["meta"])
        # 注册入参深拷贝
        s2 = new_sys()
        d = custom_minimal_set()
        s2.register_action_set(d)
        d["states"][0]["priority"] = 999
        self.assertEqual(s2.get_action_set("mini")["states"][0]["priority"], 0)
        # 事件深拷贝
        s2.bind_actor({"actor_id": "a", "action_set_id": "mini"})
        s2.request_action("a", "walk")
        ev1 = s2.drain_events()
        for e in ev1:
            e["payload"]["hacked"] = True
        ev2 = s2.drain_events()
        self.assertEqual(ev2, [])

    def test_summary_and_reset(self):
        s = self.s
        s.request_action("hero", "walk")
        s.tick("hero", 0.1)
        s.tick("hero", -1)
        summ = s.get_summary()
        self.assertEqual(summ["action_sets"], 1)
        self.assertEqual(summ["action_set_count"], 1)
        self.assertEqual(summ["actors"], 1)
        self.assertEqual(summ["state_counts"], {"walk": 1})
        self.assertGreaterEqual(summ["event_count"], 1)
        self.assertEqual(summ["revision"], s.revision)
        self.assertEqual(summ["tick_calls"], 2)
        self.assertEqual(summ["failed_ticks"], 1)
        self.assertEqual(summ["pending_event_count"], len(s._events))
        # reset_runtime 保留动作集
        s.reset_runtime()
        self.assertEqual(s.list_snapshots(), [])
        self.assertEqual(s.drain_events(), [])
        self.assertEqual(s.revision, 0)
        self.assertTrue(s.has_action_set("arpg_hero_default"))
        # reset 全清
        s.reset()
        self.assertFalse(s.has_action_set("arpg_hero_default"))
        self.assertEqual(s.get_summary()["revision"], 0)

    def test_revision_semantics(self):
        s = self.s
        # 初始 register 1 + bind 1 = 2；bind actor revision 0
        self.assertEqual(s.revision, 2)
        self.assertEqual(s.get_snapshot("hero")["revision"], 0)
        r = s.request_action("hero", "walk")
        self.assertTrue(r["ok"])
        self.assertEqual(s.revision, 3)
        self.assertEqual(s.get_snapshot("hero")["revision"], 1)
        rev = s.revision
        # 拒绝不增 revision
        s.request_action("hero", "run")  # accepted
        rev = s.revision
        s.request_action("hero", "run")  # same_action rejected
        self.assertEqual(s.revision, rev)
        # tick 增 revision / tick_count
        snap = s.tick("hero", 0.1)
        self.assertEqual(s.revision, rev + 1)
        self.assertEqual(snap["revision"], 3)  # actor revision: request run was 2, tick = 3
        self.assertEqual(snap["tick_count"], 1)
        # set_facing 增
        before_facing = s.revision
        s.set_facing("hero", "left")
        self.assertEqual(s.revision, before_facing + 1)
        self.assertEqual(s.get_snapshot("hero")["revision"], snap["revision"] + 1)


class TestMultiActorAndParityHelpers(unittest.TestCase):
    def test_multi_actor_independent_events_sorted(self):
        s = new_sys({"default_buffer_seconds": 0.3})
        reg_default(s)
        bind_default(s, "b")
        bind_default(s, "a")
        s.request_action("b", "attack")
        s.request_action("a", "walk")
        s.tick("b", 0.3)  # b frame3
        s.drain_events()
        arr = s.tick(0.1)
        self.assertEqual([x["actor_id"] for x in arr], ["a", "b"])
        ev = s.drain_events()
        a_ids = {e["actor_id"] for e in ev if e["type"] == "frame_changed"}
        self.assertIn("a", a_ids)
        self.assertIn("b", a_ids)
        # 事件顺序按 actor_id 字典序：a 的事件在 b 之前
        first_a = next(i for i, e in enumerate(ev) if e["actor_id"] == "a")
        last_b = max(i for i, e in enumerate(ev) if e["actor_id"] == "b")
        self.assertLess(first_a, last_b)
        # unbind 后不再 tick
        s.unbind_actor("a")
        arr = s.tick(0.05)
        self.assertEqual([x["actor_id"] for x in arr], ["b"])
        # paused 角色跳过，其他照常
        s.set_paused("b", True)
        snap_b = s.get_snapshot("b")
        arr = s.tick(0.05)
        self.assertEqual(arr[0]["action_elapsed"], snap_b["action_elapsed"])

    def test_demo_run_nonempty(self):
        d = core.demo_run()
        self.assertEqual(d["steps"][0]["op"], "request")
        self.assertTrue(d["register_ok"])
        self.assertEqual(d["bind"]["state"], "idle")
        self.assertGreater(len(d["steps"]), 10)

    def test_module_metadata(self):
        self.assertEqual(core.MODULE_CODE, "GM021")
        self.assertEqual(core.MODULE_ID, "generic:actor-action")
        self.assertEqual(core.VERSION, "0.1.0")
        self.assertEqual(core.PROVIDES, ["actor.action", "actor.action.view"])
        self.assertEqual(core.REQUIRES, [])
        self.assertEqual(len(core.EVENT_TYPES), 10)
        self.assertEqual(len(core.FAIL_REASONS), 21)


if __name__ == "__main__":
    unittest.main(verbosity=2)