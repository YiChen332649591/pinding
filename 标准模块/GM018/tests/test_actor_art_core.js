#!/usr/bin/env node
/* GM018 角色美术表现 · Node 核心测试 + --parity 双核对拍 */
"use strict";
const assert = require("assert");
const path = require("path");
const cp = require("child_process");
const core = require(path.join(__dirname, "..", "standard", "web", "gm018_actor_art_core.js"));

function baseAsset(extra) {
  return Object.assign({ id: "sheet", src: "assets/sheet.png", width: 64, height: 32 }, extra || {});
}
function baseAppearance(extra) {
  const clips = {
    idle: {
      asset_id: "sheet",
      grid: { frame_width: 16, frame_height: 16, count: 2 },
      fps: 4, loop_mode: "loop", priority: 0, interruptible: true,
      events: [
        { frame: 0, name: "idle_enter" },
        { frame: 1, name: "blink", payload: { deep: true } }
      ]
    },
    walk: {
      asset_id: "sheet",
      frames: [
        { x: 0, y: 0, width: 16, height: 16 },
        { x: 16, y: 0, width: 16, height: 16 }
      ],
      fps: 4, loop_mode: "loop", priority: 10, interruptible: true
    },
    attack: {
      asset_id: "sheet",
      frames: [
        { x: 0, y: 0, width: 16, height: 16 },
        { x: 16, y: 0, width: 16, height: 16 },
        { x: 32, y: 0, width: 16, height: 16 }
      ],
      fps: 10, loop_mode: "once_return", next_state: "idle",
      priority: 20, interruptible: false,
      events: [{ frame: 1, name: "attack_hit_frame", payload: { power: 1 } }]
    },
    hit: {
      asset_id: "sheet", single: true, frame_width: 16, frame_height: 16,
      fps: 2, loop_mode: "once_return", next_state: "idle",
      priority: 30, interruptible: true
    },
    dead: {
      asset_id: "sheet",
      frames: [
        { x: 0, y: 16, width: 16, height: 16 },
        { x: 16, y: 16, width: 16, height: 16 }
      ],
      fps: 2, loop_mode: "once_hold", priority: 100, interruptible: false
    }
  };
  const states = {
    idle: { clip_id: "idle", priority: 0, interruptible: true },
    walk: { clip_id: "walk", priority: 10, interruptible: true },
    attack: { clip_id: "attack", priority: 20, interruptible: false },
    hit: { clip_id: "hit", priority: 30, interruptible: true },
    dead: { clip_id: "dead", priority: 100, interruptible: false, loop_mode: "once_hold" }
  };
  return Object.assign({
    id: "hero", name: "英雄", kind: "player",
    draw_size: { width: 32, height: 32 }, clips: clips, states: states
  }, extra || {});
}
function makeEnv(config) {
  const art = config === undefined ? core.createActorArt() : core.createActorArt(config);
  assert.strictEqual(art.register_asset(baseAsset()).ok, true);
  assert.strictEqual(art.register_appearance(baseAppearance()).ok, true);
  return art;
}
const tests = [];
function test(name, fn) { tests.push([name, fn]); }

test("01 constants & defaults", () => {
  assert.strictEqual(core.MODULE_CODE, "GM018");
  assert.strictEqual(core.MODULE_ID, "generic:actor-art");
  assert.deepStrictEqual(core.PROVIDES, ["actor.art", "actor.art.view"]);
  const art = core.createActorArt();
  assert.strictEqual(art.config.schema, "gameplug.actor_art_config/1.0");
  assert.strictEqual(art.config.max_events, 256);
  assert.strictEqual(art.config.max_actors, 1024);
  assert.strictEqual(art.config.max_registered, 512);
  assert.strictEqual(art.get_view().schema, "gameplug.actor_art_view/1.0");
});

test("02 invalid config", () => {
  [{ bad: 1 }, { schema: "x" }, { max_events: 0 }, { max_actors: true }, { strict_unknown_fields: 1 }].forEach(bad => {
    assert.throws(() => core.createActorArt(bad), e => e instanceof core.ActorArtError && e.code === "invalid_config");
  });
  const art = core.createActorArt({ strict_unknown_fields: false, whatever: 1 });
  assert.strictEqual(art.config.strict_unknown_fields, false);
});

test("03 asset register/get/list deep copy", () => {
  const art = core.createActorArt();
  const res = art.registerAsset(baseAsset({ tags: ["角色"] }));
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.asset.kind, "image");
  assert.strictEqual(res.revision, 1);
  art.get_asset("sheet").width = 999;
  assert.strictEqual(art.get_asset("sheet").width, 64);
  art.listAssets()[0].src = "changed";
  assert.strictEqual(art.get_asset("sheet").src, "assets/sheet.png");
  assert.strictEqual(art.getAsset("missing"), null);
});

test("04 asset validation & duplicate", () => {
  const art = core.createActorArt();
  const bads = [
    {}, { id: "a" }, { id: "a", src: "s", kind: "gif" },
    { id: "a", src: "s", width: 0 }, { id: "a", src: "s", height: -1 },
    { id: "a", src: "s", tags: [1] }, { id: "a", src: "s", meta: { x: NaN } },
    { id: "a", src: "s", unknown: 1 }
  ];
  bads.forEach(bad => {
    const r = art.register_asset(bad);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, "invalid_asset");
  });
  assert.strictEqual(art.register_asset({ id: "a", src: "s" }).ok, true);
  assert.strictEqual(art.register_asset({ id: "a", src: "s2" }).error, "duplicate_asset");
  assert.strictEqual(art.revision, 1);
});

test("05 optional asset dims & single frame_width", () => {
  const art = core.createActorArt();
  assert.strictEqual(art.register_asset({ id: "nodim", src: "x" }).ok, true);
  let r = art.registerAppearance({
    id: "app", clips: { idle: { asset_id: "nodim", grid: { frame_width: 16, frame_height: 16 } } },
    states: { idle: { clip_id: "idle" } }
  });
  assert.strictEqual(r.error, "invalid_clip");
  r = art.registerAppearance({
    id: "app2", clips: { idle: { asset_id: "nodim", single: true, frame_width: 16, frame_height: 16 } },
    states: { idle: { clip_id: "idle" } }
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.appearance.clips.idle.frames[0].width, 16);
});

test("06 dict/list clip forms & duplicate clip", () => {
  const art = makeEnv();
  const app = art.getAppearance("hero");
  assert.strictEqual(app.default_state, "idle");
  assert.deepStrictEqual(Object.keys(app.clips), ["idle", "walk", "attack", "hit", "dead"]);
  assert.strictEqual(app.fallback.fill, "#8a94a6");
  assert.strictEqual(app.fallback.label, "");
  let r = art.registerAppearance({
    id: "list_app", kind: "enemy",
    clips: [{ id: "stand", asset_id: "sheet", single: true }],
    states: { stand: { clip_id: "stand" } }
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.appearance.default_state, "stand");
  r = art.registerAppearance({
    id: "dup", clips: [
      { id: "a", asset_id: "sheet", single: true },
      { id: "a", asset_id: "sheet", single: true }
    ], states: { a: { clip_id: "a" } }
  });
  assert.strictEqual(r.error, "duplicate_clip");
});

test("07 clip validation & bounds", () => {
  const art = core.createActorArt();
  art.register_asset(baseAsset());
  const cases = [
    [{ id: "c", asset_id: "nope", single: true }, "unknown_asset"],
    [{ id: "c", asset_id: "sheet", single: true, frames: [{ width: 1, height: 1 }] }, "invalid_clip"],
    [{ id: "c", asset_id: "sheet", frames: [{ x: 60, y: 0, width: 16, height: 16 }] }, "frame_out_of_bounds"],
    [{ id: "c", asset_id: "sheet", frames: [{ x: 0, y: 0, width: 16, height: 16, duration: 0 }] }, "invalid_clip"],
    [{ id: "c", asset_id: "sheet", grid: { frame_width: 16, frame_height: 16, count: 99 } }, "invalid_clip"],
    [{ id: "c", asset_id: "sheet", grid: { frame_width: 16, frame_height: 16, order: "zigzag" } }, "invalid_clip"],
    [{ id: "c", asset_id: "sheet", frames: [], fps: 4 }, "invalid_clip"],
    [{ id: "c", asset_id: "sheet", frames: [{ x: 0, y: 0, width: 16, height: 16 }], events: [{ frame: 1, name: "x" }] }, "invalid_clip"]
  ];
  cases.forEach(([clip, err]) => {
    const r = art.registerAppearance({ id: "a", clips: { c: clip }, states: { s: { clip_id: "c" } } });
    assert.strictEqual(r.error, err, JSON.stringify(clip));
  });
});

test("08 state map validation", () => {
  const art = core.createActorArt();
  art.register_asset(baseAsset());
  const good = { asset_id: "sheet", single: true };
  const bads = [
    [{ s: { clip_id: "missing" } }, "unknown_clip"],
    [{ s: { clip_id: "c", next_state: "nope" } }, "invalid_state_map"],
    [{ s: { clip_id: "c" }, dead: { clip_id: "c", priority: 50, interruptible: false, loop_mode: "once_hold" } }, "invalid_state_map"],
    [{ s: { clip_id: "c", priority: 101 } }, "invalid_state_map"],
    [{ s: { clip_id: "c", interruptible: 1 } }, "invalid_state_map"]
  ];
  bads.forEach(([states, err], i) => {
    const r = art.registerAppearance({ id: "a" + i, clips: { c: good }, states: states });
    assert.strictEqual(r.error, err);
  });
  const r = art.registerAppearance({ id: "bad_default", clips: { c: good }, states: { s: { clip_id: "c" } }, default_state: "missing" });
  assert.strictEqual(r.error, "invalid_state_map");
});

test("09 grid math row/column major", () => {
  const art = core.createActorArt();
  art.register_asset({ id: "g", src: "g.png", width: 70, height: 40 });
  const r = art.registerAppearance({
    id: "app", clips: {
      row: { asset_id: "g", grid: { frame_width: 16, frame_height: 16, margin: 2, spacing: 2, count: 4 } },
      col: { asset_id: "g", grid: { frame_width: 16, frame_height: 16, margin: 2, spacing: 2, columns: 3, rows: 2, count: 4, order: "column_major", start: 1 } }
    }, states: { row: { clip_id: "row" } }
  });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.appearance.clips.row.frames.slice(0, 4).map(f => [f.x, f.y]), [[2, 2], [20, 2], [38, 2], [2, 20]]);
  assert.deepStrictEqual(r.appearance.clips.col.frames.map(f => [f.x, f.y]), [[2, 20], [20, 2], [20, 20], [38, 2]]);
});

test("10 placeholder/fallback style inheritance & validation", () => {
  const art = makeEnv();
  let r = art.registerAppearance(baseAppearance({ id: "styled", placeholder: { shape: "rect", width: 30, height: 12, fill: "#123456", label: "Z" } }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.appearance.fallback.shape, "rect");
  assert.strictEqual(r.appearance.fallback.fill, "#123456");
  assert.strictEqual(r.appearance.fallback.label, "Z");
  r = art.registerAppearance(baseAppearance({ id: "styled2", placeholder: { fill: "#abcdef" }, fallback: { shape: "circle", fill: "#000000", label: "F" } }));
  assert.strictEqual(r.appearance.fallback.fill, "#000000");
  assert.strictEqual(r.appearance.fallback.label, "F");
  [{ shape: "triangle" }, { radius: 0 }, { opacity: 1.2 }, { stroke: "" }, { fill: "" }].forEach(bad => {
    const rr = art.registerAppearance(baseAppearance({ id: "badstyle", fallback: bad }));
    assert.strictEqual(rr.error, "invalid_appearance");
  });
});

test("11 bind event order & frame0 event", () => {
  const art = makeEnv();
  const r = art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state, "idle");
  const evs = art.drainEvents();
  assert.deepStrictEqual(evs.map(e => e.type), ["actor_bound", "state_changed", "clip_started", "frame_event"]);
  assert.strictEqual(evs[0].payload.placeholder, false);
  assert.strictEqual(evs[1].payload.reason, "initial");
  assert.strictEqual(evs[2].payload.clip_id, "idle");
  assert.strictEqual(evs[3].payload.name, "idle_enter");
  assert.strictEqual(evs[3].revision, r.revision);
});

test("12 placeholder binding", () => {
  const art = makeEnv();
  const r = art.bindActor({ actor_id: "p1", appearance_id: null });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.placeholder, true);
  assert.deepStrictEqual(art.drainEvents().map(e => e.type), ["actor_bound"]);
  assert.strictEqual(art.setState("p1", "idle").error, "unknown_state");
  assert.strictEqual(art.playClip("p1", "idle").error, "unknown_clip");
  const d = art.getDrawList()[0];
  assert.strictEqual(d.fallback_reason, "placeholder_binding");
  assert.strictEqual(d.fallback.label, "p1");
  assert.strictEqual(d.state, null);
  const r2 = art.bindActor({ actor_id: "p2", appearance_id: null, placeholder: { fill: "#ff0000", label: "E" } });
  assert.strictEqual(r2.ok, true);
  const d2 = art.getDrawList().filter(x => x.actor_id === "p2")[0];
  assert.strictEqual(d2.fallback.fill, "#ff0000");
  assert.strictEqual(d2.fallback.label, "E");
});

test("13 bind errors & limits", () => {
  const art = makeEnv();
  assert.strictEqual(art.bindActor({ actor_id: "", appearance_id: "hero" }).error, "invalid_actor");
  assert.strictEqual(art.bindActor({ actor_id: "x", appearance_id: "nope" }).error, "unknown_appearance");
  assert.strictEqual(art.bindActor({ actor_id: "x", appearance_id: "hero", initialState: "nope" }).error, "unknown_state");
  assert.strictEqual(art.bindActor({ actor_id: "x", appearance_id: "hero", bad: 1 }).error, "invalid_actor");
  assert.strictEqual(art.bindActor({ actor_id: "x", appearance_id: "hero", initialState: "walk" }).ok, true);
  assert.strictEqual(art.bindActor({ actor_id: "x", appearance_id: "hero" }).error, "duplicate_actor");
  const small = makeEnv({ max_actors: 1 });
  assert.strictEqual(small.bindActor({ actor_id: "a", appearance_id: "hero" }).ok, true);
  assert.strictEqual(small.bindActor({ actor_id: "b", appearance_id: "hero" }).error, "actor_limit_reached");
});

test("14 unbind & rebind", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.drainEvents();
  art.setTransform("hero", { scale: 2, flip_x: true, opacity: 0.5 });
  let r = art.rebindActor("hero", { appearance_id: "hero", initialState: "walk" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.rebound, true);
  const evs = art.drainEvents();
  assert.deepStrictEqual(evs.map(e => e.type), ["actor_bound", "state_changed", "clip_started"]);
  assert.strictEqual(evs[0].payload.rebound, true);
  assert.strictEqual(evs[1].payload.reason, "rebind");
  let cur = art.getActor("hero");
  assert.strictEqual(cur.state, "walk");
  assert.strictEqual(cur.scale, 1);
  assert.strictEqual(cur.opacity, 1);
  assert.strictEqual(art.rebindActor("hero", { appearance_id: null }).ok, true);
  assert.strictEqual(art.getActor("hero").is_placeholder, true);
  assert.strictEqual(art.rebindActor("missing", { appearance_id: "hero" }).error, "unknown_actor");
  art.drainEvents();
  assert.strictEqual(art.unbindActor("hero").ok, true);
  assert.strictEqual(art.drainEvents()[0].type, "actor_unbound");
  assert.strictEqual(art.unbindActor("hero").error, "unknown_actor");
});

test("15 set_state priority/restart/force", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.drainEvents();
  assert.strictEqual(art.setState("hero", "walk").ok, true);
  assert.strictEqual(art.setState("hero", "attack").ok, true);
  art.drainEvents();
  const rev = art.revision;
  const noop = art.setState("hero", "attack");
  assert.strictEqual(noop.ok, true);
  assert.strictEqual(noop.changed, false);
  assert.strictEqual(art.revision, rev);
  assert.strictEqual(art.drainEvents().length, 0);
  assert.strictEqual(art.setState("hero", "walk").error, "transition_rejected");
  const f = art.setState("hero", "walk", { force: true });
  assert.strictEqual(f.forced, true);
  const evs = art.drainEvents();
  assert.strictEqual(evs[0].payload.forced, true);
  art.setState("hero", "attack", { force: true });
  art.drainEvents();
  const rr = art.setState("hero", "attack", { restart: true, speed: 2 });
  assert.strictEqual(rr.restart, true);
  const evs2 = art.drainEvents();
  assert.strictEqual(evs2[0].payload.reason, "restart");
  assert.strictEqual(evs2[1].payload.restart, true);
  assert.strictEqual(art.getActor("hero").speed, 2);
});

test("16 dead terminal & play_clip protection", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  assert.strictEqual(art.setState("hero", "dead").ok, true);
  assert.strictEqual(art.setState("hero", "idle").error, "actor_dead");
  assert.strictEqual(art.setState("hero", "dead", { restart: true }).error, "actor_dead");
  assert.strictEqual(art.playClip("hero", "idle").error, "actor_dead");
  assert.strictEqual(art.setState("hero", "dead").changed, false);
  assert.strictEqual(art.setState("hero", "idle", { force: true }).ok, true);
});

test("17 play_clip keeps state & frame0 events", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero", initialState: "walk" });
  art.drainEvents();
  const r = art.playClip("hero", "attack", { stateName: "ignored" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state, "walk");
  assert.strictEqual(r.clip_id, "attack");
  const evs = art.drainEvents();
  assert.strictEqual(evs[0].type, "clip_started");
  assert.strictEqual(evs[0].payload.state, "walk");
  assert.strictEqual(art.playClip("hero", "nope").error, "unknown_clip");
  assert.strictEqual(art.playClip("hero", "idle", { bad: 1 }).error, "invalid_option");
});

test("18 tick boundary, loop & large dt", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.drainEvents();
  assert.strictEqual(art.tick(0.25).changed, true);
  let cur = art.getActor("hero");
  assert.strictEqual(cur.frame_index, 1);
  assert.strictEqual(cur.frame_elapsed, 0);
  let evs = art.drainEvents();
  assert.deepStrictEqual(evs.filter(e => e.type === "frame_event").map(e => e.payload.name), ["blink"]);
  art.tick(0.25);
  cur = art.getActor("hero");
  assert.deepStrictEqual([cur.frame_index, cur.frame_elapsed, cur.loop_count], [0, 0, 1]);
  evs = art.drainEvents();
  assert.deepStrictEqual(evs.map(e => e.type), ["clip_looped", "frame_event"]);
  assert.strictEqual(evs[1].payload.name, "idle_enter");
  art.tick(1.1);
  cur = art.getActor("hero");
  assert.strictEqual(cur.loop_count, 3);
  assert.strictEqual(cur.frame_index, 0);
  assert.ok(Math.abs(cur.frame_elapsed - 0.1) < 1e-9);
  assert.ok(Math.abs(cur.elapsed - 1.6) < 1e-9);
});

test("19 once_return auto return with leftover", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.setState("hero", "attack");
  art.drainEvents();
  assert.strictEqual(art.tick(0.45).changed, true);
  const cur = art.getActor("hero");
  assert.strictEqual(cur.state, "idle");
  assert.strictEqual(cur.clip_id, "idle");
  assert.strictEqual(cur.frame_index, 0);
  assert.ok(Math.abs(cur.frame_elapsed - 0.15) < 1e-9);
  const evs = art.drainEvents();
  const types = evs.map(e => e.type);
  const i = types.indexOf("clip_finished");
  assert.ok(i >= 0);
  assert.strictEqual(evs[i].payload.next_state, "idle");
  assert.deepStrictEqual(types.slice(i + 1, i + 4), ["state_changed", "clip_started", "frame_event"]);
  assert.strictEqual(evs[i + 1].payload.reason, "auto_return");
});

test("20 once_hold finishes & stops", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.setState("hero", "dead");
  art.drainEvents();
  art.tick(1.0);
  let cur = art.getActor("hero");
  assert.strictEqual(cur.finished, true);
  assert.strictEqual(cur.frame_index, 1);
  assert.strictEqual(cur.frame_elapsed, 0.5);
  const evs = art.drainEvents();
  assert.deepStrictEqual(evs.map(e => e.type), ["clip_finished"]);
  assert.strictEqual(evs[0].payload.loop_mode, "once_hold");
  const rev = art.revision;
  assert.strictEqual(art.tick(5).changed, false);
  assert.strictEqual(art.revision, rev);
});

test("21 pause/speed0/dt0", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.triggerFlash("hero", { duration: 0.2 });
  art.pauseActor("hero");
  const rev = art.revision;
  assert.strictEqual(art.tick(0.1).changed, false);
  assert.strictEqual(art.revision, rev);
  assert.strictEqual(art.getActor("hero").frame_elapsed, 0);
  assert.notStrictEqual(art.getActor("hero").flash, null);
  assert.strictEqual(art.resumeActor("hero").changed, true);
  assert.strictEqual(art.resumeActor("hero").changed, false);
  art.setSpeed("hero", 0);
  assert.strictEqual(art.tick(0.1).changed, true);
  assert.strictEqual(art.getActor("hero").frame_elapsed, 0);
  assert.ok(Math.abs(art.getActor("hero").flash.elapsed - 0.1) < 1e-9);
  assert.strictEqual(art.setSpeed("hero", -1).error, "invalid_option");
  const tc = art.tick_count;
  assert.strictEqual(art.tick(0).changed, false);
  assert.strictEqual(art.tick_count, tc + 1);
  assert.strictEqual(art.tick(-0.1).error, "invalid_dt");
  assert.strictEqual(art.tick(NaN).error, "invalid_dt");
});

test("22 flash lifecycle & draw", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  const r = art.triggerFlash("hero", { color: "#ffffff", alpha: 0.8, duration: 0.2 });
  assert.strictEqual(r.ok, true);
  art.tick(0.05);
  const d = art.getDrawList()[0];
  assert.strictEqual(d.flash.color, "#ffffff");
  assert.ok(Math.abs(d.flash.strength - 0.75) < 1e-9);
  assert.ok(Math.abs(d.flash.alpha - 0.6) < 1e-9);
  art.tick(0.15);
  assert.strictEqual(art.getActor("hero").flash, null);
  assert.strictEqual(art.clearFlash("hero").changed, false);
  assert.strictEqual(art.triggerFlash("hero", { color: { r: 255 } }).ok, true);
  assert.strictEqual(art.clearFlash("hero").changed, true);
  [{ color: "" }, { color: 123 }, { alpha: 2 }, { alpha: true }, { duration: 0 }, { bad: 1 }].forEach(bad => {
    assert.strictEqual(art.triggerFlash("hero", bad).error, "invalid_option");
  });
});

test("23 transform atomic & draw rect", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  const d0 = art.getDrawList()[0];
  assert.deepStrictEqual(d0.source_rect, { x: 0, y: 0, width: 16, height: 16 });
  assert.deepStrictEqual(d0.dest_size, { width: 32, height: 32 });
  assert.deepStrictEqual(d0.offset, { x: -16, y: -16 });
  assert.strictEqual(d0.rotation, 0);
  assert.strictEqual(d0.visible, true);
  const r = art.setTransform("hero", { scale: 1.5, flip_x: true, opacity: 0.5, tint: { r: 255, g: 0, b: 0 } });
  assert.strictEqual(r.ok, true);
  const d1 = art.getDrawList()[0];
  assert.deepStrictEqual(d1.dest_size, { width: 48, height: 48 });
  assert.deepStrictEqual(d1.offset, { x: -24, y: -24 });
  assert.strictEqual(d1.flip_x, true);
  assert.strictEqual(d1.opacity, 0.5);
  assert.deepStrictEqual(d1.tint, { r: 255, g: 0, b: 0 });
  art.setTransform("hero", { opacity: 0 });
  assert.strictEqual(art.getDrawList()[0].visible, false);
  assert.strictEqual(art.setTransform("hero", { opacity: 0 }).changed, false);
  const before = art.getActor("hero");
  const rev = art.revision;
  [{ scale: 0 }, { flip_x: 1 }, { opacity: 1.2 }, { tint: [1, 2] }, { bad: 1 }, { scale: 2, opacity: -1 }].forEach(bad => {
    assert.strictEqual(art.setTransform("hero", bad).error, "invalid_option");
  });
  assert.deepStrictEqual(art.getActor("hero"), before);
  assert.strictEqual(art.revision, rev);
});

test("24 fallback paths & unregister", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art._assets.delete("sheet");
  let d = art.getDrawList()[0];
  assert.strictEqual(d.fallback_reason, "missing_asset");
  assert.strictEqual(d.asset_id, null);
  assert.strictEqual(d.source_rect, null);
  assert.strictEqual(d.fallback.shape, "circle");
  assert.notStrictEqual(d.state, null);
  // rebuild fresh for public unregister rules
  const art2 = makeEnv();
  art2.bindActor({ actor_id: "hero", appearance_id: "hero" });
  assert.strictEqual(art2.unregisterAsset("sheet").error, "asset_in_use");
  assert.strictEqual(art2.unregisterAppearance("hero").error, "appearance_in_use");
  assert.strictEqual(art2.unregisterAsset("nope").error, "unknown_asset");
  assert.strictEqual(art2.unregisterAppearance("nope").error, "unknown_appearance");
  art2.unbindActor("hero");
  assert.strictEqual(art2.unregisterAppearance("hero").ok, true);
  assert.strictEqual(art2.unregisterAsset("sheet").ok, true);
  const small = core.createActorArt({ max_registered: 1 });
  assert.strictEqual(small.registerAsset(baseAsset()).ok, true);
  assert.strictEqual(small.registerAsset(baseAsset({ id: "two" })).error, "registry_limit_reached");
});

test("25 event queue drop & drain", () => {
  const art = makeEnv({ max_events: 2 });
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  assert.strictEqual(art.dropped_events, 2);
  assert.strictEqual(art.getEventCount(), 2);
  assert.deepStrictEqual(art.drainEvents().map(e => e.type), ["clip_started", "frame_event"]);
  assert.strictEqual(art.getEventCount(), 0);
  assert.deepStrictEqual(art.drainEvents(), []);
});

test("26 summary & view", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.bindActor({ actor_id: "puppet" });
  art.bindActor({ actor_id: "hero2", appearance_id: "hero", initialState: "walk" });
  art.pauseActor("hero2");
  const view = art.getView();
  assert.strictEqual(view.schema, "gameplug.actor_art_view/1.0");
  assert.strictEqual(view.module_id, "generic:actor-art");
  assert.strictEqual(view.actors.length, 3);
  const s = art.getSummary();
  assert.strictEqual(s.registered_assets, 1);
  assert.strictEqual(s.registered_appearances, 1);
  assert.strictEqual(s.bound_actors, 3);
  assert.strictEqual(s.placeholder_actors, 1);
  assert.strictEqual(s.paused_actors, 1);
  assert.deepStrictEqual(s.state_counts, { idle: 1, walk: 1 });
  view.actors[0].state = "mutated";
  assert.strictEqual(art.getActor("hero").state, "idle");
});

test("27 reset_runtime & reset", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.tick(0.3);
  art.resetRuntime();
  assert.deepStrictEqual(art.listActors(), []);
  assert.strictEqual(art.getAsset("sheet").id, "sheet");
  assert.notStrictEqual(art.getAppearance("hero"), null);
  assert.strictEqual(art.revision, 0);
  art.reset();
  assert.strictEqual(art.listAssets().length, 0);
  assert.strictEqual(art.listAppearances().length, 0);
});

test("28 failure zero side effects", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  const rev = art.revision, tc = art.tick_count, snap = art.getActor("hero");
  assert.strictEqual(art.tick(-1).error, "invalid_dt");
  assert.strictEqual(art.tickActor("nope", 0.1).error, "unknown_actor");
  assert.strictEqual(art.setState("hero", "idle", { speed: -1 }).error, "invalid_option");
  assert.strictEqual(art.setTransform("hero", { scale: -1 }).error, "invalid_option");
  assert.strictEqual(art.triggerFlash("hero", { duration: -1 }).error, "invalid_option");
  assert.strictEqual(art.revision, rev);
  assert.strictEqual(art.tick_count, tc);
  assert.deepStrictEqual(art.getActor("hero"), snap);
});

test("29 json compat & deep copy inputs", () => {
  const art = core.createActorArt();
  art.registerAsset(baseAsset());
  assert.strictEqual(art.registerAsset(baseAsset({ id: "nan", meta: { x: Infinity } })).error, "invalid_asset");
  const cyc = {}; cyc.self = cyc;
  assert.strictEqual(art.registerAsset(baseAsset({ id: "cyc", meta: cyc })).error, "invalid_asset");
  const r = art.registerAppearance(baseAppearance({
    id: "badjson",
    clips: { idle: { asset_id: "sheet", single: true, events: [{ frame: 0, name: "e", payload: { x: NaN } }] } },
    states: { idle: { clip_id: "idle" } }
  }));
  assert.strictEqual(r.error, "invalid_clip");
  const art2 = core.createActorArt();
  const asset = baseAsset({ meta: { k: [1] } });
  art2.registerAsset(asset);
  asset.meta.k.push(2);
  assert.deepStrictEqual(art2.getAsset("sheet").meta, { k: [1] });
  const app = baseAppearance();
  art2.registerAppearance(app);
  app.clips.idle.fps = 999;
  assert.strictEqual(art2.getAppearance("hero").clips.idle.fps, 4);
  art2.bindActor({ actor_id: "hero", appearance_id: "hero" });
  const tint = { a: [2] };
  art2.setTransform("hero", { tint: tint });
  tint.a.push(3);
  assert.deepStrictEqual(art2.getActor("hero").tint, { a: [2] });
});

test("30 custom duration + speed and tickActor", () => {
  const art = core.createActorArt();
  art.registerAsset(baseAsset());
  art.registerAppearance({
    id: "custom", clips: {
      c: { asset_id: "sheet", frames: [
        { x: 0, y: 0, width: 16, height: 16, duration: 0.4 },
        { x: 16, y: 0, width: 16, height: 16, duration: 0.1 }
      ], loop_mode: "loop" }
    }, states: { s: { clip_id: "c" } }
  });
  art.bindActor({ actor_id: "a", appearance_id: "custom" });
  art.bindActor({ actor_id: "b", appearance_id: "custom" });
  art.setSpeed("a", 2);
  assert.strictEqual(art.tickActor("a", 0.1).changed, true);
  let cur = art.getActor("a");
  assert.strictEqual(cur.frame_index, 0);
  assert.ok(Math.abs(cur.frame_elapsed - 0.2) < 1e-9);
  assert.strictEqual(art.getActor("b").frame_elapsed, 0);
  assert.strictEqual(art.tickActor("b", 0.1).changed, true);
  assert.strictEqual(art.getActor("b").frame_index, 0);
  art.tickActor("a", 0.1);
  cur = art.getActor("a");
  assert.strictEqual(cur.frame_index, 1);
  assert.strictEqual(cur.frame_elapsed, 0);
});

test("31 interruptible/finished lower priority", () => {
  const art = makeEnv();
  art.bindActor({ actor_id: "hero", appearance_id: "hero" });
  art.setState("hero", "walk");
  assert.strictEqual(art.setState("hero", "idle").ok, true);
  art.setState("hero", "attack");
  art.tick(1.0);
  assert.strictEqual(art.getActor("hero").state, "idle");
  assert.strictEqual(art.setState("hero", "hit").ok, true);
  assert.strictEqual(art.setState("hero", "attack").ok, true);
});

test("32 camelCase aliases & exports", () => {
  const names = ["registerAsset", "getAsset", "listAssets", "unregisterAsset", "registerAppearance", "getAppearance",
    "listAppearances", "unregisterAppearance", "bindActor", "rebindActor", "unbindActor", "listActors", "getActor",
    "setState", "playClip", "tickActor", "pauseActor", "resumeActor", "setSpeed", "setTransform", "triggerFlash",
    "clearFlash", "getDrawList", "getSummary", "getView", "getEventCount", "drainEvents", "resetRuntime"];
  const art = makeEnv();
  names.forEach(n => assert.strictEqual(typeof art[n], "function", n));
  assert.strictEqual(core.create_actor_art, core.createActorArt);
  assert.strictEqual(core.demo_run, core.demoRun);
});

test("33 demo_run sanity", () => {
  const d = core.demoRun();
  const s = d.steps;
  assert.strictEqual(s.bind_hero.ok, true);
  assert.strictEqual(s.move_rejected.error, "transition_rejected");
  assert.strictEqual(s.dead_leave.error, "actor_dead");
  assert.strictEqual(s.play_dead.error, "actor_dead");
  assert.ok(s.events.length > 8);
  assert.ok(s.events.some(e => e.type === "frame_event" && e.payload.name === "attack_hit_frame"));
  assert.strictEqual(s.summary.bound_actors, 2);
});

function approxEqual(a, b, pathStr) {
  if (typeof a === "number" && typeof b === "number") {
    if (Math.abs(a - b) > 1e-9) throw new Error("numeric mismatch at " + pathStr + ": " + a + " vs " + b);
    return;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) throw new Error("array mismatch at " + pathStr);
    for (let i = 0; i < a.length; i++) approxEqual(a[i], b[i], pathStr + "[" + i + "]");
    return;
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    if (JSON.stringify(ka) !== JSON.stringify(kb)) throw new Error("keys mismatch at " + pathStr + ": " + ka + " vs " + kb);
    ka.forEach(k => approxEqual(a[k], b[k], pathStr + "." + k));
    return;
  }
  if (a !== b) throw new Error("value mismatch at " + pathStr + ": " + JSON.stringify(a) + " vs " + JSON.stringify(b));
}

function parity() {
  const pyPath = path.join(__dirname, "..", "standard", "python", "main.py");
  const pyOut = cp.execFileSync("python", [pyPath, "--demo"], { encoding: "utf8" });
  const py = JSON.parse(pyOut);
  const js = core.demoRun();
  approxEqual(py, js, "$");
  console.log("PARITY 1/1 (Python demo_run vs Node demo_run, tol 1e-9) OK");
}

if (process.argv.indexOf("--parity") >= 0) {
  parity();
} else {
  let passed = 0;
  tests.forEach(([name, fn]) => {
    try { fn(); passed += 1; console.log("ok " + name); }
    catch (e) { console.error("FAIL " + name + "\n  " + (e && e.stack || e)); process.exitCode = 1; }
  });
  console.log("Node tests: " + passed + "/" + tests.length);
  if (process.exitCode) process.exit(process.exitCode);
}