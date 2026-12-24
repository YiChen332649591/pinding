const assert = require("assert");
const GM = require("../standard/web/gm058_data_table_core.js");
const { VERSION, cell, shortId, parseCsv, DataTableRegistry, createDataTables, buildIndex, packTablesJs } = GM;

let n = 0;
const t = (name, fn) => { try { fn(); n++; } catch (e) { console.error("FAIL: " + name); throw e; } };

t("version and defaults", () => {
  assert.strictEqual(VERSION, "1.0.0");
  assert.strictEqual(cell(""), "");
  assert.strictEqual(cell(null), "");
  assert.strictEqual(cell(" 12 "), 12);
  assert.strictEqual(cell("true"), true);
  assert.deepStrictEqual(cell('{"a":1}'), { a: 1 });
  assert.strictEqual(cell("abc"), "abc");
  assert.strictEqual(cell(7), 7);
  assert.strictEqual(shortId("G001:config:run.seconds"), "run.seconds");
  assert.strictEqual(shortId("plain"), "plain");
  assert.strictEqual(shortId(""), "");
});

t("csv parser quoted fields, comma, newline, escaped quote", () => {
  const csv = '\ufeffid,name,value,备注\r\nw1,"手枪,初始",1.5,"第一行\n第二行"\r\nw2,"说""好""",2,""\r\n';
  const r = parseCsv(csv);
  assert.ok(r.ok);
  assert.deepStrictEqual(r.columns, ["id", "name", "value", "备注"]);
  assert.strictEqual(r.rows.length, 2);
  assert.strictEqual(r.rows[0].name, "手枪,初始");
  assert.strictEqual(r.rows[0].value, "1.5");
  assert.strictEqual(r.rows[0].备注, "第一行\n第二行");
  assert.strictEqual(r.rows[1].name, '说"好"');
  assert.strictEqual(r.rows[1].备注, "");
});

t("csv validation errors", () => {
  assert.strictEqual(parseCsv(123).ok, false);
  assert.strictEqual(parseCsv("id,id\n1,2").reason, "duplicate_columns");
  assert.strictEqual(parseCsv("id,\n1,2").reason, "invalid_header");
  assert.strictEqual(parseCsv('id,name\n1,"oops').reason, "unterminated_quote");
  const empty = parseCsv("");
  assert.ok(empty.ok && empty.columns.length === 0 && empty.rows.length === 0);
});

t("normalize source: array objects, arrays with columns, json string, object with rows", () => {
  const reg = createDataTables();
  let r = reg.registerTable("a", [{ id: "x1", source_id: "s1", hp: "100", ok: "true", tags: '["m"]' }]);
  assert.ok(r.ok); assert.strictEqual(r.rows, 1);
  assert.strictEqual(reg.row("a", "x1").hp, 100);
  assert.strictEqual(reg.row("a", "x1").ok, true);
  assert.deepStrictEqual(reg.row("a", "x1").tags, ["m"]);
  assert.strictEqual(reg.row("a", "s1").id, "x1");
  r = reg.registerTable("b", { columns: ["id", "n"], rows: [["r1", "2.5"], ["r2", "3"]] });
  assert.ok(r.ok);
  assert.strictEqual(reg.row("b", "r1").n, 2.5);
  r = reg.registerTable("c", JSON.stringify([{ id: "c1", v: "1" }]));
  assert.ok(r.ok); assert.strictEqual(reg.row("c", "c1").v, 1);
  r = reg.registerTable("d", "id,name\n1,甲\n2,乙\n");
  assert.ok(r.ok); assert.strictEqual(reg.list("d").length, 2);
});

t("duplicate registration and replace semantics", () => {
  const reg = createDataTables();
  assert.ok(reg.registerTable("t", [{ id: "a", v: "1" }]).ok);
  const dup = reg.registerTable("t", [{ id: "b", v: "2" }]);
  assert.strictEqual(dup.ok, false);
  assert.strictEqual(dup.reason, "duplicate_table");
  assert.strictEqual(reg.row("t", "b"), null);
  const rep = reg.registerTable("t", [{ id: "b", v: "2" }], { replace: true });
  assert.ok(rep.ok);
  assert.strictEqual(reg.row("t", "a"), null);
  assert.strictEqual(reg.row("t", "b").v, 2);
});

t("row validation failure is atomic (no state mutation)", () => {
  const reg = createDataTables({ tables: { keep: [{ id: "k1", v: "1" }] } });
  const evBefore = reg.events.length;
  const bad = reg.registerTable("bad", [{ id: "a" }, { id: "" }]);
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.reason, "row_validation_failed");
  assert.strictEqual(bad.errors[0].reason, "missing_id");
  assert.strictEqual(reg.hasTable("bad"), false);
  assert.strictEqual(reg.events.length, evBefore);
  assert.strictEqual(reg.list("keep").length, 1);
  const dup = reg.registerTable("dup", [{ id: "x" }, { id: "x" }]);
  assert.strictEqual(dup.ok, false);
  assert.strictEqual(dup.errors[0].reason, "duplicate_id");
});

t("aliases, short id lookup, unique list order and isolation", () => {
  const reg = createDataTables();
  reg.registerTable("monsters", [
    { id: "G001:monsters:slime", source_id: "slime", name: "史莱姆" },
    { id: "G001:monsters:mage", source_id: "mage", name: "术士" },
  ]);
  assert.strictEqual(reg.row("monsters", "G001:monsters:slime").name, "史莱姆");
  assert.strictEqual(reg.row("monsters", "slime").name, "史莱姆");
  assert.strictEqual(reg.row("monsters", "mage").name, "术士");
  assert.strictEqual(reg.list("monsters").length, 2);
  const row = reg.get("monsters", "slime");
  row.name = "改坏";
  assert.strictEqual(reg.row("monsters", "slime").name, "史莱姆");
  assert.strictEqual(reg.row("nope", "x"), null);
});

t("compat index mirrors legacy shape", () => {
  const idx = buildIndex({
    config: [{ id: "G001:config:run.seconds", source_id: "run.seconds", value: "720" }],
    weapons: [{ id: "pistol", name: "手枪" }],
  });
  assert.strictEqual(idx.config["run.seconds"].value, 720);
  assert.strictEqual(idx.weapons.pistol.name, "手枪");
  assert.deepStrictEqual(idx._config_list().map((r) => r.value), [720]);
  assert.strictEqual(idx._weapons_list().length, 1);
  assert.deepStrictEqual(idx.affixes, {});
});

t("secondary index and filter", () => {
  const reg = createDataTables({ tables: { weapons: [
    { id: "pistol", kind: "gun", tier: "1" }, { id: "rifle", kind: "gun", tier: "2" }, { id: "staff", kind: "magic", tier: "2" },
  ] } });
  assert.strictEqual(reg.filter("weapons", (r) => r.kind === "gun").length, 2);
  assert.ok(reg.buildSecondaryIndex("weapons", "kind").ok);
  assert.deepStrictEqual(reg.byField("weapons", "kind", "gun").map((r) => r.id), ["pistol", "rifle"]);
  assert.deepStrictEqual(reg.byField("weapons", "tier", "2").map((r) => r.id), ["rifle", "staff"]);
  assert.strictEqual(reg.buildSecondaryIndex("nope", "x").reason, "unknown_table");
});

t("validate required tables and fields", () => {
  const reg = createDataTables({ tables: { weapons: [{ id: "pistol", name: "手枪" }, { id: "bad", name: "" }] } });
  const ok = reg.validate({ requiredTables: ["weapons"], requiredFields: { weapons: ["id", "name"] } });
  assert.strictEqual(ok.ok, false);
  assert.strictEqual(ok.errors.length, 1);
  assert.strictEqual(ok.errors[0].reason, "missing_field");
  const miss = reg.validate({ requiredTables: ["nope"] });
  assert.strictEqual(miss.errors[0].reason, "missing_table");
});

t("pack js and parse back as json", () => {
  const text = "id,name\n1,甲\n2,乙\n";
  const tables = { heroes: [{ id: "h1", name: "阿勇" }], csv: parseCsv(text).rows };
  const packed = packTablesJs(tables, "MG_TABLES", "/* test */\n");
  assert.ok(packed.ok);
  assert.ok(packed.text.startsWith("/* test */\nwindow.MG_TABLES = "));
  const json = JSON.parse(packed.text.slice(packed.text.indexOf("= ") + 2).replace(/;\s*$/, ""));
  assert.strictEqual(json.heroes[0].name, "阿勇");
  assert.strictEqual(json.csv.length, 2);
  assert.strictEqual(packTablesJs([], "X").ok, false);
});

t("snapshot and restore roundtrip", () => {
  const reg = createDataTables({ tables: { t: [{ id: "a", v: "1" }] } });
  const snap = reg.snapshot();
  const reg2 = createDataTables();
  assert.ok(reg2.restore(snap).ok);
  assert.strictEqual(reg2.row("t", "a").v, 1);
  assert.strictEqual(reg2.restore({}).reason, "invalid_snapshot");
});

t("events drain", () => {
  const reg = createDataTables();
  reg.registerTable("t", [{ id: "a" }]);
  const evs = reg.drainEvents();
  assert.strictEqual(evs.length, 1);
  assert.strictEqual(evs[0].type, "table_registered");
  assert.strictEqual(reg.drainEvents().length, 0);
});

console.log("GM058 JS core: " + n + "/" + n + " passed");