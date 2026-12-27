class_name Hero
extends CharacterBody2D

# 英雄：CharacterBody2D + AnimatedSprite2D + Sprite2D 武器 + Godot 物理查询
# 移动/碰撞由 move_and_slide 与物理层完成，动画由 AnimatedSprite2D/SpriteFrames 播放。

signal hp_changed(hp: float, max_hp: float)
signal died

const DIR_NAMES := ["down", "up", "left", "right"]
const HERO_FRAME := 16

var def: Dictionary = {}
var world: Node = null
var input_state: Dictionary = {"left": false, "right": false, "up": false, "down": false, "attack": false, "dodge": false}

var facing: int = 1
var action: String = "idle"
var action_t: float = 0.0
var attack_cd: float = 0.0
var dodge_cd: float = 0.0
var iframes: float = 0.0
var hit_flash: float = 0.0
var attack_hit_done: bool = false
var dodge_dir: Vector2 = Vector2(0, -1)

var hp: float = 100.0
var max_hp: float = 100.0
var radius: float = 8.0
var speed: float = 112.0
var damage: float = 26.0
var defense: float = 2.0
var crit: float = 0.06
var attack_kind: String = "melee"
var alive: bool = true

var _anim_key: String = ""
var _weapon_cfg: Dictionary = {}
var _weapon_tex: Texture2D = null

@onready var sprite: AnimatedSprite2D = $Sprite
@onready var weapon: Sprite2D = $Weapon
@onready var shadow: Sprite2D = $Shadow
@onready var shape_node: CollisionShape2D = $CollisionShape2D

func setup(hero_def: Dictionary, world_ref: Node) -> void:
	def = hero_def
	world = world_ref
	max_hp = float(def["max_hp"])
	radius = float(def["radius"])
	speed = float(def["speed"])
	damage = float(def["damage"])
	defense = float(def["defense"])
	crit = float(def["crit"])
	attack_kind = str(def["attack_kind"])
	var shape := shape_node.shape as CircleShape2D
	if shape != null:
		shape.radius = radius
	sprite.sprite_frames = _build_frames(str(def["sheet"]))
	sprite.scale = Vector2(2.5, 2.5)
	shadow.texture = FxUtil.glow_texture(64, true)
	shadow.modulate = Color(0, 0, 0, 0.32)
	shadow.scale = Vector2(0.28, 0.22)
	_weapon_tex = null
	var w_name := str(def.get("weapon", ""))
	if w_name != "" and ResourceLoader.exists("res://assets/%s.png" % w_name):
		_weapon_tex = load("res://assets/%s.png" % w_name)
	_weapon_cfg = def.get("weapon_cfg", {})
	weapon.texture = _weapon_tex
	weapon.centered = false
	weapon.visible = false

func reset_for_run(spawn: Vector2) -> void:
	hp = max_hp
	alive = true
	velocity = Vector2.ZERO
	action = "idle"
	action_t = 0.0
	attack_cd = 0.0
	dodge_cd = 0.0
	iframes = 0.0
	hit_flash = 0.0
	attack_hit_done = false
	facing = 1
	collision_layer = 2
	collision_mask = 1
	position = spawn
	visible = true
	set_physics_process(true)
	_play_anim("idle_" + DIR_NAMES[facing], true)
	_update_visuals()

func prepare_room(spawn: Vector2) -> void:
	position = spawn
	facing = 1
	action = "idle"
	action_t = 0.0
	attack_hit_done = false
	velocity = Vector2.ZERO
	iframes = 0.0
	hit_flash = 0.0
	_play_anim("idle_" + DIR_NAMES[facing], true)
	_update_visuals()

func _physics_process(delta: float) -> void:
	if world == null or str(world.result) != "running" or not alive:
		return
	attack_cd = maxf(0.0, attack_cd - delta)
	dodge_cd = maxf(0.0, dodge_cd - delta)
	iframes = maxf(0.0, iframes - delta)
	hit_flash = maxf(0.0, hit_flash - delta)

	if action == "attack":
		action_t += delta
		velocity = Vector2.ZERO
		if not attack_hit_done and action_t >= 0.11:
			attack_hit_done = true
			_do_attack_hit()
		if action_t >= 0.42:
			_set_action("idle")
		_update_visuals()
		return
	if action == "dodge":
		action_t += delta
		if action_t < 0.24:
			velocity = dodge_dir * 238.0
			move_and_slide()
		else:
			velocity = Vector2.ZERO
			_set_action("idle")
		_update_visuals()
		return
	if action == "hit":
		action_t += delta
		velocity = Vector2.ZERO
		if action_t >= 0.16:
			_set_action("idle")
		_update_visuals()
		return

	var dx := (1.0 if input_state.get("right", false) else 0.0) - (1.0 if input_state.get("left", false) else 0.0)
	var dy := (1.0 if input_state.get("down", false) else 0.0) - (1.0 if input_state.get("up", false) else 0.0)
	var dir := Vector2(dx, dy)
	if dir.length() > 0.0:
		dir = dir.normalized()
		facing = _facing_from_vec(dir.x, dir.y)

	if input_state.get("attack", false) and attack_cd <= 0.0:
		action = "attack"
		action_t = 0.0
		attack_cd = 0.44
		attack_hit_done = false
		velocity = Vector2.ZERO
		_play_anim("attack_" + DIR_NAMES[facing], true)
		_update_visuals()
		return
	if input_state.get("dodge", false) and dodge_cd <= 0.0:
		action = "dodge"
		action_t = 0.0
		dodge_cd = 0.72
		iframes = maxf(iframes, 0.28)
		dodge_dir = dir if dir.length() > 0.0 else DungeonData.DIR_VEC[facing]
		world.stats["dodges"] = int(world.stats["dodges"]) + 1
		_play_anim("walk_" + DIR_NAMES[facing], true)
		_update_visuals()
		return

	if dir.length() > 0.0:
		action = "walk"
		velocity = dir * speed
		move_and_slide()
		_play_anim("walk_" + DIR_NAMES[facing])
	else:
		action = "idle"
		velocity = Vector2.ZERO
		_play_anim("idle_" + DIR_NAMES[facing])
	_update_visuals()

func _set_action(new_action: String) -> void:
	action = new_action
	action_t = 0.0
	if new_action == "idle":
		_play_anim("idle_" + DIR_NAMES[facing])
	elif new_action == "walk":
		_play_anim("walk_" + DIR_NAMES[facing])

func _do_attack_hit() -> void:
	if world == null:
		return
	if attack_kind == "melee":
		var fvec: Vector2 = DungeonData.DIR_VEC[facing]
		var circle := CircleShape2D.new()
		circle.radius = 80.0
		var q := PhysicsShapeQueryParameters2D.new()
		q.shape = circle
		q.transform = Transform2D(0.0, global_position)
		q.collision_mask = 4
		q.collide_with_bodies = true
		q.collide_with_areas = false
		var hits := get_world_2d().direct_space_state.intersect_shape(q, 32)
		var seen := {}
		for hit in hits:
			var body = hit.get("collider")
			if body == null or not (body is Enemy):
				continue
			if not body.alive or seen.has(body.get_instance_id()):
				continue
			seen[body.get_instance_id()] = true
			var v: Vector2 = body.position - position
			var d := v.length()
			if d > 64.0 + body.radius * 0.5:
				continue
			if d > 1.0 and fvec.angle_to(v.normalized()) > deg_to_rad(64.0):
				continue
			body.take_damage(_roll_damage())
		world.spawn_slash(position, facing, true, false)
	else:
		var target = world.nearest_enemy(position, 300.0)
		var dvec: Vector2
		if target != null:
			dvec = (target.position - position).normalized()
		else:
			dvec = DungeonData.DIR_VEC[facing]
		world.spawn_projectile("hero", position + dvec * 10.0, dvec, 520.0, _roll_damage(), 5.0, 1.2, 300.0, false)
		world.spawn_spark(position + dvec * 12.0, Color("7dd3fc"), 0.12)

func _roll_damage() -> float:
	var d := damage
	if world != null and world.rng.randf() < crit:
		d *= 1.5
	return d

func take_damage(raw: float) -> void:
	if not alive or iframes > 0.0 or world == null or str(world.result) != "running":
		return
	var final := maxf(1.0, raw - defense)
	hp = maxf(0.0, hp - final)
	iframes = 0.35
	hit_flash = 0.15
	world.stats["damage_taken"] = int(world.stats["damage_taken"]) + int(round(final))
	world.spawn_float_text(position + Vector2(0, -24), "-" + str(int(round(final))), Color("fda4af"))
	emit_signal("hp_changed", hp, max_hp)
	if hp <= 0.0:
		alive = false
		action = "dead"
		action_t = 0.0
		velocity = Vector2.ZERO
		collision_layer = 0
		collision_mask = 0
		weapon.visible = false
		_play_anim("dead_" + DIR_NAMES[facing], true)
		emit_signal("died")
	else:
		action = "hit"
		action_t = 0.0
		velocity = Vector2.ZERO
		_play_anim("hit_" + DIR_NAMES[facing], true)
	_update_visuals()

func _update_visuals() -> void:
	var mod := Color(1, 1, 1, 1)
	if hit_flash > 0.0:
		mod = Color(2.0, 1.75, 1.75, 1.0)
	elif action == "dodge":
		mod = Color(1, 1, 1, 0.66)
	elif action == "dead":
		mod = Color(1, 1, 1, 0.5)
	sprite.modulate = mod
	weapon.modulate = mod
	if _weapon_tex != null and alive:
		weapon.visible = true
		var hand := Vector2(-9.0 if facing == 2 else 9.0, 0.0 if facing == 1 else 2.0)
		var sc := float(_weapon_cfg.get("scale", 2.0))
		var w := float(_weapon_tex.get_width()) * sc
		var h := float(_weapon_tex.get_height()) * sc
		weapon.position = hand - Vector2(w * float(_weapon_cfg.get("sx", 0.5)), h * float(_weapon_cfg.get("sy", 0.5)))
	else:
		weapon.visible = false

func _play_anim(anim: String, restart: bool = false) -> void:
	if not restart and _anim_key == anim:
		return
	_anim_key = anim
	sprite.stop()
	sprite.play(anim)
	sprite.frame = 0

func _build_frames(sheet_name: String) -> SpriteFrames:
	var sf := SpriteFrames.new()
	sf.remove_animation("default")
	var tex: Texture2D = load("res://assets/%s.png" % sheet_name)
	for dir in range(4):
		var dname: String = DIR_NAMES[dir]
		_add_anim(sf, "idle_" + dname, tex, dir, [0], 1.0, false)
		_add_anim(sf, "walk_" + dname, tex, dir, [0, 1, 2, 3], 9.0, true)
		_add_anim(sf, "attack_" + dname, tex, dir, [4, 5, 6], 8.0, false)
		_add_anim(sf, "hit_" + dname, tex, dir, [0, 1], 12.0, false)
		_add_anim(sf, "dead_" + dname, tex, dir, [0], 1.0, false)
	return sf

func _add_anim(sf: SpriteFrames, anim: String, tex: Texture2D, col: int, rows: Array, fps: float, loop: bool) -> void:
	sf.add_animation(anim)
	sf.set_animation_speed(anim, fps)
	sf.set_animation_loop(anim, loop)
	for row in rows:
		var at := AtlasTexture.new()
		at.atlas = tex
		at.region = Rect2(col * HERO_FRAME, int(row) * HERO_FRAME, HERO_FRAME, HERO_FRAME)
		at.filter_clip = true
		sf.add_frame(anim, at)

func _facing_from_vec(dx: float, dy: float) -> int:
	if absf(dx) > absf(dy):
		return 3 if dx > 0.0 else 2
	return 0 if dy > 0.0 else 1