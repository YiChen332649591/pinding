/* GM019 场景美术表现（场景素材包绑定与图块、背景、装饰通用模板）JS 核心 v0.2.0
 * UMD：window.GM019（浏览器） / module.exports（Node）。纯数据内核，不访问 DOM/图片/网络/时钟。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GM019 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:scene-art";
  var MODULE_CODE = "GM019";
  var MODULE_NAME = "场景美术表现（场景素材包绑定与图块、背景、装饰通用模板）";
  var VERSION = "0.2.0";
  var PROVIDES = ["scene.art", "scene.art.view"];
  var REQUIRES = [];
  var CONFIG_SCHEMA = "gameplug.scene_art_config/1.0";
  var PACK_SCHEMA = "gameplug.scene_asset_pack/1.0";
  var VIEW_SCHEMA = "gameplug.scene_art_view/1.0";
  var PRELOAD_SCHEMA = "gameplug.scene_art_preload/1.0";
  var EPS = 1e-9;
  var FIT_MODES = ["stretch", "cover", "contain", "center", "repeat", "repeat_x", "repeat_y", "nine_slice"];
  var BLEND_MODES = ["normal", "multiply", "screen", "add", "overlay"];
  var LIGHT_KINDS = ["light", "fog", "darkness"];
  var FALLBACK_REASON_ORDER = ["placeholder_binding", "missing_pack", "missing_theme", "missing_tileset", "missing_asset", "tile_out_of_range"];
  var EVENT_TYPES = ["pack_registered", "pack_unregistered", "scene_bound", "scene_unbound", "fallback_used"];
  var FAIL_REASONS = ["invalid_config", "invalid_pack", "duplicate_pack", "unknown_pack", "pack_in_use", "invalid_asset", "duplicate_asset", "unknown_asset", "invalid_tileset", "duplicate_tileset", "unknown_tileset", "frame_out_of_bounds", "invalid_theme", "duplicate_theme", "unknown_theme", "theme_not_in_pack", "invalid_scene_binding", "scene_already_bound", "unknown_scene_binding", "invalid_scene", "invalid_option", "tile_out_of_range", "registry_limit_reached", "invalid_dt", "invalid_theme_set", "duplicate_theme_set", "unknown_theme_set", "unknown_theme_key"];
  var DEFAULT_FALLBACK = {
    background_fill: "#0a1222", floor_even: "#101b2f", floor_odd: "#0e182a",
    grid_line: null, wall_fill: "#1b2942", wall_stroke: "#3e577b", stroke_width: 1
  };
  var DEFAULT_CONFIG = {
    schema: CONFIG_SCHEMA, max_packs: 32, max_assets: 1024, max_tilesets: 256, max_themes: 256,
    max_events: 256, strict_unknown_fields: true, default_fallback: null
  };
  var FALLBACK_KEYS = Object.keys(DEFAULT_FALLBACK);
  var PACK_KEYS = ["schema", "id", "name", "version", "license", "assets", "tilesets", "themes", "theme_sets", "meta", "tags"];
  var ASSET_KEYS = ["id", "src", "width", "height", "kind", "tags", "meta"];
  var TILESET_KEYS = ["id", "asset_id", "tile_width", "tile_height", "columns", "rows", "start", "count", "margin", "spacing", "order", "animations", "meta"];
  var ANIMATION_KEYS = ["id", "frames", "frame_duration", "loop", "start", "meta"];
  var THEME_KEYS = ["id", "name", "tileset_id", "tiles", "tile_aliases", "tile_overrides", "tile_overrides_by_scene", "auto_tile_rules", "border", "backgrounds", "decorations", "overlays", "lighting_masks", "fallback", "tags", "meta"];
  var BG_KEYS = ["id", "asset_id", "fit", "rect", "opacity", "tint", "always_visible", "parallax", "nine_slice", "meta"];
  var PARALLAX_KEYS = ["x_factor", "y_factor", "scroll_x", "scroll_y"];
  var NINE_KEYS = ["left", "top", "right", "bottom"];
  var AUTO_RULE_KEYS = ["id", "kind", "target", "tiles", "default", "out_of_bounds_matches"];
  var THEME_SET_KEYS = ["id", "name", "themes", "default"];
  var DECOR_KEYS = ["id", "asset_id", "tileset_id", "tile_index", "x", "y", "width", "height", "anchor", "flip_x", "flip_y", "opacity", "tint", "channel", "sort_order", "always_visible"];
  var OVERLAY_KEYS = ["id", "x", "y", "width", "height", "fill", "stroke", "stroke_width", "opacity", "always_visible", "sort_order"];
  var LIGHT_KEYS = ["id", "asset_id", "x", "y", "width", "height", "anchor", "opacity", "blend", "kind", "always_visible", "sort_order", "meta"];
  var SCENE_KEYS = ["id", "width", "height", "tile_size", "width_px", "height_px", "blocked_tiles", "tiles", "meta"];

  function SceneArtError(code, field, message) {
    this.name = "SceneArtError";
    this.code = code;
    this.field = field || "";
    this.message = message || code || "";
    if (Error.captureStackTrace) Error.captureStackTrace(this, SceneArtError);
  }
  SceneArtError.prototype = Object.create(Error.prototype);
  SceneArtError.prototype.constructor = SceneArtError;
  SceneArtError.prototype.toDict = function () { return errObj(this.code, this.field, this.message); };

  function errObj(code, field, message) {
    return { ok: false, error: code, field: field || "", message: message || code || "" };
  }
  function throwErr(code, field, message) { throw new SceneArtError(code, field, message); }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function isNonemptyStr(v) { return typeof v === "string" && v.trim().length > 0; }
  function isPlainObj(v) { return typeof v === "object" && v !== null && !Array.isArray(v); }
  function isJsonLike(v, depth) {
    depth = depth || 0;
    if (depth > 64) return false;
    if (v === null || typeof v === "string" || typeof v === "boolean") return true;
    if (typeof v === "number") return isFinite(v);
    if (Array.isArray(v)) return v.every(function (x) { return isJsonLike(x, depth + 1); });
    if (isPlainObj(v)) return Object.keys(v).every(function (k) { return isJsonLike(v[k], depth + 1); });
    return false;
  }
  function clone(v) { return v === undefined ? null : JSON.parse(JSON.stringify(v)); }
  function r6(v) {
    if (typeof v === "number") {
      if (!isFinite(v)) return v;
      var r = Math.round(v * 1e6) / 1e6;
      return r === 0 ? 0 : r;
    }
    if (Array.isArray(v)) return v.map(r6);
    if (isPlainObj(v)) { var o = {}; Object.keys(v).forEach(function (k) { o[k] = r6(v[k]); }); return o; }
    return v;
  }
  function rect(x, y, w, h) { return { x: x, y: y, width: w, height: h }; }
  function posMod(a, m) { return ((a % m) + m) % m; }
  function hasOwn(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function checkKeys(obj, allowed, strict, code, field) {
    if (!strict) return;
    var unknown = Object.keys(obj).filter(function (k) { return allowed.indexOf(k) < 0; }).sort();
    if (unknown.length) throwErr(code, field + "." + unknown[0], "unknown field: " + unknown[0]);
  }
  function validateFallback(raw, field, code) {
    if (!isPlainObj(raw)) throwErr(code, field, "fallback must be object or null");
    checkKeys(raw, FALLBACK_KEYS, true, code, field);
    var out = {};
    ["background_fill", "floor_even", "floor_odd", "grid_line", "wall_fill", "wall_stroke"].forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(raw, k)) {
        var v = raw[k];
        if (k === "grid_line") {
          if (v !== null && typeof v !== "string") throwErr(code, field + "." + k, "must be string or null");
        } else if (typeof v !== "string" || !v) throwErr(code, field + "." + k, "must be non-empty string");
        out[k] = v;
      }
    });
    if (Object.prototype.hasOwnProperty.call(raw, "stroke_width")) {
      var v = raw.stroke_width;
      if (!isNum(v) || v <= 0) throwErr(code, field + ".stroke_width", "must be > 0");
      out.stroke_width = v;
    }
    return out;
  }
  function normFallback(base, over) {
    var out = clone(base);
    if (over) Object.keys(over).forEach(function (k) { out[k] = clone(over[k]); });
    return out;
  }
  function validateAsset(raw, strict) {
    if (!isPlainObj(raw)) throwErr("invalid_asset", "assets", "asset must be object");
    checkKeys(raw, ASSET_KEYS, strict, "invalid_asset", "assets");
    var aid = raw.id;
    if (!isNonemptyStr(aid)) throwErr("invalid_asset", "assets.id", "id must be non-empty string");
    var src = raw.src;
    if (!isNonemptyStr(src)) throwErr("invalid_asset", "assets." + aid + ".src", "src must be non-empty string");
    var w = Object.prototype.hasOwnProperty.call(raw, "width") ? raw.width : null;
    var h = Object.prototype.hasOwnProperty.call(raw, "height") ? raw.height : null;
    if (w !== null && (!isNum(w) || w <= 0)) throwErr("invalid_asset", "assets." + aid + ".width", "width must be > 0 or null");
    if (h !== null && (!isNum(h) || h <= 0)) throwErr("invalid_asset", "assets." + aid + ".height", "height must be > 0 or null");
    var kind = Object.prototype.hasOwnProperty.call(raw, "kind") ? raw.kind : "image";
    if (kind !== "image") throwErr("invalid_asset", "assets." + aid + ".kind", "kind must be image");
    var tags = Object.prototype.hasOwnProperty.call(raw, "tags") ? raw.tags : [];
    if (!Array.isArray(tags) || tags.some(function (t) { return typeof t !== "string"; })) throwErr("invalid_asset", "assets." + aid + ".tags", "tags must be string array");
    var meta = Object.prototype.hasOwnProperty.call(raw, "meta") ? raw.meta : {};
    if (!isPlainObj(meta) || !isJsonLike(meta)) throwErr("invalid_asset", "assets." + aid + ".meta", "meta must be JSON object");
    return { id: aid, src: src, width: w === null ? null : w, height: h === null ? null : h, kind: "image", tags: tags.slice(), meta: clone(meta) };
  }
  function validateTileset(raw, assets, strict) {
    if (!isPlainObj(raw)) throwErr("invalid_tileset", "tilesets", "tileset must be object");
    checkKeys(raw, TILESET_KEYS, strict, "invalid_tileset", "tilesets");
    var tid = raw.id;
    if (!isNonemptyStr(tid)) throwErr("invalid_tileset", "tilesets.id", "id must be non-empty string");
    var pref = "tilesets." + tid;
    var assetId = raw.asset_id;
    if (!isNonemptyStr(assetId)) throwErr("invalid_tileset", pref + ".asset_id", "asset_id must be non-empty string");
    if (!Object.prototype.hasOwnProperty.call(assets, assetId)) throwErr("unknown_asset", pref + ".asset_id", "unknown asset: " + assetId);
    var asset = assets[assetId];
    var tw = raw.tile_width, th = raw.tile_height;
    if (!isNum(tw) || tw <= 0) throwErr("invalid_tileset", pref + ".tile_width", "tile_width must be > 0");
    if (!isNum(th) || th <= 0) throwErr("invalid_tileset", pref + ".tile_height", "tile_height must be > 0");
    var margin = Object.prototype.hasOwnProperty.call(raw, "margin") ? raw.margin : 0;
    var spacing = Object.prototype.hasOwnProperty.call(raw, "spacing") ? raw.spacing : 0;
    var start = Object.prototype.hasOwnProperty.call(raw, "start") ? raw.start : 0;
    if (!isNum(margin) || margin < 0) throwErr("invalid_tileset", pref + ".margin", "margin must be >= 0");
    if (!isNum(spacing) || spacing < 0) throwErr("invalid_tileset", pref + ".spacing", "spacing must be >= 0");
    if (!isInt(start) || start < 0) throwErr("invalid_tileset", pref + ".start", "start must be integer >= 0");
    var order = Object.prototype.hasOwnProperty.call(raw, "order") ? raw.order : "row_major";
    if (order !== "row_major") throwErr("invalid_tileset", pref + ".order", "order must be row_major");
    var meta = Object.prototype.hasOwnProperty.call(raw, "meta") ? raw.meta : {};
    if (!isPlainObj(meta) || !isJsonLike(meta)) throwErr("invalid_tileset", pref + ".meta", "meta must be JSON object");
    var aw = asset.width, ah = asset.height;
    var colsRaw = Object.prototype.hasOwnProperty.call(raw, "columns") ? raw.columns : null;
    var cols;
    if (colsRaw === null) {
      if (aw === null) throwErr("invalid_tileset", pref + ".columns", "columns required when asset width unknown");
      cols = Math.floor((aw - 2 * margin + spacing) / (tw + spacing) + 1e-9);
      if (cols < 1) throwErr("invalid_tileset", pref + ".columns", "derived columns < 1");
    } else {
      if (!isInt(colsRaw) || colsRaw < 1) throwErr("invalid_tileset", pref + ".columns", "columns must be integer >= 1");
      cols = colsRaw;
    }
    var rowsRaw = Object.prototype.hasOwnProperty.call(raw, "rows") ? raw.rows : null;
    var rows;
    if (rowsRaw === null) {
      if (ah === null) rows = null;
      else {
        rows = Math.floor((ah - 2 * margin + spacing) / (th + spacing) + 1e-9);
        if (rows < 1) throwErr("invalid_tileset", pref + ".rows", "derived rows < 1");
      }
    } else {
      if (!isInt(rowsRaw) || rowsRaw < 1) throwErr("invalid_tileset", pref + ".rows", "rows must be integer >= 1");
      rows = rowsRaw;
    }
    var countRaw = Object.prototype.hasOwnProperty.call(raw, "count") ? raw.count : null;
    var count;
    if (countRaw === null) {
      if (rows === null) throwErr("invalid_tileset", pref + ".count", "count required when rows unknown");
      count = cols * rows;
    } else {
      if (!isInt(countRaw) || countRaw < 1) throwErr("invalid_tileset", pref + ".count", "count must be integer >= 1");
      count = countRaw;
      if (rows !== null && count > cols * rows) throwErr("invalid_tileset", pref + ".count", "count exceeds columns * rows");
    }
    var ts = {
      id: tid, asset_id: assetId, tile_width: tw, tile_height: th, columns: cols, rows: rows,
      start: start, count: count, margin: margin, spacing: spacing, order: "row_major", animations: [], meta: clone(meta)
    };
    if (aw !== null && ah !== null) {
      for (var idx = 0; idx < count; idx++) {
        var cell = start + idx;
        var col = cell % cols;
        var row = Math.floor(cell / cols);
        if (rows !== null && row >= rows) throwErr("frame_out_of_bounds", pref + ".count", "tile index out of rows");
        var x = margin + col * (tw + spacing);
        var y = margin + row * (th + spacing);
        if (x < -EPS || y < -EPS || x + tw > aw + 1e-6 || y + th > ah + 1e-6) throwErr("frame_out_of_bounds", pref + "[" + idx + "]", "tile frame out of asset bounds");
      }
    }
    var animsRaw = hasOwn(raw, "animations") ? raw.animations : [];
    if (!Array.isArray(animsRaw)) throwErr("invalid_tileset", pref + ".animations", "animations must be array");
    var anims = [], seenAnim = {};
    animsRaw.forEach(function (a, i) {
      var ap = pref + ".animations[" + i + "]";
      if (!isPlainObj(a)) throwErr("invalid_tileset", ap, "animation must be object");
      checkKeys(a, ANIMATION_KEYS, strict, "invalid_tileset", ap);
      var aid2 = a.id;
      if (!isNonemptyStr(aid2) || seenAnim[aid2]) throwErr("invalid_tileset", ap + ".id", "invalid or duplicate animation id");
      seenAnim[aid2] = true;
      if (!Array.isArray(a.frames) || a.frames.length === 0) throwErr("invalid_tileset", ap + ".frames", "frames must be non-empty array");
      a.frames.forEach(function (fr, fi) {
        if (!isInt(fr) || fr < 0 || fr >= count) throwErr("frame_out_of_bounds", ap + ".frames[" + fi + "]", "animation frame out of range");
      });
      if (!isNum(a.frame_duration) || a.frame_duration <= 0) throwErr("invalid_tileset", ap + ".frame_duration", "frame_duration must be > 0");
      var loop = hasOwn(a, "loop") ? a.loop : true;
      if (typeof loop !== "boolean") throwErr("invalid_tileset", ap + ".loop", "loop must be bool");
      var st = hasOwn(a, "start") ? a.start : 0;
      if (!isInt(st) || st < 0 || st >= a.frames.length) throwErr("invalid_tileset", ap + ".start", "start must be frame index in range");
      var ameta = hasOwn(a, "meta") ? a.meta : {};
      if (!isPlainObj(ameta) || !isJsonLike(ameta)) throwErr("invalid_tileset", ap + ".meta", "meta must be JSON object");
      anims.push({ id: aid2, frames: a.frames.slice(), frame_duration: a.frame_duration, loop: loop, start: st, meta: clone(ameta) });
    });
    ts.animations = anims;
    return ts;
  }
  function isDigits(s) { return typeof s === "string" && s.length > 0 && /^[0-9]+$/.test(s); }
  function resolveRef(raw, aliases, count, anims, code, field) {
    var val;
    if (isInt(raw)) val = raw;
    else if (isNonemptyStr(raw)) {
      if (isDigits(raw)) throwErr(code, field, "numeric string is not a valid tile alias");
      if (hasOwn(aliases, raw)) val = aliases[raw];
      else if (raw.charAt(0) === "@" && hasOwn(anims, raw.slice(1))) return raw;
      else throwErr(code, field, "unknown tile alias: " + raw);
    } else throwErr(code, field, "invalid tile reference");
    if (typeof val === "string") {
      if (val.charAt(0) === "@" && hasOwn(anims, val.slice(1))) return val;
      throwErr(code, field, "unknown animation: " + val);
    }
    if (!isInt(val) || val < 0 || val >= count) throwErr("frame_out_of_bounds", field, "tile index out of range");
    return val;
  }
  function validateTheme(raw, assets, tilesets, strict) {
    if (!isPlainObj(raw)) throwErr("invalid_theme", "themes", "theme must be object");
    checkKeys(raw, THEME_KEYS, strict, "invalid_theme", "themes");
    var tid = raw.id;
    if (!isNonemptyStr(tid)) throwErr("invalid_theme", "themes.id", "id must be non-empty string");
    var pref = "themes." + tid;
    var name = Object.prototype.hasOwnProperty.call(raw, "name") ? raw.name : "";
    if (typeof name !== "string") throwErr("invalid_theme", pref + ".name", "name must be string");
    var tilesetId = raw.tileset_id;
    if (!isNonemptyStr(tilesetId)) throwErr("invalid_theme", pref + ".tileset_id", "tileset_id must be non-empty string");
    if (!Object.prototype.hasOwnProperty.call(tilesets, tilesetId)) throwErr("unknown_tileset", pref + ".tileset_id", "unknown tileset: " + tilesetId);
    var ts = tilesets[tilesetId];
    var count = ts.count;
    var animMap = {};
    (ts.animations || []).forEach(function (a) { animMap[a.id] = a; });
    var aliasesRaw = hasOwn(raw, "tile_aliases") ? raw.tile_aliases : {};
    if (!isPlainObj(aliasesRaw)) throwErr("invalid_theme", pref + ".tile_aliases", "tile_aliases must be object");
    var aliases = {};
    Object.keys(aliasesRaw).forEach(function (k) {
      if (!isNonemptyStr(k) || isDigits(k)) throwErr("invalid_theme", pref + ".tile_aliases." + k, "alias must be non-empty non-numeric string");
      var v = aliasesRaw[k];
      if (isInt(v)) {
        if (v < 0 || v >= count) throwErr("invalid_theme", pref + ".tile_aliases." + k, "alias index out of range");
        aliases[k] = v;
      } else if (typeof v === "string" && v.charAt(0) === "@" && hasOwn(animMap, v.slice(1))) {
        aliases[k] = v;
      } else throwErr("invalid_theme", pref + ".tile_aliases." + k, "alias must be tile index or @animation_id");
    });
    var tilesRaw = raw.tiles;
    if (!isPlainObj(tilesRaw)) throwErr("invalid_theme", pref + ".tiles", "tiles must be object");
    checkKeys(tilesRaw, ["floor", "wall", "border"], true, "invalid_theme", pref + ".tiles");
    if (!hasOwn(tilesRaw, "floor") || !hasOwn(tilesRaw, "wall")) throwErr("invalid_theme", pref + ".tiles", "floor and wall are required");
    var tiles = {
      floor: resolveRef(tilesRaw.floor, aliases, count, animMap, "invalid_theme", pref + ".tiles.floor"),
      wall: resolveRef(tilesRaw.wall, aliases, count, animMap, "invalid_theme", pref + ".tiles.wall")
    };
    var wallIdx = tiles.wall;
    if (hasOwn(tilesRaw, "border")) tiles.border = resolveRef(tilesRaw.border, aliases, count, animMap, "invalid_theme", pref + ".tiles.border");
    function parseOverridesMap(od, field) {
      if (!isPlainObj(od)) throwErr("invalid_theme", field, "must be object");
      var arr = [];
      Object.keys(od).forEach(function (k) {
        if (!/^[0-9]+,[0-9]+$/.test(k)) throwErr("invalid_theme", field, "key must be tx,ty");
        var parts = k.split(",");
        var tx = parseInt(parts[0], 10), ty = parseInt(parts[1], 10);
        var v = od[k];
        if (v === null || v === "empty" || v === "-1") arr.push({ tx: tx, ty: ty, key: k, skip: true, index: null });
        else arr.push({ tx: tx, ty: ty, key: k, skip: false, index: resolveRef(v, aliases, count, animMap, "invalid_theme", field + "." + k) });
      });
      return arr;
    }
    var overrides = parseOverridesMap(hasOwn(raw, "tile_overrides") ? raw.tile_overrides : {}, pref + ".tile_overrides");
    var ovSceneRaw = hasOwn(raw, "tile_overrides_by_scene") ? raw.tile_overrides_by_scene : {};
    if (!isPlainObj(ovSceneRaw)) throwErr("invalid_theme", pref + ".tile_overrides_by_scene", "must be object");
    var overridesByScene = {};
    Object.keys(ovSceneRaw).forEach(function (sk) {
      if (!isNonemptyStr(sk)) throwErr("invalid_theme", pref + ".tile_overrides_by_scene", "scene key must be non-empty string");
      overridesByScene[sk] = parseOverridesMap(ovSceneRaw[sk], pref + ".tile_overrides_by_scene." + sk);
    });
    var autoRaw = hasOwn(raw, "auto_tile_rules") ? raw.auto_tile_rules : [];
    if (!Array.isArray(autoRaw)) throwErr("invalid_theme", pref + ".auto_tile_rules", "must be array");
    var autoRules = [], seenRule = {};
    autoRaw.forEach(function (r, i) {
      var rp = pref + ".auto_tile_rules[" + i + "]";
      if (!isPlainObj(r)) throwErr("invalid_theme", rp, "rule must be object");
      checkKeys(r, AUTO_RULE_KEYS, strict, "invalid_theme", rp);
      var rid = r.id;
      if (!isNonemptyStr(rid) || seenRule[rid]) throwErr("invalid_theme", rp + ".id", "invalid or duplicate rule id");
      seenRule[rid] = true;
      var rkind = r.kind;
      if (rkind !== "wang16" && rkind !== "wall_corner") throwErr("invalid_theme", rp + ".kind", "kind must be wang16 or wall_corner");
      var target = hasOwn(r, "target") ? r.target : "wall";
      if (target !== "wall" && target !== "floor") throwErr("invalid_theme", rp + ".target", "target must be wall or floor");
      var rtilesRaw = r.tiles;
      if (!isPlainObj(rtilesRaw) || Object.keys(rtilesRaw).length === 0) throwErr("invalid_theme", rp + ".tiles", "tiles must be non-empty object");
      var rtiles = {};
      Object.keys(rtilesRaw).forEach(function (mk) {
        if (!isDigits(mk) || parseInt(mk, 10) < 0 || parseInt(mk, 10) > 15) throwErr("invalid_theme", rp + ".tiles", "mask key must be 0..15");
        rtiles[String(parseInt(mk, 10))] = resolveRef(rtilesRaw[mk], aliases, count, animMap, "invalid_theme", rp + ".tiles." + mk);
      });
      var rdef = hasOwn(r, "default") ? r.default : null;
      if (rdef !== null) rdef = resolveRef(rdef, aliases, count, animMap, "invalid_theme", rp + ".default");
      var oob = hasOwn(r, "out_of_bounds_matches") ? r.out_of_bounds_matches : false;
      if (typeof oob !== "boolean") throwErr("invalid_theme", rp + ".out_of_bounds_matches", "must be bool");
      autoRules.push({ id: rid, kind: rkind, target: target, tiles: rtiles, default: rdef, out_of_bounds_matches: oob });
    });
    var borderRaw = hasOwn(raw, "border") ? raw.border : { enabled: false, width: 1, tile: null };
    if (!isPlainObj(borderRaw)) throwErr("invalid_theme", pref + ".border", "border must be object");
    checkKeys(borderRaw, ["enabled", "width", "tile"], true, "invalid_theme", pref + ".border");
    var bEnabled = hasOwn(borderRaw, "enabled") ? borderRaw.enabled : false;
    if (typeof bEnabled !== "boolean") throwErr("invalid_theme", pref + ".border.enabled", "enabled must be bool");
    var bWidth = hasOwn(borderRaw, "width") ? borderRaw.width : 1;
    if (!isInt(bWidth) || bWidth < 1) throwErr("invalid_theme", pref + ".border.width", "width must be integer >= 1");
    var bTileRaw = hasOwn(borderRaw, "tile") ? borderRaw.tile : null;
    var bTile = bTileRaw === null ? wallIdx : resolveRef(bTileRaw, aliases, count, animMap, "invalid_theme", pref + ".border.tile");
    var border = { enabled: bEnabled, width: bWidth, tile: bTile };

    var bgsRaw = Object.prototype.hasOwnProperty.call(raw, "backgrounds") ? raw.backgrounds : [];
    if (!Array.isArray(bgsRaw)) throwErr("invalid_theme", pref + ".backgrounds", "backgrounds must be array");
    var bgs = [];
    var seenBg = {};
    bgsRaw.forEach(function (b, i) {
      var bp = pref + ".backgrounds[" + i + "]";
      if (!isPlainObj(b)) throwErr("invalid_theme", bp, "background must be object");
      checkKeys(b, BG_KEYS, strict, "invalid_theme", bp);
      var bid = Object.prototype.hasOwnProperty.call(b, "id") ? b.id : "bg_" + i;
      if (!isNonemptyStr(bid) || seenBg[bid]) throwErr("invalid_theme", bp + ".id", "invalid or duplicate background id");
      seenBg[bid] = true;
      var aid = b.asset_id;
      if (!isNonemptyStr(aid)) throwErr("invalid_theme", bp + ".asset_id", "asset_id required");
      if (!Object.prototype.hasOwnProperty.call(assets, aid)) throwErr("unknown_asset", bp + ".asset_id", "unknown asset: " + aid);
      var fit = Object.prototype.hasOwnProperty.call(b, "fit") ? b.fit : "cover";
      if (FIT_MODES.indexOf(fit) < 0) throwErr("invalid_theme", bp + ".fit", "fit must be stretch/cover/contain/center/repeat/repeat_x/repeat_y/nine_slice");
      var rraw = Object.prototype.hasOwnProperty.call(b, "rect") ? b.rect : null;
      var r = null;
      if (rraw !== null) {
        if (!isPlainObj(rraw) || Object.keys(rraw).length !== 4 || !Object.prototype.hasOwnProperty.call(rraw, "x") || !Object.prototype.hasOwnProperty.call(rraw, "y") || !Object.prototype.hasOwnProperty.call(rraw, "width") || !Object.prototype.hasOwnProperty.call(rraw, "height")) throwErr("invalid_theme", bp + ".rect", "rect must be {x,y,width,height}");
        if (!isNum(rraw.x) || !isNum(rraw.y) || !isNum(rraw.width) || !isNum(rraw.height) || rraw.width <= 0 || rraw.height <= 0 || rraw.x < 0 || rraw.y < 0) throwErr("invalid_theme", bp + ".rect", "invalid rect");
        r = { x: rraw.x, y: rraw.y, width: rraw.width, height: rraw.height };
      }
      var opacity = Object.prototype.hasOwnProperty.call(b, "opacity") ? b.opacity : 1;
      if (!isNum(opacity) || opacity < 0 || opacity > 1) throwErr("invalid_theme", bp + ".opacity", "opacity must be 0..1");
      var tint = Object.prototype.hasOwnProperty.call(b, "tint") ? b.tint : null;
      if (tint !== null && !(isJsonLike(tint) && (typeof tint === "string" || isPlainObj(tint)))) throwErr("invalid_theme", bp + ".tint", "tint must be string/object/null");
      var av = Object.prototype.hasOwnProperty.call(b, "always_visible") ? b.always_visible : true;
      if (typeof av !== "boolean") throwErr("invalid_theme", bp + ".always_visible", "must be bool");
      var bmeta = hasOwn(b, "meta") ? b.meta : {};
      if (!isPlainObj(bmeta) || !isJsonLike(bmeta)) throwErr("invalid_theme", bp + ".meta", "meta must be JSON object");
      var parallax = null;
      if (hasOwn(b, "parallax")) {
        var pr = b.parallax;
        if (!isPlainObj(pr)) throwErr("invalid_theme", bp + ".parallax", "parallax must be object");
        checkKeys(pr, PARALLAX_KEYS, true, "invalid_theme", bp + ".parallax");
        parallax = { x_factor: 0, y_factor: 0, scroll_x: 0, scroll_y: 0 };
        PARALLAX_KEYS.forEach(function (pk) {
          if (hasOwn(pr, pk)) {
            if (!isNum(pr[pk])) throwErr("invalid_theme", bp + ".parallax." + pk, "must be finite number");
            parallax[pk] = pr[pk];
          }
        });
      }
      var nine = null;
      if (hasOwn(b, "nine_slice")) {
        var ns = b.nine_slice;
        if (!isPlainObj(ns) || Object.keys(ns).length !== 4 || !NINE_KEYS.every(function (nk) { return isNum(ns[nk]) && ns[nk] >= 0; })) throwErr("invalid_theme", bp + ".nine_slice", "nine_slice must be {left,top,right,bottom}");
        if (fit !== "nine_slice") throwErr("invalid_theme", bp + ".nine_slice", "nine_slice requires fit=nine_slice");
        var aw0 = assets[aid].width, ah0 = assets[aid].height;
        if (aw0 === null || ah0 === null) throwErr("invalid_theme", bp + ".nine_slice", "nine_slice requires asset width/height");
        if (ns.left + ns.right > aw0 - EPS || ns.top + ns.bottom > ah0 - EPS) throwErr("invalid_theme", bp + ".nine_slice", "margins must leave positive center");
        nine = { left: ns.left, top: ns.top, right: ns.right, bottom: ns.bottom };
      }
      if (fit === "nine_slice" && nine === null) throwErr("invalid_theme", bp + ".nine_slice", "nine_slice margins required for fit=nine_slice");
      var bgObj = { id: bid, asset_id: aid, fit: fit, rect: r, opacity: opacity, tint: clone(tint), always_visible: av, meta: clone(bmeta) };
      if (parallax !== null) bgObj.parallax = parallax;
      if (nine !== null) bgObj.nine_slice = nine;
      bgs.push(bgObj);
    });

    function parseDecorList(lst, sceneKey) {
      if (!Array.isArray(lst)) throwErr("invalid_theme", pref + ".decorations." + sceneKey, "must be array");
      var out = []; var seen = {};
      lst.forEach(function (d, i) {
        var dp = pref + ".decorations." + sceneKey + "[" + i + "]";
        if (!isPlainObj(d)) throwErr("invalid_theme", dp, "decoration must be object");
        checkKeys(d, DECOR_KEYS, strict, "invalid_theme", dp);
        var did = d.id;
        if (!isNonemptyStr(did) || seen[did]) throwErr("invalid_theme", dp + ".id", "invalid or duplicate decoration id");
        seen[did] = true;
        var assetId = Object.prototype.hasOwnProperty.call(d, "asset_id") ? d.asset_id : null;
        var tilesetId = Object.prototype.hasOwnProperty.call(d, "tileset_id") ? d.tileset_id : null;
        if ((assetId === null) === (tilesetId === null)) throwErr("invalid_theme", dp, "exactly one of asset_id / tileset_id required");
        var tileIndex = Object.prototype.hasOwnProperty.call(d, "tile_index") ? d.tile_index : null;
        var srcW = null, srcH = null;
        if (assetId !== null) {
          if (!isNonemptyStr(assetId)) throwErr("invalid_theme", dp + ".asset_id", "asset_id invalid");
          if (!Object.prototype.hasOwnProperty.call(assets, assetId)) throwErr("unknown_asset", dp + ".asset_id", "unknown asset");
          srcW = assets[assetId].width; srcH = assets[assetId].height;
          if (tileIndex !== null) throwErr("invalid_theme", dp + ".tile_index", "tile_index only with tileset_id");
        } else {
          if (!isNonemptyStr(tilesetId)) throwErr("invalid_theme", dp + ".tileset_id", "tileset_id invalid");
          if (!Object.prototype.hasOwnProperty.call(tilesets, tilesetId)) throwErr("unknown_tileset", dp + ".tileset_id", "unknown tileset");
          var ts2 = tilesets[tilesetId];
          if (!isInt(tileIndex) || tileIndex < 0 || tileIndex >= ts2.count) throwErr("frame_out_of_bounds", dp + ".tile_index", "decor tile_index out of range");
          srcW = ts2.tile_width; srcH = ts2.tile_height;
          if (!Object.prototype.hasOwnProperty.call(assets, ts2.asset_id)) throwErr("unknown_asset", dp + ".tileset_id", "tileset asset missing");
        }
        if (!isNum(d.x) || !isNum(d.y)) throwErr("invalid_theme", dp + ".x/y", "x and y required finite numbers");
        var w = Object.prototype.hasOwnProperty.call(d, "width") ? d.width : null;
        var h = Object.prototype.hasOwnProperty.call(d, "height") ? d.height : null;
        if (w !== null && (!isNum(w) || w <= 0)) throwErr("invalid_theme", dp + ".width", "width must be > 0 or null");
        if (h !== null && (!isNum(h) || h <= 0)) throwErr("invalid_theme", dp + ".height", "height must be > 0 or null");
        if ((w === null && srcW === null) || (h === null && srcH === null)) throwErr("invalid_theme", dp + ".width/height", "target size unavailable");
        var anchor = Object.prototype.hasOwnProperty.call(d, "anchor") ? d.anchor : { x: 0.5, y: 0.5 };
        if (!isPlainObj(anchor) || Object.keys(anchor).length !== 2 || !isNum(anchor.x) || !isNum(anchor.y) || anchor.x < 0 || anchor.x > 1 || anchor.y < 0 || anchor.y > 1) throwErr("invalid_theme", dp + ".anchor", "anchor must be {x,y} in 0..1");
        anchor = { x: anchor.x, y: anchor.y };
        var fx = Object.prototype.hasOwnProperty.call(d, "flip_x") ? d.flip_x : false;
        var fy = Object.prototype.hasOwnProperty.call(d, "flip_y") ? d.flip_y : false;
        if (typeof fx !== "boolean" || typeof fy !== "boolean") throwErr("invalid_theme", dp + ".flip_x/y", "flip must be bool");
        var opacity = Object.prototype.hasOwnProperty.call(d, "opacity") ? d.opacity : 1;
        if (!isNum(opacity) || opacity < 0 || opacity > 1) throwErr("invalid_theme", dp + ".opacity", "opacity must be 0..1");
        var tint = Object.prototype.hasOwnProperty.call(d, "tint") ? d.tint : null;
        if (tint !== null && !(isJsonLike(tint) && (typeof tint === "string" || isPlainObj(tint)))) throwErr("invalid_theme", dp + ".tint", "tint invalid");
        var channel = Object.prototype.hasOwnProperty.call(d, "channel") ? d.channel : "floor_decor";
        if (channel !== "floor_decor" && channel !== "overlay") throwErr("invalid_theme", dp + ".channel", "channel must be floor_decor or overlay");
        var sortOrder = Object.prototype.hasOwnProperty.call(d, "sort_order") ? d.sort_order : 0;
        if (!isNum(sortOrder)) throwErr("invalid_theme", dp + ".sort_order", "sort_order must be finite number");
        var av = Object.prototype.hasOwnProperty.call(d, "always_visible") ? d.always_visible : false;
        if (typeof av !== "boolean") throwErr("invalid_theme", dp + ".always_visible", "must be bool");
        out.push({
          id: did, asset_id: assetId, tileset_id: tilesetId, tile_index: tileIndex === null ? null : tileIndex,
          x: d.x, y: d.y, width: w, height: h, anchor: anchor, flip_x: fx, flip_y: fy,
          opacity: opacity, tint: clone(tint), channel: channel, sort_order: sortOrder, always_visible: av
        });
      });
      return out;
    }
    var decRaw = Object.prototype.hasOwnProperty.call(raw, "decorations") ? raw.decorations : {};
    if (!isPlainObj(decRaw)) throwErr("invalid_theme", pref + ".decorations", "decorations must be object");
    var decorations = {};
    Object.keys(decRaw).forEach(function (sk) {
      if (!isNonemptyStr(sk)) throwErr("invalid_theme", pref + ".decorations", "scene key must be non-empty string");
      decorations[sk] = parseDecorList(decRaw[sk], sk);
    });
    function parseOverlayList(lst, sceneKey) {
      if (!Array.isArray(lst)) throwErr("invalid_theme", pref + ".overlays." + sceneKey, "must be array");
      var out = []; var seen = {};
      lst.forEach(function (o, i) {
        var op = pref + ".overlays." + sceneKey + "[" + i + "]";
        if (!isPlainObj(o)) throwErr("invalid_theme", op, "overlay must be object");
        checkKeys(o, OVERLAY_KEYS, strict, "invalid_theme", op);
        var oid = o.id;
        if (!isNonemptyStr(oid) || seen[oid]) throwErr("invalid_theme", op + ".id", "invalid or duplicate overlay id");
        seen[oid] = true;
        if (!isNum(o.x)) throwErr("invalid_theme", op + ".x", "required finite number");
        if (!isNum(o.y)) throwErr("invalid_theme", op + ".y", "required finite number");
        if (!isNum(o.width) || o.width <= 0) throwErr("invalid_theme", op + ".width", "must be > 0");
        if (!isNum(o.height) || o.height <= 0) throwErr("invalid_theme", op + ".height", "must be > 0");
        var fill = Object.prototype.hasOwnProperty.call(o, "fill") ? o.fill : "rgba(0,0,0,0.25)";
        if (fill !== null && typeof fill !== "string") throwErr("invalid_theme", op + ".fill", "fill must be string or null");
        var stroke = Object.prototype.hasOwnProperty.call(o, "stroke") ? o.stroke : null;
        if (stroke !== null && typeof stroke !== "string") throwErr("invalid_theme", op + ".stroke", "stroke must be string or null");
        var sw = Object.prototype.hasOwnProperty.call(o, "stroke_width") ? o.stroke_width : 1;
        if (!isNum(sw) || sw <= 0) throwErr("invalid_theme", op + ".stroke_width", "must be > 0");
        var opacity = Object.prototype.hasOwnProperty.call(o, "opacity") ? o.opacity : 1;
        if (!isNum(opacity) || opacity < 0 || opacity > 1) throwErr("invalid_theme", op + ".opacity", "must be 0..1");
        var av = Object.prototype.hasOwnProperty.call(o, "always_visible") ? o.always_visible : true;
        if (typeof av !== "boolean") throwErr("invalid_theme", op + ".always_visible", "must be bool");
        var so = Object.prototype.hasOwnProperty.call(o, "sort_order") ? o.sort_order : 0;
        if (!isNum(so)) throwErr("invalid_theme", op + ".sort_order", "must be finite number");
        out.push({ id: oid, x: o.x, y: o.y, width: o.width, height: o.height, fill: fill, stroke: stroke, stroke_width: sw, opacity: opacity, always_visible: av, sort_order: so });
      });
      return out;
    }
    var ovRaw = hasOwn(raw, "overlays") ? raw.overlays : {};
    if (!isPlainObj(ovRaw)) throwErr("invalid_theme", pref + ".overlays", "overlays must be object");
    var overlays = {};
    Object.keys(ovRaw).forEach(function (sk) {
      if (!isNonemptyStr(sk)) throwErr("invalid_theme", pref + ".overlays", "scene key must be non-empty string");
      overlays[sk] = parseOverlayList(ovRaw[sk], sk);
    });
    function parseLightList(lst, sceneKey) {
      if (!Array.isArray(lst)) throwErr("invalid_theme", pref + ".lighting_masks." + sceneKey, "must be array");
      var out = [], seen = {};
      lst.forEach(function (l, i) {
        var lp = pref + ".lighting_masks." + sceneKey + "[" + i + "]";
        if (!isPlainObj(l)) throwErr("invalid_theme", lp, "lighting mask must be object");
        checkKeys(l, LIGHT_KEYS, strict, "invalid_theme", lp);
        var lid = l.id;
        if (!isNonemptyStr(lid) || seen[lid]) throwErr("invalid_theme", lp + ".id", "invalid or duplicate lighting id");
        seen[lid] = true;
        var aid3 = l.asset_id;
        if (!isNonemptyStr(aid3)) throwErr("invalid_theme", lp + ".asset_id", "asset_id required");
        if (!hasOwn(assets, aid3)) throwErr("unknown_asset", lp + ".asset_id", "unknown asset: " + aid3);
        if (!isNum(l.x) || !isNum(l.y)) throwErr("invalid_theme", lp + ".x/y", "x and y required finite numbers");
        var lw = hasOwn(l, "width") ? l.width : null;
        var lh = hasOwn(l, "height") ? l.height : null;
        if (lw !== null && (!isNum(lw) || lw <= 0)) throwErr("invalid_theme", lp + ".width", "width must be > 0 or null");
        if (lh !== null && (!isNum(lh) || lh <= 0)) throwErr("invalid_theme", lp + ".height", "height must be > 0 or null");
        var sw3 = assets[aid3].width, sh3 = assets[aid3].height;
        if ((lw === null && sw3 === null) || (lh === null && sh3 === null)) throwErr("invalid_theme", lp + ".width/height", "target size unavailable");
        var anchor3 = hasOwn(l, "anchor") ? l.anchor : { x: 0.5, y: 0.5 };
        if (!isPlainObj(anchor3) || Object.keys(anchor3).length !== 2 || !isNum(anchor3.x) || !isNum(anchor3.y) || anchor3.x < 0 || anchor3.x > 1 || anchor3.y < 0 || anchor3.y > 1) throwErr("invalid_theme", lp + ".anchor", "anchor must be {x,y} in 0..1");
        anchor3 = { x: anchor3.x, y: anchor3.y };
        var lop = hasOwn(l, "opacity") ? l.opacity : 1;
        if (!isNum(lop) || lop < 0 || lop > 1) throwErr("invalid_theme", lp + ".opacity", "opacity must be 0..1");
        var lkind = hasOwn(l, "kind") ? l.kind : "fog";
        if (LIGHT_KINDS.indexOf(lkind) < 0) throwErr("invalid_theme", lp + ".kind", "kind must be light/fog/darkness");
        var lblend = hasOwn(l, "blend") ? l.blend : (lkind === "light" ? "screen" : "multiply");
        if (BLEND_MODES.indexOf(lblend) < 0) throwErr("invalid_theme", lp + ".blend", "blend must be normal/multiply/screen/add/overlay");
        var lav = hasOwn(l, "always_visible") ? l.always_visible : false;
        if (typeof lav !== "boolean") throwErr("invalid_theme", lp + ".always_visible", "must be bool");
        var lso = hasOwn(l, "sort_order") ? l.sort_order : 0;
        if (!isNum(lso)) throwErr("invalid_theme", lp + ".sort_order", "must be finite number");
        var lmeta = hasOwn(l, "meta") ? l.meta : {};
        if (!isPlainObj(lmeta) || !isJsonLike(lmeta)) throwErr("invalid_theme", lp + ".meta", "meta must be JSON object");
        out.push({ id: lid, asset_id: aid3, x: l.x, y: l.y, width: lw, height: lh, anchor: anchor3, opacity: lop, kind: lkind, blend: lblend, always_visible: lav, sort_order: lso, meta: clone(lmeta) });
      });
      return out;
    }
    var lightRaw = hasOwn(raw, "lighting_masks") ? raw.lighting_masks : {};
    if (!isPlainObj(lightRaw)) throwErr("invalid_theme", pref + ".lighting_masks", "lighting_masks must be object");
    var lightingMasks = {};
    Object.keys(lightRaw).forEach(function (sk) {
      if (!isNonemptyStr(sk)) throwErr("invalid_theme", pref + ".lighting_masks", "scene key must be non-empty string");
      lightingMasks[sk] = parseLightList(lightRaw[sk], sk);
    });
    var fbRaw = hasOwn(raw, "fallback") ? raw.fallback : null;
    var fallback = fbRaw === null ? null : validateFallback(fbRaw, pref + ".fallback", "invalid_theme");
    var tags = hasOwn(raw, "tags") ? raw.tags : [];
    if (!Array.isArray(tags) || tags.some(function (t) { return typeof t !== "string"; })) throwErr("invalid_theme", pref + ".tags", "tags must be string array");
    var meta = hasOwn(raw, "meta") ? raw.meta : {};
    if (!isPlainObj(meta) || !isJsonLike(meta)) throwErr("invalid_theme", pref + ".meta", "meta must be JSON object");
    return {
      id: tid, name: name, tileset_id: tilesetId, tiles: tiles, tile_aliases: aliases, tile_overrides: overrides,
      tile_overrides_by_scene: overridesByScene, auto_tile_rules: autoRules,
      border: border, backgrounds: bgs, decorations: decorations, overlays: overlays, lighting_masks: lightingMasks,
      fallback: fallback, tags: tags.slice(), meta: clone(meta)
    };
  }
  function validateScene(raw, strict) {
    if (!isPlainObj(raw)) throwErr("invalid_scene", "scene", "scene must be object");
    checkKeys(raw, SCENE_KEYS, strict, "invalid_scene", "scene");
    var sid = raw.id;
    if (!isNonemptyStr(sid)) throwErr("invalid_scene", "scene.id", "id must be non-empty string");
    var w = raw.width, h = raw.height;
    if (!isInt(w) || w <= 0) throwErr("invalid_scene", "scene.width", "width must be positive integer");
    if (!isInt(h) || h <= 0) throwErr("invalid_scene", "scene.height", "height must be positive integer");
    var ts = raw.tile_size;
    if (!isNum(ts) || ts <= 0) throwErr("invalid_scene", "scene.tile_size", "tile_size must be > 0");
    var expW = w * ts, expH = h * ts;
    [["width_px", expW], ["height_px", expH]].forEach(function (p) {
      var v = Object.prototype.hasOwnProperty.call(raw, p[0]) ? raw[p[0]] : null;
      if (v !== null && (!isNum(v) || Math.abs(v - p[1]) > 1e-6)) throwErr("invalid_scene", "scene." + p[0], "must equal " + p[1]);
    });
    var blockedRaw = Object.prototype.hasOwnProperty.call(raw, "blocked_tiles") ? raw.blocked_tiles : [];
    if (!Array.isArray(blockedRaw)) throwErr("invalid_scene", "scene.blocked_tiles", "blocked_tiles must be array");
    var blockedMap = {};
    var blockedSet = [];
    blockedRaw.forEach(function (b, i) {
      if (!Array.isArray(b) || b.length !== 2 || !isInt(b[0]) || !isInt(b[1])) throwErr("invalid_scene", "scene.blocked_tiles[" + i + "]", "must be [tx,ty] integers");
      if (b[0] < 0 || b[0] >= w || b[1] < 0 || b[1] >= h) throwErr("invalid_scene", "scene.blocked_tiles[" + i + "]", "out of bounds");
      var key = b[0] + "," + b[1];
      if (!blockedMap[key]) { blockedMap[key] = true; blockedSet.push([b[0], b[1]]); }
    });
    blockedSet.sort(function (a, b) { return a[1] === b[1] ? a[0] - b[0] : a[1] - b[1]; });
    var tilesRaw = Object.prototype.hasOwnProperty.call(raw, "tiles") ? raw.tiles : null;
    var tilesFlat = null;
    if (tilesRaw !== null) {
      if (!Array.isArray(tilesRaw)) throwErr("invalid_scene", "scene.tiles", "tiles must be array or null");
      if (tilesRaw.length && Array.isArray(tilesRaw[0])) {
        if (tilesRaw.length !== h || tilesRaw.some(function (row) { return !Array.isArray(row) || row.length !== w; })) throwErr("invalid_scene", "scene.tiles", "2D tiles must be height x width");
        tilesFlat = [];
        for (var ty = 0; ty < h; ty++) for (var tx = 0; tx < w; tx++) tilesFlat.push(clone(tilesRaw[ty][tx]));
      } else {
        if (tilesRaw.length !== w * h) throwErr("invalid_scene", "scene.tiles", "flat tiles length must be width*height");
        tilesFlat = clone(tilesRaw);
      }
    }
    var meta = Object.prototype.hasOwnProperty.call(raw, "meta") ? raw.meta : {};
    if (!isPlainObj(meta) || !isJsonLike(meta)) throwErr("invalid_scene", "scene.meta", "meta must be JSON object");
    return {
      id: sid, width: w, height: h, tile_size: ts, width_px: expW, height_px: expH,
      blocked_tiles: blockedSet, blocked_map: blockedMap, tiles: tilesFlat, meta: clone(meta)
    };
  }

  function SceneArtSystem(config) {
    var cfg = clone(DEFAULT_CONFIG);
    if (config !== undefined && config !== null) {
      if (!isPlainObj(config)) throwErr("invalid_config", "config", "config must be object");
      checkKeys(config, Object.keys(DEFAULT_CONFIG), true, "invalid_config", "config");
      if (Object.prototype.hasOwnProperty.call(config, "schema") && config.schema !== CONFIG_SCHEMA) throwErr("invalid_config", "config.schema", "schema must be " + CONFIG_SCHEMA);
      ["max_packs", "max_assets", "max_tilesets", "max_themes"].forEach(function (k) {
        if (Object.prototype.hasOwnProperty.call(config, k)) {
          if (!isInt(config[k]) || config[k] < 1) throwErr("invalid_config", "config." + k, "must be positive integer");
          cfg[k] = config[k];
        }
      });
      if (Object.prototype.hasOwnProperty.call(config, "max_events")) {
        if (!isInt(config.max_events) || config.max_events < 1) throwErr("invalid_config", "config.max_events", "must be integer >= 1");
        cfg.max_events = config.max_events;
      }
      if (Object.prototype.hasOwnProperty.call(config, "strict_unknown_fields")) {
        if (typeof config.strict_unknown_fields !== "boolean") throwErr("invalid_config", "config.strict_unknown_fields", "must be bool");
        cfg.strict_unknown_fields = config.strict_unknown_fields;
      }
      if (Object.prototype.hasOwnProperty.call(config, "default_fallback") && config.default_fallback !== null) {
        cfg.default_fallback = validateFallback(config.default_fallback, "config.default_fallback", "invalid_config");
      }
    }
    this.config = cfg;
    this.fallback_base = normFallback(DEFAULT_FALLBACK, cfg.default_fallback);
    this.packs = {};
    this.assets = {};
    this.tilesets = {};
    this.themes = {};
    this.theme_pack = {};
    this.theme_sets = {};
    this.binding = {};
    this.events = [];
    this.revision = 0;
    this.events_total = 0;
    this.dropped_events = 0;
    this.animation_time = 0;
    this.last_build = null;
  }

  SceneArtSystem.prototype._emit = function (etype, payload) {
    var ev = { type: etype, revision: this.revision, payload: clone(payload) };
    this.events.push(ev);
    this.events_total += 1;
    if (this.events.length > this.config.max_events) { this.events.shift(); this.dropped_events += 1; }
  };
  SceneArtSystem.prototype._bump = function () { this.revision += 1; };

  SceneArtSystem.prototype.registerPack = function (pack) {
    try {
      var strict = this.config.strict_unknown_fields;
      if (!isPlainObj(pack)) throwErr("invalid_pack", "pack", "pack must be object");
      checkKeys(pack, PACK_KEYS, strict, "invalid_pack", "pack");
      if (Object.prototype.hasOwnProperty.call(pack, "schema") && pack.schema !== PACK_SCHEMA) throwErr("invalid_pack", "pack.schema", "schema must be " + PACK_SCHEMA);
      var pid = pack.id;
      if (!isNonemptyStr(pid)) throwErr("invalid_pack", "pack.id", "id must be non-empty string");
      if (Object.prototype.hasOwnProperty.call(this.packs, pid)) throwErr("duplicate_pack", "pack.id", "pack exists: " + pid);
      var name = Object.prototype.hasOwnProperty.call(pack, "name") ? pack.name : "";
      var version = Object.prototype.hasOwnProperty.call(pack, "version") ? pack.version : "1.0.0";
      var license_ = Object.prototype.hasOwnProperty.call(pack, "license") ? pack.license : "";
      if (typeof name !== "string" || typeof version !== "string" || typeof license_ !== "string") throwErr("invalid_pack", "pack", "name/version/license must be strings");
      var meta = Object.prototype.hasOwnProperty.call(pack, "meta") ? pack.meta : {};
      if (!isPlainObj(meta) || !isJsonLike(meta)) throwErr("invalid_pack", "pack.meta", "meta must be JSON object");
      var tags = Object.prototype.hasOwnProperty.call(pack, "tags") ? pack.tags : [];
      if (!Array.isArray(tags) || tags.some(function (t) { return typeof t !== "string"; })) throwErr("invalid_pack", "pack.tags", "tags must be string array");
      ["assets", "tilesets", "themes", "theme_sets"].forEach(function (k) {
        var v = Object.prototype.hasOwnProperty.call(pack, k) ? pack[k] : [];
        if (!Array.isArray(v)) throwErr("invalid_pack", "pack." + k, "must be array");
      });
      var assetsRaw = Object.prototype.hasOwnProperty.call(pack, "assets") ? pack.assets : [];
      var tilesetsRaw = Object.prototype.hasOwnProperty.call(pack, "tilesets") ? pack.tilesets : [];
      var themesRaw = Object.prototype.hasOwnProperty.call(pack, "themes") ? pack.themes : [];
      var themeSetsRaw = Object.prototype.hasOwnProperty.call(pack, "theme_sets") ? pack.theme_sets : [];
      var tmpAssets = {}; var tmpTilesets = {}; var tmpThemes = {};
      assetsRaw.forEach(function (a, i) {
        var na = validateAsset(a, strict);
        if (tmpAssets[na.id] || Object.prototype.hasOwnProperty.call(this.assets, na.id)) throwErr("duplicate_asset", "assets[" + i + "].id", "duplicate asset: " + na.id);
        tmpAssets[na.id] = na;
      }, this);
      var lookupAssets = {}; Object.keys(this.assets).forEach(function (k) { lookupAssets[k] = this.assets[k]; }, this);
      Object.keys(tmpAssets).forEach(function (k) { lookupAssets[k] = tmpAssets[k]; });
      tilesetsRaw.forEach(function (t, i) {
        var nt = validateTileset(t, lookupAssets, strict);
        if (tmpTilesets[nt.id] || Object.prototype.hasOwnProperty.call(this.tilesets, nt.id)) throwErr("duplicate_tileset", "tilesets[" + i + "].id", "duplicate tileset: " + nt.id);
        tmpTilesets[nt.id] = nt;
      }, this);
      var lookupTilesets = {}; Object.keys(this.tilesets).forEach(function (k) { lookupTilesets[k] = this.tilesets[k]; }, this);
      Object.keys(tmpTilesets).forEach(function (k) { lookupTilesets[k] = tmpTilesets[k]; });
      themesRaw.forEach(function (th, i) {
        var nth = validateTheme(th, lookupAssets, lookupTilesets, strict);
        if (tmpThemes[nth.id] || Object.prototype.hasOwnProperty.call(this.themes, nth.id)) throwErr("duplicate_theme", "themes[" + i + "].id", "duplicate theme: " + nth.id);
        tmpThemes[nth.id] = nth;
      }, this);
      var tmpThemeSets = {};
      themeSetsRaw.forEach(function (st, i) {
        var sp = "theme_sets[" + i + "]";
        if (!isPlainObj(st)) throwErr("invalid_theme_set", sp, "theme_set must be object");
        checkKeys(st, THEME_SET_KEYS, strict, "invalid_theme_set", sp);
        var sid2 = st.id;
        if (!isNonemptyStr(sid2)) throwErr("invalid_theme_set", sp + ".id", "id must be non-empty string");
        if (hasOwn(tmpThemeSets, sid2) || hasOwn(this.theme_sets, sid2)) throwErr("duplicate_theme_set", sp + ".id", "duplicate theme_set: " + sid2);
        var sname = hasOwn(st, "name") ? st.name : "";
        if (typeof sname !== "string") throwErr("invalid_theme_set", sp + ".name", "name must be string");
        var sthemes = st.themes;
        if (!isPlainObj(sthemes) || Object.keys(sthemes).length === 0) throwErr("invalid_theme_set", sp + ".themes", "themes must be non-empty object");
        var normThemes = {};
        Object.keys(sthemes).forEach(function (key_) {
          if (!isNonemptyStr(key_)) throwErr("invalid_theme_set", sp + ".themes", "key must be non-empty string");
          var themeId_ = sthemes[key_];
          if (!isNonemptyStr(themeId_)) throwErr("invalid_theme_set", sp + ".themes." + key_, "theme id must be non-empty string");
          if (!hasOwn(tmpThemes, themeId_)) {
            if (hasOwn(this.themes, themeId_)) throwErr("theme_not_in_pack", sp + ".themes." + key_, "theme not in this pack");
            throwErr("unknown_theme", sp + ".themes." + key_, "unknown theme: " + themeId_);
          }
          normThemes[key_] = themeId_;
        }, this);
        var defaultKey = hasOwn(st, "default") ? st.default : Object.keys(normThemes)[0];
        if (!isNonemptyStr(defaultKey) || !hasOwn(normThemes, defaultKey)) throwErr("invalid_theme_set", sp + ".default", "default must be a key in themes");
        tmpThemeSets[sid2] = { id: sid2, name: sname, themes: normThemes, default: defaultKey };
      }, this);
      if (Object.keys(this.packs).length + 1 > this.config.max_packs) throwErr("registry_limit_reached", "max_packs", "packs limit reached");
      if (Object.keys(this.assets).length + Object.keys(tmpAssets).length > this.config.max_assets) throwErr("registry_limit_reached", "max_assets", "assets limit reached");
      if (Object.keys(this.tilesets).length + Object.keys(tmpTilesets).length > this.config.max_tilesets) throwErr("registry_limit_reached", "max_tilesets", "tilesets limit reached");
      if (Object.keys(this.themes).length + Object.keys(tmpThemes).length > this.config.max_themes) throwErr("registry_limit_reached", "max_themes", "themes limit reached");
      var stored = {
        schema: PACK_SCHEMA, id: pid, name: name, version: version, license: license_,
        assets: assetsRaw.map(function (a) { return clone(tmpAssets[a.id]); }),
        tilesets: tilesetsRaw.map(function (t) { return clone(tmpTilesets[t.id]); }),
        themes: themesRaw.map(function (th) { return clone(tmpThemes[th.id]); }),
        theme_sets: themeSetsRaw.map(function (s) { return clone(tmpThemeSets[s.id]); }),
        meta: clone(meta), tags: tags.slice()
      };
      this.packs[pid] = stored;
      var self = this;
      Object.keys(tmpAssets).forEach(function (k) { self.assets[k] = clone(tmpAssets[k]); });
      Object.keys(tmpTilesets).forEach(function (k) { self.tilesets[k] = clone(tmpTilesets[k]); });
      Object.keys(tmpThemes).forEach(function (k) { self.themes[k] = clone(tmpThemes[k]); self.theme_pack[k] = pid; });
      Object.keys(tmpThemeSets).forEach(function (k) { var sd = clone(tmpThemeSets[k]); sd.pack_id = pid; self.theme_sets[k] = sd; });
      this._bump();
      this._emit("pack_registered", { pack_id: pid, name: name, asset_count: Object.keys(tmpAssets).length, tileset_count: Object.keys(tmpTilesets).length, theme_count: Object.keys(tmpThemes).length });
      return r6({ pack_id: pid, name: name, version: version, license: license_, asset_count: Object.keys(tmpAssets).length, tileset_count: Object.keys(tmpTilesets).length, theme_count: Object.keys(tmpThemes).length, revision: this.revision });
    } catch (e) {
      if (e instanceof SceneArtError) return e.toDict();
      throw e;
    }
  };
  SceneArtSystem.prototype.register_pack = function (p) { return this.registerPack(p); };

  SceneArtSystem.prototype.unregisterPack = function (packId) {
    try {
      if (!isNonemptyStr(packId) || !Object.prototype.hasOwnProperty.call(this.packs, packId)) throwErr("unknown_pack", "pack_id", "unknown pack: " + packId);
      var self = this;
      Object.keys(this.binding).forEach(function (sid) {
        if (self.binding[sid].pack_id === packId) throwErr("pack_in_use", "pack_id", "pack in use by " + sid);
      });
      var p = this.packs[packId];
      var ra = 0, rt = 0, rh = 0;
      p.assets.forEach(function (a) { if (Object.prototype.hasOwnProperty.call(self.assets, a.id)) { delete self.assets[a.id]; ra += 1; } });
      p.tilesets.forEach(function (t) { if (Object.prototype.hasOwnProperty.call(self.tilesets, t.id)) { delete self.tilesets[t.id]; rt += 1; } });
      p.themes.forEach(function (th) { if (Object.prototype.hasOwnProperty.call(self.themes, th.id)) { delete self.themes[th.id]; rh += 1; } delete self.theme_pack[th.id]; });
      (p.theme_sets || []).forEach(function (st) { delete self.theme_sets[st.id]; });
      delete this.packs[packId];
      this._bump();
      this._emit("pack_unregistered", { pack_id: packId });
      return { pack_id: packId, removed_assets: ra, removed_tilesets: rt, removed_themes: rh, revision: this.revision };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.unregister_pack = function (id) { return this.unregisterPack(id); };

  SceneArtSystem.prototype.getPack = function (id) { return Object.prototype.hasOwnProperty.call(this.packs, id) ? r6(clone(this.packs[id])) : null; };
  SceneArtSystem.prototype.get_pack = function (id) { return this.getPack(id); };
  SceneArtSystem.prototype.listPacks = function () { var self = this; return Object.keys(this.packs).map(function (k) { return r6(clone(self.packs[k])); }); };
  SceneArtSystem.prototype.list_packs = function () { return this.listPacks(); };
  SceneArtSystem.prototype.getAsset = function (id) { return Object.prototype.hasOwnProperty.call(this.assets, id) ? r6(clone(this.assets[id])) : null; };
  SceneArtSystem.prototype.get_asset = function (id) { return this.getAsset(id); };
  SceneArtSystem.prototype.listAssets = function () { var self = this; return Object.keys(this.assets).map(function (k) { return r6(clone(self.assets[k])); }); };
  SceneArtSystem.prototype.list_assets = function () { return this.listAssets(); };
  SceneArtSystem.prototype.getTileset = function (id) { return Object.prototype.hasOwnProperty.call(this.tilesets, id) ? r6(clone(this.tilesets[id])) : null; };
  SceneArtSystem.prototype.get_tileset = function (id) { return this.getTileset(id); };
  SceneArtSystem.prototype.listTilesets = function () { var self = this; return Object.keys(this.tilesets).map(function (k) { return r6(clone(self.tilesets[k])); }); };
  SceneArtSystem.prototype.list_tilesets = function () { return this.listTilesets(); };
  SceneArtSystem.prototype.getTheme = function (id) {
    if (!Object.prototype.hasOwnProperty.call(this.themes, id)) return null;
    var out = clone(this.themes[id]);
    var map = {};
    out.tile_overrides.forEach(function (o) { map[o.key] = o.skip ? null : o.index; });
    out.tile_overrides = map;
    var byScene = {};
    Object.keys(out.tile_overrides_by_scene || {}).forEach(function (sk) {
      var m = {};
      out.tile_overrides_by_scene[sk].forEach(function (o) { m[o.key] = o.skip ? null : o.index; });
      byScene[sk] = m;
    });
    out.tile_overrides_by_scene = byScene;
    return r6(out);
  };
  SceneArtSystem.prototype.get_theme = function (id) { return this.getTheme(id); };
  SceneArtSystem.prototype.listThemes = function () { var self = this; return Object.keys(this.themes).map(function (k) { return self.getTheme(k); }); };
  SceneArtSystem.prototype.list_themes = function () { return this.listThemes(); };
  SceneArtSystem.prototype.getThemeSet = function (id) {
    if (!hasOwn(this.theme_sets, id)) return null;
    var out = clone(this.theme_sets[id]);
    delete out.pack_id;
    return r6(out);
  };
  SceneArtSystem.prototype.get_theme_set = function (id) { return this.getThemeSet(id); };
  SceneArtSystem.prototype.listThemeSets = function (packId) {
    var self = this, out = [];
    Object.keys(this.theme_sets).forEach(function (k) {
      if (packId !== undefined && packId !== null && self.theme_sets[k].pack_id !== packId) return;
      var d = clone(self.theme_sets[k]);
      delete d.pack_id;
      out.push(r6(d));
    });
    return out;
  };
  SceneArtSystem.prototype.list_theme_sets = function (packId) { return this.listThemeSets(packId); };
  SceneArtSystem.prototype.resolveThemeSet = function (setId, key) {
    try {
      if (!isNonemptyStr(setId) || !hasOwn(this.theme_sets, setId)) throwErr("unknown_theme_set", "set_id", "unknown theme_set: " + setId);
      var st = this.theme_sets[setId];
      if (key === undefined || key === null) key = st.default;
      if (!isNonemptyStr(key) || !hasOwn(st.themes, key)) throwErr("unknown_theme_key", "key", "unknown theme key: " + key);
      return { ok: true, set_id: setId, key: key, theme_id: st.themes[key], pack_id: st.pack_id };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.resolve_theme_set = function (a, b) { return this.resolveThemeSet(a, b); };
  SceneArtSystem.prototype.applyThemeSet = function (sceneId, setId, key) {
    try {
      if (!isNonemptyStr(sceneId) || !hasOwn(this.binding, sceneId)) throwErr("unknown_scene_binding", "scene_id", "scene not bound");
      var res = this.resolveThemeSet(setId, key);
      if (res.error) return res;
      var b = this.binding[sceneId];
      if (res.pack_id !== b.pack_id) throwErr("theme_not_in_pack", "set_id", "theme_set belongs to another pack");
      if (res.theme_id === b.theme_id) return { ok: true, changed: false, scene_id: sceneId, pack_id: b.pack_id, theme_id: b.theme_id, set_id: setId, key: res.key };
      var rb = this.rebindScene(sceneId, { pack_id: res.pack_id, theme_id: res.theme_id });
      if (rb.error) return rb;
      return { ok: true, changed: true, scene_id: sceneId, pack_id: res.pack_id, theme_id: res.theme_id, set_id: setId, key: res.key, rebound: true };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.apply_theme_set = function (a, b, c) { return this.applyThemeSet(a, b, c); };
  SceneArtSystem.prototype.preloadPlan = function (packId) {
    var ids;
    if (packId !== undefined && packId !== null) {
      if (!isNonemptyStr(packId) || !hasOwn(this.packs, packId)) return errObj("unknown_pack", "pack_id", "unknown pack: " + packId);
      ids = this.packs[packId].assets.map(function (a) { return a.id; });
    } else ids = Object.keys(this.assets);
    var out = [], seen = {}, self = this;
    ids.forEach(function (aid) {
      if (seen[aid] || !hasOwn(self.assets, aid)) return;
      seen[aid] = true;
      var a = self.assets[aid];
      out.push({ asset_id: a.id, src: a.src, width: a.width, height: a.height, tags: a.tags.slice() });
    });
    return r6({ schema: PRELOAD_SCHEMA, pack_id: packId === undefined ? null : packId, asset_count: out.length, assets: out });
  };
  SceneArtSystem.prototype.preload_plan = function (p) { return this.preloadPlan(p); };
  SceneArtSystem.prototype.tick = function (dt) {
    try {
      if (!isNum(dt) || dt < 0) throwErr("invalid_dt", "dt", "dt must be finite number >= 0");
      if (dt > 0) { this.animation_time = r6(this.animation_time + dt); this._bump(); }
      return { ok: true, animation_time: r6(this.animation_time), revision: this.revision };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };

  SceneArtSystem.prototype._tileRectRaw = function (tilesetId, index) {
    if (!isNonemptyStr(tilesetId) || !Object.prototype.hasOwnProperty.call(this.tilesets, tilesetId)) throwErr("unknown_tileset", "tileset_id", "unknown tileset: " + tilesetId);
    if (!isInt(index) || index < 0 || index >= this.tilesets[tilesetId].count) throwErr("tile_out_of_range", "index", "tile index out of range");
    var ts = this.tilesets[tilesetId];
    var cell = ts.start + index;
    var col = cell % ts.columns;
    var row = Math.floor(cell / ts.columns);
    var x = ts.margin + col * (ts.tile_width + ts.spacing);
    var y = ts.margin + row * (ts.tile_height + ts.spacing);
    return { x: x, y: y, width: ts.tile_width, height: ts.tile_height };
  };
  SceneArtSystem.prototype.tileRect = function (tilesetId, index) {
    try { return r6(this._tileRectRaw(tilesetId, index)); }
    catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.tile_rect = function (a, b) { return this.tileRect(a, b); };

  SceneArtSystem.prototype._validateBindArgs = function (opts, includeScene) {
    var allowed = includeScene ? ["scene_id", "pack_id", "theme_id"] : ["pack_id", "theme_id"];
    if (!isPlainObj(opts) || (this.config.strict_unknown_fields && Object.keys(opts).some(function (k) { return allowed.indexOf(k) < 0; }))) throwErr("invalid_scene_binding", "options", "invalid binding options");
    var keys = includeScene ? ["scene_id", "pack_id", "theme_id"] : ["pack_id", "theme_id"];
    var out = {};
    keys.forEach(function (k) {
      var v = opts[k];
      if (!isNonemptyStr(v)) throwErr("invalid_scene_binding", k, "must be non-empty string");
      out[k] = v;
    });
    return out;
  };
  SceneArtSystem.prototype.bindScene = function (options) {
    try {
      var o = this._validateBindArgs(options, true);
      if (!Object.prototype.hasOwnProperty.call(this.packs, o.pack_id)) throwErr("unknown_pack", "pack_id", "unknown pack");
      if (!Object.prototype.hasOwnProperty.call(this.themes, o.theme_id)) throwErr("unknown_theme", "theme_id", "unknown theme");
      if (this.theme_pack[o.theme_id] !== o.pack_id) throwErr("theme_not_in_pack", "theme_id", "theme not in pack");
      if (Object.prototype.hasOwnProperty.call(this.binding, o.scene_id)) throwErr("scene_already_bound", "scene_id", "scene already bound");
      var b = { scene_id: o.scene_id, pack_id: o.pack_id, theme_id: o.theme_id };
      this.binding[b.scene_id] = b;
      this._bump();
      this._emit("scene_bound", { scene_id: b.scene_id, pack_id: b.pack_id, theme_id: b.theme_id, rebound: false });
      return { scene_id: b.scene_id, pack_id: b.pack_id, theme_id: b.theme_id };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.bind_scene = function (o) { return this.bindScene(o); };
  SceneArtSystem.prototype.rebindScene = function (sceneId, options) {
    try {
      if (!isNonemptyStr(sceneId)) throwErr("invalid_scene_binding", "scene_id", "scene_id must be non-empty string");
      var o = this._validateBindArgs(options, false);
      if (!Object.prototype.hasOwnProperty.call(this.binding, sceneId)) throwErr("unknown_scene_binding", "scene_id", "scene not bound");
      if (!Object.prototype.hasOwnProperty.call(this.packs, o.pack_id)) throwErr("unknown_pack", "pack_id", "unknown pack");
      if (!Object.prototype.hasOwnProperty.call(this.themes, o.theme_id)) throwErr("unknown_theme", "theme_id", "unknown theme");
      if (this.theme_pack[o.theme_id] !== o.pack_id) throwErr("theme_not_in_pack", "theme_id", "theme not in pack");
      var b = { scene_id: sceneId, pack_id: o.pack_id, theme_id: o.theme_id };
      this.binding[sceneId] = b;
      this._bump();
      this._emit("scene_bound", { scene_id: sceneId, pack_id: b.pack_id, theme_id: b.theme_id, rebound: true });
      return { scene_id: sceneId, pack_id: b.pack_id, theme_id: b.theme_id, rebound: true };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.rebind_scene = function (a, b) { return this.rebindScene(a, b); };
  SceneArtSystem.prototype.unbindScene = function (sceneId) {
    try {
      if (!isNonemptyStr(sceneId) || !Object.prototype.hasOwnProperty.call(this.binding, sceneId)) throwErr("unknown_scene_binding", "scene_id", "scene not bound");
      var b = this.binding[sceneId];
      delete this.binding[sceneId];
      this._bump();
      this._emit("scene_unbound", { scene_id: sceneId, pack_id: b.pack_id, theme_id: b.theme_id });
      return { scene_id: sceneId, pack_id: b.pack_id, theme_id: b.theme_id, unbound: true };
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.unbind_scene = function (id) { return this.unbindScene(id); };
  SceneArtSystem.prototype.getSceneBinding = function (sceneId) { return Object.prototype.hasOwnProperty.call(this.binding, sceneId) ? clone(this.binding[sceneId]) : null; };
  SceneArtSystem.prototype.get_scene_binding = function (id) { return this.getSceneBinding(id); };
  SceneArtSystem.prototype.listSceneBindings = function () { var self = this; return Object.keys(this.binding).map(function (k) { return clone(self.binding[k]); }); };
  SceneArtSystem.prototype.list_scene_bindings = function () { return this.listSceneBindings(); };

  SceneArtSystem.prototype._pickStyle = function (theme) {
    if (theme && theme.fallback) return normFallback(this.fallback_base, theme.fallback);
    return clone(this.fallback_base);
  };
  SceneArtSystem.prototype._fallbackBackgroundItem = function (scene, style, reason) {
    return {
      id: "bg:fallback", channel: "background", asset_id: null, source_rect: null,
      dest_rect: rect(0, 0, scene.width_px, scene.height_px), clip_rect: null,
      opacity: 1, tint: null, flip_x: false, flip_y: false, tile: null,
      fallback: { type: "rect", fill: style.background_fill, stroke: null, stroke_width: 0, width: scene.width_px, height: scene.height_px },
      fallback_reason: reason, always_visible: true, sort_order: 0
    };
  };
  SceneArtSystem.prototype._fallbackCellItem = function (scene, tx, ty, kind, style, reason) {
    var ts = scene.tile_size;
    if (kind === "obstacle") {
      return {
        id: "wall:" + tx + "," + ty, channel: "obstacle", asset_id: null, source_rect: null,
        dest_rect: rect(tx * ts, ty * ts, ts, ts), clip_rect: null, opacity: 1, tint: null,
        flip_x: false, flip_y: false, tile: null,
        fallback: { type: "rect", fill: style.wall_fill, stroke: style.wall_stroke, stroke_width: style.stroke_width, width: ts, height: ts },
        fallback_reason: reason, always_visible: false, sort_order: 0
      };
    }
    var fill = ((tx + ty) % 2 === 0) ? style.floor_even : style.floor_odd;
    return {
      id: "floor:" + tx + "," + ty, channel: "floor", asset_id: null, source_rect: null,
      dest_rect: rect(tx * ts, ty * ts, ts, ts), clip_rect: null, opacity: 1, tint: null,
      flip_x: false, flip_y: false, tile: null,
      fallback: { type: "rect", fill: fill, stroke: null, stroke_width: 0, width: ts, height: ts },
      fallback_reason: reason, always_visible: false, sort_order: 0
    };
  };
  SceneArtSystem.prototype._fallbackGrid = function (scene, style, reason) {
    var floors = [], obstacles = [];
    for (var ty = 0; ty < scene.height; ty++) {
      for (var tx = 0; tx < scene.width; tx++) {
        floors.push(this._fallbackCellItem(scene, tx, ty, "floor", style, reason));
        if (scene.blocked_map[tx + "," + ty]) obstacles.push(this._fallbackCellItem(scene, tx, ty, "obstacle", style, reason));
      }
    }
    return [floors, obstacles];
  };
  SceneArtSystem.prototype._resolveCellRef = function (raw, aliases, ts, animMap) {
    if (raw === null || raw === undefined) return null;
    var val = null;
    if (isInt(raw)) val = raw;
    else if (typeof raw === "string") {
      var s = raw.trim();
      if (s === "" || s === "empty" || s === "-1" || isDigits(s)) return null;
      if (hasOwn(aliases, s)) val = aliases[s];
      else if (s.charAt(0) === "@" && hasOwn(animMap, s.slice(1))) return s;
      else return null;
    } else return null;
    if (typeof val === "string") {
      if (val.charAt(0) === "@" && hasOwn(animMap, val.slice(1))) return val;
      return null;
    }
    if (isInt(val) && val >= 0 && val < ts.count) return val;
    return null;
  };
  SceneArtSystem.prototype._resolveAnimTime = function (resolved, animMap, timeUsed) {
    if (typeof resolved === "string") {
      var anim = animMap[resolved.slice(1)];
      var frames = anim.frames;
      var step = Math.floor(Math.max(0, timeUsed) / anim.frame_duration + 1e-9);
      var fi = anim.loop ? ((anim.start + step) % frames.length) : Math.min(anim.start + step, frames.length - 1);
      return [frames[fi], { animation_id: anim.id, animation_frame: fi }];
    }
    return [resolved, null];
  };
  SceneArtSystem.prototype._computeBackgroundItems = function (scene, bg, asset, style, idx, timeUsed, po) {
    var full = rect(0, 0, scene.width_px, scene.height_px);
    var r = bg.rect !== null ? bg.rect : full;
    if (r.x < -EPS || r.y < -EPS || r.x + r.width > scene.width_px + 1e-6 || r.y + r.height > scene.height_px + 1e-6) throwErr("invalid_theme", "backgrounds." + bg.id + ".rect", "background rect outside scene");
    var parallax = bg.parallax || null;
    var offsetX = 0, offsetY = 0;
    if (parallax !== null) {
      offsetX = -(po.x * parallax.x_factor + timeUsed * parallax.scroll_x);
      offsetY = -(po.y * parallax.y_factor + timeUsed * parallax.scroll_y);
    }
    function makeBase() {
      return {
        id: "bg:" + bg.id, channel: "background", asset_id: null, source_rect: null,
        dest_rect: clone(r), clip_rect: null, opacity: bg.opacity, tint: clone(bg.tint),
        flip_x: false, flip_y: false, tile: null, fallback: null, fallback_reason: null,
        always_visible: bg.always_visible, sort_order: idx
      };
    }
    if (asset === null) {
      var base0 = makeBase();
      base0.fallback = { type: "rect", fill: style.background_fill, stroke: null, stroke_width: 0, width: r.width, height: r.height };
      base0.fallback_reason = "missing_asset";
      return [base0];
    }
    var aw = asset.width, ah = asset.height;
    var fit = bg.fit;
    if (aw === null || ah === null) {
      var baseU = makeBase();
      baseU.asset_id = asset.id; baseU.source_rect = null;
      if (parallax !== null) {
        baseU.dest_rect = rect(r.x + offsetX, r.y + offsetY, r.width, r.height);
        baseU.clip_rect = clone(r);
      }
      return [baseU];
    }
    if (fit === "nine_slice") {
      var ns = bg.nine_slice;
      var rw9 = r.width, rh9 = r.height;
      if (ns.left + ns.right > rw9 + 1e-6 || ns.top + ns.bottom > rh9 + 1e-6) throwErr("invalid_theme", "backgrounds." + bg.id + ".nine_slice", "nine_slice margins exceed background rect");
      var xs = [r.x, r.x + ns.left, r.x + rw9 - ns.right, r.x + rw9];
      var ys = [r.y, r.y + ns.top, r.y + rh9 - ns.bottom, r.y + rh9];
      var sws = [ns.left, aw - ns.left - ns.right, ns.right];
      var shs = [ns.top, ah - ns.top - ns.bottom, ns.bottom];
      var srcX = [0, ns.left, aw - ns.right];
      var srcY = [0, ns.top, ah - ns.bottom];
      var items9 = [], seq9 = 0;
      for (var ry = 0; ry < 3; ry++) {
        for (var rx = 0; rx < 3; rx++) {
          var it9 = makeBase();
          it9.id = "bg:" + bg.id + "#" + seq9;
          it9.asset_id = asset.id;
          it9.source_rect = rect(srcX[rx], srcY[ry], sws[rx], shs[ry]);
          it9.dest_rect = rect(xs[rx] + offsetX, ys[ry] + offsetY, xs[rx + 1] - xs[rx], ys[ry + 1] - ys[ry]);
          it9.clip_rect = clone(r);
          it9.sort_order = idx + seq9 * 0.001;
          items9.push(it9); seq9 += 1;
        }
      }
      return items9;
    }
    if (fit === "repeat" || fit === "repeat_x" || fit === "repeat_y") {
      var rwr = r.width, rhr = r.height;
      var itemsR = [], seqR = 0;
      function addTile(x, y, dw, dh) {
        if (x + dw <= r.x + EPS || x >= r.x + rwr - EPS || y + dh <= r.y + EPS || y >= r.y + rhr - EPS) return;
        var itr = makeBase();
        itr.id = "bg:" + bg.id + "#" + seqR;
        itr.asset_id = asset.id;
        itr.source_rect = rect(0, 0, aw, ah);
        itr.dest_rect = rect(x, y, dw, dh);
        itr.clip_rect = clone(r);
        itr.sort_order = idx + seqR * 0.001;
        itemsR.push(itr); seqR += 1;
      }
      if (fit === "repeat") {
        var stepX = aw, stepY = ah;
        var x0 = r.x + posMod(offsetX, stepX) - stepX;
        var y0 = r.y + posMod(offsetY, stepY) - stepY;
        for (var yy = y0; yy < r.y + rhr - EPS; yy += stepY) {
          for (var xx = x0; xx < r.x + rwr - EPS; xx += stepX) addTile(xx, yy, aw, ah);
        }
      } else if (fit === "repeat_x") {
        var dwx = aw * (rhr / ah), dhx = rhr, stepXR = dwx;
        var x0r = r.x + posMod(offsetX, stepXR) - stepXR;
        for (var xxr = x0r; xxr < r.x + rwr - EPS; xxr += stepXR) addTile(xxr, r.y + offsetY, dwx, dhx);
      } else {
        var dwy = rwr, dhy = ah * (rwr / aw), stepYR = dhy;
        var y0r = r.y + posMod(offsetY, stepYR) - stepYR;
        for (var yyr = y0r; yyr < r.y + rhr - EPS; yyr += stepYR) addTile(r.x + offsetX, yyr, dwy, dhy);
      }
      return itemsR;
    }
    var base = makeBase();
    base.asset_id = asset.id;
    base.source_rect = rect(0, 0, aw, ah);
    var rw = r.width, rh = r.height;
    var dest, clip;
    if (fit === "stretch") { dest = clone(r); clip = null; }
    else if (fit === "cover") {
      var scale = Math.max(rw / aw, rh / ah);
      var dw = aw * scale, dh = ah * scale;
      dest = rect(r.x + (rw - dw) / 2, r.y + (rh - dh) / 2, dw, dh); clip = clone(r);
    } else if (fit === "contain") {
      var scale2 = Math.min(rw / aw, rh / ah);
      var dw2 = aw * scale2, dh2 = ah * scale2;
      dest = rect(r.x + (rw - dw2) / 2, r.y + (rh - dh2) / 2, dw2, dh2); clip = null;
    } else {
      dest = rect(r.x + (rw - aw) / 2, r.y + (rh - ah) / 2, aw, ah); clip = clone(r);
    }
    if (parallax !== null) {
      dest = rect(dest.x + offsetX, dest.y + offsetY, dest.width, dest.height);
      clip = clone(r);
    }
    base.dest_rect = dest; base.clip_rect = clip;
    return [base];
  };

  SceneArtSystem.prototype._intersects = function (a, b) {
    return a.x <= b.x + b.width + EPS && a.x + a.width >= b.x - EPS && a.y <= b.y + b.height + EPS && a.y + a.height >= b.y - EPS;
  };

SceneArtSystem.prototype.buildDrawList = function (sceneRaw, options) {
    try {
      var self = this;
      var strict = self.config.strict_unknown_fields;
      var scene = validateScene(sceneRaw, strict);
      if (options === undefined || options === null) options = {};
      if (!isPlainObj(options)) throwErr("invalid_option", "options", "options must be object");
      if (strict) Object.keys(options).forEach(function (k) { if (["visible_rect", "time", "parallax_offset"].indexOf(k) < 0) throwErr("invalid_option", "options." + k, "unknown option"); });
      var vis = hasOwn(options, "visible_rect") ? options.visible_rect : null;
      if (vis !== null) {
        if (!isPlainObj(vis) || Object.keys(vis).length !== 4 || !isNum(vis.x) || !isNum(vis.y) || !isNum(vis.width) || !isNum(vis.height) || vis.width <= 0 || vis.height <= 0) throwErr("invalid_option", "options.visible_rect", "invalid visible_rect");
        vis = { x: vis.x, y: vis.y, width: vis.width, height: vis.height };
      }
      var timeUsed = self.animation_time;
      if (hasOwn(options, "time") && options.time !== null) {
        if (!isNum(options.time) || options.time < 0) throwErr("invalid_option", "options.time", "time must be finite number >= 0");
        timeUsed = options.time;
      }
      var po = { x: 0, y: 0 };
      if (hasOwn(options, "parallax_offset") && options.parallax_offset !== null) {
        var pv = options.parallax_offset;
        if (!isPlainObj(pv) || Object.keys(pv).length !== 2 || !isNum(pv.x) || !isNum(pv.y)) throwErr("invalid_option", "options.parallax_offset", "parallax_offset must be {x,y} finite numbers");
        po = { x: pv.x, y: pv.y };
      }
      var binding = hasOwn(self.binding, scene.id) ? self.binding[scene.id] : null;
      var items = [], reasons = [], packId = null, themeId = null, autoCount = 0, animCount = 0;
      if (binding === null) {
        var style0 = self.fallback_base;
        var fl0 = self._fallbackGrid(scene, style0, "placeholder_binding");
        items = [self._fallbackBackgroundItem(scene, style0, "placeholder_binding")].concat(fl0[0], fl0[1]);
        reasons = ["placeholder_binding"];
      } else {
        packId = binding.pack_id; themeId = binding.theme_id;
        var pack = hasOwn(self.packs, packId) ? self.packs[packId] : null;
        var theme = hasOwn(self.themes, themeId) ? self.themes[themeId] : null;
        if (pack === null) {
          var style1 = self.fallback_base;
          var fl1 = self._fallbackGrid(scene, style1, "missing_pack");
          items = [self._fallbackBackgroundItem(scene, style1, "missing_pack")].concat(fl1[0], fl1[1]);
          reasons = ["missing_pack"];
        } else if (theme === null) {
          var style2 = self.fallback_base;
          var fl2 = self._fallbackGrid(scene, style2, "missing_theme");
          items = [self._fallbackBackgroundItem(scene, style2, "missing_theme")].concat(fl2[0], fl2[1]);
          reasons = ["missing_theme"];
        } else {
          var style = self._pickStyle(theme);
          if (theme.border.enabled && theme.border.width > Math.min(scene.width, scene.height) / 2) throwErr("invalid_scene", "scene", "border.width exceeds half of scene");
          var ts = hasOwn(self.tilesets, theme.tileset_id) ? self.tilesets[theme.tileset_id] : null;
          var tsAsset = ts === null ? null : (hasOwn(self.assets, ts.asset_id) ? self.assets[ts.asset_id] : null);
          var animMap = {};
          if (ts !== null) (ts.animations || []).forEach(function (a) { animMap[a.id] = a; });
          var backgrounds = [];
          theme.backgrounds.forEach(function (bg, i) {
            var asset = hasOwn(self.assets, bg.asset_id) ? self.assets[bg.asset_id] : null;
            var bis = self._computeBackgroundItems(scene, bg, asset, style, i, timeUsed, po);
            bis.forEach(function (bi) {
              if (bi.fallback_reason) reasons.push(bi.fallback_reason);
              backgrounds.push(bi);
            });
          });
          var floorItems = [], obstacleItems = [], floorDecor = [], overlayItems = [], lightingItems = [];
          var gridReason = null;
          if (ts === null) gridReason = "missing_tileset";
          else if (tsAsset === null) gridReason = "missing_asset";
          if (gridReason) {
            var flg = self._fallbackGrid(scene, style, gridReason);
            floorItems = floorItems.concat(flg[0]); obstacleItems = obstacleItems.concat(flg[1]);
            reasons.push(gridReason);
          } else {
            var aliases = theme.tile_aliases;
            var wallIdx = theme.tiles.wall;
            var border = theme.border;
            var overrides = {};
            theme.tile_overrides.forEach(function (o) { overrides[o.key] = o; });
            var byScene = theme.tile_overrides_by_scene || {};
            (byScene["*"] || []).forEach(function (o) { overrides[o.key] = o; });
            (byScene[scene.id] || []).forEach(function (o) { overrides[o.key] = o; });
            var autoRules = theme.auto_tile_rules || [];
            var tilesFlat = scene.tiles;
            var sw = scene.width, sh = scene.height;
            var cells = [], baseKinds = [];
            for (var ki = 0; ki < sh; ki++) { var brow = []; for (var kj = 0; kj < sw; kj++) brow.push(null); baseKinds.push(brow); }
            for (var ty = 0; ty < sh; ty++) {
              for (var tx = 0; tx < sw; tx++) {
                var key = tx + "," + ty;
                var explicit = tilesFlat !== null;
                var raw = null, sourceKind = null, autoEligible = false;
                if (explicit) {
                  raw = tilesFlat[ty * sw + tx];
                  if (raw === null || raw === "empty" || raw === "-1") { cells.push(null); continue; }
                } else {
                  if (hasOwn(overrides, key)) {
                    var ov = overrides[key];
                    if (ov.skip) { cells.push(null); continue; }
                    raw = ov.index;
                  } else {
                    var inBorder = border.enabled && (tx < border.width || ty < border.width || tx >= sw - border.width || ty >= sh - border.width);
                    if (inBorder) { raw = border.tile; sourceKind = "obstacle"; }
                    else if (scene.blocked_map[key]) { raw = theme.tiles.wall; sourceKind = "obstacle"; }
                    else { raw = theme.tiles.floor; sourceKind = "floor"; }
                    autoEligible = true;
                  }
                }
                var resolved = self._resolveCellRef(raw, aliases, ts, animMap);
                var valid = resolved !== null;
                var kind = (sourceKind === "obstacle" || scene.blocked_map[key] || (valid && isInt(resolved) && resolved === wallIdx)) ? "obstacle" : "floor";
                baseKinds[ty][tx] = kind;
                cells.push({ tx: tx, ty: ty, raw: raw, source_kind: sourceKind, auto_eligible: autoEligible, kind: kind, resolved: resolved, valid: valid });
              }
            }
            if (autoRules.length) {
              var dirs = [[0, -1, 1], [1, 0, 2], [0, 1, 4], [-1, 0, 8]];
              for (var cai = 0; cai < cells.length; cai++) {
                var ac = cells[cai];
                if (ac === null || !ac.auto_eligible) continue;
                var target = ac.kind === "obstacle" ? "wall" : "floor";
                var rule = null;
                for (var rri = 0; rri < autoRules.length; rri++) { if (autoRules[rri].target === target) { rule = autoRules[rri]; break; } }
                if (rule === null) continue;
                var mask = 0;
                for (var di = 0; di < dirs.length; di++) {
                  var nx = ac.tx + dirs[di][0], ny = ac.ty + dirs[di][1], bit = dirs[di][2];
                  var match;
                  if (nx < 0 || nx >= sw || ny < 0 || ny >= sh) match = rule.out_of_bounds_matches;
                  else {
                    var nk = baseKinds[ny][nx];
                    match = nk === null ? false : (target === "wall" ? nk === "obstacle" : nk === "floor");
                  }
                  if (match) mask |= bit;
                }
                var mkey = String(mask);
                var ref = hasOwn(rule.tiles, mkey) ? rule.tiles[mkey] : rule.default;
                if (ref === null || ref === undefined) ref = ac.raw;
                ac.raw = ref;
                ac.resolved = self._resolveCellRef(ref, aliases, ts, animMap);
                ac.valid = ac.resolved !== null;
                if (ac.valid) autoCount += 1;
              }
            }
            for (var ci = 0; ci < cells.length; ci++) {
              var cell = cells[ci];
              if (cell === null) continue;
              var ctx = cell.tx, cty = cell.ty, ckind = cell.kind, cres = cell.resolved;
              if (cell.valid && cres !== null) {
                var rt = self._resolveAnimTime(cres, animMap, timeUsed);
                var idxTile = rt[0], animMeta = rt[1];
                if (animMeta !== null) animCount += 1;
                var srcRect = self._tileRectRaw(ts.id, idxTile);
                var tsz = scene.tile_size;
                var tileInfo = { tx: ctx, ty: cty, index: idxTile };
                if (animMeta !== null) { tileInfo.animation_id = animMeta.animation_id; tileInfo.animation_frame = animMeta.animation_frame; }
                var it = {
                  id: (ckind === "obstacle" ? "wall:" : "floor:") + ctx + "," + cty,
                  channel: ckind, asset_id: ts.asset_id, source_rect: srcRect,
                  dest_rect: rect(ctx * tsz, cty * tsz, tsz, tsz), clip_rect: null, opacity: 1,
                  tint: null, flip_x: false, flip_y: false, tile: tileInfo,
                  fallback: null, fallback_reason: null, always_visible: false, sort_order: 0
                };
                if (ckind === "obstacle") obstacleItems.push(it); else floorItems.push(it);
              } else {
                var reason = "tile_out_of_range";
                var fit = self._fallbackCellItem(scene, ctx, cty, ckind, style, reason);
                reasons.push(reason);
                if (ckind === "obstacle") obstacleItems.push(fit); else floorItems.push(fit);
              }
            }
          }
          // decorations
          var decList = hasOwn(theme.decorations, scene.id) ? theme.decorations[scene.id] : (hasOwn(theme.decorations, "*") ? theme.decorations["*"] : []);
          decList.forEach(function (d, dIdx) {
            var w = d.width, h = d.height;
            var srcRect = null, assetId = null, fbReason = null, fb = null;
            if (d.asset_id !== null) {
              var asset = hasOwn(self.assets, d.asset_id) ? self.assets[d.asset_id] : null;
              if (asset === null) fbReason = "missing_asset";
              else {
                assetId = asset.id;
                var sw2 = asset.width, sh2 = asset.height;
                w = w !== null ? w : sw2; h = h !== null ? h : sh2;
                srcRect = (sw2 !== null && sh2 !== null) ? rect(0, 0, sw2, sh2) : null;
                if (srcRect === null && d.width === null) fbReason = "missing_asset";
              }
            } else {
              var tsd = hasOwn(self.tilesets, d.tileset_id) ? self.tilesets[d.tileset_id] : null;
              if (tsd === null) fbReason = "missing_tileset";
              else {
                var a2 = hasOwn(self.assets, tsd.asset_id) ? self.assets[tsd.asset_id] : null;
                if (a2 === null) fbReason = "missing_asset";
                else {
                  assetId = tsd.asset_id;
                  srcRect = self._tileRectRaw(tsd.id, d.tile_index);
                  w = w !== null ? w : tsd.tile_width; h = h !== null ? h : tsd.tile_height;
                }
              }
            }
            var dest;
            if (fbReason) {
              var fw = w !== null ? w : 32, fh = h !== null ? h : 32;
              dest = rect(d.x - fw * d.anchor.x, d.y - fh * d.anchor.y, fw, fh);
              fb = { type: "rect", fill: style.wall_fill, stroke: style.wall_stroke, stroke_width: style.stroke_width, width: fw, height: fh };
              assetId = null; srcRect = null; reasons.push(fbReason);
            } else {
              dest = rect(d.x - w * d.anchor.x, d.y - h * d.anchor.y, w, h);
            }
            var item = {
              id: "decor:" + d.id, channel: d.channel, asset_id: assetId, source_rect: srcRect,
              dest_rect: dest, clip_rect: null, opacity: d.opacity, tint: clone(d.tint),
              flip_x: d.flip_x, flip_y: d.flip_y, tile: null, fallback: fb,
              fallback_reason: fbReason, always_visible: d.always_visible, sort_order: d.sort_order, _seq: dIdx
            };
            if (d.channel === "floor_decor") floorDecor.push(item); else overlayItems.push(item);
          });
          // overlays
          var ovList = hasOwn(theme.overlays, scene.id) ? theme.overlays[scene.id] : (hasOwn(theme.overlays, "*") ? theme.overlays["*"] : []);
          ovList.forEach(function (o, oIdx) {
            overlayItems.push({
              id: "overlay:" + o.id, channel: "overlay", asset_id: null, source_rect: null,
              dest_rect: rect(o.x, o.y, o.width, o.height), clip_rect: null, opacity: o.opacity,
              tint: null, flip_x: false, flip_y: false, tile: null,
              fallback: { type: "rect", fill: o.fill, stroke: o.stroke, stroke_width: o.stroke_width, width: o.width, height: o.height },
              fallback_reason: null, always_visible: o.always_visible, sort_order: o.sort_order, _seq: decList.length + oIdx
            });
          });
          // lighting masks (P1)
          var lightList = hasOwn(theme.lighting_masks, scene.id) ? theme.lighting_masks[scene.id] : (hasOwn(theme.lighting_masks, "*") ? theme.lighting_masks["*"] : []);
          lightList.forEach(function (l, lIdx) {
            var lw = l.width, lh = l.height;
            var lAsset = hasOwn(self.assets, l.asset_id) ? self.assets[l.asset_id] : null;
            var lAssetId = null, lSrc = null, lFbReason = null, lFb = null, lDest;
            if (lAsset === null) {
              lFbReason = "missing_asset"; reasons.push(lFbReason);
              var lfw = lw !== null ? lw : 32, lfh = lh !== null ? lh : 32;
              lDest = rect(l.x - lfw * l.anchor.x, l.y - lfh * l.anchor.y, lfw, lfh);
              lFb = { type: "rect", fill: "rgba(0,0,0,0.35)", stroke: null, stroke_width: 0, width: lfw, height: lfh };
            } else {
              lAssetId = lAsset.id;
              var lsw = lAsset.width, lsh = lAsset.height;
              lw = lw !== null ? lw : lsw; lh = lh !== null ? lh : lsh;
              lSrc = (lsw !== null && lsh !== null) ? rect(0, 0, lsw, lsh) : null;
              lDest = rect(l.x - lw * l.anchor.x, l.y - lh * l.anchor.y, lw, lh);
            }
            lightingItems.push({
              id: "light:" + l.id, channel: "lighting", asset_id: lAssetId, source_rect: lSrc,
              dest_rect: lDest, clip_rect: null, opacity: l.opacity, tint: null, flip_x: false, flip_y: false,
              tile: null, fallback: lFb, fallback_reason: lFbReason, always_visible: l.always_visible,
              sort_order: l.sort_order, mask: { kind: l.kind, blend: l.blend }, _seq: lIdx
            });
          });
          function cmp(a, b) { return a.sort_order === b.sort_order ? a._seq - b._seq : a.sort_order - b.sort_order; }
          floorDecor.sort(cmp); overlayItems.sort(cmp); lightingItems.sort(cmp);
          floorDecor.concat(overlayItems, lightingItems).forEach(function (it) { delete it._seq; });
          items = backgrounds.concat(floorItems, floorDecor, obstacleItems, overlayItems, lightingItems);
        }
      }
      var fbReasonTop = null;
      for (var ri = 0; ri < FALLBACK_REASON_ORDER.length; ri++) {
        if (reasons.indexOf(FALLBACK_REASON_ORDER[ri]) >= 0) { fbReasonTop = FALLBACK_REASON_ORDER[ri]; break; }
      }
      var culled = 0;
      if (vis !== null) {
        var kept = [];
        items.forEach(function (it) {
          if (it.always_visible || self._intersects(it.dest_rect, vis)) kept.push(it);
          else culled += 1;
        });
        items = kept;
      }
      var summary = {
        total_items: items.length,
        background_items: items.filter(function (i) { return i.channel === "background"; }).length,
        floor_items: items.filter(function (i) { return i.channel === "floor"; }).length,
        floor_decor_items: items.filter(function (i) { return i.channel === "floor_decor"; }).length,
        obstacle_items: items.filter(function (i) { return i.channel === "obstacle"; }).length,
        overlay_items: items.filter(function (i) { return i.channel === "overlay"; }).length,
        lighting_items: items.filter(function (i) { return i.channel === "lighting"; }).length,
        auto_tiled_items: autoCount,
        animated_items: animCount,
        time: timeUsed,
        fallback_items: items.filter(function (i) { return i.fallback_reason !== null; }).length,
        culled_items: culled,
        visible_rect: clone(vis)
      };
      var view = r6({
        schema: VIEW_SCHEMA, schema_version: 1, module_id: MODULE_ID, version: VERSION,
        revision: self.revision, scene_id: scene.id, pack_id: packId, theme_id: themeId,
        tile_size: scene.tile_size, width_px: scene.width_px, height_px: scene.height_px,
        time: timeUsed, parallax_offset: clone(po),
        fallback_reason: fbReasonTop, items: items, summary: summary
      });
      self.last_build = clone(summary);
      if (fbReasonTop !== null) {
        var fbCount = items.filter(function (i) { return i.fallback_reason !== null; }).length;
        self._emit("fallback_used", { scene_id: scene.id, fallback_reason: fbReasonTop, fallback_items: fbCount });
      }
      return view;
    } catch (e) { if (e instanceof SceneArtError) return e.toDict(); throw e; }
  };
  SceneArtSystem.prototype.build_draw_list = function (s, o) { return this.buildDrawList(s, o); };

  SceneArtSystem.prototype.getSummary = function () {
    return r6({
      schema: "gameplug.scene_art_summary/1.0", module_id: MODULE_ID, version: VERSION, revision: this.revision,
      pack_count: Object.keys(this.packs).length, asset_count: Object.keys(this.assets).length,
      tileset_count: Object.keys(this.tilesets).length, theme_count: Object.keys(this.themes).length,
      theme_set_count: Object.keys(this.theme_sets).length, animation_time: this.animation_time,
      binding_count: Object.keys(this.binding).length, events_total: this.events_total,
      pending_events: this.events.length, dropped_events: this.dropped_events, last_build: clone(this.last_build)
    });
  };
  SceneArtSystem.prototype.get_summary = function () { return this.getSummary(); };
  SceneArtSystem.prototype.drainEvents = function () { var out = clone(this.events); this.events = []; return out; };
  SceneArtSystem.prototype.drain_events = function () { return this.drainEvents(); };
  SceneArtSystem.prototype.resetRuntime = function () {
    this.binding = {}; this.events = []; this.events_total = 0; this.dropped_events = 0;
    this.animation_time = 0; this.last_build = null; this.revision = 0;
  };
  SceneArtSystem.prototype.reset_runtime = function () { this.resetRuntime(); };
  SceneArtSystem.prototype.reset = function () {
    this.packs = {}; this.assets = {}; this.tilesets = {}; this.themes = {}; this.theme_pack = {}; this.theme_sets = {};
    this.resetRuntime();
  };

  function createSceneArt(config) { return new SceneArtSystem(config); }
  function create_scene_art(config) { return createSceneArt(config); }

  function demoPack() {
    return {
      schema: PACK_SCHEMA, id: "dungeon_stone_cc0", name: "三间地牢·石砖 CC0 素材包", version: "1.0.0", license: "CC0 1.0",
      tags: ["地牢", "像素", "CC0"],
      assets: [
        { id: "tileset_stone", src: "assets/0-tileset.png", width: 320, height: 192, tags: ["tileset", "cc0"] },
        { id: "bg_dungeon", src: "assets/1.png", width: 640, height: 480, tags: ["background", "cc0"] },
        { id: "prop_crate", src: "assets/prop_1.png", width: 30, height: 29, tags: ["prop", "cc0"] },
        { id: "prop_bottle", src: "assets/prop_10.png", width: 14, height: 13, tags: ["prop", "cc0"] }
      ],
      tilesets: [
        { id: "tileset_stone_16", asset_id: "tileset_stone", tile_width: 16, tile_height: 16, columns: 20, rows: 12, start: 0, count: 240, margin: 0, spacing: 0 }
      ],
      themes: [{
        id: "dungeon_stone", name: "地牢石砖", tileset_id: "tileset_stone_16",
        tiles: { floor: 43, wall: 10 },
        tile_aliases: { floor_base: 43, wall_base: 10 }, tile_overrides: {},
        border: { enabled: false, width: 1, tile: 10 },
        backgrounds: [{ id: "main", asset_id: "bg_dungeon", fit: "cover", always_visible: true }],
        decorations: {
          room_storage: [
            { id: "crate_near_chest", asset_id: "prop_crate", x: 248, y: 88, width: 30, height: 29, channel: "floor_decor", sort_order: 10 },
            { id: "bottle_b", asset_id: "prop_bottle", x: 300, y: 200, channel: "floor_decor", sort_order: 20 }
          ],
          "*": []
        },
        overlays: {
          room_elite: [{ id: "elite_tint", x: 0, y: 0, width: 512, height: 320, fill: "rgba(120,20,30,0.18)", always_visible: true }]
        },
        fallback: { background_fill: "#0a1222", floor_even: "#101b2f", floor_odd: "#0e182a", wall_fill: "#1b2942", wall_stroke: "#3e577b", stroke_width: 1 }
      }]
    };
  }
  function demoScene(sceneId) {
    sceneId = sceneId || "room_entry";
    var blocked = [[4, 1], [4, 2], [7, 3], [10, 5], [11, 5], [2, 7]];
    if (sceneId === "room_storage") blocked = [[1, 1], [2, 1], [7, 5], [8, 5], [12, 6], [13, 6]];
    else if (sceneId === "room_elite") blocked = [[5, 2], [6, 2], [9, 2], [10, 2], [7, 7], [8, 7]];
    return { id: sceneId, width: 16, height: 10, tile_size: 32, blocked_tiles: blocked };
  }
  function demoRun() {
    var s = createSceneArt();
    var reg = s.registerPack(demoPack());
    var b1 = s.bindScene({ scene_id: "room_entry", pack_id: "dungeon_stone_cc0", theme_id: "dungeon_stone" });
    var b2 = s.bindScene({ scene_id: "room_elite", pack_id: "dungeon_stone_cc0", theme_id: "dungeon_stone" });
    var entry = s.buildDrawList(demoScene("room_entry"));
    var elite = s.buildDrawList(demoScene("room_elite"), { visible_rect: { x: 0, y: 0, width: 256, height: 160 } });
    var unbound = s.buildDrawList({ id: "room_unbound", width: 4, height: 3, tile_size: 32, blocked_tiles: [[1, 1]] });
    var tr = [0, 43, 44, 239].map(function (i) { return s.tileRect("tileset_stone_16", i); });
    var events = s.drainEvents();
    return r6({
      register: reg, bind_entry: b1, bind_elite: b2, tile_rects: tr,
      entry_summary: entry.summary, entry_fallback: entry.fallback_reason,
      entry_ids_head: entry.items.slice(0, 4).map(function (x) { return x.id; }),
      entry_bg: entry.items[0],
      entry_wall_sample: entry.items.filter(function (x) { return x.id === "wall:4,1"; })[0],
      elite_summary: elite.summary,
      elite_overlay: elite.items.filter(function (x) { return x.channel === "overlay"; }),
      unbound_summary: unbound.summary, unbound_fallback: unbound.fallback_reason,
      unbound_first: unbound.items[0],
      unbound_wall: unbound.items.filter(function (x) { return x.id === "wall:1,1"; })[0],
      events: events, summary: s.getSummary()
    });
  }

  function demoP1Pack() {
    var p = clone(demoPack());
    p.id = "dungeon_stone_cc0_p1";
    p.name = "三间地牢·石砖 CC0 素材包（P1 能力）";
    p.version = "1.1.0";
    p.tilesets[0].animations = [
      { id: "water_flow", frames: [43, 44, 45, 46], frame_duration: 0.25, loop: true, start: 0 }
    ];
    var day = {
      id: "dungeon_stone_p1", name: "地牢石砖 · P1 动态白昼", tileset_id: "tileset_stone_16",
      tiles: { floor: 43, wall: 161 },
      tile_aliases: { floor: 43, wall: 161, water: "@water_flow", corner: 160 },
      tile_overrides: {},
      tile_overrides_by_scene: { room_p1: { "4,4": "water", "5,4": "water" }, "*": { "1,5": "corner" } },
      auto_tile_rules: [{
        id: "wall_wang16", kind: "wang16", target: "wall", out_of_bounds_matches: false,
        tiles: { "0": 160, "1": 163, "2": 164, "3": 160, "4": 163, "5": 161, "6": 164, "7": 161, "8": 163, "9": 160, "10": 161, "11": 160, "12": 163, "13": 161, "14": 161, "15": 161 }
      }],
      border: { enabled: false, width: 1, tile: 161 },
      backgrounds: [
        { id: "main", asset_id: "bg_dungeon", fit: "cover", always_visible: true, parallax: { x_factor: 0.5, y_factor: 0.5, scroll_x: 4.0, scroll_y: 0.0 } },
        { id: "strip", asset_id: "prop_crate", fit: "repeat_x", rect: { x: 0, y: 0, width: 512, height: 32 }, opacity: 0.8 }
      ],
      decorations: { room_p1: [
        { id: "p1_crate", asset_id: "prop_crate", x: 248, y: 88, width: 30, height: 29, channel: "floor_decor", sort_order: 10 }
      ], "*": [] },
      overlays: {},
      lighting_masks: {},
      fallback: { background_fill: "#0a1222", floor_even: "#132139", floor_odd: "#0f1a2f", wall_fill: "#223554", wall_stroke: "#5a7da8", stroke_width: 1 }
    };
    var night = clone(day);
    night.id = "dungeon_stone_p1_night";
    night.name = "地牢石砖 · P1 动态夜晚";
    night.backgrounds[0].tint = "rgba(10,18,40,0.55)";
    night.lighting_masks = {
      room_p1: [{ id: "night_fog", asset_id: "bg_dungeon", x: 0, y: 0, width: 512, height: 320, opacity: 0.35, kind: "fog", blend: "multiply", always_visible: true, sort_order: 5 }]
    };
    p.themes = [day, night];
    p.theme_sets = [{ id: "dungeon_daynight", name: "地牢昼夜组", themes: { day: "dungeon_stone_p1", night: "dungeon_stone_p1_night" }, default: "day" }];
    return p;
  }
  function demoP1Scene() {
    return { id: "room_p1", width: 16, height: 10, tile_size: 32, blocked_tiles: [[2, 2], [3, 2], [3, 3], [10, 6], [11, 6], [11, 7], [12, 7]] };
  }
  function demoP1Run() {
    var s = createSceneArt();
    var reg = s.registerPack(demoP1Pack());
    var b1 = s.bindScene({ scene_id: "room_p1", pack_id: "dungeon_stone_cc0_p1", theme_id: "dungeon_stone_p1" });
    var t0 = s.tick(0.5);
    var v0 = s.buildDrawList(demoP1Scene(), { time: 0 });
    var v1 = s.buildDrawList(demoP1Scene(), { time: 0.75, parallax_offset: { x: 32, y: 16 } });
    var rs = s.resolveThemeSet("dungeon_daynight", "night");
    var ap = s.applyThemeSet("room_p1", "dungeon_daynight", "night");
    var v2 = s.buildDrawList(demoP1Scene(), { time: 0.75 });
    var preload = s.preloadPlan("dungeon_stone_cc0_p1");
    var ev = s.drainEvents();
    function byId(v, id) { return v.items.filter(function (x) { return x.id === id; })[0]; }
    function byChannel(v, ch) { return v.items.filter(function (x) { return x.channel === ch; })[0]; }
    return r6({
      register: reg, bind: b1, tick: t0,
      v0_summary: v0.summary, v0_auto_wall: byId(v0, "wall:2,2"),
      v1_summary: v1.summary, v1_water: byId(v1, "floor:4,4"),
      v1_bg: v1.items[0],
      resolve_night: rs, apply_night: ap, v2_summary: v2.summary,
      v2_light: byChannel(v2, "lighting"),
      theme_sets: s.listThemeSets(), preload: preload, events: ev, summary: s.getSummary()
    });
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, REQUIRES: REQUIRES, CONFIG_SCHEMA: CONFIG_SCHEMA,
    PACK_SCHEMA: PACK_SCHEMA, VIEW_SCHEMA: VIEW_SCHEMA, PRELOAD_SCHEMA: PRELOAD_SCHEMA, EPS: EPS, FIT_MODES: FIT_MODES,
    BLEND_MODES: BLEND_MODES, LIGHT_KINDS: LIGHT_KINDS,
    FALLBACK_REASON_ORDER: FALLBACK_REASON_ORDER, EVENT_TYPES: EVENT_TYPES, FAIL_REASONS: FAIL_REASONS,
    DEFAULT_FALLBACK: DEFAULT_FALLBACK, DEFAULT_CONFIG: DEFAULT_CONFIG,
    SceneArtError: SceneArtError, SceneArtSystem: SceneArtSystem,
    create_scene_art: create_scene_art, createSceneArt: createSceneArt,
    demo_pack: demoPack, demoPack: demoPack, demo_scene: demoScene, demoScene: demoScene,
    demo_run: demoRun, demoRun: demoRun,
    demo_p1_pack: demoP1Pack, demoP1Pack: demoP1Pack, demo_p1_scene: demoP1Scene, demoP1Scene: demoP1Scene,
    demo_p1_run: demoP1Run, demoP1Run: demoP1Run
  };
});