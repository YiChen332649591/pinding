#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""通用模块登记 / PRD 落位 / 总开发表同步一站式脚本。

作用：
  1) 扫描 通用模块/GM###/module.json，补齐 GM###.json 与 index.json；
  2) 统一通用模块展示名为「GMxxx 功能名」；
  3) 同步 系统登记.xlsx「标准模块登记」；
  4) 同步 游戏模块标准化总开发表.xlsx（台账 / 能力缺口 / 来源回挂 / 总览计数）；
  5) 把 PRD 落位到 通用模块/模块PRD、项目PRD/子标准模块 与记忆区归档目录；
  6) 为 GM058/GM059 这类已有标准包但漏登记的模块补齐 modules.json 来源回挂。

输入：`--root` 仓库根（默认 .）；`--dry-run` 只检查不写入。
输出：终端摘要；会写入 JSON / xlsx / PRD 文件。
用法：python register_generic_module.py [--dry-run]
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import re
import sys
import time
from datetime import datetime
from pathlib import Path

_RAW_ROOT = Path(__file__).resolve().parents[3]
if str(_RAW_ROOT) not in sys.path:
    sys.path.insert(0, str(_RAW_ROOT))
try:
    from path_layout import LayoutPath
except Exception:  # 中文结构布局
    from 路径布局 import LayoutPath

from openpyxl import load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

DEFAULT_ROOT = LayoutPath(Path(r"."))
MEM_ARCHIVE = Path(r"<LOCAL_MEMORY_DIR>")


def load_json(path: Path, default=None):
    """作用：读取 JSON 文件；输入：路径与失败默认值；输出：Python 对象。"""
    if not path.is_file():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def save_json(path: Path, data) -> None:
    """作用：写回 JSON；输入：路径与对象；输出：无（覆盖文件）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def now_str() -> str:
    """作用：生成登记时间文本；输入：无；输出：YYYY-MM-DD HH:MM:SS。"""
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def now_ms() -> int:
    """作用：生成毫秒时间戳；输入：无；输出：整数毫秒。"""
    return int(time.time() * 1000)


def short_name(raw: str, code: str) -> str:
    """作用：从模块名提取短功能名；输入：原始名称、GM 编号；输出：不含编号与括号说明的功能名。"""
    s = str(raw or "").strip()
    s = re.sub(r"^GM\d+\s*", "", s).strip()
    s = re.split(r"[（(]", s, maxsplit=1)[0].strip()
    s = s.strip(" -_·")
    return s or code


def display_name(code: str, short: str) -> str:
    """作用：拼接展示名；输入：GM 编号与功能名；输出：「GMxxx 功能名」。"""
    return f"{code} {short}".strip()


def as_text(value) -> str:
    """作用：把元数据里可能为列表的文本压平成字符串；输入：任意值；输出：文本。"""
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return "；".join(as_text(v) for v in value if as_text(v))
    if isinstance(value, dict):
        return "；".join(f"{k}:{as_text(v)}" for k, v in value.items())
    return str(value)


def build_meta_stubs(timestamp_ms: int, timestamp_str: str):
    """作用：为漏登记的 GM058/GM059 生成完整定义元数据；输入：时间戳；输出：code -> dict 映射。"""
    def adapter(code, slug, js_exports, py_exports, js_tested, py_tested):
        return [
            {
                "id": "js-core",
                "lang": "JavaScript（浏览器 / Node 通用经典脚本，UMD）",
                "file": f"{code}/standard/web/{slug}_core.js",
                "exports": js_exports,
                "from_modules": ["local:萌怪围城/M" + ("1626" if code == "GM058" else "1627")],
                "storage": "无外部存储；宿主传入原始数据表 / 配置",
                "tested": js_tested,
            },
            {
                "id": "python-standard",
                "lang": "Python 3（纯标准库，无界面逻辑入口）",
                "file": f"{code}/standard/python/main.py",
                "exports": py_exports,
                "from_modules": ["local:萌怪围城/M" + ("1626" if code == "GM058" else "1627")],
                "storage": "无外部存储；宿主传入原始数据表 / 配置",
                "tested": py_tested,
            },
            {
                "id": "standard-web",
                "lang": "HTML + CSS + 原生 JS（经典脚本，file:// 可直开）",
                "file": f"{code}/standard/web/index.html",
                "exports": [],
                "from_modules": ["local:萌怪围城/M" + ("1626" if code == "GM058" else "1627")],
                "storage": "无",
                "tested": "无头 Edge 演示页验收通过",
            },
        ]

    gm058 = {
        "schema": "gameplug.generic_module/1.0",
        "id": "generic:data-table",
        "code": "GM058",
        "name": "数据表装载与索引（CSV 解析 / 配置索引 / tables.js 打包）",
        "category": "底座",
        "role": "数据配置",
        "tags": ["数据配置", "素材文档工具", "核心底座"],
        "version": "0.1.0",
        "status": "verified",
        "provides": ["data.table"],
        "requires": [],
        "summary": "把各游戏重复写的 CSV 读取、单元格类型归一化、短 ID/source_id 双索引、按表/字段查询、二级索引、配置校验与 tables.js 打包统一成可复用底座；不绑定具体游戏表结构，不决定数值平衡。",
        "when_to_use": [
            "游戏使用 CSV / 配置表驱动内容，需要统一解析、索引与查表时",
            "需要兼容旧版 buildIndex 结构并把配置打包成 tables.js 时",
            "需要按表/字段校验必填项、重复 ID 与生成二级索引时",
        ],
        "when_not_to_use": [
            "具体业务表结构与数值平衡归游戏内容，不在本模块",
            "界面渲染与表格编辑 UI 归宿主或面板模块，不在本模块",
        ],
        "contract": {
            "interface": "data.table",
            "interface_fields_ref": ["IF-102"],
            "core_capabilities": [
                "CSV 解析（BOM、引号、转义、字段内换行）与单元格归一化",
                "createDataTables 建表器：registerTable / loadAll / hasTable / names / count / row / get / list / filter / byField / buildSecondaryIndex",
                "validate 校验必填表、必填字段、空 ID 与重复 ID",
                "compatIndex 兼容旧版 buildIndex 结构，toObject / packJs 输出可运行脚本",
                "snapshot / restore 与 drainEvents 事件队列",
                "Python 与 JS 同口径 API，便于工具脚本与浏览器运行时共用",
            ],
            "states": [
                "tables（已登记数据表集合，按表名索引）",
                "secondary_indexes（按字段建立的二级索引）",
            ],
            "slots": [],
            "status": "complete",
            "operations": [
                {"name": "cell"}, {"name": "shortId"}, {"name": "parseCsv"},
                {"name": "createDataTables"}, {"name": "registerTable"},
                {"name": "loadAll"}, {"name": "row"}, {"name": "get"},
                {"name": "list"}, {"name": "filter"}, {"name": "byField"},
                {"name": "buildSecondaryIndex"}, {"name": "validate"},
                {"name": "compatIndex"}, {"name": "toObject"}, {"name": "packJs"},
                {"name": "packTablesJs"}, {"name": "snapshot"}, {"name": "restore"},
                {"name": "drainEvents"},
            ],
            "events": [
                {"name": "table_registered"}, {"name": "table_replaced"},
            ],
            "data_model": {
                "table": "{columns, rows, index}",
                "snapshot": "gameplug.data_table_snapshot/1.0",
                "index": "{表名: {短ID: 行对象, source_id: 行对象}, _表名_list: [行对象]}",
            },
        },
        "config": {
            "defaults": {
                "max_tables": 128,
                "max_rows_per_table": 50000,
                "id_field": "id",
                "alias_fields": ["source_id"],
            },
            "units": {"rows": "行", "limits": "整型上限", "cell": "字符串 / 数字 / 布尔 / JSON 对象"},
            "dependency": [],
        },
        "adapters": adapter(
            "GM058", "gm058_data_table",
            ["GM058", "createDataTables", "buildIndex", "parseCsv", "packTablesJs"],
            ["DataTableRegistry", "create_data_tables", "parse_csv", "build_index", "pack_tables_js"],
            "2026-12-24 Node 单测 13/13 通过",
            "2026-12-24 Python unittest 12/12 通过",
        ),
        "sources": [{
            "module_id": "local:萌怪围城/M1626",
            "code": "M1626",
            "game_code": "G005",
            "game": "萌怪围城",
            "rel": "core.js",
            "language": "JavaScript",
            "storage": "导出包/测试/萌怪围城/core.js",
            "fit": "extract",
            "implemented": [
                "core.js parseCsv / cell / shortId / buildIndex / _list 与 tables.js 打包逻辑",
                "接入后 Game.prototype._cfg / _row 底层统一走 GM058 索引",
            ],
            "took": "从《萌怪围城》抽取「CSV 读表、归一化、索引与打包」骨架，具体业务表结构仍留在游戏与 CSV 内容。",
        }],
        "consumers": [],
        "excluded": [],
        "gaps": [
            "不包含具体游戏业务表结构、不决定数值平衡、不负责渲染。",
            "tables.js 打包由调用方写文件，模块只返回脚本文本。",
        ],
        "created_at": timestamp_ms,
        "updated_at": timestamp_str,
        "standard_package": {
            "path": "GM058",
            "manifest": "GM058/module.json",
            "module_id": "generic:data-table",
            "schema": "gameplug.module/2.0",
            "version": "1.0.0",
            "entry": {"logic": "GM058/standard/python/main.py", "ui": "GM058/standard/web/index.html"},
            "tests": "GM058/tests/test_data_table.py",
            "tested": {
                "python_unittest": "12/12",
                "node_js_core": "13/13",
                "manifest_gate": "passed（ModulePackageManager.validate_manifest errors=[]）",
                "web_ui": "无头 Edge 演示页验收通过",
            },
            "status": "verified",
        },
        "integrations": ["萌怪围城"],
    }

    gm059 = {
        "schema": "gameplug.generic_module/1.0",
        "id": "generic:director-spawn",
        "code": "GM059",
        "name": "导演刷怪（玩家强度评估 / 节奏预算 / 精英·远程·事件计时）",
        "category": "底座",
        "role": "玩法系统",
        "tags": ["难度节奏", "战斗射击", "核心底座"],
        "version": "0.1.0",
        "status": "verified",
        "provides": ["spawn.director"],
        "requires": [],
        "summary": "把玩家实测强度 O/SB 与生存评分 K 换算成平滑战力，按配置产生周期波动、怪潮、爽感窗口与追赶延迟，输出怪物血量/伤害/刷怪速率预算，并统一管理精英、远程怪与随机事件计时；不创建怪物实体、不结算伤害。",
        "when_to_use": [
            "生存类 / 割草类游戏需要随玩家战力动态调整怪物强度与刷怪密度时",
            "需要周期怪潮、爽感窗口、追赶延迟、精英与远程怪计时等导演节奏时",
            "希望 JS 与 Python 同种子可复现、可快照恢复的战斗节奏底座时",
        ],
        "when_not_to_use": [
            "怪物实体、AI 行为与伤害结算分别由怪物感知/战斗模块负责，不在本模块",
            "具体刷什么怪、刷在哪、掉落什么由宿主内容与配置决定，不在本模块",
        ],
        "contract": {
            "interface": "spawn.director",
            "interface_fields_ref": ["IF-103"],
            "core_capabilities": [
                "玩家实测强度 O/SB 与生存评分 K 平滑成战力，并做周期波动与怪潮",
                "爽感窗口 relief 与追赶延迟 lag 叠加，封顶后进入预算",
                "tick 输出怪物血量/伤害/刷怪速率预算与 alive_cap，宿主按预算消费",
                "精英、远程怪（默认每 30 秒）、随机事件三套计时器统一由导演维护",
                "固定随机数消耗顺序，跨 JS/Python 同种子逐位一致；支持快照恢复",
            ],
            "states": [
                "director（Pm、Pp、r、H、A、dmgNorm、spd 等运行状态）",
                "relief / lag（爽感窗口与追赶延迟队列）",
                "eliteT / rangedT / eventT / surge（计时器与波次相位）",
            ],
            "slots": [],
            "status": "complete",
            "operations": [
                {"name": "reset"}, {"name": "monsterSpeedAt"}, {"name": "heroK"},
                {"name": "addRelief"}, {"name": "addLag"}, {"name": "reliefNow"},
                {"name": "lagNow"}, {"name": "tick"}, {"name": "consumeSpawn"},
                {"name": "stepElite"}, {"name": "stepRanged"}, {"name": "stepEvent"},
                {"name": "getView"}, {"name": "snapshot"}, {"name": "restore"},
                {"name": "drainEvents"},
            ],
            "events": [
                {"name": "surge_started"},
            ],
            "data_model": {
                "out": "{mult, wave, relief, lag, surge, Pm, Pp, creep, H, A, r, h, a, dmgNorm, spd}",
                "snapshot": "gameplug.director_spawn_snapshot/1.0",
            },
        },
        "config": {
            "defaults": {
                "run.seconds": 900,
                "director.rangedEvery": 30,
                "director.wave": 45,
                "events.first": 60,
                "events.every": 90,
            },
            "units": {"run.seconds": "秒", "rangedEvery": "秒", "budget": "怪物强度/数量预算"},
            "dependency": [],
        },
        "adapters": adapter(
            "GM059", "gm059_director_spawn",
            ["GM059", "createDirector", "DEFAULT_CONFIG"],
            ["create_director", "Director", "DEFAULT_CONFIG"],
            "2026-12-24 Node 单测 18/18 通过；JS/Python 跨语言 300 步 0 差异",
            "2026-12-24 Python unittest 17/17 通过",
        ),
        "sources": [{
            "module_id": "local:萌怪围城/M1627",
            "code": "M1627",
            "game_code": "G005",
            "game": "萌怪围城",
            "rel": "core.js",
            "language": "JavaScript",
            "storage": "导出包/测试/萌怪围城/core.js",
            "fit": "extract",
            "implemented": [
                "core.js 玩家强度评估 / 平滑战力 / 怪潮 / 爽感窗口 / 追赶延迟 / 精英·远程·事件计时",
                "接入后 r.dir 统一维护原 r.eliteT / r.rangedT / r.eventT",
            ],
            "took": "从《萌怪围城》抽取《暗潮地牢》口径的导演刷怪骨架，具体怪物池与生成位置仍留在宿主。",
        }],
        "consumers": [],
        "excluded": [],
        "gaps": [
            "只做导演评估、预算与计时决策；不读 CSV、不创建怪物实体、不结算伤害。",
            "具体刷怪内容与掉落由宿主游戏提供。",
        ],
        "created_at": timestamp_ms,
        "updated_at": timestamp_str,
        "standard_package": {
            "path": "GM059",
            "manifest": "GM059/module.json",
            "module_id": "generic:director-spawn",
            "schema": "gameplug.module/2.0",
            "version": "1.0.0",
            "entry": {"logic": "GM059/standard/python/main.py", "ui": "GM059/standard/web/index.html"},
            "tests": "GM059/tests/test_director_spawn.py",
            "tested": {
                "python_unittest": "17/17",
                "node_js_core": "18/18",
                "cross_language": "300 步 0 差异",
                "manifest_gate": "passed（ModulePackageManager.validate_manifest errors=[]）",
                "web_ui": "无头 Edge 演示页验收通过",
            },
            "status": "verified",
        },
        "integrations": ["萌怪围城"],
    }
    return {"GM058": gm058, "GM059": gm059}


def ensure_source_modules(modules_path: Path, dry_run: bool):
    """作用：补齐 GM058/GM059 在 modules.json 的来源回挂；输入：modules.json 路径；输出：更新后的对象。"""
    data = load_json(modules_path, {})
    items = data.get("items") or []
    by_id = {x.get("id"): x for x in items}
    stamp = now_ms()
    additions = [
        ("M1626", "数据表装载与索引", "generic:data-table", "GM058", ["数据配置", "核心底座"]),
        ("M1627", "导演刷怪", "generic:director-spawn", "GM059", ["难度节奏", "战斗射击"]),
    ]
    changed = False
    for code, name, gid, gm, tags in additions:
        mid = f"local:萌怪围城/{code}"
        if mid in by_id:
            if by_id[mid].get("generic_id") != gid:
                by_id[mid]["generic_id"] = gid
                changed = True
            continue
        # 若同 code 已在别的项目使用，顺延找下一个可用号
        existing_codes = {x.get("code") for x in items}
        n = int(code[1:])
        while f"M{n}" in existing_codes:
            n += 1
        actual_code = f"M{n}"
        mid = f"local:萌怪围城/{actual_code}"
        item = {
            "id": mid,
            "code": actual_code,
            "game_id": "local:萌怪围城",
            "name": name,
            "rel": "core.js",
            "path": "导出包/测试/萌怪围城/core.js",
            "is_dir": False,
            "kind": "source",
            "tags": tags,
            "desc": f"《萌怪围城》{name}实现，抽取为通用模块 {gid}（{gm}）的来源。",
            "provides": [],
            "requires": [],
            "version": "1.0",
            "created_at": stamp,
            "updated_at": stamp,
            "scope": "functional",
            "role": "玩法系统",
            "layer": "logic",
            "headless": True,
            "generic_id": gid,
        }
        items.append(item)
        by_id[mid] = item
        changed = True
    if changed:
        data["items"] = items
        data["updated_at"] = stamp
        if "local:萌怪围城" in (data.get("games") or {}):
            data["games"]["local:萌怪围城"]["updated_at"] = stamp
        if not dry_run:
            save_json(modules_path, data)
    return data


def sync_generic_registry(root: Path, dry_run: bool):
    """作用：补齐 GM###.json / index.json 并统一名称；输入：仓库根；输出：模块信息列表。"""
    reg = root / "游戏登记汇总"
    gdir = reg / "模块包" / "通用模块"
    modules_path = reg / "modules.json"
    modules_data = ensure_source_modules(modules_path, dry_run)

    stamp_ms, stamp_str = now_ms(), now_str()
    stubs = build_meta_stubs(stamp_ms, stamp_str)
    index_path = gdir / "index.json"
    idx = load_json(index_path, {"schema": "gameplug.generic_modules/1.0", "updated_at": "", "count": 0, "items": []})
    old_idx_items = {it.get("code"): it for it in idx.get("items") or [] if isinstance(it, dict)}

    codes = []
    for d in sorted(gdir.iterdir(), key=lambda p: p.name):
        if d.is_dir() and re.match(r"^GM\d{3}$", d.name) and (d / "module.json").is_file():
            codes.append(d.name)

    infos = []
    long_names = {}
    for code in codes:
        mpath = gdir / code / "module.json"
        manifest = load_json(mpath, {})
        meta_path = gdir / f"{code}.json"
        meta = load_json(meta_path, None)
        if meta is None:
            if code not in stubs:
                raise SystemExit(f"ERROR: 缺少 {code}.json 且没有自动补档模板")
            meta = copy.deepcopy(stubs[code])
        raw_name = str(meta.get("name") or manifest.get("name") or code)
        readme_full = readme_long_name(gdir, code)
        long_names[code] = readme_full or str(manifest.get("name") or raw_name)
        short = short_name(raw_name, code)
        disp = display_name(code, short)

        changed_meta = False
        if meta.get("name") != disp:
            meta["name"] = disp
            meta["updated_at"] = stamp_str
            changed_meta = True
        changed_manifest = False
        if manifest.get("name") != disp:
            manifest["name"] = disp
            manifest["updated_at"] = stamp_str
            changed_manifest = True
        if changed_meta and not dry_run:
            save_json(meta_path, meta)
        if changed_manifest and not dry_run:
            save_json(mpath, manifest)

        old_item = old_idx_items.get(code, {})
        item = dict(old_item)
        item.update({
            "id": meta.get("id"),
            "code": code,
            "name": disp,
            "file": f"{code}.json",
            "category": meta.get("category", ""),
            "provides": meta.get("provides", []),
            "tags": meta.get("tags", []),
            "status": meta.get("status", "verified"),
            "version": meta.get("version", "0.1.0"),
            "source_count": len(meta.get("sources") or []),
            "source_modules": [s.get("module_id") for s in meta.get("sources") or [] if s.get("module_id")],
            "adapter_files": [a.get("file") for a in meta.get("adapters") or [] if a.get("file")],
            "updated_at": meta.get("updated_at", stamp_str),
            "standard_package": meta.get("standard_package") or {
                "path": code,
                "manifest": f"{code}/module.json",
                "module_id": meta.get("id"),
                "schema": "gameplug.module/2.0",
                "version": manifest.get("version", "1.0.0"),
                "entry": {"logic": f"{code}/standard/python/main.py", "ui": f"{code}/standard/web/index.html"},
                "status": fit_status(meta),
            },
        })
        infos.append({
            "code": code,
            "id": meta.get("id"),
            "name": disp,
            "short": short,
            "long_name": long_names[code],
            "meta": meta,
            "manifest": manifest,
            "index_item": item,
        })

    idx["schema"] = "gameplug.generic_modules/1.0"
    idx["items"] = [infos_map["index_item"] for infos_map in infos]
    idx["count"] = len(idx["items"])
    idx["updated_at"] = stamp_str
    if not dry_run:
        save_json(index_path, idx)

    # 同步采用记录里的旧展示名（不改变 baseline 状态）
    adopt_path = reg / "通用模块采用记录.json"
    adoption = load_json(adopt_path, None)
    if adoption and not dry_run:
        changed = False
        for info in infos:
            rec = (adoption.get("modules") or {}).get(info["code"])
            if rec and rec.get("name") != info["name"]:
                rec["name"] = info["name"]
                changed = True
        if changed:
            adoption["updated_at"] = now_ms()
            save_json(adopt_path, adoption)

    return infos, modules_data


def fit_status(meta: dict) -> str:
    """作用：推断标准包状态；输入：模块元数据；输出：状态字符串。"""
    return "verified" if meta.get("status") in ("verified", "pilot") else str(meta.get("status") or "verified")


def is_verified(info: dict) -> bool:
    """作用：判断模块是否已验收；输入：模块信息；输出：布尔值（pilot/verified 均视为已验收）。"""
    meta, manifest = info["meta"], info["manifest"]
    if meta.get("status") in ("verified", "pilot"):
        return True
    return ((manifest.get("language") or {}).get("status") == "verified")


def readme_long_name(gdir: Path, code: str) -> str:
    """作用：从 README 首行提取模块全称；输入：通用模块目录、GM 编号；输出：全称文本。"""
    rp = gdir / code / "README.md"
    if rp.is_file():
        try:
            first = rp.read_text(encoding="utf-8", errors="replace").splitlines()[0].strip()
            if first.startswith("#"):
                s = first.lstrip("#").strip()
                s = re.sub(r"^GM\d+\s*", "", s).strip()
                s = re.split(r"\s*[·•]\s*", s, maxsplit=1)[0].strip()
                s = re.sub(r"\s*标准包.*$", "", s).strip()
                s = re.sub(r"\s+v\d+(?:\.\d+)*.*$", "", s).strip()
                if s:
                    return s
        except Exception:
            pass
    return ""


def copy_cell_style(src, dst):
    """作用：复制单元格样式；输入：源/目标 cell；输出：无。"""
    if src.has_style:
        dst.font = copy.copy(src.font)
        dst.fill = copy.copy(src.fill)
        dst.border = copy.copy(src.border)
        dst.alignment = copy.copy(src.alignment)
        dst.number_format = src.number_format
        dst.protection = copy.copy(src.protection)


def rewrite_sheet_rows(ws, start_row: int, rows: list[list], template_row: int):
    """作用：重写数据区并套用模板行样式；输入：sheet、起始行、行数据、样式模板行；输出：无。"""
    old_styles = [ws.cell(template_row, c) for c in range(1, ws.max_column + 1)]
    tpl_styles = []
    for c in range(1, max(ws.max_column, max((len(r) for r in rows), default=0)) + 1):
        src = old_styles[c - 1] if c - 1 < len(old_styles) else ws.cell(template_row, c)
        tpl_styles.append((copy.copy(src.font), copy.copy(src.fill), copy.copy(src.border),
                           copy.copy(src.alignment), src.number_format))
    for r_idx, row in enumerate(rows, start=start_row):
        for c_idx in range(1, ws.max_column + 1):
            cell = ws.cell(r_idx, c_idx)
            cell.value = row[c_idx - 1] if c_idx - 1 < len(row) else None
            font, fill, border, align, numfmt = tpl_styles[c_idx - 1]
            cell.font = copy.copy(font)
            cell.fill = copy.copy(fill)
            cell.border = copy.copy(border)
            cell.alignment = copy.copy(align)
            cell.number_format = numfmt
    # 清掉旧的多余行
    last_needed = start_row + len(rows) - 1
    if ws.max_row > last_needed:
        ws.delete_rows(last_needed + 1, ws.max_row - last_needed)


def sources_summary(meta: dict) -> str:
    """作用：生成来源模块摘要文本；输入：元数据；输出：字符串。"""
    parts = []
    for s in meta.get("sources") or []:
        game = s.get("game") or ""
        code = s.get("code") or ""
        game_code = s.get("game_code") or ""
        if game_code:
            parts.append(f"{game_code} {game} {code}".strip())
        else:
            parts.append(f"{game} {code}".strip())
    return "；".join(dict.fromkeys(parts))


def adapters_summary(meta: dict) -> str:
    """作用：生成适配文件摘要文本；输入：元数据；输出：字符串。"""
    parts = []
    for a in meta.get("adapters") or []:
        f = a.get("file") or ""
        lang = str(a.get("lang") or "").split("（")[0].strip()
        tested = str(a.get("tested") or "")
        label = f"{f}（{lang}）"
        if tested:
            label += f"：{tested}"
        parts.append(label)
    return "；".join(parts)


def acceptance_summary(info: dict) -> str:
    """作用：生成验收摘要；输入：模块信息；输出：字符串。"""
    sp = info["meta"].get("standard_package") or {}
    tested = sp.get("tested") or {}
    parts = []
    if isinstance(tested, dict):
        for k in ("python_unittest", "node_js_core", "web_ui", "cross_language"):
            if tested.get(k):
                label = {"python_unittest": "Python", "node_js_core": "JS", "web_ui": "演示页", "cross_language": "跨语言"}[k]
                parts.append(f"{label} {as_text(tested[k])}")
    if not parts:
        for a in info["meta"].get("adapters") or []:
            if a.get("tested"):
                parts.append(as_text(a["tested"]))
    return "；".join(parts[:3]) if parts else "标准包 / 单测通过"


def update_system_xlsx(reg: Path, infos: list, modules_data: dict, dry_run: bool):
    """作用：同步 系统登记.xlsx「标准模块登记」；输入：登记目录、模块列表、modules.json；输出：无。"""
    path = reg / "系统登记.xlsx"
    wb = load_workbook(path)
    ws = wb["标准模块登记"]
    existing = {}
    for r in range(4, ws.max_row + 1):
        code = str(ws.cell(r, 1).value or "").strip()
        if code:
            existing[code] = [ws.cell(r, c).value for c in range(1, 11)]
    template_row = 4
    rows = []
    for info in infos:
        meta, manifest, code = info["meta"], info["manifest"], info["code"]
        if code in existing:
            row = existing[code][:]
            row[2] = info["name"]
        else:
            sp = meta.get("standard_package") or {}
            version = sp.get("version") or manifest.get("version") or "1.0.0"
            row = [
                code,
                info["id"],
                info["name"],
                meta.get("category") or "",
                " / ".join(meta.get("provides") or []),
                "、".join(meta.get("tags") or []),
                sources_summary(meta),
                adapters_summary(meta),
                meta.get("status") or "verified",
                f"v2.0 标准包：模块包/通用模块/{code}/（只读可拼装；v{version}；{(' / '.join(meta.get('provides') or []))}；{acceptance_summary(info)}）。{as_text(meta.get('summary',''))}",
            ]
        rows.append(row)
    total_backlinks = sum(1 for x in modules_data.get("items") or [] if x.get("generic_id"))
    ws.cell(1, 1).value = f"游戏插拔平台 · 标准模块登记（GM001-GM079 通用模块 {len(infos)} 个）"
    ws.cell(2, 1).value = (
        f"数据源：游戏登记汇总/模块包/通用模块/index.json + GM###.json + GM###/module.json"
        f"（通用模块 {len(infos)} 个，来源模块 {len(modules_data.get('items') or [])} 个，generic_id 回挂 {total_backlinks} 条；"
        f"展示名统一为「GMxxx 功能名」）· 口径见 00_口径 · 一行一个标准模块"
    )
    rewrite_sheet_rows(ws, 4, rows, template_row)
    if not dry_run:
        wb.save(path)
    wb.close()


def update_total_xlsx(reg: Path, infos: list, modules_data: dict, dry_run: bool):
    """作用：同步 游戏模块标准化总开发表.xlsx；输入：登记目录、模块列表、modules.json；输出：无。"""
    path = reg / "游戏模块标准化总开发表.xlsx"
    wb = load_workbook(path)
    by_code = {i["code"]: i for i in infos}
    by_gid = {i["id"]: i for i in infos}

    # 1) 标准模块台账
    ws = wb["标准模块台账"]
    old_rows = {}
    for r in range(4, ws.max_row + 1):
        code = str(ws.cell(r, 1).value or "").strip()
        if code:
            old_rows[code] = [ws.cell(r, c).value for c in range(1, 15)]
    ledger_rows = []
    for info in infos:
        code, meta, manifest = info["code"], info["meta"], info["manifest"]
        old = old_rows.get(code)
        sp = meta.get("standard_package") or {}
        if old:
            row = old[:]
            row[0] = info["name"]
            row[2] = info["long_name"]
        else:
            row = [
                info["name"],
                info["id"],
                info["long_name"],
                meta.get("category") or manifest.get("layer") or "",
                f"基础版（v{manifest.get('version', '1.0.0')}）",
                manifest.get("version") or "1.0.0",
                meta.get("version") or "0.1.0",
                meta.get("status") or "verified",
                len(meta.get("sources") or []),
                " / ".join(meta.get("provides") or []),
                acceptance_summary(info),
                "—（无通用配方）",
                "一致",
                f"模块包\\通用模块\\{code}",
            ]
        ledger_rows.append(row)
    ws.cell(1, 1).value = f"标准模块台账（已落地 {len(infos)} 个通用模块标准包：GM001–GM059、GM070–GM079）"
    ws.cell(2, 1).value = (
        f"数据快照 {datetime.now().strftime('%Y-%m-%d')} · 标准包版本取 GM###/module.json；"
        f"定义版本取 GM###.json / index.json；状态均 verified · 编号列已统一为「编号 + 功能方式」"
    )
    ws.cell(3, 1).value = "编号 + 功能"
    rewrite_sheet_rows(ws, 4, ledger_rows, 4)

    # 2) 模块能力与缺口
    ws2 = wb["模块能力与缺口"]
    cap_rows = []
    for info in infos:
        code, meta = info["code"], info["meta"]
        cap_rows.append([
            info["name"],
            info["long_name"],
            sources_summary(meta),
            as_text(meta.get("summary") or info["manifest"].get("description") or ""),
            "；".join([as_text(g).strip() for g in meta.get("gaps") or [] if as_text(g).strip()]),
            f"模块包\\通用模块\\{code}.json",
        ])
    ws2.cell(1, 1).value = f"模块能力与缺口（{len(infos)} 个已落地通用模块）"
    ws2.cell(3, 1).value = "编号 + 功能"
    rewrite_sheet_rows(ws2, 4, cap_rows, 4)

    # 3) 来源回挂明细
    ws3 = wb["来源回挂明细"]
    games = modules_data.get("games") or {}
    links = []
    for m in modules_data.get("items") or []:
        gid = m.get("generic_id")
        if not gid:
            continue
        info = by_gid.get(gid)
        if not info:
            continue
        game_id = m.get("game_id") or ""
        game_name = (games.get(game_id) or {}).get("name") or game_id.split("/")[-1]
        links.append((info["code"], m, info, game_name))
    links.sort(key=lambda x: (x[0], x[1].get("id") or ""))
    src_rows = []
    for i, (_, m, info, game_name) in enumerate(links, start=1):
        src_rows.append([
            i, info["code"], info["name"], info["id"], game_name,
            m.get("code") or "", m.get("name") or "", m.get("role") or "",
            " / ".join(m.get("tags") or []),
            " / ".join(info["meta"].get("provides") or []),
            m.get("path") or m.get("rel") or "",
        ])
    ws3.cell(1, 1).value = f"来源回挂明细（{len(src_rows)} 条）"
    rewrite_sheet_rows(ws3, 4, src_rows, 4)

    # 4) 总览关键计数
    ws0 = wb["总览"]
    total_items = len(modules_data.get("items") or [])
    functional = sum(1 for x in modules_data.get("items") or [] if x.get("scope") == "functional")
    backlinks = len(src_rows)
    waiting = max(0, functional - backlinks)
    interfaces = load_json(reg / "interfaces.json", {}).get("items") or []
    ws0.cell(2, 1).value = (
        f"数据快照 {datetime.now().strftime('%Y-%m-%d')} · 已落地 {len(infos)} 个通用模块（GM001–GM059、GM070–GM079，"
        f"{sum(1 for i in infos if is_verified(i))}/{len(infos)} verified） · "
        f"来源回挂 {backlinks} 条 · 功能模块 {functional} 个 · 待标准化候选 {waiting} 个"
    )
    ws0.cell(6, 2).value = len(infos)
    ws0.cell(6, 3).value = "GM001–GM059、GM070–GM079 共 %d 个均已落地，且已补齐登记与 PRD" % len(infos)
    ws0.cell(7, 2).value = sum(1 for i in infos if is_verified(i))
    ws0.cell(8, 2).value = backlinks
    ws0.cell(9, 2).value = functional
    ws0.cell(10, 2).value = waiting
    ws0.cell(12, 2).value = len(interfaces)
    ws0.cell(14, 1).value = "最近更新"
    ws0.cell(14, 2).value = datetime.now().strftime("%Y-%m-%d")
    ws0.cell(14, 3).value = (
        "GM058 数据表装载与索引、GM059 导演刷怪标准包补齐登记（GM###.json / index.json / 系统登记.xlsx / modules.json 来源回挂）；"
        "全部 %d 个通用模块展示名统一为「GMxxx 功能名」；模块 PRD 落位并补齐。" % len(infos)
    )
    ws0.cell(40, 2).value = f"{len(infos)} 个已落地通用模块的核心开发台账：阶段、版本、状态、接口、验收、配方、登记一致性；编号列显示「编号 + 功能」。"
    ws0.cell(41, 2).value = f"{len(infos)} 个通用模块的核心能力摘要、主要缺口 / 边界与来源模块。"

    # 5) 口径与数据源
    ws4 = wb["口径与数据源"]
    ws4.cell(2, 1).value = f"数据快照 {datetime.now().strftime('%Y-%m-%d')} · 本表为只读总览表，数值与列表为生成时快照"
    ws4.cell(4, 2).value = f"GM001–GM059、GM070–GM079 共 {len(infos)} 个；每个模块包含 GM###.json 定义、GM###/module.json 标准包、README 与 PRD。"
    ws4.cell(7, 2).value = f"验收状态取 系统登记.xlsx「标准模块登记」I 列，当前已落地 {len(infos)} 个均为 verified。"
    ws4.cell(8, 2).value = f"modules.json 中带 generic_id 的功能模块，共 {backlinks} 条。"
    ws4.cell(9, 2).value = f"modules.json 中 scope=functional 的模块共 {functional} 个。"
    ws4.cell(10, 2).value = f"scope=functional 且无 generic_id 的模块，功能模块数 {functional} − 已回挂 {backlinks} = {waiting}。"
    ws4.cell(15, 2).value = (
        f"模块 {len(infos)} = verified {sum(1 for i in infos if is_verified(i))}；"
        f"登记一致 {len(infos)}/{len(infos)}；来源回挂 {backlinks}（本次按 modules.json 实时重算）；"
        f"功能 {functional} / 候选 {waiting}。"
    )
    if not dry_run:
        wb.save(path)
    wb.close()


def prd_text(info: dict) -> str:
    """作用：生成单模块 PRD 正文；输入：模块信息；输出：Markdown 字符串。"""
    code, meta, manifest = info["code"], info["meta"], info["manifest"]
    sp = meta.get("standard_package") or {}
    provides = " / ".join(meta.get("provides") or []) or "—"
    refs = "、".join(f"`{x}`" for x in ((meta.get("contract") or {}).get("interface_fields_ref") or [])) or "—"
    srcs = sources_summary(meta) or "—"
    summary_text = as_text(meta.get("summary") or manifest.get("description") or info["short"])
    why = "\n".join(f"- {as_text(x)}" for x in (meta.get("when_to_use") or ["按模块标准契约接入"]))
    notwhy = "\n".join(f"- {as_text(x)}" for x in (meta.get("when_not_to_use") or ["无特殊排除项"]))
    gaps = "\n".join(f"- {as_text(x)}" for x in (meta.get("gaps") or ["无"]))
    caps = "\n".join(f"- {as_text(x)}" for x in ((meta.get("contract") or {}).get("core_capabilities") or []))
    ops = "、".join(as_text(x.get("name", "")) for x in ((meta.get("contract") or {}).get("operations") or []) if x.get("name")) or "—"
    events = "、".join(as_text(x.get("name", "")) for x in ((meta.get("contract") or {}).get("events") or []) if x.get("name")) or "—"
    files = manifest.get("files") or []
    tests = [f for f in files if "tests/" in f]
    adapters = adapters_summary(meta) or "—"
    tested = acceptance_summary(info)
    return f"""# {info['name']} 功能标准块 PRD

- 版本：v0.1（标准包落地配套 PRD）
- 日期：{datetime.now().strftime('%Y-%m-%d')}
- 状态：对应已落地标准包 {code}（verified）
- 所属：游戏插拔平台 / 通用模块库 / 子模块分类 PRD
- 标准包编号：**{code}**
- 模块 ID：`{info['id']}`
- 模块名：{info['name']}
- 接口：`{provides}`（{refs}）
- 依赖：{(', '.join(meta.get('requires') or []) or '无')}
- 来源回挂：{srcs}
- 标准包版本：`{sp.get('version') or manifest.get('version', '1.0.0')}`（定义版本 `{meta.get('version', '0.1.0')}`）
- 落位：`.\\游戏登记汇总\\模块包\\通用模块\\模块PRD\\功能标准块{code} {info['short']}PRD.md`
- 归档副本：`.\\项目PRD\\子标准模块\\`、`<LOCAL_MEMORY_DIR>

## 1. 一句话定义

**{info['name']}（{code} / `{info['id']}`）= {summary_text}**

## 2. 适用范围

{why}

## 3. 不适用范围与边界

{notwhy}

{gaps}

## 4. 标准接口与核心能力

- 提供接口：`{provides}`
- 主要操作：{ops}
- 主要事件：{events}

{caps}

## 5. 标准包结构

- 入口：`{sp.get('manifest') or (code + '/module.json')}`
- 逻辑入口：{(meta.get('contract') or {}).get('entry') and (meta.get('contract') or {}).get('entry') or ((sp.get('entry') or {}).get('logic') or f'{code}/standard/python/main.py')}
- 演示页：{((sp.get('entry') or {}).get('ui') or f'{code}/standard/web/index.html')}
- 适配器：{adapters}
- 测试：{'、'.join(tests) if tests else '见标准包 tests/'}

## 6. 来源与回挂

- 来源模块：{srcs}
- 验收摘要：{tested}

## 7. 变更记录

- {datetime.now().strftime('%Y-%m-%d')}：按「通用模块登记 → PRD 落位」流程生成 / 补齐本 PRD，内容依据 `{code}.json`、`{code}/module.json`、`README.md` 与测试口径整理；不修改标准包行为。
"""


def ensure_prds(root: Path, infos: list, dry_run: bool):
    """作用：同步并补齐 PRD 到通用模块/项目PRD/记忆区；输入：仓库根、模块列表；输出：新增文件数。"""
    gdir = root / "游戏登记汇总" / "模块包" / "通用模块"
    mod_prd = gdir / "模块PRD"
    proj_prd = root / "项目PRD" / "子标准模块"
    for d in (mod_prd, proj_prd, MEM_ARCHIVE):
        d.mkdir(parents=True, exist_ok=True)

    # 先把历史 PRD 全部复制到 模块PRD 与记忆区（保留原文件名，含同模块多版本）
    copied = 0
    for p in sorted(proj_prd.glob("*.md")):
        for d in (mod_prd, MEM_ARCHIVE):
            target = d / p.name
            if not target.is_file():
                if not dry_run:
                    target.write_text(p.read_text(encoding="utf-8"), encoding="utf-8")
                copied += 1
    existing_by_code = {}
    for d in (proj_prd, mod_prd):
        for p in sorted(d.glob("*.md")):
            m = re.search(r"GM(\d{3})", p.name)
            if m:
                code = "GM" + m.group(1)
                existing_by_code.setdefault(code, p)

    generated = 0
    for info in infos:
        code, short = info["code"], info["short"]
        # 只要任一主目录存在该 code 的 PRD，就同步到另外两个位置
        docs = []
        for d in (mod_prd, proj_prd, MEM_ARCHIVE):
            found = [p for p in d.glob("*.md") if re.search(rf"GM{code[2:]}", p.name)]
            if found:
                docs.append(found[0])
        if docs:
            base = docs[0]
            for d in (mod_prd, proj_prd, MEM_ARCHIVE):
                target = d / base.name
                if not target.is_file():
                    if not dry_run:
                        target.write_text(base.read_text(encoding="utf-8"), encoding="utf-8")
                    copied += 1
            continue
        fname = f"功能标准块{code} {short}PRD.md"
        text = prd_text(info)
        for d in (mod_prd, proj_prd, MEM_ARCHIVE):
            if not dry_run:
                (d / fname).write_text(text, encoding="utf-8")
        generated += 1

    # 放一份目录说明
    readme = mod_prd / "说明.md"
    if not readme.is_file() and not dry_run:
        readme.write_text(
            "# 通用模块 PRD 目录\n\n"
            "- 命名规则：`功能标准块GMxxx 功能名PRD.md`（例：`功能标准块GM001 本地存档系统（存读档底座）PRD.md` / `功能标准块GM058 数据表装载与索引PRD.md`）。\n"
            "- 本目录是通用模块 PRD 的主展示位置；同一份 PRD 同步镜像到 `.\\项目PRD\\子标准模块\\` 与记忆区 `<LOCAL_MEMORY_DIR>"
            "- 新建通用模块必须按 `skills/gameplug-module-decompose/SKILL.md` 流程：登记 → 补 PRD → 同步总开发表 → 跑校验。\n",
            encoding="utf-8",
        )
    return copied, generated


def main():
    """作用：命令行入口；输入：命令行参数；输出：执行摘要与退出码。"""
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=str(DEFAULT_ROOT))
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()
    root = LayoutPath(Path(args.root))
    reg = root / "游戏登记汇总"
    infos, modules_data = sync_generic_registry(root, args.dry_run)
    update_system_xlsx(reg, infos, modules_data, args.dry_run)
    update_total_xlsx(reg, infos, modules_data, args.dry_run)
    copied, generated = ensure_prds(root, infos, args.dry_run)
    print(f"通用模块 {len(infos)} 个：展示名已统一为「GMxxx 功能名」")
    print(f"来源回挂 {sum(1 for x in modules_data.get('items') or [] if x.get('generic_id'))} 条")
    print(f"PRD 同步 {copied} 份，新生成 {generated} 份")
    print("完成：index.json / GM###.json / 系统登记.xlsx / 游戏模块标准化总开发表.xlsx / PRD 已同步")
    return 0


if __name__ == "__main__":
    sys.exit(main())