#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""扫描游戏项目里疑似写死的中文文案，供 GM028 文案表改造前盘点和改造后复扫。

作用：枚举 HTML 文本/属性、JS 字符串、CSS content 中的中文候选，输出按文件汇总与明细。
输入：项目根目录；可选 --allow 白名单文件（每行一个正则）、--out JSON 报告、--fail-on-found。
输出：终端汇总与明细；--out 写 JSON；有候选且 --fail-on-found 时退出码 1。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

CHINESE_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
SCAN_SUFFIXES = (".html", ".htm", ".js", ".mjs", ".css")
DEFAULT_EXCLUDED_DIRS = {
    ".git", "node_modules", "dist", "build", "coverage",
    "vendor", "标准模块", "gm028", "备份", "versions", "i18n", "locales",
}
HTML_ATTR_RE = re.compile(
    r"\b(placeholder|title|aria-label|alt)\s*=\s*(?:\"([^\"]*)\"|'([^']*)')",
    re.IGNORECASE,
)
SCRIPT_RE = re.compile(r"<script\b([^>]*)>(.*?)</script\s*>", re.IGNORECASE | re.DOTALL)
STYLE_RE = re.compile(r"<style\b[^>]*>.*?</style\s*>", re.IGNORECASE | re.DOTALL)
COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
TAG_RE = re.compile(r"<[^>]*>")
CSS_CONTENT_RE = re.compile(r"content\s*:\s*(?:\"([^\"]*)\"|'([^']*)')", re.IGNORECASE)


def load_allow(path: Path | None) -> list[re.Pattern]:
    if not path:
        return []
    patterns = []
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        try:
            patterns.append(re.compile(line))
        except re.error as exc:
            raise SystemExit(f"白名单正则无效：{line}（{exc}）")
    return patterns


def is_allowed(text: str, allow: list[re.Pattern]) -> bool:
    return any(p.search(text) for p in allow)


def mask_preserving_lines(text: str) -> str:
    return re.sub(r"[^\n]", " ", text)


def strip_js_comments(src: str) -> str:
    """去掉 JS 行/块注释，保留换行和字符串内容，避免注释里的中文误报。"""
    out = []
    i, n = 0, len(src)
    quote = None
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if quote:
            out.append(ch)
            if ch == "\\" and i + 1 < n:
                out.append(nxt)
                i += 2
                continue
            if ch == quote:
                quote = None
            i += 1
            continue
        if ch in ("'", '"', "`"):
            quote = ch
            out.append(ch)
            i += 1
            continue
        if ch == "/" and nxt == "/":
            while i < n and src[i] != "\n":
                out.append(" ")
                i += 1
            continue
        if ch == "/" and nxt == "*":
            out.append("  ")
            i += 2
            while i < n and not (src[i] == "*" and i + 1 < n and src[i + 1] == "/"):
                out.append("\n" if src[i] == "\n" else " ")
                i += 1
            if i < n:
                out.append("  ")
                i += 2
            continue
        out.append(ch)
        i += 1
    return "".join(out)


def scan_js_strings(src: str, rel: str, start_line: int = 1) -> list[dict]:
    """提取 JS 字符串字面量里含中文的候选（保留起止行号）。"""
    found: list[dict] = []
    i, n = 0, len(src)
    line = start_line
    quote = None
    buf: list[str] = []
    start = 0
    while i < n:
        ch = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        if quote:
            if ch == "\n":
                line += 1
            if ch == "\\" and i + 1 < n:
                buf.append(src[i + 1])
                if src[i + 1] == "\n":
                    line += 1
                i += 2
                continue
            if ch == quote:
                text = "".join(buf)
                if CHINESE_RE.search(text):
                    found.append({
                        "file": rel, "line": start, "kind": "js-string",
                        "text": text[:240].replace("\n", "\\n"),
                    })
                quote = None
                buf = []
                i += 1
                continue
            buf.append(ch)
            i += 1
            continue
        if ch == "\n":
            line += 1
            i += 1
            continue
        if ch == "/" and nxt == "/":
            while i < n and src[i] != "\n":
                i += 1
            continue
        if ch == "/" and nxt == "*":
            i += 2
            while i < n and not (src[i] == "*" and i + 1 < n and src[i + 1] == "/"):
                if src[i] == "\n":
                    line += 1
                i += 1
            i += 2
            continue
        if ch in ("'", '"', "`"):
            quote = ch
            buf = []
            start = line
            i += 1
            continue
        i += 1
    return found


def scan_css(src: str, rel: str) -> list[dict]:
    found: list[dict] = []
    clean = strip_js_comments(src)
    for lineno, line in enumerate(clean.splitlines(), 1):
        for m in CSS_CONTENT_RE.finditer(line):
            text = m.group(1) if m.group(1) is not None else m.group(2)
            if text and CHINESE_RE.search(text):
                found.append({"file": rel, "line": lineno, "kind": "css-content", "text": text[:240]})
    return found


def scan_html(src: str, rel: str) -> list[dict]:
    found: list[dict] = []

    # 先扫描内联脚本（JS 字符串）
    for m in SCRIPT_RE.finditer(src):
        attrs = m.group(1) or ""
        if re.search(r"\bsrc\s*=", attrs, re.IGNORECASE):
            continue
        type_m = re.search(r"\btype\s*=\s*[\"']([^\"']+)[\"']", attrs, re.IGNORECASE)
        if type_m and not re.search(r"javascript|module", type_m.group(1), re.IGNORECASE):
            continue
        body = m.group(2) or ""
        start_line = src[: m.start(2)].count("\n") + 1
        found.extend(scan_js_strings(body, rel, start_line))

    # 把脚本、样式、注释遮掉，保留行号，只扫可见 HTML
    masked = SCRIPT_RE.sub(lambda m: mask_preserving_lines(m.group(0)), src)
    masked = STYLE_RE.sub(lambda m: mask_preserving_lines(m.group(0)), masked)
    masked = COMMENT_RE.sub(lambda m: mask_preserving_lines(m.group(0)), masked)

    for lineno, raw_line in enumerate(masked.splitlines(), 1):
        for m in HTML_ATTR_RE.finditer(raw_line):
            text = m.group(2) if m.group(2) is not None else m.group(3)
            if text and CHINESE_RE.search(text):
                found.append({
                    "file": rel, "line": lineno,
                    "kind": f"attr:{m.group(1).lower()}", "text": text[:240],
                })
        text_only = TAG_RE.sub(" ", raw_line)
        text_only = re.sub(r"\s+", " ", text_only).strip()
        if text_only and CHINESE_RE.search(text_only):
            found.append({"file": rel, "line": lineno, "kind": "html-text", "text": text_only[:240]})
    return found


def should_skip(path: Path, root: Path, extra_excludes: list[str]) -> bool:
    rel_parts = path.relative_to(root).parts[:-1]
    lowered = {p.lower() for p in rel_parts}
    if lowered & DEFAULT_EXCLUDED_DIRS:
        return True
    if any(p.upper() == "GM028" for p in rel_parts):
        return True
    name = path.name.lower()
    if name.startswith("gm028_") or name.endswith(".min.js"):
        return True
    rel = path.relative_to(root).as_posix().lower()
    return any(ex.lower().strip("/") in rel for ex in extra_excludes if ex.strip())


def main() -> int:
    ap = argparse.ArgumentParser(description="扫描游戏项目写死的中文文案候选")
    ap.add_argument("project_root", help="项目根目录")
    ap.add_argument("--allow", help="白名单正则文件（每行一个正则，# 开头为注释）")
    ap.add_argument("--out", help="输出 JSON 报告路径")
    ap.add_argument("--extra-exclude", action="append", default=[], help="额外排除的相对路径片段，可重复")
    ap.add_argument("--fail-on-found", action="store_true", help="发现未白名单候选时退出码为 1")
    args = ap.parse_args()

    root = Path(args.project_root).resolve()
    if not root.is_dir():
        print(f"项目目录不存在：{root}", file=sys.stderr)
        return 2
    allow = load_allow(Path(args.allow).resolve() if args.allow else None)

    all_found: list[dict] = []
    allowed_count = 0
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in SCAN_SUFFIXES:
            continue
        if should_skip(path, root, args.extra_exclude):
            continue
        rel = path.relative_to(root).as_posix()
        try:
            src = path.read_text(encoding="utf-8-sig")
        except UnicodeDecodeError:
            src = path.read_text(encoding="utf-8", errors="replace")
        suffix = path.suffix.lower()
        if suffix in (".html", ".htm"):
            items = scan_html(src, rel)
        elif suffix == ".css":
            items = scan_css(src, rel)
        else:
            items = scan_js_strings(src, rel)
        for item in items:
            if is_allowed(item["text"], allow):
                allowed_count += 1
            else:
                all_found.append(item)

    by_file = Counter(x["file"] for x in all_found)
    by_kind = Counter(x["kind"] for x in all_found)
    unique_texts = sorted({x["text"] for x in all_found})
    report = {
        "project_root": str(root),
        "candidate_count": len(all_found),
        "unique_text_count": len(unique_texts),
        "allowed_count": allowed_count,
        "by_file": dict(sorted(by_file.items())),
        "by_kind": dict(sorted(by_kind.items())),
        "findings": all_found,
    }
    if args.out:
        out_path = Path(args.out).resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"扫描根目录：{root}")
    print(f"候选硬编码文案：{len(all_found)} 处（唯一字符串 {len(unique_texts)} 个；白名单跳过 {allowed_count} 处）")
    if by_kind:
        print("按类型：" + "，".join(f"{k}={v}" for k, v in sorted(by_kind.items())))
    if by_file:
        print("按文件：")
        for f, c in sorted(by_file.items(), key=lambda kv: (-kv[1], kv[0])):
            print(f"  {f}: {c} 处")
        print("明细（最多显示 80 条）：")
        for item in all_found[:80]:
            print(f"  {item['file']}:{item['line']} [{item['kind']}] {item['text']}")
        if len(all_found) > 80:
            print(f"  ……其余 {len(all_found) - 80} 条见 --out 报告")
    else:
        print("未发现未白名单的中文硬编码候选。")
    if args.out:
        print(f"JSON 报告：{Path(args.out).resolve()}")
    if args.fail_on_found and all_found:
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())