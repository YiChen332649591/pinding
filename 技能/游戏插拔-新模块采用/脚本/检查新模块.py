#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""检查新增通用模块（GMxxx）并维护「新模块 -> 最近关心项目」采用记录。

作用：把通用模块库里尚未通知过的新标准模块找出来，同时列出最近活跃的项目候选，
      供 AI 按 gameplug-new-module-adoption 技能向项目提问是否接入，并在发布构建时核对勾选项。
输入：--root 仓库根（默认仓库根或 GAMEPLUG_ROOT）、--json、--init-baseline、--record 参数。
输出：终端文本或 JSON；--init-baseline / --record 会写 游戏登记汇总/通用模块采用记录.json。
"""

from __future__ import annotations

import argparse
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


LEDGER_REL = Path("游戏登记汇总") / "通用模块采用记录.json"
MODULE_ROOT_REL = Path("游戏登记汇总") / "模块包" / "通用模块"
MAINT_REL = Path("维护数据") / "维护项目.json"
VERSION_REL = Path("维护数据") / "版本库"
PROJECT_SCAN_ROOTS = ("导出包", "游戏库")
ENTRY_HINTS = ("index.html", "web/index.html", ".gameplug/module_manifest.json", "app_manifest.json")
VALID_STATUSES = ("asked", "adopted", "declined", "deferred", "bundled_only")


def default_root() -> Path:
    env = os.environ.get("GAMEPLUG_ROOT", "").strip()
    if env:
        return LayoutPath(Path(env))
    # skills/gameplug-new-module-adoption/scripts/check_new_modules.py -> 仓库根
    return LayoutPath(Path(__file__).resolve().parents[3])


def read_json(path: Path, default):
    if not path.is_file():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def now_ms() -> int:
    return int(time.time() * 1000)


def fmt_ts(ms) -> str:
    if not ms:
        return "-"
    try:
        return datetime.fromtimestamp(ms / 1000.0).astimezone().strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return str(ms)


def safe_name(raw: str) -> str:
    return re.sub(r"[^0-9A-Za-z\u4e00-\u9fff._-]+", "_", str(raw or "").strip()) or "project"


def discover_modules(root: Path) -> tuple[list[dict], list[dict], list[dict]]:
    """返回（可发布标准模块列表, 缺 module.json 的索引条目, 未进 index.json 的标准包）。"""
    mod_root = root / MODULE_ROOT_REL
    index = read_json(mod_root / "index.json", {})
    indexed: dict[str, dict] = {}
    for item in index.get("items") or []:
        if not isinstance(item, dict):
            continue
        code = str(item.get("code") or "").strip().upper()
        if not re.match(r"^GM\d+$", code):
            continue
        indexed[code] = item

    found: dict[str, dict] = {}
    # 1) 标准包目录：以实际存在 module.json 为「发布页可见」的硬条件（同 release_builder）
    if mod_root.is_dir():
        for d in sorted(mod_root.iterdir(), key=lambda p: p.name):
            if not d.is_dir() or not re.match(r"^GM\d+$", d.name):
                continue
            code = d.name.upper()
            mj = d / "module.json"
            if not mj.is_file():
                continue
            manifest = read_json(mj, {})
            if not isinstance(manifest, dict):
                manifest = {}
            meta = read_json(mod_root / (d.name + ".json"), {})
            if not isinstance(meta, dict):
                meta = {}
            idx_item = indexed.get(code, {})
            contract = manifest.get("contract") if isinstance(manifest.get("contract"), dict) else {}
            provides = meta.get("provides") or contract.get("provides") or idx_item.get("provides") or []
            requires = contract.get("requires") or meta.get("requires") or []
            tags = meta.get("tags") or manifest.get("tags") or idx_item.get("tags") or []
            found[code] = {
                "code": code,
                "id": str(manifest.get("id") or meta.get("id") or idx_item.get("id") or code),
                "name": str(manifest.get("name") or meta.get("name") or idx_item.get("name") or code).strip(),
                "version": str(manifest.get("version") or meta.get("version") or idx_item.get("version") or "").strip(),
                "desc": re.sub(r"\s+", " ", str(meta.get("summary") or manifest.get("description") or idx_item.get("description") or "")).strip(),
                "tags": [str(x) for x in tags if str(x).strip()],
                "provides": [str(x) for x in provides if str(x).strip()],
                "requires": [str(x) for x in requires if str(x).strip()],
                "source": d.relative_to(root).as_posix(),
                "in_index": code in indexed,
                "release_visible": True,
            }

    incomplete: list[dict] = []
    unindexed: list[dict] = []
    for code, item in sorted(indexed.items()):
        if code in found:
            continue
        incomplete.append({
            "code": code,
            "name": str(item.get("name") or code),
            "reason": "已进 index.json 但缺 GM###/module.json，发布构建的标准块勾选列表里暂不显示",
        })
    for code, m in sorted(found.items()):
        if not m["in_index"]:
            unindexed.append({
                "code": code,
                "name": m["name"],
                "reason": "已有 module.json（发布页可见）但未进 index.json；补齐索引与登记前不算正式新模块，不提前问项目",
            })
    return [found[k] for k in sorted(found)], incomplete, unindexed


def _mtime(path: Path) -> int:
    try:
        return int(path.stat().st_mtime * 1000)
    except OSError:
        return 0


def _project_last_touched(root: Path, project_id: str, project_root: Path) -> tuple[int, str]:
    version_dir = root / VERSION_REL / safe_name(project_id)
    version_m = _mtime(version_dir)
    entry_m = max((_mtime(project_root / rel) for rel in ENTRY_HINTS if (project_root / rel).is_file()), default=0)
    folder_m = _mtime(project_root)
    candidates = [
        (version_m, "维护版本最新"),
        (entry_m, "入口/清单最近修改"),
        (folder_m, "目录最近变动"),
    ]
    ts, reason = max(candidates, key=lambda x: x[0])
    return ts, reason


def recent_projects(root: Path, limit: int = 5) -> list[dict]:
    """最近关心的项目候选：优先维护注册表（含版本库时间），再补扫导出包/游戏库。"""
    out: dict[str, dict] = {}
    maint = read_json(root / MAINT_REL, {})
    for p in maint.get("projects") or []:
        if not isinstance(p, dict):
            continue
        raw_root = str(p.get("root") or "").strip().replace("\\", "/")
        if not raw_root:
            continue
        pdir = root / raw_root
        if not pdir.is_dir():
            continue
        pid = str(p.get("id") or raw_root)
        ts, reason = _project_last_touched(root, pid, pdir)
        out[pid] = {
            "id": pid,
            "name": str(p.get("name") or pdir.name),
            "root": raw_root,
            "last_touched": ts,
            "last_touched_text": fmt_ts(ts),
            "reason": reason,
            "registered": True,
        }

    for base_name in PROJECT_SCAN_ROOTS:
        base = root / base_name
        if not base.is_dir():
            continue
        for child in sorted(base.iterdir(), key=lambda x: x.name):
            if not child.is_dir() or child.name.startswith((".", "_")):
                continue
            has_entry = any((child / rel).is_file() for rel in ("index.html", "web/index.html"))
            has_recipe = any((child / rel).is_file() for rel in (".gameplug/applied_recipe.json", "app_manifest.json"))
            if not (has_entry or has_recipe):
                continue
            rel_root = child.relative_to(root).as_posix()
            if any(v["root"].lower() == rel_root.lower() for v in out.values()):
                continue
            pid = "local:" + child.name
            ts, reason = _project_last_touched(root, pid, child)
            out[pid] = {
                "id": pid,
                "name": child.name,
                "root": rel_root,
                "last_touched": ts,
                "last_touched_text": fmt_ts(ts),
                "reason": reason,
                "registered": False,
            }
    return sorted(out.values(), key=lambda x: (-x["last_touched"], x["name"]))[:limit]


def load_ledger(path: Path) -> dict:
    data = read_json(path, {})
    if not isinstance(data, dict):
        data = {}
    data.setdefault("schema", "gameplug.generic_module_adoption/1.0")
    if not isinstance(data.get("modules"), dict):
        data["modules"] = {}
    if not isinstance(data.get("decisions"), dict):
        data["decisions"] = {}
    return data


def cmd_init_baseline(ledger_path: Path, modules: list[dict]) -> dict:
    ledger = load_ledger(ledger_path)
    ts = now_ms()
    for m in modules:
        if m["code"] in ledger["modules"]:
            continue
        ledger["modules"][m["code"]] = {
            "first_seen_at": ts,
            "notified_at": ts,
            "baseline": True,
            "name": m["name"],
            "version": m["version"],
        }
    ledger["updated_at"] = ts
    write_json(ledger_path, ledger)
    return ledger


def cmd_record(ledger_path: Path, modules_by_code: dict[str, dict], args) -> dict:
    code = str(args.record or "").strip().upper()
    if not re.match(r"^GM\d+$", code):
        raise SystemExit("--record 需要 GM### 形式的模块编号")
    if args.status not in VALID_STATUSES:
        raise SystemExit("--status 必须是：" + " / ".join(VALID_STATUSES))
    if not str(args.project_id or "").strip():
        raise SystemExit("--record 需要同时给 --project-id")

    ledger = load_ledger(ledger_path)
    ts = now_ms()
    mod = modules_by_code.get(code)
    if code not in ledger["modules"]:
        ledger["modules"][code] = {
            "first_seen_at": ts,
            "notified_at": None,
            "baseline": False,
            "name": (mod or {}).get("name", code),
            "version": (mod or {}).get("version", ""),
        }
    if args.status != "asked":
        ledger["modules"][code]["notified_at"] = ledger["modules"][code].get("notified_at") or ts
    else:
        ledger["modules"][code]["notified_at"] = ledger["modules"][code].get("notified_at") or ts

    pid = str(args.project_id).strip()
    key = code + "|" + pid
    prev = ledger["decisions"].get(key) if isinstance(ledger["decisions"].get(key), dict) else {}
    rec = {
        "module": code,
        "project_id": pid,
        "project_name": str(args.project_name or prev.get("project_name") or pid),
        "project_root": str(args.project_root or prev.get("project_root") or "").replace("\\", "/"),
        "status": args.status,
        "asked_at": prev.get("asked_at") or ts,
        "decided_at": prev.get("decided_at"),
        "note": str(args.note or ""),
        "updated_at": ts,
    }
    if args.status != "asked":
        rec["decided_at"] = ts
    ledger["decisions"][key] = rec
    ledger["updated_at"] = ts
    write_json(ledger_path, ledger)
    return ledger


def build_report(root: Path, ledger: dict, modules: list[dict], incomplete: list[dict], unindexed: list[dict], limit: int) -> dict:
    new_modules = [m for m in modules if m["in_index"] and m["release_visible"] and m["code"] not in ledger["modules"]]
    return {
        "root": str(root),
        "ledger": LEDGER_REL.as_posix(),
        "total_release_visible": len(modules),
        "new_modules": new_modules,
        "incomplete": incomplete,
        "unindexed": unindexed,
        "recent_projects": recent_projects(root, limit=limit),
    }


def print_report(report: dict) -> None:
    print("仓库根：%s" % report["root"])
    print("可发布标准块（GM###/module.json 存在）：%d 个" % report["total_release_visible"])
    new = report["new_modules"]
    if not new:
        print("新增通用模块：无（都已登记在采用记录里）")
    else:
        print("新增通用模块（尚未通知项目）：%d 个" % len(new))
        for m in new:
            provides = "、".join(m.get("provides") or []) or "未声明"
            print("- %s %s v%s" % (m["code"], m["name"], m.get("version") or "?"))
            print("  接口：%s" % provides)
            print("  发布页标准块勾选可见：%s；index.json：%s" % ("是" if m["release_visible"] else "否", "是" if m["in_index"] else "否"))
            if m.get("desc"):
                desc = m["desc"]
                print("  说明：%s" % (desc[:150] + ("…" if len(desc) > 150 else "")))
    if report["incomplete"]:
        print("待补齐的标准包（不当作正式新模块）：")
        for it in report["incomplete"]:
            print("- %s %s：%s" % (it["code"], it["name"], it["reason"]))
    if report.get("unindexed"):
        print("未完成登记的预置标准包（不当作正式新模块，不要提前问项目）：")
        for it in report["unindexed"]:
            print("- %s %s：%s" % (it["code"], it["name"], it["reason"]))
    print("最近关心项目候选（对话上下文优先，以下是文件时间兜底）：")
    for i, p in enumerate(report["recent_projects"], 1):
        print("%d. %s（%s）根目录：%s；最近活动：%s（%s）" % (
            i, p["name"], p["id"], p["root"], p["last_touched_text"], p["reason"]))
    if new:
        print("下一步：按 SKILL.md 只向最近关心的那 1 个项目发问，等待用户答「用 / 不用 / 以后再说」，再用 --record 记账。")


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="检查新增通用模块与最近关心项目，维护采用记录")
    parser.add_argument("--root", default="", help="仓库根目录（默认自动定位或 GAMEPLUG_ROOT）")
    parser.add_argument("--ledger", default="", help="采用记录 JSON 路径（默认 游戏登记汇总/通用模块采用记录.json）")
    parser.add_argument("--limit", type=int, default=5, help="最近项目候选个数，默认 5")
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    parser.add_argument("--init-baseline", action="store_true", help="把当前所有可发布标准块记为已见基线（不产生新模块通知）")
    parser.add_argument("--record", default="", help="记录某个新模块给某个项目的结论，模块编号如 GM076")
    parser.add_argument("--project-id", default="", help="配合 --record：项目 ID，如 local:萌怪围城")
    parser.add_argument("--project-name", default="", help="配合 --record：项目名")
    parser.add_argument("--project-root", default="", help="配合 --record：项目根相对路径")
    parser.add_argument("--status", default="", help="配合 --record：" + " / ".join(VALID_STATUSES))
    parser.add_argument("--note", default="", help="配合 --record：备注")
    args = parser.parse_args()

    root = LayoutPath(Path(args.root).expanduser().resolve()) if args.root else default_root().resolve()
    if not root.is_dir():
        print("仓库根不存在：%s" % root, file=sys.stderr)
        return 1
    ledger_path = Path(args.ledger).expanduser().resolve() if args.ledger else (root / LEDGER_REL)
    modules, incomplete, unindexed = discover_modules(root)
    modules_by_code = {m["code"]: m for m in modules}

    if args.init_baseline:
        cmd_init_baseline(ledger_path, modules)
        if not args.json:
            print("已写入基线：%s（%d 个可发布标准块）" % (ledger_path, len(modules)))
        else:
            print(json.dumps({"ok": True, "ledger": str(ledger_path), "baseline_modules": len(modules)}, ensure_ascii=False, indent=2))
        return 0

    if args.record:
        cmd_record(ledger_path, modules_by_code, args)
        if not args.json:
            print("已记录：%s / %s -> %s" % (args.record.upper(), args.project_id, args.status))
        else:
            print(json.dumps({"ok": True, "module": args.record.upper(), "project_id": args.project_id, "status": args.status}, ensure_ascii=False, indent=2))
        return 0

    ledger = load_ledger(ledger_path)
    report = build_report(root, ledger, modules, incomplete, unindexed, max(1, args.limit))
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_report(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())