# -*- coding: utf-8 -*-
"""GM025 对局流程与全局状态（流程控制器与行动时间线通用模板）标准逻辑入口。

作用：提供 run.flow（RunState 全局对局状态 + FlowController 阶段状态机）与
      turn.schedule（TurnScheduler 行动时间线调度）两套纯规则底座；
输入：对局参数 / 流程动作 / 层数变化 / 行动者与时间增量；输出：阶段、状态快照、行动顺序与事件。
纯标准库，无界面依赖；与 standard/web/gm025_run_flow_core.js 同算法同口径。
"""
from __future__ import annotations

import argparse
import json
import math
import sys

VERSION = "0.1.0"
RUN_SNAPSHOT_SCHEMA = "gameplug.run_state_snapshot/1.0"
FLOW_SNAPSHOT_SCHEMA = "gameplug.flow_snapshot/1.0"
TURN_SNAPSHOT_SCHEMA = "gameplug.turn_schedule_snapshot/1.0"
RUN_STATUSES = ("idle", "running", "won", "lost", "abandoned")
FINISH_STATUSES = ("won", "lost", "abandoned")
DEFAULT_STATES = ("title", "setup", "playing", "interlude", "result")
DEFAULT_TRANSITIONS = {
    "title|open_setup": "setup",
    "title|start_run": "playing",
    "title|continue_run": "playing",
    "setup|cancel_setup": "title",
    "setup|start_run": "playing",
    "playing|enter_interlude": "interlude",
    "playing|descend": "playing",
    "playing|ascend": "playing",
    "playing|enter_level": "playing",
    "playing|win": "result",
    "playing|lose": "result",
    "playing|abandon": "result",
    "interlude|resume_playing": "playing",
    "interlude|descend": "playing",
    "interlude|ascend": "playing",
    "interlude|enter_level": "playing",
    "interlude|win": "result",
    "interlude|lose": "result",
    "interlude|abandon": "result",
    "result|return_title": "title",
    "result|open_setup": "setup",
    "result|start_run": "playing",
}
DEFAULT_PRIORITY = -100


class RunFlowError(Exception):
    """对局流程模块的配置或调用错误，带稳定错误码。"""

    def __init__(self, code, message):
        super().__init__("%s: %s" % (code, message))
        self.code = code
        self.message = message


def _is_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def _is_number(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _nonempty_str(v):
    return isinstance(v, str) and bool(v.strip())


def _check_name(v, code="invalid_name", label="name"):
    if not _nonempty_str(v):
        raise RunFlowError(code, "%s must be a non-empty string" % label)
    return v


def _json_copy(value):
    """严格校验为 JSON 兼容值并返回深拷贝；不兼容抛 invalid_value。"""
    if value is None or isinstance(value, bool) or isinstance(value, str):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise RunFlowError("invalid_value", "value must be finite")
        return value
    if isinstance(value, list):
        return [_json_copy(v) for v in value]
    if isinstance(value, dict):
        out = {}
        for k, v in value.items():
            if not isinstance(k, str):
                raise RunFlowError("invalid_value", "object keys must be strings")
            out[k] = _json_copy(v)
        return out
    raise RunFlowError("invalid_value", "value must be JSON-serializable")


def _copy_num_map(raw, label, code):
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise RunFlowError(code, "%s must be an object" % label)
    out = {}
    for k, v in raw.items():
        if not _nonempty_str(k):
            raise RunFlowError(code, "%s key must be a non-empty string" % label)
        if not _is_number(v):
            raise RunFlowError(code, "%s values must be finite numbers" % label)
        out[k] = v
    return out


def _copy_bool_map(raw, label, code):
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise RunFlowError(code, "%s must be an object" % label)
    out = {}
    for k, v in raw.items():
        if not _nonempty_str(k):
            raise RunFlowError(code, "%s key must be a non-empty string" % label)
        if not isinstance(v, bool):
            raise RunFlowError(code, "%s values must be booleans" % label)
        out[k] = v
    return out


def _copy_vars_map(raw, label, code):
    if raw is None:
        return {}
    if not isinstance(raw, dict):
        raise RunFlowError(code, "%s must be an object" % label)
    out = {}
    for k, v in raw.items():
        if not _nonempty_str(k):
            raise RunFlowError(code, "%s key must be a non-empty string" % label)
        try:
            out[k] = _json_copy(v)
        except RunFlowError as e:
            raise RunFlowError(code, "%s value invalid: %s" % (label, e.message))
    return out


def _copy_str_list(raw, label, code):
    if raw is None:
        return []
    if not isinstance(raw, list) or any(not _nonempty_str(x) for x in raw):
        raise RunFlowError(code, "%s must be a list of non-empty strings" % label)
    out = []
    for x in raw:
        if x not in out:
            out.append(x)
    return out


def _make_level_id(depth, branch):
    return "%d:%d" % (depth, branch)


# ---------------------------------------------------------------------------
# 对局全局状态（RunState）
# ---------------------------------------------------------------------------
class RunState:
    """一局游戏的全局运行状态：身份/模式/种子/版本、状态、层数与分支、已生成层、
    计数器、标志、自定义变量、启用规则、结算结果；提供快照与恢复。"""

    def __init__(self, run_id, mode="normal", seed=0, version=1, depth=0, branch=0,
                 level_id="", status="idle", counters=None, flags=None, vars=None,
                 rules=None, generated_levels=None, outcome=""):
        if not _nonempty_str(run_id):
            raise RunFlowError("invalid_state", "run_id must be a non-empty string")
        if not _nonempty_str(mode):
            raise RunFlowError("invalid_state", "mode must be a non-empty string")
        if not _is_int(seed) or seed < 0:
            raise RunFlowError("invalid_state", "seed must be an integer >= 0")
        if not _is_int(version) or version < 1:
            raise RunFlowError("invalid_state", "version must be an integer >= 1")
        if not _is_int(depth) or depth < 0:
            raise RunFlowError("invalid_state", "depth must be an integer >= 0")
        if not _is_int(branch) or branch < 0:
            raise RunFlowError("invalid_state", "branch must be an integer >= 0")
        if not isinstance(level_id, str):
            raise RunFlowError("invalid_state", "level_id must be a string")
        if status not in RUN_STATUSES:
            raise RunFlowError("invalid_state", "status must be one of %s" % (RUN_STATUSES,))
        if not isinstance(outcome, str):
            raise RunFlowError("invalid_state", "outcome must be a string")
        self.run_id = run_id
        self.mode = mode
        self.seed = seed
        self.version = version
        self.status = status
        self.depth = depth
        self.branch = branch
        self.level_id = level_id
        self.counters = _copy_num_map(counters, "counters", "invalid_state")
        self.flags = _copy_bool_map(flags, "flags", "invalid_state")
        self.vars = _copy_vars_map(vars, "vars", "invalid_state")
        self.rules = _copy_str_list(rules, "rules", "invalid_state")
        self.generated_levels = _copy_str_list(generated_levels, "generated_levels", "invalid_state")
        self.outcome = outcome

    # ---- lifecycle ----
    def begin_run(self, options=None):
        opts = {} if options is None else options
        if not isinstance(opts, dict):
            raise RunFlowError("invalid_opts", "options must be an object")
        allowed = {"mode", "seed", "depth", "branch", "level_id"}
        unknown = [k for k in opts if k not in allowed]
        if unknown:
            raise RunFlowError("invalid_opts", "unknown option: %s" % unknown[0])
        mode = opts.get("mode", self.mode)
        if not _nonempty_str(mode):
            raise RunFlowError("invalid_opts", "mode must be a non-empty string")
        seed = opts.get("seed", self.seed)
        if not _is_int(seed) or seed < 0:
            raise RunFlowError("invalid_opts", "seed must be an integer >= 0")
        depth = opts.get("depth", 1)
        if not _is_int(depth) or depth < 1:
            raise RunFlowError("invalid_opts", "depth must be an integer >= 1")
        branch = opts.get("branch", 0)
        if not _is_int(branch) or branch < 0:
            raise RunFlowError("invalid_opts", "branch must be an integer >= 0")
        level_id = opts.get("level_id", None)
        if level_id is None:
            level_id = _make_level_id(depth, branch)
        elif not _nonempty_str(level_id):
            raise RunFlowError("invalid_opts", "level_id must be a non-empty string")
        self.mode = mode
        self.seed = seed
        self.status = "running"
        self.depth = depth
        self.branch = branch
        self.level_id = level_id
        self.counters = {}
        self.flags = {}
        self.vars = {}
        self.rules = []
        self.generated_levels = [level_id]
        self.outcome = ""
        return self.snapshot()

    def finish(self, status, outcome=""):
        if status not in FINISH_STATUSES:
            raise RunFlowError("invalid_opts", "finish status must be won/lost/abandoned")
        if not isinstance(outcome, str):
            raise RunFlowError("invalid_opts", "outcome must be a string")
        self.status = status
        self.outcome = outcome
        return self.snapshot()

    # ---- level / depth ----
    def level_key(self, depth=None, branch=None):
        d = self.depth if depth is None else depth
        b = self.branch if branch is None else branch
        return _make_level_id(d, b)

    def set_depth(self, depth, branch=None, level_id=None, record=False):
        if not _is_int(depth) or depth < 1:
            raise RunFlowError("invalid_opts", "depth must be an integer >= 1")
        if branch is None:
            branch = self.branch
        if not _is_int(branch) or branch < 0:
            raise RunFlowError("invalid_opts", "branch must be an integer >= 0")
        if level_id is None:
            level_id = _make_level_id(depth, branch)
        elif not _nonempty_str(level_id):
            raise RunFlowError("invalid_opts", "level_id must be a non-empty string")
        if not isinstance(record, bool):
            raise RunFlowError("invalid_opts", "record must be a boolean")
        self.depth = depth
        self.branch = branch
        self.level_id = level_id
        if record and level_id not in self.generated_levels:
            self.generated_levels.append(level_id)
        return level_id

    def mark_level_generated(self, depth=None, branch=None):
        d = self.depth if depth is None else depth
        b = self.branch if branch is None else branch
        if not _is_int(d) or d < 1:
            raise RunFlowError("invalid_opts", "depth must be an integer >= 1")
        if not _is_int(b) or b < 0:
            raise RunFlowError("invalid_opts", "branch must be an integer >= 0")
        key = _make_level_id(d, b)
        if key in self.generated_levels:
            return False
        self.generated_levels.append(key)
        return True

    def has_level_generated(self, depth=None, branch=None):
        d = self.depth if depth is None else depth
        b = self.branch if branch is None else branch
        return _make_level_id(d, b) in self.generated_levels

    # ---- counters ----
    def set_counter(self, name, value):
        _check_name(name)
        if not _is_number(value):
            raise RunFlowError("invalid_value", "counter value must be a finite number")
        self.counters[name] = value
        return value

    def add_counter(self, name, delta):
        _check_name(name)
        if not _is_number(delta):
            raise RunFlowError("invalid_value", "counter delta must be a finite number")
        new_value = self.counters.get(name, 0) + delta
        if not _is_number(new_value):
            raise RunFlowError("invalid_value", "counter overflow")
        self.counters[name] = new_value
        return new_value

    def get_counter(self, name, default=0):
        _check_name(name)
        return self.counters.get(name, default)

    def has_counter(self, name):
        _check_name(name)
        return name in self.counters

    # ---- flags ----
    def set_flag(self, name, value=True):
        _check_name(name)
        if not isinstance(value, bool):
            raise RunFlowError("invalid_value", "flag value must be a boolean")
        self.flags[name] = value
        return value

    def get_flag(self, name, default=False):
        _check_name(name)
        if not isinstance(default, bool):
            raise RunFlowError("invalid_value", "flag default must be a boolean")
        return self.flags.get(name, default)

    def toggle_flag(self, name):
        _check_name(name)
        value = not self.flags.get(name, False)
        self.flags[name] = value
        return value

    # ---- vars ----
    def set_var(self, name, value):
        _check_name(name)
        self.vars[name] = _json_copy(value)
        return _json_copy(self.vars[name])

    def get_var(self, name, default=None):
        _check_name(name)
        if name not in self.vars:
            return default
        return _json_copy(self.vars[name])

    def delete_var(self, name):
        _check_name(name)
        if name in self.vars:
            del self.vars[name]
            return True
        return False

    # ---- rules ----
    def enable_rule(self, rule_id):
        _check_name(rule_id, label="rule_id")
        if rule_id in self.rules:
            return False
        self.rules.append(rule_id)
        return True

    def disable_rule(self, rule_id):
        _check_name(rule_id, label="rule_id")
        if rule_id in self.rules:
            self.rules.remove(rule_id)
            return True
        return False

    def has_rule(self, rule_id):
        _check_name(rule_id, label="rule_id")
        return rule_id in self.rules

    # ---- snapshot ----
    def snapshot(self):
        return {
            "schema": RUN_SNAPSHOT_SCHEMA,
            "run_id": self.run_id,
            "mode": self.mode,
            "seed": self.seed,
            "version": self.version,
            "status": self.status,
            "depth": self.depth,
            "branch": self.branch,
            "level_id": self.level_id,
            "generated_levels": list(self.generated_levels),
            "counters": dict(self.counters),
            "flags": dict(self.flags),
            "vars": _json_copy(self.vars),
            "rules": list(self.rules),
            "outcome": self.outcome,
        }

    @classmethod
    def from_snapshot(cls, snapshot):
        if not isinstance(snapshot, dict) or snapshot.get("schema") != RUN_SNAPSHOT_SCHEMA:
            raise RunFlowError("bad_snapshot", "run snapshot schema mismatch")
        try:
            return cls(
                run_id=snapshot["run_id"], mode=snapshot["mode"], seed=snapshot["seed"],
                version=snapshot["version"], status=snapshot["status"], depth=snapshot["depth"],
                branch=snapshot["branch"], level_id=snapshot["level_id"],
                counters=snapshot["counters"], flags=snapshot["flags"], vars=snapshot["vars"],
                rules=snapshot["rules"], generated_levels=snapshot["generated_levels"],
                outcome=snapshot["outcome"],
            )
        except RunFlowError as e:
            if e.code == "bad_snapshot":
                raise
            raise RunFlowError("bad_snapshot", e.message)
        except (KeyError, TypeError) as e:
            raise RunFlowError("bad_snapshot", str(e))


# ---------------------------------------------------------------------------
# 对局流程控制器（FlowController）
# ---------------------------------------------------------------------------
class FlowController:
    """对局阶段状态机：默认阶段 title→setup→playing↔interlude→result→title，
    支持自定义状态/迁移、状态锁定、层数推进（descend/ascend/enter_level）、
    胜/负/放弃结算、事件队列与快照恢复。"""

    def __init__(self, run_state, initial="title"):
        if not isinstance(run_state, RunState):
            raise RunFlowError("invalid_flow", "run_state must be a RunState")
        self.run = run_state
        self._states = []
        self._transitions = {}
        self.phase = ""
        self._seq = 0
        self._history = []
        self._locked = False
        self._events = []
        for name in DEFAULT_STATES:
            self.register_state(name)
        for key, to_state in DEFAULT_TRANSITIONS.items():
            from_state, action = key.split("|", 1)
            self.register_transition(from_state, action, to_state)
        if not _nonempty_str(initial) or initial not in self._states:
            raise RunFlowError("invalid_flow", "unknown initial state")
        self.phase = initial

    # ---- configuration ----
    def register_state(self, name):
        if not _nonempty_str(name):
            raise RunFlowError("invalid_flow", "state name must be a non-empty string")
        if name in self._states:
            raise RunFlowError("duplicate_state", "state exists: %s" % name)
        self._states.append(name)
        return self

    def register_transition(self, from_state, action, to_state):
        if from_state not in self._states or to_state not in self._states:
            raise RunFlowError("unknown_state", "from/to state must be registered")
        if not _nonempty_str(action):
            raise RunFlowError("invalid_flow", "action must be a non-empty string")
        key = from_state + "|" + action
        if key in self._transitions:
            raise RunFlowError("duplicate_transition", "transition exists: %s" % key)
        self._transitions[key] = to_state
        return self

    def states(self):
        return list(self._states)

    def transitions(self):
        return dict(self._transitions)

    def can(self, action):
        if not _nonempty_str(action):
            return False
        return (not self._locked) and ((self.phase + "|" + action) in self._transitions)

    def next_phase(self, action):
        if not _nonempty_str(action):
            return None
        return self._transitions.get(self.phase + "|" + action)

    # ---- lock ----
    def lock(self):
        self._locked = True
        return self

    def unlock(self):
        self._locked = False
        return self

    def is_locked(self):
        return self._locked

    # ---- core transition ----
    def _check_action(self, action):
        if self._locked:
            raise RunFlowError("state_locked", "flow is locked")
        if not _nonempty_str(action):
            raise RunFlowError("invalid_transition", "action must be a non-empty string")
        to_state = self._transitions.get(self.phase + "|" + action)
        if to_state is None:
            raise RunFlowError("invalid_transition", "phase=%s action=%s" % (self.phase, action))
        return to_state

    def _transition(self, action, payload=None):
        to_state = self._check_action(action)
        payload_copy = None
        if payload is not None:
            payload_copy = _json_copy(payload)
        from_state = self.phase
        self.phase = to_state
        self._seq += 1
        record = {"seq": self._seq, "from": from_state, "to": to_state, "action": action}
        self._history.append(record)
        event = {"type": "flow_transition", "seq": self._seq, "from": from_state, "to": to_state, "action": action}
        if payload_copy is not None:
            event["payload"] = payload_copy
        self._events.append(event)
        return to_state

    def go(self, action, payload=None):
        """按已注册迁移表执行动作（用于自定义流程动作）。"""
        return self._transition(action, payload)

    # ---- standard actions ----
    def open_setup(self):
        return self._transition("open_setup")

    def cancel_setup(self):
        return self._transition("cancel_setup")

    def start_run(self, options=None):
        self._check_action("start_run")
        opts = {} if options is None else options
        if not isinstance(opts, dict):
            raise RunFlowError("invalid_opts", "options must be an object")
        self.run.begin_run(opts)
        self._transition("start_run")
        self._events.append({
            "type": "run_started", "run_id": self.run.run_id, "mode": self.run.mode,
            "seed": self.run.seed, "depth": self.run.depth, "branch": self.run.branch,
            "level_id": self.run.level_id, "phase": self.phase,
        })
        return self.phase

    def continue_run(self):
        self._check_action("continue_run")
        if self.run.status != "running":
            raise RunFlowError("not_running", "run status must be running to continue")
        self._transition("continue_run")
        self._events.append({
            "type": "run_continued", "run_id": self.run.run_id, "depth": self.run.depth,
            "branch": self.run.branch, "level_id": self.run.level_id, "phase": self.phase,
        })
        return self.phase

    def enter_interlude(self):
        return self._transition("enter_interlude")

    def resume_playing(self):
        return self._transition("resume_playing")

    def _change_level(self, action, options=None):
        self._check_action(action)
        opts = {} if options is None else options
        if not isinstance(opts, dict):
            raise RunFlowError("invalid_opts", "options must be an object")
        unknown = [k for k in opts if k not in ("branch", "level_id", "record")]
        if unknown:
            raise RunFlowError("invalid_opts", "unknown option: %s" % unknown[0])
        record = opts.get("record", True)
        if not isinstance(record, bool):
            raise RunFlowError("invalid_opts", "record must be a boolean")
        branch_opt = opts.get("branch", None)
        if branch_opt is not None and (not _is_int(branch_opt) or branch_opt < 0):
            raise RunFlowError("invalid_opts", "branch must be an integer >= 0")
        level_opt = opts.get("level_id", None)
        if level_opt is not None and not _nonempty_str(level_opt):
            raise RunFlowError("invalid_opts", "level_id must be a non-empty string")
        from_depth, from_branch = self.run.depth, self.run.branch
        if action == "descend":
            if self.run.depth < 1:
                raise RunFlowError("not_running", "run has no active depth")
            new_depth = self.run.depth + 1
            new_branch = 0 if branch_opt is None else branch_opt
        elif action == "ascend":
            if self.run.depth < 1:
                raise RunFlowError("not_running", "run has no active depth")
            if self.run.depth <= 1:
                raise RunFlowError("min_depth", "cannot ascend above depth 1")
            new_depth = self.run.depth - 1
            new_branch = 0 if branch_opt is None else branch_opt
        else:
            new_depth = self.run.depth
            new_branch = self.run.branch if branch_opt is None else branch_opt
        self.run.set_depth(new_depth, branch=new_branch, level_id=level_opt, record=record)
        self._transition(action)
        direction = "descend" if action == "descend" else ("ascend" if action == "ascend" else "enter")
        self._events.append({
            "type": "level_changed", "direction": direction, "from_depth": from_depth,
            "from_branch": from_branch, "depth": self.run.depth, "branch": self.run.branch,
            "level_id": self.run.level_id, "phase": self.phase,
        })
        return self.phase

    def descend(self, options=None):
        return self._change_level("descend", options)

    def ascend(self, options=None):
        return self._change_level("ascend", options)

    def enter_level(self, options=None):
        return self._change_level("enter_level", options)

    def _finish(self, action, status, outcome=""):
        self._check_action(action)
        if not isinstance(outcome, str):
            raise RunFlowError("invalid_opts", "outcome must be a string")
        self.run.finish(status, outcome)
        self._transition(action)
        self._events.append({
            "type": "run_finished", "status": status, "outcome": outcome,
            "depth": self.run.depth, "branch": self.run.branch, "phase": self.phase,
        })
        return self.phase

    def win(self, outcome=""):
        return self._finish("win", "won", outcome)

    def lose(self, outcome=""):
        return self._finish("lose", "lost", outcome)

    def abandon(self, outcome=""):
        return self._finish("abandon", "abandoned", outcome)

    def return_title(self):
        return self._transition("return_title")

    # ---- events / history ----
    def drain_events(self):
        events = self._events
        self._events = []
        return events

    def history(self):
        return [dict(h) for h in self._history]

    # ---- snapshot ----
    def snapshot(self):
        return {
            "schema": FLOW_SNAPSHOT_SCHEMA,
            "phase": self.phase,
            "locked": self._locked,
            "seq": self._seq,
            "history": [dict(h) for h in self._history],
        }

    def restore(self, snapshot):
        if not isinstance(snapshot, dict) or snapshot.get("schema") != FLOW_SNAPSHOT_SCHEMA:
            raise RunFlowError("bad_snapshot", "flow snapshot schema mismatch")
        phase = snapshot.get("phase")
        locked = snapshot.get("locked")
        seq = snapshot.get("seq")
        history = snapshot.get("history")
        if not isinstance(phase, str) or phase not in self._states:
            raise RunFlowError("bad_snapshot", "flow snapshot phase invalid")
        if not isinstance(locked, bool):
            raise RunFlowError("bad_snapshot", "flow snapshot locked must be boolean")
        if not _is_int(seq) or seq < 0:
            raise RunFlowError("bad_snapshot", "flow snapshot seq invalid")
        if not isinstance(history, list) or len(history) != seq:
            raise RunFlowError("bad_snapshot", "flow snapshot history length mismatch")
        clean = []
        for index, item in enumerate(history):
            if not isinstance(item, dict):
                raise RunFlowError("bad_snapshot", "history record must be an object")
            item_seq = item.get("seq")
            src = item.get("from")
            dst = item.get("to")
            action = item.get("action")
            if not _is_int(item_seq) or item_seq != index + 1:
                raise RunFlowError("bad_snapshot", "history seq mismatch")
            if not isinstance(src, str) or src not in self._states:
                raise RunFlowError("bad_snapshot", "history from invalid")
            if not isinstance(dst, str) or dst not in self._states:
                raise RunFlowError("bad_snapshot", "history to invalid")
            if not _nonempty_str(action):
                raise RunFlowError("bad_snapshot", "history action invalid")
            clean.append({"seq": item_seq, "from": src, "to": dst, "action": action})
        if seq > 0 and clean[-1]["to"] != phase:
            raise RunFlowError("bad_snapshot", "history tail does not match phase")
        self.phase = phase
        self._locked = locked
        self._seq = seq
        self._history = clean
        self._events = []
        return self

    @classmethod
    def from_snapshot(cls, run_state, snapshot):
        controller = cls(run_state)
        return controller.restore(snapshot)


# ---------------------------------------------------------------------------
# 行动时间线调度（TurnScheduler）
# ---------------------------------------------------------------------------
class TurnScheduler:
    """行动时间线调度器：行动者持有 time/priority，next() 取 time 最小者，
    time 相同取 priority 高者，再相同取加入序号小者；spend 累加时间，postpone 推迟。"""

    def __init__(self):
        self.now = 0.0
        self._actors = {}
        self._next_seq = 1
        self.turn_count = 0

    @staticmethod
    def _copy_actor(actor):
        return {"id": actor["id"], "time": actor["time"], "priority": actor["priority"], "seq": actor["seq"]}

    def add(self, actor_id, options=None):
        if not _nonempty_str(actor_id):
            raise RunFlowError("invalid_actor", "actor id must be a non-empty string")
        if actor_id in self._actors:
            raise RunFlowError("duplicate_actor", "actor exists: %s" % actor_id)
        opts = {} if options is None else options
        if not isinstance(opts, dict):
            raise RunFlowError("invalid_opts", "options must be an object")
        unknown = [k for k in opts if k not in ("time", "priority")]
        if unknown:
            raise RunFlowError("invalid_opts", "unknown option: %s" % unknown[0])
        time = opts.get("time", 0)
        priority = opts.get("priority", DEFAULT_PRIORITY)
        if not _is_number(time) or float(time) < 0:
            raise RunFlowError("invalid_opts", "time must be a finite number >= 0")
        if not _is_int(priority):
            raise RunFlowError("invalid_opts", "priority must be an integer")
        seq = self._next_seq
        self._next_seq += 1
        actor = {"id": actor_id, "time": float(time), "priority": priority, "seq": seq}
        self._actors[actor_id] = actor
        return self._copy_actor(actor)

    def remove(self, actor_id):
        if actor_id in self._actors:
            del self._actors[actor_id]
            return True
        return False

    def has(self, actor_id):
        return actor_id in self._actors

    def _get(self, actor_id):
        if actor_id not in self._actors:
            raise RunFlowError("unknown_actor", "unknown actor: %s" % actor_id)
        return self._actors[actor_id]

    def get(self, actor_id):
        return self._copy_actor(self._get(actor_id))

    def spend(self, actor_id, amount):
        actor = self._get(actor_id)
        if not _is_number(amount) or float(amount) < 0:
            raise RunFlowError("invalid_amount", "amount must be a finite number >= 0")
        new_time = actor["time"] + float(amount)
        if not math.isfinite(new_time):
            raise RunFlowError("invalid_amount", "time overflow")
        actor["time"] = new_time
        return new_time

    def postpone(self, actor_id, amount):
        actor = self._get(actor_id)
        if not _is_number(amount) or float(amount) < 0:
            raise RunFlowError("invalid_amount", "amount must be a finite number >= 0")
        target = self.now + float(amount)
        if target > actor["time"]:
            actor["time"] = target
        return actor["time"]

    def set_time(self, actor_id, time):
        actor = self._get(actor_id)
        if not _is_number(time) or float(time) < 0:
            raise RunFlowError("invalid_amount", "time must be a finite number >= 0")
        actor["time"] = float(time)
        return actor["time"]

    def reset_time(self, actor_id):
        actor = self._get(actor_id)
        actor["time"] = 0.0
        return actor["time"]

    def _best(self):
        best = None
        for actor in self._actors.values():
            if best is None:
                best = actor
                continue
            key_a = (actor["time"], -actor["priority"], actor["seq"])
            key_b = (best["time"], -best["priority"], best["seq"])
            if key_a < key_b:
                best = actor
        return best

    def peek(self):
        best = self._best()
        if best is None:
            return None
        return self._copy_actor(best)

    def next(self):
        best = self._best()
        if best is None:
            return None
        self.now = best["time"]
        self.turn_count += 1
        out = self._copy_actor(best)
        out["step"] = self.turn_count
        return out

    def entries(self):
        ordered = sorted(self._actors.values(), key=lambda a: (a["time"], -a["priority"], a["seq"]))
        return [self._copy_actor(a) for a in ordered]

    def clear(self):
        self.now = 0.0
        self._actors = {}
        self._next_seq = 1
        self.turn_count = 0
        return self

    def snapshot(self):
        actors = [self._copy_actor(a) for a in sorted(self._actors.values(), key=lambda x: x["seq"])]
        return {
            "schema": TURN_SNAPSHOT_SCHEMA,
            "now": self.now,
            "next_seq": self._next_seq,
            "turn_count": self.turn_count,
            "actors": actors,
        }

    def restore(self, snapshot):
        if not isinstance(snapshot, dict) or snapshot.get("schema") != TURN_SNAPSHOT_SCHEMA:
            raise RunFlowError("bad_snapshot", "turn snapshot schema mismatch")
        now = snapshot.get("now")
        next_seq = snapshot.get("next_seq")
        turn_count = snapshot.get("turn_count")
        actors = snapshot.get("actors")
        if not _is_number(now) or float(now) < 0:
            raise RunFlowError("bad_snapshot", "turn snapshot now invalid")
        if not _is_int(next_seq) or next_seq < 1:
            raise RunFlowError("bad_snapshot", "turn snapshot next_seq invalid")
        if not _is_int(turn_count) or turn_count < 0:
            raise RunFlowError("bad_snapshot", "turn snapshot turn_count invalid")
        if not isinstance(actors, list):
            raise RunFlowError("bad_snapshot", "turn snapshot actors must be a list")
        clean = {}
        seqs = set()
        for raw in actors:
            if not isinstance(raw, dict):
                raise RunFlowError("bad_snapshot", "turn snapshot actor must be an object")
            aid = raw.get("id")
            time = raw.get("time")
            priority = raw.get("priority")
            seq = raw.get("seq")
            if not _nonempty_str(aid) or aid in clean:
                raise RunFlowError("bad_snapshot", "turn snapshot actor id invalid or duplicated")
            if not _is_number(time) or float(time) < 0:
                raise RunFlowError("bad_snapshot", "turn snapshot actor time invalid")
            if not _is_int(priority):
                raise RunFlowError("bad_snapshot", "turn snapshot actor priority invalid")
            if not _is_int(seq) or seq < 1 or seq >= next_seq or seq in seqs:
                raise RunFlowError("bad_snapshot", "turn snapshot actor seq invalid")
            seqs.add(seq)
            clean[aid] = {"id": aid, "time": float(time), "priority": priority, "seq": seq}
        self.now = float(now)
        self._next_seq = next_seq
        self.turn_count = turn_count
        self._actors = clean
        return self

    @classmethod
    def from_snapshot(cls, snapshot):
        return cls().restore(snapshot)


def demo():
    run = RunState("run-demo", mode="normal", seed=20261221)
    flow = FlowController(run)
    flow.open_setup()
    flow.start_run({"depth": 1})
    run.set_counter("gold", 30)
    run.add_counter("gold", 12)
    run.set_flag("boss_defeated", False)
    run.set_var("hero", {"class": "warrior", "hp": 20})
    run.enable_rule("no_food")
    flow.enter_interlude()
    flow.descend()
    scheduler = TurnScheduler()
    scheduler.add("hero", {"priority": 0, "time": 0})
    scheduler.add("slime", {"priority": -20, "time": 0})
    scheduler.add("fx", {"priority": 100, "time": 0})
    order = []
    for _ in range(4):
        current = scheduler.next()
        order.append(current)
        if current["id"] == "fx":
            scheduler.postpone("fx", 2)
        else:
            scheduler.spend(current["id"], 1)
    return {
        "version": VERSION,
        "phase": flow.phase,
        "run": run.snapshot(),
        "flow": flow.snapshot(),
        "turn_order": order,
        "turns": scheduler.snapshot(),
        "events": flow.drain_events(),
    }


def main(argv=None):
    parser = argparse.ArgumentParser(description="GM025 对局流程与全局状态标准入口")
    parser.add_argument("--demo", action="store_true", help="输出演示 JSON")
    parser.add_argument("--selftest", action="store_true", help="运行内置自检")
    args = parser.parse_args(argv)
    if args.selftest:
        d = demo()
        assert d["phase"] == "playing" and d["run"]["depth"] == 2
        assert [x["id"] for x in d["turn_order"]] == ["fx", "hero", "slime", "hero"]
        assert d["turns"]["turn_count"] == 4
        print(json.dumps({"ok": True, "version": VERSION, "phase": d["phase"], "turns": d["turns"]["turn_count"]}, ensure_ascii=False))
        return 0
    print(json.dumps(demo(), ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    sys.exit(main())