# -*- coding: utf-8 -*-
"""GM020 怪物感知与行为（巡逻、警戒、主动被动、追击与脱战通用模板）v0.3.0
标准接口：enemy.behavior / enemy.behavior.view（IF-063 / IF-064）
P1：视锥视野 + 视线遮挡槽 + 仇恨表 + 群体呼叫 + 听觉潜行 + 搜索调查 +
    目标优先级槽 + 快照导入导出 + Boss 阶段切档案 + 巡逻路点事件 + 寻路槽。
Python 3 纯标准库核心；与 standard/web/gm020_enemy_behavior_core.js 双核同口径。
纯数据 2D 行为决策内核：零渲染 / 零寻路 / 零碰撞 / 零伤害 / 零动画 / 零真实时钟。
"""
from __future__ import annotations

import copy
import math

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:enemy-behavior"
MODULE_CODE = "GM020"
MODULE_NAME = "怪物感知与行为（巡逻、警戒、主动被动、追击与脱战通用模板）"
VERSION = "0.3.0"
PROVIDES = ["enemy.behavior", "enemy.behavior.view"]
REQUIRES = []
CONFIG_SCHEMA = "gameplug.enemy_behavior_config/1.0"
VIEW_SCHEMA = "gameplug.enemy_behavior_view/1.0"
SNAPSHOT_SCHEMA = "gameplug.enemy_behavior_snapshot/1.0"
STATES = ["idle", "alert", "patrol", "investigate", "search", "chase", "return", "dead"]
INITIATIVES = ["active", "passive"]
PATROL_MODES = ["none", "radius", "route"]
PATROL_LOOPS = ["pingpong", "loop"]
PERCEPTION_SHAPES = ["circle", "cone"]
TARGET_SELECTOR_MODES = ["nearest", "lowest_hp", "highest_threat", "tag_priority"]
EVENT_TYPES = [
    "state_changed", "alerted", "target_acquired", "target_lost",
    "provoked", "leash_exceeded", "return_started", "home_reached",
    "threat_changed", "call_for_help",
    "noise_heard", "search_started", "search_finished",
    "patrol_waypoint_reached", "profile_switched",
]
FAIL_REASONS = [
    "invalid_config", "invalid_profile", "duplicate_profile", "unknown_profile",
    "profile_limit_reached", "invalid_behavior", "behavior_exists", "unknown_behavior",
    "invalid_position", "invalid_target", "invalid_dt", "behavior_dead",
    "invalid_legacy_definition", "behavior_limit_reached",
    "invalid_facing", "invalid_los_provider", "invalid_threat",
    "invalid_selector", "invalid_snapshot", "invalid_phase_tag", "invalid_path_provider",
]
DEFAULT_CONFIG = {
    "schema": CONFIG_SCHEMA,
    "max_profiles": 64,
    "max_behaviors": 512,
    "max_events": 512,
    "arrive_epsilon": 2.0,
    "strict_unknown_fields": True,
}
CONFIG_KEYS = ["schema", "max_profiles", "max_behaviors", "max_events",
               "arrive_epsilon", "strict_unknown_fields"]
PROFILE_KEYS = ["id", "name", "initiative", "alert_radius", "chase_radius", "leash_radius",
                "attack_range", "alert_delay", "forget_delay", "provoke_on_damage",
                "team", "patrol", "perception", "threat_table", "social_aggro",
                "search", "target_selector", "phase_tag", "tags", "meta"]
PATROL_KEYS = ["mode", "radius", "route", "loop", "wait_seconds", "start_index"]
ROUTE_POINT_KEYS = ["x", "y", "wait_seconds"]
PERCEPTION_KEYS = ["shape", "fov_degrees", "requires_los", "hearing_radius"]
THREAT_TABLE_KEYS = ["enabled", "decay_per_second", "switch_ratio", "max_entries"]
SOCIAL_AGGRO_KEYS = ["enabled", "radius"]
SEARCH_KEYS = ["enabled", "duration"]
SELECTOR_KEYS = ["mode", "tag_order"]
SNAPSHOT_BEHAVIOR_KEYS = [
    "id", "profile_id", "home", "position", "facing", "state",
    "target_id", "alert_target_id", "last_known_position", "threat_table",
    "help_called_for", "alert_remaining", "lost_elapsed", "wait_remaining",
    "search_remaining", "patrol_index", "patrol_dir", "patrol_goal",
    "patrol_reached", "noticed_target_id", "heard_target_id", "phase_tag",
    "selector_override", "revision", "tick_count", "meta", "last_decision",
]
INIT_KEYS = ["id", "profile_id", "home", "position", "facing", "meta"]
POSITION_KEYS = ["x", "y"]
FACING_KEYS = ["x", "y"]
EPS = 1e-9


class EnemyBehaviorError(Exception):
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


def _fail(code, field=None, message=None, **extra):
    out = {"ok": False, "error": code}
    if field is not None:
        out["field"] = field
    if message is not None:
        out["message"] = message
    for k, v in extra.items():
        if v is not None:
            out[k] = v
    return out


def _clone(v):
    if isinstance(v, dict):
        return {k: _clone(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_clone(x) for x in v]
    return v


def _is_dict(v):
    return isinstance(v, dict)


def _is_bool(v):
    return isinstance(v, bool)


def _is_num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _is_int(v):
    return _is_num(v) and isinstance(v, int)


def _is_str(v):
    return isinstance(v, str) and len(v.strip()) > 0


def _r6(v):
    if v is None:
        return None
    x = math.floor(float(v) * 1000000.0 + 0.5) / 1000000.0
    if x == 0:
        x = 0.0
    return x


def _dist(a, b):
    return math.hypot(float(a["x"]) - float(b["x"]), float(a["y"]) - float(b["y"]))


def _norm_target(raw, idx=None):
    if not _is_dict(raw):
        return None, _fail("invalid_target", "targets", "target must be object")
    tid = raw.get("id")
    if not _is_str(tid):
        return None, _fail("invalid_target", "target.id", "id must be non-empty string")
    x, y = raw.get("x"), raw.get("y")
    if not _is_num(x) or not _is_num(y):
        return None, _fail("invalid_target", "target.x/y", "x and y must be finite numbers")
    alive = raw.get("alive", True)
    if not _is_bool(alive):
        return None, _fail("invalid_target", "target.alive", "alive must be boolean")
    team = raw.get("team")
    if team is not None and not isinstance(team, str):
        return None, _fail("invalid_target", "target.team", "team must be string or null")
    if isinstance(team, str) and team == "":
        team = None
    meta = raw.get("meta", {})
    if meta is None:
        meta = {}
    if not _is_dict(meta):
        return None, _fail("invalid_target", "target.meta", "meta must be object")
    stealth = raw.get("stealth", 0.0)
    if not _is_num(stealth) or stealth < 0:
        return None, _fail("invalid_target", "target.stealth", "stealth must be finite number >= 0")
    noise_level = raw.get("noise_level", 0.0)
    if not _is_num(noise_level) or noise_level < 0:
        return None, _fail("invalid_target", "target.noise_level", "noise_level must be finite number >= 0")
    tags = raw.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        return None, _fail("invalid_target", "target.tags", "tags must be array of strings")
    priority = raw.get("priority", 0.0)
    if not _is_num(priority):
        return None, _fail("invalid_target", "target.priority", "priority must be finite number")
    hp = raw.get("hp")
    if hp is not None and (not _is_num(hp) or hp < 0):
        return None, _fail("invalid_target", "target.hp", "hp must be finite number >= 0 or null")
    return {"id": tid, "x": float(x), "y": float(y), "alive": alive,
            "team": team, "meta": _clone(meta),
            "stealth": float(stealth), "noise_level": float(noise_level),
            "tags": list(tags), "priority": float(priority),
            "hp": None if hp is None else float(hp)}, None


def _normalize_targets(targets):
    if targets is None:
        return [], None
    if not isinstance(targets, list):
        return None, _fail("invalid_target", "targets", "targets must be array")
    out = []
    seen = set()
    for i, raw in enumerate(targets):
        t, err = _norm_target(raw, i)
        if err:
            return None, err
        if t["id"] in seen:
            return None, _fail("invalid_target", "targets[%d].id" % i, "duplicate target id")
        seen.add(t["id"])
        out.append(t)
    return out, None


def _validate_position(raw, field="position"):
    if not _is_dict(raw):
        return None, _fail("invalid_position", field, "position must be object")
    extra = [k for k in raw.keys() if k not in POSITION_KEYS]
    if extra:
        return None, _fail("invalid_position", field + "." + extra[0], "unknown field")
    x, y = raw.get("x"), raw.get("y")
    if not _is_num(x) or not _is_num(y):
        return None, _fail("invalid_position", field, "x and y must be finite numbers")
    return {"x": float(x), "y": float(y)}, None


def _normalize_facing(raw, field="facing"):
    if not _is_dict(raw):
        return None, _fail("invalid_facing", field, "facing must be object with x/y")
    extra = [k for k in raw.keys() if k not in FACING_KEYS]
    if extra:
        return None, _fail("invalid_facing", field + "." + extra[0], "unknown field")
    x, y = raw.get("x"), raw.get("y")
    if not _is_num(x) or not _is_num(y):
        return None, _fail("invalid_facing", field, "x and y must be finite numbers")
    ln = math.hypot(float(x), float(y))
    if ln <= EPS:
        return None, _fail("invalid_facing", field, "facing vector must be non-zero")
    return {"x": float(x) / ln, "y": float(y) / ln}, None


def _validate_config(raw):
    if raw is None:
        return _clone(DEFAULT_CONFIG), None
    if not _is_dict(raw):
        return None, _fail("invalid_config", "config", "config must be object")
    strict = raw.get("strict_unknown_fields", DEFAULT_CONFIG["strict_unknown_fields"])
    if not _is_bool(strict):
        raise EnemyBehaviorError("invalid_config", "strict_unknown_fields", "must be boolean")
    if strict:
        for k in raw.keys():
            if k not in CONFIG_KEYS:
                return None, _fail("invalid_config", k, "unknown config field")
    cfg = _clone(DEFAULT_CONFIG)
    if "schema" in raw:
        if raw["schema"] != CONFIG_SCHEMA:
            return None, _fail("invalid_config", "schema", "must be " + CONFIG_SCHEMA)
        cfg["schema"] = CONFIG_SCHEMA
    for key in ("max_profiles", "max_behaviors", "max_events"):
        if key in raw:
            v = raw[key]
            if not _is_int(v) or v <= 0:
                return None, _fail("invalid_config", key, "must be positive integer")
            cfg[key] = int(v)
    if "arrive_epsilon" in raw:
        v = raw["arrive_epsilon"]
        if not _is_num(v) or v <= 0:
            return None, _fail("invalid_config", "arrive_epsilon", "must be positive number")
        cfg["arrive_epsilon"] = float(v)
    cfg["strict_unknown_fields"] = strict
    return cfg, None


def _normalize_selector(raw, field="target_selector", code="invalid_profile"):
    if isinstance(raw, str):
        raw = {"mode": raw}
    if not _is_dict(raw):
        return None, _fail(code, field, "selector must be mode string or object")
    for k in raw.keys():
        if k not in SELECTOR_KEYS:
            return None, _fail(code, field + "." + k, "unknown selector field")
    mode = raw.get("mode")
    if mode not in TARGET_SELECTOR_MODES:
        return None, _fail(code, field + ".mode", "must be nearest/lowest_hp/highest_threat/tag_priority")
    tag_raw = raw.get("tag_order", [])
    if not isinstance(tag_raw, list) or any(not isinstance(t, str) or not t.strip() for t in tag_raw):
        return None, _fail(code, field + ".tag_order", "must be array of non-empty strings")
    if mode == "tag_priority" and len(tag_raw) == 0:
        return None, _fail(code, field + ".tag_order", "tag_priority requires non-empty tag_order")
    return {"mode": mode, "tag_order": list(tag_raw)}, None


def _normalize_profile(raw, strict=True):
    if not _is_dict(raw):
        return None, _fail("invalid_profile", "profile", "profile must be object")
    if strict:
        for k in raw.keys():
            if k not in PROFILE_KEYS:
                return None, _fail("invalid_profile", k, "unknown profile field")
    pid = raw.get("id")
    if not _is_str(pid):
        return None, _fail("invalid_profile", "id", "id must be non-empty string")
    name = raw.get("name", "")
    if not isinstance(name, str):
        return None, _fail("invalid_profile", "name", "name must be string")
    initiative = raw.get("initiative", "active")
    if initiative not in INITIATIVES:
        return None, _fail("invalid_profile", "initiative", "must be active or passive")
    ar = raw.get("alert_radius")
    if not _is_num(ar) or ar <= 0:
        return None, _fail("invalid_profile", "alert_radius", "must be finite number > 0")
    alert_radius = float(ar)
    if "chase_radius" in raw and raw["chase_radius"] is not None:
        cr = raw["chase_radius"]
        if not _is_num(cr):
            return None, _fail("invalid_profile", "chase_radius", "must be finite number")
        if cr < alert_radius - EPS:
            return None, _fail("invalid_profile", "chase_radius", "must be >= alert_radius")
        chase_radius = float(cr)
    else:
        chase_radius = float(alert_radius * 1.5)
    if "leash_radius" in raw and raw["leash_radius"] is not None:
        lr = raw["leash_radius"]
        if not _is_num(lr):
            return None, _fail("invalid_profile", "leash_radius", "must be finite number")
        if lr < alert_radius - EPS:
            return None, _fail("invalid_profile", "leash_radius", "must be >= alert_radius")
        leash_radius = float(lr)
    else:
        leash_radius = None
    if "attack_range" in raw and raw["attack_range"] is not None:
        at = raw["attack_range"]
        if not _is_num(at) or at <= 0:
            return None, _fail("invalid_profile", "attack_range", "must be finite number > 0")
        attack_range = float(at)
    else:
        attack_range = None
    ad = raw.get("alert_delay", 0.0)
    if not _is_num(ad) or ad < 0:
        return None, _fail("invalid_profile", "alert_delay", "must be finite number >= 0")
    fd = raw.get("forget_delay", 0.0)
    if not _is_num(fd) or fd < 0:
        return None, _fail("invalid_profile", "forget_delay", "must be finite number >= 0")
    provoke = raw.get("provoke_on_damage", True)
    if not _is_bool(provoke):
        return None, _fail("invalid_profile", "provoke_on_damage", "must be boolean")
    team = raw.get("team")
    if team is not None and not isinstance(team, str):
        return None, _fail("invalid_profile", "team", "must be string or null")
    if isinstance(team, str) and team == "":
        team = None
    tags = raw.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        return None, _fail("invalid_profile", "tags", "must be array of strings")
    meta = raw.get("meta", {})
    if meta is None:
        meta = {}
    if not _is_dict(meta):
        return None, _fail("invalid_profile", "meta", "must be object")

    patrol_raw = raw.get("patrol")
    if patrol_raw is None:
        patrol_raw = {"mode": "none"}
    if not _is_dict(patrol_raw):
        return None, _fail("invalid_profile", "patrol", "must be object")
    if strict:
        for k in patrol_raw.keys():
            if k not in PATROL_KEYS:
                return None, _fail("invalid_profile", "patrol." + k, "unknown patrol field")
    mode = patrol_raw.get("mode", "none")
    if mode not in PATROL_MODES:
        return None, _fail("invalid_profile", "patrol.mode", "must be none/radius/route")
    loop = patrol_raw.get("loop", "pingpong")
    if loop not in PATROL_LOOPS:
        return None, _fail("invalid_profile", "patrol.loop", "must be pingpong or loop")
    ws = patrol_raw.get("wait_seconds", 0.0)
    if not _is_num(ws) or ws < 0:
        return None, _fail("invalid_profile", "patrol.wait_seconds", "must be finite >= 0")
    wait_seconds = float(ws)
    radius_raw = patrol_raw.get("radius", 0.0)
    if not _is_num(radius_raw):
        return None, _fail("invalid_profile", "patrol.radius", "must be finite number")
    radius = float(radius_raw)
    route_raw = patrol_raw.get("route", [])
    if not isinstance(route_raw, list):
        return None, _fail("invalid_profile", "patrol.route", "must be array")
    start_raw = patrol_raw.get("start_index", 0)
    if not _is_int(start_raw) or start_raw < 0:
        return None, _fail("invalid_profile", "patrol.start_index", "must be integer >= 0")
    start_index = int(start_raw)

    if mode == "radius":
        if radius <= 0:
            return None, _fail("invalid_profile", "patrol.radius", "radius mode requires radius > 0")
    else:
        if abs(radius) > EPS:
            return None, _fail("invalid_profile", "patrol.radius", "non-radius mode requires radius = 0")
        radius = 0.0
    if mode == "route":
        if len(route_raw) == 0:
            return None, _fail("invalid_profile", "patrol.route", "route mode requires non-empty route")
        if len(route_raw) > 256:
            return None, _fail("invalid_profile", "patrol.route", "route has more than 256 points")
    else:
        if len(route_raw) != 0:
            return None, _fail("invalid_profile", "patrol.route", "non-route mode requires empty route")
    route = []
    if mode == "route":
        for i, pt in enumerate(route_raw):
            if not _is_dict(pt):
                return None, _fail("invalid_profile", "patrol.route[%d]" % i, "point must be object")
            if strict:
                for k in pt.keys():
                    if k not in ROUTE_POINT_KEYS:
                        return None, _fail("invalid_profile", "patrol.route[%d].%s" % (i, k), "unknown field")
            px, py = pt.get("x"), pt.get("y")
            if not _is_num(px) or not _is_num(py):
                return None, _fail("invalid_profile", "patrol.route[%d]" % i, "x/y must be finite numbers")
            pw = pt.get("wait_seconds", wait_seconds)
            if not _is_num(pw) or pw < 0:
                return None, _fail("invalid_profile", "patrol.route[%d].wait_seconds" % i, "must be finite >= 0")
            route.append({"x": float(px), "y": float(py), "wait_seconds": float(pw)})
    if mode == "route":
        if start_index >= len(route):
            return None, _fail("invalid_profile", "patrol.start_index", "out of range")
    else:
        if start_index != 0:
            return None, _fail("invalid_profile", "patrol.start_index", "non-route mode requires start_index = 0")

    # ---- P1 视锥视野 / 视线遮挡开关
    perc_raw = raw.get("perception")
    if perc_raw is None:
        perc_raw = {}
    if not _is_dict(perc_raw):
        return None, _fail("invalid_profile", "perception", "perception must be object")
    if strict:
        for k in perc_raw.keys():
            if k not in PERCEPTION_KEYS:
                return None, _fail("invalid_profile", "perception." + k, "unknown perception field")
    shape = perc_raw.get("shape", "circle")
    if shape not in PERCEPTION_SHAPES:
        return None, _fail("invalid_profile", "perception.shape", "must be circle or cone")
    fov_raw = perc_raw.get("fov_degrees", 360.0 if shape == "circle" else 120.0)
    if not _is_num(fov_raw) or fov_raw <= 0 or fov_raw > 360:
        return None, _fail("invalid_profile", "perception.fov_degrees", "must be finite number in (0, 360]")
    fov_degrees = 360.0 if shape == "circle" else float(fov_raw)
    los_raw = perc_raw.get("requires_los", False)
    if not _is_bool(los_raw):
        return None, _fail("invalid_profile", "perception.requires_los", "must be boolean")
    hr_raw = perc_raw.get("hearing_radius", 0.0)
    if not _is_num(hr_raw) or hr_raw < 0:
        return None, _fail("invalid_profile", "perception.hearing_radius", "must be finite number >= 0")
    perception = {"shape": shape, "fov_degrees": fov_degrees, "requires_los": los_raw,
                  "hearing_radius": float(hr_raw)}

    # ---- P1 仇恨表
    tt_raw = raw.get("threat_table")
    if tt_raw is None:
        tt_raw = {}
    if not _is_dict(tt_raw):
        return None, _fail("invalid_profile", "threat_table", "threat_table must be object")
    if strict:
        for k in tt_raw.keys():
            if k not in THREAT_TABLE_KEYS:
                return None, _fail("invalid_profile", "threat_table." + k, "unknown threat_table field")
    tt_enabled = tt_raw.get("enabled", False)
    if not _is_bool(tt_enabled):
        return None, _fail("invalid_profile", "threat_table.enabled", "must be boolean")
    tt_decay = tt_raw.get("decay_per_second", 0.0)
    if not _is_num(tt_decay) or tt_decay < 0:
        return None, _fail("invalid_profile", "threat_table.decay_per_second", "must be finite number >= 0")
    tt_ratio = tt_raw.get("switch_ratio", 1.2)
    if not _is_num(tt_ratio) or tt_ratio < 1.0:
        return None, _fail("invalid_profile", "threat_table.switch_ratio", "must be finite number >= 1.0")
    tt_max = tt_raw.get("max_entries", 16)
    if not _is_int(tt_max) or tt_max < 1 or tt_max > 256:
        return None, _fail("invalid_profile", "threat_table.max_entries", "must be integer in [1, 256]")
    threat_table = {"enabled": tt_enabled, "decay_per_second": float(tt_decay),
                    "switch_ratio": float(tt_ratio), "max_entries": int(tt_max)}

    # ---- P1 群体呼叫
    sa_raw = raw.get("social_aggro")
    if sa_raw is None:
        sa_raw = {}
    if not _is_dict(sa_raw):
        return None, _fail("invalid_profile", "social_aggro", "social_aggro must be object")
    if strict:
        for k in sa_raw.keys():
            if k not in SOCIAL_AGGRO_KEYS:
                return None, _fail("invalid_profile", "social_aggro." + k, "unknown social_aggro field")
    sa_enabled = sa_raw.get("enabled", False)
    if not _is_bool(sa_enabled):
        return None, _fail("invalid_profile", "social_aggro.enabled", "must be boolean")
    sa_radius = sa_raw.get("radius", 0.0)
    if not _is_num(sa_radius) or sa_radius < 0:
        return None, _fail("invalid_profile", "social_aggro.radius", "must be finite number >= 0")
    if sa_enabled and sa_radius <= EPS:
        return None, _fail("invalid_profile", "social_aggro.radius", "enabled social_aggro requires radius > 0")
    social_aggro = {"enabled": sa_enabled, "radius": float(sa_radius)}

    # ---- P1 搜索调查 / 目标优先级槽 / Boss 阶段标签
    sr_raw = raw.get("search")
    if sr_raw is None:
        sr_raw = {}
    if not _is_dict(sr_raw):
        return None, _fail("invalid_profile", "search", "search must be object")
    if strict:
        for k in sr_raw.keys():
            if k not in SEARCH_KEYS:
                return None, _fail("invalid_profile", "search." + k, "unknown search field")
    sr_enabled = sr_raw.get("enabled", False)
    if not _is_bool(sr_enabled):
        return None, _fail("invalid_profile", "search.enabled", "must be boolean")
    sr_duration = sr_raw.get("duration", 2.0)
    if not _is_num(sr_duration) or sr_duration < 0:
        return None, _fail("invalid_profile", "search.duration", "must be finite number >= 0")
    search_cfg = {"enabled": sr_enabled, "duration": float(sr_duration)}

    sel_raw = raw.get("target_selector")
    if sel_raw is None:
        sel_raw = {"mode": "nearest"}
    selector, sel_err = _normalize_selector(sel_raw, "target_selector", "invalid_profile")
    if sel_err:
        return None, sel_err

    phase_tag = raw.get("phase_tag")
    if phase_tag is not None and not _is_str(phase_tag):
        return None, _fail("invalid_profile", "phase_tag", "phase_tag must be non-empty string or null")

    profile = {
        "id": pid, "name": name, "initiative": initiative,
        "alert_radius": alert_radius, "chase_radius": chase_radius,
        "leash_radius": leash_radius, "attack_range": attack_range,
        "alert_delay": float(ad), "forget_delay": float(fd),
        "provoke_on_damage": provoke, "team": team,
        "patrol": {
            "mode": mode, "radius": radius, "route": route, "loop": loop,
            "wait_seconds": wait_seconds, "start_index": start_index,
        },
        "perception": perception, "threat_table": threat_table,
        "social_aggro": social_aggro,
        "search": search_cfg, "target_selector": selector, "phase_tag": phase_tag,
        "tags": list(tags), "meta": _clone(meta),
    }
    # 防止构造出无效档案（例如 preset 写错）
    check_cfg = dict(DEFAULT_CONFIG)
    check_cfg["strict_unknown_fields"] = strict
    # _normalize_profile 的校验逻辑已覆盖，无需二次注册
    return profile, None


def _normalize_init(raw, strict=True):
    if not _is_dict(raw):
        return None, _fail("invalid_behavior", "init", "init must be object")
    if strict:
        for k in raw.keys():
            if k not in INIT_KEYS:
                return None, _fail("invalid_behavior", k, "unknown init field")
    bid = raw.get("id")
    if not _is_str(bid):
        return None, _fail("invalid_behavior", "id", "id must be non-empty string")
    pid = raw.get("profile_id")
    if not _is_str(pid):
        return None, _fail("invalid_behavior", "profile_id", "profile_id must be non-empty string")
    if "home" not in raw:
        return None, _fail("invalid_behavior", "home", "home is required")
    home, err = _validate_position(raw.get("home"), "home")
    if err:
        return None, err
    pos_raw = raw.get("position")
    if pos_raw is None:
        position = _clone(home)
    else:
        position, err = _validate_position(pos_raw, "position")
        if err:
            return None, err
    facing_raw = raw.get("facing")
    if facing_raw is None:
        facing = {"x": 1.0, "y": 0.0}
    else:
        facing, err = _normalize_facing(facing_raw, "facing")
        if err:
            return None, err
    meta = raw.get("meta", {})
    if meta is None:
        meta = {}
    if not _is_dict(meta):
        return None, _fail("invalid_behavior", "meta", "meta must be object")
    return {"id": bid, "profile_id": pid, "home": home,
            "position": position, "facing": facing, "meta": _clone(meta)}, None


def _initial_patrol(profile, home):
    pat = profile["patrol"]
    if pat["mode"] == "none":
        return {"index": 0, "dir": 1, "goal": None}
    if pat["mode"] == "radius":
        return {"index": 0, "dir": 1,
                "goal": {"x": home["x"] + pat["radius"], "y": home["y"]}}
    idx = pat["start_index"]
    pt = pat["route"][idx]
    return {"index": idx, "dir": 1, "goal": {"x": pt["x"], "y": pt["y"]}}


def _resumed_base(profile):
    return "patrol" if profile["patrol"]["mode"] != "none" else "idle"


class EnemyBehaviorSystem:
    def __init__(self, config=None):
        cfg, err = _validate_config(config)
        if err:
            raise EnemyBehaviorError(err["error"], err.get("field"), err.get("message"))
        self.config = cfg
        self._profiles = {}
        self._behaviors = {}
        self._events = []
        self._los_provider = None
        self._path_provider = None
        self.revision = 0
        self.events_total = 0
        self.dropped_events = 0
        self.tick_calls = 0
        self.failed_ticks = 0

    # ------------------------------------------------------------ profiles
    def register_profile(self, raw):
        profile, err = _normalize_profile(raw, self.config["strict_unknown_fields"])
        if err:
            return err
        if profile["id"] in self._profiles:
            return _fail("duplicate_profile", "id", "profile already exists")
        if len(self._profiles) >= self.config["max_profiles"]:
            return _fail("profile_limit_reached", "profiles", "profile limit reached")
        self._profiles[profile["id"]] = profile
        self.revision += 1
        return {"ok": True, "profile": _clone(profile)}

    def get_profile(self, profile_id):
        p = self._profiles.get(profile_id)
        return _clone(p) if p is not None else None

    def list_profiles(self):
        return [_clone(p) for p in self._profiles.values()]

    def has_profile(self, profile_id):
        return profile_id in self._profiles

    # ------------------------------------------------------------ behaviors
    def create_behavior(self, raw):
        init, err = _normalize_init(raw, self.config["strict_unknown_fields"])
        if err:
            return err
        if init["profile_id"] not in self._profiles:
            return _fail("unknown_profile", "profile_id", "profile not registered")
        if init["id"] in self._behaviors:
            return _fail("behavior_exists", "id", "behavior already exists")
        if len(self._behaviors) >= self.config["max_behaviors"]:
            return _fail("behavior_limit_reached", "behaviors", "behavior limit reached")
        profile = self._profiles[init["profile_id"]]
        pp = _initial_patrol(profile, init["home"])
        state = _resumed_base(profile)
        beh = {
            "id": init["id"], "profile_id": init["profile_id"],
            "home": _clone(init["home"]), "position": _clone(init["position"]),
            "facing": _clone(init["facing"]),
            "state": state, "target_id": None, "alert_target_id": None,
            "last_known_position": None, "threat_table": {}, "help_called_for": None,
            "alert_remaining": 0.0, "lost_elapsed": 0.0, "wait_remaining": 0.0,
            "search_remaining": 0.0,
            "patrol_index": pp["index"], "patrol_dir": pp["dir"],
            "patrol_goal": _clone(pp["goal"]), "patrol_reached": False,
            "noticed_target_id": None, "heard_target_id": None,
            "phase_tag": None, "selector_override": None,
            "revision": 0, "tick_count": 0, "meta": _clone(init["meta"]),
            "last_decision": None,
        }
        if state == "patrol":
            beh["last_decision"] = self._decision(
                beh, profile, "patrol", None, None, _clone(beh["patrol_goal"]),
                False, "patrol", "patrol_move", None)
        else:
            beh["last_decision"] = self._decision(
                beh, profile, "idle", None, None, None, False, None, "idle", None)
        self._behaviors[beh["id"]] = beh
        self.revision += 1
        return {"ok": True, "id": beh["id"], "view": self._view(beh, profile)}

    def remove_behavior(self, behavior_id):
        if behavior_id not in self._behaviors:
            return _fail("unknown_behavior", "id", "unknown behavior")
        del self._behaviors[behavior_id]
        self.revision += 1
        return {"ok": True, "id": behavior_id, "removed": True}

    def has_behavior(self, behavior_id):
        return behavior_id in self._behaviors

    def get_behavior(self, behavior_id):
        b = self._behaviors.get(behavior_id)
        if b is None:
            return None
        p = self._profiles[b["profile_id"]]
        return self._view(b, p)

    def list_behaviors(self):
        out = []
        for b in self._behaviors.values():
            p = self._profiles[b["profile_id"]]
            out.append(self._view(b, p))
        return out

    # ------------------------------------------------------------ internal helpers
    def _compute_path(self, beh, move_goal):
        if self._path_provider is None or move_goal is None:
            return None
        try:
            pts = self._path_provider(_clone(beh["position"]), _clone(move_goal))
        except Exception:
            return []
        if not isinstance(pts, list):
            return []
        out = []
        for pt in pts[:512]:
            if not _is_dict(pt):
                continue
            px, py = pt.get("x"), pt.get("y")
            if _is_num(px) and _is_num(py):
                out.append({"x": float(px), "y": float(py)})
        return out

    def _decision(self, beh, profile, mode, target_id, alert_target_id, move_goal,
                  in_attack_range, speed_kind, reason, distance_to_target):
        return {
            "id": beh["id"], "profile_id": beh["profile_id"], "mode": mode,
            "target_id": target_id, "alert_target_id": alert_target_id,
            "move_goal": _clone(move_goal),
            "path": self._compute_path(beh, move_goal),
            "in_attack_range": bool(in_attack_range),
            "speed_kind": speed_kind, "reason": reason,
            "distance_to_target": _r6(distance_to_target),
            "distance_from_home": _r6(_dist(beh["position"], beh["home"])),
            "revision": beh["revision"], "tick_count": beh["tick_count"],
        }

    def _view(self, beh, profile):
        goal = _clone(beh["patrol_goal"])
        effective_phase = beh["phase_tag"] if beh["phase_tag"] is not None else profile["phase_tag"]
        selector = beh["selector_override"] if beh["selector_override"] is not None else profile["target_selector"]
        return {
            "schema": VIEW_SCHEMA, "module_id": MODULE_ID, "version": VERSION,
            "id": beh["id"], "profile_id": beh["profile_id"],
            "profile": _clone(profile),
            "home": _clone(beh["home"]), "position": _clone(beh["position"]),
            "facing": _clone(beh["facing"]),
            "state": beh["state"], "target_id": beh["target_id"],
            "alert_target_id": beh["alert_target_id"],
            "last_known_position": _clone(beh["last_known_position"]),
            "threat_table": self._threat_list(beh),
            "phase_tag": effective_phase,
            "target_selector": _clone(selector),
            "timers": {
                "alert_remaining": _r6(beh["alert_remaining"]),
                "lost_elapsed": _r6(beh["lost_elapsed"]),
                "wait_remaining": _r6(beh["wait_remaining"]),
                "search_remaining": _r6(beh["search_remaining"]),
            },
            "patrol_progress": {
                "mode": profile["patrol"]["mode"],
                "index": beh["patrol_index"],
                "dir": beh["patrol_dir"],
                "goal": goal,
            },
            "last_decision": _clone(beh["last_decision"]),
            "revision": beh["revision"], "tick_count": beh["tick_count"],
            "meta": _clone(beh["meta"]),
        }

    def _emit(self, events, etype, payload):
        events.append((etype, _clone(payload)))

    def _flush_events(self, behavior_id, events, revision):
        max_events = self.config["max_events"]
        for etype, payload in events:
            env = {"type": etype, "revision": revision,
                   "behavior_id": behavior_id, "payload": payload}
            self._events.append(env)
            self.events_total += 1
            while len(self._events) > max_events:
                self._events.pop(0)
                self.dropped_events += 1

    def _threat_list(self, beh):
        items = sorted(beh["threat_table"].items(), key=lambda kv: (-kv[1], kv[0]))
        return [{"target_id": k, "threat": _r6(v)} for k, v in items]

    def _visible(self, beh, profile, target, d):
        perc = profile["perception"]
        if perc["shape"] == "cone" and d > EPS:
            dx = target["x"] - beh["position"]["x"]
            dy = target["y"] - beh["position"]["y"]
            dot = (dx * beh["facing"]["x"] + dy * beh["facing"]["y"]) / d
            half = math.radians(perc["fov_degrees"]) * 0.5
            if dot < math.cos(half) - 1e-9:
                return False
        if perc["requires_los"] and self._los_provider is not None:
            try:
                ok = self._los_provider(_clone(beh["position"]),
                                        {"x": target["x"], "y": target["y"]})
            except Exception:
                return False
            if not ok:
                return False
        return True

    def _selector_for(self, beh, profile):
        return beh["selector_override"] if beh["selector_override"] is not None else profile["target_selector"]

    def _pick_by_selector(self, beh, profile, pairs):
        # pairs: [(target, dist), ...]，均已是合法候选
        if not pairs:
            return None, None
        selector = self._selector_for(beh, profile)
        mode = selector["mode"]
        tag_order = selector["tag_order"]

        def rank_key(item):
            t, d = item
            if mode == "nearest":
                return (d, t["id"])
            if mode == "lowest_hp":
                hp = t["hp"]
                return (0 if hp is not None else 1, hp if hp is not None else 0.0, d, t["id"])
            if mode == "highest_threat":
                th = float(beh["threat_table"].get(t["id"], 0.0))
                return (-th, d, t["id"])
            # tag_priority：先看 tag_order 名次，再看显式 priority 高者优先
            rank = len(tag_order)
            for idx, tag in enumerate(tag_order):
                if tag in t["tags"]:
                    rank = idx
                    break
            return (rank, -t["priority"], d, t["id"])

        best_t, best_d = sorted(pairs, key=rank_key)[0]
        return best_t, best_d

    def _candidate(self, beh, profile, targets):
        pairs = []
        for t in targets:
            if not t["alive"]:
                continue
            if t["id"] == beh["id"]:
                continue
            if profile["team"] is not None and t["team"] is not None and t["team"] == profile["team"]:
                continue
            d = _dist(beh["position"], t)
            if d > profile["alert_radius"] + EPS:
                continue
            if not self._visible(beh, profile, t, d):
                continue
            pairs.append((t, d))
        return self._pick_by_selector(beh, profile, pairs)

    def _hear_candidate(self, beh, profile, targets):
        """听觉：有效半径 = hearing_radius * noise_level / (1 + stealth)，无视 FOV 与视线。"""
        radius = profile["perception"]["hearing_radius"]
        if radius <= EPS:
            return None, None, None
        pairs = []
        ranges = {}
        for t in targets:
            if not t["alive"]:
                continue
            if t["id"] == beh["id"]:
                continue
            if profile["team"] is not None and t["team"] is not None and t["team"] == profile["team"]:
                continue
            noise = max(0.0, float(t["noise_level"]))
            stealth = max(0.0, float(t["stealth"]))
            eff = radius * noise / (1.0 + stealth)
            if eff <= EPS:
                continue
            d = _dist(beh["position"], t)
            if d > eff + EPS:
                continue
            pairs.append((t, d))
            ranges[t["id"]] = eff
        best, best_d = self._pick_by_selector(beh, profile, pairs)
        if best is None:
            return None, None, None
        return best, best_d, ranges[best["id"]]

    def _investigate_decision(self, beh, profile):
        goal = _clone(beh["last_known_position"])
        return self._decision(beh, profile, "investigate", None, None, goal,
                              False, "investigate", "investigate_move", None)

    def _search_decision(self, beh, profile):
        return self._decision(beh, profile, "search", None, None, None,
                              False, None, "searching", None)

    def _enter_search(self, beh, profile, events, reason):
        old = beh["state"]
        if old != "search":
            beh["state"] = "search"
            self._emit(events, "state_changed", {"from": old, "to": "search", "reason": reason})
        beh["search_remaining"] = float(profile["search"]["duration"])
        beh["wait_remaining"] = 0.0
        beh["alert_target_id"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        self._emit(events, "search_started", {
            "position": _clone(beh["last_known_position"]),
            "duration": _r6(profile["search"]["duration"])})

    def _start_noise_response(self, beh, profile, heard, d, eff, events):
        old = beh["state"]
        tid_changed = beh["heard_target_id"] != heard["id"]
        pos = {"x": heard["x"], "y": heard["y"]}
        moved = (beh["last_known_position"] is None or
                 _dist(beh["last_known_position"], pos) > EPS)
        if not tid_changed and not moved and old in ("investigate", "search"):
            return False
        beh["last_known_position"] = pos
        beh["heard_target_id"] = heard["id"]
        beh["noticed_target_id"] = None
        beh["target_id"] = None
        self._emit(events, "noise_heard", {
            "target_id": heard["id"], "position": _clone(pos),
            "distance": _r6(d), "noise_level": _r6(heard["noise_level"]),
            "stealth": _r6(heard["stealth"]), "effective_range": _r6(eff)})
        if _dist(beh["position"], pos) <= self.config["arrive_epsilon"] + EPS:
            if old in ("investigate", "search"):
                beh["search_remaining"] = float(profile["search"]["duration"])
                return True
            beh["state"] = "search"
            self._emit(events, "state_changed", {"from": old, "to": "search", "reason": "heard"})
            beh["search_remaining"] = float(profile["search"]["duration"])
            beh["wait_remaining"] = 0.0
            beh["alert_target_id"] = None
            beh["alert_remaining"] = 0.0
            beh["lost_elapsed"] = 0.0
            self._emit(events, "search_started", {
                "position": _clone(beh["last_known_position"]),
                "duration": _r6(profile["search"]["duration"])})
        else:
            if old != "investigate":
                beh["state"] = "investigate"
                self._emit(events, "state_changed",
                           {"from": old, "to": "investigate", "reason": "heard"})
            beh["search_remaining"] = 0.0
        return True

    def _continue_search_tick(self, beh, profile, dt, events):
        if beh["state"] == "investigate":
            if beh["last_known_position"] is None:
                beh["last_known_position"] = _clone(beh["position"])
            if _dist(beh["position"], beh["last_known_position"]) <= self.config["arrive_epsilon"] + EPS:
                self._enter_search(beh, profile, events, "search_arrived")
                return self._search_decision(beh, profile)
            return self._investigate_decision(beh, profile)
        # search：原地张望计时
        if dt > 0:
            beh["search_remaining"] = max(0.0, float(beh["search_remaining"]) - dt)
        if beh["search_remaining"] <= EPS:
            beh["search_remaining"] = 0.0
            pos = (_clone(beh["last_known_position"]) if beh["last_known_position"] is not None
                   else _clone(beh["position"]))
            self._emit(events, "search_finished", {"position": pos, "reason": "search_timeout"})
            old = "search"
            beh["state"] = "return"
            beh["last_known_position"] = None
            beh["target_id"] = None
            beh["alert_target_id"] = None
            beh["alert_remaining"] = 0.0
            beh["lost_elapsed"] = 0.0
            beh["noticed_target_id"] = None
            beh["heard_target_id"] = None
            beh["help_called_for"] = None
            beh["threat_table"] = {}
            self._emit(events, "state_changed",
                       {"from": old, "to": "return", "reason": "search_timeout"})
            self._emit(events, "return_started", {"reason": "search_timeout"})
            return self._return_decision(beh, profile)
        return self._search_decision(beh, profile)

    def _patrol_fields(self, beh, profile, dt, events=None):
        pat = profile["patrol"]
        if pat["mode"] == "none":
            return "idle", None, None, "idle"
        if beh["state"] != "patrol":
            beh["state"] = "patrol"
        if beh["patrol_goal"] is None:
            pp = _initial_patrol(profile, beh["home"])
            beh["patrol_index"], beh["patrol_dir"], beh["patrol_goal"] = pp["index"], pp["dir"], pp["goal"]
            beh["patrol_reached"] = False
        route = pat["route"]
        single_route = pat["mode"] == "route" and len(route) == 1

        def advance():
            beh["patrol_reached"] = False
            if pat["mode"] == "radius":
                beh["patrol_dir"] = -1 if beh["patrol_dir"] > 0 else 1
                beh["patrol_index"] = 0
                beh["patrol_goal"] = {"x": beh["home"]["x"] + pat["radius"] * beh["patrol_dir"],
                                      "y": beh["home"]["y"]}
                return
            if pat["loop"] == "loop":
                beh["patrol_index"] = (beh["patrol_index"] + 1) % len(route)
                beh["patrol_dir"] = 1
            else:
                d = beh["patrol_dir"]
                if d > 0 and beh["patrol_index"] >= len(route) - 1:
                    d = -1
                elif d < 0 and beh["patrol_index"] <= 0:
                    d = 1
                beh["patrol_dir"] = d
                beh["patrol_index"] = beh["patrol_index"] + d
            pt = route[beh["patrol_index"]]
            beh["patrol_goal"] = {"x": pt["x"], "y": pt["y"]}

        if beh["wait_remaining"] > EPS:
            if dt > 0:
                beh["wait_remaining"] = max(0.0, beh["wait_remaining"] - dt)
            if beh["wait_remaining"] > EPS:
                return "patrol", None, None, "patrol_wait"
            beh["wait_remaining"] = 0.0
            if single_route:
                return "patrol", None, None, "patrol_wait"
            advance()
            return "patrol", _clone(beh["patrol_goal"]), "patrol", "patrol_move"

        d = _dist(beh["position"], beh["patrol_goal"])
        if d <= self.config["arrive_epsilon"] + EPS:
            if pat["mode"] == "radius":
                wp_wait = pat["wait_seconds"]
            else:
                wp_wait = route[beh["patrol_index"]]["wait_seconds"]
            if not beh["patrol_reached"]:
                beh["patrol_reached"] = True
                if events is not None:
                    self._emit(events, "patrol_waypoint_reached", {
                        "index": beh["patrol_index"], "goal": _clone(beh["patrol_goal"]),
                        "mode": pat["mode"], "wait_seconds": _r6(wp_wait)})
            if single_route:
                beh["wait_remaining"] = max(0.0, wp_wait - dt) if dt > 0 else float(wp_wait)
                if beh["wait_remaining"] <= EPS:
                    beh["wait_remaining"] = 0.0
                return "patrol", None, None, "patrol_wait"
            if wp_wait > EPS:
                beh["wait_remaining"] = max(0.0, wp_wait - dt) if dt > 0 else float(wp_wait)
                if beh["wait_remaining"] > EPS:
                    return "patrol", None, None, "patrol_wait"
                beh["wait_remaining"] = 0.0
            advance()
            return "patrol", _clone(beh["patrol_goal"]), "patrol", "patrol_move"
        return "patrol", _clone(beh["patrol_goal"]), "patrol", "patrol_move"

    def _base_decision(self, beh, profile, dt, events=None):
        mode, goal, speed, reason = self._patrol_fields(beh, profile, dt, events)
        return self._decision(beh, profile, mode, None, None, goal,
                              False, speed, reason, None)

    def _alert_wait_decision(self, beh, profile):
        return self._decision(beh, profile, "alert", None, beh["alert_target_id"], None,
                              False, None, "alert_waiting", None)

    def _chase_decision(self, beh, profile, target, dist, reason):
        in_range = profile["attack_range"] is not None and dist is not None and dist <= profile["attack_range"] + EPS
        if reason in ("provoked", "forced"):
            goal = None if in_range else {"x": target["x"], "y": target["y"]}
            return self._decision(beh, profile, "chase", beh["target_id"], None, goal,
                                  in_range, "chase", reason, dist)
        if reason == "target_lost_wait":
            return self._decision(beh, profile, "chase", beh["target_id"], None,
                                  _clone(beh["last_known_position"]), False, "chase",
                                  "target_lost_wait", dist)
        if in_range:
            return self._decision(beh, profile, "chase", beh["target_id"], None, None,
                                  True, "chase", "in_attack_range", dist)
        return self._decision(beh, profile, "chase", beh["target_id"], None,
                              {"x": target["x"], "y": target["y"]},
                              False, "chase", "chase_target", dist)

    def _return_decision(self, beh, profile):
        return self._decision(beh, profile, "return", None, None, _clone(beh["home"]),
                              False, "return", "return_home", None)

    def _dead_decision(self, beh, profile):
        return self._decision(beh, profile, "dead", None, None, None,
                              False, None, "dead", None)

    def _threat_top(self, beh):
        if not beh["threat_table"]:
            return None, 0.0
        k = sorted(beh["threat_table"].items(), key=lambda kv: (-kv[1], kv[0]))[0]
        return k[0], k[1]

    def _threat_add_raw(self, beh, profile, target_id, amount, reason, events):
        tt = profile["threat_table"]
        if not tt["enabled"]:
            return {"applied": False, "reason": "threat_disabled"}
        table = beh["threat_table"]
        if target_id not in table and len(table) >= tt["max_entries"]:
            return {"applied": False, "reason": "threat_table_full"}
        old = float(table.get(target_id, 0.0))
        new = max(0.0, old + float(amount))
        if new <= EPS:
            table.pop(target_id, None)
            new = 0.0
        else:
            table[target_id] = new
        self._emit(events, "threat_changed", {
            "target_id": target_id, "threat": _r6(new), "previous": _r6(old), "reason": reason})
        top_id, _ = self._threat_top(beh)
        return {"applied": True, "target_id": target_id, "threat": _r6(new), "top_target_id": top_id}

    def _decay_threat(self, beh, profile, dt):
        tt = profile["threat_table"]
        if not tt["enabled"] or tt["decay_per_second"] <= EPS or dt <= 0 or not beh["threat_table"]:
            return
        dec = tt["decay_per_second"] * dt
        for k in list(beh["threat_table"].keys()):
            v = beh["threat_table"][k] - dec
            if v <= EPS:
                del beh["threat_table"][k]
            else:
                beh["threat_table"][k] = v

    def _maybe_switch_threat_target(self, beh, profile, targets, events):
        tt = profile["threat_table"]
        if not tt["enabled"] or not beh["threat_table"] or beh["target_id"] is None:
            return
        cur = beh["target_id"]
        cur_t = float(beh["threat_table"].get(cur, 0.0))
        by_id = {t["id"]: t for t in targets}
        best = None
        for tid, v in sorted(beh["threat_table"].items(), key=lambda kv: (-kv[1], kv[0])):
            if tid == cur:
                continue
            t = by_id.get(tid)
            if t is None or not t["alive"]:
                continue
            if profile["team"] is not None and t["team"] is not None and t["team"] == profile["team"]:
                continue
            if _dist(beh["position"], t) > profile["chase_radius"] + EPS:
                continue
            if v > cur_t + EPS and v + EPS >= cur_t * tt["switch_ratio"]:
                best = t
            break
        if best is None:
            return
        beh["target_id"] = best["id"]
        beh["last_known_position"] = {"x": best["x"], "y": best["y"]}
        beh["lost_elapsed"] = 0.0
        beh["help_called_for"] = None
        d = _dist(beh["position"], best)
        self._emit(events, "target_acquired", {
            "target_id": best["id"], "distance": _r6(d), "reason": "threat",
            "previous_target_id": cur})

    def _collect_helpers(self, beh, profile):
        sa = profile["social_aggro"]
        if not sa["enabled"] or sa["radius"] <= EPS or profile["team"] is None:
            return []
        out = []
        for hbid in sorted(self._behaviors.keys()):
            if hbid == beh["id"]:
                continue
            ally = self._behaviors[hbid]
            if ally["state"] == "dead":
                continue
            ap = self._profiles[ally["profile_id"]]
            if ap["team"] is None or ap["team"] != profile["team"]:
                continue
            d = _dist(beh["position"], ally["position"])
            if d > sa["radius"] + EPS:
                continue
            out.append((ally, ap, d))
        return out

    def _auto_help(self, beh, profile, target_snap, caller_events):
        sa = profile["social_aggro"]
        if not sa["enabled"] or target_snap is None:
            return []
        helpers = self._collect_helpers(beh, profile)
        payload = []
        pending = []
        for ally, ap, d in helpers:
            if ally["target_id"] == target_snap["id"]:
                payload.append({"behavior_id": ally["id"], "distance": _r6(d)})
                continue
            aev = []
            old = ally["state"]
            ally["state"] = "chase"
            ally["target_id"] = target_snap["id"]
            ally["last_known_position"] = {"x": target_snap["x"], "y": target_snap["y"]}
            ally["alert_target_id"] = None
            ally["alert_remaining"] = 0.0
            ally["lost_elapsed"] = 0.0
            ally["noticed_target_id"] = None
            ally["help_called_for"] = target_snap["id"]
            ally["search_remaining"] = 0.0
            ally["heard_target_id"] = None
            ally["patrol_reached"] = False
            self._emit(aev, "state_changed", {"from": old, "to": "chase",
                                              "reason": "called_for_help", "caller_id": beh["id"]})
            self._emit(aev, "alerted", {"target_id": target_snap["id"], "distance": _r6(d),
                                        "will_engage": True, "caller_id": beh["id"]})
            self._emit(aev, "target_acquired", {"target_id": target_snap["id"], "distance": _r6(d),
                                                "reason": "called_for_help", "caller_id": beh["id"]})
            ally["last_decision"] = self._chase_decision(ally, ap, target_snap, d, "called_for_help")
            pending.append((ally, aev))
            payload.append({"behavior_id": ally["id"], "distance": _r6(d)})
        self._emit(caller_events, "call_for_help", {
            "caller_id": beh["id"], "target_id": target_snap["id"],
            "radius": _r6(sa["radius"]),
            "helpers": [p["behavior_id"] for p in payload]})
        beh["help_called_for"] = target_snap["id"]
        return pending

    def _flush_helpers(self, pending):
        if not pending:
            return
        self.revision += 1
        for ally, aev in pending:
            ally["revision"] += 1
            self._flush_events(ally["id"], aev, self.revision)

    def _find_target(self, targets, tid):
        for t in targets:
            if t["id"] == tid:
                return t
        return None

    def _loss_to_return(self, beh, profile, target_id, reason, events, leash_info=None):
        if leash_info is not None:
            self._emit(events, "leash_exceeded", leash_info)
        self._emit(events, "target_lost", {"target_id": target_id, "reason": reason})
        old = beh["state"]
        beh["target_id"] = None
        beh["alert_target_id"] = None
        beh["lost_elapsed"] = 0.0
        beh["alert_remaining"] = 0.0
        beh["noticed_target_id"] = None
        beh["help_called_for"] = None
        beh["heard_target_id"] = None
        beh["threat_table"] = {}
        if (profile["search"]["enabled"] and beh["last_known_position"] is not None
                and reason in ("out_of_chase_range", "target_missing")):
            if _dist(beh["position"], beh["last_known_position"]) <= self.config["arrive_epsilon"] + EPS:
                beh["state"] = "search"
                self._emit(events, "state_changed",
                           {"from": old, "to": "search", "reason": "search_last_known"})
                beh["search_remaining"] = float(profile["search"]["duration"])
                self._emit(events, "search_started", {
                    "position": _clone(beh["last_known_position"]),
                    "duration": _r6(profile["search"]["duration"])})
                return self._search_decision(beh, profile)
            beh["state"] = "investigate"
            self._emit(events, "state_changed",
                       {"from": old, "to": "investigate", "reason": "search_last_known"})
            return self._investigate_decision(beh, profile)
        beh["state"] = "return"
        beh["last_known_position"] = None
        beh["search_remaining"] = 0.0
        self._emit(events, "state_changed", {"from": old, "to": "return", "reason": reason})
        self._emit(events, "return_started", {"reason": reason})
        return self._return_decision(beh, profile)

    def _lock_from_alert(self, beh, profile, cand, dist, events):
        old = beh["state"]
        beh["state"] = "chase"
        beh["target_id"] = cand["id"]
        beh["last_known_position"] = {"x": cand["x"], "y": cand["y"]}
        beh["alert_target_id"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        beh["noticed_target_id"] = None
        beh["help_called_for"] = None
        beh["search_remaining"] = 0.0
        beh["heard_target_id"] = None
        beh["patrol_reached"] = False
        self._emit(events, "state_changed", {"from": old, "to": "chase", "reason": "sighted"})
        self._emit(events, "target_acquired", {"target_id": cand["id"], "distance": _r6(dist),
                                               "reason": "sighted"})
        return self._chase_decision(beh, profile, cand, dist, "chase_target")

    def _process_chase(self, beh, profile, targets, dt, events):
        self._maybe_switch_threat_target(beh, profile, targets, events)
        target = None
        for t in targets:
            if t["id"] == beh["target_id"]:
                target = t
                break
        tid = beh["target_id"]
        if target is not None and not target["alive"]:
            return self._loss_to_return(beh, profile, tid, "target_dead", events)
        d_home = _dist(beh["position"], beh["home"])
        if profile["leash_radius"] is not None and d_home > profile["leash_radius"] + EPS:
            leash_info = {"distance": _r6(d_home), "leash_radius": _r6(profile["leash_radius"]),
                          "target_id": tid}
            return self._loss_to_return(beh, profile, tid, "out_of_leash", events, leash_info)
        if target is not None:
            p = {"x": target["x"], "y": target["y"]}
            beh["last_known_position"] = _clone(p)
            dist = _dist(beh["position"], p)
            if dist > profile["chase_radius"] + EPS:
                if dt > 0:
                    beh["lost_elapsed"] += dt
                if profile["forget_delay"] <= EPS or beh["lost_elapsed"] >= profile["forget_delay"] - EPS:
                    return self._loss_to_return(beh, profile, tid, "out_of_chase_range", events)
                return self._chase_decision(beh, profile, target, dist, "target_lost_wait")
            beh["lost_elapsed"] = 0.0
            return self._chase_decision(beh, profile, target, dist, "chase_target")
        # 目标快照缺失：进入丢失宽限期
        if dt > 0:
            beh["lost_elapsed"] += dt
        if profile["forget_delay"] <= EPS or beh["lost_elapsed"] >= profile["forget_delay"] - EPS:
            return self._loss_to_return(beh, profile, tid, "target_missing", events)
        if beh["last_known_position"] is None:
            beh["last_known_position"] = _clone(beh["position"])
        return self._chase_decision(beh, profile, target, None, "target_lost_wait")

    # ------------------------------------------------------------ control
    def set_facing(self, behavior_id, raw_facing):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        f, err = _normalize_facing(raw_facing, "facing")
        if err:
            return err
        beh["facing"] = f
        beh["revision"] += 1
        self.revision += 1
        return {"ok": True, "facing": _clone(f), "revision": beh["revision"]}

    def set_los_provider(self, provider):
        if provider is not None and not callable(provider):
            return _fail("invalid_los_provider", "provider", "provider must be callable or None")
        self._los_provider = provider
        return {"ok": True, "has_provider": provider is not None}

    def set_path_provider(self, provider):
        if provider is not None and not callable(provider):
            return _fail("invalid_path_provider", "provider", "provider must be callable or None")
        self._path_provider = provider
        return {"ok": True, "has_provider": provider is not None}

    def set_target_selector(self, behavior_id, selector):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        if beh["state"] == "dead":
            return _fail("behavior_dead", "id", "behavior is dead")
        profile = self._profiles[beh["profile_id"]]
        if selector is None:
            beh["selector_override"] = None
        else:
            norm, err = _normalize_selector(selector, "selector", "invalid_selector")
            if err:
                return err
            beh["selector_override"] = norm
        beh["revision"] += 1
        self.revision += 1
        effective = self._selector_for(beh, profile)
        return {"ok": True, "selector": _clone(effective),
                "override": beh["selector_override"] is not None,
                "revision": beh["revision"]}

    def set_profile(self, behavior_id, profile_id, options=None):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        if not _is_str(profile_id) or profile_id not in self._profiles:
            return _fail("unknown_profile", "profile_id", "profile not registered")
        profile = self._profiles[profile_id]
        if beh["state"] == "dead":
            return _fail("behavior_dead", "id", "behavior is dead")
        if options is None:
            options = {}
        if not _is_dict(options):
            return _fail("invalid_profile", "options", "options must be object")
        for k in options.keys():
            if k not in ("phase_tag",):
                return _fail("invalid_profile", "options." + k, "unknown option field")
        if "phase_tag" in options:
            pt = options["phase_tag"]
            if pt is not None and not _is_str(pt):
                return _fail("invalid_phase_tag", "phase_tag", "phase_tag must be non-empty string or null")
            beh["phase_tag"] = pt
        else:
            beh["phase_tag"] = None
        old_profile_id = beh["profile_id"]
        old_state = beh["state"]
        beh["profile_id"] = profile_id
        pp = _initial_patrol(profile, beh["home"])
        state = _resumed_base(profile)
        beh["state"] = state
        beh["target_id"] = None
        beh["alert_target_id"] = None
        beh["last_known_position"] = None
        beh["threat_table"] = {}
        beh["help_called_for"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        beh["wait_remaining"] = 0.0
        beh["search_remaining"] = 0.0
        beh["patrol_index"] = pp["index"]
        beh["patrol_dir"] = pp["dir"]
        beh["patrol_goal"] = _clone(pp["goal"])
        beh["patrol_reached"] = False
        beh["noticed_target_id"] = None
        beh["heard_target_id"] = None
        beh["selector_override"] = None
        events = []
        effective_phase = beh["phase_tag"] if beh["phase_tag"] is not None else profile["phase_tag"]
        self._emit(events, "profile_switched", {
            "from_profile_id": old_profile_id, "to_profile_id": profile_id,
            "phase_tag": effective_phase, "from_state": old_state, "to_state": state})
        if old_state != state:
            self._emit(events, "state_changed",
                       {"from": old_state, "to": state, "reason": "profile_switched"})
        beh["revision"] += 1
        self.revision += 1
        self._flush_events(beh["id"], events, self.revision)
        if state == "patrol":
            decision = self._decision(beh, profile, "patrol", None, None, _clone(beh["patrol_goal"]),
                                      False, "patrol", "patrol_move", None)
        else:
            decision = self._decision(beh, profile, "idle", None, None, None,
                                      False, None, "idle", None)
        decision["revision"] = beh["revision"]
        decision["tick_count"] = beh["tick_count"]
        beh["last_decision"] = _clone(decision)
        return {"ok": True, "id": beh["id"], "profile_id": profile_id,
                "phase_tag": effective_phase, "state": state,
                "decision": _clone(decision), "view": self._view(beh, profile)}

    def add_threat(self, behavior_id, target_id, amount=1.0, reason="manual"):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        if not _is_str(target_id):
            return _fail("invalid_threat", "target_id", "target_id must be non-empty string")
        if not _is_num(amount):
            return _fail("invalid_threat", "amount", "amount must be finite number")
        profile = self._profiles[beh["profile_id"]]
        if beh["state"] == "dead":
            return _fail("behavior_dead", "id", "behavior is dead")
        if not profile["threat_table"]["enabled"]:
            return {"ok": True, "applied": False, "reason": "threat_disabled",
                    "threat": None, "top_target_id": None}
        if not isinstance(reason, str) or not reason.strip():
            reason = "manual"
        events = []
        res = self._threat_add_raw(beh, profile, target_id, float(amount), reason, events)
        if not res.get("applied"):
            return {"ok": True, "applied": False, "reason": res.get("reason", "threat_rejected"),
                    "threat": None, "top_target_id": None}
        beh["revision"] += 1
        self.revision += 1
        self._flush_events(beh["id"], events, self.revision)
        return {"ok": True, "applied": True, "target_id": target_id,
                "threat": res["threat"], "top_target_id": res["top_target_id"],
                "revision": beh["revision"]}

    def get_threat_table(self, behavior_id):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return None
        return self._threat_list(beh)

    def set_position(self, behavior_id, raw_position):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        pos, err = _validate_position(raw_position, "position")
        if err:
            return err
        beh["position"] = pos
        beh["revision"] += 1
        self.revision += 1
        return {"ok": True, "position": _clone(pos), "revision": beh["revision"]}

    def mark_dead(self, behavior_id):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        profile = self._profiles[beh["profile_id"]]
        if beh["state"] == "dead":
            return self._view(beh, profile)
        events = []
        old = beh["state"]
        if beh["target_id"] is not None:
            self._emit(events, "target_lost", {"target_id": beh["target_id"], "reason": "target_dead"})
        beh["state"] = "dead"
        beh["target_id"] = None
        beh["alert_target_id"] = None
        beh["last_known_position"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        beh["wait_remaining"] = 0.0
        beh["search_remaining"] = 0.0
        beh["patrol_index"] = 0
        beh["patrol_dir"] = 1
        beh["patrol_goal"] = None
        beh["patrol_reached"] = False
        beh["noticed_target_id"] = None
        beh["heard_target_id"] = None
        beh["help_called_for"] = None
        beh["threat_table"] = {}
        self.revision += 1
        beh["revision"] += 1
        self._emit(events, "state_changed", {"from": old, "to": "dead", "reason": "dead"})
        self._flush_events(beh["id"], events, self.revision)
        beh["last_decision"] = self._dead_decision(beh, profile)
        return self._view(beh, profile)

    def tick(self, behavior_id, dt, targets=None):
        self.tick_calls += 1
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            self.failed_ticks += 1
            return _fail("unknown_behavior", "id", "unknown behavior")
        if not _is_num(dt) or dt < 0:
            self.failed_ticks += 1
            return _fail("invalid_dt", "dt", "dt must be finite number >= 0")
        dt = float(dt)
        norm_targets, err = _normalize_targets(targets)
        if err:
            self.failed_ticks += 1
            return err
        profile = self._profiles[beh["profile_id"]]
        if beh["state"] == "dead":
            return _clone(beh["last_decision"])
        if profile["threat_table"]["enabled"]:
            self._decay_threat(beh, profile, dt)

        old_rev = beh["revision"]
        old_sys_rev = self.revision
        old_sig = self._signature(beh)
        events = []
        if dt > 0:
            beh["tick_count"] += 1
            beh["revision"] += 1
            self.revision += 1

        state = beh["state"]
        decision = None
        if state in ("idle", "patrol"):
            cand, cand_d = self._candidate(beh, profile, norm_targets)
            if cand is not None:
                if profile["initiative"] == "active":
                    old = beh["state"]
                    beh["state"] = "alert"
                    beh["alert_target_id"] = cand["id"]
                    beh["alert_remaining"] = profile["alert_delay"]
                    beh["target_id"] = None
                    beh["last_known_position"] = None
                    beh["lost_elapsed"] = 0.0
                    beh["patrol_reached"] = False
                    beh["heard_target_id"] = None
                    self._emit(events, "state_changed", {"from": old, "to": "alert", "reason": "alerted"})
                    self._emit(events, "alerted", {"target_id": cand["id"], "distance": _r6(cand_d),
                                                   "will_engage": True})
                    if profile["alert_delay"] <= EPS:
                        decision = self._lock_from_alert(beh, profile, cand, cand_d, events)
                    else:
                        decision = self._alert_wait_decision(beh, profile)
                else:
                    if profile["alert_delay"] > EPS:
                        if beh["noticed_target_id"] != cand["id"]:
                            beh["noticed_target_id"] = cand["id"]
                            old = beh["state"]
                            beh["state"] = "alert"
                            beh["alert_target_id"] = cand["id"]
                            beh["alert_remaining"] = profile["alert_delay"]
                            beh["patrol_reached"] = False
                            self._emit(events, "state_changed", {"from": old, "to": "alert", "reason": "alerted"})
                            self._emit(events, "alerted", {"target_id": cand["id"],
                                                           "distance": _r6(cand_d), "will_engage": False})
                            decision = self._alert_wait_decision(beh, profile)
                        else:
                            decision = self._base_decision(beh, profile, dt, events)
                    else:
                        if beh["noticed_target_id"] != cand["id"]:
                            beh["noticed_target_id"] = cand["id"]
                            self._emit(events, "alerted", {"target_id": cand["id"],
                                                           "distance": _r6(cand_d), "will_engage": False})
                        decision = self._base_decision(beh, profile, dt, events)
            else:
                heard, heard_d, heard_eff = self._hear_candidate(beh, profile, norm_targets)
                if heard is not None:
                    beh["noticed_target_id"] = None
                    beh["patrol_reached"] = False
                    self._start_noise_response(beh, profile, heard, heard_d, heard_eff, events)
                    if beh["state"] == "search":
                        decision = self._search_decision(beh, profile)
                    else:
                        decision = self._investigate_decision(beh, profile)
                else:
                    beh["noticed_target_id"] = None
                    decision = self._base_decision(beh, profile, dt, events)
        elif state == "alert":
            cand, cand_d = self._candidate(beh, profile, norm_targets)
            if cand is None:
                base = _resumed_base(profile)
                beh["state"] = base
                beh["alert_target_id"] = None
                beh["alert_remaining"] = 0.0
                beh["noticed_target_id"] = None
                self._emit(events, "state_changed", {"from": "alert", "to": base, "reason": "alert_lost"})
                decision = self._base_decision(beh, profile, dt, events)
            elif profile["initiative"] == "active":
                if beh["alert_target_id"] != cand["id"]:
                    beh["alert_target_id"] = cand["id"]
                    beh["alert_remaining"] = profile["alert_delay"]
                    self._emit(events, "alerted", {"target_id": cand["id"],
                                                   "distance": _r6(cand_d), "will_engage": True})
                if dt > 0:
                    beh["alert_remaining"] = max(0.0, beh["alert_remaining"] - dt)
                if beh["alert_remaining"] <= EPS:
                    decision = self._lock_from_alert(beh, profile, cand, cand_d, events)
                else:
                    decision = self._alert_wait_decision(beh, profile)
            else:
                if cand["id"] != beh["alert_target_id"]:
                    beh["alert_target_id"] = cand["id"]
                    beh["noticed_target_id"] = cand["id"]
                    beh["alert_remaining"] = profile["alert_delay"]
                    self._emit(events, "alerted", {"target_id": cand["id"],
                                                   "distance": _r6(cand_d), "will_engage": False})
                if dt > 0:
                    beh["alert_remaining"] = max(0.0, beh["alert_remaining"] - dt)
                if beh["alert_remaining"] <= EPS:
                    base = _resumed_base(profile)
                    beh["state"] = base
                    beh["alert_target_id"] = None
                    beh["alert_remaining"] = 0.0
                    beh["noticed_target_id"] = cand["id"]
                    self._emit(events, "state_changed", {"from": "alert", "to": base,
                                                         "reason": "alert_timeout"})
                    decision = self._base_decision(beh, profile, dt, events)
                else:
                    decision = self._alert_wait_decision(beh, profile)
        elif state in ("investigate", "search"):
            cand, cand_d = self._candidate(beh, profile, norm_targets)
            handled = False
            if cand is not None:
                if profile["initiative"] == "active":
                    old = state
                    beh["state"] = "alert"
                    beh["alert_target_id"] = cand["id"]
                    beh["alert_remaining"] = profile["alert_delay"]
                    beh["target_id"] = None
                    beh["last_known_position"] = None
                    beh["lost_elapsed"] = 0.0
                    beh["search_remaining"] = 0.0
                    beh["heard_target_id"] = None
                    self._emit(events, "state_changed", {"from": old, "to": "alert", "reason": "alerted"})
                    self._emit(events, "alerted", {"target_id": cand["id"], "distance": _r6(cand_d),
                                                   "will_engage": True})
                    if profile["alert_delay"] <= EPS:
                        decision = self._lock_from_alert(beh, profile, cand, cand_d, events)
                    else:
                        decision = self._alert_wait_decision(beh, profile)
                    handled = True
                elif profile["alert_delay"] > EPS and beh["noticed_target_id"] != cand["id"]:
                    beh["noticed_target_id"] = cand["id"]
                    old = state
                    beh["state"] = "alert"
                    beh["alert_target_id"] = cand["id"]
                    beh["alert_remaining"] = profile["alert_delay"]
                    beh["search_remaining"] = 0.0
                    self._emit(events, "state_changed", {"from": old, "to": "alert", "reason": "alerted"})
                    self._emit(events, "alerted", {"target_id": cand["id"],
                                                   "distance": _r6(cand_d), "will_engage": False})
                    decision = self._alert_wait_decision(beh, profile)
                    handled = True
                else:
                    if profile["alert_delay"] <= EPS and beh["noticed_target_id"] != cand["id"]:
                        beh["noticed_target_id"] = cand["id"]
                        self._emit(events, "alerted", {"target_id": cand["id"],
                                                       "distance": _r6(cand_d), "will_engage": False})
                    decision = self._continue_search_tick(beh, profile, dt, events)
                    handled = True
            if not handled:
                heard, heard_d, heard_eff = self._hear_candidate(beh, profile, norm_targets)
                if heard is not None and self._start_noise_response(
                        beh, profile, heard, heard_d, heard_eff, events):
                    if beh["state"] == "search":
                        decision = self._search_decision(beh, profile)
                    else:
                        decision = self._investigate_decision(beh, profile)
                else:
                    decision = self._continue_search_tick(beh, profile, dt, events)
        elif state == "chase":
            decision = self._process_chase(beh, profile, norm_targets, dt, events)
        elif state == "return":
            if _dist(beh["position"], beh["home"]) <= self.config["arrive_epsilon"] + EPS:
                resumed = _resumed_base(profile)
                pp = _initial_patrol(profile, beh["home"])
                beh["patrol_index"], beh["patrol_dir"], beh["patrol_goal"] = pp["index"], pp["dir"], pp["goal"]
                beh["patrol_reached"] = False
                beh["target_id"] = None
                beh["alert_target_id"] = None
                beh["last_known_position"] = None
                beh["alert_remaining"] = 0.0
                beh["lost_elapsed"] = 0.0
                beh["wait_remaining"] = 0.0
                beh["search_remaining"] = 0.0
                beh["noticed_target_id"] = None
                beh["heard_target_id"] = None
                beh["state"] = resumed
                self._emit(events, "home_reached", {"position": _clone(beh["position"]),
                                                    "home": _clone(beh["home"]),
                                                    "resumed_state": resumed})
                self._emit(events, "state_changed", {"from": "return", "to": resumed,
                                                     "reason": "home_reached"})
                if resumed == "patrol":
                    decision = self._decision(beh, profile, "patrol", None, None,
                                              _clone(beh["patrol_goal"]), False, "patrol",
                                              "patrol_move", None)
                else:
                    decision = self._decision(beh, profile, "idle", None, None, None,
                                              False, None, "idle", None)
            else:
                decision = self._return_decision(beh, profile)
        else:
            decision = self._dead_decision(beh, profile)

        pending_help = []
        if beh["state"] == "chase" and beh["target_id"] is not None:
            sa = profile["social_aggro"]
            if sa["enabled"] and beh["help_called_for"] != beh["target_id"]:
                ts = self._find_target(norm_targets, beh["target_id"])
                if ts is not None:
                    pending_help = self._auto_help(beh, profile, ts, events)

        new_sig = self._signature(beh)
        changed = bool(events) or old_sig != new_sig
        if dt == 0:
            if changed:
                beh["revision"] += 1
                self.revision += 1
            else:
                beh["revision"] = old_rev
                self.revision = old_sys_rev
        if events:
            self._flush_events(beh["id"], events, self.revision)
        self._flush_helpers(pending_help)
        decision["revision"] = beh["revision"]
        decision["tick_count"] = beh["tick_count"]
        beh["last_decision"] = _clone(decision)
        return _clone(decision)

    def _signature(self, beh):
        # 仅用于判断 dt=0 这一帧是否发生状态/目标/决策输入变化
        sel = beh["selector_override"]
        sel_key = None if sel is None else (sel["mode"], tuple(sel["tag_order"]))
        return (
            beh["profile_id"], beh["state"], beh["target_id"], beh["alert_target_id"],
            None if beh["last_known_position"] is None else
            (beh["last_known_position"]["x"], beh["last_known_position"]["y"]),
            round(beh["alert_remaining"], 9), round(beh["lost_elapsed"], 9),
            round(beh["wait_remaining"], 9), round(beh["search_remaining"], 9),
            beh["patrol_index"], beh["patrol_dir"], beh["patrol_reached"],
            None if beh["patrol_goal"] is None else (beh["patrol_goal"]["x"], beh["patrol_goal"]["y"]),
            beh["noticed_target_id"], beh["heard_target_id"],
            beh["facing"]["x"], beh["facing"]["y"],
            beh["help_called_for"], beh["phase_tag"], sel_key,
            tuple(sorted((k, round(v, 9)) for k, v in beh["threat_table"].items())),
        )

    def on_damaged(self, behavior_id, attacker, amount=None):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        att, err = _norm_target(attacker)
        if err:
            return err
        profile = self._profiles[beh["profile_id"]]
        if beh["state"] == "dead":
            return _fail("behavior_dead", "id", "behavior is dead")
        if amount is not None and (not _is_num(amount) or amount < 0):
            return _fail("invalid_threat", "amount", "amount must be finite number >= 0")
        if not profile["provoke_on_damage"]:
            return {"ok": True, "provoked": False, "reason": "provoke_disabled",
                    "decision": _clone(beh["last_decision"])}
        if beh["state"] == "return" and profile["leash_radius"] is not None:
            d_home_att = _dist(att, beh["home"])
            if d_home_att > profile["leash_radius"] + EPS:
                return {"ok": True, "provoked": False, "reason": "out_of_leash",
                        "decision": _clone(beh["last_decision"])}
        events = []
        old = beh["state"]
        dist = _dist(beh["position"], att)
        threat_res = None
        if profile["threat_table"]["enabled"]:
            threat_res = self._threat_add_raw(
                beh, profile, att["id"], 1.0 if amount is None else float(amount),
                "damaged", events)
        beh["target_id"] = att["id"]
        beh["last_known_position"] = {"x": att["x"], "y": att["y"]}
        beh["alert_target_id"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        beh["noticed_target_id"] = None
        beh["help_called_for"] = None
        beh["search_remaining"] = 0.0
        beh["heard_target_id"] = None
        beh["patrol_reached"] = False
        if old != "chase":
            beh["state"] = "chase"
            self._emit(events, "state_changed", {"from": old, "to": "chase", "reason": "provoked"})
        self._emit(events, "provoked", {"attacker_id": att["id"], "distance": _r6(dist)})
        self._emit(events, "target_acquired", {"target_id": att["id"], "distance": _r6(dist),
                                               "reason": "provoked"})
        pending_help = []
        if profile["social_aggro"]["enabled"]:
            pending_help = self._auto_help(beh, profile, att, events)
        beh["revision"] += 1
        self.revision += 1
        self._flush_events(beh["id"], events, self.revision)
        self._flush_helpers(pending_help)
        decision = self._chase_decision(beh, profile, att, dist, "provoked")
        beh["last_decision"] = _clone(decision)
        out = {"ok": True, "provoked": True, "decision": _clone(decision)}
        if threat_res is not None:
            out["threat"] = threat_res
        return out

    def force_target(self, behavior_id, target):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        tgt, err = _norm_target(target)
        if err:
            return err
        profile = self._profiles[beh["profile_id"]]
        if beh["state"] == "dead":
            return _fail("behavior_dead", "id", "behavior is dead")
        events = []
        old = beh["state"]
        dist = _dist(beh["position"], tgt)
        if profile["threat_table"]["enabled"]:
            self._threat_add_raw(beh, profile, tgt["id"], 1.0, "forced", events)
        beh["target_id"] = tgt["id"]
        beh["last_known_position"] = {"x": tgt["x"], "y": tgt["y"]}
        beh["alert_target_id"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        beh["noticed_target_id"] = None
        beh["help_called_for"] = None
        beh["search_remaining"] = 0.0
        beh["heard_target_id"] = None
        beh["patrol_reached"] = False
        if old != "chase":
            beh["state"] = "chase"
            self._emit(events, "state_changed", {"from": old, "to": "chase", "reason": "forced"})
        self._emit(events, "target_acquired", {"target_id": tgt["id"], "distance": _r6(dist),
                                               "reason": "forced"})
        pending_help = []
        if profile["social_aggro"]["enabled"]:
            pending_help = self._auto_help(beh, profile, tgt, events)
        beh["revision"] += 1
        self.revision += 1
        self._flush_events(beh["id"], events, self.revision)
        self._flush_helpers(pending_help)
        decision = self._chase_decision(beh, profile, tgt, dist, "forced")
        beh["last_decision"] = _clone(decision)
        return _clone(decision)

    def clear_target(self, behavior_id, reason="manual"):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        profile = self._profiles[beh["profile_id"]]
        if not isinstance(reason, str) or not reason.strip():
            reason = "manual"
        if beh["state"] == "dead":
            return _clone(beh["last_decision"])
        if beh["state"] in ("idle", "patrol", "return") and beh["target_id"] is None \
                and beh["alert_target_id"] is None:
            return _clone(beh["last_decision"])
        events = []
        old = beh["state"]
        if beh["target_id"] is not None:
            self._emit(events, "target_lost", {"target_id": beh["target_id"], "reason": reason})
        beh["target_id"] = None
        beh["alert_target_id"] = None
        beh["last_known_position"] = None
        beh["alert_remaining"] = 0.0
        beh["lost_elapsed"] = 0.0
        beh["noticed_target_id"] = None
        beh["help_called_for"] = None
        beh["search_remaining"] = 0.0
        beh["heard_target_id"] = None
        beh["patrol_reached"] = False
        beh["threat_table"] = {}
        beh["state"] = "return"
        if old != "return":
            self._emit(events, "state_changed", {"from": old, "to": "return", "reason": reason})
        self._emit(events, "return_started", {"reason": reason})
        beh["revision"] += 1
        self.revision += 1
        self._flush_events(beh["id"], events, self.revision)
        decision = self._return_decision(beh, profile)
        beh["last_decision"] = _clone(decision)
        return _clone(decision)

    def get_decision(self, behavior_id):
        beh = self._behaviors.get(behavior_id)
        if beh is None:
            return _fail("unknown_behavior", "id", "unknown behavior")
        return _clone(beh["last_decision"])

    def get_view(self, behavior_id):
        b = self._behaviors.get(behavior_id)
        if b is None:
            return None
        return self._view(b, self._profiles[b["profile_id"]])

    def list_views(self):
        return self.list_behaviors()

    def get_summary(self):
        states = {s: 0 for s in STATES}
        for b in self._behaviors.values():
            states[b["state"]] = states.get(b["state"], 0) + 1
        return {
            "profile_count": len(self._profiles),
            "behavior_count": len(self._behaviors),
            "states": states,
            "revision": self.revision,
            "events_total": self.events_total,
            "pending_events": len(self._events),
            "dropped_events": self.dropped_events,
            "tick_calls": self.tick_calls,
            "failed_ticks": self.failed_ticks,
        }

    def _snapshot_behavior(self, beh):
        out = {}
        for k in SNAPSHOT_BEHAVIOR_KEYS:
            out[k] = _clone(beh[k])
        return out

    def export_snapshot(self, behavior_id=None):
        if behavior_id is not None:
            beh = self._behaviors.get(behavior_id)
            if beh is None:
                return _fail("unknown_behavior", "id", "unknown behavior")
            selected = [beh]
        else:
            selected = list(self._behaviors.values())
        return {
            "schema": SNAPSHOT_SCHEMA, "version": VERSION,
            "revision": self.revision,
            "profiles": [_clone(p) for p in self._profiles.values()],
            "behaviors": [self._snapshot_behavior(b) for b in selected],
        }

    def import_snapshot(self, snapshot):
        def bad(field, msg):
            return _fail("invalid_snapshot", field, msg)

        if not _is_dict(snapshot):
            return bad("snapshot", "snapshot must be object")
        if snapshot.get("schema") != SNAPSHOT_SCHEMA:
            return bad("schema", "must be " + SNAPSHOT_SCHEMA)
        for k in snapshot.keys():
            if k not in ("schema", "version", "revision", "profiles", "behaviors"):
                return bad(k, "unknown snapshot field")
        if not isinstance(snapshot.get("profiles"), list):
            return bad("profiles", "profiles must be array")
        if not isinstance(snapshot.get("behaviors"), list):
            return bad("behaviors", "behaviors must be array")
        snap_rev = snapshot.get("revision", 0)
        if not _is_int(snap_rev) or snap_rev < 0:
            return bad("revision", "revision must be integer >= 0")
        profiles_raw = snapshot["profiles"]
        behaviors_raw = snapshot["behaviors"]
        if len(profiles_raw) > self.config["max_profiles"]:
            return bad("profiles", "profile limit exceeded")
        if len(behaviors_raw) > self.config["max_behaviors"]:
            return bad("behaviors", "behavior limit exceeded")
        profiles_map = {}
        for i, praw in enumerate(profiles_raw):
            prof, err = _normalize_profile(praw, self.config["strict_unknown_fields"])
            if err:
                return bad("profiles[%d]" % i, err.get("message") or err.get("error"))
            if prof["id"] in profiles_map:
                return bad("profiles[%d].id" % i, "duplicate profile id")
            profiles_map[prof["id"]] = prof
        behaviors_map = {}
        for i, raw in enumerate(behaviors_raw):
            base = "behaviors[%d]" % i
            if not _is_dict(raw):
                return bad(base, "behavior snapshot must be object")
            for k in raw.keys():
                if k not in SNAPSHOT_BEHAVIOR_KEYS:
                    return bad(base + "." + k, "unknown field")
            for k in SNAPSHOT_BEHAVIOR_KEYS:
                if k not in raw:
                    return bad(base + "." + k, "missing field")
            if not _is_str(raw["id"]):
                return bad(base + ".id", "id must be non-empty string")
            bid = raw["id"]
            if bid in behaviors_map:
                return bad(base + ".id", "duplicate behavior id")
            if not _is_str(raw["profile_id"]) or raw["profile_id"] not in profiles_map:
                return bad(base + ".profile_id", "profile not found in snapshot")
            home, err = _validate_position(raw["home"], base + ".home")
            if err:
                return bad(err.get("field") or base + ".home", err.get("message"))
            position, err = _validate_position(raw["position"], base + ".position")
            if err:
                return bad(err.get("field") or base + ".position", err.get("message"))
            facing, err = _normalize_facing(raw["facing"], base + ".facing")
            if err:
                return bad(err.get("field") or base + ".facing", err.get("message"))
            if raw["state"] not in STATES:
                return bad(base + ".state", "unknown state")
            for k in ("target_id", "alert_target_id", "help_called_for",
                      "noticed_target_id", "heard_target_id"):
                if raw[k] is not None and not _is_str(raw[k]):
                    return bad(base + "." + k, "must be non-empty string or null")
            if raw["phase_tag"] is not None and not _is_str(raw["phase_tag"]):
                return bad(base + ".phase_tag", "phase_tag must be non-empty string or null")
            lkp = raw["last_known_position"]
            if lkp is not None:
                lkp, err = _validate_position(lkp, base + ".last_known_position")
                if err:
                    return bad(err.get("field") or base + ".last_known_position", err.get("message"))
            pg = raw["patrol_goal"]
            if pg is not None:
                pg, err = _validate_position(pg, base + ".patrol_goal")
                if err:
                    return bad(err.get("field") or base + ".patrol_goal", err.get("message"))
            tt_raw = raw["threat_table"]
            if not _is_dict(tt_raw):
                return bad(base + ".threat_table", "threat_table must be object")
            threat_table = {}
            for tid, val in tt_raw.items():
                if not _is_str(tid):
                    return bad(base + ".threat_table", "target id must be non-empty string")
                if not _is_num(val) or val <= 0:
                    return bad(base + ".threat_table." + tid, "threat must be finite number > 0")
                threat_table[tid] = float(val)
            for k in ("alert_remaining", "lost_elapsed", "wait_remaining", "search_remaining"):
                if not _is_num(raw[k]) or raw[k] < 0:
                    return bad(base + "." + k, "must be finite number >= 0")
            if not _is_int(raw["patrol_index"]) or raw["patrol_index"] < 0:
                return bad(base + ".patrol_index", "must be integer >= 0")
            if not _is_int(raw["patrol_dir"]) or raw["patrol_dir"] not in (1, -1):
                return bad(base + ".patrol_dir", "must be 1 or -1")
            if not _is_bool(raw["patrol_reached"]):
                return bad(base + ".patrol_reached", "must be boolean")
            sel_override = raw["selector_override"]
            if sel_override is not None:
                sel_override, err = _normalize_selector(
                    sel_override, base + ".selector_override", "invalid_snapshot")
                if err:
                    return err
            if not _is_int(raw["revision"]) or raw["revision"] < 0:
                return bad(base + ".revision", "must be integer >= 0")
            if not _is_int(raw["tick_count"]) or raw["tick_count"] < 0:
                return bad(base + ".tick_count", "must be integer >= 0")
            if not _is_dict(raw["meta"]):
                return bad(base + ".meta", "meta must be object")
            if raw["last_decision"] is not None and not _is_dict(raw["last_decision"]):
                return bad(base + ".last_decision", "last_decision must be object or null")
            beh = {
                "id": bid, "profile_id": raw["profile_id"],
                "home": home, "position": position, "facing": facing,
                "state": raw["state"], "target_id": raw["target_id"],
                "alert_target_id": raw["alert_target_id"],
                "last_known_position": lkp, "threat_table": threat_table,
                "help_called_for": raw["help_called_for"],
                "alert_remaining": float(raw["alert_remaining"]),
                "lost_elapsed": float(raw["lost_elapsed"]),
                "wait_remaining": float(raw["wait_remaining"]),
                "search_remaining": float(raw["search_remaining"]),
                "patrol_index": int(raw["patrol_index"]),
                "patrol_dir": int(raw["patrol_dir"]),
                "patrol_goal": pg, "patrol_reached": raw["patrol_reached"],
                "noticed_target_id": raw["noticed_target_id"],
                "heard_target_id": raw["heard_target_id"],
                "phase_tag": raw["phase_tag"], "selector_override": sel_override,
                "revision": int(raw["revision"]), "tick_count": int(raw["tick_count"]),
                "meta": _clone(raw["meta"]),
                "last_decision": _clone(raw["last_decision"]),
            }
            behaviors_map[bid] = beh
        self._profiles = profiles_map
        self._behaviors = behaviors_map
        self._events = []
        self.revision = int(snap_rev)
        self.events_total = 0
        self.dropped_events = 0
        self.tick_calls = 0
        self.failed_ticks = 0
        return {"ok": True, "profile_count": len(profiles_map),
                "behavior_count": len(behaviors_map), "revision": self.revision}

    def drain_events(self):
        out = _clone(self._events)
        self._events = []
        return out

    def reset_runtime(self):
        self._behaviors = {}
        self._events = []
        self.revision = 0
        self.events_total = 0
        self.dropped_events = 0
        self.tick_calls = 0
        self.failed_ticks = 0
        return self

    def reset(self):
        self._profiles = {}
        self._los_provider = None
        self._path_provider = None
        return self.reset_runtime()


def create_enemy_behavior_system(config=None):
    return EnemyBehaviorSystem(config)


# ------------------------------------------------------------ presets
def create_default_profiles():
    raw = [
        {
            "id": "skeleton_active", "name": "骷髅战士（主动）", "initiative": "active",
            "alert_radius": 220.0, "chase_radius": 380.0, "attack_range": 46.0,
            "alert_delay": 0.35, "forget_delay": 1.2, "provoke_on_damage": True,
            "team": "monster", "patrol": {"mode": "radius", "radius": 90.0, "wait_seconds": 1.5},
            "tags": ["preset", "melee"], "meta": {"render": "skeleton"},
        },
        {
            "id": "skeleton_elite_active", "name": "骷髅精英（主动）", "initiative": "active",
            "alert_radius": 240.0, "chase_radius": 460.0, "leash_radius": 420.0,
            "attack_range": 54.0, "alert_delay": 0.4, "forget_delay": 1.5,
            "provoke_on_damage": True, "team": "monster",
            "patrol": {"mode": "radius", "radius": 90.0, "wait_seconds": 1.2},
            "tags": ["preset", "elite"], "meta": {"render": "skeleton_elite"},
        },
        {
            "id": "cave_bat_passive", "name": "洞穴蝙蝠（被动）", "initiative": "passive",
            "alert_radius": 160.0, "chase_radius": 280.0, "leash_radius": 260.0,
            "attack_range": 34.0, "alert_delay": 0.6, "forget_delay": 2.0,
            "provoke_on_damage": True, "team": "monster",
            "patrol": {
                "mode": "route", "loop": "pingpong", "wait_seconds": 0.8, "start_index": 0,
                "route": [
                    {"x": 120.0, "y": 120.0}, {"x": 280.0, "y": 120.0},
                    {"x": 280.0, "y": 224.0}, {"x": 120.0, "y": 224.0},
                ],
            },
            "tags": ["preset", "patrol"], "meta": {"render": "bat"},
        },
        {
            "id": "training_dummy_static", "name": "训练木桩（被动）", "initiative": "passive",
            "alert_radius": 80.0, "chase_radius": 120.0, "attack_range": None,
            "alert_delay": 0.0, "forget_delay": 0.0, "provoke_on_damage": False,
            "team": "monster", "patrol": {"mode": "none"},
            "tags": ["preset", "dummy"], "meta": {"render": "dummy"},
        },
    ]
    out = []
    for r in raw:
        p, err = _normalize_profile(r, True)
        if err:
            raise EnemyBehaviorError(err["error"], err.get("field"), err.get("message"))
        out.append(p)
    return out


# ------------------------------------------------------------ legacy helper
def from_legacy_monster(monster_def, options=None):
    def bad(field, msg):
        return _fail("invalid_legacy_definition", field, msg)
    if not _is_dict(monster_def):
        return bad("monsterDef", "monsterDef must be object")
    if options is None:
        options = {}
    if not _is_dict(options):
        return bad("options", "options must be object")
    mid = monster_def.get("id")
    if not _is_str(mid):
        return bad("id", "monster id must be non-empty string")
    ai = monster_def.get("ai", "chaser")
    if ai not in ("chaser", "dummy"):
        return bad("ai", "ai must be chaser or dummy")
    aggro = monster_def.get("aggro_range", 160.0)
    if not _is_num(aggro) or aggro <= 0:
        return bad("aggro_range", "aggro_range must be finite number > 0")
    patrol_radius = monster_def.get("patrol_radius", 0.0)
    if not _is_num(patrol_radius) or patrol_radius < 0:
        return bad("patrol_radius", "patrol_radius must be finite number >= 0")
    attack_range = None
    if "attack_range" in monster_def and monster_def["attack_range"] is not None:
        at = monster_def["attack_range"]
        if not _is_num(at) or at <= 0:
            return bad("attack_range", "attack_range must be finite number > 0")
        attack_range = float(at)
    pid = options.get("profile_id", mid + "_legacy")
    if not _is_str(pid):
        return bad("profile_id", "profile_id must be non-empty string")
    name = monster_def.get("name", "")
    if not isinstance(name, str):
        return bad("name", "name must be string")
    if ai == "dummy":
        alert_radius = float(max(float(aggro), 1.0))
        profile = {
            "id": pid, "name": name, "initiative": "passive",
            "alert_radius": alert_radius, "chase_radius": alert_radius * 1.5,
            "leash_radius": None, "attack_range": attack_range,
            "alert_delay": 0.0, "forget_delay": 0.0, "provoke_on_damage": False,
            "team": None, "patrol": {"mode": "none"},
            "tags": ["legacy"], "meta": {"legacy_ai": "dummy"},
        }
    else:
        alert_radius = float(aggro)
        profile = {
            "id": pid, "name": name, "initiative": "active",
            "alert_radius": alert_radius, "chase_radius": alert_radius * 1.5,
            "leash_radius": None, "attack_range": attack_range,
            "alert_delay": 0.0, "forget_delay": 0.0, "provoke_on_damage": True,
            "team": None,
            "patrol": ({"mode": "radius", "radius": float(patrol_radius), "wait_seconds": 0.0}
                       if patrol_radius > 0 else {"mode": "none"}),
            "tags": ["legacy"], "meta": {"legacy_ai": "chaser"},
        }
    prof, err = _normalize_profile(profile, True)
    if err:
        return bad(err.get("field", "profile"), err.get("message", "invalid profile"))
    return prof


def from_legacy_behavior(monster_def, options=None):
    if options is None:
        options = {}
    if not _is_dict(options):
        return _fail("invalid_legacy_definition", "options", "options must be object")
    opts = {}
    if "profile_id" in options:
        opts["profile_id"] = options["profile_id"]
    prof = from_legacy_monster(monster_def, opts)
    if isinstance(prof, dict) and prof.get("ok") is False:
        return prof
    if not _is_dict(monster_def):
        return _fail("invalid_legacy_definition", "monsterDef", "monsterDef must be object")
    bid = options.get("behavior_id", monster_def.get("id"))
    if not _is_str(bid):
        return _fail("invalid_behavior", "behavior_id", "behavior_id must be non-empty string")
    if "home" not in options:
        return _fail("invalid_behavior", "home", "home is required")
    home, err = _validate_position(options["home"], "home")
    if err:
        return err
    pos_raw = options.get("position")
    if pos_raw is None:
        position = _clone(home)
    else:
        position, err = _validate_position(pos_raw, "position")
        if err:
            return err
    meta = options.get("meta", {})
    if not _is_dict(meta):
        return _fail("invalid_behavior", "meta", "meta must be object")
    init = {"id": bid, "profile_id": prof["id"], "home": home,
            "position": position, "meta": _clone(meta)}
    return {"ok": True, "profile": prof, "behavior_id": bid, "init": init}


# ------------------------------------------------------------ deterministic demo
def demo_run():
    """确定性演示：双核同输入同输出，用于 Python/Node 对拍。"""
    sys = create_enemy_behavior_system()
    profiles = {p["id"]: p for p in create_default_profiles()}
    for p in profiles.values():
        sys.register_profile(p)

    def spawn(pid, bid, home, **kw):
        raw = {"id": bid, "profile_id": pid, "home": home}
        raw.update(kw)
        return sys.create_behavior(raw)["id"]

    out = {"profiles": list(profiles.keys()), "cases": {}, "events": {}}
    # 1) 主动怪：idle/radius 巡逻 → alert → chase → attack_range
    sys.reset_runtime()
    sys.register_profile(profiles["skeleton_active"])
    bid = spawn("skeleton_active", "sk1", {"x": 0.0, "y": 0.0})
    seq = []
    # 把玩家放在警戒圈内但 > attack_range；进入 alert 当帧不扣反应计时
    res = sys.tick(bid, 0.2, [{"id": "player", "x": 100.0, "y": 0.0}])
    seq.append(["enter_alert", res["mode"], res["reason"], res["alert_target_id"]])
    res = sys.tick(bid, 0.2, [{"id": "player", "x": 100.0, "y": 0.0}])
    seq.append(["alert_wait", res["mode"], res["reason"], res["alert_target_id"]])
    res = sys.tick(bid, 0.2, [{"id": "player", "x": 100.0, "y": 0.0}])
    seq.append(["lock", res["mode"], res["reason"], res["target_id"]])
    sys.set_position(bid, {"x": 60.0, "y": 0.0})
    res = sys.tick(bid, 0.1, [{"id": "player", "x": 100.0, "y": 0.0}])
    seq.append(["attack_range", res["mode"], res["reason"], res["in_attack_range"]])
    ev = sys.drain_events()
    out["cases"]["active"] = {
        "seq": seq, "events": [e["type"] for e in ev], "summary": sys.get_summary(),
    }
    # 2) 被动怪：route 巡逻 → 被动 noticed → 挑衅 → chase → leash 脱战 → 回家恢复巡逻
    sys.reset_runtime()
    sys.register_profile(profiles["cave_bat_passive"])
    bid = spawn("cave_bat_passive", "bat1", {"x": 120.0, "y": 120.0})
    out["cases"]["passive"] = {}
    # 玩家在警戒圈内
    d1 = sys.tick(bid, 0.2, [{"id": "player", "x": 210.0, "y": 120.0}])
    ev1 = sys.drain_events()
    out["cases"]["passive"]["noticed"] = {"mode": d1["mode"], "alert": d1["alert_target_id"],
                                          "events": [e["type"] for e in ev1]}
    # 超时回巡逻（0.2 后剩 0.4，再 0.5 归零）
    sys.tick(bid, 0.2, [{"id": "player", "x": 210.0, "y": 120.0}])
    sys.drain_events()
    d2 = sys.tick(bid, 0.5, [{"id": "player", "x": 210.0, "y": 120.0}])
    ev2 = sys.drain_events()
    out["cases"]["passive"]["timeout"] = {"mode": d2["mode"], "reason": d2["reason"],
                                          "events": [e["type"] for e in ev2]}
    # 玩家离开再靠近，然后被挑衅（on_damaged）
    sys.tick(bid, 0.1, [{"id": "player", "x": 900.0, "y": 900.0}])
    sys.drain_events()
    sys.tick(bid, 0.1, [{"id": "player", "x": 210.0, "y": 120.0}])
    sys.drain_events()
    provoke = sys.on_damaged(bid, {"id": "player", "x": 210.0, "y": 120.0})
    out["cases"]["passive"]["provoke"] = {
        "provoked": provoke["provoked"], "mode": provoke["decision"]["mode"],
        "reason": provoke["decision"]["reason"],
        "events": [e["type"] for e in sys.drain_events()],
    }
    # 拉到 leash 外
    sys.set_position(bid, {"x": 120.0, "y": 400.0})
    chase_ev = sys.tick(bid, 0.1, [{"id": "player", "x": 210.0, "y": 120.0}])
    ev3 = sys.drain_events()
    out["cases"]["passive"]["leash"] = {
        "mode": chase_ev["mode"], "reason": chase_ev["reason"],
        "events": [e["type"] for e in ev3],
        "payloads": [e["payload"] for e in ev3],
    }
    # 回家 -> home_reached -> 巡逻
    sys.set_position(bid, {"x": 120.0, "y": 120.0})
    home = sys.tick(bid, 0.1, [{"id": "player", "x": 900.0, "y": 900.0}])
    ev4 = sys.drain_events()
    out["cases"]["passive"]["home"] = {
        "mode": home["mode"], "reason": home["reason"], "events": [e["type"] for e in ev4],
    }
    # 3) 训练木桩：不挑衅
    sys.reset_runtime()
    sys.register_profile(profiles["training_dummy_static"])
    bid = spawn("training_dummy_static", "dummy1", {"x": 0.0, "y": 0.0})
    dummy_hit = sys.on_damaged(bid, {"id": "player", "x": 10.0, "y": 0.0})
    out["cases"]["dummy"] = {"provoked": dummy_hit["provoked"], "reason": dummy_hit["reason"],
                             "events": [e["type"] for e in sys.drain_events()]}
    # 4) 旧定义兼容映射
    legacy = from_legacy_monster({"id": "mob1", "name": "旧怪", "ai": "chaser",
                                  "aggro_range": 100.0, "patrol_radius": 30.0,
                                  "attack_range": 20.0})
    out["cases"]["legacy"] = {
        "id": legacy["id"], "initiative": legacy["initiative"],
        "alert_radius": legacy["alert_radius"], "chase_radius": legacy["chase_radius"],
        "attack_range": legacy["attack_range"], "patrol_mode": legacy["patrol"]["mode"],
        "patrol_radius": legacy["patrol"]["radius"], "provoke": legacy["provoke_on_damage"],
    }
    # 5) P1 视锥视野
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_cone", "name": "视锥怪", "initiative": "active",
        "alert_radius": 200.0, "chase_radius": 300.0, "attack_range": 30.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"},
        "perception": {"shape": "cone", "fov_degrees": 90.0, "requires_los": False},
    })
    bid = spawn("p1_cone", "cone1", {"x": 0.0, "y": 0.0}, facing={"x": 1.0, "y": 0.0})
    d_out = sys.tick(bid, 0.1, [{"id": "player", "x": 50.0, "y": 60.0}])
    d_in = sys.tick(bid, 0.1, [{"id": "player", "x": 50.0, "y": 30.0}])
    out["cases"]["p1_fov"] = {
        "outside": [d_out["mode"], d_out["reason"]],
        "inside": [d_in["mode"], d_in["reason"], d_in["target_id"]],
        "facing": sys.get_view(bid)["facing"],
    }
    # 6) P1 仇恨表与目标切换
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_threat", "name": "仇恨怪", "initiative": "active",
        "alert_radius": 200.0, "chase_radius": 300.0, "attack_range": 20.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"},
        "threat_table": {"enabled": True, "switch_ratio": 1.2, "decay_per_second": 0.0},
    })
    bid = spawn("p1_threat", "th1", {"x": 0.0, "y": 0.0})
    sys.force_target(bid, {"id": "A", "x": 10.0, "y": 0.0})
    sys.drain_events()
    sys.add_threat(bid, "B", 10.0)
    sw = sys.tick(bid, 0.1, [{"id": "A", "x": 10.0, "y": 0.0},
                             {"id": "B", "x": 15.0, "y": 0.0}])
    sw_ev = sys.drain_events()
    out["cases"]["p1_threat"] = {
        "target": sw["target_id"], "mode": sw["mode"], "reason": sw["reason"],
        "table": sys.get_threat_table(bid),
        "events": [e["type"] for e in sw_ev],
        "switch_reason": sw_ev[-1]["payload"].get("reason") if sw_ev else None,
    }
    # 7) P1 群体呼叫
    sys.reset_runtime()
    for pid, extra in [
        ("p1_caller", {"social_aggro": {"enabled": True, "radius": 150.0}}),
        ("p1_ally", {}),
        ("p1_other_team", {"team": "hero"}),
    ]:
        raw = {
            "id": pid, "name": pid, "initiative": "active",
            "alert_radius": 200.0, "chase_radius": 300.0, "attack_range": 20.0,
            "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
            "team": "monster", "patrol": {"mode": "none"},
        }
        raw.update(extra)
        sys.register_profile(raw)
    spawn("p1_caller", "c1", {"x": 0.0, "y": 0.0})
    spawn("p1_ally", "a1", {"x": 50.0, "y": 0.0})
    spawn("p1_ally", "a2", {"x": 400.0, "y": 0.0})
    spawn("p1_other_team", "a3", {"x": 60.0, "y": 0.0})
    sys.drain_events()
    sc = sys.tick("c1", 0.1, [{"id": "player", "x": 60.0, "y": 0.0}])
    sc_ev = sys.drain_events()
    call = [e for e in sc_ev if e["type"] == "call_for_help"]
    out["cases"]["p1_social"] = {
        "caller": [sc["mode"], sc["target_id"]],
        "events": [e["type"] for e in sc_ev],
        "helpers": call[0]["payload"]["helpers"] if call else [],
        "ally": [sys.get_view("a1")["state"], sys.get_view("a1")["target_id"]],
        "far": sys.get_view("a2")["state"],
        "other_team": sys.get_view("a3")["state"],
    }
    # 8) P1 听觉/潜行 + investigate/search/return
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_listener", "name": "听觉怪", "initiative": "active",
        "alert_radius": 80.0, "chase_radius": 300.0, "attack_range": 20.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"},
        "perception": {"shape": "circle", "hearing_radius": 150.0},
        "search": {"enabled": True, "duration": 1.0},
    })
    bid = spawn("p1_listener", "li1", {"x": 0.0, "y": 0.0})
    quiet = sys.tick(bid, 0.1, [{"id": "runner", "x": 120.0, "y": 0.0,
                                 "noise_level": 0.0, "stealth": 0.0}])
    stealthy = sys.tick(bid, 0.1, [{"id": "runner", "x": 120.0, "y": 0.0,
                                    "noise_level": 1.0, "stealth": 5.0}])
    heard = sys.tick(bid, 0.1, [{"id": "runner", "x": 120.0, "y": 0.0,
                                 "noise_level": 1.0, "stealth": 0.0}])
    ev_heard = sys.drain_events()
    out["cases"]["p1_hearing"] = {
        "quiet": [quiet["mode"], quiet["reason"]],
        "stealthy": [stealthy["mode"], stealthy["reason"]],
        "heard": [heard["mode"], heard["reason"], heard["move_goal"]],
        "noise_events": [e["type"] for e in ev_heard],
        "noise_payload": ev_heard[0]["payload"] if ev_heard else None,
    }
    sys.set_position(bid, {"x": 120.0, "y": 0.0})
    arrived = sys.tick(bid, 0.1, [])
    ev_arr = sys.drain_events()
    out["cases"]["p1_hearing"]["arrived"] = [arrived["mode"], arrived["reason"],
                                              sys.get_view(bid)["timers"]["search_remaining"]]
    out["cases"]["p1_hearing"]["arrived_events"] = [e["type"] for e in ev_arr]
    sys.tick(bid, 0.5, [])
    sys.drain_events()
    done = sys.tick(bid, 0.5, [])
    ev_done = sys.drain_events()
    out["cases"]["p1_hearing"]["timeout"] = [done["mode"], done["reason"],
                                              sys.get_view(bid)["state"]]
    out["cases"]["p1_hearing"]["timeout_events"] = [e["type"] for e in ev_done]
    # 失联后回最后目击点搜索（search.enabled）
    sys.set_position(bid, {"x": 0.0, "y": 0.0})
    sys.force_target(bid, {"id": "runner", "x": 40.0, "y": 0.0})
    sys.drain_events()
    lost = sys.tick(bid, 0.5, [])
    ev_lost = sys.drain_events()
    out["cases"]["p1_hearing"]["lost_search"] = {
        "mode": lost["mode"], "reason": lost["reason"],
        "goal": lost["move_goal"], "events": [e["type"] for e in ev_lost],
    }
    # 9) P1 目标优先级槽
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_selector", "name": "选目标怪", "initiative": "active",
        "alert_radius": 200.0, "chase_radius": 300.0, "attack_range": 20.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"},
        "target_selector": {"mode": "tag_priority", "tag_order": ["healer", "dps"]},
    })
    sys.register_profile({
        "id": "p1_selector_threat", "name": "仇恨选目标", "initiative": "active",
        "alert_radius": 200.0, "chase_radius": 300.0, "attack_range": 20.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"},
        "threat_table": {"enabled": True, "switch_ratio": 1.2, "decay_per_second": 0.0},
        "target_selector": {"mode": "highest_threat"},
    })
    spawn("p1_selector", "sel1", {"x": 0.0, "y": 0.0})
    sel_targets = [
        {"id": "tank", "x": 20.0, "y": 0.0, "tags": ["tank"]},
        {"id": "dps", "x": 40.0, "y": 0.0, "tags": ["dps"]},
        {"id": "healer", "x": 80.0, "y": 0.0, "tags": ["healer"]},
    ]
    sel_tag = sys.tick("sel1", 0.1, sel_targets)
    spawn("p1_selector", "sel2", {"x": 300.0, "y": 0.0})
    sys.set_target_selector("sel2", {"mode": "lowest_hp"})
    hp_targets = [
        {"id": "near_high", "x": 310.0, "y": 0.0, "hp": 80.0},
        {"id": "far_low", "x": 340.0, "y": 0.0, "hp": 20.0},
    ]
    sel_hp = sys.tick("sel2", 0.1, hp_targets)
    spawn("p1_selector_threat", "sel3", {"x": 1000.0, "y": 0.0})
    sys.add_threat("sel3", "th_high", 5.0)
    sys.add_threat("sel3", "th_low", 1.0)
    sel_threat = sys.tick("sel3", 0.1, [
        {"id": "th_low", "x": 1010.0, "y": 0.0},
        {"id": "th_high", "x": 1050.0, "y": 0.0},
    ])
    bad_sel = sys.set_target_selector("sel1", {"mode": "tag_priority", "tag_order": []})
    out["cases"]["p1_selector"] = {
        "tag": sel_tag["target_id"], "lowest_hp": sel_hp["target_id"],
        "highest_threat": sel_threat["target_id"],
        "bad_error": [bad_sel.get("error"), bad_sel.get("field")],
        "view_selector": sys.get_view("sel2")["target_selector"],
    }
    # 10) P1 Boss 阶段 set_profile
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_boss1", "name": "Boss 一阶段", "initiative": "active",
        "alert_radius": 200.0, "chase_radius": 400.0, "attack_range": 30.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"}, "phase_tag": "phase1",
    })
    sys.register_profile({
        "id": "p1_boss2", "name": "Boss 二阶段", "initiative": "active",
        "alert_radius": 260.0, "chase_radius": 500.0, "attack_range": 40.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"}, "phase_tag": "phase2",
    })
    spawn("p1_boss1", "boss1", {"x": 0.0, "y": 0.0})
    sys.tick("boss1", 0.1, [{"id": "player", "x": 50.0, "y": 0.0}])
    sys.drain_events()
    v_before = sys.get_view("boss1")
    sw = sys.set_profile("boss1", "p1_boss2", {"phase_tag": "phase2_enraged"})
    sw_ev = sys.drain_events()
    v_after = sys.get_view("boss1")
    boss_hit = sys.tick("boss1", 0.1, [{"id": "player", "x": 50.0, "y": 0.0}])
    out["cases"]["p1_boss"] = {
        "before": [v_before["profile_id"], v_before["phase_tag"], v_before["state"]],
        "after": [v_after["profile_id"], v_after["phase_tag"], v_after["state"]],
        "events": [e["type"] for e in sw_ev],
        "switched": sw["phase_tag"], "next_target": boss_hit["target_id"],
        "bad_profile": sys.set_profile("boss1", "nope").get("error"),
        "bad_phase": sys.set_profile("boss1", "p1_boss2", {"phase_tag": 1}).get("error"),
    }
    # 11) P1 快照导入导出
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_snap", "name": "快照怪", "initiative": "passive",
        "alert_radius": 150.0, "chase_radius": 260.0, "attack_range": 20.0,
        "alert_delay": 0.2, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "radius", "radius": 30.0, "wait_seconds": 0.5},
        "perception": {"shape": "circle", "hearing_radius": 90.0},
        "search": {"enabled": True, "duration": 1.5},
        "threat_table": {"enabled": True},
        "target_selector": {"mode": "lowest_hp"},
    })
    spawn("p1_snap", "snap1", {"x": 0.0, "y": 0.0})
    sys.tick("snap1", 0.1, [{"id": "p", "x": 30.0, "y": 0.0}])
    sys.add_threat("snap1", "p", 2.0)
    snap = sys.export_snapshot()
    sys2 = create_enemy_behavior_system()
    imp = sys2.import_snapshot(snap)
    view_eq = sys.get_view("snap1") == sys2.get_view("snap1")
    d1 = sys.tick("snap1", 0.1, [{"id": "p", "x": 35.0, "y": 0.0}])
    d2 = sys2.tick("snap1", 0.1, [{"id": "p", "x": 35.0, "y": 0.0}])
    bad_snap = sys2.import_snapshot({"schema": "bad"})
    out["cases"]["p1_snapshot"] = {
        "schema": snap["schema"], "import_ok": imp["ok"],
        "profile_count": imp["profile_count"], "behavior_count": imp["behavior_count"],
        "view_equal": view_eq, "next_equal": d1 == d2,
        "bad_error": bad_snap.get("error"),
    }
    # 12) P1 巡逻路点事件
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_patrol", "name": "巡逻怪", "initiative": "passive",
        "alert_radius": 50.0, "chase_radius": 100.0, "attack_range": 10.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster",
        "patrol": {"mode": "route", "loop": "pingpong", "wait_seconds": 0.0,
                   "route": [{"x": 20.0, "y": 0.0}, {"x": 40.0, "y": 0.0}]},
    })
    spawn("p1_patrol", "pat1", {"x": 0.0, "y": 0.0})
    sys.set_position("pat1", {"x": 20.0, "y": 0.0})
    pat_tick = sys.tick("pat1", 0.1, [])
    pat_ev = sys.drain_events()
    out["cases"]["p1_patrol"] = {
        "index": pat_tick["tick_count"], "mode": pat_tick["mode"],
        "goal": pat_tick["move_goal"],
        "events": [e["type"] for e in pat_ev],
        "payload": pat_ev[0]["payload"] if pat_ev else None,
    }
    # 13) P1 寻路槽 path_provider
    sys.reset_runtime()
    sys.register_profile({
        "id": "p1_path", "name": "寻路怪", "initiative": "active",
        "alert_radius": 200.0, "chase_radius": 300.0, "attack_range": 20.0,
        "alert_delay": 0.0, "forget_delay": 0.5, "provoke_on_damage": True,
        "team": "monster", "patrol": {"mode": "none"},
    })
    spawn("p1_path", "path1", {"x": 0.0, "y": 0.0})
    sys.set_path_provider(lambda a, b: [a, {"x": (a["x"] + b["x"]) / 2.0, "y": a["y"] + 10.0}, b])
    path_dec = sys.tick("path1", 0.1, [{"id": "player", "x": 60.0, "y": 0.0}])
    sys.set_path_provider(None)
    path_none = sys.tick("path1", 0.1, [{"id": "player", "x": 60.0, "y": 0.0}])
    out["cases"]["p1_path"] = {
        "path": path_dec["path"], "goal": path_dec["move_goal"],
        "no_provider": path_none["path"],
        "bad_error": sys.set_path_provider("x").get("error"),
    }
    out["summary"] = sys.get_summary()
    return out


if __name__ == "__main__":
    import json
    print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True, indent=2))