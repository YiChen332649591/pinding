# -*- coding: utf-8 -*-
"""上传链接到个人精选（gameplug-pick-upload 的执行脚本）

作用｜读 Windows 剪贴板 → 抽网址 → 调平台 /api/personal-picks/parse 判分野 → 自动分分类（行业分享 / 技术 / 素材站）→ /api/personal-picks/add 写入个人精选
输入｜无参数 = 读剪贴板；可选 --url 直接给网址、--dry-run 只解析不入库、--tag 追加标签（逗号分隔）、--category 指定分类（行业分享 / 技术 / 素材站，不给 = 自动判）
输出｜一行 JSON：found / added / existed / tab / kind / category / platform / title / url / id / cover / summary / warnings / clipboard_note / error
退出码｜0 成功；2 剪贴板里没网址；3 平台服务不通；4 解析失败；5 写入失败
"""
from __future__ import annotations

import argparse
import ctypes
import json
import re
import sys
import time
import urllib.error
import urllib.request

API = "http://127.0.0.1:8765"
CF_UNICODETEXT = 13
IMAGE_HINTS = ("image/", "png", "jpeg", "jpg", "bmp", "webp", "xbm", "xpm", "pbm", "pgm", "ppm", "screenshot", "dib", "bitmap")
RESOURCE_TAGS = ("素材类大型网站", "素材站", "资源站")
RESOURCE_KINDS = ("资源站", "工具", "网站")
# v0.77 个人精选分类：行业分享（默认）/ 技术 / 心情 / 素材站；v0.78 技术后面加「心情」
CATEGORIES = ("行业分享", "技术", "心情", "素材站")
DEFAULT_CATEGORY = "行业分享"
# 自动判「技术」的关键词（标题 / 简介 / 标签里命中任意一个就算技术向）；都没命中归行业分享
TECH_HINTS = (
    "大模型", "模型", "人工智能", "ai", "agent", "智能体", "算法", "架构", "编程", "开发", "程序",
    "程序员", "代码", "教程", "开源", "github", "引擎", "框架", "python", "java", "godot", "unity",
    "claude", "codex", "gpt", "deepseek", "token", "vibe", "prompt", "提示词", "游戏制作", "做游戏",
    "自动化", "工具链", "api", "sdk", "数据库", "前端", "后端",
)
# 自动判「心情」的关键词（v0.78）：技术词没命中时再看这几个
MOOD_HINTS = ("心情", "情绪", "治愈", "解压", "感悟", "随想")
URL_RE = re.compile(r"https?://[^\s<>\"'，。；、！？）】》]+", re.I)
BARE_RE = re.compile(
    r"(?:^|\s)((?:[a-z0-9-]+\.)+(?:com|cn|net|org|io|tv|cc|me|dev|app|ai|xyz|gg|link)(?:/[^\s<>\"'，。；、！？）】》]*)?)",
    re.I,
)


def _user32():
    """返回 (user32, kernel32)，非 Windows 返回 (None, None)。"""
    try:
        return ctypes.windll.user32, ctypes.windll.kernel32
    except Exception:
        return None, None


def clipboard_text():
    """读剪贴板纯文本（CF_UNICODETEXT）；剪贴板里没有文本（空 / 只有图片）返回 None。"""
    user32, kernel32 = _user32()
    if not user32:
        return None
    user32.GetClipboardData.restype = ctypes.c_void_p
    user32.GetClipboardData.argtypes = [ctypes.c_uint]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalLock.argtypes = [ctypes.c_void_p]
    kernel32.GlobalUnlock.argtypes = [ctypes.c_void_p]
    user32.OpenClipboard.argtypes = [ctypes.c_void_p]
    user32.OpenClipboard.restype = ctypes.c_bool
    user32.CloseClipboard.restype = ctypes.c_bool
    user32.IsClipboardFormatAvailable.argtypes = [ctypes.c_uint]
    user32.IsClipboardFormatAvailable.restype = ctypes.c_bool
    for _ in range(5):
        if not user32.OpenClipboard(None):
            time.sleep(0.1)
            continue
        try:
            if not user32.IsClipboardFormatAvailable(CF_UNICODETEXT):
                return None
            h = user32.GetClipboardData(CF_UNICODETEXT)
            if not h:
                return None
            p = kernel32.GlobalLock(h)
            if not p:
                return None
            try:
                return ctypes.wstring_at(p)
            finally:
                kernel32.GlobalUnlock(h)
        finally:
            user32.CloseClipboard()
    return None


def clipboard_formats():
    """枚举剪贴板里的数据格式名（用来判断里面是图片 / 空 / 别的）。"""
    user32, _ = _user32()
    names = []
    if not user32:
        return names
    for _ in range(5):
        if not user32.OpenClipboard(None):
            time.sleep(0.1)
            continue
        try:
            fmt = 0
            while True:
                fmt = user32.EnumClipboardFormats(fmt)
                if not fmt:
                    break
                nm = ""
                if fmt >= 0xC000:
                    buf = ctypes.create_unicode_buffer(256)
                    user32.GetClipboardFormatNameW(fmt, buf, 256)
                    nm = buf.value
                names.append("%d:%s" % (fmt, nm))
        finally:
            user32.CloseClipboard()
        break
    return names


def clipboard_note(text, fmts):
    """没有网址时，用一句话说清剪贴板里现在是什么。"""
    if text and text.strip():
        s = re.sub(r"\s+", " ", text.strip())
        return "是一段没有网址的文字：「%s」" % (s[:40] + ("…" if len(s) > 40 else ""))
    if not fmts:
        return "剪贴板是空的"
    low = " ".join(fmts).lower()
    if any(k in low for k in IMAGE_HINTS):
        return "是一张图片（截图），不是文字链接"
    return "里面不是文字（剪贴板格式：%s）" % ", ".join(x.split(":")[-1] or x.split(":")[0] for x in fmts[:4])


def extract_url(text):
    """从剪贴板整段文字里抽第一个网址（抖音分享口令这种带一堆字的也能抽）。"""
    if not text:
        return ""
    m = URL_RE.search(text)
    if m:
        return m.group(0).rstrip(".,;:!?)]}）】》\"'")
    m = BARE_RE.search(text)
    if m:
        return "https://" + m.group(1).rstrip(".,;:!?)]}）】》\"'")
    return ""


def api(path, payload=None, timeout=60):
    """调平台 HTTP 接口；HTTP 错误体里的 error 字段会被挖出来。"""
    data = None if payload is None else json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {"Content-Type": "application/json; charset=utf-8"} if data is not None else {}
    req = urllib.request.Request(API + path, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        try:
            msg = json.loads(body).get("error") or body
        except Exception:
            msg = body
        raise RuntimeError("HTTP %s: %s" % (e.code, str(msg)[:200]))


def tab_of(item):
    """item 会落在前端哪个页签：资源站 / 视频 / 消息流。"""
    tags = item.get("tags") or []
    if any(t in tags for t in RESOURCE_TAGS) or item.get("kind") in RESOURCE_KINDS:
        return "资源站"
    return "视频 / 消息流"


def guess_category(item):
    """自动判分类：资源站/素材类标签 → 素材站；标题/简介/标签命中技术词 → 技术；命中心情词 → 心情；其余 → 行业分享。"""
    tags = item.get("tags") or []
    if any(t in tags for t in RESOURCE_TAGS) or item.get("kind") in RESOURCE_KINDS:
        return "素材站"
    hay = " ".join([str(item.get("title") or ""), str(item.get("summary") or ""), " ".join(tags)]).lower()
    for kw in TECH_HINTS:
        if kw.lower() in hay:
            return "技术"
    for kw in MOOD_HINTS:
        if kw in hay:
            return "心情"
    return DEFAULT_CATEGORY


def content_key(url):
    """内容级查重用的键：抖音 /video/<id> 和 /note/<id> 是同一个作品，/api add 只按 URL 字符串查重防不住。"""
    m = re.search(r"douyin\.com/(?:video|note)/(\d+)", url or "")
    return "douyin:" + m.group(1) if m else ""


def find_existing_by_key(items, item):
    """个人精选里已有同一内容但 URL 写法不同的条目（如 /note/ vs /video/）时返回那条。"""
    key = content_key(item.get("url"))
    if not key:
        return None
    u = (item.get("url") or "").rstrip("/")
    for it in items or []:
        if content_key(it.get("url")) == key and (it.get("url") or "").rstrip("/") != u:
            return it
    return None


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="读剪贴板网址 → 解析分野 → 写入游戏插拔平台个人精选")
    ap.add_argument("--url", default="", help="直接给网址（不读剪贴板）")
    ap.add_argument("--dry-run", action="store_true", help="只解析不入库")
    ap.add_argument("--tag", default="", help="追加标签（逗号分隔），如：素材类大型网站")
    ap.add_argument("--category", default="", help="指定分类：行业分享 / 技术 / 素材站；不给 = 自动判")
    args = ap.parse_args(argv)

    wanted_cat = (args.category or "").strip()
    out = {"found": False, "added": False, "existed": False, "duplicate_of": "", "tab": "", "kind": "", "category": "",
           "platform": "", "title": "", "url": "", "id": "", "cover": False, "summary": "", "warnings": [],
           "clipboard_note": "", "error": ""}
    if wanted_cat and wanted_cat not in CATEGORIES:
        out["error"] = ("分类只能是：%s（收到：%s）" % (" / ".join(CATEGORIES), wanted_cat))
        print(json.dumps(out, ensure_ascii=False))
        return 4

    if args.url:
        url = extract_url(args.url) or args.url.strip()
    else:
        text = clipboard_text()
        url = extract_url(text)
        if not url:
            out["clipboard_note"] = clipboard_note(text, clipboard_formats())
            print(json.dumps(out, ensure_ascii=False))
            return 2
    out["url"] = url

    try:
        api("/api/ping", timeout=3)
    except Exception as e:
        out["error"] = "平台服务没起（%s 不通）：%s" % (API, e)
        print(json.dumps(out, ensure_ascii=False))
        return 3

    try:
        pr = api("/api/personal-picks/parse", {"url": url}, timeout=120) or {}
    except Exception as e:
        out["error"] = "解析链接失败：%s" % e
        print(json.dumps(out, ensure_ascii=False))
        return 4

    item = pr.get("item") or {}
    if not item:
        out["error"] = "解析没返回条目"
        print(json.dumps(out, ensure_ascii=False))
        return 4

    extra = [x.strip() for x in re.split(r"[,，、]", args.tag or "") if x.strip()]
    if extra:
        item["tags"] = list(dict.fromkeys(list(item.get("tags") or []) + extra))[:8]
    # 分类：--category 指定优先，否则按标签 / 技术词自动判（素材站 > 技术 > 行业分享）
    category = wanted_cat or guess_category(item)
    item["category"] = category

    out.update({
        "found": True, "kind": item.get("kind", ""), "category": category, "platform": item.get("platform", ""),
        "title": item.get("title", ""), "id": item.get("id", ""), "tab": tab_of(item),
        "warnings": pr.get("warnings") or [], "cover": bool(item.get("cover")),
        "summary": item.get("summary", ""), "url": item.get("url") or url,
    })

    # 内容级查重：同一抖音作品 URL 写成 /note/ 和 /video/ 时 add 接口认不出，这里先拦
    dup = None
    try:
        cur = api("/api/personal-picks", timeout=20) or {}
        dup = find_existing_by_key(cur.get("items") or [], item)
    except Exception:
        dup = None
    if dup:
        out.update({
            "existed": True, "added": False, "duplicate_of": dup.get("id", ""),
            "id": dup.get("id", ""), "kind": dup.get("kind", out["kind"]),
            "platform": dup.get("platform", out["platform"]), "title": dup.get("title", out["title"]),
            "tab": tab_of(dup), "category": dup.get("category") or guess_category(dup),
        })
        print(json.dumps(out, ensure_ascii=False))
        return 0

    if args.dry_run:
        print(json.dumps(out, ensure_ascii=False))
        return 0

    try:
        ar = api("/api/personal-picks/add", {"item": item}, timeout=60) or {}
    except Exception as e:
        out["error"] = "写入个人精选失败：%s" % e
        print(json.dumps(out, ensure_ascii=False))
        return 5

    saved = ar.get("item") or item
    out["added"] = bool(ar.get("ok"))
    out["existed"] = bool(ar.get("existed"))
    out.update({
        "id": saved.get("id", item.get("id", "")),
        "kind": saved.get("kind", item.get("kind", "")),
        "category": saved.get("category", item.get("category", "")),
        "platform": saved.get("platform", item.get("platform", "")),
        "title": saved.get("title", item.get("title", "")),
        "tab": tab_of(saved),
    })
    if saved.get("url"):
        out["url"] = saved.get("url")
    if not ar.get("ok"):
        out["error"] = "写入个人精选失败"
    print(json.dumps(out, ensure_ascii=False))
    return 0 if out["added"] else 5


if __name__ == "__main__":
    sys.exit(main())