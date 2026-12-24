/*
 * GM020 怪物感知与行为标准包 Node 测试（node:assert + Python/JS demo_run 对拍）
 */
"use strict";
const assert = require("assert");
const path = require("path");
const fs = require("fs");
const { spawnSync } = require("child_process");
const gm = require(path.join(__dirname, "..", "standard", "web", "gm020_enemy_behavior_core.js"));

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (e) {
    failures.push({ name, err: e });
    console.log("FAIL " + name + ": " + (e && e.message));
  }
}
function prof(extra) {
  return Object.assign({
    id: "p1", name: "测试怪", initiative: "active",
    alert_radius: 100.0, chase_radius: 160.0,
    attack_range: 30.0, alert_delay: 0.0, forget_delay: 0.0,
    provoke_on_damage: true, team: "monster",
    patrol: { mode: "none" }
  }, extra || {});
}
function sysWith(profile, config) {
  const s = gm.create_enemy_behavior_system(config);
  const r = s.register_profile(profile || prof());
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  return s;
}
function spawn(s, bid, home, extra) {
  const pid = s.list_profiles()[0].id;
  const init = Object.assign({ id: bid || "m1", profile_id: pid, home: home || { x: 0.0, y: 0.0 } }, extra || {});
  const r = s.create_behavior(init);
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  return r.view;
}

test("01 default config & bad config", () => {
  const s = gm.create_enemy_behavior_system();
  assert.strictEqual(s.config.schema, gm.CONFIG_SCHEMA);
  assert.strictEqual(s.config.max_profiles, 64);
  assert.strictEqual(gm.create_enemy_behavior_system({ max_events: 2 }).config.max_events, 2);
  const cases = [
    [{ schema: "no" }, "schema"], [{ max_profiles: 0 }, "max_profiles"],
    [{ max_behaviors: -1 }, "max_behaviors"], [{ max_events: 1.5 }, "max_events"],
    [{ arrive_epsilon: 0 }, "arrive_epsilon"], [{ zzz: 1 }, "zzz"],
    [{ strict_unknown_fields: "yes" }, "strict_unknown_fields"]
  ];
  for (const [bad, field] of cases) {
    assert.throws(() => gm.create_enemy_behavior_system(bad), (e) => e.code === "invalid_config" && e.field === field);
  }
});

test("02 profile required & enums", () => {
  const s = gm.create_enemy_behavior_system();
  const cases = [
    [null, "profile"], [{ id: "" }, "id"], [prof({ initiative: "neutral" }), "initiative"],
    [prof({ alert_radius: 0 }), "alert_radius"], [prof({ alert_radius: NaN }), "alert_radius"],
    [prof({ chase_radius: 50 }), "chase_radius"], [prof({ leash_radius: 20 }), "leash_radius"],
    [prof({ attack_range: 0 }), "attack_range"], [prof({ alert_delay: -1 }), "alert_delay"],
    [prof({ forget_delay: -0.1 }), "forget_delay"], [prof({ provoke_on_damage: "yes" }), "provoke_on_damage"],
    [prof({ team: 5 }), "team"], [prof({ tags: "x" }), "tags"], [prof({ meta: [] }), "meta"],
    [prof({ zzz: 1 }), "zzz"]
  ];
  for (const [raw, field] of cases) {
    const r = s.register_profile(raw);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, "invalid_profile");
    assert.strictEqual(r.field, field);
  }
});

test("03 patrol validation", () => {
  const s = gm.create_enemy_behavior_system();
  const cases = [
    [{ mode: "zigzag" }, "patrol.mode"], [{ mode: "radius" }, "patrol.radius"],
    [{ mode: "radius", radius: 10, route: [{ x: 0, y: 0 }] }, "patrol.route"],
    [{ mode: "none", radius: 5 }, "patrol.radius"], [{ mode: "none", start_index: 1 }, "patrol.start_index"],
    [{ mode: "route", route: [] }, "patrol.route"],
    [{ mode: "route", route: [{ x: 0, y: 0 }], start_index: 1 }, "patrol.start_index"],
    [{ mode: "route", route: [{ x: 0, y: 0, wait_seconds: -1 }] }, "patrol.route[0].wait_seconds"],
    [{ mode: "route", loop: "forever", route: [{ x: 0, y: 0 }] }, "patrol.loop"],
    [{ mode: "radius", radius: 10, zzz: 1 }, "patrol.zzz"]
  ];
  cases.forEach(([pat, field], i) => {
    const r = s.register_profile(prof({ id: "p" + i, patrol: pat }));
    assert.strictEqual(r.ok, false, JSON.stringify(r));
    assert.strictEqual(r.error, "invalid_profile");
    assert.strictEqual(r.field, field);
  });
});

test("04 profile defaults & limits", () => {
  const s = gm.create_enemy_behavior_system({ max_profiles: 1 });
  const r = s.register_profile(prof({ id: "a", chase_radius: null, alert_radius: 10, patrol: null }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.profile.chase_radius, 15.0);
  assert.strictEqual(r.profile.patrol.mode, "none");
  assert.strictEqual(s.register_profile(prof({ id: "a" })).error, "duplicate_profile");
  assert.strictEqual(s.register_profile(prof({ id: "b" })).error, "profile_limit_reached");
});

test("05 profile crud deep copy", () => {
  const s = sysWith();
  const p = s.get_profile("p1");
  p.alert_radius = 999; p.patrol.mode = "radius";
  assert.strictEqual(s.get_profile("p1").alert_radius, 100.0);
  assert.strictEqual(s.has_profile("nope"), false);
  assert.deepStrictEqual(s.list_profiles().map((x) => x.id), ["p1"]);
  const p2 = s.get_profile("p1"); p2.tags.push("x");
  assert.deepStrictEqual(s.get_profile("p1").tags, []);
});

test("06 behavior init errors", () => {
  const s = sysWith();
  const cases = [
    [null, "invalid_behavior", "init"],
    [{ id: "m1", profile_id: "p1" }, "invalid_behavior", "home"],
    [{ id: "m1", profile_id: "p1", home: { x: 0, y: 0 }, zzz: 1 }, "invalid_behavior", "zzz"],
    [{ id: "m1", profile_id: "p1", home: { x: "0", y: 0 } }, "invalid_position", "home"],
    [{ id: "m1", profile_id: "p1", home: { x: 0, y: 0, z: 1 } }, "invalid_position", "home.z"],
    [{ id: "m1", profile_id: "missing", home: { x: 0, y: 0 } }, "unknown_profile", "profile_id"]
  ];
  for (const [raw, code, field] of cases) {
    const r = s.create_behavior(raw);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, code);
    assert.strictEqual(r.field, field);
  }
});

test("07 behavior dup limit remove", () => {
  const s = sysWith(null, { max_behaviors: 1 });
  const v = spawn(s, "m1", { x: 10, y: 20 }, { position: { x: 12, y: 22 }, meta: { tag: 1 } });
  assert.strictEqual(v.state, "idle");
  assert.deepStrictEqual(v.position, { x: 12.0, y: 22.0 });
  assert.strictEqual(s.create_behavior({ id: "m1", profile_id: "p1", home: { x: 0, y: 0 } }).error, "behavior_exists");
  assert.strictEqual(s.create_behavior({ id: "m2", profile_id: "p1", home: { x: 0, y: 0 } }).error, "behavior_limit_reached");
  assert.strictEqual(s.has_behavior("m1"), true);
  assert.strictEqual(s.remove_behavior("m1").ok, true);
  assert.strictEqual(s.get_behavior("m1"), null);
  assert.strictEqual(s.remove_behavior("m1").error, "unknown_behavior");
});

test("08 initial patrol states", () => {
  const s = sysWith(prof({ id: "none" }));
  const v0 = spawn(s, "m0", { x: 0, y: 0 });
  assert.strictEqual(v0.state, "idle");
  assert.strictEqual(v0.patrol_progress.goal, null);
  assert.strictEqual(s.register_profile(prof({ id: "rad", patrol: { mode: "radius", radius: 50, wait_seconds: 1.0 } })).ok, true);
  const v1 = s.create_behavior({ id: "m1", profile_id: "rad", home: { x: 10, y: 20 } }).view;
  assert.strictEqual(v1.state, "patrol");
  assert.deepStrictEqual(v1.patrol_progress.goal, { x: 60.0, y: 20.0 });
  assert.strictEqual(v1.last_decision.reason, "patrol_move");
  assert.strictEqual(s.register_profile(prof({ id: "route", patrol: { mode: "route", route: [{ x: 1, y: 2 }, { x: 30, y: 40, wait_seconds: 2 }], start_index: 1 } })).ok, true);
  const v2 = s.create_behavior({ id: "m2", profile_id: "route", home: { x: 0, y: 0 } }).view;
  assert.strictEqual(v2.patrol_progress.index, 1);
  assert.deepStrictEqual(v2.patrol_progress.goal, { x: 30.0, y: 40.0 });
  assert.strictEqual(v2.profile.patrol.route[0].wait_seconds, 0.0);
  assert.strictEqual(v2.profile.patrol.route[1].wait_seconds, 2.0);
});

test("09 active alert delay & event order", () => {
  const s = sysWith(prof({ alert_delay: 0.5 }));
  spawn(s, "m1");
  const d1 = s.tick("m1", 0.2, [{ id: "hero", x: 100, y: 0 }]);
  assert.deepStrictEqual([d1.mode, d1.reason, d1.alert_target_id], ["alert", "alert_waiting", "hero"]);
  let ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed", "alerted"]);
  assert.strictEqual(ev[1].payload.will_engage, true);
  assert.deepStrictEqual(ev[0].payload, { from: "idle", to: "alert", reason: "alerted" });
  const d2 = s.tick("m1", 0.2, [{ id: "hero", x: 100, y: 0 }]);
  assert.strictEqual(d2.mode, "alert");
  assert.ok(Math.abs(s.get_view("m1").timers.alert_remaining - 0.3) <= 1e-6);
  const d3 = s.tick("m1", 0.2, [{ id: "hero", x: 100, y: 0 }]);
  assert.strictEqual(d3.mode, "alert");
  assert.ok(Math.abs(s.get_view("m1").timers.alert_remaining - 0.1) <= 1e-6);
  const d4 = s.tick("m1", 0.2, [{ id: "hero", x: 100, y: 0 }]);
  assert.deepStrictEqual([d4.mode, d4.reason, d4.target_id], ["chase", "chase_target", "hero"]);
  ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed", "target_acquired"]);
  assert.deepStrictEqual(ev[0].payload, { from: "alert", to: "chase", reason: "sighted" });
  assert.strictEqual(ev[1].payload.reason, "sighted");
});

test("10 active delay zero same tick", () => {
  const s = sysWith(prof({ alert_delay: 0.0 }));
  spawn(s, "m1");
  const d = s.tick("m1", 0.1, [{ id: "hero", x: 100, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason, d.target_id], ["chase", "chase_target", "hero"]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed", "alerted", "state_changed", "target_acquired"]);
});

test("11 active alert cancel & patrol resume", () => {
  const s = sysWith(prof({ alert_delay: 1.0, patrol: { mode: "radius", radius: 50, wait_seconds: 0.0 } }));
  spawn(s, "m1");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]).mode, "alert");
  s.drain_events();
  const d2 = s.tick("m1", 0.1, [{ id: "hero", x: 500, y: 0 }]);
  assert.deepStrictEqual([d2.mode, d2.reason], ["patrol", "patrol_move"]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed"]);
  assert.strictEqual(ev[0].payload.reason, "alert_lost");
  assert.deepStrictEqual(s.get_view("m1").patrol_progress.goal, { x: 50.0, y: 0.0 });
});

test("12 active alert switch candidate", () => {
  const s = sysWith(prof({ alert_delay: 0.5 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "a", x: 80, y: 0 }]);
  s.drain_events();
  const d = s.tick("m1", 0.1, [{ id: "a", x: 80, y: 0 }, { id: "b", x: 20, y: 0 }]);
  assert.strictEqual(d.alert_target_id, "b");
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["alerted"]);
  assert.strictEqual(ev[0].payload.target_id, "b");
  assert.ok(Math.abs(s.get_view("m1").timers.alert_remaining - 0.4) <= 1e-6);
});

test("13 passive notice delay timeout & dedupe", () => {
  const s = sysWith(prof({ initiative: "passive", alert_delay: 0.5 }));
  spawn(s, "m1");
  const d1 = s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  assert.deepStrictEqual([d1.mode, d1.alert_target_id], ["alert", "hero"]);
  let ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed", "alerted"]);
  assert.strictEqual(ev[1].payload.will_engage, false);
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]).mode, "alert");
  const d3 = s.tick("m1", 0.5, [{ id: "hero", x: 50, y: 0 }]);
  assert.strictEqual(d3.mode, "idle");
  ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed"]);
  assert.strictEqual(ev[0].payload.reason, "alert_timeout");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]).mode, "idle");
  assert.deepStrictEqual(s.drain_events(), []);
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 500, y: 0 }]).mode, "idle");
});

test("14 passive delay zero keeps patrol & emits once", () => {
  const s = sysWith(prof({ initiative: "passive", alert_delay: 0.0, patrol: { mode: "radius", radius: 40, wait_seconds: 0 } }));
  spawn(s, "m1");
  const d = s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason], ["patrol", "patrol_move"]);
  let ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["alerted"]);
  assert.strictEqual(ev[0].payload.will_engage, false);
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  assert.deepStrictEqual(s.drain_events(), []);
  s.tick("m1", 0.1, [{ id: "hero", x: 500, y: 0 }]);
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["alerted"]);
});

test("15 passive never chases by sight", () => {
  const s = sysWith(prof({ initiative: "passive", alert_delay: 0.0, attack_range: 100 }));
  spawn(s, "m1");
  for (let i = 0; i < 5; i++) assert.strictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 5, y: 0 }]).mode, "idle");
  assert.strictEqual(s.get_view("m1").state, "idle");
});

test("16 target filter faction alive self tie", () => {
  const s = sysWith(prof({ team: "monster", alert_delay: 0.0 }));
  spawn(s, "m1");
  const d = s.tick("m1", 0.1, [
    { id: "ally", x: 1, y: 0, team: "monster" },
    { id: "dead", x: 1, y: 0, alive: false },
    { id: "m1", x: 1, y: 0 },
    { id: "far", x: 500, y: 0, team: "hero" }
  ]);
  assert.strictEqual(d.mode, "idle");
  const d2 = s.tick("m1", 0.1, [
    { id: "zeta", x: 30, y: 0, team: "hero" },
    { id: "alpha", x: 0, y: 30, team: "hero" }
  ]);
  assert.strictEqual(d2.target_id, "alpha");
  const s2 = sysWith(prof({ team: "monster", alert_delay: 0.0 }));
  spawn(s2, "m1");
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "neutral", x: 10, y: 0 }]).target_id, "neutral");
});

test("17 team none attacks any faction", () => {
  const s = sysWith(prof({ team: null, alert_delay: 0.0 }));
  spawn(s, "m1");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "x", x: 10, y: 0, team: "monster" }]).target_id, "x");
});

test("18 chase attack range & move goal", () => {
  const s = sysWith(prof({ alert_delay: 0.0, attack_range: 30 }));
  spawn(s, "m1");
  const d = s.tick("m1", 0.1, [{ id: "hero", x: 100, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason, d.move_goal, d.in_attack_range], ["chase", "chase_target", { x: 100.0, y: 0.0 }, false]);
  assert.strictEqual(d.distance_to_target, 100.0);
  s.drain_events();
  s.set_position("m1", { x: 80, y: 0 });
  const d2 = s.tick("m1", 0.1, [{ id: "hero", x: 100, y: 0 }]);
  assert.deepStrictEqual([d2.mode, d2.reason, d2.move_goal, d2.in_attack_range], ["chase", "in_attack_range", null, true]);
  assert.strictEqual(d2.distance_to_target, 20.0);
});

test("19 chase out of range grace recover", () => {
  const s = sysWith(prof({ alert_delay: 0.0, chase_radius: 100, forget_delay: 0.5, attack_range: 20 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.drain_events();
  s.set_position("m1", { x: 20, y: 0 });
  const d = s.tick("m1", 0.2, [{ id: "hero", x: 200, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason, d.target_id], ["chase", "target_lost_wait", "hero"]);
  assert.deepStrictEqual(d.move_goal, { x: 200.0, y: 0.0 });
  assert.ok(Math.abs(s.get_view("m1").timers.lost_elapsed - 0.2) <= 1e-6);
  s.drain_events();
  s.set_position("m1", { x: 130, y: 0 });
  const d2 = s.tick("m1", 0.1, [{ id: "hero", x: 200, y: 0 }]);
  assert.strictEqual(d2.reason, "chase_target");
  assert.strictEqual(s.get_view("m1").timers.lost_elapsed, 0.0);
  assert.deepStrictEqual(s.drain_events(), []);
});

test("20 chase forget timeout out of range", () => {
  const s = sysWith(prof({ alert_delay: 0.0, chase_radius: 100, forget_delay: 0.5 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.drain_events();
  assert.strictEqual(s.tick("m1", 0.2, [{ id: "hero", x: 150, y: 0 }]).reason, "target_lost_wait");
  const d = s.tick("m1", 0.3, [{ id: "hero", x: 150, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason], ["return", "return_home"]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["target_lost", "state_changed", "return_started"]);
  assert.strictEqual(ev[0].payload.reason, "out_of_chase_range");
  assert.strictEqual(ev[2].payload.reason, "out_of_chase_range");
});

test("21 chase missing target grace & timeout", () => {
  const s = sysWith(prof({ alert_delay: 0.0, forget_delay: 0.5 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.drain_events();
  const d = s.tick("m1", 0.2, []);
  assert.deepStrictEqual([d.mode, d.reason, d.target_id, d.move_goal], ["chase", "target_lost_wait", "hero", { x: 50.0, y: 0.0 }]);
  assert.strictEqual(d.distance_to_target, null);
  const d2 = s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  assert.strictEqual(d2.reason, "chase_target");
  assert.strictEqual(s.get_view("m1").timers.lost_elapsed, 0.0);
  s.tick("m1", 0.2, []);
  s.drain_events();
  const d3 = s.tick("m1", 0.4, []);
  assert.strictEqual(d3.mode, "return");
  const ev = s.drain_events();
  assert.strictEqual(ev[0].type, "target_lost");
  assert.strictEqual(ev[0].payload.reason, "target_missing");
});

test("22 forget_delay zero immediate loss", () => {
  const s = sysWith(prof({ alert_delay: 0.0, forget_delay: 0.0 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.drain_events();
  const d = s.tick("m1", 0.0, []);
  assert.deepStrictEqual([d.mode, d.reason], ["return", "return_home"]);
  assert.strictEqual(s.drain_events()[0].payload.reason, "target_missing");
});

test("23 target dead loss", () => {
  const s = sysWith(prof({ alert_delay: 0.0, forget_delay: 10.0 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.drain_events();
  const d = s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0, alive: false }]);
  assert.deepStrictEqual([d.mode, d.target_id], ["return", null]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["target_lost", "state_changed", "return_started"]);
  assert.strictEqual(ev[0].payload.reason, "target_dead");
});

test("24 leash priority event order & geometry", () => {
  let s = sysWith(prof({ alert_radius: 50, alert_delay: 0.0, leash_radius: 60, chase_radius: 500, forget_delay: 10 }));
  spawn(s, "m1", { x: 0, y: 0 });
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.drain_events();
  s.set_position("m1", { x: 61, y: 0 });
  const d = s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason], ["return", "return_home"]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["leash_exceeded", "target_lost", "state_changed", "return_started"]);
  assert.deepStrictEqual(ev[0].payload, { distance: 61.0, leash_radius: 60.0, target_id: "hero" });
  assert.deepStrictEqual(ev[1].payload, { target_id: "hero", reason: "out_of_leash" });
  assert.deepStrictEqual(ev[2].payload, { from: "chase", to: "return", reason: "out_of_leash" });
  s = sysWith(prof({ alert_radius: 50, alert_delay: 0.0, leash_radius: 60, chase_radius: 500 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  s.set_position("m1", { x: 60, y: 0 });
  const d2 = s.tick("m1", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  assert.strictEqual(d2.mode, "chase");
});

test("25 leash checked before target missing", () => {
  const s = sysWith(prof({ alert_radius: 50, alert_delay: 0.0, leash_radius: 50, chase_radius: 500, forget_delay: 10 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 30, y: 0 }]);
  s.drain_events();
  s.set_position("m1", { x: 80, y: 0 });
  assert.strictEqual(s.tick("m1", 0.1, []).mode, "return");
  assert.strictEqual(s.drain_events()[1].payload.reason, "out_of_leash");
});

test("26 return home reset patrol & events", () => {
  const s = sysWith(prof({ alert_delay: 0.0, patrol: { mode: "radius", radius: 30, wait_seconds: 0.0 } }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  s.drain_events();
  const d = s.clear_target("m1", "manual_test");
  assert.deepStrictEqual([d.mode, d.reason, d.target_id], ["return", "return_home", null]);
  let ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["target_lost", "state_changed", "return_started"]);
  assert.strictEqual(ev[0].payload.reason, "manual_test");
  s.set_position("m1", { x: 2.0, y: 0 });
  const d2 = s.tick("m1", 0.1, []);
  assert.deepStrictEqual([d2.mode, d2.reason, d2.move_goal], ["patrol", "patrol_move", { x: 30.0, y: 0.0 }]);
  ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["home_reached", "state_changed"]);
  assert.strictEqual(ev[0].payload.resumed_state, "patrol");
  assert.deepStrictEqual(ev[1].payload, { from: "return", to: "patrol", reason: "home_reached" });
  const v = s.get_view("m1");
  assert.strictEqual(v.timers.wait_remaining, 0.0);
  assert.strictEqual(v.timers.lost_elapsed, 0.0);
  assert.strictEqual(v.patrol_progress.index, 0);
});

test("27 clear_target idempotent & from alert", () => {
  const s = sysWith(prof({ alert_delay: 1.0 }));
  spawn(s, "m1");
  assert.strictEqual(s.clear_target("m1").mode, "idle");
  const rev = s.get_summary().revision;
  s.clear_target("m1");
  assert.strictEqual(s.get_summary().revision, rev);
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  s.drain_events();
  const d = s.clear_target("m1");
  assert.deepStrictEqual([d.mode, d.reason], ["return", "return_home"]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["state_changed", "return_started"]);
  assert.strictEqual(ev[0].payload.from, "alert");
  s.mark_dead("m1");
  assert.strictEqual(s.clear_target("m1").mode, "dead");
  assert.strictEqual(s.get_decision("missing").error, "unknown_behavior");
});

test("28 patrol radius wait & flip", () => {
  const s = sysWith(prof({ initiative: "passive", alert_delay: 0.0, patrol: { mode: "radius", radius: 10, wait_seconds: 1.0 } }));
  spawn(s, "m1");
  s.set_position("m1", { x: 10, y: 0 });
  const d = s.tick("m1", 0.2, []);
  assert.deepStrictEqual([d.mode, d.reason, d.move_goal], ["patrol", "patrol_wait", null]);
  assert.ok(Math.abs(s.get_view("m1").timers.wait_remaining - 0.8) <= 1e-6);
  assert.strictEqual(s.tick("m1", 0.3, []).reason, "patrol_wait");
  assert.ok(Math.abs(s.get_view("m1").timers.wait_remaining - 0.5) <= 1e-6);
  const d3 = s.tick("m1", 0.5, []);
  assert.deepStrictEqual([d3.reason, d3.move_goal], ["patrol_move", { x: -10.0, y: 0.0 }]);
  assert.strictEqual(s.get_view("m1").patrol_progress.dir, -1);
  assert.strictEqual(s.get_view("m1").patrol_progress.index, 0);
});

test("29 patrol route pingpong flip", () => {
  const p = prof({ initiative: "passive", alert_delay: 0.0, patrol: { mode: "route", loop: "pingpong", wait_seconds: 0.0, route: [{ x: 10, y: 0 }, { x: 20, y: 0 }, { x: 30, y: 0 }] } });
  const s = sysWith(p);
  spawn(s, "m1");
  const cases = [[{ x: 10, y: 0 }, 1, 1], [{ x: 20, y: 0 }, 2, 1], [{ x: 30, y: 0 }, 1, -1]];
  for (const [pos, idx, dr] of cases) {
    s.set_position("m1", pos);
    const d = s.tick("m1", 0.1, []);
    const v = s.get_view("m1");
    assert.deepStrictEqual([d.reason, v.patrol_progress.index, v.patrol_progress.dir], ["patrol_move", idx, dr]);
  }
});

test("30 patrol route loop wrap", () => {
  const p = prof({ initiative: "passive", alert_delay: 0.0, patrol: { mode: "route", loop: "loop", wait_seconds: 0.0, route: [{ x: 10, y: 0 }, { x: 20, y: 0 }] } });
  const s = sysWith(p);
  spawn(s, "m1");
  s.set_position("m1", { x: 10, y: 0 });
  assert.strictEqual(s.tick("m1", 0.1, []).reason, "patrol_move");
  assert.strictEqual(s.get_view("m1").patrol_progress.index, 1);
  s.set_position("m1", { x: 20, y: 0 });
  const d2 = s.tick("m1", 0.1, []);
  assert.strictEqual(d2.reason, "patrol_move");
  assert.strictEqual(s.get_view("m1").patrol_progress.index, 0);
  assert.deepStrictEqual(d2.move_goal, { x: 10.0, y: 0.0 });
});

test("31 patrol route single point hold", () => {
  const p = prof({ initiative: "passive", alert_delay: 0.0, patrol: { mode: "route", wait_seconds: 0.5, route: [{ x: 10, y: 0 }] } });
  const s = sysWith(p);
  spawn(s, "m1");
  s.set_position("m1", { x: 10, y: 0 });
  assert.deepStrictEqual([s.tick("m1", 0.2, []).mode, s.tick("m1", 0.0, []).reason], ["patrol", "patrol_wait"]);
  const d2 = s.tick("m1", 0.5, []);
  assert.deepStrictEqual([d2.reason, d2.move_goal], ["patrol_wait", null]);
  const d3 = s.tick("m1", 10.0, []);
  assert.deepStrictEqual([d3.reason, d3.move_goal], ["patrol_wait", null]);
});

test("32 patrol dt zero flip immediate", () => {
  const s = sysWith(prof({ initiative: "passive", alert_delay: 0.0, patrol: { mode: "radius", radius: 10, wait_seconds: 0.0 } }));
  spawn(s, "m1");
  s.set_position("m1", { x: 10, y: 0 });
  const d = s.tick("m1", 0.0, []);
  assert.deepStrictEqual([d.reason, d.move_goal], ["patrol_move", { x: -10.0, y: 0.0 }]);
});

test("33 set_position & revision", () => {
  const s = sysWith(prof({ initiative: "passive", alert_delay: 0.0 }));
  spawn(s, "m1");
  const v0 = s.get_view("m1");
  assert.strictEqual(s.set_position("m1", { x: 3, y: 4 }).ok, true);
  const v1 = s.get_view("m1");
  assert.strictEqual(v1.revision, v0.revision + 1);
  assert.strictEqual(s.get_summary().revision, 3);
  assert.deepStrictEqual(s.drain_events(), []);
  assert.strictEqual(s.set_position("m1", { x: 1, y: 2, z: 3 }).error, "invalid_position");
  assert.strictEqual(s.set_position("nope", { x: 0, y: 0 }).error, "unknown_behavior");
});

test("34 tick dt zero events no timers", () => {
  const s = sysWith(prof({ alert_delay: 0.5 }));
  spawn(s, "m1");
  const d = s.tick("m1", 0.0, [{ id: "hero", x: 50, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason], ["alert", "alert_waiting"]);
  assert.strictEqual(s.get_view("m1").tick_count, 0);
  assert.ok(Math.abs(s.get_view("m1").timers.alert_remaining - 0.5) <= 1e-6);
  assert.deepStrictEqual(s.drain_events().map((e) => e.type), ["state_changed", "alerted"]);
  const rev = s.get_view("m1").revision;
  s.tick("m1", 0.0, [{ id: "hero", x: 50, y: 0 }]);
  assert.strictEqual(s.get_view("m1").revision, rev);
  assert.strictEqual(s.get_view("m1").tick_count, 0);
  s.tick("m1", 0.2, [{ id: "hero", x: 50, y: 0 }]);
  assert.ok(Math.abs(s.get_view("m1").timers.alert_remaining - 0.3) <= 1e-6);
  s.tick("m1", 0.0, [{ id: "hero", x: 50, y: 0 }]);
  assert.ok(Math.abs(s.get_view("m1").timers.alert_remaining - 0.3) <= 1e-6);
});

test("35 tick errors no side effects", () => {
  const s = sysWith(prof());
  spawn(s, "m1");
  const rev = s.get_summary().revision;
  assert.strictEqual(s.tick("m1", -1).error, "invalid_dt");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "a", x: 1, y: 0 }, { id: "a", x: 2, y: 0 }]).error, "invalid_target");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "a", x: 1, y: 0, alive: "no" }]).error, "invalid_target");
  assert.strictEqual(s.tick("m1", 0.1, "no").error, "invalid_target");
  assert.strictEqual(s.tick("nope", 0.1).error, "unknown_behavior");
  assert.strictEqual(s.get_summary().revision, rev);
  assert.strictEqual(s.get_view("m1").revision, 0);
  assert.deepStrictEqual(s.drain_events(), []);
  assert.strictEqual(s.get_summary().tick_calls, 5);
  assert.strictEqual(s.get_summary().failed_ticks, 5);
});

test("36 event queue overflow drain deepcopy", () => {
  const s = sysWith(prof({ alert_delay: 0.0 }), { max_events: 3 });
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  const evs = s.drain_events();
  assert.strictEqual(evs.length, 3);
  assert.deepStrictEqual(evs.map((e) => e.type), ["alerted", "state_changed", "target_acquired"]);
  assert.strictEqual(s.get_summary().dropped_events, 1);
  assert.strictEqual(s.get_summary().events_total, 4);
  assert.strictEqual(s.get_summary().pending_events, 0);
  evs[0].payload.target_id = "hacked";
  assert.deepStrictEqual(s.drain_events(), []);
  assert.strictEqual(s.get_summary().events_total, 4);
});

test("37 same-tick event revision shared", () => {
  const s = sysWith(prof({ alert_delay: 0.0 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  const evs = s.drain_events();
  assert.strictEqual(new Set(evs.map((e) => e.revision)).size, 1);
  assert.strictEqual(evs[0].revision, s.get_summary().revision);
});

test("38 mark_dead idempotent & terminal", () => {
  const s = sysWith(prof({ alert_delay: 0.0 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  s.drain_events();
  const v = s.mark_dead("m1");
  assert.strictEqual(v.state, "dead");
  const evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["target_lost", "state_changed"]);
  assert.strictEqual(evs[0].payload.reason, "target_dead");
  assert.deepStrictEqual(evs[1].payload, { from: "chase", to: "dead", reason: "dead" });
  const rev = s.get_view("m1").revision;
  const v2 = s.mark_dead("m1");
  assert.strictEqual(v2.state, "dead");
  assert.strictEqual(v2.revision, rev);
  assert.deepStrictEqual(s.drain_events(), []);
  const d = s.tick("m1", 0.2, [{ id: "hero", x: 1, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.reason], ["dead", "dead"]);
  assert.strictEqual(s.get_view("m1").revision, rev);
  assert.strictEqual(s.get_view("m1").tick_count, 1);
  assert.strictEqual(s.on_damaged("m1", { id: "hero", x: 1, y: 0 }).error, "behavior_dead");
  assert.strictEqual(s.force_target("m1", { id: "hero", x: 1, y: 0 }).error, "behavior_dead");
  assert.deepStrictEqual(s.drain_events(), []);
});

test("39 force_target cancel idempotent", () => {
  const s = sysWith(prof({ alert_delay: 0.0, attack_range: 20 }));
  spawn(s, "m1");
  const d = s.force_target("m1", { id: "boss", x: 10, y: 0 });
  assert.deepStrictEqual([d.mode, d.reason, d.target_id, d.in_attack_range, d.move_goal], ["chase", "forced", "boss", true, null]);
  let evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["state_changed", "target_acquired"]);
  assert.strictEqual(evs[1].payload.reason, "forced");
  const d2 = s.force_target("m1", { id: "boss2", x: 100, y: 0 });
  assert.strictEqual(d2.reason, "forced");
  assert.deepStrictEqual(s.drain_events().map((e) => e.type), ["target_acquired"]);
  assert.strictEqual(s.clear_target("m1", "manual_clear").mode, "return");
  const rev = s.get_view("m1").revision;
  assert.strictEqual(s.clear_target("m1").mode, "return");
  assert.strictEqual(s.get_view("m1").revision, rev);
});

test("40 on_damaged provoke disabled dead", () => {
  const s = sysWith(prof({ alert_delay: 0.0 }));
  spawn(s, "m1");
  const r = s.on_damaged("m1", { id: "hero", x: 30, y: 40 });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.provoked, true);
  assert.deepStrictEqual([r.decision.mode, r.decision.reason, r.decision.distance_to_target], ["chase", "provoked", 50.0]);
  let evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["state_changed", "provoked", "target_acquired"]);
  assert.deepStrictEqual(evs[1].payload, { attacker_id: "hero", distance: 50.0 });
  s.on_damaged("m1", { id: "hero", x: 30, y: 40 });
  assert.deepStrictEqual(s.drain_events().map((e) => e.type), ["provoked", "target_acquired"]);
  assert.strictEqual(s.on_damaged("m1", { id: "", x: 0, y: 0 }).error, "invalid_target");
  const s2 = sysWith(prof({ id: "dummy", provoke_on_damage: false }));
  spawn(s2, "d1");
  const r3 = s2.on_damaged("d1", { id: "hero", x: 1, y: 0 });
  assert.deepStrictEqual([r3.ok, r3.provoked, r3.reason], [true, false, "provoke_disabled"]);
  assert.deepStrictEqual(s2.drain_events(), []);
  s2.mark_dead("d1");
  assert.strictEqual(s2.on_damaged("d1", { id: "hero", x: 1, y: 0 }).error, "behavior_dead");
});

test("41 on_damaged return leash restriction", () => {
  const s = sysWith(prof({ alert_radius: 50, alert_delay: 0.0, leash_radius: 50, chase_radius: 500, forget_delay: 10 }));
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 30, y: 0 }]);
  s.clear_target("m1", "manual");
  s.drain_events();
  const rev = s.get_summary().revision;
  const r = s.on_damaged("m1", { id: "hero", x: 80, y: 0 });
  assert.deepStrictEqual([r.provoked, r.reason], [false, "out_of_leash"]);
  assert.strictEqual(s.get_summary().revision, rev);
  assert.strictEqual(s.get_view("m1").state, "return");
  const r2 = s.on_damaged("m1", { id: "hero", x: 20, y: 0 });
  assert.strictEqual(r2.provoked, true);
  const evs = s.drain_events();
  assert.deepStrictEqual(evs[0].payload, { from: "return", to: "chase", reason: "provoked" });
  assert.strictEqual(s.get_view("m1").state, "chase");
});

test("42 summary counts reset runtime reset", () => {
  const s = sysWith(prof({ id: "p1" }));
  s.register_profile(prof({ id: "p2" }));
  spawn(s, "m1"); spawn(s, "m2");
  s.tick("m1", 0.1, [{ id: "hero", x: 10, y: 0 }]);
  s.tick("m2", 0.1, [{ id: "hero", x: 500, y: 0 }]);
  let sm = s.get_summary();
  assert.deepStrictEqual([sm.profile_count, sm.behavior_count], [2, 2]);
  assert.strictEqual(sm.states.chase, 1);
  assert.strictEqual(sm.states.idle, 1);
  assert.deepStrictEqual([sm.tick_calls, sm.failed_ticks], [2, 0]);
  s.tick("m1", -1);
  assert.strictEqual(s.get_summary().failed_ticks, 1);
  s.reset_runtime();
  sm = s.get_summary();
  assert.deepStrictEqual([sm.profile_count, sm.behavior_count, sm.revision, sm.events_total, sm.pending_events, sm.dropped_events, sm.tick_calls, sm.failed_ticks], [2, 0, 0, 0, 0, 0, 0, 0]);
  s.reset();
  assert.strictEqual(s.get_summary().profile_count, 0);
});

test("43 deep copy view/decision", () => {
  const s = sysWith(prof({ alert_delay: 0.0, patrol: { mode: "radius", radius: 20, wait_seconds: 0 } }));
  spawn(s, "m1");
  const v = s.get_view("m1");
  v.profile.alert_radius = 1; v.position.x = 99; v.patrol_progress.goal.x = 99;
  const v2 = s.get_view("m1");
  assert.strictEqual(v2.profile.alert_radius, 100.0);
  assert.strictEqual(v2.position.x, 0.0);
  assert.strictEqual(v2.patrol_progress.goal.x, 20.0);
  const d = s.get_decision("m1"); d.move_goal.x = 99;
  assert.strictEqual(s.get_decision("m1").move_goal.x, 20.0);
  assert.strictEqual(s.list_views().length, 1);
  assert.strictEqual(s.get_view("nope"), null);
});

test("44 legacy chaser defaults & override", () => {
  const p = gm.from_legacy_monster({ id: "slime", name: "史莱姆", aggro_range: 120, patrol_radius: 30, attack_range: 25 });
  assert.deepStrictEqual([p.id, p.initiative, p.alert_radius, p.chase_radius, p.leash_radius], ["slime_legacy", "active", 120.0, 180.0, null]);
  assert.deepStrictEqual([p.attack_range, p.alert_delay, p.forget_delay, p.provoke_on_damage], [25.0, 0.0, 0.0, true]);
  assert.deepStrictEqual([p.patrol.mode, p.patrol.radius], ["radius", 30.0]);
  const p2 = gm.from_legacy_monster({ id: "mob" }, { profile_id: "my_p" });
  assert.deepStrictEqual([p2.id, p2.alert_radius, p2.chase_radius, p2.attack_range, p2.patrol.mode], ["my_p", 160.0, 240.0, null, "none"]);
});

test("45 legacy dummy & invalid", () => {
  const d = gm.from_legacy_monster({ id: "dummy", ai: "dummy", aggro_range: 5 });
  assert.deepStrictEqual([d.initiative, d.alert_radius, d.chase_radius, d.provoke_on_damage], ["passive", 5.0, 7.5, false]);
  const d2 = gm.from_legacy_monster({ id: "dummy2", ai: "dummy", aggro_range: 0.5 });
  assert.strictEqual(d2.alert_radius, 1.0);
  const cases = [
    ["x", "monsterDef"], [{ id: "" }, "id"], [{ id: "a", ai: "boss" }, "ai"],
    [{ id: "a", aggro_range: 0 }, "aggro_range"], [{ id: "a", aggro_range: -5 }, "aggro_range"],
    [{ id: "a", patrol_radius: -1 }, "patrol_radius"], [{ id: "a", attack_range: 0 }, "attack_range"]
  ];
  for (const [bad, field] of cases) {
    const r = gm.from_legacy_monster(bad);
    assert.deepStrictEqual([r.ok, r.error, r.field], [false, "invalid_legacy_definition", field]);
  }
});

test("46 from_legacy_behavior pure helper", () => {
  const r = gm.from_legacy_behavior({ id: "goblin", ai: "chaser", aggro_range: 80 },
    { behavior_id: "g1", home: { x: 5, y: 6 }, meta: { floor: 1 } });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.behavior_id, "g1");
  assert.strictEqual(r.profile.id, "goblin_legacy");
  assert.deepStrictEqual(r.init.position, { x: 5.0, y: 6.0 });
  assert.deepStrictEqual(r.init.meta, { floor: 1 });
  const s = gm.create_enemy_behavior_system();
  assert.strictEqual(s.has_profile(r.profile.id), false);
  assert.strictEqual(gm.from_legacy_behavior({ id: "a", ai: "bad" }, { home: { x: 0, y: 0 } }).error, "invalid_legacy_definition");
  assert.strictEqual(gm.from_legacy_behavior({ id: "a" }, {}).error, "invalid_behavior");
});

test("47 presets & default profiles", () => {
  const ps = gm.create_default_profiles();
  assert.deepStrictEqual(ps.map((p) => p.id), ["skeleton_active", "skeleton_elite_active", "cave_bat_passive", "training_dummy_static"]);
  assert.strictEqual(ps[0].initiative, "active");
  assert.strictEqual(ps[3].provoke_on_damage, false);
  assert.strictEqual(ps[2].patrol.mode, "route");
  ps[0].alert_radius = 1;
  assert.strictEqual(gm.create_default_profiles()[0].alert_radius, 220.0);
});

test("48 camelCase aliases", () => {
  const s = gm.createEnemyBehaviorSystem();
  assert.strictEqual(s.registerProfile(prof({ id: "cp" })).ok, true);
  assert.strictEqual(s.hasProfile("cp"), true);
  assert.strictEqual(s.getProfile("cp").id, "cp");
  assert.strictEqual(s.listProfiles().length, 1);
  const c = s.createBehavior({ id: "cm", profileId: "cp", home: { x: 0, y: 0 } });
  assert.strictEqual(c.ok, false);
  assert.strictEqual(c.error, "invalid_behavior"); // 严格模式不接受 profileId
  const c2 = s.createBehavior({ id: "cm", profile_id: "cp", home: { x: 0, y: 0 } });
  assert.strictEqual(c2.ok, true);
  assert.strictEqual(s.hasBehavior("cm"), true);
  assert.strictEqual(s.getBehavior("cm").id, "cm");
  assert.strictEqual(s.tick("cm", 0.1).id, "cm");
  assert.strictEqual(s.onDamaged("cm", { id: "h", x: 10, y: 0 }).provoked, true);
  assert.strictEqual(s.getDecision("cm").mode, "chase");
  assert.strictEqual(s.clearTarget("cm").mode, "return");
  assert.strictEqual(s.forceTarget("cm", { id: "h", x: 5, y: 0 }).mode, "chase");
  assert.strictEqual(s.setPosition("cm", { x: 1, y: 1 }).ok, true);
  assert.strictEqual(s.markDead("cm").state, "dead");
  assert.ok(Array.isArray(s.listViews()));
  assert.ok(s.getSummary().behavior_count === 1);
  assert.ok(Array.isArray(s.drainEvents()));
  s.resetRuntime();
  assert.strictEqual(s.getSummary().profile_count, 1);
  assert.strictEqual(s.removeBehavior("nope").error, "unknown_behavior");
});

test("49 demo_run contract & Python parity", () => {
  const jsOut = gm.demo_run();
  assert.deepStrictEqual(jsOut.profiles, ["skeleton_active", "skeleton_elite_active", "cave_bat_passive", "training_dummy_static"]);
  assert.deepStrictEqual(jsOut.cases.active.events, ["state_changed", "alerted", "state_changed", "target_acquired"]);
  assert.deepStrictEqual(jsOut.cases.passive.leash.events, ["leash_exceeded", "target_lost", "state_changed", "return_started"]);
  assert.deepStrictEqual(jsOut.cases.passive.home.events, ["home_reached", "state_changed"]);
  assert.strictEqual(jsOut.cases.dummy.provoked, false);
  assert.strictEqual(jsOut.cases.legacy.id, "mob1_legacy");
  const pyBin = process.env.GM020_PYTHON || (fs.existsSync("python") ? "python" : "python");
  const pyCode = "import json,sys; sys.path.insert(0, r'" +
    path.join(__dirname, "..", "standard", "python").replace(/'/g, "\\'") +
    "'); import main as gm; print(json.dumps(gm.demo_run(), ensure_ascii=False, sort_keys=True))";
  const proc = spawnSync(pyBin, ["-X", "utf8", "-c", pyCode], { encoding: "utf8" });
  if (proc.status !== 0) throw new Error("python demo_run failed: " + (proc.stderr || proc.error));
  const pyOut = JSON.parse(proc.stdout);
  function compare(a, b, p) {
    if (a && b && typeof a === "object" && typeof b === "object") {
      assert.strictEqual(Array.isArray(a), Array.isArray(b), "shape mismatch at " + p);
      if (Array.isArray(a)) {
        assert.strictEqual(a.length, b.length, "len mismatch at " + p);
        for (let i = 0; i < a.length; i++) compare(a[i], b[i], p + "[" + i + "]");
        return;
      }
      assert.deepStrictEqual(Object.keys(a).sort(), Object.keys(b).sort(), "keys mismatch at " + p);
      for (const k of Object.keys(a).sort()) compare(a[k], b[k], p + "/" + k);
      return;
    }
    if (typeof a === "number" && typeof b === "number") {
      assert.ok(Math.abs(a - b) <= 1e-9, "number mismatch at " + p + ": " + a + " vs " + b);
      return;
    }
    assert.strictEqual(a, b, "value mismatch at " + p);
  }
  compare(jsOut, pyOut, "demo");
});

test("50 P1 profile defaults & validation", () => {
  const s = gm.create_enemy_behavior_system();
  const r = s.register_profile(prof({ id: "base" }));
  assert.strictEqual(r.ok, true, JSON.stringify(r));
  assert.deepStrictEqual(r.profile.perception, { shape: "circle", fov_degrees: 360.0, requires_los: false, hearing_radius: 0.0 });
  assert.deepStrictEqual(r.profile.threat_table, { enabled: false, decay_per_second: 0.0, switch_ratio: 1.2, max_entries: 16 });
  assert.deepStrictEqual(r.profile.social_aggro, { enabled: false, radius: 0.0 });
  assert.strictEqual(s.register_profile(prof({ id: "circ", perception: { shape: "circle", fov_degrees: 90 } })).profile.perception.fov_degrees, 360.0);
  assert.strictEqual(s.register_profile(prof({ id: "cone", perception: { shape: "cone" } })).profile.perception.fov_degrees, 120.0);
  const cases = [
    [{ perception: "x" }, "perception"],
    [{ perception: { shape: "square" } }, "perception.shape"],
    [{ perception: { shape: "cone", fov_degrees: 0 } }, "perception.fov_degrees"],
    [{ perception: { shape: "cone", fov_degrees: 361 } }, "perception.fov_degrees"],
    [{ perception: { requires_los: "yes" } }, "perception.requires_los"],
    [{ perception: { zzz: 1 } }, "perception.zzz"],
    [{ threat_table: "x" }, "threat_table"],
    [{ threat_table: { enabled: "yes" } }, "threat_table.enabled"],
    [{ threat_table: { decay_per_second: -1 } }, "threat_table.decay_per_second"],
    [{ threat_table: { switch_ratio: 0.9 } }, "threat_table.switch_ratio"],
    [{ threat_table: { max_entries: 0 } }, "threat_table.max_entries"],
    [{ threat_table: { max_entries: 257 } }, "threat_table.max_entries"],
    [{ threat_table: { zzz: 1 } }, "threat_table.zzz"],
    [{ social_aggro: "x" }, "social_aggro"],
    [{ social_aggro: { enabled: "yes" } }, "social_aggro.enabled"],
    [{ social_aggro: { enabled: true, radius: 0 } }, "social_aggro.radius"],
    [{ social_aggro: { radius: -1 } }, "social_aggro.radius"],
    [{ social_aggro: { zzz: 1 } }, "social_aggro.zzz"]
  ];
  cases.forEach(([extra, field], i) => {
    const rr = s.register_profile(prof(Object.assign({ id: "bad" + i }, extra)));
    assert.strictEqual(rr.ok, false, JSON.stringify(rr));
    assert.strictEqual(rr.error, "invalid_profile");
    assert.strictEqual(rr.field, field);
  });
});

test("51 facing init & set_facing", () => {
  const s = sysWith();
  const v = spawn(s, "m1", null, { facing: { x: 3, y: 4 } });
  assert.deepStrictEqual(v.facing, { x: 0.6, y: 0.8 });
  const r = s.set_facing("m1", { x: 0, y: -2 });
  assert.deepStrictEqual(r.facing, { x: 0.0, y: -1.0 });
  assert.deepStrictEqual(s.get_view("m1").facing, { x: 0.0, y: -1.0 });
  const rev = s.get_view("m1").revision;
  assert.strictEqual(s.set_facing("m1", { x: 1, y: 0 }).revision, rev + 1);
  const f = s.get_view("m1").facing; f.x = 99;
  assert.strictEqual(s.get_view("m1").facing.x, 1.0);
  assert.strictEqual(s.set_facing("nope", { x: 1, y: 0 }).error, "unknown_behavior");
  [null, {}, { x: 0, y: 0 }, { x: "1", y: 0 }, { x: 1, y: 0, z: 1 }].forEach((bad) => {
    const rr = s.set_facing("m1", bad);
    assert.strictEqual(rr.ok, false);
    assert.strictEqual(rr.error, "invalid_facing");
  });
  const cr = s.create_behavior({ id: "m2", profile_id: "p1", home: { x: 0, y: 0 }, facing: { x: 0, y: 0 } });
  assert.strictEqual(cr.ok, false);
  assert.strictEqual(cr.error, "invalid_facing");
  assert.strictEqual(cr.field, "facing");
});

test("52 FOV cone detection, rotation & boundary", () => {
  let s = sysWith(prof({ id: "cone", perception: { shape: "cone", fov_degrees: 90 }, alert_delay: 0 }));
  spawn(s, "m1", null, { facing: { x: 1, y: 0 } });
  let d = s.tick("m1", 0.1, [{ id: "player", x: 50, y: 60 }]);
  assert.deepStrictEqual([d.mode, d.reason], ["idle", "idle"]);
  d = s.tick("m1", 0.1, [{ id: "player", x: 50, y: 30 }]);
  assert.deepStrictEqual([d.mode, d.reason, d.target_id], ["chase", "chase_target", "player"]);
  s = sysWith(prof({ id: "cone", perception: { shape: "cone", fov_degrees: 90 }, alert_delay: 0 }));
  spawn(s, "m1", null, { facing: { x: 0, y: 1 } });
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "player", x: 50, y: 30 }]).mode, "idle");
  s.set_facing("m1", { x: 1, y: 0 });
  d = s.tick("m1", 0.1, [{ id: "player", x: 50, y: 30 }]);
  assert.deepStrictEqual([d.mode, d.target_id], ["chase", "player"]);
  let s3 = sysWith(prof({ id: "cone", perception: { shape: "cone", fov_degrees: 90 }, alert_delay: 0 }));
  spawn(s3, "m1", null, { facing: { x: 1, y: 0 } });
  assert.strictEqual(s3.tick("m1", 0.1, [{ id: "edge", x: 50, y: 50 }]).target_id, "edge");
  let s4 = sysWith(prof({ id: "cone", perception: { shape: "cone", fov_degrees: 90 } }));
  spawn(s4, "m1", null, { facing: { x: 1, y: 0 } });
  assert.strictEqual(s4.tick("m1", 0.1, [{ id: "back", x: -50, y: 0 }]).mode, "idle");
  const s5 = sysWith(prof({ id: "circ" }));
  spawn(s5, "m1", null, { facing: { x: 1, y: 0 } });
  assert.strictEqual(s5.tick("m1", 0.1, [{ id: "back", x: -50, y: 0 }]).target_id, "back");
  const s6 = sysWith(prof({ id: "cone", perception: { shape: "cone", fov_degrees: 30 }, alert_delay: 0 }));
  spawn(s6, "m1", null, { facing: { x: 1, y: 0 } });
  assert.strictEqual(s6.tick("m1", 0.1, [{ id: "same", x: 0, y: 0 }]).target_id, "same");
});

test("53 FOV does not drop chase target", () => {
  const s = sysWith(prof({ id: "cone", perception: { shape: "cone", fov_degrees: 60 }, alert_delay: 0, attack_range: 30 }));
  spawn(s, "m1", null, { facing: { x: 1, y: 0 } });
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "player", x: 40, y: 0 }]).target_id, "player");
  s.set_facing("m1", { x: -1, y: 0 });
  const d = s.tick("m1", 0.1, [{ id: "player", x: 40, y: 0 }]);
  assert.deepStrictEqual([d.mode, d.target_id], ["chase", "player"]);
});

test("54 LOS provider slot", () => {
  const s = sysWith(prof({ id: "los", perception: { shape: "circle", requires_los: true }, alert_delay: 0 }));
  spawn(s, "m1");
  const rec = [];
  const r = s.set_los_provider((a, b) => { rec.push([a.x, a.y, b.x, b.y]); return b.y !== 10.0; });
  assert.deepStrictEqual(r, { ok: true, has_provider: true });
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "hidden", x: 50, y: 10 }]).mode, "idle");
  assert.deepStrictEqual(rec[0], [0, 0, 50, 10]);
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "open", x: 50, y: 0 }]).target_id, "open");
  assert.strictEqual(s.set_los_provider("x").error, "invalid_los_provider");
  assert.strictEqual(s.set_los_provider("x").field, "provider");
  const sExc = sysWith(prof({ id: "los", perception: { shape: "circle", requires_los: true }, alert_delay: 0 }));
  spawn(sExc, "m1");
  sExc.set_los_provider(() => { throw new Error("boom"); });
  assert.strictEqual(sExc.tick("m1", 0.1, [{ id: "b", x: 20, y: 20 }]).mode, "idle");
  sExc.set_los_provider(() => 1);
  assert.strictEqual(sExc.tick("m1", 0.1, [{ id: "b", x: 20, y: 20 }]).target_id, "b");
  const s2 = sysWith(prof({ id: "nolos" }));
  spawn(s2, "m1");
  let called = 0;
  s2.set_los_provider(() => { called += 1; return false; });
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "p", x: 10, y: 0 }]).target_id, "p");
  assert.strictEqual(called, 0);
  const s3 = sysWith(prof({ id: "los", perception: { shape: "circle", requires_los: true }, alert_delay: 0 }));
  spawn(s3, "m1");
  s3.set_los_provider(() => false);
  assert.strictEqual(s3.tick("m1", 0.1, [{ id: "p", x: 10, y: 0 }]).mode, "idle");
  s3.set_los_provider(null);
  assert.strictEqual(s3.tick("m1", 0.1, [{ id: "p", x: 10, y: 0 }]).target_id, "p");
  s3.reset();
  assert.strictEqual(s3._los_provider, null);
});

test("55 threat table add/get/decay/validation", () => {
  const s = sysWith(prof({ id: "th", threat_table: { enabled: true, decay_per_second: 1.0, switch_ratio: 1.5, max_entries: 2 } }));
  spawn(s, "m1");
  let r = s.add_threat("m1", "A", 5);
  assert.deepStrictEqual([r.ok, r.applied, r.threat, r.top_target_id], [true, true, 5.0, "A"]);
  r = s.add_threat("m1", "B", 3);
  assert.strictEqual(r.top_target_id, "A");
  assert.deepStrictEqual(s.get_threat_table("m1"), [{ target_id: "A", threat: 5.0 }, { target_id: "B", threat: 3.0 }]);
  assert.strictEqual(s.add_threat("m1", "A", 1).threat, 6.0);
  r = s.add_threat("m1", "C", 1);
  assert.deepStrictEqual([r.ok, r.applied, r.reason], [true, false, "threat_table_full"]);
  assert.strictEqual(s.add_threat("nope", "A", 1).error, "unknown_behavior");
  assert.strictEqual(s.add_threat("m1", "", 1).error, "invalid_threat");
  assert.strictEqual(s.add_threat("m1", "A", "x").error, "invalid_threat");
  assert.strictEqual(s.get_threat_table("nope"), null);
  const v = s.get_view("m1");
  assert.deepStrictEqual(v.threat_table[0], { target_id: "A", threat: 6.0 });
  v.threat_table[0].threat = 0;
  assert.strictEqual(s.get_view("m1").threat_table[0].threat, 6.0);
  s.drain_events();
  s.tick("m1", 1.0, [{ id: "far", x: 900, y: 900 }]);
  assert.deepStrictEqual(s.get_threat_table("m1"), [{ target_id: "A", threat: 5.0 }, { target_id: "B", threat: 2.0 }]);
  s.tick("m1", 2.0, [{ id: "far", x: 900, y: 900 }]);
  assert.deepStrictEqual(s.get_threat_table("m1"), [{ target_id: "A", threat: 3.0 }]);
  s.tick("m1", 4.0, [{ id: "far", x: 900, y: 900 }]);
  assert.deepStrictEqual(s.get_threat_table("m1"), []);
  const s2 = sysWith(prof({ id: "off" }));
  spawn(s2, "m1");
  const rev = s2.get_summary().revision;
  r = s2.add_threat("m1", "A", 5);
  assert.deepStrictEqual([r.ok, r.applied, r.reason], [true, false, "threat_disabled"]);
  assert.strictEqual(s2.get_summary().revision, rev);
  assert.deepStrictEqual(s2.drain_events(), []);
  const s3 = sysWith(prof({ id: "on", threat_table: { enabled: true } }));
  spawn(s3, "m1");
  s3.mark_dead("m1");
  assert.strictEqual(s3.add_threat("m1", "A", 1).error, "behavior_dead");
});

test("56 on_damaged & force_target add threat", () => {
  const s = sysWith(prof({ id: "th", threat_table: { enabled: true }, alert_delay: 0 }));
  spawn(s, "m1");
  let r = s.on_damaged("m1", { id: "hero", x: 30, y: 40 }, 3.0);
  assert.strictEqual(r.ok && r.provoked, true);
  assert.strictEqual(r.threat.applied, true);
  assert.deepStrictEqual(s.get_threat_table("m1"), [{ target_id: "hero", threat: 3.0 }]);
  let evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["threat_changed", "state_changed", "provoked", "target_acquired"]);
  assert.deepStrictEqual(evs[0].payload, { target_id: "hero", threat: 3.0, previous: 0.0, reason: "damaged" });
  assert.strictEqual(s.on_damaged("m1", { id: "hero", x: 30, y: 40 }, 2.0).threat.threat, 5.0);
  s.on_damaged("m1", { id: "hero", x: 30, y: 40 });
  assert.strictEqual(s.get_threat_table("m1")[0].threat, 6.0);
  assert.strictEqual(s.on_damaged("m1", { id: "hero", x: 30, y: 40 }, -1).error, "invalid_threat");
  assert.strictEqual(s.on_damaged("m1", { id: "hero", x: 30, y: 40 }, "x").error, "invalid_threat");
  s.drain_events();
  s.force_target("m1", { id: "boss", x: 10, y: 0 });
  assert.deepStrictEqual(s.get_threat_table("m1"), [{ target_id: "hero", threat: 6.0 }, { target_id: "boss", threat: 1.0 }]);
  assert.ok(s.drain_events().some((e) => e.type === "threat_changed"));
  const s2 = sysWith(prof({ id: "p", threat_table: { enabled: true }, provoke_on_damage: false }));
  spawn(s2, "m1");
  r = s2.on_damaged("m1", { id: "hero", x: 10, y: 0 });
  assert.deepStrictEqual([r.provoked, r.reason], [false, "provoke_disabled"]);
  assert.deepStrictEqual(s2.get_threat_table("m1"), []);
  assert.deepStrictEqual(s2.drain_events(), []);
});

test("57 threat target switch, threshold & filtering", () => {
  const s = sysWith(prof({ id: "th", threat_table: { enabled: true, switch_ratio: 1.2 }, alert_delay: 0, attack_range: 20, chase_radius: 300 }));
  spawn(s, "m1");
  s.force_target("m1", { id: "A", x: 10, y: 0 });
  s.drain_events();
  s.add_threat("m1", "B", 1.1);
  let d = s.tick("m1", 0.1, [{ id: "A", x: 10, y: 0 }, { id: "B", x: 11, y: 0 }]);
  assert.strictEqual(d.target_id, "A");
  s.add_threat("m1", "B", 0.2);
  s.drain_events();
  d = s.tick("m1", 0.1, [{ id: "A", x: 10, y: 0 }, { id: "B", x: 11, y: 0 }]);
  assert.deepStrictEqual([d.target_id, d.mode], ["B", "chase"]);
  const evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["target_acquired"]);
  assert.deepStrictEqual(evs[0].payload, { target_id: "B", distance: 11.0, reason: "threat", previous_target_id: "A" });
  assert.deepStrictEqual(s.get_view("m1").last_known_position, { x: 11.0, y: 0.0 });
  const s2 = sysWith(prof({ id: "th", threat_table: { enabled: true, switch_ratio: 1.2 }, alert_delay: 0, chase_radius: 100 }));
  spawn(s2, "m1");
  s2.force_target("m1", { id: "A", x: 10, y: 0 });
  s2.add_threat("m1", "far", 50);
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "A", x: 10, y: 0 }, { id: "far", x: 500, y: 0 }]).target_id, "A");
  s2.add_threat("m1", "dead", 50);
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "A", x: 10, y: 0 }, { id: "dead", x: 20, y: 0, alive: false }]).target_id, "A");
  s2.add_threat("m1", "ghost", 50);
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "A", x: 10, y: 0 }]).target_id, "A");
  const s3 = sysWith(prof({ id: "off", alert_delay: 0, chase_radius: 300 }));
  spawn(s3, "m1");
  s3.force_target("m1", { id: "A", x: 10, y: 0 });
  assert.strictEqual(s3.tick("m1", 0.1, [{ id: "A", x: 10, y: 0 }, { id: "B", x: 15, y: 0 }]).target_id, "A");
});

test("58 threat decay switch & clear resets table", () => {
  const s = sysWith(prof({ id: "th", threat_table: { enabled: true, decay_per_second: 1.0, switch_ratio: 1.0 }, alert_delay: 0, chase_radius: 300 }));
  spawn(s, "m1");
  s.force_target("m1", { id: "A", x: 10, y: 0 });
  s.add_threat("m1", "B", 1.5);
  s.drain_events();
  const d = s.tick("m1", 1.0, [{ id: "A", x: 10, y: 0 }, { id: "B", x: 20, y: 0 }]);
  assert.strictEqual(d.target_id, "B");
  assert.deepStrictEqual(s.get_threat_table("m1"), [{ target_id: "B", threat: 0.5 }]);
  const evs = s.drain_events();
  assert.strictEqual(evs[evs.length - 1].type, "target_acquired");
  assert.strictEqual(evs[evs.length - 1].payload.reason, "threat");
  const r = s.clear_target("m1", "manual");
  assert.strictEqual(r.mode, "return");
  assert.deepStrictEqual(s.get_threat_table("m1"), []);
  assert.strictEqual(s.get_view("m1").state, "return");
});

test("59 social aggro group call on sight", () => {
  const s = gm.create_enemy_behavior_system();
  [prof({ id: "caller", social_aggro: { enabled: true, radius: 150.0 }, alert_delay: 0 }),
    prof({ id: "ally", alert_delay: 0 }),
    prof({ id: "other", team: "hero", alert_delay: 0 })].forEach((d) => {
    assert.strictEqual(s.register_profile(d).ok, true);
  });
  spawn(s, "c1", { x: 0, y: 0 });
  spawn(s, "a1", { x: 50, y: 0 }, { profile_id: "ally" });
  spawn(s, "a2", { x: 400, y: 0 }, { profile_id: "ally" });
  spawn(s, "a3", { x: 60, y: 0 }, { profile_id: "other" });
  spawn(s, "a4", { x: 60, y: 0 }, { profile_id: "ally" });
  s.mark_dead("a4");
  s.drain_events();
  const sc = s.tick("c1", 0.1, [{ id: "player", x: 60, y: 0 }]);
  assert.deepStrictEqual([sc.mode, sc.target_id], ["chase", "player"]);
  const evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), [
    "state_changed", "alerted", "state_changed", "target_acquired", "call_for_help",
    "state_changed", "alerted", "target_acquired"
  ]);
  const call = evs[4];
  assert.strictEqual(call.behavior_id, "c1");
  assert.deepStrictEqual(call.payload, { caller_id: "c1", target_id: "player", radius: 150.0, helpers: ["a1"] });
  assert.deepStrictEqual(evs.slice(5).map((e) => e.behavior_id), ["a1", "a1", "a1"]);
  assert.deepStrictEqual(evs[5].payload, { from: "idle", to: "chase", reason: "called_for_help", caller_id: "c1" });
  assert.strictEqual(evs[6].payload.will_engage, true);
  assert.strictEqual(evs[7].payload.reason, "called_for_help");
  const a1 = s.get_view("a1");
  assert.deepStrictEqual([a1.state, a1.target_id, a1.last_decision.mode], ["chase", "player", "chase"]);
  assert.strictEqual(a1.last_decision.target_id, "player");
  assert.strictEqual(s.get_view("a2").state, "idle");
  assert.strictEqual(s.get_view("a3").state, "idle");
  assert.strictEqual(s.get_view("a4").state, "dead");
  assert.ok(a1.revision > 0);
  s.drain_events();
  s.set_position("c1", { x: 0, y: 0 });
  s.tick("c1", 0.1, [{ id: "player", x: 60, y: 0 }]);
  assert.ok(!s.drain_events().some((e) => e.type === "call_for_help"));
});

test("60 social aggro on_damaged/force_target/clear & solo", () => {
  const s = gm.create_enemy_behavior_system();
  assert.strictEqual(s.register_profile(prof({ id: "caller", alert_delay: 0, social_aggro: { enabled: true, radius: 200.0 } })).ok, true);
  assert.strictEqual(s.register_profile(prof({ id: "ally", alert_delay: 0 })).ok, true);
  spawn(s, "c1", { x: 0, y: 0 });
  spawn(s, "a1", { x: 30, y: 0 }, { profile_id: "ally" });
  s.drain_events();
  const r = s.on_damaged("c1", { id: "hero", x: 20, y: 0 });
  assert.strictEqual(r.provoked, true);
  let evs = s.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), [
    "state_changed", "provoked", "target_acquired", "call_for_help",
    "state_changed", "alerted", "target_acquired"
  ]);
  assert.deepStrictEqual(evs[3].payload.helpers, ["a1"]);
  assert.strictEqual(evs[3].payload.target_id, "hero");
  assert.strictEqual(s.get_view("a1").target_id, "hero");
  s.tick("c1", 0.1, [{ id: "hero", x: 20, y: 0 }]);
  assert.ok(!s.drain_events().some((e) => e.type === "call_for_help"));
  s.force_target("c1", { id: "boss", x: 20, y: 0 });
  evs = s.drain_events();
  const call = evs.filter((e) => e.type === "call_for_help")[0];
  assert.ok(!!call);
  assert.deepStrictEqual(call.payload.helpers, ["a1"]);
  assert.strictEqual(call.payload.target_id, "boss");
  assert.strictEqual(s.get_view("a1").target_id, "boss");
  s.clear_target("c1", "manual");
  assert.strictEqual(s.get_view("c1").state, "return");
  s.drain_events();
  s.on_damaged("c1", { id: "hero", x: 20, y: 0 });
  assert.ok(s.drain_events().some((e) => e.type === "call_for_help"));
  const s2 = sysWith(prof({ id: "lone", team: null, social_aggro: { enabled: true, radius: 200.0 }, alert_delay: 0 }));
  spawn(s2, "c1", { x: 0, y: 0 });
  s2.tick("c1", 0.1, [{ id: "player", x: 20, y: 0 }]);
  const call2 = s2.drain_events().filter((e) => e.type === "call_for_help");
  assert.strictEqual(call2.length, 1);
  assert.deepStrictEqual(call2[0].payload.helpers, []);
});

test("61 P1 camelCase aliases & default profiles", () => {
  const s = gm.create_enemy_behavior_system();
  const ps = gm.create_default_profiles();
  assert.strictEqual(ps.length, 4);
  ps.forEach((p) => {
    assert.strictEqual(p.perception.shape, "circle");
    assert.strictEqual(p.threat_table.enabled, false);
    assert.strictEqual(p.social_aggro.enabled, false);
  });
  s.registerProfile(prof({ id: "th", threat_table: { enabled: true }, social_aggro: { enabled: true, radius: 100 }, alert_delay: 0 }));
  spawn(s, "m1");
  assert.strictEqual(s.setFacing("m1", { x: 2, y: 0 }).facing.x, 1);
  assert.strictEqual(s.setLosProvider(null).has_provider, false);
  assert.strictEqual(s.addThreat("m1", "hero", 4).applied, true);
  assert.deepStrictEqual(s.getThreatTable("m1"), [{ target_id: "hero", threat: 4 }]);
  const d = gm.demo_run();
  assert.deepStrictEqual(d.cases.p1_fov.outside, ["idle", "idle"]);
  assert.deepStrictEqual(d.cases.p1_fov.inside, ["chase", "chase_target", "player"]);
  assert.strictEqual(d.cases.p1_threat.target, "B");
  assert.strictEqual(d.cases.p1_threat.switch_reason, "threat");
  assert.deepStrictEqual(d.cases.p1_social.helpers, ["a1"]);
  assert.deepStrictEqual(d.cases.p1_social.ally, ["chase", "player"]);
  assert.deepStrictEqual([d.cases.p1_social.far, d.cases.p1_social.other_team], ["idle", "idle"]);
  assert.strictEqual(gm.VERSION, "0.3.0");
});

test("62 P1 hearing, stealth & target validation", () => {
  const p = prof({
    alert_radius: 80, chase_radius: 300,
    perception: { shape: "cone", fov_degrees: 30, requires_los: true, hearing_radius: 150 }
  });
  const s = sysWith(p);
  s.set_los_provider(() => false);
  spawn(s, "m1");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "q", x: 120, y: 0, noise_level: 0 }]).mode, "idle");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "ally", x: 120, y: 0, noise_level: 1, team: "monster" }]).mode, "idle");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "dead", x: 120, y: 0, noise_level: 1, alive: false }]).mode, "idle");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "far", x: 200, y: 0, noise_level: 1 }]).mode, "idle");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "sneak", x: 120, y: 0, noise_level: 1, stealth: 5 }]).mode, "idle");
  const d = s.tick("m1", 0.1, [{ id: "loud", x: 120, y: 0, noise_level: 1 }]);
  assert.strictEqual(d.mode, "investigate");
  assert.strictEqual(d.reason, "investigate_move");
  assert.deepStrictEqual(d.move_goal, { x: 120, y: 0 });
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["noise_heard", "state_changed"]);
  assert.deepStrictEqual(ev[0].payload, {
    target_id: "loud", position: { x: 120, y: 0 }, distance: 120,
    noise_level: 1, stealth: 0, effective_range: 150
  });
  const s2 = sysWith(prof({ alert_radius: 80, perception: { shape: "circle", hearing_radius: 150 } }));
  spawn(s2, "m1");
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "gun", x: 200, y: 0, noise_level: 2 }]).mode, "investigate");
  for (const [field, raw] of [
    ["target.stealth", { id: "x", x: 1, y: 0, stealth: -1 }],
    ["target.noise_level", { id: "x", x: 1, y: 0, noise_level: -1 }],
    ["target.tags", { id: "x", x: 1, y: 0, tags: [1] }],
    ["target.hp", { id: "x", x: 1, y: 0, hp: -1 }],
    ["target.priority", { id: "x", x: 1, y: 0, priority: "high" }]
  ]) {
    const r = s2.tick("m1", 0.1, [raw]);
    assert.strictEqual(r.error, "invalid_target");
    assert.strictEqual(r.field, field);
  }
  for (const bad of [-1, "x", true]) {
    const r = s2.register_profile(prof({ id: "bad", perception: { hearing_radius: bad } }));
    assert.strictEqual(r.error, "invalid_profile");
    assert.strictEqual(r.field, "perception.hearing_radius");
  }
});

test("63 P1 investigate -> search -> return & chase loss search", () => {
  const p = prof({
    alert_radius: 80, chase_radius: 300,
    perception: { shape: "circle", hearing_radius: 150 },
    search: { enabled: true, duration: 1.0 }
  });
  const s = sysWith(p);
  spawn(s, "m1");
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "r", x: 120, y: 0, noise_level: 1 }]).mode, "investigate");
  s.drain_events();
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "r", x: 120, y: 0, noise_level: 1 }]).mode, "investigate");
  assert.deepStrictEqual(s.drain_events(), []);
  s.set_position("m1", { x: 120, y: 0 });
  const d3 = s.tick("m1", 0.1, []);
  assert.strictEqual(d3.mode, "search");
  assert.strictEqual(d3.move_goal, null);
  assert.deepStrictEqual(s.drain_events().map((e) => e.type), ["state_changed", "search_started"]);
  assert.strictEqual(s.get_view("m1").timers.search_remaining, 1);
  s.tick("m1", 0.4, []);
  assert.ok(Math.abs(s.get_view("m1").timers.search_remaining - 0.6) < 1e-9);
  const d5 = s.tick("m1", 0.6, []);
  assert.strictEqual(d5.mode, "return");
  assert.deepStrictEqual(s.drain_events().map((e) => e.type),
    ["search_finished", "state_changed", "return_started"]);
  // chase loss -> last known search
  const s2 = sysWith(prof({ alert_radius: 50, chase_radius: 300, forget_delay: 0.5, search: { enabled: true, duration: 1.0 } }));
  spawn(s2, "m1");
  s2.force_target("m1", { id: "hero", x: 40, y: 0 });
  s2.drain_events();
  const lost = s2.tick("m1", 0.5, []);
  assert.strictEqual(lost.mode, "investigate");
  assert.strictEqual(lost.reason, "investigate_move");
  assert.deepStrictEqual(s2.drain_events().map((e) => e.type), ["target_lost", "state_changed"]);
  const s3 = sysWith(prof({ alert_radius: 50, chase_radius: 300, forget_delay: 0.5, search: { enabled: false, duration: 1.0 } }));
  spawn(s3, "m1");
  s3.force_target("m1", { id: "hero", x: 40, y: 0 });
  s3.drain_events();
  assert.strictEqual(s3.tick("m1", 0.5, []).mode, "return");
  assert.strictEqual(s3.get_view("m1").last_known_position, null);
});

test("64 P1 search sees target / hears again / passive noticed", () => {
  const p = prof({
    alert_radius: 80, chase_radius: 300,
    perception: { shape: "circle", hearing_radius: 150 },
    search: { enabled: true, duration: 2.0 }
  });
  const s = sysWith(p);
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "r", x: 100, y: 0, noise_level: 1 }]);
  s.set_position("m1", { x: 100, y: 0 });
  s.tick("m1", 0.1, []);
  s.drain_events();
  const d = s.tick("m1", 0.1, [{ id: "r", x: 130, y: 0 }]);
  assert.strictEqual(d.mode, "chase");
  assert.strictEqual(d.target_id, "r");
  assert.deepStrictEqual(s.drain_events().map((e) => e.type),
    ["state_changed", "alerted", "state_changed", "target_acquired"]);
  const s2 = sysWith(prof({
    alert_radius: 80, chase_radius: 300,
    perception: { shape: "circle", requires_los: true, hearing_radius: 150 },
    search: { enabled: true, duration: 2.0 }
  }));
  s2.set_los_provider(() => false);
  spawn(s2, "m1");
  s2.tick("m1", 0.1, [{ id: "r", x: 50, y: 0, noise_level: 1 }]);
  s2.set_position("m1", { x: 50, y: 0 });
  s2.tick("m1", 0.1, []);
  s2.drain_events();
  const dh = s2.tick("m1", 0.1, [{ id: "r", x: 120, y: 0, noise_level: 1 }]);
  assert.strictEqual(dh.mode, "investigate");
  assert.deepStrictEqual(s2.drain_events().map((e) => e.type), ["noise_heard", "state_changed"]);
  const s3 = sysWith(prof({
    initiative: "passive", alert_radius: 80, chase_radius: 300,
    perception: { shape: "circle", requires_los: true, hearing_radius: 150 },
    search: { enabled: true, duration: 2.0 }
  }));
  s3.set_los_provider(() => false);
  spawn(s3, "m1");
  s3.tick("m1", 0.1, [{ id: "r", x: 50, y: 0, noise_level: 1 }]);
  s3.set_position("m1", { x: 50, y: 0 });
  s3.tick("m1", 0.1, []);
  s3.drain_events();
  s3.set_los_provider(() => true);
  const dp = s3.tick("m1", 0.1, [{ id: "r", x: 60, y: 0 }]);
  assert.strictEqual(dp.mode, "search");
  assert.strictEqual(s3.get_view("m1").state, "search");
  assert.deepStrictEqual(s3.drain_events().map((e) => e.type), ["alerted"]);
});

test("65 P1 target selector modes & override", () => {
  const s = gm.create_enemy_behavior_system();
  assert.strictEqual(s.register_profile(prof({ id: "tag", target_selector: { mode: "tag_priority", tag_order: ["healer", "dps"] } })).ok, true);
  assert.strictEqual(s.register_profile(prof({ id: "th", threat_table: { enabled: true }, target_selector: "highest_threat" })).ok, true);
  spawn(s, "m1");
  const targets = [
    { id: "tank", x: 10, y: 0, tags: ["tank"] },
    { id: "dps", x: 30, y: 0, tags: ["dps"] },
    { id: "healer_far", x: 80, y: 0, tags: ["healer"] },
    { id: "healer_near", x: 60, y: 0, tags: ["healer"], priority: 5 }
  ];
  const d = s.tick("m1", 0.1, targets);
  assert.strictEqual(d.target_id, "healer_near");
  assert.deepStrictEqual(s.get_view("m1").target_selector, { mode: "tag_priority", tag_order: ["healer", "dps"] });
  const r = s.set_target_selector("m1", { mode: "lowest_hp" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.override, true);
  assert.deepStrictEqual(r.selector, { mode: "lowest_hp", tag_order: [] });
  spawn(s, "m2", { x: 300, y: 0 }, { profile_id: "tag" });
  s.set_target_selector("m2", "lowest_hp");
  const hp = s.tick("m2", 0.1, [
    { id: "no_hp", x: 305, y: 0 },
    { id: "hp80", x: 310, y: 0, hp: 80 },
    { id: "hp20", x: 350, y: 0, hp: 20 }
  ]);
  assert.strictEqual(hp.target_id, "hp20");
  const cleared = s.set_target_selector("m2", null);
  assert.strictEqual(cleared.override, false);
  assert.strictEqual(cleared.selector.mode, "tag_priority");
  const s2 = sysWith(prof({ alert_radius: 200, chase_radius: 300, threat_table: { enabled: true }, target_selector: { mode: "highest_threat" } }));
  spawn(s2, "m1");
  s2.add_threat("m1", "low", 1);
  s2.add_threat("m1", "high", 5);
  assert.strictEqual(s2.tick("m1", 0.1, [{ id: "low", x: 10, y: 0 }, { id: "high", x: 50, y: 0 }]).target_id, "high");
  assert.deepStrictEqual(
    [s.set_target_selector("m1", { mode: "tag_priority", tag_order: [] }).field,
      s.set_target_selector("m1", "bogus").field,
      s.set_target_selector("nope", "nearest").error],
    ["selector.tag_order", "selector.mode", "unknown_behavior"]);
  s.mark_dead("m1");
  assert.strictEqual(s.set_target_selector("m1", "nearest").error, "behavior_dead");
});

test("66 P1 patrol waypoint reached event", () => {
  const p = prof({
    initiative: "passive", alert_radius: 10,
    patrol: { mode: "route", loop: "loop", wait_seconds: 0, route: [{ x: 20, y: 0 }, { x: 40, y: 0 }] }
  });
  const s = sysWith(p);
  spawn(s, "m1", { x: 20, y: 0 });
  const d = s.tick("m1", 0.1, []);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["patrol_waypoint_reached"]);
  assert.deepStrictEqual(ev[0].payload, { index: 0, goal: { x: 20, y: 0 }, mode: "route", wait_seconds: 0 });
  assert.deepStrictEqual(d.move_goal, { x: 40, y: 0 });
  s.tick("m1", 0.1, []);
  assert.deepStrictEqual(s.drain_events(), []);
  const p2 = prof({
    initiative: "passive", alert_radius: 10,
    patrol: { mode: "route", loop: "pingpong", wait_seconds: 1, route: [{ x: 20, y: 0 }, { x: 40, y: 0 }] }
  });
  const s2 = sysWith(p2);
  spawn(s2, "m1", { x: 20, y: 0 });
  s2.tick("m1", 0.2, []);
  assert.deepStrictEqual(s2.drain_events().map((e) => e.type), ["patrol_waypoint_reached"]);
  s2.tick("m1", 0.3, []);
  assert.deepStrictEqual(s2.drain_events(), []);
  s2.tick("m1", 1.0, []);
  assert.deepStrictEqual(s2.get_view("m1").patrol_progress.goal, { x: 40, y: 0 });
  const s3 = sysWith(prof({ initiative: "passive", alert_radius: 10, patrol: { mode: "radius", radius: 30, wait_seconds: 0 } }));
  spawn(s3, "m1");
  s3.set_position("m1", { x: 30, y: 0 });
  const d4 = s3.tick("m1", 0.1, []);
  assert.deepStrictEqual(s3.drain_events().map((e) => e.type), ["patrol_waypoint_reached"]);
  assert.deepStrictEqual(d4.move_goal, { x: -30, y: 0 });
});

test("67 P1 set_profile boss phase & phase_tag", () => {
  const s = gm.create_enemy_behavior_system();
  s.register_profile(prof({ id: "b1", alert_radius: 100, chase_radius: 300, phase_tag: "phase1" }));
  s.register_profile(prof({ id: "b2", alert_radius: 220, chase_radius: 400, phase_tag: "phase2", patrol: { mode: "radius", radius: 20 } }));
  spawn(s, "boss", { x: 0, y: 0 }, { profile_id: "b1" });
  s.tick("boss", 0.1, [{ id: "hero", x: 50, y: 0 }]);
  assert.strictEqual(s.get_view("boss").phase_tag, "phase1");
  s.drain_events();
  const r = s.set_profile("boss", "b2");
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual([r.profile_id, r.phase_tag, r.state], ["b2", "phase2", "patrol"]);
  const ev = s.drain_events();
  assert.deepStrictEqual(ev.map((e) => e.type), ["profile_switched", "state_changed"]);
  assert.deepStrictEqual(ev[0].payload, {
    from_profile_id: "b1", to_profile_id: "b2", phase_tag: "phase2",
    from_state: "chase", to_state: "patrol"
  });
  const v = s.get_view("boss");
  assert.deepStrictEqual([v.profile_id, v.phase_tag, v.state, v.target_id], ["b2", "phase2", "patrol", null]);
  assert.deepStrictEqual(v.patrol_progress.goal, { x: 20, y: 0 });
  const r2 = s.set_profile("boss", "b1", { phase_tag: "enraged" });
  assert.strictEqual(r2.phase_tag, "enraged");
  assert.deepStrictEqual(s.drain_events().map((e) => e.type), ["profile_switched", "state_changed"]);
  const r3 = s.set_profile("boss", "b1", { phase_tag: "enraged2" });
  assert.strictEqual(r3.phase_tag, "enraged2");
  assert.deepStrictEqual(s.drain_events().map((e) => e.type), ["profile_switched"]);
  assert.strictEqual(s.set_profile("boss", "nope").error, "unknown_profile");
  assert.strictEqual(s.set_profile("nope", "b2").error, "unknown_behavior");
  assert.strictEqual(s.set_profile("boss", "b2", { phase_tag: 1 }).error, "invalid_phase_tag");
  assert.strictEqual(s.set_profile("boss", "b2", { x: 1 }).field, "options.x");
  s.mark_dead("boss");
  assert.strictEqual(s.set_profile("boss", "b2").error, "behavior_dead");
});

test("68 P1 snapshot roundtrip, partial & validation", () => {
  const p = prof({
    initiative: "passive", alert_radius: 120, chase_radius: 220, alert_delay: 0.2, forget_delay: 0.5, team: "monster",
    patrol: { mode: "radius", radius: 30, wait_seconds: 0.5 },
    perception: { shape: "circle", hearing_radius: 90 },
    threat_table: { enabled: true },
    search: { enabled: true, duration: 1.5 },
    target_selector: { mode: "lowest_hp" },
    phase_tag: "p1"
  });
  const s = sysWith(p);
  spawn(s, "m1");
  s.tick("m1", 0.1, [{ id: "hero", x: 40, y: 0, hp: 10 }]);
  s.add_threat("m1", "hero", 2.5);
  s.set_target_selector("m1", { mode: "tag_priority", tag_order: ["healer"] });
  s.force_target("m1", { id: "hero", x: 40, y: 0 });
  let snap = s.export_snapshot();
  assert.strictEqual(snap.schema, gm.SNAPSHOT_SCHEMA);
  assert.strictEqual(snap.version, "0.3.0");
  assert.strictEqual(snap.profiles.length, 1);
  assert.strictEqual(snap.behaviors.length, 1);
  const b = snap.behaviors[0];
  assert.deepStrictEqual(b.threat_table, { hero: 3.5 });
  assert.deepStrictEqual(b.selector_override, { mode: "tag_priority", tag_order: ["healer"] });
  assert.deepStrictEqual([b.state, b.phase_tag, b.search_remaining], ["chase", null, 0]);
  snap.behaviors[0].position.x = 999;
  assert.deepStrictEqual(s.get_view("m1").position, { x: 0, y: 0 });
  snap = s.export_snapshot("m1");
  assert.strictEqual(snap.behaviors.length, 1);
  assert.strictEqual(s.export_snapshot("nope").error, "unknown_behavior");
  const s2 = gm.create_enemy_behavior_system();
  s2.set_los_provider(() => true);
  const imp = s2.import_snapshot(snap);
  assert.deepStrictEqual(imp, { ok: true, profile_count: 1, behavior_count: 1, revision: snap.revision });
  assert.deepStrictEqual(s2.get_view("m1"), s.get_view("m1"));
  const d1 = s.tick("m1", 0.1, [{ id: "hero", x: 45, y: 0, hp: 10 }]);
  const d2 = s2.tick("m1", 0.1, [{ id: "hero", x: 45, y: 0, hp: 10 }]);
  assert.deepStrictEqual(d2, d1);
  s2.drain_events();
  s2.import_snapshot(snap);
  assert.strictEqual(s2.get_summary().behavior_count, 1);
  assert.deepStrictEqual(s2.drain_events(), []);
  // validation
  const badTop = [
    ["snapshot", "x"], ["schema", Object.assign({}, snap, { schema: "bad" })],
    ["zzz", Object.assign({}, snap, { zzz: 1 })],
    ["profiles", Object.assign({}, snap, { profiles: {} })],
    ["behaviors", Object.assign({}, snap, { behaviors: "x" })],
    ["revision", Object.assign({}, snap, { revision: -1 })]
  ];
  for (const [field, raw] of badTop) {
    const r = s2.import_snapshot(raw);
    assert.strictEqual(r.error, "invalid_snapshot");
    assert.strictEqual(r.field, field);
  }
  const mut = (fn) => {
    const c = JSON.parse(JSON.stringify(snap));
    fn(c);
    return c;
  };
  const badFields = [
    ["behaviors[0].zzz", (c) => { c.behaviors[0].zzz = 1; }],
    ["behaviors[0].state", (c) => { c.behaviors[0].state = "fly"; }],
    ["behaviors[0].profile_id", (c) => { c.behaviors[0].profile_id = "nope"; }],
    ["behaviors[0].alert_remaining", (c) => { c.behaviors[0].alert_remaining = -1; }],
    ["behaviors[0].patrol_dir", (c) => { c.behaviors[0].patrol_dir = 2; }],
    ["behaviors[0].patrol_reached", (c) => { c.behaviors[0].patrol_reached = 1; }],
    ["behaviors[0].selector_override.mode", (c) => { c.behaviors[0].selector_override = { mode: "bad" }; }],
    ["behaviors[0].threat_table.a", (c) => { c.behaviors[0].threat_table = { a: -1 }; }]
  ];
  for (const [field, fn] of badFields) {
    const r = s2.import_snapshot(mut(fn));
    assert.strictEqual(r.error, "invalid_snapshot");
    assert.strictEqual(r.field, field);
  }
  const missing = mut((c) => { delete c.behaviors[0].search_remaining; });
  assert.strictEqual(s2.import_snapshot(missing).field, "behaviors[0].search_remaining");
  const dupP = mut((c) => { c.profiles.push(JSON.parse(JSON.stringify(c.profiles[0]))); });
  assert.strictEqual(s2.import_snapshot(dupP).field, "profiles[1].id");
  const dupB = mut((c) => { c.behaviors.push(JSON.parse(JSON.stringify(c.behaviors[0]))); });
  assert.strictEqual(s2.import_snapshot(dupB).field, "behaviors[1].id");
  assert.strictEqual(s2.get_summary().behavior_count, 1);
  assert.ok(s2.tick("m1", 0.1, []).mode);
});

test("69 P1 path provider slot & reset", () => {
  const s = sysWith(prof({ alert_radius: 200, chase_radius: 300 }));
  spawn(s, "m1");
  assert.strictEqual(s.set_path_provider("x").error, "invalid_path_provider");
  assert.strictEqual(s.set_path_provider("x").field, "provider");
  const rec = [];
  const provider = (a, b) => {
    rec.push([a, b]);
    return [a, { x: (a.x + b.x) / 2, y: a.y + 5 }, b];
  };
  assert.deepStrictEqual(s.set_path_provider(provider), { ok: true, has_provider: true });
  const d = s.tick("m1", 0.1, [{ id: "hero", x: 60, y: 0 }]);
  assert.deepStrictEqual(d.move_goal, { x: 60, y: 0 });
  assert.deepStrictEqual(d.path, [{ x: 0, y: 0 }, { x: 30, y: 5 }, { x: 60, y: 0 }]);
  assert.deepStrictEqual(rec[rec.length - 1], [{ x: 0, y: 0 }, { x: 60, y: 0 }]);
  assert.strictEqual(s.tick("m1", 0, [{ id: "hero", x: 10, y: 0 }]).path, null);
  s.set_path_provider(() => { throw new Error("boom"); });
  assert.deepStrictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 60, y: 0 }]).path, []);
  s.set_path_provider(() => null);
  assert.deepStrictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 60, y: 0 }]).path, []);
  s.set_path_provider(() => [{ x: 1, y: 2 }, "bad", { x: "x", y: 3 }, { x: 4, y: 5 }]);
  assert.deepStrictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 60, y: 0 }]).path,
    [{ x: 1, y: 2 }, { x: 4, y: 5 }]);
  assert.deepStrictEqual(s.set_path_provider(null), { ok: true, has_provider: false });
  assert.strictEqual(s.tick("m1", 0.1, [{ id: "hero", x: 60, y: 0 }]).path, null);
  s.set_path_provider(provider);
  s.reset_runtime();
  s.reset();
  assert.strictEqual(s.get_summary().behavior_count, 0);
  assert.strictEqual(s.register_profile(prof({ alert_radius: 200, chase_radius: 300 })).ok, true);
  const d2 = (() => {
    spawn(s, "m1");
    return s.tick("m1", 0.1, [{ id: "hero", x: 60, y: 0 }]).path;
  })();
  assert.strictEqual(d2, null);
});

test("70 P1 constants, demo contract & camelCase aliases", () => {
  assert.strictEqual(gm.SNAPSHOT_SCHEMA, "gameplug.enemy_behavior_snapshot/1.0");
  assert.deepStrictEqual(gm.STATES, ["idle", "alert", "patrol", "investigate", "search", "chase", "return", "dead"]);
  assert.strictEqual(gm.EVENT_TYPES.length, 15);
  assert.strictEqual(new Set(gm.EVENT_TYPES).size, 15);
  assert.strictEqual(gm.FAIL_REASONS.length, 21);
  assert.deepStrictEqual(gm.TARGET_SELECTOR_MODES, ["nearest", "lowest_hp", "highest_threat", "tag_priority"]);
  const s = gm.create_enemy_behavior_system();
  assert.strictEqual(typeof s.setPathProvider, "function");
  assert.strictEqual(typeof s.setTargetSelector, "function");
  assert.strictEqual(typeof s.setProfile, "function");
  assert.strictEqual(typeof s.exportSnapshot, "function");
  assert.strictEqual(typeof s.importSnapshot, "function");
  const d = gm.demo_run();
  assert.deepStrictEqual(d.cases.p1_hearing.heard, ["investigate", "investigate_move", { x: 120, y: 0 }]);
  assert.deepStrictEqual(d.cases.p1_selector, {
    tag: "healer", lowest_hp: "far_low", highest_threat: "th_high",
    bad_error: ["invalid_selector", "selector.tag_order"],
    view_selector: { mode: "lowest_hp", tag_order: [] }
  });
  assert.strictEqual(d.cases.p1_boss.switched, "phase2_enraged");
  assert.strictEqual(d.cases.p1_snapshot.view_equal, true);
  assert.strictEqual(d.cases.p1_patrol.payload.index, 0);
  assert.strictEqual(d.cases.p1_path.path.length, 3);
});

console.log("\n" + passed + " passed, " + failures.length + " failed");
if (failures.length) {
  failures.forEach((f) => console.log(" - " + f.name + ": " + (f.err && f.err.stack)));
  process.exit(1);
}