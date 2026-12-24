# -*- coding: utf-8 -*-
"""工程结构一键改名：中文结构 <-> 英文结构（只改映射清单内的结构目录与固定结构文件）。"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

try:
    from path_layout import entries, PROTECTED_NAMES  # noqa: E402
except Exception:  # 中文结构布局
    from 路径布局 import entries, PROTECTED_NAMES  # noqa: E402

SITE_DYNAMIC = {
    "目录.json": "catalog.json",
    "下载记录.json": "download-records.json",
}
RELEASE_DYNAMIC_FILES = {
    "清单.json": "index.json",
}


def _rel(path: Path) -> str:
    try:
        return path.relative_to(ROOT).as_posix()
    except Exception:
        return str(path)


def _rename_one(src: Path, dst: Path, renamed: list, skipped: list, conflicts: list, errors: list):
    """同一父目录下的单个改名：目标已存在就跳过，不覆盖、不制造目标父目录。"""
    if src.name in PROTECTED_NAMES or dst.name in PROTECTED_NAMES:
        return
    if src == dst:
        return
    try:
        if src.exists():
            if dst.exists():
                conflicts.append("%s -> %s（目标已存在，跳过）" % (_rel(src), _rel(dst)))
                return
            src.rename(dst)
            renamed.append((_rel(src), _rel(dst)))
        elif dst.exists():
            skipped.append(_rel(dst))
    except Exception as e:  # pragma: no cover
        errors.append("%s -> %s: %s" % (src, dst, e))


def _merge_dir(src: Path, dst: Path, renamed: list, skipped: list, conflicts: list, errors: list):
    """源与目标目录同时存在时：把源目录里独有的内容安全并入目标目录，不覆盖同名文件。"""
    try:
        children = list(src.iterdir())
    except Exception as e:  # pragma: no cover
        errors.append("%s 合并读取失败: %s" % (src, e))
        return False
    for child in children:
        target = dst / child.name
        if not target.exists():
            try:
                child.rename(target)
            except Exception as e:  # pragma: no cover
                errors.append("%s -> %s: %s" % (child, target, e))
        elif child.is_dir() and target.is_dir():
            _merge_dir(child, target, renamed, skipped, conflicts, errors)
        else:
            conflicts.append("%s -> %s（目标已存在，跳过）" % (_rel(child), _rel(target)))
    try:
        if not any(src.iterdir()):
            src.rmdir()
            renamed.append((_rel(src), _rel(dst)))
            return True
    except Exception as e:  # pragma: no cover
        errors.append("%s 合并后清理失败: %s" % (src, e))
    return False


def _build_tree() -> dict:
    """把 entries() 的路径映射整理成按层级嵌套的目录树。"""
    tree: dict = {}
    for e in entries():
        en_parts = [p for p in str(e.get("en") or "").split("/") if p]
        zh_parts = [p for p in str(e.get("zh") or "").split("/") if p]
        if not en_parts or len(en_parts) != len(zh_parts):
            continue
        cur = tree
        for en_name, zh_name in zip(en_parts, zh_parts):
            node = cur.get(en_name)
            if node is None:
                node = {"en": en_name, "zh": zh_name, "children": {}}
                cur[en_name] = node
            cur = node["children"]
    return tree


def _walk_tree(nodes: dict, parent: Path, target: str,
               renamed: list, skipped: list, conflicts: list, errors: list):
    """从上到下改父目录再改子项：父目录改完后直接在它的新路径下继续递归，避免父目录冲突。"""
    for en_name in sorted(nodes):
        node = nodes[en_name]
        zh_name = node["zh"]
        src_name = en_name if target == "zh" else zh_name
        dst_name = zh_name if target == "zh" else en_name
        if src_name in PROTECTED_NAMES or dst_name in PROTECTED_NAMES:
            continue
        src = parent / src_name
        dst = parent / dst_name
        if src_name == dst_name:
            actual = parent / dst_name
            if not actual.exists():
                continue
        elif dst.exists():
            if src.exists():
                if src.is_dir() and dst.is_dir():
                    _merge_dir(src, dst, renamed, skipped, conflicts, errors)
                    actual = dst
                else:
                    conflicts.append("%s -> %s（目标已存在，跳过）" % (_rel(src), _rel(dst)))
                    continue
            else:
                skipped.append(_rel(dst))
                actual = dst
        elif src.exists():
            try:
                src.rename(dst)
                renamed.append((_rel(src), _rel(dst)))
                actual = dst
            except Exception as e:  # pragma: no cover
                errors.append("%s -> %s: %s" % (src, dst, e))
                continue
        else:
            continue
        if node["children"] and actual.is_dir():
            _walk_tree(node["children"], actual, target, renamed, skipped, conflicts, errors)


def _rename_site_dynamic(target: str, renamed: list, skipped: list, conflicts: list, errors: list):
    """行业消息/<site>/ 下的目录.json / 下载记录.json 随站点动态生成，单独处理。"""
    for container_name in ("industry-news", "行业消息"):
        container = ROOT / container_name
        if not container.is_dir():
            continue
        try:
            subs = [p for p in container.iterdir() if p.is_dir()]
        except OSError:
            continue
        for site in subs:
            if site.name in ("缓存", "cache", "素材站配置", "asset-site-configs"):
                continue
            for zh_name, en_name in SITE_DYNAMIC.items():
                if target == "zh":
                    src, dst = site / en_name, site / zh_name
                else:
                    src, dst = site / zh_name, site / en_name
                _rename_one(src, dst, renamed, skipped, conflicts, errors)


def _rename_release_dynamic(target: str, renamed: list, skipped: list, conflicts: list, errors: list):
    """发布构建目录里标准模块索引 清单.json <-> index.json（如果存在构建副本）。"""
    for parent_name, builds_name in (("about-github", "release-builds"), ("关于Github", "发布包")):
        base = ROOT / parent_name / builds_name
        if not base.is_dir():
            continue
        seen = set()
        for mod_dir_name in ("standard-modules", "标准模块"):
            try:
                mod_dirs = list(base.rglob(mod_dir_name))
            except OSError:
                continue
            for mod_dir in mod_dirs:
                if not mod_dir.is_dir() or mod_dir in seen:
                    continue
                seen.add(mod_dir)
                for zh_name, en_name in RELEASE_DYNAMIC_FILES.items():
                    if target == "zh":
                        src, dst = mod_dir / en_name, mod_dir / zh_name
                    else:
                        src, dst = mod_dir / zh_name, mod_dir / en_name
                    _rename_one(src, dst, renamed, skipped, conflicts, errors)


def apply_layout(target: str) -> dict:
    target = "zh" if target == "zh" else "en"
    renamed, skipped, conflicts, errors = [], [], [], []

    # 静态结构自上而下改名（父目录改完后再进子目录）
    _walk_tree(_build_tree(), ROOT, target, renamed, skipped, conflicts, errors)

    # 结构目录就位后，再处理动态站点文件与发布包里的动态索引
    _rename_site_dynamic(target, renamed, skipped, conflicts, errors)
    _rename_release_dynamic(target, renamed, skipped, conflicts, errors)
    return {"target": target, "renamed": renamed, "skipped": skipped, "conflicts": conflicts, "errors": errors}


def main(argv=None):
    parser = argparse.ArgumentParser(description="游戏插拔平台工程结构中英文一键改名")
    parser.add_argument("--to", choices=("zh", "en"), default="zh", help="目标结构语言：zh=中文，en=英文（默认 zh）")
    args = parser.parse_args(argv)
    res = apply_layout(args.to)
    label = "中文" if args.to == "zh" else "英文"
    print("工程结构已切换到：%s" % label)
    print("已改名：%d 项；已是目标名：%d 项；冲突跳过：%d 项；失败：%d 项" % (
        len(res["renamed"]), len(res["skipped"]), len(res["conflicts"]), len(res["errors"])))
    if res["renamed"]:
        print("\n本次改名：")
        for a, b in res["renamed"][:80]:
            print("  %s -> %s" % (a, b))
        if len(res["renamed"]) > 80:
            print("  ... 另有 %d 项" % (len(res["renamed"]) - 80))
    if res["conflicts"]:
        print("\n冲突（未覆盖）：")
        for x in res["conflicts"]:
            print("  " + x)
    if res["errors"]:
        print("\n失败项：")
        for x in res["errors"]:
            print("  " + x)
    if not res["conflicts"] and not res["errors"]:
        print("\n完成。如果平台服务正在运行，请重启平台后再打开页面。")
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())