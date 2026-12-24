#!/usr/bin/env python3
"""GM004 插槽参考适配器 · 玩家输入与移动控制（IF-024 player.input，纯标准库）。

用法：
    from slot_adapters import PlayerInputAdapter
    adapter = PlayerInputAdapter({"speed": 180, "selected": True, "jump_profile": "platformer"})
    player.enable_slot("movement", adapter)
    player.invoke_slot("movement", "set_input", [{"move_x": 1, "move_y": 0}])

v1.1 起 movement 适配器内置通用跳跃控制器（IF-024 v1.1）：
- 预设：platformer（平台跳跃）/ side_racer（横版竞速）/ side_rpg（横版 RPG）；可 set_jump_config 改自定义参数
- 能力：起跳/重力/落地、可变跳高（提前松开截断上升）、多段跳、土狼时间、跳跃输入缓冲
- 状态：height 为离地高度（px，向上为正的垂直速度 vertical_velocity），宿主负责水平位移与平台碰撞；
  平地/正常跳跃在 height<=0 自动落地；走下平台调用 set_grounded(False) 进入土狼时间，落地由宿主 set_grounded(True)
- 事件：drain_events() 返回 jump_started / air_jump / jump_cut / jump_apex / jump_landed / jump_buffered /
  jump_buffer_expired / jump_rejected / jump_profile_changed；后续横版分支（平台跳跃/横版竞速/横版RPG）
  可外挂消费这些事件，不必改基础跳跃核心。
"""

from __future__ import annotations

import math

FACINGS = ("left", "right", "up", "down")

# 通用跳跃预设：横向竞速 = 固定弧线短滞空；平台跳跃 = 可变跳高 + 土狼 + 缓冲；横版RPG = 稍轻的可变跳
JUMP_PROFILES = {
    "platformer": {
        "gravity": 2000.0,
        "jump_velocity": 720.0,
        "max_fall_speed": 1200.0,
        "max_jumps": 1,
        "variable_jump": True,
        "jump_cut_multiplier": 0.45,
        "coyote_time": 0.10,
        "jump_buffer": 0.12,
        "air_jump_multiplier": 1.0,
    },
    "side_racer": {
        "gravity": 2600.0,
        "jump_velocity": 780.0,
        "max_fall_speed": 1500.0,
        "max_jumps": 1,
        "variable_jump": False,
        "jump_cut_multiplier": 1.0,
        "coyote_time": 0.06,
        "jump_buffer": 0.10,
        "air_jump_multiplier": 1.0,
    },
    "side_rpg": {
        "gravity": 2200.0,
        "jump_velocity": 640.0,
        "max_fall_speed": 1200.0,
        "max_jumps": 1,
        "variable_jump": True,
        "jump_cut_multiplier": 0.50,
        "coyote_time": 0.10,
        "jump_buffer": 0.12,
        "air_jump_multiplier": 1.0,
    },
}
JUMP_CONFIG_KEYS = (
    "gravity", "jump_velocity", "max_fall_speed", "max_jumps", "variable_jump",
    "jump_cut_multiplier", "coyote_time", "jump_buffer", "air_jump_multiplier",
)


def _num(value, field):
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
    return int(f) if f.is_integer() else f


def _axis(value):
    return max(-1, min(1, _num(value, "axis")))


def _point(value, field):
    if not isinstance(value, dict):
        raise TypeError(f"{field} 必须是 {{x, y}} 对象")
    return {"x": _num(value.get("x"), f"{field}.x"), "y": _num(value.get("y"), f"{field}.y")}


def _jump_num(value, field, positive=False, min_value=None, max_value=None):
    if isinstance(value, bool) or value is None or value == "":
        raise TypeError(f"{field} 必须是有限数字：{value}")
    try:
        f = float(value)
    except (TypeError, ValueError):
        raise TypeError(f"{field} 必须是有限数字：{value}") from None
    if not math.isfinite(f):
        raise TypeError(f"{field} 必须是有限数字：{value}")
    if positive and f <= 0:
        raise ValueError(f"{field} 必须大于 0：{value}")
    if min_value is not None and f < min_value:
        raise ValueError(f"{field} 不能小于 {min_value}：{value}")
    if max_value is not None and f > max_value:
        raise ValueError(f"{field} 不能大于 {max_value}：{value}")
    return int(f) if f.is_integer() else f


def _validate_jump_patch(patch):
    """校验跳跃配置补丁并返回规范化后的 dict。"""
    if not isinstance(patch, dict):
        raise TypeError("set_jump_config 需要对象参数")
    out = {}
    for key, value in patch.items():
        if key not in JUMP_CONFIG_KEYS:
            raise ValueError(f"未知跳跃配置：{key}")
        if key == "variable_jump":
            if not isinstance(value, bool):
                raise TypeError("variable_jump 必须是布尔值")
            out[key] = value
        elif key == "max_jumps":
            n = _jump_num(value, "max_jumps", min_value=1)
            if int(n) != n:
                raise ValueError("max_jumps 必须是整数")
            out[key] = int(n)
        elif key in ("gravity", "jump_velocity", "max_fall_speed", "air_jump_multiplier"):
            out[key] = _jump_num(value, key, positive=True)
        elif key == "jump_cut_multiplier":
            out[key] = _jump_num(value, key, min_value=0, max_value=1)
        elif key in ("coyote_time", "jump_buffer"):
            out[key] = _jump_num(value, key, min_value=0)
    return out


class PlayerInputAdapter:
    """IF-024 player.input 参考输入适配器（与 JS 版 GM004_slot_adapters.js 字段一致）。

    在原有移动输入/朝向/路径/选中状态之上，v1.1 内置跳跃控制：
    jump() / release_jump() / tick(dt) / set_grounded(bool) / set_jump_profile(name) /
    set_jump_config(patch) / reset_jump() / drain_events()。
    """

    def __init__(self, initial=None):
        opts = initial if isinstance(initial, dict) else {}
        mx = opts["move_x"] if "move_x" in opts else opts.get("moveX", 0)
        my = opts["move_y"] if "move_y" in opts else opts.get("moveY", 0)
        ax = opts["aim_x"] if "aim_x" in opts else opts.get("aimX", 0)
        ay = opts["aim_y"] if "aim_y" in opts else opts.get("aimY", 0)
        facing = str(opts.get("facing") or "down")
        target = opts.get("target_position")
        path = opts.get("path")

        # —— 跳跃预设与初始覆盖 ——
        explicit_profile = opts.get("jump_profile", opts.get("profile"))
        base_profile = str(explicit_profile or "platformer")
        if base_profile not in JUMP_PROFILES:
            raise ValueError(f"未知跳跃预设：{base_profile}")
        jump_cfg = dict(JUMP_PROFILES[base_profile])
        patch = {}
        raw_cfg = opts.get("jump_config")
        if raw_cfg is not None:
            patch.update(_validate_jump_patch(raw_cfg))
        direct = {k: opts[k] for k in JUMP_CONFIG_KEYS if k in opts}
        if direct:
            patch.update(_validate_jump_patch(direct))
        if patch:
            jump_cfg.update(patch)
            profile_name = "custom"
        else:
            profile_name = base_profile

        self._state = {
            "move_x": _axis(mx),
            "move_y": _axis(my),
            "aim_x": _num(ax, "aim_x"),
            "aim_y": _num(ay, "aim_y"),
            "facing": facing if facing in FACINGS else "down",
            "selected": bool(opts.get("selected", True)),
            "moving": False,
            "speed": max(0, _num(opts.get("speed", 160), "speed")),
            "target_position": _point(target, "target_position") if isinstance(target, dict) else None,
            "path": [_point(p, f"path[{i}]") for i, p in enumerate(path)] if isinstance(path, (list, tuple)) else [],
            "path_index": max(0, int(_num(opts.get("path_index", 0), "path_index"))),
            "is_sitting": bool(opts.get("is_sitting", False)),
            # —— 跳跃配置与状态（IF-024 v1.1） ——
            "jump_profile": profile_name,
            **jump_cfg,
            "jump_held": False,
            "height": 0,
            "vertical_velocity": 0,
            "jump_phase": "grounded",
            "is_grounded": True,
            "jumps_used": 0,
            "jumps_remaining": jump_cfg["max_jumps"],
            "coyote_timer": 0,
            "jump_buffer_timer": 0,
            "air_time": 0,
            "max_height": 0,
            "last_air_time": 0,
            "last_max_height": 0,
            "last_jump_result": "none",
        }
        self._ledge_fall = False
        self._events = []
        self._refresh_moving()
        self._refresh_jump_derived()

    # ------------------------------------------------------------------ 内部
    def _emit(self, event_type, payload=None):
        self._events.append({"type": event_type, "payload": dict(payload or {})})

    def _refresh_moving(self):
        s = self._state
        s["moving"] = (not s["is_sitting"]) and (
            s["move_x"] != 0 or s["move_y"] != 0 or
            s["target_position"] is not None or len(s["path"]) > s["path_index"]
        )
        return s["moving"]

    def _refresh_jump_derived(self):
        s = self._state
        s["jumps_remaining"] = max(0, s["max_jumps"] - s["jumps_used"])
        if s["is_grounded"]:
            s["jump_phase"] = "grounded"
        elif s["vertical_velocity"] > 0:
            s["jump_phase"] = "rising"
        else:
            s["jump_phase"] = "falling"

    def _jump_config(self):
        s = self._state
        return {k: s[k] for k in JUMP_CONFIG_KEYS}

    def _start_jump(self, air=False, buffered=False):
        s = self._state
        if air:
            s["jumps_used"] += 1
            s["vertical_velocity"] = s["jump_velocity"] * s["air_jump_multiplier"]
            s["last_jump_result"] = "air_jump"
            self._emit("air_jump", {
                "jumps_used": s["jumps_used"],
                "jumps_remaining": max(0, s["max_jumps"] - s["jumps_used"]),
                "vertical_velocity": s["vertical_velocity"],
                "buffered": buffered,
            })
        else:
            s["jumps_used"] = 1
            s["vertical_velocity"] = s["jump_velocity"]
            s["last_jump_result"] = "buffered_jump" if buffered else "started"
            self._emit("jump_started", {
                "profile": s["jump_profile"],
                "jumps_used": 1,
                "jumps_remaining": max(0, s["max_jumps"] - 1),
                "vertical_velocity": s["vertical_velocity"],
                "buffered": buffered,
            })
        s["is_grounded"] = False
        self._ledge_fall = False
        s["coyote_timer"] = 0
        s["jump_buffer_timer"] = 0
        s["jump_held"] = True
        s["height"] = max(0, s["height"])
        self._refresh_jump_derived()

    def _land(self):
        s = self._state
        air_time = s["air_time"]
        max_height = s["max_height"]
        s["height"] = 0
        s["vertical_velocity"] = 0
        s["is_grounded"] = True
        self._ledge_fall = False
        s["jumps_used"] = 0
        s["jump_held"] = False
        s["coyote_timer"] = 0
        s["air_time"] = 0
        s["max_height"] = 0
        s["last_air_time"] = air_time
        s["last_max_height"] = max_height
        s["last_jump_result"] = "landed"
        self._emit("jump_landed", {"air_time": air_time, "max_height": max_height})
        if s["jump_buffer_timer"] > 0:
            s["jump_buffer_timer"] = 0
            self._start_jump(air=False, buffered=True)

    # ------------------------------------------------------------------ 状态
    def get_state(self):
        s = self._state
        return {
            **s,
            "target_position": dict(s["target_position"]) if s["target_position"] is not None else None,
            "path": [dict(p) for p in s["path"]],
        }

    def drain_events(self):
        events = [
            {"type": ev["type"], "payload": dict(ev["payload"])}
            for ev in self._events
        ]
        self._events = []
        return events

    # ------------------------------------------------------------------ 原移动输入
    def set_input(self, patch=None, **kwargs):
        data = {}
        if patch is not None:
            if not isinstance(patch, dict):
                raise TypeError("set_input 需要对象参数")
            data.update(patch)
        data.update(kwargs)
        s = self._state
        if "move_x" in data or "moveX" in data:
            s["move_x"] = _axis(data["move_x"] if "move_x" in data else data["moveX"])
        if "move_y" in data or "moveY" in data:
            s["move_y"] = _axis(data["move_y"] if "move_y" in data else data["moveY"])
        if "aim_x" in data or "aimX" in data:
            s["aim_x"] = _num(data["aim_x"] if "aim_x" in data else data["aimX"], "aim_x")
        if "aim_y" in data or "aimY" in data:
            s["aim_y"] = _num(data["aim_y"] if "aim_y" in data else data["aimY"], "aim_y")
        if "facing" in data:
            self.set_facing(data["facing"])
        if "is_sitting" in data:
            s["is_sitting"] = bool(data["is_sitting"])
        # 跳跃输入：jump 按下/松开（边沿触发，长按不重复起跳）；jump_pressed 为一次按下别名
        if "jump" in data:
            pressed = bool(data["jump"])
            if pressed:
                if not s["jump_held"]:
                    self.jump()
            else:
                if s["jump_held"] or not s["is_grounded"]:
                    self.release_jump()
        elif "jump_pressed" in data:
            if bool(data["jump_pressed"]):
                self.jump()
        self._refresh_moving()
        return self.get_state()

    def set_facing(self, facing):
        value = str(facing or "")
        if value not in FACINGS:
            raise ValueError(f"未知朝向：{facing}")
        self._state["facing"] = value
        return self.get_state()

    def move_to(self, x, y=None):
        if isinstance(x, dict):
            target = _point(x, "target_position")
        else:
            target = {"x": _num(x, "x"), "y": _num(y, "y")}
        self._state["target_position"] = target
        self._state["path"] = []
        self._state["path_index"] = 0
        self._refresh_moving()
        return self.get_state()

    def set_path(self, points):
        if not isinstance(points, (list, tuple)):
            raise TypeError("set_path 需要点数组")
        self._state["path"] = [_point(p, f"path[{i}]") for i, p in enumerate(points)]
        self._state["path_index"] = 0
        self._refresh_moving()
        return self.get_state()

    def stop(self):
        s = self._state
        s["move_x"] = 0
        s["move_y"] = 0
        s["target_position"] = None
        s["path"] = []
        s["path_index"] = 0
        s["moving"] = False
        return self.get_state()

    def set_selected(self, value):
        self._state["selected"] = bool(value)
        return self.get_state()

    # ------------------------------------------------------------------ 跳跃控制（v1.1）
    def jump(self):
        """按下起跳：地面/土狼时间内起跳；空中按剩余段数二段跳；否则写入输入缓冲。"""
        s = self._state
        if s["is_grounded"] or s["coyote_timer"] > 0:
            self._start_jump(air=False, buffered=False)
        elif s["jumps_used"] < s["max_jumps"]:
            self._start_jump(air=True, buffered=False)
        else:
            if s["jump_buffer"] > 0:
                s["jump_buffer_timer"] = s["jump_buffer"]
                s["last_jump_result"] = "buffered"
                self._emit("jump_buffered", {"buffer": s["jump_buffer"]})
            else:
                s["last_jump_result"] = "denied_no_jumps"
                self._emit("jump_rejected", {"reason": "no_jumps"})
        self._refresh_jump_derived()
        return self.get_state()

    def release_jump(self):
        """松开跳跃键：可变跳高模式下截断上升速度；固定弧线预设不受影响。"""
        s = self._state
        s["jump_held"] = False
        if s["variable_jump"] and not s["is_grounded"] and s["vertical_velocity"] > 0:
            cut = s["jump_cut_multiplier"]
            if cut < 1:
                s["vertical_velocity"] = s["vertical_velocity"] * cut
                self._emit("jump_cut", {"multiplier": cut, "vertical_velocity": s["vertical_velocity"]})
        self._refresh_jump_derived()
        return self.get_state()

    def set_grounded(self, value):
        """宿主报告是否踩在地面/平台上。

        True：立即落地并重置段数（若空中触发发 jump_landed，可消费缓冲）；
        False：从地面走下平台，消耗地面跳并开启土狼计时，由宿主在真正落地时再调 True。
        """
        s = self._state
        grounded = bool(value)
        if grounded:
            if not s["is_grounded"]:
                self._land()
            else:
                s["jumps_used"] = 0
                s["coyote_timer"] = 0
        elif s["is_grounded"]:
            s["is_grounded"] = False
            self._ledge_fall = True
            s["jumps_used"] = max(1, s["jumps_used"])
            s["coyote_timer"] = s["coyote_time"]
            s["vertical_velocity"] = 0
            s["jump_held"] = False
            s["jump_buffer_timer"] = 0
        self._refresh_jump_derived()
        return self.get_state()

    def tick(self, delta):
        """推进跳跃物理：dt 秒，<=0 不抛错（负数抛 ValueError）。"""
        dt = _num(delta, "delta")
        if dt < 0:
            raise ValueError("delta 不能为负数")
        if dt == 0:
            return self.get_state()
        s = self._state
        if not s["is_grounded"]:
            vy_old = s["vertical_velocity"]
            h_old = s["height"]
            g = s["gravity"]
            h_new = h_old + vy_old * dt - 0.5 * g * dt * dt
            vy_new = vy_old - g * dt
            if vy_new < -s["max_fall_speed"]:
                vy_new = -s["max_fall_speed"]
            s["air_time"] += dt
            if h_new > s["max_height"]:
                s["max_height"] = h_new
            if vy_old > 0 and vy_new <= 0:
                self._emit("jump_apex", {"height": max(0, h_new)})
            s["vertical_velocity"] = vy_new
            landed = False
            if h_new <= 0:
                s["height"] = 0
                if self._ledge_fall:
                    # 走下平台：高度信息由宿主/平台碰撞管理，适配器只保留下落/土狼语义
                    s["vertical_velocity"] = 0
                elif vy_new <= 0:
                    self._land()
                    landed = True
            else:
                s["height"] = h_new
            if not landed:
                if s["coyote_timer"] > 0:
                    s["coyote_timer"] = max(0, s["coyote_timer"] - dt)
                if s["jump_buffer_timer"] > 0:
                    remain = s["jump_buffer_timer"] - dt
                    if remain <= 1e-12:
                        s["jump_buffer_timer"] = 0
                        if s["last_jump_result"] == "buffered":
                            s["last_jump_result"] = "buffer_expired"
                        self._emit("jump_buffer_expired", {})
                    else:
                        s["jump_buffer_timer"] = remain
        else:
            if s["coyote_timer"] > 0:
                s["coyote_timer"] = max(0, s["coyote_timer"] - dt)
            if s["jump_buffer_timer"] > 0:
                remain = s["jump_buffer_timer"] - dt
                if remain <= 1e-12:
                    s["jump_buffer_timer"] = 0
                    if s["last_jump_result"] == "buffered":
                        s["last_jump_result"] = "buffer_expired"
                    self._emit("jump_buffer_expired", {})
                else:
                    s["jump_buffer_timer"] = remain
        self._refresh_jump_derived()
        return self.get_state()

    def set_jump_profile(self, name):
        """切换预设：platformer / side_racer / side_rpg；保留当前空中状态，不重置位置。"""
        key = str(name or "")
        if key not in JUMP_PROFILES:
            raise ValueError(f"未知跳跃预设：{name}")
        s = self._state
        s.update(JUMP_PROFILES[key])
        s["jump_profile"] = key
        s["coyote_timer"] = min(s["coyote_timer"], s["coyote_time"])
        s["jump_buffer_timer"] = min(s["jump_buffer_timer"], s["jump_buffer"])
        self._refresh_jump_derived()
        self._emit("jump_profile_changed", {"jump_profile": key, "config": self._jump_config()})
        return self.get_state()

    def set_jump_config(self, patch=None, **kwargs):
        """覆盖自定义跳跃参数，jump_profile 变为 custom；未知键/非法值抛错。"""
        data = {}
        if patch is not None:
            if not isinstance(patch, dict):
                raise TypeError("set_jump_config 需要对象参数")
            data.update(patch)
        data.update(kwargs)
        clean = _validate_jump_patch(data)
        s = self._state
        s.update(clean)
        s["jump_profile"] = "custom"
        s["coyote_timer"] = min(s["coyote_timer"], s["coyote_time"])
        s["jump_buffer_timer"] = min(s["jump_buffer_timer"], s["jump_buffer"])
        self._refresh_jump_derived()
        self._emit("jump_profile_changed", {"jump_profile": "custom", "config": self._jump_config()})
        return self.get_state()

    def reset_jump(self):
        """强制回到地面初始跳跃状态（不清除水平输入/朝向/路径）。"""
        s = self._state
        s["jump_held"] = False
        s["height"] = 0
        s["vertical_velocity"] = 0
        s["is_grounded"] = True
        self._ledge_fall = False
        s["jumps_used"] = 0
        s["coyote_timer"] = 0
        s["jump_buffer_timer"] = 0
        s["air_time"] = 0
        s["max_height"] = 0
        s["last_jump_result"] = "reset"
        self._refresh_jump_derived()
        return self.get_state()