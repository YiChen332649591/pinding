/*
 * GM022 攻击判定（近战、范围与弹道命中判定通用模板）· v0.2.0 标准核心（JS）
 * 接口：combat.hit / combat.hit.view（IF-061 / IF-062）
 * 纯数据命中判定内核（P0 2D + P1：3D sphere/capsule3d、split 子母弹、blockers 阻挡、
 * 快照导出导入与 reconcile_prediction 预测补偿）；零 DOM / 文件 / 网络 / 真实时钟 / 随机数。
 * 与 standard/python/main.py 双核同口径；运行期错误统一返回 {ok:false,error,...}。
 * JS 侧同时暴露 snake_case 与 camelCase 方法别名及视图 / 命中结果字段别名。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GM022 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:attack-hit";
  var MODULE_CODE = "GM022";
  var MODULE_NAME = "攻击判定（近战、范围与弹道命中判定通用模板）";
  var VERSION = "0.2.0";
  var PROVIDES = ["combat.hit", "combat.hit.view"];
  var REQUIRES = [];
  var CONFIG_SCHEMA = "gameplug.attack_hit_config/1.0";
  var VIEW_SCHEMA = "gameplug.attack_hit_view/1.0";
  var SNAPSHOT_SCHEMA = "gameplug.attack_hit_snapshot/1.0";
  var SHAPE_TYPES = ["circle", "rect", "sector", "capsule", "sphere", "capsule3d"];
  var SHAPE_TYPES_3D = ["sphere", "capsule3d"];
  var HURTBOX_TYPES = ["circle", "rect", "sphere", "capsule3d"];
  var MOTION_MODES = ["attached", "static", "linear", "host_driven"];
  var FACTIONS = ["opponents", "allies", "all"];
  var EVENT_TYPES = ["attack_started", "attack_hit", "attack_stopped", "attack_ended", "attack_split"];
  var FAIL_REASONS = [
    "invalid_config", "invalid_attack_def", "duplicate_attack_def", "unknown_attack_def",
    "attack_def_in_use", "attack_def_limit_reached", "invalid_attack", "attack_exists",
    "unknown_attack", "attack_limit_reached", "invalid_position", "invalid_argument",
    "invalid_dt", "invalid_target", "invalid_blocker", "invalid_snapshot"
  ];
  var SPLIT_TRIGGERS = ["on_hit", "on_stop", "on_end"];
  var SPLIT_SPAWN_AT = ["attack", "hit_point"];
  var MAX_SPLIT_CHILDREN = 8;
  var BLOCKER_TYPES = ["rect", "circle", "segment"];
  var DEFAULT_CONFIG = {
    schema: CONFIG_SCHEMA,
    max_attack_defs: 128,
    max_attacks: 256,
    max_events: 1024,
    default_hurtbox_radius: 14.0,
    strict_unknown_fields: true,
    max_split_depth: 2
  };
  var CONFIG_KEYS = ["schema", "max_attack_defs", "max_attacks", "max_events",
    "default_hurtbox_radius", "strict_unknown_fields", "max_split_depth"];
  var DEF_KEYS = ["id", "name", "shape", "offset", "motion", "lifetime_seconds", "max_distance",
    "faction", "exclude_source", "max_hits_per_target", "rehit_interval", "max_targets",
    "stop_on_first_hit", "payload", "tags", "meta", "split"];
  var SHAPE_KEYS = {
    circle: ["type", "radius"],
    rect: ["type", "width", "height"],
    sector: ["type", "radius", "angle_deg"],
    capsule: ["type", "length", "radius"],
    sphere: ["type", "radius"],
    capsule3d: ["type", "length", "radius"]
  };
  var SPLIT_KEYS = ["trigger", "children", "inherit_payload", "spawn_at"];
  var SPLIT_CHILD_KEYS = ["def_id", "angle_offset_deg"];
  var BLOCKER_KEYS = {
    rect: ["id", "type", "x", "y", "width", "height"],
    circle: ["id", "type", "x", "y", "radius"],
    segment: ["id", "type", "x1", "y1", "x2", "y2"]
  };
  var MOTION_KEYS = {
    attached: ["mode"], static: ["mode"], linear: ["mode", "speed"], host_driven: ["mode"]
  };
  var INIT_KEYS = ["attack_id", "def_id", "source", "position", "direction_deg", "elevation_deg", "active",
    "payload", "lifetime_seconds", "max_distance"];
  var SOURCE_KEYS = ["id", "x", "y", "z", "team", "direction_deg", "elevation_deg"];
  var POSITION_KEYS = ["x", "y", "z"];
  var HURTBOX_KEYS = ["id", "type", "offset_x", "offset_y", "offset_z", "radius", "width", "height", "length"];
  var DEFAULT_DEF_OPTION_KEYS = ["only", "exclude", "overrides", "extra"];
  var EPS = 1e-9;
  var hasOwn = Object.prototype.hasOwnProperty;

  function AttackHitError(code, field, detail) {
    this.name = "AttackHitError";
    this.code = code;
    this.field = field || null;
    this.detail = detail || null;
    var msg = code;
    if (this.field) msg += " (" + this.field + ")";
    if (this.detail) msg += ": " + this.detail;
    this.message = msg;
    if (Error.captureStackTrace) Error.captureStackTrace(this, AttackHitError);
    else this.stack = new Error(msg).stack;
  }
  AttackHitError.prototype = Object.create(Error.prototype);
  AttackHitError.prototype.constructor = AttackHitError;
  AttackHitError.prototype.to_dict = function () {
    var out = { ok: false, error: this.code };
    if (this.field) out.field = this.field;
    if (this.detail) out.message = this.detail;
    return out;
  };
  AttackHitError.prototype.toJSON = AttackHitError.prototype.to_dict;

  function isDict(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function isBool(v) { return typeof v === "boolean"; }
  function isNumber(v) { return typeof v === "number" && isFinite(v); }
  function isInt(v) { return typeof v === "number" && isFinite(v) && Math.floor(v) === v; }
  function isNonemptyStr(v) { return typeof v === "string" && v.length > 0; }

  function clone(v) {
    if (v === null || v === undefined) return v === undefined ? undefined : null;
    if (typeof v !== "object") return v;
    if (Array.isArray(v)) {
      var arr = [];
      for (var i = 0; i < v.length; i++) arr.push(clone(v[i]));
      return arr;
    }
    var out = {};
    var keys = Object.keys(v);
    for (var k = 0; k < keys.length; k++) out[keys[k]] = clone(v[keys[k]]);
    return out;
  }

  function fail(code, extra) {
    var out = { ok: false, error: code };
    if (extra) {
      var keys = Object.keys(extra);
      for (var i = 0; i < keys.length; i++) {
        if (extra[keys[i]] !== null && extra[keys[i]] !== undefined) out[keys[i]] = extra[keys[i]];
      }
    }
    return out;
  }
  function fromError(exc) {
    var out = { ok: false, error: exc.code };
    if (exc.field) out.field = exc.field;
    if (exc.detail) out.message = exc.detail;
    return out;
  }
  function jsonClone(value, code, field) {
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!isFinite(value)) throw new AttackHitError(code, field);
      return value;
    }
    if (Array.isArray(value)) {
      var arr = [];
      for (var i = 0; i < value.length; i++) arr.push(jsonClone(value[i], code, field + "[" + i + "]"));
      return arr;
    }
    if (isDict(value)) {
      var out = {};
      var keys = Object.keys(value);
      for (var k = 0; k < keys.length; k++) {
        if (typeof keys[k] !== "string") throw new AttackHitError(code, field);
        out[keys[k]] = jsonClone(value[keys[k]], code, field + "." + keys[k]);
      }
      return out;
    }
    throw new AttackHitError(code, field);
  }
  function jsonObject(value, code, field) {
    if (!isDict(value)) throw new AttackHitError(code, field);
    return jsonClone(value, code, field);
  }
  function checkUnknown(raw, allowed, code, field, strict) {
    if (!strict) return;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (allowed.indexOf(keys[i]) < 0) throw new AttackHitError(code, field + "." + keys[i]);
    }
  }
  function normDeg(deg) {
    var r = ((deg % 360.0) + 360.0) % 360.0;
    if (Math.abs(r) <= EPS) return 0.0;
    if (Math.abs(r - 360.0) <= EPS) return 0.0;
    return r;
  }
  function rad(deg) { return deg * Math.PI / 180.0; }
  function rotate(x, y, deg) {
    var r = rad(deg), c = Math.cos(r), s = Math.sin(r);
    return [x * c - y * s, x * s + y * c];
  }
  function isShape3D(stype) { return SHAPE_TYPES_3D.indexOf(stype) >= 0; }
  function dir3D(dirDeg, elevDeg) {
    var yaw = rad(dirDeg), el = rad(elevDeg), ce = Math.cos(el);
    return [ce * Math.cos(yaw), ce * Math.sin(yaw), Math.sin(el)];
  }
  function posView(pos) {
    var out = { x: pos.x, y: pos.y };
    if (Math.abs(pos.z || 0.0) > EPS) out.z = pos.z;
    return out;
  }

  // ------------------------------------------------------------ config / defs
  function normConfig(raw) {
    if (raw === null || raw === undefined) raw = {};
    if (!isDict(raw)) throw new AttackHitError("invalid_config", "config");
    var strict = hasOwn.call(raw, "strict_unknown_fields") ? raw.strict_unknown_fields : true;
    if (!isBool(strict)) throw new AttackHitError("invalid_config", "config.strict_unknown_fields");
    checkUnknown(raw, CONFIG_KEYS, "invalid_config", "config", strict);
    var out = clone(DEFAULT_CONFIG);
    out.strict_unknown_fields = strict;
    if (hasOwn.call(raw, "schema")) {
      if (raw.schema !== CONFIG_SCHEMA) throw new AttackHitError("invalid_config", "config.schema");
      out.schema = CONFIG_SCHEMA;
    }
    var keys = ["max_attack_defs", "max_attacks", "max_events"];
    for (var i = 0; i < keys.length; i++) {
      if (hasOwn.call(raw, keys[i])) {
        var val = raw[keys[i]];
        if (!isInt(val) || val < 1) throw new AttackHitError("invalid_config", "config." + keys[i]);
        out[keys[i]] = val;
      }
    }
    if (hasOwn.call(raw, "default_hurtbox_radius")) {
      var rv = raw.default_hurtbox_radius;
      if (!isNumber(rv) || rv <= 0) throw new AttackHitError("invalid_config", "config.default_hurtbox_radius");
      out.default_hurtbox_radius = rv;
    }
    if (hasOwn.call(raw, "max_split_depth")) {
      var msd = raw.max_split_depth;
      if (!isInt(msd) || msd < 0) throw new AttackHitError("invalid_config", "config.max_split_depth");
      out.max_split_depth = msd;
    }
    return out;
  }

  function normShape(raw, fieldPrefix, strict) {
    if (fieldPrefix === undefined) fieldPrefix = "shape";
    if (strict === undefined) strict = true;
    if (!isDict(raw)) throw new AttackHitError("invalid_attack_def", fieldPrefix);
    var stype = raw.type;
    if (typeof stype !== "string" || SHAPE_TYPES.indexOf(stype) < 0) {
      throw new AttackHitError("invalid_attack_def", fieldPrefix + ".type");
    }
    checkUnknown(raw, SHAPE_KEYS[stype], "invalid_attack_def", fieldPrefix, strict);
    var out = { type: stype };
    if (stype === "circle") {
      var r = raw.radius;
      if (!isNumber(r) || r <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".radius");
      out.radius = r;
    } else if (stype === "rect") {
      var w = raw.width, h = raw.height;
      if (!isNumber(w) || w <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".width");
      if (!isNumber(h) || h <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".height");
      out.width = w; out.height = h;
    } else if (stype === "sector") {
      var sr = raw.radius, a = raw.angle_deg;
      if (!isNumber(sr) || sr <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".radius");
      if (!isNumber(a) || a <= 0 || a > 360) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".angle_deg");
      out.radius = sr; out.angle_deg = a;
    } else if (stype === "capsule") {
      var len = raw.length, cr = raw.radius;
      if (!isNumber(len) || len <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".length");
      if (!isNumber(cr) || cr <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".radius");
      out.length = len; out.radius = cr;
    } else if (stype === "sphere") {
      var spr = raw.radius;
      if (!isNumber(spr) || spr <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".radius");
      out.radius = spr;
    } else {
      var len3 = raw.length, cr3 = raw.radius;
      if (!isNumber(len3) || len3 <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".length");
      if (!isNumber(cr3) || cr3 <= 0) throw new AttackHitError("invalid_attack_def", fieldPrefix + ".radius");
      out.length = len3; out.radius = cr3;
    }
    return out;
  }

  function normOffset(raw, code, field, strict) {
    if (code === undefined) code = "invalid_attack_def";
    if (field === undefined) field = "offset";
    if (strict === undefined) strict = true;
    if (raw === null || raw === undefined) return { x: 0.0, y: 0.0 };
    if (!isDict(raw)) throw new AttackHitError(code, field);
    checkUnknown(raw, POSITION_KEYS, code, field, strict);
    var x = hasOwn.call(raw, "x") ? raw.x : 0;
    var y = hasOwn.call(raw, "y") ? raw.y : 0;
    var z = hasOwn.call(raw, "z") ? raw.z : 0;
    if (!isNumber(x) || !isNumber(y) || !isNumber(z)) throw new AttackHitError(code, field);
    var o = { x: x, y: y };
    if (Math.abs(z) > EPS) o.z = z;
    return o;
  }

  function normSplit(raw, strict) {
    if (raw === null || raw === undefined) return null;
    if (!isDict(raw)) throw new AttackHitError("invalid_attack_def", "def.split");
    checkUnknown(raw, SPLIT_KEYS, "invalid_attack_def", "def.split", strict);
    var trigger = hasOwn.call(raw, "trigger") ? raw.trigger : "on_hit";
    if (typeof trigger !== "string" || SPLIT_TRIGGERS.indexOf(trigger) < 0) {
      throw new AttackHitError("invalid_attack_def", "def.split.trigger");
    }
    var kidsRaw = raw.children;
    if (!Array.isArray(kidsRaw) || kidsRaw.length === 0 || kidsRaw.length > MAX_SPLIT_CHILDREN) {
      throw new AttackHitError("invalid_attack_def", "def.split.children");
    }
    var kids = [];
    for (var i = 0; i < kidsRaw.length; i++) {
      var ch = kidsRaw[i], cf = "def.split.children[" + i + "]";
      if (!isDict(ch)) throw new AttackHitError("invalid_attack_def", cf);
      checkUnknown(ch, SPLIT_CHILD_KEYS, "invalid_attack_def", cf, strict);
      if (!isNonemptyStr(ch.def_id)) throw new AttackHitError("invalid_attack_def", cf + ".def_id");
      var ang = hasOwn.call(ch, "angle_offset_deg") ? ch.angle_offset_deg : 0;
      if (!isNumber(ang)) throw new AttackHitError("invalid_attack_def", cf + ".angle_offset_deg");
      kids.push({ def_id: ch.def_id, angle_offset_deg: ang });
    }
    var inherit = hasOwn.call(raw, "inherit_payload") ? raw.inherit_payload : true;
    if (!isBool(inherit)) throw new AttackHitError("invalid_attack_def", "def.split.inherit_payload");
    var spawnAt = hasOwn.call(raw, "spawn_at") ? raw.spawn_at : "attack";
    if (typeof spawnAt !== "string" || SPLIT_SPAWN_AT.indexOf(spawnAt) < 0) {
      throw new AttackHitError("invalid_attack_def", "def.split.spawn_at");
    }
    return { trigger: trigger, children: kids, inherit_payload: inherit, spawn_at: spawnAt };
  }

  function normMotion(raw, strict) {
    if (strict === undefined) strict = true;
    if (raw === null || raw === undefined) return { mode: "attached" };
    if (!isDict(raw)) throw new AttackHitError("invalid_attack_def", "motion");
    var mode = raw.mode;
    if (typeof mode !== "string" || MOTION_MODES.indexOf(mode) < 0) {
      throw new AttackHitError("invalid_attack_def", "motion.mode");
    }
    checkUnknown(raw, MOTION_KEYS[mode], "invalid_attack_def", "motion", strict);
    var out = { mode: mode };
    if (mode === "linear") {
      var speed = raw.speed;
      if (!isNumber(speed) || speed <= 0) throw new AttackHitError("invalid_attack_def", "motion.speed");
      out.speed = speed;
    }
    return out;
  }

  function normAttackDef(raw, strict) {
    if (strict === undefined) strict = true;
    if (!isDict(raw)) throw new AttackHitError("invalid_attack_def", "def");
    checkUnknown(raw, DEF_KEYS, "invalid_attack_def", "def", strict);
    var did = raw.id;
    if (!isNonemptyStr(did)) throw new AttackHitError("invalid_attack_def", "def.id");
    var name = hasOwn.call(raw, "name") ? raw.name : "";
    if (typeof name !== "string") throw new AttackHitError("invalid_attack_def", "def.name");
    if (!hasOwn.call(raw, "shape")) throw new AttackHitError("invalid_attack_def", "def.shape");
    var shape = normShape(raw.shape, "def.shape", strict);
    var offset = normOffset(raw.offset, "invalid_attack_def", "def.offset", strict);
    var motion = normMotion(raw.motion, strict);

    var lifetime = hasOwn.call(raw, "lifetime_seconds") ? raw.lifetime_seconds : null;
    if (lifetime !== null && lifetime !== undefined) {
      if (!isNumber(lifetime) || lifetime <= 0) throw new AttackHitError("invalid_attack_def", "def.lifetime_seconds");
    } else lifetime = null;

    var maxDistance = hasOwn.call(raw, "max_distance") ? raw.max_distance : null;
    if (maxDistance !== null && maxDistance !== undefined) {
      if (motion.mode !== "linear") throw new AttackHitError("invalid_attack_def", "def.max_distance");
      if (!isNumber(maxDistance) || maxDistance <= 0) throw new AttackHitError("invalid_attack_def", "def.max_distance");
    } else maxDistance = null;

    var faction = hasOwn.call(raw, "faction") ? raw.faction : "opponents";
    if (typeof faction !== "string" || FACTIONS.indexOf(faction) < 0) {
      throw new AttackHitError("invalid_attack_def", "def.faction");
    }
    var excludeSource = hasOwn.call(raw, "exclude_source") ? raw.exclude_source : true;
    if (!isBool(excludeSource)) throw new AttackHitError("invalid_attack_def", "def.exclude_source");

    var maxHits = hasOwn.call(raw, "max_hits_per_target") ? raw.max_hits_per_target : 1;
    if (!isInt(maxHits) || maxHits < 1) throw new AttackHitError("invalid_attack_def", "def.max_hits_per_target");

    var rehit = hasOwn.call(raw, "rehit_interval") ? raw.rehit_interval : null;
    if (maxHits > 1) {
      if (!isNumber(rehit) || rehit <= 0) throw new AttackHitError("invalid_attack_def", "def.rehit_interval");
    } else {
      if (rehit !== null && rehit !== undefined) throw new AttackHitError("invalid_attack_def", "def.rehit_interval");
      rehit = null;
    }

    var maxTargets = hasOwn.call(raw, "max_targets") ? raw.max_targets : null;
    if (maxTargets !== null && maxTargets !== undefined) {
      if (!isInt(maxTargets) || maxTargets < 1) throw new AttackHitError("invalid_attack_def", "def.max_targets");
    } else maxTargets = null;

    var stopFirst = hasOwn.call(raw, "stop_on_first_hit") ? raw.stop_on_first_hit : false;
    if (!isBool(stopFirst)) throw new AttackHitError("invalid_attack_def", "def.stop_on_first_hit");
    if (stopFirst && maxHits > 1) throw new AttackHitError("invalid_attack_def", "def.stop_on_first_hit");

    var payloadRaw = hasOwn.call(raw, "payload") && raw.payload !== undefined ? raw.payload : {};
    if (!isDict(payloadRaw)) throw new AttackHitError("invalid_attack_def", "def.payload");
    var payload = jsonObject(payloadRaw, "invalid_attack_def", "def.payload");

    var tagsRaw = hasOwn.call(raw, "tags") && raw.tags !== undefined ? raw.tags : [];
    if (!Array.isArray(tagsRaw)) throw new AttackHitError("invalid_attack_def", "def.tags");
    var tags = [];
    for (var i = 0; i < tagsRaw.length; i++) {
      if (typeof tagsRaw[i] !== "string") throw new AttackHitError("invalid_attack_def", "def.tags[" + i + "]");
      tags.push(tagsRaw[i]);
    }
    var metaRaw = hasOwn.call(raw, "meta") && raw.meta !== undefined ? raw.meta : {};
    if (!isDict(metaRaw)) throw new AttackHitError("invalid_attack_def", "def.meta");
    var meta = jsonObject(metaRaw, "invalid_attack_def", "def.meta");
    var split = normSplit(hasOwn.call(raw, "split") ? raw.split : null, strict);

    return {
      id: did, name: name, shape: shape, offset: offset, motion: motion,
      lifetime_seconds: lifetime, max_distance: maxDistance, faction: faction,
      exclude_source: excludeSource, max_hits_per_target: maxHits, rehit_interval: rehit,
      max_targets: maxTargets, stop_on_first_hit: stopFirst, payload: payload,
      tags: tags, meta: meta, split: split
    };
  }

  function rawTemplates() {
    return [
      {
        id: "melee_slash_sector", name: "近战挥砍（扇形 120°）",
        shape: { type: "sector", radius: 48, angle_deg: 120 },
        offset: { x: 4, y: 0 }, motion: { mode: "attached" }, lifetime_seconds: 0.5,
        faction: "opponents", exclude_source: true, max_hits_per_target: 1,
        max_targets: null, stop_on_first_hit: false,
        payload: { damage_pool: { physical: 10, magical: 0, true: 0 } }, tags: ["melee", "sector"]
      },
      {
        id: "melee_thrust_capsule", name: "长枪突刺（胶囊）",
        shape: { type: "capsule", length: 70, radius: 14 },
        offset: { x: 0, y: 0 }, motion: { mode: "attached" }, lifetime_seconds: 0.5,
        faction: "opponents", exclude_source: true, max_hits_per_target: 1,
        max_targets: null, stop_on_first_hit: false,
        payload: { damage_pool: { physical: 12, magical: 0, true: 0 } }, tags: ["melee", "capsule"]
      },
      {
        id: "aoe_circle", name: "范围法术（圆形）",
        shape: { type: "circle", radius: 96 },
        offset: { x: 0, y: 0 }, motion: { mode: "static" }, lifetime_seconds: 0.5,
        faction: "opponents", exclude_source: true, max_hits_per_target: 1,
        max_targets: null, stop_on_first_hit: false,
        payload: { damage_pool: { physical: 0, magical: 14, true: 0 } }, tags: ["aoe", "circle"]
      },
      {
        id: "aoe_rect", name: "矩形地火",
        shape: { type: "rect", width: 80, height: 160 },
        offset: { x: 0, y: 0 }, motion: { mode: "static" }, lifetime_seconds: 0.5,
        faction: "opponents", exclude_source: true, max_hits_per_target: 1,
        max_targets: null, stop_on_first_hit: false,
        payload: { damage_pool: { physical: 0, magical: 8, true: 0 } }, tags: ["aoe", "rect"]
      },
      {
        id: "arrow_linear", name: "箭矢（直线单目标）",
        shape: { type: "capsule", length: 16, radius: 5 },
        offset: { x: 0, y: 0 }, motion: { mode: "linear", speed: 420 }, lifetime_seconds: 2.0,
        max_distance: 360, faction: "opponents", exclude_source: true, max_hits_per_target: 1,
        max_targets: 1, stop_on_first_hit: true,
        payload: { damage_pool: { physical: 8, magical: 0, true: 0 } }, tags: ["projectile", "pierce0"]
      },
      {
        id: "piercing_bolt", name: "穿透弹",
        shape: { type: "circle", radius: 8 },
        offset: { x: 0, y: 0 }, motion: { mode: "linear", speed: 480 },
        lifetime_seconds: 1.5, max_distance: 420, faction: "opponents", exclude_source: true,
        max_hits_per_target: 1, max_targets: 4, stop_on_first_hit: false,
        payload: { damage_pool: { physical: 9, magical: 0, true: 0 } }, tags: ["projectile", "pierce4"]
      },
      {
        id: "whirlwind_multi", name: "旋风斩（多段圆）",
        shape: { type: "circle", radius: 56 },
        offset: { x: 0, y: 0 }, motion: { mode: "attached" }, lifetime_seconds: 1.0,
        faction: "opponents", exclude_source: true, max_hits_per_target: 4,
        rehit_interval: 0.25, max_targets: null, stop_on_first_hit: false,
        payload: { damage_pool: { physical: 6, magical: 0, true: 0 } }, tags: ["melee", "multi_hit"]
      }
    ];
  }

  function createDefaultAttackDefs(options) {
    if (options === null || options === undefined) options = {};
    if (!isDict(options)) throw new AttackHitError("invalid_argument", "options");
    checkUnknown(options, DEFAULT_DEF_OPTION_KEYS, "invalid_argument", "options", true);
    var only = hasOwn.call(options, "only") ? options.only : null;
    var exclude = hasOwn.call(options, "exclude") ? options.exclude : null;
    var overrides = hasOwn.call(options, "overrides") ? options.overrides : null;
    var extra = hasOwn.call(options, "extra") ? options.extra : null;
    var pair = [["only", only], ["exclude", exclude]];
    for (var p = 0; p < pair.length; p++) {
      var key = pair[p][0], val = pair[p][1];
      if (val !== null && val !== undefined) {
        if (!Array.isArray(val)) throw new AttackHitError("invalid_argument", "options." + key);
        for (var i = 0; i < val.length; i++) {
          if (!isNonemptyStr(val[i])) throw new AttackHitError("invalid_argument", "options." + key + "[" + i + "]");
        }
      }
    }
    if (overrides !== null && overrides !== undefined) {
      if (!isDict(overrides)) throw new AttackHitError("invalid_argument", "options.overrides");
      var okeys = Object.keys(overrides);
      for (var ok = 0; ok < okeys.length; ok++) {
        if (typeof okeys[ok] !== "string" || !isDict(overrides[okeys[ok]])) {
          throw new AttackHitError("invalid_argument", "options.overrides");
        }
      }
    }
    if (extra !== null && extra !== undefined) {
      if (!Array.isArray(extra)) throw new AttackHitError("invalid_argument", "options.extra");
      for (var e = 0; e < extra.length; e++) {
        if (!isDict(extra[e])) throw new AttackHitError("invalid_argument", "options.extra[" + e + "]");
      }
    }
    var defs = clone(rawTemplates());
    var ids = [];
    for (var d = 0; d < defs.length; d++) ids.push(defs[d].id);
    if (overrides !== null && overrides !== undefined) {
      var oks = Object.keys(overrides);
      for (var x = 0; x < oks.length; x++) {
        if (ids.indexOf(oks[x]) < 0) throw new AttackHitError("invalid_argument", "options.overrides." + oks[x]);
      }
      for (var j = 0; j < defs.length; j++) {
        if (hasOwn.call(overrides, defs[j].id)) {
          var ov = clone(overrides[defs[j].id]);
          var vkeys = Object.keys(ov);
          for (var vk = 0; vk < vkeys.length; vk++) defs[j][vkeys[vk]] = ov[vkeys[vk]];
        }
      }
    }
    if (only !== null && only !== undefined) {
      for (var a = 0; a < only.length; a++) {
        if (ids.indexOf(only[a]) < 0) throw new AttackHitError("invalid_argument", "options.only");
      }
    }
    var filtered = [];
    for (var f = 0; f < defs.length; f++) {
      if (only !== null && only !== undefined && only.indexOf(defs[f].id) < 0) continue;
      if (exclude !== null && exclude !== undefined && exclude.indexOf(defs[f].id) >= 0) continue;
      filtered.push(defs[f]);
    }
    if (exclude !== null && exclude !== undefined) {
      for (var ex = 0; ex < exclude.length; ex++) {
        if (ids.indexOf(exclude[ex]) < 0) throw new AttackHitError("invalid_argument", "options.exclude");
      }
    }
    defs = filtered;
    if (extra !== null && extra !== undefined) {
      for (var m = 0; m < extra.length; m++) defs.push(clone(extra[m]));
    }
    var out = [];
    for (var n = 0; n < defs.length; n++) {
      try {
        out.push(normAttackDef(defs[n], true));
      } catch (exc) {
        if (exc instanceof AttackHitError) {
          throw new AttackHitError("invalid_argument", exc.field || "options",
            "invalid attack def: " + exc.code);
        }
        throw exc;
      }
    }
    return out;
  }

  // ------------------------------------------------------------ targets / geometry
  function normTargets(rawTargets, defaultRadius) {
    if (rawTargets === null || rawTargets === undefined) rawTargets = [];
    if (!Array.isArray(rawTargets)) throw new AttackHitError("invalid_target", "targets");
    var seen = {};
    var out = [];
    for (var i = 0; i < rawTargets.length; i++) {
      var raw = rawTargets[i];
      var field = "targets[" + i + "]";
      if (!isDict(raw)) throw new AttackHitError("invalid_target", field);
      var tid = raw.id;
      if (!isNonemptyStr(tid)) throw new AttackHitError("invalid_target", field + ".id");
      if (hasOwn.call(seen, tid)) throw new AttackHitError("invalid_target", field + ".id");
      seen[tid] = true;
      var x = raw.x, y = raw.y;
      var z = hasOwn.call(raw, "z") ? raw.z : 0;
      if (!isNumber(x)) throw new AttackHitError("invalid_target", field + ".x");
      if (!isNumber(y)) throw new AttackHitError("invalid_target", field + ".y");
      if (!isNumber(z)) throw new AttackHitError("invalid_target", field + ".z");
      var alive = hasOwn.call(raw, "alive") ? raw.alive : true;
      if (!isBool(alive)) throw new AttackHitError("invalid_target", field + ".alive");
      var team = hasOwn.call(raw, "team") ? raw.team : null;
      if (team === undefined) team = null;
      if (team !== null && typeof team !== "string") throw new AttackHitError("invalid_target", field + ".team");
      var hbRaw = hasOwn.call(raw, "hurtboxes") ? raw.hurtboxes : null;
      var hbs = [], implicit = false;
      if (hbRaw === null || hbRaw === undefined || (Array.isArray(hbRaw) && hbRaw.length === 0)) {
        implicit = true;
        hbs.push({
          id: "default", type: "circle", radius: defaultRadius,
          offset_x: 0.0, offset_y: 0.0, cx: x, cy: y
        });
      } else {
        if (!Array.isArray(hbRaw)) throw new AttackHitError("invalid_target", field + ".hurtboxes");
        for (var j = 0; j < hbRaw.length; j++) {
          var hb = hbRaw[j];
          var hf = field + ".hurtboxes[" + j + "]";
          if (!isDict(hb)) throw new AttackHitError("invalid_target", hf);
          var htype = hb.type;
          if (typeof htype !== "string" || HURTBOX_TYPES.indexOf(htype) < 0) {
            throw new AttackHitError("invalid_target", hf + ".type");
          }
          checkUnknown(hb, HURTBOX_KEYS, "invalid_target", hf, true);
          var hid = hasOwn.call(hb, "id") ? hb.id : String(j);
          if (!isNonemptyStr(hid)) throw new AttackHitError("invalid_target", hf + ".id");
          var ox = hasOwn.call(hb, "offset_x") ? hb.offset_x : 0;
          var oy = hasOwn.call(hb, "offset_y") ? hb.offset_y : 0;
          var oz = hasOwn.call(hb, "offset_z") ? hb.offset_z : 0;
          if (!isNumber(ox) || !isNumber(oy) || !isNumber(oz)) {
            throw new AttackHitError("invalid_target", hf + ".offset_x");
          }
          var norm = {
            id: hid, type: htype, offset_x: ox, offset_y: oy, cx: x + ox, cy: y + oy
          };
          if (htype === "circle") {
            var r = hb.radius;
            if (!isNumber(r) || r <= 0) throw new AttackHitError("invalid_target", hf + ".radius");
            norm.radius = r;
          } else if (htype === "rect") {
            var w = hb.width, h = hb.height;
            if (!isNumber(w) || w <= 0) throw new AttackHitError("invalid_target", hf + ".width");
            if (!isNumber(h) || h <= 0) throw new AttackHitError("invalid_target", hf + ".height");
            norm.width = w; norm.height = h;
          } else if (htype === "sphere") {
            var sr = hb.radius;
            if (!isNumber(sr) || sr <= 0) throw new AttackHitError("invalid_target", hf + ".radius");
            norm.radius = sr; norm.cz = z + oz; norm.offset_z = oz;
          } else {
            var cr = hb.radius, cl = hb.length;
            if (!isNumber(cr) || cr <= 0) throw new AttackHitError("invalid_target", hf + ".radius");
            if (!isNumber(cl) || cl <= 0) throw new AttackHitError("invalid_target", hf + ".length");
            norm.radius = cr; norm.length = cl; norm.cz = z + oz; norm.offset_z = oz;
          }
          hbs.push(norm);
        }
      }
      out.push({ id: tid, team: team, x: x, y: y, z: z, alive: alive, hurtboxes: hbs, implicit: implicit });
    }
    return out;
  }

  function normBlockers(raw) {
    if (raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) throw new AttackHitError("invalid_blocker", "blockers");
    var seen = {}, out = [];
    for (var i = 0; i < raw.length; i++) {
      var b = raw[i], field = "blockers[" + i + "]";
      if (!isDict(b)) throw new AttackHitError("invalid_blocker", field);
      var bid = b.id;
      if (!isNonemptyStr(bid)) throw new AttackHitError("invalid_blocker", field + ".id");
      if (hasOwn.call(seen, bid)) throw new AttackHitError("invalid_blocker", field + ".id");
      seen[bid] = true;
      var btype = b.type;
      if (typeof btype !== "string" || BLOCKER_TYPES.indexOf(btype) < 0) {
        throw new AttackHitError("invalid_blocker", field + ".type");
      }
      checkUnknown(b, BLOCKER_KEYS[btype], "invalid_blocker", field, true);
      if (btype === "rect" || btype === "circle") {
        if (!isNumber(b.x)) throw new AttackHitError("invalid_blocker", field + ".x");
        if (!isNumber(b.y)) throw new AttackHitError("invalid_blocker", field + ".y");
        var norm = { id: bid, type: btype, x: b.x, y: b.y };
        if (btype === "rect") {
          if (!isNumber(b.width) || b.width <= 0) throw new AttackHitError("invalid_blocker", field + ".width");
          if (!isNumber(b.height) || b.height <= 0) throw new AttackHitError("invalid_blocker", field + ".height");
          norm.width = b.width; norm.height = b.height;
        } else {
          if (!isNumber(b.radius) || b.radius <= 0) throw new AttackHitError("invalid_blocker", field + ".radius");
          norm.radius = b.radius;
        }
        out.push(norm);
      } else {
        if (!isNumber(b.x1)) throw new AttackHitError("invalid_blocker", field + ".x1");
        if (!isNumber(b.y1)) throw new AttackHitError("invalid_blocker", field + ".y1");
        if (!isNumber(b.x2)) throw new AttackHitError("invalid_blocker", field + ".x2");
        if (!isNumber(b.y2)) throw new AttackHitError("invalid_blocker", field + ".y2");
        if (Math.hypot(b.x2 - b.x1, b.y2 - b.y1) <= EPS) throw new AttackHitError("invalid_blocker", field + ".x2");
        out.push({ id: bid, type: "segment", x1: b.x1, y1: b.y1, x2: b.x2, y2: b.y2 });
      }
    }
    return out;
  }

  function dist(ax, ay, bx, by) {
    var dx = ax - bx, dy = ay - by;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pointSegDist(px, py, ax, ay, bx, by) {
    var vx = bx - ax, vy = by - ay, wx = px - ax, wy = py - ay;
    var len2 = vx * vx + vy * vy;
    if (len2 <= EPS) return dist(px, py, ax, ay);
    var t = clamp((wx * vx + wy * vy) / len2, 0.0, 1.0);
    return dist(px, py, ax + t * vx, ay + t * vy);
  }
  function pointRectDist(px, py, left, top, right, bottom) {
    return dist(px, py, clamp(px, left, right), clamp(py, top, bottom));
  }
  function pointInRect(px, py, left, top, right, bottom) {
    return left - EPS <= px && px <= right + EPS && top - EPS <= py && py <= bottom + EPS;
  }
  function orient(ax, ay, bx, by, cx, cy) {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  }
  function onSegment(ax, ay, bx, by, px, py) {
    return Math.min(ax, bx) - EPS <= px && px <= Math.max(ax, bx) + EPS &&
      Math.min(ay, by) - EPS <= py && py <= Math.max(ay, by) + EPS;
  }
  function segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
    var o1 = orient(ax, ay, bx, by, cx, cy);
    var o2 = orient(ax, ay, bx, by, dx, dy);
    var o3 = orient(cx, cy, dx, dy, ax, ay);
    var o4 = orient(cx, cy, dx, dy, bx, by);
    if (((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) &&
        ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))) return true;
    if (Math.abs(o1) <= EPS && onSegment(ax, ay, bx, by, cx, cy)) return true;
    if (Math.abs(o2) <= EPS && onSegment(ax, ay, bx, by, dx, dy)) return true;
    if (Math.abs(o3) <= EPS && onSegment(cx, cy, dx, dy, ax, ay)) return true;
    if (Math.abs(o4) <= EPS && onSegment(cx, cy, dx, dy, bx, by)) return true;
    return false;
  }
  function segmentIntersectsRect(ax, ay, bx, by, left, top, right, bottom) {
    if (pointInRect(ax, ay, left, top, right, bottom) || pointInRect(bx, by, left, top, right, bottom)) return true;
    var edges = [
      [left, top, right, top], [right, top, right, bottom],
      [right, bottom, left, bottom], [left, bottom, left, top]
    ];
    for (var i = 0; i < edges.length; i++) {
      if (segmentsIntersect(ax, ay, bx, by, edges[i][0], edges[i][1], edges[i][2], edges[i][3])) return true;
    }
    return false;
  }
  function angleToDir(px, py, cx, cy, dirx, diry) {
    var vx = px - cx, vy = py - cy;
    var d = Math.sqrt(vx * vx + vy * vy);
    if (d <= EPS) return 0.0;
    return Math.abs(Math.atan2(dirx * vy - diry * vx, dirx * vx + diry * vy));
  }
  function pointInSector(px, py, cx, cy, radius, dirx, diry, halfRad, fullCircle) {
    var vx = px - cx, vy = py - cy;
    var d = Math.sqrt(vx * vx + vy * vy);
    if (d <= EPS) return true;
    if (d > radius + EPS) return false;
    if (fullCircle) return true;
    return angleToDir(px, py, cx, cy, dirx, diry) <= halfRad + EPS;
  }
  function segmentHitsArc(px, py, qx, qy, cx, cy, radius, dirx, diry, halfRad, fullCircle) {
    var dx = qx - px, dy = qy - py, fx = px - cx, fy = py - cy;
    var a = dx * dx + dy * dy;
    if (a <= EPS) {
      var dd = Math.sqrt(fx * fx + fy * fy);
      return Math.abs(dd - radius) <= EPS;
    }
    var b = 2.0 * (fx * dx + fy * dy);
    var c = fx * fx + fy * fy - radius * radius;
    var disc = b * b - 4.0 * a * c;
    var tol = EPS * Math.max(1.0, radius * radius);
    if (disc < -tol) return false;
    if (disc < 0) disc = 0.0;
    var sq = Math.sqrt(disc);
    var roots = [(-b - sq) / (2.0 * a), (-b + sq) / (2.0 * a)];
    for (var i = 0; i < roots.length; i++) {
      var t = roots[i];
      if (-EPS <= t && t <= 1.0 + EPS) {
        var tc = clamp(t, 0.0, 1.0);
        var ix = px + tc * dx, iy = py + tc * dy;
        if (fullCircle || angleToDir(ix, iy, cx, cy, dirx, diry) <= halfRad + EPS) return true;
      }
    }
    return false;
  }

  function intersectShapeHurtbox(shape, center, dirDeg, hb) {
    var cx = center[0], cy = center[1], hx = hb.cx, hy = hb.cy;
    var stype = shape.type;
    if (stype === "circle") {
      var r = shape.radius;
      if (hb.type === "circle") return dist(cx, cy, hx, hy) <= r + hb.radius + EPS;
      var left = hx - hb.width / 2.0, right = hx + hb.width / 2.0;
      var top = hy - hb.height / 2.0, bottom = hy + hb.height / 2.0;
      return pointRectDist(cx, cy, left, top, right, bottom) <= r + EPS;
    }
    if (stype === "rect") {
      var rl = cx - shape.width / 2.0, rr = cx + shape.width / 2.0;
      var rt = cy - shape.height / 2.0, rb = cy + shape.height / 2.0;
      if (hb.type === "circle") return pointRectDist(hx, hy, rl, rt, rr, rb) <= hb.radius + EPS;
      var hl = hx - hb.width / 2.0, hr = hx + hb.width / 2.0;
      var ht = hy - hb.height / 2.0, hbottom = hy + hb.height / 2.0;
      return rl <= hr + EPS && rr >= hl - EPS && rt <= hbottom + EPS && rb >= ht - EPS;
    }
    if (stype === "sector") {
      var radius = shape.radius, angle = shape.angle_deg;
      var full = Math.abs(angle - 360.0) <= EPS;
      var halfRad = rad(angle / 2.0);
      var r0 = rad(dirDeg);
      var dirx = Math.cos(r0), diry = Math.sin(r0);
      if (hb.type === "circle") {
        var rb0 = hb.radius;
        var d = dist(cx, cy, hx, hy);
        if (d <= rb0 + EPS) return true;
        if (d > radius + rb0 + EPS) return false;
        if (full) return true;
        var theta = angleToDir(hx, hy, cx, cy, dirx, diry);
        if (theta <= halfRad + EPS) return true;
        for (var si = 0; si < 2; si++) {
          var sign = si === 0 ? 1.0 : -1.0;
          var er = r0 + sign * halfRad;
          var ex = cx + radius * Math.cos(er), ey = cy + radius * Math.sin(er);
          if (pointSegDist(hx, hy, cx, cy, ex, ey) <= rb0 + EPS) return true;
        }
        return false;
      }
      var sl = hx - hb.width / 2.0, sr = hx + hb.width / 2.0;
      var stop = hy - hb.height / 2.0, sbottom = hy + hb.height / 2.0;
      if (full) return pointRectDist(cx, cy, sl, stop, sr, sbottom) <= radius + EPS;
      var corners = [[sl, stop], [sr, stop], [sr, sbottom], [sl, sbottom]];
      for (var ci = 0; ci < corners.length; ci++) {
        if (pointInSector(corners[ci][0], corners[ci][1], cx, cy, radius, dirx, diry, halfRad, full)) return true;
      }
      if (pointInRect(cx, cy, sl, stop, sr, sbottom)) return true;
      var er1 = rad(dirDeg) + halfRad, er2 = rad(dirDeg) - halfRad;
      var e1x = cx + radius * Math.cos(er1), e1y = cy + radius * Math.sin(er1);
      var e2x = cx + radius * Math.cos(er2), e2y = cy + radius * Math.sin(er2);
      if (pointInRect(e1x, e1y, sl, stop, sr, sbottom) || pointInRect(e2x, e2y, sl, stop, sr, sbottom)) return true;
      var edges = [
        [sl, stop, sr, stop], [sr, stop, sr, sbottom],
        [sr, sbottom, sl, sbottom], [sl, sbottom, sl, stop]
      ];
      for (var ed = 0; ed < edges.length; ed++) {
        var e = edges[ed];
        if (segmentsIntersect(e[0], e[1], e[2], e[3], cx, cy, e1x, e1y)) return true;
        if (segmentsIntersect(e[0], e[1], e[2], e[3], cx, cy, e2x, e2y)) return true;
        if (segmentHitsArc(e[0], e[1], e[2], e[3], cx, cy, radius, dirx, diry, halfRad, full)) return true;
      }
      return false;
    }
    // capsule
    var length = shape.length, rc = shape.radius;
    var cr = rad(dirDeg), cdirx = Math.cos(cr), cdiry = Math.sin(cr);
    var half = length / 2.0;
    var ax = cx - half * cdirx, ay = cy - half * cdiry;
    var bx = cx + half * cdirx, by = cy + half * cdiry;
    if (hb.type === "circle") return pointSegDist(hx, hy, ax, ay, bx, by) <= rc + hb.radius + EPS;
    var cl = hx - hb.width / 2.0, cright = hx + hb.width / 2.0;
    var ctop = hy - hb.height / 2.0, cbottom = hy + hb.height / 2.0;
    if (segmentIntersectsRect(ax, ay, bx, by, cl, ctop, cright, cbottom)) return true;
    var dmin = pointRectDist(ax, ay, cl, ctop, cright, cbottom);
    var d2 = pointRectDist(bx, by, cl, ctop, cright, cbottom);
    if (d2 < dmin) dmin = d2;
    var hc = [[cl, ctop], [cright, ctop], [cright, cbottom], [cl, cbottom]];
    for (var hi = 0; hi < hc.length; hi++) {
      var d3 = pointSegDist(hc[hi][0], hc[hi][1], ax, ay, bx, by);
      if (d3 < dmin) dmin = d3;
    }
    return dmin <= rc + EPS;
  }

  function dist3(ax, ay, az, bx, by, bz) {
    var dx = ax - bx, dy = ay - by, dz = az - bz;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
  function pointSegDist3(px, py, pz, ax, ay, az, bx, by, bz) {
    var vx = bx - ax, vy = by - ay, vz = bz - az;
    var wx = px - ax, wy = py - ay, wz = pz - az;
    var len2 = vx * vx + vy * vy + vz * vz;
    if (len2 <= EPS * EPS) return dist3(px, py, pz, ax, ay, az);
    var t = clamp((wx * vx + wy * vy + wz * vz) / len2, 0.0, 1.0);
    return dist3(px, py, pz, ax + t * vx, ay + t * vy, az + t * vz);
  }
  function segSegDist3(p1, q1, p2, q2) {
    var d1 = [q1[0] - p1[0], q1[1] - p1[1], q1[2] - p1[2]];
    var d2 = [q2[0] - p2[0], q2[1] - p2[1], q2[2] - p2[2]];
    var r = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]];
    var a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2];
    var e = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2];
    var f = d2[0] * r[0] + d2[1] * r[1] + d2[2] * r[2];
    var s, t;
    if (a <= EPS * EPS && e <= EPS * EPS) return dist3(p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
    if (a <= EPS * EPS) {
      s = 0.0; t = clamp(f / e, 0.0, 1.0);
    } else {
      var c = d1[0] * r[0] + d1[1] * r[1] + d1[2] * r[2];
      if (e <= EPS * EPS) {
        t = 0.0; s = clamp(-c / a, 0.0, 1.0);
      } else {
        var b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2];
        var denom = a * e - b * b;
        s = denom > EPS * EPS ? clamp((b * f - c * e) / denom, 0.0, 1.0) : 0.0;
        t = (b * s + f) / e;
        if (t < 0.0) { t = 0.0; s = clamp(-c / a, 0.0, 1.0); }
        else if (t > 1.0) { t = 1.0; s = clamp((b - c) / a, 0.0, 1.0); }
      }
    }
    var c1 = [p1[0] + d1[0] * s, p1[1] + d1[1] * s, p1[2] + d1[2] * s];
    var c2 = [p2[0] + d2[0] * t, p2[1] + d2[1] * t, p2[2] + d2[2] * t];
    return dist3(c1[0], c1[1], c1[2], c2[0], c2[1], c2[2]);
  }
  function intersectShapeHurtbox3D(shape, center3, dirDeg, elevDeg, hb) {
    var cx = center3[0], cy = center3[1], cz = center3[2];
    var hx = hb.cx, hy = hb.cy, hz = hb.cz, htype = hb.type;
    if (shape.type === "sphere") {
      var r = shape.radius;
      if (htype === "sphere") return dist3(cx, cy, cz, hx, hy, hz) <= r + hb.radius + EPS;
      if (htype === "capsule3d") {
        var half = hb.length / 2.0;
        return pointSegDist3(cx, cy, cz, hx, hy, hz - half, hx, hy, hz + half) <= r + hb.radius + EPS;
      }
      return false;
    }
    var d = dir3D(dirDeg, elevDeg), h2 = shape.length / 2.0;
    var a = [cx - h2 * d[0], cy - h2 * d[1], cz - h2 * d[2]];
    var b = [cx + h2 * d[0], cy + h2 * d[1], cz + h2 * d[2]];
    var rc = shape.radius;
    if (htype === "sphere") {
      return pointSegDist3(hx, hy, hz, a[0], a[1], a[2], b[0], b[1], b[2]) <= rc + hb.radius + EPS;
    }
    if (htype === "capsule3d") {
      var hh = hb.length / 2.0;
      return segSegDist3(a, b, [hx, hy, hz - hh], [hx, hy, hz + hh]) <= rc + hb.radius + EPS;
    }
    return false;
  }
  function blockerPad(defn) {
    var sh = defn.shape;
    if (sh.type === "circle" || sh.type === "sphere" || sh.type === "capsule" || sh.type === "capsule3d") return sh.radius;
    return 0.0;
  }
  function segSegDist2(ax, ay, bx, by, cx, cy, dx, dy) {
    if (segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return 0.0;
    return Math.min(
      pointSegDist(ax, ay, cx, cy, dx, dy), pointSegDist(bx, by, cx, cy, dx, dy),
      pointSegDist(cx, cy, ax, ay, bx, by), pointSegDist(dx, dy, ax, ay, bx, by)
    );
  }
  function segmentHitsBlocker(ax, ay, bx, by, blocker, pad) {
    if (blocker.type === "rect") {
      var left = blocker.x - blocker.width / 2.0 - pad, right = blocker.x + blocker.width / 2.0 + pad;
      var top = blocker.y - blocker.height / 2.0 - pad, bottom = blocker.y + blocker.height / 2.0 + pad;
      return segmentIntersectsRect(ax, ay, bx, by, left, top, right, bottom);
    }
    if (blocker.type === "circle") {
      return pointSegDist(blocker.x, blocker.y, ax, ay, bx, by) <= blocker.radius + pad + EPS;
    }
    return segSegDist2(ax, ay, bx, by, blocker.x1, blocker.y1, blocker.x2, blocker.y2) <= pad + EPS;
  }
  function firstBlockerContact(ax, ay, bx, by, blockers, pad) {
    var bestId = null, bestT = 1.0;
    for (var i = 0; i < blockers.length; i++) {
      var b = blockers[i];
      if (!segmentHitsBlocker(ax, ay, bx, by, b, pad)) continue;
      var lo = 0.0, hi = 1.0;
      for (var k = 0; k < 40; k++) {
        var mid = (lo + hi) / 2.0;
        var mx = ax + (bx - ax) * mid, my = ay + (by - ay) * mid;
        if (segmentHitsBlocker(ax, ay, mx, my, b, pad)) hi = mid; else lo = mid;
      }
      var t = hi;
      if (bestId === null || t < bestT - EPS) { bestId = b.id; bestT = t; }
    }
    return [bestId, bestT];
  }

  // ------------------------------------------------------------ system
  function AttackHitSystem(config) {
    this.config = normConfig(config);
    this._defs = new Map();
    this._def_order = [];
    this._attacks = new Map();
    this._attack_order = [];
    this._next_attack_seq = 1;
    this._events = [];
    this._event_seq = 0;
    this.revision = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
    this.total_events = 0;
    this.dropped_events = 0;
    this.attacks_started = 0;
    this.hits_total = 0;
    this.attacks_stopped = 0;
    this.attacks_ended = 0;
    this.split_children_spawned = 0;
    this.blocked_stops = 0;
    this.reconciles_total = 0;
    this.replay_frames_total = 0;
  }

  AttackHitSystem.prototype._emit = function (etype, attackId, payload) {
    this._event_seq += 1;
    var ev = {
      seq: this._event_seq, type: etype, revision: this.revision,
      attack_id: attackId, payload: clone(payload)
    };
    this._events.push(ev);
    this.total_events += 1;
    if (this._events.length > this.config.max_events) {
      this._events.shift();
      this.dropped_events += 1;
    }
  };

  AttackHitSystem.prototype.drain_events = function () {
    var out = clone(this._events);
    this._events = [];
    return out;
  };

  AttackHitSystem.prototype.register_attack_def = function (raw) {
    var defn;
    try {
      defn = normAttackDef(raw, this.config.strict_unknown_fields);
    } catch (exc) {
      if (exc instanceof AttackHitError) return fromError(exc);
      throw exc;
    }
    var did = defn.id;
    if (this._defs.has(did)) return fail("duplicate_attack_def", { field: "id" });
    if (this._defs.size >= this.config.max_attack_defs) {
      return fail("attack_def_limit_reached", { field: "id" });
    }
    this._defs.set(did, defn);
    this._def_order.push(did);
    this.revision += 1;
    return { ok: true, def: clone(defn), revision: this.revision };
  };

  AttackHitSystem.prototype.get_attack_def = function (defId) {
    if (typeof defId !== "string" || !this._defs.has(defId)) return null;
    return clone(this._defs.get(defId));
  };

  AttackHitSystem.prototype.list_attack_defs = function () {
    var out = [];
    for (var i = 0; i < this._def_order.length; i++) {
      if (this._defs.has(this._def_order[i])) out.push(clone(this._defs.get(this._def_order[i])));
    }
    return out;
  };

  AttackHitSystem.prototype.has_attack_def = function (defId) {
    return typeof defId === "string" && this._defs.has(defId);
  };

  AttackHitSystem.prototype.remove_attack_def = function (defId) {
    if (typeof defId !== "string" || !this._defs.has(defId)) {
      return fail("unknown_attack_def", { field: "def_id" });
    }
    for (var i = 0; i < this._attack_order.length; i++) {
      var aid = this._attack_order[i];
      if (this._attacks.has(aid) && this._attacks.get(aid).def_id === defId) {
        return fail("attack_def_in_use", { field: "def_id" });
      }
    }
    this._defs.delete(defId);
    this._def_order = this._def_order.filter(function (k) { return k !== defId; });
    this.revision += 1;
    return { ok: true, def_id: defId, removed: true, revision: this.revision };
  };

  AttackHitSystem.prototype._peek_attack_id = function () {
    var seq = this._next_attack_seq;
    var aid = "atk_" + seq;
    while (this._attacks.has(aid)) {
      seq += 1;
      aid = "atk_" + seq;
    }
    return { id: aid, nextSeq: seq + 1 };
  };

  AttackHitSystem.prototype._remove_attack = function (attackId) {
    this._attacks.delete(attackId);
    this._attack_order = this._attack_order.filter(function (k) { return k !== attackId; });
  };

  AttackHitSystem.prototype.start_attack = function (init) {
    if (!isDict(init)) return fail("invalid_attack", { field: "init" });
    if (this.config.strict_unknown_fields) {
      var ik = Object.keys(init);
      for (var ii = 0; ii < ik.length; ii++) {
        if (INIT_KEYS.indexOf(ik[ii]) < 0) return fail("invalid_attack", { field: "init." + ik[ii] });
      }
    }
    var defId = init.def_id;
    if (!isNonemptyStr(defId)) return fail("invalid_attack", { field: "def_id" });
    if (!this._defs.has(defId)) return fail("unknown_attack_def", { field: "def_id" });
    var defn = this._defs.get(defId);

    var sourceRaw = init.source;
    if (!isDict(sourceRaw)) return fail("invalid_attack", { field: "source" });
    if (this.config.strict_unknown_fields) {
      var sk = Object.keys(sourceRaw);
      for (var si = 0; si < sk.length; si++) {
        if (SOURCE_KEYS.indexOf(sk[si]) < 0) return fail("invalid_attack", { field: "source." + sk[si] });
      }
    }
    var sourceId = sourceRaw.id;
    if (!isNonemptyStr(sourceId)) return fail("invalid_attack", { field: "source.id" });
    var sx = sourceRaw.x, sy = sourceRaw.y;
    var sz = hasOwn.call(sourceRaw, "z") ? sourceRaw.z : 0;
    if (!isNumber(sx)) return fail("invalid_position", { field: "source.x" });
    if (!isNumber(sy)) return fail("invalid_position", { field: "source.y" });
    if (!isNumber(sz)) return fail("invalid_position", { field: "source.z" });
    var team = hasOwn.call(sourceRaw, "team") ? sourceRaw.team : null;
    if (team === undefined) team = null;
    if (team !== null && typeof team !== "string") return fail("invalid_attack", { field: "source.team" });
    var srcDirRaw = hasOwn.call(sourceRaw, "direction_deg") ? sourceRaw.direction_deg : null;
    if (srcDirRaw === undefined) srcDirRaw = null;
    if (srcDirRaw !== null && !isNumber(srcDirRaw)) {
      return fail("invalid_position", { field: "source.direction_deg" });
    }
    var srcElevRaw = hasOwn.call(sourceRaw, "elevation_deg") ? sourceRaw.elevation_deg : null;
    if (srcElevRaw === undefined) srcElevRaw = null;
    if (srcElevRaw !== null && (!isNumber(srcElevRaw) || srcElevRaw < -90 || srcElevRaw > 90)) {
      return fail("invalid_position", { field: "source.elevation_deg" });
    }

    var px, py, pz;
    var posRaw = hasOwn.call(init, "position") ? init.position : null;
    if (posRaw === null || posRaw === undefined) {
      px = sx; py = sy; pz = sz;
    } else {
      if (!isDict(posRaw)) return fail("invalid_position", { field: "position" });
      if (this.config.strict_unknown_fields) {
        var pk = Object.keys(posRaw);
        for (var pi = 0; pi < pk.length; pi++) {
          if (POSITION_KEYS.indexOf(pk[pi]) < 0) return fail("invalid_position", { field: "position." + pk[pi] });
        }
      }
      px = posRaw.x; py = posRaw.y;
      pz = hasOwn.call(posRaw, "z") ? posRaw.z : 0;
      if (!isNumber(px)) return fail("invalid_position", { field: "position.x" });
      if (!isNumber(py)) return fail("invalid_position", { field: "position.y" });
      if (!isNumber(pz)) return fail("invalid_position", { field: "position.z" });
    }

    var dirRaw = hasOwn.call(init, "direction_deg") ? init.direction_deg : null;
    if (dirRaw === null || dirRaw === undefined) dirRaw = srcDirRaw !== null ? srcDirRaw : 0.0;
    if (!isNumber(dirRaw)) return fail("invalid_position", { field: "direction_deg" });
    var direction = normDeg(dirRaw);

    var elevRaw = hasOwn.call(init, "elevation_deg") ? init.elevation_deg : null;
    if (elevRaw === null || elevRaw === undefined) elevRaw = srcElevRaw !== null ? srcElevRaw : 0.0;
    if (!isNumber(elevRaw) || elevRaw < -90 || elevRaw > 90) {
      return fail("invalid_position", { field: "elevation_deg" });
    }
    var elevation = elevRaw;

    if (defn.split !== null) {
      for (var ci = 0; ci < defn.split.children.length; ci++) {
        if (!this._defs.has(defn.split.children[ci].def_id)) {
          return fail("unknown_attack_def", { field: "split.children[" + ci + "].def_id" });
        }
      }
    }

    var active = hasOwn.call(init, "active") ? init.active : true;
    if (!isBool(active)) return fail("invalid_attack", { field: "active" });

    var payload;
    if (!hasOwn.call(init, "payload") || init.payload === undefined) {
      payload = clone(defn.payload);
    } else {
      if (!isDict(init.payload)) return fail("invalid_attack", { field: "payload" });
      try {
        payload = jsonObject(init.payload, "invalid_attack", "payload");
      } catch (exc) {
        if (exc instanceof AttackHitError) return fromError(exc);
        throw exc;
      }
    }

    var lt;
    if (hasOwn.call(init, "lifetime_seconds")) {
      lt = init.lifetime_seconds;
      if (lt !== null && lt !== undefined) {
        if (!isNumber(lt) || lt <= 0) return fail("invalid_attack", { field: "lifetime_seconds" });
      } else lt = null;
    } else lt = defn.lifetime_seconds;

    var md;
    if (hasOwn.call(init, "max_distance")) {
      md = init.max_distance;
      if (md !== null && md !== undefined) {
        if (defn.motion.mode !== "linear") return fail("invalid_attack", { field: "max_distance" });
        if (!isNumber(md) || md <= 0) return fail("invalid_attack", { field: "max_distance" });
      } else md = null;
    } else md = defn.max_distance;

    var attackId, commitSeq = null;
    var aidRaw = hasOwn.call(init, "attack_id") ? init.attack_id : null;
    if (aidRaw === null || aidRaw === undefined) {
      var peek = this._peek_attack_id();
      attackId = peek.id;
      commitSeq = peek.nextSeq;
    } else {
      if (!isNonemptyStr(aidRaw)) return fail("invalid_attack", { field: "attack_id" });
      attackId = aidRaw;
      if (this._attacks.has(attackId)) return fail("attack_exists", { field: "attack_id" });
    }
    if (this._attacks.size >= this.config.max_attacks) {
      return fail("attack_limit_reached", { field: "def_id" });
    }
    if (commitSeq !== null) this._next_attack_seq = commitSeq;

    var inst = {
      attack_id: attackId, def_id: defId,
      source: { id: sourceId, team: team, x: sx, y: sy, z: sz },
      position: { x: px, y: py, z: pz },
      direction_deg: direction, elevation_deg: elevation, active: active,
      elapsed: 0.0, traveled: 0.0,
      hit_table: new Map(), unique_targets: [], total_hits: 0,
      payload: payload, lifetime_seconds: lt, max_distance: md,
      revision: 0, split_depth: 0, split_done: false, last_hit_point: null
    };
    this._attacks.set(attackId, inst);
    this._attack_order.push(attackId);
    this.revision += 1;
    this.attacks_started += 1;
    var startedPayload = {
      attack_id: attackId, def_id: defId, source_id: sourceId,
      position: posView(inst.position), direction_deg: direction,
      active: active, shape_type: defn.shape.type
    };
    if (isShape3D(defn.shape.type)) startedPayload.elevation_deg = elevation;
    this._emit("attack_started", attackId, startedPayload);
    return { ok: true, attack: this._attack_view(inst, defn, true), revision: this.revision };
  };

  AttackHitSystem.prototype.has_attack = function (attackId) {
    return typeof attackId === "string" && this._attacks.has(attackId);
  };

  AttackHitSystem.prototype.list_attacks = function () {
    var out = [];
    for (var i = 0; i < this._attack_order.length; i++) {
      var aid = this._attack_order[i];
      if (this._attacks.has(aid)) {
        var inst = this._attacks.get(aid);
        out.push(this._attack_view(inst, this._defs.get(inst.def_id), true));
      }
    }
    return out;
  };

  AttackHitSystem.prototype.get_attack_view = function (attackId) {
    if (typeof attackId !== "string" || !this._attacks.has(attackId)) return null;
    var inst = this._attacks.get(attackId);
    return this._attack_view(inst, this._defs.get(inst.def_id), true);
  };

  AttackHitSystem.prototype.set_attack_active = function (attackId, active) {
    if (typeof attackId !== "string" || !this._attacks.has(attackId)) {
      return fail("unknown_attack", { field: "attack_id" });
    }
    if (!isBool(active)) return fail("invalid_argument", { field: "active" });
    var inst = this._attacks.get(attackId);
    if (inst.active === active) {
      return { ok: true, changed: false, attack_id: attackId, active: active, revision: this.revision };
    }
    inst.active = active;
    inst.revision += 1;
    this.revision += 1;
    return { ok: true, changed: true, attack_id: attackId, active: active, revision: this.revision };
  };

  AttackHitSystem.prototype.set_attack_position = function (attackId, payload) {
    if (typeof attackId !== "string" || !this._attacks.has(attackId)) {
      return fail("unknown_attack", { field: "attack_id" });
    }
    if (!isDict(payload)) return fail("invalid_position", { field: "payload" });
    if (this.config.strict_unknown_fields) {
      var pk = Object.keys(payload);
      var allowed = POSITION_KEYS.concat(["direction_deg", "elevation_deg"]);
      for (var i = 0; i < pk.length; i++) {
        if (allowed.indexOf(pk[i]) < 0) return fail("invalid_position", { field: "payload." + pk[i] });
      }
    }
    var x = payload.x, y = payload.y;
    var z = hasOwn.call(payload, "z") ? payload.z : 0;
    if (!isNumber(x)) return fail("invalid_position", { field: "x" });
    if (!isNumber(y)) return fail("invalid_position", { field: "y" });
    if (!isNumber(z)) return fail("invalid_position", { field: "z" });
    var newDir = null;
    if (hasOwn.call(payload, "direction_deg") && payload.direction_deg !== null && payload.direction_deg !== undefined) {
      if (!isNumber(payload.direction_deg)) return fail("invalid_position", { field: "direction_deg" });
      newDir = normDeg(payload.direction_deg);
    }
    var newElev = null;
    if (hasOwn.call(payload, "elevation_deg") && payload.elevation_deg !== null && payload.elevation_deg !== undefined) {
      if (!isNumber(payload.elevation_deg) || payload.elevation_deg < -90 || payload.elevation_deg > 90) {
        return fail("invalid_position", { field: "elevation_deg" });
      }
      newElev = payload.elevation_deg;
    }
    var inst = this._attacks.get(attackId);
    inst.position = { x: x, y: y, z: z };
    if (newDir !== null) inst.direction_deg = newDir;
    if (newElev !== null) inst.elevation_deg = newElev;
    inst.revision += 1;
    this.revision += 1;
    return {
      ok: true, attack_id: attackId, position: posView(inst.position),
      direction_deg: inst.direction_deg, revision: this.revision
    };
  };

  AttackHitSystem.prototype.end_attack = function (attackId, reason) {
    if (reason === undefined || reason === null) reason = "manual";
    if (typeof attackId !== "string" || !this._attacks.has(attackId)) {
      return fail("unknown_attack", { field: "attack_id" });
    }
    if (typeof reason !== "string") return fail("invalid_argument", { field: "reason" });
    var inst = this._attacks.get(attackId);
    var defn = this._defs.get(inst.def_id);
    this.revision += 1;
    this.attacks_ended += 1;
    this._emit("attack_ended", attackId, {
      attack_id: attackId, def_id: inst.def_id, source_id: inst.source.id,
      reason: reason, stopped: false, elapsed: inst.elapsed, traveled: inst.traveled,
      hit_targets_count: inst.unique_targets.length, total_hits: inst.total_hits
    });
    this._remove_attack(attackId);
    return {
      ok: true, attack_id: attackId, reason: reason, stopped: false,
      revision: this.revision, def_id: defn.id
    };
  };

  AttackHitSystem.prototype.end_attacks_by_source = function (sourceId, reason) {
    if (reason === undefined || reason === null) reason = "manual";
    if (!isNonemptyStr(sourceId)) return fail("invalid_argument", { field: "source_id" });
    if (typeof reason !== "string") return fail("invalid_argument", { field: "reason" });
    var self = this;
    var ended = [];
    for (var i = 0; i < this._attack_order.length; i++) {
      var aid = this._attack_order[i];
      if (this._attacks.has(aid) && this._attacks.get(aid).source.id === sourceId) ended.push(aid);
    }
    if (ended.length > 0) this.revision += 1;
    for (var e = 0; e < ended.length; e++) {
      var id = ended[e];
      var inst = this._attacks.get(id);
      this._emit("attack_ended", id, {
        attack_id: id, def_id: inst.def_id, source_id: sourceId,
        reason: reason, stopped: false, elapsed: inst.elapsed, traveled: inst.traveled,
        hit_targets_count: inst.unique_targets.length, total_hits: inst.total_hits
      });
      this.attacks_ended += 1;
      this._remove_attack(id);
    }
    return {
      ok: true, source_id: sourceId, ended_count: ended.length,
      attack_ids: ended, revision: this.revision
    };
  };

  AttackHitSystem.prototype._attack_view = function (inst, defn, alias) {
    var hitTable = {};
    inst.hit_table.forEach(function (rec, tid) {
      var recOut = { count: rec.count, last_elapsed: rec.last_elapsed };
      if (alias) recOut.lastElapsed = rec.last_elapsed;
      hitTable[tid] = recOut;
    });
    var shape = clone(defn.shape);
    if (alias && hasOwn.call(shape, "angle_deg")) shape.angleDeg = shape.angle_deg;
    var is3d = isShape3D(defn.shape.type);
    var srcView = is3d ? clone(inst.source) : {
      id: inst.source.id, team: inst.source.team, x: inst.source.x, y: inst.source.y
    };
    var view = {
      schema: VIEW_SCHEMA,
      attack_id: inst.attack_id,
      def_id: inst.def_id,
      source: srcView,
      position: is3d ? clone(inst.position) : posView(inst.position),
      direction_deg: inst.direction_deg,
      active: inst.active,
      shape: shape,
      offset: clone(defn.offset),
      motion: clone(defn.motion),
      elapsed: inst.elapsed,
      lifetime_seconds: inst.lifetime_seconds,
      max_distance: inst.max_distance,
      traveled: inst.traveled,
      hit_table: hitTable,
      hit_targets: inst.unique_targets.slice(),
      total_hits: inst.total_hits,
      payload: clone(inst.payload),
      tags: defn.tags.slice(),
      revision: inst.revision,
      split_depth: inst.split_depth
    };
    if (is3d) view.elevation_deg = inst.elevation_deg;
    if (alias) {
      view.attackId = view.attack_id;
      view.defId = view.def_id;
      view.directionDeg = view.direction_deg;
      view.lifetimeSeconds = view.lifetime_seconds;
      view.maxDistance = view.max_distance;
      view.hitTable = hitTable;
      view.hitTargets = view.hit_targets;
      view.totalHits = view.total_hits;
      if (is3d) view.elevationDeg = view.elevation_deg;
    }
    return view;
  };

  AttackHitSystem.prototype.get_summary = function () {
    return {
      schema: VIEW_SCHEMA,
      module_id: MODULE_ID,
      version: VERSION,
      attack_defs: this._defs.size,
      attack_def_count: this._defs.size,
      active_attacks: this._attacks.size,
      attack_count: this._attacks.size,
      attacks_started: this.attacks_started,
      hits_total: this.hits_total,
      attacks_stopped: this.attacks_stopped,
      attacks_ended: this.attacks_ended,
      split_children_spawned: this.split_children_spawned,
      blocked_stops: this.blocked_stops,
      reconciles_total: this.reconciles_total,
      replay_frames_total: this.replay_frames_total,
      total_events: this.total_events,
      pending_events: this._events.length,
      dropped_events: this.dropped_events,
      revision: this.revision,
      tick_calls: this.tick_calls,
      failed_ticks: this.failed_ticks
    };
  };

  AttackHitSystem.prototype.get_view = function () {
    return {
      schema: VIEW_SCHEMA,
      module_id: MODULE_ID,
      version: VERSION,
      revision: this.revision,
      attacks: this.list_attacks(),
      summary: this.get_summary()
    };
  };

  AttackHitSystem.prototype._shape_center = function (inst, defn) {
    var off = rotate(defn.offset.x, defn.offset.y, inst.direction_deg);
    return [inst.position.x + off[0], inst.position.y + off[1],
      (inst.position.z || 0.0) + (defn.offset.z || 0.0)];
  };

  AttackHitSystem.prototype._faction_allows = function (defn, source, target) {
    if (defn.exclude_source && target.id === source.id) return false;
    if (!target.alive) return false;
    var faction = defn.faction;
    var st = source.team, tt = target.team;
    var same = !!(st && st !== "" && tt && tt !== "" && st === tt);
    if (faction === "opponents") return !same;
    if (faction === "allies") return same;
    return true;
  };

  AttackHitSystem.prototype._compute_hits = function (inst, defn, targets, elapsed, systemRev) {
    var center = this._shape_center(inst, defn);
    var cx = center[0], cy = center[1], cz = center[2];
    var is3d = isShape3D(defn.shape.type);
    var simTable = new Map();
    inst.hit_table.forEach(function (rec, tid) {
      simTable.set(tid, { count: rec.count, last_elapsed: rec.last_elapsed });
    });
    var simUnique = inst.unique_targets.slice();
    var simTotal = inst.total_hits;
    var candidates = [];
    var maxHits = defn.max_hits_per_target;
    var rehit = defn.rehit_interval;
    for (var ti = 0; ti < targets.length; ti++) {
      var target = targets[ti];
      if (!this._faction_allows(defn, inst.source, target)) continue;
      var tid = target.id;
      if (simTable.has(tid)) {
        var rec = simTable.get(tid);
        if (rec.count >= maxHits) continue;
        if (maxHits > 1 && (elapsed - rec.last_elapsed) < rehit - EPS) continue;
      }
      var found = null;
      var hbPairs = [];
      if (is3d) {
        if (target.implicit) {
          hbPairs.push([0, { id: "default", type: "sphere", radius: this.config.default_hurtbox_radius,
            cx: target.x, cy: target.y, cz: target.z }]);
        } else {
          for (var h3 = 0; h3 < target.hurtboxes.length; h3++) {
            var hb3 = target.hurtboxes[h3];
            if (hb3.type === "sphere" || hb3.type === "capsule3d") hbPairs.push([h3, hb3]);
          }
        }
      } else {
        for (var h2 = 0; h2 < target.hurtboxes.length; h2++) {
          var hb2 = target.hurtboxes[h2];
          if (target.implicit || hb2.type === "circle" || hb2.type === "rect") hbPairs.push([h2, hb2]);
        }
      }
      for (var pi = 0; pi < hbPairs.length; pi++) {
        var idx = hbPairs[pi][0], hb = hbPairs[pi][1];
        var hit = false, hp = null, hdist = 0;
        if (is3d) {
          hit = intersectShapeHurtbox3D(defn.shape, center, inst.direction_deg, inst.elevation_deg, hb);
          hdist = dist3(cx, cy, cz, hb.cx, hb.cy, hb.cz);
          hp = { x: hb.cx, y: hb.cy, z: hb.cz };
        } else {
          hit = intersectShapeHurtbox(defn.shape, [cx, cy], inst.direction_deg, hb);
          hdist = dist(cx, cy, hb.cx, hb.cy);
          hp = { x: hb.cx, y: hb.cy };
        }
        if (hit) {
          found = {
            target_id: tid, target_hurtbox_id: hb.id, hurtbox_index: idx,
            distance: hdist, hit_point: hp
          };
          break;
        }
      }
      if (found !== null) candidates.push(found);
    }
    candidates.sort(function (a, b) {
      if (a.distance < b.distance) return -1;
      if (a.distance > b.distance) return 1;
      if (a.target_id < b.target_id) return -1;
      if (a.target_id > b.target_id) return 1;
      return a.hurtbox_index - b.hurtbox_index;
    });
    var results = [];
    var stopReason = null;
    for (var ci = 0; ci < candidates.length; ci++) {
      var cand = candidates[ci];
      var ctid = cand.target_id;
      var prev = simTable.has(ctid) ? simTable.get(ctid) : null;
      var count = prev === null ? 1 : prev.count + 1;
      var repeat = count > 1;
      simTable.set(ctid, { count: count, last_elapsed: elapsed });
      if (prev === null) simUnique.push(ctid);
      simTotal += 1;
      var outHit = {
        attack_id: inst.attack_id,
        def_id: inst.def_id,
        source_id: inst.source.id,
        target_id: ctid,
        target_hurtbox_id: cand.target_hurtbox_id,
        hit_order: simTotal,
        target_hit_count: count,
        repeat: repeat,
        hit_point: clone(cand.hit_point),
        distance: cand.distance,
        elapsed: elapsed,
        tags: defn.tags.slice(),
        payload: clone(inst.payload),
        revision: systemRev
      };
      if (is3d) outHit.dimension = "3d";
      results.push(addHitAliases(outHit));
      if (defn.stop_on_first_hit) {
        stopReason = "first_hit";
        break;
      }
      if (defn.max_targets !== null && simUnique.length >= defn.max_targets) {
        stopReason = "max_targets";
        break;
      }
    }
    return {
      results: results, simTable: simTable, simUnique: simUnique,
      simTotal: simTotal, stopReason: stopReason
    };
  };

  function addHitAliases(r) {
    r.attackId = r.attack_id;
    r.defId = r.def_id;
    r.sourceId = r.source_id;
    r.targetId = r.target_id;
    r.targetHurtboxId = r.target_hurtbox_id;
    r.hitOrder = r.hit_order;
    r.targetHitCount = r.target_hit_count;
    r.hitPoint = r.hit_point;
    return r;
  }

  AttackHitSystem.prototype._spawn_split_children = function (parentInst, defn, trigger) {
    var spl = defn.split;
    if (spl === null || parentInst.split_done || spl.trigger !== trigger) return [];
    parentInst.split_done = true;
    if (parentInst.split_depth >= this.config.max_split_depth) return [];
    var base;
    if (spl.spawn_at === "hit_point" && parentInst.last_hit_point !== null) {
      base = clone(parentInst.last_hit_point);
    } else {
      base = clone(parentInst.position);
    }
    var bx = base.x !== undefined ? base.x : 0.0;
    var by = base.y !== undefined ? base.y : 0.0;
    var bz = base.z !== undefined ? base.z : 0.0;
    var spawned = [];
    for (var ci = 0; ci < spl.children.length; ci++) {
      if (this._attacks.size >= this.config.max_attacks) break;
      var ch = spl.children[ci];
      var cdef = this._defs.get(ch.def_id);
      if (!cdef) continue;
      var peek = this._peek_attack_id();
      var attackId = peek.id;
      this._next_attack_seq = peek.nextSeq;
      var cdir = normDeg(parentInst.direction_deg + ch.angle_offset_deg);
      var cpayload = spl.inherit_payload ? clone(parentInst.payload) : clone(cdef.payload);
      var cinst = {
        attack_id: attackId, def_id: cdef.id, source: clone(parentInst.source),
        position: { x: bx, y: by, z: bz }, direction_deg: cdir,
        elevation_deg: parentInst.elevation_deg, active: true,
        elapsed: 0.0, traveled: 0.0, hit_table: new Map(), unique_targets: [],
        total_hits: 0, payload: cpayload, lifetime_seconds: cdef.lifetime_seconds,
        max_distance: cdef.max_distance, revision: 0,
        split_depth: parentInst.split_depth + 1, split_done: false, last_hit_point: null
      };
      this._attacks.set(attackId, cinst);
      this._attack_order.push(attackId);
      this.attacks_started += 1;
      this.split_children_spawned += 1;
      spawned.push({ attackId: attackId, inst: cinst, defn: cdef });
    }
    if (spawned.length === 0) return [];
    var childIds = [], childDefIds = [];
    for (var a = 0; a < spawned.length; a++) {
      childIds.push(spawned[a].attackId);
      childDefIds.push(spawned[a].defn.id);
    }
    this._emit("attack_split", parentInst.attack_id, {
      parent_attack_id: parentInst.attack_id, trigger: trigger,
      child_attack_ids: childIds, child_def_ids: childDefIds,
      position: posView({ x: bx, y: by, z: bz }),
      direction_deg: parentInst.direction_deg,
      split_depth: parentInst.split_depth + 1
    });
    for (var k = 0; k < spawned.length; k++) {
      var sp = spawned[k];
      var payload = {
        attack_id: sp.attackId, def_id: sp.defn.id, source_id: sp.inst.source.id,
        position: posView(sp.inst.position), direction_deg: sp.inst.direction_deg,
        active: sp.inst.active, shape_type: sp.defn.shape.type
      };
      if (isShape3D(sp.defn.shape.type)) payload.elevation_deg = sp.inst.elevation_deg;
      this._emit("attack_started", sp.attackId, payload);
    }
    return childIds;
  };

  AttackHitSystem.prototype.tick = function (dt, targets, blockers) {
    this.tick_calls += 1;
    if (!isNumber(dt) || dt < 0 || dt > 60) {
      this.failed_ticks += 1;
      return fail("invalid_dt", { field: "dt" });
    }
    var normTargetList, normBlockerList;
    try {
      normTargetList = normTargets(targets, this.config.default_hurtbox_radius);
    } catch (exc) {
      if (exc instanceof AttackHitError) {
        this.failed_ticks += 1;
        return fromError(exc);
      }
      throw exc;
    }
    try {
      normBlockerList = normBlockers(blockers);
    } catch (exc2) {
      if (exc2 instanceof AttackHitError) {
        this.failed_ticks += 1;
        return fromError(exc2);
      }
      throw exc2;
    }
    if (dt === 0) return [];
    if (this._attacks.size === 0) return [];
    this.revision += 1;
    var systemRev = this.revision;
    var allHits = [];
    var snapshotOrder = [];
    for (var i = 0; i < this._attack_order.length; i++) {
      if (this._attacks.has(this._attack_order[i])) snapshotOrder.push(this._attack_order[i]);
    }
    for (var ai = 0; ai < snapshotOrder.length; ai++) {
      var aid = snapshotOrder[ai];
      if (!this._attacks.has(aid)) continue;
      var inst = this._attacks.get(aid);
      var defn = this._defs.get(inst.def_id);
      inst.revision += 1;
      inst.elapsed += dt;
      var blockerId = null;
      if (defn.motion.mode === "linear") {
        var step = defn.motion.speed * dt;
        var is3d = isShape3D(defn.shape.type);
        if (is3d) {
          var d3 = dir3D(inst.direction_deg, inst.elevation_deg);
          inst.position.x += step * d3[0];
          inst.position.y += step * d3[1];
          inst.position.z = (inst.position.z || 0.0) + step * d3[2];
        } else {
          var r0 = rad(inst.direction_deg);
          inst.position.x += step * Math.cos(r0);
          inst.position.y += step * Math.sin(r0);
        }
        inst.traveled += step;
        if (normBlockerList.length > 0) {
          var prevPos;
          if (is3d) {
            prevPos = {
              x: inst.position.x - step * d3[0], y: inst.position.y - step * d3[1],
              z: (inst.position.z || 0.0) - step * d3[2]
            };
          } else {
            prevPos = {
              x: inst.position.x - step * Math.cos(r0), y: inst.position.y - step * Math.sin(r0),
              z: inst.position.z || 0.0
            };
          }
          var off = rotate(defn.offset.x, defn.offset.y, inst.direction_deg);
          var offz = defn.offset.z || 0.0;
          var prevCx = prevPos.x + off[0], prevCy = prevPos.y + off[1], prevCz = prevPos.z + offz;
          var newC = this._shape_center(inst, defn);
          var contact = firstBlockerContact(prevCx, prevCy, newC[0], newC[1], normBlockerList, blockerPad(defn));
          if (contact[0] !== null) {
            blockerId = contact[0];
            var bt = contact[1];
            var ccx = prevCx + (newC[0] - prevCx) * bt;
            var ccy = prevCy + (newC[1] - prevCy) * bt;
            var ccz = prevCz + (newC[2] - prevCz) * bt;
            inst.position = { x: ccx - off[0], y: ccy - off[1], z: ccz - offz };
            inst.traveled = inst.traveled - step + step * bt;
          }
        }
      }
      var endReason = null;
      if (inst.lifetime_seconds !== null && inst.elapsed >= inst.lifetime_seconds - EPS) {
        endReason = "lifetime";
      } else if (defn.motion.mode === "linear" && inst.max_distance !== null &&
                 inst.traveled >= inst.max_distance - EPS) {
        endReason = "max_distance";
      }
      if (endReason !== null) {
        this.attacks_ended += 1;
        this._emit("attack_ended", aid, {
          attack_id: aid, def_id: inst.def_id, source_id: inst.source.id,
          reason: endReason, stopped: false, elapsed: inst.elapsed, traveled: inst.traveled,
          hit_targets_count: inst.unique_targets.length, total_hits: inst.total_hits
        });
        this._remove_attack(aid);
        this._spawn_split_children(inst, defn, "on_end");
        continue;
      }
      if (!inst.active && blockerId === null) continue;
      var results = [], stopReason = null;
      if (inst.active) {
        var comp = this._compute_hits(inst, defn, normTargetList, inst.elapsed, systemRev);
        results = comp.results;
        stopReason = comp.stopReason;
        if (results.length > 0) {
          inst.hit_table = comp.simTable;
          inst.unique_targets = comp.simUnique;
          inst.total_hits = comp.simTotal;
          inst.last_hit_point = clone(results[results.length - 1].hit_point);
          this.hits_total += results.length;
          for (var ri = 0; ri < results.length; ri++) {
            var res = results[ri];
            allHits.push(res);
            var hitPayload = {
              attack_id: res.attack_id, def_id: res.def_id, source_id: res.source_id,
              target_id: res.target_id, target_hurtbox_id: res.target_hurtbox_id,
              hit_order: res.hit_order, target_hit_count: res.target_hit_count,
              repeat: res.repeat, hit_point: clone(res.hit_point), distance: res.distance,
              elapsed: res.elapsed, tags: res.tags.slice(), payload: clone(res.payload)
            };
            if (res.dimension === "3d") hitPayload.dimension = "3d";
            this._emit("attack_hit", aid, hitPayload);
          }
          this._spawn_split_children(inst, defn, "on_hit");
        }
      }
      if (blockerId !== null) this.blocked_stops += 1;
      if (stopReason !== null || blockerId !== null) {
        this.attacks_stopped += 1;
        var stoppedPayload = {
          attack_id: aid, reason: stopReason !== null ? stopReason : "blocked",
          hit_targets_count: inst.unique_targets.length, total_hits: inst.total_hits
        };
        if (blockerId !== null) stoppedPayload.blocker_id = blockerId;
        this._emit("attack_stopped", aid, stoppedPayload);
        this.attacks_ended += 1;
        var endLabel;
        if (stopReason !== null) endLabel = stopReason === "first_hit" ? "stopped_on_hit" : "stopped_on_max_targets";
        else endLabel = "blocked";
        var endedPayload = {
          attack_id: aid, def_id: inst.def_id, source_id: inst.source.id,
          reason: endLabel, stopped: true, elapsed: inst.elapsed, traveled: inst.traveled,
          hit_targets_count: inst.unique_targets.length, total_hits: inst.total_hits
        };
        if (blockerId !== null) endedPayload.blocker_id = blockerId;
        this._emit("attack_ended", aid, endedPayload);
        this._remove_attack(aid);
        if (stopReason !== null) this._spawn_split_children(inst, defn, "on_stop");
      }
    }
    return clone(allHits);
  };

  AttackHitSystem.prototype.query_hits = function (attackId, targets) {
    if (typeof attackId !== "string" || !this._attacks.has(attackId)) {
      return fail("unknown_attack", { field: "attack_id" });
    }
    var normTargetList;
    try {
      normTargetList = normTargets(targets, this.config.default_hurtbox_radius);
    } catch (exc) {
      if (exc instanceof AttackHitError) return fromError(exc);
      throw exc;
    }
    var inst = this._attacks.get(attackId);
    if (!inst.active) return [];
    var defn = this._defs.get(inst.def_id);
    var comp = this._compute_hits(inst, defn, normTargetList, inst.elapsed, this.revision);
    return clone(comp.results);
  };

  AttackHitSystem.prototype._snapshot_counters = function () {
    return {
      tick_calls: this.tick_calls, failed_ticks: this.failed_ticks,
      total_events: this.total_events, dropped_events: this.dropped_events,
      attacks_started: this.attacks_started, hits_total: this.hits_total,
      attacks_stopped: this.attacks_stopped, attacks_ended: this.attacks_ended,
      split_children_spawned: this.split_children_spawned, blocked_stops: this.blocked_stops,
      reconciles_total: this.reconciles_total, replay_frames_total: this.replay_frames_total
    };
  };

  AttackHitSystem.prototype.export_snapshot = function () {
    var defs = [];
    for (var i = 0; i < this._def_order.length; i++) {
      if (this._defs.has(this._def_order[i])) defs.push(clone(this._defs.get(this._def_order[i])));
    }
    var attacks = [];
    for (var a = 0; a < this._attack_order.length; a++) {
      var aid = this._attack_order[a];
      if (!this._attacks.has(aid)) continue;
      var inst = this._attacks.get(aid);
      var ht = {};
      inst.hit_table.forEach(function (rec, tid) {
        ht[tid] = { count: rec.count, last_elapsed: rec.last_elapsed };
      });
      attacks.push({
        attack_id: inst.attack_id, def_id: inst.def_id, source: clone(inst.source),
        position: clone(inst.position), direction_deg: inst.direction_deg,
        elevation_deg: inst.elevation_deg, active: inst.active, elapsed: inst.elapsed,
        traveled: inst.traveled, hit_table: ht, unique_targets: inst.unique_targets.slice(),
        total_hits: inst.total_hits, payload: clone(inst.payload),
        lifetime_seconds: inst.lifetime_seconds, max_distance: inst.max_distance,
        revision: inst.revision, split_depth: inst.split_depth, split_done: inst.split_done,
        last_hit_point: clone(inst.last_hit_point)
      });
    }
    return {
      schema: SNAPSHOT_SCHEMA, module_id: MODULE_ID, version: VERSION,
      revision: this.revision, config: clone(this.config), defs: defs,
      def_order: this._def_order.slice(), attacks: attacks,
      attack_order: this._attack_order.slice(), next_attack_seq: this._next_attack_seq,
      counters: this._snapshot_counters()
    };
  };

  AttackHitSystem.prototype._validate_snapshot = function (snap) {
    function bad(field) { throw new AttackHitError("invalid_snapshot", field || "snapshot"); }
    if (!isDict(snap)) bad();
    if (snap.schema !== SNAPSHOT_SCHEMA) bad("schema");
    if (snap.module_id !== MODULE_ID) bad("module_id");
    if (typeof snap.version !== "string") bad("version");
    if (!isInt(snap.revision) || snap.revision < 0) bad("revision");
    var cfg;
    try { cfg = normConfig(snap.config); } catch (e) { bad("config"); }
    if (!Array.isArray(snap.defs) || !Array.isArray(snap.def_order)) bad("defs");
    if (snap.defs.length > cfg.max_attack_defs) bad("defs");
    var defs = new Map();
    for (var i = 0; i < snap.defs.length; i++) {
      var dn;
      try { dn = normAttackDef(snap.defs[i], true); } catch (e2) { bad("defs[" + i + "]"); }
      if (defs.has(dn.id)) bad("defs[" + i + "]");
      defs.set(dn.id, dn);
    }
    if (snap.def_order.length !== defs.size) bad("def_order");
    var seenDef = {};
    for (var doI = 0; doI < snap.def_order.length; doI++) {
      var dk = snap.def_order[doI];
      if (typeof dk !== "string" || !defs.has(dk) || seenDef[dk]) bad("def_order");
      seenDef[dk] = true;
    }
    if (!Array.isArray(snap.attacks) || !Array.isArray(snap.attack_order)) bad("attacks");
    if (snap.attacks.length > cfg.max_attacks) bad("attacks");
    var instKeys = ["attack_id", "def_id", "source", "position", "direction_deg", "elevation_deg",
      "active", "elapsed", "traveled", "hit_table", "unique_targets", "total_hits", "payload",
      "lifetime_seconds", "max_distance", "revision", "split_depth", "split_done", "last_hit_point"];
    var attacks = new Map();
    for (var ai = 0; ai < snap.attacks.length; ai++) {
      var raw = snap.attacks[ai], f = "attacks[" + ai + "]";
      if (!isDict(raw) || Object.keys(raw).sort().join(",") !== instKeys.slice().sort().join(",")) bad(f);
      if (!isNonemptyStr(raw.attack_id) || attacks.has(raw.attack_id)) bad(f + ".attack_id");
      if (typeof raw.def_id !== "string" || !defs.has(raw.def_id)) bad(f + ".def_id");
      var src = raw.source;
      if (!isDict(src) || Object.keys(src).sort().join(",") !== ["id", "team", "x", "y", "z"].sort().join(",")) bad(f + ".source");
      if (!isNonemptyStr(src.id)) bad(f + ".source.id");
      if (src.team !== null && typeof src.team !== "string") bad(f + ".source.team");
      if (!isNumber(src.x) || !isNumber(src.y) || !isNumber(src.z)) bad(f + ".source");
      var pos = raw.position;
      if (!isDict(pos) || Object.keys(pos).sort().join(",") !== ["x", "y", "z"].sort().join(",")) bad(f + ".position");
      if (!isNumber(pos.x) || !isNumber(pos.y) || !isNumber(pos.z)) bad(f + ".position");
      if (!isNumber(raw.direction_deg)) bad(f + ".direction_deg");
      if (!isNumber(raw.elevation_deg) || raw.elevation_deg < -90 || raw.elevation_deg > 90) bad(f + ".elevation_deg");
      if (!isBool(raw.active)) bad(f + ".active");
      if (!isNumber(raw.elapsed) || raw.elapsed < 0) bad(f + ".elapsed");
      if (!isNumber(raw.traveled) || raw.traveled < 0) bad(f + ".traveled");
      if (!isDict(raw.hit_table)) bad(f + ".hit_table");
      var ht = new Map();
      var htKeys = Object.keys(raw.hit_table);
      for (var hk = 0; hk < htKeys.length; hk++) {
        var tid = htKeys[hk], rec = raw.hit_table[tid];
        if (!tid || !isDict(rec)) bad(f + ".hit_table");
        if (Object.keys(rec).sort().join(",") !== "count,last_elapsed") bad(f + ".hit_table");
        if (!isInt(rec.count) || rec.count < 1) bad(f + ".hit_table");
        if (!isNumber(rec.last_elapsed) || rec.last_elapsed < 0) bad(f + ".hit_table");
        ht.set(tid, { count: rec.count, last_elapsed: rec.last_elapsed });
      }
      if (!Array.isArray(raw.unique_targets)) bad(f + ".unique_targets");
      var seenUt = {};
      for (var ut = 0; ut < raw.unique_targets.length; ut++) {
        var utv = raw.unique_targets[ut];
        if (typeof utv !== "string" || !utv || seenUt[utv]) bad(f + ".unique_targets");
        seenUt[utv] = true;
      }
      if (!isInt(raw.total_hits) || raw.total_hits < 0) bad(f + ".total_hits");
      if (!isDict(raw.payload)) bad(f + ".payload");
      try { jsonClone(raw.payload, "invalid_snapshot", f + ".payload"); } catch (e3) { bad(f + ".payload"); }
      if (raw.lifetime_seconds !== null && (!isNumber(raw.lifetime_seconds) || raw.lifetime_seconds <= 0)) bad(f + ".lifetime_seconds");
      if (raw.max_distance !== null) {
        if (!isNumber(raw.max_distance) || raw.max_distance <= 0) bad(f + ".max_distance");
        if (defs.get(raw.def_id).motion.mode !== "linear") bad(f + ".max_distance");
      }
      if (!isInt(raw.revision) || raw.revision < 0) bad(f + ".revision");
      if (!isInt(raw.split_depth) || raw.split_depth < 0) bad(f + ".split_depth");
      if (!isBool(raw.split_done)) bad(f + ".split_done");
      if (raw.last_hit_point !== null) {
        var lhp = raw.last_hit_point;
        if (!isDict(lhp) || !hasOwn.call(lhp, "x") || !hasOwn.call(lhp, "y") ||
            Object.keys(lhp).length > 3 || !isNumber(lhp.x) || !isNumber(lhp.y) ||
            (hasOwn.call(lhp, "z") && !isNumber(lhp.z))) bad(f + ".last_hit_point");
      }
      var inst = {
        attack_id: raw.attack_id, def_id: raw.def_id, source: clone(src),
        position: clone(pos), direction_deg: normDeg(raw.direction_deg),
        elevation_deg: raw.elevation_deg, active: raw.active, elapsed: raw.elapsed,
        traveled: raw.traveled, hit_table: ht, unique_targets: raw.unique_targets.slice(),
        total_hits: raw.total_hits, payload: clone(raw.payload),
        lifetime_seconds: raw.lifetime_seconds, max_distance: raw.max_distance,
        revision: raw.revision, split_depth: raw.split_depth, split_done: raw.split_done,
        last_hit_point: clone(raw.last_hit_point)
      };
      attacks.set(raw.attack_id, inst);
    }
    if (snap.attack_order.length !== attacks.size) bad("attack_order");
    var seenAo = {};
    for (var ao = 0; ao < snap.attack_order.length; ao++) {
      var aok = snap.attack_order[ao];
      if (typeof aok !== "string" || !attacks.has(aok) || seenAo[aok]) bad("attack_order");
      seenAo[aok] = true;
    }
    if (!isInt(snap.next_attack_seq) || snap.next_attack_seq < 1) bad("next_attack_seq");
    var expectedCtr = ["tick_calls", "failed_ticks", "total_events", "dropped_events",
      "attacks_started", "hits_total", "attacks_stopped", "attacks_ended",
      "split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total"];
    if (!isDict(snap.counters) ||
        Object.keys(snap.counters).sort().join(",") !== expectedCtr.slice().sort().join(",")) bad("counters");
    for (var ck = 0; ck < expectedCtr.length; ck++) {
      var cv = snap.counters[expectedCtr[ck]];
      if (!isInt(cv) || cv < 0) bad("counters");
    }
    return {
      config: cfg, revision: snap.revision, defs: defs, def_order: snap.def_order.slice(),
      attacks: attacks, attack_order: snap.attack_order.slice(),
      next_attack_seq: snap.next_attack_seq, counters: clone(snap.counters)
    };
  };

  AttackHitSystem.prototype._apply_snapshot_state = function (st) {
    this.config = clone(st.config);
    this._defs = st.defs;
    this._def_order = st.def_order.slice();
    this._attacks = st.attacks;
    this._attack_order = st.attack_order.slice();
    this._next_attack_seq = st.next_attack_seq;
    this._events = [];
    this._event_seq = 0;
    this.revision = st.revision;
    var ck = Object.keys(st.counters);
    for (var i = 0; i < ck.length; i++) this[ck[i]] = st.counters[ck[i]];
  };

  AttackHitSystem.prototype.import_snapshot = function (snapshot) {
    var st;
    try { st = this._validate_snapshot(snapshot); }
    catch (exc) {
      if (exc instanceof AttackHitError) return fail("invalid_snapshot", { field: exc.field });
      throw exc;
    }
    this._apply_snapshot_state(st);
    return { ok: true, revision: this.revision, attack_defs: this._defs.size, attacks: this._attacks.size };
  };

  AttackHitSystem.prototype.reconcile_prediction = function (serverSnapshot, pendingFrames, options) {
    var st;
    try { st = this._validate_snapshot(serverSnapshot); }
    catch (exc) {
      if (exc instanceof AttackHitError) return fail("invalid_snapshot", { field: exc.field });
      throw exc;
    }
    var collectEvents = true;
    if (options !== null && options !== undefined) {
      if (!isDict(options)) return fail("invalid_argument", { field: "options" });
      var ok = Object.keys(options);
      for (var oi = 0; oi < ok.length; oi++) {
        if (ok[oi] !== "collect_events") return fail("invalid_argument", { field: "options." + ok[oi] });
      }
      if (hasOwn.call(options, "collect_events")) {
        if (!isBool(options.collect_events)) return fail("invalid_argument", { field: "options.collect_events" });
        collectEvents = options.collect_events;
      }
    }
    if (!Array.isArray(pendingFrames)) return fail("invalid_argument", { field: "pending_frames" });
    for (var fi = 0; fi < pendingFrames.length; fi++) {
      var fr = pendingFrames[fi], f = "pending_frames[" + fi + "]";
      if (!isDict(fr)) return fail("invalid_argument", { field: f });
      var fk = Object.keys(fr);
      for (var ki = 0; ki < fk.length; ki++) {
        if (fk[ki] !== "dt" && fk[ki] !== "targets" && fk[ki] !== "blockers") {
          return fail("invalid_argument", { field: f + "." + fk[ki] });
        }
      }
      var dt = fr.dt;
      if (!isNumber(dt) || dt < 0 || dt > 60) return fail("invalid_dt", { field: f + ".dt" });
      try { normTargets(fr.targets, st.config.default_hurtbox_radius); }
      catch (e) {
        if (e instanceof AttackHitError) return fail(e.code, { field: f + ".targets" });
        throw e;
      }
      try { normBlockers(fr.blockers); }
      catch (e2) {
        if (e2 instanceof AttackHitError) return fail("invalid_blocker", { field: f + ".blockers" });
        throw e2;
      }
    }
    var serverRev = st.revision;
    this._apply_snapshot_state(st);
    var allHits = [];
    for (var r = 0; r < pendingFrames.length; r++) {
      var frame = pendingFrames[r];
      var res = this.tick(frame.dt, frame.targets, frame.blockers);
      if (!Array.isArray(res)) return res;
      for (var h = 0; h < res.length; h++) allHits.push(res[h]);
    }
    this.reconciles_total += 1;
    this.replay_frames_total += pendingFrames.length;
    var replayEvents = collectEvents ? clone(this._events) : [];
    return {
      ok: true, frames_replayed: pendingFrames.length, hits: clone(allHits),
      replay_events: replayEvents, revision: this.revision,
      server_revision: serverRev, attacks: this._attacks.size
    };
  };

  AttackHitSystem.prototype.reset_runtime = function () {
    this._attacks = new Map();
    this._attack_order = [];
    this._next_attack_seq = 1;
    this._events = [];
    this._event_seq = 0;
    this.revision = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
    this.total_events = 0;
    this.dropped_events = 0;
    this.attacks_started = 0;
    this.hits_total = 0;
    this.attacks_stopped = 0;
    this.attacks_ended = 0;
    this.split_children_spawned = 0;
    this.blocked_stops = 0;
    this.reconciles_total = 0;
    this.replay_frames_total = 0;
    return { ok: true, revision: this.revision };
  };

  AttackHitSystem.prototype.reset = function () {
    this._defs = new Map();
    this._def_order = [];
    return this.reset_runtime();
  };

  // camelCase method aliases
  AttackHitSystem.prototype.registerAttackDef = AttackHitSystem.prototype.register_attack_def;
  AttackHitSystem.prototype.getAttackDef = AttackHitSystem.prototype.get_attack_def;
  AttackHitSystem.prototype.listAttackDefs = AttackHitSystem.prototype.list_attack_defs;
  AttackHitSystem.prototype.hasAttackDef = AttackHitSystem.prototype.has_attack_def;
  AttackHitSystem.prototype.removeAttackDef = AttackHitSystem.prototype.remove_attack_def;
  AttackHitSystem.prototype.startAttack = AttackHitSystem.prototype.start_attack;
  AttackHitSystem.prototype.hasAttack = AttackHitSystem.prototype.has_attack;
  AttackHitSystem.prototype.listAttacks = AttackHitSystem.prototype.list_attacks;
  AttackHitSystem.prototype.getAttackView = AttackHitSystem.prototype.get_attack_view;
  AttackHitSystem.prototype.setAttackActive = AttackHitSystem.prototype.set_attack_active;
  AttackHitSystem.prototype.setAttackPosition = AttackHitSystem.prototype.set_attack_position;
  AttackHitSystem.prototype.endAttack = AttackHitSystem.prototype.end_attack;
  AttackHitSystem.prototype.endAttacksBySource = AttackHitSystem.prototype.end_attacks_by_source;
  AttackHitSystem.prototype.getSummary = AttackHitSystem.prototype.get_summary;
  AttackHitSystem.prototype.getView = AttackHitSystem.prototype.get_view;
  AttackHitSystem.prototype.drainEvents = AttackHitSystem.prototype.drain_events;
  AttackHitSystem.prototype.queryHits = AttackHitSystem.prototype.query_hits;
  AttackHitSystem.prototype.resetRuntime = AttackHitSystem.prototype.reset_runtime;
  AttackHitSystem.prototype.exportSnapshot = AttackHitSystem.prototype.export_snapshot;
  AttackHitSystem.prototype.importSnapshot = AttackHitSystem.prototype.import_snapshot;
  AttackHitSystem.prototype.reconcilePrediction = AttackHitSystem.prototype.reconcile_prediction;

  function createAttackHitSystem(config) {
    return new AttackHitSystem(config);
  }

  // ------------------------------------------------------------ demo（双核对拍）
  function hitBrief(h) {
    return {
      target_id: h.target_id,
      target_hurtbox_id: h.target_hurtbox_id,
      hit_order: h.hit_order,
      target_hit_count: h.target_hit_count,
      repeat: h.repeat,
      distance: h.distance
    };
  }

  function demoRun() {
    var sys = createAttackHitSystem();
    var defs = createDefaultAttackDefs();
    for (var di = 0; di < defs.length; di++) sys.register_attack_def(defs[di]);
    var targets = [
      { id: "c1", team: "enemy", x: 34.0, y: 0.0, hurtboxes: [{ id: "body", type: "circle", radius: 12.0 }] },
      { id: "c2", team: "enemy", x: 34.0, y: 30.0, hurtboxes: [{ id: "body", type: "circle", radius: 12.0 }] },
      { id: "c3", team: "enemy", x: 72.0, y: 0.0, hurtboxes: [{ id: "body", type: "rect", width: 24.0, height: 24.0 }] },
      { id: "ally", team: "hero", x: 34.0, y: -30.0, hurtboxes: [{ id: "body", type: "circle", radius: 12.0 }] },
      { id: "hero", team: "hero", x: 0.0, y: 0.0 }
    ];
    var out = { defs: [], scenarios: {} };
    for (var d = 0; d < defs.length; d++) out.defs.push(defs[d].id);
    function scenario(name, defId, initExtra, ticks) {
      var init = {
        attack_id: name, def_id: defId,
        source: { id: "hero", x: 0.0, y: 0.0, team: "hero" },
        direction_deg: 0.0
      };
      var keys = Object.keys(initExtra);
      for (var k = 0; k < keys.length; k++) init[keys[k]] = initExtra[keys[k]];
      var st = sys.start_attack(init);
      var hits = [];
      for (var t = 0; t < ticks.length; t++) {
        var res = sys.tick(ticks[t], targets);
        if (!Array.isArray(res)) {
          hits.push({ error: res.error });
        } else {
          for (var h = 0; h < res.length; h++) hits.push(hitBrief(res[h]));
        }
      }
      var evs = sys.drain_events();
      var evTypes = [];
      for (var e = 0; e < evs.length; e++) evTypes.push(evs[e].type);
      out.scenarios[name] = { started: !!st.ok, hits: hits, events: evTypes };
      if (sys.has_attack(name)) {
        sys.end_attack(name, "demo_cleanup");
        sys.drain_events();
      }
    }
    scenario("sector", "melee_slash_sector", { position: { x: 0.0, y: 0.0 } }, [0.01]);
    scenario("circle", "aoe_circle", { position: { x: 34.0, y: 0.0 } }, [0.01]);
    scenario("rect", "aoe_rect", { position: { x: 34.0, y: 0.0 } }, [0.01]);
    scenario("capsule", "melee_thrust_capsule", { position: { x: 0.0, y: 0.0 } }, [0.01]);
    scenario("arrow", "arrow_linear", { position: { x: 0.0, y: 0.0 } }, [0.05]);
    scenario("pierce", "piercing_bolt", { position: { x: 0.0, y: 0.0 } }, [0.05, 0.04, 0.03, 0.02]);
    var whirl = [];
    for (var w = 0; w < 20; w++) whirl.push(0.05);
    scenario("whirlwind", "whirlwind_multi", { position: { x: 0.0, y: 0.0 } }, whirl);
    var sum = sys.get_summary();
    out.summary = {
      attack_defs: sum.attack_defs, active_attacks: sum.active_attacks,
      attacks_started: sum.attacks_started, hits_total: sum.hits_total,
      attacks_stopped: sum.attacks_stopped, attacks_ended: sum.attacks_ended,
      total_events: sum.total_events, dropped_events: sum.dropped_events,
      revision: sum.revision
    };

    // ---- P1 场景（v0.2.0）----
    var p1sys = createAttackHitSystem();
    var p1reg = function (d) {
      var r = p1sys.register_attack_def(d);
      if (!r.ok) throw new Error("p1 def register failed: " + d.id);
    };
    var p1cleanup = function (aid) {
      if (p1sys.has_attack(aid)) {
        p1sys.end_attack(aid, "demo_cleanup");
        p1sys.drain_events();
      }
    };
    var p1 = {};
    // 1) 3D 球形
    p1reg({ id: "p1_sphere", shape: { type: "sphere", radius: 8.0 },
      motion: { mode: "static" }, payload: { damage: 1 } });
    var stP1 = p1sys.start_attack({ attack_id: "p1_sph", def_id: "p1_sphere",
      source: { id: "hero", x: 0.0, y: 0.0, team: "hero" },
      position: { x: 0.0, y: 0.0, z: 10.0 }, direction_deg: 0.0 });
    var t3d = [
      { id: "t3d_a", team: "enemy", x: 0.0, y: 0.0, z: 14.0,
        hurtboxes: [{ id: "body", type: "sphere", radius: 5.0 }] },
      { id: "t3d_b", team: "enemy", x: 0.0, y: 0.0, z: 25.0,
        hurtboxes: [{ id: "body", type: "circle", radius: 5.0 }] },
      { id: "t3d_c", team: "enemy", x: 0.0, y: 0.0, z: 0.0 }
    ];
    var hitsP1 = p1sys.tick(0.01, t3d);
    var evsP1 = p1sys.drain_events();
    p1["3d_sphere"] = { started: !!stP1.ok, hits: hitsP1.map(hitBrief),
      hit_dimensions: hitsP1.map(function (h) { return h.dimension === undefined ? null : h.dimension; }),
      events: evsP1.map(function (e) { return e.type; }) };
    p1cleanup("p1_sph");

    // 2) 3D 胶囊
    p1reg({ id: "p1_cap", shape: { type: "capsule3d", length: 20.0, radius: 5.0 },
      motion: { mode: "linear", speed: 10.0 }, lifetime_seconds: 5.0,
      max_distance: 100.0, payload: { damage: 2 } });
    stP1 = p1sys.start_attack({ attack_id: "p1_caps", def_id: "p1_cap",
      source: { id: "hero", x: 0.0, y: 0.0, team: "hero" },
      position: { x: 0.0, y: 0.0, z: 10.0 }, direction_deg: 0.0, elevation_deg: -30.0 });
    var tCap = [
      { id: "cap_hit", team: "enemy", x: 10.0, y: 0.0, z: 7.0,
        hurtboxes: [{ id: "body", type: "sphere", radius: 3.0 }] },
      { id: "cap_miss", team: "enemy", x: 10.0, y: 0.0, z: 30.0,
        hurtboxes: [{ id: "body", type: "sphere", radius: 3.0 }] }
    ];
    hitsP1 = p1sys.tick(1.0, tCap);
    evsP1 = p1sys.drain_events();
    p1["3d_capsule"] = { started: !!stP1.ok, hits: hitsP1.map(hitBrief),
      events: evsP1.map(function (e) { return e.type; }) };
    p1cleanup("p1_caps");

    // 3) 子母弹分裂
    p1reg({ id: "split_child", shape: { type: "circle", radius: 4.0 },
      motion: { mode: "linear", speed: 10.0 }, lifetime_seconds: 2.0,
      max_distance: 40.0, payload: { damage: 1 } });
    p1reg({ id: "split_parent", shape: { type: "circle", radius: 15.0 },
      motion: { mode: "static" }, stop_on_first_hit: true, payload: { damage: 7 },
      split: { trigger: "on_hit", spawn_at: "hit_point", inherit_payload: true,
        children: [{ def_id: "split_child", angle_offset_deg: -20.0 },
          { def_id: "split_child", angle_offset_deg: 20.0 }] } });
    stP1 = p1sys.start_attack({ attack_id: "p1_spl", def_id: "split_parent",
      source: { id: "hero", x: 0.0, y: 0.0, team: "hero" },
      position: { x: 0.0, y: 0.0 }, direction_deg: 0.0 });
    var tSpl = [{ id: "sp_t", team: "enemy", x: 20.0, y: 0.0,
      hurtboxes: [{ id: "body", type: "circle", radius: 5.0 }] }];
    var hitsSpl = [];
    var dts = [0.01, 0.1];
    for (var sd = 0; sd < dts.length; sd++) {
      var resSpl = p1sys.tick(dts[sd], tSpl);
      if (Array.isArray(resSpl)) for (var sh = 0; sh < resSpl.length; sh++) hitsSpl.push(hitBrief(resSpl[sh]));
    }
    evsP1 = p1sys.drain_events();
    p1["split"] = { started: !!stP1.ok, hits: hitsSpl,
      events: evsP1.map(function (e) { return e.type; }),
      active_after: p1sys.get_summary().active_attacks };
    p1sys.end_attacks_by_source("hero", "demo_cleanup");
    p1sys.drain_events();

    // 4) 场景阻挡
    p1reg({ id: "block_bolt", shape: { type: "circle", radius: 3.0 },
      motion: { mode: "linear", speed: 20.0 }, lifetime_seconds: 5.0,
      max_distance: 100.0, payload: { damage: 5 } });
    stP1 = p1sys.start_attack({ attack_id: "p1_blk", def_id: "block_bolt",
      source: { id: "hero", x: 0.0, y: 0.0, team: "hero" },
      position: { x: 0.0, y: 0.0 }, direction_deg: 0.0, payload: { damage: 5 } });
    var tBlk = [
      { id: "before_wall", team: "enemy", x: 11.0, y: 0.0,
        hurtboxes: [{ id: "body", type: "circle", radius: 4.0 }] },
      { id: "behind_wall", team: "enemy", x: 25.0, y: 0.0,
        hurtboxes: [{ id: "body", type: "circle", radius: 4.0 }] }
    ];
    var wall = [{ id: "wall", type: "rect", x: 15.0, y: 0.0, width: 4.0, height: 60.0 }];
    hitsP1 = p1sys.tick(1.0, tBlk, wall);
    evsP1 = p1sys.drain_events();
    p1["blocked"] = { started: !!stP1.ok, hits: hitsP1.map(hitBrief),
      events: evsP1.map(function (e) { return e.type; }) };
    p1cleanup("p1_blk");

    // 5) 服务端预测补偿
    var arrowDef = null;
    for (var dd = 0; dd < defs.length; dd++) if (defs[dd].id === "arrow_linear") arrowDef = defs[dd];
    var srv = createAttackHitSystem();
    var pred = createAttackHitSystem();
    srv.register_attack_def(arrowDef);
    pred.register_attack_def(arrowDef);
    var initRec = { attack_id: "rec_1", def_id: "arrow_linear",
      source: { id: "hero", x: 0.0, y: 0.0, team: "hero" },
      position: { x: 0.0, y: 0.0 }, direction_deg: 0.0 };
    pred.start_attack(initRec);
    srv.start_attack(initRec);
    srv.tick(0.05, []);
    var snap = srv.export_snapshot();
    var tRec = [{ id: "rec_t", team: "enemy", x: 45.0, y: 0.0,
      hurtboxes: [{ id: "body", type: "circle", radius: 5.0 }] }];
    var rec = pred.reconcile_prediction(snap, [{ dt: 0.05, targets: tRec }], { collect_events: true });
    p1["reconcile"] = { ok: !!rec.ok, frames_replayed: rec.frames_replayed,
      hits: rec.hits.map(hitBrief),
      events: rec.replay_events.map(function (e) { return e.type; }),
      revision: rec.revision, server_revision: rec.server_revision, attacks: rec.attacks };
    var p1sum = p1sys.get_summary();
    var p1keys = ["attacks_started", "hits_total", "attacks_stopped", "attacks_ended",
      "split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total"];
    p1.summary = {};
    for (var pk = 0; pk < p1keys.length; pk++) p1.summary[p1keys[pk]] = p1sum[p1keys[pk]];
    out.p1_scenarios = p1;
    return out;
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, REQUIRES: REQUIRES, CONFIG_SCHEMA: CONFIG_SCHEMA,
    VIEW_SCHEMA: VIEW_SCHEMA, SNAPSHOT_SCHEMA: SNAPSHOT_SCHEMA, SHAPE_TYPES: SHAPE_TYPES,
    HURTBOX_TYPES: HURTBOX_TYPES, SHAPE_TYPES_3D: SHAPE_TYPES_3D,
    SPLIT_TRIGGERS: SPLIT_TRIGGERS, SPLIT_SPAWN_AT: SPLIT_SPAWN_AT, BLOCKER_TYPES: BLOCKER_TYPES,
    MOTION_MODES: MOTION_MODES, FACTIONS: FACTIONS, EVENT_TYPES: EVENT_TYPES,
    FAIL_REASONS: FAIL_REASONS, DEFAULT_CONFIG: DEFAULT_CONFIG,
    AttackHitError: AttackHitError, AttackHitSystem: AttackHitSystem,
    create_attack_hit_system: createAttackHitSystem, createAttackHitSystem: createAttackHitSystem,
    create_default_attack_defs: createDefaultAttackDefs, createDefaultAttackDefs: createDefaultAttackDefs,
    demo_run: demoRun, demoRun: demoRun
  };
});