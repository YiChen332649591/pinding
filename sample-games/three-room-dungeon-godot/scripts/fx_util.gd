class_name FxUtil
extends RefCounted

# 视觉特效共用工具：只生成 Godot 内置资源（GradientTexture2D / Line2D 点集），不手写贴图文件。

static var _tex_cache: Dictionary = {}

static func glow_texture(size: int = 64, hard_edge: bool = false) -> GradientTexture2D:
	var key := "%d_%s" % [size, "hard" if hard_edge else "soft"]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var g := Gradient.new()
	if hard_edge:
		g.offsets = PackedFloat32Array([0.0, 0.78, 1.0])
		g.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 1), Color(1, 1, 1, 0)])
	else:
		g.offsets = PackedFloat32Array([0.0, 0.45, 1.0])
		g.colors = PackedColorArray([Color(1, 1, 1, 1), Color(1, 1, 1, 0.55), Color(1, 1, 1, 0)])
	var t := GradientTexture2D.new()
	t.gradient = g
	t.width = size
	t.height = size
	t.fill = GradientTexture2D.FILL_RADIAL
	t.fill_from = Vector2(0.5, 0.5)
	t.fill_to = Vector2(1.0, 0.5)
	_tex_cache[key] = t
	return t

static func circle_points(radius: float, segments: int = 32, from_angle: float = 0.0, to_angle: float = TAU) -> PackedVector2Array:
	var pts := PackedVector2Array()
	var closed := absf(to_angle - from_angle) >= TAU - 0.001
	for i in range(segments + 1):
		var a := from_angle + (to_angle - from_angle) * float(i) / float(segments)
		pts.append(Vector2(cos(a), sin(a)) * radius)
	if closed and pts.size() > 1:
		pts.remove_at(pts.size() - 1)
	return pts

static func stylebox(bg: Color, border: Color = Color(0, 0, 0, 0), border_width: int = 0, radius: int = 4) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(border_width)
	sb.set_corner_radius_all(radius)
	return sb