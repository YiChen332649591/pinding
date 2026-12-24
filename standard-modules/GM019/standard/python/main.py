#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM019 场景美术表现（场景素材包绑定与图块、背景、装饰通用模板）Python 核心 v0.2.0。

纯数据内核：不加载图片 / 不创建 Canvas / 不访问文件系统 / 不联网 / 不读时钟。
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import re
import sys
from typing import Any, Dict, List, Optional, Tuple

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:scene-art"
MODULE_CODE = "GM019"
MODULE_NAME = "场景美术表现（场景素材包绑定与图块、背景、装饰通用模板）"
VERSION = "0.2.0"
PROVIDES = ["scene.art", "scene.art.view"]
REQUIRES = []
CONFIG_SCHEMA = "gameplug.scene_art_config/1.0"
PACK_SCHEMA = "gameplug.scene_asset_pack/1.0"
VIEW_SCHEMA = "gameplug.scene_art_view/1.0"
PRELOAD_SCHEMA = "gameplug.scene_art_preload/1.0"
EPS = 1e-9
STATES = []
FIT_MODES = ["stretch", "cover", "contain", "center", "repeat", "repeat_x", "repeat_y", "nine_slice"]
BLEND_MODES = ["normal", "multiply", "screen", "add", "overlay"]
LIGHT_KINDS = ["light", "fog", "darkness"]
FALLBACK_REASON_ORDER = [
    "placeholder_binding", "missing_pack", "missing_theme",
    "missing_tileset", "missing_asset", "tile_out_of_range",
]
EVENT_TYPES = ["pack_registered", "pack_unregistered", "scene_bound", "scene_unbound", "fallback_used"]
FAIL_REASONS = [
    "invalid_config", "invalid_pack", "duplicate_pack", "unknown_pack", "pack_in_use",
    "invalid_asset", "duplicate_asset", "unknown_asset", "invalid_tileset", "duplicate_tileset",
    "unknown_tileset", "frame_out_of_bounds", "invalid_theme", "duplicate_theme", "unknown_theme",
    "theme_not_in_pack", "invalid_scene_binding", "scene_already_bound", "unknown_scene_binding",
    "invalid_scene", "invalid_option", "tile_out_of_range", "registry_limit_reached",
    "invalid_dt", "invalid_theme_set", "duplicate_theme_set", "unknown_theme_set", "unknown_theme_key",
]
DEFAULT_FALLBACK = {
    "background_fill": "#0a1222",
    "floor_even": "#101b2f",
    "floor_odd": "#0e182a",
    "grid_line": None,
    "wall_fill": "#1b2942",
    "wall_stroke": "#3e577b",
    "stroke_width": 1,
}
DEFAULT_CONFIG = {
    "schema": CONFIG_SCHEMA,
    "max_packs": 32,
    "max_assets": 1024,
    "max_tilesets": 256,
    "max_themes": 256,
    "max_events": 256,
    "strict_unknown_fields": True,
    "default_fallback": None,
}
FALLBACK_KEYS = set(DEFAULT_FALLBACK.keys())
PACK_KEYS = {"schema", "id", "name", "version", "license", "assets", "tilesets", "themes", "theme_sets", "meta", "tags"}
ASSET_KEYS = {"id", "src", "width", "height", "kind", "tags", "meta"}
TILESET_KEYS = {"id", "asset_id", "tile_width", "tile_height", "columns", "rows", "start", "count", "margin", "spacing", "order", "animations", "meta"}
ANIMATION_KEYS = {"id", "frames", "frame_duration", "loop", "start", "meta"}
THEME_KEYS = {"id", "name", "tileset_id", "tiles", "tile_aliases", "tile_overrides", "tile_overrides_by_scene", "auto_tile_rules", "border", "backgrounds", "decorations", "overlays", "lighting_masks", "fallback", "tags", "meta"}
BG_KEYS = {"id", "asset_id", "fit", "rect", "opacity", "tint", "always_visible", "parallax", "nine_slice", "meta"}
PARALLAX_KEYS = {"x_factor", "y_factor", "scroll_x", "scroll_y"}
NINE_KEYS = {"left", "top", "right", "bottom"}
AUTO_RULE_KEYS = {"id", "kind", "target", "tiles", "default", "out_of_bounds_matches"}
THEME_SET_KEYS = {"id", "name", "themes", "default"}
DECOR_KEYS = {"id", "asset_id", "tileset_id", "tile_index", "x", "y", "width", "height", "anchor", "flip_x", "flip_y", "opacity", "tint", "channel", "sort_order", "always_visible"}
OVERLAY_KEYS = {"id", "x", "y", "width", "height", "fill", "stroke", "stroke_width", "opacity", "always_visible", "sort_order"}
LIGHT_KEYS = {"id", "asset_id", "x", "y", "width", "height", "anchor", "opacity", "blend", "kind", "always_visible", "sort_order", "meta"}
SCENE_KEYS = {"id", "width", "height", "tile_size", "width_px", "height_px", "blocked_tiles", "tiles", "meta"}


class SceneArtError(Exception):
    def __init__(self, code: str, field: str = "", message: str = ""):
        self.code = code
        self.field = field
        self.message = message or code
        super().__init__("%s: %s" % (code, self.message))

    def to_dict(self) -> Dict[str, Any]:
        return {"ok": False, "error": self.code, "field": self.field, "message": self.message}


def _err(code: str, field: str = "", message: str = "") -> Dict[str, Any]:
    return {"ok": False, "error": code, "field": field, "message": message or code}


def _is_num(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _is_nonempty_str(v: Any) -> bool:
    return isinstance(v, str) and len(v.strip()) > 0


def _is_json_like(v: Any, depth: int = 0) -> bool:
    if depth > 64:
        return False
    if v is None or isinstance(v, (str, bool)):
        return True
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return math.isfinite(float(v))
    if isinstance(v, list):
        return all(_is_json_like(x, depth + 1) for x in v)
    if isinstance(v, dict):
        return all(isinstance(k, str) and _is_json_like(x, depth + 1) for k, x in v.items())
    return False


def _r6(v: Any) -> Any:
    if isinstance(v, float):
        if not math.isfinite(v):
            return v
        r = round(v, 6)
        return 0.0 if r == 0 else r
    if isinstance(v, list):
        return [_r6(x) for x in v]
    if isinstance(v, dict):
        return {k: _r6(x) for k, x in v.items()}
    return v


def _rect(x: float, y: float, w: float, h: float) -> Dict[str, float]:
    return {"x": x, "y": y, "width": w, "height": h}


def _pos_mod(a: float, m: float) -> float:
    return ((a % m) + m) % m


def _check_keys(obj: Dict[str, Any], allowed: set, strict: bool, code: str, field: str) -> None:
    if not strict:
        return
    unknown = sorted(k for k in obj.keys() if k not in allowed)
    if unknown:
        raise SceneArtError(code, field + "." + unknown[0], "unknown field: " + unknown[0])


def _validate_fallback(raw: Any, field: str, code: str) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise SceneArtError(code, field, "fallback must be object or null")
    _check_keys(raw, FALLBACK_KEYS, True, code, field)
    out: Dict[str, Any] = {}
    for k in ("background_fill", "floor_even", "floor_odd", "grid_line", "wall_fill", "wall_stroke"):
        if k in raw:
            v = raw[k]
            if k == "grid_line":
                if v is not None and not isinstance(v, str):
                    raise SceneArtError(code, field + "." + k, "must be string or null")
            elif not isinstance(v, str) or not v:
                raise SceneArtError(code, field + "." + k, "must be non-empty string")
            out[k] = v
    if "stroke_width" in raw:
        v = raw["stroke_width"]
        if not _is_num(v) or float(v) <= 0:
            raise SceneArtError(code, field + ".stroke_width", "must be > 0")
        out["stroke_width"] = float(v)
    return out


def _norm_fallback(base: Dict[str, Any], override: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    out = copy.deepcopy(base)
    if override:
        out.update(copy.deepcopy(override))
    return out


def _validate_asset(raw: Any, strict: bool) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise SceneArtError("invalid_asset", "assets", "asset must be object")
    _check_keys(raw, ASSET_KEYS, strict, "invalid_asset", "assets")
    aid = raw.get("id")
    if not _is_nonempty_str(aid):
        raise SceneArtError("invalid_asset", "assets.id", "id must be non-empty string")
    src = raw.get("src")
    if not _is_nonempty_str(src):
        raise SceneArtError("invalid_asset", "assets." + aid + ".src", "src must be non-empty string")
    w = raw.get("width", None)
    h = raw.get("height", None)
    if w is not None and (not _is_num(w) or float(w) <= 0):
        raise SceneArtError("invalid_asset", "assets." + aid + ".width", "width must be > 0 or null")
    if h is not None and (not _is_num(h) or float(h) <= 0):
        raise SceneArtError("invalid_asset", "assets." + aid + ".height", "height must be > 0 or null")
    kind = raw.get("kind", "image")
    if kind != "image":
        raise SceneArtError("invalid_asset", "assets." + aid + ".kind", "kind must be image")
    tags = raw.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        raise SceneArtError("invalid_asset", "assets." + aid + ".tags", "tags must be string array")
    meta = raw.get("meta", {})
    if not isinstance(meta, dict) or not _is_json_like(meta):
        raise SceneArtError("invalid_asset", "assets." + aid + ".meta", "meta must be JSON object")
    return {
        "id": aid, "src": src,
        "width": None if w is None else float(w),
        "height": None if h is None else float(h),
        "kind": "image", "tags": list(tags), "meta": copy.deepcopy(meta),
    }


def _validate_tileset(raw: Any, assets: Dict[str, Dict[str, Any]], strict: bool) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise SceneArtError("invalid_tileset", "tilesets", "tileset must be object")
    _check_keys(raw, TILESET_KEYS, strict, "invalid_tileset", "tilesets")
    tid = raw.get("id")
    if not _is_nonempty_str(tid):
        raise SceneArtError("invalid_tileset", "tilesets.id", "id must be non-empty string")
    pref = "tilesets." + tid
    asset_id = raw.get("asset_id")
    if not _is_nonempty_str(asset_id):
        raise SceneArtError("invalid_tileset", pref + ".asset_id", "asset_id must be non-empty string")
    if asset_id not in assets:
        raise SceneArtError("unknown_asset", pref + ".asset_id", "unknown asset: " + str(asset_id))
    asset = assets[asset_id]
    tw = raw.get("tile_width")
    th = raw.get("tile_height")
    if not _is_num(tw) or float(tw) <= 0:
        raise SceneArtError("invalid_tileset", pref + ".tile_width", "tile_width must be > 0")
    if not _is_num(th) or float(th) <= 0:
        raise SceneArtError("invalid_tileset", pref + ".tile_height", "tile_height must be > 0")
    margin = raw.get("margin", 0)
    spacing = raw.get("spacing", 0)
    start = raw.get("start", 0)
    if not _is_num(margin) or float(margin) < 0:
        raise SceneArtError("invalid_tileset", pref + ".margin", "margin must be >= 0")
    if not _is_num(spacing) or float(spacing) < 0:
        raise SceneArtError("invalid_tileset", pref + ".spacing", "spacing must be >= 0")
    if not _is_int(start) or start < 0:
        raise SceneArtError("invalid_tileset", pref + ".start", "start must be integer >= 0")
    order = raw.get("order", "row_major")
    if order != "row_major":
        raise SceneArtError("invalid_tileset", pref + ".order", "order must be row_major")
    meta = raw.get("meta", {})
    if not isinstance(meta, dict) or not _is_json_like(meta):
        raise SceneArtError("invalid_tileset", pref + ".meta", "meta must be JSON object")
    tw = float(tw); th = float(th); margin = float(margin); spacing = float(spacing)
    aw = asset.get("width"); ah = asset.get("height")

    def auto_cols(limitw: float) -> int:
        if tw <= 0:
            return 0
        c = math.floor((limitw - 2 * margin + spacing) / (tw + spacing) + 1e-9)
        return int(c)

    cols_raw = raw.get("columns", None)
    if cols_raw is None:
        if aw is None:
            raise SceneArtError("invalid_tileset", pref + ".columns", "columns required when asset width unknown")
        cols = auto_cols(aw)
        if cols < 1:
            raise SceneArtError("invalid_tileset", pref + ".columns", "derived columns < 1")
    else:
        if not _is_int(cols_raw) or cols_raw < 1:
            raise SceneArtError("invalid_tileset", pref + ".columns", "columns must be integer >= 1")
        cols = int(cols_raw)

    rows_raw = raw.get("rows", None)
    rows: Optional[int]
    if rows_raw is None:
        if ah is None:
            rows = None
        else:
            rows = int(math.floor((ah - 2 * margin + spacing) / (th + spacing) + 1e-9))
            if rows < 1:
                raise SceneArtError("invalid_tileset", pref + ".rows", "derived rows < 1")
    else:
        if not _is_int(rows_raw) or rows_raw < 1:
            raise SceneArtError("invalid_tileset", pref + ".rows", "rows must be integer >= 1")
        rows = int(rows_raw)

    count_raw = raw.get("count", None)
    if count_raw is None:
        if rows is None:
            raise SceneArtError("invalid_tileset", pref + ".count", "count required when rows unknown")
        count = cols * rows
    else:
        if not _is_int(count_raw) or count_raw < 1:
            raise SceneArtError("invalid_tileset", pref + ".count", "count must be integer >= 1")
        count = int(count_raw)
        if rows is not None and count > cols * rows:
            raise SceneArtError("invalid_tileset", pref + ".count", "count exceeds columns * rows")

    ts = {
        "id": tid, "asset_id": asset_id, "tile_width": tw, "tile_height": th,
        "columns": cols, "rows": rows, "start": int(start), "count": count,
        "margin": margin, "spacing": spacing, "order": "row_major",
        "animations": [], "meta": copy.deepcopy(meta),
    }
    # frame bounds
    if aw is not None and ah is not None:
        for idx in range(count):
            cell = start + idx
            col = cell % cols
            row = cell // cols
            if rows is not None and row >= rows:
                raise SceneArtError("frame_out_of_bounds", pref + ".count", "tile index out of rows")
            x = margin + col * (tw + spacing)
            y = margin + row * (th + spacing)
            if x < -EPS or y < -EPS or x + tw > aw + 1e-6 or y + th > ah + 1e-6:
                raise SceneArtError("frame_out_of_bounds", "%s[%d]" % (pref, idx), "tile frame out of asset bounds")
    # P1 animated tiles
    anims_raw = raw.get("animations", [])
    if not isinstance(anims_raw, list):
        raise SceneArtError("invalid_tileset", pref + ".animations", "animations must be array")
    anims: List[Dict[str, Any]] = []
    seen_anim = set()
    for i, a in enumerate(anims_raw):
        ap = "%s.animations[%d]" % (pref, i)
        if not isinstance(a, dict):
            raise SceneArtError("invalid_tileset", ap, "animation must be object")
        _check_keys(a, ANIMATION_KEYS, strict, "invalid_tileset", ap)
        aid2 = a.get("id")
        if not _is_nonempty_str(aid2) or aid2 in seen_anim:
            raise SceneArtError("invalid_tileset", ap + ".id", "invalid or duplicate animation id")
        seen_anim.add(aid2)
        frames = a.get("frames")
        if not isinstance(frames, list) or len(frames) == 0:
            raise SceneArtError("invalid_tileset", ap + ".frames", "frames must be non-empty array")
        for fi, fr in enumerate(frames):
            if not _is_int(fr) or fr < 0 or fr >= count:
                raise SceneArtError("frame_out_of_bounds", "%s.frames[%d]" % (ap, fi), "animation frame out of range")
        fd = a.get("frame_duration")
        if not _is_num(fd) or float(fd) <= 0:
            raise SceneArtError("invalid_tileset", ap + ".frame_duration", "frame_duration must be > 0")
        loop = a.get("loop", True)
        if not isinstance(loop, bool):
            raise SceneArtError("invalid_tileset", ap + ".loop", "loop must be bool")
        st = a.get("start", 0)
        if not _is_int(st) or st < 0 or st >= len(frames):
            raise SceneArtError("invalid_tileset", ap + ".start", "start must be frame index in range")
        ameta = a.get("meta", {})
        if not isinstance(ameta, dict) or not _is_json_like(ameta):
            raise SceneArtError("invalid_tileset", ap + ".meta", "meta must be JSON object")
        anims.append({"id": aid2, "frames": [int(x) for x in frames], "frame_duration": float(fd),
                      "loop": loop, "start": int(st), "meta": copy.deepcopy(ameta)})
    ts["animations"] = anims
    return ts


def _resolve_ref(raw: Any, aliases: Dict[str, Any], count: int, animations: Dict[str, Dict[str, Any]],
                 code: str, field: str) -> Any:
    if _is_int(raw):
        val: Any = int(raw)
    elif isinstance(raw, str) and raw.strip() != "":
        if raw.isdigit():
            raise SceneArtError(code, field, "numeric string is not a valid tile alias")
        if raw in aliases:
            val = aliases[raw]
        elif raw.startswith("@") and raw[1:] in animations:
            return raw
        else:
            raise SceneArtError(code, field, "unknown tile alias: " + raw)
    else:
        raise SceneArtError(code, field, "invalid tile reference")
    if isinstance(val, str):
        if val.startswith("@") and val[1:] in animations:
            return val
        raise SceneArtError(code, field, "unknown animation: " + str(val))
    if not _is_int(val) or val < 0 or val >= count:
        raise SceneArtError("frame_out_of_bounds", field, "tile index out of range")
    return int(val)


def _validate_theme(raw: Any, assets: Dict[str, Dict[str, Any]], tilesets: Dict[str, Dict[str, Any]],
                    strict: bool) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise SceneArtError("invalid_theme", "themes", "theme must be object")
    _check_keys(raw, THEME_KEYS, strict, "invalid_theme", "themes")
    tid = raw.get("id")
    if not _is_nonempty_str(tid):
        raise SceneArtError("invalid_theme", "themes.id", "id must be non-empty string")
    pref = "themes." + tid
    name = raw.get("name", "")
    if not isinstance(name, str):
        raise SceneArtError("invalid_theme", pref + ".name", "name must be string")
    tileset_id = raw.get("tileset_id")
    if not _is_nonempty_str(tileset_id):
        raise SceneArtError("invalid_theme", pref + ".tileset_id", "tileset_id must be non-empty string")
    if tileset_id not in tilesets:
        raise SceneArtError("unknown_tileset", pref + ".tileset_id", "unknown tileset: " + str(tileset_id))
    ts = tilesets[tileset_id]
    count = ts["count"]
    anim_map = {a["id"]: a for a in ts.get("animations", [])}
    aliases_raw = raw.get("tile_aliases", {})
    if not isinstance(aliases_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".tile_aliases", "tile_aliases must be object")
    aliases: Dict[str, Any] = {}
    for k, v in aliases_raw.items():
        if not _is_nonempty_str(k) or k.isdigit():
            raise SceneArtError("invalid_theme", pref + ".tile_aliases." + str(k), "alias must be non-empty non-numeric string")
        if _is_int(v):
            if v < 0 or v >= count:
                raise SceneArtError("invalid_theme", pref + ".tile_aliases." + k, "alias index out of range")
            aliases[k] = int(v)
        elif isinstance(v, str) and v.startswith("@") and v[1:] in anim_map:
            aliases[k] = v
        else:
            raise SceneArtError("invalid_theme", pref + ".tile_aliases." + k, "alias must be tile index or @animation_id")
    tiles_raw = raw.get("tiles")
    if not isinstance(tiles_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".tiles", "tiles must be object")
    _check_keys(tiles_raw, {"floor", "wall", "border"}, True, "invalid_theme", pref + ".tiles")
    if "floor" not in tiles_raw or "wall" not in tiles_raw:
        raise SceneArtError("invalid_theme", pref + ".tiles", "floor and wall are required")
    tiles = {
        "floor": _resolve_ref(tiles_raw["floor"], aliases, count, anim_map, "invalid_theme", pref + ".tiles.floor"),
        "wall": _resolve_ref(tiles_raw["wall"], aliases, count, anim_map, "invalid_theme", pref + ".tiles.wall"),
    }
    wall_idx = tiles["wall"]
    if "border" in tiles_raw:
        tiles["border"] = _resolve_ref(tiles_raw["border"], aliases, count, anim_map, "invalid_theme", pref + ".tiles.border")

    def parse_overrides_map(od: Any, field: str) -> List[Dict[str, Any]]:
        if not isinstance(od, dict):
            raise SceneArtError("invalid_theme", field, "must be object")
        arr: List[Dict[str, Any]] = []
        for k, v in od.items():
            if not isinstance(k, str) or not re.match(r"^\d+,\d+$", k):
                raise SceneArtError("invalid_theme", field, "key must be tx,ty")
            tx_s, ty_s = k.split(",")
            tx, ty = int(tx_s), int(ty_s)
            if v is None or v in ("empty", "-1"):
                arr.append({"tx": tx, "ty": ty, "key": k, "skip": True, "index": None})
            else:
                idx = _resolve_ref(v, aliases, count, anim_map, "invalid_theme", field + "." + k)
                arr.append({"tx": tx, "ty": ty, "key": k, "skip": False, "index": idx})
        return arr

    overrides = parse_overrides_map(raw.get("tile_overrides", {}), pref + ".tile_overrides")
    ov_scene_raw = raw.get("tile_overrides_by_scene", {})
    if not isinstance(ov_scene_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".tile_overrides_by_scene", "must be object")
    overrides_by_scene: Dict[str, List[Dict[str, Any]]] = {}
    for sk, ov in ov_scene_raw.items():
        if not _is_nonempty_str(sk):
            raise SceneArtError("invalid_theme", pref + ".tile_overrides_by_scene", "scene key must be non-empty string")
        overrides_by_scene[sk] = parse_overrides_map(ov, pref + ".tile_overrides_by_scene." + sk)

    auto_raw = raw.get("auto_tile_rules", [])
    if not isinstance(auto_raw, list):
        raise SceneArtError("invalid_theme", pref + ".auto_tile_rules", "must be array")
    auto_rules: List[Dict[str, Any]] = []
    seen_rule = set()
    for i, r in enumerate(auto_raw):
        rp = "%s.auto_tile_rules[%d]" % (pref, i)
        if not isinstance(r, dict):
            raise SceneArtError("invalid_theme", rp, "rule must be object")
        _check_keys(r, AUTO_RULE_KEYS, strict, "invalid_theme", rp)
        rid = r.get("id")
        if not _is_nonempty_str(rid) or rid in seen_rule:
            raise SceneArtError("invalid_theme", rp + ".id", "invalid or duplicate rule id")
        seen_rule.add(rid)
        rkind = r.get("kind")
        if rkind not in ("wang16", "wall_corner"):
            raise SceneArtError("invalid_theme", rp + ".kind", "kind must be wang16 or wall_corner")
        target = r.get("target", "wall")
        if target not in ("wall", "floor"):
            raise SceneArtError("invalid_theme", rp + ".target", "target must be wall or floor")
        rtiles_raw = r.get("tiles")
        if not isinstance(rtiles_raw, dict) or len(rtiles_raw) == 0:
            raise SceneArtError("invalid_theme", rp + ".tiles", "tiles must be non-empty object")
        rtiles: Dict[str, Any] = {}
        for mk, mv in rtiles_raw.items():
            if isinstance(mk, bool) or not isinstance(mk, (str, int)):
                raise SceneArtError("invalid_theme", rp + ".tiles", "mask key must be 0..15")
            mks = str(mk)
            if not mks.isdigit() or int(mks) < 0 or int(mks) > 15:
                raise SceneArtError("invalid_theme", rp + ".tiles", "mask key must be 0..15")
            rtiles[str(int(mks))] = _resolve_ref(mv, aliases, count, anim_map, "invalid_theme", rp + ".tiles." + mks)
        rdef = r.get("default", None)
        if rdef is not None:
            rdef = _resolve_ref(rdef, aliases, count, anim_map, "invalid_theme", rp + ".default")
        oob = r.get("out_of_bounds_matches", False)
        if not isinstance(oob, bool):
            raise SceneArtError("invalid_theme", rp + ".out_of_bounds_matches", "must be bool")
        auto_rules.append({"id": rid, "kind": rkind, "target": target, "tiles": rtiles,
                           "default": rdef, "out_of_bounds_matches": oob})

    border_raw = raw.get("border", {"enabled": False, "width": 1, "tile": None})
    if not isinstance(border_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".border", "border must be object")
    _check_keys(border_raw, {"enabled", "width", "tile"}, True, "invalid_theme", pref + ".border")
    b_enabled = border_raw.get("enabled", False)
    if not isinstance(b_enabled, bool):
        raise SceneArtError("invalid_theme", pref + ".border.enabled", "enabled must be bool")
    b_width = border_raw.get("width", 1)
    if not _is_int(b_width) or b_width < 1:
        raise SceneArtError("invalid_theme", pref + ".border.width", "width must be integer >= 1")
    if border_raw.get("tile", None) is None:
        b_tile = wall_idx
    else:
        b_tile = _resolve_ref(border_raw["tile"], aliases, count, anim_map, "invalid_theme", pref + ".border.tile")
    border = {"enabled": b_enabled, "width": int(b_width), "tile": b_tile}

    # backgrounds
    bgs_raw = raw.get("backgrounds", [])
    if not isinstance(bgs_raw, list):
        raise SceneArtError("invalid_theme", pref + ".backgrounds", "backgrounds must be array")
    bgs: List[Dict[str, Any]] = []
    seen_bg = set()
    for i, b in enumerate(bgs_raw):
        bp = "%s.backgrounds[%d]" % (pref, i)
        if not isinstance(b, dict):
            raise SceneArtError("invalid_theme", bp, "background must be object")
        _check_keys(b, BG_KEYS, strict, "invalid_theme", bp)
        bid = b.get("id", "bg_%d" % i)
        if not _is_nonempty_str(bid) or bid in seen_bg:
            raise SceneArtError("invalid_theme", bp + ".id", "invalid or duplicate background id")
        seen_bg.add(bid)
        aid = b.get("asset_id")
        if not _is_nonempty_str(aid):
            raise SceneArtError("invalid_theme", bp + ".asset_id", "asset_id required")
        if aid not in assets:
            raise SceneArtError("unknown_asset", bp + ".asset_id", "unknown asset: " + str(aid))
        fit = b.get("fit", "cover")
        if fit not in FIT_MODES:
            raise SceneArtError("invalid_theme", bp + ".fit", "fit must be stretch/cover/contain/center/repeat/repeat_x/repeat_y/nine_slice")
        rect = b.get("rect", None)
        if rect is not None:
            if not isinstance(rect, dict) or set(rect.keys()) != {"x", "y", "width", "height"}:
                raise SceneArtError("invalid_theme", bp + ".rect", "rect must be {x,y,width,height}")
            if any(not _is_num(rect[k]) for k in rect) or float(rect["width"]) <= 0 or float(rect["height"]) <= 0 or float(rect["x"]) < 0 or float(rect["y"]) < 0:
                raise SceneArtError("invalid_theme", bp + ".rect", "invalid rect")
            rect = {k: float(rect[k]) for k in ("x", "y", "width", "height")}
        opacity = b.get("opacity", 1)
        if not _is_num(opacity) or float(opacity) < 0 or float(opacity) > 1:
            raise SceneArtError("invalid_theme", bp + ".opacity", "opacity must be 0..1")
        tint = b.get("tint", None)
        if tint is not None and not (_is_json_like(tint) and isinstance(tint, (str, dict))):
            raise SceneArtError("invalid_theme", bp + ".tint", "tint must be string/object/null")
        av = b.get("always_visible", True)
        if not isinstance(av, bool):
            raise SceneArtError("invalid_theme", bp + ".always_visible", "must be bool")
        meta = b.get("meta", {})
        if not isinstance(meta, dict) or not _is_json_like(meta):
            raise SceneArtError("invalid_theme", bp + ".meta", "meta must be JSON object")
        parallax = None
        if "parallax" in b:
            pr = b["parallax"]
            if not isinstance(pr, dict):
                raise SceneArtError("invalid_theme", bp + ".parallax", "parallax must be object")
            _check_keys(pr, PARALLAX_KEYS, True, "invalid_theme", bp + ".parallax")
            parallax = {"x_factor": 0.0, "y_factor": 0.0, "scroll_x": 0.0, "scroll_y": 0.0}
            for pk in ("x_factor", "y_factor", "scroll_x", "scroll_y"):
                if pk in pr:
                    if not _is_num(pr[pk]):
                        raise SceneArtError("invalid_theme", bp + ".parallax." + pk, "must be finite number")
                    parallax[pk] = float(pr[pk])
        nine = None
        if "nine_slice" in b:
            ns = b["nine_slice"]
            if not isinstance(ns, dict) or set(ns.keys()) != NINE_KEYS:
                raise SceneArtError("invalid_theme", bp + ".nine_slice", "nine_slice must be {left,top,right,bottom}")
            for nk in ("left", "top", "right", "bottom"):
                if not _is_num(ns[nk]) or float(ns[nk]) < 0:
                    raise SceneArtError("invalid_theme", bp + ".nine_slice." + nk, "must be >= 0")
            if fit != "nine_slice":
                raise SceneArtError("invalid_theme", bp + ".nine_slice", "nine_slice requires fit=nine_slice")
            aw0 = assets[aid].get("width"); ah0 = assets[aid].get("height")
            if aw0 is None or ah0 is None:
                raise SceneArtError("invalid_theme", bp + ".nine_slice", "nine_slice requires asset width/height")
            ns = {k: float(ns[k]) for k in ("left", "top", "right", "bottom")}
            if ns["left"] + ns["right"] > aw0 - EPS or ns["top"] + ns["bottom"] > ah0 - EPS:
                raise SceneArtError("invalid_theme", bp + ".nine_slice", "margins must leave positive center")
            nine = ns
        if fit == "nine_slice" and nine is None:
            raise SceneArtError("invalid_theme", bp + ".nine_slice", "nine_slice margins required for fit=nine_slice")
        bg_obj = {"id": bid, "asset_id": aid, "fit": fit, "rect": rect,
                  "opacity": float(opacity), "tint": copy.deepcopy(tint),
                  "always_visible": av, "meta": copy.deepcopy(meta)}
        if parallax is not None:
            bg_obj["parallax"] = parallax
        if nine is not None:
            bg_obj["nine_slice"] = nine
        bgs.append(bg_obj)

    def parse_decor_list(lst: Any, scene_key: str) -> List[Dict[str, Any]]:
        if not isinstance(lst, list):
            raise SceneArtError("invalid_theme", pref + ".decorations." + scene_key, "must be array")
        out: List[Dict[str, Any]] = []
        seen = set()
        for i, d in enumerate(lst):
            dp = "%s.decorations.%s[%d]" % (pref, scene_key, i)
            if not isinstance(d, dict):
                raise SceneArtError("invalid_theme", dp, "decoration must be object")
            _check_keys(d, DECOR_KEYS, strict, "invalid_theme", dp)
            did = d.get("id")
            if not _is_nonempty_str(did) or did in seen:
                raise SceneArtError("invalid_theme", dp + ".id", "invalid or duplicate decoration id")
            seen.add(did)
            asset_id = d.get("asset_id", None)
            tileset_id = d.get("tileset_id", None)
            if (asset_id is None) == (tileset_id is None):
                raise SceneArtError("invalid_theme", dp, "exactly one of asset_id / tileset_id required")
            tile_index = d.get("tile_index", None)
            src_w = None; src_h = None
            if asset_id is not None:
                if not _is_nonempty_str(asset_id):
                    raise SceneArtError("invalid_theme", dp + ".asset_id", "asset_id invalid")
                if asset_id not in assets:
                    raise SceneArtError("unknown_asset", dp + ".asset_id", "unknown asset")
                src_w = assets[asset_id].get("width"); src_h = assets[asset_id].get("height")
                if tile_index is not None:
                    raise SceneArtError("invalid_theme", dp + ".tile_index", "tile_index only with tileset_id")
            else:
                if not _is_nonempty_str(tileset_id):
                    raise SceneArtError("invalid_theme", dp + ".tileset_id", "tileset_id invalid")
                if tileset_id not in tilesets:
                    raise SceneArtError("unknown_tileset", dp + ".tileset_id", "unknown tileset")
                ts2 = tilesets[tileset_id]
                if not _is_int(tile_index) or tile_index < 0 or tile_index >= ts2["count"]:
                    raise SceneArtError("frame_out_of_bounds", dp + ".tile_index", "decor tile_index out of range")
                src_w = ts2["tile_width"]; src_h = ts2["tile_height"]
                if ts2["asset_id"] not in assets:
                    raise SceneArtError("unknown_asset", dp + ".tileset_id", "tileset asset missing")
            if not _is_num(d.get("x")) or not _is_num(d.get("y")):
                raise SceneArtError("invalid_theme", dp + ".x/y", "x and y required finite numbers")
            w = d.get("width", None); h = d.get("height", None)
            if w is not None and (not _is_num(w) or float(w) <= 0):
                raise SceneArtError("invalid_theme", dp + ".width", "width must be > 0 or null")
            if h is not None and (not _is_num(h) or float(h) <= 0):
                raise SceneArtError("invalid_theme", dp + ".height", "height must be > 0 or null")
            if (w is None and src_w is None) or (h is None and src_h is None):
                raise SceneArtError("invalid_theme", dp + ".width/height", "target size unavailable")
            anchor = d.get("anchor", {"x": 0.5, "y": 0.5})
            if not isinstance(anchor, dict) or set(anchor.keys()) != {"x", "y"} or any(not _is_num(anchor[k]) or float(anchor[k]) < 0 or float(anchor[k]) > 1 for k in ("x", "y")):
                raise SceneArtError("invalid_theme", dp + ".anchor", "anchor must be {x,y} in 0..1")
            anchor = {"x": float(anchor["x"]), "y": float(anchor["y"])}
            fx = d.get("flip_x", False); fy = d.get("flip_y", False)
            if not isinstance(fx, bool) or not isinstance(fy, bool):
                raise SceneArtError("invalid_theme", dp + ".flip_x/y", "flip must be bool")
            opacity = d.get("opacity", 1)
            if not _is_num(opacity) or float(opacity) < 0 or float(opacity) > 1:
                raise SceneArtError("invalid_theme", dp + ".opacity", "opacity must be 0..1")
            tint = d.get("tint", None)
            if tint is not None and not (_is_json_like(tint) and isinstance(tint, (str, dict))):
                raise SceneArtError("invalid_theme", dp + ".tint", "tint invalid")
            channel = d.get("channel", "floor_decor")
            if channel not in ("floor_decor", "overlay"):
                raise SceneArtError("invalid_theme", dp + ".channel", "channel must be floor_decor or overlay")
            sort_order = d.get("sort_order", 0)
            if not _is_num(sort_order):
                raise SceneArtError("invalid_theme", dp + ".sort_order", "sort_order must be finite number")
            av = d.get("always_visible", False)
            if not isinstance(av, bool):
                raise SceneArtError("invalid_theme", dp + ".always_visible", "must be bool")
            out.append({
                "id": did, "asset_id": asset_id, "tileset_id": tileset_id,
                "tile_index": int(tile_index) if tile_index is not None else None,
                "x": float(d["x"]), "y": float(d["y"]),
                "width": None if w is None else float(w), "height": None if h is None else float(h),
                "anchor": anchor, "flip_x": fx, "flip_y": fy,
                "opacity": float(opacity), "tint": copy.deepcopy(tint),
                "channel": channel, "sort_order": float(sort_order), "always_visible": av,
            })
        return out

    dec_raw = raw.get("decorations", {})
    if not isinstance(dec_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".decorations", "decorations must be object")
    decorations: Dict[str, List[Dict[str, Any]]] = {}
    for sk, lst in dec_raw.items():
        if not _is_nonempty_str(sk):
            raise SceneArtError("invalid_theme", pref + ".decorations", "scene key must be non-empty string")
        decorations[sk] = parse_decor_list(lst, sk)

    def parse_overlay_list(lst: Any, scene_key: str) -> List[Dict[str, Any]]:
        if not isinstance(lst, list):
            raise SceneArtError("invalid_theme", pref + ".overlays." + scene_key, "must be array")
        out: List[Dict[str, Any]] = []
        seen = set()
        for i, o in enumerate(lst):
            op = "%s.overlays.%s[%d]" % (pref, scene_key, i)
            if not isinstance(o, dict):
                raise SceneArtError("invalid_theme", op, "overlay must be object")
            _check_keys(o, OVERLAY_KEYS, strict, "invalid_theme", op)
            oid = o.get("id")
            if not _is_nonempty_str(oid) or oid in seen:
                raise SceneArtError("invalid_theme", op + ".id", "invalid or duplicate overlay id")
            seen.add(oid)
            for k in ("x", "y"):
                if not _is_num(o.get(k)):
                    raise SceneArtError("invalid_theme", op + "." + k, "required finite number")
            for k in ("width", "height"):
                if not _is_num(o.get(k)) or float(o.get(k)) <= 0:
                    raise SceneArtError("invalid_theme", op + "." + k, "must be > 0")
            fill = o.get("fill", "rgba(0,0,0,0.25)")
            if fill is not None and not isinstance(fill, str):
                raise SceneArtError("invalid_theme", op + ".fill", "fill must be string or null")
            stroke = o.get("stroke", None)
            if stroke is not None and not isinstance(stroke, str):
                raise SceneArtError("invalid_theme", op + ".stroke", "stroke must be string or null")
            sw = o.get("stroke_width", 1)
            if not _is_num(sw) or float(sw) <= 0:
                raise SceneArtError("invalid_theme", op + ".stroke_width", "must be > 0")
            opacity = o.get("opacity", 1)
            if not _is_num(opacity) or float(opacity) < 0 or float(opacity) > 1:
                raise SceneArtError("invalid_theme", op + ".opacity", "must be 0..1")
            av = o.get("always_visible", True)
            if not isinstance(av, bool):
                raise SceneArtError("invalid_theme", op + ".always_visible", "must be bool")
            so = o.get("sort_order", 0)
            if not _is_num(so):
                raise SceneArtError("invalid_theme", op + ".sort_order", "must be finite number")
            out.append({"id": oid, "x": float(o["x"]), "y": float(o["y"]),
                        "width": float(o["width"]), "height": float(o["height"]),
                        "fill": fill, "stroke": stroke, "stroke_width": float(sw),
                        "opacity": float(opacity), "always_visible": av, "sort_order": float(so)})
        return out

    ov_raw = raw.get("overlays", {})
    if not isinstance(ov_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".overlays", "overlays must be object")
    overlays: Dict[str, List[Dict[str, Any]]] = {}
    for sk, lst in ov_raw.items():
        if not _is_nonempty_str(sk):
            raise SceneArtError("invalid_theme", pref + ".overlays", "scene key must be non-empty string")
        overlays[sk] = parse_overlay_list(lst, sk)

    def parse_light_list(lst: Any, scene_key: str) -> List[Dict[str, Any]]:
        if not isinstance(lst, list):
            raise SceneArtError("invalid_theme", pref + ".lighting_masks." + scene_key, "must be array")
        out: List[Dict[str, Any]] = []
        seen = set()
        for i, l in enumerate(lst):
            lp = "%s.lighting_masks.%s[%d]" % (pref, scene_key, i)
            if not isinstance(l, dict):
                raise SceneArtError("invalid_theme", lp, "lighting mask must be object")
            _check_keys(l, LIGHT_KEYS, strict, "invalid_theme", lp)
            lid = l.get("id")
            if not _is_nonempty_str(lid) or lid in seen:
                raise SceneArtError("invalid_theme", lp + ".id", "invalid or duplicate lighting id")
            seen.add(lid)
            aid3 = l.get("asset_id")
            if not _is_nonempty_str(aid3):
                raise SceneArtError("invalid_theme", lp + ".asset_id", "asset_id required")
            if aid3 not in assets:
                raise SceneArtError("unknown_asset", lp + ".asset_id", "unknown asset: " + str(aid3))
            if not _is_num(l.get("x")) or not _is_num(l.get("y")):
                raise SceneArtError("invalid_theme", lp + ".x/y", "x and y required finite numbers")
            lw = l.get("width", None); lh = l.get("height", None)
            if lw is not None and (not _is_num(lw) or float(lw) <= 0):
                raise SceneArtError("invalid_theme", lp + ".width", "width must be > 0 or null")
            if lh is not None and (not _is_num(lh) or float(lh) <= 0):
                raise SceneArtError("invalid_theme", lp + ".height", "height must be > 0 or null")
            sw3 = assets[aid3].get("width"); sh3 = assets[aid3].get("height")
            if (lw is None and sw3 is None) or (lh is None and sh3 is None):
                raise SceneArtError("invalid_theme", lp + ".width/height", "target size unavailable")
            anchor3 = l.get("anchor", {"x": 0.5, "y": 0.5})
            if not isinstance(anchor3, dict) or set(anchor3.keys()) != {"x", "y"} or any(not _is_num(anchor3[k]) or float(anchor3[k]) < 0 or float(anchor3[k]) > 1 for k in ("x", "y")):
                raise SceneArtError("invalid_theme", lp + ".anchor", "anchor must be {x,y} in 0..1")
            anchor3 = {"x": float(anchor3["x"]), "y": float(anchor3["y"])}
            lop = l.get("opacity", 1)
            if not _is_num(lop) or float(lop) < 0 or float(lop) > 1:
                raise SceneArtError("invalid_theme", lp + ".opacity", "opacity must be 0..1")
            lkind = l.get("kind", "fog")
            if lkind not in LIGHT_KINDS:
                raise SceneArtError("invalid_theme", lp + ".kind", "kind must be light/fog/darkness")
            lblend = l.get("blend", "screen" if lkind == "light" else "multiply")
            if lblend not in BLEND_MODES:
                raise SceneArtError("invalid_theme", lp + ".blend", "blend must be normal/multiply/screen/add/overlay")
            lav = l.get("always_visible", False)
            if not isinstance(lav, bool):
                raise SceneArtError("invalid_theme", lp + ".always_visible", "must be bool")
            lso = l.get("sort_order", 0)
            if not _is_num(lso):
                raise SceneArtError("invalid_theme", lp + ".sort_order", "must be finite number")
            lmeta = l.get("meta", {})
            if not isinstance(lmeta, dict) or not _is_json_like(lmeta):
                raise SceneArtError("invalid_theme", lp + ".meta", "meta must be JSON object")
            out.append({
                "id": lid, "asset_id": aid3, "x": float(l["x"]), "y": float(l["y"]),
                "width": None if lw is None else float(lw), "height": None if lh is None else float(lh),
                "anchor": anchor3, "opacity": float(lop), "kind": lkind, "blend": lblend,
                "always_visible": lav, "sort_order": float(lso), "meta": copy.deepcopy(lmeta),
            })
        return out

    light_raw = raw.get("lighting_masks", {})
    if not isinstance(light_raw, dict):
        raise SceneArtError("invalid_theme", pref + ".lighting_masks", "lighting_masks must be object")
    lighting_masks: Dict[str, List[Dict[str, Any]]] = {}
    for sk, lst in light_raw.items():
        if not _is_nonempty_str(sk):
            raise SceneArtError("invalid_theme", pref + ".lighting_masks", "scene key must be non-empty string")
        lighting_masks[sk] = parse_light_list(lst, sk)

    fb_raw = raw.get("fallback", None)
    fallback = None if fb_raw is None else _validate_fallback(fb_raw, pref + ".fallback", "invalid_theme")
    tags = raw.get("tags", [])
    if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
        raise SceneArtError("invalid_theme", pref + ".tags", "tags must be string array")
    meta = raw.get("meta", {})
    if not isinstance(meta, dict) or not _is_json_like(meta):
        raise SceneArtError("invalid_theme", pref + ".meta", "meta must be JSON object")
    return {
        "id": tid, "name": name, "tileset_id": tileset_id, "tiles": tiles,
        "tile_aliases": aliases, "tile_overrides": overrides,
        "tile_overrides_by_scene": overrides_by_scene, "auto_tile_rules": auto_rules,
        "border": border, "backgrounds": bgs, "decorations": decorations,
        "overlays": overlays, "lighting_masks": lighting_masks,
        "fallback": fallback, "tags": list(tags), "meta": copy.deepcopy(meta),
    }


def _validate_scene(raw: Any, strict: bool = True) -> Dict[str, Any]:
    if not isinstance(raw, dict):
        raise SceneArtError("invalid_scene", "scene", "scene must be object")
    _check_keys(raw, SCENE_KEYS, strict, "invalid_scene", "scene")
    sid = raw.get("id")
    if not _is_nonempty_str(sid):
        raise SceneArtError("invalid_scene", "scene.id", "id must be non-empty string")
    w = raw.get("width"); h = raw.get("height")
    if not _is_int(w) or w <= 0:
        raise SceneArtError("invalid_scene", "scene.width", "width must be positive integer")
    if not _is_int(h) or h <= 0:
        raise SceneArtError("invalid_scene", "scene.height", "height must be positive integer")
    ts = raw.get("tile_size")
    if not _is_num(ts) or float(ts) <= 0:
        raise SceneArtError("invalid_scene", "scene.tile_size", "tile_size must be > 0")
    ts = float(ts)
    exp_w = w * ts; exp_h = h * ts
    for key, exp in (("width_px", exp_w), ("height_px", exp_h)):
        v = raw.get(key, None)
        if v is not None:
            if not _is_num(v) or abs(float(v) - exp) > 1e-6:
                raise SceneArtError("invalid_scene", "scene." + key, "must equal %s" % exp)
    blocked_raw = raw.get("blocked_tiles", [])
    if not isinstance(blocked_raw, list):
        raise SceneArtError("invalid_scene", "scene.blocked_tiles", "blocked_tiles must be array")
    blocked_set = set()
    for i, b in enumerate(blocked_raw):
        if not isinstance(b, (list, tuple)) or len(b) != 2 or not _is_int(b[0]) or not _is_int(b[1]):
            raise SceneArtError("invalid_scene", "scene.blocked_tiles[%d]" % i, "must be [tx,ty] integers")
        tx, ty = int(b[0]), int(b[1])
        if tx < 0 or tx >= w or ty < 0 or ty >= h:
            raise SceneArtError("invalid_scene", "scene.blocked_tiles[%d]" % i, "out of bounds")
        blocked_set.add((tx, ty))
    tiles_raw = raw.get("tiles", None)
    tiles_flat: Optional[List[Any]] = None
    if tiles_raw is not None:
        if not isinstance(tiles_raw, list):
            raise SceneArtError("invalid_scene", "scene.tiles", "tiles must be array or null")
        if tiles_raw and isinstance(tiles_raw[0], list):
            if len(tiles_raw) != h or any(not isinstance(row, list) or len(row) != w for row in tiles_raw):
                raise SceneArtError("invalid_scene", "scene.tiles", "2D tiles must be height x width")
            tiles_flat = [copy.deepcopy(tiles_raw[ty][tx]) for ty in range(h) for tx in range(w)]
        else:
            if len(tiles_raw) != w * h:
                raise SceneArtError("invalid_scene", "scene.tiles", "flat tiles length must be width*height")
            tiles_flat = copy.deepcopy(tiles_raw)
    meta = raw.get("meta", {})
    if not isinstance(meta, dict) or not _is_json_like(meta):
        raise SceneArtError("invalid_scene", "scene.meta", "meta must be JSON object")
    return {
        "id": sid, "width": int(w), "height": int(h), "tile_size": ts,
        "width_px": float(exp_w), "height_px": float(exp_h),
        "blocked_tiles": sorted(list(blocked_set), key=lambda p: (p[1], p[0])),
        "blocked_set": blocked_set, "tiles": tiles_flat, "meta": copy.deepcopy(meta),
    }


class SceneArtSystem:
    def __init__(self, config: Optional[Dict[str, Any]] = None):
        cfg = copy.deepcopy(DEFAULT_CONFIG)
        if config is not None:
            if not isinstance(config, dict):
                raise SceneArtError("invalid_config", "config", "config must be object")
            _check_keys(config, set(DEFAULT_CONFIG.keys()), True, "invalid_config", "config")
            if "schema" in config and config["schema"] != CONFIG_SCHEMA:
                raise SceneArtError("invalid_config", "config.schema", "schema must be " + CONFIG_SCHEMA)
            for k in ("max_packs", "max_assets", "max_tilesets", "max_themes"):
                if k in config:
                    if not _is_int(config[k]) or config[k] < 1:
                        raise SceneArtError("invalid_config", "config." + k, "must be positive integer")
                    cfg[k] = int(config[k])
            if "max_events" in config:
                if not _is_int(config["max_events"]) or config["max_events"] < 1:
                    raise SceneArtError("invalid_config", "config.max_events", "must be integer >= 1")
                cfg["max_events"] = int(config["max_events"])
            if "strict_unknown_fields" in config:
                if not isinstance(config["strict_unknown_fields"], bool):
                    raise SceneArtError("invalid_config", "config.strict_unknown_fields", "must be bool")
                cfg["strict_unknown_fields"] = config["strict_unknown_fields"]
            if "default_fallback" in config and config["default_fallback"] is not None:
                fb = _validate_fallback(config["default_fallback"], "config.default_fallback", "invalid_config")
                cfg["default_fallback"] = fb
        self.config = cfg
        self.fallback_base = _norm_fallback(DEFAULT_FALLBACK, cfg.get("default_fallback"))
        self.packs: Dict[str, Dict[str, Any]] = {}
        self.assets: Dict[str, Dict[str, Any]] = {}
        self.tilesets: Dict[str, Dict[str, Any]] = {}
        self.themes: Dict[str, Dict[str, Any]] = {}
        self.theme_pack: Dict[str, str] = {}
        self.theme_sets: Dict[str, Dict[str, Any]] = {}
        self.binding: Dict[str, Dict[str, str]] = {}
        self.events: List[Dict[str, Any]] = []
        self.revision = 0
        self.events_total = 0
        self.dropped_events = 0
        self.animation_time = 0.0
        self.last_build: Optional[Dict[str, Any]] = None

    # -------- events / revision --------
    def _emit(self, etype: str, payload: Dict[str, Any]) -> None:
        ev = {"type": etype, "revision": self.revision, "payload": copy.deepcopy(payload)}
        self.events.append(ev)
        self.events_total += 1
        if len(self.events) > self.config["max_events"]:
            self.events.pop(0)
            self.dropped_events += 1

    def _bump(self) -> None:
        self.revision += 1

    # -------- registry --------
    def register_pack(self, pack: Any) -> Dict[str, Any]:
        try:
            strict = self.config["strict_unknown_fields"]
            if not isinstance(pack, dict):
                raise SceneArtError("invalid_pack", "pack", "pack must be object")
            _check_keys(pack, PACK_KEYS, strict, "invalid_pack", "pack")
            if "schema" in pack and pack["schema"] != PACK_SCHEMA:
                raise SceneArtError("invalid_pack", "pack.schema", "schema must be " + PACK_SCHEMA)
            pid = pack.get("id")
            if not _is_nonempty_str(pid):
                raise SceneArtError("invalid_pack", "pack.id", "id must be non-empty string")
            if pid in self.packs:
                raise SceneArtError("duplicate_pack", "pack.id", "pack exists: " + pid)
            name = pack.get("name", "")
            version = pack.get("version", "1.0.0")
            license_ = pack.get("license", "")
            if not isinstance(name, str) or not isinstance(version, str) or not isinstance(license_, str):
                raise SceneArtError("invalid_pack", "pack", "name/version/license must be strings")
            meta = pack.get("meta", {})
            if not isinstance(meta, dict) or not _is_json_like(meta):
                raise SceneArtError("invalid_pack", "pack.meta", "meta must be JSON object")
            tags = pack.get("tags", [])
            if not isinstance(tags, list) or any(not isinstance(t, str) for t in tags):
                raise SceneArtError("invalid_pack", "pack.tags", "tags must be string array")
            for k in ("assets", "tilesets", "themes", "theme_sets"):
                if not isinstance(pack.get(k, []), list):
                    raise SceneArtError("invalid_pack", "pack." + k, "must be array")
            assets_raw = pack.get("assets", [])
            tilesets_raw = pack.get("tilesets", [])
            themes_raw = pack.get("themes", [])
            theme_sets_raw = pack.get("theme_sets", [])

            # validate assets
            tmp_assets: Dict[str, Dict[str, Any]] = {}
            for i, a in enumerate(assets_raw):
                na = _validate_asset(a, strict)
                if na["id"] in tmp_assets or na["id"] in self.assets:
                    raise SceneArtError("duplicate_asset", "assets[%d].id" % i, "duplicate asset: " + na["id"])
                tmp_assets[na["id"]] = na
            # validate tilesets with temp pack assets + global assets
            lookup_assets = dict(self.assets); lookup_assets.update(tmp_assets)
            tmp_tilesets: Dict[str, Dict[str, Any]] = {}
            for i, t in enumerate(tilesets_raw):
                nt = _validate_tileset(t, lookup_assets, strict)
                if nt["id"] in tmp_tilesets or nt["id"] in self.tilesets:
                    raise SceneArtError("duplicate_tileset", "tilesets[%d].id" % i, "duplicate tileset: " + nt["id"])
                tmp_tilesets[nt["id"]] = nt
            lookup_tilesets = dict(self.tilesets); lookup_tilesets.update(tmp_tilesets)
            tmp_themes: Dict[str, Dict[str, Any]] = {}
            for i, th in enumerate(themes_raw):
                nth = _validate_theme(th, lookup_assets, lookup_tilesets, strict)
                if nth["id"] in tmp_themes or nth["id"] in self.themes:
                    raise SceneArtError("duplicate_theme", "themes[%d].id" % i, "duplicate theme: " + nth["id"])
                tmp_themes[nth["id"]] = nth
            tmp_theme_sets: Dict[str, Dict[str, Any]] = {}
            for i, st in enumerate(theme_sets_raw):
                sp = "theme_sets[%d]" % i
                if not isinstance(st, dict):
                    raise SceneArtError("invalid_theme_set", sp, "theme_set must be object")
                _check_keys(st, THEME_SET_KEYS, strict, "invalid_theme_set", sp)
                sid2 = st.get("id")
                if not _is_nonempty_str(sid2):
                    raise SceneArtError("invalid_theme_set", sp + ".id", "id must be non-empty string")
                if sid2 in tmp_theme_sets or sid2 in self.theme_sets:
                    raise SceneArtError("duplicate_theme_set", sp + ".id", "duplicate theme_set: " + sid2)
                sname = st.get("name", "")
                if not isinstance(sname, str):
                    raise SceneArtError("invalid_theme_set", sp + ".name", "name must be string")
                sthemes = st.get("themes")
                if not isinstance(sthemes, dict) or len(sthemes) == 0:
                    raise SceneArtError("invalid_theme_set", sp + ".themes", "themes must be non-empty object")
                norm_themes: Dict[str, str] = {}
                for key_, theme_id_ in sthemes.items():
                    if not _is_nonempty_str(key_):
                        raise SceneArtError("invalid_theme_set", sp + ".themes", "key must be non-empty string")
                    if not _is_nonempty_str(theme_id_):
                        raise SceneArtError("invalid_theme_set", sp + ".themes." + key_, "theme id must be non-empty string")
                    if theme_id_ not in tmp_themes:
                        if theme_id_ in self.themes:
                            raise SceneArtError("theme_not_in_pack", sp + ".themes." + key_, "theme not in this pack")
                        raise SceneArtError("unknown_theme", sp + ".themes." + key_, "unknown theme: " + theme_id_)
                    norm_themes[key_] = theme_id_
                default_key = st.get("default", list(norm_themes.keys())[0])
                if not _is_nonempty_str(default_key) or default_key not in norm_themes:
                    raise SceneArtError("invalid_theme_set", sp + ".default", "default must be a key in themes")
                tmp_theme_sets[sid2] = {"id": sid2, "name": sname, "themes": norm_themes, "default": default_key}
            # limits
            if len(self.packs) + 1 > self.config["max_packs"]:
                raise SceneArtError("registry_limit_reached", "max_packs", "packs limit reached")
            if len(self.assets) + len(tmp_assets) > self.config["max_assets"]:
                raise SceneArtError("registry_limit_reached", "max_assets", "assets limit reached")
            if len(self.tilesets) + len(tmp_tilesets) > self.config["max_tilesets"]:
                raise SceneArtError("registry_limit_reached", "max_tilesets", "tilesets limit reached")
            if len(self.themes) + len(tmp_themes) > self.config["max_themes"]:
                raise SceneArtError("registry_limit_reached", "max_themes", "themes limit reached")
            # commit atomically
            stored = {
                "schema": PACK_SCHEMA, "id": pid, "name": name, "version": version,
                "license": license_, "assets": [copy.deepcopy(tmp_assets[a["id"]]) for a in assets_raw],
                "tilesets": [copy.deepcopy(tmp_tilesets[t["id"]]) for t in tilesets_raw],
                "themes": [copy.deepcopy(tmp_themes[th["id"]]) for th in themes_raw],
                "theme_sets": [copy.deepcopy(tmp_theme_sets[s["id"]]) for s in theme_sets_raw],
                "meta": copy.deepcopy(meta), "tags": list(tags),
            }
            self.packs[pid] = stored
            self.assets.update(copy.deepcopy(tmp_assets))
            self.tilesets.update(copy.deepcopy(tmp_tilesets))
            self.themes.update(copy.deepcopy(tmp_themes))
            for th_id in tmp_themes:
                self.theme_pack[th_id] = pid
            for sid2, sdict in tmp_theme_sets.items():
                sd = copy.deepcopy(sdict)
                sd["pack_id"] = pid
                self.theme_sets[sid2] = sd
            self._bump()
            self._emit("pack_registered", {
                "pack_id": pid, "name": name,
                "asset_count": len(tmp_assets), "tileset_count": len(tmp_tilesets), "theme_count": len(tmp_themes),
            })
            return _r6({"pack_id": pid, "name": name, "version": version, "license": license_,
                        "asset_count": len(tmp_assets), "tileset_count": len(tmp_tilesets),
                        "theme_count": len(tmp_themes), "revision": self.revision})
        except SceneArtError as e:
            return e.to_dict()

    def unregister_pack(self, pack_id: Any) -> Dict[str, Any]:
        try:
            if not _is_nonempty_str(pack_id) or pack_id not in self.packs:
                raise SceneArtError("unknown_pack", "pack_id", "unknown pack: " + str(pack_id))
            for b in self.binding.values():
                if b["pack_id"] == pack_id:
                    raise SceneArtError("pack_in_use", "pack_id", "pack in use by " + b["scene_id"])
            p = self.packs[pack_id]
            removed_assets = 0; removed_tilesets = 0; removed_themes = 0
            for a in p["assets"]:
                if self.assets.pop(a["id"], None) is not None:
                    removed_assets += 1
            for t in p["tilesets"]:
                if self.tilesets.pop(t["id"], None) is not None:
                    removed_tilesets += 1
            for th in p["themes"]:
                if self.themes.pop(th["id"], None) is not None:
                    removed_themes += 1
                self.theme_pack.pop(th["id"], None)
            for st in p.get("theme_sets", []):
                self.theme_sets.pop(st["id"], None)
            del self.packs[pack_id]
            self._bump()
            self._emit("pack_unregistered", {"pack_id": pack_id})
            return {"pack_id": pack_id, "removed_assets": removed_assets,
                    "removed_tilesets": removed_tilesets, "removed_themes": removed_themes,
                    "revision": self.revision}
        except SceneArtError as e:
            return e.to_dict()

    def get_pack(self, pack_id: Any) -> Optional[Dict[str, Any]]:
        p = self.packs.get(pack_id)
        return None if p is None else _r6(copy.deepcopy(p))

    def list_packs(self) -> List[Dict[str, Any]]:
        return [_r6(copy.deepcopy(self.packs[k])) for k in self.packs]

    def get_asset(self, asset_id: Any) -> Optional[Dict[str, Any]]:
        a = self.assets.get(asset_id)
        return None if a is None else _r6(copy.deepcopy(a))

    def list_assets(self) -> List[Dict[str, Any]]:
        return [_r6(copy.deepcopy(self.assets[k])) for k in self.assets]

    def get_tileset(self, tileset_id: Any) -> Optional[Dict[str, Any]]:
        t = self.tilesets.get(tileset_id)
        return None if t is None else _r6(copy.deepcopy(t))

    def list_tilesets(self) -> List[Dict[str, Any]]:
        return [_r6(copy.deepcopy(self.tilesets[k])) for k in self.tilesets]

    def get_theme(self, theme_id: Any) -> Optional[Dict[str, Any]]:
        t = self.themes.get(theme_id)
        if t is None:
            return None
        out = copy.deepcopy(t)
        out["tile_overrides"] = {o["key"]: (None if o["skip"] else o["index"]) for o in out["tile_overrides"]}
        out["tile_overrides_by_scene"] = {
            sk: {o["key"]: (None if o["skip"] else o["index"]) for o in lst}
            for sk, lst in out["tile_overrides_by_scene"].items()
        }
        return _r6(out)

    def list_themes(self) -> List[Dict[str, Any]]:
        return [self.get_theme(k) for k in self.themes]

    # -------- P1 theme sets / preload / animation time --------
    def get_theme_set(self, set_id: Any) -> Optional[Dict[str, Any]]:
        s = self.theme_sets.get(set_id)
        if s is None:
            return None
        out = copy.deepcopy(s)
        out.pop("pack_id", None)
        return _r6(out)

    def list_theme_sets(self, pack_id: Any = None) -> List[Dict[str, Any]]:
        out = []
        for k, s in self.theme_sets.items():
            if pack_id is not None and s["pack_id"] != pack_id:
                continue
            d = copy.deepcopy(s)
            d.pop("pack_id", None)
            out.append(_r6(d))
        return out

    def resolve_theme_set(self, set_id: Any, key: Any = None) -> Dict[str, Any]:
        try:
            if not _is_nonempty_str(set_id) or set_id not in self.theme_sets:
                raise SceneArtError("unknown_theme_set", "set_id", "unknown theme_set: " + str(set_id))
            st = self.theme_sets[set_id]
            if key is None:
                key = st["default"]
            if not _is_nonempty_str(key) or key not in st["themes"]:
                raise SceneArtError("unknown_theme_key", "key", "unknown theme key: " + str(key))
            return {"ok": True, "set_id": set_id, "key": key, "theme_id": st["themes"][key], "pack_id": st["pack_id"]}
        except SceneArtError as e:
            return e.to_dict()

    def apply_theme_set(self, scene_id: Any, set_id: Any, key: Any = None) -> Dict[str, Any]:
        try:
            if not _is_nonempty_str(scene_id) or scene_id not in self.binding:
                raise SceneArtError("unknown_scene_binding", "scene_id", "scene not bound")
            res = self.resolve_theme_set(set_id, key)
            if "error" in res:
                return res
            b = self.binding[scene_id]
            if res["pack_id"] != b["pack_id"]:
                raise SceneArtError("theme_not_in_pack", "set_id", "theme_set belongs to another pack")
            if res["theme_id"] == b["theme_id"]:
                return {"ok": True, "changed": False, "scene_id": scene_id, "pack_id": b["pack_id"],
                        "theme_id": b["theme_id"], "set_id": set_id, "key": res["key"]}
            rb = self.rebind_scene(scene_id, {"pack_id": res["pack_id"], "theme_id": res["theme_id"]})
            if "error" in rb:
                return rb
            return {"ok": True, "changed": True, "scene_id": scene_id, "pack_id": res["pack_id"],
                    "theme_id": res["theme_id"], "set_id": set_id, "key": res["key"], "rebound": True}
        except SceneArtError as e:
            return e.to_dict()

    def preload_plan(self, pack_id: Any = None) -> Dict[str, Any]:
        if pack_id is not None:
            if not _is_nonempty_str(pack_id) or pack_id not in self.packs:
                return _err("unknown_pack", "pack_id", "unknown pack: " + str(pack_id))
            ids = [a["id"] for a in self.packs[pack_id]["assets"]]
        else:
            ids = list(self.assets.keys())
        out = []
        seen = set()
        for aid in ids:
            if aid in seen or aid not in self.assets:
                continue
            seen.add(aid)
            a = self.assets[aid]
            out.append({"asset_id": a["id"], "src": a["src"], "width": a["width"], "height": a["height"], "tags": list(a["tags"])})
        return _r6({"schema": PRELOAD_SCHEMA, "pack_id": pack_id, "asset_count": len(out), "assets": out})

    def tick(self, dt: Any) -> Dict[str, Any]:
        try:
            if not _is_num(dt) or float(dt) < 0:
                raise SceneArtError("invalid_dt", "dt", "dt must be finite number >= 0")
            dtf = float(dt)
            if dtf > 0:
                self.animation_time = _r6(self.animation_time + dtf)
                self._bump()
            return {"ok": True, "animation_time": _r6(self.animation_time), "revision": self.revision}
        except SceneArtError as e:
            return e.to_dict()

    def _tile_rect_raw(self, tileset_id: Any, index: Any) -> Dict[str, float]:
        if not _is_nonempty_str(tileset_id) or tileset_id not in self.tilesets:
            raise SceneArtError("unknown_tileset", "tileset_id", "unknown tileset: " + str(tileset_id))
        if not _is_int(index) or index < 0 or index >= self.tilesets[tileset_id]["count"]:
            raise SceneArtError("tile_out_of_range", "index", "tile index out of range")
        ts = self.tilesets[tileset_id]
        cell = ts["start"] + int(index)
        col = cell % ts["columns"]
        row = cell // ts["columns"]
        x = ts["margin"] + col * (ts["tile_width"] + ts["spacing"])
        y = ts["margin"] + row * (ts["tile_height"] + ts["spacing"])
        return {"x": x, "y": y, "width": ts["tile_width"], "height": ts["tile_height"]}

    def tile_rect(self, tileset_id: Any, index: Any) -> Dict[str, Any]:
        try:
            return _r6(self._tile_rect_raw(tileset_id, index))
        except SceneArtError as e:
            return e.to_dict()

    # -------- bindings --------
    def _validate_bind_args(self, opts: Any, include_scene: bool = True) -> Dict[str, str]:
        allowed = {"scene_id", "pack_id", "theme_id"} if include_scene else {"pack_id", "theme_id"}
        if not isinstance(opts, dict) or (self.config["strict_unknown_fields"] and any(k not in allowed for k in opts)):
            raise SceneArtError("invalid_scene_binding", "options", "invalid binding options")
        out = {}
        keys = ("scene_id", "pack_id", "theme_id") if include_scene else ("pack_id", "theme_id")
        for k in keys:
            v = opts.get(k)
            if not _is_nonempty_str(v):
                raise SceneArtError("invalid_scene_binding", k, "must be non-empty string")
            out[k] = v
        return out

    def bind_scene(self, options: Any) -> Dict[str, Any]:
        try:
            o = self._validate_bind_args(options, True)
            if o["pack_id"] not in self.packs:
                raise SceneArtError("unknown_pack", "pack_id", "unknown pack")
            if o["theme_id"] not in self.themes:
                raise SceneArtError("unknown_theme", "theme_id", "unknown theme")
            if self.theme_pack.get(o["theme_id"]) != o["pack_id"]:
                raise SceneArtError("theme_not_in_pack", "theme_id", "theme not in pack")
            if o["scene_id"] in self.binding:
                raise SceneArtError("scene_already_bound", "scene_id", "scene already bound")
            b = {"scene_id": o["scene_id"], "pack_id": o["pack_id"], "theme_id": o["theme_id"]}
            self.binding[b["scene_id"]] = b
            self._bump()
            self._emit("scene_bound", {"scene_id": b["scene_id"], "pack_id": b["pack_id"], "theme_id": b["theme_id"], "rebound": False})
            return dict(b)
        except SceneArtError as e:
            return e.to_dict()

    def rebind_scene(self, scene_id: Any, options: Any) -> Dict[str, Any]:
        try:
            if not _is_nonempty_str(scene_id):
                raise SceneArtError("invalid_scene_binding", "scene_id", "scene_id must be non-empty string")
            o = self._validate_bind_args(options, False)
            if scene_id not in self.binding:
                raise SceneArtError("unknown_scene_binding", "scene_id", "scene not bound")
            if o["pack_id"] not in self.packs:
                raise SceneArtError("unknown_pack", "pack_id", "unknown pack")
            if o["theme_id"] not in self.themes:
                raise SceneArtError("unknown_theme", "theme_id", "unknown theme")
            if self.theme_pack.get(o["theme_id"]) != o["pack_id"]:
                raise SceneArtError("theme_not_in_pack", "theme_id", "theme not in pack")
            b = {"scene_id": scene_id, "pack_id": o["pack_id"], "theme_id": o["theme_id"]}
            self.binding[scene_id] = b
            self._bump()
            self._emit("scene_bound", {"scene_id": scene_id, "pack_id": b["pack_id"], "theme_id": b["theme_id"], "rebound": True})
            return {"scene_id": scene_id, "pack_id": b["pack_id"], "theme_id": b["theme_id"], "rebound": True}
        except SceneArtError as e:
            return e.to_dict()

    def unbind_scene(self, scene_id: Any) -> Dict[str, Any]:
        try:
            if not _is_nonempty_str(scene_id) or scene_id not in self.binding:
                raise SceneArtError("unknown_scene_binding", "scene_id", "scene not bound")
            b = self.binding.pop(scene_id)
            self._bump()
            self._emit("scene_unbound", {"scene_id": scene_id, "pack_id": b["pack_id"], "theme_id": b["theme_id"]})
            return {"scene_id": scene_id, "pack_id": b["pack_id"], "theme_id": b["theme_id"], "unbound": True}
        except SceneArtError as e:
            return e.to_dict()

    def get_scene_binding(self, scene_id: Any) -> Optional[Dict[str, str]]:
        b = self.binding.get(scene_id)
        return None if b is None else dict(b)

    def list_scene_bindings(self) -> List[Dict[str, str]]:
        return [dict(self.binding[k]) for k in self.binding]

    # -------- build --------
    def _pick_style(self, theme: Optional[Dict[str, Any]]) -> Dict[str, Any]:
        base = self.fallback_base
        if theme and theme.get("fallback"):
            return _norm_fallback(base, theme["fallback"])
        return base

    def _fallback_background_item(self, scene: Dict[str, Any], style: Dict[str, Any], reason: str) -> Dict[str, Any]:
        return {
            "id": "bg:fallback", "channel": "background", "asset_id": None, "source_rect": None,
            "dest_rect": _rect(0.0, 0.0, scene["width_px"], scene["height_px"]), "clip_rect": None,
            "opacity": 1.0, "tint": None, "flip_x": False, "flip_y": False, "tile": None,
            "fallback": {"type": "rect", "fill": style["background_fill"], "stroke": None, "stroke_width": 0.0,
                         "width": scene["width_px"], "height": scene["height_px"]},
            "fallback_reason": reason, "always_visible": True, "sort_order": 0.0,
        }

    def _fallback_cell_item(self, scene: Dict[str, Any], tx: int, ty: int, kind: str,
                            style: Dict[str, Any], reason: str) -> Dict[str, Any]:
        ts = scene["tile_size"]
        if kind == "obstacle":
            fb = {"type": "rect", "fill": style["wall_fill"], "stroke": style["wall_stroke"],
                  "stroke_width": style["stroke_width"], "width": ts, "height": ts}
            return {
                "id": "wall:%d,%d" % (tx, ty), "channel": "obstacle", "asset_id": None, "source_rect": None,
                "dest_rect": _rect(tx * ts, ty * ts, ts, ts), "clip_rect": None, "opacity": 1.0,
                "tint": None, "flip_x": False, "flip_y": False, "tile": None, "fallback": fb,
                "fallback_reason": reason, "always_visible": False, "sort_order": 0.0,
            }
        fill = style["floor_even"] if (tx + ty) % 2 == 0 else style["floor_odd"]
        fb = {"type": "rect", "fill": fill, "stroke": None, "stroke_width": 0.0, "width": ts, "height": ts}
        return {
            "id": "floor:%d,%d" % (tx, ty), "channel": "floor", "asset_id": None, "source_rect": None,
            "dest_rect": _rect(tx * ts, ty * ts, ts, ts), "clip_rect": None, "opacity": 1.0,
            "tint": None, "flip_x": False, "flip_y": False, "tile": None, "fallback": fb,
            "fallback_reason": reason, "always_visible": False, "sort_order": 0.0,
        }

    def _fallback_grid(self, scene: Dict[str, Any], style: Dict[str, Any], reason: str) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        floor_items: List[Dict[str, Any]] = []
        obstacle_items: List[Dict[str, Any]] = []
        blocked = scene["blocked_set"]
        for ty in range(scene["height"]):
            for tx in range(scene["width"]):
                floor_items.append(self._fallback_cell_item(scene, tx, ty, "floor", style, reason))
                if (tx, ty) in blocked:
                    obstacle_items.append(self._fallback_cell_item(scene, tx, ty, "obstacle", style, reason))
        return floor_items, obstacle_items

    def _resolve_cell_ref(self, raw: Any, aliases: Dict[str, Any], ts: Dict[str, Any],
                          anim_map: Dict[str, Dict[str, Any]]) -> Any:
        if raw is None:
            return None
        val: Any = None
        if _is_int(raw):
            val = int(raw)
        elif isinstance(raw, str):
            s = raw.strip()
            if s == "" or s in ("empty", "-1") or s.isdigit():
                return None
            if s in aliases:
                val = aliases[s]
            elif s.startswith("@") and s[1:] in anim_map:
                return s
            else:
                return None
        else:
            return None
        if isinstance(val, str):
            if val.startswith("@") and val[1:] in anim_map:
                return val
            return None
        if _is_int(val) and 0 <= val < ts["count"]:
            return int(val)
        return None

    def _resolve_anim_time(self, resolved: Any, anim_map: Dict[str, Dict[str, Any]],
                           time_used: float) -> Tuple[int, Optional[Dict[str, Any]]]:
        if isinstance(resolved, str):
            anim = anim_map[resolved[1:]]
            frames = anim["frames"]
            step = int(math.floor(max(0.0, time_used) / anim["frame_duration"] + 1e-9))
            if anim["loop"]:
                fi = (anim["start"] + step) % len(frames)
            else:
                fi = min(anim["start"] + step, len(frames) - 1)
            return int(frames[fi]), {"animation_id": anim["id"], "animation_frame": fi}
        return int(resolved), None

    def _compute_background_items(self, scene: Dict[str, Any], bg: Dict[str, Any], asset: Optional[Dict[str, Any]],
                                  style: Dict[str, Any], idx: int, time_used: float,
                                  po: Dict[str, float]) -> List[Dict[str, Any]]:
        full = _rect(0.0, 0.0, scene["width_px"], scene["height_px"])
        rect = bg["rect"] if bg["rect"] is not None else full
        if rect["x"] < -EPS or rect["y"] < -EPS or rect["x"] + rect["width"] > scene["width_px"] + 1e-6 or rect["y"] + rect["height"] > scene["height_px"] + 1e-6:
            raise SceneArtError("invalid_theme", "backgrounds." + bg["id"] + ".rect", "background rect outside scene")
        parallax = bg.get("parallax")
        offset_x = 0.0
        offset_y = 0.0
        if parallax is not None:
            offset_x = -(po["x"] * parallax["x_factor"] + time_used * parallax["scroll_x"])
            offset_y = -(po["y"] * parallax["y_factor"] + time_used * parallax["scroll_y"])

        def make_base():
            return {
                "id": "bg:" + bg["id"], "channel": "background", "asset_id": None, "source_rect": None,
                "dest_rect": copy.deepcopy(rect), "clip_rect": None, "opacity": bg["opacity"],
                "tint": copy.deepcopy(bg["tint"]), "flip_x": False, "flip_y": False, "tile": None,
                "fallback": None, "fallback_reason": None, "always_visible": bg["always_visible"], "sort_order": float(idx),
            }

        if asset is None:
            base = make_base()
            base["fallback"] = {"type": "rect", "fill": style["background_fill"], "stroke": None,
                                "stroke_width": 0.0, "width": rect["width"], "height": rect["height"]}
            base["fallback_reason"] = "missing_asset"
            return [base]
        aw = asset.get("width"); ah = asset.get("height")
        fit = bg["fit"]
        if aw is None or ah is None:
            # unknown asset dimensions: same safe fallback as P0 stretch
            base = make_base()
            base["asset_id"] = asset["id"]
            base["source_rect"] = None
            dest = copy.deepcopy(rect)
            if parallax is not None:
                dest = _rect(rect["x"] + offset_x, rect["y"] + offset_y, rect["width"], rect["height"])
                base["clip_rect"] = copy.deepcopy(rect)
            base["dest_rect"] = dest
            return [base]

        # nine_slice: 3x3 pieces
        if fit == "nine_slice":
            ns = bg["nine_slice"]
            rw = rect["width"]; rh = rect["height"]
            if ns["left"] + ns["right"] > rw + 1e-6 or ns["top"] + ns["bottom"] > rh + 1e-6:
                raise SceneArtError("invalid_theme", "backgrounds." + bg["id"] + ".nine_slice", "nine_slice margins exceed background rect")
            xs = [rect["x"], rect["x"] + ns["left"], rect["x"] + rw - ns["right"], rect["x"] + rw]
            ys = [rect["y"], rect["y"] + ns["top"], rect["y"] + rh - ns["bottom"], rect["y"] + rh]
            sws = [ns["left"], aw - ns["left"] - ns["right"], ns["right"]]
            shs = [ns["top"], ah - ns["top"] - ns["bottom"], ns["bottom"]]
            src_x = [0.0, ns["left"], aw - ns["right"]]
            src_y = [0.0, ns["top"], ah - ns["bottom"]]
            items9: List[Dict[str, Any]] = []
            seq9 = 0
            for ry in range(3):
                for rx in range(3):
                    it9 = make_base()
                    it9["id"] = "bg:%s#%d" % (bg["id"], seq9)
                    it9["asset_id"] = asset["id"]
                    it9["source_rect"] = _rect(src_x[rx], src_y[ry], sws[rx], shs[ry])
                    it9["dest_rect"] = _rect(xs[rx] + offset_x, ys[ry] + offset_y, xs[rx + 1] - xs[rx], ys[ry + 1] - ys[ry])
                    it9["clip_rect"] = copy.deepcopy(rect)
                    it9["sort_order"] = float(idx) + seq9 * 0.001
                    items9.append(it9)
                    seq9 += 1
            return items9

        # repeat modes
        if fit in ("repeat", "repeat_x", "repeat_y"):
            rw = rect["width"]; rh = rect["height"]
            items_r: List[Dict[str, Any]] = []
            seqr = 0

            def add_tile(x: float, y: float, dw: float, dh: float) -> None:
                nonlocal seqr
                if x + dw <= rect["x"] + EPS or x >= rect["x"] + rw - EPS or y + dh <= rect["y"] + EPS or y >= rect["y"] + rh - EPS:
                    return
                itr = make_base()
                itr["id"] = "bg:%s#%d" % (bg["id"], seqr)
                itr["asset_id"] = asset["id"]
                itr["source_rect"] = _rect(0.0, 0.0, aw, ah)
                itr["dest_rect"] = _rect(x, y, dw, dh)
                itr["clip_rect"] = copy.deepcopy(rect)
                itr["sort_order"] = float(idx) + seqr * 0.001
                items_r.append(itr)
                seqr += 1

            if fit == "repeat":
                step_x = aw; step_y = ah
                x0 = rect["x"] + _pos_mod(offset_x, step_x) - step_x
                y0 = rect["y"] + _pos_mod(offset_y, step_y) - step_y
                yy = y0
                while yy < rect["y"] + rh - EPS:
                    xx = x0
                    while xx < rect["x"] + rw - EPS:
                        add_tile(xx, yy, aw, ah)
                        xx += step_x
                    yy += step_y
            elif fit == "repeat_x":
                dh = rh
                dw = aw * (rh / ah)
                step_x = dw
                x0 = rect["x"] + _pos_mod(offset_x, step_x) - step_x
                xx = x0
                while xx < rect["x"] + rw - EPS:
                    add_tile(xx, rect["y"] + offset_y, dw, dh)
                    xx += step_x
            else:  # repeat_y
                dw = rw
                dh = ah * (rw / aw)
                step_y = dh
                y0 = rect["y"] + _pos_mod(offset_y, step_y) - step_y
                yy = y0
                while yy < rect["y"] + rh - EPS:
                    add_tile(rect["x"] + offset_x, yy, dw, dh)
                    yy += step_y
            return items_r

        # stretch / cover / contain / center
        base = make_base()
        base["asset_id"] = asset["id"]
        base["source_rect"] = _rect(0.0, 0.0, aw, ah)
        rw = rect["width"]; rh = rect["height"]
        if fit == "stretch":
            dest = copy.deepcopy(rect); clip = None
        elif fit == "cover":
            scale = max(rw / aw, rh / ah)
            dw = aw * scale; dh = ah * scale
            dest = _rect(rect["x"] + (rw - dw) / 2.0, rect["y"] + (rh - dh) / 2.0, dw, dh)
            clip = copy.deepcopy(rect)
        elif fit == "contain":
            scale = min(rw / aw, rh / ah)
            dw = aw * scale; dh = ah * scale
            dest = _rect(rect["x"] + (rw - dw) / 2.0, rect["y"] + (rh - dh) / 2.0, dw, dh)
            clip = None
        else:  # center
            dest = _rect(rect["x"] + (rw - aw) / 2.0, rect["y"] + (rh - ah) / 2.0, aw, ah)
            clip = copy.deepcopy(rect)
        if parallax is not None:
            dest = _rect(dest["x"] + offset_x, dest["y"] + offset_y, dest["width"], dest["height"])
            clip = copy.deepcopy(rect)
        base["dest_rect"] = dest
        base["clip_rect"] = clip
        return [base]

    def build_draw_list(self, scene_raw: Any, options: Any = None) -> Dict[str, Any]:
        try:
            strict = self.config["strict_unknown_fields"]
            scene = _validate_scene(scene_raw, strict)
            if options is None:
                options = {}
            if not isinstance(options, dict):
                raise SceneArtError("invalid_option", "options", "options must be object")
            if strict:
                for k in options:
                    if k not in ("visible_rect", "time", "parallax_offset"):
                        raise SceneArtError("invalid_option", "options." + str(k), "unknown option")
            vis = options.get("visible_rect", None)
            if vis is not None:
                if not isinstance(vis, dict) or set(vis.keys()) != {"x", "y", "width", "height"}:
                    raise SceneArtError("invalid_option", "options.visible_rect", "visible_rect must be {x,y,width,height}")
                if any(not _is_num(vis[k]) for k in vis) or float(vis["width"]) <= 0 or float(vis["height"]) <= 0:
                    raise SceneArtError("invalid_option", "options.visible_rect", "invalid visible_rect")
                vis = {k: float(vis[k]) for k in ("x", "y", "width", "height")}
            time_used = self.animation_time
            if "time" in options and options["time"] is not None:
                tv = options["time"]
                if not _is_num(tv) or float(tv) < 0:
                    raise SceneArtError("invalid_option", "options.time", "time must be finite number >= 0")
                time_used = float(tv)
            po = {"x": 0.0, "y": 0.0}
            if "parallax_offset" in options and options["parallax_offset"] is not None:
                pv = options["parallax_offset"]
                if not isinstance(pv, dict) or set(pv.keys()) != {"x", "y"} or any(not _is_num(pv[k]) for k in ("x", "y")):
                    raise SceneArtError("invalid_option", "options.parallax_offset", "parallax_offset must be {x,y} finite numbers")
                po = {"x": float(pv["x"]), "y": float(pv["y"])}
            binding = self.binding.get(scene["id"])
            items: List[Dict[str, Any]] = []
            reasons: List[str] = []
            auto_count = 0
            anim_count = 0

            if binding is None:
                style = self.fallback_base
                bg_item = self._fallback_background_item(scene, style, "placeholder_binding")
                floors, obstacles = self._fallback_grid(scene, style, "placeholder_binding")
                items = [bg_item] + floors + obstacles
                reasons = ["placeholder_binding"]
                pack_id = None; theme_id = None
            else:
                pack_id = binding["pack_id"]; theme_id = binding["theme_id"]
                pack = self.packs.get(pack_id)
                theme = self.themes.get(theme_id)
                if pack is None:
                    style = self.fallback_base
                    fl, ob = self._fallback_grid(scene, style, "missing_pack")
                    items = [self._fallback_background_item(scene, style, "missing_pack")] + fl + ob
                    reasons = ["missing_pack"]
                elif theme is None:
                    style = self.fallback_base
                    fl, ob = self._fallback_grid(scene, style, "missing_theme")
                    items = [self._fallback_background_item(scene, style, "missing_theme")] + fl + ob
                    reasons = ["missing_theme"]
                else:
                    style = self._pick_style(theme)
                    if theme["border"]["enabled"] and theme["border"]["width"] > min(scene["width"], scene["height"]) / 2.0:
                        raise SceneArtError("invalid_scene", "scene", "border.width exceeds half of scene")
                    ts = self.tilesets.get(theme["tileset_id"])
                    ts_asset = None if ts is None else self.assets.get(ts["asset_id"])
                    anim_map = {} if ts is None else {a["id"]: a for a in ts.get("animations", [])}
                    backgrounds: List[Dict[str, Any]] = []
                    for i, bg in enumerate(theme["backgrounds"]):
                        b_items = self._compute_background_items(scene, bg, self.assets.get(bg["asset_id"]), style, i, time_used, po)
                        for b_item in b_items:
                            if b_item["fallback_reason"]:
                                reasons.append(b_item["fallback_reason"])
                            backgrounds.append(b_item)
                    floor_items: List[Dict[str, Any]] = []
                    obstacle_items: List[Dict[str, Any]] = []
                    floor_decor: List[Dict[str, Any]] = []
                    overlay_items: List[Dict[str, Any]] = []
                    lighting_items: List[Dict[str, Any]] = []
                    grid_reason = None
                    if ts is None:
                        grid_reason = "missing_tileset"
                    elif ts_asset is None:
                        grid_reason = "missing_asset"
                    if grid_reason:
                        fl, ob = self._fallback_grid(scene, style, grid_reason)
                        floor_items.extend(fl); obstacle_items.extend(ob)
                        reasons.append(grid_reason)
                    else:
                        aliases = theme["tile_aliases"]
                        wall_idx = theme["tiles"]["wall"]
                        border = theme["border"]
                        overrides = {o["key"]: o for o in theme["tile_overrides"]}
                        for o in theme["tile_overrides_by_scene"].get("*", []):
                            overrides[o["key"]] = o
                        for o in theme["tile_overrides_by_scene"].get(scene["id"], []):
                            overrides[o["key"]] = o
                        auto_rules = theme["auto_tile_rules"]
                        blocked = scene["blocked_set"]
                        tiles_flat = scene["tiles"]
                        sw = scene["width"]; sh = scene["height"]
                        cells: List[Optional[Dict[str, Any]]] = []
                        base_kinds: List[List[Optional[str]]] = [[None] * sw for _ in range(sh)]
                        for ty in range(sh):
                            for tx in range(sw):
                                explicit = tiles_flat is not None
                                raw: Any = None
                                source_kind = None
                                auto_eligible = False
                                if explicit:
                                    raw = tiles_flat[ty * sw + tx]
                                    if raw is None or raw in ("empty", "-1"):
                                        cells.append(None); continue
                                else:
                                    key = "%d,%d" % (tx, ty)
                                    if key in overrides:
                                        ov = overrides[key]
                                        if ov["skip"]:
                                            cells.append(None); continue
                                        raw = ov["index"]
                                    else:
                                        in_border = border["enabled"] and (tx < border["width"] or ty < border["width"] or tx >= sw - border["width"] or ty >= sh - border["width"])
                                        if in_border:
                                            raw = border["tile"]; source_kind = "obstacle"
                                        elif (tx, ty) in blocked:
                                            raw = theme["tiles"]["wall"]; source_kind = "obstacle"
                                        else:
                                            raw = theme["tiles"]["floor"]; source_kind = "floor"
                                        auto_eligible = True
                                resolved = self._resolve_cell_ref(raw, aliases, ts, anim_map)
                                valid = resolved is not None
                                if source_kind == "obstacle" or (tx, ty) in blocked or (valid and _is_int(resolved) and int(resolved) == wall_idx):
                                    kind = "obstacle"
                                else:
                                    kind = "floor"
                                base_kinds[ty][tx] = kind
                                cells.append({"tx": tx, "ty": ty, "raw": raw, "source_kind": source_kind,
                                              "auto_eligible": auto_eligible, "kind": kind,
                                              "resolved": resolved, "valid": valid})
                        if auto_rules:
                            for cell in cells:
                                if cell is None or not cell["auto_eligible"]:
                                    continue
                                target = "wall" if cell["kind"] == "obstacle" else "floor"
                                rule = None
                                for rr in auto_rules:
                                    if rr["target"] == target:
                                        rule = rr; break
                                if rule is None:
                                    continue
                                mask = 0
                                for dx, dy, bit in ((0, -1, 1), (1, 0, 2), (0, 1, 4), (-1, 0, 8)):
                                    nx = cell["tx"] + dx; ny = cell["ty"] + dy
                                    if nx < 0 or nx >= sw or ny < 0 or ny >= sh:
                                        match = rule["out_of_bounds_matches"]
                                    else:
                                        nk = base_kinds[ny][nx]
                                        if nk is None:
                                            match = False
                                        else:
                                            match = (nk == "obstacle") if target == "wall" else (nk == "floor")
                                    if match:
                                        mask |= bit
                                ref = rule["tiles"].get(str(mask), rule["default"])
                                if ref is None:
                                    ref = cell["raw"]
                                cell["raw"] = ref
                                cell["resolved"] = self._resolve_cell_ref(ref, aliases, ts, anim_map)
                                cell["valid"] = cell["resolved"] is not None
                                if cell["valid"]:
                                    auto_count += 1
                        for cell in cells:
                            if cell is None:
                                continue
                            tx = cell["tx"]; ty = cell["ty"]; kind = cell["kind"]
                            resolved = cell["resolved"]
                            if cell["valid"] and resolved is not None:
                                idx, anim_meta = self._resolve_anim_time(resolved, anim_map, time_used)
                                if anim_meta is not None:
                                    anim_count += 1
                                ts_tile = self._tile_rect_raw(ts["id"], idx)
                                ts_size = scene["tile_size"]
                                tile_info: Dict[str, Any] = {"tx": tx, "ty": ty, "index": idx}
                                if anim_meta is not None:
                                    tile_info.update(anim_meta)
                                item = {
                                    "id": ("wall:%d,%d" if kind == "obstacle" else "floor:%d,%d") % (tx, ty),
                                    "channel": "obstacle" if kind == "obstacle" else "floor",
                                    "asset_id": ts["asset_id"], "source_rect": ts_tile,
                                    "dest_rect": _rect(tx * ts_size, ty * ts_size, ts_size, ts_size),
                                    "clip_rect": None, "opacity": 1.0, "tint": None,
                                    "flip_x": False, "flip_y": False,
                                    "tile": tile_info,
                                    "fallback": None, "fallback_reason": None,
                                    "always_visible": False, "sort_order": 0.0,
                                }
                                if kind == "obstacle":
                                    obstacle_items.append(item)
                                else:
                                    floor_items.append(item)
                            else:
                                reason = "tile_out_of_range"
                                item = self._fallback_cell_item(scene, tx, ty, kind, style, reason)
                                reasons.append(reason)
                                if kind == "obstacle":
                                    obstacle_items.append(item)
                                else:
                                    floor_items.append(item)
                    # decorations
                    dec_list = theme["decorations"].get(scene["id"], theme["decorations"].get("*", []))
                    for d_i, d in enumerate(dec_list):
                        w = d["width"]; h = d["height"]
                        src_rect = None; asset_id = None; fallback_reason = None; fallback = None
                        if d["asset_id"] is not None:
                            asset = self.assets.get(d["asset_id"])
                            if asset is None:
                                fallback_reason = "missing_asset"
                            else:
                                asset_id = asset["id"]
                                sw2, sh2 = asset.get("width"), asset.get("height")
                                w = w if w is not None else sw2
                                h = h if h is not None else sh2
                                src_rect = _rect(0.0, 0.0, sw2, sh2) if sw2 is not None and sh2 is not None else None
                                if src_rect is None and d["width"] is None:
                                    fallback_reason = "missing_asset"
                        else:
                            tsd = self.tilesets.get(d["tileset_id"])
                            if tsd is None:
                                fallback_reason = "missing_tileset"
                            else:
                                a2 = self.assets.get(tsd["asset_id"])
                                if a2 is None:
                                    fallback_reason = "missing_asset"
                                else:
                                    asset_id = tsd["asset_id"]
                                    src_rect = self._tile_rect_raw(tsd["id"], d["tile_index"])
                                    w = w if w is not None else tsd["tile_width"]
                                    h = h if h is not None else tsd["tile_height"]
                        if fallback_reason:
                            fw = w if w is not None else 32.0
                            fh = h if h is not None else 32.0
                            dest = _rect(d["x"] - fw * d["anchor"]["x"], d["y"] - fh * d["anchor"]["y"], fw, fh)
                            fallback = {"type": "rect", "fill": style["wall_fill"], "stroke": style["wall_stroke"],
                                        "stroke_width": style["stroke_width"], "width": fw, "height": fh}
                            asset_id = None; src_rect = None
                            reasons.append(fallback_reason)
                        else:
                            dest = _rect(d["x"] - w * d["anchor"]["x"], d["y"] - h * d["anchor"]["y"], w, h)
                        item = {
                            "id": "decor:" + d["id"], "channel": d["channel"], "asset_id": asset_id,
                            "source_rect": src_rect, "dest_rect": dest, "clip_rect": None,
                            "opacity": d["opacity"], "tint": copy.deepcopy(d["tint"]),
                            "flip_x": d["flip_x"], "flip_y": d["flip_y"], "tile": None,
                            "fallback": fallback, "fallback_reason": fallback_reason,
                            "always_visible": d["always_visible"], "sort_order": d["sort_order"],
                            "_seq": d_i,
                        }
                        if d["channel"] == "floor_decor":
                            floor_decor.append(item)
                        else:
                            overlay_items.append(item)
                    # overlays
                    ov_list = theme["overlays"].get(scene["id"], theme["overlays"].get("*", []))
                    for o_i, o in enumerate(ov_list):
                        overlay_items.append({
                            "id": "overlay:" + o["id"], "channel": "overlay", "asset_id": None,
                            "source_rect": None,
                            "dest_rect": _rect(o["x"], o["y"], o["width"], o["height"]),
                            "clip_rect": None, "opacity": o["opacity"], "tint": None,
                            "flip_x": False, "flip_y": False, "tile": None,
                            "fallback": {"type": "rect", "fill": o["fill"], "stroke": o["stroke"],
                                         "stroke_width": o["stroke_width"], "width": o["width"], "height": o["height"]},
                            "fallback_reason": None, "always_visible": o["always_visible"],
                            "sort_order": o["sort_order"], "_seq": len(dec_list) + o_i,
                        })
                    # lighting masks (P1)
                    light_list = theme["lighting_masks"].get(scene["id"], theme["lighting_masks"].get("*", []))
                    for l_i, l in enumerate(light_list):
                        lw = l["width"]; lh = l["height"]
                        l_asset = self.assets.get(l["asset_id"])
                        l_asset_id = None; l_src_rect = None; l_fb_reason = None; l_fb = None
                        if l_asset is None:
                            l_fb_reason = "missing_asset"
                            reasons.append(l_fb_reason)
                            fw = lw if lw is not None else 32.0
                            fh = lh if lh is not None else 32.0
                            l_dest = _rect(l["x"] - fw * l["anchor"]["x"], l["y"] - fh * l["anchor"]["y"], fw, fh)
                            l_fb = {"type": "rect", "fill": "rgba(0,0,0,0.35)", "stroke": None,
                                    "stroke_width": 0.0, "width": fw, "height": fh}
                        else:
                            l_asset_id = l_asset["id"]
                            lsw, lsh = l_asset.get("width"), l_asset.get("height")
                            lw = lw if lw is not None else lsw
                            lh = lh if lh is not None else lsh
                            l_src_rect = _rect(0.0, 0.0, lsw, lsh) if lsw is not None and lsh is not None else None
                            l_dest = _rect(l["x"] - lw * l["anchor"]["x"], l["y"] - lh * l["anchor"]["y"], lw, lh)
                        lighting_items.append({
                            "id": "light:" + l["id"], "channel": "lighting", "asset_id": l_asset_id,
                            "source_rect": l_src_rect, "dest_rect": l_dest, "clip_rect": None,
                            "opacity": l["opacity"], "tint": None, "flip_x": False, "flip_y": False,
                            "tile": None, "fallback": l_fb, "fallback_reason": l_fb_reason,
                            "always_visible": l["always_visible"], "sort_order": l["sort_order"],
                            "mask": {"kind": l["kind"], "blend": l["blend"]}, "_seq": l_i,
                        })
                    floor_decor.sort(key=lambda x: (x["sort_order"], x["_seq"]))
                    overlay_items.sort(key=lambda x: (x["sort_order"], x["_seq"]))
                    lighting_items.sort(key=lambda x: (x["sort_order"], x["_seq"]))
                    for it in floor_decor + overlay_items + lighting_items:
                        it.pop("_seq", None)
                    items = backgrounds + floor_items + floor_decor + obstacle_items + overlay_items + lighting_items

            # fallback reason priority
            fb_reason = None
            for rr in FALLBACK_REASON_ORDER:
                if rr in reasons:
                    fb_reason = rr; break
            # visible filtering
            culled = 0
            if vis is not None:
                kept = []
                for it in items:
                    if it["always_visible"] or self._intersects(it["dest_rect"], vis):
                        kept.append(it)
                    else:
                        culled += 1
                items = kept
            summary = {
                "total_items": len(items),
                "background_items": sum(1 for i in items if i["channel"] == "background"),
                "floor_items": sum(1 for i in items if i["channel"] == "floor"),
                "floor_decor_items": sum(1 for i in items if i["channel"] == "floor_decor"),
                "obstacle_items": sum(1 for i in items if i["channel"] == "obstacle"),
                "overlay_items": sum(1 for i in items if i["channel"] == "overlay"),
                "lighting_items": sum(1 for i in items if i["channel"] == "lighting"),
                "auto_tiled_items": auto_count,
                "animated_items": anim_count,
                "time": float(time_used),
                "fallback_items": sum(1 for i in items if i["fallback_reason"] is not None),
                "culled_items": culled,
                "visible_rect": copy.deepcopy(vis),
            }
            view = {
                "schema": VIEW_SCHEMA, "schema_version": 1, "module_id": MODULE_ID,
                "version": VERSION, "revision": self.revision, "scene_id": scene["id"],
                "pack_id": pack_id, "theme_id": theme_id,
                "tile_size": scene["tile_size"], "width_px": scene["width_px"], "height_px": scene["height_px"],
                "time": float(time_used), "parallax_offset": copy.deepcopy(po),
                "fallback_reason": fb_reason, "items": items, "summary": summary,
            }
            view = _r6(view)
            self.last_build = copy.deepcopy(summary)
            if fb_reason is not None:
                fb_count = sum(1 for i in items if i["fallback_reason"] is not None)
                self._emit("fallback_used", {"scene_id": scene["id"], "fallback_reason": fb_reason,
                                             "fallback_items": fb_count})
            return view
        except SceneArtError as e:
            return e.to_dict()

    @staticmethod
    def _intersects(a: Dict[str, float], b: Dict[str, float]) -> bool:
        return (a["x"] <= b["x"] + b["width"] + EPS and a["x"] + a["width"] >= b["x"] - EPS and
                a["y"] <= b["y"] + b["height"] + EPS and a["y"] + a["height"] >= b["y"] - EPS)

    # -------- summary / events / reset --------
    def get_summary(self) -> Dict[str, Any]:
        return _r6({
            "schema": "gameplug.scene_art_summary/1.0", "module_id": MODULE_ID, "version": VERSION,
            "revision": self.revision, "pack_count": len(self.packs), "asset_count": len(self.assets),
            "tileset_count": len(self.tilesets), "theme_count": len(self.themes),
            "theme_set_count": len(self.theme_sets), "animation_time": self.animation_time,
            "binding_count": len(self.binding), "events_total": self.events_total,
            "pending_events": len(self.events), "dropped_events": self.dropped_events,
            "last_build": copy.deepcopy(self.last_build),
        })

    def drain_events(self) -> List[Dict[str, Any]]:
        out = copy.deepcopy(self.events)
        self.events = []
        return out

    def reset_runtime(self) -> None:
        self.binding = {}
        self.events = []
        self.events_total = 0
        self.dropped_events = 0
        self.animation_time = 0.0
        self.last_build = None
        self.revision = 0

    def reset(self) -> None:
        self.packs = {}
        self.assets = {}
        self.tilesets = {}
        self.themes = {}
        self.theme_pack = {}
        self.theme_sets = {}
        self.reset_runtime()

def create_scene_art(config: Optional[Dict[str, Any]] = None) -> SceneArtSystem:
    return SceneArtSystem(config)


# ---------------------------------------------------------------- demo / presets
def demo_pack() -> Dict[str, Any]:
    return {
        "schema": PACK_SCHEMA,
        "id": "dungeon_stone_cc0",
        "name": "三间地牢·石砖 CC0 素材包",
        "version": "1.0.0",
        "license": "CC0 1.0",
        "tags": ["地牢", "像素", "CC0"],
        "assets": [
            {"id": "tileset_stone", "src": "assets/0-tileset.png", "width": 320, "height": 192, "tags": ["tileset", "cc0"]},
            {"id": "bg_dungeon", "src": "assets/1.png", "width": 640, "height": 480, "tags": ["background", "cc0"]},
            {"id": "prop_crate", "src": "assets/prop_1.png", "width": 30, "height": 29, "tags": ["prop", "cc0"]},
            {"id": "prop_bottle", "src": "assets/prop_10.png", "width": 14, "height": 13, "tags": ["prop", "cc0"]},
        ],
        "tilesets": [
            {"id": "tileset_stone_16", "asset_id": "tileset_stone", "tile_width": 16, "tile_height": 16, "columns": 20, "rows": 12, "start": 0, "count": 240, "margin": 0, "spacing": 0}
        ],
        "themes": [
            {
                "id": "dungeon_stone", "name": "地牢石砖", "tileset_id": "tileset_stone_16",
                "tiles": {"floor": 43, "wall": 10},
                "tile_aliases": {"floor_base": 43, "wall_base": 10},
                "tile_overrides": {},
                "border": {"enabled": False, "width": 1, "tile": 10},
                "backgrounds": [{"id": "main", "asset_id": "bg_dungeon", "fit": "cover", "always_visible": True}],
                "decorations": {
                    "room_storage": [
                        {"id": "crate_near_chest", "asset_id": "prop_crate", "x": 248, "y": 88, "width": 30, "height": 29, "channel": "floor_decor", "sort_order": 10},
                        {"id": "bottle_b", "asset_id": "prop_bottle", "x": 300, "y": 200, "channel": "floor_decor", "sort_order": 20},
                    ],
                    "*": []
                },
                "overlays": {
                    "room_elite": [
                        {"id": "elite_tint", "x": 0, "y": 0, "width": 512, "height": 320, "fill": "rgba(120,20,30,0.18)", "always_visible": True}
                    ]
                },
                "fallback": {
                    "background_fill": "#0a1222", "floor_even": "#101b2f", "floor_odd": "#0e182a",
                    "wall_fill": "#1b2942", "wall_stroke": "#3e577b", "stroke_width": 1
                }
            }
        ]
    }


def demo_scene(scene_id: str = "room_entry") -> Dict[str, Any]:
    blocked = [[4, 1], [4, 2], [7, 3], [10, 5], [11, 5], [2, 7]]
    if scene_id == "room_storage":
        blocked = [[1, 1], [2, 1], [7, 5], [8, 5], [12, 6], [13, 6]]
    elif scene_id == "room_elite":
        blocked = [[5, 2], [6, 2], [9, 2], [10, 2], [7, 7], [8, 7]]
    return {"id": scene_id, "width": 16, "height": 10, "tile_size": 32, "blocked_tiles": blocked}


def demo_run() -> Dict[str, Any]:
    sys_ = create_scene_art()
    reg = sys_.register_pack(demo_pack())
    b1 = sys_.bind_scene({"scene_id": "room_entry", "pack_id": "dungeon_stone_cc0", "theme_id": "dungeon_stone"})
    b2 = sys_.bind_scene({"scene_id": "room_elite", "pack_id": "dungeon_stone_cc0", "theme_id": "dungeon_stone"})
    entry = sys_.build_draw_list(demo_scene("room_entry"))
    elite = sys_.build_draw_list(demo_scene("room_elite"), {"visible_rect": {"x": 0, "y": 0, "width": 256, "height": 160}})
    unbound = sys_.build_draw_list({"id": "room_unbound", "width": 4, "height": 3, "tile_size": 32, "blocked_tiles": [[1, 1]]})
    tr = [sys_.tile_rect("tileset_stone_16", i) for i in (0, 43, 44, 239)]
    events = sys_.drain_events()
    return _r6({
        "register": reg, "bind_entry": b1, "bind_elite": b2,
        "tile_rects": tr,
        "entry_summary": entry["summary"], "entry_fallback": entry["fallback_reason"],
        "entry_ids_head": [x["id"] for x in entry["items"][:4]],
        "entry_bg": entry["items"][0],
        "entry_wall_sample": next(x for x in entry["items"] if x["id"] == "wall:4,1"),
        "elite_summary": elite["summary"], "elite_overlay": [x for x in elite["items"] if x["channel"] == "overlay"],
        "unbound_summary": unbound["summary"], "unbound_fallback": unbound["fallback_reason"],
        "unbound_first": unbound["items"][0], "unbound_wall": next(x for x in unbound["items"] if x["id"] == "wall:1,1"),
        "events": events,
        "summary": sys_.get_summary(),
    })


def demo_p1_pack() -> Dict[str, Any]:
    p = copy.deepcopy(demo_pack())
    p["id"] = "dungeon_stone_cc0_p1"
    p["name"] = "三间地牢·石砖 CC0 素材包（P1 能力）"
    p["version"] = "1.1.0"
    p["tilesets"][0]["animations"] = [
        {"id": "water_flow", "frames": [43, 44, 45, 46], "frame_duration": 0.25, "loop": True, "start": 0}
    ]
    day = {
        "id": "dungeon_stone_p1", "name": "地牢石砖 · P1 动态白昼", "tileset_id": "tileset_stone_16",
        "tiles": {"floor": 43, "wall": 161},
        "tile_aliases": {"floor": 43, "wall": 161, "water": "@water_flow", "corner": 160},
        "tile_overrides": {},
        "tile_overrides_by_scene": {
            "room_p1": {"4,4": "water", "5,4": "water"},
            "*": {"1,5": "corner"}
        },
        "auto_tile_rules": [{
            "id": "wall_wang16", "kind": "wang16", "target": "wall", "out_of_bounds_matches": False,
            "tiles": {"0": 160, "1": 163, "2": 164, "3": 160, "4": 163, "5": 161, "6": 164, "7": 161,
                      "8": 163, "9": 160, "10": 161, "11": 160, "12": 163, "13": 161, "14": 161, "15": 161}
        }],
        "border": {"enabled": False, "width": 1, "tile": 161},
        "backgrounds": [
            {"id": "main", "asset_id": "bg_dungeon", "fit": "cover", "always_visible": True,
             "parallax": {"x_factor": 0.5, "y_factor": 0.5, "scroll_x": 4.0, "scroll_y": 0.0}},
            {"id": "strip", "asset_id": "prop_crate", "fit": "repeat_x", "rect": {"x": 0, "y": 0, "width": 512, "height": 32}, "opacity": 0.8}
        ],
        "decorations": {"room_p1": [
            {"id": "p1_crate", "asset_id": "prop_crate", "x": 248, "y": 88, "width": 30, "height": 29, "channel": "floor_decor", "sort_order": 10}
        ], "*": []},
        "overlays": {},
        "lighting_masks": {},
        "fallback": {"background_fill": "#0a1222", "floor_even": "#132139", "floor_odd": "#0f1a2f",
                     "wall_fill": "#223554", "wall_stroke": "#5a7da8", "stroke_width": 1}
    }
    night = copy.deepcopy(day)
    night["id"] = "dungeon_stone_p1_night"
    night["name"] = "地牢石砖 · P1 动态夜晚"
    night["backgrounds"][0]["tint"] = "rgba(10,18,40,0.55)"
    night["lighting_masks"] = {
        "room_p1": [{"id": "night_fog", "asset_id": "bg_dungeon", "x": 0, "y": 0, "width": 512, "height": 320,
                      "opacity": 0.35, "kind": "fog", "blend": "multiply", "always_visible": True, "sort_order": 5}]
    }
    p["themes"] = [day, night]
    p["theme_sets"] = [{"id": "dungeon_daynight", "name": "地牢昼夜组",
                        "themes": {"day": "dungeon_stone_p1", "night": "dungeon_stone_p1_night"}, "default": "day"}]
    return p


def demo_p1_scene() -> Dict[str, Any]:
    return {"id": "room_p1", "width": 16, "height": 10, "tile_size": 32,
            "blocked_tiles": [[2, 2], [3, 2], [3, 3], [10, 6], [11, 6], [11, 7], [12, 7]]}


def demo_p1_run() -> Dict[str, Any]:
    s = create_scene_art()
    reg = s.register_pack(demo_p1_pack())
    b1 = s.bind_scene({"scene_id": "room_p1", "pack_id": "dungeon_stone_cc0_p1", "theme_id": "dungeon_stone_p1"})
    t0 = s.tick(0.5)
    v0 = s.build_draw_list(demo_p1_scene(), {"time": 0.0})
    v1 = s.build_draw_list(demo_p1_scene(), {"time": 0.75, "parallax_offset": {"x": 32, "y": 16}})
    rs = s.resolve_theme_set("dungeon_daynight", "night")
    ap = s.apply_theme_set("room_p1", "dungeon_daynight", "night")
    v2 = s.build_draw_list(demo_p1_scene(), {"time": 0.75})
    preload = s.preload_plan("dungeon_stone_cc0_p1")
    ev = s.drain_events()
    return _r6({
        "register": reg, "bind": b1, "tick": t0,
        "v0_summary": v0["summary"], "v0_auto_wall": next(x for x in v0["items"] if x["id"] == "wall:2,2"),
        "v1_summary": v1["summary"], "v1_water": next(x for x in v1["items"] if x["id"] == "floor:4,4"),
        "v1_bg": v1["items"][0],
        "resolve_night": rs, "apply_night": ap, "v2_summary": v2["summary"],
        "v2_light": next(x for x in v2["items"] if x["channel"] == "lighting"),
        "theme_sets": s.list_theme_sets(), "preload": preload, "events": ev, "summary": s.get_summary(),
    })


def main() -> int:
    ap = argparse.ArgumentParser(description="GM019 scene-art core (Python)")
    ap.add_argument("--demo", action="store_true", help="print deterministic demo JSON")
    ap.add_argument("--demo-p1", action="store_true", help="print deterministic P1 demo JSON")
    args = ap.parse_args()
    if args.demo:
        print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True))
    if args.demo_p1:
        print(json.dumps(demo_p1_run(), ensure_ascii=False, sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())