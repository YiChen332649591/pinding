# -*- coding: utf-8 -*-
r"""校验游戏插拔平台 游戏登记汇总/modules.json 的模块索引。
用法: python validate_modules.py [modules.json 路径]
仓库根目录默认按本脚本位置向上三级定位，也可用环境变量 GAMEPLUG_ROOT 指定。
只读校验，不改任何文件。退出码 0=通过，1=有错误。
"""
import json
import os
import sys
from pathlib import Path

_RAW_ROOT = Path(__file__).resolve().parents[3]
if str(_RAW_ROOT) not in sys.path:
    sys.path.insert(0, str(_RAW_ROOT))
try:
    from path_layout import LayoutPath
except Exception:  # 中文结构布局
    from 路径布局 import LayoutPath

ROOT = LayoutPath(Path(os.environ.get("GAMEPLUG_ROOT") or Path(__file__).resolve().parents[3]))
DEFAULT = ROOT / "game-registry" / "modules.json"

ALLOWED_TAGS = {
    # 内容对象
    "玩家角色", "怪物", "武器弹道", "物品遗物",
    # 玩法系统
    "移动AI", "战斗射击", "升级成长", "奖励掉落", "局内构筑", "场景关卡",
    "难度节奏", "存档进度", "音频反馈", "UI交互",
    # 工程结构
    "入口启动", "核心底座", "数据配置", "渲染表现", "素材文档工具",
}
SCOPES = {
    "engineering": {"文档", "依赖", "素材", "许可", "源码", "工具"},
    "functional": {"入口", "底座", "数据表", "玩法系统", "表现", "界面"},
}
REQUIRED = (
    "id", "code", "game_id", "name", "rel", "path", "is_dir", "kind",
    "tags", "desc", "provides", "requires", "version", "scope", "role",
)


def main():
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT
    errors = []
    if not path.exists():
        print("ERROR: 文件不存在:", path)
        return 1
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception as e:
        print("ERROR: JSON 解析失败:", e)
        return 1

    schema = data.get("schema", "")
    if not str(schema).startswith("gameplug.modules/"):
        errors.append("schema 不是 gameplug.modules/*: %r" % schema)
    games = data.get("games")
    items = data.get("items")
    if not isinstance(games, dict) or not games:
        errors.append("games 为空或不是对象")
        games = {}
    if not isinstance(items, list):
        errors.append("items 不是数组")
        items = []

    seen_ids, seen_codes = set(), set()
    by_game = {}
    for i, m in enumerate(items):
        tag = "items[%d]" % i
        if not isinstance(m, dict):
            errors.append(tag + " 不是对象")
            continue
        for k in REQUIRED:
            if k not in m:
                errors.append("%s 缺少字段 %s" % (tag, k))
        mid, code, gid = m.get("id"), m.get("code"), m.get("game_id")
        label = "%s(%s)" % (mid, code)
        if mid in seen_ids:
            errors.append("%s id 重复" % label)
        seen_ids.add(mid)
        if code in seen_codes:
            errors.append("%s code 重复" % label)
        seen_codes.add(code)
        if gid not in games:
            errors.append("%s 的 game_id 不在 games 中: %r" % (label, gid))
        g = games.get(gid) or {}
        root_rel = str(g.get("root") or "").rstrip("/")
        rel = str(m.get("rel") or "").replace("\\", "/")
        p = str(m.get("path") or "").replace("\\", "/")
        if root_rel and p != root_rel + "/" + rel:
            errors.append("%s path 与 root/rel 不一致: %s != %s/%s" % (label, p, root_rel, rel))
        if p and not (ROOT / p).exists():
            errors.append("%s 引用路径不存在: %s" % (label, p))
        scope, role = m.get("scope"), m.get("role")
        if scope not in SCOPES:
            errors.append("%s scope 非法: %r" % (label, scope))
        elif role not in SCOPES[scope]:
            errors.append("%s role 不属于 scope=%s: %r" % (label, scope, role))
        tags = m.get("tags")
        if not isinstance(tags, list) or not tags:
            errors.append("%s tags 为空" % label)
        else:
            bad = [t for t in tags if t not in ALLOWED_TAGS]
            if bad:
                errors.append("%s tags 不在允许列表: %s" % (label, bad))
        if not m.get("name"):
            errors.append("%s name 为空" % label)
        if not m.get("desc"):
            errors.append("%s desc 为空" % label)
        by_game[gid] = by_game.get(gid, 0) + 1

    for gid, g in games.items():
        root_rel = str(g.get("root") or "").replace("\\", "/").rstrip("/")
        if not root_rel:
            errors.append("games[%s] 缺少 root" % gid)
        elif not (ROOT / root_rel).exists():
            errors.append("games[%s] root 不存在: %s" % (gid, root_rel))
        if not isinstance(g.get("facets"), dict) or not g.get("facets"):
            errors.append("games[%s] 缺少 facets" % gid)

    print("仓库根:", ROOT)
    print("文件:", path)
    print("schema:", schema)
    print("项目数:", len(games), "模块数:", len(items))
    for gid, g in games.items():
        print("  - %s %s: %d 个模块" % (gid, (g or {}).get("name", ""), by_game.get(gid, 0)))
    if errors:
        print("\n发现 %d 个问题:" % len(errors))
        for e in errors[:80]:
            print(" -", e)
        return 1
    print("校验通过：字段、编号、角色/标签、路径全部正常。")
    return 0


if __name__ == "__main__":
    sys.exit(main())