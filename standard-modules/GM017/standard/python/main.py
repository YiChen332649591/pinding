#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM017 摄像机（2D 镜头与视口裁剪通用模板）· v0.1.0 标准核心（Python）

接口：camera.control / camera.view / camera.cull（IF-054 ~ IF-056）
职责：相机中心制 2D 镜头状态、视口与坐标投影、跟随与死区、缩放感知边界约束、
      缩放与平滑、模式与目标管理、手动自由镜头、AABB 视口裁剪、事件队列与只读视图。
边界：纯数据内核，不绘制、不读时钟、不轮询实体、不持有实体引用、不碰存档 / 渲染层；
      P1 预留效果 / 覆盖栈 / 像素对齐 / 视角预设统一返回 unsupported_feature。
"""
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:camera-2d"
MODULE_CODE = "GM017"
MODULE_NAME = "摄像机（2D 镜头与视口裁剪通用模板）"
VERSION = "0.1.0"
PROVIDES = ["camera.control", "camera.view", "camera.cull"]
REQUIRES = []

CAMERA_VIEW_SCHEMA = "gameplug.camera_view/1.0"
CULL_RESULT_SCHEMA = "gameplug.cull_result/1.0"

MODES = ["fixed", "follow", "manual", "scripted"]
BOUNDS_BEHAVIORS = ["clamp", "none"]
SNAP_MODES = ["none", "integer"]
EVENT_TYPES = [
    "camera_mode_changed",
    "camera_target_changed",
    "camera_viewport_changed",
    "camera_bounds_changed",
    "camera_zoom_changed",
    "camera_bounds_hit",
    "camera_snapped",
]
RESERVED_EVENT_TYPES = [
    "camera_override_pushed",
    "camera_override_popped",
    "camera_effect_started",
    "camera_effect_ended",
]
FAIL_REASONS = [
    "invalid_config", "invalid_argument", "invalid_viewport", "invalid_bounds",
    "invalid_mode", "invalid_target", "invalid_position", "invalid_zoom",
    "zoom_out_of_range", "invalid_follow", "invalid_dt", "invalid_margin",
    "invalid_items", "invalid_item", "duplicate_item_id", "unsupported_feature",
]
RESERVED_FEATURES = {
    "apply_effect": "P1",
    "clear_effects": "P1",
    "push_override": "P1",
    "pop_override": "P1",
    "list_overrides": "P1",
    "save_view_preset": "P1",
    "restore_view_preset": "P1",
    "set_snap_integer": "P1",
}

DEFAULT_VIEWPORT = {"width": 1280, "height": 720}
DEFAULT_POSITION = {"x": 0, "y": 0}
DEFAULT_ZOOM = 1
DEFAULT_ZOOM_MIN = 0.25
DEFAULT_ZOOM_MAX = 4
DEFAULT_ZOOM_SMOOTHING = 10
DEFAULT_MODE = "fixed"
DEFAULT_FOLLOW = {
    "smoothing": 8,
    "deadzone": {"width": 0, "height": 0, "offset_x": 0, "offset_y": 0},
    "offset": {"x": 0, "y": 0},
    "teleport_distance": 0,
}
DEFAULT_BOUNDS = None
DEFAULT_BOUNDS_BEHAVIOR = "clamp"
DEFAULT_SNAP = "none"
DEFAULT_CULL_MARGIN = 64

CONFIG_KEYS = [
    "viewport", "position", "zoom", "zoom_min", "zoom_max", "zoom_smoothing",
    "mode", "follow", "bounds", "bounds_behavior", "snap", "cull_margin",
]
FOLLOW_KEYS = ["smoothing", "deadzone", "offset", "teleport_distance"]
DEADZONE_KEYS = ["width", "height", "offset_x", "offset_y"]
OFFSET_KEYS = ["x", "y"]
BOUNDS_KEYS = ["x", "y", "width", "height"]
TARGET_KEYS = ["target_id", "x", "y", "vx", "vy"]

_MISSING = object()
EPS = 1e-9


class CameraError(Exception):
    """构造期错误；code 固定为失败码（构造配置错误统一 invalid_config）。"""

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


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _clone(value):
    return copy.deepcopy(value)


def _fail(code, **extra):
    out = {"ok": False, "error": code}
    out.update(extra)
    return out


def _num(value, code, field, *, positive=False, non_negative=False):
    if not _is_number(value):
        raise CameraError(code, field)
    if positive and value <= 0:
        raise CameraError(code, field)
    if non_negative and value < 0:
        raise CameraError(code, field)
    return float(value) if isinstance(value, float) else value


def _validate_viewport(raw, *, fill_defaults=False, code="invalid_viewport", field="viewport"):
    if not isinstance(raw, dict):
        raise CameraError("invalid_argument" if code == "invalid_viewport" else code, field)
    for key in raw.keys():
        if key not in ("width", "height"):
            raise CameraError(code, field + "." + str(key))
    out = {}
    for key, default in (("width", DEFAULT_VIEWPORT["width"]), ("height", DEFAULT_VIEWPORT["height"])):
        if key in raw:
            val = raw[key]
            if not _is_number(val) or val <= 0:
                raise CameraError(code, field + "." + key)
            out[key] = val
        elif fill_defaults:
            out[key] = default
        else:
            raise CameraError(code, field + "." + key)
    return out


def _validate_position(raw, *, fill_defaults=False, code="invalid_position", field="position"):
    if not isinstance(raw, dict):
        raise CameraError("invalid_argument" if code == "invalid_position" else code, field)
    for key in raw.keys():
        if key not in ("x", "y"):
            raise CameraError(code, field + "." + str(key))
    out = {}
    for key, default in (("x", DEFAULT_POSITION["x"]), ("y", DEFAULT_POSITION["y"])):
        if key in raw:
            val = raw[key]
            if not _is_number(val):
                raise CameraError(code, field + "." + key)
            out[key] = val
        elif fill_defaults:
            out[key] = default
        else:
            raise CameraError(code, field + "." + key)
    return out


def _validate_bounds(raw, *, code="invalid_bounds", field="bounds"):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise CameraError("invalid_argument" if code == "invalid_bounds" else code, field)
    for key in raw.keys():
        if key not in BOUNDS_KEYS:
            raise CameraError(code, field + "." + str(key))
    out = {}
    for key in BOUNDS_KEYS:
        if key not in raw:
            raise CameraError(code, field + "." + key)
        val = raw[key]
        if not _is_number(val):
            raise CameraError(code, field + "." + key)
        if key in ("width", "height") and val < 0:
            raise CameraError(code, field + "." + key)
        out[key] = val
    return out


def _validate_deadzone(raw, *, code="invalid_follow", field="follow.deadzone", fill_defaults=True):
    if not isinstance(raw, dict):
        raise CameraError(code, field)
    for key in raw.keys():
        if key not in DEADZONE_KEYS:
            raise CameraError(code, field + "." + str(key))
    out = {}
    defaults = DEFAULT_FOLLOW["deadzone"]
    for key in DEADZONE_KEYS:
        if key in raw:
            val = raw[key]
            if not _is_number(val):
                raise CameraError(code, field + "." + key)
            if key in ("width", "height") and val < 0:
                raise CameraError(code, field + "." + key)
            out[key] = val
        elif fill_defaults:
            out[key] = defaults[key]
        else:
            raise CameraError(code, field + "." + key)
    return out


def _validate_offset(raw, *, code="invalid_follow", field="follow.offset", fill_defaults=True):
    if not isinstance(raw, dict):
        raise CameraError(code, field)
    for key in raw.keys():
        if key not in OFFSET_KEYS:
            raise CameraError(code, field + "." + str(key))
    out = {}
    defaults = DEFAULT_FOLLOW["offset"]
    for key in OFFSET_KEYS:
        if key in raw:
            val = raw[key]
            if not _is_number(val):
                raise CameraError(code, field + "." + key)
            out[key] = val
        elif fill_defaults:
            out[key] = defaults[key]
        else:
            raise CameraError(code, field + "." + key)
    return out


def _validate_follow(raw, *, fill_defaults=True, code="invalid_follow", field="follow"):
    if not isinstance(raw, dict):
        raise CameraError(code, field)
    for key in raw.keys():
        if key not in FOLLOW_KEYS:
            raise CameraError(code, field + "." + str(key))
    out = {}
    if "smoothing" in raw:
        val = raw["smoothing"]
        if not _is_number(val) or val < 0:
            raise CameraError(code, field + ".smoothing")
        out["smoothing"] = val
    elif fill_defaults:
        out["smoothing"] = DEFAULT_FOLLOW["smoothing"]
    else:
        raise CameraError(code, field + ".smoothing")
    if "deadzone" in raw:
        out["deadzone"] = _validate_deadzone(raw["deadzone"], code=code, field=field + ".deadzone", fill_defaults=fill_defaults)
    elif fill_defaults:
        out["deadzone"] = _clone(DEFAULT_FOLLOW["deadzone"])
    else:
        raise CameraError(code, field + ".deadzone")
    if "offset" in raw:
        out["offset"] = _validate_offset(raw["offset"], code=code, field=field + ".offset", fill_defaults=fill_defaults)
    elif fill_defaults:
        out["offset"] = _clone(DEFAULT_FOLLOW["offset"])
    else:
        raise CameraError(code, field + ".offset")
    if "teleport_distance" in raw:
        val = raw["teleport_distance"]
        if not _is_number(val) or val < 0:
            raise CameraError(code, field + ".teleport_distance")
        out["teleport_distance"] = val
    elif fill_defaults:
        out["teleport_distance"] = DEFAULT_FOLLOW["teleport_distance"]
    else:
        raise CameraError(code, field + ".teleport_distance")
    return out


def _normalize_config(raw):
    if raw is _MISSING:
        raw = {}
    if not isinstance(raw, dict):
        raise CameraError("invalid_config", "$")
    for key in raw.keys():
        if key not in CONFIG_KEYS:
            raise CameraError("invalid_config", str(key))

    def present(key):
        return key in raw and raw[key] is not _MISSING

    out = {}
    if present("viewport"):
        out["viewport"] = _validate_viewport(raw["viewport"], fill_defaults=True, code="invalid_config", field="viewport")
    else:
        out["viewport"] = _clone(DEFAULT_VIEWPORT)

    if present("position"):
        out["position"] = _validate_position(raw["position"], fill_defaults=True, code="invalid_config", field="position")
    else:
        out["position"] = _clone(DEFAULT_POSITION)

    for key, default in (("zoom", DEFAULT_ZOOM), ("zoom_min", DEFAULT_ZOOM_MIN), ("zoom_max", DEFAULT_ZOOM_MAX)):
        if present(key):
            val = raw[key]
            if not _is_number(val) or val <= 0:
                raise CameraError("invalid_config", key)
            out[key] = val
        else:
            out[key] = default
    if out["zoom_min"] > out["zoom_max"]:
        raise CameraError("invalid_config", "zoom_min")
    if out["zoom"] < out["zoom_min"] or out["zoom"] > out["zoom_max"]:
        raise CameraError("invalid_config", "zoom")

    if present("zoom_smoothing"):
        val = raw["zoom_smoothing"]
        if not _is_number(val) or val < 0:
            raise CameraError("invalid_config", "zoom_smoothing")
        out["zoom_smoothing"] = val
    else:
        out["zoom_smoothing"] = DEFAULT_ZOOM_SMOOTHING

    if present("mode"):
        val = raw["mode"]
        if not isinstance(val, str) or val not in MODES:
            raise CameraError("invalid_config", "mode")
        out["mode"] = val
    else:
        out["mode"] = DEFAULT_MODE

    if present("follow"):
        out["follow"] = _validate_follow(raw["follow"], fill_defaults=True, code="invalid_config", field="follow")
    else:
        out["follow"] = _clone(DEFAULT_FOLLOW)

    if "bounds" in raw:
        if raw["bounds"] is None:
            out["bounds"] = None
        else:
            out["bounds"] = _validate_bounds(raw["bounds"], code="invalid_config", field="bounds")
    else:
        out["bounds"] = None

    if present("bounds_behavior"):
        val = raw["bounds_behavior"]
        if not isinstance(val, str) or val not in BOUNDS_BEHAVIORS:
            raise CameraError("invalid_config", "bounds_behavior")
        out["bounds_behavior"] = val
    else:
        out["bounds_behavior"] = DEFAULT_BOUNDS_BEHAVIOR

    if present("snap"):
        val = raw["snap"]
        if not isinstance(val, str) or val not in SNAP_MODES:
            raise CameraError("invalid_config", "snap")
        if val == "integer":
            raise CameraError("invalid_config", "snap", "integer is P1; P0 only accepts none")
        out["snap"] = val
    else:
        out["snap"] = DEFAULT_SNAP

    if present("cull_margin"):
        val = raw["cull_margin"]
        if not _is_number(val) or val < 0:
            raise CameraError("invalid_config", "cull_margin")
        out["cull_margin"] = val
    else:
        out["cull_margin"] = DEFAULT_CULL_MARGIN

    return out


def _validate_target(raw):
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise CameraError("invalid_target", "target")
    target_id = raw.get("target_id")
    if not isinstance(target_id, str) or not target_id.strip():
        raise CameraError("invalid_target", "target.target_id")
    for key in ("x", "y"):
        if key not in raw or not _is_number(raw[key]):
            raise CameraError("invalid_target", "target." + key)
    out = {"target_id": target_id, "x": raw["x"], "y": raw["y"]}
    for key in ("vx", "vy"):
        if key in raw:
            if not _is_number(raw[key]):
                raise CameraError("invalid_target", "target." + key)
            out[key] = raw[key]
    return out


def _validate_options(options, allowed, *, code, field="options"):
    if options is _MISSING or options is None:
        return {}
    if not isinstance(options, dict):
        raise CameraError(code, field)
    for key in options.keys():
        if key not in allowed:
            raise CameraError(code, field + "." + str(key))
    return options


def _validate_margin_value(value, code="invalid_margin", field="margin"):
    if not _is_number(value) or value < 0:
        raise CameraError(code, field)
    return value


class Camera2D:
    """相机中心制 2D 镜头与视口裁剪核心（P0）。"""

    def __init__(self, normalized_config):
        self._initial_config = _clone(normalized_config)
        self.config = _clone(normalized_config)
        self.base = _clone(self.config["position"])
        self.zoom = self.config["zoom"]
        self.target_zoom = self.zoom
        self.mode = self.config["mode"]
        self.target = None
        self.bounds = _clone(self.config["bounds"])
        self.effects = []
        self._last_bounds_hit = {"x": False, "y": False}
        self.revision = 0
        self._events = []
        self._seq = 0
        self.tick_count = 0
        self.cull_count = 0

    # ---------- 内部辅助 ----------
    def _publish_change(self):
        self.revision += 1

    def _emit(self, event_type, payload):
        self._seq += 1
        self._events.append({
            "seq": self._seq,
            "type": event_type,
            "revision": self.revision,
            "payload": _clone(payload),
        })

    def _bounds_active(self):
        return self.bounds is not None and self.config["bounds_behavior"] == "clamp"

    def _clamp_base(self, base, zoom):
        if not self._bounds_active():
            return {"x": base["x"], "y": base["y"]}
        hw = self.config["viewport"]["width"] / (2.0 * zoom)
        hh = self.config["viewport"]["height"] / (2.0 * zoom)
        b = self.bounds
        out = {}
        if b["width"] >= 2.0 * hw:
            lo = b["x"] + hw
            hi = b["x"] + b["width"] - hw
            out["x"] = min(max(base["x"], lo), hi)
        else:
            out["x"] = b["x"] + b["width"] / 2.0
        if b["height"] >= 2.0 * hh:
            lo = b["y"] + hh
            hi = b["y"] + b["height"] - hh
            out["y"] = min(max(base["y"], lo), hi)
        else:
            out["y"] = b["y"] + b["height"] / 2.0
        return out

    def _constrain_after(self, requested_base, requested_zoom, old_base):
        """按新半视口夹紧；axes 仅在相对请求被夹紧且相对操作前真实改变时置位。"""
        clamped = self._clamp_base(requested_base, requested_zoom)
        axes = {
            "x": clamped["x"] != requested_base["x"] and clamped["x"] != old_base["x"],
            "y": clamped["y"] != requested_base["y"] and clamped["y"] != old_base["y"],
        }
        return clamped, axes

    def _visible_rect_for(self, effective, zoom, viewport):
        w = viewport["width"] / float(zoom)
        h = viewport["height"] / float(zoom)
        return {
            "x": effective["x"] - w / 2.0,
            "y": effective["y"] - h / 2.0,
            "width": w,
            "height": h,
        }

    def _effective(self):
        eff = {"x": self.base["x"], "y": self.base["y"]}
        for fx in self.effects:
            if isinstance(fx, dict):
                eff["x"] += fx.get("offset_x", 0)
                eff["y"] += fx.get("offset_y", 0)
        return eff

    def _view(self):
        eff = self._effective()
        vp = self.config["viewport"]
        zoom = self.zoom
        rect = self._visible_rect_for(eff, zoom, vp)
        return {
            "schema": CAMERA_VIEW_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self.revision,
            "mode": self.mode,
            "base": _clone(self.base),
            "effective": eff,
            "zoom": zoom,
            "target_zoom": self.target_zoom,
            "viewport": _clone(vp),
            "visible_rect": rect,
            "target_id": self.target["target_id"] if self.target else None,
            "bounds": _clone(self.bounds),
            "bounds_hit": _clone(self._last_bounds_hit),
            "snap": self.config["snap"],
            "render": {
                "scale": zoom,
                "offset_x": vp["width"] / 2.0 - eff["x"] * zoom,
                "offset_y": vp["height"] / 2.0 - eff["y"] * zoom,
                "center": _clone(eff),
                "world_to_screen": "screen_x = world_x * scale + offset_x; screen_y = world_y * scale + offset_y",
            },
            "effects": _clone(self.effects),
        }

    # ---------- 8.1 构造与配置 ----------
    def set_viewport(self, viewport):
        try:
            vp = _validate_viewport(viewport, fill_defaults=False, code="invalid_viewport", field="viewport")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        old_vp = self.config["viewport"]
        vp_changed = vp != old_vp
        old_base = _clone(self.base)
        if not vp_changed:
            return {"ok": True, "changed": False, "revision": self.revision}
        self.config["viewport"] = _clone(vp)
        clamped, axes = self._constrain_after(old_base, self.zoom, old_base)
        base_changed = clamped != old_base
        self.base = clamped
        self._last_bounds_hit = axes
        self._publish_change()
        self._emit("camera_viewport_changed", {"width": vp["width"], "height": vp["height"]})
        if axes["x"] or axes["y"]:
            self._emit("camera_bounds_hit", {"axes": [a for a in ("x", "y") if axes[a]], "base": _clone(self.base)})
        return {"ok": True, "changed": True, "revision": self.revision, "base_changed": base_changed}

    def set_bounds(self, bounds):
        try:
            b = _validate_bounds(bounds, code="invalid_bounds", field="bounds")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        if b == self.bounds:
            return {"ok": True, "changed": False, "revision": self.revision}
        old_base = _clone(self.base)
        self.bounds = _clone(b)
        clamped, axes = self._constrain_after(old_base, self.zoom, old_base)
        self.base = clamped
        self._last_bounds_hit = axes
        self._publish_change()
        self._emit("camera_bounds_changed", {"bounds": _clone(self.bounds)})
        if axes["x"] or axes["y"]:
            self._emit("camera_bounds_hit", {"axes": [a for a in ("x", "y") if axes[a]], "base": _clone(self.base)})
        return {"ok": True, "changed": True, "revision": self.revision}

    def set_bounds_behavior(self, behavior):
        if not isinstance(behavior, str):
            return _fail("invalid_argument", field="behavior")
        if behavior not in BOUNDS_BEHAVIORS:
            return _fail("invalid_config", field="behavior")
        if behavior == self.config["bounds_behavior"]:
            return {"ok": True, "changed": False, "revision": self.revision}
        old_base = _clone(self.base)
        self.config["bounds_behavior"] = behavior
        clamped, axes = self._constrain_after(old_base, self.zoom, old_base)
        self.base = clamped
        self._last_bounds_hit = axes
        self._publish_change()
        if axes["x"] or axes["y"]:
            self._emit("camera_bounds_hit", {"axes": [a for a in ("x", "y") if axes[a]], "base": _clone(self.base)})
        return {"ok": True, "changed": True, "revision": self.revision}

    def set_follow_config(self, follow):
        try:
            f = _validate_follow(follow, fill_defaults=True, code="invalid_follow", field="follow")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        if f == self.config["follow"]:
            return {"ok": True, "changed": False, "revision": self.revision}
        self.config["follow"] = _clone(f)
        self._publish_change()
        return {"ok": True, "changed": True, "revision": self.revision}

    def set_zoom_limits(self, zoom_min, zoom_max):
        if not _is_number(zoom_min) or not _is_number(zoom_max) or zoom_min <= 0 or zoom_max <= 0 or zoom_min > zoom_max:
            return _fail("invalid_zoom", field="zoom_limits")
        if not (zoom_min <= self.zoom <= zoom_max):
            return _fail("invalid_zoom", field="zoom_limits")
        if zoom_min == self.config["zoom_min"] and zoom_max == self.config["zoom_max"]:
            return {"ok": True, "changed": False, "revision": self.revision}
        self.config["zoom_min"] = zoom_min
        self.config["zoom_max"] = zoom_max
        self._publish_change()
        return {"ok": True, "changed": True, "revision": self.revision}

    def set_cull_margin(self, margin):
        if not _is_number(margin) or margin < 0:
            return _fail("invalid_margin", field="margin")
        if margin == self.config["cull_margin"]:
            return {"ok": True, "changed": False, "revision": self.revision}
        self.config["cull_margin"] = margin
        self._publish_change()
        return {"ok": True, "changed": True, "revision": self.revision}

    def set_snap(self, mode):
        if not isinstance(mode, str):
            return _fail("invalid_argument", field="mode")
        if mode == "integer":
            return _fail("unsupported_feature", feature="integer_snap", field="mode")
        if mode != "none":
            return _fail("invalid_config", field="mode")
        return {"ok": True, "changed": False, "revision": self.revision}

    # ---------- 8.2 模式、目标与手动控制 ----------
    def set_mode(self, mode):
        if not isinstance(mode, str) or mode not in MODES:
            return _fail("invalid_mode", field="mode")
        if mode == self.mode:
            return {"ok": True, "mode": self.mode, "changed": False}
        old = self.mode
        self.mode = mode
        self._publish_change()
        self._emit("camera_mode_changed", {"from": old, "to": mode})
        return {"ok": True, "mode": mode, "changed": True, "revision": self.revision}

    def set_target(self, target):
        try:
            t = _validate_target(target)
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        old_id = self.target["target_id"] if self.target else None
        new_id = t["target_id"] if t else None
        self.target = _clone(t)
        changed_id = old_id != new_id
        if changed_id:
            self._publish_change()
            self._emit("camera_target_changed", {"from_target_id": old_id, "to_target_id": new_id})
        return {"ok": True, "target_id": new_id, "changed_target_id": changed_id}

    def _apply_position_request(self, requested, return_clamped):
        old_base = _clone(self.base)
        clamped, axes = self._constrain_after(requested, self.zoom, old_base)
        if clamped == old_base:
            return {
                "ok": True, "base": _clone(old_base), "clamped": axes["x"] or axes["y"],
                "changed": False, "revision": self.revision,
            }
        self.base = clamped
        self._last_bounds_hit = axes
        self._publish_change()
        if axes["x"] or axes["y"]:
            self._emit("camera_bounds_hit", {"axes": [a for a in ("x", "y") if axes[a]], "base": _clone(self.base)})
        return {
            "ok": True, "base": _clone(self.base), "clamped": axes["x"] or axes["y"],
            "changed": True, "revision": self.revision,
        }

    def set_position(self, x, y):
        if not _is_number(x) or not _is_number(y):
            return _fail("invalid_position", field="x" if not _is_number(x) else "y")
        return self._apply_position_request({"x": x, "y": y}, True)

    def pan_by(self, dx, dy, options=_MISSING):
        if not _is_number(dx):
            return _fail("invalid_position", field="dx")
        if not _is_number(dy):
            return _fail("invalid_position", field="dy")
        try:
            opts = _validate_options(options, ("space",), code="invalid_argument", field="options")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        space = opts.get("space", "world")
        if space not in ("world", "screen"):
            return _fail("invalid_argument", field="options.space")
        if space == "screen":
            wdx = dx / float(self.zoom)
            wdy = dy / float(self.zoom)
        else:
            wdx = dx
            wdy = dy
        requested = {"x": self.base["x"] + wdx, "y": self.base["y"] + wdy}
        return self._apply_position_request(requested, True)

    # ---------- 8.3 缩放 ----------
    def _parse_zoom_options(self, options):
        try:
            opts = _validate_options(options, ("smooth",), code="invalid_argument", field="options")
        except CameraError as exc:
            return None, _fail(exc.code, field=exc.field)
        smooth = opts.get("smooth", False)
        if not isinstance(smooth, bool):
            return None, _fail("invalid_argument", field="options.smooth")
        return smooth, None

    def set_zoom(self, value, options=_MISSING):
        if not _is_number(value) or value <= 0:
            return _fail("invalid_zoom", field="value")
        smooth, err = self._parse_zoom_options(options)
        if err:
            return err
        if value < self.config["zoom_min"] or value > self.config["zoom_max"]:
            return _fail("zoom_out_of_range", field="value")
        if smooth:
            if value == self.target_zoom:
                return {"ok": True, "zoom": self.zoom, "target_zoom": self.target_zoom, "changed": False, "revision": self.revision}
            old_target = self.target_zoom
            self.target_zoom = value
            self._publish_change()
            self._emit("camera_zoom_changed", {"from": old_target, "to": value, "reason": "target"})
            return {"ok": True, "zoom": self.zoom, "target_zoom": self.target_zoom, "changed": True, "revision": self.revision}

        if value == self.zoom and value == self.target_zoom:
            return {"ok": True, "zoom": self.zoom, "target_zoom": self.target_zoom, "changed": False, "revision": self.revision}
        old_zoom = self.zoom
        old_base = _clone(self.base)
        self.zoom = value
        self.target_zoom = value
        clamped, axes = self._constrain_after(old_base, self.zoom, old_base)
        self.base = clamped
        self._last_bounds_hit = axes
        self._publish_change()
        self._emit("camera_zoom_changed", {"from": old_zoom, "to": value, "reason": "set"})
        if axes["x"] or axes["y"]:
            self._emit("camera_bounds_hit", {"axes": [a for a in ("x", "y") if axes[a]], "base": _clone(self.base)})
        return {"ok": True, "zoom": self.zoom, "target_zoom": self.target_zoom, "changed": True, "revision": self.revision}

    def zoom_by(self, delta, options=_MISSING):
        if not _is_number(delta):
            return _fail("invalid_zoom", field="delta")
        smooth, err = self._parse_zoom_options(options)
        if err:
            return err
        base_value = self.target_zoom if smooth else self.zoom
        result = base_value + delta
        if result < self.config["zoom_min"]:
            result = self.config["zoom_min"]
        elif result > self.config["zoom_max"]:
            result = self.config["zoom_max"]
        return self.set_zoom(result, {"smooth": smooth} if smooth else _MISSING)

    # ---------- 8.4 主推进与投影查询 ----------
    def tick(self, dt):
        if not _is_number(dt) or dt < 0:
            return _fail("invalid_dt", field="dt")
        self.tick_count += 1
        if dt == 0:
            eff = self._effective()
            return {
                "ok": True, "revision": self.revision, "base": _clone(self.base),
                "effective": eff, "zoom": self.zoom, "bounds_hit": _clone(self._last_bounds_hit),
                "changed": False,
            }

        old_base = _clone(self.base)
        old_zoom = self.zoom
        old_flags = _clone(self._last_bounds_hit)
        requested = _clone(self.base)
        snapped = False
        snapped_target_id = None

        # 1) 跟随 + 死区 + 瞬移
        if self.mode == "follow" and self.target is not None:
            f = self.config["follow"]
            dz = f["deadzone"]
            off = f["offset"]
            focus = {
                "x": self.target["x"] + off["x"],
                "y": self.target["y"] + off["y"],
            }
            cx = self.base["x"] + dz["offset_x"]
            cy = self.base["y"] + dz["offset_y"]
            left = cx - dz["width"] / 2.0
            right = cx + dz["width"] / 2.0
            top = cy - dz["height"] / 2.0
            bottom = cy + dz["height"] / 2.0
            desired = {"x": self.base["x"], "y": self.base["y"]}
            if focus["x"] > right:
                desired["x"] = self.base["x"] + (focus["x"] - right)
            elif focus["x"] < left:
                desired["x"] = self.base["x"] + (focus["x"] - left)
            if focus["y"] > bottom:
                desired["y"] = self.base["y"] + (focus["y"] - bottom)
            elif focus["y"] < top:
                desired["y"] = self.base["y"] + (focus["y"] - top)

            tele = f["teleport_distance"]
            dist = math.hypot(focus["x"] - self.base["x"], focus["y"] - self.base["y"])
            if tele > 0 and dist > tele:
                requested = desired
                snapped = True
                snapped_target_id = self.target["target_id"]
            else:
                if f["smoothing"] == 0:
                    alpha = 1.0
                else:
                    alpha = 1.0 - math.exp(-f["smoothing"] * dt)
                requested = {
                    "x": self.base["x"] + (desired["x"] - self.base["x"]) * alpha,
                    "y": self.base["y"] + (desired["y"] - self.base["y"]) * alpha,
                }

        # 2) 缩放平滑
        reached_zoom = False
        new_zoom = self.zoom
        if self.target_zoom != self.zoom:
            if self.config["zoom_smoothing"] == 0:
                alpha_z = 1.0
            else:
                alpha_z = 1.0 - math.exp(-self.config["zoom_smoothing"] * dt)
            new_zoom = self.zoom + (self.target_zoom - self.zoom) * alpha_z
            if alpha_z >= 1.0 or abs(self.target_zoom - new_zoom) <= EPS:
                new_zoom = self.target_zoom
                reached_zoom = True

        # 3) 边界夹紧（使用新 zoom 的半视口）
        clamped, axes = self._constrain_after(requested, new_zoom, old_base)
        self.base = clamped
        self.zoom = new_zoom
        self._last_bounds_hit = axes

        base_changed = clamped != old_base
        zoom_changed = new_zoom != old_zoom
        flags_changed = axes != old_flags
        changed = base_changed or zoom_changed or flags_changed
        if changed:
            self._publish_change()
            if snapped and base_changed:
                self._emit("camera_snapped", {
                    "target_id": snapped_target_id,
                    "from": _clone(old_base),
                    "to": _clone(self.base),
                })
            if reached_zoom and zoom_changed:
                self._emit("camera_zoom_changed", {"from": old_zoom, "to": new_zoom, "reason": "smoothing"})
            if axes["x"] or axes["y"]:
                self._emit("camera_bounds_hit", {"axes": [a for a in ("x", "y") if axes[a]], "base": _clone(self.base)})

        eff = self._effective()
        return {
            "ok": True, "revision": self.revision, "base": _clone(self.base),
            "effective": eff, "zoom": self.zoom, "bounds_hit": _clone(self._last_bounds_hit),
            "changed": changed,
        }

    def get_visible_rect(self, options=_MISSING):
        try:
            opts = _validate_options(options, ("margin",), code="invalid_margin", field="options")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        margin = opts.get("margin", 0)
        if not _is_number(margin) or margin < 0:
            return _fail("invalid_margin", field="margin")
        eff = self._effective()
        rect = self._visible_rect_for(eff, self.zoom, self.config["viewport"])
        return {
            "x": rect["x"] - margin,
            "y": rect["y"] - margin,
            "width": rect["width"] + 2.0 * margin,
            "height": rect["height"] + 2.0 * margin,
        }

    def world_to_screen(self, point, options=_MISSING):
        if not isinstance(point, dict) or not _is_number(point.get("x")) or not _is_number(point.get("y")):
            return _fail("invalid_argument", field="point")
        try:
            opts = _validate_options(options, ("space",), code="invalid_argument", field="options")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        if "space" in opts and opts["space"] != "screen":
            return _fail("invalid_argument", field="options.space")
        eff = self._effective()
        vp = self.config["viewport"]
        return {
            "ok": True,
            "x": (point["x"] - eff["x"]) * self.zoom + vp["width"] / 2.0,
            "y": (point["y"] - eff["y"]) * self.zoom + vp["height"] / 2.0,
        }

    def screen_to_world(self, point):
        if not isinstance(point, dict) or not _is_number(point.get("x")) or not _is_number(point.get("y")):
            return _fail("invalid_argument", field="point")
        eff = self._effective()
        vp = self.config["viewport"]
        return {
            "ok": True,
            "x": (point["x"] - vp["width"] / 2.0) / float(self.zoom) + eff["x"],
            "y": (point["y"] - vp["height"] / 2.0) / float(self.zoom) + eff["y"],
        }

    # ---------- 8.5 视口裁剪 ----------
    def cull_items(self, items, options=_MISSING):
        if not isinstance(items, list):
            return _fail("invalid_items", field="items")
        try:
            opts = _validate_options(options, ("margin",), code="invalid_margin", field="options")
        except CameraError as exc:
            return _fail(exc.code, field=exc.field)
        margin_opt = opts.get("margin", None)
        if margin_opt is None:
            effective_margin = self.config["cull_margin"]
        else:
            if not _is_number(margin_opt) or margin_opt < 0:
                return _fail("invalid_margin", field="options.margin")
            effective_margin = margin_opt

        normalized = []
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                return _fail("invalid_item", index=index, field="items[%d]" % index)
            item_id = item.get("id")
            if not isinstance(item_id, str) or not item_id.strip():
                return _fail("invalid_item", index=index, field="items[%d].id" % index)
            b = item.get("bounds")
            if not isinstance(b, dict):
                return _fail("invalid_item", index=index, field="items[%d].bounds" % index)
            for key in b.keys():
                if key not in BOUNDS_KEYS:
                    return _fail("invalid_item", index=index, field="items[%d].bounds.%s" % (index, key))
            ok_bounds = True
            for key in BOUNDS_KEYS:
                if key not in b or not _is_number(b[key]):
                    ok_bounds = False
                    break
                if key in ("width", "height") and b[key] < 0:
                    ok_bounds = False
                    break
            if not ok_bounds:
                return _fail("invalid_item", index=index, field="items[%d].bounds" % index)
            av = item.get("always_visible", False)
            if not isinstance(av, bool):
                return _fail("invalid_item", index=index, field="items[%d].always_visible" % index)
            im = item.get("margin", 0)
            if not _is_number(im) or im < 0:
                return _fail("invalid_item", index=index, field="items[%d].margin" % index)
            normalized.append({
                "id": item_id,
                "bounds": {"x": b["x"], "y": b["y"], "width": b["width"], "height": b["height"]},
                "always_visible": av,
                "margin": im,
            })

        seen = set()
        for index, item in enumerate(normalized):
            if item["id"] in seen:
                return _fail("duplicate_item_id", index=index, id=item["id"])
            seen.add(item["id"])

        eff = self._effective()
        vr = self._visible_rect_for(eff, self.zoom, self.config["viewport"])
        rect = {
            "x": vr["x"] - effective_margin,
            "y": vr["y"] - effective_margin,
            "width": vr["width"] + 2.0 * effective_margin,
            "height": vr["height"] + 2.0 * effective_margin,
        }
        rx2 = rect["x"] + rect["width"]
        ry2 = rect["y"] + rect["height"]
        visible_ids = []
        for item in normalized:
            if item["always_visible"]:
                visible_ids.append(item["id"])
                continue
            b = item["bounds"]
            im = item["margin"]
            left = b["x"] - im
            right = b["x"] + b["width"] + im
            top = b["y"] - im
            bottom = b["y"] + b["height"] + im
            if left <= rx2 and right >= rect["x"] and top <= ry2 and bottom >= rect["y"]:
                visible_ids.append(item["id"])

        self.cull_count += 1
        total = len(normalized)
        visible_count = len(visible_ids)
        return {
            "ok": True,
            "schema": CULL_RESULT_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self.revision,
            "rect": rect,
            "margin": effective_margin,
            "visible_ids": visible_ids,
            "visible_count": visible_count,
            "culled_count": total - visible_count,
            "total_count": total,
        }

    # ---------- 8.6 视图、事件、摘要与重置 ----------
    def get_view(self):
        return _clone(self._view())

    def drain_events(self):
        out = _clone(self._events)
        self._events = []
        return out

    def get_summary(self):
        eff = self._effective()
        return {
            "revision": self.revision,
            "mode": self.mode,
            "target_id": self.target["target_id"] if self.target else None,
            "has_bounds": self.bounds is not None,
            "zoom": self.zoom,
            "visible_rect": self._visible_rect_for(eff, self.zoom, self.config["viewport"]),
            "tick_count": self.tick_count,
            "cull_count": self.cull_count,
            "pending_event_count": len(self._events),
            "effect_count": len(self.effects),
        }

    def reset(self):
        self.config = _clone(self._initial_config)
        self.base = _clone(self.config["position"])
        self.zoom = self.config["zoom"]
        self.target_zoom = self.zoom
        self.mode = self.config["mode"]
        self.target = None
        self.bounds = _clone(self.config["bounds"])
        self.effects = []
        self._last_bounds_hit = {"x": False, "y": False}
        self.revision = 0
        self._events = []
        self._seq = 0
        self.tick_count = 0
        self.cull_count = 0
        return {"ok": True}

    # ---------- P1 预留 ----------
    def _reserved(self, feature):
        return _fail("unsupported_feature", feature=feature, planned="P1")

    def apply_effect(self, effect=None):
        return self._reserved("apply_effect")

    def clear_effects(self):
        return self._reserved("clear_effects")

    def push_override(self, override=None):
        return self._reserved("push_override")

    def pop_override(self, override_id=None):
        return self._reserved("pop_override")

    def list_overrides(self):
        return self._reserved("list_overrides")

    def save_view_preset(self, name=None):
        return self._reserved("save_view_preset")

    def restore_view_preset(self, name=None):
        return self._reserved("restore_view_preset")


def create_camera(config=_MISSING):
    """创建 Camera2D；配置非法抛 CameraError(code="invalid_config")。"""
    try:
        normalized = _normalize_config(config)
    except CameraError as exc:
        raise CameraError("invalid_config", field=exc.field, detail=exc.detail)
    return Camera2D(normalized)


def demo_run():
    """双核对拍用确定性序列（Python/JS 输出同构）。"""
    cam = create_camera({
        "viewport": {"width": 800, "height": 600},
        "position": {"x": 100, "y": 100},
        "zoom": 1,
        "mode": "follow",
        "follow": {
            "smoothing": 8,
            "deadzone": {"width": 100, "height": 60, "offset_x": 0, "offset_y": 0},
            "offset": {"x": 0, "y": 0},
            "teleport_distance": 5000,
        },
        "bounds": {"x": 0, "y": 0, "width": 1000, "height": 800},
        "cull_margin": 16,
    })
    cam.set_target({"target_id": "hero", "x": 220, "y": 160})
    t1 = cam.tick(0.1)
    t2 = cam.tick(0.1)
    cam.set_target({"target_id": "hero", "x": 760, "y": 160})
    t3 = cam.tick(0.1)
    z1 = cam.set_zoom(2, {"smooth": True})
    t4 = cam.tick(0.2)
    pan = cam.pan_by(-40, 20, {"space": "screen"})
    cull = cam.cull_items([
        {"id": "hero", "bounds": {"x": 740, "y": 140, "width": 20, "height": 20}},
        {"id": "far", "bounds": {"x": 5000, "y": 5000, "width": 10, "height": 10}},
        {"id": "hud", "bounds": {"x": 9000, "y": 9000, "width": 0, "height": 0}, "always_visible": True},
    ])
    events = cam.drain_events()
    view = cam.get_view()
    summary = cam.get_summary()
    rect0 = cam.get_visible_rect()
    rect8 = cam.get_visible_rect({"margin": 8})
    w2s = cam.world_to_screen({"x": 200, "y": 150})
    s2w = cam.screen_to_world({"x": w2s.get("x"), "y": w2s.get("y")})
    return {
        "schema": SCHEMA,
        "module_id": MODULE_ID,
        "version": VERSION,
        "t1": t1,
        "t2": t2,
        "t3": t3,
        "z1": z1,
        "t4": t4,
        "pan": pan,
        "cull": cull,
        "events": events,
        "view": view,
        "summary": summary,
        "rect0": rect0,
        "rect8": rect8,
        "world_to_screen": w2s,
        "screen_to_world": s2w,
    }


def main():
    if "--demo" in sys.argv:
        print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True))
        return 0
    print(json.dumps({
        "module_id": MODULE_ID, "code": MODULE_CODE, "version": VERSION,
        "provides": PROVIDES, "events": EVENT_TYPES, "failures": FAIL_REASONS,
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())