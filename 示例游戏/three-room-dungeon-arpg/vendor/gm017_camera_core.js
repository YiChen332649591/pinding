/* GM017 摄像机（2D 镜头与视口裁剪通用模板）· v0.1.0 浏览器 / Node 共用核心（UMD 经典脚本）
 * 接口：IF-054 camera.control / IF-055 camera.view / IF-056 camera.cull
 * 与 standard/python/main.py 同口径；请用 Node tests/test_camera_core.js --parity 核对。
 * 纯数据内核：不绘制、不读真实时钟、不轮询实体、不持有实体引用。
 */
(function (root, factory) {
  "use strict";
  var api = factory(root || globalThis);
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM017Core = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:camera-2d";
  var MODULE_CODE = "GM017";
  var MODULE_NAME = "摄像机（2D 镜头与视口裁剪通用模板）";
  var VERSION = "0.1.0";
  var PROVIDES = ["camera.control", "camera.view", "camera.cull"];
  var REQUIRES = [];

  var CAMERA_VIEW_SCHEMA = "gameplug.camera_view/1.0";
  var CULL_RESULT_SCHEMA = "gameplug.cull_result/1.0";

  var MODES = ["fixed", "follow", "manual", "scripted"];
  var BOUNDS_BEHAVIORS = ["clamp", "none"];
  var SNAP_MODES = ["none", "integer"];
  var EVENT_TYPES = [
    "camera_mode_changed",
    "camera_target_changed",
    "camera_viewport_changed",
    "camera_bounds_changed",
    "camera_zoom_changed",
    "camera_bounds_hit",
    "camera_snapped"
  ];
  var RESERVED_EVENT_TYPES = [
    "camera_override_pushed",
    "camera_override_popped",
    "camera_effect_started",
    "camera_effect_ended"
  ];
  var FAIL_REASONS = [
    "invalid_config", "invalid_argument", "invalid_viewport", "invalid_bounds",
    "invalid_mode", "invalid_target", "invalid_position", "invalid_zoom",
    "zoom_out_of_range", "invalid_follow", "invalid_dt", "invalid_margin",
    "invalid_items", "invalid_item", "duplicate_item_id", "unsupported_feature"
  ];
  var RESERVED_FEATURES = {
    apply_effect: "P1", clear_effects: "P1", push_override: "P1", pop_override: "P1",
    list_overrides: "P1", save_view_preset: "P1", restore_view_preset: "P1", set_snap_integer: "P1"
  };

  var DEFAULT_VIEWPORT = { width: 1280, height: 720 };
  var DEFAULT_POSITION = { x: 0, y: 0 };
  var DEFAULT_ZOOM = 1;
  var DEFAULT_ZOOM_MIN = 0.25;
  var DEFAULT_ZOOM_MAX = 4;
  var DEFAULT_ZOOM_SMOOTHING = 10;
  var DEFAULT_MODE = "fixed";
  var DEFAULT_FOLLOW = {
    smoothing: 8,
    deadzone: { width: 0, height: 0, offset_x: 0, offset_y: 0 },
    offset: { x: 0, y: 0 },
    teleport_distance: 0
  };
  var DEFAULT_BOUNDS_BEHAVIOR = "clamp";
  var DEFAULT_SNAP = "none";
  var DEFAULT_CULL_MARGIN = 64;

  var CONFIG_KEYS = [
    "viewport", "position", "zoom", "zoom_min", "zoom_max", "zoom_smoothing",
    "mode", "follow", "bounds", "bounds_behavior", "snap", "cull_margin"
  ];
  var FOLLOW_KEYS = ["smoothing", "deadzone", "offset", "teleport_distance"];
  var DEADZONE_KEYS = ["width", "height", "offset_x", "offset_y"];
  var OFFSET_KEYS = ["x", "y"];
  var BOUNDS_KEYS = ["x", "y", "width", "height"];
  var EPS = 1e-9;

  function hasKey(obj, key) { return Object.prototype.hasOwnProperty.call(obj, key); }
  function isObj(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function isNumber(v) { return typeof v === "number" && Number.isFinite(v); }
  function clone(v) {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(clone);
    var out = {};
    Object.keys(v).forEach(function (k) { out[k] = clone(v[k]); });
    return out;
  }
  function deepEqual(a, b) {
    if (a === b) return true;
    if (typeof a !== typeof b) return false;
    if (a === null || b === null) return false;
    if (typeof a !== "object") return false;
    var ia = Array.isArray(a);
    var ib = Array.isArray(b);
    if (ia !== ib) return false;
    if (ia) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
      return true;
    }
    var ka = Object.keys(a);
    var kb = Object.keys(b);
    if (ka.length !== kb.length) return false;
    for (var j = 0; j < ka.length; j++) {
      if (!hasKey(b, ka[j])) return false;
      if (!deepEqual(a[ka[j]], b[ka[j]])) return false;
    }
    return true;
  }
  function fail(error, extra) {
    var out = { ok: false, error: error };
    if (extra) Object.keys(extra).forEach(function (k) { out[k] = extra[k]; });
    return out;
  }

  function CameraError(code, field, detail) {
    this.name = "CameraError";
    this.code = code || "invalid_config";
    this.field = field || null;
    this.detail = detail || null;
    var msg = this.code;
    if (this.field) msg += " (" + this.field + ")";
    if (this.detail) msg += ": " + this.detail;
    this.message = msg;
  }
  CameraError.prototype = Object.create(Error.prototype);
  CameraError.prototype.constructor = CameraError;

  function validateViewport(raw, opts) {
    var fill = opts.fillDefaults;
    var code = opts.code || "invalid_viewport";
    var field = opts.field || "viewport";
    if (!isObj(raw)) throw new CameraError(code === "invalid_viewport" ? "invalid_argument" : code, field);
    Object.keys(raw).forEach(function (k) {
      if (k !== "width" && k !== "height") throw new CameraError(code, field + "." + k);
    });
    var out = {};
    ["width", "height"].forEach(function (k) {
      if (hasKey(raw, k)) {
        if (!isNumber(raw[k]) || raw[k] <= 0) throw new CameraError(code, field + "." + k);
        out[k] = raw[k];
      } else if (fill) {
        out[k] = DEFAULT_VIEWPORT[k];
      } else {
        throw new CameraError(code, field + "." + k);
      }
    });
    return out;
  }

  function validatePosition(raw, opts) {
    var fill = opts.fillDefaults;
    var code = opts.code || "invalid_position";
    var field = opts.field || "position";
    if (!isObj(raw)) throw new CameraError(code === "invalid_position" ? "invalid_argument" : code, field);
    Object.keys(raw).forEach(function (k) {
      if (k !== "x" && k !== "y") throw new CameraError(code, field + "." + k);
    });
    var out = {};
    ["x", "y"].forEach(function (k) {
      if (hasKey(raw, k)) {
        if (!isNumber(raw[k])) throw new CameraError(code, field + "." + k);
        out[k] = raw[k];
      } else if (fill) {
        out[k] = DEFAULT_POSITION[k];
      } else {
        throw new CameraError(code, field + "." + k);
      }
    });
    return out;
  }

  function validateBounds(raw, opts) {
    var code = (opts && opts.code) || "invalid_bounds";
    var field = (opts && opts.field) || "bounds";
    if (raw === null) return null;
    if (!isObj(raw)) throw new CameraError(code === "invalid_bounds" ? "invalid_argument" : code, field);
    Object.keys(raw).forEach(function (k) {
      if (BOUNDS_KEYS.indexOf(k) < 0) throw new CameraError(code, field + "." + k);
    });
    var out = {};
    BOUNDS_KEYS.forEach(function (k) {
      if (!hasKey(raw, k)) throw new CameraError(code, field + "." + k);
      if (!isNumber(raw[k])) throw new CameraError(code, field + "." + k);
      if ((k === "width" || k === "height") && raw[k] < 0) throw new CameraError(code, field + "." + k);
      out[k] = raw[k];
    });
    return out;
  }

  function validateDeadzone(raw, opts) {
    var code = opts.code || "invalid_follow";
    var field = opts.field || "follow.deadzone";
    if (!isObj(raw)) throw new CameraError(code, field);
    Object.keys(raw).forEach(function (k) {
      if (DEADZONE_KEYS.indexOf(k) < 0) throw new CameraError(code, field + "." + k);
    });
    var out = {};
    DEADZONE_KEYS.forEach(function (k) {
      if (hasKey(raw, k)) {
        if (!isNumber(raw[k])) throw new CameraError(code, field + "." + k);
        if ((k === "width" || k === "height") && raw[k] < 0) throw new CameraError(code, field + "." + k);
        out[k] = raw[k];
      } else if (opts.fillDefaults) {
        out[k] = DEFAULT_FOLLOW.deadzone[k];
      } else {
        throw new CameraError(code, field + "." + k);
      }
    });
    return out;
  }

  function validateOffset(raw, opts) {
    var code = opts.code || "invalid_follow";
    var field = opts.field || "follow.offset";
    if (!isObj(raw)) throw new CameraError(code, field);
    Object.keys(raw).forEach(function (k) {
      if (OFFSET_KEYS.indexOf(k) < 0) throw new CameraError(code, field + "." + k);
    });
    var out = {};
    OFFSET_KEYS.forEach(function (k) {
      if (hasKey(raw, k)) {
        if (!isNumber(raw[k])) throw new CameraError(code, field + "." + k);
        out[k] = raw[k];
      } else if (opts.fillDefaults) {
        out[k] = DEFAULT_FOLLOW.offset[k];
      } else {
        throw new CameraError(code, field + "." + k);
      }
    });
    return out;
  }

  function validateFollow(raw, opts) {
    var fill = opts.fillDefaults;
    var code = opts.code || "invalid_follow";
    var field = opts.field || "follow";
    if (!isObj(raw)) throw new CameraError(code, field);
    Object.keys(raw).forEach(function (k) {
      if (FOLLOW_KEYS.indexOf(k) < 0) throw new CameraError(code, field + "." + k);
    });
    var out = {};
    if (hasKey(raw, "smoothing")) {
      if (!isNumber(raw.smoothing) || raw.smoothing < 0) throw new CameraError(code, field + ".smoothing");
      out.smoothing = raw.smoothing;
    } else if (fill) out.smoothing = DEFAULT_FOLLOW.smoothing;
    else throw new CameraError(code, field + ".smoothing");

    if (hasKey(raw, "deadzone")) out.deadzone = validateDeadzone(raw.deadzone, { code: code, field: field + ".deadzone", fillDefaults: fill });
    else if (fill) out.deadzone = clone(DEFAULT_FOLLOW.deadzone);
    else throw new CameraError(code, field + ".deadzone");

    if (hasKey(raw, "offset")) out.offset = validateOffset(raw.offset, { code: code, field: field + ".offset", fillDefaults: fill });
    else if (fill) out.offset = clone(DEFAULT_FOLLOW.offset);
    else throw new CameraError(code, field + ".offset");

    if (hasKey(raw, "teleport_distance")) {
      if (!isNumber(raw.teleport_distance) || raw.teleport_distance < 0) throw new CameraError(code, field + ".teleport_distance");
      out.teleport_distance = raw.teleport_distance;
    } else if (fill) out.teleport_distance = DEFAULT_FOLLOW.teleport_distance;
    else throw new CameraError(code, field + ".teleport_distance");
    return out;
  }

  function normalizeConfig(raw) {
    if (!isObj(raw)) throw new CameraError("invalid_config", "$");
    Object.keys(raw).forEach(function (k) {
      if (CONFIG_KEYS.indexOf(k) < 0) throw new CameraError("invalid_config", k);
    });
    var out = {};
    if (hasKey(raw, "viewport")) out.viewport = validateViewport(raw.viewport, { fillDefaults: true, code: "invalid_config", field: "viewport" });
    else out.viewport = clone(DEFAULT_VIEWPORT);
    if (hasKey(raw, "position")) out.position = validatePosition(raw.position, { fillDefaults: true, code: "invalid_config", field: "position" });
    else out.position = clone(DEFAULT_POSITION);

    [["zoom", DEFAULT_ZOOM], ["zoom_min", DEFAULT_ZOOM_MIN], ["zoom_max", DEFAULT_ZOOM_MAX]].forEach(function (pair) {
      var k = pair[0];
      if (hasKey(raw, k)) {
        if (!isNumber(raw[k]) || raw[k] <= 0) throw new CameraError("invalid_config", k);
        out[k] = raw[k];
      } else out[k] = pair[1];
    });
    if (out.zoom_min > out.zoom_max) throw new CameraError("invalid_config", "zoom_min");
    if (out.zoom < out.zoom_min || out.zoom > out.zoom_max) throw new CameraError("invalid_config", "zoom");

    if (hasKey(raw, "zoom_smoothing")) {
      if (!isNumber(raw.zoom_smoothing) || raw.zoom_smoothing < 0) throw new CameraError("invalid_config", "zoom_smoothing");
      out.zoom_smoothing = raw.zoom_smoothing;
    } else out.zoom_smoothing = DEFAULT_ZOOM_SMOOTHING;

    if (hasKey(raw, "mode")) {
      if (typeof raw.mode !== "string" || MODES.indexOf(raw.mode) < 0) throw new CameraError("invalid_config", "mode");
      out.mode = raw.mode;
    } else out.mode = DEFAULT_MODE;

    if (hasKey(raw, "follow")) out.follow = validateFollow(raw.follow, { fillDefaults: true, code: "invalid_config", field: "follow" });
    else out.follow = clone(DEFAULT_FOLLOW);

    if (hasKey(raw, "bounds")) {
      out.bounds = raw.bounds === null ? null : validateBounds(raw.bounds, { code: "invalid_config", field: "bounds" });
    } else out.bounds = null;

    if (hasKey(raw, "bounds_behavior")) {
      if (typeof raw.bounds_behavior !== "string" || BOUNDS_BEHAVIORS.indexOf(raw.bounds_behavior) < 0) throw new CameraError("invalid_config", "bounds_behavior");
      out.bounds_behavior = raw.bounds_behavior;
    } else out.bounds_behavior = DEFAULT_BOUNDS_BEHAVIOR;

    if (hasKey(raw, "snap")) {
      if (typeof raw.snap !== "string" || SNAP_MODES.indexOf(raw.snap) < 0) throw new CameraError("invalid_config", "snap");
      if (raw.snap === "integer") throw new CameraError("invalid_config", "snap", "integer is P1; P0 only accepts none");
      out.snap = raw.snap;
    } else out.snap = DEFAULT_SNAP;

    if (hasKey(raw, "cull_margin")) {
      if (!isNumber(raw.cull_margin) || raw.cull_margin < 0) throw new CameraError("invalid_config", "cull_margin");
      out.cull_margin = raw.cull_margin;
    } else out.cull_margin = DEFAULT_CULL_MARGIN;

    return out;
  }

  function validateTarget(raw) {
    if (raw === null) return null;
    if (!isObj(raw)) throw new CameraError("invalid_target", "target");
    var targetId = raw.target_id;
    if (typeof targetId !== "string" || targetId.trim().length === 0) throw new CameraError("invalid_target", "target.target_id");
    ["x", "y"].forEach(function (k) {
      if (!hasKey(raw, k) || !isNumber(raw[k])) throw new CameraError("invalid_target", "target." + k);
    });
    var out = { target_id: targetId, x: raw.x, y: raw.y };
    ["vx", "vy"].forEach(function (k) {
      if (hasKey(raw, k)) {
        if (!isNumber(raw[k])) throw new CameraError("invalid_target", "target." + k);
        out[k] = raw[k];
      }
    });
    return out;
  }

  function validateOptions(options, allowed, code) {
    if (options === undefined || options === null) return {};
    if (!isObj(options)) throw new CameraError(code, "options");
    Object.keys(options).forEach(function (k) {
      if (allowed.indexOf(k) < 0) throw new CameraError(code, "options." + k);
    });
    return options;
  }

  function Camera2D(normalizedConfig) {
    this._initial_config = clone(normalizedConfig);
    this.config = clone(normalizedConfig);
    this.base = clone(this.config.position);
    this.zoom = this.config.zoom;
    this.target_zoom = this.zoom;
    this.mode = this.config.mode;
    this.target = null;
    this.bounds = clone(this.config.bounds);
    this.effects = [];
    this._last_bounds_hit = { x: false, y: false };
    this.revision = 0;
    this._events = [];
    this._seq = 0;
    this.tick_count = 0;
    this.cull_count = 0;
  }

  Camera2D.prototype._publishChange = function () { this.revision += 1; };

  Camera2D.prototype._emit = function (type, payload) {
    this._seq += 1;
    this._events.push({ seq: this._seq, type: type, revision: this.revision, payload: clone(payload) });
  };

  Camera2D.prototype._boundsActive = function () {
    return this.bounds !== null && this.config.bounds_behavior === "clamp";
  };

  Camera2D.prototype._clampBase = function (base, zoom) {
    if (!this._boundsActive()) return { x: base.x, y: base.y };
    var hw = this.config.viewport.width / (2 * zoom);
    var hh = this.config.viewport.height / (2 * zoom);
    var b = this.bounds;
    var out = {};
    if (b.width >= 2 * hw) {
      var lo = b.x + hw;
      var hi = b.x + b.width - hw;
      out.x = Math.min(Math.max(base.x, lo), hi);
    } else out.x = b.x + b.width / 2;
    if (b.height >= 2 * hh) {
      var top = b.y + hh;
      var bottom = b.y + b.height - hh;
      out.y = Math.min(Math.max(base.y, top), bottom);
    } else out.y = b.y + b.height / 2;
    return out;
  };

  Camera2D.prototype._constrainAfter = function (requestedBase, requestedZoom, oldBase) {
    var clamped = this._clampBase(requestedBase, requestedZoom);
    var axes = {
      x: clamped.x !== requestedBase.x && clamped.x !== oldBase.x,
      y: clamped.y !== requestedBase.y && clamped.y !== oldBase.y
    };
    return { clamped: clamped, axes: axes };
  };

  Camera2D.prototype._visibleRectFor = function (effective, zoom, viewport) {
    var w = viewport.width / zoom;
    var h = viewport.height / zoom;
    return { x: effective.x - w / 2, y: effective.y - h / 2, width: w, height: h };
  };

  Camera2D.prototype._effective = function () {
    var eff = { x: this.base.x, y: this.base.y };
    for (var i = 0; i < this.effects.length; i++) {
      var fx = this.effects[i];
      if (isObj(fx)) {
        eff.x += fx.offset_x || 0;
        eff.y += fx.offset_y || 0;
      }
    }
    return eff;
  };

  Camera2D.prototype._view = function () {
    var eff = this._effective();
    var vp = this.config.viewport;
    var zoom = this.zoom;
    var rect = this._visibleRectFor(eff, zoom, vp);
    return {
      schema: CAMERA_VIEW_SCHEMA,
      module_id: MODULE_ID,
      version: VERSION,
      revision: this.revision,
      mode: this.mode,
      base: clone(this.base),
      effective: eff,
      zoom: zoom,
      target_zoom: this.target_zoom,
      viewport: clone(vp),
      visible_rect: rect,
      target_id: this.target ? this.target.target_id : null,
      bounds: clone(this.bounds),
      bounds_hit: clone(this._last_bounds_hit),
      snap: this.config.snap,
      render: {
        scale: zoom,
        offset_x: vp.width / 2 - eff.x * zoom,
        offset_y: vp.height / 2 - eff.y * zoom,
        center: clone(eff),
        world_to_screen: "screen_x = world_x * scale + offset_x; screen_y = world_y * scale + offset_y"
      },
      effects: clone(this.effects)
    };
  };

  // ---------- 8.1 构造与配置 ----------
  Camera2D.prototype.set_viewport = function (viewport) {
    var vp;
    try { vp = validateViewport(viewport, { fillDefaults: false, code: "invalid_viewport", field: "viewport" }); }
    catch (e) { return fail(e.code, { field: e.field }); }
    var oldVp = this.config.viewport;
    if (deepEqual(vp, oldVp)) return { ok: true, changed: false, revision: this.revision };
    var oldBase = clone(this.base);
    this.config.viewport = clone(vp);
    var res = this._constrainAfter(oldBase, this.zoom, oldBase);
    var baseChanged = !deepEqual(res.clamped, oldBase);
    this.base = res.clamped;
    this._last_bounds_hit = res.axes;
    this._publishChange();
    this._emit("camera_viewport_changed", { width: vp.width, height: vp.height });
    if (res.axes.x || res.axes.y) this._emit("camera_bounds_hit", { axes: axisList(res.axes), base: clone(this.base) });
    return { ok: true, changed: true, revision: this.revision, base_changed: baseChanged };
  };

  Camera2D.prototype.set_bounds = function (bounds) {
    var b;
    try { b = bounds === null ? null : validateBounds(bounds, { code: "invalid_bounds", field: "bounds" }); }
    catch (e) { return fail(e.code, { field: e.field }); }
    if (deepEqual(b, this.bounds)) return { ok: true, changed: false, revision: this.revision };
    var oldBase = clone(this.base);
    this.bounds = clone(b);
    var res = this._constrainAfter(oldBase, this.zoom, oldBase);
    this.base = res.clamped;
    this._last_bounds_hit = res.axes;
    this._publishChange();
    this._emit("camera_bounds_changed", { bounds: clone(this.bounds) });
    if (res.axes.x || res.axes.y) this._emit("camera_bounds_hit", { axes: axisList(res.axes), base: clone(this.base) });
    return { ok: true, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_bounds_behavior = function (behavior) {
    if (typeof behavior !== "string") return fail("invalid_argument", { field: "behavior" });
    if (BOUNDS_BEHAVIORS.indexOf(behavior) < 0) return fail("invalid_config", { field: "behavior" });
    if (behavior === this.config.bounds_behavior) return { ok: true, changed: false, revision: this.revision };
    var oldBase = clone(this.base);
    this.config.bounds_behavior = behavior;
    var res = this._constrainAfter(oldBase, this.zoom, oldBase);
    this.base = res.clamped;
    this._last_bounds_hit = res.axes;
    this._publishChange();
    if (res.axes.x || res.axes.y) this._emit("camera_bounds_hit", { axes: axisList(res.axes), base: clone(this.base) });
    return { ok: true, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_follow_config = function (follow) {
    var f;
    try { f = validateFollow(follow, { fillDefaults: true, code: "invalid_follow", field: "follow" }); }
    catch (e) { return fail(e.code, { field: e.field }); }
    if (deepEqual(f, this.config.follow)) return { ok: true, changed: false, revision: this.revision };
    this.config.follow = clone(f);
    this._publishChange();
    return { ok: true, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_zoom_limits = function (zoomMin, zoomMax) {
    if (!isNumber(zoomMin) || !isNumber(zoomMax) || zoomMin <= 0 || zoomMax <= 0 || zoomMin > zoomMax) return fail("invalid_zoom", { field: "zoom_limits" });
    if (this.zoom < zoomMin || this.zoom > zoomMax) return fail("invalid_zoom", { field: "zoom_limits" });
    if (zoomMin === this.config.zoom_min && zoomMax === this.config.zoom_max) return { ok: true, changed: false, revision: this.revision };
    this.config.zoom_min = zoomMin;
    this.config.zoom_max = zoomMax;
    this._publishChange();
    return { ok: true, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_cull_margin = function (margin) {
    if (!isNumber(margin) || margin < 0) return fail("invalid_margin", { field: "margin" });
    if (margin === this.config.cull_margin) return { ok: true, changed: false, revision: this.revision };
    this.config.cull_margin = margin;
    this._publishChange();
    return { ok: true, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_snap = function (mode) {
    if (typeof mode !== "string") return fail("invalid_argument", { field: "mode" });
    if (mode === "integer") return fail("unsupported_feature", { feature: "integer_snap", field: "mode" });
    if (mode !== "none") return fail("invalid_config", { field: "mode" });
    return { ok: true, changed: false, revision: this.revision };
  };

  // ---------- 8.2 模式、目标与手动控制 ----------
  Camera2D.prototype.set_mode = function (mode) {
    if (typeof mode !== "string" || MODES.indexOf(mode) < 0) return fail("invalid_mode", { field: "mode" });
    if (mode === this.mode) return { ok: true, mode: this.mode, changed: false };
    var old = this.mode;
    this.mode = mode;
    this._publishChange();
    this._emit("camera_mode_changed", { from: old, to: mode });
    return { ok: true, mode: mode, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_target = function (target) {
    var t;
    try { t = validateTarget(target); }
    catch (e) { return fail(e.code, { field: e.field }); }
    var oldId = this.target ? this.target.target_id : null;
    var newId = t ? t.target_id : null;
    this.target = clone(t);
    var changedId = oldId !== newId;
    if (changedId) {
      this._publishChange();
      this._emit("camera_target_changed", { from_target_id: oldId, to_target_id: newId });
    }
    return { ok: true, target_id: newId, changed_target_id: changedId };
  };

  Camera2D.prototype._applyPositionRequest = function (requested) {
    var oldBase = clone(this.base);
    var res = this._constrainAfter(requested, this.zoom, oldBase);
    var clamped = res.axes.x || res.axes.y;
    if (deepEqual(res.clamped, oldBase)) {
      return { ok: true, base: clone(oldBase), clamped: clamped, changed: false, revision: this.revision };
    }
    this.base = res.clamped;
    this._last_bounds_hit = res.axes;
    this._publishChange();
    if (res.axes.x || res.axes.y) this._emit("camera_bounds_hit", { axes: axisList(res.axes), base: clone(this.base) });
    return { ok: true, base: clone(this.base), clamped: clamped, changed: true, revision: this.revision };
  };

  Camera2D.prototype.set_position = function (x, y) {
    if (!isNumber(x)) return fail("invalid_position", { field: "x" });
    if (!isNumber(y)) return fail("invalid_position", { field: "y" });
    return this._applyPositionRequest({ x: x, y: y });
  };

  Camera2D.prototype.pan_by = function (dx, dy, options) {
    if (!isNumber(dx)) return fail("invalid_position", { field: "dx" });
    if (!isNumber(dy)) return fail("invalid_position", { field: "dy" });
    var opts;
    try { opts = validateOptions(options, ["space"], "invalid_argument"); }
    catch (e) { return fail(e.code, { field: e.field }); }
    var space = hasKey(opts, "space") ? opts.space : "world";
    if (space !== "world" && space !== "screen") return fail("invalid_argument", { field: "options.space" });
    var wdx = space === "screen" ? dx / this.zoom : dx;
    var wdy = space === "screen" ? dy / this.zoom : dy;
    return this._applyPositionRequest({ x: this.base.x + wdx, y: this.base.y + wdy });
  };

  // ---------- 8.3 缩放 ----------
  Camera2D.prototype._parseZoomOptions = function (options) {
    var opts;
    try { opts = validateOptions(options, ["smooth"], "invalid_argument"); }
    catch (e) { return { error: fail(e.code, { field: e.field }) }; }
    var smooth = hasKey(opts, "smooth") ? opts.smooth : false;
    if (typeof smooth !== "boolean") return { error: fail("invalid_argument", { field: "options.smooth" }) };
    return { smooth: smooth };
  };

  Camera2D.prototype.set_zoom = function (value, options) {
    if (!isNumber(value) || value <= 0) return fail("invalid_zoom", { field: "value" });
    var parsed = this._parseZoomOptions(options);
    if (parsed.error) return parsed.error;
    if (value < this.config.zoom_min || value > this.config.zoom_max) return fail("zoom_out_of_range", { field: "value" });
    if (parsed.smooth) {
      if (value === this.target_zoom) return { ok: true, zoom: this.zoom, target_zoom: this.target_zoom, changed: false, revision: this.revision };
      var oldTarget = this.target_zoom;
      this.target_zoom = value;
      this._publishChange();
      this._emit("camera_zoom_changed", { from: oldTarget, to: value, reason: "target" });
      return { ok: true, zoom: this.zoom, target_zoom: this.target_zoom, changed: true, revision: this.revision };
    }
    if (value === this.zoom && value === this.target_zoom) {
      return { ok: true, zoom: this.zoom, target_zoom: this.target_zoom, changed: false, revision: this.revision };
    }
    var oldZoom = this.zoom;
    var oldBase = clone(this.base);
    this.zoom = value;
    this.target_zoom = value;
    var res = this._constrainAfter(oldBase, this.zoom, oldBase);
    this.base = res.clamped;
    this._last_bounds_hit = res.axes;
    this._publishChange();
    this._emit("camera_zoom_changed", { from: oldZoom, to: value, reason: "set" });
    if (res.axes.x || res.axes.y) this._emit("camera_bounds_hit", { axes: axisList(res.axes), base: clone(this.base) });
    return { ok: true, zoom: this.zoom, target_zoom: this.target_zoom, changed: true, revision: this.revision };
  };

  Camera2D.prototype.zoom_by = function (delta, options) {
    if (!isNumber(delta)) return fail("invalid_zoom", { field: "delta" });
    var parsed = this._parseZoomOptions(options);
    if (parsed.error) return parsed.error;
    var smooth = parsed.smooth;
    var baseValue = smooth ? this.target_zoom : this.zoom;
    var result = baseValue + delta;
    if (result < this.config.zoom_min) result = this.config.zoom_min;
    else if (result > this.config.zoom_max) result = this.config.zoom_max;
    return this.set_zoom(result, smooth ? { smooth: true } : undefined);
  };

  // ---------- 8.4 主推进与投影查询 ----------
  Camera2D.prototype.tick = function (dt) {
    if (!isNumber(dt) || dt < 0) return fail("invalid_dt", { field: "dt" });
    this.tick_count += 1;
    if (dt === 0) {
      return {
        ok: true, revision: this.revision, base: clone(this.base), effective: this._effective(),
        zoom: this.zoom, bounds_hit: clone(this._last_bounds_hit), changed: false
      };
    }
    var oldBase = clone(this.base);
    var oldZoom = this.zoom;
    var oldFlags = clone(this._last_bounds_hit);
    var requested = clone(this.base);
    var snapped = false;
    var snappedTargetId = null;

    if (this.mode === "follow" && this.target !== null) {
      var f = this.config.follow;
      var dz = f.deadzone;
      var off = f.offset;
      var focus = { x: this.target.x + off.x, y: this.target.y + off.y };
      var cx = this.base.x + dz.offset_x;
      var cy = this.base.y + dz.offset_y;
      var left = cx - dz.width / 2;
      var right = cx + dz.width / 2;
      var top = cy - dz.height / 2;
      var bottom = cy + dz.height / 2;
      var desired = { x: this.base.x, y: this.base.y };
      if (focus.x > right) desired.x = this.base.x + (focus.x - right);
      else if (focus.x < left) desired.x = this.base.x + (focus.x - left);
      if (focus.y > bottom) desired.y = this.base.y + (focus.y - bottom);
      else if (focus.y < top) desired.y = this.base.y + (focus.y - top);

      var tele = f.teleport_distance;
      var dist = Math.hypot(focus.x - this.base.x, focus.y - this.base.y);
      if (tele > 0 && dist > tele) {
        requested = desired;
        snapped = true;
        snappedTargetId = this.target.target_id;
      } else {
        var alpha = f.smoothing === 0 ? 1 : 1 - Math.exp(-f.smoothing * dt);
        requested = {
          x: this.base.x + (desired.x - this.base.x) * alpha,
          y: this.base.y + (desired.y - this.base.y) * alpha
        };
      }
    }

    var reachedZoom = false;
    var newZoom = this.zoom;
    if (this.target_zoom !== this.zoom) {
      var alphaZ = this.config.zoom_smoothing === 0 ? 1 : 1 - Math.exp(-this.config.zoom_smoothing * dt);
      newZoom = this.zoom + (this.target_zoom - this.zoom) * alphaZ;
      if (alphaZ >= 1 || Math.abs(this.target_zoom - newZoom) <= EPS) {
        newZoom = this.target_zoom;
        reachedZoom = true;
      }
    }

    var res = this._constrainAfter(requested, newZoom, oldBase);
    this.base = res.clamped;
    this.zoom = newZoom;
    this._last_bounds_hit = res.axes;

    var baseChanged = !deepEqual(res.clamped, oldBase);
    var zoomChanged = newZoom !== oldZoom;
    var flagsChanged = !deepEqual(res.axes, oldFlags);
    var changed = baseChanged || zoomChanged || flagsChanged;
    if (changed) {
      this._publishChange();
      if (snapped && baseChanged) {
        this._emit("camera_snapped", { target_id: snappedTargetId, from: clone(oldBase), to: clone(this.base) });
      }
      if (reachedZoom && zoomChanged) {
        this._emit("camera_zoom_changed", { from: oldZoom, to: newZoom, reason: "smoothing" });
      }
      if (res.axes.x || res.axes.y) this._emit("camera_bounds_hit", { axes: axisList(res.axes), base: clone(this.base) });
    }
    return {
      ok: true, revision: this.revision, base: clone(this.base), effective: this._effective(),
      zoom: this.zoom, bounds_hit: clone(this._last_bounds_hit), changed: changed
    };
  };

  Camera2D.prototype.get_visible_rect = function (options) {
    var opts;
    try { opts = validateOptions(options, ["margin"], "invalid_margin"); }
    catch (e) { return fail(e.code, { field: e.field }); }
    var margin = hasKey(opts, "margin") ? opts.margin : 0;
    if (!isNumber(margin) || margin < 0) return fail("invalid_margin", { field: "margin" });
    var rect = this._visibleRectFor(this._effective(), this.zoom, this.config.viewport);
    return {
      x: rect.x - margin, y: rect.y - margin,
      width: rect.width + 2 * margin, height: rect.height + 2 * margin
    };
  };

  Camera2D.prototype.world_to_screen = function (point, options) {
    if (!isObj(point) || !isNumber(point.x) || !isNumber(point.y)) return fail("invalid_argument", { field: "point" });
    var opts;
    try { opts = validateOptions(options, ["space"], "invalid_argument"); }
    catch (e) { return fail(e.code, { field: e.field }); }
    if (hasKey(opts, "space") && opts.space !== "screen") return fail("invalid_argument", { field: "options.space" });
    var eff = this._effective();
    var vp = this.config.viewport;
    return { ok: true, x: (point.x - eff.x) * this.zoom + vp.width / 2, y: (point.y - eff.y) * this.zoom + vp.height / 2 };
  };

  Camera2D.prototype.screen_to_world = function (point) {
    if (!isObj(point) || !isNumber(point.x) || !isNumber(point.y)) return fail("invalid_argument", { field: "point" });
    var eff = this._effective();
    var vp = this.config.viewport;
    return { ok: true, x: (point.x - vp.width / 2) / this.zoom + eff.x, y: (point.y - vp.height / 2) / this.zoom + eff.y };
  };

  // ---------- 8.5 视口裁剪 ----------
  Camera2D.prototype.cull_items = function (items, options) {
    if (!Array.isArray(items)) return fail("invalid_items", { field: "items" });
    var opts;
    try { opts = validateOptions(options, ["margin"], "invalid_margin"); }
    catch (e) { return fail(e.code, { field: e.field }); }
    var effectiveMargin;
    if (hasKey(opts, "margin") && opts.margin !== null && opts.margin !== undefined) {
      if (!isNumber(opts.margin) || opts.margin < 0) return fail("invalid_margin", { field: "options.margin" });
      effectiveMargin = opts.margin;
    } else effectiveMargin = this.config.cull_margin;

    var normalized = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (!isObj(item)) return fail("invalid_item", { index: i, field: "items[" + i + "]" });
      if (typeof item.id !== "string" || item.id.trim().length === 0) return fail("invalid_item", { index: i, field: "items[" + i + "].id" });
      var b = item.bounds;
      if (!isObj(b)) return fail("invalid_item", { index: i, field: "items[" + i + "].bounds" });
      var bkeys = Object.keys(b);
      for (var k = 0; k < bkeys.length; k++) {
        if (BOUNDS_KEYS.indexOf(bkeys[k]) < 0) return fail("invalid_item", { index: i, field: "items[" + i + "].bounds." + bkeys[k] });
      }
      var okBounds = true;
      for (var q = 0; q < BOUNDS_KEYS.length; q++) {
        var bk = BOUNDS_KEYS[q];
        if (!hasKey(b, bk) || !isNumber(b[bk]) || ((bk === "width" || bk === "height") && b[bk] < 0)) { okBounds = false; break; }
      }
      if (!okBounds) return fail("invalid_item", { index: i, field: "items[" + i + "].bounds" });
      var av = hasKey(item, "always_visible") ? item.always_visible : false;
      if (typeof av !== "boolean") return fail("invalid_item", { index: i, field: "items[" + i + "].always_visible" });
      var im = hasKey(item, "margin") ? item.margin : 0;
      if (!isNumber(im) || im < 0) return fail("invalid_item", { index: i, field: "items[" + i + "].margin" });
      normalized.push({ id: item.id, bounds: { x: b.x, y: b.y, width: b.width, height: b.height }, always_visible: av, margin: im });
    }

    var seen = {};
    for (var d = 0; d < normalized.length; d++) {
      var id = normalized[d].id;
      if (hasKey(seen, id)) return fail("duplicate_item_id", { index: d, id: id });
      seen[id] = true;
    }

    var vr = this._visibleRectFor(this._effective(), this.zoom, this.config.viewport);
    var rect = {
      x: vr.x - effectiveMargin, y: vr.y - effectiveMargin,
      width: vr.width + 2 * effectiveMargin, height: vr.height + 2 * effectiveMargin
    };
    var rx2 = rect.x + rect.width;
    var ry2 = rect.y + rect.height;
    var visibleIds = [];
    for (var n = 0; n < normalized.length; n++) {
      var it = normalized[n];
      if (it.always_visible) { visibleIds.push(it.id); continue; }
      var bb = it.bounds;
      var mm = it.margin;
      var left = bb.x - mm;
      var right = bb.x + bb.width + mm;
      var top = bb.y - mm;
      var bottom = bb.y + bb.height + mm;
      if (left <= rx2 && right >= rect.x && top <= ry2 && bottom >= rect.y) visibleIds.push(it.id);
    }
    this.cull_count += 1;
    var total = normalized.length;
    var visibleCount = visibleIds.length;
    return {
      ok: true, schema: CULL_RESULT_SCHEMA, module_id: MODULE_ID, version: VERSION,
      revision: this.revision, rect: rect, margin: effectiveMargin, visible_ids: visibleIds,
      visible_count: visibleCount, culled_count: total - visibleCount, total_count: total
    };
  };

  // ---------- 8.6 视图、事件、摘要与重置 ----------
  Camera2D.prototype.get_view = function () { return clone(this._view()); };

  Camera2D.prototype.drain_events = function () {
    var out = clone(this._events);
    this._events = [];
    return out;
  };

  Camera2D.prototype.get_summary = function () {
    return {
      revision: this.revision,
      mode: this.mode,
      target_id: this.target ? this.target.target_id : null,
      has_bounds: this.bounds !== null,
      zoom: this.zoom,
      visible_rect: this._visibleRectFor(this._effective(), this.zoom, this.config.viewport),
      tick_count: this.tick_count,
      cull_count: this.cull_count,
      pending_event_count: this._events.length,
      effect_count: this.effects.length
    };
  };

  Camera2D.prototype.reset = function () {
    this.config = clone(this._initial_config);
    this.base = clone(this.config.position);
    this.zoom = this.config.zoom;
    this.target_zoom = this.zoom;
    this.mode = this.config.mode;
    this.target = null;
    this.bounds = clone(this.config.bounds);
    this.effects = [];
    this._last_bounds_hit = { x: false, y: false };
    this.revision = 0;
    this._events = [];
    this._seq = 0;
    this.tick_count = 0;
    this.cull_count = 0;
    return { ok: true };
  };

  // ---------- P1 预留 ----------
  Camera2D.prototype._reserved = function (feature) {
    return fail("unsupported_feature", { feature: feature, planned: "P1" });
  };
  Camera2D.prototype.apply_effect = function () { return this._reserved("apply_effect"); };
  Camera2D.prototype.clear_effects = function () { return this._reserved("clear_effects"); };
  Camera2D.prototype.push_override = function () { return this._reserved("push_override"); };
  Camera2D.prototype.pop_override = function () { return this._reserved("pop_override"); };
  Camera2D.prototype.list_overrides = function () { return this._reserved("list_overrides"); };
  Camera2D.prototype.save_view_preset = function () { return this._reserved("save_view_preset"); };
  Camera2D.prototype.restore_view_preset = function () { return this._reserved("restore_view_preset"); };

  function axisList(axes) {
    var out = [];
    if (axes.x) out.push("x");
    if (axes.y) out.push("y");
    return out;
  }

  function createCamera(config) {
    var raw;
    if (arguments.length === 0 || config === undefined) raw = {};
    else raw = config;
    try {
      var normalized = normalizeConfig(raw);
      return new Camera2D(normalized);
    } catch (e) {
      if (e instanceof CameraError) throw new CameraError("invalid_config", e.field, e.detail);
      throw e;
    }
  }

  function demoRun() {
    var cam = createCamera({
      viewport: { width: 800, height: 600 },
      position: { x: 100, y: 100 },
      zoom: 1,
      mode: "follow",
      follow: {
        smoothing: 8,
        deadzone: { width: 100, height: 60, offset_x: 0, offset_y: 0 },
        offset: { x: 0, y: 0 },
        teleport_distance: 5000
      },
      bounds: { x: 0, y: 0, width: 1000, height: 800 },
      cull_margin: 16
    });
    cam.set_target({ target_id: "hero", x: 220, y: 160 });
    var t1 = cam.tick(0.1);
    var t2 = cam.tick(0.1);
    cam.set_target({ target_id: "hero", x: 760, y: 160 });
    var t3 = cam.tick(0.1);
    var z1 = cam.set_zoom(2, { smooth: true });
    var t4 = cam.tick(0.2);
    var pan = cam.pan_by(-40, 20, { space: "screen" });
    var cull = cam.cull_items([
      { id: "hero", bounds: { x: 740, y: 140, width: 20, height: 20 } },
      { id: "far", bounds: { x: 5000, y: 5000, width: 10, height: 10 } },
      { id: "hud", bounds: { x: 9000, y: 9000, width: 0, height: 0 }, always_visible: true }
    ]);
    var events = cam.drain_events();
    var view = cam.get_view();
    var summary = cam.get_summary();
    var rect0 = cam.get_visible_rect();
    var rect8 = cam.get_visible_rect({ margin: 8 });
    var w2s = cam.world_to_screen({ x: 200, y: 150 });
    var s2w = cam.screen_to_world({ x: w2s.x, y: w2s.y });
    return {
      schema: SCHEMA, module_id: MODULE_ID, version: VERSION,
      t1: t1, t2: t2, t3: t3, z1: z1, t4: t4, pan: pan, cull: cull,
      events: events, view: view, summary: summary,
      rect0: rect0, rect8: rect8, world_to_screen: w2s, screen_to_world: s2w
    };
  }

  // camelCase 别名
  var aliases = {
    set_viewport: "setViewport", set_bounds: "setBounds", set_bounds_behavior: "setBoundsBehavior",
    set_follow_config: "setFollowConfig", set_zoom_limits: "setZoomLimits", set_cull_margin: "setCullMargin",
    set_snap: "setSnap", set_mode: "setMode", set_target: "setTarget", set_position: "setPosition",
    pan_by: "panBy", set_zoom: "setZoom", zoom_by: "zoomBy", get_visible_rect: "getVisibleRect",
    world_to_screen: "worldToScreen", screen_to_world: "screenToWorld", cull_items: "cullItems",
    get_view: "getView", drain_events: "drainEvents", get_summary: "getSummary",
    apply_effect: "applyEffect", clear_effects: "clearEffects", push_override: "pushOverride",
    pop_override: "popOverride", list_overrides: "listOverrides", save_view_preset: "saveViewPreset",
    restore_view_preset: "restoreViewPreset"
  };
  Object.keys(aliases).forEach(function (snake) {
    Camera2D.prototype[aliases[snake]] = Camera2D.prototype[snake];
  });

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME, VERSION: VERSION,
    PROVIDES: PROVIDES, REQUIRES: REQUIRES,
    CAMERA_VIEW_SCHEMA: CAMERA_VIEW_SCHEMA, CULL_RESULT_SCHEMA: CULL_RESULT_SCHEMA,
    MODES: MODES, BOUNDS_BEHAVIORS: BOUNDS_BEHAVIORS, SNAP_MODES: SNAP_MODES,
    EVENT_TYPES: EVENT_TYPES, RESERVED_EVENT_TYPES: RESERVED_EVENT_TYPES, FAIL_REASONS: FAIL_REASONS,
    RESERVED_FEATURES: RESERVED_FEATURES,
    DEFAULT_VIEWPORT: DEFAULT_VIEWPORT, DEFAULT_POSITION: DEFAULT_POSITION,
    DEFAULT_ZOOM: DEFAULT_ZOOM, DEFAULT_ZOOM_MIN: DEFAULT_ZOOM_MIN, DEFAULT_ZOOM_MAX: DEFAULT_ZOOM_MAX,
    DEFAULT_ZOOM_SMOOTHING: DEFAULT_ZOOM_SMOOTHING, DEFAULT_MODE: DEFAULT_MODE,
    DEFAULT_FOLLOW: DEFAULT_FOLLOW, DEFAULT_BOUNDS_BEHAVIOR: DEFAULT_BOUNDS_BEHAVIOR,
    DEFAULT_SNAP: DEFAULT_SNAP, DEFAULT_CULL_MARGIN: DEFAULT_CULL_MARGIN,
    CameraError: CameraError, Camera2D: Camera2D,
    createCamera: createCamera, create_camera: createCamera,
    demoRun: demoRun, demo_run: demoRun,
    clone: clone
  };
});