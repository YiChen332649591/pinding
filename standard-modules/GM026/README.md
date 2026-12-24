# GM026 美术资源登记与加载（资源清单与贴图加载通用模板）

- 接口：`asset.registry`
- 版本：v2.0 标准包（1.0.0，verified）
- 定位：统一登记并加载项目的美术资源：按资源键登记背景、角色、敌人、卡牌、零件、图标、字体等贴图，向渲染与界面层提供只读资源清单和按需加载入口；资源加载失败不阻断主流程，缺失资源走默认占位。

## 核心能力

1. registerAsset / getAsset / listAssets / hasAsset / loadManifest
2. 资源键 → 路径/元数据登记
3. 按需加载与缺失占位兜底

## 标准包文件

- `module.json`
- `README.md`
- `standard/python/main.py`
- `standard/web/gm026_asset_registry_core.js`
- `standard/web/index.html`
- `tests/test_asset_registry.py`
- `tests/test_asset_registry_core.js`

## 使用方式

- Python：`from standard.python.main import AssetRegistry`（或按文件路径加载）。
- JavaScript：浏览器加载 `standard/web/gm026_asset_registry_core.js` 后使用 `window.GM026.AssetRegistry`；Node 通过 `require` 引入。
- 演示页：浏览器打开 `standard/web/index.html`，点击按钮查看状态与操作结果。
