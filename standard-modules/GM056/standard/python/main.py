# -*- coding: utf-8 -*-
"""GM056 枪口锚点与投射物同步（combat.muzzle）标准逻辑。

2D 俯视角下武器「握把 → 枪口 → 子弹头」的唯一几何来源：
- 握把挂在人物手位（随 facing 左右镜像）；枪口相对握把按武器局部坐标 + 瞄准角旋转；朝左时上下翻转保持握把在下；
- fire() 的子弹出生点直接取 muzzle_world() 的同一个点，子弹方向 = 枪口方向，杜绝「画出来的枪口」与「子弹出生点」两张皮；
- 贴脸目标时把出生点截到目标身前（不截会从怪背后出生打不中）；支持多枪管、霰弹多弹丸扇形、持续光束/火焰的枪口起点；
- 开火后的后坐力/枪口火光由 get_view() 统一给出：枪口点、后坐缩进像素、火光锚点都用同一份几何。
"""
from __future__ import annotations

import copy
import math

VERSION = "1.0.0"

DEFAULT_CONFIG = {
    "flash_duration": 0.07,
    "recoil_px": 3.0,
    "flip_y_left": True,
    "max_muzzles": 8,
    "max_pellets": 64,
    "near_clamp_clearance": 4.0,
}
DEFAULT_MUZZLE = {"x": 20.0, "y": 0.0}


def _finite(v):
    if isinstance(v, bool) or v is None:
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return f


def _int_in_range(v, lo, hi):
    if isinstance(v, bool):
        return None
    f = _finite(v)
    if f is None or f != int(f):
        return None
    i = int(f)
    if i < lo or i > hi:
        return None
    return i


def _rad(deg):
    return deg * math.pi / 180.0


def _deg(rad):
    return rad * 180.0 / math.pi


def default_weapons():
    """内置 5 把示例武器（数值取自《萌怪围城》实机：手位 (24, -8.6)，枪口相对握把局部坐标）。"""
    return [
        {"id": "pistol", "name": "手枪", "hand": {"x": 24, "y": -8.6}, "muzzles": [{"x": 27, "y": -5}],
         "recoil": 3, "flash_duration": 0.07, "pellets": 1, "spread_deg": 0, "speed": 620, "bullet_radius": 4, "color": "#ffd76a"},
        {"id": "rifle", "name": "步枪", "hand": {"x": 24, "y": -8.6}, "muzzles": [{"x": 44, "y": -4}],
         "recoil": 3, "flash_duration": 0.07, "pellets": 1, "spread_deg": 0, "speed": 720, "bullet_radius": 4, "color": "#8fd3ff"},
        {"id": "shotgun", "name": "霰弹枪", "hand": {"x": 24, "y": -8.6}, "muzzles": [{"x": 40, "y": -5}],
         "recoil": 4, "flash_duration": 0.07, "pellets": 5, "spread_deg": 16, "speed": 560, "bullet_radius": 4, "color": "#ffb46b"},
        {"id": "twin_cannon", "name": "双管机炮", "hand": {"x": 24, "y": -8.6},
         "muzzles": [{"x": 32, "y": -6}, {"x": 32, "y": 6}],
         "recoil": 3, "flash_duration": 0.07, "pellets": 2, "spread_deg": 0, "speed": 660, "bullet_radius": 4, "color": "#ff8a8a"},
        {"id": "staff", "name": "法杖", "hand": {"x": 24, "y": -8.6}, "muzzles": [{"x": 42, "y": -3, "angle_deg": 0}],
         "recoil": 2, "flash_duration": 0.07, "pellets": 1, "spread_deg": 0, "speed": 480, "bullet_radius": 5, "color": "#b388ff"},
    ]


class MuzzleSync:
    def __init__(self, config=None, with_defaults=True):
        cfg = dict(DEFAULT_CONFIG)
        if isinstance(config, dict):
            for k in list(cfg.keys()):
                if k in config:
                    cfg[k] = config[k]
        self.config = cfg
        self.reset()
        if with_defaults:
            for w in default_weapons():
                self.register_weapon(w)

    # ---------- 基础 ----------
    def reset(self):
        self.weapons = {}
        self.actors = {}
        self.stats = {"fires": 0, "bullets": 0, "clamped": 0, "flashes_started": 0, "ticks": 0}
        self.events = []

    def _emit(self, kind, **payload):
        ev = {"seq": len(self.events) + 1, "type": kind}
        ev.update(payload)
        self.events.append(ev)
        return ev

    def drain_events(self):
        out = copy.deepcopy(self.events)
        self.events = []
        return out

    # ---------- 武器 ----------
    def register_weapon(self, spec):
        if not isinstance(spec, dict):
            return {"ok": False, "reason": "invalid_weapon_spec"}
        wid = spec.get("id")
        if not isinstance(wid, str) or not wid.strip():
            return {"ok": False, "reason": "invalid_weapon_id"}
        wid = wid.strip()
        hand = spec.get("hand", {"x": 0, "y": 0})
        if not isinstance(hand, dict):
            return {"ok": False, "reason": "invalid_hand"}
        hx = _finite(hand.get("x", 0))
        hy = _finite(hand.get("y", 0))
        if hx is None or hy is None:
            return {"ok": False, "reason": "invalid_hand"}
        raw_muzzles = spec.get("muzzles")
        if raw_muzzles is None and isinstance(spec.get("muzzle"), dict):
            raw_muzzles = [spec["muzzle"]]
        if raw_muzzles is None:
            raw_muzzles = [dict(DEFAULT_MUZZLE)]
        if not isinstance(raw_muzzles, list) or not raw_muzzles:
            return {"ok": False, "reason": "invalid_muzzles"}
        if len(raw_muzzles) > int(self.config.get("max_muzzles", 8)):
            return {"ok": False, "reason": "too_many_muzzles"}
        muzzles = []
        for m in raw_muzzles:
            if not isinstance(m, dict):
                return {"ok": False, "reason": "invalid_muzzle"}
            mx = _finite(m.get("x"))
            my = _finite(m.get("y"))
            ad = _finite(m.get("angle_deg", 0))
            if mx is None or my is None or ad is None:
                return {"ok": False, "reason": "invalid_muzzle"}
            muzzles.append({"x": mx, "y": my, "angle_deg": ad})
        flip = spec.get("flip_y_left", self.config.get("flip_y_left", True))
        if not isinstance(flip, bool):
            return {"ok": False, "reason": "invalid_flip_y_left"}
        recoil = _finite(spec.get("recoil", self.config.get("recoil_px", 3.0)))
        if recoil is None or recoil < 0:
            return {"ok": False, "reason": "invalid_recoil"}
        fd = _finite(spec.get("flash_duration", self.config.get("flash_duration", 0.07)))
        if fd is None or fd <= 0:
            return {"ok": False, "reason": "invalid_flash_duration"}
        pellets = _int_in_range(spec.get("pellets", 1), 1, int(self.config.get("max_pellets", 64)))
        if pellets is None:
            return {"ok": False, "reason": "invalid_pellets"}
        spread = _finite(spec.get("spread_deg", 0))
        if spread is None or spread < 0 or spread > 360:
            return {"ok": False, "reason": "invalid_spread"}
        br = _finite(spec.get("bullet_radius", 4))
        if br is None or br < 0:
            return {"ok": False, "reason": "invalid_bullet_radius"}
        speed = _finite(spec.get("speed", 600))
        if speed is None or speed < 0:
            return {"ok": False, "reason": "invalid_speed"}
        color = spec.get("color", "#ffd76a")
        if not isinstance(color, str) or not color:
            color = "#ffd76a"
        name = spec.get("name", wid)
        if not isinstance(name, str) or not name:
            name = wid
        w = {"id": wid, "name": name, "hand": {"x": hx, "y": hy}, "muzzles": muzzles,
             "flip_y_left": flip, "recoil": recoil, "flash_duration": fd,
             "pellets": pellets, "spread_deg": spread, "bullet_radius": br,
             "speed": speed, "color": color}
        replaced = wid in self.weapons
        self.weapons[wid] = w
        self._emit("weapon_registered", weapon_id=wid, replaced=replaced)
        return {"ok": True, "weapon": copy.deepcopy(w), "replaced": replaced}

    def get_weapon(self, weapon_id):
        w = self.weapons.get(weapon_id)
        return copy.deepcopy(w) if w is not None else None

    def list_weapons(self):
        return list(self.weapons.keys())

    def remove_weapon(self, weapon_id):
        if weapon_id not in self.weapons:
            return {"ok": False, "reason": "unknown_weapon"}
        for a in self.actors.values():
            if a["weapon_id"] == weapon_id:
                return {"ok": False, "reason": "weapon_in_use"}
        del self.weapons[weapon_id]
        self._emit("weapon_removed", weapon_id=weapon_id)
        return {"ok": True}

    # ---------- 角色 ----------
    def set_actor(self, actor_id, pose):
        if not isinstance(actor_id, str) or not actor_id.strip():
            return {"ok": False, "reason": "invalid_actor_id"}
        actor_id = actor_id.strip()
        if not isinstance(pose, dict):
            return {"ok": False, "reason": "invalid_pose"}
        cur = self.actors.get(actor_id)
        x = _finite(pose.get("x", cur["x"] if cur else None))
        y = _finite(pose.get("y", cur["y"] if cur else None))
        if x is None or y is None:
            return {"ok": False, "reason": "invalid_position"}
        facing_raw = pose.get("facing", cur["facing"] if cur else 1)
        fv = _finite(facing_raw)
        if fv is None or fv == 0:
            return {"ok": False, "reason": "invalid_facing"}
        facing = 1 if fv > 0 else -1
        wid = pose.get("weapon_id", cur["weapon_id"] if cur else None)
        if not isinstance(wid, str) or wid not in self.weapons:
            return {"ok": False, "reason": "unknown_weapon"}
        aim = pose.get("aim_angle", cur["aim_angle"] if cur else None)
        if aim is not None:
            aim = _finite(aim)
            if aim is None:
                return {"ok": False, "reason": "invalid_aim_angle"}
        flash = cur["flash"] if (cur and cur["weapon_id"] == wid) else None
        self.actors[actor_id] = {"id": actor_id, "x": x, "y": y, "facing": facing,
                                 "aim_angle": aim, "weapon_id": wid, "flash": flash}
        self._emit("actor_set", actor_id=actor_id, weapon_id=wid)
        return {"ok": True, "actor": copy.deepcopy(self.actors[actor_id])}

    def move_actor(self, actor_id, x, y):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        fx = _finite(x)
        fy = _finite(y)
        if fx is None or fy is None:
            return {"ok": False, "reason": "invalid_position"}
        a["x"] = fx
        a["y"] = fy
        return {"ok": True, "x": fx, "y": fy}

    def set_facing(self, actor_id, facing):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        fv = _finite(facing)
        if fv is None or fv == 0:
            return {"ok": False, "reason": "invalid_facing"}
        a["facing"] = 1 if fv > 0 else -1
        return {"ok": True, "facing": a["facing"]}

    def set_aim(self, actor_id, angle=None, angle_deg=None, target=None):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        if angle_deg is not None:
            v = _finite(angle_deg)
            if v is None:
                return {"ok": False, "reason": "invalid_angle"}
            aigo = _rad(v)
        elif angle is not None:
            v = _finite(angle)
            if v is None:
                return {"ok": False, "reason": "invalid_angle"}
            aigo = v
        elif isinstance(target, dict):
            tx = _finite(target.get("x"))
            ty = _finite(target.get("y"))
            if tx is None or ty is None:
                return {"ok": False, "reason": "invalid_target"}
            aigo = math.atan2(ty - a["y"], tx - a["x"])
        else:
            return {"ok": False, "reason": "no_angle"}
        a["aim_angle"] = aigo
        self._emit("aim_changed", actor_id=actor_id, angle=aigo)
        return {"ok": True, "angle": aigo, "angle_deg": _deg(aigo)}

    def equip(self, actor_id, weapon_id):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        if not isinstance(weapon_id, str) or weapon_id not in self.weapons:
            return {"ok": False, "reason": "unknown_weapon"}
        if a["weapon_id"] != weapon_id:
            a["weapon_id"] = weapon_id
            a["flash"] = None
        self._emit("equip", actor_id=actor_id, weapon_id=weapon_id)
        return {"ok": True, "weapon_id": weapon_id}

    # ---------- 几何 ----------
    def _resolve_angle(self, a, opts):
        if isinstance(opts, dict):
            if opts.get("angle") is not None:
                v = _finite(opts.get("angle"))
                if v is None:
                    return None, "invalid_angle"
                return v, None
            if opts.get("angle_deg") is not None:
                v = _finite(opts.get("angle_deg"))
                if v is None:
                    return None, "invalid_angle"
                return _rad(v), None
            t = opts.get("target")
            if isinstance(t, dict):
                tx = _finite(t.get("x"))
                ty = _finite(t.get("y"))
                if tx is None or ty is None:
                    return None, "invalid_target"
                return math.atan2(ty - a["y"], tx - a["x"]), None
        if a["aim_angle"] is not None:
            return a["aim_angle"], None
        return (math.pi if a["facing"] < 0 else 0.0), None

    def _geometry(self, a, w, angle, recoil_px):
        hand = {"x": a["x"] + a["facing"] * w["hand"]["x"], "y": a["y"] + w["hand"]["y"]}
        c = math.cos(angle)
        s = math.sin(angle)
        flip = -1 if (w["flip_y_left"] and c < -1e-12) else 1
        muzzles = []
        for i, m in enumerate(w["muzzles"]):
            tx = m["x"] - recoil_px
            ty = m["y"] * flip
            wx = hand["x"] + c * tx - s * ty
            wy = hand["y"] + s * tx + c * ty
            ba = angle + _rad(m["angle_deg"])
            muzzles.append({"barrel": i, "x": wx, "y": wy, "angle": ba, "angle_deg": _deg(ba)})
        return hand, flip, muzzles

    def muzzle_world(self, actor_id, opts=None):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        w = self.weapons[a["weapon_id"]]
        opts = opts if isinstance(opts, dict) else {}
        angle, err = self._resolve_angle(a, opts)
        if err:
            return {"ok": False, "reason": err}
        recoil_px = _finite(opts.get("recoil_px", 0.0))
        if recoil_px is None or recoil_px < 0:
            return {"ok": False, "reason": "invalid_recoil"}
        hand, flip, muzzles = self._geometry(a, w, angle, recoil_px)
        return {"ok": True, "actor_id": actor_id, "weapon_id": w["id"], "hand": hand,
                "angle": angle, "angle_deg": _deg(angle), "flip_y": flip, "recoil_px": recoil_px,
                "primary": copy.deepcopy(muzzles[0]), "muzzles": muzzles}

    # ---------- 开火 ----------
    def fire(self, actor_id, opts=None):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        w = self.weapons[a["weapon_id"]]
        opts = opts if isinstance(opts, dict) else {}
        angle, err = self._resolve_angle(a, opts)
        if err:
            return {"ok": False, "reason": err}
        tgt = None
        if opts.get("target") is not None:
            t = opts.get("target")
            if not isinstance(t, dict):
                return {"ok": False, "reason": "invalid_target"}
            tx = _finite(t.get("x"))
            ty = _finite(t.get("y"))
            tr = _finite(t.get("radius", 0))
            if tx is None or ty is None or tr is None or tr < 0:
                return {"ok": False, "reason": "invalid_target"}
            tgt = {"x": tx, "y": ty, "radius": tr}
        near_clamp = opts.get("near_clamp", True)
        if not isinstance(near_clamp, bool):
            return {"ok": False, "reason": "invalid_near_clamp"}
        clearance = _finite(opts.get("clearance", self.config.get("near_clamp_clearance", 4.0)))
        if clearance is None or clearance < 0:
            return {"ok": False, "reason": "invalid_clearance"}
        pellets = _int_in_range(opts.get("pellets", w["pellets"]), 1, int(self.config.get("max_pellets", 64)))
        if pellets is None:
            return {"ok": False, "reason": "invalid_pellets"}
        spread = _finite(opts.get("spread_deg", w["spread_deg"]))
        if spread is None or spread < 0 or spread > 360:
            return {"ok": False, "reason": "invalid_spread"}
        speed = _finite(opts.get("speed", w["speed"]))
        if speed is None or speed < 0:
            return {"ok": False, "reason": "invalid_speed"}
        turn = opts.get("turn", True)
        if not isinstance(turn, bool):
            return {"ok": False, "reason": "invalid_turn"}

        hand, flip, muzzles = self._geometry(a, w, angle, 0.0)
        bullets = []
        nclamp = 0
        for i in range(pellets):
            m = muzzles[i % len(muzzles)]
            off = 0.0
            if pellets > 1 and spread > 0:
                off = -spread / 2.0 + spread * i / float(pellets - 1)
            ba = m["angle"] + _rad(off)
            x = m["x"]
            y = m["y"]
            clamped = False
            if tgt is not None and near_clamp:
                muzzle_dist = math.hypot(x - a["x"], y - a["y"])
                limit = math.hypot(tgt["x"] - a["x"], tgt["y"] - a["y"]) - tgt["radius"] - clearance
                if limit < muzzle_dist:
                    cl = max(0.0, limit)
                    x = a["x"] + math.cos(ba) * cl
                    y = a["y"] + math.sin(ba) * cl
                    clamped = True
            bullets.append({"index": i, "barrel": m["barrel"], "x": x, "y": y,
                            "angle": ba, "angle_deg": _deg(ba),
                            "vx": math.cos(ba) * speed, "vy": math.sin(ba) * speed,
                            "clamped": clamped, "muzzle": {"x": m["x"], "y": m["y"]}})
            if clamped:
                nclamp += 1
        if turn:
            a["aim_angle"] = angle
        fd = w["flash_duration"]
        a["flash"] = {"t": fd, "duration": fd, "color": w["color"]}
        self.stats["fires"] += 1
        self.stats["bullets"] += len(bullets)
        self.stats["clamped"] += nclamp
        self.stats["flashes_started"] += 1
        primary = {"x": muzzles[0]["x"], "y": muzzles[0]["y"]}
        self._emit("flash_started", actor_id=actor_id, weapon_id=w["id"], x=primary["x"], y=primary["y"], duration=fd)
        self._emit("fire", actor_id=actor_id, weapon_id=w["id"], angle=angle, bullets=len(bullets), clamped=nclamp)
        return {"ok": True, "actor_id": actor_id, "weapon_id": w["id"], "angle": angle, "angle_deg": _deg(angle),
                "muzzle": primary, "bullets": bullets, "clamped": nclamp}

    def beam(self, actor_id, opts=None):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        w = self.weapons[a["weapon_id"]]
        opts = opts if isinstance(opts, dict) else {}
        range_ = _finite(opts.get("range"))
        if range_ is None or range_ <= 0:
            return {"ok": False, "reason": "invalid_range"}
        angle, err = self._resolve_angle(a, opts)
        if err:
            return {"ok": False, "reason": err}
        turn = opts.get("turn", True)
        if not isinstance(turn, bool):
            return {"ok": False, "reason": "invalid_turn"}
        hand, flip, muzzles = self._geometry(a, w, angle, 0.0)
        o = muzzles[0]
        if turn:
            a["aim_angle"] = angle
        end = {"x": o["x"] + math.cos(angle) * range_, "y": o["y"] + math.sin(angle) * range_}
        return {"ok": True, "actor_id": actor_id, "weapon_id": w["id"], "origin": {"x": o["x"], "y": o["y"]},
                "angle": angle, "angle_deg": _deg(angle), "end": end, "range": range_}

    # ---------- 时间推进 / 视图 ----------
    def tick(self, dt):
        d = _finite(dt)
        if d is None or d < 0:
            return {"ok": False, "reason": "invalid_dt"}
        ended = []
        for aid, a in self.actors.items():
            f = a.get("flash")
            if f:
                f["t"] = max(0.0, f["t"] - d)
                if f["t"] <= 0.0:
                    a["flash"] = None
                    ended.append(aid)
                    self._emit("flash_ended", actor_id=aid)
        self.stats["ticks"] += 1
        return {"ok": True, "dt": d, "ended": ended}

    def get_view(self, actor_id):
        a = self.actors.get(actor_id)
        if a is None:
            return {"ok": False, "reason": "unknown_actor"}
        w = self.weapons[a["weapon_id"]]
        angle = a["aim_angle"] if a["aim_angle"] is not None else (math.pi if a["facing"] < 0 else 0.0)
        f = a.get("flash")
        recoil_px = 0.0
        flash_view = None
        if f:
            k = max(0.0, min(1.0, f["t"] / f["duration"])) if f["duration"] > 0 else 0.0
            recoil_px = w["recoil"] * k
            flash_view = {"active": True, "t": f["t"], "duration": f["duration"], "alpha": k, "color": f["color"]}
        hand, flip, muzzles = self._geometry(a, w, angle, recoil_px)
        _, _, rest_muzzles = self._geometry(a, w, angle, 0.0)
        return {"ok": True, "actor_id": actor_id, "weapon_id": w["id"], "weapon_name": w["name"],
                "x": a["x"], "y": a["y"], "facing": a["facing"],
                "hand": hand, "angle": angle, "angle_deg": _deg(angle), "flip_y": flip, "recoil_px": recoil_px,
                "muzzle": {"x": muzzles[0]["x"], "y": muzzles[0]["y"]},
                "rest_muzzle": {"x": rest_muzzles[0]["x"], "y": rest_muzzles[0]["y"]},
                "muzzles": muzzles, "rest_muzzles": rest_muzzles, "flash": flash_view}

    def snapshot(self):
        return {"version": VERSION, "config": copy.deepcopy(self.config), "weapons": copy.deepcopy(self.weapons),
                "actors": copy.deepcopy(self.actors), "stats": copy.deepcopy(self.stats)}


def create_muzzle_sync(config=None, with_defaults=True):
    return MuzzleSync(config=config, with_defaults=with_defaults)


if __name__ == "__main__":
    ms = create_muzzle_sync()
    print("weapons:", ms.list_weapons())
    r = ms.set_actor("hero", {"x": 0, "y": 0, "facing": 1, "weapon_id": "pistol"})
    print("actor:", r["ok"])
    print("muzzle:", ms.muzzle_world("hero")["primary"])
    shot = ms.fire("hero", {"angle_deg": 0})
    print("bullet[0]:", shot["bullets"][0]["x"], shot["bullets"][0]["y"], "muzzle:", shot["muzzle"])
    print("view:", ms.get_view("hero"))
    print("tick:", ms.tick(0.1))