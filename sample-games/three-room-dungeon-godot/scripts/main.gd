extends Node

# 三间地牢 · Godot 原生模块版 v0.2
# 场景树：World(Node2D/World.tscn) + HUD(CanvasLayer/HUD.tscn) + TitleScreen(CanvasLayer/TitleScreen.tscn)

@onready var world: DungeonWorld = $World
@onready var hud: GameHUD = $HUD
@onready var title_screen: TitleScreen = $TitleScreen

var screen := "title"
var selected_hero := "knight"
var autopilot := false
var debug_out := false
var shot_path := ""
var shot_frames := 12
var shot_wait := 0
var _shot_started := false
var _astar: AStarGrid2D = null
var _astar_room: int = -1

func _ready() -> void:
	title_screen.hero_selected.connect(_on_hero_selected)
	hud.restart_requested.connect(_on_restart_requested)
	hud.title_requested.connect(show_title)
	world.run_ended.connect(_on_run_ended)
	var room_arg := -1
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--hero="):
			start_hero(arg.trim_prefix("--hero="))
		elif arg.begins_with("--shot="):
			shot_path = arg.trim_prefix("--shot=")
		elif arg.begins_with("--frames="):
			shot_frames = int(arg.trim_prefix("--frames="))
		elif arg == "--bot":
			autopilot = true
		elif arg.begins_with("--room="):
			room_arg = clampi(int(arg.trim_prefix("--room=")), 0, DungeonData.ROOMS.size() - 1)
		elif arg == "--debug":
			debug_out = true
	if screen == "game" and room_arg >= 0:
		world._enter_room(room_arg)
		_astar_room = -1
	if screen == "title":
		show_title()

func set_autopilot(enabled: bool) -> void:
	autopilot = enabled

func start_hero(hero_id: String) -> void:
	selected_hero = hero_id
	screen = "game"
	title_screen.root.visible = false
	hud.root.visible = true
	world.visible = true
	hud.hide_result()
	world.start_run(hero_id)
	_astar_room = -1

func show_title() -> void:
	screen = "title"
	world.stop_run()
	world.visible = false
	hud.root.visible = false
	hud.hide_result()
	title_screen.root.visible = true

func _on_hero_selected(hero_id: String) -> void:
	start_hero(hero_id)

func _on_restart_requested() -> void:
	if screen == "game":
		hud.hide_result()
		world.start_run(selected_hero)
		_astar_room = -1

func _on_run_ended(result: String) -> void:
	hud.show_result(result == "win", world.hero_def, world.time, world.stats)

func _physics_process(_delta: float) -> void:
	if screen == "game" and world.hero != null:
		if autopilot:
			world.hero.input_state = _bot_input()
		else:
			world.hero.input_state = _keyboard_input()

func _process(_delta: float) -> void:
	if screen == "game":
		hud.update_from(world)
	if not shot_path.is_empty() and not _shot_started:
		shot_wait += 1
		if shot_wait >= max(2, shot_frames):
			_shot_started = true
			_do_screenshot()

func _keyboard_input() -> Dictionary:
	return {
		"left": Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT),
		"right": Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT),
		"up": Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP),
		"down": Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN),
		"attack": Input.is_key_pressed(KEY_J) or Input.is_key_pressed(KEY_SPACE),
		"dodge": Input.is_key_pressed(KEY_SHIFT) or Input.is_key_pressed(KEY_K)
	}

func _unhandled_input(event: InputEvent) -> void:
	if event is InputEventKey and event.pressed and not event.echo:
		var key: int = event.keycode
		if screen == "title":
			var idx := -1
			if key == KEY_1: idx = 0
			elif key == KEY_2: idx = 1
			elif key == KEY_3: idx = 2
			elif key == KEY_4: idx = 3
			if idx >= 0:
				start_hero(str(DungeonData.HEROES[idx]["id"]))
		elif screen == "game":
			if key == KEY_R:
				_on_restart_requested()
			elif key == KEY_ESCAPE:
				show_title()

func _do_screenshot() -> void:
	await RenderingServer.frame_post_draw
	var img := get_viewport().get_texture().get_image()
	var err := img.save_png(shot_path)
	print("[shot] ", shot_path, " err=", err)
	get_tree().quit()

# ---------------- 自动演示机器人（AStarGrid2D 寻路 + 物理射线视野） ----------------

func _ensure_astar() -> void:
	if _astar != null and _astar_room == world.room_index:
		return
	_astar_room = world.room_index
	_astar = AStarGrid2D.new()
	_astar.region = Rect2i(0, 0, DungeonData.COLS, DungeonData.ROWS)
	_astar.cell_size = Vector2(DungeonData.TILE, DungeonData.TILE)
	_astar.offset = Vector2(DungeonData.TILE * 0.5, DungeonData.TILE * 0.5)
	_astar.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_NEVER
	_astar.update()
	var cols := DungeonData.COLS
	var rows := DungeonData.ROWS
	for c in range(cols):
		_astar.set_point_solid(Vector2i(c, 0), true)
		_astar.set_point_solid(Vector2i(c, rows - 1), true)
	for r in range(rows):
		_astar.set_point_solid(Vector2i(0, r), true)
		_astar.set_point_solid(Vector2i(cols - 1, r), true)
	if not world.room.is_empty():
		for p in world.room["pillars"]:
			_astar.set_point_solid(Vector2i(int(p[0]), int(p[1])), true)

func _astar_next_point(from_pos: Vector2, target_pos: Vector2) -> Vector2:
	_ensure_astar()
	var tile := float(DungeonData.TILE)
	var from_cell := Vector2i(clampi(int(floor(from_pos.x / tile)), 0, DungeonData.COLS - 1), clampi(int(floor(from_pos.y / tile)), 0, DungeonData.ROWS - 1))
	var to_cell := Vector2i(clampi(int(floor(target_pos.x / tile)), 0, DungeonData.COLS - 1), clampi(int(floor(target_pos.y / tile)), 0, DungeonData.ROWS - 1))
	if _astar.is_point_solid(to_cell):
		var best := Vector2i(-1, -1)
		var best_d := 99999.0
		for dr in range(-2, 3):
			for dc in range(-2, 3):
				var c := to_cell + Vector2i(dc, dr)
				if c.x <= 0 or c.y <= 0 or c.x >= DungeonData.COLS - 1 or c.y >= DungeonData.ROWS - 1:
					continue
				if _astar.is_point_solid(c):
					continue
				var w := Vector2(c.x * tile + tile * 0.5, c.y * tile + tile * 0.5)
				var d := w.distance_to(target_pos)
				if d < best_d:
					best_d = d
					best = c
		if best.x >= 0:
			to_cell = best
	if _astar.is_point_solid(from_cell):
		return target_pos
	var path := _astar.get_point_path(from_cell, to_cell)
	# path[0] 是当前格中心，直接看下一格；避免刚离开中心又被吸回起点造成来回抖动
	for i in range(1, path.size()):
		if path[i].distance_to(from_pos) > 4.0:
			return path[i]
	return target_pos

func _bot_input() -> Dictionary:
	var inp := {"left": false, "right": false, "up": false, "down": false, "attack": false, "dodge": false}
	if world.result != "running" or world.hero == null or not world.hero.alive:
		return inp
	var hpos: Vector2 = world.hero.position
	var target: Enemy = null
	var target_pos := Vector2.ZERO
	var target_dist := 99999.0
	var portal_target := world.portal_active and world.room["portal"] != null
	if portal_target:
		target_pos = Vector2(float(world.room["portal"][0]), float(world.room["portal"][1]))
		target_dist = hpos.distance_to(target_pos)
		if target_dist <= 20.0:
			return inp
	else:
		for e in world.enemies:
			if not is_instance_valid(e) or not e.alive:
				continue
			var d: float = e.position.distance_to(hpos)
			if d < target_dist:
				target_dist = d
				target_pos = e.position
				target = e
		if target == null:
			return inp

	var attack_reach := 58.0 if world.hero.attack_kind == "melee" else 180.0
	var attack_ready := false
	if target != null:
		if target_dist <= attack_reach:
			if world.hero.attack_kind == "melee":
				attack_ready = true
			elif world.line_of_sight(hpos, target_pos):
				attack_ready = true
	if attack_ready:
		if world.hero.action == "attack" or world.hero.attack_cd > 0.0:
			return inp
		var dirv := target_pos - hpos
		if dirv.length() > 0.001:
			var nd := dirv.normalized()
			if absf(nd.x) > absf(nd.y):
				inp["right"] = nd.x > 0.0
				inp["left"] = nd.x < 0.0
			else:
				inp["down"] = nd.y > 0.0
				inp["up"] = nd.y < 0.0
		inp["attack"] = true
		return inp

	var waypoint := _astar_next_point(hpos, target_pos)
	var mv := waypoint - hpos
	if mv.length() > 2.0:
		var n := mv.normalized()
		inp["left"] = n.x < -0.15
		inp["right"] = n.x > 0.15
		inp["up"] = n.y < -0.15
		inp["down"] = n.y > 0.15
	# 被贴脸时尝试闪避（与原版机器人一致）
	if world.hero.action != "dodge" and world.hero.dodge_cd <= 0.0:
		for e in world.enemies:
			if is_instance_valid(e) and e.alive and e.alerted and e.position.distance_to(hpos) < 40.0:
				inp["dodge"] = true
				break
	return inp