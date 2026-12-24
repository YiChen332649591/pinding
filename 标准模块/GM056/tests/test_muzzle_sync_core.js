const assert = require("assert");
const { VERSION, MuzzleSync, createMuzzleSync, defaultWeapons } = require("../standard/web/gm056_muzzle_sync_core.js");

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error("FAIL: " + name); throw e; } };
const near = (a, b, eps = 1e-6) => { assert.ok(Math.abs(a - b) <= eps, `${a} != ${b}`); };
const make = (withDefaults = true, config) => createMuzzleSync(config, withDefaults);
const pi = Math.PI;

t("version + default weapons", () => {
  assert.strictEqual(VERSION, "1.0.0");
  const ms = make();
  assert.deepStrictEqual(ms.listWeapons(), ["pistol", "rifle", "shotgun", "twin_cannon", "staff"]);
  assert.deepStrictEqual(ms.getWeapon("pistol").hand, { x: 24, y: -8.6 });
  assert.deepStrictEqual(ms.getWeapon("pistol").muzzles, [{ x: 27, y: -5, angle_deg: 0 }]);
  assert.strictEqual(ms.getWeapon("nope"), null);
  assert.strictEqual(defaultWeapons().length, 5);
});

t("register weapon validation", () => {
  const ms = make(false);
  const bad = [
    "x", null, {}, { id: "  " }, { id: "w", hand: "no" }, { id: "w", hand: { x: "a", y: 0 } },
    { id: "w", muzzles: [] }, { id: "w", muzzles: [{ x: 1 }] }, { id: "w", muzzles: Array.from({ length: 9 }, () => ({ x: 1, y: 2 })) },
    { id: "w", muzzles: [{ x: NaN, y: 0 }] }, { id: "w", muzzles: [{ x: 1, y: Infinity }] },
    { id: "w", pellets: 0 }, { id: "w", pellets: 65 }, { id: "w", pellets: 1.5 }, { id: "w", pellets: true },
    { id: "w", spread_deg: -1 }, { id: "w", spread_deg: 361 },
    { id: "w", recoil: -0.1 }, { id: "w", flash_duration: 0 }, { id: "w", speed: -1 },
    { id: "w", flip_y_left: "yes" }, { id: "w", bullet_radius: -1 },
  ];
  for (const spec of bad) {
    assert.strictEqual(ms.registerWeapon(spec).ok, false, JSON.stringify(spec));
  }
  assert.deepStrictEqual(ms.listWeapons(), []);
  assert.strictEqual(ms.events.length, 0);
});

t("register defaults / overwrite / remove", () => {
  const ms = make(false);
  const r = ms.registerWeapon({ id: " w " });
  assert.ok(r.ok);
  const w = r.weapon;
  assert.strictEqual(w.id, "w");
  assert.deepStrictEqual(w.hand, { x: 0, y: 0 });
  assert.deepStrictEqual(w.muzzles, [{ x: 20, y: 0, angle_deg: 0 }]);
  assert.strictEqual(w.flip_y_left, true);
  assert.strictEqual(w.recoil, 3);
  assert.strictEqual(w.flash_duration, 0.07);
  assert.strictEqual(w.pellets, 1);
  assert.strictEqual(w.spread_deg, 0);
  assert.strictEqual(w.bullet_radius, 4);
  assert.strictEqual(w.speed, 600);
  assert.strictEqual(w.name, "w");
  const r2 = ms.registerWeapon({ id: "solo", muzzle: { x: 10, y: -2, angle_deg: 5 } });
  assert.deepStrictEqual(r2.weapon.muzzles, [{ x: 10, y: -2, angle_deg: 5 }]);
  const r3 = ms.registerWeapon({ id: "w", name: "改版", recoil: 1 });
  assert.strictEqual(r3.replaced, true);
  assert.strictEqual(ms.getWeapon("w").name, "改版");
  assert.strictEqual(ms.getWeapon("w").recoil, 1);
  assert.ok(ms.removeWeapon("solo").ok);
  assert.strictEqual(ms.removeWeapon("solo").ok, false);
  ms.setActor("h", { x: 0, y: 0, weapon_id: "w" });
  assert.strictEqual(ms.removeWeapon("w").reason, "weapon_in_use");
});

t("weapon copy isolation", () => {
  const ms = make();
  const w = ms.getWeapon("pistol");
  w.hand.x = 999; w.muzzles[0].x = 999;
  assert.strictEqual(ms.getWeapon("pistol").hand.x, 24);
  assert.strictEqual(ms.getWeapon("pistol").muzzles[0].x, 27);
});

t("actor validation", () => {
  const ms = make();
  assert.strictEqual(ms.setActor("", { x: 0, y: 0, weapon_id: "pistol" }).reason, "invalid_actor_id");
  assert.strictEqual(ms.setActor("h", null).reason, "invalid_pose");
  assert.strictEqual(ms.setActor("h", { x: NaN, y: 0, weapon_id: "pistol" }).reason, "invalid_position");
  assert.strictEqual(ms.setActor("h", { x: 0, y: 0, facing: 0, weapon_id: "pistol" }).reason, "invalid_facing");
  assert.strictEqual(ms.setActor("h", { x: 0, y: 0, weapon_id: "nope" }).reason, "unknown_weapon");
  assert.strictEqual(ms.setActor("h", { x: 0, y: 0, weapon_id: "pistol", aim_angle: "x" }).reason, "invalid_aim_angle");
  assert.deepStrictEqual(Object.keys(ms.actors), []);
  const r = ms.setActor("h", { x: 10, y: 20, weapon_id: "pistol" });
  assert.ok(r.ok);
  assert.strictEqual(r.actor.facing, 1);
  assert.strictEqual(r.actor.aim_angle, null);
  assert.strictEqual(r.actor.x, 10);
});

t("hand mirroring + move", () => {
  const ms = make();
  ms.setActor("h", { x: 100, y: 200, facing: 1, weapon_id: "pistol" });
  let v = ms.getView("h");
  near(v.hand.x, 124); near(v.hand.y, 191.4);
  ms.setFacing("h", -1);
  v = ms.getView("h");
  near(v.hand.x, 76); near(v.hand.y, 191.4);
  ms.moveActor("h", 0, 0);
  v = ms.getView("h");
  near(v.hand.x, -24); near(v.hand.y, -8.6);
  assert.strictEqual(ms.moveActor("nope", 0, 0).ok, false);
  assert.strictEqual(ms.moveActor("h", Infinity, 0).ok, false);
});

t("muzzle facing right", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  const m = ms.muzzleWorld("h");
  assert.ok(m.ok);
  near(m.primary.x, 51); near(m.primary.y, -13.6);
  assert.strictEqual(m.angle_deg, 0);
  assert.strictEqual(m.flip_y, 1);
  assert.strictEqual(m.primary.barrel, 0);
});

t("muzzle 4 directions + flip", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "pistol" });
  let m = ms.muzzleWorld("h", { angle_deg: 90 });
  near(m.primary.x, 29); near(m.primary.y, 18.4); assert.strictEqual(m.flip_y, 1);
  m = ms.muzzleWorld("h", { angle_deg: 180 });
  near(m.primary.x, -3); near(m.primary.y, -13.6); assert.strictEqual(m.flip_y, -1);
  m = ms.muzzleWorld("h", { angle_deg: 270 });
  near(m.primary.x, 19); near(m.primary.y, -35.6); assert.strictEqual(m.flip_y, 1);
});

t("flip disabled", () => {
  const ms = make();
  ms.registerWeapon({ id: "noflip", hand: { x: 24, y: -8.6 }, muzzles: [{ x: 27, y: -5 }], flip_y_left: false });
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "noflip" });
  const m = ms.muzzleWorld("h", { angle_deg: 180 });
  assert.strictEqual(m.flip_y, 1);
  near(m.primary.x, -3); near(m.primary.y, -3.6);
});

t("multi-barrel geometry", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "twin_cannon" });
  const m = ms.muzzleWorld("h");
  assert.strictEqual(m.muzzles.length, 2);
  near(m.muzzles[0].x, 56); near(m.muzzles[0].y, -14.6);
  near(m.muzzles[1].x, 56); near(m.muzzles[1].y, -2.6);
  assert.strictEqual(m.muzzles[0].barrel, 0);
  assert.strictEqual(m.muzzles[1].barrel, 1);
  assert.deepStrictEqual(m.primary, m.muzzles[0]);
});

t("setAim + target", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "pistol" });
  let r = ms.setAim("h", { target: { x: 100, y: 0 } });
  assert.ok(r.ok); near(r.angle, 0);
  r = ms.setAim("h", { target: { x: 0, y: 100 } });
  near(r.angle, pi / 2); near(ms.getView("h").angle, pi / 2);
  r = ms.setAim("h", { angle_deg: 180 }); near(r.angle, pi);
  r = ms.setAim("h", { angle: 0.5 }); near(r.angle, 0.5);
  assert.strictEqual(ms.setAim("h", {}).reason, "no_angle");
  assert.strictEqual(ms.setAim("nope", { angle: 0 }).reason, "unknown_actor");
  assert.strictEqual(ms.setAim("h", { target: { x: "a", y: 0 } }).reason, "invalid_target");
});

t("fire default facing right + left", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "pistol" });
  let shot = ms.fire("h");
  assert.ok(shot.ok); near(shot.angle, 0);
  let b = shot.bullets[0];
  near(b.x, 51); near(b.y, -13.6);
  assert.strictEqual(shot.muzzle.x, b.x); assert.strictEqual(shot.muzzle.y, b.y);
  near(b.vx, 620); near(b.vy, 0);
  assert.strictEqual(b.clamped, false);
  ms.setFacing("h", -1); ms.actors.h.aim_angle = null;
  shot = ms.fire("h");
  near(shot.angle, pi);
  b = shot.bullets[0];
  near(b.x, -51); near(b.y, -13.6);
  near(b.vx, -620); near(b.vy, 0);
});

t("fire turns to target + bullet matches muzzle", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  const shot = ms.fire("h", { target: { x: 100, y: 100 } });
  near(shot.angle, pi / 4);
  near(ms.getView("h").angle, pi / 4);
  const exp = ms.muzzleWorld("h").primary;
  const b = shot.bullets[0];
  near(b.x, exp.x); near(b.y, exp.y); near(b.angle, pi / 4);
  near(b.vx, 620 * Math.cos(pi / 4)); near(b.vy, 620 * Math.sin(pi / 4));
});

t("fire turn:false keeps aim but bullet uses new angle muzzle", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  const shot = ms.fire("h", { angle_deg: 90, turn: false });
  near(shot.angle, pi / 2);
  near(ms.getView("h").angle, 0);
  const exp = ms.muzzleWorld("h", { angle_deg: 90 }).primary;
  const b = shot.bullets[0];
  near(b.x, exp.x); near(b.y, exp.y);
  near(b.x, 29); near(b.y, 18.4);
});

t("shotgun pellets from same muzzle", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "shotgun" });
  const shot = ms.fire("h", { angle_deg: 0 });
  assert.strictEqual(shot.bullets.length, 5);
  assert.strictEqual(shot.clamped, 0);
  const angles = [];
  shot.bullets.forEach((b, i) => {
    assert.strictEqual(b.index, i); assert.strictEqual(b.barrel, 0);
    near(b.x, 64); near(b.y, -13.6);
    assert.deepStrictEqual(b.muzzle, { x: 64, y: -13.6 });
    angles.push(b.angle_deg);
  });
  [-8, -4, 0, 4, 8].forEach((want, i) => near(angles[i], want));
  near(angles.reduce((a, b) => a + b, 0), 0);
  const b0 = shot.bullets[0];
  near(b0.vx, 560 * Math.cos((-8 * pi) / 180));
  near(b0.vy, 560 * Math.sin((-8 * pi) / 180));
});

t("pellets + spread overrides", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "pistol" });
  let shot = ms.fire("h", { angle_deg: 0, pellets: 3, spread_deg: 0 });
  assert.strictEqual(shot.bullets.length, 3);
  assert.deepStrictEqual(shot.bullets.map((b) => Number(b.angle_deg.toFixed(6))), [0, 0, 0]);
  shot = ms.fire("h", { angle_deg: 0, pellets: 3, spread_deg: 20 });
  assert.deepStrictEqual(shot.bullets.map((b) => b.angle_deg), [-10, 0, 10]);
});

t("multi-barrel fire alternates", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "twin_cannon" });
  const shot = ms.fire("h", { angle_deg: 0 });
  assert.strictEqual(shot.bullets.length, 2);
  const [b0, b1] = shot.bullets;
  assert.strictEqual(b0.barrel, 0); assert.strictEqual(b1.barrel, 1);
  near(b0.x, 56); near(b0.y, -14.6);
  near(b1.x, 56); near(b1.y, -2.6);
  const shot3 = ms.fire("h", { angle_deg: 0, pellets: 3 });
  assert.deepStrictEqual(shot3.bullets.map((b) => b.barrel), [0, 1, 0]);
  assert.deepStrictEqual(shot3.muzzle, { x: 56, y: -14.6 });
});

t("near target clamp", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  let shot = ms.fire("h", { target: { x: 200, y: 0, radius: 20 } });
  let b = shot.bullets[0];
  assert.strictEqual(b.clamped, false);
  near(b.x, 51); near(b.y, -13.6);
  shot = ms.fire("h", { target: { x: 60, y: 0, radius: 20 } });
  b = shot.bullets[0];
  assert.strictEqual(b.clamped, true);
  near(b.x, 36); near(b.y, 0);
  near(Math.hypot(b.x - 60, b.y), 24);
  assert.deepStrictEqual(b.muzzle, { x: 51, y: -13.6 });
  assert.strictEqual(shot.clamped, 1);
  shot = ms.fire("h", { target: { x: 60, y: 0, radius: 20 }, clearance: 0 });
  near(shot.bullets[0].x, 40);
  shot = ms.fire("h", { target: { x: 60, y: 0, radius: 20 }, near_clamp: false });
  assert.strictEqual(shot.bullets[0].clamped, false);
  near(shot.bullets[0].x, 51);
});

t("near target clamp diagonal + shotgun", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, weapon_id: "shotgun" });
  const shot = ms.fire("h", { target: { x: 30, y: 30, radius: 10 } });
  const limit = Math.hypot(30, 30) - 10 - 4;
  assert.strictEqual(shot.clamped, 5);
  for (const b of shot.bullets) {
    assert.strictEqual(b.clamped, true);
    near(Math.hypot(b.x, b.y), limit);
    assert.ok(Math.hypot(b.x - 30, b.y - 30) >= 14 - 1e-6);
  }
});

t("clamp at zero / overlap", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  const shot = ms.fire("h", { target: { x: 10, y: 0, radius: 20 } });
  assert.strictEqual(shot.bullets[0].clamped, true);
  near(shot.bullets[0].x, 0); near(shot.bullets[0].y, 0);
});

t("recoil + flash + tick", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  const v0 = ms.getView("h");
  assert.strictEqual(v0.flash, null);
  assert.strictEqual(v0.recoil_px, 0);
  near(v0.muzzle.x, 51);
  const shot = ms.fire("h");
  near(shot.bullets[0].x, v0.muzzle.x); near(shot.bullets[0].y, v0.muzzle.y);
  let v = ms.getView("h");
  assert.strictEqual(v.flash.active, true);
  near(v.flash.t, 0.07); near(v.flash.alpha, 1);
  near(v.recoil_px, 3);
  near(v.muzzle.x, 48); near(v.muzzle.y, -13.6);
  near(v.rest_muzzle.x, 51);
  let r = ms.tick(0.035);
  assert.ok(r.ok);
  v = ms.getView("h");
  near(v.recoil_px, 1.5); near(v.muzzle.x, 49.5); near(v.flash.alpha, 0.5);
  r = ms.tick(0.05);
  assert.deepStrictEqual(r.ended, ["h"]);
  v = ms.getView("h");
  assert.strictEqual(v.flash, null);
  assert.strictEqual(v.recoil_px, 0);
  near(v.muzzle.x, 51); near(v.muzzle.y, -13.6);
  assert.strictEqual(ms.stats.flashes_started, 1);
});

t("equip swaps weapon + clears flash", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  ms.fire("h");
  assert.ok(ms.equip("h", "rifle").ok);
  const v = ms.getView("h");
  assert.strictEqual(v.flash, null);
  assert.strictEqual(v.weapon_id, "rifle");
  near(v.muzzle.x, 68); near(v.muzzle.y, -12.6);
  assert.strictEqual(ms.equip("h", "nope").reason, "unknown_weapon");
  assert.strictEqual(ms.equip("nope", "rifle").reason, "unknown_actor");
});

t("tick invalid", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, weapon_id: "pistol" });
  for (const bad of [-0.1, NaN, Infinity, "x", null]) {
    assert.strictEqual(ms.tick(bad).ok, false, String(bad));
  }
  assert.strictEqual(ms.stats.ticks, 0);
  assert.ok(ms.tick(0).ok);
  assert.strictEqual(ms.stats.ticks, 1);
});

t("beam origin is muzzle", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "staff" });
  const bm = ms.beam("h", { range: 300 });
  assert.ok(bm.ok);
  const m = ms.muzzleWorld("h").primary;
  near(bm.origin.x, m.x); near(bm.origin.y, m.y);
  near(bm.origin.x, 66); near(bm.origin.y, -11.6);
  near(bm.end.x, 366); near(bm.end.y, -11.6);
  assert.strictEqual(ms.getView("h").flash, null);
  const shot = ms.fire("h", { angle_deg: 0 });
  near(shot.bullets[0].x, bm.origin.x); near(shot.bullets[0].y, bm.origin.y);
  const bm2 = ms.beam("h", { range: 100, target: { x: 0, y: 100 } });
  const exp = ms.muzzleWorld("h").primary;
  near(bm2.origin.x, exp.x); near(bm2.origin.y, exp.y);
  near(bm2.origin.x, 27); near(bm2.origin.y, 33.4);
  near(bm2.end.y, 133.4);
  for (const bad of [{}, { range: 0 }, { range: -5 }, { range: "x" }]) {
    assert.strictEqual(ms.beam("h", bad).reason, "invalid_range");
  }
});

t("failures have zero side effects", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  const before = JSON.stringify(ms.snapshot());
  const nEvents = ms.events.length;
  const cases = [
    ms.fire("nope"), ms.fire("h", { target: "x" }), ms.fire("h", { target: { x: "a", y: 0 } }),
    ms.fire("h", { target: { x: 1, y: 0, radius: -1 } }),
    ms.fire("h", { near_clamp: "yes" }), ms.fire("h", { clearance: -1 }),
    ms.fire("h", { pellets: 0 }), ms.fire("h", { spread_deg: 400 }), ms.fire("h", { speed: -1 }),
    ms.fire("h", { turn: 1 }), ms.fire("h", { angle: NaN }),
    ms.muzzleWorld("h", { recoil_px: -1 }), ms.muzzleWorld("nope"),
    ms.setActor("h", { x: 0, y: 0, weapon_id: "nope" }),
  ];
  for (const r of cases) assert.strictEqual(r.ok, false);
  assert.strictEqual(JSON.stringify(ms.snapshot()), before);
  assert.strictEqual(ms.events.length, nEvents);
});

t("events sequence + drain", () => {
  const ms = make(false);
  ms.registerWeapon({ id: "gun", muzzles: [{ x: 10, y: 0 }] });
  ms.setActor("h", { x: 0, y: 0, weapon_id: "gun" });
  ms.setAim("h", { angle_deg: 0 });
  ms.fire("h");
  ms.tick(1);
  const evs = ms.drainEvents();
  assert.deepStrictEqual(evs.map((e) => e.type), ["weapon_registered", "actor_set", "aim_changed", "flash_started", "fire", "flash_ended"]);
  assert.deepStrictEqual(evs.map((e) => e.seq), [1, 2, 3, 4, 5, 6]);
  assert.deepStrictEqual(ms.drainEvents(), []);
  ms.fire("h");
  assert.strictEqual(ms.events[0].seq, 1);
});

t("multiple actors independent", () => {
  const ms = make();
  ms.setActor("a", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  ms.setActor("b", { x: 100, y: 50, facing: -1, aim_angle: pi, weapon_id: "rifle" });
  const sa = ms.fire("a");
  const vb = ms.getView("b");
  assert.strictEqual(vb.flash, null);
  near(vb.muzzle.x, 100 - 24 - 44); near(vb.muzzle.y, 50 - 8.6 - 4);
  near(sa.bullets[0].x, 51);
  const sb = ms.fire("b");
  near(sb.bullets[0].x, 32); near(sb.bullets[0].y, 37.4);
  const va = ms.getView("a");
  assert.strictEqual(va.weapon_id, "pistol");
  near(va.muzzle.x, 48);
});

t("snapshot JSON + reset", () => {
  const ms = make();
  ms.setActor("h", { x: 1, y: 2, weapon_id: "pistol" });
  ms.fire("h", { angle_deg: 10 });
  const snap = ms.snapshot();
  assert.ok(JSON.stringify(snap).length > 50);
  assert.strictEqual(snap.version, "1.0.0");
  assert.strictEqual(snap.stats.fires, 1);
  assert.strictEqual(snap.stats.bullets, 1);
  assert.ok(snap.actors.h);
  ms.reset();
  assert.deepStrictEqual(ms.weapons, {});
  assert.deepStrictEqual(ms.actors, {});
  assert.strictEqual(ms.stats.fires, 0);
  assert.deepStrictEqual(ms.events, []);
});

t("move actor updates muzzle", () => {
  const ms = make();
  ms.setActor("h", { x: 0, y: 0, facing: 1, aim_angle: 0, weapon_id: "pistol" });
  near(ms.muzzleWorld("h").primary.x, 51);
  ms.moveActor("h", 100, 50);
  const m = ms.muzzleWorld("h").primary;
  near(m.x, 151); near(m.y, 36.4);
  const v = ms.getView("h");
  near(v.hand.x, 124); near(v.hand.y, 41.4);
});

t("deterministic", () => {
  const runOnce = () => {
    const ms = make();
    ms.setActor("h", { x: 13, y: -7, facing: 1, weapon_id: "shotgun" });
    ms.fire("h", { target: { x: 70, y: 30, radius: 18 } });
    ms.tick(0.02);
    return JSON.stringify([ms.snapshot(), ms.drainEvents()]);
  };
  assert.strictEqual(runOnce(), runOnce());
});

console.log(`GM056 JS tests: ${n}/${n} PASS`);