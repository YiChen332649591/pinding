#!/usr/bin/env python3
"""GM005 敌人角色（敌人 AI 通用模板）· v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM005.json；
接口 IF-001 monster.catalog / IF-005 monster.ai / IF-025 enemy.unit / IF-026 enemy.view。
设计口径：
- 定义（EnemyDef）与运行时实例（Enemy）分离，定义进 monster.catalog，实例持有当前状态；
- 生命周期固定：idle / patrol / chase / attack / stunned / dead；
- AI 只负责“发现目标、追击、攻击或等待”的意图，位移默认给一个无碰撞直线兜底（auto_move=True），
  可关掉 auto_move 只消费 intent，由外部网格/碰撞模块执行位移；
- 技能由定义表驱动，统一走 get_abilities() / get_available_skills()；
- 受击、死亡、掉落只发事件，不直接改玩家或结算系统账本；渲染只读 get_view_state()；
- 属性、网格碰撞、异常状态、掉落表、音效是 5 个可按需 bindSlot/enableSlot 的可选插槽，
  核心不绑定也能跑：找得到、追得上、打得中、能死、能发掉落。
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:enemy-character"
MODULE_CODE = "GM005"
MODULE_NAME = "敌人角色（敌人 AI 通用模板）"
VERSION = "1.0.0"
GM005_VERSION = "0.1.0"
PROVIDES = ["monster.catalog", "monster.ai", "enemy.unit", "enemy.view"]
PRIMARY_PROVIDES = "enemy.unit"

STATES = ("idle", "patrol", "chase", "attack", "stunned", "dead")
FACINGS = ("left", "right", "up", "down")
AI_TYPES = ("chaser", "dummy")

RULES = [
    "定义与实例分离：EnemyDef 是静态数据（进 monster.catalog），Enemy 是运行时实例（提供 enemy.unit）。",
    "状态机固定为 idle / patrol / chase / attack / stunned / dead；死亡后不再移动、追击或攻击。",
    "目标发现走 aggro_range：进入范围才锁定；已锁定目标离开 1.5 倍 aggro_range 或死亡才丢失。",
    "AI 输出 intent（move / attack / wait / stunned / dead）；默认用无碰撞直线位移兜底，可设 auto_move=False 只取意图交给碰撞模块。",
    "技能由定义表驱动，默认全部自动释放；统一用 get_abilities() 查看冷却与 ready，用 get_available_skills() 取当前可用列表。",
    "受击、死亡、掉落只发事件（damaged / died / loot_requested 等）；扣玩家血、掉落实物、计分、音效由外部消费事件或插槽处理。",
    "渲染层只读 get_view_state()：anim / facing / hp_ratio_bp / hit_flash / status_icons / dead，不反向改核心状态。",
    "属性、网格碰撞、状态效果、掉落、音效 5 个插槽默认关闭；需要时 bind_slot + enable_slot 接上，不打开不强制连线。",
    "碰撞体、受击盒、寻路、关卡刷怪波次、掉落结算、伤害公式不在本模板核心内。",
]

DEFAULT_SKILL_DESCRIPTION = "自动释放的基础攻击"

DEFAULT_DEFINITIONS = [
    {
        "id": "slime",
        "name": "史莱姆",
        "level": 1,
        "max_health": 40,
        "attack": 6,
        "defense": 1,
        "move_speed": 80,
        "ai": "chaser",
        "aggro_range": 160,
        "attack_range": 38,
        "attack_cooldown": 1.2,
        "patrol_radius": 0,
        "facing": "right",
        "tags": ["近战", "软体", "入门怪"],
        "skills": [
            {"name": "Bite", "cooldown": 1.2, "range": 38, "damage_bonus": 2,
             "description": "黏液啃咬：贴身后自动释放"},
        ],
        "loot": [
            {"item": "slime_gel", "chance_bp": 10000, "min": 1, "max": 2},
            {"item": "gold_coin", "chance_bp": 5000, "min": 1, "max": 3},
        ],
    },
    {
        "id": "skeleton",
        "name": "骷髅兵",
        "level": 2,
        "max_health": 64,
        "attack": 9,
        "defense": 3,
        "move_speed": 105,
        "ai": "chaser",
        "aggro_range": 220,
        "attack_range": 44,
        "attack_cooldown": 1.0,
        "patrol_radius": 60,
        "facing": "right",
        "tags": ["近战", "亡灵", "巡逻"],
        "skills": [
            {"name": "Slash", "cooldown": 1.0, "range": 44, "damage_bonus": 3,
             "description": "骨刃横扫：近身自动释放"},
            {"name": "HeavyStrike", "cooldown": 3.2, "range": 44, "damage_bonus": 7,
             "description": "重劈：长冷却高伤害（示例第二技能）"},
        ],
        "loot": [
            {"item": "bone_shard", "chance_bp": 10000, "min": 1, "max": 2},
            {"item": "iron_coin", "chance_bp": 3500, "min": 1, "max": 1},
        ],
    },
    {
        "id": "bat",
        "name": "洞窟蝙蝠",
        "level": 1,
        "max_health": 26,
        "attack": 5,
        "defense": 0,
        "move_speed": 150,
        "ai": "chaser",
        "aggro_range": 190,
        "attack_range": 32,
        "attack_cooldown": 0.8,
        "patrol_radius": 90,
        "facing": "right",
        "tags": ["近战", "飞行", "快速"],
        "skills": [
            {"name": "Dive", "cooldown": 0.8, "range": 32, "damage_bonus": 1,
             "description": "俯冲撕咬：高速贴身"},
        ],
        "loot": [
            {"item": "bat_wing", "chance_bp": 8000, "min": 1, "max": 2},
        ],
    },
    {
        "id": "training_dummy",
        "name": "训练木桩",
        "level": 1,
        "max_health": 999,
        "attack": 0,
        "defense": 0,
        "move_speed": 0,
        "ai": "dummy",
        "aggro_range": 1,
        "attack_range": 1,
        "attack_cooldown": 1.0,
        "patrol_radius": 0,
        "facing": "right",
        "tags": ["站桩", "测试", "不还手"],
        "skills": [
            {"name": "None", "cooldown": 1.0, "range": 1, "damage_bonus": 0,
             "description": "木桩不主动释放"},
        ],
        "loot": [],
    },
]

DEFAULT_SLOTS = [
    {"key": "stats", "name": "角色属性", "interface": "unit.stats", "required": False,
     "default_enabled": False, "provider": "GM003", "status": "ready",
     "note": "完整属性合成（base / bonus / final，万分比整数，GM003）；核心自带最小攻击/防御/生命字段"},
    {"key": "collision", "name": "网格碰撞", "interface": "grid.collision", "required": False,
     "default_enabled": False, "provider": "G001/M007", "status": "ready",
     "note": "2D 网格与碰撞底座；绑定后由外部执行移动或碰撞检测"},
    {"key": "status", "name": "异常状态", "interface": "combat.status", "required": False,
     "default_enabled": False, "provider": "G001/M021", "status": "ready",
     "note": "中毒、灼烧等状态定义；核心只维护通用状态列表与晕眩计时"},
    {"key": "loot", "name": "奖励掉落", "interface": "loot.table", "required": False,
     "default_enabled": False, "provider": "G001/M029", "status": "ready",
     "note": "掉落表与稀有度 roll；核心死亡只发 loot_requested 事件"},
    {"key": "audio", "name": "音效反馈", "interface": "audio.cue", "required": False,
     "default_enabled": False, "provider": "G001/M006", "status": "ready",
     "note": "受击 / 攻击 / 死亡音效 cue"},
]


def _num(value, field: str, default: float = 0.0) -> float:
    if value is None or value == "":
        return float(default)
    if isinstance(value, bool):
        return 1.0 if value else 0.0
    try:
        n = float(value)
    except Exception:
        raise TypeError("%s 必须是有限数字：%s" % (field, value))
    if not math.isfinite(n):
        raise TypeError("%s 必须是有限数字：%s" % (field, value))
    return n


def _int(value, field: str, default: int = 0) -> int:
    return int(_num(value, field, default))


def _clamp(value: int, lo: int, hi: int) -> int:
    return max(lo, min(hi, value))


def _js_round(value: float) -> int:
    return int(math.floor(value + 0.5))


def _next_u32(state: int) -> int:
    return (int(state) * 1664525 + 1013904223) & 0xFFFFFFFF


def _normalize_skills(raw_skills, attack_cooldown: float, attack_range: float) -> list:
    if raw_skills is None:
        raw_skills = [{"name": "Attack"}]
    if not isinstance(raw_skills, (list, tuple)) or not raw_skills:
        raw_skills = [{"name": "Attack"}]
    out = []
    seen = set()
    for i, raw in enumerate(raw_skills):
        if not isinstance(raw, dict):
            raise TypeError("skills[%d] 必须是对象" % i)
        name = str(raw.get("name") or "").strip()
        if not name:
            raise ValueError("技能名称不能为空")
        if name in seen:
            raise ValueError("技能名称重复：%s" % name)
        seen.add(name)
        cooldown = _num(raw.get("cooldown", attack_cooldown), "skill.cooldown")
        if cooldown < 0:
            raise ValueError("skill.cooldown 不能为负：%s" % name)
        rng = _num(raw.get("range", attack_range), "skill.range")
        if rng < 0:
            raise ValueError("skill.range 不能为负：%s" % name)
        bonus = _int(raw.get("damage_bonus", raw.get("bonus_damage", 0)), "skill.damage_bonus")
        out.append({
            "name": name,
            "cooldown": round(cooldown, 6),
            "range": round(rng, 6),
            "damage_bonus": bonus,
            "description": str(raw.get("description") or DEFAULT_SKILL_DESCRIPTION),
        })
    return out


def _normalize_loot(raw_loot) -> list:
    if raw_loot is None:
        return []
    if not isinstance(raw_loot, (list, tuple)):
        raise TypeError("loot 必须是数组")
    out = []
    for i, raw in enumerate(raw_loot):
        if not isinstance(raw, dict):
            raise TypeError("loot[%d] 必须是对象" % i)
        item = str(raw.get("item") or "").strip()
        if not item:
            raise ValueError("loot[%d] 缺少 item" % i)
        chance = _int(raw.get("chance_bp", 10000), "loot.chance_bp")
        chance = _clamp(chance, 0, 10000)
        lo = _int(raw.get("min", 1), "loot.min")
        hi = _int(raw.get("max", lo), "loot.max")
        if lo < 0:
            raise ValueError("loot.min 不能为负：%s" % item)
        if hi < lo:
            raise ValueError("loot.max 不能小于 min：%s" % item)
        out.append({"item": item, "chance_bp": chance, "min": lo, "max": hi})
    return out


def normalize_definition(raw) -> dict:
    """把外部定义规范成统一 EnemyDef；兼容旧字段 hp / speed / damage。"""
    if not isinstance(raw, dict):
        raise TypeError("敌人定义必须是对象")
    def_id = str(raw.get("id") or "").strip()
    if not def_id:
        raise ValueError("敌人定义缺少 id")
    name = str(raw.get("name") or def_id).strip() or def_id
    max_health = _int(raw.get("max_health", raw.get("hp", 1)), "max_health")
    if max_health <= 0:
        raise ValueError("max_health 必须大于 0：%s" % def_id)
    attack = _int(raw.get("attack", raw.get("damage", 0)), "attack")
    if attack < 0:
        raise ValueError("attack 不能为负：%s" % def_id)
    defense = _int(raw.get("defense", 0), "defense")
    if defense < 0:
        raise ValueError("defense 不能为负：%s" % def_id)
    move_speed = _num(raw.get("move_speed", raw.get("speed", 0)), "move_speed")
    if move_speed < 0:
        raise ValueError("move_speed 不能为负：%s" % def_id)
    ai = str(raw.get("ai") or "chaser").strip().lower()
    if ai not in AI_TYPES:
        raise ValueError("不支持的 ai 类型：%s（可选 %s）" % (ai, "/".join(AI_TYPES)))
    aggro_range = _num(raw.get("aggro_range", 160), "aggro_range")
    if aggro_range <= 0:
        raise ValueError("aggro_range 必须大于 0：%s" % def_id)
    attack_range = _num(raw.get("attack_range", 36), "attack_range")
    if attack_range <= 0:
        raise ValueError("attack_range 必须大于 0：%s" % def_id)
    attack_cooldown = _num(raw.get("attack_cooldown", 1.0), "attack_cooldown")
    if attack_cooldown < 0:
        raise ValueError("attack_cooldown 不能为负：%s" % def_id)
    patrol_radius = _num(raw.get("patrol_radius", 0), "patrol_radius")
    if patrol_radius < 0:
        raise ValueError("patrol_radius 不能为负：%s" % def_id)
    facing = str(raw.get("facing") or "right").strip().lower()
    if facing not in FACINGS:
        facing = "right"
    level = _int(raw.get("level", 1), "level")
    if level < 1:
        level = 1
    tags = raw.get("tags")
    if tags is None:
        tags = []
    if not isinstance(tags, (list, tuple)):
        raise TypeError("tags 必须是数组")
    skills = _normalize_skills(raw.get("skills"), attack_cooldown, attack_range)
    loot = _normalize_loot(raw.get("loot"))
    out = {
        "id": def_id,
        "name": name,
        "level": level,
        "max_health": max_health,
        "hp": max_health,
        "attack": attack,
        "damage": attack,
        "defense": defense,
        "move_speed": round(move_speed, 6),
        "speed": round(move_speed, 6),
        "ai": ai,
        "aggro_range": round(aggro_range, 6),
        "attack_range": round(attack_range, 6),
        "attack_cooldown": round(attack_cooldown, 6),
        "patrol_radius": round(patrol_radius, 6),
        "facing": facing,
        "tags": [str(t) for t in tags],
        "skills": skills,
        "loot": loot,
    }
    return out


class EnemyCatalog:
    """怪物图鉴（静态定义集合），实现 monster.catalog 口径。"""

    def __init__(self, definitions=None):
        self._defs = {}
        if definitions:
            for raw in definitions:
                self.add(raw)

    def add(self, raw) -> dict:
        d = normalize_definition(raw)
        self._defs[d["id"]] = d
        return copy.deepcopy(d)

    def get(self, def_id: str) -> dict:
        key = str(def_id or "").strip()
        if key not in self._defs:
            raise ValueError("未登记敌人定义：%s" % key)
        return copy.deepcopy(self._defs[key])

    def has(self, def_id: str) -> bool:
        return str(def_id or "").strip() in self._defs

    def list(self) -> list:
        return [copy.deepcopy(d) for d in self._defs.values()]

    def ids(self) -> list:
        return list(self._defs.keys())


_GLOBAL_CATALOG = EnemyCatalog(DEFAULT_DEFINITIONS)


def list_enemy_definitions() -> list:
    return _GLOBAL_CATALOG.list()


def get_enemy_definition(def_id: str) -> dict:
    return _GLOBAL_CATALOG.get(def_id)


def register_enemy_definition(raw) -> dict:
    return _GLOBAL_CATALOG.add(raw)


class Enemy:
    """敌人运行时实例：核心状态 + AI 状态机 + 技能冷却 + 事件 + 视图状态 + 可选插槽。"""

    def __init__(self, definition: dict, options=None):
        opts = options if isinstance(options, dict) else {}
        d = normalize_definition(definition)
        self.definition = d
        self.def_id = d["id"]
        self.id = str(opts.get("id") or d["id"])
        self.name = str(opts.get("name") or d["name"])
        self.level = _int(opts.get("level", d["level"]), "level", d["level"])
        if self.level < 1:
            self.level = 1
        self.max_health = int(d["max_health"])
        health_in = opts["health"] if "health" in opts else self.max_health
        self.health = _clamp(_int(health_in, "health", self.max_health), 0, self.max_health)
        self.alive = self.health > 0

        pos = opts.get("position") or {}
        if not isinstance(pos, dict):
            raise TypeError("position 必须是 {x, y} 对象")
        self.position = {
            "x": round(_num(pos.get("x", 0), "position.x"), 6),
            "y": round(_num(pos.get("y", 0), "position.y"), 6),
        }
        spawn = opts.get("spawn_position") or self.position
        if not isinstance(spawn, dict):
            raise TypeError("spawn_position 必须是 {x, y} 对象")
        self.spawn_position = {
            "x": round(_num(spawn.get("x", 0), "spawn_position.x"), 6),
            "y": round(_num(spawn.get("y", 0), "spawn_position.y"), 6),
        }
        facing = str(opts.get("facing") or d["facing"] or "right").strip().lower()
        self.facing = facing if facing in FACINGS else "right"

        self.state = "idle" if self.alive else "dead"
        self.target_id = None
        self._target = None
        self._skill_cooldowns = {s["name"]: 0.0 for s in d["skills"]}
        self._statuses = []
        self._stun_timer = 0.0
        self._hit_flash_timer = 0.0
        self._hit_flash_duration = max(0.01, _num(opts.get("hit_flash_duration", 0.12), "hit_flash_duration", 0.12))
        self.auto_move = bool(opts.get("auto_move", True))
        self._patrol_dir = 1
        self._last_vx = 0.0
        self._last_vy = 0.0
        self._last_intent = {"type": "wait", "reason": "init"}
        self._tick_count = 0
        self._events = []
        self._listeners = []
        self._rng_state = int(_num(opts.get("seed", 1), "seed", 1)) & 0xFFFFFFFF

        # 可选插槽：核心不依赖任何插槽即可运行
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

        self._emit_enemy("spawned", position=copy.deepcopy(self.position), health=self.health)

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

    def _emit_enemy(self, event_type: str, **payload):
        data = {"enemy_id": self.id, "def_id": self.def_id}
        data.update(payload)
        return self.emit(event_type, data)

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

    # ---- 插槽（与 GM004 同一套 bindSlot / enableSlot / invokeSlot 口径） ----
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
            raise ValueError("未知插槽：%s" % key)
        if adapter is None:
            raise TypeError("插槽 %s 的适配器必须是对象" % key)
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
            raise ValueError("未知插槽：%s" % key)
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
            raise ValueError("未知插槽：%s" % key)
        name = str(method or "").strip()
        if not name:
            raise ValueError("invokeSlot 缺少 method")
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
        self.emit("slot_invoked", {"key": key, "interface": slot.get("interface", ""), "method": name})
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
        self.emit("slot_changed", {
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
        self.emit("slot_changed", {
            "key": key, "enabled": False,
            "interface": slot.get("interface", ""), "status": slot.get("status", ""),
        })
        return self.list_slots()

    def disableSlot(self, key: str):
        return self.disable_slot(key)

    # ---- 内部工具 -------------------------------------------------------
    def _set_state(self, new_state: str, reason: str = ""):
        old = self.state
        if old == new_state:
            return
        self.state = new_state
        self._emit_enemy("state_changed", **{"from": old, "to": new_state, "reason": reason})

    def _face_toward(self, dx: float, dy: float, keep_if_zero: bool = True):
        if abs(dx) < 1e-9 and abs(dy) < 1e-9:
            return
        if abs(dx) >= abs(dy):
            self.facing = "right" if dx > 0 else "left"
        else:
            self.facing = "down" if dy > 0 else "up"

    def _move_delta(self, dx: float, dy: float, delta: float):
        if abs(dx) < 1e-12 and abs(dy) < 1e-12:
            return 0.0
        old = copy.deepcopy(self.position)
        self.position["x"] = round(self.position["x"] + dx, 6)
        self.position["y"] = round(self.position["y"] + dy, 6)
        moved = math.hypot(self.position["x"] - old["x"], self.position["y"] - old["y"])
        if delta > 0:
            self._last_vx = (self.position["x"] - old["x"]) / delta
            self._last_vy = (self.position["y"] - old["y"]) / delta
        if moved > 1e-9:
            self._emit_enemy(
                "enemy_moved",
                **{"from": old, "to": copy.deepcopy(self.position), "distance": round(moved, 6)},
            )
        return moved

    def _patrol_move(self, delta: float):
        radius = float(self.definition["patrol_radius"])
        speed = float(self.definition["move_speed"])
        if radius <= 0 or speed <= 0 or delta <= 0:
            self._last_intent = {"type": "wait", "reason": "patrol_static"}
            return
        left = self.spawn_position["x"] - radius
        right = self.spawn_position["x"] + radius
        nx = self.position["x"] + self._patrol_dir * speed * delta
        if nx > right:
            nx = right
            self._patrol_dir = -1
        elif nx < left:
            nx = left
            self._patrol_dir = 1
        dx = nx - self.position["x"]
        self._face_toward(dx, 0.0)
        dir_x = 1.0 if dx > 1e-9 else (-1.0 if dx < -1e-9 else float(self._patrol_dir))
        self._last_intent = {
            "type": "move",
            "purpose": "patrol",
            "move_x": dir_x,
            "move_y": 0.0,
            "speed": speed,
            "facing": self.facing,
        }
        if self.auto_move and abs(dx) > 1e-12:
            self._move_delta(dx, 0.0, delta)
        else:
            self._last_vx = 0.0
            self._last_vy = 0.0

    def _update_target(self, target):
        if target is not None:
            if not isinstance(target, dict):
                raise TypeError("target 必须是 {id, x, y, alive} 对象")
            tid = str(target.get("id") or "target")
            tx = _num(target.get("x", 0), "target.x")
            ty = _num(target.get("y", 0), "target.y")
            t_alive = bool(target.get("alive", True))
            if not t_alive:
                if self._target is not None:
                    self._clear_target("target_dead")
                return
            dist = math.hypot(tx - self.position["x"], ty - self.position["y"])
            if self._target is None:
                if dist <= float(self.definition["aggro_range"]) + 1e-9:
                    self._target = {"id": tid, "x": tx, "y": ty, "alive": True}
                    self.target_id = tid
                    self._emit_enemy("target_acquired", target_id=tid, distance=round(dist, 3))
            else:
                if self._target.get("id") != tid:
                    if dist <= float(self.definition["aggro_range"]) + 1e-9:
                        self._target = {"id": tid, "x": tx, "y": ty, "alive": True}
                        self.target_id = tid
                        self._emit_enemy("target_acquired", target_id=tid, distance=round(dist, 3))
                    return
                self._target["x"] = tx
                self._target["y"] = ty
                self._target["alive"] = True
                if dist > float(self.definition["aggro_range"]) * 1.5 + 1e-9:
                    self._clear_target("out_of_aggro")
        # target is None 时沿用上一次记录的目标位置；目标位置由上次传入的坐标决定

    def _clear_target(self, reason: str):
        if self._target is None and self.target_id is None:
            return
        old_id = self.target_id
        self._target = None
        self.target_id = None
        self._emit_enemy("target_lost", target_id=old_id, reason=reason)

    def _pick_ready_skill(self, dist: float):
        for skill in self.definition["skills"]:
            cd = self._skill_cooldowns.get(skill["name"], 0.0)
            if cd <= 1e-9 and dist <= float(skill["range"]) + 1e-9:
                return skill
        return None

    def _use_skill(self, skill: dict, target: dict):
        self._skill_cooldowns[skill["name"]] = float(skill["cooldown"])
        attack = int(self.definition["attack"])
        bonus = int(skill["damage_bonus"])
        damage = max(0, attack + bonus)
        self._emit_enemy(
            "enemy_attack",
            skill=skill["name"],
            target_id=target["id"],
            damage=damage,
            attack=attack,
            damage_bonus=bonus,
            cooldown=round(float(skill["cooldown"]), 6),
        )
        return damage

    # ---- 生命周期主循环 -------------------------------------------------
    def tick(self, delta, target=None):
        delta = _num(delta, "delta")
        if delta < 0:
            raise ValueError("delta 不能为负")
        if not self.alive:
            self._last_intent = {"type": "dead"}
            return self.snapshot()
        if delta == 0:
            return self.snapshot()
        self._tick_count += 1
        self._last_vx = 0.0
        self._last_vy = 0.0

        # 1) 计时器 / 状态持续时间
        self._hit_flash_timer = max(0.0, self._hit_flash_timer - delta)
        for name in list(self._skill_cooldowns.keys()):
            self._skill_cooldowns[name] = max(0.0, self._skill_cooldowns[name] - delta)
        expired = []
        for st in self._statuses:
            if st["duration"] > 0:
                st["duration"] = round(max(0.0, st["duration"] - delta), 6)
                if st["duration"] <= 0:
                    expired.append(st)
        for st in expired:
            self._statuses.remove(st)
            self._emit_enemy("status_expired", status_id=st["id"])

        if self._stun_timer > 0:
            self._stun_timer = round(max(0.0, self._stun_timer - delta), 6)
        if self._stun_timer > 0:
            if self.state != "stunned":
                self._set_state("stunned", "stunned")
            self._last_intent = {"type": "stunned", "remaining": round(self._stun_timer, 6)}
            return self.snapshot()
        if self.state == "stunned" and self._stun_timer <= 0:
            self._set_state("idle", "stun_end")

        # 2) 目标发现 / 丢失
        self._update_target(target)

        # 3) 站桩木桩类：不追不打
        if self.definition["ai"] == "dummy":
            self._set_state("idle", "dummy")
            self._last_intent = {"type": "wait", "reason": "dummy"}
            return self.snapshot()

        # 4) 有目标：攻击 or 追击
        tgt = self._target
        if tgt is not None and tgt.get("alive", True):
            dx = tgt["x"] - self.position["x"]
            dy = tgt["y"] - self.position["y"]
            dist = math.hypot(dx, dy)
            attack_range = float(self.definition["attack_range"])
            if dist <= attack_range + 1e-9:
                self._face_toward(dx, dy)
                self._set_state("attack", "in_range")
                skill = self._pick_ready_skill(dist)
                if skill is not None:
                    self._last_intent = {
                        "type": "attack", "skill": skill["name"], "target_id": tgt["id"],
                    }
                    self._use_skill(skill, tgt)
                else:
                    self._last_intent = {
                        "type": "wait", "reason": "cooldown", "target_id": tgt["id"],
                    }
                return self.snapshot()
            # 超出攻击距离：追击
            self._set_state("chase", "target_visible")
            if dist > 1e-9:
                nx = dx / dist
                ny = dy / dist
            else:
                nx, ny = 0.0, 0.0
            self._face_toward(dx, dy)
            speed = float(self.definition["move_speed"])
            intent = {
                "type": "move", "purpose": "chase",
                "move_x": round(nx, 6), "move_y": round(ny, 6),
                "speed": speed, "facing": self.facing, "target_id": tgt["id"],
            }
            self._last_intent = intent
            if self.auto_move and speed > 0:
                step = min(speed * delta, dist)
                self._move_delta(nx * step, ny * step, delta)
            return self.snapshot()

        # 5) 无目标：巡逻或待机
        if float(self.definition["patrol_radius"]) > 0 and float(self.definition["move_speed"]) > 0:
            self._set_state("patrol", "no_target")
            self._patrol_move(delta)
        else:
            self._set_state("idle", "no_target")
            self._last_intent = {"type": "wait", "reason": "no_target"}
        return self.snapshot()

    # ---- 外部可调用的状态接口 -------------------------------------------
    def set_target(self, target):
        """强制锁定目标（跳过 aggro 判定），供剧情/关卡脚本调用。"""
        if target is None:
            self._clear_target("manual")
            return self.snapshot()
        if not isinstance(target, dict):
            raise TypeError("target 必须是 {id, x, y, alive} 对象")
        tid = str(target.get("id") or "target")
        if not bool(target.get("alive", True)):
            self._clear_target("target_dead")
            return self.snapshot()
        self._target = {
            "id": tid,
            "x": _num(target.get("x", 0), "target.x"),
            "y": _num(target.get("y", 0), "target.y"),
            "alive": True,
        }
        self.target_id = tid
        dist = math.hypot(self._target["x"] - self.position["x"], self._target["y"] - self.position["y"])
        self._emit_enemy("target_acquired", target_id=tid, distance=round(dist, 3), forced=True)
        return self.snapshot()

    def setTarget(self, target):
        return self.set_target(target)

    def clear_target(self, reason: str = "manual"):
        self._clear_target(reason)
        return self.snapshot()

    def clearTarget(self, reason: str = "manual"):
        return self.clear_target(reason)

    def set_position(self, x, y, facing=None):
        self.position["x"] = round(_num(x, "x"), 6)
        self.position["y"] = round(_num(y, "y"), 6)
        if facing is not None:
            f = str(facing).strip().lower()
            if f in FACINGS:
                self.facing = f
        return self.snapshot()

    def setPosition(self, x, y, facing=None):
        return self.set_position(x, y, facing)

    def apply_damage(self, amount, source_id=None):
        amount_i = _int(amount, "amount")
        if amount_i < 0:
            raise ValueError("amount 不能为负")
        if not self.alive or amount_i == 0:
            return {"dealt": 0, "health": self.health, "max_health": self.max_health, "alive": self.alive}
        before = self.health
        self.health = max(0, self.health - amount_i)
        dealt = before - self.health
        self._hit_flash_timer = self._hit_flash_duration
        self._emit_enemy(
            "damaged", amount=dealt, requested=amount_i, health=self.health,
            max_health=self.max_health, source_id=source_id,
        )
        if self.health <= 0:
            self._die(source_id=source_id)
        return {"dealt": dealt, "health": self.health, "max_health": self.max_health, "alive": self.alive}

    def applyDamage(self, amount, source_id=None):
        return self.apply_damage(amount, source_id)

    def _die(self, source_id=None):
        if not self.alive and self.state == "dead":
            return
        old = self.state
        self.alive = False
        self.health = 0
        self.state = "dead"
        self._stun_timer = 0.0
        self._last_intent = {"type": "dead"}
        self._last_vx = 0.0
        self._last_vy = 0.0
        self._emit_enemy("state_changed", **{"from": old, "to": "dead", "reason": "died"})
        self._emit_enemy("died", source_id=source_id, position=copy.deepcopy(self.position))
        drops = self.roll_loot()
        self._emit_enemy("loot_requested", drops=drops)

    def heal(self, amount):
        amount_i = _int(amount, "amount")
        if amount_i < 0:
            raise ValueError("amount 不能为负")
        if not self.alive or amount_i == 0:
            return 0
        healed = min(amount_i, self.max_health - self.health)
        if healed > 0:
            self.health += healed
            self._emit_enemy("healed", amount=healed, health=self.health, max_health=self.max_health)
        return healed

    def stun(self, duration):
        sec = _num(duration, "duration")
        if sec < 0:
            raise ValueError("duration 不能为负")
        if not self.alive or sec <= 0:
            return False
        self._stun_timer = max(self._stun_timer, sec)
        self._set_state("stunned", "stunned")
        self._last_intent = {"type": "stunned", "remaining": round(self._stun_timer, 6)}
        self._emit_enemy("stunned", duration=round(sec, 6), stun_timer=round(self._stun_timer, 6))
        return True

    def add_status(self, status_id, name=None, duration=0.0, stacks=1):
        sid = str(status_id or "").strip()
        if not sid:
            raise ValueError("状态 id 不能为空")
        dur = _num(duration, "duration")
        if dur < 0:
            raise ValueError("duration 不能为负")
        st = _int(stacks, "stacks", 1)
        if st < 1:
            st = 1
        label = str(name or sid)
        existing = next((s for s in self._statuses if s["id"] == sid), None)
        if existing is not None:
            old_dur = existing["duration"]
            if old_dur == 0 or dur == 0:
                existing["duration"] = 0.0
            else:
                existing["duration"] = round(max(old_dur, dur), 6)
            existing["stacks"] = max(existing["stacks"], st)
            existing["name"] = label
            self._emit_enemy("status_added", status_id=sid, duration=existing["duration"],
                             stacks=existing["stacks"], updated=True)
        else:
            self._statuses.append({
                "id": sid, "name": label, "duration": round(dur, 6), "stacks": st,
            })
            self._emit_enemy("status_added", status_id=sid, duration=round(dur, 6), stacks=st, updated=False)
        return self.get_statuses()

    def addStatus(self, status_id, name=None, duration=0.0, stacks=1):
        return self.add_status(status_id, name, duration, stacks)

    def remove_status(self, status_id):
        sid = str(status_id or "").strip()
        before = len(self._statuses)
        self._statuses = [s for s in self._statuses if s["id"] != sid]
        if len(self._statuses) != before:
            self._emit_enemy("status_removed", status_id=sid)
            return True
        return False

    def removeStatus(self, status_id):
        return self.remove_status(status_id)

    def get_statuses(self) -> list:
        return copy.deepcopy(self._statuses)

    def getStatuses(self) -> list:
        return self.get_statuses()

    def get_abilities(self) -> list:
        out = []
        for skill in self.definition["skills"]:
            remain = round(max(0.0, self._skill_cooldowns.get(skill["name"], 0.0)), 4)
            out.append({
                "name": skill["name"],
                "kind": "auto",
                "auto": True,
                "description": skill.get("description", ""),
                "cooldown": round(float(skill["cooldown"]), 4),
                "cooldown_remaining": remain,
                "ready": remain <= 1e-9,
                "range": round(float(skill["range"]), 4),
                "damage_bonus": int(skill["damage_bonus"]),
            })
        out.sort(key=lambda x: x["name"])
        return out

    def getAbilities(self) -> list:
        return self.get_abilities()

    def get_available_skills(self) -> list:
        return [s for s in self.get_abilities() if s["ready"]]

    def getAvailableSkills(self) -> list:
        return self.get_available_skills()

    def roll_loot(self) -> list:
        drops = []
        for entry in self.definition["loot"]:
            self._rng_state = _next_u32(self._rng_state)
            roll = self._rng_state % 10000
            if roll >= int(entry["chance_bp"]):
                continue
            lo = int(entry["min"])
            hi = int(entry["max"])
            if hi > lo:
                self._rng_state = _next_u32(self._rng_state)
                count = lo + (self._rng_state % (hi - lo + 1))
            else:
                count = lo
            drops.append({"item": entry["item"], "count": count, "chance_bp": int(entry["chance_bp"])})
        return copy.deepcopy(drops)

    def rollLoot(self) -> list:
        return self.roll_loot()

    def get_status(self) -> dict:
        return {
            "health": self.health,
            "max_health": self.max_health,
            "alive": self.alive,
            "state": self.state,
            "target_id": self.target_id,
        }

    def get_ai_state(self) -> dict:
        return {
            "monster_id": self.def_id,
            "enemy_id": self.id,
            "state": self.state,
            "vx": round(self._last_vx, 6),
            "vy": round(self._last_vy, 6),
            "facing": self.facing,
            "target_id": self.target_id,
            "intent": copy.deepcopy(self._last_intent),
        }

    def getAiState(self) -> dict:
        return self.get_ai_state()

    def get_view_state(self) -> dict:
        ratio_bp = 0 if self.max_health <= 0 else _clamp(
            _js_round(self.health * 10000.0 / self.max_health), 0, 10000
        )
        anim_map = {
            "idle": "idle", "patrol": "walk", "chase": "run",
            "attack": "attack", "stunned": "stunned", "dead": "dead",
        }
        hit_flash = self._hit_flash_timer > 0
        return {
            "id": self.id,
            "def_id": self.def_id,
            "name": self.name,
            "anim": anim_map.get(self.state, self.state),
            "state": self.state,
            "facing": self.facing,
            "x": self.position["x"],
            "y": self.position["y"],
            "hp": self.health,
            "max_hp": self.max_health,
            "hp_ratio_bp": ratio_bp,
            "hit_flash": hit_flash,
            "status_icons": [s["id"] for s in self._statuses],
            "show_hp_bar": bool(self.alive and (self.health < self.max_health or hit_flash)),
            "target_id": self.target_id,
            "dead": not self.alive,
        }

    def getViewState(self) -> dict:
        return self.get_view_state()

    def snapshot(self) -> dict:
        return {
            "id": self.id,
            "def_id": self.def_id,
            "name": self.name,
            "level": self.level,
            "alive": self.alive,
            "state": self.state,
            "health": self.health,
            "max_health": self.max_health,
            "position": copy.deepcopy(self.position),
            "spawn_position": copy.deepcopy(self.spawn_position),
            "facing": self.facing,
            "target_id": self.target_id,
            "target": copy.deepcopy(self._target),
            "ai": self.definition["ai"],
            "attack": self.definition["attack"],
            "defense": self.definition["defense"],
            "move_speed": self.definition["move_speed"],
            "aggro_range": self.definition["aggro_range"],
            "attack_range": self.definition["attack_range"],
            "skills": self.get_abilities(),
            "statuses": self.get_statuses(),
            "stun_timer": round(self._stun_timer, 6),
            "hit_flash": self._hit_flash_timer > 0,
            "intent": copy.deepcopy(self._last_intent),
            "slots": self.list_slots(),
            "tick": self._tick_count,
        }


def create_enemy(def_id: str, options=None, catalog=None) -> Enemy:
    """按图鉴定义创建敌人实例；options 支持 id / position / spawn_position / health / seed / auto_move / slot_adapters。"""
    cat = catalog if catalog is not None else _GLOBAL_CATALOG
    if isinstance(cat, EnemyCatalog):
        definition = cat.get(def_id)
    elif isinstance(cat, dict):
        if def_id not in cat:
            raise ValueError("未登记敌人定义：%s" % def_id)
        definition = copy.deepcopy(cat[def_id])
    else:
        raise TypeError("catalog 必须是 EnemyCatalog 或定义字典")
    return Enemy(definition, options or {})


def demo_run() -> dict:
    """最小可验证流程：发现目标 → 追击 → 进入攻击距离 → 攻击 → 受击死亡 → 掉落事件。"""
    enemy = create_enemy("slime", {
        "id": "demo-slime", "position": {"x": 0, "y": 0}, "seed": 7,
    })
    target = {"id": "player", "x": 100, "y": 0, "alive": True}
    enemy.tick(1.0, target)         # 发现并追近（80 速，距 20）
    enemy.tick(0.2, target)         # 进入 38 攻击距离，释放 Bite
    enemy.apply_damage(999, "player")
    return {
        "module": MODULE_CODE,
        "module_id": MODULE_ID,
        "demo": "slime vs player target",
        "snapshot": enemy.snapshot(),
        "ai": enemy.get_ai_state(),
        "view": enemy.get_view_state(),
        "events": enemy.drain_events(),
    }


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="GM005 敌人角色通用模板 · 标准包逻辑入口")
    parser.add_argument("cmd", nargs="?", default="demo", choices=("demo", "list"),
                        help="demo=跑最小流程；list=列出内置敌人定义")
    args = parser.parse_args(argv)
    if args.cmd == "list":
        output = {"module": MODULE_CODE, "module_id": MODULE_ID, "definitions": list_enemy_definitions()}
    else:
        output = demo_run()
    print(json.dumps(output, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    raise SystemExit(main())