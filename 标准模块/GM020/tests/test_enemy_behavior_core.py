# -*- coding: utf-8 -*-
"""GM020 怪物感知与行为标准包 Python 测试（unittest）"""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "standard" / "python"))
import main as gm


def prof(**kw):
    p = {
        "id": "p1", "name": "测试怪", "initiative": "active",
        "alert_radius": 100.0, "chase_radius": 160.0,
        "attack_range": 30.0, "alert_delay": 0.0, "forget_delay": 0.0,
        "provoke_on_damage": True, "team": "monster",
        "patrol": {"mode": "none"},
    }
    p.update(kw)
    return p


def sys_with(profile=None, config=None):
    s = gm.create_enemy_behavior_system(config)
    r = s.register_profile(profile or prof())
    assert r["ok"], r
    return s


def spawn(s, bid="m1", home=None, **kw):
    init = {"id": bid, "profile_id": (profile_or_default(s)), "home": home or {"x": 0.0, "y": 0.0}}
    init.update(kw)
    r = s.create_behavior(init)
    assert r["ok"], r
    return r["view"]


def profile_or_default(s):
    ps = s.list_profiles()
    return ps[0]["id"]


class TestGM020ConfigAndProfile(unittest.TestCase):
    def test_01_default_config_and_bad_config(self):
        s = gm.create_enemy_behavior_system()
        self.assertEqual(s.config["schema"], gm.CONFIG_SCHEMA)
        self.assertEqual(s.config["max_profiles"], 64)
        self.assertEqual(gm.create_enemy_behavior_system({"max_events": 2}).config["max_events"], 2)
        for bad, field in [({"schema": "no"}, "schema"), ({"max_profiles": 0}, "max_profiles"),
                           ({"max_behaviors": -1}, "max_behaviors"), ({"max_events": 1.5}, "max_events"),
                           ({"arrive_epsilon": 0}, "arrive_epsilon"), ({"zzz": 1}, "zzz"),
                           ({"strict_unknown_fields": "yes"}, "strict_unknown_fields")]:
            with self.assertRaises(gm.EnemyBehaviorError) as cm:
                gm.create_enemy_behavior_system(bad)
            self.assertEqual(cm.exception.code, "invalid_config")
            self.assertEqual(cm.exception.field, field)

    def test_02_profile_required_and_enums(self):
        s = gm.create_enemy_behavior_system()
        cases = [
            (None, "profile"), ({"id": ""}, "id"), (prof(initiative="neutral"), "initiative"),
            (prof(alert_radius=0), "alert_radius"), (prof(alert_radius=float("nan")), "alert_radius"),
            (prof(chase_radius=50), "chase_radius"), (prof(leash_radius=20), "leash_radius"),
            (prof(attack_range=0), "attack_range"), (prof(alert_delay=-1), "alert_delay"),
            (prof(forget_delay=-0.1), "forget_delay"), (prof(provoke_on_damage="yes"), "provoke_on_damage"),
            (prof(team=5), "team"), (prof(tags="x"), "tags"), (prof(meta=[]), "meta"),
            (prof(zzz=1), "zzz"),
        ]
        for raw, field in cases:
            r = s.register_profile(raw)
            self.assertFalse(r["ok"], (raw, r))
            self.assertEqual(r["error"], "invalid_profile")
            self.assertEqual(r.get("field"), field)

    def test_03_patrol_validation(self):
        s = gm.create_enemy_behavior_system()
        cases = [
            ({"mode": "zigzag"}, "patrol.mode"),
            ({"mode": "radius"}, "patrol.radius"),
            ({"mode": "radius", "radius": 10, "route": [{"x": 0, "y": 0}]}, "patrol.route"),
            ({"mode": "none", "radius": 5}, "patrol.radius"),
            ({"mode": "none", "start_index": 1}, "patrol.start_index"),
            ({"mode": "route", "route": []}, "patrol.route"),
            ({"mode": "route", "route": [{"x": 0, "y": 0}], "start_index": 1}, "patrol.start_index"),
            ({"mode": "route", "route": [{"x": 0, "y": 0, "wait_seconds": -1}]}, "patrol.route[0].wait_seconds"),
            ({"mode": "route", "loop": "forever", "route": [{"x": 0, "y": 0}]}, "patrol.loop"),
            ({"mode": "radius", "radius": 10, "zzz": 1}, "patrol.zzz"),
        ]
        for i, (pat, field) in enumerate(cases):
            r = s.register_profile(prof(id="p%d" % i, patrol=pat))
            self.assertFalse(r["ok"], (pat, r))
            self.assertEqual(r["error"], "invalid_profile")
            self.assertEqual(r.get("field"), field)

    def test_04_profile_defaults_and_limits(self):
        s = gm.create_enemy_behavior_system({"max_profiles": 1})
        r = s.register_profile(prof(id="a", chase_radius=None, alert_radius=10, patrol=None))
        self.assertTrue(r["ok"])
        self.assertEqual(r["profile"]["chase_radius"], 15.0)
        self.assertEqual(r["profile"]["patrol"]["mode"], "none")
        r2 = s.register_profile(prof(id="a"))
        self.assertEqual(r2["error"], "duplicate_profile")
        r3 = s.register_profile(prof(id="b"))
        self.assertEqual(r3["error"], "profile_limit_reached")

    def test_05_profile_crud_deep_copy(self):
        s = sys_with()
        p = s.get_profile("p1")
        p["alert_radius"] = 999
        p["patrol"]["mode"] = "radius"
        self.assertEqual(s.get_profile("p1")["alert_radius"], 100.0)
        self.assertFalse(s.has_profile("nope"))
        self.assertEqual([x["id"] for x in s.list_profiles()], ["p1"])
        p2 = s.get_profile("p1")
        p2["tags"].append("x")
        self.assertEqual(s.get_profile("p1")["tags"], [])

    def test_06_behavior_init_errors(self):
        s = sys_with()
        cases = [
            (None, "invalid_behavior", "init"),
            ({"id": "m1", "profile_id": "p1"}, "invalid_behavior", "home"),
            ({"id": "m1", "profile_id": "p1", "home": {"x": 0, "y": 0}, "zzz": 1}, "invalid_behavior", "zzz"),
            ({"id": "m1", "profile_id": "p1", "home": {"x": "0", "y": 0}}, "invalid_position", "home"),
            ({"id": "m1", "profile_id": "p1", "home": {"x": 0, "y": 0, "z": 1}}, "invalid_position", "home.z"),
            ({"id": "m1", "profile_id": "missing", "home": {"x": 0, "y": 0}}, "unknown_profile", "profile_id"),
        ]
        for raw, code, field in cases:
            r = s.create_behavior(raw)
            self.assertFalse(r["ok"], (raw, r))
            self.assertEqual(r["error"], code)
            self.assertEqual(r.get("field"), field)

    def test_07_behavior_duplicate_limit_remove(self):
        s = sys_with(config={"max_behaviors": 1})
        v = spawn(s, "m1", {"x": 10, "y": 20}, position={"x": 12, "y": 22}, meta={"tag": 1})
        self.assertEqual(v["state"], "idle")
        self.assertEqual(v["position"], {"x": 12.0, "y": 22.0})
        self.assertEqual(s.create_behavior({"id": "m1", "profile_id": "p1", "home": {"x": 0, "y": 0}})["error"], "behavior_exists")
        self.assertEqual(s.create_behavior({"id": "m2", "profile_id": "p1", "home": {"x": 0, "y": 0}})["error"], "behavior_limit_reached")
        self.assertTrue(s.has_behavior("m1"))
        self.assertEqual(s.remove_behavior("m1")["ok"], True)
        self.assertIsNone(s.get_behavior("m1"))
        self.assertEqual(s.remove_behavior("m1")["error"], "unknown_behavior")

    def test_08_initial_patrol_states(self):
        s = sys_with(prof(id="none"))
        v0 = spawn(s, "m0", {"x": 0, "y": 0})
        self.assertEqual((v0["state"], v0["patrol_progress"]["goal"]), ("idle", None))
        r = s.register_profile(prof(id="rad", patrol={"mode": "radius", "radius": 50, "wait_seconds": 1.0}))
        self.assertTrue(r["ok"])
        v1 = s.create_behavior({"id": "m1", "profile_id": "rad", "home": {"x": 10, "y": 20}})["view"]
        self.assertEqual(v1["state"], "patrol")
        self.assertEqual(v1["patrol_progress"]["goal"], {"x": 60.0, "y": 20.0})
        self.assertEqual(v1["last_decision"]["reason"], "patrol_move")
        r = s.register_profile(prof(id="route", patrol={"mode": "route", "route": [
            {"x": 1, "y": 2}, {"x": 30, "y": 40, "wait_seconds": 2}], "start_index": 1}))
        self.assertTrue(r["ok"])
        v2 = s.create_behavior({"id": "m2", "profile_id": "route", "home": {"x": 0, "y": 0}})["view"]
        self.assertEqual(v2["patrol_progress"]["index"], 1)
        self.assertEqual(v2["patrol_progress"]["goal"], {"x": 30.0, "y": 40.0})
        self.assertEqual(v2["profile"]["patrol"]["route"][0]["wait_seconds"], 0.0)
        self.assertEqual(v2["profile"]["patrol"]["route"][1]["wait_seconds"], 2.0)


class TestGM020PerceptionAndStates(unittest.TestCase):
    def test_09_active_alert_delay_and_event_order(self):
        s = sys_with(prof(alert_delay=0.5, attack_range=30))
        spawn(s, "m1")
        d1 = s.tick("m1", 0.2, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual((d1["mode"], d1["reason"], d1["alert_target_id"]), ("alert", "alert_waiting", "hero"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed", "alerted"])
        self.assertTrue(ev[1]["payload"]["will_engage"])
        self.assertEqual(ev[0]["payload"], {"from": "idle", "to": "alert", "reason": "alerted"})
        d2 = s.tick("m1", 0.2, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual(d2["mode"], "alert")
        self.assertAlmostEqual(s.get_view("m1")["timers"]["alert_remaining"], 0.3, places=6)
        d3 = s.tick("m1", 0.2, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual(d3["mode"], "alert")
        self.assertAlmostEqual(s.get_view("m1")["timers"]["alert_remaining"], 0.1, places=6)
        d4 = s.tick("m1", 0.2, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual((d4["mode"], d4["reason"], d4["target_id"]), ("chase", "chase_target", "hero"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed", "target_acquired"])
        self.assertEqual(ev[0]["payload"], {"from": "alert", "to": "chase", "reason": "sighted"})
        self.assertEqual(ev[1]["payload"]["reason"], "sighted")

    def test_10_active_alert_delay_zero_same_tick(self):
        s = sys_with(prof(alert_delay=0.0, attack_range=30))
        spawn(s, "m1")
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual((d["mode"], d["reason"], d["target_id"]), ("chase", "chase_target", "hero"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed", "alerted", "state_changed", "target_acquired"])
        self.assertEqual([e["payload"].get("reason") for e in ev], ["alerted", None, "sighted", "sighted"])

    def test_11_active_alert_cancel_and_patrol_resume(self):
        s = sys_with(prof(alert_delay=1.0, patrol={"mode": "radius", "radius": 50, "wait_seconds": 0.0}))
        spawn(s, "m1")
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        self.assertEqual(d["mode"], "alert")
        s.drain_events()
        d2 = s.tick("m1", 0.1, [{"id": "hero", "x": 500, "y": 0}])
        self.assertEqual((d2["mode"], d2["reason"]), ("patrol", "patrol_move"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed"])
        self.assertEqual(ev[0]["payload"]["reason"], "alert_lost")
        self.assertEqual(s.get_view("m1")["patrol_progress"]["goal"], {"x": 50.0, "y": 0.0})

    def test_12_active_alert_switch_candidate(self):
        s = sys_with(prof(alert_delay=0.5))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "a", "x": 80, "y": 0}])
        s.drain_events()
        d = s.tick("m1", 0.1, [{"id": "a", "x": 80, "y": 0}, {"id": "b", "x": 20, "y": 0}])
        self.assertEqual(d["alert_target_id"], "b")
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["alerted"])
        self.assertEqual(ev[0]["payload"]["target_id"], "b")
        self.assertAlmostEqual(s.get_view("m1")["timers"]["alert_remaining"], 0.4, places=6)

    def test_13_passive_notice_delay_timeout_and_dedupe(self):
        s = sys_with(prof(initiative="passive", alert_delay=0.5))
        spawn(s, "m1")
        d1 = s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual((d1["mode"], d1["alert_target_id"]), ("alert", "hero"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed", "alerted"])
        self.assertFalse(ev[1]["payload"]["will_engage"])
        d2 = s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual(d2["mode"], "alert")
        d3 = s.tick("m1", 0.5, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual(d3["mode"], "idle")
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed"])
        self.assertEqual(ev[0]["payload"]["reason"], "alert_timeout")
        d4 = s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual(d4["mode"], "idle")
        self.assertEqual(s.drain_events(), [])
        d5 = s.tick("m1", 0.1, [{"id": "hero", "x": 500, "y": 0}])
        self.assertEqual(d5["mode"], "idle")

    def test_14_passive_delay_zero_keeps_patrol_and_emits_once(self):
        s = sys_with(prof(initiative="passive", alert_delay=0.0,
                          patrol={"mode": "radius", "radius": 40, "wait_seconds": 0}))
        spawn(s, "m1")
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        self.assertEqual((d["mode"], d["reason"]), ("patrol", "patrol_move"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["alerted"])
        self.assertFalse(ev[0]["payload"]["will_engage"])
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        self.assertEqual(s.drain_events(), [])
        # 离开后再进入重新提醒
        s.tick("m1", 0.1, [{"id": "hero", "x": 500, "y": 0}])
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["alerted"])

    def test_15_passive_never_chases_by_sight(self):
        s = sys_with(prof(initiative="passive", alert_delay=0.0, attack_range=100))
        spawn(s, "m1")
        for _ in range(5):
            d = s.tick("m1", 0.1, [{"id": "hero", "x": 5, "y": 0}])
            self.assertEqual(d["mode"], "idle")
        self.assertEqual(s.get_view("m1")["state"], "idle")

    def test_16_target_filter_faction_alive_self_and_tie(self):
        s = sys_with(prof(team="monster", alert_delay=0.0))
        spawn(s, "m1")
        # 同阵营、死亡、自己、超距全部忽略
        d = s.tick("m1", 0.1, [
            {"id": "ally", "x": 1, "y": 0, "team": "monster"},
            {"id": "dead", "x": 1, "y": 0, "alive": False},
            {"id": "m1", "x": 1, "y": 0},
            {"id": "far", "x": 500, "y": 0, "team": "hero"},
        ])
        self.assertEqual(d["mode"], "idle")
        # 等距按 id 升序
        d2 = s.tick("m1", 0.1, [
            {"id": "zeta", "x": 30, "y": 0, "team": "hero"},
            {"id": "alpha", "x": 0, "y": 30, "team": "hero"},
        ])
        self.assertEqual(d2["target_id"], "alpha")
        # 空 team 视为无阵营，仍可作为目标
        s2 = sys_with(prof(team="monster", alert_delay=0.0))
        spawn(s2, "m1")
        v = s2.tick("m1", 0.1, [{"id": "neutral", "x": 10, "y": 0}])
        self.assertEqual(v["target_id"], "neutral")

    def test_17_team_none_attacks_any_faction(self):
        s = sys_with(prof(team=None, alert_delay=0.0))
        spawn(s, "m1")
        d = s.tick("m1", 0.1, [{"id": "x", "x": 10, "y": 0, "team": "monster"}])
        self.assertEqual(d["target_id"], "x")

    def test_18_chase_attack_range_and_move_goal(self):
        s = sys_with(prof(alert_delay=0.0, attack_range=30))
        spawn(s, "m1")
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual((d["mode"], d["reason"], d["move_goal"], d["in_attack_range"]), ("chase", "chase_target", {"x": 100.0, "y": 0.0}, False))
        self.assertEqual(d["distance_to_target"], 100.0)
        s.drain_events()
        s.set_position("m1", {"x": 80, "y": 0})
        d2 = s.tick("m1", 0.1, [{"id": "hero", "x": 100, "y": 0}])
        self.assertEqual((d2["mode"], d2["reason"], d2["move_goal"], d2["in_attack_range"]), ("chase", "in_attack_range", None, True))
        self.assertEqual(d2["distance_to_target"], 20.0)

    def test_19_chase_out_of_range_grace_recover(self):
        s = sys_with(prof(alert_delay=0.0, chase_radius=100, forget_delay=0.5, attack_range=20))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s.drain_events()
        s.set_position("m1", {"x": 20, "y": 0})
        d = s.tick("m1", 0.2, [{"id": "hero", "x": 200, "y": 0}])
        self.assertEqual((d["mode"], d["reason"], d["target_id"]), ("chase", "target_lost_wait", "hero"))
        self.assertEqual(d["move_goal"], {"x": 200.0, "y": 0.0})
        self.assertAlmostEqual(s.get_view("m1")["timers"]["lost_elapsed"], 0.2, places=6)
        s.drain_events()
        # 回到追击半径内重置 lost_elapsed
        s.set_position("m1", {"x": 130, "y": 0})
        d2 = s.tick("m1", 0.1, [{"id": "hero", "x": 200, "y": 0}])
        self.assertEqual(d2["reason"], "chase_target")
        self.assertEqual(s.get_view("m1")["timers"]["lost_elapsed"], 0.0)
        self.assertEqual(s.drain_events(), [])

    def test_20_chase_forget_timeout_out_of_range(self):
        s = sys_with(prof(alert_delay=0.0, chase_radius=100, forget_delay=0.5))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s.drain_events()
        d0 = s.tick("m1", 0.2, [{"id": "hero", "x": 150, "y": 0}])
        self.assertEqual(d0["reason"], "target_lost_wait")
        d = s.tick("m1", 0.3, [{"id": "hero", "x": 150, "y": 0}])
        self.assertEqual((d["mode"], d["reason"]), ("return", "return_home"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["target_lost", "state_changed", "return_started"])
        self.assertEqual(ev[0]["payload"]["reason"], "out_of_chase_range")
        self.assertEqual(ev[2]["payload"]["reason"], "out_of_chase_range")

    def test_21_chase_target_missing_grace_and_timeout(self):
        s = sys_with(prof(alert_delay=0.0, forget_delay=0.5))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s.drain_events()
        d = s.tick("m1", 0.2, [])
        self.assertEqual((d["mode"], d["reason"], d["target_id"], d["move_goal"]), ("chase", "target_lost_wait", "hero", {"x": 50.0, "y": 0.0}))
        self.assertIsNone(d["distance_to_target"])
        # 目标恢复，重置 lost_elapsed
        d2 = s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual(d2["reason"], "chase_target")
        self.assertEqual(s.get_view("m1")["timers"]["lost_elapsed"], 0.0)
        # 再缺失超过 forget_delay
        s.tick("m1", 0.2, [])
        s.drain_events()
        d3 = s.tick("m1", 0.4, [])
        self.assertEqual(d3["mode"], "return")
        ev = s.drain_events()
        self.assertEqual(ev[0]["type"], "target_lost")
        self.assertEqual(ev[0]["payload"]["reason"], "target_missing")

    def test_22_chase_forget_delay_zero_immediate_loss(self):
        s = sys_with(prof(alert_delay=0.0, forget_delay=0.0))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s.drain_events()
        d = s.tick("m1", 0.0, [])
        self.assertEqual((d["mode"], d["reason"]), ("return", "return_home"))
        self.assertEqual(s.drain_events()[0]["payload"]["reason"], "target_missing")

    def test_23_chase_target_dead_loss(self):
        s = sys_with(prof(alert_delay=0.0, forget_delay=10.0))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s.drain_events()
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0, "alive": False}])
        self.assertEqual((d["mode"], d["target_id"]), ("return", None))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["target_lost", "state_changed", "return_started"])
        self.assertEqual(ev[0]["payload"]["reason"], "target_dead")

    def test_24_leash_priority_event_order_and_geometry(self):
        s = sys_with(prof(alert_radius=50, alert_delay=0.0, leash_radius=60, chase_radius=500, forget_delay=10))
        spawn(s, "m1", {"x": 0, "y": 0})
        s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s.drain_events()
        s.set_position("m1", {"x": 61, "y": 0})
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual((d["mode"], d["reason"]), ("return", "return_home"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["leash_exceeded", "target_lost", "state_changed", "return_started"])
        self.assertEqual(ev[0]["payload"], {"distance": 61.0, "leash_radius": 60.0, "target_id": "hero"})
        self.assertEqual(ev[1]["payload"], {"target_id": "hero", "reason": "out_of_leash"})
        self.assertEqual(ev[2]["payload"], {"from": "chase", "to": "return", "reason": "out_of_leash"})
        # 边界 60 不算超出
        s2 = sys_with(prof(alert_radius=50, alert_delay=0.0, leash_radius=60, chase_radius=500))
        spawn(s2, "m1")
        s2.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        s2.set_position("m1", {"x": 60, "y": 0})
        d2 = s2.tick("m1", 0.1, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual(d2["mode"], "chase")

    def test_25_leash_checked_before_target_missing(self):
        s = sys_with(prof(alert_radius=50, alert_delay=0.0, leash_radius=50, chase_radius=500, forget_delay=10))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 30, "y": 0}])
        s.drain_events()
        s.set_position("m1", {"x": 80, "y": 0})
        d = s.tick("m1", 0.1, [])
        self.assertEqual(d["mode"], "return")
        self.assertEqual(s.drain_events()[1]["payload"]["reason"], "out_of_leash")

    def test_26_return_home_reached_reset_patrol_and_events(self):
        s = sys_with(prof(alert_delay=0.0, patrol={"mode": "radius", "radius": 30, "wait_seconds": 0.0}))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        s.drain_events()
        d = s.clear_target("m1", "manual_test")
        self.assertEqual((d["mode"], d["reason"], d["target_id"]), ("return", "return_home", None))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["target_lost", "state_changed", "return_started"])
        self.assertEqual(ev[0]["payload"]["reason"], "manual_test")
        # 回到 home 边界 arrive_epsilon=2
        s.set_position("m1", {"x": 2.0, "y": 0})
        d2 = s.tick("m1", 0.1, [])
        self.assertEqual((d2["mode"], d2["reason"], d2["move_goal"]), ("patrol", "patrol_move", {"x": 30.0, "y": 0.0}))
        ev2 = s.drain_events()
        self.assertEqual([e["type"] for e in ev2], ["home_reached", "state_changed"])
        self.assertEqual(ev2[0]["payload"]["resumed_state"], "patrol")
        self.assertEqual(ev2[1]["payload"], {"from": "return", "to": "patrol", "reason": "home_reached"})
        v = s.get_view("m1")
        self.assertEqual((v["timers"]["wait_remaining"], v["timers"]["lost_elapsed"]), (0.0, 0.0))
        self.assertEqual(v["patrol_progress"]["index"], 0)

    def test_27_clear_target_idempotent_and_from_alert(self):
        s = sys_with(prof(alert_delay=1.0))
        spawn(s, "m1")
        d0 = s.clear_target("m1")
        self.assertEqual(d0["mode"], "idle")
        rev = s.get_summary()["revision"]
        s.clear_target("m1")
        self.assertEqual(s.get_summary()["revision"], rev)
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        s.drain_events()
        d = s.clear_target("m1")
        self.assertEqual((d["mode"], d["reason"]), ("return", "return_home"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["state_changed", "return_started"])
        self.assertEqual(ev[0]["payload"]["from"], "alert")
        # dead 后幂等
        s.mark_dead("m1")
        ddl = s.clear_target("m1")
        self.assertEqual(ddl["mode"], "dead")
        self.assertEqual(s.get_decision("missing")["error"], "unknown_behavior")


class TestGM020ActionsAndPatrol(unittest.TestCase):
    def test_28_patrol_radius_wait_and_flip(self):
        s = sys_with(prof(initiative="passive", alert_delay=0.0, patrol={"mode": "radius", "radius": 10, "wait_seconds": 1.0}))
        spawn(s, "m1")
        # 到达右端点 -> 进入等待
        s.set_position("m1", {"x": 10, "y": 0})
        d = s.tick("m1", 0.2, [])
        self.assertEqual((d["mode"], d["reason"], d["move_goal"]), ("patrol", "patrol_wait", None))
        self.assertAlmostEqual(s.get_view("m1")["timers"]["wait_remaining"], 0.8, places=6)
        d2 = s.tick("m1", 0.3, [])
        self.assertEqual(d2["reason"], "patrol_wait")
        self.assertAlmostEqual(s.get_view("m1")["timers"]["wait_remaining"], 0.5, places=6)
        d3 = s.tick("m1", 0.5, [])
        self.assertEqual((d3["reason"], d3["move_goal"]), ("patrol_move", {"x": -10.0, "y": 0.0}))
        self.assertEqual(s.get_view("m1")["patrol_progress"]["dir"], -1)
        self.assertEqual(s.get_view("m1")["patrol_progress"]["index"], 0)

    def test_29_patrol_route_pingpong_wait_zero_immediate_flip(self):
        p = prof(initiative="passive", alert_delay=0.0, patrol={
            "mode": "route", "loop": "pingpong", "wait_seconds": 0.0,
            "route": [{"x": 10, "y": 0}, {"x": 20, "y": 0}, {"x": 30, "y": 0}]})
        s = sys_with(p)
        spawn(s, "m1")
        for pos, idx, dr in [({"x": 10, "y": 0}, 1, 1), ({"x": 20, "y": 0}, 2, 1), ({"x": 30, "y": 0}, 1, -1)]:
            s.set_position("m1", pos)
            d = s.tick("m1", 0.1, [])
            v = s.get_view("m1")
            self.assertEqual((d["reason"], v["patrol_progress"]["index"], v["patrol_progress"]["dir"]),
                             ("patrol_move", idx, dr))
    def test_30_patrol_route_loop_wrap(self):
        p = prof(initiative="passive", alert_delay=0.0, patrol={
            "mode": "route", "loop": "loop", "wait_seconds": 0.0,
            "route": [{"x": 10, "y": 0}, {"x": 20, "y": 0}]})
        s = sys_with(p)
        spawn(s, "m1")
        s.set_position("m1", {"x": 10, "y": 0})
        d = s.tick("m1", 0.1, [])
        self.assertEqual((d["reason"], s.get_view("m1")["patrol_progress"]["index"]), ("patrol_move", 1))
        s.set_position("m1", {"x": 20, "y": 0})
        d2 = s.tick("m1", 0.1, [])
        self.assertEqual((d2["reason"], s.get_view("m1")["patrol_progress"]["index"]), ("patrol_move", 0))
        self.assertEqual(d2["move_goal"], {"x": 10.0, "y": 0.0})

    def test_31_patrol_route_single_point_hold(self):
        p = prof(initiative="passive", alert_delay=0.0, patrol={
            "mode": "route", "wait_seconds": 0.5, "route": [{"x": 10, "y": 0}]})
        s = sys_with(p)
        spawn(s, "m1")
        s.set_position("m1", {"x": 10, "y": 0})
        d = s.tick("m1", 0.2, [])
        self.assertEqual((d["mode"], d["reason"]), ("patrol", "patrol_wait"))
        d2 = s.tick("m1", 0.5, [])
        self.assertEqual((d2["reason"], d2["move_goal"]), ("patrol_wait", None))
        d3 = s.tick("m1", 10.0, [])
        self.assertEqual((d3["reason"], d3["move_goal"]), ("patrol_wait", None))

    def test_32_patrol_step_zero_flip_immediate(self):
        s = sys_with(prof(initiative="passive", alert_delay=0.0, patrol={"mode": "radius", "radius": 10, "wait_seconds": 0.0}))
        spawn(s, "m1")
        s.set_position("m1", {"x": 10, "y": 0})
        d = s.tick("m1", 0.0, [])
        self.assertEqual((d["reason"], d["move_goal"]), ("patrol_move", {"x": -10.0, "y": 0.0}))

    def test_33_set_position_and_revision(self):
        s = sys_with(prof(initiative="passive", alert_delay=0.0))
        spawn(s, "m1")
        v0 = s.get_view("m1")
        r = s.set_position("m1", {"x": 3, "y": 4})
        self.assertTrue(r["ok"])
        v1 = s.get_view("m1")
        self.assertEqual(v1["revision"], v0["revision"] + 1)
        self.assertEqual(s.get_summary()["revision"], 2 + 1)
        self.assertEqual(s.drain_events(), [])
        bad = s.set_position("m1", {"x": 1, "y": 2, "z": 3})
        self.assertEqual(bad["error"], "invalid_position")
        self.assertEqual(s.set_position("nope", {"x": 0, "y": 0})["error"], "unknown_behavior")


class TestGM020TickAndEvents(unittest.TestCase):
    def test_34_tick_dt_zero_events_no_timers(self):
        s = sys_with(prof(alert_delay=0.5))
        spawn(s, "m1")
        d = s.tick("m1", 0.0, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual((d["mode"], d["reason"]), ("alert", "alert_waiting"))
        self.assertEqual(s.get_view("m1")["tick_count"], 0)
        self.assertAlmostEqual(s.get_view("m1")["timers"]["alert_remaining"], 0.5, places=6)
        self.assertEqual([e["type"] for e in s.drain_events()], ["state_changed", "alerted"])
        # 无变化 dt=0 不增 revision/tick_count
        rev = s.get_view("m1")["revision"]
        s.tick("m1", 0.0, [{"id": "hero", "x": 50, "y": 0}])
        self.assertEqual(s.get_view("m1")["revision"], rev)
        self.assertEqual(s.get_view("m1")["tick_count"], 0)
        # dt=0 不减少等待/反应计时
        s.tick("m1", 0.2, [{"id": "hero", "x": 50, "y": 0}])
        rem = s.get_view("m1")["timers"]["alert_remaining"]
        self.assertAlmostEqual(rem, 0.3, places=6)
        # 此时锁定需要再 0.3 但 dt=0 不推进
        s.tick("m1", 0.0, [{"id": "hero", "x": 50, "y": 0}])
        self.assertAlmostEqual(s.get_view("m1")["timers"]["alert_remaining"], 0.3, places=6)

    def test_35_tick_errors_no_side_effects(self):
        s = sys_with(prof())
        spawn(s, "m1")
        rev = s.get_summary()["revision"]
        bad_dt = s.tick("m1", -1)
        self.assertEqual(bad_dt["error"], "invalid_dt")
        bad_t = s.tick("m1", 0.1, [{"id": "a", "x": 1, "y": 0}, {"id": "a", "x": 2, "y": 0}])
        self.assertEqual(bad_t["error"], "invalid_target")
        bad_t2 = s.tick("m1", 0.1, [{"id": "a", "x": 1, "y": 0, "alive": "no"}])
        self.assertEqual(bad_t2["error"], "invalid_target")
        bad_t3 = s.tick("m1", 0.1, "no")
        self.assertEqual(bad_t3["error"], "invalid_target")
        self.assertEqual(s.tick("nope", 0.1)["error"], "unknown_behavior")
        self.assertEqual(s.get_summary()["revision"], rev)
        self.assertEqual(s.get_view("m1")["revision"], 0)
        self.assertEqual(s.drain_events(), [])
        sum_ = s.get_summary()
        self.assertEqual(sum_["tick_calls"], 5)
        self.assertEqual(sum_["failed_ticks"], 5)

    def test_36_events_queue_overflow_drain_and_deepcopy(self):
        s = sys_with(prof(alert_delay=0.0), config={"max_events": 3})
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        evs = s.drain_events()
        self.assertEqual(len(evs), 3)
        self.assertEqual([e["type"] for e in evs], ["alerted", "state_changed", "target_acquired"])
        self.assertEqual(s.get_summary()["dropped_events"], 1)
        self.assertEqual(s.get_summary()["events_total"], 4)
        self.assertEqual(s.get_summary()["pending_events"], 0)
        evs[0]["payload"]["target_id"] = "hacked"
        self.assertEqual(s.drain_events(), [])
        self.assertEqual(s.get_summary()["events_total"], 4)

    def test_37_event_revision_within_tick_shared(self):
        s = sys_with(prof(alert_delay=0.0))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        evs = s.drain_events()
        self.assertEqual(len(set(e["revision"] for e in evs)), 1)
        self.assertEqual(evs[0]["revision"], s.get_summary()["revision"])

    def test_38_mark_dead_events_idempotent_and_terminal(self):
        s = sys_with(prof(alert_delay=0.0))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        s.drain_events()
        v = s.mark_dead("m1")
        self.assertEqual(v["state"], "dead")
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs], ["target_lost", "state_changed"])
        self.assertEqual(evs[0]["payload"]["reason"], "target_dead")
        self.assertEqual(evs[1]["payload"], {"from": "chase", "to": "dead", "reason": "dead"})
        rev = s.get_view("m1")["revision"]
        v2 = s.mark_dead("m1")
        self.assertEqual(v2["state"], "dead")
        self.assertEqual(v2["revision"], rev)
        self.assertEqual(s.drain_events(), [])
        d = s.tick("m1", 0.2, [{"id": "hero", "x": 1, "y": 0}])
        self.assertEqual((d["mode"], d["reason"]), ("dead", "dead"))
        self.assertEqual(s.get_view("m1")["revision"], rev)
        self.assertEqual(s.get_view("m1")["tick_count"], 1)
        self.assertEqual(s.on_damaged("m1", {"id": "hero", "x": 1, "y": 0})["error"], "behavior_dead")
        self.assertEqual(s.force_target("m1", {"id": "hero", "x": 1, "y": 0})["error"], "behavior_dead")
        self.assertEqual(s.drain_events(), [])

    def test_39_force_target_cancel_and_idempotent(self):
        s = sys_with(prof(alert_delay=0.0, attack_range=20))
        spawn(s, "m1")
        d = s.force_target("m1", {"id": "boss", "x": 10, "y": 0})
        self.assertEqual((d["mode"], d["reason"], d["target_id"], d["in_attack_range"], d["move_goal"]),
                         ("chase", "forced", "boss", True, None))
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs], ["state_changed", "target_acquired"])
        self.assertEqual(evs[1]["payload"]["reason"], "forced")
        d2 = s.force_target("m1", {"id": "boss2", "x": 100, "y": 0})
        self.assertEqual(d2["reason"], "forced")
        evs = s.drain_events()
        # 原状态已是 chase 不再发 state_changed
        self.assertEqual([e["type"] for e in evs], ["target_acquired"])
        d3 = s.clear_target("m1", "manual_clear")
        self.assertEqual((d3["mode"], d3["reason"]), ("return", "return_home"))
        # 重复 clear_target 幂等
        rev = s.get_view("m1")["revision"]
        d4 = s.clear_target("m1")
        self.assertEqual(d4["mode"], "return")
        self.assertEqual(s.get_view("m1")["revision"], rev)

    def test_40_on_damaged_provoke_and_disabled_and_dead(self):
        s = sys_with(prof(alert_delay=0.0))
        spawn(s, "m1")
        r = s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40})
        self.assertTrue(r["ok"] and r["provoked"])
        self.assertEqual((r["decision"]["mode"], r["decision"]["reason"], r["decision"]["distance_to_target"]),
                         ("chase", "provoked", 50.0))
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs], ["state_changed", "provoked", "target_acquired"])
        self.assertEqual(evs[1]["payload"], {"attacker_id": "hero", "distance": 50.0})
        # 已是 chase 时再次受击：只发 provoked + target_acquired
        r2 = s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40})
        self.assertTrue(r2["provoked"])
        self.assertEqual([e["type"] for e in s.drain_events()], ["provoked", "target_acquired"])
        # 无效 attacker
        self.assertEqual(s.on_damaged("m1", {"id": "", "x": 0, "y": 0})["error"], "invalid_target")
        # provoke_on_damage=false
        s2 = sys_with(prof(id="dummy", provoke_on_damage=False))
        spawn(s2, "d1")
        r3 = s2.on_damaged("d1", {"id": "hero", "x": 1, "y": 0})
        self.assertEqual((r3["ok"], r3["provoked"], r3["reason"]), (True, False, "provoke_disabled"))
        self.assertEqual(s2.drain_events(), [])
        s2.mark_dead("d1")
        self.assertEqual(s2.on_damaged("d1", {"id": "hero", "x": 1, "y": 0})["error"], "behavior_dead")

    def test_41_on_damaged_return_leash_restriction(self):
        s = sys_with(prof(alert_radius=50, alert_delay=0.0, leash_radius=50, chase_radius=500, forget_delay=10))
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 30, "y": 0}])
        s.clear_target("m1", "manual")
        s.drain_events()
        rev = s.get_summary()["revision"]
        # 攻击者在 home leash 外：不挑衅
        r = s.on_damaged("m1", {"id": "hero", "x": 80, "y": 0})
        self.assertEqual((r["provoked"], r["reason"]), (False, "out_of_leash"))
        self.assertEqual(s.get_summary()["revision"], rev)
        self.assertEqual(s.get_view("m1")["state"], "return")
        # 攻击者在 leash 内：立即回头追击
        r2 = s.on_damaged("m1", {"id": "hero", "x": 20, "y": 0})
        self.assertTrue(r2["provoked"])
        evs = s.drain_events()
        self.assertEqual(evs[0]["payload"], {"from": "return", "to": "chase", "reason": "provoked"})
        self.assertEqual(s.get_view("m1")["state"], "chase")

    def test_42_summary_counts_reset_runtime_reset(self):
        s = sys_with(prof(id="p1"))
        s.register_profile(prof(id="p2"))
        spawn(s, "m1")
        spawn(s, "m2")
        s.tick("m1", 0.1, [{"id": "hero", "x": 10, "y": 0}])
        s.tick("m2", 0.1, [{"id": "hero", "x": 500, "y": 0}])
        sm = s.get_summary()
        self.assertEqual((sm["profile_count"], sm["behavior_count"]), (2, 2))
        self.assertEqual(sm["states"]["chase"], 1)
        self.assertEqual(sm["states"]["idle"], 1)
        self.assertEqual((sm["tick_calls"], sm["failed_ticks"]), (2, 0))
        s.tick("m1", -1)
        self.assertEqual(s.get_summary()["failed_ticks"], 1)
        s.reset_runtime()
        sm2 = s.get_summary()
        self.assertEqual((sm2["profile_count"], sm2["behavior_count"], sm2["revision"], sm2["events_total"],
                          sm2["pending_events"], sm2["dropped_events"], sm2["tick_calls"], sm2["failed_ticks"]),
                         (2, 0, 0, 0, 0, 0, 0, 0))
        s.reset()
        self.assertEqual(s.get_summary()["profile_count"], 0)

    def test_43_state_deep_copy_view(self):
        s = sys_with(prof(alert_delay=0.0, patrol={"mode": "radius", "radius": 20, "wait_seconds": 0}))
        spawn(s, "m1")
        v = s.get_view("m1")
        v["profile"]["alert_radius"] = 1
        v["position"]["x"] = 99
        v["patrol_progress"]["goal"]["x"] = 99
        v2 = s.get_view("m1")
        self.assertEqual(v2["profile"]["alert_radius"], 100.0)
        self.assertEqual(v2["position"]["x"], 0.0)
        self.assertEqual(v2["patrol_progress"]["goal"]["x"], 20.0)
        d = s.get_decision("m1")
        d["move_goal"]["x"] = 99
        self.assertEqual(s.get_decision("m1")["move_goal"]["x"], 20.0)
        s.drain_events()
        vs = s.list_views()
        self.assertEqual(len(vs), 1)
        self.assertEqual(s.get_view("nope"), None)


class TestGM020LegacyAndDemo(unittest.TestCase):
    def test_44_legacy_chaser_defaults_and_override(self):
        p = gm.from_legacy_monster({"id": "slime", "name": "史莱姆", "aggro_range": 120, "patrol_radius": 30,
                                    "attack_range": 25})
        self.assertEqual((p["id"], p["initiative"], p["alert_radius"], p["chase_radius"], p["leash_radius"]),
                         ("slime_legacy", "active", 120.0, 180.0, None))
        self.assertEqual((p["attack_range"], p["alert_delay"], p["forget_delay"], p["provoke_on_damage"]),
                         (25.0, 0.0, 0.0, True))
        self.assertEqual((p["patrol"]["mode"], p["patrol"]["radius"]), ("radius", 30.0))
        p2 = gm.from_legacy_monster({"id": "mob"}, {"profile_id": "my_p"})
        self.assertEqual((p2["id"], p2["alert_radius"], p2["chase_radius"], p2["attack_range"], p2["patrol"]["mode"]),
                         ("my_p", 160.0, 240.0, None, "none"))

    def test_45_legacy_dummy_and_invalid(self):
        d = gm.from_legacy_monster({"id": "dummy", "ai": "dummy", "aggro_range": 5})
        self.assertEqual((d["initiative"], d["alert_radius"], d["chase_radius"], d["provoke_on_damage"]),
                         ("passive", 5.0, 7.5, False))
        d2 = gm.from_legacy_monster({"id": "dummy2", "ai": "dummy", "aggro_range": 0.5})
        self.assertEqual(d2["alert_radius"], 1.0)
        for bad, field in [("x", "monsterDef"), ({"id": ""}, "id"), ({"id": "a", "ai": "boss"}, "ai"),
                           ({"id": "a", "aggro_range": 0}, "aggro_range"),
                           ({"id": "a", "aggro_range": -5}, "aggro_range"),
                           ({"id": "a", "patrol_radius": -1}, "patrol_radius"),
                           ({"id": "a", "attack_range": 0}, "attack_range")]:
            r = gm.from_legacy_monster(bad)
            self.assertEqual((r["ok"], r["error"], r["field"]), (False, "invalid_legacy_definition", field))

    def test_46_from_legacy_behavior_pure_helper(self):
        r = gm.from_legacy_behavior({"id": "goblin", "ai": "chaser", "aggro_range": 80},
                                    {"behavior_id": "g1", "home": {"x": 5, "y": 6}, "meta": {"floor": 1}})
        self.assertTrue(r["ok"])
        self.assertEqual(r["behavior_id"], "g1")
        self.assertEqual(r["profile"]["id"], "goblin_legacy")
        self.assertEqual(r["init"]["position"], {"x": 5.0, "y": 6.0})
        self.assertEqual(r["init"]["meta"], {"floor": 1})
        # 不隐式注册
        s = gm.create_enemy_behavior_system()
        self.assertFalse(s.has_profile(r["profile"]["id"]))
        self.assertEqual(gm.from_legacy_behavior({"id": "a", "ai": "bad"}, {"home": {"x": 0, "y": 0}})["error"],
                         "invalid_legacy_definition")
        self.assertEqual(gm.from_legacy_behavior({"id": "a"}, {})["error"], "invalid_behavior")

    def test_47_presets_and_default_profiles_count(self):
        ps = gm.create_default_profiles()
        self.assertEqual([p["id"] for p in ps], ["skeleton_active", "skeleton_elite_active",
                                                 "cave_bat_passive", "training_dummy_static"])
        self.assertEqual(ps[0]["initiative"], "active")
        self.assertFalse(ps[3]["provoke_on_damage"])
        self.assertEqual(ps[2]["patrol"]["mode"], "route")
        ps[0]["alert_radius"] = 1
        ps2 = gm.create_default_profiles()
        self.assertEqual(ps2[0]["alert_radius"], 220.0)

    def test_48_demo_run_contract(self):
        d = gm.demo_run()
        self.assertEqual(d["profiles"], ["skeleton_active", "skeleton_elite_active",
                                         "cave_bat_passive", "training_dummy_static"])
        self.assertEqual(d["cases"]["active"]["events"],
                         ["state_changed", "alerted", "state_changed", "target_acquired"])
        self.assertEqual(d["cases"]["passive"]["leash"]["events"],
                         ["leash_exceeded", "target_lost", "state_changed", "return_started"])
        self.assertEqual(d["cases"]["passive"]["home"]["events"], ["home_reached", "state_changed"])
        self.assertEqual(d["cases"]["dummy"]["provoked"], False)
        self.assertEqual(d["cases"]["legacy"]["id"], "mob1_legacy")


class TestGM020P1Features(unittest.TestCase):
    def test_49_p1_profile_defaults_and_validation(self):
        s = gm.create_enemy_behavior_system()
        r = s.register_profile(prof(id="base"))
        self.assertTrue(r["ok"], r)
        p = r["profile"]
        self.assertEqual(p["perception"], {"shape": "circle", "fov_degrees": 360.0, "requires_los": False, "hearing_radius": 0.0})
        self.assertEqual(p["threat_table"], {"enabled": False, "decay_per_second": 0.0,
                                             "switch_ratio": 1.2, "max_entries": 16})
        self.assertEqual(p["social_aggro"], {"enabled": False, "radius": 0.0})
        r_circle = s.register_profile(prof(id="circ", perception={"shape": "circle", "fov_degrees": 90}))
        self.assertEqual(r_circle["profile"]["perception"]["fov_degrees"], 360.0)
        r_cone = s.register_profile(prof(id="cone", perception={"shape": "cone"}))
        self.assertEqual(r_cone["profile"]["perception"]["fov_degrees"], 120.0)
        cases = [
            ({"perception": "x"}, "perception"),
            ({"perception": {"shape": "square"}}, "perception.shape"),
            ({"perception": {"shape": "cone", "fov_degrees": 0}}, "perception.fov_degrees"),
            ({"perception": {"shape": "cone", "fov_degrees": 361}}, "perception.fov_degrees"),
            ({"perception": {"requires_los": "yes"}}, "perception.requires_los"),
            ({"perception": {"zzz": 1}}, "perception.zzz"),
            ({"threat_table": "x"}, "threat_table"),
            ({"threat_table": {"enabled": "yes"}}, "threat_table.enabled"),
            ({"threat_table": {"decay_per_second": -1}}, "threat_table.decay_per_second"),
            ({"threat_table": {"switch_ratio": 0.9}}, "threat_table.switch_ratio"),
            ({"threat_table": {"max_entries": 0}}, "threat_table.max_entries"),
            ({"threat_table": {"max_entries": 257}}, "threat_table.max_entries"),
            ({"threat_table": {"zzz": 1}}, "threat_table.zzz"),
            ({"social_aggro": "x"}, "social_aggro"),
            ({"social_aggro": {"enabled": "yes"}}, "social_aggro.enabled"),
            ({"social_aggro": {"enabled": True, "radius": 0}}, "social_aggro.radius"),
            ({"social_aggro": {"radius": -1}}, "social_aggro.radius"),
            ({"social_aggro": {"zzz": 1}}, "social_aggro.zzz"),
        ]
        for i, (kw, field) in enumerate(cases):
            r = s.register_profile(prof(id="bad%d" % i, **kw))
            self.assertFalse(r["ok"], (kw, r))
            self.assertEqual(r["error"], "invalid_profile")
            self.assertEqual(r.get("field"), field)

    def test_50_facing_init_and_set_facing(self):
        s = sys_with()
        v = spawn(s, "m1", facing={"x": 3, "y": 4})
        self.assertEqual(v["facing"], {"x": 0.6, "y": 0.8})
        r = s.set_facing("m1", {"x": 0, "y": -2})
        self.assertTrue(r["ok"])
        self.assertEqual(r["facing"], {"x": 0.0, "y": -1.0})
        self.assertEqual(s.get_view("m1")["facing"], {"x": 0.0, "y": -1.0})
        rev = s.get_view("m1")["revision"]
        self.assertEqual(s.set_facing("m1", {"x": 1, "y": 0})["revision"], rev + 1)
        f = s.get_view("m1")["facing"]
        f["x"] = 99
        self.assertEqual(s.get_view("m1")["facing"]["x"], 1.0)
        self.assertEqual(s.set_facing("nope", {"x": 1, "y": 0})["error"], "unknown_behavior")
        for bad in [None, {}, {"x": 0, "y": 0}, {"x": "1", "y": 0}, {"x": 1, "y": 0, "z": 1}]:
            r = s.set_facing("m1", bad)
            self.assertEqual((r["ok"], r["error"]), (False, "invalid_facing"))
        r = s.create_behavior({"id": "m2", "profile_id": "p1", "home": {"x": 0, "y": 0},
                               "facing": {"x": 0, "y": 0}})
        self.assertEqual((r["ok"], r["error"], r.get("field")), (False, "invalid_facing", "facing"))

    def test_51_fov_cone_detection_and_rotation(self):
        s = sys_with(prof(id="cone", perception={"shape": "cone", "fov_degrees": 90.0},
                          alert_delay=0.0))
        spawn(s, "m1", facing={"x": 1, "y": 0})
        d = s.tick("m1", 0.1, [{"id": "player", "x": 50, "y": 60}])
        self.assertEqual((d["mode"], d["reason"]), ("idle", "idle"))
        d = s.tick("m1", 0.1, [{"id": "player", "x": 50, "y": 30}])
        self.assertEqual((d["mode"], d["reason"], d["target_id"]), ("chase", "chase_target", "player"))
        # 旋转朝向后原先视野外的目标可见
        s2 = sys_with(prof(id="cone", perception={"shape": "cone", "fov_degrees": 90.0},
                           alert_delay=0.0))
        spawn(s2, "m1", facing={"x": 0, "y": 1})
        d = s2.tick("m1", 0.1, [{"id": "player", "x": 50, "y": 30}])
        self.assertEqual(d["mode"], "idle")
        s2.set_facing("m1", {"x": 1, "y": 0})
        d = s2.tick("m1", 0.1, [{"id": "player", "x": 50, "y": 30}])
        self.assertEqual((d["mode"], d["target_id"]), ("chase", "player"))
        # 90° 张角边界 45° 命中；正后方不可见
        s3 = sys_with(prof(id="cone", perception={"shape": "cone", "fov_degrees": 90.0},
                           alert_delay=0.0))
        spawn(s3, "m1", facing={"x": 1, "y": 0})
        d = s3.tick("m1", 0.1, [{"id": "edge", "x": 50, "y": 50}])
        self.assertEqual(d["target_id"], "edge")
        s4 = sys_with(prof(id="cone", perception={"shape": "cone", "fov_degrees": 90.0}))
        spawn(s4, "m1", facing={"x": 1, "y": 0})
        self.assertEqual(s4.tick("m1", 0.1, [{"id": "back", "x": -50, "y": 0}])["mode"], "idle")
        # 圆形视野忽略朝向
        s5 = sys_with(prof(id="circ"))
        spawn(s5, "m1", facing={"x": 1, "y": 0})
        self.assertEqual(s5.tick("m1", 0.1, [{"id": "back", "x": -50, "y": 0}])["target_id"], "back")
        # 同点目标视为可见
        s6 = sys_with(prof(id="cone", perception={"shape": "cone", "fov_degrees": 30.0},
                           alert_delay=0.0))
        spawn(s6, "m1", facing={"x": 1, "y": 0})
        self.assertEqual(s6.tick("m1", 0.1, [{"id": "same", "x": 0, "y": 0}])["target_id"], "same")

    def test_52_fov_does_not_drop_chase_target(self):
        s = sys_with(prof(id="cone", perception={"shape": "cone", "fov_degrees": 60.0},
                          alert_delay=0.0, attack_range=30))
        spawn(s, "m1", facing={"x": 1, "y": 0})
        d = s.tick("m1", 0.1, [{"id": "player", "x": 40, "y": 0}])
        self.assertEqual(d["target_id"], "player")
        s.set_facing("m1", {"x": -1, "y": 0})
        d = s.tick("m1", 0.1, [{"id": "player", "x": 40, "y": 0}])
        self.assertEqual((d["mode"], d["target_id"]), ("chase", "player"))

    def test_53_los_provider_slot(self):
        s = sys_with(prof(id="los", perception={"shape": "circle", "requires_los": True},
                          alert_delay=0.0))
        spawn(s, "m1")
        rec = []

        def blocked_wall(a, b):
            rec.append((a["x"], a["y"], b["x"], b["y"]))
            return b["y"] != 10.0

        r = s.set_los_provider(blocked_wall)
        self.assertEqual(r, {"ok": True, "has_provider": True})
        self.assertEqual(s.tick("m1", 0.1, [{"id": "hidden", "x": 50, "y": 10}])["mode"], "idle")
        self.assertTrue(rec and rec[0] == (0.0, 0.0, 50.0, 10.0))
        self.assertEqual(s.tick("m1", 0.1, [{"id": "open", "x": 50, "y": 0}])["target_id"], "open")
        self.assertEqual(s.set_los_provider("x")["error"], "invalid_los_provider")
        self.assertEqual(s.set_los_provider("x").get("field"), "provider")
        s_exc = sys_with(prof(id="los", perception={"shape": "circle", "requires_los": True},
                              alert_delay=0.0))
        spawn(s_exc, "m1")
        s_exc.set_los_provider(lambda a, b: 1 / 0)
        self.assertEqual(s_exc.tick("m1", 0.1, [{"id": "boom", "x": 20, "y": 20}])["mode"], "idle")
        s_exc.set_los_provider(lambda a, b: 1)
        self.assertEqual(s_exc.tick("m1", 0.1, [{"id": "boom", "x": 20, "y": 20}])["target_id"], "boom")
        # requires_los=false 时不调用 provider
        s2 = sys_with(prof(id="nolos"))
        spawn(s2, "m1")
        called = []
        s2.set_los_provider(lambda a, b: called.append(1) or False)
        self.assertEqual(s2.tick("m1", 0.1, [{"id": "p", "x": 10, "y": 0}])["target_id"], "p")
        self.assertEqual(called, [])
        # provider 为 None → 不启用遮挡；reset 清空 provider
        s3 = sys_with(prof(id="los", perception={"shape": "circle", "requires_los": True},
                           alert_delay=0.0))
        spawn(s3, "m1")
        s3.set_los_provider(lambda a, b: False)
        self.assertEqual(s3.tick("m1", 0.1, [{"id": "p", "x": 10, "y": 0}])["mode"], "idle")
        s3.set_los_provider(None)
        self.assertEqual(s3.tick("m1", 0.1, [{"id": "p", "x": 10, "y": 0}])["target_id"], "p")
        s3.reset()
        self.assertIsNone(s3._los_provider)

    def test_54_threat_table_add_get_decay_and_validation(self):
        s = sys_with(prof(id="th", threat_table={"enabled": True, "decay_per_second": 1.0,
                                                 "switch_ratio": 1.5, "max_entries": 2}))
        spawn(s, "m1")
        r = s.add_threat("m1", "A", 5)
        self.assertEqual((r["ok"], r["applied"], r["threat"], r["top_target_id"]), (True, True, 5.0, "A"))
        r = s.add_threat("m1", "B", 3)
        self.assertEqual(r["top_target_id"], "A")
        self.assertEqual(s.get_threat_table("m1"), [{"target_id": "A", "threat": 5.0},
                                                    {"target_id": "B", "threat": 3.0}])
        self.assertEqual(s.add_threat("m1", "A", 1)["threat"], 6.0)
        full = s.add_threat("m1", "C", 1)
        self.assertEqual((full["ok"], full["applied"], full["reason"]), (True, False, "threat_table_full"))
        self.assertEqual(s.add_threat("nope", "A", 1)["error"], "unknown_behavior")
        self.assertEqual(s.add_threat("m1", "", 1)["error"], "invalid_threat")
        self.assertEqual(s.add_threat("m1", "A", "x")["error"], "invalid_threat")
        self.assertIsNone(s.get_threat_table("nope"))
        v = s.get_view("m1")
        self.assertEqual(v["threat_table"][0], {"target_id": "A", "threat": 6.0})
        v["threat_table"][0]["threat"] = 0
        self.assertEqual(s.get_view("m1")["threat_table"][0]["threat"], 6.0)
        s.drain_events()
        s.tick("m1", 1.0, [{"id": "far", "x": 900, "y": 900}])
        self.assertEqual(s.get_threat_table("m1"), [{"target_id": "A", "threat": 5.0},
                                                    {"target_id": "B", "threat": 2.0}])
        s.tick("m1", 2.0, [{"id": "far", "x": 900, "y": 900}])
        self.assertEqual(s.get_threat_table("m1"), [{"target_id": "A", "threat": 3.0}])
        s.tick("m1", 4.0, [{"id": "far", "x": 900, "y": 900}])
        self.assertEqual(s.get_threat_table("m1"), [])
        # 关闭态：不应用、不推进 revision
        s2 = sys_with(prof(id="off"))
        spawn(s2, "m1")
        rev = s2.get_summary()["revision"]
        r = s2.add_threat("m1", "A", 5)
        self.assertEqual((r["ok"], r["applied"], r["reason"]), (True, False, "threat_disabled"))
        self.assertEqual(s2.get_summary()["revision"], rev)
        self.assertEqual(s2.drain_events(), [])
        s3 = sys_with(prof(id="on", threat_table={"enabled": True}))
        spawn(s3, "m1")
        s3.mark_dead("m1")
        self.assertEqual(s3.add_threat("m1", "A", 1)["error"], "behavior_dead")

    def test_55_on_damaged_and_forced_add_threat(self):
        s = sys_with(prof(id="th", threat_table={"enabled": True}, alert_delay=0.0))
        spawn(s, "m1")
        r = s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40}, 3.0)
        self.assertTrue(r["ok"] and r["provoked"])
        self.assertEqual(r["threat"]["applied"], True)
        self.assertEqual(s.get_threat_table("m1"), [{"target_id": "hero", "threat": 3.0}])
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs],
                         ["threat_changed", "state_changed", "provoked", "target_acquired"])
        self.assertEqual(evs[0]["payload"], {"target_id": "hero", "threat": 3.0,
                                             "previous": 0.0, "reason": "damaged"})
        r2 = s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40}, 2.0)
        self.assertEqual(r2["threat"]["threat"], 5.0)
        r3 = s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40})
        self.assertEqual(s.get_threat_table("m1")[0]["threat"], 6.0)
        self.assertEqual(s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40}, -1)["error"], "invalid_threat")
        self.assertEqual(s.on_damaged("m1", {"id": "hero", "x": 30, "y": 40}, "x")["error"], "invalid_threat")
        s.drain_events()
        s.force_target("m1", {"id": "boss", "x": 10, "y": 0})
        self.assertEqual(s.get_threat_table("m1"),
                         [{"target_id": "hero", "threat": 6.0}, {"target_id": "boss", "threat": 1.0}])
        self.assertIn("threat_changed", [e["type"] for e in s.drain_events()])
        # provoke 关闭时不加仇恨
        s2 = sys_with(prof(id="p", threat_table={"enabled": True}, provoke_on_damage=False))
        spawn(s2, "m1")
        r = s2.on_damaged("m1", {"id": "hero", "x": 10, "y": 0})
        self.assertEqual((r["provoked"], r["reason"]), (False, "provoke_disabled"))
        self.assertEqual(s2.get_threat_table("m1"), [])
        self.assertEqual(s2.drain_events(), [])

    def test_56_threat_target_switch_and_threshold(self):
        s = sys_with(prof(id="th", threat_table={"enabled": True, "switch_ratio": 1.2},
                          alert_delay=0.0, attack_range=20, chase_radius=300))
        spawn(s, "m1")
        s.force_target("m1", {"id": "A", "x": 10, "y": 0})
        s.drain_events()
        s.add_threat("m1", "B", 1.1)
        d = s.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0}, {"id": "B", "x": 11, "y": 0}])
        self.assertEqual(d["target_id"], "A")
        s.add_threat("m1", "B", 0.2)
        s.drain_events()
        d = s.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0}, {"id": "B", "x": 11, "y": 0}])
        self.assertEqual((d["target_id"], d["mode"]), ("B", "chase"))
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs], ["target_acquired"])
        self.assertEqual(evs[0]["payload"], {"target_id": "B", "distance": 11.0,
                                             "reason": "threat", "previous_target_id": "A"})
        self.assertEqual(s.get_view("m1")["last_known_position"], {"x": 11.0, "y": 0.0})
        # 低仇恨不切、远处/死亡/缺失不切
        s2 = sys_with(prof(id="th", threat_table={"enabled": True, "switch_ratio": 1.2},
                           alert_delay=0.0, chase_radius=100))
        spawn(s2, "m1")
        s2.force_target("m1", {"id": "A", "x": 10, "y": 0})
        s2.add_threat("m1", "far", 50)
        d = s2.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0}, {"id": "far", "x": 500, "y": 0}])
        self.assertEqual(d["target_id"], "A")
        s2.add_threat("m1", "dead", 50)
        d = s2.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0},
                                {"id": "dead", "x": 20, "y": 0, "alive": False}])
        self.assertEqual(d["target_id"], "A")
        s2.add_threat("m1", "ghost", 50)
        d = s2.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0}])
        self.assertEqual(d["target_id"], "A")
        # 关闭仇恨表：即使有表内数据也不切（表为空）
        s3 = sys_with(prof(id="off", alert_delay=0.0, chase_radius=300))
        spawn(s3, "m1")
        s3.force_target("m1", {"id": "A", "x": 10, "y": 0})
        self.assertEqual(s3.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0},
                                             {"id": "B", "x": 15, "y": 0}])["target_id"], "A")

    def test_57_threat_decay_then_switch_and_loss_clears_table(self):
        s = sys_with(prof(id="th", threat_table={"enabled": True, "decay_per_second": 1.0,
                                                 "switch_ratio": 1.0},
                          alert_delay=0.0, chase_radius=300))
        spawn(s, "m1")
        s.force_target("m1", {"id": "A", "x": 10, "y": 0})
        s.add_threat("m1", "B", 1.5)
        s.drain_events()
        d = s.tick("m1", 1.0, [{"id": "A", "x": 10, "y": 0}, {"id": "B", "x": 20, "y": 0}])
        # 衰减后 A=0 被移除, B=0.5；当前目标威胁按 0 计，B 0.5 > 0 且 ratio=1.0 → 切换
        self.assertEqual(d["target_id"], "B")
        self.assertEqual(s.get_threat_table("m1"), [{"target_id": "B", "threat": 0.5}])
        evs = s.drain_events()
        self.assertEqual(evs[-1]["type"], "target_acquired")
        self.assertEqual(evs[-1]["payload"]["reason"], "threat")
        # 脱战清空仇恨表并复位 help_called_for
        r = s.clear_target("m1", "manual")
        self.assertEqual(r["mode"], "return")
        self.assertEqual(s.get_threat_table("m1"), [])
        self.assertEqual(s.get_view("m1")["state"], "return")
        # 新目标重新允许呼叫
        s2 = sys_with(prof(id="th", threat_table={"enabled": True}, alert_delay=0.0,
                           chase_radius=100))
        spawn(s2, "m1")
        s2.force_target("m1", {"id": "A", "x": 10, "y": 0})
        s2.add_threat("m1", "B", 50)
        # B 在 chase_radius 外不切，仍 A
        d = s2.tick("m1", 0.1, [{"id": "A", "x": 10, "y": 0}, {"id": "B", "x": 500, "y": 0}])
        self.assertEqual(d["target_id"], "A")
        s2.set_position("m1", {"x": 0, "y": 0})
        s2.clear_target("m1")
        self.assertEqual(s2.get_threat_table("m1"), [])
        self.assertEqual(s2.get_view("m1")["state"], "return")

    def test_58_social_aggro_group_call_on_sight(self):
        s = gm.create_enemy_behavior_system()
        defs = [
            prof(id="caller", social_aggro={"enabled": True, "radius": 150.0}, alert_delay=0.0),
            prof(id="ally", alert_delay=0.0),
            prof(id="other", team="hero", alert_delay=0.0),
        ]
        for d in defs:
            self.assertTrue(s.register_profile(d)["ok"], d)
        spawn(s, "c1", {"x": 0, "y": 0})
        spawn(s, "a1", {"x": 50, "y": 0}, profile_id="ally")
        spawn(s, "a2", {"x": 400, "y": 0}, profile_id="ally")
        spawn(s, "a3", {"x": 60, "y": 0}, profile_id="other")
        spawn(s, "a4", {"x": 60, "y": 0}, profile_id="ally")
        s.mark_dead("a4")
        s.drain_events()
        sc = s.tick("c1", 0.1, [{"id": "player", "x": 60, "y": 0}])
        self.assertEqual((sc["mode"], sc["target_id"]), ("chase", "player"))
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs], [
            "state_changed", "alerted", "state_changed", "target_acquired", "call_for_help",
            "state_changed", "alerted", "target_acquired"])
        call = evs[4]
        self.assertEqual(call["behavior_id"], "c1")
        self.assertEqual(call["payload"], {"caller_id": "c1", "target_id": "player",
                                           "radius": 150.0, "helpers": ["a1"]})
        self.assertEqual([e["behavior_id"] for e in evs[5:]], ["a1", "a1", "a1"])
        self.assertEqual(evs[5]["payload"], {"from": "idle", "to": "chase",
                                             "reason": "called_for_help", "caller_id": "c1"})
        self.assertEqual(evs[6]["payload"]["will_engage"], True)
        self.assertEqual(evs[7]["payload"]["reason"], "called_for_help")
        a1 = s.get_view("a1")
        self.assertEqual((a1["state"], a1["target_id"], a1["last_decision"]["mode"]),
                         ("chase", "player", "chase"))
        self.assertEqual(a1["last_decision"]["target_id"], "player")
        self.assertEqual(s.get_view("a2")["state"], "idle")
        self.assertEqual(s.get_view("a3")["state"], "idle")
        self.assertEqual(s.get_view("a4")["state"], "dead")
        self.assertGreater(s.get_view("a1")["revision"], 0)
        # 同一目标不重复呼叫
        s.drain_events()
        s.set_position("c1", {"x": 0, "y": 0})
        s.tick("c1", 0.1, [{"id": "player", "x": 60, "y": 0}])
        ev2 = s.drain_events()
        self.assertNotIn("call_for_help", [e["type"] for e in ev2])

    def test_59_social_aggro_on_damaged_force_target_reset(self):
        s = gm.create_enemy_behavior_system()
        self.assertTrue(s.register_profile(prof(id="caller", alert_delay=0.0,
                                                social_aggro={"enabled": True, "radius": 200.0}))["ok"])
        self.assertTrue(s.register_profile(prof(id="ally", alert_delay=0.0))["ok"])
        spawn(s, "c1", {"x": 0, "y": 0})
        spawn(s, "a1", {"x": 30, "y": 0}, profile_id="ally")
        s.drain_events()
        r = s.on_damaged("c1", {"id": "hero", "x": 20, "y": 0})
        self.assertTrue(r["provoked"])
        evs = s.drain_events()
        self.assertEqual([e["type"] for e in evs], [
            "state_changed", "provoked", "target_acquired", "call_for_help",
            "state_changed", "alerted", "target_acquired"])
        call = evs[3]
        self.assertEqual(call["payload"]["helpers"], ["a1"])
        self.assertEqual(call["payload"]["target_id"], "hero")
        self.assertEqual(s.get_view("a1")["target_id"], "hero")
        # 同一目标 tick 不重复呼叫
        s.tick("c1", 0.1, [{"id": "hero", "x": 20, "y": 0}])
        self.assertNotIn("call_for_help", [e["type"] for e in s.drain_events()])
        # force_target 新目标 → 重新呼叫，同伴改追新目标
        s.force_target("c1", {"id": "boss", "x": 20, "y": 0})
        evs = s.drain_events()
        types = [e["type"] for e in evs]
        self.assertIn("call_for_help", types)
        call = [e for e in evs if e["type"] == "call_for_help"][0]
        self.assertEqual(call["payload"]["helpers"], ["a1"])
        self.assertEqual(call["payload"]["target_id"], "boss")
        self.assertEqual(s.get_view("a1")["target_id"], "boss")
        # 清理目标后再次挑衅可重新呼叫
        s.clear_target("c1", "manual")
        self.assertEqual(s.get_view("c1")["state"], "return")
        s.drain_events()
        s.on_damaged("c1", {"id": "hero", "x": 20, "y": 0})
        self.assertIn("call_for_help", [e["type"] for e in s.drain_events()])
        # 无帮派(team=None)不呼叫任何同伴，但仍发 call_for_help(helpers=[])
        s2 = sys_with(prof(id="lone", team=None, social_aggro={"enabled": True, "radius": 200.0},
                           alert_delay=0.0))
        spawn(s2, "c1", {"x": 0, "y": 0})
        s2.tick("c1", 0.1, [{"id": "player", "x": 20, "y": 0}])
        call2 = [e for e in s2.drain_events() if e["type"] == "call_for_help"]
        self.assertEqual(len(call2), 1)
        self.assertEqual(call2[0]["payload"]["helpers"], [])

    def test_60_p1_default_profiles_and_demo_contract(self):
        ps = gm.create_default_profiles()
        self.assertEqual(len(ps), 4)
        for p in ps:
            self.assertEqual(p["perception"]["shape"], "circle")
            self.assertFalse(p["threat_table"]["enabled"])
            self.assertFalse(p["social_aggro"]["enabled"])
        d = gm.demo_run()
        self.assertEqual(d["cases"]["p1_fov"]["outside"], ["idle", "idle"])
        self.assertEqual(d["cases"]["p1_fov"]["inside"], ["chase", "chase_target", "player"])
        self.assertEqual(d["cases"]["p1_threat"]["target"], "B")
        self.assertEqual(d["cases"]["p1_threat"]["switch_reason"], "threat")
        self.assertEqual(d["cases"]["p1_social"]["helpers"], ["a1"])
        self.assertEqual(d["cases"]["p1_social"]["ally"], ["chase", "player"])
        self.assertEqual((d["cases"]["p1_social"]["far"], d["cases"]["p1_social"]["other_team"]),
                         ("idle", "idle"))
        self.assertEqual(gm.VERSION, "0.3.0")

    # ---------------- v0.3.0 完整 P1 ----------------
    def test_61_hearing_formula_stealth_and_target_validation(self):
        p = prof(alert_radius=80.0, chase_radius=300.0,
                 perception={"shape": "cone", "fov_degrees": 30.0, "requires_los": True,
                             "hearing_radius": 150.0})
        s = sys_with(p)
        s.set_los_provider(lambda a, b: False)
        spawn(s, "m1", {"x": 0.0, "y": 0.0}, facing={"x": -1.0, "y": 0.0})
        self.assertEqual(s.tick("m1", 0.1, [{"id": "q", "x": 120.0, "y": 0.0, "noise_level": 0.0}])["mode"], "idle")
        self.assertEqual(s.tick("m1", 0.1, [{"id": "ally", "x": 120.0, "y": 0.0, "noise_level": 1.0,
                                             "team": "monster"}])["mode"], "idle")
        self.assertEqual(s.tick("m1", 0.1, [{"id": "dead", "x": 120.0, "y": 0.0, "noise_level": 1.0,
                                             "alive": False}])["mode"], "idle")
        self.assertEqual(s.tick("m1", 0.1, [{"id": "far", "x": 200.0, "y": 0.0, "noise_level": 1.0}])["mode"], "idle")
        # 潜行削减：1/(1+5)=0.166 → 有效 25，120 听不到
        self.assertEqual(s.tick("m1", 0.1, [{"id": "sneak", "x": 120.0, "y": 0.0, "noise_level": 1.0,
                                             "stealth": 5.0}])["mode"], "idle")
        d = s.tick("m1", 0.1, [{"id": "loud", "x": 120.0, "y": 0.0, "noise_level": 1.0}])
        self.assertEqual((d["mode"], d["reason"], d["move_goal"]),
                         ("investigate", "investigate_move", {"x": 120.0, "y": 0.0}))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["noise_heard", "state_changed"])
        self.assertEqual(ev[0]["payload"], {
            "target_id": "loud", "position": {"x": 120.0, "y": 0.0}, "distance": 120.0,
            "noise_level": 1.0, "stealth": 0.0, "effective_range": 150.0})
        # 噪音放大：noise 2 → 有效 300，200 可达
        s2 = sys_with(prof(alert_radius=80.0, perception={"shape": "circle", "hearing_radius": 150.0}))
        spawn(s2, "m1")
        self.assertEqual(s2.tick("m1", 0.1, [{"id": "gun", "x": 200.0, "y": 0.0, "noise_level": 2.0}])["mode"],
                         "investigate")
        # 目标字段校验
        for field, raw in [
            ("target.stealth", {"id": "x", "x": 1, "y": 0, "stealth": -1}),
            ("target.noise_level", {"id": "x", "x": 1, "y": 0, "noise_level": -0.1}),
            ("target.tags", {"id": "x", "x": 1, "y": 0, "tags": [1]}),
            ("target.hp", {"id": "x", "x": 1, "y": 0, "hp": -1}),
            ("target.priority", {"id": "x", "x": 1, "y": 0, "priority": "high"}),
        ]:
            r = s2.tick("m1", 0.1, [raw])
            self.assertEqual((r["error"], r["field"]), ("invalid_target", field))
        ok_t = s2.tick("m1", 0.1, [{"id": "x", "x": 1, "y": 0, "stealth": 0.5, "noise_level": 0.0,
                                     "tags": ["a"], "priority": 3, "hp": 10}])
        self.assertEqual(ok_t["error"] if "error" in ok_t else None, None)
        for bad in [-1, "x", True]:
            r = s2.register_profile(prof(id="bad", perception={"hearing_radius": bad}))
            self.assertEqual((r["error"], r["field"]),
                             ("invalid_profile", "perception.hearing_radius"))

    def test_62_investigate_search_return_and_passive_hearing(self):
        p = prof(alert_radius=80.0, chase_radius=300.0,
                 perception={"shape": "circle", "hearing_radius": 150.0},
                 search={"enabled": True, "duration": 1.0})
        s = sys_with(p)
        spawn(s, "m1")
        d1 = s.tick("m1", 0.1, [{"id": "r", "x": 120.0, "y": 0.0, "noise_level": 1.0}])
        self.assertEqual((d1["mode"], d1["reason"]), ("investigate", "investigate_move"))
        s.drain_events()
        # 原地重复听到同一声源不重复发事件，继续 investigate
        d2 = s.tick("m1", 0.1, [{"id": "r", "x": 120.0, "y": 0.0, "noise_level": 1.0}])
        self.assertEqual((d2["mode"], s.drain_events()), ("investigate", []))
        s.set_position("m1", {"x": 120.0, "y": 0.0})
        d3 = s.tick("m1", 0.1, [])
        ev = s.drain_events()
        self.assertEqual((d3["mode"], d3["reason"], d3["move_goal"]), ("search", "searching", None))
        self.assertEqual([e["type"] for e in ev], ["state_changed", "search_started"])
        self.assertEqual(ev[0]["payload"], {"from": "investigate", "to": "search", "reason": "search_arrived"})
        self.assertEqual(ev[1]["payload"], {"position": {"x": 120.0, "y": 0.0}, "duration": 1.0})
        self.assertEqual(s.get_view("m1")["timers"]["search_remaining"], 1.0)
        d4 = s.tick("m1", 0.4, [])
        self.assertEqual(s.get_view("m1")["timers"]["search_remaining"], 0.6)
        self.assertEqual((d4["mode"], d4["reason"]), ("search", "searching"))
        d5 = s.tick("m1", 0.6, [])
        ev = s.drain_events()
        self.assertEqual((d5["mode"], d5["reason"], s.get_view("m1")["state"]),
                         ("return", "return_home", "return"))
        self.assertEqual([e["type"] for e in ev], ["search_finished", "state_changed", "return_started"])
        self.assertEqual(ev[0]["payload"], {"position": {"x": 120.0, "y": 0.0}, "reason": "search_timeout"})
        # 被动怪也会响应噪音（先调查后回原位）
        s2 = sys_with(prof(initiative="passive", alert_radius=80.0, chase_radius=300.0,
                           perception={"shape": "circle", "hearing_radius": 150.0},
                           search={"enabled": True, "duration": 0.5}))
        spawn(s2, "m1")
        d = s2.tick("m1", 0.1, [{"id": "r", "x": 100.0, "y": 0.0, "noise_level": 1.0}])
        self.assertEqual((d["mode"], s2.get_view("m1")["state"]), ("investigate", "investigate"))
        # 已在声源处：直接 search 且 search_remaining 重置
        s2.set_position("m1", {"x": 100.0, "y": 0.0})
        s2.tick("m1", 0.1, [])
        self.assertEqual(s2.get_view("m1")["state"], "search")
        self.assertEqual(s2.get_view("m1")["timers"]["search_remaining"], 0.5)

    def test_63_chase_loss_search_last_known_toggle(self):
        p = prof(alert_radius=50.0, chase_radius=300.0, forget_delay=0.5,
                 search={"enabled": True, "duration": 1.0})
        s = sys_with(p)
        spawn(s, "m1")
        s.force_target("m1", {"id": "hero", "x": 40.0, "y": 0.0})
        s.drain_events()
        d = s.tick("m1", 0.5, [])
        ev = s.drain_events()
        self.assertEqual((d["mode"], d["reason"], d["move_goal"]),
                         ("investigate", "investigate_move", {"x": 40.0, "y": 0.0}))
        self.assertEqual([e["type"] for e in ev], ["target_lost", "state_changed"])
        self.assertEqual(ev[1]["payload"],
                         {"from": "chase", "to": "investigate", "reason": "search_last_known"})
        self.assertEqual(s.get_view("m1")["last_known_position"], {"x": 40.0, "y": 0.0})
        s.set_position("m1", {"x": 40.0, "y": 0.0})
        d2 = s.tick("m1", 0.1, [])
        self.assertEqual((d2["mode"], s.get_view("m1")["state"]), ("search", "search"))
        # 关闭 search：仍按 P0 直接 return 且清空 last_known_position
        s2 = sys_with(prof(alert_radius=50.0, chase_radius=300.0, forget_delay=0.5,
                           search={"enabled": False, "duration": 1.0}))
        spawn(s2, "m1")
        s2.force_target("m1", {"id": "hero", "x": 40.0, "y": 0.0})
        s2.drain_events()
        d = s2.tick("m1", 0.5, [])
        self.assertEqual((d["mode"], s2.get_view("m1")["state"], s2.get_view("m1")["last_known_position"]),
                         ("return", "return", None))
        self.assertEqual([e["type"] for e in s2.drain_events()],
                         ["target_lost", "state_changed", "return_started"])
        # 开启 search 但脱战（leash）/目标死亡：仍直接 return
        s3 = sys_with(prof(alert_radius=40.0, chase_radius=500.0, leash_radius=50.0,
                           forget_delay=10.0, search={"enabled": True, "duration": 1.0}))
        spawn(s3, "m1")
        s3.force_target("m1", {"id": "hero", "x": 10.0, "y": 0.0})
        s3.set_position("m1", {"x": 60.0, "y": 0.0})
        s3.drain_events()
        d = s3.tick("m1", 0.1, [{"id": "hero", "x": 10.0, "y": 0.0}])
        self.assertEqual((d["mode"], s3.get_view("m1")["last_known_position"]), ("return", None))
        self.assertEqual([e["type"] for e in s3.drain_events()],
                         ["leash_exceeded", "target_lost", "state_changed", "return_started"])
        s4 = sys_with(prof(alert_radius=50.0, chase_radius=300.0, forget_delay=0.0,
                           search={"enabled": True, "duration": 1.0}))
        spawn(s4, "m1")
        s4.force_target("m1", {"id": "hero", "x": 40.0, "y": 0.0})
        s4.drain_events()
        d = s4.tick("m1", 0.1, [{"id": "hero", "x": 40.0, "y": 0.0, "alive": False}])
        self.assertEqual((d["mode"], s4.get_view("m1")["state"]), ("return", "return"))

    def test_64_search_sees_target_or_hears_again(self):
        p = prof(alert_radius=80.0, chase_radius=300.0, perception={"shape": "circle", "hearing_radius": 150.0},
                 search={"enabled": True, "duration": 2.0})
        s = sys_with(p)
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "r", "x": 100.0, "y": 0.0, "noise_level": 1.0}])
        s.set_position("m1", {"x": 100.0, "y": 0.0})
        s.tick("m1", 0.1, [])
        s.drain_events()
        # 张望中看到目标 → 主动怪警戒并锁定追击
        d = s.tick("m1", 0.1, [{"id": "r", "x": 130.0, "y": 0.0}])
        self.assertEqual((d["mode"], d["target_id"]), ("chase", "r"))
        self.assertEqual([e["type"] for e in s.drain_events()],
                         ["state_changed", "alerted", "state_changed", "target_acquired"])
        # 张望中听到新位置噪音 → 回 investigate
        s2 = sys_with(prof(alert_radius=80.0, chase_radius=300.0,
                           perception={"shape": "circle", "requires_los": True, "hearing_radius": 150.0},
                           search={"enabled": True, "duration": 2.0}))
        s2.set_los_provider(lambda a, b: False)
        spawn(s2, "m1")
        s2.tick("m1", 0.1, [{"id": "r", "x": 50.0, "y": 0.0, "noise_level": 1.0}])
        s2.set_position("m1", {"x": 50.0, "y": 0.0})
        s2.tick("m1", 0.1, [])
        s2.drain_events()
        d = s2.tick("m1", 0.1, [{"id": "r", "x": 120.0, "y": 0.0, "noise_level": 1.0}])
        ev = s2.drain_events()
        self.assertEqual((d["mode"], d["move_goal"]), ("investigate", {"x": 120.0, "y": 0.0}))
        self.assertEqual([e["type"] for e in ev], ["noise_heard", "state_changed"])
        self.assertEqual(ev[1]["payload"], {"from": "search", "to": "investigate", "reason": "heard"})
        # 被动怪张望中看到目标但 alert_delay=0：只 notified 不打断 search
        s3 = sys_with(prof(initiative="passive", alert_radius=80.0, chase_radius=300.0,
                           perception={"shape": "circle", "requires_los": True, "hearing_radius": 150.0},
                           search={"enabled": True, "duration": 2.0}))
        s3.set_los_provider(lambda a, b: False)
        spawn(s3, "m1")
        s3.tick("m1", 0.1, [{"id": "r", "x": 50.0, "y": 0.0, "noise_level": 1.0}])
        s3.set_position("m1", {"x": 50.0, "y": 0.0})
        s3.tick("m1", 0.1, [])
        s3.drain_events()
        s3.set_los_provider(lambda a, b: True)
        d = s3.tick("m1", 0.1, [{"id": "r", "x": 60.0, "y": 0.0}])
        self.assertEqual((d["mode"], s3.get_view("m1")["state"]), ("search", "search"))
        self.assertEqual([e["type"] for e in s3.drain_events()], ["alerted"])

    def test_65_target_selector_modes_override_and_validation(self):
        s = gm.create_enemy_behavior_system()
        self.assertTrue(s.register_profile(prof(id="tag", target_selector={
            "mode": "tag_priority", "tag_order": ["healer", "dps"]}))["ok"])
        self.assertTrue(s.register_profile(prof(id="th", threat_table={"enabled": True},
                                               target_selector="highest_threat"))["ok"])
        spawn(s, "m1")
        targets = [
            {"id": "tank", "x": 10.0, "y": 0.0, "tags": ["tank"]},
            {"id": "dps", "x": 30.0, "y": 0.0, "tags": ["dps"]},
            {"id": "healer_far", "x": 80.0, "y": 0.0, "tags": ["healer"]},
            {"id": "healer_near", "x": 60.0, "y": 0.0, "tags": ["healer"], "priority": 5},
        ]
        self.assertEqual(s.tick("m1", 0.1, targets)["target_id"], "healer_near")
        self.assertEqual(s.get_view("m1")["target_selector"],
                         {"mode": "tag_priority", "tag_order": ["healer", "dps"]})
        # 运行时切换 lowest_hp；无 hp 的排最后
        r = s.set_target_selector("m1", {"mode": "lowest_hp"})
        self.assertEqual((r["ok"], r["override"], r["selector"]),
                         (True, True, {"mode": "lowest_hp", "tag_order": []}))
        spawn(s, "m2", {"x": 300.0, "y": 0.0}, profile_id="tag")
        s.set_target_selector("m2", "lowest_hp")
        hp_targets = [
            {"id": "no_hp", "x": 305.0, "y": 0.0},
            {"id": "hp80", "x": 310.0, "y": 0.0, "hp": 80.0},
            {"id": "hp20", "x": 350.0, "y": 0.0, "hp": 20.0},
        ]
        self.assertEqual(s.tick("m2", 0.1, hp_targets)["target_id"], "hp20")
        self.assertEqual(s.get_view("m2")["target_selector"], {"mode": "lowest_hp", "tag_order": []})
        # 清除 override 回落到档案默认
        r = s.set_target_selector("m2", None)
        self.assertEqual((r["override"], r["selector"]["mode"]), (False, "tag_priority"))
        # highest_threat：只在可见候选中按仇恨表排序
        s2 = sys_with(prof(alert_radius=200.0, chase_radius=300.0, threat_table={"enabled": True},
                           target_selector={"mode": "highest_threat"}))
        spawn(s2, "m1")
        s2.add_threat("m1", "low", 1.0)
        s2.add_threat("m1", "high", 5.0)
        d = s2.tick("m1", 0.1, [{"id": "low", "x": 10.0, "y": 0.0}, {"id": "high", "x": 50.0, "y": 0.0}])
        self.assertEqual(d["target_id"], "high")
        # 校验
        r = s.set_target_selector("m1", {"mode": "tag_priority", "tag_order": []})
        self.assertEqual((r["error"], r["field"]), ("invalid_selector", "selector.tag_order"))
        self.assertEqual(s.set_target_selector("m1", "bogus")["field"], "selector.mode")
        self.assertEqual(s.set_target_selector("nope", "nearest")["error"], "unknown_behavior")
        s.mark_dead("m1")
        self.assertEqual(s.set_target_selector("m1", "nearest")["error"], "behavior_dead")
        r = s.register_profile(prof(id="bad", target_selector={"mode": "x"}))
        self.assertEqual((r["error"], r["field"]), ("invalid_profile", "target_selector.mode"))

    def test_66_patrol_waypoint_reached_event(self):
        p = prof(initiative="passive", alert_radius=10.0, patrol={
            "mode": "route", "loop": "loop", "wait_seconds": 0.0,
            "route": [{"x": 20.0, "y": 0.0}, {"x": 40.0, "y": 0.0}]})
        s = sys_with(p)
        spawn(s, "m1")
        s.set_position("m1", {"x": 20.0, "y": 0.0})
        d = s.tick("m1", 0.1, [])
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["patrol_waypoint_reached"])
        self.assertEqual(ev[0]["payload"], {"index": 0, "goal": {"x": 20.0, "y": 0.0},
                                            "mode": "route", "wait_seconds": 0.0})
        self.assertEqual(d["move_goal"], {"x": 40.0, "y": 0.0})
        # 同一路点不重复发
        s.tick("m1", 0.1, [])
        self.assertEqual(s.drain_events(), [])
        # dt=0 到点也只发一次
        s.set_position("m1", {"x": 40.0, "y": 0.0})
        ev = []
        s.tick("m1", 0.0, [])
        ev += s.drain_events()
        s.tick("m1", 0.0, [])
        ev += s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["patrol_waypoint_reached"])
        self.assertEqual(ev[0]["payload"]["index"], 1)
        # route 等待期间不重复发；等待结束才推进
        p2 = prof(initiative="passive", alert_radius=10.0, patrol={
            "mode": "route", "loop": "pingpong", "wait_seconds": 1.0,
            "route": [{"x": 20.0, "y": 0.0}, {"x": 40.0, "y": 0.0}]})
        s2 = sys_with(p2)
        spawn(s2, "m1", {"x": 20.0, "y": 0.0})
        s2.tick("m1", 0.2, [])
        self.assertEqual([e["type"] for e in s2.drain_events()], ["patrol_waypoint_reached"])
        s2.tick("m1", 0.3, [])
        self.assertEqual(s2.drain_events(), [])
        d3 = s2.tick("m1", 1.0, [])
        self.assertEqual(d3["reason"], "patrol_move")
        self.assertEqual(s2.get_view("m1")["patrol_progress"]["goal"], {"x": 40.0, "y": 0.0})
        # radius 模式往返各发一次
        s3 = sys_with(prof(initiative="passive", alert_radius=10.0, patrol={
            "mode": "radius", "radius": 30.0, "wait_seconds": 0.0}))
        spawn(s3, "m1")
        s3.set_position("m1", {"x": 30.0, "y": 0.0})
        d4 = s3.tick("m1", 0.1, [])
        self.assertEqual([e["type"] for e in s3.drain_events()], ["patrol_waypoint_reached"])
        self.assertEqual(d4["move_goal"], {"x": -30.0, "y": 0.0})

    def test_67_set_profile_boss_phase_and_phase_tag(self):
        s = gm.create_enemy_behavior_system()
        self.assertTrue(s.register_profile(prof(id="b1", alert_radius=100.0, chase_radius=300.0,
                                               phase_tag="phase1"))["ok"])
        self.assertTrue(s.register_profile(prof(id="b2", alert_radius=220.0, chase_radius=400.0,
                                               phase_tag="phase2",
                                               patrol={"mode": "radius", "radius": 20.0}))["ok"])
        spawn(s, "boss", profile_id="b1")
        s.tick("boss", 0.1, [{"id": "hero", "x": 50.0, "y": 0.0}])
        self.assertEqual(s.get_view("boss")["phase_tag"], "phase1")
        s.drain_events()
        r = s.set_profile("boss", "b2")
        self.assertTrue(r["ok"])
        self.assertEqual((r["profile_id"], r["phase_tag"], r["state"]),
                         ("b2", "phase2", "patrol"))
        ev = s.drain_events()
        self.assertEqual([e["type"] for e in ev], ["profile_switched", "state_changed"])
        self.assertEqual(ev[0]["payload"], {
            "from_profile_id": "b1", "to_profile_id": "b2", "phase_tag": "phase2",
            "from_state": "chase", "to_state": "patrol"})
        self.assertEqual(ev[1]["payload"],
                         {"from": "chase", "to": "patrol", "reason": "profile_switched"})
        v = s.get_view("boss")
        self.assertEqual((v["profile_id"], v["phase_tag"], v["state"], v["target_id"]),
                         ("b2", "phase2", "patrol", None))
        self.assertEqual((v["patrol_progress"]["mode"], v["patrol_progress"]["goal"]),
                         ("radius", {"x": 20.0, "y": 0.0}))
        # 显式 phase_tag 覆盖
        r = s.set_profile("boss", "b1", {"phase_tag": "enraged"})
        self.assertEqual((r["phase_tag"], s.get_view("boss")["phase_tag"], r["state"]),
                         ("enraged", "enraged", "idle"))
        self.assertEqual([e["type"] for e in s.drain_events()], ["profile_switched", "state_changed"])
        # 同状态切换只发 profile_switched
        r2 = s.set_profile("boss", "b1", {"phase_tag": "enraged2"})
        self.assertEqual(r2["phase_tag"], "enraged2")
        self.assertEqual([e["type"] for e in s.drain_events()], ["profile_switched"])
        # 错误路径
        self.assertEqual(s.set_profile("boss", "nope")["error"], "unknown_profile")
        self.assertEqual(s.set_profile("nope", "b2")["error"], "unknown_behavior")
        self.assertEqual(s.set_profile("boss", "b2", {"phase_tag": 1})["error"], "invalid_phase_tag")
        self.assertEqual(s.set_profile("boss", "b2", {"x": 1})["field"], "options.x")
        self.assertEqual(s.set_profile("boss", "b2", "x")["error"], "invalid_profile")
        s.mark_dead("boss")
        self.assertEqual(s.set_profile("boss", "b2")["error"], "behavior_dead")

    def test_68_snapshot_export_import_roundtrip_and_partial(self):
        p = prof(initiative="passive", alert_radius=120.0, chase_radius=220.0, alert_delay=0.2,
                 forget_delay=0.5, team="monster",
                 patrol={"mode": "radius", "radius": 30.0, "wait_seconds": 0.5},
                 perception={"shape": "circle", "hearing_radius": 90.0},
                 threat_table={"enabled": True},
                 search={"enabled": True, "duration": 1.5},
                 target_selector={"mode": "lowest_hp"},
                 phase_tag="p1")
        s = sys_with(p)
        spawn(s, "m1")
        s.tick("m1", 0.1, [{"id": "hero", "x": 40.0, "y": 0.0, "hp": 10.0}])
        s.add_threat("m1", "hero", 2.5)
        s.set_target_selector("m1", {"mode": "tag_priority", "tag_order": ["healer"]})
        s.force_target("m1", {"id": "hero", "x": 40.0, "y": 0.0})
        snap = s.export_snapshot()
        self.assertEqual(snap["schema"], gm.SNAPSHOT_SCHEMA)
        self.assertEqual(snap["version"], "0.3.0")
        self.assertEqual(len(snap["profiles"]), 1)
        self.assertEqual(len(snap["behaviors"]), 1)
        b = snap["behaviors"][0]
        self.assertEqual(b["threat_table"], {"hero": 3.5})
        self.assertEqual(b["selector_override"], {"mode": "tag_priority", "tag_order": ["healer"]})
        self.assertEqual((b["state"], b["phase_tag"], b["search_remaining"]), ("chase", None, 0.0))
        # 导出是深拷贝
        snap["behaviors"][0]["position"]["x"] = 999.0
        self.assertEqual(s.get_view("m1")["position"], {"x": 0.0, "y": 0.0})
        snap = s.export_snapshot("m1")
        self.assertEqual(len(snap["behaviors"]), 1)
        self.assertEqual(s.export_snapshot("nope")["error"], "unknown_behavior")
        # 导入到新核心：视图一致，后续 tick 决策一致
        s2 = gm.create_enemy_behavior_system()
        s2.set_los_provider(lambda a, b: True)
        imp = s2.import_snapshot(snap)
        self.assertEqual(imp, {"ok": True, "profile_count": 1, "behavior_count": 1,
                               "revision": snap["revision"]})
        self.assertEqual(s2.get_view("m1"), s.get_view("m1"))
        self.assertIsNotNone(s2._los_provider)
        d1 = s.tick("m1", 0.1, [{"id": "hero", "x": 45.0, "y": 0.0, "hp": 10.0}])
        d2 = s2.tick("m1", 0.1, [{"id": "hero", "x": 45.0, "y": 0.0, "hp": 10.0}])
        self.assertEqual(d1, d2)
        # 导入覆盖旧内容、清空事件
        s2.drain_events()
        self.assertTrue(s2.import_snapshot(snap)["ok"])
        self.assertEqual((s2.get_summary()["behavior_count"], s2.drain_events()), (1, []))
        # 多行为按顺序导入
        s.create_behavior({"id": "m2", "profile_id": "p1", "home": {"x": 50, "y": 50}})
        snap_all = s.export_snapshot()
        s3 = gm.create_enemy_behavior_system()
        self.assertEqual(s3.import_snapshot(snap_all)["behavior_count"], 2)
        self.assertEqual([v["id"] for v in s3.list_views()], ["m1", "m2"])

    def test_69_snapshot_validation_errors(self):
        p = prof()
        s = sys_with(p)
        spawn(s, "m1")
        good = s.export_snapshot()
        s2 = gm.create_enemy_behavior_system()
        self.assertTrue(s2.import_snapshot(good)["ok"])
        cases = [
            ("snapshot", "x", None),
            ("schema", dict(good, schema="bad"), None),
            ("zzz", dict(good, zzz=1), None),
            ("profiles", dict(good, profiles={}), None),
            ("behaviors", dict(good, behaviors="x"), None),
            ("revision", dict(good, revision=-1), None),
        ]
        for field, snap, _ in cases:
            r = s2.import_snapshot(snap)
            self.assertEqual((r["error"], r["field"]), ("invalid_snapshot", field))
        # 行为字段级校验
        def mutated(fn):
            sn = copy.deepcopy(good)
            fn(sn)
            return sn
        bad_cases = [
            ("behaviors[0].zzz", lambda sn: sn["behaviors"][0].__setitem__("zzz", 1)),
            ("behaviors[0].state", lambda sn: sn["behaviors"][0].__setitem__("state", "fly")),
            ("behaviors[0].profile_id", lambda sn: sn["behaviors"][0].__setitem__("profile_id", "nope")),
            ("behaviors[0].alert_remaining", lambda sn: sn["behaviors"][0].__setitem__("alert_remaining", -1)),
            ("behaviors[0].patrol_dir", lambda sn: sn["behaviors"][0].__setitem__("patrol_dir", 2)),
            ("behaviors[0].patrol_reached", lambda sn: sn["behaviors"][0].__setitem__("patrol_reached", 1)),
            ("behaviors[0].selector_override.mode", lambda sn: sn["behaviors"][0].__setitem__(
                "selector_override", {"mode": "bad"})),
            ("behaviors[0].threat_table.a", lambda sn: sn["behaviors"][0].__setitem__(
                "threat_table", {"a": -1})),
        ]
        for field, fn in bad_cases:
            r = s2.import_snapshot(mutated(fn))
            self.assertEqual((r["error"], r.get("field")), ("invalid_snapshot", field))
        # 缺字段
        sn = copy.deepcopy(good)
        del sn["behaviors"][0]["search_remaining"]
        r = s2.import_snapshot(sn)
        self.assertEqual((r["error"], r["field"]), ("invalid_snapshot", "behaviors[0].search_remaining"))
        # 重复 profile / behavior
        sn = copy.deepcopy(good)
        sn["profiles"].append(copy.deepcopy(sn["profiles"][0]))
        self.assertEqual(s2.import_snapshot(sn)["field"], "profiles[1].id")
        sn = copy.deepcopy(good)
        sn["behaviors"].append(copy.deepcopy(sn["behaviors"][0]))
        self.assertEqual(s2.import_snapshot(sn)["field"], "behaviors[1].id")
        # 失败导入不破坏现有运行态
        self.assertEqual(s2.get_summary()["behavior_count"], 1)
        self.assertTrue(s2.tick("m1", 0.1, [])["mode"])

    def test_70_path_provider_slot_and_reset(self):
        p = prof(alert_radius=200.0, chase_radius=300.0)
        s = sys_with(p)
        spawn(s, "m1")
        self.assertEqual(s.set_path_provider("x")["error"], "invalid_path_provider")
        self.assertEqual(s.set_path_provider("x")["field"], "provider")
        rec = []

        def provider(a, b):
            rec.append((a, b))
            return [a, {"x": (a["x"] + b["x"]) / 2.0, "y": a["y"] + 5.0}, b]

        self.assertEqual(s.set_path_provider(provider), {"ok": True, "has_provider": True})
        d = s.tick("m1", 0.1, [{"id": "hero", "x": 60.0, "y": 0.0}])
        self.assertEqual(d["move_goal"], {"x": 60.0, "y": 0.0})
        self.assertEqual(d["path"], [{"x": 0.0, "y": 0.0}, {"x": 30.0, "y": 5.0}, {"x": 60.0, "y": 0.0}])
        self.assertEqual(rec[-1], ({"x": 0.0, "y": 0.0}, {"x": 60.0, "y": 0.0}))
        # 无移动目标的决策 path=None
        d2 = s.tick("m1", 0.0, [{"id": "hero", "x": 10.0, "y": 0.0}])
        self.assertIsNone(d2["path"])
        # 异常返回空路径，不抛错
        s.set_path_provider(lambda a, b: (_ for _ in ()).throw(RuntimeError("boom")))
        d3 = s.tick("m1", 0.1, [{"id": "hero", "x": 60.0, "y": 0.0}])
        self.assertEqual(d3["path"], [])
        # 非列表/脏点过滤
        s.set_path_provider(lambda a, b: None)
        self.assertEqual(s.tick("m1", 0.1, [{"id": "hero", "x": 60.0, "y": 0.0}])["path"], [])
        s.set_path_provider(lambda a, b: [{"x": 1, "y": 2}, "bad", {"x": "x", "y": 3}, {"x": 4, "y": 5}])
        self.assertEqual(s.tick("m1", 0.1, [{"id": "hero", "x": 60.0, "y": 0.0}])["path"],
                         [{"x": 1.0, "y": 2.0}, {"x": 4.0, "y": 5.0}])
        # 关闭后恢复 None
        self.assertEqual(s.set_path_provider(None), {"ok": True, "has_provider": False})
        self.assertIsNone(s.tick("m1", 0.1, [{"id": "hero", "x": 60.0, "y": 0.0}])["path"])
        # reset 清 provider；reset_runtime 不清
        s.set_path_provider(provider)
        s.reset_runtime()
        self.assertIsNotNone(s._path_provider)
        s.reset()
        self.assertIsNone(s._path_provider)
        self.assertIsNone(s._los_provider)

    def test_71_full_p1_constants_and_demo_contract(self):
        self.assertEqual(gm.STATES, ["idle", "alert", "patrol", "investigate", "search", "chase", "return", "dead"])
        self.assertEqual(len(gm.EVENT_TYPES), 15)
        self.assertEqual(len(set(gm.EVENT_TYPES)), 15)
        for et in ["noise_heard", "search_started", "search_finished",
                   "patrol_waypoint_reached", "profile_switched"]:
            self.assertIn(et, gm.EVENT_TYPES)
        self.assertEqual(len(gm.FAIL_REASONS), 21)
        for fr in ["invalid_selector", "invalid_snapshot", "invalid_phase_tag", "invalid_path_provider"]:
            self.assertIn(fr, gm.FAIL_REASONS)
        self.assertEqual(gm.TARGET_SELECTOR_MODES, ["nearest", "lowest_hp", "highest_threat", "tag_priority"])
        d = gm.demo_run()
        h = d["cases"]["p1_hearing"]
        self.assertEqual(h["quiet"], ["idle", "idle"])
        self.assertEqual(h["stealthy"], ["idle", "idle"])
        self.assertEqual(h["heard"], ["investigate", "investigate_move", {"x": 120.0, "y": 0.0}])
        self.assertEqual(h["noise_events"], ["noise_heard", "state_changed"])
        self.assertEqual(h["arrived"], ["search", "searching", 1.0])
        self.assertEqual(h["arrived_events"], ["state_changed", "search_started"])
        self.assertEqual(h["timeout"], ["return", "return_home", "return"])
        self.assertEqual(h["timeout_events"], ["search_finished", "state_changed", "return_started"])
        self.assertEqual(h["lost_search"]["mode"], "investigate")
        self.assertEqual(h["lost_search"]["events"], ["target_lost", "state_changed"])
        sel = d["cases"]["p1_selector"]
        self.assertEqual((sel["tag"], sel["lowest_hp"], sel["highest_threat"]),
                         ("healer", "far_low", "th_high"))
        self.assertEqual(sel["bad_error"], ["invalid_selector", "selector.tag_order"])
        self.assertEqual(sel["view_selector"], {"mode": "lowest_hp", "tag_order": []})
        boss = d["cases"]["p1_boss"]
        self.assertEqual(boss["before"], ["p1_boss1", "phase1", "chase"])
        self.assertEqual(boss["after"], ["p1_boss2", "phase2_enraged", "idle"])
        self.assertEqual(boss["events"], ["profile_switched", "state_changed"])
        self.assertEqual((boss["switched"], boss["next_target"], boss["bad_profile"], boss["bad_phase"]),
                         ("phase2_enraged", "player", "unknown_profile", "invalid_phase_tag"))
        snap = d["cases"]["p1_snapshot"]
        self.assertEqual((snap["schema"], snap["import_ok"], snap["behavior_count"], snap["view_equal"],
                          snap["next_equal"], snap["bad_error"]),
                         ("gameplug.enemy_behavior_snapshot/1.0", True, 1, True, True, "invalid_snapshot"))
        pat = d["cases"]["p1_patrol"]
        self.assertEqual(pat["events"], ["patrol_waypoint_reached"])
        self.assertEqual(pat["goal"], {"x": 40.0, "y": 0.0})
        self.assertEqual(pat["payload"], {"index": 0, "goal": {"x": 20.0, "y": 0.0},
                                          "mode": "route", "wait_seconds": 0.0})
        path = d["cases"]["p1_path"]
        self.assertEqual(path["path"], [{"x": 0.0, "y": 0.0}, {"x": 30.0, "y": 10.0}, {"x": 60.0, "y": 0.0}])
        self.assertIsNone(path["no_provider"])
        self.assertEqual(path["bad_error"], "invalid_path_provider")


if __name__ == "__main__":
    unittest.main(verbosity=2)