/* GM059 导演刷怪（spawn.director）标准 JS 核心：玩家强度评估 → 平滑 → 节奏预算 → 刷怪/精英/远程/事件节奏。
 * 只负责导演决策与预算，不创建怪物、不读表、不结算伤害；具体刷怪与数值由宿主接入。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GM059 = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = "1.0.0";
  const TAU = Math.PI * 2;
  const DEFAULT_CONFIG = {
    rating: { tRef: 10, speedExp: 0.6, oRef: 30, sRef: 30, kRef: 10 },
    run: { seconds: 720 },
    director: {
      tauFollow: 4, beta: 1, countExp: 0.5, r0: 3, rMin: 1.2, rMax: 14,
      aliveCap: 260, contactRate: 2.2, bossSpawnRateMul: 0.7, rangedEvery: 30,
      wave: [{ amp: 0.12, period: 45 }, { amp: 0.06, period: 17 }], waveGrow: 1.3,
      surge: { every: [22, 55], dur: [4, 9], amp: [0.18, 0.42], from: 200 },
      creepPerMin: 0.06, speedGrow: 0.3
    },
    relief: {
      levelUp: { depth: [0.04, 0.1], dur: [2, 5] },
      chest: { depth: [0.04, 0.1], dur: [2, 5] },
      weapon: { depth: [0.04, 0.1], dur: [2, 5] },
      small: { depth: [0.04, 0.1], dur: [2, 5] },
      default: { depth: [0.04, 0.1], dur: [2, 5] }
    },
    lag: {
      levelUp: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      chest: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      shop: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      pact: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      boon: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      legend: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      default: { hold: [3, 9], ramp: [5, 14], perGain: 110, maxHold: 45 },
      floor: 0.4, floorBig: 0.3
    },
    rewards: { eliteEvery: [38, 70] },
    events: { first: 50, every: [34, 58] }
  };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const finite = (v) => {
    if (v === null || v === undefined || typeof v === "boolean") return null;
    const n = Number(v);
    return (typeof v === "string" && v.trim() === "") || !Number.isFinite(n) ? null : n;
  };
  const num = (v, d) => { const n = finite(v); return n === null ? (d || 0) : n; };
  const clamp = (v, a, b) => (v < a ? a : (v > b ? b : v));
  function getPath(obj, path, dflt) {
    const parts = String(path).split(".");
    let cur = obj;
    for (const p of parts) {
      if (cur && typeof cur === "object" && has(cur, p)) cur = cur[p];
      else return dflt;
    }
    return cur === undefined || cur === null || cur === "" ? dflt : cur;
  }
  function deepMerge(base, extra) {
    const out = copy(base);
    if (!isObj(extra)) return out;
    for (const k of Object.keys(extra)) {
      if (isObj(extra[k]) && isObj(out[k])) out[k] = deepMerge(out[k], extra[k]);
      else out[k] = copy(extra[k]);
    }
    return out;
  }
  function asPair(v, dflt) {
    let a = v;
    if (typeof a === "string") { try { a = JSON.parse(a); } catch (e) { a = null; } }
    if (!Array.isArray(a) || a.length < 2) return dflt.slice();
    const x = finite(a[0]), y = finite(a[1]);
    if (x === null || y === null) return dflt.slice();
    return [x, y];
  }
  function asWaves(v, dflt) {
    let a = v;
    if (typeof a === "string") { try { a = JSON.parse(a); } catch (e) { a = null; } }
    if (!Array.isArray(a) || !a.length) return copy(dflt);
    const out = [];
    for (const w of a) {
      if (!isObj(w)) return copy(dflt);
      const amp = finite(w.amp), period = finite(w.period);
      if (amp === null || period === null || period <= 0) return copy(dflt);
      out.push({ amp, period });
    }
    return out;
  }

  class Director {
    constructor(options) {
      options = isObj(options) ? options : {};
      this.rng = typeof options.rng === "function" ? options.rng : Math.random;
      this._getter = typeof options.config === "function" ? options.config : null;
      this.config = deepMerge(DEFAULT_CONFIG, isObj(options.config) ? options.config : {});
      this.oRef = num(options.oRef, num(this._cfg("rating.oRef", 30), 30));
      this.sRef = num(options.sRef, num(this._cfg("rating.sRef", 30), 30));
      this.kRef = num(options.kRef, num(this._cfg("rating.kRef", 10), 10));
      this._events = [];
      this.reset(0);
    }
    _cfg(path, dflt) {
      const base = getPath(this.config, path, undefined);
      let v = base === undefined ? dflt : base;
      if (this._getter) {
        const got = this._getter(path, dflt);
        if (got !== undefined && got !== null && got !== "") v = got;
      }
      return v === undefined || v === null || v === "" ? dflt : v;
    }
    _pair(path, dflt) { return asPair(this._cfg(path, dflt), dflt); }
    _waves() { return asWaves(this._cfg("director.wave", DEFAULT_CONFIG.director.wave), DEFAULT_CONFIG.director.wave); }
    _emit(type, payload) {
      const ev = Object.assign({ seq: this._events.length + 1, type }, payload || {});
      this._events.push(ev); return ev;
    }
    drainEvents() { const out = copy(this._events); this._events = []; return out; }

    reset(t) {
      t = num(t, 0);
      const from = num(this._cfg("director.surge.from", 200), 200);
      const every = this._pair("director.surge.every", [22, 55]);
      const waves = this._waves();
      const phases = [];
      for (let i = 0; i < waves.length; i++) phases.push(this.rng() * TAU);
      const nextSurge = from + this.rng() * Math.max(0, every[1] - every[0]);
      const el = this._pair("rewards.eliteEvery", [38, 70]);
      const eliteT = el[0] + this.rng() * Math.max(0, el[1] - el[0]);
      this.Pf = null; this.On = 1; this.Kn = 1; this.S = 0;
      this.phases = phases;
      this.reliefs = []; this.lags = []; this.surge = null;
      this.nextSurge = nextSurge;
      this.budget = 0;
      this.eliteT = eliteT;
      this.rangedT = num(this._cfg("director.rangedEvery", 30), 30);
      this.eventT = num(this._cfg("events.first", 50), 50);
      this._events = [];
      const oRef = this.oRef, kRef = this.kRef, contact = num(this._cfg("director.contactRate", 2.2), 2.2);
      this.out = {
        mult: 1, wave: 1, relief: 0, lag: 1, surge: 0, Pm: 1, Pp: 1,
        H: oRef, A: kRef, r: 3, h: oRef / 3, a: kRef / contact, dmgNorm: 1, spd: 1
      };
      return this.getView();
    }

    monsterSpeedAt(t) {
      const secs = num(this._cfg("run.seconds", 720), 720);
      const grow = num(this._cfg("director.speedGrow", 0.3), 0.3);
      return 1 + (grow * Math.min(num(t, 0), secs)) / secs;
    }

    heroK(stats) {
      stats = isObj(stats) ? stats : {};
      const tRef = num(this._cfg("rating.tRef", 10), 10);
      const spdExp = num(this._cfg("rating.speedExp", 0.6), 0.6);
      const maxHp = num(stats.maxHp, 100);
      const heal = num(stats.regen, 0) * (stats.healMul === undefined ? 1 : num(stats.healMul, 1));
      const barrier = num(stats.barrier, 0) > 0 ? (0.15 * maxHp * num(stats.barrier, 0)) / 12 : 0;
      const guard = num(stats.guard, 0) > 0 ? ((0.4 * maxHp * num(stats.guard, 0)) / 30) * 0.8 : 0;
      const speed = num(stats.speed, 98);
      const enemySpd = stats.enemySpd === undefined || stats.enemySpd === null ? 1 : num(stats.enemySpd, 1);
      const speedF = Math.pow(speed / (98 * this.monsterSpeedAt(num(stats.t, 0)) * enemySpd), spdExp);
      return Math.max(0.05, ((maxHp / tRef + heal + barrier + guard) / Math.max(0.1, num(stats.dmgTaken, 1))) * speedF);
    }

    addRelief(kind, gain) {
      kind = String(kind || "default");
      const dep = this._pair("relief." + kind + ".depth", [0.04, 0.1]);
      const du = this._pair("relief." + kind + ".dur", [2, 5]);
      const depth = Math.min(0.35, dep[0] + (dep[1] - dep[0]) * this.rng() + Math.max(0, num(gain, 0)) * 0.3);
      const dur = du[0] + (du[1] - du[0]) * this.rng();
      this.reliefs.push({ depth, dur, t: 0, kind });
      return { depth, dur, kind };
    }
    addLag(kind, gain) {
      kind = String(kind || "default");
      gain = num(gain, 0);
      if (!(gain > 0.002)) return null;
      const hd = this._pair("lag." + kind + ".hold", [3, 9]);
      const rg = this._pair("lag." + kind + ".ramp", [5, 14]);
      const pg = num(this._cfg("lag." + kind + ".perGain", 110), 110);
      const mh = num(this._cfg("lag." + kind + ".maxHold", 45), 45);
      const hold = Math.min(mh, hd[0] + (hd[1] - hd[0]) * this.rng() + pg * gain);
      const ramp = rg[0] + (rg[1] - rg[0]) * this.rng();
      const item = { f: 1 / (1 + gain), hold, ramp, t: 0, big: kind === "boon" || kind === "legend", kind };
      this.lags.push(item);
      return copy(item);
    }
    lagNow() {
      let f = 1, big = false;
      for (let i = 0; i < this.lags.length; i++) {
        const l = this.lags[i];
        const kk = l.t < l.hold ? l.f : l.f + (1 - l.f) * Math.min(1, (l.t - l.hold) / l.ramp);
        f *= kk;
        if (l.big && l.t < l.hold + l.ramp) big = true;
      }
      const floor = num(this._cfg("lag.floor", 0.4), 0.4);
      const floorBig = num(this._cfg("lag.floorBig", 0.3), 0.3);
      return Math.max(big ? floorBig : floor, f);
    }
    reliefNow() {
      let best = 0;
      for (let i = 0; i < this.reliefs.length; i++) {
        const rr = this.reliefs[i];
        const k = rr.t / rr.dur;
        const shape = k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3);
        best = Math.max(best, rr.depth * shape);
      }
      return best;
    }

    tick(dt, ctx) {
      const d0 = finite(dt);
      if (d0 === null || d0 < 0) return { ok: false, reason: "invalid_dt" };
      ctx = isObj(ctx) ? ctx : {};
      const t = num(ctx.t, 0), difficulty = num(ctx.difficulty, 0);
      const oRef = this.oRef, sRef = this.sRef, kRef = this.kRef;
      const O = Math.max(1, num(ctx.o, 0) > 0 ? num(ctx.o, 0) : oRef);
      const Sb = Math.max(1, num(ctx.sb, 0) > 0 ? num(ctx.sb, 0) : O * 0.9);
      const kVal = ctx.k === undefined || ctx.k === null ? kRef : num(ctx.k, kRef);
      const On = O / oRef, Sn = Sb / sRef, Kn = kVal / kRef;
      const Dn = Math.pow(On, 0.75) * Math.pow(Math.max(1e-6, Sn), 0.25);
      const P = Math.sqrt(Dn * Kn);
      if (this.Pf === null || this.Pf === undefined) { this.Pf = P; this.On = On; this.Kn = Kn; this.S = Sb; }
      const tau = Math.max(1e-6, num(this._cfg("director.tauFollow", 4), 4));
      const smooth = 1 - Math.exp(-d0 / tau);
      this.Pf += (P - this.Pf) * smooth;
      this.On += (On - this.On) * smooth;
      this.Kn += (Kn - this.Kn) * smooth;
      this.S += (Sb - this.S) * smooth;
      for (let i = this.reliefs.length - 1; i >= 0; i--) {
        this.reliefs[i].t += d0;
        if (this.reliefs[i].t >= this.reliefs[i].dur) this.reliefs.splice(i, 1);
      }
      for (let j = this.lags.length - 1; j >= 0; j--) {
        this.lags[j].t += d0;
        if (this.lags[j].t >= this.lags[j].hold + this.lags[j].ramp) this.lags.splice(j, 1);
      }
      const secs = num(this._cfg("run.seconds", 720), 720);
      const grow = 1 + num(this._cfg("director.waveGrow", 1.3), 1.3) * Math.min(t, secs) / secs;
      const waves = this._waves();
      let wave = 1;
      for (let w = 0; w < waves.length; w++) {
        wave += num(waves[w].amp, 0) * grow * Math.sin((TAU * t) / num(waves[w].period, 45) + (this.phases[w] || 0));
      }
      let surge = 0;
      const bossAlive = !!ctx.bossAlive;
      const hasBoss = ctx.hasBoss !== undefined ? !!ctx.hasBoss : bossAlive;
      if (this.surge) {
        this.surge.t += d0;
        const sg = this.surge, kk = sg.t / sg.dur;
        surge = kk < 0.15 ? sg.amp * (kk / 0.15) : kk < 0.75 ? sg.amp : sg.amp * Math.max(0, 1 - (kk - 0.75) / 0.25);
        if (sg.t >= sg.dur) this.surge = null;
      } else if (t >= this.nextSurge && !hasBoss) {
        const sev = this._pair("director.surge.every", [22, 55]);
        const sdu = this._pair("director.surge.dur", [4, 9]);
        const sam = this._pair("director.surge.amp", [0.18, 0.42]);
        const sfrom = num(this._cfg("director.surge.from", 200), 200);
        const late = Math.min(1, (t - sfrom) / Math.max(1, secs - sfrom));
        const dur = sdu[0] + this.rng() * Math.max(0, sdu[1] - sdu[0]);
        const amp = (sam[0] + this.rng() * Math.max(0, sam[1] - sam[0])) * (0.6 + 0.6 * late);
        this.surge = { t: 0, dur, amp };
        this.nextSurge = t + sev[0] + this.rng() * Math.max(0, sev[1] - sev[0]) * (1.2 - 0.5 * late);
        this._emit("surge_started", { amp, dur, next_surge: this.nextSurge });
      }
      const relief = this.reliefNow(), lag = this.lagNow();
      const mult = (1 + difficulty) * wave * (1 - relief) * (1 + surge);
      const creep = num(this._cfg("director.creepPerMin", 0.06), 0.06) * t / 60;
      const Pm = this.Pf * lag * mult + creep;
      const Pp = Math.max(1e-6, this.Pf);
      const beta = num(this._cfg("director.beta", 1), 1);
      const Hn = Pm * Math.pow(this.On / Pp, beta) * Math.pow(Pp, 1 - beta);
      const An = Pm * Math.pow(this.Kn / Pp, beta) * Math.pow(Pp, 1 - beta);
      const H = Hn * oRef, A = An * kRef;
      const rate = clamp(
        num(this._cfg("director.r0", 3), 3) * Math.pow(Math.max(1e-6, Hn), num(this._cfg("director.countExp", 0.5), 0.5)),
        num(this._cfg("director.rMin", 1.2), 1.2),
        num(this._cfg("director.rMax", 14), 14)
      );
      const o = this.out;
      o.mult = mult; o.wave = wave; o.relief = relief; o.lag = lag; o.surge = surge;
      o.Pm = Pm; o.Pp = this.Pf; o.creep = creep; o.H = H; o.A = A; o.r = rate;
      o.h = H / Math.max(1e-6, rate);
      o.a = A / num(this._cfg("director.contactRate", 2.2), 2.2);
      if (ctx.dmgNorm !== undefined && ctx.dmgNorm !== null) o.dmgNorm = num(ctx.dmgNorm, 1);
      o.spd = this.monsterSpeedAt(t) * (num(ctx.enemySpd, 1) || 1);
      const aliveCap = num(this._cfg("director.aliveCap", 260), 260);
      const alive = num(ctx.aliveCount, 0);
      const bossMul = num(this._cfg("director.bossSpawnRateMul", 0.7), 0.7);
      this.budget += rate * (bossAlive ? bossMul : 1) * d0;
      if (alive >= aliveCap) this.budget = Math.min(this.budget, 2);
      return { ok: true, out: copy(o), allow_spawn: alive < aliveCap, alive_cap: aliveCap, budget: this.budget };
    }

    consumeSpawn(weight) {
      const w = finite(weight);
      if (w === null) return { ok: false, reason: "invalid_weight", budget: this.budget };
      this.budget -= w;
      return { ok: true, budget: this.budget };
    }
    stepElite(dt, opts) {
      const d0 = finite(dt);
      if (d0 === null || d0 < 0) return { ok: false, reason: "invalid_dt" };
      opts = isObj(opts) ? opts : {};
      const bossAlive = !!opts.bossAlive;
      const pool = Array.isArray(opts.pool) ? opts.pool : [];
      if (!(this.eliteT > 0)) return { ok: true, spawned: null, disabled: true };
      this.eliteT -= d0;
      if (this.eliteT <= 0) {
        const el = this._pair("rewards.eliteEvery", [38, 70]);
        this.eliteT = el[0] + this.rng() * Math.max(0, el[1] - el[0]);
        if (!bossAlive && pool.length) {
          const ek = pool[Math.floor(this.rng() * pool.length) % pool.length];
          if (typeof opts.spawn === "function") opts.spawn(ek);
          return { ok: true, spawned: ek, next: this.eliteT };
        }
        return { ok: true, spawned: null, blocked: bossAlive, next: this.eliteT };
      }
      return { ok: true, spawned: null, next: this.eliteT };
    }
    stepRanged(dt, opts) {
      const d0 = finite(dt);
      if (d0 === null || d0 < 0) return { ok: false, reason: "invalid_dt" };
      opts = isObj(opts) ? opts : {};
      const every = num(this._cfg("director.rangedEvery", 30), 30);
      if (this.rangedT === null || this.rangedT === undefined) this.rangedT = every;
      const aliveCap = num(opts.aliveCap, num(this._cfg("director.aliveCap", 260), 260));
      let alive = num(opts.aliveCount, 0);
      const picked = [];
      this.rangedT -= d0;
      while (this.rangedT <= 0) {
        this.rangedT += every;
        if (alive < aliveCap) {
          const rk = typeof opts.pick === "function" ? opts.pick() : null;
          if (rk) {
            const res = typeof opts.spawn === "function" ? opts.spawn(rk) : null;
            if (res) { picked.push(rk); alive++; }
          }
        }
      }
      return { ok: true, spawned: picked.length, keys: picked, next: this.rangedT };
    }
    stepEvent(dt, spawnEvent) {
      const d0 = finite(dt);
      if (d0 === null || d0 < 0) return { ok: false, reason: "invalid_dt" };
      this.eventT -= d0;
      if (this.eventT <= 0) {
        const evEvery = this._pair("events.every", [34, 58]);
        this.eventT = evEvery[0] + this.rng() * Math.max(1, evEvery[1] - evEvery[0]);
        if (typeof spawnEvent === "function") spawnEvent();
        return { ok: true, triggered: true, next: this.eventT };
      }
      return { ok: true, triggered: false, next: this.eventT };
    }

    getView() {
      return {
        out: copy(this.out), Pf: this.Pf, On: this.On, Kn: this.Kn, S: this.S,
        budget: this.budget, eliteT: this.eliteT, rangedT: this.rangedT, eventT: this.eventT,
        nextSurge: this.nextSurge, surge: this.surge ? copy(this.surge) : null,
        reliefs: copy(this.reliefs), lags: copy(this.lags)
      };
    }
    snapshot() {
      return {
        schema: "gameplug.director_spawn_snapshot/1.0", version: VERSION, config: copy(this.config),
        Pf: this.Pf, On: this.On, Kn: this.Kn, S: this.S, phases: copy(this.phases),
        reliefs: copy(this.reliefs), lags: copy(this.lags), surge: this.surge ? copy(this.surge) : null,
        nextSurge: this.nextSurge, budget: this.budget, eliteT: this.eliteT, rangedT: this.rangedT, eventT: this.eventT,
        out: copy(this.out)
      };
    }
    restore(snapshot) {
      if (!isObj(snapshot) || snapshot.schema !== "gameplug.director_spawn_snapshot/1.0") return { ok: false, reason: "invalid_snapshot" };
      const numeric = ["nextSurge", "budget", "eliteT", "rangedT", "eventT"];
      for (const k of numeric) if (finite(snapshot[k]) === null) return { ok: false, reason: "invalid_snapshot" };
      if (!Array.isArray(snapshot.phases) || !Array.isArray(snapshot.reliefs) || !Array.isArray(snapshot.lags) || !isObj(snapshot.out)) return { ok: false, reason: "invalid_snapshot" };
      this.Pf = snapshot.Pf === null ? null : num(snapshot.Pf, null);
      this.On = num(snapshot.On, 1); this.Kn = num(snapshot.Kn, 1); this.S = num(snapshot.S, 0);
      this.phases = copy(snapshot.phases);
      this.reliefs = copy(snapshot.reliefs); this.lags = copy(snapshot.lags);
      this.surge = snapshot.surge ? copy(snapshot.surge) : null;
      this.nextSurge = num(snapshot.nextSurge, 0); this.budget = num(snapshot.budget, 0);
      this.eliteT = num(snapshot.eliteT, 0); this.rangedT = num(snapshot.rangedT, 30); this.eventT = num(snapshot.eventT, 0);
      this.out = copy(snapshot.out);
      return { ok: true };
    }
  }

  function createDirector(options) { return new Director(options || {}); }
  return { VERSION, DEFAULT_CONFIG, Director, createDirector };
});