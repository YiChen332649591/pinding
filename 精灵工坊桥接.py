"""agent-sprite-forge（ASF v0.7.0，MIT）确定性脚本桥接层。

作用：把 vendor 到 tools/sprite_forge/ 的 ASF 脚本包成平台可调用的几个函数，
供制作工坊 ④「精灵表 · 像素动画」做切帧增强（去背 / 对位 / 锁色 / 质检 / 引擎导出）。
输入输出一律用 Pillow RGBA 图或普通 dict，不把 ASF 的对象漏给 server.py。

对外函数：
  status()                      环境体检（脚本是否齐全、numpy/scipy/PIL/ffmpeg 版本）
  matte(img, key, quality)      去背：forge_matte.key_still
  align_frames(frames, mode)    对位 / 统一脚线（纯 Pillow，按不透明包围盒摆位）
  lock_palette(frames, colors)  全局锁色板：forge_palette.build_palette + quantize_sequence
  qc_spill(sheet_path, ...)     子进程跑 sheet_qc.py spill（跨格溢出 / 空帧 / 安全框）
  qc_frames(frame_paths, ...)   子进程跑 sheet_qc.py frames（身份 / 重复 / 基线 / 接缝）
  export_animation_json(...)    子进程跑 engine_export.py package（animation.json 3.0 动画包）
  export_engine_bundle(...)     子进程跑 build_animation_clips.py + export_engine.py（Aseprite / Godot）
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

try:
    from path_layout import LayoutPath
except Exception:  # 中文结构布局
    from 路径布局 import LayoutPath

_ROOT = LayoutPath(Path(__file__).resolve().parent)
VENDOR_DIR = _ROOT / "tools" / "sprite_forge"
VENDOR_FILES = [
    "forge_core.py", "forge_matte.py", "forge_palette.py", "forge_av.py",
    "sheet_qc.py", "build_animation_clips.py", "export_engine.py", "engine_export.py",
]
_MISSING = object()


def _jsonable(obj):
    """把 numpy 标量 / 数组 / 元组递归转成可 json.dumps 的普通类型。"""
    if obj is None or isinstance(obj, (str, bool, int)):
        return obj
    if isinstance(obj, float):
        return obj if obj == obj and obj not in (float("inf"), float("-inf")) else None
    if isinstance(obj, dict):
        return {str(k): _jsonable(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_jsonable(v) for v in obj]
    if hasattr(obj, "tolist"):
        try:
            return _jsonable(obj.tolist())
        except Exception:
            return str(obj)
    if hasattr(obj, "item"):
        try:
            return _jsonable(obj.item())
        except Exception:
            return str(obj)
    return str(obj)


def _asf():
    """延迟把 vendor 目录加进 sys.path 并导入 forge_matte / forge_palette。"""
    v = str(VENDOR_DIR)
    if v not in sys.path:
        sys.path.insert(0, v)
    try:
        import forge_matte  # noqa: E402
    except Exception:
        import 精灵工坊去背 as forge_matte  # noqa: E402
    try:
        import forge_palette  # noqa: E402
    except Exception:
        import 精灵工坊调色板 as forge_palette  # noqa: E402
    return forge_matte, forge_palette


def _tool(name):
    return VENDOR_DIR / name


def _bundled_ffmpeg_dir():
    """随平台放在 tools/ffmpeg 下的 ffmpeg：返回含 ffmpeg 可执行文件的 bin 目录（找不到返回 ""）。"""
    base = VENDOR_DIR.parent / "ffmpeg"
    if not base.is_dir():
        return ""
    for exe in sorted(base.rglob("ffmpeg.exe" if os.name == "nt" else "ffmpeg")):
        if exe.parent.name == "bin":
            return str(exe.parent)
    return ""


def _py_env():
    env = dict(os.environ)
    env["PYTHONUTF8"] = "1"
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONPATH"] = str(VENDOR_DIR) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    fdir = _bundled_ffmpeg_dir()
    if fdir:
        env["PATH"] = fdir + os.pathsep + env.get("PATH", "")
    return env


def status():
    """环境体检：vendor 脚本是否齐全 + 依赖版本 + ffmpeg 是否在 PATH。"""
    info = {"vendor_dir": str(VENDOR_DIR), "present": [], "missing": []}
    for f in VENDOR_FILES:
        (info["present"] if _tool(f).exists() else info["missing"]).append(f)
    try:
        import PIL
        info["pillow"] = getattr(PIL, "__version__", "")
    except Exception:
        info["pillow"] = ""
    try:
        import numpy
        info["numpy"] = getattr(numpy, "__version__", "")
    except Exception:
        info["numpy"] = ""
    try:
        import scipy
        info["scipy"] = getattr(scipy, "__version__", "")
    except Exception:
        info["scipy"] = ""
    fdir = _bundled_ffmpeg_dir()
    info["ffmpeg"] = shutil.which("ffmpeg") or (os.path.join(fdir, "ffmpeg.exe" if os.name == "nt" else "ffmpeg") if fdir else "")
    info["ffprobe"] = shutil.which("ffprobe") or (os.path.join(fdir, "ffprobe.exe" if os.name == "nt" else "ffprobe") if fdir else "")
    info["ready"] = (not info["missing"]) and bool(info["numpy"]) and bool(info["scipy"]) and bool(info["pillow"])
    return info


def _run(argv, cwd=None, timeout=300):
    """跑一个 vendor 脚本并返回 (returncode, stdout, stderr)。"""
    try:
        p = subprocess.run(argv, cwd=str(cwd) if cwd else None, env=_py_env(),
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
        return p.returncode, p.stdout.decode("utf-8", errors="replace"), p.stderr.decode("utf-8", errors="replace")
    except subprocess.TimeoutExpired:
        return -9, "", "timeout after %ss" % timeout


def _err_tail(stdout, stderr, limit=600):
    tail = (stderr or "").strip() or (stdout or "").strip()
    lines = [ln for ln in tail.splitlines() if ln.strip()]
    return "\n".join(lines[-4:])[:limit]


# ---------------------------------------------------------------------------
# 去背 / 对位 / 锁色（同进程库调用）
# ---------------------------------------------------------------------------

def matte(img, key="auto", quality="auto"):
    """去背：ASF forge_matte.key_still。key: auto/magenta/green/blue/#rrggbb；quality: auto/soft/dominance/hard。
    返回 (PIL RGBA 图, info dict)。原图本身有真透明底且无关键色背景时返回原图（quality=native_alpha）。"""
    fm, _ = _asf()
    out, info = fm.key_still(img.convert("RGBA"), quality=(quality or "auto"), key=(key or "auto"))
    slim = {
        "quality": info.get("quality"),
        "requested_quality": info.get("requested_quality"),
        "key": info.get("key"),
        "key_estimate": info.get("key_estimate"),
        "key_material_share": info.get("key_material_share"),
        "interior_despill": info.get("interior_despill"),
        "qa": info.get("qa"),
        "alpha_extrema": list(out.getchannel("A").getextrema()),
    }
    return out.convert("RGBA"), _jsonable(slim)


def align_frames(frames, mode="feet", pad=1, alpha_solid=16):
    """对位：每帧按不透明包围盒（alpha >= alpha_solid）重新摆到同尺寸画布。
    mode=feet  统一脚线：包围盒底边落在 y = h - pad，水平居中；
    mode=center 居中：包围盒在画布正中。
    返回 (新帧列表, report dict：每帧位移 dx/dy 与内容盒)。"""
    from PIL import Image
    if not frames:
        return [], {"mode": mode, "pad": pad, "shifts": []}
    w, h = frames[0].size
    shifts = []
    out = []
    for fr in frames:
        a = fr.getchannel("A")
        mask = a.point(lambda v: 255 if v >= alpha_solid else 0)
        bbox = mask.getbbox()
        if not bbox:
            out.append(fr.copy())
            shifts.append({"dx": 0, "dy": 0, "bbox": None})
            continue
        x0, y0, x1, y1 = bbox
        bw, bh = x1 - x0, y1 - y0
        if mode == "feet":
            nx, ny = (w - bw) // 2, h - int(pad) - bh
        else:
            nx, ny = (w - bw) // 2, (h - bh) // 2
        dx, dy = nx - x0, ny - y0
        canvas = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        canvas.paste(fr, (dx, dy))
        out.append(canvas)
        shifts.append({"dx": dx, "dy": dy, "bbox": [nx, ny, nx + bw, ny + bh]})
    return out, _jsonable({"mode": mode, "pad": int(pad), "shifts": shifts})


def lock_palette(frames, colors=16, loop=True, seed=0):
    """锁色板：ASF forge_palette 全局学一张 k 色 OKLab 调色板（最多 colors 色），
    再用 quantize_sequence 带时域滞回量化全帧，减少帧间闪色。
    返回 (新帧列表, info dict：实际色数与 hex 列表)。"""
    from PIL import Image
    _, fp = _asf()
    pal = fp.build_palette(list(frames), k=int(colors), seed=int(seed))
    idx_list = fp.quantize_sequence(list(frames), pal, loop=bool(loop))
    out = [Image.fromarray(fp.render_indices(idx, pal).astype("uint8"), "RGBA") for idx in idx_list]
    return out, _jsonable({"colors": len(pal), "hex": list(pal.hex_colors), "transparent_index": pal.transparent_index})


# ---------------------------------------------------------------------------
# 质检（子进程 sheet_qc.py）
# ---------------------------------------------------------------------------

def _read_json(p):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except Exception:
        return {}


def _qc_envelope(out_dir, stdout):
    """从输出目录的 sheet-qc.json 或 stdout 末行 JSON 取 QA 信封摘要。"""
    doc = _read_json(Path(out_dir) / "sheet-qc.json")
    if doc:
        env = doc.get("envelope") if isinstance(doc.get("envelope"), dict) else doc
        return _jsonable({
            "status": env.get("status") or doc.get("status"),
            "check": env.get("check") or doc.get("check"),
            "failed": env.get("failed") or doc.get("failed") or [],
            "warnings": env.get("warnings") or doc.get("warnings") or [],
            "summary": env.get("summary") or doc.get("summary"),
        })
    for line in reversed((stdout or "").splitlines()):
        line = line.strip()
        if line.startswith("{"):
            try:
                return _jsonable(json.loads(line))
            except Exception:
                pass
    return {}


def qc_spill(sheet_path, rows, cols, out_dir, key="auto", timeout=180):
    """对原始精灵表跑 sheet_qc.py spill：跨格溢出 / 被切到边缘 / 空帧 / 边界带 / 安全框 / 碎点。"""
    out_dir = Path(out_dir)
    argv = [sys.executable, str(_tool("sheet_qc.py")), "spill", "--input", str(sheet_path),
            "--rows", str(int(rows)), "--cols", str(int(cols)), "--output-dir", str(out_dir),
            "--key", str(key or "auto")]
    rc, out, err = _run(argv, cwd=out_dir.parent, timeout=timeout)
    env = _qc_envelope(out_dir, out)
    files = [p for p in sorted(out_dir.glob("*")) if p.is_file()] if out_dir.exists() else []
    return {"ok": rc in (0, 4), "returncode": rc, "envelope": env,
            "files": [str(p) for p in files], "error": "" if rc in (0, 4) else _err_tail(out, err)}


def qc_frames(frame_paths, out_dir, cycle="none", key="none", timeout=180):
    """对切片后的帧跑 sheet_qc.py frames：身份一致 / 近似重复 / 相位覆盖 / 基线漂移 / 接缝。"""
    out_dir = Path(out_dir)
    argv = [sys.executable, str(_tool("sheet_qc.py")), "frames", "--frames"] + [str(p) for p in frame_paths] + [
        "--output-dir", str(out_dir), "--key", str(key or "none")]
    if cycle and cycle != "none":
        argv += ["--cycle", str(cycle)]
    rc, out, err = _run(argv, cwd=out_dir.parent, timeout=timeout)
    env = _qc_envelope(out_dir, out)
    files = [p for p in sorted(out_dir.glob("*")) if p.is_file()] if out_dir.exists() else []
    return {"ok": rc in (0, 4), "returncode": rc, "envelope": env,
            "files": [str(p) for p in files], "error": "" if rc in (0, 4) else _err_tail(out, err)}


# ---------------------------------------------------------------------------
# 引擎导出（子进程：engine_export.py / build_animation_clips.py + export_engine.py）
# ---------------------------------------------------------------------------

def write_frames(frames_dir, frames, prefix="clean_"):
    """把 RGBA 帧写成 PNG（clean_000.png…），返回路径列表。"""
    frames_dir = Path(frames_dir)
    frames_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for i, fr in enumerate(frames):
        p = frames_dir / ("%s%03d.png" % (prefix, i))
        fr.save(p, format="PNG")
        paths.append(p)
    return paths


def export_animation_json(frame_paths, name, fps, out_dir, loop=True, pixel_art=True, work_dir=None, timeout=300):
    """animation.json 3.0 动画包：engine_export.py package（--formats png 不需要 ffmpeg）。
    frame_paths: 已去背、同时含透明与可见像素的 RGBA PNG 帧文件路径列表。"""
    out_dir = Path(out_dir)
    argv = [sys.executable, str(_tool("engine_export.py")), "package",
            "--clean-dir", str(Path(frame_paths[0]).parent),
            "--output-dir", str(out_dir), "--name", str(name),
            "--fps", str(fps), "--formats", "png"]
    if loop:
        argv += ["--loop"]
    if pixel_art:
        argv += ["--pixel-art"]
    rc, out, err = _run(argv, cwd=work_dir or out_dir.parent, timeout=timeout)
    files = sorted(str(p) for p in out_dir.rglob("*") if p.is_file()) if out_dir.exists() else []
    doc = _read_json(out_dir / "animation.json") if out_dir.exists() else {}
    return {"ok": rc == 0, "returncode": rc, "files": files,
            "status": (doc.get("reviewStatus") if isinstance(doc, dict) else None) or "",
            "error": "" if rc == 0 else _err_tail(out, err)}


def export_engine_bundle(frame_paths, name, fps, anchor_px, out_clips_dir, out_export_dir, loop=True, work_dir=None, timeout=300):
    """Aseprite JSON 图集 + Godot SpriteFrames/Sprite3D：
    先 build_animation_clips.py（manifest v1 → animation-clips.json），再 export_engine.py --target all。"""
    frame_paths = [Path(p) for p in frame_paths]
    work_dir = Path(work_dir or frame_paths[0].parent)
    rel_frames = [os.path.relpath(str(p), str(work_dir)).replace("\\", "/") for p in frame_paths]
    manifest = {
        "schema": "generate2dsprite.animation_clips.v1",
        "frames": rel_frames,
        "anchor_px": [int(anchor_px[0]), int(anchor_px[1])],
        "clips": {"walk": {"frames": list(range(len(frame_paths))),
                           "duration_ms": int(max(20, round(1000.0 / max(1, int(fps))))),
                           "loop": bool(loop)}},
    }
    mpath = work_dir / "clips.json"
    mpath.write_text(json.dumps(manifest, ensure_ascii=False, indent=1), encoding="utf-8")
    rc1, out1, err1 = _run([sys.executable, str(_tool("build_animation_clips.py")),
                            "--manifest", str(mpath), "--output-dir", str(out_clips_dir)],
                           cwd=work_dir, timeout=timeout)
    clips_json = Path(out_clips_dir) / "animation-clips.json"
    if rc1 != 0 or not clips_json.exists():
        return {"ok": False, "stage": "build_animation_clips", "returncode": rc1, "files": [], "error": _err_tail(out1, err1)}
    rc2, out2, err2 = _run([sys.executable, str(_tool("export_engine.py")),
                            "--clips", str(clips_json), "--target", "all",
                            "--output-dir", str(out_export_dir), "--name", str(name)],
                           cwd=work_dir, timeout=timeout)
    files = sorted(str(p) for p in Path(out_clips_dir).rglob("*") if p.is_file()) if Path(out_clips_dir).exists() else []
    files += sorted(str(p) for p in Path(out_export_dir).rglob("*") if p.is_file()) if Path(out_export_dir).exists() else []
    doc = _read_json(Path(out_export_dir) / "engine-export.json")
    return {"ok": rc2 == 0, "stage": "export_engine", "returncode": rc2, "files": files,
            "clips_dir": str(out_clips_dir), "export_dir": str(out_export_dir),
            "status": (doc.get("reviewStatus") if isinstance(doc, dict) else None) or "",
            "error": "" if rc2 == 0 else _err_tail(out2, err2)}