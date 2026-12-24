/*
 * GM021 角色动作状态机（移动、跳跃、攻击、受击、倒地与死亡通用模板）· v0.1.0 标准核心（JS）
 * 接口：actor.action / actor.action.view（IF-059 / IF-060）
 * 纯数据动作状态机 + 动作帧窗口内核；零 DOM / Canvas / 文件 / 网络 / 真实时钟 / 随机数。
 * 与 standard/python/main.py 双核同口径；运行期错误统一返回 {ok:false,error,...}。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.GM021 = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:actor-action";
  var MODULE_CODE = "GM021";
  var MODULE_NAME = "角色动作状态机（移动、跳跃、攻击、受击、倒地与死亡通用模板）";
  var VERSION = "0.1.0";
  var PROVIDES = ["actor.action", "actor.action.view"];
  var REQUIRES = [];
  var CONFIG_SCHEMA = "gameplug.actor_action_config/1.0";
  var VIEW_SCHEMA = "gameplug.actor_action_view/1.0";
  var CATEGORIES = ["locomotion", "airborne", "attack", "reaction", "downed", "dead", "other"];
  var LOOP_MODES = ["loop", "once_return", "once_hold"];
  var FACINGS = ["left", "right", "up", "down"];
  var EVENT_TYPES = [
    "state_changed", "action_started", "action_finished", "frame_changed", "frame_event",
    "window_entered", "window_exited", "action_buffered", "action_rejected", "action_buffer_expired"
  ];
  var FAIL_REASONS = [
    "invalid_config", "invalid_action_set", "invalid_action_def", "duplicate_action",
    "missing_default_state", "action_set_exists", "unknown_action_set", "action_set_in_use",
    "action_set_limit_reached", "invalid_actor", "unknown_state", "unknown_target",
    "actor_exists", "unknown_actor", "actor_limit_reached", "invalid_facing", "invalid_dt",
    "invalid_argument", "actor_dead", "super_armor", "action_locked"
  ];
  var DEFAULT_CONFIG = {
    schema: CONFIG_SCHEMA, max_action_sets: 64, max_actors: 512, max_events: 512,
    default_fps: 12.0, default_buffer_seconds: 0.15, max_buffered: 1, strict_unknown_fields: true
  };
  var CONFIG_KEYS = ["schema", "max_action_sets", "max_actors", "max_events", "default_fps",
    "default_buffer_seconds", "max_buffered", "strict_unknown_fields"];
  var SET_KEYS = ["id", "name", "default_state", "states", "tags", "meta"];
  var ACTION_KEYS = ["id", "name", "category", "loop_mode", "frame_count", "fps", "frames", "priority",
    "interruptible", "windows", "frame_events", "next_state", "airborne", "can_move", "can_turn",
    "move_speed_scale", "tags", "meta"];
  var WINDOW_KEYS = ["tag", "start_frame", "end_frame", "cancel_into", "invulnerable", "super_armor"];
  var FRAME_EVENT_KEYS = ["frame", "name", "payload"];
  var FRAME_KEYS = ["duration"];
  var BIND_KEYS = ["actor_id", "action_set_id", "initial_state", "facing", "meta"];
  var REQUEST_KEYS = ["force", "restart", "facing", "buffer", "source"];
  var FORCE_KEYS = ["facing", "source"];
  var FACING_OPTS_KEYS = ["force"];
  var DEFAULT_SET_KEYS = ["id", "name", "default_state", "tags", "meta", "include", "exclude", "overrides", "extra_states"];
  var MANDATORY_STATES = ["idle", "walk", "run", "jump", "attack", "hit", "knockdown", "dead"];
  var OPTIONAL_STATES = ["getup", "cast", "guard", "dodge", "fall", "land"];
  var EPS = 1e-9;
  var hasOwn = Object.prototype.hasOwnProperty;

  function ActorActionError(code, field, detail) {
    this.name = "ActorActionError";
    this.code = code;
    this.field = field === undefined ? null : field;
    this.detail = detail === undefined ? null : detail;
    var msg = String(code);
    if (field) msg += " (" + field + ")";
    if (detail) msg += ": " + detail;
    this.message = msg;
    if (Error.captureStackTrace) Error.captureStackTrace(this, ActorActionError);
  }
  ActorActionError.prototype = Object.create(Error.prototype);
  ActorActionError.prototype.constructor = ActorActionError;
  ActorActionError.prototype.toDict = function () {
    var out = { ok: false, error: this.code };
    if (this.field) out.field = this.field;
    if (this.detail) out.message = this.detail;
    return out;
  };
  ActorActionError.prototype.to_dict = ActorActionError.prototype.toDict;

  function isDict(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }
  function isBool(v) { return typeof v === "boolean"; }
  function isNumber(v) { return typeof v === "number" && Number.isFinite(v); }
  function isInt(v) { return typeof v === "number" && Number.isInteger(v); }
  function isNonemptyStr(v) { return typeof v === "string" && v.length > 0; }
  function clone(v) {
    if (v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map(clone);
    var out = {};
    var keys = Object.keys(v);
    for (var i = 0; i < keys.length; i++) out[keys[i]] = clone(v[keys[i]]);
    return out;
  }
  function fail(code, extra) {
    var out = { ok: false, error: code };
    if (extra) {
      var keys = Object.keys(extra);
      for (var i = 0; i < keys.length; i++) {
        var v = extra[keys[i]];
        if (v !== undefined && v !== null) out[keys[i]] = v;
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
      if (!Number.isFinite(value)) throw new ActorActionError(code, field);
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
        var key = keys[k];
        out[key] = jsonClone(value[key], code, field + "." + key);
      }
      return out;
    }
    throw new ActorActionError(code, field);
  }
  function checkUnknown(raw, allowed, code, field, strict) {
    if (!strict) return;
    var keys = Object.keys(raw);
    for (var i = 0; i < keys.length; i++) {
      if (allowed.indexOf(keys[i]) < 0) throw new ActorActionError(code, field + "." + keys[i]);
    }
  }
  function cmpIds(a, b) {
    var aa = Array.from(a), bb = Array.from(b);
    var n = Math.min(aa.length, bb.length);
    for (var i = 0; i < n; i++) {
      var ca = aa[i].codePointAt(0), cb = bb[i].codePointAt(0);
      if (ca !== cb) return ca < cb ? -1 : 1;
    }
    return aa.length === bb.length ? 0 : (aa.length < bb.length ? -1 : 1);
  }

  function normConfig(raw) {
    if (raw === undefined || raw === null) raw = {};
    if (!isDict(raw)) throw new ActorActionError("invalid_config", "config");
    var strict = hasOwn.call(raw, "strict_unknown_fields") ? raw.strict_unknown_fields : true;
    if (!isBool(strict)) throw new ActorActionError("invalid_config", "config.strict_unknown_fields");
    checkUnknown(raw, CONFIG_KEYS, "invalid_config", "config", strict);
    var out = clone(DEFAULT_CONFIG);
    out.strict_unknown_fields = strict;
    if (hasOwn.call(raw, "schema")) {
      if (raw.schema !== CONFIG_SCHEMA) throw new ActorActionError("invalid_config", "config.schema");
      out.schema = CONFIG_SCHEMA;
    }
    var intKeys = ["max_action_sets", "max_actors", "max_events", "max_buffered"];
    for (var i = 0; i < intKeys.length; i++) {
      var key = intKeys[i];
      if (hasOwn.call(raw, key)) {
        var v = raw[key];
        if (!isInt(v) || v < 1) throw new ActorActionError("invalid_config", "config." + key);
        out[key] = v;
      }
    }
    if (hasOwn.call(raw, "default_fps")) {
      if (!isNumber(raw.default_fps) || raw.default_fps <= 0) throw new ActorActionError("invalid_config", "config.default_fps");
      out.default_fps = Number(raw.default_fps);
    }
    if (hasOwn.call(raw, "default_buffer_seconds")) {
      if (!isNumber(raw.default_buffer_seconds) || raw.default_buffer_seconds < 0) {
        throw new ActorActionError("invalid_config", "config.default_buffer_seconds");
      }
      out.default_buffer_seconds = Number(raw.default_buffer_seconds);
    }
    return out;
  }

  function normAction(raw, idx, allIds, cfg) {
    var field = "states[" + idx + "]";
    var strict = cfg.strict_unknown_fields;
    var code = "invalid_action_def";
    if (!isDict(raw)) throw new ActorActionError(code, field);
    checkUnknown(raw, ACTION_KEYS, code, field, strict);
    // 1 id
    var aid = raw.id;
    if (!isNonemptyStr(aid)) throw new ActorActionError(code, field + ".id");
    // 2 category
    var category = hasOwn.call(raw, "category") ? raw.category : "other";
    if (typeof category !== "string" || CATEGORIES.indexOf(category) < 0) {
      throw new ActorActionError(code, field + ".category");
    }
    // 3 loop_mode
    var loopMode = hasOwn.call(raw, "loop_mode") ? raw.loop_mode : "once_return";
    if (typeof loopMode !== "string" || LOOP_MODES.indexOf(loopMode) < 0) {
      throw new ActorActionError(code, field + ".loop_mode");
    }
    if (category === "dead" && loopMode !== "once_hold") throw new ActorActionError(code, field + ".loop_mode");
    // 4 frames / fps / frame_count
    var framesRaw = hasOwn.call(raw, "frames") ? raw.frames : undefined;
    var framesNorm = null;
    if (framesRaw !== undefined && framesRaw !== null) {
      if (!Array.isArray(framesRaw) || framesRaw.length === 0) throw new ActorActionError(code, field + ".frames");
      framesNorm = [];
      for (var fi = 0; fi < framesRaw.length; fi++) {
        var fr = framesRaw[fi];
        var ff = field + ".frames[" + fi + "]";
        if (!isDict(fr)) throw new ActorActionError(code, ff);
        checkUnknown(fr, FRAME_KEYS, code, ff, strict);
        var dur = fr.duration;
        if (!isNumber(dur) || dur <= 0) throw new ActorActionError(code, ff + ".duration");
        framesNorm.push({ duration: Number(dur) });
      }
    }
    var fpsRaw = hasOwn.call(raw, "fps") ? raw.fps : null;
    if (fpsRaw === undefined) fpsRaw = null;
    if (fpsRaw !== null) {
      if (!isNumber(fpsRaw) || fpsRaw <= 0) throw new ActorActionError(code, field + ".fps");
    }
    var fcRaw = hasOwn.call(raw, "frame_count") ? raw.frame_count : undefined;
    var frameCount, fpsNorm;
    if (framesNorm !== null) {
      if (fcRaw !== undefined && fcRaw !== null) {
        if (!isInt(fcRaw) || fcRaw < 1 || fcRaw !== framesNorm.length) {
          throw new ActorActionError(code, field + ".frame_count");
        }
      }
      frameCount = framesNorm.length;
      fpsNorm = fpsRaw !== null ? Number(fpsRaw) : null;
    } else {
      if (fcRaw === undefined || fcRaw === null) throw new ActorActionError(code, field + ".frame_count");
      if (!isInt(fcRaw) || fcRaw < 1) throw new ActorActionError(code, field + ".frame_count");
      frameCount = fcRaw;
      var effFps = fpsRaw !== null ? Number(fpsRaw) : Number(cfg.default_fps);
      framesNorm = [];
      for (var fj = 0; fj < frameCount; fj++) framesNorm.push({ duration: 1.0 / effFps });
      fpsNorm = effFps;
    }
    // 5 priority
    var priority = hasOwn.call(raw, "priority") ? raw.priority : 0;
    if (!isInt(priority) || priority < 0 || priority > 1000) throw new ActorActionError(code, field + ".priority");
    // 6 interruptible
    var interruptible = hasOwn.call(raw, "interruptible") ? raw.interruptible : (category === "locomotion");
    if (!isBool(interruptible)) throw new ActorActionError(code, field + ".interruptible");
    // 7 windows
    var windowsRaw = hasOwn.call(raw, "windows") ? raw.windows : [];
    if (!Array.isArray(windowsRaw)) throw new ActorActionError(code, field + ".windows");
    var windowsNorm = [];
    for (var wi = 0; wi < windowsRaw.length; wi++) {
      var wr = windowsRaw[wi];
      var wf = field + ".windows[" + wi + "]";
      if (!isDict(wr)) throw new ActorActionError(code, wf);
      checkUnknown(wr, WINDOW_KEYS, code, wf, strict);
      var tag = wr.tag;
      if (!isNonemptyStr(tag)) throw new ActorActionError(code, wf + ".tag");
      var sf = wr.start_frame, ef = wr.end_frame;
      if (!isInt(sf) || !isInt(ef)) throw new ActorActionError(code, wf + ".start_frame");
      if (sf < 0 || ef > frameCount || sf >= ef) throw new ActorActionError(code, wf + ".end_frame");
      var ciRaw = hasOwn.call(wr, "cancel_into") ? wr.cancel_into : [];
      if (!Array.isArray(ciRaw)) throw new ActorActionError(code, wf + ".cancel_into");
      var ci = [];
      for (var ti = 0; ti < ciRaw.length; ti++) {
        var t = ciRaw[ti];
        if (typeof t !== "string" || (t !== "*" && allIds.indexOf(t) < 0)) {
          throw new ActorActionError(code, wf + ".cancel_into[" + ti + "]");
        }
        ci.push(t);
      }
      var inv = hasOwn.call(wr, "invulnerable") ? wr.invulnerable : false;
      var arm = hasOwn.call(wr, "super_armor") ? wr.super_armor : false;
      if (!isBool(inv)) throw new ActorActionError(code, wf + ".invulnerable");
      if (!isBool(arm)) throw new ActorActionError(code, wf + ".super_armor");
      windowsNorm.push({ tag: tag, start_frame: sf, end_frame: ef, cancel_into: ci, invulnerable: inv, super_armor: arm });
    }
    // 8 frame_events
    var feRaw = hasOwn.call(raw, "frame_events") ? raw.frame_events : [];
    if (!Array.isArray(feRaw)) throw new ActorActionError(code, field + ".frame_events");
    var frameEventsNorm = [];
    for (var ei = 0; ei < feRaw.length; ei++) {
      var er = feRaw[ei];
      var efField = field + ".frame_events[" + ei + "]";
      if (!isDict(er)) throw new ActorActionError(code, efField);
      checkUnknown(er, FRAME_EVENT_KEYS, code, efField, strict);
      var eframe = er.frame;
      if (!isInt(eframe) || eframe < 0 || eframe >= frameCount) throw new ActorActionError(code, efField + ".frame");
      var ename = er.name;
      if (!isNonemptyStr(ename)) throw new ActorActionError(code, efField + ".name");
      var payload = hasOwn.call(er, "payload") ? er.payload : {};
      if (payload === undefined || payload === null) payload = {};
      if (!isDict(payload)) throw new ActorActionError(code, efField + ".payload");
      payload = jsonClone(payload, code, efField + ".payload");
      frameEventsNorm.push({ frame: eframe, name: ename, payload: payload });
    }
    // 9 next_state
    var nextState;
    if (hasOwn.call(raw, "next_state")) nextState = raw.next_state === undefined ? null : raw.next_state;
    else nextState = loopMode === "once_return" ? "idle" : null;
    if (loopMode === "once_return") {
      if (!isNonemptyStr(nextState) || allIds.indexOf(nextState) < 0 || nextState === aid) {
        throw new ActorActionError(code, field + ".next_state");
      }
    } else if (nextState !== null) {
      if (!isNonemptyStr(nextState) || allIds.indexOf(nextState) < 0) {
        throw new ActorActionError(code, field + ".next_state");
      }
    }
    if (category === "dead") {
      if (loopMode !== "once_hold" || nextState !== null) throw new ActorActionError(code, field + ".next_state");
    }
    // 10 airborne / can_move / can_turn / move_speed_scale
    var airborne = hasOwn.call(raw, "airborne") ? raw.airborne : false;
    if (!isBool(airborne)) throw new ActorActionError(code, field + ".airborne");
    var canMove = hasOwn.call(raw, "can_move") ? raw.can_move : (category === "locomotion");
    if (!isBool(canMove)) throw new ActorActionError(code, field + ".can_move");
    var canTurn = hasOwn.call(raw, "can_turn") ? raw.can_turn : (category === "locomotion");
    if (!isBool(canTurn)) throw new ActorActionError(code, field + ".can_turn");
    var scale = hasOwn.call(raw, "move_speed_scale") ? raw.move_speed_scale : 1.0;
    if (!isNumber(scale) || scale < 0) throw new ActorActionError(code, field + ".move_speed_scale");
    // 11 tags / meta / name
    var tagsRaw = hasOwn.call(raw, "tags") ? raw.tags : [];
    if (!Array.isArray(tagsRaw)) throw new ActorActionError(code, field + ".tags");
    for (var gi = 0; gi < tagsRaw.length; gi++) {
      if (typeof tagsRaw[gi] !== "string") throw new ActorActionError(code, field + ".tags");
    }
    var metaRaw = hasOwn.call(raw, "meta") ? raw.meta : {};
    if (!isDict(metaRaw)) throw new ActorActionError(code, field + ".meta");
    var meta = jsonClone(metaRaw, code, field + ".meta");
    var name = hasOwn.call(raw, "name") ? raw.name : aid;
    if (typeof name !== "string") throw new ActorActionError(code, field + ".name");
    return {
      id: aid, name: name, category: category, loop_mode: loopMode, frame_count: frameCount,
      fps: fpsNorm, frames: framesNorm, priority: priority, interruptible: interruptible,
      windows: windowsNorm, frame_events: frameEventsNorm, next_state: nextState,
      airborne: airborne, can_move: canMove, can_turn: canTurn, move_speed_scale: Number(scale),
      tags: tagsRaw.slice(), meta: meta
    };
  }

  function normalizeActionSet(raw, cfg) {
    var code = "invalid_action_set";
    if (!isDict(raw)) throw new ActorActionError(code, "action_set");
    checkUnknown(raw, SET_KEYS, code, "action_set", cfg.strict_unknown_fields);
    var sid = raw.id;
    if (!isNonemptyStr(sid)) throw new ActorActionError(code, "action_set.id");
    var statesRaw = raw.states;
    if (!Array.isArray(statesRaw) || statesRaw.length === 0) throw new ActorActionError(code, "action_set.states");
    var name = hasOwn.call(raw, "name") ? raw.name : "";
    if (typeof name !== "string") throw new ActorActionError(code, "action_set.name");
    var defaultState = hasOwn.call(raw, "default_state") ? raw.default_state : "idle";
    if (typeof defaultState !== "string" || defaultState.length === 0) throw new ActorActionError(code, "action_set.default_state");
    var tagsRaw = hasOwn.call(raw, "tags") ? raw.tags : [];
    if (!Array.isArray(tagsRaw)) throw new ActorActionError(code, "action_set.tags");
    for (var ti = 0; ti < tagsRaw.length; ti++) {
      if (typeof tagsRaw[ti] !== "string") throw new ActorActionError(code, "action_set.tags");
    }
    var metaRaw = hasOwn.call(raw, "meta") ? raw.meta : {};
    if (!isDict(metaRaw)) throw new ActorActionError(code, "action_set.meta");
    var meta = jsonClone(metaRaw, code, "action_set.meta");
    var allIds = [], seen = {};
    for (var i = 0; i < statesRaw.length; i++) {
      var st = statesRaw[i];
      if (!isDict(st)) throw new ActorActionError("invalid_action_def", "states[" + i + "]");
      var aid = st.id;
      if (!isNonemptyStr(aid)) throw new ActorActionError("invalid_action_def", "states[" + i + "].id");
      if (seen[aid]) throw new ActorActionError("duplicate_action", "states[" + i + "].id");
      seen[aid] = true;
      allIds.push(aid);
    }
    var statesNorm = [];
    for (var j = 0; j < statesRaw.length; j++) statesNorm.push(normAction(statesRaw[j], j, allIds, cfg));
    if (allIds.indexOf(defaultState) < 0) throw new ActorActionError("missing_default_state", "action_set.default_state");
    return { id: sid, name: name, default_state: defaultState, states: statesNorm, tags: tagsRaw.slice(), meta: meta };
  }

  function compileSet(defn) {
    var states = {}, order = [];
    for (var i = 0; i < defn.states.length; i++) {
      var st = defn.states[i];
      var durations = st.frames.map(function (f) { return Number(f.duration); });
      var cum = [0.0];
      for (var j = 0; j < durations.length; j++) cum.push(cum[cum.length - 1] + durations[j]);
      states[st.id] = { def: st, order: order.length, durations: durations, cum: cum, total: cum[cum.length - 1] };
      order.push(st.id);
    }
    return { id: defn.id, def: defn, states: states, order: order };
  }

  function defaultStateDefs() {
    return [
      { id: "idle", name: "站立", category: "locomotion", loop_mode: "loop", frame_count: 4, fps: 8, priority: 0, interruptible: true, airborne: false, can_move: true, can_turn: true, move_speed_scale: 1.0, next_state: null },
      { id: "walk", name: "走路", category: "locomotion", loop_mode: "loop", frame_count: 6, fps: 10, priority: 10, interruptible: true, airborne: false, can_move: true, can_turn: true, move_speed_scale: 1.0, next_state: null },
      { id: "run", name: "跑步", category: "locomotion", loop_mode: "loop", frame_count: 6, fps: 12, priority: 10, interruptible: true, airborne: false, can_move: true, can_turn: true, move_speed_scale: 1.5, next_state: null },
      { id: "jump", name: "跳跃", category: "airborne", loop_mode: "once_return", frame_count: 6, fps: 12, priority: 20, interruptible: false, airborne: true, can_move: true, can_turn: true, move_speed_scale: 1.0, next_state: "idle", windows: [{ tag: "airborne", start_frame: 0, end_frame: 6 }, { tag: "landing", start_frame: 0, end_frame: 6, cancel_into: ["land", "idle"] }] },
      { id: "attack", name: "攻击", category: "attack", loop_mode: "once_return", frame_count: 8, fps: 12, priority: 50, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: "idle", windows: [{ tag: "startup", start_frame: 0, end_frame: 3 }, { tag: "hitbox", start_frame: 3, end_frame: 5 }, { tag: "active", start_frame: 3, end_frame: 5 }, { tag: "recovery", start_frame: 5, end_frame: 8 }], frame_events: [{ frame: 3, name: "attack_swing", payload: {} }] },
      { id: "hit", name: "受击", category: "reaction", loop_mode: "once_return", frame_count: 4, fps: 12, priority: 70, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: "idle" },
      { id: "knockdown", name: "倒地", category: "downed", loop_mode: "once_hold", frame_count: 6, fps: 10, priority: 80, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: null, windows: [{ tag: "getup", start_frame: 0, end_frame: 6, cancel_into: ["getup"] }] },
      { id: "dead", name: "死亡", category: "dead", loop_mode: "once_hold", frame_count: 6, fps: 10, priority: 100, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: null },
      { id: "getup", name: "起身", category: "other", loop_mode: "once_return", frame_count: 5, fps: 12, priority: 60, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: "idle", windows: [{ tag: "invuln", start_frame: 0, end_frame: 3, invulnerable: true }] },
      { id: "cast", name: "施法", category: "attack", loop_mode: "once_return", frame_count: 6, fps: 12, priority: 50, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: "idle", windows: [{ tag: "super_armor", start_frame: 0, end_frame: 4, super_armor: true }] },
      { id: "guard", name: "防御", category: "other", loop_mode: "loop", frame_count: 2, fps: 8, priority: 30, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: null },
      { id: "dodge", name: "闪避", category: "other", loop_mode: "once_return", frame_count: 5, fps: 14, priority: 55, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: "idle", windows: [{ tag: "invuln", start_frame: 1, end_frame: 4, invulnerable: true }, { tag: "cancel", start_frame: 3, end_frame: 5, cancel_into: ["attack", "walk", "run"] }] },
      { id: "fall", name: "下落", category: "airborne", loop_mode: "loop", frame_count: 2, fps: 10, priority: 20, interruptible: true, airborne: true, can_move: true, can_turn: false, move_speed_scale: 1.0, next_state: null },
      { id: "land", name: "落地", category: "locomotion", loop_mode: "once_return", frame_count: 3, fps: 12, priority: 15, interruptible: false, airborne: false, can_move: false, can_turn: false, move_speed_scale: 0.0, next_state: "idle" }
    ];
  }

  function createDefaultActionSet(options) {
    var opts = (options === undefined || options === null) ? {} : options;
    if (!isDict(opts)) throw new ActorActionError("invalid_argument", "options");
    var keys = Object.keys(opts);
    for (var k = 0; k < keys.length; k++) {
      if (DEFAULT_SET_KEYS.indexOf(keys[k]) < 0) throw new ActorActionError("invalid_argument", "options." + keys[k]);
    }
    var sid = hasOwn.call(opts, "id") ? opts.id : "arpg_hero_default";
    var name = hasOwn.call(opts, "name") ? opts.name : "ARPG 主角默认动作集";
    var defaultState = hasOwn.call(opts, "default_state") ? opts.default_state : "idle";
    var tags = hasOwn.call(opts, "tags") ? opts.tags : ["arpg", "default"];
    var meta = hasOwn.call(opts, "meta") ? opts.meta : {};
    var include = hasOwn.call(opts, "include") ? opts.include : null;
    var exclude = hasOwn.call(opts, "exclude") ? opts.exclude : [];
    var overrides = hasOwn.call(opts, "overrides") ? opts.overrides : {};
    var extraStates = hasOwn.call(opts, "extra_states") ? opts.extra_states : [];
    if (!isNonemptyStr(sid)) throw new ActorActionError("invalid_argument", "options.id");
    if (typeof name !== "string") throw new ActorActionError("invalid_argument", "options.name");
    if (typeof defaultState !== "string") throw new ActorActionError("invalid_argument", "options.default_state");
    if (!Array.isArray(tags)) throw new ActorActionError("invalid_argument", "options.tags");
    for (var ti = 0; ti < tags.length; ti++) if (typeof tags[ti] !== "string") throw new ActorActionError("invalid_argument", "options.tags");
    if (!isDict(meta)) throw new ActorActionError("invalid_argument", "options.meta");
    if (include !== null) {
      if (!Array.isArray(include)) throw new ActorActionError("invalid_argument", "options.include");
      for (var ii = 0; ii < include.length; ii++) if (typeof include[ii] !== "string") throw new ActorActionError("invalid_argument", "options.include");
    }
    if (!Array.isArray(exclude)) throw new ActorActionError("invalid_argument", "options.exclude");
    for (var xi = 0; xi < exclude.length; xi++) if (typeof exclude[xi] !== "string") throw new ActorActionError("invalid_argument", "options.exclude");
    if (!isDict(overrides)) throw new ActorActionError("invalid_argument", "options.overrides");
    if (!Array.isArray(extraStates)) throw new ActorActionError("invalid_argument", "options.extra_states");
    var defs = defaultStateDefs();
    var defaultIds = defs.map(function (d) { return d.id; });
    if (include !== null) {
      for (var a = 0; a < include.length; a++) if (defaultIds.indexOf(include[a]) < 0) throw new ActorActionError("invalid_argument", "options.include");
    }
    for (var b = 0; b < exclude.length; b++) if (defaultIds.indexOf(exclude[b]) < 0) throw new ActorActionError("invalid_argument", "options.exclude");
    var ovKeys = Object.keys(overrides);
    for (var c = 0; c < ovKeys.length; c++) {
      if (defaultIds.indexOf(ovKeys[c]) < 0) throw new ActorActionError("invalid_argument", "options.overrides." + ovKeys[c]);
      if (!isDict(overrides[ovKeys[c]])) throw new ActorActionError("invalid_argument", "options.overrides." + ovKeys[c]);
    }
    var selected = [];
    for (var d = 0; d < defs.length; d++) {
      var stId = defs[d].id;
      if (include !== null && include.indexOf(stId) < 0) continue;
      if (exclude.indexOf(stId) >= 0) continue;
      selected.push(clone(defs[d]));
    }
    var selectedIds = selected.map(function (x) { return x.id; });
    for (var m = 0; m < MANDATORY_STATES.length; m++) {
      if (selectedIds.indexOf(MANDATORY_STATES[m]) < 0) throw new ActorActionError("invalid_argument", "options.include");
    }
    for (var x = 0; x < selected.length; x++) {
      var cur = selected[x];
      if (hasOwn.call(overrides, cur.id)) {
        var ov = overrides[cur.id];
        if (hasOwn.call(ov, "frames") && !hasOwn.call(ov, "frame_count")) delete cur.frame_count;
        var oks = Object.keys(ov);
        for (var oi = 0; oi < oks.length; oi++) cur[oks[oi]] = clone(ov[oks[oi]]);
      }
    }
    var finalStates = [];
    for (var y = 0; y < selected.length; y++) {
      var def = selected[y];
      var ovv = hasOwn.call(overrides, def.id) ? overrides[def.id] : {};
      if (!hasOwn.call(ovv, "windows") && hasOwn.call(def, "windows")) {
        var cleaned = [];
        for (var wz = 0; wz < def.windows.length; wz++) {
          var w = def.windows[wz];
          var ci = hasOwn.call(w, "cancel_into") ? w.cancel_into : [];
          if (ci && ci.length) {
            var ci2 = ci.filter(function (t) { return t === "*" || selectedIds.indexOf(t) >= 0; });
            if (ci2.length === 0) continue;
            w = clone(w);
            w.cancel_into = ci2;
          }
          cleaned.push(w);
        }
        def.windows = cleaned;
      }
      finalStates.push(def);
    }
    for (var z = 0; z < extraStates.length; z++) {
      if (!isDict(extraStates[z])) throw new ActorActionError("invalid_argument", "options.extra_states");
      finalStates.push(clone(extraStates[z]));
    }
    var raw = { id: sid, name: name, default_state: defaultState, states: finalStates, tags: tags.slice(), meta: clone(meta) };
    try {
      return normalizeActionSet(raw, { strict_unknown_fields: true, default_fps: DEFAULT_CONFIG.default_fps });
    } catch (exc) {
      if (exc instanceof ActorActionError) throw new ActorActionError("invalid_argument", exc.field, exc.code);
      throw exc;
    }
  }

  function ActorActionSystem(config) {
    this.config = normConfig(config);
    this.revision = 0;
    this._action_sets = {};
    this._actors = {};
    this._events = [];
    this._event_seq = 0;
    this.total_events = 0;
    this.dropped_events = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
  }

  ActorActionSystem.prototype._commitEvents = function (eventList, revision) {
    if (!eventList || eventList.length === 0) return;
    var rev = (revision === undefined || revision === null) ? this.revision : revision;
    for (var i = 0; i < eventList.length; i++) {
      var e = eventList[i];
      this._event_seq += 1;
      this.total_events += 1;
      var envelope = {
        seq: this._event_seq, type: e.type, revision: rev,
        actor_id: isDict(e.payload) ? (e.payload.actor_id === undefined ? null : e.payload.actor_id) : null,
        payload: clone(e.payload)
      };
      this._events.push(envelope);
      if (this._events.length > this.config.max_events) {
        this._events.shift();
        this.dropped_events += 1;
      }
    }
  };

  ActorActionSystem.prototype.register_action_set = function (raw) {
    var defn;
    try {
      defn = normalizeActionSet(raw, this.config);
    } catch (exc) {
      if (exc instanceof ActorActionError) return fromError(exc);
      throw exc;
    }
    var sid = defn.id;
    if (hasOwn.call(this._action_sets, sid)) return fail("action_set_exists", { field: "id" });
    if (Object.keys(this._action_sets).length >= this.config.max_action_sets) {
      return fail("action_set_limit_reached", { field: "id" });
    }
    this._action_sets[sid] = compileSet(defn);
    this.revision += 1;
    return { ok: true, action_set: clone(defn), revision: this.revision };
  };

  ActorActionSystem.prototype.get_action_set = function (actionSetId) {
    if (typeof actionSetId !== "string" || !hasOwn.call(this._action_sets, actionSetId)) return null;
    return clone(this._action_sets[actionSetId].def);
  };

  ActorActionSystem.prototype.list_action_sets = function () {
    var ids = Object.keys(this._action_sets).sort(cmpIds);
    var out = [];
    for (var i = 0; i < ids.length; i++) out.push(clone(this._action_sets[ids[i]].def));
    return out;
  };

  ActorActionSystem.prototype.has_action_set = function (actionSetId) {
    return typeof actionSetId === "string" && hasOwn.call(this._action_sets, actionSetId);
  };

  ActorActionSystem.prototype.remove_action_set = function (actionSetId) {
    if (typeof actionSetId !== "string" || !hasOwn.call(this._action_sets, actionSetId)) {
      return fail("unknown_action_set", { field: "action_set_id" });
    }
    var actorIds = Object.keys(this._actors);
    for (var i = 0; i < actorIds.length; i++) {
      if (this._actors[actorIds[i]].action_set_id === actionSetId) {
        return fail("action_set_in_use", { field: "action_set_id" });
      }
    }
    delete this._action_sets[actionSetId];
    this.revision += 1;
    return { ok: true, action_set_id: actionSetId, removed: true, revision: this.revision };
  };

  ActorActionSystem.prototype.bind_actor = function (init) {
    if (!isDict(init)) return fail("invalid_actor", { field: "init" });
    if (this.config.strict_unknown_fields) {
      var keys = Object.keys(init);
      for (var k = 0; k < keys.length; k++) {
        if (BIND_KEYS.indexOf(keys[k]) < 0) return fail("invalid_actor", { field: "init." + keys[k] });
      }
    }
    var actorId = init.actor_id, actionSetId = init.action_set_id;
    if (!isNonemptyStr(actorId)) return fail("invalid_actor", { field: "actor_id" });
    if (!isNonemptyStr(actionSetId)) return fail("invalid_actor", { field: "action_set_id" });
    var metaRaw = hasOwn.call(init, "meta") ? init.meta : {};
    if (!isDict(metaRaw)) return fail("invalid_actor", { field: "meta" });
    var meta;
    try { meta = jsonClone(metaRaw, "invalid_actor", "meta"); }
    catch (exc) { if (exc instanceof ActorActionError) return fromError(exc); throw exc; }
    var facing = hasOwn.call(init, "facing") ? init.facing : "right";
    if (typeof facing !== "string" || FACINGS.indexOf(facing) < 0) return fail("invalid_facing", { field: "facing" });
    if (hasOwn.call(this._actors, actorId)) return fail("actor_exists", { field: "actor_id" });
    if (Object.keys(this._actors).length >= this.config.max_actors) return fail("actor_limit_reached", { field: "actor_id" });
    if (!hasOwn.call(this._action_sets, actionSetId)) return fail("unknown_action_set", { field: "action_set_id" });
    var cset = this._action_sets[actionSetId];
    var initial = hasOwn.call(init, "initial_state") ? init.initial_state : null;
    if (initial === undefined) initial = null;
    if (initial === null) initial = cset.def.default_state;
    else if (typeof initial !== "string" || !hasOwn.call(cset.states, initial)) return fail("unknown_state", { field: "initial_state" });
    var actor = {
      actor_id: actorId, action_set_id: actionSetId, state: initial, frame_index: 0, action_elapsed: 0.0,
      completed: false, facing: facing, buffer: null, paused: false, revision: 0, tick_count: 0, meta: meta
    };
    this._actors[actorId] = actor;
    this.revision += 1;
    return {
      ok: true, actor_id: actorId, action_set_id: actionSetId, state: initial,
      revision: this.revision, actor: this._snapshot(actor, true)
    };
  };

  ActorActionSystem.prototype.unbind_actor = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    delete this._actors[actorId];
    this.revision += 1;
    return { ok: true, actor_id: actorId, removed: true, revision: this.revision };
  };
  ActorActionSystem.prototype.has_actor = function (actorId) {
    return typeof actorId === "string" && hasOwn.call(this._actors, actorId);
  };
  ActorActionSystem.prototype.get_actor = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return null;
    return this._snapshot(this._actors[actorId], true);
  };
  ActorActionSystem.prototype.list_actors = function () {
    var ids = Object.keys(this._actors).sort(cmpIds), out = [];
    for (var i = 0; i < ids.length; i++) out.push(this._snapshot(this._actors[ids[i]], true));
    return out;
  };

  ActorActionSystem.prototype.reset_actor = function (actorId, state) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    var cset = this._action_sets[actor.action_set_id];
    if (state === undefined || state === null) state = cset.def.default_state;
    else if (typeof state !== "string" || !hasOwn.call(cset.states, state)) return fail("unknown_state", { field: "state" });
    var oldState = actor.state;
    actor.state = state;
    actor.frame_index = 0;
    actor.action_elapsed = 0.0;
    actor.completed = false;
    actor.buffer = null;
    this.revision += 1;
    actor.revision += 1;
    var events = [];
    if (oldState !== state) events.push({ type: "state_changed", payload: { actor_id: actorId, from: oldState, to: state, reason: "reset" } });
    var sd = cset.states[state].def;
    events.push({ type: "action_started", payload: { actor_id: actorId, action_id: state, state: state, priority: sd.priority, source: "reset", reason: "reset" } });
    this._commitEvents(events);
    return { ok: true, actor_id: actorId, state: state, revision: this.revision, actor: this._snapshot(actor, true) };
  };

  ActorActionSystem.prototype._activeWindowIndices = function (stDef, frameIndex) {
    var out = [];
    for (var i = 0; i < stDef.windows.length; i++) {
      var w = stDef.windows[i];
      if (w.start_frame <= frameIndex && frameIndex < w.end_frame) out.push(i);
    }
    return out;
  };
  ActorActionSystem.prototype._activeTags = function (stDef, frameIndex) {
    var idxs = this._activeWindowIndices(stDef, frameIndex), out = [];
    for (var i = 0; i < idxs.length; i++) out.push(stDef.windows[idxs[i]].tag);
    return out;
  };
  ActorActionSystem.prototype._cancelTargets = function (cset, stDef, frameIndex) {
    var idxs = this._activeWindowIndices(stDef, frameIndex), targets = {};
    for (var i = 0; i < idxs.length; i++) {
      var ci = stDef.windows[idxs[i]].cancel_into || [];
      if (ci.indexOf("*") >= 0) return ["*"];
      for (var j = 0; j < ci.length; j++) targets[ci[j]] = true;
    }
    var out = [];
    for (var k = 0; k < cset.order.length; k++) if (targets[cset.order[k]]) out.push(cset.order[k]);
    return out;
  };

  ActorActionSystem.prototype._snapshot = function (actor, withAliases) {
    var useAliases = withAliases !== false;
    var cset = this._action_sets[actor.action_set_id];
    var sc = cset.states[actor.state];
    var st = sc.def;
    var fidx = actor.frame_index;
    if (fidx < 0) fidx = 0;
    if (fidx >= st.frame_count) fidx = st.frame_count - 1;
    var cum = sc.cum, elapsed = actor.action_elapsed;
    var fElapsed = elapsed - cum[fidx];
    if (fElapsed < 0) fElapsed = 0.0;
    if (fElapsed > sc.durations[fidx]) fElapsed = sc.durations[fidx];
    var idxs = this._activeWindowIndices(st, fidx), activeWindows = [], invuln = false, armor = false;
    for (var i = 0; i < idxs.length; i++) {
      var w = st.windows[idxs[i]];
      activeWindows.push({ tag: w.tag, invulnerable: w.invulnerable, super_armor: w.super_armor });
      if (w.invulnerable) invuln = true;
      if (w.super_armor) armor = true;
    }
    var buf = null;
    if (actor.buffer !== null) buf = { target: actor.buffer.target, remaining: actor.buffer.remaining };
    var snap = {
      schema: VIEW_SCHEMA, module_id: MODULE_ID, version: VERSION,
      actor_id: actor.actor_id, action_set_id: actor.action_set_id, state: actor.state,
      action_id: actor.state, category: st.category, frame_index: fidx, frame_count: st.frame_count,
      frame_elapsed: fElapsed, action_elapsed: elapsed, action_duration: sc.total,
      loop_mode: st.loop_mode, completed: actor.completed, facing: actor.facing,
      airborne: st.airborne, can_move: st.can_move, can_turn: st.can_turn,
      move_speed_scale: st.move_speed_scale, invulnerable: invuln, super_armor: armor,
      active_windows: activeWindows, cancel_targets: this._cancelTargets(cset, st, fidx),
      buffer: buf, revision: actor.revision, tick_count: actor.tick_count, meta: clone(actor.meta)
    };
    if (useAliases) {
      snap.actorId = snap.actor_id;
      snap.actionSetId = snap.action_set_id;
      snap.actionId = snap.action_id;
      snap.frameIndex = snap.frame_index;
      snap.frameCount = snap.frame_count;
      snap.frameElapsed = snap.frame_elapsed;
      snap.actionElapsed = snap.action_elapsed;
      snap.actionDuration = snap.action_duration;
      snap.loopMode = snap.loop_mode;
      snap.canMove = snap.can_move;
      snap.canTurn = snap.can_turn;
      snap.moveSpeedScale = snap.move_speed_scale;
      snap.activeWindows = snap.active_windows;
      snap.cancelTargets = snap.cancel_targets;
      snap.tickCount = snap.tick_count;
    }
    return snap;
  };

  ActorActionSystem.prototype._emitLeaveAndEnter = function (actor, events, targetId, reason, source, facing, clearBuffer, finishedAlready, oldWindowsExited, finishedReason) {
    var cset = this._action_sets[actor.action_set_id];
    var oldState = actor.state;
    var oldDef = cset.states[oldState].def;
    if (!oldWindowsExited) {
      var oldTags = this._activeTags(oldDef, actor.frame_index);
      if (oldTags.length) events.push({ type: "window_exited", payload: { actor_id: actor.actor_id, action_id: oldState, tags: oldTags } });
    }
    if (!finishedAlready && !actor.completed) {
      events.push({ type: "action_finished", payload: { actor_id: actor.actor_id, action_id: oldState, state: oldState, reason: finishedReason || "cancelled", loop: false } });
    }
    var newDef = cset.states[targetId].def;
    actor.state = targetId;
    actor.frame_index = 0;
    actor.action_elapsed = 0.0;
    actor.completed = false;
    if (facing !== undefined && facing !== null) actor.facing = facing;
    if (clearBuffer) actor.buffer = null;
    events.push({ type: "state_changed", payload: { actor_id: actor.actor_id, from: oldState, to: targetId, reason: reason } });
    events.push({ type: "action_started", payload: { actor_id: actor.actor_id, action_id: targetId, state: targetId, priority: newDef.priority, source: source, reason: reason } });
    for (var i = 0; i < newDef.frame_events.length; i++) {
      var fe = newDef.frame_events[i];
      if (fe.frame === 0) events.push({ type: "frame_event", payload: { actor_id: actor.actor_id, action_id: targetId, name: fe.name, frame: 0, payload: clone(fe.payload) } });
    }
    var newTags = this._activeTags(newDef, 0);
    if (newTags.length) events.push({ type: "window_entered", payload: { actor_id: actor.actor_id, action_id: targetId, tags: newTags } });
  };

  ActorActionSystem.prototype._bumpActor = function (actor) {
    this.revision += 1;
    actor.revision += 1;
  };
  ActorActionSystem.prototype._isDead = function (cset, actor) {
    return actor.state === "dead" || cset.states[actor.state].def.category === "dead";
  };
  ActorActionSystem.prototype._currentArmor = function (cset, actor) {
    var st = cset.states[actor.state].def;
    var idxs = this._activeWindowIndices(st, actor.frame_index);
    for (var i = 0; i < idxs.length; i++) if (st.windows[idxs[i]].super_armor) return true;
    return false;
  };
  ActorActionSystem.prototype._currentInvuln = function (cset, actor) {
    var st = cset.states[actor.state].def;
    var idxs = this._activeWindowIndices(st, actor.frame_index);
    for (var i = 0; i < idxs.length; i++) if (st.windows[idxs[i]].invulnerable) return true;
    return false;
  };

  ActorActionSystem.prototype._normRequestOptions = function (options) {
    if (options === undefined || options === null) options = {};
    if (!isDict(options)) throw new ActorActionError("invalid_argument", "options");
    if (this.config.strict_unknown_fields) {
      var keys = Object.keys(options);
      for (var i = 0; i < keys.length; i++) {
        if (REQUEST_KEYS.indexOf(keys[i]) < 0) throw new ActorActionError("invalid_argument", "options." + keys[i]);
      }
    }
    var force = hasOwn.call(options, "force") ? options.force : false;
    var restart = hasOwn.call(options, "restart") ? options.restart : false;
    var buf = hasOwn.call(options, "buffer") ? options.buffer : true;
    if (!isBool(force) || !isBool(restart) || !isBool(buf)) throw new ActorActionError("invalid_argument", "options");
    var facing = hasOwn.call(options, "facing") ? options.facing : null;
    if (facing === undefined) facing = null;
    if (facing !== null && (typeof facing !== "string" || FACINGS.indexOf(facing) < 0)) {
      throw new ActorActionError("invalid_facing", "options.facing");
    }
    var source = hasOwn.call(options, "source") ? options.source : "host";
    if (!isNonemptyStr(source)) throw new ActorActionError("invalid_argument", "options.source");
    return { force: force, restart: restart, facing: facing, buffer: buf, source: source };
  };

  ActorActionSystem.prototype._evaluateRequest = function (cset, actor, targetId, force, restart) {
    var curState = actor.state;
    var curDef = cset.states[curState].def;
    var tgtDef = cset.states[targetId].def;
    if (this._isDead(cset, actor)) return { accepted: false, reason: null, reject: "actor_dead" };
    if (targetId === curState) {
      if (restart) return { accepted: true, reason: "same_restart", reject: null };
      return { accepted: false, reason: null, reject: "same_action" };
    }
    if (this._currentArmor(cset, actor) && (tgtDef.category === "reaction" || tgtDef.category === "downed")) {
      return { accepted: false, reason: null, reject: "super_armor" };
    }
    if (force) return { accepted: true, reason: "force", reject: null };
    var targets = this._cancelTargets(cset, curDef, actor.frame_index);
    if (targets.indexOf(targetId) >= 0 || targets.indexOf("*") >= 0) return { accepted: true, reason: "cancel_window", reject: null };
    if (tgtDef.priority > curDef.priority) {
      if (tgtDef.category === "reaction" || tgtDef.category === "downed" || tgtDef.category === "dead") {
        return { accepted: true, reason: "reaction", reject: null };
      }
      if (curDef.interruptible) return { accepted: true, reason: "interruptible", reject: null };
      return { accepted: false, reason: null, reject: "locked" };
    }
    if (curDef.interruptible) return { accepted: true, reason: "interruptible", reject: null };
    return { accepted: false, reason: null, reject: "locked" };
  };

  ActorActionSystem.prototype.request_action = function (actorId, target, options) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) {
      return { ok: false, accepted: false, buffered: false, error: "unknown_actor", reason: "unknown_actor", field: "actor_id" };
    }
    var actor = this._actors[actorId];
    var opts;
    try { opts = this._normRequestOptions(options); }
    catch (exc) {
      if (!(exc instanceof ActorActionError)) throw exc;
      var outErr = fromError(exc);
      outErr.accepted = false; outErr.buffered = false; outErr.reason = exc.code;
      outErr.state = actor.state; outErr.action_id = actor.state;
      return outErr;
    }
    if (!isNonemptyStr(target)) {
      return {
        ok: false, accepted: false, buffered: false, reason: "unknown_target", error: "unknown_target",
        field: "target", target: target, state: actor.state, action_id: actor.state
      };
    }
    var cset = this._action_sets[actor.action_set_id];
    if (!hasOwn.call(cset.states, target)) {
      this._commitEvents([{ type: "action_rejected", payload: { actor_id: actorId, target: target, reason: "unknown_target" } }]);
      return {
        ok: false, accepted: false, buffered: false, reason: "unknown_target", error: "unknown_target",
        target: target, state: actor.state, action_id: actor.state
      };
    }
    var decision = this._evaluateRequest(cset, actor, target, opts.force, opts.restart);
    if (decision.accepted) {
      this._bumpActor(actor);
      var events = [];
      this._emitLeaveAndEnter(actor, events, target, decision.reason, opts.source, opts.facing, true, false, false, "cancelled");
      this._commitEvents(events);
      return {
        ok: true, accepted: true, buffered: false, state: target, action_id: target,
        reason: decision.reason, facing: actor.facing, revision: this.revision
      };
    }
    var reject = decision.reject;
    if (reject === "locked") {
      if (opts.buffer && this.config.default_buffer_seconds > 0) {
        var replaced = actor.buffer !== null;
        var rem = Number(this.config.default_buffer_seconds);
        actor.buffer = { target: target, remaining: rem, force: opts.force, restart: opts.restart, facing: opts.facing, source: opts.source };
        this._commitEvents([{ type: "action_buffered", payload: { actor_id: actorId, target: target, remaining: rem, replaced: replaced } }]);
        return {
          ok: false, accepted: false, buffered: true, reason: "buffered", target: target, remaining: rem,
          state: actor.state, action_id: actor.state, replaced: replaced
        };
      }
    }
    this._commitEvents([{ type: "action_rejected", payload: { actor_id: actorId, target: target, reason: reject } }]);
    var out = {
      ok: false, accepted: false, buffered: false, reason: reject, target: target,
      state: actor.state, action_id: actor.state
    };
    out.error = reject === "locked" ? "action_locked" : reject;
    return out;
  };

  ActorActionSystem.prototype.force_state = function (actorId, state, options) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    if (options === undefined || options === null) options = {};
    if (!isDict(options)) return fail("invalid_argument", { field: "options" });
    if (this.config.strict_unknown_fields) {
      var keys = Object.keys(options);
      for (var i = 0; i < keys.length; i++) {
        if (FORCE_KEYS.indexOf(keys[i]) < 0) return fail("invalid_argument", { field: "options." + keys[i] });
      }
    }
    var facing = hasOwn.call(options, "facing") ? options.facing : null;
    if (facing === undefined) facing = null;
    if (facing !== null && (typeof facing !== "string" || FACINGS.indexOf(facing) < 0)) {
      return fail("invalid_facing", { field: "options.facing" });
    }
    var source = hasOwn.call(options, "source") ? options.source : "forced";
    if (!isNonemptyStr(source)) return fail("invalid_argument", { field: "options.source" });
    var cset = this._action_sets[actor.action_set_id];
    if (typeof state !== "string" || !hasOwn.call(cset.states, state)) return fail("unknown_state", { field: "state" });
    if (this._isDead(cset, actor)) return fail("actor_dead", { field: "state" });
    this._bumpActor(actor);
    var events = [];
    this._emitLeaveAndEnter(actor, events, state, "force", source, facing, true, false, false, "cancelled");
    this._commitEvents(events);
    return {
      ok: true, accepted: true, buffered: false, state: state, action_id: state, reason: "force",
      facing: actor.facing, revision: this.revision, actor: this._snapshot(actor, true)
    };
  };

  ActorActionSystem.prototype.clear_buffer = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    var had = actor.buffer !== null;
    if (had) {
      actor.buffer = null;
      this._bumpActor(actor);
    }
    return { ok: true, actor_id: actorId, cleared: had, revision: this.revision };
  };

  ActorActionSystem.prototype.set_facing = function (actorId, facing, options) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (typeof facing !== "string" || FACINGS.indexOf(facing) < 0) return fail("invalid_facing", { field: "facing" });
    if (options === undefined || options === null) options = {};
    if (!isDict(options)) return fail("invalid_argument", { field: "options" });
    if (this.config.strict_unknown_fields) {
      var keys = Object.keys(options);
      for (var i = 0; i < keys.length; i++) {
        if (FACING_OPTS_KEYS.indexOf(keys[i]) < 0) return fail("invalid_argument", { field: "options." + keys[i] });
      }
    }
    var force = hasOwn.call(options, "force") ? options.force : false;
    if (!isBool(force)) return fail("invalid_argument", { field: "options.force" });
    var actor = this._actors[actorId];
    var cset = this._action_sets[actor.action_set_id];
    var st = cset.states[actor.state].def;
    if (!force && !st.can_turn) return fail("action_locked", { field: "facing", reason: "locked" });
    var old = actor.facing;
    actor.facing = facing;
    this._bumpActor(actor);
    return { ok: true, actor_id: actorId, facing: facing, changed: old !== facing, revision: this.revision };
  };

  ActorActionSystem.prototype.set_paused = function (actorId, paused) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (!isBool(paused)) return fail("invalid_argument", { field: "paused" });
    var actor = this._actors[actorId];
    var changed = actor.paused !== paused;
    actor.paused = paused;
    if (changed) this._bumpActor(actor);
    return { ok: true, actor_id: actorId, paused: paused, changed: changed, revision: this.revision };
  };

  ActorActionSystem.prototype._emitFrameBoundary = function (events, actorId, actionId, st, oldF, newF) {
    events.push({ type: "frame_changed", payload: { actor_id: actorId, action_id: actionId, from_frame: oldF, to_frame: newF, frame_index: newF } });
    for (var i = 0; i < st.frame_events.length; i++) {
      var fe = st.frame_events[i];
      if (fe.frame === newF) {
        events.push({ type: "frame_event", payload: { actor_id: actorId, action_id: actionId, name: fe.name, frame: newF, payload: clone(fe.payload) } });
      }
    }
    var oldWin = this._activeWindowIndices(st, oldF), newWin = this._activeWindowIndices(st, newF);
    var exited = [], entered = [];
    for (var a = 0; a < oldWin.length; a++) if (newWin.indexOf(oldWin[a]) < 0) exited.push(st.windows[oldWin[a]].tag);
    for (var b = 0; b < newWin.length; b++) if (oldWin.indexOf(newWin[b]) < 0) entered.push(st.windows[newWin[b]].tag);
    if (exited.length) events.push({ type: "window_exited", payload: { actor_id: actorId, action_id: actionId, tags: exited } });
    if (entered.length) events.push({ type: "window_entered", payload: { actor_id: actorId, action_id: actionId, tags: entered } });
  };

  ActorActionSystem.prototype._advance = function (actor, dt, events) {
    var cset = this._action_sets[actor.action_set_id];
    var stateId = actor.state;
    var sc = cset.states[stateId];
    var st = sc.def;
    var mode = st.loop_mode;
    if (mode === "once_hold" && actor.completed) return false;
    var durations = sc.durations, cum = sc.cum, total = sc.total;
    if (total <= 0) return false;
    var remaining = Number(dt);
    var t = Number(actor.action_elapsed);
    var f = actor.frame_index;
    while (f < durations.length - 1 && t >= cum[f + 1] - EPS) f += 1;
    if (t < cum[f]) t = cum[f];
    var guardSteps = 0;
    var maxSteps = 2000000;
    while (remaining > EPS) {
      guardSteps += 1;
      if (guardSteps > maxSteps) break;
      var boundary = cum[f + 1];
      var need = boundary - t;
      if (need < 0) need = 0.0;
      if (remaining < need - EPS) {
        t += remaining;
        remaining = 0.0;
        break;
      }
      remaining -= need;
      if (remaining < 0) remaining = 0.0;
      if (f + 1 < durations.length) {
        var oldF = f;
        f = f + 1;
        t = cum[f];
        this._emitFrameBoundary(events, actor.actor_id, stateId, st, oldF, f);
        if (remaining <= EPS) { remaining = 0.0; break; }
        continue;
      }
      if (mode === "loop") {
        var oldLoopF = f;
        t = 0.0;
        f = 0;
        this._emitFrameBoundary(events, actor.actor_id, stateId, st, oldLoopF, f);
        if (remaining <= EPS) { remaining = 0.0; break; }
        continue;
      }
      if (mode === "once_hold") {
        t = total;
        f = durations.length - 1;
        actor.action_elapsed = total;
        actor.frame_index = f;
        actor.completed = true;
        events.push({ type: "action_finished", payload: { actor_id: actor.actor_id, action_id: stateId, state: stateId, reason: "completed", loop: false } });
        return false;
      }
      // once_return
      var oldTags = this._activeTags(st, f);
      if (oldTags.length) {
        events.push({ type: "window_exited", payload: { actor_id: actor.actor_id, action_id: stateId, tags: oldTags } });
      }
      events.push({ type: "action_finished", payload: { actor_id: actor.actor_id, action_id: stateId, state: stateId, reason: "completed", loop: false } });
      var nextId = st.next_state ? st.next_state : cset.def.default_state;
      this._emitLeaveAndEnter(actor, events, nextId, "auto", "auto", null, false, true, true, "cancelled");
      return true;
    }
    actor.action_elapsed = t;
    actor.frame_index = f;
    return false;
  };

  ActorActionSystem.prototype._tickOne = function (actor, dt) {
    if (actor.paused) return { changed: false, events: [] };
    var changed = false;
    var events = [];
    var cset = this._action_sets[actor.action_set_id];
    if (actor.buffer !== null) {
      var buf = actor.buffer;
      if (dt > 0) {
        buf.remaining = buf.remaining - dt;
        changed = true;
      }
      if (buf.remaining <= EPS) {
        var expiredTarget = buf.target;
        actor.buffer = null;
        events.push({ type: "action_buffer_expired", payload: { actor_id: actor.actor_id, target: expiredTarget, remaining: 0 } });
        changed = true;
      } else {
        var dec = this._evaluateRequest(cset, actor, buf.target, buf.force, buf.restart);
        if (dec.accepted) {
          var target = buf.target, facing = buf.facing, source = buf.source;
          actor.buffer = null;
          this._emitLeaveAndEnter(actor, events, target, "buffered_retry", source, facing, true, false, false, "cancelled");
          changed = true;
        }
      }
    }
    if (dt <= 0) return { changed: changed, events: events };
    actor.tick_count += 1;
    changed = true;
    this._advance(actor, dt, events);
    return { changed: changed, events: events };
  };

  ActorActionSystem.prototype.tick = function (actorIdOrDt, maybeDt) {
    var actorId, dtVal;
    if (arguments.length <= 1) {
      actorId = null;
      dtVal = actorIdOrDt;
    } else {
      actorId = actorIdOrDt;
      if (actorId === undefined) actorId = null;
      dtVal = maybeDt;
    }
    this.tick_calls += 1;
    if (!isNumber(dtVal) || dtVal < 0 || dtVal > 60) {
      this.failed_ticks += 1;
      return fail("invalid_dt", { field: "dt" });
    }
    if (actorId !== null && (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId))) {
      this.failed_ticks += 1;
      return fail("unknown_actor", { field: "actor_id" });
    }
    var dtv = Number(dtVal);
    if (actorId !== null) {
      var actor = this._actors[actorId];
      var res = this._tickOne(actor, dtv);
      if (res.changed) {
        this._bumpActor(actor);
        this._commitEvents(res.events);
      }
      return this._snapshot(actor, true);
    }
    var ids = Object.keys(this._actors).sort(cmpIds), snapshots = [];
    for (var i = 0; i < ids.length; i++) {
      var a = this._actors[ids[i]];
      var r = this._tickOne(a, dtv);
      if (r.changed) {
        this._bumpActor(a);
        this._commitEvents(r.events);
      }
      snapshots.push(this._snapshot(a, true));
    }
    return snapshots;
  };

  ActorActionSystem.prototype.get_snapshot = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    return this._snapshot(this._actors[actorId], true);
  };
  ActorActionSystem.prototype.list_snapshots = function () {
    var ids = Object.keys(this._actors).sort(cmpIds), out = [];
    for (var i = 0; i < ids.length; i++) out.push(this._snapshot(this._actors[ids[i]], true));
    return out;
  };
  ActorActionSystem.prototype.get_view = function () {
    return {
      schema: VIEW_SCHEMA, schema_version: 1, module_id: MODULE_ID, version: VERSION,
      revision: this.revision, actors: this.list_snapshots(), summary: this.get_summary(true)
    };
  };
  ActorActionSystem.prototype.get_active_windows = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    var st = this._action_sets[actor.action_set_id].states[actor.state].def;
    var idxs = this._activeWindowIndices(st, actor.frame_index), out = [];
    for (var i = 0; i < idxs.length; i++) {
      var w = st.windows[idxs[i]];
      out.push({ tag: w.tag, invulnerable: w.invulnerable, super_armor: w.super_armor });
    }
    return out;
  };
  ActorActionSystem.prototype.is_window_active = function (actorId, tag) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    if (!isNonemptyStr(tag)) return fail("invalid_argument", { field: "tag" });
    var actor = this._actors[actorId];
    var st = this._action_sets[actor.action_set_id].states[actor.state].def;
    var idxs = this._activeWindowIndices(st, actor.frame_index);
    for (var i = 0; i < idxs.length; i++) if (st.windows[idxs[i]].tag === tag) return true;
    return false;
  };
  ActorActionSystem.prototype.is_invulnerable = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    return this._currentInvuln(this._action_sets[actor.action_set_id], actor);
  };
  ActorActionSystem.prototype.has_super_armor = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    return this._currentArmor(this._action_sets[actor.action_set_id], actor);
  };
  ActorActionSystem.prototype.get_cancel_targets = function (actorId) {
    if (typeof actorId !== "string" || !hasOwn.call(this._actors, actorId)) return fail("unknown_actor", { field: "actor_id" });
    var actor = this._actors[actorId];
    var cset = this._action_sets[actor.action_set_id];
    var st = cset.states[actor.state].def;
    return this._cancelTargets(cset, st, actor.frame_index);
  };

  ActorActionSystem.prototype.get_summary = function (withAliases) {
    var useAliases = withAliases !== false;
    var ids = Object.keys(this._actors), counts = {};
    for (var i = 0; i < ids.length; i++) {
      var st = this._actors[ids[i]].state;
      counts[st] = (counts[st] || 0) + 1;
    }
    var setCount = Object.keys(this._action_sets).length, actorCount = ids.length;
    var out = {
      schema: VIEW_SCHEMA, action_sets: setCount, action_set_count: setCount, actors: actorCount,
      actor_count: actorCount, state_counts: counts, event_count: this._events.length,
      event_total: this.total_events, pending_event_count: this._events.length,
      dropped_events: this.dropped_events, revision: this.revision,
      tick_calls: this.tick_calls, failed_ticks: this.failed_ticks
    };
    if (useAliases) {
      out.actionSets = setCount;
      out.actionSetCount = setCount;
      out.actorCount = actorCount;
      out.stateCounts = clone(counts);
      out.eventCount = out.event_count;
      out.eventTotal = out.event_total;
      out.pendingEventCount = out.pending_event_count;
      out.droppedEvents = out.dropped_events;
      out.tickCalls = out.tick_calls;
      out.failedTicks = out.failed_ticks;
    }
    return out;
  };

  ActorActionSystem.prototype.drain_events = function () {
    var out = clone(this._events);
    this._events = [];
    return out;
  };
  ActorActionSystem.prototype.reset_runtime = function () {
    this._actors = {};
    this._events = [];
    this.revision = 0;
    this._event_seq = 0;
    this.total_events = 0;
    this.dropped_events = 0;
    this.tick_calls = 0;
    this.failed_ticks = 0;
    return { ok: true };
  };
  ActorActionSystem.prototype.reset = function () {
    this._action_sets = {};
    return this.reset_runtime();
  };

  var camelMethods = {
    registerActionSet: "register_action_set", getActionSet: "get_action_set", listActionSets: "list_action_sets",
    hasActionSet: "has_action_set", removeActionSet: "remove_action_set", bindActor: "bind_actor",
    unbindActor: "unbind_actor", getActor: "get_actor", listActors: "list_actors", hasActor: "has_actor",
    resetActor: "reset_actor", requestAction: "request_action", forceState: "force_state",
    clearBuffer: "clear_buffer", setFacing: "set_facing", getSnapshot: "get_snapshot",
    listSnapshots: "list_snapshots", getView: "get_view", getActiveWindows: "get_active_windows",
    isWindowActive: "is_window_active", isInvulnerable: "is_invulnerable", hasSuperArmor: "has_super_armor",
    getCancelTargets: "get_cancel_targets", getSummary: "get_summary", drainEvents: "drain_events",
    setPaused: "set_paused", resetRuntime: "reset_runtime"
  };
  Object.keys(camelMethods).forEach(function (alias) {
    ActorActionSystem.prototype[alias] = ActorActionSystem.prototype[camelMethods[alias]];
  });

  function createActorActionSystem(config) {
    try {
      return new ActorActionSystem(config);
    } catch (exc) {
      if (exc instanceof ActorActionError) throw new ActorActionError("invalid_config", exc.field, exc.code);
      throw exc;
    }
  }

  function stripSnapshotAliases(snap) {
    if (Array.isArray(snap)) return snap.map(stripSnapshotAliases);
    if (!isDict(snap)) return snap;
    var out = clone(snap);
    var aliasKeys = ["actorId", "actionSetId", "actionId", "frameIndex", "frameCount", "frameElapsed",
      "actionElapsed", "actionDuration", "loopMode", "canMove", "canTurn", "moveSpeedScale",
      "activeWindows", "cancelTargets", "tickCount"];
    for (var i = 0; i < aliasKeys.length; i++) delete out[aliasKeys[i]];
    return out;
  }

  function demoRun() {
    var sys = createActorActionSystem();
    var out = {};
    out.default_set = createDefaultActionSet();
    var reg = sys.register_action_set(out.default_set);
    out.register_ok = reg.ok;
    var bind = sys.bind_actor({ actor_id: "hero", action_set_id: "arpg_hero_default", meta: { from: "demo" } });
    out.bind = stripSnapshotAliases(bind.actor);
    out.steps = [];
    var seq = [
      ["request", "walk", { source: "input" }],
      ["request", "run", { source: "input", facing: "left" }],
      ["tick", 0.05, null],
      ["request", "attack", { source: "input" }],
      ["tick", 0.25, null],
      ["request", "dodge", { source: "input" }],
      ["request", "hit", { source: "damage" }],
      ["tick", 0.12, null],
      ["request", "knockdown", { source: "damage" }],
      ["tick", 0.20, null],
      ["request", "getup", { source: "input" }],
      ["tick", 0.10, null],
      ["request", "attack", { source: "input", facing: "right" }],
      ["tick", 0.40, null],
      ["tick", 0.40, null],
      ["request", "dead", { source: "damage" }],
      ["request", "idle", { source: "input" }],
      ["tick", 0.20, null],
      ["reset", null, null]
    ];
    for (var i = 0; i < seq.length; i++) {
      var op = seq[i][0], a = seq[i][1], b = seq[i][2];
      if (op === "request") {
        var res = sys.request_action("hero", a, b);
        out.steps.push({ op: "request", target: a, result: res, events: sys.drain_events() });
      } else if (op === "tick") {
        var snap = stripSnapshotAliases(sys.tick("hero", a));
        out.steps.push({ op: "tick", dt: a, snapshot: snap, events: sys.drain_events() });
      } else if (op === "reset") {
        var rr = sys.reset_actor("hero");
        rr.actor = stripSnapshotAliases(rr.actor);
        out.steps.push({ op: "reset", result: rr, events: sys.drain_events() });
      }
    }
    out.summary = sys.get_summary(false);
    return out;
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, REQUIRES: REQUIRES, CONFIG_SCHEMA: CONFIG_SCHEMA,
    VIEW_SCHEMA: VIEW_SCHEMA, CATEGORIES: CATEGORIES, LOOP_MODES: LOOP_MODES, FACINGS: FACINGS,
    EVENT_TYPES: EVENT_TYPES, FAIL_REASONS: FAIL_REASONS, DEFAULT_CONFIG: DEFAULT_CONFIG,
    MANDATORY_STATES: MANDATORY_STATES, OPTIONAL_STATES: OPTIONAL_STATES,
    ActorActionError: ActorActionError, ActorActionSystem: ActorActionSystem,
    create_actor_action_system: createActorActionSystem, createActorActionSystem: createActorActionSystem,
    create_default_action_set: createDefaultActionSet, createDefaultActionSet: createDefaultActionSet,
    demo_run: demoRun, demoRun: demoRun
  };
});