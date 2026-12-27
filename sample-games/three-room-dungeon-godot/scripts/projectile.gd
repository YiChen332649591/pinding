class_name Projectile
extends Area2D

# 飞行物：Godot PhysicsDirectSpaceState2D 射线查询做命中（墙层 1 / 英雄 2 / 敌人 4），
# 视觉用 Line2D / Polygon2D / Sprite2D 组合，不手写逐帧碰撞。

var team: String = "hero"
var world: Node = null
var dir_vec: Vector2 = Vector2.RIGHT
var speed: float = 500.0
var damage: float = 10.0
var radius: float = 5.0
var life: float = 1.2
var traveled: float = 0.0
var max_distance: float = 300.0
var is_boss_shot: bool = false

@onready var shape_node: CollisionShape2D = $CollisionShape2D

func setup(team_name: String, pos: Vector2, dir: Vector2, spd: float, dmg: float, rad: float, life_sec: float, max_dist: float, boss_shot: bool, world_ref: Node) -> void:
	team = team_name
	world = world_ref
	position = pos
	dir_vec = dir.normalized()
	speed = spd
	damage = dmg
	radius = rad
	life = life_sec
	max_distance = max_dist
	is_boss_shot = boss_shot
	var shape := shape_node.shape as CircleShape2D
	if shape != null:
		shape.radius = radius
	monitoring = false
	monitorable = false
	_build_visual()

func _build_visual() -> void:
	if team == "hero":
		rotation = dir_vec.angle()
		var trail := Line2D.new()
		trail.points = PackedVector2Array([Vector2(-11, 0), Vector2(5, 0)])
		trail.width = 2.2
		trail.default_color = Color(0.49, 0.83, 1.0, 0.85)
		trail.antialiased = true
		add_child(trail)
		var shaft := Line2D.new()
		shaft.points = PackedVector2Array([Vector2(-7, 0), Vector2(7, 0)])
		shaft.width = 1.2
		shaft.default_color = Color(0.88, 0.95, 1.0, 0.95)
		shaft.antialiased = true
		add_child(shaft)
		var tip := Polygon2D.new()
		tip.polygon = PackedVector2Array([Vector2(9, 0), Vector2(4, 2.4), Vector2(4, -2.4)])
		tip.color = Color("e0f2fe")
		add_child(tip)
	else:
		var c1 := Color(0.99, 0.64, 0.68) if is_boss_shot else Color(0.99, 0.73, 0.45)
		var c2 := Color(0.96, 0.25, 0.37) if is_boss_shot else Color(0.98, 0.45, 0.18)
		var glow := Sprite2D.new()
		glow.texture = FxUtil.glow_texture(64)
		glow.modulate = Color(c2.r, c2.g, c2.b, 0.42)
		glow.scale = Vector2(26.0 / 64.0, 26.0 / 64.0)
		add_child(glow)
		var core := Sprite2D.new()
		core.texture = FxUtil.glow_texture(64, true)
		core.modulate = c1
		core.scale = Vector2(12.0 / 64.0, 12.0 / 64.0)
		add_child(core)
		var hot := Sprite2D.new()
		hot.texture = FxUtil.glow_texture(64, true)
		hot.modulate = Color(1, 1, 1, 0.95)
		hot.scale = Vector2(4.8 / 64.0, 4.8 / 64.0)
		add_child(hot)

func _physics_process(delta: float) -> void:
	if world == null:
		return
	var step_vec := dir_vec * speed * delta
	var from := global_position
	var to := from + step_vec
	var mask := 1 | (4 if team == "hero" else 2)
	var q := PhysicsRayQueryParameters2D.create(from, to, mask)
	q.collide_with_areas = false
	q.collide_with_bodies = true
	q.hit_from_inside = true
	var hit := get_world_2d().direct_space_state.intersect_ray(q)
	if not hit.is_empty():
		var collider = hit.get("collider")
		var hit_pos: Vector2 = hit.get("position", to)
		if team == "hero" and collider is Enemy and collider.alive:
			collider.take_damage(damage)
			world.spawn_spark(hit_pos, Color("bae6fd"), 0.15)
			queue_free()
			return
		if team == "enemy" and collider is Hero and collider.alive:
			collider.take_damage(damage)
			world.spawn_spark(hit_pos, Color("fca5a5"), 0.18)
			queue_free()
			return
		if collider is TileMapLayer:
			queue_free()
			return
	global_position = to
	life -= delta
	traveled += step_vec.length()
	if life <= 0.0 or traveled >= max_distance or not Rect2(0, 0, DungeonData.WORLD_W, DungeonData.WORLD_H).has_point(global_position):
		queue_free()