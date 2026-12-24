#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""GM058 数据表装载与索引（data.table）标准 Python 核心。
CSV/JSON/对象 → 规范化行 → 主键/别名索引 → 校验/打包，与 JS 核心同口径。
"""
import copy
import csv
import io
import json
import re

VERSION = "1.0.0"
DEFAULT_CONFIG = {
    "id_field": "id",
    "alias_fields": ["source_id"],
    "max_tables": 128,
    "max_rows_per_table": 100000,
}


def cell(v):
    if v is None:
        return ""
    if isinstance(v, (dict, list)):
        return copy.deepcopy(v)
    if not isinstance(v, str):
        return v
    s = v.strip()
    if s == "":
        return ""
    try:
        return json.loads(s)
    except Exception:
        return s


def short_id(value):
    s = "" if value is None else str(value)
    i = s.rfind(":")
    return s if i < 0 else s[i + 1:]


def parse_csv(text, separator=",", **_opts):
    if not isinstance(text, str):
        return {"ok": False, "reason": "invalid_csv_text", "columns": [], "rows": []}
    s = text.lstrip("\ufeff")
    try:
        reader = csv.reader(io.StringIO(s, newline=""), delimiter=separator)
        records = []
        for rec in reader:
            if not rec or (len(rec) == 1 and rec[0] == ""):
                continue
            records.append(rec)
    except csv.Error:
        return {"ok": False, "reason": "invalid_csv_text", "columns": [], "rows": []}
    if not records:
        return {"ok": True, "columns": [], "rows": []}
    columns = [str(x).strip() for x in records[0]]
    if not columns or any(not x for x in columns):
        return {"ok": False, "reason": "invalid_header", "columns": [], "rows": []}
    if len(set(columns)) != len(columns):
        return {"ok": False, "reason": "duplicate_columns", "columns": [], "rows": []}
    rows = []
    for rec in records[1:]:
        o = {}
        for i, c in enumerate(columns):
            o[c] = rec[i] if i < len(rec) else ""
        rows.append(o)
    return {"ok": True, "columns": columns, "rows": rows}


def normalize_row(raw, columns=None):
    if isinstance(raw, (list, tuple)):
        cols = columns or []
        return {cols[i]: cell(raw[i] if i < len(raw) else "") for i in range(len(cols))}
    if not isinstance(raw, dict):
        return None
    return {k: cell(v) for k, v in raw.items()}


def normalize_source(source, opts=None):
    opts = opts or {}
    columns = opts.get("columns")
    raw_rows = None
    if isinstance(source, str):
        trimmed = source.lstrip("\ufeff").strip()
        if not trimmed:
            return {"ok": True, "rows": [], "columns": []}
        if trimmed[0] in "[{":
            try:
                parsed = json.loads(trimmed)
                if isinstance(parsed, list):
                    raw_rows = parsed
                elif isinstance(parsed, dict) and isinstance(parsed.get("rows"), list):
                    raw_rows = parsed["rows"]
                    columns = parsed.get("columns") or columns
                else:
                    return {"ok": False, "reason": "invalid_json_table"}
            except Exception:
                raw_rows = None
        if raw_rows is None:
            parsed_csv = parse_csv(source, separator=opts.get("separator", ","))
            if not parsed_csv["ok"]:
                return parsed_csv
            raw_rows = parsed_csv["rows"]
            columns = parsed_csv["columns"]
    elif isinstance(source, list):
        raw_rows = source
    elif isinstance(source, dict) and isinstance(source.get("rows"), list):
        raw_rows = source["rows"]
        columns = source.get("columns") or columns
    else:
        return {"ok": False, "reason": "invalid_table_source"}
    rows = []
    for i, raw in enumerate(raw_rows):
        row = normalize_row(raw, columns)
        if row is None:
            return {"ok": False, "reason": "invalid_row", "row_index": i}
        rows.append(row)
    if columns is None:
        seen, cols = set(), []
        for row in rows:
            for k in row.keys():
                if k not in seen:
                    seen.add(k)
                    cols.append(k)
        columns = cols
    return {"ok": True, "rows": rows, "columns": list(columns)}


class DataTableRegistry:
    def __init__(self, options=None):
        options = options or {}
        self.config = dict(DEFAULT_CONFIG)
        if isinstance(options.get("config"), dict):
            self.config.update(options["config"])
        self.id_field = str(options.get("idField") or self.config.get("id_field") or "id")
        aliases = options.get("aliasFields")
        self.alias_fields = list(aliases) if isinstance(aliases, list) else list(self.config.get("alias_fields") or [])
        self.tables = {}
        self.maps = {}
        self._lists = {}
        self.secondary = {}
        self.errors = []
        self.events = []
        if options.get("tables"):
            self.load_all(options["tables"])

    def _emit(self, event_type, payload=None):
        ev = dict(payload or {})
        ev["seq"] = len(self.events) + 1
        ev["type"] = event_type
        self.events.append(ev)
        return ev

    def drain_events(self):
        out = copy.deepcopy(self.events)
        self.events = []
        return out

    def register_table(self, name, source, opts=None):
        opts = opts or {}
        if not isinstance(name, str) or not name.strip():
            return {"ok": False, "reason": "invalid_table_name"}
        name = name.strip()
        replaced = name in self.tables
        if replaced and not opts.get("replace", False):
            return {"ok": False, "reason": "duplicate_table"}
        if not replaced and len(self.tables) >= int(self.config.get("max_tables", 128)):
            return {"ok": False, "reason": "too_many_tables"}
        norm = normalize_source(source, opts)
        if not norm.get("ok"):
            return norm
        rows = norm["rows"]
        if len(rows) > int(self.config.get("max_rows_per_table", 100000)):
            return {"ok": False, "reason": "too_many_rows"}
        id_field = str(opts.get("idField") or self.id_field)
        alias_fields = opts.get("aliasFields") if isinstance(opts.get("aliasFields"), list) else self.alias_fields
        index, errors = {}, []
        for i, row in enumerate(rows):
            raw_id = row.get(id_field)
            if raw_id is None or raw_id == "":
                errors.append({"table": name, "row": i, "reason": "missing_id"})
                continue
            key = short_id(raw_id)
            if key in index:
                errors.append({"table": name, "row": i, "reason": "duplicate_id", "id": key})
                continue
            index[key] = row
            for af in alias_fields:
                av = row.get(af)
                if av is not None and av != "":
                    ak = short_id(av)
                    if ak not in index:
                        index[ak] = row
        if errors:
            return {"ok": False, "reason": "row_validation_failed", "errors": errors}
        unique, seen = [], set()
        for row in index.values():
            rid = str(row.get(id_field))
            if rid in seen:
                continue
            seen.add(rid)
            unique.append(row)
        self.tables[name] = rows
        self.maps[name] = index
        self._lists[name] = unique
        self.secondary[name] = {}
        self._emit("table_registered", {"table": name, "rows": len(unique), "columns": len(norm["columns"]), "replaced": replaced})
        return {"ok": True, "name": name, "rows": len(unique), "columns": norm["columns"], "count": len(unique)}

    def load_all(self, tables):
        if not isinstance(tables, dict):
            return {"ok": False, "reason": "invalid_tables", "tables": [], "errors": [{"reason": "invalid_tables"}]}
        loaded, errors = [], []
        for name, src in tables.items():
            r = self.register_table(name, src, {"replace": True})
            if r.get("ok"):
                loaded.append(name)
            else:
                errors.append({"table": name, "reason": r.get("reason"), "errors": r.get("errors", [])})
        if errors:
            self.errors = errors
        return {"ok": len(errors) == 0, "tables": loaded, "count": len(loaded), "errors": errors}

    def has_table(self, name):
        return name in self.tables

    def names(self):
        return list(self.tables.keys())

    def count(self, name):
        return len(self._lists.get(name, []))

    def row(self, name, key):
        if name not in self.maps or key is None:
            return None
        raw = str(key)
        if raw in self.maps[name]:
            return self.maps[name][raw]
        return self.maps[name].get(short_id(raw))

    def get(self, name, key):
        r = self.row(name, key)
        return copy.deepcopy(r) if r is not None else None

    def list_rows(self, name):
        return list(self._lists.get(name, []))

    def list(self, name):
        return self.list_rows(name)

    def filter(self, name, predicate):
        return [r for r in self.list_rows(name) if predicate(r)]

    def build_secondary_index(self, name, field, opts=None):
        opts = opts or {}
        if name not in self.tables:
            return {"ok": False, "reason": "unknown_table"}
        if not isinstance(field, str) or not field:
            return {"ok": False, "reason": "invalid_field"}
        multi = opts.get("multi", True) is not False
        index = {}
        for row in self.list_rows(name):
            v = row.get(field)
            if v is None or v == "":
                continue
            k = str(v)
            if multi:
                index.setdefault(k, []).append(row)
            elif k not in index:
                index[k] = row
        self.secondary.setdefault(name, {})[field] = {"map": index, "multi": multi}
        return {"ok": True, "table": name, "field": field, "keys": len(index), "multi": multi}

    def by_field(self, name, field, value):
        if field not in self.secondary.get(name, {}):
            self.build_secondary_index(name, field)
        idx = self.secondary.get(name, {}).get(field)
        if not idx:
            return []
        k = str(value)
        if k not in idx["map"]:
            return []
        return list(idx["map"][k]) if idx["multi"] else [idx["map"][k]]

    def validate(self, rules=None):
        rules = rules or {}
        errors = []
        for t in rules.get("requiredTables", []):
            if t not in self.tables:
                errors.append({"reason": "missing_table", "table": t})
        for t, fields in (rules.get("requiredFields") or {}).items():
            if t not in self.tables:
                continue
            for row in self.list_rows(t):
                for f in fields:
                    if row.get(f) is None or row.get(f) == "":
                        errors.append({"reason": "missing_field", "table": t, "field": f, "id": row.get(self.id_field)})
        return {"ok": len(errors) == 0, "errors": errors}

    def compat_index(self):
        idx = {}
        for name in self.names():
            idx[name] = self.maps[name]
            rows = self.list_rows(name)
            idx["_" + name + "_list"] = (lambda r: (lambda: list(r)))(rows)
        idx.setdefault("weapons", {})
        idx.setdefault("affixes", {})
        return idx

    def to_object(self):
        return {name: self.list_rows(name) for name in self.names()}

    def snapshot(self):
        return {"schema": "gameplug.data_table_snapshot/1.0", "tables": {
            name: copy.deepcopy(self.tables[name]) for name in self.names()
        }}

    def restore(self, snapshot):
        if not isinstance(snapshot, dict) or snapshot.get("schema") != "gameplug.data_table_snapshot/1.0" or not isinstance(snapshot.get("tables"), dict):
            return {"ok": False, "reason": "invalid_snapshot"}
        self.tables, self.maps, self._lists, self.secondary, self.errors = {}, {}, {}, {}, []
        res = self.load_all(snapshot["tables"])
        return {"ok": res["ok"], "tables": res["tables"]}

    def pack_js(self, global_name="GAME_TABLES", header=None):
        gname = global_name if isinstance(global_name, str) and re.match(r"^[A-Za-z_$][\w$]*$", global_name) else "GAME_TABLES"
        h = header if isinstance(header, str) and header else "/* 由 data/*.csv 自动生成，勿手改 */\n"
        if not h.endswith("\n"):
            h += "\n"
        body = json.dumps(self.to_object(), ensure_ascii=False, separators=(",", ":"))
        return h + "window." + gname + " = " + body + ";\n"


def create_data_tables(options=None):
    return DataTableRegistry(options or {})


def build_index(tables):
    reg = DataTableRegistry()
    if isinstance(tables, dict):
        reg.load_all(tables)
    return reg.compat_index()


def pack_tables_js(tables, global_name="GAME_TABLES", header=None):
    if not isinstance(tables, dict):
        return {"ok": False, "reason": "tables_must_be_object"}
    if tables.get("schema") == "gameplug.data_table_snapshot/1.0" and isinstance(tables.get("tables"), dict):
        tables = tables["tables"]
    reg = DataTableRegistry()
    res = reg.load_all(tables)
    if not res["ok"]:
        return {"ok": False, "reason": "invalid_tables", "errors": res["errors"]}
    return {"ok": True, "text": reg.pack_js(global_name, header), "tables": res["tables"]}