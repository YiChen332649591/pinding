#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM005 敌人角色通用模板 · Python 标准包单元测试（纯标准库）。"""

import copy
import math
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "standard" / "python"))
import main as gm  # noqa: E402


def types_of(events):
    return [e["type"] for e in events]


def events_of(events, event_type):
    return [e for e in events if e["type"] == event_type]


class CatalogTests(unittest.TestCase):
    def test_default_catalog_and_legacy_aliases(self):
        defs = gm.list_enemy_definitions()
        ids = [d["id"] for d in defs]
        self.assertEqual(ids, ["slime", "skeleton", "bat", "training_dummy"])
        for d in defs:
            for key in ("id", "name", "hp", "speed", "ai", "damage",
                        "max_health", "move_speed", "attack", "skills", "loot"):
                self.assertIn(key, d)
            self.assertEqual(d["hp"], d["max_health"])
            self.assertEqual(d["speed"], d["move_speed"])
            self.assertEqual(d["damage"], d["attack"])
            self.assertTrue(d["skills"])

    def test_catalog_returns_deep_copy(self):
        d = gm.get_enemy_definition("slime")
        d["skills"][0]["name"] = "Hacked"
        d2 = gm.get_enemy_definition("slime")
        self.assertNotEqual(d2["skills"][0]["name"], "Hacked")

    def test_normalize_accepts_legacy_fields(self):
        d = gm.normalize_definition({
            "id": "ghost", "name": "幽灵", "hp": 30, "speed": 120, "damage": 7,
            "ai": "chaser", "aggro_range": 150, "attack_range": 35, "attack_cooldown": 0.7,
        })
        self.assertEqual(d["max_health"], 30)
        self.assertEqual(d["move_speed"], 120)
        self.assertEqual(d["attack"], 7)
        self.assertEqual(d["skills"][0]["name"], "Attack")
        self.assertEqual(d["skills"][0]["cooldown"], 0.7)

    def test_normalize_rejects_invalid_definitions(self):
        with self.assertRaises(ValueError):
            gm.normalize_definition({"name": "缺 ID"})
        with self.assertRaises(ValueError):
            gm.normalize_definition({"id": "bad_hp", "max_health": 0})
        with self.assertRaises(ValueError):
            gm.normalize_definition({"id": "bad_ai", "ai": "fly_away"})
        with self.assertRaises(ValueError):
            gm.normalize_definition({
                "id": "dup_skill", "max_health": 10,
                "skills": [{"name": "A"}, {"name": "A"}],
            })
        with self.assertRaises(ValueError):
            gm.normalize_definition({
                "id": "bad_loot", "max_health": 10,
                "loot": [{"item": "x", "min": 3, "max": 1}],
            })

    def test_unknown_definition_raises(self):
        with self.assertRaises(ValueError):
            gm.create_enemy("not_exists")

    def test_custom_catalog_add_and_create(self):
        cat = gm.EnemyCatalog()
        cat.add({"id": "ghost", "name": "幽灵", "hp": 30, "speed": 90, "damage": 5,
                 "aggro_range": 120, "attack_range": 30})
        self.assertTrue(cat.has("ghost"))
        self.assertEqual(cat.ids(), ["ghost"])
        e = gm.create_enemy("ghost", {"id": "g1"}, catalog=cat)
        self.assertEqual(e.id, "g1")
        self.assertEqual(e.max_health, 30)
        # 不污染全局图鉴
        self.assertFalse(gm._GLOBAL_CATALOG.has("ghost"))


class CreateTests(unittest.TestCase):
    def test_create_default_state_and_spawn_event(self):
        e = gm.create_enemy("slime")
        self.assertEqual(e.id, "slime")
        self.assertEqual(e.name, "史莱姆")
        self.assertEqual(e.health, 40)
        self.assertEqual(e.max_health, 40)
        self.assertTrue(e.alive)
        self.assertEqual(e.state, "idle")
        self.assertEqual(e.position, {"x": 0, "y": 0})
        ev = e.drain_events()
        self.assertEqual(types_of(ev), ["spawned"])
        self.assertEqual(ev[0]["payload"]["enemy_id"], "slime")
        self.assertEqual(ev[0]["payload"]["def_id"], "slime")
        self.assertEqual(ev[0]["payload"]["health"], 40)

    def test_create_options(self):
        e = gm.create_enemy("skeleton", {
            "id": "s1", "name": "精英骷髅", "level": 4, "health": 30,
            "position": {"x": 12, "y": -5}, "spawn_position": {"x": 10, "y": -5},
            "seed": 99, "auto_move": False, "facing": "left",
        })
        self.assertEqual(e.id, "s1")
        self.assertEqual(e.name, "精英骷髅")
        self.assertEqual(e.level, 4)
        self.assertEqual(e.health, 30)
        self.assertEqual(e.position, {"x": 12.0, "y": -5.0})
        self.assertEqual(e.spawn_position, {"x": 10.0, "y": -5.0})
        self.assertFalse(e.auto_move)
        self.assertEqual(e.facing, "left")

    def test_health_clamped_and_zero_health_is_dead(self):
        e = gm.create_enemy("slime", {"health": 999})
        self.assertEqual(e.health, 40)
        e2 = gm.create_enemy("slime", {"id": "dead-one", "health": 0})
        self.assertFalse(e2.alive)
        self.assertEqual(e2.state, "dead")

    def test_snapshot_is_deep_copy(self):
        e = gm.create_enemy("slime", {"position": {"x": 3, "y": 4}})
        s = e.snapshot()
        s["position"]["x"] = 999
        s["skills"].clear()
        self.assertEqual(e.position["x"], 3.0)
        self.assertTrue(len(e.get_abilities()) > 0)


class TargetAndAITests(unittest.TestCase):
    def test_target_not_acquired_outside_aggro(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.drain_events()
        e.tick(1.0, {"id": "player", "x": 500, "y": 0, "alive": True})
        self.assertIsNone(e.target_id)
        self.assertEqual(e.state, "idle")
        self.assertEqual(e.position, {"x": 0.0, "y": 0.0})
        ev = e.drain_events()
        self.assertNotIn("target_acquired", types_of(ev))
        self.assertNotIn("enemy_moved", types_of(ev))

    def test_target_acquired_and_chase_moves_toward_target(self):
        e = gm.create_enemy("slime", {"id": "s", "position": {"x": 0, "y": 0}})
        e.drain_events()
        snap = e.tick(1.0, {"id": "player", "x": 100, "y": 0, "alive": True})
        self.assertEqual(e.target_id, "player")
        self.assertEqual(snap["state"], "chase")
        self.assertAlmostEqual(e.position["x"], 80.0, places=5)
        self.assertEqual(e.facing, "right")
        ai = e.get_ai_state()
        self.assertEqual(ai["monster_id"], "slime")
        self.assertEqual(ai["state"], "chase")
        self.assertAlmostEqual(ai["vx"], 80.0, places=5)
        self.assertAlmostEqual(ai["vy"], 0.0, places=5)
        self.assertEqual(ai["intent"]["type"], "move")
        self.assertEqual(ai["intent"]["purpose"], "chase")
        self.assertEqual(ai["intent"]["move_x"], 1.0)
        ev = e.drain_events()
        self.assertIn("target_acquired", types_of(ev))
        self.assertIn("enemy_moved", types_of(ev))
        self.assertIn("state_changed", types_of(ev))

    def test_chase_step_clamped_to_target_distance(self):
        e = gm.create_enemy("bat", {"position": {"x": 0, "y": 0}, "auto_move": True})
        # 蝙蝠速度 150，目标在 190 内且超出 32 攻击距离：tick 2s 不应越过目标
        e.tick(2.0, {"id": "player", "x": 60, "y": 0, "alive": True})
        self.assertAlmostEqual(e.position["x"], 60.0, places=5)
        self.assertEqual(e.state, "chase")  # 本 tick 按 tick 开始距离判定为 chase
        # 下一 tick 距离 0 进入 attack
        e.tick(0.1, {"id": "player", "x": 60, "y": 0, "alive": True})
        self.assertEqual(e.state, "attack")

    def test_attack_in_range_uses_skill_and_sets_cooldown(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.tick(0.1, {"id": "player", "x": 30, "y": 0, "alive": True})
        self.assertEqual(e.state, "attack")
        self.assertEqual(e.position, {"x": 0.0, "y": 0.0})
        ev = e.drain_events()
        attacks = events_of(ev, "enemy_attack")
        self.assertEqual(len(attacks), 1)
        p = attacks[0]["payload"]
        self.assertEqual(p["skill"], "Bite")
        self.assertEqual(p["damage"], 8)  # 6 + 2
        self.assertEqual(p["attack"], 6)
        self.assertEqual(p["damage_bonus"], 2)
        self.assertEqual(p["target_id"], "player")
        self.assertEqual(e.get_available_skills(), [])
        bite = next(s for s in e.get_abilities() if s["name"] == "Bite")
        self.assertFalse(bite["ready"])
        self.assertAlmostEqual(bite["cooldown_remaining"], 1.2, places=5)

    def test_skill_cooldown_blocks_second_attack_until_ready(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        tgt = {"id": "player", "x": 30, "y": 0, "alive": True}
        e.tick(0.1, tgt)
        e.drain_events()
        e.tick(0.5, tgt)
        self.assertEqual(events_of(e.drain_events(), "enemy_attack"), [])
        self.assertEqual(e.get_ai_state()["intent"]["type"], "wait")
        self.assertEqual(e.get_ai_state()["intent"]["reason"], "cooldown")
        e.tick(0.71, tgt)
        self.assertEqual(len(events_of(e.drain_events(), "enemy_attack")), 1)

    def test_second_skill_used_while_first_on_cooldown(self):
        e = gm.create_enemy("skeleton", {"position": {"x": 0, "y": 0}})
        tgt = {"id": "player", "x": 30, "y": 0, "alive": True}
        e.tick(0.1, tgt)  # 先放定义表靠前的 Slash（cd 1.0）
        ev = e.drain_events()
        self.assertEqual(events_of(ev, "enemy_attack")[0]["payload"]["skill"], "Slash")
        avail = [s["name"] for s in e.get_available_skills()]
        self.assertEqual(avail, ["HeavyStrike"])
        e.tick(0.1, tgt)  # Slash 冷却中，改用 HeavyStrike
        ev2 = e.drain_events()
        atk2 = events_of(ev2, "enemy_attack")
        self.assertEqual(len(atk2), 1)
        self.assertEqual(atk2[0]["payload"]["skill"], "HeavyStrike")
        self.assertEqual(atk2[0]["payload"]["damage"], 16)  # 9 + 7

    def test_auto_move_false_returns_intent_only(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}, "auto_move": False})
        e.drain_events()
        snap = e.tick(1.0, {"id": "player", "x": 100, "y": 0, "alive": True})
        self.assertEqual(e.position, {"x": 0.0, "y": 0.0})
        self.assertEqual(snap["state"], "chase")
        ai = e.get_ai_state()
        self.assertEqual(ai["vx"], 0.0)
        self.assertEqual(ai["intent"]["type"], "move")
        self.assertEqual(ai["intent"]["purpose"], "chase")
        self.assertEqual(ai["intent"]["move_x"], 1.0)
        self.assertEqual(ai["intent"]["speed"], 80.0)
        self.assertNotIn("enemy_moved", types_of(e.drain_events()))

    def test_zero_delta_is_noop_and_negative_rejected(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.drain_events()
        e.tick(0, {"id": "player", "x": 10, "y": 0, "alive": True})
        self.assertEqual(e.drain_events(), [])
        self.assertEqual(e.position, {"x": 0.0, "y": 0.0})
        self.assertEqual(e.state, "idle")
        with self.assertRaises(ValueError):
            e.tick(-0.1)

    def test_target_lost_out_of_aggro(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.tick(0.01, {"id": "player", "x": 100, "y": 0, "alive": True})
        self.assertEqual(e.target_id, "player")
        e.drain_events()
        e.tick(0.01, {"id": "player", "x": 300, "y": 0, "alive": True})
        self.assertIsNone(e.target_id)
        ev = e.drain_events()
        lost = events_of(ev, "target_lost")
        self.assertEqual(len(lost), 1)
        self.assertEqual(lost[0]["payload"]["reason"], "out_of_aggro")
        self.assertEqual(e.state, "idle")

    def test_target_lost_when_dead(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.tick(0.01, {"id": "player", "x": 100, "y": 0, "alive": True})
        e.drain_events()
        e.tick(0.01, {"id": "player", "x": 100, "y": 0, "alive": False})
        self.assertIsNone(e.target_id)
        lost = events_of(e.drain_events(), "target_lost")
        self.assertEqual(lost[0]["payload"]["reason"], "target_dead")

    def test_forced_set_target_bypasses_aggro(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.drain_events()
        e.set_target({"id": "boss", "x": 500, "y": 0, "alive": True})
        self.assertEqual(e.target_id, "boss")
        acq = events_of(e.drain_events(), "target_acquired")
        self.assertEqual(acq[0]["payload"]["forced"], True)
        e.tick(1.0)  # 不传 target 时沿用上次记录位置
        self.assertEqual(e.state, "chase")
        self.assertGreater(e.position["x"], 0)

    def test_dummy_ai_stays_idle(self):
        e = gm.create_enemy("training_dummy", {"position": {"x": 0, "y": 0}})
        e.set_target({"id": "player", "x": 10, "y": 0, "alive": True})
        e.drain_events()
        e.tick(1.0)
        self.assertEqual(e.state, "idle")
        self.assertEqual(e.position, {"x": 0.0, "y": 0.0})
        ev = e.drain_events()
        self.assertNotIn("enemy_attack", types_of(ev))
        self.assertEqual(e.get_ai_state()["intent"]["reason"], "dummy")

    def test_patrol_moves_and_flips_at_bounds(self):
        e = gm.create_enemy("skeleton", {"position": {"x": 0, "y": 0}, "spawn_position": {"x": 0, "y": 0}})
        e.drain_events()
        e.tick(1.0)  # 105 速度，右界 60 → 钳到 60 并反向
        self.assertEqual(e.state, "patrol")
        self.assertAlmostEqual(e.position["x"], 60.0, places=5)
        self.assertEqual(e.facing, "right")
        e.tick(0.5)  # 反向 52.5 → x=7.5
        self.assertAlmostEqual(e.position["x"], 7.5, places=5)
        self.assertEqual(e.facing, "left")
        self.assertEqual(e.get_ai_state()["intent"]["purpose"], "patrol")
        self.assertEqual(e.get_ai_state()["intent"]["move_x"], -1.0)
        self.assertIn("enemy_moved", types_of(e.drain_events()))


class DamageAndLifeTests(unittest.TestCase):
    def test_apply_damage_and_hit_flash(self):
        e = gm.create_enemy("slime")
        e.drain_events()
        res = e.apply_damage(15, "hero")
        self.assertEqual(res, {"dealt": 15, "health": 25, "max_health": 40, "alive": True})
        ev = e.drain_events()
        dmg = events_of(ev, "damaged")
        self.assertEqual(len(dmg), 1)
        p = dmg[0]["payload"]
        self.assertEqual(p["amount"], 15)
        self.assertEqual(p["health"], 25)
        self.assertEqual(p["source_id"], "hero")
        view = e.get_view_state()
        self.assertTrue(view["hit_flash"])
        self.assertTrue(view["show_hp_bar"])
        self.assertEqual(view["hp_ratio_bp"], 6250)
        e.tick(0.2)
        self.assertFalse(e.get_view_state()["hit_flash"])
        # 无目标且不在攻击范围时，受伤不打断站桩待机
        self.assertEqual(e.state, "idle")

    def test_heal_clamps_and_never_revives(self):
        e = gm.create_enemy("slime")
        e.apply_damage(15, "hero")
        e.drain_events()
        healed = e.heal(100)
        self.assertEqual(healed, 15)
        self.assertEqual(e.health, 40)
        healed_ev = events_of(e.drain_events(), "healed")
        self.assertEqual(healed_ev[0]["payload"]["amount"], 15)
        self.assertEqual(e.heal(10), 0)
        e.apply_damage(999, "hero")
        self.assertEqual(e.heal(10), 0)
        self.assertFalse(e.alive)
        self.assertEqual(e.health, 0)

    def test_lethal_damage_emits_died_and_loot_requested(self):
        e = gm.create_enemy("slime", {"id": "loot-slime", "seed": 7})
        e.drain_events()
        res = e.apply_damage(999, "hero")
        self.assertEqual(res["dealt"], 40)
        self.assertEqual(res["health"], 0)
        self.assertFalse(res["alive"])
        self.assertEqual(e.state, "dead")
        ev = e.drain_events()
        types = types_of(ev)
        for expected in ("damaged", "state_changed", "died", "loot_requested"):
            self.assertIn(expected, types)
        dmg = events_of(ev, "damaged")[0]["payload"]
        self.assertEqual(dmg["amount"], 40)
        self.assertEqual(dmg["requested"], 999)
        died = events_of(ev, "died")[0]["payload"]
        self.assertEqual(died["source_id"], "hero")
        loot = events_of(ev, "loot_requested")[0]["payload"]["drops"]
        names = [d["item"] for d in loot]
        self.assertIn("slime_gel", names)
        self.assertGreaterEqual(next(d["count"] for d in loot if d["item"] == "slime_gel"), 1)

    def test_loot_deterministic_by_seed_and_chance_bounds(self):
        e1 = gm.create_enemy("slime", {"seed": 123})
        e2 = gm.create_enemy("slime", {"seed": 123})
        self.assertEqual(e1.roll_loot(), e2.roll_loot())

        cat = gm.EnemyCatalog([{
            "id": "test_drop", "max_health": 10, "loot": [
                {"item": "never", "chance_bp": 0, "min": 1, "max": 1},
                {"item": "always", "chance_bp": 10000, "min": 3, "max": 3},
            ],
        }])
        e3 = gm.create_enemy("test_drop", {"seed": 5}, catalog=cat)
        drops = e3.roll_loot()
        self.assertEqual(len(drops), 1)
        self.assertEqual(drops[0]["item"], "always")
        self.assertEqual(drops[0]["count"], 3)

    def test_dead_enemy_ignores_tick_and_damage(self):
        e = gm.create_enemy("slime")
        e.apply_damage(999)
        e.drain_events()
        p = copy.deepcopy(e.position)
        e.tick(1.0, {"id": "player", "x": 10, "y": 0, "alive": True})
        self.assertEqual(e.state, "dead")
        self.assertEqual(e.position, p)
        self.assertEqual(e.drain_events(), [])
        res = e.apply_damage(10)
        self.assertEqual(res["dealt"], 0)
        self.assertFalse(res["alive"])

    def test_stun_blocks_ai_until_expires(self):
        e = gm.create_enemy("slime", {"position": {"x": 0, "y": 0}})
        e.drain_events()
        self.assertTrue(e.stun(1.0))
        self.assertEqual(e.state, "stunned")
        self.assertEqual(events_of(e.drain_events(), "stunned")[0]["payload"]["duration"], 1.0)
        e.tick(0.5, {"id": "player", "x": 20, "y": 0, "alive": True})
        self.assertEqual(e.state, "stunned")
        self.assertEqual(e.position, {"x": 0.0, "y": 0.0})
        self.assertNotIn("enemy_attack", types_of(e.drain_events()))
        e.tick(0.5, {"id": "player", "x": 20, "y": 0, "alive": True})
        ev = e.drain_events()
        self.assertIn("state_changed", types_of(ev))
        self.assertIn("enemy_attack", types_of(ev))

    def test_stun_invalid_and_dead(self):
        e = gm.create_enemy("slime")
        with self.assertRaises(ValueError):
            e.stun(-1)
        self.assertFalse(e.stun(0))
        e.apply_damage(999)
        self.assertFalse(e.stun(1.0))

    def test_status_add_update_expire_remove(self):
        e = gm.create_enemy("slime")
        e.drain_events()
        e.add_status("poison", "中毒", 1.0, 1)
        e.add_status("poison", "中毒", 2.0, 3)
        st = e.get_statuses()
        self.assertEqual(len(st), 1)
        self.assertEqual(st[0]["duration"], 2.0)
        self.assertEqual(st[0]["stacks"], 3)
        ev = e.drain_events()
        added = events_of(ev, "status_added")
        self.assertEqual(len(added), 2)
        self.assertTrue(added[1]["payload"]["updated"])
        e.tick(2.5)
        self.assertEqual(e.get_statuses(), [])
        self.assertEqual(len(events_of(e.drain_events(), "status_expired")), 1)
        e.add_status("burning", duration=0)  # 0 表示永久，直到手动移除
        e.tick(10.0)
        self.assertEqual([s["id"] for s in e.get_statuses()], ["burning"])
        self.assertTrue(e.remove_status("burning"))
        self.assertFalse(e.remove_status("burning"))
        self.assertIn("status_removed", types_of(e.drain_events()))


class AbilityAndViewTests(unittest.TestCase):
    def test_abilities_structure_and_available_filter(self):
        e = gm.create_enemy("skeleton")
        abilities = e.get_abilities()
        self.assertEqual([a["name"] for a in abilities], ["HeavyStrike", "Slash"])
        for a in abilities:
            for key in ("name", "kind", "auto", "description", "cooldown",
                        "cooldown_remaining", "ready", "range", "damage_bonus"):
                self.assertIn(key, a)
            self.assertEqual(a["kind"], "auto")
            self.assertTrue(a["auto"])
            self.assertTrue(a["ready"])
        self.assertEqual([a["name"] for a in e.get_available_skills()], ["HeavyStrike", "Slash"])
        e.tick(0.1, {"id": "player", "x": 30, "y": 0, "alive": True})
        self.assertEqual([a["name"] for a in e.get_available_skills()], ["HeavyStrike"])

    def test_ai_state_compatible_fields(self):
        e = gm.create_enemy("slime")
        ai = e.getAiState()
        for key in ("monster_id", "enemy_id", "state", "vx", "vy", "facing", "target_id", "intent"):
            self.assertIn(key, ai)
        self.assertEqual(ai["monster_id"], "slime")
        self.assertEqual(e.get_status()["state"], "idle")

    def test_view_state_fields_and_transitions(self):
        e = gm.create_enemy("slime")
        v = e.get_view_state()
        self.assertEqual(v["anim"], "idle")
        self.assertEqual(v["facing"], "right")
        self.assertEqual(v["hp_ratio_bp"], 10000)
        self.assertFalse(v["hit_flash"])
        self.assertEqual(v["status_icons"], [])
        self.assertFalse(v["show_hp_bar"])
        self.assertFalse(v["dead"])
        e.apply_damage(10)
        e.add_status("poison", duration=3)
        v = e.get_view_state()
        self.assertEqual(v["hp_ratio_bp"], 7500)
        self.assertTrue(v["hit_flash"])
        self.assertEqual(v["status_icons"], ["poison"])
        self.assertTrue(v["show_hp_bar"])
        e.stun(0.5)
        self.assertEqual(e.get_view_state()["anim"], "stunned")
        e.apply_damage(999)
        v = e.getViewState()
        self.assertTrue(v["dead"])
        self.assertEqual(v["anim"], "dead")
        self.assertEqual(v["hp_ratio_bp"], 0)
        self.assertFalse(v["show_hp_bar"])


class SlotAndEventTests(unittest.TestCase):
    def test_slots_lifecycle_bind_enable_invoke_disable_unbind(self):
        e = gm.create_enemy("slime")
        slots = e.list_slots()
        self.assertEqual([s["key"] for s in slots],
                         ["stats", "collision", "status", "loot", "audio"])
        self.assertTrue(all(not s["enabled"] and not s["bound"] for s in slots))
        self.assertEqual(e.get_slot_binding("collision")["provider"], "G001/M007")
        e.enable_slot("collision")
        self.assertTrue(e.get_slot_binding("collision")["enabled"])
        self.assertFalse(e.get_slot_binding("collision")["bound"])
        with self.assertRaises(ValueError):
            e.invoke_slot("collision", "check", [])
        e.drain_events()
        adapter = {"check": lambda x, y: {"blocked": False, "x": x, "y": y}, "ping": lambda: "pong"}
        e.bind_slot("collision", adapter)
        b = e.get_slot_binding("collision")
        self.assertTrue(b["bound"])
        self.assertIn("check", b["methods"])
        self.assertEqual(e.invoke_slot("collision", "check", [1, 2])["result"],
                         {"blocked": False, "x": 1, "y": 2})
        self.assertEqual(e.invokeSlot("collision", "ping")["result"], "pong")
        with self.assertRaises(TypeError):
            e.invoke_slot("collision", "check", 123)
        ev = e.drain_events()
        self.assertIn("slot_bound", types_of(ev))
        self.assertIn("slot_invoked", types_of(ev))
        e.disable_slot("collision")
        b = e.get_slot_binding("collision")
        self.assertFalse(b["enabled"])
        self.assertTrue(b["bound"])
        with self.assertRaises(ValueError):
            e.invoke_slot("collision", "ping")
        e.enable_slot("collision")
        self.assertEqual(e.invoke_slot("collision", "ping")["result"], "pong")
        e.unbind_slot("collision")
        b = e.get_slot_binding("collision")
        self.assertTrue(b["enabled"])
        self.assertFalse(b["bound"])
        with self.assertRaises(ValueError):
            e.bind_slot("nope", adapter)
        with self.assertRaises(ValueError):
            e.invoke_slot("nope", "x")
        with self.assertRaises(ValueError):
            e.invoke_slot("audio", "")

    def test_initial_slot_adapters_silent_bind(self):
        e = gm.create_enemy("slime", {"slot_adapters": {"audio": {"cue": lambda name: name}}})
        ev = e.drain_events()
        self.assertNotIn("slot_bound", types_of(ev))
        b = e.get_slot_binding("audio")
        self.assertTrue(b["bound"])
        self.assertFalse(b["enabled"])
        e.enable_slot("audio")
        self.assertEqual(e.invoke_slot("audio", "cue", ["hit"])["result"], "hit")

    def test_events_subscribe_unsubscribe_and_drain(self):
        e = gm.create_enemy("slime")
        got = []
        unsub = e.subscribe(lambda ev: got.append(ev["type"]))
        e.tick(0.1, {"id": "player", "x": 30, "y": 0, "alive": True})
        self.assertIn("enemy_attack", got)
        n = len(got)
        unsub()
        e.tick(1.3, {"id": "player", "x": 30, "y": 0, "alive": True})
        self.assertEqual(len(got), n)
        queued = e.drain_events()
        self.assertTrue(len(queued) > 0)
        self.assertEqual(e.drain_events(), [])
        # 非 callable 订阅不报错
        unsub2 = e.subscribe(None)
        self.assertEqual(unsub2(), None)


class DemoAndManifestConstantsTests(unittest.TestCase):
    def test_module_constants(self):
        self.assertEqual(gm.SCHEMA, "gameplug.module/2.0")
        self.assertEqual(gm.MODULE_ID, "generic:enemy-character")
        self.assertEqual(gm.MODULE_CODE, "GM005")
        self.assertEqual(gm.VERSION, "1.0.0")
        self.assertEqual(gm.PROVIDES, ["monster.catalog", "monster.ai", "enemy.unit", "enemy.view"])

    def test_demo_run_covers_minimal_loop(self):
        out = gm.demo_run()
        self.assertEqual(out["module"], "GM005")
        self.assertFalse(out["snapshot"]["alive"])
        self.assertEqual(out["snapshot"]["state"], "dead")
        self.assertEqual(out["view"]["anim"], "dead")
        types = types_of(out["events"])
        for expected in ("spawned", "target_acquired", "enemy_moved", "enemy_attack",
                         "damaged", "state_changed", "died", "loot_requested"):
            self.assertIn(expected, types)
        attacks = events_of(out["events"], "enemy_attack")
        self.assertEqual(attacks[0]["payload"]["damage"], 8)


if __name__ == "__main__":
    unittest.main(verbosity=2)