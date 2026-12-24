/* GM003 角色属性 · 浏览器/Node 通用核心（经典脚本，file:// 可直接加载使用） */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.GM003Core = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SCHEMA = 'gameplug.module/2.0';
  var MODULE_ID = 'generic:unit-stats';
  var MODULE_CODE = 'GM003';
  var MODULE_NAME = '角色属性（数值属性底座）';
  var VERSION = '1.0.0';
  var PROVIDES = ['unit.stats'];
  var BP_DENOMINATOR = 10000;

  var RULES = Object.freeze([
    '所有百分比、概率、倍率字段均为万分比整数，分母固定 10000，不使用小数。',
    '100=1%，500=5%，10000=100%（1.0 倍），15000=150%（1.5 倍）。',
    '最终值 = round((基础 + 加法加成) × (10000 + 加成万分比) / 10000)；三围与生命/魔法向下不低 0。',
    '概率类 crit_rate / tenacity / dodge 封顶 0..10000；crit_damage 允许超过 10000。',
    '碰撞体、胶囊体、受击盒、受击判定与无敌帧不属于 unit.stats，归通用碰撞/物理/战斗模块。'
  ]);

  var BASE_DEFAULTS = Object.freeze({
    attack: 0,
    defense: 0,
    max_health: 0,
    max_mana: 0,
    crit_rate: 0,
    crit_damage: 15000,
    tenacity: 0,
    dodge: 0
  });

  var BONUS_DEFAULTS = Object.freeze({
    attack: 0,
    defense: 0,
    max_health: 0,
    max_mana: 0,
    attack_bonus_pct: 0,
    defense_bonus_pct: 0,
    max_health_bonus_pct: 0,
    max_mana_bonus_pct: 0,
    crit_rate: 0,
    crit_damage: 0,
    tenacity: 0,
    dodge: 0
  });

  var BASE_KEYS = Object.keys(BASE_DEFAULTS);
  var BONUS_KEYS = Object.keys(BONUS_DEFAULTS);

  function toInt(value, field) {
    if (value === undefined || value === null || value === '') return 0;
    var n = Number(value);
    if (!Number.isFinite(n)) throw new TypeError(field + ' 必须是有限数字：' + value);
    return Math.trunc(n);
  }

  function copyNormalized(source, defaults) {
    var out = {};
    Object.keys(defaults).forEach(function (key) {
      out[key] = source && typeof source === 'object' && Object.prototype.hasOwnProperty.call(source, key)
        ? toInt(source[key], key)
        : defaults[key];
    });
    return out;
  }

  function applyPatch(target, patch, defaults) {
    if (!patch || typeof patch !== 'object') return target;
    Object.keys(defaults).forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined && patch[key] !== null) {
        target[key] = toInt(patch[key], key);
      }
    });
    return target;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function formatBasisPoints(value) {
    var n = Math.trunc(Number(value) || 0);
    var sign = n < 0 ? '-' : '';
    var abs = Math.abs(n);
    var whole = Math.floor(abs / 100);
    var frac = String(abs % 100).padStart(2, '0').replace(/0+$/, '');
    return sign + whole + (frac ? '.' + frac : '') + '%';
  }

  function formatMultiplier(value) {
    var n = Math.trunc(Number(value) || 0);
    var sign = n < 0 ? '-' : '';
    var abs = Math.abs(n);
    var whole = Math.floor(abs / BP_DENOMINATOR);
    var frac = String(abs % BP_DENOMINATOR).padStart(4, '0').replace(/0+$/, '');
    return sign + whole + (frac ? '.' + frac : '') + ' 倍';
  }

  function createUnitStats(options) {
    options = options || {};
    var baseMap = copyNormalized(options.base, BASE_DEFAULTS);
    var bonusMap = copyNormalized(options.bonus, BONUS_DEFAULTS);
    var listeners = [];
    if (typeof options.onChange === 'function') listeners.push(options.onChange);

    function computeFinal() {
      var final = {};
      ['attack', 'defense', 'max_health', 'max_mana'].forEach(function (key) {
        var pct = BP_DENOMINATOR + bonusMap[key + '_bonus_pct'];
        var raw = ((baseMap[key] + bonusMap[key]) * pct) / BP_DENOMINATOR;
        final[key] = Math.max(0, Math.round(raw));
        final[key + '_pct'] = pct;
      });
      final.crit_rate = clamp(baseMap.crit_rate + bonusMap.crit_rate, 0, BP_DENOMINATOR);
      final.crit_damage = Math.max(0, baseMap.crit_damage + bonusMap.crit_damage);
      final.tenacity = clamp(baseMap.tenacity + bonusMap.tenacity, 0, BP_DENOMINATOR);
      final.dodge = clamp(baseMap.dodge + bonusMap.dodge, 0, BP_DENOMINATOR);
      return final;
    }

    function get() {
      return {
        base: Object.assign({}, baseMap),
        bonus: Object.assign({}, bonusMap),
        final: computeFinal(),
        rules: RULES.slice()
      };
    }

    function emit(reason, prev, next) {
      listeners.slice().forEach(function (cb) {
        try { cb({ type: 'stats_changed', reason: reason, prev: prev, next: next }); }
        catch (_) { /* 回调异常隔离，不影响属性状态 */ }
      });
      return next;
    }

    function setBase(patch) {
      var prev = get();
      var nextBase = applyPatch(Object.assign({}, baseMap), patch || {}, BASE_DEFAULTS);
      baseMap = nextBase;
      return emit('set_base', prev, get());
    }

    function setBonus(patch) {
      var prev = get();
      var nextBonus = applyPatch(Object.assign({}, bonusMap), patch || {}, BONUS_DEFAULTS);
      bonusMap = nextBonus;
      return emit('set_bonus', prev, get());
    }

    function addBonus(patch) {
      var prev = get();
      var next = Object.assign({}, bonusMap);
      if (patch && typeof patch === 'object') {
        BONUS_KEYS.forEach(function (key) {
          if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined && patch[key] !== null) {
            next[key] = bonusMap[key] + toInt(patch[key], key);
          }
        });
      }
      bonusMap = next;
      return emit('add_bonus', prev, get());
    }

    function subscribe(cb) {
      if (typeof cb !== 'function') return function () {};
      listeners.push(cb);
      var removed = false;
      return function () {
        if (removed) return;
        removed = true;
        var idx = listeners.indexOf(cb);
        if (idx >= 0) listeners.splice(idx, 1);
      };
    }

    function getPanelModel() {
      var f = get().final;
      return [
        { key: 'max_health', label: '生命', value: f.max_health, display: String(f.max_health), kind: 'flat' },
        { key: 'max_mana', label: '魔法', value: f.max_mana, display: String(f.max_mana), kind: 'flat' },
        { key: 'attack', label: '攻击', value: f.attack, display: f.attack + '（' + formatMultiplier(f.attack_pct) + '）', kind: 'flat' },
        { key: 'defense', label: '防御', value: f.defense, display: f.defense + '（' + formatMultiplier(f.defense_pct) + '）', kind: 'flat' },
        { key: 'crit_rate', label: '暴击率', value: f.crit_rate, display: formatBasisPoints(f.crit_rate), kind: 'bp_probability' },
        { key: 'crit_damage', label: '暴击伤害', value: f.crit_damage, display: formatBasisPoints(f.crit_damage) + '（' + formatMultiplier(f.crit_damage) + '）', kind: 'bp_multiplier' },
        { key: 'tenacity', label: '韧性', value: f.tenacity, display: formatBasisPoints(f.tenacity), kind: 'bp_probability' },
        { key: 'dodge', label: '闪避', value: f.dodge, display: formatBasisPoints(f.dodge), kind: 'bp_probability' }
      ];
    }

    var api = {
      get: get,
      compute: get,
      setBase: setBase,
      setBonus: setBonus,
      addBonus: addBonus,
      subscribe: subscribe,
      getPanelModel: getPanelModel,
      formatBasisPoints: formatBasisPoints,
      formatMultiplier: formatMultiplier
    };
    api.set_base = setBase;
    api.set_bonus = setBonus;
    api.add_bonus = addBonus;
    api.get_panel_model = getPanelModel;
    return api;
  }

  function UnitStats(options) {
    return createUnitStats(options || {});
  }

  return {
    SCHEMA: SCHEMA,
    MODULE_ID: MODULE_ID,
    MODULE_CODE: MODULE_CODE,
    MODULE_NAME: MODULE_NAME,
    VERSION: VERSION,
    PROVIDES: PROVIDES.slice(),
    BP_DENOMINATOR: BP_DENOMINATOR,
    RULES: RULES,
    BASE_DEFAULTS: BASE_DEFAULTS,
    BONUS_DEFAULTS: BONUS_DEFAULTS,
    BASE_KEYS: BASE_KEYS,
    BONUS_KEYS: BONUS_KEYS,
    formatBasisPoints: formatBasisPoints,
    formatMultiplier: formatMultiplier,
    UnitStats: UnitStats,
    createUnitStats: createUnitStats
  };
});