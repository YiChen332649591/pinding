extends SceneTree

# 交互入口验收：标题卡片真实鼠标点击 → 开局；失败结算 → 返回选人按钮 / 重开按钮；键盘 ESC 返回。

var main: Node = null
var failures: int = 0

func _initialize() -> void:
	call_deferred("_run")

func _check(cond: bool, label: String) -> void:
	if cond:
		print("[ui-ok] ", label)
	else:
		failures += 1
		print("[ui-fail] ", label)

func _click(pos: Vector2) -> void:
	var press := InputEventMouseButton.new()
	press.position = pos
	press.global_position = pos
	press.button_index = MOUSE_BUTTON_LEFT
	press.button_mask = MOUSE_BUTTON_MASK_LEFT
	press.pressed = true
	root.push_input(press, true)
	await process_frame
	var release := InputEventMouseButton.new()
	release.position = pos
	release.global_position = pos
	release.button_index = MOUSE_BUTTON_LEFT
	release.button_mask = 0
	release.pressed = false
	root.push_input(release, true)
	await process_frame
	await process_frame

func _press_key(keycode: int) -> void:
	var ev := InputEventKey.new()
	ev.keycode = keycode
	ev.physical_keycode = keycode
	ev.pressed = true
	root.push_input(ev)
	await process_frame
	var up := InputEventKey.new()
	up.keycode = keycode
	up.physical_keycode = keycode
	up.pressed = false
	root.push_input(up)
	await process_frame

func _run() -> void:
	main = load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	await process_frame
	await process_frame
	_check(main.screen == "title", "启动停在标题选人")
	var cards = main.title_screen.cards.get_children()
	_check(cards.size() == 4, "标题页生成 4 张英雄卡片 (Button)")
	if cards.size() >= 1:
		var c0: Vector2 = cards[0].get_global_rect().get_center()
		await _click(c0)
		_check(main.screen == "game" and main.world.result == "running", "鼠标点击银甲剑士卡片进入游戏")
		if main.screen != "game":
			print("[ui-result] failures=%d" % (failures + 1))
			quit(1)
			return
		_check(main.world.hero.def["id"] == "knight", "英雄为 knight")
		# 强制失败打开结算面板
		main.world.hero.iframes = 0.0
		main.world.hero.take_damage(9999.0)
		await process_frame
		await process_frame
		_check(main.world.result == "lose", "英雄死亡进入失败结算")
		_check(main.hud.result_layer.visible, "失败结算面板显示")
		var title_btn: Button = main.hud.title_btn
		await _click(title_btn.get_global_rect().get_center())
		_check(main.screen == "title" and main.title_screen.root.visible, "点击返回选人按钮回到标题")
		# 再点第二张卡
		if cards.size() >= 2:
			await _click(cards[1].get_global_rect().get_center())
			_check(main.screen == "game" and main.world.hero.def["id"] == "berserker", "点击赤焰狂战卡片进入游戏")
			main.world.hero.iframes = 0.0
			main.world.hero.take_damage(9999.0)
			await process_frame
			await process_frame
			_check(main.hud.result_layer.visible, "狂战失败结算面板显示")
			await _click(main.hud.restart_btn.get_global_rect().get_center())
			_check(main.world.result == "running" and not main.hud.result_layer.visible, "点击重开按钮重新开局")
			_check(main.world.hero.def["id"] == "berserker" and main.world.hero.hp == main.world.hero.max_hp, "重开保留英雄且回满血")
			await _press_key(KEY_ESCAPE)
			_check(main.screen == "title" and main.title_screen.root.visible, "键盘 ESC 返回标题")
			await _press_key(KEY_3)
			_check(main.screen == "game" and main.world.hero.def["id"] == "ranger", "键盘 3 选择苍蓝游侠")
	print("[ui-result] failures=%d" % failures)
	quit(0 if failures == 0 else 1)