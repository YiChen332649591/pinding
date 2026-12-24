#!/usr/bin/env python3
"""GM007 战斗结算（战斗与受击通用模板）· v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM007.json；
接口 IF-007 combat.damage / IF-030 combat.unit / IF-031 combat.view / IF-032 combat.feel（仅预留）。
设计口径：
- 伤害暂定池：物理伤害 + 法术伤害 + 真实伤害（固定伤害）；base_damage / amount 继续按物理伤害兼容；
- 结算顺序不是写死的永久规则：系统级或单次调用可传 pipeline 指定 crit / dodge / defense / bonus 的先后；默认暂定「暴击 → 闪避 → 防御 → 增伤/易伤」；
- 暴击率 / 暴击伤害 / 闪避率沿用 GM003 万分比整数口径（10000 = 100%）；随机源可注入，默认确定性 LCG，便于测试复现；
- 运行时单位状态走 combat.unit：hp / shield / alive / invulnerable / hit_flash / 最小战斗属性；
  属性可通过 set_stats 直接吃 GM003 unit.stats 的 get_state().final；
- 治疗、加盾、无敌定时、tick、重置都在逻辑层；飘字 / 闪白 / 血条 / 死亡表现只读 combat.view；
- 可选插槽 stats / status / weapon / skill / audio 默认关闭；feel（combat.feel）仅预留打击感 6 层表现接口，不实现表现；
- apply_skill_release 可把 GM006 的 skill_released 事件里的 damage / aoe_strike / explode / heal / heal_pct 效果转成结算调用。
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:combat-core"
MODULE_CODE = "GM007"
MODULE_NAME = "战斗结算（战斗与受击通用模板）"
VERSION = "1.0.0"
GM007_VERSION = "0.1.0"
PROVIDES = ["combat.damage", "combat.unit", "combat.view"]
PRIMARY_PROVIDES = "combat.damage"

TEAMS = ("player", "enemy", "neutral")
BP_DENOMINATOR = 10000
DEFAULT_CRIT_DAMAGE = 15000
DEFAULT_HIT_FLASH_DURATION = 0.15
DEFAULT_MAX_FLOAT_TEXTS = 12
DEFAULT_MAX_FLOAT_AGE = 1.6
PIPELINE_STAGES = ("crit", "dodge", "defense", "bonus")
DEFAULT_DAMAGE_PIPELINE = ("crit", "dodge", "defense", "bonus")

RULES = [
    "伤害暂定池 = 物理伤害 + 法术伤害 + 真实伤害（固定伤害）；base_damage / amount 作为物理伤害兼容入口，物理 + 法术部分吃暴击、防御、增伤/易伤，真实伤害保持固定。",
    "结算顺序按游戏而定：CombatSystem({'pipeline': [...]}) 或单次 options.pipeline 可排列 crit / dodge / defense / bonus；默认暂定 crit → dodge → defense → bonus，可改成 dodge → crit 或其它游戏规则。",
    "概率与倍率统一用万分比整数：crit_rate / dodge 封顶 0..10000，crit_damage 默认 15000（1.5 倍）；与 GM003 unit.stats 同口径。",
    "随机源可注入：CombatSystem({'rng': fn, 'seed': n})，测试可固定 results；dodge_override / crit_override 可不掷骰直接验证分支，crit_guarantees_hit=true 可让暴击跳过闪避。",
    "伤害结果 DamageResult 必须保留 source_id / target_id / amount / is_crit 四个基础字段，并记录 physical_damage / magic_damage / true_damage / pipeline、护盾吸收、HP 变化、溢出伤害、死亡等结算字段。",
    "死亡只在 HP 从正数降到 0 时触发一次：alive=false 后 apply_damage 返回 target_dead，heal 也返回 target_dead；reset_unit / reset 可恢复。",
    "无敌 invulnerable 由 set_invulnerable(enabled, duration) 控制；duration>0 时由 tick(delta) 倒计时自动解除，duration<=0 时保持到手动关闭。",
    "受击闪白 hit_flash 与飘字 floating_texts 是表现提示数据，但计时与事件由逻辑层给出；渲染层只读 get_view_state() / combat.view。",
    "属性、状态、武器、技能、音效 5 个插槽默认关闭；feel（combat.feel）只预留打击感 6 层表现接口，默认关闭且不实现表现；需要时 bind_slot + enable_slot 接上，不打开不强制连线。",
    "同名单位 id 不可重复注册；单位属性与视图快照一律深拷贝返回，外部修改不会污染运行时状态。",
]

DEFAULT_SLOTS = [
    {"key": "stats", "name": "角色属性", "interface": "unit.stats", "required": False,
     "default_enabled": False, "provider": "GM003", "status": "ready",
     "note": "角色属性统一取攻击 / 防御 / 暴击 / 闪避；核心自带最小属性字段，可脱离插槽运行"},
    {"key": "status", "name": "状态效果", "interface": "combat.status", "required": False,
     "default_enabled": False, "provider": "G001/M021", "status": "ready",
     "note": "中毒 / 眩晕 / 易伤等状态效果；核心只预留增伤与易伤参数入口"},
    {"key": "weapon", "name": "弹道武器", "interface": "combat.weapon", "required": False,
     "default_enabled": False, "provider": "G001/M022", "status": "ready",
     "note": "武器弹道与单发基础伤害；命中后把 base_damage 传给 apply_damage"},
    {"key": "skill", "name": "技能系统", "interface": "skill.unit", "required": False,
     "default_enabled": False, "provider": "GM006", "status": "ready",
     "note": "技能释放事件 skill_released 可交给 apply_skill_release 转伤害 / 治疗"},
    {"key": "audio", "name": "音效反馈", "interface": "audio.cue", "required": False,
     "default_enabled": False, "provider": "G001/M006", "status": "ready",
     "note": "命中 / 暴击 / 闪避 / 护盾 / 治疗 / 死亡音效 cue"},
    {"key": "feel", "name": "打击感表现", "interface": "combat.feel", "required": False,
     "default_enabled": False, "provider": "表现层（预留）", "status": "reserved",
     "note": "预留接口（参考笔记_Godot打击感6层）：命中时停 / 镜头震动 / 受击闪白 / 击退 / 粒子 / 伤害数字 / 分层音效；只定义 cue 契约，做不做由接入方决定"},
]

EVENT_TYPES = [
    "combat_created", "unit_added", "unit_removed", "unit_state_changed",
    "damage_applied", "damage_dodged", "damage_blocked",
    "shield_added", "healed", "unit_died", "invulnerability_ended",
    "unit_reset", "combat_reset", "slot_bound", "slot_unbound", "slot_invoked", "slot_changed",
]

_MISSING = object()


def _num(value, name: str, default=_MISSING) -> float:
    if value is None:
        if default is not _MISSING:
            return float(default)
        raise ValueError("%s 必须是数字" % name)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise TypeError("%s 必须是数字" % name)
    v = float(value)
    if not math.isfinite(v):
        raise ValueError("%s 必须是有限数字" % name)
    return v


def _int(value, name: str, default=_MISSING) -> int:
    if value is None:
        if default is not _MISSING:
            return int(default)
        raise ValueError("%s 必须是整数" % name)
    if isinstance(value, bool):
        raise TypeError("%s 必须是整数" % name)
    if isinstance(value, int):
        return int(value)
    if isinstance(value, float):
        if not math.isfinite(value) or not value.is_integer():
            raise ValueError("%s 必须是整数" % name)
        return int(value)
    raise TypeError("%s 必须是整数" % name)


def _clamp(v, lo, hi):
    return max(lo, min(hi, v))


def _clamp_bp(v: int) -> int:
    return _clamp(int(v), 0, BP_DENOMINATOR)


def _round6(v: float) -> float:
    return round(float(v) + 0.0, 6)


def _round_half_up(v: float) -> int:
    if v <= 0:
        return 0
    return int(math.floor(v + 0.5))


def _bp_apply(value: float, bp: int) -> int:
    return _round_half_up(value * float(bp) / float(BP_DENOMINATOR))


def normalize_pipeline(pipeline=None) -> list:
    if pipeline is None:
        return list(DEFAULT_DAMAGE_PIPELINE)
    if not isinstance(pipeline, (list, tuple)):
        raise TypeError("pipeline 必须是数组")
    out = [str(stage) for stage in pipeline]
    if len(out) != len(PIPELINE_STAGES) or sorted(out) != sorted(PIPELINE_STAGES):
        raise ValueError("pipeline 必须是 %s 的排列" % "/".join(PIPELINE_STAGES))
    return out


def _hp_ratio_bp(hp, max_hp) -> int:
    if max_hp <= 0:
        return 0
    return _clamp(int(_round_half_up(float(hp) * BP_DENOMINATOR / float(max_hp))), 0, BP_DENOMINATOR)


class RandomSource:
    """确定性 LCG 随机源（0 <= x < 1）；同一 seed 在 Python / JS 得到同一序列。"""

    def __init__(self, seed=1):
        self.seed = int(seed) & 0xFFFFFFFF
        self.state = self.seed if self.seed != 0 else 0x9E3779B9

    def next(self) -> float:
        self.state = (1664525 * self.state + 1013904223) & 0xFFFFFFFF
        return self.state / 4294967296.0

    def __call__(self) -> float:
        return self.next()


def extract_stats(stats) -> dict:
    """从字典或 GM003 风格对象提取战斗属性；支持 {'final': {...}} 或直接平铺字段。"""
    if stats is None:
        return {}
    data = stats
    if not isinstance(data, dict):
        for name in ("get_state", "getState", "get_stats", "getStats", "snapshot"):
            fn = getattr(data, name, None)
            if callable(fn):
                data = fn()
                break
        else:
            data = {k: getattr(data, k) for k in ("attack", "defense", "crit_rate", "crit_damage", "dodge") if hasattr(data, k)}
    if not isinstance(data, dict):
        return {}
    if isinstance(data.get("final"), dict):
        data = data["final"]
    out = {}
    if "attack" in data:
        out["attack"] = max(0.0, _num(data["attack"], "attack"))
    if "defense" in data:
        out["defense"] = max(0.0, _num(data["defense"], "defense"))
    if "crit_rate" in data:
        out["crit_rate"] = _clamp_bp(_int(data["crit_rate"], "crit_rate"))
    elif "crit_rate_bp" in data:
        out["crit_rate"] = _clamp_bp(_int(data["crit_rate_bp"], "crit_rate_bp"))
    if "crit_damage" in data:
        out["crit_damage"] = max(0, _int(data["crit_damage"], "crit_damage"))
    elif "crit_damage_bp" in data:
        out["crit_damage"] = max(0, _int(data["crit_damage_bp"], "crit_damage_bp"))
    if "dodge" in data:
        out["dodge"] = _clamp_bp(_int(data["dodge"], "dodge"))
    elif "dodge_bp" in data:
        out["dodge"] = _clamp_bp(_int(data["dodge_bp"], "dodge_bp"))
    return out


def normalize_unit(unit_id, options=None, defaults=None) -> dict:
    uid = str(unit_id or "").strip()
    if not uid:
        raise ValueError("unit_id 不能为空")
    opts = copy.deepcopy(options) if isinstance(options, dict) else {}
    if options is not None and not isinstance(options, dict):
        raise TypeError("单位配置必须是字典")
    d = defaults or {}
    max_hp = _num(opts.get("max_hp", opts.get("health_max", d.get("max_hp", 100))), "max_hp")
    if max_hp <= 0:
        raise ValueError("max_hp 必须大于 0")
    hp = _num(opts.get("hp", opts.get("health", max_hp)), "hp")
    if hp < 0 or hp > max_hp:
        raise ValueError("hp 必须在 0..max_hp 之间")
    alive_opt = opts.get("alive", hp > 0)
    alive = bool(alive_opt) and hp > 0
    if not alive:
        hp = 0.0
    shield = max(0.0, _num(opts.get("shield", 0), "shield"))
    team = str(opts.get("team", "neutral"))
    if team not in TEAMS:
        raise ValueError("team 必须是 %s" % "/".join(TEAMS))

    base_stats = {
        "attack": max(0.0, _num(opts.get("attack", d.get("attack", 0)), "attack")),
        "defense": max(0.0, _num(opts.get("defense", d.get("defense", 0)), "defense")),
        "crit_rate": _clamp_bp(_int(opts.get("crit_rate", opts.get("crit_rate_bp", d.get("crit_rate", 0))), "crit_rate")),
        "crit_damage": max(0, _int(opts.get("crit_damage", opts.get("crit_damage_bp", d.get("crit_damage", DEFAULT_CRIT_DAMAGE))), "crit_damage")),
        "dodge": _clamp_bp(_int(opts.get("dodge", opts.get("dodge_bp", d.get("dodge", 0))), "dodge")),
    }
    if "stats" in opts and opts["stats"] is not None:
        base_stats.update(extract_stats(opts["stats"]))

    invuln = bool(opts.get("invulnerable", False))
    invuln_timer = max(0.0, _num(opts.get("invulnerable_timer", 0), "invulnerable_timer"))
    hit_flash_duration = max(0.0, _num(opts.get("hit_flash_duration", d.get("hit_flash_duration", DEFAULT_HIT_FLASH_DURATION)), "hit_flash_duration"))
    tags = opts.get("tags", [])
    if not isinstance(tags, list):
        raise TypeError("tags 必须是数组")
    meta = opts.get("meta", {})
    if not isinstance(meta, dict):
        raise TypeError("meta 必须是字典")

    return {
        "id": uid,
        "name": str(opts.get("name", uid)),
        "team": team,
        "hp": hp,
        "max_hp": max_hp,
        "shield": shield,
        "alive": alive,
        "invulnerable": invuln,
        "invulnerable_timer": invuln_timer,
        "hit_flash": 0.0,
        "hit_flash_duration": hit_flash_duration,
        "attack": base_stats["attack"],
        "defense": base_stats["defense"],
        "crit_rate": base_stats["crit_rate"],
        "crit_damage": base_stats["crit_damage"],
        "dodge": base_stats["dodge"],
        "last_damage_taken": 0,
        "last_damage_dealt": 0,
        "last_heal": 0,
        "damage_taken_total": 0,
        "damage_dealt_total": 0,
        "healing_total": 0,
        "kills": 0,
        "deaths": 0,
        "tags": [str(t) for t in tags],
        "meta": copy.deepcopy(meta),
        "initial": copy.deepcopy({
            "hp": hp, "max_hp": max_hp, "shield": shield, "alive": alive,
            "invulnerable": invuln, "invulnerable_timer": invuln_timer,
            "hit_flash": 0.0, "hit_flash_duration": hit_flash_duration,
            "attack": base_stats["attack"], "defense": base_stats["defense"],
            "crit_rate": base_stats["crit_rate"], "crit_damage": base_stats["crit_damage"],
            "dodge": base_stats["dodge"],
        }),
    }


def _empty_damage_result(source_id, target_id, reason="ok"):
    return {
        "ok": True,
        "source_id": "" if source_id is None else str(source_id),
        "target_id": "" if target_id is None else str(target_id),
        "amount": 0,
        "base_damage": 0,
        "physical_damage": 0,
        "magic_damage": 0,
        "true_damage": 0,
        "pipeline": list(DEFAULT_DAMAGE_PIPELINE),
        "pre_crit_damage": 0,
        "is_crit": False,
        "is_dodged": False,
        "blocked": False,
        "reason": reason,
        "crit_multiplier": BP_DENOMINATOR,
        "defense_reduction": 0,
        "damage_bonus_bp": 0,
        "damage_taken_bp": 0,
        "shield_absorbed": 0,
        "shield_before": 0,
        "shield_after": 0,
        "hp_damage": 0,
        "hp_before": 0,
        "hp_after": 0,
        "overkill": 0,
        "killed": False,
        "damage_type": "generic",
        "tags": [],
        "seq": 0,
    }


class CombatSystem:
    """通用战斗结算运行时：单位注册、伤害 / 治疗 / 护盾 / 无敌 / 死亡、事件与只读视图。"""

    def __init__(self, options=None):
        opts = copy.deepcopy(options) if isinstance(options, dict) else {}
        if options is not None and not isinstance(options, dict):
            raise TypeError("options 必须是字典")
        self.system_id = str(opts.get("system_id", opts.get("id", "combat")))
        self.seed = _int(opts.get("seed", 1), "seed")
        rng = opts.get("rng")
        if rng is not None and not callable(rng):
            raise TypeError("rng 必须是可调用对象")
        self.rng = rng if rng is not None else RandomSource(self.seed)
        self.hit_flash_duration = max(0.0, _num(opts.get("hit_flash_duration", DEFAULT_HIT_FLASH_DURATION), "hit_flash_duration"))
        self.max_float_texts = max(1, _int(opts.get("max_float_texts", DEFAULT_MAX_FLOAT_TEXTS), "max_float_texts"))
        self.pipeline = normalize_pipeline(opts.get("pipeline"))
        self.crit_guarantees_hit = bool(opts.get("crit_guarantees_hit", False))
        self._units = {}
        self._order = []
        self._initial_specs = {}
        self._initial_order = []
        self._events = []
        self._listeners = []
        self._last_event = None
        self._last_result = None
        self._floating = []
        self._action_seq = 0
        self._float_seq = 0
        self._tick = 0.0
        self._totals = {
            "damage_dealt": 0, "damage_taken": 0, "shield_absorbed": 0,
            "healed": 0, "kills": 0, "deaths": 0, "dodges": 0, "blocks": 0,
        }
        self._slots = {}
        for spec in DEFAULT_SLOTS:
            item = copy.deepcopy(spec)
            item["enabled"] = bool(item.get("default_enabled", False))
            item["bound"] = False
            self._slots[item["key"]] = item
        self._slot_adapters = {}
        slot_adapters = opts.get("slot_adapters")
        if isinstance(slot_adapters, dict):
            for key, adapter in slot_adapters.items():
                if key in self._slots and adapter is not None:
                    self._set_slot_adapter(key, adapter, emit_event=False)
        self._emit_event("combat_created", {"units": []})

    # ---- 事件与订阅 -----------------------------------------------------
    def emit(self, event_type: str, payload=None):
        data = {"system_id": self.system_id}
        if isinstance(payload, dict):
            data.update(copy.deepcopy(payload))
        event = {"type": event_type, "payload": data}
        self._events.append(event)
        self._last_event = event
        for callback in list(self._listeners):
            try:
                callback(copy.deepcopy(event))
            except Exception:
                pass
        return copy.deepcopy(event)

    def _emit_event(self, event_type: str, payload=None):
        return self.emit(event_type, payload)

    def subscribe(self, callback):
        if not callable(callback):
            return lambda: None
        self._listeners.append(callback)

        def unsubscribe():
            if callback in self._listeners:
                self._listeners.remove(callback)
                return True
            return False

        return unsubscribe

    def drain_events(self):
        queue = self._events[:]
        self._events.clear()
        return copy.deepcopy(queue)

    def drainEvents(self):
        return self.drain_events()

    # ---- 插槽（与 GM004 / GM005 / GM006 同一套 bindSlot / enableSlot / invokeSlot 口径） ----
    def list_slots(self):
        return copy.deepcopy(list(self._slots.values()))

    def listSlots(self):
        return self.list_slots()

    def get_slot(self, key: str):
        item = self._slots.get(key)
        return copy.deepcopy(item) if item else None

    def getSlot(self, key: str):
        return self.get_slot(key)

    @staticmethod
    def _adapter_methods(adapter) -> list:
        if isinstance(adapter, dict):
            return sorted([k for k, v in adapter.items() if isinstance(k, str) and callable(v)])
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
            raise ValueError("未知插槽：%s" % key)
        if adapter is None:
            raise TypeError("插槽 %s 的适配器必须是对象" % key)
        self._slot_adapters[key] = adapter
        slot["bound"] = True
        methods = self._adapter_methods(adapter)
        slot["methods"] = methods
        if emit_event:
            self._emit_event("slot_bound", {
                "key": key, "interface": slot.get("interface", ""),
                "provider": slot.get("provider", ""), "methods": methods,
            })
        return self.list_slots()

    def bind_slot(self, key: str, adapter):
        return self._set_slot_adapter(key, adapter, emit_event=True)

    def bindSlot(self, key: str, adapter):
        return self.bind_slot(key, adapter)

    def unbind_slot(self, key: str):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError("未知插槽：%s" % key)
        if not slot.get("bound"):
            return self.list_slots()
        self._slot_adapters.pop(key, None)
        slot["bound"] = False
        slot["methods"] = []
        self._emit_event("slot_unbound", {"key": key, "interface": slot.get("interface", "")})
        return self.list_slots()

    def unbindSlot(self, key: str):
        return self.unbind_slot(key)

    def get_slot_binding(self, key: str):
        slot = self._slots.get(key)
        if not slot:
            return None
        adapter = self._slot_adapters.get(key)
        return {
            "key": key, "interface": slot.get("interface", ""),
            "provider": slot.get("provider", ""), "enabled": bool(slot.get("enabled")),
            "bound": bool(slot.get("bound")),
            "methods": self._adapter_methods(adapter) if slot.get("bound") and adapter is not None else [],
        }

    def getSlotBinding(self, key: str):
        return self.get_slot_binding(key)

    def invoke_slot(self, key: str, method: str, args=None):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError("未知插槽：%s" % key)
        name = str(method or "").strip()
        if not name:
            raise ValueError("invoke_slot 缺少 method")
        if not slot.get("enabled"):
            raise ValueError("插槽未启用：%s" % key)
        adapter = self._slot_adapters.get(key)
        if not slot.get("bound") or adapter is None:
            raise ValueError("插槽未绑定：%s" % key)
        fn = self._adapter_method(adapter, name)
        if fn is None:
            raise ValueError("插槽 %s 的方法不存在：%s" % (key, name))
        call_args = [] if args is None else args
        if not isinstance(call_args, (list, tuple)):
            raise TypeError("args 必须是数组")
        result = fn(*call_args)
        self._emit_event("slot_invoked", {
            "key": key, "interface": slot.get("interface", ""), "method": name,
        })
        return {"ok": True, "key": key, "method": name, "result": copy.deepcopy(result)}

    def invokeSlot(self, key: str, method: str, args=None):
        return self.invoke_slot(key, method, args)

    def enable_slot(self, key: str, adapter=None):
        if adapter is not None:
            self._set_slot_adapter(key, adapter, emit_event=True)
        slot = self._slots.get(key)
        if not slot:
            raise ValueError("未知插槽：%s" % key)
        if slot["enabled"]:
            return self.list_slots()
        slot["enabled"] = True
        self._emit_event("slot_changed", {
            "key": key, "enabled": True,
            "interface": slot.get("interface", ""), "status": slot.get("status", ""),
        })
        return self.list_slots()

    def enableSlot(self, key: str, adapter=None):
        return self.enable_slot(key, adapter)

    def disable_slot(self, key: str):
        slot = self._slots.get(key)
        if not slot:
            raise ValueError("未知插槽：%s" % key)
        if not slot["enabled"]:
            return self.list_slots()
        slot["enabled"] = False
        self._emit_event("slot_changed", {
            "key": key, "enabled": False,
            "interface": slot.get("interface", ""), "status": slot.get("status", ""),
        })
        return self.list_slots()

    def disableSlot(self, key: str):
        return self.disable_slot(key)

    # ---- 单位管理 -------------------------------------------------------
    def _unit_state(self, u: dict) -> dict:
        return {
            "id": u["id"], "name": u["name"], "team": u["team"],
            "hp": u["hp"], "max_hp": u["max_hp"], "hp_ratio_bp": _hp_ratio_bp(u["hp"], u["max_hp"]),
            "shield": u["shield"], "alive": u["alive"],
            "invulnerable": u["invulnerable"], "invulnerable_timer": _round6(u["invulnerable_timer"]),
            "hit_flash": _round6(u["hit_flash"]), "hit_flash_duration": u["hit_flash_duration"],
            "attack": u["attack"], "defense": u["defense"], "crit_rate": u["crit_rate"],
            "crit_damage": u["crit_damage"], "dodge": u["dodge"],
            "last_damage_taken": u["last_damage_taken"], "last_damage_dealt": u["last_damage_dealt"],
            "last_heal": u["last_heal"],
            "damage_taken_total": u["damage_taken_total"], "damage_dealt_total": u["damage_dealt_total"],
            "healing_total": u["healing_total"], "kills": u["kills"], "deaths": u["deaths"],
            "tags": list(u["tags"]), "meta": copy.deepcopy(u["meta"]),
        }

    def add_unit(self, unit_id, options=None):
        uid = str(unit_id or "").strip()
        if not uid:
            raise ValueError("unit_id 不能为空")
        if uid in self._units:
            raise ValueError("单位已存在：%s" % uid)
        spec = normalize_unit(uid, options, defaults={"hit_flash_duration": self.hit_flash_duration})
        u = copy.deepcopy(spec)
        u.pop("initial", None)
        self._units[uid] = u
        self._initial_specs[uid] = copy.deepcopy(u)
        self._initial_order.append(uid)
        self._order.append(uid)
        self._emit_event("unit_added", {"unit": self._unit_state(u)})
        return self._unit_state(u)

    addUnit = add_unit

    def remove_unit(self, unit_id: str) -> bool:
        uid = str(unit_id or "")
        if uid not in self._units:
            return False
        self._units.pop(uid, None)
        if uid in self._order:
            self._order.remove(uid)
        self._initial_specs.pop(uid, None)
        if uid in self._initial_order:
            self._initial_order.remove(uid)
        self._emit_event("unit_removed", {"unit_id": uid})
        return True

    removeUnit = remove_unit

    def has_unit(self, unit_id: str) -> bool:
        return str(unit_id or "") in self._units

    hasUnit = has_unit

    def get_unit_state(self, unit_id: str):
        u = self._units.get(str(unit_id or ""))
        return self._unit_state(u) if u else None

    getUnitState = get_unit_state

    def list_units(self):
        return [self._unit_state(self._units[uid]) for uid in self._order]

    listUnits = list_units

    def set_stats(self, unit_id: str, stats):
        u = self._units.get(str(unit_id or ""))
        if not u:
            raise ValueError("未知单位：%s" % unit_id)
        parsed = extract_stats(stats)
        for key in ("attack", "defense", "crit_rate", "crit_damage", "dodge"):
            if key in parsed:
                u[key] = parsed[key]
        self._emit_event("unit_state_changed", {"unit_id": u["id"], "reason": "set_stats"})
        return self._unit_state(u)

    setStats = set_stats

    def set_invulnerable(self, unit_id: str, enabled: bool, duration=0.0):
        u = self._units.get(str(unit_id or ""))
        if not u:
            return {"ok": False, "reason": "unknown_unit", "unit_id": str(unit_id or "")}
        flag = bool(enabled)
        secs = max(0.0, _num(duration, "duration", 0))
        u["invulnerable"] = flag
        u["invulnerable_timer"] = secs if (flag and secs > 0) else 0.0
        self._emit_event("unit_state_changed", {"unit_id": u["id"], "reason": "set_invulnerable"})
        return {
            "ok": True, "unit_id": u["id"], "invulnerable": u["invulnerable"],
            "invulnerable_timer": _round6(u["invulnerable_timer"]),
        }

    setInvulnerable = set_invulnerable

    def tick(self, delta):
        dt = _num(delta, "delta")
        if dt < 0:
            raise ValueError("delta 不能为负数")
        self._tick = _round6(self._tick + dt)
        for uid in self._order:
            u = self._units[uid]
            if u["hit_flash"] > 0:
                u["hit_flash"] = max(0.0, u["hit_flash"] - dt)
            if u["invulnerable"] and u["invulnerable_timer"] > 0:
                u["invulnerable_timer"] = max(0.0, u["invulnerable_timer"] - dt)
                if u["invulnerable_timer"] <= 1e-9:
                    u["invulnerable_timer"] = 0.0
                    u["invulnerable"] = False
                    self._emit_event("invulnerability_ended", {"unit_id": u["id"]})
        return self.get_view_state()

    # ---- 结算核心 -------------------------------------------------------
    def _next_action_seq(self) -> int:
        self._action_seq += 1
        return self._action_seq

    def _push_floating(self, target_id, kind, text, amount=0, is_crit=False, killed=False):
        self._float_seq += 1
        self._floating.append({
            "seq": self._float_seq, "target_id": str(target_id), "kind": kind,
            "text": str(text), "amount": amount, "is_crit": bool(is_crit),
            "killed": bool(killed), "age": 0.0,
        })
        if len(self._floating) > self.max_float_texts:
            self._floating = self._floating[-self.max_float_texts:]
        return self._floating[-1]

    def _resolve_damage(self, source_id, target_id, options=None) -> dict:
        opts = copy.deepcopy(options) if isinstance(options, dict) else {}
        if options is not None and not isinstance(options, dict):
            raise TypeError("options 必须是字典")
        sid = "" if source_id is None else str(source_id)
        tid = "" if target_id is None else str(target_id)
        result = _empty_damage_result(sid, tid)
        result["damage_type"] = str(opts.get("damage_type", "generic"))
        tags = opts.get("tags", [])
        if not isinstance(tags, list):
            raise TypeError("tags 必须是数组")
        result["tags"] = [str(t) for t in tags]

        target = self._units.get(tid)
        if not target:
            result["ok"] = False
            result["reason"] = "unknown_target"
            return result
        source = self._units.get(sid) if sid else None
        if sid and not source:
            result["ok"] = False
            result["reason"] = "unknown_source"
            return result
        if not target["alive"]:
            result["ok"] = False
            result["reason"] = "target_dead"
            result["hp_before"] = target["hp"]
            result["hp_after"] = target["hp"]
            result["shield_before"] = target["shield"]
            result["shield_after"] = target["shield"]
            return result

        result["hp_before"] = target["hp"]
        result["hp_after"] = target["hp"]
        result["shield_before"] = target["shield"]
        result["shield_after"] = target["shield"]

        bonus_bp = _int(opts.get("damage_bonus_bp", 0), "damage_bonus_bp")
        taken_bp = _int(opts.get("damage_taken_bp", 0), "damage_taken_bp")
        result["damage_bonus_bp"] = bonus_bp
        result["damage_taken_bp"] = taken_bp

        if target["invulnerable"]:
            result["blocked"] = True
            result["reason"] = "invulnerable"
            result["seq"] = self._next_action_seq()
            return result

        # 伤害池：物理 + 法术 + 真实（固定）；base_damage / amount 作为物理兼容入口
        typed_keys_present = any(k in opts for k in ("physical_damage", "magic_damage", "true_damage", "fixed_damage"))
        if "physical_damage" in opts:
            physical_damage = _num(opts.get("physical_damage"), "physical_damage")
        elif "base_damage" in opts or "amount" in opts:
            raw_opt = opts.get("base_damage", opts.get("amount"))
            physical_damage = _num(raw_opt, "base_damage")
        elif typed_keys_present:
            physical_damage = 0.0
        else:
            physical_damage = float(source["attack"]) if source else 0.0
        magic_damage = _num(opts.get("magic_damage", 0), "magic_damage")
        true_opt = opts.get("true_damage", opts.get("fixed_damage", 0))
        true_damage = _num(true_opt, "true_damage")
        if physical_damage < 0:
            raise ValueError("physical_damage 不能为负数")
        if magic_damage < 0:
            raise ValueError("magic_damage 不能为负数")
        if true_damage < 0:
            raise ValueError("true_damage 不能为负数")
        base_damage = physical_damage + magic_damage + true_damage
        result["physical_damage"] = physical_damage
        result["magic_damage"] = magic_damage
        result["true_damage"] = true_damage
        result["base_damage"] = base_damage
        result["pre_crit_damage"] = base_damage
        pipeline = normalize_pipeline(opts.get("pipeline", self.pipeline))
        result["pipeline"] = pipeline[:]
        if base_damage <= 0:
            result["amount"] = 0
            result["seq"] = self._next_action_seq()
            return result

        rng = opts.get("rng") if callable(opts.get("rng")) else self.rng
        can_dodge = bool(opts.get("can_dodge", True)) and not bool(opts.get("guaranteed_hit", False))
        can_crit = bool(opts.get("can_crit", True))
        dodge_override = opts.get("dodge_override")
        crit_override = opts.get("crit_override")
        crit_guarantees_hit = bool(opts.get("crit_guarantees_hit", self.crit_guarantees_hit))

        modifiable = float(physical_damage + magic_damage)  # 物理 + 法术：吃暴击 / 防御 / 增伤
        fixed = float(true_damage)                          # 真实 / 固定：不被暴击、防御、百分比增伤改动
        is_crit = False
        crit_mult = BP_DENOMINATOR
        dodged = False

        for stage in pipeline:
            if stage == "crit":
                if crit_override is True:
                    is_crit = True
                elif crit_override is False:
                    is_crit = False
                elif can_crit and source and source["crit_rate"] > 0:
                    roll = float(rng())
                    is_crit = roll < (float(source["crit_rate"]) / BP_DENOMINATOR)
                if is_crit:
                    crit_mult = int(source["crit_damage"]) if source else BP_DENOMINATOR
                    if crit_mult <= 0:
                        crit_mult = BP_DENOMINATOR
                    if modifiable > 0:
                        modifiable = float(_bp_apply(modifiable, crit_mult))
                result["is_crit"] = is_crit
                result["crit_multiplier"] = crit_mult
            elif stage == "dodge":
                if crit_guarantees_hit and is_crit:
                    dodged = False
                elif dodge_override is True:
                    dodged = True
                elif dodge_override is False:
                    dodged = False
                elif can_dodge and target["dodge"] > 0:
                    roll = float(rng())
                    dodged = roll < (float(target["dodge"]) / BP_DENOMINATOR)
                else:
                    dodged = False
                if dodged:
                    result["is_dodged"] = True
                    result["reason"] = "dodged"
                    result["amount"] = 0
                    result["seq"] = self._next_action_seq()
                    return result
            elif stage == "defense":
                if modifiable > 0:
                    defense = max(0.0, float(target["defense"]))
                    mitigated = max(1.0, modifiable - defense)
                    result["defense_reduction"] = max(0.0, modifiable - mitigated)
                    modifiable = mitigated
            elif stage == "bonus":
                mult_bp = max(0, BP_DENOMINATOR + bonus_bp + taken_bp)
                if modifiable > 0:
                    modifiable = float(max(1, _bp_apply(modifiable, mult_bp)))

        amount = int(_round_half_up(modifiable)) + int(_round_half_up(fixed)) if base_damage > 0 else 0
        result["amount"] = int(amount)
        result["defense_reduction"] = int(_round_half_up(result["defense_reduction"])) if result["defense_reduction"] > 0 else 0
        result["seq"] = self._next_action_seq()
        # 预览护盾/血量结果（apply_damage 时按同一公式落地）
        absorbed = min(target["shield"], result["amount"])
        hp_damage = result["amount"] - absorbed
        hp_after = max(0.0, target["hp"] - hp_damage)
        result["shield_absorbed"] = absorbed
        result["shield_after"] = target["shield"] - absorbed
        result["hp_damage"] = hp_damage
        result["hp_after"] = hp_after
        result["overkill"] = max(0.0, hp_damage - target["hp"])
        result["killed"] = bool(target["alive"] and hp_after <= 0 and target["hp"] > 0)
        return result

    def calculate_damage(self, source_id, target_id, options=None) -> dict:
        """只计算并预览结果，不改单位血量 / 护盾、不发事件、不计入 totals。"""
        return self._resolve_damage(source_id, target_id, options)

    calculateDamage = calculate_damage

    def apply_damage(self, source_id, target_id, options=None) -> dict:
        opts = copy.deepcopy(options) if isinstance(options, dict) else {}
        result = self._resolve_damage(source_id, target_id, opts)
        if not result.get("ok"):
            return copy.deepcopy(result)
        target = self._units.get(result["target_id"])
        source = self._units.get(result["source_id"]) if result["source_id"] else None
        self._last_result = copy.deepcopy(result)

        if result["blocked"]:
            self._totals["blocks"] += 1
            self._push_floating(target["id"], "block", "免疫", 0)
            self._emit_event("damage_blocked", result)
            return copy.deepcopy(result)

        if result["is_dodged"]:
            self._totals["dodges"] += 1
            self._push_floating(target["id"], "dodge", "闪避", 0)
            self._emit_event("damage_dodged", result)
            return copy.deepcopy(result)

        amount = int(result["amount"])
        absorbed = min(float(target["shield"]), float(amount))
        shield_after = float(target["shield"]) - absorbed
        hp_before = float(target["hp"])
        hp_damage = float(amount) - absorbed
        hp_after = max(0.0, hp_before - hp_damage)
        overkill = max(0.0, hp_damage - hp_before)
        killed = bool(target["alive"] and hp_after <= 0 and hp_before > 0)

        target["shield"] = shield_after
        target["hp"] = hp_after
        target["last_damage_taken"] = amount
        target["damage_taken_total"] = target["damage_taken_total"] + amount
        if amount > 0:
            target["hit_flash"] = float(target["hit_flash_duration"])
        if source and source is not target:
            source["last_damage_dealt"] = amount
            source["damage_dealt_total"] = source["damage_dealt_total"] + amount
        elif source is target:
            source["last_damage_dealt"] = amount
            source["damage_dealt_total"] = source["damage_dealt_total"] + amount
        if killed:
            target["alive"] = False
            target["deaths"] += 1
            if source and source is not target:
                source["kills"] += 1

        self._totals["damage_dealt"] += amount
        self._totals["damage_taken"] += amount
        self._totals["shield_absorbed"] += int(_round_half_up(absorbed))
        if killed:
            self._totals["kills"] += 1
            self._totals["deaths"] += 1

        result["shield_absorbed"] = absorbed
        result["shield_before"] = float(result.get("shield_before", 0))
        result["shield_after"] = shield_after
        result["hp_before"] = hp_before
        result["hp_after"] = hp_after
        result["hp_damage"] = hp_damage
        result["overkill"] = overkill
        result["killed"] = killed
        self._last_result = copy.deepcopy(result)

        if amount > 0:
            if killed:
                text = "击杀 -%d" % amount
                kind = "kill"
            elif result["is_crit"]:
                text = "暴击 -%d" % amount
                kind = "crit"
            else:
                text = "-%d" % amount
                kind = "damage"
            self._push_floating(target["id"], kind, text, amount, is_crit=result["is_crit"], killed=killed)

        self._emit_event("damage_applied", result)
        if killed:
            self._emit_event("unit_died", {
                "source_id": result["source_id"], "target_id": target["id"],
                "team": target["team"], "overkill": overkill, "damage": amount,
            })
        return copy.deepcopy(result)

    applyDamage = apply_damage

    def heal(self, source_id, target_id, amount, options=None) -> dict:
        opts = copy.deepcopy(options) if isinstance(options, dict) else {}
        sid = "" if source_id is None else str(source_id)
        tid = "" if target_id is None else str(target_id)
        target = self._units.get(tid)
        base = {
            "ok": False, "source_id": sid, "target_id": tid, "amount_requested": 0,
            "amount_healed": 0, "hp_before": 0, "hp_after": 0, "overheal": 0,
            "reason": "ok", "heal_bonus_bp": 0, "seq": 0,
        }
        if not target:
            base["reason"] = "unknown_target"
            return base
        source = self._units.get(sid) if sid else None
        if sid and not source:
            base["reason"] = "unknown_source"
            return base
        base["hp_before"] = target["hp"]
        base["hp_after"] = target["hp"]
        if not target["alive"]:
            base["reason"] = "target_dead"
            return base
        raw = _num(amount, "amount", 0)
        if raw < 0:
            raise ValueError("amount 不能为负数")
        bonus_bp = _int(opts.get("heal_bonus_bp", 0), "heal_bonus_bp")
        bonus_bp = max(-BP_DENOMINATOR, bonus_bp)
        effective = _bp_apply(raw, max(0, BP_DENOMINATOR + bonus_bp))
        hp_before = float(target["hp"])
        healed = min(float(effective), max(0.0, float(target["max_hp"]) - hp_before))
        hp_after = hp_before + healed
        target["hp"] = hp_after
        target["last_heal"] = healed
        target["healing_total"] = target["healing_total"] + healed
        base.update({
            "ok": True, "reason": "ok", "amount_requested": raw,
            "amount_healed": healed, "hp_before": hp_before, "hp_after": hp_after,
            "overheal": max(0.0, float(effective) - healed),
            "heal_bonus_bp": bonus_bp, "seq": self._next_action_seq(),
        })
        self._totals["healed"] += int(_round_half_up(healed))
        if healed > 0:
            self._push_floating(target["id"], "heal", "+%d" % _round_half_up(healed), _round_half_up(healed))
            self._emit_event("healed", base)
        self._last_result = copy.deepcopy(base)
        return copy.deepcopy(base)

    def add_shield(self, target_id, amount, source_id=None) -> dict:
        tid = str(target_id or "")
        target = self._units.get(tid)
        sid = "" if source_id is None else str(source_id)
        base = {
            "ok": False, "target_id": tid, "source_id": sid, "amount": 0,
            "shield_before": 0, "shield_after": 0, "reason": "ok", "seq": 0,
        }
        if not target:
            base["reason"] = "unknown_target"
            return base
        if not target["alive"]:
            base["reason"] = "target_dead"
            base["shield_before"] = target["shield"]
            base["shield_after"] = target["shield"]
            return base
        val = _num(amount, "amount", 0)
        if val < 0:
            raise ValueError("amount 不能为负数")
        add = _round_half_up(val)
        before = target["shield"]
        target["shield"] = before + add
        base.update({
            "ok": True, "reason": "ok", "amount": add,
            "shield_before": before, "shield_after": target["shield"],
            "seq": self._next_action_seq(),
        })
        if add > 0:
            self._push_floating(target["id"], "shield", "+护盾 %d" % add, add)
            self._emit_event("shield_added", base)
        self._last_result = copy.deepcopy(base)
        return copy.deepcopy(base)

    addShield = add_shield

    # ---- 技能事件转结算（衔接 GM006） ------------------------------------
    @staticmethod
    def _resolve_target_ids(target_ids, payload):
        out = []
        raw = target_ids
        if raw is None and isinstance(payload, dict):
            raw = payload.get("target_ids", payload.get("target"))
        if raw is None:
            return out
        if isinstance(raw, (str, int)):
            if str(raw):
                out.append(str(raw))
        elif isinstance(raw, dict):
            for key in ("id", "target_id", "unit_id"):
                if raw.get(key) is not None and str(raw.get(key)):
                    out.append(str(raw.get(key)))
                    break
        elif isinstance(raw, (list, tuple)):
            for item in raw:
                if isinstance(item, dict):
                    for key in ("id", "target_id", "unit_id"):
                        if item.get(key) is not None and str(item.get(key)):
                            out.append(str(item.get(key)))
                            break
                elif item is not None and str(item):
                    out.append(str(item))
        return out

    def apply_skill_release(self, payload, caster_id=None, target_ids=None) -> dict:
        """把 GM006 skill_released 的 damage / aoe_strike / explode / heal / heal_pct 效果转成结算。"""
        if not isinstance(payload, dict):
            raise TypeError("payload 必须是字典")
        caster = caster_id if caster_id is not None else payload.get("caster_id")
        caster = "" if caster is None else str(caster)
        skill_id = str(payload.get("skill_id", ""))
        out = {
            "ok": False, "caster_id": caster, "skill_id": skill_id,
            "skill_name": str(payload.get("skill_name", skill_id)),
            "results": [], "skipped_effects": 0, "reason": "ok",
        }
        if not caster or caster not in self._units:
            out["reason"] = "missing_caster"
            return out
        effects = payload.get("effects", [])
        if not isinstance(effects, list):
            raise TypeError("effects 必须是数组")
        targets = self._resolve_target_ids(target_ids, payload)
        out["ok"] = True
        for idx, eff in enumerate(effects):
            if not isinstance(eff, dict):
                out["skipped_effects"] += 1
                continue
            etype = str(eff.get("type", ""))
            if etype in ("damage", "aoe_strike", "explode"):
                dmg = eff.get("damage", eff.get("amount", 0))
                if not targets:
                    out["results"].append({
                        "effect_index": idx, "type": etype, "ok": False,
                        "reason": "no_target", "results": [],
                    })
                    continue
                typed_keys = [k for k in ("physical_damage", "magic_damage", "true_damage", "fixed_damage") if k in eff]
                hits = []
                for tid in targets:
                    damage_opts = {
                        "damage_type": str(eff.get("element", "skill")),
                        "tags": ["skill", skill_id],
                    }
                    if typed_keys:
                        for key in typed_keys:
                            damage_opts[key] = eff[key]
                    else:
                        damage_opts["base_damage"] = dmg
                    res = self.apply_damage(caster, tid, damage_opts)
                    hits.append(res)
                out["results"].append({"effect_index": idx, "type": etype, "ok": True, "results": hits})
            elif etype in ("heal", "heal_pct"):
                heal_targets = targets[:] if targets else [caster]
                if etype == "heal_pct":
                    pct = _num(eff.get("pct", 0), "pct", 0)
                    for tid in heal_targets:
                        target = self._units.get(tid)
                        if not target:
                            out["results"].append({"effect_index": idx, "type": etype, "ok": False, "reason": "unknown_target", "results": []})
                            continue
                        amount = float(target["max_hp"]) * pct / 100.0
                        res = self.heal(caster, tid, amount)
                        out["results"].append({"effect_index": idx, "type": etype, "ok": bool(res.get("ok")), "results": [res]})
                else:
                    amt = eff.get("amount", eff.get("heal", 0))
                    for tid in heal_targets:
                        res = self.heal(caster, tid, amt)
                        out["results"].append({"effect_index": idx, "type": etype, "ok": bool(res.get("ok")), "results": [res]})
            else:
                out["skipped_effects"] += 1
        self._last_result = copy.deepcopy(out)
        return copy.deepcopy(out)

    applySkillRelease = apply_skill_release

    # ---- 重置与只读视图 -------------------------------------------------
    def reset_unit(self, unit_id: str):
        uid = str(unit_id or "")
        if uid not in self._units:
            raise ValueError("未知单位：%s" % unit_id)
        init = self._initial_specs.get(uid)
        if init is None:
            raise ValueError("缺少单位初始配置：%s" % unit_id)
        u = copy.deepcopy(init)
        self._units[uid] = u
        self._emit_event("unit_reset", {"unit_id": uid})
        return self._unit_state(u)

    resetUnit = reset_unit

    def reset(self):
        specs = self._initial_specs
        order = list(self._initial_order)
        self._units = {}
        self._order = []
        for uid in order:
            self._units[uid] = copy.deepcopy(specs[uid])
            self._order.append(uid)
        self._floating = []
        self._tick = 0.0
        self._totals = {
            "damage_dealt": 0, "damage_taken": 0, "shield_absorbed": 0,
            "healed": 0, "kills": 0, "deaths": 0, "dodges": 0, "blocks": 0,
        }
        self._last_result = None
        if hasattr(self, "rng") and isinstance(self.rng, RandomSource):
            self.rng.state = self.seed if self.seed != 0 else 0x9E3779B9
        self._emit_event("combat_reset", {"units": [{"id": uid} for uid in self._order]})
        return self.get_view_state()

    def get_unit_view(self, unit_id: str):
        u = self._units.get(str(unit_id or ""))
        if not u:
            return None
        return {
            "id": u["id"], "name": u["name"], "team": u["team"],
            "hp": u["hp"], "max_hp": u["max_hp"], "hp_ratio_bp": _hp_ratio_bp(u["hp"], u["max_hp"]),
            "shield": u["shield"], "alive": u["alive"],
            "invulnerable": u["invulnerable"], "invulnerable_timer": _round6(u["invulnerable_timer"]),
            "hit_flash": _round6(u["hit_flash"]), "hit_flash_duration": u["hit_flash_duration"],
            "last_damage_taken": u["last_damage_taken"], "last_damage_dealt": u["last_damage_dealt"],
            "last_heal": u["last_heal"],
        }

    getUnitView = get_unit_view

    def get_view_state(self):
        return {
            "system_id": self.system_id,
            "tick": _round6(self._tick),
            "units": [self.get_unit_view(uid) for uid in self._order],
            "floating_texts": copy.deepcopy(self._floating),
            "totals": copy.deepcopy(self._totals),
            "last_result": copy.deepcopy(self._last_result),
        }

    getViewState = get_view_state


def create_combat_system(options=None) -> CombatSystem:
    return CombatSystem(options)


createCombatSystem = create_combat_system


def demo_run():
    system = create_combat_system({"seed": 7})
    system.add_unit("player", {
        "name": "剑士", "team": "player", "max_hp": 140, "attack": 24, "defense": 4,
        "crit_rate": 3500, "crit_damage": 16000, "dodge": 1200,
    })
    system.add_unit("guard", {
        "name": "地牢守卫", "team": "enemy", "max_hp": 180, "shield": 30,
        "attack": 30, "defense": 6, "crit_rate": 2000, "crit_damage": 15000, "dodge": 800,
    })
    res = system.apply_damage("player", "guard", {"base_damage": 24, "crit_override": True})
    heal = system.heal("player", "player", 20)
    return {"damage": res, "heal": heal, "view": system.get_view_state()}


def main(argv=None):
    parser = argparse.ArgumentParser(description="GM007 战斗结算（战斗与受击通用模板）标准包逻辑入口")
    parser.add_argument("--demo", action="store_true", help="运行内置演示并输出 JSON")
    parser.add_argument("--list-slots", action="store_true", help="输出可选插槽清单")
    args = parser.parse_args(argv)
    if args.list_slots:
        print(json.dumps(DEFAULT_SLOTS, ensure_ascii=False, indent=2))
        return 0
    if args.demo:
        print(json.dumps(demo_run(), ensure_ascii=False, indent=2, default=str))
        return 0
    print(json.dumps({
        "module": MODULE_CODE, "id": MODULE_ID, "name": MODULE_NAME,
        "version": VERSION, "provides": PROVIDES, "slots": [s["key"] for s in DEFAULT_SLOTS],
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())