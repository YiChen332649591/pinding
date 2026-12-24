#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM016 通用面板（面板壳与页面栈通用模板）· v0.1.0 标准核心

接口：panel.host / panel.stack / panel.view（IF-051 ~ IF-053）
职责：注册 PanelDef、单栈打开 / 关闭 / 聚焦、模态阻断、内容快照、动作意图、6 类事件、
只读 PanelViewState（gameplug.panel_view/1.0）与 19 个失败原因。
边界：不保存设置值 / 表单草稿（GM014 / GM015 管）、不执行动作业务、不碰存档（GM001）、
不做 HUD / 路由 / 主题设计系统 / 动画音效 / 具体业务面板；不持久化面板栈。
P1/P2 预留接口在 P0 统一返回 reserved_feature。
"""
import copy
import json
import math
import sys

SCHEMA = "gameplug.module/2.0"
MODULE_ID = "generic:panel-host"
MODULE_CODE = "GM016"
MODULE_NAME = "通用面板（面板壳与页面栈通用模板）"
VERSION = "0.1.0"
PROVIDES = ["panel.host", "panel.stack", "panel.view"]
REQUIRES = []

PANEL_DEF_SCHEMA = "gameplug.panel_def/1.0"
PANEL_VIEW_SCHEMA = "gameplug.panel_view/1.0"

PANEL_KINDS = ["modal", "drawer", "floating"]
CONTENT_TYPES = ["empty", "form", "custom"]
ACTION_KINDS = ["primary", "secondary", "danger", "ghost"]
UI_CLOSE_REASONS = ["close_button", "backdrop", "escape"]
PROGRAM_CLOSE_REASONS = ["program", "action"]

DEFAULT_WIDTH = {"modal": "480px", "drawer": "420px", "floating": "320px"}
DEFAULT_HEIGHT = {"modal": "auto", "drawer": "100vh", "floating": "auto"}

EVENT_TYPES = [
    "panel_registered",
    "panel_opened",
    "panel_focused",
    "panel_closed",
    "panel_content_changed",
    "panel_action_requested",
]

FAIL_REASONS = [
    "invalid_argument",
    "invalid_panel_id",
    "invalid_panel_def",
    "unsupported_panel_kind",
    "invalid_content",
    "invalid_action_def",
    "duplicate_action_id",
    "panel_exists",
    "unknown_panel",
    "unknown_action",
    "action_disabled",
    "no_open_panel",
    "panel_not_open",
    "panel_blocked",
    "modal_blocking",
    "not_closable",
    "backdrop_close_disabled",
    "escape_close_disabled",
    "invalid_close_reason",
]

RESERVED_FEATURES = {
    "open_panel_instance": "P1",
    "dock_panel": "P1",
    "set_panel_animation": "P1",
    "set_theme_tokens": "P1",
    "set_focus_trap": "P1",
    "load_content_async": "P1",
    "export_ui_state": "P1",
    "import_ui_state": "P1",
    "arrange_windows": "P2",
    "set_window_drag_resize": "P2",
    "set_nested_container": "P2",
}

PANEL_DEF_KEYS = [
    "schema", "id", "title", "description", "kind", "modal", "width", "height",
    "position", "closable", "backdrop_close", "escape_close", "content", "actions", "meta",
]
CONTENT_KEYS = ["type", "renderer", "view", "data", "meta"]
ACTION_KEYS = ["id", "label", "kind", "disabled", "visible", "payload"]


def _fail(reason, **extra):
    out = {"ok": False, "reason": reason}
    out.update(extra)
    return out


def _clone(value):
    return copy.deepcopy(value)


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _json_clone(value, seen=None):
    """校验并深拷贝 JSON 兼容值；返回 (ok, cloned_or_path)。"""
    if seen is None:
        seen = []
    if value is None or isinstance(value, bool) or isinstance(value, str):
        return True, value
    if isinstance(value, int):
        return True, value
    if isinstance(value, float):
        if not math.isfinite(value):
            return False, None
        return True, value
    if isinstance(value, list):
        if any(value is item for item in seen):
            return False, None
        seen.append(value)
        out = []
        for item in value:
            ok, got = _json_clone(item, seen)
            if not ok:
                seen.pop()
                return False, None
            out.append(got)
        seen.pop()
        return True, out
    if isinstance(value, dict):
        if any(value is item for item in seen):
            return False, None
        seen.append(value)
        out = {}
        for key, item in value.items():
            if not isinstance(key, str):
                seen.pop()
                return False, None
            ok, got = _json_clone(item, seen)
            if not ok:
                seen.pop()
                return False, None
            out[key] = got
        seen.pop()
        return True, out
    return False, None


def _json_object_or_none(value):
    ok, cloned = _json_clone(value)
    if not ok or not isinstance(cloned, dict):
        return None, False
    return cloned, True


def _json_equal(a, b):
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if _is_number(a) and _is_number(b):
        return a == b
    if isinstance(a, str) or isinstance(b, str):
        return isinstance(a, str) and isinstance(b, str) and a == b
    if a is None or b is None:
        return a is None and b is None
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_json_equal(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a.keys()) != set(b.keys()):
            return False
        return all(_json_equal(a[k], b[k]) for k in a.keys())
    return False


def _valid_panel_id(value):
    return isinstance(value, str) and bool(value.strip())


def _normalize_dimension(raw, field, kind_default):
    if raw is None:
        return None, None
    if _is_number(raw):
        if raw <= 0:
            return None, _fail("invalid_panel_def", field=field)
        return raw, None
    if isinstance(raw, str):
        if not raw.strip():
            return None, _fail("invalid_panel_def", field=field)
        return raw, None
    return None, _fail("invalid_panel_def", field=field)


def _normalize_content(raw, path="content"):
    """规范化 PanelContent；返回 (normalized, fail)."""
    if not isinstance(raw, dict):
        return None, _fail("invalid_content", field=path)
    for key in raw.keys():
        if key not in CONTENT_KEYS:
            return None, _fail("invalid_content", field=path + "." + str(key))
    ctype = raw.get("type", "empty")
    if not isinstance(ctype, str) or ctype not in CONTENT_TYPES:
        return None, _fail("invalid_content", field=path + ".type")
    if ctype == "empty":
        return {"type": "empty", "renderer": None, "view": None, "data": None, "meta": {}}, None

    if "renderer" in raw and raw.get("renderer") is not None:
        renderer = raw.get("renderer")
        if not isinstance(renderer, str) or not renderer.strip():
            return None, _fail("invalid_content", field=path + ".renderer")
    elif ctype == "form":
        renderer = "form.renderer"
    else:
        renderer = None

    view = None
    if "view" in raw and raw.get("view") is not None:
        view, ok = _json_object_or_none(raw.get("view"))
        if not ok:
            return None, _fail("invalid_content", field=path + ".view")

    data = None
    if "data" in raw:
        ok, cloned = _json_clone(raw.get("data"))
        if not ok:
            return None, _fail("invalid_content", field=path + ".data")
        data = cloned

    meta = {}
    if "meta" in raw:
        meta, ok = _json_object_or_none(raw.get("meta"))
        if not ok:
            return None, _fail("invalid_content", field=path + ".meta")

    return {
        "type": ctype,
        "renderer": renderer,
        "view": view,
        "data": data,
        "meta": meta,
    }, None


def _normalize_actions(raw):
    """规范化动作定义；返回 (list, fail)。失败原因顺序：invalid_action_def → duplicate_action_id。"""
    if not isinstance(raw, list):
        return None, _fail("invalid_action_def", field="actions")
    actions = []
    for index, item in enumerate(raw):
        base = "actions[%d]" % index
        if not isinstance(item, dict):
            return None, _fail("invalid_action_def", field=base)
        for key in item.keys():
            if key not in ACTION_KEYS:
                return None, _fail("invalid_action_def", field=base + "." + str(key))
        aid = item.get("id")
        if not isinstance(aid, str) or not aid.strip():
            return None, _fail("invalid_action_def", field=base + ".id")
        label = item.get("label")
        if not isinstance(label, str) or not label.strip():
            return None, _fail("invalid_action_def", field=base + ".label")
        kind = item.get("kind", "secondary")
        if not isinstance(kind, str) or kind not in ACTION_KINDS:
            return None, _fail("invalid_action_def", field=base + ".kind")
        disabled = item.get("disabled", False)
        if not isinstance(disabled, bool):
            return None, _fail("invalid_action_def", field=base + ".disabled")
        visible = item.get("visible", True)
        if not isinstance(visible, bool):
            return None, _fail("invalid_action_def", field=base + ".visible")
        payload = None
        if "payload" in item:
            ok, cloned = _json_clone(item.get("payload"))
            if not ok:
                return None, _fail("invalid_action_def", field=base + ".payload")
            payload = cloned
        actions.append({
            "id": aid,
            "label": label,
            "kind": kind,
            "disabled": disabled,
            "visible": visible,
            "payload": payload,
        })
    seen = set()
    for action in actions:
        if action["id"] in seen:
            return None, _fail("duplicate_action_id", action_id=action["id"], field="actions")
        seen.add(action["id"])
    return actions, None


def _normalize_panel_def(raw):
    """严格校验并规范化 PanelDef；返回 (normalized, fail)。"""
    if not isinstance(raw, dict):
        return None, _fail("invalid_argument", field="panel_def")
    pid = raw.get("id")
    if not isinstance(pid, str) or not pid.strip():
        return None, _fail("invalid_panel_id", field="id")
    kind = raw.get("kind", "modal")
    if not isinstance(kind, str) or kind not in PANEL_KINDS:
        return None, _fail("unsupported_panel_kind", field="kind")
    for key in raw.keys():
        if key not in PANEL_DEF_KEYS:
            return None, _fail("invalid_panel_def", field=str(key))

    if "schema" in raw and raw.get("schema") != PANEL_DEF_SCHEMA:
        return None, _fail("invalid_panel_def", field="schema")

    title = raw.get("title", "")
    if not isinstance(title, str):
        return None, _fail("invalid_panel_def", field="title")
    description = raw.get("description", "")
    if not isinstance(description, str):
        return None, _fail("invalid_panel_def", field="description")

    default_modal = kind != "floating"
    if "modal" in raw:
        modal = raw.get("modal")
        if not isinstance(modal, bool):
            return None, _fail("invalid_panel_def", field="modal")
        if kind == "modal" and modal is False:
            return None, _fail("invalid_panel_def", field="modal")
    else:
        modal = default_modal

    if "width" in raw:
        width, err = _normalize_dimension(raw.get("width"), "width", kind)
    else:
        width, err = DEFAULT_WIDTH[kind], None
    if err:
        return None, err
    if "height" in raw:
        height, err = _normalize_dimension(raw.get("height"), "height", kind)
    else:
        height, err = DEFAULT_HEIGHT[kind], None
    if err:
        return None, err

    position = None
    if "position" in raw and raw.get("position") is not None:
        raw_pos = raw.get("position")
        if not isinstance(raw_pos, dict):
            return None, _fail("invalid_panel_def", field="position")
        for key in raw_pos.keys():
            if key not in ("x", "y"):
                return None, _fail("invalid_panel_def", field="position." + str(key))
        if "x" not in raw_pos or not _is_number(raw_pos.get("x")):
            return None, _fail("invalid_panel_def", field="position.x")
        if "y" not in raw_pos or not _is_number(raw_pos.get("y")):
            return None, _fail("invalid_panel_def", field="position.y")
        position = {"x": raw_pos["x"], "y": raw_pos["y"]}

    closable = raw.get("closable", True)
    if not isinstance(closable, bool):
        return None, _fail("invalid_panel_def", field="closable")
    if "backdrop_close" in raw:
        backdrop_close = raw.get("backdrop_close")
        if not isinstance(backdrop_close, bool):
            return None, _fail("invalid_panel_def", field="backdrop_close")
    else:
        backdrop_close = modal
    if "escape_close" in raw:
        escape_close = raw.get("escape_close")
        if not isinstance(escape_close, bool):
            return None, _fail("invalid_panel_def", field="escape_close")
    else:
        escape_close = closable

    meta = {}
    if "meta" in raw:
        meta, ok = _json_object_or_none(raw.get("meta"))
        if not ok:
            return None, _fail("invalid_panel_def", field="meta")

    if "content" in raw:
        content, err = _normalize_content(raw.get("content"), path="content")
        if err:
            return None, err
    else:
        content = {"type": "empty", "renderer": None, "view": None, "data": None, "meta": {}}

    if "actions" in raw:
        actions, err = _normalize_actions(raw.get("actions"))
        if err:
            return None, err
    else:
        actions = []

    normalized = {
        "schema": PANEL_DEF_SCHEMA,
        "id": pid,
        "title": title,
        "description": description,
        "kind": kind,
        "modal": modal,
        "width": width,
        "height": height,
        "position": position,
        "closable": closable,
        "backdrop_close": backdrop_close,
        "escape_close": escape_close,
        "content": content,
        "actions": actions,
        "meta": meta,
    }
    return normalized, None


class PanelHost(object):
    def __init__(self):
        self._defs = {}
        self._stack = []
        self._contents = {}
        self._active = None
        self._revision = 0
        self._seq = 0
        self._events = []
        self._subscribers = []

    # ---------- 内部工具 ----------
    def _emit(self, event_type, payload):
        self._seq += 1
        event = {"seq": self._seq, "type": event_type, "payload": _clone(payload)}
        self._events.append(event)
        for callback in list(self._subscribers):
            try:
                callback(_clone(event))
            except Exception:
                pass
        return event

    def _is_blocked(self, panel_id):
        if panel_id not in self._stack:
            return False
        index = self._stack.index(panel_id)
        for above in self._stack[index + 1:]:
            if self._defs[above]["modal"] is True:
                return True
        return False

    def _has_modal_open(self):
        return any(self._defs[pid]["modal"] is True for pid in self._stack)

    def _close_common(self, panel_id, close_reason):
        was_active = self._active == panel_id
        self._stack.remove(panel_id)
        self._contents.pop(panel_id, None)
        self._active = self._stack[-1] if self._stack else None
        self._revision += 1
        self._emit("panel_closed", {
            "panel_id": panel_id,
            "reason": close_reason,
            "was_active": was_active,
            "active_panel_id": self._active,
            "stack": list(self._stack),
        })
        if was_active and self._stack:
            self._emit("panel_focused", {
                "panel_id": self._active,
                "previous_panel_id": panel_id,
                "cause": "close",
                "active_panel_id": self._active,
            })
        return {
            "ok": True,
            "panel_id": panel_id,
            "closed": True,
            "reason": close_reason,
            "active_panel_id": self._active,
        }

    # ---------- 8.1 构造与定义注册 ----------
    def register_panel(self, panel_def):
        normalized, err = _normalize_panel_def(panel_def)
        if err:
            return err
        panel_id = normalized["id"]
        if panel_id in self._defs:
            return _fail("panel_exists", panel_id=panel_id)
        self._defs[panel_id] = normalized
        self._revision += 1
        self._emit("panel_registered", {"panel_id": panel_id})
        return {"ok": True, "panel_id": panel_id}

    def get_panel_def(self, panel_id):
        if not isinstance(panel_id, str) or panel_id not in self._defs:
            return None
        return _clone(self._defs[panel_id])

    def list_panel_defs(self):
        return [_clone(item) for item in self._defs.values()]

    # ---------- 8.2 打开 / 切换 ----------
    def open_panel(self, panel_id, options=None):
        if not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        override = None
        has_content = False
        if options is not None:
            if not isinstance(options, dict):
                return _fail("invalid_argument", field="options")
            for key in options.keys():
                if key != "content":
                    return _fail("invalid_argument", field="options." + str(key))
            if "content" in options:
                override, err = _normalize_content(options.get("content"), path="options.content")
                if err:
                    return err
                has_content = True
        if panel_id not in self._defs:
            return _fail("unknown_panel", panel_id=panel_id)

        definition = self._defs[panel_id]
        if panel_id in self._stack:
            if self._is_blocked(panel_id):
                return _fail("panel_blocked", panel_id=panel_id)
            if self._active == panel_id:
                return {
                    "ok": True, "panel_id": panel_id,
                    "already_open": True, "focused": False,
                    "active_panel_id": panel_id,
                }
            previous = self._active
            self._stack.remove(panel_id)
            self._stack.append(panel_id)
            self._active = panel_id
            self._revision += 1
            self._emit("panel_focused", {
                "panel_id": panel_id,
                "previous_panel_id": previous,
                "cause": "focus",
                "active_panel_id": panel_id,
            })
            return {
                "ok": True, "panel_id": panel_id,
                "already_open": True, "focused": True,
                "active_panel_id": panel_id,
            }

        if definition["modal"] is False and self._has_modal_open():
            return _fail("modal_blocking", panel_id=panel_id)
        previous = self._active
        content = _clone(override) if has_content else _clone(definition["content"])
        self._stack.append(panel_id)
        self._contents[panel_id] = content
        self._active = panel_id
        self._revision += 1
        self._emit("panel_opened", {
            "panel_id": panel_id,
            "kind": definition["kind"],
            "modal": definition["modal"],
            "active_panel_id": panel_id,
            "stack": list(self._stack),
        })
        self._emit("panel_focused", {
            "panel_id": panel_id,
            "previous_panel_id": previous,
            "cause": "open",
            "active_panel_id": panel_id,
        })
        return {
            "ok": True, "panel_id": panel_id,
            "already_open": False, "focused": True,
            "active_panel_id": panel_id,
        }

    def toggle_panel(self, panel_id, options=None):
        if not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        if panel_id not in self._defs:
            return _fail("unknown_panel", panel_id=panel_id)
        if panel_id not in self._stack:
            return self.open_panel(panel_id, options)
        if self._active == panel_id:
            return self.request_close(panel_id, "close_button")
        return self.focus_panel(panel_id)

    # ---------- 8.3 关闭 ----------
    def request_close(self, panel_id=None, reason="close_button"):
        if panel_id is not None and not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        if not isinstance(reason, str):
            return _fail("invalid_argument", field="reason")
        if reason not in UI_CLOSE_REASONS:
            return _fail("invalid_close_reason", close_reason=reason)
        if panel_id is None:
            if not self._stack:
                return _fail("no_open_panel")
            panel_id = self._stack[-1]
        else:
            if panel_id not in self._defs:
                return _fail("unknown_panel", panel_id=panel_id)
            if panel_id not in self._stack:
                return _fail("panel_not_open", panel_id=panel_id)
        if self._is_blocked(panel_id):
            return _fail("panel_blocked", panel_id=panel_id)
        if panel_id != self._active and reason in ("backdrop", "escape"):
            return _fail("panel_blocked", panel_id=panel_id)
        definition = self._defs[panel_id]
        if definition["closable"] is False:
            return _fail("not_closable", panel_id=panel_id)
        if reason == "backdrop" and definition["backdrop_close"] is False:
            return _fail("backdrop_close_disabled", panel_id=panel_id)
        if reason == "escape" and definition["escape_close"] is False:
            return _fail("escape_close_disabled", panel_id=panel_id)
        return self._close_common(panel_id, reason)

    def close_panel(self, panel_id=None, reason="program"):
        if panel_id is not None and not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        if not isinstance(reason, str):
            return _fail("invalid_argument", field="reason")
        if reason not in PROGRAM_CLOSE_REASONS:
            return _fail("invalid_close_reason", close_reason=reason)
        if panel_id is None:
            if not self._stack:
                return _fail("no_open_panel")
            panel_id = self._stack[-1]
        else:
            if panel_id not in self._defs:
                return _fail("unknown_panel", panel_id=panel_id)
            if panel_id not in self._stack:
                return _fail("panel_not_open", panel_id=panel_id)
        return self._close_common(panel_id, reason)

    # ---------- 8.4 焦点与栈查询 ----------
    def focus_panel(self, panel_id):
        if not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        if panel_id not in self._defs:
            return _fail("unknown_panel", panel_id=panel_id)
        if panel_id not in self._stack:
            return _fail("panel_not_open", panel_id=panel_id)
        if self._active == panel_id:
            return {"ok": True, "panel_id": panel_id, "already_active": True}
        if self._is_blocked(panel_id):
            return _fail("panel_blocked", panel_id=panel_id)
        previous = self._active
        self._stack.remove(panel_id)
        self._stack.append(panel_id)
        self._active = panel_id
        self._revision += 1
        self._emit("panel_focused", {
            "panel_id": panel_id,
            "previous_panel_id": previous,
            "cause": "focus",
            "active_panel_id": panel_id,
        })
        return {"ok": True, "panel_id": panel_id, "already_active": False, "active_panel_id": panel_id}

    def get_stack(self):
        return list(self._stack)

    def get_active_panel(self):
        return self._active

    def is_input_blocked(self):
        return self._active is not None and self._defs[self._active]["modal"] is True

    # ---------- 8.5 内容更新 ----------
    def set_content(self, panel_id, content):
        if not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        if panel_id not in self._defs:
            return _fail("unknown_panel", panel_id=panel_id)
        if panel_id not in self._stack:
            return _fail("panel_not_open", panel_id=panel_id)
        normalized, err = _normalize_content(content, path="content")
        if err:
            return err
        if _json_equal(self._contents[panel_id], normalized):
            return {"ok": True, "panel_id": panel_id, "changed": False}
        self._contents[panel_id] = normalized
        self._revision += 1
        self._emit("panel_content_changed", {"panel_id": panel_id, "content": _clone(normalized)})
        return {"ok": True, "panel_id": panel_id, "changed": True}

    # ---------- 8.6 动作意图 ----------
    def request_action(self, panel_id, action_id):
        if not _valid_panel_id(panel_id):
            return _fail("invalid_argument", field="panel_id")
        if not isinstance(action_id, str):
            return _fail("invalid_argument", field="action_id")
        if panel_id not in self._defs:
            return _fail("unknown_panel", panel_id=panel_id)
        if panel_id not in self._stack:
            return _fail("panel_not_open", panel_id=panel_id)
        if self._is_blocked(panel_id):
            return _fail("panel_blocked", panel_id=panel_id)
        action = None
        for item in self._defs[panel_id]["actions"]:
            if item["id"] == action_id:
                action = item
                break
        if action is None:
            return _fail("unknown_action", panel_id=panel_id, action_id=action_id)
        if action["disabled"] is True or action["visible"] is False:
            return _fail("action_disabled", panel_id=panel_id, action_id=action_id)
        payload = {
            "panel_id": panel_id,
            "action_id": action_id,
            "action_kind": action["kind"],
            "label": action["label"],
            "payload": _clone(action["payload"]),
        }
        self._emit("panel_action_requested", payload)
        result = {"ok": True}
        result.update(_clone(payload))
        return result

    # ---------- 8.7 视图 / 事件 / 统计 ----------
    def get_view_model(self):
        stack_items = []
        blocked_count = 0
        modal_open_count = 0
        for index, panel_id in enumerate(self._stack):
            definition = self._defs[panel_id]
            blocked = False
            for above in self._stack[index + 1:]:
                if self._defs[above]["modal"] is True:
                    blocked = True
                    break
            if blocked:
                blocked_count += 1
            if definition["modal"] is True:
                modal_open_count += 1
            stack_items.append({
                "panel_id": panel_id,
                "title": definition["title"],
                "description": definition["description"],
                "kind": definition["kind"],
                "modal": definition["modal"],
                "layout": {
                    "width": _clone(definition["width"]),
                    "height": _clone(definition["height"]),
                    "position": _clone(definition["position"]),
                },
                "closable": definition["closable"],
                "backdrop_close": definition["backdrop_close"],
                "escape_close": definition["escape_close"],
                "content": _clone(self._contents[panel_id]),
                "actions": _clone(definition["actions"]),
                "meta": _clone(definition["meta"]),
                "is_active": self._active == panel_id,
                "blocked": blocked,
            })
        open_count = len(self._stack)
        return {
            "schema": PANEL_VIEW_SCHEMA,
            "schema_version": 1,
            "module_id": MODULE_ID,
            "version": VERSION,
            "revision": self._revision,
            "active_panel_id": self._active,
            "input_blocked": self.is_input_blocked(),
            "stack": stack_items,
            "summary": {
                "registered_count": len(self._defs),
                "open_count": open_count,
                "modal_open_count": modal_open_count,
                "blocked_count": blocked_count,
                "stack_depth": open_count,
            },
        }

    def get_revision(self):
        return self._revision

    def get_stats(self):
        view = self.get_view_model()
        summary = view["summary"]
        return {
            "registered_count": summary["registered_count"],
            "open_count": summary["open_count"],
            "modal_open_count": summary["modal_open_count"],
            "blocked_count": summary["blocked_count"],
            "stack_depth": summary["stack_depth"],
            "active_panel_id": self._active,
            "revision": self._revision,
        }

    def get_event_count(self):
        return self._seq

    def subscribe(self, callback):
        if not callable(callback):
            return _fail("invalid_argument", field="callback")
        self._subscribers.append(callback)

        def unsubscribe():
            if callback in self._subscribers:
                self._subscribers.remove(callback)
            return None

        return {"ok": True, "unsubscribe": unsubscribe}

    def drain_events(self):
        out = _clone(self._events)
        self._events = []
        return out

    # ---------- 8.9 预留接口 ----------
    def _reserved(self, feature):
        policy = RESERVED_FEATURES.get(feature, "P1")
        return {
            "ok": False,
            "supported": False,
            "status": "reserved",
            "reason": "reserved_feature",
            "feature": feature,
            "policy": policy,
        }

    def open_panel_instance(self, *args, **kwargs):
        return self._reserved("open_panel_instance")

    def dock_panel(self, *args, **kwargs):
        return self._reserved("dock_panel")

    def set_panel_animation(self, *args, **kwargs):
        return self._reserved("set_panel_animation")

    def set_theme_tokens(self, *args, **kwargs):
        return self._reserved("set_theme_tokens")

    def set_focus_trap(self, *args, **kwargs):
        return self._reserved("set_focus_trap")

    def load_content_async(self, *args, **kwargs):
        return self._reserved("load_content_async")

    def export_ui_state(self, *args, **kwargs):
        return self._reserved("export_ui_state")

    def import_ui_state(self, *args, **kwargs):
        return self._reserved("import_ui_state")

    def arrange_windows(self, *args, **kwargs):
        return self._reserved("arrange_windows")

    def set_window_drag_resize(self, *args, **kwargs):
        return self._reserved("set_window_drag_resize")

    def set_nested_container(self, *args, **kwargs):
        return self._reserved("set_nested_container")


def create_panel_host():
    return PanelHost()


# ---------- 演示 / 对拍脚本 ----------
def _demo_defs():
    return [
        {
            "id": "settings",
            "title": "设置",
            "kind": "modal",
            "modal": True,
            "content": {
                "type": "form",
                "renderer": "form.renderer",
                "view": {"form_id": "demo_settings", "revision": 1, "summary": {"field_count": 3}},
            },
            "actions": [
                {"id": "apply", "label": "应用修改", "kind": "primary"},
                {"id": "cancel", "label": "取消", "kind": "secondary"},
                {"id": "reset", "label": "恢复默认", "kind": "ghost"},
            ],
        },
        {
            "id": "saves",
            "title": "存档槽",
            "kind": "drawer",
            "content": {"type": "custom", "renderer": "save.slots", "data": {"slots": ["槽位 1", "槽位 2"]}},
            "actions": [
                {"id": "save", "label": "保存", "kind": "primary"},
                {"id": "delete", "label": "删除", "kind": "danger", "disabled": True},
            ],
        },
        {
            "id": "debug",
            "title": "调试面板",
            "kind": "floating",
            "width": 300,
            "position": {"x": 24, "y": 24},
            "content": {"type": "custom", "renderer": "debug.info", "data": {"tick": 1}},
            "actions": [
                {"id": "refresh", "label": "刷新", "kind": "secondary"},
                {"id": "hidden", "label": "隐藏按钮", "visible": False},
                {"id": "disabled_btn", "label": "禁用按钮", "disabled": True},
            ],
            "meta": {"owner": "demo"},
        },
        {
            "id": "note",
            "title": "便签",
            "kind": "floating",
            "width": "260px",
            "height": "auto",
            "content": {"type": "custom", "renderer": "note.text", "data": {"text": "浮层便签"}},
        },
        {
            "id": "confirm",
            "title": "确认退出",
            "kind": "modal",
            "content": {"type": "custom", "renderer": "confirm.text", "data": {"text": "当前进度可能丢失，确定退出？"}},
            "actions": [
                {"id": "confirm", "label": "确定退出", "kind": "danger"},
                {"id": "cancel", "label": "取消", "kind": "secondary"},
            ],
        },
        {
            "id": "locked",
            "title": "不可关闭面板",
            "kind": "modal",
            "closable": False,
            "backdrop_close": False,
            "escape_close": False,
            "actions": [{"id": "force", "label": "程序关闭", "kind": "danger"}],
        },
    ]


def demo_run():
    host = create_panel_host()
    steps = {}
    for definition in _demo_defs():
        res = host.register_panel(definition)
        if not res["ok"]:
            return {"register_error": res}
    steps["open_settings"] = host.open_panel("settings")
    steps["open_confirm"] = host.open_panel("confirm")
    steps["focus_blocked"] = host.focus_panel("settings")
    steps["open_nonmodal_blocked"] = host.open_panel("note")
    steps["action_blocked"] = host.request_action("settings", "apply")
    steps["close_confirm"] = host.close_panel("confirm", "action")
    steps["focus_settings_already"] = host.focus_panel("settings")
    steps["close_settings"] = host.close_panel("settings", "program")
    steps["open_debug"] = host.open_panel("debug")
    steps["open_note"] = host.open_panel("note")
    steps["focus_debug"] = host.focus_panel("debug")
    steps["open_saves"] = host.open_panel("saves")
    steps["close_blocked_note"] = host.request_close("note", "close_button")
    steps["close_saves_backdrop"] = host.request_close("saves", "backdrop")
    steps["open_confirm_again"] = host.open_panel("confirm")
    steps["open_debug_blocked"] = host.open_panel("debug")
    steps["action_debug_blocked"] = host.request_action("debug", "refresh")
    steps["close_confirm_again"] = host.close_panel("confirm", "action")
    steps["set_content"] = host.set_content("debug", {
        "type": "custom", "renderer": "debug.info", "data": {"tick": 2},
    })
    steps["set_content_same"] = host.set_content("debug", {
        "type": "custom", "renderer": "debug.info", "data": {"tick": 2},
    })
    steps["action_refresh"] = host.request_action("debug", "refresh")
    steps["action_disabled"] = host.request_action("debug", "disabled_btn")
    steps["action_hidden"] = host.request_action("debug", "hidden")
    steps["close_debug_escape"] = host.request_close("debug", "escape")
    steps["close_note_program"] = host.close_panel("note", "program")
    steps["close_empty"] = host.request_close(None, "close_button")
    steps["toggle_missing"] = host.toggle_panel("missing")
    steps["toggle_saves"] = host.toggle_panel("saves")
    steps["toggle_saves_close"] = host.toggle_panel("saves")
    steps["reserved_instance"] = host.open_panel_instance("debug")
    steps["reserved_dock"] = host.dock_panel("debug")
    events = host.drain_events()
    return {
        "module_id": MODULE_ID,
        "version": VERSION,
        "schema": PANEL_VIEW_SCHEMA,
        "steps": steps,
        "events": events,
        "final_revision": host.get_revision(),
        "final_view": host.get_view_model(),
        "final_stats": host.get_stats(),
        "event_count": host.get_event_count(),
    }


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    if len(sys.argv) > 1 and sys.argv[1] == "--demo":
        print(json.dumps(demo_run(), ensure_ascii=False, sort_keys=True, indent=2))
        return 0
    print("GM016 通用面板 v%s · IF-051~IF-053 panel.host / panel.stack / panel.view" % VERSION)
    print("用法: python main.py --demo")
    return 0


if __name__ == "__main__":
    sys.exit(main())