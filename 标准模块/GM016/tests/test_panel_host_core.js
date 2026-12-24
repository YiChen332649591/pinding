#!/usr/bin/env node
/* GM016 通用面板 · 浏览器 / Node 共用核心自测（--parity 输出与 Python demo_run 对拍 JSON） */
"use strict";
const assert = require("assert");
const path = require("path");
const GM = require(path.join(__dirname, "..", "standard", "web", "gm016_panel_host.js"));
const GM014 = require(path.join(__dirname, "..", "..", "GM014", "standard", "web", "gm014_settings_registry.js"));
const GM015 = require(path.join(__dirname, "..", "..", "GM015", "standard", "web", "gm015_form_renderer.js"));

if (process.argv.includes("--parity")) {
  process.stdout.write(JSON.stringify(GM.demo_run()));
  process.exit(0);
}

function defModal(id, extra) {
  return Object.assign({ id: id, title: "面板 " + id, kind: "modal" }, extra || {});
}
function defFloating(id, extra) {
  return Object.assign({ id: id, title: "浮层 " + id, kind: "floating" }, extra || {});
}
function defDrawer(id, extra) {
  return Object.assign({ id: id, title: "抽屉 " + id, kind: "drawer" }, extra || {});
}
function makeHost() {
  const h = GM.createPanelHost();
  for (let i = 0; i < arguments.length; i++) {
    const res = h.register_panel(arguments[i]);
    assert.strictEqual(res.ok, true, JSON.stringify(res));
  }
  h.drain_events();
  return h;
}
function types(events) { return events.map((e) => e.type); }

let passed = 0;
function ok(name, fn) {
  fn();
  passed += 1;
  console.log("ok", passed, name);
}

ok("01 defaults modal drawer floating", () => {
  const h = GM.createPanelHost();
  h.register_panel({ id: "m" });
  const m = h.get_panel_def("m");
  assert.strictEqual(m.schema, "gameplug.panel_def/1.0");
  assert.strictEqual(m.title, "");
  assert.strictEqual(m.kind, "modal");
  assert.strictEqual(m.modal, true);
  assert.strictEqual(m.width, "480px");
  assert.strictEqual(m.height, "auto");
  assert.strictEqual(m.position, null);
  assert.strictEqual(m.closable, true);
  assert.strictEqual(m.backdrop_close, true);
  assert.strictEqual(m.escape_close, true);
  assert.deepStrictEqual(m.content, { type: "empty", renderer: null, view: null, data: null, meta: {} });
  assert.deepStrictEqual(m.actions, []);
  assert.deepStrictEqual(m.meta, {});
  h.register_panel({ id: "d", kind: "drawer" });
  const d = h.get_panel_def("d");
  assert.strictEqual(d.modal, true);
  assert.strictEqual(d.width, "420px");
  assert.strictEqual(d.height, "100vh");
  assert.strictEqual(d.backdrop_close, true);
  h.register_panel({ id: "f", kind: "floating" });
  const f = h.get_panel_def("f");
  assert.strictEqual(f.modal, false);
  assert.strictEqual(f.width, "320px");
  assert.strictEqual(f.height, "auto");
  assert.strictEqual(f.backdrop_close, false);
  assert.strictEqual(f.escape_close, true);
  h.register_panel({ id: "d2", kind: "drawer", modal: false, closable: false });
  const d2 = h.get_panel_def("d2");
  assert.strictEqual(d2.modal, false);
  assert.strictEqual(d2.backdrop_close, false);
  assert.strictEqual(d2.escape_close, false);
});

ok("02 panel def validation", () => {
  const h = makeHost();
  const rev = h.get_revision();
  assert.strictEqual(h.register_panel("x").reason, "invalid_argument");
  assert.strictEqual(h.register_panel({}).reason, "invalid_panel_id");
  assert.strictEqual(h.register_panel({ id: "   " }).reason, "invalid_panel_id");
  assert.strictEqual(h.register_panel({ id: 5 }).reason, "invalid_panel_id");
  assert.strictEqual(h.register_panel({ id: "a", kind: "popup" }).reason, "unsupported_panel_kind");
  assert.strictEqual(h.register_panel({ id: "a", kind: "" }).reason, "unsupported_panel_kind");
  const bad = h.register_panel({ id: "a", unknown: 1 });
  assert.strictEqual(bad.reason, "invalid_panel_def");
  assert.strictEqual(bad.field, "unknown");
  assert.strictEqual(h.register_panel({ id: "a", title: 3 }).field, "title");
  assert.strictEqual(h.register_panel({ id: "a", modal: false }).field, "modal");
  assert.strictEqual(h.register_panel({ id: "a", width: -1 }).field, "width");
  assert.strictEqual(h.register_panel({ id: "a", height: "" }).field, "height");
  assert.strictEqual(h.register_panel({ id: "a", position: { x: 1 } }).field, "position.y");
  assert.strictEqual(h.register_panel({ id: "a", position: { x: 1, y: 2, z: 3 } }).field, "position.z");
  assert.strictEqual(h.register_panel({ id: "a", closable: 1 }).field, "closable");
  assert.strictEqual(h.register_panel({ id: "a", meta: [] }).field, "meta");
  assert.strictEqual(h.register_panel({ id: "a", schema: "x" }).field, "schema");
  assert.strictEqual(h.get_revision(), rev);
  assert.deepStrictEqual(h.drain_events(), []);
});

ok("03 content and action validation", () => {
  const h = makeHost();
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "weird" } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "form", renderer: " " } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", data: NaN } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", view: [] } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", meta: [] } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", extra: 1 } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { actions: {} })).reason, "invalid_action_def");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "", label: "x" }] })).reason, "invalid_action_def");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "x", label: "" }] })).reason, "invalid_action_def");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "x", label: "X", kind: "link" }] })).field, "actions[0].kind");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "x", label: "X", disabled: 1 }] })).field, "actions[0].disabled");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "x", label: "X", visible: "yes" }] })).field, "actions[0].visible");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "x", label: "X", payload: Infinity }] })).reason, "invalid_action_def");
  assert.strictEqual(h.register_panel(defModal("a", { actions: [{ id: "x", label: "X", extra: 1 }] })).field, "actions[0].extra");
  const dup = h.register_panel(defModal("a", { actions: [{ id: "x", label: "X" }, { id: "x", label: "Y" }] }));
  assert.strictEqual(dup.reason, "duplicate_action_id");
  assert.strictEqual(dup.action_id, "x");
  assert.strictEqual(h.register_panel(defModal("b", { content: { type: "empty", renderer: "x", meta: { a: 1 } } })).ok, true);
  assert.deepStrictEqual(h.get_panel_def("b").content, { type: "empty", renderer: null, view: null, data: null, meta: {} });
  assert.strictEqual(h.register_panel(defModal("c", { content: { type: "form" } })).ok, true);
  assert.strictEqual(h.get_panel_def("c").content.renderer, "form.renderer");
});

ok("04 duplicate and zero side effects", () => {
  const h = makeHost(defModal("a"));
  const rev = h.get_revision();
  h.drain_events();
  assert.strictEqual(h.register_panel(defModal("a")).reason, "panel_exists");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "bad" } })).reason, "invalid_content");
  assert.strictEqual(h.get_revision(), rev);
  assert.strictEqual(h.list_panel_defs().length, 1);
  assert.deepStrictEqual(h.drain_events(), []);
});

ok("05 deep copy isolation", () => {
  const raw = defModal("a", {
    content: { type: "custom", data: { list: [1, 2] } },
    actions: [{ id: "go", label: "Go", payload: { x: 1 } }],
    meta: { m: [1] }
  });
  const h = GM.createPanelHost();
  h.register_panel(raw);
  raw.title = "被改了";
  raw.content.data.list.push(3);
  raw.actions[0].payload.x = 9;
  const got = h.get_panel_def("a");
  assert.strictEqual(got.title, "面板 a");
  assert.deepStrictEqual(got.content.data.list, [1, 2]);
  assert.strictEqual(got.actions[0].payload.x, 1);
  got.title = "返回值被改了";
  got.content.data.list.push(9);
  got.meta.m.push(2);
  const again = h.get_panel_def("a");
  assert.strictEqual(again.title, "面板 a");
  assert.deepStrictEqual(again.content.data.list, [1, 2]);
  assert.deepStrictEqual(again.meta.m, [1]);
  const listed = h.list_panel_defs();
  listed[0].title = "x";
  assert.strictEqual(h.get_panel_def("a").title, "面板 a");
  assert.strictEqual(h.get_panel_def("missing"), null);
});

ok("06 empty view model", () => {
  const h = GM.createPanelHost();
  const view = h.get_view_model();
  assert.strictEqual(view.schema, "gameplug.panel_view/1.0");
  assert.strictEqual(view.schema_version, 1);
  assert.strictEqual(view.module_id, "generic:panel-host");
  assert.strictEqual(view.version, "0.1.0");
  assert.strictEqual(view.revision, 0);
  assert.strictEqual(view.active_panel_id, null);
  assert.strictEqual(view.input_blocked, false);
  assert.deepStrictEqual(view.stack, []);
  assert.deepStrictEqual(view.summary, { registered_count: 0, open_count: 0, modal_open_count: 0, blocked_count: 0, stack_depth: 0 });
  h.register_panel(defModal("a"));
  const v2 = h.get_view_model();
  assert.strictEqual(v2.summary.registered_count, 1);
  assert.strictEqual(v2.revision, 1);
});

ok("07 open modal and events", () => {
  const h = makeHost(defModal("settings", { title: "设置" }));
  const rev = h.get_revision();
  const res = h.open_panel("settings");
  assert.deepStrictEqual(res, { ok: true, panel_id: "settings", already_open: false, focused: true, active_panel_id: "settings" });
  assert.strictEqual(h.get_revision(), rev + 1);
  const view = h.get_view_model();
  assert.strictEqual(view.active_panel_id, "settings");
  assert.strictEqual(view.input_blocked, true);
  assert.deepStrictEqual(view.stack.map((x) => x.panel_id), ["settings"]);
  assert.strictEqual(view.stack[0].is_active, true);
  assert.strictEqual(view.stack[0].blocked, false);
  assert.deepStrictEqual(view.stack[0].layout, { width: "480px", height: "auto", position: null });
  const events = h.drain_events();
  assert.deepStrictEqual(types(events), ["panel_opened", "panel_focused"]);
  assert.deepStrictEqual(events[0].payload, { panel_id: "settings", kind: "modal", modal: true, active_panel_id: "settings", stack: ["settings"] });
  assert.deepStrictEqual(events[1].payload, { panel_id: "settings", previous_panel_id: null, cause: "open", active_panel_id: "settings" });
  assert.deepStrictEqual(events.map((e) => e.seq), [2, 3]);
});

ok("08 drawer default and modal false", () => {
  const h = makeHost(defDrawer("d1"), defDrawer("d2", { modal: false }));
  h.open_panel("d1");
  assert.strictEqual(h.is_input_blocked(), true);
  assert.strictEqual(h.get_view_model().stack[0].modal, true);
  h.close_panel("d1", "program");
  h.open_panel("d2");
  assert.strictEqual(h.is_input_blocked(), false);
  assert.strictEqual(h.get_view_model().stack[0].modal, false);
});

ok("09 floating default", () => {
  const h = makeHost(defFloating("f1"), defFloating("f2"));
  h.open_panel("f1");
  assert.strictEqual(h.is_input_blocked(), false);
  h.open_panel("f2");
  assert.deepStrictEqual(h.get_stack(), ["f1", "f2"]);
  assert.strictEqual(h.get_active_panel(), "f2");
  assert.strictEqual(h.is_input_blocked(), false);
});

ok("10 open already active noop", () => {
  const h = makeHost(defModal("a"));
  h.open_panel("a");
  const rev = h.get_revision();
  h.drain_events();
  const res = h.open_panel("a", { content: { type: "custom", data: { ignored: true } } });
  assert.deepStrictEqual(res, { ok: true, panel_id: "a", already_open: true, focused: false, active_panel_id: "a" });
  assert.strictEqual(h.get_revision(), rev);
  assert.deepStrictEqual(h.drain_events(), []);
  assert.strictEqual(h.get_view_model().stack[0].content.type, "empty");
});

ok("11 focus two nonmodal", () => {
  const h = makeHost(defFloating("a", { content: { type: "custom", data: { v: 1 } } }),
    defFloating("b", { content: { type: "custom", data: { v: 2 } } }));
  h.open_panel("a");
  h.open_panel("b");
  const rev = h.get_revision();
  h.drain_events();
  const res = h.focus_panel("a");
  assert.deepStrictEqual(res, { ok: true, panel_id: "a", already_active: false, active_panel_id: "a" });
  assert.deepStrictEqual(h.get_stack(), ["b", "a"]);
  assert.strictEqual(h.get_revision(), rev + 1);
  const events = h.drain_events();
  assert.strictEqual(events.length, 1);
  assert.strictEqual(events[0].type, "panel_focused");
  assert.deepStrictEqual(events[0].payload, { panel_id: "a", previous_panel_id: "b", cause: "focus", active_panel_id: "a" });
  const contents = {};
  h.get_view_model().stack.forEach((x) => { contents[x.panel_id] = x.content.data; });
  assert.deepStrictEqual(contents, { a: { v: 1 }, b: { v: 2 } });
  assert.deepStrictEqual(h.focus_panel("a"), { ok: true, panel_id: "a", already_active: true });
});

ok("12 blocked panel rules", () => {
  const h = makeHost(defFloating("low", { actions: [{ id: "x", label: "X" }] }), defModal("top"));
  h.open_panel("low");
  h.open_panel("top");
  assert.strictEqual(h.get_view_model().stack[0].blocked, true);
  assert.strictEqual(h.focus_panel("low").reason, "panel_blocked");
  assert.strictEqual(h.request_action("low", "x").reason, "panel_blocked");
  assert.strictEqual(h.request_close("low", "close_button").reason, "panel_blocked");
  assert.strictEqual(h.request_close("low", "backdrop").reason, "panel_blocked");
  const res = h.set_content("low", { type: "custom", data: { tick: 2 } });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.changed, true);
  const res2 = h.close_panel("low", "program");
  assert.strictEqual(res2.ok, true);
  assert.strictEqual(h.get_active_panel(), "top");
});

ok("13 modal blocking and stack", () => {
  const h = makeHost(defModal("m1"), defModal("m2"), defFloating("f"));
  h.drain_events();
  h.open_panel("m1");
  h.drain_events();
  assert.strictEqual(h.open_panel("f").reason, "modal_blocking");
  assert.deepStrictEqual(h.drain_events(), []);
  h.open_panel("m2");
  const view = h.get_view_model();
  assert.deepStrictEqual(view.stack.map((x) => x.panel_id), ["m1", "m2"]);
  assert.deepStrictEqual(view.stack.map((x) => x.blocked), [true, false]);
  assert.deepStrictEqual(view.stack.map((x) => x.is_active), [false, true]);
  assert.strictEqual(view.summary.modal_open_count, 2);
  assert.strictEqual(view.summary.blocked_count, 1);
  assert.strictEqual(view.input_blocked, true);
  h.drain_events();
  const res = h.close_panel("m2", "program");
  assert.strictEqual(res.active_panel_id, "m1");
  const events = h.drain_events();
  assert.deepStrictEqual(types(events), ["panel_closed", "panel_focused"]);
  assert.deepStrictEqual(events[1].payload, { panel_id: "m1", previous_panel_id: "m2", cause: "close", active_panel_id: "m1" });
  assert.strictEqual(h.is_input_blocked(), true);
});

ok("14 close only panel", () => {
  const h = makeHost(defModal("a"));
  h.open_panel("a");
  h.drain_events();
  const rev = h.get_revision();
  const res = h.close_panel("a", "program");
  assert.deepStrictEqual(res, { ok: true, panel_id: "a", closed: true, reason: "program", active_panel_id: null });
  assert.strictEqual(h.get_revision(), rev + 1);
  assert.strictEqual(h.get_active_panel(), null);
  assert.strictEqual(h.is_input_blocked(), false);
  assert.deepStrictEqual(h.get_stack(), []);
  const events = h.drain_events();
  assert.deepStrictEqual(types(events), ["panel_closed"]);
  assert.deepStrictEqual(events[0].payload, { panel_id: "a", reason: "program", was_active: true, active_panel_id: null, stack: [] });
  assert.strictEqual(h.close_panel(null, "program").reason, "no_open_panel");
  assert.strictEqual(h.request_close(null, "close_button").reason, "no_open_panel");
});

ok("15 close bottom nonactive", () => {
  const h = makeHost(defFloating("a"), defFloating("b"));
  h.open_panel("a");
  h.open_panel("b");
  h.drain_events();
  const rev = h.get_revision();
  assert.strictEqual(h.close_panel("a", "program").ok, true);
  assert.strictEqual(h.get_active_panel(), "b");
  assert.deepStrictEqual(h.get_stack(), ["b"]);
  assert.strictEqual(h.get_revision(), rev + 1);
  const events = h.drain_events();
  assert.deepStrictEqual(types(events), ["panel_closed"]);
  assert.strictEqual(events[0].payload.was_active, false);
});

ok("16 toggle panel", () => {
  const h = makeHost(defFloating("f"));
  assert.strictEqual(h.toggle_panel("missing").reason, "unknown_panel");
  const res = h.toggle_panel("f");
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.already_open, false);
  assert.deepStrictEqual(h.get_stack(), ["f"]);
  const res2 = h.toggle_panel("f");
  assert.strictEqual(res2.ok, true);
  assert.strictEqual(res2.closed, true);
  assert.strictEqual(res2.reason, "close_button");
  assert.deepStrictEqual(h.get_stack(), []);
  h.open_panel("f");
  h.register_panel(defFloating("g"));
  h.open_panel("g");
  assert.deepStrictEqual(h.toggle_panel("f"), { ok: true, panel_id: "f", already_active: false, active_panel_id: "f" });
  h.register_panel(defModal("m"));
  h.open_panel("m");
  assert.strictEqual(h.toggle_panel("f").reason, "panel_blocked");
  const resm = h.toggle_panel("m");
  assert.strictEqual(resm.ok, true);
  assert.strictEqual(resm.closed, true);
  assert.strictEqual(resm.reason, "close_button");
  assert.strictEqual(h.get_active_panel(), "f");
});

ok("17 closable false", () => {
  const h = makeHost(defModal("locked", { closable: false, backdrop_close: false, escape_close: false }));
  h.open_panel("locked");
  assert.strictEqual(h.request_close("locked", "close_button").reason, "not_closable");
  assert.strictEqual(h.request_close("locked", "backdrop").reason, "not_closable");
  assert.strictEqual(h.request_close("locked", "escape").reason, "not_closable");
  assert.strictEqual(h.close_panel("locked", "program").ok, true);
  h.open_panel("locked");
  assert.strictEqual(h.close_panel("locked", "action").ok, true);
});

ok("18 backdrop and escape disabled", () => {
  const h = makeHost(defModal("a", { backdrop_close: false, escape_close: false }));
  h.open_panel("a");
  assert.strictEqual(h.request_close("a", "backdrop").reason, "backdrop_close_disabled");
  assert.strictEqual(h.request_close("a", "escape").reason, "escape_close_disabled");
  assert.strictEqual(h.request_close("a", "close_button").ok, true);
  assert.strictEqual(h.get_active_panel(), null);
});

ok("19 close reason and nonactive ui", () => {
  const h = makeHost(defFloating("a"), defFloating("b"));
  h.open_panel("a");
  h.open_panel("b");
  assert.strictEqual(h.request_close("b", "bogus").reason, "invalid_close_reason");
  assert.strictEqual(h.close_panel("b", "close_button").reason, "invalid_close_reason");
  assert.strictEqual(h.request_close("a", "backdrop").reason, "panel_blocked");
  assert.strictEqual(h.request_close("a", "escape").reason, "panel_blocked");
  assert.strictEqual(h.request_close("a", "close_button").ok, true);
  assert.strictEqual(h.get_active_panel(), "b");
  assert.strictEqual(h.request_close("missing", "close_button").reason, "unknown_panel");
  assert.strictEqual(h.request_close("a", "close_button").reason, "panel_not_open");
  assert.strictEqual(h.close_panel("missing", "program").reason, "unknown_panel");
  assert.strictEqual(h.close_panel("a", "program").reason, "panel_not_open");
});

ok("20 program close blocked", () => {
  const h = makeHost(defModal("m1"), defModal("m2"));
  h.open_panel("m1");
  h.open_panel("m2");
  h.drain_events();
  assert.strictEqual(h.close_panel("m1", "program").ok, true);
  assert.strictEqual(h.get_active_panel(), "m2");
  assert.deepStrictEqual(h.get_stack(), ["m2"]);
  const events = h.drain_events();
  assert.deepStrictEqual(types(events), ["panel_closed"]);
  assert.strictEqual(events[0].payload.was_active, false);
});

ok("21 set content changed and same", () => {
  const h = makeHost(defModal("a"));
  h.open_panel("a");
  h.drain_events();
  const rev = h.get_revision();
  const res = h.set_content("a", { type: "custom", renderer: "demo", data: { a: 1, b: 2 } });
  assert.deepStrictEqual(res, { ok: true, panel_id: "a", changed: true });
  assert.strictEqual(h.get_revision(), rev + 1);
  const events = h.drain_events();
  assert.deepStrictEqual(types(events), ["panel_content_changed"]);
  assert.deepStrictEqual(events[0].payload.content, { type: "custom", renderer: "demo", view: null, data: { a: 1, b: 2 }, meta: {} });
  const res2 = h.set_content("a", { data: { b: 2, a: 1 }, renderer: "demo", type: "custom" });
  assert.deepStrictEqual(res2, { ok: true, panel_id: "a", changed: false });
  assert.strictEqual(h.get_revision(), rev + 1);
  assert.deepStrictEqual(h.drain_events(), []);
  const view = h.get_view_model();
  view.stack[0].content.data.a = 99;
  assert.strictEqual(h.get_view_model().stack[0].content.data.a, 1);
});

ok("22 set content blocked and failures", () => {
  const h = makeHost(defFloating("low"), defModal("top"));
  assert.strictEqual(h.set_content("low", { type: "custom" }).reason, "panel_not_open");
  assert.strictEqual(h.set_content("missing", { type: "custom" }).reason, "unknown_panel");
  assert.strictEqual(h.set_content(123, { type: "custom" }).reason, "invalid_argument");
  h.open_panel("low");
  assert.strictEqual(h.set_content("low", { type: "bad" }).reason, "invalid_content");
  h.open_panel("top");
  assert.strictEqual(h.set_content("low", { type: "custom", data: { bg: true } }).changed, true);
  assert.strictEqual(h.set_content("low", { type: "custom", data: { bg: true } }).changed, false);
});

ok("23 request action success", () => {
  const h = makeHost(defModal("a", { actions: [{ id: "ok", label: "确定", kind: "danger", payload: { n: [1, 2] } }] }));
  h.open_panel("a");
  h.drain_events();
  const rev = h.get_revision();
  const viewBefore = h.get_view_model();
  const res = h.request_action("a", "ok");
  assert.deepStrictEqual(res, { ok: true, panel_id: "a", action_id: "ok", action_kind: "danger", label: "确定", payload: { n: [1, 2] } });
  assert.strictEqual(h.get_revision(), rev);
  assert.deepStrictEqual(h.get_stack(), ["a"]);
  assert.deepStrictEqual(h.get_view_model(), viewBefore);
  const events = h.drain_events();
  assert.strictEqual(events.length, 1);
  assert.strictEqual(events[0].type, "panel_action_requested");
  assert.deepStrictEqual(events[0].payload, { panel_id: "a", action_id: "ok", action_kind: "danger", label: "确定", payload: { n: [1, 2] } });
  res.payload.n.push(3);
  assert.deepStrictEqual(h.get_panel_def("a").actions[0].payload.n, [1, 2]);
});

ok("24 request action failures", () => {
  const h = makeHost(
    defModal("a", { actions: [{ id: "dis", label: "禁用", disabled: true }, { id: "hid", label: "隐藏", visible: false }] }),
    defFloating("low", { actions: [{ id: "x", label: "X" }] })
  );
  assert.strictEqual(h.request_action("a", "x").reason, "panel_not_open");
  h.open_panel("a");
  assert.strictEqual(h.request_action("a", "nope").reason, "unknown_action");
  assert.strictEqual(h.request_action("a", "dis").reason, "action_disabled");
  assert.strictEqual(h.request_action("a", "hid").reason, "action_disabled");
  assert.strictEqual(h.request_action("missing", "x").reason, "unknown_panel");
  assert.strictEqual(h.request_action(1, "x").reason, "invalid_argument");
  assert.strictEqual(h.request_action("a", 5).reason, "invalid_argument");
  h.close_panel("a", "program");
  h.open_panel("low");
  h.open_panel("a");
  assert.strictEqual(h.request_action("low", "nope").reason, "panel_blocked");
});

ok("25 view model summary and isolation", () => {
  const h = makeHost(defModal("m1"), defModal("m2"), defFloating("f"), defDrawer("d"));
  h.open_panel("f");
  h.open_panel("m1");
  const view = h.get_view_model();
  assert.deepStrictEqual(view.summary, { registered_count: 4, open_count: 2, modal_open_count: 1, blocked_count: 1, stack_depth: 2 });
  assert.strictEqual(view.input_blocked, true);
  assert.deepStrictEqual(view.stack.map((x) => x.panel_id), ["f", "m1"]);
  const stats = h.get_stats();
  Object.keys(view.summary).forEach((k) => assert.strictEqual(stats[k], view.summary[k]));
  assert.strictEqual(stats.active_panel_id, "m1");
  assert.strictEqual(stats.revision, h.get_revision());
  view.stack.length = 0;
  view.summary.open_count = 99;
  assert.strictEqual(h.get_view_model().stack.length, 2);
  assert.strictEqual(h.get_view_model().summary.open_count, 2);
});

ok("26 subscribe drain and errors", () => {
  const h = makeHost(defModal("a"));
  assert.strictEqual(h.subscribe("nope").reason, "invalid_argument");
  const seen = [];
  const sub1 = h.subscribe((ev) => seen.push(ev));
  assert.strictEqual(sub1.ok, true);
  assert.strictEqual(typeof sub1.unsubscribe, "function");
  const sub2 = h.subscribe(() => { throw new Error("boom"); });
  const seen2 = [];
  const sub3 = h.subscribe((ev) => seen2.push(ev));
  h.open_panel("a");
  assert.strictEqual(seen.length, 2);
  assert.strictEqual(seen2.length, 2);
  assert.deepStrictEqual(seen.map((e) => e.type), ["panel_opened", "panel_focused"]);
  seen[0].payload.stack.push("hacked");
  assert.deepStrictEqual(seen2[0].payload.stack, ["a"]);
  const events = h.drain_events();
  assert.strictEqual(events.length, 2);
  assert.deepStrictEqual(events.map((e) => e.seq), [2, 3]);
  assert.deepStrictEqual(h.drain_events(), []);
  assert.strictEqual(h.get_event_count(), 3);
  sub1.unsubscribe();
  sub1.unsubscribe();
  sub2.unsubscribe();
  h.close_panel("a", "program");
  assert.strictEqual(seen.length, 2);
  assert.strictEqual(seen2.length, 3);
  const events2 = h.drain_events();
  assert.strictEqual(events2[0].seq, 4);
  sub3.unsubscribe();
});

ok("27 gm014 gm015 chain", () => {
  const reg = GM014.createSettingsRegistry();
  reg.register_settings(GM014.DEMO_DEFS);
  const form = GM015.createFormRenderer();
  assert.strictEqual(form.load_schema(reg.get_view_state()).ok, true);
  const host = GM.createPanelHost();
  host.register_panel({
    id: "settings", kind: "modal", title: "设置", modal: true,
    content: { type: "form", renderer: "form.renderer", view: form.get_view_model() },
    actions: [
      { id: "apply", label: "应用修改", kind: "primary" },
      { id: "cancel", label: "取消", kind: "secondary" },
      { id: "reset", label: "恢复默认", kind: "ghost" }
    ]
  });
  host.open_panel("settings");
  assert.strictEqual(form.set_draft_value("fxTier", "high").ok, true);
  const snap = host.set_content("settings", { type: "form", renderer: "form.renderer", view: form.get_view_model() });
  assert.strictEqual(snap.changed, true);
  host.drain_events();
  let applied = false;
  const unsub = host.subscribe((ev) => {
    if (ev.type === "panel_action_requested" && ev.payload.action_id === "apply") {
      const req = form.request_apply();
      if (req.ok && req.has_changes) {
        reg.set_values(req.patch);
        form.accept_applied();
        host.close_panel("settings", "action");
        applied = true;
      }
    }
  }).unsubscribe;
  const res = host.request_action("settings", "apply");
  assert.strictEqual(res.ok, true);
  assert.strictEqual(applied, true);
  assert.strictEqual(reg.get_value("fxTier"), "high");
  assert.strictEqual(form.is_dirty(), false);
  assert.deepStrictEqual(host.get_stack(), []);
  const events = host.drain_events();
  assert.deepStrictEqual(types(events), ["panel_action_requested", "panel_closed"]);
  unsub();
});

ok("28 cancel and reset chain", () => {
  const reg = GM014.createSettingsRegistry();
  reg.register_settings(GM014.DEMO_DEFS);
  const form = GM015.createFormRenderer();
  form.load_schema(reg.get_view_state());
  const host = GM.createPanelHost();
  host.register_panel({
    id: "settings", kind: "modal", title: "设置",
    content: { type: "form", renderer: "form.renderer", view: form.get_view_model() },
    actions: [
      { id: "apply", label: "应用修改", kind: "primary" },
      { id: "cancel", label: "取消", kind: "secondary" },
      { id: "reset", label: "恢复默认", kind: "ghost" }
    ]
  });
  const resetLog = [];
  const unsub = host.subscribe((ev) => {
    if (ev.type !== "panel_action_requested") return;
    const action = ev.payload.action_id;
    if (action === "cancel") {
      form.revert_all();
      host.close_panel("settings", "action");
    } else if (action === "reset") {
      const req = form.request_reset("all");
      resetLog.push(req);
      reg.reset_all();
      form.load_schema(reg.get_view_state());
      host.set_content("settings", { type: "form", renderer: "form.renderer", view: form.get_view_model() });
    }
  }).unsubscribe;
  host.open_panel("settings");
  form.set_draft_value("fxTier", "low");
  host.request_action("settings", "reset");
  assert.strictEqual(resetLog.length, 1);
  assert.strictEqual(resetLog[0].ok, true);
  assert.strictEqual(reg.get_value("fxTier"), "medium");
  assert.strictEqual(form.is_dirty(), false);
  assert.deepStrictEqual(host.get_stack(), ["settings"]);
  assert.strictEqual(host.get_view_model().stack[0].content.view.dirty, false);
  form.set_draft_value("fxTier", "high");
  host.request_action("settings", "cancel");
  assert.strictEqual(form.get_draft_value("fxTier"), "medium");
  assert.strictEqual(form.get_view_model().dirty, false);
  assert.deepStrictEqual(host.get_stack(), []);
  unsub();
});

ok("29 confirm dialog chain", () => {
  const h = makeHost(defModal("confirm", {
    title: "确认",
    content: { type: "custom", renderer: "confirm.text", data: { text: "退出？" } },
    actions: [
      { id: "confirm", label: "确定退出", kind: "danger" },
      { id: "cancel", label: "取消", kind: "secondary" },
      { id: "off", label: "停用", disabled: true }
    ]
  }));
  h.open_panel("confirm");
  h.request_action("confirm", "confirm");
  assert.deepStrictEqual(h.get_stack(), ["confirm"]);
  h.drain_events();
  const handled = [];
  const unsub = h.subscribe((ev) => {
    if (ev.type === "panel_action_requested" && ev.payload.action_id === "confirm") {
      handled.push(ev.payload);
      h.close_panel("confirm", "action");
    }
  }).unsubscribe;
  const res = h.request_action("confirm", "confirm");
  assert.strictEqual(res.ok, true);
  assert.strictEqual(handled.length, 1);
  assert.strictEqual(handled[0].action_kind, "danger");
  assert.deepStrictEqual(h.get_stack(), []);
  h.open_panel("confirm");
  assert.strictEqual(h.request_action("confirm", "off").reason, "action_disabled");
  unsub();
});

ok("30 reserved interfaces", () => {
  const h = makeHost();
  ["open_panel_instance", "dock_panel", "set_panel_animation", "set_theme_tokens", "set_focus_trap",
    "load_content_async", "export_ui_state", "import_ui_state"].forEach((name) => {
    const res = h[name]();
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.supported, false);
    assert.strictEqual(res.status, "reserved");
    assert.strictEqual(res.reason, "reserved_feature");
    assert.strictEqual(res.feature, name);
    assert.strictEqual(res.policy, "P1");
  });
  ["arrange_windows", "set_window_drag_resize", "set_nested_container"].forEach((name) => {
    const res = h[name]();
    assert.strictEqual(res.policy, "P2");
  });
});

ok("31 open override and options validation", () => {
  const h = makeHost(defModal("a", { content: { type: "custom", data: { v: "def" } } }));
  assert.strictEqual(h.open_panel("a", "x").reason, "invalid_argument");
  assert.strictEqual(h.open_panel("a", { bad: 1 }).reason, "invalid_argument");
  assert.strictEqual(h.open_panel("a", { content: { type: "bad" } }).reason, "invalid_content");
  assert.strictEqual(h.open_panel("missing", { content: { type: "bad" } }).reason, "invalid_content");
  assert.strictEqual(h.open_panel("missing").reason, "unknown_panel");
  h.open_panel("a", { content: { type: "custom", data: { v: "override" } } });
  assert.deepStrictEqual(h.get_view_model().stack[0].content.data, { v: "override" });
  assert.deepStrictEqual(h.get_panel_def("a").content.data, { v: "def" });
  h.close_panel("a", "program");
  h.open_panel("a");
  assert.deepStrictEqual(h.get_view_model().stack[0].content.data, { v: "def" });
});

ok("32 validation order", () => {
  const h = makeHost(defModal("a", { content: { type: "custom", data: { v: 1 } } }));
  assert.strictEqual(h.register_panel({ id: "", kind: "bad" }).reason, "invalid_panel_id");
  assert.strictEqual(h.register_panel({ id: "x", kind: "bad", nope: 1 }).reason, "unsupported_panel_kind");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "bad" } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("b", { actions: [{ id: "x", label: "X" }, { id: "x", label: "Y" }, { id: "", label: "Z" }] })).reason, "invalid_action_def");
  assert.strictEqual(h.request_action("", "x").reason, "invalid_argument");
  assert.strictEqual(h.request_close(null, "bad").reason, "invalid_close_reason");
  assert.strictEqual(h.close_panel(null, "bad").reason, "invalid_close_reason");
  assert.strictEqual(h.request_close(123, "bad").reason, "invalid_argument");
});

ok("33 json cycle and functions", () => {
  const h = makeHost();
  const cyc = {};
  cyc.self = cyc;
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", data: cyc } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { meta: cyc })).reason, "invalid_panel_def");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", data: () => 1 } })).reason, "invalid_content");
  assert.strictEqual(h.register_panel(defModal("a", { content: { type: "custom", data: undefined } })).reason, "invalid_content");
});

ok("34 close program default and event seq", () => {
  const h = makeHost(defModal("a"));
  h.open_panel("a");
  const events = h.drain_events();
  assert.deepStrictEqual(events.map((e) => e.seq), [2, 3]);
  h.close_panel();
  const events2 = h.drain_events();
  assert.deepStrictEqual(events2.map((e) => e.seq), [4]);
  assert.strictEqual(events2[0].payload.reason, "program");
  assert.strictEqual(h.get_event_count(), 4);
  assert.deepStrictEqual(h.drain_events(), []);
});

ok("35 camelCase aliases", () => {
  const h = GM.createPanelHost();
  assert.deepStrictEqual(h.registerPanel(defModal("a")), { ok: true, panel_id: "a" });
  assert.strictEqual(h.getPanelDef("a").id, "a");
  assert.strictEqual(h.listPanelDefs().length, 1);
  assert.strictEqual(h.openPanel("a").ok, true);
  assert.strictEqual(h.getViewModel().active_panel_id, "a");
  assert.strictEqual(h.getActivePanel(), "a");
  assert.strictEqual(h.getStack().length, 1);
  assert.strictEqual(h.setContent("a", { type: "custom" }).changed, true);
  assert.strictEqual(h.getStats().registered_count, 1);
  assert.strictEqual(h.isInputBlocked(), true);
  assert.strictEqual(h.drainEvents().length > 0, true);
  assert.strictEqual(h.getEventCount() > 0, true);
  assert.strictEqual(h.closePanel("a").ok, true);
  assert.strictEqual(h.openPanelInstance("a").reason, "reserved_feature");
});

ok("demo_run sanity", () => {
  const demo = GM.demo_run();
  assert.strictEqual(demo.module_id, "generic:panel-host");
  assert.strictEqual(demo.version, "0.1.0");
  assert.strictEqual(demo.steps.open_settings.ok, true);
  assert.strictEqual(demo.steps.focus_blocked.reason, "panel_blocked");
  assert.strictEqual(demo.steps.open_nonmodal_blocked.reason, "modal_blocking");
  assert.strictEqual(demo.steps.close_saves_backdrop.ok, true);
  assert.strictEqual(demo.steps.action_disabled.reason, "action_disabled");
  assert.strictEqual(demo.steps.reserved_dock.reason, "reserved_feature");
  assert.strictEqual(demo.final_revision, 22);
  assert.deepStrictEqual(demo.final_stats, {
    registered_count: 6, open_count: 0, modal_open_count: 0, blocked_count: 0,
    stack_depth: 0, active_panel_id: null, revision: 22
  });
  assert.strictEqual(demo.events.length, 34);
});

console.log("GM016 Node core tests passed:", passed);