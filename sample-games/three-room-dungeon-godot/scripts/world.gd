class_name DungeonWorld
extends Node2D

# 世界/关卡控制器：TileMapLayer 关卡与碰撞、CharacterBody2D 实体、Area2D 传送门、
# Timer 预警、Tween 动画、Tween 飘字、Camera2D 视口缩放。

signal run_ended(result: String)
signal room_entered(index: int)
signal portal_changed(active: bool)
signal hero_hp_changed(hp: float, max_hp: float)

const HERO_SCENE := preload("res://scenes/Hero.tscn")
const ENEMY_SCENE := preload("res://scenes/Enemy.tscn")
const PROJECTILE_SCENE := preload("res://scenes/Projectile.tscn")
const PORTAL_SCENE := preload("res://scenes/Portal.tscn")
const NOVA_SCENE := preload("res://scenes/NovaWarning.tscn")

const FLOOR_ATLAS := Vector2i(3, 2)
const WALL_ATLAS := Vector2i(1, 8)
const TORCH_ATLAS := Vector2i(16, 8)

var hero_def: Dictionary = {}
var hero: Hero = null
var room_index: int = 0
var room: Dictionary = {}
var enemies: Array = []
var result: String = "title" # title / running / win / lose
var time: float = 0.0
var portal_active: bool = false
var room_cleared: bool = false
var stats: Dictionary = {}
var rng: RandomNumberGenerator = RandomNumberGenerator.new()
var banner_t: float = 2.0
var banner_text: String = ""
var banner_sub: String = ""
var portal: Portal = null
var boss: Enemy = null
var _portal_advancing: bool = false

@onready var camera: Camera2D = $Camera2D
@onready var floor_layer: TileMapLayer = $FloorLayer
@onready var wall_layer: TileMapLayer = $WallLayer
@onready var decor_layer: TileMapLayer = $DecorLayer
@onready var pillar_shade: Node2D = $PillarShade
@onready var torches_node: Node2D = $Torches
@onready var ground_fx: Node2D = $GroundFx
@onready var portal_anchor: Node2D = $PortalAnchor
@onready var entities: Node2D = $Entities
@onready var projectiles_node: Node2D = $Projectiles
@onready var fx_node: Node2D = $Fx

func _ready() -> void:
	rng.seed = 20261221
	stats = {"kills": 0, "hits": 0, "rooms_cleared": 0, "damage_dealt": 0, "damage_taken": 0, "dodges": 0}
	_build_tileset()

func _build_tileset() -> void:
	var ts := TileSet.new()
	ts.tile_size = Vector2i(DungeonData.TILE, DungeonData.TILE)
	ts.add_physics_layer()
	ts.set_physics_layer_collision_layer(0, 1)
	ts.set_physics_layer_collision_mask(0, 0)
	var atlas := TileSetAtlasSource.new()
	# 原版 tileset 是 16px 瓦片，按 2× 最近邻放大成 32px 图集，TileMapLayer 直接按 32px 格铺满
	var src_tex: Texture2D = load("res://assets/tileset.png")
	var img := src_tex.get_image()
	img.resize(src_tex.get_width() * 2, src_tex.get_height() * 2, Image.INTERPOLATE_NEAREST)
	atlas.texture = ImageTexture.create_from_image(img)
	atlas.texture_region_size = Vector2i(DungeonData.TILE, DungeonData.TILE)
	atlas.create_tile(FLOOR_ATLAS)
	atlas.create_tile(WALL_ATLAS)
	atlas.create_tile(TORCH_ATLAS)
	ts.add_source(atlas, 0)
	# 先挂到 TileSet 后 TileData 才能拿到物理层；墙体格附带整格碰撞多边形
	var td := atlas.get_tile_data(WALL_ATLAS, 0)
	td.add_collision_polygon(0)
	td.set_collision_polygon_points(0, 0, PackedVector2Array([
		Vector2(-16, -16), Vector2(16, -16), Vector2(16, 16), Vector2(-16, 16)
	]))
	floor_layer.tile_set = ts
	wall_layer.tile_set = ts
	decor_layer.tile_set = ts
	# 地图层碰撞由物理引擎处理
	wall_layer.collision_enabled = true

func _process(delta: float) -> void:
	if banner_t < 2.0:
		banner_t += delta

func start_run(hero_id: String) -> void:
	hero_def = DungeonData.hero_by_id(hero_id)
	rng.seed = 20261221
	stats = {"kills": 0, "hits": 0, "rooms_cleared": 0, "damage_dealt": 0, "damage_taken": 0, "dodges": 0}
	time = 0.0
	result = "running"
	portal_active = false
	room_cleared = false
	_portal_advancing = false
	_clear_dynamic_nodes()
	if hero == null:
		hero = HERO_SCENE.instantiate()
		entities.add_child(hero)
		hero.setup(hero_def, self)
		hero.died.connect(_on_hero_died)
		hero.hp_changed.connect(_on_hero_hp_changed)
	else:
		hero.setup(hero_def, self)
	var spawn0 := Vector2(float(DungeonData.ROOMS[0]["spawn"][0]), float(DungeonData.ROOMS[0]["spawn"][1]))
	hero.reset_for_run(spawn0)
	emit_signal("hero_hp_changed", hero.hp, hero.max_hp)
	_enter_room(0)

func stop_run() -> void:
	result = "title"
	portal_active = false
	if hero != null:
		hero.velocity = Vector2.ZERO
		hero.input_state = {"left": false, "right": false, "up": false, "down": false, "attack": false, "dodge": false}

func _enter_room(idx: int) -> void:
	room_index = clampi(idx, 0, DungeonData.ROOMS.size() - 1)
	room = DungeonData.ROOMS[room_index]
	portal_active = false
	room_cleared = false
	boss = null
	_portal_advancing = false
	_clear_dynamic_nodes()
	_load_room_map()
	if hero == null:
		hero = HERO_SCENE.instantiate()
		entities.add_child(hero)
		hero.setup(hero_def, self)
		hero.died.connect(_on_hero_died)
		hero.hp_changed.connect(_on_hero_hp_changed)
	hero.prepare_room(Vector2(float(room["spawn"][0]), float(room["spawn"][1])))
	var specs: Array = room["enemies"]
	for i in range(specs.size()):
		var spec: Dictionary = specs[i]
		var def: Dictionary = DungeonData.ENEMIES[spec["type"]]
		var e: Enemy = ENEMY_SCENE.instantiate()
		entities.add_child(e)
		e.setup(spec, def, i, self)
		e.died.connect(_on_enemy_died)
		enemies.append(e)
		if bool(def.get("is_boss", false)):
			boss = e
	banner_text = "第 %d/%d 间 · %s" % [room_index + 1, DungeonData.ROOMS.size(), str(room["name"])]
	banner_sub = str(room["subtitle"])
	banner_t = 0.0
	emit_signal("portal_changed", false)
	emit_signal("room_entered", room_index)

func _clear_dynamic_nodes() -> void:
	for child in projectiles_node.get_children():
		child.queue_free()
	for child in ground_fx.get_children():
		child.queue_free()
	for child in fx_node.get_children():
		child.queue_free()
	for child in portal_anchor.get_children():
		child.queue_free()
	portal = null
	for e in enemies:
		if is_instance_valid(e):
			e.queue_free()
	enemies.clear()
	boss = null

func _load_room_map() -> void:
	floor_layer.clear()
	wall_layer.clear()
	decor_layer.clear()
	for child in pillar_shade.get_children():
		child.queue_free()
	for child in torches_node.get_children():
		child.queue_free()
	var cols := DungeonData.COLS
	var rows := DungeonData.ROWS
	for r in range(1, rows - 1):
		for c in range(1, cols - 1):
			floor_layer.set_cell(Vector2i(c, r), 0, FLOOR_ATLAS)
	for c in range(cols):
		wall_layer.set_cell(Vector2i(c, 0), 0, WALL_ATLAS)
		wall_layer.set_cell(Vector2i(c, rows - 1), 0, WALL_ATLAS)
	for r in range(rows):
		wall_layer.set_cell(Vector2i(0, r), 0, WALL_ATLAS)
		wall_layer.set_cell(Vector2i(cols - 1, r), 0, WALL_ATLAS)
	for p in room["pillars"]:
		var pc := int(p[0])
		var pr := int(p[1])
		wall_layer.set_cell(Vector2i(pc, pr), 0, WALL_ATLAS)
		var shade := Polygon2D.new()
		var px := pc * DungeonData.TILE
		var py := pr * DungeonData.TILE
		shade.polygon = PackedVector2Array([
			Vector2(px + 2, py + 2), Vector2(px + 30, py + 2),
			Vector2(px + 30, py + 30), Vector2(px + 2, py + 30)
		])
		shade.color = Color(0.02, 0.04, 0.08, 0.26)
		pillar_shade.add_child(shade)
	for t in room["torches"]:
		var tc := int(t[0])
		var tr := int(t[1])
		decor_layer.set_cell(Vector2i(tc, tr), 0, TORCH_ATLAS)
		var light := PointLight2D.new()
		light.texture = FxUtil.glow_texture(128)
		light.color = Color(1.0, 0.64, 0.28)
		light.energy = 0.55
		light.texture_scale = 1.05
		light.position = Vector2(tc * DungeonData.TILE + 16, tr * DungeonData.TILE + 18)
		torches_node.add_child(light)

func _physics_process(delta: float) -> void:
	if result != "running":
		return
	time += delta
	_check_room_state()

func _check_room_state() -> void:
	if result != "running":
		return
	if alive_enemy_count() == 0 and not room_cleared:
		room_cleared = true
		if room["portal"] != null:
			portal_active = true
			_spawn_portal()
			spawn_float_text(Vector2(float(room["portal"][0]), float(room["portal"][1]) + 40.0), "传送门开启", Color("fde68a"))
			emit_signal("portal_changed", true)
		else:
			result = "win"
			stats["rooms_cleared"] = int(stats["rooms_cleared"]) + 1
			emit_signal("run_ended", "win")

func _spawn_portal() -> void:
	if portal != null or room["portal"] == null:
		return
	portal = PORTAL_SCENE.instantiate()
	portal.position = Vector2(float(room["portal"][0]), float(room["portal"][1]))
	portal.hero_entered.connect(_on_portal_entered)
	portal_anchor.add_child(portal)

func _on_portal_entered() -> void:
	if result != "running" or not portal_active or room["portal"] == null or _portal_advancing:
		return
	if hero == null or not hero.alive:
		return
	# body_entered 处于物理查询刷新期间，切房改 TileMap/实体必须延迟到安全时机
	_portal_advancing = true
	portal_active = false
	call_deferred("_finish_portal_transition")

func _finish_portal_transition() -> void:
	_portal_advancing = false
	if result != "running":
		return
	stats["rooms_cleared"] = int(stats["rooms_cleared"]) + 1
	_enter_room(room_index + 1)

func _on_enemy_died(_enemy: Enemy) -> void:
	# 下一物理帧 _check_room_state 统一判断清场
	pass

func _on_hero_died() -> void:
	if result != "running":
		return
	result = "lose"
	emit_signal("run_ended", "lose")

func _on_hero_hp_changed(hp: float, max_hp: float) -> void:
	emit_signal("hero_hp_changed", hp, max_hp)

func alive_enemy_count() -> int:
	var n := 0
	for e in enemies:
		if is_instance_valid(e) and e.alive:
			n += 1
	return n

func nearest_enemy(from_pos: Vector2, max_range: float) -> Enemy:
	var best: Enemy = null
	var best_d := max_range
	for e in enemies:
		if not is_instance_valid(e) or not e.alive:
			continue
		var d: float = e.position.distance_to(from_pos)
		if d <= best_d:
			best_d = d
			best = e
	return best

func alert_nearby(source: Enemy, radius: float) -> void:
	for other in enemies:
		if not is_instance_valid(other) or other == source or not other.alive:
			continue
		if other.position.distance_to(source.position) <= radius and not other.alerted:
			other.call("_alert")

func spawn_projectile(team: String, pos: Vector2, dir: Vector2, spd: float, dmg: float, rad: float, life_sec: float, max_dist: float, boss_shot: bool) -> Projectile:
	var p: Projectile = PROJECTILE_SCENE.instantiate()
	projectiles_node.add_child(p)
	p.setup(team, pos, dir, spd, dmg, rad, life_sec, max_dist, boss_shot, self)
	return p

func spawn_slash(pos: Vector2, facing: int, is_hero: bool, is_boss: bool) -> void:
	var holder := Node2D.new()
	holder.position = pos
	fx_node.add_child(holder)
	var base: float = [PI / 2.0, -PI / 2.0, PI, 0.0][facing]
	var half := deg_to_rad(58.0)
	var r := 54.0 if is_hero else (64.0 if is_boss else 44.0)
	var col := Color(0.49, 0.83, 1.0, 0.5) if is_hero else Color(1.0, 0.55, 0.55, 0.45)
	var arc := Line2D.new()
	arc.points = FxUtil.circle_points(r, 18, base - half, base + half)
	arc.width = 4.0
	arc.default_color = col
	arc.antialiased = true
	holder.add_child(arc)
	var inner := Line2D.new()
	inner.points = FxUtil.circle_points(r - 4.0, 18, base - half, base + half)
	inner.width = 1.4
	inner.default_color = Color(1, 1, 1, 0.32)
	inner.antialiased = true
	holder.add_child(inner)
	holder.scale = Vector2(0.82, 0.82)
	var tw := holder.create_tween()
	tw.set_parallel(true)
	tw.tween_property(holder, "scale", Vector2(1.0, 1.0), 0.2)
	tw.tween_property(holder, "modulate:a", 0.0, 0.2)
	tw.chain().tween_callback(holder.queue_free)

func spawn_spark(pos: Vector2, color: Color, duration: float) -> void:
	var s := Sprite2D.new()
	s.texture = FxUtil.glow_texture(64)
	s.position = pos
	s.modulate = color
	s.scale = Vector2(0.06, 0.06)
	fx_node.add_child(s)
	var dur := maxf(0.05, duration)
	var tw := s.create_tween()
	tw.set_parallel(true)
	tw.tween_property(s, "scale", Vector2(0.42, 0.42), dur)
	tw.tween_property(s, "modulate:a", 0.0, dur)
	tw.chain().tween_callback(s.queue_free)

func spawn_float_text(pos: Vector2, text: String, color: Color) -> void:
	var label := Label.new()
	label.text = text
	label.add_theme_font_size_override("font_size", 12)
	label.add_theme_color_override("font_color", color)
	label.add_theme_color_override("font_outline_color", Color(0.02, 0.03, 0.06, 0.9))
	label.add_theme_constant_override("outline_size", 2)
	label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	label.size = Vector2(160, 18)
	label.position = pos - Vector2(80, 10)
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	fx_node.add_child(label)
	var dur := 0.65
	if text == "狂暴!":
		dur = 1.0
	elif text == "传送门开启":
		dur = 1.3
	var tw := label.create_tween()
	tw.set_parallel(true)
	tw.tween_property(label, "position:y", label.position.y - 18.0, dur)
	tw.tween_property(label, "modulate:a", 0.0, dur)
	tw.chain().tween_callback(label.queue_free)

func spawn_nova(pos: Vector2, radius: float, duration: float, dmg: int) -> void:
	var n: NovaWarning = NOVA_SCENE.instantiate()
	n.setup(pos, radius, duration, dmg)
	n.exploded.connect(_on_nova_exploded)
	ground_fx.add_child(n)

func _on_nova_exploded(pos: Vector2, radius: float, damage: int) -> void:
	if hero != null and hero.alive and hero.position.distance_to(pos) <= radius + hero.radius * 0.2:
		hero.take_damage(float(damage))
	var holder := Node2D.new()
	holder.position = pos
	ground_fx.add_child(holder)
	var glow := Sprite2D.new()
	glow.texture = FxUtil.glow_texture(64)
	glow.modulate = Color(1.0, 0.79, 0.79, 0.45)
	glow.scale = Vector2(radius * 2.0 / 64.0, radius * 2.0 / 64.0)
	holder.add_child(glow)
	var ring := Line2D.new()
	ring.points = FxUtil.circle_points(radius, 40)
	ring.closed = true
	ring.width = 3.0
	ring.default_color = Color(1, 1, 1, 0.85)
	ring.antialiased = true
	holder.add_child(ring)
	var outer := Line2D.new()
	outer.points = FxUtil.circle_points(radius + 4.0, 40)
	outer.closed = true
	outer.width = 5.0
	outer.default_color = Color(0.94, 0.27, 0.27, 0.7)
	outer.antialiased = true
	holder.add_child(outer)
	holder.scale = Vector2(0.86, 0.86)
	var tw := holder.create_tween()
	tw.set_parallel(true)
	tw.tween_property(holder, "scale", Vector2(1.08, 1.08), 0.36)
	tw.tween_property(holder, "modulate:a", 0.0, 0.36)
	tw.chain().tween_callback(holder.queue_free)

func line_of_sight(from_pos: Vector2, to_pos: Vector2) -> bool:
	var q := PhysicsRayQueryParameters2D.create(from_pos, to_pos, 1)
	q.collide_with_areas = false
	q.collide_with_bodies = true
	var hit := get_world_2d().direct_space_state.intersect_ray(q)
	return hit.is_empty()