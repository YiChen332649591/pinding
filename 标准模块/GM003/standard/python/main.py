#!/usr/bin/env python3
"""GM003 角色属性 · v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM003.json；接口 IF-023 unit.stats。
参考适配：游戏登记汇总/模块包/通用模块/adapters/GM003_js-core.js。
口径：所有百分比 / 概率 / 倍率都是万分比整数（分母 10000），禁止小数；
概率类 crit_rate / tenacity / dodge 封顶 0..10000，crit_damage 与 *_bonus_pct 可超过 10000；
碰撞体 / 胶囊体 / 受击盒 / 受击流程不属于本模块。
"""

from __future__ import annotations

import argparse
import json
import math

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:unit-stats"
MODULE_CODE = "GM003"
MODULE_NAME = "角色属性（数值属性底座）"
VERSION = "1.0.0"
PROVIDES = ["unit.stats"]
BP_DENOMINATOR = 10000

RULES = [
    "所有百分比、概率、倍率字段均为万分比整数，分母固定 10000，不使用小数。",
    "100=1%，500=5%，10000=100%（1.0 倍），15000=150%（1.5 倍）。",
    "最终值 = round((基础 + 加法加成) × (10000 + 加成万分比) / 10000)；三围与生命/魔法向下不低 0。",
    "概率类 crit_rate / tenacity / dodge 封顶 0..10000；crit_damage 允许超过 10000。",
    "碰撞体、胶囊体、受击盒、受击判定与无敌帧不属于 unit.stats，归通用碰撞/物理/战斗模块。",
]

BASE_DEFAULTS = {
    "attack": 0,
    "defense": 0,
    "max_health": 0,
    "max_mana": 0,
    "crit_rate": 0,
    "crit_damage": 15000,
    "tenacity": 0,
    "dodge": 0,
}

BONUS_DEFAULTS = {
    "attack": 0,
    "defense": 0,
    "max_health": 0,
    "max_mana": 0,
    "attack_bonus_pct": 0,
    "defense_bonus_pct": 0,
    "max_health_bonus_pct": 0,
    "max_mana_bonus_pct": 0,
    "crit_rate": 0,
    "crit_damage": 0,
    "tenacity": 0,
    "dodge": 0,
}

BASE_KEYS = list(BASE_DEFAULTS.keys())
BONUS_KEYS = list(BONUS_DEFAULTS.keys())


def _to_int(value, field):
    if value is None or value == "":
        return 0
    if isinstance(value, bool):
        n = float(value)
    else:
        try:
            n = float(value)
        except Exception:
            raise TypeError("%s 必须是有限数字：%s" % (field, value))
    if not math.isfinite(n):
        raise TypeError("%s 必须是有限数字：%s" % (field, value))
    return int(n)


def _js_round(x):
    return math.floor(x + 0.5)


def _copy_normalized(source, defaults):
    out = {}
    for key, default in defaults.items():
        if isinstance(source, dict) and key in source:
            out[key] = _to_int(source[key], key)
        else:
            out[key] = default
    return out


def _apply_patch(target, patch, defaults):
    if not isinstance(patch, dict):
        return target
    for key in defaults.keys():
        if key in patch and patch[key] is not None:
            target[key] = _to_int(patch[key], key)
    return target


def _clamp(value, lo, hi):
    return max(lo, min(hi, value))


def format_basis_points(value):
    """万分比 → 百分比文本：15000→150%，500→5%，125→1.25%，-300→-3%。"""
    try:
        n = int(float(value or 0))
    except Exception:
        n = 0
    sign = "-" if n < 0 else ""
    a = abs(n)
    whole = a // 100
    frac = str(a % 100).zfill(2).rstrip("0")
    return "%s%d%s%%" % (sign, whole, ("." + frac) if frac else "")


def format_multiplier(value):
    """万分比倍率 → 倍率文本：15000→1.5 倍，10000→1 倍，12500→1.25 倍。"""
    try:
        n = int(float(value or 0))
    except Exception:
        n = 0
    sign = "-" if n < 0 else ""
    a = abs(n)
    whole = a // BP_DENOMINATOR
    frac = str(a % BP_DENOMINATOR).zfill(4).rstrip("0")
    return "%s%d%s 倍" % (sign, whole, ("." + frac) if frac else "")


class UnitStats:
    """角色属性状态机（base / bonus / final 三段，万分比整数口径）。"""

    def __init__(self, base=None, bonus=None, on_change=None):
        self.base_map = _copy_normalized(base, BASE_DEFAULTS)
        self.bonus_map = _copy_normalized(bonus, BONUS_DEFAULTS)
        self._listeners = []
        if callable(on_change):
            self._listeners.append(on_change)

    def _compute_final(self):
        final = {}
        for key in ("attack", "defense", "max_health", "max_mana"):
            pct = BP_DENOMINATOR + self.bonus_map["%s_bonus_pct" % key]
            raw = ((self.base_map[key] + self.bonus_map[key]) * pct) / BP_DENOMINATOR
            final[key] = max(0, _js_round(raw))
            final["%s_pct" % key] = pct
        final["crit_rate"] = _clamp(self.base_map["crit_rate"] + self.bonus_map["crit_rate"], 0, BP_DENOMINATOR)
        final["crit_damage"] = max(0, self.base_map["crit_damage"] + self.bonus_map["crit_damage"])
        final["tenacity"] = _clamp(self.base_map["tenacity"] + self.bonus_map["tenacity"], 0, BP_DENOMINATOR)
        final["dodge"] = _clamp(self.base_map["dodge"] + self.bonus_map["dodge"], 0, BP_DENOMINATOR)
        return final

    def get(self):
        return {
            "base": dict(self.base_map),
            "bonus": dict(self.bonus_map),
            "final": self._compute_final(),
            "rules": list(RULES),
        }

    def compute(self):
        return self.get()

    def _emit(self, reason, prev, nxt):
        for cb in list(self._listeners):
            try:
                cb({"type": "stats_changed", "reason": reason, "prev": prev, "next": nxt})
            except Exception:
                pass
        return nxt

    def set_base(self, patch=None):
        prev = self.get()
        patched = _apply_patch(dict(self.base_map), patch if patch is not None else {}, BASE_DEFAULTS)
        self.base_map = patched
        return self._emit("set_base", prev, self.get())

    def set_bonus(self, patch=None):
        prev = self.get()
        patched = _apply_patch(dict(self.bonus_map), patch if patch is not None else {}, BONUS_DEFAULTS)
        self.bonus_map = patched
        return self._emit("set_bonus", prev, self.get())

    def add_bonus(self, patch=None):
        prev = self.get()
        nxt = dict(self.bonus_map)
        if isinstance(patch, dict):
            for key in BONUS_KEYS:
                if key in patch and patch[key] is not None:
                    nxt[key] = self.bonus_map[key] + _to_int(patch[key], key)
        self.bonus_map = nxt
        return self._emit("add_bonus", prev, self.get())

    def subscribe(self, cb):
        if not callable(cb):
            return lambda: None
        if cb not in self._listeners:
            self._listeners.append(cb)

        def unsubscribe():
            if cb in self._listeners:
                self._listeners.remove(cb)
        return unsubscribe

    def get_panel_model(self):
        f = self.get()["final"]
        return [
            {"key": "max_health", "label": "生命", "value": f["max_health"], "display": str(f["max_health"]), "kind": "flat"},
            {"key": "max_mana", "label": "魔法", "value": f["max_mana"], "display": str(f["max_mana"]), "kind": "flat"},
            {"key": "attack", "label": "攻击", "value": f["attack"], "display": "%s（%s）" % (f["attack"], format_multiplier(f["attack_pct"])), "kind": "flat"},
            {"key": "defense", "label": "防御", "value": f["defense"], "display": "%s（%s）" % (f["defense"], format_multiplier(f["defense_pct"])), "kind": "flat"},
            {"key": "crit_rate", "label": "暴击率", "value": f["crit_rate"], "display": format_basis_points(f["crit_rate"]), "kind": "bp_probability"},
            {"key": "crit_damage", "label": "暴击伤害", "value": f["crit_damage"], "display": "%s（%s）" % (format_basis_points(f["crit_damage"]), format_multiplier(f["crit_damage"])), "kind": "bp_multiplier"},
            {"key": "tenacity", "label": "韧性", "value": f["tenacity"], "display": format_basis_points(f["tenacity"]), "kind": "bp_probability"},
            {"key": "dodge", "label": "闪避", "value": f["dodge"], "display": format_basis_points(f["dodge"]), "kind": "bp_probability"},
        ]

    # camelCase 契约别名
    setBase = set_base
    setBonus = set_bonus
    addBonus = add_bonus
    getPanelModel = get_panel_model


def create_unit_stats(options=None):
    return UnitStats(**(options or {}))


def demo():
    st = UnitStats()
    out = [{"op": "defaults", "result": st.get()}]
    st.set_base({"attack": 120, "defense": 60, "max_health": 1000, "max_mana": 200, "crit_rate": 500})
    st.add_bonus({"attack": 10, "attack_bonus_pct": 1500, "crit_rate": 2500, "crit_damage": 2000})
    out.append({"op": "after_bonus", "result": st.get()})
    out.append({"op": "panel", "result": st.get_panel_model()})
    out.append({"op": "format", "result": {"15000": format_basis_points(15000), "mult": format_multiplier(15000)}})
    print(json.dumps(out, ensure_ascii=False, indent=2))


def run_commands(commands):
    st = UnitStats()
    results = []
    for cmd in commands or []:
        op = cmd.get("op") or cmd.get("type") or ""
        if op == "get":
            results.append({"op": op, "result": st.get()})
        elif op in ("setBase", "set_base"):
            results.append({"op": op, "result": st.set_base(cmd.get("patch"))})
        elif op in ("setBonus", "set_bonus"):
            results.append({"op": op, "result": st.set_bonus(cmd.get("patch"))})
        elif op in ("addBonus", "add_bonus"):
            results.append({"op": op, "result": st.add_bonus(cmd.get("patch"))})
        elif op in ("getPanelModel", "get_panel_model"):
            results.append({"op": op, "result": st.get_panel_model()})
        else:
            results.append({"op": op, "error": "unknown_op"})
    return results


def main(argv=None):
    parser = argparse.ArgumentParser(description="GM003 角色属性 · v2.0 标准包")
    sub = parser.add_subparsers(dest="cmd")
    sub.add_parser("demo")
    rp = sub.add_parser("run")
    rp.add_argument("--commands", default="[]")
    args = parser.parse_args(argv)
    if args.cmd == "run":
        print(json.dumps(run_commands(json.loads(args.commands)), ensure_ascii=False, indent=2))
    else:
        demo()


if __name__ == "__main__":
    main()