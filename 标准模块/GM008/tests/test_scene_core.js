#!/usr/bin/env node
/* GM008 场景（2D 空间与场景运行时通用模板）JS 核心自测（零依赖，node tests/test_scene_core.js）。 */
"use strict";

const assert = require("assert");
const path = require("path");
const core = require(path.join(__dirname, "..", "standard", "web", "gm008_scene_core.js"));

let passed = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }
function types(events) { return events.map((e) => e.type); }

function baseScene(overrides) {
  return Object.assign({
    id: "test_scene",
    name: "测试场景",
    tile_size: 20,
    width: 10,
    height: 8,
    blocked_tiles: [[2, 2]],
    spawn_points: [{ id: "start", name: "起点", x: 20, y: 20 }],
    portals: [],
    areas: [],
    interactables: [],
    patrol_routes: []
  }, overrides || {});
}
function makeSystem(scene, extra) {
  const sc = scene || baseScene();
  return core.createSceneSystem(Object.assign({ system_id: "test-scene", scenes: [sc], start_scene: sc.id }, extra || {}));
}
function throws(fn, label) {
  let ok = false;
  try { fn(); } catch (e) { ok = true; }
  assert.ok(ok, "应当抛错：" + label);
}

test("契约常量", () => {
  assert.strictEqual(core.SCHEMA, "gameplug.module/2.0");
  assert.strictEqual(core.MODULE_ID, "generic:scene-core");
  assert.strictEqual(core.MODULE_CODE, "GM008");
  assert.strictEqual(core.VERSION, "0.2.0");
  assert.deepStrictEqual(core.AREA_ZONE_TYPES, ["normal", "pvp", "pve", "build"]);
  assert.deepStrictEqual(core.PROVIDES, ["scene.catalog", "scene.runtime", "scene.view"]);
  assert.strictEqual(core.RULES.length, 10);
  assert.strictEqual(core.RULES.filter((r) => r.includes("离开发")).length, 0);
  ["scene_loaded", "trigger_fired", "portal_used", "interact_requested"].forEach((t) => assert.ok(core.EVENT_TYPES.includes(t)));
  assert.strictEqual(core.RESERVED_FEATURES.pathfinding, "reserved");
  assert.strictEqual(core.RESERVED_FEATURES.line_of_sight, "reserved");
  assert.strictEqual(core.RESERVED_FEATURES.third_dimension, "not_in_scope");
});

test("默认场景归一化与传送门出生点解析", () => {
  const norm = core.normalizeSceneSystem();
  assert.strictEqual(norm.start_scene, "dungeon_corridor");
  assert.deepStrictEqual(norm.scenes.map((s) => s.id), ["dungeon_corridor", "branch_room"]);
  const corridor = norm.scenes[0];
  assert.strictEqual(corridor.width_px, 512);
  assert.strictEqual(corridor.height_px, 320);
  assert.strictEqual(corridor.portals[0].target_spawn, "entry");
  assert.strictEqual(norm.scenes[1].portals[0].target_spawn, "start");
  assert.strictEqual(norm.scenes[1].interactables[0].kind, "key");
});

test("normalizeScene 默认值与深拷贝隔离", () => {
  const raw = baseScene({ blocked_tiles: [[2, 2], [2, 2], [3, 3]] });
  const sc = core.normalizeScene(raw);
  assert.strictEqual(sc.tile_size, 20);
  assert.deepStrictEqual(sc.blocked_tiles, [[2, 2], [3, 3]]);
  assert.strictEqual(sc.spawn_points[0].tx, 1);
  assert.strictEqual(sc.spawn_points[0].ty, 1);
  assert.strictEqual(core.normalizeScene({ id: "mini", width: 2, height: 2 }).tile_size, 32);
  raw.blocked_tiles.push([4, 4]);
  assert.deepStrictEqual(sc.blocked_tiles, [[2, 2], [3, 3]]);
});

test("normalizeScene 拒绝非法输入", () => {
  throws(() => core.normalizeScene([]), "非对象");
  const badCases = [
    { id: "x", width: 0, height: 4 },
    { id: "x", width: 4, height: 4, tile_size: 0 },
    { id: "x", width: 4, height: 4, blocked_tiles: [[4, 0]] },
    { id: "x", width: 4, height: 4, blocked_tiles: [[1]] },
    { id: "x", width: 4, height: 4, blocked_tiles: [[0, 0]], spawn_points: [{ id: "s", x: 0, y: 0 }] },
    { id: "x", width: 4, height: 4, portals: [{ id: "p", x: 16, y: 16, target_scene: "y", radius: 0 }] },
    { id: "x", width: 4, height: 4, areas: [{ id: "a", x: 0, y: 0, width: 2, height: 2, kind: "boss" }] },
    { id: "x", width: 4, height: 4, areas: [{ id: "a", x: 0, y: 0, width: 999, height: 2 }] },
    { id: "x", width: 4, height: 4, interactables: [{ id: "i", x: 999, y: 1 }] },
    { id: "x", width: 4, height: 4, patrol_routes: [{ id: "r", points: [] }] },
    { id: "x", width: 4, height: 4, patrol_routes: [{ id: "r", points: [[999, 1]] }] },
    { id: "x", width: 4, height: 4, meta: [] }
  ];
  badCases.forEach((c) => throws(() => core.normalizeScene(c), JSON.stringify(c)));
  const dupCases = [
    { spawn_points: [{ id: "s", x: 20, y: 20 }, { id: "s", x: 20, y: 20 }] },
    { portals: [{ id: "p", x: 20, y: 20, target_scene: "other" }, { id: "p", x: 20, y: 20, target_scene: "other" }] },
    { areas: [{ id: "a", x: 0, y: 0, width: 20, height: 20 }, { id: "a", x: 20, y: 0, width: 20, height: 20 }] },
    { interactables: [{ id: "i", x: 20, y: 20 }, { id: "i", x: 40, y: 20 }] },
    { patrol_routes: [{ id: "r", points: [[0, 0]] }, { id: "r", points: [[20, 20]] }] }
  ];
  dupCases.forEach((c) => throws(() => core.normalizeScene(baseScene(c)), "dup id"));
});

test("normalizeSceneSystem 校验", () => {
  throws(() => core.normalizeSceneSystem({ scenes: [], start_scene: "a" }), "空 scenes");
  throws(() => core.normalizeSceneSystem({ scenes: [baseScene()], start_scene: "missing" }), "起始场景不存在");
  throws(() => core.normalizeSceneSystem({ scenes: [baseScene(), baseScene()] }), "场景 id 重复");
  throws(() => core.normalizeSceneSystem({ scenes: [baseScene({ portals: [{ id: "p", x: 20, y: 20, target_scene: "missing" }] })] }), "目标场景");
  throws(() => core.normalizeSceneSystem({ scenes: [baseScene({ portals: [{ id: "p", x: 20, y: 20, target_scene: "test_scene", target_spawn: "missing" }] })] }), "目标出生点");
  const target = baseScene({ id: "target_scene", spawn_points: [{ id: "entry", x: 20, y: 20 }] });
  const source = baseScene({ portals: [{ id: "p", x: 20, y: 20, target_scene: "target_scene" }] });
  const norm = core.normalizeSceneSystem({ scenes: [source, target], start_scene: "test_scene" });
  assert.strictEqual(norm.scenes[0].portals[0].target_spawn, "entry");
});

test("创建事件与场景摘要", () => {
  const system = makeSystem();
  const events = system.drainEvents();
  assert.deepStrictEqual(types(events), ["scene_created", "scene_loaded"]);
  assert.strictEqual(events[1].payload.scene_id, "test_scene");
  assert.strictEqual(events[1].payload.previous_scene_id, null);
  const summaries = system.listScenes();
  assert.strictEqual(summaries.length, 1);
  assert.strictEqual(summaries[0].width_px, 200);
  assert.strictEqual(summaries[0].spawn_count, 1);
  assert.strictEqual(system.activeSceneId, "test_scene");
  const d = system.getSceneDef();
  d.blocked_tiles.push([9, 9]);
  assert.deepStrictEqual(system.getBlockedTiles(), [[2, 2]]);
  assert.strictEqual(system.getSceneDef("missing"), null);
  assert.strictEqual(system.getSceneSummary("missing"), null);
});

test("可行走与格子查询", () => {
  const system = core.createSceneSystem();
  system.drainEvents();
  assert.strictEqual(system.isWalkable(0, 0), true);
  assert.strictEqual(system.isWalkable(-1, 0), false);
  assert.strictEqual(system.isWalkable(512, 0), false);
  assert.strictEqual(system.isWalkable(0, 320), false);
  assert.strictEqual(system.isWalkable(240, 208), false);
  assert.strictEqual(system.isWalkable(250, 210), false);
  assert.strictEqual(system.isWalkable(100, 100), true);
  assert.strictEqual(system.isWalkable("x", 100), false);
  assert.deepStrictEqual(system.getTileAt(240, 208), { tx: 7, ty: 6, blocked: true });
  assert.deepStrictEqual(system.getTileAt(100, 100), { tx: 3, ty: 3, blocked: false });
  assert.strictEqual(system.getTileAt(512, 0), null);
  const blocked = system.getBlockedTiles();
  blocked.push([0, 0]);
  assert.notDeepStrictEqual(system.getBlockedTiles(), blocked);
});

test("实体注册与事件顺序", () => {
  const system = makeSystem();
  system.drainEvents();
  const res = system.registerEntity("hero", { name: "主角", tags: ["player"] });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.entity.x, 20);
  assert.strictEqual(res.entity.y, 20);
  assert.deepStrictEqual(res.entity.areas, []);
  assert.deepStrictEqual(types(system.drainEvents()), ["entity_added"]);
  assert.strictEqual(system.registerEntity("hero").reason, "entity_exists");
  assert.strictEqual(system.registerEntity("h2", { x: 20 }).reason, "invalid_position");
  assert.strictEqual(system.registerEntity("h3", { x: 40, y: 40 }).reason, "blocked");
  assert.strictEqual(system.registerEntity("h4", { x: -1, y: 20 }).reason, "out_of_bounds");
  throws(() => system.registerEntity("h5", { x: 20, y: 20, tags: ["ok", 1] }), "tags 类型");
  assert.strictEqual(system.getEntity("missing"), null);
  assert.strictEqual(system.listEntities().length, 1);
});

test("没有出生点的场景注册实体", () => {
  const system = makeSystem(baseScene({ spawn_points: [] }));
  assert.strictEqual(system.registerEntity("hero").reason, "no_spawn_point");
  assert.strictEqual(system.registerEntity("hero", { x: 20, y: 20 }).ok, true);
  assert.strictEqual(system.getSpawnPoint(), null);
  assert.strictEqual(system.getSpawnPoint("missing"), null);
});

test("在区域中注册直接触发区域事件", () => {
  const scene = baseScene({ areas: [
    { id: "z1", name: "区", kind: "zone", x: 0, y: 0, width: 100, height: 100 },
    { id: "t1", name: "触发", kind: "trigger", once: true, x: 0, y: 0, width: 100, height: 100 }
  ] });
  const system = makeSystem(scene);
  system.drainEvents();
  const res = system.registerEntity("hero", { x: 20, y: 20 });
  assert.deepStrictEqual(res.entity.areas, ["z1", "t1"]);
  assert.deepStrictEqual(types(system.drainEvents()), ["entity_added", "area_entered", "area_entered", "trigger_fired"]);
});

test("实体移动、阻挡与区域切换", () => {
  const scene = baseScene({ areas: [
    { id: "left", kind: "zone", x: 0, y: 0, width: 40, height: 160 },
    { id: "right", kind: "zone", x: 60, y: 0, width: 100, height: 160 }
  ] });
  const system = makeSystem(scene);
  system.registerEntity("hero");
  system.drainEvents();
  assert.deepStrictEqual(system.getEntityAreas("hero"), ["left"]);
  system.drainEvents();
  const res = system.moveEntity("hero", 80, 20);
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.entered_areas, ["right"]);
  assert.deepStrictEqual(res.exited_areas, ["left"]);
  assert.deepStrictEqual(types(system.drainEvents()), ["entity_moved", "area_exited", "area_entered"]);
  assert.deepStrictEqual(system.moveEntity("hero", 40, 40), { ok: false, reason: "blocked" });
  const ev = system.drainEvents();
  assert.deepStrictEqual(types(ev), ["movement_blocked"]);
  assert.strictEqual(ev[0].payload.reason, "blocked");
  assert.strictEqual(system.getEntity("hero").x, 80);
  assert.deepStrictEqual(system.moveEntity("hero", -1, 20), { ok: false, reason: "out_of_bounds" });
  system.drainEvents();
  assert.deepStrictEqual(system.moveEntity("nobody", 20, 20), { ok: false, reason: "unknown_entity" });
  assert.strictEqual(system.moveEntity("hero", 80, 20).ok, true);
  assert.deepStrictEqual(system.drainEvents(), []);
});

test("区域查询与移除实体", () => {
  const system = core.createSceneSystem();
  system.registerEntity("hero");
  system.moveEntity("hero", 400, 112);
  system.drainEvents();
  assert.deepStrictEqual(system.getEntityAreas("hero"), ["hall_zone", "hall_trigger"]);
  assert.deepStrictEqual(system.getAreasAt(400, 112).map((a) => a.id), ["hall_zone", "hall_trigger"]);
  assert.deepStrictEqual(system.getAreasAt(0, 0), []);
  assert.strictEqual(system.getEntitiesInArea("hall_zone").length, 1);
  assert.strictEqual(system.getEntitiesInArea("missing"), null);
  assert.strictEqual(system.getEntitiesInRect({ x: 380, y: 100, width: 30, height: 30 }).length, 1);
  assert.deepStrictEqual(system.getEntitiesInRect({ x: 0, y: 0, width: 10, height: 10 }), []);
  throws(() => system.getEntitiesInRect({ x: 0, y: 0, width: 0, height: 10 }), "rect 宽");
  assert.strictEqual(system.getEntityAreas("missing"), null);
  const res = system.removeEntity("hero");
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.exited_areas.slice().sort(), ["hall_trigger", "hall_zone"]);
  assert.deepStrictEqual(types(system.drainEvents()), ["area_exited", "area_exited", "entity_removed"]);
  assert.strictEqual(system.removeEntity("hero").reason, "unknown_entity");
  assert.deepStrictEqual(system.listEntities(), []);
});

test("once trigger 重入只触发一次", () => {
  const system = core.createSceneSystem();
  system.drainEvents();
  system.registerEntity("hero", { x: 400, y: 112 });
  assert.deepStrictEqual(types(system.drainEvents()), ["entity_added", "area_entered", "area_entered", "trigger_fired"]);
  const view = system.getViewState();
  assert.strictEqual(view.areas.find((a) => a.id === "hall_trigger").fired, true);
  system.moveEntity("hero", 200, 150);
  system.drainEvents();
  system.moveEntity("hero", 400, 112);
  const ev = system.drainEvents();
  assert.ok(ev.some((e) => e.type === "area_entered"));
  assert.ok(!ev.some((e) => e.type === "trigger_fired"));
});

test("非 once trigger 每次进入都触发", () => {
  const scene = baseScene({ areas: [{ id: "t1", kind: "trigger", once: false, x: 40, y: 20, width: 40, height: 40 }] });
  const system = makeSystem(scene);
  system.registerEntity("hero");
  system.drainEvents();
  system.moveEntity("hero", 50, 30);
  assert.deepStrictEqual(types(system.drainEvents()), ["entity_moved", "area_entered", "trigger_fired"]);
  system.moveEntity("hero", 20, 20);
  system.drainEvents();
  system.moveEntity("hero", 50, 30);
  assert.deepStrictEqual(types(system.drainEvents()), ["entity_moved", "area_entered", "trigger_fired"]);
  assert.strictEqual(system.getViewState().areas[0].fired, true);
});

test("传送门范围、使用与场景切换", () => {
  const system = core.createSceneSystem();
  system.registerEntity("hero", { name: "主角", tags: ["player"] });
  system.drainEvents();
  assert.deepStrictEqual(system.usePortal("to_branch", "hero"), { ok: false, reason: "out_of_range" });
  assert.deepStrictEqual(system.usePortal("missing", "hero"), { ok: false, reason: "unknown_portal" });
  assert.deepStrictEqual(system.usePortal("to_branch", "nobody"), { ok: false, reason: "unknown_entity" });
  assert.deepStrictEqual(system.getPortalsInRange("hero"), []);
  assert.strictEqual(system.findNearbyPortal("hero"), null);
  system.moveEntity("hero", 472, 112);
  const near = system.getPortalsInRange("hero");
  assert.strictEqual(near.length, 1);
  assert.strictEqual(near[0].id, "to_branch");
  assert.strictEqual(system.findNearbyPortal("hero").distance, 0);
  system.drainEvents();
  const res = system.usePortal("to_branch", "hero");
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.from_scene, "dungeon_corridor");
  assert.strictEqual(res.to_scene, "branch_room");
  assert.strictEqual(res.spawn_id, "entry");
  assert.strictEqual(res.x, 48);
  assert.strictEqual(res.y, 48);
  assert.strictEqual(res.entity.name, "主角");
  assert.deepStrictEqual(res.entity.tags, ["player"]);
  assert.strictEqual(system.activeSceneId, "branch_room");
  assert.deepStrictEqual(types(system.drainEvents()), ["portal_used", "scene_loaded", "entity_added"]);
  assert.strictEqual(system.getViewState().scene_id, "branch_room");
});

test("loadScene 清实体与参数校验", () => {
  const system = core.createSceneSystem();
  system.registerEntity("hero");
  system.drainEvents();
  assert.deepStrictEqual(system.loadScene("missing"), { ok: false, reason: "unknown_scene" });
  assert.deepStrictEqual(system.loadScene("branch_room", { spawn_id: "missing" }), { ok: false, reason: "unknown_spawn" });
  assert.strictEqual(system.listEntities().length, 1);
  const res = system.loadScene("branch_room", { spawn_id: "entry" });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.previous_scene_id, "dungeon_corridor");
  assert.deepStrictEqual(system.listEntities(), []);
  const ev = system.drainEvents();
  assert.deepStrictEqual(types(ev), ["scene_loaded"]);
  assert.strictEqual(ev[0].payload.previous_scene_id, "dungeon_corridor");
});

test("交互点与距离校验", () => {
  const system = core.createSceneSystem();
  system.registerEntity("hero");
  assert.strictEqual(system.findNearbyInteractable("hero"), null);
  assert.deepStrictEqual(system.requestInteract("hero", "clue_1"), { ok: false, reason: "out_of_range" });
  assert.deepStrictEqual(system.requestInteract("nobody", "clue_1"), { ok: false, reason: "unknown_entity" });
  system.moveEntity("hero", 400, 112);
  const near = system.getInteractablesInRange("hero");
  assert.strictEqual(near.length, 1);
  assert.strictEqual(near[0].id, "clue_1");
  assert.strictEqual(near[0].distance, 0);
  system.drainEvents();
  const res = system.requestInteract("hero", "clue_1");
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.interactable.kind, "clue");
  assert.deepStrictEqual(types(system.drainEvents()), ["interact_requested"]);
  assert.deepStrictEqual(system.requestInteract("hero", "missing"), { ok: false, reason: "unknown_interactable" });
  system.moveEntity("hero", 370, 112);
  assert.deepStrictEqual(system.requestInteract("hero", "clue_1"), { ok: false, reason: "out_of_range" });
  assert.deepStrictEqual(system.getInteractablesInRange("missing"), []);
});

test("巡逻路线与深拷贝隔离", () => {
  const system = core.createSceneSystem();
  assert.deepStrictEqual(system.listPatrolRoutes().map((r) => r.id), ["skeleton_patrol"]);
  const route = system.getPatrolRoute("skeleton_patrol");
  route.points[0][0] = 9999;
  assert.deepStrictEqual(system.getPatrolRoute("skeleton_patrol").points[0], [320, 112]);
  assert.strictEqual(system.getPatrolRoute("missing"), null);
  assert.strictEqual(system.getPatrolRoute("guard_loop"), null);
  system.loadScene("branch_room");
  assert.strictEqual(system.getPatrolRoute("guard_loop").loop, true);
});

test("预留接口 findPath / checkLineOfSight", () => {
  const system = makeSystem();
  assert.deepStrictEqual(system.findPath(20, 20, 100, 100),
    { supported: false, status: "reserved", feature: "pathfinding", reason: "not_implemented" });
  const los = system.checkLineOfSight(20, 20, 100, 100);
  assert.strictEqual(los.supported, false);
  assert.strictEqual(los.feature, "line_of_sight");
  throws(() => system.findPath("x", 0, 0, 0), "from_x 类型");
  throws(() => system.checkLineOfSight(0, 0, null, 0), "to_x 类型");
});

test("tick 与 reset", () => {
  const system = core.createSceneSystem();
  system.drainEvents();
  assert.strictEqual(system.tick(0.5).tick, 0.5);
  assert.strictEqual(system.tick(0.25).tick, 0.75);
  throws(() => system.tick(-0.1), "脚本次数");
  throws(() => system.tick("x"), "delta 类型");
  system.registerEntity("hero", { x: 400, y: 112 });
  system.moveEntity("hero", 472, 112);
  system.loadScene("branch_room");
  system.drainEvents();
  const view = system.reset();
  assert.strictEqual(view.tick, 0);
  assert.strictEqual(view.scene_id, "dungeon_corridor");
  assert.deepStrictEqual(view.entities, []);
  assert.ok(view.areas.every((a) => !a.fired));
  assert.strictEqual(system.activeSceneId, "dungeon_corridor");
  assert.deepStrictEqual(types(system.drainEvents()), ["scene_reset", "scene_loaded"]);
});

test("订阅 / 退订 / 回调异常隔离与事件深拷贝", () => {
  const system = makeSystem();
  system.drainEvents();
  const seen = [], bad = [];
  const badCb = (ev) => { bad.push(ev.type); throw new Error("boom"); };
  const cb = (ev) => { seen.push(ev.type); if (ev.type === "entity_added") ev.payload.x = 999; };
  const unsubBad = system.subscribe(badCb);
  const unsub = system.subscribe(cb);
  system.registerEntity("hero");
  assert.deepStrictEqual(seen, ["entity_added"]);
  assert.deepStrictEqual(bad, ["entity_added"]);
  const queued = system.drainEvents();
  assert.strictEqual(queued.length, 1);
  assert.strictEqual(queued[0].payload.x, 20);
  unsub(); unsubBad();
  system.registerEntity("hero2");
  assert.deepStrictEqual(seen, ["entity_added"]);
  assert.deepStrictEqual(bad, ["entity_added"]);
  throws(() => system.subscribe("not-callable"), "非函数");
});

test("只读视图深拷贝隔离", () => {
  const system = core.createSceneSystem();
  system.registerEntity("hero", { x: 400, y: 112 });
  const view = system.getViewState();
  assert.strictEqual(view.scene_id, "dungeon_corridor");
  assert.deepStrictEqual(view.reserved, core.RESERVED_FEATURES);
  assert.deepStrictEqual(view.entities.map((e) => e.id), ["hero"]);
  assert.ok(view.areas.some((a) => a.id === "hall_trigger" && a.fired));
  view.blocked_tiles.push([0, 0]);
  view.entities[0].x = 999;
  view.areas[0].name = "被改";
  const fresh = system.getViewState();
  assert.deepStrictEqual(fresh.blocked_tiles, [[7, 6]]);
  assert.strictEqual(fresh.entities[0].x, 400);
  assert.strictEqual(fresh.areas[0].name, "左侧走廊");
});

test("demoRun 走通交互 + 传送", () => {
  const out = core.demoRun();
  assert.strictEqual(out.ok, true);
  assert.strictEqual(out.scene_id, "branch_room");
  assert.strictEqual(out.moved.ok, true);
  assert.strictEqual(out.interact.ok, true);
  assert.strictEqual(out.portal.ok, true);
  assert.ok(out.events.includes("interact_requested"));
  assert.ok(out.events.includes("portal_used"));
  assert.strictEqual(out.view.scene_id, "branch_room");
  assert.strictEqual(out.view.entities[0].id, "hero");
});


test("zone_type / territory_id 归一化、查询与进出事件", () => {
  const scene = baseScene({ areas: [
    { id: "pvp_zone", name: "PVP 区", kind: "zone", zone_type: "pvp", x: 0, y: 0, width: 40, height: 40 },
    { id: "pve_zone", name: "PVE 区", kind: "zone", zone_type: "pve", x: 40, y: 0, width: 40, height: 40 },
    { id: "build_zone", name: "建造区", kind: "zone", zone_type: "build", territory_id: "territory_1", x: 80, y: 0, width: 100, height: 100 },
    { id: "normal_zone", name: "普通区", kind: "zone", x: 0, y: 60, width: 200, height: 80 }
  ] });
  const norm = core.normalizeScene(scene);
  assert.strictEqual(norm.areas[0].zone_type, "pvp");
  assert.strictEqual(norm.areas[1].zone_type, "pve");
  assert.strictEqual(norm.areas[2].zone_type, "build");
  assert.strictEqual(norm.areas[2].territory_id, "territory_1");
  assert.strictEqual(norm.areas[3].zone_type, "normal");
  assert.strictEqual(norm.areas[3].territory_id, null);

  const system = makeSystem(scene);
  system.drainEvents();
  const reg = system.registerEntity("hero", { x: 10, y: 10 });
  assert.strictEqual(reg.ok, true);
  let ev = system.drainEvents().filter((e) => e.type === "area_entered");
  assert.strictEqual(ev.length, 1);
  assert.strictEqual(ev[0].payload.zone_type, "pvp");
  assert.strictEqual(ev[0].payload.territory_id, null);
  assert.deepStrictEqual(system.getEntityZones("hero").map((a) => a.id), ["pvp_zone"]);
  assert.strictEqual(system.getEntityZones("missing"), null);

  system.moveEntity("hero", 50, 10);
  ev = system.drainEvents();
  assert.strictEqual(ev.find((e) => e.type === "area_exited").payload.zone_type, "pvp");
  assert.strictEqual(ev.find((e) => e.type === "area_entered").payload.zone_type, "pve");
  assert.strictEqual(system.getEntityZones("hero")[0].id, "pve_zone");

  system.moveEntity("hero", 90, 10);
  const enteredBuild = system.drainEvents().find((e) => e.type === "area_entered");
  assert.strictEqual(enteredBuild.payload.zone_type, "build");
  assert.strictEqual(enteredBuild.payload.territory_id, "territory_1");
  assert.strictEqual(system.getEntityZones("hero").find((a) => a.id === "build_zone").territory_id, "territory_1");
});

test("zone_type 非法值与 territory_id 空值", () => {
  const bad = baseScene({ areas: [
    { id: "a", kind: "zone", zone_type: "boss", x: 0, y: 0, width: 20, height: 20 }
  ] });
  throws(() => core.normalizeScene(bad), "非法 zone_type");
  const norm = core.normalizeScene(baseScene({ areas: [
    { id: "a", kind: "zone", zone_type: "", territory_id: "", x: 0, y: 0, width: 20, height: 20 }
  ] }));
  assert.strictEqual(norm.areas[0].zone_type, "normal");
  assert.strictEqual(norm.areas[0].territory_id, null);
});

let failed = 0;
for (const [name, fn] of tests) {
  try { fn(); passed++; console.log("ok - " + name); }
  catch (err) { failed++; console.log("FAIL - " + name + "\n  " + (err && err.stack ? err.stack : err)); }
}
console.log("\nGM008 JS 自测：" + passed + "/" + tests.length + " 通过" + (failed ? "，" + failed + " 失败" : "，0 失败"));
process.exit(failed ? 1 : 0);