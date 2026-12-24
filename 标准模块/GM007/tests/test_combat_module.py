#!/usr/bin/env python3
"""GM007 战斗结算（战斗与受击通用模板）Python 标准包单测。

覆盖：契约常量；单位登记 / 归一化 / 属性提取；伤害池（物理 + 法术 + 真实固定）与可配置结算顺序；
治疗 / 加盾 / 无敌定时 / tick / 重置；事件订阅与只读视图；6 个可选插槽（含预留 feel）；GM006 skill_released 转结算；CLI demo。
"""

import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "standard" / "python"))

import main as gm007  # noqa: E402


def make_system(seed=7, **options):
    opts = {"seed": seed}
    opts.update(options)
    return gm007.CombatSystem(opts)


def add_default_units(system):
    system.add_unit("sword", {
        "name": "剑士", "team": "player", "max_hp": 140, "attack": 24, "defense": 4,
        "crit_rate": 3500, "crit_damage": 16000, "dodge": 1200,
    })
    system.add_unit("guard", {
        "name": "地牢守卫", "team": "enemy", "max_hp": 180, "shield": 30,
        "attack": 30, "defense": 6, "crit_rate": 2000, "crit_damage": 15000, "dodge": 800,
    })
    system.add_unit("skeleton", {
        "name": "骷髅弓手", "team": "enemy", "max_hp": 95,
        "attack": 18, "defense": 2, "crit_rate": 1500, "dodge": 2500,
    })
    system.drain_events()
    return system


class ContractTests(unittest.TestCase):
    def test_constants_and_slots(self):
        self.assertEqual(gm007.SCHEMA, "gameplug.module/2.0")
        self.assertEqual(gm007.MODULE_ID, "generic:combat-core")
        self.assertEqual(gm007.MODULE_CODE, "GM007")
        self.assertEqual(gm007.PROVIDES, ["combat.damage", "combat.unit", "combat.view"])
        self.assertEqual(len(gm007.DEFAULT_SLOTS), 6)
        self.assertEqual([s["key"] for s in gm007.DEFAULT_SLOTS], ["stats", "status", "weapon", "skill", "audio", "feel"])
        self.assertTrue(all(s["required"] is False and s["default_enabled"] is False for s in gm007.DEFAULT_SLOTS))
        self.assertEqual(gm007.DEFAULT_SLOTS[-1]["interface"], "combat.feel")
        self.assertEqual(gm007.DEFAULT_SLOTS[-1]["status"], "reserved")
        self.assertEqual(gm007.DEFAULT_DAMAGE_PIPELINE, ("crit", "dodge", "defense", "bonus"))
        self.assertEqual(len(gm007.RULES), 10)
        self.assertTrue(all(not s["enabled"] and not s["bound"] for s in make_system().list_slots()))

    def test_created_event_and_random_source(self):
        system = make_system(seed=123)
        events = system.drain_events()
        self.assertEqual(events[0]["type"], "combat_created")
        r1 = gm007.RandomSource(123)
        r2 = gm007.RandomSource(123)
        seq1 = [r1.next() for _ in range(4)]
        seq2 = [r2.next() for _ in range(4)]
        self.assertEqual(seq1, seq2)
        self.assertTrue(all(0.0 <= v < 1.0 for v in seq1))
        self.assertEqual(make_system().seed, 7)


class UnitTests(unittest.TestCase):
    def test_normalize_defaults_and_aliases(self):
        u = gm007.normalize_unit("x")
        self.assertEqual(u["name"], "x")
        self.assertEqual(u["team"], "neutral")
        self.assertEqual(u["max_hp"], 100.0)
        self.assertEqual(u["hp"], 100.0)
        self.assertTrue(u["alive"])
        self.assertEqual(u["crit_damage"], 15000)
        self.assertEqual(u["hit_flash_duration"], gm007.DEFAULT_HIT_FLASH_DURATION)
        u2 = gm007.normalize_unit("y", {"max_hp": 50, "hp": 20, "crit_rate_bp": 2500, "dodge_bp": 500, "stats": {"final": {"defense": 3, "crit_damage": 18000}}})
        self.assertEqual(u2["crit_rate"], 2500)
        self.assertEqual(u2["dodge"], 500)
        self.assertEqual(u2["defense"], 3.0)
        self.assertEqual(u2["crit_damage"], 18000)

    def test_normalize_rejects_invalid_options(self):
        cases = [
            ("", None, ValueError),
            (None, None, ValueError),
            ("a", [], TypeError),
            ("a", {"max_hp": 0}, ValueError),
            ("a", {"max_hp": -1}, ValueError),
            ("a", {"hp": -1}, ValueError),
            ("a", {"hp": 200}, ValueError),
            ("a", {"team": "monster"}, ValueError),
            ("a", {"attack": "x"}, TypeError),
            ("a", {"crit_rate": 99999}, None),
            ("a", {"tags": "x"}, TypeError),
            ("a", {"meta": []}, TypeError),
        ]
        for uid, opts, exc in cases:
            if uid == "a" and opts == {"crit_rate": 99999}:
                self.assertEqual(gm007.normalize_unit(uid, opts)["crit_rate"], 10000)
                continue
            with self.assertRaises(exc):
                gm007.normalize_unit(uid, opts)

    def test_add_get_remove_duplicate_and_copy_isolation(self):
        system = make_system()
        system.drain_events()
        state = system.add_unit("hero", {"name": "英雄", "max_hp": 80, "attack": 12, "hp": 0, "alive": False})
        self.assertEqual(state["hp"], 0)
        self.assertFalse(state["alive"])
        self.assertTrue(system.has_unit("hero"))
        ev = system.drain_events()
        self.assertEqual(ev[0]["type"], "unit_added")
        with self.assertRaises(ValueError):
            system.add_unit("hero")
        got = system.get_unit_state("hero")
        got["attack"] = 999
        got["meta"]["x"] = 1
        self.assertEqual(system.get_unit_state("hero")["attack"], 12)
        self.assertEqual(system.get_unit_state("hero")["meta"].get("x"), None)
        self.assertTrue(system.remove_unit("hero"))
        self.assertFalse(system.remove_unit("hero"))
        self.assertIsNone(system.get_unit_state("hero"))
        self.assertEqual(system.list_units(), [])

    def test_set_stats_accepts_gm003_shape(self):
        system = make_system()
        system.add_unit("hero", {"max_hp": 100, "attack": 5})
        system.drain_events()
        updated = system.set_stats("hero", {"final": {"attack": 20, "defense": 3, "crit_rate": 4500, "crit_damage": 17500, "dodge": 600}})
        self.assertEqual(updated["attack"], 20)
        self.assertEqual(updated["defense"], 3.0)
        self.assertEqual(updated["crit_rate"], 4500)
        self.assertEqual(updated["crit_damage"], 17500)
        self.assertEqual(updated["dodge"], 600)
        events = system.drain_events()
        self.assertEqual(events[0]["type"], "unit_state_changed")
        with self.assertRaises(ValueError):
            system.set_stats("missing", {"attack": 1})


class DamageTests(unittest.TestCase):
    def test_basic_damage_and_defaults(self):
        system = add_default_units(make_system())
        # base 24 → 闪避/暴击均关闭 → 减防御 6 = 18
        res = system.apply_damage("sword", "guard", {"crit_override": False, "dodge_override": False})
        self.assertTrue(res["ok"])
        self.assertEqual(res["amount"], 18)
        self.assertEqual(res["base_damage"], 24.0)
        self.assertEqual(res["defense_reduction"], 6)
        self.assertEqual(res["shield_absorbed"], 18)
        self.assertEqual(res["hp_damage"], 0)
        self.assertEqual(system.get_unit_state("guard")["shield"], 12)
        # 指定 base_damage / amount 覆盖攻击力
        res2 = system.apply_damage("sword", "guard", {"amount": 10, "crit_override": False, "dodge_override": False})
        self.assertEqual(res2["base_damage"], 10.0)
        self.assertEqual(res2["amount"], 4)
        self.assertEqual(system.get_unit_state("guard")["shield"], 8)

    def test_defense_minimum_one_damage(self):
        system = make_system()
        system.add_unit("a", {"attack": 5})
        system.add_unit("b", {"max_hp": 50, "defense": 99})
        res = system.apply_damage("a", "b", {"crit_override": False, "dodge_override": False})
        self.assertEqual(res["amount"], 1)
        self.assertEqual(res["hp_damage"], 1)
        self.assertEqual(res["defense_reduction"], 4)

    def test_crit_override_multiplier_and_default(self):
        system = add_default_units(make_system())
        res = system.apply_damage("sword", "guard", {"base_damage": 24, "crit_override": True, "dodge_override": False})
        self.assertTrue(res["is_crit"])
        self.assertEqual(res["crit_multiplier"], 16000)
        self.assertEqual(res["amount"], 32)  # 24*1.6=38.4→38, -6=32
        # 未配置 crit_damage 默认 15000：10*1.5=15
        system.add_unit("plain", {"attack": 10})
        system.add_unit("dummy", {"max_hp": 100, "defense": 0})
        res2 = system.apply_damage("plain", "dummy", {"crit_override": True, "dodge_override": False})
        self.assertEqual(res2["crit_multiplier"], 15000)
        self.assertEqual(res2["amount"], 15)

    def test_crit_rate_with_injected_rng(self):
        system = make_system(seed=1)
        rolls = iter([0.10, 0.50])
        system_add = system.add_unit
        system_add("a", {"attack": 20, "crit_rate": 3000, "crit_damage": 20000})
        system_add("b", {"max_hp": 100, "defense": 0, "dodge": 0})
        # 第一次 0.10 < 0.30 暴击；第二次 0.50 不暴击
        system.rng = lambda: next(rolls)
        r1 = system.apply_damage("a", "b", {"dodge_override": False})
        r2 = system.apply_damage("a", "b", {"dodge_override": False})
        self.assertTrue(r1["is_crit"])
        self.assertEqual(r1["amount"], 40)
        self.assertFalse(r2["is_crit"])
        self.assertEqual(r2["amount"], 20)

    def test_dodge_override_rate_and_guaranteed_hit(self):
        system = add_default_units(make_system())
        res = system.apply_damage("sword", "skeleton", {"dodge_override": True, "crit_override": False})
        self.assertTrue(res["is_dodged"])
        self.assertEqual(res["amount"], 0)
        self.assertEqual(system.get_unit_state("skeleton")["hp"], 95.0)
        # 用 RNG 触发闪避：skeleton dodge=2500，roll 0.20 < 0.25
        system.rng = lambda: 0.20
        res2 = system.apply_damage("sword", "skeleton", {"crit_override": False})
        self.assertTrue(res2["is_dodged"])
        # guaranteed_hit 绕过闪避
        res3 = system.apply_damage("sword", "skeleton", {"guaranteed_hit": True, "crit_override": False})
        self.assertFalse(res3["is_dodged"])
        self.assertGreater(res3["amount"], 0)

    def test_bonus_taken_multipliers_and_rounding(self):
        system = make_system()
        system.add_unit("a", {"attack": 20})
        system.add_unit("b", {"max_hp": 100, "defense": 5})
        # (20-5)=15 × (10000+2000+3000)/10000 = 22.5 → 23
        res = system.apply_damage("a", "b", {"damage_bonus_bp": 2000, "damage_taken_bp": 3000, "crit_override": False, "dodge_override": False})
        self.assertEqual(res["amount"], 23)
        self.assertEqual(res["hp_damage"], 23)

    def test_shield_absorption_and_partial_hp(self):
        system = add_default_units(make_system())
        res = system.apply_damage("sword", "guard", {"base_damage": 24, "crit_override": True, "dodge_override": False})
        self.assertEqual(res["amount"], 32)
        self.assertEqual(res["shield_absorbed"], 30)
        self.assertEqual(res["hp_damage"], 2)
        self.assertEqual(res["hp_before"], 180.0)
        self.assertEqual(res["hp_after"], 178.0)
        state = system.get_unit_state("guard")
        self.assertEqual(state["shield"], 0)
        self.assertEqual(state["hp"], 178.0)
        self.assertAlmostEqual(state["hp_ratio_bp"], 9889)

    def test_overkill_death_events_and_post_death(self):
        system = make_system()
        system.add_unit("a", {"attack": 100, "team": "player"})
        system.add_unit("b", {"max_hp": 30, "team": "enemy"})
        system.drain_events()
        res = system.apply_damage("a", "b", {"crit_override": False, "dodge_override": False})
        self.assertTrue(res["killed"])
        self.assertEqual(res["hp_after"], 0.0)
        self.assertEqual(res["overkill"], 70.0)
        events = system.drain_events()
        self.assertEqual([e["type"] for e in events], ["damage_applied", "unit_died"])
        self.assertEqual(events[1]["payload"]["target_id"], "b")
        state_b = system.get_unit_state("b")
        self.assertFalse(state_b["alive"])
        self.assertEqual(state_b["deaths"], 1)
        self.assertEqual(system.get_unit_state("a")["kills"], 1)
        # 再次打尸体 / 治疗尸体
        again = system.apply_damage("a", "b", {"crit_override": False, "dodge_override": False})
        self.assertFalse(again["ok"])
        self.assertEqual(again["reason"], "target_dead")
        heal_dead = system.heal("a", "b", 10)
        self.assertFalse(heal_dead["ok"])
        self.assertEqual(heal_dead["reason"], "target_dead")
        view = system.get_view_state()
        self.assertEqual(view["totals"]["kills"], 1)
        self.assertEqual(view["totals"]["deaths"], 1)
        self.assertEqual(view["floating_texts"][-1]["kind"], "kill")

    def test_unknown_source_and_target(self):
        system = add_default_units(make_system())
        r1 = system.apply_damage("ghost", "guard", {})
        self.assertFalse(r1["ok"])
        self.assertEqual(r1["reason"], "unknown_source")
        r2 = system.apply_damage("sword", "ghost", {})
        self.assertFalse(r2["ok"])
        self.assertEqual(r2["reason"], "unknown_target")
        # 无来源环境伤害允许（source_id 为空）
        r3 = system.apply_damage("", "skeleton", {"base_damage": 5, "guaranteed_hit": True, "crit_override": False})
        self.assertTrue(r3["ok"])
        self.assertEqual(r3["amount"], 3)  # 5 - 2 防御

    def test_typed_damage_pool_and_true_damage_fixed(self):
        system = make_system()
        system.add_unit("a", {"attack": 30, "crit_damage": 20000})
        system.add_unit("b", {"max_hp": 100, "defense": 4})
        # 物理 10 + 法术 6 + 真实 5；物理+法术吃防御 4 → 12，真实 5 固定；总 17
        res = system.apply_damage("a", "b", {
            "physical_damage": 10, "magic_damage": 6, "true_damage": 5,
            "crit_override": False, "dodge_override": False,
        })
        self.assertEqual(res["physical_damage"], 10.0)
        self.assertEqual(res["magic_damage"], 6.0)
        self.assertEqual(res["true_damage"], 5.0)
        self.assertEqual(res["base_damage"], 21.0)
        self.assertEqual(res["defense_reduction"], 4)
        self.assertEqual(res["amount"], 17)
        # 暴击/增伤只作用物理+法术：(16×2 − 4)×1.5 = 42，再加真实 5 = 47
        system.reset()
        res2 = system.apply_damage("a", "b", {
            "physical_damage": 10, "magic_damage": 6, "fixed_damage": 5,
            "crit_override": True, "dodge_override": False, "damage_bonus_bp": 5000,
        })
        self.assertEqual(res2["true_damage"], 5.0)
        self.assertEqual(res2["amount"], 47)
        # 真实伤害单独存在时不吃防御
        res3 = system.apply_damage("a", "b", {"true_damage": 7, "crit_override": False, "dodge_override": False})
        self.assertEqual(res3["amount"], 7)
        self.assertEqual(res3["defense_reduction"], 0)

    def test_configurable_pipeline_order_and_crit_guarantees_hit(self):
        # 系统级流水线：闪避 → 暴击 → 防御 → 增伤
        system = make_system(seed=1, pipeline=["dodge", "crit", "defense", "bonus"])
        system.add_unit("a", {"attack": 20, "crit_rate": 3000, "crit_damage": 20000})
        system.add_unit("b", {"max_hp": 100, "defense": 2, "dodge": 1000})
        rolls = iter([0.50, 0.10])  # 闪避 0.50 不中；暴击 0.10 < 0.30 命中
        r1 = system.apply_damage("a", "b", {"rng": lambda: next(rolls)})
        self.assertFalse(r1["is_dodged"])
        self.assertTrue(r1["is_crit"])
        self.assertEqual(r1["amount"], 38)
        self.assertEqual(r1["pipeline"], ["dodge", "crit", "defense", "bonus"])

        # 单次覆盖为默认暂定顺序：暴击 → 闪避；暴击命中且 crit_guarantees_hit=true 时跳过闪避
        system2 = make_system(seed=1)
        system2.add_unit("a", {"attack": 20, "crit_rate": 3000, "crit_damage": 20000})
        system2.add_unit("b", {"max_hp": 100, "defense": 2, "dodge": 10000})
        calls = []
        def rng_fn():
            calls.append(1)
            return 0.10
        res = system2.apply_damage("a", "b", {"rng": rng_fn, "crit_guarantees_hit": True})
        self.assertEqual(res["pipeline"], ["crit", "dodge", "defense", "bonus"])
        self.assertTrue(res["is_crit"])
        self.assertFalse(res["is_dodged"])
        self.assertEqual(len(calls), 1)  # 只掷了暴击，不再掷闪避
        self.assertEqual(res["amount"], 38)

    def test_invalid_pipeline_rejected(self):
        with self.assertRaises(ValueError):
            gm007.normalize_pipeline(["crit", "dodge"])
        with self.assertRaises(ValueError):
            make_system(pipeline=["crit", "crit", "defense", "bonus"])
        with self.assertRaises(TypeError):
            gm007.normalize_pipeline("crit,dodge,defense,bonus")
        system = add_default_units(make_system())
        with self.assertRaises(ValueError):
            system.calculate_damage("sword", "guard", {"pipeline": ["dodge", "boom", "defense", "bonus"]})

    def test_preview_does_not_mutate_state_or_events(self):
        system = add_default_units(make_system())
        before_hp = system.get_unit_state("guard")["hp"]
        before_events = len(system.drain_events())
        preview = system.calculate_damage("sword", "guard", {"base_damage": 24, "crit_override": True, "dodge_override": False})
        self.assertEqual(preview["amount"], 32)
        self.assertEqual(preview["hp_after"], 178.0)
        self.assertEqual(system.get_unit_state("guard")["hp"], before_hp)
        self.assertEqual(system.get_unit_state("guard")["shield"], 30.0)
        self.assertEqual(len(system.drain_events()), before_events)
        self.assertEqual(system.get_view_state()["totals"]["damage_dealt"], 0)


class RecoveryAndStateTests(unittest.TestCase):
    def test_heal_clamp_overheal_bonus_and_events(self):
        system = add_default_units(make_system())
        system.apply_damage("sword", "sword", {"base_damage": 30, "crit_override": False, "dodge_override": False})
        system.drain_events()
        # 剑士 140-26=114，治疗 20 → 134
        res = system.heal("sword", "sword", 20)
        self.assertTrue(res["ok"])
        self.assertEqual(res["amount_healed"], 20.0)
        self.assertEqual(res["hp_after"], 134.0)
        events = system.drain_events()
        self.assertEqual(events[0]["type"], "healed")
        # 治疗溢出
        res2 = system.heal("sword", "sword", 50)
        self.assertEqual(res2["amount_healed"], 6.0)
        self.assertEqual(res2["hp_after"], 140.0)
        self.assertEqual(res2["overheal"], 44.0)
        # 治疗加成 50%：先打掉 60（实际 56），84 血时治疗 20 → 30
        system.apply_damage("sword", "sword", {"base_damage": 60, "crit_override": False, "dodge_override": False})
        res3 = system.heal("sword", "sword", 20, {"heal_bonus_bp": 5000})
        self.assertEqual(res3["amount_healed"], 30.0)
        self.assertEqual(system.get_unit_state("sword")["hp"], 114.0)
        # 补满后再治疗不抛错且不加血
        full = system.heal("sword", "sword", 100)
        self.assertEqual(full["hp_after"], 140.0)
        res4 = system.heal("sword", "sword", 10)
        self.assertTrue(res4["ok"])
        self.assertEqual(res4["amount_healed"], 0.0)
        self.assertEqual(res4["overheal"], 10.0)
        with self.assertRaises(ValueError):
            system.heal("sword", "sword", -1)
        self.assertFalse(system.heal("ghost", "sword", 1)["ok"])

    def test_add_shield_and_errors(self):
        system = add_default_units(make_system())
        system.drain_events()
        res = system.add_shield("guard", 25, "sword")
        self.assertTrue(res["ok"])
        self.assertEqual(res["shield_after"], 55.0)
        self.assertEqual(system.get_unit_state("guard")["shield"], 55.0)
        self.assertEqual(system.drain_events()[0]["type"], "shield_added")
        with self.assertRaises(ValueError):
            system.add_shield("guard", -5)
        self.assertFalse(system.add_shield("ghost", 5)["ok"])

    def test_invulnerable_blocks_and_duration_tick(self):
        system = add_default_units(make_system())
        system.drain_events()
        out = system.set_invulnerable("guard", True, 2.0)
        self.assertTrue(out["invulnerable"])
        self.assertEqual(out["invulnerable_timer"], 2.0)
        res = system.apply_damage("sword", "guard", {"base_damage": 30, "crit_override": True, "dodge_override": False})
        self.assertTrue(res["ok"])
        self.assertTrue(res["blocked"])
        self.assertEqual(res["reason"], "invulnerable")
        self.assertEqual(res["amount"], 0)
        self.assertEqual(system.get_unit_state("guard")["hp"], 180.0)
        events = system.drain_events()
        self.assertIn("damage_blocked", [e["type"] for e in events])
        # 推进 1.0 未结束
        system.tick(1.0)
        self.assertTrue(system.get_unit_state("guard")["invulnerable"])
        # 再推 1.0 到期
        system.tick(1.0)
        state = system.get_unit_state("guard")
        self.assertFalse(state["invulnerable"])
        self.assertEqual(state["invulnerable_timer"], 0.0)
        events = system.drain_events()
        self.assertIn("invulnerability_ended", [e["type"] for e in events])
        # 到期后可正常受伤
        res2 = system.apply_damage("sword", "guard", {"base_damage": 20, "crit_override": False, "dodge_override": False})
        self.assertFalse(res2["blocked"])
        self.assertGreater(res2["amount"], 0)
        # 永久无敌（duration 0）不会 tick 掉
        system.set_invulnerable("guard", True, 0)
        system.tick(10)
        self.assertTrue(system.get_unit_state("guard")["invulnerable"])
        system.set_invulnerable("guard", False)
        self.assertFalse(system.get_unit_state("guard")["invulnerable"])
        self.assertFalse(system.set_invulnerable("ghost", True)["ok"])

    def test_hit_flash_and_tick(self):
        system = add_default_units(make_system())
        self.assertFalse(system.get_unit_state("guard")["alive"] is False)
        system.apply_damage("sword", "guard", {"base_damage": 10, "crit_override": False, "dodge_override": False})
        state = system.get_unit_state("guard")
        self.assertGreater(state["hit_flash"], 0)
        self.assertEqual(state["hit_flash"], 0.15)
        system.tick(0.05)
        self.assertAlmostEqual(system.get_unit_state("guard")["hit_flash"], 0.10, places=6)
        system.tick(1.0)
        self.assertEqual(system.get_unit_state("guard")["hit_flash"], 0.0)
        with self.assertRaises(ValueError):
            system.tick(-0.1)
        with self.assertRaises(TypeError):
            system.tick("x")

    def test_reset_unit_and_full_reset(self):
        system = add_default_units(make_system())
        system.apply_damage("sword", "guard", {"base_damage": 24, "crit_override": True, "dodge_override": False})
        system.heal("sword", "sword", 10)
        system.tick(0.5)
        system.drain_events()
        after_unit = system.reset_unit("guard")
        self.assertEqual(after_unit["hp"], 180.0)
        self.assertEqual(after_unit["shield"], 30.0)
        self.assertEqual(after_unit["deaths"], 0)
        self.assertEqual(system.drain_events()[0]["type"], "unit_reset")
        # 再打一下后整体 reset
        system.apply_damage("sword", "skeleton", {"base_damage": 50, "crit_override": False, "dodge_override": False})
        view = system.reset()
        self.assertEqual(view["tick"], 0.0)
        self.assertEqual(view["totals"]["damage_dealt"], 0)
        self.assertEqual(view["units"][1]["hp"], 180.0)
        self.assertEqual(view["floating_texts"], [])
        self.assertIn("combat_reset", [e["type"] for e in system.drain_events()])
        with self.assertRaises(ValueError):
            system.reset_unit("ghost")

    def test_view_state_float_limit_and_isolation(self):
        system = make_system(max_float_texts=3)
        system.add_unit("a", {"attack": 10})
        system.add_unit("b", {"max_hp": 100})
        for _ in range(5):
            system.apply_damage("a", "b", {"base_damage": 5, "crit_override": False, "dodge_override": False})
        view = system.get_view_state()
        self.assertEqual(len(view["floating_texts"]), 3)
        self.assertEqual(view["totals"]["damage_dealt"], 25)
        self.assertEqual(view["units"][0]["hp_ratio_bp"], 10000)
        self.assertEqual(view["units"][1]["hp_ratio_bp"], 7500)
        view["units"][1]["hp"] = 1
        view["last_result"]["amount"] = 999
        self.assertEqual(system.get_unit_state("b")["hp"], 75.0)
        self.assertEqual(system.get_view_state()["last_result"]["amount"], 5)
        self.assertIsNone(system.get_unit_view("missing"))
        self.assertEqual(system.get_unit_view("b")["id"], "b")

    def test_subscribe_and_drain_events(self):
        system = add_default_units(make_system())
        seen = []
        unsubscribe = system.subscribe(seen.append)
        system.apply_damage("sword", "guard", {"base_damage": 10, "crit_override": False, "dodge_override": False})
        self.assertTrue(any(e["type"] == "damage_applied" for e in seen))
        event = seen[0]
        event["payload"]["amount"] = 999
        drained = system.drain_events()
        self.assertEqual(drained[0]["type"], "damage_applied")
        self.assertNotEqual(drained[0]["payload"]["amount"], 999)
        self.assertTrue(unsubscribe())
        self.assertFalse(unsubscribe())
        n = len(seen)
        system.emit("custom")
        self.assertEqual(len(seen), n)
        noop = system.subscribe("not-callable")
        self.assertFalse(noop())


class SkillIntegrationTests(unittest.TestCase):
    def test_apply_skill_release_damage(self):
        system = add_default_units(make_system())
        system.rng = lambda: 0.99  # 固定不暴击、不闪避，验证纯数值转结算
        payload = {
            "skill_id": "heavy_strike", "skill_name": "蓄力重击",
            "target": {"id": "guard", "alive": True},
            "effects": [{"type": "damage", "amount": 45}, {"type": "buff", "status": "frenzy"}],
        }
        out = system.apply_skill_release(payload, caster_id="sword")
        self.assertTrue(out["ok"])
        self.assertEqual(out["skipped_effects"], 1)
        hit = out["results"][0]["results"][0]
        self.assertTrue(hit["ok"])
        # 45 - 防御 6 = 39；护盾 30 吸收，扣血 9
        self.assertEqual(hit["amount"], 39)
        self.assertEqual(hit["shield_absorbed"], 30)
        self.assertEqual(system.get_unit_state("guard")["hp"], 171.0)

    def test_apply_skill_release_heal_pct_and_no_target(self):
        system = add_default_units(make_system())
        system.apply_damage("sword", "sword", {"base_damage": 60, "crit_override": False, "dodge_override": False})
        system.drain_events()
        payload = {
            "skill_id": "heal", "skill_name": "治疗药剂",
            "effects": [{"type": "heal_pct", "pct": 35}],
        }
        out = system.apply_skill_release(payload, caster_id="sword")
        self.assertTrue(out["ok"])
        healed = out["results"][0]["results"][0]
        self.assertTrue(healed["ok"])
        # max_hp 140 * 35% = 49；剑士 140-56=84 → 133
        self.assertEqual(healed["amount_healed"], 49.0)
        self.assertEqual(system.get_unit_state("sword")["hp"], 133.0)
        # 无目标伤害返回 no_target 而非静默成功
        out2 = system.apply_skill_release({"skill_id": "x", "effects": [{"type": "damage", "amount": 10}]}, caster_id="sword")
        self.assertTrue(out2["ok"])
        self.assertEqual(out2["results"][0]["reason"], "no_target")
        # 未知施法者
        out3 = system.apply_skill_release({"skill_id": "x", "effects": []}, caster_id="ghost")
        self.assertFalse(out3["ok"])
        self.assertEqual(out3["reason"], "missing_caster")
        with self.assertRaises(TypeError):
            system.apply_skill_release("bad")

    def test_apply_skill_release_target_ids_list_and_aoe(self):
        system = add_default_units(make_system())
        out = system.apply_skill_release(
            {"skill_id": "meteor", "effects": [{"type": "aoe_strike", "damage": 20}]},
            caster_id="sword", target_ids=["guard", "skeleton"],
        )
        self.assertTrue(out["ok"])
        hits = out["results"][0]["results"]
        self.assertEqual(len(hits), 2)
        self.assertTrue(all(h["ok"] for h in hits))
        self.assertEqual(system.get_unit_state("skeleton")["hp"], 77.0)  # 95 - (20-2)


class SlotTests(unittest.TestCase):
    def test_slots_bind_enable_invoke_lifecycle(self):
        system = make_system()
        self.assertEqual(len(system.list_slots()), 6)
        self.assertEqual(system.get_slot("feel")["status"], "reserved")
        self.assertFalse(system.get_slot_binding("stats")["enabled"])
        self.assertFalse(system.get_slot_binding("stats")["bound"])
        with self.assertRaises(ValueError):
            system.invoke_slot("stats", "ping")  # 未启用
        adapter = {"ping": lambda who: "pong:" + who, "sum": lambda a, b: a + b}
        system.bind_slot("stats", adapter)
        self.assertTrue(system.get_slot_binding("stats")["bound"])
        self.assertEqual(system.get_slot_binding("stats")["methods"], ["ping", "sum"])
        with self.assertRaises(ValueError):
            system.invoke_slot("stats", "ping", ["x"])  # 已绑定但未启用
        system.enable_slot("stats")
        out = system.invoke_slot("stats", "ping", ["hero"])
        self.assertEqual(out["result"], "pong:hero")
        out2 = system.invoke_slot("stats", "sum", [2, 3])
        self.assertEqual(out2["result"], 5)
        with self.assertRaises(ValueError):
            system.invoke_slot("stats", "nope")
        with self.assertRaises(TypeError):
            system.invoke_slot("stats", "ping", "x")
        events = [e["type"] for e in system.drain_events()]
        self.assertIn("slot_bound", events)
        self.assertIn("slot_changed", events)
        self.assertIn("slot_invoked", events)
        # unbind 保留 enabled，disable 保留 bound
        system.unbind_slot("stats")
        self.assertFalse(system.get_slot("stats")["bound"])
        self.assertTrue(system.get_slot("stats")["enabled"])
        system.bind_slot("stats", adapter)
        system.disable_slot("stats")
        self.assertTrue(system.get_slot("stats")["bound"])
        self.assertFalse(system.get_slot("stats")["enabled"])
        self.assertEqual(system.disable_slot("stats"), system.list_slots())
        with self.assertRaises(ValueError):
            system.bind_slot("nope", adapter)
        with self.assertRaises(TypeError):
            system.bind_slot("stats", None)

    def test_slot_adapter_object_and_initial_adapters(self):
        class StatsBox:
            def get_state(self):
                return {"final": {"attack": 9}}
        system = make_system(slot_adapters={"stats": StatsBox()})
        binding = system.get_slot_binding("stats")
        self.assertTrue(binding["bound"])
        self.assertIn("get_state", binding["methods"])
        system.enable_slot("stats")
        out = system.invoke_slot("stats", "get_state")
        self.assertEqual(out["result"], {"final": {"attack": 9}})
        self.assertIsNone(system.get_slot_binding("nope"))
        self.assertIsNone(system.get_slot("nope"))

    def test_demo_run(self):
        demo = gm007.demo_run()
        self.assertEqual(demo["damage"]["amount"], 32)
        self.assertTrue(demo["damage"]["is_crit"])
        self.assertEqual(demo["damage"]["shield_absorbed"], 30.0)
        self.assertEqual(demo["view"]["units"][1]["hp"], 178.0)
        self.assertEqual(demo["heal"]["amount_healed"], 0.0)


if __name__ == "__main__":
    unittest.main(verbosity=2)