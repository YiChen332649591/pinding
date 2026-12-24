"use strict";
const assert = require("assert");
const G = require("../standard/web/gm057_settings_panel_core.js");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log("ok " + passed + " - " + name);
}

test("常量与模块身份", () => {
  assert.strictEqual(G.MODULE_CODE, "GM057");
  assert.strictEqual(G.MODULE_ID, "generic:settings-panel");
  assert.strictEqual(G.SCHEMA, "gameplug.settings_panel/1.0");
  assert.strictEqual(G.VERSION, "1.0.0");
});

test("默认四项与暗潮地牢设置面板逐项一致", () => {
  const items = G.defaultItems();
  assert.deepStrictEqual(items.map(i => i.key), ["sound", "numbers", "fx", "autoCast"]);
  assert.deepStrictEqual(items.map(i => i.label), ["音效", "伤害数字", "华丽特效", "自动释放主动道具"]);
  assert.strictEqual(items[0].desc, "");
  assert.strictEqual(items[1].desc, "");
  assert.strictEqual(items[2].desc, "关闭可提升低端机流畅度");
  assert.strictEqual(items[3].desc, "敌人密集或血量低时自动使用");
  assert.strictEqual(items[2].kind, "enum");
  assert.strictEqual(items[2].default, "high");
});

test("默认值：音效开/伤害数字开/华丽特效 high/自动道具关", () => {
  assert.deepStrictEqual(G.defaults(), { sound: true, numbers: true, fx: "high", autoCast: false });
  assert.deepStrictEqual(G.normalize(null), { sound: true, numbers: true, fx: "high", autoCast: false });
});

test("normalize 非法值回落默认、保留合法值", () => {
  assert.deepStrictEqual(G.normalize({ sound: false, numbers: 0, fx: "low", autoCast: 1 }),
    { sound: false, numbers: false, fx: "low", autoCast: true });
  assert.deepStrictEqual(G.normalize({ fx: "wat", sound: null }),
    { sound: true, numbers: true, fx: "high", autoCast: false });
  assert.deepStrictEqual(G.normalize({ fx: true }), { sound: true, numbers: true, fx: "high", autoCast: false });
  assert.deepStrictEqual(G.normalize({ fx: false }), { sound: true, numbers: true, fx: "low", autoCast: false });
});

test("isOn：fx low 为关，其余真值", () => {
  const st = G.normalize({ sound: false, fx: "low" });
  assert.strictEqual(G.isOn(st, "sound"), false);
  assert.strictEqual(G.isOn(st, "fx"), false);
  assert.strictEqual(G.isOn(st, "numbers"), true);
  assert.strictEqual(G.isOn({ fx: "high" }, "fx"), true);
  assert.strictEqual(G.isOn(st, "nope"), false);
});

test("toggle 纯函数且不改原对象", () => {
  const a = G.normalize(null);
  const b = G.toggle(a, "sound");
  assert.strictEqual(a.sound, true);
  assert.strictEqual(b.sound, false);
  assert.strictEqual(b.numbers, true);
  const c = G.toggle(b, "fx");
  assert.strictEqual(c.fx, "low");
  assert.strictEqual(G.toggle(c, "fx").fx, "high");
  assert.deepStrictEqual(G.toggle(a, "unknown"), a);
});

test("setValue：bool 强转 / enum 支持布尔与枚举值", () => {
  const st = G.normalize(null);
  assert.strictEqual(G.setValue(st, "autoCast", 1).autoCast, true);
  assert.strictEqual(G.setValue(st, "fx", false).fx, "low");
  assert.strictEqual(G.setValue(st, "fx", true).fx, "high");
  assert.strictEqual(G.setValue(st, "fx", "low").fx, "low");
  assert.strictEqual(G.setValue(st, "fx", "bad").fx, "high");
});

test("buildViewModel 输出四项开关视图", () => {
  const vm = G.buildViewModel({ sound: false, fx: "low" });
  assert.strictEqual(vm.schema, "gameplug.settings_panel/1.0");
  assert.strictEqual(vm.title, "设置");
  assert.strictEqual(vm.backLabel, "返回");
  assert.strictEqual(vm.items.length, 4);
  assert.deepStrictEqual(vm.items.map(i => [i.key, i.on]), [["sound", false], ["numbers", true], ["fx", false], ["autoCast", false]]);
  assert.strictEqual(vm.items[0].role, "switch");
  assert.strictEqual(vm.items[2].desc, "关闭可提升低端机流畅度");
});

test("自定义 items 只保留宿主支持项并补默认", () => {
  const items = [{ key: "sound", label: "音效", desc: "", kind: "bool", default: true }];
  assert.deepStrictEqual(G.defaults(items), { sound: true });
  assert.deepStrictEqual(G.normalize({ sound: false, numbers: false }, items), { sound: false });
  assert.deepStrictEqual(G.toggle({ sound: true }, "sound", items), { sound: false });
  const vm = G.buildViewModel({ sound: true }, { items, title: "设置", backLabel: "返回", credit: "" });
  assert.strictEqual(vm.items.length, 1);
  assert.strictEqual(vm.items[0].key, "sound");
  assert.strictEqual(vm.credit, "");
});

test("renderPanelHtml 复刻暗潮地牢设置面板结构", () => {
  const html = G.renderPanelHtml({ sound: true, numbers: true, fx: "low", autoCast: false });
  assert.ok(html.indexOf('class="gm057-h2"') >= 0);
  assert.ok(html.indexOf('>设置</div>') >= 0);
  assert.ok(html.indexOf('data-gm057-key="sound"') >= 0);
  assert.ok(html.indexOf('data-gm057-key="numbers"') >= 0);
  assert.ok(html.indexOf('data-gm057-key="fx"') >= 0);
  assert.ok(html.indexOf('data-gm057-key="autoCast"') >= 0);
  assert.ok(html.indexOf('class="gm057-tog on" type="button" data-gm057-key="sound"') >= 0);
  assert.ok(html.indexOf('class="gm057-tog" type="button" data-gm057-key="fx"') >= 0);
  assert.ok(html.indexOf("关闭可提升低端机流畅度") >= 0);
  assert.ok(html.indexOf("敌人密集或血量低时自动使用") >= 0);
  assert.ok(html.indexOf('class="gm057-btn gm057-back"') >= 0);
  assert.ok(html.indexOf(">返回</button>") >= 0);
  assert.ok(html.indexOf("Kenney Tiny Dungeon") >= 0);
});

test("renderPanelHtml 对文本做 HTML 转义，credit 为空时不渲染", () => {
  const html = G.renderPanelHtml({ sound: true }, {
    title: "<b>设置</b>", backLabel: "返回 & 关闭", credit: "",
    items: [{ key: "sound", label: "音<% effect %>", desc: "\"x\"", kind: "bool", default: true }]
  });
  assert.ok(html.indexOf("&lt;b&gt;设置&lt;/b&gt;") >= 0);
  assert.ok(html.indexOf("返回 &amp; 关闭") >= 0);
  assert.ok(html.indexOf("音&lt;% effect %&gt;") >= 0);
  assert.ok(html.indexOf("&quot;x&quot;") >= 0);
  assert.ok(html.indexOf("gm057-credit") < 0);
});

test("CSS_TEXT 包含暗潮同款金色开关样式与隔离前缀", () => {
  assert.ok(G.CSS_TEXT.indexOf(".gm057-tog.on i") >= 0);
  assert.ok(G.CSS_TEXT.indexOf("linear-gradient(180deg,#e2b25c,#9a6a26)") >= 0);
  assert.ok(G.CSS_TEXT.indexOf(".gm057-overlay[hidden]") >= 0);
  assert.ok(G.CSS_TEXT.indexOf(".gm057-overlay{") >= 0);
  assert.ok(G.CSS_TEXT.indexOf("z-index:9999") >= 0);
  assert.ok(G.CSS_TEXT.indexOf(".tog{") < 0);
});

test("createMemoryStorage 实现 Web Storage 接口", () => {
  const s = G.createMemoryStorage();
  assert.strictEqual(s.getItem("a"), null);
  s.setItem("a", 1);
  assert.strictEqual(s.getItem("a"), "1");
  s.removeItem("a");
  assert.strictEqual(s.getItem("a"), null);
});

test("createStore：首次加载默认值并写入存储", () => {
  const mem = G.createMemoryStorage();
  const store = G.createStore({ storage: mem, storageKey: "test_key" });
  assert.deepStrictEqual(store.get(), { sound: true, numbers: true, fx: "high", autoCast: false });
  const saved = JSON.parse(mem.getItem("test_key"));
  assert.deepStrictEqual(saved, store.get());
  assert.strictEqual(store.storageKey(), "test_key");
});

test("createStore：toggle 持久化，重建实例后状态保持", () => {
  const mem = G.createMemoryStorage();
  const a = G.createStore({ storage: mem, storageKey: "persist_key" });
  const r1 = a.toggle("sound");
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.value, false);
  assert.strictEqual(r1.on, false);
  const r2 = a.toggle("fx");
  assert.strictEqual(r2.value, "low");
  assert.strictEqual(r2.on, false);
  const b = G.createStore({ storage: mem, storageKey: "persist_key" });
  assert.deepStrictEqual(b.get(), { sound: false, numbers: true, fx: "low", autoCast: false });
  assert.strictEqual(b.toggle("sound").value, true);
  assert.strictEqual(G.createStore({ storage: mem, storageKey: "persist_key" }).get().sound, true);
});

test("createStore：未知 key 与非法枚举值零副作用", () => {
  const mem = G.createMemoryStorage();
  const store = G.createStore({ storage: mem, storageKey: "safe_key" });
  const before = mem.getItem("safe_key");
  const r1 = store.set("nope", 1);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.reason, "unknown_key");
  const r2 = store.set("fx", "ultra");
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.reason, "invalid_value");
  assert.strictEqual(mem.getItem("safe_key"), before);
  assert.deepStrictEqual(store.get(), { sound: true, numbers: true, fx: "high", autoCast: false });
});

test("createStore：set 支持布尔/枚举并返回 on", () => {
  const store = G.createStore({ storage: G.createMemoryStorage() });
  const r = store.set("autoCast", 1);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value, true);
  assert.strictEqual(r.on, true);
  const r2 = store.set("fx", false);
  assert.strictEqual(r2.value, "low");
  assert.strictEqual(r2.on, false);
  const r3 = store.set("fx", true);
  assert.strictEqual(r3.value, "high");
  assert.strictEqual(r3.on, true);
});

test("createStore：reset / replace / reload", () => {
  const mem = G.createMemoryStorage();
  const store = G.createStore({ storage: mem, storageKey: "reset_key" });
  store.toggle("sound");
  store.toggle("numbers");
  store.reset();
  assert.deepStrictEqual(store.get(), { sound: true, numbers: true, fx: "high", autoCast: false });
  store.replace({ sound: false, fx: "low", extra: 1 });
  assert.deepStrictEqual(store.get(), { sound: false, numbers: true, fx: "low", autoCast: false });
  mem.setItem("reset_key", JSON.stringify({ sound: true, numbers: false, fx: "high", autoCast: true }));
  store.reload();
  assert.deepStrictEqual(store.get(), { sound: true, numbers: false, fx: "high", autoCast: true });
});

test("createStore：损坏 JSON 回落默认值，不抛异常", () => {
  const mem = G.createMemoryStorage();
  mem.setItem("bad_key", "{not json");
  const store = G.createStore({ storage: mem, storageKey: "bad_key" });
  assert.deepStrictEqual(store.get(), { sound: true, numbers: true, fx: "high", autoCast: false });
  mem.setItem("arr_key", "[1,2,3]");
  assert.deepStrictEqual(G.createStore({ storage: mem, storageKey: "arr_key" }).get(), G.defaults());
});

test("createStore：subscribe 收到事件并可退订", () => {
  const store = G.createStore({ storage: G.createMemoryStorage() });
  const events = [];
  const off = store.subscribe((evt, st) => events.push([evt.type, evt.key || "", st.sound]));
  store.toggle("sound");
  store.toggle("nope");
  store.reset();
  off();
  store.toggle("sound");
  assert.deepStrictEqual(events.map(e => e[0]), ["setting_changed", "settings_reset"]);
  assert.deepStrictEqual(events[0].slice(1), ["sound", false]);
});

test("createStore：snapshot 可 JSON 序列化且为深拷贝", () => {
  const store = G.createStore({ storage: G.createMemoryStorage(), storageKey: "snap_key" });
  const snap = store.snapshot();
  assert.strictEqual(snap.schema, "gameplug.settings_panel/1.0");
  assert.strictEqual(snap.module, "GM057");
  assert.strictEqual(snap.storageKey, "snap_key");
  assert.strictEqual(snap.items.length, 4);
  snap.settings.sound = false;
  snap.items[0].label = "changed";
  assert.strictEqual(store.get().sound, true);
  assert.strictEqual(store.items()[0].label, "音效");
  assert.doesNotThrow(() => JSON.stringify(snap));
});

test("createStore：自定义仅 sound 项", () => {
  const items = [{ key: "sound", label: "音效", desc: "", kind: "bool", default: true }];
  const mem = G.createMemoryStorage();
  const store = G.createStore({ storage: mem, storageKey: "sound_only", items });
  assert.deepStrictEqual(store.get(), { sound: true });
  assert.strictEqual(store.set("numbers", false).ok, false);
  store.toggle("sound");
  assert.deepStrictEqual(JSON.parse(mem.getItem("sound_only")), { sound: false });
});

test("mount 在无 document 的 Node 环境明确抛错", () => {
  assert.throws(() => G.mount({}), /document/);
});

test("ensureStyles 注入一次并由 id 复用", () => {
  const appended = [];
  const style = { id: "", textContent: "" };
  const fakeDoc = {
    getElementById() { return appended.length ? style : null; },
    createElement() { return style; },
    head: { appendChild(el) { appended.push(el); } }
  };
  assert.strictEqual(G.ensureStyles(fakeDoc), style);
  assert.strictEqual(appended.length, 1);
  assert.strictEqual(style.id, "gm057-settings-style");
  assert.ok(style.textContent.indexOf(".gm057-tog") >= 0);
  assert.strictEqual(G.ensureStyles(fakeDoc), style);
  assert.strictEqual(appended.length, 1);
});

console.log("\nGM057 JS 单测 " + passed + "/" + passed + " 通过");