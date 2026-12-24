/*
 * GM020 怪物感知与行为（巡逻、警戒、主动被动、追击与脱战通用模板）· v0.3.0 标准核心（JS）
 * 接口：enemy.behavior / enemy.behavior.view（IF-063 / IF-064）
 * P1：视锥视野 + 视线遮挡槽 + 仇恨表 + 群体呼叫 + 听觉潜行 + 搜索调查 +
 *     目标优先级槽 + 快照导入导出 + Boss 阶段切档案 + 巡逻路点事件 + 寻路槽。
 * 纯数据 2D 行为决策内核；零 DOM / Canvas / 文件 / 网络 / 真实时钟 / 随机数 / 寻路 / 碰撞。
 * 与 standard/python/main.py 双核同口径；运行期错误统一返回 {ok:false,error,...}。
 * JS 侧同时暴露 snake_case 与 camelCase 方法别名。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GM020 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:enemy-behavior";
  var MODULE_CODE = "GM020";
  var MODULE_NAME = "怪物感知与行为（巡逻、警戒、主动被动、追击与脱战通用模板）";
  var VERSION = "0.3.0";
  var PROVIDES = ["enemy.behavior", "enemy.behavior.view"];
  var REQUIRES = [];
  var CONFIG_SCHEMA = "gameplug.enemy_behavior_config/1.0";
  var VIEW_SCHEMA = "gameplug.enemy_behavior_view/1.0";
  var SNAPSHOT_SCHEMA = "gameplug.enemy_behavior_snapshot/1.0";
  var STATES = ["idle", "alert", "patrol", "investigate", "search", "chase", "return", "dead"];
  var INITIATIVES = ["active", "passive"];
  var PATROL_MODES = ["none", "radius", "route"];
  var PATROL_LOOPS = ["pingpong", "loop"];
  var PERCEPTION_SHAPES = ["circle", "cone"];
  var TARGET_SELECTOR_MODES = ["nearest", "lowest_hp", "highest_threat", "tag_priority"];
  var EVENT_TYPES = [
    "state_changed", "alerted", "target_acquired", "target_lost",
    "provoked", "leash_exceeded", "return_started", "home_reached",
    "threat_changed", "call_for_help",
    "noise_heard", "search_started", "search_finished",
    "patrol_waypoint_reached", "profile_switched"
  ];
  var FAIL_REASONS = [
    "invalid_config", "invalid_profile", "duplicate_profile", "unknown_profile",
    "profile_limit_reached", "invalid_behavior", "behavior_exists", "unknown_behavior",
    "invalid_position", "invalid_target", "invalid_dt", "behavior_dead",
    "invalid_legacy_definition", "behavior_limit_reached",
    "invalid_facing", "invalid_los_provider", "invalid_threat",
    "invalid_selector", "invalid_snapshot", "invalid_phase_tag", "invalid_path_provider"
  ];
  var DEFAULT_CONFIG = {
    schema: CONFIG_SCHEMA,
    max_profiles: 64,
    max_behaviors: 512,
    max_events: 512,
    arrive_epsilon: 2.0,
    strict_unknown_fields: true
  };
  var CONFIG_KEYS = ["schema", "max_profiles", "max_behaviors", "max_events",
    "arrive_epsilon", "strict_unknown_fields"];
  var PROFILE_KEYS = ["id", "name", "initiative", "alert_radius", "chase_radius", "leash_radius",
    "attack_range", "alert_delay", "forget_delay", "provoke_on_damage",
    "team", "patrol", "perception", "threat_table", "social_aggro",
    "search", "target_selector", "phase_tag", "tags", "meta"];
  var PATROL_KEYS = ["mode", "radius", "route", "loop", "wait_seconds", "start_index"];
  var ROUTE_POINT_KEYS = ["x", "y", "wait_seconds"];
  var PERCEPTION_KEYS = ["shape", "fov_degrees", "requires_los", "hearing_radius"];
  var THREAT_TABLE_KEYS = ["enabled", "decay_per_second", "switch_ratio", "max_entries"];
  var SOCIAL_AGGRO_KEYS = ["enabled", "radius"];
  var SEARCH_KEYS = ["enabled", "duration"];
  var SELECTOR_KEYS = ["mode", "tag_order"];
  var SNAPSHOT_BEHAVIOR_KEYS = [
    "id", "profile_id", "home", "position", "facing", "state",
    "target_id", "alert_target_id", "last_known_position", "threat_table",
    "help_called_for", "alert_remaining", "lost_elapsed", "wait_remaining",
    "search_remaining", "patrol_index", "patrol_dir", "patrol_goal",
    "patrol_reached", "noticed_target_id", "heard_target_id", "phase_tag",
    "selector_override", "revision", "tick_count", "meta", "last_decision"
  ];
  var INIT_KEYS = ["id", "profile_id", "home", "position", "facing", "meta"];
  var POSITION_KEYS = ["x", "y"];
  var FACING_KEYS = ["x", "y"];
  var EPS = 1e-9;
  var hasOwn = Object.prototype.hasOwnProperty;

  function EnemyBehaviorError(code, field, detail) {
    this.name = "EnemyBehaviorError";
    this.code = code;
    this.field = field || null;
    this.detail = detail || null;
    var msg = code;
    if (this.field) msg += " (" + this.field + ")";
    if (this.detail) msg += ": " + this.detail;
    this.message = msg;
    if (Error.captureStackTrace) Error.captureStackTrace(this, EnemyBehaviorError);
    else this.stack = new Error(msg).stack;
  }
  EnemyBehaviorError.prototype = Object.create(Error.prototype);
  EnemyBehaviorError.prototype.constructor = EnemyBehaviorError;
  EnemyBehaviorError.prototype.to_dict = function () {
    var out = { ok: false, error: this.code };
    if (this.field) out.field = this.field;
    if (this.detail) out.message = this.detail;
    return out;
  };
  EnemyBehaviorError.prototype.toJSON = EnemyBehaviorError.prototype.to_dict;

  function isDict(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function isBool(v) { return typeof v === "boolean"; }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function isInt(v) { return isNum(v) && Math.floor(v) === v; }
  function isStr(v) { return typeof v === "string" && v.trim().length > 0; }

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

  function fail(code, field, message) {
    var out = { ok: false, error: code };
    if (field !== null && field !== undefined) out.field = field;
    if (message !== null && message !== undefined) out.message = message;
    return out;
  }

  function r6(v) {
    if (v === null || v === undefined) return null;
    var x = Math.round(Number(v) * 1000000) / 1000000;
    if (x === 0) x = 0;
    return x;
  }
  function dist(a, b) {
    return Math.sqrt(Math.pow(Number(a.x) - Number(b.x), 2) + Math.pow(Number(a.y) - Number(b.y), 2));
  }
  function isErrObject(v) {
    return isDict(v) && v.ok === false && typeof v.error === "string";
  }

  function normTarget(raw) {
    if (!isDict(raw)) return { target: null, err: fail("invalid_target", "targets", "target must be object") };
    if (!isStr(raw.id)) return { target: null, err: fail("invalid_target", "target.id", "id must be non-empty string") };
    if (!isNum(raw.x) || !isNum(raw.y)) {
      return { target: null, err: fail("invalid_target", "target.x/y", "x and y must be finite numbers") };
    }
    var alive = raw.alive === undefined ? true : raw.alive;
    if (!isBool(alive)) return { target: null, err: fail("invalid_target", "target.alive", "alive must be boolean") };
    var team = raw.team;
    if (team !== undefined && team !== null && typeof team !== "string") {
      return { target: null, err: fail("invalid_target", "target.team", "team must be string or null") };
    }
    if (team === "") team = null;
    var meta = raw.meta === undefined ? {} : raw.meta;
    if (meta === null) meta = {};
    if (!isDict(meta)) return { target: null, err: fail("invalid_target", "target.meta", "meta must be object") };
    var stealth = raw.stealth === undefined ? 0.0 : raw.stealth;
    if (!isNum(stealth) || stealth < 0) {
      return { target: null, err: fail("invalid_target", "target.stealth", "stealth must be finite number >= 0") };
    }
    var noiseLevel = raw.noise_level === undefined ? 0.0 : raw.noise_level;
    if (!isNum(noiseLevel) || noiseLevel < 0) {
      return { target: null, err: fail("invalid_target", "target.noise_level", "noise_level must be finite number >= 0") };
    }
    var tags = raw.tags === undefined ? [] : raw.tags;
    if (!Array.isArray(tags)) return { target: null, err: fail("invalid_target", "target.tags", "tags must be array of strings") };
    for (var ti = 0; ti < tags.length; ti++) {
      if (typeof tags[ti] !== "string") {
        return { target: null, err: fail("invalid_target", "target.tags", "tags must be array of strings") };
      }
    }
    var priority = raw.priority === undefined ? 0.0 : raw.priority;
    if (!isNum(priority)) return { target: null, err: fail("invalid_target", "target.priority", "priority must be finite number") };
    var hp = raw.hp === undefined ? null : raw.hp;
    if (hp !== null && (!isNum(hp) || hp < 0)) {
      return { target: null, err: fail("invalid_target", "target.hp", "hp must be finite number >= 0 or null") };
    }
    return {
      target: {
        id: raw.id, x: Number(raw.x), y: Number(raw.y), alive: alive, team: team,
        meta: clone(meta), stealth: Number(stealth), noise_level: Number(noiseLevel),
        tags: tags.slice(), priority: Number(priority), hp: hp === null ? null : Number(hp)
      },
      err: null
    };
  }

  function normalizeTargets(targets) {
    if (targets === undefined || targets === null) return { targets: [], err: null };
    if (!Array.isArray(targets)) return { targets: null, err: fail("invalid_target", "targets", "targets must be array") };
    var out = [], seen = {};
    for (var i = 0; i < targets.length; i++) {
      var r = normTarget(targets[i]);
      if (r.err) return { targets: null, err: r.err };
      if (hasOwn.call(seen, r.target.id)) {
        return { targets: null, err: fail("invalid_target", "targets[" + i + "].id", "duplicate target id") };
      }
      seen[r.target.id] = true;
      out.push(r.target);
    }
    return { targets: out, err: null };
  }

  function validatePosition(raw, field) {
    field = field || "position";
    if (!isDict(raw)) return { position: null, err: fail("invalid_position", field, "position must be object") };
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (POSITION_KEYS.indexOf(keys[i]) < 0) {
        return { position: null, err: fail("invalid_position", field + "." + keys[i], "unknown field") };
      }
    }
    if (!isNum(raw.x) || !isNum(raw.y)) {
      return { position: null, err: fail("invalid_position", field, "x and y must be finite numbers") };
    }
    return { position: { x: Number(raw.x), y: Number(raw.y) }, err: null };
  }

  function normFacing(raw, field) {
    field = field || "facing";
    if (!isDict(raw)) return { facing: null, err: fail("invalid_facing", field, "facing must be object with x/y") };
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (FACING_KEYS.indexOf(keys[i]) < 0) return { facing: null, err: fail("invalid_facing", field + "." + keys[i], "unknown field") };
    }
    if (!isNum(raw.x) || !isNum(raw.y)) {
      return { facing: null, err: fail("invalid_facing", field, "x and y must be finite numbers") };
    }
    var ln = Math.sqrt(raw.x * raw.x + raw.y * raw.y);
    if (ln <= EPS) return { facing: null, err: fail("invalid_facing", field, "facing vector must be non-zero") };
    return { facing: { x: Number(raw.x) / ln, y: Number(raw.y) / ln }, err: null };
  }

  function validateConfig(raw) {
    if (raw === undefined || raw === null) return { config: clone(DEFAULT_CONFIG), err: null };
    if (!isDict(raw)) return { config: null, err: fail("invalid_config", "config", "config must be object") };
    var strict = raw.strict_unknown_fields === undefined ? DEFAULT_CONFIG.strict_unknown_fields : raw.strict_unknown_fields;
    if (!isBool(strict)) throw new EnemyBehaviorError("invalid_config", "strict_unknown_fields", "must be boolean");
    if (strict) {
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i++) {
        if (CONFIG_KEYS.indexOf(keys[i]) < 0) return { config: null, err: fail("invalid_config", keys[i], "unknown config field") };
      }
    }
    var cfg = clone(DEFAULT_CONFIG);
    if (raw.schema !== undefined) {
      if (raw.schema !== CONFIG_SCHEMA) return { config: null, err: fail("invalid_config", "schema", "must be " + CONFIG_SCHEMA) };
      cfg.schema = CONFIG_SCHEMA;
    }
    var intKeys = ["max_profiles", "max_behaviors", "max_events"];
    for (var j = 0; j < intKeys.length; j++) {
      var k = intKeys[j];
      if (raw[k] !== undefined) {
        if (!isInt(raw[k]) || raw[k] <= 0) return { config: null, err: fail("invalid_config", k, "must be positive integer") };
        cfg[k] = raw[k];
      }
    }
    if (raw.arrive_epsilon !== undefined) {
      if (!isNum(raw.arrive_epsilon) || raw.arrive_epsilon <= 0) {
        return { config: null, err: fail("invalid_config", "arrive_epsilon", "must be positive number") };
      }
      cfg.arrive_epsilon = Number(raw.arrive_epsilon);
    }
    cfg.strict_unknown_fields = strict;
    return { config: cfg, err: null };
  }

  function normalizeSelector(raw, field, code) {
    field = field || "target_selector";
    code = code || "invalid_profile";
    if (typeof raw === "string") raw = { mode: raw };
    if (!isDict(raw)) return { selector: null, err: fail(code, field, "selector must be mode string or object") };
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (SELECTOR_KEYS.indexOf(keys[i]) < 0) {
        return { selector: null, err: fail(code, field + "." + keys[i], "unknown selector field") };
      }
    }
    var mode = raw.mode;
    if (TARGET_SELECTOR_MODES.indexOf(mode) < 0) {
      return { selector: null, err: fail(code, field + ".mode", "must be nearest/lowest_hp/highest_threat/tag_priority") };
    }
    var tagRaw = raw.tag_order === undefined ? [] : raw.tag_order;
    if (!Array.isArray(tagRaw)) {
      return { selector: null, err: fail(code, field + ".tag_order", "must be array of non-empty strings") };
    }
    for (var j = 0; j < tagRaw.length; j++) {
      if (typeof tagRaw[j] !== "string" || tagRaw[j].trim().length === 0) {
        return { selector: null, err: fail(code, field + ".tag_order", "must be array of non-empty strings") };
      }
    }
    if (mode === "tag_priority" && tagRaw.length === 0) {
      return { selector: null, err: fail(code, field + ".tag_order", "tag_priority requires non-empty tag_order") };
    }
    return { selector: { mode: mode, tag_order: tagRaw.slice() }, err: null };
  }

  function normalizeProfile(raw, strict) {
    if (!isDict(raw)) return { profile: null, err: fail("invalid_profile", "profile", "profile must be object") };
    if (strict) {
      var keys = Object.keys(raw);
      for (var k0 = 0; k0 < keys.length; k0++) {
        if (PROFILE_KEYS.indexOf(keys[k0]) < 0) return { profile: null, err: fail("invalid_profile", keys[k0], "unknown profile field") };
      }
    }
    if (!isStr(raw.id)) return { profile: null, err: fail("invalid_profile", "id", "id must be non-empty string") };
    var name = raw.name === undefined ? "" : raw.name;
    if (typeof name !== "string") return { profile: null, err: fail("invalid_profile", "name", "name must be string") };
    var initiative = raw.initiative === undefined ? "active" : raw.initiative;
    if (INITIATIVES.indexOf(initiative) < 0) return { profile: null, err: fail("invalid_profile", "initiative", "must be active or passive") };
    if (!isNum(raw.alert_radius) || raw.alert_radius <= 0) {
      return { profile: null, err: fail("invalid_profile", "alert_radius", "must be finite number > 0") };
    }
    var alertRadius = Number(raw.alert_radius);
    var chaseRadius;
    if (raw.chase_radius !== undefined && raw.chase_radius !== null) {
      if (!isNum(raw.chase_radius)) return { profile: null, err: fail("invalid_profile", "chase_radius", "must be finite number") };
      if (raw.chase_radius < alertRadius - EPS) return { profile: null, err: fail("invalid_profile", "chase_radius", "must be >= alert_radius") };
      chaseRadius = Number(raw.chase_radius);
    } else chaseRadius = alertRadius * 1.5;
    var leashRadius;
    if (raw.leash_radius !== undefined && raw.leash_radius !== null) {
      if (!isNum(raw.leash_radius)) return { profile: null, err: fail("invalid_profile", "leash_radius", "must be finite number") };
      if (raw.leash_radius < alertRadius - EPS) return { profile: null, err: fail("invalid_profile", "leash_radius", "must be >= alert_radius") };
      leashRadius = Number(raw.leash_radius);
    } else leashRadius = null;
    var attackRange;
    if (raw.attack_range !== undefined && raw.attack_range !== null) {
      if (!isNum(raw.attack_range) || raw.attack_range <= 0) {
        return { profile: null, err: fail("invalid_profile", "attack_range", "must be finite number > 0") };
      }
      attackRange = Number(raw.attack_range);
    } else attackRange = null;
    var ad = raw.alert_delay === undefined ? 0.0 : raw.alert_delay;
    if (!isNum(ad) || ad < 0) return { profile: null, err: fail("invalid_profile", "alert_delay", "must be finite number >= 0") };
    var fd = raw.forget_delay === undefined ? 0.0 : raw.forget_delay;
    if (!isNum(fd) || fd < 0) return { profile: null, err: fail("invalid_profile", "forget_delay", "must be finite number >= 0") };
    var provoke = raw.provoke_on_damage === undefined ? true : raw.provoke_on_damage;
    if (!isBool(provoke)) return { profile: null, err: fail("invalid_profile", "provoke_on_damage", "must be boolean") };
    var team = raw.team;
    if (team !== undefined && team !== null && typeof team !== "string") {
      return { profile: null, err: fail("invalid_profile", "team", "must be string or null") };
    }
    if (team === "") team = null;
    var tags = raw.tags === undefined ? [] : raw.tags;
    if (!Array.isArray(tags)) return { profile: null, err: fail("invalid_profile", "tags", "must be array of strings") };
    for (var ti = 0; ti < tags.length; ti++) {
      if (typeof tags[ti] !== "string") return { profile: null, err: fail("invalid_profile", "tags", "must be array of strings") };
    }
    var meta = raw.meta === undefined ? {} : raw.meta;
    if (meta === null) meta = {};
    if (!isDict(meta)) return { profile: null, err: fail("invalid_profile", "meta", "must be object") };

    var patrolRaw = raw.patrol === undefined || raw.patrol === null ? { mode: "none" } : raw.patrol;
    if (!isDict(patrolRaw)) return { profile: null, err: fail("invalid_profile", "patrol", "must be object") };
    if (strict) {
      var pkeys = Object.keys(patrolRaw);
      for (var pki = 0; pki < pkeys.length; pki++) {
        if (PATROL_KEYS.indexOf(pkeys[pki]) < 0) return { profile: null, err: fail("invalid_profile", "patrol." + pkeys[pki], "unknown patrol field") };
      }
    }
    var mode = patrolRaw.mode === undefined ? "none" : patrolRaw.mode;
    if (PATROL_MODES.indexOf(mode) < 0) return { profile: null, err: fail("invalid_profile", "patrol.mode", "must be none/radius/route") };
    var loop = patrolRaw.loop === undefined ? "pingpong" : patrolRaw.loop;
    if (PATROL_LOOPS.indexOf(loop) < 0) return { profile: null, err: fail("invalid_profile", "patrol.loop", "must be pingpong or loop") };
    var ws = patrolRaw.wait_seconds === undefined ? 0.0 : patrolRaw.wait_seconds;
    if (!isNum(ws) || ws < 0) return { profile: null, err: fail("invalid_profile", "patrol.wait_seconds", "must be finite >= 0") };
    var waitSeconds = Number(ws);
    var radiusRaw = patrolRaw.radius === undefined ? 0.0 : patrolRaw.radius;
    if (!isNum(radiusRaw)) return { profile: null, err: fail("invalid_profile", "patrol.radius", "must be finite number") };
    var radius = Number(radiusRaw);
    var routeRaw = patrolRaw.route === undefined ? [] : patrolRaw.route;
    if (!Array.isArray(routeRaw)) return { profile: null, err: fail("invalid_profile", "patrol.route", "must be array") };
    var startRaw = patrolRaw.start_index === undefined ? 0 : patrolRaw.start_index;
    if (!isInt(startRaw) || startRaw < 0) return { profile: null, err: fail("invalid_profile", "patrol.start_index", "must be integer >= 0") };
    var startIndex = startRaw;

    if (mode === "radius") {
      if (radius <= 0) return { profile: null, err: fail("invalid_profile", "patrol.radius", "radius mode requires radius > 0") };
    } else {
      if (Math.abs(radius) > EPS) return { profile: null, err: fail("invalid_profile", "patrol.radius", "non-radius mode requires radius = 0") };
      radius = 0.0;
    }
    if (mode === "route") {
      if (routeRaw.length === 0) return { profile: null, err: fail("invalid_profile", "patrol.route", "route mode requires non-empty route") };
      if (routeRaw.length > 256) return { profile: null, err: fail("invalid_profile", "patrol.route", "route has more than 256 points") };
    } else {
      if (routeRaw.length !== 0) return { profile: null, err: fail("invalid_profile", "patrol.route", "non-route mode requires empty route") };
    }
    var route = [];
    if (mode === "route") {
      for (var ri = 0; ri < routeRaw.length; ri++) {
        var pt = routeRaw[ri];
        if (!isDict(pt)) return { profile: null, err: fail("invalid_profile", "patrol.route[" + ri + "]", "point must be object") };
        if (strict) {
          var ptkeys = Object.keys(pt);
          for (var ptki = 0; ptki < ptkeys.length; ptki++) {
            if (ROUTE_POINT_KEYS.indexOf(ptkeys[ptki]) < 0) {
              return { profile: null, err: fail("invalid_profile", "patrol.route[" + ri + "]." + ptkeys[ptki], "unknown field") };
            }
          }
        }
        if (!isNum(pt.x) || !isNum(pt.y)) return { profile: null, err: fail("invalid_profile", "patrol.route[" + ri + "]", "x/y must be finite numbers") };
        var pw = pt.wait_seconds === undefined ? waitSeconds : pt.wait_seconds;
        if (!isNum(pw) || pw < 0) return { profile: null, err: fail("invalid_profile", "patrol.route[" + ri + "].wait_seconds", "must be finite >= 0") };
        route.push({ x: Number(pt.x), y: Number(pt.y), wait_seconds: Number(pw) });
      }
    }
    if (mode === "route") {
      if (startIndex >= route.length) return { profile: null, err: fail("invalid_profile", "patrol.start_index", "out of range") };
    } else {
      if (startIndex !== 0) return { profile: null, err: fail("invalid_profile", "patrol.start_index", "non-route mode requires start_index = 0") };
    }

    // ---- P1 视锥视野 / 视线遮挡开关
    var percRaw = raw.perception === undefined || raw.perception === null ? {} : raw.perception;
    if (!isDict(percRaw)) return { profile: null, err: fail("invalid_profile", "perception", "perception must be object") };
    if (strict) {
      var pck = Object.keys(percRaw);
      for (var pi = 0; pi < pck.length; pi++) {
        if (PERCEPTION_KEYS.indexOf(pck[pi]) < 0) return { profile: null, err: fail("invalid_profile", "perception." + pck[pi], "unknown perception field") };
      }
    }
    var shape = percRaw.shape === undefined ? "circle" : percRaw.shape;
    if (PERCEPTION_SHAPES.indexOf(shape) < 0) return { profile: null, err: fail("invalid_profile", "perception.shape", "must be circle or cone") };
    var fovRaw = percRaw.fov_degrees === undefined ? (shape === "circle" ? 360.0 : 120.0) : percRaw.fov_degrees;
    if (!isNum(fovRaw) || fovRaw <= 0 || fovRaw > 360) {
      return { profile: null, err: fail("invalid_profile", "perception.fov_degrees", "must be finite number in (0, 360]") };
    }
    var fovDegrees = shape === "circle" ? 360.0 : Number(fovRaw);
    var losRaw = percRaw.requires_los === undefined ? false : percRaw.requires_los;
    if (!isBool(losRaw)) return { profile: null, err: fail("invalid_profile", "perception.requires_los", "must be boolean") };
    var hrRaw = percRaw.hearing_radius === undefined ? 0.0 : percRaw.hearing_radius;
    if (!isNum(hrRaw) || hrRaw < 0) {
      return { profile: null, err: fail("invalid_profile", "perception.hearing_radius", "must be finite number >= 0") };
    }
    var perception = { shape: shape, fov_degrees: fovDegrees, requires_los: losRaw,
      hearing_radius: Number(hrRaw) };

    // ---- P1 仇恨表
    var ttRaw = raw.threat_table === undefined || raw.threat_table === null ? {} : raw.threat_table;
    if (!isDict(ttRaw)) return { profile: null, err: fail("invalid_profile", "threat_table", "threat_table must be object") };
    if (strict) {
      var ttk = Object.keys(ttRaw);
      for (var ti2 = 0; ti2 < ttk.length; ti2++) {
        if (THREAT_TABLE_KEYS.indexOf(ttk[ti2]) < 0) return { profile: null, err: fail("invalid_profile", "threat_table." + ttk[ti2], "unknown threat_table field") };
      }
    }
    var ttEnabled = ttRaw.enabled === undefined ? false : ttRaw.enabled;
    if (!isBool(ttEnabled)) return { profile: null, err: fail("invalid_profile", "threat_table.enabled", "must be boolean") };
    var ttDecay = ttRaw.decay_per_second === undefined ? 0.0 : ttRaw.decay_per_second;
    if (!isNum(ttDecay) || ttDecay < 0) return { profile: null, err: fail("invalid_profile", "threat_table.decay_per_second", "must be finite number >= 0") };
    var ttRatio = ttRaw.switch_ratio === undefined ? 1.2 : ttRaw.switch_ratio;
    if (!isNum(ttRatio) || ttRatio < 1.0) return { profile: null, err: fail("invalid_profile", "threat_table.switch_ratio", "must be finite number >= 1.0") };
    var ttMax = ttRaw.max_entries === undefined ? 16 : ttRaw.max_entries;
    if (!isInt(ttMax) || ttMax < 1 || ttMax > 256) return { profile: null, err: fail("invalid_profile", "threat_table.max_entries", "must be integer in [1, 256]") };
    var threatTable = { enabled: ttEnabled, decay_per_second: Number(ttDecay), switch_ratio: Number(ttRatio), max_entries: ttMax };

    // ---- P1 群体呼叫
    var saRaw = raw.social_aggro === undefined || raw.social_aggro === null ? {} : raw.social_aggro;
    if (!isDict(saRaw)) return { profile: null, err: fail("invalid_profile", "social_aggro", "social_aggro must be object") };
    if (strict) {
      var sak = Object.keys(saRaw);
      for (var si = 0; si < sak.length; si++) {
        if (SOCIAL_AGGRO_KEYS.indexOf(sak[si]) < 0) return { profile: null, err: fail("invalid_profile", "social_aggro." + sak[si], "unknown social_aggro field") };
      }
    }
    var saEnabled = saRaw.enabled === undefined ? false : saRaw.enabled;
    if (!isBool(saEnabled)) return { profile: null, err: fail("invalid_profile", "social_aggro.enabled", "must be boolean") };
    var saRadius = saRaw.radius === undefined ? 0.0 : saRaw.radius;
    if (!isNum(saRadius) || saRadius < 0) return { profile: null, err: fail("invalid_profile", "social_aggro.radius", "must be finite number >= 0") };
    if (saEnabled && saRadius <= EPS) return { profile: null, err: fail("invalid_profile", "social_aggro.radius", "enabled social_aggro requires radius > 0") };
    var socialAggro = { enabled: saEnabled, radius: Number(saRadius) };

    // ---- P1 搜索调查 / 目标优先级槽 / Boss 阶段标签
    var srRaw = raw.search === undefined || raw.search === null ? {} : raw.search;
    if (!isDict(srRaw)) return { profile: null, err: fail("invalid_profile", "search", "search must be object") };
    if (strict) {
      var srk = Object.keys(srRaw);
      for (var sri = 0; sri < srk.length; sri++) {
        if (SEARCH_KEYS.indexOf(srk[sri]) < 0) return { profile: null, err: fail("invalid_profile", "search." + srk[sri], "unknown search field") };
      }
    }
    var srEnabled = srRaw.enabled === undefined ? false : srRaw.enabled;
    if (!isBool(srEnabled)) return { profile: null, err: fail("invalid_profile", "search.enabled", "must be boolean") };
    var srDuration = srRaw.duration === undefined ? 2.0 : srRaw.duration;
    if (!isNum(srDuration) || srDuration < 0) {
      return { profile: null, err: fail("invalid_profile", "search.duration", "must be finite number >= 0") };
    }
    var searchCfg = { enabled: srEnabled, duration: Number(srDuration) };

    var selRaw = raw.target_selector === undefined || raw.target_selector === null ? { mode: "nearest" } : raw.target_selector;
    var selRes = normalizeSelector(selRaw, "target_selector", "invalid_profile");
    if (selRes.err) return { profile: null, err: selRes.err };
    var selector = selRes.selector;

    var phaseTag = raw.phase_tag === undefined ? null : raw.phase_tag;
    if (phaseTag !== null && !isStr(phaseTag)) {
      return { profile: null, err: fail("invalid_profile", "phase_tag", "phase_tag must be non-empty string or null") };
    }

    var profile = {
      id: raw.id, name: name, initiative: initiative,
      alert_radius: alertRadius, chase_radius: chaseRadius,
      leash_radius: leashRadius, attack_range: attackRange,
      alert_delay: Number(ad), forget_delay: Number(fd),
      provoke_on_damage: provoke, team: team,
      patrol: {
        mode: mode, radius: radius, route: route, loop: loop,
        wait_seconds: waitSeconds, start_index: startIndex
      },
      perception: perception, threat_table: threatTable, social_aggro: socialAggro,
      search: searchCfg, target_selector: selector, phase_tag: phaseTag,
      tags: tags.slice(), meta: clone(meta)
    };
    return { profile: profile, err: null };
  }

  function normalizeInit(raw, strict) {
    if (!isDict(raw)) return { init: null, err: fail("invalid_behavior", "init", "init must be object") };
    if (strict) {
      var keys = Object.keys(raw);
      for (var i = 0; i < keys.length; i++) {
        if (INIT_KEYS.indexOf(keys[i]) < 0) return { init: null, err: fail("invalid_behavior", keys[i], "unknown init field") };
      }
    }
    if (!isStr(raw.id)) return { init: null, err: fail("invalid_behavior", "id", "id must be non-empty string") };
    if (!isStr(raw.profile_id)) return { init: null, err: fail("invalid_behavior", "profile_id", "profile_id must be non-empty string") };
    if (raw.home === undefined) return { init: null, err: fail("invalid_behavior", "home", "home is required") };
    var hr = validatePosition(raw.home, "home");
    if (hr.err) return { init: null, err: hr.err };
    var pos;
    if (raw.position === undefined || raw.position === null) pos = clone(hr.position);
    else {
      var pr = validatePosition(raw.position, "position");
      if (pr.err) return { init: null, err: pr.err };
      pos = pr.position;
    }
    var meta = raw.meta === undefined ? {} : raw.meta;
    if (meta === null) meta = {};
    if (!isDict(meta)) return { init: null, err: fail("invalid_behavior", "meta", "meta must be object") };
    var facing;
    if (raw.facing === undefined || raw.facing === null) facing = { x: 1.0, y: 0.0 };
    else {
      var fr = normFacing(raw.facing, "facing");
      if (fr.err) return { init: null, err: fr.err };
      facing = fr.facing;
    }
    return { init: { id: raw.id, profile_id: raw.profile_id, home: hr.position, position: pos, facing: facing, meta: clone(meta) }, err: null };
  }

  function initialPatrol(profile, home) {
    var pat = profile.patrol;
    if (pat.mode === "none") return { index: 0, dir: 1, goal: null };
    if (pat.mode === "radius") return { index: 0, dir: 1, goal: { x: home.x + pat.radius, y: home.y } };
    var idx = pat.start_index;
    var pt = pat.route[idx];
    return { index: idx, dir: 1, goal: { x: pt.x, y: pt.y } };
  }
  function resumedBase(profile) {
    return profile.patrol.mode !== "none" ? "patrol" : "idle";
  }

  function EnemyBehaviorSystem(config) {
    var cv = validateConfig(config);
    if (cv.err) throw new EnemyBehaviorError(cv.err.error, cv.err.field, cv.err.message);
    this.config = cv.config;
    this._profiles = {};
    this._profile_order = [];
    this._behaviors = {};
    this._behavior_order = [];
    this._events = [];
    this._los_provider = null;
    this._path_provider = null;
    this.revision = 0;
    this.events_total = 0;
    this.dropped_events = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
  }

  // ------------------------------------------------------------ profiles
  EnemyBehaviorSystem.prototype.register_profile = function (raw) {
    var r = normalizeProfile(raw, this.config.strict_unknown_fields);
    if (r.err) return r.err;
    var profile = r.profile;
    if (hasOwn.call(this._profiles, profile.id)) return fail("duplicate_profile", "id", "profile already exists");
    if (this._profile_order.length >= this.config.max_profiles) return fail("profile_limit_reached", "profiles", "profile limit reached");
    this._profiles[profile.id] = profile;
    this._profile_order.push(profile.id);
    this.revision += 1;
    return { ok: true, profile: clone(profile) };
  };
  EnemyBehaviorSystem.prototype.get_profile = function (profileId) {
    if (!hasOwn.call(this._profiles, profileId)) return null;
    return clone(this._profiles[profileId]);
  };
  EnemyBehaviorSystem.prototype.list_profiles = function () {
    var out = [];
    for (var i = 0; i < this._profile_order.length; i++) out.push(clone(this._profiles[this._profile_order[i]]));
    return out;
  };
  EnemyBehaviorSystem.prototype.has_profile = function (profileId) {
    return hasOwn.call(this._profiles, profileId);
  };

  // ------------------------------------------------------------ behaviors
  EnemyBehaviorSystem.prototype.create_behavior = function (raw) {
    var r = normalizeInit(raw, this.config.strict_unknown_fields);
    if (r.err) return r.err;
    var init = r.init;
    if (!hasOwn.call(this._profiles, init.profile_id)) return fail("unknown_profile", "profile_id", "profile not registered");
    if (hasOwn.call(this._behaviors, init.id)) return fail("behavior_exists", "id", "behavior already exists");
    if (this._behavior_order.length >= this.config.max_behaviors) return fail("behavior_limit_reached", "behaviors", "behavior limit reached");
    var profile = this._profiles[init.profile_id];
    var pp = initialPatrol(profile, init.home);
    var state = resumedBase(profile);
    var beh = {
      id: init.id, profile_id: init.profile_id,
      home: clone(init.home), position: clone(init.position),
      facing: clone(init.facing),
      state: state, target_id: null, alert_target_id: null,
      last_known_position: null, threat_table: {}, help_called_for: null,
      alert_remaining: 0.0, lost_elapsed: 0.0, wait_remaining: 0.0,
      search_remaining: 0.0,
      patrol_index: pp.index, patrol_dir: pp.dir, patrol_goal: clone(pp.goal),
      patrol_reached: false,
      noticed_target_id: null, heard_target_id: null,
      phase_tag: null, selector_override: null,
      revision: 0, tick_count: 0, meta: clone(init.meta),
      last_decision: null
    };
    if (state === "patrol") {
      beh.last_decision = this._decision(beh, profile, "patrol", null, null, clone(beh.patrol_goal),
        false, "patrol", "patrol_move", null);
    } else {
      beh.last_decision = this._decision(beh, profile, "idle", null, null, null, false, null, "idle", null);
    }
    this._behaviors[beh.id] = beh;
    this._behavior_order.push(beh.id);
    this.revision += 1;
    return { ok: true, id: beh.id, view: this._view(beh, profile) };
  };
  EnemyBehaviorSystem.prototype.remove_behavior = function (behaviorId) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    delete this._behaviors[behaviorId];
    var idx = this._behavior_order.indexOf(behaviorId);
    if (idx >= 0) this._behavior_order.splice(idx, 1);
    this.revision += 1;
    return { ok: true, id: behaviorId, removed: true };
  };
  EnemyBehaviorSystem.prototype.has_behavior = function (behaviorId) {
    return hasOwn.call(this._behaviors, behaviorId);
  };
  EnemyBehaviorSystem.prototype.get_behavior = function (behaviorId) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return null;
    var b = this._behaviors[behaviorId];
    return this._view(b, this._profiles[b.profile_id]);
  };
  EnemyBehaviorSystem.prototype.list_behaviors = function () {
    var out = [];
    for (var i = 0; i < this._behavior_order.length; i++) {
      var b = this._behaviors[this._behavior_order[i]];
      out.push(this._view(b, this._profiles[b.profile_id]));
    }
    return out;
  };

  // ------------------------------------------------------------ helpers
  EnemyBehaviorSystem.prototype._compute_path = function (beh, moveGoal) {
    if (this._path_provider === null || moveGoal === null || moveGoal === undefined) return null;
    var pts;
    try {
      pts = this._path_provider(clone(beh.position), clone(moveGoal));
    } catch (e) {
      return [];
    }
    if (!Array.isArray(pts)) return [];
    var out = [];
    var lim = Math.min(pts.length, 512);
    for (var i = 0; i < lim; i++) {
      var pt = pts[i];
      if (!isDict(pt)) continue;
      if (isNum(pt.x) && isNum(pt.y)) out.push({ x: Number(pt.x), y: Number(pt.y) });
    }
    return out;
  };
  EnemyBehaviorSystem.prototype._decision = function (beh, profile, mode, targetId, alertTargetId, moveGoal,
    inAttackRange, speedKind, reason, distanceToTarget) {
    return {
      id: beh.id, profile_id: beh.profile_id, mode: mode,
      target_id: targetId, alert_target_id: alertTargetId,
      move_goal: clone(moveGoal),
      path: this._compute_path(beh, moveGoal),
      in_attack_range: !!inAttackRange,
      speed_kind: speedKind, reason: reason,
      distance_to_target: r6(distanceToTarget),
      distance_from_home: r6(dist(beh.position, beh.home)),
      revision: beh.revision, tick_count: beh.tick_count
    };
  };
  EnemyBehaviorSystem.prototype._view = function (beh, profile) {
    var effectivePhase = beh.phase_tag !== null ? beh.phase_tag : profile.phase_tag;
    var selector = beh.selector_override !== null ? beh.selector_override : profile.target_selector;
    return {
      schema: VIEW_SCHEMA, module_id: MODULE_ID, version: VERSION,
      id: beh.id, profile_id: beh.profile_id, profile: clone(profile),
      home: clone(beh.home), position: clone(beh.position),
      facing: clone(beh.facing),
      state: beh.state, target_id: beh.target_id, alert_target_id: beh.alert_target_id,
      last_known_position: clone(beh.last_known_position),
      threat_table: this._threat_list(beh),
      phase_tag: clone(effectivePhase),
      target_selector: clone(selector),
      timers: {
        alert_remaining: r6(beh.alert_remaining),
        lost_elapsed: r6(beh.lost_elapsed),
        wait_remaining: r6(beh.wait_remaining),
        search_remaining: r6(beh.search_remaining)
      },
      patrol_progress: {
        mode: profile.patrol.mode, index: beh.patrol_index, dir: beh.patrol_dir,
        goal: clone(beh.patrol_goal)
      },
      last_decision: clone(beh.last_decision),
      revision: beh.revision, tick_count: beh.tick_count, meta: clone(beh.meta)
    };
  };
  EnemyBehaviorSystem.prototype._emit = function (events, etype, payload) {
    events.push({ type: etype, payload: clone(payload) });
  };
  EnemyBehaviorSystem.prototype._flush_events = function (behaviorId, events, revision) {
    var maxEvents = this.config.max_events;
    for (var i = 0; i < events.length; i++) {
      var env = {
        type: events[i].type, revision: revision,
        behavior_id: behaviorId, payload: events[i].payload
      };
      this._events.push(env);
      this.events_total += 1;
      while (this._events.length > maxEvents) {
        this._events.shift();
        this.dropped_events += 1;
      }
    }
  };
  EnemyBehaviorSystem.prototype._threat_list = function (beh) {
    var items = [];
    var keys = Object.keys(beh.threat_table);
    for (var i = 0; i < keys.length; i++) items.push([keys[i], beh.threat_table[keys[i]]]);
    items.sort(function (a, b) {
      if (Math.abs(a[1] - b[1]) > EPS) return b[1] - a[1];
      return a[0] < b[0] ? -1 : (a[0] > b[0] ? 1 : 0);
    });
    var out = [];
    for (var j = 0; j < items.length; j++) out.push({ target_id: items[j][0], threat: r6(items[j][1]) });
    return out;
  };
  EnemyBehaviorSystem.prototype._visible = function (beh, profile, target, d) {
    var perc = profile.perception;
    if (perc.shape === "cone" && d > EPS) {
      var dx = target.x - beh.position.x;
      var dy = target.y - beh.position.y;
      var dot = (dx * beh.facing.x + dy * beh.facing.y) / d;
      var half = perc.fov_degrees * Math.PI / 360.0;
      if (dot < Math.cos(half) - 1e-9) return false;
    }
    if (perc.requires_los && this._los_provider !== null) {
      var ok;
      try {
        ok = this._los_provider(clone(beh.position), { x: target.x, y: target.y });
      } catch (e) {
        return false;
      }
      if (!ok) return false;
    }
    return true;
  };
  EnemyBehaviorSystem.prototype._selector_for = function (beh, profile) {
    return beh.selector_override !== null ? beh.selector_override : profile.target_selector;
  };
  EnemyBehaviorSystem.prototype._pick_by_selector = function (beh, profile, pairs) {
    if (!pairs || pairs.length === 0) return { cand: null, dist: null };
    var selector = this._selector_for(beh, profile);
    var mode = selector.mode;
    var tagOrder = selector.tag_order;
    function keyOf(item) {
      var t = item[0], d = item[1];
      if (mode === "nearest") return [d, t.id];
      if (mode === "lowest_hp") {
        var hp = t.hp;
        return [hp !== null && hp !== undefined ? 0 : 1, hp !== null && hp !== undefined ? hp : 0.0, d, t.id];
      }
      if (mode === "highest_threat") {
        var th = hasOwn.call(beh.threat_table, t.id) ? Number(beh.threat_table[t.id]) : 0.0;
        return [-th, d, t.id];
      }
      var rank = tagOrder.length;
      for (var i = 0; i < tagOrder.length; i++) {
        if (t.tags.indexOf(tagOrder[i]) >= 0) { rank = i; break; }
      }
      return [rank, -t.priority, d, t.id];
    }
    var best = null, bestKey = null;
    for (var j = 0; j < pairs.length; j++) {
      var k = keyOf(pairs[j]);
      var better = false;
      if (best === null) better = true;
      else {
        for (var m = 0; m < k.length; m++) {
          if (typeof k[m] === "number") {
            if (Math.abs(k[m] - bestKey[m]) > EPS) { better = k[m] < bestKey[m]; break; }
          } else if (k[m] !== bestKey[m]) {
            better = k[m] < bestKey[m]; break;
          }
        }
      }
      if (better) { best = pairs[j]; bestKey = k; }
    }
    return { cand: best[0], dist: best[1] };
  };
  EnemyBehaviorSystem.prototype._candidate = function (beh, profile, targets) {
    var pairs = [];
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      if (!t.alive) continue;
      if (t.id === beh.id) continue;
      if (profile.team !== null && t.team !== null && t.team === profile.team) continue;
      var d = dist(beh.position, t);
      if (d > profile.alert_radius + EPS) continue;
      if (!this._visible(beh, profile, t, d)) continue;
      pairs.push([t, d]);
    }
    return this._pick_by_selector(beh, profile, pairs);
  };
  EnemyBehaviorSystem.prototype._hear_candidate = function (beh, profile, targets) {
    var radius = profile.perception.hearing_radius;
    if (radius <= EPS) return { cand: null, dist: null, range: null };
    var pairs = [];
    var ranges = {};
    for (var i = 0; i < targets.length; i++) {
      var t = targets[i];
      if (!t.alive) continue;
      if (t.id === beh.id) continue;
      if (profile.team !== null && t.team !== null && t.team === profile.team) continue;
      var noise = Math.max(0.0, Number(t.noise_level));
      var stealth = Math.max(0.0, Number(t.stealth));
      var eff = radius * noise / (1.0 + stealth);
      if (eff <= EPS) continue;
      var d = dist(beh.position, t);
      if (d > eff + EPS) continue;
      pairs.push([t, d]);
      ranges[t.id] = eff;
    }
    var r = this._pick_by_selector(beh, profile, pairs);
    if (r.cand === null) return { cand: null, dist: null, range: null };
    return { cand: r.cand, dist: r.dist, range: ranges[r.cand.id] };
  };
  EnemyBehaviorSystem.prototype._investigate_decision = function (beh, profile) {
    return this._decision(beh, profile, "investigate", null, null, clone(beh.last_known_position),
      false, "investigate", "investigate_move", null);
  };
  EnemyBehaviorSystem.prototype._search_decision = function (beh, profile) {
    return this._decision(beh, profile, "search", null, null, null, false, null, "searching", null);
  };
  EnemyBehaviorSystem.prototype._enter_search = function (beh, profile, events, reason) {
    var old = beh.state;
    if (old !== "search") {
      beh.state = "search";
      this._emit(events, "state_changed", { from: old, to: "search", reason: reason });
    }
    beh.search_remaining = Number(profile.search.duration);
    beh.wait_remaining = 0.0;
    beh.alert_target_id = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    this._emit(events, "search_started", {
      position: clone(beh.last_known_position), duration: r6(profile.search.duration)
    });
  };
  EnemyBehaviorSystem.prototype._start_noise_response = function (beh, profile, heard, d, eff, events) {
    var old = beh.state;
    var tidChanged = beh.heard_target_id !== heard.id;
    var pos = { x: heard.x, y: heard.y };
    var moved = beh.last_known_position === null || dist(beh.last_known_position, pos) > EPS;
    if (!tidChanged && !moved && (old === "investigate" || old === "search")) return false;
    beh.last_known_position = pos;
    beh.heard_target_id = heard.id;
    beh.noticed_target_id = null;
    beh.target_id = null;
    this._emit(events, "noise_heard", {
      target_id: heard.id, position: clone(pos),
      distance: r6(d), noise_level: r6(heard.noise_level),
      stealth: r6(heard.stealth), effective_range: r6(eff)
    });
    if (dist(beh.position, pos) <= this.config.arrive_epsilon + EPS) {
      if (old === "investigate" || old === "search") {
        beh.search_remaining = Number(profile.search.duration);
        return true;
      }
      beh.state = "search";
      this._emit(events, "state_changed", { from: old, to: "search", reason: "heard" });
      beh.search_remaining = Number(profile.search.duration);
      beh.wait_remaining = 0.0;
      beh.alert_target_id = null;
      beh.alert_remaining = 0.0;
      beh.lost_elapsed = 0.0;
      this._emit(events, "search_started", {
        position: clone(beh.last_known_position), duration: r6(profile.search.duration)
      });
    } else {
      if (old !== "investigate") {
        beh.state = "investigate";
        this._emit(events, "state_changed", { from: old, to: "investigate", reason: "heard" });
      }
      beh.search_remaining = 0.0;
    }
    return true;
  };
  EnemyBehaviorSystem.prototype._continue_search_tick = function (beh, profile, dt, events) {
    if (beh.state === "investigate") {
      if (beh.last_known_position === null) beh.last_known_position = clone(beh.position);
      if (dist(beh.position, beh.last_known_position) <= this.config.arrive_epsilon + EPS) {
        this._enter_search(beh, profile, events, "search_arrived");
        return this._search_decision(beh, profile);
      }
      return this._investigate_decision(beh, profile);
    }
    if (dt > 0) beh.search_remaining = Math.max(0.0, Number(beh.search_remaining) - dt);
    if (beh.search_remaining <= EPS) {
      beh.search_remaining = 0.0;
      var pos = beh.last_known_position !== null ? clone(beh.last_known_position) : clone(beh.position);
      this._emit(events, "search_finished", { position: pos, reason: "search_timeout" });
      var old = "search";
      beh.state = "return";
      beh.last_known_position = null;
      beh.target_id = null;
      beh.alert_target_id = null;
      beh.alert_remaining = 0.0;
      beh.lost_elapsed = 0.0;
      beh.noticed_target_id = null;
      beh.heard_target_id = null;
      beh.help_called_for = null;
      beh.threat_table = {};
      this._emit(events, "state_changed", { from: old, to: "return", reason: "search_timeout" });
      this._emit(events, "return_started", { reason: "search_timeout" });
      return this._return_decision(beh, profile);
    }
    return this._search_decision(beh, profile);
  };
  EnemyBehaviorSystem.prototype._patrol_fields = function (beh, profile, dt, events) {
    var pat = profile.patrol;
    if (pat.mode === "none") return { mode: "idle", goal: null, speed: null, reason: "idle" };
    if (beh.state !== "patrol") beh.state = "patrol";
    if (beh.patrol_goal === null) {
      var pp = initialPatrol(profile, beh.home);
      beh.patrol_index = pp.index; beh.patrol_dir = pp.dir; beh.patrol_goal = pp.goal;
      beh.patrol_reached = false;
    }
    var route = pat.route;
    var singleRoute = pat.mode === "route" && route.length === 1;
    var self = this;
    function advance() {
      beh.patrol_reached = false;
      if (pat.mode === "radius") {
        beh.patrol_dir = beh.patrol_dir > 0 ? -1 : 1;
        beh.patrol_index = 0;
        beh.patrol_goal = { x: beh.home.x + pat.radius * beh.patrol_dir, y: beh.home.y };
        return;
      }
      if (pat.loop === "loop") {
        beh.patrol_index = (beh.patrol_index + 1) % route.length;
        beh.patrol_dir = 1;
      } else {
        var d = beh.patrol_dir;
        if (d > 0 && beh.patrol_index >= route.length - 1) d = -1;
        else if (d < 0 && beh.patrol_index <= 0) d = 1;
        beh.patrol_dir = d;
        beh.patrol_index = beh.patrol_index + d;
      }
      var pt = route[beh.patrol_index];
      beh.patrol_goal = { x: pt.x, y: pt.y };
    }
    if (beh.wait_remaining > EPS) {
      if (dt > 0) beh.wait_remaining = Math.max(0.0, beh.wait_remaining - dt);
      if (beh.wait_remaining > EPS) return { mode: "patrol", goal: null, speed: null, reason: "patrol_wait" };
      beh.wait_remaining = 0.0;
      if (singleRoute) return { mode: "patrol", goal: null, speed: null, reason: "patrol_wait" };
      advance();
      return { mode: "patrol", goal: clone(beh.patrol_goal), speed: "patrol", reason: "patrol_move" };
    }
    var dgoal = dist(beh.position, beh.patrol_goal);
    if (dgoal <= this.config.arrive_epsilon + EPS) {
      var wpWait = pat.mode === "radius" ? pat.wait_seconds : route[beh.patrol_index].wait_seconds;
      if (!beh.patrol_reached) {
        beh.patrol_reached = true;
        if (events) {
          this._emit(events, "patrol_waypoint_reached", {
            index: beh.patrol_index, goal: clone(beh.patrol_goal),
            mode: pat.mode, wait_seconds: r6(wpWait)
          });
        }
      }
      if (singleRoute) {
        beh.wait_remaining = dt > 0 ? Math.max(0.0, wpWait - dt) : Number(wpWait);
        if (beh.wait_remaining <= EPS) beh.wait_remaining = 0.0;
        return { mode: "patrol", goal: null, speed: null, reason: "patrol_wait" };
      }
      if (wpWait > EPS) {
        beh.wait_remaining = dt > 0 ? Math.max(0.0, wpWait - dt) : Number(wpWait);
        if (beh.wait_remaining > EPS) return { mode: "patrol", goal: null, speed: null, reason: "patrol_wait" };
        beh.wait_remaining = 0.0;
      }
      advance();
      return { mode: "patrol", goal: clone(beh.patrol_goal), speed: "patrol", reason: "patrol_move" };
    }
    return { mode: "patrol", goal: clone(beh.patrol_goal), speed: "patrol", reason: "patrol_move" };
  };
  EnemyBehaviorSystem.prototype._base_decision = function (beh, profile, dt, events) {
    var r = this._patrol_fields(beh, profile, dt, events);
    return this._decision(beh, profile, r.mode, null, null, r.goal, false, r.speed, r.reason, null);
  };
  EnemyBehaviorSystem.prototype._alert_wait_decision = function (beh, profile) {
    return this._decision(beh, profile, "alert", null, beh.alert_target_id, null, false, null, "alert_waiting", null);
  };
  EnemyBehaviorSystem.prototype._chase_decision = function (beh, profile, target, d, reason) {
    var inRange = profile.attack_range !== null && d !== null && d <= profile.attack_range + EPS;
    if (reason === "provoked" || reason === "forced") {
      var goal = inRange ? null : { x: target.x, y: target.y };
      return this._decision(beh, profile, "chase", beh.target_id, null, goal, inRange, "chase", reason, d);
    }
    if (reason === "target_lost_wait") {
      return this._decision(beh, profile, "chase", beh.target_id, null,
        clone(beh.last_known_position), false, "chase", "target_lost_wait", d);
    }
    if (inRange) {
      return this._decision(beh, profile, "chase", beh.target_id, null, null, true, "chase", "in_attack_range", d);
    }
    return this._decision(beh, profile, "chase", beh.target_id, null,
      target ? { x: target.x, y: target.y } : clone(beh.last_known_position), false, "chase", "chase_target", d);
  };
  EnemyBehaviorSystem.prototype._return_decision = function (beh, profile) {
    return this._decision(beh, profile, "return", null, null, clone(beh.home), false, "return", "return_home", null);
  };
  EnemyBehaviorSystem.prototype._dead_decision = function (beh, profile) {
    return this._decision(beh, profile, "dead", null, null, null, false, null, "dead", null);
  };
  EnemyBehaviorSystem.prototype._threat_top = function (beh) {
    var list = this._threat_list(beh);
    if (list.length === 0) return { id: null, threat: 0.0 };
    return { id: list[0].target_id, threat: list[0].threat };
  };
  EnemyBehaviorSystem.prototype._threat_add_raw = function (beh, profile, targetId, amount, reason, events) {
    var tt = profile.threat_table;
    if (!tt.enabled) return { applied: false, reason: "threat_disabled" };
    var table = beh.threat_table;
    if (!hasOwn.call(table, targetId) && Object.keys(table).length >= tt.max_entries) {
      return { applied: false, reason: "threat_table_full" };
    }
    var old = hasOwn.call(table, targetId) ? Number(table[targetId]) : 0.0;
    var nv = Math.max(0.0, old + Number(amount));
    if (nv <= EPS) {
      delete table[targetId];
      nv = 0.0;
    } else {
      table[targetId] = nv;
    }
    this._emit(events, "threat_changed", {
      target_id: targetId, threat: r6(nv), previous: r6(old), reason: reason
    });
    var top = this._threat_top(beh);
    return { applied: true, target_id: targetId, threat: r6(nv), top_target_id: top.id };
  };
  EnemyBehaviorSystem.prototype._decay_threat = function (beh, profile, dt) {
    var tt = profile.threat_table;
    if (!tt.enabled || tt.decay_per_second <= EPS || dt <= 0) return;
    var keys = Object.keys(beh.threat_table);
    if (keys.length === 0) return;
    var dec = tt.decay_per_second * dt;
    for (var i = 0; i < keys.length; i++) {
      var v = beh.threat_table[keys[i]] - dec;
      if (v <= EPS) delete beh.threat_table[keys[i]];
      else beh.threat_table[keys[i]] = v;
    }
  };
  EnemyBehaviorSystem.prototype._maybe_switch_threat_target = function (beh, profile, targets, events) {
    var tt = profile.threat_table;
    if (!tt.enabled || beh.target_id === null) return;
    if (Object.keys(beh.threat_table).length === 0) return;
    var cur = beh.target_id;
    var curT = hasOwn.call(beh.threat_table, cur) ? Number(beh.threat_table[cur]) : 0.0;
    var byId = {};
    for (var i = 0; i < targets.length; i++) byId[targets[i].id] = targets[i];
    var list = this._threat_list(beh);
    var best = null;
    for (var j = 0; j < list.length; j++) {
      var tid = list[j].target_id;
      if (tid === cur) continue;
      var t = hasOwn.call(byId, tid) ? byId[tid] : null;
      if (t === null || !t.alive) continue;
      if (profile.team !== null && t.team !== null && t.team === profile.team) continue;
      if (dist(beh.position, t) > profile.chase_radius + EPS) continue;
      var v = beh.threat_table[tid];
      if (v > curT + EPS && v + EPS >= curT * tt.switch_ratio) best = t;
      break;
    }
    if (best === null) return;
    beh.target_id = best.id;
    beh.last_known_position = { x: best.x, y: best.y };
    beh.lost_elapsed = 0.0;
    beh.help_called_for = null;
    var d = dist(beh.position, best);
    this._emit(events, "target_acquired", {
      target_id: best.id, distance: r6(d), reason: "threat", previous_target_id: cur
    });
  };
  EnemyBehaviorSystem.prototype._collect_helpers = function (beh, profile) {
    var sa = profile.social_aggro;
    var out = [];
    if (!sa.enabled || sa.radius <= EPS || profile.team === null) return out;
    var ids = this._behavior_order.slice().sort();
    for (var i = 0; i < ids.length; i++) {
      if (ids[i] === beh.id) continue;
      var ally = this._behaviors[ids[i]];
      if (ally.state === "dead") continue;
      var ap = this._profiles[ally.profile_id];
      if (ap.team === null || ap.team !== profile.team) continue;
      var d = dist(beh.position, ally.position);
      if (d > sa.radius + EPS) continue;
      out.push({ ally: ally, profile: ap, distance: d });
    }
    return out;
  };
  EnemyBehaviorSystem.prototype._auto_help = function (beh, profile, targetSnap, callerEvents) {
    var sa = profile.social_aggro;
    if (!sa.enabled || !targetSnap) return [];
    var helpers = this._collect_helpers(beh, profile);
    var payload = [], pending = [];
    for (var i = 0; i < helpers.length; i++) {
      var ally = helpers[i].ally, ap = helpers[i].profile, d = helpers[i].distance;
      if (ally.target_id === targetSnap.id) {
        payload.push({ behavior_id: ally.id, distance: r6(d) });
        continue;
      }
      var aev = [];
      var old = ally.state;
      ally.state = "chase";
      ally.target_id = targetSnap.id;
      ally.last_known_position = { x: targetSnap.x, y: targetSnap.y };
      ally.alert_target_id = null;
      ally.alert_remaining = 0.0;
      ally.lost_elapsed = 0.0;
      ally.noticed_target_id = null;
      ally.help_called_for = targetSnap.id;
      ally.search_remaining = 0.0;
      ally.heard_target_id = null;
      ally.patrol_reached = false;
      this._emit(aev, "state_changed", {
        from: old, to: "chase", reason: "called_for_help", caller_id: beh.id
      });
      this._emit(aev, "alerted", {
        target_id: targetSnap.id, distance: r6(d), will_engage: true, caller_id: beh.id
      });
      this._emit(aev, "target_acquired", {
        target_id: targetSnap.id, distance: r6(d), reason: "called_for_help", caller_id: beh.id
      });
      ally.last_decision = this._chase_decision(ally, ap, targetSnap, d, "called_for_help");
      pending.push({ ally: ally, events: aev });
      payload.push({ behavior_id: ally.id, distance: r6(d) });
    }
    var helperIds = [];
    for (var k = 0; k < payload.length; k++) helperIds.push(payload[k].behavior_id);
    this._emit(callerEvents, "call_for_help", {
      caller_id: beh.id, target_id: targetSnap.id, radius: r6(sa.radius), helpers: helperIds
    });
    beh.help_called_for = targetSnap.id;
    return pending;
  };
  EnemyBehaviorSystem.prototype._flush_helpers = function (pending) {
    if (!pending || pending.length === 0) return;
    this.revision += 1;
    for (var i = 0; i < pending.length; i++) {
      pending[i].ally.revision += 1;
      this._flush_events(pending[i].ally.id, pending[i].events, this.revision);
    }
  };
  EnemyBehaviorSystem.prototype._find_target = function (targets, tid) {
    for (var i = 0; i < targets.length; i++) if (targets[i].id === tid) return targets[i];
    return null;
  };
  EnemyBehaviorSystem.prototype._loss_to_return = function (beh, profile, targetId, reason, events, leashInfo) {
    if (leashInfo) this._emit(events, "leash_exceeded", leashInfo);
    this._emit(events, "target_lost", { target_id: targetId, reason: reason });
    var old = beh.state;
    beh.target_id = null;
    beh.alert_target_id = null;
    beh.lost_elapsed = 0.0;
    beh.alert_remaining = 0.0;
    beh.noticed_target_id = null;
    beh.help_called_for = null;
    beh.heard_target_id = null;
    beh.threat_table = {};
    if (profile.search.enabled && beh.last_known_position !== null &&
        (reason === "out_of_chase_range" || reason === "target_missing")) {
      if (dist(beh.position, beh.last_known_position) <= this.config.arrive_epsilon + EPS) {
        beh.state = "search";
        this._emit(events, "state_changed", { from: old, to: "search", reason: "search_last_known" });
        beh.search_remaining = Number(profile.search.duration);
        this._emit(events, "search_started", {
          position: clone(beh.last_known_position), duration: r6(profile.search.duration)
        });
        return this._search_decision(beh, profile);
      }
      beh.state = "investigate";
      beh.search_remaining = 0.0;
      this._emit(events, "state_changed", { from: old, to: "investigate", reason: "search_last_known" });
      return this._investigate_decision(beh, profile);
    }
    beh.state = "return";
    beh.last_known_position = null;
    beh.search_remaining = 0.0;
    this._emit(events, "state_changed", { from: old, to: "return", reason: reason });
    this._emit(events, "return_started", { reason: reason });
    return this._return_decision(beh, profile);
  };
  EnemyBehaviorSystem.prototype._lock_from_alert = function (beh, profile, cand, d, events) {
    var old = beh.state;
    beh.state = "chase";
    beh.target_id = cand.id;
    beh.last_known_position = { x: cand.x, y: cand.y };
    beh.alert_target_id = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    beh.noticed_target_id = null;
    beh.help_called_for = null;
    beh.search_remaining = 0.0;
    beh.heard_target_id = null;
    beh.patrol_reached = false;
    this._emit(events, "state_changed", { from: old, to: "chase", reason: "sighted" });
    this._emit(events, "target_acquired", { target_id: cand.id, distance: r6(d), reason: "sighted" });
    return this._chase_decision(beh, profile, cand, d, "chase_target");
  };
  EnemyBehaviorSystem.prototype._process_chase = function (beh, profile, targets, dt, events) {
    this._maybe_switch_threat_target(beh, profile, targets, events);
    var target = null;
    for (var i = 0; i < targets.length; i++) {
      if (targets[i].id === beh.target_id) { target = targets[i]; break; }
    }
    var tid = beh.target_id;
    if (target !== null && !target.alive) return this._loss_to_return(beh, profile, tid, "target_dead", events);
    var dHome = dist(beh.position, beh.home);
    if (profile.leash_radius !== null && dHome > profile.leash_radius + EPS) {
      var leashInfo = { distance: r6(dHome), leash_radius: r6(profile.leash_radius), target_id: tid };
      return this._loss_to_return(beh, profile, tid, "out_of_leash", events, leashInfo);
    }
    if (target !== null) {
      var p = { x: target.x, y: target.y };
      beh.last_known_position = clone(p);
      var d = dist(beh.position, p);
      if (d > profile.chase_radius + EPS) {
        if (dt > 0) beh.lost_elapsed += dt;
        if (profile.forget_delay <= EPS || beh.lost_elapsed >= profile.forget_delay - EPS) {
          return this._loss_to_return(beh, profile, tid, "out_of_chase_range", events);
        }
        return this._chase_decision(beh, profile, target, d, "target_lost_wait");
      }
      beh.lost_elapsed = 0.0;
      return this._chase_decision(beh, profile, target, d, "chase_target");
    }
    if (dt > 0) beh.lost_elapsed += dt;
    if (profile.forget_delay <= EPS || beh.lost_elapsed >= profile.forget_delay - EPS) {
      return this._loss_to_return(beh, profile, tid, "target_missing", events);
    }
    if (beh.last_known_position === null) beh.last_known_position = clone(beh.position);
    return this._chase_decision(beh, profile, null, null, "target_lost_wait");
  };

  // ------------------------------------------------------------ control
  EnemyBehaviorSystem.prototype.set_facing = function (behaviorId, rawFacing) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    var fr = normFacing(rawFacing, "facing");
    if (fr.err) return fr.err;
    beh.facing = fr.facing;
    beh.revision += 1;
    this.revision += 1;
    return { ok: true, facing: clone(fr.facing), revision: beh.revision };
  };
  EnemyBehaviorSystem.prototype.set_los_provider = function (provider) {
    if (provider !== null && provider !== undefined && typeof provider !== "function") {
      return fail("invalid_los_provider", "provider", "provider must be function or null");
    }
    this._los_provider = provider === undefined ? null : provider;
    return { ok: true, has_provider: this._los_provider !== null };
  };
  EnemyBehaviorSystem.prototype.set_path_provider = function (provider) {
    if (provider !== null && provider !== undefined && typeof provider !== "function") {
      return fail("invalid_path_provider", "provider", "provider must be function or null");
    }
    this._path_provider = provider === undefined ? null : provider;
    return { ok: true, has_provider: this._path_provider !== null };
  };
  EnemyBehaviorSystem.prototype.set_target_selector = function (behaviorId, selector) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    if (beh.state === "dead") return fail("behavior_dead", "id", "behavior is dead");
    var profile = this._profiles[beh.profile_id];
    if (selector === null || selector === undefined) {
      beh.selector_override = null;
    } else {
      var nr = normalizeSelector(selector, "selector", "invalid_selector");
      if (nr.err) return nr.err;
      beh.selector_override = nr.selector;
    }
    beh.revision += 1;
    this.revision += 1;
    var effective = this._selector_for(beh, profile);
    return { ok: true, selector: clone(effective), override: beh.selector_override !== null,
      revision: beh.revision };
  };
  EnemyBehaviorSystem.prototype.set_profile = function (behaviorId, profileId, options) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    if (!isStr(profileId) || !hasOwn.call(this._profiles, profileId)) {
      return fail("unknown_profile", "profile_id", "profile not registered");
    }
    var profile = this._profiles[profileId];
    if (beh.state === "dead") return fail("behavior_dead", "id", "behavior is dead");
    if (options === undefined || options === null) options = {};
    if (!isDict(options)) return fail("invalid_profile", "options", "options must be object");
    var oks = Object.keys(options);
    for (var oi = 0; oi < oks.length; oi++) {
      if (oks[oi] !== "phase_tag") return fail("invalid_profile", "options." + oks[oi], "unknown option field");
    }
    if (hasOwn.call(options, "phase_tag")) {
      var pt = options.phase_tag;
      if (pt !== null && !isStr(pt)) return fail("invalid_phase_tag", "phase_tag", "phase_tag must be non-empty string or null");
      beh.phase_tag = pt;
    } else {
      beh.phase_tag = null;
    }
    var oldProfileId = beh.profile_id;
    var oldState = beh.state;
    beh.profile_id = profileId;
    var pp = initialPatrol(profile, beh.home);
    var state = resumedBase(profile);
    beh.state = state;
    beh.target_id = null;
    beh.alert_target_id = null;
    beh.last_known_position = null;
    beh.threat_table = {};
    beh.help_called_for = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    beh.wait_remaining = 0.0;
    beh.search_remaining = 0.0;
    beh.patrol_index = pp.index;
    beh.patrol_dir = pp.dir;
    beh.patrol_goal = clone(pp.goal);
    beh.patrol_reached = false;
    beh.noticed_target_id = null;
    beh.heard_target_id = null;
    beh.selector_override = null;
    var events = [];
    var effectivePhase = beh.phase_tag !== null ? beh.phase_tag : profile.phase_tag;
    this._emit(events, "profile_switched", {
      from_profile_id: oldProfileId, to_profile_id: profileId,
      phase_tag: effectivePhase, from_state: oldState, to_state: state
    });
    if (oldState !== state) {
      this._emit(events, "state_changed", { from: oldState, to: state, reason: "profile_switched" });
    }
    beh.revision += 1;
    this.revision += 1;
    this._flush_events(beh.id, events, this.revision);
    var decision;
    if (state === "patrol") {
      decision = this._decision(beh, profile, "patrol", null, null, clone(beh.patrol_goal),
        false, "patrol", "patrol_move", null);
    } else {
      decision = this._decision(beh, profile, "idle", null, null, null, false, null, "idle", null);
    }
    decision.revision = beh.revision;
    decision.tick_count = beh.tick_count;
    beh.last_decision = clone(decision);
    return { ok: true, id: beh.id, profile_id: profileId, phase_tag: effectivePhase, state: state,
      decision: clone(decision), view: this._view(beh, profile) };
  };
  EnemyBehaviorSystem.prototype.add_threat = function (behaviorId, targetId, amount, reason) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    if (!isStr(targetId)) return fail("invalid_threat", "target_id", "target_id must be non-empty string");
    if (amount === undefined) amount = 1.0;
    if (!isNum(amount)) return fail("invalid_threat", "amount", "amount must be finite number");
    var profile = this._profiles[beh.profile_id];
    if (beh.state === "dead") return fail("behavior_dead", "id", "behavior is dead");
    if (!profile.threat_table.enabled) {
      return { ok: true, applied: false, reason: "threat_disabled", threat: null, top_target_id: null };
    }
    if (typeof reason !== "string" || reason.trim().length === 0) reason = "manual";
    var events = [];
    var res = this._threat_add_raw(beh, profile, targetId, Number(amount), reason, events);
    if (!res.applied) {
      return { ok: true, applied: false, reason: res.reason || "threat_rejected", threat: null, top_target_id: null };
    }
    beh.revision += 1;
    this.revision += 1;
    this._flush_events(beh.id, events, this.revision);
    return { ok: true, applied: true, target_id: targetId, threat: res.threat,
      top_target_id: res.top_target_id, revision: beh.revision };
  };
  EnemyBehaviorSystem.prototype.get_threat_table = function (behaviorId) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return null;
    return this._threat_list(this._behaviors[behaviorId]);
  };
  EnemyBehaviorSystem.prototype.set_position = function (behaviorId, rawPosition) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    var r = validatePosition(rawPosition, "position");
    if (r.err) return r.err;
    beh.position = r.position;
    beh.revision += 1;
    this.revision += 1;
    return { ok: true, position: clone(r.position), revision: beh.revision };
  };
  EnemyBehaviorSystem.prototype.mark_dead = function (behaviorId) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    var profile = this._profiles[beh.profile_id];
    if (beh.state === "dead") return this._view(beh, profile);
    var events = [];
    var old = beh.state;
    if (beh.target_id !== null) this._emit(events, "target_lost", { target_id: beh.target_id, reason: "target_dead" });
    beh.state = "dead";
    beh.target_id = null;
    beh.alert_target_id = null;
    beh.last_known_position = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    beh.wait_remaining = 0.0;
    beh.search_remaining = 0.0;
    beh.patrol_index = 0;
    beh.patrol_dir = 1;
    beh.patrol_goal = null;
    beh.patrol_reached = false;
    beh.noticed_target_id = null;
    beh.heard_target_id = null;
    beh.help_called_for = null;
    beh.threat_table = {};
    this.revision += 1;
    beh.revision += 1;
    this._emit(events, "state_changed", { from: old, to: "dead", reason: "dead" });
    this._flush_events(beh.id, events, this.revision);
    beh.last_decision = this._dead_decision(beh, profile);
    return this._view(beh, profile);
  };
  EnemyBehaviorSystem.prototype._signature = function (beh) {
    var tt = [];
    var tk = Object.keys(beh.threat_table).sort();
    for (var i = 0; i < tk.length; i++) tt.push([tk[i], Math.round(beh.threat_table[tk[i]] * 1e9) / 1e9]);
    var sel = beh.selector_override;
    return JSON.stringify([
      beh.profile_id, beh.state, beh.target_id, beh.alert_target_id,
      beh.last_known_position === null ? null : [beh.last_known_position.x, beh.last_known_position.y],
      Math.round(beh.alert_remaining * 1e9) / 1e9, Math.round(beh.lost_elapsed * 1e9) / 1e9,
      Math.round(beh.wait_remaining * 1e9) / 1e9, Math.round(beh.search_remaining * 1e9) / 1e9,
      beh.patrol_index, beh.patrol_dir, beh.patrol_reached,
      beh.patrol_goal === null ? null : [beh.patrol_goal.x, beh.patrol_goal.y],
      beh.noticed_target_id, beh.heard_target_id,
      beh.facing.x, beh.facing.y, beh.help_called_for, beh.phase_tag,
      sel === null ? null : [sel.mode, sel.tag_order], tt
    ]);
  };
  EnemyBehaviorSystem.prototype.tick = function (behaviorId, dt, targets) {
    this.tick_calls += 1;
    if (!hasOwn.call(this._behaviors, behaviorId)) {
      this.failed_ticks += 1;
      return fail("unknown_behavior", "id", "unknown behavior");
    }
    var beh = this._behaviors[behaviorId];
    if (!isNum(dt) || dt < 0) {
      this.failed_ticks += 1;
      return fail("invalid_dt", "dt", "dt must be finite number >= 0");
    }
    dt = Number(dt);
    var nt = normalizeTargets(targets);
    if (nt.err) {
      this.failed_ticks += 1;
      return nt.err;
    }
    var normTargets = nt.targets;
    var profile = this._profiles[beh.profile_id];
    if (beh.state === "dead") return clone(beh.last_decision);
    if (profile.threat_table.enabled) this._decay_threat(beh, profile, dt);

    var oldRev = beh.revision;
    var oldSysRev = this.revision;
    var oldSig = this._signature(beh);
    var events = [];
    if (dt > 0) {
      beh.tick_count += 1;
      beh.revision += 1;
      this.revision += 1;
    }
    var state = beh.state;
    var decision = null;
    var cand, candR, old, base, resumed, pp, heard, heardR, heardEff, handled;
    if (state === "idle" || state === "patrol") {
      candR = this._candidate(beh, profile, normTargets);
      cand = candR.cand;
      if (cand !== null) {
        if (profile.initiative === "active") {
          old = beh.state;
          beh.state = "alert";
          beh.alert_target_id = cand.id;
          beh.alert_remaining = profile.alert_delay;
          beh.target_id = null;
          beh.last_known_position = null;
          beh.lost_elapsed = 0.0;
          beh.patrol_reached = false;
          beh.heard_target_id = null;
          this._emit(events, "state_changed", { from: old, to: "alert", reason: "alerted" });
          this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: true });
          if (profile.alert_delay <= EPS) {
            decision = this._lock_from_alert(beh, profile, cand, candR.dist, events);
          } else {
            decision = this._alert_wait_decision(beh, profile);
          }
        } else if (profile.alert_delay > EPS) {
          if (beh.noticed_target_id !== cand.id) {
            beh.noticed_target_id = cand.id;
            old = beh.state;
            beh.state = "alert";
            beh.alert_target_id = cand.id;
            beh.alert_remaining = profile.alert_delay;
            beh.patrol_reached = false;
            this._emit(events, "state_changed", { from: old, to: "alert", reason: "alerted" });
            this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: false });
            decision = this._alert_wait_decision(beh, profile);
          } else {
            decision = this._base_decision(beh, profile, dt, events);
          }
        } else {
          if (beh.noticed_target_id !== cand.id) {
            beh.noticed_target_id = cand.id;
            this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: false });
          }
          decision = this._base_decision(beh, profile, dt, events);
        }
      } else {
        heardR = this._hear_candidate(beh, profile, normTargets);
        heard = heardR.cand;
        if (heard !== null) {
          beh.noticed_target_id = null;
          beh.patrol_reached = false;
          this._start_noise_response(beh, profile, heard, heardR.dist, heardR.range, events);
          if (beh.state === "search") decision = this._search_decision(beh, profile);
          else decision = this._investigate_decision(beh, profile);
        } else {
          beh.noticed_target_id = null;
          decision = this._base_decision(beh, profile, dt, events);
        }
      }
    } else if (state === "alert") {
      candR = this._candidate(beh, profile, normTargets);
      cand = candR.cand;
      if (cand === null) {
        base = resumedBase(profile);
        beh.state = base;
        beh.alert_target_id = null;
        beh.alert_remaining = 0.0;
        beh.noticed_target_id = null;
        this._emit(events, "state_changed", { from: "alert", to: base, reason: "alert_lost" });
        decision = this._base_decision(beh, profile, dt, events);
      } else if (profile.initiative === "active") {
        if (beh.alert_target_id !== cand.id) {
          beh.alert_target_id = cand.id;
          beh.alert_remaining = profile.alert_delay;
          this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: true });
        }
        if (dt > 0) beh.alert_remaining = Math.max(0.0, beh.alert_remaining - dt);
        if (beh.alert_remaining <= EPS) {
          decision = this._lock_from_alert(beh, profile, cand, candR.dist, events);
        } else {
          decision = this._alert_wait_decision(beh, profile);
        }
      } else {
        if (cand.id !== beh.alert_target_id) {
          beh.alert_target_id = cand.id;
          beh.noticed_target_id = cand.id;
          beh.alert_remaining = profile.alert_delay;
          this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: false });
        }
        if (dt > 0) beh.alert_remaining = Math.max(0.0, beh.alert_remaining - dt);
        if (beh.alert_remaining <= EPS) {
          base = resumedBase(profile);
          beh.state = base;
          beh.alert_target_id = null;
          beh.alert_remaining = 0.0;
          beh.noticed_target_id = cand.id;
          this._emit(events, "state_changed", { from: "alert", to: base, reason: "alert_timeout" });
          decision = this._base_decision(beh, profile, dt, events);
        } else {
          decision = this._alert_wait_decision(beh, profile);
        }
      }
    } else if (state === "investigate" || state === "search") {
      candR = this._candidate(beh, profile, normTargets);
      cand = candR.cand;
      handled = false;
      if (cand !== null) {
        if (profile.initiative === "active") {
          old = state;
          beh.state = "alert";
          beh.alert_target_id = cand.id;
          beh.alert_remaining = profile.alert_delay;
          beh.target_id = null;
          beh.last_known_position = null;
          beh.lost_elapsed = 0.0;
          beh.search_remaining = 0.0;
          beh.heard_target_id = null;
          this._emit(events, "state_changed", { from: old, to: "alert", reason: "alerted" });
          this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: true });
          if (profile.alert_delay <= EPS) {
            decision = this._lock_from_alert(beh, profile, cand, candR.dist, events);
          } else {
            decision = this._alert_wait_decision(beh, profile);
          }
          handled = true;
        } else if (profile.alert_delay > EPS && beh.noticed_target_id !== cand.id) {
          beh.noticed_target_id = cand.id;
          old = state;
          beh.state = "alert";
          beh.alert_target_id = cand.id;
          beh.alert_remaining = profile.alert_delay;
          beh.search_remaining = 0.0;
          this._emit(events, "state_changed", { from: old, to: "alert", reason: "alerted" });
          this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: false });
          decision = this._alert_wait_decision(beh, profile);
          handled = true;
        } else {
          if (profile.alert_delay <= EPS && beh.noticed_target_id !== cand.id) {
            beh.noticed_target_id = cand.id;
            this._emit(events, "alerted", { target_id: cand.id, distance: r6(candR.dist), will_engage: false });
          }
          decision = this._continue_search_tick(beh, profile, dt, events);
          handled = true;
        }
      }
      if (!handled) {
        heardR = this._hear_candidate(beh, profile, normTargets);
        heard = heardR.cand;
        if (heard !== null && this._start_noise_response(beh, profile, heard, heardR.dist, heardR.range, events)) {
          if (beh.state === "search") decision = this._search_decision(beh, profile);
          else decision = this._investigate_decision(beh, profile);
        } else {
          decision = this._continue_search_tick(beh, profile, dt, events);
        }
      }
    } else if (state === "chase") {
      decision = this._process_chase(beh, profile, normTargets, dt, events);
    } else if (state === "return") {
      if (dist(beh.position, beh.home) <= this.config.arrive_epsilon + EPS) {
        resumed = resumedBase(profile);
        pp = initialPatrol(profile, beh.home);
        beh.patrol_index = pp.index; beh.patrol_dir = pp.dir; beh.patrol_goal = pp.goal;
        beh.patrol_reached = false;
        beh.target_id = null;
        beh.alert_target_id = null;
        beh.last_known_position = null;
        beh.alert_remaining = 0.0;
        beh.lost_elapsed = 0.0;
        beh.wait_remaining = 0.0;
        beh.search_remaining = 0.0;
        beh.noticed_target_id = null;
        beh.heard_target_id = null;
        beh.state = resumed;
        this._emit(events, "home_reached", {
          position: clone(beh.position), home: clone(beh.home), resumed_state: resumed
        });
        this._emit(events, "state_changed", { from: "return", to: resumed, reason: "home_reached" });
        if (resumed === "patrol") {
          decision = this._decision(beh, profile, "patrol", null, null, clone(beh.patrol_goal),
            false, "patrol", "patrol_move", null);
        } else {
          decision = this._decision(beh, profile, "idle", null, null, null, false, null, "idle", null);
        }
      } else {
        decision = this._return_decision(beh, profile);
      }
    } else {
      decision = this._dead_decision(beh, profile);
    }

    var pendingHelp = [];
    if (beh.state === "chase" && beh.target_id !== null) {
      var sa = profile.social_aggro;
      if (sa.enabled && beh.help_called_for !== beh.target_id) {
        var ts = this._find_target(normTargets, beh.target_id);
        if (ts !== null) pendingHelp = this._auto_help(beh, profile, ts, events);
      }
    }

    var newSig = this._signature(beh);
    var changed = events.length > 0 || oldSig !== newSig;
    if (dt === 0) {
      if (changed) {
        beh.revision += 1;
        this.revision += 1;
      } else {
        beh.revision = oldRev;
        this.revision = oldSysRev;
      }
    }
    if (events.length > 0) this._flush_events(beh.id, events, this.revision);
    this._flush_helpers(pendingHelp);
    decision.revision = beh.revision;
    decision.tick_count = beh.tick_count;
    beh.last_decision = clone(decision);
    return clone(decision);
  };
  EnemyBehaviorSystem.prototype.on_damaged = function (behaviorId, attacker, amount) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    var attR = normTarget(attacker);
    if (attR.err) return attR.err;
    var att = attR.target;
    var profile = this._profiles[beh.profile_id];
    if (beh.state === "dead") return fail("behavior_dead", "id", "behavior is dead");
    if (amount !== undefined && amount !== null && (!isNum(amount) || amount < 0)) {
      return fail("invalid_threat", "amount", "amount must be finite number >= 0");
    }
    if (!profile.provoke_on_damage) {
      return { ok: true, provoked: false, reason: "provoke_disabled", decision: clone(beh.last_decision) };
    }
    if (beh.state === "return" && profile.leash_radius !== null) {
      var dHomeAtt = dist(att, beh.home);
      if (dHomeAtt > profile.leash_radius + EPS) {
        return { ok: true, provoked: false, reason: "out_of_leash", decision: clone(beh.last_decision) };
      }
    }
    var events = [];
    var old = beh.state;
    var d = dist(beh.position, att);
    var threatRes = null;
    if (profile.threat_table.enabled) {
      threatRes = this._threat_add_raw(beh, profile, att.id,
        amount === undefined || amount === null ? 1.0 : Number(amount), "damaged", events);
    }
    beh.target_id = att.id;
    beh.last_known_position = { x: att.x, y: att.y };
    beh.alert_target_id = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    beh.noticed_target_id = null;
    beh.help_called_for = null;
    beh.search_remaining = 0.0;
    beh.heard_target_id = null;
    beh.patrol_reached = false;
    if (old !== "chase") {
      beh.state = "chase";
      this._emit(events, "state_changed", { from: old, to: "chase", reason: "provoked" });
    }
    this._emit(events, "provoked", { attacker_id: att.id, distance: r6(d) });
    this._emit(events, "target_acquired", { target_id: att.id, distance: r6(d), reason: "provoked" });
    var pendingHelp = [];
    if (profile.social_aggro.enabled) pendingHelp = this._auto_help(beh, profile, att, events);
    beh.revision += 1;
    this.revision += 1;
    this._flush_events(beh.id, events, this.revision);
    this._flush_helpers(pendingHelp);
    var decision = this._chase_decision(beh, profile, att, d, "provoked");
    beh.last_decision = clone(decision);
    var out = { ok: true, provoked: true, decision: clone(decision) };
    if (threatRes !== null) out.threat = threatRes;
    return out;
  };
  EnemyBehaviorSystem.prototype.force_target = function (behaviorId, target) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    var tgtR = normTarget(target);
    if (tgtR.err) return tgtR.err;
    var tgt = tgtR.target;
    var profile = this._profiles[beh.profile_id];
    if (beh.state === "dead") return fail("behavior_dead", "id", "behavior is dead");
    var events = [];
    var old = beh.state;
    var d = dist(beh.position, tgt);
    if (profile.threat_table.enabled) {
      this._threat_add_raw(beh, profile, tgt.id, 1.0, "forced", events);
    }
    beh.target_id = tgt.id;
    beh.last_known_position = { x: tgt.x, y: tgt.y };
    beh.alert_target_id = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    beh.noticed_target_id = null;
    beh.help_called_for = null;
    beh.search_remaining = 0.0;
    beh.heard_target_id = null;
    beh.patrol_reached = false;
    if (old !== "chase") {
      beh.state = "chase";
      this._emit(events, "state_changed", { from: old, to: "chase", reason: "forced" });
    }
    this._emit(events, "target_acquired", { target_id: tgt.id, distance: r6(d), reason: "forced" });
    var pendingHelp = [];
    if (profile.social_aggro.enabled) pendingHelp = this._auto_help(beh, profile, tgt, events);
    beh.revision += 1;
    this.revision += 1;
    this._flush_events(beh.id, events, this.revision);
    this._flush_helpers(pendingHelp);
    var decision = this._chase_decision(beh, profile, tgt, d, "forced");
    beh.last_decision = clone(decision);
    return clone(decision);
  };
  EnemyBehaviorSystem.prototype.clear_target = function (behaviorId, reason) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    var beh = this._behaviors[behaviorId];
    var profile = this._profiles[beh.profile_id];
    if (typeof reason !== "string" || reason.trim().length === 0) reason = "manual";
    if (beh.state === "dead") return clone(beh.last_decision);
    if ((beh.state === "idle" || beh.state === "patrol" || beh.state === "return") &&
      beh.target_id === null && beh.alert_target_id === null) {
      return clone(beh.last_decision);
    }
    var events = [];
    var old = beh.state;
    if (beh.target_id !== null) this._emit(events, "target_lost", { target_id: beh.target_id, reason: reason });
    beh.target_id = null;
    beh.alert_target_id = null;
    beh.last_known_position = null;
    beh.alert_remaining = 0.0;
    beh.lost_elapsed = 0.0;
    beh.noticed_target_id = null;
    beh.help_called_for = null;
    beh.search_remaining = 0.0;
    beh.heard_target_id = null;
    beh.patrol_reached = false;
    beh.threat_table = {};
    beh.state = "return";
    if (old !== "return") this._emit(events, "state_changed", { from: old, to: "return", reason: reason });
    this._emit(events, "return_started", { reason: reason });
    beh.revision += 1;
    this.revision += 1;
    this._flush_events(beh.id, events, this.revision);
    var decision = this._return_decision(beh, profile);
    beh.last_decision = clone(decision);
    return clone(decision);
  };
  EnemyBehaviorSystem.prototype.get_decision = function (behaviorId) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
    return clone(this._behaviors[behaviorId].last_decision);
  };
  EnemyBehaviorSystem.prototype.get_view = function (behaviorId) {
    if (!hasOwn.call(this._behaviors, behaviorId)) return null;
    var b = this._behaviors[behaviorId];
    return this._view(b, this._profiles[b.profile_id]);
  };
  EnemyBehaviorSystem.prototype.list_views = function () {
    return this.list_behaviors();
  };
  EnemyBehaviorSystem.prototype.get_summary = function () {
    var states = {};
    for (var i = 0; i < STATES.length; i++) states[STATES[i]] = 0;
    for (var j = 0; j < this._behavior_order.length; j++) {
      var b = this._behaviors[this._behavior_order[j]];
      states[b.state] = (states[b.state] || 0) + 1;
    }
    return {
      profile_count: this._profile_order.length,
      behavior_count: this._behavior_order.length,
      states: states,
      revision: this.revision,
      events_total: this.events_total,
      pending_events: this._events.length,
      dropped_events: this.dropped_events,
      tick_calls: this.tick_calls,
      failed_ticks: this.failed_ticks
    };
  };
  EnemyBehaviorSystem.prototype._snapshot_behavior = function (beh) {
    var out = {};
    for (var i = 0; i < SNAPSHOT_BEHAVIOR_KEYS.length; i++) out[SNAPSHOT_BEHAVIOR_KEYS[i]] = clone(beh[SNAPSHOT_BEHAVIOR_KEYS[i]]);
    return out;
  };
  EnemyBehaviorSystem.prototype.export_snapshot = function (behaviorId) {
    var selected = [];
    if (behaviorId !== undefined && behaviorId !== null) {
      if (!hasOwn.call(this._behaviors, behaviorId)) return fail("unknown_behavior", "id", "unknown behavior");
      selected.push(this._behaviors[behaviorId]);
    } else {
      for (var i = 0; i < this._behavior_order.length; i++) selected.push(this._behaviors[this._behavior_order[i]]);
    }
    var profiles = [];
    for (var j = 0; j < this._profile_order.length; j++) profiles.push(clone(this._profiles[this._profile_order[j]]));
    var behaviors = [];
    for (var k = 0; k < selected.length; k++) behaviors.push(this._snapshot_behavior(selected[k]));
    return {
      schema: SNAPSHOT_SCHEMA, version: VERSION,
      revision: this.revision, profiles: profiles, behaviors: behaviors
    };
  };
  EnemyBehaviorSystem.prototype.import_snapshot = function (snapshot) {
    function bad(field, msg) { return fail("invalid_snapshot", field, msg); }
    if (!isDict(snapshot)) return bad("snapshot", "snapshot must be object");
    if (snapshot.schema !== SNAPSHOT_SCHEMA) return bad("schema", "must be " + SNAPSHOT_SCHEMA);
    var topKeys = Object.keys(snapshot);
    for (var ti = 0; ti < topKeys.length; ti++) {
      if (["schema", "version", "revision", "profiles", "behaviors"].indexOf(topKeys[ti]) < 0) {
        return bad(topKeys[ti], "unknown snapshot field");
      }
    }
    if (!Array.isArray(snapshot.profiles)) return bad("profiles", "profiles must be array");
    if (!Array.isArray(snapshot.behaviors)) return bad("behaviors", "behaviors must be array");
    var snapRev = snapshot.revision === undefined ? 0 : snapshot.revision;
    if (!isInt(snapRev) || snapRev < 0) return bad("revision", "revision must be integer >= 0");
    if (snapshot.profiles.length > this.config.max_profiles) return bad("profiles", "profile limit exceeded");
    if (snapshot.behaviors.length > this.config.max_behaviors) return bad("behaviors", "behavior limit exceeded");
    var profilesMap = {}, profileOrder = [];
    for (var i = 0; i < snapshot.profiles.length; i++) {
      var pr = normalizeProfile(snapshot.profiles[i], this.config.strict_unknown_fields);
      if (pr.err) return bad("profiles[" + i + "]", pr.err.message || pr.err.error);
      if (hasOwn.call(profilesMap, pr.profile.id)) return bad("profiles[" + i + "].id", "duplicate profile id");
      profilesMap[pr.profile.id] = pr.profile;
      profileOrder.push(pr.profile.id);
    }
    var behaviorsMap = {}, behaviorOrder = [];
    for (var b = 0; b < snapshot.behaviors.length; b++) {
      var base = "behaviors[" + b + "]";
      var raw = snapshot.behaviors[b];
      if (!isDict(raw)) return bad(base, "behavior snapshot must be object");
      var rks = Object.keys(raw);
      for (var rki = 0; rki < rks.length; rki++) {
        if (SNAPSHOT_BEHAVIOR_KEYS.indexOf(rks[rki]) < 0) return bad(base + "." + rks[rki], "unknown field");
      }
      for (var rki2 = 0; rki2 < SNAPSHOT_BEHAVIOR_KEYS.length; rki2++) {
        if (!hasOwn.call(raw, SNAPSHOT_BEHAVIOR_KEYS[rki2])) return bad(base + "." + SNAPSHOT_BEHAVIOR_KEYS[rki2], "missing field");
      }
      if (!isStr(raw.id)) return bad(base + ".id", "id must be non-empty string");
      var bid = raw.id;
      if (hasOwn.call(behaviorsMap, bid)) return bad(base + ".id", "duplicate behavior id");
      if (!isStr(raw.profile_id) || !hasOwn.call(profilesMap, raw.profile_id)) {
        return bad(base + ".profile_id", "profile not found in snapshot");
      }
      var homeR = validatePosition(raw.home, base + ".home");
      if (homeR.err) return bad(homeR.err.field || base + ".home", homeR.err.message);
      var posR = validatePosition(raw.position, base + ".position");
      if (posR.err) return bad(posR.err.field || base + ".position", posR.err.message);
      var facR = normFacing(raw.facing, base + ".facing");
      if (facR.err) return bad(facR.err.field || base + ".facing", facR.err.message);
      if (STATES.indexOf(raw.state) < 0) return bad(base + ".state", "unknown state");
      var nullableStr = ["target_id", "alert_target_id", "help_called_for", "noticed_target_id", "heard_target_id"];
      for (var ns = 0; ns < nullableStr.length; ns++) {
        var nv = raw[nullableStr[ns]];
        if (nv !== null && !isStr(nv)) return bad(base + "." + nullableStr[ns], "must be non-empty string or null");
      }
      if (raw.phase_tag !== null && !isStr(raw.phase_tag)) return bad(base + ".phase_tag", "phase_tag must be non-empty string or null");
      var lkp = raw.last_known_position;
      if (lkp !== null) {
        var lkR = validatePosition(lkp, base + ".last_known_position");
        if (lkR.err) return bad(lkR.err.field || base + ".last_known_position", lkR.err.message);
        lkp = lkR.position;
      }
      var pg = raw.patrol_goal;
      if (pg !== null) {
        var pgR = validatePosition(pg, base + ".patrol_goal");
        if (pgR.err) return bad(pgR.err.field || base + ".patrol_goal", pgR.err.message);
        pg = pgR.position;
      }
      if (!isDict(raw.threat_table)) return bad(base + ".threat_table", "threat_table must be object");
      var threatTable = {};
      var ttKeys = Object.keys(raw.threat_table);
      for (var tti = 0; tti < ttKeys.length; tti++) {
        var tid = ttKeys[tti];
        var tv = raw.threat_table[tid];
        if (!isStr(tid)) return bad(base + ".threat_table", "target id must be non-empty string");
        if (!isNum(tv) || tv <= 0) return bad(base + ".threat_table." + tid, "threat must be finite number > 0");
        threatTable[tid] = Number(tv);
      }
      var timerKeys = ["alert_remaining", "lost_elapsed", "wait_remaining", "search_remaining"];
      for (var tmi = 0; tmi < timerKeys.length; tmi++) {
        var tval = raw[timerKeys[tmi]];
        if (!isNum(tval) || tval < 0) return bad(base + "." + timerKeys[tmi], "must be finite number >= 0");
      }
      if (!isInt(raw.patrol_index) || raw.patrol_index < 0) return bad(base + ".patrol_index", "must be integer >= 0");
      if (!isInt(raw.patrol_dir) || (raw.patrol_dir !== 1 && raw.patrol_dir !== -1)) return bad(base + ".patrol_dir", "must be 1 or -1");
      if (!isBool(raw.patrol_reached)) return bad(base + ".patrol_reached", "must be boolean");
      var selOverride = raw.selector_override;
      if (selOverride !== null) {
        var sn = normalizeSelector(selOverride, base + ".selector_override", "invalid_snapshot");
        if (sn.err) return sn.err;
        selOverride = sn.selector;
      }
      if (!isInt(raw.revision) || raw.revision < 0) return bad(base + ".revision", "must be integer >= 0");
      if (!isInt(raw.tick_count) || raw.tick_count < 0) return bad(base + ".tick_count", "must be integer >= 0");
      if (!isDict(raw.meta)) return bad(base + ".meta", "meta must be object");
      if (raw.last_decision !== null && !isDict(raw.last_decision)) return bad(base + ".last_decision", "last_decision must be object or null");
      behaviorsMap[bid] = {
        id: bid, profile_id: raw.profile_id,
        home: homeR.position, position: posR.position, facing: facR.facing,
        state: raw.state, target_id: raw.target_id, alert_target_id: raw.alert_target_id,
        last_known_position: lkp, threat_table: threatTable,
        help_called_for: raw.help_called_for,
        alert_remaining: Number(raw.alert_remaining),
        lost_elapsed: Number(raw.lost_elapsed),
        wait_remaining: Number(raw.wait_remaining),
        search_remaining: Number(raw.search_remaining),
        patrol_index: raw.patrol_index, patrol_dir: raw.patrol_dir,
        patrol_goal: pg, patrol_reached: raw.patrol_reached,
        noticed_target_id: raw.noticed_target_id, heard_target_id: raw.heard_target_id,
        phase_tag: raw.phase_tag, selector_override: selOverride,
        revision: raw.revision, tick_count: raw.tick_count,
        meta: clone(raw.meta), last_decision: clone(raw.last_decision)
      };
      behaviorOrder.push(bid);
    }
    this._profiles = profilesMap;
    this._profile_order = profileOrder;
    this._behaviors = behaviorsMap;
    this._behavior_order = behaviorOrder;
    this._events = [];
    this.revision = snapRev;
    this.events_total = 0;
    this.dropped_events = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
    return { ok: true, profile_count: profileOrder.length, behavior_count: behaviorOrder.length, revision: this.revision };
  };
  EnemyBehaviorSystem.prototype.drain_events = function () {
    var out = clone(this._events);
    this._events = [];
    return out;
  };
  EnemyBehaviorSystem.prototype.reset_runtime = function () {
    this._behaviors = {};
    this._behavior_order = [];
    this._events = [];
    this.revision = 0;
    this.events_total = 0;
    this.dropped_events = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
    return this;
  };
  EnemyBehaviorSystem.prototype.reset = function () {
    this._profiles = {};
    this._profile_order = [];
    this._los_provider = null;
    this._path_provider = null;
    return this.reset_runtime();
  };

  // camelCase method aliases
  EnemyBehaviorSystem.prototype.registerProfile = EnemyBehaviorSystem.prototype.register_profile;
  EnemyBehaviorSystem.prototype.getProfile = EnemyBehaviorSystem.prototype.get_profile;
  EnemyBehaviorSystem.prototype.listProfiles = EnemyBehaviorSystem.prototype.list_profiles;
  EnemyBehaviorSystem.prototype.hasProfile = EnemyBehaviorSystem.prototype.has_profile;
  EnemyBehaviorSystem.prototype.createBehavior = EnemyBehaviorSystem.prototype.create_behavior;
  EnemyBehaviorSystem.prototype.removeBehavior = EnemyBehaviorSystem.prototype.remove_behavior;
  EnemyBehaviorSystem.prototype.hasBehavior = EnemyBehaviorSystem.prototype.has_behavior;
  EnemyBehaviorSystem.prototype.getBehavior = EnemyBehaviorSystem.prototype.get_behavior;
  EnemyBehaviorSystem.prototype.listBehaviors = EnemyBehaviorSystem.prototype.list_behaviors;
  EnemyBehaviorSystem.prototype.setPosition = EnemyBehaviorSystem.prototype.set_position;
  EnemyBehaviorSystem.prototype.setFacing = EnemyBehaviorSystem.prototype.set_facing;
  EnemyBehaviorSystem.prototype.setLosProvider = EnemyBehaviorSystem.prototype.set_los_provider;
  EnemyBehaviorSystem.prototype.setPathProvider = EnemyBehaviorSystem.prototype.set_path_provider;
  EnemyBehaviorSystem.prototype.setTargetSelector = EnemyBehaviorSystem.prototype.set_target_selector;
  EnemyBehaviorSystem.prototype.setProfile = EnemyBehaviorSystem.prototype.set_profile;
  EnemyBehaviorSystem.prototype.exportSnapshot = EnemyBehaviorSystem.prototype.export_snapshot;
  EnemyBehaviorSystem.prototype.importSnapshot = EnemyBehaviorSystem.prototype.import_snapshot;
  EnemyBehaviorSystem.prototype.addThreat = EnemyBehaviorSystem.prototype.add_threat;
  EnemyBehaviorSystem.prototype.getThreatTable = EnemyBehaviorSystem.prototype.get_threat_table;
  EnemyBehaviorSystem.prototype.markDead = EnemyBehaviorSystem.prototype.mark_dead;
  EnemyBehaviorSystem.prototype.onDamaged = EnemyBehaviorSystem.prototype.on_damaged;
  EnemyBehaviorSystem.prototype.forceTarget = EnemyBehaviorSystem.prototype.force_target;
  EnemyBehaviorSystem.prototype.clearTarget = EnemyBehaviorSystem.prototype.clear_target;
  EnemyBehaviorSystem.prototype.getDecision = EnemyBehaviorSystem.prototype.get_decision;
  EnemyBehaviorSystem.prototype.getView = EnemyBehaviorSystem.prototype.get_view;
  EnemyBehaviorSystem.prototype.listViews = EnemyBehaviorSystem.prototype.list_views;
  EnemyBehaviorSystem.prototype.getSummary = EnemyBehaviorSystem.prototype.get_summary;
  EnemyBehaviorSystem.prototype.drainEvents = EnemyBehaviorSystem.prototype.drain_events;
  EnemyBehaviorSystem.prototype.resetRuntime = EnemyBehaviorSystem.prototype.reset_runtime;

  function createEnemyBehaviorSystem(config) {
    return new EnemyBehaviorSystem(config);
  }

  // ------------------------------------------------------------ presets
  function createDefaultProfiles() {
    var raw = [
      {
        id: "skeleton_active", name: "骷髅战士（主动）", initiative: "active",
        alert_radius: 220.0, chase_radius: 380.0, attack_range: 46.0,
        alert_delay: 0.35, forget_delay: 1.2, provoke_on_damage: true,
        team: "monster", patrol: { mode: "radius", radius: 90.0, wait_seconds: 1.5 },
        tags: ["preset", "melee"], meta: { render: "skeleton" }
      },
      {
        id: "skeleton_elite_active", name: "骷髅精英（主动）", initiative: "active",
        alert_radius: 240.0, chase_radius: 460.0, leash_radius: 420.0,
        attack_range: 54.0, alert_delay: 0.4, forget_delay: 1.5,
        provoke_on_damage: true, team: "monster",
        patrol: { mode: "radius", radius: 90.0, wait_seconds: 1.2 },
        tags: ["preset", "elite"], meta: { render: "skeleton_elite" }
      },
      {
        id: "cave_bat_passive", name: "洞穴蝙蝠（被动）", initiative: "passive",
        alert_radius: 160.0, chase_radius: 280.0, leash_radius: 260.0,
        attack_range: 34.0, alert_delay: 0.6, forget_delay: 2.0,
        provoke_on_damage: true, team: "monster",
        patrol: {
          mode: "route", loop: "pingpong", wait_seconds: 0.8, start_index: 0,
          route: [
            { x: 120.0, y: 120.0 }, { x: 280.0, y: 120.0 },
            { x: 280.0, y: 224.0 }, { x: 120.0, y: 224.0 }
          ]
        },
        tags: ["preset", "patrol"], meta: { render: "bat" }
      },
      {
        id: "training_dummy_static", name: "训练木桩（被动）", initiative: "passive",
        alert_radius: 80.0, chase_radius: 120.0, attack_range: null,
        alert_delay: 0.0, forget_delay: 0.0, provoke_on_damage: false,
        team: "monster", patrol: { mode: "none" },
        tags: ["preset", "dummy"], meta: { render: "dummy" }
      }
    ];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var r = normalizeProfile(raw[i], true);
      if (r.err) throw new EnemyBehaviorError(r.err.error, r.err.field, r.err.message);
      out.push(r.profile);
    }
    return out;
  }

  // ------------------------------------------------------------ legacy helper
  function fromLegacyMonster(monsterDef, options) {
    function bad(field, msg) { return fail("invalid_legacy_definition", field, msg); }
    if (!isDict(monsterDef)) return bad("monsterDef", "monsterDef must be object");
    if (options === undefined || options === null) options = {};
    if (!isDict(options)) return bad("options", "options must be object");
    if (!isStr(monsterDef.id)) return bad("id", "monster id must be non-empty string");
    var ai = monsterDef.ai === undefined ? "chaser" : monsterDef.ai;
    if (ai !== "chaser" && ai !== "dummy") return bad("ai", "ai must be chaser or dummy");
    var aggro = monsterDef.aggro_range === undefined ? 160.0 : monsterDef.aggro_range;
    if (!isNum(aggro) || aggro <= 0) return bad("aggro_range", "aggro_range must be finite number > 0");
    var patrolRadius = monsterDef.patrol_radius === undefined ? 0.0 : monsterDef.patrol_radius;
    if (!isNum(patrolRadius) || patrolRadius < 0) return bad("patrol_radius", "patrol_radius must be finite number >= 0");
    var attackRange = null;
    if (monsterDef.attack_range !== undefined && monsterDef.attack_range !== null) {
      if (!isNum(monsterDef.attack_range) || monsterDef.attack_range <= 0) {
        return bad("attack_range", "attack_range must be finite number > 0");
      }
      attackRange = Number(monsterDef.attack_range);
    }
    var pid = options.profile_id === undefined ? monsterDef.id + "_legacy" : options.profile_id;
    if (!isStr(pid)) return bad("profile_id", "profile_id must be non-empty string");
    var name = monsterDef.name === undefined ? "" : monsterDef.name;
    if (typeof name !== "string") return bad("name", "name must be string");
    var profile;
    if (ai === "dummy") {
      var alertDummy = Math.max(Number(aggro), 1.0);
      profile = {
        id: pid, name: name, initiative: "passive",
        alert_radius: alertDummy, chase_radius: alertDummy * 1.5,
        leash_radius: null, attack_range: attackRange,
        alert_delay: 0.0, forget_delay: 0.0, provoke_on_damage: false,
        team: null, patrol: { mode: "none" },
        tags: ["legacy"], meta: { legacy_ai: "dummy" }
      };
    } else {
      var alertChaser = Number(aggro);
      profile = {
        id: pid, name: name, initiative: "active",
        alert_radius: alertChaser, chase_radius: alertChaser * 1.5,
        leash_radius: null, attack_range: attackRange,
        alert_delay: 0.0, forget_delay: 0.0, provoke_on_damage: true,
        team: null,
        patrol: patrolRadius > 0
          ? { mode: "radius", radius: Number(patrolRadius), wait_seconds: 0.0 }
          : { mode: "none" },
        tags: ["legacy"], meta: { legacy_ai: "chaser" }
      };
    }
    var r = normalizeProfile(profile, true);
    if (r.err) return bad(r.err.field || "profile", r.err.message || "invalid profile");
    return r.profile;
  }
  function fromLegacyBehavior(monsterDef, options) {
    if (options === undefined || options === null) options = {};
    if (!isDict(options)) return fail("invalid_legacy_definition", "options", "options must be object");
    var opts = {};
    if (options.profile_id !== undefined) opts.profile_id = options.profile_id;
    var prof = fromLegacyMonster(monsterDef, opts);
    if (isErrObject(prof)) return prof;
    if (!isDict(monsterDef)) return fail("invalid_legacy_definition", "monsterDef", "monsterDef must be object");
    var bid = options.behavior_id === undefined ? monsterDef.id : options.behavior_id;
    if (!isStr(bid)) return fail("invalid_behavior", "behavior_id", "behavior_id must be non-empty string");
    if (options.home === undefined) return fail("invalid_behavior", "home", "home is required");
    var hr = validatePosition(options.home, "home");
    if (hr.err) return hr.err;
    var pos;
    if (options.position === undefined || options.position === null) pos = clone(hr.position);
    else {
      var pr = validatePosition(options.position, "position");
      if (pr.err) return pr.err;
      pos = pr.position;
    }
    var meta = options.meta === undefined ? {} : options.meta;
    if (!isDict(meta)) return fail("invalid_behavior", "meta", "meta must be object");
    return {
      ok: true, profile: prof, behavior_id: bid,
      init: { id: bid, profile_id: prof.id, home: hr.position, position: pos, meta: clone(meta) }
    };
  }

  // ------------------------------------------------------------ deterministic demo
  function demoRun() {
    var sys = createEnemyBehaviorSystem();
    var profiles = {}, list = createDefaultProfiles(), i;
    for (i = 0; i < list.length; i++) profiles[list[i].id] = list[i];
    for (i = 0; i < list.length; i++) sys.register_profile(list[i]);
    function spawn(pid, bid, home, kw) {
      var raw = { id: bid, profile_id: pid, home: home };
      if (kw) for (var k in kw) if (hasOwn.call(kw, k)) raw[k] = kw[k];
      return sys.create_behavior(raw).id;
    }
    var out = { profiles: list.map(function (p) { return p.id; }), cases: {}, events: {} };
    // 1) 主动怪
    sys.reset_runtime();
    sys.register_profile(profiles.skeleton_active);
    var bid = spawn("skeleton_active", "sk1", { x: 0.0, y: 0.0 });
    var seq = [];
    var res = sys.tick(bid, 0.2, [{ id: "player", x: 100.0, y: 0.0 }]);
    seq.push(["enter_alert", res.mode, res.reason, res.alert_target_id]);
    res = sys.tick(bid, 0.2, [{ id: "player", x: 100.0, y: 0.0 }]);
    seq.push(["alert_wait", res.mode, res.reason, res.alert_target_id]);
    res = sys.tick(bid, 0.2, [{ id: "player", x: 100.0, y: 0.0 }]);
    seq.push(["lock", res.mode, res.reason, res.target_id]);
    sys.set_position(bid, { x: 60.0, y: 0.0 });
    res = sys.tick(bid, 0.1, [{ id: "player", x: 100.0, y: 0.0 }]);
    seq.push(["attack_range", res.mode, res.reason, res.in_attack_range]);
    var ev = sys.drain_events();
    out.cases.active = {
      seq: seq, events: ev.map(function (e) { return e.type; }), summary: sys.get_summary()
    };
    // 2) 被动怪
    sys.reset_runtime();
    sys.register_profile(profiles.cave_bat_passive);
    bid = spawn("cave_bat_passive", "bat1", { x: 120.0, y: 120.0 });
    out.cases.passive = {};
    var d1 = sys.tick(bid, 0.2, [{ id: "player", x: 210.0, y: 120.0 }]);
    var ev1 = sys.drain_events();
    out.cases.passive.noticed = {
      mode: d1.mode, alert: d1.alert_target_id,
      events: ev1.map(function (e) { return e.type; })
    };
    sys.tick(bid, 0.2, [{ id: "player", x: 210.0, y: 120.0 }]);
    sys.drain_events();
    var d2 = sys.tick(bid, 0.5, [{ id: "player", x: 210.0, y: 120.0 }]);
    var ev2 = sys.drain_events();
    out.cases.passive.timeout = {
      mode: d2.mode, reason: d2.reason,
      events: ev2.map(function (e) { return e.type; })
    };
    sys.tick(bid, 0.1, [{ id: "player", x: 900.0, y: 900.0 }]);
    sys.drain_events();
    sys.tick(bid, 0.1, [{ id: "player", x: 210.0, y: 120.0 }]);
    sys.drain_events();
    var provoke = sys.on_damaged(bid, { id: "player", x: 210.0, y: 120.0 });
    out.cases.passive.provoke = {
      provoked: provoke.provoked, mode: provoke.decision.mode,
      reason: provoke.decision.reason,
      events: sys.drain_events().map(function (e) { return e.type; })
    };
    sys.set_position(bid, { x: 120.0, y: 400.0 });
    var chaseEv = sys.tick(bid, 0.1, [{ id: "player", x: 210.0, y: 120.0 }]);
    var ev3 = sys.drain_events();
    out.cases.passive.leash = {
      mode: chaseEv.mode, reason: chaseEv.reason,
      events: ev3.map(function (e) { return e.type; }),
      payloads: ev3.map(function (e) { return e.payload; })
    };
    sys.set_position(bid, { x: 120.0, y: 120.0 });
    var home = sys.tick(bid, 0.1, [{ id: "player", x: 900.0, y: 900.0 }]);
    var ev4 = sys.drain_events();
    out.cases.passive.home = {
      mode: home.mode, reason: home.reason,
      events: ev4.map(function (e) { return e.type; })
    };
    // 3) 训练木桩
    sys.reset_runtime();
    sys.register_profile(profiles.training_dummy_static);
    bid = spawn("training_dummy_static", "dummy1", { x: 0.0, y: 0.0 });
    var dummyHit = sys.on_damaged(bid, { id: "player", x: 10.0, y: 0.0 });
    out.cases.dummy = {
      provoked: dummyHit.provoked, reason: dummyHit.reason,
      events: sys.drain_events().map(function (e) { return e.type; })
    };
    // 4) 旧定义兼容映射
    var legacy = fromLegacyMonster({
      id: "mob1", name: "旧怪", ai: "chaser", aggro_range: 100.0,
      patrol_radius: 30.0, attack_range: 20.0
    });
    out.cases.legacy = {
      id: legacy.id, initiative: legacy.initiative,
      alert_radius: legacy.alert_radius, chase_radius: legacy.chase_radius,
      attack_range: legacy.attack_range, patrol_mode: legacy.patrol.mode,
      patrol_radius: legacy.patrol.radius, provoke: legacy.provoke_on_damage
    };
    // 5) P1 视锥视野
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_cone", name: "视锥怪", initiative: "active",
      alert_radius: 200.0, chase_radius: 300.0, attack_range: 30.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" },
      perception: { shape: "cone", fov_degrees: 90.0, requires_los: false }
    });
    bid = spawn("p1_cone", "cone1", { x: 0.0, y: 0.0 }, { facing: { x: 1.0, y: 0.0 } });
    var dOut = sys.tick(bid, 0.1, [{ id: "player", x: 50.0, y: 60.0 }]);
    var dIn = sys.tick(bid, 0.1, [{ id: "player", x: 50.0, y: 30.0 }]);
    out.cases.p1_fov = {
      outside: [dOut.mode, dOut.reason],
      inside: [dIn.mode, dIn.reason, dIn.target_id],
      facing: sys.get_view(bid).facing
    };
    // 6) P1 仇恨表与目标切换
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_threat", name: "仇恨怪", initiative: "active",
      alert_radius: 200.0, chase_radius: 300.0, attack_range: 20.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" },
      threat_table: { enabled: true, switch_ratio: 1.2, decay_per_second: 0.0 }
    });
    bid = spawn("p1_threat", "th1", { x: 0.0, y: 0.0 });
    sys.force_target(bid, { id: "A", x: 10.0, y: 0.0 });
    sys.drain_events();
    sys.add_threat(bid, "B", 10.0);
    var sw = sys.tick(bid, 0.1, [{ id: "A", x: 10.0, y: 0.0 }, { id: "B", x: 15.0, y: 0.0 }]);
    var swEv = sys.drain_events();
    out.cases.p1_threat = {
      target: sw.target_id, mode: sw.mode, reason: sw.reason,
      table: sys.get_threat_table(bid),
      events: swEv.map(function (e) { return e.type; }),
      switch_reason: swEv.length > 0 && swEv[swEv.length - 1].payload.reason !== undefined
        ? swEv[swEv.length - 1].payload.reason : null
    };
    // 7) P1 群体呼叫
    sys.reset_runtime();
    var p1Profiles = [
      { id: "p1_caller", name: "p1_caller", initiative: "active", alert_radius: 200.0,
        chase_radius: 300.0, attack_range: 20.0, alert_delay: 0.0, forget_delay: 0.5,
        provoke_on_damage: true, team: "monster", patrol: { mode: "none" },
        social_aggro: { enabled: true, radius: 150.0 } },
      { id: "p1_ally", name: "p1_ally", initiative: "active", alert_radius: 200.0,
        chase_radius: 300.0, attack_range: 20.0, alert_delay: 0.0, forget_delay: 0.5,
        provoke_on_damage: true, team: "monster", patrol: { mode: "none" } },
      { id: "p1_other_team", name: "p1_other_team", initiative: "active", alert_radius: 200.0,
        chase_radius: 300.0, attack_range: 20.0, alert_delay: 0.0, forget_delay: 0.5,
        provoke_on_damage: true, team: "hero", patrol: { mode: "none" } }
    ];
    for (i = 0; i < p1Profiles.length; i++) sys.register_profile(p1Profiles[i]);
    spawn("p1_caller", "c1", { x: 0.0, y: 0.0 });
    spawn("p1_ally", "a1", { x: 50.0, y: 0.0 });
    spawn("p1_ally", "a2", { x: 400.0, y: 0.0 });
    spawn("p1_other_team", "a3", { x: 60.0, y: 0.0 });
    sys.drain_events();
    var sc = sys.tick("c1", 0.1, [{ id: "player", x: 60.0, y: 0.0 }]);
    var scEv = sys.drain_events();
    var call = null;
    for (i = 0; i < scEv.length; i++) if (scEv[i].type === "call_for_help") call = scEv[i];
    out.cases.p1_social = {
      caller: [sc.mode, sc.target_id],
      events: scEv.map(function (e) { return e.type; }),
      helpers: call ? call.payload.helpers : [],
      ally: [sys.get_view("a1").state, sys.get_view("a1").target_id],
      far: sys.get_view("a2").state,
      other_team: sys.get_view("a3").state
    };
    // 8) P1 听觉/潜行 + investigate/search/return
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_listener", name: "听觉怪", initiative: "active",
      alert_radius: 80.0, chase_radius: 300.0, attack_range: 20.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" },
      perception: { shape: "circle", hearing_radius: 150.0 },
      search: { enabled: true, duration: 1.0 }
    });
    bid = spawn("p1_listener", "li1", { x: 0.0, y: 0.0 });
    var quiet = sys.tick(bid, 0.1, [{ id: "runner", x: 120.0, y: 0.0, noise_level: 0.0, stealth: 0.0 }]);
    var stealthy = sys.tick(bid, 0.1, [{ id: "runner", x: 120.0, y: 0.0, noise_level: 1.0, stealth: 5.0 }]);
    var heard = sys.tick(bid, 0.1, [{ id: "runner", x: 120.0, y: 0.0, noise_level: 1.0, stealth: 0.0 }]);
    var evHeard = sys.drain_events();
    out.cases.p1_hearing = {
      quiet: [quiet.mode, quiet.reason],
      stealthy: [stealthy.mode, stealthy.reason],
      heard: [heard.mode, heard.reason, heard.move_goal],
      noise_events: evHeard.map(function (e) { return e.type; }),
      noise_payload: evHeard.length > 0 ? evHeard[0].payload : null
    };
    sys.set_position(bid, { x: 120.0, y: 0.0 });
    var arrived = sys.tick(bid, 0.1, []);
    var evArr = sys.drain_events();
    out.cases.p1_hearing.arrived = [arrived.mode, arrived.reason, sys.get_view(bid).timers.search_remaining];
    out.cases.p1_hearing.arrived_events = evArr.map(function (e) { return e.type; });
    sys.tick(bid, 0.5, []);
    sys.drain_events();
    var done = sys.tick(bid, 0.5, []);
    var evDone = sys.drain_events();
    out.cases.p1_hearing.timeout = [done.mode, done.reason, sys.get_view(bid).state];
    out.cases.p1_hearing.timeout_events = evDone.map(function (e) { return e.type; });
    sys.set_position(bid, { x: 0.0, y: 0.0 });
    sys.force_target(bid, { id: "runner", x: 40.0, y: 0.0 });
    sys.drain_events();
    var lost = sys.tick(bid, 0.5, []);
    var evLost = sys.drain_events();
    out.cases.p1_hearing.lost_search = {
      mode: lost.mode, reason: lost.reason, goal: lost.move_goal,
      events: evLost.map(function (e) { return e.type; })
    };
    // 9) P1 目标优先级槽
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_selector", name: "选目标怪", initiative: "active",
      alert_radius: 200.0, chase_radius: 300.0, attack_range: 20.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" },
      target_selector: { mode: "tag_priority", tag_order: ["healer", "dps"] }
    });
    sys.register_profile({
      id: "p1_selector_threat", name: "仇恨选目标", initiative: "active",
      alert_radius: 200.0, chase_radius: 300.0, attack_range: 20.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" },
      threat_table: { enabled: true, switch_ratio: 1.2, decay_per_second: 0.0 },
      target_selector: { mode: "highest_threat" }
    });
    spawn("p1_selector", "sel1", { x: 0.0, y: 0.0 });
    var selTargets = [
      { id: "tank", x: 20.0, y: 0.0, tags: ["tank"] },
      { id: "dps", x: 40.0, y: 0.0, tags: ["dps"] },
      { id: "healer", x: 80.0, y: 0.0, tags: ["healer"] }
    ];
    var selTag = sys.tick("sel1", 0.1, selTargets);
    spawn("p1_selector", "sel2", { x: 300.0, y: 0.0 });
    sys.set_target_selector("sel2", { mode: "lowest_hp" });
    var hpTargets = [
      { id: "near_high", x: 310.0, y: 0.0, hp: 80.0 },
      { id: "far_low", x: 340.0, y: 0.0, hp: 20.0 }
    ];
    var selHp = sys.tick("sel2", 0.1, hpTargets);
    spawn("p1_selector_threat", "sel3", { x: 1000.0, y: 0.0 });
    sys.add_threat("sel3", "th_high", 5.0);
    sys.add_threat("sel3", "th_low", 1.0);
    var selThreat = sys.tick("sel3", 0.1, [
      { id: "th_low", x: 1010.0, y: 0.0 },
      { id: "th_high", x: 1050.0, y: 0.0 }
    ]);
    var badSel = sys.set_target_selector("sel1", { mode: "tag_priority", tag_order: [] });
    out.cases.p1_selector = {
      tag: selTag.target_id, lowest_hp: selHp.target_id,
      highest_threat: selThreat.target_id,
      bad_error: [badSel.error, badSel.field],
      view_selector: sys.get_view("sel2").target_selector
    };
    // 10) P1 Boss 阶段 set_profile
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_boss1", name: "Boss 一阶段", initiative: "active",
      alert_radius: 200.0, chase_radius: 400.0, attack_range: 30.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" }, phase_tag: "phase1"
    });
    sys.register_profile({
      id: "p1_boss2", name: "Boss 二阶段", initiative: "active",
      alert_radius: 260.0, chase_radius: 500.0, attack_range: 40.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" }, phase_tag: "phase2"
    });
    spawn("p1_boss1", "boss1", { x: 0.0, y: 0.0 });
    sys.tick("boss1", 0.1, [{ id: "player", x: 50.0, y: 0.0 }]);
    sys.drain_events();
    var vBefore = sys.get_view("boss1");
    var sw = sys.set_profile("boss1", "p1_boss2", { phase_tag: "phase2_enraged" });
    var swEv = sys.drain_events();
    var vAfter = sys.get_view("boss1");
    var bossHit = sys.tick("boss1", 0.1, [{ id: "player", x: 50.0, y: 0.0 }]);
    out.cases.p1_boss = {
      before: [vBefore.profile_id, vBefore.phase_tag, vBefore.state],
      after: [vAfter.profile_id, vAfter.phase_tag, vAfter.state],
      events: swEv.map(function (e) { return e.type; }),
      switched: sw.phase_tag, next_target: bossHit.target_id,
      bad_profile: sys.set_profile("boss1", "nope").error,
      bad_phase: sys.set_profile("boss1", "p1_boss2", { phase_tag: 1 }).error
    };
    // 11) P1 快照导入导出
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_snap", name: "快照怪", initiative: "passive",
      alert_radius: 150.0, chase_radius: 260.0, attack_range: 20.0,
      alert_delay: 0.2, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "radius", radius: 30.0, wait_seconds: 0.5 },
      perception: { shape: "circle", hearing_radius: 90.0 },
      search: { enabled: true, duration: 1.5 },
      threat_table: { enabled: true },
      target_selector: { mode: "lowest_hp" }
    });
    spawn("p1_snap", "snap1", { x: 0.0, y: 0.0 });
    sys.tick("snap1", 0.1, [{ id: "p", x: 30.0, y: 0.0 }]);
    sys.add_threat("snap1", "p", 2.0);
    var snap = sys.export_snapshot();
    var sys2 = createEnemyBehaviorSystem();
    var imp = sys2.import_snapshot(snap);
    var viewEq = JSON.stringify(sys.get_view("snap1")) === JSON.stringify(sys2.get_view("snap1"));
    var d1 = sys.tick("snap1", 0.1, [{ id: "p", x: 35.0, y: 0.0 }]);
    var d2 = sys2.tick("snap1", 0.1, [{ id: "p", x: 35.0, y: 0.0 }]);
    var badSnap = sys2.import_snapshot({ schema: "bad" });
    out.cases.p1_snapshot = {
      schema: snap.schema, import_ok: imp.ok,
      profile_count: imp.profile_count, behavior_count: imp.behavior_count,
      view_equal: viewEq, next_equal: JSON.stringify(d1) === JSON.stringify(d2),
      bad_error: badSnap.error
    };
    // 12) P1 巡逻路点事件
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_patrol", name: "巡逻怪", initiative: "passive",
      alert_radius: 50.0, chase_radius: 100.0, attack_range: 10.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster",
      patrol: { mode: "route", loop: "pingpong", wait_seconds: 0.0,
        route: [{ x: 20.0, y: 0.0 }, { x: 40.0, y: 0.0 }] }
    });
    spawn("p1_patrol", "pat1", { x: 0.0, y: 0.0 });
    sys.set_position("pat1", { x: 20.0, y: 0.0 });
    var patTick = sys.tick("pat1", 0.1, []);
    var patEv = sys.drain_events();
    out.cases.p1_patrol = {
      index: patTick.tick_count, mode: patTick.mode,
      goal: patTick.move_goal,
      events: patEv.map(function (e) { return e.type; }),
      payload: patEv.length > 0 ? patEv[0].payload : null
    };
    // 13) P1 寻路槽 path_provider
    sys.reset_runtime();
    sys.register_profile({
      id: "p1_path", name: "寻路怪", initiative: "active",
      alert_radius: 200.0, chase_radius: 300.0, attack_range: 20.0,
      alert_delay: 0.0, forget_delay: 0.5, provoke_on_damage: true,
      team: "monster", patrol: { mode: "none" }
    });
    spawn("p1_path", "path1", { x: 0.0, y: 0.0 });
    sys.set_path_provider(function (a, b) { return [a, { x: (a.x + b.x) / 2.0, y: a.y + 10.0 }, b]; });
    var pathDec = sys.tick("path1", 0.1, [{ id: "player", x: 60.0, y: 0.0 }]);
    sys.set_path_provider(null);
    var pathNone = sys.tick("path1", 0.1, [{ id: "player", x: 60.0, y: 0.0 }]);
    out.cases.p1_path = {
      path: pathDec.path, goal: pathDec.move_goal,
      no_provider: pathNone.path,
      bad_error: sys.set_path_provider("x").error
    };
    out.summary = sys.get_summary();
    return out;
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, REQUIRES: REQUIRES, CONFIG_SCHEMA: CONFIG_SCHEMA,
    VIEW_SCHEMA: VIEW_SCHEMA, SNAPSHOT_SCHEMA: SNAPSHOT_SCHEMA, STATES: STATES, INITIATIVES: INITIATIVES,
    PATROL_MODES: PATROL_MODES, PATROL_LOOPS: PATROL_LOOPS, PERCEPTION_SHAPES: PERCEPTION_SHAPES,
    TARGET_SELECTOR_MODES: TARGET_SELECTOR_MODES, EVENT_TYPES: EVENT_TYPES,
    FAIL_REASONS: FAIL_REASONS, DEFAULT_CONFIG: DEFAULT_CONFIG,
    EnemyBehaviorError: EnemyBehaviorError, EnemyBehaviorSystem: EnemyBehaviorSystem,
    create_enemy_behavior_system: createEnemyBehaviorSystem,
    createEnemyBehaviorSystem: createEnemyBehaviorSystem,
    create_default_profiles: createDefaultProfiles, createDefaultProfiles: createDefaultProfiles,
    from_legacy_monster: fromLegacyMonster, fromLegacyMonster: fromLegacyMonster,
    from_legacy_behavior: fromLegacyBehavior, fromLegacyBehavior: fromLegacyBehavior,
    demo_run: demoRun, demoRun: demoRun
  };
});