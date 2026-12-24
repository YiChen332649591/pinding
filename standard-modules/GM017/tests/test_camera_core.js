#!/usr/bin/env node
/* GM017 摄像机核心 · Node 验收测试（与 test_camera_core.py 同口径）。
 * 运行：node tests/test_camera_core.js
 * 双核对拍：node tests/test_camera_core.js --parity
 */
"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const C = require(path.join(__dirname, "..", "standard", "web", "gm017_camera_core.js"));

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("  ok  " + name);
  } catch (err) {
    failed += 1;
    failures.push({ name, err });
    console.log("FAIL  " + name + " :: " + err.message);
  }
}
function near(a, b, tol) {
  assert.ok(Math.abs(a - b) <= (tol === undefined ? 1e-9 : tol), a + " != " + b);
}
function rectNear(rect, expected, tol) {
  ["x", "y", "width", "height"].forEach(function (k) { near(rect[k], expected[k], tol); });
}
function failNoSideEffect(cam, fn, code) {
  const beforeView = JSON.stringify(cam.get_view());
  const beforeSummary = JSON.stringify(cam.get_summary());
  const beforeEvents = JSON.stringify(cam._events);
  const res = fn();
  assert.equal(res.ok, false, JSON.stringify(res));
  assert.equal(res.error, code, JSON.stringify(res));
  assert.equal(JSON.stringify(cam.get_view()), beforeView);
  assert.equal(JSON.stringify(cam.get_summary()), beforeSummary);
  assert.equal(JSON.stringify(cam._events), beforeEvents);
}
function throwsCode(fn, code) {
  let caught = null;
  try { fn(); } catch (e) { caught = e; }
  assert.ok(caught, "expected throw " + code);
  assert.equal(caught.code, code);
  assert.equal(caught.name, "CameraError");
}

// AC-01
test("01 default construction and projection", function () {
  const cam = C.createCamera();
  const view = cam.get_view();
  assert.deepEqual(view.viewport, { width: 1280, height: 720 });
  assert.deepEqual(view.base, { x: 0, y: 0 });
  assert.deepEqual(view.effective, { x: 0, y: 0 });
  assert.equal(view.zoom, 1);
  assert.equal(view.mode, "fixed");
  assert.equal(view.bounds, null);
  assert.equal(view.target_id, null);
  assert.deepEqual(view.bounds_hit, { x: false, y: false });
  assert.equal(view.snap, "none");
  assert.deepEqual(view.effects, []);
  assert.equal(view.revision, 0);
  rectNear(view.visible_rect, { x: -640, y: -360, width: 1280, height: 720 });
  const p = cam.world_to_screen({ x: 0, y: 0 });
  assert.equal(p.ok, true);
  near(p.x, 640); near(p.y, 360);
  const w = cam.screen_to_world({ x: p.x, y: p.y });
  near(w.x, 0); near(w.y, 0);
  assert.deepEqual(cam.drain_events(), []);
  const s = cam.get_summary();
  assert.equal(s.tick_count, 0);
  assert.equal(s.cull_count, 0);
  assert.equal(s.pending_event_count, 0);
  assert.equal(s.effect_count, 0);
  assert.equal(s.has_bounds, false);
  assert.equal(C.create_camera, C.createCamera);
});

test("02 create config validation throws invalid_config", function () {
  const bad = [
    null, [], "x", { unknown: 1 }, { viewport: null },
    { viewport: { width: 0, height: 100 } },
    { viewport: { width: 100, height: -1 } },
    { viewport: { width: 100, height: 100, extra: 1 } },
    { position: { x: NaN, y: 0 } },
    { zoom: 0 }, { zoom: 10 }, { zoom: 0.1, zoom_min: 0.25 }, { zoom_min: 3, zoom_max: 2 },
    { zoom_smoothing: -1 }, { mode: "zoom" }, { mode: null }, { follow: null },
    { follow: { unknown: 1 } }, { follow: { smoothing: -1 } },
    { follow: { deadzone: { width: -1 } } }, { follow: { offset: { x: "a" } } },
    { follow: { teleport_distance: -1 } },
    { bounds: { x: 0, y: 0, width: -1, height: 10 } },
    { bounds: { x: 0, y: 0, width: 10 } },
    { bounds: { x: 0, y: 0, width: 10, height: 10, z: 0 } },
    { bounds_behavior: "push" }, { snap: "integer" }, { snap: "maybe" },
    { cull_margin: -1 }, { cull_margin: null }
  ];
  bad.forEach(function (raw) {
    throwsCode(function () { C.createCamera(raw); }, "invalid_config");
  });
  // 省略 config 合法；显式 undefined 视为省略
  assert.equal(C.createCamera().get_view().mode, "fixed");
  assert.equal(C.createCamera(undefined).get_view().mode, "fixed");
});

test("03 partial nested defaults and initial no events", function () {
  const cam = C.createCamera({ viewport: { width: 800 }, position: { x: 10 }, follow: { smoothing: 4 }, bounds: null });
  const view = cam.get_view();
  assert.deepEqual(view.viewport, { width: 800, height: 720 });
  assert.deepEqual(view.base, { x: 10, y: 0 });
  assert.equal(view.mode, "fixed");
  assert.equal(view.bounds, null);
  assert.deepEqual(cam.drain_events(), []);
  assert.equal(view.revision, 0);
});

// AC-02
test("04 set_viewport and projection roundtrip matrix", function () {
  const cam = C.createCamera();
  const r = cam.set_viewport({ width: 800, height: 600 });
  assert.equal(r.ok, true); assert.equal(r.changed, true);
  assert.deepEqual(cam.get_view().visible_rect, { x: -400, y: -300, width: 800, height: 600 });
  let ev = cam.drain_events();
  assert.equal(ev[ev.length - 1].type, "camera_viewport_changed");
  assert.deepEqual(ev[ev.length - 1].payload, { width: 800, height: 600 });
  const rev = cam.get_view().revision;
  assert.equal(cam.set_viewport({ width: 800, height: 600 }).changed, false);
  assert.equal(cam.get_view().revision, rev);
  assert.deepEqual(cam.drain_events(), []);
  cam.set_position(123.5, -77.25);
  [0.25, 0.5, 1, 2.7, 4].forEach(function (zoom) {
    cam.set_zoom(zoom);
    [{ width: 800, height: 600 }, { width: 1280, height: 720 }, { width: 375, height: 667 }].forEach(function (vp) {
      cam.set_viewport(vp);
      [{ x: 0, y: 0 }, { x: 321.25, y: -88.5 }, { x: -999, y: 1500 }].forEach(function (p) {
        const s = cam.world_to_screen(p);
        const w = cam.screen_to_world({ x: s.x, y: s.y });
        near(w.x, p.x, 1e-7); near(w.y, p.y, 1e-7);
      });
      const view = cam.get_view();
      near(view.visible_rect.width, vp.width / zoom, 1e-7);
      near(view.visible_rect.height, vp.height / zoom, 1e-7);
      near(view.render.scale, zoom);
      near(view.render.offset_x, vp.width / 2 - view.effective.x * zoom);
      near(view.render.offset_y, vp.height / 2 - view.effective.y * zoom);
    });
  });
});

test("05 set_viewport invalid zero side effects", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 } });
  failNoSideEffect(cam, function () { return cam.set_viewport(null); }, "invalid_argument");
  failNoSideEffect(cam, function () { return cam.set_viewport({ width: 800 }); }, "invalid_viewport");
  failNoSideEffect(cam, function () { return cam.set_viewport({ width: 0, height: 600 }); }, "invalid_viewport");
  failNoSideEffect(cam, function () { return cam.set_viewport({ width: 800, height: 600, dpr: 2 }); }, "invalid_viewport");
});

test("06 bounds clamp zoom aware and small bounds center", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, bounds: { x: 0, y: 0, width: 2000, height: 1000 } });
  cam.set_position(0, 0);
  assert.deepEqual(cam.get_view().base, { x: 400, y: 300 });
  cam.set_position(5000, 5000);
  assert.deepEqual(cam.get_view().base, { x: 1600, y: 700 });
  let ev = cam.drain_events();
  assert.equal(ev[ev.length - 1].type, "camera_bounds_hit");
  assert.deepEqual(ev[ev.length - 1].payload.axes, ["x", "y"]);
  cam.set_zoom(2);
  assert.deepEqual(cam.get_view().base, { x: 1600, y: 700 });
  cam.set_position(1900, 900);
  assert.deepEqual(cam.get_view().base, { x: 1800, y: 850 });
  const cam2 = C.createCamera({ viewport: { width: 800, height: 600 }, bounds: { x: 10, y: 20, width: 100, height: 50 } });
  assert.deepEqual(cam2.get_view().base, { x: 0, y: 0 });
  cam2.tick(0.1);
  assert.deepEqual(cam2.get_view().base, { x: 60, y: 45 });
  cam2.set_position(999, 999);
  assert.deepEqual(cam2.get_view().base, { x: 60, y: 45 });
});

test("07 bounds none behavior and switch clamp", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, bounds_behavior: "none", bounds: { x: 0, y: 0, width: 1000, height: 800 } });
  assert.deepEqual(cam.get_view().base, { x: 0, y: 0 });
  cam.set_position(-500, -500);
  assert.deepEqual(cam.get_view().base, { x: -500, y: -500 });
  assert.equal(cam.set_bounds_behavior("clamp").changed, true);
  assert.deepEqual(cam.get_view().base, { x: 400, y: 300 });
  let ev = cam.drain_events();
  assert.deepEqual(ev.map(function (e) { return e.type; }), ["camera_bounds_hit"]);
  assert.deepEqual(ev[0].payload.axes, ["x", "y"]);
  cam.set_bounds_behavior("none");
  assert.deepEqual(cam.get_view().base, { x: 400, y: 300 });
  assert.deepEqual(cam.drain_events(), []);
  failNoSideEffect(cam, function () { return cam.set_bounds_behavior("bounce"); }, "invalid_config");
  failNoSideEffect(cam, function () { return cam.set_bounds_behavior(null); }, "invalid_argument");
});

test("08 set_bounds event and net unchanged no hit", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, position: { x: 500, y: 500 } });
  assert.equal(cam.set_bounds({ x: 0, y: 0, width: 1000, height: 1000 }).changed, true);
  let ev = cam.drain_events();
  assert.deepEqual(ev.map(function (e) { return e.type; }), ["camera_bounds_changed"]);
  assert.deepEqual(cam.get_view().bounds_hit, { x: false, y: false });
  cam.set_position(900, 500);
  const rev = cam.get_view().revision;
  assert.equal(cam.get_view().base.x, 600);
  assert.deepEqual(cam.get_view().bounds_hit, { x: true, y: false });
  ev = cam.drain_events();
  assert.equal(ev[ev.length - 1].type, "camera_bounds_hit");
  assert.deepEqual(ev[ev.length - 1].payload.axes, ["x"]);
  const beforeEvents = JSON.stringify(cam._events);
  const r2 = cam.set_position(2000, 500);
  assert.equal(r2.changed, false);
  assert.equal(cam.get_view().revision, rev);
  assert.equal(cam.get_view().base.x, 600);
  assert.equal(JSON.stringify(cam._events), beforeEvents);
  assert.equal(cam.set_bounds(null).changed, true);
  assert.equal(cam.get_view().bounds, null);
  assert.equal(cam.get_summary().has_bounds, false);
  ev = cam.drain_events();
  assert.equal(ev[ev.length - 1].type, "camera_bounds_changed");
  assert.equal(ev[ev.length - 1].payload.bounds, null);
});

test("09 manual position and pan world/screen + camelCase aliases", function () {
  const cam = C.createCamera({ mode: "manual", viewport: { width: 800, height: 600 } });
  assert.equal(cam.setPosition(100, 50).changed, true);
  assert.deepEqual(cam.getView().base, { x: 100, y: 50 });
  assert.equal(cam.getView().mode, "manual");
  assert.equal(cam.worldToScreen({ x: 100, y: 50 }).x, 400);
  cam.setZoom(2);
  cam.drainEvents();
  cam.panBy(100, -50, { space: "screen" });
  assert.deepEqual(cam.getView().base, { x: 150, y: 25 });
  cam.panBy(10, 20);
  assert.deepEqual(cam.getView().base, { x: 160, y: 45 });
  const rev = cam.getView().revision;
  assert.equal(cam.panBy(0, 0).changed, false);
  assert.equal(cam.getView().revision, rev);
  assert.deepEqual(cam.drainEvents(), []);
  failNoSideEffect(cam, function () { return cam.set_position(Infinity, 0); }, "invalid_position");
  failNoSideEffect(cam, function () { return cam.pan_by("a", 0); }, "invalid_position");
  failNoSideEffect(cam, function () { return cam.pan_by(1, 1, { space: "local" }); }, "invalid_argument");
  failNoSideEffect(cam, function () { return cam.pan_by(1, 1, { foo: 1 }); }, "invalid_argument");
});

// AC-04 / AC-05
test("10 follow smoothing formula and deadzone", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, position: { x: 0, y: 0 }, mode: "follow", follow: { smoothing: 8, deadzone: { width: 0, height: 0 }, offset: { x: 0, y: 0 } } });
  cam.set_target({ target_id: "p", x: 100, y: 40 });
  cam.drain_events();
  const res = cam.tick(0.1);
  const alpha = 1 - Math.exp(-8 * 0.1);
  near(res.base.x, 100 * alpha);
  near(res.base.y, 40 * alpha);
  assert.equal(cam.get_view().revision, 2);
  const cam2 = C.createCamera({ viewport: { width: 800, height: 600 }, mode: "follow", follow: { smoothing: 8, deadzone: { width: 100, height: 60 }, offset: { x: 0, y: 0 } } });
  cam2.set_target({ target_id: "p", x: 20, y: 10 });
  cam2.drain_events();
  const r = cam2.tick(0.5);
  assert.deepEqual(r.base, { x: 0, y: 0 });
  assert.equal(r.changed, false);
  cam2.set_target({ target_id: "p", x: 80, y: 40 });
  cam2.tick(0.5);
  const alpha2 = 1 - Math.exp(-4);
  near(cam2.get_view().base.x, (80 - 50) * alpha2);
  near(cam2.get_view().base.y, (40 - 30) * alpha2);
});

test("11 follow offsets, dt zero, smoothing zero", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, mode: "follow", follow: { smoothing: 0, deadzone: { width: 100, height: 60 }, offset: { x: 0, y: 0 } } });
  cam.set_target({ target_id: "p", x: 20, y: 10 });
  cam.drain_events();
  const r = cam.tick(0);
  assert.equal(r.changed, false);
  assert.deepEqual(r.base, { x: 0, y: 0 });
  assert.equal(cam.get_summary().tick_count, 1);
  const cam2 = C.createCamera({ mode: "follow", follow: { smoothing: 0, deadzone: { width: 100, height: 100, offset_x: 10, offset_y: -10 }, offset: { x: 15, y: 5 } } });
  cam2.set_target({ target_id: "p", x: 0, y: 0 });
  cam2.tick(0.1);
  assert.deepEqual(cam2.get_view().base, { x: 0, y: 0 });
  cam2.set_target({ target_id: "p", x: 100, y: 0 });
  cam2.tick(0.1);
  assert.deepEqual(cam2.get_view().base, { x: 55, y: 0 });
});

test("12 follow without target and non-follow modes", function () {
  const cam = C.createCamera({ mode: "follow" });
  cam.tick(0.2);
  assert.deepEqual(cam.get_view().base, { x: 0, y: 0 });
  cam.set_target({ target_id: "p", x: 100, y: 100 });
  cam.set_mode("fixed");
  cam.drain_events();
  cam.tick(0.5);
  assert.deepEqual(cam.get_view().base, { x: 0, y: 0 });
  ["manual", "scripted"].forEach(function (mode) {
    cam.set_mode(mode);
    cam.tick(0.5);
    assert.deepEqual(cam.get_view().base, { x: 0, y: 0 });
  });
  cam.set_target(null);
  assert.equal(cam.get_view().target_id, null);
  cam.set_mode("follow");
  cam.tick(0.5);
  assert.deepEqual(cam.get_view().base, { x: 0, y: 0 });
});

test("13 follow teleport snap event and threshold", function () {
  const cam = C.createCamera({ mode: "follow", follow: { smoothing: 8, teleport_distance: 300, deadzone: { width: 0, height: 0 } } });
  cam.set_target({ target_id: "p", x: 100, y: 0 });
  cam.drain_events();
  cam.tick(0.1);
  assert.deepEqual(cam.drain_events(), []);
  const beforeSnap = cam.get_view().base;
  cam.set_target({ target_id: "p", x: 1000, y: 0 });
  const r = cam.tick(0.1);
  assert.deepEqual(r.base, { x: 1000, y: 0 });
  const ev = cam.drain_events();
  assert.equal(ev.length, 1);
  assert.equal(ev[0].type, "camera_snapped");
  assert.deepEqual(ev[0].payload, { target_id: "p", from: beforeSnap, to: { x: 1000, y: 0 } });
  const cam2 = C.createCamera({ mode: "follow", follow: { smoothing: 0, teleport_distance: 100 } });
  cam2.set_target({ target_id: "p", x: 100, y: 0 });
  cam2.drain_events();
  cam2.tick(0.1);
  assert.deepEqual(cam2.drain_events(), []);
  assert.deepEqual(cam2.get_view().base, { x: 100, y: 0 });
});

test("14 set_zoom immediate/range/events", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 } });
  const r = cam.set_zoom(2);
  assert.equal(r.changed, true);
  assert.equal(cam.get_view().zoom, 2);
  assert.equal(cam.get_view().target_zoom, 2);
  rectNear(cam.get_view().visible_rect, { x: -200, y: -150, width: 400, height: 300 });
  let ev = cam.drain_events();
  assert.deepEqual(ev.map(function (e) { return e.type; }), ["camera_zoom_changed"]);
  assert.deepEqual(ev[0].payload, { from: 1, to: 2, reason: "set" });
  const rev = cam.get_view().revision;
  assert.equal(cam.set_zoom(2).changed, false);
  assert.equal(cam.get_view().revision, rev);
  assert.deepEqual(cam.drain_events(), []);
  failNoSideEffect(cam, function () { return cam.set_zoom(0); }, "invalid_zoom");
  failNoSideEffect(cam, function () { return cam.set_zoom(-1); }, "invalid_zoom");
  failNoSideEffect(cam, function () { return cam.set_zoom(10); }, "zoom_out_of_range");
  failNoSideEffect(cam, function () { return cam.set_zoom(1.5, { smooth: "yes" }); }, "invalid_argument");
  failNoSideEffect(cam, function () { return cam.set_zoom(1.5, { foo: 1 }); }, "invalid_argument");
});

test("15 zoom smooth target, tick arrival, zoom_smoothing=0", function () {
  const cam = C.createCamera({ zoom_smoothing: 10 });
  const r = cam.set_zoom(2, { smooth: true });
  assert.equal(r.changed, true);
  assert.equal(cam.get_view().zoom, 1);
  assert.equal(cam.get_view().target_zoom, 2);
  let ev = cam.drain_events();
  assert.equal(ev[ev.length - 1].type, "camera_zoom_changed");
  assert.equal(ev[ev.length - 1].payload.reason, "target");
  cam.tick(0.05);
  const alpha = 1 - Math.exp(-0.5);
  near(cam.get_view().zoom, 1 + alpha);
  assert.deepEqual(cam.drain_events(), []);
  for (let i = 0; i < 100 && cam.get_view().zoom !== 2; i++) cam.tick(0.5);
  assert.equal(cam.get_view().zoom, 2);
  ev = cam.drain_events();
  assert.equal(ev.filter(function (e) { return e.type === "camera_zoom_changed"; }).length, 1);
  assert.equal(ev[ev.length - 1].payload.to, 2);
  assert.equal(ev[ev.length - 1].payload.reason, "smoothing");
  const cam2 = C.createCamera({ zoom_smoothing: 0 });
  cam2.set_zoom(3, { smooth: true });
  cam2.drain_events();
  cam2.tick(0.001);
  assert.equal(cam2.get_view().zoom, 3);
  ev = cam2.drain_events();
  assert.equal(ev[ev.length - 1].payload.reason, "smoothing");
});

test("16 zoom limits and zoom_by clamping", function () {
  const cam = C.createCamera();
  failNoSideEffect(cam, function () { return cam.set_zoom_limits(0, 2); }, "invalid_zoom");
  failNoSideEffect(cam, function () { return cam.set_zoom_limits(3, 2); }, "invalid_zoom");
  failNoSideEffect(cam, function () { return cam.set_zoom_limits(2, 4); }, "invalid_zoom");
  assert.equal(cam.set_zoom_limits(0.5, 2).changed, true);
  assert.equal(cam.zoom_by(10).changed, true);
  assert.equal(cam.get_view().zoom, 2);
  assert.equal(cam.zoom_by(-100).changed, true);
  assert.equal(cam.get_view().zoom, 0.5);
  const rev = cam.get_view().revision;
  assert.equal(cam.zoom_by(-1).changed, false);
  assert.equal(cam.get_view().revision, rev);
  cam.set_zoom(1, { smooth: true });
  cam.drain_events();
  const r = cam.zoom_by(0.5, { smooth: true });
  assert.equal(r.target_zoom, 1.5);
  assert.equal(cam.get_view().zoom, 0.5);
});

test("17 zoom triggers bounds clamp event order", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, position: { x: 400, y: 300 }, bounds: { x: 0, y: 0, width: 1000, height: 800 } });
  cam.set_position(600, 500);
  cam.set_zoom(2);
  cam.drain_events();
  cam.set_zoom(0.5);
  assert.deepEqual(cam.get_view().base, { x: 500, y: 400 });
  assert.deepEqual(cam.get_view().bounds_hit, { x: true, y: true });
  let ev = cam.drain_events();
  assert.deepEqual(ev.map(function (e) { return e.type; }), ["camera_zoom_changed", "camera_bounds_hit"]);
  assert.deepEqual(ev[1].payload.axes, ["x", "y"]);
  cam.set_zoom(2);
  cam.drain_events();
  cam.set_position(900, 850);
  assert.deepEqual(cam.get_view().base, { x: 800, y: 650 });
  ev = cam.drain_events();
  assert.deepEqual(ev[ev.length - 1].payload.axes, ["x", "y"]);
});

test("18 mode and target events, same-id update isolation", function () {
  const cam = C.createCamera();
  assert.equal(cam.set_mode("follow").changed, true);
  assert.equal(cam.get_view().mode, "follow");
  let ev = cam.drain_events();
  assert.deepEqual(ev.map(function (e) { return e.type; }), ["camera_mode_changed"]);
  assert.deepEqual(ev[0].payload, { from: "fixed", to: "follow" });
  const rev = cam.get_view().revision;
  assert.equal(cam.set_mode("follow").changed, false);
  assert.equal(cam.get_view().revision, rev);
  failNoSideEffect(cam, function () { return cam.set_mode("bad"); }, "invalid_mode");
  failNoSideEffect(cam, function () { return cam.set_mode(null); }, "invalid_mode");
  const target = { target_id: "hero", x: 10, y: 20, vx: 1, debug: "ignored" };
  const r = cam.set_target(target);
  assert.equal(r.changed_target_id, true);
  assert.equal(cam.get_view().target_id, "hero");
  ev = cam.drain_events();
  assert.equal(ev[ev.length - 1].type, "camera_target_changed");
  assert.deepEqual(ev[ev.length - 1].payload, { from_target_id: null, to_target_id: "hero" });
  const rev2 = cam.get_view().revision;
  const r2 = cam.set_target({ target_id: "hero", x: 99, y: 88 });
  assert.equal(r2.changed_target_id, false);
  assert.equal(cam.get_view().revision, rev2);
  assert.deepEqual(cam.drain_events(), []);
  assert.equal(cam.set_target(null).changed_target_id, true);
  assert.equal(cam.get_view().target_id, null);
  ev = cam.drain_events();
  assert.deepEqual(ev[ev.length - 1].payload, { from_target_id: "hero", to_target_id: null });
  failNoSideEffect(cam, function () { return cam.set_target({ target_id: "", x: 0, y: 0 }); }, "invalid_target");
  failNoSideEffect(cam, function () { return cam.set_target({ target_id: "a", x: "0", y: 0 }); }, "invalid_target");
  failNoSideEffect(cam, function () { return cam.set_target({ target_id: "a", x: 0, y: 0, vx: NaN }); }, "invalid_target");
  failNoSideEffect(cam, function () { return cam.set_target(42); }, "invalid_target");
});

test("19 cull_items order, always_visible, margins, boundary", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, cull_margin: 16 });
  const items = [
    { id: "far", bounds: { x: 5000, y: 5000, width: 10, height: 10 } },
    { id: "inside", bounds: { x: 0, y: 0, width: 10, height: 10 } },
    { id: "left_touch", bounds: { x: -426, y: 0, width: 10, height: 10 } },
    { id: "right_cross", bounds: { x: 415, y: 0, width: 1, height: 1 } },
    { id: "hud", bounds: { x: 9999, y: 9999, width: 0, height: 0 }, always_visible: true },
    { id: "point_touch", bounds: { x: -416, y: -316, width: 0, height: 0 } },
    { id: "item_margin", bounds: { x: -500, y: 0, width: 10, height: 10 }, margin: 80 }
  ];
  const snapshot = JSON.parse(JSON.stringify(items));
  const res = cam.cull_items(items);
  assert.equal(res.ok, true);
  assert.deepEqual(res.visible_ids, ["inside", "left_touch", "right_cross", "hud", "point_touch", "item_margin"]);
  assert.equal(res.visible_count, 6);
  assert.equal(res.culled_count, 1);
  assert.equal(res.total_count, 7);
  assert.equal(res.margin, 16);
  assert.equal(res.revision, cam.get_view().revision);
  assert.deepEqual(items, snapshot);
  const res2 = cam.cull_items(items, { margin: 0 });
  assert.equal(res2.margin, 0);
  assert.ok(res2.visible_ids.indexOf("left_touch") < 0);
  assert.ok(res2.visible_ids.indexOf("point_touch") < 0);
});

test("20 cull_items empty and global margin null uses config", function () {
  const cam = C.createCamera({ cull_margin: 32 });
  let res = cam.cull_items([]);
  assert.equal(res.ok, true);
  assert.deepEqual(res.visible_ids, []);
  assert.deepEqual([res.visible_count, res.culled_count, res.total_count], [0, 0, 0]);
  assert.equal(res.margin, 32);
  assert.equal(cam.get_summary().cull_count, 1);
  assert.equal(cam.cull_items([], { margin: null }).margin, 32);
  assert.equal(cam.cull_items([], { margin: 0 }).margin, 0);
});

test("21 cull_items invalid matrix zero side effects", function () {
  const cam = C.createCamera();
  failNoSideEffect(cam, function () { return cam.cull_items("bad"); }, "invalid_items");
  failNoSideEffect(cam, function () { return cam.cull_items([], { margin: -1 }); }, "invalid_margin");
  failNoSideEffect(cam, function () { return cam.cull_items([], { margin: "x" }); }, "invalid_margin");
  failNoSideEffect(cam, function () { return cam.cull_items([], { foo: 1 }); }, "invalid_margin");
  const bad = [
    [null],
    [{ id: "", bounds: { x: 0, y: 0, width: 1, height: 1 } }],
    [{ id: "a", bounds: null }],
    [{ id: "a", bounds: { x: 0, y: 0, width: -1, height: 1 } }],
    [{ id: "a", bounds: { x: 0, y: 0, width: 1 } }],
    [{ id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 }, always_visible: "yes" }],
    [{ id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 }, margin: -1 }],
    [{ id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 } }, { id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 } }]
  ];
  bad.forEach(function (items) {
    const code = items.length === 2 ? "duplicate_item_id" : "invalid_item";
    failNoSideEffect(cam, function () { return cam.cull_items(items); }, code);
  });
  assert.equal(cam.get_summary().cull_count, 0);
});

test("22 cull validation order duplicate after item validation", function () {
  const cam = C.createCamera();
  const res = cam.cull_items([
    { id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 } },
    { id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 }, margin: -1 }
  ]);
  assert.equal(res.error, "invalid_item");
  assert.equal(res.index, 1);
});

test("23 view and input deep-copy isolation", function () {
  const cfg = { viewport: { width: 800, height: 600 }, bounds: { x: 0, y: 0, width: 1000, height: 800 } };
  const cam = C.createCamera(cfg);
  cfg.viewport.width = 1;
  cfg.bounds.width = 1;
  assert.equal(cam.get_view().viewport.width, 800);
  assert.equal(cam.get_view().bounds.width, 1000);
  const view = cam.get_view();
  view.base.x = 999;
  view.visible_rect.x = 999;
  view.render.center.x = 999;
  view.bounds.x = 999;
  view.bounds_hit.x = true;
  view.effects.push({ bad: true });
  assert.notEqual(cam.get_view().base.x, 999);
  assert.notEqual(cam.get_view().bounds.x, 999);
  assert.deepEqual(cam.get_view().effects, []);
  const b = { x: 0, y: 0, width: 1200, height: 900 };
  cam.set_bounds(b);
  b.width = 1;
  assert.equal(cam.get_view().bounds.width, 1200);
  cam.set_target({ target_id: "p", x: 10, y: 20 });
  const events = cam.drain_events();
  events[0].payload.to_target_id = "HACK";
  events.push({ seq: 99 });
  assert.equal(cam.get_summary().pending_event_count, 0);
  cam.set_target({ target_id: "p2", x: 1, y: 2 });
  assert.equal(cam.drain_events()[0].payload.from_target_id, "p");
  const cullInput = [{ id: "a", bounds: { x: 0, y: 0, width: 10, height: 10 } }];
  const res = cam.cull_items(cullInput);
  cullInput[0].bounds.x = 99999;
  res.visible_ids.push("HACK");
  res.rect.x = 999;
  assert.equal(cullInput[0].bounds.x, 99999);
  assert.notEqual(cam.get_visible_rect().x, 999);
  assert.deepEqual(cam.cull_items([{ id: "a", bounds: { x: 400, y: 300, width: 10, height: 10 } }]).visible_ids, ["a"]);
});

test("24 event envelope, seq, drain, reset", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, position: { x: 500, y: 500 }, mode: "fixed" });
  cam.set_mode("follow");
  cam.set_target({ target_id: "p", x: 50, y: 50 });
  cam.set_viewport({ width: 900, height: 600 });
  cam.set_bounds({ x: 0, y: 0, width: 2000, height: 2000 });
  let ev = cam.drain_events();
  assert.deepEqual(ev.map(function (e) { return e.type; }), ["camera_mode_changed", "camera_target_changed", "camera_viewport_changed", "camera_bounds_changed"]);
  assert.deepEqual(ev.map(function (e) { return e.seq; }), [1, 2, 3, 4]);
  assert.deepEqual(ev.map(function (e) { return e.revision; }), [1, 2, 3, 4]);
  ev.forEach(function (e) { assert.deepEqual(Object.keys(e).sort(), ["payload", "revision", "seq", "type"]); });
  assert.equal(cam.get_summary().pending_event_count, 0);
  assert.equal(cam.get_view().revision, 4);
  cam.set_target(null);
  let ev2 = cam.drain_events();
  assert.equal(ev2[0].seq, 5);
  assert.equal(ev2[0].revision, 5);
  cam.tick(0.1);
  cam.cull_items([]);
  assert.deepEqual(cam.reset(), { ok: true });
  assert.equal(cam.get_view().revision, 0);
  assert.equal(cam.get_summary().tick_count, 0);
  assert.equal(cam.get_summary().cull_count, 0);
  assert.equal(cam.get_summary().pending_event_count, 0);
  cam.set_viewport({ width: 1000, height: 500 });
  const ev3 = cam.drain_events();
  assert.equal(ev3[0].seq, 1);
  assert.equal(ev3[0].revision, 1);
});

test("25 reset restores initial config not current", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, position: { x: 100, y: 50 }, zoom: 2, mode: "manual", bounds: { x: 0, y: 0, width: 1000, height: 800 }, cull_margin: 10 });
  cam.set_mode("follow");
  cam.set_target({ target_id: "p", x: 500, y: 500 });
  cam.set_zoom(1);
  cam.set_position(0, 0);
  cam.set_bounds(null);
  cam.set_bounds_behavior("none");
  cam.set_cull_margin(99);
  cam.set_zoom_limits(0.5, 3);
  cam.set_follow_config({ smoothing: 1 });
  cam.tick(0.1);
  cam.cull_items([]);
  cam.reset();
  const view = cam.get_view();
  assert.deepEqual(view.viewport, { width: 800, height: 600 });
  assert.deepEqual(view.base, { x: 100, y: 50 });
  assert.equal(view.zoom, 2);
  assert.equal(view.target_zoom, 2);
  assert.equal(view.mode, "manual");
  assert.deepEqual(view.bounds, { x: 0, y: 0, width: 1000, height: 800 });
  assert.equal(view.target_id, null);
  assert.deepEqual(view.effects, []);
  assert.deepEqual(view.bounds_hit, { x: false, y: false });
  assert.equal(cam.cull_items([]).margin, 10);
  assert.equal(cam.set_zoom_limits(0.4, 4).changed, true);
});

test("26 failure zero side-effects matrix all codes", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 }, mode: "manual", bounds: { x: 0, y: 0, width: 2000, height: 2000 } });
  cam.tick(0.1);
  cam.drain_events();
  const before = JSON.stringify([cam.get_view(), cam.get_summary(), cam._events]);
  const cases = [
    ["invalid_config", function () { return cam.set_bounds_behavior("bounce"); }],
    ["invalid_argument", function () { return cam.set_viewport("bad"); }],
    ["invalid_viewport", function () { return cam.set_viewport({ width: 0, height: 100 }); }],
    ["invalid_bounds", function () { return cam.set_bounds({ x: 0, y: 0, width: -1, height: 100 }); }],
    ["invalid_mode", function () { return cam.set_mode("nope"); }],
    ["invalid_target", function () { return cam.set_target({ target_id: "", x: 0, y: 0 }); }],
    ["invalid_position", function () { return cam.set_position(NaN, 0); }],
    ["invalid_zoom", function () { return cam.set_zoom(0); }],
    ["zoom_out_of_range", function () { return cam.set_zoom(99); }],
    ["invalid_follow", function () { return cam.set_follow_config({ unknown: 1 }); }],
    ["invalid_dt", function () { return cam.tick(-0.1); }],
    ["invalid_margin", function () { return cam.set_cull_margin(-1); }],
    ["invalid_items", function () { return cam.cull_items({}); }],
    ["invalid_item", function () { return cam.cull_items([{ id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 }, margin: -2 }]); }],
    ["duplicate_item_id", function () { return cam.cull_items([{ id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 } }, { id: "a", bounds: { x: 0, y: 0, width: 1, height: 1 } }]); }],
    ["unsupported_feature", function () { return cam.apply_effect({}); }],
    ["unsupported_feature", function () { return cam.set_snap("integer"); }],
    ["unsupported_feature", function () { return cam.push_override({}); }],
    ["unsupported_feature", function () { return cam.pop_override("x"); }],
    ["unsupported_feature", function () { return cam.list_overrides(); }],
    ["unsupported_feature", function () { return cam.save_view_preset("x"); }],
    ["unsupported_feature", function () { return cam.restore_view_preset("x"); }],
    ["unsupported_feature", function () { return cam.clear_effects(); }],
    ["invalid_argument", function () { return cam.screen_to_world({ x: {}, y: 0 }); }],
    ["invalid_argument", function () { return cam.world_to_screen({ x: Infinity, y: 0 }); }],
    ["invalid_margin", function () { return cam.get_visible_rect({ margin: -1 }); }],
    ["invalid_margin", function () { return cam.get_visible_rect({ margin: null }); }]
  ];
  cases.forEach(function (pair) {
    failNoSideEffect(cam, pair[1], pair[0]);
  });
  assert.equal(JSON.stringify([cam.get_view(), cam.get_summary(), cam._events]), before);
});

test("27 get_visible_rect margins and projection validation", function () {
  const cam = C.createCamera({ viewport: { width: 800, height: 600 } });
  assert.deepEqual(cam.get_visible_rect(), { x: -400, y: -300, width: 800, height: 600 });
  const rect = cam.get_visible_rect({ margin: 10 });
  assert.deepEqual(rect, { x: -410, y: -310, width: 820, height: 620 });
  rect.x = 999;
  assert.equal(cam.get_visible_rect().x, -400);
  const rev = cam.get_view().revision;
  cam.get_visible_rect({ margin: 10 });
  assert.equal(cam.get_view().revision, rev);
  assert.equal(cam.world_to_screen({ x: 10, y: 20, extra: 1 }).ok, true);
  assert.equal(cam.world_to_screen({ x: 10, y: 20 }, { space: "screen" }).ok, true);
  assert.equal(cam.world_to_screen({ x: 10, y: 20 }, { space: "world" }).error, "invalid_argument");
  assert.equal(cam.world_to_screen({ x: 10, y: 20 }, { foo: 1 }).error, "invalid_argument");
  assert.equal(cam.world_to_screen({ x: 10 }).error, "invalid_argument");
  assert.equal(cam.screen_to_world(null).error, "invalid_argument");
});

test("28 tick invalid dt does not increment count", function () {
  const cam = C.createCamera();
  [-1, NaN, Infinity, "0.1", null].forEach(function (bad) {
    assert.equal(cam.tick(bad).error, "invalid_dt");
  });
  assert.equal(cam.get_summary().tick_count, 0);
});

test("29 P1 reserved methods unsupported", function () {
  const cam = C.createCamera();
  [
    function () { return cam.apply_effect({ type: "shake" }); },
    function () { return cam.clear_effects(); },
    function () { return cam.push_override({ id: "o" }); },
    function () { return cam.pop_override("o"); },
    function () { return cam.list_overrides(); },
    function () { return cam.save_view_preset("a"); },
    function () { return cam.restore_view_preset("a"); },
    function () { return cam.set_snap("integer"); }
  ].forEach(function (fn) {
    const r = fn();
    assert.equal(r.ok, false);
    assert.equal(r.error, "unsupported_feature");
  });
  assert.equal(cam.set_snap("none").ok, true);
});

test("30 export metadata and demo_run structural", function () {
  assert.equal(C.MODULE_ID, "generic:camera-2d");
  assert.equal(C.MODULE_CODE, "GM017");
  assert.equal(C.VERSION, "0.1.0");
  assert.deepEqual(C.PROVIDES, ["camera.control", "camera.view", "camera.cull"]);
  assert.equal(C.EVENT_TYPES.length, 7);
  assert.equal(C.FAIL_REASONS.length, 16);
  const demo = C.demoRun();
  assert.equal(demo.module_id, "generic:camera-2d");
  assert.equal(demo.t1.ok && demo.t4.ok, true);
  assert.ok(demo.cull.visible_ids.indexOf("hero") >= 0);
  assert.ok(demo.cull.visible_ids.indexOf("hud") >= 0);
  assert.ok(demo.cull.visible_ids.indexOf("far") < 0);
  assert.ok(demo.view.revision > 0);
  assert.equal(demo.view.revision, demo.summary.revision);
  assert.deepEqual(demo.events, C.demoRun().events);
});

// 双核对拍
function compareTolerance(a, b, pathStr) {
  if (typeof a === "number" && typeof b === "number") {
    assert.ok(Math.abs(a - b) <= 1e-9, pathStr + ": " + a + " != " + b);
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    assert.ok(Array.isArray(a) && Array.isArray(b), pathStr + " array mismatch");
    assert.equal(a.length, b.length, pathStr + " length");
    for (let i = 0; i < a.length; i++) compareTolerance(a[i], b[i], pathStr + "[" + i + "]");
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    assert.deepEqual(ka, kb, pathStr + " keys");
    ka.forEach(function (k) { compareTolerance(a[k], b[k], pathStr + "." + k); });
    return;
  }
  assert.equal(a, b, pathStr);
}

function runParity() {
  console.log("\n=== Python / JS parity ===");
  const py = process.env.GM017_PYTHON || "python";
  const mainPy = path.join(__dirname, "..", "standard", "python", "main.py");
  const out = spawnSync(py, [mainPy, "--demo"], { encoding: "utf8" });
  if (out.error) {
    console.log("SKIP parity: cannot run Python (" + out.error.message + ")");
    return;
  }
  assert.equal(out.status, 0, out.stderr || "python exited " + out.status);
  const pyDemo = JSON.parse(out.stdout.trim());
  const jsDemo = C.demoRun();
  compareTolerance(jsDemo, pyDemo, "demo");
  console.log("  ok  Python / JS demo parity (tolerance 1e-9)");
  passed += 1;
}

const wantParity = process.argv.indexOf("--parity") >= 0;
if (wantParity) {
  try { runParity(); } catch (e) { failed += 1; failures.push({ name: "parity", err: e }); console.log("FAIL  parity :: " + e.message); }
}

console.log("\nRESULT: " + passed + " passed, " + failed + " failed");
if (failed > 0) {
  failures.forEach(function (f) { console.log("\n[" + f.name + "]\n" + (f.err.stack || f.err)); });
  process.exit(1);
}