extends SceneTree

# 无头验收：加载 main.tscn，由 AStarGrid2D 机器人自动通关三间房。
# 运行：godot --headless --fixed-fps 60 --path <工程> --script res://tests/test_smoke.gd -- --hero=knight --bot

var hero_id := "knight"
var time_limit := 240.0
var debug_out := false

func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--hero="):
			hero_id = a.trim_prefix("--hero=")
		elif a.begins_with("--limit="):
			time_limit = float(a.trim_prefix("--limit="))
		elif a == "--debug":
			debug_out = true
	call_deferred("_run")

func _run() -> void:
	var main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	if str(main.screen) != "game":
		main.start_hero(hero_id)
	main.set_autopilot(true)
	var world: DungeonWorld = main.world
	world.run_ended.connect(func(_r: String) -> void: pass)
	var last_room := -999
	var last_sec := -1
	while world.result == "running" and world.time < time_limit:
		await physics_frame
		if world.room_index != last_room:
			last_room = world.room_index
			print("[room] -> %d %s hp=%d" % [world.room_index + 1, str(world.room["name"]), int(world.hero.hp)])
		if debug_out:
			var sec := int(floor(world.time))
			if sec != last_sec:
				last_sec = sec
				var alive_list := PackedStringArray()
				for e in world.enemies:
					if is_instance_valid(e) and e.alive:
						alive_list.append("%s@%d,%d" % [e.enemy_id, int(e.position.x), int(e.position.y)])
				print("[dbg] t=%.1f room=%d hero=%d,%d hp=%d action=%s enemies=%s" % [
					world.time, world.room_index + 1, int(world.hero.position.x), int(world.hero.position.y),
					int(world.hero.hp), world.hero.action, ",".join(alive_list)
				])
	var win := world.result == "win"
	print("[result] result=%s hero=%s god=false t=%.1f room=%d kills=%d hp=%d dmg_dealt=%d dmg_taken=%d" % [
		world.result, hero_id, world.time, world.room_index + 1,
		int(world.stats["kills"]), int(world.hero.hp), int(world.stats["damage_dealt"]), int(world.stats["damage_taken"])
	])
	if not win:
		print("[fail] bot did not win")
	quit(0 if win else 1)