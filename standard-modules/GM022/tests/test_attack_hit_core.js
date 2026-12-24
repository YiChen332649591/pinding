#!/usr/bin/env node
/*
 * GM022 攻击判定 JS 核心单元测试（Node 原生 assert，无框架依赖）。
 * 运行：node tests/test_attack_hit_core.js
 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const gm = require(path.join(__dirname, "..", "standard", "web", "gm022_attack_hit_core.js"));

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log("  ok  " + name);
  } catch (err) {
    failures.push({ name: name, err: err });
    console.log("FAIL  " + name + "\n      " + (err && err.stack ? err.stack.split("\n").slice(0, 4).join("\n      ") : err));
  }
}
function approx(a, b, eps) {
  const e = eps === undefined ? 1e-9 : eps;
  return Math.abs(a - b) <= e;
}
function makeDef(id, shape, extra) {
  const d = {
    id: id, name: id,
    shape: shape || { type: "circle", radius: 10 },
    offset: { x: 0, y: 0 },
    motion: { mode: "attached" },
    lifetime_seconds: null,
    max_distance: null,
    faction: "all",
    exclude_source: false,
    max_hits_per_target: 1,
    rehit_interval: null,
    max_targets: null,
    stop_on_first_hit: false,
    payload: {},
    tags: ["test"],
    meta: {}
  };
  return Object.assign(d, extra || {});
}
function target(id, x, y, hurtboxes, extra) {
  const t = { id: id, team: "enemy", x: x, y: y };
  if (hurtboxes !== undefined) t.hurtboxes = hurtboxes;
  return Object.assign(t, extra || {});
}
function start(sys, defId, x, y, direction, extra) {
  return sys.start_attack(Object.assign({
    def_id: defId,
    source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: x || 0, y: y || 0 },
    direction_deg: direction || 0
  }, extra || {}));
}
function newSys(config) {
  const sys = gm.create_attack_hit_system(config);
  sys.register_attack_def(makeDef("d1"));
  return sys;
}
function clone(v) { return JSON.parse(JSON.stringify(v)); }

// ---------------------------------------------------------------- 1
test("constants and default config", () => {
  assert.strictEqual(gm.MODULE_CODE, "GM022");
  assert.strictEqual(gm.MODULE_ID, "generic:attack-hit");
  assert.deepStrictEqual(gm.PROVIDES, ["combat.hit", "combat.hit.view"]);
  assert.deepStrictEqual(gm.REQUIRES, []);
  assert.strictEqual(gm.CONFIG_SCHEMA, "gameplug.attack_hit_config/1.0");
  assert.strictEqual(gm.VIEW_SCHEMA, "gameplug.attack_hit_view/1.0");
  assert.strictEqual(gm.create_attack_hit_system().config.max_attacks, 256);
  assert.strictEqual(gm.create_attack_hit_system().config.default_hurtbox_radius, 14);
  assert.strictEqual(typeof gm.createAttackHitSystem, "function");
  assert.strictEqual(typeof gm.createDefaultAttackDefs, "function");
  assert.strictEqual(typeof gm.demoRun, "function");
});

// 2
test("config invalid matrix and strict false", () => {
  const cases = [[], "x", { schema: "bad" }, { max_attack_defs: 0 }, { max_attacks: -1 },
    { max_events: 0 }, { default_hurtbox_radius: 0 }, { strict_unknown_fields: 1 },
    { unknown: 1 }];
  for (const cfg of cases) {
    assert.throws(() => gm.create_attack_hit_system(cfg), (err) => {
      assert.ok(err instanceof gm.AttackHitError);
      assert.strictEqual(err.code, "invalid_config");
      return true;
    });
  }
  const strictOk = gm.create_attack_hit_system({ strict_unknown_fields: false, unknown: 1 });
  assert.strictEqual(strictOk.config.strict_unknown_fields, false);
});

// 3
test("config limits and failed start keeps auto id counter", () => {
  const s = gm.create_attack_hit_system({ max_attack_defs: 1, max_attacks: 1, max_events: 2 });
  assert.strictEqual(s.register_attack_def(makeDef("a")).ok, true);
  assert.strictEqual(s.register_attack_def(makeDef("b")).error, "attack_def_limit_reached");
  assert.strictEqual(start(s, "a").ok, true);
  assert.strictEqual(start(s, "a").error, "attack_limit_reached");
  assert.strictEqual(s.end_attack("atk_1").ok, true);
  assert.strictEqual(start(s, "a").attack.attack_id, "atk_2");
  const s2 = gm.create_attack_hit_system({ max_events: 2 });
  s2.register_attack_def(makeDef("a"));
  start(s2, "a"); start(s2, "a");
  s2.tick(0.1, [target("c", 0, 0)]);
  assert.strictEqual(s2.get_summary().pending_events, 2);
  assert.ok(s2.get_summary().dropped_events >= 1);
  const s3 = gm.create_attack_hit_system({ strict_unknown_fields: false });
  const r3 = s3.register_attack_def(Object.assign(makeDef("loose"), { extra_field: 1 }));
  assert.strictEqual(r3.ok, true);
  assert.strictEqual("extra_field" in r3.def, false);
});

// 4
test("7 default templates", () => {
  const defs = gm.create_default_attack_defs();
  assert.deepStrictEqual(defs.map((d) => d.id), [
    "melee_slash_sector", "melee_thrust_capsule", "aoe_circle", "aoe_rect",
    "arrow_linear", "piercing_bolt", "whirlwind_multi"]);
  const by = {};
  defs.forEach((d) => { by[d.id] = d; });
  assert.deepStrictEqual(by.melee_slash_sector.shape, { type: "sector", radius: 48, angle_deg: 120 });
  assert.deepStrictEqual(by.melee_slash_sector.offset, { x: 4, y: 0 });
  assert.deepStrictEqual(by.arrow_linear.motion, { mode: "linear", speed: 420 });
  assert.strictEqual(by.arrow_linear.max_distance, 360);
  assert.strictEqual(by.arrow_linear.stop_on_first_hit, true);
  assert.strictEqual(by.piercing_bolt.max_targets, 4);
  assert.strictEqual(by.whirlwind_multi.max_hits_per_target, 4);
  assert.strictEqual(by.whirlwind_multi.rehit_interval, 0.25);
  const sys = gm.create_attack_hit_system();
  defs.forEach((d) => assert.strictEqual(sys.register_attack_def(d).ok, true));
});

// 5
test("default template options", () => {
  assert.deepStrictEqual(gm.create_default_attack_defs({ only: ["arrow_linear", "aoe_circle"] }).map((d) => d.id),
    ["aoe_circle", "arrow_linear"]);
  assert.strictEqual(gm.create_default_attack_defs({ exclude: ["aoe_rect", "whirlwind_multi"] }).length, 5);
  const ov = gm.create_default_attack_defs({ overrides: { aoe_circle: { shape: { type: "circle", radius: 30 } } } });
  assert.strictEqual(ov.find((d) => d.id === "aoe_circle").shape.radius, 30);
  const ex = gm.create_default_attack_defs({ extra: [makeDef("custom_extra")] });
  assert.strictEqual(ex[ex.length - 1].id, "custom_extra");
  const bad = ["x", { unknown: 1 }, { only: "aoe_circle" }, { only: ["nope"] },
    { exclude: [1] }, { overrides: [] }, { overrides: { nope: {} } }, { extra: [{ id: "bad" }] }];
  for (const opt of bad) {
    assert.throws(() => gm.create_default_attack_defs(opt), (err) => {
      assert.ok(err instanceof gm.AttackHitError);
      assert.strictEqual(err.code, "invalid_argument");
      return true;
    });
  }
});

// 6
test("attack def validation matrix duplicate remove", () => {
  const sys = newSys();
  const base = makeDef("v1");
  const bads = [
    { id: "" }, { shape: { type: "triangle" } }, { shape: { type: "circle", radius: 0 } },
    { shape: { type: "rect", width: 10, height: 0 } },
    { shape: { type: "sector", radius: 10, angle_deg: 0 } },
    { shape: { type: "sector", radius: 10, angle_deg: 361 } },
    { shape: { type: "capsule", length: 0, radius: 2 } },
    { offset: { x: Infinity, y: 0 } }, { motion: { mode: "homing" } },
    { motion: { mode: "linear", speed: 0 } },
    { lifetime_seconds: 0 }, { max_distance: 100 },
    { motion: { mode: "linear", speed: 10 }, max_distance: -1 },
    { faction: "neutrals" }, { exclude_source: 1 }, { max_hits_per_target: 0 },
    { max_hits_per_target: 2 }, { max_hits_per_target: 2, rehit_interval: 0 },
    { max_hits_per_target: 1, rehit_interval: 0.2 },
    { max_targets: 0 }, { stop_on_first_hit: 1 },
    { max_hits_per_target: 2, rehit_interval: 0.2, stop_on_first_hit: true },
    { payload: [] }, { tags: [1] }, { meta: [] }, { unknown: 1 }
  ];
  for (const patch of bads) {
    const d = Object.assign(clone(base), patch);
    const res = sys.register_attack_def(d);
    assert.strictEqual(res.ok, false, JSON.stringify(patch));
    assert.strictEqual(res.error, "invalid_attack_def", JSON.stringify(patch));
  }
  const r = sys.register_attack_def(makeDef("d1"));
  assert.strictEqual(r.error, "duplicate_attack_def");
  const rev = sys.revision;
  start(sys, "d1");
  assert.strictEqual(sys.remove_attack_def("d1").error, "attack_def_in_use");
  assert.strictEqual(sys.revision, rev + 1);
  assert.strictEqual(sys.remove_attack_def("nope").error, "unknown_attack_def");
  assert.strictEqual(sys.end_attack("atk_1").ok, true);
  const rm = sys.remove_attack_def("d1");
  assert.deepStrictEqual(rm, { ok: true, def_id: "d1", removed: true, revision: rev + 3 });
  assert.strictEqual(sys.get_attack_def("d1"), null);
  assert.strictEqual(sys.has_attack_def("d1"), false);
});

// 7
test("start attack basic, auto id, normalization, deep copies, camel aliases", () => {
  const sys = newSys();
  const payload = { damage_pool: { physical: 3 } };
  const res = sys.startAttack({
    def_id: "d1",
    source: { id: "hero", x: 5, y: 6, team: "hero" },
    direction_deg: 450,
    payload: payload
  });
  assert.strictEqual(res.ok, true);
  const v = res.attack;
  assert.strictEqual(v.attack_id, "atk_1");
  assert.strictEqual(v.attackId, "atk_1");
  assert.strictEqual(v.defId, "d1");
  assert.strictEqual(v.direction_deg, 90);
  assert.strictEqual(v.directionDeg, 90);
  assert.deepStrictEqual(v.source, { id: "hero", team: "hero", x: 5, y: 6 });
  assert.deepStrictEqual(v.position, { x: 5, y: 6 });
  assert.strictEqual(v.active, true);
  assert.deepStrictEqual(v.payload, { damage_pool: { physical: 3 } });
  assert.strictEqual(v.totalHits, 0);
  assert.strictEqual(v.lifetimeSeconds, null);
  assert.strictEqual(v.maxDistance, null);
  payload.damage_pool.physical = 999;
  assert.strictEqual(sys.getAttackView("atk_1").payload.damage_pool.physical, 3);
  v.position.x = 999;
  assert.strictEqual(sys.get_attack_view("atk_1").position.x, 5);
  const evs = sys.drainEvents();
  assert.strictEqual(evs.length, 1);
  assert.deepStrictEqual(Object.keys(evs[0]).sort(), ["attack_id", "payload", "revision", "seq", "type"]);
  assert.strictEqual(evs[0].type, "attack_started");
  assert.deepStrictEqual(evs[0].payload, {
    attack_id: "atk_1", def_id: "d1", source_id: "hero",
    position: { x: 5, y: 6 }, direction_deg: 90, active: true, shape_type: "circle"
  });
  const res2 = sys.start_attack({ attack_id: "custom", def_id: "d1", source: { id: "hero", x: 1, y: 2 }, direction_deg: -90 });
  assert.strictEqual(res2.attack.direction_deg, 270);
  const res3 = sys.start_attack({ def_id: "d1", source: { id: "hero", x: 1, y: 2 } });
  assert.strictEqual(res3.attack.attack_id, "atk_2");
  assert.strictEqual(res3.attack.direction_deg, 0);
  // source direction fallback
  const res4 = sys.start_attack({ def_id: "d1", source: { id: "hero", x: 1, y: 2, direction_deg: 180 } });
  assert.strictEqual(res4.attack.direction_deg, 180);
});

// 8
test("start attack validation errors", () => {
  const sys = newSys();
  const base = { def_id: "d1", source: { id: "hero", x: 0, y: 0, team: "hero" }, position: { x: 0, y: 0 } };
  const cases = [
    [null, "invalid_attack"], [[], "invalid_attack"], [Object.assign({ unknown: 1 }, base), "invalid_attack"],
    [{ def_id: "", source: base.source }, "invalid_attack"],
    [{ def_id: "nope", source: base.source }, "unknown_attack_def"],
    [{ def_id: "d1", source: "x" }, "invalid_attack"],
    [{ def_id: "d1", source: { id: "h", x: "a", y: 0 } }, "invalid_position"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, position: "x" }, "invalid_position"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, position: { x: 0 } }, "invalid_position"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, direction_deg: "x" }, "invalid_position"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, active: 1 }, "invalid_attack"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, payload: [] }, "invalid_attack"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, lifetime_seconds: 0 }, "invalid_attack"],
    [{ def_id: "d1", source: { id: "h", x: 0, y: 0 }, max_distance: 50 }, "invalid_attack"]
  ];
  for (const [init, code] of cases) {
    const res = sys.start_attack(init);
    assert.strictEqual(res.ok, false, JSON.stringify(init));
    assert.strictEqual(res.error, code, JSON.stringify(init));
  }
  assert.strictEqual(start(sys, "d1", 0, 0, 0, { attack_id: "dup" }).ok, true);
  assert.strictEqual(start(sys, "d1", 0, 0, 0, { attack_id: "dup" }).error, "attack_exists");
  assert.strictEqual(sys.get_summary().active_attacks, 1);
});

// 9
test("offset rotates with direction", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("off", { type: "circle", radius: 5 }, { offset: { x: 10, y: 0 } }));
  start(sys, "off", 0, 0, 90);
  let hits = sys.tick(0.01, [target("hit", 0, 14, [{ type: "circle", radius: 1 }])]);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["hit"]);
  sys.reset_runtime();
  start(sys, "off", 0, 0, 90);
  hits = sys.tick(0.01, [target("miss", 10, 0, [{ type: "circle", radius: 1 }])]);
  assert.deepStrictEqual(hits, []);
});

// 10
test("circle-circle and circle-rect with tangency", () => {
  const sys = newSys();
  const cases = [
    [target("t", 15, 0, [{ type: "circle", radius: 5 }]), true],
    [target("t", 15.000001, 0, [{ type: "circle", radius: 5 }]), false],
    [target("t", 10, 0, [{ type: "circle", radius: 5 }]), true],
    [target("t", 0, 0), true]
  ];
  for (const [t, expected] of cases) {
    sys.reset_runtime();
    start(sys, "d1", 0, 0);
    assert.strictEqual(sys.tick(0.01, [t]).length > 0, expected, JSON.stringify(t));
  }
  sys.register_attack_def(makeDef("cr", { type: "circle", radius: 5 }));
  const hb = [{ id: "box", type: "rect", width: 10, height: 10, offset_x: 10 }];
  sys.reset_runtime(); start(sys, "cr", 0, 0);
  assert.strictEqual(sys.tick(0.01, [target("t", 0, 0, hb)]).length, 1);
  sys.reset_runtime(); start(sys, "cr", -0.001, 0);
  assert.deepStrictEqual(sys.tick(0.01, [target("t", 0, 0, hb)]), []);
});

// 11
test("rect-rect", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("rr", { type: "rect", width: 20, height: 10 }));
  const cases = [
    [[{ type: "rect", width: 10, height: 10, offset_x: 14 }], true],
    [[{ type: "rect", width: 10, height: 10, offset_x: 15.001 }], false],
    [[{ type: "rect", width: 4, height: 4 }], true],
    [[{ type: "circle", radius: 2, offset_x: 12 }], true],
    [[{ type: "circle", radius: 1, offset_x: 11.1 }], false]
  ];
  for (const [hbs, expected] of cases) {
    sys.reset_runtime(); start(sys, "rr", 0, 0);
    assert.strictEqual(sys.tick(0.01, [target("t", 0, 0, hbs)]).length > 0, expected, JSON.stringify(hbs));
  }
});

// 12
test("sector-circle rotations, edge, 360", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("sc", { type: "sector", radius: 50, angle_deg: 90 }));
  const cases = [
    [target("in", 30, 0, [{ type: "circle", radius: 1 }]), true],
    [target("edge", 30, 30, [{ type: "circle", radius: 1 }]), true],
    [target("out", 30, 32, [{ type: "circle", radius: 1 }]), false],
    [target("behind", -30, 0, [{ type: "circle", radius: 1 }]), false],
    [target("far", 60, 0, [{ type: "circle", radius: 1 }]), false],
    [target("vertex", 0, 0, [{ type: "circle", radius: 2 }]), true],
    [target("arc", 50, 0, [{ type: "circle", radius: 1 }]), true]
  ];
  for (const [t, expected] of cases) {
    sys.reset_runtime(); start(sys, "sc", 0, 0, 0);
    assert.strictEqual(sys.tick(0.01, [t]).length > 0, expected, JSON.stringify(t));
  }
  for (const [dir, tx, ty, expected] of [[90, 0, 30, true], [90, 30, 0, false], [180, -30, 0, true], [270, 0, -30, true]]) {
    sys.reset_runtime(); start(sys, "sc", 0, 0, dir);
    assert.strictEqual(sys.tick(0.01, [target("t", tx, ty, [{ type: "circle", radius: 1 }])]).length > 0, expected, [dir, tx, ty]);
  }
  sys.register_attack_def(makeDef("full", { type: "sector", radius: 30, angle_deg: 360 }));
  sys.reset_runtime(); start(sys, "full", 0, 0, 0);
  assert.strictEqual(sys.tick(0.01, [target("b", -25, 0, [{ type: "circle", radius: 1 }])]).length, 1);
});

// 13
test("sector-rect cases", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("sr", { type: "sector", radius: 50, angle_deg: 90 }));
  function run(hb, dir) {
    sys.reset_runtime(); start(sys, "sr", 0, 0, dir || 0);
    return sys.tick(0.01, [target("t", 0, 0, [hb])]).length === 1;
  }
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 20, offset_y: 2 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 20, offset_y: 22 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 50, offset_y: 0 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 20, offset_y: 60 }), false);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: -20, offset_y: 0 }), false);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: -20, offset_y: 0 }, 180), true);
  sys.register_attack_def(makeDef("sr_big", { type: "sector", radius: 20, angle_deg: 90 }));
  sys.reset_runtime(); start(sys, "sr_big", 0, 0, 0);
  assert.strictEqual(sys.tick(0.01, [target("t", 10, 0, [{ type: "rect", width: 100, height: 100 }])]).length, 1);
});

// 14
test("capsule-circle and capsule-rect", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("cc", { type: "capsule", length: 40, radius: 5 }));
  const cases = [
    [target("t", 0, 9, [{ type: "circle", radius: 4 }]), true],
    [target("t", 0, 9.01, [{ type: "circle", radius: 4 }]), false],
    [target("t", 26, 0, [{ type: "circle", radius: 1 }]), true],
    [target("t", 26.01, 0, [{ type: "circle", radius: 1 }]), false]
  ];
  for (const [t, expected] of cases) {
    sys.reset_runtime(); start(sys, "cc", 0, 0, 0);
    assert.strictEqual(sys.tick(0.01, [t]).length > 0, expected, JSON.stringify(t));
  }
  sys.reset_runtime(); start(sys, "cc", 0, 0, 90);
  assert.strictEqual(sys.tick(0.01, [target("t", 0, 24, [{ type: "circle", radius: 1 }])]).length, 1);
  sys.register_attack_def(makeDef("cr", { type: "capsule", length: 40, radius: 5 }));
  function run(hb, dir) {
    sys.reset_runtime(); start(sys, "cr", 0, 0, dir || 0);
    return sys.tick(0.01, [target("t", 0, 0, [hb])]).length === 1;
  }
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_y: 10 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_y: 10.01 }), false);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 29 }), true);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 36 }), false);
  assert.strictEqual(run({ type: "rect", width: 10, height: 10, offset_x: 10, offset_y: 0 }, 90), true);
});

// 15
test("hurtboxes default, multi first-intersection, sort, aliases", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("r", { type: "circle", radius: 20 }));
  start(sys, "r", 0, 0);
  let hits = sys.tick(0.01, [target("t", 0, 0)]);
  assert.strictEqual(hits[0].target_hurtbox_id, "default");
  assert.strictEqual(hits[0].targetHurtboxId, "default");
  assert.strictEqual(hits[0].attackId, "atk_1");
  assert.strictEqual(hits[0].hitOrder, 1);
  assert.strictEqual(hits[0].targetHitCount, 1);
  assert.deepStrictEqual(hits[0].hitPoint, { x: 0, y: 0 });
  sys.reset_runtime();
  const hbs = [{ id: "far", type: "circle", radius: 2, offset_x: 10 },
    { id: "near", type: "circle", radius: 2, offset_x: 0 },
    { id: "also", type: "circle", radius: 2, offset_x: 2 }];
  start(sys, "r", 0, 0);
  hits = sys.tick(0.01, [target("t", 0, 0, hbs)]);
  assert.strictEqual(hits[0].target_hurtbox_id, "far");
  sys.reset_runtime();
  start(sys, "r", 0, 0);
  hits = sys.tick(0.01, [target("t", 0, 0, [{ id: "a", type: "circle", radius: 2, offset_x: 100 }, { id: "b", type: "circle", radius: 2, offset_x: 5 }])]);
  assert.strictEqual(hits[0].target_hurtbox_id, "b");
  sys.register_attack_def(makeDef("big", { type: "circle", radius: 100 }));
  sys.reset_runtime(); start(sys, "big", 0, 0);
  hits = sys.tick(0.01, [target("b", 20, 0), target("a", 20, 0), target("near", 5, 0), target("c", 30, 0)]);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["near", "a", "b", "c"]);
  assert.deepStrictEqual(hits.map((h) => h.hit_order), [1, 2, 3, 4]);
});

// 16
test("target validation zero side effect", () => {
  const sys = newSys();
  start(sys, "d1", 0, 0);
  sys.drain_events();
  const beforeRev = sys.revision;
  const bads = [
    "x", [target("t", 0, 0), target("t", 1, 0)],
    [{ id: "", x: 0, y: 0 }], [{ id: "t", x: "a", y: 0 }],
    [{ id: "t", x: 0, y: 0, alive: 1 }],
    [{ id: "t", x: 0, y: 0, hurtboxes: "x" }],
    [{ id: "t", x: 0, y: 0, hurtboxes: [{ type: "circle", radius: 0 }] }],
    [{ id: "t", x: 0, y: 0, hurtboxes: [{ type: "rect", width: 1, height: 0 }] }],
    [{ id: "t", x: 0, y: 0, hurtboxes: [{ type: "box" }] }]
  ];
  for (const b of bads) {
    const res = sys.tick(0.1, b);
    assert.strictEqual(Array.isArray(res), false, JSON.stringify(b));
    assert.strictEqual(res.error, "invalid_target", JSON.stringify(b));
  }
  assert.strictEqual(sys.revision, beforeRev);
  assert.strictEqual(sys.list_attacks().length, 1);
  assert.strictEqual(sys.get_summary().failed_ticks, bads.length);
  assert.deepStrictEqual(sys.drain_events(), []);
  // 顶层未知字段 / meta 宽松忽略
  sys.reset_runtime(); start(sys, "d1", 0, 0);
  const hits = sys.tick(0.01, [{ id: "t", x: 5, y: 0, meta: { anything: [1, 2] }, extra_host_field: "ok" }]);
  assert.strictEqual(hits.length, 1);
});

// 17
test("faction / alive / exclude_source filters", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("opp", { type: "circle", radius: 100 }, { faction: "opponents", exclude_source: true }));
  const ts = [
    target("enemy", 10, 0, undefined, { team: "enemy" }),
    target("enemy2", 11, 0, undefined, { team: "enemy" }),
    target("ally", 12, 0, undefined, { team: "hero" }),
    target("noteam", 13, 0, undefined, { team: null }),
    target("dead", 14, 0, undefined, { team: "enemy", alive: false }),
    target("hero", 0, 0, undefined, { team: "hero" })
  ];
  start(sys, "opp", 0, 0);
  let hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["enemy", "enemy2", "noteam"]);
  sys.reset_runtime();
  sys.register_attack_def(makeDef("allies", { type: "circle", radius: 100 }, { faction: "allies" }));
  start(sys, "allies", 0, 0);
  hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["hero", "ally"]);
  sys.reset_runtime();
  sys.register_attack_def(makeDef("self", { type: "circle", radius: 100 }, { faction: "all", exclude_source: false }));
  start(sys, "self", 0, 0);
  hits = sys.tick(0.01, ts);
  assert.strictEqual(hits.length, 5);
  assert.ok(hits.some((h) => h.target_id === "hero"));
});

// 18
test("stop_on_first_hit and max_targets stop order", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("single", { type: "circle", radius: 100 }, { stop_on_first_hit: true, max_targets: 3 }));
  const ts = [target("b", 20, 0), target("a", 20, 0), target("near", 5, 0)];
  start(sys, "single", 0, 0);
  let hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["near"]);
  let evs = sys.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["attack_started", "attack_hit", "attack_stopped", "attack_ended"]);
  assert.strictEqual(evs[2].payload.reason, "first_hit");
  assert.strictEqual(evs[3].payload.reason, "stopped_on_hit");
  assert.strictEqual(evs[3].payload.stopped, true);
  assert.strictEqual(sys.get_attack_view("atk_1"), null);
  sys.register_attack_def(makeDef("max2", { type: "circle", radius: 100 }, { max_targets: 2 }));
  start(sys, "max2", 0, 0);
  hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["near", "a"]);
  evs = sys.drain_events();
  assert.strictEqual(evs[evs.length - 2].payload.reason, "max_targets");
  assert.strictEqual(evs[evs.length - 1].payload.reason, "stopped_on_max_targets");
  assert.strictEqual(sys.list_attacks().length, 0);
});

// 19
test("single dedup and active toggle keeps table", () => {
  const sys = newSys();
  start(sys, "d1", 0, 0);
  const t = target("t", 5, 0);
  assert.strictEqual(sys.tick(0.1, [t]).length, 1);
  assert.deepStrictEqual(sys.tick(0.1, [t]), []);
  assert.strictEqual(sys.set_attack_active("atk_1", false).changed, true);
  assert.deepStrictEqual(sys.tick(0.1, [t]), []);
  assert.strictEqual(sys.setAttackActive("atk_1", true).changed, true);
  assert.deepStrictEqual(sys.tick(0.1, [t]), []);
  assert.strictEqual(sys.get_attack_view("atk_1").hit_table.t.count, 1);
  assert.strictEqual(sys.get_attack_view("atk_1").hitTable.t.lastElapsed, 0.1);
  const r = sys.set_attack_active("atk_1", true);
  assert.strictEqual(r.changed, false);
  assert.strictEqual(r.ok, true);
});

// 20
test("multi-hit interval 0.25s × 4", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("whirl", { type: "circle", radius: 100 },
    { max_hits_per_target: 4, rehit_interval: 0.25, lifetime_seconds: 2.0 }));
  start(sys, "whirl", 0, 0);
  const t = target("t", 5, 0);
  const hitsByTick = [];
  const all = [];
  for (let i = 0; i < 20; i++) {
    const hits = sys.tick(0.05, [t]);
    hitsByTick.push(hits.length);
    all.push(...hits);
  }
  assert.deepStrictEqual(hitsByTick.map((n, i) => n ? i : -1).filter((i) => i >= 0), [0, 5, 10, 15]);
  assert.strictEqual(all.length, 4);
  assert.deepStrictEqual(all.map((h) => h.target_hit_count), [1, 2, 3, 4]);
  assert.deepStrictEqual(all.map((h) => h.repeat), [false, true, true, true]);
  assert.deepStrictEqual(all.map((h) => h.hit_order), [1, 2, 3, 4]);
});

// 21
test("linear motion active=false movement and max_distance end", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("arrow", { type: "circle", radius: 5 },
    { motion: { mode: "linear", speed: 100 }, max_distance: 50 }));
  start(sys, "arrow", 0, 0, 0, { active: false });
  sys.tick(0.2, [target("t", 20, 0)]);
  let v = sys.get_attack_view("atk_1");
  assert.ok(approx(v.position.x, 20));
  assert.ok(approx(v.traveled, 20));
  assert.strictEqual(v.total_hits, 0);
  const hits = sys.tick(0.3, [target("t", 50, 0)]);
  assert.deepStrictEqual(hits, []);
  assert.strictEqual(sys.get_attack_view("atk_1"), null);
  const evs = sys.drain_events();
  assert.strictEqual(evs[evs.length - 1].payload.reason, "max_distance");
  assert.strictEqual(evs[evs.length - 1].payload.stopped, false);
});

// 22
test("lifetime priority and dt=0", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("life", { type: "circle", radius: 5 },
    { motion: { mode: "linear", speed: 100 }, max_distance: 10, lifetime_seconds: 0.1 }));
  start(sys, "life", 0, 0);
  assert.deepStrictEqual(sys.tick(0.1, [target("t", 10, 0)]), []);
  let ev = sys.drain_events();
  assert.strictEqual(ev[ev.length - 1].payload.reason, "lifetime");
  start(sys, "life", 0, 0);
  assert.deepStrictEqual(sys.tick(0, [target("t", 0, 0)]), []);
  const v = sys.get_attack_view("atk_2");
  assert.strictEqual(v.elapsed, 0);
  assert.strictEqual(v.total_hits, 0);
});

// 23
test("host_driven, set_attack_position, traveled unchanged", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("hd", { type: "circle", radius: 10 }, { motion: { mode: "host_driven" } }));
  start(sys, "hd", 0, 0);
  sys.tick(0.1, [target("t", 100, 0)]);
  assert.deepStrictEqual(sys.get_attack_view("atk_1").position, { x: 0, y: 0 });
  const r = sys.set_attack_position("atk_1", { x: 100, y: 0, direction_deg: 180 });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.direction_deg, 180);
  assert.strictEqual(sys.tick(0.1, [target("t", 100, 0)]).length, 1);
  sys.register_attack_def(makeDef("lin", { type: "circle", radius: 5 },
    { motion: { mode: "linear", speed: 50 }, max_distance: 100 }));
  sys.reset_runtime();
  start(sys, "lin", 0, 0);
  sys.tick(0.2, []);
  assert.ok(approx(sys.get_attack_view("atk_1").traveled, 10));
  assert.strictEqual(sys.set_attack_position("atk_1", { x: 0, y: 0 }).ok, true);
  assert.ok(approx(sys.get_attack_view("atk_1").traveled, 10));
  assert.strictEqual(sys.set_attack_position("nope", { x: 0, y: 0 }).error, "unknown_attack");
  assert.strictEqual(sys.set_attack_position("atk_1", { x: 0 }).error, "invalid_position");
});

// 24
test("tick invalid dt zero side effect", () => {
  const sys = newSys();
  start(sys, "d1", 0, 0);
  sys.drain_events();
  const rev = sys.revision;
  const bads = [-0.1, 60.1, NaN, Infinity, "x", null, true];
  for (const dt of bads) {
    const res = sys.tick(dt, []);
    assert.strictEqual(Array.isArray(res), false);
    assert.strictEqual(res.error, "invalid_dt");
  }
  assert.strictEqual(sys.revision, rev);
  assert.strictEqual(sys.list_attacks().length, 1);
  assert.strictEqual(sys.get_summary().failed_ticks, bads.length);
  assert.deepStrictEqual(sys.drain_events(), []);
});

// 25
test("tick no active, event envelope, silent setters, end_by_source revision", () => {
  const sys = newSys();
  let before = sys.get_summary();
  assert.deepStrictEqual(sys.tick(0.1, [target("t", 0, 0)]), []);
  assert.strictEqual(sys.get_summary().revision, before.revision);
  assert.strictEqual(sys.get_summary().tick_calls, before.tick_calls + 1);
  start(sys, "d1", 0, 0);
  const rev = sys.revision;
  assert.deepStrictEqual(sys.tick(0.1, []), []);
  assert.strictEqual(sys.revision, rev + 1);
  sys.register_attack_def(makeDef("ev", { type: "circle", radius: 100 }, { lifetime_seconds: 0.5 }));
  sys.reset_runtime();
  start(sys, "ev", 0, 0);
  sys.drain_events();
  sys.set_attack_active("atk_1", false);
  sys.set_attack_position("atk_1", { x: 1, y: 1 });
  assert.deepStrictEqual(sys.drain_events(), []);
  sys.set_attack_active("atk_1", true);
  assert.strictEqual(sys.tick(0.1, [target("t", 0, 0)]).length, 1);
  const rev1 = sys.revision;
  const evs1 = sys.drain_events();
  assert.deepStrictEqual(evs1.map((e) => e.type), ["attack_hit"]);
  sys.tick(0.5, [target("t", 0, 0)]);
  const evs2 = sys.drain_events();
  assert.deepStrictEqual(evs2.map((e) => e.type), ["attack_ended"]);
  for (const e of evs1.concat(evs2)) {
    assert.deepStrictEqual(Object.keys(e).sort(), ["attack_id", "payload", "revision", "seq", "type"]);
  }
  assert.strictEqual(evs1[0].revision, rev1);
  assert.strictEqual(evs2[0].revision, sys.revision);
  assert.strictEqual(evs2[0].payload.reason, "lifetime");
  // end_attacks_by_source: 事件 revision 为新 revision
  sys.reset_runtime();
  start(sys, "d1", 0, 0, 0, { attack_id: "a1" });
  start(sys, "d1", 0, 0, 0, { attack_id: "a2", source: { id: "other", x: 0, y: 0, team: "enemy" } });
  sys.drain_events();
  const r2 = sys.end_attacks_by_source("other", "source_ended");
  assert.strictEqual(r2.ended_count, 1);
  assert.deepStrictEqual(r2.attack_ids, ["a2"]);
  const evs3 = sys.drain_events();
  assert.strictEqual(evs3[0].revision, r2.revision);
  assert.strictEqual(evs3[0].payload.reason, "source_ended");
});

// 26
test("event queue overflow and drain clone", () => {
  const s = gm.create_attack_hit_system({ max_events: 1 });
  s.register_attack_def(makeDef("a", { type: "circle", radius: 100 }));
  s.drain_events();
  start(s, "a");
  s.tick(0.01, [target("t", 0, 0)]);
  assert.strictEqual(s.get_summary().pending_events, 1);
  assert.strictEqual(s.get_summary().dropped_events, 1);
  const evs = s.drain_events();
  assert.strictEqual(evs[0].type, "attack_hit");
  evs[0].payload.target_id = "hacked";
  assert.deepStrictEqual(s.drain_events(), []);
  start(s, "a");
  s.tick(0.01, [target("t2", 1, 0)]);
  assert.strictEqual(s.drain_events()[0].payload.target_id, "t2");
});

// 27
test("query_hits readonly matches tick", () => {
  const sys = newSys();
  sys.register_attack_def(makeDef("q", { type: "circle", radius: 100 }, { lifetime_seconds: 1.0 }));
  start(sys, "q", 0, 0);
  const ts = [target("b", 20, 0), target("a", 5, 0)];
  const rev = sys.revision;
  const pendingBefore = sys.get_summary().pending_events;
  const pre = sys.query_hits("atk_1", ts);
  assert.deepStrictEqual(pre.map((h) => h.target_id), ["a", "b"]);
  assert.strictEqual(sys.revision, rev);
  assert.strictEqual(sys.get_summary().pending_events, pendingBefore);
  const hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["a", "b"]);
  assert.strictEqual(sys.query_hits("atk_1", ts).length, 0);
  sys.set_attack_active("atk_1", false);
  assert.deepStrictEqual(sys.query_hits("atk_1", ts), []);
  assert.strictEqual(sys.query_hits("nope", ts).error, "unknown_attack");
});

// 28
test("view, summary, deep copy, revision", () => {
  const sys = newSys();
  start(sys, "d1", 0, 0, 0, { payload: { nested: { a: [1, 2] } } });
  const v = sys.get_attack_view("atk_1");
  v.position.x = 999;
  v.payload.nested.a.push(3);
  v.hit_table.x = { count: 1 };
  const fresh = sys.get_attack_view("atk_1");
  assert.strictEqual(fresh.position.x, 0);
  assert.deepStrictEqual(fresh.payload.nested.a, [1, 2]);
  assert.strictEqual("x" in fresh.hit_table, false);
  const res = start(sys, "d1", 1, 1);
  res.attack.position.x = 888;
  assert.strictEqual(sys.get_view().attacks[1].position.x, 1);
  const rev0 = sys.revision;
  sys.tick(0.01, [target("t", 0, 0)]);
  assert.strictEqual(sys.revision, rev0 + 1);
  const view = sys.getView();
  assert.strictEqual(view.schema, gm.VIEW_SCHEMA);
  assert.strictEqual(view.module_id, gm.MODULE_ID);
  assert.strictEqual(view.summary.active_attacks, 2);
  assert.strictEqual(view.summary.revision, rev0 + 1);
});

// 29
test("end_attack and end_attacks_by_source", () => {
  const sys = newSys();
  start(sys, "d1", 0, 0, 0, { attack_id: "a1" });
  start(sys, "d1", 0, 0, 0, { attack_id: "a2", source: { id: "other", x: 0, y: 0, team: "enemy" } });
  sys.drain_events();
  const r = sys.endAttack("a1", "cancel");
  assert.strictEqual(r.reason, "cancel");
  assert.strictEqual(sys.end_attack("a1").error, "unknown_attack");
  assert.strictEqual(sys.end_attack("a2", 123).error, "invalid_argument");
  const evs = sys.drain_events();
  assert.strictEqual(evs[evs.length - 1].payload.reason, "cancel");
  const r2 = sys.end_attacks_by_source("other", "source_ended");
  assert.strictEqual(r2.ended_count, 1);
  assert.strictEqual(sys.end_attacks_by_source("none").ended_count, 0);
  assert.strictEqual(sys.end_attacks_by_source("").error, "invalid_argument");
});

// 30
test("reset_runtime and reset", () => {
  const sys = newSys();
  start(sys, "d1", 0, 0);
  sys.tick(0.01, [target("t", 0, 0)]);
  assert.strictEqual(sys.reset_runtime().ok, true);
  assert.deepStrictEqual(sys.list_attacks(), []);
  assert.strictEqual(sys.has_attack_def("d1"), true);
  assert.strictEqual(sys.revision, 0);
  assert.strictEqual(sys.get_summary().attacks_started, 0);
  sys.reset();
  assert.strictEqual(sys.has_attack_def("d1"), false);
  assert.deepStrictEqual(sys.list_attack_defs(), []);
  sys.register_attack_def(makeDef("d1"));
  assert.strictEqual(start(sys, "d1").attack.attack_id, "atk_1");
});

// 31
test("GM021 window + GM007 adapter scenario", () => {
  const sys = gm.create_attack_hit_system();
  sys.register_attack_def(gm.create_default_attack_defs({ only: ["melee_slash_sector"] })[0]);
  const hp = { c1: 10, c2: 30 };
  const ts = [
    target("c1", 34, 0, [{ id: "body", type: "circle", radius: 12 }], { team: "enemy" }),
    target("c2", 34, 18, [{ id: "body", type: "circle", radius: 12 }], { team: "enemy" })
  ];
  start(sys, "melee_slash_sector", 0, 0, 0, {
    active: false, payload: { damage_pool: { physical: 10, magical: 0, true: 0 }, weapon_id: "B" }
  });
  assert.deepStrictEqual(sys.tick(0.25, ts), []);
  assert.strictEqual(sys.set_attack_active("atk_1", true).ok, true);
  const hits = sys.tick(0.02, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id).sort(), ["c1", "c2"]);
  for (const h of hits) hp[h.target_id] -= h.payload.damage_pool.physical;
  assert.deepStrictEqual(hp, { c1: 0, c2: 20 });
  assert.deepStrictEqual(sys.tick(0.2, ts), []);
  assert.strictEqual(sys.end_attack("atk_1", "window_closed").ok, true);
  const ts2 = [Object.assign({}, ts[0], { alive: false }), ts[1]];
  start(sys, "melee_slash_sector", 0, 0);
  const hits2 = sys.tick(0.01, ts2);
  assert.deepStrictEqual(hits2.map((h) => h.target_id), ["c2"]);
});

// 32
test("Node / Python demo_run parity", () => {
  const jsOut = gm.demo_run();
  const pyBin = process.env.GM022_PYTHON || (fs.existsSync("python") ? "python" : "python");
  const pyCode = "import json,sys; sys.path.insert(0, r'" +
    path.join(__dirname, "..", "standard", "python").replace(/'/g, "\\'") +
    "'); import main as gm; print(json.dumps(gm.demo_run(), ensure_ascii=False, sort_keys=True))";
  const proc = spawnSync(pyBin, ["-X", "utf8", "-c", pyCode], { encoding: "utf8" });
  if (proc.status !== 0) throw new Error("python demo_run failed: " + (proc.stderr || proc.error));
  const pyOut = JSON.parse(proc.stdout);
  function compare(a, b, p) {
    if (a && b && typeof a === "object" && typeof b === "object") {
      if (Array.isArray(a) !== Array.isArray(b)) assert.fail("shape mismatch at " + p);
      if (Array.isArray(a)) {
        assert.strictEqual(a.length, b.length, "len mismatch at " + p);
        for (let i = 0; i < a.length; i++) compare(a[i], b[i], p + "[" + i + "]");
        return;
      }
      const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
      assert.deepStrictEqual(ka, kb, "keys mismatch at " + p);
      for (const k of ka) compare(a[k], b[k], p + "/" + k);
      return;
    }
    if (typeof a === "number" && typeof b === "number") {
      assert.ok(Math.abs(a - b) <= 1e-9, "number mismatch at " + p + ": " + a + " vs " + b);
      return;
    }
    assert.strictEqual(a, b, "value mismatch at " + p);
  }
  compare(jsOut, pyOut, "demo");
  assert.strictEqual(jsOut.defs.length, 7);
  assert.strictEqual(jsOut.summary.hits_total, 20);
  assert.strictEqual(jsOut.summary.attacks_stopped, 1);
});


// ================================================================ P1 (v0.2.0)
function t3(id, x, y, z, hurtboxes, extra) {
  return Object.assign({ id: id, team: "enemy", x: x, y: y, z: z,
    hurtboxes: hurtboxes }, extra || {});
}
function p1Sys() {
  const sys = gm.createAttackHitSystem();
  sys.register_attack_def(makeDef("bolt", { type: "circle", radius: 3 },
    { motion: { mode: "linear", speed: 20 }, lifetime_seconds: 5.0, max_distance: 100.0,
      faction: "opponents", payload: { damage: 5 } }));
  sys.register_attack_def(makeDef("ball3", { type: "sphere", radius: 8 },
    { motion: { mode: "static" }, faction: "opponents", payload: { damage: 2 } }));
  sys.register_attack_def(makeDef("cap3", { type: "capsule3d", length: 20, radius: 5 },
    { motion: { mode: "linear", speed: 10 }, lifetime_seconds: 5.0, max_distance: 100.0,
      faction: "opponents", payload: { damage: 2 } }));
  return sys;
}

// P1-1
test("P1 constants, schema and max_split_depth", () => {
  assert.strictEqual(gm.VERSION, "0.2.0");
  assert.strictEqual(gm.SNAPSHOT_SCHEMA, "gameplug.attack_hit_snapshot/1.0");
  for (const t of ["sphere", "capsule3d"]) {
    assert.ok(gm.SHAPE_TYPES.indexOf(t) >= 0);
    assert.ok(gm.HURTBOX_TYPES.indexOf(t) >= 0);
  }
  assert.deepStrictEqual(gm.BLOCKER_TYPES.slice().sort(), ["circle", "rect", "segment"]);
  assert.deepStrictEqual(gm.SPLIT_TRIGGERS.slice().sort(), ["on_end", "on_hit", "on_stop"]);
  assert.deepStrictEqual(gm.SPLIT_SPAWN_AT.slice().sort(), ["attack", "hit_point"]);
  assert.ok(gm.EVENT_TYPES.indexOf("attack_split") >= 0);
  assert.ok(gm.FAIL_REASONS.indexOf("invalid_blocker") >= 0);
  assert.ok(gm.FAIL_REASONS.indexOf("invalid_snapshot") >= 0);
  assert.strictEqual(gm.DEFAULT_CONFIG.max_split_depth, 2);
  assert.strictEqual(gm.create_attack_hit_system({ max_split_depth: 0 }).config.max_split_depth, 0);
  for (const bad of [-1, true, 1.5, "2"]) {
    assert.throws(() => gm.create_attack_hit_system({ max_split_depth: bad }), (err) => {
      assert.ok(err instanceof gm.AttackHitError); assert.strictEqual(err.code, "invalid_config"); return true;
    });
  }
});

test("P1 3D shape and hurtbox validation", () => {
  const sys = p1Sys();
  const badDefs = [
    { id: "x1", shape: { type: "sphere" } },
    { id: "x2", shape: { type: "sphere", radius: 0 } },
    { id: "x3", shape: { type: "capsule3d", length: 10 } },
    { id: "x4", shape: { type: "capsule3d", length: 0, radius: 2 } },
    { id: "x5", shape: { type: "sphere", radius: 2, angle_deg: 30 } }
  ];
  for (const d of badDefs) assert.strictEqual(sys.register_attack_def(d).error, "invalid_attack_def");
  const st = sys.start_attack({ attack_id: "b3", def_id: "ball3",
    source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0, z: 5 }, elevation_deg: 10, direction_deg: 0 });
  assert.strictEqual(st.ok, true);
  assert.deepStrictEqual(st.attack.position, { x: 0, y: 0, z: 5 });
  assert.strictEqual(st.attack.elevation_deg, 10);
  for (const ts of [
    [t3("a", 0, 0, 0, [{ id: "b", type: "sphere" }])],
    [t3("a", 0, 0, 0, [{ id: "b", type: "capsule3d", radius: 2 }])],
    [t3("a", 0, 0, 0, [{ id: "b", type: "sphere", radius: 2, bogus: 1 }])]
  ]) assert.strictEqual(sys.tick(0.0, ts).error, "invalid_target");
  for (const z of ["bad", null]) {
    assert.strictEqual(sys.start_attack({ attack_id: "badz", def_id: "ball3",
      source: { id: "hero", x: 0, y: 0, team: "hero", z: z } }).error, "invalid_position");
  }
});

test("P1 sphere hits sphere hurtbox and implicit default sphere", () => {
  const sys = p1Sys();
  const st = sys.start_attack({ attack_id: "s3", def_id: "ball3",
    source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0, z: 10 }, direction_deg: 0 });
  assert.strictEqual(st.ok, true);
  const ts = [
    t3("a", 0, 0, 14, [{ id: "body", type: "sphere", radius: 5 }]),
    t3("b", 0, 0, 25, [{ id: "body", type: "circle", radius: 5 }]),
    t3("c", 0, 0, 0),
    t3("d", 0, 0, 30, [{ id: "body", type: "capsule3d", radius: 2, length: 6 }])
  ];
  const hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["a", "c"]);
  assert.deepStrictEqual(hits[0].hit_point, { x: 0, y: 0, z: 14 });
  assert.strictEqual(hits[0].dimension, "3d");
  assert.strictEqual(hits[0].distance, 4);
  assert.strictEqual(hits[1].target_hurtbox_id, "default");
  assert.strictEqual(hits[1].distance, 10);
  assert.strictEqual(hits[1].dimension, "3d");
});

test("P1 capsule3d static hits vertical capsule3d hurtbox", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("cap_static", { type: "capsule3d", length: 20, radius: 5 },
    { motion: { mode: "static" }, faction: "opponents" }));
  const st = sys.start_attack({ attack_id: "cs", def_id: "cap_static",
    source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0, z: 0 }, direction_deg: 0, elevation_deg: 0 });
  assert.strictEqual(st.ok, true);
  const hitT = t3("vt", 15, 0, 0, [{ id: "body", type: "capsule3d", radius: 2, length: 10 }]);
  const missT = t3("far", 15, 30, 0, [{ id: "body", type: "sphere", radius: 2 }]);
  const hits = sys.tick(0.01, [hitT, missT]);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["vt"]);
  assert.deepStrictEqual(hits[0].hit_point, { x: 15, y: 0, z: 0 });
  assert.strictEqual(hits[0].distance, 15);
});

test("P1 capsule3d linear elevation motion and hit", () => {
  const sys = p1Sys();
  const st = sys.start_attack({ attack_id: "c3", def_id: "cap3",
    source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0, z: 10 }, direction_deg: 0, elevation_deg: -30 });
  assert.strictEqual(st.ok, true);
  const ts = [
    t3("hit", 10, 0, 7, [{ id: "body", type: "sphere", radius: 3 }]),
    t3("miss", 10, 0, 30, [{ id: "body", type: "sphere", radius: 3 }])
  ];
  const hits = sys.tick(1.0, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["hit"]);
  assert.strictEqual(hits[0].dimension, "3d");
  assert.ok(approx(hits[0].distance, 2.4072638499159713));
  const v = sys.get_attack_view("c3");
  assert.ok(approx(v.position.x, 8.660254037844387));
  assert.ok(approx(v.position.z, 5.0));
  assert.strictEqual(v.elevation_deg, -30);
  assert.strictEqual(v.elevationDeg, -30);
  assert.deepStrictEqual(sys.query_hits("c3", ts), []);
  assert.strictEqual(sys.get_attack_view("c3").elapsed, 1.0);
});

test("P1 elevation and 3D position validation", () => {
  const sys = p1Sys();
  for (const elev of [-91, 91, "x"]) {
    assert.strictEqual(sys.start_attack({ attack_id: "bad", def_id: "cap3",
      source: { id: "hero", x: 0, y: 0, team: "hero" }, elevation_deg: elev }).error, "invalid_position");
  }
  const r = sys.start_attack({ attack_id: "p3", def_id: "ball3",
    source: { id: "hero", x: 0, y: 0, team: "hero" }, position: { x: 1, y: 2, z: 3 } });
  assert.strictEqual(r.ok, true);
  const rp = sys.set_attack_position("p3", { x: 4, y: 5, z: 6, elevation_deg: 20 });
  assert.strictEqual(rp.ok, true);
  assert.strictEqual(rp.position.z, 6);
  assert.strictEqual(rp.elevation_deg, undefined);
  assert.strictEqual(sys.set_attack_position("p3", { x: 4, y: 5, z: 6, elevation_deg: 100 }).error, "invalid_position");
  assert.strictEqual(sys.get_attack_view("p3").position.z, 6);
});

test("P1 2D definition isolated from 3D hurtbox and hides z in view", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("c2", { type: "circle", radius: 12 }, { faction: "opponents" }));
  start(sys, "c2", 0, 0, 0, { attack_id: "two" });
  const ts = [t3("s3d", 5, 0, 0, [{ id: "b", type: "sphere", radius: 5 }]),
    t3("c2d", 5, 0, 0, [{ id: "b", type: "circle", radius: 5 }])];
  const hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["c2d"]);
  assert.strictEqual(hits[0].dimension, undefined);
  assert.deepStrictEqual(hits[0].hit_point, { x: 5, y: 0 });
  const v = sys.get_attack_view("two");
  assert.deepStrictEqual(v.position, { x: 0, y: 0 });
  assert.deepStrictEqual(v.source, { id: "hero", team: "hero", x: 0, y: 0 });
  assert.strictEqual(v.elevation_deg, undefined);
  assert.strictEqual(v.split_depth, 0);
});

// P1-2 split
test("P1 split validation matrix and start missing child", () => {
  const sys = p1Sys();
  const base = { id: "sp", shape: { type: "circle", radius: 5 } };
  const badSplits = [
    { trigger: "bad", children: [{ def_id: "d1" }] },
    { trigger: "on_hit", children: [] },
    { trigger: "on_hit", children: Array(9).fill({ def_id: "d1" }) },
    { trigger: "on_hit", children: [{}] },
    { trigger: "on_hit", children: [{ def_id: "d1", angle_offset_deg: "x" }] },
    { trigger: "on_hit", children: [{ def_id: "d1" }], inherit_payload: 1 },
    { trigger: "on_hit", children: [{ def_id: "d1" }], spawn_at: "moon" },
    { trigger: "on_hit", children: [{ def_id: "d1" }], extra: 1 }
  ];
  for (const sp of badSplits) {
    assert.strictEqual(sys.register_attack_def(Object.assign({}, base, { split: sp })).error, "invalid_attack_def");
  }
  const r = sys.register_attack_def(Object.assign({}, base, { id: "sp_bad",
    split: { trigger: "on_hit", children: [{ def_id: "d1" }] } }));
  assert.strictEqual(r.ok, true);
  assert.strictEqual(sys.start_attack({ attack_id: "sp_bad1", def_id: "sp_bad",
    source: { id: "hero", x: 0, y: 0, team: "hero" } }).error, "unknown_attack_def");
  const r2 = sys.register_attack_def(Object.assign({}, base, { id: "sp_ok",
    split: { trigger: "on_hit", children: [{ def_id: "bolt" }] } }));
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.def.split.spawn_at, "attack");
  assert.strictEqual(r2.def.split.inherit_payload, true);
});

test("P1 split on_hit spawn at hit point", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("child", { type: "circle", radius: 4 },
    { motion: { mode: "linear", speed: 10 }, lifetime_seconds: 2.0, max_distance: 40.0,
      faction: "opponents", payload: { damage: 1 } }));
  sys.register_attack_def(makeDef("parent", { type: "circle", radius: 15 },
    { motion: { mode: "static" }, stop_on_first_hit: true, faction: "opponents", payload: { damage: 7 },
      split: { trigger: "on_hit", spawn_at: "hit_point", inherit_payload: true,
        children: [{ def_id: "child", angle_offset_deg: -20 }, { def_id: "child", angle_offset_deg: 20 }] } }));
  const st = sys.start_attack({ attack_id: "par", def_id: "parent",
    source: { id: "hero", x: 0, y: 0, team: "hero" }, direction_deg: 0 });
  assert.strictEqual(st.ok, true);
  const ts = [target("t", 20, 0, [{ id: "body", type: "circle", radius: 5 }])];
  const hits = sys.tick(0.01, ts);
  assert.strictEqual(hits.length, 1);
  assert.strictEqual(hits[0].target_id, "t");
  assert.strictEqual(sys.has_attack("par"), false);
  assert.strictEqual(sys.has_attack("atk_1"), true);
  assert.strictEqual(sys.has_attack("atk_2"), true);
  const c1 = sys.get_attack_view("atk_1"), c2 = sys.get_attack_view("atk_2");
  assert.strictEqual(c1.split_depth, 1);
  assert.deepStrictEqual(c1.position, { x: 20, y: 0 });
  assert.strictEqual(c1.direction_deg, 340);
  assert.strictEqual(c2.direction_deg, 20);
  assert.deepStrictEqual(c1.payload, { damage: 7 });
  assert.strictEqual(c1.lifetime_seconds, 2);
  const evs = sys.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["attack_started", "attack_hit", "attack_split",
    "attack_started", "attack_started", "attack_stopped", "attack_ended"]);
  const sp = evs[2].payload;
  assert.strictEqual(sp.parent_attack_id, "par");
  assert.strictEqual(sp.trigger, "on_hit");
  assert.deepStrictEqual(sp.child_attack_ids, ["atk_1", "atk_2"]);
  assert.deepStrictEqual(sp.child_def_ids, ["child", "child"]);
  assert.deepStrictEqual(sp.position, { x: 20, y: 0 });
  assert.strictEqual(sp.split_depth, 1);
  assert.strictEqual(evs[5].payload.reason, "first_hit");
  assert.strictEqual(evs[6].payload.reason, "stopped_on_hit");
  assert.strictEqual(sys.get_summary().split_children_spawned, 2);
  const hits2 = sys.tick(0.1, ts);
  assert.strictEqual(hits2.length, 2);
  for (const h of hits2) { assert.strictEqual(h.target_id, "t"); assert.ok(approx(h.distance, 1.0)); }
});

test("P1 split on_hit spawn at attack and payload switch", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("ch", { type: "circle", radius: 4 },
    { motion: { mode: "linear", speed: 10 }, faction: "opponents", payload: { damage: 3 } }));
  sys.register_attack_def(makeDef("par", { type: "circle", radius: 15 },
    { motion: { mode: "static" }, stop_on_first_hit: true, faction: "opponents", payload: { damage: 99 },
      split: { trigger: "on_hit", spawn_at: "attack", inherit_payload: false, children: [{ def_id: "ch" }] } }));
  start(sys, "par", 0, 0, 0, { attack_id: "p" });
  sys.tick(0.01, [target("t", 20, 0, [{ id: "body", type: "circle", radius: 5 }])]);
  assert.strictEqual(sys.has_attack("p"), false);
  const c = sys.get_attack_view("atk_1");
  assert.deepStrictEqual(c.position, { x: 0, y: 0 });
  assert.deepStrictEqual(c.payload, { damage: 3 });
});

test("P1 split on_end only and manual end does not trigger", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("ch", { type: "circle", radius: 4 },
    { motion: { mode: "linear", speed: 10 }, faction: "opponents" }));
  for (const trig of ["on_end", "on_stop", "on_hit"]) {
    sys.register_attack_def(makeDef("par_" + trig, { type: "circle", radius: 5 },
      { motion: { mode: "static" }, lifetime_seconds: 0.1, faction: "opponents",
        split: { trigger: trig, children: [{ def_id: "ch" }] } }));
  }
  start(sys, "par_on_end", 0, 0, 0, { attack_id: "pe" });
  sys.tick(0.1, []);
  assert.strictEqual(sys.has_attack("pe"), false);
  assert.strictEqual(sys.has_attack("atk_1"), true);
  sys.end_attack("atk_1", "cleanup");
  start(sys, "par_on_stop", 0, 0, 0, { attack_id: "ps" });
  sys.end_attack("ps", "manual");
  assert.strictEqual(sys.has_attack("atk_2"), false);
  start(sys, "par_on_hit", 0, 0, 0, { attack_id: "pe2" });
  sys.tick(0.1, []);
  assert.strictEqual(sys.has_attack("atk_2"), false);
});

test("P1 split depth limit and max_attacks limit", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("grand", { type: "circle", radius: 10 }, { motion: { mode: "static" }, faction: "opponents" }));
  sys.register_attack_def(makeDef("mid", { type: "circle", radius: 10 },
    { motion: { mode: "static" }, stop_on_first_hit: true, faction: "opponents",
      split: { trigger: "on_hit", children: [{ def_id: "grand" }] } }));
  sys.register_attack_def(makeDef("top", { type: "circle", radius: 10 },
    { motion: { mode: "static" }, stop_on_first_hit: true, faction: "opponents",
      split: { trigger: "on_hit", children: [{ def_id: "mid" }] } }));
  start(sys, "top", 0, 0, 0, { attack_id: "d0" });
  const ts = [target("t", 10, 0, [{ id: "body", type: "circle", radius: 3 }])];
  sys.tick(0.01, ts);
  assert.strictEqual(sys.get_attack_view("atk_1").split_depth, 1);
  sys.tick(0.01, ts);
  assert.strictEqual(sys.get_attack_view("atk_2").split_depth, 2);
  sys.tick(0.01, ts);
  assert.strictEqual(sys.has_attack("atk_2"), true);
  assert.strictEqual(sys.has_attack("atk_3"), false);
  assert.strictEqual(sys.get_summary().split_children_spawned, 2);
  const s2 = gm.createAttackHitSystem({ max_attacks: 2 });
  s2.register_attack_def(makeDef("ch2", { type: "circle", radius: 2 }, { motion: { mode: "static" }, faction: "opponents" }));
  s2.register_attack_def(makeDef("par2", { type: "circle", radius: 15 },
    { motion: { mode: "static" }, stop_on_first_hit: true, faction: "opponents",
      split: { trigger: "on_hit", children: [{ def_id: "ch2" }, { def_id: "ch2" }, { def_id: "ch2" }] } }));
  s2.start_attack({ attack_id: "p2", def_id: "par2", source: { id: "hero", x: 0, y: 0, team: "hero" } });
  s2.tick(0.01, [target("t", 10, 0, [{ id: "b", type: "circle", radius: 3 }])]);
  assert.strictEqual(s2.get_summary().active_attacks, 1);
  assert.strictEqual(s2.get_summary().split_children_spawned, 1);
});

// P1-3 blockers
test("P1 blockers validation matrix", () => {
  const sys = p1Sys();
  const bad = ["x", [1], [{ id: "w", type: "hex", x: 0, y: 0 }],
    [{ id: "w", type: "rect", x: 0, y: 0, width: 0, height: 5 }],
    [{ id: "w", type: "rect", x: 0, y: 0, width: 5, height: -1 }],
    [{ id: "w", type: "circle", x: 0, y: 0, radius: 0 }],
    [{ id: "w", type: "circle", x: 0, y: 0, radius: 1, width: 2 }],
    [{ id: "w", type: "segment", x1: 0, y1: 0, x2: 1, y2: 1, x3: 0 }],
    [{ id: "w", type: "segment", x1: 0, y1: 0, x2: 0, y2: 0 }],
    [{ id: "", type: "circle", x: 0, y: 0, radius: 1 }]];
  start(sys, "bolt", 0, 0, 0, { attack_id: "b" });
  for (const bl of bad) assert.strictEqual(sys.tick(0.1, [], bl).error, "invalid_blocker");
  assert.strictEqual(sys.get_summary().failed_ticks, bad.length);
  const dup = [{ id: "w", type: "circle", x: 5, y: 0, radius: 1 }, { id: "w", type: "circle", x: 6, y: 0, radius: 1 }];
  assert.strictEqual(sys.tick(0.1, [], dup).error, "invalid_blocker");
  const ok = [{ id: "r1", type: "rect", x: 15, y: 0, width: 4, height: 60 },
    { id: "c1", type: "circle", x: 20, y: 0, radius: 2 },
    { id: "s1", type: "segment", x1: 30, y1: -5, x2: 30, y2: 5 }];
  assert.deepStrictEqual(sys.tick(0.01, [], ok), []);
  assert.strictEqual(sys.get_summary().failed_ticks, bad.length + 1);
});

test("P1 blocker rect stops bolt and hits before wall", () => {
  const sys = p1Sys();
  sys.start_attack({ attack_id: "b", def_id: "bolt", source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0 }, direction_deg: 0, payload: { damage: 5 } });
  const ts = [target("before", 11, 0, [{ id: "body", type: "circle", radius: 4 }]),
    target("behind", 25, 0, [{ id: "body", type: "circle", radius: 4 }])];
  const wall = [{ id: "wall", type: "rect", x: 15, y: 0, width: 4, height: 60 }];
  const hits = sys.tick(1.0, ts, wall);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["before"]);
  assert.strictEqual(sys.has_attack("b"), false);
  const evs = sys.drain_events();
  assert.deepStrictEqual(evs.map((e) => e.type), ["attack_started", "attack_hit", "attack_stopped", "attack_ended"]);
  assert.strictEqual(evs[2].payload.reason, "blocked");
  assert.strictEqual(evs[2].payload.blocker_id, "wall");
  assert.strictEqual(evs[3].payload.reason, "blocked");
  assert.strictEqual(evs[3].payload.stopped, true);
  assert.strictEqual(evs[3].payload.blocker_id, "wall");
  const s = sys.get_summary();
  assert.strictEqual(s.blocked_stops, 1);
  assert.strictEqual(s.attacks_stopped, 1);
  assert.strictEqual(s.attacks_ended, 1);
});

test("P1 blocker segment pad and tie order", () => {
  const sys = p1Sys();
  start(sys, "bolt", 0, 0, 0, { attack_id: "b" });
  const bl = [{ id: "seg", type: "segment", x1: 2, y1: -50, x2: 2, y2: 50 }];
  sys.tick(0.1, [], bl);
  assert.strictEqual(sys.has_attack("b"), false);
  const evs = sys.drain_events();
  assert.strictEqual(evs[evs.length - 1].payload.blocker_id, "seg");
  const s2 = gm.createAttackHitSystem();
  s2.register_attack_def(makeDef("bolt2", { type: "circle", radius: 3 }, { motion: { mode: "linear", speed: 20 }, faction: "opponents" }));
  start(s2, "bolt2", 0, 0, 0, { attack_id: "t" });
  const tie = [{ id: "b_first", type: "circle", x: 10, y: 0, radius: 2 },
    { id: "b_second", type: "circle", x: 10, y: 0, radius: 2 }];
  s2.tick(1.0, [], tie);
  const ev2 = s2.drain_events();
  assert.strictEqual(ev2[ev2.length - 1].payload.blocker_id, "b_first");
});

test("P1 blocker ignored non-linear, inactive still blocked", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("st", { type: "circle", radius: 3 }, { motion: { mode: "static" }, faction: "opponents" }));
  start(sys, "st", 0, 0, 0, { attack_id: "st1" });
  const wall = [{ id: "wall", type: "rect", x: 0, y: 0, width: 100, height: 100 }];
  assert.deepStrictEqual(sys.tick(0.1, [], wall), []);
  assert.strictEqual(sys.has_attack("st1"), true);
  sys.end_attack("st1");
  sys.drain_events();
  sys.start_attack({ attack_id: "bb", def_id: "bolt", source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0 }, direction_deg: 0, active: false });
  sys.tick(1.0, [], wall);
  assert.strictEqual(sys.has_attack("bb"), false);
  assert.strictEqual(sys.get_summary().blocked_stops, 1);
  assert.deepStrictEqual(sys.drain_events().map((e) => e.type), ["attack_started", "attack_stopped", "attack_ended"]);
});

// P1-4 snapshot / reconcile
test("P1 snapshot export shape and import roundtrip", () => {
  const sys = p1Sys();
  start(sys, "bolt", 0, 0, 0, { attack_id: "arb" });
  sys.register_attack_def(makeDef("par", { type: "circle", radius: 15 },
    { motion: { mode: "static" }, stop_on_first_hit: true, faction: "opponents",
      split: { trigger: "on_hit", spawn_at: "hit_point", children: [{ def_id: "bolt" }] } }));
  start(sys, "par", 0, 0, 0, { attack_id: "par1" });
  const ts = [target("t", 20, 0, [{ id: "body", type: "circle", radius: 5 }])];
  sys.tick(0.1, ts);
  const snap = sys.export_snapshot();
  assert.strictEqual(snap.schema, gm.SNAPSHOT_SCHEMA);
  assert.strictEqual(snap.module_id, gm.MODULE_ID);
  assert.strictEqual(snap.version, gm.VERSION);
  assert.strictEqual(snap.revision, sys.revision);
  assert.deepStrictEqual(snap.def_order, ["bolt", "ball3", "cap3", "par"]);
  assert.deepStrictEqual(Object.keys(snap).sort(), ["schema", "module_id", "version", "revision",
    "config", "defs", "def_order", "attacks", "attack_order", "next_attack_seq", "counters"].sort());
  assert.strictEqual(snap.attacks.length, 2);
  assert.deepStrictEqual(Object.keys(snap.counters).sort(), ["tick_calls", "failed_ticks", "total_events",
    "dropped_events", "attacks_started", "hits_total", "attacks_stopped", "attacks_ended",
    "split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total"].sort());
  const s2 = gm.createAttackHitSystem();
  const imp = s2.import_snapshot(clone(snap));
  assert.strictEqual(imp.ok, true);
  assert.strictEqual(imp.revision, snap.revision);
  assert.strictEqual(imp.attack_defs, 4);
  assert.strictEqual(imp.attacks, 2);
  assert.deepStrictEqual(s2.drain_events(), []);
  assert.strictEqual(s2._event_seq, 0);
  const h1 = sys.tick(0.1, ts), h2 = s2.tick(0.1, ts);
  assert.deepStrictEqual(h1.map((h) => h.target_id), h2.map((h) => h.target_id));
  assert.deepStrictEqual(s2.export_snapshot().attacks, sys.export_snapshot().attacks);
  const v2 = s2.get_attack_view("arb");
  assert.deepStrictEqual(v2.position, { x: 4, y: 0 });
  assert.deepStrictEqual(v2.source, { id: "hero", team: "hero", x: 0, y: 0 });
});

test("P1 snapshot validation matrix is atomic", () => {
  const sys = p1Sys();
  start(sys, "bolt", 0, 0, 0, { attack_id: "a" });
  sys.tick(0.1, []);
  sys.end_attack("a", "x");
  sys.start_attack({ attack_id: "b", def_id: "ball3", source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0, z: 2 } });
  const snap = sys.export_snapshot();
  const muts = [];
  for (const [key, val] of [["schema", "bad"], ["module_id", "bad"], ["version", 1], ["revision", -1],
    ["defs", "x"], ["def_order", []], ["attacks", "x"], ["attack_order", []], ["next_attack_seq", 0],
    ["counters", {}], ["config", { max_attacks: 0 }]]) {
    const s = clone(snap); s[key] = val; muts.push(s);
  }
  let s = clone(snap); delete s.attacks[0].split_done; muts.push(s);
  s = clone(snap); delete s.attacks[0].source.z; muts.push(s);
  s = clone(snap); delete s.attacks[0].position.z; muts.push(s);
  s = clone(snap); s.attacks[0].hit_table = { x: { count: 0, last_elapsed: 0 } }; muts.push(s);
  s = clone(snap); s.attacks[0].elevation_deg = 99; muts.push(s);
  s = clone(snap); s.attacks[0].last_hit_point = { x: 0, y: 0, z: 0, w: 1 }; muts.push(s);
  s = clone(snap); s.counters.reconciles_total = -1; muts.push(s);
  s = clone(snap); s.attacks[0].def_id = "missing"; muts.push(s);
  s = clone(snap); s.attacks[0].def_id = "ball3"; s.attacks[0].max_distance = 5; muts.push(s);
  s = clone(snap); s.attack_order = ["b", "b"]; muts.push(s);
  assert.strictEqual(muts.length, 21);
  for (let i = 0; i < muts.length; i++) {
    const before = sys.export_snapshot();
    const r = sys.import_snapshot(muts[i]);
    assert.strictEqual(r.error, "invalid_snapshot", "case " + i);
    assert.deepStrictEqual(sys.export_snapshot(), before);
  }
  assert.strictEqual(sys.import_snapshot(null).error, "invalid_snapshot");
});

test("P1 snapshot preserves hit table and last hit point", () => {
  const sys = p1Sys();
  start(sys, "bolt", 0, 0, 0, { attack_id: "h" });
  const ts = [target("t", 8, 0, [{ id: "body", type: "circle", radius: 6 }])];
  sys.tick(0.5, ts);
  const snap = sys.export_snapshot();
  const att = snap.attacks[0];
  assert.deepStrictEqual(att.hit_table, { t: { count: 1, last_elapsed: 0.5 } });
  assert.deepStrictEqual(att.unique_targets, ["t"]);
  assert.strictEqual(att.total_hits, 1);
  assert.deepStrictEqual(att.last_hit_point, { x: 8, y: 0 });
  assert.deepStrictEqual(att.source, { id: "hero", team: "hero", x: 0, y: 0, z: 0 });
  assert.deepStrictEqual(att.position, { x: 10, y: 0, z: 0 });
  const s2 = gm.createAttackHitSystem();
  assert.strictEqual(s2.import_snapshot(snap).ok, true);
  const v = s2.get_attack_view("h");
  assert.strictEqual(v.hit_table.t.count, 1);
  assert.strictEqual(v.revision, att.revision);
  assert.deepStrictEqual(s2.tick(0.01, ts), []);
});

test("P1 reconcile_prediction success and continue parity", () => {
  const sys = p1Sys();
  const init = { attack_id: "r1", def_id: "bolt", source: { id: "hero", x: 0, y: 0, team: "hero" },
    position: { x: 0, y: 0 }, direction_deg: 0 };
  sys.start_attack(init);
  sys.tick(0.5, []);
  const snap = sys.export_snapshot();
  const pred = p1Sys();
  const frames = [{ dt: 0.1, targets: [] },
    { dt: 0.5, targets: [target("far", 20, 0, [{ id: "body", type: "circle", radius: 5 }])] }];
  const rec = pred.reconcile_prediction(snap, frames, { collect_events: true });
  assert.strictEqual(rec.ok, true);
  assert.strictEqual(rec.frames_replayed, 2);
  assert.deepStrictEqual(rec.hits.map((h) => h.target_id), ["far"]);
  assert.strictEqual(rec.server_revision, snap.revision);
  assert.strictEqual(rec.revision, snap.revision + 2);
  assert.deepStrictEqual(rec.replay_events.map((e) => e.type), ["attack_hit"]);
  assert.strictEqual(rec.attacks, 1);
  assert.strictEqual(pred.get_summary().reconciles_total, 1);
  assert.strictEqual(pred.get_summary().replay_frames_total, 2);
  const s2 = p1Sys();
  s2.import_snapshot(snap);
  s2.tick(0.1, []);
  const hRef = s2.tick(0.5, [target("far", 20, 0, [{ id: "body", type: "circle", radius: 5 }])]);
  assert.deepStrictEqual(hRef.map((h) => h.target_id), ["far"]);
  assert.strictEqual(s2.has_attack("r1"), true);
});

test("P1 reconcile collect_events false and empty frames", () => {
  const srv = p1Sys();
  srv.register_attack_def; // defs already
  srv.start_attack({ attack_id: "r1", def_id: "bolt", source: { id: "hero", x: 0, y: 0, team: "hero" } });
  const snap = srv.export_snapshot();
  const pred = p1Sys();
  const frames = [{ dt: 0.5, targets: [target("near", 10, 0, [{ id: "b", type: "circle", radius: 10 }])] }];
  const rec = pred.reconcile_prediction(snap, frames, { collect_events: false });
  assert.strictEqual(rec.ok, true);
  assert.deepStrictEqual(rec.replay_events, []);
  assert.strictEqual(pred._events.length, 1);
  assert.deepStrictEqual(pred.drain_events().map((e) => e.type), ["attack_hit"]);
  const rec2 = pred.reconcile_prediction(snap, [], null);
  assert.strictEqual(rec2.ok, true);
  assert.strictEqual(rec2.frames_replayed, 0);
  assert.deepStrictEqual(rec2.hits, []);
  assert.deepStrictEqual(rec2.replay_events, []);
  assert.strictEqual(pred.get_summary().reconciles_total, 1);
  assert.strictEqual(pred.get_summary().replay_frames_total, 0);
});

test("P1 reconcile prevalidation atomic", () => {
  const sys = p1Sys();
  const snap = sys.export_snapshot();
  start(sys, "bolt", 0, 0, 0, { attack_id: "b" });
  sys.tick(0.1, []);
  const before = sys.export_snapshot();
  const tOk = [target("t", 5, 0, [{ id: "b", type: "circle", radius: 2 }])];
  const cases = [
    [snap, "x", null, "invalid_argument"],
    [snap, [{ dt: 0.1 }], "bad", "invalid_argument"],
    [snap, [{ dt: 0.1, raw: 1 }], null, "invalid_argument"],
    [snap, [{ dt: -1 }], null, "invalid_dt"],
    [snap, [{ dt: "x" }], null, "invalid_dt"],
    [snap, [{ dt: 0.1, targets: "bad" }], null, "invalid_target"],
    [snap, [{ dt: 0.1, blockers: "bad" }], null, "invalid_blocker"],
    [snap, [{ dt: 0.1, blockers: [{ id: "w", type: "circle" }] }], null, "invalid_blocker"],
    [null, [{ dt: 0.1 }], null, "invalid_snapshot"]
  ];
  for (const [sn, frames, opts, code] of cases) {
    assert.strictEqual(sys.reconcile_prediction(sn, frames, opts).error, code);
    assert.deepStrictEqual(sys.export_snapshot(), before);
    assert.strictEqual(sys.get_summary().reconciles_total, 0);
  }
  for (const badOpt of [{ collect_events: 1 }, { extra: 1 }]) {
    assert.strictEqual(sys.reconcile_prediction(snap, [{ dt: 0.1 }], badOpt).error, "invalid_argument");
  }
  assert.strictEqual(sys.reconcile_prediction(snap, [{ dt: 0.1, targets: tOk }], {}).ok, true);
});

test("P1 reset_runtime clears new counters and keeps defs", () => {
  const sys = p1Sys();
  start(sys, "bolt", 0, 0, 0, { attack_id: "b" });
  sys.tick(1.0, [], [{ id: "w", type: "circle", x: 5, y: 0, radius: 2 }]);
  sys.reconcile_prediction(sys.export_snapshot(), [], null);
  assert.strictEqual(sys.get_summary().blocked_stops, 1);
  const r = sys.reset_runtime();
  assert.strictEqual(r.ok, true);
  const s = sys.get_summary();
  for (const k of ["split_children_spawned", "blocked_stops", "reconciles_total", "replay_frames_total"]) {
    assert.strictEqual(s[k], 0, k);
  }
  assert.strictEqual(s.active_attacks, 0);
  assert.strictEqual(s.attack_defs, 3);
  sys.reset();
  assert.strictEqual(sys.get_summary().attack_defs, 0);
});

test("P1 demo_run p1_scenarios", () => {
  const out = gm.demo_run();
  const p1 = out.p1_scenarios;
  assert.deepStrictEqual(Object.keys(p1).sort(), ["3d_capsule", "3d_sphere", "blocked", "reconcile", "split", "summary"].sort());
  assert.deepStrictEqual(p1["3d_sphere"].hits.map((h) => h.target_id), ["t3d_a", "t3d_c"]);
  assert.deepStrictEqual(p1["3d_sphere"].hit_dimensions, ["3d", "3d"]);
  assert.deepStrictEqual(p1["3d_capsule"].hits.map((h) => h.target_id), ["cap_hit"]);
  assert.strictEqual(p1.split.active_after, 2);
  assert.ok(p1.split.events.indexOf("attack_split") >= 0);
  assert.deepStrictEqual(p1.blocked.hits.map((h) => h.target_id), ["before_wall"]);
  assert.deepStrictEqual(p1.reconcile.events, ["attack_hit", "attack_stopped", "attack_ended"]);
  assert.strictEqual(p1.summary.split_children_spawned, 2);
  assert.strictEqual(p1.summary.blocked_stops, 1);
});

test("P1 3D hurtbox selection order and 2D/3D view consistency", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("mix3", { type: "sphere", radius: 12 }, { motion: { mode: "static" }, faction: "opponents" }));
  start(sys, "mix3", 0, 0, 0, { attack_id: "m", position: { x: 0, y: 0, z: 0 }, elevation_deg: 5 });
  const ts = [
    t3("far", 30, 0, 0, [{ id: "b", type: "sphere", radius: 3 }]),
    t3("multi", 2, 0, 0, [{ id: "c2", type: "circle", radius: 9 }, { id: "s3", type: "sphere", radius: 3 }]),
    t3("imp", 3, 0, 0, null)
  ];
  const hits = sys.tick(0.01, ts);
  assert.deepStrictEqual(hits.map((h) => h.target_id), ["multi", "imp"]);
  assert.strictEqual(hits[0].target_hurtbox_id, "s3");
  assert.strictEqual(hits[1].target_hurtbox_id, "default");
  const v = sys.get_attack_view("m");
  assert.strictEqual(v.source.z, 0);
  assert.strictEqual(v.position.z, 0);
  assert.strictEqual(v.elevation_deg, 5);
  assert.strictEqual(v.elevationDeg, 5);
});

test("P1 snapshot def normalization roundtrip and bad version rejection", () => {
  const sys = p1Sys();
  sys.register_attack_def(makeDef("spl", { type: "circle", radius: 9 }, {
    motion: { mode: "static" }, faction: "opponents",
    split: { trigger: "on_hit", children: [{ def_id: "bolt", angle_offset_deg: 15 }] } }));
  const snap = sys.export_snapshot();
  const s2 = gm.createAttackHitSystem();
  assert.strictEqual(s2.import_snapshot(clone(snap)).ok, true);
  const snap2 = s2.export_snapshot();
  assert.deepStrictEqual(snap2.defs, snap.defs);
  assert.deepStrictEqual(snap2.def_order, snap.def_order);
  const bad = clone(snap);
  bad.version = 123;
  assert.strictEqual(s2.import_snapshot(bad).error, "invalid_snapshot");
});

console.log("\n" + passed + " passed, " + failures.length + " failed");
if (failures.length) {
  failures.forEach((f) => console.log(" - " + f.name + ": " + (f.err && f.err.message)));
  process.exit(1);
}