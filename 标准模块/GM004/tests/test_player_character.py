#!/usr/bin/env python3
"""GM004 玩家角色通用模板 · v2.0 标准包单元测试（纯标准库 unittest）。"""

from __future__ import annotations

import importlib.util
import io
import json
import unittest
from contextlib import redirect_stdout
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAIN = ROOT / "standard" / "python" / "main.py"
SLOT_ADAPTERS = ROOT / "standard" / "python" / "slot_adapters.py"


def _load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(module)
    return module


gm004 = _load_module("gm004_player_main", MAIN)
slot_adapters = _load_module("gm004_slot_adapters", SLOT_ADAPTERS)


def make(**options):
    return gm004.PlayerCharacter(options)


class TestFormatting(unittest.TestCase):
    def test_basis_points(self):
        cases = {
            0: "0%",
            1: "0.01%",
            5: "0.05%",
            100: "1%",
            500: "5%",
            250: "2.5%",
            10000: "100%",
            15000: "150%",
            -250: "-2.5%",
        }
        for value, expected in cases.items():
            self.assertEqual(gm004.format_basis_points(value), expected, value)

    def test_multiplier(self):
        cases = {
            0: "0 倍",
            10000: "1 倍",
            15000: "1.5 倍",
            5000: "0.5 倍",
            250: "0.025 倍",
            -15000: "-1.5 倍",
        }
        for value, expected in cases.items():
            self.assertEqual(gm004.format_multiplier(value), expected, value)

    def test_invalid_format_value_falls_back_zero(self):
        self.assertEqual(gm004.format_basis_points("abc"), "0%")
        self.assertEqual(gm004.format_multiplier(None), "0 倍")


class TestDefaults(unittest.TestCase):
    def test_default_snapshot(self):
        snap = make().snapshot()
        self.assertEqual(snap["name"], "Player")
        self.assertEqual(snap["max_health"], 100)
        self.assertEqual(snap["health"], 100)
        self.assertEqual(snap["max_mana"], 0)
        self.assertEqual(snap["mana"], 0)
        self.assertEqual(snap["score"], 0)
        self.assertFalse(snap["enemy"])
        self.assertFalse(snap["bound"])
        self.assertTrue(snap["alive"])
        self.assertEqual(snap["position"], {"x": 0, "y": 0})
        self.assertIsNone(snap["turn_action"])
        self.assertEqual(snap["status"], {"health": 100, "score": 0})

    def test_default_abilities(self):
        abilities = make().get_abilities(True)
        self.assertEqual([a["name"] for a in abilities], ["Attack", "Inspect"])
        attack, inspect = abilities
        self.assertEqual(attack["kind"], "action")
        self.assertTrue(attack["isAction"])
        self.assertFalse(attack["auto"])
        self.assertFalse(attack["triggerable"])
        self.assertTrue(attack["meta"]["demo"])
        self.assertEqual(inspect["kind"], "sense")
        self.assertFalse(inspect["isAction"])
        self.assertEqual(make().get_effects(), [])

    def test_default_stats_contract(self):
        p = make()
        stats = p.get_stats()
        self.assertEqual(stats["base"], gm004.BASE_DEFAULTS)
        self.assertEqual(stats["bonus"], gm004.BONUS_DEFAULTS)
        final = stats["final"]
        self.assertEqual(final, {
            "attack": 10, "attack_pct": 10000,
            "defense": 5, "defense_pct": 10000,
            "max_health": 100, "max_health_pct": 10000,
            "max_mana": 0, "max_mana_pct": 10000,
            "crit_rate": 500, "crit_damage": 15000,
            "tenacity": 0, "dodge": 0,
        })
        self.assertEqual(stats["rules"], gm004.RULES)

    def test_default_slots(self):
        p = make()
        slots = p.list_slots()
        self.assertEqual(len(slots), 11)
        self.assertEqual([s["key"] for s in slots if s["enabled"]], ["stats"])
        by_key = {s["key"]: s for s in slots}
        self.assertEqual(by_key["stats"]["interface"], "unit.stats")
        self.assertEqual(by_key["stats"]["provider"], "GM003")
        self.assertTrue(by_key["stats"]["bound"])
        self.assertEqual(by_key["movement"]["status"], "ready")
        self.assertEqual(by_key["movement"]["provider"], "GM004 输入适配器")
        self.assertIn("IF-024", by_key["movement"]["note"])
        self.assertFalse(by_key["movement"]["bound"])
        self.assertEqual(by_key["collision"]["interface"], "grid.collision")
        self.assertIsNone(p.get_slot("nope"))

    def test_panel_model_shape(self):
        model = make().get_panel_model()
        for key in ("unit", "stats", "slots", "abilities", "effects", "enabled_slots"):
            self.assertIn(key, model)
        self.assertEqual(model["enabled_slots"], ["stats"])
        self.assertEqual(model["unit"]["name"], "Player")
        self.assertEqual(model["stats"]["final"]["attack"], 10)


class TestOptions(unittest.TestCase):
    def test_identity_and_vitals_options(self):
        p = make(name="冒险者", max_health=120, health=200, max_mana=80, mana=999, score=7, bound=True)
        snap = p.snapshot()
        self.assertEqual(snap["name"], "冒险者")
        self.assertEqual(snap["max_health"], 120)
        self.assertEqual(snap["health"], 120)
        self.assertEqual(snap["max_mana"], 80)
        self.assertEqual(snap["mana"], 80)
        self.assertEqual(snap["score"], 7)
        self.assertTrue(snap["bound"])
        self.assertTrue(snap["alive"])

    def test_zero_health_and_null_position(self):
        p = make(health=0)
        self.assertFalse(p.snapshot()["alive"])
        p2 = make(position=None)
        self.assertIsNone(p2.snapshot()["position"])
        self.assertFalse(p2.snapshot()["alive"])

    def test_stat_options_into_base(self):
        p = make(attack=12, defense=6, max_health=120, max_mana=40, crit_rate=800,
                 crit_damage=17500, tenacity=300, dodge=200)
        stats = p.get_stats()
        self.assertEqual(stats["base"]["attack"], 12)
        self.assertEqual(stats["base"]["defense"], 6)
        self.assertEqual(stats["base"]["max_health"], 120)
        self.assertEqual(stats["base"]["max_mana"], 40)
        self.assertEqual(stats["base"]["crit_rate"], 800)
        self.assertEqual(stats["base"]["crit_damage"], 17500)
        self.assertEqual(stats["base"]["tenacity"], 300)
        self.assertEqual(stats["base"]["dodge"], 200)
        snap = p.snapshot()
        self.assertEqual(snap["max_health"], 120)
        self.assertEqual(snap["max_mana"], 40)

    def test_stats_base_and_bonus_options_override(self):
        p = make(attack=12, statsBase={"attack": 99}, statsBonus={"attack": 3, "attack_bonus_pct": 1000})
        stats = p.get_stats()
        self.assertEqual(stats["base"]["attack"], 99)
        self.assertEqual(stats["bonus"]["attack"], 3)
        self.assertEqual(stats["final"]["attack"], 112)  # (99+3)*1.1=112.2 -> 112
        self.assertEqual(stats["final"]["attack_pct"], 11000)

    def test_enable_slots_option_and_slots_override(self):
        p = make(enableSlots=["movement", "collision"])
        enabled = [s["key"] for s in p.list_slots() if s["enabled"]]
        self.assertEqual(enabled, ["stats", "movement", "collision"])
        p2 = make(slots={"stats": False, "collision": True})
        self.assertIsNone(p2.get_stats())
        self.assertEqual([s["key"] for s in p2.list_slots() if s["enabled"]], ["collision"])

    def test_stats_disabled_then_enabled_uses_original_options(self):
        p = make(slots={"stats": False}, attack=20, statsBase={"attack": 30}, max_health=150)
        self.assertIsNone(p.get_stats())
        p.enable_slot("stats")
        self.assertEqual(p.get_stats()["base"]["attack"], 30)
        self.assertEqual(p.snapshot()["max_health"], 150)

    def test_abilities_option_replaces_defaults(self):
        p = make(abilities=[{"name": "Slash", "kind": "action", "description": "斩"}])
        self.assertEqual([a["name"] for a in p.get_abilities(False)], ["Slash"])
        self.assertEqual(make(abilities=[]).get_abilities(False), [])

    def test_position_numbers(self):
        p = make(position={"x": 3, "y": 4})
        self.assertEqual(p.snapshot()["position"], {"x": 3, "y": 4})
        self.assertTrue(p.snapshot()["alive"])


class TestStats(unittest.TestCase):
    def test_add_stats_bonus_and_formats(self):
        p = make()
        next_stats = p.add_stats_bonus({
            "attack": 8, "defense": 4, "max_health": 20,
            "attack_bonus_pct": 1000, "defense_bonus_pct": 500, "max_health_bonus_pct": 500,
            "crit_rate": 300, "crit_damage": 2500, "dodge": 200,
        })
        final = next_stats["final"]
        self.assertEqual(final["attack"], 20)       # (10+8)*1.1=19.8 -> 20
        self.assertEqual(final["attack_pct"], 11000)
        self.assertEqual(final["defense"], 9)       # (5+4)*1.05=9.45 -> 9
        self.assertEqual(final["max_health"], 126)  # (100+20)*1.05=126
        self.assertEqual(final["crit_rate"], 800)
        self.assertEqual(final["crit_damage"], 17500)
        self.assertEqual(final["dodge"], 200)
        self.assertEqual(p.snapshot()["max_health"], final["max_health"])

    def test_max_health_percentage_rounding(self):
        p = make()
        stats = p.set_stats_bonus({"max_health_bonus_pct": 500})
        # 100 * 1.05 = 105
        self.assertEqual(stats["final"]["max_health"], 105)
        stats = p.add_stats_bonus({"max_health": 20})
        # (100+20)*1.05=126
        self.assertEqual(stats["final"]["max_health"], 126)
        self.assertEqual(p.snapshot()["health"], 100)  # 上限提高不会自动回血，当前生命保持不变

    def test_sync_vitals_keeps_health_and_clamps(self):
        p = make(max_health=120)
        p.dispatch({"type": "damage", "amount": 30})
        self.assertEqual(p.snapshot()["health"], 90)
        p.set_stats_bonus({"max_health": -100})
        self.assertEqual(p.snapshot()["max_health"], 20)
        self.assertEqual(p.snapshot()["health"], 20)  # 夹到新上限
        p.set_stats_bonus({"max_health": -20})
        self.assertEqual(p.snapshot()["max_health"], 100)
        self.assertEqual(p.snapshot()["health"], 20)  # 上限变大不改当前生命

    def test_caps_and_crit_damage(self):
        p = make()
        stats = p.set_stats_bonus({"crit_rate": 20000, "tenacity": 15000, "dodge": -500, "crit_damage": -30000})
        final = stats["final"]
        self.assertEqual(final["crit_rate"], 10000)
        self.assertEqual(final["tenacity"], 10000)
        self.assertEqual(final["dodge"], 0)
        self.assertEqual(final["crit_damage"], 0)

    def test_crit_damage_can_exceed_10000(self):
        p = make(crit_damage=15000)
        stats = p.set_stats_bonus({"crit_damage": 5000})
        self.assertEqual(stats["final"]["crit_damage"], 20000)

    def test_set_stats_base(self):
        p = make()
        stats = p.set_stats_base({"attack": 15, "max_health": 180, "ignored": 999})
        self.assertEqual(stats["base"]["attack"], 15)
        self.assertEqual(stats["base"]["max_health"], 180)
        self.assertEqual(p.snapshot()["max_health"], 180)
        self.assertEqual(p.snapshot()["health"], 100)

    def test_stats_events_carry_prev_and_next(self):
        p = make()
        p.drain_events()
        p.set_stats_base({"attack": 11})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "stats_changed")
        self.assertEqual(ev["payload"]["reason"], "set_base")
        self.assertEqual(ev["payload"]["prev"]["final"]["attack"], 10)
        self.assertEqual(ev["payload"]["next"]["final"]["attack"], 11)

    def test_stats_error_when_slot_disabled(self):
        p = make(slots={"stats": False})
        with self.assertRaises(ValueError):
            p.set_stats_base({"attack": 1})
        with self.assertRaises(ValueError):
            p.set_stats_bonus({"attack": 1})
        with self.assertRaises(ValueError):
            p.add_stats_bonus({"attack": 1})

    def test_disable_stats_syncs_then_stops(self):
        p = make(max_health=100)
        p.set_stats_bonus({"max_health": 50})
        self.assertEqual(p.snapshot()["max_health"], 150)
        p.disable_slot("stats")
        self.assertEqual(p.snapshot()["max_health"], 150)  # 关闭前同步
        self.assertIsNone(p.get_stats())
        self.assertEqual(p.snapshot()["max_health"], 150)  # 关闭后不再改
        p.enable_slot("stats")
        self.assertEqual(p.snapshot()["max_health"], 150)  # 加成仍保留
        self.assertEqual(p.get_stats()["bonus"]["max_health"], 50)

    def test_slot_enable_disable_events_and_return(self):
        p = make()
        p.drain_events()
        p.drain_events()
        slots = p.enable_slot("collision")
        self.assertEqual(len(slots), 11)
        self.assertTrue(next(s for s in slots if s["key"] == "collision")["enabled"])
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "slot_changed")
        self.assertEqual(ev["payload"], {
            "key": "collision", "enabled": True,
            "interface": "grid.collision", "status": "ready",
        })
        # 重复启用不发事件
        p.drain_events()
        p.enable_slot("collision")
        self.assertEqual(p.drain_events(), [])
        p.disable_slot("collision")
        self.assertEqual(p.drain_events()[-1]["payload"]["enabled"], False)
        with self.assertRaises(ValueError):
            p.enable_slot("nope")
        with self.assertRaises(ValueError):
            p.disable_slot("nope")


class TestSlotWiring(unittest.TestCase):
    def test_stats_builtin_adapter_binding_and_invoke(self):
        p = make()
        binding = p.get_slot_binding("stats")
        self.assertEqual(binding, {
            "key": "stats", "interface": "unit.stats", "provider": "GM003",
            "enabled": True, "bound": True,
            "methods": ["addBonus", "get", "setBase", "setBonus", "snapshot"],
        })
        p.drain_events()
        res = p.invoke_slot("stats", "addBonus", [{"attack": 2}])
        self.assertEqual(res["ok"], True)
        self.assertEqual(res["key"], "stats")
        self.assertEqual(res["method"], "addBonus")
        self.assertEqual(res["result"]["final"]["attack"], 12)
        self.assertEqual(p.drain_events()[-1]["payload"], {
            "key": "stats", "interface": "unit.stats", "method": "addBonus",
        })
        # 旧的控制方法仍可用
        self.assertEqual(p.get_stats()["final"]["attack"], 12)

    def test_bind_enable_invoke_disable_unbind_movement(self):
        adapter = slot_adapters.PlayerInputAdapter({"speed": 180})
        p = make()
        self.assertIsNone(p.get_slot_binding("nope"))
        self.assertEqual(p.drain_events(), [])
        slots = p.bind_slot("movement", adapter)
        self.assertTrue(next(s for s in slots if s["key"] == "movement")["bound"])
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "slot_bound")
        self.assertEqual(ev["payload"], {
            "key": "movement", "interface": "player.input", "provider": "GM004 输入适配器",
            "methods": ["drain_events", "get_state", "jump", "move_to", "release_jump",
                        "reset_jump", "set_facing", "set_grounded", "set_input",
                        "set_jump_config", "set_jump_profile", "set_path",
                        "set_selected", "stop", "tick"],
        })
        # 未启用时拒绝调用
        with self.assertRaises(ValueError):
            p.invoke_slot("movement", "set_input", [{"move_x": 1}])
        p.enable_slot("movement")
        p.drain_events()
        res = p.invoke_slot("movement", "set_input", [{"move_x": 1.5, "move_y": -0.2, "facing": "right"}])
        self.assertEqual(res["ok"], True)
        self.assertEqual(res["result"]["move_x"], 1)
        self.assertEqual(res["result"]["move_y"], -0.2)
        self.assertEqual(res["result"]["facing"], "right")
        self.assertTrue(res["result"]["moving"])
        self.assertEqual(res["result"]["speed"], 180)
        self.assertEqual(p.drain_events()[-1]["payload"], {
            "key": "movement", "interface": "player.input", "method": "set_input",
        })
        # 禁用保留绑定但拒绝调用，重新启用后恢复
        p.disable_slot("movement")
        self.assertTrue(p.get_slot_binding("movement")["bound"])
        with self.assertRaises(ValueError):
            p.invoke_slot("movement", "get_state")
        p.enable_slot("movement")
        self.assertEqual(p.invoke_slot("movement", "get_state")["result"]["speed"], 180)
        p.drain_events()
        slots = p.unbind_slot("movement")
        self.assertFalse(next(s for s in slots if s["key"] == "movement")["bound"])
        self.assertEqual(p.drain_events()[-1]["payload"], {
            "key": "movement", "interface": "player.input",
        })
        with self.assertRaises(ValueError):
            p.invoke_slot("movement", "get_state")

    def test_move_to_path_stop_and_facing(self):
        adapter = slot_adapters.PlayerInputAdapter({"speed": 200})
        p = make()
        p.enable_slot("movement", adapter)
        state = p.invoke_slot("movement", "move_to", [{"x": 3, "y": 4}])["result"]
        self.assertEqual(state["target_position"], {"x": 3, "y": 4})
        self.assertTrue(state["moving"])
        state = p.invoke_slot("movement", "set_path", [[{"x": 1, "y": 2}, {"x": 3, "y": 4}]])["result"]
        self.assertEqual(state["path"], [{"x": 1, "y": 2}, {"x": 3, "y": 4}])
        self.assertTrue(state["moving"])
        state = p.invoke_slot("movement", "stop")["result"]
        self.assertFalse(state["moving"])
        self.assertIsNone(state["target_position"])
        state = p.invoke_slot("movement", "set_facing", ["left"])["result"]
        self.assertEqual(state["facing"], "left")
        with self.assertRaises(ValueError):
            p.invoke_slot("movement", "set_facing", ["north"])
        state = p.invoke_slot("movement", "set_selected", [False])["result"]
        self.assertFalse(state["selected"])
        state = p.invoke_slot("movement", "set_input", [{"move_x": 1, "is_sitting": True}])["result"]
        self.assertFalse(state["moving"])
        self.assertTrue(state["is_sitting"])

    def test_options_slot_adapters_and_dispatch(self):
        adapter = slot_adapters.PlayerInputAdapter({"speed": 150})
        p = make(slotAdapters={"movement": adapter})
        self.assertEqual(p.drain_events(), [])
        self.assertTrue(p.get_slot_binding("movement")["bound"])
        self.assertFalse(p.get_slot_binding("movement")["enabled"])
        res = p.dispatch({"type": "enableSlot", "key": "movement"})
        self.assertTrue(next(s for s in res["slots"] if s["key"] == "movement")["enabled"])
        res = p.dispatch({"type": "invokeSlot", "key": "movement", "method": "move_to", "args": [5, 6]})
        self.assertEqual(res["result"]["target_position"], {"x": 5, "y": 6})
        res = p.dispatch({"type": "unbindSlot", "key": "movement"})
        self.assertFalse(next(s for s in res["slots"] if s["key"] == "movement")["bound"])
        p2 = make()
        res = p2.dispatch({"type": "bindSlot", "key": "collision", "adapter": {"ping": lambda value: value + 1}})
        self.assertTrue(next(s for s in res["slots"] if s["key"] == "collision")["bound"])
        p2.dispatch({"type": "enableSlot", "key": "collision"})
        self.assertEqual(p2.dispatch({"type": "invokeSlot", "key": "collision", "method": "ping", "args": [4]})["result"], 5)

    def test_slot_wiring_errors(self):
        p = make()
        adapter = slot_adapters.PlayerInputAdapter()
        with self.assertRaises(ValueError):
            p.bind_slot("nope", adapter)
        with self.assertRaises(TypeError):
            p.bind_slot("movement", None)
        p.enable_slot("movement", adapter)
        with self.assertRaises(ValueError):
            p.invoke_slot("movement", "nope")
        with self.assertRaises(ValueError):
            p.invoke_slot("movement", "")
        with self.assertRaises(TypeError):
            p.invoke_slot("movement", "get_state", {"bad": 1})
        with self.assertRaises(ValueError):
            p.invoke_slot("nope", "get_state")
        with self.assertRaises(ValueError):
            p.unbind_slot("nope")
        self.assertFalse(next(s for s in p.unbind_slot("collision") if s["key"] == "collision")["bound"])  # 未绑定直接返回

    def test_stats_adapter_can_be_overridden(self):
        calls = []
        adapter = {"addBonus": lambda patch: calls.append(patch) or {"custom": True}}
        p = make(slotAdapters={"stats": adapter})
        self.assertEqual(p.get_slot_binding("stats")["methods"], ["addBonus"])
        res = p.invoke_slot("stats", "addBonus", [{"attack": 9}])
        self.assertEqual(res["result"], {"custom": True})
        self.assertEqual(calls, [{"attack": 9}])


class TestAbilities(unittest.TestCase):
    def test_register_ability_and_duplicate(self):
        p = make()
        abilities = p.register_ability("Charge", {"kind": "action", "description": "冲锋"})
        names = [a["name"] for a in abilities]
        self.assertIn("Charge", names)
        with self.assertRaises(ValueError):
            p.register_ability("Attack")
        # 默认不抛错时覆盖
        p.register_ability("Attack", {"kind": "sense", "description": "新攻击"}, False)
        attack = next(a for a in p.get_abilities(False) if a["name"] == "Attack")
        self.assertEqual(attack["kind"], "sense")
        self.assertFalse(attack["isAction"])

    def test_register_ability_name_fallback_and_empty(self):
        p = make()
        abilities = p.register_ability("", {"name": "Fallback", "kind": "action"})
        self.assertIn("Fallback", [a["name"] for a in abilities])
        with self.assertRaises(ValueError):
            p.register_ability("   ")

    def test_remove_ability(self):
        p = make()
        abilities = p.remove_ability("Attack")
        self.assertNotIn("Attack", [a["name"] for a in abilities])
        with self.assertRaises(ValueError):
            p.remove_ability("Attack")

    def test_meta_is_copied(self):
        p = make()
        meta = {"x": 1}
        p.register_ability("Meta", {"meta": meta})
        meta["x"] = 9
        entry = next(a for a in p.get_abilities(False) if a["name"] == "Meta")
        self.assertEqual(entry["meta"], {"x": 1})

    def test_get_abilities_sorting_and_buff_entries(self):
        p = make()
        p.add_buff("Rage", {"description": "愤怒"})
        entries = p.get_abilities(True)
        self.assertEqual([e["name"] for e in entries], ["Attack", "Inspect", "Rage"])
        rage = entries[2]
        self.assertEqual(rage["kind"], "buff")
        self.assertFalse(rage["isAction"])
        self.assertTrue(rage["auto"])
        self.assertTrue(rage["triggerable"])
        self.assertEqual(rage["meta"], {})
        self.assertNotIn("Rage", [e["name"] for e in p.get_abilities(False)])


class TestBuff(unittest.TestCase):
    def test_add_buff_defaults_and_event(self):
        p = make()
        p.drain_events()
        effects = p.add_buff("Rage", {"description": "每回合加攻"})
        self.assertEqual(effects, [{"name": "Rage", "description": "每回合加攻",
                                    "auto": True, "triggerable": True}])
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "buff_added")
        self.assertEqual(ev["payload"], {"name": "Rage", "auto": True, "triggerable": True})

    def test_add_buff_false_flags_and_trim_name(self):
        p = make()
        effects = p.add_buff("  Rage  ", {"auto": False, "triggerable": False})
        self.assertEqual(effects[0]["name"], "Rage")
        self.assertFalse(effects[0]["auto"])
        self.assertFalse(effects[0]["triggerable"])
        with self.assertRaises(ValueError):
            p.add_buff("   ")

    def test_trigger_buff_manual(self):
        p = make()
        seen = {}

        def on_trigger(ctx):
            seen["name"] = ctx["name"]
            seen["is_player"] = isinstance(ctx["character"], gm004.PlayerCharacter)
            return {"bonus": 5}

        p.add_buff("Rage", {"trigger": on_trigger, "triggerable": True})
        p.drain_events()
        result = p.trigger_buff("Rage")
        self.assertEqual(result, {"ok": True, "name": "Rage", "result": {"bonus": 5}})
        self.assertEqual(seen, {"name": "Rage", "is_player": True})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "buff_triggered")
        self.assertEqual(ev["payload"]["result"], {"bonus": 5})

    def test_trigger_buff_without_callback_and_missing(self):
        p = make()
        p.add_buff("Passive")
        self.assertEqual(p.trigger_buff("Passive"), {"ok": True, "name": "Passive", "result": None})
        with self.assertRaises(ValueError):
            p.trigger_buff("Nope")

    def test_remove_buff_and_missing(self):
        p = make()
        p.add_buff("Rage")
        self.assertEqual(p.remove_buff("Rage"), [])
        self.assertEqual(p.drain_events()[-1]["type"], "buff_removed")
        with self.assertRaises(ValueError):
            p.remove_buff("Rage")

    def test_buff_on_turn_via_pass_turn_alias(self):
        p = make()
        p.add_buff("Rage", {"passTurn": lambda ctx: {"tick": 1}})
        result = p.perform_turn()
        self.assertEqual(result["results"], [{"type": "buff", "name": "Rage", "result": {"tick": 1}}])


class TestTurns(unittest.TestCase):
    def test_choose_action_errors(self):
        p = make()
        with self.assertRaises(ValueError):
            p.choose_action("Inspect")
        with self.assertRaises(ValueError):
            p.choose_action("Nope")

    def test_choose_action_and_perform_turn(self):
        p = make()
        p.drain_events()
        res = p.choose_action("Attack", {"target": "dummy"})
        self.assertEqual(res, {"ok": True, "queued": True, "name": "Attack"})
        snap = p.snapshot()
        self.assertEqual(snap["turn_action"], {"name": "Attack", "args": {"target": "dummy"}})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "ability_selected")
        self.assertEqual(ev["payload"]["args"], {"target": "dummy"})
        turn = p.perform_turn()
        self.assertEqual(turn, {"ok": True, "turn": 1, "results": [
            {"type": "action", "name": "Attack", "args": {"target": "dummy"}},
        ]})
        events = p.drain_events()
        self.assertEqual([e["type"] for e in events], ["ability_used", "turn_performed"])
        self.assertEqual(events[0]["payload"]["kind"], "action")
        self.assertEqual(p.snapshot()["turn_action"], None)

    def test_perform_turn_auto_buffs_sorted_and_manual_skipped(self):
        p = make()
        p.add_buff("Zeta", {"passTurn": lambda ctx: {"z": 1}})
        p.add_buff("Alpha", {"onTurn": lambda ctx: {"a": 1}})
        p.add_buff("Manual", {"auto": False})
        turn = p.perform_turn()
        self.assertEqual([r["name"] for r in turn["results"]], ["Alpha", "Zeta"])
        self.assertEqual(turn["turn"], 1)

    def test_perform_turn_dead_skips(self):
        p = make(health=0)
        p.drain_events()
        turn = p.perform_turn()
        self.assertEqual(turn, {"ok": False, "reason": "dead", "turn": 0, "results": []})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "turn_performed")
        self.assertEqual(ev["payload"], {"turn": 0, "results": [], "skipped": "dead"})
        self.assertEqual(p.snapshot()["status"]["health"], 0)

    def test_choose_action_dead_and_bound(self):
        p = make(health=0)
        self.assertEqual(p.choose_action("Attack"), {"ok": False, "reason": "dead"})
        p2 = make(bound=True)
        p2.drain_events()
        self.assertEqual(p2.choose_action("Attack"), {"ok": False, "reason": "bound", "idle": True})
        self.assertEqual(p2.drain_events()[-1]["type"], "idle")

    def test_bind_after_choose_causes_idle_in_perform_turn(self):
        p = make()
        p.choose_action("Attack")
        p.dispatch({"type": "bind"})
        p.drain_events()
        turn = p.perform_turn()
        self.assertEqual(turn["results"], [])
        events = p.drain_events()
        self.assertEqual(events[0]["type"], "idle")
        self.assertEqual(events[1]["type"], "turn_performed")
        self.assertIsNone(p.snapshot()["turn_action"])

    def test_use_ability_sense_immediate_and_buff_manual(self):
        p = make()
        p.drain_events()
        res = p.use_ability("Inspect", {"radius": 2})
        self.assertEqual(res, {"ok": True, "immediate": True, "name": "Inspect", "kind": "sense"})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["type"], "ability_used")
        self.assertEqual(ev["payload"], {"name": "Inspect", "kind": "sense", "args": {"radius": 2}})
        self.assertIsNone(p.snapshot()["turn_action"])

        p.add_buff("Rage", {"trigger": lambda ctx: {"ok": 1}})
        res = p.use_ability("Rage")
        self.assertEqual(res, {"ok": True, "name": "Rage", "result": {"ok": 1}})

    def test_use_ability_action_queues(self):
        p = make()
        res = p.use_ability("Attack", {"x": 1})
        self.assertEqual(res, {"ok": True, "queued": True, "name": "Attack"})
        with self.assertRaises(ValueError):
            p.use_ability("Nope")


class TestDispatch(unittest.TestCase):
    def test_damage_and_heal_events_and_alive(self):
        p = make()
        p.drain_events()
        res = p.dispatch({"type": "damage", "amount": 150})
        self.assertEqual(res, {"ok": True, "health": 0, "alive": False})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["payload"], {"reason": "damage", "amount": 150, "health": 0, "alive": False})
        # 治疗可救回（位置默认存在）
        res = p.dispatch({"type": "heal", "amount": 30})
        self.assertEqual(res, {"ok": True, "health": 30, "alive": True})
        ev = p.drain_events()[-1]
        self.assertEqual(ev["payload"], {"reason": "heal", "amount": 30, "health": 30, "alive": True})
        # 负伤害/治疗按 0 处理，仍发事件
        p.dispatch({"type": "damage", "amount": -5})
        self.assertEqual(p.snapshot()["health"], 30)
        p.dispatch({"type": "heal", "amount": 999})
        self.assertEqual(p.snapshot()["health"], 100)

    def test_set_health_and_mana_aliases(self):
        p = make(max_mana=50, mana=10)
        self.assertEqual(p.dispatch({"type": "setHealth", "value": -10})["health"], 0)
        self.assertEqual(p.dispatch({"type": "setHealth", "value": 999})["health"], 100)
        self.assertEqual(p.dispatch({"type": "setMana", "value": 30})["mana"], 30)
        self.assertEqual(p.dispatch({"type": "set_mana", "mana": 999})["mana"], 50)
        self.assertEqual(p.dispatch({"type": "mana", "value": -2})["mana"], 0)
        self.assertEqual(p.dispatch({"type": "setMana", "value": 12})["max_mana"], 50)

    def test_points(self):
        p = make(score=5)
        self.assertEqual(p.dispatch({"type": "earnPoints", "points": 3})["score"], 8)
        self.assertEqual(p.dispatch({"type": "earnPoints"})["score"], 9)
        self.assertEqual(p.dispatch({"type": "losePoints", "points": 4})["score"], 5)
        self.assertEqual(p.dispatch({"type": "losePoints"})["score"], 4)
        ev = p.drain_events()[-1]
        self.assertEqual(ev["payload"], {"reason": "lose", "points": 1, "score": 4})

    def test_position_and_bind(self):
        p = make()
        res = p.dispatch({"type": "setPosition", "position": {"x": 2, "y": 3}})
        self.assertEqual(res, {"ok": True, "position": {"x": 2, "y": 3}, "alive": True})
        res = p.dispatch({"type": "setPosition", "position": None})
        self.assertEqual(res, {"ok": True, "position": None, "alive": False})
        res = p.dispatch({"type": "setPosition", "position": {"x": 0, "y": 0}})
        self.assertTrue(res["alive"])
        self.assertEqual(p.dispatch({"type": "bind"})["bound"], True)
        self.assertEqual(p.dispatch({"type": "bind", "value": False})["bound"], False)
        self.assertEqual(p.dispatch({"type": "bind", "value": True})["bound"], True)
        self.assertEqual(p.dispatch({"type": "unbind"})["bound"], False)

    def test_dispatch_buff_lifecycle(self):
        p = make()
        res = p.dispatch({"type": "addBuff", "name": "Rage", "description": "自动", "auto": True,
                          "triggerable": True, "passTurn": lambda ctx: {"t": 1},
                          "trigger": lambda ctx: {"tr": 2}})
        self.assertEqual([e["name"] for e in res["effects"]], ["Rage"])
        self.assertEqual(p.dispatch({"type": "triggerEffect", "name": "Rage"})["result"], {"tr": 2})
        self.assertEqual(p.dispatch({"type": "removeBuff", "name": "Rage"})["effects"], [])
        with self.assertRaises(ValueError):
            p.dispatch({"type": "triggerBuff", "name": "Rage"})

    def test_dispatch_register_ability(self):
        p = make()
        res = p.dispatch({"type": "registerAbility", "name": "Dash", "kind": "sense", "description": "冲刺"})
        self.assertTrue(res["ok"])
        dash = next(a for a in p.get_abilities(False) if a["name"] == "Dash")
        self.assertEqual(dash["kind"], "sense")
        with self.assertRaises(ValueError):
            p.dispatch({"type": "registerAbility", "name": "Dash"})

    def test_dispatch_slots_and_stats(self):
        p = make()
        res = p.dispatch({"type": "enableSlot", "key": "collision"})
        self.assertEqual(len(res["slots"]), 11)
        res = p.dispatch({"type": "disableSlot", "key": "collision"})
        self.assertFalse(next(s for s in res["slots"] if s["key"] == "collision")["enabled"])
        res = p.dispatch({"type": "setStatsBase", "patch": {"attack": 20}})
        self.assertEqual(res["stats"]["base"]["attack"], 20)
        res = p.dispatch({"type": "setStatsBonus", "patch": {"attack_bonus_pct": 500}})
        self.assertEqual(res["stats"]["final"]["attack"], 21)
        res = p.dispatch({"type": "addStatsBonus", "patch": {"attack": 1}})
        self.assertEqual(res["stats"]["final"]["attack"], 22)

    def test_dispatch_errors(self):
        p = make()
        with self.assertRaises(ValueError):
            p.dispatch({})
        with self.assertRaises(ValueError):
            p.dispatch({"type": "unknownThing"})
        with self.assertRaises(TypeError):
            p.dispatch({"type": "damage", "amount": "abc"})


class TestEventsAndIsolation(unittest.TestCase):
    def test_subscribe_and_unsubscribe(self):
        p = make()
        seen = []
        unsub = p.subscribe(lambda ev: seen.append(ev["type"]))
        p.dispatch({"type": "damage", "amount": 1})
        self.assertEqual(seen, ["health_changed"])
        unsub()
        p.dispatch({"type": "damage", "amount": 1})
        self.assertEqual(seen, ["health_changed"])

    def test_subscriber_exception_isolated(self):
        p = make()
        seen = []
        p.subscribe(lambda ev: (_ for _ in ()).throw(RuntimeError("boom")))
        p.subscribe(lambda ev: seen.append(ev["type"]))
        p.dispatch({"type": "damage", "amount": 1})
        self.assertEqual(seen, ["health_changed"])
        self.assertEqual(len(p.drain_events()), 1)

    def test_drain_events_clears_and_returns_copies(self):
        p = make()
        p.dispatch({"type": "damage", "amount": 1})
        events = p.drain_events()
        self.assertEqual(len(events), 1)
        events[0]["payload"]["health"] = 999
        p.dispatch({"type": "damage", "amount": 1})
        fresh = p.drain_events()
        self.assertEqual(fresh[0]["payload"]["health"], 98)
        self.assertEqual(p.drain_events(), [])

    def test_snapshot_copy_isolation(self):
        p = make()
        snap = p.snapshot()
        snap["name"] = "Hacked"
        snap["position"]["x"] = 99
        snap["abilities"].append({"name": "Fake"})
        fresh = p.snapshot()
        self.assertEqual(fresh["name"], "Player")
        self.assertEqual(fresh["position"]["x"], 0)
        self.assertEqual(len(fresh["abilities"]), 2)

    def test_get_status_and_version(self):
        p = make(score=9)
        self.assertEqual(p.get_status(), {"health": 100, "score": 9})
        self.assertEqual(p.version, "0.2.0")


class TestRuntimeAndCli(unittest.TestCase):
    def test_init_runtime_facade(self):
        runtime = gm004.init({"name": "Runner", "max_mana": 50, "mana": 10, "seed": 42, "position": {"x": 1, "y": 2}})
        self.assertEqual(runtime.seed, 42)
        self.assertEqual(runtime.tick(0.1), {"ok": True, "tick": 0})
        res = runtime.dispatch({"type": "setMana", "value": 25})
        self.assertEqual(res["mana"], 25)
        self.assertEqual(runtime.drain_events()[-1]["type"], "mana_changed")
        self.assertEqual(runtime.drainEvents(), [])
        self.assertEqual(runtime.getPanelModel()["unit"]["name"], "Runner")
        self.assertEqual(runtime.get_panel_model()["unit"]["position"], {"x": 1, "y": 2})

    def test_register_hook(self):
        events = []
        class Ctx:
            def emit(self, name, payload):
                events.append((name, payload))
        meta = gm004.register(Ctx())
        self.assertEqual(meta["module"], "player.unit")
        self.assertEqual(meta["provides"], ["player.unit", "player.buff"])
        self.assertEqual(meta["entry"], "PlayerCharacter")
        self.assertEqual(meta["runtime"], "PlayerRuntime")
        self.assertEqual(events[0][0], "module.ready")
        self.assertEqual(events[0][1]["module_id"], "generic:player-character")
        self.assertEqual(len(events[0][1]["slots"]), 11)

    def test_demo_run(self):
        out = gm004.demo_run()
        self.assertEqual(out["schema"], "gameplug.module/2.0")
        self.assertEqual(out["module_id"], "generic:player-character")
        self.assertEqual(out["version"], "1.1.0")
        self.assertIn("panel", out)
        self.assertEqual(out["snapshot"]["mana"], 45)
        self.assertIn("Rage", [e["name"] for e in out["snapshot"]["effects"]])
        types = [ev["type"] for ev in out["events"]]
        self.assertIn("buff_pass_turn", types)
        self.assertIn("turn_performed", types)
        self.assertIn("buff_triggered", types)

    def test_cli_demo_and_run(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            self.assertEqual(gm004.main(["demo"]), 0)
        data = json.loads(buf.getvalue())
        self.assertEqual(data["module_id"], "generic:player-character")

        commands = json.dumps([
            {"type": "chooseAction", "name": "Attack", "args": {"target": "x"}},
            {"type": "performTurn"},
            {"type": "damage", "amount": 15},
        ])
        buf = io.StringIO()
        with redirect_stdout(buf):
            code = gm004.main(["run", "--name", "CLI", "--max-health", "80", "--max-mana", "30",
                               "--mana", "10", "--position", '{"x": 2, "y": 3}',
                               "--enable-slots", "collision", "--commands", commands])
        self.assertEqual(code, 0)
        out = json.loads(buf.getvalue())
        self.assertEqual(out["schema"], "gameplug.module/2.0")
        self.assertEqual(len(out["steps"]), 3)
        self.assertEqual(out["snapshot"]["name"], "CLI")
        self.assertEqual(out["snapshot"]["health"], 65)
        self.assertEqual(out["steps"][1]["result"]["turn"], 1)
        self.assertEqual(out["steps"][2]["result"]["health"], 65)


class TestPlayerJump(unittest.TestCase):
    """movement 适配器 v1.1 通用跳跃：预设、弧线、可变跳高、多段跳、土狼时间、输入缓冲、槽位调用。"""

    def test_jump_presets_and_defaults(self):
        a = slot_adapters.PlayerInputAdapter()
        self.assertEqual(a.get_state()["jump_profile"], "platformer")
        self.assertEqual(a.get_state()["gravity"], 2000)
        self.assertEqual(a.get_state()["jump_velocity"], 720)
        self.assertTrue(a.get_state()["variable_jump"])
        self.assertTrue(a.get_state()["is_grounded"])
        self.assertEqual(a.get_state()["jumps_remaining"], 1)
        self.assertEqual(a.get_state()["jump_phase"], "grounded")

        racer = slot_adapters.PlayerInputAdapter({"jump_profile": "side_racer"}).get_state()
        self.assertEqual(racer["jump_profile"], "side_racer")
        self.assertFalse(racer["variable_jump"])
        self.assertEqual(racer["gravity"], 2600)
        self.assertEqual(racer["jump_velocity"], 780)
        self.assertAlmostEqual(racer["coyote_time"], 0.06)
        rpg = slot_adapters.PlayerInputAdapter({"jump_profile": "side_rpg"}).get_state()
        self.assertEqual(rpg["jump_profile"], "side_rpg")
        self.assertTrue(rpg["variable_jump"])
        self.assertEqual(rpg["gravity"], 2200)
        self.assertEqual(rpg["jump_velocity"], 640)

        custom = slot_adapters.PlayerInputAdapter({"jump_profile": "side_racer", "max_jumps": 2})
        self.assertEqual(custom.get_state()["jump_profile"], "custom")
        self.assertEqual(custom.get_state()["max_jumps"], 2)
        self.assertEqual(custom.get_state()["gravity"], 2600)

        with self.assertRaises(ValueError):
            slot_adapters.PlayerInputAdapter({"jump_profile": "nope"})
        with self.assertRaises(ValueError):
            slot_adapters.PlayerInputAdapter({"jump_config": {"unknown": 1}})
        with self.assertRaises(ValueError):
            slot_adapters.PlayerInputAdapter({"max_jumps": 0})
        with self.assertRaises(TypeError):
            slot_adapters.PlayerInputAdapter({"variable_jump": "yes"})

    def test_jump_arc_apex_and_landing(self):
        a = slot_adapters.PlayerInputAdapter()
        s = a.jump()
        self.assertEqual(s["jump_phase"], "rising")
        self.assertEqual(s["vertical_velocity"], 720)
        self.assertEqual(s["jumps_used"], 1)
        self.assertEqual(s["jumps_remaining"], 0)
        self.assertFalse(s["is_grounded"])
        self.assertEqual(a.drain_events()[0]["type"], "jump_started")
        for _ in range(300):
            s = a.tick(1 / 120)
            if s["is_grounded"]:
                break
        self.assertTrue(s["is_grounded"])
        self.assertEqual(s["height"], 0)
        self.assertEqual(s["jumps_remaining"], 1)
        self.assertEqual(s["last_jump_result"], "landed")
        events = a.drain_events()
        types = [ev["type"] for ev in events]
        self.assertIn("jump_apex", types)
        self.assertIn("jump_landed", types)
        apex = next(ev for ev in events if ev["type"] == "jump_apex")
        landed = next(ev for ev in events if ev["type"] == "jump_landed")
        self.assertAlmostEqual(apex["payload"]["height"], 129.6, delta=1.0)
        self.assertAlmostEqual(landed["payload"]["max_height"], 129.6, delta=1.0)
        self.assertAlmostEqual(landed["payload"]["air_time"], 0.72, delta=0.05)
        self.assertAlmostEqual(a.get_state()["last_max_height"], 129.6, delta=1.0)

    def test_variable_jump_cut_and_fixed_profile(self):
        full = slot_adapters.PlayerInputAdapter()
        full.jump()
        for _ in range(300):
            if full.tick(1 / 120)["is_grounded"]:
                break
        full_events = full.drain_events()
        full_height = next(ev["payload"]["max_height"] for ev in full_events if ev["type"] == "jump_landed")

        cut = slot_adapters.PlayerInputAdapter()
        cut.jump()
        cut.tick(0.05)
        s = cut.release_jump()
        self.assertAlmostEqual(s["vertical_velocity"], (720 - 2000 * 0.05) * 0.45, places=6)
        cut_events = cut.drain_events()
        cut_evt = next(ev for ev in cut_events if ev["type"] == "jump_cut")
        self.assertAlmostEqual(cut_evt["payload"]["multiplier"], 0.45)
        for _ in range(300):
            if cut.tick(1 / 120)["is_grounded"]:
                break
        cut_height = next(ev["payload"]["max_height"] for ev in cut.drain_events() if ev["type"] == "jump_landed")
        self.assertLess(cut_height, full_height - 20)

        racer = slot_adapters.PlayerInputAdapter({"jump_profile": "side_racer"})
        racer.jump()
        racer.tick(0.05)
        racer.drain_events()
        vy_before = racer.get_state()["vertical_velocity"]
        after = racer.release_jump()
        self.assertEqual(after["vertical_velocity"], vy_before)
        self.assertFalse(after["jump_held"])
        self.assertEqual([ev["type"] for ev in racer.drain_events()], [])

    def test_air_jumps_and_denied(self):
        a = slot_adapters.PlayerInputAdapter({"max_jumps": 2, "jump_buffer": 0})
        self.assertEqual(a.get_state()["jumps_remaining"], 2)
        a.jump()
        a.tick(0.1)
        s = a.jump()
        self.assertEqual(s["jumps_used"], 2)
        self.assertEqual(s["jumps_remaining"], 0)
        self.assertEqual(s["last_jump_result"], "air_jump")
        events = a.drain_events()
        self.assertIn("air_jump", [ev["type"] for ev in events])
        air_evt = next(ev for ev in events if ev["type"] == "air_jump")
        self.assertAlmostEqual(air_evt["payload"]["vertical_velocity"], 720)
        a.tick(0.05)
        s = a.jump()
        self.assertEqual(s["last_jump_result"], "denied_no_jumps")
        rejected = a.drain_events()
        self.assertEqual(rejected[-1]["type"], "jump_rejected")
        self.assertEqual(rejected[-1]["payload"], {"reason": "no_jumps"})
        for _ in range(400):
            if a.tick(1 / 120)["is_grounded"]:
                break
        self.assertEqual(a.get_state()["jumps_remaining"], 2)

    def test_coyote_time_and_ledge_fall(self):
        a = slot_adapters.PlayerInputAdapter({"jump_buffer": 0})
        s = a.set_grounded(False)
        self.assertFalse(s["is_grounded"])
        self.assertEqual(s["jump_phase"], "falling")
        self.assertEqual(s["jumps_used"], 1)
        self.assertEqual(s["jumps_remaining"], 0)
        self.assertAlmostEqual(s["coyote_timer"], 0.10)
        s = a.jump()
        self.assertEqual(s["jump_phase"], "rising")
        self.assertEqual(s["vertical_velocity"], 720)
        self.assertEqual(s["coyote_timer"], 0)
        self.assertEqual(a.drain_events()[0]["type"], "jump_started")

        b = slot_adapters.PlayerInputAdapter({"jump_buffer": 0})
        b.set_grounded(False)
        b.tick(0.05)
        self.assertGreater(b.get_state()["coyote_timer"], 0)
        self.assertEqual(b.jump()["last_jump_result"], "started")

        c = slot_adapters.PlayerInputAdapter({"jump_buffer": 0})
        c.set_grounded(False)
        for _ in range(7):
            c.tick(0.02)
        self.assertEqual(c.get_state()["coyote_timer"], 0)
        s = c.jump()
        self.assertEqual(s["last_jump_result"], "denied_no_jumps")
        self.assertEqual(c.drain_events()[-1]["type"], "jump_rejected")
        self.assertFalse(s["is_grounded"])
        s = c.set_grounded(True)
        self.assertTrue(s["is_grounded"])
        self.assertEqual(s["jumps_remaining"], 1)
        self.assertIn("jump_landed", [ev["type"] for ev in c.drain_events()])

    def test_jump_buffer_auto_jump_on_landing(self):
        a = slot_adapters.PlayerInputAdapter({
            "gravity": 2000, "jump_velocity": 400, "variable_jump": False, "jump_buffer": 0.2,
        })
        a.jump()
        a.tick(0.3)
        self.assertGreater(a.get_state()["height"], 0)
        a.drain_events()
        s = a.jump()
        self.assertEqual(s["last_jump_result"], "buffered")
        self.assertAlmostEqual(s["jump_buffer_timer"], 0.2)
        for _ in range(60):
            s = a.tick(1 / 120)
            if s["last_jump_result"] == "buffered_jump":
                break
        self.assertEqual(s["last_jump_result"], "buffered_jump")
        self.assertEqual(s["jump_phase"], "rising")
        self.assertEqual(s["jumps_used"], 1)
        events = a.drain_events()
        types = [ev["type"] for ev in events]
        self.assertIn("jump_landed", types)
        self.assertIn("jump_started", types)
        self.assertLess(types.index("jump_landed"), types.index("jump_started"))
        jumped = [ev for ev in events if ev["type"] == "jump_started"][-1]
        self.assertTrue(jumped["payload"]["buffered"])

        b = slot_adapters.PlayerInputAdapter({
            "gravity": 2000, "jump_velocity": 800, "variable_jump": False, "jump_buffer": 0.05,
        })
        b.jump()
        b.tick(0.1)
        b.jump()
        b.drain_events()
        s = b.tick(0.06)
        self.assertEqual(s["last_jump_result"], "buffer_expired")
        self.assertEqual(s["jump_buffer_timer"], 0)
        self.assertIn("jump_buffer_expired", [ev["type"] for ev in b.drain_events()])
        self.assertGreater(s["height"], 0)

    def test_set_input_jump_edges_and_reset(self):
        a = slot_adapters.PlayerInputAdapter()
        s = a.set_input({"jump": True, "move_x": 1})
        self.assertEqual(s["jump_phase"], "rising")
        self.assertTrue(s["jump_held"])
        self.assertTrue(s["moving"])
        self.assertEqual(len([ev for ev in a.drain_events() if ev["type"] == "jump_started"]), 1)
        a.tick(0.05)
        a.set_input({"jump": True})
        self.assertEqual(a.drain_events(), [])
        s = a.set_input({"jump": False})
        self.assertFalse(s["jump_held"])
        self.assertEqual([ev["type"] for ev in a.drain_events()], ["jump_cut"])
        s = a.reset_jump()
        self.assertTrue(s["is_grounded"])
        self.assertEqual(s["height"], 0)
        self.assertEqual(s["jumps_remaining"], 1)
        self.assertEqual(s["last_jump_result"], "reset")
        s = a.set_input({"jump_pressed": True})
        self.assertEqual(s["jump_phase"], "rising")
        with self.assertRaises(ValueError):
            a.tick(-0.1)
        before = a.get_state()["height"]
        a.tick(0)
        self.assertEqual(a.get_state()["height"], before)

    def test_jump_profile_switch_and_config_validation(self):
        a = slot_adapters.PlayerInputAdapter()
        s = a.set_jump_profile("side_racer")
        self.assertEqual(s["jump_profile"], "side_racer")
        self.assertFalse(s["variable_jump"])
        self.assertEqual(s["gravity"], 2600)
        self.assertEqual(a.drain_events()[-1]["type"], "jump_profile_changed")
        with self.assertRaises(ValueError):
            a.set_jump_profile("nope")
        s = a.set_jump_config({"max_jumps": 3, "air_jump_multiplier": 0.8})
        self.assertEqual(s["jump_profile"], "custom")
        self.assertEqual(s["max_jumps"], 3)
        self.assertEqual(s["jumps_remaining"], 3)
        self.assertAlmostEqual(s["air_jump_multiplier"], 0.8)
        with self.assertRaises(ValueError):
            a.set_jump_config({"gravity": -1})
        with self.assertRaises(ValueError):
            a.set_jump_config({"max_jumps": 1.5})
        with self.assertRaises(ValueError):
            a.set_jump_config({"jump_cut_multiplier": 1.2})
        with self.assertRaises(ValueError):
            a.set_jump_config({"unknown": 1})
        with self.assertRaises(TypeError):
            a.set_jump_config("bad")

    def test_gm004_invoke_slot_jump_cycle(self):
        p = make()
        adapter = slot_adapters.PlayerInputAdapter({
            "gravity": 2000, "jump_velocity": 400, "variable_jump": False,
        })
        p.enable_slot("movement", adapter)
        p.drain_events()
        res = p.invoke_slot("movement", "jump", [])
        self.assertTrue(res["ok"])
        self.assertEqual(res["result"]["jump_phase"], "rising")
        self.assertEqual(res["result"]["vertical_velocity"], 400)
        res = p.invoke_slot("movement", "tick", [0.1])
        self.assertAlmostEqual(res["result"]["height"], 30)
        self.assertEqual(p.drain_events()[-1]["payload"], {
            "key": "movement", "interface": "player.input", "method": "tick",
        })
        for _ in range(200):
            res = p.invoke_slot("movement", "tick", [1 / 120])
            if res["result"]["is_grounded"]:
                break
        self.assertTrue(res["result"]["is_grounded"])
        self.assertEqual(res["result"]["jumps_remaining"], 1)
        self.assertIn("jump_landed", [ev["type"] for ev in adapter.drain_events()])
        released = p.invoke_slot("movement", "release_jump", [])
        self.assertFalse(released["result"]["jump_held"])


if __name__ == "__main__":
    unittest.main(verbosity=2)