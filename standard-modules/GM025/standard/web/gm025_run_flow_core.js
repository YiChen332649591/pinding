/* GM025 对局流程与全局状态（流程控制器与行动时间线通用模板）浏览器/Node 通用经典 JS 核心
 * 作用：提供 RunState + FlowController（run.flow：全局对局状态、阶段状态机、层数推进、事件与快照）
 *       与 TurnScheduler（turn.schedule：行动时间线调度）两套纯规则底座；
 * 输入：对局参数 / 流程动作 / 层数变化 / 行动者与时间增量；输出：阶段、状态快照、行动顺序与事件。
 * 与 standard/python/main.py 同算法同口径。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GameplugRunFlow = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '0.1.0';
  var RUN_SNAPSHOT_SCHEMA = 'gameplug.run_state_snapshot/1.0';
  var FLOW_SNAPSHOT_SCHEMA = 'gameplug.flow_snapshot/1.0';
  var TURN_SNAPSHOT_SCHEMA = 'gameplug.turn_schedule_snapshot/1.0';
  var RUN_STATUSES = ['idle', 'running', 'won', 'lost', 'abandoned'];
  var FINISH_STATUSES = ['won', 'lost', 'abandoned'];
  var DEFAULT_STATES = ['title', 'setup', 'playing', 'interlude', 'result'];
  var DEFAULT_TRANSITIONS = {
    'title|open_setup': 'setup',
    'title|start_run': 'playing',
    'title|continue_run': 'playing',
    'setup|cancel_setup': 'title',
    'setup|start_run': 'playing',
    'playing|enter_interlude': 'interlude',
    'playing|descend': 'playing',
    'playing|ascend': 'playing',
    'playing|enter_level': 'playing',
    'playing|win': 'result',
    'playing|lose': 'result',
    'playing|abandon': 'result',
    'interlude|resume_playing': 'playing',
    'interlude|descend': 'playing',
    'interlude|ascend': 'playing',
    'interlude|enter_level': 'playing',
    'interlude|win': 'result',
    'interlude|lose': 'result',
    'interlude|abandon': 'result',
    'result|return_title': 'title',
    'result|open_setup': 'setup',
    'result|start_run': 'playing'
  };
  var DEFAULT_PRIORITY = -100;

  class RunFlowError extends Error {
    constructor(code, message) {
      super(message || code);
      this.name = 'RunFlowError';
      this.code = code;
      this.message = message || code;
    }
  }

  function isInt(v) { return typeof v === 'number' && Number.isInteger(v); }
  function isNumber(v) { return typeof v === 'number' && Number.isFinite(v); }
  function nonemptyStr(v) { return typeof v === 'string' && v.trim().length > 0; }
  function checkName(v, code, label) {
    code = code || 'invalid_name';
    label = label || 'name';
    if (!nonemptyStr(v)) throw new RunFlowError(code, label + ' must be a non-empty string');
    return v;
  }

  function jsonCopy(value) {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new RunFlowError('invalid_value', 'value must be finite');
      return value;
    }
    if (Array.isArray(value)) return value.map(function (v) { return jsonCopy(v); });
    if (typeof value === 'object') {
      var proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) throw new RunFlowError('invalid_value', 'value must be plain JSON');
      var out = {};
      Object.keys(value).forEach(function (k) { out[k] = jsonCopy(value[k]); });
      return out;
    }
    throw new RunFlowError('invalid_value', 'value must be JSON-serializable');
  }

  function copyNumMap(raw, label, code) {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new RunFlowError(code, label + ' must be an object');
    var out = {};
    Object.keys(raw).forEach(function (k) {
      if (!nonemptyStr(k)) throw new RunFlowError(code, label + ' key must be a non-empty string');
      if (!isNumber(raw[k])) throw new RunFlowError(code, label + ' values must be finite numbers');
      out[k] = raw[k];
    });
    return out;
  }

  function copyBoolMap(raw, label, code) {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new RunFlowError(code, label + ' must be an object');
    var out = {};
    Object.keys(raw).forEach(function (k) {
      if (!nonemptyStr(k)) throw new RunFlowError(code, label + ' key must be a non-empty string');
      if (typeof raw[k] !== 'boolean') throw new RunFlowError(code, label + ' values must be booleans');
      out[k] = raw[k];
    });
    return out;
  }

  function copyVarsMap(raw, label, code) {
    if (raw === undefined || raw === null) return {};
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new RunFlowError(code, label + ' must be an object');
    var out = {};
    Object.keys(raw).forEach(function (k) {
      if (!nonemptyStr(k)) throw new RunFlowError(code, label + ' key must be a non-empty string');
      try {
        out[k] = jsonCopy(raw[k]);
      } catch (e) {
        throw new RunFlowError(code, label + ' value invalid: ' + e.message);
      }
    });
    return out;
  }

  function copyStrList(raw, label, code) {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw) || raw.some(function (x) { return !nonemptyStr(x); })) {
      throw new RunFlowError(code, label + ' must be a list of non-empty strings');
    }
    var out = [];
    raw.forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    return out;
  }

  function makeLevelId(depth, branch) { return String(depth) + ':' + String(branch); }

  // -------------------------------------------------------------------------
  // 对局全局状态（RunState）
  // -------------------------------------------------------------------------
  class RunState {
    constructor(runId, opts) {
      opts = (opts === undefined || opts === null) ? {} : opts;
      if (typeof opts !== 'object' || Array.isArray(opts)) throw new RunFlowError('invalid_state', 'options must be an object');
      var allowed = ['mode', 'seed', 'version', 'depth', 'branch', 'level_id', 'status', 'counters', 'flags', 'vars', 'rules', 'generated_levels', 'outcome'];
      Object.keys(opts).forEach(function (k) {
        if (allowed.indexOf(k) < 0) throw new RunFlowError('invalid_state', 'unknown option: ' + k);
      });
      var mode = opts.mode === undefined ? 'normal' : opts.mode;
      var seed = opts.seed === undefined ? 0 : opts.seed;
      var version = opts.version === undefined ? 1 : opts.version;
      var depth = opts.depth === undefined ? 0 : opts.depth;
      var branch = opts.branch === undefined ? 0 : opts.branch;
      var levelId = opts.level_id === undefined ? '' : opts.level_id;
      var status = opts.status === undefined ? 'idle' : opts.status;
      var outcome = opts.outcome === undefined ? '' : opts.outcome;
      if (!nonemptyStr(runId)) throw new RunFlowError('invalid_state', 'run_id must be a non-empty string');
      if (!nonemptyStr(mode)) throw new RunFlowError('invalid_state', 'mode must be a non-empty string');
      if (!isInt(seed) || seed < 0) throw new RunFlowError('invalid_state', 'seed must be an integer >= 0');
      if (!isInt(version) || version < 1) throw new RunFlowError('invalid_state', 'version must be an integer >= 1');
      if (!isInt(depth) || depth < 0) throw new RunFlowError('invalid_state', 'depth must be an integer >= 0');
      if (!isInt(branch) || branch < 0) throw new RunFlowError('invalid_state', 'branch must be an integer >= 0');
      if (typeof levelId !== 'string') throw new RunFlowError('invalid_state', 'level_id must be a string');
      if (RUN_STATUSES.indexOf(status) < 0) throw new RunFlowError('invalid_state', 'status invalid');
      if (typeof outcome !== 'string') throw new RunFlowError('invalid_state', 'outcome must be a string');
      this.run_id = runId;
      this.mode = mode;
      this.seed = seed;
      this.version = version;
      this.status = status;
      this.depth = depth;
      this.branch = branch;
      this.level_id = levelId;
      this.counters = copyNumMap(opts.counters, 'counters', 'invalid_state');
      this.flags = copyBoolMap(opts.flags, 'flags', 'invalid_state');
      this.vars = copyVarsMap(opts.vars, 'vars', 'invalid_state');
      this.rules = copyStrList(opts.rules, 'rules', 'invalid_state');
      this.generated_levels = copyStrList(opts.generated_levels, 'generated_levels', 'invalid_state');
      this.outcome = outcome;
    }

    begin_run(options) {
      var opts = (options === undefined || options === null) ? {} : options;
      if (typeof opts !== 'object' || Array.isArray(opts)) throw new RunFlowError('invalid_opts', 'options must be an object');
      var allowed = ['mode', 'seed', 'depth', 'branch', 'level_id'];
      Object.keys(opts).forEach(function (k) {
        if (allowed.indexOf(k) < 0) throw new RunFlowError('invalid_opts', 'unknown option: ' + k);
      });
      var mode = opts.mode === undefined ? this.mode : opts.mode;
      if (!nonemptyStr(mode)) throw new RunFlowError('invalid_opts', 'mode must be a non-empty string');
      var seed = opts.seed === undefined ? this.seed : opts.seed;
      if (!isInt(seed) || seed < 0) throw new RunFlowError('invalid_opts', 'seed must be an integer >= 0');
      var depth = opts.depth === undefined ? 1 : opts.depth;
      if (!isInt(depth) || depth < 1) throw new RunFlowError('invalid_opts', 'depth must be an integer >= 1');
      var branch = opts.branch === undefined ? 0 : opts.branch;
      if (!isInt(branch) || branch < 0) throw new RunFlowError('invalid_opts', 'branch must be an integer >= 0');
      var levelId = opts.level_id === undefined ? null : opts.level_id;
      if (levelId === null) levelId = makeLevelId(depth, branch);
      else if (!nonemptyStr(levelId)) throw new RunFlowError('invalid_opts', 'level_id must be a non-empty string');
      this.mode = mode;
      this.seed = seed;
      this.status = 'running';
      this.depth = depth;
      this.branch = branch;
      this.level_id = levelId;
      this.counters = {};
      this.flags = {};
      this.vars = {};
      this.rules = [];
      this.generated_levels = [levelId];
      this.outcome = '';
      return this.snapshot();
    }

    finish(status, outcome) {
      outcome = outcome === undefined ? '' : outcome;
      if (FINISH_STATUSES.indexOf(status) < 0) throw new RunFlowError('invalid_opts', 'finish status must be won/lost/abandoned');
      if (typeof outcome !== 'string') throw new RunFlowError('invalid_opts', 'outcome must be a string');
      this.status = status;
      this.outcome = outcome;
      return this.snapshot();
    }

    level_key(depth, branch) {
      var d = (depth === undefined || depth === null) ? this.depth : depth;
      var b = (branch === undefined || branch === null) ? this.branch : branch;
      return makeLevelId(d, b);
    }

    set_depth(depth, branch, levelId, record) {
      if (branch === undefined || branch === null) branch = this.branch;
      if (levelId === undefined) levelId = null;
      if (record === undefined) record = false;
      if (!isInt(depth) || depth < 1) throw new RunFlowError('invalid_opts', 'depth must be an integer >= 1');
      if (!isInt(branch) || branch < 0) throw new RunFlowError('invalid_opts', 'branch must be an integer >= 0');
      if (levelId === null) levelId = makeLevelId(depth, branch);
      else if (!nonemptyStr(levelId)) throw new RunFlowError('invalid_opts', 'level_id must be a non-empty string');
      if (typeof record !== 'boolean') throw new RunFlowError('invalid_opts', 'record must be a boolean');
      this.depth = depth;
      this.branch = branch;
      this.level_id = levelId;
      if (record && this.generated_levels.indexOf(levelId) < 0) this.generated_levels.push(levelId);
      return levelId;
    }

    mark_level_generated(depth, branch) {
      var d = (depth === undefined || depth === null) ? this.depth : depth;
      var b = (branch === undefined || branch === null) ? this.branch : branch;
      if (!isInt(d) || d < 1) throw new RunFlowError('invalid_opts', 'depth must be an integer >= 1');
      if (!isInt(b) || b < 0) throw new RunFlowError('invalid_opts', 'branch must be an integer >= 0');
      var key = makeLevelId(d, b);
      if (this.generated_levels.indexOf(key) >= 0) return false;
      this.generated_levels.push(key);
      return true;
    }

    has_level_generated(depth, branch) {
      var d = (depth === undefined || depth === null) ? this.depth : depth;
      var b = (branch === undefined || branch === null) ? this.branch : branch;
      return this.generated_levels.indexOf(makeLevelId(d, b)) >= 0;
    }

    set_counter(name, value) {
      checkName(name);
      if (!isNumber(value)) throw new RunFlowError('invalid_value', 'counter value must be a finite number');
      this.counters[name] = value;
      return value;
    }

    add_counter(name, delta) {
      checkName(name);
      if (!isNumber(delta)) throw new RunFlowError('invalid_value', 'counter delta must be a finite number');
      var newValue = (Object.prototype.hasOwnProperty.call(this.counters, name) ? this.counters[name] : 0) + delta;
      if (!isNumber(newValue)) throw new RunFlowError('invalid_value', 'counter overflow');
      this.counters[name] = newValue;
      return newValue;
    }

    get_counter(name, dflt) {
      checkName(name);
      if (dflt === undefined) dflt = 0;
      return Object.prototype.hasOwnProperty.call(this.counters, name) ? this.counters[name] : dflt;
    }

    has_counter(name) {
      checkName(name);
      return Object.prototype.hasOwnProperty.call(this.counters, name);
    }

    set_flag(name, value) {
      checkName(name);
      if (value === undefined) value = true;
      if (typeof value !== 'boolean') throw new RunFlowError('invalid_value', 'flag value must be a boolean');
      this.flags[name] = value;
      return value;
    }

    get_flag(name, dflt) {
      checkName(name);
      if (dflt === undefined) dflt = false;
      if (typeof dflt !== 'boolean') throw new RunFlowError('invalid_value', 'flag default must be a boolean');
      return Object.prototype.hasOwnProperty.call(this.flags, name) ? this.flags[name] : dflt;
    }

    toggle_flag(name) {
      checkName(name);
      var value = !(Object.prototype.hasOwnProperty.call(this.flags, name) ? this.flags[name] : false);
      this.flags[name] = value;
      return value;
    }

    set_var(name, value) {
      checkName(name);
      this.vars[name] = jsonCopy(value);
      return jsonCopy(this.vars[name]);
    }

    get_var(name, dflt) {
      checkName(name);
      if (dflt === undefined) dflt = null;
      if (!Object.prototype.hasOwnProperty.call(this.vars, name)) return dflt;
      return jsonCopy(this.vars[name]);
    }

    delete_var(name) {
      checkName(name);
      if (Object.prototype.hasOwnProperty.call(this.vars, name)) {
        delete this.vars[name];
        return true;
      }
      return false;
    }

    enable_rule(ruleId) {
      checkName(ruleId, 'invalid_name', 'rule_id');
      if (this.rules.indexOf(ruleId) >= 0) return false;
      this.rules.push(ruleId);
      return true;
    }

    disable_rule(ruleId) {
      checkName(ruleId, 'invalid_name', 'rule_id');
      var idx = this.rules.indexOf(ruleId);
      if (idx >= 0) {
        this.rules.splice(idx, 1);
        return true;
      }
      return false;
    }

    has_rule(ruleId) {
      checkName(ruleId, 'invalid_name', 'rule_id');
      return this.rules.indexOf(ruleId) >= 0;
    }

    snapshot() {
      return {
        schema: RUN_SNAPSHOT_SCHEMA,
        run_id: this.run_id,
        mode: this.mode,
        seed: this.seed,
        version: this.version,
        status: this.status,
        depth: this.depth,
        branch: this.branch,
        level_id: this.level_id,
        generated_levels: this.generated_levels.slice(),
        counters: Object.assign({}, this.counters),
        flags: Object.assign({}, this.flags),
        vars: jsonCopy(this.vars),
        rules: this.rules.slice(),
        outcome: this.outcome
      };
    }

    static from_snapshot(snapshot) {
      if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot) || snapshot.schema !== RUN_SNAPSHOT_SCHEMA) {
        throw new RunFlowError('bad_snapshot', 'run snapshot schema mismatch');
      }
      var need = ['run_id', 'mode', 'seed', 'version', 'status', 'depth', 'branch', 'level_id', 'counters', 'flags', 'vars', 'rules', 'generated_levels', 'outcome'];
      need.forEach(function (k) {
        if (!Object.prototype.hasOwnProperty.call(snapshot, k)) throw new RunFlowError('bad_snapshot', 'run snapshot missing ' + k);
      });
      try {
        return new RunState(snapshot.run_id, {
          mode: snapshot.mode, seed: snapshot.seed, version: snapshot.version, status: snapshot.status,
          depth: snapshot.depth, branch: snapshot.branch, level_id: snapshot.level_id,
          counters: snapshot.counters, flags: snapshot.flags, vars: snapshot.vars,
          rules: snapshot.rules, generated_levels: snapshot.generated_levels, outcome: snapshot.outcome
        });
      } catch (e) {
        if (e instanceof RunFlowError && e.code === 'bad_snapshot') throw e;
        throw new RunFlowError('bad_snapshot', e.message);
      }
    }
  }

  // -------------------------------------------------------------------------
  // 对局流程控制器（FlowController）
  // -------------------------------------------------------------------------
  class FlowController {
    constructor(runState, initial) {
      if (!(runState instanceof RunState)) throw new RunFlowError('invalid_flow', 'run_state must be a RunState');
      this.run = runState;
      this._states = [];
      this._transitions = {};
      this.phase = '';
      this._seq = 0;
      this._history = [];
      this._locked = false;
      this._events = [];
      DEFAULT_STATES.forEach(function (name) { this.register_state(name); }, this);
      var self = this;
      Object.keys(DEFAULT_TRANSITIONS).forEach(function (key) {
        var parts = key.split('|');
        self.register_transition(parts[0], parts[1], DEFAULT_TRANSITIONS[key]);
      });
      var init = (initial === undefined || initial === null) ? 'title' : initial;
      if (!nonemptyStr(init) || this._states.indexOf(init) < 0) throw new RunFlowError('invalid_flow', 'unknown initial state');
      this.phase = init;
    }

    register_state(name) {
      if (!nonemptyStr(name)) throw new RunFlowError('invalid_flow', 'state name must be a non-empty string');
      if (this._states.indexOf(name) >= 0) throw new RunFlowError('duplicate_state', 'state exists: ' + name);
      this._states.push(name);
      return this;
    }

    register_transition(fromState, action, toState) {
      if (this._states.indexOf(fromState) < 0 || this._states.indexOf(toState) < 0) {
        throw new RunFlowError('unknown_state', 'from/to state must be registered');
      }
      if (!nonemptyStr(action)) throw new RunFlowError('invalid_flow', 'action must be a non-empty string');
      var key = fromState + '|' + action;
      if (Object.prototype.hasOwnProperty.call(this._transitions, key)) {
        throw new RunFlowError('duplicate_transition', 'transition exists: ' + key);
      }
      this._transitions[key] = toState;
      return this;
    }

    states() { return this._states.slice(); }

    transitions() { return Object.assign({}, this._transitions); }

    can(action) {
      if (!nonemptyStr(action)) return false;
      return !this._locked && Object.prototype.hasOwnProperty.call(this._transitions, this.phase + '|' + action);
    }

    next_phase(action) {
      if (!nonemptyStr(action)) return null;
      var key = this.phase + '|' + action;
      return Object.prototype.hasOwnProperty.call(this._transitions, key) ? this._transitions[key] : null;
    }

    lock() { this._locked = true; return this; }
    unlock() { this._locked = false; return this; }
    is_locked() { return this._locked; }

    _check_action(action) {
      if (this._locked) throw new RunFlowError('state_locked', 'flow is locked');
      if (!nonemptyStr(action)) throw new RunFlowError('invalid_transition', 'action must be a non-empty string');
      var key = this.phase + '|' + action;
      if (!Object.prototype.hasOwnProperty.call(this._transitions, key)) {
        throw new RunFlowError('invalid_transition', 'phase=' + this.phase + ' action=' + action);
      }
      return this._transitions[key];
    }

    _transition(action, payload) {
      var toState = this._check_action(action);
      var payloadCopy = null;
      if (payload !== undefined && payload !== null) payloadCopy = jsonCopy(payload);
      var fromState = this.phase;
      this.phase = toState;
      this._seq += 1;
      this._history.push({ seq: this._seq, from: fromState, to: toState, action: action });
      var event = { type: 'flow_transition', seq: this._seq, from: fromState, to: toState, action: action };
      if (payloadCopy !== null) event.payload = payloadCopy;
      this._events.push(event);
      return toState;
    }

    go(action, payload) { return this._transition(action, payload); }

    open_setup() { return this._transition('open_setup'); }
    cancel_setup() { return this._transition('cancel_setup'); }

    start_run(options) {
      this._check_action('start_run');
      var opts = (options === undefined || options === null) ? {} : options;
      if (typeof opts !== 'object' || Array.isArray(opts)) throw new RunFlowError('invalid_opts', 'options must be an object');
      this.run.begin_run(opts);
      this._transition('start_run');
      this._events.push({
        type: 'run_started', run_id: this.run.run_id, mode: this.run.mode, seed: this.run.seed,
        depth: this.run.depth, branch: this.run.branch, level_id: this.run.level_id, phase: this.phase
      });
      return this.phase;
    }

    continue_run() {
      this._check_action('continue_run');
      if (this.run.status !== 'running') throw new RunFlowError('not_running', 'run status must be running to continue');
      this._transition('continue_run');
      this._events.push({
        type: 'run_continued', run_id: this.run.run_id, depth: this.run.depth,
        branch: this.run.branch, level_id: this.run.level_id, phase: this.phase
      });
      return this.phase;
    }

    enter_interlude() { return this._transition('enter_interlude'); }
    resume_playing() { return this._transition('resume_playing'); }

    _change_level(action, options) {
      this._check_action(action);
      var opts = (options === undefined || options === null) ? {} : options;
      if (typeof opts !== 'object' || Array.isArray(opts)) throw new RunFlowError('invalid_opts', 'options must be an object');
      Object.keys(opts).forEach(function (k) {
        if (['branch', 'level_id', 'record'].indexOf(k) < 0) throw new RunFlowError('invalid_opts', 'unknown option: ' + k);
      });
      var record = opts.record === undefined ? true : opts.record;
      if (typeof record !== 'boolean') throw new RunFlowError('invalid_opts', 'record must be a boolean');
      var branchOpt = opts.branch === undefined ? null : opts.branch;
      if (branchOpt !== null && (!isInt(branchOpt) || branchOpt < 0)) throw new RunFlowError('invalid_opts', 'branch must be an integer >= 0');
      var levelOpt = opts.level_id === undefined ? null : opts.level_id;
      if (levelOpt !== null && !nonemptyStr(levelOpt)) throw new RunFlowError('invalid_opts', 'level_id must be a non-empty string');
      var fromDepth = this.run.depth;
      var fromBranch = this.run.branch;
      var newDepth, newBranch;
      if (action === 'descend') {
        if (this.run.depth < 1) throw new RunFlowError('not_running', 'run has no active depth');
        newDepth = this.run.depth + 1;
        newBranch = branchOpt === null ? 0 : branchOpt;
      } else if (action === 'ascend') {
        if (this.run.depth < 1) throw new RunFlowError('not_running', 'run has no active depth');
        if (this.run.depth <= 1) throw new RunFlowError('min_depth', 'cannot ascend above depth 1');
        newDepth = this.run.depth - 1;
        newBranch = branchOpt === null ? 0 : branchOpt;
      } else {
        newDepth = this.run.depth;
        newBranch = branchOpt === null ? this.run.branch : branchOpt;
      }
      this.run.set_depth(newDepth, newBranch, levelOpt, record);
      this._transition(action);
      var direction = action === 'descend' ? 'descend' : (action === 'ascend' ? 'ascend' : 'enter');
      this._events.push({
        type: 'level_changed', direction: direction, from_depth: fromDepth, from_branch: fromBranch,
        depth: this.run.depth, branch: this.run.branch, level_id: this.run.level_id, phase: this.phase
      });
      return this.phase;
    }

    descend(options) { return this._change_level('descend', options); }
    ascend(options) { return this._change_level('ascend', options); }
    enter_level(options) { return this._change_level('enter_level', options); }

    _finish(action, status, outcome) {
      this._check_action(action);
      outcome = outcome === undefined ? '' : outcome;
      if (typeof outcome !== 'string') throw new RunFlowError('invalid_opts', 'outcome must be a string');
      this.run.finish(status, outcome);
      this._transition(action);
      this._events.push({
        type: 'run_finished', status: status, outcome: outcome,
        depth: this.run.depth, branch: this.run.branch, phase: this.phase
      });
      return this.phase;
    }

    win(outcome) { return this._finish('win', 'won', outcome); }
    lose(outcome) { return this._finish('lose', 'lost', outcome); }
    abandon(outcome) { return this._finish('abandon', 'abandoned', outcome); }
    return_title() { return this._transition('return_title'); }

    drain_events() {
      var events = this._events;
      this._events = [];
      return events;
    }

    history() { return this._history.map(function (h) { return Object.assign({}, h); }); }

    snapshot() {
      return {
        schema: FLOW_SNAPSHOT_SCHEMA,
        phase: this.phase,
        locked: this._locked,
        seq: this._seq,
        history: this._history.map(function (h) { return Object.assign({}, h); })
      };
    }

    restore(snapshot) {
      if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot) || snapshot.schema !== FLOW_SNAPSHOT_SCHEMA) {
        throw new RunFlowError('bad_snapshot', 'flow snapshot schema mismatch');
      }
      var phase = snapshot.phase;
      var locked = snapshot.locked;
      var seq = snapshot.seq;
      var history = snapshot.history;
      if (typeof phase !== 'string' || this._states.indexOf(phase) < 0) throw new RunFlowError('bad_snapshot', 'flow snapshot phase invalid');
      if (typeof locked !== 'boolean') throw new RunFlowError('bad_snapshot', 'flow snapshot locked must be boolean');
      if (!isInt(seq) || seq < 0) throw new RunFlowError('bad_snapshot', 'flow snapshot seq invalid');
      if (!Array.isArray(history) || history.length !== seq) throw new RunFlowError('bad_snapshot', 'flow snapshot history length mismatch');
      var clean = [];
      var self = this;
      history.forEach(function (item, index) {
        if (item === null || typeof item !== 'object' || Array.isArray(item)) throw new RunFlowError('bad_snapshot', 'history record must be an object');
        if (!isInt(item.seq) || item.seq !== index + 1) throw new RunFlowError('bad_snapshot', 'history seq mismatch');
        if (typeof item.from !== 'string' || self._states.indexOf(item.from) < 0) throw new RunFlowError('bad_snapshot', 'history from invalid');
        if (typeof item.to !== 'string' || self._states.indexOf(item.to) < 0) throw new RunFlowError('bad_snapshot', 'history to invalid');
        if (!nonemptyStr(item.action)) throw new RunFlowError('bad_snapshot', 'history action invalid');
        clean.push({ seq: item.seq, from: item.from, to: item.to, action: item.action });
      });
      if (seq > 0 && clean[clean.length - 1].to !== phase) throw new RunFlowError('bad_snapshot', 'history tail does not match phase');
      this.phase = phase;
      this._locked = locked;
      this._seq = seq;
      this._history = clean;
      this._events = [];
      return this;
    }

    static from_snapshot(runState, snapshot) {
      var controller = new FlowController(runState);
      return controller.restore(snapshot);
    }
  }

  // -------------------------------------------------------------------------
  // 行动时间线调度（TurnScheduler）
  // -------------------------------------------------------------------------
  class TurnScheduler {
    constructor() {
      this.now = 0;
      this._actors = {};
      this._next_seq = 1;
      this.turn_count = 0;
    }

    _copyActor(actor) {
      return { id: actor.id, time: actor.time, priority: actor.priority, seq: actor.seq };
    }

    add(actorId, options) {
      if (!nonemptyStr(actorId)) throw new RunFlowError('invalid_actor', 'actor id must be a non-empty string');
      if (Object.prototype.hasOwnProperty.call(this._actors, actorId)) throw new RunFlowError('duplicate_actor', 'actor exists: ' + actorId);
      var opts = (options === undefined || options === null) ? {} : options;
      if (typeof opts !== 'object' || Array.isArray(opts)) throw new RunFlowError('invalid_opts', 'options must be an object');
      var self = this;
      Object.keys(opts).forEach(function (k) {
        if (['time', 'priority'].indexOf(k) < 0) throw new RunFlowError('invalid_opts', 'unknown option: ' + k);
      });
      var time = opts.time === undefined ? 0 : opts.time;
      var priority = opts.priority === undefined ? DEFAULT_PRIORITY : opts.priority;
      if (!isNumber(time) || time < 0) throw new RunFlowError('invalid_opts', 'time must be a finite number >= 0');
      if (!isInt(priority)) throw new RunFlowError('invalid_opts', 'priority must be an integer');
      var seq = this._next_seq;
      this._next_seq += 1;
      var actor = { id: actorId, time: Number(time), priority: priority, seq: seq };
      this._actors[actorId] = actor;
      return self._copyActor(actor);
    }

    remove(actorId) {
      if (Object.prototype.hasOwnProperty.call(this._actors, actorId)) {
        delete this._actors[actorId];
        return true;
      }
      return false;
    }

    has(actorId) { return Object.prototype.hasOwnProperty.call(this._actors, actorId); }

    _get(actorId) {
      if (!Object.prototype.hasOwnProperty.call(this._actors, actorId)) throw new RunFlowError('unknown_actor', 'unknown actor: ' + actorId);
      return this._actors[actorId];
    }

    get(actorId) { return this._copyActor(this._get(actorId)); }

    spend(actorId, amount) {
      var actor = this._get(actorId);
      if (!isNumber(amount) || amount < 0) throw new RunFlowError('invalid_amount', 'amount must be a finite number >= 0');
      var newTime = actor.time + Number(amount);
      if (!Number.isFinite(newTime)) throw new RunFlowError('invalid_amount', 'time overflow');
      actor.time = newTime;
      return newTime;
    }

    postpone(actorId, amount) {
      var actor = this._get(actorId);
      if (!isNumber(amount) || amount < 0) throw new RunFlowError('invalid_amount', 'amount must be a finite number >= 0');
      var target = this.now + Number(amount);
      if (target > actor.time) actor.time = target;
      return actor.time;
    }

    set_time(actorId, time) {
      var actor = this._get(actorId);
      if (!isNumber(time) || time < 0) throw new RunFlowError('invalid_amount', 'time must be a finite number >= 0');
      actor.time = Number(time);
      return actor.time;
    }

    reset_time(actorId) {
      var actor = this._get(actorId);
      actor.time = 0;
      return actor.time;
    }

    _best() {
      var best = null;
      var self = this;
      Object.keys(this._actors).forEach(function (id) {
        var actor = self._actors[id];
        if (best === null) { best = actor; return; }
        if (actor.time < best.time ||
            (actor.time === best.time && actor.priority > best.priority) ||
            (actor.time === best.time && actor.priority === best.priority && actor.seq < best.seq)) {
          best = actor;
        }
      });
      return best;
    }

    peek() {
      var best = this._best();
      return best === null ? null : this._copyActor(best);
    }

    next() {
      var best = this._best();
      if (best === null) return null;
      this.now = best.time;
      this.turn_count += 1;
      var out = this._copyActor(best);
      out.step = this.turn_count;
      return out;
    }

    entries() {
      var arr = Object.keys(this._actors).map(function (id) { return this._actors[id]; }, this);
      arr.sort(function (a, b) {
        if (a.time !== b.time) return a.time - b.time;
        if (a.priority !== b.priority) return b.priority - a.priority;
        return a.seq - b.seq;
      });
      var self = this;
      return arr.map(function (a) { return self._copyActor(a); });
    }

    clear() {
      this.now = 0;
      this._actors = {};
      this._next_seq = 1;
      this.turn_count = 0;
      return this;
    }

    snapshot() {
      var arr = Object.keys(this._actors).map(function (id) { return this._actors[id]; }, this);
      arr.sort(function (a, b) { return a.seq - b.seq; });
      var self = this;
      return {
        schema: TURN_SNAPSHOT_SCHEMA,
        now: this.now,
        next_seq: this._next_seq,
        turn_count: this.turn_count,
        actors: arr.map(function (a) { return self._copyActor(a); })
      };
    }

    restore(snapshot) {
      if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot) || snapshot.schema !== TURN_SNAPSHOT_SCHEMA) {
        throw new RunFlowError('bad_snapshot', 'turn snapshot schema mismatch');
      }
      var now = snapshot.now;
      var nextSeq = snapshot.next_seq;
      var turnCount = snapshot.turn_count;
      var actors = snapshot.actors;
      if (!isNumber(now) || now < 0) throw new RunFlowError('bad_snapshot', 'turn snapshot now invalid');
      if (!isInt(nextSeq) || nextSeq < 1) throw new RunFlowError('bad_snapshot', 'turn snapshot next_seq invalid');
      if (!isInt(turnCount) || turnCount < 0) throw new RunFlowError('bad_snapshot', 'turn snapshot turn_count invalid');
      if (!Array.isArray(actors)) throw new RunFlowError('bad_snapshot', 'turn snapshot actors must be a list');
      var clean = {};
      var seqs = {};
      actors.forEach(function (raw) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) throw new RunFlowError('bad_snapshot', 'turn snapshot actor must be an object');
        var aid = raw.id, time = raw.time, priority = raw.priority, seq = raw.seq;
        if (!nonemptyStr(aid) || Object.prototype.hasOwnProperty.call(clean, aid)) throw new RunFlowError('bad_snapshot', 'turn snapshot actor id invalid or duplicated');
        if (!isNumber(time) || time < 0) throw new RunFlowError('bad_snapshot', 'turn snapshot actor time invalid');
        if (!isInt(priority)) throw new RunFlowError('bad_snapshot', 'turn snapshot actor priority invalid');
        if (!isInt(seq) || seq < 1 || seq >= nextSeq || Object.prototype.hasOwnProperty.call(seqs, String(seq))) {
          throw new RunFlowError('bad_snapshot', 'turn snapshot actor seq invalid');
        }
        seqs[String(seq)] = true;
        clean[aid] = { id: aid, time: Number(time), priority: priority, seq: seq };
      });
      this.now = Number(now);
      this._next_seq = nextSeq;
      this.turn_count = turnCount;
      this._actors = clean;
      return this;
    }

    static from_snapshot(snapshot) {
      return new TurnScheduler().restore(snapshot);
    }
  }

  function demo() {
    var run = new RunState('run-demo', { mode: 'normal', seed: 20261221 });
    var flow = new FlowController(run);
    flow.open_setup();
    flow.start_run({ depth: 1 });
    run.set_counter('gold', 30);
    run.add_counter('gold', 12);
    run.set_flag('boss_defeated', false);
    run.set_var('hero', { class: 'warrior', hp: 20 });
    run.enable_rule('no_food');
    flow.enter_interlude();
    flow.descend();
    var scheduler = new TurnScheduler();
    scheduler.add('hero', { priority: 0, time: 0 });
    scheduler.add('slime', { priority: -20, time: 0 });
    scheduler.add('fx', { priority: 100, time: 0 });
    var order = [];
    for (var i = 0; i < 4; i += 1) {
      var current = scheduler.next();
      order.push(current);
      if (current.id === 'fx') scheduler.postpone('fx', 2);
      else scheduler.spend(current.id, 1);
    }
    return {
      version: VERSION,
      phase: flow.phase,
      run: run.snapshot(),
      flow: flow.snapshot(),
      turn_order: order,
      turns: scheduler.snapshot(),
      events: flow.drain_events()
    };
  }

  return {
    VERSION: VERSION,
    RUN_SNAPSHOT_SCHEMA: RUN_SNAPSHOT_SCHEMA,
    FLOW_SNAPSHOT_SCHEMA: FLOW_SNAPSHOT_SCHEMA,
    TURN_SNAPSHOT_SCHEMA: TURN_SNAPSHOT_SCHEMA,
    RUN_STATUSES: RUN_STATUSES,
    DEFAULT_STATES: DEFAULT_STATES,
    DEFAULT_TRANSITIONS: DEFAULT_TRANSITIONS,
    RunFlowError: RunFlowError,
    RunState: RunState,
    FlowController: FlowController,
    TurnScheduler: TurnScheduler,
    demo: demo
  };
});