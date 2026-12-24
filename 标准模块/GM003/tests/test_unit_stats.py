import copy
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "standard" / "python"))
import main as gm003  # noqa: E402


class UnitStatsTest(unittest.TestCase):
    def test_defaults(self):
        st = gm003.UnitStats()
        s = st.get()
        self.assertEqual(s["base"], gm003.BASE_DEFAULTS)
        self.assertEqual(s["bonus"], gm003.BONUS_DEFAULTS)
        self.assertEqual(s["final"]["crit_damage"], 15000)
        self.assertEqual(s["final"]["attack"], 0)
        self.assertEqual(s["final"]["attack_pct"], 10000)
        self.assertEqual(s["rules"], gm003.RULES)

    def test_sample_compute(self):
        st = gm003.UnitStats()
        st.set_base({"attack": 120, "defense": 60, "max_health": 1000, "max_mana": 200, "crit_rate": 500, "tenacity": 500, "dodge": 500})
        r = st.set_bonus({
            "attack": 10, "defense": 5, "max_health": 50, "max_mana": 20,
            "attack_bonus_pct": 1500, "defense_bonus_pct": 1000,
            "max_health_bonus_pct": 500, "max_mana_bonus_pct": 2500,
            "crit_rate": 2500, "crit_damage": 2000, "tenacity": 500, "dodge": 1000,
        })
        f = r["final"]
        self.assertEqual(f["attack"], 150)
        self.assertEqual(f["attack_pct"], 11500)
        self.assertEqual(f["defense"], 72)
        self.assertEqual(f["defense_pct"], 11000)
        self.assertEqual(f["max_health"], 1103)
        self.assertEqual(f["max_health_pct"], 10500)
        self.assertEqual(f["max_mana"], 275)
        self.assertEqual(f["max_mana_pct"], 12500)
        self.assertEqual(f["crit_rate"], 3000)
        self.assertEqual(f["crit_damage"], 17000)
        self.assertEqual(f["tenacity"], 1000)
        self.assertEqual(f["dodge"], 1500)

    def test_add_bonus_accumulates(self):
        st = gm003.UnitStats(base={"attack": 100})
        st.add_bonus({"attack": 10, "attack_bonus_pct": 1000})
        r = st.add_bonus({"attack": 5, "attack_bonus_pct": 500})
        self.assertEqual(r["bonus"]["attack"], 15)
        self.assertEqual(r["bonus"]["attack_bonus_pct"], 1500)
        self.assertEqual(r["final"]["attack"], 132)  # round(115*1.15)=132.25

    def test_set_base_partial_keeps_other_fields(self):
        st = gm003.UnitStats(base={"attack": 10, "defense": 5})
        r = st.set_base({"attack": 20})
        self.assertEqual(r["base"]["attack"], 20)
        self.assertEqual(r["base"]["defense"], 5)
        self.assertEqual(r["base"]["crit_damage"], 15000)

    def test_probability_clamped(self):
        st = gm003.UnitStats(base={"crit_rate": 9000, "tenacity": 9000, "dodge": 9000})
        r = st.set_bonus({"crit_rate": 5000, "tenacity": 5000, "dodge": 5000})
        self.assertEqual(r["final"]["crit_rate"], 10000)
        self.assertEqual(r["final"]["tenacity"], 10000)
        self.assertEqual(r["final"]["dodge"], 10000)
        r2 = st.set_bonus({"crit_rate": -20000})
        self.assertEqual(r2["final"]["crit_rate"], 0)

    def test_crit_damage_can_exceed_10000(self):
        st = gm003.UnitStats(base={"crit_damage": 15000})
        r = st.set_bonus({"crit_damage": 10000})
        self.assertEqual(r["final"]["crit_damage"], 25000)
        r2 = st.add_bonus({"crit_damage": -99999})
        self.assertEqual(r2["final"]["crit_damage"], 0)

    def test_nonnegative_clamp_and_pct_above_10000(self):
        st = gm003.UnitStats(base={"attack": 10, "max_health": -50}, bonus={"attack_bonus_pct": -20000})
        r = st.set_base({"max_health": -50})
        self.assertEqual(r["final"]["attack"], 0)
        self.assertEqual(r["final"]["attack_pct"], -10000)
        self.assertEqual(r["final"]["max_health"], 0)
        r2 = st.set_bonus({"attack_bonus_pct": 20000})
        self.assertEqual(r2["final"]["attack_pct"], 30000)
        self.assertEqual(r2["final"]["attack"], 30)  # round(10*3)

    def test_truncates_inputs_and_ignores_unknown(self):
        st = gm003.UnitStats()
        r = st.set_base({"attack": 12.9, "unknown": 999})
        self.assertEqual(r["base"]["attack"], 12)
        self.assertNotIn("unknown", r["base"])
        r2 = st.set_bonus({"attack": "15.8"})
        self.assertEqual(r2["bonus"]["attack"], 15)

    def test_invalid_numbers_raise_and_state_unchanged(self):
        st = gm003.UnitStats(base={"attack": 10})
        before = st.get()
        for bad in (float("nan"), float("inf"), "abc", object()):
            with self.assertRaises(TypeError):
                st.set_base({"attack": bad, "defense": 3})
            self.assertEqual(st.get()["base"], before["base"])
        with self.assertRaises(TypeError):
            st.add_bonus({"attack": 5, "defense": "bad"})
        self.assertEqual(st.get()["bonus"], before["bonus"])

    def test_snapshot_isolation(self):
        st = gm003.UnitStats(base={"attack": 10})
        s = st.get()
        s["base"]["attack"] = 999
        s["rules"].append("x")
        s2 = st.get()
        self.assertEqual(s2["base"]["attack"], 10)
        self.assertEqual(len(s2["rules"]), 5)

    def test_subscribe_and_listener_isolation(self):
        events = []
        st = gm003.UnitStats(on_change=lambda e: (_ for _ in ()).throw(RuntimeError("boom")))
        unsub = st.subscribe(events.append)
        r = st.set_base({"attack": 10})
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["type"], "stats_changed")
        self.assertEqual(events[0]["reason"], "set_base")
        self.assertEqual(events[0]["prev"]["base"]["attack"], 0)
        self.assertEqual(events[0]["next"]["base"]["attack"], 10)
        self.assertEqual(r["final"]["attack"], 10)
        unsub()
        st.add_bonus({"attack": 5})
        self.assertEqual(len(events), 1)

    def test_formatting(self):
        cases_bp = {15000: "150%", 500: "5%", 125: "1.25%", -300: "-3%", 5: "0.05%", 0: "0%", 10000: "100%"}
        for v, want in cases_bp.items():
            self.assertEqual(gm003.format_basis_points(v), want)
        cases_mul = {15000: "1.5 倍", 10000: "1 倍", 12500: "1.25 倍", 0: "0 倍", -15000: "-1.5 倍", 500: "0.05 倍"}
        for v, want in cases_mul.items():
            self.assertEqual(gm003.format_multiplier(v), want)

    def test_panel_model(self):
        st = gm003.UnitStats(base={"attack": 100, "defense": 50, "max_health": 500, "max_mana": 100, "crit_rate": 500})
        rows = st.get_panel_model()
        self.assertEqual([r["key"] for r in rows], ["max_health", "max_mana", "attack", "defense", "crit_rate", "crit_damage", "tenacity", "dodge"])
        by = {r["key"]: r for r in rows}
        self.assertEqual(by["max_health"]["display"], "500")
        self.assertEqual(by["attack"]["display"], "100（1 倍）")
        self.assertEqual(by["crit_rate"]["display"], "5%")
        self.assertEqual(by["crit_damage"]["display"], "150%（1.5 倍）")

    def test_camel_aliases_and_create_helper(self):
        st = gm003.create_unit_stats({"base": {"attack": 10}})
        st.setBase({"defense": 5})
        st.setBonus({"attack_bonus_pct": 1500})
        st.addBonus({"attack": 5})
        self.assertEqual(st.get()["final"]["attack"], 17)  # round((10+5)*1.15)=round(17.25)=17
        self.assertEqual(st.getPanelModel()[2]["key"], "attack")

    def test_get_and_compute_alias(self):
        st = gm003.UnitStats(base={"attack": 4})
        self.assertEqual(st.get(), st.compute())

    def test_run_commands(self):
        res = gm003.run_commands([
            {"op": "setBase", "patch": {"attack": 100}},
            {"op": "addBonus", "patch": {"attack_bonus_pct": 1500}},
            {"op": "get"},
            {"op": "getPanelModel"},
            {"op": "bogus"},
        ])
        self.assertEqual(res[2]["result"]["final"]["attack"], 115)
        self.assertEqual(len(res[3]["result"]), 8)
        self.assertEqual(res[4]["error"], "unknown_op")


if __name__ == "__main__":
    unittest.main(verbosity=2)