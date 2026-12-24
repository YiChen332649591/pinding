# GM027 音效合成与播放（Web Audio 音效与音频播放通用模板）

- 接口：`audio.synth`
- 版本：v2.0 标准包（1.0.0，verified）
- 定位：统一管理游戏音效：支持使用 Web Audio 合成短音效（出牌、受击、火焰、旋转、通电、过关等）以及加载播放环境音/物种叫声等音频素材；提供音效键注册、播放、停止、音量与静音控制。

## 核心能力

1. registerSound / playSound / stopSound / setVolume / setMuted
2. 合成音效与文件音频统一播放入口
3. 音效缺失/音频上下文未解锁时静默降级

## 标准包文件

- `module.json`
- `README.md`
- `standard/python/main.py`
- `standard/web/gm027_audio_synth_core.js`
- `standard/web/index.html`
- `tests/test_audio_synth.py`
- `tests/test_audio_synth_core.js`

## 使用方式

- Python：`from standard.python.main import SoundSystem`（或按文件路径加载）。
- JavaScript：浏览器加载 `standard/web/gm027_audio_synth_core.js` 后使用 `window.GM027.SoundSystem`；Node 通过 `require` 引入。
- 演示页：浏览器打开 `standard/web/index.html`，点击按钮查看状态与操作结果。
