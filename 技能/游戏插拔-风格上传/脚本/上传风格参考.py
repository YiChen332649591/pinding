# -*- coding: utf-8 -*-
"""把一张风格参考图上传/更新到 GamePlug 风格库（同时出现在「素材管理→风格库」与「游戏库→游戏风格」）。

用法示例：
  python upload_style_ref.py --image "C:\\tmp\\ref.png" ^
    --name "Q版卡通地牢射击风" ^
    --description "青绿石砖地牢、Q版骑士与骷髅怪..." ^
    --tags "Q版,卡通,地牢,俯视角" ^
    --gameplay-json "{\"genre\":\"2D 俯视角地牢射击\",\"view\":\"俯视角\"}"

说明：
- 会自动按图片 sha256 查重：已存在同图风格则更新该条，不重复新建。
- 未提供 --gameplay-json 时只作为美术风格入库；提供时同时回填「玩法回填」。
- 默认调用本机 http://127.0.0.1:8765 的平台接口，写入平台标准存储。
"""
import argparse
import base64
import hashlib
import json
import mimetypes
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]


def _request_json(url, payload=None, timeout=60):
    data = None
    headers = {}
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers, method="POST" if payload is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return json.loads(raw)
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError("HTTP %s: %s" % (e.code, body[:500]))
    except Exception as e:
        raise RuntimeError("请求失败 %s: %s" % (url, e))


def _load_gameplay(args):
    if args.gameplay_json:
        return json.loads(args.gameplay_json)
    if args.gameplay_file:
        return json.loads(Path(args.gameplay_file).read_text(encoding="utf-8"))
    return None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", required=True, help="本地图片绝对路径")
    ap.add_argument("--name", default="", help="风格名；留空由平台自动命名")
    ap.add_argument("--description", default="", help="风格描述")
    ap.add_argument("--tags", default="", help="逗号分隔标签，如：Q版,卡通,地牢")
    ap.add_argument("--gameplay-json", default="", help="玩法回填 JSON 字符串")
    ap.add_argument("--gameplay-file", default="", help="玩法回填 JSON 文件")
    ap.add_argument("--use-ai", action="store_true", help="允许平台调用已配置的 AI 做视觉识别")
    ap.add_argument("--server", default="http://127.0.0.1:8765")
    ap.add_argument("--no-dedupe", action="store_true", help="即使同图已存在也强制新建")
    args = ap.parse_args()

    img = Path(args.image).expanduser().resolve()
    if not img.is_file():
        print(json.dumps({"ok": False, "error": "图片不存在：%s" % img}, ensure_ascii=False))
        return 2
    raw = img.read_bytes()
    if not raw:
        print(json.dumps({"ok": False, "error": "图片内容为空"}, ensure_ascii=False))
        return 2
    if len(raw) > 12 * 1024 * 1024:
        print(json.dumps({"ok": False, "error": "图片太大，风格参考图最大 12MB"}, ensure_ascii=False))
        return 2
    sha = hashlib.sha256(raw).hexdigest()
    server = args.server.rstrip("/")
    gameplay = _load_gameplay(args)
    tags = [t.strip() for t in (args.tags or "").replace("，", ",").split(",") if t.strip()]

    # 查重：同 sha256 的已有风格直接更新，不重复新建
    existing = None
    try:
        listing = _request_json(server + "/api/asset-styles")
        for it in listing.get("items") or []:
            if it.get("ref_sha256") == sha:
                existing = it
                break
    except Exception as e:
        print(json.dumps({"ok": False, "error": "平台服务未启动或无法访问：%s" % e}, ensure_ascii=False))
        return 3

    if existing and not args.no_dedupe:
        sid = existing.get("id")
        payload = {"id": sid}
        if args.name:
            payload["name"] = args.name
        if args.description:
            payload["description"] = args.description
        if tags:
            payload["tags"] = tags
        if gameplay is not None:
            payload["gameplay"] = gameplay
        res = _request_json(server + "/api/asset-styles/save", payload)
        style = res.get("style") or existing
        action = "updated_existing"
    else:
        mime = mimetypes.guess_type(str(img))[0] or "image/png"
        data_url = "data:%s;base64,%s" % (mime, base64.b64encode(raw).decode("ascii"))
        up = {"filename": img.name, "name": args.name, "description": args.description,
              "data_url": data_url, "use_ai": bool(args.use_ai)}
        res = _request_json(server + "/api/asset-styles/upload", up)
        style = res.get("style") or {}
        sid = style.get("id")
        action = "created"
        payload = {"id": sid}
        changed = False
        if args.description and not style.get("description"):
            payload["description"] = args.description
            changed = True
        if tags:
            payload["tags"] = tags
            changed = True
        if gameplay is not None:
            payload["gameplay"] = gameplay
            changed = True
        if changed and sid:
            saved = _request_json(server + "/api/asset-styles/save", payload)
            style = saved.get("style") or style

    sid = style.get("id") or (existing or {}).get("id")
    out = {
        "ok": True,
        "action": action,
        "id": sid,
        "name": style.get("name") or args.name,
        "description": style.get("description") or args.description,
        "tags": style.get("tags") or tags,
        "ref_url": style.get("ref_url") or "",
        "ref_rel": style.get("ref_rel") or "",
        "has_gameplay": bool(style.get("gameplay")),
        "gameplay": style.get("gameplay") or None,
        "appears_in": ["素材管理→风格库（美术风格）", "游戏库→游戏风格（游戏项目风格）"],
    }
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())