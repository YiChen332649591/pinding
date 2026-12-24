/* GM056 枪口锚点与投射物同步（combat.muzzle）标准 JS 核心：握把 → 枪口 → 子弹头唯一几何来源。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GM056 = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = "1.0.0";
  const DEFAULT_CONFIG = { flash_duration: 0.07, recoil_px: 3.0, flip_y_left: true, max_muzzles: 8, max_pellets: 64, near_clamp_clearance: 4.0 };
  const DEFAULT_MUZZLE = { x: 20.0, y: 0.0 };
  const RAD = Math.PI / 180;
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const getOr = (o, k, d) => (o && has(o, k) ? o[k] : d);
  const finite = (v) => { if (v === null || v === undefined || typeof v === "boolean") return null; const n = Number(v); return (typeof v === "string" && v.trim() === "") || !Number.isFinite(n) ? null : n; };
  const intInRange = (v, lo, hi) => { const f = finite(v); if (f === null || f !== Math.trunc(f)) return null; const i = Math.trunc(f); return i < lo || i > hi ? null : i; };
  const rad = (d) => d * Math.PI / 180;
  const deg = (r) => r * 180 / Math.PI;
  const copy = (v) => JSON.parse(JSON.stringify(v));

  function defaultWeapons() {
    return [
      { id: "pistol", name: "手枪", hand: { x: 24, y: -8.6 }, muzzles: [{ x: 27, y: -5 }], recoil: 3, flash_duration: 0.07, pellets: 1, spread_deg: 0, speed: 620, bullet_radius: 4, color: "#ffd76a" },
      { id: "rifle", name: "步枪", hand: { x: 24, y: -8.6 }, muzzles: [{ x: 44, y: -4 }], recoil: 3, flash_duration: 0.07, pellets: 1, spread_deg: 0, speed: 720, bullet_radius: 4, color: "#8fd3ff" },
      { id: "shotgun", name: "霰弹枪", hand: { x: 24, y: -8.6 }, muzzles: [{ x: 40, y: -5 }], recoil: 4, flash_duration: 0.07, pellets: 5, spread_deg: 16, speed: 560, bullet_radius: 4, color: "#ffb46b" },
      { id: "twin_cannon", name: "双管机炮", hand: { x: 24, y: -8.6 }, muzzles: [{ x: 32, y: -6 }, { x: 32, y: 6 }], recoil: 3, flash_duration: 0.07, pellets: 2, spread_deg: 0, speed: 660, bullet_radius: 4, color: "#ff8a8a" },
      { id: "staff", name: "法杖", hand: { x: 24, y: -8.6 }, muzzles: [{ x: 42, y: -3, angle_deg: 0 }], recoil: 2, flash_duration: 0.07, pellets: 1, spread_deg: 0, speed: 480, bullet_radius: 5, color: "#b388ff" },
    ];
  }

  class MuzzleSync {
    constructor(config, withDefaults = true) {
      const cfg = Object.assign({}, DEFAULT_CONFIG);
      if (config && typeof config === "object") for (const k of Object.keys(cfg)) if (has(config, k)) cfg[k] = config[k];
      this.config = cfg;
      this.reset();
      if (withDefaults) for (const w of defaultWeapons()) this.registerWeapon(w);
    }
    reset() {
      this.weapons = {}; this.actors = {};
      this.stats = { fires: 0, bullets: 0, clamped: 0, flashes_started: 0, ticks: 0 };
      this.events = [];
    }
    _emit(type, payload) {
      const ev = Object.assign({ seq: this.events.length + 1, type }, payload || {});
      this.events.push(ev); return ev;
    }
    drainEvents() { const out = copy(this.events); this.events = []; return out; }

    registerWeapon(spec) {
      if (!spec || typeof spec !== "object") return { ok: false, reason: "invalid_weapon_spec" };
      let wid = spec.id;
      if (typeof wid !== "string" || !wid.trim()) return { ok: false, reason: "invalid_weapon_id" };
      wid = wid.trim();
      const hand = getOr(spec, "hand", { x: 0, y: 0 });
      if (!hand || typeof hand !== "object") return { ok: false, reason: "invalid_hand" };
      const hx = finite(getOr(hand, "x", 0)), hy = finite(getOr(hand, "y", 0));
      if (hx === null || hy === null) return { ok: false, reason: "invalid_hand" };
      let rawMuzzles = spec.muzzles;
      if ((rawMuzzles === undefined || rawMuzzles === null) && spec.muzzle && typeof spec.muzzle === "object" && !Array.isArray(spec.muzzle)) rawMuzzles = [spec.muzzle];
      if (rawMuzzles === undefined || rawMuzzles === null) rawMuzzles = [{ x: DEFAULT_MUZZLE.x, y: DEFAULT_MUZZLE.y }];
      if (!Array.isArray(rawMuzzles) || !rawMuzzles.length) return { ok: false, reason: "invalid_muzzles" };
      if (rawMuzzles.length > Math.trunc(Number(this.config.max_muzzles) || 8)) return { ok: false, reason: "too_many_muzzles" };
      const muzzles = [];
      for (const m of rawMuzzles) {
        if (!m || typeof m !== "object") return { ok: false, reason: "invalid_muzzle" };
        const mx = finite(m.x), my = finite(m.y), ad = finite(getOr(m, "angle_deg", 0));
        if (mx === null || my === null || ad === null) return { ok: false, reason: "invalid_muzzle" };
        muzzles.push({ x: mx, y: my, angle_deg: ad });
      }
      const flip = getOr(spec, "flip_y_left", getOr(this.config, "flip_y_left", true));
      if (typeof flip !== "boolean") return { ok: false, reason: "invalid_flip_y_left" };
      const recoil = finite(getOr(spec, "recoil", getOr(this.config, "recoil_px", 3.0)));
      if (recoil === null || recoil < 0) return { ok: false, reason: "invalid_recoil" };
      const fd = finite(getOr(spec, "flash_duration", getOr(this.config, "flash_duration", 0.07)));
      if (fd === null || fd <= 0) return { ok: false, reason: "invalid_flash_duration" };
      const pellets = intInRange(getOr(spec, "pellets", 1), 1, Math.trunc(Number(this.config.max_pellets) || 64));
      if (pellets === null) return { ok: false, reason: "invalid_pellets" };
      const spread = finite(getOr(spec, "spread_deg", 0));
      if (spread === null || spread < 0 || spread > 360) return { ok: false, reason: "invalid_spread" };
      const br = finite(getOr(spec, "bullet_radius", 4));
      if (br === null || br < 0) return { ok: false, reason: "invalid_bullet_radius" };
      const speed = finite(getOr(spec, "speed", 600));
      if (speed === null || speed < 0) return { ok: false, reason: "invalid_speed" };
      let color = getOr(spec, "color", "#ffd76a");
      if (typeof color !== "string" || !color) color = "#ffd76a";
      let name = getOr(spec, "name", wid);
      if (typeof name !== "string" || !name) name = wid;
      const w = { id: wid, name, hand: { x: hx, y: hy }, muzzles, flip_y_left: flip, recoil, flash_duration: fd, pellets, spread_deg: spread, bullet_radius: br, speed, color };
      const replaced = has(this.weapons, wid);
      this.weapons[wid] = w;
      this._emit("weapon_registered", { weapon_id: wid, replaced });
      return { ok: true, weapon: copy(w), replaced };
    }
    getWeapon(id) { return has(this.weapons, id) ? copy(this.weapons[id]) : null; }
    listWeapons() { return Object.keys(this.weapons); }
    removeWeapon(id) {
      if (!has(this.weapons, id)) return { ok: false, reason: "unknown_weapon" };
      for (const a of Object.values(this.actors)) if (a.weapon_id === id) return { ok: false, reason: "weapon_in_use" };
      delete this.weapons[id]; this._emit("weapon_removed", { weapon_id: id }); return { ok: true };
    }

    setActor(actorId, pose) {
      if (typeof actorId !== "string" || !actorId.trim()) return { ok: false, reason: "invalid_actor_id" };
      actorId = actorId.trim();
      if (!pose || typeof pose !== "object") return { ok: false, reason: "invalid_pose" };
      const cur = has(this.actors, actorId) ? this.actors[actorId] : null;
      const x = finite(getOr(pose, "x", cur ? cur.x : undefined)), y = finite(getOr(pose, "y", cur ? cur.y : undefined));
      if (x === null || y === null) return { ok: false, reason: "invalid_position" };
      const fv = finite(getOr(pose, "facing", cur ? cur.facing : 1));
      if (fv === null || fv === 0) return { ok: false, reason: "invalid_facing" };
      const facing = fv > 0 ? 1 : -1;
      const wid = getOr(pose, "weapon_id", cur ? cur.weapon_id : undefined);
      if (typeof wid !== "string" || !has(this.weapons, wid)) return { ok: false, reason: "unknown_weapon" };
      let aim = getOr(pose, "aim_angle", cur ? cur.aim_angle : null);
      if (aim !== null && aim !== undefined) { aim = finite(aim); if (aim === null) return { ok: false, reason: "invalid_aim_angle" }; } else aim = null;
      const flash = cur && cur.weapon_id === wid ? cur.flash : null;
      this.actors[actorId] = { id: actorId, x, y, facing, aim_angle: aim, weapon_id: wid, flash };
      this._emit("actor_set", { actor_id: actorId, weapon_id: wid });
      return { ok: true, actor: copy(this.actors[actorId]) };
    }
    moveActor(actorId, x, y) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      const fx = finite(x), fy = finite(y);
      if (fx === null || fy === null) return { ok: false, reason: "invalid_position" };
      a.x = fx; a.y = fy; return { ok: true, x: fx, y: fy };
    }
    setFacing(actorId, facing) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      const fv = finite(facing);
      if (fv === null || fv === 0) return { ok: false, reason: "invalid_facing" };
      a.facing = fv > 0 ? 1 : -1; return { ok: true, facing: a.facing };
    }
    setAim(actorId, opts) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      opts = opts && typeof opts === "object" ? opts : {};
      let angle;
      if (opts.angle_deg !== undefined && opts.angle_deg !== null) { const v = finite(opts.angle_deg); if (v === null) return { ok: false, reason: "invalid_angle" }; angle = rad(v); }
      else if (opts.angle !== undefined && opts.angle !== null) { const v = finite(opts.angle); if (v === null) return { ok: false, reason: "invalid_angle" }; angle = v; }
      else if (opts.target && typeof opts.target === "object") { const tx = finite(opts.target.x), ty = finite(opts.target.y); if (tx === null || ty === null) return { ok: false, reason: "invalid_target" }; angle = Math.atan2(ty - a.y, tx - a.x); }
      else return { ok: false, reason: "no_angle" };
      a.aim_angle = angle; this._emit("aim_changed", { actor_id: actorId, angle });
      return { ok: true, angle, angle_deg: deg(angle) };
    }
    equip(actorId, weaponId) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      if (typeof weaponId !== "string" || !has(this.weapons, weaponId)) return { ok: false, reason: "unknown_weapon" };
      if (a.weapon_id !== weaponId) { a.weapon_id = weaponId; a.flash = null; }
      this._emit("equip", { actor_id: actorId, weapon_id: weaponId });
      return { ok: true, weapon_id: weaponId };
    }

    _resolveAngle(a, opts) {
      if (opts && typeof opts === "object") {
        if (opts.angle !== undefined && opts.angle !== null) { const v = finite(opts.angle); return v === null ? [null, "invalid_angle"] : [v, null]; }
        if (opts.angle_deg !== undefined && opts.angle_deg !== null) { const v = finite(opts.angle_deg); return v === null ? [null, "invalid_angle"] : [rad(v), null]; }
        const t = opts.target;
        if (t && typeof t === "object") { const tx = finite(t.x), ty = finite(t.y); if (tx === null || ty === null) return [null, "invalid_target"]; return [Math.atan2(ty - a.y, tx - a.x), null]; }
      }
      if (a.aim_angle !== null) return [a.aim_angle, null];
      return [a.facing < 0 ? Math.PI : 0, null];
    }
    _geometry(a, w, angle, recoilPx) {
      const hand = { x: a.x + a.facing * w.hand.x, y: a.y + w.hand.y };
      const c = Math.cos(angle), s = Math.sin(angle);
      const flip = w.flip_y_left && c < -1e-12 ? -1 : 1;
      const muzzles = w.muzzles.map((m, i) => {
        const tx = m.x - recoilPx, ty = m.y * flip;
        const wx = hand.x + c * tx - s * ty, wy = hand.y + s * tx + c * ty;
        const ba = angle + rad(m.angle_deg);
        return { barrel: i, x: wx, y: wy, angle: ba, angle_deg: deg(ba) };
      });
      return { hand, flip, muzzles };
    }
    muzzleWorld(actorId, opts) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      const w = this.weapons[a.weapon_id];
      opts = opts && typeof opts === "object" ? opts : {};
      const [angle, err] = this._resolveAngle(a, opts);
      if (err) return { ok: false, reason: err };
      const recoilPx = finite(getOr(opts, "recoil_px", 0.0));
      if (recoilPx === null || recoilPx < 0) return { ok: false, reason: "invalid_recoil" };
      const g = this._geometry(a, w, angle, recoilPx);
      return { ok: true, actor_id: actorId, weapon_id: w.id, hand: g.hand, angle, angle_deg: deg(angle), flip_y: g.flip, recoil_px: recoilPx, primary: copy(g.muzzles[0]), muzzles: g.muzzles };
    }

    fire(actorId, opts) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      const w = this.weapons[a.weapon_id];
      opts = opts && typeof opts === "object" ? opts : {};
      const [angle, err] = this._resolveAngle(a, opts);
      if (err) return { ok: false, reason: err };
      let tgt = null;
      if (opts.target !== undefined && opts.target !== null) {
        const t = opts.target;
        if (typeof t !== "object") return { ok: false, reason: "invalid_target" };
        const tx = finite(t.x), ty = finite(t.y), tr = finite(getOr(t, "radius", 0));
        if (tx === null || ty === null || tr === null || tr < 0) return { ok: false, reason: "invalid_target" };
        tgt = { x: tx, y: ty, radius: tr };
      }
      const nearClamp = getOr(opts, "near_clamp", true);
      if (typeof nearClamp !== "boolean") return { ok: false, reason: "invalid_near_clamp" };
      const clearance = finite(getOr(opts, "clearance", getOr(this.config, "near_clamp_clearance", 4.0)));
      if (clearance === null || clearance < 0) return { ok: false, reason: "invalid_clearance" };
      const pellets = intInRange(getOr(opts, "pellets", w.pellets), 1, Math.trunc(Number(this.config.max_pellets) || 64));
      if (pellets === null) return { ok: false, reason: "invalid_pellets" };
      const spread = finite(getOr(opts, "spread_deg", w.spread_deg));
      if (spread === null || spread < 0 || spread > 360) return { ok: false, reason: "invalid_spread" };
      const speed = finite(getOr(opts, "speed", w.speed));
      if (speed === null || speed < 0) return { ok: false, reason: "invalid_speed" };
      const turn = getOr(opts, "turn", true);
      if (typeof turn !== "boolean") return { ok: false, reason: "invalid_turn" };
      const g = this._geometry(a, w, angle, 0.0);
      const bullets = []; let nclamp = 0;
      for (let i = 0; i < pellets; i++) {
        const m = g.muzzles[i % g.muzzles.length];
        let off = 0.0;
        if (pellets > 1 && spread > 0) off = -spread / 2.0 + spread * i / (pellets - 1);
        const ba = m.angle + rad(off);
        let x = m.x, y = m.y, clamped = false;
        if (tgt && nearClamp) {
          const muzzleDist = Math.hypot(x - a.x, y - a.y);
          const limit = Math.hypot(tgt.x - a.x, tgt.y - a.y) - tgt.radius - clearance;
          if (limit < muzzleDist) { const cl = Math.max(0.0, limit); x = a.x + Math.cos(ba) * cl; y = a.y + Math.sin(ba) * cl; clamped = true; }
        }
        bullets.push({ index: i, barrel: m.barrel, x, y, angle: ba, angle_deg: deg(ba), vx: Math.cos(ba) * speed, vy: Math.sin(ba) * speed, clamped, muzzle: { x: m.x, y: m.y } });
        if (clamped) nclamp++;
      }
      if (turn) a.aim_angle = angle;
      const fd = w.flash_duration;
      a.flash = { t: fd, duration: fd, color: w.color };
      this.stats.fires++; this.stats.bullets += bullets.length; this.stats.clamped += nclamp; this.stats.flashes_started++;
      const primary = { x: g.muzzles[0].x, y: g.muzzles[0].y };
      this._emit("flash_started", { actor_id: actorId, weapon_id: w.id, x: primary.x, y: primary.y, duration: fd });
      this._emit("fire", { actor_id: actorId, weapon_id: w.id, angle, bullets: bullets.length, clamped: nclamp });
      return { ok: true, actor_id: actorId, weapon_id: w.id, angle, angle_deg: deg(angle), muzzle: primary, bullets, clamped: nclamp };
    }

    beam(actorId, opts) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      const w = this.weapons[a.weapon_id];
      opts = opts && typeof opts === "object" ? opts : {};
      const range = finite(opts.range);
      if (range === null || range <= 0) return { ok: false, reason: "invalid_range" };
      const [angle, err] = this._resolveAngle(a, opts);
      if (err) return { ok: false, reason: err };
      const turn = getOr(opts, "turn", true);
      if (typeof turn !== "boolean") return { ok: false, reason: "invalid_turn" };
      const g = this._geometry(a, w, angle, 0.0);
      const o = g.muzzles[0];
      if (turn) a.aim_angle = angle;
      const end = { x: o.x + Math.cos(angle) * range, y: o.y + Math.sin(angle) * range };
      return { ok: true, actor_id: actorId, weapon_id: w.id, origin: { x: o.x, y: o.y }, angle, angle_deg: deg(angle), end, range };
    }

    tick(dt) {
      const d = finite(dt);
      if (d === null || d < 0) return { ok: false, reason: "invalid_dt" };
      const ended = [];
      for (const [aid, a] of Object.entries(this.actors)) {
        const f = a.flash;
        if (f) {
          f.t = Math.max(0.0, f.t - d);
          if (f.t <= 0.0) { a.flash = null; ended.push(aid); this._emit("flash_ended", { actor_id: aid }); }
        }
      }
      this.stats.ticks++;
      return { ok: true, dt: d, ended };
    }

    getView(actorId) {
      const a = has(this.actors, actorId) ? this.actors[actorId] : null;
      if (!a) return { ok: false, reason: "unknown_actor" };
      const w = this.weapons[a.weapon_id];
      const angle = a.aim_angle !== null ? a.aim_angle : (a.facing < 0 ? Math.PI : 0.0);
      const f = a.flash;
      let recoilPx = 0.0, flashView = null;
      if (f) {
        const k = f.duration > 0 ? Math.max(0.0, Math.min(1.0, f.t / f.duration)) : 0.0;
        recoilPx = w.recoil * k;
        flashView = { active: true, t: f.t, duration: f.duration, alpha: k, color: f.color };
      }
      const g = this._geometry(a, w, angle, recoilPx);
      const rest = this._geometry(a, w, angle, 0.0);
      return { ok: true, actor_id: actorId, weapon_id: w.id, weapon_name: w.name, x: a.x, y: a.y, facing: a.facing,
        hand: g.hand, angle, angle_deg: deg(angle), flip_y: g.flip, recoil_px: recoilPx,
        muzzle: { x: g.muzzles[0].x, y: g.muzzles[0].y }, rest_muzzle: { x: rest.muzzles[0].x, y: rest.muzzles[0].y },
        muzzles: g.muzzles, rest_muzzles: rest.muzzles, flash: flashView };
    }

    snapshot() { return { version: VERSION, config: copy(this.config), weapons: copy(this.weapons), actors: copy(this.actors), stats: copy(this.stats) }; }
  }

  function createMuzzleSync(config, withDefaults = true) { return new MuzzleSync(config, withDefaults); }

  return { VERSION, MuzzleSync, createMuzzleSync, defaultWeapons };
});