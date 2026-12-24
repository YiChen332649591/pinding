#!/usr/bin/env python3
"""GM009 场景表现（2D 场景渲染通用模板）· v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM009.json；
接口 IF-036 scene.render2d（SceneRenderState）；依赖 scene.view（GM008）。
设计口径（只读表现层）：
- 只消费 scene.view 的只读快照与 GM008 事件，不保存规则、不修改场景状态、不回写运行时；
- 把 SceneViewState 归一化为可渲染的 SceneRenderState：几何 / 网格 / 障碍 / 区域 / 巡逻路线 / 标记 / 实体 token；
- 实体 token 支持表现层平滑插值（默认 0.18s），场景切换与新实体立即就位；
- 事件反馈 cue：movement_blocked / zone area_entered / trigger_fired / portal_used / interact_requested；
  其它事件只记录计数，不产生表现状态；
- 不负责镜头 / 光照 / 迷雾 / 物理 / 动画状态机 / 资源加载 / HUD / 音效 / 3D。
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import re
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:scene-render-2d"
MODULE_CODE = "GM009"
MODULE_NAME = "场景表现（2D 场景渲染通用模板）"
VERSION = "0.2.0"
PROVIDES = ["scene.render2d"]
REQUIRES = ["scene.view"]
PRIMARY_PROVIDES = "scene.render2d"
RENDER_SCHEMA = "gameplug.scene_render2d/1.0"

DEFAULT_TILE_SIZE = 32
DEFAULT_INTERPOLATION_SECONDS = 0.18
DEFAULT_CUE_TTL_SECONDS = 0.6
LAYER_ORDER = ["floor", "grid", "areas", "patrol_routes", "markers", "obstacles", "entities", "cues"]

EVENT_TYPES = [
    "scene_created", "scene_loaded", "scene_reset",
    "entity_added", "entity_removed", "entity_moved", "movement_blocked",
    "area_entered", "area_exited", "trigger_fired",
    "portal_used", "interact_requested",
]

OPTION_KEYS = ("interpolation_seconds", "cue_ttl_seconds", "show_grid", "show_routes", "show_labels")

DEPTH_PRESET = "side_scroll"
DEPTH_ROLES = ["far", "mid", "near", "foreground"]
DEFAULT_ENTITY_WIDTH = 24
DEFAULT_ENTITY_HEIGHT = 32
DEPTH_LAYER_SPAN = 1000
_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
DEFAULT_DEPTH_LAYERS = [
    {"id": "far", "name": "远景", "role": "far", "depth": 0.1, "parallax_x": 0.25, "parallax_y": 0.15, "scale": 0.7,
     "tint": "#7fa8d9", "tint_alpha": 0.35, "contrast": 0.55, "detail_level": 0.35, "opacity": 0.85, "occludes": False},
    {"id": "mid", "name": "中景", "role": "mid", "depth": 0.4, "parallax_x": 0.6, "parallax_y": 0.45, "scale": 0.88,
     "tint": "#8fb3d9", "tint_alpha": 0.18, "contrast": 0.78, "detail_level": 0.7, "opacity": 0.95, "occludes": False},
    {"id": "near", "name": "近景", "role": "near", "depth": 0.75, "parallax_x": 1.0, "parallax_y": 1.0, "scale": 1.0,
     "tint": "#ffffff", "tint_alpha": 0.0, "contrast": 1.0, "detail_level": 1.0, "opacity": 1.0, "occludes": False},
    {"id": "foreground", "name": "前景", "role": "foreground", "depth": 1.0, "parallax_x": 1.45, "parallax_y": 1.15, "scale": 1.15,
     "tint": "#ffffff", "tint_alpha": 0.0, "contrast": 1.0, "detail_level": 1.0, "opacity": 1.0, "occludes": True},
]

RULES = [
    "GM009 只做 2D 场景表现层：只读消费 scene.view（GM008 get_view_state 快照）与 GM008 事件，不保存规则、不回写运行时。",
    "坐标与像素口径完全继承 scene.view：tile_size / width / height / width_px / height_px；表现层不重新解释碰撞、区域、传送门或交互。",
    "固定图层顺序：floor → grid → areas → patrol_routes → markers（出生点 / 传送门 / 交互点）→ obstacles → entities → cues；渲染层按此顺序绘制。",
    "normalize_view_state 深拷贝入参并补齐缺省数组 / 字段；非对象视图报错；不修改调用方传入的 SceneViewState。",
    "实体 token 平滑插值：同场景视图更新时，已存在实体从当前显示坐标向新目标坐标线性插值（默认 0.18s）；场景切换 / 新实体立即就位。",
    "事件反馈 cue：movement_blocked（阻挡点）、zone 的 area_entered（区域高亮）、trigger_fired（触发区高亮）、portal_used（优先标在新场景目标出生点）、interact_requested（交互点脉冲）；实体移动由插值表现，不再额外造 cue。",
    "tick(delta) 推进插值与 cue 衰减；delta 必须为非负有限数字，否则报错；cue progress = 1 - remaining / duration。",
    "表现出入口 get_render_state() 输出纯数据 SceneRenderState（几何 / 网格线 / 障碍格 / 区域 / 标记 / 路线线段 / 实体显示位置 / cues / depth / stats / reserved / options）；所有返回快照相互独立。",
    "不做游戏逻辑：表现层不调用 move / use_portal / request_interact，不改变 GM008 状态；演示界面里的操作由外部演示源（GM008 运行时）执行，再把视图与事件喂给本模块。",
    "后置预留：正式摄像机 / 光照 / 迷雾 / 粒子系统 / 动画状态机 / HUD / 资源加载 / 音效 / 伤害飘字 / 寻路 / 视线 / 3D 都留给后续模块，本模块界面只提供 SVG 2D 最小渲染。",
    "横版 2D 纵深（P1，默认关闭以兼容旧行为）：configure_depth 配置预设 side_scroll 四层（far → mid → near → foreground，数组顺序即从远到近）；每层含 depth / parallax_x / parallax_y / scale / detail_level / tint / tint_alpha / contrast / opacity；不绑定正式摄像机模块，不含视口裁剪 / 跟随 / 缩放动画。",
    "多层视差：每层屏幕偏移 offset = -camera * parallax；远层系数小（移动慢）、近层系数大（移动快），默认预设 far 0.25 / mid 0.6 / near 1.0 / foreground 1.45。",
    "大气透视与大小细节：越远层 tint_alpha 越高、contrast 越低、scale 越小、detail_level 越低（detail_reduced=true）；缺省参数按 depth 自动推导。",
    "前后遮挡：draw_z = layer.draw_z_base + y（实体用 display_y，遮挡物用 base_y）；遮挡物 draw_z 更高且屏幕矩形与实体包围盒重叠时记入 entity.occluded_by 与 occlusion.occluded_pairs；occludes=true 的层列入 foreground_layer_ids。",
]

# 与 GM008 内置示例场景 dungeon_corridor（主角在起点）一致的演示快照。
DEFAULT_DEMO_VIEW = {
    "system_id": "gm008-demo",
    "version": "0.1.0",
    "scene_id": "dungeon_corridor",
    "scene_name": "地牢走廊",
    "tile_size": 32.0,
    "width": 16,
    "height": 10,
    "width_px": 512.0,
    "height_px": 320.0,
    "tick": 0.0,
    "blocked_tiles": [[7, 6]],
    "spawn_points": [
        {"id": "start", "name": "起点", "x": 64.0, "y": 160.0, "tx": 2, "ty": 5},
        {"id": "hall_spawn", "name": "连廊入口", "x": 352.0, "y": 112.0, "tx": 11, "ty": 3},
    ],
    "portals": [
        {"id": "to_branch", "name": "分支房间入口", "x": 472.0, "y": 112.0, "radius": 24.0,
         "target_scene": "branch_room", "target_spawn": "entry"},
    ],
    "areas": [
        {"id": "corridor_zone", "name": "左侧走廊", "kind": "zone", "x": 16.0, "y": 64.0, "width": 160.0, "height": 192.0, "once": False, "fired": False},
        {"id": "hub_zone", "name": "中央枢纽", "kind": "zone", "x": 176.0, "y": 96.0, "width": 144.0, "height": 144.0, "once": False, "fired": False},
        {"id": "hall_zone", "name": "双列连廊", "kind": "zone", "x": 320.0, "y": 48.0, "width": 176.0, "height": 128.0, "once": False, "fired": False},
        {"id": "hall_trigger", "name": "连廊触发区", "kind": "trigger", "x": 340.0, "y": 56.0, "width": 140.0, "height": 100.0, "once": True, "fired": False},
    ],
    "interactables": [
        {"id": "clue_1", "name": "线索", "kind": "clue", "x": 400.0, "y": 112.0, "radius": 24.0},
    ],
    "patrol_routes": [
        {"id": "skeleton_patrol", "name": "骷髅巡逻", "loop": True, "points": [[320.0, 112.0], [448.0, 112.0]]},
    ],
    "entities": [
        {"id": "hero", "name": "主角", "x": 64.0, "y": 160.0, "tx": 2, "ty": 5, "tags": ["player"], "areas": ["corridor_zone"]},
    ],
    "reserved": {
        "pathfinding": "reserved",
        "line_of_sight": "reserved",
        "third_dimension": "not_in_scope",
    },
}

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
    if isinstance(value, float) and math.isfinite(value) and value.is_integer():
        return int(value)
    raise TypeError("%s 必须是整数" % name)


def _as_bool(value, default=False) -> bool:
    if value is None:
        return bool(default)
    return bool(value)


def _pair(value, name="points"):
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise ValueError("%s 必须是 [x, y]" % name)
    return [_num(value[0], name + "[0]"), _num(value[1], name + "[1]")]


def normalize_view_state(raw):
    """深拷贝并归一化 SceneViewState（来自 GM008 scene.view）。不改入参。"""
    if not isinstance(raw, dict):
        raise TypeError("view_state 必须是对象")
    ts = _num(raw.get("tile_size", DEFAULT_TILE_SIZE), "tile_size")
    if ts <= 0:
        raise ValueError("tile_size 必须大于 0")
    width = _int(raw.get("width", 1), "width")
    height = _int(raw.get("height", 1), "height")
    if width <= 0 or height <= 0:
        raise ValueError("width / height 必须大于 0")
    width_px = _num(raw.get("width_px", width * ts), "width_px")
    height_px = _num(raw.get("height_px", height * ts), "height_px")
    if width_px <= 0 or height_px <= 0:
        raise ValueError("width_px / height_px 必须大于 0")
    tick = _num(raw.get("tick", 0), "tick")
    if tick < 0:
        raise ValueError("tick 不能为负数")

    scene_id = raw.get("scene_id")
    if not isinstance(scene_id, str) or not scene_id:
        scene_obj = raw.get("scene") if isinstance(raw.get("scene"), dict) else {}
        scene_id = str(scene_obj.get("id") or "")
    if not scene_id:
        raise ValueError("scene_id 不能为空")
    scene_name = raw.get("scene_name")
    if not isinstance(scene_name, str) or not scene_name:
        scene_name = scene_id

    blocked_tiles = []
    for idx, bt in enumerate(raw.get("blocked_tiles") or []):
        if not isinstance(bt, (list, tuple)) or len(bt) != 2:
            raise ValueError("blocked_tiles[%d] 必须是 [tx, ty]" % idx)
        blocked_tiles.append([_int(bt[0], "blocked_tiles[%d][0]" % idx), _int(bt[1], "blocked_tiles[%d][1]" % idx)])

    spawn_points = []
    for idx, sp in enumerate(raw.get("spawn_points") or []):
        if not isinstance(sp, dict):
            raise TypeError("spawn_points[%d] 必须是对象" % idx)
        x = _num(sp.get("x", 0), "spawn_points[%d].x" % idx)
        y = _num(sp.get("y", 0), "spawn_points[%d].y" % idx)
        spawn_points.append({
            "id": str(sp.get("id") or "spawn_%d" % idx),
            "name": str(sp.get("name") or sp.get("id") or "出生点"),
            "x": x, "y": y,
            "tx": _int(sp.get("tx", math.floor(x / ts)), "spawn_points[%d].tx" % idx),
            "ty": _int(sp.get("ty", math.floor(y / ts)), "spawn_points[%d].ty" % idx),
        })

    portals = []
    for idx, p in enumerate(raw.get("portals") or []):
        if not isinstance(p, dict):
            raise TypeError("portals[%d] 必须是对象" % idx)
        radius = _num(p.get("radius", 24), "portals[%d].radius" % idx)
        if radius < 0:
            raise ValueError("portals[%d].radius 不能为负数" % idx)
        portals.append({
            "id": str(p.get("id") or "portal_%d" % idx),
            "name": str(p.get("name") or p.get("id") or "传送门"),
            "x": _num(p.get("x", 0), "portals[%d].x" % idx),
            "y": _num(p.get("y", 0), "portals[%d].y" % idx),
            "radius": radius,
            "target_scene": str(p.get("target_scene") or ""),
            "target_spawn": str(p.get("target_spawn") or ""),
        })

    areas = []
    for idx, a in enumerate(raw.get("areas") or []):
        if not isinstance(a, dict):
            raise TypeError("areas[%d] 必须是对象" % idx)
        kind = a.get("kind") if a.get("kind") in ("zone", "trigger") else "zone"
        w = _num(a.get("width", 0), "areas[%d].width" % idx)
        h = _num(a.get("height", 0), "areas[%d].height" % idx)
        if w < 0 or h < 0:
            raise ValueError("areas[%d] 宽高不能为负数" % idx)
        areas.append({
            "id": str(a.get("id") or "area_%d" % idx),
            "name": str(a.get("name") or a.get("id") or "区域"),
            "kind": kind,
            "x": _num(a.get("x", 0), "areas[%d].x" % idx),
            "y": _num(a.get("y", 0), "areas[%d].y" % idx),
            "width": w, "height": h,
            "once": _as_bool(a.get("once"), False),
            "fired": _as_bool(a.get("fired"), False),
        })

    interactables = []
    for idx, it in enumerate(raw.get("interactables") or []):
        if not isinstance(it, dict):
            raise TypeError("interactables[%d] 必须是对象" % idx)
        radius = _num(it.get("radius", 24), "interactables[%d].radius" % idx)
        if radius < 0:
            raise ValueError("interactables[%d].radius 不能为负数" % idx)
        interactables.append({
            "id": str(it.get("id") or "interactable_%d" % idx),
            "name": str(it.get("name") or it.get("id") or "交互点"),
            "kind": str(it.get("kind") or ""),
            "x": _num(it.get("x", 0), "interactables[%d].x" % idx),
            "y": _num(it.get("y", 0), "interactables[%d].y" % idx),
            "radius": radius,
        })

    patrol_routes = []
    for idx, r in enumerate(raw.get("patrol_routes") or []):
        if not isinstance(r, dict):
            raise TypeError("patrol_routes[%d] 必须是对象" % idx)
        pts = []
        for pidx, pt in enumerate(r.get("points") or []):
            pts.append(_pair(pt, "patrol_routes[%d].points[%d]" % (idx, pidx)))
        patrol_routes.append({
            "id": str(r.get("id") or "route_%d" % idx),
            "name": str(r.get("name") or r.get("id") or "巡逻路线"),
            "loop": _as_bool(r.get("loop"), False),
            "points": pts,
        })

    entities = []
    for idx, e in enumerate(raw.get("entities") or []):
        if not isinstance(e, dict):
            raise TypeError("entities[%d] 必须是对象" % idx)
        x = _num(e.get("x", 0), "entities[%d].x" % idx)
        y = _num(e.get("y", 0), "entities[%d].y" % idx)
        tags = [str(t) for t in (e.get("tags") or [])]
        ent_areas = [str(a) for a in (e.get("areas") or [])]
        entities.append({
            "id": str(e.get("id") or "entity_%d" % idx),
            "name": str(e.get("name") or e.get("id") or "实体"),
            "x": x, "y": y,
            "tx": _int(e.get("tx", math.floor(x / ts)), "entities[%d].tx" % idx),
            "ty": _int(e.get("ty", math.floor(y / ts)), "entities[%d].ty" % idx),
            "tags": tags,
            "areas": ent_areas,
        })

    reserved_in = raw.get("reserved") if isinstance(raw.get("reserved"), dict) else {}
    reserved = {
        "pathfinding": str(reserved_in.get("pathfinding", "reserved")),
        "line_of_sight": str(reserved_in.get("line_of_sight", "reserved")),
        "third_dimension": str(reserved_in.get("third_dimension", "not_in_scope")),
    }

    return {
        "system_id": str(raw.get("system_id") or ""),
        "view_version": str(raw.get("version") or ""),
        "scene_id": scene_id,
        "scene_name": scene_name,
        "tile_size": ts,
        "width": width,
        "height": height,
        "width_px": width_px,
        "height_px": height_px,
        "tick": tick,
        "blocked_tiles": blocked_tiles,
        "spawn_points": spawn_points,
        "portals": portals,
        "areas": areas,
        "interactables": interactables,
        "patrol_routes": patrol_routes,
        "entities": entities,
        "reserved": reserved,
    }


def normalize_options(options=None):
    out = {
        "interpolation_seconds": DEFAULT_INTERPOLATION_SECONDS,
        "cue_ttl_seconds": DEFAULT_CUE_TTL_SECONDS,
        "show_grid": True,
        "show_routes": True,
        "show_labels": True,
    }
    if options is None:
        return out
    if not isinstance(options, dict):
        raise TypeError("options 必须是对象或 None")
    if "interpolation_seconds" in options and options["interpolation_seconds"] is not None:
        v = _num(options["interpolation_seconds"], "interpolation_seconds")
        if v < 0:
            raise ValueError("interpolation_seconds 不能为负数")
        out["interpolation_seconds"] = v
    if "cue_ttl_seconds" in options and options["cue_ttl_seconds"] is not None:
        v = _num(options["cue_ttl_seconds"], "cue_ttl_seconds")
        if v < 0:
            raise ValueError("cue_ttl_seconds 不能为负数")
        out["cue_ttl_seconds"] = v
    for key in ("show_grid", "show_routes", "show_labels"):
        if key in options and options[key] is not None:
            out[key] = bool(options[key])
    return out


def _disabled_depth_config(preset=DEPTH_PRESET):
    return {
        "enabled": False,
        "preset": preset if isinstance(preset, str) and preset else DEPTH_PRESET,
        "camera": {"x": 0.0, "y": 0.0},
        "entity_layer_id": None,
        "entity_width": float(DEFAULT_ENTITY_WIDTH),
        "entity_height": float(DEFAULT_ENTITY_HEIGHT),
        "layers": [],
        "occluders": [],
    }


def _depth_role_for(depth):
    if depth <= 0.25:
        return "far"
    if depth <= 0.55:
        return "mid"
    if depth <= 0.85:
        return "near"
    return "foreground"


def normalize_depth_config(config):
    """归一化横版 2D 纵深配置（enabled=False 时返回关闭态，忽略 layers / occluders）。"""
    if not isinstance(config, dict):
        raise TypeError("depth_config 必须是对象")
    enabled = True if config.get("enabled") is None else bool(config.get("enabled"))
    preset = config.get("preset")
    if not isinstance(preset, str) or not preset:
        preset = DEPTH_PRESET
    if not enabled:
        return _disabled_depth_config(preset)

    raw_layers = config.get("layers")
    if raw_layers is None:
        raw_layers = copy.deepcopy(DEFAULT_DEPTH_LAYERS)
    if not isinstance(raw_layers, list) or len(raw_layers) == 0:
        raise ValueError("depth.layers 必须是非空数组")
    seen_layer_ids = set()
    layers = []
    for idx, raw in enumerate(raw_layers):
        label = "depth.layers[%d]" % idx
        if not isinstance(raw, dict):
            raise TypeError(label + " 必须是对象")
        lid = raw.get("id")
        if not isinstance(lid, str) or not lid:
            raise ValueError(label + ".id 不能为空")
        if lid in seen_layer_ids:
            raise ValueError("depth.layers id 重复: " + lid)
        seen_layer_ids.add(lid)
        default_depth = (idx / (len(raw_layers) - 1)) if len(raw_layers) > 1 else 0.0
        depth = _num(raw.get("depth", default_depth), label + ".depth")
        if depth < 0 or depth > 1:
            raise ValueError(label + ".depth 必须在 0..1 之间")
        role = raw.get("role") if raw.get("role") is not None else _depth_role_for(depth)
        if role not in DEPTH_ROLES:
            raise ValueError(label + ".role 必须是 " + " / ".join(DEPTH_ROLES))
        par_x = _num(raw.get("parallax_x", 0.25 + depth * 1.2), label + ".parallax_x")
        par_y = _num(raw.get("parallax_y", 0.15 + depth * 0.95), label + ".parallax_y")
        scale = _num(raw.get("scale", 0.7 + depth * 0.3), label + ".scale")
        if scale <= 0:
            raise ValueError(label + ".scale 必须大于 0")
        tint = raw.get("tint", "#7fa8d9")
        if not isinstance(tint, str) or not _HEX_COLOR_RE.match(tint):
            raise ValueError(label + ".tint 必须是 #rrggbb 十六进制颜色")
        tint_alpha = _num(raw.get("tint_alpha", 0.4 * (1 - depth)), label + ".tint_alpha")
        if tint_alpha < 0 or tint_alpha > 1:
            raise ValueError(label + ".tint_alpha 必须在 0..1 之间")
        contrast = _num(raw.get("contrast", 0.55 + 0.45 * depth), label + ".contrast")
        if contrast < 0 or contrast > 2:
            raise ValueError(label + ".contrast 必须在 0..2 之间")
        detail = _num(raw.get("detail_level", 0.35 + 0.65 * depth), label + ".detail_level")
        if detail < 0 or detail > 1:
            raise ValueError(label + ".detail_level 必须在 0..1 之间")
        opacity = _num(raw.get("opacity", 0.8 + 0.2 * depth), label + ".opacity")
        if opacity < 0 or opacity > 1:
            raise ValueError(label + ".opacity 必须在 0..1 之间")
        occludes_raw = raw.get("occludes")
        occludes = (role == "foreground") if occludes_raw is None else bool(occludes_raw)
        layers.append({
            "id": lid,
            "name": raw.get("name") if isinstance(raw.get("name"), str) and raw.get("name") else lid,
            "role": role,
            "depth": depth,
            "parallax_x": par_x,
            "parallax_y": par_y,
            "scale": scale,
            "tint": tint,
            "tint_alpha": tint_alpha,
            "contrast": contrast,
            "detail_level": detail,
            "opacity": opacity,
            "occludes": occludes,
        })

    cam_raw = config.get("camera")
    if cam_raw is None:
        cam_raw = {}
    if not isinstance(cam_raw, dict):
        raise TypeError("depth.camera 必须是对象")
    camera = {
        "x": _num(cam_raw.get("x", 0), "depth.camera.x"),
        "y": _num(cam_raw.get("y", 0), "depth.camera.y"),
    }
    entity_width = _num(config.get("entity_width", DEFAULT_ENTITY_WIDTH), "depth.entity_width")
    entity_height = _num(config.get("entity_height", DEFAULT_ENTITY_HEIGHT), "depth.entity_height")
    if entity_width <= 0 or entity_height <= 0:
        raise ValueError("depth.entity_width / entity_height 必须大于 0")
    layer_map = {l["id"]: l for l in layers}
    entity_layer_id = config.get("entity_layer_id")
    if entity_layer_id is None:
        entity_layer_id = None
        for l in layers:
            if l["role"] == "near":
                entity_layer_id = l["id"]
                break
        if entity_layer_id is None:
            entity_layer_id = layers[-1]["id"]
    elif not isinstance(entity_layer_id, str) or entity_layer_id not in layer_map:
        raise ValueError("depth.entity_layer_id 必须指向存在的层: %s" % (entity_layer_id,))

    raw_occluders = config.get("occluders")
    if raw_occluders is None:
        raw_occluders = []
    if not isinstance(raw_occluders, list):
        raise TypeError("depth.occluders 必须是数组")
    default_occ_layer = None
    for l in layers:
        if l["occludes"]:
            default_occ_layer = l["id"]
            break
    if default_occ_layer is None:
        default_occ_layer = layers[-1]["id"]
    seen_occ_ids = set()
    occluders = []
    for idx, raw in enumerate(raw_occluders):
        label = "depth.occluders[%d]" % idx
        if not isinstance(raw, dict):
            raise TypeError(label + " 必须是对象")
        oid = raw.get("id")
        if not isinstance(oid, str) or not oid:
            raise ValueError(label + ".id 不能为空")
        if oid in seen_occ_ids:
            raise ValueError("depth.occluders id 重复: " + oid)
        seen_occ_ids.add(oid)
        layer_id = raw.get("layer_id")
        if layer_id is None:
            layer_id = default_occ_layer
        if not isinstance(layer_id, str) or layer_id not in layer_map:
            raise ValueError(label + ".layer_id 必须指向存在的层: %s" % (layer_id,))
        ox = _num(raw.get("x"), label + ".x")
        oy = _num(raw.get("y"), label + ".y")
        ow = _num(raw.get("width"), label + ".width")
        oh = _num(raw.get("height"), label + ".height")
        if ow < 0 or oh < 0:
            raise ValueError(label + " 宽高不能为负数")
        base_y = _num(raw.get("base_y", oy + oh), label + ".base_y")
        occluders.append({
            "id": oid,
            "name": raw.get("name") if isinstance(raw.get("name"), str) and raw.get("name") else oid,
            "layer_id": layer_id,
            "x": ox, "y": oy, "width": ow, "height": oh, "base_y": base_y,
        })
    return {
        "enabled": True,
        "preset": preset,
        "camera": camera,
        "entity_layer_id": entity_layer_id,
        "entity_width": entity_width,
        "entity_height": entity_height,
        "layers": layers,
        "occluders": occluders,
    }


def _empty_depth_state(depth_cfg, view=None):
    cfg = depth_cfg if depth_cfg is not None else _disabled_depth_config()
    if not cfg["enabled"]:
        return {
            "enabled": False,
            "preset": cfg["preset"],
            "camera": {"x": cfg["camera"]["x"], "y": cfg["camera"]["y"]},
            "entity_layer_id": None,
            "entity_width": cfg["entity_width"],
            "entity_height": cfg["entity_height"],
            "layers": [],
            "occluders": [],
            "occlusion": {
                "enabled": False,
                "foreground_layer_ids": [],
                "draw_order": [],
                "occluded_pairs": [],
                "occluded_entity_ids": [],
            },
            "stats": {"layer_count": 0, "foreground_layer_count": 0, "occluder_count": 0, "occluded_entity_count": 0},
        }
    width_px = float(view["width_px"]) if view else 0.0
    height_px = float(view["height_px"]) if view else 0.0
    cam = cfg["camera"]
    layers = []
    for idx, l in enumerate(cfg["layers"]):
        item = copy.deepcopy(l)
        item["order"] = idx
        item["draw_z_base"] = float(idx * DEPTH_LAYER_SPAN)
        item["offset_x"] = -cam["x"] * l["parallax_x"]
        item["offset_y"] = -cam["y"] * l["parallax_y"]
        item["screen_width_px"] = width_px * l["scale"]
        item["screen_height_px"] = height_px * l["scale"]
        item["detail_reduced"] = l["detail_level"] < 0.999
        layers.append(item)
    layer_map = {l["id"]: l for l in layers}
    occluders = []
    for o in cfg["occluders"]:
        layer = layer_map[o["layer_id"]]
        occluders.append({
            "id": o["id"], "name": o["name"], "layer_id": o["layer_id"],
            "x": o["x"], "y": o["y"], "width": o["width"], "height": o["height"], "base_y": o["base_y"],
            "layer_order": layer["order"],
            "draw_z": layer["draw_z_base"] + o["base_y"],
            "screen_x": o["x"] + layer["offset_x"],
            "screen_y": o["y"] + layer["offset_y"],
            "screen_width": o["width"] * layer["scale"],
            "screen_height": o["height"] * layer["scale"],
        })
    foreground_ids = [l["id"] for l in layers if l["occludes"]]
    return {
        "enabled": True,
        "preset": cfg["preset"],
        "camera": {"x": cam["x"], "y": cam["y"]},
        "entity_layer_id": cfg["entity_layer_id"],
        "entity_width": cfg["entity_width"],
        "entity_height": cfg["entity_height"],
        "layers": layers,
        "occluders": occluders,
        "occlusion": {
            "enabled": True,
            "foreground_layer_ids": foreground_ids,
            "draw_order": [],
            "occluded_pairs": [],
            "occluded_entity_ids": [],
        },
        "stats": {
            "layer_count": len(layers),
            "foreground_layer_count": len(foreground_ids),
            "occluder_count": len(occluders),
            "occluded_entity_count": 0,
        },
    }


def _empty_render_state(opts, depth_cfg=None):
    depth = _empty_depth_state(depth_cfg, None)
    return {
        "schema": RENDER_SCHEMA,
        "module_id": MODULE_ID,
        "version": VERSION,
        "ready": False,
        "source": {"provider": "scene.view", "system_id": "", "view_version": "", "scene_id": "", "tick": 0.0},
        "scene": None,
        "grid": None,
        "layers": list(LAYER_ORDER),
        "blocked_tiles": [],
        "areas": [],
        "spawn_points": [],
        "portals": [],
        "interactables": [],
        "patrol_routes": [],
        "entities": [],
        "cues": [],
        "depth": depth,
        "stats": {
            "blocked_tile_count": 0, "area_count": 0, "spawn_count": 0, "portal_count": 0,
            "interactable_count": 0, "patrol_route_count": 0, "entity_count": 0,
            "interpolating_entity_count": 0, "active_cue_count": 0,
            "depth_layer_count": depth["stats"]["layer_count"],
            "depth_occluder_count": depth["stats"]["occluder_count"],
            "depth_occluded_entity_count": 0,
        },
        "reserved": {"pathfinding": "reserved", "line_of_sight": "reserved", "third_dimension": "not_in_scope"},
        "options": opts,
    }


class SceneRenderer2D:
    """2D 场景表现核心：吃 scene.view 快照 + 事件，吐 SceneRenderState。"""

    def __init__(self, view=None, options=None):
        self._options = normalize_options(options)
        self._view = None
        self._entities = {}
        self._cues = []
        self._cue_seq = 0
        self._event_counts = {t: 0 for t in EVENT_TYPES}
        self._last_event = None
        self._depth = _disabled_depth_config()
        if view is not None:
            self.set_view_state(view, {"immediate": True})

    @property
    def options(self):
        return copy.deepcopy(self._options)

    @property
    def depth_config(self):
        return copy.deepcopy(self._depth)

    @property
    def scene_id(self):
        return self._view["scene_id"] if self._view else None

    def configure_depth(self, config=None):
        self._depth = normalize_depth_config({"enabled": True} if config is None else config)
        return self.get_render_state()

    def set_camera(self, camera):
        if not isinstance(camera, dict):
            raise TypeError("camera 必须是对象")
        nx = self._depth["camera"]["x"] if camera.get("x") is None else _num(camera.get("x"), "camera.x")
        ny = self._depth["camera"]["y"] if camera.get("y") is None else _num(camera.get("y"), "camera.y")
        self._depth = copy.deepcopy(self._depth)
        self._depth["camera"] = {"x": nx, "y": ny}
        return self.get_render_state()

    def set_options(self, options):
        merged = dict(self._options)
        merged.update(options or {})
        self._options = normalize_options(merged)
        return self.get_render_state()

    def set_view_state(self, view, options=None):
        norm = normalize_view_state(view)
        immediate = _as_bool((options or {}).get("immediate"), False)
        prev_scene = self._view["scene_id"] if self._view else None
        scene_changed = prev_scene is None or prev_scene != norm["scene_id"]
        duration = self._options["interpolation_seconds"]
        new_entities = {}
        for e in norm["entities"]:
            if immediate or scene_changed or duration <= 0:
                display_x, display_y = e["x"], e["y"]
                new_entities[e["id"]] = {
                    "raw": e, "from_x": e["x"], "from_y": e["y"],
                    "target_x": e["x"], "target_y": e["y"],
                    "display_x": display_x, "display_y": display_y,
                    "progress": 1.0, "interpolating": False,
                }
                continue
            prev = self._entities.get(e["id"])
            if prev is None:
                new_entities[e["id"]] = {
                    "raw": e, "from_x": e["x"], "from_y": e["y"],
                    "target_x": e["x"], "target_y": e["y"],
                    "display_x": e["x"], "display_y": e["y"],
                    "progress": 1.0, "interpolating": False,
                }
            else:
                dx, dy = prev["display_x"], prev["display_y"]
                interp = abs(dx - e["x"]) > 1e-12 or abs(dy - e["y"]) > 1e-12
                new_entities[e["id"]] = {
                    "raw": e, "from_x": dx, "from_y": dy,
                    "target_x": e["x"], "target_y": e["y"],
                    "display_x": dx, "display_y": dy,
                    "progress": 0.0 if interp else 1.0, "interpolating": interp,
                }
        self._entities = new_entities
        if scene_changed:
            self._cues = []
        self._view = norm
        return self.get_render_state()

    def tick(self, delta):
        d = _num(delta, "delta")
        if d < 0:
            raise ValueError("delta 不能为负数")
        duration = self._options["interpolation_seconds"]
        for e in self._entities.values():
            if not e["interpolating"]:
                continue
            if duration <= 0:
                e["progress"] = 1.0
            else:
                e["progress"] = min(1.0, e["progress"] + d / duration)
            p = e["progress"]
            e["display_x"] = e["from_x"] + (e["target_x"] - e["from_x"]) * p
            e["display_y"] = e["from_y"] + (e["target_y"] - e["from_y"]) * p
            if p >= 1.0:
                e["display_x"], e["display_y"] = e["target_x"], e["target_y"]
                e["interpolating"] = False
        alive = []
        for cue in self._cues:
            cue["remaining"] = max(0.0, cue["remaining"] - d)
            if cue["remaining"] > 1e-9:
                cue["progress"] = 1.0 - cue["remaining"] / cue["duration"] if cue["duration"] > 0 else 1.0
                alive.append(cue)
        self._cues = alive
        return self.get_render_state()

    def _add_cue(self, kind, label, x, y, radius=24.0, shape="ring", rect=None, target_id=None, color_key="accent"):
        self._cue_seq += 1
        duration = float(self._options["cue_ttl_seconds"])
        cue = {
            "id": "cue-%d" % self._cue_seq,
            "kind": kind,
            "label": label,
            "x": float(x), "y": float(y),
            "radius": float(radius),
            "shape": shape,
            "rect": copy.deepcopy(rect) if rect is not None else None,
            "target_id": target_id,
            "color_key": color_key,
            "duration": duration,
            "remaining": duration,
            "progress": 0.0,
        }
        self._cues.append(cue)
        return cue

    def _find(self, key, target_id):
        if not self._view:
            return None
        for item in self._view[key]:
            if item.get("id") == target_id:
                return item
        return None

    def handle_event(self, event):
        """消费一条 GM008 事件 {type, payload}；只产生表现 cue，不改场景状态。"""
        if not isinstance(event, dict) or not isinstance(event.get("type"), str):
            return {"ok": False, "reason": "invalid_event"}
        etype = event["type"]
        if etype not in EVENT_TYPES:
            return {"ok": False, "reason": "unknown_event_type"}
        payload = event.get("payload") if isinstance(event.get("payload"), dict) else {}
        self._event_counts[etype] += 1
        self._last_event = {"type": etype, "payload": copy.deepcopy(payload)}
        if self._view is None:
            return {"ok": True, "type": etype, "cue": None}

        cue = None
        if etype == "movement_blocked":
            eid = payload.get("entity_id")
            to = payload.get("to") if isinstance(payload.get("to"), dict) else {}
            ent_raw = self._entities.get(eid)
            if "x" in to and "y" in to:
                x, y = _num(to.get("x"), "payload.to.x"), _num(to.get("y"), "payload.to.y")
            elif ent_raw:
                x, y = ent_raw["display_x"], ent_raw["display_y"]
            else:
                x, y = 0.0, 0.0
            cue = self._add_cue("movement_blocked", "移动阻挡", x, y, 18.0, "ring", None, eid, "danger")
        elif etype == "area_entered":
            aid = payload.get("area_id")
            area = self._find("areas", aid)
            if area and area["kind"] == "zone":
                rect = {"x": area["x"], "y": area["y"], "width": area["width"], "height": area["height"]}
                cue = self._add_cue(
                    "area_entered", area["name"], area["x"] + area["width"] / 2.0, area["y"] + area["height"] / 2.0,
                    max(area["width"], area["height"]) / 2.0, "rect", rect, aid, "accent",
                )
        elif etype == "trigger_fired":
            aid = payload.get("area_id")
            area = self._find("areas", aid)
            if area:
                rect = {"x": area["x"], "y": area["y"], "width": area["width"], "height": area["height"]}
                cue = self._add_cue(
                    "trigger_fired", "触发 · " + area["name"], area["x"] + area["width"] / 2.0,
                    area["y"] + area["height"] / 2.0, max(area["width"], area["height"]) / 2.0,
                    "rect", rect, aid, "gold",
                )
        elif etype == "portal_used":
            spawn = self._find("spawn_points", payload.get("spawn_id")) if payload.get("to_scene") == self._view["scene_id"] else None
            portal = self._find("portals", payload.get("portal_id"))
            if spawn is not None:
                cue = self._add_cue("portal_used", "传送到达 · " + spawn["name"], spawn["x"], spawn["y"], 26.0, "ring", None, spawn["id"], "violet")
            elif portal is not None:
                cue = self._add_cue("portal_used", "传送门 · " + portal["name"], portal["x"], portal["y"], max(portal["radius"] + 6.0, 22.0), "ring", None, portal["id"], "violet")
        elif etype == "interact_requested":
            it = self._find("interactables", payload.get("interactable_id"))
            if it is not None:
                cue = self._add_cue("interact_requested", "交互 · " + it["name"], it["x"], it["y"], max(it["radius"] + 6.0, 18.0), "ring", None, it["id"], "green")
        return {"ok": True, "type": etype, "cue": copy.deepcopy(cue) if cue else None}

    def get_event_counts(self):
        return copy.deepcopy(self._event_counts)

    def get_summary(self):
        state = self.get_render_state()
        return {
            "ready": state["ready"],
            "scene_id": state["scene"]["id"] if state["scene"] else None,
            "scene_name": state["scene"]["name"] if state["scene"] else None,
            "stats": state["stats"],
            "depth_enabled": state["depth"]["enabled"],
            "depth_layer_count": state["depth"]["stats"]["layer_count"],
            "active_cue_kinds": [c["kind"] for c in state["cues"]],
        }

    def get_render_state(self):
        opts = copy.deepcopy(self._options)
        if self._view is None:
            return _empty_render_state(opts, self._depth)
        v = self._view
        ts = v["tile_size"]
        blocked = [
            {"tx": bt[0], "ty": bt[1], "x": bt[0] * ts, "y": bt[1] * ts, "width": ts, "height": ts}
            for bt in v["blocked_tiles"]
        ]
        areas = []
        for a in v["areas"]:
            item = copy.deepcopy(a)
            item["style_key"] = "zone" if a["kind"] == "zone" else ("trigger_fired" if a["fired"] else "trigger")
            item["center_x"] = a["x"] + a["width"] / 2.0
            item["center_y"] = a["y"] + a["height"] / 2.0
            areas.append(item)
        routes = []
        for r in v["patrol_routes"]:
            item = copy.deepcopy(r)
            segs = []
            for i in range(len(item["points"]) - 1):
                segs.append({"x1": item["points"][i][0], "y1": item["points"][i][1],
                             "x2": item["points"][i + 1][0], "y2": item["points"][i + 1][1]})
            if item["loop"] and len(item["points"]) > 1:
                segs.append({"x1": item["points"][-1][0], "y1": item["points"][-1][1],
                             "x2": item["points"][0][0], "y2": item["points"][0][1]})
            item["segments"] = segs
            routes.append(item)

        depth = _empty_depth_state(self._depth, v)
        depth_active = depth["enabled"]
        depth_layer_map = {l["id"]: l for l in depth["layers"]} if depth_active else {}
        entity_depth_layer = depth_layer_map.get(depth["entity_layer_id"]) if depth_active else None

        entities = []
        interpolating = 0
        for e in v["entities"]:
            st = self._entities.get(e["id"])
            if st is None:
                continue
            item = copy.deepcopy(e)
            item.update({
                "from_x": st["from_x"], "from_y": st["from_y"],
                "target_x": st["target_x"], "target_y": st["target_y"],
                "display_x": st["display_x"], "display_y": st["display_y"],
                "progress": st["progress"], "interpolating": st["interpolating"],
                "color_key": "player" if "player" in e["tags"] else ("enemy" if ("enemy" in e["tags"] or "monster" in e["tags"]) else "entity"),
            })
            if depth_active and entity_depth_layer is not None:
                item["layer_id"] = entity_depth_layer["id"]
                item["depth"] = entity_depth_layer["depth"]
                item["draw_z"] = entity_depth_layer["draw_z_base"] + item["display_y"]
                item["screen_x"] = item["display_x"] + entity_depth_layer["offset_x"]
                item["screen_y"] = item["display_y"] + entity_depth_layer["offset_y"]
                item["occluded_by"] = []
            if st["interpolating"]:
                interpolating += 1
            entities.append(item)

        if depth_active:
            occluders = depth["occluders"]
            drawables = [
                {"kind": "entity", "id": e["id"], "layer_id": e["layer_id"], "draw_z": e["draw_z"]}
                for e in entities
            ] + [
                {"kind": "occluder", "id": o["id"], "layer_id": o["layer_id"], "draw_z": o["draw_z"]}
                for o in occluders
            ]
            drawables.sort(key=lambda d: (d["draw_z"], d["kind"], d["id"]))
            pairs = []
            occluded_ids = set()
            ew = depth["entity_width"]
            eh = depth["entity_height"]
            for e in entities:
                ex = e["screen_x"] - ew / 2.0
                ey = e["screen_y"] - eh / 2.0
                for o in occluders:
                    if o["draw_z"] <= e["draw_z"]:
                        continue
                    ox, oy = o["screen_x"], o["screen_y"]
                    ow, oh = o["screen_width"], o["screen_height"]
                    overlap = ox < ex + ew and ox + ow > ex and oy < ey + eh and oy + oh > ey
                    if overlap:
                        e["occluded_by"].append(o["id"])
                        pairs.append({"entity_id": e["id"], "occluder_id": o["id"], "layer_id": o["layer_id"]})
                        occluded_ids.add(e["id"])
            depth["occlusion"] = {
                "enabled": True,
                "foreground_layer_ids": [l["id"] for l in depth["layers"] if l["occludes"]],
                "draw_order": drawables,
                "occluded_pairs": pairs,
                "occluded_entity_ids": sorted(occluded_ids),
            }
            depth["stats"]["occluded_entity_count"] = len(depth["occlusion"]["occluded_entity_ids"])

        cues = copy.deepcopy(self._cues)
        stats = {
            "blocked_tile_count": len(blocked),
            "area_count": len(areas),
            "spawn_count": len(v["spawn_points"]),
            "portal_count": len(v["portals"]),
            "interactable_count": len(v["interactables"]),
            "patrol_route_count": len(routes),
            "entity_count": len(entities),
            "interpolating_entity_count": interpolating,
            "active_cue_count": len(cues),
            "event_count": sum(self._event_counts.values()),
            "last_event_type": self._last_event["type"] if self._last_event else None,
            "depth_layer_count": depth["stats"]["layer_count"],
            "depth_occluder_count": depth["stats"]["occluder_count"],
            "depth_occluded_entity_count": depth["stats"]["occluded_entity_count"],
        }
        return {
            "schema": RENDER_SCHEMA,
            "module_id": MODULE_ID,
            "version": VERSION,
            "ready": True,
            "source": {
                "provider": "scene.view",
                "system_id": v["system_id"],
                "view_version": v["view_version"],
                "scene_id": v["scene_id"],
                "tick": v["tick"],
            },
            "scene": {
                "id": v["scene_id"], "name": v["scene_name"],
                "width": v["width"], "height": v["height"], "tile_size": ts,
                "width_px": v["width_px"], "height_px": v["height_px"], "tick": v["tick"],
            },
            "grid": {
                "width": v["width"], "height": v["height"], "tile_size": ts,
                "width_px": v["width_px"], "height_px": v["height_px"],
                "vertical_lines": [i * ts for i in range(1, v["width"])],
                "horizontal_lines": [i * ts for i in range(1, v["height"])],
            },
            "layers": list(LAYER_ORDER),
            "blocked_tiles": blocked,
            "areas": areas,
            "spawn_points": copy.deepcopy(v["spawn_points"]),
            "portals": copy.deepcopy(v["portals"]),
            "interactables": copy.deepcopy(v["interactables"]),
            "patrol_routes": routes,
            "entities": entities,
            "cues": cues,
            "depth": depth,
            "stats": stats,
            "reserved": copy.deepcopy(v["reserved"]),
            "options": opts,
        }

    def reset(self):
        self._view = None
        self._entities = {}
        self._cues = []
        self._cue_seq = 0
        self._event_counts = {t: 0 for t in EVENT_TYPES}
        self._last_event = None
        return self.get_render_state()


def create_scene_renderer(view=None, options=None):
    return SceneRenderer2D(view, options)


def demo_run():
    r = create_scene_renderer(DEFAULT_DEMO_VIEW, {"interpolation_seconds": 0.2, "cue_ttl_seconds": 0.6})
    r.configure_depth({"enabled": True})
    r.handle_event({"type": "movement_blocked", "payload": {"scene_id": "dungeon_corridor", "entity_id": "hero", "to": {"x": 245.0, "y": 210.0}, "reason": "blocked"}})
    r.handle_event({"type": "trigger_fired", "payload": {"scene_id": "dungeon_corridor", "entity_id": "hero", "area_id": "hall_trigger", "once": True}})
    r.handle_event({"type": "interact_requested", "payload": {"scene_id": "dungeon_corridor", "entity_id": "hero", "interactable_id": "clue_1", "kind": "clue"}})
    state = r.tick(0.1)
    return {
        "ready": state["ready"],
        "scene_id": state["scene"]["id"],
        "stats": state["stats"],
        "cue_kinds": [c["kind"] for c in state["cues"]],
        "layer_count": len(state["layers"]),
        "depth_enabled": state["depth"]["enabled"],
        "depth_layer_count": state["depth"]["stats"]["layer_count"],
        "depth_occluded_entity_count": state["depth"]["stats"]["occluded_entity_count"],
    }


def main(argv=None):
    ap = argparse.ArgumentParser(description="GM009 场景表现（2D 场景渲染通用模板）标准包逻辑入口")
    ap.add_argument("--demo", action="store_true", help="运行内置演示并输出摘要 JSON")
    ap.add_argument("--view", help="读取 SceneViewState JSON 文件并输出 SceneRenderState")
    args = ap.parse_args(argv)
    if args.view:
        with open(args.view, "r", encoding="utf-8") as f:
            view = json.load(f)
        r = create_scene_renderer(view, {"interpolation_seconds": 0.18, "cue_ttl_seconds": 0.6})
        print(json.dumps(r.get_render_state(), ensure_ascii=False, indent=2))
        return 0
    print(json.dumps(demo_run(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())