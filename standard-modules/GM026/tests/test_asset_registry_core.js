const assert = require("assert");
const gm = require("../standard/web/gm026_asset_registry_core.js");
let passed = 0;
function t(name, fn) { try { fn(); passed += 1; } catch (e) { console.error("FAIL", name, e.message); process.exitCode = 1; } }
t("register/get", () => { const c = new gm.AssetRegistry(); assert.equal(c.registerAsset("hero", { path: "a.png" }).ok, true); assert.equal(c.getAsset("hero").path, "a.png"); });
t("invalid", () => { const c = new gm.AssetRegistry(); assert.equal(c.registerAsset("", {}).ok, false); assert.equal(c.registerAsset("x", null).ok, false); });
t("manifest list", () => { const c = new gm.AssetRegistry({ a: { path: "a.png" } }); assert.equal(c.loadManifest([{ key: "b", path: "b.png" }]).loaded, 1); assert.equal(c.listAssets().length, 2); });
t("filter kind", () => { const c = new gm.AssetRegistry({ a: { path: "a.png", kind: "image" }, b: { path: "b.ogg", kind: "audio" } }); assert.deepEqual(c.listAssets("audio").map((x) => x.key), ["b"]); });
t("placeholder", () => { const c = new gm.AssetRegistry(); const r = c.resolve("nope"); assert.equal(r.source, "placeholder"); assert.equal(r.placeholder.label, "nope"); });
t("loaded unique", () => { const c = new gm.AssetRegistry({ a: { path: "a.png" } }); c.resolve("a"); c.resolve("a"); assert.deepEqual(c.loaded, ["a"]); });
t("missing unique", () => { const c = new gm.AssetRegistry(); c.resolve("x"); c.resolve("x"); assert.deepEqual(c.missing, ["x"]); });
t("get missing", () => { const c = new gm.AssetRegistry(); assert.equal(c.getAsset("none"), null); assert.equal(c.hasAsset("none"), false); });
if (!process.exitCode) console.log("GM026 JS tests passed: " + passed + "/" + passed);
