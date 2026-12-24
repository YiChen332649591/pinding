# -*- coding: utf-8 -*-
import importlib.util, unittest
from pathlib import Path
P = Path(__file__).resolve().parents[1] / "standard" / "python" / "main.py"
spec = importlib.util.spec_from_file_location("gm027", P); gm = importlib.util.module_from_spec(spec); spec.loader.exec_module(gm)

class TestSoundSystem(unittest.TestCase):
    def test_register_synth_and_play(self):
        c = gm.SoundSystem(); self.assertTrue(c.register_sound("click", {"kind": "synth", "wave": "square", "freq": 880, "duration": 0.1})["ok"])
        r = c.play_sound("click"); self.assertTrue(r["ok"]); self.assertEqual(r["samples"], 4410); self.assertFalse(r["silent"])
    def test_register_file(self):
        c = gm.SoundSystem(); self.assertTrue(c.register_sound("bgm", {"kind": "file", "path": "a.ogg", "volume": 0.5})["ok"]); self.assertEqual(c.play_sound("bgm")["kind"], "file")
    def test_invalid_specs(self):
        c = gm.SoundSystem(); self.assertEqual(c.register_sound("x", {"kind": "synth", "freq": 0, "duration": 1})["reason"], "invalid_synth_params")
        self.assertEqual(c.register_sound("x", {"kind": "file"})["reason"], "missing_path")
        self.assertEqual(c.register_sound("x", {"kind": "bad"})["reason"], "invalid_kind")
    def test_missing_sound_silent(self):
        c = gm.SoundSystem(); r = c.play_sound("none"); self.assertFalse(r["ok"]); self.assertTrue(r["silent"]); self.assertEqual(c.plays, 0)
    def test_volume_and_mute(self):
        c = gm.SoundSystem(); c.register_sound("s", {"kind": "synth", "freq": 440, "duration": 0.5, "volume": 0.5}); c.set_volume(0.6); self.assertEqual(c.play_sound("s")["gain"], 0.3)
        c.set_muted(True); r = c.play_sound("s"); self.assertTrue(r["silent"]); self.assertTrue(r["muted"])
    def test_stop_sound(self):
        c = gm.SoundSystem(); c.register_sound("s", {"kind": "synth", "freq": 440, "duration": 0.5}); c.play_sound("s"); self.assertTrue(c.stop_sound("s")["ok"]); self.assertFalse(c.stop_sound("s")["ok"])
    def test_play_deduplicates_playing_list(self):
        c = gm.SoundSystem(); c.register_sound("s", {"kind": "synth", "freq": 440, "duration": 0.5}); c.play_sound("s"); c.play_sound("s"); self.assertEqual(c.view_state()["playing"], ["s"]); self.assertEqual(c.plays, 2)
    def test_clamps_volume(self):
        c = gm.SoundSystem(); self.assertEqual(c.set_volume(3)["volume"], 1.0); self.assertEqual(c.set_volume(-1)["volume"], 0.0)

if __name__ == "__main__": unittest.main()
