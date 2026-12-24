/* GM026 美术资源登记与加载（asset.registry）标准 JS 核心：浏览器 / Node 通用。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GM026 = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = "1.0.0";
  class AssetRegistry {
    constructor(manifest) {
      this.assets = {}; this.loaded = []; this.missing = [];
      if (manifest) this.loadManifest(manifest);
    }
    registerAsset(key, spec) {
      if (typeof key !== "string" || !key.trim() || !spec || typeof spec !== "object") return { ok: false, reason: "invalid_asset" };
      const item = { key: key.trim(), path: String(spec.path || ""), kind: String(spec.kind || "image"), width: Number(spec.width) || 0, height: Number(spec.height) || 0, meta: Object.assign({}, spec.meta || {}) };
      this.assets[item.key] = item;
      return { ok: true, asset: Object.assign({}, item) };
    }
    loadManifest(items) {
      let pairs = [];
      if (Array.isArray(items)) pairs = items.filter((it) => it && typeof it === "object" && it.key).map((it) => [it.key, it]);
      else if (items && typeof items === "object") pairs = Object.keys(items).map((k) => [k, items[k]]);
      let loaded = 0;
      for (const [k, v] of pairs) if (this.registerAsset(k, v).ok) loaded += 1;
      return { ok: true, loaded, count: Object.keys(this.assets).length };
    }
    getAsset(key) { return this.assets[key] ? Object.assign({}, this.assets[key]) : null; }
    hasAsset(key) { return Object.prototype.hasOwnProperty.call(this.assets, key); }
    listAssets(kind) {
      return Object.keys(this.assets).sort().filter((k) => kind == null || this.assets[k].kind === kind).map((k) => Object.assign({}, this.assets[k]));
    }
    resolve(key) {
      const item = this.assets[key];
      if (!item) {
        if (!this.missing.includes(key)) this.missing.push(key);
        return { ok: true, key, source: "placeholder", asset: null, placeholder: { kind: "image", width: 64, height: 64, color: "#334155", label: key } };
      }
      if (!this.loaded.includes(key)) this.loaded.push(key);
      return { ok: true, key, source: "asset", asset: Object.assign({}, item), placeholder: null };
    }
    viewState() {
      const kinds = {};
      for (const k of Object.keys(this.assets)) kinds[this.assets[k].kind] = (kinds[this.assets[k].kind] || 0) + 1;
      return { assets: Object.keys(this.assets).length, kinds, loaded: this.loaded.slice(), missing: this.missing.slice() };
    }
  }
  return { VERSION, AssetRegistry };
});
