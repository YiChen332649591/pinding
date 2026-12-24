#!/usr/bin/env node
/* GM021 角色动作状态机 · Node 单元测试（A1 ~ A12 口径）+ Python/JS 对拍 */
"use strict";
const assert = require("assert");
const path = require("path");
const { execFileSync } = require("child_process");
const core = require(path.join(__dirname, "..", "standard", "web", "gm021_actor_action_core.js"));

let passed = 0, failed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed += 1; console.log("ok - " + name); }
  catch (err) { failed += 1; failures.push([name, err]); console.log("FAIL - " + name + " :: " + (err && err.message)); }
}
function close(a, b, eps) { return Math.abs(a - b) <= (eps === undefined ? 1e-9 : eps); }
function newSys(config) { return config === undefined ? core.create_actor_action_system() : core.create_actor_action_system(config); }
function regDefault(s, opts) {
  const d = core.create_default_action_set(opts === undefined ? undefined : opts);
  const r = s.register_action_set(d);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  return d;
}
function bindDefault(s, actorId, extra) {
  const init = Object.assign({ actor_id: actorId || "hero", action_set_id: "arpg_hero_default" }, extra || {});
  const r = s.bind_actor(init);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  return r;
}
function types(events) { return events.map(e => e.type); }
function customMinimalSet(sid) {
  return {
    id: sid || "mini", default_state: "idle",
    states: [
      { id: "idle", category: "locomotion", loop_mode: "loop", frame_count: 2, fps: 10, priority: 0, interruptible: true, can_move: true, can_turn: true, next_state: null },
      { id: "walk", category: "locomotion", loop_mode: "loop", frame_count: 2, fps: 10, priority: 10, interruptible: true, next_state: null },
      { id: "attack", category: "attack", loop_mode: "once_return", frame_count: 8, fps: 10, priority: 50, interruptible: false, next_state: "idle",
        windows: [
          { tag: "startup", start_frame: 0, end_frame: 2 },
          { tag: "active", start_frame: 2, end_frame: 4 },
          { tag: "recovery", start_frame: 4, end_frame: 8, cancel_into: ["walk", "attack2", "walk"] }
        ] },
      { id: "attack2", category: "attack", loop_mode: "once_return", frame_count: 4, fps: 10, priority: 50, interruptible: false, next_state: "idle",
        windows: [{ tag: "recovery", start_frame: 2, end_frame: 4, cancel_into: ["*"] }] },
      { id: "dodge", category: "other", loop_mode: "once_return", frame_count: 6, fps: 10, priority: 55, interruptible: false, next_state: "idle",
        windows: [{ tag: "invuln", start_frame: 1, end_frame: 3, invulnerable: true }] },
      { id: "hit", category: "reaction", loop_mode: "once_return", frame_count: 2, fps: 10, priority: 70, interruptible: false, next_state: "idle" },
      { id: "dead", category: "dead", loop_mode: "once_hold", frame_count: 2, fps: 10, priority: 100, interruptible: false, next_state: null }
    ]
  };
}
function clone(v) { return JSON.parse(JSON.stringify(v)); }

// ---------------------------------------------------------------- config/registry
test("default_config", () => {
  const s = newSys();
  assert.strictEqual(s.config.schema, core.CONFIG_SCHEMA);
  assert.strictEqual(s.config.max_action_sets, 64);
  assert.strictEqual(s.config.max_actors, 512);
  assert.strictEqual(s.config.max_events, 512);
  assert.strictEqual(s.config.default_fps, 12);
  assert.strictEqual(s.config.default_buffer_seconds, 0.15);
  assert.strictEqual(s.config.max_buffered, 1);
  assert.strictEqual(s.config.strict_unknown_fields, true);
  assert.strictEqual(s.revision, 0);
  assert.strictEqual(s.get_summary().action_sets, 0);
});

test("config_invalid", () => {
  const bad = [[], "x", { schema: "wrong" }, { max_action_sets: 0 }, { max_actors: -1 }, { max_events: 0 },
    { max_buffered: 0 }, { default_fps: 0 }, { default_fps: Infinity }, { default_buffer_seconds: -0.1 },
    { default_buffer_seconds: NaN }, { max_actors: true }, { unknown_key: 1 }, { strict_unknown_fields: "yes" }];
  for (const cfg of bad) {
    let code = null;
    try { newSys(cfg); } catch (e) { code = e.code; }
    assert.strictEqual(code, "invalid_config", JSON.stringify(cfg));
  }
  const s = newSys({ strict_unknown_fields: false, whatever: 1 });
  assert.strictEqual(s.config.strict_unknown_fields, false);
});

test("register_default_and_queries", () => {
  const s = newSys();
  const d = core.create_default_action_set();
  assert.deepStrictEqual(d.states.map(x => x.id), ["idle", "walk", "run", "jump", "attack", "hit", "knockdown", "dead", "getup", "cast", "guard", "dodge", "fall", "land"]);
  const r = s.register_action_set(d);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.revision, 1);
  assert.strictEqual(s.has_action_set("arpg_hero_default"), true);
  assert.strictEqual(s.get_action_set("nope"), null);
  assert.strictEqual(s.list_action_sets()[0].id, "arpg_hero_default");
  const got = s.get_action_set("arpg_hero_default");
  const st = {}; got.states.forEach(x => st[x.id] = x);
  assert.deepStrictEqual([st.idle.frame_count, st.idle.fps, st.idle.loop_mode], [4, 8, "loop"]);
  assert.deepStrictEqual([st.walk.frame_count, st.walk.priority, st.walk.move_speed_scale], [6, 10, 1]);
  assert.deepStrictEqual([st.run.frame_count, st.run.fps, st.run.move_speed_scale], [6, 12, 1.5]);
  assert.strictEqual(st.jump.next_state, "idle"); assert.strictEqual(st.jump.airborne, true);
  assert.deepStrictEqual(st.jump.windows.map(w => w.tag), ["airborne", "landing"]);
  assert.deepStrictEqual(st.attack.windows.map(w => w.tag), ["startup", "hitbox", "active", "recovery"]);
  assert.deepStrictEqual(st.attack.frame_events, [{ frame: 3, name: "attack_swing", payload: {} }]);
  assert.ok(st.hit.priority > st.attack.priority);
  assert.strictEqual(st.knockdown.loop_mode, "once_hold");
  assert.deepStrictEqual(st.knockdown.windows[0].cancel_into, ["getup"]);
  assert.strictEqual(st.dead.loop_mode, "once_hold"); assert.strictEqual(st.dead.next_state, null); assert.strictEqual(st.dead.priority, 100);
  assert.strictEqual(st.getup.windows[0].invulnerable, true);
  assert.strictEqual(st.cast.windows[0].super_armor, true);
  assert.deepStrictEqual(st.dodge.windows[1].cancel_into, ["attack", "walk", "run"]);
  const r2 = s.register_action_set(d);
  assert.strictEqual(r2.error, "action_set_exists"); assert.strictEqual(s.revision, 1);
});

test("default_template_options", () => {
  const d = core.create_default_action_set({ overrides: {
    idle: { priority: 7, frames: [{ duration: 0.1 }, { duration: 0.2 }] },
    attack: { priority: 60, windows: [{ tag: "active", start_frame: 1, end_frame: 3, cancel_into: ["dodge"] }], frame_events: [{ frame: 1, name: "swing" }] }
  } });
  const st = {}; d.states.forEach(x => st[x.id] = x);
  assert.strictEqual(st.idle.frame_count, 2);
  assert.deepStrictEqual(st.idle.frames.map(f => f.duration), [0.1, 0.2]);
  assert.strictEqual(st.idle.priority, 7); assert.strictEqual(st.attack.priority, 60);
  assert.strictEqual(st.attack.windows[0].tag, "active"); assert.strictEqual(st.attack.frame_events[0].name, "swing");
  const d2 = core.create_default_action_set({ exclude: ["getup", "land"] });
  const st2 = {}; d2.states.forEach(x => st2[x.id] = x);
  assert.strictEqual(st2.getup, undefined); assert.deepStrictEqual(st2.knockdown.windows, []);
  const jumpW = {}; st2.jump.windows.forEach(w => jumpW[w.tag] = w);
  assert.deepStrictEqual(jumpW.landing.cancel_into, ["idle"]);
  for (const opts of [{ exclude: ["idle"] }, { include: ["idle"] }, [], { nope: 1 }, { include: ["zzz"] }, { overrides: { zzz: {} } }, { overrides: { idle: [] } }]) {
    let code = null;
    try { core.create_default_action_set(opts); } catch (e) { code = e.code; }
    assert.strictEqual(code, "invalid_argument", JSON.stringify(opts));
  }
  const d3 = core.create_default_action_set({ extra_states: [{ id: "attack2", category: "attack", loop_mode: "once_return", frame_count: 4, fps: 10, priority: 50, next_state: "idle" }] });
  assert.ok(d3.states.some(x => x.id === "attack2"));
});

test("register_validation_errors", () => {
  const s = newSys();
  const base = customMinimalSet();
  const cases = [
    ["not_dict", "invalid_action_set", null],
    ["missing_id", "invalid_action_set", d => delete d.id],
    ["empty_states", "invalid_action_set", d => { d.states = []; }],
    ["unknown_set_key", "invalid_action_set", d => { d.zzz = 1; }],
    ["missing_default", "missing_default_state", d => { d.default_state = "nope"; }],
    ["dup_action", "duplicate_action", d => d.states.push(clone(d.states[0]))],
    ["bad_category", "invalid_action_def", d => { d.states[0].category = "fly"; }],
    ["bad_loop", "invalid_action_def", d => { d.states[0].loop_mode = "pingpong"; }],
    ["fc_zero", "invalid_action_def", d => { d.states[0].frame_count = 0; }],
    ["fc_bool", "invalid_action_def", d => { d.states[0].frame_count = true; }],
    ["fps_zero", "invalid_action_def", d => { d.states[0].fps = 0; }],
    ["frames_empty", "invalid_action_def", d => { d.states[0].frames = []; }],
    ["frame_dur_zero", "invalid_action_def", d => { d.states[0].frames = [{ duration: 0 }]; }],
    ["frames_mismatch", "invalid_action_def", d => { d.states[0].frames = [{ duration: 0.1 }]; }],
    ["priority_neg", "invalid_action_def", d => { d.states[1].priority = -1; }],
    ["priority_float", "invalid_action_def", d => { d.states[1].priority = 1.5; }],
    ["priority_over", "invalid_action_def", d => { d.states[1].priority = 1001; }],
    ["interruptible_nonbool", "invalid_action_def", d => { d.states[0].interruptible = 1; }],
    ["window_range", "invalid_action_def", d => { d.states[2].windows[0].start_frame = 2; }],
    ["window_end_over", "invalid_action_def", d => { d.states[2].windows[0].end_frame = 99; }],
    ["window_tag_empty", "invalid_action_def", d => { d.states[2].windows[0].tag = ""; }],
    ["window_cancel_unknown", "invalid_action_def", d => { d.states[2].windows[0].cancel_into = ["ghost"]; }],
    ["frame_event_oob", "invalid_action_def", d => { d.states[2].frame_events = [{ frame: 8, name: "x" }]; }],
    ["frame_event_noname", "invalid_action_def", d => { d.states[2].frame_events = [{ frame: 1, name: "" }]; }],
    ["next_self", "invalid_action_def", d => { d.states[2].next_state = "attack"; }],
    ["next_unknown", "invalid_action_def", d => { d.states[2].next_state = "ghost"; }],
    ["dead_loop", "invalid_action_def", d => { d.states[6].loop_mode = "once_return"; }],
    ["dead_next", "invalid_action_def", d => { d.states[6].next_state = "idle"; }],
    ["scale_neg", "invalid_action_def", d => { d.states[0].move_speed_scale = -1; }],
    ["unknown_action_key", "invalid_action_def", d => { d.states[0].zzz = 1; }],
    ["tags_nonlist", "invalid_action_def", d => { d.states[0].tags = "x"; }],
    ["meta_nonobj", "invalid_action_def", d => { d.states[0].meta = []; }],
    ["meta_nan", "invalid_action_def", d => { d.states[0].meta = { x: NaN }; }]
  ];
  for (const [name, code, fn] of cases) {
    const rev = s.revision;
    let raw = null;
    if (name !== "not_dict") { raw = clone(base); fn(raw); }
    const r = s.register_action_set(raw);
    assert.strictEqual(r.ok, false, name); assert.strictEqual(r.error, code, name + " " + JSON.stringify(r));
    assert.strictEqual(s.revision, rev, name); assert.strictEqual(s.list_action_sets().length, 0, name);
  }
});

test("register_limits_and_remove", () => {
  const s = newSys({ max_action_sets: 1 });
  const d = core.create_default_action_set();
  assert.strictEqual(s.register_action_set(d).ok, true);
  assert.strictEqual(s.register_action_set(customMinimalSet("mini")).error, "action_set_limit_reached");
  bindDefault(s, "hero");
  assert.strictEqual(s.remove_action_set("arpg_hero_default").error, "action_set_in_use");
  assert.strictEqual(s.unbind_actor("hero").ok, true);
  assert.strictEqual(s.remove_action_set("arpg_hero_default").ok, true);
  assert.strictEqual(s.has_action_set("arpg_hero_default"), false);
  assert.strictEqual(s.remove_action_set("arpg_hero_default").error, "unknown_action_set");
});

test("strict_false_ignores_unknown_action_keys", () => {
  const s = newSys({ strict_unknown_fields: false });
  const d = customMinimalSet();
  d.extra_root = 1; d.states[0].extra_action = { x: 1 };
  d.states[0].windows = [{ tag: "w", start_frame: 0, end_frame: 1, zzz: 1 }];
  const r = s.register_action_set(d);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
});

// ---------------------------------------------------------------- binding/request
function setup() { const s = newSys(); regDefault(s); bindDefault(s, "hero"); return s; }

test("bind_initial_and_errors", () => {
  const s = setup();
  const snap = s.get_snapshot("hero");
  assert.strictEqual(snap.schema, core.VIEW_SCHEMA); assert.strictEqual(snap.module_id, core.MODULE_ID);
  assert.strictEqual(snap.state, "idle"); assert.strictEqual(snap.frame_index, 0); assert.strictEqual(snap.action_elapsed, 0);
  assert.strictEqual(snap.buffer, null); assert.strictEqual(snap.revision, 0); assert.strictEqual(snap.tick_count, 0);
  assert.strictEqual(snap.facing, "right"); assert.strictEqual(snap.frameIndex, 0); assert.strictEqual(snap.actionId, "idle");
  assert.deepStrictEqual(s.drain_events(), []); assert.strictEqual(s.revision, 2);
  const r = s.bind_actor({ actor_id: "mob", action_set_id: "arpg_hero_default", initial_state: "run", facing: "left", meta: { hp: 10 } });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.actor.state, "run"); assert.strictEqual(r.actor.facing, "left");
  assert.deepStrictEqual(r.actor.meta, { hp: 10 }); assert.strictEqual(r.actor.revision, 0); assert.deepStrictEqual(s.drain_events(), []);
  assert.strictEqual(s.bind_actor({ actor_id: "hero", action_set_id: "arpg_hero_default" }).error, "actor_exists");
  assert.strictEqual(s.bind_actor({ actor_id: "x", action_set_id: "nope" }).error, "unknown_action_set");
  assert.strictEqual(s.bind_actor({ actor_id: "x", action_set_id: "arpg_hero_default", initial_state: "fly" }).error, "unknown_state");
  assert.strictEqual(s.bind_actor({ actor_id: "x", action_set_id: "arpg_hero_default", facing: "north" }).error, "invalid_facing");
  assert.strictEqual(s.bind_actor(null).error, "invalid_actor");
  assert.strictEqual(s.bind_actor({ actor_id: "", action_set_id: "arpg_hero_default" }).error, "invalid_actor");
  assert.strictEqual(s.bind_actor({ actor_id: "x", action_set_id: "arpg_hero_default", meta: [] }).error, "invalid_actor");
  assert.strictEqual(s.bind_actor({ actor_id: "x", action_set_id: "arpg_hero_default", zzz: 1 }).error, "invalid_actor");
  const s2 = newSys({ max_actors: 1 }); regDefault(s2); bindDefault(s2, "a");
  assert.strictEqual(s2.bind_actor({ actor_id: "b", action_set_id: "arpg_hero_default" }).error, "actor_limit_reached");
  assert.strictEqual(s.unbind_actor("mob").ok, true);
  assert.strictEqual(s.unbind_actor("mob").error, "unknown_actor");
  assert.strictEqual(s.has_actor("mob"), false); assert.strictEqual(s.get_actor("mob"), null);
  assert.strictEqual(s.get_snapshot("mob").error, "unknown_actor");
  assert.strictEqual(s.is_window_active("mob", "x").ok, false);
});

test("priority_interrupt_chain", () => {
  const s = setup(); s.drain_events();
  let r = s.request_action("hero", "walk", { source: "input" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "interruptible");
  r = s.request_action("hero", "run", { source: "input", facing: "left" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "interruptible"); assert.strictEqual(s.get_snapshot("hero").facing, "left");
  s.drain_events();
  r = s.request_action("hero", "attack", { source: "input" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.state, "attack");
  let ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["action_finished", "state_changed", "action_started", "window_entered"]);
  assert.strictEqual(ev[0].payload.reason, "cancelled"); assert.strictEqual(ev[0].payload.loop, false);
  assert.deepStrictEqual(ev[1].payload, { actor_id: "hero", from: "run", to: "attack", reason: "interruptible" });
  assert.strictEqual(ev[2].payload.source, "input"); assert.deepStrictEqual(ev[3].payload.tags, ["startup"]);
  r = s.request_action("hero", "walk", { source: "input" });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.buffered, true); assert.strictEqual(r.reason, "buffered");
  assert.strictEqual(s.get_snapshot("hero").buffer.target, "walk");
  assert.deepStrictEqual(types(s.drain_events()), ["action_buffered"]);
  r = s.request_action("hero", "hit", { source: "damage" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "reaction");
  ev = s.drain_events(); assert.ok(types(ev).includes("window_exited"));
  assert.deepStrictEqual(ev[types(ev).indexOf("state_changed")].payload, { actor_id: "hero", from: "attack", to: "hit", reason: "reaction" });
  r = s.request_action("hero", "attack", { buffer: false });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.buffered, false); assert.strictEqual(r.reason, "locked"); assert.strictEqual(r.error, "action_locked");
  assert.deepStrictEqual(types(s.drain_events()), ["action_rejected"]);
  r = s.request_action("hero", "hit", { buffer: false });
  assert.strictEqual(r.reason, "same_action");
  s.drain_events();
  r = s.request_action("hero", "hit", { restart: true });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "same_restart"); assert.strictEqual(s.get_snapshot("hero").frame_index, 0);
  ev = s.drain_events();
  assert.deepStrictEqual(types(ev).slice(0, 3), ["action_finished", "state_changed", "action_started"]);
  assert.strictEqual(ev[1].payload.reason, "same_restart"); assert.strictEqual(ev[1].payload.from, "hit");
  r = s.request_action("hero", "walk", { force: true });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "force");
  s.drain_events();
  r = s.request_action("hero", "dead", { source: "damage" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "reaction");
  assert.deepStrictEqual(types(s.drain_events()).slice(0, 3), ["action_finished", "state_changed", "action_started"]);
  s.drain_events();
  r = s.request_action("hero", "idle");
  assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, "actor_dead"); assert.strictEqual(r.error, "actor_dead");
  assert.deepStrictEqual(types(s.drain_events()), ["action_rejected"]);
  assert.strictEqual(s.request_action("hero", "dead", { force: true }).reason, "actor_dead");
  assert.strictEqual(s.force_state("hero", "idle").error, "actor_dead");
  s.drain_events();
  r = s.reset_actor("hero");
  assert.strictEqual(r.ok, true); assert.strictEqual(r.state, "idle");
  ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["state_changed", "action_started"]);
  assert.strictEqual(ev[0].payload.reason, "reset"); assert.strictEqual(ev[1].payload.source, "reset");
});

test("unknown_target_and_options_errors", () => {
  const s = setup(); s.drain_events();
  let r = s.request_action("hero", "nope");
  assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, "unknown_target");
  assert.deepStrictEqual(types(s.drain_events()), ["action_rejected"]);
  r = s.request_action("hero", "walk", { zzz: 1 });
  assert.strictEqual(r.error, "invalid_argument"); assert.strictEqual(r.reason, "invalid_argument");
  assert.strictEqual(s.request_action("hero", "walk", { facing: "north" }).error, "invalid_facing");
  assert.strictEqual(s.request_action("nobody", "walk").error, "unknown_actor");
  assert.strictEqual(s.request_action("hero", "walk", "bad").error, "invalid_argument");
  assert.strictEqual(s.request_action("hero", "walk", { force: 1 }).error, "invalid_argument");
  assert.strictEqual(s.get_snapshot("hero").state, "idle"); assert.strictEqual(s.get_snapshot("hero").revision, 0); assert.strictEqual(s.revision, 2);
});

test("cancel_window_and_targets", () => {
  const s = newSys({ default_buffer_seconds: 0 });
  s.register_action_set(customMinimalSet()); s.bind_actor({ actor_id: "a", action_set_id: "mini" });
  assert.strictEqual(s.request_action("a", "attack").ok, true);
  assert.deepStrictEqual(s.get_cancel_targets("a"), []);
  assert.strictEqual(s.tick("a", 0.2).state, "attack");
  assert.strictEqual(s.get_snapshot("a").frame_index, 2);
  assert.deepStrictEqual(s.get_cancel_targets("a"), []);
  s.tick("a", 0.2);
  let snap = s.get_snapshot("a");
  assert.strictEqual(snap.frame_index, 4); assert.deepStrictEqual(snap.cancel_targets, ["walk", "attack2"]);
  let r = s.request_action("a", "attack2", { source: "input" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "cancel_window");
  s.tick("a", 0.2);
  assert.deepStrictEqual(s.get_cancel_targets("a"), ["*"]);
  assert.ok(s.get_snapshot("a").active_windows.some(w => w.tag === "recovery"));
  r = s.request_action("a", "dodge"); assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "cancel_window");
  r = s.request_action("a", "walk"); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, "locked");
  s.tick("a", 0.1);
  assert.strictEqual(s.is_invulnerable("a"), true); assert.strictEqual(s.is_window_active("a", "invuln"), true);
  assert.strictEqual(s.is_window_active("a", "nope"), false);
  s.tick("a", 0.2); assert.strictEqual(s.is_invulnerable("a"), false);
  assert.strictEqual(s.is_window_active("a", "").error, "invalid_argument");
});

test("invuln_and_super_armor", () => {
  const s = setup(); s.drain_events();
  assert.strictEqual(s.request_action("hero", "cast").ok, true);
  assert.strictEqual(s.has_super_armor("hero"), true); assert.strictEqual(s.is_window_active("hero", "super_armor"), true);
  s.drain_events();
  let r = s.request_action("hero", "hit");
  assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, "super_armor");
  assert.deepStrictEqual(types(s.drain_events()), ["action_rejected"]);
  assert.strictEqual(s.request_action("hero", "knockdown").reason, "super_armor");
  assert.strictEqual(s.request_action("hero", "walk", { buffer: true }).reason, "buffered");
  s.clear_buffer("hero"); s.drain_events();
  r = s.request_action("hero", "dead"); assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "reaction");
  s.reset_actor("hero"); s.drain_events();
  assert.strictEqual(s.request_action("hero", "cast").ok, true);
  assert.strictEqual(s.has_super_armor("hero"), true);
  s.tick("hero", 0.4);
  assert.strictEqual(s.get_snapshot("hero").state, "cast"); assert.strictEqual(s.has_super_armor("hero"), false);
  assert.strictEqual(s.force_state("hero", "hit").ok, true); assert.strictEqual(s.get_snapshot("hero").state, "hit");
  s.reset_actor("hero");
  assert.strictEqual(s.request_action("hero", "dodge").ok, true);
  assert.strictEqual(s.is_invulnerable("hero"), false);
  s.tick("hero", 1.0 / 14.0 + 0.001);
  assert.strictEqual(s.get_snapshot("hero").frame_index, 1); assert.strictEqual(s.is_invulnerable("hero"), true);
  assert.deepStrictEqual(s.get_snapshot("hero").active_windows, [{ tag: "invuln", invulnerable: true, super_armor: false }]);
});

test("knockdown_getup_dead_chain", () => {
  const s = setup(); s.drain_events();
  assert.strictEqual(s.request_action("hero", "knockdown").ok, true);
  assert.deepStrictEqual(s.get_cancel_targets("hero"), ["getup"]);
  assert.strictEqual(s.request_action("hero", "attack", { buffer: false }).reason, "locked");
  let r = s.request_action("hero", "getup");
  assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "cancel_window"); assert.strictEqual(s.is_invulnerable("hero"), true);
  s.drain_events(); s.tick("hero", 5.0 / 12.0 + 0.001);
  let snap = s.get_snapshot("hero"); assert.strictEqual(snap.state, "idle");
  let ev = s.drain_events();
  assert.ok(types(ev).includes("action_finished"));
  assert.strictEqual(ev[types(ev).indexOf("action_finished")].payload.reason, "completed");
  assert.strictEqual(ev[types(ev).indexOf("state_changed")].payload.reason, "auto");
  assert.strictEqual(s.request_action("hero", "knockdown").ok, true);
  s.drain_events();
  snap = s.tick("hero", 0.6);
  assert.strictEqual(snap.state, "knockdown"); assert.strictEqual(snap.completed, true); assert.strictEqual(snap.frame_index, 5);
  assert.ok(close(snap.action_elapsed, 0.6)); assert.ok(close(snap.frame_elapsed, 0.1));
  ev = s.drain_events();
  assert.strictEqual(types(ev).filter(t => t === "frame_changed").length, 5);
  assert.strictEqual(types(ev)[types(ev).length - 1], "action_finished");
  assert.strictEqual(ev[ev.length - 1].payload.reason, "completed");
  const snap2 = s.tick("hero", 0.5);
  assert.strictEqual(snap2.completed, true); assert.ok(close(s.get_snapshot("hero").action_elapsed, 0.6));
  assert.deepStrictEqual(s.drain_events(), []);
  r = s.request_action("hero", "dead"); assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "reaction");
  assert.strictEqual(s.get_snapshot("hero").state, "dead");
});

test("facing_and_move_permissions", () => {
  const s = setup();
  assert.strictEqual(s.request_action("hero", "run").ok, true);
  let snap = s.get_snapshot("hero");
  assert.strictEqual(snap.can_move, true); assert.strictEqual(snap.can_turn, true); assert.strictEqual(snap.move_speed_scale, 1.5);
  const oldRev = s.revision; s.drain_events();
  let r = s.set_facing("hero", "up");
  assert.strictEqual(r.ok, true); assert.strictEqual(r.changed, true); assert.strictEqual(s.revision, oldRev + 1);
  assert.deepStrictEqual(s.drain_events(), []); assert.strictEqual(s.get_snapshot("hero").facing, "up");
  assert.strictEqual(s.set_facing("hero", "north").error, "invalid_facing");
  assert.strictEqual(s.request_action("hero", "attack").ok, true);
  snap = s.get_snapshot("hero"); assert.strictEqual(snap.can_move, false); assert.strictEqual(snap.can_turn, false);
  assert.strictEqual(s.set_facing("hero", "left").error, "action_locked");
  assert.strictEqual(s.set_facing("hero", "left", { force: true }).ok, true);
  assert.strictEqual(s.get_snapshot("hero").facing, "left");
  assert.strictEqual(s.request_action("hero", "attack", { restart: true, facing: "down" }).ok, true);
  assert.strictEqual(s.get_snapshot("hero").facing, "down");
  s.reset_actor("hero");
  assert.strictEqual(s.request_action("hero", "jump").ok, true);
  snap = s.get_snapshot("hero");
  assert.strictEqual(snap.airborne, true); assert.strictEqual(s.is_window_active("hero", "airborne"), true);
  assert.deepStrictEqual(snap.cancel_targets, ["idle", "land"]);
  assert.strictEqual(s.force_state("hero", "land").ok, true);
  assert.strictEqual(s.get_snapshot("hero").state, "land"); assert.strictEqual(s.get_snapshot("hero").airborne, false);
  s.reset_actor("hero"); s.request_action("hero", "jump");
  r = s.request_action("hero", "land"); assert.strictEqual(r.ok, true); assert.strictEqual(r.reason, "cancel_window");
  s.reset_actor("hero"); snap = s.get_snapshot("hero");
  assert.strictEqual(snap.can_move, true); assert.strictEqual(snap.can_turn, true);
});

test("reset_actor_cases", () => {
  const s = setup(); s.drain_events();
  let r = s.reset_actor("hero"); assert.strictEqual(r.ok, true);
  let ev = s.drain_events(); assert.deepStrictEqual(types(ev), ["action_started"]);
  assert.strictEqual(ev[0].payload.source, "reset"); assert.strictEqual(s.get_snapshot("hero").state, "idle");
  assert.strictEqual(s.get_snapshot("hero").tick_count, 0);
  s.request_action("hero", "run"); s.drain_events();
  r = s.reset_actor("hero", "walk"); assert.strictEqual(r.ok, true);
  ev = s.drain_events(); assert.deepStrictEqual(types(ev), ["state_changed", "action_started"]);
  assert.deepStrictEqual(ev[0].payload, { actor_id: "hero", from: "run", to: "walk", reason: "reset" });
  assert.strictEqual(s.reset_actor("hero", "ghost").error, "unknown_state");
  assert.strictEqual(s.reset_actor("nobody").error, "unknown_actor");
});

test("force_state_cases", () => {
  const s = setup(); s.drain_events();
  let r = s.force_state("hero", "run", { facing: "up", source: "script" });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.state, "run"); assert.strictEqual(s.get_snapshot("hero").facing, "up");
  const ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["action_finished", "state_changed", "action_started"]);
  assert.strictEqual(ev[1].payload.reason, "force"); assert.strictEqual(ev[2].payload.source, "script");
  assert.strictEqual(s.force_state("hero", "ghost").error, "unknown_state");
  assert.strictEqual(s.force_state("hero", "idle", { facing: "north" }).error, "invalid_facing");
  assert.strictEqual(s.force_state("hero", "idle", { zzz: 1 }).error, "invalid_argument");
  assert.strictEqual(s.force_state("nobody", "idle").error, "unknown_actor");
});

// ---------------------------------------------------------------- tick/windows/events
function setupTick() { const s = newSys({ default_buffer_seconds: 0.3 }); regDefault(s); bindDefault(s, "hero"); return s; }

test("once_return_full_timeline_and_events", () => {
  const s = setupTick();
  assert.strictEqual(s.request_action("hero", "attack").ok, true); s.drain_events();
  let snap = s.tick("hero", 0.25);
  assert.strictEqual(snap.frame_index, 3); assert.ok(close(snap.frame_elapsed, 0));
  let ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["frame_changed", "frame_changed", "frame_changed", "frame_event", "window_exited", "window_entered"]);
  assert.deepStrictEqual(ev.filter(e => e.type === "frame_changed").map(e => e.payload.to_frame), [1, 2, 3]);
  assert.strictEqual(ev[3].payload.name, "attack_swing");
  assert.deepStrictEqual(ev[4].payload.tags, ["startup"]); assert.deepStrictEqual(ev[5].payload.tags, ["hitbox", "active"]);
  snap = s.tick("hero", 0.25);
  assert.strictEqual(snap.frame_index, 6);
  assert.deepStrictEqual(snap.active_windows, [{ tag: "recovery", invulnerable: false, super_armor: false }]);
  ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["frame_changed", "frame_changed", "window_exited", "window_entered", "frame_changed"]);
  assert.deepStrictEqual(ev.filter(e => e.type === "frame_changed").map(e => e.payload.to_frame), [4, 5, 6]);
  assert.deepStrictEqual(ev[2].payload.tags, ["hitbox", "active"]); assert.deepStrictEqual(ev[3].payload.tags, ["recovery"]);
  const rem = snap.action_duration - snap.action_elapsed; s.drain_events();
  snap = s.tick("hero", rem + 0.05);
  assert.strictEqual(snap.state, "idle"); assert.strictEqual(snap.frame_index, 0); assert.strictEqual(snap.completed, false);
  assert.strictEqual(snap.action_elapsed, 0);
  ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["frame_changed", "window_exited", "action_finished", "state_changed", "action_started"]);
  assert.strictEqual(ev[0].payload.to_frame, 7);
  assert.strictEqual(ev[1].payload.action_id, "attack"); assert.deepStrictEqual(ev[1].payload.tags, ["recovery"]);
  assert.strictEqual(ev[2].payload.reason, "completed"); assert.strictEqual(ev[2].payload.loop, false);
  assert.strictEqual(ev[3].payload.reason, "auto"); assert.strictEqual(ev[3].payload.from, "attack"); assert.strictEqual(ev[3].payload.to, "idle");
  assert.strictEqual(ev[4].payload.source, "auto"); assert.strictEqual(snap.tick_count, 3);
});

test("loop_wrap_and_events", () => {
  const s = setupTick(); s.drain_events();
  let snap = s.tick("hero", 0.5);
  assert.strictEqual(snap.state, "idle"); assert.strictEqual(snap.frame_index, 0); assert.strictEqual(snap.completed, false);
  let ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["frame_changed", "frame_changed", "frame_changed", "frame_changed"]);
  assert.deepStrictEqual(ev.map(e => e.payload.to_frame), [1, 2, 3, 0]);
  snap = s.tick("hero", 0.125); assert.strictEqual(snap.frame_index, 1);
  s.drain_events();
  snap = s.tick("hero", 1.6);
  assert.strictEqual(snap.state, "idle"); assert.strictEqual(snap.completed, false); assert.strictEqual(snap.frame_index, 1);
  assert.ok(close(snap.action_elapsed, 0.225));
  ev = s.drain_events();
  assert.strictEqual(ev.length, 12);
  assert.ok(ev.every(e => e.type === "frame_changed"));
});

test("nonuniform_frames_and_hold", () => {
  const s = newSys({ default_buffer_seconds: 0 });
  const raw = { id: "uneven", default_state: "idle", states: [
    { id: "idle", category: "locomotion", loop_mode: "once_return", frames: [{ duration: 0.1 }, { duration: 0.3 }, { duration: 0.6 }], priority: 0, interruptible: true, next_state: "hold",
      windows: [{ tag: "w0", start_frame: 0, end_frame: 1 }, { tag: "w1", start_frame: 1, end_frame: 3 }, { tag: "w2", start_frame: 2, end_frame: 3, invulnerable: true }],
      frame_events: [{ frame: 1, name: "e1", payload: { k: 1 } }] },
    { id: "hold", category: "other", loop_mode: "once_hold", frames: [{ duration: 0.2 }, { duration: 0.4 }], priority: 10, interruptible: false, next_state: null }
  ] };
  assert.strictEqual(s.register_action_set(raw).ok, true);
  assert.strictEqual(s.bind_actor({ actor_id: "a", action_set_id: "uneven" }).ok, true);
  s.drain_events();
  let snap = s.tick("a", 0.1);
  assert.strictEqual(snap.frame_index, 1); assert.ok(close(snap.frame_elapsed, 0));
  let ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["frame_changed", "frame_event", "window_exited", "window_entered"]);
  assert.deepStrictEqual(ev[1].payload.payload, { k: 1 });
  assert.deepStrictEqual(ev[2].payload.tags, ["w0"]); assert.deepStrictEqual(ev[3].payload.tags, ["w1"]);
  snap = s.tick("a", 0.3); assert.strictEqual(snap.frame_index, 2); assert.strictEqual(snap.invulnerable, true);
  s.drain_events();
  snap = s.tick("a", 0.65);
  assert.strictEqual(snap.state, "hold"); assert.strictEqual(snap.frame_index, 0);
  ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["window_exited", "action_finished", "state_changed", "action_started"]);
  assert.deepStrictEqual(ev[0].payload.tags, ["w1", "w2"]);
  s.drain_events();
  snap = s.tick("a", 0.2); assert.strictEqual(snap.frame_index, 1);
  snap = s.tick("a", 0.4);
  assert.strictEqual(snap.state, "hold"); assert.strictEqual(snap.completed, true); assert.ok(close(snap.action_elapsed, 0.6));
  ev = s.drain_events();
  assert.ok(types(ev).includes("action_finished"));
  snap = s.tick("a", 0.5); assert.deepStrictEqual(s.drain_events(), []); assert.strictEqual(snap.completed, true);
});

test("invalid_dt_and_batch_tick", () => {
  const s = setupTick();
  s.bind_actor({ actor_id: "zoe", action_set_id: "arpg_hero_default", initial_state: "walk" });
  s.bind_actor({ actor_id: "amy", action_set_id: "arpg_hero_default", initial_state: "run" });
  s.drain_events();
  const rev = s.revision;
  for (const bad of [-0.1, NaN, Infinity, -Infinity, 60.001, "0.1", true, null, undefined]) {
    const r = s.tick("hero", bad);
    assert.strictEqual(r.ok, false); assert.strictEqual(r.error, "invalid_dt");
  }
  assert.strictEqual(s.revision, rev); assert.strictEqual(s.list_snapshots()[0].tick_count, 0);
  assert.deepStrictEqual(s.drain_events(), []);
  assert.strictEqual(s.tick("nobody", 0.1).error, "unknown_actor");
  const s2 = newSys(); regDefault(s2); bindDefault(s2, "h");
  assert.strictEqual(s2.tick("h", 60).schema, core.VIEW_SCHEMA);
  s.drain_events();
  const arr = s.tick(0.12);
  assert.ok(Array.isArray(arr));
  assert.deepStrictEqual(arr.map(x => x.actor_id), ["amy", "hero", "zoe"]);
  const ev = s.drain_events();
  assert.ok(ev.length >= 2); assert.deepStrictEqual(arr.map(x => x.tick_count), [1, 1, 1]);
  const s3 = newSys(); assert.deepStrictEqual(s3.tick(0.1), []);
});

test("dt_zero_and_pause", () => {
  const s = setupTick(); s.drain_events();
  let snap = s.tick("hero", 0);
  assert.strictEqual(snap.tick_count, 0); assert.strictEqual(snap.action_elapsed, 0); assert.strictEqual(s.revision, 2);
  assert.deepStrictEqual(s.drain_events(), []);
  let r = s.set_paused("hero", true);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.changed, true);
  const rev = s.revision;
  snap = s.tick("hero", 0.3);
  assert.strictEqual(snap.tick_count, 0); assert.strictEqual(snap.action_elapsed, 0); assert.strictEqual(s.revision, rev);
  assert.strictEqual(s.request_action("hero", "run").ok, true);
  snap = s.tick("hero", 0.3);
  assert.strictEqual(snap.state, "run"); assert.strictEqual(snap.frame_index, 0); assert.strictEqual(snap.action_elapsed, 0);
  assert.strictEqual(s.set_paused("hero", "yes").ok, false);
  r = s.set_paused("hero", false); assert.strictEqual(r.ok, true);
  snap = s.tick("hero", 0.1); assert.strictEqual(snap.frame_index, 1); assert.strictEqual(snap.tick_count, 1);
});

test("input_buffer_expire_replace_consume_clear", () => {
  const s = setupTick();
  assert.strictEqual(s.request_action("hero", "attack").ok, true);
  s.tick("hero", 0.6); s.drain_events();
  let r = s.request_action("hero", "walk", { source: "input" });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.buffered, true); assert.ok(close(r.remaining, 0.3));
  let ev = s.drain_events();
  assert.deepStrictEqual(types(ev), ["action_buffered"]);
  assert.deepStrictEqual(ev[0].payload, { actor_id: "hero", target: "walk", remaining: 0.3, replaced: false });
  let r2 = s.request_action("hero", "run", { source: "input" });
  assert.strictEqual(r2.buffered, true); assert.strictEqual(r2.replaced, true);
  ev = s.drain_events(); assert.strictEqual(ev[0].payload.replaced, true);
  assert.deepStrictEqual(s.get_snapshot("hero").buffer, { target: "run", remaining: 0.3 });
  assert.strictEqual(s.clear_buffer("hero").cleared, true); assert.strictEqual(s.clear_buffer("hero").cleared, false);
  assert.strictEqual(s.get_snapshot("hero").buffer, null);
  r = s.request_action("hero", "walk", { source: "input" }); assert.strictEqual(r.buffered, true); s.drain_events();
  let snap = s.tick("hero", 0.05);
  assert.strictEqual(snap.state, "attack"); assert.ok(close(snap.buffer.remaining, 0.25));
  snap = s.tick("hero", 0.02);
  assert.strictEqual(snap.state, "idle"); assert.ok(snap.buffer !== null); assert.ok(close(snap.buffer.remaining, 0.23));
  s.drain_events();
  snap = s.tick("hero", 0.01);
  assert.strictEqual(snap.state, "walk"); assert.strictEqual(snap.buffer, null); assert.ok(close(snap.action_elapsed, 0.01));
  ev = s.drain_events();
  assert.deepStrictEqual(types(ev).slice(0, 3), ["action_finished", "state_changed", "action_started"]);
  assert.strictEqual(ev[1].payload.reason, "buffered_retry"); assert.strictEqual(ev[2].payload.source, "input"); assert.strictEqual(ev[2].payload.reason, "buffered_retry");
  const s2 = newSys({ default_buffer_seconds: 0.15 }); regDefault(s2); bindDefault(s2, "h");
  s2.request_action("h", "attack"); assert.strictEqual(s2.request_action("h", "walk").buffered, true); s2.drain_events();
  snap = s2.tick("h", 0.15); assert.strictEqual(snap.buffer, null);
  ev = s2.drain_events();
  assert.strictEqual(ev[0].type, "action_buffer_expired");
  assert.deepStrictEqual(ev[0].payload, { actor_id: "h", target: "walk", remaining: 0 });
  const s3 = newSys({ default_buffer_seconds: 0 }); regDefault(s3); bindDefault(s3, "h");
  s3.request_action("h", "attack"); s3.drain_events();
  r = s3.request_action("h", "walk");
  assert.strictEqual(r.ok, false); assert.strictEqual(r.buffered, false); assert.strictEqual(r.reason, "locked");
  assert.deepStrictEqual(types(s3.drain_events()), ["action_rejected"]);
  const s4 = newSys({ default_buffer_seconds: 0.3 }); regDefault(s4); bindDefault(s4, "hero");
  s4.request_action("hero", "attack");
  assert.strictEqual(s4.request_action("hero", "walk", { buffer: false }).reason, "locked");
  assert.strictEqual(s4.request_action("hero", "walk", { buffer: false }).reason, "locked");
  assert.strictEqual(s4.get_snapshot("hero").buffer, null);
  s4.reset_actor("hero"); s4.request_action("hero", "cast");
  r = s4.request_action("hero", "hit"); assert.strictEqual(r.buffered, false); assert.strictEqual(r.reason, "super_armor");
  s4.reset_actor("hero"); s4.request_action("hero", "attack");
  r = s4.request_action("hero", "attack"); assert.strictEqual(r.buffered, false); assert.strictEqual(r.reason, "same_action");
});

test("dt_zero_buffer_retry_without_deduct", () => {
  const s = newSys({ default_buffer_seconds: 10 }); regDefault(s); bindDefault(s, "h");
  assert.strictEqual(s.request_action("h", "attack").ok, true);
  assert.strictEqual(s.request_action("h", "walk").buffered, true);
  s.tick("h", 0.7);
  let snap = s.get_snapshot("h");
  assert.strictEqual(snap.state, "idle"); assert.ok(snap.buffer !== null);
  const remBefore = snap.buffer.remaining; s.drain_events();
  snap = s.tick("h", 0);
  assert.strictEqual(snap.state, "walk"); assert.strictEqual(snap.buffer, null);
  assert.strictEqual(snap.tick_count, 1); assert.strictEqual(snap.action_elapsed, 0);
  const ev = s.drain_events();
  assert.strictEqual(ev[types(ev).indexOf("state_changed")].payload.reason, "buffered_retry");
  assert.ok(remBefore < 10);
});

test("events_bounded_and_deepcopy", () => {
  const s = newSys({ max_events: 2 }); regDefault(s); bindDefault(s, "h");
  s.request_action("h", "attack"); s.tick("h", 0.25);
  assert.strictEqual(s.drain_events().length, 2); assert.ok(s.dropped_events > 0);
  assert.deepStrictEqual(s.drain_events(), []);
  const got = s.get_action_set("arpg_hero_default");
  got.states[0].priority = 999; got.states[0].frames[0].duration = 99;
  const got2 = s.get_action_set("arpg_hero_default");
  assert.strictEqual(got2.states[0].priority, 0); assert.strictEqual(got2.states[0].frames[0].duration, 0.125);
  const snap = s.get_snapshot("h"); snap.meta.hack = 1; snap.active_windows.push({ tag: "x" });
  assert.strictEqual(s.get_snapshot("h").meta.hack, undefined);
  const s2 = newSys(); const d = customMinimalSet(); s2.register_action_set(d);
  d.states[0].priority = 999; assert.strictEqual(s2.get_action_set("mini").states[0].priority, 0);
  s2.bind_actor({ actor_id: "a", action_set_id: "mini" }); s2.request_action("a", "walk");
  const ev1 = s2.drain_events(); ev1.forEach(e => { e.payload.hacked = true; });
  assert.deepStrictEqual(s2.drain_events(), []);
});

test("summary_and_reset", () => {
  const s = setup();
  s.request_action("hero", "walk"); s.tick("hero", 0.1); s.tick("hero", -1);
  const summ = s.get_summary();
  assert.strictEqual(summ.action_sets, 1); assert.strictEqual(summ.action_set_count, 1); assert.strictEqual(summ.actors, 1);
  assert.deepStrictEqual(summ.state_counts, { walk: 1 }); assert.ok(summ.event_count >= 1);
  assert.strictEqual(summ.revision, s.revision); assert.strictEqual(summ.tick_calls, 2); assert.strictEqual(summ.failed_ticks, 1);
  assert.strictEqual(summ.pending_event_count, s._events.length);
  assert.strictEqual(summ.actionSets, 1); assert.strictEqual(summ.pendingEventCount, summ.pending_event_count);
  s.reset_runtime();
  assert.deepStrictEqual(s.list_snapshots(), []); assert.deepStrictEqual(s.drain_events(), []); assert.strictEqual(s.revision, 0);
  assert.strictEqual(s.has_action_set("arpg_hero_default"), true);
  s.reset(); assert.strictEqual(s.has_action_set("arpg_hero_default"), false); assert.strictEqual(s.get_summary().revision, 0);
});

test("revision_semantics", () => {
  const s = setup();
  assert.strictEqual(s.revision, 2); assert.strictEqual(s.get_snapshot("hero").revision, 0);
  let r = s.request_action("hero", "walk"); assert.strictEqual(r.ok, true);
  assert.strictEqual(s.revision, 3); assert.strictEqual(s.get_snapshot("hero").revision, 1);
  s.request_action("hero", "run"); const rev = s.revision; s.request_action("hero", "run");
  assert.strictEqual(s.revision, rev);
  const snap = s.tick("hero", 0.1);
  assert.strictEqual(s.revision, rev + 1); assert.strictEqual(snap.revision, 3); assert.strictEqual(snap.tick_count, 1);
  s.set_facing("hero", "left");
  assert.strictEqual(s.revision, rev + 2); assert.strictEqual(s.get_snapshot("hero").revision, 4);
});

test("camel_aliases", () => {
  const s = setup();
  assert.strictEqual(typeof s.registerActionSet, "function");
  assert.strictEqual(typeof s.requestAction, "function");
  assert.strictEqual(typeof s.getSnapshot, "function");
  assert.strictEqual(typeof s.drainEvents, "function");
  const r = s.requestAction("hero", "attack");
  assert.strictEqual(r.ok, true);
  const snap = s.getSnapshot("hero");
  assert.strictEqual(snap.actionId, "attack"); assert.strictEqual(snap.frameIndex, 0);
  assert.strictEqual(snap.actionDuration, snap.action_duration);
  assert.strictEqual(core.createActorActionSystem, core.create_actor_action_system);
  assert.strictEqual(core.createDefaultActionSet, core.create_default_action_set);
});

test("multi_actor_independent_events_sorted", () => {
  const s = newSys({ default_buffer_seconds: 0.3 }); regDefault(s);
  bindDefault(s, "b"); bindDefault(s, "a");
  s.request_action("b", "attack"); s.request_action("a", "walk");
  s.tick("b", 0.3); s.drain_events();
  let arr = s.tick(0.1);
  assert.deepStrictEqual(arr.map(x => x.actor_id), ["a", "b"]);
  let ev = s.drain_events();
  const aIds = new Set(ev.filter(e => e.type === "frame_changed").map(e => e.actor_id));
  assert.ok(aIds.has("a") && aIds.has("b"));
  const firstA = ev.findIndex(e => e.actor_id === "a");
  let lastB = -1; ev.forEach((e, i) => { if (e.actor_id === "b") lastB = i; });
  assert.ok(firstA < lastB);
  s.unbind_actor("a");
  arr = s.tick(0.05); assert.deepStrictEqual(arr.map(x => x.actor_id), ["b"]);
  s.set_paused("b", true); const snapB = s.get_snapshot("b");
  arr = s.tick(0.05); assert.strictEqual(arr[0].action_elapsed, snapB.action_elapsed);
});

test("demo_run_and_metadata", () => {
  assert.strictEqual(core.MODULE_CODE, "GM021"); assert.strictEqual(core.MODULE_ID, "generic:actor-action");
  assert.strictEqual(core.VERSION, "0.1.0"); assert.deepStrictEqual(core.PROVIDES, ["actor.action", "actor.action.view"]);
  assert.deepStrictEqual(core.REQUIRES, []); assert.strictEqual(core.EVENT_TYPES.length, 10); assert.strictEqual(core.FAIL_REASONS.length, 21);
  const d = core.demo_run();
  assert.strictEqual(d.steps[0].op, "request"); assert.strictEqual(d.register_ok, true);
  assert.strictEqual(d.bind.state, "idle"); assert.ok(d.steps.length > 10);
});

// ---------------------------------------------------------------- parity
function deepCompare(a, b, p) {
  if (typeof a === "number" && typeof b === "number") {
    if (Math.abs(a - b) > 1e-9) throw new Error("num diff " + p + " " + a + " vs " + b);
    return;
  }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    if (a !== b) throw new Error("diff " + p + " " + JSON.stringify(a) + " vs " + JSON.stringify(b));
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) throw new Error("array kind " + p);
  if (Array.isArray(a)) {
    if (a.length !== b.length) throw new Error("len " + p + " " + a.length + " vs " + b.length);
    a.forEach((v, i) => deepCompare(v, b[i], p + "[" + i + "]"));
    return;
  }
  const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
  if (JSON.stringify(ka) !== JSON.stringify(kb)) throw new Error("keys " + p + " " + JSON.stringify(ka) + " vs " + JSON.stringify(kb));
  ka.forEach(k => deepCompare(a[k], b[k], p + "." + k));
}
const parityOnly = process.argv.includes("--parity");
if (!parityOnly) {
  test("demo_parity_python_js", () => {
    const jsDemo = core.demo_run();
    const pyDemo = JSON.parse(execFileSync("python",
      [path.join(__dirname, "..", "standard", "python", "main.py"), "--demo"],
      { encoding: "utf8", env: Object.assign({}, process.env, { PYTHONIOENCODING: "utf8" }) }));
    deepCompare(jsDemo, pyDemo, "demo");
  });
} else {
  test("parity_python_js", () => {
    const jsDemo = core.demo_run();
    const pyDemo = JSON.parse(execFileSync("python",
      [path.join(__dirname, "..", "standard", "python", "main.py"), "--demo"],
      { encoding: "utf8", env: Object.assign({}, process.env, { PYTHONIOENCODING: "utf8" }) }));
    deepCompare(jsDemo, pyDemo, "demo");
  });
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  failures.forEach(([n, e]) => console.error("\n--- " + n + " ---\n" + (e && e.stack || e)));
  process.exit(1);
}