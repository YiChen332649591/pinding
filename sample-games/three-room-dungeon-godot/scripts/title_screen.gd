class_name TitleScreen
extends CanvasLayer

# 标题/选人：原生 Control 布局（Button 卡片、TextureRect 头像、Label 文案）。

signal hero_selected(hero_id: String)

@onready var root: Control = $Root
@onready var cards: HBoxContainer = $Root/Cards

func _ready() -> void:
	_add_glow(Color(0.14, 0.32, 0.55, 0.38), Vector2(-90, -150), 520.0)
	_add_glow(Color(0.55, 0.18, 0.25, 0.30), Vector2(630, 300), 520.0)
	for i in range(DungeonData.HEROES.size()):
		_build_card(i, DungeonData.HEROES[i])

func _add_glow(col: Color, pos: Vector2, size: float) -> void:
	var tr := TextureRect.new()
	tr.texture = FxUtil.glow_texture(256)
	tr.modulate = col
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_SCALE
	tr.position = pos
	tr.size = Vector2(size, size)
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root.add_child(tr)
	root.move_child(tr, 1)

func _build_card(index: int, h: Dictionary) -> void:
	var style_col := Color(str(h["style"]))
	var btn := Button.new()
	btn.custom_minimum_size = Vector2(200, 332)
	btn.focus_mode = Control.FOCUS_NONE
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var normal := FxUtil.stylebox(Color(0.05, 0.085, 0.16, 0.96), Color(style_col.r, style_col.g, style_col.b, 0.5), 1, 0)
	normal.shadow_color = Color(0, 0, 0, 0.35)
	normal.shadow_size = 5
	normal.shadow_offset = Vector2(3, 5)
	var hover := FxUtil.stylebox(Color(0.075, 0.12, 0.22, 0.99), Color(style_col.r, style_col.g, style_col.b, 0.9), 2, 0)
	hover.shadow_color = Color(0, 0, 0, 0.4)
	hover.shadow_size = 7
	hover.shadow_offset = Vector2(3, 6)
	var pressed := FxUtil.stylebox(Color(0.06, 0.1, 0.19, 0.99), Color(style_col.r, style_col.g, style_col.b, 0.95), 2, 0)
	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.pressed.connect(_on_card_pressed.bind(str(h["id"])))
	cards.add_child(btn)

	var margin := MarginContainer.new()
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.mouse_filter = Control.MOUSE_FILTER_IGNORE
	margin.add_theme_constant_override("margin_left", 14)
	margin.add_theme_constant_override("margin_right", 14)
	margin.add_theme_constant_override("margin_top", 14)
	margin.add_theme_constant_override("margin_bottom", 10)
	btn.add_child(margin)

	var vb := VBoxContainer.new()
	vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vb.add_theme_constant_override("separation", 0)
	margin.add_child(vb)

	var at := AtlasTexture.new()
	at.atlas = load("res://assets/%s.png" % str(h["sheet"]))
	at.region = Rect2(0, 0, 16, 16)
	at.filter_clip = true
	var portrait := TextureRect.new()
	portrait.texture = at
	portrait.custom_minimum_size = Vector2(96, 96)
	portrait.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	portrait.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	portrait.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	portrait.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vb.add_child(portrait)

	vb.add_child(_spacer(18))
	vb.add_child(_label("%s" % str(h["name"]), 20, Color("f8fafc")))
	vb.add_child(_spacer(4))
	vb.add_child(_label("%s · %s" % [str(h["short"]), str(h["tag"])], 14, style_col))
	vb.add_child(_spacer(18))
	vb.add_child(_label("血量 %d  攻击 %d" % [int(h["max_hp"]), int(h["damage"])], 13, Color("cbd5e1")))
	vb.add_child(_spacer(6))
	vb.add_child(_label("速度 %d  防御 %d" % [int(h["speed"]), int(h["defense"])], 13, Color("cbd5e1")))
	vb.add_child(_spacer(16))
	var desc := _label(str(h["desc"]), 11, Color("94a3b8"))
	desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	desc.custom_minimum_size = Vector2(0, 28)
	vb.add_child(desc)

	var flex := Control.new()
	flex.size_flags_vertical = Control.SIZE_EXPAND_FILL
	flex.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vb.add_child(flex)
	vb.add_child(_label("按 %d 或点击开始" % (index + 1), 13, Color("93c5fd")))

func _spacer(h: float) -> Control:
	var c := Control.new()
	c.custom_minimum_size = Vector2(0, h)
	c.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return c

func _label(text: String, font_size: int, color: Color) -> Label:
	var l := Label.new()
	l.text = text
	l.add_theme_font_size_override("font_size", font_size)
	l.add_theme_color_override("font_color", color)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return l

func _on_card_pressed(hero_id: String) -> void:
	emit_signal("hero_selected", hero_id)