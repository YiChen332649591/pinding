#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM018 角色美术表现（角色与怪物素材绑定及帧动画通用模板）· v0.1.0 标准核心（Python）

接口：actor.art（IF-057）/ actor.art.view（IF-058）
职责：登记 AssetDef / AppearanceDef / ClipDef / StateBinding，绑定 Actor，管理表现层状态机
      （优先级 / interruptible / dead 终态 / force / play_clip）、帧推进（loop / once_return /
      once_hold）、frame_event、闪白 / 变换修饰、缺素材 / 缺状态 / 缺片段 / 占位绑定四类兜底、
      只读 DrawItem / ActorArtView / 摘要、7 类事件与 revision。
边界：纯数据内核，不加载图片、不读时钟、不绘制、不碰输入 / 碰撞 / 伤害 / 存档 / 设置 / 面板；
      逻辑动作状态机（GM021）与命中判定（GM022）不在本模块；P1 扩展（多图层 / 方向集 /
      过渡混合 / 头像 / 素材不可用标记）不实现。
"""
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:actor-art"
MODULE_CODE = "GM018"
MODULE_NAME = "角色美术表现（角色与怪物素材绑定及帧动画通用模板）"
VERSION = "0.1.0"
PROVIDES = ["actor.art", "actor.art.view"]
REQUIRES = []

ART_CONFIG_SCHEMA = "gameplug.actor_art_config/1.0"
APPEARANCE_SCHEMA = "gameplug.actor_appearance/1.0"
ACTOR_ART_VIEW_SCHEMA = "gameplug.actor_art_view/1.0"

APPEARANCE_KINDS = ["player", "enemy", "npc", "other"]
LOOP_MODES = ["loop", "once_return", "once_hold"]
STYLE_SHAPES = ["circle", "rect"]
EVENT_TYPES = [
    "actor_bound",
    "actor_unbound",
    "state_changed",
    "clip_started",
    "frame_event",
    "clip_looped",
    "clip_finished",
]
FAIL_REASONS = [
    "invalid_config",
    "invalid_asset",
    "duplicate_asset",
    "unknown_asset",
    "asset_in_use",
    "invalid_appearance",
    "duplicate_appearance",
    "unknown_appearance",
    "appearance_in_use",
    "invalid_clip",
    "duplicate_clip",
    "unknown_clip",
    "frame_out_of_bounds",
    "invalid_state_map",
    "unknown_state",
    "invalid_actor",
    "duplicate_actor",
    "unknown_actor",
    "actor_dead",
    "transition_rejected",
    "invalid_option",
    "invalid_dt",
    "registry_limit_reached",
    "actor_limit_reached",
]

DEFAULT_CONFIG = {
    "schema": ART_CONFIG_SCHEMA,
    "default_state": "idle",
    "max_events": 256,
    "max_actors": 1024,
    "max_registered": 512,
    "strict_unknown_fields": True,
}
CONFIG_KEYS = [
    "schema", "default_state", "max_events", "max_actors",
    "max_registered", "strict_unknown_fields",
]
ASSET_KEYS = ["id", "src", "width", "height", "kind", "tags", "meta"]
APPEARANCE_KEYS = [
    "schema", "id", "name", "kind", "clips", "states", "default_state",
    "draw_size", "anchor", "fallback", "placeholder", "tags", "meta",
]
CLIP_KEYS = [
    "id", "asset_id", "frames", "grid", "single", "frame_width", "frame_height",
    "fps", "loop_mode", "next_state", "priority", "interruptible", "events", "meta",
]
GRID_KEYS = [
    "frame_width", "frame_height", "columns", "rows", "start", "count",
    "margin", "spacing", "order",
]
FRAME_KEYS = ["x", "y", "width", "height", "duration"]
FRAME_EVENT_KEYS = ["frame", "name", "payload"]
STATE_BINDING_KEYS = [
    "clip_id", "priority", "interruptible", "loop_mode", "next_state", "restart_on_enter",
]
STYLE_KEYS = [
    "shape", "radius", "width", "height", "fill", "stroke", "label", "label_color", "opacity",
]
BIND_KEYS = ["actor_id", "appearance_id", "placeholder", "initialState"]
REBIND_KEYS = ["appearance_id", "placeholder", "initialState"]
SET_STATE_KEYS = ["restart", "force", "speed"]
PLAY_CLIP_KEYS = ["restart", "force", "speed", "stateName"]
TRANSFORM_KEYS = ["scale", "flip_x", "flip_y", "opacity", "tint"]
FLASH_KEYS = ["color", "alpha", "duration"]

DEFAULT_STYLE = {
    "shape": "circle",
    "radius": 11,
    "width": 22,
    "height": 22,
    "fill": "#8a94a6",
    "stroke": None,
    "label": None,
    "label_color": "#ffffff",
    "opacity": 1,
}
DEFAULT_ASSET_KIND = "image"
DEFAULT_CLIP_FPS = 8
DEFAULT_LOOP_MODE = "loop"
DEFAULT_PRIORITY = 0
DEFAULT_DEAD_PRIORITY = 100
DEFAULT_ANCHOR = {"x": 0.5, "y": 0.5}
DEFAULT_FLASH_COLOR = "#ffffff"
DEFAULT_FLASH_ALPHA = 0.8
DEFAULT_FLASH_DURATION = 0.08

_MISSING = object()
EPS = 1e-9


class ActorArtError(Exception):
    """构造期 / 注册期校验错误；code 为失败码，field 为出错字段路径。"""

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


def _is_dict(value):
    return isinstance(value, dict)


def _is_bool(value):
    return isinstance(value, bool)


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _is_nonempty_str(value):
    return isinstance(value, str) and value.strip() != ""


def _clone(value):
    return copy.deepcopy(value)


def _fail(code, **extra):
    out = {"ok": False, "error": code}
    out.update(extra)
    return out


def _from_error(exc):
    extra = {}
    if exc.field is not None:
        extra["field"] = exc.field
    if exc.detail is not None:
        extra["detail"] = exc.detail
    return _fail(exc.code, **extra)


def _json_clone(value, code, field, stack=None):
    """严格校验 JSON 兼容并深拷贝；拒绝 NaN / Infinity / 非字符串键 / 循环引用。"""
    if stack is None:
        stack = set()
    if value is None or isinstance(value, bool) or isinstance(value, str):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ActorArtError(code, field)
        return value
    if isinstance(value, list):
        oid = id(value)
        if oid in stack:
            raise ActorArtError(code, field)
        stack.add(oid)
        out = [_json_clone(v, code, "%s[%d]" % (field, i), stack) for i, v in enumerate(value)]
        stack.remove(oid)
        return out
    if isinstance(value, dict):
        oid = id(value)
        if oid in stack:
            raise ActorArtError(code, field)
        stack.add(oid)
        out = {}
        for k, v in value.items():
            if not isinstance(k, str):
                raise ActorArtError(code, field)
            out[k] = _json_clone(v, code, field + "." + k, stack)
        stack.remove(oid)
        return out
    raise ActorArtError(code, field)


def _check_unknown(raw, allowed, code, field):
    for key in raw.keys():
        if key not in allowed:
            raise ActorArtError(code, (field + "." + str(key)) if field else str(key))


def _norm_positive_or_none(value, code, field, fill_default=None):
    if value is None or value is _MISSING:
        if fill_default is not None:
            return fill_default
        return None
    if not _is_number(value) or value <= 0:
        raise ActorArtError(code, field)
    return float(value)


def _norm_non_negative_num(value, code, field, default=None):
    if value is _MISSING:
        return default
    if not _is_number(value) or value < 0:
        raise ActorArtError(code, field)
    return float(value)


def _norm_positive_num(value, code, field, default=None):
    if value is _MISSING:
        return default
    if not _is_number(value) or value <= 0:
        raise ActorArtError(code, field)
    return float(value)


def _norm_bool(value, code, field, default=None):
    if value is _MISSING:
        return default
    if not isinstance(value, bool):
        raise ActorArtError(code, field)
    return value


def _norm_priority(value, code, field, default):
    if value is _MISSING:
        return default
    if not isinstance(value, int) or isinstance(value, bool) or value < 0 or value > 100:
        raise ActorArtError(code, field)
    return value


def _norm_config(raw):
    if raw is None:
        raw = {}
    if not _is_dict(raw):
        raise ActorArtError("invalid_config", "config")
    strict_raw = raw.get("strict_unknown_fields", True)
    if not isinstance(strict_raw, bool):
        raise ActorArtError("invalid_config", "strict_unknown_fields")
    strict = strict_raw
    if strict:
        _check_unknown(raw, CONFIG_KEYS, "invalid_config", "")
    out = {}
    schema = raw.get("schema", ART_CONFIG_SCHEMA)
    if schema != ART_CONFIG_SCHEMA:
        raise ActorArtError("invalid_config", "schema")
    out["schema"] = schema
    default_state = raw.get("default_state", "idle")
    if not _is_nonempty_str(default_state):
        raise ActorArtError("invalid_config", "default_state")
    out["default_state"] = default_state
    for key in ("max_events", "max_actors", "max_registered"):
        value = raw.get(key, DEFAULT_CONFIG[key])
        if not isinstance(value, int) or isinstance(value, bool) or value < 1:
            raise ActorArtError("invalid_config", key)
        out[key] = value
    out["strict_unknown_fields"] = strict
    return out


def _norm_style(raw, code, field, default_label):
    if raw is None:
        raw = {}
    if not _is_dict(raw):
        raise ActorArtError(code, field)
    _check_unknown(raw, STYLE_KEYS, code, field)
    shape = raw.get("shape", DEFAULT_STYLE["shape"])
    if shape not in STYLE_SHAPES:
        raise ActorArtError(code, field + ".shape")
    radius = _norm_positive_num(raw.get("radius", _MISSING), code, field + ".radius", DEFAULT_STYLE["radius"])
    width = _norm_positive_num(raw.get("width", _MISSING), code, field + ".width", DEFAULT_STYLE["width"])
    height = _norm_positive_num(raw.get("height", _MISSING), code, field + ".height", DEFAULT_STYLE["height"])
    fill = raw.get("fill", DEFAULT_STYLE["fill"])
    if not _is_nonempty_str(fill):
        raise ActorArtError(code, field + ".fill")
    stroke = raw.get("stroke", None)
    if stroke is not None and not _is_nonempty_str(stroke):
        raise ActorArtError(code, field + ".stroke")
    if "label" in raw:
        label = raw["label"]
        if label is not None and not isinstance(label, str):
            raise ActorArtError(code, field + ".label")
    else:
        label = default_label
    label_color = raw.get("label_color", DEFAULT_STYLE["label_color"])
    if not _is_nonempty_str(label_color):
        raise ActorArtError(code, field + ".label_color")
    opacity = raw.get("opacity", DEFAULT_STYLE["opacity"])
    if not _is_number(opacity) or opacity < 0 or opacity > 1:
        raise ActorArtError(code, field + ".opacity")
    return {
        "shape": shape,
        "radius": radius,
        "width": width,
        "height": height,
        "fill": fill,
        "stroke": stroke,
        "label": label,
        "label_color": label_color,
        "opacity": float(opacity),
    }


def _default_style(label):
    style = _clone(DEFAULT_STYLE)
    style["label"] = label
    return style


def _norm_asset(raw, strict):
    if not _is_dict(raw):
        raise ActorArtError("invalid_asset", "asset")
    if strict:
        _check_unknown(raw, ASSET_KEYS, "invalid_asset", "")
    asset_id = raw.get("id")
    if not _is_nonempty_str(asset_id):
        raise ActorArtError("invalid_asset", "id")
    src = raw.get("src")
    if not _is_nonempty_str(src):
        raise ActorArtError("invalid_asset", "src")
    width = _norm_positive_or_none(raw.get("width", None), "invalid_asset", "width")
    height = _norm_positive_or_none(raw.get("height", None), "invalid_asset", "height")
    kind = raw.get("kind", DEFAULT_ASSET_KIND)
    if kind != "image":
        raise ActorArtError("invalid_asset", "kind")
    tags = raw.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        raise ActorArtError("invalid_asset", "tags")
    meta = _json_clone(raw.get("meta", {}), "invalid_asset", "meta")
    if not _is_dict(meta):
        raise ActorArtError("invalid_asset", "meta")
    return {
        "id": asset_id,
        "src": src,
        "width": width,
        "height": height,
        "kind": kind,
        "tags": list(tags),
        "meta": meta,
    }


def _norm_clip(raw, clip_id, assets, strict):
    field = "clips." + str(clip_id)
    if not _is_nonempty_str(clip_id):
        raise ActorArtError("invalid_clip", "clip_id")
    if not _is_dict(raw):
        raise ActorArtError("invalid_clip", field)
    if strict:
        _check_unknown(raw, CLIP_KEYS, "invalid_clip", field)
    asset_id = raw.get("asset_id")
    if not _is_nonempty_str(asset_id):
        raise ActorArtError("invalid_clip", field + ".asset_id")
    if asset_id not in assets:
        raise ActorArtError("unknown_asset", field + ".asset_id")
    asset = assets[asset_id]
    fps = _norm_positive_num(raw.get("fps", _MISSING), "invalid_clip", field + ".fps", DEFAULT_CLIP_FPS)
    loop_mode = raw.get("loop_mode", DEFAULT_LOOP_MODE)
    if loop_mode not in LOOP_MODES:
        raise ActorArtError("invalid_clip", field + ".loop_mode")
    priority = _norm_priority(raw.get("priority", _MISSING), "invalid_clip", field + ".priority", DEFAULT_PRIORITY)
    interruptible = _norm_bool(raw.get("interruptible", _MISSING), "invalid_clip", field + ".interruptible", True)
    next_state = raw.get("next_state", None)
    if next_state is not None and not _is_nonempty_str(next_state):
        raise ActorArtError("invalid_clip", field + ".next_state")
    meta = _json_clone(raw.get("meta", {}), "invalid_clip", field + ".meta")
    if not _is_dict(meta):
        raise ActorArtError("invalid_clip", field + ".meta")

    single = _norm_bool(raw.get("single", _MISSING), "invalid_clip", field + ".single", False)
    has_frames = "frames" in raw and raw["frames"] is not None
    has_grid = "grid" in raw and raw["grid"] is not None
    has_fw = "frame_width" in raw and raw["frame_width"] is not None
    has_fh = "frame_height" in raw and raw["frame_height"] is not None

    frame_defs = []
    if single:
        if has_frames or has_grid:
            raise ActorArtError("invalid_clip", field)
        if has_fw != has_fh:
            raise ActorArtError("invalid_clip", field)
        if has_fw:
            fw = _norm_positive_num(raw["frame_width"], "invalid_clip", field + ".frame_width")
            fh = _norm_positive_num(raw["frame_height"], "invalid_clip", field + ".frame_height")
        else:
            if asset["width"] is None or asset["height"] is None:
                raise ActorArtError("invalid_clip", field)
            fw = asset["width"]
            fh = asset["height"]
        if asset["width"] is not None and fw > asset["width"] + EPS:
            raise ActorArtError("frame_out_of_bounds", field)
        if asset["height"] is not None and fh > asset["height"] + EPS:
            raise ActorArtError("frame_out_of_bounds", field)
        frame_defs.append({"x": 0.0, "y": 0.0, "width": float(fw), "height": float(fh), "duration": None})
    else:
        if has_fw or has_fh:
            raise ActorArtError("invalid_clip", field)
        if has_frames == has_grid:
            raise ActorArtError("invalid_clip", field)
        if has_frames:
            raw_frames = raw["frames"]
            if not isinstance(raw_frames, list) or len(raw_frames) == 0:
                raise ActorArtError("invalid_clip", field + ".frames")
            for i, fr in enumerate(raw_frames):
                ff = "%s.frames[%d]" % (field, i)
                if not _is_dict(fr):
                    raise ActorArtError("invalid_clip", ff)
                if strict:
                    _check_unknown(fr, FRAME_KEYS, "invalid_clip", ff)
                x = _norm_non_negative_num(fr.get("x", _MISSING), "invalid_clip", ff + ".x", 0.0)
                y = _norm_non_negative_num(fr.get("y", _MISSING), "invalid_clip", ff + ".y", 0.0)
                w = _norm_positive_num(fr.get("width", _MISSING), "invalid_clip", ff + ".width")
                h = _norm_positive_num(fr.get("height", _MISSING), "invalid_clip", ff + ".height")
                dur = fr.get("duration", None)
                if dur is not None:
                    if not _is_number(dur) or dur <= 0:
                        raise ActorArtError("invalid_clip", ff + ".duration")
                    dur = float(dur)
                if asset["width"] is not None and (x < 0 or x + w > asset["width"] + EPS):
                    raise ActorArtError("frame_out_of_bounds", ff)
                if asset["height"] is not None and (y < 0 or y + h > asset["height"] + EPS):
                    raise ActorArtError("frame_out_of_bounds", ff)
                frame_defs.append({"x": float(x), "y": float(y), "width": float(w), "height": float(h), "duration": dur})
        else:
            grid = raw["grid"]
            gf = field + ".grid"
            if not _is_dict(grid):
                raise ActorArtError("invalid_clip", gf)
            if strict:
                _check_unknown(grid, GRID_KEYS, "invalid_clip", gf)
            fw = _norm_positive_num(grid.get("frame_width", _MISSING), "invalid_clip", gf + ".frame_width")
            fh = _norm_positive_num(grid.get("frame_height", _MISSING), "invalid_clip", gf + ".frame_height")
            margin = _norm_non_negative_num(grid.get("margin", _MISSING), "invalid_clip", gf + ".margin", 0.0)
            spacing = _norm_non_negative_num(grid.get("spacing", _MISSING), "invalid_clip", gf + ".spacing", 0.0)
            order = grid.get("order", "row_major")
            if order not in ("row_major", "column_major"):
                raise ActorArtError("invalid_clip", gf + ".order")
            start = grid.get("start", 0)
            if not isinstance(start, int) or isinstance(start, bool) or start < 0:
                raise ActorArtError("invalid_clip", gf + ".start")
            columns = grid.get("columns", _MISSING)
            rows = grid.get("rows", _MISSING)
            if columns is _MISSING or columns is None:
                if asset["width"] is None:
                    raise ActorArtError("invalid_clip", gf + ".columns")
                columns = int(math.floor((asset["width"] - 2 * margin + spacing + EPS) / (fw + spacing)))
            elif not isinstance(columns, int) or isinstance(columns, bool) or columns < 1:
                raise ActorArtError("invalid_clip", gf + ".columns")
            if rows is _MISSING or rows is None:
                if asset["height"] is None:
                    raise ActorArtError("invalid_clip", gf + ".rows")
                rows = int(math.floor((asset["height"] - 2 * margin + spacing + EPS) / (fh + spacing)))
            elif not isinstance(rows, int) or isinstance(rows, bool) or rows < 1:
                raise ActorArtError("invalid_clip", gf + ".rows")
            if columns < 1:
                raise ActorArtError("invalid_clip", gf + ".columns")
            if rows < 1:
                raise ActorArtError("invalid_clip", gf + ".rows")
            total = columns * rows
            count = grid.get("count", None)
            if count is None:
                count = total - start
            elif not isinstance(count, int) or isinstance(count, bool):
                raise ActorArtError("invalid_clip", gf + ".count")
            if start >= total or count < 1 or start + count > total:
                raise ActorArtError("invalid_clip", gf + ".count")
            for i in range(count):
                cell = start + i
                if order == "row_major":
                    col = cell % columns
                    row = cell // columns
                else:
                    row = cell % rows
                    col = cell // rows
                x = margin + col * (fw + spacing)
                y = margin + row * (fh + spacing)
                if asset["width"] is not None and x + fw > asset["width"] + EPS:
                    raise ActorArtError("frame_out_of_bounds", "%s.frame[%d]" % (gf, i))
                if asset["height"] is not None and y + fh > asset["height"] + EPS:
                    raise ActorArtError("frame_out_of_bounds", "%s.frame[%d]" % (gf, i))
                frame_defs.append({"x": float(x), "y": float(y), "width": float(fw), "height": float(fh), "duration": None})

    frames = []
    for fr in frame_defs:
        dur = fr["duration"] if fr["duration"] is not None else 1.0 / float(fps)
        frames.append({
            "x": fr["x"], "y": fr["y"], "width": fr["width"], "height": fr["height"],
            "duration": float(dur),
        })

    events_raw = raw.get("events", [])
    if not isinstance(events_raw, list):
        raise ActorArtError("invalid_clip", field + ".events")
    events = []
    for i, ev in enumerate(events_raw):
        ef = "%s.events[%d]" % (field, i)
        if not _is_dict(ev):
            raise ActorArtError("invalid_clip", ef)
        if strict:
            _check_unknown(ev, FRAME_EVENT_KEYS, "invalid_clip", ef)
        frame_no = ev.get("frame", _MISSING)
        if not isinstance(frame_no, int) or isinstance(frame_no, bool) or frame_no < 0 or frame_no >= len(frames):
            raise ActorArtError("invalid_clip", ef + ".frame")
        name = ev.get("name")
        if not _is_nonempty_str(name):
            raise ActorArtError("invalid_clip", ef + ".name")
        payload = _json_clone(ev.get("payload", None), "invalid_clip", ef + ".payload")
        events.append({"frame": frame_no, "name": name, "payload": payload})

    return {
        "id": clip_id,
        "asset_id": asset_id,
        "frames": frames,
        "fps": float(fps),
        "loop_mode": loop_mode,
        "next_state": next_state,
        "priority": priority,
        "interruptible": interruptible,
        "events": events,
        "meta": meta,
    }


def _norm_state_map(raw_states, clips, strict):
    if not isinstance(raw_states, dict) or len(raw_states) == 0:
        raise ActorArtError("invalid_state_map", "states")
    state_keys = []
    for name in raw_states.keys():
        if not _is_nonempty_str(name):
            raise ActorArtError("invalid_state_map", "states")
        state_keys.append(name)
    out = {}
    for name in state_keys:
        raw = raw_states[name]
        sf = "states." + name
        if not _is_dict(raw):
            raise ActorArtError("invalid_state_map", sf)
        if strict:
            _check_unknown(raw, STATE_BINDING_KEYS, "invalid_state_map", sf)
        clip_id = raw.get("clip_id")
        if not _is_nonempty_str(clip_id):
            raise ActorArtError("invalid_state_map", sf + ".clip_id")
        if clip_id not in clips:
            raise ActorArtError("unknown_clip", sf + ".clip_id")
        clip = clips[clip_id]
        priority = _norm_priority(raw.get("priority", _MISSING), "invalid_state_map", sf + ".priority", clip["priority"])
        interruptible = _norm_bool(raw.get("interruptible", _MISSING), "invalid_state_map", sf + ".interruptible", clip["interruptible"])
        loop_mode = raw.get("loop_mode", clip["loop_mode"])
        if loop_mode not in LOOP_MODES:
            raise ActorArtError("invalid_state_map", sf + ".loop_mode")
        next_state = raw.get("next_state", clip["next_state"])
        if next_state is not None:
            if not _is_nonempty_str(next_state) or next_state not in state_keys:
                raise ActorArtError("invalid_state_map", sf + ".next_state")
        restart_on_enter = _norm_bool(raw.get("restart_on_enter", _MISSING), "invalid_state_map", sf + ".restart_on_enter", True)
        out[name] = {
            "clip_id": clip_id,
            "priority": priority,
            "interruptible": interruptible,
            "loop_mode": loop_mode,
            "next_state": next_state,
            "restart_on_enter": restart_on_enter,
        }
    for cid, clip in clips.items():
        if clip["next_state"] is not None and clip["next_state"] not in state_keys:
            raise ActorArtError("invalid_state_map", "clips.%s.next_state" % cid)
    if "dead" in out:
        dead = out["dead"]
        if dead["priority"] != 100 or dead["interruptible"] is not False or dead["loop_mode"] != "once_hold":
            raise ActorArtError("invalid_state_map", "states.dead")
    return out


def _norm_appearance(raw, assets, strict):
    if not _is_dict(raw):
        raise ActorArtError("invalid_appearance", "appearance")
    if strict:
        _check_unknown(raw, APPEARANCE_KEYS, "invalid_appearance", "")
    schema = raw.get("schema", APPEARANCE_SCHEMA)
    if schema != APPEARANCE_SCHEMA:
        raise ActorArtError("invalid_appearance", "schema")
    app_id = raw.get("id")
    if not _is_nonempty_str(app_id):
        raise ActorArtError("invalid_appearance", "id")
    name = raw.get("name", "")
    if not isinstance(name, str):
        raise ActorArtError("invalid_appearance", "name")
    kind = raw.get("kind", "other")
    if kind not in APPEARANCE_KINDS:
        raise ActorArtError("invalid_appearance", "kind")
    tags = raw.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        raise ActorArtError("invalid_appearance", "tags")
    meta = _json_clone(raw.get("meta", {}), "invalid_appearance", "meta")
    if not _is_dict(meta):
        raise ActorArtError("invalid_appearance", "meta")

    clips_raw = raw.get("clips")
    clips = {}
    if isinstance(clips_raw, dict):
        if len(clips_raw) == 0:
            raise ActorArtError("invalid_appearance", "clips")
        for key, cval in clips_raw.items():
            if not _is_nonempty_str(key):
                raise ActorArtError("invalid_clip", "clips")
            if not _is_dict(cval):
                raise ActorArtError("invalid_clip", "clips." + key)
            if "id" in cval and cval["id"] != key:
                raise ActorArtError("invalid_clip", "clips." + key + ".id")
            clip_in = dict(cval)
            clip_in["id"] = key
            clips[key] = _norm_clip(clip_in, key, assets, strict)
    elif isinstance(clips_raw, list):
        if len(clips_raw) == 0:
            raise ActorArtError("invalid_appearance", "clips")
        for i, cval in enumerate(clips_raw):
            if not _is_dict(cval):
                raise ActorArtError("invalid_clip", "clips[%d]" % i)
            cid = cval.get("id")
            if not _is_nonempty_str(cid):
                raise ActorArtError("invalid_clip", "clips[%d].id" % i)
            if cid in clips:
                raise ActorArtError("duplicate_clip", "clips." + cid)
            clips[cid] = _norm_clip(cval, cid, assets, strict)
    else:
        raise ActorArtError("invalid_appearance", "clips")

    states = _norm_state_map(raw.get("states"), clips, strict)
    state_keys = list(states.keys())
    if "default_state" in raw and raw["default_state"] is not None:
        default_state = raw["default_state"]
        if not _is_nonempty_str(default_state) or default_state not in states:
            raise ActorArtError("invalid_state_map", "default_state")
    else:
        default_state = "idle" if "idle" in states else state_keys[0]

    draw_size_raw = raw.get("draw_size", None)
    draw_size = None
    if draw_size_raw is not None:
        if not _is_dict(draw_size_raw):
            raise ActorArtError("invalid_appearance", "draw_size")
        if strict:
            _check_unknown(draw_size_raw, ["width", "height"], "invalid_appearance", "draw_size")
        dw = _norm_positive_num(draw_size_raw.get("width", _MISSING), "invalid_appearance", "draw_size.width")
        dh = _norm_positive_num(draw_size_raw.get("height", _MISSING), "invalid_appearance", "draw_size.height")
        draw_size = {"width": float(dw), "height": float(dh)}

    anchor_raw = raw.get("anchor", DEFAULT_ANCHOR)
    if not _is_dict(anchor_raw):
        raise ActorArtError("invalid_appearance", "anchor")
    if strict:
        _check_unknown(anchor_raw, ["x", "y"], "invalid_appearance", "anchor")
    ax = anchor_raw.get("x", _MISSING)
    ay = anchor_raw.get("y", _MISSING)
    if ax is _MISSING or ay is _MISSING:
        if "x" not in anchor_raw and "y" not in anchor_raw:
            ax, ay = DEFAULT_ANCHOR["x"], DEFAULT_ANCHOR["y"]
        else:
            raise ActorArtError("invalid_appearance", "anchor")
    if not _is_number(ax) or not _is_number(ay) or ax < 0 or ax > 1 or ay < 0 or ay > 1:
        raise ActorArtError("invalid_appearance", "anchor")
    anchor = {"x": float(ax), "y": float(ay)}

    placeholder_present = "placeholder" in raw and raw["placeholder"] is not None
    if placeholder_present:
        placeholder = _norm_style(raw["placeholder"], "invalid_appearance", "placeholder", None)
    else:
        placeholder = _default_style(None)
    if "fallback" in raw and raw["fallback"] is not None:
        fallback = _norm_style(raw["fallback"], "invalid_appearance", "fallback", "")
    elif placeholder_present:
        inherited = _clone(placeholder)
        if inherited["label"] is None:
            inherited["label"] = ""
        fallback = inherited
    else:
        fallback = _default_style("")

    return {
        "schema": APPEARANCE_SCHEMA,
        "id": app_id,
        "name": name,
        "kind": kind,
        "clips": clips,
        "states": states,
        "default_state": default_state,
        "draw_size": draw_size,
        "anchor": anchor,
        "fallback": fallback,
        "placeholder": placeholder,
        "tags": list(tags),
        "meta": meta,
    }


class ActorArt:
    """GM018 角色美术表现核心（P0）"""

    def __init__(self, config):
        self.config = _clone(config)
        self._assets = {}
        self._appearances = {}
        self._actors = {}
        self._events = []
        self.revision = 0
        self.tick_count = 0
        self.dropped_events = 0

    # ---------- 内部工具 ----------
    def _push_event(self, event_type, payload, revision):
        event = {
            "type": event_type,
            "actor_id": payload.get("actor_id"),
            "payload": _clone(payload),
            "revision": revision,
        }
        self._events.append(event)
        limit = self.config["max_events"]
        while len(self._events) > limit:
            self._events.pop(0)
            self.dropped_events += 1

    def _emit(self, event_type, payload, revision):
        self._push_event(event_type, payload, revision)

    def _append_frame_events(self, out, actor, app, clip, frame_index):
        for ev in clip["events"]:
            if ev["frame"] == frame_index:
                out.append(("frame_event", {
                    "actor_id": actor["actor_id"],
                    "state": actor["state"],
                    "clip_id": clip["id"],
                    "frame_index": frame_index,
                    "name": ev["name"],
                    "payload": _clone(ev["payload"]),
                }))

    def _emit_frame_events_for_rev(self, actor, app, clip, frame_index, revision):
        for ev in clip["events"]:
            if ev["frame"] == frame_index:
                self._emit("frame_event", {
                    "actor_id": actor["actor_id"],
                    "state": actor["state"],
                    "clip_id": clip["id"],
                    "frame_index": frame_index,
                    "name": ev["name"],
                    "payload": _clone(ev["payload"]),
                }, revision)

    def _playback(self, app, actor, clip):
        binding = app["states"].get(actor["state"])
        if binding is not None and binding["clip_id"] == actor["clip_id"]:
            return binding["loop_mode"], binding["next_state"]
        return clip["loop_mode"], clip["next_state"]

    def _new_actor(self, actor_id, appearance_id, placeholder, state, clip_id):
        return {
            "actor_id": actor_id,
            "appearance_id": appearance_id,
            "placeholder": placeholder,
            "state": state,
            "clip_id": clip_id,
            "frame_index": 0 if clip_id is not None else None,
            "frame_elapsed": 0.0,
            "elapsed": 0.0,
            "loop_count": 0,
            "finished": False,
            "paused": False,
            "speed": 1.0,
            "scale": 1.0,
            "flip_x": False,
            "flip_y": False,
            "opacity": 1.0,
            "tint": None,
            "flash": None,
            "revision": 0,
        }

    def _actor_view(self, actor):
        return {
            "actor_id": actor["actor_id"],
            "appearance_id": actor["appearance_id"],
            "is_placeholder": actor["appearance_id"] is None,
            "state": actor["state"],
            "clip_id": actor["clip_id"],
            "frame_index": actor["frame_index"],
            "frame_elapsed": actor["frame_elapsed"],
            "elapsed": actor["elapsed"],
            "loop_count": actor["loop_count"],
            "finished": actor["finished"],
            "paused": actor["paused"],
            "speed": actor["speed"],
            "scale": actor["scale"],
            "flip_x": actor["flip_x"],
            "flip_y": actor["flip_y"],
            "opacity": actor["opacity"],
            "tint": _clone(actor["tint"]),
            "flash": _clone(actor["flash"]),
        }

    def _resolve_bind(self, actor_id, options, keys):
        if not _is_dict(options):
            return None, _fail("invalid_actor", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in keys:
                    return None, _fail("invalid_actor", field="options." + str(k))
        appearance_id = options.get("appearance_id")
        placeholder_raw = options.get("placeholder")
        initial_state = options.get("initialState")
        if appearance_id is None:
            try:
                if placeholder_raw is None:
                    style = _default_style(actor_id)
                else:
                    style = _norm_style(placeholder_raw, "invalid_actor", "placeholder", actor_id)
            except ActorArtError as exc:
                return None, _from_error(exc)
            return {"appearance_id": None, "placeholder": style, "state": None, "clip_id": None}, None
        if not isinstance(appearance_id, str) or appearance_id not in self._appearances:
            return None, _fail("unknown_appearance", field="appearance_id")
        app = self._appearances[appearance_id]
        state = app["default_state"] if initial_state is None else initial_state
        if not isinstance(state, str) or state not in app["states"]:
            return None, _fail("unknown_state", field="initialState")
        if placeholder_raw is not None:
            try:
                _norm_style(placeholder_raw, "invalid_option", "placeholder", actor_id)
            except ActorArtError as exc:
                return None, _from_error(exc)
        return {
            "appearance_id": appearance_id,
            "placeholder": None,
            "state": state,
            "clip_id": app["states"][state]["clip_id"],
        }, None

    # ---------- 注册表 ----------
    def register_asset(self, raw):
        try:
            asset = _norm_asset(raw, self.config["strict_unknown_fields"])
        except ActorArtError as exc:
            return _from_error(exc)
        aid = asset["id"]
        if aid in self._assets:
            return _fail("duplicate_asset", field="id")
        if len(self._assets) >= self.config["max_registered"]:
            return _fail("registry_limit_reached", field="assets")
        self._assets[aid] = asset
        self.revision += 1
        return {"ok": True, "asset": _clone(asset), "revision": self.revision}

    def get_asset(self, asset_id):
        if asset_id not in self._assets:
            return None
        return _clone(self._assets[asset_id])

    def list_assets(self):
        return [_clone(v) for v in self._assets.values()]

    def unregister_asset(self, asset_id):
        if asset_id not in self._assets:
            return _fail("unknown_asset", field="asset_id")
        for app in self._appearances.values():
            for clip in app["clips"].values():
                if clip["asset_id"] == asset_id:
                    return _fail("asset_in_use", field="asset_id", appearance_id=app["id"], clip_id=clip["id"])
        del self._assets[asset_id]
        self.revision += 1
        return {"ok": True, "asset_id": asset_id, "revision": self.revision}

    def register_appearance(self, raw):
        try:
            app = _norm_appearance(raw, self._assets, self.config["strict_unknown_fields"])
        except ActorArtError as exc:
            return _from_error(exc)
        aid = app["id"]
        if aid in self._appearances:
            return _fail("duplicate_appearance", field="id")
        if len(self._appearances) >= self.config["max_registered"]:
            return _fail("registry_limit_reached", field="appearances")
        self._appearances[aid] = app
        self.revision += 1
        return {"ok": True, "appearance": _clone(app), "revision": self.revision}

    def get_appearance(self, appearance_id):
        if appearance_id not in self._appearances:
            return None
        return _clone(self._appearances[appearance_id])

    def list_appearances(self):
        return [_clone(v) for v in self._appearances.values()]

    def unregister_appearance(self, appearance_id):
        if appearance_id not in self._appearances:
            return _fail("unknown_appearance", field="appearance_id")
        for actor in self._actors.values():
            if actor["appearance_id"] == appearance_id:
                return _fail("appearance_in_use", field="appearance_id", actor_id=actor["actor_id"])
        del self._appearances[appearance_id]
        self.revision += 1
        return {"ok": True, "appearance_id": appearance_id, "revision": self.revision}

    # ---------- 绑定生命周期 ----------
    def bind_actor(self, options=None):
        if not _is_dict(options):
            return _fail("invalid_actor", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in BIND_KEYS:
                    return _fail("invalid_actor", field="options." + str(k))
        actor_id = options.get("actor_id")
        if not _is_nonempty_str(actor_id):
            return _fail("invalid_actor", field="actor_id")
        if actor_id in self._actors:
            return _fail("duplicate_actor", field="actor_id")
        if len(self._actors) >= self.config["max_actors"]:
            return _fail("actor_limit_reached", field="actor_id")
        resolved, err = self._resolve_bind(actor_id, options, BIND_KEYS)
        if err is not None:
            return err
        actor = self._new_actor(actor_id, resolved["appearance_id"], resolved["placeholder"], resolved["state"], resolved["clip_id"])
        self._actors[actor_id] = actor
        self.revision += 1
        actor["revision"] = self.revision
        rev = self.revision
        is_placeholder = resolved["appearance_id"] is None
        self._push_event("actor_bound", {
            "actor_id": actor_id,
            "appearance_id": resolved["appearance_id"],
            "placeholder": is_placeholder,
            "rebound": False,
            "initial_state": resolved["state"],
        }, rev)
        if not is_placeholder:
            app = self._appearances[resolved["appearance_id"]]
            self._push_event("state_changed", {
                "actor_id": actor_id, "from_state": None, "to_state": resolved["state"],
                "forced": False, "reason": "initial",
            }, rev)
            self._push_event("clip_started", {
                "actor_id": actor_id, "state": resolved["state"], "clip_id": resolved["clip_id"],
                "restart": False, "start_frame": 0,
            }, rev)
            clip = app["clips"][resolved["clip_id"]]
            self._emit_frame_events_for_rev(actor, app, clip, 0, rev)
        return {
            "ok": True, "actor_id": actor_id, "appearance_id": resolved["appearance_id"],
            "placeholder": is_placeholder, "state": resolved["state"], "clip_id": resolved["clip_id"],
            "revision": rev,
        }

    def rebind_actor(self, actor_id, options=None):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not _is_dict(options):
            return _fail("invalid_actor", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in REBIND_KEYS:
                    return _fail("invalid_actor", field="options." + str(k))
        resolved, err = self._resolve_bind(actor_id, options, REBIND_KEYS)
        if err is not None:
            return err
        actor = self._actors[actor_id]
        old_state = actor["state"]
        fresh = self._new_actor(actor_id, resolved["appearance_id"], resolved["placeholder"], resolved["state"], resolved["clip_id"])
        actor.clear()
        actor.update(fresh)
        self.revision += 1
        actor["revision"] = self.revision
        rev = self.revision
        is_placeholder = resolved["appearance_id"] is None
        self._push_event("actor_bound", {
            "actor_id": actor_id, "appearance_id": resolved["appearance_id"], "placeholder": is_placeholder,
            "rebound": True, "initial_state": resolved["state"],
        }, rev)
        if not is_placeholder:
            app = self._appearances[resolved["appearance_id"]]
            self._push_event("state_changed", {
                "actor_id": actor_id, "from_state": old_state, "to_state": resolved["state"],
                "forced": False, "reason": "rebind",
            }, rev)
            self._push_event("clip_started", {
                "actor_id": actor_id, "state": resolved["state"], "clip_id": resolved["clip_id"],
                "restart": False, "start_frame": 0,
            }, rev)
            clip = app["clips"][resolved["clip_id"]]
            self._emit_frame_events_for_rev(actor, app, clip, 0, rev)
        return {
            "ok": True, "actor_id": actor_id, "appearance_id": resolved["appearance_id"],
            "placeholder": is_placeholder, "state": resolved["state"], "clip_id": resolved["clip_id"],
            "revision": rev, "rebound": True,
        }

    def unbind_actor(self, actor_id):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors.pop(actor_id)
        self.revision += 1
        rev = self.revision
        self._push_event("actor_unbound", {
            "actor_id": actor_id, "appearance_id": actor["appearance_id"],
            "placeholder": actor["appearance_id"] is None,
        }, rev)
        return {"ok": True, "actor_id": actor_id, "revision": rev}

    def list_actors(self):
        return [self._actor_view(a) for a in self._actors.values()]

    def get_actor(self, actor_id):
        if actor_id not in self._actors:
            return None
        return self._actor_view(self._actors[actor_id])

    get_actor_view = get_actor

    # ---------- 状态机 / 片段 ----------
    def _norm_state_options(self, options, allowed, field="options"):
        if options is None:
            options = {}
        if not _is_dict(options):
            raise ActorArtError("invalid_option", field)
        if self.config["strict_unknown_fields"]:
            _check_unknown(options, allowed, "invalid_option", field)
        restart = options.get("restart", False)
        force = options.get("force", False)
        if not isinstance(restart, bool) or not isinstance(force, bool):
            raise ActorArtError("invalid_option", field)
        speed_present = "speed" in options
        speed = options.get("speed")
        if speed_present:
            if not _is_number(speed) or speed < 0:
                raise ActorArtError("invalid_option", "speed")
            speed = float(speed)
        state_name_present = "stateName" in options
        state_name = options.get("stateName")
        if state_name_present and not _is_nonempty_str(state_name):
            raise ActorArtError("invalid_option", "stateName")
        return {"restart": restart, "force": force, "speed_present": speed_present, "speed": speed,
                "state_name_present": state_name_present, "state_name": state_name}

    def set_state(self, actor_id, state, options=None):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        try:
            opts = self._norm_state_options(options, SET_STATE_KEYS)
        except ActorArtError as exc:
            return _from_error(exc)
        actor = self._actors[actor_id]
        if actor["appearance_id"] is None:
            return _fail("unknown_state", field="state")
        app = self._appearances[actor["appearance_id"]]
        if not isinstance(state, str) or state not in app["states"]:
            return _fail("unknown_state", field="state")
        current = actor["state"]
        restart = opts["restart"]
        force = opts["force"]
        if current == "dead":
            if state != "dead" and not force:
                return _fail("actor_dead", field="state")
            if state == "dead" and restart and not force:
                return _fail("actor_dead", field="state")
        same_state = state == current
        if same_state and not restart:
            return {"ok": True, "changed": False, "actor_id": actor_id, "state": current,
                    "clip_id": actor["clip_id"], "revision": self.revision}
        if not same_state and not force:
            cur_binding = app["states"][current]
            target_binding = app["states"][state]
            if target_binding["priority"] < cur_binding["priority"]:
                if not (cur_binding["interruptible"] or actor["finished"]):
                    return _fail("transition_rejected", field="state")
        old_state = current
        actor["state"] = state
        actor["clip_id"] = app["states"][state]["clip_id"]
        actor["frame_index"] = 0
        actor["frame_elapsed"] = 0.0
        actor["elapsed"] = 0.0
        actor["loop_count"] = 0
        actor["finished"] = False
        if opts["speed_present"]:
            actor["speed"] = opts["speed"]
        self.revision += 1
        actor["revision"] = self.revision
        rev = self.revision
        self._push_event("state_changed", {
            "actor_id": actor_id, "from_state": old_state, "to_state": state,
            "forced": bool(force), "reason": "restart" if same_state else "set_state",
        }, rev)
        self._push_event("clip_started", {
            "actor_id": actor_id, "state": state, "clip_id": actor["clip_id"],
            "restart": bool(same_state and restart), "start_frame": 0,
        }, rev)
        clip = app["clips"][actor["clip_id"]]
        self._emit_frame_events_for_rev(actor, app, clip, 0, rev)
        return {
            "ok": True, "changed": True, "actor_id": actor_id, "state": state,
            "clip_id": actor["clip_id"], "from_state": old_state, "forced": bool(force),
            "restart": bool(same_state and restart), "revision": rev,
        }

    def play_clip(self, actor_id, clip_id, options=None):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        try:
            opts = self._norm_state_options(options, PLAY_CLIP_KEYS)
        except ActorArtError as exc:
            return _from_error(exc)
        actor = self._actors[actor_id]
        if actor["appearance_id"] is None:
            return _fail("unknown_clip", field="clip_id")
        app = self._appearances[actor["appearance_id"]]
        if not isinstance(clip_id, str) or clip_id not in app["clips"]:
            return _fail("unknown_clip", field="clip_id")
        if actor["state"] == "dead" and not opts["force"]:
            return _fail("actor_dead", field="clip_id")
        actor["clip_id"] = clip_id
        actor["frame_index"] = 0
        actor["frame_elapsed"] = 0.0
        actor["elapsed"] = 0.0
        actor["loop_count"] = 0
        actor["finished"] = False
        if opts["speed_present"]:
            actor["speed"] = opts["speed"]
        self.revision += 1
        actor["revision"] = self.revision
        rev = self.revision
        self._push_event("clip_started", {
            "actor_id": actor_id, "state": actor["state"], "clip_id": clip_id,
            "restart": bool(opts["restart"]), "start_frame": 0,
        }, rev)
        clip = app["clips"][clip_id]
        self._emit_frame_events_for_rev(actor, app, clip, 0, rev)
        return {"ok": True, "changed": True, "actor_id": actor_id, "state": actor["state"],
                "clip_id": clip_id, "revision": rev}

    # ---------- 帧推进 ----------
    def _advance_actor(self, actor, dt):
        events = []
        changed = False
        if actor["paused"]:
            return False, events
        flash = actor["flash"]
        if flash is not None:
            flash["elapsed"] += dt
            strength = 1.0 - (flash["elapsed"] / flash["duration"])
            if strength <= EPS:
                actor["flash"] = None
            else:
                flash["strength"] = strength
            changed = True
        if actor["appearance_id"] is None:
            return changed, events
        dt_eff = dt * actor["speed"]
        if dt_eff <= 0:
            return changed, events
        remaining = dt_eff
        guard = 0
        while remaining > EPS:
            guard += 1
            if guard > 100000:
                break
            app = self._appearances.get(actor["appearance_id"])
            clip = app["clips"].get(actor["clip_id"]) if app else None
            if clip is None or actor["finished"]:
                break
            fi = actor["frame_index"]
            if fi is None or fi < 0 or fi >= len(clip["frames"]):
                break
            dur = clip["frames"][fi]["duration"]
            left = dur - actor["frame_elapsed"]
            if left < 0:
                left = 0.0
            if remaining + EPS < left:
                actor["frame_elapsed"] += remaining
                actor["elapsed"] += remaining
                remaining = 0.0
                changed = True
                break
            remaining = max(0.0, remaining - left)
            actor["elapsed"] += left
            actor["frame_elapsed"] = 0.0
            changed = True
            loop_mode, next_state = self._playback(app, actor, clip)
            if fi + 1 < len(clip["frames"]):
                actor["frame_index"] = fi + 1
                self._append_frame_events(events, actor, app, clip, fi + 1)
                if remaining <= EPS:
                    remaining = 0.0
                    break
                continue
            if loop_mode == "loop":
                actor["frame_index"] = 0
                actor["loop_count"] += 1
                events.append(("clip_looped", {
                    "actor_id": actor["actor_id"], "state": actor["state"],
                    "clip_id": actor["clip_id"], "loop_count": actor["loop_count"],
                }))
                self._append_frame_events(events, actor, app, clip, 0)
                if remaining <= EPS:
                    remaining = 0.0
                    break
                continue
            if loop_mode == "once_hold":
                actor["frame_index"] = fi
                actor["frame_elapsed"] = dur
                actor["finished"] = True
                events.append(("clip_finished", {
                    "actor_id": actor["actor_id"], "state": actor["state"],
                    "clip_id": actor["clip_id"], "loop_mode": "once_hold", "next_state": None,
                }))
                remaining = 0.0
                break
            target = next_state or app["default_state"]
            events.append(("clip_finished", {
                "actor_id": actor["actor_id"], "state": actor["state"],
                "clip_id": actor["clip_id"], "loop_mode": "once_return", "next_state": target,
            }))
            old_state = actor["state"]
            binding = app["states"][target]
            actor["state"] = target
            actor["clip_id"] = binding["clip_id"]
            actor["frame_index"] = 0
            actor["frame_elapsed"] = 0.0
            actor["elapsed"] = 0.0
            actor["loop_count"] = 0
            actor["finished"] = False
            events.append(("state_changed", {
                "actor_id": actor["actor_id"], "from_state": old_state, "to_state": target,
                "forced": False, "reason": "auto_return",
            }))
            events.append(("clip_started", {
                "actor_id": actor["actor_id"], "state": target, "clip_id": actor["clip_id"],
                "restart": False, "start_frame": 0,
            }))
            new_clip = app["clips"][actor["clip_id"]]
            self._append_frame_events(events, actor, app, new_clip, 0)
            if remaining <= EPS:
                remaining = 0.0
                break
        return changed, events

    def _run_tick(self, actor, dt):
        changed, specs = self._advance_actor(actor, dt)
        if not changed:
            return False
        self.revision += 1
        rev = self.revision
        actor["revision"] = rev
        for etype, payload in specs:
            self._push_event(etype, payload, rev)
        return True

    def tick(self, dt):
        if not _is_number(dt) or dt < 0:
            return _fail("invalid_dt", field="dt")
        dt = float(dt)
        self.tick_count += 1
        any_changed = False
        if dt > 0:
            for actor in list(self._actors.values()):
                if self._run_tick(actor, dt):
                    any_changed = True
        return {"ok": True, "dt": dt, "tick_count": self.tick_count,
                "changed": any_changed, "revision": self.revision}

    def tick_actor(self, actor_id, dt):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not _is_number(dt) or dt < 0:
            return _fail("invalid_dt", field="dt")
        dt = float(dt)
        self.tick_count += 1
        changed = False
        if dt > 0:
            changed = self._run_tick(self._actors[actor_id], dt)
        return {"ok": True, "actor_id": actor_id, "dt": dt, "tick_count": self.tick_count,
                "changed": changed, "revision": self.revision}

    # ---------- 修饰 / 控制 ----------
    def pause_actor(self, actor_id):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        if actor["paused"]:
            return {"ok": True, "changed": False, "actor_id": actor_id, "paused": True, "revision": self.revision}
        actor["paused"] = True
        self.revision += 1
        actor["revision"] = self.revision
        return {"ok": True, "changed": True, "actor_id": actor_id, "paused": True, "revision": self.revision}

    def resume_actor(self, actor_id):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        if not actor["paused"]:
            return {"ok": True, "changed": False, "actor_id": actor_id, "paused": False, "revision": self.revision}
        actor["paused"] = False
        self.revision += 1
        actor["revision"] = self.revision
        return {"ok": True, "changed": True, "actor_id": actor_id, "paused": False, "revision": self.revision}

    def set_speed(self, actor_id, speed):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not _is_number(speed) or speed < 0:
            return _fail("invalid_option", field="speed")
        actor = self._actors[actor_id]
        speed = float(speed)
        if actor["speed"] == speed:
            return {"ok": True, "changed": False, "actor_id": actor_id, "speed": speed, "revision": self.revision}
        actor["speed"] = speed
        self.revision += 1
        actor["revision"] = self.revision
        return {"ok": True, "changed": True, "actor_id": actor_id, "speed": speed, "revision": self.revision}

    def set_transform(self, actor_id, options=None):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if not _is_dict(options):
            return _fail("invalid_option", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in TRANSFORM_KEYS:
                    return _fail("invalid_option", field="options." + str(k))
        actor = self._actors[actor_id]
        updates = {}
        if "scale" in options:
            v = options["scale"]
            if not _is_number(v) or v <= 0:
                return _fail("invalid_option", field="scale")
            updates["scale"] = float(v)
        if "flip_x" in options:
            v = options["flip_x"]
            if not isinstance(v, bool):
                return _fail("invalid_option", field="flip_x")
            updates["flip_x"] = v
        if "flip_y" in options:
            v = options["flip_y"]
            if not isinstance(v, bool):
                return _fail("invalid_option", field="flip_y")
            updates["flip_y"] = v
        if "opacity" in options:
            v = options["opacity"]
            if not _is_number(v) or v < 0 or v > 1:
                return _fail("invalid_option", field="opacity")
            updates["opacity"] = float(v)
        if "tint" in options:
            v = options["tint"]
            if v is None:
                updates["tint"] = None
            else:
                try:
                    updates["tint"] = _json_clone(v, "invalid_option", "tint")
                except ActorArtError as exc:
                    return _from_error(exc)
                if not isinstance(updates["tint"], (str, dict)):
                    return _fail("invalid_option", field="tint")
        changed = False
        for key, val in updates.items():
            if actor[key] != val:
                changed = True
        if not changed:
            return {"ok": True, "changed": False, "actor_id": actor_id, "revision": self.revision}
        for key, val in updates.items():
            actor[key] = _clone(val)
        self.revision += 1
        actor["revision"] = self.revision
        return {"ok": True, "changed": True, "actor_id": actor_id, "revision": self.revision}

    def trigger_flash(self, actor_id, options=None):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        if options is None:
            options = {}
        if not _is_dict(options):
            return _fail("invalid_option", field="options")
        if self.config["strict_unknown_fields"]:
            for k in options.keys():
                if k not in FLASH_KEYS:
                    return _fail("invalid_option", field="options." + str(k))
        color = options.get("color", DEFAULT_FLASH_COLOR)
        if isinstance(color, str):
            if color.strip() == "":
                return _fail("invalid_option", field="color")
        elif isinstance(color, dict):
            try:
                color = _json_clone(color, "invalid_option", "color")
            except ActorArtError as exc:
                return _from_error(exc)
        else:
            return _fail("invalid_option", field="color")
        alpha = options.get("alpha", DEFAULT_FLASH_ALPHA)
        if not _is_number(alpha) or alpha < 0 or alpha > 1:
            return _fail("invalid_option", field="alpha")
        duration = options.get("duration", DEFAULT_FLASH_DURATION)
        if not _is_number(duration) or duration <= 0:
            return _fail("invalid_option", field="duration")
        actor = self._actors[actor_id]
        actor["flash"] = {
            "active": True,
            "color": _clone(color),
            "alpha": float(alpha),
            "elapsed": 0.0,
            "duration": float(duration),
            "strength": 1.0,
        }
        self.revision += 1
        actor["revision"] = self.revision
        return {"ok": True, "actor_id": actor_id, "flash": _clone(actor["flash"]), "revision": self.revision}

    def clear_flash(self, actor_id):
        if actor_id not in self._actors:
            return _fail("unknown_actor", field="actor_id")
        actor = self._actors[actor_id]
        if actor["flash"] is None:
            return {"ok": True, "changed": False, "actor_id": actor_id, "revision": self.revision}
        actor["flash"] = None
        self.revision += 1
        actor["revision"] = self.revision
        return {"ok": True, "changed": True, "actor_id": actor_id, "revision": self.revision}

    # ---------- 绘制描述 / 视图 ----------
    def _flash_draw(self, actor):
        flash = actor["flash"]
        if flash is None:
            return None
        strength = 1.0 - (flash["elapsed"] / flash["duration"])
        if strength <= 0:
            return None
        return {
            "color": _clone(flash["color"]),
            "alpha": float(flash["alpha"]) * strength,
            "strength": strength,
        }

    def _fallback_draw(self, actor, appearance_id, state, clip_id, reason, style, anchor):
        return {
            "actor_id": actor["actor_id"],
            "appearance_id": appearance_id,
            "state": state,
            "clip_id": clip_id,
            "frame_index": None,
            "asset_id": None,
            "source_rect": None,
            "dest_size": None,
            "offset": {"x": 0.0, "y": 0.0},
            "anchor": _clone(anchor),
            "rotation": 0.0,
            "flip_x": actor["flip_x"],
            "flip_y": actor["flip_y"],
            "opacity": actor["opacity"],
            "tint": _clone(actor["tint"]),
            "flash": self._flash_draw(actor),
            "visible": actor["opacity"] > 0,
            "fallback": _clone(style),
            "fallback_reason": reason,
            "revision": self.revision,
        }

    def get_draw_list(self):
        out = []
        for actor in self._actors.values():
            if actor["appearance_id"] is None:
                style = _clone(actor["placeholder"]) if actor["placeholder"] is not None else _default_style(actor["actor_id"])
                out.append(self._fallback_draw(actor, None, None, None, "placeholder_binding", style, _clone(DEFAULT_ANCHOR)))
                continue
            app = self._appearances.get(actor["appearance_id"])
            if app is None:
                out.append(self._fallback_draw(actor, actor["appearance_id"], actor["state"], actor["clip_id"], "missing_state", _default_style(""), _clone(DEFAULT_ANCHOR)))
                continue
            state = actor["state"]
            if state not in app["states"]:
                out.append(self._fallback_draw(actor, actor["appearance_id"], state, actor["clip_id"], "missing_state", app["fallback"], app["anchor"]))
                continue
            clip = app["clips"].get(actor["clip_id"])
            if clip is None:
                out.append(self._fallback_draw(actor, actor["appearance_id"], state, actor["clip_id"], "missing_clip", app["fallback"], app["anchor"]))
                continue
            asset = self._assets.get(clip["asset_id"])
            if asset is None:
                out.append(self._fallback_draw(actor, actor["appearance_id"], state, actor["clip_id"], "missing_asset", app["fallback"], app["anchor"]))
                continue
            frame = clip["frames"][actor["frame_index"]]
            base_w = app["draw_size"]["width"] if app["draw_size"] is not None else frame["width"]
            base_h = app["draw_size"]["height"] if app["draw_size"] is not None else frame["height"]
            dw = base_w * actor["scale"]
            dh = base_h * actor["scale"]
            offset = {"x": -dw * app["anchor"]["x"], "y": -dh * app["anchor"]["y"]}
            out.append({
                "actor_id": actor["actor_id"],
                "appearance_id": actor["appearance_id"],
                "state": state,
                "clip_id": clip["id"],
                "frame_index": actor["frame_index"],
                "asset_id": clip["asset_id"],
                "source_rect": {
                    "x": frame["x"], "y": frame["y"],
                    "width": frame["width"], "height": frame["height"],
                },
                "dest_size": {"width": dw, "height": dh},
                "offset": offset,
                "anchor": _clone(app["anchor"]),
                "rotation": 0.0,
                "flip_x": actor["flip_x"],
                "flip_y": actor["flip_y"],
                "opacity": actor["opacity"],
                "tint": _clone(actor["tint"]),
                "flash": self._flash_draw(actor),
                "visible": actor["opacity"] > 0,
                "fallback": None,
                "fallback_reason": None,
                "revision": self.revision,
            })
        return out

    def get_summary(self):
        placeholder = 0
        paused = 0
        finished = 0
        playing = 0
        state_counts = {}
        for actor in self._actors.values():
            if actor["appearance_id"] is None:
                placeholder += 1
            else:
                st = actor["state"]
                state_counts[st] = state_counts.get(st, 0) + 1
                if actor["finished"]:
                    finished += 1
            if actor["paused"]:
                paused += 1
            else:
                playing += 1
        return {
            "registered_assets": len(self._assets),
            "registered_appearances": len(self._appearances),
            "bound_actors": len(self._actors),
            "placeholder_actors": placeholder,
            "playing_actors": playing,
            "paused_actors": paused,
            "finished_actors": finished,
            "state_counts": state_counts,
            "dropped_events": self.dropped_events,
            "pending_event_count": len(self._events),
            "revision": self.revision,
            "tick_count": self.tick_count,
        }

    def get_view(self):
        return {
            "schema": ACTOR_ART_VIEW_SCHEMA,
            "schema_version": 1,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self.revision,
            "actors": [self._actor_view(a) for a in self._actors.values()],
            "summary": self.get_summary(),
        }

    def get_event_count(self):
        return len(self._events)

    def drain_events(self):
        out = [_clone(e) for e in self._events]
        self._events = []
        return out

    def reset(self):
        self._assets = {}
        self._appearances = {}
        self._actors = {}
        self._events = []
        self.revision = 0
        self.tick_count = 0
        self.dropped_events = 0
        return {"ok": True}

    def reset_runtime(self):
        self._actors = {}
        self._events = []
        self.revision = 0
        self.tick_count = 0
        self.dropped_events = 0
        return {"ok": True}


def create_actor_art(config=_MISSING):
    """创建 ActorArt；配置非法抛 ActorArtError(code="invalid_config")。"""
    raw = {} if config is _MISSING else config
    try:
        normalized = _norm_config(raw)
    except ActorArtError as exc:
        raise ActorArtError("invalid_config", field=exc.field, detail=exc.detail)
    return ActorArt(normalized)


def demo_run():
    """双核对拍用确定性序列（Python/JS 输出同构）。"""
    art = create_actor_art()
    art.register_asset({"id": "hero_sheet", "src": "assets/warrior2.png", "width": 72, "height": 48})
    art.register_asset({"id": "boar_sheet", "src": "assets/boar.png", "width": 96, "height": 36})
    hero = art.register_appearance({
        "id": "hero_swordsman",
        "name": "剑士",
        "kind": "player",
        "draw_size": {"width": 72, "height": 48},
        "placeholder": {"shape": "circle", "radius": 11, "fill": "#2b7de9", "label": "P"},
        "clips": {
            "idle": {
                "asset_id": "hero_sheet",
                "grid": {"frame_width": 24, "frame_height": 24, "order": "row_major", "count": 2},
                "fps": 4, "loop_mode": "loop", "priority": 0, "interruptible": True,
            },
            "attack": {
                "asset_id": "hero_sheet",
                "frames": [
                    {"x": 0, "y": 0, "width": 24, "height": 24},
                    {"x": 24, "y": 0, "width": 24, "height": 24},
                    {"x": 48, "y": 0, "width": 24, "height": 24},
                    {"x": 0, "y": 24, "width": 24, "height": 24},
                ],
                "fps": 8, "loop_mode": "once_return", "next_state": "idle",
                "priority": 20, "interruptible": False,
                "events": [{"frame": 2, "name": "attack_hit_frame", "payload": {"power": 1}}],
            },
            "dead": {
                "asset_id": "hero_sheet", "single": True,
                "fps": 2, "loop_mode": "once_hold", "priority": 100, "interruptible": False,
            },
        },
        "states": {
            "idle": {"clip_id": "idle", "priority": 0, "interruptible": True},
            "attack": {"clip_id": "attack", "priority": 20, "interruptible": False},
            "dead": {"clip_id": "dead", "priority": 100, "interruptible": False, "loop_mode": "once_hold"},
        },
    })
    steps = {}
    steps["bind_hero"] = art.bind_actor({"actor_id": "hero", "appearance_id": "hero_swordsman"})
    steps["bind_puppet"] = art.bind_actor({"actor_id": "puppet", "appearance_id": None})
    steps["tick1"] = art.tick(0.25)
    steps["attack"] = art.set_state("hero", "attack")
    steps["tick2"] = art.tick(0.30)
    steps["after_attack"] = art.get_actor("hero")
    steps["move_rejected"] = art.set_state("hero", "idle")
    steps["force_attack"] = art.set_state("hero", "attack", {"force": True})
    steps["tick3"] = art.tick(1.0)
    steps["transform"] = art.set_transform("hero", {"scale": 1.5, "flip_x": True})
    steps["flash"] = art.trigger_flash("hero", {"color": "#ffffff", "alpha": 0.8, "duration": 0.2})
    steps["tick4"] = art.tick(0.1)
    steps["draw_before_dead"] = art.get_draw_list()
    steps["dead"] = art.set_state("hero", "dead")
    steps["dead_leave"] = art.set_state("hero", "idle")
    steps["play_dead"] = art.play_clip("hero", "idle")
    steps["tick5"] = art.tick(1.0)
    steps["draw_after_dead"] = art.get_draw_list()
    steps["events"] = art.drain_events()
    steps["view"] = art.get_view()
    steps["summary"] = art.get_summary()
    return {
        "schema": SCHEMA,
        "module_id": MODULE_ID,
        "version": VERSION,
        "steps": steps,
    }


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    if len(sys.argv) > 1 and sys.argv[1] == "--demo":
        print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True))
        return 0
    print(json.dumps({
        "module_id": MODULE_ID, "code": MODULE_CODE, "version": VERSION,
        "provides": PROVIDES, "events": EVENT_TYPES, "failures": FAIL_REASONS,
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())