/* ============================================================================
 * 萌怪围城 · 纯数据核心（UMD）
 * 玩法结构沿用《暗潮地牢》：12 分钟一局 / 12 武器 / 30 词条 / 37 遗物 / 13 普通怪 /
 * 4·8·12 分钟 Boss；15 张 CSV 表驱动；GM 接法：GM001 存档 · GM007 伤害结算 ·
 * GM018 角色美术 · GM021 动作状态机 · GM022 攻击判定（拳套/拳风/首领震地）。
 * 浏览器：window.MengguaiCore ｜ Node：module.exports（测试用）
 * ========================================================================== */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MengguaiCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // GM058（data.table）/ GM059（spawn.director）标准核心：浏览器由 index.html 先加载，Node 直接 require vendor
  var GM058Core = (typeof window !== 'undefined' && window.GM058) || (typeof require === 'function' ? require('./vendor/gm058_data_table_core.js') : null);
  var GM059Core = (typeof window !== 'undefined' && window.GM059) || (typeof require === 'function' ? require('./vendor/gm059_director_spawn_core.js') : null);

  var PI = Math.PI;
  var ACC_MAX = 100;          // 异常积累阈值（积满触发）
  var WORLD = 1600;           // 小镇广场世界边长
  // 与《暗潮地牢》rating.js 同一套基准：O_REF / S_REF = 30（基准均伤），K_REF = player.maxHp / tRef = 100 / 10
  var O_REF = 30, S_REF = 30, K_REF = 10, TAU = PI * 2;
  // 原版 CONFIG.xp.need(L)：升到 L+1 级所需经验
  function xpNeed(L) { return Math.floor(6 + 2 * L + 0.012 * L * L); }

  // ---------- 小工具 ----------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function round3(v) { return Math.round(v * 1000) / 1000; }
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }
  function angleTo(ax, ay, bx, by) { var d = Math.atan2(by - ay, bx - ax) * 180 / PI; return (d % 360 + 360) % 360; }
  function rad(deg) { return deg * PI / 180; }
  function num(v, d) { if (v === undefined || v === null || v === '') return d || 0; var n = Number(v); return isNaN(n) ? (d || 0) : n; }
  function deepCopy(v) { return JSON.parse(JSON.stringify(v)); }
  function isArr(v) { return Object.prototype.toString.call(v) === '[object Array]'; }
  function rngMake(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }

  // CSV 单元格归一化与短 ID：统一调用 GM058 data.table 标准核心
  function cell(v) { return GM058Core.cell(v); }
  function shortId(id) { return GM058Core.shortId(id); }

  // ---------- 常量：6 位 Q 版英雄（Kenney Toon Characters） ----------
  var HEROES = [
    { id: 'male_adventurer', name: '阿勇', title: '男冒险家', pref: 'pistol', color: '#ffb03a', desc: '伤害 +6%', mods: [{ stat: 'dmg', op: 'pct', value: 0.06 }] },
    { id: 'female_adventurer', name: '阿霜', title: '女冒险家', pref: 'rifle', color: '#7fd4ff', desc: '射速 +6%', mods: [{ stat: 'rate', op: 'pct', value: 0.06 }] },
    { id: 'male_person', name: '大壮', title: '男镇民', pref: 'shotgun', color: '#ffd76a', desc: '最大生命 +15', mods: [{ stat: 'maxHp', op: 'add', value: 15 }] },
    { id: 'female_person', name: '小焰', title: '女镇民', pref: 'staff', color: '#ff8a5a', desc: '范围 +8%', mods: [{ stat: 'area', op: 'pct', value: 0.08 }] },
    { id: 'robot', name: '铁豆', title: '机器人', pref: 'tesla', color: '#6fe0ff', desc: '受到伤害 -6%', mods: [{ stat: 'dmgTaken', op: 'mul', value: 0.94 }] },
    { id: 'zombie', name: '阿僵', title: '僵尸', pref: 'gauntlet', color: '#b6e36a', desc: '吸血 +1.2%', mods: [{ stat: 'ls', op: 'add', value: 0.012 }] }
  ];
  var WEAPON_BY_HERO = { male_adventurer: 'pistol', female_adventurer: 'rifle', male_person: 'shotgun', female_person: 'staff', robot: 'tesla', zombie: 'gauntlet' };
  var TRAIT_ACCUM = { bleed: 12, frost: 12, poison: 12, rot: 12, madness: 9 };
  var STATUS_KEYS = ['bleed', 'frost', 'poison', 'rot', 'madness'];
  var ACTIVE_CD = { storm: 28, meteor: 26, frenzy: 24, blackhole: 30, nova: 18, aegis: 22, heal: 25, blink: 6 };
  var ACTIVE_COLOR = { storm: '#8fd3ff', meteor: '#ff9a4d', frenzy: '#ffd84a', blackhole: '#b388ff', nova: '#7fd4ff', aegis: '#ffe08a', heal: '#7be07b', blink: '#e0f4ff' };
  // GM056（combat.muzzle）武器登记表：手位/枪口偏移按《萌怪围城》12 把武器模型配置，握把→枪口→子弹头几何全部由 GM056 标准核心计算
  // 主角手位：精灵 96×128、锚点 (0.5, 0.88)，静态帧垂着的手在帧内像素 (72, 104) → 相对主角坐标 (+24, -8.6)
  var MUZZLE_HAND = { x: 24.0, y: -8.6 };
  var MUZZLE_WEAPONS = [
    { id: 'pistol', name: '手枪', muzzles: [{ x: 27, y: -5 }] },
    { id: 'rifle', name: '步枪', muzzles: [{ x: 44, y: -4 }] },
    { id: 'shotgun', name: '霰弹枪', muzzles: [{ x: 40, y: -5 }] },
    { id: 'sniper', name: '狙击枪', muzzles: [{ x: 58, y: -3.5 }] },
    { id: 'staff', name: '法杖', muzzles: [{ x: 42, y: -3 }] },
    { id: 'flamer', name: '喷火枪', muzzles: [{ x: 52, y: -3 }] },
    { id: 'hammer', name: '雷神之锤', muzzles: [{ x: 37, y: -2 }] },
    { id: 'tesla', name: '线圈枪', muzzles: [{ x: 42.5, y: -3 }] },
    { id: 'laser', name: '激光枪', muzzles: [{ x: 41, y: -4 }] },
    { id: 'axes', name: '旋风战斧', muzzles: [{ x: 30, y: -2 }] },
    { id: 'hounds', name: '驯犬哨', muzzles: [{ x: 25, y: 0 }] },
    { id: 'gauntlet', name: '拳套', muzzles: [{ x: 18, y: -4 }], color: '#ffb27a' }
  ];
  var RATIO_STATS = { dmg: 1, rate: 1, area: 1, range: 1, pspeed: 1, dmgTaken: 1, lsCapMul: 1, healMul: 1, enemySpd: 1, orbitR: 1, cone: 1, xp: 1, gold: 1 };

  // ---------- 表索引（统一交给 GM058 data.table 标准核心） ----------
  function buildIndex(tables) {
    var reg = GM058Core.createDataTables();
    var res = reg.loadAll(tables);
    if (!res.ok) throw new Error('GM058 数据表装载失败：' + JSON.stringify(res.errors));
    return reg.compatIndex();
  }
  Game.prototype._list = function (t) { return this.tableReg.list(t); };

  // ---------- 主类 ----------
  function Game(options) {
    options = options || {};
    var autoCores = resolveCores();
    this.cores = options.cores || autoCores;
    if (!this.cores.GM056) {
      if (!autoCores.GM056) throw new Error('缺少 GM056 枪口标准核心');
      var mergedCores = {};
      for (var ck in this.cores) mergedCores[ck] = this.cores[ck];
      mergedCores.GM056 = autoCores.GM056;
      this.cores = mergedCores;
    }
    // 音效回调（可选）：核心不直接依赖 AudioContext，前端传入 Sfx.play；Node 测试不传时保持静默
    this.soundFn = typeof options.sound === 'function' ? options.sound : null;
    this.tables = options.tables || (typeof window !== 'undefined' ? window.MG_TABLES : null);
    this.frames = options.frames || (typeof window !== 'undefined' ? window.MG_HERO_FRAMES : null) || {};
    if (!this.tables) throw new Error('缺少数据表 MG_TABLES');
    if (!GM058Core) throw new Error('缺少 GM058 数据表标准核心');
    if (!GM059Core) throw new Error('缺少 GM059 导演刷怪标准核心');
    this.tableReg = GM058Core.createDataTables();
    var loadRes = this.tableReg.loadAll(this.tables);
    if (!loadRes.ok) throw new Error('GM058 数据表装载失败：' + JSON.stringify(loadRes.errors));
    this.idx = this.tableReg.compatIndex();
    this.rng = options.rng || rngMake(options.seed || 20261223);
    this.storage = options.storage || (typeof localStorage !== 'undefined' ? localStorage : this.cores.GM001.createMemoryStorage());
    this.saveKey = 'mengguai_town_v1';   // 本项目自己的存档键（不沿用暗潮地牢表的 saveKey）
    this.saveStore = this.cores.GM001.createSaveStore({
      key: this.saveKey, version: 1, slotMode: 'single', storage: this.storage,
      defaults: function () { return null; },
      validate: function (d) { if (!d || typeof d !== 'object' || d.schema !== 'mengguai_town_save_v1') throw new Error('invalid_save'); return d; }
    });
    this.meta = this._loadMeta();
    this.phase = 'title';
    this.run = null;
    this.result = null;
    this.art = null;
    this._initArt();
  }

  function resolveCores() {
    var r = (typeof window !== 'undefined') ? window : {};
    var gm056 = r.GM056;
    if (!gm056 && typeof require === 'function') {
      try { gm056 = require('./vendor/gm056_muzzle_sync_core.js'); } catch (e) { gm056 = null; }
    }
    return { GM001: r.GM001Core, GM007: r.GM007Core, GM018: r.GM018Core, GM021: r.GM021, GM022: r.GM022, GM056: gm056,
      GM058: GM058Core, GM059: GM059Core };
  }

  Game.prototype._cfg = function (key, dflt) {
    var r = this.idx.config ? this.idx.config[key] : null;
    if (!r || r.value === '' || r.value === undefined) return dflt;
    return r.value;
  };
  Game.prototype._rarity = function (tier) {
    var r = this.idx.config ? this.idx.config[String(tier)] : null;
    if (!r || r.tier === undefined || r.tier === '') return { tier: tier, weight: 0, color: '#c8d0dc' };
    return { tier: tier, weight: num(r.weight, 0), color: r.color || '#c8d0dc' };
  };
  // 作用｜读取 config 的满血动态难度系数（缺省 10 秒检测 / 血·速度·攻击各 ×1.01 / 远程累计伤害 +1） ｜ 输入｜无 ｜ 输出｜{every, hp, speed, attack, rangedDmg}
  Game.prototype._dynDiffCfg = function () {
    var c = this._cfg('difficulty.fullHp', null);
    if (typeof c === 'string') { try { c = JSON.parse(c); } catch (e) { c = null; } }
    if (!c || typeof c !== 'object') c = {};
    return {
      every: Math.max(0.05, num(c.every, 10)),
      hp: Math.max(1, num(c.hp, 1.01)),
      speed: Math.max(1, num(c.speed, 1.01)),
      attack: Math.max(1, num(c.attack, 1.01)),
      rangedDmg: num(c.rangedDmg, 1)
    };
  };

  // ---------- 局外存档（GM001） ----------
  Game.prototype._defaultMeta = function () {
    return { schema: 'mengguai_town_save_v1', gold: 0, levels: {}, unlocked: ['pistol', 'rifle', 'shotgun'], best: null, runs: 0 };
  };
  Game.prototype._loadMeta = function () {
    var m = this._defaultMeta();
    try {
      var res = this.saveStore.load();
      if (res && res.ok && res.data && res.data.schema === 'mengguai_town_save_v1') {
        var d = res.data;
        m.gold = Math.max(0, Math.floor(num(d.gold, 0)));
        m.levels = (d.levels && typeof d.levels === 'object') ? d.levels : {};
        m.unlocked = isArr(d.unlocked) ? d.unlocked : m.unlocked;
        ['pistol', 'rifle', 'shotgun'].forEach(function (k) { if (m.unlocked.indexOf(k) < 0) m.unlocked.push(k); });
        m.best = d.best || null; m.runs = num(d.runs, 0);
      }
    } catch (e) { /* 存档损坏时回退默认 */ }
    return m;
  };
  Game.prototype.saveMeta = function () {
    var m = this.meta;
    try { return !!(this.saveStore.save({ schema: m.schema, gold: m.gold, levels: m.levels, unlocked: m.unlocked, best: m.best, runs: m.runs }) || {}).ok; } catch (e) { return false; }
  };
  Game.prototype.metaLevel = function (id) { return Math.min(num((this.meta.levels || {})[id], 0), num(this._row('meta', id) && this._row('meta', id).max_level, 99)); };
  Game.prototype.metaCost = function (id) {
    var row = this._row('meta', id); if (!row) return 0;
    var lv = this.metaLevel(id); if (lv >= num(row.max_level, 1)) return 0;
    return Math.round(18 * Math.pow(lv + 1, 1.55));
  };
  Game.prototype.buyMeta = function (id) {
    var row = this._row('meta', id); if (!row) return { ok: false, error: 'unknown' };
    var lv = this.metaLevel(id); if (lv >= num(row.max_level, 1)) return { ok: false, error: 'max' };
    var cost = this.metaCost(id);
    if (this.meta.gold < cost) return { ok: false, error: 'gold' };
    this.meta.gold -= cost; this.meta.levels[id] = lv + 1; this.saveMeta();
    return { ok: true, cost: cost, level: lv + 1 };
  };
  Game.prototype.isWeaponUnlocked = function (key) { return (this.meta.unlocked || []).indexOf(key) >= 0; };
  Game.prototype.unlockWeapon = function (key) {
    var w = this._row('weapons', key); if (!w) return { ok: false, error: 'unknown' };
    if (this.isWeaponUnlocked(key)) return { ok: false, error: 'owned' };
    var cost = num(w.unlock, 0);
    if (this.meta.gold < cost) return { ok: false, error: 'gold' };
    this.meta.gold -= cost; this.meta.unlocked.push(key); this.saveMeta();
    return { ok: true, cost: cost };
  };
  Game.prototype._row = function (table, key) { return this.idx[table] ? this.idx[table][key] : null; };

  // ---------- GM018 角色美术登记（资产 + 外观） ----------
  Game.prototype._initArt = function () {
    var G18 = this.cores.GM018;
    if (!G18 || typeof G18.create_actor_art !== 'function') throw new Error('缺少 GM018');
    var art = G18.create_actor_art();
    var self = this;
    function stateDef(clipId, prio, loop, interruptible) {
      return { clip_id: clipId, priority: prio, interruptible: !!interruptible, loop_mode: loop, restart_on_enter: true };
    }
    HEROES.forEach(function (h) {
      var fr = (self.frames && self.frames[h.id]) || null;
      var aid = 'hero_' + h.id;
      art.register_asset({ id: aid, src: 'assets/heroes/' + h.id + '.png', width: 864, height: 640, kind: 'image', tags: ['hero', h.id], meta: { frame: '96x128', cols: 9, rows: 5 } });
      var pick = function (names) {
        var out = [];
        if (fr) for (var i = 0; i < names.length; i++) { var f = fr[names[i]]; if (f) out.push({ x: f[0], y: f[1], width: f[2], height: f[3] }); }
        if (!out.length) out.push({ x: 0, y: 0, width: 96, height: 128 });
        return out;
      };
      var clips = {
        idle: { asset_id: aid, frames: pick(['idle']), fps: 1, loop_mode: 'loop' },
        walk: { asset_id: aid, frames: pick(['walk0', 'walk1', 'walk2', 'walk3', 'walk4', 'walk5']), fps: 12, loop_mode: 'loop' },
        run: { asset_id: aid, frames: pick(['run0', 'run1', 'run2']), fps: 12, loop_mode: 'loop' },
        attack: { asset_id: aid, frames: pick(['attack0', 'attack1', 'attack2']), fps: 12, loop_mode: 'once_hold' },
        hit: { asset_id: aid, frames: pick(['hit', 'hurt']), fps: 12, loop_mode: 'once_hold' },
        dead: { asset_id: aid, frames: pick(['down']), fps: 1, loop_mode: 'once_hold' }
      };
      var states = {
        idle: stateDef('idle', 0, 'loop', true), walk: stateDef('walk', 10, 'loop', true), run: stateDef('run', 10, 'loop', true),
        attack: stateDef('attack', 50, 'once_hold', false), hit: stateDef('hit', 70, 'once_hold', false), dead: stateDef('dead', 100, 'once_hold', false)
      };
      var r = art.register_appearance({
        id: 'hero_' + h.id, name: h.name + '·' + h.title, kind: 'player', clips: clips, states: states, default_state: 'idle',
        draw_size: { width: 96, height: 128 }, anchor: { x: 0.5, y: 0.88 },
        fallback: { shape: 'circle', fill: h.color, radius: 16 },
        placeholder: { shape: 'circle', fill: h.color, label: h.name.charAt(0) },
        tags: ['hero', h.id], meta: { hero: h.id }
      });
      if (!r || !r.ok) throw new Error('GM018 英雄外观登记失败：' + JSON.stringify(r));
    });
    // 怪物：22 张预拼静态图（Monster Builder 部件 → PIL 合成）
    var mons = this._list('monsters');
    for (var i = 0; i < mons.length; i++) {
      var m = mons[i]; var mk = shortId(m.id); var mid = 'm_' + mk;
      art.register_asset({ id: mid, src: 'assets/monsters/' + mk + '.png', width: 300, height: 300, kind: 'image', tags: ['monster', mk], meta: {} });
      var mc = { idle: { asset_id: mid, frames: [{ x: 0, y: 0, width: 300, height: 300 }], fps: 1, loop_mode: 'loop' } };
      var ms = { idle: stateDef('idle', 0, 'loop', true) };
      var mr = art.register_appearance({
        id: mid, name: m.name, kind: 'enemy', clips: mc, states: ms, default_state: 'idle',
        draw_size: { width: 64, height: 64 }, anchor: { x: 0.5, y: 0.9 },
        fallback: { shape: 'circle', fill: '#f87171', radius: 12 },
        placeholder: { shape: 'circle', fill: '#f87171', label: String(m.name || '怪').charAt(0) },
        tags: ['enemy', mk], meta: { monster: mk }
      });
      if (!mr || !mr.ok) throw new Error('GM018 怪物外观登记失败：' + JSON.stringify(mr));
    }
    this.art = art;
    this.gm018 = art;
  };

  // ---------- 开局 ----------
  Game.prototype.startRun = function (opts) {
    opts = opts || {};
    var C = this.cores;
    var heroId = opts.heroId || HEROES[0].id;
    var hero = null; for (var i = 0; i < HEROES.length; i++) if (HEROES[i].id === heroId) hero = HEROES[i];
    if (!hero) hero = HEROES[0];
    var weaponKey = opts.weaponId || WEAPON_BY_HERO[hero.id] || 'pistol';
    if (!this._row('weapons', weaponKey) || (!this.isWeaponUnlocked(weaponKey) && opts.force !== true)) {
      weaponKey = 'pistol';
    }
    var diffId = opts.difficulty || 'normal';
    var diffs = this._cfg('difficulties', [{ id: 'normal', name: '普通', d: 0.32, gold: 1 }]);
    var diff = diffs[0]; for (var di = 0; di < diffs.length; di++) if (diffs[di].id === diffId) diff = diffs[di];

    var self = this;
    var r = {
      t: 0, hero: hero, diff: diff, weapon: { key: weaponKey, level: 1, affixes: {}, legend: false, artifact: null },
      relics: {}, relicList: [], perks: {}, boons: {}, pacts: [], rares: [],
      gold: 0, kills: 0, level: 1, xp: 0, xpNext: 8,
      player: { x: WORLD / 2, y: WORLD / 2, hp: 100, maxHp: 100, radius: num(this._cfg('player.radius', 9), 9), speed: 98, iframes: 0, invuln: 0, moveX: 0, moveY: 0, faceX: 1, faceDir: 'down', moving: false, hitT: 0 },
      enemies: [], bullets: [], ebullets: [], waves: [], dogs: [], gems: [], events: [], pools: [], fx: [], floaters: [],
      enemySeq: 0, boss: null, bossSpawned: {}, bossesKilled: 0, bossPlan: [],
      eventCount: {}, eventActive: [],
      dir: null,
      weaponCd: 0, beamT: 0, beam: null, flame: null, axeAng: 0, swingT: 0,
      active: null, buff: { frenzyT: 0, invulnT: 0, shadowT: 0, shadowCd: 0, haloCd: 8, smiteCd: 4, barrierT: 0, barrierCd: 12, guardCd: 0, retalPending: 0, lavaT: 0 },
      shield: 0, lsSec: 0, lsAcc: 0, regenAcc: 0, drainAcc: 0,
      pending: null, offerQueue: [], rerollsLeft: num(this._cfg('offers.rerolls', 2), 2) + this.metaLevel('reroll'),
      heroArt: 'idle', statsMeleeReady: 0,
      stats0: { dmg: 0, taken: 0, healed: 0 }, dotHits: 0, lastMsg: null, wave: 0,
      // 实测均伤表（对标《暗潮地牢》rating.js）：O 群体均伤 / SB 对精英·Boss 的实测均伤
      dpsMeter: { sec: 0, acc: 0, accBig: 0, eng: 0, big: 0, O: 34, SB: 0 }
    };
    // 行囊：局外 bag 等级 → 开局随机词条等级
    var bagLv = this.metaLevel('bag');
    var times = [].concat(this._cfg('run.miniBossAt', [240, 480]), [num(this._cfg('run.finalBossAt', 720), 720)]);
    var bossKeys = ['mini1', 'mini2', 'final'];
    for (var b = 0; b < times.length; b++) r.bossPlan.push({ t: num(times[b], 240 * (b + 1)), key: bossKeys[b] || 'final', done: false });
    // 随机初始主动道具（4 个 K 通道之一）
    var kAct = ['nova', 'aegis', 'heal', 'blink'];
    var actKey = kAct[Math.floor(this.rng() * kAct.length) % kAct.length];
    var arow = this._row('actives', actKey);
    r.active = { key: actKey, name: arow ? arow.name : actKey, desc: arow ? arow.desc : '', cd: ACTIVE_CD[actKey] || 20, timer: 0, lv: 1 };
    this.run = r; this.phase = 'running'; this.result = null;
    r.dir = this._newDirector();
    var dynCfg = this._dynDiffCfg();
    r.diffDyn = { timer: dynCfg.every, stacks: 0, hpMul: 1, speedMul: 1, attackMul: 1, rangedDmgAdd: 0 };   // 满血动态难度
    // 精英/远程/随机事件计时统一由 GM059 r.dir 维护（r.dir.eliteT / rangedT / eventT）

    // ---- GM 系统 ----
    this.gm007 = C.GM007.createCombatSystem({ system_id: 'mengguai_town_combat', seed: (opts.seed || 20261223) >>> 0, pipeline: ['crit', 'dodge', 'defense', 'bonus'] });
    this.gm021 = C.GM021.create_actor_action_system({ max_actors: 16 });
    var aset = C.GM021.create_default_action_set({ id: 'mengguai_hero_action', name: '萌怪围城主角动作集', default_state: 'idle' });
    var rs = this.gm021.register_action_set(aset);
    if (!rs || rs.ok === false) throw new Error('GM021 动作集登记失败：' + JSON.stringify(rs));
    this.gm021.reset_runtime();
    var hb = this.gm021.bind_actor({ actor_id: 'hero', action_set_id: 'mengguai_hero_action', initial_state: 'idle', facing: 'down' });
    if (!hb || hb.ok === false) throw new Error('GM021 主角绑定失败：' + JSON.stringify(hb));

    this.gm022 = C.GM022.create_attack_hit_system({ max_attacks: 48 });
    var defs = this._buildAttackDefs();
    for (var di2 = 0; di2 < defs.length; di2++) { var rdef = this.gm022.register_attack_def(defs[di2]); if (rdef && rdef.ok === false) throw new Error('GM022 攻击定义登记失败：' + JSON.stringify(rdef)); }
    this.gm022.reset_runtime();

    // ---- GM018 演员 ----
    this.gm018.reset_runtime();
    var ha = this.gm018.bind_actor({ actor_id: 'hero', appearance_id: 'hero_' + hero.id, initialState: 'idle' });
    if (!ha || ha.ok === false) throw new Error('GM018 主角绑定失败：' + JSON.stringify(ha));
    r.heroArt = 'idle';

    // 初始词条（行囊）
    if (bagLv > 0) {
      var pool = this._affixPool(weaponKey, 0, true);
      for (var bg = 0; bg < bagLv && pool.length; bg++) {
        var pickA = pool[Math.floor(this.rng() * pool.length) % pool.length];
        r.weapon.affixes[pickA] = Math.max(1, num(r.weapon.affixes[pickA], 0) + 1);
      }
    }
    this._recalc(true);
    // GM056 枪口标准核心：登记 12 把武器并绑定主角（几何/子弹出生/后坐力/火光均走标准核心）
    this._initMuzzle();
    // 初始属性 → GM007 英雄单位
    this._putHero(this.run.stats.maxHp, this.run.stats.maxHp);
    this._log('开局', '英雄「' + hero.name + '」携「' + this._row('weapons', weaponKey).name + '」守镇 · ' + diff.name);
    return r;
  };

  // GM022 攻击定义（拳套 + 拳风 + 首领震地）
  Game.prototype._buildAttackDefs = function () {
    var base = this.cores.GM022.create_default_attack_defs();
    function byId(id) { for (var i = 0; i < base.length; i++) if (base[i].id === id) return deepCopy(base[i]); throw new Error('missing attack def ' + id); }
    var out = base.map(function (d) { return deepCopy(d); });
    var punch = byId('melee_slash_sector');
    punch.id = 'gauntlet_punch'; punch.name = '拳套直拳';
    punch.shape = { type: 'sector', radius: 62, angle_deg: 100 };
    punch.offset = { x: 14, y: 0 }; punch.lifetime_seconds = 0.2; punch.max_hits_per_target = 1;
    punch.tags = ['melee', 'hero']; out.push(punch);
    var slam = byId('aoe_circle');
    slam.id = 'boss_slam'; slam.name = '首领震地';
    slam.shape = { type: 'circle', radius: 74 }; slam.offset = { x: 0, y: 0 };
    slam.motion = { mode: 'static' }; slam.lifetime_seconds = 0.28; slam.max_hits_per_target = 1;
    slam.tags = ['aoe', 'boss']; out.push(slam);
    return out;
  };

  Game.prototype._log = function (tag, text) { this.run.lastMsg = { tag: tag, text: text, t: this.run.t }; };
  // 发一个音效 cue（名字与《暗潮地牢》audio.js 的 DEFS / ARPS 一致）
  Game.prototype._sfx = function (name) {
    if (!this.soundFn) return;
    try { this.soundFn(name); } catch (e) { }
  };

  // ---------- 词条/卡池过滤 ----------
  Game.prototype._affixPool = function (weaponKey, t, includeLate) {
    var rows = this._list('affixes'); var out = [];
    for (var i = 0; i < rows.length; i++) {
      var a = rows[i]; var key = shortId(a.id);
      if (isArr(a.only) && a.only.length && a.only.indexOf(weaponKey) < 0) continue;
      if (num(a.late, 0) > 0 && !includeLate && num(a.late, 0) > t) continue;
      out.push(key);
    }
    return out;
  };

  // ---------- 属性聚合（GM007 之外的「构筑数值层」） ----------
  Game.prototype._recalc = function (initial) {
    var r = this.run, self = this;
    var acc = {};   // stat → {add, pct, mul}
    function addMod(mods, mult) {
      if (!isArr(mods)) return;
      for (var i = 0; i < mods.length; i++) {
        var m = mods[i]; var st = m.stat; if (!st) continue;
        var b = acc[st]; if (!b) b = acc[st] = { add: 0, pct: 0, mul: 1 };
        var v = num(m.value, 0) * (mult === undefined ? 1 : mult);
        if (m.op === 'add') b.add += v;
        else if (m.op === 'pct') b.pct += v;
        else if (m.op === 'mul') {
          if (mult !== undefined && mult > 1) b.mul *= Math.pow(num(m.value, 1), mult);
          else b.mul *= num(m.value, 1);
        }
      }
    }
    var hero = r.hero; addMod(hero.mods, 1);
    // 局外成长（meta）
    var metaRows = this._list('meta');
    for (var mi = 0; mi < metaRows.length; mi++) {
      var mrow = metaRows[mi]; var mlv = this.metaLevel(shortId(mrow.id));
      if (mlv > 0 && isArr(mrow.modifiers)) addMod(mrow.modifiers, mlv);
    }
    // 武器词条
    var wdef = this._row('weapons', r.weapon.key);
    var affixPower = (r.weapon.key === 'pistol') ? 1.25 : 1;
    var affKeys = Object.keys(r.weapon.affixes);
    for (var ai = 0; ai < affKeys.length; ai++) {
      var arow = this._row('affixes', affKeys[ai]); if (!arow) continue;
      var lv = num(r.weapon.affixes[affKeys[ai]], 1);
      if (isArr(arow.only) && arow.only.length && arow.only.indexOf(r.weapon.key) < 0) continue;
      addMod(arow.modifiers, lv * affixPower);
    }
    // 遗物 + 套装
    var tagCount = {};
    for (var ri = 0; ri < r.relicList.length; ri++) {
      var rid = r.relicList[ri]; var rel = this._row('relics', rid); if (!rel) continue;
      addMod(rel.modifiers, 1);
      if (rel.tag) tagCount[rel.tag] = (tagCount[rel.tag] || 0) + 1;
    }
    r.setCounts = tagCount;
    var setRows = this._list('sets');
    for (var si = 0; si < setRows.length; si++) {
      var srow = setRows[si]; var tag = srow.tag; var cnt = tagCount[tag] || 0;
      if (cnt <= 0 || !isArr(srow.tiers)) continue;
      for (var ti = 0; ti < srow.tiers.length; ti++) {
        var tier = srow.tiers[ti];
        if (cnt >= num(tier.count, 99)) addMod(tier.modifiers, 1);
      }
    }
    // 天赋（perks）
    var pk = Object.keys(r.perks);
    for (var pi = 0; pi < pk.length; pi++) { var prow = this._row('perks', pk[pi]); if (prow) addMod(prow.modifiers, r.perks[pk[pi]]); }
    // 恩泽（boons）
    var bk = Object.keys(r.boons);
    for (var bi = 0; bi < bk.length; bi++) { var brow = this._row('boons', bk[bi]); if (brow) addMod(brow.modifiers, 1); }
    // 传说恩泽（当前武器）
    if (r.weapon.legend) { var lrow = this._row('boons', r.weapon.key); if (lrow && lrow.kind === 'legend') addMod(lrow.modifiers, 1); }
    // 红装（artifact）
    if (r.weapon.artifact) {
      var arow2 = this._row('artifacts', r.weapon.artifact);
      if (arow2) {
        addMod(arow2.modifiers, 1);
        if (isArr(arow2.initial_affixes)) {
          for (var ia = 0; ia < arow2.initial_affixes.length; ia++) {
            var iaf = arow2.initial_affixes[ia];
            var cur = num(r.weapon.affixes[iaf.id], 0);
            if (num(iaf.level, 1) > cur) r.weapon.affixes[iaf.id] = num(iaf.level, 1);
          }
        }
      }
    }
    // 契约（pacts）
    for (var qi = 0; qi < r.pacts.length; qi++) {
      var qrow = this._row('pacts', r.pacts[qi]); if (!qrow) continue;
      addMod(qrow.good_modifiers, 1); addMod(qrow.bad_modifiers, 1);
    }
    // 稀有卡（rare exalted / mythic）
    for (var xi = 0; xi < r.rares.length; xi++) { var xrow = this._row('rares', r.rares[xi]); if (xrow) addMod(xrow.modifiers, 1); }

    // 汇总
    var maxHpBase = num(this._cfg('player.maxHp', 100), 100);
    var speedBase = num(this._cfg('player.speed', 98), 98);
    var pickupBase = num(this._cfg('player.pickup', 62), 62);
    var bases = { maxHp: maxHpBase, speed: speedBase, pickup: pickupBase };
    for (var rk in RATIO_STATS) if (bases[rk] === undefined) bases[rk] = RATIO_STATS[rk];
    var S = {};
    var keys = {}; for (var k1 in bases) keys[k1] = 1; for (var k2 in acc) keys[k2] = 1;
    var FLATS = ['proj', 'pierce', 'cc', 'cm', 'ls', 'regen', 'cdr', 'explode', 'burn', 'bleed', 'frost', 'poison', 'rot', 'madness', 'chain', 'arc', 'bounce', 'homing', 'split', 'execute', 'retal', 'shadow', 'barrier', 'guard', 'deathPool', 'lava', 'chainBoom', 'smite', 'berserk', 'procMul', 'drain', 'dogs', 'dual', 'clone', 'halo', 'afterimage', 'wave', 'heavy', 'hpFix'];
    for (var f1 = 0; f1 < FLATS.length; f1++) keys[FLATS[f1]] = 1;
    for (var k in keys) {
      var b = acc[k] || { add: 0, pct: 0, mul: 1 };
      var baseV = bases[k] === undefined ? 0 : bases[k];
      S[k] = (baseV + b.add) * (1 + b.pct) * b.mul;
    }
    // 兜底修正
    S.maxHp = Math.max(1, Math.round(S.maxHp));
    if (S.hpFix > 0) S.maxHp = Math.round(S.hpFix);
    S.speed = Math.max(30, S.speed);
    S.dmg = Math.max(0.05, S.dmg);
    S.rate = Math.max(0.1, S.rate);
    S.area = Math.max(0.3, S.area);
    S.range = Math.max(0.3, S.range);
    S.regen = Math.max(0, S.regen);
    S.dmgTaken = Math.max(0.1, S.dmgTaken);
    S.enemySpd = Math.max(0.4, S.enemySpd);
    S.pickup = Math.max(10, S.pickup);
    S.lsCapMul = Math.max(0.1, S.lsCapMul);
    S.ls = Math.max(0, S.ls);
    S.cc = Math.max(0, S.cc); S.cm = Math.max(0, S.cm);
    S.proj = Math.max(0, Math.round(S.proj));
    S.pierce = Math.max(0, Math.round(S.pierce));
    S.cdr = clamp(S.cdr, 0, 0.75);
    ['bleed', 'frost', 'poison', 'rot', 'madness', 'burn', 'explode', 'chain', 'arc', 'bounce', 'homing', 'split', 'execute', 'berserk', 'procMul', 'drain', 'shadow', 'barrier', 'guard', 'deathPool', 'lava', 'chainBoom', 'smite', 'retal', 'dual', 'clone', 'halo', 'dogs', 'afterimage', 'wave', 'heavy'].forEach(function (kk) { if (S[kk] === undefined) S[kk] = 0; });

    // 武器复合数值
    var wAcc = { bleed: 0, frost: 0, poison: 0, rot: 0, madness: 0, burn: 0 };
    var traits = isArr(wdef.traits) ? wdef.traits : [];
    for (var t1 = 0; t1 < traits.length; t1++) {
      var tr = traits[t1];
      if (tr === 'burn') wAcc.burn += 0.15;
      else if (TRAIT_ACCUM[tr] !== undefined) wAcc[tr] += TRAIT_ACCUM[tr];
    }
    for (var st1 in wAcc) wAcc[st1] += (S[st1] || 0);
    var W = {
      key: r.weapon.key, name: wdef.name, behavior: wdef.behavior, level: r.weapon.level,
      dmg: num(wdef.damage, 1) * S.dmg,
      rate: num(wdef.fire_rate, 1) * S.rate,
      count: Math.max(1, Math.round(num(wdef.projectile_count, 1) + S.proj)),
      pierce: Math.round(S.pierce + (r.weapon.key === 'sniper' ? 3 : 0)),
      range: Math.max(30, num(wdef.range, 60) * S.range),
      pspeed: Math.max(40, num(wdef.projectile_speed, 300) * S.pspeed),
      cc: clamp(num(wdef.crit_chance, 0.05) + S.cc, 0, 1),
      cm: Math.max(1, num(wdef.crit_multiplier, 1.5) + S.cm),
      radius: Math.max(1.2, num(wdef.projectile_radius, 3)),
      knock: num(wdef.knockback, 10),
      color: wdef.color || '#ffd76a',
      accum: wAcc,
      area: S.area, heavy: S.heavy || 0
    };
    this.run.stats = S; this.run.W = W;
    // 生命同步
    var p = r.player;
    if (!initial) {
      var oldMax = p.maxHp, newMax = S.maxHp;
      var delta = newMax - oldMax;
      var cur = this.gm007 && this.gm007.hasUnit('hero') ? this.gm007.getUnitState('hero').hp : p.hp;
      var nhp = Math.min(newMax, cur + (delta > 0 ? delta : 0));
      nhp = Math.max(1, nhp);   // 血量保留小数：吸血/再生每次只回零点几，取整会把这点回复抹掉
      this._putHero(newMax, nhp);
    }
    p.maxHp = S.maxHp; p.speed = S.speed; p.radius = num(this._cfg('player.radius', 9), 9);
    if (this.gm007 && this.gm007.hasUnit('hero')) {
      this.gm007.setStats('hero', { crit_rate: Math.round(W.cc * 10000), crit_damage: Math.round(W.cm * 10000) });
    }
    return S;
  };

  // 重写 GM007 英雄单位（生命/暴击变化时）
  Game.prototype._putHero = function (maxHp, hp) {
    var c = this.gm007; if (!c) return;
    if (c.hasUnit('hero')) c.removeUnit('hero');
    maxHp = Math.max(1, Math.round(maxHp));
    hp = clamp(hp, 0, maxHp);   // 不取整：吸血 1.2%×十几点伤害=零点几，四舍五入回血永远归零（照《暗潮地牢》血量存浮点数）
    var W = this.run.W || { cc: 0.05, cm: 1.5 };
    c.addUnit('hero', {
      name: this.run.hero.name, team: 'player', max_hp: maxHp, hp: hp,
      attack: 1, defense: 0, crit_rate: Math.round((W.cc || 0.05) * 10000), crit_damage: Math.round((W.cm || 1.5) * 10000), dodge: 0,
      tags: ['hero'], meta: { hero: this.run.hero.id }
    });
    this.run.player.hp = hp; this.run.player.maxHp = maxHp;
  };
  Game.prototype._heroHp = function () { return this.gm007.getUnitState('hero').hp; };
  Game.prototype._healHero = function (amount) {
    if (!this.run || !this.run.player || this.run.player.hp <= 0 || amount <= 0) return 0;
    var cur = this._heroHp(); var max = this.run.player.maxHp;
    var after = Math.min(max, cur + amount);
    if (after > cur) { this._putHero(max, after); this.run.stats0.healed += (after - cur); return after - cur; }
    return 0;
  };

  // ---------- 开局后的每帧 ----------
  Game.prototype.setInput = function (mx, my) {
    if (!this.run) return;
    var p = this.run.player;
    var len = Math.sqrt(mx * mx + my * my);
    if (len > 1) { mx /= len; my /= len; }
    p.moveX = mx; p.moveY = my;
  };
  Game.prototype.pause = function (v) { if (this.run) this.run.paused = (v === undefined ? !this.run.paused : !!v); };
  Game.prototype.isPaused = function () { return !!(this.run && this.run.paused); };

  Game.prototype.tick = function (dt) {
    var r = this.run; if (!r) return;
    dt = clamp(num(dt, 0), 0, 0.05);
    if (this.phase !== 'running' || r.paused || r.pending || !r.player || r.player.hp <= 0) return;
    r.t += dt;
    if (this.muzzleSync) this.muzzleSync.tick(dt);
    this._movePlayer(dt);
    this._syncMuzzleActor();
    this._updateHeroAction(dt);
    this._updatePlayerPassive(dt);
    this._updateWeapon(dt);
    this._tickGm022(dt);
    this.gm007.drain_events();   // 清空 GM007 事件队列（之前没人消费，12 分钟长局 + 持续伤害词条会一直堆积把内存吃满）
    this._updateBullets(dt);
    this._updateWaves(dt);
    this._updateEBullets(dt);
    this._updateDogs(dt);
    this._updatePools(dt);
    this._updateEnemies(dt);
    this._updateDifficulty(dt);
    this._updateGems(dt);
    this._updateEvents(dt);
    this._director(dt);
    this._updateDpsMeter(dt);
    this._updateBuffs(dt);
    this._updateFx(dt);
    // GM 帧推进
    this.gm021.tick(dt);
    this.gm018.tick(dt);
    if (this.muzzleSync) this.muzzleSync.drainEvents();
    // 结算检查
    if (r.player.hp <= 0 && this.phase === 'running') this._endRun('lose');
  };

  Game.prototype._movePlayer = function (dt) {
    var r = this.run, p = r.player, S = r.stats;
    var mx = p.moveX, my = p.moveY;
    p.moving = Math.abs(mx) + Math.abs(my) > 0.05;
    if (p.moving) {
      var sp = S.speed;
      p.x = clamp(p.x + mx * sp * dt, 24, WORLD - 24);
      p.y = clamp(p.y + my * sp * dt, 24, WORLD - 24);
      if (Math.abs(mx) > 0.08) p.faceX = mx >= 0 ? 1 : -1;
      if (Math.abs(mx) > Math.abs(my)) p.faceDir = mx >= 0 ? 'right' : 'left';
      else p.faceDir = my >= 0 ? 'down' : 'up';
      // 熔岩足迹
      if (S.lava > 0) {
        r.buff.lavaT -= dt;
        if (r.buff.lavaT <= 0) {
          r.buff.lavaT = 0.22;
          r.pools.push({ kind: 'lava', x: p.x, y: p.y, r: 20 * (0.8 + 0.2 * S.area), t: 3, ttl: 3, dps: 1.2 * r.W.dmg, color: '#ff7a2e' });
        }
      }
    }
    if (p.iframes > 0) p.iframes -= dt;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.hitT > 0) p.hitT -= dt;
  };

  // 主角静态单帧（照《暗潮地牢》PLAYER_TILE 单帧画法）：不再切 walk / attack / hit 帧，神态固定 idle
  Game.prototype._updateHeroAction = function (dt) {
    var r = this.run;
    if (r.heroArt !== 'idle') { this.gm018.set_state('hero', 'idle', { force: true }); r.heroArt = 'idle'; }
  };

  Game.prototype._updatePlayerPassive = function (dt) {
    var r = this.run, S = r.stats, p = r.player, b = r.buff;
    // 自然回复 / 流失 / 护盾 / 再生
    r.regenAcc += S.regen * dt;
    if (r.regenAcc >= 0.25) { this._healHero(r.regenAcc); r.regenAcc = 0; }
    if (S.drain > 0) {
      r.drainAcc += S.drain * p.maxHp * dt;
      if (r.drainAcc >= 1) {
        var hp = this._heroHp(); var nhp = Math.max(1, hp - Math.floor(r.drainAcc));
        r.drainAcc = 0; if (nhp < hp) this._putHero(p.maxHp, nhp);
      }
    }
    // 吸血每秒上限窗口
    r.lsSec += dt;
    if (r.lsSec >= 1) { r.lsSec = 0; r.lsAcc = 0; }
    // 护盾发生器
    if (S.barrier > 0) {
      b.barrierCd -= dt;
      if (b.barrierCd <= 0) { b.barrierCd = 12 / Math.min(3, S.barrier); r.shield = Math.max(r.shield, Math.round(0.15 * p.maxHp)); }
    }
    // 守护之心：生命低于 30% 立刻获得 40% 护盾
    if (S.guard > 0) {
      b.guardCd -= dt;
      if (p.hp / p.maxHp < 0.3 && b.guardCd <= 0) { b.guardCd = 30 / Math.min(3, S.guard); r.shield = Math.max(r.shield, Math.round(0.4 * p.maxHp)); this._fxRing(p.x, p.y, 46, '#ffe08a', 0.4); }
    }
    // 圣环：每 8 秒扩散光环
    if (S.halo > 0) {
      b.haloCd -= dt;
      if (b.haloCd <= 0 && r.enemies.length) {
        b.haloCd = 8;
        this._fxRing(p.x, p.y, 130, '#fff3b0', 0.6);
        var self = this;
        r.enemies.slice().forEach(function (e) {
          if (!e.alive) return;
          if (dist(e.x, e.y, p.x, p.y) > 120 + e.radius) return;
          if (e.kind === 'normal') { self._killInstant(e, '圣环'); }
          else if (e.kind === 'elite' || e.kind === 'special') { self._heroHitEnemy(e, e.maxHp * 0.25, { noCrit: true, source: 'halo' }); }
          else { self._heroHitEnemy(e, e.maxHp * 0.2, { noCrit: true, source: 'halo' }); }
        });
      }
    }
    // 幽影镜 / 影子
    if (S.shadow > 0) {
      b.shadowCd -= dt;
      if (b.shadowCd <= 0) { b.shadowCd = 9; b.shadowT = 3.5; this._log('幽影镜', '影子现身，3.5 秒全力开火'); }
      if (b.shadowT > 0) b.shadowT -= dt;
    }
    // 天罚：每 4 秒雷击 1+2*(smite-1) 个随机敌人
    if (S.smite > 0) {
      b.smiteCd -= dt;
      if (b.smiteCd <= 0 && r.enemies.length) {
        b.smiteCd = 4;
        var n = 1 + 2 * Math.max(0, Math.round(S.smite) - 1);
        var list = r.enemies.filter(function (e) { return e.alive; });
        for (var i = 0; i < n && list.length; i++) {
          var idx = Math.floor(this.rng() * list.length) % list.length;
          var e2 = list.splice(idx, 1)[0]; if (!e2) break;
          r.fx.push({ type: 'bolt', x: e2.x, y: e2.y - 10, ttl: 0.22, t: 0, color: '#8fd3ff' });
          this._heroHitEnemy(e2, 3 * r.W.dmg, { noCrit: false, source: 'smite' });
          this._applyAccum(e2, r.W.accum, r.W.dmg);
        }
      }
    }
    // 主动性道具计时
    if (r.active) { if (r.active.timer > 0) r.active.timer = Math.max(0, r.active.timer - dt); }
  };

  Game.prototype._updateBuffs = function (dt) {
    var b = this.run.buff;
    if (b.frenzyT > 0) b.frenzyT -= dt;
    if (b.invulnT > 0) { b.invulnT -= dt; this.run.player.invuln = Math.max(this.run.player.invuln, b.invulnT); }
  };

  // ---------- 武器：开火 / 各行为 ----------
  Game.prototype._nearestEnemy = function (x, y, maxD, exclude) {
    var best = null, bd = maxD === undefined ? 1e9 : maxD;
    var list = this.run.enemies;
    for (var i = 0; i < list.length; i++) {
      var e = list[i]; if (!e.alive) continue; if (exclude && exclude[e.id]) continue;
      var d = dist(x, y, e.x, e.y) - e.radius;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };

  Game.prototype._updateWeapon = function (dt) {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    var key = W.key;
    var rate = W.rate * (r.buff.frenzyT > 0 ? 2 : 1);
    // 光环类持续武器
    if (W.behavior === 'sweep') { this._updateAxes(dt, rate); return; }
    if (W.behavior === 'beam') { this._updateBeam(dt, rate); return; }
    // 冷却式武器
    r.weaponCd -= dt;
    if (r.weaponCd > 0) return;
    // 开火需要目标（范围外空放也开火，保持手感）
    if (W.behavior === 'cone') { r.weaponCd = 1 / (rate * (1 + 0.5 * W.heavy)); this._fireCone(); return; }
    if (W.behavior === 'chain') { r.weaponCd = 1 / (rate * (1 + 0.5 * W.heavy)); this._fireChain(); return; }
    if (W.behavior === 'summon') { r.weaponCd = 1 / rate; this._fireHounds(); return; }
    if (W.behavior === 'melee') { r.weaponCd = (1 / rate) * (1 + 0.5 * W.heavy); this._fireGauntlet(); return; }
    r.weaponCd = 1 / rate;
    this._fireBullets();
  };

  Game.prototype._shooters = function () {
    var r = this.run, S = r.stats, p = r.player;
    var list = [{ id: 'hero', dx: 0, dy: 0, mult: 1 }];
    if (S.dual > 0) list.push({ id: 'hero_dual', dx: -12 * p.faceX, dy: 10, mult: 0.85 });
    if (S.clone > 0) list.push({ id: 'hero_clone', dx: -26 * p.faceX, dy: -8, mult: 0.6 });
    if (r.buff.shadowT > 0) list.push({ id: 'hero_shadow', dx: 30 * p.faceX, dy: 14, mult: 1 });
    return list;
  };

  // 作用｜初始化 GM056 枪口标准核心：登记 12 把武器（手位/枪口偏移来自配置表）并绑定主角 ｜ 输入｜无（读 this.cores.GM056 / this._list('weapons')） ｜ 输出｜无
  Game.prototype._initMuzzle = function () {
    var G = this.cores.GM056;
    if (!G || typeof G.createMuzzleSync !== 'function') throw new Error('缺少 GM056 枪口标准核心');
    var ms = G.createMuzzleSync({ flash_duration: 0.07, recoil_px: 3.0, flip_y_left: true, near_clamp_clearance: 4.0, max_pellets: 128 }, false);
    for (var i = 0; i < MUZZLE_WEAPONS.length; i++) {
      var spec = MUZZLE_WEAPONS[i];
      var row = this._row('weapons', spec.id);
      var res = ms.registerWeapon({ id: spec.id, name: spec.name, hand: MUZZLE_HAND, muzzles: spec.muzzles, color: spec.color || (row && row.color) || '#ffd76a' });
      if (!res || res.ok === false) throw new Error('GM056 武器登记失败：' + spec.id + ' ' + (res && res.reason));
    }
    var p = this.run.player, W = this.run.W;
    var ar = ms.setActor('hero', { x: p.x, y: p.y, facing: p.faceX, weapon_id: W.key });
    if (!ar || ar.ok === false) throw new Error('GM056 主角绑定失败：' + (ar && ar.reason));
    this.muzzleSync = ms;
  };

  // 作用｜把主角/射击分身的位置、朝向、当前武器同步给 GM056（只在变化时更新） ｜ 输入｜actorId, x, y ｜ 输出｜无
  Game.prototype._syncMuzzleActorAt = function (actorId, x, y) {
    if (!this.muzzleSync) return;
    var r = this.run, p = r.player, W = r.W;
    var facing = p.faceX < 0 ? -1 : 1;
    var v = this.muzzleSync.getView(actorId);
    if (!v || v.ok === false) {
      var res = this.muzzleSync.setActor(actorId, { x: x, y: y, facing: facing, weapon_id: W.key });
      if (!res || res.ok === false) throw new Error('GM056 绑定失败：' + actorId + ' ' + (res && res.reason));
      return;
    }
    if (v.x !== x || v.y !== y) this.muzzleSync.moveActor(actorId, x, y);
    if (v.facing !== facing) this.muzzleSync.setFacing(actorId, facing);
    if (v.weapon_id !== W.key) this.muzzleSync.equip(actorId, W.key);
  };
  Game.prototype._syncMuzzleActor = function () {
    if (!this.muzzleSync || !this.run || !this.run.player) return;
    var p = this.run.player;
    this._syncMuzzleActorAt('hero', p.x, p.y);
  };
  Game.prototype._syncShooterActor = function (sh) {
    var p = this.run.player;
    this._syncMuzzleActorAt(sh.id, p.x + sh.dx, p.y + sh.dy);
  };
  // 作用｜借 GM056 fire() 触发标准枪口火光/瞄准角（用于拳套、喷火等非投射物武器，不消费返回子弹） ｜ 输入｜angleRad ｜ 输出｜无
  Game.prototype._muzzleFlash = function (angleRad) {
    if (!this.muzzleSync) return;
    this._syncMuzzleActor();
    this.muzzleSync.fire('hero', { angle: angleRad, pellets: 1, spread_deg: 0, speed: 0, near_clamp: false, turn: true });
  };

  Game.prototype._fireBullets = function () {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    var shooters = this._shooters();
    var maxB = num(this._cfg('perf.maxBullets', 600), 600);
    var n = W.count, step = 7.5, spread = 0;
    if (W.key === 'shotgun') { step = Math.min(16, 8 + 1.2 * n); spread = Math.min(150, step * (n - 1)); }
    else if (n > 1) spread = Math.min(90, step * (n - 1));
    for (var si = 0; si < shooters.length; si++) {
      var sh = shooters[si];
      // 瞄准沿用主角/分身中心找最近敌人；子弹出生点、贴脸截取、枪口角全部交给 GM056 fire()
      var center = { x: p.x + sh.dx, y: p.y + sh.dy };
      var tgt = this._nearestEnemy(center.x, center.y, W.range * 1.35);
      var baseAng = tgt ? angleTo(center.x, center.y, tgt.x, tgt.y) : (p.faceDir === 'left' ? 180 : p.faceDir === 'right' ? 0 : p.faceDir === 'up' ? 270 : 90);
      this._syncShooterActor(sh);
      var opts = { angle: rad(baseAng), pellets: n, spread_deg: spread, speed: W.pspeed, near_clamp: true, turn: true };
      if (tgt) opts.target = { x: tgt.x, y: tgt.y, radius: tgt.radius };
      var shot = this.muzzleSync.fire(sh.id, opts);
      if (!shot || shot.ok === false) continue;
      for (var i = 0; i < shot.bullets.length; i++) {
        if (r.bullets.length >= maxB) break;
        var b = shot.bullets[i];
        var dmg = W.dmg * sh.mult;
        r.bullets.push({
          x: b.x, y: b.y, vx: b.vx, vy: b.vy,
          r: W.radius, dmg: dmg, pierce: W.pierce, life: W.range / W.pspeed, hit: {},
          pierceDecay: W.key === 'sniper' ? 0 : 0.9,
          bounce: Math.round(S.bounce), split: Math.round(S.split), homing: S.homing,
          explode: S.explode + (W.key === 'staff' ? 0.7 : 0), explodeR: (W.key === 'staff' ? 46 : 38) * S.area,
          color: W.color, kind: W.key, arcT: 0.2, knock: W.knock, dead: false
        });
      }
    }
    this._sfx('shoot');
  };

  // 喷火枪：扇形持续灼烧
  Game.prototype._fireCone = function () {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    var tgt = this._nearestEnemy(p.x, p.y, W.range * 1.4);
    var ang = tgt ? angleTo(p.x, p.y, tgt.x, tgt.y) : (p.faceDir === 'left' ? 180 : p.faceDir === 'right' ? 0 : p.faceDir === 'up' ? 270 : 90);
    var a = rad(ang), half = 34 * S.cone, range = W.range * 1.05;
    this._muzzleFlash(a);
    var bm = this.muzzleSync.beam('hero', { range: range, angle: a, turn: true });
    if (!bm || bm.ok === false) return;
    r.flame = { ang: ang, half: half, range: range, ttl: 0.12, t: 0, ox: bm.origin.x, oy: bm.origin.y };
    this._sfx('flame');
    for (var i = 0; i < r.enemies.length; i++) {
      var e = r.enemies[i]; if (!e.alive) continue;
      var d = dist(p.x, p.y, e.x, e.y); if (d - e.radius > range) continue;
      var ea = angleTo(p.x, p.y, e.x, e.y);
      var diff = Math.abs(((ea - ang + 540) % 360) - 180);
      if (diff > half + 4) continue;
      this._heroHitEnemy(e, W.dmg, { source: 'flame' });
      this._applyAccum(e, W.accum, W.dmg);
    }
  };

  // 雷神之锤：命中最近 + 连锁跳跃
  Game.prototype._fireChain = function () {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    var used = {}; var bolts = 0;
    for (var k = 0; k < W.count; k++) {
      var first = this._nearestEnemy(p.x, p.y, W.range, used); if (!first) break;
      used[first.id] = 1;
      if (k === 0) { this._syncMuzzleActor(); this.muzzleSync.setAim('hero', { angle: rad(angleTo(p.x, p.y, first.x, first.y)) }); }
      var fx = { type: 'chain', pts: [{ x: p.x, y: p.y - 8 }, { x: first.x, y: first.y - 8 }], ttl: 0.22, t: 0, color: '#bfe6ff' };
      r.fx.push(fx);
      this._heroHitEnemy(first, W.dmg, { source: 'hammer' });
      this._applyAccum(first, W.accum, W.dmg);
      var jumps = Math.round(1 + S.chain);
      var cur = first, dmg = W.dmg;
      for (var j = 0; j < jumps; j++) {
        var nxt = this._nearestEnemy(cur.x, cur.y, 130 + 12 * S.area, used); if (!nxt) break;
        used[nxt.id] = 1; dmg *= 0.9;
        fx.pts.push({ x: nxt.x, y: nxt.y - 8 });
        this._heroHitEnemy(nxt, dmg, { source: 'hammer_chain' });
        this._applyAccum(nxt, W.accum, W.dmg);
        cur = nxt;
      }
      bolts++;
    }
    if (bolts === 0) return;
    this._sfx('zap');
  };

  // 旋风战斧：绕身旋转 + 冷却命中
  Game.prototype._updateAxes = function (dt, rate) {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    r.axeAng = (r.axeAng + dt * 2.5 * rate) % (PI * 2);
    var n = W.count, radOrbit = 48 * S.orbitR;
    for (var i = 0; i < r.enemies.length; i++) {
      var e = r.enemies[i]; if (!e.alive) continue;
      var d = dist(p.x, p.y, e.x, e.y);
      if (d > radOrbit + 44 + e.radius || d < radOrbit - 44 - e.radius) continue;
      var ea = Math.atan2(e.y - p.y, e.x - p.x);
      for (var k = 0; k < n; k++) {
        var aa = r.axeAng + k * PI * 2 / n;
        var da = Math.abs(((ea - aa + PI * 3) % (PI * 2)) - PI);
        // 斧刃到斧柄整段：距离在 [radOrbit-16, radOrbit+26] 且角度近似
        if (da < 0.42 + e.radius / Math.max(20, d)) {
          var ck = e.id + '|axe';
          if ((e.hitCds[ck] || 0) > r.t) break;
          e.hitCds[ck] = r.t + 0.42;
          this._heroHitEnemy(e, W.dmg, { source: 'axes' });
          this._applyAccum(e, W.accum, W.dmg);
          this._sfx('swish');
          // 扫开（按几率击退）
          this._tryKnockback(e, Math.cos(ea), Math.sin(ea), W.knock);
          break;
        }
      }
    }
  };

  // 直线激光：持续照射一条线
  Game.prototype._updateBeam = function (dt, rate) {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    var tgt = this._nearestEnemy(p.x, p.y, W.range * 1.5);
    var ang = tgt ? angleTo(p.x, p.y, tgt.x, tgt.y) : (p.faceDir === 'left' ? 180 : p.faceDir === 'right' ? 0 : p.faceDir === 'up' ? 270 : 90);
    var width = 9 * S.area;
    var len = W.range * 1.15;
    var a = rad(ang);
    this._syncMuzzleActor();
    var bm = this.muzzleSync.beam('hero', { range: len, angle: a, turn: true });
    if (!bm || bm.ok === false) return;
    var ex = bm.end.x, ey = bm.end.y;
    r.beam = { x1: bm.origin.x, y1: bm.origin.y, x2: ex, y2: ey, w: width, ttl: 0.05 };
    // 每秒结算：rate 次 × 单次伤害（这里按 0.1s 一跳）
    r.beamT -= dt;
    if (r.beamT > 0) return;
    r.beamT = 0.1;
    this._sfx('zap');
    var dmg = W.dmg * Math.max(0.5, rate * 0.1);
    for (var i = 0; i < r.enemies.length; i++) {
      var e = r.enemies[i]; if (!e.alive) continue;
      // 点到线段距离（判定仍从主角中心沿瞄准线算，贴脸目标也照得到；光束画面则从枪口画起）
      var vx = ex - p.x, vy = ey - p.y; var wx = e.x - p.x, wy = e.y - p.y;
      var L2 = vx * vx + vy * vy || 1; var t = clamp((wx * vx + wy * vy) / L2, 0, 1);
      var cx = p.x + vx * t, cy = p.y + vy * t;
      if (dist(e.x, e.y, cx, cy) <= width + e.radius) {
        this._heroHitEnemy(e, dmg, { source: 'beam' });
        this._applyAccum(e, W.accum, W.dmg);
      }
    }
  };

  // 驯犬哨：召唤猎犬追咬
  Game.prototype._fireHounds = function () {
    var r = this.run, W = r.W, S = r.stats, p = r.player;
    var ht = this._nearestEnemy(p.x, p.y, 480);
    var aimAng = ht ? angleTo(p.x, p.y, ht.x, ht.y) : (p.faceDir === 'left' ? 180 : p.faceDir === 'right' ? 0 : p.faceDir === 'up' ? 270 : 90);
    this._syncMuzzleActor();
    this.muzzleSync.setAim('hero', { angle: rad(aimAng) });
    this._sfx('ding');
    var want = Math.min(12, W.count + Math.round(S.dogs));
    while (r.dogs.length < want) {
      var a = this.rng() * PI * 2;
      r.dogs.push({ x: r.player.x + Math.cos(a) * 26, y: r.player.y + Math.sin(a) * 26, cd: 0.3, face: 1 });
    }
  };
  Game.prototype._updateDogs = function (dt) {
    var r = this.run, W = r.W, S = r.stats, p = r.player;
    for (var i = 0; i < r.dogs.length; i++) {
      var d = r.dogs[i]; d.cd -= dt;
      var tgt = this._nearestEnemy(d.x, d.y, 420);
      var tx, ty, stopD;
      if (tgt) { tx = tgt.x; ty = tgt.y; stopD = tgt.radius + 12; } else { tx = p.x + (i % 2 ? 26 : -26); ty = p.y + 16; stopD = 6; }
      var dx = tx - d.x, dy = ty - d.y, dd = Math.sqrt(dx * dx + dy * dy) || 1;
      if (Math.abs(dx) > 2) d.face = dx > 0 ? 1 : -1;
      if (dd > stopD) { var sp = 210 + 40 * Math.min(1, S.speed / 120); d.x += dx / dd * sp * dt; d.y += dy / dd * sp * dt; }
      if (tgt && dd <= tgt.radius + 22 && d.cd <= 0) {
        d.cd = 1 / Math.max(0.5, W.rate);
        this._heroHitEnemy(tgt, W.dmg * 0.55, { source: 'hound' });   // 每只犬按咬击间隔输出
        this._applyAccum(tgt, W.accum, W.dmg);
      }
    }
  };

  // 拳套：GM022 判定 + 残影 / 罡气 / 重击
  Game.prototype._fireGauntlet = function () {
    var r = this.run, W = r.W, p = r.player, S = r.stats;
    var tgt = this._nearestEnemy(p.x, p.y, W.range * 1.6 + 30);
    var ang = tgt ? angleTo(p.x, p.y, tgt.x, tgt.y) : (p.faceDir === 'left' ? 180 : p.faceDir === 'right' ? 0 : p.faceDir === 'up' ? 270 : 90);
    this._muzzleFlash(rad(ang));
    this._sfx('swish');
    var dmg = W.dmg * (1 + 1.5 * W.heavy) * (1 + 0.18 * Math.max(0, Math.round(S.wave) - 3));
    var res = this.gm022.start_attack({
      def_id: 'gauntlet_punch', source: { id: 'hero', x: p.x, y: p.y, team: 'hero', direction_deg: ang },
      position: { x: p.x, y: p.y }, direction_deg: ang,
      payload: { damage_pool: { physical: dmg, magical: 0, true: 0 }, weapon_id: 'gauntlet', source_kind: 'punch' }
    });
    if (res && res.ok === false) this._log('GM022', '出拳失败：' + res.error);
    r.fx.push({ type: 'slash', x: p.x, y: p.y - 8, ang: ang, r: 58 * (1 + 0.25 * W.heavy), ttl: 0.18, t: 0, color: '#ffb27a' });
    // 残影：额外追击附近敌人
    var extra = Math.round(S.afterimage);
    if (extra > 0) {
      var used = {}; if (tgt) used[tgt.id] = 1;
      for (var i = 0; i < extra; i++) {
        var e = this._nearestEnemy(p.x, p.y, W.range * 1.6 + 60, used); if (!e) break;
        used[e.id] = 1;
        r.fx.push({ type: 'slash', x: p.x, y: p.y - 8, ang: angleTo(p.x, p.y, e.x, e.y), r: 50, ttl: 0.16, t: 0, color: '#ffd9b8' });
        this._heroHitEnemy(e, W.dmg * 0.6, { source: 'afterimage' });
        this._applyAccum(e, W.accum, W.dmg);
      }
    }
    // 罡气：向前扩散的波，命中后再传
    var waves = Math.round(S.wave);
    if (waves > 0) {
      var a = rad(ang);
      r.waves.push({ x: p.x, y: p.y, vx: Math.cos(a) * 340, vy: Math.sin(a) * 340, r: 26 * S.area, dmg: dmg * 0.8, life: 0.9, hits: 0, maxHits: 2 + waves, hit: {}, color: '#ffe0a8', knock: 26 });
    }
  };

  Game.prototype._updateWaves = function (dt) {
    var r = this.run;
    for (var i = r.waves.length - 1; i >= 0; i--) {
      var w = r.waves[i]; w.x += w.vx * dt; w.y += w.vy * dt; w.life -= dt;
      if (w.life <= 0) { r.waves.splice(i, 1); continue; }
      for (var j = 0; j < r.enemies.length; j++) {
        var e = r.enemies[j]; if (!e.alive || w.hit[e.id]) continue;
        if (dist(w.x, w.y, e.x, e.y) <= w.r + e.radius) {
          w.hit[e.id] = 1; w.hits++;
          this._heroHitEnemy(e, w.dmg, { source: 'wave' });
          this._applyAccum(e, r.W.accum, r.W.dmg);
          this._tryKnockback(e, w.vx, w.vy, w.knock);
          if (w.hits >= w.maxHits) { r.waves.splice(i, 1); break; }
        }
      }
    }
  };

  // ---------- GM022 判定 tick（拳套命中 → GM007 结算） ----------
  Game.prototype._gm022Targets = function () {
    var r = this.run, list = [];
    for (var i = 0; i < r.enemies.length; i++) {
      var e = r.enemies[i]; if (!e.alive) continue;
      list.push({ id: e.id, team: 'enemy', x: e.x, y: e.y, alive: true, hp: e.hp, hurtboxes: [{ id: 'body', type: 'circle', radius: e.radius + 4 }] });
    }
    return list;
  };
  Game.prototype._tickGm022 = function (dt) {
    var hits = this.gm022.tick(dt, this._gm022Targets());
    this.gm022.drain_events();
    if (!isArr(hits) || !hits.length) return;
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i]; var payload = h.payload || {}; var pool = payload.damage_pool || {};
      var raw = num(pool.physical, 0) + num(pool.magical, 0) + num(pool['true'], 0);
      if (raw <= 0) continue;
      var e = this._enemyById(h.target_id); if (!e || !e.alive) continue;
      this._heroHitEnemy(e, raw, { source: payload.source_kind || 'gm022' });
      this._applyAccum(e, this.run.W.accum, this.run.W.dmg);
    }
  };
  Game.prototype._enemyById = function (id) { var l = this.run.enemies; for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; };

  // ---------- 子弹 ----------
  Game.prototype._updateBullets = function (dt) {
    var r = this.run, W = r.W, S = r.stats;
    var maxB = num(this._cfg('perf.maxBullets', 600), 600);
    for (var i = r.bullets.length - 1; i >= 0; i--) {
      var b = r.bullets[i];
      if (b.dead) { r.bullets.splice(i, 1); continue; }
      // 追踪
      if (b.homing > 0) {
        var ht = this._nearestEnemy(b.x, b.y, 240);
        if (ht) {
          var want = angleTo(b.x, b.y, ht.x, ht.y);
          var cur = Math.atan2(b.vy, b.vx) * 180 / PI; cur = (cur % 360 + 360) % 360;
          var dd = ((want - cur + 540) % 360) - 180;
          var turn = Math.min(Math.abs(dd), 5.5 * (1 + 0.5 * b.homing)) * Math.sign(dd);
          var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
          var na = rad(cur + turn);
          b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp;
        }
      }
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.x < -30 || b.y < -30 || b.x > WORLD + 30 || b.y > WORLD + 30) { r.bullets.splice(i, 1); continue; }
      // 电弧（闪电枪/电弧词条）：飞行中周期性电附近敌人
      if (W.key === 'tesla' || S.arc > 0) {
        b.arcT -= dt;
        if (b.arcT <= 0) {
          b.arcT = 0.28;
          var arcN = 1 + Math.round(S.arc) + (W.key === 'tesla' ? 1 : 0);
          var src = b, usedA = {};
          for (var an = 0; an < arcN; an++) {
            var at = this._nearestEnemy(src.x, src.y, 92, usedA); if (!at) break;
            usedA[at.id] = 1;
            r.fx.push({ type: 'chain', pts: [{ x: src.x, y: src.y }, { x: at.x, y: at.y - 8 }], ttl: 0.14, t: 0, color: '#a8ecff' });
            this._heroHitEnemy(at, b.dmg * 0.4, { source: 'arc', noCrit: true });
            src = at;
          }
        }
      }
      // 命中检测
      var list = r.enemies;
      for (var j = 0; j < list.length; j++) {
        var e = list[j]; if (!e.alive || b.hit[e.id]) continue;
        var rr = e.radius + b.r + 5;
        if (dist(b.x, b.y, e.x, e.y) > rr) continue;
        b.hit[e.id] = 1;
        var applyDmg = b.dmg;
        this._heroHitEnemy(e, applyDmg, { source: b.kind || 'bullet', knock: { x: b.vx, y: b.vy, k: b.knock } });
        this._applyAccum(e, W.accum, W.dmg);
        // 命中后效果
        if (b.explode > 0 && this.rng() < Math.min(1, b.explode)) this._explode(e.x, e.y, b.explodeR || 40 * S.area, b.dmg * 0.6, e.id);
        if (b.split > 0) {
          var ba = Math.atan2(b.vy, b.vx);
          for (var s = 0; s < 2 && r.bullets.length < maxB; s++) {
            var sa = ba + (s === 0 ? 0.45 : -0.45);
            r.bullets.push({ x: b.x, y: b.y, vx: Math.cos(sa) * 380, vy: Math.sin(sa) * 380, r: b.r, dmg: b.dmg * 0.32, pierce: 0, life: 0.3, hit: {}, bounce: 0, split: 0, homing: 0, explode: 0, explodeR: 0, color: b.color, kind: b.kind, arcT: 9, knock: 4, dead: false, isFrag: true });
          }
        }
        // 穿透 / 弹射 / 消失
        if (b.pierce > 0) { b.pierce--; b.dmg *= b.pierceDecay || 0.9; continue; }
        if (b.bounce > 0) {
          var nb = this._nearestEnemy(b.x, b.y, 220, b.hit);
          if (nb) {
            b.bounce--; b.dmg *= 0.5;
            var ang2 = rad(angleTo(b.x, b.y, nb.x, nb.y));
            var sp2 = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || 400;
            b.vx = Math.cos(ang2) * sp2; b.vy = Math.sin(ang2) * sp2; b.life = Math.max(b.life, 0.35);
            continue;
          }
        }
        b.dead = true; break;
      }
    }
  };

  Game.prototype._explode = function (x, y, radius, dmg, skipId) {
    var r = this.run;
    this._sfx('pop');
    r.fx.push({ type: 'ring', x: x, y: y, r: radius, ttl: 0.25, t: 0, color: '#ffb46b' });
    for (var i = 0; i < r.enemies.length; i++) {
      var e = r.enemies[i]; if (!e.alive || e.id === skipId) continue;
      if (dist(x, y, e.x, e.y) <= radius + e.radius) this._heroHitEnemy(e, dmg, { source: 'explode', noCrit: true });
    }
  };

  Game.prototype._updateEBullets = function (dt) {
    var r = this.run, p = r.player;
    for (var i = r.ebullets.length - 1; i >= 0; i--) {
      var b = r.ebullets[i]; b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || b.x < -20 || b.y < -20 || b.x > WORLD + 20 || b.y > WORLD + 20) { r.ebullets.splice(i, 1); continue; }
      if (dist(b.x, b.y, p.x, p.y) <= b.r + p.radius + 2) {
        this._damagePlayer(b.dmg, { source: 'ebullet' });
        r.ebullets.splice(i, 1);
      }
    }
  };

  // ---------- 地面持续区域（腐蚀之地 / 岩浆） ----------
  Game.prototype._updatePools = function (dt) {
    var r = this.run, W = r.W;
    var durCfg = this._statusDurCfg();
    for (var i = r.pools.length - 1; i >= 0; i--) {
      var pl = r.pools[i]; pl.t -= dt; if (pl.t <= 0) { r.pools.splice(i, 1); continue; }
      pl.tick = (pl.tick || 0) - dt;
      if (pl.tick > 0) continue;
      pl.tick = 0.25;
      var dmg = pl.dps * 0.25;
      for (var j = 0; j < r.enemies.length; j++) {
        var e = r.enemies[j]; if (!e.alive) continue;
        if (dist(pl.x, pl.y, e.x, e.y) <= pl.r + e.radius) {
          this._heroHitEnemy(e, dmg, { source: 'pool', noCrit: true });
          if (pl.kind === 'deathPool') e.slowT = durCfg.deathPoolSlow;
        }
      }
    }
  };

  // ---------- 敌人 ----------
  // 实测均伤（对标《暗潮地牢》rating.js 的 O 群体均伤 / S 单体均伤）：
  // 作用｜每秒折算 dps 做指数平滑（0.72/0.28）：O 只在确有怪在武器作用半径内的秒计入，SB 在对精英/Boss 时计入
  // 输入｜dt 本帧秒数 ｜ 输出｜无（写入 run.dpsMeter）
  Game.prototype._updateDpsMeter = function (dt) {
    var r = this.run, m = r.dpsMeter, p = r.player; if (!m) return;
    m.sec += dt;
    var reach = Math.max(120, (r.W && r.W.range) || 120) + 40, near = 0, big = false;
    for (var i = 0; i < r.enemies.length; i++) {
      var e = r.enemies[i]; if (!e.alive) continue;
      var inReach = dist(e.x, e.y, p.x, p.y) <= reach + e.radius;
      if (inReach) { near++; if (e.isBoss || e.isElite || e.isSpecial) big = true; }
    }
    if (near >= 1) m.eng += dt;
    if (big) m.big += dt;
    if (m.sec >= 1) {
      if (m.eng >= 0.6) { var v = m.acc / m.sec; m.O = m.O * 0.72 + v * 0.28; }
      // SB 只在「精英/Boss 在作用半径内 且 这一秒真的打到它」时取样：按“打它的时间”折算 dps，没打到就不动（不衰减）
      if (m.big >= 0.3 && m.accBig > 0) { var vb = m.accBig / Math.max(0.3, m.big); m.SB = m.SB > 0 ? m.SB * 0.75 + vb * 0.25 : vb; }
      m.acc = 0; m.accBig = 0; m.sec = 0; m.eng = 0; m.big = 0;
    }
  };
  // 玩家生存折算 K / 怪物移速倍率：统一调用 GM059 spawn.director 标准核心
  // 作用｜把本局玩家属性整理成 GM059.heroK 输入 ｜ 输入｜无 ｜ 输出｜K 值（基准 K_REF=10）
  Game.prototype._heroK = function () {
    var r = this.run, S = r.stats;
    return r.dir.heroK({
      maxHp: S.maxHp, regen: S.regen, healMul: S.healMul || 1, barrier: S.barrier, guard: S.guard,
      speed: S.speed, dmgTaken: S.dmgTaken, t: r.t, enemySpd: S.enemySpd || 1
    });
  };
  // 作用｜读取 GM059 的怪物移速时间倍率 ｜ 输入｜t 秒 ｜ 输出｜倍率
  Game.prototype._monsterSpeedAt = function (t) {
    return this.run.dir.monsterSpeedAt(t);
  };
  // 作用｜满血动态难度：每 config difficulty.fullHp.every 秒检测一次，玩家满血时叠一层，后续新生成怪血/速度/攻击按系数连乘，远程怪对玩家伤害累计 +rangedDmg ｜ 输入｜dt 本帧秒数 ｜ 输出｜无（写入 run.diffDyn）
  Game.prototype._updateDifficulty = function (dt) {
    var r = this.run, p = r.player, d = r.diffDyn; if (!d) return;
    var cfg = this._dynDiffCfg();
    d.timer -= dt;
    while (d.timer <= 0) {
      d.timer += cfg.every;
      if (p.hp <= 0 || p.hp < p.maxHp - 1e-6) continue;   // 当前人物必须满血才叠难度
      d.stacks++;
      d.hpMul *= cfg.hp;
      d.speedMul *= cfg.speed;
      d.attackMul *= cfg.attack;
      d.rangedDmgAdd += cfg.rangedDmg;
    }
  };
  // 导演初始状态：交给 GM059 spawn.director 标准核心（随机数消耗顺序：phases → nextSurge → eliteT）
  Game.prototype._newDirector = function () {
    return GM059Core.createDirector({ rng: this.rng, config: this._cfg.bind(this) });
  };
  // 爽感窗口 / 追赶延迟：统一转交 GM059 标准核心
  Game.prototype._dirAddRelief = function (kind, gain) {
    var r = this.run, D = r && r.dir; if (!D) return;
    return D.addRelief(kind, gain);
  };
  Game.prototype._dirAddLag = function (kind, gain) {
    var r = this.run, D = r && r.dir; if (!D) return;
    return D.addLag(kind, gain);
  };
  Game.prototype._dirLagNow = function () {
    return this.run.dir.lagNow();
  };
  Game.prototype._dirReliefNow = function () {
    return this.run.dir.reliefNow();
  };
  Game.prototype._spawnEnemy = function (key, x, y, opts) {
    opts = opts || {};
    var r = this.run, def = this._row('monsters', key); if (!def) return null;
    var t = r.t;
    var d = r.diff.d || 0;
    // 血量 / 伤害照《暗潮地牢》导演口径：
    //   普通怪 hp = h × 表倍率；精英·Boss hp = S × hpSec × (1+d)；伤害 = a × 表倍率 / dmgNorm
    var D = r.dir, out = D && D.out;
    var dmgNorm = out ? Math.max(1e-6, out.dmgNorm) : 1;
    var dyn = r.diffDyn || { hpMul: 1, speedMul: 1, attackMul: 1 };
    var maxHp;
    if (def.hp_mode === 'seconds') maxHp = (D && D.S > 0 ? D.S : 30) * num(def.hp_sec, 4) * (1 + d);
    else maxHp = (out ? out.h : 10) * num(def.hp, 1);
    maxHp = Math.max(3, Math.round(maxHp * (opts.hpMul || 1) * dyn.hpMul));
    var dmg = ((out ? out.a : 4.5) * num(def.damage, 1)) / dmgNorm * dyn.attackMul;
    var kind = def.kind || 'normal';
    var e = {
      id: 'e' + (++r.enemySeq), key: key, def: def, name: def.name, kind: kind,
      isBoss: kind === 'boss', isElite: kind === 'elite', isSpecial: kind === 'special',
      x: x, y: y, kx: 0, ky: 0, radius: num(def.radius, 10), scale: num(def.scale, 1) || 1,
      hp: maxHp, maxHp: maxHp, alive: true, speed: num(def.speed, 50) * (r.stats.enemySpd || 1) * this._monsterSpeedAt(t) * dyn.speedMul,
      damage: dmg, ai: String(def.ai || 'chase'), atkCd: 0.6, state: 'idle', faceX: 1, hitCds: {},
      acc: { bleed: 0, frost: 0, poison: 0, rot: 0, madness: 0 },
      poisonStacks: 0, poisonT: 0, rotT: 0, frostT: 0, madT: 0, stunT: 0, freezeT: 0, burnT: 0, burnDps: 0, slowT: 0,
      dotAcc: 0, skillCd: {}, chargeT: 0, chargeAng: 0, spiralT: 0, spiralAng: 0, spiralShot: 0, dashT: 0, dashCd: 1.5,
      evadeT: 0, splitChild: !!opts.splitChild, bounceT: 0, spawnedAt: r.t, enraged: false,
      defense: isArr(def.traits) && def.traits.indexOf('armor') >= 0 ? Math.round(3 + 0.05 * t) : 0,
      artId: 'e' + r.enemySeq, artScale: 1
    };
    e.artScale = e.isBoss ? e.scale : (e.isElite ? e.scale : (e.isSpecial ? e.scale : 1));
    if (e.isBoss) {
      e.skillCd = { charge: 6, ring: 7, spiral: 9, summon: 8 };
      var sk = isArr(def.skills) ? def.skills : [];
      e.skills = sk;
    }
    if (key === 'goblin') e.evadeT = 16;
    // GM007 单位
    this.gm007.addUnit(e.id, { name: e.name, team: 'enemy', max_hp: maxHp, hp: maxHp, attack: 1, defense: e.defense, crit_rate: 0, crit_damage: 15000, dodge: 0, tags: ['enemy', key, kind] });
    // GM018 演员
    this.gm018.bind_actor({ actor_id: e.artId, appearance_id: 'm_' + key, initialState: 'idle' });
    r.enemies.push(e);
    return e;
  };

  Game.prototype._spawnRing = function (key, radius, opts) {
    var r = this.run, p = r.player;
    for (var tryN = 0; tryN < 8; tryN++) {
      var a = this.rng() * PI * 2;
      var rr = radius + this.rng() * 60;
      var x = p.x + Math.cos(a) * rr, y = p.y + Math.sin(a) * rr;
      x = clamp(x, 30, WORLD - 30); y = clamp(y, 30, WORLD - 30);
      if (dist(x, y, p.x, p.y) > 200) return this._spawnEnemy(key, x, y, opts);
    }
    var a2 = this.rng() * PI * 2;
    return this._spawnEnemy(key, clamp(p.x + Math.cos(a2) * 380, 30, WORLD - 30), clamp(p.y + Math.sin(a2) * 380, 30, WORLD - 30), opts);
  };

  // 作用｜读取 config 的 status.slowMul（各负面效果移速倍率 + 叠加后最低保留倍率） ｜ 输入｜无 ｜ 输出｜{frost, slow, freeze, stun, min}
  Game.prototype._slowMulCfg = function () {
    var c = this._cfg('status.slowMul', null);
    if (typeof c === 'string') { try { c = JSON.parse(c); } catch (e) { c = null; } }
    if (!c || typeof c !== 'object') c = {};
    var factor = function (v, d) { v = num(v, d); return Math.max(0.01, Math.min(1, v)); };
    return {
      frost: factor(c.frost, 0.6),
      slow: factor(c.slow, 0.5),
      freeze: factor(c.freeze, 0.1),
      stun: factor(c.stun, 0.1),
      min: factor(c.min, 0.1)
    };
  };
  // 作用｜读取 config 的 status.durations（冻结/震慑/减速/冻伤等控制状态持续时间，秒） ｜ 输入｜无 ｜ 输出｜{frost,novaFreeze,novaBossStun,blackholeStun,blackholeSlow,brainfreeze,madnessStun,deathPoolSlow}
  Game.prototype._statusDurCfg = function () {
    var c = this._cfg('status.durations', null);
    if (typeof c === 'string') { try { c = JSON.parse(c); } catch (e) { c = null; } }
    if (!c || typeof c !== 'object') c = {};
    var dur = function (v, d) { return Math.max(0, num(v, d)); };
    return {
      frost: dur(c.frost, 2.5),
      novaFreeze: dur(c.novaFreeze, 1.5),
      novaBossStun: dur(c.novaBossStun, 1),
      blackholeStun: dur(c.blackholeStun, 1.25),
      blackholeSlow: dur(c.blackholeSlow, 1.25),
      brainfreeze: dur(c.brainfreeze, 0.75),
      madnessStun: dur(c.madnessStun, 0.5),
      deathPoolSlow: dur(c.deathPoolSlow, 0.15)
    };
  };
  // 作用｜负面效果对怪物移速的乘数（读 config status.slowMul；不定身，最低保留 min 移速） ｜ 输入｜enemy、可选已读取的减速配置 ｜ 输出｜min~1 的移速倍率
  Game.prototype._monsterSlowMul = function (e, cfg) {
    cfg = cfg || this._slowMulCfg();
    var f = 1;
    if (e.frostT > 0) f *= cfg.frost;            // 冻伤
    if (e.slowT > 0) f *= cfg.slow;              // 普通减速（原版口径）
    if (e.freezeT > 0) f *= cfg.freeze;          // 冻结不再定身：只减速
    if (e.stunT > 0) f *= cfg.stun;              // 震慑/眩晕不再定身：只减速
    return Math.max(cfg.min, f);                 // 所有负面叠加后按 config 的 min 封顶
  };
  Game.prototype._updateEnemies = function (dt) {
    var r = this.run, p = r.player, W = r.W, S = r.stats;
    var list = r.enemies;
    var slowCfg = this._slowMulCfg();
    for (var i = list.length - 1; i >= 0; i--) {
      var e = list[i];
      if (!e.alive) { list.splice(i, 1); continue; }
      // 状态计时
      if (e.frostT > 0) e.frostT -= dt;
      if (e.rotT > 0) e.rotT -= dt;
      if (e.stunT > 0) e.stunT -= dt;
      if (e.freezeT > 0) e.freezeT -= dt;
      if (e.slowT > 0) e.slowT -= dt;
      if (e.burnT > 0) e.burnT -= dt;
      if (e.poisonStacks > 0) {
        e.poisonT -= dt;
        if (e.poisonT <= 0) { e.poisonStacks = 0; }
      }
      if (e.atkCd > 0) e.atkCd -= dt;
      if (e.evadeT > 0) e.evadeT -= dt;
      // 持续伤害（中毒/腐蚀/灼烧）
      var dot = 0;
      var pm = 1 + (S.procMul || 0);
      if (e.poisonStacks > 0) dot += e.poisonStacks * 1.2 * W.dmg * pm;
      if (e.rotT > 0) dot += 2 * W.dmg * pm;
      if (e.burnT > 0) dot += e.burnDps;
      if (dot > 0) {
        e.dotAcc += dot * dt;
        if (e.dotAcc >= 1) {
          var amt = Math.floor(e.dotAcc); e.dotAcc -= amt;
          var dres = this.gm007.applyDamage('hero', e.id, { true_damage: amt, can_crit: false, can_dodge: false, tags: ['dot'] });
          if (dres && dres.ok) {
            e.hp = dres.hp_after;
            if (dres.killed) { this._onEnemyKilled(e, { byStatus: true }); continue; }
          }
        }
      }
      // 癫狂：攻击同伴，结束爆炸
      if (e.madT > 0) {
        e.madT -= dt;
        var ally = this._nearestOtherEnemy(e, 400);
        if (ally) {
          var adx = ally.x - e.x, ady = ally.y - e.y, ad = Math.sqrt(adx * adx + ady * ady) || 1;
          if (ad > e.radius + ally.radius + 4) { e.x += adx / ad / e.speed * 90 * dt; e.y += ady / ad / e.speed * 90 * dt; }
          else if (e.atkCd <= 0) {
            e.atkCd = 0.75;
            var mres = this.gm007.applyDamage(e.id, ally.id, { physical_damage: e.damage * 1.2, tags: ['mad'] });
            if (mres && mres.ok) { ally.hp = mres.hp_after; if (mres.killed) this._onEnemyKilled(ally, {}); }
          }
        }
        if (e.madT <= 0) {
          r.fx.push({ type: 'ring', x: e.x, y: e.y, r: 56, ttl: 0.22, t: 0, color: '#ffd84a' });
          for (var mj = 0; mj < list.length; mj++) {
            var o = list[mj]; if (o === e || !o.alive) continue;
            if (dist(e.x, e.y, o.x, o.y) <= 56 + o.radius) this._heroHitEnemy(o, 3.5 * W.dmg, { source: 'madness_boom', noCrit: true });
          }
        }
        continue;   // 癫狂中不追玩家
      }
      // 冻结 / 震慑不再定身：不 continue，统一走减速（见 _monsterSlowMul）
      // 击退速度
      if (e.kx || e.ky) { e.x = clamp(e.x + e.kx, 20, WORLD - 20); e.y = clamp(e.y + e.ky, 20, WORLD - 20); e.kx *= 0.86; e.ky *= 0.86; if (Math.abs(e.kx) < 2) e.kx = 0; if (Math.abs(e.ky) < 2) e.ky = 0; }
      var slowMul = this._monsterSlowMul(e, slowCfg);
      var spd = e.speed * slowMul;
      var dx = p.x - e.x, dy = p.y - e.y, dd = Math.sqrt(dx * dx + dy * dy) || 1;
      if (Math.abs(dx) > 3) e.faceX = dx > 0 ? 1 : -1;
      var ai = e.ai;
      if (e.isBoss) { this._updateBoss(e, dt, dx, dy, dd, spd, slowMul); }
      else if (ai === 'chase' || ai === 'armor' || ai === 'split') {
        if (ai === 'split' && e.splitChild) { e.x += dx / dd * spd * 1.2 * dt; e.y += dy / dd * spd * 1.2 * dt; }
        else { e.x += dx / dd * spd * dt; e.y += dy / dd * spd * dt; }
      } else if (ai === 'flutter') {
        var px = -dy / dd, py = dx / dd;
        var wob = Math.sin(r.t * 7 + (e.spawnedAt || 0) * 3) * spd * 0.9;
        e.x += (dx / dd * spd + px * wob) * dt; e.y += (dy / dd * spd + py * wob) * dt;
      } else if (ai === 'phase') {
        e.x += dx / dd * spd * 0.85 * dt; e.y += dy / dd * spd * 0.85 * dt;
      } else if (ai === 'bomber') {
        e.x += dx / dd * spd * 1.15 * dt; e.y += dy / dd * spd * 1.15 * dt;
        if (dd < 30 + p.radius) {
          // 自爆
          r.fx.push({ type: 'ring', x: e.x, y: e.y, r: 54, ttl: 0.25, t: 0, color: '#ff8a5a' });
          if (dist(e.x, e.y, p.x, p.y) < 56 + p.radius) this._damagePlayer(e.damage * 2, { source: 'bomber' });
          this._killInstant(e, 'bomber');
          continue;
        }
      } else if (ai === 'ranged') {
        if (dd > 190) { e.x += dx / dd * spd * dt; e.y += dy / dd * spd * dt; }
        else if (dd < 120) { e.x -= dx / dd * spd * 0.8 * dt; e.y -= dy / dd * spd * 0.8 * dt; }
        e.atkCd = e.atkCd; // 远程冷却独立
        e.shootCd = (e.shootCd || 1.5) - dt;
        if (e.shootCd <= 0 && dd < 320) {
          e.shootCd = 2.4;
          var sa = rad(angleTo(e.x, e.y, p.x, p.y));
          var rangedBonus = r.diffDyn ? r.diffDyn.rangedDmgAdd : 0;
          r.ebullets.push({ x: e.x, y: e.y - 8, vx: Math.cos(sa) * 160, vy: Math.sin(sa) * 160, r: 6, dmg: e.damage * 0.9 + rangedBonus, life: 3, color: '#b388ff' });
        }
      } else if (ai.indexOf('dash') >= 0) {
        e.dashCd -= dt;
        if (e.dashT > 0) { e.dashT -= dt; e.x += e.dashVx * slowMul * dt; e.y += e.dashVy * slowMul * dt; }
        else if (e.dashCd <= 0 && dd < 260) {
          e.dashCd = 3.6; e.dashT = 0.34;
          var da = rad(angleTo(e.x, e.y, p.x, p.y));
          e.dashVx = Math.cos(da) * 340; e.dashVy = Math.sin(da) * 340;
        } else {
          e.x += dx / dd * spd * dt; e.y += dy / dd * spd * dt;
        }
      } else {
        e.x += dx / dd * spd * dt; e.y += dy / dd * spd * dt;
      }
      // 哥布林逃跑（宝箱怪事件）
      if (e.evadeT > 0) { e.x = clamp(e.x - dx / dd * spd * 1.4 * dt, 24, WORLD - 24); e.y = clamp(e.y - dy / dd * spd * 1.4 * dt, 24, WORLD - 24); }
      e.x = clamp(e.x, 20, WORLD - 20); e.y = clamp(e.y, 20, WORLD - 20);
      // 接触伤害
      if (!e.isBoss && dd < e.radius + p.radius + 2 && e.atkCd <= 0 && e.evadeT <= 0) {
        e.atkCd = 0.85;
        this._damagePlayer(e.damage, { source: e.key });
      }
      if (e.isBoss) this._bossContact(e, dd);
      // 哥布林逃跑计时到 → 消失
      if (e.evadeT !== undefined && e.evadeT <= 0 && e.key === 'goblin' && e.alive) {
        e.evadeT = undefined;
        this._despawnEnemy(e);
        continue;
      }
    }
    // 清理死亡
    for (var k = list.length - 1; k >= 0; k--) if (!list[k].alive) list.splice(k, 1);
  };

  Game.prototype._nearestOtherEnemy = function (e, maxD) {
    var list = this.run.enemies, best = null, bd = maxD || 1e9;
    for (var i = 0; i < list.length; i++) {
      var o = list[i]; if (o === e || !o.alive) continue;
      var d = dist(e.x, e.y, o.x, o.y); if (d < bd) { bd = d; best = o; }
    }
    return best;
  };
  Game.prototype._despawnEnemy = function (e) {
    e.alive = false;
    try { this.gm007.removeUnit(e.id); } catch (err) { }
    try { this.gm018.unbind_actor(e.artId); } catch (err2) { }
  };

  // ---------- 首领 ----------
  Game.prototype._updateBoss = function (e, dt, dx, dy, dd, spd, slowMul) {
    var r = this.run, p = r.player;
    slowMul = slowMul === undefined ? 1 : slowMul;
    if (!e.enraged && e.hp / e.maxHp < 0.5) { e.enraged = true; e.speed *= 1.25; this._sfx('boss'); this._log('首领狂暴', e.name + ' 狂暴了！'); r.fx.push({ type: 'ring', x: e.x, y: e.y, r: 70, ttl: 0.4, t: 0, color: '#ff6b6b' }); }
    if (e.chargeT > 0) {
      e.chargeT -= dt;
      var ca = rad(e.chargeAng);
      e.x = clamp(e.x + Math.cos(ca) * 430 * slowMul * dt, 20, WORLD - 20);
      e.y = clamp(e.y + Math.sin(ca) * 430 * slowMul * dt, 20, WORLD - 20);
      r.fx.push({ type: 'trail', x: e.x, y: e.y, r: e.radius * 0.8, ttl: 0.25, t: 0, color: '#ffb46b' });
    } else {
      e.x += dx / dd * spd * dt; e.y += dy / dd * spd * dt;
    }
    // 螺旋弹幕
    if (e.spiralT > 0) {
      e.spiralT -= dt; e.spiralShot -= dt;
      if (e.spiralShot <= 0) {
        e.spiralShot = 0.09;
        for (var arm = 0; arm < 3; arm++) {
          var ang = rad(e.spiralAng + arm * 120);
          r.ebullets.push({ x: e.x + Math.cos(ang) * 20, y: e.y - 8 + Math.sin(ang) * 20, vx: Math.cos(ang) * 135, vy: Math.sin(ang) * 135, r: 7, dmg: e.damage * 0.7, life: 3.4, color: '#c58bff' });
        }
        e.spiralAng += 13;
      }
    }
    var cds = e.skillCd, sk = e.skills || [];
    function has(s) { return sk.indexOf(s) >= 0; }
    for (var i = 0; i < sk.length; i++) {
      var s = sk[i]; cds[s] = (cds[s] === undefined ? 6 : cds[s]) - dt;
      if (cds[s] > 0) continue;
      if (s === 'charge' && dd > 70) {
        cds[s] = e.enraged ? 5.5 : 7.5;
        e.chargeT = 0.58; e.chargeAng = angleTo(e.x, e.y, p.x, p.y);
        r.fx.push({ type: 'warn', x: e.x, y: e.y, x2: e.x + Math.cos(rad(e.chargeAng)) * 250, y2: e.y + Math.sin(rad(e.chargeAng)) * 250, ttl: 0.45, t: 0, color: '#ff5b5b' });
      } else if (s === 'ring') {
        cds[s] = e.enraged ? 6.5 : 8.5;
        var n = e.key === 'final' ? 20 : 14; var off = r.t * 0.7;
        for (var k = 0; k < n; k++) {
          var a2 = rad(off + k * 360 / n);
          r.ebullets.push({ x: e.x + Math.cos(a2) * 24, y: e.y - 6 + Math.sin(a2) * 24, vx: Math.cos(a2) * 150, vy: Math.sin(a2) * 150, r: 7, dmg: e.damage * 0.75, life: 3.2, color: e.key === 'final' ? '#ff7ad9' : '#ff8a5a' });
        }
      } else if (s === 'spiral') {
        cds[s] = 11;
        e.spiralT = 2.2; e.spiralAng = this.rng() * 360; e.spiralShot = 0;
      } else if (s === 'summon') {
        cds[s] = e.enraged ? 12 : 15;
        var keys = ['slime', 'bat', 'rat', 'spider'];
        for (var m = 0; m < 4; m++) {
          var ma = r.t + m * 1.5;
          var mx = clamp(e.x + Math.cos(ma) * 70, 30, WORLD - 30), my = clamp(e.y + Math.sin(ma) * 70, 30, WORLD - 30);
          this._spawnEnemy(keys[Math.floor(this.rng() * keys.length) % keys.length], mx, my, { hpMul: 0.8 });
        }
      }
    }
  };
  Game.prototype._bossContact = function (e, dd) {
    var p = this.run.player;
    if (dd < e.radius + p.radius + 6) {
      if (e.chargeT > 0) {
        if ((e.chargeHitAt || 0) < this.run.t) { e.chargeHitAt = this.run.t + 0.45; this._damagePlayer(e.damage * 1.6, { source: 'boss_charge' }); }
      } else if (e.atkCd <= 0) { e.atkCd = 0.9; this._damagePlayer(e.damage, { source: e.key }); }
    }
  };

  // 击退：按几率触发（原每颗子弹必击退、太强）。k 取 weapons.csv 的 knockback：几率 clamp(k/800, 2%, 18%)、冲量 k×0.05（比上一版再缩 50%）
  // 霸体：每过 1 分钟，击退免疫概率 +15%（1 分钟 15% … 5 分钟 75%），6 分钟起 100% 霸体、不会再被击退
  // 同一敌人 0.5 秒内最多被击退一次；Boss / 精英免疫；nx,ny 为方向（不必单位化）
  Game.prototype._tryKnockback = function (e, nx, ny, k) {
    if (!e || !e.alive || e.isBoss || e.isElite || !(k > 0)) return false;
    var r = this.run;
    if ((e.knockLock || 0) > r.t) return false;
    // 霸体（随时间递增的击退免疫；360 秒起必定霸体）
    var armor = r.t >= 360 ? 1 : 0.15 * Math.floor(r.t / 60);
    if (armor > 0 && this.rng() < armor) return false;
    var chance = clamp(k / 800, 0.02, 0.18);
    if (this.rng() >= chance) return false;
    var len = Math.sqrt(nx * nx + ny * ny) || 1;
    var imp = k * 0.05;
    e.knockLock = r.t + 0.5;
    e.kx = (e.kx || 0) + nx / len * imp;
    e.ky = (e.ky || 0) + ny / len * imp;
    return true;
  };

  // ---------- 命中 / 异常状态 ----------
  // GM007 结算一次英雄 → 敌人伤害（含暴击/防御）；返回 result
  Game.prototype._heroHitEnemy = function (e, raw, opts) {
    opts = opts || {};
    if (!e || !e.alive || raw <= 0) return null;
    var r = this.run, W = r.W, S = r.stats;
    // 狂暴之血：每损失 1% 生命伤害 +berserk%
    if (S.berserk > 0) raw *= 1 + (1 - r.player.hp / r.player.maxHp) * S.berserk;
    // 冻伤增伤 +25%
    if (e.frostT > 0 && !opts.bypassFrost) raw *= 1.25;
    var res = this.gm007.applyDamage('hero', e.id, { physical_damage: raw, magical_damage: 0, true_damage: 0, can_crit: opts.noCrit ? false : true, tags: ['hero', opts.source || 'hit'] });
    if (!res || !res.ok) return res;
    e.hp = res.hp_after;
    this._sfx('hit');
    if (res.is_crit) this._sfx('proc');
    var dealt = res.amount || 0;
    r.stats0.dmg += dealt;
    if (r.dpsMeter) { r.dpsMeter.acc += dealt; if (e.isBoss || e.isElite) r.dpsMeter.accBig += dealt; }
    // 命中表现
    if (res.is_crit) { r.fx.push({ type: 'crit', x: e.x, y: e.y - e.radius - 12, ttl: 0.3, t: 0, color: '#ffd23f' }); }
    this.gm018.trigger_flash(e.artId, { color: '#ffffff', alpha: 0.75, duration: 0.1 });
    this._floater(e.x + (this.rng() - 0.5) * 14, e.y - e.radius - 6, String(Math.round(dealt)), res.is_crit ? '#ffd23f' : '#ffffff', res.is_crit);
    // 击退（按几率）
    if (opts.knock) this._tryKnockback(e, opts.knock.x, opts.knock.y, opts.knock.k);
    // 汲取
    if (S.ls > 0 && dealt > 0) {
      var cap = (2 * W.dmg + 0.035 * r.player.maxHp) * S.lsCapMul * S.healMul;
      var can = Math.max(0, cap - r.lsAcc);
      var healAmt = Math.min(dealt * S.ls, can);
      if (healAmt > 0.05) { r.lsAcc += healAmt; this._healHero(healAmt); }
    }
    // 斩杀
    if (S.execute > 0 && e.kind === 'normal' && !res.killed && e.alive && e.hp / e.maxHp <= S.execute) {
      this._killInstant(e, 'execute');
      if (r.weapon.key === 'sniper') r.weaponCd = Math.min(r.weaponCd, 0.12);
      return res;
    }
    if (res.killed) this._onEnemyKilled(e, {});
    // 灼烧
    if (W.accum.burn > 0 && e.alive) { e.burnT = 2; e.burnDps = Math.max(e.burnDps || 0, W.dmg * W.accum.burn); }
    return res;
  };

  // 直接击杀（斩杀 / 圣环 / 自爆等，经 GM007 记一次击杀）
  Game.prototype._killInstant = function (e, why) {
    if (!e.alive) return;
    var res = this.gm007.applyDamage('hero', e.id, { true_damage: Math.max(1, Math.floor(e.hp) + 5), can_crit: false, can_dodge: false, tags: ['instant', why || ''] });
    if (res && res.ok) { e.hp = 0; this._onEnemyKilled(e, { byStatus: why === 'execute' ? false : true }); }
  };

  // 异常积累（每次命中调用）
  Game.prototype._applyAccum = function (e, accum, baseDmg) {
    if (!e || !e.alive || !accum) return;
    var r = this.run;
    var pm = 1 + (r.stats.procMul || 0);
    for (var i = 0; i < STATUS_KEYS.length; i++) {
      var k = STATUS_KEYS[i]; var amt = accum[k] || 0;
      if (amt <= 0) continue;
      e.acc[k] += amt;
      var guard = 0;
      while (e.acc[k] >= ACC_MAX && guard < 4) {
        e.acc[k] -= ACC_MAX; guard++;
        this._triggerStatus(e, k, baseDmg);
        if (!e.alive) break;
      }
    }
  };

  Game.prototype._statusDamage = function (e, raw, tag) {
    if (!e.alive || raw <= 0) return null;
    var res = this.gm007.applyDamage('hero', e.id, { true_damage: raw, can_crit: false, can_dodge: false, tags: ['status', tag || ''] });
    if (res && res.ok) {
      e.hp = res.hp_after; this.run.stats0.dmg += res.amount || 0;
      if (this.run.dpsMeter) { this.run.dpsMeter.acc += res.amount || 0; if (e.isBoss || e.isElite) this.run.dpsMeter.accBig += res.amount || 0; }
      if (res.killed) this._onEnemyKilled(e, { byStatus: true });
      return res;
    }
    return res;
  };
  Game.prototype._nearbyEnemies = function (x, y, radius, excl) {
    var out = [], l = this.run.enemies;
    for (var i = 0; i < l.length; i++) { var e = l[i]; if (!e.alive || e === excl) continue; if (dist(x, y, e.x, e.y) <= radius + e.radius) out.push(e); }
    return out;
  };

  // 状态积满触发（裂伤/冻伤/中毒/腐蚀/癫狂 + 5 种反应）
  Game.prototype._triggerStatus = function (e, key, baseDmg) {
    var r = this.run, W = r.W, S = r.stats, pm = 1 + (S.procMul || 0);
    var dc = this._statusDurCfg();
    this._sfx('proc');
    var dmg = W.dmg * pm;
    if (key === 'bleed') {
      this._statusDamage(e, 6 * dmg, 'bleed'); this._floater(e.x, e.y - e.radius - 18, '裂伤!', '#ff3b5c', true);
      if (e.alive && e.kind === 'normal') { var extra = Math.min(0.15 * e.maxHp, 3 * dmg); this._statusDamage(e, extra, 'bleed_pct'); }
      if (e.poisonStacks > 0) { e.poisonStacks = Math.min(5, e.poisonStacks + 2); e.poisonT = 8; this._nearbyEnemies(e.x, e.y, 90, e).forEach(function (o) { o.poisonStacks = Math.max(o.poisonStacks, 0); o.acc.poison = Math.min(ACC_MAX, o.acc.poison + 0); o.poisonAcc = 1; this._addPoisonStack(o, 1); }, this); this._floater(e.x, e.y - e.radius - 28, '毒爆!', '#8be04e', false); }
      if (e.frostT > 0) { this._nearbyEnemies(e.x, e.y, 90, e).forEach(function (o) { o.acc.frost += 45; this._flushAccum(o, 'frost', baseDmg); }, this); }
      if (e.madT > 0) { this._nearbyEnemies(e.x, e.y, 90, e).forEach(function (o) { o.acc.bleed += 45; this._flushAccum(o, 'bleed', baseDmg); }, this); }
    } else if (key === 'frost') {
      this._statusDamage(e, 3 * dmg, 'frost'); e.frostT = dc.frost; this._floater(e.x, e.y - e.radius - 18, '冻伤!', '#7fd4ff', false);
      if (e.madT > 0) {
        this._nearbyEnemies(e.x, e.y, 110, null).forEach(function (o) { o.freezeT = Math.max(o.freezeT, dc.brainfreeze); this._statusDamage(o, 2 * dmg, 'brainfreeze'); }, this);
        this._floater(e.x, e.y - e.radius - 28, '冰狂!', '#bfefff', true);
      }
    } else if (key === 'poison') {
      this._addPoisonStack(e, 1);
      if (e.rotT > 0) {
        this._nearbyEnemies(e.x, e.y, 100, e).forEach(function (o) { o.rotT = 6; this._statusDamage(o, 2 * dmg, 'plague'); this._floater(o.x, o.y - o.radius - 14, '疫潮!', '#ff9a3d', false); }, this);
      }
    } else if (key === 'rot') {
      e.rotT = 6; this._floater(e.x, e.y - e.radius - 18, '腐蚀!', '#ff8a3d', false);
    } else if (key === 'madness') {
      this._statusDamage(e, 3 * dmg, 'madness');
      if (!e.alive) return;
      if (e.kind === 'normal') {
        var madCount = 0; for (var i = 0; i < r.enemies.length; i++) if (r.enemies[i].alive && r.enemies[i].madT > 0) madCount++;
        if (madCount < 4) { e.madT = 2.6; e.stunT = 0; this._floater(e.x, e.y - e.radius - 18, '癫狂!', '#ffd84a', false); }
      } else { e.stunT = Math.max(e.stunT, dc.madnessStun); this._floater(e.x, e.y - e.radius - 18, '震慑!', '#ffd84a', false); }
      if (e.frostT > 0) {
        this._nearbyEnemies(e.x, e.y, 110, null).forEach(function (o) { o.freezeT = Math.max(o.freezeT, dc.brainfreeze); this._statusDamage(o, 2 * dmg, 'brainfreeze'); }, this);
      }
    }
  };
  Game.prototype._addPoisonStack = function (e, n) {
    if (!e.alive) return;
    e.poisonStacks = Math.min(5, e.poisonStacks + n); e.poisonT = 8;
  };
  Game.prototype._flushAccum = function (e, key, baseDmg) {
    var guard = 0;
    while (e.acc[key] >= ACC_MAX && guard < 4 && e.alive) { e.acc[key] -= ACC_MAX; guard++; this._triggerStatus(e, key, baseDmg); }
  };

  // 敌人死亡结算
  Game.prototype._onEnemyKilled = function (e, opts) {
    if (!e.alive) return;
    opts = opts || {};
    e.alive = false;
    var r = this.run, S = r.stats, W = r.W;
    r.kills++;
    if (e.isBoss) this._sfx('boom');
    else if (e.isElite || e.key === 'goblin' || e.key === 'trial' || e.key === 'meteorBoss') this._sfx('chest');
    else this._sfx('pop');
    try { this.gm007.removeUnit(e.id); } catch (err) { }
    try { this.gm018.unbind_actor(e.artId); } catch (err2) { }
    // 经验宝石
    var gemVal = e.kind === 'normal' ? 1 : (e.kind === 'elite' ? 8 : (e.isBoss ? 24 : (e.key === 'goblin' ? 4 : (e.key === 'trial' ? 10 : 12))));
    this._dropGem(e.x, e.y, gemVal);
    // 金币
    if (this.rng() < num(this._cfg('rewards.coinDrop', 0.07), 0.07) || e.isBoss || e.isElite) {
      var coins = e.isBoss ? 8 : (e.isElite ? 3 : 1);
      for (var c = 0; c < coins; c++) r.gems.push({ x: e.x + (this.rng() - 0.5) * 16, y: e.y + (this.rng() - 0.5) * 16, vx: 0, vy: 0, val: 1, kind: 'gold', life: 60 });
    }
    // 腐蚀传染
    if (e.rotT > 0) {
      var tg = this._nearbyEnemies(e.x, e.y, 110, e).slice(0, 2);
      for (var i = 0; i < tg.length; i++) { tg[i].rotT = 6; this._floater(tg[i].x, tg[i].y - tg[i].radius - 12, '腐蚀', '#ff8a3d', false); }
    }
    // 连环引信：被异常击杀 → 爆炸把状态积累溅到周围
    if (S.chainBoom > 0 && opts.byStatus) {
      r.fx.push({ type: 'ring', x: e.x, y: e.y, r: 70, ttl: 0.22, t: 0, color: '#ffb46b' });
      var near = this._nearbyEnemies(e.x, e.y, 70, e);
      for (var j = 0; j < near.length; j++) {
        for (var sk = 0; sk < STATUS_KEYS.length; sk++) { if (e.acc[STATUS_KEYS[sk]] > 0) near[j].acc[STATUS_KEYS[sk]] += 45; }
        if (e.poisonStacks > 0) this._addPoisonStack(near[j], 1);
        if (e.rotT > 0) near[j].rotT = 6;
        this._statusDamage(near[j], 1.5 * W.dmg, 'chainboom');
      }
    }
    // 亡者之花：死亡留下腐蚀之地
    if (S.deathPool > 0) {
      r.pools.push({ kind: 'deathPool', x: e.x, y: e.y, r: 44 * (0.8 + 0.2 * S.area), t: 3, ttl: 3, dps: 1.0 * W.dmg, color: '#7be07b' });
    }
    // 分裂
    if (e.key === 'spore' && !e.splitChild) {
      for (var s = 0; s < 2; s++) {
        var child = this._spawnEnemy('spore', clamp(e.x + (s ? 16 : -16), 24, WORLD - 24), e.y + (s ? 8 : -8), { splitChild: true, hpMul: 0.35 });
        if (child) { child.damage = e.damage * 0.6; }
      }
    }
    // 精英 / 特殊 / 首领 奖励
    if (e.isElite) { if (this.rng() < 0.45) this._grantRelic(); r.fx.push({ type: 'ring', x: e.x, y: e.y, r: 52, ttl: 0.3, t: 0, color: '#ffd23f' }); this._dirAddRelief('chest', 0.1); }
    if (e.key === 'goblin') { this._grantRelic(); this._grantGold(6); this._floater(e.x, e.y - 30, '宝箱怪掉落!', '#ffd23f', true); }
    if (e.key === 'trial') { this._grantRelic(); this._floater(e.x, e.y - 30, '试炼通过!', '#8fd3ff', true); }
    if (e.key === 'meteorBoss') { this._grantArtifact(); this._floater(e.x, e.y - 30, '陨星坠入武器!', '#ff8a5a', true); }
    if (e.isBoss) this._onBossKilled(e);
    if (this.gm021 && e.id === 'hero') { /* noop */ }
    // 狙击枪击杀提前上膛
    if (r.weapon.key === 'sniper') r.weaponCd = Math.min(r.weaponCd, 0.12);
  };

  Game.prototype._dropGem = function (x, y, val) {
    var r = this.run; var maxG = num(this._cfg('perf.maxGems', 260), 260);
    if (r.gems.length >= maxG) {
      // 合并到已有宝石（防爆表）
      var g0 = null; for (var i = 0; i < r.gems.length; i++) if (r.gems[i].kind === 'xp') { g0 = r.gems[i]; break; }
      if (g0) { g0.val += val; return; }
    }
    r.gems.push({ x: x, y: y, vx: (this.rng() - 0.5) * 30, vy: (this.rng() - 0.5) * 30, val: val, kind: 'xp', life: 60 });
  };

  Game.prototype._onBossKilled = function (e) {
    var r = this.run;
    r.bossesKilled = (r.bossesKilled || 0) + 1;
    if (r.boss && r.boss.id === e.id) r.boss = null;
    this._dirAddRelief('chest', 0.1);   // 原版 bossKill 给一段宝箱级爽感窗口
    // 首领死亡：大把经验 / 金币 / 遗物 + 契约
    for (var i = 0; i < 6; i++) this._dropGem(e.x + (this.rng() - 0.5) * 50, e.y + (this.rng() - 0.5) * 50, 6);
    this._grantGold(10 + r.bossesKilled * 4);
    this._grantRelic(); this._grantRelic();
    if (r.active) { r.active.lv++; r.active.cd = Math.max(4, r.active.cd * 0.9); }
    if (e.key === 'final') { this._endRun('win'); return; }
    this._openPact();
  };

  // 掉宝：遗物（排除已拥有 / 未到 late 时间）
  Game.prototype._grantRelic = function (forceId) {
    var r = this.run, self = this;
    if (forceId) { this._takeRelic(forceId); return; }
    var rows = this._list('relics'), pool = [], weights = [], total = 0;
    var hpFrac = r.player.hp / Math.max(1, r.player.maxHp);
    for (var i = 0; i < rows.length; i++) {
      var rel = rows[i]; var id = shortId(rel.id);
      if (r.relics[id]) continue;
      var flags = isArr(rel.flags) ? rel.flags : [];
      var late = 0, w = 1, skip = false;
      for (var f = 0; f < flags.length; f++) {
        var fl = String(flags[f]);
        if (fl.indexOf('late=') === 0) late = num(fl.slice(5), 0);
        if (fl === 'rescue' && hpFrac < num(this._cfg('rescue.hpFrac', 0.45), 0.45)) w *= num(this._cfg('rescue.weight', 6), 6);
        if (fl === 'hard' && r.t > 120) skip = true;
      }
      if (skip || (late > 0 && r.t < late)) continue;
      pool.push(id); weights.push(w); total += w;
    }
    if (!pool.length) { this._grantGold(8); return; }
    var roll = this.rng() * total, acc = 0, pick = pool[0];
    for (var j = 0; j < pool.length; j++) { acc += weights[j]; if (roll <= acc) { pick = pool[j]; break; } }
    this._takeRelic(pick);
  };
  Game.prototype._takeRelic = function (id) {
    var r = this.run, rel = this._row('relics', id); if (!rel) return;
    if (!r.relics[id]) { r.relics[id] = 1; r.relicList.push(id); }
    this._recalc(false);
    this._sfx('powerup');
    this._log('获得遗物', rel.name);
    var p = r.player;
    r.fx.push({ type: 'ring', x: p.x, y: p.y, r: 40, ttl: 0.35, t: 0, color: '#ffd23f' });
  };
  Game.prototype._grantArtifact = function () {
    var r = this.run, rows = this._list('artifacts');
    var cand = []; for (var i = 0; i < rows.length; i++) { var id = shortId(rows[i].id); if (r.weapon.artifact !== id) cand.push(id); }
    if (!cand.length) { this._grantRelic(); return; }
    var id2 = cand[Math.floor(this.rng() * cand.length) % cand.length];
    r.weapon.artifact = id2;
    this._recalc(false);
    this._sfx('chest');
    this._log('红装', this._row('artifacts', id2).name);
  };
  Game.prototype._grantGold = function (n) { this.run.gold += Math.max(0, Math.round(n * (this.run.stats.gold || 1))); };

  // ---------- 拾取 ----------
  Game.prototype._updateGems = function (dt) {
    var r = this.run, p = r.player, S = r.stats;
    var reach = S.pickup;
    for (var i = r.gems.length - 1; i >= 0; i--) {
      var g = r.gems[i]; g.life -= dt;
      if (g.life <= 0) { r.gems.splice(i, 1); continue; }
      var dx = p.x - g.x, dy = p.y - g.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      g.vx *= 0.9; g.vy *= 0.9;
      if (d < reach) { var pull = 260 + (reach - d) * 3; g.x += (dx / d * pull + g.vx) * dt; g.y += (dy / d * pull + g.vy) * dt; }
      else { g.x += g.vx * dt; g.y += g.vy * dt; }
      if (d < p.radius + 12) {
        if (g.kind === 'gold') { this._grantGold(g.val); this._sfx('coin'); }
        else {
          var xpGain = g.val * (S.xp || 1);
          r.xp += xpGain;
          this._sfx('gem');
          this._checkLevelUp();
        }
        r.gems.splice(i, 1);
      }
    }
  };
  Game.prototype._checkLevelUp = function () {
    var r = this.run;
    var guard = 0;
    while (r.xp >= r.xpNext && guard < 8) {
      guard++;
      r.xp -= r.xpNext; r.level++;
      r.xpNext = xpNeed(r.level);   // 原版 CONFIG.xp.need(L) = floor(6 + 2L + 0.012L²)
      r.offerQueue.push({ type: 'levelup', rerolls: num(this._cfg('offers.rerolls', 2), 2) + this.metaLevel('reroll') });
    }
    if (guard > 0) { this._sfx('ding'); this._nextOffer(); }
  };

  // ---------- 事件（7 种） ----------
  Game.prototype._releaseEvent = function (key) {
    var a = this.run.eventActive; var i = a.indexOf(key); if (i >= 0) a.splice(i, 1);
  };
  Game.prototype._updateEvents = function (dt) {
    var r = this.run, p = r.player;
    for (var i = r.events.length - 1; i >= 0; i--) {
      var ev = r.events[i]; ev.ttl -= dt;
      if (ev.ttl <= 0) { r.events.splice(i, 1); this._releaseEvent(ev.key); continue; }
      if (dist(ev.x, ev.y, p.x, p.y) < p.radius + 26) {
        r.events.splice(i, 1);
        this._releaseEvent(ev.key);
        this._triggerEvent(ev.key);
      }
    }
  };
  Game.prototype._triggerEvent = function (key) {
    var r = this.run;
    if (key === 'merchant') {
      this._sfx('ding');
      r.pending = { type: 'merchant', title: '旅行商人', text: '镇口的行商带来了好货，只收局内金币。', options: [
        { key: 'heal', name: '热汤', desc: '回复 40% 最大生命', cost: 10 },
        { key: 'relic', name: '神秘遗物', desc: '随机获得 1 件遗物', cost: 20 },
        { key: 'affix', name: '词条打磨', desc: '随机获得并精炼 1 个词条', cost: 15 }
      ] };
    } else if (key === 'goblin') {
      this._sfx('chest');
      var p = r.player; var g = this._spawnEnemy('goblin', clamp(p.x + 160, 30, WORLD - 30), clamp(p.y - 120, 30, WORLD - 30), {});
      if (g) { g.speed = 120; this._log('事件', '宝箱怪出现！抓住它（16 秒内）'); }
    } else if (key === 'altar') {
      this._openPact();
    } else if (key === 'affixShop') {
      this._openAffixPick();
    } else if (key === 'chaos') {
      if (r.gold >= 15) { r.gold -= 15; this._grantRelic(); this._grantRelic(); this._log('混沌商人', '付 15 金币，换来两件遗物'); this._sfx('chest'); }
      else { this._log('混沌商人', '金币不足 15，商人摇了摇头'); this._sfx('click'); }
      r.fx.push({ type: 'ring', x: r.player.x, y: r.player.y, r: 46, ttl: 0.3, t: 0, color: '#b388ff' });
    } else if (key === 'wizard') {
      this._sfx('boss');
      var e = this._spawnRing('trial', 240, {});
      this._log('事件', '秘法试炼：击败试炼守卫可获遗物');
    } else if (key === 'meteor') {
      this._sfx('boss');
      this._spawnRing('meteorBoss', 300, {});
      this._log('事件', '陨星坠落：击败陨星守护者，武器将得到红装强化');
    }
  };

  // ---------- 导演（刷怪 / 精英 / 首领 / 事件） ----------
  Game.prototype._director = function (dt) {
    var r = this.run, p = r.player, t = r.t, d = r.diff.d || 0;
    // 首领召唤时机
    for (var b = 0; b < r.bossPlan.length; b++) {
      var bp = r.bossPlan[b];
      if (bp.done || t < bp.t) continue;
      bp.done = true;
      // 已有首领在场 → 推迟
      if (r.boss && r.boss.alive) { bp.done = false; bp.t += 2; continue; }
      var boss = this._spawnRing(bp.key, 300, {});
      if (boss) {
        r.boss = boss;
        this._log('首领来袭', boss.name + ' 登场！');
        r.fx.push({ type: 'ring', x: boss.x, y: boss.y, r: 90, ttl: 0.5, t: 0, color: '#ff5b5b' });
        r.fx.push({ type: 'banner', text: '首领来袭 · ' + boss.name, ttl: 1.8, t: 0, color: '#ff5b5b' });
        this._sfx('boss');
      }
    }
    // ---- 1-2. 玩家评估 / 平滑 / 波动 / 怪潮 / 预算 / 精英·远程·事件计时统一交给 GM059 spawn.director ----
    var D = r.dir, dif = d, m = r.dpsMeter;
    var aliveCap = num(this._cfg('director.aliveCap', 260), 260);
    var alive = 0; for (var a2 = 0; a2 < r.enemies.length; a2++) if (r.enemies[a2].alive && !r.enemies[a2].isBoss && !r.enemies[a2].isSpecial) alive++;
    var bossAlive = !!(r.boss && r.boss.alive);
    var comp = this._composition(t);   // 不耗随机数，先算 dmgNorm 供 tick 使用；随机数顺序与原版一致
    var res = D.tick(dt, {
      t: t, o: m && m.O > 0 ? m.O : O_REF, sb: m && m.SB > 0 ? m.SB : 0,
      k: this._heroK(), difficulty: dif, aliveCount: alive, dmgNorm: comp.dmgNorm,
      enemySpd: r.stats.enemySpd || 1, hasBoss: !!r.boss, bossAlive: bossAlive
    });
    if (!res.ok) return;
    var o = D.out;
    var devs = D.drainEvents();
    for (var de = 0; de < devs.length; de++) if (devs[de].type === 'surge_started') {
      r.fx.push({ type: 'banner', text: '怪潮涌动！', ttl: 1.4, t: 0, color: '#ff9a4d' });
      this._log('怪潮', '怪潮涌动！');
    }
    // ---- 2. 按预算刷怪：预算单位 = 基准怪只数（= 原版 rate），每只怪按表 hp 倍率扣 ----
    if (res.allow_spawn) {
      var guard = 0;
      while (D.budget > 0 && guard++ < 20 && alive < aliveCap) {
        var key = this._pickFromComp(comp);
        if (!key) break;
        var mrow = this._row('monsters', key);
        D.consumeSpawn(num(mrow && mrow.hp, 1));
        this._spawnRing(key, 420, {});
        alive++;
      }
    }
    // 精英：每 38–70 秒一只，首领在场时不刷（GM059 stepElite）
    D.stepElite(dt, {
      bossAlive: bossAlive, pool: ['brute', 'viking', 'paladin'],
      spawn: function (ek) {
        this._spawnRing(ek, 380, {});
        this._log('精英来袭', this._row('monsters', ek).name + ' 出现');
      }.bind(this)
    });
    // 每 30 秒必定额外多刷一只远程怪（不占刷怪预算、不受 spawn_from_sec 解锁时间限制；GM059 stepRanged）
    D.stepRanged(dt, {
      aliveCount: alive, aliveCap: aliveCap,
      pick: function () { return this._pickRanged(); }.bind(this),
      spawn: function (rk) {
        var spawned = this._spawnRing(rk, 420, {});
        if (spawned) alive++;
        return spawned;
      }.bind(this)
    });
    // 事件（GM059 stepEvent）
    D.stepEvent(dt, function () { this._spawnEvent(t); }.bind(this));
  };
  // 当前时间可出现的普通怪及权重（原版 director.composition：w × clamp((t - from) / 60, 0, 1)）
  // 作用｜给出刷怪权重表 + dmgNorm（把伤害预算 A 精确摊到单怪） ｜ 输入｜t 秒 ｜ 输出｜{list, sw, dmgNorm}
  Game.prototype._composition = function (t) {
    var rows = this._list('monsters'), list = [], sw = 0, shp = 0, sdm = 0;
    for (var i = 0; i < rows.length; i++) {
      var mrow = rows[i]; if (mrow.kind !== 'normal') continue;
      var w = num(mrow.spawn_weight, 1) * clamp((t - num(mrow.spawn_from_sec, 0)) / 60, 0, 1);
      if (w <= 0) continue;
      list.push([shortId(mrow.id), w]);
      sw += w; shp += w * num(mrow.hp, 1); sdm += w * num(mrow.damage, 1);
    }
    if (!list.length) { list.push(['slime', 1]); sw = 1; shp = 1; sdm = 1; }
    return { list: list, sw: sw, dmgNorm: shp > 0 ? sdm / shp : 1 };
  };
  // 作用｜挑一只远程怪（monsters.csv 里 ai 含 ranged 的普通怪，按 spawn_weight 加权；不看 spawn_from_sec） ｜ 输入｜无 ｜ 输出｜怪物 key 或 null
  Game.prototype._pickRanged = function () {
    var rows = this._list('monsters'), pool = [], total = 0;
    for (var i = 0; i < rows.length; i++) {
      var mrow = rows[i]; if (String(mrow.kind || 'normal') !== 'normal') continue;
      var ais = String(mrow.ai || '').split(','), hit = false;
      for (var j = 0; j < ais.length; j++) if (ais[j].trim() === 'ranged') { hit = true; break; }
      if (!hit) continue;
      var w = Math.max(0.01, num(mrow.spawn_weight, 1));
      pool.push([shortId(mrow.id), w]); total += w;
    }
    if (!pool.length) return null;
    var x = this.rng() * total;
    for (var k = 0; k < pool.length; k++) { x -= pool[k][1]; if (x <= 0) return pool[k][0]; }
    return pool[pool.length - 1][0];
  };
  // 作用｜按权重从 _composition 里抽一只普通怪 ｜ 输入｜comp ｜ 输出｜怪物 key
  Game.prototype._pickFromComp = function (comp) {
    if (!comp || !comp.list.length) return 'slime';
    var x = this.rng() * comp.sw;
    for (var i = 0; i < comp.list.length; i++) { x -= comp.list[i][1]; if (x <= 0) return comp.list[i][0]; }
    return comp.list[comp.list.length - 1][0];
  };
  Game.prototype._spawnEvent = function (t) {
    var r = this.run; if (r.eventActive.length >= num(this._cfg('events.maxActive', 2), 2)) return;
    var rows = this._list('events'), pool = [], w = [], total = 0;
    for (var i = 0; i < rows.length; i++) {
      var ev = rows[i]; var key = shortId(ev.id);
      if (num(ev.spawn_from_sec, 0) > t) continue;
      if ((r.eventCount[key] || 0) >= num(ev.max_per_run, 9)) continue;
      pool.push(key); w.push(num(ev.weight, 1)); total += num(ev.weight, 1);
    }
    if (!pool.length) return;
    var roll = this.rng() * total, acc = 0, pick = pool[0];
    for (var j = 0; j < pool.length; j++) { acc += w[j]; if (roll <= acc) { pick = pool[j]; break; } }
    var evRow = this._row('events', pick);
    r.eventCount[pick] = (r.eventCount[pick] || 0) + 1;
    var a = this.rng() * PI * 2, d = 120 + this.rng() * 130;
    var x = clamp(r.player.x + Math.cos(a) * d, 60, WORLD - 60), y = clamp(r.player.y + Math.sin(a) * d, 60, WORLD - 60);
    r.events.push({ key: pick, name: evRow.name, x: x, y: y, ttl: num(evRow.lifetime_sec, 40), maxTtl: num(evRow.lifetime_sec, 40) });
    r.eventActive.push(pick);
    this._log('事件', evRow.name + ' 出现在附近');
  };

  // ---------- 升级 / 契约 / 词条商 三选一 ----------
  Game.prototype._nextOffer = function () {
    var r = this.run;
    if (r.pending) return;
    while (r.offerQueue.length) {
      var o = r.offerQueue.shift();
      if (o.type === 'levelup') {
        r.pending = { type: 'levelup', title: '升级！选择一张强化', rerolls: o.rerolls || 0, cards: this._buildLevelCards() };
        this._sfx('levelup');
        return;
      } else if (o.type === 'pact') {
        r.pending = { type: 'pact', title: '契约', rerolls: 0, cards: this._buildPactCards(o.tier || 4) };
        this._sfx('boss');
        return;
      } else if (o.type === 'affixpick') {
        r.pending = { type: 'affixpick', title: '词条商：挑选一个词条', rerolls: 0, cards: this._buildAffixCards(3) };
        this._sfx('affix');
        return;
      }
    }
  };
  Game.prototype._tierColor = function (tier) { return this._rarity(tier).color; };

  Game.prototype._buildAffixCards = function (n) {
    var r = this.run, W = r.W, self = this;
    var pool = this._affixPool(r.weapon.key, r.t, false);
    // 权重：可升级的已拥有词条优先；pistol 追踪/汲取/致命更常见
    var cand = [];
    for (var i = 0; i < pool.length; i++) {
      var id = pool[i]; var lv = num(r.weapon.affixes[id], 0);
      if (lv >= 5) continue;
      var w = lv > 0 ? 1.15 : 1.0;
      if (r.weapon.key === 'pistol' && (id === 'homing' || id === 'leech' || id === 'crit')) w *= 2.2;
      if (r.weapon.key === 'hammer' && (id === 'chain' || id === 'area')) w *= 2;
      cand.push({ id: id, w: w });
    }
    var out = [];
    while (out.length < n && cand.length) {
      var total = 0; for (var a = 0; a < cand.length; a++) total += cand[a].w;
      var roll = this.rng() * total, acc = 0, idx = 0;
      for (var b = 0; b < cand.length; b++) { acc += cand[b].w; if (roll <= acc) { idx = b; break; } }
      var pick = cand.splice(idx, 1)[0];
      out.push(this._makeAffixCard(pick.id));
    }
    return out;
  };
  Game.prototype._makeAffixCard = function (id) {
    var r = this.run, a = this._row('affixes', id);
    var lv = num(r.weapon.affixes[id], 0);
    return { kind: 'affix', id: id, name: a.name, desc: a.desc || ('每层：' + this._modText(a.modifiers)), tier: 0, color: this._tierColor(0), level: lv, next: lv + 1, isNew: lv === 0, maxLevel: 5 };
  };

  Game.prototype._buildLevelCards = function () {
    var r = this.run, self = this, t = r.t;
    var n = num(this._cfg('offers.count', 4), 4);
    var cards = [];
    // 先保底 1 张新词条（若武器词条少于 2 个）
    var ownedAff = Object.keys(r.weapon.affixes).length;
    if (ownedAff < 2) {
      var poolNew = this._affixPool(r.weapon.key, t, false).filter(function (id) { return !r.weapon.affixes[id]; });
      if (poolNew.length) {
        // 优先非武器专属
        var plain = poolNew.filter(function (id) { var a = self._row('affixes', id); return !(isArr(a.only) && a.only.length); });
        var pickP = (plain.length ? plain : poolNew);
        cards.push(this._makeAffixCard(pickP[Math.floor(this.rng() * pickP.length) % pickP.length]));
      }
    }
    var guard = 0;
    while (cards.length < n && guard < 80) {
      guard++;
      var c = this._rollOneCard(t);
      if (!c) continue;
      var dup = false;
      for (var i = 0; i < cards.length; i++) if (cards[i].kind === c.kind && cards[i].id === c.id) { dup = true; break; }
      if (dup) continue;
      cards.push(c);
    }
    return cards;
  };
  Game.prototype._rollOneCard = function (t) {
    var r = this.run, self = this;
    // 候选池：[权重, 生成函数]
    var bag = [];
    // 词条
    var affPool = this._affixPool(r.weapon.key, t, false).filter(function (id) { return num(r.weapon.affixes[id], 0) < 5; });
    var affW = 4.2;
    // 天赋
    var perks = this._list('perks');
    var perkW = 2.6;
    // 恩泽（全局，一次性）
    var boons = this._list('boons').filter(function (b) { return b.kind === 'boon' && !r.boons[shortId(b.id)]; });
    var boonW = boons.length ? 0.85 : 0;
    // 传说恩泽
    var legendW = (!r.weapon.legend && (t >= 240 || r.weapon.level >= 4)) ? 0.9 : 0;
    // 稀有（崇高）
    var rareW = 0;
    if (t >= 100) {
      var exalt = this._list('rares').filter(function (x) { return x.grade === 'exalted' && r.rares.indexOf(shortId(x.id)) < 0; });
      if (exalt.length) rareW = (num(this._cfg('rares.exalted', 0.012), 0.012) * 100) * 0.16 + 0.35;
    }
    // 神话
    var mythW = 0;
    if (t >= 300) {
      var myth = this._list('rares').filter(function (x) { return x.grade === 'mythic' && r.rares.indexOf(shortId(x.id)) < 0; });
      if (myth.length) mythW = 0.05;
    }
    var total = affW + perkW + boonW + legendW + rareW + mythW;
    var roll = this.rng() * total;
    if (roll < affW) {
      if (!affPool.length) return null;
      var id = affPool[Math.floor(this.rng() * affPool.length) % affPool.length];
      return this._makeAffixCard(id);
    }
    roll -= affW;
    if (roll < perkW) {
      var prow = perks[Math.floor(this.rng() * perks.length) % perks.length]; var pk = shortId(prow.id);
      var lv = num(r.perks[pk], 0);
      return { kind: 'perk', id: pk, name: prow.name, desc: prow.desc || this._modText(prow.modifiers), tier: 1, color: this._tierColor(1), level: lv, next: lv + 1, isNew: lv === 0, maxLevel: 99 };
    }
    roll -= perkW;
    if (roll < boonW && boons.length) {
      var b = boons[Math.floor(this.rng() * boons.length) % boons.length]; var bk = shortId(b.id);
      return { kind: 'boon', id: bk, name: b.name, desc: b.desc || this._modText(b.modifiers), tier: 2, color: this._tierColor(2), level: 0, next: 1, isNew: true, maxLevel: 1 };
    }
    roll -= boonW;
    if (roll < legendW) {
      var lrow = this._row('boons', r.weapon.key);
      if (lrow && lrow.kind === 'legend') return { kind: 'legend', id: r.weapon.key, name: lrow.name, desc: lrow.desc || this._modText(lrow.modifiers), tier: 3, color: this._tierColor(3), level: 0, next: 1, isNew: true, maxLevel: 1 };
      return null;
    }
    roll -= legendW;
    if (roll < rareW) {
      var exalt2 = this._list('rares').filter(function (x) { return x.grade === 'exalted' && r.rares.indexOf(shortId(x.id)) < 0; });
      if (!exalt2.length) return null;
      var xr = exalt2[Math.floor(this.rng() * exalt2.length) % exalt2.length]; var xk = shortId(xr.id);
      return { kind: 'exalted', id: xk, name: xr.name, desc: xr.desc || this._modText(xr.modifiers), tier: 3, color: this._tierColor(3), level: 0, next: 1, isNew: true, maxLevel: 1 };
    }
    if (mythW > 0) {
      var myth2 = this._list('rares').filter(function (x) { return x.grade === 'mythic' && r.rares.indexOf(shortId(x.id)) < 0; });
      if (!myth2.length) return null;
      var mr = myth2[Math.floor(this.rng() * myth2.length) % myth2.length]; var mk = shortId(mr.id);
      return { kind: 'mythic', id: mk, name: mr.name, desc: mr.desc || this._modText(mr.modifiers), tier: 4, color: this._tierColor(4), level: 0, next: 1, isNew: true, maxLevel: 1 };
    }
    return null;
  };
  Game.prototype._modText = function (mods) {
    if (!isArr(mods)) return '';
    var out = [];
    for (var i = 0; i < mods.length; i++) {
      var m = mods[i];
      var label = STAT_LABEL[m.stat] || m.stat;
      var v = num(m.value, 0);
      if (m.op === 'add') out.push(label + ' +' + (Math.abs(v) < 1 ? Math.round(v * 1000) / 10 + '%' : v));
      else if (m.op === 'pct') out.push(label + ' +' + Math.round(v * 100) + '%');
      else out.push(label + ' ×' + v);
    }
    return out.join('，');
  };
  var STAT_LABEL = { dmg: '伤害', rate: '射速', proj: '弹道', pierce: '穿透', cc: '暴击率', cm: '暴击伤害', area: '范围', range: '射程', pspeed: '弹速', ls: '吸血', explode: '爆裂', burn: '灼烧', bleed: '裂伤', frost: '冻伤', poison: '中毒', rot: '腐蚀', madness: '癫狂', chain: '连锁', arc: '电弧', bounce: '弹射', homing: '追踪', split: '迸裂', execute: '斩杀', maxHp: '最大生命', regen: '每秒回复', dmgTaken: '受到伤害', speed: '移速', pickup: '拾取范围', xp: '经验', gold: '金币', cdr: '冷却缩减', lsCapMul: '吸血上限', procMul: '异常强度', dual: '双持', clone: '幻身', halo: '圣环', heavy: '重击', wave: '罡气', afterimage: '残影', shadow: '幽影', barrier: '护盾', guard: '守护', retal: '反伤', deathPool: '亡者之花', lava: '熔岩', chainBoom: '连环引信', smite: '天罚', berserk: '狂战', drain: '生命流失', enemySpd: '敌人移速', healMul: '治疗效果', hpFix: '生命固定', orbitR: '斧长', cone: '扇面', dogs: '伙伴犬', luck: '幸运' };

  Game.prototype._buildPactCards = function (tier) {
    var r = this.run, rows = this._list('pacts'), pool = [];
    for (var i = 0; i < rows.length; i++) {
      var p = rows[i]; var id = shortId(p.id);
      if (r.pacts.indexOf(id) >= 0) continue;
      pool.push(id);
    }
    var out = [];
    while (out.length < 3 && pool.length) {
      var idx = Math.floor(this.rng() * pool.length) % pool.length;
      var id2 = pool.splice(idx, 1)[0], row = this._row('pacts', id2);
      out.push({ kind: 'pact', id: id2, name: row.name, tier: 3, color: row.mythic ? '#ff3a46' : this._tierColor(3), desc: '', good: this._modText(row.good_modifiers), bad: this._modText(row.bad_modifiers), mythic: !!row.mythic, reward: num(row.reward_bonus, 0) });
    }
    return out;
  };
  Game.prototype._openPact = function () { this.run.offerQueue.push({ type: 'pact', tier: 4 }); this._nextOffer(); };
  Game.prototype._openAffixPick = function () { this.run.offerQueue.push({ type: 'affixpick' }); this._nextOffer(); };

  // 选卡
  Game.prototype.chooseCard = function (index) {
    var r = this.run; var pd = r.pending; if (!pd || pd.type !== 'levelup') return { ok: false };
    var c = pd.cards[index]; if (!c) return { ok: false, error: 'bad_index' };
    if (c.kind === 'affix') r.weapon.affixes[c.id] = num(r.weapon.affixes[c.id], 0) + 1;
    else if (c.kind === 'perk') r.perks[c.id] = num(r.perks[c.id], 0) + 1;
    else if (c.kind === 'boon') r.boons[c.id] = 1;
    else if (c.kind === 'legend') r.weapon.legend = true;
    else if (c.kind === 'exalted' || c.kind === 'mythic') { if (r.rares.indexOf(c.id) < 0) r.rares.push(c.id); }
    r.pending = null;
    this._recalc(false);
    // 导演：升级卡 → 爽感窗口 + 追赶延迟（原版 pick：addRelief('levelUp') + withLag('levelUp')；gain 用估值 0.06，传说/恩泽 0.25）
    var gain = (c.kind === 'legend' || c.kind === 'boon') ? 0.25 : 0.06;
    if (c.kind !== 'weapon') this._dirAddRelief(c.kind === 'legend' ? 'chest' : 'levelUp', gain);
    this._dirAddLag((c.kind === 'legend' || c.kind === 'boon') ? 'boon' : 'levelUp', gain);
    this._nextOffer();
    return { ok: true, card: c };
  };
  Game.prototype.rerollCards = function () {
    var r = this.run; var pd = r.pending; if (!pd || pd.type !== 'levelup' || !pd.rerolls) return { ok: false };
    pd.rerolls--; pd.cards = this._buildLevelCards();
    this._sfx('click');
    return { ok: true, rerolls: pd.rerolls };
  };
  Game.prototype.choosePact = function (index) {
    var r = this.run; var pd = r.pending; if (!pd || pd.type !== 'pact') return { ok: false };
    if (index === -1 || index === null) { r.pending = null; this._nextOffer(); return { ok: true, skipped: true }; }
    var c = pd.cards[index]; if (!c) return { ok: false };
    r.pacts.push(c.id);
    r.pending = null; this._recalc(false);
    this._dirAddLag('pact', 0.15);   // 原版：契约进 withLag('pact')
    this._nextOffer();
    this._log('契约', '签下「' + c.name + '」');
    return { ok: true, card: c };
  };
  Game.prototype.chooseAffixPick = function (index) {
    var r = this.run; var pd = r.pending; if (!pd || pd.type !== 'affixpick') return { ok: false };
    if (index === -1 || index === null) { r.pending = null; this._nextOffer(); return { ok: true, skipped: true }; }
    var c = pd.cards[index]; if (!c) return { ok: false };
    r.weapon.affixes[c.id] = num(r.weapon.affixes[c.id], 0) + 1;
    r.pending = null; this._recalc(false);
    this._dirAddLag('shop', 0.06);   // 词条商 = 商店渠道，走 shop 档追赶延迟
    this._nextOffer();
    return { ok: true, card: c };
  };
  Game.prototype.merchantBuy = function (key) {
    var r = this.run; var pd = r.pending; if (!pd || pd.type !== 'merchant') return { ok: false };
    var opt = null; for (var i = 0; i < pd.options.length; i++) if (pd.options[i].key === key) opt = pd.options[i];
    if (!opt) return { ok: false };
    if (r.gold < opt.cost) return { ok: false, error: 'gold' };
    r.gold -= opt.cost;
    if (key === 'heal') { this._healHero(r.player.maxHp * 0.4); this._sfx('heal'); }
    else if (key === 'relic') { this._grantRelic(); this._dirAddLag('shop', 0.06); }
    else if (key === 'affix') { var cs = this._buildAffixCards(1); if (cs.length) { var c = cs[0]; r.weapon.affixes[c.id] = num(r.weapon.affixes[c.id], 0) + 1; this._recalc(false); this._sfx('affix'); this._dirAddLag('shop', 0.06); this._log('商人', '词条「' + c.name + '」+1'); } }
    // 只能买一样：买完商人离开
    r.pending = null;
    return { ok: true };
  };
  Game.prototype.closePending = function () {
    var r = this.run; if (!r.pending) return;
    if (r.pending.type === 'merchant' || r.pending.type === 'pact' || r.pending.type === 'affixpick') { r.pending = null; this._nextOffer(); }
  };

  // ---------- 主动道具 ----------
  Game.prototype.useActive = function () {
    var r = this.run; if (!r || !r.active || r.pending || r.paused || this.phase !== 'running') return { ok: false };
    var a = r.active; if (a.timer > 0) return { ok: false, error: 'cooldown' };
    var W = r.W, p = r.player, S = r.stats;
    var lv = a.lv || 1;
    var dc = this._statusDurCfg();
    a.timer = a.cd * (1 - S.cdr);
    var fx = r.fx;
    if (a.key === 'heal') { this._healHero(p.maxHp * 0.35); this._sfx('heal'); fx.push({ type: 'ring', x: p.x, y: p.y, r: 44, ttl: 0.35, t: 0, color: '#7be07b' }); }
    else if (a.key === 'nova') {
      this._sfx('freeze');
      fx.push({ type: 'ring', x: p.x, y: p.y, r: 130, ttl: 0.45, t: 0, color: '#7fd4ff' });
      this._nearbyEnemies(p.x, p.y, 130, null).forEach(function (e) { if (!e.isBoss) e.freezeT = Math.max(e.freezeT, dc.novaFreeze); else e.stunT = Math.max(e.stunT, dc.novaBossStun); this._heroHitEnemy(e, 2 * W.dmg, { source: 'nova', noCrit: true }); }, this);
    } else if (a.key === 'aegis') { this._sfx('shield'); r.buff.invulnT = 3; p.invuln = 3; fx.push({ type: 'ring', x: p.x, y: p.y, r: 40, ttl: 0.5, t: 0, color: '#ffe08a' }); }
    else if (a.key === 'blink') {
      this._sfx('blink');
      var len = Math.sqrt(p.moveX * p.moveX + p.moveY * p.moveY);
      var bx = len > 0.1 ? p.moveX / len : p.faceX, by = len > 0.1 ? p.moveY / len : 0;
      p.x = clamp(p.x + bx * 150, 24, WORLD - 24); p.y = clamp(p.y + by * 150, 24, WORLD - 24);
      p.invuln = Math.max(p.invuln, 0.4); fx.push({ type: 'ring', x: p.x, y: p.y, r: 38, ttl: 0.3, t: 0, color: '#e0f4ff' });
    } else if (a.key === 'storm') {
      for (var i = 0; i < 10; i++) this._scheduleStrike(0.15 * i, 2.5 * W.dmg * lv, 46);
    } else if (a.key === 'meteor') {
      for (var m = 0; m < 3; m++) this._scheduleMeteor(0.25 * m, 4 * W.dmg * lv, 80);
    } else if (a.key === 'frenzy') { this._sfx('powerup'); r.buff.frenzyT = 5; fx.push({ type: 'ring', x: p.x, y: p.y, r: 42, ttl: 0.4, t: 0, color: '#ffd84a' }); }
    else if (a.key === 'blackhole') {
      this._sfx('boom');
      fx.push({ type: 'ring', x: p.x, y: p.y, r: 150, ttl: 0.6, t: 0, color: '#b388ff' });
      this._nearbyEnemies(p.x, p.y, 150, null).forEach(function (e) { if (!e.isBoss && !e.isElite) { e.stunT = Math.max(e.stunT, dc.blackholeStun); } else e.slowT = dc.blackholeSlow; this._heroHitEnemy(e, 3 * W.dmg * lv, { source: 'blackhole' }); }, this);
    }
    this._log('主动', a.name);
    return { ok: true, key: a.key };
  };
  Game.prototype._scheduleStrike = function (delay, dmg, radius) {
    var self = this;
    this.run.timers = this.run.timers || [];
    this.run.timers.push({ t: delay, fn: function () {
      var r = self.run; if (!r || self.phase !== 'running') return;
      var list = r.enemies.filter(function (e) { return e.alive; }); if (!list.length) return;
      var e = list[Math.floor(self.rng() * list.length) % list.length];
      r.fx.push({ type: 'bolt', x: e.x, y: e.y, ttl: 0.25, t: 0, color: '#8fd3ff' });
      r.fx.push({ type: 'ring', x: e.x, y: e.y, r: radius, ttl: 0.2, t: 0, color: '#bfe6ff' });
      self._sfx('zap');
      self._nearbyEnemies(e.x, e.y, radius, null).forEach(function (o) { self._heroHitEnemy(o, dmg, { source: 'storm', noCrit: false }); });
    } });
  };
  Game.prototype._scheduleMeteor = function (delay, dmg, radius) {
    var self = this;
    this.run.timers = this.run.timers || [];
    this.run.timers.push({ t: delay, fn: function () {
      var r = self.run; if (!r || self.phase !== 'running') return;
      var list = r.enemies.filter(function (e) { return e.alive; }); if (!list.length) return;
      var e = list[Math.floor(self.rng() * list.length) % list.length];
      r.fx.push({ type: 'meteor', x: e.x, y: e.y, ttl: 0.35, t: 0, color: '#ff9a4d' });
      r.fx.push({ type: 'ring', x: e.x, y: e.y, r: radius, ttl: 0.3, t: 0, color: '#ffb46b' });
      self._sfx('boom');
      self._nearbyEnemies(e.x, e.y, radius, null).forEach(function (o) { self._heroHitEnemy(o, dmg, { source: 'meteor' }); });
    } });
  };

  // ---------- 玩家受伤 ----------
  Game.prototype._damagePlayer = function (raw, opts) {
    var r = this.run, p = r.player, S = r.stats, b = r.buff;
    if (this.phase !== 'running' || r.pending) return { ok: false };
    if (p.invuln > 0 || p.iframes > 0) return { ok: false, error: 'iframe' };
    var dmg = raw * S.dmgTaken;
    // 护盾先吃
    if (r.shield > 0) {
      var absorb = Math.min(r.shield, dmg); r.shield -= absorb; dmg -= absorb;
      if (dmg <= 0) { this._sfx('shield'); p.iframes = 0.15; return { ok: true, absorbed: absorb }; }
    }
    // 偷袭来源：取最近的伤害来源敌人 id（用于 GM007）
    var srcId = null;
    var list = r.enemies, bd = 1e9;
    for (var i = 0; i < list.length; i++) { var e = list[i]; if (!e.alive) continue; var d = dist(p.x, p.y, e.x, e.y); if (d < bd) { bd = d; srcId = e.id; } }
    var res;
    if (srcId) res = this.gm007.applyDamage(srcId, 'hero', { physical_damage: dmg, can_crit: false, can_dodge: false, tags: ['enemy_hit'] });
    if (!res || !res.ok) { res = this.gm007.applyDamage('', 'hero', { physical_damage: dmg, can_crit: false, can_dodge: false, tags: ['env_hit'] }); }
    if (!res || !res.ok) return res || { ok: false };
    p.hp = res.hp_after; p.iframes = num(this._cfg('player.iframes', 0.3), 0.3); p.hitT = 0.25;
    this._sfx('hurt');
    r.stats0.taken += res.amount || 0;
    this._floater(p.x, p.y - 46, '-' + Math.round(res.amount || dmg), '#ff5b5b', false);
    this.gm018.trigger_flash('hero', { color: '#ff4d4d', alpha: 0.7, duration: 0.15 });
    // 报复之刺
    if (S.retal > 0) {
      var n = 3 + 3 * Math.round(S.retal);
      r.fx.push({ type: 'ring', x: p.x, y: p.y, r: 50, ttl: 0.25, t: 0, color: '#a8ecff' });
      for (var k = 0; k < n; k++) {
        var tgt = list[Math.floor(this.rng() * list.length) % list.length];
        var ang = tgt ? rad(angleTo(p.x, p.y, tgt.x, tgt.y)) : rad(k * 360 / n);
        r.bullets.push({ x: p.x, y: p.y, vx: Math.cos(ang) * 420, vy: Math.sin(ang) * 420, r: 4, dmg: r.W.dmg, pierce: 0, life: 0.8, hit: {}, bounce: 0, split: 0, homing: 1, explode: 0, explodeR: 0, color: '#a8ecff', kind: 'retal', arcT: 9, knock: 6, dead: false });
      }
    }
    if (p.hp <= 0) { this._endRun('lose'); }
    return res;
  };

  // ---------- 特效 / 飘字 ----------
  Game.prototype._floater = function (x, y, text, color, big) {
    var r = this.run; var maxN = num(this._cfg('perf.maxNumbers', 80), 80);
    r.floaters.push({ x: x, y: y, text: text, color: color || '#fff', big: !!big, ttl: 0.8, t: 0 });
    if (r.floaters.length > maxN) r.floaters.splice(0, r.floaters.length - maxN);
  };
  Game.prototype._fxRing = function (x, y, r, color, ttl) { this.run.fx.push({ type: 'ring', x: x, y: y, r: r, ttl: ttl || 0.3, t: 0, color: color || '#fff' }); };
  Game.prototype._updateFx = function (dt) {
    var r = this.run;
    for (var i = r.fx.length - 1; i >= 0; i--) { var f = r.fx[i]; f.t += dt; f.ttl -= dt; if (f.ttl <= 0) r.fx.splice(i, 1); }
    for (var j = r.floaters.length - 1; j >= 0; j--) { var fl = r.floaters[j]; fl.t += dt; fl.ttl -= dt; fl.y -= 28 * dt; if (fl.ttl <= 0) r.floaters.splice(j, 1); }
    if (r.flame) { r.flame.ttl -= dt; if (r.flame.ttl <= 0) r.flame = null; }
    if (r.beam) { r.beam.ttl -= dt; if (r.beam.ttl <= 0) r.beam = null; }
    if (r.timers && r.timers.length) {
      for (var k = r.timers.length - 1; k >= 0; k--) { var tm = r.timers[k]; tm.t -= dt; if (tm.t <= 0) { var fn = tm.fn; r.timers.splice(k, 1); fn(); } }
    }
  };

  // ---------- 结算 ----------
  Game.prototype._endRun = function (result) {
    if (this.phase !== 'running') return;
    var r = this.run;
    this.phase = 'result';
    var diff = r.diff || { gold: 1, name: '普通' };
    var win = result === 'win';
    this._sfx(win ? 'win' : 'lose');
    var goldGain = Math.round(r.gold * (diff.gold || 1) + (win ? 120 : 25) + r.kills * 0.35 + r.t / 12);
    this.meta.gold = (this.meta.gold || 0) + goldGain;
    this.meta.runs = (this.meta.runs || 0) + 1;
    var rec = { result: result, time: round3(r.t), kills: r.kills, level: r.level, diff: diff.id, diffName: diff.name, hero: r.hero.id, heroName: r.hero.name, weapon: r.weapon.key, weaponName: r.W.name, gold: goldGain, bosses: r.bossesKilled || 0 };
    if (!this.meta.best || goldGain > (this.meta.best.gold || 0) || (win && !this.meta.best.win)) this.meta.best = rec;
    this.saveMeta();
    this.result = rec;
    if (win) this._log('胜利', '守住了！');
    return rec;
  };

  // ---------- 对外快照（UI / 测试） ----------
  Game.prototype.getSnapshot = function () {
    var r = this.run; if (!r) return { phase: this.phase, meta: deepCopy(this.meta) };
    var p = r.player;
    var affixes = []; var ak = Object.keys(r.weapon.affixes);
    for (var i = 0; i < ak.length; i++) { var a = this._row('affixes', ak[i]); affixes.push({ id: ak[i], name: a ? a.name : ak[i], level: r.weapon.affixes[ak[i]] }); }
    var rel = []; for (var j = 0; j < r.relicList.length; j++) { var rl = this._row('relics', r.relicList[j]); rel.push({ id: r.relicList[j], name: rl ? rl.name : r.relicList[j], tag: rl ? rl.tag : '' }); }
    return {
      phase: this.phase, t: round3(r.t), diff: r.diff.id, hero: r.hero.id, heroName: r.hero.name,
      diffDyn: r.diffDyn ? { timer: round3(r.diffDyn.timer), stacks: r.diffDyn.stacks, hpMul: round3(r.diffDyn.hpMul), speedMul: round3(r.diffDyn.speedMul), attackMul: round3(r.diffDyn.attackMul), rangedDmgAdd: round3(r.diffDyn.rangedDmgAdd) } : null,
      hp: p.hp, maxHp: p.maxHp, level: r.level, xp: Math.floor(r.xp), xpNext: r.xpNext, kills: r.kills, gold: r.gold,
      weapon: { key: r.weapon.key, name: r.W.name, behavior: r.W.behavior, level: r.weapon.level, legend: r.weapon.legend, artifact: r.weapon.artifact, affixes: affixes },
      relics: rel, sets: deepCopy(r.setCounts || {}), pacts: r.pacts.slice(), rares: r.rares.slice(),
      active: r.active ? { key: r.active.key, name: r.active.name, timer: round3(r.active.timer), cd: r.active.cd, lv: r.active.lv } : null,
      enemies: r.enemies.length, boss: r.boss ? { name: r.boss.name, hp: r.boss.hp, maxHp: r.boss.maxHp, key: r.boss.key } : null,
      pending: r.pending ? { type: r.pending.type, title: r.pending.title, cards: r.pending.cards ? r.pending.cards.map(function (c) { return { kind: c.kind, id: c.id, name: c.name, tier: c.tier, color: c.color }; }) : null, rerolls: r.pending.rerolls } : null,
      stats: { dmg: round3(r.stats.dmg), rate: round3(r.stats.rate), proj: r.stats.proj, cc: round3(this.run.W.cc), cm: round3(this.run.W.cm), ls: round3(r.stats.ls), speed: round3(r.stats.speed), area: round3(r.stats.area), maxHp: r.stats.maxHp },
      stats0: deepCopy(r.stats0), result: this.result
    };
  };

  return {
    Game: Game, createGame: function (o) { return new Game(o); }, HEROES: HEROES, WORLD: WORLD,
    shortId: shortId, WEAPON_BY_HERO: WEAPON_BY_HERO, buildIndex: buildIndex
  };
});