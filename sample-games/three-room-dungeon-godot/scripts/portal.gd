class_name Portal
extends Area2D

# 传送门：Area2D 检测英雄进入，Line2D/Polygon2D 光源合成视觉。

signal hero_entered

var _t: float = 0.0
var _glow: Sprite2D
var _glow_inner: Sprite2D
var _ring: Line2D
var _ring_inner: Line2D

func _ready() -> void:
	monitoring = true
	monitorable = false
	collision_layer = 0
	collision_mask = 2
	body_entered.connect(_on_body_entered)

	_glow = Sprite2D.new()
	_glow.texture = FxUtil.glow_texture(64)
	_glow.modulate = Color(0.99, 0.86, 0.42, 0.34)
	_glow.scale = Vector2(1.25, 1.25)
	add_child(_glow)

	_glow_inner = Sprite2D.new()
	_glow_inner.texture = FxUtil.glow_texture(64)
	_glow_inner.modulate = Color(0.99, 0.9, 0.55, 0.48)
	_glow_inner.scale = Vector2(0.68, 0.68)
	add_child(_glow_inner)

	_ring = Line2D.new()
	_ring.points = FxUtil.circle_points(19.0, 20, 0.0, PI * 1.2)
	_ring.width = 1.5
	_ring.default_color = Color(0.98, 0.79, 0.36, 0.72)
	_ring.antialiased = true
	add_child(_ring)

	_ring_inner = Line2D.new()
	_ring_inner.points = FxUtil.circle_points(14.0, 28)
	_ring_inner.closed = true
	_ring_inner.width = 1.9
	_ring_inner.default_color = Color(0.99, 0.95, 0.75, 0.95)
	_ring_inner.antialiased = true
	add_child(_ring_inner)

	var arrow := Polygon2D.new()
	arrow.polygon = PackedVector2Array([Vector2(0, -29), Vector2(-5, -21), Vector2(5, -21)])
	arrow.color = Color("fde68a")
	add_child(arrow)

func _process(delta: float) -> void:
	_t += delta
	var pulse := 1.0 + 0.1 * sin(_t * 5.0)
	_glow.scale = Vector2(1.18, 1.18) * pulse
	_glow_inner.scale = Vector2(0.64, 0.64) * pulse
	_ring.rotation = _t * 1.4
	_ring_inner.scale = Vector2(1.0, 1.0) * (1.0 + 0.12 * sin(_t * 4.0))

func _on_body_entered(body: Node) -> void:
	if body is Hero and body.alive:
		emit_signal("hero_entered")