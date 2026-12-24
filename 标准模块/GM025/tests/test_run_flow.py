# -*- coding: utf-8 -*-
import copy
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "standard", "python"))
import main as gm  # noqa: E402


class RunStateTests(unittest.TestCase):
    def test_init_defaults(self):
        r = gm.RunState("run-1")
        self.assertEqual(r.run_id, "run-1")
        self.assertEqual(r.mode, "normal")
        self.assertEqual(r.seed, 0)
        self.assertEqual(r.version, 1)
        self.assertEqual(r.status, "idle")
        self.assertEqual(r.depth, 0)
        self.assertEqual(r.branch, 0)
        self.assertEqual(r.level_id, "")
        self.assertEqual(r.counters, {})
        self.assertEqual(r.flags, {})
        self.assertEqual(r.vars, {})
        self.assertEqual(r.rules, [])
        self.assertEqual(r.generated_levels, [])
        self.assertEqual(r.outcome, "")
        snap = r.snapshot()
        self.assertEqual(snap["schema"], gm.RUN_SNAPSHOT_SCHEMA)
        self.assertEqual(snap["status"], "idle")

    def test_init_invalid_fields(self):
        cases = [
            dict(run_id=""), dict(run_id="  "), dict(run_id=1),
            dict(run_id="x", mode=""), dict(run_id="x", seed=-1), dict(run_id="x", seed=1.5),
            dict(run_id="x", seed=True), dict(run_id="x", version=0), dict(run_id="x", depth=-1),
            dict(run_id="x", branch=-1), dict(run_id="x", level_id=3),
            dict(run_id="x", status="paused"), dict(run_id="x", outcome=3),
            dict(run_id="x", counters={"a": float("nan")}), dict(run_id="x", flags={"a": 1}),
            dict(run_id="x", vars={"a": object()}), dict(run_id="x", rules=[""]),
            dict(run_id="x", generated_levels=["1:0", "1:0", 2]),
        ]
        for kwargs in cases:
            with self.subTest(kwargs=kwargs):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    gm.RunState(**kwargs)
                self.assertEqual(ctx.exception.code, "invalid_state")

    def test_begin_run_resets_and_marks_level(self):
        r = gm.RunState("run-1", mode="daily", seed=7)
        r.set_counter("gold", 99)
        r.set_flag("seen", True)
        r.set_var("hero", {"a": 1})
        r.enable_rule("no_food")
        snap = r.begin_run({"depth": 3, "branch": 2})
        self.assertEqual(r.status, "running")
        self.assertEqual(r.depth, 3)
        self.assertEqual(r.branch, 2)
        self.assertEqual(r.level_id, "3:2")
        self.assertEqual(r.generated_levels, ["3:2"])
        self.assertEqual(r.counters, {})
        self.assertEqual(r.flags, {})
        self.assertEqual(r.vars, {})
        self.assertEqual(r.rules, [])
        self.assertEqual(r.outcome, "")
        self.assertEqual(r.mode, "daily")
        self.assertEqual(r.seed, 7)
        self.assertEqual(snap, r.snapshot())

    def test_begin_run_options(self):
        r = gm.RunState("run-1")
        r.begin_run({"mode": "custom", "seed": 42, "depth": 1, "branch": 0, "level_id": "intro"})
        self.assertEqual((r.mode, r.seed, r.depth, r.level_id), ("custom", 42, 1, "intro"))
        self.assertEqual(r.generated_levels, ["intro"])
        self.assertEqual(r.level_key(), "1:0")
        self.assertEqual(r.level_key(4, 1), "4:1")

    def test_begin_run_invalid_options_no_mutation(self):
        r = gm.RunState("run-1")
        r.begin_run({"depth": 1})
        before = r.snapshot()
        for opts in [{"depth": 0}, {"branch": -1}, {"seed": -2}, {"seed": 1.2}, {"mode": ""},
                     {"level_id": ""}, {"nope": 1}, "bad"]:
            with self.subTest(opts=opts):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    r.begin_run(opts)
                self.assertEqual(ctx.exception.code, "invalid_opts")
                self.assertEqual(r.snapshot(), before)

    def test_set_depth_and_generated(self):
        r = gm.RunState("run-1")
        r.begin_run()
        self.assertEqual(r.level_key(), "1:0")
        self.assertEqual(r.set_depth(2, record=True), "2:0")
        self.assertTrue(r.has_level_generated(2, 0))
        self.assertFalse(r.mark_level_generated(2, 0))
        self.assertTrue(r.mark_level_generated(2, 1))
        self.assertTrue(r.has_level_generated(2, 1))
        self.assertEqual(r.set_depth(2, branch=1, level_id="secret", record=True), "secret")
        self.assertEqual(r.generated_levels, ["1:0", "2:0", "2:1", "secret"])
        self.assertEqual(r.set_depth(1, level_id="reenter"), "reenter")
        self.assertTrue(r.has_level_generated(1, 0))  # 1:0 was generated at begin_run
        for kwargs in [dict(depth=0), dict(depth=1, branch=-1), dict(depth=1, level_id=""),
                       dict(depth=1, record=1)]:
            with self.assertRaises(gm.RunFlowError) as ctx:
                r.set_depth(**kwargs)
            self.assertEqual(ctx.exception.code, "invalid_opts")
        for kwargs in [dict(depth=0), dict(branch=-1)]:
            with self.assertRaises(gm.RunFlowError) as ctx:
                r.mark_level_generated(**kwargs)
            self.assertEqual(ctx.exception.code, "invalid_opts")

    def test_counters(self):
        r = gm.RunState("run-1")
        self.assertEqual(r.get_counter("gold"), 0)
        self.assertFalse(r.has_counter("gold"))
        self.assertEqual(r.add_counter("gold", 5), 5)
        self.assertEqual(r.set_counter("gold", 12.5), 12.5)
        self.assertEqual(r.add_counter("gold", -2.5), 10.0)
        self.assertEqual(r.get_counter("gold"), 10.0)
        self.assertEqual(r.get_counter("missing", 7), 7)
        self.assertTrue(r.has_counter("gold"))
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.set_counter("", 1)
        self.assertEqual(ctx.exception.code, "invalid_name")
        for bad in [float("inf"), float("nan"), True, "3", None]:
            with self.assertRaises(gm.RunFlowError) as ctx:
                r.add_counter("gold", bad)
            self.assertEqual(ctx.exception.code, "invalid_value")
        self.assertEqual(r.get_counter("gold"), 10.0)

    def test_flags(self):
        r = gm.RunState("run-1")
        self.assertFalse(r.get_flag("boss_defeated"))
        self.assertTrue(r.get_flag("boss_defeated", True))
        self.assertTrue(r.set_flag("boss_defeated"))
        self.assertTrue(r.get_flag("boss_defeated"))
        self.assertFalse(r.toggle_flag("boss_defeated"))
        self.assertTrue(r.toggle_flag("boss_defeated"))
        self.assertTrue(r.toggle_flag("fresh"))
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.set_flag("x", 1)
        self.assertEqual(ctx.exception.code, "invalid_value")
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.get_flag("x", 1)
        self.assertEqual(ctx.exception.code, "invalid_value")
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.toggle_flag("")
        self.assertEqual(ctx.exception.code, "invalid_name")

    def test_vars_deep_copy_and_validation(self):
        r = gm.RunState("run-1")
        payload = {"hero": {"hp": 20, "bag": ["sword", {"n": 1}]}, "ok": True, "nil": None}
        returned = r.set_var("save", payload)
        payload["hero"]["hp"] = 0
        self.assertEqual(r.get_var("save")["hero"]["hp"], 20)
        returned["hero"]["hp"] = 99
        got = r.get_var("save")
        self.assertEqual(got["hero"]["hp"], 20)
        got["hero"]["bag"].append("shield")
        self.assertEqual(r.get_var("save")["hero"]["bag"], ["sword", {"n": 1}])
        self.assertIsNone(r.get_var("missing"))
        self.assertEqual(r.get_var("missing", "d"), "d")
        self.assertTrue(r.delete_var("save"))
        self.assertFalse(r.delete_var("save"))
        for bad in [object(), float("nan"), float("inf"), {1: "x"}]:
            with self.subTest(bad=str(bad)):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    r.set_var("bad", bad)
                self.assertEqual(ctx.exception.code, "invalid_value")
                self.assertIsNone(r.get_var("bad"))
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.set_var("", 1)
        self.assertEqual(ctx.exception.code, "invalid_name")

    def test_rules(self):
        r = gm.RunState("run-1")
        self.assertTrue(r.enable_rule("no_food"))
        self.assertFalse(r.enable_rule("no_food"))
        self.assertTrue(r.has_rule("no_food"))
        self.assertTrue(r.disable_rule("no_food"))
        self.assertFalse(r.disable_rule("no_food"))
        self.assertFalse(r.has_rule("no_food"))
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.enable_rule(" ")
        self.assertEqual(ctx.exception.code, "invalid_name")

    def test_finish(self):
        r = gm.RunState("run-1")
        r.begin_run()
        snap = r.finish("won", "boss down")
        self.assertEqual(r.status, "won")
        self.assertEqual(r.outcome, "boss down")
        self.assertEqual(snap["status"], "won")
        r.finish("lost", "hp=0")
        self.assertEqual(r.status, "lost")
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.finish("running")
        self.assertEqual(ctx.exception.code, "invalid_opts")
        with self.assertRaises(gm.RunFlowError) as ctx:
            r.finish("won", 3)
        self.assertEqual(ctx.exception.code, "invalid_opts")

    def test_snapshot_roundtrip_independent(self):
        r = gm.RunState("run-9", mode="daily", seed=20261221)
        r.begin_run({"depth": 2, "branch": 1})
        r.set_counter("gold", 44)
        r.set_flag("boss_defeated", True)
        r.set_var("hero", {"class": "rogue", "hp": 12})
        r.enable_rule("no_food")
        r.mark_level_generated(2, 2)
        r.finish("lost", "swarmed")
        snap = r.snapshot()
        before = copy.deepcopy(snap)
        restored = gm.RunState.from_snapshot(snap)
        self.assertEqual(restored.snapshot(), snap)
        restored.add_counter("gold", 100)
        restored.set_var("hero", {"hp": 0})
        restored.flags["boss_defeated"] = False
        self.assertEqual(snap, before)
        self.assertEqual(r.get_counter("gold"), 44)

    def test_bad_snapshot(self):
        r = gm.RunState("run-1")
        r.begin_run()
        good = r.snapshot()
        bads = []
        b = copy.deepcopy(good); b["schema"] = "nope"; bads.append(b)
        b = copy.deepcopy(good); del b["seed"]; bads.append(b)
        b = copy.deepcopy(good); b["status"] = "paused"; bads.append(b)
        b = copy.deepcopy(good); b["counters"] = {"gold": float("nan")}; bads.append(b)
        b = copy.deepcopy(good); b["flags"] = {"x": "yes"}; bads.append(b)
        b = copy.deepcopy(good); b["rules"] = ["ok", 3]; bads.append(b)
        b = copy.deepcopy(good); b["branch"] = -1; bads.append(b)
        for bad in bads:
            with self.assertRaises(gm.RunFlowError) as ctx:
                gm.RunState.from_snapshot(bad)
            self.assertEqual(ctx.exception.code, "bad_snapshot")
        with self.assertRaises(gm.RunFlowError) as ctx:
            gm.RunState.from_snapshot([1, 2])
        self.assertEqual(ctx.exception.code, "bad_snapshot")


class FlowControllerTests(unittest.TestCase):
    def setUp(self):
        self.run = gm.RunState("run-flow", mode="normal", seed=1234)
        self.flow = gm.FlowController(self.run)

    def test_default_configuration(self):
        self.assertEqual(self.flow.phase, "title")
        self.assertEqual(self.flow.states(), ["title", "setup", "playing", "interlude", "result"])
        self.assertTrue(self.flow.can("open_setup"))
        self.assertTrue(self.flow.can("start_run"))
        self.assertTrue(self.flow.can("continue_run"))
        self.assertFalse(self.flow.can("enter_interlude"))
        self.assertEqual(self.flow.next_phase("open_setup"), "setup")
        self.assertIsNone(self.flow.next_phase("nope"))
        self.assertFalse(self.flow.can(""))
        self.assertIsNone(self.flow.next_phase(""))

    def test_full_flow_and_events(self):
        f = self.flow
        self.assertEqual(f.open_setup(), "setup")
        self.assertEqual(f.cancel_setup(), "title")
        self.assertEqual(f.open_setup(), "setup")
        self.assertEqual(f.start_run({"mode": "daily", "seed": 99, "depth": 1}), "playing")
        self.assertEqual(self.run.status, "running")
        self.assertEqual(self.run.mode, "daily")
        self.assertEqual(self.run.seed, 99)
        self.run.set_counter("gold", 10)
        self.run.set_flag("boss_defeated", False)
        self.run.set_var("hero", {"class": "mage"})
        self.run.enable_rule("no_food")
        self.assertEqual(f.enter_interlude(), "interlude")
        self.assertEqual(f.resume_playing(), "playing")
        self.assertEqual(f.enter_interlude(), "interlude")
        self.assertEqual(f.descend(), "playing")
        self.assertEqual((self.run.depth, self.run.branch, self.run.level_id), (2, 0, "2:0"))
        self.assertEqual(f.enter_level({"branch": 1, "level_id": "vault"}), "playing")
        self.assertEqual((self.run.depth, self.run.branch, self.run.level_id), (2, 1, "vault"))
        self.assertEqual(f.descend({"branch": 3}), "playing")
        self.assertEqual((self.run.depth, self.run.branch, self.run.level_id), (3, 3, "3:3"))
        self.assertEqual(f.ascend(), "playing")
        self.assertEqual((self.run.depth, self.run.branch, self.run.level_id), (2, 0, "2:0"))
        self.assertEqual(f.ascend({"branch": 1, "record": False}), "playing")
        self.assertEqual((self.run.depth, self.run.branch, self.run.level_id), (1, 1, "1:1"))
        self.assertTrue(self.run.has_level_generated(2, 0))
        self.assertIn("vault", self.run.generated_levels)
        self.assertFalse(self.run.has_level_generated(2, 1))  # 显式 level_id=vault 时按 vault 记录
        self.assertEqual(f.win("boss down"), "result")
        self.assertEqual(self.run.status, "won")
        self.assertEqual(self.run.outcome, "boss down")
        self.assertEqual(f.return_title(), "title")
        self.assertEqual(self.run.status, "won")
        self.assertEqual(self.run.depth, 1)
        # 回到 title 后重开：清空上一局运行数据
        self.assertEqual(f.start_run({"depth": 1}), "playing")
        self.assertEqual(self.run.status, "running")
        self.assertEqual(self.run.counters, {})
        self.assertEqual(self.run.generated_levels, ["1:0"])
        events = f.drain_events()
        types = [e["type"] for e in events]
        self.assertEqual(types.count("flow_transition"), 15)
        self.assertEqual(types.count("run_started"), 2)
        self.assertEqual(types.count("level_changed"), 5)
        self.assertEqual(types.count("run_finished"), 1)
        self.assertEqual(f.drain_events(), [])
        hist = f.history()
        self.assertEqual(len(hist), 15)
        self.assertEqual(hist[0], {"seq": 1, "from": "title", "to": "setup", "action": "open_setup"})
        self.assertEqual(hist[-1]["to"], "playing")
        self.assertEqual(hist[-1]["action"], "start_run")

    def test_invalid_transitions(self):
        f = self.flow
        for action in ["enter_interlude", "resume_playing", "descend", "ascend", "enter_level",
                       "win", "lose", "abandon", "cancel_setup", "return_title"]:
            with self.subTest(action=action):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    getattr(f, action)()
                self.assertEqual(ctx.exception.code, "invalid_transition")
                self.assertEqual(f.phase, "title")
        f.open_setup()
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.open_setup()
        self.assertEqual(ctx.exception.code, "invalid_transition")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.return_title()
        self.assertEqual(ctx.exception.code, "invalid_transition")
        f.start_run()
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.resume_playing()
        self.assertEqual(ctx.exception.code, "invalid_transition")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.open_setup()
        self.assertEqual(ctx.exception.code, "invalid_transition")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.cancel_setup()
        self.assertEqual(ctx.exception.code, "invalid_transition")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.ascend()
        self.assertEqual(ctx.exception.code, "min_depth")
        self.assertEqual(f.phase, "playing")
        self.assertEqual(self.run.depth, 1)
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.go("nope")
        self.assertEqual(ctx.exception.code, "invalid_transition")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.go("")
        self.assertEqual(ctx.exception.code, "invalid_transition")

    def test_lock_blocks_every_mutation(self):
        f = self.flow
        f.open_setup()
        f.start_run()
        f.lock()
        self.assertTrue(f.is_locked())
        self.assertFalse(f.can("enter_interlude"))
        self.assertEqual(f.next_phase("enter_interlude"), "interlude")
        for action in ["enter_interlude", "descend", "win"]:
            with self.subTest(action=action):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    getattr(f, action)()
                self.assertEqual(ctx.exception.code, "state_locked")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.go("enter_interlude", {"x": 1})
        self.assertEqual(ctx.exception.code, "state_locked")
        self.assertEqual(f.phase, "playing")
        self.assertEqual(f.history()[-1]["action"], "start_run")
        # 锁定时事件/快照不受影响；解锁后恢复
        f.unlock()
        self.assertTrue(f.can("enter_interlude"))
        self.assertEqual(f.enter_interlude(), "interlude")
        self.assertEqual([e["type"] for e in f.drain_events()][-1], "flow_transition")

    def test_start_run_invalid_option_does_not_mutate(self):
        f = self.flow
        before_run = self.run.snapshot()
        before_flow = f.snapshot()
        for opts in [{"depth": 0}, {"seed": -1}, {"branch": -1}, {"mode": ""},
                     {"level_id": ""}, {"unknown": 1}, "x"]:
            with self.subTest(opts=opts):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    f.start_run(opts)
                self.assertEqual(ctx.exception.code, "invalid_opts")
                self.assertEqual(f.phase, "title")
                self.assertEqual(self.run.snapshot(), before_run)
                self.assertEqual(f.snapshot(), before_flow)
                self.assertEqual(f.drain_events(), [])

    def test_continue_run_requires_running_status(self):
        f = self.flow
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.continue_run()
        self.assertEqual(ctx.exception.code, "not_running")
        self.assertEqual(f.phase, "title")
        self.run.begin_run({"depth": 2})
        self.assertEqual(f.continue_run(), "playing")
        events = f.drain_events()
        self.assertEqual([e["type"] for e in events], ["flow_transition", "run_continued"])
        self.assertEqual(events[1]["depth"], 2)
        self.assertEqual(events[1]["phase"], "playing")

    def test_finish_variants_and_restart(self):
        f = self.flow
        f.start_run()
        self.run.add_counter("gold", 5)
        self.assertEqual(f.abandon("quit"), "result")
        self.assertEqual(self.run.status, "abandoned")
        self.assertEqual(self.run.outcome, "quit")
        self.assertEqual(f.open_setup(), "setup")
        f.start_run({"depth": 2})
        f.lose("dead")
        self.assertEqual(self.run.status, "lost")
        self.assertEqual(f.return_title(), "title")
        f.start_run()
        self.assertEqual(self.run.depth, 1)
        self.assertEqual(self.run.generated_levels, ["1:0"])
        # result 状态也可以直接 start_run 重开（不经过 title/setup）
        self.assertEqual(f.win("done"), "result")
        self.run.add_counter("gold", 9)
        self.assertEqual(f.start_run({"depth": 2, "level_id": "restart"}), "playing")
        self.assertEqual((self.run.depth, self.run.level_id, self.run.counters), (2, "restart", {}))
        self.assertEqual(self.run.generated_levels, ["restart"])
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.win(123)
        self.assertEqual(ctx.exception.code, "invalid_opts")
        self.assertEqual(f.phase, "playing")
        self.assertEqual(self.run.status, "running")

    def test_abandon_from_interlude(self):
        f = self.flow
        f.start_run()
        f.enter_interlude()
        self.assertEqual(f.abandon("left"), "result")
        self.assertEqual(self.run.status, "abandoned")
        self.assertEqual(f.return_title(), "title")

    def test_level_change_invalid_options_no_mutation(self):
        f = self.flow
        f.start_run({"depth": 2})
        f.drain_events()
        before = (self.run.snapshot(), f.snapshot())
        for fn, opts in [(f.descend, {"branch": -1}), (f.descend, {"level_id": ""}),
                         (f.descend, {"record": "yes"}), (f.enter_level, {"unknown": 1}),
                         (f.ascend, "bad")]:
            with self.subTest(opts=opts):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    fn(opts)
                self.assertEqual(ctx.exception.code, "invalid_opts")
                self.assertEqual((self.run.snapshot(), f.snapshot()), before)
                self.assertEqual(f.drain_events(), [])

    def test_custom_states_and_transitions(self):
        f = self.flow
        f.register_state("boss")
        f.register_transition("playing", "phase_boss", "boss")
        f.register_transition("boss", "end_boss", "result")
        f.start_run()
        f.drain_events()
        self.assertTrue(f.can("phase_boss"))
        self.assertEqual(f.go("phase_boss", {"wave": 2, "tags": ["a"]}), "boss")
        self.assertEqual(f.phase, "boss")
        events = f.drain_events()
        self.assertEqual(events[0]["type"], "flow_transition")
        self.assertEqual(events[0]["payload"], {"wave": 2, "tags": ["a"]})
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.go("end_boss", {"bad": object()})
        self.assertEqual(ctx.exception.code, "invalid_value")
        self.assertEqual(f.phase, "boss")
        self.assertEqual(f.history()[-1]["action"], "phase_boss")
        self.assertEqual(f.go("end_boss"), "result")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.register_state("boss")
        self.assertEqual(ctx.exception.code, "duplicate_state")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.register_transition("playing", "phase_boss", "boss")
        self.assertEqual(ctx.exception.code, "duplicate_transition")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.register_transition("playing", "x", "missing")
        self.assertEqual(ctx.exception.code, "unknown_state")
        with self.assertRaises(gm.RunFlowError) as ctx:
            f.register_state("")
        self.assertEqual(ctx.exception.code, "invalid_flow")
        with self.assertRaises(gm.RunFlowError) as ctx:
            gm.FlowController("not-run")
        self.assertEqual(ctx.exception.code, "invalid_flow")
        with self.assertRaises(gm.RunFlowError) as ctx:
            gm.FlowController(self.run, initial="nope")
        self.assertEqual(ctx.exception.code, "invalid_flow")

    def test_snapshot_restore_and_bad_snapshots(self):
        f = self.flow
        f.start_run()
        f.lock()
        snap = f.snapshot()
        self.assertEqual(snap["schema"], gm.FLOW_SNAPSHOT_SCHEMA)
        self.assertEqual(snap["seq"], 1)
        restored = gm.FlowController.from_snapshot(self.run, snap)
        self.assertEqual(restored.snapshot(), snap)
        self.assertEqual(restored.phase, "playing")
        self.assertTrue(restored.is_locked())
        restored.unlock()
        restored.enter_interlude()
        self.assertEqual(snap["seq"], 1)
        self.assertEqual(len(snap["history"]), 1)
        # restore 清空事件
        f.drain_events()
        f.restore(snap)
        self.assertEqual(f.drain_events(), [])
        target = gm.FlowController(self.run)
        good = snap
        bads = []
        b = copy.deepcopy(good); b["schema"] = "x"; bads.append(b)
        b = copy.deepcopy(good); b["phase"] = "nope"; bads.append(b)
        b = copy.deepcopy(good); b["locked"] = 1; bads.append(b)
        b = copy.deepcopy(good); b["seq"] = -1; bads.append(b)
        b = copy.deepcopy(good); b["seq"] = 2; bads.append(b)
        b = copy.deepcopy(good); b["history"][0]["seq"] = 2; bads.append(b)
        b = copy.deepcopy(good); b["history"][0]["from"] = "nope"; bads.append(b)
        b = copy.deepcopy(good); b["history"][0]["to"] = "setup"; bads.append(b)
        b = copy.deepcopy(good); b["history"][0]["action"] = ""; bads.append(b)
        b = copy.deepcopy(good); b["history"] = ["x"]; bads.append(b)
        for bad in bads:
            with self.subTest(bad=str(bad)[:60]):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    target.restore(bad)
                self.assertEqual(ctx.exception.code, "bad_snapshot")
                self.assertEqual(target.snapshot(), {"schema": gm.FLOW_SNAPSHOT_SCHEMA, "phase": "title",
                                                     "locked": False, "seq": 0, "history": []})
        with self.assertRaises(gm.RunFlowError) as ctx:
            target.restore("x")
        self.assertEqual(ctx.exception.code, "bad_snapshot")
        # 空历史在 title 的恢复
        restored_title = gm.FlowController.from_snapshot(self.run, target.snapshot())
        self.assertEqual(restored_title.phase, "title")


class TurnSchedulerTests(unittest.TestCase):
    def test_add_defaults_and_invalid(self):
        s = gm.TurnScheduler()
        self.assertEqual(s.now, 0.0)
        self.assertEqual(s.turn_count, 0)
        a = s.add("hero")
        self.assertEqual(a, {"id": "hero", "time": 0.0, "priority": -100, "seq": 1})
        b = s.add("fx", {"time": 0, "priority": 100})
        self.assertEqual(b, {"id": "fx", "time": 0.0, "priority": 100, "seq": 2})
        with self.assertRaises(gm.RunFlowError) as ctx:
            s.add("hero")
        self.assertEqual(ctx.exception.code, "duplicate_actor")
        for aid in ["", "  ", 3]:
            with self.assertRaises(gm.RunFlowError) as ctx:
                s.add(aid)
            self.assertEqual(ctx.exception.code, "invalid_actor")
        for opts in [{"time": -1}, {"time": "0"}, {"priority": 1.5}, {"priority": True}, {"x": 1}, "bad"]:
            with self.subTest(opts=opts):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    s.add("new-" + str(opts), opts)
                self.assertEqual(ctx.exception.code, "invalid_opts")
                self.assertFalse(s.has("new-" + str(opts)))

    def test_order_time_priority_seq(self):
        s = gm.TurnScheduler()
        s.add("slow", {"time": 2, "priority": 50})
        s.add("low", {"time": 1, "priority": -20})
        s.add("high", {"time": 1, "priority": 0})
        s.add("tie1", {"time": 0, "priority": 10})
        s.add("tie2", {"time": 0, "priority": 10})
        self.assertEqual([a["id"] for a in s.entries()], ["tie1", "tie2", "high", "low", "slow"])
        self.assertEqual(s.peek()["id"], "tie1")
        self.assertEqual(s.now, 0.0)
        self.assertEqual(s.turn_count, 0)
        order = []
        for _ in range(5):
            cur = s.next()
            order.append(cur["id"])
            s.spend(cur["id"], 10)
        self.assertEqual(order, ["tie1", "tie2", "high", "low", "slow"])
        self.assertEqual(s.turn_count, 5)
        self.assertEqual(s.now, 2.0)
        nxt = s.next()
        self.assertEqual((nxt["id"], nxt["time"], nxt["step"]), ("tie1", 10.0, 6))
        self.assertIsNone(gm.TurnScheduler().next())

    def test_spend_postpone_time(self):
        s = gm.TurnScheduler()
        s.add("hero", {"priority": 0})
        s.add("mob", {"priority": -20})
        first = s.next()
        self.assertEqual(first, {"id": "hero", "time": 0.0, "priority": 0, "seq": 1, "step": 1})
        self.assertEqual(s.spend("hero", 1), 1.0)
        self.assertEqual(s.spend("hero", 0.5), 1.5)
        second = s.next()
        self.assertEqual(second["id"], "mob")
        self.assertEqual(s.now, 0.0)
        # mob 行动后 move to 2；此时 hero=1.5 仍在前面
        self.assertEqual(s.postpone("mob", 2), 2.0)
        self.assertEqual(s.postpone("mob", 1), 2.0)  # 不提前
        third = s.next()
        self.assertEqual((third["id"], third["time"], third["step"]), ("hero", 1.5, 3))
        self.assertEqual(s.now, 1.5)
        self.assertEqual(s.postpone("hero", 3), 4.5)  # now(1.5)+3
        self.assertEqual(s.set_time("hero", 0.25), 0.25)
        self.assertEqual(s.reset_time("hero"), 0.0)
        for bad in [-1, "x", True, float("nan")]:
            with self.assertRaises(gm.RunFlowError) as ctx:
                s.spend("hero", bad)
            self.assertEqual(ctx.exception.code, "invalid_amount")
            with self.assertRaises(gm.RunFlowError) as ctx:
                s.postpone("hero", bad)
            self.assertEqual(ctx.exception.code, "invalid_amount")
        for fn in [s.spend, s.postpone]:
            with self.assertRaises(gm.RunFlowError) as ctx:
                fn("ghost", 1)
            self.assertEqual(ctx.exception.code, "unknown_actor")
        with self.assertRaises(gm.RunFlowError) as ctx:
            s.set_time("ghost", 1)
        self.assertEqual(ctx.exception.code, "unknown_actor")
        with self.assertRaises(gm.RunFlowError) as ctx:
            s.set_time("hero", -1)
        self.assertEqual(ctx.exception.code, "invalid_amount")
        with self.assertRaises(gm.RunFlowError) as ctx:
            s.reset_time("ghost")
        self.assertEqual(ctx.exception.code, "unknown_actor")

    def test_remove_get_clear(self):
        s = gm.TurnScheduler()
        s.add("a")
        s.add("b", {"priority": 5})
        self.assertTrue(s.has("a"))
        self.assertEqual(s.get("a")["id"], "a")
        with self.assertRaises(gm.RunFlowError) as ctx:
            s.get("ghost")
        self.assertEqual(ctx.exception.code, "unknown_actor")
        self.assertTrue(s.remove("a"))
        self.assertFalse(s.remove("a"))
        self.assertFalse(s.has("a"))
        s.next()
        s.clear()
        self.assertEqual(s.snapshot(), {"schema": gm.TURN_SNAPSHOT_SCHEMA, "now": 0.0,
                                        "next_seq": 1, "turn_count": 0, "actors": []})
        self.assertIsNone(s.peek())
        self.assertEqual(s.add("c")["seq"], 1)

    def test_snapshot_roundtrip_and_bad(self):
        s = gm.TurnScheduler()
        s.add("hero", {"priority": 0})
        s.add("fx", {"priority": 100})
        s.add("slime", {"priority": -20})
        cur = s.next()
        self.assertEqual(cur["id"], "fx")
        s.postpone("fx", 2)
        s.spend("hero", 1)
        s.remove("slime")
        s.add("bat", {"time": 0.5, "priority": -10})
        snap = s.snapshot()
        self.assertEqual(snap["schema"], gm.TURN_SNAPSHOT_SCHEMA)
        self.assertEqual(snap["next_seq"], 5)
        self.assertEqual([a["id"] for a in snap["actors"]], ["hero", "fx", "bat"])
        restored = gm.TurnScheduler.from_snapshot(snap)
        self.assertEqual(restored.snapshot(), snap)
        self.assertEqual(restored.next()["id"], "bat")
        self.assertEqual(s.next()["id"], "bat")
        self.assertEqual(restored.snapshot()["now"], s.snapshot()["now"])
        target = gm.TurnScheduler()
        good = snap
        bads = []
        b = copy.deepcopy(good); b["schema"] = "x"; bads.append(b)
        b = copy.deepcopy(good); b["now"] = -1; bads.append(b)
        b = copy.deepcopy(good); b["next_seq"] = 0; bads.append(b)
        b = copy.deepcopy(good); b["turn_count"] = -1; bads.append(b)
        b = copy.deepcopy(good); b["actors"] = {}; bads.append(b)
        b = copy.deepcopy(good); b["actors"][0]["id"] = ""; bads.append(b)
        b = copy.deepcopy(good); b["actors"][1]["id"] = b["actors"][0]["id"]; bads.append(b)
        b = copy.deepcopy(good); b["actors"][0]["time"] = -0.1; bads.append(b)
        b = copy.deepcopy(good); b["actors"][0]["priority"] = 0.5; bads.append(b)
        b = copy.deepcopy(good); b["actors"][0]["seq"] = 0; bads.append(b)
        b = copy.deepcopy(good); b["actors"][0]["seq"] = 5; bads.append(b)
        b = copy.deepcopy(good); b["actors"][1]["seq"] = b["actors"][0]["seq"]; bads.append(b)
        b = copy.deepcopy(good); b["actors"][0] = "x"; bads.append(b)
        before = target.snapshot()
        for bad in bads:
            with self.subTest(bad=str(bad)[:60]):
                with self.assertRaises(gm.RunFlowError) as ctx:
                    target.restore(bad)
                self.assertEqual(ctx.exception.code, "bad_snapshot")
                self.assertEqual(target.snapshot(), before)
        with self.assertRaises(gm.RunFlowError) as ctx:
            target.restore(None)
        self.assertEqual(ctx.exception.code, "bad_snapshot")
        # 合法空快照
        empty = gm.TurnScheduler.from_snapshot({"schema": gm.TURN_SNAPSHOT_SCHEMA, "now": 0,
                                                "next_seq": 1, "turn_count": 0, "actors": []})
        self.assertEqual(empty.snapshot()["actors"], [])


class DemoAndIntegrationTests(unittest.TestCase):
    def test_demo(self):
        d = gm.demo()
        self.assertEqual(d["version"], gm.VERSION)
        self.assertEqual(d["phase"], "playing")
        self.assertEqual(d["run"]["depth"], 2)
        self.assertEqual(d["run"]["counters"]["gold"], 42)
        self.assertEqual(d["run"]["rules"], ["no_food"])
        self.assertEqual(d["run"]["generated_levels"], ["1:0", "2:0"])
        self.assertEqual([x["id"] for x in d["turn_order"]], ["fx", "hero", "slime", "hero"])
        self.assertEqual([x["step"] for x in d["turn_order"]], [1, 2, 3, 4])
        self.assertEqual(d["turns"]["now"], 1.0)
        self.assertEqual(d["turns"]["turn_count"], 4)
        self.assertEqual(d["events"][0]["type"], "flow_transition")
        self.assertEqual(d["events"][-1]["type"], "level_changed")

    def test_integration_save_restore_three_parts(self):
        run = gm.RunState("run-save", mode="daily", seed=777)
        flow = gm.FlowController(run)
        sched = gm.TurnScheduler()
        flow.open_setup()
        flow.start_run({"depth": 1})
        run.add_counter("gold", 20)
        flow.enter_interlude()
        flow.descend()
        sched.add("hero", {"priority": 0})
        sched.add("mob", {"priority": -20})
        sched.next()
        sched.spend("hero", 1)
        saved = {"run": run.snapshot(), "flow": flow.snapshot(), "turns": sched.snapshot()}
        # 模拟读档到全新对象
        run2 = gm.RunState.from_snapshot(saved["run"])
        flow2 = gm.FlowController.from_snapshot(run2, saved["flow"])
        sched2 = gm.TurnScheduler.from_snapshot(saved["turns"])
        self.assertEqual(flow2.phase, "playing")
        self.assertEqual(flow2.enter_interlude(), "interlude")
        self.assertEqual(flow2.abandon("load-test"), "result")
        self.assertEqual(sched2.next()["id"], "mob")
        self.assertEqual(saved["run"]["depth"], 2)
        self.assertEqual(saved["flow"]["phase"], "playing")


if __name__ == "__main__":
    unittest.main()