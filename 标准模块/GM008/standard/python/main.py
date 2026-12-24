#!/usr/bin/env python3
"""GM008 场景（2D 空间与场景运行时通用模板）· v2.0 标准包逻辑入口（纯标准库，无界面可测）。

契约来源：游戏登记汇总/模块包/通用模块/GM008.json；
接口 IF-033 scene.catalog / IF-034 scene.runtime / IF-035 scene.view。
设计口径（第一版只做 2D 空间逻辑，渲染 / 寻路 / 视线 / 3D 后置）：
- 2D 矩形 Room + 网格：width / height 为格数，tile_size 为像素/格；世界边界自动阻挡，
  blocked_tiles 为不可走格；坐标原点左上，x 向右，y 向下；
- 静态场景定义（scene.catalog）：出生点、传送门、区域（zone / trigger）、交互点、巡逻路线；
- 运行时（scene.runtime）：当前场景、实体位置注册表（只管坐标与所属区域，不管属性 / AI / 战斗）、
  is_walkable / move_entity / 区域进入离开与触发、use_portal 场景切换、request_interact 交互请求、tick / reset；
- 渲染层只读 scene.view（get_view_state），不反向修改运行时状态；
- 寻路 find_path、视线 check_line_of_sight 仅预留返回 reserved，不做实现；3D 不纳入 v0.1；
- 所有事件为 {type, payload}，subscribe 返回退订函数，drain_events 取队列；快照均为深拷贝。
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:scene-core"
MODULE_CODE = "GM008"
MODULE_NAME = "场景（2D 空间与场景运行时通用模板）"
VERSION = "0.2.0"
PROVIDES = ["scene.catalog", "scene.runtime", "scene.view"]
PRIMARY_PROVIDES = "scene.runtime"

DEFAULT_TILE_SIZE = 32
DEFAULT_START_SCENE = "dungeon_corridor"
DEFAULT_SYSTEM_ID = "gm008-demo"
DEFAULT_RADIUS = 28
AREA_KINDS = ("zone", "trigger")
AREA_ZONE_TYPES = ("normal", "pvp", "pve", "build")
RESERVED_FEATURES = {
    "pathfinding": "reserved",
    "line_of_sight": "reserved",
    "third_dimension": "not_in_scope",
}

RULES = [
    "第一版只做 2D 矩形场景 + 网格：width / height 是格数，tile_size 是像素/格；场景外自动阻挡，blocked_tiles 是内部障碍格。",
    "坐标原点在左上角，x 向右、y 向下；is_walkable(x, y) 同时检查是否越界与是否命中障碍格，不做连续碰撞形状。",
    "场景定义与运行时分分：scene.catalog 是静态定义（出生点 / 传送门 / 区域 / 交互点 / 巡逻路线），scene.runtime 管当前场景与实体坐标注册。",
    "场景只保存实体坐标与所属区域，不保存生命 / 属性 / AI / 技能 / 战斗状态；这些仍由 GM004 / GM005 / GM006 / GM007 负责。",
    "区域是半开区间矩形 [x, x+width) × [y, y+height)，分 zone 与 trigger；zone 可用 zone_type 标 normal / pvp / pve / build（建造区可带 territory_id 作空间关联），进入 / 离开时发 area_entered / area_exited。",
    "trigger 区域进入时发 trigger_fired；once=true 的 trigger 在一次系统运行周期内只触发一次，跨 load_scene 保持已触发；reset 会清空全部已触发记录。",
    "传送门 use_portal 校验实体是否在半径内；切换场景时清空当前场景实体，把传送实体放到目标场景的 target_spawn 并返回新位置。",
    "交互点只记录位置 / 类型 / 半径；request_interact 只校验距离并发 interact_requested 事件，不执行拾取、开门、对话等业务逻辑。",
    "寻路 find_path、视线 check_line_of_sight 只预留返回 {supported:false, status:'reserved'}；不做渲染、镜头、光照、物理、动画与 3D。",
    "渲染层只读 get_view_state() / scene.view 与订阅事件；所有快照、配置、事件载荷均深拷贝，外部修改不影响内部状态。",
]

EVENT_TYPES = [
    "scene_created", "scene_loaded", "scene_reset",
    "entity_added", "entity_removed", "entity_moved", "movement_blocked",
    "area_entered", "area_exited", "trigger_fired",
    "portal_used", "interact_requested",
]

DEFAULT_SCENES = [
    {
        "id": "dungeon_corridor",
        "name": "地牢走廊",
        "tile_size": 32,
        "width": 16,
        "height": 10,
        "blocked_tiles": [[7, 6]],
        "spawn_points": [
            {"id": "start", "name": "起点", "x": 64, "y": 160},
            {"id": "hall_spawn", "name": "连廊入口", "x": 352, "y": 112},
        ],
        "portals": [
            {"id": "to_branch", "name": "分支房间入口", "x": 472, "y": 112, "radius": 24,
             "target_scene": "branch_room", "target_spawn": "entry"},
        ],
        "areas": [
            {"id": "corridor_zone", "name": "左侧走廊", "kind": "zone",
             "x": 16, "y": 64, "width": 160, "height": 192},
            {"id": "hub_zone", "name": "中央枢纽", "kind": "zone",
             "x": 176, "y": 96, "width": 144, "height": 144},
            {"id": "hall_zone", "name": "双列连廊", "kind": "zone",
             "x": 320, "y": 48, "width": 176, "height": 128},
            {"id": "hall_trigger", "name": "连廊触发区", "kind": "trigger", "once": True,
             "x": 340, "y": 56, "width": 140, "height": 100},
        ],
        "interactables": [
            {"id": "clue_1", "name": "线索", "kind": "clue", "x": 400, "y": 112, "radius": 24},
        ],
        "patrol_routes": [
            {"id": "skeleton_patrol", "name": "骷髅巡逻", "loop": True, "points": [[320, 112], [448, 112]]},
        ],
    },
    {
        "id": "branch_room",
        "name": "分支房间",
        "tile_size": 32,
        "width": 12,
        "height": 10,
        "blocked_tiles": [[5, 6], [6, 6]],
        "spawn_points": [
            {"id": "entry", "name": "入口", "x": 48, "y": 48},
            {"id": "alt", "name": "角落出生点", "x": 48, "y": 256},
        ],
        "portals": [
            {"id": "back_to_corridor", "name": "返回走廊", "x": 48, "y": 112, "radius": 24,
             "target_scene": "dungeon_corridor", "target_spawn": "start"},
        ],
        "areas": [
            {"id": "branch_zone", "name": "分支区域", "kind": "zone",
             "x": 96, "y": 32, "width": 240, "height": 160},
            {"id": "treasure_trigger", "name": "宝物触发区", "kind": "trigger", "once": True,
             "x": 128, "y": 48, "width": 160, "height": 96},
        ],
        "interactables": [
            {"id": "key", "name": "钥匙", "kind": "key", "x": 160, "y": 96, "radius": 24},
            {"id": "treasure", "name": "宝物", "kind": "treasure", "x": 208, "y": 96, "radius": 24},
            {"id": "merchant_clue", "name": "商人线索", "kind": "merchant", "x": 288, "y": 96, "radius": 24},
        ],
        "patrol_routes": [
            {"id": "guard_loop", "name": "守卫巡逻", "loop": True, "points": [[112, 80], [272, 80]]},
        ],
    },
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


def _str(value, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("%s 必须是非空字符串" % name)
    return value.strip()


def _name(raw: dict, fallback: str, key: str = "name") -> str:
    value = raw.get(key)
    if value is None or value == "":
        return fallback
    return _str(value, key)


def _bool(value, name: str, default: bool = False) -> bool:
    if value is None:
        return default
    if not isinstance(value, bool):
        raise TypeError("%s 必须是布尔值" % name)
    return value


def _round6(v: float) -> float:
    return round(float(v) + 0.0, 6)


def _copy(value):
    return copy.deepcopy(value)


def _in_bounds(x: float, y: float, width_px: float, height_px: float) -> bool:
    return 0.0 <= x < width_px and 0.0 <= y < height_px


def _point_walkable(x, y, width_px, height_px, tile_size, blocked_set) -> bool:
    if isinstance(x, bool) or isinstance(y, bool):
        return False
    if not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
        return False
    fx, fy = float(x), float(y)
    if not (math.isfinite(fx) and math.isfinite(fy)):
        return False
    if not _in_bounds(fx, fy, width_px, height_px):
        return False
    tx = int(math.floor(fx / float(tile_size)))
    ty = int(math.floor(fy / float(tile_size)))
    return (tx, ty) not in blocked_set


def _point_in_rect(x: float, y: float, area: dict) -> bool:
    ax = float(area["x"])
    ay = float(area["y"])
    return ax <= x < ax + float(area["width"]) and ay <= y < ay + float(area["height"])


def _dist(ax: float, ay: float, bx: float, by: float) -> float:
    return math.hypot(bx - ax, by - ay)


def _validate_unique(items, id_key: str, label: str) -> None:
    seen = set()
    for it in items:
        iid = it.get(id_key)
        if iid in seen:
            raise ValueError("%s id 重复：%s" % (label, iid))
        seen.add(iid)


def normalize_scene(raw) -> dict:
    """归一化单个 2D 场景定义；字段非法抛 TypeError / ValueError。"""
    if not isinstance(raw, dict):
        raise TypeError("scene 定义必须是对象")
    sid = _str(raw.get("id"), "scene.id")
    name = _name(raw, sid)

    width = _int(raw.get("width"), "width")
    height = _int(raw.get("height"), "height")
    if width <= 0 or height <= 0:
        raise ValueError("width / height 必须大于 0")
    tile_size = _num(raw.get("tile_size"), "tile_size", DEFAULT_TILE_SIZE)
    if tile_size <= 0:
        raise ValueError("tile_size 必须大于 0")
    width_px = _round6(width * tile_size)
    height_px = _round6(height * tile_size)

    blocked_tiles = []
    blocked_set = set()
    raw_blocked = raw.get("blocked_tiles")
    if raw_blocked is None:
        raw_blocked = []
    if not isinstance(raw_blocked, list):
        raise TypeError("blocked_tiles 必须是数组")
    for i, item in enumerate(raw_blocked):
        if not isinstance(item, (list, tuple)) or len(item) != 2:
            raise ValueError("blocked_tiles[%d] 必须是 [tx, ty]" % i)
        tx = _int(item[0], "blocked_tiles[%d].x" % i)
        ty = _int(item[1], "blocked_tiles[%d].y" % i)
        if not (0 <= tx < width and 0 <= ty < height):
            raise ValueError("blocked_tiles[%d] 越界：(%d, %d)" % (i, tx, ty))
        if (tx, ty) not in blocked_set:
            blocked_set.add((tx, ty))
            blocked_tiles.append([tx, ty])

    def walkable_local(x, y):
        return _point_walkable(x, y, width_px, height_px, tile_size, blocked_set)

    spawn_points = []
    for i, item in enumerate(raw.get("spawn_points") or []):
        if not isinstance(item, dict):
            raise TypeError("spawn_points[%d] 必须是对象" % i)
        sp_id = _str(item.get("id"), "spawn.id")
        x = _num(item.get("x"), "spawn.x")
        y = _num(item.get("y"), "spawn.y")
        if not walkable_local(x, y):
            raise ValueError("出生点 %s 不在可行走范围内：(%s, %s)" % (sp_id, x, y))
        spawn_points.append({"id": sp_id, "name": _name(item, sp_id), "x": x, "y": y,
                             "tx": int(math.floor(x / tile_size)), "ty": int(math.floor(y / tile_size))})
    _validate_unique(spawn_points, "id", "spawn")

    portals = []
    for i, item in enumerate(raw.get("portals") or []):
        if not isinstance(item, dict):
            raise TypeError("portals[%d] 必须是对象" % i)
        p_id = _str(item.get("id"), "portal.id")
        x = _num(item.get("x"), "portal.x")
        y = _num(item.get("y"), "portal.y")
        if not walkable_local(x, y):
            raise ValueError("传送门 %s 不在可行走范围内：(%s, %s)" % (p_id, x, y))
        radius = _num(item.get("radius"), "portal.radius", DEFAULT_RADIUS)
        if radius <= 0:
            raise ValueError("portal.radius 必须大于 0")
        target_scene = _str(item.get("target_scene"), "portal.target_scene")
        target_spawn_raw = item.get("target_spawn")
        target_spawn = _str(target_spawn_raw, "portal.target_spawn") if target_spawn_raw not in (None, "") else ""
        portals.append({"id": p_id, "name": _name(item, p_id), "x": x, "y": y, "radius": radius,
                        "target_scene": target_scene, "target_spawn": target_spawn})
    _validate_unique(portals, "id", "portal")

    areas = []
    for i, item in enumerate(raw.get("areas") or []):
        if not isinstance(item, dict):
            raise TypeError("areas[%d] 必须是对象" % i)
        a_id = _str(item.get("id"), "area.id")
        kind = item.get("kind", "zone")
        if kind not in AREA_KINDS:
            raise ValueError("area.kind 只能是 zone / trigger：%r" % (kind,))
        x = _num(item.get("x"), "area.x")
        y = _num(item.get("y"), "area.y")
        w = _num(item.get("width"), "area.width")
        h = _num(item.get("height"), "area.height")
        if w <= 0 or h <= 0:
            raise ValueError("area.width / height 必须大于 0")
        if x < 0 or y < 0 or x + w > width_px + 1e-6 or y + h > height_px + 1e-6:
            raise ValueError("区域 %s 超出场景边界" % a_id)
        raw_zone_type = item.get("zone_type")
        zone_type = "normal" if raw_zone_type in (None, "") else _str(raw_zone_type, "area.zone_type")
        if zone_type not in AREA_ZONE_TYPES:
            raise ValueError("area.zone_type 只能是 normal / pvp / pve / build：%r" % (zone_type,))
        raw_territory_id = item.get("territory_id")
        territory_id = None if raw_territory_id in (None, "") else _str(raw_territory_id, "area.territory_id")
        areas.append({"id": a_id, "name": _name(item, a_id), "kind": kind,
                      "zone_type": zone_type, "territory_id": territory_id,
                      "x": x, "y": y, "width": w, "height": h,
                      "once": _bool(item.get("once"), "area.once", False)})
    _validate_unique(areas, "id", "area")

    interactables = []
    for i, item in enumerate(raw.get("interactables") or []):
        if not isinstance(item, dict):
            raise TypeError("interactables[%d] 必须是对象" % i)
        it_id = _str(item.get("id"), "interactable.id")
        x = _num(item.get("x"), "interactable.x")
        y = _num(item.get("y"), "interactable.y")
        if not _in_bounds(x, y, width_px, height_px):
            raise ValueError("交互点 %s 超出场景边界" % it_id)
        radius = _num(item.get("radius"), "interactable.radius", DEFAULT_RADIUS)
        if radius <= 0:
            raise ValueError("interactable.radius 必须大于 0")
        interactables.append({"id": it_id, "name": _name(item, it_id),
                              "kind": _name(item, "point", "kind"), "x": x, "y": y, "radius": radius})
    _validate_unique(interactables, "id", "interactable")

    patrol_routes = []
    for i, item in enumerate(raw.get("patrol_routes") or []):
        if not isinstance(item, dict):
            raise TypeError("patrol_routes[%d] 必须是对象" % i)
        r_id = _str(item.get("id"), "patrol_route.id")
        raw_points = item.get("points")
        if not isinstance(raw_points, list) or not raw_points:
            raise ValueError("巡逻路线 %s 至少需要 1 个点" % r_id)
        points = []
        for j, pt in enumerate(raw_points):
            if not isinstance(pt, (list, tuple)) or len(pt) != 2:
                raise ValueError("patrol_route %s points[%d] 必须是 [x, y]" % (r_id, j))
            px = _num(pt[0], "patrol_route.point.x")
            py = _num(pt[1], "patrol_route.point.y")
            if not _in_bounds(px, py, width_px, height_px):
                raise ValueError("巡逻路线 %s 的 points[%d] 越界" % (r_id, j))
            points.append([px, py])
        patrol_routes.append({"id": r_id, "name": _name(item, r_id),
                              "loop": _bool(item.get("loop"), "patrol_route.loop", False),
                              "points": points})
    _validate_unique(patrol_routes, "id", "patrol_route")

    meta = raw.get("meta")
    if meta is None:
        meta = {}
    if not isinstance(meta, dict):
        raise TypeError("scene.meta 必须是对象")

    return {
        "id": sid,
        "name": name,
        "tile_size": tile_size,
        "width": width,
        "height": height,
        "width_px": width_px,
        "height_px": height_px,
        "blocked_tiles": blocked_tiles,
        "spawn_points": spawn_points,
        "portals": portals,
        "areas": areas,
        "interactables": interactables,
        "patrol_routes": patrol_routes,
        "meta": _copy(meta),
    }


def normalize_scene_system(options=None) -> dict:
    """归一化场景系统配置；校验场景 id 唯一、起始场景存在、传送门目标场景 / 出生点存在。"""
    if options is None:
        options = {}
    if not isinstance(options, dict):
        raise TypeError("options 必须是对象")
    raw_scenes = options.get("scenes")
    if raw_scenes is None:
        raw_scenes = DEFAULT_SCENES
    if not isinstance(raw_scenes, list) or not raw_scenes:
        raise ValueError("scenes 必须是非空数组")
    scenes = [normalize_scene(s) for s in raw_scenes]
    by_id = {}
    for sc in scenes:
        if sc["id"] in by_id:
            raise ValueError("场景 id 重复：%s" % sc["id"])
        by_id[sc["id"]] = sc
    start_scene = _str(options.get("start_scene"), "start_scene") if options.get("start_scene") not in (None, "") else scenes[0]["id"]
    if start_scene not in by_id:
        raise ValueError("起始场景不存在：%s" % start_scene)
    for sc in scenes:
        for portal in sc["portals"]:
            target = by_id.get(portal["target_scene"])
            if target is None:
                raise ValueError("传送门 %s 的目标场景不存在：%s" % (portal["id"], portal["target_scene"]))
            spawn_id = portal["target_spawn"]
            if not spawn_id:
                if not target["spawn_points"]:
                    raise ValueError("传送门 %s 的目标场景没有出生点" % portal["id"])
                spawn_id = target["spawn_points"][0]["id"]
            if not any(sp["id"] == spawn_id for sp in target["spawn_points"]):
                raise ValueError("传送门 %s 的目标出生点不存在：%s/%s" % (portal["id"], target["id"], spawn_id))
            portal["target_spawn"] = spawn_id
    system_id = _str(options.get("system_id"), "system_id") if options.get("system_id") not in (None, "") else DEFAULT_SYSTEM_ID
    return {"system_id": system_id, "start_scene": start_scene, "scenes": scenes}


class SceneSystem:
    def __init__(self, options=None):
        norm = normalize_scene_system(options)
        self.system_id = norm["system_id"]
        self._start_scene = norm["start_scene"]
        self._scene_order = [s["id"] for s in norm["scenes"]]
        self._defs = {s["id"]: s for s in norm["scenes"]}
        self._blocked_sets = {sid: {(int(t[0]), int(t[1])) for t in sc["blocked_tiles"]}
                              for sid, sc in self._defs.items()}
        self._subscribers = []
        self._events = []
        self._tick = 0.0
        self._active_id = None
        self._entities = {}
        self._entity_order = []
        self._entity_areas = {}
        self._fired_triggers = {sid: set() for sid in self._scene_order}
        self._emit("scene_created", {"system_id": self.system_id, "scenes": list(self._scene_order),
                                     "start_scene": self._start_scene})
        self.load_scene(self._start_scene)

    # ---- 基础查询 -------------------------------------------------------
    def _def(self, scene_id=None) -> dict:
        sid = self._active_id if scene_id is None else scene_id
        return self._defs[sid]

    def _summary(self, sc: dict) -> dict:
        return {
            "id": sc["id"], "name": sc["name"], "tile_size": sc["tile_size"],
            "width": sc["width"], "height": sc["height"],
            "width_px": sc["width_px"], "height_px": sc["height_px"],
            "blocked_tile_count": len(sc["blocked_tiles"]),
            "spawn_count": len(sc["spawn_points"]), "portal_count": len(sc["portals"]),
            "area_count": len(sc["areas"]), "interactable_count": len(sc["interactables"]),
            "patrol_route_count": len(sc["patrol_routes"]),
        }

    def list_scenes(self) -> list:
        return [self._summary(self._defs[sid]) for sid in self._scene_order]

    def get_scene_def(self, scene_id=None):
        sid = self._active_id if scene_id is None else scene_id
        sc = self._defs.get(sid)
        return _copy(sc) if sc is not None else None

    def get_scene_summary(self, scene_id=None):
        sid = self._active_id if scene_id is None else scene_id
        sc = self._defs.get(sid)
        return self._summary(sc) if sc is not None else None

    @property
    def active_scene_id(self):
        return self._active_id

    def is_walkable(self, x, y) -> bool:
        sc = self._def()
        return _point_walkable(x, y, sc["width_px"], sc["height_px"], sc["tile_size"],
                               self._blocked_sets[sc["id"]])

    def get_tile_at(self, x, y):
        sc = self._def()
        if isinstance(x, bool) or isinstance(y, bool) or not isinstance(x, (int, float)) or not isinstance(y, (int, float)):
            return None
        fx, fy = float(x), float(y)
        if not (math.isfinite(fx) and math.isfinite(fy)):
            return None
        if not _in_bounds(fx, fy, sc["width_px"], sc["height_px"]):
            return None
        tx = int(math.floor(fx / sc["tile_size"]))
        ty = int(math.floor(fy / sc["tile_size"]))
        return {"tx": tx, "ty": ty, "blocked": (tx, ty) in self._blocked_sets[sc["id"]]}

    def get_blocked_tiles(self) -> list:
        return _copy(self._def()["blocked_tiles"])

    def get_spawn_point(self, spawn_id=None):
        sc = self._def()
        if spawn_id is None:
            return _copy(sc["spawn_points"][0]) if sc["spawn_points"] else None
        for sp in sc["spawn_points"]:
            if sp["id"] == spawn_id:
                return _copy(sp)
        return None

    def get_patrol_route(self, route_id):
        for route in self._def()["patrol_routes"]:
            if route["id"] == route_id:
                return _copy(route)
        return None

    def list_patrol_routes(self) -> list:
        return _copy(self._def()["patrol_routes"])

    # ---- 实体位置注册表 -------------------------------------------------
    def _entity_view(self, eid: str) -> dict:
        e = self._entities[eid]
        sc = self._def()
        return {
            "id": e["id"], "name": e["name"], "x": e["x"], "y": e["y"],
            "tx": int(math.floor(e["x"] / sc["tile_size"])),
            "ty": int(math.floor(e["y"] / sc["tile_size"])),
            "tags": list(e["tags"]),
            "areas": list(self._entity_areas.get(eid, [])),
        }

    def get_entity(self, entity_id):
        eid = str(entity_id)
        return self._entity_view(eid) if eid in self._entities else None

    def list_entities(self) -> list:
        return [self._entity_view(eid) for eid in self._entity_order if eid in self._entities]

    def _location_error(self, x: float, y: float):
        sc = self._def()
        if not _in_bounds(x, y, sc["width_px"], sc["height_px"]):
            return "out_of_bounds"
        tx = int(math.floor(x / sc["tile_size"]))
        ty = int(math.floor(y / sc["tile_size"]))
        if (tx, ty) in self._blocked_sets[sc["id"]]:
            return "blocked"
        return None

    def register_entity(self, entity_id, options=None):
        if not isinstance(entity_id, str) or not entity_id.strip():
            raise ValueError("entity_id 必须是非空字符串")
        eid = entity_id.strip()
        if eid in self._entities:
            return {"ok": False, "reason": "entity_exists"}
        opts = options if options is not None else {}
        if not isinstance(opts, dict):
            raise TypeError("options 必须是对象")
        sc = self._def()
        has_x = opts.get("x") is not None
        has_y = opts.get("y") is not None
        if has_x != has_y:
            return {"ok": False, "reason": "invalid_position"}
        if has_x:
            x = _num(opts.get("x"), "x")
            y = _num(opts.get("y"), "y")
        else:
            if not sc["spawn_points"]:
                return {"ok": False, "reason": "no_spawn_point"}
            sp = sc["spawn_points"][0]
            x, y = sp["x"], sp["y"]
        err = self._location_error(x, y)
        if err:
            return {"ok": False, "reason": err}
        name = _str(opts.get("name"), "name") if opts.get("name") not in (None, "") else eid
        tags_raw = opts.get("tags")
        if tags_raw is None:
            tags = []
        elif not isinstance(tags_raw, list) or any(not isinstance(t, str) for t in tags_raw):
            raise TypeError("tags 必须是字符串数组")
        else:
            tags = list(tags_raw)
        self._entities[eid] = {"id": eid, "name": name, "x": x, "y": y, "tags": tags}
        self._entity_order.append(eid)
        self._entity_areas[eid] = []
        self._emit("entity_added", {"scene_id": sc["id"], "entity_id": eid, "name": name, "x": x, "y": y})
        self._sync_areas(eid)
        return {"ok": True, "entity": self._entity_view(eid)}

    def remove_entity(self, entity_id):
        eid = str(entity_id)
        if eid not in self._entities:
            return {"ok": False, "reason": "unknown_entity"}
        sc = self._def()
        old_areas = list(self._entity_areas.get(eid, []))
        area_map = {a["id"]: a for a in sc["areas"]}
        for aid in old_areas:
            area = area_map.get(aid)
            if area is not None:
                self._emit("area_exited", {"scene_id": sc["id"], "entity_id": eid,
                                           "area_id": aid, "kind": area["kind"],
                                           "zone_type": area["zone_type"],
                                           "territory_id": area["territory_id"]})
        self._emit("entity_removed", {"scene_id": sc["id"], "entity_id": eid})
        del self._entities[eid]
        self._entity_areas.pop(eid, None)
        self._entity_order = [x for x in self._entity_order if x != eid]
        return {"ok": True, "entity_id": eid, "exited_areas": old_areas}

    def move_entity(self, entity_id, x, y):
        eid = str(entity_id)
        fx = _num(x, "x")
        fy = _num(y, "y")
        if eid not in self._entities:
            return {"ok": False, "reason": "unknown_entity"}
        sc = self._def()
        e = self._entities[eid]
        err = self._location_error(fx, fy)
        if err:
            self._emit("movement_blocked", {"scene_id": sc["id"], "entity_id": eid,
                                            "from": {"x": e["x"], "y": e["y"]},
                                            "to": {"x": fx, "y": fy}, "reason": err})
            return {"ok": False, "reason": err}
        moved = (e["x"] != fx or e["y"] != fy)
        old_x, old_y = e["x"], e["y"]
        e["x"], e["y"] = fx, fy
        if moved:
            self._emit("entity_moved", {"scene_id": sc["id"], "entity_id": eid,
                                        "from": {"x": old_x, "y": old_y},
                                        "to": {"x": fx, "y": fy}})
        entered, exited = self._sync_areas(eid)
        return {"ok": True, "entity": self._entity_view(eid),
                "entered_areas": entered, "exited_areas": exited}

    def _sync_areas(self, eid: str):
        sc = self._def()
        e = self._entities[eid]
        x, y = e["x"], e["y"]
        area_map = {a["id"]: a for a in sc["areas"]}
        new_ids = [a["id"] for a in sc["areas"] if _point_in_rect(x, y, a)]
        old_ids = list(self._entity_areas.get(eid, []))
        entered, exited = [], []
        for aid in old_ids:
            if aid not in new_ids:
                area = area_map.get(aid)
                if area is not None:
                    self._emit("area_exited", {"scene_id": sc["id"], "entity_id": eid,
                                               "area_id": aid, "kind": area["kind"],
                                               "zone_type": area["zone_type"],
                                               "territory_id": area["territory_id"]})
                exited.append(aid)
        for aid in new_ids:
            if aid not in old_ids:
                area = area_map[aid]
                self._emit("area_entered", {"scene_id": sc["id"], "entity_id": eid,
                                            "area_id": aid, "kind": area["kind"],
                                            "zone_type": area["zone_type"],
                                            "territory_id": area["territory_id"]})
                entered.append(aid)
                if area["kind"] == "trigger":
                    fired = self._fired_triggers[sc["id"]]
                    was_fired = aid in fired
                    if not was_fired:
                        fired.add(aid)
                    if not area["once"] or not was_fired:
                        self._emit("trigger_fired", {"scene_id": sc["id"], "entity_id": eid,
                                                     "area_id": aid, "once": area["once"]})
        self._entity_areas[eid] = new_ids
        return entered, exited

    def get_entity_areas(self, entity_id):
        eid = str(entity_id)
        if eid not in self._entities:
            return None
        return list(self._entity_areas.get(eid, []))

    def get_entity_zones(self, entity_id):
        eid = str(entity_id)
        if eid not in self._entities:
            return None
        ids = set(self._entity_areas.get(eid, []))
        return [_copy(a) for a in self._def()["areas"] if a["id"] in ids]

    def get_areas_at(self, x, y) -> list:
        fx = _num(x, "x")
        fy = _num(y, "y")
        return [_copy(a) for a in self._def()["areas"] if _point_in_rect(fx, fy, a)]

    def get_entities_in_rect(self, rect) -> list:
        if not isinstance(rect, dict):
            raise TypeError("rect 必须是对象")
        rx = _num(rect.get("x"), "rect.x")
        ry = _num(rect.get("y"), "rect.y")
        rw = _num(rect.get("width"), "rect.width")
        rh = _num(rect.get("height"), "rect.height")
        if rw <= 0 or rh <= 0:
            raise ValueError("rect.width / height 必须大于 0")
        out = []
        for eid in self._entity_order:
            e = self._entities.get(eid)
            if e is not None and rx <= e["x"] < rx + rw and ry <= e["y"] < ry + rh:
                out.append(self._entity_view(eid))
        return out

    def get_entities_in_area(self, area_id):
        aid = str(area_id)
        sc = self._def()
        area = next((a for a in sc["areas"] if a["id"] == aid), None)
        if area is None:
            return None
        return [self._entity_view(eid) for eid in self._entity_order
                if eid in self._entities and _point_in_rect(self._entities[eid]["x"], self._entities[eid]["y"], area)]

    # ---- 传送门 / 交互点 ------------------------------------------------
    def get_portals_in_range(self, entity_id) -> list:
        eid = str(entity_id)
        if eid not in self._entities:
            return []
        e = self._entities[eid]
        out = []
        for p in self._def()["portals"]:
            dist = _dist(e["x"], e["y"], p["x"], p["y"])
            if dist <= p["radius"] + 1e-9:
                item = _copy(p)
                item["distance"] = _round6(dist)
                out.append(item)
        out.sort(key=lambda x: x["distance"])
        return out

    def find_nearby_portal(self, entity_id):
        portals = self.get_portals_in_range(entity_id)
        return portals[0] if portals else None

    def load_scene(self, scene_id, options=None):
        if not isinstance(scene_id, str) or not scene_id.strip():
            raise ValueError("scene_id 必须是非空字符串")
        sid = scene_id.strip()
        target = self._defs.get(sid)
        if target is None:
            return {"ok": False, "reason": "unknown_scene"}
        opts = options if options is not None else {}
        if not isinstance(opts, dict):
            raise TypeError("options 必须是对象")
        spawn_id = opts.get("spawn_id")
        if spawn_id is not None and spawn_id != "":
            spawn_id = _str(spawn_id, "spawn_id")
            if not any(sp["id"] == spawn_id for sp in target["spawn_points"]):
                return {"ok": False, "reason": "unknown_spawn"}
        else:
            spawn_id = None
        previous = self._active_id
        self._active_id = sid
        self._entities = {}
        self._entity_order = []
        self._entity_areas = {}
        self._emit("scene_loaded", {"scene_id": sid, "previous_scene_id": previous, "spawn_id": spawn_id})
        return {"ok": True, "scene_id": sid, "previous_scene_id": previous, "spawn_id": spawn_id}

    def use_portal(self, portal_id, entity_id=None):
        pid = str(portal_id)
        sc = self._def()
        portal = next((p for p in sc["portals"] if p["id"] == pid), None)
        if portal is None:
            return {"ok": False, "reason": "unknown_portal"}
        target = self._defs.get(portal["target_scene"])
        if target is None:
            return {"ok": False, "reason": "unknown_target_scene"}
        spawn = next((sp for sp in target["spawn_points"] if sp["id"] == portal["target_spawn"]), None)
        if spawn is None:
            return {"ok": False, "reason": "unknown_target_spawn"}
        eid = None
        snapshot = None
        if entity_id is not None:
            eid = str(entity_id)
            if eid not in self._entities:
                return {"ok": False, "reason": "unknown_entity"}
            e = self._entities[eid]
            dist = _dist(e["x"], e["y"], portal["x"], portal["y"])
            if dist > portal["radius"] + 1e-9:
                return {"ok": False, "reason": "out_of_range"}
            snapshot = {"name": e["name"], "tags": list(e["tags"])}
        self._emit("portal_used", {"from_scene": sc["id"], "portal_id": pid,
                                   "entity_id": eid, "to_scene": target["id"], "spawn_id": spawn["id"]})
        loaded = self.load_scene(target["id"], {"spawn_id": spawn["id"]})
        if not loaded.get("ok"):
            return loaded
        result = {
            "ok": True, "portal_id": pid, "from_scene": sc["id"], "to_scene": target["id"],
            "spawn_id": spawn["id"], "x": spawn["x"], "y": spawn["y"], "entity": None,
        }
        if eid is not None:
            reg = self.register_entity(eid, {"x": spawn["x"], "y": spawn["y"],
                                             "name": snapshot["name"], "tags": snapshot["tags"]})
            if not reg.get("ok"):
                return {"ok": False, "reason": reg.get("reason", "entity_add_failed")}
            result["entity"] = reg["entity"]
        return result

    def get_interactables_in_range(self, entity_id) -> list:
        eid = str(entity_id)
        if eid not in self._entities:
            return []
        e = self._entities[eid]
        out = []
        for it in self._def()["interactables"]:
            dist = _dist(e["x"], e["y"], it["x"], it["y"])
            if dist <= it["radius"] + 1e-9:
                item = _copy(it)
                item["distance"] = _round6(dist)
                out.append(item)
        out.sort(key=lambda x: x["distance"])
        return out

    def find_nearby_interactable(self, entity_id):
        items = self.get_interactables_in_range(entity_id)
        return items[0] if items else None

    def request_interact(self, entity_id, interactable_id):
        eid = str(entity_id)
        iid = str(interactable_id)
        if eid not in self._entities:
            return {"ok": False, "reason": "unknown_entity"}
        it = next((x for x in self._def()["interactables"] if x["id"] == iid), None)
        if it is None:
            return {"ok": False, "reason": "unknown_interactable"}
        e = self._entities[eid]
        dist = _dist(e["x"], e["y"], it["x"], it["y"])
        if dist > it["radius"] + 1e-9:
            return {"ok": False, "reason": "out_of_range"}
        sc = self._def()
        self._emit("interact_requested", {"scene_id": sc["id"], "entity_id": eid,
                                          "interactable_id": iid, "kind": it["kind"]})
        return {"ok": True, "interactable": _copy(it), "distance": _round6(dist)}

    # ---- 预留接口 / 生命周期 --------------------------------------------
    def find_path(self, from_x, from_y, to_x, to_y):
        _num(from_x, "from_x")
        _num(from_y, "from_y")
        _num(to_x, "to_x")
        _num(to_y, "to_y")
        return {"supported": False, "status": "reserved", "feature": "pathfinding", "reason": "not_implemented"}

    def check_line_of_sight(self, from_x, from_y, to_x, to_y):
        _num(from_x, "from_x")
        _num(from_y, "from_y")
        _num(to_x, "to_x")
        _num(to_y, "to_y")
        return {"supported": False, "status": "reserved", "feature": "line_of_sight", "reason": "not_implemented"}

    def tick(self, delta):
        dt = _num(delta, "delta")
        if dt < 0:
            raise ValueError("delta 不能为负数")
        self._tick = _round6(self._tick + dt)
        return self.get_view_state()

    def reset(self):
        self._tick = 0.0
        self._entities = {}
        self._entity_order = []
        self._entity_areas = {}
        self._fired_triggers = {sid: set() for sid in self._scene_order}
        self._active_id = None
        self._emit("scene_reset", {"system_id": self.system_id})
        self.load_scene(self._start_scene)
        return self.get_view_state()

    # ---- 事件 / 只读视图 ------------------------------------------------
    def subscribe(self, callback):
        if not callable(callback):
            raise TypeError("callback 必须可调用")
        self._subscribers.append(callback)

        def unsubscribe():
            try:
                self._subscribers.remove(callback)
            except ValueError:
                pass
        return unsubscribe

    def _emit(self, event_type: str, payload: dict):
        ev = {"type": event_type, "payload": _copy(payload)}
        self._events.append(ev)
        for cb in list(self._subscribers):
            try:
                cb(_copy(ev))
            except Exception:
                pass

    def drain_events(self) -> list:
        out = _copy(self._events)
        self._events = []
        return out

    def get_view_state(self) -> dict:
        sc = self._def()
        fired = self._fired_triggers[sc["id"]]
        areas_view = []
        for a in sc["areas"]:
            item = _copy(a)
            item["fired"] = bool(a["kind"] == "trigger" and a["id"] in fired)
            areas_view.append(item)
        return {
            "system_id": self.system_id,
            "version": VERSION,
            "scene_id": sc["id"],
            "scene_name": sc["name"],
            "scene_summary": self._summary(sc),
            "tile_size": sc["tile_size"],
            "width": sc["width"], "height": sc["height"],
            "width_px": sc["width_px"], "height_px": sc["height_px"],
            "tick": self._tick,
            "blocked_tiles": _copy(sc["blocked_tiles"]),
            "spawn_points": _copy(sc["spawn_points"]),
            "portals": _copy(sc["portals"]),
            "areas": areas_view,
            "interactables": _copy(sc["interactables"]),
            "patrol_routes": _copy(sc["patrol_routes"]),
            "entities": [self._entity_view(eid) for eid in self._entity_order if eid in self._entities],
            "reserved": _copy(RESERVED_FEATURES),
        }


def create_scene_system(options=None) -> SceneSystem:
    return SceneSystem(options)


def demo_run() -> dict:
    system = create_scene_system()
    system.drain_events()
    system.register_entity("hero", {"name": "主角"})
    moved = system.move_entity("hero", 400, 112)
    interact = system.request_interact("hero", "clue_1")
    to_portal = system.move_entity("hero", 472, 112)
    portal = system.use_portal("to_branch", "hero")
    return {
        "ok": bool(portal.get("ok")),
        "scene_id": system.active_scene_id,
        "moved": moved,
        "to_portal": to_portal,
        "interact": interact,
        "portal": portal,
        "view": system.get_view_state(),
        "events": [e["type"] for e in system.drain_events()],
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description="GM008 场景（2D 空间与场景运行时通用模板）标准包 CLI")
    parser.add_argument("--demo", action="store_true", help="运行内置演示并输出 JSON")
    args = parser.parse_args(argv)
    if args.demo:
        out = demo_run()
    else:
        system = create_scene_system()
        out = {"system_id": system.system_id, "scenes": system.list_scenes(),
               "view": system.get_view_state()}
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())