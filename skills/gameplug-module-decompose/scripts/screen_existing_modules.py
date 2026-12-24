# -*- coding: utf-8 -*-
"""模块拆解前置门禁：按功能描述扫描已有通用主模块与同功能来源模块。

作用：机械召回候选，不替人/AI 做最终归并判断。
输入：--name 功能名（必填）、--desc 功能说明、--tags 标签（逗号分隔）、--provides 接口 key（逗号分隔）
输出：JSON 或可读报告；列出最可能命中的 GM 主模块、接口线索、同功能来源模块与建议动作。
"""
import argparse
import json
import os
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

CJK = re.compile(r"[\u4e00-\u9fff]+")
EN = re.compile(r"[a-zA-Z][a-zA-Z0-9_.-]{1,}")


def repo_root():
    env = os.environ.get("GAMEPLUG_ROOT")
    if env:
        return LayoutPath(Path(env))
    return LayoutPath(Path(__file__).resolve().parents[3])


def tokens(text):
    s = (text or "").lower()
    out = set()
    for run in CJK.findall(s):
        if len(run) == 1:
            out.add(run)
        for i in range(len(run) - 1):
            out.add(run[i:i + 2])
    for w in EN.findall(s):
        if w not in {"the", "and", "for", "with", "module", "generic"}:
            out.add(w)
    return out


def score(query_tokens, query_tags, query_provides, doc_tokens, doc_tags, doc_provides):
    reasons = []
    score = 0.0
    qp = set(query_provides)
    dp = set(doc_provides or [])
    if qp & dp:
        score += 100
        reasons.append("接口 key 完全命中：" + "、".join(sorted(qp & dp)))
    qt = set(query_tags)
    dt = set(doc_tags or [])
    if qt & dt:
        score += 12 * len(qt & dt)
        reasons.append("标签重合：" + "、".join(sorted(qt & dt)))
    inter = query_tokens & doc_tokens
    union = query_tokens | doc_tokens
    if union:
        jac = len(inter) / float(len(union))
        score += round(jac * 80, 2)
        if inter:
            reasons.append("关键词重合 %d 个：%s" % (len(inter), "、".join(sorted(inter)[:10])))
    return round(score, 2), reasons


def flat(v):
    if isinstance(v, list):
        return " ".join(str(x) for x in v)
    return "" if v is None else str(v)


def load_json(p):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return None


def main():
    ap = argparse.ArgumentParser(description="拆解前置：扫描已有通用主模块候选")
    ap.add_argument("--name", required=True, help="待判定功能名")
    ap.add_argument("--desc", default="", help="功能说明/源码能力摘要")
    ap.add_argument("--tags", default="", help="标签，逗号分隔")
    ap.add_argument("--provides", default="", help="接口 key，逗号分隔")
    ap.add_argument("--top", type=int, default=8, help="返回候选数量")
    ap.add_argument("--json", action="store_true", help="输出 JSON")
    ap.add_argument("--out", default="", help="把筛查结果 JSON 写入指定文件")
    args = ap.parse_args()

    root = repo_root()
    generic_root = root / "游戏登记汇总" / "模块包" / "通用模块"
    idx = load_json(generic_root / "index.json") or {}
    ifaces = load_json(root / "游戏登记汇总" / "interfaces.json") or {}
    modules = load_json(root / "游戏登记汇总" / "modules.json") or {}

    tags = [x.strip() for x in re.split(r"[,，、]", args.tags) if x.strip()]
    provides = [x.strip() for x in re.split(r"[,，、]", args.provides) if x.strip()]
    qtext = " ".join([args.name, args.desc, " ".join(tags), " ".join(provides)])
    qt = tokens(qtext)

    gm_candidates = []
    for it in idx.get("items", []):
        code = it.get("code")
        d = load_json(generic_root / ("%s.json" % code)) or {}
        c = d.get("contract") or {}
        doc_text = " ".join([
            flat(d.get("name", it.get("name", ""))), flat(d.get("summary", "")),
            flat(c.get("core_capabilities")), flat(d.get("when_to_use")),
            flat(d.get("provides")), flat(d.get("tags")),
        ])
        sc, reasons = score(qt, tags, provides, tokens(doc_text), d.get("tags") or it.get("tags") or [], d.get("provides") or it.get("provides") or [])
        doc_name = flat(d.get("name", it.get("name", "")))
        qn = args.name.strip()
        if len(qn) >= 3 and qn in doc_name:
            sc = round(sc + 50, 2)
            reasons.insert(0, "模块名直接包含待判定功能名")
        if sc <= 0:
            continue
        gm_candidates.append({
            "code": code, "id": d.get("id", it.get("id")), "name": d.get("name", it.get("name")),
            "status": it.get("status"), "interface": (d.get("provides") or it.get("provides") or [None])[0],
            "tags": d.get("tags") or it.get("tags") or [], "score": sc, "reasons": reasons,
            "summary": flat(d.get("summary", "")), "standard_package": it.get("standard_package", ""),
        })
    gm_candidates.sort(key=lambda x: x["score"], reverse=True)
    gm_top = gm_candidates[:args.top]

    src_candidates = []
    for it in modules.get("items", []):
        if it.get("scope") != "functional":
            continue
        doc_text = " ".join([flat(it.get("name", "")), flat(it.get("desc", "")), flat(it.get("tags")), flat(it.get("provides"))])
        sc, reasons = score(qt, tags, provides, tokens(doc_text), it.get("tags") or [], it.get("provides") or [])
        if sc < 18:
            continue
        src_candidates.append({
            "id": it.get("id"), "name": it.get("name"), "desc": flat(it.get("desc", "")),
            "tags": it.get("tags") or [], "provides": it.get("provides") or [],
            "generic_id": it.get("generic_id", ""), "score": sc, "reasons": reasons,
        })
    src_candidates.sort(key=lambda x: x["score"], reverse=True)
    src_top = src_candidates[:args.top]

    iface_hits = []
    for it in (ifaces.get("items") or []):
        key = it.get("key", "")
        text = " ".join([key, it.get("title", ""), it.get("desc", ""), " ".join(it.get("tags") or [])])
        sc, reasons = score(qt, tags, provides, tokens(text), it.get("tags") or [], [key])
        if sc >= 15:
            iface_hits.append({"id": it.get("id"), "key": key, "title": it.get("title", ""), "score": sc, "reasons": reasons})
    iface_hits.sort(key=lambda x: x["score"], reverse=True)

    top_score = gm_top[0]["score"] if gm_top else 0
    if top_score >= 60:
        action = "likely_existing"
        advice = "高概率已有主模块：优先核对候选并归并到已有主模块（扩展契约 + 来源回挂），不要新建 GM。"
    elif top_score >= 30:
        action = "needs_ai_review"
        advice = "存在相似候选：由 AI 逐条阅读候选的 summary/契约后判断是归并已有主模块还是新建默认模块，并留筛查记录。"
    else:
        action = "likely_new"
        advice = "未召回明显已有主模块：AI 复核候选后可按新功能新建默认模块，但仍须先挂接口 key 再标准化。"

    result = {
        "query": {"name": args.name, "desc": args.desc, "tags": tags, "provides": provides},
        "action": action, "advice": advice,
        "gm_candidates": gm_top, "interface_candidates": iface_hits[:args.top], "source_candidates": src_top,
        "rule": "脚本只做机械召回；最终『归并/新建』由 AI 基于候选内容判定，并把判定结果写入拆解记录。",
    }
    if args.out:
        Path(args.out).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return
    print("筛查对象：" + args.name)
    if args.provides:
        print("指定接口：" + "、".join(provides))
    print("建议动作：" + action + " —— " + advice)
    print("\n[通用主模块候选]")
    if not gm_top:
        print("  （无）")
    for i, c in enumerate(gm_top, 1):
        print("  %d. %s %s | 接口 %s | 状态 %s | 分数 %s" % (i, c["code"], c["name"], c["interface"], c["status"], c["score"]))
        print("     理由：" + "；".join(c["reasons"]))
    if src_top:
        print("\n[同功能来源模块候选（若 generic_id 已填说明已归属）]")
        for i, c in enumerate(src_top, 1):
            print("  %d. %s %s | 分数 %s | generic_id=%s" % (i, c["id"], c["name"], c["score"], c["generic_id"] or "-"))
    if iface_hits:
        print("\n[接口候选]")
        for c in iface_hits:
            print("  %s %s %s | 分数 %s" % (c["id"], c["key"], c["title"], c["score"]))
    print("\n说明：" + result["rule"])


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8")
        except Exception:
            pass
    main()