# -*- coding: utf-8 -*-
"""
游戏插拔平台 · 数据标准化统一执行入口（CLI）

平台「重新标准化 / 导出 CSV」按钮与 Skill 共用这里调用的同一套引擎函数：
  - server.normalize_game(code)       按 normalize_configs/<code>.json 跑全量标准化，写 JSON + 报告 + CSV
  - server.export_normalized_csv(code) 只把已有标准 JSON 一键导出为 CSV

用法（在任意目录执行即可，脚本会按自身位置定位项目根）：
  python normalize_cli.py run --code G001
  python normalize_cli.py run --all --json
  python normalize_cli.py export-csv --code G001
  python normalize_cli.py status --code G001
  python normalize_cli.py configs
"""
import argparse
import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

try:
    import server  # noqa: E402  统一引擎所在模块
except Exception:  # 中文结构布局
    import 服务端 as server  # noqa: E402


def _config_codes():
    return [c.get("code") for c in server.NormalizeConfigDB.list() if c.get("code")]


def _summarize(code, data):
    tables = data.get("tables") or []
    rows = errors = warnings = infos = 0
    table_items = []
    csv_folder = ""
    for t in tables:
        n = t.get("normalized") or {}
        r = t.get("report") or {}
        s = r.get("summary") or {}
        cnt = len(n.get("items") or [])
        rows += cnt
        errors += s.get("errors") or 0
        warnings += s.get("warnings") or 0
        infos += s.get("infos") or 0
        csv_file = (n.get("csv") or {}).get("file") or ""
        if csv_file and not csv_folder:
            csv_folder = str(Path(csv_file).parent).replace("\\", "/")
        table_items.append({
            "table": t.get("table"),
            "rows": cnt,
            "errors": s.get("errors") or 0,
            "warnings": s.get("warnings") or 0,
            "infos": s.get("infos") or 0,
            "csv": csv_file,
        })
    cfg = data.get("config") or {}
    name = ""
    if tables:
        name = (tables[0].get("normalized") or {}).get("name") or ""
    return {
        "ok": bool(cfg.get("loaded")) and bool(tables) and errors == 0,
        "code": code,
        "project": name or code,
        "tables": len(tables),
        "rows": rows,
        "errors": errors,
        "warnings": warnings,
        "infos": infos,
        "csv_folder": csv_folder,
        "config_loaded": bool(cfg.get("loaded")),
        "table_details": table_items,
    }


def cmd_run(args):
    codes = [args.code] if args.code else (_config_codes() if args.all else ["G001"])
    if not codes:
        raise SystemExit("没有可执行的清洗配置（normalize_configs/*.json 为空）")
    results = []
    for code in codes:
        data = server.normalize_game(code)
        results.append(_summarize(code, data))
    if len(results) == 1 and not args.all:
        out = {"command": "run", **results[0]}
    else:
        out = {"command": "run", "ok": all(r["ok"] for r in results), "items": results}
    return out


def cmd_export_csv(args):
    codes = [args.code] if args.code else (_config_codes() if args.all else ["G001"])
    if not codes:
        raise SystemExit("没有可导出的清洗配置（normalize_configs/*.json 为空）")
    items = []
    for code in codes:
        r = server.export_normalized_csv(code)
        items.append(r)
    if len(items) == 1 and not args.all:
        out = {"command": "export-csv", **items[0]}
    else:
        out = {"command": "export-csv", "ok": all(x.get("ok") for x in items), "items": items}
    return out


def cmd_status(args):
    code = args.code or "G001"
    data = server.NormalizeDB.load(code)
    out = {"command": "status", **_summarize(code, data)}
    return out


def cmd_configs(_args):
    items = server.NormalizeConfigDB.list()
    return {"command": "configs", "ok": True, "items": items}


def _print_text(out):
    cmd = out.get("command")
    if cmd == "configs":
        items = out.get("items") or []
        if not items:
            print("暂无清洗配置")
        for it in items:
            print("%s  %s  %s 表" % (it.get("code"), it.get("name") or "", it.get("tables") or 0))
        return
    if "items" in out:
        for it in out["items"]:
            _print_one(cmd, it)
        return
    _print_one(cmd, out)


def _print_one(cmd, it):
    code = it.get("code") or ""
    if cmd == "status":
        print("%s %s：%s 张表 / %s 行 / %s 错误 / %s 警告 / %s 提示%s" % (
            code, it.get("project") or "", it.get("tables", 0), it.get("rows", 0),
            it.get("errors", 0), it.get("warnings", 0), it.get("infos", 0),
            (" / CSV：" + it.get("csv_folder")) if it.get("csv_folder") else ""))
        return
    if cmd == "run":
        print("%s %s：已重新标准化 → %s 张表 / %s 行 / %s 错误 / %s 警告 / %s 提示%s" % (
            code, it.get("project") or "", it.get("tables", 0), it.get("rows", 0),
            it.get("errors", 0), it.get("warnings", 0), it.get("infos", 0),
            (" / CSV：" + it.get("csv_folder")) if it.get("csv_folder") else ""))
        for td in it.get("table_details") or []:
            print("  - %s: %s 行 (E%s/W%s/I%s) %s" % (
                td.get("table"), td.get("rows"), td.get("errors"), td.get("warnings"), td.get("infos"), td.get("csv") or ""))
        return
    if cmd == "export-csv":
        print("%s %s：已导出 %s 张表 / %s 行 → %s" % (
            code, it.get("project") or "", it.get("tables", 0), it.get("rows", 0), it.get("folder") or ""))
        return
    print(json.dumps(it, ensure_ascii=False, indent=2))


def build_parser():
    p = argparse.ArgumentParser(description="游戏插拔平台 · 数据标准化统一执行入口（与平台按钮共用同一套引擎）")
    p.add_argument("--json", action="store_true", help="输出机器可读 JSON")
    sub = p.add_subparsers(dest="cmd", required=True)

    pr = sub.add_parser("run", help="按清洗配置重新标准化并写出 JSON/报告/CSV")
    pr.add_argument("--code", default="", help="项目编号，如 G001")
    pr.add_argument("--all", action="store_true", help="跑 normalize_configs 下所有项目")
    pr.add_argument("--json", action="store_true", help="输出 JSON")
    pr.set_defaults(func=cmd_run)

    pe = sub.add_parser("export-csv", help="只把已有标准化 JSON 一键导出为 CSV")
    pe.add_argument("--code", default="", help="项目编号，如 G001")
    pe.add_argument("--all", action="store_true", help="导出所有已配置项目")
    pe.add_argument("--json", action="store_true", help="输出 JSON")
    pe.set_defaults(func=cmd_export_csv)

    ps = sub.add_parser("status", help="查看某项目标准化状态（不写文件）")
    ps.add_argument("--code", default="G001", help="项目编号，默认 G001")
    ps.add_argument("--json", action="store_true", help="输出 JSON")
    ps.set_defaults(func=cmd_status)

    pc = sub.add_parser("configs", help="列出所有清洗配置")
    pc.add_argument("--json", action="store_true", help="输出 JSON")
    pc.set_defaults(func=cmd_configs)
    return p


def main():
    parser = build_parser()
    args = parser.parse_args()
    t0 = time.time()
    try:
        out = args.func(args)
    except Exception as e:
        if getattr(args, "json", False):
            print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        else:
            print("失败：" + str(e))
        return 1
    out["elapsed_ms"] = int((time.time() - t0) * 1000)
    if getattr(args, "json", False):
        print(json.dumps(out, ensure_ascii=False, indent=2))
    else:
        _print_text(out)
    # 只有运行/检查类命令在存在错误时返回非零；configs/export-csv 成功即 0
    if out.get("ok") is False:
        return 1
    if "items" in out and any(it.get("ok") is False for it in out["items"] if isinstance(it, dict)):
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())