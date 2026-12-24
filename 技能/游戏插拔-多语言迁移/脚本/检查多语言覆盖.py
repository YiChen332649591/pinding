#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""校验 GM028 中英文文案表与项目代码里的键引用是否一致。

作用：检查代码里 data-i18n / i18n.t 等用到的键是否都在文案表里、必需语言是否齐全、
      占位符是否一致，以及文案表里是否有未使用的键。
输入：项目根目录、--table 文案表路径（.js 或 .json）、--langs 必需语言（默认 zh-CN,en）。
输出：终端报告（可用 --out 写 JSON）；有错误退出码 1，解析失败退出码 2。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

SCAN_SUFFIXES = (".html", ".htm", ".js", ".mjs")
EXCLUDED_DIRS = {
    ".git", "node_modules", "dist", "build", "coverage",
    "vendor", "标准模块", "gm028", "备份", "versions", "locales",
}
DEFAULT_TABLE_CANDIDATES = (
    "i18n/gm028_texts.js",
    "i18n/gm028_texts.json",
    "i18n/texts.js",
    "i18n/texts.json",
)
DATA_I18N_RE = re.compile(
    r"\bdata-i18n(?:-placeholder|-title|-aria-label|-alt)?\s*=\s*([\"'])(.*?)\1",
    re.IGNORECASE,
)
DATA_I18N_ATTR_RE = re.compile(
    r"\bdata-i18n-attr\s*=\s*([\"'])(.*?)\1", re.IGNORECASE
)
JS_CALL_RE = re.compile(
    r"(?<![\w$])(?:[A-Za-z_$][\w$]*\.)?(?:t|getText|translate|tr)\s*\(\s*([\"'])([^\"'\n]+)\1"
)
PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_]+)\}")
LANG_CODE_RE = re.compile(r"^[a-zA-Z]{2}(?:[-_][a-zA-Z]{2,4})?$")


def strip_js_comments(src: str) -> str:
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


def extract_balanced_object(text: str, start: int) -> str:
    depth = 0
    quote = None
    i = start
    while i < len(text):
        ch = text[i]
        if quote:
            if ch == "\\":
                i += 2
                continue
            if ch == quote:
                quote = None
            i += 1
            continue
        if ch in ("'", '"', "`"):
            quote = ch
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return text[start:i + 1]
        i += 1
    raise ValueError("文案表对象括号不闭合")


def load_table(path: Path) -> tuple[dict, list[str]]:
    raw = path.read_text(encoding="utf-8-sig")
    if path.suffix.lower() == ".json":
        data = json.loads(raw)
    else:
        cleaned = strip_js_comments(raw)
        m = re.search(r"GM028_TEXTS\s*=\s*", cleaned)
        if m:
            brace = cleaned.find("{", m.end())
            if brace < 0:
                raise ValueError("找到 GM028_TEXTS 赋值但后面没有对象")
            data = json.loads(extract_balanced_object(cleaned, brace))
        else:
            brace = cleaned.find("{")
            if brace < 0:
                raise ValueError("文案表里找不到对象字面量")
            data = json.loads(extract_balanced_object(cleaned, brace))
    if not isinstance(data, dict) or not data:
        raise ValueError("文案表必须是非空对象")

    # 兼容两种结构：{key: {lang: text}} 或 {lang: {key: text}}
    if all(isinstance(v, dict) for v in data.values()) and all(LANG_CODE_RE.match(str(k)) for k in data.keys()):
        langs = list(data.keys())
        keys = sorted({k for lang in langs for k in data[lang].keys()})
        normalized = {}
        for key in keys:
            normalized[key] = {}
            for lang in langs:
                val = data[lang].get(key)
                if isinstance(val, str):
                    normalized[key][lang] = val
        return normalized, langs

    normalized = {}
    langs_seen: set[str] = set()
    for key, values in data.items():
        if not isinstance(values, dict):
            raise ValueError(f"键 {key!r} 的值不是 {{语言: 文本}} 对象")
        normalized[str(key)] = {}
        for lang, val in values.items():
            if isinstance(val, str):
                normalized[str(key)][str(lang)] = val
                langs_seen.add(str(lang))
    return normalized, sorted(langs_seen)


def should_skip(path: Path, root: Path, table_path: Path) -> bool:
    if path.resolve() == table_path.resolve():
        return True
    rel_parts = path.relative_to(root).parts[:-1]
    lowered = {p.lower() for p in rel_parts}
    if lowered & EXCLUDED_DIRS:
        return True
    if any(p.upper() == "GM028" for p in rel_parts):
        return True
    name = path.name.lower()
    return name.startswith("gm028_") or name.endswith(".min.js")


def collect_used_keys(root: Path, table_path: Path) -> dict[str, list[str]]:
    used: dict[str, list[str]] = defaultdict(list)
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in SCAN_SUFFIXES:
            continue
        if should_skip(path, root, table_path):
            continue
        rel = path.relative_to(root).as_posix()
        src = path.read_text(encoding="utf-8-sig", errors="replace")
        for lineno, line in enumerate(src.splitlines(), 1):
            loc = f"{rel}:{lineno}"
            for m in DATA_I18N_RE.finditer(line):
                key = m.group(2).strip()
                if key:
                    used[key].append(loc)
            for m in DATA_I18N_ATTR_RE.finditer(line):
                for part in m.group(2).split(";"):
                    if ":" not in part:
                        continue
                    attr, key = part.split(":", 1)
                    if attr.strip() and key.strip():
                        used[key.strip()].append(loc)
            for m in JS_CALL_RE.finditer(line):
                key = m.group(2).strip()
                if key:
                    used[key].append(loc)
    return dict(used)


def main() -> int:
    ap = argparse.ArgumentParser(description="校验 GM028 文案表覆盖与占位符一致性")
    ap.add_argument("project_root", help="项目根目录")
    ap.add_argument("--table", help="文案表路径（相对项目根或绝对路径）；不传则找默认位置")
    ap.add_argument("--langs", default="zh-CN,en", help="必需语言，逗号分隔，默认 zh-CN,en")
    ap.add_argument("--allow-unused", default="", help="允许未使用的键，逗号分隔")
    ap.add_argument("--strict", action="store_true", help="未使用键也算错误")
    ap.add_argument("--out", help="输出 JSON 报告路径")
    args = ap.parse_args()

    root = Path(args.project_root).resolve()
    if not root.is_dir():
        print(f"项目目录不存在：{root}", file=sys.stderr)
        return 2
    if args.table:
        t = Path(args.table)
        table_path = t if t.is_absolute() else (root / t)
    else:
        table_path = None
        for cand in DEFAULT_TABLE_CANDIDATES:
            p = root / cand
            if p.is_file():
                table_path = p
                break
        if table_path is None:
            print("找不到文案表，请用 --table 指定（默认找 i18n/gm028_texts.js）", file=sys.stderr)
            return 2
    table_path = table_path.resolve()
    if not table_path.is_file():
        print(f"文案表不存在：{table_path}", file=sys.stderr)
        return 2

    try:
        table, langs_in_table = load_table(table_path)
    except Exception as exc:
        print(f"文案表解析失败：{exc}", file=sys.stderr)
        print("提示：文案表需为严格 JSON 对象（双引号、无尾逗号），写在 GM028_TEXTS = { ... } 中。", file=sys.stderr)
        return 2

    required_langs = [x.strip() for x in args.langs.split(",") if x.strip()]
    allow_unused = {x.strip() for x in args.allow_unused.split(",") if x.strip()}
    used = collect_used_keys(root, table_path)

    errors: list[str] = []
    warnings: list[str] = []

    missing_keys = sorted(k for k in used if k not in table)
    for k in missing_keys:
        errors.append(f"缺键：{k}（使用位置：{', '.join(used[k][:3])}）")

    missing_langs: list[dict] = []
    for key in sorted(table):
        for lang in required_langs:
            if not table[key].get(lang, "").strip():
                missing_langs.append({"key": key, "lang": lang})
                errors.append(f"缺翻译：{key} 缺少 {lang}")

    placeholder_mismatches: list[dict] = []
    base_lang = "zh-CN" if "zh-CN" in required_langs else required_langs[0]
    for key in sorted(table):
        base = table[key].get(base_lang, "")
        base_ph = set(PLACEHOLDER_RE.findall(base))
        for lang, text in sorted(table[key].items()):
            if lang == base_lang:
                continue
            ph = set(PLACEHOLDER_RE.findall(text))
            if ph != base_ph:
                placeholder_mismatches.append({
                    "key": key, "lang": lang,
                    "expected": sorted(base_ph), "actual": sorted(ph),
                })
                errors.append(
                    f"占位符不一致：{key} 的 {lang} 是 {sorted(ph)}，{base_lang} 是 {sorted(base_ph)}"
                )

    unused = sorted(k for k in table if k not in used and k not in allow_unused)
    for k in unused:
        msg = f"未使用键：{k}"
        (errors if args.strict else warnings).append(msg)

    report = {
        "project_root": str(root),
        "table": str(table_path),
        "table_key_count": len(table),
        "table_languages": langs_in_table,
        "required_languages": required_langs,
        "used_key_count": len(used),
        "used_ref_count": sum(len(v) for v in used.values()),
        "missing_keys": missing_keys,
        "missing_langs": missing_langs,
        "placeholder_mismatches": placeholder_mismatches,
        "unused_keys": unused,
        "errors": errors,
        "warnings": warnings,
        "ok": not errors,
    }
    if args.out:
        out_path = Path(args.out).resolve()
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    print(f"项目：{root}")
    print(f"文案表：{table_path}（{len(table)} 个键，语言：{', '.join(langs_in_table) or '-'}）")
    print(f"使用键：{len(used)} 个 / 引用 {report['used_ref_count']} 处")
    if missing_keys:
        print(f"缺键（{len(missing_keys)}）：" + "，".join(missing_keys[:20]))
    if missing_langs:
        print(f"缺翻译（{len(missing_langs)}）：" + "，".join(f"{x['key']}[{x['lang']}]" for x in missing_langs[:20]))
    if placeholder_mismatches:
        print(f"占位符不一致（{len(placeholder_mismatches)}）：" + "，".join(f"{x['key']}[{x['lang']}]" for x in placeholder_mismatches[:20]))
    if unused:
        print(f"未使用键（{len(unused)}{'，严格模式算错误' if args.strict else '，仅提示'}）：" + "，".join(unused[:20]))
    if errors:
        print(f"结果：未通过（{len(errors)} 个错误）")
        return 1
    print("结果：通过（缺键 0，缺翻译 0，占位符不一致 0）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())