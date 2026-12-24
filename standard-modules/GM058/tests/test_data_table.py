# -*- coding: utf-8 -*-
import importlib.util
import json
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("gm058", HERE.parent / "standard" / "python" / "main.py")
gm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gm)


class TestDataTableCore(unittest.TestCase):
    def test_version_and_cell(self):
        self.assertEqual(gm.VERSION, "1.0.0")
        self.assertEqual(gm.cell(""), "")
        self.assertEqual(gm.cell(None), "")
        self.assertEqual(gm.cell(" 12 "), 12)
        self.assertIs(gm.cell("true"), True)
        self.assertEqual(gm.cell('{"a":1}'), {"a": 1})
        self.assertEqual(gm.cell("abc"), "abc")
        self.assertEqual(gm.cell(7), 7)
        self.assertEqual(gm.short_id("G001:config:run.seconds"), "run.seconds")
        self.assertEqual(gm.short_id("plain"), "plain")
        self.assertEqual(gm.short_id(""), "")

    def test_csv_quoted_fields(self):
        csv = '\ufeffid,name,value,备注\r\nw1,"手枪,初始",1.5,"第一行\n第二行"\r\nw2,"说""好""",2,""\r\n'
        r = gm.parse_csv(csv)
        self.assertTrue(r["ok"])
        self.assertEqual(r["columns"], ["id", "name", "value", "备注"])
        self.assertEqual(len(r["rows"]), 2)
        self.assertEqual(r["rows"][0]["name"], "手枪,初始")
        self.assertEqual(r["rows"][0]["备注"], "第一行\n第二行")
        self.assertEqual(r["rows"][1]["name"], '说"好"')
        self.assertEqual(r["rows"][1]["备注"], "")

    def test_csv_validation(self):
        self.assertFalse(gm.parse_csv(123)["ok"])
        self.assertEqual(gm.parse_csv("id,id\n1,2")["reason"], "duplicate_columns")
        self.assertEqual(gm.parse_csv("id,\n1,2")["reason"], "invalid_header")

    def test_normalize_sources(self):
        reg = gm.create_data_tables()
        r = reg.register_table("a", [{"id": "x1", "source_id": "s1", "hp": "100", "ok": "true", "tags": '["m"]'}])
        self.assertTrue(r["ok"])
        self.assertEqual(reg.row("a", "x1")["hp"], 100)
        self.assertIs(reg.row("a", "x1")["ok"], True)
        self.assertEqual(reg.row("a", "x1")["tags"], ["m"])
        self.assertEqual(reg.row("a", "s1")["id"], "x1")
        r = reg.register_table("b", {"columns": ["id", "n"], "rows": [["r1", "2.5"], ["r2", "3"]]})
        self.assertTrue(r["ok"])
        self.assertEqual(reg.row("b", "r1")["n"], 2.5)
        r = reg.register_table("c", json.dumps([{"id": "c1", "v": "1"}]))
        self.assertTrue(r["ok"])
        self.assertEqual(reg.row("c", "c1")["v"], 1)
        r = reg.register_table("d", "id,name\n1,甲\n2,乙\n")
        self.assertTrue(r["ok"])
        self.assertEqual(len(reg.list_rows("d")), 2)

    def test_duplicate_and_replace(self):
        reg = gm.create_data_tables()
        self.assertTrue(reg.register_table("t", [{"id": "a", "v": "1"}])["ok"])
        dup = reg.register_table("t", [{"id": "b", "v": "2"}])
        self.assertEqual(dup["reason"], "duplicate_table")
        self.assertIsNone(reg.row("t", "b"))
        self.assertTrue(reg.register_table("t", [{"id": "b", "v": "2"}], {"replace": True})["ok"])
        self.assertIsNone(reg.row("t", "a"))
        self.assertEqual(reg.row("t", "b")["v"], 2)

    def test_atomic_validation_failure(self):
        reg = gm.create_data_tables({"tables": {"keep": [{"id": "k1", "v": "1"}]}})
        ev_before = len(reg.events)
        bad = reg.register_table("bad", [{"id": "a"}, {"id": ""}])
        self.assertFalse(bad["ok"])
        self.assertEqual(bad["errors"][0]["reason"], "missing_id")
        self.assertFalse(reg.has_table("bad"))
        self.assertEqual(len(reg.events), ev_before)
        dup = reg.register_table("dup", [{"id": "x"}, {"id": "x"}])
        self.assertEqual(dup["errors"][0]["reason"], "duplicate_id")

    def test_aliases_and_isolation(self):
        reg = gm.create_data_tables()
        reg.register_table("monsters", [
            {"id": "G001:monsters:slime", "source_id": "slime", "name": "史莱姆"},
            {"id": "G001:monsters:mage", "source_id": "mage", "name": "术士"},
        ])
        self.assertEqual(reg.row("monsters", "G001:monsters:slime")["name"], "史莱姆")
        self.assertEqual(reg.row("monsters", "mage")["name"], "术士")
        row = reg.get("monsters", "slime")
        row["name"] = "改坏"
        self.assertEqual(reg.row("monsters", "slime")["name"], "史莱姆")
        self.assertIsNone(reg.row("nope", "x"))

    def test_compat_index(self):
        idx = gm.build_index({
            "config": [{"id": "G001:config:run.seconds", "source_id": "run.seconds", "value": "720"}],
            "weapons": [{"id": "pistol", "name": "手枪"}],
        })
        self.assertEqual(idx["config"]["run.seconds"]["value"], 720)
        self.assertEqual(idx["weapons"]["pistol"]["name"], "手枪")
        self.assertEqual([r["value"] for r in idx["_config_list"]()], [720])
        self.assertEqual(idx["affixes"], {})

    def test_secondary_index_and_filter(self):
        reg = gm.create_data_tables({"tables": {"weapons": [
            {"id": "pistol", "kind": "gun", "tier": "1"},
            {"id": "rifle", "kind": "gun", "tier": "2"},
            {"id": "staff", "kind": "magic", "tier": "2"},
        ]}})
        self.assertEqual(len(reg.filter("weapons", lambda r: r["kind"] == "gun")), 2)
        self.assertTrue(reg.build_secondary_index("weapons", "kind")["ok"])
        self.assertEqual([r["id"] for r in reg.by_field("weapons", "kind", "gun")], ["pistol", "rifle"])
        self.assertEqual([r["id"] for r in reg.by_field("weapons", "tier", "2")], ["rifle", "staff"])
        self.assertEqual(reg.build_secondary_index("nope", "x")["reason"], "unknown_table")

    def test_validate(self):
        reg = gm.create_data_tables({"tables": {"weapons": [{"id": "pistol", "name": "手枪"}, {"id": "bad", "name": ""}]}})
        res = reg.validate({"requiredTables": ["weapons"], "requiredFields": {"weapons": ["id", "name"]}})
        self.assertFalse(res["ok"])
        self.assertEqual(res["errors"][0]["reason"], "missing_field")
        self.assertEqual(reg.validate({"requiredTables": ["nope"]})["errors"][0]["reason"], "missing_table")

    def test_pack_js(self):
        tables = {"heroes": [{"id": "h1", "name": "阿勇"}], "csv": gm.parse_csv("id,name\n1,甲\n2,乙\n")["rows"]}
        packed = gm.pack_tables_js(tables, "MG_TABLES", "/* test */\n")
        self.assertTrue(packed["ok"])
        self.assertTrue(packed["text"].startswith("/* test */\nwindow.MG_TABLES = "))
        body = packed["text"].split("= ", 1)[1].rstrip().rstrip(";")
        data = json.loads(body)
        self.assertEqual(data["heroes"][0]["name"], "阿勇")
        self.assertEqual(len(data["csv"]), 2)
        self.assertFalse(gm.pack_tables_js([], "X")["ok"])

    def test_snapshot_restore_events(self):
        reg = gm.create_data_tables({"tables": {"t": [{"id": "a", "v": "1"}]}})
        snap = reg.snapshot()
        reg2 = gm.create_data_tables()
        self.assertTrue(reg2.restore(snap)["ok"])
        self.assertEqual(reg2.row("t", "a")["v"], 1)
        self.assertEqual(reg2.restore({})["reason"], "invalid_snapshot")
        evs = reg.drain_events()
        self.assertEqual(evs[0]["type"], "table_registered")
        self.assertEqual(reg.drain_events(), [])


if __name__ == "__main__":
    unittest.main()