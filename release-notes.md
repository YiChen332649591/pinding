# 发布说明

- 版本：v0.2.0
- 名称：开源发布版
- 发布平台：电脑版
- 构建时间：2026-12-27 12:00:00
- 保留功能：游戏库(游戏库、检索收藏)、管模块(模块库)、制作游戏(制作游戏、数据标准化、游戏素材管理、语言转换)、维护(项目维护)、插件管理(辅助工具、插件管理)、行业消息(游戏排行、GitHub、个人精选)、文档(README、版本)、配置(AI 接入、语言版本、缓存设置)
- 已排除一级：无
- 已排除二级：发布构建
- 附带游戏项目：三间地牢 ARPG · 四英雄讨伐魔龙(sample-games/three-room-dungeon-arpg)、萌怪围城 · 卡通小镇广场(sample-games/cute-monster-siege)、三间地牢 · Godot 原生模块试接版(sample-games/three-room-dungeon-godot)
- 附带标准块：GM001 GM001 本地存档系统、GM003 GM003 角色属性、GM004 GM004 玩家角色、GM005 GM005 敌人角色、GM007 GM007 战斗结算、GM008 GM008 场景、GM009 GM009 场景表现、GM016 GM016 通用面板、GM017 GM017 摄像机、GM018 GM018 角色美术表现、GM019 GM019 场景美术表现、GM020 GM020 怪物感知与行为、GM021 GM021 角色动作状态机、GM022 GM022 攻击判定、GM025 GM025 对局流程与全局状态、GM026 GM026 美术资源登记与加载、GM027 GM027 音效合成与播放、GM028 GM028 中英文文案表、GM056 GM056 枪口锚点与投射物同步、GM057 GM057 通用设置面板、GM058 GM058 数据表装载与索引
- 裁剪统计：一级导航 0、二级导航 1、页面 1、前端代码块 1、后端路由 8

## v0.2.0 更新

- 新增 `sample-games/three-room-dungeon-godot/`：用 Godot 4.6+ 原生节点与内置模块重接的《三间地牢》独立工程（TileMapLayer、CharacterBody2D、AnimatedSprite2D、Area2D、Camera2D、Control UI、Timer、Tween、PointLight2D、AStarGrid2D、2D 物理查询与 signal），不再手绘 `_draw` 与自写碰撞。
- 四英雄无头自动通关（银甲剑士 28.4s / 赤焰狂战 25.3s / 苍蓝游侠 29.6s / 金甲守卫 31.9s），13 项真实点击/键盘交互验收全部通过，零报错。
- 平台本体与原有 2 个浏览器版示例游戏、21 个标准模块保持不变；新增内容为独立 Godot 工程，不改现有平台运行时。

## 启动

```
python server.py
```

浏览器打开 `http://127.0.0.1:8765`。本发布包不包含个人游戏库全集、个人下载包、个人精选数据与 API Key。Godot 示例需另装 Godot 4.6+，运行方式见 `sample-games/three-room-dungeon-godot/README.md`。