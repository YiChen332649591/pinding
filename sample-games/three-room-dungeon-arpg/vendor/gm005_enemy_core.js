/* GM005 敌人角色通用模板 · 浏览器/Node 通用核心（经典脚本，file:// 可直接加载使用） */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GM005Core = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SCHEMA = 'gameplug.module/2.0';
  var MODULE_ID = 'generic:enemy-character';
  var MODULE_CODE = 'GM005';
  var MODULE_NAME = '敌人角色（敌人 AI 通用模板）';
  var VERSION = '1.0.0';
  var PROVIDES = ['monster.catalog', 'monster.ai', 'enemy.unit', 'enemy.view'];
  var STATES = ['idle', 'patrol', 'chase', 'attack', 'stunned', 'dead'];
  var FACINGS = ['left', 'right', 'up', 'down'];
  var AI_TYPES = ['chaser', 'dummy'];

  var RULES = [
    '定义与实例分离：EnemyDef 是静态数据（monster.catalog），Enemy 是运行时实例（enemy.unit）。',
    '状态机固定为 idle / patrol / chase / attack / stunned / dead；死亡后不再移动、追击或攻击。',
    '目标发现走 aggro_range：进入范围才锁定；已锁定目标离开 1.5 倍 aggro_range 或死亡才丢失。',
    'AI 输出 intent；默认用无碰撞直线位移兜底，可设 auto_move=false 只取意图交给碰撞模块。',
    '技能由定义表驱动，默认全部自动释放；getAbilities() 看冷却，getAvailableSkills() 取当前可用。',
    '受击、死亡、掉落只发事件；扣玩家血、掉落实物、计分、音效由外部消费事件或插槽处理。',
    '渲染层只读 getViewState()：anim / facing / hp_ratio_bp / hit_flash / status_icons / dead。',
    '属性、网格碰撞、状态效果、掉落、音效 5 个插槽默认关闭，按需 bindSlot + enableSlot 接上。',
    '碰撞体、受击盒、寻路、关卡刷怪波次、掉落结算、伤害公式不在本模板核心内。'
  ];

  var DEFAULT_DEFINITIONS = [
    {
      id: 'slime', name: '史莱姆', level: 1, max_health: 40, attack: 6, defense: 1,
      move_speed: 80, ai: 'chaser', aggro_range: 160, attack_range: 38, attack_cooldown: 1.2,
      patrol_radius: 0, facing: 'right', tags: ['近战', '软体', '入门怪'],
      skills: [{ name: 'Bite', cooldown: 1.2, range: 38, damage_bonus: 2, description: '黏液啃咬：贴身后自动释放' }],
      loot: [
        { item: 'slime_gel', chance_bp: 10000, min: 1, max: 2 },
        { item: 'gold_coin', chance_bp: 5000, min: 1, max: 3 }
      ]
    },
    {
      id: 'skeleton', name: '骷髅兵', level: 2, max_health: 64, attack: 9, defense: 3,
      move_speed: 105, ai: 'chaser', aggro_range: 220, attack_range: 44, attack_cooldown: 1.0,
      patrol_radius: 60, facing: 'right', tags: ['近战', '亡灵', '巡逻'],
      skills: [
        { name: 'Slash', cooldown: 1.0, range: 44, damage_bonus: 3, description: '骨刃横扫：近身自动释放' },
        { name: 'HeavyStrike', cooldown: 3.2, range: 44, damage_bonus: 7, description: '重劈：长冷却高伤害（示例第二技能）' }
      ],
      loot: [
        { item: 'bone_shard', chance_bp: 10000, min: 1, max: 2 },
        { item: 'iron_coin', chance_bp: 3500, min: 1, max: 1 }
      ]
    },
    {
      id: 'bat', name: '洞窟蝙蝠', level: 1, max_health: 26, attack: 5, defense: 0,
      move_speed: 150, ai: 'chaser', aggro_range: 190, attack_range: 32, attack_cooldown: 0.8,
      patrol_radius: 90, facing: 'right', tags: ['近战', '飞行', '快速'],
      skills: [{ name: 'Dive', cooldown: 0.8, range: 32, damage_bonus: 1, description: '俯冲撕咬：高速贴身' }],
      loot: [{ item: 'bat_wing', chance_bp: 8000, min: 1, max: 2 }]
    },
    {
      id: 'training_dummy', name: '训练木桩', level: 1, max_health: 999, attack: 0, defense: 0,
      move_speed: 0, ai: 'dummy', aggro_range: 1, attack_range: 1, attack_cooldown: 1.0,
      patrol_radius: 0, facing: 'right', tags: ['站桩', '测试', '不还手'],
      skills: [{ name: 'None', cooldown: 1.0, range: 1, damage_bonus: 0, description: '木桩不主动释放' }],
      loot: []
    }
  ];

  var DEFAULT_SLOTS = [
    { key: 'stats', name: '角色属性', interface: 'unit.stats', required: false, default_enabled: false, provider: 'GM003', status: 'ready', note: '完整属性合成（base / bonus / final，万分比整数，GM003）' },
    { key: 'collision', name: '网格碰撞', interface: 'grid.collision', required: false, default_enabled: false, provider: 'G001/M007', status: 'ready', note: '2D 网格与碰撞底座' },
    { key: 'status', name: '异常状态', interface: 'combat.status', required: false, default_enabled: false, provider: 'G001/M021', status: 'ready', note: '状态效果定义；核心维护通用状态列表与晕眩计时' },
    { key: 'loot', name: '奖励掉落', interface: 'loot.table', required: false, default_enabled: false, provider: 'G001/M029', status: 'ready', note: '掉落表与稀有度 roll；核心死亡只发 loot_requested' },
    { key: 'audio', name: '音效反馈', interface: 'audio.cue', required: false, default_enabled: false, provider: 'G001/M006', status: 'ready', note: '受击 / 攻击 / 死亡音效 cue' }
  ];

  function copy(v) {
    if (v === undefined) return undefined;
    return JSON.parse(JSON.stringify(v));
  }

  function round6(n) { return Math.round(Number(n) * 1e6) / 1e6; }
  function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function jsRound(v) { return Math.floor(v + 0.5); }

  function num(value, field, def) {
    if (def === undefined) def = 0;
    if (value === null || value === undefined || value === '') return Number(def);
    if (typeof value === 'boolean') return value ? 1 : 0;
    var n = Number(value);
    if (!Number.isFinite(n)) throw new TypeError((field || 'value') + ' 必须是有限数字：' + value);
    return n;
  }

  function int(value, field, def) {
    return Math.trunc(num(value, field, def === undefined ? 0 : def));
  }

  function nextU32(state) {
    return (Math.imul(Number(state) >>> 0, 1664525) + 1013904223) >>> 0;
  }

  function normalizeSkills(rawSkills, attackCooldown, attackRange) {
    if (rawSkills === null || rawSkills === undefined) rawSkills = [{ name: 'Attack' }];
    if (!Array.isArray(rawSkills) || rawSkills.length === 0) rawSkills = [{ name: 'Attack' }];
    var out = [], seen = {};
    rawSkills.forEach(function (raw, i) {
      if (!raw || typeof raw !== 'object') throw new TypeError('skills[' + i + '] 必须是对象');
      var name = String(raw.name || '').trim();
      if (!name) throw new Error('技能名称不能为空');
      if (seen[name]) throw new Error('技能名称重复：' + name);
      seen[name] = true;
      var cooldown = num(raw.cooldown !== undefined ? raw.cooldown : attackCooldown, 'skill.cooldown');
      if (cooldown < 0) throw new Error('skill.cooldown 不能为负：' + name);
      var rng = num(raw.range !== undefined ? raw.range : attackRange, 'skill.range');
      if (rng < 0) throw new Error('skill.range 不能为负：' + name);
      var bonus = int(raw.damage_bonus !== undefined ? raw.damage_bonus : (raw.bonus_damage !== undefined ? raw.bonus_damage : 0), 'skill.damage_bonus');
      out.push({
        name: name, cooldown: round6(cooldown), range: round6(rng), damage_bonus: bonus,
        description: String(raw.description || '自动释放的基础攻击')
      });
    });
    return out;
  }

  function normalizeLoot(rawLoot) {
    if (rawLoot === null || rawLoot === undefined) return [];
    if (!Array.isArray(rawLoot)) throw new TypeError('loot 必须是数组');
    return rawLoot.map(function (raw, i) {
      if (!raw || typeof raw !== 'object') throw new TypeError('loot[' + i + '] 必须是对象');
      var item = String(raw.item || '').trim();
      if (!item) throw new Error('loot[' + i + '] 缺少 item');
      var chance = clampInt(int(raw.chance_bp !== undefined ? raw.chance_bp : 10000, 'loot.chance_bp'), 0, 10000);
      var lo = int(raw.min !== undefined ? raw.min : 1, 'loot.min');
      var hi = int(raw.max !== undefined ? raw.max : lo, 'loot.max');
      if (lo < 0) throw new Error('loot.min 不能为负：' + item);
      if (hi < lo) throw new Error('loot.max 不能小于 min：' + item);
      return { item: item, chance_bp: chance, min: lo, max: hi };
    });
  }

  function normalizeDefinition(raw) {
    if (!raw || typeof raw !== 'object') throw new TypeError('敌人定义必须是对象');
    var defId = String(raw.id || '').trim();
    if (!defId) throw new Error('敌人定义缺少 id');
    var name = String(raw.name || defId).trim() || defId;
    var maxHealth = int(raw.max_health !== undefined ? raw.max_health : (raw.hp !== undefined ? raw.hp : 1), 'max_health');
    if (maxHealth <= 0) throw new Error('max_health 必须大于 0：' + defId);
    var attack = int(raw.attack !== undefined ? raw.attack : (raw.damage !== undefined ? raw.damage : 0), 'attack');
    if (attack < 0) throw new Error('attack 不能为负：' + defId);
    var defense = int(raw.defense !== undefined ? raw.defense : 0, 'defense');
    if (defense < 0) throw new Error('defense 不能为负：' + defId);
    var moveSpeed = num(raw.move_speed !== undefined ? raw.move_speed : (raw.speed !== undefined ? raw.speed : 0), 'move_speed');
    if (moveSpeed < 0) throw new Error('move_speed 不能为负：' + defId);
    var ai = String(raw.ai || 'chaser').trim().toLowerCase();
    if (AI_TYPES.indexOf(ai) < 0) throw new Error('不支持的 ai 类型：' + ai);
    var aggro = num(raw.aggro_range !== undefined ? raw.aggro_range : 160, 'aggro_range');
    if (aggro <= 0) throw new Error('aggro_range 必须大于 0：' + defId);
    var attackRange = num(raw.attack_range !== undefined ? raw.attack_range : 36, 'attack_range');
    if (attackRange <= 0) throw new Error('attack_range 必须大于 0：' + defId);
    var attackCooldown = num(raw.attack_cooldown !== undefined ? raw.attack_cooldown : 1.0, 'attack_cooldown');
    if (attackCooldown < 0) throw new Error('attack_cooldown 不能为负：' + defId);
    var patrolRadius = num(raw.patrol_radius !== undefined ? raw.patrol_radius : 0, 'patrol_radius');
    if (patrolRadius < 0) throw new Error('patrol_radius 不能为负：' + defId);
    var facing = String(raw.facing || 'right').trim().toLowerCase();
    if (FACINGS.indexOf(facing) < 0) facing = 'right';
    var level = int(raw.level !== undefined ? raw.level : 1, 'level');
    if (level < 1) level = 1;
    var tags = raw.tags === null || raw.tags === undefined ? [] : raw.tags;
    if (!Array.isArray(tags)) throw new TypeError('tags 必须是数组');
    var skills = normalizeSkills(raw.skills, attackCooldown, attackRange);
    var loot = normalizeLoot(raw.loot);
    return {
      id: defId, name: name, level: level,
      max_health: maxHealth, hp: maxHealth,
      attack: attack, damage: attack, defense: defense,
      move_speed: round6(moveSpeed), speed: round6(moveSpeed),
      ai: ai, aggro_range: round6(aggro), attack_range: round6(attackRange),
      attack_cooldown: round6(attackCooldown), patrol_radius: round6(patrolRadius),
      facing: facing, tags: tags.map(function (t) { return String(t); }), skills: skills, loot: loot
    };
  }

  function EnemyCatalog(definitions) {
    this._defs = {};
    var self = this;
    (definitions || []).forEach(function (raw) { self.add(raw); });
  }
  EnemyCatalog.prototype.add = function (raw) {
    var d = normalizeDefinition(raw);
    this._defs[d.id] = d;
    return copy(d);
  };
  EnemyCatalog.prototype.get = function (defId) {
    var key = String(defId || '').trim();
    if (!Object.prototype.hasOwnProperty.call(this._defs, key)) throw new Error('未登记敌人定义：' + key);
    return copy(this._defs[key]);
  };
  EnemyCatalog.prototype.has = function (defId) {
    return Object.prototype.hasOwnProperty.call(this._defs, String(defId || '').trim());
  };
  EnemyCatalog.prototype.list = function () {
    var self = this;
    return Object.keys(this._defs).map(function (k) { return copy(self._defs[k]); });
  };
  EnemyCatalog.prototype.ids = function () { return Object.keys(this._defs); };

  var defaultCatalog = new EnemyCatalog(DEFAULT_DEFINITIONS);

  function createCatalog(definitions) { return new EnemyCatalog(definitions || []); }
  function listEnemyDefinitions() { return defaultCatalog.list(); }
  function getEnemyDefinition(defId) { return defaultCatalog.get(defId); }
  function registerEnemyDefinition(raw) { return defaultCatalog.add(raw); }

  function adapterMethods(adapter) {
    var names = {};
    var obj = adapter;
    while (obj && obj !== Object.prototype) {
      Object.getOwnPropertyNames(obj).forEach(function (n) {
        if (n === 'constructor' || n.charAt(0) === '_') return;
        try { if (typeof obj[n] === 'function') names[n] = true; } catch (e) {}
      });
      obj = Object.getPrototypeOf(obj);
    }
    return Object.keys(names).sort();
  }

  function Enemy(definition, options) {
    var opts = options && typeof options === 'object' ? options : {};
    var d = normalizeDefinition(definition);
    this.definition = d;
    this.def_id = d.id;
    this.id = String(opts.id || d.id);
    this.name = String(opts.name || d.name);
    this.level = int(opts.level !== undefined ? opts.level : d.level, 'level', d.level);
    if (this.level < 1) this.level = 1;
    this.max_health = d.max_health;
    this.health = clampInt(int(opts.health !== undefined ? opts.health : this.max_health, 'health', this.max_health), 0, this.max_health);
    this.alive = this.health > 0;

    var pos = opts.position && typeof opts.position === 'object' ? opts.position : {};
    this.position = { x: round6(num(pos.x === undefined ? 0 : pos.x, 'position.x')), y: round6(num(pos.y === undefined ? 0 : pos.y, 'position.y')) };
    var spawn = opts.spawn_position && typeof opts.spawn_position === 'object' ? opts.spawn_position : this.position;
    this.spawn_position = { x: round6(num(spawn.x === undefined ? 0 : spawn.x, 'spawn_position.x')), y: round6(num(spawn.y === undefined ? 0 : spawn.y, 'spawn_position.y')) };
    var facing = String(opts.facing || d.facing || 'right').trim().toLowerCase();
    this.facing = FACINGS.indexOf(facing) >= 0 ? facing : 'right';

    this.state = this.alive ? 'idle' : 'dead';
    this.target_id = null;
    this._target = null;
    this._skill_cooldowns = {};
    var self = this;
    d.skills.forEach(function (s) { self._skill_cooldowns[s.name] = 0; });
    this._statuses = [];
    this._stun_timer = 0;
    this._hit_flash_timer = 0;
    this._hit_flash_duration = Math.max(0.01, num(opts.hit_flash_duration !== undefined ? opts.hit_flash_duration : 0.12, 'hit_flash_duration', 0.12));
    this.auto_move = opts.auto_move !== undefined ? !!opts.auto_move : true;
    this._patrol_dir = 1;
    this._last_vx = 0;
    this._last_vy = 0;
    this._last_intent = { type: 'wait', reason: 'init' };
    this._tick_count = 0;
    this._events = [];
    this._listeners = [];
    var seedNum = num(opts.seed !== undefined ? opts.seed : 1, 'seed', 1);
    this._rng_state = (Math.trunc(seedNum) >>> 0);

    this._slots = {};
    this._slot_adapters = {};
    DEFAULT_SLOTS.forEach(function (spec) {
      var item = copy(spec);
      item.enabled = !!item.default_enabled;
      item.bound = false;
      self._slots[item.key] = item;
    });
    if (opts.slot_adapters && typeof opts.slot_adapters === 'object') {
      Object.keys(opts.slot_adapters).forEach(function (key) {
        if (self._slots[key] && opts.slot_adapters[key]) self._setSlotAdapter(key, opts.slot_adapters[key], false);
      });
    }
    this._emitEnemy('spawned', { position: copy(this.position), health: this.health });
  }

  Enemy.prototype.emit = function (eventType, payload) {
    var event = { type: eventType, payload: copy(payload === undefined || payload === null ? {} : payload) };
    this._events.push(event);
    this._listeners.slice().forEach(function (cb) {
      try { cb(copy(event)); } catch (e) {}
    });
    return event;
  };
  Enemy.prototype._emitEnemy = function (eventType, payload) {
    var data = { enemy_id: this.id, def_id: this.def_id };
    if (payload) Object.keys(payload).forEach(function (k) { data[k] = payload[k]; });
    return this.emit(eventType, data);
  };
  Enemy.prototype.subscribe = function (callback) {
    if (typeof callback !== 'function') return function () { return undefined; };
    this._listeners.push(callback);
    var self = this;
    return function () {
      var i = self._listeners.indexOf(callback);
      if (i >= 0) self._listeners.splice(i, 1);
      return true;
    };
  };
  Enemy.prototype.drainEvents = function () {
    var queue = copy(this._events);
    this._events = [];
    return queue;
  };

  Enemy.prototype.listSlots = function () {
    return copy(Object.keys(this._slots).map(function (k) { return this._slots[k]; }, this));
  };
  Enemy.prototype.getSlot = function (key) { return this._slots[key] ? copy(this._slots[key]) : null; };
  Enemy.prototype._setSlotAdapter = function (key, adapter, emitEvent) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (adapter === null || adapter === undefined) throw new TypeError('插槽 ' + key + ' 的适配器必须是对象');
    this._slot_adapters[key] = adapter;
    slot.bound = true;
    if (emitEvent !== false) this.emit('slot_bound', { key: key, interface: slot.interface || '', provider: slot.provider || '', methods: adapterMethods(adapter) });
    return this.listSlots();
  };
  Enemy.prototype.bindSlot = function (key, adapter) { return this._setSlotAdapter(key, adapter, true); };
  Enemy.prototype.unbindSlot = function (key) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (!slot.bound) return this.listSlots();
    delete this._slot_adapters[key];
    slot.bound = false;
    this.emit('slot_unbound', { key: key, interface: slot.interface || '' });
    return this.listSlots();
  };
  Enemy.prototype.getSlotBinding = function (key) {
    var slot = this._slots[key];
    if (!slot) return null;
    var adapter = this._slot_adapters[key];
    return {
      key: key, interface: slot.interface || '', provider: slot.provider || '',
      enabled: !!slot.enabled, bound: !!slot.bound,
      methods: slot.bound && adapter ? adapterMethods(adapter) : []
    };
  };
  Enemy.prototype.invokeSlot = function (key, method, args) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    var name = String(method || '').trim();
    if (!name) throw new Error('invokeSlot 缺少 method');
    if (!slot.enabled) throw new Error('插槽未启用：' + key);
    var adapter = this._slot_adapters[key];
    if (!slot.bound || !adapter) throw new Error('插槽未绑定：' + key);
    var fn = adapter[name];
    if (typeof fn !== 'function') throw new Error('插槽 ' + key + ' 的方法不存在：' + name);
    var callArgs = args === undefined || args === null ? [] : args;
    if (!Array.isArray(callArgs)) throw new TypeError('args 必须是数组');
    var result = fn.apply(adapter, callArgs);
    this.emit('slot_invoked', { key: key, interface: slot.interface || '', method: name });
    return { ok: true, key: key, method: name, result: copy(result) };
  };
  Enemy.prototype.enableSlot = function (key, adapter) {
    if (adapter !== undefined && adapter !== null) this._setSlotAdapter(key, adapter, true);
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (slot.enabled) return this.listSlots();
    slot.enabled = true;
    this.emit('slot_changed', { key: key, enabled: true, interface: slot.interface || '', status: slot.status || '' });
    return this.listSlots();
  };
  Enemy.prototype.disableSlot = function (key) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (!slot.enabled) return this.listSlots();
    slot.enabled = false;
    this.emit('slot_changed', { key: key, enabled: false, interface: slot.interface || '', status: slot.status || '' });
    return this.listSlots();
  };

  Enemy.prototype._setState = function (newState, reason) {
    if (this.state === newState) return;
    var old = this.state;
    this.state = newState;
    this._emitEnemy('state_changed', { from: old, to: newState, reason: reason || '' });
  };
  Enemy.prototype._faceToward = function (dx, dy) {
    if (Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9) return;
    if (Math.abs(dx) >= Math.abs(dy)) this.facing = dx > 0 ? 'right' : 'left';
    else this.facing = dy > 0 ? 'down' : 'up';
  };
  Enemy.prototype._moveDelta = function (dx, dy, delta) {
    if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) return 0;
    var old = copy(this.position);
    this.position.x = round6(this.position.x + dx);
    this.position.y = round6(this.position.y + dy);
    var moved = Math.hypot(this.position.x - old.x, this.position.y - old.y);
    if (delta > 0) {
      this._last_vx = (this.position.x - old.x) / delta;
      this._last_vy = (this.position.y - old.y) / delta;
    }
    if (moved > 1e-9) this._emitEnemy('enemy_moved', { from: old, to: copy(this.position), distance: round6(moved) });
    return moved;
  };
  Enemy.prototype._patrolMove = function (delta) {
    var radius = this.definition.patrol_radius, speed = this.definition.move_speed;
    if (radius <= 0 || speed <= 0 || delta <= 0) { this._last_intent = { type: 'wait', reason: 'patrol_static' }; return; }
    var left = this.spawn_position.x - radius, right = this.spawn_position.x + radius;
    var nx = this.position.x + this._patrol_dir * speed * delta;
    if (nx > right) { nx = right; this._patrol_dir = -1; }
    else if (nx < left) { nx = left; this._patrol_dir = 1; }
    var dx = nx - this.position.x;
    this._faceToward(dx, 0);
    var dirX = dx > 1e-9 ? 1 : (dx < -1e-9 ? -1 : this._patrol_dir);
    this._last_intent = { type: 'move', purpose: 'patrol', move_x: dirX, move_y: 0, speed: speed, facing: this.facing };
    if (this.auto_move && Math.abs(dx) > 1e-12) this._moveDelta(dx, 0, delta);
    else { this._last_vx = 0; this._last_vy = 0; }
  };
  Enemy.prototype._updateTarget = function (target) {
    if (target !== null && target !== undefined) {
      if (typeof target !== 'object') throw new TypeError('target 必须是 {id, x, y, alive} 对象');
      var tid = String(target.id || 'target');
      var tx = num(target.x === undefined ? 0 : target.x, 'target.x');
      var ty = num(target.y === undefined ? 0 : target.y, 'target.y');
      var tAlive = target.alive === undefined ? true : !!target.alive;
      if (!tAlive) {
        if (this._target) this._clearTarget('target_dead');
        return;
      }
      var dist = Math.hypot(tx - this.position.x, ty - this.position.y);
      if (!this._target) {
        if (dist <= this.definition.aggro_range + 1e-9) {
          this._target = { id: tid, x: tx, y: ty, alive: true };
          this.target_id = tid;
          this._emitEnemy('target_acquired', { target_id: tid, distance: Math.round(dist * 1000) / 1000 });
        }
      } else {
        if (this._target.id !== tid) {
          if (dist <= this.definition.aggro_range + 1e-9) {
            this._target = { id: tid, x: tx, y: ty, alive: true };
            this.target_id = tid;
            this._emitEnemy('target_acquired', { target_id: tid, distance: Math.round(dist * 1000) / 1000 });
          }
          return;
        }
        this._target.x = tx; this._target.y = ty; this._target.alive = true;
        if (dist > this.definition.aggro_range * 1.5 + 1e-9) this._clearTarget('out_of_aggro');
      }
    }
  };
  Enemy.prototype._clearTarget = function (reason) {
    if (!this._target && !this.target_id) return;
    var oldId = this.target_id;
    this._target = null;
    this.target_id = null;
    this._emitEnemy('target_lost', { target_id: oldId, reason: reason });
  };
  Enemy.prototype._pickReadySkill = function (dist) {
    for (var i = 0; i < this.definition.skills.length; i++) {
      var skill = this.definition.skills[i];
      var cd = this._skill_cooldowns[skill.name] || 0;
      if (cd <= 1e-9 && dist <= Number(skill.range) + 1e-9) return skill;
    }
    return null;
  };
  Enemy.prototype._useSkill = function (skill, target) {
    this._skill_cooldowns[skill.name] = Number(skill.cooldown);
    var attack = this.definition.attack;
    var bonus = skill.damage_bonus;
    var damage = Math.max(0, attack + bonus);
    this._emitEnemy('enemy_attack', {
      skill: skill.name, target_id: target.id, damage: damage, attack: attack,
      damage_bonus: bonus, cooldown: round6(skill.cooldown)
    });
    return damage;
  };

  Enemy.prototype.tick = function (delta, target) {
    delta = num(delta, 'delta');
    if (delta < 0) throw new Error('delta 不能为负');
    if (!this.alive) { this._last_intent = { type: 'dead' }; return this.snapshot(); }
    if (delta === 0) return this.snapshot();
    this._tick_count += 1;
    this._last_vx = 0; this._last_vy = 0;

    this._hit_flash_timer = Math.max(0, this._hit_flash_timer - delta);
    var self = this;
    Object.keys(this._skill_cooldowns).forEach(function (name) {
      self._skill_cooldowns[name] = Math.max(0, self._skill_cooldowns[name] - delta);
    });
    var expired = [];
    this._statuses.forEach(function (st) {
      if (st.duration > 0) {
        st.duration = round6(Math.max(0, st.duration - delta));
        if (st.duration <= 0) expired.push(st);
      }
    });
    expired.forEach(function (st) {
      var idx = self._statuses.indexOf(st);
      if (idx >= 0) self._statuses.splice(idx, 1);
      self._emitEnemy('status_expired', { status_id: st.id });
    });

    if (this._stun_timer > 0) this._stun_timer = round6(Math.max(0, this._stun_timer - delta));
    if (this._stun_timer > 0) {
      if (this.state !== 'stunned') this._setState('stunned', 'stunned');
      this._last_intent = { type: 'stunned', remaining: round6(this._stun_timer) };
      return this.snapshot();
    }
    if (this.state === 'stunned' && this._stun_timer <= 0) this._setState('idle', 'stun_end');

    this._updateTarget(target);
    if (this.definition.ai === 'dummy') {
      this._setState('idle', 'dummy');
      this._last_intent = { type: 'wait', reason: 'dummy' };
      return this.snapshot();
    }

    var tgt = this._target;
    if (tgt && tgt.alive !== false) {
      var dx = tgt.x - this.position.x;
      var dy = tgt.y - this.position.y;
      var dist = Math.hypot(dx, dy);
      var attackRange = this.definition.attack_range;
      if (dist <= attackRange + 1e-9) {
        this._faceToward(dx, dy);
        this._setState('attack', 'in_range');
        var skill = this._pickReadySkill(dist);
        if (skill) {
          this._last_intent = { type: 'attack', skill: skill.name, target_id: tgt.id };
          this._useSkill(skill, tgt);
        } else {
          this._last_intent = { type: 'wait', reason: 'cooldown', target_id: tgt.id };
        }
        return this.snapshot();
      }
      this._setState('chase', 'target_visible');
      var nx = dist > 1e-9 ? dx / dist : 0;
      var ny = dist > 1e-9 ? dy / dist : 0;
      this._faceToward(dx, dy);
      var speed = this.definition.move_speed;
      this._last_intent = {
        type: 'move', purpose: 'chase', move_x: Math.round(nx * 1e6) / 1e6,
        move_y: Math.round(ny * 1e6) / 1e6, speed: speed, facing: this.facing, target_id: tgt.id
      };
      if (this.auto_move && speed > 0) {
        var step = Math.min(speed * delta, dist);
        this._moveDelta(nx * step, ny * step, delta);
      }
      return this.snapshot();
    }

    if (this.definition.patrol_radius > 0 && this.definition.move_speed > 0) {
      this._setState('patrol', 'no_target');
      this._patrolMove(delta);
    } else {
      this._setState('idle', 'no_target');
      this._last_intent = { type: 'wait', reason: 'no_target' };
    }
    return this.snapshot();
  };

  Enemy.prototype.setTarget = function (target) {
    if (target === null || target === undefined) { this._clearTarget('manual'); return this.snapshot(); }
    if (typeof target !== 'object') throw new TypeError('target 必须是 {id, x, y, alive} 对象');
    var tid = String(target.id || 'target');
    if (target.alive !== undefined && !target.alive) { this._clearTarget('target_dead'); return this.snapshot(); }
    this._target = { id: tid, x: num(target.x === undefined ? 0 : target.x, 'target.x'), y: num(target.y === undefined ? 0 : target.y, 'target.y'), alive: true };
    this.target_id = tid;
    var dist = Math.hypot(this._target.x - this.position.x, this._target.y - this.position.y);
    this._emitEnemy('target_acquired', { target_id: tid, distance: Math.round(dist * 1000) / 1000, forced: true });
    return this.snapshot();
  };
  Enemy.prototype.clearTarget = function (reason) { this._clearTarget(reason || 'manual'); return this.snapshot(); };
  Enemy.prototype.setPosition = function (x, y, facing) {
    this.position.x = round6(num(x, 'x'));
    this.position.y = round6(num(y, 'y'));
    if (facing !== undefined && facing !== null) {
      var f = String(facing).trim().toLowerCase();
      if (FACINGS.indexOf(f) >= 0) this.facing = f;
    }
    return this.snapshot();
  };
  Enemy.prototype.applyDamage = function (amount, sourceId) {
    var amountI = int(amount, 'amount');
    if (amountI < 0) throw new Error('amount 不能为负');
    if (!this.alive || amountI === 0) return { dealt: 0, health: this.health, max_health: this.max_health, alive: this.alive };
    var before = this.health;
    this.health = Math.max(0, this.health - amountI);
    var dealt = before - this.health;
    this._hit_flash_timer = this._hit_flash_duration;
    this._emitEnemy('damaged', { amount: dealt, requested: amountI, health: this.health, max_health: this.max_health, source_id: sourceId === undefined ? null : sourceId });
    if (this.health <= 0) this._die(sourceId);
    return { dealt: dealt, health: this.health, max_health: this.max_health, alive: this.alive };
  };
  Enemy.prototype._die = function (sourceId) {
    if (!this.alive && this.state === 'dead') return;
    var old = this.state;
    this.alive = false; this.health = 0; this.state = 'dead';
    this._stun_timer = 0; this._last_intent = { type: 'dead' }; this._last_vx = 0; this._last_vy = 0;
    this._emitEnemy('state_changed', { from: old, to: 'dead', reason: 'died' });
    this._emitEnemy('died', { source_id: sourceId === undefined ? null : sourceId, position: copy(this.position) });
    var drops = this.rollLoot();
    this._emitEnemy('loot_requested', { drops: drops });
  };
  Enemy.prototype.heal = function (amount) {
    var amountI = int(amount, 'amount');
    if (amountI < 0) throw new Error('amount 不能为负');
    if (!this.alive || amountI === 0) return 0;
    var healed = Math.min(amountI, this.max_health - this.health);
    if (healed > 0) {
      this.health += healed;
      this._emitEnemy('healed', { amount: healed, health: this.health, max_health: this.max_health });
    }
    return healed;
  };
  Enemy.prototype.stun = function (duration) {
    var sec = num(duration, 'duration');
    if (sec < 0) throw new Error('duration 不能为负');
    if (!this.alive || sec <= 0) return false;
    this._stun_timer = Math.max(this._stun_timer, sec);
    this._setState('stunned', 'stunned');
    this._last_intent = { type: 'stunned', remaining: round6(this._stun_timer) };
    this._emitEnemy('stunned', { duration: round6(sec), stun_timer: round6(this._stun_timer) });
    return true;
  };
  Enemy.prototype.addStatus = function (statusId, name, duration, stacks) {
    var sid = String(statusId || '').trim();
    if (!sid) throw new Error('状态 id 不能为空');
    var dur = num(duration === undefined ? 0 : duration, 'duration');
    if (dur < 0) throw new Error('duration 不能为负');
    var st = stacks === undefined || stacks === null ? 1 : int(stacks, 'stacks', 1);
    if (st < 1) st = 1;
    var label = String(name || sid);
    var existing = null;
    for (var i = 0; i < this._statuses.length; i++) if (this._statuses[i].id === sid) { existing = this._statuses[i]; break; }
    if (existing) {
      var oldDur = existing.duration;
      existing.duration = (oldDur === 0 || dur === 0) ? 0 : round6(Math.max(oldDur, dur));
      existing.stacks = Math.max(existing.stacks, st);
      existing.name = label;
      this._emitEnemy('status_added', { status_id: sid, duration: existing.duration, stacks: existing.stacks, updated: true });
    } else {
      this._statuses.push({ id: sid, name: label, duration: round6(dur), stacks: st });
      this._emitEnemy('status_added', { status_id: sid, duration: round6(dur), stacks: st, updated: false });
    }
    return this.getStatuses();
  };
  Enemy.prototype.removeStatus = function (statusId) {
    var sid = String(statusId || '').trim();
    var before = this._statuses.length;
    this._statuses = this._statuses.filter(function (s) { return s.id !== sid; });
    if (this._statuses.length !== before) { this._emitEnemy('status_removed', { status_id: sid }); return true; }
    return false;
  };
  Enemy.prototype.getStatuses = function () { return copy(this._statuses); };
  Enemy.prototype.getAbilities = function () {
    var self = this;
    var out = this.definition.skills.map(function (skill) {
      var remain = Math.round(Math.max(0, self._skill_cooldowns[skill.name] || 0) * 1e4) / 1e4;
      return {
        name: skill.name, kind: 'auto', auto: true, description: skill.description || '',
        cooldown: Math.round(skill.cooldown * 1e4) / 1e4, cooldown_remaining: remain,
        ready: remain <= 1e-9, range: Math.round(skill.range * 1e4) / 1e4, damage_bonus: skill.damage_bonus
      };
    });
    out.sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });
    return out;
  };
  Enemy.prototype.getAvailableSkills = function () {
    return this.getAbilities().filter(function (s) { return s.ready; });
  };
  Enemy.prototype.rollLoot = function () {
    var drops = [];
    for (var i = 0; i < this.definition.loot.length; i++) {
      var entry = this.definition.loot[i];
      this._rng_state = nextU32(this._rng_state);
      var roll = this._rng_state % 10000;
      if (roll >= entry.chance_bp) continue;
      var lo = entry.min, hi = entry.max, count = lo;
      if (hi > lo) {
        this._rng_state = nextU32(this._rng_state);
        count = lo + (this._rng_state % (hi - lo + 1));
      }
      drops.push({ item: entry.item, count: count, chance_bp: entry.chance_bp });
    }
    return copy(drops);
  };
  Enemy.prototype.getStatus = function () {
    return { health: this.health, max_health: this.max_health, alive: this.alive, state: this.state, target_id: this.target_id };
  };
  Enemy.prototype.getAiState = function () {
    return {
      monster_id: this.def_id, enemy_id: this.id, state: this.state,
      vx: round6(this._last_vx), vy: round6(this._last_vy),
      facing: this.facing, target_id: this.target_id, intent: copy(this._last_intent)
    };
  };
  Enemy.prototype.getViewState = function () {
    var ratio = this.max_health <= 0 ? 0 : clampInt(jsRound(this.health * 10000 / this.max_health), 0, 10000);
    var animMap = { idle: 'idle', patrol: 'walk', chase: 'run', attack: 'attack', stunned: 'stunned', dead: 'dead' };
    var hitFlash = this._hit_flash_timer > 0;
    return {
      id: this.id, def_id: this.def_id, name: this.name,
      anim: animMap[this.state] || this.state, state: this.state, facing: this.facing,
      x: this.position.x, y: this.position.y, hp: this.health, max_hp: this.max_health,
      hp_ratio_bp: ratio, hit_flash: hitFlash,
      status_icons: this._statuses.map(function (s) { return s.id; }),
      show_hp_bar: !!(this.alive && (this.health < this.max_health || hitFlash)),
      target_id: this.target_id, dead: !this.alive
    };
  };
  Enemy.prototype.snapshot = function () {
    return {
      id: this.id, def_id: this.def_id, name: this.name, level: this.level,
      alive: this.alive, state: this.state, health: this.health, max_health: this.max_health,
      position: copy(this.position), spawn_position: copy(this.spawn_position), facing: this.facing,
      target_id: this.target_id, target: copy(this._target), ai: this.definition.ai,
      attack: this.definition.attack, defense: this.definition.defense,
      move_speed: this.definition.move_speed, aggro_range: this.definition.aggro_range,
      attack_range: this.definition.attack_range, skills: this.getAbilities(),
      statuses: this.getStatuses(), stun_timer: round6(this._stun_timer), hit_flash: this._hit_flash_timer > 0,
      intent: copy(this._last_intent), slots: this.listSlots(), tick: this._tick_count
    };
  };

  function createEnemy(defId, options, catalog) {
    var cat = catalog || defaultCatalog;
    var definition;
    if (cat && typeof cat.get === 'function') definition = cat.get(defId);
    else if (cat && typeof cat === 'object') {
      var key = String(defId || '').trim();
      if (!Object.prototype.hasOwnProperty.call(cat, key)) throw new Error('未登记敌人定义：' + key);
      definition = copy(cat[key]);
    } else throw new TypeError('catalog 必须是 EnemyCatalog 或定义字典');
    return new Enemy(definition, options || {});
  }

  function demoRun() {
    var enemy = createEnemy('slime', { id: 'demo-slime', position: { x: 0, y: 0 }, seed: 7 });
    var target = { id: 'player', x: 100, y: 0, alive: true };
    enemy.tick(1.0, target);
    enemy.tick(0.2, target);
    enemy.applyDamage(999, 'player');
    return {
      module: MODULE_CODE, module_id: MODULE_ID, demo: 'slime vs player target',
      snapshot: enemy.snapshot(), ai: enemy.getAiState(), view: enemy.getViewState(), events: enemy.drainEvents()
    };
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, STATES: STATES, FACINGS: FACINGS, AI_TYPES: AI_TYPES,
    RULES: RULES, DEFAULT_DEFINITIONS: DEFAULT_DEFINITIONS, DEFAULT_SLOTS: DEFAULT_SLOTS,
    EnemyCatalog: EnemyCatalog, Enemy: Enemy, createEnemy: createEnemy, createCatalog: createCatalog,
    listEnemyDefinitions: listEnemyDefinitions, getEnemyDefinition: getEnemyDefinition,
    registerEnemyDefinition: registerEnemyDefinition, normalizeDefinition: normalizeDefinition,
    getDefaultCatalog: function () { return defaultCatalog; }, demoRun: demoRun
  };
});