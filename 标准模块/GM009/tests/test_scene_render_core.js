#!/usr/bin/env node
/* GM009 场景表现（2D 场景渲染通用模板）· JS 核心验收测试（Node，无第三方依赖）。 */
"use strict";

var fs = require("fs");
var path = require("path");
var assert = require("assert");
var gm9 = require("../standard/web/gm009_scene_render_core.js");

var passed = 0;
var failed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log("ok " + String(passed + failed).padStart(2, "0") + " - " + name); }
  catch (err) { failed++; console.log("FAIL - " + name + "\n  " + (err && err.stack ? err.stack : err)); }
}
function sampleView() { return JSON.parse(JSON.stringify(gm9.DEFAULT_DEMO_VIEW)); }
function near(a, b) { assert.ok(Math.abs(a - b) < 1e-9, a + " != " + b); }

test("01 metadata", function () {
  assert.strictEqual(gm9.MODULE_CODE, "GM009");
  assert.strictEqual(gm9.MODULE_ID, "generic:scene-render-2d");
  assert.deepStrictEqual(gm9.PROVIDES, ["scene.render2d"]);
  assert.deepStrictEqual(gm9.REQUIRES, ["scene.view"]);
  assert.strictEqual(gm9.RENDER_SCHEMA, "gameplug.scene_render2d/1.0");
  assert.deepStrictEqual(gm9.LAYER_ORDER, ["floor", "grid", "areas", "patrol_routes", "markers", "obstacles", "entities", "cues"]);
  assert.strictEqual(gm9.VERSION, "0.2.0");
  assert.strictEqual(gm9.RULES.length, 14);
  assert.strictEqual(gm9.EVENT_TYPES.length, 12);
  assert.strictEqual(gm9.DEFAULT_INTERPOLATION_SECONDS, 0.18);
  assert.strictEqual(gm9.DEFAULT_CUE_TTL_SECONDS, 0.6);
  assert.strictEqual(gm9.DEPTH_PRESET, "side_scroll");
  assert.deepStrictEqual(gm9.DEPTH_ROLES, ["far", "mid", "near", "foreground"]);
  assert.strictEqual(gm9.DEFAULT_DEPTH_LAYERS.length, 4);
});

test("02 normalize deep copy and input intact", function () {
  var raw = sampleView();
  var snap = JSON.parse(JSON.stringify(raw));
  var norm = gm9.normalizeViewState(raw);
  assert.strictEqual(norm.scene_id, "dungeon_corridor");
  assert.strictEqual(norm.tile_size, 32);
  norm.blocked_tiles[0][0] = 99;
  norm.entities[0].name = "被改";
  assert.deepStrictEqual(raw, snap);
  assert.deepStrictEqual(raw.blocked_tiles, [[7, 6]]);
  assert.strictEqual(raw.entities[0].name, "主角");
});

test("03 normalize defaults minimal view", function () {
  var norm = gm9.normalizeViewState({ scene_id: "tiny", width: 4, height: 3 });
  assert.strictEqual(norm.tile_size, 32);
  assert.strictEqual(norm.width_px, 128);
  assert.strictEqual(norm.height_px, 96);
  assert.strictEqual(norm.scene_name, "tiny");
  ["blocked_tiles", "spawn_points", "portals", "areas", "interactables", "patrol_routes", "entities"].forEach(function (k) {
    assert.deepStrictEqual(norm[k], []);
  });
  assert.strictEqual(norm.reserved.third_dimension, "not_in_scope");
});

test("04 normalize invalid inputs throw", function () {
  assert.throws(function () { gm9.normalizeViewState([]); }, TypeError);
  assert.throws(function () { gm9.normalizeViewState({ scene_id: "s", width: 4, height: 3, tile_size: 0 }); }, Error);
  assert.throws(function () { gm9.normalizeViewState({ scene_id: "s", width: 0, height: 3 }); }, Error);
  assert.throws(function () { gm9.normalizeViewState({ scene_id: "s", width: 4, height: 3, blocked_tiles: [[1]] }); }, Error);
  assert.throws(function () { gm9.normalizeViewState({ width: 4, height: 3 }); }, Error);
});

test("05 initial render state geometry and grid", function () {
  var s = gm9.createSceneRenderer(sampleView()).getRenderState();
  assert.strictEqual(s.ready, true);
  assert.strictEqual(s.schema, gm9.RENDER_SCHEMA);
  assert.strictEqual(s.module_id, gm9.MODULE_ID);
  assert.deepStrictEqual(s.source, { provider: "scene.view", system_id: "gm008-demo", view_version: "0.1.0", scene_id: "dungeon_corridor", tick: 0 });
  assert.deepStrictEqual(s.scene, { id: "dungeon_corridor", name: "地牢走廊", width: 16, height: 10, tile_size: 32, width_px: 512, height_px: 320, tick: 0 });
  assert.deepStrictEqual(s.grid.vertical_lines, [32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 480]);
  assert.deepStrictEqual(s.grid.horizontal_lines, [32, 64, 96, 128, 160, 192, 224, 256, 288]);
  assert.deepStrictEqual(s.layers, gm9.LAYER_ORDER);
  assert.deepStrictEqual(s.options, { interpolation_seconds: 0.18, cue_ttl_seconds: 0.6, show_grid: true, show_routes: true, show_labels: true });
});

test("06 counts and obstacles", function () {
  var s = gm9.createSceneRenderer(sampleView()).getRenderState();
  assert.deepStrictEqual(s.blocked_tiles, [{ tx: 7, ty: 6, x: 224, y: 192, width: 32, height: 32 }]);
  assert.strictEqual(s.stats.blocked_tile_count, 1);
  assert.strictEqual(s.stats.area_count, 4);
  assert.strictEqual(s.stats.spawn_count, 2);
  assert.strictEqual(s.stats.portal_count, 1);
  assert.strictEqual(s.stats.interactable_count, 1);
  assert.strictEqual(s.stats.patrol_route_count, 1);
  assert.strictEqual(s.stats.entity_count, 1);
  assert.strictEqual(s.stats.interpolating_entity_count, 0);
  assert.strictEqual(s.stats.active_cue_count, 0);
  assert.strictEqual(s.reserved.pathfinding, "reserved");
});

test("07 area style and fired state", function () {
  var v = sampleView();
  var r = gm9.createSceneRenderer(v);
  var byId = {};
  r.getRenderState().areas.forEach(function (a) { byId[a.id] = a; });
  assert.strictEqual(byId.corridor_zone.style_key, "zone");
  assert.strictEqual(byId.corridor_zone.center_x, 96);
  assert.strictEqual(byId.hall_trigger.style_key, "trigger");
  v.areas[3].fired = true;
  r.setViewState(v);
  var byId2 = {};
  r.getRenderState().areas.forEach(function (a) { byId2[a.id] = a; });
  assert.strictEqual(byId2.hall_trigger.style_key, "trigger_fired");
});

test("08 patrol route segments and loop", function () {
  var v = sampleView();
  var r = gm9.createSceneRenderer(v);
  assert.deepStrictEqual(r.getRenderState().patrol_routes[0].segments, [
    { x1: 320, y1: 112, x2: 448, y2: 112 },
    { x1: 448, y1: 112, x2: 320, y2: 112 }
  ]);
  v.patrol_routes[0].loop = false;
  r.setViewState(v);
  assert.strictEqual(r.getRenderState().patrol_routes[0].segments.length, 1);
});

test("09 render state snapshot isolation", function () {
  var r = gm9.createSceneRenderer(sampleView());
  var s1 = r.getRenderState();
  s1.areas[0].name = "外部篡改";
  s1.entities[0].display_x = -999;
  var s2 = r.getRenderState();
  assert.strictEqual(s2.areas[0].name, "左侧走廊");
  assert.strictEqual(s2.entities[0].display_x, 64);
});

test("10 entity color and fields", function () {
  var v = sampleView();
  v.entities.push({ id: "slime", name: "史莱姆", x: 96, y: 128, tags: ["enemy"], areas: [] });
  var ents = {};
  gm9.createSceneRenderer(v).getRenderState().entities.forEach(function (e) { ents[e.id] = e; });
  assert.strictEqual(ents.hero.color_key, "player");
  assert.strictEqual(ents.slime.color_key, "enemy");
  assert.strictEqual(ents.slime.tx, 3);
  assert.strictEqual(ents.slime.ty, 4);
  assert.strictEqual(ents.slime.display_x, 96);
  assert.strictEqual(ents.slime.interpolating, false);
});

test("11 entity interpolation start and halfway", function () {
  var v = sampleView();
  var r = gm9.createSceneRenderer(v, { interpolation_seconds: 0.2 });
  v.entities[0].x = 128; v.entities[0].y = 160;
  var hero = r.setViewState(v).entities[0];
  assert.strictEqual(hero.interpolating, true);
  assert.deepStrictEqual([hero.display_x, hero.display_y, hero.target_x, hero.target_y], [64, 160, 128, 160]);
  assert.strictEqual(hero.progress, 0);
  var hero2 = r.tick(0.1).entities[0];
  assert.strictEqual(hero2.interpolating, true);
  near(hero2.progress, 0.5);
  near(hero2.display_x, 96);
  near(hero2.display_y, 160);
  assert.strictEqual(r.getRenderState().stats.interpolating_entity_count, 1);
});

test("12 entity interpolation completes", function () {
  var v = sampleView();
  var r = gm9.createSceneRenderer(v, { interpolation_seconds: 0.2 });
  v.entities[0].x = 128;
  r.setViewState(v);
  var s = r.tick(0.25);
  var hero = s.entities[0];
  assert.strictEqual(hero.interpolating, false);
  assert.strictEqual(hero.progress, 1);
  assert.deepStrictEqual([hero.display_x, hero.display_y], [128, 160]);
  assert.strictEqual(s.stats.interpolating_entity_count, 0);
});

test("13 zero interpolation and new entity immediate", function () {
  var v = sampleView();
  var r = gm9.createSceneRenderer(v, { interpolation_seconds: 0 });
  v.entities[0].x = 128;
  var hero = r.setViewState(v).entities[0];
  assert.strictEqual(hero.interpolating, false);
  assert.strictEqual(hero.display_x, 128);
  var r2 = gm9.createSceneRenderer(v, { interpolation_seconds: 0.2 });
  v.entities.push({ id: "npc", name: "NPC", x: 200, y: 120, tags: [], areas: [] });
  var npc = r2.setViewState(v).entities[1];
  assert.strictEqual(npc.interpolating, false);
  assert.strictEqual(npc.display_x, 200);
});

test("14 scene switch immediate and clears cues", function () {
  var r = gm9.createSceneRenderer(sampleView(), { interpolation_seconds: 0.2 });
  r.handleEvent({ type: "movement_blocked", payload: { entity_id: "hero", to: { x: 10, y: 10 } } });
  assert.strictEqual(r.getRenderState().stats.active_cue_count, 1);
  var branch = sampleView();
  branch.scene_id = "branch_room"; branch.scene_name = "分支房间"; branch.width = 12; branch.width_px = 384;
  branch.blocked_tiles = [[5, 6]]; branch.areas = []; branch.interactables = []; branch.portals = []; branch.patrol_routes = [];
  branch.entities = [{ id: "hero", name: "主角", x: 48, y: 48, tags: ["player"], areas: [] }];
  var s = r.setViewState(branch);
  assert.strictEqual(s.scene.id, "branch_room");
  assert.deepStrictEqual(s.cues, []);
  assert.strictEqual(s.entities[0].display_x, 48);
  assert.strictEqual(s.entities[0].interpolating, false);
});

test("15 movement_blocked cue and decay", function () {
  var r = gm9.createSceneRenderer(sampleView(), { cue_ttl_seconds: 0.6 });
  var res = r.handleEvent({ type: "movement_blocked", payload: { entity_id: "hero", to: { x: 245, y: 210 }, reason: "blocked" } });
  assert.strictEqual(res.ok, true);
  var cue = res.cue;
  assert.strictEqual(cue.kind, "movement_blocked");
  assert.deepStrictEqual([cue.x, cue.y, cue.radius, cue.shape, cue.color_key], [245, 210, 18, "ring", "danger"]);
  assert.strictEqual(cue.target_id, "hero");
  assert.strictEqual(cue.label, "移动阻挡");
  var s = r.tick(0.3);
  near(s.cues[0].progress, 0.5);
  near(s.cues[0].remaining, 0.3);
  var s2 = r.tick(0.31);
  assert.deepStrictEqual(s2.cues, []);
  assert.strictEqual(s2.stats.active_cue_count, 0);
});

test("16 area_entered zone and trigger", function () {
  var r = gm9.createSceneRenderer(sampleView());
  var cue = r.handleEvent({ type: "area_entered", payload: { entity_id: "hero", area_id: "hub_zone", kind: "zone" } }).cue;
  assert.strictEqual(cue.kind, "area_entered");
  assert.strictEqual(cue.shape, "rect");
  assert.deepStrictEqual(cue.rect, { x: 176, y: 96, width: 144, height: 144 });
  assert.deepStrictEqual([cue.x, cue.y, cue.radius, cue.color_key], [248, 168, 72, "accent"]);
  var res2 = r.handleEvent({ type: "area_entered", payload: { entity_id: "hero", area_id: "hall_trigger", kind: "trigger" } });
  assert.strictEqual(res2.ok, true);
  assert.strictEqual(res2.cue, null);
});

test("17 trigger_fired cue", function () {
  var r = gm9.createSceneRenderer(sampleView());
  var cue = r.handleEvent({ type: "trigger_fired", payload: { entity_id: "hero", area_id: "hall_trigger", once: true } }).cue;
  assert.strictEqual(cue.kind, "trigger_fired");
  assert.strictEqual(cue.label, "触发 · 连廊触发区");
  assert.deepStrictEqual(cue.rect, { x: 340, y: 56, width: 140, height: 100 });
  assert.strictEqual(cue.color_key, "gold");
  assert.strictEqual(cue.target_id, "hall_trigger");
});

test("18 portal_used cues", function () {
  var r = gm9.createSceneRenderer(sampleView());
  var same = r.handleEvent({ type: "portal_used", payload: { from_scene: "dungeon_corridor", portal_id: "to_branch", entity_id: "hero", to_scene: "dungeon_corridor", spawn_id: "start" } }).cue;
  assert.strictEqual(same.kind, "portal_used");
  assert.deepStrictEqual([same.x, same.y], [64, 160]);
  assert.strictEqual(same.color_key, "violet");
  var branch = sampleView();
  branch.scene_id = "branch_room"; branch.scene_name = "分支房间"; branch.width = 12; branch.width_px = 384;
  branch.areas = []; branch.interactables = []; branch.patrol_routes = []; branch.entities = [];
  branch.spawn_points = [{ id: "entry", name: "入口", x: 48, y: 48, tx: 1, ty: 1 }];
  branch.portals = [{ id: "back_to_corridor", name: "返回走廊", x: 48, y: 112, radius: 24, target_scene: "dungeon_corridor", target_spawn: "start" }];
  r.setViewState(branch);
  var s = r.handleEvent({ type: "portal_used", payload: { from_scene: "dungeon_corridor", portal_id: "to_branch", entity_id: "hero", to_scene: "branch_room", spawn_id: "entry" } });
  assert.deepStrictEqual([s.cue.x, s.cue.y, s.cue.target_id], [48, 48, "entry"]);
  assert.strictEqual(s.cue.label, "传送到达 · 入口");
  var old = r.handleEvent({ type: "portal_used", payload: { portal_id: "back_to_corridor", to_scene: "dungeon_corridor", spawn_id: "start" } });
  assert.deepStrictEqual([old.cue.x, old.cue.y, old.cue.target_id], [48, 112, "back_to_corridor"]);
});

test("19 interact_requested cue", function () {
  var r = gm9.createSceneRenderer(sampleView());
  var cue = r.handleEvent({ type: "interact_requested", payload: { entity_id: "hero", interactable_id: "clue_1", kind: "clue" } }).cue;
  assert.strictEqual(cue.kind, "interact_requested");
  assert.strictEqual(cue.label, "交互 · 线索");
  assert.deepStrictEqual([cue.x, cue.y, cue.radius, cue.color_key], [400, 112, 30, "green"]);
  var res2 = r.handleEvent({ type: "interact_requested", payload: { interactable_id: "missing" } });
  assert.strictEqual(res2.ok, true);
  assert.strictEqual(res2.cue, null);
});

test("20 non-cue events and unknown events", function () {
  var r = gm9.createSceneRenderer(sampleView());
  ["scene_loaded", "entity_added", "entity_removed", "entity_moved", "area_exited", "scene_reset"].forEach(function (et) {
    var res = r.handleEvent({ type: et, payload: { entity_id: "hero", from: { x: 64, y: 160 }, to: { x: 70, y: 160 } } });
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.cue, null);
  });
  assert.deepStrictEqual(r.getRenderState().cues, []);
  assert.strictEqual(r.getEventCounts().entity_moved, 1);
  assert.strictEqual(r.handleEvent("bad").ok, false);
  assert.deepStrictEqual(r.handleEvent({ type: "unknown" }), { ok: false, reason: "unknown_event_type" });
  assert.strictEqual(r.getEventCounts().entity_moved, 1);
});

test("21 tick invalid", function () {
  var r = gm9.createSceneRenderer(sampleView());
  assert.throws(function () { r.tick(-0.1); }, Error);
  assert.throws(function () { r.tick("0.1"); }, TypeError);
  assert.throws(function () { r.tick(NaN); }, TypeError);
  r.tick(0);
});

test("22 options and setOptions", function () {
  assert.throws(function () { gm9.createSceneRenderer(sampleView(), []); }, TypeError);
  assert.throws(function () { gm9.createSceneRenderer(sampleView(), { interpolation_seconds: -1 }); }, Error);
  assert.throws(function () { gm9.createSceneRenderer(sampleView(), { cue_ttl_seconds: -0.1 }); }, Error);
  var r = gm9.createSceneRenderer(sampleView());
  var s = r.setOptions({ show_grid: false, interpolation_seconds: 0.5 });
  assert.strictEqual(s.options.show_grid, false);
  assert.strictEqual(s.options.interpolation_seconds, 0.5);
  assert.strictEqual(r.options.cue_ttl_seconds, 0.6);
});

test("23 empty state and reset", function () {
  var r = gm9.createSceneRenderer();
  var s = r.getRenderState();
  assert.strictEqual(s.ready, false);
  assert.strictEqual(s.scene, null);
  assert.deepStrictEqual(s.layers, gm9.LAYER_ORDER);
  assert.strictEqual(s.stats.entity_count, 0);
  var r2 = gm9.createSceneRenderer(sampleView());
  r2.handleEvent({ type: "movement_blocked", payload: { entity_id: "hero", to: { x: 10, y: 10 } } });
  var out = r2.reset();
  assert.strictEqual(out.ready, false);
  assert.strictEqual(r2.getEventCounts().movement_blocked, 0);
  r2.setViewState(sampleView(), { immediate: true });
  var cue = r2.handleEvent({ type: "movement_blocked", payload: { entity_id: "hero", to: { x: 10, y: 10 } } }).cue;
  assert.strictEqual(cue.id, "cue-1");
});

test("24 demoRun and summary", function () {
  var demo = gm9.demoRun();
  assert.strictEqual(demo.ready, true);
  assert.strictEqual(demo.scene_id, "dungeon_corridor");
  assert.deepStrictEqual(demo.cue_kinds, ["movement_blocked", "trigger_fired", "interact_requested"]);
  assert.strictEqual(demo.layer_count, 8);
  assert.strictEqual(demo.depth_enabled, true);
  assert.strictEqual(demo.depth_layer_count, 4);
  assert.strictEqual(demo.stats.active_cue_count, 3);
  var r = gm9.createSceneRenderer(sampleView());
  r.handleEvent({ type: "trigger_fired", payload: { area_id: "hall_trigger" } });
  var summ = r.getSummary();
  assert.strictEqual(summ.scene_id, "dungeon_corridor");
  assert.strictEqual(summ.depth_enabled, false);
  assert.deepStrictEqual(summ.active_cue_kinds, ["trigger_fired"]);
  r.configureDepth({ enabled: true });
  assert.strictEqual(r.getSummary().depth_enabled, true);
  assert.strictEqual(r.getSummary().depth_layer_count, 4);
});

test("25 events before view do not create cues", function () {
  var r = gm9.createSceneRenderer();
  var res = r.handleEvent({ type: "trigger_fired", payload: { area_id: "hall_trigger" } });
  assert.deepStrictEqual(res, { ok: true, type: "trigger_fired", cue: null });
  assert.deepStrictEqual(r.getRenderState().cues, []);
  assert.strictEqual(r.getEventCounts().trigger_fired, 1);
});

test("26 python parity shape", function () {
  var s = gm9.createSceneRenderer(sampleView()).getRenderState();
  assert.deepStrictEqual(gm9.LAYER_ORDER, ["floor", "grid", "areas", "patrol_routes", "markers", "obstacles", "entities", "cues"]);
  assert.deepStrictEqual(Object.keys(s).sort(), [
    "areas", "blocked_tiles", "cues", "depth", "entities", "grid", "interactables", "layers", "module_id",
    "options", "patrol_routes", "portals", "ready", "reserved", "scene", "schema", "source",
    "spawn_points", "stats", "version"
  ]);
  assert.strictEqual(s.source.provider, "scene.view");
});

test("27 depth default disabled compatibility", function () {
  var r = gm9.createSceneRenderer(sampleView());
  var s = r.getRenderState();
  assert.strictEqual(s.depth.enabled, false);
  assert.deepStrictEqual(s.depth.layers, []);
  assert.deepStrictEqual(s.depth.occluders, []);
  assert.strictEqual(s.depth.occlusion.enabled, false);
  assert.deepStrictEqual(s.depth.occlusion.draw_order, []);
  assert.strictEqual(s.depth.stats.layer_count, 0);
  assert.strictEqual(s.stats.depth_layer_count, 0);
  assert.strictEqual(s.stats.depth_occluder_count, 0);
  assert.strictEqual(s.stats.depth_occluded_entity_count, 0);
  assert.strictEqual("layer_id" in s.entities[0], false);
  assert.strictEqual("draw_z" in s.entities[0], false);
  assert.strictEqual("occluded_by" in s.entities[0], false);
  r.configureDepth({ enabled: true });
  r.configureDepth({ enabled: false, layers: "ignored" });
  var s2 = r.getRenderState();
  assert.strictEqual(s2.depth.enabled, false);
  assert.deepStrictEqual(s2.depth.layers, []);
  assert.strictEqual(s2.entities[0].layer_id, undefined);
});

test("28 depth default preset atmosphere and detail", function () {
  var r = gm9.createSceneRenderer(sampleView());
  r.configureDepth({ enabled: true });
  var s = r.getRenderState();
  assert.strictEqual(s.depth.enabled, true);
  assert.strictEqual(s.depth.preset, "side_scroll");
  assert.strictEqual(s.depth.entity_layer_id, "near");
  assert.strictEqual(s.depth.entity_width, 24);
  assert.strictEqual(s.depth.entity_height, 32);
  assert.deepStrictEqual(s.depth.layers.map(function (l) { return l.id; }), ["far", "mid", "near", "foreground"]);
  assert.deepStrictEqual(s.depth.layers.map(function (l) { return l.order; }), [0, 1, 2, 3]);
  assert.deepStrictEqual(s.depth.layers.map(function (l) { return l.draw_z_base; }), [0, 1000, 2000, 3000]);
  var far = s.depth.layers[0], mid = s.depth.layers[1], nearLayer = s.depth.layers[2], fg = s.depth.layers[3];
  assert.strictEqual(far.role, "far");
  assert.strictEqual(far.tint, "#7fa8d9");
  assert.strictEqual(far.tint_alpha, 0.35);
  assert.strictEqual(far.contrast, 0.55);
  assert.strictEqual(far.detail_level, 0.35);
  assert.strictEqual(far.scale, 0.7);
  assert.strictEqual(far.opacity, 0.85);
  assert.strictEqual(far.occludes, false);
  assert.strictEqual(far.detail_reduced, true);
  assert.strictEqual(mid.detail_reduced, true);
  assert.strictEqual(nearLayer.detail_reduced, false);
  assert.strictEqual(fg.detail_reduced, false);
  assert.ok(far.tint_alpha > mid.tint_alpha && mid.tint_alpha > nearLayer.tint_alpha);
  assert.ok(far.contrast < mid.contrast && mid.contrast < nearLayer.contrast);
  assert.ok(far.scale < mid.scale && mid.scale < nearLayer.scale && nearLayer.scale < fg.scale);
  assert.ok(far.detail_level < mid.detail_level && mid.detail_level < nearLayer.detail_level);
  assert.strictEqual(fg.occludes, true);
  assert.deepStrictEqual(s.depth.occlusion.foreground_layer_ids, ["foreground"]);
  near(s.depth.layers[0].screen_width_px, 512 * 0.7);
  near(s.depth.layers[3].screen_width_px, 512 * 1.15);
  near(s.depth.layers[0].screen_height_px, 320 * 0.7);
  assert.strictEqual(s.depth.stats.layer_count, 4);
  assert.strictEqual(s.depth.stats.foreground_layer_count, 1);
  assert.strictEqual(s.stats.depth_layer_count, 4);
  var hero = s.entities[0];
  assert.strictEqual(hero.layer_id, "near");
  assert.strictEqual(hero.depth, 0.75);
  assert.strictEqual(hero.draw_z, 2160);
  assert.strictEqual(hero.screen_x, 64);
  assert.strictEqual(hero.screen_y, 160);
  assert.deepStrictEqual(hero.occluded_by, []);
});

test("29 depth parallax camera offsets", function () {
  var r = gm9.createSceneRenderer(sampleView());
  r.configureDepth({ enabled: true });
  var a = r.getRenderState();
  a.depth.layers.forEach(function (l) { assert.strictEqual(l.offset_x, 0); assert.strictEqual(l.offset_y, 0); });
  var s = r.setCamera({ x: 100, y: 40 });
  var L = s.depth.layers;
  near(L[0].offset_x, -25); near(L[0].offset_y, -6);
  near(L[1].offset_x, -60); near(L[1].offset_y, -18);
  near(L[2].offset_x, -100); near(L[2].offset_y, -40);
  near(L[3].offset_x, -145); near(L[3].offset_y, -46);
  assert.deepStrictEqual(s.depth.camera, { x: 100, y: 40 });
  assert.strictEqual(s.entities[0].screen_x, -36);
  near(s.entities[0].screen_y, 120);
  assert.strictEqual(s.entities[0].draw_z, 2160);
  var s2 = r.setCamera({ x: 10 });
  assert.deepStrictEqual(s2.depth.camera, { x: 10, y: 40 });
  assert.throws(function () { r.setCamera([]); }, TypeError);
  assert.throws(function () { r.setCamera({ x: NaN }); }, Error);
});

test("32 depth custom layers and validation", function () {
  var norm = gm9.normalizeDepthConfig({ layers: [{ id: "a", depth: 0.2 }, { id: "b", depth: 0.8 }] });
  assert.strictEqual(norm.enabled, true);
  assert.deepStrictEqual(norm.layers.map(function (l) { return l.role; }), ["far", "near"]);
  assert.strictEqual(norm.layers[0].name, "a");
  near(norm.layers[0].parallax_x, 0.49);
  near(norm.layers[0].scale, 0.76);
  assert.strictEqual(norm.layers[0].tint, "#7fa8d9");
  near(norm.layers[0].tint_alpha, 0.32);
  near(norm.layers[0].contrast, 0.64);
  near(norm.layers[0].detail_level, 0.48);
  near(norm.layers[0].opacity, 0.84);
  assert.strictEqual(norm.layers[0].occludes, false);
  assert.strictEqual(norm.layers[1].occludes, false);
  assert.strictEqual(norm.entity_layer_id, "b");
  assert.deepStrictEqual(norm.camera, { x: 0, y: 0 });
  var custom = gm9.normalizeDepthConfig({
    layers: [{ id: "bg", name: "自定义远景", role: "far", depth: 0.3, parallax_x: 0.5, parallax_y: 0.2,
      scale: 0.6, tint: "#112233", tint_alpha: 0.4, contrast: 0.6, detail_level: 0.5, opacity: 0.9, occludes: false }]
  });
  assert.strictEqual(custom.layers[0].tint, "#112233");
  assert.strictEqual(custom.layers[0].name, "自定义远景");
  assert.strictEqual(custom.entity_layer_id, "bg");
  assert.throws(function () { gm9.normalizeDepthConfig([]); }, TypeError);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }, { id: "a" }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", role: "sky" }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", depth: 1.2 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", scale: 0 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", tint: "blue" }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", tint_alpha: 1.5 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", contrast: -1 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", detail_level: 2 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a", opacity: 2 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }], entity_layer_id: "x" }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }], occluders: {} }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }], occluders: [{ id: "o", y: 0, width: 1, height: 1 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }], occluders: [{ id: "o", layer_id: "x", x: 0, y: 0, width: 1, height: 1 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }], occluders: [{ id: "o", x: 0, y: 0, width: -1, height: 1 }] }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ layers: [{ id: "a" }], entity_width: 0 }); }, Error);
  assert.throws(function () { gm9.normalizeDepthConfig({ camera: "bad" }); }, TypeError);
  var r = gm9.createSceneRenderer(sampleView());
  r.configureDepth();
  assert.strictEqual(r.getRenderState().depth.layers.length, 4);
});

test("33 depth occluder normalization and screen coords", function () {
  var r = gm9.createSceneRenderer(sampleView());
  r.configureDepth({
    enabled: true, camera: { x: 10, y: 0 },
    occluders: [
      { id: "tree", name: "前景大树", layer_id: "foreground", x: 20, y: 100, width: 80, height: 120 },
      { id: "rock", x: 300, y: 200, width: 40, height: 30, layer_id: "near", base_y: 230 }
    ]
  });
  var s = r.getRenderState();
  assert.strictEqual(s.depth.occluders.length, 2);
  var tree = s.depth.occluders[0], rock = s.depth.occluders[1];
  assert.strictEqual(tree.layer_id, "foreground");
  assert.strictEqual(tree.base_y, 220);
  assert.strictEqual(tree.layer_order, 3);
  assert.strictEqual(tree.draw_z, 3220);
  near(tree.screen_x, 5.5);
  assert.strictEqual(tree.screen_y, 100);
  near(tree.screen_width, 92);
  near(tree.screen_height, 138);
  assert.strictEqual(rock.layer_order, 2);
  assert.strictEqual(rock.draw_z, 2230);
  assert.strictEqual(rock.screen_x, 290);
  assert.strictEqual(rock.screen_y, 200);
  assert.strictEqual(rock.screen_width, 40);
  assert.strictEqual(rock.screen_height, 30);
  var hero = s.entities[0];
  assert.strictEqual(hero.screen_x, 54);
  assert.deepStrictEqual(hero.occluded_by, ["tree"]);
  assert.deepStrictEqual(s.depth.occlusion.occluded_pairs, [{ entity_id: "hero", occluder_id: "tree", layer_id: "foreground" }]);
  assert.deepStrictEqual(s.depth.occlusion.occluded_entity_ids, ["hero"]);
  assert.deepStrictEqual(s.depth.occlusion.draw_order.map(function (d) { return d.kind + ":" + d.id; }), ["entity:hero", "occluder:rock", "occluder:tree"]);
  assert.strictEqual(s.depth.stats.occluder_count, 2);
  assert.strictEqual(s.depth.stats.occluded_entity_count, 1);
  assert.strictEqual(s.stats.depth_occluder_count, 2);
  assert.strictEqual(s.stats.depth_occluded_entity_count, 1);
  var def = gm9.normalizeDepthConfig({ enabled: true, layers: [{ id: "bg" }], occluders: [{ id: "o", x: 1, y: 2, width: 3, height: 4 }] });
  assert.strictEqual(def.occluders[0].layer_id, "bg");
  assert.strictEqual(def.occluders[0].base_y, 6);
});

test("34 depth occlusion draw order and pairs", function () {
  var r = gm9.createSceneRenderer(sampleView());
  r.configureDepth({
    enabled: true,
    layers: [
      { id: "near", role: "near", depth: 0.6, parallax_x: 1, parallax_y: 1, scale: 1, tint_alpha: 0, contrast: 1, detail_level: 1, opacity: 1, occludes: false },
      { id: "fg", role: "foreground", depth: 1, parallax_x: 1.2, parallax_y: 1, scale: 1, tint_alpha: 0, contrast: 1, detail_level: 1, opacity: 1, occludes: true }
    ],
    occluders: [
      { id: "back", layer_id: "near", x: 50, y: 130, width: 30, height: 50, base_y: 150 },
      { id: "front", layer_id: "near", x: 50, y: 130, width: 30, height: 50, base_y: 170 },
      { id: "fg_rock", layer_id: "fg", x: 50, y: 150, width: 20, height: 20, base_y: 0 }
    ]
  });
  var s = r.getRenderState();
  var hero = s.entities[0];
  assert.strictEqual(hero.layer_id, "near");
  assert.strictEqual(hero.depth, 0.6);
  assert.strictEqual(hero.draw_z, 160);
  assert.deepStrictEqual(hero.occluded_by, ["front", "fg_rock"]);
  assert.deepStrictEqual(s.depth.occlusion.foreground_layer_ids, ["fg"]);
  assert.deepStrictEqual(s.depth.occlusion.occluded_pairs, [
    { entity_id: "hero", occluder_id: "front", layer_id: "near" },
    { entity_id: "hero", occluder_id: "fg_rock", layer_id: "fg" }
  ]);
  assert.deepStrictEqual(s.depth.occlusion.draw_order.map(function (d) { return d.id + "@" + d.draw_z; }), ["back@150", "hero@160", "front@170", "fg_rock@1000"]);
});

test("35 depth snapshot isolation and disable", function () {
  var cfg = { enabled: true, occluders: [{ id: "tree", layer_id: "foreground", x: 50, y: 130, width: 30, height: 60 }] };
  var r = gm9.createSceneRenderer(sampleView());
  r.configureDepth(cfg);
  cfg.enabled = false;
  cfg.occluders[0].x = 999;
  var s1 = r.getRenderState();
  assert.strictEqual(s1.depth.enabled, true);
  assert.strictEqual(s1.depth.occluders[0].x, 50);
  assert.deepStrictEqual(s1.entities[0].occluded_by, ["tree"]);
  s1.depth.layers[0].parallax_x = 99;
  s1.entities[0].occluded_by.push("ghost");
  s1.depth.occluders[0].x = -5;
  var s2 = r.getRenderState();
  assert.strictEqual(s2.depth.layers[0].parallax_x, 0.25);
  assert.deepStrictEqual(s2.entities[0].occluded_by, ["tree"]);
  assert.strictEqual(s2.depth.occluders[0].x, 50);
  var off = r.configureDepth({ enabled: false });
  assert.strictEqual(off.depth.enabled, false);
  assert.deepStrictEqual(off.depth.layers, []);
  assert.deepStrictEqual(off.depth.occluders, []);
  assert.strictEqual(off.entities[0].layer_id, undefined);
  assert.strictEqual(off.entities[0].occluded_by, undefined);
  assert.strictEqual(off.stats.depth_occluded_entity_count, 0);
});

test("36 depth empty state and reset", function () {
  var r = gm9.createSceneRenderer();
  var e0 = r.getRenderState();
  assert.strictEqual(e0.ready, false);
  assert.strictEqual(e0.depth.enabled, false);
  assert.deepStrictEqual(e0.depth.layers, []);
  assert.strictEqual(e0.depth.occlusion.enabled, false);
  r.configureDepth({ enabled: true });
  var e1 = r.getRenderState();
  assert.strictEqual(e1.ready, false);
  assert.strictEqual(e1.depth.enabled, true);
  assert.strictEqual(e1.depth.layers.length, 4);
  assert.strictEqual(e1.depth.layers[0].screen_width_px, 0);
  assert.strictEqual(e1.depth.layers[0].offset_x, 0);
  assert.strictEqual(e1.depth.occlusion.enabled, true);
  assert.deepStrictEqual(e1.depth.occlusion.draw_order, []);
  assert.strictEqual(e1.stats.depth_layer_count, 4);
  assert.strictEqual(e1.stats.depth_occluder_count, 0);
  var afterReset = r.reset();
  assert.strictEqual(afterReset.ready, false);
  assert.strictEqual(afterReset.depth.enabled, true);
  assert.strictEqual(afterReset.depth.layers.length, 4);
});

var gm8Path = path.join(__dirname, "..", "..", "GM008", "standard", "web", "gm008_scene_core.js");
var gm8 = fs.existsSync(gm8Path) ? require(gm8Path) : null;

if (gm8) {
  test("30 real GM008 view and events integration", function () {
    var sys8 = gm8.createSceneSystem();
    sys8.drainEvents();
    sys8.registerEntity("hero", { name: "主角", tags: ["player"] });
    sys8.drainEvents();
    var r = gm9.createSceneRenderer(sys8.getViewState(), { interpolation_seconds: 0.2, cue_ttl_seconds: 0.6 });
    var s0 = r.getRenderState();
    assert.strictEqual(s0.scene.id, "dungeon_corridor");
    assert.strictEqual(s0.entities[0].display_x, 64);
    assert.strictEqual(s0.blocked_tiles[0].tx, 7);

    sys8.moveEntity("hero", 180, 160);
    var evs = sys8.drainEvents();
    var s1 = r.setViewState(sys8.getViewState());
    evs.forEach(function (ev) { r.handleEvent(ev); });
    var hero = s1.entities[0];
    assert.strictEqual(hero.interpolating, true);
    assert.deepStrictEqual([hero.display_x, hero.target_x], [64, 180]);
    var cues1 = r.getRenderState().cues;
    assert.strictEqual(cues1.length, 1);
    assert.strictEqual(cues1[0].kind, "area_entered");
    assert.strictEqual(cues1[0].target_id, "hub_zone");
    var s2 = r.tick(0.1);
    near(s2.entities[0].display_x, 122);
    var s3 = r.tick(0.1);
    assert.strictEqual(s3.entities[0].interpolating, false);
    assert.strictEqual(s3.entities[0].display_x, 180);

    sys8.moveEntity("hero", 245, 210);
    evs = sys8.drainEvents();
    r.setViewState(sys8.getViewState());
    var blockedCue = null;
    evs.forEach(function (ev) { var res = r.handleEvent(ev); if (ev.type === "movement_blocked") blockedCue = res.cue; });
    assert.ok(blockedCue);
    assert.strictEqual(blockedCue.kind, "movement_blocked");
    assert.deepStrictEqual([blockedCue.x, blockedCue.y], [245, 210]);

    sys8.moveEntity("hero", 400, 112);
    evs = sys8.drainEvents();
    r.setViewState(sys8.getViewState());
    r.tick(0.3);
    var kinds = [];
    evs.forEach(function (ev) { var res = r.handleEvent(ev); if (res.cue) kinds.push(res.cue.kind); });
    assert.ok(kinds.indexOf("trigger_fired") !== -1);
    assert.ok(kinds.indexOf("area_entered") !== -1);
    sys8.requestInteract("hero", "clue_1");
    var itCue = null;
    sys8.drainEvents().forEach(function (ev) {
      var rr = r.handleEvent(ev);
      if (ev.type === "interact_requested") itCue = rr.cue;
    });
    assert.ok(itCue);
    assert.strictEqual(itCue.kind, "interact_requested");
    assert.strictEqual(itCue.target_id, "clue_1");

    sys8.moveEntity("hero", 472, 112);
    sys8.drainEvents();
    r.setViewState(sys8.getViewState());
    r.tick(0.3);
    sys8.drainEvents();
    sys8.usePortal("to_branch", "hero");
    var portalEvents = sys8.drainEvents();
    r.setViewState(sys8.getViewState());
    var portalCue = null;
    portalEvents.forEach(function (ev) {
      var rr = r.handleEvent(ev);
      if (ev.type === "portal_used") portalCue = rr.cue;
    });
    assert.ok(portalCue);
    assert.strictEqual(portalCue.kind, "portal_used");
    assert.deepStrictEqual([portalCue.x, portalCue.y, portalCue.target_id], [48, 48, "entry"]);
    var branchState = r.getRenderState();
    assert.strictEqual(branchState.scene.id, "branch_room");
    assert.strictEqual(branchState.entities[0].display_x, 48);
    assert.strictEqual(branchState.blocked_tiles[0].tx, 5);
  });

  test("31 two demo scenes render state", function () {
    var sys8 = gm8.createSceneSystem();
    sys8.drainEvents();
    sys8.registerEntity("hero", { name: "主角", tags: ["player"] });
    var r = gm9.createSceneRenderer(sys8.getViewState());
    var a = r.getRenderState();
    assert.deepStrictEqual([a.scene.width, a.scene.height], [16, 10]);
    sys8.loadScene("branch_room", { spawn_id: "entry" });
    sys8.registerEntity("hero", { name: "主角", tags: ["player"] });
    var b = r.setViewState(sys8.getViewState());
    assert.strictEqual(b.scene.name, "分支房间");
    assert.strictEqual(b.interactables.length, 3);
    assert.strictEqual(b.grid.vertical_lines.length, 11);
    assert.strictEqual(b.areas[1].style_key, "trigger");
  });

  test("37 depth with real GM008 view keeps geometry", function () {
    var sys8 = gm8.createSceneSystem();
    sys8.drainEvents();
    sys8.registerEntity("hero", { name: "主角", tags: ["player"] });
    var r = gm9.createSceneRenderer(sys8.getViewState());
    r.configureDepth({
      enabled: true, camera: { x: 32, y: 0 },
      occluders: [{ id: "tree", name: "前景大树", layer_id: "foreground", x: 40, y: 130, width: 40, height: 80 }]
    });
    var s = r.getRenderState();
    assert.strictEqual(s.scene.id, "dungeon_corridor");
    assert.strictEqual(s.entities[0].display_x, 64);
    assert.strictEqual(s.entities[0].screen_x, 32);
    assert.strictEqual(s.entities[0].draw_z, 2160);
    assert.deepStrictEqual(s.entities[0].occluded_by, ["tree"]);
    assert.strictEqual(s.blocked_tiles[0].tx, 7);
    assert.strictEqual(s.depth.layers[0].offset_x, -8);
    near(s.depth.layers[3].offset_x, -46.4);
    r.setCamera({ x: 0, y: 0 });
    assert.strictEqual(r.getRenderState().depth.layers[0].offset_x, 0);
  });
} else {
  console.log("skip - GM008 sibling core not found");
}

console.log("\n" + passed + " passed, " + failed + " failed");
if (failed > 0) process.exit(1);