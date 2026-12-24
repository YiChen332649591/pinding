/* GM018 角色美术表现（角色与怪物素材绑定及帧动画通用模板）· v0.1.0 浏览器 / Node 共用核心（UMD 经典脚本）
 * 接口：IF-057 actor.art / IF-058 actor.art.view
 * 与 standard/python/main.py 同口径；请用 Node tests/test_actor_art_core.js --parity 核对。
 * 纯数据内核：不加载图片、不读真实时钟、不绘制、不做逻辑动作状态机 / 命中判定。
 */
(function (root, factory) {
  "use strict";
  var api = factory(root || globalThis);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM018Core = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:actor-art";
  var MODULE_CODE = "GM018";
  var MODULE_NAME = "角色美术表现（角色与怪物素材绑定及帧动画通用模板）";
  var VERSION = "0.1.0";
  var PROVIDES = ["actor.art", "actor.art.view"];
  var REQUIRES = [];

  var ART_CONFIG_SCHEMA = "gameplug.actor_art_config/1.0";
  var APPEARANCE_SCHEMA = "gameplug.actor_appearance/1.0";
  var ACTOR_ART_VIEW_SCHEMA = "gameplug.actor_art_view/1.0";

  var APPEARANCE_KINDS = ["player", "enemy", "npc", "other"];
  var LOOP_MODES = ["loop", "once_return", "once_hold"];
  var STYLE_SHAPES = ["circle", "rect"];
  var EVENT_TYPES = [
    "actor_bound", "actor_unbound", "state_changed", "clip_started",
    "frame_event", "clip_looped", "clip_finished"
  ];
  var FAIL_REASONS = [
    "invalid_config", "invalid_asset", "duplicate_asset", "unknown_asset", "asset_in_use",
    "invalid_appearance", "duplicate_appearance", "unknown_appearance", "appearance_in_use",
    "invalid_clip", "duplicate_clip", "unknown_clip", "frame_out_of_bounds",
    "invalid_state_map", "unknown_state", "invalid_actor", "duplicate_actor", "unknown_actor",
    "actor_dead", "transition_rejected", "invalid_option", "invalid_dt",
    "registry_limit_reached", "actor_limit_reached"
  ];

  var DEFAULT_CONFIG = {
    schema: ART_CONFIG_SCHEMA, default_state: "idle", max_events: 256,
    max_actors: 1024, max_registered: 512, strict_unknown_fields: true
  };
  var CONFIG_KEYS = [
    "schema", "default_state", "max_events", "max_actors",
    "max_registered", "strict_unknown_fields"
  ];
  var ASSET_KEYS = ["id", "src", "width", "height", "kind", "tags", "meta"];
  var APPEARANCE_KEYS = [
    "schema", "id", "name", "kind", "clips", "states", "default_state",
    "draw_size", "anchor", "fallback", "placeholder", "tags", "meta"
  ];
  var CLIP_KEYS = [
    "id", "asset_id", "frames", "grid", "single", "frame_width", "frame_height",
    "fps", "loop_mode", "next_state", "priority", "interruptible", "events", "meta"
  ];
  var GRID_KEYS = [
    "frame_width", "frame_height", "columns", "rows", "start", "count",
    "margin", "spacing", "order"
  ];
  var FRAME_KEYS = ["x", "y", "width", "height", "duration"];
  var FRAME_EVENT_KEYS = ["frame", "name", "payload"];
  var STATE_BINDING_KEYS = [
    "clip_id", "priority", "interruptible", "loop_mode", "next_state", "restart_on_enter"
  ];
  var STYLE_KEYS = [
    "shape", "radius", "width", "height", "fill", "stroke", "label", "label_color", "opacity"
  ];
  var BIND_KEYS = ["actor_id", "appearance_id", "placeholder", "initialState"];
  var REBIND_KEYS = ["appearance_id", "placeholder", "initialState"];
  var SET_STATE_KEYS = ["restart", "force", "speed"];
  var PLAY_CLIP_KEYS = ["restart", "force", "speed", "stateName"];
  var TRANSFORM_KEYS = ["scale", "flip_x", "flip_y", "opacity", "tint"];
  var FLASH_KEYS = ["color", "alpha", "duration"];

  var DEFAULT_STYLE = {
    shape: "circle", radius: 11, width: 22, height: 22, fill: "#8a94a6",
    stroke: null, label: null, label_color: "#ffffff", opacity: 1
  };
  var DEFAULT_ASSET_KIND = "image";
  var DEFAULT_CLIP_FPS = 8;
  var DEFAULT_LOOP_MODE = "loop";
  var DEFAULT_PRIORITY = 0;
  var DEFAULT_DEAD_PRIORITY = 100;
  var DEFAULT_ANCHOR = { x: 0.5, y: 0.5 };
  var DEFAULT_FLASH_COLOR = "#ffffff";
  var DEFAULT_FLASH_ALPHA = 0.8;
  var DEFAULT_FLASH_DURATION = 0.08;
  var EPS = 1e-9;

  function hasKey(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function isNumber(v) { return typeof v === "number" && Number.isFinite(v); }
  function isNonEmptyStr(v) { return typeof v === "string" && v.trim() !== ""; }
  function isInt(v) { return typeof v === "number" && Number.isInteger(v); }
  function clone(v) {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(clone);
    var out = {};
    Object.keys(v).forEach(function (k) { out[k] = clone(v[k]); });
    return out;
  }

  function ActorArtError(code, field, detail) {
    this.name = "ActorArtError";
    this.code = code;
    this.field = field === undefined ? null : field;
    this.detail = detail === undefined ? null : detail;
    var msg = code;
    if (this.field) msg += " (" + this.field + ")";
    if (this.detail) msg += ": " + this.detail;
    this.message = msg;
  }
  ActorArtError.prototype = Object.create(Error.prototype);
  ActorArtError.prototype.constructor = ActorArtError;

  function fail(code, extra) {
    var out = { ok: false, error: code };
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }
  function fromError(exc) {
    var extra = {};
    if (exc.field !== null && exc.field !== undefined) extra.field = exc.field;
    if (exc.detail !== null && exc.detail !== undefined) extra.detail = exc.detail;
    return fail(exc.code, extra);
  }

  function jsonClone(value, code, field, stack) {
    if (!stack) stack = [];
    if (value === null || typeof value === "boolean" || typeof value === "string") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new ActorArtError(code, field);
      return value;
    }
    if (Array.isArray(value)) {
      if (stack.indexOf(value) >= 0) throw new ActorArtError(code, field);
      stack.push(value);
      var arr = value.map(function (v, i) { return jsonClone(v, code, field + "[" + i + "]", stack); });
      stack.pop();
      return arr;
    }
    if (isObj(value)) {
      if (stack.indexOf(value) >= 0) throw new ActorArtError(code, field);
      stack.push(value);
      var out = {};
      Object.keys(value).forEach(function (k) {
        out[k] = jsonClone(value[k], code, field + "." + k, stack);
      });
      stack.pop();
      return out;
    }
    throw new ActorArtError(code, field);
  }

  function checkUnknown(raw, allowed, code, field) {
    Object.keys(raw).forEach(function (k) {
      if (allowed.indexOf(k) < 0) {
        throw new ActorArtError(code, field ? field + "." + k : k);
      }
    });
  }

  function normPositiveOrNull(value, code, field) {
    if (value === null || value === undefined) return null;
    if (!isNumber(value) || value <= 0) throw new ActorArtError(code, field);
    return value;
  }
  function normNonNegative(value, code, field, dflt) {
    if (value === undefined) return dflt;
    if (!isNumber(value) || value < 0) throw new ActorArtError(code, field);
    return value;
  }
  function normPositive(value, code, field, dflt) {
    if (value === undefined) return dflt;
    if (!isNumber(value) || value <= 0) throw new ActorArtError(code, field);
    return value;
  }
  function normBool(value, code, field, dflt) {
    if (value === undefined) return dflt;
    if (typeof value !== "boolean") throw new ActorArtError(code, field);
    return value;
  }
  function normPriority(value, code, field, dflt) {
    if (value === undefined) return dflt;
    if (!isInt(value) || value < 0 || value > 100) throw new ActorArtError(code, field);
    return value;
  }

  function normConfig(raw) {
    if (raw === undefined) raw = {};
    if (!isObj(raw)) throw new ActorArtError("invalid_config", "config");
    var strict = hasKey(raw, "strict_unknown_fields") ? raw.strict_unknown_fields : true;
    if (typeof strict !== "boolean") throw new ActorArtError("invalid_config", "strict_unknown_fields");
    if (strict) checkUnknown(raw, CONFIG_KEYS, "invalid_config", "");
    var schema = hasKey(raw, "schema") ? raw.schema : ART_CONFIG_SCHEMA;
    if (schema !== ART_CONFIG_SCHEMA) throw new ActorArtError("invalid_config", "schema");
    var defaultState = hasKey(raw, "default_state") ? raw.default_state : "idle";
    if (!isNonEmptyStr(defaultState)) throw new ActorArtError("invalid_config", "default_state");
    var out = { schema: schema, default_state: defaultState, strict_unknown_fields: strict };
    ["max_events", "max_actors", "max_registered"].forEach(function (key) {
      var v = hasKey(raw, key) ? raw[key] : DEFAULT_CONFIG[key];
      if (!isInt(v) || v < 1) throw new ActorArtError("invalid_config", key);
      out[key] = v;
    });
    return out;
  }

  function normStyle(raw, code, field, defaultLabel) {
    if (raw === null || raw === undefined) raw = {};
    if (!isObj(raw)) throw new ActorArtError(code, field);
    checkUnknown(raw, STYLE_KEYS, code, field);
    var shape = hasKey(raw, "shape") ? raw.shape : DEFAULT_STYLE.shape;
    if (STYLE_SHAPES.indexOf(shape) < 0) throw new ActorArtError(code, field + ".shape");
    var radius = normPositive(hasKey(raw, "radius") ? raw.radius : undefined, code, field + ".radius", DEFAULT_STYLE.radius);
    var width = normPositive(hasKey(raw, "width") ? raw.width : undefined, code, field + ".width", DEFAULT_STYLE.width);
    var height = normPositive(hasKey(raw, "height") ? raw.height : undefined, code, field + ".height", DEFAULT_STYLE.height);
    var fill = hasKey(raw, "fill") ? raw.fill : DEFAULT_STYLE.fill;
    if (!isNonEmptyStr(fill)) throw new ActorArtError(code, field + ".fill");
    var stroke = hasKey(raw, "stroke") ? raw.stroke : null;
    if (stroke !== null && !isNonEmptyStr(stroke)) throw new ActorArtError(code, field + ".stroke");
    var label;
    if (hasKey(raw, "label")) {
      label = raw.label;
      if (label !== null && typeof label !== "string") throw new ActorArtError(code, field + ".label");
    } else {
      label = defaultLabel;
    }
    var labelColor = hasKey(raw, "label_color") ? raw.label_color : DEFAULT_STYLE.label_color;
    if (!isNonEmptyStr(labelColor)) throw new ActorArtError(code, field + ".label_color");
    var opacity = hasKey(raw, "opacity") ? raw.opacity : DEFAULT_STYLE.opacity;
    if (!isNumber(opacity) || opacity < 0 || opacity > 1) throw new ActorArtError(code, field + ".opacity");
    return {
      shape: shape, radius: radius, width: width, height: height, fill: fill,
      stroke: stroke, label: label, label_color: labelColor, opacity: opacity
    };
  }

  function defaultStyle(label) {
    var s = clone(DEFAULT_STYLE);
    s.label = label;
    return s;
  }

  function normAsset(raw, strict) {
    if (!isObj(raw)) throw new ActorArtError("invalid_asset", "asset");
    if (strict) checkUnknown(raw, ASSET_KEYS, "invalid_asset", "");
    var id = raw.id;
    if (!isNonEmptyStr(id)) throw new ActorArtError("invalid_asset", "id");
    var src = raw.src;
    if (!isNonEmptyStr(src)) throw new ActorArtError("invalid_asset", "src");
    var width = normPositiveOrNull(hasKey(raw, "width") ? raw.width : null, "invalid_asset", "width");
    var height = normPositiveOrNull(hasKey(raw, "height") ? raw.height : null, "invalid_asset", "height");
    var kind = hasKey(raw, "kind") ? raw.kind : DEFAULT_ASSET_KIND;
    if (kind !== "image") throw new ActorArtError("invalid_asset", "kind");
    var tags = hasKey(raw, "tags") ? raw.tags : [];
    if (!Array.isArray(tags) || tags.some(function (t) { return typeof t !== "string"; })) {
      throw new ActorArtError("invalid_asset", "tags");
    }
    var meta = jsonClone(hasKey(raw, "meta") ? raw.meta : {}, "invalid_asset", "meta");
    if (!isObj(meta)) throw new ActorArtError("invalid_asset", "meta");
    return { id: id, src: src, width: width, height: height, kind: kind, tags: tags.slice(), meta: meta };
  }

  function normClip(raw, clipId, assets, strict) {
    var field = "clips." + String(clipId);
    if (!isNonEmptyStr(clipId)) throw new ActorArtError("invalid_clip", "clip_id");
    if (!isObj(raw)) throw new ActorArtError("invalid_clip", field);
    if (strict) checkUnknown(raw, CLIP_KEYS, "invalid_clip", field);
    var assetId = raw.asset_id;
    if (!isNonEmptyStr(assetId)) throw new ActorArtError("invalid_clip", field + ".asset_id");
    if (!assets.has(assetId)) throw new ActorArtError("unknown_asset", field + ".asset_id");
    var asset = assets.get(assetId);
    var fps = normPositive(hasKey(raw, "fps") ? raw.fps : undefined, "invalid_clip", field + ".fps", DEFAULT_CLIP_FPS);
    var loopMode = hasKey(raw, "loop_mode") ? raw.loop_mode : DEFAULT_LOOP_MODE;
    if (LOOP_MODES.indexOf(loopMode) < 0) throw new ActorArtError("invalid_clip", field + ".loop_mode");
    var priority = normPriority(hasKey(raw, "priority") ? raw.priority : undefined, "invalid_clip", field + ".priority", DEFAULT_PRIORITY);
    var interruptible = normBool(hasKey(raw, "interruptible") ? raw.interruptible : undefined, "invalid_clip", field + ".interruptible", true);
    var nextState = hasKey(raw, "next_state") ? raw.next_state : null;
    if (nextState !== null && !isNonEmptyStr(nextState)) throw new ActorArtError("invalid_clip", field + ".next_state");
    var meta = jsonClone(hasKey(raw, "meta") ? raw.meta : {}, "invalid_clip", field + ".meta");
    if (!isObj(meta)) throw new ActorArtError("invalid_clip", field + ".meta");
    var single = normBool(hasKey(raw, "single") ? raw.single : undefined, "invalid_clip", field + ".single", false);
    var hasFrames = hasKey(raw, "frames") && raw.frames !== null && raw.frames !== undefined;
    var hasGrid = hasKey(raw, "grid") && raw.grid !== null && raw.grid !== undefined;
    var hasFw = hasKey(raw, "frame_width") && raw.frame_width !== null && raw.frame_width !== undefined;
    var hasFh = hasKey(raw, "frame_height") && raw.frame_height !== null && raw.frame_height !== undefined;
    var frameDefs = [];
    if (single) {
      if (hasFrames || hasGrid) throw new ActorArtError("invalid_clip", field);
      if (hasFw !== hasFh) throw new ActorArtError("invalid_clip", field);
      var fw, fh;
      if (hasFw) {
        fw = normPositive(raw.frame_width, "invalid_clip", field + ".frame_width");
        fh = normPositive(raw.frame_height, "invalid_clip", field + ".frame_height");
      } else {
        if (asset.width === null || asset.height === null) throw new ActorArtError("invalid_clip", field);
        fw = asset.width; fh = asset.height;
      }
      if (asset.width !== null && fw > asset.width + EPS) throw new ActorArtError("frame_out_of_bounds", field);
      if (asset.height !== null && fh > asset.height + EPS) throw new ActorArtError("frame_out_of_bounds", field);
      frameDefs.push({ x: 0, y: 0, width: fw, height: fh, duration: null });
    } else {
      if (hasFw || hasFh) throw new ActorArtError("invalid_clip", field);
      if (hasFrames === hasGrid) throw new ActorArtError("invalid_clip", field);
      if (hasFrames) {
        var rawFrames = raw.frames;
        if (!Array.isArray(rawFrames) || rawFrames.length === 0) throw new ActorArtError("invalid_clip", field + ".frames");
        rawFrames.forEach(function (fr, i) {
          var ff = field + ".frames[" + i + "]";
          if (!isObj(fr)) throw new ActorArtError("invalid_clip", ff);
          if (strict) checkUnknown(fr, FRAME_KEYS, "invalid_clip", ff);
          var x = normNonNegative(hasKey(fr, "x") ? fr.x : undefined, "invalid_clip", ff + ".x", 0);
          var y = normNonNegative(hasKey(fr, "y") ? fr.y : undefined, "invalid_clip", ff + ".y", 0);
          var w = normPositive(hasKey(fr, "width") ? fr.width : undefined, "invalid_clip", ff + ".width");
          var h = normPositive(hasKey(fr, "height") ? fr.height : undefined, "invalid_clip", ff + ".height");
          var dur = hasKey(fr, "duration") ? fr.duration : null;
          if (dur !== null) {
            if (!isNumber(dur) || dur <= 0) throw new ActorArtError("invalid_clip", ff + ".duration");
          }
          if (asset.width !== null && (x < 0 || x + w > asset.width + EPS)) throw new ActorArtError("frame_out_of_bounds", ff);
          if (asset.height !== null && (y < 0 || y + h > asset.height + EPS)) throw new ActorArtError("frame_out_of_bounds", ff);
          frameDefs.push({ x: x, y: y, width: w, height: h, duration: dur });
        });
      } else {
        var grid = raw.grid;
        var gf = field + ".grid";
        if (!isObj(grid)) throw new ActorArtError("invalid_clip", gf);
        if (strict) checkUnknown(grid, GRID_KEYS, "invalid_clip", gf);
        var gfw = normPositive(hasKey(grid, "frame_width") ? grid.frame_width : undefined, "invalid_clip", gf + ".frame_width");
        var gfh = normPositive(hasKey(grid, "frame_height") ? grid.frame_height : undefined, "invalid_clip", gf + ".frame_height");
        var margin = normNonNegative(hasKey(grid, "margin") ? grid.margin : undefined, "invalid_clip", gf + ".margin", 0);
        var spacing = normNonNegative(hasKey(grid, "spacing") ? grid.spacing : undefined, "invalid_clip", gf + ".spacing", 0);
        var order = hasKey(grid, "order") ? grid.order : "row_major";
        if (order !== "row_major" && order !== "column_major") throw new ActorArtError("invalid_clip", gf + ".order");
        var start = hasKey(grid, "start") ? grid.start : 0;
        if (!isInt(start) || start < 0) throw new ActorArtError("invalid_clip", gf + ".start");
        var columns = hasKey(grid, "columns") ? grid.columns : undefined;
        if (columns === undefined || columns === null) {
          if (asset.width === null) throw new ActorArtError("invalid_clip", gf + ".columns");
          columns = Math.floor((asset.width - 2 * margin + spacing + EPS) / (gfw + spacing));
        } else if (!isInt(columns) || columns < 1) {
          throw new ActorArtError("invalid_clip", gf + ".columns");
        }
        var rows = hasKey(grid, "rows") ? grid.rows : undefined;
        if (rows === undefined || rows === null) {
          if (asset.height === null) throw new ActorArtError("invalid_clip", gf + ".rows");
          rows = Math.floor((asset.height - 2 * margin + spacing + EPS) / (gfh + spacing));
        } else if (!isInt(rows) || rows < 1) {
          throw new ActorArtError("invalid_clip", gf + ".rows");
        }
        if (columns < 1 || rows < 1) throw new ActorArtError("invalid_clip", gf);
        var total = columns * rows;
        var count = hasKey(grid, "count") ? grid.count : null;
        if (count === null || count === undefined) {
          count = total - start;
        } else if (!isInt(count)) {
          throw new ActorArtError("invalid_clip", gf + ".count");
        }
        if (start >= total || count < 1 || start + count > total) throw new ActorArtError("invalid_clip", gf + ".count");
        for (var i = 0; i < count; i++) {
          var cell = start + i;
          var col, row;
          if (order === "row_major") { col = cell % columns; row = Math.floor(cell / columns); }
          else { row = cell % rows; col = Math.floor(cell / rows); }
          var gx = margin + col * (gfw + spacing);
          var gy = margin + row * (gfh + spacing);
          if (asset.width !== null && gx + gfw > asset.width + EPS) throw new ActorArtError("frame_out_of_bounds", gf + ".frame[" + i + "]");
          if (asset.height !== null && gy + gfh > asset.height + EPS) throw new ActorArtError("frame_out_of_bounds", gf + ".frame[" + i + "]");
          frameDefs.push({ x: gx, y: gy, width: gfw, height: gfh, duration: null });
        }
      }
    }
    var frames = frameDefs.map(function (fr) {
      return {
        x: fr.x, y: fr.y, width: fr.width, height: fr.height,
        duration: fr.duration !== null ? fr.duration : 1 / fps
      };
    });
    var eventsRaw = hasKey(raw, "events") ? raw.events : [];
    if (!Array.isArray(eventsRaw)) throw new ActorArtError("invalid_clip", field + ".events");
    var events = eventsRaw.map(function (ev, i) {
      var ef = field + ".events[" + i + "]";
      if (!isObj(ev)) throw new ActorArtError("invalid_clip", ef);
      if (strict) checkUnknown(ev, FRAME_EVENT_KEYS, "invalid_clip", ef);
      var frameNo = ev.frame;
      if (!isInt(frameNo) || frameNo < 0 || frameNo >= frames.length) throw new ActorArtError("invalid_clip", ef + ".frame");
      if (!isNonEmptyStr(ev.name)) throw new ActorArtError("invalid_clip", ef + ".name");
      var payload = jsonClone(hasKey(ev, "payload") ? ev.payload : null, "invalid_clip", ef + ".payload");
      return { frame: frameNo, name: ev.name, payload: payload };
    });
    return {
      id: clipId, asset_id: assetId, frames: frames, fps: fps, loop_mode: loopMode,
      next_state: nextState, priority: priority, interruptible: interruptible,
      events: events, meta: meta
    };
  }

  function normStateMap(rawStates, clips, strict) {
    if (!isObj(rawStates) || Object.keys(rawStates).length === 0) throw new ActorArtError("invalid_state_map", "states");
    var stateKeys = Object.keys(rawStates);
    stateKeys.forEach(function (name) { if (!isNonEmptyStr(name)) throw new ActorArtError("invalid_state_map", "states"); });
    var out = {};
    stateKeys.forEach(function (name) {
      var raw = rawStates[name];
      var sf = "states." + name;
      if (!isObj(raw)) throw new ActorArtError("invalid_state_map", sf);
      if (strict) checkUnknown(raw, STATE_BINDING_KEYS, "invalid_state_map", sf);
      var clipId = raw.clip_id;
      if (!isNonEmptyStr(clipId)) throw new ActorArtError("invalid_state_map", sf + ".clip_id");
      if (!clips.has(clipId)) throw new ActorArtError("unknown_clip", sf + ".clip_id");
      var clip = clips.get(clipId);
      var priority = normPriority(hasKey(raw, "priority") ? raw.priority : undefined, "invalid_state_map", sf + ".priority", clip.priority);
      var interruptible = normBool(hasKey(raw, "interruptible") ? raw.interruptible : undefined, "invalid_state_map", sf + ".interruptible", clip.interruptible);
      var loopMode = hasKey(raw, "loop_mode") ? raw.loop_mode : clip.loop_mode;
      if (LOOP_MODES.indexOf(loopMode) < 0) throw new ActorArtError("invalid_state_map", sf + ".loop_mode");
      var nextState = hasKey(raw, "next_state") ? raw.next_state : clip.next_state;
      if (nextState !== null) {
        if (!isNonEmptyStr(nextState) || stateKeys.indexOf(nextState) < 0) throw new ActorArtError("invalid_state_map", sf + ".next_state");
      }
      var restartOnEnter = normBool(hasKey(raw, "restart_on_enter") ? raw.restart_on_enter : undefined, "invalid_state_map", sf + ".restart_on_enter", true);
      out[name] = {
        clip_id: clipId, priority: priority, interruptible: interruptible,
        loop_mode: loopMode, next_state: nextState, restart_on_enter: restartOnEnter
      };
    });
    clips.forEach(function (clip, cid) {
      if (clip.next_state !== null && stateKeys.indexOf(clip.next_state) < 0) {
        throw new ActorArtError("invalid_state_map", "clips." + cid + ".next_state");
      }
    });
    if (hasKey(out, "dead")) {
      var dead = out.dead;
      if (dead.priority !== 100 || dead.interruptible !== false || dead.loop_mode !== "once_hold") {
        throw new ActorArtError("invalid_state_map", "states.dead");
      }
    }
    return out;
  }

  function normAppearance(raw, assets, strict) {
    if (!isObj(raw)) throw new ActorArtError("invalid_appearance", "appearance");
    if (strict) checkUnknown(raw, APPEARANCE_KEYS, "invalid_appearance", "");
    var schema = hasKey(raw, "schema") ? raw.schema : APPEARANCE_SCHEMA;
    if (schema !== APPEARANCE_SCHEMA) throw new ActorArtError("invalid_appearance", "schema");
    var appId = raw.id;
    if (!isNonEmptyStr(appId)) throw new ActorArtError("invalid_appearance", "id");
    var name = hasKey(raw, "name") ? raw.name : "";
    if (typeof name !== "string") throw new ActorArtError("invalid_appearance", "name");
    var kind = hasKey(raw, "kind") ? raw.kind : "other";
    if (APPEARANCE_KINDS.indexOf(kind) < 0) throw new ActorArtError("invalid_appearance", "kind");
    var tags = hasKey(raw, "tags") ? raw.tags : [];
    if (!Array.isArray(tags) || tags.some(function (t) { return typeof t !== "string"; })) {
      throw new ActorArtError("invalid_appearance", "tags");
    }
    var meta = jsonClone(hasKey(raw, "meta") ? raw.meta : {}, "invalid_appearance", "meta");
    if (!isObj(meta)) throw new ActorArtError("invalid_appearance", "meta");
    var clipsRaw = raw.clips;
    var clips = new Map();
    if (isObj(clipsRaw)) {
      var ckeys = Object.keys(clipsRaw);
      if (ckeys.length === 0) throw new ActorArtError("invalid_appearance", "clips");
      ckeys.forEach(function (key) {
        if (!isNonEmptyStr(key)) throw new ActorArtError("invalid_clip", "clips");
        var cval = clipsRaw[key];
        if (!isObj(cval)) throw new ActorArtError("invalid_clip", "clips." + key);
        if (hasKey(cval, "id") && cval.id !== key) throw new ActorArtError("invalid_clip", "clips." + key + ".id");
        var clipIn = clone(cval);
        clipIn.id = key;
        clips.set(key, normClip(clipIn, key, assets, strict));
      });
    } else if (Array.isArray(clipsRaw)) {
      if (clipsRaw.length === 0) throw new ActorArtError("invalid_appearance", "clips");
      clipsRaw.forEach(function (cval, i) {
        if (!isObj(cval)) throw new ActorArtError("invalid_clip", "clips[" + i + "]");
        var cid = cval.id;
        if (!isNonEmptyStr(cid)) throw new ActorArtError("invalid_clip", "clips[" + i + "].id");
        if (clips.has(cid)) throw new ActorArtError("duplicate_clip", "clips." + cid);
        clips.set(cid, normClip(cval, cid, assets, strict));
      });
    } else {
      throw new ActorArtError("invalid_appearance", "clips");
    }
    var states = normStateMap(raw.states, clips, strict);
    var stateKeys = Object.keys(states);
    var defaultState;
    if (hasKey(raw, "default_state") && raw.default_state !== null && raw.default_state !== undefined) {
      defaultState = raw.default_state;
      if (!isNonEmptyStr(defaultState) || !hasKey(states, defaultState)) throw new ActorArtError("invalid_state_map", "default_state");
    } else {
      defaultState = hasKey(states, "idle") ? "idle" : stateKeys[0];
    }
    var drawSizeRaw = hasKey(raw, "draw_size") ? raw.draw_size : null;
    var drawSize = null;
    if (drawSizeRaw !== null && drawSizeRaw !== undefined) {
      if (!isObj(drawSizeRaw)) throw new ActorArtError("invalid_appearance", "draw_size");
      if (strict) checkUnknown(drawSizeRaw, ["width", "height"], "invalid_appearance", "draw_size");
      var dw = normPositive(drawSizeRaw.width, "invalid_appearance", "draw_size.width");
      var dh = normPositive(drawSizeRaw.height, "invalid_appearance", "draw_size.height");
      drawSize = { width: dw, height: dh };
    }
    var anchorRaw = hasKey(raw, "anchor") ? raw.anchor : DEFAULT_ANCHOR;
    if (!isObj(anchorRaw)) throw new ActorArtError("invalid_appearance", "anchor");
    if (strict) checkUnknown(anchorRaw, ["x", "y"], "invalid_appearance", "anchor");
    var ax, ay;
    if (!hasKey(anchorRaw, "x") && !hasKey(anchorRaw, "y")) { ax = DEFAULT_ANCHOR.x; ay = DEFAULT_ANCHOR.y; }
    else if (!hasKey(anchorRaw, "x") || !hasKey(anchorRaw, "y")) throw new ActorArtError("invalid_appearance", "anchor");
    else { ax = anchorRaw.x; ay = anchorRaw.y; }
    if (!isNumber(ax) || !isNumber(ay) || ax < 0 || ax > 1 || ay < 0 || ay > 1) throw new ActorArtError("invalid_appearance", "anchor");
    var placeholderPresent = hasKey(raw, "placeholder") && raw.placeholder !== null && raw.placeholder !== undefined;
    var placeholder = placeholderPresent
      ? normStyle(raw.placeholder, "invalid_appearance", "placeholder", null)
      : defaultStyle(null);
    var fallback;
    if (hasKey(raw, "fallback") && raw.fallback !== null && raw.fallback !== undefined) {
      fallback = normStyle(raw.fallback, "invalid_appearance", "fallback", "");
    } else if (placeholderPresent) {
      fallback = clone(placeholder);
      if (fallback.label === null) fallback.label = "";
    } else {
      fallback = defaultStyle("");
    }
    return {
      schema: APPEARANCE_SCHEMA, id: appId, name: name, kind: kind, clips: clips,
      states: states, default_state: defaultState, draw_size: drawSize,
      anchor: { x: ax, y: ay }, fallback: fallback, placeholder: placeholder,
      tags: tags.slice(), meta: meta
    };
  }

  function cloneAppearance(app) {
    var clips = {};
    app.clips.forEach(function (c, k) { clips[k] = clone(c); });
    return {
      schema: app.schema, id: app.id, name: app.name, kind: app.kind, clips: clips,
      states: clone(app.states), default_state: app.default_state, draw_size: clone(app.draw_size),
      anchor: clone(app.anchor), fallback: clone(app.fallback), placeholder: clone(app.placeholder),
      tags: app.tags.slice(), meta: clone(app.meta)
    };
  }

  function ActorArt(config) {
    this.config = clone(config);
    this._assets = new Map();
    this._appearances = new Map();
    this._actors = new Map();
    this._events = [];
    this.revision = 0;
    this.tick_count = 0;
    this.dropped_events = 0;
  }

  ActorArt.prototype._pushEvent = function (eventType, payload, revision) {
    this._events.push({ type: eventType, actor_id: payload.actor_id, payload: clone(payload), revision: revision });
    while (this._events.length > this.config.max_events) {
      this._events.shift();
      this.dropped_events += 1;
    }
  };
  ActorArt.prototype._emit = function (eventType, payload, revision) {
    this._pushEvent(eventType, payload, revision);
  };
  ActorArt.prototype._appendFrameEvents = function (out, actor, app, clip, frameIndex) {
    clip.events.forEach(function (ev) {
      if (ev.frame === frameIndex) {
        out.push(["frame_event", {
          actor_id: actor.actor_id, state: actor.state, clip_id: clip.id,
          frame_index: frameIndex, name: ev.name, payload: clone(ev.payload)
        }]);
      }
    });
  };
  ActorArt.prototype._emitFrameEventsForRev = function (actor, app, clip, frameIndex, revision) {
    var self = this;
    clip.events.forEach(function (ev) {
      if (ev.frame === frameIndex) {
        self._emit("frame_event", {
          actor_id: actor.actor_id, state: actor.state, clip_id: clip.id,
          frame_index: frameIndex, name: ev.name, payload: clone(ev.payload)
        }, revision);
      }
    });
  };
  ActorArt.prototype._playback = function (app, actor, clip) {
    var binding = hasKey(app.states, actor.state) ? app.states[actor.state] : null;
    if (binding && binding.clip_id === actor.clip_id) return [binding.loop_mode, binding.next_state];
    return [clip.loop_mode, clip.next_state];
  };
  ActorArt.prototype._newActor = function (actorId, appearanceId, placeholder, state, clipId) {
    return {
      actor_id: actorId, appearance_id: appearanceId, placeholder: placeholder,
      state: state, clip_id: clipId,
      frame_index: clipId !== null ? 0 : null, frame_elapsed: 0, elapsed: 0,
      loop_count: 0, finished: false, paused: false, speed: 1, scale: 1,
      flip_x: false, flip_y: false, opacity: 1, tint: null, flash: null, revision: 0
    };
  };
  ActorArt.prototype._actorView = function (actor) {
    return {
      actor_id: actor.actor_id, appearance_id: actor.appearance_id,
      is_placeholder: actor.appearance_id === null, state: actor.state, clip_id: actor.clip_id,
      frame_index: actor.frame_index, frame_elapsed: actor.frame_elapsed, elapsed: actor.elapsed,
      loop_count: actor.loop_count, finished: actor.finished, paused: actor.paused,
      speed: actor.speed, scale: actor.scale, flip_x: actor.flip_x, flip_y: actor.flip_y,
      opacity: actor.opacity, tint: clone(actor.tint), flash: clone(actor.flash)
    };
  };
  ActorArt.prototype._resolveBind = function (actorId, options, keys) {
    if (!isObj(options)) return { resolved: null, err: fail("invalid_actor", { field: "options" }) };
    if (this.config.strict_unknown_fields) {
      var bad = Object.keys(options).filter(function (k) { return keys.indexOf(k) < 0; });
      if (bad.length) return { resolved: null, err: fail("invalid_actor", { field: "options." + bad[0] }) };
    }
    var appearanceId = hasKey(options, "appearance_id") ? options.appearance_id : null;
    var placeholderRaw = hasKey(options, "placeholder") ? options.placeholder : null;
    var initialState = hasKey(options, "initialState") ? options.initialState : null;
    if (appearanceId === null || appearanceId === undefined) {
      try {
        var style = placeholderRaw === null || placeholderRaw === undefined
          ? defaultStyle(actorId)
          : normStyle(placeholderRaw, "invalid_actor", "placeholder", actorId);
        return { resolved: { appearance_id: null, placeholder: style, state: null, clip_id: null }, err: null };
      } catch (e) {
        if (e instanceof ActorArtError) return { resolved: null, err: fromError(e) };
        throw e;
      }
    }
    if (typeof appearanceId !== "string" || !this._appearances.has(appearanceId)) {
      return { resolved: null, err: fail("unknown_appearance", { field: "appearance_id" }) };
    }
    var app = this._appearances.get(appearanceId);
    var state = initialState === null || initialState === undefined ? app.default_state : initialState;
    if (typeof state !== "string" || !hasKey(app.states, state)) {
      return { resolved: null, err: fail("unknown_state", { field: "initialState" }) };
    }
    if (placeholderRaw !== null && placeholderRaw !== undefined) {
      try { normStyle(placeholderRaw, "invalid_option", "placeholder", actorId); }
      catch (e2) { if (e2 instanceof ActorArtError) return { resolved: null, err: fromError(e2) }; throw e2; }
    }
    return { resolved: { appearance_id: appearanceId, placeholder: null, state: state, clip_id: app.states[state].clip_id }, err: null };
  };

  // ---------- 注册表 ----------
  ActorArt.prototype.register_asset = function (raw) {
    var asset;
    try { asset = normAsset(raw, this.config.strict_unknown_fields); }
    catch (e) { if (e instanceof ActorArtError) return fromError(e); throw e; }
    if (this._assets.has(asset.id)) return fail("duplicate_asset", { field: "id" });
    if (this._assets.size >= this.config.max_registered) return fail("registry_limit_reached", { field: "assets" });
    this._assets.set(asset.id, asset);
    this.revision += 1;
    return { ok: true, asset: clone(asset), revision: this.revision };
  };
  ActorArt.prototype.get_asset = function (assetId) {
    if (!this._assets.has(assetId)) return null;
    return clone(this._assets.get(assetId));
  };
  ActorArt.prototype.list_assets = function () {
    var out = [];
    this._assets.forEach(function (v) { out.push(clone(v)); });
    return out;
  };
  ActorArt.prototype.unregister_asset = function (assetId) {
    if (!this._assets.has(assetId)) return fail("unknown_asset", { field: "asset_id" });
    var badApp = null, badClip = null;
    this._appearances.forEach(function (app) {
      app.clips.forEach(function (clip) {
        if (!badApp && clip.asset_id === assetId) { badApp = app.id; badClip = clip.id; }
      });
    });
    if (badApp !== null) return fail("asset_in_use", { field: "asset_id", appearance_id: badApp, clip_id: badClip });
    this._assets.delete(assetId);
    this.revision += 1;
    return { ok: true, asset_id: assetId, revision: this.revision };
  };
  ActorArt.prototype.register_appearance = function (raw) {
    var app;
    try { app = normAppearance(raw, this._assets, this.config.strict_unknown_fields); }
    catch (e) { if (e instanceof ActorArtError) return fromError(e); throw e; }
    if (this._appearances.has(app.id)) return fail("duplicate_appearance", { field: "id" });
    if (this._appearances.size >= this.config.max_registered) return fail("registry_limit_reached", { field: "appearances" });
    this._appearances.set(app.id, app);
    this.revision += 1;
    return { ok: true, appearance: cloneAppearance(app), revision: this.revision };
  };
  ActorArt.prototype.get_appearance = function (appearanceId) {
    if (!this._appearances.has(appearanceId)) return null;
    return cloneAppearance(this._appearances.get(appearanceId));
  };
  ActorArt.prototype.list_appearances = function () {
    var out = [];
    this._appearances.forEach(function (v) { out.push(cloneAppearance(v)); });
    return out;
  };
  ActorArt.prototype.unregister_appearance = function (appearanceId) {
    if (!this._appearances.has(appearanceId)) return fail("unknown_appearance", { field: "appearance_id" });
    var badActor = null;
    this._actors.forEach(function (actor) {
      if (badActor === null && actor.appearance_id === appearanceId) badActor = actor.actor_id;
    });
    if (badActor !== null) return fail("appearance_in_use", { field: "appearance_id", actor_id: badActor });
    this._appearances.delete(appearanceId);
    this.revision += 1;
    return { ok: true, appearance_id: appearanceId, revision: this.revision };
  };

  // ---------- 绑定生命周期 ----------
  ActorArt.prototype.bind_actor = function (options) {
    if (!isObj(options)) return fail("invalid_actor", { field: "options" });
    if (this.config.strict_unknown_fields) {
      var bad = Object.keys(options).filter(function (k) { return BIND_KEYS.indexOf(k) < 0; });
      if (bad.length) return fail("invalid_actor", { field: "options." + bad[0] });
    }
    var actorId = options.actor_id;
    if (!isNonEmptyStr(actorId)) return fail("invalid_actor", { field: "actor_id" });
    if (this._actors.has(actorId)) return fail("duplicate_actor", { field: "actor_id" });
    if (this._actors.size >= this.config.max_actors) return fail("actor_limit_reached", { field: "actor_id" });
    var r = this._resolveBind(actorId, options, BIND_KEYS);
    if (r.err) return r.err;
    var res = r.resolved;
    var actor = this._newActor(actorId, res.appearance_id, res.placeholder, res.state, res.clip_id);
    this._actors.set(actorId, actor);
    this.revision += 1;
    actor.revision = this.revision;
    var rev = this.revision;
    var isPlaceholder = res.appearance_id === null;
    this._pushEvent("actor_bound", {
      actor_id: actorId, appearance_id: res.appearance_id, placeholder: isPlaceholder,
      rebound: false, initial_state: res.state
    }, rev);
    if (!isPlaceholder) {
      var app = this._appearances.get(res.appearance_id);
      this._pushEvent("state_changed", {
        actor_id: actorId, from_state: null, to_state: res.state, forced: false, reason: "initial"
      }, rev);
      this._pushEvent("clip_started", {
        actor_id: actorId, state: res.state, clip_id: res.clip_id, restart: false, start_frame: 0
      }, rev);
      var clip = app.clips.get(res.clip_id);
      this._emitFrameEventsForRev(actor, app, clip, 0, rev);
    }
    return {
      ok: true, actor_id: actorId, appearance_id: res.appearance_id, placeholder: isPlaceholder,
      state: res.state, clip_id: res.clip_id, revision: rev
    };
  };
  ActorArt.prototype.rebind_actor = function (actorId, options) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (!isObj(options)) return fail("invalid_actor", { field: "options" });
    if (this.config.strict_unknown_fields) {
      var bad = Object.keys(options).filter(function (k) { return REBIND_KEYS.indexOf(k) < 0; });
      if (bad.length) return fail("invalid_actor", { field: "options." + bad[0] });
    }
    var r = this._resolveBind(actorId, options, REBIND_KEYS);
    if (r.err) return r.err;
    var res = r.resolved;
    var actor = this._actors.get(actorId);
    var oldState = actor.state;
    var fresh = this._newActor(actorId, res.appearance_id, res.placeholder, res.state, res.clip_id);
    Object.keys(actor).forEach(function (k) { delete actor[k]; });
    Object.keys(fresh).forEach(function (k) { actor[k] = fresh[k]; });
    this.revision += 1;
    actor.revision = this.revision;
    var rev = this.revision;
    var isPlaceholder = res.appearance_id === null;
    this._pushEvent("actor_bound", {
      actor_id: actorId, appearance_id: res.appearance_id, placeholder: isPlaceholder,
      rebound: true, initial_state: res.state
    }, rev);
    if (!isPlaceholder) {
      var app = this._appearances.get(res.appearance_id);
      this._pushEvent("state_changed", {
        actor_id: actorId, from_state: oldState, to_state: res.state, forced: false, reason: "rebind"
      }, rev);
      this._pushEvent("clip_started", {
        actor_id: actorId, state: res.state, clip_id: res.clip_id, restart: false, start_frame: 0
      }, rev);
      var clip = app.clips.get(res.clip_id);
      this._emitFrameEventsForRev(actor, app, clip, 0, rev);
    }
    return {
      ok: true, actor_id: actorId, appearance_id: res.appearance_id, placeholder: isPlaceholder,
      state: res.state, clip_id: res.clip_id, revision: rev, rebound: true
    };
  };
  ActorArt.prototype.unbind_actor = function (actorId) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors.get(actorId);
    this._actors.delete(actorId);
    this.revision += 1;
    var rev = this.revision;
    this._pushEvent("actor_unbound", {
      actor_id: actorId, appearance_id: actor.appearance_id, placeholder: actor.appearance_id === null
    }, rev);
    return { ok: true, actor_id: actorId, revision: rev };
  };
  ActorArt.prototype.list_actors = function () {
    var self = this, out = [];
    this._actors.forEach(function (a) { out.push(self._actorView(a)); });
    return out;
  };
  ActorArt.prototype.get_actor = function (actorId) {
    if (!this._actors.has(actorId)) return null;
    return this._actorView(this._actors.get(actorId));
  };
  ActorArt.prototype.get_actor_view = ActorArt.prototype.get_actor;

  // ---------- 状态机 / 片段 ----------
  ActorArt.prototype._normStateOptions = function (options, allowed, field) {
    if (options === null || options === undefined) options = {};
    if (!isObj(options)) throw new ActorArtError("invalid_option", field || "options");
    var f = field || "options";
    if (this.config.strict_unknown_fields) checkUnknown(options, allowed, "invalid_option", f);
    var restart = hasKey(options, "restart") ? options.restart : false;
    var force = hasKey(options, "force") ? options.force : false;
    if (typeof restart !== "boolean" || typeof force !== "boolean") throw new ActorArtError("invalid_option", f);
    var speedPresent = hasKey(options, "speed");
    var speed = speedPresent ? options.speed : null;
    if (speedPresent) {
      if (!isNumber(speed) || speed < 0) throw new ActorArtError("invalid_option", "speed");
    }
    var stateNamePresent = hasKey(options, "stateName");
    var stateName = stateNamePresent ? options.stateName : null;
    if (stateNamePresent && !isNonEmptyStr(stateName)) throw new ActorArtError("invalid_option", "stateName");
    return { restart: restart, force: force, speed_present: speedPresent, speed: speed,
      state_name_present: stateNamePresent, state_name: stateName };
  };
  ActorArt.prototype.set_state = function (actorId, state, options) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    var opts;
    try { opts = this._normStateOptions(options, SET_STATE_KEYS); }
    catch (e) { if (e instanceof ActorArtError) return fromError(e); throw e; }
    var actor = this._actors.get(actorId);
    if (actor.appearance_id === null) return fail("unknown_state", { field: "state" });
    var app = this._appearances.get(actor.appearance_id);
    if (typeof state !== "string" || !hasKey(app.states, state)) return fail("unknown_state", { field: "state" });
    var current = actor.state;
    var restart = opts.restart, force = opts.force;
    if (current === "dead") {
      if (state !== "dead" && !force) return fail("actor_dead", { field: "state" });
      if (state === "dead" && restart && !force) return fail("actor_dead", { field: "state" });
    }
    var sameState = state === current;
    if (sameState && !restart) {
      return { ok: true, changed: false, actor_id: actorId, state: current, clip_id: actor.clip_id, revision: this.revision };
    }
    if (!sameState && !force) {
      var curBinding = app.states[current];
      var targetBinding = app.states[state];
      if (targetBinding.priority < curBinding.priority) {
        if (!(curBinding.interruptible || actor.finished)) return fail("transition_rejected", { field: "state" });
      }
    }
    var oldState = current;
    actor.state = state;
    actor.clip_id = app.states[state].clip_id;
    actor.frame_index = 0;
    actor.frame_elapsed = 0;
    actor.elapsed = 0;
    actor.loop_count = 0;
    actor.finished = false;
    if (opts.speed_present) actor.speed = opts.speed;
    this.revision += 1;
    actor.revision = this.revision;
    var rev = this.revision;
    this._pushEvent("state_changed", {
      actor_id: actorId, from_state: oldState, to_state: state, forced: !!force,
      reason: sameState ? "restart" : "set_state"
    }, rev);
    this._pushEvent("clip_started", {
      actor_id: actorId, state: state, clip_id: actor.clip_id,
      restart: !!(sameState && restart), start_frame: 0
    }, rev);
    var clip = app.clips.get(actor.clip_id);
    this._emitFrameEventsForRev(actor, app, clip, 0, rev);
    return {
      ok: true, changed: true, actor_id: actorId, state: state, clip_id: actor.clip_id,
      from_state: oldState, forced: !!force, restart: !!(sameState && restart), revision: rev
    };
  };
  ActorArt.prototype.play_clip = function (actorId, clipId, options) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    var opts;
    try { opts = this._normStateOptions(options, PLAY_CLIP_KEYS); }
    catch (e) { if (e instanceof ActorArtError) return fromError(e); throw e; }
    var actor = this._actors.get(actorId);
    if (actor.appearance_id === null) return fail("unknown_clip", { field: "clip_id" });
    var app = this._appearances.get(actor.appearance_id);
    if (typeof clipId !== "string" || !app.clips.has(clipId)) return fail("unknown_clip", { field: "clip_id" });
    if (actor.state === "dead" && !opts.force) return fail("actor_dead", { field: "clip_id" });
    actor.clip_id = clipId;
    actor.frame_index = 0;
    actor.frame_elapsed = 0;
    actor.elapsed = 0;
    actor.loop_count = 0;
    actor.finished = false;
    if (opts.speed_present) actor.speed = opts.speed;
    this.revision += 1;
    actor.revision = this.revision;
    var rev = this.revision;
    this._pushEvent("clip_started", {
      actor_id: actorId, state: actor.state, clip_id: clipId,
      restart: !!opts.restart, start_frame: 0
    }, rev);
    var clip = app.clips.get(clipId);
    this._emitFrameEventsForRev(actor, app, clip, 0, rev);
    return { ok: true, changed: true, actor_id: actorId, state: actor.state, clip_id: clipId, revision: rev };
  };

  // ---------- 帧推进 ----------
  ActorArt.prototype._advanceActor = function (actor, dt) {
    var events = [];
    var changed = false;
    if (actor.paused) return { changed: false, events: events };
    var flash = actor.flash;
    if (flash !== null) {
      flash.elapsed += dt;
      var strength = 1 - (flash.elapsed / flash.duration);
      if (strength <= EPS) actor.flash = null;
      else flash.strength = strength;
      changed = true;
    }
    if (actor.appearance_id === null) return { changed: changed, events: events };
    var dtEff = dt * actor.speed;
    if (dtEff <= 0) return { changed: changed, events: events };
    var remaining = dtEff;
    var guard = 0;
    while (remaining > EPS) {
      guard += 1;
      if (guard > 100000) break;
      var app = this._appearances.get(actor.appearance_id);
      var clip = app && app.clips.has(actor.clip_id) ? app.clips.get(actor.clip_id) : null;
      if (!clip || actor.finished) break;
      var fi = actor.frame_index;
      if (fi === null || fi < 0 || fi >= clip.frames.length) break;
      var dur = clip.frames[fi].duration;
      var left = dur - actor.frame_elapsed;
      if (left < 0) left = 0;
      if (remaining + EPS < left) {
        actor.frame_elapsed += remaining;
        actor.elapsed += remaining;
        remaining = 0;
        changed = true;
        break;
      }
      remaining = Math.max(0, remaining - left);
      actor.elapsed += left;
      actor.frame_elapsed = 0;
      changed = true;
      var pb = this._playback(app, actor, clip);
      var loopMode = pb[0], nextState = pb[1];
      if (fi + 1 < clip.frames.length) {
        actor.frame_index = fi + 1;
        this._appendFrameEvents(events, actor, app, clip, fi + 1);
        if (remaining <= EPS) { remaining = 0; break; }
        continue;
      }
      if (loopMode === "loop") {
        actor.frame_index = 0;
        actor.loop_count += 1;
        events.push(["clip_looped", {
          actor_id: actor.actor_id, state: actor.state, clip_id: actor.clip_id, loop_count: actor.loop_count
        }]);
        this._appendFrameEvents(events, actor, app, clip, 0);
        if (remaining <= EPS) { remaining = 0; break; }
        continue;
      }
      if (loopMode === "once_hold") {
        actor.frame_index = fi;
        actor.frame_elapsed = dur;
        actor.finished = true;
        events.push(["clip_finished", {
          actor_id: actor.actor_id, state: actor.state, clip_id: actor.clip_id,
          loop_mode: "once_hold", next_state: null
        }]);
        remaining = 0;
        break;
      }
      var target = nextState || app.default_state;
      events.push(["clip_finished", {
        actor_id: actor.actor_id, state: actor.state, clip_id: actor.clip_id,
        loop_mode: "once_return", next_state: target
      }]);
      var oldState = actor.state;
      var binding = app.states[target];
      actor.state = target;
      actor.clip_id = binding.clip_id;
      actor.frame_index = 0;
      actor.frame_elapsed = 0;
      actor.elapsed = 0;
      actor.loop_count = 0;
      actor.finished = false;
      events.push(["state_changed", {
        actor_id: actor.actor_id, from_state: oldState, to_state: target, forced: false, reason: "auto_return"
      }]);
      events.push(["clip_started", {
        actor_id: actor.actor_id, state: target, clip_id: actor.clip_id, restart: false, start_frame: 0
      }]);
      var newClip = app.clips.get(actor.clip_id);
      this._appendFrameEvents(events, actor, app, newClip, 0);
      if (remaining <= EPS) { remaining = 0; break; }
    }
    return { changed: changed, events: events };
  };
  ActorArt.prototype._runTick = function (actor, dt) {
    var r = this._advanceActor(actor, dt);
    if (!r.changed) return false;
    this.revision += 1;
    var rev = this.revision;
    actor.revision = rev;
    var self = this;
    r.events.forEach(function (pair) { self._pushEvent(pair[0], pair[1], rev); });
    return true;
  };
  ActorArt.prototype.tick = function (dt) {
    if (!isNumber(dt) || dt < 0) return fail("invalid_dt", { field: "dt" });
    this.tick_count += 1;
    var anyChanged = false;
    if (dt > 0) {
      var actors = [];
      this._actors.forEach(function (a) { actors.push(a); });
      for (var i = 0; i < actors.length; i++) {
        if (this._runTick(actors[i], dt)) anyChanged = true;
      }
    }
    return { ok: true, dt: dt, tick_count: this.tick_count, changed: anyChanged, revision: this.revision };
  };
  ActorArt.prototype.tick_actor = function (actorId, dt) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (!isNumber(dt) || dt < 0) return fail("invalid_dt", { field: "dt" });
    this.tick_count += 1;
    var changed = false;
    if (dt > 0) changed = this._runTick(this._actors.get(actorId), dt);
    return { ok: true, actor_id: actorId, dt: dt, tick_count: this.tick_count, changed: changed, revision: this.revision };
  };

  // ---------- 修饰 / 控制 ----------
  ActorArt.prototype.pause_actor = function (actorId) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors.get(actorId);
    if (actor.paused) return { ok: true, changed: false, actor_id: actorId, paused: true, revision: this.revision };
    actor.paused = true;
    this.revision += 1;
    actor.revision = this.revision;
    return { ok: true, changed: true, actor_id: actorId, paused: true, revision: this.revision };
  };
  ActorArt.prototype.resume_actor = function (actorId) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors.get(actorId);
    if (!actor.paused) return { ok: true, changed: false, actor_id: actorId, paused: false, revision: this.revision };
    actor.paused = false;
    this.revision += 1;
    actor.revision = this.revision;
    return { ok: true, changed: true, actor_id: actorId, paused: false, revision: this.revision };
  };
  ActorArt.prototype.set_speed = function (actorId, speed) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (!isNumber(speed) || speed < 0) return fail("invalid_option", { field: "speed" });
    var actor = this._actors.get(actorId);
    if (actor.speed === speed) return { ok: true, changed: false, actor_id: actorId, speed: speed, revision: this.revision };
    actor.speed = speed;
    this.revision += 1;
    actor.revision = this.revision;
    return { ok: true, changed: true, actor_id: actorId, speed: speed, revision: this.revision };
  };
  ActorArt.prototype.set_transform = function (actorId, options) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (!isObj(options)) return fail("invalid_option", { field: "options" });
    if (this.config.strict_unknown_fields) {
      var bad = Object.keys(options).filter(function (k) { return TRANSFORM_KEYS.indexOf(k) < 0; });
      if (bad.length) return fail("invalid_option", { field: "options." + bad[0] });
    }
    var actor = this._actors.get(actorId);
    var updates = {};
    if (hasKey(options, "scale")) {
      if (!isNumber(options.scale) || options.scale <= 0) return fail("invalid_option", { field: "scale" });
      updates.scale = options.scale;
    }
    if (hasKey(options, "flip_x")) {
      if (typeof options.flip_x !== "boolean") return fail("invalid_option", { field: "flip_x" });
      updates.flip_x = options.flip_x;
    }
    if (hasKey(options, "flip_y")) {
      if (typeof options.flip_y !== "boolean") return fail("invalid_option", { field: "flip_y" });
      updates.flip_y = options.flip_y;
    }
    if (hasKey(options, "opacity")) {
      if (!isNumber(options.opacity) || options.opacity < 0 || options.opacity > 1) return fail("invalid_option", { field: "opacity" });
      updates.opacity = options.opacity;
    }
    if (hasKey(options, "tint")) {
      if (options.tint === null) updates.tint = null;
      else {
        try { updates.tint = jsonClone(options.tint, "invalid_option", "tint"); }
        catch (e) { if (e instanceof ActorArtError) return fromError(e); throw e; }
        if (typeof updates.tint !== "string" && !isObj(updates.tint)) return fail("invalid_option", { field: "tint" });
      }
    }
    var changed = false;
    Object.keys(updates).forEach(function (k) {
      if (JSON.stringify(actor[k]) !== JSON.stringify(updates[k])) changed = true;
    });
    if (!changed) return { ok: true, changed: false, actor_id: actorId, revision: this.revision };
    Object.keys(updates).forEach(function (k) { actor[k] = clone(updates[k]); });
    this.revision += 1;
    actor.revision = this.revision;
    return { ok: true, changed: true, actor_id: actorId, revision: this.revision };
  };
  ActorArt.prototype.trigger_flash = function (actorId, options) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (options === null || options === undefined) options = {};
    if (!isObj(options)) return fail("invalid_option", { field: "options" });
    if (this.config.strict_unknown_fields) {
      var bad = Object.keys(options).filter(function (k) { return FLASH_KEYS.indexOf(k) < 0; });
      if (bad.length) return fail("invalid_option", { field: "options." + bad[0] });
    }
    var color = hasKey(options, "color") ? options.color : DEFAULT_FLASH_COLOR;
    if (typeof color === "string") {
      if (color.trim() === "") return fail("invalid_option", { field: "color" });
    } else if (isObj(color)) {
      try { color = jsonClone(color, "invalid_option", "color"); }
      catch (e) { if (e instanceof ActorArtError) return fromError(e); throw e; }
    } else {
      return fail("invalid_option", { field: "color" });
    }
    var alpha = hasKey(options, "alpha") ? options.alpha : DEFAULT_FLASH_ALPHA;
    if (!isNumber(alpha) || alpha < 0 || alpha > 1) return fail("invalid_option", { field: "alpha" });
    var duration = hasKey(options, "duration") ? options.duration : DEFAULT_FLASH_DURATION;
    if (!isNumber(duration) || duration <= 0) return fail("invalid_option", { field: "duration" });
    var actor = this._actors.get(actorId);
    actor.flash = { active: true, color: clone(color), alpha: alpha, elapsed: 0, duration: duration, strength: 1 };
    this.revision += 1;
    actor.revision = this.revision;
    return { ok: true, actor_id: actorId, flash: clone(actor.flash), revision: this.revision };
  };
  ActorArt.prototype.clear_flash = function (actorId) {
    if (!this._actors.has(actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors.get(actorId);
    if (actor.flash === null) return { ok: true, changed: false, actor_id: actorId, revision: this.revision };
    actor.flash = null;
    this.revision += 1;
    actor.revision = this.revision;
    return { ok: true, changed: true, actor_id: actorId, revision: this.revision };
  };

  // ---------- 绘制描述 / 视图 ----------
  ActorArt.prototype._flashDraw = function (actor) {
    var flash = actor.flash;
    if (flash === null) return null;
    var strength = 1 - (flash.elapsed / flash.duration);
    if (strength <= 0) return null;
    return { color: clone(flash.color), alpha: flash.alpha * strength, strength: strength };
  };
  ActorArt.prototype._fallbackDraw = function (actor, appearanceId, state, clipId, reason, style, anchor) {
    return {
      actor_id: actor.actor_id, appearance_id: appearanceId, state: state, clip_id: clipId,
      frame_index: null, asset_id: null, source_rect: null, dest_size: null,
      offset: { x: 0, y: 0 }, anchor: clone(anchor), rotation: 0,
      flip_x: actor.flip_x, flip_y: actor.flip_y, opacity: actor.opacity, tint: clone(actor.tint),
      flash: this._flashDraw(actor), visible: actor.opacity > 0,
      fallback: clone(style), fallback_reason: reason, revision: this.revision
    };
  };
  ActorArt.prototype.get_draw_list = function () {
    var out = [], self = this;
    this._actors.forEach(function (actor) {
      if (actor.appearance_id === null) {
        var style = actor.placeholder !== null ? clone(actor.placeholder) : defaultStyle(actor.actor_id);
        out.push(self._fallbackDraw(actor, null, null, null, "placeholder_binding", style, clone(DEFAULT_ANCHOR)));
        return;
      }
      var app = self._appearances.get(actor.appearance_id);
      if (!app) {
        out.push(self._fallbackDraw(actor, actor.appearance_id, actor.state, actor.clip_id, "missing_state", defaultStyle(""), clone(DEFAULT_ANCHOR)));
        return;
      }
      var state = actor.state;
      if (!hasKey(app.states, state)) {
        out.push(self._fallbackDraw(actor, actor.appearance_id, state, actor.clip_id, "missing_state", app.fallback, app.anchor));
        return;
      }
      var clip = app.clips.has(actor.clip_id) ? app.clips.get(actor.clip_id) : null;
      if (!clip) {
        out.push(self._fallbackDraw(actor, actor.appearance_id, state, actor.clip_id, "missing_clip", app.fallback, app.anchor));
        return;
      }
      var asset = self._assets.get(clip.asset_id);
      if (!asset) {
        out.push(self._fallbackDraw(actor, actor.appearance_id, state, actor.clip_id, "missing_asset", app.fallback, app.anchor));
        return;
      }
      var frame = clip.frames[actor.frame_index];
      var baseW = app.draw_size !== null ? app.draw_size.width : frame.width;
      var baseH = app.draw_size !== null ? app.draw_size.height : frame.height;
      var dw = baseW * actor.scale;
      var dh = baseH * actor.scale;
      out.push({
        actor_id: actor.actor_id, appearance_id: actor.appearance_id, state: state, clip_id: clip.id,
        frame_index: actor.frame_index, asset_id: clip.asset_id,
        source_rect: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
        dest_size: { width: dw, height: dh },
        offset: { x: -dw * app.anchor.x, y: -dh * app.anchor.y },
        anchor: clone(app.anchor), rotation: 0,
        flip_x: actor.flip_x, flip_y: actor.flip_y, opacity: actor.opacity, tint: clone(actor.tint),
        flash: self._flashDraw(actor), visible: actor.opacity > 0,
        fallback: null, fallback_reason: null, revision: self.revision
      });
    });
    return out;
  };
  ActorArt.prototype.get_summary = function () {
    var placeholder = 0, paused = 0, finished = 0, playing = 0, stateCounts = {};
    this._actors.forEach(function (actor) {
      if (actor.appearance_id === null) placeholder += 1;
      else {
        stateCounts[actor.state] = (stateCounts[actor.state] || 0) + 1;
        if (actor.finished) finished += 1;
      }
      if (actor.paused) paused += 1; else playing += 1;
    });
    return {
      registered_assets: this._assets.size, registered_appearances: this._appearances.size,
      bound_actors: this._actors.size, placeholder_actors: placeholder,
      playing_actors: playing, paused_actors: paused, finished_actors: finished,
      state_counts: stateCounts, dropped_events: this.dropped_events,
      pending_event_count: this._events.length, revision: this.revision, tick_count: this.tick_count
    };
  };
  ActorArt.prototype.get_view = function () {
    var self = this, actors = [];
    this._actors.forEach(function (a) { actors.push(self._actorView(a)); });
    return {
      schema: ACTOR_ART_VIEW_SCHEMA, schema_version: 1, module_id: MODULE_ID, version: VERSION,
      revision: this.revision, actors: actors, summary: this.get_summary()
    };
  };
  ActorArt.prototype.get_event_count = function () { return this._events.length; };
  ActorArt.prototype.drain_events = function () {
    var out = this._events.map(clone);
    this._events = [];
    return out;
  };
  ActorArt.prototype.reset = function () {
    this._assets = new Map();
    this._appearances = new Map();
    this._actors = new Map();
    this._events = [];
    this.revision = 0;
    this.tick_count = 0;
    this.dropped_events = 0;
    return { ok: true };
  };
  ActorArt.prototype.reset_runtime = function () {
    this._actors = new Map();
    this._events = [];
    this.revision = 0;
    this.tick_count = 0;
    this.dropped_events = 0;
    return { ok: true };
  };

  function createActorArt(config) {
    var raw = arguments.length === 0 || config === undefined ? {} : config;
    try {
      return new ActorArt(normConfig(raw));
    } catch (e) {
      if (e instanceof ActorArtError) throw new ActorArtError("invalid_config", e.field, e.detail);
      throw e;
    }
  }

  function demoRun() {
    var art = createActorArt();
    art.register_asset({ id: "hero_sheet", src: "assets/warrior2.png", width: 72, height: 48 });
    art.register_asset({ id: "boar_sheet", src: "assets/boar.png", width: 96, height: 36 });
    art.register_appearance({
      id: "hero_swordsman", name: "剑士", kind: "player",
      draw_size: { width: 72, height: 48 },
      placeholder: { shape: "circle", radius: 11, fill: "#2b7de9", label: "P" },
      clips: {
        idle: {
          asset_id: "hero_sheet",
          grid: { frame_width: 24, frame_height: 24, order: "row_major", count: 2 },
          fps: 4, loop_mode: "loop", priority: 0, interruptible: true
        },
        attack: {
          asset_id: "hero_sheet",
          frames: [
            { x: 0, y: 0, width: 24, height: 24 },
            { x: 24, y: 0, width: 24, height: 24 },
            { x: 48, y: 0, width: 24, height: 24 },
            { x: 0, y: 24, width: 24, height: 24 }
          ],
          fps: 8, loop_mode: "once_return", next_state: "idle",
          priority: 20, interruptible: false,
          events: [{ frame: 2, name: "attack_hit_frame", payload: { power: 1 } }]
        },
        dead: {
          asset_id: "hero_sheet", single: true,
          fps: 2, loop_mode: "once_hold", priority: 100, interruptible: false
        }
      },
      states: {
        idle: { clip_id: "idle", priority: 0, interruptible: true },
        attack: { clip_id: "attack", priority: 20, interruptible: false },
        dead: { clip_id: "dead", priority: 100, interruptible: false, loop_mode: "once_hold" }
      }
    });
    var steps = {};
    steps.bind_hero = art.bind_actor({ actor_id: "hero", appearance_id: "hero_swordsman" });
    steps.bind_puppet = art.bind_actor({ actor_id: "puppet", appearance_id: null });
    steps.tick1 = art.tick(0.25);
    steps.attack = art.set_state("hero", "attack");
    steps.tick2 = art.tick(0.30);
    steps.after_attack = art.get_actor("hero");
    steps.move_rejected = art.set_state("hero", "idle");
    steps.force_attack = art.set_state("hero", "attack", { force: true });
    steps.tick3 = art.tick(1.0);
    steps.transform = art.set_transform("hero", { scale: 1.5, flip_x: true });
    steps.flash = art.trigger_flash("hero", { color: "#ffffff", alpha: 0.8, duration: 0.2 });
    steps.tick4 = art.tick(0.1);
    steps.draw_before_dead = art.get_draw_list();
    steps.dead = art.set_state("hero", "dead");
    steps.dead_leave = art.set_state("hero", "idle");
    steps.play_dead = art.play_clip("hero", "idle");
    steps.tick5 = art.tick(1.0);
    steps.draw_after_dead = art.get_draw_list();
    steps.events = art.drain_events();
    steps.view = art.get_view();
    steps.summary = art.get_summary();
    return { schema: SCHEMA, module_id: MODULE_ID, version: VERSION, steps: steps };
  }

  var aliases = {
    register_asset: "registerAsset", get_asset: "getAsset", list_assets: "listAssets", unregister_asset: "unregisterAsset",
    register_appearance: "registerAppearance", get_appearance: "getAppearance", list_appearances: "listAppearances", unregister_appearance: "unregisterAppearance",
    bind_actor: "bindActor", rebind_actor: "rebindActor", unbind_actor: "unbindActor", list_actors: "listActors", get_actor: "getActor", get_actor_view: "getActorView",
    set_state: "setState", play_clip: "playClip", tick_actor: "tickActor", pause_actor: "pauseActor", resume_actor: "resumeActor", set_speed: "setSpeed",
    set_transform: "setTransform", trigger_flash: "triggerFlash", clear_flash: "clearFlash", get_draw_list: "getDrawList", get_summary: "getSummary",
    get_view: "getView", get_event_count: "getEventCount", drain_events: "drainEvents", reset_runtime: "resetRuntime"
  };
  Object.keys(aliases).forEach(function (snake) {
    ActorArt.prototype[aliases[snake]] = ActorArt.prototype[snake];
  });

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME, VERSION: VERSION,
    PROVIDES: PROVIDES, REQUIRES: REQUIRES,
    ART_CONFIG_SCHEMA: ART_CONFIG_SCHEMA, APPEARANCE_SCHEMA: APPEARANCE_SCHEMA, ACTOR_ART_VIEW_SCHEMA: ACTOR_ART_VIEW_SCHEMA,
    APPEARANCE_KINDS: APPEARANCE_KINDS, LOOP_MODES: LOOP_MODES, STYLE_SHAPES: STYLE_SHAPES,
    EVENT_TYPES: EVENT_TYPES, FAIL_REASONS: FAIL_REASONS,
    DEFAULT_CONFIG: DEFAULT_CONFIG, DEFAULT_STYLE: DEFAULT_STYLE, DEFAULT_ANCHOR: DEFAULT_ANCHOR,
    DEFAULT_CLIP_FPS: DEFAULT_CLIP_FPS, DEFAULT_LOOP_MODE: DEFAULT_LOOP_MODE, DEFAULT_PRIORITY: DEFAULT_PRIORITY,
    ActorArtError: ActorArtError, ActorArt: ActorArt,
    createActorArt: createActorArt, create_actor_art: createActorArt,
    demoRun: demoRun, demo_run: demoRun, clone: clone
  };
});