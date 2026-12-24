/* GM027 音效合成与播放（audio.synth）标准 JS 核心：浏览器 / Node 通用。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GM027 = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = "1.0.0", SAMPLE_RATE = 44100;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  class SoundSystem {
    constructor() { this.sounds = {}; this.volume = 1; this.muted = false; this.playing = []; this.plays = 0; this.events = []; }
    _event(type, data) { const ev = Object.assign({ type }, data || {}); this.events.push(ev); return ev; }
    registerSound(key, spec) {
      if (typeof key !== "string" || !key.trim() || !spec || typeof spec !== "object") return { ok: false, reason: "invalid_sound" };
      const kind = String(spec.kind || "synth");
      if (kind !== "synth" && kind !== "file") return { ok: false, reason: "invalid_kind" };
      let item;
      if (kind === "synth") {
        const freq = Number(spec.freq) || 0, dur = Number(spec.duration) || 0;
        if (freq <= 0 || dur <= 0) return { ok: false, reason: "invalid_synth_params" };
        item = { key: key.trim(), kind: "synth", wave: String(spec.wave || "sine"), freq, duration: dur, volume: clamp(spec.volume == null ? 1 : Number(spec.volume), 0, 1) };
      } else {
        const path = String(spec.path || "");
        if (!path) return { ok: false, reason: "missing_path" };
        item = { key: key.trim(), kind: "file", path, volume: clamp(spec.volume == null ? 1 : Number(spec.volume), 0, 1) };
      }
      this.sounds[item.key] = item;
      return { ok: true, sound: Object.assign({}, item) };
    }
    playSound(key) {
      const item = this.sounds[key];
      if (!item) { this._event("sound_missing", { key }); return { ok: false, reason: "missing", key, silent: true }; }
      this.plays += 1; this._event("sound_played", { key });
      if (this.muted || this.volume <= 0) return { ok: true, key, muted: this.muted, silent: true, volume: 0 };
      const gain = Math.round(this.volume * item.volume * 10000) / 10000;
      let out;
      if (item.kind === "synth") out = { ok: true, key, kind: "synth", wave: item.wave, freq: item.freq, samples: Math.round(item.duration * SAMPLE_RATE), gain, silent: false };
      else out = { ok: true, key, kind: "file", path: item.path, gain, silent: false };
      if (!this.playing.includes(key)) this.playing.push(key);
      return out;
    }
    stopSound(key) {
      const i = this.playing.indexOf(key);
      if (i < 0) return { ok: false, reason: "not_playing", key };
      this.playing.splice(i, 1); this._event("sound_stopped", { key });
      return { ok: true, key, playing: this.playing.slice() };
    }
    setVolume(v) { this.volume = clamp(Number(v) || 0, 0, 1); return { ok: true, volume: Math.round(this.volume * 10000) / 10000 }; }
    setMuted(muted) { this.muted = !!muted; return { ok: true, muted: this.muted }; }
    listSounds() { return Object.keys(this.sounds).sort().map((k) => Object.assign({}, this.sounds[k])); }
    viewState() { return { sounds: Object.keys(this.sounds).length, volume: Math.round(this.volume * 10000) / 10000, muted: this.muted, playing: this.playing.slice(), plays: this.plays }; }
  }
  return { VERSION, SoundSystem, SAMPLE_RATE };
});
