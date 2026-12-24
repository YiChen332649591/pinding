/* GM058 数据表装载与索引（data.table）标准 JS 核心：CSV/JSON/对象 → 规范化行 → 主键/别名索引 → 校验/打包。 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GM058 = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const VERSION = "1.0.0";
  const DEFAULT_CONFIG = { id_field: "id", alias_fields: ["source_id"], max_tables: 128, max_rows_per_table: 100000 };
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const isArr = (v) => Array.isArray(v);
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

  function cell(v) {
    if (v === undefined || v === null) return "";
    if (typeof v === "object") return copy(v);
    if (typeof v !== "string") return v;
    const s = v.trim();
    if (s === "") return "";
    try { return JSON.parse(s); } catch (e) { return s; }
  }

  function shortId(id) {
    const s = String(id === undefined || id === null ? "" : id);
    const i = s.lastIndexOf(":");
    return i < 0 ? s : s.slice(i + 1);
  }

  function parseCsv(text, opts) {
    opts = opts && typeof opts === "object" ? opts : {};
    if (typeof text !== "string") return { ok: false, reason: "invalid_csv_text", columns: [], rows: [] };
    let s = text.replace(/^\ufeff/, "");
    const sep = typeof opts.separator === "string" && opts.separator ? opts.separator : ",";
    const records = [];
    let row = [], field = "", inQuotes = false;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQuotes) {
        if (ch === '"') {
          if (s[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += ch;
      } else if (ch === '"' && field === "") inQuotes = true;
      else if (ch === sep) { row.push(field); field = ""; }
      else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && s[i + 1] === "\n") i++;
        row.push(field); field = "";
        if (row.length > 1 || (row[0] !== "")) records.push(row);
        row = [];
      } else field += ch;
    }
    if (inQuotes) return { ok: false, reason: "unterminated_quote", columns: [], rows: [] };
    if (field !== "" || row.length) { row.push(field); if (row.length > 1 || row[0] !== "") records.push(row); }
    if (!records.length) return { ok: true, columns: [], rows: [] };
    const columns = records[0].map((x) => String(x).trim());
    if (!columns.length || columns.some((x) => !x)) return { ok: false, reason: "invalid_header", columns: [], rows: [] };
    if (new Set(columns).size !== columns.length) return { ok: false, reason: "duplicate_columns", columns: [], rows: [] };
    const rows = [];
    for (let r = 1; r < records.length; r++) {
      const rec = records[r];
      if (rec.length === 1 && rec[0] === "") continue;
      const o = {};
      for (let c = 0; c < columns.length; c++) o[columns[c]] = c < rec.length ? rec[c] : "";
      rows.push(o);
    }
    return { ok: true, columns, rows };
  }

  function normalizeRow(raw, columns) {
    const o = {};
    if (isArr(raw)) {
      const cols = isArr(columns) ? columns : [];
      for (let i = 0; i < cols.length; i++) o[cols[i]] = cell(raw[i]);
      return o;
    }
    if (!isObj(raw)) return null;
    for (const k of Object.keys(raw)) if (has(raw, k)) o[k] = cell(raw[k]);
    return o;
  }

  function normalizeSource(source, opts) {
    opts = opts && typeof opts === "object" ? opts : {};
    let rawRows = null, columns = opts.columns || null;
    if (typeof source === "string") {
      const trimmed = source.replace(/^\ufeff/, "").trim();
      if (!trimmed) return { ok: true, rows: [], columns: [] };
      if (trimmed[0] === "[" || trimmed[0] === "{") {
        try {
          const parsed = JSON.parse(trimmed);
          if (isArr(parsed)) rawRows = parsed;
          else if (isObj(parsed) && isArr(parsed.rows)) { rawRows = parsed.rows; columns = parsed.columns || columns; }
          else return { ok: false, reason: "invalid_json_table" };
        } catch (e) { /* fall through to CSV */ }
      }
      if (rawRows === null) {
        const csv = parseCsv(source, opts);
        if (!csv.ok) return { ok: false, reason: csv.reason };
        rawRows = csv.rows; columns = csv.columns;
      }
    } else if (isArr(source)) {
      rawRows = source;
    } else if (isObj(source) && isArr(source.rows)) {
      rawRows = source.rows; columns = source.columns || columns;
    } else {
      return { ok: false, reason: "invalid_table_source" };
    }
    if (!isArr(rawRows)) return { ok: false, reason: "invalid_table_rows" };
    const rows = [];
    for (let i = 0; i < rawRows.length; i++) {
      const row = normalizeRow(rawRows[i], columns);
      if (!row) return { ok: false, reason: "invalid_row", row_index: i };
      rows.push(row);
    }
    const cols = columns || Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    return { ok: true, rows, columns: cols };
  }

  class DataTableRegistry {
    constructor(options) {
      options = options && typeof options === "object" ? options : {};
      this.config = Object.assign({}, DEFAULT_CONFIG);
      if (isObj(options.config)) Object.assign(this.config, options.config);
      this.idField = String(options.idField || this.config.id_field || "id");
      this.aliasFields = isArr(options.aliasFields) ? options.aliasFields.slice() : this.config.alias_fields.slice();
      this.tables = {};
      this.maps = {};
      this.secondary = {};
      this.errors = [];
      this.events = [];
      if (options.tables) this.loadAll(options.tables);
    }
    _emit(type, payload) {
      const ev = Object.assign({ seq: this.events.length + 1, type }, payload || {});
      this.events.push(ev); return ev;
    }
    drainEvents() { const out = copy(this.events); this.events = []; return out; }
    registerTable(name, source, opts) {
      opts = opts && typeof opts === "object" ? opts : {};
      if (typeof name !== "string" || !name.trim()) return { ok: false, reason: "invalid_table_name" };
      name = name.trim();
      if (opts.replace !== true && has(this.tables, name) && options_no_replace(this.config)) return { ok: false, reason: "duplicate_table" };
      if (!opts.replace && Object.keys(this.tables).length >= this.config.max_tables && !has(this.tables, name)) return { ok: false, reason: "too_many_tables" };
      const norm = normalizeSource(source, opts);
      if (!norm.ok) return norm;
      if (norm.rows.length > this.config.max_rows_per_table) return { ok: false, reason: "too_many_rows" };
      const idField = String(opts.idField || this.idField);
      const aliasFields = isArr(opts.aliasFields) ? opts.aliasFields : this.aliasFields;
      const map = {}, errors = [];
      for (let i = 0; i < norm.rows.length; i++) {
        const row = norm.rows[i];
        const rawId = row[idField];
        if (rawId === undefined || rawId === null || rawId === "") {
          errors.push({ table: name, row: i, reason: "missing_id" });
          continue;
        }
        const key = shortId(rawId);
        if (has(map, key)) {
          errors.push({ table: name, row: i, reason: "duplicate_id", id: key });
          continue;
        }
        map[key] = row;
        for (const af of aliasFields) {
          const av = row[af];
          if (av !== undefined && av !== null && av !== "") {
            const ak = shortId(av);
            if (!has(map, ak)) map[ak] = row;
          }
        }
      }
      if (errors.length) return { ok: false, reason: "row_validation_failed", errors };
      const list = [];
      const seen = {};
      for (const k of Object.keys(map)) {
        const row = map[k];
        const rid = String(row[idField]);
        if (has(seen, rid)) continue;
        seen[rid] = 1; list.push(row);
      }
      const replaced = has(this.tables, name);
      this.tables[name] = norm.rows;
      this.maps[name] = map;
      this._lists = this._lists || {};
      this._lists[name] = list;
      this.secondary[name] = {};
      this._emit("table_registered", { table: name, rows: list.length, columns: norm.columns.length, replaced });
      return { ok: true, name, rows: list.length, columns: norm.columns, count: list.length };
    }
    loadAll(tables) {
      if (!isObj(tables)) return { ok: false, reason: "invalid_tables", tables: [], errors: [{ reason: "invalid_tables" }] };
      const errors = [], loaded = [];
      for (const name of Object.keys(tables)) {
        const r = this.registerTable(name, tables[name], { replace: true });
        if (r.ok) loaded.push(name); else errors.push({ table: name, reason: r.reason, errors: r.errors || [] });
      }
      if (errors.length) this.errors = errors;
      return { ok: errors.length === 0, tables: loaded, count: loaded.length, errors };
    }
    hasTable(name) { return has(this.tables, name); }
    names() { return Object.keys(this.tables); }
    count(name) { return has(this._lists || {}, name) ? this._lists[name].length : 0; }
    row(name, key) {
      if (!has(this.maps, name) || key === undefined || key === null) return null;
      const raw = String(key);
      if (has(this.maps[name], raw)) return this.maps[name][raw];
      const k = shortId(raw);
      return has(this.maps[name], k) ? this.maps[name][k] : null;
    }
    get(name, key) { const r = this.row(name, key); return r ? copy(r) : null; }
    list(name) { return has(this._lists || {}, name) ? this._lists[name].slice() : []; }
    filter(name, predicate) {
      if (typeof predicate !== "function") return [];
      return this.list(name).filter(predicate);
    }
    buildSecondaryIndex(name, field, opts) {
      opts = opts && typeof opts === "object" ? opts : {};
      if (!has(this.tables, name)) return { ok: false, reason: "unknown_table" };
      if (typeof field !== "string" || !field) return { ok: false, reason: "invalid_field" };
      const multi = opts.multi !== false;
      const map = {};
      for (const row of this.list(name)) {
        const v = row[field];
        if (v === undefined || v === null || v === "") continue;
        const k = String(v);
        if (multi) { if (!has(map, k)) map[k] = []; map[k].push(row); }
        else if (!has(map, k)) map[k] = row;
      }
      this.secondary[name][field] = { map, multi };
      return { ok: true, table: name, field, keys: Object.keys(map).length, multi };
    }
    byField(name, field, value) {
      if (!has(this.secondary, name) || !has(this.secondary[name], field)) this.buildSecondaryIndex(name, field);
      const idx = this.secondary[name] && this.secondary[name][field];
      if (!idx) return [];
      const k = String(value);
      if (!has(idx.map, k)) return [];
      return idx.multi ? idx.map[k].slice() : [idx.map[k]];
    }
    validate(rules) {
      rules = rules && typeof rules === "object" ? rules : {};
      const errors = [];
      for (const t of (rules.requiredTables || [])) if (!has(this.tables, t)) errors.push({ reason: "missing_table", table: t });
      const fields = rules.requiredFields || {};
      for (const t of Object.keys(fields)) {
        if (!has(this.tables, t)) continue;
        for (const row of this.list(t)) {
          for (const f of fields[t]) if (row[f] === undefined || row[f] === null || row[f] === "") errors.push({ reason: "missing_field", table: t, field: f, id: row[this.idField] });
        }
      }
      return { ok: errors.length === 0, errors };
    }
    compatIndex() {
      const idx = {};
      for (const name of this.names()) {
        idx[name] = this.maps[name];
        const list = this.list(name);
        idx["_" + name + "_list"] = (function (rows) { return function () { return rows; }; })(list);
      }
      if (!idx.weapons) idx.weapons = {};
      if (!idx.affixes) idx.affixes = {};
      return idx;
    }
    toObject() {
      const out = {};
      for (const name of this.names()) out[name] = this.list(name);
      return out;
    }
    snapshot() {
      const out = { schema: "gameplug.data_table_snapshot/1.0", tables: {} };
      for (const name of this.names()) out.tables[name] = copy(this.tables[name]);
      return out;
    }
    restore(snapshot) {
      if (!isObj(snapshot) || snapshot.schema !== "gameplug.data_table_snapshot/1.0" || !isObj(snapshot.tables)) return { ok: false, reason: "invalid_snapshot" };
      this.tables = {}; this.maps = {}; this._lists = {}; this.secondary = {}; this.errors = [];
      const res = this.loadAll(snapshot.tables);
      return { ok: res.ok, tables: res.tables };
    }
    packJs(globalName, header) {
      const gname = typeof globalName === "string" && /^[A-Za-z_$][\w$]*$/.test(globalName) ? globalName : "GAME_TABLES";
      let h = typeof header === "string" && header ? header : "/* 由 data/*.csv 自动生成，勿手改 */\n";
      if (!h.endsWith("\n")) h += "\n";
      return h + "window." + gname + " = " + JSON.stringify(this.toObject(), null, 0) + ";\n";
    }
  }
  function options_no_replace(cfg) { return cfg && cfg.allow_duplicate_register === true ? false : true; }

  function createDataTables(options) { return new DataTableRegistry(options || {}); }

  function buildIndex(tables) {
    const reg = new DataTableRegistry();
    if (isObj(tables)) reg.loadAll(tables);
    return reg.compatIndex();
  }

  function packTablesJs(tables, globalName, header) {
    if (isArr(tables) || typeof tables === "string") return { ok: false, reason: "tables_must_be_object" };
    if (isObj(tables) && (tables.schema === "gameplug.data_table_snapshot/1.0") && isObj(tables.tables)) tables = tables.tables;
    const reg = new DataTableRegistry();
    const res = reg.loadAll(tables || {});
    if (!res.ok) return { ok: false, reason: "invalid_tables", errors: res.errors };
    return { ok: true, text: reg.packJs(globalName, header), tables: res.tables };
  }

  return {
    VERSION, DEFAULT_CONFIG, cell, shortId, parseCsv, normalizeRow, normalizeSource,
    DataTableRegistry, createDataTables, buildIndex, packTablesJs
  };
});