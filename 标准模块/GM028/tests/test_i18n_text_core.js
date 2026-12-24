const assert = require("assert");
const gm = require("../standard/web/gm028_i18n_text_core.js");
let passed = 0;
function t(name, fn) { try { fn(); passed += 1; } catch (e) { console.error("FAIL", name, e.message); process.exitCode = 1; } }
function memStore() { const m = {}; return { getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; }, setItem(k, v) { m[k] = String(v); }, dump() { return Object.assign({}, m); } }; }
function fakeElement(attrs, text) {
  return {
    attrs: Object.assign({}, attrs || {}), textContent: text || "",
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); }
  };
}
function fakeRoot(nodes) {
  return { querySelectorAll(sel) { return nodes[sel] || []; } };
}

t("version exported", () => { assert.equal(typeof gm.VERSION, "string"); assert.ok(gm.VERSION >= "1.1.0"); });
t("register get", () => { const c = new gm.TextTable(); assert.equal(c.registerText("start", { "zh-CN": "开始", en: "Start" }).ok, true); assert.equal(c.getText("start"), "开始"); });
t("switch", () => { const c = new gm.TextTable(); c.registerText("start", { "zh-CN": "开始", en: "Start" }); c.setLanguage("en"); assert.equal(c.getText("start"), "Start"); });
t("unknown lang", () => { const c = new gm.TextTable(); assert.equal(c.setLanguage("ja").ok, false); assert.equal(c.language, "zh-CN"); });
t("same language no event", () => { const c = new gm.TextTable(); let n = 0; c.onChange(() => { n += 1; }); const r = c.setLanguage("zh-CN"); assert.equal(r.ok, true); assert.equal(r.changed, false); assert.equal(n, 0); });
t("missing key", () => { const c = new gm.TextTable(); assert.equal(c.getText("nope"), "nope"); assert.equal(c.viewState().misses, 1); });
t("fallback default", () => { const c = new gm.TextTable(); c.registerText("k", { "zh-CN": "中文" }); assert.equal(c.getText("k", "en"), "中文"); });
t("vars", () => { const c = new gm.TextTable(); c.registerText("score", { "zh-CN": "得分：{score}", en: "Score: {score}" }); assert.equal(c.getText("score", "en", { score: 9 }), "Score: 9"); assert.equal(c.t("score", { score: 9 }, "zh-CN"), "得分：9"); });
t("merge", () => { const c = new gm.TextTable(); c.registerText("k", { "zh-CN": "甲" }); c.registerText("k", { en: "A" }); assert.equal(c.getText("k", "en"), "A"); assert.equal(c.getText("k", "zh-CN"), "甲"); });
t("invalid", () => { const c = new gm.TextTable(); assert.equal(c.registerText("", { "zh-CN": "x" }).ok, false); assert.equal(c.registerText("k", "x").ok, false); assert.equal(c.registerBatch([]).ok, false); });
t("registerBatch + hasKey + unregister", () => {
  const c = new gm.TextTable(); const r = c.registerBatch({ a: { "zh-CN": "甲", en: "A" }, b: { "zh-CN": "乙", en: "B" }, bad: "x" });
  assert.equal(r.ok, true); assert.equal(r.count, 2); assert.equal(r.skipped, 1); assert.equal(c.hasKey("a"), true); assert.equal(c.unregisterText("a").ok, true); assert.equal(c.hasKey("a"), false); assert.equal(c.unregisterText("a").ok, false);
});
t("listener + unsubscribe", () => {
  const c = new gm.TextTable(); c.registerText("start", { "zh-CN": "开始", en: "Start" }); const events = []; const off = c.onChange(ev => events.push(ev));
  c.setLanguage("en"); c.setLanguage("zh-CN"); off(); c.setLanguage("en");
  assert.equal(events.length, 2); assert.equal(events[0].language, "en"); assert.equal(events[0].previous, "zh-CN"); assert.equal(events[1].language, "zh-CN");
});
t("toggle language", () => { const c = new gm.TextTable(); assert.equal(c.toggleLanguage().language, "en"); assert.equal(c.toggleLanguage().language, "zh-CN"); });
t("persist + restore via constructor", () => {
  const store = memStore(); const c = new gm.TextTable(null, null, { storage: store, storageKey: "lang" }); c.setLanguage("en");
  assert.equal(store.getItem("lang"), "en"); const c2 = new gm.TextTable(null, null, { storage: store, storageKey: "lang" }); assert.equal(c2.language, "en");
  const c3 = new gm.TextTable(); assert.equal(c3.restoreLanguage(store, "lang").ok, true); assert.equal(c3.language, "en");
  assert.equal(c3.restoreLanguage(store, "nope").ok, false); assert.equal(c3.restoreLanguage({ getItem() { return "ja"; } }, "lang").ok, false);
});
t("storage errors do not throw", () => {
  const bad = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } };
  const c = new gm.TextTable(null, null, { storage: bad, storageKey: "lang" }); assert.equal(c.language, "zh-CN"); assert.equal(c.persistLanguage(bad, "lang").ok, false);
});
t("exportTexts deep copy + listTexts", () => {
  const c = new gm.TextTable(); c.registerText("a", { "zh-CN": "甲", en: "A" }); const ex = c.exportTexts(); ex.a.en = "X";
  assert.equal(c.getText("a", "en"), "A"); assert.equal(c.listTexts("en").a, "A"); assert.equal(c.listLanguageOptions()[0].code, "zh-CN");
});
t("applyDom text/attr/placeholder", () => {
  const c = new gm.TextTable(); c.registerText("title", { "zh-CN": "标题", en: "Title" }); c.registerText("ph", { "zh-CN": "提示", en: "Hint" }); c.registerText("btn", { "zh-CN": "按钮", en: "Button" });
  const n1 = fakeElement({ "data-i18n": "title" }), n2 = fakeElement({ "data-i18n-attr": "title:title;aria-label:btn" }), n3 = fakeElement({ "data-i18n-placeholder": "ph" });
  const root = fakeRoot({ "[data-i18n]": [n1], "[data-i18n-attr]": [n2], "[data-i18n-placeholder]": [n3] });
  const r = c.applyDom(root); assert.equal(r.ok, true); assert.equal(r.updated, 4); assert.equal(n1.textContent, "标题"); assert.equal(n2.attrs.title, "标题"); assert.equal(n3.attrs.placeholder, "提示");
  c.setLanguage("en"); c.applyDom(root); assert.equal(n1.textContent, "Title"); assert.equal(n2.attrs["aria-label"], "Button"); assert.equal(n3.attrs.placeholder, "Hint");
});
t("bindDom auto refresh + unbind", () => {
  const c = new gm.TextTable(); c.registerText("title", { "zh-CN": "标题", en: "Title" });
  const n1 = fakeElement({ "data-i18n": "title" }); const root = fakeRoot({ "[data-i18n]": [n1] });
  const h = c.bindDom(root); c.setLanguage("en"); assert.equal(n1.textContent, "Title"); assert.equal(c.viewState().listeners, 1); h.unbind(); c.setLanguage("zh-CN"); assert.equal(n1.textContent, "Title"); assert.equal(c.viewState().listeners, 0);
});
t("no dom returns graceful result", () => { const c = new gm.TextTable(); assert.equal(c.applyDom(null).ok, false); assert.equal(c.mountSwitcher(null), null); });
if (!process.exitCode) console.log("GM028 JS tests passed: " + passed + "/" + passed);