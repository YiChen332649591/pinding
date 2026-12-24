/* GM007 战斗结算（战斗与受击通用模板）· v2.0 标准包 JS 核心（经典脚本，浏览器 / Node 共用）。
 * 契约来源：模块包/通用模块/GM007.json；接口 IF-007 combat.damage / IF-030 combat.unit / IF-031 combat.view / IF-032 combat.feel（仅预留）。
 * 伤害池暂定 = 物理伤害 + 法术伤害 + 真实伤害（固定伤害）；结算顺序按游戏而定，默认暂定 crit → dodge → defense → bonus，可用 pipeline 改。
 * 与 Python 标准包同口径：万分比整数、确定性 LCG、滚动视图只读 deep copy。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GM007Core = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SCHEMA = 'gameplug.module/2.0';
  var MODULE_ID = 'generic:combat-core';
  var MODULE_CODE = 'GM007';
  var MODULE_NAME = '战斗结算（战斗与受击通用模板）';
  var VERSION = '1.0.0';
  var GM007_VERSION = '0.1.0';
  var PROVIDES = ['combat.damage', 'combat.unit', 'combat.view'];
  var PRIMARY_PROVIDES = 'combat.damage';

  var TEAMS = ['player', 'enemy', 'neutral'];
  var BP_DENOMINATOR = 10000;
  var DEFAULT_CRIT_DAMAGE = 15000;
  var DEFAULT_HIT_FLASH_DURATION = 0.15;
  var DEFAULT_MAX_FLOAT_TEXTS = 12;
  var DEFAULT_MAX_FLOAT_AGE = 1.6;
  var PIPELINE_STAGES = ['crit', 'dodge', 'defense', 'bonus'];
  var DEFAULT_DAMAGE_PIPELINE = ['crit', 'dodge', 'defense', 'bonus'];

  var RULES = [
    '伤害暂定池 = 物理伤害 + 法术伤害 + 真实伤害（固定伤害）；base_damage / amount 作为物理伤害兼容入口，物理 + 法术部分吃暴击、防御、增伤/易伤，真实伤害保持固定。',
    '结算顺序按游戏而定：CombatSystem({"pipeline": [...]}) 或单次 options.pipeline 可排列 crit / dodge / defense / bonus；默认暂定 crit → dodge → defense → bonus，可改成 dodge → crit 或其它游戏规则。',
    '概率与倍率统一用万分比整数：crit_rate / dodge 封顶 0..10000，crit_damage 默认 15000（1.5 倍）；与 GM003 unit.stats 同口径。',
    '随机源可注入：CombatSystem({"rng": fn, "seed": n})，测试可固定 results；dodge_override / crit_override 可不掷骰直接验证分支，crit_guarantees_hit=true 可让暴击跳过闪避。',
    '伤害结果 DamageResult 必须保留 source_id / target_id / amount / is_crit 四个基础字段，并记录 physical_damage / magic_damage / true_damage / pipeline、护盾吸收、HP 变化、溢出伤害、死亡等结算字段。',
    '死亡只在 HP 从正数降到 0 时触发一次：alive=false 后 apply_damage 返回 target_dead，heal 也返回 target_dead；reset_unit / reset 可恢复。',
    '无敌 invulnerable 由 set_invulnerable(enabled, duration) 控制；duration>0 时由 tick(delta) 倒计时自动解除，duration<=0 时保持到手动关闭。',
    '受击闪白 hit_flash 与飘字 floating_texts 是表现提示数据，但计时与事件由逻辑层给出；渲染层只读 get_view_state() / combat.view。',
    '属性、状态、武器、技能、音效 5 个插槽默认关闭；feel（combat.feel）只预留打击感 6 层表现接口，默认关闭且不实现表现；需要时 bind_slot + enable_slot 接上，不打开不强制连线。',
    '同名单位 id 不可重复注册；单位属性与视图快照一律深拷贝返回，外部修改不会污染运行时状态。'
  ];

  var DEFAULT_SLOTS = [
    { key: 'stats', name: '角色属性', interface: 'unit.stats', required: false, default_enabled: false, provider: 'GM003', status: 'ready', note: '角色属性统一取攻击 / 防御 / 暴击 / 闪避；核心自带最小属性字段，可脱离插槽运行' },
    { key: 'status', name: '状态效果', interface: 'combat.status', required: false, default_enabled: false, provider: 'G001/M021', status: 'ready', note: '中毒 / 眩晕 / 易伤等状态效果；核心只预留增伤与易伤参数入口' },
    { key: 'weapon', name: '弹道武器', interface: 'combat.weapon', required: false, default_enabled: false, provider: 'G001/M022', status: 'ready', note: '武器弹道与单发基础伤害；命中后把 damage 参数传给 apply_damage' },
    { key: 'skill', name: '技能系统', interface: 'skill.unit', required: false, default_enabled: false, provider: 'GM006', status: 'ready', note: '技能释放事件 skill_released 可交给 apply_skill_release 转伤害 / 治疗' },
    { key: 'audio', name: '音效反馈', interface: 'audio.cue', required: false, default_enabled: false, provider: 'G001/M006', status: 'ready', note: '命中 / 暴击 / 闪避 / 护盾 / 治疗 / 死亡音效 cue' },
    { key: 'feel', name: '打击感表现', interface: 'combat.feel', required: false, default_enabled: false, provider: '表现层（预留）', status: 'reserved', note: '预留接口（参考笔记_Godot打击感6层）：命中时停 / 镜头震动 / 受击闪白 / 击退 / 粒子 / 伤害数字 / 分层音效；只定义 cue 契约，做不做由接入方决定' }
  ];

  var EVENT_TYPES = ['combat_created', 'unit_added', 'unit_removed', 'unit_state_changed', 'damage_applied', 'damage_dodged', 'damage_blocked', 'shield_added', 'healed', 'unit_died', 'invulnerability_ended', 'unit_reset', 'combat_reset', 'slot_bound', 'slot_unbound', 'slot_invoked', 'slot_changed'];

  function has(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }
  function copy(v) {
    if (v === undefined) return undefined;
    return JSON.parse(JSON.stringify(v));
  }
  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }
  function num(value, name, def) {
    var hasDef = arguments.length >= 3;
    if (value === undefined || value === null) {
      if (hasDef) return Number(def);
      throw new Error(name + ' 必须是数字');
    }
    if (typeof value === 'boolean' || typeof value !== 'number') throw new TypeError(name + ' 必须是数字');
    if (!isFinite(value)) throw new Error(name + ' 必须是有限数字');
    return Number(value);
  }
  function intVal(value, name, def) {
    var hasDef = arguments.length >= 3;
    if (value === undefined || value === null) {
      if (hasDef) return Number(def);
      throw new Error(name + ' 必须是整数');
    }
    if (typeof value === 'boolean') throw new TypeError(name + ' 必须是整数');
    if (typeof value === 'number' && isFinite(value) && Math.floor(value) === value) return value;
    throw new TypeError(name + ' 必须是整数');
  }
  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }
  function clampBp(v) {
    return clamp(intVal(v, 'bp'), 0, BP_DENOMINATOR);
  }
  function round6(v) {
    return Math.round(Number(v) * 1e6) / 1e6;
  }
  function roundHalfUp(v) {
    if (v <= 0) return 0;
    return Math.floor(v + 0.5);
  }
  function bpApply(value, bp) {
    return roundHalfUp(value * Number(bp) / BP_DENOMINATOR);
  }
  function hpRatioBp(hp, maxHp) {
    if (maxHp <= 0) return 0;
    return clamp(roundHalfUp(Number(hp) * BP_DENOMINATOR / Number(maxHp)), 0, BP_DENOMINATOR);
  }
  function pick(obj, keys, def) {
    for (var i = 0; i < keys.length; i++) {
      if (has(obj, keys[i]) && obj[keys[i]] !== undefined && obj[keys[i]] !== null) return obj[keys[i]];
    }
    return def;
  }
  function normalizePipeline(pipeline) {
    if (pipeline === undefined || pipeline === null) return DEFAULT_DAMAGE_PIPELINE.slice();
    if (!Array.isArray(pipeline)) throw new TypeError('pipeline 必须是数组');
    var out = pipeline.map(function (s) { return String(s); });
    if (out.length !== PIPELINE_STAGES.length) throw new Error('pipeline 必须是 ' + PIPELINE_STAGES.join('/') + ' 的排列');
    var sorted = out.slice().sort();
    var expected = PIPELINE_STAGES.slice().sort();
    for (var i = 0; i < sorted.length; i++) if (sorted[i] !== expected[i]) throw new Error('pipeline 必须是 ' + PIPELINE_STAGES.join('/') + ' 的排列');
    return out;
  }

  function RandomSource(seed) {
    this.seed = intVal(seed === undefined ? 1 : seed, 'seed') & 0xFFFFFFFF;
    this.state = this.seed !== 0 ? this.seed : 0x9E3779B9;
  }
  RandomSource.prototype.next = function () {
    this.state = (Math.imul(1664525, this.state) + 1013904223) >>> 0;
    return this.state / 4294967296;
  };
  RandomSource.prototype.call = function () {
    return this.next();
  };

  function extractStats(stats) {
    if (stats === undefined || stats === null) return {};
    var data = stats;
    if (!isPlainObject(data)) {
      var names = ['get_state', 'getState', 'get_stats', 'getStats', 'snapshot'];
      for (var i = 0; i < names.length; i++) {
        if (typeof data[names[i]] === 'function') {
          data = data[names[i]]();
          break;
        }
      }
      if (!isPlainObject(data)) {
        data = {};
        var flat = ['attack', 'defense', 'crit_rate', 'crit_damage', 'dodge'];
        for (var k = 0; k < flat.length; k++) {
          if (stats && stats[flat[k]] !== undefined) data[flat[k]] = stats[flat[k]];
        }
      }
    }
    if (!isPlainObject(data)) return {};
    if (isPlainObject(data['final'])) data = data['final'];
    var out = {};
    if (has(data, 'attack')) out.attack = Math.max(0, num(data.attack, 'attack'));
    if (has(data, 'defense')) out.defense = Math.max(0, num(data.defense, 'defense'));
    if (has(data, 'crit_rate')) out.crit_rate = clampBp(data.crit_rate);
    else if (has(data, 'crit_rate_bp')) out.crit_rate = clampBp(data.crit_rate_bp);
    if (has(data, 'crit_damage')) out.crit_damage = Math.max(0, intVal(data.crit_damage, 'crit_damage'));
    else if (has(data, 'crit_damage_bp')) out.crit_damage = Math.max(0, intVal(data.crit_damage_bp, 'crit_damage_bp'));
    if (has(data, 'dodge')) out.dodge = clampBp(data.dodge);
    else if (has(data, 'dodge_bp')) out.dodge = clampBp(data.dodge_bp);
    return out;
  }

  function normalizeUnit(unitId, options, defaults) {
    var uid = String(unitId === undefined || unitId === null ? '' : unitId).trim();
    if (!uid) throw new Error('unit_id 不能为空');
    if (options !== undefined && options !== null && !isPlainObject(options)) throw new TypeError('单位配置必须是字典');
    var opts = isPlainObject(options) ? copy(options) : {};
    var d = defaults || {};
    var maxHp = num(pick(opts, ['max_hp', 'health_max'], pick(d, ['max_hp', 'health_max'], 100)), 'max_hp');
    if (maxHp <= 0) throw new Error('max_hp 必须大于 0');
    var hp = num(pick(opts, ['hp', 'health'], maxHp), 'hp');
    if (hp < 0 || hp > maxHp) throw new Error('hp 必须在 0..max_hp 之间');
    var aliveOpt = has(opts, 'alive') ? Boolean(opts.alive) : hp > 0;
    var alive = aliveOpt && hp > 0;
    if (!alive) hp = 0;
    var shield = Math.max(0, num(pick(opts, ['shield'], 0), 'shield'));
    var team = has(opts, 'team') && opts.team !== undefined && opts.team !== null ? String(opts.team) : 'neutral';
    if (TEAMS.indexOf(team) < 0) throw new Error('team 必须是 ' + TEAMS.join('/'));

    var baseStats = {
      attack: Math.max(0, num(pick(opts, ['attack'], pick(d, ['attack'], 0)), 'attack')),
      defense: Math.max(0, num(pick(opts, ['defense'], pick(d, ['defense'], 0)), 'defense')),
      crit_rate: clampBp(pick(opts, ['crit_rate', 'crit_rate_bp'], pick(d, ['crit_rate', 'crit_rate_bp'], 0))),
      crit_damage: Math.max(0, intVal(pick(opts, ['crit_damage', 'crit_damage_bp'], pick(d, ['crit_damage', 'crit_damage_bp'], DEFAULT_CRIT_DAMAGE)), 'crit_damage')),
      dodge: clampBp(pick(opts, ['dodge', 'dodge_bp'], pick(d, ['dodge', 'dodge_bp'], 0)))
    };
    if (has(opts, 'stats') && opts.stats !== null && opts.stats !== undefined) {
      var parsed = extractStats(opts.stats);
      for (var sk in parsed) if (has(parsed, sk)) baseStats[sk] = parsed[sk];
    }

    var invuln = Boolean(opts.invulnerable);
    var invulnTimer = Math.max(0, num(pick(opts, ['invulnerable_timer'], 0), 'invulnerable_timer'));
    var flashDur = Math.max(0, num(pick(opts, ['hit_flash_duration'], pick(d, ['hit_flash_duration'], DEFAULT_HIT_FLASH_DURATION)), 'hit_flash_duration'));
    var tags = has(opts, 'tags') && opts.tags !== undefined ? opts.tags : [];
    if (!Array.isArray(tags)) throw new TypeError('tags 必须是数组');
    var meta = has(opts, 'meta') && opts.meta !== undefined ? opts.meta : {};
    if (!isPlainObject(meta)) throw new TypeError('meta 必须是字典');

    return {
      id: uid, name: has(opts, 'name') && opts.name !== undefined && opts.name !== null ? String(opts.name) : uid, team: team,
      hp: hp, max_hp: maxHp, shield: shield, alive: alive,
      invulnerable: invuln, invulnerable_timer: invulnTimer,
      hit_flash: 0, hit_flash_duration: flashDur,
      attack: baseStats.attack, defense: baseStats.defense, crit_rate: baseStats.crit_rate,
      crit_damage: baseStats.crit_damage, dodge: baseStats.dodge,
      last_damage_taken: 0, last_damage_dealt: 0, last_heal: 0,
      damage_taken_total: 0, damage_dealt_total: 0, healing_total: 0, kills: 0, deaths: 0,
      tags: tags.map(function (t) { return String(t); }),
      meta: copy(meta)
    };
  }

  function emptyDamageResult(sourceId, targetId, reason) {
    return {
      ok: true,
      source_id: sourceId === undefined || sourceId === null ? '' : String(sourceId),
      target_id: targetId === undefined || targetId === null ? '' : String(targetId),
      amount: 0, base_damage: 0,
      physical_damage: 0, magic_damage: 0, true_damage: 0,
      pipeline: DEFAULT_DAMAGE_PIPELINE.slice(), pre_crit_damage: 0,
      is_crit: false, is_dodged: false, blocked: false,
      reason: reason || 'ok', crit_multiplier: BP_DENOMINATOR, defense_reduction: 0,
      damage_bonus_bp: 0, damage_taken_bp: 0,
      shield_absorbed: 0, shield_before: 0, shield_after: 0,
      hp_damage: 0, hp_before: 0, hp_after: 0, overkill: 0, killed: false,
      damage_type: 'generic', tags: [], seq: 0
    };
  }

  function CombatSystem(options) {
    if (options !== undefined && options !== null && !isPlainObject(options)) throw new TypeError('options 必须是字典');
    var opts = isPlainObject(options) ? copy(options) : {};
    this.system_id = String(pick(opts, ['system_id', 'id'], 'combat'));
    this.seed = intVal(pick(opts, ['seed'], 1), 'seed');
    var rng = opts.rng;
    if (rng !== undefined && rng !== null && typeof rng !== 'function') throw new TypeError('rng 必须是可调用对象');
    this.rng = typeof rng === 'function' ? rng : new RandomSource(this.seed);
    this.hit_flash_duration = Math.max(0, num(pick(opts, ['hit_flash_duration'], DEFAULT_HIT_FLASH_DURATION), 'hit_flash_duration'));
    this.max_float_texts = Math.max(1, intVal(pick(opts, ['max_float_texts'], DEFAULT_MAX_FLOAT_TEXTS), 'max_float_texts'));
    this.pipeline = normalizePipeline(opts.pipeline);
    this.crit_guarantees_hit = Boolean(opts.crit_guarantees_hit);

    this._units = {};
    this._order = [];
    this._initialSpecs = {};
    this._initialOrder = [];
    this._events = [];
    this._listeners = [];
    this._lastEvent = null;
    this._lastResult = null;
    this._floating = [];
    this._actionSeq = 0;
    this._floatSeq = 0;
    this._tick = 0;
    this._totals = { damage_dealt: 0, damage_taken: 0, shield_absorbed: 0, healed: 0, kills: 0, deaths: 0, dodges: 0, blocks: 0 };
    this._slots = {};
    for (var i = 0; i < DEFAULT_SLOTS.length; i++) {
      var item = copy(DEFAULT_SLOTS[i]);
      item.enabled = Boolean(item.default_enabled);
      item.bound = false;
      this._slots[item.key] = item;
    }
    this._slotAdapters = {};
    if (isPlainObject(opts.slot_adapters)) {
      for (var key in opts.slot_adapters) {
        if (has(opts.slot_adapters, key) && this._slots[key] && opts.slot_adapters[key] !== null && opts.slot_adapters[key] !== undefined) {
          this._setSlotAdapter(key, opts.slot_adapters[key], false);
        }
      }
    }
    this._emitEvent('combat_created', { units: [] });
  }

  // ---- 事件与订阅 -------------------------------------------------------
  CombatSystem.prototype.emit = function (eventType, payload) {
    var data = { system_id: this.system_id };
    if (isPlainObject(payload)) {
      var c = copy(payload);
      for (var k in c) if (has(c, k)) data[k] = c[k];
    }
    var event = { type: eventType, payload: data };
    this._events.push(event);
    this._lastEvent = event;
    var listeners = this._listeners.slice();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](copy(event)); } catch (e) { /* 监听器异常不影响主流程 */ }
    }
    return copy(event);
  };
  CombatSystem.prototype._emitEvent = function (eventType, payload) { return this.emit(eventType, payload); };
  CombatSystem.prototype.subscribe = function (callback) {
    if (typeof callback !== 'function') return function () { return false; };
    var self = this;
    this._listeners.push(callback);
    return function unsubscribe() {
      var idx = self._listeners.indexOf(callback);
      if (idx >= 0) { self._listeners.splice(idx, 1); return true; }
      return false;
    };
  };
  CombatSystem.prototype.drainEvents = function () {
    var queue = this._events.slice();
    this._events = [];
    return copy(queue);
  };
  CombatSystem.prototype.drain_events = function () { return this.drainEvents(); };

  // ---- 插槽（与 GM004 / GM005 / GM006 同一口径） -------------------------
  CombatSystem.prototype.listSlots = function () {
    var out = [];
    for (var i = 0; i < DEFAULT_SLOTS.length; i++) out.push(copy(this._slots[DEFAULT_SLOTS[i].key]));
    return out;
  };
  CombatSystem.prototype.list_slots = function () { return this.listSlots(); };
  CombatSystem.prototype.getSlot = function (key) {
    return this._slots[key] ? copy(this._slots[key]) : null;
  };
  CombatSystem.prototype.get_slot = function (key) { return this.getSlot(key); };
  CombatSystem.prototype._adapterMethods = function (adapter) {
    var names = [];
    if (!adapter) return names;
    var seen = {};
    var cur = adapter;
    while (cur && cur !== Object.prototype) {
      var props = Object.getOwnPropertyNames(cur);
      for (var i = 0; i < props.length; i++) {
        var name = props[i];
        if (name.charAt(0) === '_' || seen[name]) continue;
        try {
          if (typeof adapter[name] === 'function') { seen[name] = true; names.push(name); }
        } catch (e) { /* 忽略读属性失败 */ }
      }
      cur = Object.getPrototypeOf(cur);
    }
    names.sort();
    return names;
  };
  CombatSystem.prototype._adapterMethod = function (adapter, name) {
    try {
      if (adapter && typeof adapter[name] === 'function') return adapter[name];
    } catch (e) { /* 忽略 */ }
    return null;
  };
  CombatSystem.prototype._setSlotAdapter = function (key, adapter, emitEvent) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (adapter === null || adapter === undefined) throw new TypeError('插槽 ' + key + ' 的适配器必须是对象');
    this._slotAdapters[key] = adapter;
    slot.bound = true;
    slot.methods = this._adapterMethods(adapter);
    if (emitEvent !== false) {
      this._emitEvent('slot_bound', { key: key, interface: slot.interface || '', provider: slot.provider || '', methods: slot.methods });
    }
    return this.listSlots();
  };
  CombatSystem.prototype.bindSlot = function (key, adapter) { return this._setSlotAdapter(key, adapter, true); };
  CombatSystem.prototype.bind_slot = function (key, adapter) { return this.bindSlot(key, adapter); };
  CombatSystem.prototype.unbindSlot = function (key) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (!slot.bound) return this.listSlots();
    delete this._slotAdapters[key];
    slot.bound = false;
    slot.methods = [];
    this._emitEvent('slot_unbound', { key: key, interface: slot.interface || '' });
    return this.listSlots();
  };
  CombatSystem.prototype.unbind_slot = function (key) { return this.unbindSlot(key); };
  CombatSystem.prototype.getSlotBinding = function (key) {
    var slot = this._slots[key];
    if (!slot) return null;
    var adapter = this._slotAdapters[key];
    return {
      key: key, interface: slot.interface || '', provider: slot.provider || '',
      enabled: Boolean(slot.enabled), bound: Boolean(slot.bound),
      methods: slot.bound && adapter ? this._adapterMethods(adapter) : []
    };
  };
  CombatSystem.prototype.get_slot_binding = function (key) { return this.getSlotBinding(key); };
  CombatSystem.prototype.invokeSlot = function (key, method, args) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    var name = String(method || '').trim();
    if (!name) throw new Error('invoke_slot 缺少 method');
    if (!slot.enabled) throw new Error('插槽未启用：' + key);
    var adapter = this._slotAdapters[key];
    if (!slot.bound || !adapter) throw new Error('插槽未绑定：' + key);
    var fn = this._adapterMethod(adapter, name);
    if (!fn) throw new Error('插槽 ' + key + ' 的方法不存在：' + name);
    var callArgs = args === undefined || args === null ? [] : args;
    if (!Array.isArray(callArgs)) throw new TypeError('args 必须是数组');
    var result = fn.apply(adapter, callArgs);
    this._emitEvent('slot_invoked', { key: key, interface: slot.interface || '', method: name });
    return { ok: true, key: key, method: name, result: copy(result) };
  };
  CombatSystem.prototype.invoke_slot = function (key, method, args) { return this.invokeSlot(key, method, args); };
  CombatSystem.prototype.enableSlot = function (key, adapter) {
    if (adapter !== undefined && adapter !== null) this._setSlotAdapter(key, adapter, true);
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (slot.enabled) return this.listSlots();
    slot.enabled = true;
    this._emitEvent('slot_changed', { key: key, enabled: true, interface: slot.interface || '', status: slot.status || '' });
    return this.listSlots();
  };
  CombatSystem.prototype.enable_slot = function (key, adapter) { return this.enableSlot(key, adapter); };
  CombatSystem.prototype.disableSlot = function (key) {
    var slot = this._slots[key];
    if (!slot) throw new Error('未知插槽：' + key);
    if (!slot.enabled) return this.listSlots();
    slot.enabled = false;
    this._emitEvent('slot_changed', { key: key, enabled: false, interface: slot.interface || '', status: slot.status || '' });
    return this.listSlots();
  };
  CombatSystem.prototype.disable_slot = function (key) { return this.disableSlot(key); };

  // ---- 单位管理 ---------------------------------------------------------
  CombatSystem.prototype._unitState = function (u) {
    return {
      id: u.id, name: u.name, team: u.team,
      hp: u.hp, max_hp: u.max_hp, hp_ratio_bp: hpRatioBp(u.hp, u.max_hp),
      shield: u.shield, alive: u.alive,
      invulnerable: u.invulnerable, invulnerable_timer: round6(u.invulnerable_timer),
      hit_flash: round6(u.hit_flash), hit_flash_duration: u.hit_flash_duration,
      attack: u.attack, defense: u.defense, crit_rate: u.crit_rate, crit_damage: u.crit_damage, dodge: u.dodge,
      last_damage_taken: u.last_damage_taken, last_damage_dealt: u.last_damage_dealt, last_heal: u.last_heal,
      damage_taken_total: u.damage_taken_total, damage_dealt_total: u.damage_dealt_total,
      healing_total: u.healing_total, kills: u.kills, deaths: u.deaths,
      tags: u.tags.slice(), meta: copy(u.meta)
    };
  };
  CombatSystem.prototype.addUnit = function (unitId, options) {
    var uid = String(unitId === undefined || unitId === null ? '' : unitId).trim();
    if (!uid) throw new Error('unit_id 不能为空');
    if (this._units[uid]) throw new Error('单位已存在：' + uid);
    var spec = normalizeUnit(uid, options, { hit_flash_duration: this.hit_flash_duration });
    this._units[uid] = spec;
    this._initialSpecs[uid] = copy(spec);
    this._initialOrder.push(uid);
    this._order.push(uid);
    this._emitEvent('unit_added', { unit: this._unitState(spec) });
    return this._unitState(spec);
  };
  CombatSystem.prototype.add_unit = function (unitId, options) { return this.addUnit(unitId, options); };
  CombatSystem.prototype.removeUnit = function (unitId) {
    var uid = String(unitId === undefined || unitId === null ? '' : unitId);
    if (!this._units[uid]) return false;
    delete this._units[uid];
    var idx = this._order.indexOf(uid);
    if (idx >= 0) this._order.splice(idx, 1);
    delete this._initialSpecs[uid];
    var i2 = this._initialOrder.indexOf(uid);
    if (i2 >= 0) this._initialOrder.splice(i2, 1);
    this._emitEvent('unit_removed', { unit_id: uid });
    return true;
  };
  CombatSystem.prototype.remove_unit = function (unitId) { return this.removeUnit(unitId); };
  CombatSystem.prototype.hasUnit = function (unitId) {
    return !!this._units[String(unitId === undefined || unitId === null ? '' : unitId)];
  };
  CombatSystem.prototype.has_unit = function (unitId) { return this.hasUnit(unitId); };
  CombatSystem.prototype.getUnitState = function (unitId) {
    var u = this._units[String(unitId === undefined || unitId === null ? '' : unitId)];
    return u ? this._unitState(u) : null;
  };
  CombatSystem.prototype.get_unit_state = function (unitId) { return this.getUnitState(unitId); };
  CombatSystem.prototype.listUnits = function () {
    var out = [];
    for (var i = 0; i < this._order.length; i++) out.push(this._unitState(this._units[this._order[i]]));
    return out;
  };
  CombatSystem.prototype.list_units = function () { return this.listUnits(); };
  CombatSystem.prototype.setStats = function (unitId, stats) {
    var u = this._units[String(unitId === undefined || unitId === null ? '' : unitId)];
    if (!u) throw new Error('未知单位：' + unitId);
    var parsed = extractStats(stats);
    var keys = ['attack', 'defense', 'crit_rate', 'crit_damage', 'dodge'];
    for (var i = 0; i < keys.length; i++) if (has(parsed, keys[i])) u[keys[i]] = parsed[keys[i]];
    this._emitEvent('unit_state_changed', { unit_id: u.id, reason: 'set_stats' });
    return this._unitState(u);
  };
  CombatSystem.prototype.set_stats = function (unitId, stats) { return this.setStats(unitId, stats); };
  CombatSystem.prototype.setInvulnerable = function (unitId, enabled, duration) {
    var u = this._units[String(unitId === undefined || unitId === null ? '' : unitId)];
    if (!u) return { ok: false, reason: 'unknown_unit', unit_id: String(unitId === undefined || unitId === null ? '' : unitId) };
    var flag = Boolean(enabled);
    var secs = Math.max(0, num(pick({ duration: duration }, ['duration'], 0), 'duration', 0));
    u.invulnerable = flag;
    u.invulnerable_timer = flag && secs > 0 ? secs : 0;
    this._emitEvent('unit_state_changed', { unit_id: u.id, reason: 'set_invulnerable' });
    return { ok: true, unit_id: u.id, invulnerable: u.invulnerable, invulnerable_timer: round6(u.invulnerable_timer) };
  };
  CombatSystem.prototype.set_invulnerable = function (unitId, enabled, duration) { return this.setInvulnerable(unitId, enabled, duration); };
  CombatSystem.prototype.tick = function (delta) {
    var dt = num(delta, 'delta');
    if (dt < 0) throw new Error('delta 不能为负数');
    this._tick = round6(this._tick + dt);
    for (var i = 0; i < this._order.length; i++) {
      var u = this._units[this._order[i]];
      if (u.hit_flash > 0) u.hit_flash = Math.max(0, u.hit_flash - dt);
      if (u.invulnerable && u.invulnerable_timer > 0) {
        u.invulnerable_timer = Math.max(0, u.invulnerable_timer - dt);
        if (u.invulnerable_timer <= 1e-9) {
          u.invulnerable_timer = 0;
          u.invulnerable = false;
          this._emitEvent('invulnerability_ended', { unit_id: u.id });
        }
      }
    }
    return this.getViewState();
  };
  CombatSystem.prototype.update = function (delta) { return this.tick(delta); };

  // ---- 结算核心 ---------------------------------------------------------
  CombatSystem.prototype._nextActionSeq = function () {
    this._actionSeq += 1;
    return this._actionSeq;
  };
  CombatSystem.prototype._pushFloating = function (targetId, kind, text, amount, isCrit, killed) {
    this._floatSeq += 1;
    this._floating.push({
      seq: this._floatSeq, target_id: String(targetId), kind: kind, text: String(text),
      amount: amount || 0, is_crit: Boolean(isCrit), killed: Boolean(killed), age: 0
    });
    if (this._floating.length > this.max_float_texts) {
      this._floating = this._floating.slice(-this.max_float_texts);
    }
    return this._floating[this._floating.length - 1];
  };
  CombatSystem.prototype._resolveDamage = function (sourceId, targetId, options) {
    if (options !== undefined && options !== null && !isPlainObject(options)) throw new TypeError('options 必须是字典');
    var opts = isPlainObject(options) ? copy(options) : {};
    if (isPlainObject(options) && typeof options.rng === 'function') opts.rng = options.rng;
    var sid = sourceId === undefined || sourceId === null ? '' : String(sourceId);
    var tid = targetId === undefined || targetId === null ? '' : String(targetId);
    var result = emptyDamageResult(sid, tid);
    result.damage_type = has(opts, 'damage_type') && opts.damage_type !== undefined && opts.damage_type !== null ? String(opts.damage_type) : 'generic';
    var tags = has(opts, 'tags') && opts.tags !== undefined ? opts.tags : [];
    if (!Array.isArray(tags)) throw new TypeError('tags 必须是数组');
    result.tags = tags.map(function (t) { return String(t); });

    var target = this._units[tid];
    if (!target) { result.ok = false; result.reason = 'unknown_target'; return result; }
    var source = sid ? this._units[sid] : null;
    if (sid && !source) { result.ok = false; result.reason = 'unknown_source'; return result; }
    if (!target.alive) {
      result.ok = false; result.reason = 'target_dead';
      result.hp_before = target.hp; result.hp_after = target.hp;
      result.shield_before = target.shield; result.shield_after = target.shield;
      return result;
    }
    result.hp_before = target.hp; result.hp_after = target.hp;
    result.shield_before = target.shield; result.shield_after = target.shield;

    var bonusBp = intVal(pick(opts, ['damage_bonus_bp'], 0), 'damage_bonus_bp');
    var takenBp = intVal(pick(opts, ['damage_taken_bp'], 0), 'damage_taken_bp');
    result.damage_bonus_bp = bonusBp;
    result.damage_taken_bp = takenBp;

    if (target.invulnerable) {
      result.blocked = true; result.reason = 'invulnerable';
      result.seq = this._nextActionSeq();
      return result;
    }

    var hasTypedPool = has(opts, 'physical_damage') || has(opts, 'magic_damage') || has(opts, 'true_damage') || has(opts, 'fixed_damage');
    var physicalDamage;
    if (has(opts, 'physical_damage')) physicalDamage = num(opts.physical_damage, 'physical_damage');
    else if (has(opts, 'base_damage')) physicalDamage = num(opts.base_damage, 'base_damage');
    else if (has(opts, 'amount')) physicalDamage = num(opts.amount, 'base_damage');
    else if (hasTypedPool) physicalDamage = 0;
    else physicalDamage = source ? Number(source.attack) : 0;
    var magicDamage = num(pick(opts, ['magic_damage'], 0), 'magic_damage');
    var trueRaw = pick(opts, ['true_damage', 'fixed_damage'], 0);
    var trueDamage = num(trueRaw, 'true_damage');
    if (physicalDamage < 0) throw new Error('physical_damage 不能为负数');
    if (magicDamage < 0) throw new Error('magic_damage 不能为负数');
    if (trueDamage < 0) throw new Error('true_damage 不能为负数');
    var baseDamage = physicalDamage + magicDamage + trueDamage;
    result.physical_damage = physicalDamage;
    result.magic_damage = magicDamage;
    result.true_damage = trueDamage;
    result.base_damage = baseDamage;
    result.pre_crit_damage = baseDamage;
    var pipeline = normalizePipeline(has(opts, 'pipeline') ? opts.pipeline : this.pipeline);
    result.pipeline = pipeline.slice();
    if (baseDamage <= 0) {
      result.amount = 0;
      result.seq = this._nextActionSeq();
      return result;
    }

    var rngOpt = opts.rng;
    var rngSrc = typeof rngOpt === 'function' ? rngOpt : (rngOpt || this.rng);
    var rollOnce = function () {
      if (typeof rngSrc === 'function') return Number(rngSrc());
      if (rngSrc && typeof rngSrc.next === 'function') return Number(rngSrc.next());
      throw new TypeError('rng 必须是可调用对象');
    };
    var canDodge = (has(opts, 'can_dodge') ? Boolean(opts.can_dodge) : true) && !(has(opts, 'guaranteed_hit') && Boolean(opts.guaranteed_hit));
    var dodgeOverride = opts.dodge_override;
    var canCrit = has(opts, 'can_crit') ? Boolean(opts.can_crit) : true;
    var critOverride = opts.crit_override;
    var critGuaranteesHit = has(opts, 'crit_guarantees_hit') ? Boolean(opts.crit_guarantees_hit) : Boolean(this.crit_guarantees_hit);
    var modifiable = Number(physicalDamage + magicDamage);
    var fixed = Number(trueDamage);
    var isCrit = false;
    var critMult = BP_DENOMINATOR;
    var dodged = false;
    for (var si = 0; si < pipeline.length; si++) {
      var stage = pipeline[si];
      if (stage === 'crit') {
        if (critOverride === true) isCrit = true;
        else if (critOverride === false) isCrit = false;
        else if (canCrit && source && source.crit_rate > 0) {
          isCrit = rollOnce() < (Number(source.crit_rate) / BP_DENOMINATOR);
        }
        if (isCrit) {
          critMult = source ? Number(source.crit_damage) : BP_DENOMINATOR;
          if (critMult <= 0) critMult = BP_DENOMINATOR;
          if (modifiable > 0) modifiable = bpApply(modifiable, critMult);
        }
        result.is_crit = isCrit;
        result.crit_multiplier = critMult;
      } else if (stage === 'dodge') {
        if (critGuaranteesHit && isCrit) dodged = false;
        else if (dodgeOverride === true) dodged = true;
        else if (dodgeOverride === false) dodged = false;
        else if (canDodge && target.dodge > 0) dodged = rollOnce() < (Number(target.dodge) / BP_DENOMINATOR);
        else dodged = false;
        if (dodged) {
          result.is_dodged = true; result.reason = 'dodged'; result.amount = 0;
          result.seq = this._nextActionSeq();
          return result;
        }
      } else if (stage === 'defense') {
        if (modifiable > 0) {
          var defense = Math.max(0, Number(target.defense));
          var mitigated = Math.max(1, modifiable - defense);
          result.defense_reduction = Math.max(0, modifiable - mitigated);
          modifiable = mitigated;
        }
      } else if (stage === 'bonus') {
        var multBp = Math.max(0, BP_DENOMINATOR + bonusBp + takenBp);
        if (modifiable > 0) modifiable = Math.max(1, bpApply(modifiable, multBp));
      }
    }
    var amount = baseDamage > 0 ? roundHalfUp(modifiable) + roundHalfUp(fixed) : 0;
    result.amount = amount;
    result.defense_reduction = result.defense_reduction > 0 ? roundHalfUp(result.defense_reduction) : 0;
    result.seq = this._nextActionSeq();
    var absorbed = Math.min(target.shield, result.amount);
    var hpDamage = result.amount - absorbed;
    var hpAfter = Math.max(0, target.hp - hpDamage);
    result.shield_absorbed = absorbed;
    result.shield_after = target.shield - absorbed;
    result.hp_damage = hpDamage;
    result.hp_after = hpAfter;
    result.overkill = Math.max(0, hpDamage - target.hp);
    result.killed = Boolean(target.alive && hpAfter <= 0 && target.hp > 0);
    return result;
  };
  CombatSystem.prototype.calculateDamage = function (sourceId, targetId, options) {
    return this._resolveDamage(sourceId, targetId, options);
  };
  CombatSystem.prototype.calculate_damage = function (sourceId, targetId, options) { return this.calculateDamage(sourceId, targetId, options); };

  CombatSystem.prototype.applyDamage = function (sourceId, targetId, options) {
    var opts = isPlainObject(options) ? options : (options === undefined || options === null ? {} : null);
    if (opts === null) throw new TypeError('options 必须是字典');
    var result = this._resolveDamage(sourceId, targetId, opts);
    if (!result.ok) return copy(result);
    var target = this._units[result.target_id];
    var source = result.source_id ? this._units[result.source_id] : null;
    this._lastResult = copy(result);

    if (result.blocked) {
      this._totals.blocks += 1;
      this._pushFloating(target.id, 'block', '免疫', 0);
      this._emitEvent('damage_blocked', result);
      return copy(result);
    }
    if (result.is_dodged) {
      this._totals.dodges += 1;
      this._pushFloating(target.id, 'dodge', '闪避', 0);
      this._emitEvent('damage_dodged', result);
      return copy(result);
    }

    var amount = result.amount;
    var absorbed = Math.min(target.shield, amount);
    var shieldAfter = target.shield - absorbed;
    var hpBefore = target.hp;
    var hpDamage = amount - absorbed;
    var hpAfter = Math.max(0, hpBefore - hpDamage);
    var overkill = Math.max(0, hpDamage - hpBefore);
    var killed = Boolean(target.alive && hpAfter <= 0 && hpBefore > 0);

    target.shield = shieldAfter;
    target.hp = hpAfter;
    target.last_damage_taken = amount;
    target.damage_taken_total += amount;
    if (amount > 0) target.hit_flash = target.hit_flash_duration;
    if (source) {
      source.last_damage_dealt = amount;
      source.damage_dealt_total += amount;
    }
    if (killed) {
      target.alive = false;
      target.deaths += 1;
      if (source && source !== target) source.kills += 1;
    }
    this._totals.damage_dealt += amount;
    this._totals.damage_taken += amount;
    this._totals.shield_absorbed += roundHalfUp(absorbed);
    if (killed) { this._totals.kills += 1; this._totals.deaths += 1; }

    result.shield_absorbed = absorbed;
    result.shield_before = Number(result.shield_before || 0);
    result.shield_after = shieldAfter;
    result.hp_before = hpBefore;
    result.hp_after = hpAfter;
    result.hp_damage = hpDamage;
    result.overkill = overkill;
    result.killed = killed;
    this._lastResult = copy(result);

    if (amount > 0) {
      var text, kind;
      if (killed) { text = '击杀 -' + amount; kind = 'kill'; }
      else if (result.is_crit) { text = '暴击 -' + amount; kind = 'crit'; }
      else { text = '-' + amount; kind = 'damage'; }
      this._pushFloating(target.id, kind, text, amount, result.is_crit, killed);
    }
    this._emitEvent('damage_applied', result);
    if (killed) {
      this._emitEvent('unit_died', {
        source_id: result.source_id, target_id: target.id, team: target.team,
        overkill: overkill, damage: amount
      });
    }
    return copy(result);
  };
  CombatSystem.prototype.apply_damage = function (sourceId, targetId, options) { return this.applyDamage(sourceId, targetId, options); };

  CombatSystem.prototype.heal = function (sourceId, targetId, amount, options) {
    if (options !== undefined && options !== null && !isPlainObject(options)) throw new TypeError('options 必须是字典');
    var opts = isPlainObject(options) ? copy(options) : {};
    var sid = sourceId === undefined || sourceId === null ? '' : String(sourceId);
    var tid = targetId === undefined || targetId === null ? '' : String(targetId);
    var target = this._units[tid];
    var out = {
      ok: false, source_id: sid, target_id: tid, amount_requested: 0, amount_healed: 0,
      hp_before: 0, hp_after: 0, overheal: 0, reason: 'ok', heal_bonus_bp: 0, seq: 0
    };
    if (!target) { out.reason = 'unknown_target'; return out; }
    var source = sid ? this._units[sid] : null;
    if (sid && !source) { out.reason = 'unknown_source'; return out; }
    out.hp_before = target.hp; out.hp_after = target.hp;
    if (!target.alive) { out.reason = 'target_dead'; return out; }
    var raw = num(amount === undefined ? 0 : amount, 'amount', 0);
    if (raw < 0) throw new Error('amount 不能为负数');
    var bonusBp = intVal(pick(opts, ['heal_bonus_bp'], 0), 'heal_bonus_bp');
    bonusBp = Math.max(-BP_DENOMINATOR, bonusBp);
    var effective = bpApply(raw, Math.max(0, BP_DENOMINATOR + bonusBp));
    var hpBefore = Number(target.hp);
    var healed = Math.min(Number(effective), Math.max(0, Number(target.max_hp) - hpBefore));
    var hpAfter = hpBefore + healed;
    target.hp = hpAfter;
    target.last_heal = healed;
    target.healing_total += healed;
    out.ok = true; out.reason = 'ok';
    out.amount_requested = raw; out.amount_healed = healed;
    out.hp_before = hpBefore; out.hp_after = hpAfter;
    out.overheal = Math.max(0, Number(effective) - healed);
    out.heal_bonus_bp = bonusBp;
    out.seq = this._nextActionSeq();
    this._totals.healed += roundHalfUp(healed);
    if (healed > 0) {
      this._pushFloating(target.id, 'heal', '+' + roundHalfUp(healed), roundHalfUp(healed));
      this._emitEvent('healed', out);
    }
    this._lastResult = copy(out);
    return copy(out);
  };

  CombatSystem.prototype.addShield = function (targetId, amount, sourceId) {
    var tid = String(targetId === undefined || targetId === null ? '' : targetId);
    var target = this._units[tid];
    var sid = sourceId === undefined || sourceId === null ? '' : String(sourceId);
    var out = { ok: false, target_id: tid, source_id: sid, amount: 0, shield_before: 0, shield_after: 0, reason: 'ok', seq: 0 };
    if (!target) { out.reason = 'unknown_target'; return out; }
    if (!target.alive) {
      out.reason = 'target_dead'; out.shield_before = target.shield; out.shield_after = target.shield;
      return out;
    }
    var val = num(amount === undefined ? 0 : amount, 'amount', 0);
    if (val < 0) throw new Error('amount 不能为负数');
    var add = roundHalfUp(val);
    var before = target.shield;
    target.shield = before + add;
    out.ok = true; out.reason = 'ok'; out.amount = add;
    out.shield_before = before; out.shield_after = target.shield;
    out.seq = this._nextActionSeq();
    if (add > 0) {
      this._pushFloating(target.id, 'shield', '+护盾 ' + add, add);
      this._emitEvent('shield_added', out);
    }
    this._lastResult = copy(out);
    return copy(out);
  };
  CombatSystem.prototype.add_shield = function (targetId, amount, sourceId) { return this.addShield(targetId, amount, sourceId); };

  // ---- 技能事件转结算（衔接 GM006） --------------------------------------
  CombatSystem.prototype._resolveTargetIds = function (targetIds, payload) {
    var out = [];
    var raw = targetIds;
    if ((raw === undefined || raw === null) && isPlainObject(payload)) {
      raw = has(payload, 'target_ids') ? payload.target_ids : payload.target;
    }
    if (raw === undefined || raw === null) return out;
    if (typeof raw === 'string' || typeof raw === 'number') {
      if (String(raw)) out.push(String(raw));
    } else if (isPlainObject(raw)) {
      var keys = ['id', 'target_id', 'unit_id'];
      for (var i = 0; i < keys.length; i++) {
        if (raw[keys[i]] !== undefined && raw[keys[i]] !== null && String(raw[keys[i]])) {
          out.push(String(raw[keys[i]]));
          break;
        }
      }
    } else if (Array.isArray(raw)) {
      for (var j = 0; j < raw.length; j++) {
        var item = raw[j];
        if (isPlainObject(item)) {
          var hit = false;
          for (var k = 0; k < keys.length; k++) {
            if (item[keys[k]] !== undefined && item[keys[k]] !== null && String(item[keys[k]])) {
              out.push(String(item[keys[k]])); hit = true; break;
            }
          }
          if (!hit) { /* ignore malformed */ }
        } else if (item !== undefined && item !== null && String(item)) {
          out.push(String(item));
        }
      }
    }
    return out;
  };
  CombatSystem.prototype.applySkillRelease = function (payload, casterId, targetIds) {
    if (!isPlainObject(payload)) throw new TypeError('payload 必须是字典');
    var casterRaw;
    if (casterId !== undefined && casterId !== null) casterRaw = casterId;
    else casterRaw = payload.caster_id;
    var caster = casterRaw === undefined || casterRaw === null ? '' : String(casterRaw);
    var skillId = payload.skill_id === undefined || payload.skill_id === null ? '' : String(payload.skill_id);
    var out = {
      ok: false, caster_id: caster, skill_id: skillId,
      skill_name: has(payload, 'skill_name') && payload.skill_name !== undefined && payload.skill_name !== null ? String(payload.skill_name) : skillId,
      results: [], skipped_effects: 0, reason: 'ok'
    };
    if (!caster || !this._units[caster]) { out.reason = 'missing_caster'; return out; }
    var effects = has(payload, 'effects') && payload.effects !== undefined ? payload.effects : [];
    if (!Array.isArray(effects)) throw new TypeError('effects 必须是数组');
    var targets = this._resolveTargetIds(targetIds, payload);
    out.ok = true;
    for (var idx = 0; idx < effects.length; idx++) {
      var eff = effects[idx];
      if (!isPlainObject(eff)) { out.skipped_effects += 1; continue; }
      var etype = has(eff, 'type') && eff.type !== undefined && eff.type !== null ? String(eff.type) : '';
      if (etype === 'damage' || etype === 'aoe_strike' || etype === 'explode') {
        var dmg = has(eff, 'damage') ? eff.damage : (has(eff, 'amount') ? eff.amount : 0);
        if (!targets.length) {
          out.results.push({ effect_index: idx, type: etype, ok: false, reason: 'no_target', results: [] });
          continue;
        }
        var typedKeys = ['physical_damage', 'magic_damage', 'true_damage', 'fixed_damage'];
        var hasTyped = false;
        for (var tk = 0; tk < typedKeys.length; tk++) if (has(eff, typedKeys[tk])) hasTyped = true;
        var hits = [];
        for (var t = 0; t < targets.length; t++) {
          var damageOpts = {
            damage_type: has(eff, 'element') && eff.element !== undefined && eff.element !== null ? String(eff.element) : 'skill',
            tags: ['skill', skillId]
          };
          if (hasTyped) {
            for (var tk2 = 0; tk2 < typedKeys.length; tk2++) {
              if (has(eff, typedKeys[tk2])) damageOpts[typedKeys[tk2]] = eff[typedKeys[tk2]];
            }
          } else {
            damageOpts.base_damage = dmg;
          }
          hits.push(this.applyDamage(caster, targets[t], damageOpts));
        }
        out.results.push({ effect_index: idx, type: etype, ok: true, results: hits });
      } else if (etype === 'heal' || etype === 'heal_pct') {
        var healTargets = targets.length ? targets.slice() : [caster];
        if (etype === 'heal_pct') {
          var pct = num(has(eff, 'pct') ? eff.pct : 0, 'pct', 0);
          for (var ht = 0; ht < healTargets.length; ht++) {
            var tgt = this._units[healTargets[ht]];
            if (!tgt) {
              out.results.push({ effect_index: idx, type: etype, ok: false, reason: 'unknown_target', results: [] });
              continue;
            }
            var amtPct = Number(tgt.max_hp) * pct / 100;
            var resPct = this.heal(caster, healTargets[ht], amtPct);
            out.results.push({ effect_index: idx, type: etype, ok: Boolean(resPct.ok), results: [resPct] });
          }
        } else {
          var amtHeal = has(eff, 'amount') ? eff.amount : (has(eff, 'heal') ? eff.heal : 0);
          for (var h2 = 0; h2 < healTargets.length; h2++) {
            var resHeal = this.heal(caster, healTargets[h2], amtHeal);
            out.results.push({ effect_index: idx, type: etype, ok: Boolean(resHeal.ok), results: [resHeal] });
          }
        }
      } else {
        out.skipped_effects += 1;
      }
    }
    this._lastResult = copy(out);
    return copy(out);
  };
  CombatSystem.prototype.apply_skill_release = function (payload, casterId, targetIds) { return this.applySkillRelease(payload, casterId, targetIds); };

  // ---- 重置与只读视图 ----------------------------------------------------
  CombatSystem.prototype.resetUnit = function (unitId) {
    var uid = String(unitId === undefined || unitId === null ? '' : unitId);
    if (!this._units[uid]) throw new Error('未知单位：' + unitId);
    var init = this._initialSpecs[uid];
    if (!init) throw new Error('缺少单位初始配置：' + unitId);
    var u = copy(init);
    this._units[uid] = u;
    this._emitEvent('unit_reset', { unit_id: uid });
    return this._unitState(u);
  };
  CombatSystem.prototype.reset_unit = function (unitId) { return this.resetUnit(unitId); };
  CombatSystem.prototype.reset = function () {
    this._units = {};
    this._order = [];
    for (var i = 0; i < this._initialOrder.length; i++) {
      var uid = this._initialOrder[i];
      this._units[uid] = copy(this._initialSpecs[uid]);
      this._order.push(uid);
    }
    this._floating = [];
    this._tick = 0;
    this._totals = { damage_dealt: 0, damage_taken: 0, shield_absorbed: 0, healed: 0, kills: 0, deaths: 0, dodges: 0, blocks: 0 };
    this._lastResult = null;
    if (this.rng instanceof RandomSource) this.rng.state = this.seed !== 0 ? this.seed : 0x9E3779B9;
    this._emitEvent('combat_reset', { units: this._order.map(function (id) { return { id: id }; }) });
    return this.getViewState();
  };
  CombatSystem.prototype.getUnitView = function (unitId) {
    var u = this._units[String(unitId === undefined || unitId === null ? '' : unitId)];
    if (!u) return null;
    return {
      id: u.id, name: u.name, team: u.team,
      hp: u.hp, max_hp: u.max_hp, hp_ratio_bp: hpRatioBp(u.hp, u.max_hp),
      shield: u.shield, alive: u.alive,
      invulnerable: u.invulnerable, invulnerable_timer: round6(u.invulnerable_timer),
      hit_flash: round6(u.hit_flash), hit_flash_duration: u.hit_flash_duration,
      last_damage_taken: u.last_damage_taken, last_damage_dealt: u.last_damage_dealt, last_heal: u.last_heal
    };
  };
  CombatSystem.prototype.get_unit_view = function (unitId) { return this.getUnitView(unitId); };
  CombatSystem.prototype.getViewState = function () {
    var units = [];
    for (var i = 0; i < this._order.length; i++) units.push(this.getUnitView(this._order[i]));
    return {
      system_id: this.system_id, tick: round6(this._tick), units: units,
      floating_texts: copy(this._floating), totals: copy(this._totals),
      last_result: copy(this._lastResult)
    };
  };
  CombatSystem.prototype.get_view_state = function () { return this.getViewState(); };

  function createCombatSystem(options) { return new CombatSystem(options); }
  function create_combat_system(options) { return createCombatSystem(options); }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, GM007_VERSION: GM007_VERSION, PROVIDES: PROVIDES, PRIMARY_PROVIDES: PRIMARY_PROVIDES,
    RULES: RULES, DEFAULT_SLOTS: DEFAULT_SLOTS, EVENT_TYPES: EVENT_TYPES,
    PIPELINE_STAGES: PIPELINE_STAGES, DEFAULT_DAMAGE_PIPELINE: DEFAULT_DAMAGE_PIPELINE,
    RandomSource: RandomSource, CombatSystem: CombatSystem,
    createCombatSystem: createCombatSystem, create_combat_system: create_combat_system,
    normalizePipeline: normalizePipeline, normalizeUnit: normalizeUnit, extractStats: extractStats,
    roundHalfUp: roundHalfUp, bpApply: bpApply
  };
});