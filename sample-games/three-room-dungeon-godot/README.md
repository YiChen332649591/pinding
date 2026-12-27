# 三间地牢 · Godot 原生模块试接版

用 **Godot 4.6.1 现成节点和内置模块** 重接的《三间地牢》：三间房、4 位英雄、5 种普通怪 + 双阶段魔龙 BOSS、清场传送门与胜负结算均可完整游玩。与浏览器版 `sample-games/three-room-dungeon-arpg` 使用同一套素材与数值，本目录是独立 Godot 工程，不依赖平台 Python 服务。

## 使用的 Godot 原生模块

| 能力 | 使用的 Godot 内置节点/模块 | 落点 |
|---|---|---|
| 地图与墙体碰撞 | `TileMapLayer` + `TileSet` / `TileSetAtlasSource` + 物理层 | 24×15 格房间、边界墙/石柱碰撞（32px 瓦片，16px 原图 2× 最近邻放大） |
| 角色移动与碰撞 | `CharacterBody2D` + `CollisionShape2D` + `move_and_slide()` | 英雄、5 种普通怪与魔龙 BOSS |
| 角色动画 | `AnimatedSprite2D` + `SpriteFrames` + `AtlasTexture` | 4 位英雄 4 向待机/行走/攻击/受击/死亡、怪物移动/攻击/死亡 |
| 角色排序 | `Node2D.y_sort_enabled` | 英雄与怪物按 Y 坐标前后遮挡 |
| 传送门 | `Area2D` + `body_entered` 信号 | 清场后生成，英雄走进光圈切下一间 |
| 近战/箭矢/火球命中 | 2D 物理 `PhysicsDirectSpaceState2D.intersect_shape` / `intersect_ray` | 英雄扇形近战、远程箭矢、敌人火球与 BOSS 弹幕、自动演示视野 |
| 视口 | `Camera2D`（zoom 1.25） | 768×480 世界铺满 960×600 窗口 |
| 地图寻路 | `AStarGrid2D` | 自动演示机器人绕石柱寻路 |
| UI | `Control` + `Button` / `PanelContainer` / `VBoxContainer` / `HBoxContainer` / `MarginContainer` / `TextureRect` / `Label` / `ProgressBar` | 标题选人页、HUD、BOSS 血条、房间横幅、结算面板 |
| 定时预警 | `Timer` 节点 | BOSS 红圈震地 0.72s 倒计时 |
| 动效 | `Tween` | 受击/死亡淡出、伤害飘字、刀光、爆炸、传送门开启动画 |
| 灯光/光晕 | `PointLight2D` + `GradientTexture2D` | 火把暖光、传送门/火球/粒子光晕 |
| 事件通信 | `signal` | 选人、死亡、进房、清场、传送门、结算、HUD 按钮 |

## 运行

需要 **Godot 4.6+**（本工程在 Godot 4.6.1 验证）。

- Windows：双击 `start-three-room-dungeon.bat`（会依次查找环境变量 `GODOT_BIN`、PATH 中的 `godot.exe` 和常见安装目录）。
- 或者在 Godot 编辑器中导入 `project.godot`，按 F5 运行。
- 命令行：`godot --path .`。

操作：WASD / 方向键移动，J / 空格 攻击，Shift / K 闪避，R 重开，Esc 返回选人；标题界面按 1-4 或点击卡片选英雄。

## 验收结果（Godot 4.6.1，零报错）

四英雄无头自动通关（AStarGrid2D 机器人真实走完三间房）：

| 英雄 | 结果 | 用时 | 击杀 | 剩余血量 | 承伤 |
|---|---:|---:|---:|---:|---:|
| 银甲剑士 | 通关 | 28.4s | 10 | 68/120 | 52 |
| 赤焰狂战 | 通关 | 25.3s | 10 | 49/108 | 59 |
| 苍蓝游侠 | 通关 | 29.6s | 10 | 4/96 | 92 |
| 金甲守卫 | 通关 | 31.9s | 10 | 139/162 | 23 |

交互入口验收 13/13 通过：鼠标点击英雄卡片开局、失败结算显示、点击返回选人、点击重开并回满血、键盘 ESC 返回标题、数字键 3 选游侠。

复现命令（在本目录执行；新克隆首次需先导入一次以生成 `.godot` 类缓存）：

```powershell
godot --headless --path . --import
godot --headless --fixed-fps 60 --path . --script res://tests/test_smoke.gd -- --hero=knight --bot
godot --headless --fixed-fps 60 --path . --script res://tests/test_ui.gd
```

## 文件结构

- `main.tscn` / `scripts/main.gd`：主场景、标题/游戏切换、输入、自动演示（AStarGrid2D + 物理射线）、截图。
- `scenes/World.tscn` / `scripts/world.gd`：`TileMapLayer` 地图与碰撞、房间流程、实体生成、特效、传送门。
- `scenes/Hero.tscn` / `scripts/hero.gd`：`CharacterBody2D` 英雄、`AnimatedSprite2D` 动画、物理形状查询近战。
- `scenes/Enemy.tscn` / `scripts/enemy.gd`：`CharacterBody2D` 敌人、`AnimatedSprite2D` 动画、原生 ProgressBar/Label 头顶信息。
- `scenes/Projectile.tscn` / `scripts/projectile.gd`：`Area2D` 飞行物 + `intersect_ray` 命中。
- `scenes/Portal.tscn` / `scripts/portal.gd`：`Area2D` 传送门。
- `scenes/NovaWarning.tscn` / `scripts/nova_warning.gd`：`Timer` + `Tween` 红圈预警。
- `scenes/HUD.tscn` / `scripts/hud.gd`：原生 Control HUD 与结算面板。
- `scenes/TitleScreen.tscn` / `scripts/title_screen.gd`：原生 Button 英雄卡片选人页。
- `scripts/fx_util.gd`：`GradientTexture2D` / `Line2D` / `StyleBoxFlat` 共用资源。
- `src/dungeon_data.gd`：静态数据（英雄/怪物/三间房配置）。
- `tests/test_smoke.gd`、`tests/test_ui.gd`：无头战斗验收、交互入口验收。

## 试接边界

- 这是**独立 Godot 试接工程**：原版标准模块包、任务主线 GM076、设置面板、存档/读档、音效合成、多语言尚未迁入。
- 素材沿用三间地牢 ARPG 的 Superpowers CC0 素材，许可见 `assets/LICENSE_superpowers_CC0.txt`。
- 定位说明：Godot 负责渲染、物理、动画、UI 和输入等通用能力；Pinding 负责规则、数值、素材与模块装配，不再自建引擎轮子。