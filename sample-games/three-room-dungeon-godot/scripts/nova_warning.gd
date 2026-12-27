class_name NovaWarning
extends Node2D

# BOSS 红圈震地预警：Timer 节点计时 + Sprite2D/Line2D 进度表现，结束发 exploded 信号。

signal exploded(pos: Vector2, radius: float, damage: int)

var radius: float = 58.0
var duration: float = 0.72
var damage: int = 8
var _elapsed: float = 0.0
var _fill: Sprite2D
var _ring: Line2D
var _ring_white: Line2D

func setup(pos: Vector2, rad: float, dur: float, dmg: int) -> void:
	position = pos
	radius = rad
	duration = dur
	damage = dmg

func _ready() -> void:
	var base := Sprite2D.new()
	base.texture = FxUtil.glow_texture(64)
	base.modulate = Color(0.94, 0.27, 0.27, 0.20)
	base.scale = Vector2(radius * 2.0 / 64.0, radius * 2.0 / 64.0)
	add_child(base)

	_fill = Sprite2D.new()
	_fill.texture = FxUtil.glow_texture(64, true)
	_fill.modulate = Color(0.98, 0.44, 0.44, 0.32)
	_fill.scale = Vector2(0.02, 0.02)
	add_child(_fill)

	_ring = Line2D.new()
	_ring.points = FxUtil.circle_points(radius, 40)
	_ring.closed = true
	_ring.width = 2.2
	_ring.default_color = Color(0.98, 0.44, 0.44, 0.85)
	_ring.antialiased = true
	add_child(_ring)

	_ring_white = Line2D.new()
	_ring_white.points = FxUtil.circle_points(radius, 40)
	_ring_white.closed = true
	_ring_white.width = 1.0
	_ring_white.default_color = Color(1.0, 0.79, 0.79, 0.85)
	_ring_white.antialiased = true
	add_child(_ring_white)

	var timer := Timer.new()
	timer.one_shot = true
	timer.wait_time = duration
	add_child(timer)
	timer.timeout.connect(_explode)
	timer.start()

func _process(delta: float) -> void:
	_elapsed += delta
	var p := clampf(_elapsed / maxf(duration, 0.001), 0.0, 1.0)
	var s := maxf(0.02, radius * 2.0 / 64.0 * p)
	_fill.scale = Vector2(s, s)
	var pulse := 0.65 + 0.3 * absf(sin(_elapsed * 14.0))
	_ring.modulate = Color(1, 1, 1, pulse)
	_ring_white.modulate = Color(1, 1, 1, 0.6 + 0.3 * pulse)

func _explode() -> void:
	emit_signal("exploded", global_position, radius, damage)
	queue_free()