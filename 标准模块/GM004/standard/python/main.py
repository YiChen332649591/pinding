#!/usr/bin/env python3
"""GM004 玩家角色通用模板 · v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM004.json；接口 IF-021 player.unit / IF-022 player.buff /
IF-023 unit.stats / IF-024 player.input。
JS 参考实现：游戏登记汇总/模块包/通用模块/adapters/GM004_player_core.js
本文件与 JS 参考核心保持同一行为口径，供标准壳、CLI 与数值测试直接调用。
插槽接线：bind_slot / unbind_slot / get_slot_binding / invoke_slot，stats 默认内置绑定。"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys
from pathlib import Path

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:player-character"
MODULE_CODE = "GM004"
MODULE_NAME = "玩家角色（玩家控制角色通用模板）"
VERSION = "1.1.0"
GM004_VERSION = "0.2.0"
BP_DENOMINATOR = 10000

PRIMARY_PROVIDES = "player.unit"
PROVIDES = ["player.unit", "player.buff"]

RULES = [
    "所有百分比、概率、倍率字段均为万分比整数，分母固定 10000，不使用小数。",
    "100=1%，500=5%，10000=100%（1.0 倍），15000=150%（1.5 倍）。",
    "属性最终值 = round((基础 + 加法加成) × (10000 + 加成万分比) / 10000)，生命 / 魔法 / 攻防不低 0。",
    "概率类 crit_rate / tenacity / dodge 封顶 0..10000；crit_damage 允许超过 10000。",
    "核心接口 player.unit / player.buff 常开；外部能力以 slots 插槽按需启用，未启用不强制连线。",
    "碰撞体、胶囊体、受击盒、受击判定与无敌帧不属于本模板，2D 碰撞走 grid.collision 插槽。",
]

BASE_DEFAULTS = {
    "attack": 10,
    "defense": 5,
    "max_health": 100,
    "max_mana": 0,
    "crit_rate": 500,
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

DEFAULT_SLOTS = [
    {"key": "stats", "name": "角色属性", "interface": "unit.stats", "required": False,
     "default_enabled": True, "provider": "GM003", "status": "ready",
     "note": "base / bonus / final 三段属性与万分比口径"},
    {"key": "movement", "name": "移动与输入控制", "interface": "player.input", "required": False,
     "default_enabled": False, "provider": "GM004 输入适配器", "status": "ready",
     "note": "玩家输入、朝向、移动目标与路径；IF-024 已建，绑定输入适配器后可用"},
    {"key": "collision", "name": "网格碰撞", "interface": "grid.collision", "required": False,
     "default_enabled": False, "provider": "G001/M007", "status": "ready",
     "note": "2D 网格与碰撞底座（M007 标准包）"},
    {"key": "weapon", "name": "武器 / 技能", "interface": "combat.weapon", "required": False,
     "default_enabled": False, "provider": "G001/M022", "status": "ready",
     "note": "武器与弹道数据（需补标准包）"},
    {"key": "damage", "name": "伤害结算", "interface": "combat.damage", "required": False,
     "default_enabled": False, "provider": "G001/M031", "status": "ready",
     "note": "战斗数值与成长（已挂 GM003）"},
    {"key": "status", "name": "异常状态", "interface": "combat.status", "required": False,
     "default_enabled": False, "provider": "G001/M021", "status": "ready",
     "note": "状态效果数据（需补标准包）"},
    {"key": "boon", "name": "局内成长", "interface": "progression.boon", "required": False,
     "default_enabled": False, "provider": "G001/M013", "status": "ready",
     "note": "局内恩赐 / 强化"},
    {"key": "meta", "name": "局外成长", "interface": "progression.meta", "required": False,
     "default_enabled": False, "provider": "G001/M015", "status": "ready",
     "note": "局外元进度"},
    {"key": "save", "name": "存档进度", "interface": "save.state", "required": False,
     "default_enabled": False, "provider": "GM001", "status": "ready",
     "note": "本地存档底座"},
    {"key": "hud", "name": "角色 HUD", "interface": "ui.hud", "required": False,
     "default_enabled": False, "provider": "G001/M037", "status": "ready",
     "note": "游戏 UI / 状态条"},
    {"key": "audio", "name": "音效反馈", "interface": "audio.cue", "required": False,
     "default_enabled": False, "provider": "G001/M006", "status": "ready",
     "note": "音效 cue 反馈"},
]

DEFAULT_ABILITIES = [
    {"name": "Attack", "kind": "action", "description": "基础攻击（示例动作技能）", "meta": {"demo": True}},
    {"name": "Inspect", "kind": "sense", "description": "感知周围（示例感知技能）", "meta": {"demo": True}},
]


def _js_number(value):
    """尽量对齐 JS 的 Number(value) || 0（有限数字；整数保留 int）。"""
    if value is None or value == "":
        return 0
    if isinstance(value, bool):
        return 1 if value else 0
    if isinstance(value, (int, float)):
        if isinstance(value, float) and not math.isfinite(value):
            return 0
        return int(value) if float(value).is_integer() else float(value)
    try:
        f = float(str(value).strip())
        if not math.isfinite(f):
            return 0
        return int(f) if f.is_integer() else f
    except (TypeError, ValueError):
        return 0


def to_int(value, field: str = "value") -> int:
    """对齐 JS toInt：None/空串 -> 0；截断小数；拒绝无穷与非数字。"""
    if value is None or value == "":
        return 0
    if isinstance(value, bool):
        return 1 if value else 0
    try:
        f = float(value)
    except (TypeError, ValueError):
        raise TypeError(f"{field} 必须是有限数字：{value}") from None
    if not math.isfinite(f):
        raise TypeError(f"{field} 必须是有限数字：{value}")
    return int(math.trunc(f))


def clamp_int(value, lo: int, hi: int) -> int:
    n = to_int(value)
    if n < lo:
        return lo
    if n > hi:
        return hi
    return n


def _safe_format_int(value) -> int:
    if value is None or value == "":
        return 0
    try:
        f = float(value)
        return int(math.trunc(f)) if math.isfinite(f) else 0
    except (TypeError, ValueError):
        return 0


def format_basis_points(value) -> str:
    """万分比整数 -> 百分比字符串（10000 -> 100%，500 -> 5%，15000 -> 150%）。"""
    n = _safe_format_int(value)
    sign = "-" if n < 0 else ""
    a = abs(n)
    whole = a // 100
    frac = f"{a % 100:02d}".rstrip("0")
    return f"{sign}{whole}.{frac}%" if frac else f"{sign}{whole}%"


def format_multiplier(value) -> str:
    """万分比整数 -> 倍率字符串（15000 -> 1.5 倍，10000 -> 1 倍）。"""
    n = _safe_format_int(value)
    sign = "-" if n < 0 else ""
    a = abs(n)
    whole = a // BP_DENOMINATOR
    frac = f"{a % BP_DENOMINATOR:04d}".rstrip("0")
    return f"{sign}{whole}.{frac} 倍" if frac else f"{sign}{whole} 倍"


def _copy_normalized(source, defaults) -> dict:
    src = source if isinstance(source, dict) else {}
    return {key: to_int(src[key], key) if key in src else default for key, default in defaults.items()}


def _apply_patch(target: dict, patch, defaults: dict) -> dict:
    if isinstance(patch, dict):
        for key in defaults:
            if key in patch:
                target[key] = to_int(patch[key], key)
    return target


def compute_final(base: dict, bonus: dict) -> dict:
    """由基础值与加成计算最终属性（万分比整数）。"""
    final: dict = {}
    for key in ("attack", "defense", "max_health", "max_mana"):
        pct = BP_DENOMINATOR + bonus[f"{key}_bonus_pct"]
        raw = (base[key] + bonus[key]) * pct / BP_DENOMINATOR
        final[key] = max(0, int(math.floor(raw + 0.5)))
        final[f"{key}_pct"] = pct
    final["crit_rate"] = clamp_int(base["crit_rate"] + bonus["crit_rate"], 0, BP_DENOMINATOR)
    final["crit_damage"] = max(0, base["crit_damage"] + bonus["crit_damage"])
    final["tenacity"] = clamp_int(base["tenacity"] + bonus["tenacity"], 0, BP_DENOMINATOR)
    final["dodge"] = clamp_int(base["dodge"] + bonus["dodge"], 0, BP_DENOMINATOR)
    return final


class _StatsSlotAdapter:
    """stats 插槽内置适配器（方法名与 JS 核心内置 stats 适配器一致）。"""

    def __init__(self, player):
        self._player = player

    def addBonus(self, patch=None):
        return self._player.add_stats_bonus(patch or {})

    def get(self):
        return self._player.get_stats()

    def setBase(self, patch=None):
        return self._player.set_stats_base(patch or {})

    def setBonus(self, patch=None):
        return self._player.set_stats_bonus(patch or {})

    def snapshot(self):
        return self._player.get_stats()


class PlayerCharacter:
    """GM004 玩家角色核心（逻辑层，与 JS 参考核心同口径）。"""

    def __init__(self, options=None):
        options = options or {}
        if not isinstance(options, dict):
            raise TypeError("options 必须是对象")
        options = dict(options)
        slot_adapters_option = options.pop("slotAdapters", None)
        self.version = GM004_VERSION
        self._listeners = []
        self._events = []
        self._turn = 0
        self._abilities = {}
        self._effects = {}
        self._stats_base = None
        self._stats_bonus = None
        self._options = copy.deepcopy(options)

        # ---------- 核心状态（player.unit） ----------
        position = None
        if "position" in options and options["position"] is None:
            position = None
        else:
            pos = options.get("position") if isinstance(options.get("position"), dict) else {}
            position = {"x": _js_number(pos.get("x") if pos.get("x") else 0),
                        "y": _js_number(pos.get("y") if pos.get("y") else 0)}

        max_health = to_int(options["max_health"] if "max_health" in options else BASE_DEFAULTS["max_health"], "max_health")
        max_mana = to_int(options["max_mana"] if "max_mana" in options else 0, "max_mana")
        self._state = {
            "name": str(options.get("name") or "Player"),
            "max_health": max(0, max_health),
            "health": 0,
            "max_mana": max(0, max_mana),
            "mana": max(0, to_int(options["mana"] if "mana" in options else 0, "mana")),
            "score": to_int(options["score"] if "score" in options else 0, "score"),
            "enemy": False,
            "bound": bool(options.get("bound")),
            "position": position,
            "turn_action": None,
            "alive": True,
        }
        self._state["health"] = (
            self._state["max_health"] if "health" not in options
            else clamp_int(to_int(options["health"], "health"), 0, self._state["max_health"])
        )
        self._state["mana"] = clamp_int(self._state["mana"], 0, self._state["max_mana"])
        self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None

        # ---------- 插槽 ----------
        self._slots = {}
        self._slot_adapters = {}
        for definition in DEFAULT_SLOTS:
            slot = copy.deepcopy(definition)
            slot["enabled"] = bool(slot.get("default_enabled"))
            slot["bound"] = False
            self._slots[slot["key"]] = slot
        if isinstance(options.get("enableSlots"), (list, tuple)):
            for key in options["enableSlots"]:
                if key in self._slots:
                    self._slots[key]["enabled"] = True
        if isinstance(options.get("slots"), dict):
            for key, enabled in options["slots"].items():
                if key in self._slots:
                    self._slots[key]["enabled"] = bool(enabled)

        # ---------- 属性状态（unit.stats） ----------
        if self._is_slot_enabled("stats"):
            self._build_stats_state(options)
            self._sync_vitals_from_stats()
            self._state["health"] = (
                self._state["max_health"] if "health" not in options
                else clamp_int(to_int(options["health"], "health"), 0, self._state["max_health"])
            )
            self._state["mana"] = clamp_int(
                to_int(options["mana"], "mana") if "mana" in options else 0, 0, self._state["max_mana"]
            )
            self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None

        # stats 插槽默认内置绑定（口径同 GM003，可被 options.slotAdapters.stats 覆盖）
        self._slot_adapters["stats"] = _StatsSlotAdapter(self)
        self._slots["stats"]["bound"] = True
        if isinstance(slot_adapters_option, dict):
            for key, adapter in slot_adapters_option.items():
                if key in self._slots and adapter is not None:
                    self._set_slot_adapter(key, adapter, emit_event=False)

        # ---------- 可用技能清单（动作 / 感知） ----------
        abilities = options["abilities"] if options.get("abilities") is not None else DEFAULT_ABILITIES
        for ability in abilities:
            self.register_ability(ability["name"], ability, False)

    # ---- 事件与订阅 -----------------------------------------------------
    def emit(self, event_type: str, payload=None):
        event = {"type": event_type, "payload": copy.deepcopy(payload if payload is not None else {})}
        self._events.append(event)
        for callback in list(self._listeners):
            try:
                callback(copy.deepcopy(event))
            except Exception:
                pass
        return event

    def subscribe(self, callback):
        if not callable(callback):
            return lambda: None
        self._listeners.append(callback)

        def unsubscribe():
            if callback in self._listeners:
                self._listeners.remove(callback)
            return True

        return unsubscribe

    def drain_events(self):
        queue = self._events[:]
        self._events.clear()
        return copy.deepcopy(queue)

    def drainEvents(self):
        return self.drain_events()

    # ---- 插槽 -----------------------------------------------------------
    def _is_slot_enabled(self, key: str) -> bool:
        return bool(self._slots.get(key, {}).get("enabled"))

    def list_slots(self) -> list:
        return copy.deepcopy(list(self._slots.values()))

    def get_slot(self, key: str):
        item = self._slots.get(key)
        return copy.deepcopy(item) if item else None

    @staticmethod
    def _adapter_methods(adapter) -> list:
        if isinstance(adapter, dict):
            names = [k for k, v in adapter.items() if isinstance(k, str) and callable(v)]
        else:
            names = []
            for name in dir(adapter):
                if name.startswith("_"):
                    continue
                try:
                    if callable(getattr(adapter, name)):
                        names.append(name)
                except Exception:
                    continue
        return sorted(names)

    @staticmethod
    def _adapter_method(adapter, name: str):
        if isinstance(adapter, dict):
            fn = adapter.get(name)
        else:
            fn = getattr(adapter, name, None)
        return fn if callable(fn) else None

    def _set_slot_adapter(self, key: str, adapter, emit_event: bool = True):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError(f"未知插槽：{key}")
        if adapter is None:
            raise TypeError(f"插槽 {key} 的适配器必须是对象")
        self._slot_adapters[key] = adapter
        slot["bound"] = True
        if emit_event:
            self.emit("slot_bound", {
                "key": key,
                "interface": slot.get("interface", ""),
                "provider": slot.get("provider", ""),
                "methods": self._adapter_methods(adapter),
            })
        return self.list_slots()

    def bind_slot(self, key: str, adapter):
        return self._set_slot_adapter(key, adapter, emit_event=True)

    def bindSlot(self, key: str, adapter):
        return self.bind_slot(key, adapter)

    def unbind_slot(self, key: str):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError(f"未知插槽：{key}")
        if not slot.get("bound"):
            return self.list_slots()
        self._slot_adapters.pop(key, None)
        slot["bound"] = False
        self.emit("slot_unbound", {"key": key, "interface": slot.get("interface", "")})
        return self.list_slots()

    def unbindSlot(self, key: str):
        return self.unbind_slot(key)

    def get_slot_binding(self, key: str):
        slot = self._slots.get(key)
        if not slot:
            return None
        adapter = self._slot_adapters.get(key)
        return {
            "key": key,
            "interface": slot.get("interface", ""),
            "provider": slot.get("provider", ""),
            "enabled": bool(slot.get("enabled")),
            "bound": bool(slot.get("bound")),
            "methods": self._adapter_methods(adapter) if slot.get("bound") and adapter is not None else [],
        }

    def getSlotBinding(self, key: str):
        return self.get_slot_binding(key)

    def invoke_slot(self, key: str, method: str, args=None):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError(f"未知插槽：{key}")
        name = str(method or "").strip()
        if not name:
            raise ValueError("invokeSlot 缺少 method")
        if not slot.get("enabled"):
            raise ValueError(f"插槽未启用：{key}")
        adapter = self._slot_adapters.get(key)
        if not slot.get("bound") or adapter is None:
            raise ValueError(f"插槽未绑定：{key}")
        fn = self._adapter_method(adapter, name)
        if fn is None:
            raise ValueError(f"插槽 {key} 的方法不存在：{name}")
        call_args = [] if args is None else args
        if not isinstance(call_args, (list, tuple)):
            raise TypeError("args 必须是数组")
        result = fn(*call_args)
        self.emit("slot_invoked", {"key": key, "interface": slot.get("interface", ""), "method": name})
        return {"ok": True, "key": key, "method": name, "result": copy.deepcopy(result)}

    def invokeSlot(self, key: str, method: str, args=None):
        return self.invoke_slot(key, method, args)

    def enable_slot(self, key: str, adapter=None):
        if adapter is not None:
            self._set_slot_adapter(key, adapter, emit_event=True)
        slot = self._slots.get(key)
        if not slot:
            raise ValueError(f"未知插槽：{key}")
        if slot["enabled"]:
            return self.list_slots()
        if key == "stats" and not self._stats_base:
            self._build_stats_state(self._options)
        slot["enabled"] = True
        if key == "stats":
            self._sync_vitals_from_stats()
        self.emit("slot_changed", {"key": key, "enabled": True,
                                   "interface": slot.get("interface", ""), "status": slot.get("status", "")})
        return self.list_slots()

    def enableSlot(self, key: str, adapter=None):
        return self.enable_slot(key, adapter)

    def disable_slot(self, key: str):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError(f"未知插槽：{key}")
        if not slot["enabled"]:
            return self.list_slots()
        if key == "stats" and self._stats_base and self._stats_bonus:
            self._sync_vitals_from_stats()
        slot["enabled"] = False
        self.emit("slot_changed", {"key": key, "enabled": False,
                                   "interface": slot.get("interface", ""), "status": slot.get("status", "")})
        return self.list_slots()

    # ---- 属性数值 -------------------------------------------------------
    def _build_stats_state(self, options):
        opts = options if isinstance(options, dict) else {}
        source = {
            **BASE_DEFAULTS,
            "attack": opts["attack"] if "attack" in opts else BASE_DEFAULTS["attack"],
            "defense": opts["defense"] if "defense" in opts else BASE_DEFAULTS["defense"],
            "max_health": self._state["max_health"],
            "max_mana": self._state["max_mana"],
            "crit_rate": opts["crit_rate"] if "crit_rate" in opts else BASE_DEFAULTS["crit_rate"],
            "crit_damage": opts["crit_damage"] if "crit_damage" in opts else BASE_DEFAULTS["crit_damage"],
            "tenacity": opts["tenacity"] if "tenacity" in opts else BASE_DEFAULTS["tenacity"],
            "dodge": opts["dodge"] if "dodge" in opts else BASE_DEFAULTS["dodge"],
        }
        if isinstance(opts.get("statsBase"), dict):
            source.update(opts["statsBase"])
        self._stats_base = _copy_normalized(source, BASE_DEFAULTS)
        self._stats_bonus = _copy_normalized(opts.get("statsBonus") or {}, BONUS_DEFAULTS)

    def _stats_ready(self) -> bool:
        return self._is_slot_enabled("stats") and self._stats_base is not None and self._stats_bonus is not None

    def get_stats(self):
        if not self._stats_ready():
            return None
        return {
            "base": copy.deepcopy(self._stats_base),
            "bonus": copy.deepcopy(self._stats_bonus),
            "final": compute_final(self._stats_base, self._stats_bonus),
            "rules": list(RULES),
        }

    def _sync_vitals_from_stats(self):
        if not self._stats_base or not self._stats_bonus:
            return
        final = compute_final(self._stats_base, self._stats_bonus)
        self._state["max_health"] = max(0, final["max_health"])
        self._state["max_mana"] = max(0, final["max_mana"])
        self._state["health"] = clamp_int(self._state["health"], 0, self._state["max_health"])
        self._state["mana"] = clamp_int(self._state["mana"], 0, self._state["max_mana"])
        self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None

    def set_stats_base(self, patch=None):
        if not self._is_slot_enabled("stats") or self._stats_base is None:
            raise ValueError("属性插槽 stats 未启用")
        prev = self.get_stats()
        _apply_patch(self._stats_base, patch or {}, BASE_DEFAULTS)
        self._sync_vitals_from_stats()
        nxt = self.get_stats()
        self.emit("stats_changed", {"reason": "set_base", "prev": prev, "next": nxt})
        return nxt

    def set_stats_bonus(self, patch=None):
        if not self._is_slot_enabled("stats") or self._stats_bonus is None:
            raise ValueError("属性插槽 stats 未启用")
        prev = self.get_stats()
        _apply_patch(self._stats_bonus, patch or {}, BONUS_DEFAULTS)
        self._sync_vitals_from_stats()
        nxt = self.get_stats()
        self.emit("stats_changed", {"reason": "set_bonus", "prev": prev, "next": nxt})
        return nxt

    def add_stats_bonus(self, patch=None):
        if not self._is_slot_enabled("stats") or self._stats_bonus is None:
            raise ValueError("属性插槽 stats 未启用")
        prev = self.get_stats()
        if isinstance(patch, dict):
            for key in BONUS_DEFAULTS:
                if key in patch:
                    self._stats_bonus[key] += to_int(patch[key], key)
        self._sync_vitals_from_stats()
        nxt = self.get_stats()
        self.emit("stats_changed", {"reason": "add_bonus", "prev": prev, "next": nxt})
        return nxt

    # ---- 技能（动作 / 感知） -------------------------------------------
    def register_ability(self, name, definition=None, throw_on_duplicate: bool = True):
        definition = definition if isinstance(definition, dict) else {}
        key = str(name or definition.get("name") or "").strip()
        if not key:
            raise ValueError("技能名不能为空")
        if throw_on_duplicate and key in self._abilities:
            raise ValueError(f"技能已存在：{key}")
        kind = "sense" if definition.get("kind") == "sense" else "action"
        meta = definition.get("meta")
        self._abilities[key] = {
            "name": key,
            "kind": kind,
            "isAction": kind == "action",
            "auto": False,
            "triggerable": False,
            "description": str(definition.get("description") or ""),
            "meta": copy.deepcopy(meta) if isinstance(meta, dict) else {},
        }
        return self.get_abilities(False)

    def remove_ability(self, name):
        key = str(name or "")
        if key not in self._abilities:
            raise ValueError(f"技能不存在：{key}")
        del self._abilities[key]
        return self.get_abilities(False)

    # ---- Buff / 效果（player.buff） ------------------------------------
    def _normalize_buff_state(self, effect: dict) -> dict:
        return {
            "name": effect["name"],
            "description": effect["description"],
            "auto": effect["auto"],
            "triggerable": effect["triggerable"],
        }

    def get_effects(self) -> list:
        items = [self._normalize_buff_state(e) for e in self._effects.values()]
        items.sort(key=lambda item: item["name"])
        return items

    def add_buff(self, name, options=None):
        opts = options if isinstance(options, dict) else {}
        key = str(name or "").strip()
        if not key:
            raise ValueError("Buff 名不能为空")
        auto = opts.get("auto") is not False
        triggerable = opts["triggerable"] if isinstance(opts.get("triggerable"), bool) else True
        pass_turn = opts.get("passTurn")
        on_turn = opts.get("onTurn")
        trigger = opts.get("trigger")
        on_trigger = opts.get("onTrigger")
        self._effects[key] = {
            "name": key,
            "description": str(opts.get("description") or ""),
            "auto": auto,
            "triggerable": triggerable,
            "onTurn": pass_turn if callable(pass_turn) else (on_turn if callable(on_turn) else None),
            "onTrigger": trigger if callable(trigger) else (on_trigger if callable(on_trigger) else None),
        }
        self.emit("buff_added", {"name": key, "auto": auto, "triggerable": triggerable})
        return self.get_effects()

    def remove_buff(self, name):
        key = str(name or "")
        if key not in self._effects:
            raise ValueError(f"Buff 不存在：{key}")
        del self._effects[key]
        self.emit("buff_removed", {"name": key})
        return self.get_effects()

    def trigger_buff(self, name):
        key = str(name or "")
        if key not in self._effects:
            raise ValueError(f"Buff 不存在：{key}")
        effect = self._effects[key]
        result = None
        if effect["onTrigger"]:
            result = effect["onTrigger"]({"character": self, "name": key})
        self.emit("buff_triggered", {"name": key, "result": copy.deepcopy(result)})
        return {"ok": True, "name": key, "result": result}

    def get_abilities(self, include_effects: bool = True) -> list:
        out = []
        for ab in self._abilities.values():
            out.append({
                "name": ab["name"],
                "description": ab["description"],
                "meta": copy.deepcopy(ab["meta"]),
                "isAction": ab["isAction"],
                "kind": ab["kind"],
                "auto": ab["auto"],
                "triggerable": ab["triggerable"],
            })
        if include_effects:
            for effect in self._effects.values():
                out.append({
                    "name": effect["name"],
                    "description": effect["description"],
                    "meta": {},
                    "isAction": False,
                    "kind": "buff",
                    "auto": effect["auto"],
                    "triggerable": effect["triggerable"],
                })
        out.sort(key=lambda item: item["name"])
        return out

    # ---- 回合 -----------------------------------------------------------
    def choose_action(self, name, args=None):
        args = args if isinstance(args, dict) else {}
        key = str(name or "")
        ability = next((x for x in self.get_abilities(False) if x["name"] == key), None)
        if not ability or ability["kind"] != "action":
            raise ValueError(f"不是动作技能：{key}")
        if not self._state["alive"]:
            return {"ok": False, "reason": "dead"}
        if self._state["bound"]:
            self._state["turn_action"] = None
            self.emit("idle", {"reason": "bound"})
            return {"ok": False, "reason": "bound", "idle": True}
        self._state["turn_action"] = {"name": key, "args": copy.deepcopy(args)}
        self.emit("ability_selected", {"name": key, "args": copy.deepcopy(args)})
        return {"ok": True, "queued": True, "name": key}

    def use_ability(self, name, args=None):
        args = args if isinstance(args, dict) else {}
        key = str(name or "")
        entry = next((x for x in self.get_abilities(True) if x["name"] == key), None)
        if not entry:
            raise ValueError(f"技能不存在：{key}")
        if entry["kind"] == "buff":
            return self.trigger_buff(key)
        if entry["kind"] == "action":
            return self.choose_action(key, args)
        self.emit("ability_used", {"name": key, "kind": "sense", "args": copy.deepcopy(args)})
        return {"ok": True, "immediate": True, "name": key, "kind": "sense"}

    def perform_turn(self):
        results = []
        if not self._state["alive"]:
            self.emit("turn_performed", {"turn": self._turn, "results": [], "skipped": "dead"})
            return {"ok": False, "reason": "dead", "turn": self._turn, "results": []}
        if self._state["turn_action"]:
            if self._state["bound"]:
                self.emit("idle", {"reason": "bound"})
            else:
                act = self._state["turn_action"]
                results.append({"type": "action", "name": act["name"], "args": copy.deepcopy(act["args"])})
                self.emit("ability_used", {"name": act["name"], "kind": "action", "args": copy.deepcopy(act["args"])})
            self._state["turn_action"] = None
        if self._state["alive"]:
            for key in sorted(self._effects):
                effect = self._effects[key]
                if not effect["auto"]:
                    continue
                result = None
                if effect["onTurn"]:
                    result = effect["onTurn"]({"character": self, "name": key})
                results.append({"type": "buff", "name": key, "result": copy.deepcopy(result)})
                self.emit("buff_pass_turn", {"name": key, "result": copy.deepcopy(result)})
        self._turn += 1
        self.emit("turn_performed", {"turn": self._turn, "results": copy.deepcopy(results)})
        return {"ok": True, "turn": self._turn, "results": results}

    # ---- 指令通道 -------------------------------------------------------
    def dispatch(self, cmd=None):
        cmd = cmd if isinstance(cmd, dict) else {}
        cmd_type = str(cmd.get("type") or "")
        if not cmd_type:
            raise ValueError("dispatch 缺少 type")
        if cmd_type == "damage":
            amount = max(0, to_int(cmd["amount"] if "amount" in cmd else 0, "amount"))
            self._state["health"] = max(0, self._state["health"] - amount)
            self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None
            self.emit("health_changed", {"reason": "damage", "amount": amount,
                                         "health": self._state["health"], "alive": self._state["alive"]})
            return {"ok": True, "health": self._state["health"], "alive": self._state["alive"]}
        if cmd_type == "heal":
            amount = max(0, to_int(cmd["amount"] if "amount" in cmd else 0, "amount"))
            self._state["health"] = clamp_int(self._state["health"] + amount, 0, self._state["max_health"])
            self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None
            self.emit("health_changed", {"reason": "heal", "amount": amount,
                                         "health": self._state["health"], "alive": self._state["alive"]})
            return {"ok": True, "health": self._state["health"], "alive": self._state["alive"]}
        if cmd_type == "setHealth":
            self._state["health"] = clamp_int(to_int(cmd.get("value"), "value"), 0, self._state["max_health"])
            self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None
            self.emit("health_changed", {"reason": "set", "health": self._state["health"], "alive": self._state["alive"]})
            return {"ok": True, "health": self._state["health"], "alive": self._state["alive"]}
        if cmd_type in ("setMana", "set_mana", "mana"):
            raw = cmd.get("mana") if "value" not in cmd else cmd.get("value")
            value = to_int(raw, "value")
            self._state["mana"] = clamp_int(value, 0, self._state["max_mana"])
            self.emit("mana_changed", {"mana": self._state["mana"], "max_mana": self._state["max_mana"]})
            return {"ok": True, "mana": self._state["mana"], "max_mana": self._state["max_mana"]}
        if cmd_type in ("earnPoints", "losePoints"):
            points = to_int(cmd["points"] if "points" in cmd else 1, "points")
            sign = 1 if cmd_type == "earnPoints" else -1
            self._state["score"] += sign * points
            self.emit("score_changed", {"reason": "earn" if sign > 0 else "lose",
                                        "points": points, "score": self._state["score"]})
            return {"ok": True, "score": self._state["score"]}
        if cmd_type == "setPosition":
            if cmd.get("position") is None:
                self._state["position"] = None
            else:
                pos = cmd["position"] if isinstance(cmd["position"], dict) else {}
                self._state["position"] = {"x": _js_number(pos.get("x") if pos.get("x") else 0),
                                           "y": _js_number(pos.get("y") if pos.get("y") else 0)}
            self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None
            pos_copy = copy.deepcopy(self._state["position"]) if self._state["position"] is not None else None
            self.emit("position_changed", {"position": pos_copy, "alive": self._state["alive"]})
            return {"ok": True, "position": copy.deepcopy(pos_copy), "alive": self._state["alive"]}
        if cmd_type in ("bind", "unbind"):
            if cmd_type == "bind":
                self._state["bound"] = True if "value" not in cmd else bool(cmd["value"])
            else:
                self._state["bound"] = False
            self.emit("bound_changed", {"bound": self._state["bound"]})
            return {"ok": True, "bound": self._state["bound"]}
        if cmd_type in ("addEffect", "addBuff"):
            return {"ok": True, "effects": self.add_buff(cmd.get("name"), {
                "description": cmd.get("description"),
                "auto": cmd.get("auto"),
                "triggerable": cmd.get("triggerable"),
                "passTurn": cmd.get("passTurn"),
                "onTurn": cmd.get("onTurn"),
                "trigger": cmd.get("trigger"),
                "onTrigger": cmd.get("onTrigger"),
            })}
        if cmd_type in ("triggerEffect", "triggerBuff"):
            return self.trigger_buff(cmd.get("name"))
        if cmd_type == "removeBuff":
            return {"ok": True, "effects": self.remove_buff(cmd.get("name"))}
        if cmd_type == "chooseAction":
            return self.choose_action(cmd.get("name"), cmd.get("args") or {})
        if cmd_type == "performTurn":
            return self.perform_turn()
        if cmd_type == "useAbility":
            return self.use_ability(cmd.get("name"), cmd.get("args") or {})
        if cmd_type == "registerAbility":
            return {"ok": True, "abilities": self.register_ability(cmd.get("name"), cmd)}
        if cmd_type == "enableSlot":
            return {"ok": True, "slots": self.enable_slot(cmd.get("key"), cmd.get("adapter"))}
        if cmd_type == "disableSlot":
            return {"ok": True, "slots": self.disable_slot(cmd.get("key"))}
        if cmd_type == "bindSlot":
            return {"ok": True, "slots": self.bind_slot(cmd.get("key"), cmd.get("adapter"))}
        if cmd_type == "unbindSlot":
            return {"ok": True, "slots": self.unbind_slot(cmd.get("key"))}
        if cmd_type == "invokeSlot":
            return self.invoke_slot(cmd.get("key"), cmd.get("method"), cmd.get("args"))
        if cmd_type == "setStatsBase":
            return {"ok": True, "stats": self.set_stats_base(cmd.get("patch") or {})}
        if cmd_type == "setStatsBonus":
            return {"ok": True, "stats": self.set_stats_bonus(cmd.get("patch") or {})}
        if cmd_type == "addStatsBonus":
            return {"ok": True, "stats": self.add_stats_bonus(cmd.get("patch") or {})}
        raise ValueError(f"未知指令类型：{cmd_type}")

    # ---- 快照 / 面板 ----------------------------------------------------
    def get_status(self) -> dict:
        return {"health": self._state["health"], "score": self._state["score"]}

    def snapshot(self) -> dict:
        self._state["alive"] = self._state["health"] > 0 and self._state["position"] is not None
        turn_action = None
        if self._state["turn_action"]:
            turn_action = {"name": self._state["turn_action"]["name"],
                           "args": copy.deepcopy(self._state["turn_action"]["args"])}
        return {
            "name": self._state["name"],
            "max_health": self._state["max_health"],
            "health": self._state["health"],
            "max_mana": self._state["max_mana"],
            "mana": self._state["mana"],
            "score": self._state["score"],
            "enemy": False,
            "bound": self._state["bound"],
            "alive": self._state["alive"],
            "position": copy.deepcopy(self._state["position"]) if self._state["position"] is not None else None,
            "turn_action": turn_action,
            "abilities": self.get_abilities(True),
            "effects": self.get_effects(),
            "status": self.get_status(),
        }

    def get_panel_model(self) -> dict:
        slots = self.list_slots()
        return {
            "unit": self.snapshot(),
            "stats": self.get_stats(),
            "slots": slots,
            "abilities": self.get_abilities(True),
            "effects": self.get_effects(),
            "enabled_slots": [s["key"] for s in slots if s["enabled"]],
        }


class PlayerRuntime:
    """无界面运行门面：供标准壳、CLI 和数值测试复用。"""

    def __init__(self, config=None):
        cfg = config if isinstance(config, dict) else {}
        self.seed = to_int(cfg.get("seed", 0), "seed")
        self.player = PlayerCharacter(cfg)

    def dispatch(self, action):
        return self.player.dispatch(action)

    def tick(self, dt: float = 1.0):
        """纯回合制逻辑，无时间推进；保留标准壳 tick 约定。"""
        return {"ok": True, "tick": 0}

    def snapshot(self):
        return self.player.snapshot()

    def drain_events(self):
        return self.player.drain_events()

    def drainEvents(self):
        return self.player.drain_events()

    def get_panel_model(self):
        return self.player.get_panel_model()

    def getPanelModel(self):
        return self.player.get_panel_model()


def init(config=None):
    return PlayerRuntime(config)


def register(context):
    """标准壳注册钩子：仅报告模块就绪，不自动执行游戏逻辑。"""
    context.emit("module.ready", {
        "module": PRIMARY_PROVIDES,
        "provides": list(PROVIDES),
        "module_id": MODULE_ID,
        "module_code": MODULE_CODE,
        "language": "python",
        "defaults": {
            "name": "Player",
            "max_health": BASE_DEFAULTS["max_health"],
            "mana": 0,
            "max_mana": 0,
        },
        "slots": [s["key"] for s in DEFAULT_SLOTS],
    })
    return {
        "module": PRIMARY_PROVIDES,
        "provides": list(PROVIDES),
        "entry": "PlayerCharacter",
        "runtime": "PlayerRuntime",
    }


def demo_run() -> dict:
    """内置无界面演示：属性、技能、Buff、手动/自动触发与回合推进。"""
    runtime = init({
        "name": "示例玩家",
        "max_health": 120,
        "max_mana": 50,
        "mana": 30,
        "score": 12,
        "position": {"x": 0, "y": 0},
        "attack": 12,
        "defense": 6,
        "crit_rate": 500,
        "crit_damage": 15000,
        "dodge": 300,
        "statsBonus": {"attack_bonus_pct": 1500, "max_health_bonus_pct": 1000},
    })
    player = runtime.player
    player.add_buff("Rage", {
        "description": "每回合自动触发，攻击 +2",
        "auto": True,
        "triggerable": True,
        "onTurn": lambda ctx: player.add_stats_bonus({"attack": 2})["final"]["attack"],
        "onTrigger": lambda ctx: {"rage": True, "turn": player._turn},
    })
    runtime.dispatch({"type": "chooseAction", "name": "Attack", "args": {"target": "dummy"}})
    runtime.dispatch({"type": "performTurn"})
    runtime.dispatch({"type": "useAbility", "name": "Inspect"})
    runtime.dispatch({"type": "triggerBuff", "name": "Rage"})
    runtime.dispatch({"type": "setMana", "value": 45})
    return {
        "schema": SCHEMA,
        "module_id": MODULE_ID,
        "version": VERSION,
        "gm004_version": GM004_VERSION,
        "panel": player.get_panel_model(),
        "snapshot": player.snapshot(),
        "events": player.drain_events(),
    }


# ---------------------------------------------------------------------------
# CLI（无界面数值测试入口）
# ---------------------------------------------------------------------------
def _cmd_demo(_args):
    print(json.dumps(demo_run(), ensure_ascii=False, indent=2))
    return 0


def _cmd_run(args):
    commands = []
    if args.commands:
        commands = json.loads(args.commands)
    elif args.commands_file:
        commands = json.loads(Path(args.commands_file).read_text(encoding="utf-8"))
    config = {
        "name": args.name,
        "max_health": args.max_health,
        "mana": args.mana,
        "max_mana": args.max_mana,
        "seed": args.seed,
    }
    if args.position:
        config["position"] = json.loads(args.position)
    if args.enable_slots:
        config["enableSlots"] = [s.strip() for s in args.enable_slots.split(",") if s.strip()]
    runtime = init(config)
    trace = []
    for command in commands:
        if (command.get("type") or command.get("cmd")) == "tick":
            result = runtime.tick(command.get("dt", 1.0))
        else:
            result = runtime.dispatch(command)
        trace.append({
            "action": command,
            "result": result,
            "snapshot": runtime.snapshot(),
            "events": runtime.drain_events(),
        })
    out = {
        "schema": SCHEMA,
        "seed": runtime.seed,
        "steps": trace,
        "snapshot": runtime.snapshot(),
        "events": runtime.drain_events(),
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


def build_parser():
    parser = argparse.ArgumentParser(description="GM004 玩家角色通用模板 · 无界面逻辑入口")
    sub = parser.add_subparsers(dest="command")

    p_demo = sub.add_parser("demo", help="运行内置无界面演示")
    p_demo.set_defaults(func=_cmd_demo)

    p_run = sub.add_parser("run", help="按 seed 与结构化指令运行")
    p_run.add_argument("--seed", type=int, default=0)
    p_run.add_argument("--name", default="Player")
    p_run.add_argument("--max-health", type=int, default=100)
    p_run.add_argument("--mana", type=int, default=0)
    p_run.add_argument("--max-mana", type=int, default=0)
    p_run.add_argument("--position", default="", help='位置 JSON，如 {"x":0,"y":0}')
    p_run.add_argument("--enable-slots", default="", help="额外启用插槽，逗号分隔，如 movement,collision")
    p_run.add_argument("--commands", default="", help="指令 JSON 数组")
    p_run.add_argument("--commands-file", default="", help="指令 JSON 文件")
    p_run.set_defaults(func=_cmd_run)
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "func", None):
        parser.print_help()
        return 2
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())