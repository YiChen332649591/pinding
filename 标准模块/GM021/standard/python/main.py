#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM021 角色动作状态机（移动、跳跃、攻击、受击、倒地与死亡通用模板）· v0.1.0 标准核心（Python）

接口：actor.action / actor.action.view（IF-059 / IF-060）
职责：纯数据动作状态机 + 动作帧窗口内核。动作集登记、角色绑定、请求 / 优先级 / 打断 /
      取消窗口 / 无敌帧 / 霸体窗口、输入缓冲、帧推进 / 循环 / 帧事件、朝向与移动许可、
      只读快照 / 事件 / 摘要。
边界：不移动 / 不物理 / 不碰撞 / 不寻路 / 不命中判定 / 不伤害 / 不渲染 / 不监听输入 /
      不持久化 / 不联机 / 不做 3D / 骨骼；requires=[]。

冻结口径（与 JS 双核一致）：
- 运行期错误统一返回结构化 dict：{ok: False, error: code, ...}；request_action 正常拒绝返回
  {ok: False, accepted: False, buffered: ..., reason: ..., error?: ...}，不抛异常。
- 构造配置 / create_default_action_set 参数非法抛 ActorActionError(code=...)。
- 事件信封 {seq, type, revision, actor_id, payload}，payload 内含 actor_id。
- 切换事件顺序（涉及旧窗口时）：
  window_exited(旧活跃窗口) → action_finished(cancelled，若旧动作未完成) → state_changed →
  action_started → 第 0 帧 frame_event（定义顺序）→ window_entered(第 0 帧活跃窗口 tags[])。
- tick 推进帧边界事件顺序：frame_changed → frame_event → window_exited → window_entered。
- once_return 播完：旧末帧活跃窗口 window_exited → action_finished(completed) →
  state_changed(auto) → action_started(auto) → 新动作第 0 帧 frame_event → window_entered；
  剩余 dt 丢弃；保留输入缓冲。
- once_hold 播完停在最后一帧，completed=true，仅发一次 action_finished(completed)；
  窗口仍按 frame_index 判定（末帧窗口保持活跃），后续 tick 不再发事件。
- 多窗口同时进入 / 离开合并为一条 window_entered / window_exited，tags 按窗口定义顺序。
"""
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:actor-action"
MODULE_CODE = "GM021"
MODULE_NAME = "角色动作状态机（移动、跳跃、攻击、受击、倒地与死亡通用模板）"
VERSION = "0.1.0"
PROVIDES = ["actor.action", "actor.action.view"]
REQUIRES = []

CONFIG_SCHEMA = "gameplug.actor_action_config/1.0"
VIEW_SCHEMA = "gameplug.actor_action_view/1.0"

CATEGORIES = ["locomotion", "airborne", "attack", "reaction", "downed", "dead", "other"]
LOOP_MODES = ["loop", "once_return", "once_hold"]
FACINGS = ["left", "right", "up", "down"]
EVENT_TYPES = [
    "state_changed",
    "action_started",
    "action_finished",
    "frame_changed",
    "frame_event",
    "window_entered",
    "window_exited",
    "action_buffered",
    "action_rejected",
    "action_buffer_expired",
]
FAIL_REASONS = [
    "invalid_config", "invalid_action_set", "invalid_action_def", "duplicate_action",
    "missing_default_state", "action_set_exists", "unknown_action_set", "action_set_in_use",
    "action_set_limit_reached", "invalid_actor", "unknown_state", "unknown_target",
    "actor_exists", "unknown_actor", "actor_limit_reached", "invalid_facing", "invalid_dt",
    "invalid_argument", "actor_dead", "super_armor", "action_locked",
]

DEFAULT_CONFIG = {
    "schema": CONFIG_SCHEMA,
    "max_action_sets": 64,
    "max_actors": 512,
    "max_events": 512,
    "default_fps": 12.0,
    "default_buffer_seconds": 0.15,
    "max_buffered": 1,
    "strict_unknown_fields": True,
}
CONFIG_KEYS = [
    "schema", "max_action_sets", "max_actors", "max_events", "default_fps",
    "default_buffer_seconds", "max_buffered", "strict_unknown_fields",
]
SET_KEYS = ["id", "name", "default_state", "states", "tags", "meta"]
ACTION_KEYS = [
    "id", "name", "category", "loop_mode", "frame_count", "fps", "frames", "priority",
    "interruptible", "windows", "frame_events", "next_state", "airborne", "can_move",
    "can_turn", "move_speed_scale", "tags", "meta",
]
WINDOW_KEYS = ["tag", "start_frame", "end_frame", "cancel_into", "invulnerable", "super_armor"]
FRAME_EVENT_KEYS = ["frame", "name", "payload"]
FRAME_KEYS = ["duration"]
BIND_KEYS = ["actor_id", "action_set_id", "initial_state", "facing", "meta"]
REQUEST_KEYS = ["force", "restart", "facing", "buffer", "source"]
FORCE_KEYS = ["facing", "source"]
FACING_OPTS_KEYS = ["force"]
DEFAULT_SET_KEYS = ["id", "name", "default_state", "tags", "meta", "include", "exclude", "overrides", "extra_states"]

EPS = 1e-9
_MISSING = object()


class ActorActionError(Exception):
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
            raise ActorActionError(code, field)
        return value
    if isinstance(value, list):
        return [_json_clone(v, code, "%s[%d]" % (field, i)) for i, v in enumerate(value)]
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if not isinstance(k, str):
                raise ActorActionError(code, field)
            out[k] = _json_clone(v, code, "%s.%s" % (field, k))
        return out
    raise ActorActionError(code, field)


def _json_object(value, code, field):
    if not _is_dict(value):
        raise ActorActionError(code, field)
    return _json_clone(value, code, field)


def _check_unknown(raw, allowed, code, field, strict):
    if not strict:
        return
    for k in raw.keys():
        if k not in allowed:
            raise ActorActionError(code, "%s.%s" % (field, k))


def _str_list(value, code, field):
    if not isinstance(value, list):
        raise ActorActionError(code, field)
    for i, item in enumerate(value):
        if not isinstance(item, str):
            raise ActorActionError(code, "%s[%d]" % (field, i))
    return list(value)


def _norm_config(raw):
    if raw is None:
        raw = {}
    if not _is_dict(raw):
        raise ActorActionError("invalid_config", "config")
    strict = True if "strict_unknown_fields" not in raw else raw["strict_unknown_fields"]
    if not _is_bool(strict):
        raise ActorActionError("invalid_config", "config.strict_unknown_fields")
    _check_unknown(raw, CONFIG_KEYS, "invalid_config", "config", strict)
    out = dict(DEFAULT_CONFIG)
    out["strict_unknown_fields"] = strict
    if "schema" in raw:
        if raw["schema"] != CONFIG_SCHEMA:
            raise ActorActionError("invalid_config", "config.schema")
        out["schema"] = CONFIG_SCHEMA
    for key in ("max_action_sets", "max_actors", "max_events", "max_buffered"):
        if key in raw:
            v = raw[key]
            if not _is_int(v) or v < 1:
                raise ActorActionError("invalid_config", "config." + key)
            out[key] = v
    if "default_fps" in raw:
        v = raw["default_fps"]
        if not _is_number(v) or v <= 0:
            raise ActorActionError("invalid_config", "config.default_fps")
        out["default_fps"] = float(v)
    if "default_buffer_seconds" in raw:
        v = raw["default_buffer_seconds"]
        if not _is_number(v) or v < 0:
            raise ActorActionError("invalid_config", "config.default_buffer_seconds")
        out["default_buffer_seconds"] = float(v)
    return out


def _norm_action(raw, idx, all_ids, cfg):
    field = "states[%d]" % idx
    strict = cfg["strict_unknown_fields"]
    code = "invalid_action_def"
    if not _is_dict(raw):
        raise ActorActionError(code, field)
    _check_unknown(raw, ACTION_KEYS, code, field, strict)
    # 1. id
    aid = raw.get("id")
    if not _is_nonempty_str(aid):
        raise ActorActionError(code, field + ".id")
    # 2. category
    category = raw.get("category", "other")
    if not isinstance(category, str) or category not in CATEGORIES:
        raise ActorActionError(code, field + ".category")
    # 3. loop_mode
    loop_mode = raw.get("loop_mode", "once_return")
    if not isinstance(loop_mode, str) or loop_mode not in LOOP_MODES:
        raise ActorActionError(code, field + ".loop_mode")
    if category == "dead" and loop_mode != "once_hold":
        raise ActorActionError(code, field + ".loop_mode")
    # 4. frames / fps / frame_count
    frames_raw = raw.get("frames", _MISSING)
    frames_norm = None
    if frames_raw is not _MISSING and frames_raw is not None:
        if not isinstance(frames_raw, list) or len(frames_raw) == 0:
            raise ActorActionError(code, field + ".frames")
        frames_norm = []
        for fi, fr in enumerate(frames_raw):
            ff = "%s.frames[%d]" % (field, fi)
            if not _is_dict(fr):
                raise ActorActionError(code, ff)
            _check_unknown(fr, FRAME_KEYS, code, ff, strict)
            dur = fr.get("duration")
            if not _is_number(dur) or dur <= 0:
                raise ActorActionError(code, ff + ".duration")
            frames_norm.append({"duration": float(dur)})
    fps_raw = raw.get("fps", None)
    if fps_raw is not None:
        if not _is_number(fps_raw) or fps_raw <= 0:
            raise ActorActionError(code, field + ".fps")
    fc_raw = raw.get("frame_count", _MISSING)
    if frames_norm is not None:
        if fc_raw is not _MISSING and fc_raw is not None:
            if not _is_int(fc_raw) or fc_raw < 1 or fc_raw != len(frames_norm):
                raise ActorActionError(code, field + ".frame_count")
        frame_count = len(frames_norm)
        fps_norm = float(fps_raw) if fps_raw is not None else None
    else:
        if fc_raw is _MISSING or fc_raw is None:
            raise ActorActionError(code, field + ".frame_count")
        if not _is_int(fc_raw) or fc_raw < 1:
            raise ActorActionError(code, field + ".frame_count")
        frame_count = fc_raw
        eff_fps = float(fps_raw) if fps_raw is not None else float(cfg["default_fps"])
        frames_norm = [{"duration": 1.0 / eff_fps} for _ in range(frame_count)]
        fps_norm = eff_fps
    # 5. priority
    priority = raw.get("priority", 0)
    if not _is_int(priority) or priority < 0 or priority > 1000:
        raise ActorActionError(code, field + ".priority")
    # 6. interruptible
    interruptible = raw.get("interruptible", category == "locomotion")
    if not _is_bool(interruptible):
        raise ActorActionError(code, field + ".interruptible")
    # 7. windows
    windows_raw = raw.get("windows", [])
    if not isinstance(windows_raw, list):
        raise ActorActionError(code, field + ".windows")
    windows_norm = []
    for wi, wr in enumerate(windows_raw):
        wf = "%s.windows[%d]" % (field, wi)
        if not _is_dict(wr):
            raise ActorActionError(code, wf)
        _check_unknown(wr, WINDOW_KEYS, code, wf, strict)
        tag = wr.get("tag")
        if not _is_nonempty_str(tag):
            raise ActorActionError(code, wf + ".tag")
        sf = wr.get("start_frame")
        ef = wr.get("end_frame")
        if not _is_int(sf) or not _is_int(ef):
            raise ActorActionError(code, wf + ".start_frame")
        if sf < 0 or ef > frame_count or sf >= ef:
            raise ActorActionError(code, wf + ".end_frame")
        ci_raw = wr.get("cancel_into", [])
        if not isinstance(ci_raw, list):
            raise ActorActionError(code, wf + ".cancel_into")
        ci = []
        for ti, t in enumerate(ci_raw):
            if not isinstance(t, str) or (t != "*" and t not in all_ids):
                raise ActorActionError(code, "%s.cancel_into[%d]" % (wf, ti))
            ci.append(t)
        inv = wr.get("invulnerable", False)
        arm = wr.get("super_armor", False)
        if not _is_bool(inv):
            raise ActorActionError(code, wf + ".invulnerable")
        if not _is_bool(arm):
            raise ActorActionError(code, wf + ".super_armor")
        windows_norm.append({
            "tag": tag,
            "start_frame": sf,
            "end_frame": ef,
            "cancel_into": ci,
            "invulnerable": inv,
            "super_armor": arm,
        })
    # 8. frame_events
    fe_raw = raw.get("frame_events", [])
    if not isinstance(fe_raw, list):
        raise ActorActionError(code, field + ".frame_events")
    frame_events_norm = []
    for ei, er in enumerate(fe_raw):
        ef_field = "%s.frame_events[%d]" % (field, ei)
        if not _is_dict(er):
            raise ActorActionError(code, ef_field)
        _check_unknown(er, FRAME_EVENT_KEYS, code, ef_field, strict)
        fr = er.get("frame")
        if not _is_int(fr) or fr < 0 or fr >= frame_count:
            raise ActorActionError(code, ef_field + ".frame")
        ename = er.get("name")
        if not _is_nonempty_str(ename):
            raise ActorActionError(code, ef_field + ".name")
        payload = er.get("payload", {})
        if payload is None:
            payload = {}
        if not _is_dict(payload):
            raise ActorActionError(code, ef_field + ".payload")
        payload = _json_clone(payload, code, ef_field + ".payload")
        frame_events_norm.append({"frame": fr, "name": ename, "payload": payload})
    # 9. next_state
    if "next_state" in raw:
        next_state = raw["next_state"]
    else:
        next_state = "idle" if loop_mode == "once_return" else None
    if loop_mode == "once_return":
        if not _is_nonempty_str(next_state) or next_state not in all_ids or next_state == aid:
            raise ActorActionError(code, field + ".next_state")
    else:
        if next_state is not None:
            if not _is_nonempty_str(next_state) or next_state not in all_ids:
                raise ActorActionError(code, field + ".next_state")
    if category == "dead":
        if loop_mode != "once_hold" or next_state is not None:
            raise ActorActionError(code, field + ".next_state")
    # 10. airborne / can_move / can_turn / move_speed_scale
    airborne = raw.get("airborne", False)
    if not _is_bool(airborne):
        raise ActorActionError(code, field + ".airborne")
    can_move = raw.get("can_move", category == "locomotion")
    if not _is_bool(can_move):
        raise ActorActionError(code, field + ".can_move")
    can_turn = raw.get("can_turn", category == "locomotion")
    if not _is_bool(can_turn):
        raise ActorActionError(code, field + ".can_turn")
    scale = raw.get("move_speed_scale", 1.0)
    if not _is_number(scale) or scale < 0:
        raise ActorActionError(code, field + ".move_speed_scale")
    # 11. tags / meta
    tags_raw = raw.get("tags", [])
    if not isinstance(tags_raw, list) or any(not isinstance(t, str) for t in tags_raw):
        raise ActorActionError(code, field + ".tags")
    meta_raw = raw.get("meta", {})
    if not _is_dict(meta_raw):
        raise ActorActionError(code, field + ".meta")
    meta = _json_clone(meta_raw, code, field + ".meta")
    name = raw.get("name", aid)
    if not isinstance(name, str):
        raise ActorActionError(code, field + ".name")
    return {
        "id": aid,
        "name": name,
        "category": category,
        "loop_mode": loop_mode,
        "frame_count": frame_count,
        "fps": fps_norm,
        "frames": frames_norm,
        "priority": priority,
        "interruptible": interruptible,
        "windows": windows_norm,
        "frame_events": frame_events_norm,
        "next_state": next_state,
        "airborne": airborne,
        "can_move": can_move,
        "can_turn": can_turn,
        "move_speed_scale": float(scale),
        "tags": list(tags_raw),
        "meta": meta,
    }


def _normalize_action_set(raw, cfg):
    code = "invalid_action_set"
    if not _is_dict(raw):
        raise ActorActionError(code, "action_set")
    _check_unknown(raw, SET_KEYS, code, "action_set", cfg["strict_unknown_fields"])
    sid = raw.get("id")
    if not _is_nonempty_str(sid):
        raise ActorActionError(code, "action_set.id")
    states_raw = raw.get("states")
    if not isinstance(states_raw, list) or len(states_raw) == 0:
        raise ActorActionError(code, "action_set.states")
    name = raw.get("name", "")
    if not isinstance(name, str):
        raise ActorActionError(code, "action_set.name")
    default_state = raw.get("default_state", "idle")
    if not isinstance(default_state, str) or len(default_state) == 0:
        raise ActorActionError(code, "action_set.default_state")
    tags_raw = raw.get("tags", [])
    if not isinstance(tags_raw, list) or any(not isinstance(t, str) for t in tags_raw):
        raise ActorActionError(code, "action_set.tags")
    meta_raw = raw.get("meta", {})
    if not _is_dict(meta_raw):
        raise ActorActionError(code, "action_set.meta")
    meta = _json_clone(meta_raw, code, "action_set.meta")
    # 1 pass: id shape + duplicate
    all_ids = []
    seen = set()
    for i, st in enumerate(states_raw):
        if not _is_dict(st):
            raise ActorActionError("invalid_action_def", "states[%d]" % i)
        aid = st.get("id")
        if not _is_nonempty_str(aid):
            raise ActorActionError("invalid_action_def", "states[%d].id" % i)
        if aid in seen:
            raise ActorActionError("duplicate_action", "states[%d].id" % i)
        seen.add(aid)
        all_ids.append(aid)
    id_set = set(all_ids)
    states_norm = [_norm_action(st, i, id_set, cfg) for i, st in enumerate(states_raw)]
    if default_state not in id_set:
        raise ActorActionError("missing_default_state", "action_set.default_state")
    return {
        "id": sid,
        "name": name,
        "default_state": default_state,
        "states": states_norm,
        "tags": list(tags_raw),
        "meta": meta,
    }


def _compile_set(defn):
    states = {}
    order = []
    for st in defn["states"]:
        durations = [float(f["duration"]) for f in st["frames"]]
        cum = [0.0]
        for d in durations:
            cum.append(cum[-1] + d)
        states[st["id"]] = {
            "def": st,
            "order": len(order),
            "durations": durations,
            "cum": cum,
            "total": cum[-1],
        }
        order.append(st["id"])
    return {"id": defn["id"], "def": defn, "states": states, "order": order}


def _default_state_defs():
    return [
        {"id": "idle", "name": "站立", "category": "locomotion", "loop_mode": "loop", "frame_count": 4,
         "fps": 8, "priority": 0, "interruptible": True, "airborne": False, "can_move": True,
         "can_turn": True, "move_speed_scale": 1.0, "next_state": None},
        {"id": "walk", "name": "走路", "category": "locomotion", "loop_mode": "loop", "frame_count": 6,
         "fps": 10, "priority": 10, "interruptible": True, "airborne": False, "can_move": True,
         "can_turn": True, "move_speed_scale": 1.0, "next_state": None},
        {"id": "run", "name": "跑步", "category": "locomotion", "loop_mode": "loop", "frame_count": 6,
         "fps": 12, "priority": 10, "interruptible": True, "airborne": False, "can_move": True,
         "can_turn": True, "move_speed_scale": 1.5, "next_state": None},
        {"id": "jump", "name": "跳跃", "category": "airborne", "loop_mode": "once_return", "frame_count": 6,
         "fps": 12, "priority": 20, "interruptible": False, "airborne": True, "can_move": True,
         "can_turn": True, "move_speed_scale": 1.0, "next_state": "idle",
         "windows": [
             {"tag": "airborne", "start_frame": 0, "end_frame": 6},
             {"tag": "landing", "start_frame": 0, "end_frame": 6, "cancel_into": ["land", "idle"]},
         ]},
        {"id": "attack", "name": "攻击", "category": "attack", "loop_mode": "once_return", "frame_count": 8,
         "fps": 12, "priority": 50, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": "idle",
         "windows": [
             {"tag": "startup", "start_frame": 0, "end_frame": 3},
             {"tag": "hitbox", "start_frame": 3, "end_frame": 5},
             {"tag": "active", "start_frame": 3, "end_frame": 5},
             {"tag": "recovery", "start_frame": 5, "end_frame": 8},
         ],
         "frame_events": [{"frame": 3, "name": "attack_swing", "payload": {}}]},
        {"id": "hit", "name": "受击", "category": "reaction", "loop_mode": "once_return", "frame_count": 4,
         "fps": 12, "priority": 70, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": "idle"},
        {"id": "knockdown", "name": "倒地", "category": "downed", "loop_mode": "once_hold", "frame_count": 6,
         "fps": 10, "priority": 80, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": None,
         "windows": [{"tag": "getup", "start_frame": 0, "end_frame": 6, "cancel_into": ["getup"]}]},
        {"id": "dead", "name": "死亡", "category": "dead", "loop_mode": "once_hold", "frame_count": 6,
         "fps": 10, "priority": 100, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": None},
        {"id": "getup", "name": "起身", "category": "other", "loop_mode": "once_return", "frame_count": 5,
         "fps": 12, "priority": 60, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": "idle",
         "windows": [{"tag": "invuln", "start_frame": 0, "end_frame": 3, "invulnerable": True}]},
        {"id": "cast", "name": "施法", "category": "attack", "loop_mode": "once_return", "frame_count": 6,
         "fps": 12, "priority": 50, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": "idle",
         "windows": [{"tag": "super_armor", "start_frame": 0, "end_frame": 4, "super_armor": True}]},
        {"id": "guard", "name": "防御", "category": "other", "loop_mode": "loop", "frame_count": 2,
         "fps": 8, "priority": 30, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": None},
        {"id": "dodge", "name": "闪避", "category": "other", "loop_mode": "once_return", "frame_count": 5,
         "fps": 14, "priority": 55, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": "idle",
         "windows": [
             {"tag": "invuln", "start_frame": 1, "end_frame": 4, "invulnerable": True},
             {"tag": "cancel", "start_frame": 3, "end_frame": 5, "cancel_into": ["attack", "walk", "run"]},
         ]},
        {"id": "fall", "name": "下落", "category": "airborne", "loop_mode": "loop", "frame_count": 2,
         "fps": 10, "priority": 20, "interruptible": True, "airborne": True, "can_move": True,
         "can_turn": False, "move_speed_scale": 1.0, "next_state": None},
        {"id": "land", "name": "落地", "category": "locomotion", "loop_mode": "once_return", "frame_count": 3,
         "fps": 12, "priority": 15, "interruptible": False, "airborne": False, "can_move": False,
         "can_turn": False, "move_speed_scale": 0.0, "next_state": "idle"},
    ]


MANDATORY_STATES = ["idle", "walk", "run", "jump", "attack", "hit", "knockdown", "dead"]
OPTIONAL_STATES = ["getup", "cast", "guard", "dodge", "fall", "land"]


def create_default_action_set(options=None):
    """纯函数：返回 ARPG 默认动作集（8 必选态 + 6 可选态）。非法 options 抛 Invalid_argument。"""
    opts = {} if options is None else options
    if not _is_dict(opts):
        raise ActorActionError("invalid_argument", "options")
    for k in opts.keys():
        if k not in DEFAULT_SET_KEYS:
            raise ActorActionError("invalid_argument", "options." + str(k))
    sid = opts.get("id", "arpg_hero_default")
    name = opts.get("name", "ARPG 主角默认动作集")
    default_state = opts.get("default_state", "idle")
    tags = opts.get("tags", ["arpg", "default"])
    meta = opts.get("meta", {})
    include = opts.get("include", None)
    exclude = opts.get("exclude", [])
    overrides = opts.get("overrides", {})
    extra_states = opts.get("extra_states", [])
    if not _is_nonempty_str(sid):
        raise ActorActionError("invalid_argument", "options.id")
    if not isinstance(name, str):
        raise ActorActionError("invalid_argument", "options.name")
    if not isinstance(default_state, str):
        raise ActorActionError("invalid_argument", "options.default_state")
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        raise ActorActionError("invalid_argument", "options.tags")
    if not _is_dict(meta):
        raise ActorActionError("invalid_argument", "options.meta")
    if include is not None:
        if not isinstance(include, list) or any(not isinstance(t, str) for t in include):
            raise ActorActionError("invalid_argument", "options.include")
    if not isinstance(exclude, list) or any(not isinstance(t, str) for t in exclude):
        raise ActorActionError("invalid_argument", "options.exclude")
    if not _is_dict(overrides):
        raise ActorActionError("invalid_argument", "options.overrides")
    if not isinstance(extra_states, list):
        raise ActorActionError("invalid_argument", "options.extra_states")
    defs = _default_state_defs()
    default_ids = [d["id"] for d in defs]
    for x in (include or []):
        if x not in default_ids:
            raise ActorActionError("invalid_argument", "options.include")
    for x in exclude:
        if x not in default_ids:
            raise ActorActionError("invalid_argument", "options.exclude")
    for x in overrides.keys():
        if x not in default_ids:
            raise ActorActionError("invalid_argument", "options.overrides." + str(x))
        if not _is_dict(overrides[x]):
            raise ActorActionError("invalid_argument", "options.overrides." + str(x))
    selected = []
    for d in defs:
        st_id = d["id"]
        if include is not None and st_id not in include:
            continue
        if st_id in exclude:
            continue
        selected.append(_clone(d))
    selected_ids = [d["id"] for d in selected]
    for m in MANDATORY_STATES:
        if m not in selected_ids:
            raise ActorActionError("invalid_argument", "options.include")
    # apply overrides
    for d in selected:
        ov = overrides.get(d["id"])
        if ov is None:
            continue
        if "frames" in ov and "frame_count" not in ov:
            d.pop("frame_count", None)
        for k, v in ov.items():
            d[k] = _clone(v)
    final_states = []
    for d in selected:
        ov = overrides.get(d["id"], {})
        # 裁剪 getup / land 后清理 cancel_into 失效引用 / 空窗口
        if "windows" not in ov and "windows" in d:
            cleaned = []
            for w in d["windows"]:
                ci = w.get("cancel_into", [])
                if ci:
                    ci2 = [t for t in ci if t == "*" or t in selected_ids]
                    if not ci2:
                        continue
                    w = _clone(w)
                    w["cancel_into"] = ci2
                cleaned.append(w)
            d["windows"] = cleaned
        final_states.append(d)
    for es in extra_states:
        if not _is_dict(es):
            raise ActorActionError("invalid_argument", "options.extra_states")
        final_states.append(_clone(es))
    raw = {
        "id": sid,
        "name": name,
        "default_state": default_state,
        "states": final_states,
        "tags": list(tags),
        "meta": _clone(meta),
    }
    try:
        cfg = {"strict_unknown_fields": True, "default_fps": DEFAULT_CONFIG["default_fps"]}
        return _normalize_action_set(raw, cfg)
    except ActorActionError as exc:
        raise ActorActionError("invalid_argument", exc.field, exc.code)


class ActorActionSystem:
    def __init__(self, config=None):
        self.config = _norm_config(config)
        self.revision = 0
        self._action_sets = {}
        self._actors = {}
        self._events = []
        self._event_seq = 0
        self.total_events = 0
        self.dropped_events = 0
        self.tick_calls = 0
        self.failed_ticks = 0

    # ------------------------------------------------------------------ events
    def _push_event(self, event_type, actor_id, payload, events=None, revision=None):
        if events is not None:
            events.append((event_type, _clone(payload)))
            return
        self._commit_events([(event_type, payload)], revision if revision is not None else self.revision)

    def _commit_events(self, event_list, revision=None):
        if not event_list:
            return
        rev = self.revision if revision is None else revision
        for etype, payload in event_list:
            self._event_seq += 1
            self.total_events += 1
            env = {
                "seq": self._event_seq,
                "type": etype,
                "revision": rev,
                "actor_id": payload.get("actor_id") if isinstance(payload, dict) else None,
                "payload": _clone(payload),
            }
            self._events.append(env)
            if len(self._events) > self.config["max_events"]:
                self._events.pop(0)
                self.dropped_events += 1

    # ------------------------------------------------------------- action sets
    def register_action_set(self, raw):
        try:
            defn = _normalize_action_set(raw, self.config)
        except ActorActionError as exc:
            return _from_error(exc)
        sid = defn["id"]
        if sid in self._action_sets:
            return _fail("action_set_exists", field="id")
        if len(self._action_sets) >= self.config["max_action_sets"]:
            return _fail("action_set_limit_reached", field="id")
        self._action_sets[sid] = _compile_set(defn)
        self.revision += 1
        return {"ok": True, "action_set": _clone(defn), "revision": self.revision}

    def get_action_set(self, action_set_id):
        if not isinstance(action_set_id, str) or action_set_id not in self._action_sets:
            return None
        return _clone(self._action_sets[action_set_id]["def"])

    def list_action_sets(self):
        return [_clone(self._action_sets[k]["def"]) for k in sorted(self._action_sets.keys())]

    def has_action_set(self, action_set_id):
        return isinstance(action_set_id, str) and action_set_id in self._action_sets

    def remove_action_set(self, action_set_id):
        if not isinstance(action_set_id, str) or action_set_id not in self._action_sets:
            return _fail("unknown_action_set", field="action_set_id")
        for actor in self._actors.values():
            if actor["action_set_id"] == action_set_id:
                return _fail("action_set_in_use", field="action_set_id")
        del self._action_sets[action_set_id]
        self.revision += 1
        return {"ok": True, "action_set_id": action_set_id, "removed": True, "revision": self.revision}

    # ---------------------------------------------------------------- actors
    def bind_actor(self, init=None):
        if not _is_dict(init):
            return _fail("invalid_actor", field="init")
        if self.config["strict_unknown_fields"]:
            for k in init.keys():
                if k not in BIND_KEYS:
                    return _fail("invalid_actor", field="init." + str(k))
        actor_id = init.get("actor_id")
        action_set_id = init.get("action_set_id")
        if not _is_nonempty_str(actor_id):
            return _fail("invalid_actor", field="actor_id")
        if not _is_nonempty_str(action_set_id):
            return _fail("invalid_actor", field="action_set_id")
        meta_raw = init.get("meta", {})
        if not _is_dict(meta_raw):
            return _fail("invalid_actor", field="meta")
        try:
            meta = _json_clone(meta_raw, "invalid_actor", "meta")
        except ActorActionError as exc:
            return _from_error(exc)
        facing = init.get("facing", "right")
        if not isinstance(facing, str) or facing not in FACINGS:
            return _fail("invalid_facing", field="facing")
        if actor_id in self._actors:
            return _fail("actor_exists", field="actor_id")
        if len(self._actors) >= self.config["max_actors"]:
            return _fail("actor_limit_reached", field="actor_id")
        if action_set_id not in self._action_sets:
            return _fail("unknown_action_set", field="action_set_id")
        cset = self._action_sets[action_set_id]
        initial = init.get("initial_state", None)
        if initial is None:
            initial = cset["def"]["default_state"]
        elif not isinstance(initial, str) or initial not in cset["states"]:
            return _fail("unknown_state", field="initial_state")
        actor = {
            "actor_id": actor_id,
            "action_set_id": action_set_id,
            "state": initial,
            "frame_index": 0,
            "action_elapsed": 0.0,
            "completed": False,
            "facing": facing,
            "buffer": None,
            "paused": False,
            "revision": 0,
            "tick_count": 0,
            "meta": meta,
        }
        self._actors[actor_id] = actor
        self.revision += 1
        snap = self._snapshot(actor)
        return {
            "ok": True, "actor_id": actor_id, "action_set_id": action_set_id,
            "state": initial, "revision": self.revision, "actor": snap,
        }

    def unbind_actor(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        del self._actors[actor_id]
        self.revision += 1
        return {"ok": True, "actor_id": actor_id, "removed": True, "revision": self.revision}

    def has_actor(self, actor_id):
        return isinstance(actor_id, str) and actor_id in self._actors

    def get_actor(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return None
        return self._snapshot(self._actors[actor_id])

    def list_actors(self):
        return [self._snapshot(self._actors[k]) for k in sorted(self._actors.keys())]

    def reset_actor(self, actor_id, state=None):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        cset = self._action_sets[actor["action_set_id"]]
        if state is None:
            state = cset["def"]["default_state"]
        elif not isinstance(state, str) or state not in cset["states"]:
            return _fail("unknown_state", field="state")
        old_state = actor["state"]
        actor["state"] = state
        actor["frame_index"] = 0
        actor["action_elapsed"] = 0.0
        actor["completed"] = False
        actor["buffer"] = None
        self.revision += 1
        actor["revision"] += 1
        events = []
        if old_state != state:
            events.append(("state_changed", {
                "actor_id": actor_id, "from": old_state, "to": state, "reason": "reset",
            }))
        sd = cset["states"][state]["def"]
        events.append(("action_started", {
            "actor_id": actor_id, "action_id": state, "state": state,
            "priority": sd["priority"], "source": "reset", "reason": "reset",
        }))
        self._commit_events(events)
        return {"ok": True, "actor_id": actor_id, "state": state, "revision": self.revision,
                "actor": self._snapshot(actor)}

    # ---------------------------------------------------------------- helpers
    def _state_comp(self, cset, state_id):
        return cset["states"][state_id]

    def _active_window_indices(self, st_def, frame_index):
        return [i for i, w in enumerate(st_def["windows"])
                if w["start_frame"] <= frame_index < w["end_frame"]]

    def _active_tags(self, st_def, frame_index):
        return [st_def["windows"][i]["tag"] for i in self._active_window_indices(st_def, frame_index)]

    def _cancel_targets(self, cset, st_def, frame_index):
        idxs = self._active_window_indices(st_def, frame_index)
        targets = set()
        for i in idxs:
            ci = st_def["windows"][i]["cancel_into"]
            if "*" in ci:
                return ["*"]
            for t in ci:
                targets.add(t)
        return [sid for sid in cset["order"] if sid in targets]

    def _snapshot(self, actor):
        cset = self._action_sets[actor["action_set_id"]]
        sc = cset["states"][actor["state"]]
        st = sc["def"]
        fidx = actor["frame_index"]
        if fidx < 0:
            fidx = 0
        if fidx >= st["frame_count"]:
            fidx = st["frame_count"] - 1
        cum = sc["cum"]
        total = sc["total"]
        elapsed = actor["action_elapsed"]
        f_elapsed = elapsed - cum[fidx]
        if f_elapsed < 0:
            f_elapsed = 0.0
        if f_elapsed > sc["durations"][fidx]:
            f_elapsed = sc["durations"][fidx]
        idxs = self._active_window_indices(st, fidx)
        active_windows = [{
            "tag": st["windows"][i]["tag"],
            "invulnerable": st["windows"][i]["invulnerable"],
            "super_armor": st["windows"][i]["super_armor"],
        } for i in idxs]
        invuln = any(st["windows"][i]["invulnerable"] for i in idxs)
        armor = any(st["windows"][i]["super_armor"] for i in idxs)
        buf = None
        if actor["buffer"] is not None:
            buf = {"target": actor["buffer"]["target"], "remaining": actor["buffer"]["remaining"]}
        return {
            "schema": VIEW_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "actor_id": actor["actor_id"],
            "action_set_id": actor["action_set_id"],
            "state": actor["state"],
            "action_id": actor["state"],
            "category": st["category"],
            "frame_index": fidx,
            "frame_count": st["frame_count"],
            "frame_elapsed": f_elapsed,
            "action_elapsed": elapsed,
            "action_duration": total,
            "loop_mode": st["loop_mode"],
            "completed": actor["completed"],
            "facing": actor["facing"],
            "airborne": st["airborne"],
            "can_move": st["can_move"],
            "can_turn": st["can_turn"],
            "move_speed_scale": st["move_speed_scale"],
            "invulnerable": invuln,
            "super_armor": armor,
            "active_windows": active_windows,
            "cancel_targets": self._cancel_targets(cset, st, fidx),
            "buffer": buf,
            "revision": actor["revision"],
            "tick_count": actor["tick_count"],
            "meta": _clone(actor["meta"]),
        }

    def _emit_leave_and_enter(self, actor, events, target_id, reason, source, facing,
                              clear_buffer, finished_already=False, old_windows_exited=False,
                              finished_reason="cancelled"):
        """执行动作切换并把事件追加到 events（不修改 revision，由调用方统一 bump+commit）。"""
        cset = self._action_sets[actor["action_set_id"]]
        old_state = actor["state"]
        old_sc = cset["states"][old_state]
        old_def = old_sc["def"]
        if not old_windows_exited:
            old_tags = self._active_tags(old_def, actor["frame_index"])
            if old_tags:
                events.append(("window_exited", {
                    "actor_id": actor["actor_id"], "action_id": old_state, "tags": old_tags,
                }))
        if not finished_already and not actor["completed"]:
            events.append(("action_finished", {
                "actor_id": actor["actor_id"], "action_id": old_state, "state": old_state,
                "reason": finished_reason, "loop": False,
            }))
        new_sc = cset["states"][target_id]
        new_def = new_sc["def"]
        actor["state"] = target_id
        actor["frame_index"] = 0
        actor["action_elapsed"] = 0.0
        actor["completed"] = False
        if facing is not None:
            actor["facing"] = facing
        if clear_buffer:
            actor["buffer"] = None
        events.append(("state_changed", {
            "actor_id": actor["actor_id"], "from": old_state, "to": target_id, "reason": reason,
        }))
        events.append(("action_started", {
            "actor_id": actor["actor_id"], "action_id": target_id, "state": target_id,
            "priority": new_def["priority"], "source": source, "reason": reason,
        }))
        for fe in new_def["frame_events"]:
            if fe["frame"] == 0:
                events.append(("frame_event", {
                    "actor_id": actor["actor_id"], "action_id": target_id, "name": fe["name"],
                    "frame": 0, "payload": _clone(fe["payload"]),
                }))
        new_tags = self._active_tags(new_def, 0)
        if new_tags:
            events.append(("window_entered", {
                "actor_id": actor["actor_id"], "action_id": target_id, "tags": new_tags,
            }))

    def _bump_actor(self, actor):
        self.revision += 1
        actor["revision"] += 1

    def _is_dead(self, cset, actor):
        st = cset["states"][actor["state"]]["def"]
        return actor["state"] == "dead" or st["category"] == "dead"

    def _current_armor(self, cset, actor):
        st = cset["states"][actor["state"]]["def"]
        return any(st["windows"][i]["super_armor"] for i in self._active_window_indices(st, actor["frame_index"]))

    def _current_invuln(self, cset, actor):
        st = cset["states"][actor["state"]]["def"]
        return any(st["windows"][i]["invulnerable"] for i in self._active_window_indices(st, actor["frame_index"]))

    # --------------------------------------------------------------- requests
    def _norm_request_options(self, options):
        if options is None:
            options = {}
        if not _is_dict(options):
            raise ActorActionError("invalid_argument", "options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in REQUEST_KEYS:
                    raise ActorActionError("invalid_argument", "options." + str(k))
        force = options.get("force", False)
        restart = options.get("restart", False)
        buf = options.get("buffer", True)
        if not _is_bool(force) or not _is_bool(restart) or not _is_bool(buf):
            raise ActorActionError("invalid_argument", "options")
        facing = options.get("facing", None)
        if facing is not None and (not isinstance(facing, str) or facing not in FACINGS):
            raise ActorActionError("invalid_facing", "options.facing")
        source = options.get("source", "host")
        if not isinstance(source, str) or len(source) == 0:
            raise ActorActionError("invalid_argument", "options.source")
        return {"force": force, "restart": restart, "facing": facing, "buffer": buf, "source": source}

    def _evaluate_request(self, cset, actor, target_id, force, restart):
        cur_state = actor["state"]
        cur_def = cset["states"][cur_state]["def"]
        tgt_def = cset["states"][target_id]["def"]
        if self._is_dead(cset, actor):
            return False, None, "actor_dead"
        if target_id == cur_state:
            if restart:
                return True, "same_restart", None
            return False, None, "same_action"
        if self._current_armor(cset, actor) and tgt_def["category"] in ("reaction", "downed"):
            return False, None, "super_armor"
        if force:
            return True, "force", None
        # cancel window
        if target_id in self._cancel_targets(cset, cur_def, actor["frame_index"]) or \
                "*" in self._cancel_targets(cset, cur_def, actor["frame_index"]):
            return True, "cancel_window", None
        if tgt_def["priority"] > cur_def["priority"]:
            if tgt_def["category"] in ("reaction", "downed", "dead"):
                return True, "reaction", None
            if cur_def["interruptible"]:
                return True, "interruptible", None
            return False, None, "locked"
        if cur_def["interruptible"]:
            return True, "interruptible", None
        return False, None, "locked"

    def request_action(self, actor_id, target, options=None):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return {
                "ok": False, "accepted": False, "buffered": False,
                "error": "unknown_actor", "reason": "unknown_actor", "field": "actor_id",
            }
        actor = self._actors[actor_id]
        try:
            opts = self._norm_request_options(options)
        except ActorActionError as exc:
            out = _from_error(exc)
            out.update({"accepted": False, "buffered": False, "reason": exc.code,
                        "state": actor["state"], "action_id": actor["state"]})
            return out
        if not isinstance(target, str) or len(target) == 0:
            return {
                "ok": False, "accepted": False, "buffered": False, "reason": "unknown_target",
                "error": "unknown_target", "field": "target", "target": target,
                "state": actor["state"], "action_id": actor["state"],
            }
        cset = self._action_sets[actor["action_set_id"]]
        if target not in cset["states"]:
            self._commit_events([("action_rejected", {
                "actor_id": actor_id, "target": target, "reason": "unknown_target",
            })])
            return {
                "ok": False, "accepted": False, "buffered": False, "reason": "unknown_target",
                "error": "unknown_target", "target": target,
                "state": actor["state"], "action_id": actor["state"],
            }
        accepted, accept_reason, reject_reason = self._evaluate_request(
            cset, actor, target, opts["force"], opts["restart"])
        if accepted:
            self._bump_actor(actor)
            events = []
            self._emit_leave_and_enter(
                actor, events, target, accept_reason, opts["source"], opts["facing"],
                clear_buffer=True, finished_already=False)
            self._commit_events(events)
            return {
                "ok": True, "accepted": True, "buffered": False,
                "state": target, "action_id": target, "reason": accept_reason,
                "facing": actor["facing"], "revision": self.revision,
            }
        # rejected
        if reject_reason == "locked":
            if opts["buffer"] and self.config["default_buffer_seconds"] > 0:
                replaced = actor["buffer"] is not None
                rem = float(self.config["default_buffer_seconds"])
                actor["buffer"] = {
                    "target": target, "remaining": rem,
                    "force": opts["force"], "restart": opts["restart"],
                    "facing": opts["facing"], "source": opts["source"],
                }
                self._commit_events([("action_buffered", {
                    "actor_id": actor_id, "target": target, "remaining": rem, "replaced": replaced,
                })])
                return {
                    "ok": False, "accepted": False, "buffered": True, "reason": "buffered",
                    "target": target, "remaining": rem,
                    "state": actor["state"], "action_id": actor["state"], "replaced": replaced,
                }
        self._commit_events([("action_rejected", {
            "actor_id": actor_id, "target": target, "reason": reject_reason,
        })])
        out = {
            "ok": False, "accepted": False, "buffered": False, "reason": reject_reason,
            "target": target, "state": actor["state"], "action_id": actor["state"],
        }
        if reject_reason == "locked":
            out["error"] = "action_locked"
        else:
            out["error"] = reject_reason
        return out

    def force_state(self, actor_id, state, options=None):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        if options is None:
            options = {}
        if not _is_dict(options):
            return _fail("invalid_argument", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in FORCE_KEYS:
                    return _fail("invalid_argument", field="options." + str(k))
        facing = options.get("facing", None)
        if facing is not None and (not isinstance(facing, str) or facing not in FACINGS):
            return _fail("invalid_facing", field="options.facing")
        source = options.get("source", "forced")
        if not isinstance(source, str) or len(source) == 0:
            return _fail("invalid_argument", field="options.source")
        cset = self._action_sets[actor["action_set_id"]]
        if not isinstance(state, str) or state not in cset["states"]:
            return _fail("unknown_state", field="state")
        if self._is_dead(cset, actor):
            return _fail("actor_dead", field="state")
        self._bump_actor(actor)
        events = []
        self._emit_leave_and_enter(
            actor, events, state, "force", source, facing,
            clear_buffer=True, finished_already=False)
        self._commit_events(events)
        return {
            "ok": True, "accepted": True, "buffered": False, "state": state, "action_id": state,
            "reason": "force", "facing": actor["facing"], "revision": self.revision,
            "actor": self._snapshot(actor),
        }

    def clear_buffer(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        had = actor["buffer"] is not None
        if had:
            actor["buffer"] = None
            self._bump_actor(actor)
        return {"ok": True, "actor_id": actor_id, "cleared": had, "revision": self.revision}

    def set_facing(self, actor_id, facing, options=None):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not isinstance(facing, str) or facing not in FACINGS:
            return _fail("invalid_facing", field="facing")
        if options is None:
            options = {}
        if not _is_dict(options):
            return _fail("invalid_argument", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in FACING_OPTS_KEYS:
                    return _fail("invalid_argument", field="options." + str(k))
        force = options.get("force", False)
        if not _is_bool(force):
            return _fail("invalid_argument", field="options.force")
        actor = self._actors[actor_id]
        cset = self._action_sets[actor["action_set_id"]]
        st = cset["states"][actor["state"]]["def"]
        if not force and not st["can_turn"]:
            return _fail("action_locked", field="facing", reason="locked")
        old = actor["facing"]
        actor["facing"] = facing
        self._bump_actor(actor)
        return {
            "ok": True, "actor_id": actor_id, "facing": facing, "changed": old != facing,
            "revision": self.revision,
        }

    def set_paused(self, actor_id, paused):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not _is_bool(paused):
            return _fail("invalid_argument", field="paused")
        actor = self._actors[actor_id]
        changed = actor["paused"] != paused
        actor["paused"] = paused
        if changed:
            self._bump_actor(actor)
        return {"ok": True, "actor_id": actor_id, "paused": paused, "changed": changed,
                "revision": self.revision}

    # -------------------------------------------------------------------- tick
    def _advance(self, actor, dt, events):
        """推进当前动作 dt 秒，追加事件到 events；自动切换保留 buffer。返回是否有自动切换。"""
        cset = self._action_sets[actor["action_set_id"]]
        state_id = actor["state"]
        sc = cset["states"][state_id]
        st = sc["def"]
        mode = st["loop_mode"]
        if mode == "once_hold" and actor["completed"]:
            return False
        durations = sc["durations"]
        cum = sc["cum"]
        total = sc["total"]
        if total <= 0:
            return False
        remaining = float(dt)
        t = float(actor["action_elapsed"])
        f = actor["frame_index"]
        # 防御：若状态不一致，纠正
        while f < len(durations) - 1 and t >= cum[f + 1] - EPS:
            f += 1
        if t < cum[f]:
            t = cum[f]
        auto_switched = False
        guard_steps = 0
        max_steps = 2000000
        while remaining > EPS:
            guard_steps += 1
            if guard_steps > max_steps:
                # 极端小帧时长保护：按总时长跳跃，避免死循环（正常配置不会触发）
                break
            boundary = cum[f + 1]
            need = boundary - t
            if need < 0:
                need = 0.0
            if remaining < need - EPS:
                t += remaining
                remaining = 0.0
                break
            # 到达/越过边界
            remaining -= need
            if remaining < 0:
                remaining = 0.0
            if f + 1 < len(durations):
                old_f = f
                f = f + 1
                t = cum[f]
                self._emit_frame_boundary(events, actor["actor_id"], state_id, st, old_f, f)
                if remaining <= EPS:
                    remaining = 0.0
                    break
                continue
            # 位于最后帧末尾
            if mode == "loop":
                old_f = f
                t = 0.0
                f = 0
                self._emit_frame_boundary(events, actor["actor_id"], state_id, st, old_f, f)
                if remaining <= EPS:
                    remaining = 0.0
                    break
                continue
            if mode == "once_hold":
                # 停在最后一帧
                t = total
                f = len(durations) - 1
                actor["action_elapsed"] = total
                actor["frame_index"] = f
                actor["completed"] = True
                events.append(("action_finished", {
                    "actor_id": actor["actor_id"], "action_id": state_id, "state": state_id,
                    "reason": "completed", "loop": False,
                }))
                return False
            # once_return
            old_tags = self._active_tags(st, f)
            if old_tags:
                events.append(("window_exited", {
                    "actor_id": actor["actor_id"], "action_id": state_id, "tags": old_tags,
                }))
            events.append(("action_finished", {
                "actor_id": actor["actor_id"], "action_id": state_id, "state": state_id,
                "reason": "completed", "loop": False,
            }))
            next_id = st["next_state"] if st["next_state"] else cset["def"]["default_state"]
            self._emit_leave_and_enter(
                actor, events, next_id, "auto", "auto", None,
                clear_buffer=False, finished_already=True, old_windows_exited=True)
            auto_switched = True
            return auto_switched
        actor["action_elapsed"] = t
        actor["frame_index"] = f
        return auto_switched

    def _emit_frame_boundary(self, events, actor_id, action_id, st, old_f, new_f):
        events.append(("frame_changed", {
            "actor_id": actor_id, "action_id": action_id,
            "from_frame": old_f, "to_frame": new_f, "frame_index": new_f,
        }))
        for fe in st["frame_events"]:
            if fe["frame"] == new_f:
                events.append(("frame_event", {
                    "actor_id": actor_id, "action_id": action_id, "name": fe["name"],
                    "frame": new_f, "payload": _clone(fe["payload"]),
                }))
        old_win = self._active_window_indices(st, old_f)
        new_win = self._active_window_indices(st, new_f)
        exited = [st["windows"][i]["tag"] for i in old_win if i not in new_win]
        entered = [st["windows"][i]["tag"] for i in new_win if i not in old_win]
        if exited:
            events.append(("window_exited", {
                "actor_id": actor_id, "action_id": action_id, "tags": exited,
            }))
        if entered:
            events.append(("window_entered", {
                "actor_id": actor_id, "action_id": action_id, "tags": entered,
            }))

    def _tick_one(self, actor, dt):
        """推进单个角色；返回 (changed, events)。不直接提交事件。"""
        if actor["paused"]:
            return False, []
        changed = False
        events = []
        cset = self._action_sets[actor["action_set_id"]]
        # 1. buffer
        if actor["buffer"] is not None:
            buf = actor["buffer"]
            if dt > 0:
                buf["remaining"] = buf["remaining"] - dt
                changed = True
            if buf["remaining"] <= EPS:
                target = buf["target"]
                actor["buffer"] = None
                events.append(("action_buffer_expired", {
                    "actor_id": actor["actor_id"], "target": target, "remaining": 0,
                }))
                changed = True
            else:
                # 重新评估缓冲请求
                accepted, accept_reason, reject_reason = self._evaluate_request(
                    cset, actor, buf["target"], buf["force"], buf["restart"])
                if accepted:
                    target = buf["target"]
                    facing = buf["facing"]
                    source = buf["source"]
                    actor["buffer"] = None
                    self._emit_leave_and_enter(
                        actor, events, target, "buffered_retry", source, facing,
                        clear_buffer=True, finished_already=False)
                    changed = True
        if dt <= 0:
            return changed, events
        actor["tick_count"] += 1
        changed = True
        self._advance(actor, dt, events)
        return changed, events

    def tick(self, actor_id=None, dt=_MISSING):
        # 支持 tick(dt)、tick(actor_id, dt)、tick(dt=...)、tick(actor_id=..., dt=...)
        if dt is _MISSING:
            dt_val = actor_id
            actor_id = None
        else:
            dt_val = dt
        self.tick_calls += 1
        if not _is_number(dt_val) or dt_val < 0 or dt_val > 60:
            self.failed_ticks += 1
            return _fail("invalid_dt", field="dt")
        if actor_id is not None and (not isinstance(actor_id, str) or actor_id not in self._actors):
            self.failed_ticks += 1
            return _fail("unknown_actor", field="actor_id")
        dtv = float(dt_val)
        if actor_id is not None:
            actor = self._actors[actor_id]
            changed, events = self._tick_one(actor, dtv)
            if changed:
                self._bump_actor(actor)
                self._commit_events(events)
            return self._snapshot(actor)
        # batch：按 actor_id 字典序
        snapshots = []
        for aid in sorted(self._actors.keys()):
            actor = self._actors[aid]
            changed, events = self._tick_one(actor, dtv)
            if changed:
                self._bump_actor(actor)
                self._commit_events(events)
            snapshots.append(self._snapshot(actor))
        return snapshots

    # ------------------------------------------------------------- inspection
    def get_snapshot(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        return self._snapshot(self._actors[actor_id])

    def list_snapshots(self):
        return [self._snapshot(self._actors[k]) for k in sorted(self._actors.keys())]

    def get_view(self):
        actors = self.list_snapshots()
        return {
            "schema": VIEW_SCHEMA,
            "schema_version": 1,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self.revision,
            "actors": actors,
            "summary": self.get_summary(),
        }

    def get_active_windows(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        cset = self._action_sets[actor["action_set_id"]]
        st = cset["states"][actor["state"]]["def"]
        idxs = self._active_window_indices(st, actor["frame_index"])
        return [{
            "tag": st["windows"][i]["tag"],
            "invulnerable": st["windows"][i]["invulnerable"],
            "super_armor": st["windows"][i]["super_armor"],
        } for i in idxs]

    def is_window_active(self, actor_id, tag):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not _is_nonempty_str(tag):
            return _fail("invalid_argument", field="tag")
        actor = self._actors[actor_id]
        cset = self._action_sets[actor["action_set_id"]]
        st = cset["states"][actor["state"]]["def"]
        return any(st["windows"][i]["tag"] == tag for i in self._active_window_indices(st, actor["frame_index"]))

    def is_invulnerable(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        cset = self._action_sets[self._actors[actor_id]["action_set_id"]]
        return self._current_invuln(cset, self._actors[actor_id])

    def has_super_armor(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        cset = self._action_sets[self._actors[actor_id]["action_set_id"]]
        return self._current_armor(cset, self._actors[actor_id])

    def get_cancel_targets(self, actor_id):
        if not isinstance(actor_id, str) or actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        cset = self._action_sets[actor["action_set_id"]]
        st = cset["states"][actor["state"]]["def"]
        return self._cancel_targets(cset, st, actor["frame_index"])

    def get_summary(self):
        counts = {}
        for actor in self._actors.values():
            counts[actor["state"]] = counts.get(actor["state"], 0) + 1
        return {
            "schema": VIEW_SCHEMA,
            "action_sets": len(self._action_sets),
            "action_set_count": len(self._action_sets),
            "actors": len(self._actors),
            "actor_count": len(self._actors),
            "state_counts": counts,
            "event_count": len(self._events),
            "event_total": self.total_events,
            "pending_event_count": len(self._events),
            "dropped_events": self.dropped_events,
            "revision": self.revision,
            "tick_calls": self.tick_calls,
            "failed_ticks": self.failed_ticks,
        }

    def drain_events(self):
        out = [_clone(e) for e in self._events]
        self._events = []
        return out

    def reset_runtime(self):
        self._actors = {}
        self._events = []
        self.revision = 0
        self._event_seq = 0
        self.total_events = 0
        self.dropped_events = 0
        self.tick_calls = 0
        self.failed_ticks = 0
        return {"ok": True}

    def reset(self):
        self._action_sets = {}
        return self.reset_runtime()


def create_actor_action_system(config=_MISSING):
    raw = None if config is _MISSING else config
    try:
        return ActorActionSystem(raw)
    except ActorActionError as exc:
        raise ActorActionError("invalid_config", field=exc.field, detail=exc.code)


def demo_run():
    """双核对拍用确定性序列，返回纯 JSON 兼容结构。"""
    sys_ = create_actor_action_system()
    out = {}
    out["default_set"] = create_default_action_set()
    reg = sys_.register_action_set(out["default_set"])
    out["register_ok"] = reg["ok"]
    bind = sys_.bind_actor({"actor_id": "hero", "action_set_id": "arpg_hero_default", "meta": {"from": "demo"}})
    out["bind"] = bind["actor"]
    out["steps"] = []
    seq = [
        ("request", "walk", {"source": "input"}),
        ("request", "run", {"source": "input", "facing": "left"}),
        ("tick", 0.05, None),
        ("request", "attack", {"source": "input"}),
        ("tick", 0.25, None),
        ("request", "dodge", {"source": "input"}),
        ("request", "hit", {"source": "damage"}),
        ("tick", 0.12, None),
        ("request", "knockdown", {"source": "damage"}),
        ("tick", 0.20, None),
        ("request", "getup", {"source": "input"}),
        ("tick", 0.10, None),
        ("request", "attack", {"source": "input", "facing": "right"}),
        ("tick", 0.40, None),
        ("tick", 0.40, None),
        ("request", "dead", {"source": "damage"}),
        ("request", "idle", {"source": "input"}),
        ("tick", 0.20, None),
        ("reset", None, None),
    ]
    for op, a, b in seq:
        if op == "request":
            res = sys_.request_action("hero", a, b)
            out["steps"].append({"op": "request", "target": a, "result": res, "events": sys_.drain_events()})
        elif op == "tick":
            snap = sys_.tick("hero", a)
            out["steps"].append({"op": "tick", "dt": a, "snapshot": snap, "events": sys_.drain_events()})
        elif op == "reset":
            res = sys_.reset_actor("hero")
            out["steps"].append({"op": "reset", "result": res, "events": sys_.drain_events()})
    out["summary"] = sys_.get_summary()
    return out


def _main(argv):
    if len(argv) > 1 and argv[1] == "--demo":
        print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True, separators=(",", ":")))
        return 0
    print("%s %s v%s ready (%s)" % (MODULE_CODE, MODULE_ID, VERSION, ", ".join(PROVIDES)))
    return 0


if __name__ == "__main__":
    sys.exit(_main(sys.argv))