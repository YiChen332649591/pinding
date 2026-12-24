#!/usr/bin/env node
"use strict";
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const cp = require("child_process");
const gm = require("../standard/web/gm019_scene_art_core.js");

let passed = 0;
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

function basePack() {
  return {
    id: "p1", name: "Pack 1",
    assets: [
      { id: "tiles", src: "tiles.png", width: 64, height: 48 },
      { id: "bg", src: "bg.png", width: 640, height: 480 },
      { id: "prop", src: "prop.png", width: 30, height: 20 }
    ],
    tilesets: [{ id: "ts", asset_id: "tiles", tile_width: 16, tile_height: 16, columns: 4, rows: 3, count: 12 }],
    themes: [{
      id: "th", name: "Theme", tileset_id: "ts",
      tiles: { floor: 0, wall: 1 }, tile_aliases: { floor: 0, wall: 1, cracked: 2 },
      border: { enabled: false, width: 1, tile: 1 },
      backgrounds: [{ id: "main", asset_id: "bg", fit: "cover" }],
      decorations: {
        room: [
          { id: "a", asset_id: "prop", x: 10, y: 20, sort_order: 2 },
          { id: "b", asset_id: "prop", x: 50, y: 60, anchor: { x: 0, y: 0 }, sort_order: 1 }
        ],
        "*": [{ id: "wide", asset_id: "prop", x: 100, y: 100, sort_order: 0 }]
      },
      overlays: { room: [{ id: "tint", x: 0, y: 0, width: 100, height: 80, fill: "rgba(1,2,3,0.2)", stroke: "#fff", stroke_width: 2 }] },
      fallback: { background_fill: "#000011" }
    }]
  };
}
function scene(sid = "room", w = 8, h = 6, ts = 32, blocked = [], tiles = undefined) {
  const d = { id: sid, width: w, height: h, tile_size: ts, blocked_tiles: blocked };
  if (tiles !== undefined) d.tiles = tiles;
  return d;
}
function fresh(pack) {
  const s = gm.createSceneArt();
  const r = s.registerPack(pack || basePack());
  assert.ok(!r.error, JSON.stringify(r));
  return s;
}
function almost(a, b, msg) { assert.ok(Math.abs(a - b) < 1e-5, (msg || "") + " " + a + " != " + b); }
function expectCode(fn, code) {
  try { fn(); } catch (e) { assert.strictEqual(e.code, code, "expected " + code + " got " + e.code); return e; }
  assert.fail("expected throw " + code);
}

test("dual entry aliases + exports", () => {
  assert.strictEqual(gm.MODULE_ID, "generic:scene-art");
  assert.strictEqual(gm.MODULE_CODE, "GM019");
  assert.strictEqual(gm.VERSION, "0.2.0");
  assert.deepStrictEqual(gm.PROVIDES, ["scene.art", "scene.art.view"]);
  const s = gm.create_scene_art();
  assert.strictEqual(typeof s.build_draw_list, "function");
  assert.strictEqual(typeof s.buildDrawList, "function");
  assert.strictEqual(typeof gm.createSceneArt, "function");
});

test("default config", () => {
  const s = gm.createSceneArt();
  assert.strictEqual(s.config.schema, gm.CONFIG_SCHEMA);
  assert.deepStrictEqual([s.config.max_packs, s.config.max_assets, s.config.max_tilesets, s.config.max_themes, s.config.max_events], [32, 1024, 256, 256, 256]);
  assert.strictEqual(s.config.strict_unknown_fields, true);
});
test("invalid config raises", () => {
  for (const bad of [{ schema: "x" }, { max_packs: 0 }, { max_events: 0 }, { strict_unknown_fields: 1 }, { foo: 1 }, { default_fallback: { stroke_width: 0 } }, []]) {
    expectCode(() => gm.createSceneArt(bad), "invalid_config");
  }
});
test("default fallback override", () => {
  const s = gm.createSceneArt({ default_fallback: { floor_even: "#111111", wall_stroke: "#222222" } });
  const v = s.buildDrawList(scene("unbound", 2, 1));
  assert.strictEqual(v.fallback_reason, "placeholder_binding");
  const fl = v.items.filter(x => x.channel === "floor");
  assert.strictEqual(fl[0].fallback.fill, "#111111");
  assert.strictEqual(fl[1].fallback.fill, gm.DEFAULT_FALLBACK.floor_odd);
  assert.strictEqual(s.fallback_base.wall_stroke, "#222222");
});
test("theme fallback overrides global via pick style", () => {
  const s = gm.createSceneArt({ default_fallback: { wall_fill: "#111111" } });
  assert.ok(!s.registerPack(basePack()).error);
  const th = s.getTheme("th");
  th.fallback = { wall_fill: "#333333" };
  assert.strictEqual(s._pickStyle(th).wall_fill, "#333333");
});
test("register atomic success and events", () => {
  const s = gm.createSceneArt();
  const r = s.registerPack(basePack());
  assert.deepStrictEqual([r.asset_count, r.tileset_count, r.theme_count], [3, 1, 1]);
  assert.strictEqual(s.revision, 1);
  assert.strictEqual(s.listAssets().length, 3);
  const ev = s.drainEvents();
  assert.strictEqual(ev.length, 1);
  assert.deepStrictEqual(ev[0], { type: "pack_registered", revision: 1, payload: { pack_id: "p1", name: "Pack 1", asset_count: 3, tileset_count: 1, theme_count: 1 } });
  assert.deepStrictEqual(s.drainEvents(), []);
});
test("register duplicate", () => {
  const s = fresh();
  assert.strictEqual(s.registerPack(basePack()).error, "duplicate_pack");
  assert.strictEqual(s.revision, 1);
});
test("pack validation atomic", () => {
  const cases = [
    ["notobj", "invalid_pack"], [{ id: "x", foo: 1 }, "invalid_pack"],
    [{ id: "x", assets: [{ id: "a" }] }, "invalid_asset"],
    [{ id: "x", assets: [{ id: "a", src: "s", width: -1 }] }, "invalid_asset"],
    [{ id: "x", assets: [{ id: "a", src: "s", kind: "font" }] }, "invalid_asset"],
    [{ id: "x", assets: [{ id: "a", src: "s" }, { id: "a", src: "s2" }] }, "duplicate_asset"],
    [{ id: "x", assets: [{ id: "a", src: "s" }], tilesets: [{ id: "t", asset_id: "missing", tile_width: 16, tile_height: 16 }] }, "unknown_asset"],
    [{ id: "x", assets: [{ id: "a", src: "s", width: 32, height: 32 }], tilesets: [{ id: "t", asset_id: "a", tile_width: 16, tile_height: 16, columns: 2, rows: 2, count: 4 }, { id: "t", asset_id: "a", tile_width: 16, tile_height: 16, columns: 2, rows: 2, count: 4 }] }, "duplicate_tileset"],
    [{ id: "x", assets: [{ id: "a", src: "s", width: 32, height: 32 }], tilesets: [{ id: "t", asset_id: "a", tile_width: 16, tile_height: 16 }], themes: [{ id: "h", tileset_id: "missing", tiles: { floor: 0, wall: 1 } }] }, "unknown_tileset"],
    [{ id: "x", assets: [{ id: "a", src: "s", width: 32, height: 32 }], tilesets: [{ id: "t", asset_id: "a", tile_width: 16, tile_height: 16 }], themes: [{ id: "h", tileset_id: "t", tiles: { floor: 0, wall: 1 }, fallback: { stroke_width: 0 } }] }, "invalid_theme"]
  ];
  for (const [pack, code] of cases) {
    const s = gm.createSceneArt();
    const r = s.registerPack(pack);
    assert.strictEqual(r.error, code, JSON.stringify(pack) + " got " + JSON.stringify(r));
    assert.strictEqual(s.revision, 0); assert.deepStrictEqual(s.listAssets(), []); assert.deepStrictEqual(s.drainEvents(), []);
  }
});
test("duplicate global ids", () => {
  const s = fresh(); const p2 = basePack(); p2.id = "p2";
  assert.strictEqual(s.registerPack(p2).error, "duplicate_asset");
});
test("pack limits", () => {
  const s = gm.createSceneArt({ max_packs: 1, max_assets: 3, max_tilesets: 1, max_themes: 1 });
  assert.ok(!s.registerPack(basePack()).error);
  const p2 = basePack(); p2.id = "p2"; p2.assets = [{ id: "z", src: "z" }]; p2.tilesets = []; p2.themes = [];
  assert.strictEqual(s.registerPack(p2).error, "registry_limit_reached");
  const s2 = gm.createSceneArt({ max_assets: 2 });
  assert.strictEqual(s2.registerPack(basePack()).error, "registry_limit_reached");
});
test("tileset auto derivation", () => {
  const s = gm.createSceneArt();
  const p = { id: "px", assets: [{ id: "t", src: "t.png", width: 64, height: 48 }], tilesets: [{ id: "auto", asset_id: "t", tile_width: 16, tile_height: 16, margin: 0, spacing: 0, start: 0 }] };
  assert.ok(!s.registerPack(p).error);
  const ts = s.getTileset("auto");
  assert.deepStrictEqual([ts.columns, ts.rows, ts.count], [4, 3, 12]);
});
test("tileset margin spacing and rect errors", () => {
  const s = gm.createSceneArt();
  const p = { id: "px", assets: [{ id: "t", src: "t.png", width: 64, height: 64 }], tilesets: [{ id: "sp", asset_id: "t", tile_width: 16, tile_height: 16, margin: 4, spacing: 2 }] };
  assert.ok(!s.registerPack(p).error);
  const ts = s.getTileset("sp");
  assert.deepStrictEqual([ts.columns, ts.rows, ts.count], [3, 3, 9]);
  assert.deepStrictEqual(s.tileRect("sp", 4), { x: 22, y: 22, width: 16, height: 16 });
  assert.strictEqual(s.tileRect("sp", -1).error, "tile_out_of_range");
  assert.strictEqual(s.tileRect("nope", 0).error, "unknown_tileset");
});
test("tileset start and bounds", () => {
  const s = gm.createSceneArt();
  const p = { id: "px", assets: [{ id: "t", src: "t.png", width: 64, height: 32 }], tilesets: [{ id: "st", asset_id: "t", tile_width: 16, tile_height: 16, columns: 4, rows: 2, start: 2, count: 6 }] };
  assert.ok(!s.registerPack(p).error);
  assert.deepStrictEqual(s.tileRect("st", 0), { x: 32, y: 0, width: 16, height: 16 });
  assert.deepStrictEqual(s.tileRect("st", 2), { x: 0, y: 16, width: 16, height: 16 });
  assert.strictEqual(s.tileRect("st", 6).error, "tile_out_of_range");
});
test("frame out of bounds", () => {
  const s = gm.createSceneArt();
  const p = { id: "px", assets: [{ id: "t", src: "t.png", width: 48, height: 32 }], tilesets: [{ id: "bad", asset_id: "t", tile_width: 16, tile_height: 16, columns: 4, rows: 2, count: 8 }] };
  assert.strictEqual(s.registerPack(p).error, "frame_out_of_bounds");
  assert.strictEqual(s.revision, 0);
});
test("unknown asset size skips bounds", () => {
  const s = gm.createSceneArt();
  const p = { id: "px", assets: [{ id: "t", src: "t.png" }], tilesets: [{ id: "u", asset_id: "t", tile_width: 16, tile_height: 16, columns: 4, count: 100 }] };
  assert.ok(!s.registerPack(p).error);
  assert.strictEqual(s.tileRect("u", 99).width, 16);
});
test("unregister pack", () => {
  const s = fresh();
  assert.ok(!s.bindScene({ scene_id: "r", pack_id: "p1", theme_id: "th" }).error);
  assert.strictEqual(s.unregisterPack("p1").error, "pack_in_use");
  assert.ok(!s.unbindScene("r").error);
  const r = s.unregisterPack("p1");
  assert.deepStrictEqual([r.removed_assets, r.removed_tilesets, r.removed_themes], [3, 1, 1]);
  assert.strictEqual(s.unregisterPack("p1").error, "unknown_pack");
});
test("get list queries and copy isolation", () => {
  const s = fresh();
  assert.strictEqual(s.getPack("none"), null); assert.strictEqual(s.getAsset("none"), null);
  assert.strictEqual(s.getTileset("none"), null); assert.strictEqual(s.getTheme("none"), null);
  const a = s.getAsset("tiles"); a.src = "hacked"; assert.strictEqual(s.getAsset("tiles").src, "tiles.png");
  const p = s.getPack("p1"); p.assets[0].src = "x"; assert.strictEqual(s.getAsset("tiles").src, "tiles.png");
  const t = s.getTheme("th"); t.tile_aliases.floor = 9; assert.strictEqual(s.getTheme("th").tile_aliases.floor, 0);
  assert.strictEqual(s.listPacks().length, 1); assert.strictEqual(s.listAssets().length, 3);
  assert.strictEqual(s.listTilesets().length, 1); assert.strictEqual(s.listThemes().length, 1);
});
test("alias errors", () => {
  for (const aliases of [{ "1": 0 }, { "": 0 }, { a: 99 }, { a: -1 }]) {
    const p = basePack(); p.themes[0].tile_aliases = aliases;
    assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  }
});
test("tiles ref errors", () => {
  let p = basePack(); p.themes[0].tiles = { floor: "nope", wall: 1 };
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  p = basePack(); p.themes[0].tiles = { floor: "7", wall: 1 };
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  p = basePack(); p.themes[0].tiles = { floor: 0, wall: 99 };
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "frame_out_of_bounds");
});
test("background rect fit errors", () => {
  let p = basePack(); p.themes[0].backgrounds[0].fit = "tile";
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  p = basePack(); p.themes[0].backgrounds[0].rect = { x: 0, y: 0, width: 0, height: 10 };
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  p = basePack(); p.themes[0].backgrounds.push({ id: "main", asset_id: "bg" });
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
});
test("decor validation", () => {
  const bads = [
    { id: "x", asset_id: "prop", tileset_id: "ts", x: 0, y: 0 },
    { id: "x", x: 0, y: 0 },
    { id: "x", tileset_id: "ts", x: 0, y: 0 },
    { id: "x", tileset_id: "ts", tile_index: 99, x: 0, y: 0 },
    { id: "x", asset_id: "prop", x: 0, y: 0, anchor: { x: 2, y: 0 } },
    { id: "x", asset_id: "prop", x: 0, y: 0, channel: "other" }
  ];
  for (const d of bads) {
    const p = basePack(); p.themes[0].decorations = { room: [d] };
    const r = gm.createSceneArt().registerPack(p);
    assert.ok(r.error === "invalid_theme" || r.error === "frame_out_of_bounds", JSON.stringify(r));
  }
});
test("decor duplicate and overlay errors", () => {
  let p = basePack(); p.themes[0].decorations.room = [{ id: "x", asset_id: "prop", x: 0, y: 0 }, { id: "x", asset_id: "prop", x: 1, y: 1 }];
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  p = basePack(); p.themes[0].overlays.room = [{ id: "o", x: 0, y: 0, width: 0, height: 10 }];
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
  p = basePack(); p.themes[0].overlays.room = [{ id: "o", x: 0, y: 0, width: 10, height: 10 }, { id: "o", x: 0, y: 0, width: 10, height: 10 }];
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
});
test("auto background id", () => {
  const s = gm.createSceneArt();
  const p = basePack(); p.themes[0].backgrounds = [{ asset_id: "bg" }];
  assert.ok(!s.registerPack(p).error);
  assert.strictEqual(s.getTheme("th").backgrounds[0].id, "bg_0");
});
test("bind rebind unbind and events", () => {
  const s = fresh();
  const r = s.bindScene({ scene_id: "r", pack_id: "p1", theme_id: "th" });
  assert.deepStrictEqual(r, { scene_id: "r", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(s.getSceneBinding("r").theme_id, "th");
  assert.strictEqual(s.bindScene({ scene_id: "r", pack_id: "p1", theme_id: "th" }).error, "scene_already_bound");
  assert.strictEqual(s.bindScene({ scene_id: "x", pack_id: "no", theme_id: "th" }).error, "unknown_pack");
  assert.strictEqual(s.bindScene({ scene_id: "x", pack_id: "p1", theme_id: "no" }).error, "unknown_theme");
  const p2 = basePack(); p2.id = "p2"; p2.assets[0].id = "t2"; p2.assets[1].id = "b2"; p2.assets[2].id = "pr2";
  p2.tilesets[0].id = "ts2"; p2.tilesets[0].asset_id = "t2"; p2.themes[0].id = "th2"; p2.themes[0].tileset_id = "ts2";
  p2.themes[0].backgrounds[0].asset_id = "b2"; p2.themes[0].decorations = {}; p2.themes[0].overlays = {};
  assert.ok(!s.registerPack(p2).error);
  assert.strictEqual(s.bindScene({ scene_id: "x", pack_id: "p1", theme_id: "th2" }).error, "theme_not_in_pack");
  const rr = s.rebindScene("r", { pack_id: "p2", theme_id: "th2" });
  assert.deepStrictEqual(rr, { scene_id: "r", pack_id: "p2", theme_id: "th2", rebound: true });
  assert.strictEqual(s.rebindScene("none", { pack_id: "p1", theme_id: "th" }).error, "unknown_scene_binding");
  const ev = s.drainEvents();
  assert.deepStrictEqual(ev.map(e => e.type), ["pack_registered", "scene_bound", "pack_registered", "scene_bound"]);
  assert.strictEqual(ev[ev.length - 1].payload.rebound, true);
  assert.strictEqual(s.unbindScene("r").unbound, true);
  assert.strictEqual(s.getSceneBinding("r"), null);
  assert.strictEqual(s.unbindScene("r").error, "unknown_scene_binding");
});
test("bind invalid args", () => {
  const s = fresh();
  for (const bad of [null, {}, { scene_id: "r", pack_id: "p1" }, { scene_id: "", pack_id: "p1", theme_id: "th" }, { scene_id: "r", pack_id: "p1", theme_id: "th", x: 1 }]) {
    assert.strictEqual(s.bindScene(bad).error, "invalid_scene_binding");
  }
});
test("unbound placeholder fallback", () => {
  const s = gm.createSceneArt();
  const v = s.buildDrawList(scene("r", 4, 2, 32, [[1, 0], [3, 1]]));
  assert.strictEqual(v.fallback_reason, "placeholder_binding");
  assert.strictEqual(v.pack_id, null); assert.strictEqual(v.theme_id, null);
  assert.deepStrictEqual([v.summary.background_items, v.summary.floor_items, v.summary.obstacle_items, v.summary.fallback_items], [1, 8, 2, 11]);
  assert.strictEqual(v.items[0].id, "bg:fallback");
  assert.strictEqual(v.items[0].fallback.fill, "#0a1222");
  const floors = v.items.filter(x => x.channel === "floor");
  assert.strictEqual(floors[0].id, "floor:0,0"); assert.strictEqual(floors[0].fallback.fill, "#101b2f");
  assert.strictEqual(floors[1].fallback.fill, "#0e182a");
  const walls = v.items.filter(x => x.channel === "obstacle");
  assert.strictEqual(walls[0].id, "wall:1,0"); assert.strictEqual(walls[0].fallback.fill, "#1b2942"); assert.strictEqual(walls[0].fallback.stroke, "#3e577b");
  const ev = s.drainEvents();
  assert.strictEqual(ev.length, 1);
  assert.deepStrictEqual(ev[0], { type: "fallback_used", revision: 0, payload: { scene_id: "r", fallback_reason: "placeholder_binding", fallback_items: 11 } });
  assert.strictEqual(s.revision, 0);
});
test("default tiles blocked and order", () => {
  const s = fresh();
  s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 3, 2, 32, [[1, 0]]));
  assert.strictEqual(v.fallback_reason, null);
  const channels = v.items.map(x => x.channel);
  assert.strictEqual(channels[0], "background");
  assert.deepStrictEqual(v.items.filter(x => x.channel === "floor").map(x => x.id), ["floor:0,0", "floor:2,0", "floor:0,1", "floor:1,1", "floor:2,1"]);
  assert.strictEqual(v.items[v.items.length - 2].id, "wall:1,0");
  assert.deepStrictEqual(v.items[v.items.length - 2].tile, { tx: 1, ty: 0, index: 1 });
  assert.strictEqual(v.items[v.items.length - 1].id, "overlay:tint");
  assert.deepStrictEqual(v.summary, { total_items: 10, background_items: 1, floor_items: 5, floor_decor_items: 2, obstacle_items: 1, overlay_items: 1, lighting_items: 0, auto_tiled_items: 0, animated_items: 0, time: 0, fallback_items: 0, culled_items: 0, visible_rect: null });
  assert.strictEqual(v.module_id, "generic:scene-art");
  assert.strictEqual(v.schema, gm.VIEW_SCHEMA); assert.strictEqual(v.schema_version, 1);
});
test("tile overrides and border", () => {
  const p = basePack();
  p.themes[0].tile_overrides = { "1,1": "cracked", "2,0": null };
  p.themes[0].border = { enabled: true, width: 1, tile: "wall" };
  p.themes[0].decorations = {}; p.themes[0].overlays = {};
  const s2 = gm.createSceneArt(); assert.ok(!s2.registerPack(p).error);
  s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s2.buildDrawList(scene("room", 4, 4, 32, [[2, 2]]));
  const floors = v.items.filter(x => x.channel === "floor");
  const walls = v.items.filter(x => x.channel === "obstacle");
  assert.ok(floors.some(x => x.id === "floor:1,2"));
  assert.ok(!floors.some(x => x.id === "floor:2,0"));
  assert.strictEqual(floors.find(x => x.id === "floor:1,1").tile.index, 2);
  assert.strictEqual(walls.length, 12);
  assert.strictEqual(floors.length, 3);
  assert.strictEqual(walls.filter(x => x.id === "wall:2,2").length, 1);
});
test("explicit tiles flat and 2D priority", () => {
  const p = basePack(); p.themes[0].tile_overrides = { "0,0": "cracked" }; p.themes[0].border = { enabled: true, width: 1, tile: "wall" }; p.themes[0].decorations = {}; p.themes[0].overlays = {};
  const s2 = gm.createSceneArt(); s2.registerPack(p); s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const flat = [0, 1, "empty", null, "cracked", 0];
  const v = s2.buildDrawList(scene("room", 3, 2, 32, [[1, 1]], flat));
  assert.deepStrictEqual(v.items.filter(x => x.channel === "floor").map(x => x.id), ["floor:0,0", "floor:2,1"]);
  assert.deepStrictEqual(v.items.filter(x => x.channel === "obstacle").map(x => x.id), ["wall:1,0", "wall:1,1"]);
  const v2 = s2.buildDrawList(scene("room", 3, 2, 32, [], [[0, 1, "empty"], [null, "cracked", 0]]));
  assert.deepStrictEqual(v2.items.filter(x => x.channel === "floor").map(x => x.id), ["floor:0,0", "floor:1,1", "floor:2,1"]);
});
test("tile out of range cell fallback", () => {
  const p = basePack(); p.themes[0].decorations = {}; p.themes[0].overlays = {};
  const s2 = gm.createSceneArt(); s2.registerPack(p); s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s2.buildDrawList(scene("room", 2, 1, 32, [], [99, "nope"]));
  assert.strictEqual(v.fallback_reason, "tile_out_of_range");
  assert.strictEqual(v.summary.fallback_items, 2);
  assert.ok(v.items.filter(x => x.channel === "floor").every(x => x.fallback_reason === "tile_out_of_range"));
  assert.strictEqual(v.summary.floor_items, 2);
});
test("background fits", () => {
  const cases = [
    ["stretch", [0, 0, 512, 320], null],
    ["cover", [0, -32, 512, 384], [0, 0, 512, 320]],
    ["contain", [42.666667, 0, 426.666667, 320], null],
    ["center", [-64, -80, 640, 480], [0, 0, 512, 320]]
  ];
  for (const [fit, dest, clip] of cases) {
    const p = basePack(); p.themes[0].backgrounds[0].fit = fit;
    const s2 = gm.createSceneArt(); s2.registerPack(p); s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
    const v = s2.buildDrawList(scene("room", 16, 10));
    const bg = v.items[0];
    assert.deepStrictEqual(bg.source_rect, { x: 0, y: 0, width: 640, height: 480 });
    ["x", "y", "width", "height"].forEach((k, i) => almost(bg.dest_rect[k], dest[i], fit + "." + k));
    if (clip === null) assert.strictEqual(bg.clip_rect, null);
    else assert.deepStrictEqual(bg.clip_rect, { x: clip[0], y: clip[1], width: clip[2], height: clip[3] });
  }
});
test("background unknown size degrades stretch", () => {
  const s = gm.createSceneArt();
  const p = basePack(); p.assets[1].width = null; p.assets[1].height = null; p.themes[0].backgrounds[0].fit = "cover";
  s.registerPack(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const bg = s.buildDrawList(scene("room", 2, 2)).items[0];
  assert.strictEqual(bg.source_rect, null); assert.strictEqual(bg.clip_rect, null);
  assert.deepStrictEqual(bg.dest_rect, { x: 0, y: 0, width: 64, height: 64 });
});
test("background rect outside scene error", () => {
  const p = basePack(); p.themes[0].backgrounds[0].rect = { x: 0, y: 0, width: 640, height: 480 };
  const s2 = gm.createSceneArt(); s2.registerPack(p); s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(s2.buildDrawList(scene("room", 8, 6)).error, "invalid_theme");
});
test("decoration anchor sort and source", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 4, 3));
  const decs = v.items.filter(x => x.channel === "floor_decor");
  assert.deepStrictEqual(decs.map(x => x.id), ["decor:b", "decor:a"]);
  assert.deepStrictEqual(decs[0].dest_rect, { x: 50, y: 60, width: 30, height: 20 });
  assert.deepStrictEqual(decs[1].dest_rect, { x: -5, y: 10, width: 30, height: 20 });
  assert.deepStrictEqual(decs[1].source_rect, { x: 0, y: 0, width: 30, height: 20 });
  const p = basePack(); p.themes[0].decorations = { room: [{ id: "tile_prop", tileset_id: "ts", tile_index: 5, x: 0, y: 0, width: 32, height: 32, flip_x: true, opacity: 0.5, tint: "#abc" }] };
  const s2 = gm.createSceneArt(); s2.registerPack(p); s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const d = s2.buildDrawList(scene("room", 2, 2)).items.filter(x => x.channel === "floor_decor")[0];
  assert.deepStrictEqual(d.source_rect, { x: 16, y: 16, width: 16, height: 16 });
  assert.deepStrictEqual(d.dest_rect, { x: -16, y: -16, width: 32, height: 32 });
  assert.strictEqual(d.flip_x, true); assert.strictEqual(d.opacity, 0.5); assert.strictEqual(d.tint, "#abc");
});
test("wildcard decorations and overlays", () => {
  const s = fresh(); s.bindScene({ scene_id: "other", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("other", 4, 3));
  assert.deepStrictEqual(v.items.filter(x => x.channel === "floor_decor").map(x => x.id), ["decor:wide"]);
  assert.deepStrictEqual(v.items.filter(x => x.channel === "overlay").map(x => x.id), []);
});
test("overlay output", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const o = s.buildDrawList(scene("room", 4, 3)).items.filter(x => x.channel === "overlay")[0];
  assert.strictEqual(o.asset_id, null); assert.strictEqual(o.source_rect, null); assert.strictEqual(o.fallback_reason, null);
  assert.strictEqual(o.fallback.type, "rect"); assert.strictEqual(o.fallback.fill, "rgba(1,2,3,0.2)");
  assert.strictEqual(o.fallback.stroke, "#fff"); assert.strictEqual(o.fallback.stroke_width, 2);
});
test("visible rect filter closed intersection", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 8, 6), { visible_rect: { x: 0, y: 0, width: 64, height: 64 } });
  assert.deepStrictEqual(v.summary.visible_rect, { x: 0, y: 0, width: 64, height: 64 });
  assert.strictEqual(v.summary.background_items, 1);
  assert.strictEqual(v.summary.overlay_items, 1);
  assert.strictEqual(v.summary.floor_items, 9);
  assert.ok(v.summary.culled_items > 0);
  assert.ok(v.items.every(x => ["bg:main", "overlay:tint", "decor:a", "decor:b"].includes(x.id) || ["floor", "obstacle"].includes(x.channel)));
  assert.strictEqual(v.summary.total_items, ["background_items", "floor_items", "floor_decor_items", "obstacle_items", "overlay_items"].reduce((s, k) => s + v.summary[k], 0));
});
test("visible rect errors zero side effect", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const base = s.getSummary();
  for (const opts of [{ visible_rect: { x: 0, y: 0, width: 0, height: 10 } }, { visible_rect: { x: 0, y: 0, width: 10 } }, { bad: 1 }, []]) {
    assert.strictEqual(s.buildDrawList(scene("room", 4, 3), opts).error, "invalid_option");
    assert.deepStrictEqual(s.getSummary(), base);
  }
});
test("scene validation", () => {
  const s = gm.createSceneArt();
  const bads = [null, {}, scene("x", 0), scene("x", 1, 1, 0), scene("x", 2, 2, 32, [[2, 0]]), { id: "x", width: 2, height: 2, tile_size: 32, width_px: 999 }, scene("x", 2, 2, 32, [], [0, 1]), scene("x", 2, 2, 32, [], [[0], [0, 1]])];
  for (const sc of bads) assert.strictEqual(s.buildDrawList(sc).error, "invalid_scene", JSON.stringify(sc));
});
test("border too wide invalid scene", () => {
  const p = basePack(); p.themes[0].border = { enabled: true, width: 3, tile: 1 };
  const s = gm.createSceneArt(); s.registerPack(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(s.buildDrawList(scene("room", 4, 4)).error, "invalid_scene");
});
test("missing references fallback reasons", () => {
  let s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  delete s.packs.p1;
  let v = s.buildDrawList(scene("room", 2, 1));
  assert.strictEqual(v.fallback_reason, "missing_pack"); assert.strictEqual(v.summary.fallback_items, 3);
  s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" }); delete s.themes.th;
  assert.strictEqual(s.buildDrawList(scene("room", 2, 1)).fallback_reason, "missing_theme");
  s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" }); delete s.tilesets.ts;
  assert.strictEqual(s.buildDrawList(scene("room", 2, 1)).fallback_reason, "missing_tileset");
  s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" }); delete s.assets.tiles;
  assert.strictEqual(s.buildDrawList(scene("room", 2, 1)).fallback_reason, "missing_asset");
});
test("missing decor asset per item fallback", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  delete s.assets.prop;
  const v = s.buildDrawList(scene("room", 2, 2));
  assert.strictEqual(v.fallback_reason, "missing_asset");
  const decs = v.items.filter(x => x.channel === "floor_decor");
  assert.strictEqual(decs.length, 2); assert.ok(decs.every(x => x.fallback_reason === "missing_asset"));
  assert.strictEqual(v.summary.floor_items, 4);
});
test("fallback event once", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  s.drainEvents();
  s.buildDrawList(scene("room", 2, 1, 32, [], [99, "bad"]));
  const ev = s.drainEvents();
  assert.strictEqual(ev.length, 1); assert.strictEqual(ev[0].type, "fallback_used");
  assert.deepStrictEqual(ev[0].payload, { scene_id: "room", fallback_reason: "tile_out_of_range", fallback_items: 2 });
});
test("build does not mutate inputs", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const sc = scene("room", 3, 2, 32, [[1, 1]], [0, 1, 2, 0, 1, 2]);
  const before = JSON.stringify(sc);
  const v = s.buildDrawList(sc);
  assert.strictEqual(JSON.stringify(sc), before);
  v.items.length = 0; v.summary.floor_items = 999;
  const v2 = s.buildDrawList(sc);
  assert.strictEqual(v2.summary.floor_items, 4); assert.strictEqual(v2.summary.obstacle_items, 2);
});
test("reset runtime and reset", () => {
  const s = fresh(); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  s.buildDrawList(scene("room", 2, 1));
  assert.ok(s.getSummary().last_build !== null);
  s.resetRuntime();
  assert.strictEqual(s.listPacks().length, 1); assert.deepStrictEqual(s.listSceneBindings(), []);
  assert.strictEqual(s.revision, 0); assert.strictEqual(s.getSummary().last_build, null); assert.deepStrictEqual(s.drainEvents(), []);
  s.reset();
  assert.deepStrictEqual(s.listPacks(), []); assert.strictEqual(s.listAssets().length, 0);
});
test("max events drop", () => {
  const s = gm.createSceneArt({ max_events: 2 });
  s.registerPack(basePack());
  s.bindScene({ scene_id: "r1", pack_id: "p1", theme_id: "th" });
  s.bindScene({ scene_id: "r2", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(s.getSummary().dropped_events, 1);
  const ev = s.drainEvents();
  assert.strictEqual(ev.length, 2); assert.strictEqual(ev[0].payload.scene_id, "r1"); assert.strictEqual(ev[1].payload.scene_id, "r2");
  assert.strictEqual(s.getSummary().pending_events, 0);
});
test("demo run stable", () => {
  const d1 = gm.demoRun(), d2 = gm.demoRun();
  assert.deepStrictEqual(d1, d2);
  assert.strictEqual(d1.entry_summary.total_items, 161);
  assert.strictEqual(d1.unbound_summary.total_items, 14);
  assert.strictEqual(d1.elite_overlay[0].id, "overlay:elite_tint");
});
test("error side effect free", () => {
  const s = fresh();
  const rev = s.revision; s.drainEvents();
  assert.strictEqual(s.buildDrawList({}).error, "invalid_scene");
  assert.strictEqual(s.registerPack({ id: "" }).error, "invalid_pack");
  assert.strictEqual(s.revision, rev); assert.deepStrictEqual(s.drainEvents(), []);
});
test("parity with python demo", () => {
  const py = process.env.GM019_PYTHON || "python";
  if (!fs.existsSync(py)) { console.log("  (skip parity: python not found)"); return; }
  const pyFile = path.join(__dirname, "..", "standard", "python", "main.py");
  const out = cp.execFileSync(py, ["-X", "utf8", pyFile, "--demo"], { encoding: "utf8" });
  const pyObj = JSON.parse(out);
  const jsObj = gm.demoRun();
  function diff(a, b, p) {
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9 ? null : p + " " + a + " != " + b;
    if (Array.isArray(a) !== Array.isArray(b)) return p + " array mismatch";
    if (Array.isArray(a)) {
      if (a.length !== b.length) return p + " length " + a.length + " != " + b.length;
      for (let i = 0; i < a.length; i++) { const d = diff(a[i], b[i], p + "[" + i + "]"); if (d) return d; }
      return null;
    }
    if (a && b && typeof a === "object" && typeof b === "object") {
      const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
      if (ka.join(",") !== kb.join(",")) return p + " keys " + ka + " != " + kb;
      for (const k of ka) { const d = diff(a[k], b[k], p + "." + k); if (d) return d; }
      return null;
    }
    return a === b ? null : p + " " + JSON.stringify(a) + " != " + JSON.stringify(b);
  }
  const d = diff(pyObj, jsObj, "root");
  assert.strictEqual(d, null, "parity diff: " + d);
});
test("snake_case and camelCase parity", () => {
  const s = gm.create_scene_art();
  const p = gm.demoPack();
  assert.ok(!s.register_pack(p).error);
  assert.ok(!s.bind_scene({ scene_id: "room_entry", pack_id: "dungeon_stone_cc0", theme_id: "dungeon_stone" }).error);
  const a = s.build_draw_list(gm.demo_scene("room_entry"));
  const b = s.buildDrawList(gm.demoScene("room_entry"));
  assert.strictEqual(a.summary.total_items, 161);
  assert.strictEqual(b.summary.total_items, 161);
  assert.ok(s.get_scene_binding("room_entry"));
  assert.strictEqual(s.list_scene_bindings().length, 1);
  assert.ok(Array.isArray(s.drain_events()));
  assert.strictEqual(s.get_summary().pack_count, 1);
  assert.ok(!s.unbind_scene("room_entry").error);
  assert.strictEqual(s.rebind_scene("room_entry", { pack_id: "dungeon_stone_cc0", theme_id: "dungeon_stone" }).error, "unknown_scene_binding");
});

function animPack() {
  const p = basePack();
  p.tilesets[0].animations = [
    { id: "water", frames: [3, 4, 5], frame_duration: 0.25, loop: true },
    { id: "once", frames: [6, 7], frame_duration: 0.5, loop: false, start: 0 }
  ];
  p.themes[0].tile_aliases.wave = "@water";
  p.themes[0].tile_aliases.once = "@once";
  return p;
}
function byId(v) { const m = {}; for (const x of v.items) m[x.id] = x; return m; }

test("P1 animations validation and alias", () => {
  const s = fresh(animPack());
  assert.strictEqual(s.getTheme("th").tile_aliases.wave, "@water");
  assert.deepStrictEqual(s.getTileset("ts").animations[0].frames, [3, 4, 5]);
  let p = animPack(); p.tilesets[0].animations[0].frames = [3, 99];
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "frame_out_of_bounds");
  p = animPack(); p.tilesets[0].animations[0].frame_duration = 0;
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_tileset");
  p = animPack(); p.tilesets[0].animations.push({ id: "water", frames: [1], frame_duration: 1 });
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_tileset");
  p = animPack(); p.themes[0].tile_aliases.bad = "@nope";
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
});
test("P1 tick and time animation frames", () => {
  const s = fresh(animPack());
  s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const sc = scene("room", 3, 1, 32, [], ["wave", "once", 0]);
  const v0 = s.buildDrawList(sc, { time: 0 });
  const b0 = byId(v0);
  assert.deepStrictEqual(b0["floor:0,0"].tile, { tx: 0, ty: 0, index: 3, animation_id: "water", animation_frame: 0 });
  assert.deepStrictEqual(b0["floor:1,0"].tile, { tx: 1, ty: 0, index: 6, animation_id: "once", animation_frame: 0 });
  assert.strictEqual(v0.summary.animated_items, 2);
  assert.strictEqual(v0.summary.time, 0);
  const v1 = s.buildDrawList(sc, { time: 0.55 }), b1 = byId(v1);
  assert.strictEqual(b1["floor:0,0"].tile.index, 5); assert.strictEqual(b1["floor:0,0"].tile.animation_frame, 2);
  assert.strictEqual(b1["floor:1,0"].tile.index, 7); assert.strictEqual(b1["floor:1,0"].tile.animation_frame, 1);
  const v2 = s.buildDrawList(sc, { time: 10.0 }), b2 = byId(v2);
  assert.strictEqual(b2["floor:0,0"].tile.index, 4); assert.strictEqual(b2["floor:0,0"].tile.animation_frame, 1);
  assert.strictEqual(b2["floor:1,0"].tile.index, 7);
  assert.strictEqual(s.getSummary().animation_time, 0);
  const t0 = s.tick(0.25); assert.strictEqual(t0.ok, true); assert.strictEqual(t0.animation_time, 0.25);
  const rev = s.revision;
  assert.strictEqual(s.tick(-1).error, "invalid_dt"); assert.strictEqual(s.revision, rev);
  assert.strictEqual(byId(s.buildDrawList(sc))["floor:0,0"].tile.index, 4);
  assert.strictEqual(s.buildDrawList(sc, { time: -1 }).error, "invalid_option");
  assert.strictEqual(s.buildDrawList(sc, { parallax_offset: { x: "a", y: 0 } }).error, "invalid_option");
  assert.strictEqual(s.buildDrawList(sc, { unknown: 1 }).error, "invalid_option");
  s.resetRuntime(); assert.strictEqual(s.getSummary().animation_time, 0);
});
test("P1 auto tile rules wang and wall_corner", () => {
  let p = basePack();
  p.themes[0].auto_tile_rules = [{ id: "w", kind: "wang16", target: "wall", tiles: { "2": 5, "8": 6, "0": 7 }, default: 8 }];
  let s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  let v = s.buildDrawList(scene("room", 4, 3, 32, [[1, 1], [2, 1]])), by = byId(v);
  assert.strictEqual(by["wall:1,1"].tile.index, 5);
  assert.strictEqual(by["wall:2,1"].tile.index, 6);
  assert.strictEqual(by["floor:0,0"].tile.index, 0);
  assert.strictEqual(v.summary.auto_tiled_items, 2);
  const v2 = s.buildDrawList(scene("room", 2, 1, 32, [], [1, 1]));
  assert.deepStrictEqual(v2.items.filter(x => x.channel === "obstacle").map(x => x.tile.index), [1, 1]);
  assert.strictEqual(v2.summary.auto_tiled_items, 0);
  let p2 = basePack();
  p2.themes[0].tile_overrides = { "0,0": 4 };
  p2.themes[0].auto_tile_rules = [{ id: "w", kind: "wang16", target: "wall", tiles: { "0": 5 }, default: 7 }];
  s = fresh(p2); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v3 = s.buildDrawList(scene("room", 2, 1, 32, [[1, 0]])), b3 = byId(v3);
  assert.strictEqual(b3["floor:0,0"].tile.index, 4); assert.strictEqual(b3["wall:1,0"].tile.index, 5); assert.strictEqual(v3.summary.auto_tiled_items, 1);
  let p3 = basePack();
  p3.themes[0].auto_tile_rules = [{ id: "f", kind: "wall_corner", target: "floor", tiles: { "15": 9 }, default: 10 }];
  s = fresh(p3); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v4 = s.buildDrawList(scene("room", 3, 3, 32, [])), b4 = byId(v4);
  assert.strictEqual(b4["floor:1,1"].tile.index, 9); assert.strictEqual(b4["floor:0,0"].tile.index, 10); assert.strictEqual(v4.summary.auto_tiled_items, 9);
  let p4 = basePack();
  p4.themes[0].auto_tile_rules = [{ id: "w", kind: "wang16", target: "wall", out_of_bounds_matches: true, tiles: { "15": 11 }, default: 10 }];
  s = fresh(p4); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(byId(s.buildDrawList(scene("room", 1, 1, 32, [[0, 0]])))["wall:0,0"].tile.index, 11);
});
test("P1 auto tile rule validation", () => {
  const badRules = ["x", {}, { id: "a", kind: "bad", tiles: { "0": 1 } }, { id: "a", kind: "wang16", tiles: {} },
    { id: "a", kind: "wang16", tiles: { "16": 1 } }, { id: "a", kind: "wang16", tiles: { "0": 99 } },
    { id: "a", kind: "wang16", tiles: { "0": 1 }, target: "sky" }, { id: "a", kind: "wang16", tiles: { "0": 1 }, out_of_bounds_matches: 1 },
    { id: "a", kind: "wang16", tiles: { "0": 1 }, x: 1 }];
  for (const r of badRules) {
    const p = basePack(); p.themes[0].auto_tile_rules = [r];
    const res = gm.createSceneArt().registerPack(p);
    assert.ok(res.error === "invalid_theme" || res.error === "frame_out_of_bounds", JSON.stringify([r, res]));
  }
  const p = basePack();
  p.themes[0].auto_tile_rules = [{ id: "a", kind: "wang16", tiles: { "0": 1 } }, { id: "a", kind: "wang16", tiles: { "0": 1 } }];
  assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme");
});
test("P1 tile_overrides_by_scene priority", () => {
  const p = basePack();
  p.themes[0].tile_overrides = { "0,0": 2, "3,0": 2 };
  p.themes[0].tile_overrides_by_scene = { "*": { "0,0": 3 }, room: { "0,0": 4, "1,0": null, "2,0": "cracked" } };
  const s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 4, 1, 32, []));
  assert.deepStrictEqual(v.items.filter(x => x.channel === "floor").map(x => x.id), ["floor:0,0", "floor:2,0", "floor:3,0"]);
  const by = byId(v);
  assert.strictEqual(by["floor:0,0"].tile.index, 4); assert.strictEqual(by["floor:2,0"].tile.index, 2); assert.strictEqual(by["floor:3,0"].tile.index, 2);
  s.bindScene({ scene_id: "other", pack_id: "p1", theme_id: "th" });
  const v2 = s.buildDrawList(scene("other", 4, 1, 32, []));
  assert.strictEqual(byId(v2)["floor:0,0"].tile.index, 3);
  assert.strictEqual(s.getTheme("th").tile_overrides_by_scene.room["1,0"], null);
  const v3 = s.buildDrawList(scene("room", 2, 1, 32, [], [7, 8]));
  assert.deepStrictEqual(v3.items.filter(x => x.channel === "floor").map(x => x.tile.index), [7, 8]);
  let pbad = basePack(); pbad.themes[0].tile_overrides_by_scene = { "": { "0,0": 1 } };
  assert.strictEqual(gm.createSceneArt().registerPack(pbad).error, "invalid_theme");
  pbad = basePack(); pbad.themes[0].tile_overrides_by_scene = { room: { bad: 1 } };
  assert.strictEqual(gm.createSceneArt().registerPack(pbad).error, "invalid_theme");
});
test("P1 background repeat modes and offsets", () => {
  const p = basePack();
  p.assets[1] = { id: "bg", src: "bg.png", width: 16, height: 16 };
  p.themes[0].backgrounds = [{ id: "main", asset_id: "bg", fit: "repeat" }];
  let s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 3, 2, 32, [])), bgs = v.items.filter(x => x.channel === "background");
  assert.strictEqual(bgs.length, 24);
  assert.deepStrictEqual(bgs.slice(0, 3).map(x => x.id), ["bg:main#0", "bg:main#1", "bg:main#2"]);
  assert.deepStrictEqual(bgs[0].dest_rect, { x: 0, y: 0, width: 16, height: 16 });
  assert.deepStrictEqual(bgs[0].clip_rect, { x: 0, y: 0, width: 96, height: 64 });
  p.themes[0].backgrounds = [{ id: "main", asset_id: "bg", fit: "repeat_x", rect: { x: 0, y: 0, width: 64, height: 32 } }];
  s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const bx = s.buildDrawList(scene("room", 2, 1, 32, [])).items.filter(x => x.channel === "background");
  assert.strictEqual(bx.length, 2);
  assert.deepStrictEqual(bx[0].dest_rect, { x: 0, y: 0, width: 32, height: 32 });
  assert.strictEqual(bx[1].dest_rect.x, 32);
  p.themes[0].backgrounds = [{ id: "main", asset_id: "bg", fit: "repeat_y", rect: { x: 0, y: 0, width: 32, height: 64 } }];
  s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const by = s.buildDrawList(scene("room", 2, 2, 32, [])).items.filter(x => x.channel === "background");
  assert.strictEqual(by.length, 2); assert.strictEqual(by[0].dest_rect.height, 32); assert.strictEqual(by[1].dest_rect.y, 32);
  p.themes[0].backgrounds = [{ id: "main", asset_id: "bg", fit: "repeat", parallax: { x_factor: 1 } }];
  s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const xr = s.buildDrawList(scene("room", 2, 1, 32, []), { parallax_offset: { x: 10, y: 0 } }).items.filter(x => x.channel === "background");
  assert.strictEqual(xr[0].dest_rect.x, -10); assert.strictEqual(xr[1].dest_rect.x, 6); assert.strictEqual(xr.length, 10);
});
test("P1 nine_slice and parallax background", () => {
  const p = basePack();
  p.assets[1] = { id: "bg", src: "bg.png", width: 32, height: 32 };
  p.themes[0].backgrounds = [{
    id: "main", asset_id: "bg", fit: "nine_slice", rect: { x: 0, y: 0, width: 64, height: 48 },
    nine_slice: { left: 8, top: 8, right: 8, bottom: 8 },
    parallax: { x_factor: 0.5, y_factor: 0.5, scroll_x: 4, scroll_y: 2 }
  }];
  const s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 2, 2, 32, []), { time: 0.5, parallax_offset: { x: 20, y: 10 } });
  const bgs = v.items.filter(x => x.channel === "background");
  assert.strictEqual(bgs.length, 9);
  assert.deepStrictEqual(bgs.map(x => x.id), Array.from({ length: 9 }, (_, i) => "bg:main#" + i));
  assert.deepStrictEqual(bgs[0].source_rect, { x: 0, y: 0, width: 8, height: 8 });
  assert.deepStrictEqual(bgs[1].source_rect, { x: 8, y: 0, width: 16, height: 8 });
  assert.deepStrictEqual(bgs[4].source_rect, { x: 8, y: 8, width: 16, height: 16 });
  assert.deepStrictEqual(bgs[4].dest_rect, { x: -4, y: 2, width: 48, height: 32 });
  assert.deepStrictEqual(bgs[0].clip_rect, { x: 0, y: 0, width: 64, height: 48 });
  assert.strictEqual(v.summary.background_items, 9);
  assert.strictEqual(v.time, 0.5); assert.deepStrictEqual(v.parallax_offset, { x: 20, y: 10 });
  const p2 = basePack();
  p2.assets[1] = { id: "bg", src: "bg.png", width: 32, height: 32 };
  p2.themes[0].backgrounds = [{ id: "main", asset_id: "bg", fit: "nine_slice", rect: { x: 0, y: 0, width: 10, height: 10 }, nine_slice: { left: 8, top: 8, right: 8, bottom: 8 } }];
  const s2 = fresh(p2); s2.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(s2.buildDrawList(scene("room", 1, 1, 32, [])).error, "invalid_theme");
});
test("P1 background validation", () => {
  const bads = [
    { fit: "repeat", parallax: { x: 1 } }, { fit: "repeat", parallax: { x_factor: "a" } },
    { fit: "repeat", nine_slice: { left: 1, top: 1, right: 1, bottom: 1 } }, { fit: "nine_slice" },
    { fit: "nine_slice", nine_slice: { left: 1, top: 1, right: 1 } },
    { fit: "nine_slice", nine_slice: { left: 31, top: 1, right: 1, bottom: 1 } },
    { fit: "nine_slice", nine_slice: { left: -1, top: 1, right: 1, bottom: 1 } }
  ];
  for (const patch of bads) {
    const p = basePack(), b = Object.assign({ id: "main", asset_id: "bg" }, patch);
    if (patch.fit === "nine_slice" && patch.nine_slice) { p.assets[1].width = 32; p.assets[1].height = 32; }
    p.themes[0].backgrounds = [b];
    assert.strictEqual(gm.createSceneArt().registerPack(p).error, "invalid_theme", JSON.stringify(patch));
  }
});
test("P1 lighting masks and fallback", () => {
  const p = basePack();
  p.themes[0].lighting_masks = { room: [
    { id: "lamp", asset_id: "prop", x: 32, y: 32, width: 40, height: 30, kind: "light" },
    { id: "fog", asset_id: "prop", x: 0, y: 0, width: 64, height: 64, kind: "fog", blend: "multiply", always_visible: true, sort_order: 2 }
  ] };
  const s = fresh(p); s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  const v = s.buildDrawList(scene("room", 2, 1, 32, []));
  const lights = v.items.filter(x => x.channel === "lighting");
  assert.strictEqual(lights.length, 2); assert.strictEqual(v.items[v.items.length - 1].channel, "lighting");
  assert.deepStrictEqual(lights.map(x => x.id), ["light:lamp", "light:fog"]);
  const lm = byId(v);
  assert.deepStrictEqual(lm["light:lamp"].mask, { kind: "light", blend: "screen" });
  assert.deepStrictEqual(lm["light:lamp"].dest_rect, { x: 12, y: 17, width: 40, height: 30 });
  assert.deepStrictEqual(lm["light:fog"].mask, { kind: "fog", blend: "multiply" });
  assert.strictEqual(v.summary.lighting_items, 2); assert.strictEqual(v.summary.fallback_items, 0);
  const vc = s.buildDrawList(scene("room", 2, 1, 32, []), { visible_rect: { x: 100, y: 0, width: 32, height: 32 } });
  assert.deepStrictEqual(vc.items.filter(x => x.channel === "lighting").map(x => x.id), ["light:fog"]);
  delete s.assets.prop;
  const vm = s.buildDrawList(scene("room", 2, 1, 32, []));
  const lmf = vm.items.filter(x => x.channel === "lighting");
  assert.strictEqual(vm.fallback_reason, "missing_asset");
  assert.ok(lmf.every(x => x.fallback_reason === "missing_asset" && x.asset_id === null));
  assert.strictEqual(lmf[1].fallback.width, 64);
  const bads = [
    { id: "x", asset_id: "nope", x: 0, y: 0, width: 10, height: 10 },
    { id: "x", asset_id: "prop", x: 0, y: 0, width: 10, height: 10, kind: "bad" },
    { id: "x", asset_id: "prop", x: 0, y: 0, width: 10, height: 10, blend: "bad" },
    { id: "x", asset_id: "prop", x: 0, y: 0, width: 10, height: 10, anchor: { x: 2, y: 0 } }
  ];
  for (const m of bads) {
    const pbad = basePack(); pbad.themes[0].lighting_masks = { room: [m] };
    const res = gm.createSceneArt().registerPack(pbad);
    assert.ok(res.error === "invalid_theme" || res.error === "unknown_asset", JSON.stringify([m, res]));
  }
});
test("P1 theme sets and apply", () => {
  const p = basePack();
  p.themes.push({ id: "th_night", name: "Night", tileset_id: "ts", tiles: { floor: 0, wall: 1 }, backgrounds: [{ id: "main", asset_id: "bg", fit: "cover" }], fallback: { background_fill: "#000000" } });
  p.theme_sets = [{ id: "daynight", name: "昼夜", themes: { day: "th", night: "th_night" } }];
  const s = fresh(p);
  assert.strictEqual(s.getThemeSet("daynight").default, "day");
  assert.strictEqual(s.listThemeSets("p1").length, 1); assert.deepStrictEqual(s.listThemeSets("other"), []);
  assert.deepStrictEqual(s.resolveThemeSet("daynight"), { ok: true, set_id: "daynight", key: "day", theme_id: "th", pack_id: "p1" });
  assert.strictEqual(s.resolveThemeSet("daynight", "night").theme_id, "th_night");
  assert.strictEqual(s.resolveThemeSet("nope").error, "unknown_theme_set");
  assert.strictEqual(s.resolveThemeSet("daynight", "dusk").error, "unknown_theme_key");
  s.bindScene({ scene_id: "room", pack_id: "p1", theme_id: "th" });
  assert.strictEqual(s.applyThemeSet("room", "daynight", "day").changed, false);
  const rev = s.revision;
  const ap = s.applyThemeSet("room", "daynight", "night");
  assert.strictEqual(ap.ok, true); assert.strictEqual(ap.changed, true); assert.strictEqual(ap.theme_id, "th_night"); assert.strictEqual(s.revision, rev + 1);
  assert.strictEqual(s.getSceneBinding("room").theme_id, "th_night");
  const ev = s.drainEvents();
  assert.strictEqual(ev[ev.length - 1].type, "scene_bound"); assert.strictEqual(ev[ev.length - 1].payload.rebound, true);
  assert.strictEqual(s.applyThemeSet("none", "daynight").error, "unknown_scene_binding");
  let p2 = basePack(); p2.theme_sets = [{ id: "x", themes: { a: "nope" } }];
  assert.strictEqual(gm.createSceneArt().registerPack(p2).error, "unknown_theme");
  p2 = basePack(); p2.theme_sets = [{ id: "x", themes: { a: "th" }, default: "b" }];
  assert.strictEqual(gm.createSceneArt().registerPack(p2).error, "invalid_theme_set");
  p2 = basePack(); p2.theme_sets = [{ id: "x", themes: { a: "th" } }, { id: "x", themes: { a: "th" } }];
  assert.strictEqual(gm.createSceneArt().registerPack(p2).error, "duplicate_theme_set");
  s.unbindScene("room");
  assert.ok(!s.unregisterPack("p1").error);
  assert.deepStrictEqual(s.listThemeSets(), []);
});
test("P1 preload plan and summary additions", () => {
  const s = fresh(animPack());
  const pl = s.preloadPlan("p1");
  assert.strictEqual(pl.schema, gm.PRELOAD_SCHEMA); assert.strictEqual(pl.asset_count, 3);
  assert.deepStrictEqual(pl.assets.map(a => a.asset_id), ["tiles", "bg", "prop"]);
  assert.strictEqual(pl.assets[0].src, "tiles.png");
  assert.strictEqual(s.preloadPlan("nope").error, "unknown_pack");
  assert.strictEqual(s.preloadPlan().asset_count, 3);
  assert.strictEqual(s.getSummary().theme_set_count, 0); assert.strictEqual(s.getSummary().animation_time, 0);
});
test("P1 demo run stable", () => {
  const d1 = gm.demoP1Run(), d2 = gm.demoP1Run();
  assert.deepStrictEqual(d1, d2);
  assert.strictEqual(d1.v0_summary.auto_tiled_items, 7);
  assert.strictEqual(d1.v0_summary.animated_items, 2);
  assert.strictEqual(d1.v0_auto_wall.tile.index, 164);
  assert.strictEqual(d1.v1_water.tile.animation_id, "water_flow");
  assert.strictEqual(d1.v1_water.tile.animation_frame, 3);
  assert.strictEqual(d1.resolve_night.theme_id, "dungeon_stone_p1_night");
  assert.strictEqual(d1.apply_night.changed, true);
  assert.strictEqual(d1.v2_summary.lighting_items, 1);
  assert.deepStrictEqual(d1.v2_light.mask, { kind: "fog", blend: "multiply" });
  assert.strictEqual(d1.preload.asset_count, 4);
  assert.strictEqual(d1.tick.animation_time, 0.5);
});
test("P1 parity with python demo-p1", () => {
  const py = process.env.GM019_PYTHON || "python";
  if (!fs.existsSync(py)) { console.log("  (skip parity: python not found)"); return; }
  const pyFile = path.join(__dirname, "..", "standard", "python", "main.py");
  const out = cp.execFileSync(py, ["-X", "utf8", pyFile, "--demo-p1"], { encoding: "utf8" });
  const pyObj = JSON.parse(out), jsObj = gm.demoP1Run();
  function diff(a, b, p) {
    if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= 1e-9 ? null : p + " " + a + " != " + b;
    if (Array.isArray(a) !== Array.isArray(b)) return p + " array mismatch";
    if (Array.isArray(a)) {
      if (a.length !== b.length) return p + " length " + a.length + " != " + b.length;
      for (let i = 0; i < a.length; i++) { const d = diff(a[i], b[i], p + "[" + i + "]"); if (d) return d; }
      return null;
    }
    if (a && b && typeof a === "object" && typeof b === "object") {
      const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
      if (ka.join(",") !== kb.join(",")) return p + " keys " + ka + " != " + kb;
      for (const k of ka) { const d = diff(a[k], b[k], p + "." + k); if (d) return d; }
      return null;
    }
    return a === b ? null : p + " " + JSON.stringify(a) + " != " + JSON.stringify(b);
  }
  const d = diff(pyObj, jsObj, "root");
  assert.strictEqual(d, null, "parity diff: " + d);
});

for (const [name, fn] of tests) {
  try { fn(); passed += 1; console.log("ok " + (passed) + " - " + name); }
  catch (e) { console.error("FAIL - " + name + "\n" + (e && e.stack || e)); process.exitCode = 1; break; }
}
if (!process.exitCode) console.log("\n" + passed + " tests passed (" + tests.length + " total)");