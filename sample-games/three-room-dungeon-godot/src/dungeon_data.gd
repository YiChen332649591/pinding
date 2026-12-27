class_name DungeonData
extends RefCounted

# 数据来源：sample-games/three-room-dungeon-arpg/dungeon_core.js（静态配置摘录）
# 仅做 Godot 接入验证用，数据口径与原版保持一致：24×15 格、32px 瓦片、三间房、4 英雄、5 普通怪 + 1 BOSS。

const TILE := 32
const COLS := 24
const ROWS := 15
const WORLD_W := 768
const WORLD_H := 480
const VIEW_SCALE := 1.25

const HEROES := [
	{
		"id": "knight", "name": "银甲剑士", "short": "剑士", "tag": "均衡",
		"sheet": "hero_knight", "weapon": "weapon_sword",
		"weapon_cfg": {"sx": 0.5, "sy": 0.1, "scale": 2.25},
		"max_hp": 120, "speed": 112.0, "radius": 8.0, "damage": 26,
		"attack_kind": "melee", "defense": 2, "crit": 0.06,
		"style": "60a5fa", "desc": "近战扇形 · 攻守均衡"
	},
	{
		"id": "berserker", "name": "赤焰狂战", "short": "狂战", "tag": "高攻",
		"sheet": "hero_berserker", "weapon": "weapon_axe",
		"weapon_cfg": {"sx": 0.5, "sy": 0.5, "scale": 2.0},
		"max_hp": 108, "speed": 118.0, "radius": 8.0, "damage": 34,
		"attack_kind": "melee", "defense": 0, "crit": 0.10,
		"style": "fb923c", "desc": "近战重砍 · 玻璃大炮"
	},
	{
		"id": "ranger", "name": "苍蓝游侠", "short": "游侠", "tag": "远程",
		"sheet": "hero_ranger", "weapon": "",
		"weapon_cfg": {},
		"max_hp": 96, "speed": 126.0, "radius": 8.0, "damage": 20,
		"attack_kind": "arrow", "defense": 0, "crit": 0.09,
		"style": "38bdf8", "desc": "远程箭矢 · 自动瞄准最近敌人"
	},
	{
		"id": "guardian", "name": "金甲守卫", "short": "守卫", "tag": "坦克",
		"sheet": "hero_guardian", "weapon": "weapon_hammer",
		"weapon_cfg": {"sx": 0.5, "sy": 0.1, "scale": 2.15},
		"max_hp": 162, "speed": 96.0, "radius": 9.0, "damage": 22,
		"attack_kind": "melee", "defense": 6, "crit": 0.03,
		"style": "facc15", "desc": "近战横扫 · 血厚防高"
	}
]

const ENEMIES := {
	"slime": {
		"type": "slime", "name": "史莱姆", "sheet": "slime",
		"max_hp": 34, "speed": 52.0, "radius": 10.0, "damage": 5, "defense": 0,
		"attack_kind": "melee", "attack_range": 30.0, "attack_cd": 1.35,
		"alert_radius": 130.0, "chase_radius": 195.0, "draw_size": 38.0,
		"profile": "slime_passive", "passive": true
	},
	"imp": {
		"type": "imp", "name": "火魔", "sheet": "imp",
		"max_hp": 40, "speed": 70.0, "radius": 10.0, "damage": 7, "defense": 0,
		"attack_kind": "projectile", "attack_range": 108.0, "attack_cd": 1.7,
		"alert_radius": 198.0, "chase_radius": 360.0, "draw_size": 38.0,
		"profile": "imp_active", "projectile_speed": 170.0
	},
	"ghost": {
		"type": "ghost", "name": "幽灵", "sheet": "ghost",
		"max_hp": 38, "speed": 92.0, "radius": 9.0, "damage": 7, "defense": 0,
		"attack_kind": "melee", "attack_range": 30.0, "attack_cd": 1.15,
		"alert_radius": 177.0, "chase_radius": 345.0, "draw_size": 38.0,
		"profile": "ghost_active"
	},
	"spider": {
		"type": "spider", "name": "毒蛛", "sheet": "spider",
		"max_hp": 42, "speed": 84.0, "radius": 10.0, "damage": 8, "defense": 0,
		"attack_kind": "melee", "attack_range": 30.0, "attack_cd": 1.1,
		"alert_radius": 168.0, "chase_radius": 315.0, "draw_size": 38.0,
		"profile": "spider_active"
	},
	"ogre": {
		"type": "ogre", "name": "食人魔", "sheet": "ogre",
		"max_hp": 95, "speed": 50.0, "radius": 13.0, "damage": 14, "defense": 2,
		"attack_kind": "melee", "attack_range": 46.0, "attack_cd": 1.65,
		"alert_radius": 218.0, "chase_radius": 450.0, "draw_size": 48.0,
		"profile": "ogre_active", "social": true
	},
	"dragon": {
		"type": "dragon", "name": "深渊魔龙", "sheet": "boss_demon",
		"max_hp": 220, "speed": 44.0, "radius": 19.0, "damage": 9, "defense": 3,
		"attack_kind": "melee", "attack_range": 68.0, "attack_cd": 2.0,
		"alert_radius": 9999.0, "chase_radius": 9999.0, "draw_size": 92.0,
		"profile": "boss_phase1", "is_boss": true, "phase2_at": 0.55, "phase2_speed_mul": 1.2,
		"volley_damage": 5, "nova_damage": 8, "projectile_speed": 185.0
	}
}

const ROOMS := [
	{
		"id": "room1", "name": "入口厅", "subtitle": "史莱姆（被动）· 火魔（主动视锥）",
		"pillars": [[6, 4], [17, 4], [6, 10], [17, 10]],
		"torches": [[4, 0], [12, 0], [20, 0]],
		"spawn": [384, 411], "portal": [384, 93],
		"enemies": [
			{"id": "slime_a", "type": "slime", "x": 168, "y": 231},
			{"id": "slime_b", "type": "slime", "x": 600, "y": 231},
			{"id": "imp_a", "type": "imp", "x": 264, "y": 156},
			{"id": "imp_b", "type": "imp", "x": 504, "y": 156}
		]
	},
	{
		"id": "room2", "name": "怪物巢穴", "subtitle": "幽灵 · 毒蛛（听觉）· 食人魔（群体呼叫）",
		"pillars": [[5, 3], [18, 3], [5, 8], [18, 8], [11, 6], [12, 6]],
		"torches": [[3, 0], [12, 0], [20, 0]],
		"spawn": [384, 411], "portal": [384, 93],
		"enemies": [
			{"id": "ghost_a", "type": "ghost", "x": 168, "y": 168},
			{"id": "ghost_b", "type": "ghost", "x": 600, "y": 168},
			{"id": "spider_a", "type": "spider", "x": 144, "y": 336},
			{"id": "spider_b", "type": "spider", "x": 624, "y": 336},
			{"id": "ogre_a", "type": "ogre", "x": 384, "y": 168}
		]
	},
	{
		"id": "room3", "name": "龙巢", "subtitle": "深渊魔龙 · 双阶段 BOSS（55% 血进入狂暴）",
		"pillars": [[3, 3], [20, 3], [3, 11], [20, 11]],
		"torches": [[8, 0], [15, 0]],
		"spawn": [384, 411], "portal": null,
		"enemies": [
			{"id": "boss", "type": "dragon", "x": 384, "y": 250}
		]
	}
]

const DIR_VEC := [Vector2(0, 1), Vector2(0, -1), Vector2(-1, 0), Vector2(1, 0)] # 0下 1上 2左 3右


static func hero_by_id(hero_id: String) -> Dictionary:
	for h in HEROES:
		if h["id"] == hero_id:
			return h
	return HEROES[0]