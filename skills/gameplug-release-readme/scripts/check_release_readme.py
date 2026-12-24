#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""检查发布构建 README 是否泄露未勾选功能 / 插件 / 项目名。

优先调用 `release_builder._validate_release_readme()`（与「制作 README」共用同一套硬校验）；
无法导入 release_builder 时退回基础文本检查。

用法：
    python skills/gameplug-release-readme/scripts/check_release_readme.py [--root 仓库根] [--json]
退出码：0 = 通过；1 = 发现违规。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

_RAW_ROOT = Path(__file__).resolve().parents[3]
if str(_RAW_ROOT) not in sys.path:
    sys.path.insert(0, str(_RAW_ROOT))
try:
    from path_layout import LayoutPath
except Exception:  # 中文结构布局
    from 路径布局 import LayoutPath


def find_root(arg: str) -> Path:
    if arg:
        return LayoutPath(Path(arg).expanduser().resolve())
    # skills/gameplug-release-readme/scripts/check_release_readme.py -> 仓库根
    return LayoutPath(Path(__file__).resolve().parents[3])


def load_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def library_project_names(root: Path) -> list[str]:
    data = load_json(root / "game-registry" / "library.json", {})
    fav = data.get("favorites") if isinstance(data, dict) else None
    items = list(fav.values()) if isinstance(fav, dict) else (fav if isinstance(fav, list) else [])
    names = set()
    for it in items:
        if not isinstance(it, dict):
            continue
        for key in ("name", "title"):
            n = str(it.get(key) or "").strip()
            if len(n) < 2:
                continue
            if not re.search(r"[\u4e00-\u9fff]", n) and len(n) < 5:
                continue
            names.add(n)
    return sorted(names, key=len, reverse=True)


def fallback_check(text: str, cfg: dict, root: Path) -> list[str]:
    errors: list[str] = []
    if not text.strip():
        return ["README 为空"]
    if "本版本未包含" in text:
        errors.append("出现禁用段「本版本未包含」")
    for term in ("发布构建", "Release Build"):
        if term in text:
            errors.append("出现禁止写入 README 的功能名：%s" % term)
    if "## Features Included in This Release" not in text:
        errors.append("缺少英文版（未找到 Features Included in This Release）")
    if "个人工作台" in text and ("Personal Workbench" not in text or "cow and horse" not in text):
        errors.append("缺少个人工作台的英文版本，或英文版未保留口令 cow and horse")
    en_part = text.split("\n---\n", 1)[0] if "\n---\n" in text else text
    if re.search(r"[\u4e00-\u9fff]", en_part):
        errors.append("英文版出现中文字样")
    for n in (cfg.get("disabled_names") or []):
        n = str(n or "").strip()
        if n and n in text:
            errors.append("出现未包含功能名：%s" % n)
    if "《" in text or "》" in text:
        errors.append("出现《》书名号游戏标题引用")
    allowed = [str(p.get("name") or "").strip() for p in (cfg.get("projects") or []) if isinstance(p, dict)]
    for n in library_project_names(root):
        if any(n in a or a in n for a in allowed if a):
            continue
        if n in text:
            errors.append("出现未勾选项目名：%s" % n)
    return errors


def check(root: Path) -> dict:
    readme_file = root / "about-github" / "release-config" / "release-README.md"
    cfg_file = root / "about-github" / "release-config" / "release-manifest.json"
    if not readme_file.is_file():
        return {"ok": False, "file": str(readme_file), "errors": ["缺少发布README.md，请先制作 README"]}
    text = readme_file.read_text(encoding="utf-8")
    cfg = load_json(cfg_file, {})
    if not isinstance(cfg, dict):
        cfg = {}
    checker = "release_builder._validate_release_readme"
    try:
        if str(root) not in sys.path:
            sys.path.insert(0, str(root))
        try:
            import release_builder as rb
        except Exception:  # 中文结构布局
            import 发布构建 as rb
        errors = rb._validate_release_readme(text, cfg)
    except Exception:
        checker = "fallback"
        errors = fallback_check(text, cfg, root)
    return {
        "ok": not errors,
        "file": str(readme_file),
        "bytes": len(text.encode("utf-8")),
        "checker": checker,
        "errors": errors,
    }


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="检查发布 README 是否泄露未勾选功能 / 插件 / 项目名")
    parser.add_argument("--root", default="", help="仓库根目录（默认自动定位）")
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    args = parser.parse_args()
    root = find_root(args.root)
    report = check(root)
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    elif report["ok"]:
        print("PASS：发布 README 检查通过（%s，%d 字节，checker=%s）" % (
            report["file"], report.get("bytes", 0), report.get("checker", "")))
    else:
        print("FAIL：发布 README 检查未通过（%s）" % report["file"])
        for e in report["errors"]:
            print(" - %s" % e)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    raise SystemExit(main())