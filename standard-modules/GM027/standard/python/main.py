# -*- coding: utf-8 -*-
"""GM027 音效合成与播放（audio.synth）标准逻辑：注册、播发、停止、音量与静音。"""
import json
VERSION = "1.0.0"
SAMPLE_RATE = 44100

def _clamp(v, lo, hi):
    return max(lo, min(hi, v))

class SoundSystem:
    def __init__(self):
        self.sounds = {}
        self.volume = 1.0
        self.muted = False
        self.playing = []
        self.plays = 0
        self.events = []

    def _event(self, kind, **data):
        ev = {"type": kind}; ev.update(data); self.events.append(ev); return ev

    def register_sound(self, key, spec):
        if not isinstance(key, str) or not key.strip() or not isinstance(spec, dict):
            return {"ok": False, "reason": "invalid_sound"}
        kind = str(spec.get("kind") or "synth")
        if kind not in ("synth", "file"):
            return {"ok": False, "reason": "invalid_kind"}
        if kind == "synth":
            freq = float(spec.get("freq") or 0); dur = float(spec.get("duration") or 0)
            if freq <= 0 or dur <= 0:
                return {"ok": False, "reason": "invalid_synth_params"}
            item = {"key": key.strip(), "kind": "synth", "wave": str(spec.get("wave") or "sine"),
                    "freq": freq, "duration": dur, "volume": _clamp(float(spec.get("volume", 1.0)), 0.0, 1.0)}
        else:
            path = str(spec.get("path") or "")
            if not path:
                return {"ok": False, "reason": "missing_path"}
            item = {"key": key.strip(), "kind": "file", "path": path,
                    "volume": _clamp(float(spec.get("volume", 1.0)), 0.0, 1.0)}
        self.sounds[item["key"]] = item
        return {"ok": True, "sound": dict(item)}

    def play_sound(self, key):
        item = self.sounds.get(key)
        if item is None:
            self._event("sound_missing", key=key)
            return {"ok": False, "reason": "missing", "key": key, "silent": True}
        self.plays += 1
        self._event("sound_played", key=key)
        if self.muted or self.volume <= 0:
            return {"ok": True, "key": key, "muted": self.muted, "silent": True, "volume": 0.0}
        gain = round(self.volume * item["volume"], 4)
        if item["kind"] == "synth":
            out = {"ok": True, "key": key, "kind": "synth", "wave": item["wave"], "freq": item["freq"],
                   "samples": int(round(item["duration"] * SAMPLE_RATE)), "gain": gain, "silent": False}
        else:
            out = {"ok": True, "key": key, "kind": "file", "path": item["path"], "gain": gain, "silent": False}
        if key not in self.playing:
            self.playing.append(key)
        return out

    def stop_sound(self, key):
        if key not in self.playing:
            return {"ok": False, "reason": "not_playing", "key": key}
        self.playing.remove(key)
        self._event("sound_stopped", key=key)
        return {"ok": True, "key": key, "playing": list(self.playing)}

    def set_volume(self, v):
        self.volume = _clamp(float(v), 0.0, 1.0)
        return {"ok": True, "volume": round(self.volume, 4)}

    def set_muted(self, muted):
        self.muted = bool(muted)
        return {"ok": True, "muted": self.muted}

    def list_sounds(self):
        return [dict(self.sounds[k]) for k in sorted(self.sounds)]

    def view_state(self):
        return {"sounds": len(self.sounds), "volume": round(self.volume, 4), "muted": self.muted,
                "playing": list(self.playing), "plays": self.plays}

def demo():
    c = SoundSystem(); c.register_sound("click", {"kind": "synth", "wave": "square", "freq": 880, "duration": 0.08})
    return {"play": c.play_sound("click"), "missing": c.play_sound("x"), "state": c.view_state()}

if __name__ == "__main__":
    print(json.dumps(demo(), ensure_ascii=False, indent=2))
