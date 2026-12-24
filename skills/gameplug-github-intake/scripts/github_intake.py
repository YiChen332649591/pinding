#!/usr/bin/env python3
"""GamePlug GitHub 下载登记归类入口脚本。

用法（先在仓库根目录启动 `python server.py`）：
  python scripts/github_intake.py --list
  python scripts/github_intake.py owner/repo
  python scripts/github_intake.py https://github.com/owner/repo --kind game
  python scripts/github_intake.py owner/repo --redownload
  python scripts/github_intake.py owner/repo --preview

只通过本地平台 HTTP API 操作：检索预览 → favorite/add 或 redownload → 轮询到 done/error
→ 可选纠正 kind → 校验 library 路径与未判定属性 → 输出下一步交接提示。
标准库实现，Python 3.10+。
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_API = (os.environ.get("GAMEPLUG_URL") or "http://127.0.0.1:8765").rstrip("/")
KINDS = ("game", "tool", "reference", "unknown")
STATUS_CN = {
    "pending": "排队中",
    "fetching": "获取仓库信息",
    "downloading": "下载压缩包",
    "extracting": "解压归类",
    "done": "已归位",
    "error": "失败",
}
PLACEHOLDERS = {"", "未知", "未判定", "未分类"}


def parse_repo_input(s: str) -> str:
    s = (s or "").strip()
    m = re.match(r"^https?://github\.com/([\w.-]+/[\w.-]+)", s)
    if m:
        return m.group(1).rstrip("/")
    m = re.match(r"^[\w.-]+/[\w.-]+$", s)
    if m:
        return s.rstrip("/")
    return ""


def http_json(url: str, method: str = "GET", payload=None, timeout: float = 30.0):
    data = None
    headers = {"Accept": "application/json", "User-Agent": "GamePlug-GitHub-Intake/0.1"}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw) if raw.strip() else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            msg = (json.loads(raw) or {}).get("error") or raw
        except Exception:
            msg = raw
        raise RuntimeError("HTTP %s：%s" % (e.code, msg))
    except urllib.error.URLError as e:
        raise RuntimeError("无法连接本地平台服务 %s：%s（请先在仓库根目录运行 python server.py）" % (url, e.reason))


def fetch_favorites(api: str):
    data = http_json(api + "/api/favorites")
    items = data.get("items")
    return items if isinstance(items, list) else []


def find_record(items, repo: str):
    rid = repo.lower()
    for it in items:
        if not isinstance(it, dict):
            continue
        if (it.get("id") or "").lower() == rid or (it.get("repo") or "").lower() == rid:
            return it
    return None


def wait_done(api: str, repo: str, timeout: float, poll: float, quiet: bool = False):
    deadline = time.time() + timeout
    last = None
    while True:
        rec = find_record(fetch_favorites(api), repo)
        if not rec:
            raise RuntimeError("下载任务在登记表里消失了：%s" % repo)
        status = rec.get("status") or ""
        key = (status, rec.get("status_msg") or "")
        if key != last and not quiet:
            print("[%s] %s %s %s" % (
                rec.get("code") or "----",
                STATUS_CN.get(status, status or "未知"),
                rec.get("status_msg") or "",
                rec.get("name") or ""), file=sys.stderr)
            last = key
        if status in ("done", "error"):
            return rec
        if time.time() >= deadline:
            raise TimeoutError("等待下载超时（%.0fs），当前状态：%s %s" % (timeout, status, rec.get("status_msg") or ""))
        time.sleep(max(0.5, poll))


def verify_record(rec: dict, root: str | None):
    warnings = []
    warnings_missing = []
    for key in ("language", "platform", "medium", "dimension", "genre", "mode"):
        val = rec.get(key)
        if isinstance(val, list):
            val = "、".join(str(x) for x in val if x)
        if str(val or "").strip() in PLACEHOLDERS:
            warnings_missing.append(key)
    raw_kind = rec.get("kind")
    kind = raw_kind if raw_kind in KINDS else "unknown"
    if not raw_kind:
        warnings.append("记录缺少 kind 字段（旧登记记录），请确认后用 --kind game/tool/reference/unknown 补判")
    elif kind == "unknown":
        warnings.append("kind 仍为 unknown，请人工确认是 game / tool / reference")
    if kind == "game" and warnings_missing:
        warnings.append("游戏属性仍有未判定项：%s（可在面板改类型/补字段，或核对 README 后修正）" % "、".join(warnings_missing))
    rel = (rec.get("relative_path") or "").strip()
    if not rel:
        warnings.append("relative_path 为空，可能未解压归位")
    elif root:
        p = (Path(root) / rel).resolve()
        try:
            p.relative_to(Path(root).resolve())
        except Exception:
            warnings.append("relative_path 越出项目根：%s" % rel)
        else:
            if not p.exists():
                warnings.append("本地目录不存在：%s" % rel)
    if kind == "game":
        if rec.get("sub_tables"):
            next_step = "已有源码梳理表；下一步：gameplug-module-decompose 拆模块写 modules.json，再 gameplug-data-normalize"
        else:
            next_step = "下一步：按 gameplug-game-register 生成源码梳理 xlsx（第 2 sheet=01_README中文译文）、回填 sub_tables；再 gameplug-module-decompose"
    elif kind == "unknown":
        next_step = "先确认收录类型：若为 game，用 --kind game 重新推断后按 gameplug-game-register 生成梳理表；非游戏归档留存即可"
    else:
        next_step = "按 %s 归档留存即可；不进入游戏模块拆解（除非人工改回 game）" % kind
    return warnings, next_step


def print_list(items):
    if not items:
        print("（还没有登记记录）")
        return
    print("%-5s %-8s %-11s %-9s %-12s %s" % ("编号", "kind", "status", "语言", "code/repo", "名称"))
    for it in sorted(items, key=lambda x: x.get("code") or ""):
        lang = it.get("language")
        if isinstance(lang, list):
            lang = "、".join(str(x) for x in lang)
        print("%-5s %-8s %-11s %-9s %-12s %s" % (
            it.get("code") or "-", it.get("kind") or "-", it.get("status") or "-",
            str(lang or "-")[:10], it.get("id") or "-", it.get("name") or it.get("title") or ""))


def main(argv=None):
    ap = argparse.ArgumentParser(description="GamePlug GitHub 下载登记归类：通过本地平台 API 触发下载、等待完成并校验归类。")
    ap.add_argument("repo", nargs="?", help="owner/repo 或 https://github.com/owner/repo")
    ap.add_argument("--api", default=DEFAULT_API, help="平台地址，默认 http://127.0.0.1:8765 或 GAMEPLUG_URL")
    ap.add_argument("--root", default=os.environ.get("GAMEPLUG_ROOT") or (str(Path.cwd()) if (Path.cwd() / "server.py").exists() else ""),
                    help="平台仓库根目录（用于校验 relative_path）；默认 GAMEPLUG_ROOT 或当前目录")
    ap.add_argument("--kind", choices=KINDS, help="下载完成后纠正收录类型（game/tool/reference/unknown）")
    ap.add_argument("--redownload", action="store_true", help="已存在记录时触发重新下载（用于 error 或需要刷新）")
    ap.add_argument("--preview", action="store_true", help="只预览仓库元信息与自动 kind，不下载")
    ap.add_argument("--list", action="store_true", help="列出当前登记库记录")
    ap.add_argument("--timeout", type=float, default=600.0, help="等待下载完成的最长秒数，默认 600")
    ap.add_argument("--poll", type=float, default=2.0, help="轮询间隔秒数，默认 2")
    ap.add_argument("--json", action="store_true", help="输出 JSON（便于后续 AI 处理）")
    args = ap.parse_args(argv)
    api = args.api.rstrip("/")
    root = args.root or None

    try:
        if args.list:
            items = fetch_favorites(api)
            if args.json:
                print(json.dumps({"ok": True, "items": items}, ensure_ascii=False, indent=2))
            else:
                print_list(items)
            return 0
        if not args.repo:
            ap.error("需要 owner/repo 或 GitHub 链接（或使用 --list / --preview）")
        repo = parse_repo_input(args.repo)
        if not repo:
            raise ValueError("仓库格式应为 owner/repo 或 GitHub 链接，例如 octocat/Hello-World")

        if args.preview:
            item = http_json(api + "/api/repo/meta?repo=" + urllib.parse.quote(repo)).get("item") or {}
            if args.json:
                print(json.dumps({"ok": True, "preview": item, "repo": repo}, ensure_ascii=False, indent=2))
            else:
                print("仓库预览：%s" % repo)
                for k in ("full_name", "description", "kind", "language", "stars", "forks", "archived", "license", "size_kb", "html_url"):
                    print("  %-11s %s" % (k + ":", item.get(k)))
                print("  提示：kind 为平台按关键词粗判；最终归类可在下载后用 --kind 或面板纠正。")
            return 0

        items = fetch_favorites(api)
        existing = find_record(items, repo)
        action = "existing"
        if existing:
            status = existing.get("status") or ""
            if args.redownload:
                http_json(api + "/api/favorite/redownload", "POST", {"id": existing.get("id") or repo.lower()})
                action = "redownload"
                rec = wait_done(api, repo, args.timeout, args.poll, quiet=args.json)
            elif status == "error":
                msg = existing.get("status_msg") or "下载失败"
                if args.json:
                    print(json.dumps({"ok": False, "repo": repo, "action": "existing_error", "error": msg, "record": existing}, ensure_ascii=False, indent=2))
                else:
                    print("已有记录处于 error：%s（%s）；加 --redownload 重试，或先检查 游戏库/_tmp 残包。" % (msg, existing.get("code") or existing.get("id")), file=sys.stderr)
                return 1
            elif status == "done":
                rec = existing
            else:
                action = "wait"
                rec = wait_done(api, repo, args.timeout, args.poll, quiet=args.json)
        else:
            res = http_json(api + "/api/favorite/add", "POST", {"repo": repo})
            action = "added"
            if res.get("existed"):
                action = "existing"
            rec = wait_done(api, repo, args.timeout, args.poll, quiet=args.json)

        if (rec.get("status") or "") != "done":
            out = {"ok": False, "repo": repo, "action": action, "error": rec.get("status_msg") or rec.get("status") or "下载失败", "record": rec}
            if args.json:
                print(json.dumps(out, ensure_ascii=False, indent=2))
            else:
                print("下载失败：%s（%s）" % (rec.get("status_msg") or rec.get("status"), rec.get("code") or rec.get("id")), file=sys.stderr)
            return 1

        if args.kind and args.kind != (rec.get("kind") or ""):
            http_json(api + "/api/favorite/kind", "POST", {"id": rec.get("id"), "kind": args.kind})
            rec = find_record(fetch_favorites(api), repo) or rec
            if not args.json:
                print("已纠正归类：kind=%s" % args.kind)

        warnings, next_step = verify_record(rec, root)
        out = {"ok": True, "repo": repo, "action": action, "warnings": warnings, "next_step": next_step, "record": rec}
        if args.json:
            print(json.dumps(out, ensure_ascii=False, indent=2))
        else:
            print("完成：%s（%s）" % (rec.get("code") or "-", rec.get("name") or rec.get("title") or repo))
            print("  归类：kind=%s | 语言=%s | 平台=%s | 介质=%s | 维度=%s | 类型=%s | 模式=%s" % (
                rec.get("kind") or "未判定", rec.get("language"), rec.get("platform"), rec.get("medium"),
                rec.get("dimension"), rec.get("genre"), rec.get("mode")))
            print("  状态：%s %s" % (rec.get("status"), rec.get("status_msg") or ""))
            print("  路径：%s" % (rec.get("relative_path") or rec.get("local_path") or "-"))
            print("  压缩包：%s" % (rec.get("archive") or "-"))
            for w in warnings:
                print("  [注意] %s" % w)
            print("  下一步：%s" % next_step)
        return 0
    except (ValueError, RuntimeError, TimeoutError) as e:
        if args.json:
            print(json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False, indent=2))
        else:
            print("失败：%s" % e, file=sys.stderr)
        return 2 if isinstance(e, ValueError) else 1
    except KeyboardInterrupt:
        print("已中断等待（后台下载任务可能仍在继续）。", file=sys.stderr)
        return 130


if __name__ == "__main__":
    sys.exit(main())