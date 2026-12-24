#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM022 攻击判定（近战、范围与弹道命中判定通用模板）· v0.2.0 标准核心（Python）

接口：combat.hit / combat.hit.view（IF-061 / IF-062）
职责：纯数据命中判定内核。P0：2D 4 形状 × 2 受击盒、4 运动、active 开关、过滤、
      去重 / 多段 / 最大目标 / 首次命中停止、HitResult、视图 / 事件 / 摘要。
      P1（v0.2.0）：3D 球形 / 胶囊（sphere / capsule3d）、子母弹分裂 split、
      场景阻挡 blockers、服务端预测补偿（export/import_snapshot + reconcile_prediction）。
边界：不计算伤害 / 不控制角色 / 不做技能冷却 / 不做表现 / 不持久化 / 不联网；
      3D 仅 sphere / capsule3d 判定形状与受击盒；requires=[]。

冻结口径（与 JS 双核一致）：
- 运行期失败统一返回结构化 dict {ok: False, error: code, field?, message?} 且零副作用；
  唯一例外：tick(dt, targets) 合法时返回本次命中 HitResult[]（无命中 []），非法返回错误 dict；
  query_hits 合法时返回 HitResult[]，非法返回错误 dict。
- 构造配置 / create_default_attack_defs 选项非法抛 AttackHitError(code=...)。
- 事件信封 {seq, type, revision, attack_id, payload}；payload 深拷贝。
- 系统 revision：register / remove_def / start / set_active(变化时) / set_position /
  end / end_by_source(有结束时) / tick(dt>0 且存在活跃实例) 各 +1 一次；tick 内全部事件共享该 revision。
- tick 顺序：整体校验 dt 与 targets → dt=0 直接 [] → 无活跃实例直接 [] → 系统 revision +1 →
  按创建顺序逐攻击：实例 revision +1 → elapsed += dt → linear 位移 → 若 lifetime 到期 /
  max_distance 达限：先发 attack_ended(stopped=False) 并移除（本 tick 不判定）→ 若 active 判定 →
  候选排序 (distance, target_id, 受击盒下标) → 命中发 attack_hit；stop_on_first_hit 优先于
  max_targets，依次发 attack_stopped → attack_ended(stopped=True) 并移除。
- 几何：世界坐标 x 右 y 下；direction_deg 0°=+x，顺时针增大；坐标比较容差 EPS=1e-9；
  相切 / 边界重叠算命中；hit_point 与受击盒中心一致（P0 口径）。
"""
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:attack-hit"
MODULE_CODE = "GM022"
MODULE_NAME = "攻击判定（近战、范围与弹道命中判定通用模板）"
VERSION = "0.2.0"
PROVIDES = ["combat.hit", "combat.hit.view"]
REQUIRES = []

CONFIG_SCHEMA = "gameplug.attack_hit_config/1.0"
VIEW_SCHEMA = "gameplug.attack_hit_view/1.0"
SNAPSHOT_SCHEMA = "gameplug.attack_hit_snapshot/1.0"

SHAPE_TYPES = ["circle", "rect", "sector", "capsule", "sphere", "capsule3d"]
SHAPE_TYPES_3D = ["sphere", "capsule3d"]
HURTBOX_TYPES = ["circle", "rect", "sphere", "capsule3d"]
MOTION_MODES = ["attached", "static", "linear", "host_driven"]
FACTIONS = ["opponents", "allies", "all"]
EVENT_TYPES = ["attack_started", "attack_hit", "attack_stopped", "attack_ended", "attack_split"]
FAIL_REASONS = [
    "invalid_config", "invalid_attack_def", "duplicate_attack_def", "unknown_attack_def",
    "attack_def_in_use", "attack_def_limit_reached", "invalid_attack", "attack_exists",
    "unknown_attack", "attack_limit_reached", "invalid_position", "invalid_argument",
    "invalid_dt", "invalid_target", "invalid_blocker", "invalid_snapshot",
]
SPLIT_TRIGGERS = ["on_hit", "on_stop", "on_end"]
SPLIT_SPAWN_AT = ["attack", "hit_point"]
MAX_SPLIT_CHILDREN = 8
BLOCKER_TYPES = ["rect", "circle", "segment"]

DEFAULT_CONFIG = {
    "schema": CONFIG_SCHEMA,
    "max_attack_defs": 128,
    "max_attacks": 256,
    "max_events": 1024,
    "default_hurtbox_radius": 14.0,
    "strict_unknown_fields": True,
    "max_split_depth": 2,
}
CONFIG_KEYS = [
    "schema", "max_attack_defs", "max_attacks", "max_events",
    "default_hurtbox_radius", "strict_unknown_fields", "max_split_depth",
]
DEF_KEYS = [
    "id", "name", "shape", "offset", "motion", "lifetime_seconds", "max_distance",
    "faction", "exclude_source", "max_hits_per_target", "rehit_interval", "max_targets",
    "stop_on_first_hit", "payload", "tags", "meta", "split",
]
SHAPE_KEYS = {
    "circle": ["type", "radius"],
    "rect": ["type", "width", "height"],
    "sector": ["type", "radius", "angle_deg"],
    "capsule": ["type", "length", "radius"],
    "sphere": ["type", "radius"],
    "capsule3d": ["type", "length", "radius"],
}
SPLIT_KEYS = ["trigger", "children", "inherit_payload", "spawn_at"]
SPLIT_CHILD_KEYS = ["def_id", "angle_offset_deg"]
BLOCKER_KEYS = {
    "rect": ["id", "type", "x", "y", "width", "height"],
    "circle": ["id", "type", "x", "y", "radius"],
    "segment": ["id", "type", "x1", "y1", "x2", "y2"],
}
MOTION_KEYS = {
    "attached": ["mode"],
    "static": ["mode"],
    "linear": ["mode", "speed"],
    "host_driven": ["mode"],
}
INIT_KEYS = [
    "attack_id", "def_id", "source", "position", "direction_deg", "elevation_deg", "active",
    "payload", "lifetime_seconds", "max_distance",
]
SOURCE_KEYS = ["id", "x", "y", "z", "team", "direction_deg", "elevation_deg"]
POSITION_KEYS = ["x", "y", "z"]
TARGET_KEYS = ["id", "team", "x", "y", "z", "alive", "hurtboxes", "meta"]
HURTBOX_KEYS = ["id", "type", "offset_x", "offset_y", "offset_z", "radius", "width", "height", "length"]
DEFAULT_DEF_OPTION_KEYS = ["only", "exclude", "overrides", "extra"]

EPS = 1e-9
_MISSING = object()


class AttackHitError(Exception):
    """构造期 / 纯函数参数错误；code 固定为失败码。"""

    def __init__(self, code, field=None, detail=None):
        self.code = code
        self.field = field
        self.detail = detail
        msg = code
        if field:
            msg += " (%s)" % field
        if detail:
            msg += ": %s" % detail
        super().__init__(msg)

    def to_dict(self):
        out = {"ok": False, "error": self.code}
        if self.field:
            out["field"] = self.field
        if self.detail:
            out["message"] = self.detail
        return out


def _is_dict(v):
    return isinstance(v, dict)


def _is_bool(v):
    return isinstance(v, bool)


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _is_nonempty_str(v):
    return isinstance(v, str) and len(v) > 0


def _clone(v):
    return copy.deepcopy(v)


def _fail(code, **extra):
    out = {"ok": False, "error": code}
    for k, v in extra.items():
        if v is not None:
            out[k] = v
    return out


def _from_error(exc):
    out = {"ok": False, "error": exc.code}
    if exc.field:
        out["field"] = exc.field
    if exc.detail:
        out["message"] = exc.detail
    return out


def _json_clone(value, code, field):
    if value is None or isinstance(value, (str, bool)):
        return value
    if isinstance(value, (int, float)):
        if not math.isfinite(value):
            raise AttackHitError(code, field)
        return value
    if isinstance(value, list):
        return [_json_clone(v, code, "%s[%d]" % (field, i)) for i, v in enumerate(value)]
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if not isinstance(k, str):
                raise AttackHitError(code, field)
            out[k] = _json_clone(v, code, "%s.%s" % (field, k))
        return out
    raise AttackHitError(code, field)


def _json_object(value, code, field):
    if not _is_dict(value):
        raise AttackHitError(code, field)
    return _json_clone(value, code, field)


def _check_unknown(raw, allowed, code, field, strict):
    if not strict:
        return
    for k in raw.keys():
        if k not in allowed:
            raise AttackHitError(code, "%s.%s" % (field, k))


def _norm_deg(deg):
    r = deg % 360.0
    if abs(r) <= EPS:
        return 0.0
    if abs(r - 360.0) <= EPS:
        return 0.0
    return float(r)


def _rad(deg):
    return deg * math.pi / 180.0


def _rotate(x, y, deg):
    r = _rad(deg)
    c = math.cos(r)
    s = math.sin(r)
    return x * c - y * s, x * s + y * c


def _is_shape_3d(shape_type):
    return shape_type in SHAPE_TYPES_3D


def _dir_3d(dir_deg, elevation_deg):
    yaw = _rad(dir_deg)
    el = _rad(elevation_deg)
    ce = math.cos(el)
    return ce * math.cos(yaw), ce * math.sin(yaw), math.sin(el)


def _pos_view(pos):
    out = {"x": pos["x"], "y": pos["y"]}
    if abs(pos.get("z", 0.0)) > EPS:
        out["z"] = pos["z"]
    return out


# ---------------------------------------------------------------------------
# 配置 / 定义校验
# ---------------------------------------------------------------------------
def _norm_config(raw):
    if raw is None:
        raw = {}
    if not _is_dict(raw):
        raise AttackHitError("invalid_config", "config")
    strict = True if "strict_unknown_fields" not in raw else raw["strict_unknown_fields"]
    if not _is_bool(strict):
        raise AttackHitError("invalid_config", "config.strict_unknown_fields")
    _check_unknown(raw, CONFIG_KEYS, "invalid_config", "config", strict)
    out = dict(DEFAULT_CONFIG)
    out["strict_unknown_fields"] = strict
    if "schema" in raw:
        if raw["schema"] != CONFIG_SCHEMA:
            raise AttackHitError("invalid_config", "config.schema")
        out["schema"] = CONFIG_SCHEMA
    for key in ("max_attack_defs", "max_attacks", "max_events"):
        if key in raw:
            val = raw[key]
            if not _is_int(val) or val < 1:
                raise AttackHitError("invalid_config", "config." + key)
            out[key] = val
    if "default_hurtbox_radius" in raw:
        val = raw["default_hurtbox_radius"]
        if not _is_number(val) or val <= 0:
            raise AttackHitError("invalid_config", "config.default_hurtbox_radius")
        out["default_hurtbox_radius"] = float(val)
    if "max_split_depth" in raw:
        val = raw["max_split_depth"]
        if not _is_int(val) or val < 0:
            raise AttackHitError("invalid_config", "config.max_split_depth")
        out["max_split_depth"] = int(val)
    return out


def _norm_shape(raw, field_prefix="shape", strict=True):
    if not _is_dict(raw):
        raise AttackHitError("invalid_attack_def", field_prefix)
    stype = raw.get("type")
    if not isinstance(stype, str) or stype not in SHAPE_TYPES:
        raise AttackHitError("invalid_attack_def", field_prefix + ".type")
    _check_unknown(raw, SHAPE_KEYS[stype], "invalid_attack_def", field_prefix, strict)
    out = {"type": stype}
    if stype == "circle":
        r = raw.get("radius")
        if not _is_number(r) or r <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".radius")
        out["radius"] = float(r)
    elif stype == "rect":
        w = raw.get("width")
        h = raw.get("height")
        if not _is_number(w) or w <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".width")
        if not _is_number(h) or h <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".height")
        out["width"] = float(w)
        out["height"] = float(h)
    elif stype == "sector":
        r = raw.get("radius")
        a = raw.get("angle_deg")
        if not _is_number(r) or r <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".radius")
        if not _is_number(a) or a <= 0 or a > 360:
            raise AttackHitError("invalid_attack_def", field_prefix + ".angle_deg")
        out["radius"] = float(r)
        out["angle_deg"] = float(a)
    elif stype == "capsule":
        length = raw.get("length")
        r = raw.get("radius")
        if not _is_number(length) or length <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".length")
        if not _is_number(r) or r <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".radius")
        out["length"] = float(length)
        out["radius"] = float(r)
    elif stype == "sphere":
        r = raw.get("radius")
        if not _is_number(r) or r <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".radius")
        out["radius"] = float(r)
    else:  # capsule3d
        length = raw.get("length")
        r = raw.get("radius")
        if not _is_number(length) or length <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".length")
        if not _is_number(r) or r <= 0:
            raise AttackHitError("invalid_attack_def", field_prefix + ".radius")
        out["length"] = float(length)
        out["radius"] = float(r)
    return out


def _norm_offset(raw, code="invalid_attack_def", field="offset", strict=True):
    if raw is None:
        return {"x": 0.0, "y": 0.0}
    if not _is_dict(raw):
        raise AttackHitError(code, field)
    _check_unknown(raw, POSITION_KEYS, code, field, strict)
    x = raw.get("x", 0)
    y = raw.get("y", 0)
    z = raw.get("z", 0)
    if not _is_number(x) or not _is_number(y) or not _is_number(z):
        raise AttackHitError(code, field)
    out = {"x": float(x), "y": float(y)}
    if abs(float(z)) > EPS:
        out["z"] = float(z)
    return out


def _norm_split(raw, strict=True):
    if raw is None:
        return None
    if not _is_dict(raw):
        raise AttackHitError("invalid_attack_def", "def.split")
    _check_unknown(raw, SPLIT_KEYS, "invalid_attack_def", "def.split", strict)
    trigger = raw.get("trigger", "on_hit")
    if not isinstance(trigger, str) or trigger not in SPLIT_TRIGGERS:
        raise AttackHitError("invalid_attack_def", "def.split.trigger")
    kids_raw = raw.get("children")
    if not isinstance(kids_raw, list) or len(kids_raw) == 0 or len(kids_raw) > MAX_SPLIT_CHILDREN:
        raise AttackHitError("invalid_attack_def", "def.split.children")
    kids = []
    for i, ch in enumerate(kids_raw):
        cf = "def.split.children[%d]" % i
        if not _is_dict(ch):
            raise AttackHitError("invalid_attack_def", cf)
        _check_unknown(ch, SPLIT_CHILD_KEYS, "invalid_attack_def", cf, strict)
        cid = ch.get("def_id")
        if not _is_nonempty_str(cid):
            raise AttackHitError("invalid_attack_def", cf + ".def_id")
        ang = ch.get("angle_offset_deg", 0)
        if not _is_number(ang):
            raise AttackHitError("invalid_attack_def", cf + ".angle_offset_deg")
        kids.append({"def_id": cid, "angle_offset_deg": float(ang)})
    inherit = raw.get("inherit_payload", True)
    if not _is_bool(inherit):
        raise AttackHitError("invalid_attack_def", "def.split.inherit_payload")
    spawn_at = raw.get("spawn_at", "attack")
    if not isinstance(spawn_at, str) or spawn_at not in SPLIT_SPAWN_AT:
        raise AttackHitError("invalid_attack_def", "def.split.spawn_at")
    return {"trigger": trigger, "children": kids, "inherit_payload": inherit, "spawn_at": spawn_at}


def _norm_motion(raw, strict=True):
    if raw is None:
        return {"mode": "attached"}
    if not _is_dict(raw):
        raise AttackHitError("invalid_attack_def", "motion")
    mode = raw.get("mode")
    if not isinstance(mode, str) or mode not in MOTION_MODES:
        raise AttackHitError("invalid_attack_def", "motion.mode")
    _check_unknown(raw, MOTION_KEYS[mode], "invalid_attack_def", "motion", strict)
    out = {"mode": mode}
    if mode == "linear":
        speed = raw.get("speed")
        if not _is_number(speed) or speed <= 0:
            raise AttackHitError("invalid_attack_def", "motion.speed")
        out["speed"] = float(speed)
    return out


def _norm_attack_def(raw, strict=True):
    if not _is_dict(raw):
        raise AttackHitError("invalid_attack_def", "def")
    _check_unknown(raw, DEF_KEYS, "invalid_attack_def", "def", strict)
    did = raw.get("id")
    if not _is_nonempty_str(did):
        raise AttackHitError("invalid_attack_def", "def.id")
    name = raw.get("name", "")
    if not isinstance(name, str):
        raise AttackHitError("invalid_attack_def", "def.name")
    if "shape" not in raw:
        raise AttackHitError("invalid_attack_def", "def.shape")
    shape = _norm_shape(raw.get("shape"), "def.shape", strict)
    offset = _norm_offset(raw.get("offset"), "invalid_attack_def", "def.offset", strict)
    motion = _norm_motion(raw.get("motion"), strict)

    lifetime = raw.get("lifetime_seconds", None)
    if lifetime is not None:
        if not _is_number(lifetime) or lifetime <= 0:
            raise AttackHitError("invalid_attack_def", "def.lifetime_seconds")
        lifetime = float(lifetime)

    max_distance = raw.get("max_distance", None)
    if max_distance is not None:
        if motion["mode"] != "linear":
            raise AttackHitError("invalid_attack_def", "def.max_distance")
        if not _is_number(max_distance) or max_distance <= 0:
            raise AttackHitError("invalid_attack_def", "def.max_distance")
        max_distance = float(max_distance)

    faction = raw.get("faction", "opponents")
    if not isinstance(faction, str) or faction not in FACTIONS:
        raise AttackHitError("invalid_attack_def", "def.faction")

    exclude_source = raw.get("exclude_source", True)
    if not _is_bool(exclude_source):
        raise AttackHitError("invalid_attack_def", "def.exclude_source")

    max_hits = raw.get("max_hits_per_target", 1)
    if not _is_int(max_hits) or max_hits < 1:
        raise AttackHitError("invalid_attack_def", "def.max_hits_per_target")

    rehit = raw.get("rehit_interval", None)
    if max_hits > 1:
        if not _is_number(rehit) or rehit <= 0:
            raise AttackHitError("invalid_attack_def", "def.rehit_interval")
        rehit = float(rehit)
    else:
        if rehit is not None:
            raise AttackHitError("invalid_attack_def", "def.rehit_interval")
        rehit = None

    max_targets = raw.get("max_targets", None)
    if max_targets is not None:
        if not _is_int(max_targets) or max_targets < 1:
            raise AttackHitError("invalid_attack_def", "def.max_targets")
        max_targets = int(max_targets)

    stop_first = raw.get("stop_on_first_hit", False)
    if not _is_bool(stop_first):
        raise AttackHitError("invalid_attack_def", "def.stop_on_first_hit")
    if stop_first and max_hits > 1:
        raise AttackHitError("invalid_attack_def", "def.stop_on_first_hit")

    payload_raw = raw.get("payload", {})
    if not _is_dict(payload_raw):
        raise AttackHitError("invalid_attack_def", "def.payload")
    payload = _json_object(payload_raw, "invalid_attack_def", "def.payload")

    tags_raw = raw.get("tags", [])
    if not isinstance(tags_raw, list):
        raise AttackHitError("invalid_attack_def", "def.tags")
    tags = []
    for i, t in enumerate(tags_raw):
        if not isinstance(t, str):
            raise AttackHitError("invalid_attack_def", "def.tags[%d]" % i)
        tags.append(t)

    meta_raw = raw.get("meta", {})
    if not _is_dict(meta_raw):
        raise AttackHitError("invalid_attack_def", "def.meta")
    meta = _json_object(meta_raw, "invalid_attack_def", "def.meta")

    split = _norm_split(raw.get("split", None), strict)

    return {
        "id": did, "name": name, "shape": shape, "offset": offset, "motion": motion,
        "lifetime_seconds": lifetime, "max_distance": max_distance, "faction": faction,
        "exclude_source": exclude_source, "max_hits_per_target": max_hits,
        "rehit_interval": rehit, "max_targets": max_targets, "stop_on_first_hit": stop_first,
        "payload": payload, "tags": tags, "meta": meta, "split": split,
    }


def _raw_templates():
    return [
        {
            "id": "melee_slash_sector",
            "name": "近战挥砍（扇形 120°）",
            "shape": {"type": "sector", "radius": 48, "angle_deg": 120},
            "offset": {"x": 4, "y": 0},
            "motion": {"mode": "attached"},
            "lifetime_seconds": 0.5,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 1,
            "max_targets": None,
            "stop_on_first_hit": False,
            "payload": {"damage_pool": {"physical": 10, "magical": 0, "true": 0}},
            "tags": ["melee", "sector"],
        },
        {
            "id": "melee_thrust_capsule",
            "name": "长枪突刺（胶囊）",
            "shape": {"type": "capsule", "length": 70, "radius": 14},
            "offset": {"x": 0, "y": 0},
            "motion": {"mode": "attached"},
            "lifetime_seconds": 0.5,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 1,
            "max_targets": None,
            "stop_on_first_hit": False,
            "payload": {"damage_pool": {"physical": 12, "magical": 0, "true": 0}},
            "tags": ["melee", "capsule"],
        },
        {
            "id": "aoe_circle",
            "name": "范围法术（圆形）",
            "shape": {"type": "circle", "radius": 96},
            "offset": {"x": 0, "y": 0},
            "motion": {"mode": "static"},
            "lifetime_seconds": 0.5,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 1,
            "max_targets": None,
            "stop_on_first_hit": False,
            "payload": {"damage_pool": {"physical": 0, "magical": 14, "true": 0}},
            "tags": ["aoe", "circle"],
        },
        {
            "id": "aoe_rect",
            "name": "矩形地火",
            "shape": {"type": "rect", "width": 80, "height": 160},
            "offset": {"x": 0, "y": 0},
            "motion": {"mode": "static"},
            "lifetime_seconds": 0.5,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 1,
            "max_targets": None,
            "stop_on_first_hit": False,
            "payload": {"damage_pool": {"physical": 0, "magical": 8, "true": 0}},
            "tags": ["aoe", "rect"],
        },
        {
            "id": "arrow_linear",
            "name": "箭矢（直线单目标）",
            "shape": {"type": "capsule", "length": 16, "radius": 5},
            "offset": {"x": 0, "y": 0},
            "motion": {"mode": "linear", "speed": 420},
            "lifetime_seconds": 2.0,
            "max_distance": 360,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 1,
            "max_targets": 1,
            "stop_on_first_hit": True,
            "payload": {"damage_pool": {"physical": 8, "magical": 0, "true": 0}},
            "tags": ["projectile", "pierce0"],
        },
        {
            "id": "piercing_bolt",
            "name": "穿透弹",
            "shape": {"type": "circle", "radius": 8},
            "offset": {"x": 0, "y": 0},
            "motion": {"mode": "linear", "speed": 480},
            "lifetime_seconds": 1.5,
            "max_distance": 420,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 1,
            "max_targets": 4,
            "stop_on_first_hit": False,
            "payload": {"damage_pool": {"physical": 9, "magical": 0, "true": 0}},
            "tags": ["projectile", "pierce4"],
        },
        {
            "id": "whirlwind_multi",
            "name": "旋风斩（多段圆）",
            "shape": {"type": "circle", "radius": 56},
            "offset": {"x": 0, "y": 0},
            "motion": {"mode": "attached"},
            "lifetime_seconds": 1.0,
            "faction": "opponents",
            "exclude_source": True,
            "max_hits_per_target": 4,
            "rehit_interval": 0.25,
            "max_targets": None,
            "stop_on_first_hit": False,
            "payload": {"damage_pool": {"physical": 6, "magical": 0, "true": 0}},
            "tags": ["melee", "multi_hit"],
        },
    ]


def create_default_attack_defs(options=None):
    """返回 7 个常用默认攻击定义（纯函数，不自动注册）。"""
    if options is None:
        options = {}
    if not _is_dict(options):
        raise AttackHitError("invalid_argument", "options")
    _check_unknown(options, DEFAULT_DEF_OPTION_KEYS, "invalid_argument", "options", True)
    only = options.get("only", None)
    exclude = options.get("exclude", None)
    overrides = options.get("overrides", None)
    extra = options.get("extra", None)
    for key, val in (("only", only), ("exclude", exclude)):
        if val is not None:
            if not isinstance(val, list):
                raise AttackHitError("invalid_argument", "options." + key)
            for i, v in enumerate(val):
                if not _is_nonempty_str(v):
                    raise AttackHitError("invalid_argument", "options.%s[%d]" % (key, i))
    if overrides is not None:
        if not _is_dict(overrides):
            raise AttackHitError("invalid_argument", "options.overrides")
        for k, v in overrides.items():
            if not isinstance(k, str) or not _is_dict(v):
                raise AttackHitError("invalid_argument", "options.overrides")
    if extra is not None:
        if not isinstance(extra, list):
            raise AttackHitError("invalid_argument", "options.extra")
        for i, v in enumerate(extra):
            if not _is_dict(v):
                raise AttackHitError("invalid_argument", "options.extra[%d]" % i)

    defs = _clone(_raw_templates())
    ids = [d["id"] for d in defs]
    if overrides is not None:
        for k in overrides.keys():
            if k not in ids:
                raise AttackHitError("invalid_argument", "options.overrides." + k)
        for d in defs:
            if d["id"] in overrides:
                ov = _clone(overrides[d["id"]])
                for k, v in ov.items():
                    d[k] = v
    if only is not None:
        for k in only:
            if k not in ids:
                raise AttackHitError("invalid_argument", "options.only")
        defs = [d for d in defs if d["id"] in only]
    if exclude is not None:
        for k in exclude:
            if k not in ids:
                raise AttackHitError("invalid_argument", "options.exclude")
        defs = [d for d in defs if d["id"] not in exclude]
    if extra is not None:
        defs.extend(_clone(extra))
    out = []
    for d in defs:
        try:
            out.append(_norm_attack_def(d))
        except AttackHitError as exc:
            raise AttackHitError("invalid_argument", exc.field or "options",
                                 detail="invalid attack def: %s" % exc.code)
    return out


# ---------------------------------------------------------------------------
# 目标快照校验
# ---------------------------------------------------------------------------
def _norm_targets(raw_targets, default_radius):
    if raw_targets is None:
        raw_targets = []
    if not isinstance(raw_targets, list):
        raise AttackHitError("invalid_target", "targets")
    seen = set()
    out = []
    for i, raw in enumerate(raw_targets):
        field = "targets[%d]" % i
        if not _is_dict(raw):
            raise AttackHitError("invalid_target", field)
        tid = raw.get("id")
        if not _is_nonempty_str(tid):
            raise AttackHitError("invalid_target", field + ".id")
        if tid in seen:
            raise AttackHitError("invalid_target", field + ".id")
        seen.add(tid)
        x = raw.get("x")
        y = raw.get("y")
        z = raw.get("z", 0)
        if not _is_number(x) or not _is_number(y):
            raise AttackHitError("invalid_target", field + ".x")
        if not _is_number(z):
            raise AttackHitError("invalid_target", field + ".z")
        alive = raw.get("alive", True)
        if not _is_bool(alive):
            raise AttackHitError("invalid_target", field + ".alive")
        team = raw.get("team", None)
        if team is not None and not isinstance(team, str):
            raise AttackHitError("invalid_target", field + ".team")
        implicit = False
        hb_raw = raw.get("hurtboxes", None)
        if hb_raw is None or (isinstance(hb_raw, list) and len(hb_raw) == 0):
            implicit = True
            hbs = [{
                "id": "default", "type": "circle", "radius": float(default_radius),
                "offset_x": 0.0, "offset_y": 0.0,
                "cx": float(x), "cy": float(y),
            }]
        else:
            if not isinstance(hb_raw, list):
                raise AttackHitError("invalid_target", field + ".hurtboxes")
            hbs = []
            for j, hb in enumerate(hb_raw):
                hf = "%s.hurtboxes[%d]" % (field, j)
                if not _is_dict(hb):
                    raise AttackHitError("invalid_target", hf)
                htype = hb.get("type")
                if not isinstance(htype, str) or htype not in HURTBOX_TYPES:
                    raise AttackHitError("invalid_target", hf + ".type")
                _check_unknown(hb, HURTBOX_KEYS, "invalid_target", hf, True)
                hid = hb.get("id", str(j))
                if not _is_nonempty_str(hid):
                    raise AttackHitError("invalid_target", hf + ".id")
                ox = hb.get("offset_x", 0)
                oy = hb.get("offset_y", 0)
                oz = hb.get("offset_z", 0)
                if not _is_number(ox) or not _is_number(oy) or not _is_number(oz):
                    raise AttackHitError("invalid_target", hf + ".offset_x")
                norm = {"id": hid, "type": htype, "offset_x": float(ox), "offset_y": float(oy),
                        "cx": float(x) + float(ox), "cy": float(y) + float(oy)}
                if htype == "circle":
                    r = hb.get("radius")
                    if not _is_number(r) or r <= 0:
                        raise AttackHitError("invalid_target", hf + ".radius")
                    norm["radius"] = float(r)
                elif htype == "rect":
                    w = hb.get("width")
                    h = hb.get("height")
                    if not _is_number(w) or w <= 0:
                        raise AttackHitError("invalid_target", hf + ".width")
                    if not _is_number(h) or h <= 0:
                        raise AttackHitError("invalid_target", hf + ".height")
                    norm["width"] = float(w)
                    norm["height"] = float(h)
                elif htype == "sphere":
                    r = hb.get("radius")
                    if not _is_number(r) or r <= 0:
                        raise AttackHitError("invalid_target", hf + ".radius")
                    norm["radius"] = float(r)
                    norm["cz"] = float(z) + float(oz)
                    norm["offset_z"] = float(oz)
                else:  # capsule3d (vertical Z axis)
                    r = hb.get("radius")
                    length = hb.get("length")
                    if not _is_number(r) or r <= 0:
                        raise AttackHitError("invalid_target", hf + ".radius")
                    if not _is_number(length) or length <= 0:
                        raise AttackHitError("invalid_target", hf + ".length")
                    norm["radius"] = float(r)
                    norm["length"] = float(length)
                    norm["cz"] = float(z) + float(oz)
                    norm["offset_z"] = float(oz)
                hbs.append(norm)
        out.append({
            "id": tid, "team": team, "x": float(x), "y": float(y), "z": float(z),
            "alive": alive, "hurtboxes": hbs, "implicit": implicit,
        })
    return out


def _norm_blockers(raw):
    if raw is None:
        return []
    if not isinstance(raw, list):
        raise AttackHitError("invalid_blocker", "blockers")
    seen = set()
    out = []
    for i, b in enumerate(raw):
        field = "blockers[%d]" % i
        if not _is_dict(b):
            raise AttackHitError("invalid_blocker", field)
        bid = b.get("id")
        if not _is_nonempty_str(bid):
            raise AttackHitError("invalid_blocker", field + ".id")
        if bid in seen:
            raise AttackHitError("invalid_blocker", field + ".id")
        seen.add(bid)
        btype = b.get("type")
        if not isinstance(btype, str) or btype not in BLOCKER_TYPES:
            raise AttackHitError("invalid_blocker", field + ".type")
        _check_unknown(b, BLOCKER_KEYS[btype], "invalid_blocker", field, True)
        if btype in ("rect", "circle"):
            x = b.get("x")
            y = b.get("y")
            if not _is_number(x):
                raise AttackHitError("invalid_blocker", field + ".x")
            if not _is_number(y):
                raise AttackHitError("invalid_blocker", field + ".y")
            norm = {"id": bid, "type": btype, "x": float(x), "y": float(y)}
            if btype == "rect":
                w = b.get("width")
                h = b.get("height")
                if not _is_number(w) or w <= 0:
                    raise AttackHitError("invalid_blocker", field + ".width")
                if not _is_number(h) or h <= 0:
                    raise AttackHitError("invalid_blocker", field + ".height")
                norm["width"] = float(w)
                norm["height"] = float(h)
            else:
                r = b.get("radius")
                if not _is_number(r) or r <= 0:
                    raise AttackHitError("invalid_blocker", field + ".radius")
                norm["radius"] = float(r)
            out.append(norm)
        else:  # segment
            x1, y1, x2, y2 = b.get("x1"), b.get("y1"), b.get("x2"), b.get("y2")
            if not _is_number(x1):
                raise AttackHitError("invalid_blocker", field + ".x1")
            if not _is_number(y1):
                raise AttackHitError("invalid_blocker", field + ".y1")
            if not _is_number(x2):
                raise AttackHitError("invalid_blocker", field + ".x2")
            if not _is_number(y2):
                raise AttackHitError("invalid_blocker", field + ".y2")
            if math.hypot(float(x2) - float(x1), float(y2) - float(y1)) <= EPS:
                raise AttackHitError("invalid_blocker", field + ".x2")
            out.append({"id": bid, "type": btype, "x1": float(x1), "y1": float(y1),
                        "x2": float(x2), "y2": float(y2)})
    return out


# ---------------------------------------------------------------------------
# 几何相交（4 攻击形状 × 2 受击盒）
# ---------------------------------------------------------------------------
def _dist(ax, ay, bx, by):
    dx = ax - bx
    dy = ay - by
    return math.sqrt(dx * dx + dy * dy)


def _clamp(v, lo, hi):
    if v < lo:
        return lo
    if v > hi:
        return hi
    return v


def _point_seg_dist(px, py, ax, ay, bx, by):
    vx = bx - ax
    vy = by - ay
    wx = px - ax
    wy = py - ay
    len2 = vx * vx + vy * vy
    if len2 <= EPS:
        return _dist(px, py, ax, ay)
    t = (wx * vx + wy * vy) / len2
    t = _clamp(t, 0.0, 1.0)
    qx = ax + t * vx
    qy = ay + t * vy
    return _dist(px, py, qx, qy)


def _point_rect_dist(px, py, left, top, right, bottom):
    qx = _clamp(px, left, right)
    qy = _clamp(py, top, bottom)
    return _dist(px, py, qx, qy)


def _point_in_rect(px, py, left, top, right, bottom):
    return (left - EPS <= px <= right + EPS) and (top - EPS <= py <= bottom + EPS)


def _orient(ax, ay, bx, by, cx, cy):
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)


def _on_segment(ax, ay, bx, by, px, py):
    return (min(ax, bx) - EPS <= px <= max(ax, bx) + EPS and
            min(ay, by) - EPS <= py <= max(ay, by) + EPS)


def _segments_intersect(ax, ay, bx, by, cx, cy, dx, dy):
    o1 = _orient(ax, ay, bx, by, cx, cy)
    o2 = _orient(ax, ay, bx, by, dx, dy)
    o3 = _orient(cx, cy, dx, dy, ax, ay)
    o4 = _orient(cx, cy, dx, dy, bx, by)
    if ((o1 > EPS and o2 < -EPS) or (o1 < -EPS and o2 > EPS)) and \
       ((o3 > EPS and o4 < -EPS) or (o3 < -EPS and o4 > EPS)):
        return True
    if abs(o1) <= EPS and _on_segment(ax, ay, bx, by, cx, cy):
        return True
    if abs(o2) <= EPS and _on_segment(ax, ay, bx, by, dx, dy):
        return True
    if abs(o3) <= EPS and _on_segment(cx, cy, dx, dy, ax, ay):
        return True
    if abs(o4) <= EPS and _on_segment(cx, cy, dx, dy, bx, by):
        return True
    return False


def _segment_intersects_rect(ax, ay, bx, by, left, top, right, bottom):
    if _point_in_rect(ax, ay, left, top, right, bottom) or \
       _point_in_rect(bx, by, left, top, right, bottom):
        return True
    edges = [
        (left, top, right, top), (right, top, right, bottom),
        (right, bottom, left, bottom), (left, bottom, left, top),
    ]
    for ex1, ey1, ex2, ey2 in edges:
        if _segments_intersect(ax, ay, bx, by, ex1, ey1, ex2, ey2):
            return True
    return False


def _angle_to_dir(px, py, cx, cy, dirx, diry):
    vx = px - cx
    vy = py - cy
    d = math.sqrt(vx * vx + vy * vy)
    if d <= EPS:
        return 0.0
    cross = dirx * vy - diry * vx
    dot = dirx * vx + diry * vy
    return abs(math.atan2(cross, dot))


def _point_in_sector(px, py, cx, cy, radius, dirx, diry, half_rad, full_circle):
    vx = px - cx
    vy = py - cy
    d = math.sqrt(vx * vx + vy * vy)
    if d <= EPS:
        return True
    if d > radius + EPS:
        return False
    if full_circle:
        return True
    return _angle_to_dir(px, py, cx, cy, dirx, diry) <= half_rad + EPS


def _segment_hits_arc(px, py, qx, qy, cx, cy, radius, dirx, diry, half_rad, full_circle):
    """线段是否与扇形圆弧（半径 radius、张角 ±half_rad、方向 dir）相交。"""
    dx = qx - px
    dy = qy - py
    fx = px - cx
    fy = py - cy
    a = dx * dx + dy * dy
    if a <= EPS:
        d = math.sqrt(fx * fx + fy * fy)
        if abs(d - radius) <= EPS:
            return True
        return False
    b = 2.0 * (fx * dx + fy * dy)
    c = fx * fx + fy * fy - radius * radius
    disc = b * b - 4.0 * a * c
    tol = EPS * max(1.0, radius * radius)
    if disc < -tol:
        return False
    if disc < 0:
        disc = 0.0
    sq = math.sqrt(disc)
    roots = [(-b - sq) / (2.0 * a), (-b + sq) / (2.0 * a)]
    for t in roots:
        if -EPS <= t <= 1.0 + EPS:
            tc = _clamp(t, 0.0, 1.0)
            ix = px + tc * dx
            iy = py + tc * dy
            if full_circle or _angle_to_dir(ix, iy, cx, cy, dirx, diry) <= half_rad + EPS:
                return True
    return False


def _intersect_shape_hurtbox(shape, center, dir_deg, hb):
    cx, cy = center
    hx = hb["cx"]
    hy = hb["cy"]
    stype = shape["type"]
    if stype == "circle":
        r = shape["radius"]
        if hb["type"] == "circle":
            return _dist(cx, cy, hx, hy) <= r + hb["radius"] + EPS
        left = hx - hb["width"] / 2.0
        right = hx + hb["width"] / 2.0
        top = hy - hb["height"] / 2.0
        bottom = hy + hb["height"] / 2.0
        return _point_rect_dist(cx, cy, left, top, right, bottom) <= r + EPS

    if stype == "rect":
        left = cx - shape["width"] / 2.0
        right = cx + shape["width"] / 2.0
        top = cy - shape["height"] / 2.0
        bottom = cy + shape["height"] / 2.0
        if hb["type"] == "circle":
            return _point_rect_dist(hx, hy, left, top, right, bottom) <= hb["radius"] + EPS
        hleft = hx - hb["width"] / 2.0
        hright = hx + hb["width"] / 2.0
        htop = hy - hb["height"] / 2.0
        hbottom = hy + hb["height"] / 2.0
        return (left <= hright + EPS and right >= hleft - EPS and
                top <= hbottom + EPS and bottom >= htop - EPS)

    if stype == "sector":
        radius = shape["radius"]
        angle = shape["angle_deg"]
        full = abs(angle - 360.0) <= EPS
        half_rad = _rad(angle / 2.0)
        r = _rad(dir_deg)
        dirx = math.cos(r)
        diry = math.sin(r)
        if hb["type"] == "circle":
            rb = hb["radius"]
            d = _dist(cx, cy, hx, hy)
            if d <= rb + EPS:
                return True
            if d > radius + rb + EPS:
                return False
            if full:
                return True
            theta = _angle_to_dir(hx, hy, cx, cy, dirx, diry)
            if theta <= half_rad + EPS:
                return True
            # 两条径向边线段
            for sign in (1.0, -1.0):
                er = r + sign * half_rad
                ex = cx + radius * math.cos(er)
                ey = cy + radius * math.sin(er)
                if _point_seg_dist(hx, hy, cx, cy, ex, ey) <= rb + EPS:
                    return True
            # 弧段（通常已由端点覆盖，保留显式检查以对齐 PRD）
            if theta <= half_rad + EPS and abs(d - radius) <= rb + EPS:
                return True
            return False
        # sector vs rect
        left = hx - hb["width"] / 2.0
        right = hx + hb["width"] / 2.0
        top = hy - hb["height"] / 2.0
        bottom = hy + hb["height"] / 2.0
        if full:
            return _point_rect_dist(cx, cy, left, top, right, bottom) <= radius + EPS
        corners = [(left, top), (right, top), (right, bottom), (left, bottom)]
        for px, py in corners:
            if _point_in_sector(px, py, cx, cy, radius, dirx, diry, half_rad, full):
                return True
        if _point_in_rect(cx, cy, left, top, right, bottom):
            return True
        er1 = _rad(dir_deg) + half_rad
        er2 = _rad(dir_deg) - half_rad
        e1x = cx + radius * math.cos(er1)
        e1y = cy + radius * math.sin(er1)
        e2x = cx + radius * math.cos(er2)
        e2y = cy + radius * math.sin(er2)
        if _point_in_rect(e1x, e1y, left, top, right, bottom) or \
           _point_in_rect(e2x, e2y, left, top, right, bottom):
            return True
        edges = [
            (left, top, right, top), (right, top, right, bottom),
            (right, bottom, left, bottom), (left, bottom, left, top),
        ]
        for px, py, qx, qy in edges:
            if _segments_intersect(px, py, qx, qy, cx, cy, e1x, e1y):
                return True
            if _segments_intersect(px, py, qx, qy, cx, cy, e2x, e2y):
                return True
            if _segment_hits_arc(px, py, qx, qy, cx, cy, radius, dirx, diry, half_rad, full):
                return True
        return False

    # capsule
    length = shape["length"]
    rc = shape["radius"]
    r = _rad(dir_deg)
    dirx = math.cos(r)
    diry = math.sin(r)
    half = length / 2.0
    ax = cx - half * dirx
    ay = cy - half * diry
    bx = cx + half * dirx
    by = cy + half * diry
    if hb["type"] == "circle":
        return _point_seg_dist(hx, hy, ax, ay, bx, by) <= rc + hb["radius"] + EPS
    left = hx - hb["width"] / 2.0
    right = hx + hb["width"] / 2.0
    top = hy - hb["height"] / 2.0
    bottom = hy + hb["height"] / 2.0
    if _segment_intersects_rect(ax, ay, bx, by, left, top, right, bottom):
        return True
    dmin = _point_rect_dist(ax, ay, left, top, right, bottom)
    d2 = _point_rect_dist(bx, by, left, top, right, bottom)
    if d2 < dmin:
        dmin = d2
    for px, py in ((left, top), (right, top), (right, bottom), (left, bottom)):
        d3 = _point_seg_dist(px, py, ax, ay, bx, by)
        if d3 < dmin:
            dmin = d3
    return dmin <= rc + EPS


# ---------------------------------------------------------------------------
# 3D 几何（sphere / capsule3d）
# ---------------------------------------------------------------------------
def _dist3(ax, ay, az, bx, by, bz):
    dx = ax - bx
    dy = ay - by
    dz = az - bz
    return math.sqrt(dx * dx + dy * dy + dz * dz)


def _point_seg_dist3(px, py, pz, ax, ay, az, bx, by, bz):
    vx = bx - ax
    vy = by - ay
    vz = bz - az
    wx = px - ax
    wy = py - ay
    wz = pz - az
    len2 = vx * vx + vy * vy + vz * vz
    if len2 <= EPS * EPS:
        return _dist3(px, py, pz, ax, ay, az)
    t = _clamp((wx * vx + wy * vy + wz * vz) / len2, 0.0, 1.0)
    return _dist3(px, py, pz, ax + t * vx, ay + t * vy, az + t * vz)


def _seg_seg_dist3(p1, q1, p2, q2):
    """两条 3D 线段最短距离（Ericson 标准算法）。p1/q1/p2/q2 为 (x,y,z)。"""
    d1 = (q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2])
    d2 = (q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2])
    r = (p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2])
    a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2]
    e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2]
    f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2]
    if a <= EPS * EPS and e <= EPS * EPS:
        return _dist3(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2])
    if a <= EPS * EPS:
        s = 0.0
        t = _clamp(f / e, 0.0, 1.0)
    else:
        c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2]
        if e <= EPS * EPS:
            t = 0.0
            s = _clamp(-c / a, 0.0, 1.0)
        else:
            b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]
            denom = a * e - b * b
            if denom > EPS * EPS:
                s = _clamp((b * f - c * e) / denom, 0.0, 1.0)
            else:
                s = 0.0
            t = (b * s + f) / e
            if t < 0.0:
                t = 0.0
                s = _clamp(-c / a, 0.0, 1.0)
            elif t > 1.0:
                t = 1.0
                s = _clamp((b - c) / a, 0.0, 1.0)
    c1 = (p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s)
    c2 = (p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t)
    return _dist3(c1[0], c1[1], c1[2], c2[0], c2[1], c2[2])


def _intersect_shape_hurtbox_3d(shape, center3, dir_deg, elev_deg, hb):
    cx, cy, cz = center3
    hx, hy, hz = hb["cx"], hb["cy"], hb["cz"]
    htype = hb["type"]
    if shape["type"] == "sphere":
        r = shape["radius"]
        if htype == "sphere":
            return _dist3(cx, cy, cz, hx, hy, hz) <= r + hb["radius"] + EPS
        if htype == "capsule3d":
            half = hb["length"] / 2.0
            return _point_seg_dist3(cx, cy, cz, hx, hy, hz - half, hx, hy, hz + half) <= r + hb["radius"] + EPS
        return False
    # capsule3d attack
    dx, dy, dz = _dir_3d(dir_deg, elev_deg)
    half = shape["length"] / 2.0
    a = (cx - half * dx, cy - half * dy, cz - half * dz)
    b = (cx + half * dx, cy + half * dy, cz + half * dz)
    rc = shape["radius"]
    if htype == "sphere":
        return _point_seg_dist3(hx, hy, hz, a[0], a[1], a[2], b[0], b[1], b[2]) <= rc + hb["radius"] + EPS
    if htype == "capsule3d":
        hh = hb["length"] / 2.0
        p2 = (hx, hy, hz - hh)
        q2 = (hx, hy, hz + hh)
        return _seg_seg_dist3(a, b, p2, q2) <= rc + hb["radius"] + EPS
    return False


# ---------------------------------------------------------------------------
# 场景阻挡（blockers：2D XY 平面）
# ---------------------------------------------------------------------------
def _blocker_pad(defn):
    sh = defn["shape"]
    if sh["type"] in ("circle", "sphere", "capsule", "capsule3d"):
        return sh["radius"]
    return 0.0


def _point_seg_dist2(px, py, ax, ay, bx, by):
    return _point_seg_dist(px, py, ax, ay, bx, by)


def _seg_seg_dist2(ax, ay, bx, by, cx, cy, dx, dy):
    if _segments_intersect(ax, ay, bx, by, cx, cy, dx, dy):
        return 0.0
    return min(
        _point_seg_dist(ax, ay, cx, cy, dx, dy),
        _point_seg_dist(bx, by, cx, cy, dx, dy),
        _point_seg_dist(cx, cy, ax, ay, bx, by),
        _point_seg_dist(dx, dy, ax, ay, bx, by),
    )


def _segment_hits_blocker(ax, ay, bx, by, blocker, pad):
    btype = blocker["type"]
    if btype == "rect":
        left = blocker["x"] - blocker["width"] / 2.0 - pad
        right = blocker["x"] + blocker["width"] / 2.0 + pad
        top = blocker["y"] - blocker["height"] / 2.0 - pad
        bottom = blocker["y"] + blocker["height"] / 2.0 + pad
        return _segment_intersects_rect(ax, ay, bx, by, left, top, right, bottom)
    if btype == "circle":
        return _point_seg_dist(blocker["x"], blocker["y"], ax, ay, bx, by) <= blocker["radius"] + pad + EPS
    # segment
    dist = _seg_seg_dist2(ax, ay, bx, by, blocker["x1"], blocker["y1"], blocker["x2"], blocker["y2"])
    return dist <= pad + EPS


def _first_blocker_contact(ax, ay, bx, by, blockers, pad):
    """返回 (blocker_id, t)；无阻挡返回 (None, 1.0)。t 为该 blocker 首次接触比例。"""
    best_id = None
    best_t = 1.0
    for b in blockers:
        if not _segment_hits_blocker(ax, ay, bx, by, b, pad):
            continue
        lo = 0.0
        hi = 1.0
        for _ in range(40):
            mid = (lo + hi) / 2.0
            mx = ax + (bx - ax) * mid
            my = ay + (by - ay) * mid
            if _segment_hits_blocker(ax, ay, mx, my, b, pad):
                hi = mid
            else:
                lo = mid
        t = hi
        if best_id is None or t < best_t - EPS:
            best_id = b["id"]
            best_t = t
    return best_id, best_t


# ---------------------------------------------------------------------------
# 系统内核
# ---------------------------------------------------------------------------
class AttackHitSystem:
    def __init__(self, config=None):
        self.config = _norm_config(config)
        self._defs = {}
        self._def_order = []
        self._attacks = {}
        self._attack_order = []
        self._next_attack_seq = 1
        self._events = []
        self._event_seq = 0
        self.revision = 0
        self.tick_calls = 0
        self.failed_ticks = 0
        self.total_events = 0
        self.dropped_events = 0
        self.attacks_started = 0
        self.hits_total = 0
        self.attacks_stopped = 0
        self.attacks_ended = 0
        self.split_children_spawned = 0
        self.blocked_stops = 0
        self.reconciles_total = 0
        self.replay_frames_total = 0

    # ------------------------------------------------------------ events
    def _emit(self, etype, attack_id, payload):
        self._event_seq += 1
        ev = {
            "seq": self._event_seq,
            "type": etype,
            "revision": self.revision,
            "attack_id": attack_id,
            "payload": _clone(payload),
        }
        self._events.append(ev)
        self.total_events += 1
        if len(self._events) > self.config["max_events"]:
            self._events.pop(0)
            self.dropped_events += 1

    def drain_events(self):
        out = _clone(self._events)
        self._events = []
        return out

    # ------------------------------------------------------------ defs
    def register_attack_def(self, raw):
        try:
            defn = _norm_attack_def(raw, self.config["strict_unknown_fields"])
        except AttackHitError as exc:
            return _from_error(exc)
        did = defn["id"]
        if did in self._defs:
            return _fail("duplicate_attack_def", field="id")
        if len(self._defs) >= self.config["max_attack_defs"]:
            return _fail("attack_def_limit_reached", field="id")
        self._defs[did] = defn
        self._def_order.append(did)
        self.revision += 1
        return {"ok": True, "def": _clone(defn), "revision": self.revision}

    def get_attack_def(self, def_id):
        if not isinstance(def_id, str) or def_id not in self._defs:
            return None
        return _clone(self._defs[def_id])

    def list_attack_defs(self):
        return [_clone(self._defs[k]) for k in self._def_order if k in self._defs]

    def has_attack_def(self, def_id):
        return isinstance(def_id, str) and def_id in self._defs

    def remove_attack_def(self, def_id):
        if not isinstance(def_id, str) or def_id not in self._defs:
            return _fail("unknown_attack_def", field="def_id")
        for aid in self._attack_order:
            if aid in self._attacks and self._attacks[aid]["def_id"] == def_id:
                return _fail("attack_def_in_use", field="def_id")
        del self._defs[def_id]
        self._def_order = [k for k in self._def_order if k != def_id]
        self.revision += 1
        return {"ok": True, "def_id": def_id, "removed": True, "revision": self.revision}

    # ------------------------------------------------------------ instances
    def _peek_attack_id(self):
        seq = self._next_attack_seq
        while True:
            aid = "atk_%d" % seq
            if aid not in self._attacks:
                return aid, seq + 1
            seq += 1

    def _remove_attack(self, attack_id):
        if attack_id in self._attacks:
            del self._attacks[attack_id]
        self._attack_order = [k for k in self._attack_order if k != attack_id]

    def start_attack(self, init):
        if not _is_dict(init):
            return _fail("invalid_attack", field="init")
        if self.config["strict_unknown_fields"]:
            for k in init.keys():
                if k not in INIT_KEYS:
                    return _fail("invalid_attack", field="init." + str(k))
        def_id = init.get("def_id")
        if not _is_nonempty_str(def_id):
            return _fail("invalid_attack", field="def_id")
        if def_id not in self._defs:
            return _fail("unknown_attack_def", field="def_id")
        defn = self._defs[def_id]

        source_raw = init.get("source")
        if not _is_dict(source_raw):
            return _fail("invalid_attack", field="source")
        if self.config["strict_unknown_fields"]:
            for k in source_raw.keys():
                if k not in SOURCE_KEYS:
                    return _fail("invalid_attack", field="source." + str(k))
        source_id = source_raw.get("id")
        if not _is_nonempty_str(source_id):
            return _fail("invalid_attack", field="source.id")
        sx = source_raw.get("x")
        sy = source_raw.get("y")
        sz = source_raw.get("z", 0)
        if not _is_number(sx):
            return _fail("invalid_position", field="source.x")
        if not _is_number(sy):
            return _fail("invalid_position", field="source.y")
        if not _is_number(sz):
            return _fail("invalid_position", field="source.z")
        team = source_raw.get("team", None)
        if team is not None and not isinstance(team, str):
            return _fail("invalid_attack", field="source.team")
        src_dir_raw = source_raw.get("direction_deg", None)
        if src_dir_raw is not None and not _is_number(src_dir_raw):
            return _fail("invalid_position", field="source.direction_deg")
        src_elev_raw = source_raw.get("elevation_deg", None)
        if src_elev_raw is not None:
            if not _is_number(src_elev_raw) or src_elev_raw < -90 or src_elev_raw > 90:
                return _fail("invalid_position", field="source.elevation_deg")

        pos_raw = init.get("position", None)
        if pos_raw is None:
            px = float(sx)
            py = float(sy)
            pz = float(sz)
        else:
            if not _is_dict(pos_raw):
                return _fail("invalid_position", field="position")
            if self.config["strict_unknown_fields"]:
                for k in pos_raw.keys():
                    if k not in POSITION_KEYS:
                        return _fail("invalid_position", field="position." + str(k))
            px = pos_raw.get("x")
            py = pos_raw.get("y")
            pz = pos_raw.get("z", 0)
            if not _is_number(px):
                return _fail("invalid_position", field="position.x")
            if not _is_number(py):
                return _fail("invalid_position", field="position.y")
            if not _is_number(pz):
                return _fail("invalid_position", field="position.z")
            px = float(px)
            py = float(py)
            pz = float(pz)

        dir_raw = init.get("direction_deg", None)
        if dir_raw is None:
            dir_raw = src_dir_raw if src_dir_raw is not None else 0.0
        if not _is_number(dir_raw):
            return _fail("invalid_position", field="direction_deg")
        direction = _norm_deg(float(dir_raw))

        elev_raw = init.get("elevation_deg", None)
        if elev_raw is None:
            elev_raw = src_elev_raw if src_elev_raw is not None else 0.0
        if not _is_number(elev_raw) or elev_raw < -90 or elev_raw > 90:
            return _fail("invalid_position", field="elevation_deg")
        elevation = float(elev_raw)

        if defn["split"] is not None:
            for i, ch in enumerate(defn["split"]["children"]):
                if ch["def_id"] not in self._defs:
                    return _fail("unknown_attack_def", field="split.children[%d].def_id" % i)

        active = init.get("active", True)
        if not _is_bool(active):
            return _fail("invalid_attack", field="active")

        payload_raw = init.get("payload", _MISSING)
        if payload_raw is _MISSING:
            payload = _clone(defn["payload"])
        else:
            if not _is_dict(payload_raw):
                return _fail("invalid_attack", field="payload")
            try:
                payload = _json_object(payload_raw, "invalid_attack", "payload")
            except AttackHitError as exc:
                return _from_error(exc)

        if "lifetime_seconds" in init:
            lt = init["lifetime_seconds"]
            if lt is not None:
                if not _is_number(lt) or lt <= 0:
                    return _fail("invalid_attack", field="lifetime_seconds")
                lt = float(lt)
        else:
            lt = defn["lifetime_seconds"]

        if "max_distance" in init:
            md = init["max_distance"]
            if md is not None:
                if defn["motion"]["mode"] != "linear":
                    return _fail("invalid_attack", field="max_distance")
                if not _is_number(md) or md <= 0:
                    return _fail("invalid_attack", field="max_distance")
                md = float(md)
        else:
            md = defn["max_distance"]

        aid_raw = init.get("attack_id", None)
        commit_seq = None
        if aid_raw is None:
            attack_id, commit_seq = self._peek_attack_id()
        else:
            if not _is_nonempty_str(aid_raw):
                return _fail("invalid_attack", field="attack_id")
            attack_id = aid_raw
            if attack_id in self._attacks:
                return _fail("attack_exists", field="attack_id")
        if len(self._attacks) >= self.config["max_attacks"]:
            return _fail("attack_limit_reached", field="def_id")
        if commit_seq is not None:
            self._next_attack_seq = commit_seq

        inst = {
            "attack_id": attack_id,
            "def_id": def_id,
            "source": {"id": source_id, "team": team, "x": float(sx), "y": float(sy), "z": float(sz)},
            "position": {"x": px, "y": py, "z": pz},
            "direction_deg": direction,
            "elevation_deg": elevation,
            "active": active,
            "elapsed": 0.0,
            "traveled": 0.0,
            "hit_table": {},
            "unique_targets": [],
            "total_hits": 0,
            "payload": payload,
            "lifetime_seconds": lt,
            "max_distance": md,
            "revision": 0,
            "split_depth": 0,
            "split_done": False,
            "last_hit_point": None,
        }
        self._attacks[attack_id] = inst
        self._attack_order.append(attack_id)
        self.revision += 1
        self.attacks_started += 1
        started_payload = {
            "attack_id": attack_id,
            "def_id": def_id,
            "source_id": source_id,
            "position": _pos_view(inst["position"]),
            "direction_deg": direction,
            "active": active,
            "shape_type": defn["shape"]["type"],
        }
        if _is_shape_3d(defn["shape"]["type"]):
            started_payload["elevation_deg"] = elevation
        self._emit("attack_started", attack_id, started_payload)
        return {"ok": True, "attack": self._attack_view(inst, defn), "revision": self.revision}

    def has_attack(self, attack_id):
        return isinstance(attack_id, str) and attack_id in self._attacks

    def list_attacks(self):
        out = []
        for aid in self._attack_order:
            if aid in self._attacks:
                inst = self._attacks[aid]
                out.append(self._attack_view(inst, self._defs[inst["def_id"]]))
        return out

    def get_attack_view(self, attack_id):
        if not isinstance(attack_id, str) or attack_id not in self._attacks:
            return None
        inst = self._attacks[attack_id]
        return self._attack_view(inst, self._defs[inst["def_id"]])

    def set_attack_active(self, attack_id, active):
        if not isinstance(attack_id, str) or attack_id not in self._attacks:
            return _fail("unknown_attack", field="attack_id")
        if not _is_bool(active):
            return _fail("invalid_argument", field="active")
        inst = self._attacks[attack_id]
        if inst["active"] == active:
            return {"ok": True, "changed": False, "attack_id": attack_id,
                    "active": active, "revision": self.revision}
        inst["active"] = active
        inst["revision"] += 1
        self.revision += 1
        return {"ok": True, "changed": True, "attack_id": attack_id,
                "active": active, "revision": self.revision}

    def set_attack_position(self, attack_id, payload):
        if not isinstance(attack_id, str) or attack_id not in self._attacks:
            return _fail("unknown_attack", field="attack_id")
        if not _is_dict(payload):
            return _fail("invalid_position", field="payload")
        if self.config["strict_unknown_fields"]:
            for k in payload.keys():
                if k not in POSITION_KEYS + ["direction_deg", "elevation_deg"]:
                    return _fail("invalid_position", field="payload." + str(k))
        x = payload.get("x")
        y = payload.get("y")
        z = payload.get("z", 0)
        if not _is_number(x):
            return _fail("invalid_position", field="x")
        if not _is_number(y):
            return _fail("invalid_position", field="y")
        if not _is_number(z):
            return _fail("invalid_position", field="z")
        new_dir = None
        if "direction_deg" in payload and payload["direction_deg"] is not None:
            if not _is_number(payload["direction_deg"]):
                return _fail("invalid_position", field="direction_deg")
            new_dir = _norm_deg(float(payload["direction_deg"]))
        new_elev = None
        if "elevation_deg" in payload and payload["elevation_deg"] is not None:
            if not _is_number(payload["elevation_deg"]) or payload["elevation_deg"] < -90 or payload["elevation_deg"] > 90:
                return _fail("invalid_position", field="elevation_deg")
            new_elev = float(payload["elevation_deg"])
        inst = self._attacks[attack_id]
        inst["position"] = {"x": float(x), "y": float(y), "z": float(z)}
        if new_dir is not None:
            inst["direction_deg"] = new_dir
        if new_elev is not None:
            inst["elevation_deg"] = new_elev
        inst["revision"] += 1
        self.revision += 1
        return {"ok": True, "attack_id": attack_id, "position": _pos_view(inst["position"]),
                "direction_deg": inst["direction_deg"], "revision": self.revision}

    def end_attack(self, attack_id, reason="manual"):
        if not isinstance(attack_id, str) or attack_id not in self._attacks:
            return _fail("unknown_attack", field="attack_id")
        if not isinstance(reason, str):
            return _fail("invalid_argument", field="reason")
        inst = self._attacks[attack_id]
        defn = self._defs[inst["def_id"]]
        self.revision += 1
        self.attacks_ended += 1
        self._emit("attack_ended", attack_id, {
            "attack_id": attack_id,
            "def_id": inst["def_id"],
            "source_id": inst["source"]["id"],
            "reason": reason,
            "stopped": False,
            "elapsed": inst["elapsed"],
            "traveled": inst["traveled"],
            "hit_targets_count": len(inst["unique_targets"]),
            "total_hits": inst["total_hits"],
        })
        self._remove_attack(attack_id)
        return {"ok": True, "attack_id": attack_id, "reason": reason,
                "stopped": False, "revision": self.revision, "def_id": defn["id"]}

    def end_attacks_by_source(self, source_id, reason="manual"):
        if not _is_nonempty_str(source_id):
            return _fail("invalid_argument", field="source_id")
        if not isinstance(reason, str):
            return _fail("invalid_argument", field="reason")
        ended = []
        for aid in list(self._attack_order):
            if aid in self._attacks and self._attacks[aid]["source"]["id"] == source_id:
                ended.append(aid)
        if ended:
            self.revision += 1
        for aid in ended:
            inst = self._attacks[aid]
            self._emit("attack_ended", aid, {
                "attack_id": aid,
                "def_id": inst["def_id"],
                "source_id": source_id,
                "reason": reason,
                "stopped": False,
                "elapsed": inst["elapsed"],
                "traveled": inst["traveled"],
                "hit_targets_count": len(inst["unique_targets"]),
                "total_hits": inst["total_hits"],
            })
            self.attacks_ended += 1
            self._remove_attack(aid)
        return {"ok": True, "source_id": source_id, "ended_count": len(ended),
                "attack_ids": ended, "revision": self.revision}

    # ------------------------------------------------------------ views / summary
    def _attack_view(self, inst, defn, alias=False):
        hit_table = {}
        for tid, rec in inst["hit_table"].items():
            rec_out = {"count": rec["count"], "last_elapsed": rec["last_elapsed"]}
            if alias:
                rec_out["lastElapsed"] = rec_out["last_elapsed"]
            hit_table[tid] = rec_out
        is3d = _is_shape_3d(defn["shape"]["type"])
        view = {
            "schema": VIEW_SCHEMA,
            "attack_id": inst["attack_id"],
            "def_id": inst["def_id"],
            "source": (_clone(inst["source"]) if is3d else
                       {"id": inst["source"]["id"], "team": inst["source"]["team"],
                        "x": inst["source"]["x"], "y": inst["source"]["y"]}),
            "position": _clone(inst["position"]) if is3d else _pos_view(inst["position"]),
            "direction_deg": inst["direction_deg"],
            "active": inst["active"],
            "shape": _clone(defn["shape"]),
            "offset": _clone(defn["offset"]),
            "motion": _clone(defn["motion"]),
            "elapsed": inst["elapsed"],
            "lifetime_seconds": inst["lifetime_seconds"],
            "max_distance": inst["max_distance"],
            "traveled": inst["traveled"],
            "hit_table": hit_table,
            "hit_targets": list(inst["unique_targets"]),
            "total_hits": inst["total_hits"],
            "payload": _clone(inst["payload"]),
            "tags": list(defn["tags"]),
            "revision": inst["revision"],
            "split_depth": inst["split_depth"],
        }
        if is3d:
            view["elevation_deg"] = inst["elevation_deg"]
        if alias:
            view["attackId"] = view["attack_id"]
            view["defId"] = view["def_id"]
            view["directionDeg"] = view["direction_deg"]
            view["lifetimeSeconds"] = view["lifetime_seconds"]
            view["maxDistance"] = view["max_distance"]
            view["hitTable"] = hit_table
            view["hitTargets"] = view["hit_targets"]
            view["totalHits"] = view["total_hits"]
            if "angle_deg" in view["shape"]:
                view["shape"]["angleDeg"] = view["shape"]["angle_deg"]
            if "elevation_deg" in view:
                view["elevationDeg"] = view["elevation_deg"]
        return view

    def get_summary(self):
        return {
            "schema": VIEW_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "attack_defs": len(self._defs),
            "attack_def_count": len(self._defs),
            "active_attacks": len(self._attacks),
            "attack_count": len(self._attacks),
            "attacks_started": self.attacks_started,
            "hits_total": self.hits_total,
            "attacks_stopped": self.attacks_stopped,
            "attacks_ended": self.attacks_ended,
            "split_children_spawned": self.split_children_spawned,
            "blocked_stops": self.blocked_stops,
            "reconciles_total": self.reconciles_total,
            "replay_frames_total": self.replay_frames_total,
            "total_events": self.total_events,
            "pending_events": len(self._events),
            "dropped_events": self.dropped_events,
            "revision": self.revision,
            "tick_calls": self.tick_calls,
            "failed_ticks": self.failed_ticks,
        }

    def get_view(self):
        return {
            "schema": VIEW_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self.revision,
            "attacks": self.list_attacks(),
            "summary": self.get_summary(),
        }

    # ------------------------------------------------------------ geometry eval
    def _shape_center(self, inst, defn):
        ox, oy = _rotate(defn["offset"]["x"], defn["offset"]["y"], inst["direction_deg"])
        oz = defn["offset"].get("z", 0.0)
        return (inst["position"]["x"] + ox, inst["position"]["y"] + oy,
                inst["position"].get("z", 0.0) + oz)

    def _faction_allows(self, defn, source, target):
        if defn["exclude_source"] and target["id"] == source["id"]:
            return False
        if not target["alive"]:
            return False
        faction = defn["faction"]
        st = source.get("team")
        tt = target.get("team")
        same = (st is not None and st != "" and tt is not None and tt != "" and st == tt)
        if faction == "opponents":
            return not same
        if faction == "allies":
            return same
        return True

    def _compute_hits(self, inst, defn, targets, elapsed, system_rev):
        """返回 (results, new_hit_table, new_unique, new_total, stop_reason)。"""
        center = self._shape_center(inst, defn)
        cx, cy, cz = center
        is3d = _is_shape_3d(defn["shape"]["type"])
        sim_table = {}
        for tid, rec in inst["hit_table"].items():
            sim_table[tid] = {"count": rec["count"], "last_elapsed": rec["last_elapsed"]}
        sim_unique = list(inst["unique_targets"])
        sim_total = inst["total_hits"]
        candidates = []
        max_hits = defn["max_hits_per_target"]
        rehit = defn["rehit_interval"]
        for target in targets:
            if not self._faction_allows(defn, inst["source"], target):
                continue
            tid = target["id"]
            if tid in sim_table:
                rec = sim_table[tid]
                if rec["count"] >= max_hits:
                    continue
                if max_hits > 1 and (elapsed - rec["last_elapsed"]) < rehit - EPS:
                    continue
            found = None
            if is3d:
                if target["implicit"]:
                    hb_pairs = [(0, {
                        "id": "default", "type": "sphere",
                        "radius": float(self.config["default_hurtbox_radius"]),
                        "cx": target["x"], "cy": target["y"], "cz": target["z"],
                    })]
                else:
                    hb_pairs = [(idx, hb) for idx, hb in enumerate(target["hurtboxes"])
                                if hb["type"] in ("sphere", "capsule3d")]
            else:
                if target["implicit"]:
                    hb_pairs = list(enumerate(target["hurtboxes"]))
                else:
                    hb_pairs = [(idx, hb) for idx, hb in enumerate(target["hurtboxes"])
                                if hb["type"] in ("circle", "rect")]
            for idx, hb in hb_pairs:
                if is3d:
                    hit = _intersect_shape_hurtbox_3d(
                        defn["shape"], center, inst["direction_deg"], inst["elevation_deg"], hb)
                    hx, hy, hz = hb["cx"], hb["cy"], hb["cz"]
                    dist = _dist3(cx, cy, cz, hx, hy, hz)
                    hp = {"x": hx, "y": hy, "z": hz}
                else:
                    hit = _intersect_shape_hurtbox(defn["shape"], (cx, cy), inst["direction_deg"], hb)
                    hx, hy = hb["cx"], hb["cy"]
                    dist = _dist(cx, cy, hx, hy)
                    hp = {"x": hx, "y": hy}
                if hit:
                    found = {
                        "target_id": tid,
                        "target_hurtbox_id": hb["id"],
                        "hurtbox_index": idx,
                        "distance": dist,
                        "hit_point": hp,
                    }
                    break
            if found is not None:
                candidates.append(found)
        candidates.sort(key=lambda c: (c["distance"], c["target_id"], c["hurtbox_index"]))
        results = []
        stop_reason = None
        for cand in candidates:
            tid = cand["target_id"]
            prev = sim_table.get(tid)
            count = 1 if prev is None else prev["count"] + 1
            repeat = count > 1
            sim_table[tid] = {"count": count, "last_elapsed": elapsed}
            if prev is None:
                sim_unique.append(tid)
            sim_total += 1
            result = {
                "attack_id": inst["attack_id"],
                "def_id": inst["def_id"],
                "source_id": inst["source"]["id"],
                "target_id": tid,
                "target_hurtbox_id": cand["target_hurtbox_id"],
                "hit_order": sim_total,
                "target_hit_count": count,
                "repeat": repeat,
                "hit_point": _clone(cand["hit_point"]),
                "distance": cand["distance"],
                "elapsed": elapsed,
                "tags": list(defn["tags"]),
                "payload": _clone(inst["payload"]),
                "revision": system_rev,
            }
            if is3d:
                result["dimension"] = "3d"
            results.append(result)
            if defn["stop_on_first_hit"]:
                stop_reason = "first_hit"
                break
            if defn["max_targets"] is not None and len(sim_unique) >= defn["max_targets"]:
                stop_reason = "max_targets"
                break
        return results, sim_table, sim_unique, sim_total, stop_reason

    # ------------------------------------------------------------ split
    def _spawn_split_children(self, parent_inst, defn, trigger):
        spl = defn["split"]
        if spl is None or parent_inst["split_done"] or spl["trigger"] != trigger:
            return []
        parent_inst["split_done"] = True
        if parent_inst["split_depth"] >= self.config["max_split_depth"]:
            return []
        if spl["spawn_at"] == "hit_point" and parent_inst["last_hit_point"] is not None:
            base = _clone(parent_inst["last_hit_point"])
        else:
            base = _clone(parent_inst["position"])
        bx = float(base.get("x", 0.0))
        by = float(base.get("y", 0.0))
        bz = float(base.get("z", 0.0))
        spawned = []
        for ch in spl["children"]:
            if len(self._attacks) >= self.config["max_attacks"]:
                break
            cdef = self._defs.get(ch["def_id"])
            if cdef is None:
                continue
            attack_id, commit_seq = self._peek_attack_id()
            self._next_attack_seq = commit_seq
            cdir = _norm_deg(parent_inst["direction_deg"] + ch["angle_offset_deg"])
            cpayload = _clone(parent_inst["payload"]) if spl["inherit_payload"] else _clone(cdef["payload"])
            cinst = {
                "attack_id": attack_id,
                "def_id": cdef["id"],
                "source": _clone(parent_inst["source"]),
                "position": {"x": bx, "y": by, "z": bz},
                "direction_deg": cdir,
                "elevation_deg": parent_inst["elevation_deg"],
                "active": True,
                "elapsed": 0.0,
                "traveled": 0.0,
                "hit_table": {},
                "unique_targets": [],
                "total_hits": 0,
                "payload": cpayload,
                "lifetime_seconds": cdef["lifetime_seconds"],
                "max_distance": cdef["max_distance"],
                "revision": 0,
                "split_depth": parent_inst["split_depth"] + 1,
                "split_done": False,
                "last_hit_point": None,
            }
            self._attacks[attack_id] = cinst
            self._attack_order.append(attack_id)
            self.attacks_started += 1
            self.split_children_spawned += 1
            spawned.append((attack_id, cinst, cdef))
        if not spawned:
            return []
        self._emit("attack_split", parent_inst["attack_id"], {
            "parent_attack_id": parent_inst["attack_id"],
            "trigger": trigger,
            "child_attack_ids": [x[0] for x in spawned],
            "child_def_ids": [x[2]["id"] for x in spawned],
            "position": _pos_view({"x": bx, "y": by, "z": bz}),
            "direction_deg": parent_inst["direction_deg"],
            "split_depth": parent_inst["split_depth"] + 1,
        })
        for aid, cinst, cdef in spawned:
            payload = {
                "attack_id": aid,
                "def_id": cdef["id"],
                "source_id": cinst["source"]["id"],
                "position": _pos_view(cinst["position"]),
                "direction_deg": cinst["direction_deg"],
                "active": cinst["active"],
                "shape_type": cdef["shape"]["type"],
            }
            if _is_shape_3d(cdef["shape"]["type"]):
                payload["elevation_deg"] = cinst["elevation_deg"]
            self._emit("attack_started", aid, payload)
        return [x[0] for x in spawned]

    # ------------------------------------------------------------ tick / query
    def tick(self, dt, targets=None, blockers=None):
        self.tick_calls += 1
        if not _is_number(dt) or dt < 0 or dt > 60:
            self.failed_ticks += 1
            return _fail("invalid_dt", field="dt")
        try:
            norm_targets = _norm_targets(targets, self.config["default_hurtbox_radius"])
        except AttackHitError as exc:
            self.failed_ticks += 1
            return _from_error(exc)
        try:
            norm_blockers = _norm_blockers(blockers)
        except AttackHitError as exc:
            self.failed_ticks += 1
            return _from_error(exc)
        if dt == 0:
            return []
        if not self._attacks:
            return []
        self.revision += 1
        system_rev = self.revision
        all_hits = []
        snapshot_order = [aid for aid in self._attack_order if aid in self._attacks]
        for aid in snapshot_order:
            if aid not in self._attacks:
                continue
            inst = self._attacks[aid]
            defn = self._defs[inst["def_id"]]
            inst["revision"] += 1
            inst["elapsed"] += float(dt)
            blocker_id = None
            if defn["motion"]["mode"] == "linear":
                step = defn["motion"]["speed"] * float(dt)
                if _is_shape_3d(defn["shape"]["type"]):
                    dx, dy, dz = _dir_3d(inst["direction_deg"], inst["elevation_deg"])
                    inst["position"]["x"] += step * dx
                    inst["position"]["y"] += step * dy
                    inst["position"]["z"] = inst["position"].get("z", 0.0) + step * dz
                else:
                    rad = _rad(inst["direction_deg"])
                    inst["position"]["x"] += step * math.cos(rad)
                    inst["position"]["y"] += step * math.sin(rad)
                inst["traveled"] += step
                if norm_blockers:
                    prev_center = self._shape_center(inst, defn)  # after move; recompute prev below
                    # prev center was needed before movement: reconstruct from elapsed - dt position
                    if _is_shape_3d(defn["shape"]["type"]):
                        pdx, pdy, pdz = _dir_3d(inst["direction_deg"], inst["elevation_deg"])
                        prev_pos = {"x": inst["position"]["x"] - step * pdx,
                                    "y": inst["position"]["y"] - step * pdy,
                                    "z": inst["position"].get("z", 0.0) - step * pdz}
                    else:
                        rad = _rad(inst["direction_deg"])
                        prev_pos = {"x": inst["position"]["x"] - step * math.cos(rad),
                                    "y": inst["position"]["y"] - step * math.sin(rad),
                                    "z": inst["position"].get("z", 0.0)}
                    ox, oy = _rotate(defn["offset"]["x"], defn["offset"]["y"], inst["direction_deg"])
                    oz = defn["offset"].get("z", 0.0)
                    prev_cx = prev_pos["x"] + ox
                    prev_cy = prev_pos["y"] + oy
                    prev_cz = prev_pos["z"] + oz
                    new_cx, new_cy, new_cz = self._shape_center(inst, defn)
                    bid, t = _first_blocker_contact(
                        prev_cx, prev_cy, new_cx, new_cy, norm_blockers, _blocker_pad(defn))
                    if bid is not None:
                        blocker_id = bid
                        cx = prev_cx + (new_cx - prev_cx) * t
                        cy = prev_cy + (new_cy - prev_cy) * t
                        cz = prev_cz + (new_cz - prev_cz) * t
                        inst["position"] = {"x": cx - ox, "y": cy - oy, "z": cz - oz}
                        inst["traveled"] = inst["traveled"] - step + step * t

            end_reason = None
            if inst["lifetime_seconds"] is not None and \
                    inst["elapsed"] >= inst["lifetime_seconds"] - EPS:
                end_reason = "lifetime"
            elif defn["motion"]["mode"] == "linear" and inst["max_distance"] is not None and \
                    inst["traveled"] >= inst["max_distance"] - EPS:
                end_reason = "max_distance"
            if end_reason is not None:
                self.attacks_ended += 1
                self._emit("attack_ended", aid, {
                    "attack_id": aid,
                    "def_id": inst["def_id"],
                    "source_id": inst["source"]["id"],
                    "reason": end_reason,
                    "stopped": False,
                    "elapsed": inst["elapsed"],
                    "traveled": inst["traveled"],
                    "hit_targets_count": len(inst["unique_targets"]),
                    "total_hits": inst["total_hits"],
                })
                self._remove_attack(aid)
                self._spawn_split_children(inst, defn, "on_end")
                continue

            if not inst["active"] and blocker_id is None:
                continue

            results = []
            stop_reason = None
            if inst["active"]:
                results, new_table, new_unique, new_total, stop_reason = \
                    self._compute_hits(inst, defn, norm_targets, inst["elapsed"], system_rev)
            if results:
                inst["hit_table"] = new_table
                inst["unique_targets"] = new_unique
                inst["total_hits"] = new_total
                inst["last_hit_point"] = _clone(results[-1]["hit_point"])
                self.hits_total += len(results)
                for res in results:
                    all_hits.append(res)
                    hit_payload = {
                        "attack_id": res["attack_id"],
                        "def_id": res["def_id"],
                        "source_id": res["source_id"],
                        "target_id": res["target_id"],
                        "target_hurtbox_id": res["target_hurtbox_id"],
                        "hit_order": res["hit_order"],
                        "target_hit_count": res["target_hit_count"],
                        "repeat": res["repeat"],
                        "hit_point": _clone(res["hit_point"]),
                        "distance": res["distance"],
                        "elapsed": res["elapsed"],
                        "tags": list(res["tags"]),
                        "payload": _clone(res["payload"]),
                    }
                    if res.get("dimension") == "3d":
                        hit_payload["dimension"] = "3d"
                    self._emit("attack_hit", aid, hit_payload)
                self._spawn_split_children(inst, defn, "on_hit")

            if blocker_id is not None:
                self.blocked_stops += 1
            if stop_reason is not None or blocker_id is not None:
                self.attacks_stopped += 1
                stopped_payload = {
                    "attack_id": aid,
                    "reason": stop_reason if stop_reason is not None else "blocked",
                    "hit_targets_count": len(inst["unique_targets"]),
                    "total_hits": inst["total_hits"],
                }
                if blocker_id is not None:
                    stopped_payload["blocker_id"] = blocker_id
                self._emit("attack_stopped", aid, stopped_payload)
                self.attacks_ended += 1
                if stop_reason is not None:
                    end_label = "stopped_on_hit" if stop_reason == "first_hit" else "stopped_on_max_targets"
                else:
                    end_label = "blocked"
                ended_payload = {
                    "attack_id": aid,
                    "def_id": inst["def_id"],
                    "source_id": inst["source"]["id"],
                    "reason": end_label,
                    "stopped": True,
                    "elapsed": inst["elapsed"],
                    "traveled": inst["traveled"],
                    "hit_targets_count": len(inst["unique_targets"]),
                    "total_hits": inst["total_hits"],
                }
                if blocker_id is not None:
                    ended_payload["blocker_id"] = blocker_id
                self._emit("attack_ended", aid, ended_payload)
                self._remove_attack(aid)
                if stop_reason is not None:
                    self._spawn_split_children(inst, defn, "on_stop")
        return _clone(all_hits)

    def query_hits(self, attack_id, targets=None):
        if not isinstance(attack_id, str) or attack_id not in self._attacks:
            return _fail("unknown_attack", field="attack_id")
        try:
            norm_targets = _norm_targets(targets, self.config["default_hurtbox_radius"])
        except AttackHitError as exc:
            return _from_error(exc)
        inst = self._attacks[attack_id]
        if not inst["active"]:
            return []
        defn = self._defs[inst["def_id"]]
        results, _t, _u, _n, _s = self._compute_hits(
            inst, defn, norm_targets, inst["elapsed"], self.revision)
        return _clone(results)

    # ------------------------------------------------------------ snapshot / prediction
    def _snapshot_counters(self):
        return {
            "tick_calls": self.tick_calls,
            "failed_ticks": self.failed_ticks,
            "total_events": self.total_events,
            "dropped_events": self.dropped_events,
            "attacks_started": self.attacks_started,
            "hits_total": self.hits_total,
            "attacks_stopped": self.attacks_stopped,
            "attacks_ended": self.attacks_ended,
            "split_children_spawned": self.split_children_spawned,
            "blocked_stops": self.blocked_stops,
            "reconciles_total": self.reconciles_total,
            "replay_frames_total": self.replay_frames_total,
        }

    def export_snapshot(self):
        return {
            "schema": SNAPSHOT_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self.revision,
            "config": _clone(self.config),
            "defs": [_clone(self._defs[k]) for k in self._def_order if k in self._defs],
            "def_order": list(self._def_order),
            "attacks": [_clone(self._attacks[k]) for k in self._attack_order if k in self._attacks],
            "attack_order": list(self._attack_order),
            "next_attack_seq": self._next_attack_seq,
            "counters": self._snapshot_counters(),
        }

    def _validate_snapshot(self, snap):
        def bad(field="snapshot"):
            raise AttackHitError("invalid_snapshot", field)
        if not _is_dict(snap):
            bad()
        if snap.get("schema") != SNAPSHOT_SCHEMA:
            bad("schema")
        if snap.get("module_id") != MODULE_ID:
            bad("module_id")
        if not isinstance(snap.get("version"), str):
            bad("version")
        rev = snap.get("revision")
        if not _is_int(rev) or rev < 0:
            bad("revision")
        try:
            cfg = _norm_config(snap.get("config"))
        except AttackHitError:
            bad("config")
        defs_list = snap.get("defs")
        def_order = snap.get("def_order")
        if not isinstance(defs_list, list) or not isinstance(def_order, list):
            bad("defs")
        if len(defs_list) > cfg["max_attack_defs"]:
            bad("defs")
        defs = {}
        def_norm_list = []
        for i, raw in enumerate(defs_list):
            try:
                dn = _norm_attack_def(raw, True)
            except AttackHitError:
                bad("defs[%d]" % i)
            if dn["id"] in defs:
                bad("defs[%d]" % i)
            defs[dn["id"]] = dn
            def_norm_list.append(dn)
        if len(def_order) != len(defs) or len(set(def_order)) != len(def_order):
            bad("def_order")
        for k in def_order:
            if not isinstance(k, str) or k not in defs:
                bad("def_order")
        attacks_list = snap.get("attacks")
        attack_order = snap.get("attack_order")
        if not isinstance(attacks_list, list) or not isinstance(attack_order, list):
            bad("attacks")
        if len(attacks_list) > cfg["max_attacks"]:
            bad("attacks")
        inst_keys = {
            "attack_id", "def_id", "source", "position", "direction_deg", "elevation_deg",
            "active", "elapsed", "traveled", "hit_table", "unique_targets", "total_hits",
            "payload", "lifetime_seconds", "max_distance", "revision", "split_depth",
            "split_done", "last_hit_point",
        }
        attacks = {}
        for i, raw in enumerate(attacks_list):
            f = "attacks[%d]" % i
            if not _is_dict(raw) or set(raw.keys()) != inst_keys:
                bad(f)
            aid = raw["attack_id"]
            if not _is_nonempty_str(aid) or aid in attacks:
                bad(f + ".attack_id")
            did = raw["def_id"]
            if not isinstance(did, str) or did not in defs:
                bad(f + ".def_id")
            src = raw["source"]
            if not _is_dict(src) or set(src.keys()) != {"id", "team", "x", "y", "z"}:
                bad(f + ".source")
            if not _is_nonempty_str(src["id"]):
                bad(f + ".source.id")
            if src["team"] is not None and not isinstance(src["team"], str):
                bad(f + ".source.team")
            if not all(_is_number(src[k]) for k in ("x", "y", "z")):
                bad(f + ".source")
            pos = raw["position"]
            if not _is_dict(pos) or set(pos.keys()) != {"x", "y", "z"}:
                bad(f + ".position")
            if not all(_is_number(pos[k]) for k in ("x", "y", "z")):
                bad(f + ".position")
            if not _is_number(raw["direction_deg"]):
                bad(f + ".direction_deg")
            if not _is_number(raw["elevation_deg"]) or raw["elevation_deg"] < -90 or raw["elevation_deg"] > 90:
                bad(f + ".elevation_deg")
            if not _is_bool(raw["active"]):
                bad(f + ".active")
            if not _is_number(raw["elapsed"]) or raw["elapsed"] < 0:
                bad(f + ".elapsed")
            if not _is_number(raw["traveled"]) or raw["traveled"] < 0:
                bad(f + ".traveled")
            ht = raw["hit_table"]
            if not _is_dict(ht):
                bad(f + ".hit_table")
            for tid, rec in ht.items():
                if not isinstance(tid, str) or not tid or not _is_dict(rec):
                    bad(f + ".hit_table")
                if set(rec.keys()) != {"count", "last_elapsed"}:
                    bad(f + ".hit_table")
                if not _is_int(rec["count"]) or rec["count"] < 1:
                    bad(f + ".hit_table")
                if not _is_number(rec["last_elapsed"]) or rec["last_elapsed"] < 0:
                    bad(f + ".hit_table")
            ut = raw["unique_targets"]
            if not isinstance(ut, list) or any(not isinstance(x, str) or not x for x in ut):
                bad(f + ".unique_targets")
            if len(set(ut)) != len(ut):
                bad(f + ".unique_targets")
            if not _is_int(raw["total_hits"]) or raw["total_hits"] < 0:
                bad(f + ".total_hits")
            if not _is_dict(raw["payload"]) or not _json_clone(raw["payload"], "invalid_snapshot", f + ".payload") == raw["payload"]:
                bad(f + ".payload")
            if raw["lifetime_seconds"] is not None:
                if not _is_number(raw["lifetime_seconds"]) or raw["lifetime_seconds"] <= 0:
                    bad(f + ".lifetime_seconds")
            if raw["max_distance"] is not None:
                if not _is_number(raw["max_distance"]) or raw["max_distance"] <= 0:
                    bad(f + ".max_distance")
                if defs[did]["motion"]["mode"] != "linear":
                    bad(f + ".max_distance")
            if not _is_int(raw["revision"]) or raw["revision"] < 0:
                bad(f + ".revision")
            if not _is_int(raw["split_depth"]) or raw["split_depth"] < 0:
                bad(f + ".split_depth")
            if not _is_bool(raw["split_done"]):
                bad(f + ".split_done")
            lhp = raw["last_hit_point"]
            if lhp is not None:
                if not _is_dict(lhp) or not set(lhp.keys()).issubset({"x", "y", "z"}) or "x" not in lhp or "y" not in lhp:
                    bad(f + ".last_hit_point")
                if not all(_is_number(v) for v in lhp.values()):
                    bad(f + ".last_hit_point")
            attacks[aid] = _clone(raw)
        if len(attack_order) != len(attacks) or len(set(attack_order)) != len(attack_order):
            bad("attack_order")
        for k in attack_order:
            if not isinstance(k, str) or k not in attacks:
                bad("attack_order")
        seq = snap.get("next_attack_seq")
        if not _is_int(seq) or seq < 1:
            bad("next_attack_seq")
        ctr = snap.get("counters")
        ctr_keys = set(self._snapshot_counters().keys())
        if not _is_dict(ctr) or set(ctr.keys()) != ctr_keys:
            bad("counters")
        for k in ctr_keys:
            if not _is_int(ctr[k]) or ctr[k] < 0:
                bad("counters")
        return {
            "config": cfg, "revision": rev,
            "defs": defs, "def_order": list(def_order),
            "attacks": attacks, "attack_order": list(attack_order),
            "next_attack_seq": seq, "counters": dict(ctr),
        }

    def _apply_snapshot_state(self, st):
        self.config = _clone(st["config"])
        self._defs = st["defs"]
        self._def_order = list(st["def_order"])
        self._attacks = st["attacks"]
        self._attack_order = list(st["attack_order"])
        self._next_attack_seq = st["next_attack_seq"]
        self._events = []
        self._event_seq = 0
        self.revision = st["revision"]
        for k, v in st["counters"].items():
            setattr(self, k, v)

    def import_snapshot(self, snapshot):
        try:
            st = self._validate_snapshot(snapshot)
        except AttackHitError as exc:
            return _fail("invalid_snapshot", field=exc.field)
        self._apply_snapshot_state(st)
        return {"ok": True, "revision": self.revision, "attack_defs": len(self._defs),
                "attacks": len(self._attacks)}

    def reconcile_prediction(self, server_snapshot, pending_frames, options=None):
        try:
            st = self._validate_snapshot(server_snapshot)
        except AttackHitError as exc:
            return _fail("invalid_snapshot", field=exc.field)
        collect_events = True
        if options is not None:
            if not _is_dict(options):
                return _fail("invalid_argument", field="options")
            for k in options.keys():
                if k != "collect_events":
                    return _fail("invalid_argument", field="options." + str(k))
            if "collect_events" in options:
                if not _is_bool(options["collect_events"]):
                    return _fail("invalid_argument", field="options.collect_events")
                collect_events = options["collect_events"]
        if not isinstance(pending_frames, list):
            return _fail("invalid_argument", field="pending_frames")
        default_radius = st["config"]["default_hurtbox_radius"]
        for i, fr in enumerate(pending_frames):
            f = "pending_frames[%d]" % i
            if not _is_dict(fr):
                return _fail("invalid_argument", field=f)
            for k in fr.keys():
                if k not in ("dt", "targets", "blockers"):
                    return _fail("invalid_argument", field=f + "." + str(k))
            dt = fr.get("dt")
            if not _is_number(dt) or dt < 0 or dt > 60:
                return _fail("invalid_dt", field=f + ".dt")
            try:
                _norm_targets(fr.get("targets"), default_radius)
            except AttackHitError as exc:
                return _fail(exc.code, field=f + ".targets" + ("." + exc.field.split(".")[-1] if exc.field else ""))
            try:
                _norm_blockers(fr.get("blockers"))
            except AttackHitError as exc:
                return _fail("invalid_blocker", field=f + ".blockers")
        server_rev = st["revision"]
        self._apply_snapshot_state(st)
        all_hits = []
        for fr in pending_frames:
            res = self.tick(fr.get("dt"), fr.get("targets"), fr.get("blockers"))
            if isinstance(res, dict):
                # 预校验通过后不应发生；兜底返回错误
                return res
            all_hits.extend(res)
        self.reconciles_total += 1
        self.replay_frames_total += len(pending_frames)
        replay_events = _clone(self._events) if collect_events else []
        return {
            "ok": True,
            "frames_replayed": len(pending_frames),
            "hits": _clone(all_hits),
            "replay_events": replay_events,
            "revision": self.revision,
            "server_revision": server_rev,
            "attacks": len(self._attacks),
        }

    # ------------------------------------------------------------ reset
    def reset_runtime(self):
        self._attacks = {}
        self._attack_order = []
        self._next_attack_seq = 1
        self._events = []
        self._event_seq = 0
        self.revision = 0
        self.tick_calls = 0
        self.failed_ticks = 0
        self.total_events = 0
        self.dropped_events = 0
        self.attacks_started = 0
        self.hits_total = 0
        self.attacks_stopped = 0
        self.attacks_ended = 0
        self.split_children_spawned = 0
        self.blocked_stops = 0
        self.reconciles_total = 0
        self.replay_frames_total = 0
        return {"ok": True, "revision": self.revision}

    def reset(self):
        self._defs = {}
        self._def_order = []
        return self.reset_runtime()


def create_attack_hit_system(config=None):
    return AttackHitSystem(config)


# ---------------------------------------------------------------------------
# demo（双核对拍）
# ---------------------------------------------------------------------------
def _hit_brief(h):
    return {
        "target_id": h["target_id"],
        "target_hurtbox_id": h["target_hurtbox_id"],
        "hit_order": h["hit_order"],
        "target_hit_count": h["target_hit_count"],
        "repeat": h["repeat"],
        "distance": h["distance"],
    }


def demo_run():
    sys = create_attack_hit_system()
    defs = create_default_attack_defs()
    for d in defs:
        sys.register_attack_def(d)
    targets = [
        {"id": "c1", "team": "enemy", "x": 34.0, "y": 0.0,
         "hurtboxes": [{"id": "body", "type": "circle", "radius": 12.0}]},
        {"id": "c2", "team": "enemy", "x": 34.0, "y": 30.0,
         "hurtboxes": [{"id": "body", "type": "circle", "radius": 12.0}]},
        {"id": "c3", "team": "enemy", "x": 72.0, "y": 0.0,
         "hurtboxes": [{"id": "body", "type": "rect", "width": 24.0, "height": 24.0}]},
        {"id": "ally", "team": "hero", "x": 34.0, "y": -30.0,
         "hurtboxes": [{"id": "body", "type": "circle", "radius": 12.0}]},
        {"id": "hero", "team": "hero", "x": 0.0, "y": 0.0},
    ]
    out = {"defs": [d["id"] for d in defs], "scenarios": {}}

    def scenario(name, def_id, init_extra, ticks):
        init = {"attack_id": name, "def_id": def_id,
                "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
                "direction_deg": 0.0}
        init.update(init_extra)
        st = sys.start_attack(init)
        hits = []
        for dt in ticks:
            res = sys.tick(dt, targets)
            if isinstance(res, dict):
                hits.append({"error": res.get("error")})
            else:
                hits.extend(_hit_brief(h) for h in res)
        evs = sys.drain_events()
        out["scenarios"][name] = {
            "started": st.get("ok", False),
            "hits": hits,
            "events": [e["type"] for e in evs],
        }
        if sys.has_attack(name):
            sys.end_attack(name, "demo_cleanup")
            sys.drain_events()

    scenario("sector", "melee_slash_sector", {"position": {"x": 0.0, "y": 0.0}}, [0.01])
    scenario("circle", "aoe_circle", {"position": {"x": 34.0, "y": 0.0}}, [0.01])
    scenario("rect", "aoe_rect", {"position": {"x": 34.0, "y": 0.0}}, [0.01])
    scenario("capsule", "melee_thrust_capsule", {"position": {"x": 0.0, "y": 0.0}}, [0.01])
    scenario("arrow", "arrow_linear", {"position": {"x": 0.0, "y": 0.0}}, [0.05])
    scenario("pierce", "piercing_bolt", {"position": {"x": 0.0, "y": 0.0}}, [0.05, 0.04, 0.03, 0.02])
    scenario("whirlwind", "whirlwind_multi", {"position": {"x": 0.0, "y": 0.0}}, [0.05] * 20)
    out["summary"] = {k: sys.get_summary()[k] for k in (
        "attack_defs", "active_attacks", "attacks_started", "hits_total",
        "attacks_stopped", "attacks_ended", "total_events", "dropped_events", "revision")}

    # ---- P1 场景（v0.2.0）：3D 球形 / 3D 胶囊 / 子母弹分裂 / 场景阻挡 / 预测补偿 ----
    p1sys = create_attack_hit_system()

    def p1reg(d):
        r = p1sys.register_attack_def(d)
        if not r.get("ok"):
            raise RuntimeError("p1 def register failed: %s" % d.get("id"))

    def p1cleanup(aid):
        if p1sys.has_attack(aid):
            p1sys.end_attack(aid, "demo_cleanup")
            p1sys.drain_events()

    p1 = {}
    # 1) 3D 球形 vs sphere / 2D 受击盒隔离 / 默认球
    p1reg({"id": "p1_sphere", "shape": {"type": "sphere", "radius": 8.0},
           "motion": {"mode": "static"}, "payload": {"damage": 1}})
    st = p1sys.start_attack({"attack_id": "p1_sph", "def_id": "p1_sphere",
                             "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
                             "position": {"x": 0.0, "y": 0.0, "z": 10.0}, "direction_deg": 0.0})
    t_3d = [
        {"id": "t3d_a", "team": "enemy", "x": 0.0, "y": 0.0, "z": 14.0,
         "hurtboxes": [{"id": "body", "type": "sphere", "radius": 5.0}]},
        {"id": "t3d_b", "team": "enemy", "x": 0.0, "y": 0.0, "z": 25.0,
         "hurtboxes": [{"id": "body", "type": "circle", "radius": 5.0}]},
        {"id": "t3d_c", "team": "enemy", "x": 0.0, "y": 0.0, "z": 0.0},
    ]
    hits = p1sys.tick(0.01, t_3d)
    evs = p1sys.drain_events()
    p1["3d_sphere"] = {"started": st.get("ok", False), "hits": [_hit_brief(h) for h in hits],
                       "hit_dimensions": [h.get("dimension") for h in hits],
                       "events": [e["type"] for e in evs]}
    p1cleanup("p1_sph")

    # 2) 3D 胶囊直线带俯仰角
    p1reg({"id": "p1_cap", "shape": {"type": "capsule3d", "length": 20.0, "radius": 5.0},
           "motion": {"mode": "linear", "speed": 10.0}, "lifetime_seconds": 5.0,
           "max_distance": 100.0, "payload": {"damage": 2}})
    st = p1sys.start_attack({"attack_id": "p1_caps", "def_id": "p1_cap",
                             "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
                             "position": {"x": 0.0, "y": 0.0, "z": 10.0},
                             "direction_deg": 0.0, "elevation_deg": -30.0})
    t_cap = [
        {"id": "cap_hit", "team": "enemy", "x": 10.0, "y": 0.0, "z": 7.0,
         "hurtboxes": [{"id": "body", "type": "sphere", "radius": 3.0}]},
        {"id": "cap_miss", "team": "enemy", "x": 10.0, "y": 0.0, "z": 30.0,
         "hurtboxes": [{"id": "body", "type": "sphere", "radius": 3.0}]},
    ]
    hits = p1sys.tick(1.0, t_cap)
    evs = p1sys.drain_events()
    p1["3d_capsule"] = {"started": st.get("ok", False), "hits": [_hit_brief(h) for h in hits],
                        "events": [e["type"] for e in evs]}
    p1cleanup("p1_caps")

    # 3) 子母弹分裂（on_hit，spawn_at=hit_point，inherit_payload）
    p1reg({"id": "split_child", "shape": {"type": "circle", "radius": 4.0},
           "motion": {"mode": "linear", "speed": 10.0}, "lifetime_seconds": 2.0,
           "max_distance": 40.0, "payload": {"damage": 1}})
    p1reg({"id": "split_parent", "shape": {"type": "circle", "radius": 15.0},
           "motion": {"mode": "static"}, "stop_on_first_hit": True,
           "payload": {"damage": 7},
           "split": {"trigger": "on_hit", "spawn_at": "hit_point", "inherit_payload": True,
                     "children": [{"def_id": "split_child", "angle_offset_deg": -20.0},
                                  {"def_id": "split_child", "angle_offset_deg": 20.0}]}})
    st = p1sys.start_attack({"attack_id": "p1_spl", "def_id": "split_parent",
                             "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
                             "position": {"x": 0.0, "y": 0.0}, "direction_deg": 0.0})
    t_spl = [{"id": "sp_t", "team": "enemy", "x": 20.0, "y": 0.0,
              "hurtboxes": [{"id": "body", "type": "circle", "radius": 5.0}]}]
    hits = []
    for dt in (0.01, 0.1):
        res = p1sys.tick(dt, t_spl)
        if isinstance(res, list):
            hits.extend(_hit_brief(h) for h in res)
    evs = p1sys.drain_events()
    p1["split"] = {"started": st.get("ok", False), "hits": hits,
                   "events": [e["type"] for e in evs],
                   "active_after": p1sys.get_summary()["active_attacks"]}
    p1sys.end_attacks_by_source("hero", "demo_cleanup")
    p1sys.drain_events()

    # 4) 场景阻挡（rect 墙，命中墙前目标并截停）
    p1reg({"id": "block_bolt", "shape": {"type": "circle", "radius": 3.0},
           "motion": {"mode": "linear", "speed": 20.0}, "lifetime_seconds": 5.0,
           "max_distance": 100.0, "payload": {"damage": 5}})
    st = p1sys.start_attack({"attack_id": "p1_blk", "def_id": "block_bolt",
                             "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
                             "position": {"x": 0.0, "y": 0.0}, "direction_deg": 0.0,
                             "payload": {"damage": 5}})
    t_blk = [
        {"id": "before_wall", "team": "enemy", "x": 11.0, "y": 0.0,
         "hurtboxes": [{"id": "body", "type": "circle", "radius": 4.0}]},
        {"id": "behind_wall", "team": "enemy", "x": 25.0, "y": 0.0,
         "hurtboxes": [{"id": "body", "type": "circle", "radius": 4.0}]},
    ]
    wall = [{"id": "wall", "type": "rect", "x": 15.0, "y": 0.0, "width": 4.0, "height": 60.0}]
    hits = p1sys.tick(1.0, t_blk, wall)
    evs = p1sys.drain_events()
    p1["blocked"] = {"started": st.get("ok", False), "hits": [_hit_brief(h) for h in hits],
                     "events": [e["type"] for e in evs]}
    p1cleanup("p1_blk")

    # 5) 服务端预测补偿（快照导出 + 回滚重放）
    arrow_def = [d for d in defs if d["id"] == "arrow_linear"][0]
    srv = create_attack_hit_system()
    pred = create_attack_hit_system()
    srv.register_attack_def(arrow_def)
    pred.register_attack_def(arrow_def)
    init_rec = {"attack_id": "rec_1", "def_id": "arrow_linear",
                "source": {"id": "hero", "x": 0.0, "y": 0.0, "team": "hero"},
                "position": {"x": 0.0, "y": 0.0}, "direction_deg": 0.0}
    pred.start_attack(init_rec)
    srv.start_attack(init_rec)
    srv.tick(0.05, [])
    snap = srv.export_snapshot()
    t_rec = [{"id": "rec_t", "team": "enemy", "x": 45.0, "y": 0.0,
              "hurtboxes": [{"id": "body", "type": "circle", "radius": 5.0}]}]
    rec = pred.reconcile_prediction(snap, [{"dt": 0.05, "targets": t_rec}], {"collect_events": True})
    p1["reconcile"] = {"ok": rec.get("ok", False), "frames_replayed": rec.get("frames_replayed"),
                       "hits": [_hit_brief(h) for h in rec.get("hits", [])],
                       "events": [e["type"] for e in rec.get("replay_events", [])],
                       "revision": rec.get("revision"), "server_revision": rec.get("server_revision"),
                       "attacks": rec.get("attacks")}
    p1sum = p1sys.get_summary()
    p1["summary"] = {k: p1sum[k] for k in (
        "attacks_started", "hits_total", "attacks_stopped", "attacks_ended",
        "split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total")}
    out["p1_scenarios"] = p1
    return out


def _main(argv):
    if "--demo" in argv:
        print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True))
        return 0
    print("GM022 攻击判定核心 v%s（%s / %s）" % (VERSION, MODULE_ID, MODULE_CODE))
    return 0


if __name__ == "__main__":
    sys.exit(_main(sys.argv[1:]))