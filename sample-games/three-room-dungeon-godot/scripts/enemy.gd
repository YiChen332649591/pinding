class_name Enemy
extends CharacterBody2D

# 敌人：CharacterBody2D + AnimatedSprite2D + 原生 ProgressBar/Label 头顶信息
# 行为与原版对齐：被动史莱姆、主动火魔/幽灵/毒蛛、群呼食人魔、双阶段魔龙 BOSS。

signal died(enemy: Enemy)

const DIR_NAMES := ["down", "up", "left", "right"]
const ENEMY_FRAME := 16

var enemy_id: String = ""
var enemy_type: String = ""
var def: Dictionary = {}
var world: Node = null

var max_hp: float = 10.0
var hp: float = 10.0
var radius: float = 10.0
var speed: float = 50.0
var is_boss: bool = false
var alive: bool = true
var alerted: bool = false
var provoked: bool = false
var facing: int = 0
var action: String = "idle"
var action_t: float = 0.0
var attack_cd: float = 0.5
var attack_applied: bool = false
var hit_flash: float = 0.0
var death_t: float = 0.0
var phase: int = 1
var nova_cd: float = 2.8
var volley_cd: float = 2.2
var move_phase: float = 0.0
var draw_size: float = 38.0

var _anim_key: String = ""
var _hp_bar: ProgressBar
var _name_label: Label
var _overhead: VBoxContainer

@onready var sprite: AnimatedSprite2D = $Sprite
@onready var shadow: Sprite2D = $Shadow
@onready var shape_node: CollisionShape2D = $CollisionShape2D
@onready var overhead: VBoxContainer = $Overhead

func setup(spec: Dictionary, enemy_def: Dictionary, spawn_index: int, world_ref: Node) -> void:
	enemy_id = str(spec["id"])
	enemy_type = str(enemy_def["type"])
	def = enemy_def
	world = world_ref
	max_hp = float(def["max_hp"])
	hp = max_hp
	radius = float(def["radius"])
	speed = float(def["speed"])
	is_boss = bool(def.get("is_boss", false))
	draw_size = float(def["draw_size"])
	position = Vector2(float(spec["x"]), float(spec["y"]))
	attack_cd = 0.55 + float(spawn_index) * 0.18
	alerted = is_boss
	phase = 1
	nova_cd = 2.8
	volley_cd = 2.2
	move_phase = world.rng.randf() * TAU
	add_to_group("enemies")

	var shape := shape_node.shape as CircleShape2D
	if shape != null:
		shape.radius = radius
	shape_node.position = Vector2.ZERO
	sprite.sprite_frames = _build_frames(str(def["sheet"]))
	var sc := draw_size / float(ENEMY_FRAME)
	sprite.scale = Vector2(sc, sc)
	shadow.texture = FxUtil.glow_texture(64, true)
	shadow.modulate = Color(0, 0, 0, 0.30)
	shadow.scale = Vector2(radius * 0.026, radius * 0.021)
	shadow.position = Vector2(0, radius * 0.8)
	_setup_overhead()

func _setup_overhead() -> void:
	_overhead = overhead
	_overhead.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_overhead.alignment = BoxContainer.ALIGNMENT_END
	_overhead.offset_left = -64.0
	_overhead.offset_right = 64.0
	_overhead.offset_top = -draw_size * 0.5 - 52.0
	_overhead.offset_bottom = -draw_size * 0.5 - 6.0
	_hp_bar = _overhead.get_node("HpBar")
	_name_label = _overhead.get_node("NameLabel")
	_hp_bar.custom_minimum_size = Vector2(54.0 if is_boss else 28.0, 4.0)
	_hp_bar.max_value = 100.0
	_hp_bar.value = 100.0
	_hp_bar.show_percentage = false
	_hp_bar.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_hp_bar.add_theme_stylebox_override("background", FxUtil.stylebox(Color(0.024, 0.04, 0.078, 0.88), Color(0.024, 0.04, 0.078, 0.9), 1, 1))
	_hp_bar.add_theme_stylebox_override("fill", FxUtil.stylebox(Color("fb7185") if is_boss else Color("4ade80"), Color(0, 0, 0, 0), 0, 1))
	_name_label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_name_label.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	_name_label.add_theme_font_size_override("font_size", 10)
	var sb := FxUtil.stylebox(Color(0.024, 0.04, 0.078, 0.82), Color(0.58, 0.64, 0.72, 0.25), 1, 2)
	sb.content_margin_left = 4.0
	sb.content_margin_right = 4.0
	sb.content_margin_top = 1.0
	sb.content_margin_bottom = 1.0
	_name_label.add_theme_stylebox_override("normal", sb)
	_refresh_overhead()

func _refresh_overhead() -> void:
	if _name_label == null:
		return
	var state_text := "狂暴" if phase >= 2 else ("追击" if alerted else "待机")
	if is_boss:
		state_text = "二阶段 · 狂暴" if phase >= 2 else "一阶段"
	_name_label.text = "%s · %s" % [str(def["name"]), state_text]
	var col := Color("fecdd3") if is_boss else (Color("fca5a5") if alerted else Color("e2e8f0"))
	_name_label.add_theme_color_override("font_color", col)
	if _hp_bar != null:
		_hp_bar.value = clampf(hp / max_hp, 0.0, 1.0) * 100.0

func _physics_process(delta: float) -> void:
	if world == null:
		return
	# 受击闪白与悬浮动画
	if hit_flash > 0.0:
		hit_flash = maxf(0.0, hit_flash - delta)
		sprite.modulate = Color(2.1, 1.75, 1.75, 1.0) if hit_flash > 0.0 else Color(1, 1, 1, 1)
	elif alive and action == "attack":
		sprite.modulate = Color(1.25, 1.2, 1.2, 1.0)
	else:
		sprite.modulate = Color(1, 1, 1, 1)
	if alive and enemy_type == "ghost":
		sprite.position.y = sin((float(world.time) + position.x * 0.05) * 5.0) * 1.6
	else:
		sprite.position.y = 0.0

	if str(world.result) != "running":
		return
	if not alive:
		death_t += delta
		return

	attack_cd = maxf(0.0, attack_cd - delta)
	var hero = world.hero
	if hero == null or not hero.alive:
		velocity = Vector2.ZERO
		return
	var to_hero: Vector2 = hero.position - position
	var dist := to_hero.length()

	if not alerted:
		if is_boss or provoked or dist <= float(def["alert_radius"]):
			_alert()
	if not alerted:
		velocity = Vector2.ZERO
		_play_move_anim()
		return

	facing = _facing_from_vec(to_hero.x, to_hero.y)
	if action == "attack":
		action_t += delta
		velocity = Vector2.ZERO
		if not attack_applied and action_t >= 0.16:
			attack_applied = true
			_apply_attack()
		if action_t >= 0.34:
			action = "idle"
			action_t = 0.0
			_anim_key = ""
			_play_move_anim()
		return

	if is_boss:
		nova_cd -= delta
		volley_cd -= delta
		if nova_cd <= 0.0 and dist < 210.0:
			world.spawn_nova(position, 58.0, 0.72, int(def["nova_damage"]))
			nova_cd = 3.2 if phase >= 2 else 5.2
		if volley_cd <= 0.0 and dist > 45.0 and dist < 330.0:
			var ang := to_hero.normalized().angle()
			_shoot(ang, int(def["volley_damage"]))
			if phase >= 2:
				_shoot(ang - 0.22, int(def["volley_damage"]))
				_shoot(ang + 0.22, int(def["volley_damage"]))
			volley_cd = 1.9 if phase >= 2 else 2.9

	var atk_range: float = float(def["attack_range"])
	if dist <= atk_range + float(hero.radius):
		velocity = Vector2.ZERO
		if attack_cd <= 0.0:
			action = "attack"
			action_t = 0.0
			attack_applied = false
			attack_cd = float(def["attack_cd"])
			_play_anim("attack_" + DIR_NAMES[facing], true)
		else:
			_play_move_anim()
		return

	var stop_at := atk_range * (0.82 if str(def["attack_kind"]) == "melee" else 0.62)
	if dist > stop_at:
		var spd := speed
		if is_boss and phase >= 2:
			spd *= float(def.get("phase2_speed_mul", 1.2))
		velocity = (to_hero / maxf(dist, 0.001)) * spd
		move_and_slide()
	else:
		velocity = Vector2.ZERO
	_play_move_anim()

func _play_move_anim() -> void:
	_play_anim("move_" + DIR_NAMES[facing])

func _alert() -> void:
	if alerted:
		return
	alerted = true
	if bool(def.get("social", false)):
		world.alert_nearby(self, 285.0)
	_refresh_overhead()

func _apply_attack() -> void:
	var hero = world.hero
	if hero == null:
		return
	var to_hero: Vector2 = hero.position - position
	if str(def["attack_kind"]) == "projectile":
		_shoot(to_hero.normalized().angle(), int(def["damage"]))
		return
	var reach: float = float(def["attack_range"]) + float(hero.radius) + 8.0
	if to_hero.length() <= reach:
		hero.take_damage(float(def["damage"]))
		world.spawn_slash(position, facing, false, is_boss)

func _shoot(angle: float, dmg: int) -> void:
	var dir := Vector2.from_angle(angle)
	var spd := float(def.get("projectile_speed", 175.0))
	world.spawn_projectile("enemy", position + dir * radius * 0.7, dir, spd, float(dmg), 6.0, 2.4, 520.0, is_boss)
	world.spawn_spark(position, Color("fdba74"), 0.14)

func take_damage(raw: float) -> void:
	if not alive:
		return
	var final := maxf(1.0, raw - float(def["defense"]))
	hp = maxf(0.0, hp - final)
	hit_flash = 0.12
	provoked = true
	if not alerted:
		_alert()
	world.stats["hits"] = int(world.stats["hits"]) + 1
	world.stats["damage_dealt"] = int(world.stats["damage_dealt"]) + int(round(final))
	world.spawn_float_text(position + Vector2(0, -22), str(int(round(final))), Color("fde68a"))
	if is_boss and phase == 1 and hp <= max_hp * float(def.get("phase2_at", 0.55)):
		phase = 2
		nova_cd = minf(nova_cd, 0.8)
		volley_cd = minf(volley_cd, 0.5)
		world.spawn_float_text(position + Vector2(0, -44), "狂暴!", Color("fca5a5"))
	_refresh_overhead()
	if hp <= 0.0:
		_die()

func _die() -> void:
	hp = 0.0
	alive = false
	action = "dead"
	action_t = 0.0
	death_t = 0.0
	velocity = Vector2.ZERO
	collision_layer = 0
	collision_mask = 0
	overhead.visible = false
	world.stats["kills"] = int(world.stats["kills"]) + 1
	_play_anim("dead_" + DIR_NAMES[facing], true)
	var tw := create_tween()
	tw.tween_property(self, "modulate:a", 0.0, 0.9)
	tw.tween_callback(queue_free)
	emit_signal("died", self)

func _play_anim(anim: String, restart: bool = false) -> void:
	if not restart and _anim_key == anim:
		return
	_anim_key = anim
	sprite.stop()
	sprite.play(anim)
	if restart:
		sprite.frame = 0
	else:
		sprite.frame = int(move_phase * 4.0) % 4

func _build_frames(sheet_name: String) -> SpriteFrames:
	var sf := SpriteFrames.new()
	sf.remove_animation("default")
	var tex: Texture2D = load("res://assets/%s.png" % sheet_name)
	for dir in range(4):
		var dname: String = DIR_NAMES[dir]
		_add_anim(sf, "move_" + dname, tex, dir, [0, 1, 2, 3], 4.0, true)
		_add_anim(sf, "attack_" + dname, tex, dir, [0, 1, 2, 3], 11.76, false)
		_add_anim(sf, "dead_" + dname, tex, dir, [3], 1.0, false)
	return sf

func _add_anim(sf: SpriteFrames, anim: String, tex: Texture2D, col: int, rows: Array, fps: float, loop: bool) -> void:
	sf.add_animation(anim)
	sf.set_animation_speed(anim, fps)
	sf.set_animation_loop(anim, loop)
	for row in rows:
		var at := AtlasTexture.new()
		at.atlas = tex
		at.region = Rect2(col * ENEMY_FRAME, int(row) * ENEMY_FRAME, ENEMY_FRAME, ENEMY_FRAME)
		at.filter_clip = true
		sf.add_frame(anim, at)

func _facing_from_vec(dx: float, dy: float) -> int:
	if absf(dx) > absf(dy):
		return 3 if dx > 0.0 else 2
	return 0 if dy > 0.0 else 1