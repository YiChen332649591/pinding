# -*- coding: utf-8 -*-
"""素材站目录抓取（配置驱动：一个站一份配置）

作用｜读取 行业消息/素材站配置/<key>.json 的抓取规则，抓该站列表页的条目与封面缩略图，
      写出 行业消息/<key>/目录.json（schema: gameplug.site_catalog/1.0）和 covers/。
输入｜命令行 --site <key> [--pages N] [--no-covers]；也可当模块用：crawl("opengameart", 2)
输出｜控制台一行摘要；数据落盘到 行业消息/<key>/目录.json

配置字段（行业消息/素材站配置/<key>.json）：
  key                站点标识（英文小写，和文件夹同名）
  site_title         站点显示名
  source_url         列表页入口地址（原样展示用）
  list_url           翻页地址模板：{source_url} 会换成 source_url，{page} 是页码
  start_page         起始页码，默认 0（Drupal 的 ?page=0 是第一页；?page=1 起算的站填 1）
  max_pages          最多抓几页
  request_delay_sec  两个列表页之间的间隔秒数（照站点 robots.txt 的 Crawl-delay 填）
  charset            页面编码，默认 utf-8
  base_url           相对链接的拼接基准
  item_selector      每个条目卡片的 CSS 选择器
  title              {selector} 取文本
  url                {selector, attr:"href"}
  cover              {selector, attr:"src"}
  categories         {static:[...]} 或 {selector, all:true}
  slug               {from:"url"}：按 url 最后一段生成（默认）
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path

_RAW_ROOT = Path(__file__).resolve().parents[2]
if str(_RAW_ROOT) not in sys.path:
    sys.path.insert(0, str(_RAW_ROOT))
try:
    from path_layout import LayoutPath
except Exception:  # 中文结构布局
    from 路径布局 import LayoutPath

import requests
from bs4 import BeautifulSoup

ROOT = LayoutPath(Path(__file__).resolve().parents[2])  # 仓库根（兼容中英文结构）
MSG_DIR = ROOT / "industry-news"
CONFIG_DIR = MSG_DIR / "asset-site-configs"
SCHEMA_CATALOG = "gameplug.site_catalog/1.0"
SCHEMA_CONFIG = "gameplug.site_crawl_config/1.0"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
HEADERS = {"User-Agent": UA, "Accept-Language": "en-US,en;q=0.9,zh-CN;q=0.8"}
COVER_EXTS = (".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg")


def _now_ms():
    return int(time.time() * 1000)


def _site_dir(key):
    return MSG_DIR / key


def load_config(key):
    """读某个站的抓取配置；没有配置就报错（新站=先写一份配置）。"""
    path = CONFIG_DIR / (key + ".json")
    if not path.exists():
        raise FileNotFoundError("找不到素材站配置：%s" % path)
    cfg = json.loads(path.read_text(encoding="utf-8-sig"))
    if not isinstance(cfg, dict):
        raise ValueError("素材站配置不是 JSON 对象：%s" % path)
    cfg.setdefault("key", key)
    return cfg


def _fetch_text(url, cfg, timeout=30):
    r = requests.get(url, headers=HEADERS, timeout=timeout)
    r.raise_for_status()
    enc = cfg.get("charset") or "utf-8"
    return r.content.decode(enc, errors="replace")


def _pick(node, spec, base_url):
    """按字段配置从卡片节点抽值：字符串=取文本；对象={selector, attr, all, static, absolute}。"""
    if spec is None:
        return ""
    if isinstance(spec, str):
        spec = {"selector": spec}
    if "static" in spec:
        return spec.get("static")
    sel = spec.get("selector")
    if not sel:
        return [] if spec.get("all") else ""
    els = node.select(sel)
    attr = spec.get("attr")

    def val(el):
        v = el.get(attr, "") if attr else el.get_text(" ", strip=True)
        v = (v or "").strip()
        if v and spec.get("absolute"):
            v = urllib.parse.urljoin(base_url, v)
        return v

    if spec.get("all"):
        out = []
        for el in els:
            v = val(el)
            if v:
                out.append(v)
        return out
    return val(els[0]) if els else ""


def _make_slug(url, fallback=""):
    path = urllib.parse.urlparse(url).path.rstrip("/")
    seg = urllib.parse.unquote(path.rsplit("/", 1)[-1]) if path else ""
    seg = re.sub(r"[^a-z0-9]+", "-", seg.lower()).strip("-")[:80]
    if not seg:
        seg = hashlib.sha1((url or fallback).encode("utf-8")).hexdigest()[:10]
    return seg


def _download_cover(it, cover_dir, referer):
    url = it.get("cover_remote") or ""
    if not url:
        return ""
    ext = Path(urllib.parse.urlparse(url).path).suffix.lower()
    if ext == ".jpeg":
        ext = ".jpg"
    if ext not in COVER_EXTS:
        ext = ".png"
    name = it["slug"] + ext
    dest = cover_dir / name
    if dest.exists() and dest.stat().st_size > 0:
        return "covers/" + name
    try:
        r = requests.get(url, headers=dict(HEADERS, Referer=referer), timeout=25)
        r.raise_for_status()
        raw = r.content
        if not raw or len(raw) > 4 * 1024 * 1024:
            return url
        dest.parent.mkdir(parents=True, exist_ok=True)
        tmp = dest.with_suffix(dest.suffix + ".tmp")
        tmp.write_bytes(raw)
        os.replace(tmp, dest)
        return "covers/" + name
    except Exception:
        return url


def crawl(key, max_pages=None, covers=True):
    """抓一个站：按配置翻列表页 → 抽条目 → 下封面 → 写 行业消息/<key>/目录.json。"""
    cfg = load_config(key)
    base = cfg.get("base_url") or ""
    src = cfg.get("source_url") or ""
    tpl = cfg.get("list_url") or "{source_url}"
    start = int(cfg.get("start_page") or 0)
    pages = int(max_pages or cfg.get("max_pages") or 1)
    delay = float(cfg.get("request_delay_sec") or 0)
    item_sel = cfg.get("item_selector") or ""
    if not item_sel:
        raise ValueError("配置缺少 item_selector")

    items, seen = [], set()
    got_pages = 0
    for i in range(pages):
        url = tpl.format(source_url=src, page=start + i)
        if i > 0 and delay > 0:
            time.sleep(delay)
        html = _fetch_text(url, cfg)
        soup = BeautifulSoup(html, "lxml")
        nodes = soup.select(item_sel)
        if not nodes:
            break
        got_pages += 1
        for node in nodes:
            u = _pick(node, cfg.get("url"), base)
            if not u:
                continue
            if base:
                u = urllib.parse.urljoin(base, u)
            if u in seen:
                continue
            seen.add(u)
            title = _pick(node, cfg.get("title"), base) or ""
            cover = _pick(node, cfg.get("cover"), base) or ""
            if cover and base:
                cover = urllib.parse.urljoin(base, cover)
            cats = _pick(node, cfg.get("categories"), base)
            if isinstance(cats, str):
                cats = [cats] if cats else []
            slug = _make_slug(u, title)
            items.append({
                "id": key + "-" + slug,
                "title": str(title).strip(),
                "slug": slug,
                "url": u,
                "categories": list(cats or []),
                "cover_remote": cover,
            })

    out_dir = _site_dir(key)
    cover_dir = out_dir / "covers"
    if covers and items:
        with ThreadPoolExecutor(max_workers=4) as pool:
            got = list(pool.map(lambda it: _download_cover(it, cover_dir, src), items))
    else:
        got = [it.get("cover_remote") or "" for it in items]

    out_items, local_n = [], 0
    for it, cover in zip(items, got):
        if str(cover).startswith("covers/"):
            local_n += 1
        out_items.append({
            "id": it["id"],
            "title": it["title"],
            "slug": it["slug"],
            "url": it["url"],
            "categories": it["categories"],
            "cover": cover,
        })

    now = datetime.now()
    payload = {
        "schema": SCHEMA_CATALOG,
        "key": key,
        "title": (cfg.get("site_title") or key) + " 素材目录",
        "source_url": src,
        "version": now.strftime("%Y-%m-%d.%H%M"),
        "updated_at": now.strftime("%Y-%m-%d"),
        "fetched_at": _now_ms(),
        "count": len(out_items),
        "items": out_items,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / "catalog.json"
    tmp = target.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, target)
    return {"ok": True, "key": key, "count": len(out_items), "covers_local": local_n, "pages": got_pages, "path": str(target)}


def main(argv=None):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass
    ap = argparse.ArgumentParser(description="按配置抓取素材站目录")
    ap.add_argument("--site", required=True, help="站点标识，对应 行业消息/素材站配置/<site>.json")
    ap.add_argument("--pages", type=int, default=0, help="最多抓几页（覆盖配置里的 max_pages）")
    ap.add_argument("--no-covers", action="store_true", help="只抓目录不下载封面")
    args = ap.parse_args(argv)
    res = crawl(args.site, max_pages=(args.pages or None), covers=not args.no_covers)
    print("抓取完成：%s · %d 条 · %d 页 · 封面本地缓存 %d 张 · %s" % (
        res["key"], res["count"], res["pages"], res["covers_local"], res["path"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())