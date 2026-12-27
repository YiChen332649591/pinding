class_name GameHUD
extends CanvasLayer

# HUD 全部使用 Godot UI 节点：PanelContainer / Label / ProgressBar / Button，不再 _draw 手绘。

signal restart_requested
signal title_requested

@onready var root: Control = $Root
@onready var hero_name: Label = $Root/HeroPanel/Margin/VBox/HeroName
@onready var hp_text: Label = $Root/HeroPanel/Margin/VBox/HpRow/HpText
@onready var action_label: Label = $Root/HeroPanel/Margin/VBox/HpRow/ActionLabel
@onready var hp_bar: ProgressBar = $Root/HeroPanel/Margin/VBox/HpBar
@onready var room_title: Label = $Root/RoomPanel/Margin/VBox/RoomTitle
@onready var room_sub: Label = $Root/RoomPanel/Margin/VBox/RoomSub
@onready var boss_box: Control = $Root/BossBox
@onready var boss_name: Label = $Root/BossBox/BossName
@onready var boss_bar: ProgressBar = $Root/BossBox/BossBar
@onready var portal_panel: PanelContainer = $Root/PortalPanel
@onready var banner_title: Label = $Root/BannerTitle
@onready var banner_sub: Label = $Root/BannerSub
@onready var result_layer: Control = $Root/ResultLayer
@onready var result_title: Label = $Root/ResultLayer/ResultTitle
@onready var result_sub: Label = $Root/ResultLayer/ResultSub
@onready var restart_btn: Button = $Root/ResultLayer/ResultButtons/RestartBtn
@onready var title_btn: Button = $Root/ResultLayer/ResultButtons/TitleBtn

func _ready() -> void:
	restart_btn.pressed.connect(func() -> void: emit_signal("restart_requested"))
	title_btn.pressed.connect(func() -> void: emit_signal("title_requested"))
	_style_button(restart_btn)
	_style_button(title_btn)
	banner_title.modulate = Color(1, 0.92, 0.72, 0)
	banner_sub.modulate = Color(0.82, 0.86, 0.93, 0)

func _style_button(btn: Button) -> void:
	var normal := FxUtil.stylebox(Color(0.08, 0.14, 0.25, 0.95), Color(0.4, 0.55, 0.8, 0.5), 1, 2)
	var hover := FxUtil.stylebox(Color(0.11, 0.19, 0.33, 0.98), Color(0.55, 0.72, 0.98, 0.85), 1, 2)
	var pressed := FxUtil.stylebox(Color(0.06, 0.11, 0.2, 0.98), Color(0.4, 0.55, 0.8, 0.7), 1, 2)
	btn.add_theme_stylebox_override("normal", normal)
	btn.add_theme_stylebox_override("hover", hover)
	btn.add_theme_stylebox_override("pressed", pressed)
	btn.add_theme_color_override("font_color", Color("e2e8f0"))
	btn.add_theme_color_override("font_hover_color", Color("ffffff"))
	btn.add_theme_color_override("font_pressed_color", Color("cbd5e1"))
	btn.add_theme_font_size_override("font_size", 14)

func update_from(world: DungeonWorld) -> void:
	if world == null:
		return
	if world.hero != null and not world.hero_def.is_empty():
		hero_name.text = "%s · %s" % [str(world.hero_def["name"]), str(world.hero_def["short"])]
		hp_text.text = "血量 %d / %d" % [int(ceil(world.hero.hp)), int(world.hero.max_hp)]
		action_label.text = _action_label(world.hero.action)
		hp_bar.value = clampf(world.hero.hp / maxf(world.hero.max_hp, 1.0), 0.0, 1.0) * 100.0
	if not world.room.is_empty():
		room_title.text = "第 %d/%d 间 · %s" % [world.room_index + 1, DungeonData.ROOMS.size(), str(world.room["name"])]
		room_sub.text = "剩余敌人 %d / %d" % [world.alive_enemy_count(), world.room["enemies"].size()]
	if world.boss != null and is_instance_valid(world.boss) and world.boss.alive:
		boss_box.visible = true
		boss_name.text = "%s  ·  %s" % [str(world.boss.def["name"]), "二阶段 · 狂暴" if world.boss.phase >= 2 else "一阶段"]
		boss_bar.value = clampf(world.boss.hp / maxf(world.boss.max_hp, 1.0), 0.0, 1.0) * 100.0
	else:
		boss_box.visible = false
	portal_panel.visible = world.portal_active and world.result == "running"
	var a := 0.0
	if world.banner_t >= 0.0 and world.banner_t <= 1.6:
		a = sin(clampf(world.banner_t / 1.6, 0.0, 1.0) * PI)
	banner_title.text = world.banner_text
	banner_sub.text = world.banner_sub
	banner_title.modulate = Color(1.0, 0.92, 0.72, a)
	banner_sub.modulate = Color(0.82, 0.86, 0.93, a * 0.9)

func show_result(win: bool, hero_def: Dictionary, time: float, stats: Dictionary) -> void:
	result_layer.visible = true
	result_title.text = "通关！三间地牢已肃清" if win else "挑战失败"
	result_title.add_theme_color_override("font_color", Color("fde68a") if win else Color("fca5a5"))
	var sub := "银甲剑士" if str(hero_def.get("id", "")) == "knight" else str(hero_def.get("name", ""))
	if win:
		sub += " · 用时 %.1fs · 击杀 %d · 承伤 %d" % [time, int(stats.get("kills", 0)), int(stats.get("damage_taken", 0))]
	result_sub.text = sub

func hide_result() -> void:
	result_layer.visible = false

func _action_label(action: String) -> String:
	match action:
		"idle": return "站立"
		"walk": return "行走"
		"attack": return "攻击"
		"dodge": return "闪避"
		"hit": return "受击"
		"dead": return "倒地"
	return action