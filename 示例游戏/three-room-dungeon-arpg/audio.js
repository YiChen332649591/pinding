// 完全复制自《暗潮地牢》src/core/audio.js：WebAudio 实时合成音效，不带任何音频文件。用户首次操作后才创建 AudioContext。
// 经典脚本版（UMD）：浏览器挂到 window.Sfx，Node 可直接 require（测试用）。音效定义与暗潮保持逐字一致。
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Sfx = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const DEFS = {
    shoot: { type: 'square', f: 880, f2: 440, d: 0.05, v: 0.035, gap: 0.07 },
    zap: { type: 'sawtooth', f: 1400, f2: 200, d: 0.12, v: 0.05, gap: 0.08, noise: 0.3 },
    pop: { type: 'triangle', f: 300, f2: 80, d: 0.12, v: 0.08, gap: 0.06, noise: 0.5 },
    boom: { type: 'sawtooth', f: 160, f2: 30, d: 0.45, v: 0.16, gap: 0.08, noise: 1 },
    hit: { type: 'square', f: 220, f2: 110, d: 0.04, v: 0.03, gap: 0.05 },
    hurt: { type: 'sawtooth', f: 200, f2: 60, d: 0.18, v: 0.12, gap: 0.15, noise: 0.4 },
    gem: { type: 'sine', f: 1200, f2: 1700, d: 0.06, v: 0.04, gap: 0.035 },
    coin: { type: 'square', f: 1300, f2: 2000, d: 0.08, v: 0.04, gap: 0.05 },
    heal: { type: 'sine', f: 500, f2: 1000, d: 0.3, v: 0.08, gap: 0.2 },
    magnet: { type: 'sine', f: 300, f2: 1200, d: 0.35, v: 0.07, gap: 0.2 },
    powerup: { type: 'square', f: 400, f2: 1200, d: 0.3, v: 0.06, gap: 0.2 },
    freeze: { type: 'triangle', f: 1800, f2: 600, d: 0.4, v: 0.07, gap: 0.2, noise: 0.3 },
    shield: { type: 'sine', f: 600, f2: 900, d: 0.4, v: 0.08, gap: 0.2 },
    blink: { type: 'sine', f: 1500, f2: 300, d: 0.15, v: 0.07, gap: 0.1 },
    boss: { type: 'sawtooth', f: 90, f2: 55, d: 0.7, v: 0.14, gap: 0.5 },
    click: { type: 'square', f: 700, f2: 700, d: 0.03, v: 0.04, gap: 0.03 },
    ding: { type: 'sine', f: 880, f2: 1760, d: 0.25, v: 0.07, gap: 0.15 },
    swish: { type: 'triangle', f: 260, f2: 120, d: 0.12, v: 0.025, gap: 0.35, noise: 0.8 },
    flame: { type: 'sawtooth', f: 120, f2: 70, d: 0.14, v: 0.025, gap: 0.12, noise: 1.4 },
    proc: { type: 'triangle', f: 900, f2: 220, d: 0.22, v: 0.07, gap: 0.08, noise: 0.3 },
  };

  const ARPS = {
    levelup: [523, 659, 784, 1047],
    chest: [392, 523, 659, 784, 1047, 1319],
    lucky: [659, 784, 988, 1319, 1568],
    win: [523, 659, 784, 1047, 784, 1047, 1319],
    lose: [392, 330, 262, 196],
    comeback: [262, 330, 392, 523, 659, 784, 1047, 1319],
    affix: [784, 1175],
  };

  class Sfx {
    constructor() {
      this.ctx = null;
      this.on = true;
      this.last = {};
      this.noiseBuf = null;
      this.master = null;
    }

    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        return;
      }
      const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return;
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.8;
        this.master.connect(this.ctx.destination);
        const n = this.ctx.sampleRate * 0.5;
        this.noiseBuf = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) {
        this.ctx = null;
      }
    }

    suspend() {
      if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
    }

    resume() {
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    }

    play(name) {
      if (!this.on || !this.ctx || this.ctx.state !== 'running') return;
      if (ARPS[name]) return this.arp(ARPS[name]);
      const d = DEFS[name];
      if (!d) return;
      const now = this.ctx.currentTime;
      if (this.last[name] && now - this.last[name] < d.gap) return;
      this.last[name] = now;
      const c = this.ctx;
      const g = c.createGain();
      g.gain.setValueAtTime(d.v, now);
      g.gain.exponentialRampToValueAtTime(0.0005, now + d.d);
      g.connect(this.master);
      const o = c.createOscillator();
      o.type = d.type;
      o.frequency.setValueAtTime(d.f, now);
      o.frequency.exponentialRampToValueAtTime(Math.max(20, d.f2), now + d.d);
      o.connect(g);
      o.start(now);
      o.stop(now + d.d + 0.02);
      if (d.noise) {
        const s = c.createBufferSource();
        s.buffer = this.noiseBuf;
        const ng = c.createGain();
        ng.gain.setValueAtTime(d.v * d.noise, now);
        ng.gain.exponentialRampToValueAtTime(0.0005, now + d.d);
        s.connect(ng);
        ng.connect(this.master);
        s.start(now);
        s.stop(now + d.d + 0.02);
      }
    }

    arp(notes) {
      const c = this.ctx;
      const now = c.currentTime;
      notes.forEach((f, i) => {
        const t = now + i * 0.07;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0005, t);
        g.gain.exponentialRampToValueAtTime(0.07, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0005, t + 0.25);
        g.connect(this.master);
        const o = c.createOscillator();
        o.type = 'triangle';
        o.frequency.value = f;
        o.connect(g);
        o.start(t);
        o.stop(t + 0.27);
      });
    }
  }
  Sfx.DEFS = DEFS;
  Sfx.ARPS = ARPS;
  return Sfx;
});