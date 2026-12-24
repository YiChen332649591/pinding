const assert = require("assert");
const gm = require("../standard/web/gm027_audio_synth_core.js");
let passed = 0;
function t(name, fn) { try { fn(); passed += 1; } catch (e) { console.error("FAIL", name, e.message); process.exitCode = 1; } }
t("synth play", () => { const c = new gm.SoundSystem(); assert.equal(c.registerSound("click", { kind: "synth", wave: "square", freq: 880, duration: 0.1 }).ok, true); const r = c.playSound("click"); assert.equal(r.samples, 4410); assert.equal(r.silent, false); });
t("file", () => { const c = new gm.SoundSystem(); assert.equal(c.registerSound("bgm", { kind: "file", path: "a.ogg" }).ok, true); assert.equal(c.playSound("bgm").kind, "file"); });
t("invalid", () => { const c = new gm.SoundSystem(); assert.equal(c.registerSound("x", { kind: "synth", freq: 0, duration: 1 }).reason, "invalid_synth_params"); assert.equal(c.registerSound("x", { kind: "file" }).reason, "missing_path"); });
t("missing", () => { const c = new gm.SoundSystem(); const r = c.playSound("none"); assert.equal(r.silent, true); assert.equal(c.plays, 0); });
t("volume mute", () => { const c = new gm.SoundSystem(); c.registerSound("s", { kind: "synth", freq: 440, duration: 0.5, volume: 0.5 }); c.setVolume(0.6); assert.equal(c.playSound("s").gain, 0.3); c.setMuted(true); assert.equal(c.playSound("s").silent, true); });
t("stop", () => { const c = new gm.SoundSystem(); c.registerSound("s", { kind: "synth", freq: 440, duration: 0.5 }); c.playSound("s"); assert.equal(c.stopSound("s").ok, true); assert.equal(c.stopSound("s").ok, false); });
t("dedupe playing", () => { const c = new gm.SoundSystem(); c.registerSound("s", { kind: "synth", freq: 440, duration: 0.5 }); c.playSound("s"); c.playSound("s"); assert.deepEqual(c.viewState().playing, ["s"]); assert.equal(c.plays, 2); });
t("clamp", () => { const c = new gm.SoundSystem(); assert.equal(c.setVolume(3).volume, 1); assert.equal(c.setVolume(-1).volume, 0); });
if (!process.exitCode) console.log("GM027 JS tests passed: " + passed + "/" + passed);
