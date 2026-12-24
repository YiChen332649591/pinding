/* 三间地牢 ARPG · 标准包小样核心 v0.3.0（UMD，浏览器 / Node 共用）
 * 接入：GM001 存读档 / GM003 角色属性 / GM004 玩家角色 / GM005 敌人角色 / GM007 战斗结算 / GM008 场景 /
 *       GM018 角色美术 / GM019 场景美术 / GM020 怪物感知与行为 / GM021 动作状态机 / GM022 攻击命中判定 / GM025 对局流程
 * 内容：1 套 4 名可选人物 + 5 种普通怪物 + 1 个双阶段 BOSS，三间房连续通关
 * 纯逻辑：不访问 DOM / 图片 / 网络 / 真实时钟 / 随机数（GM007 使用固定种子）
 * v0.2：场景 24×15 格（768×480，较 v1 放大 1.5 倍）+ 英雄小武器定义 +
 *       怪物/BOSS 统一 4×4 四向多帧精灵表（待机 4 帧循环 + 四向位移/八向移动向量）
 * v0.3：怪物/BOSS 尸体处理——死亡定格 0.18s 后隐藏/亮闪交替 3 次，0.90s 后移出绘制列表消失
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    var gm004 = require('./vendor/gm004_player_core.js');
    module.exports = factory({
      GM001: require('./vendor/gm001_save_core.js'),
      GM003: require('./vendor/gm003_stats_core.js'),
      GM004: (gm004 && gm004.createPlayerCharacter) ? gm004 : globalThis.GM004Core,
      GM005: require('./vendor/gm005_enemy_core.js'),
      GM007: require('./vendor/gm007_combat_core.js'),
      GM008: require('./vendor/gm008_scene_core.js'),
      GM018: require('./vendor/gm018_actor_art_core.js'),
      GM019: require('./vendor/gm019_scene_art_core.js'),
      GM020: require('./vendor/gm020_enemy_behavior_core.js'),
      GM021: require('./vendor/gm021_actor_action_core.js'),
      GM022: require('./vendor/gm022_attack_hit_core.js'),
      GM025: require('./vendor/gm025_run_flow_core.js')
    }, null);
  } else {
    root.DUNGEON_ARPG_CORE = factory(null, root);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (bundledCores, root) {
  'use strict';

  var SCHEMA = 'gameplug.dungeon_arpg/1.0';
  var SAVE_SCHEMA = 'gameplug.dungeon_arpg_save/1.0';
  var TILE = 32, COLS = 24, ROWS = 15; // v1.1：场景较 v1 的 16×10 放大 1.5 倍（768×480）
  var WORLD_W = COLS * TILE, WORLD_H = ROWS * TILE;
  var VIEW_W = 512, VIEW_H = 320; // 画布可视窗口（世界坐标），相机跟随主角

  var DIR_VEC = [[0, 1], [0, -1], [-1, 0], [1, 0]]; // 0 下 1 上 2 左 3 右（与精灵表列一致）
  var DIR_NAMES = ['down', 'up', 'left', 'right'];
  var DIR_ANGLE = [90, 270, 180, 0]; // GM022：0°=+x，顺时针
  var FACING8_NAMES = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];

  // v1.2 尸体处理：怪物/BOSS 死亡后先定格 0.18s，再隐藏/亮闪交替 3 次（每次 0.24s），共 0.90s 后尸体从画面消失
  var CORPSE_BLINK_HOLD = 0.18;
  var CORPSE_BLINK_HALF = 0.12;
  var CORPSE_BLINK_COUNT = 3;
  var CORPSE_BLINK_TOTAL = CORPSE_BLINK_HOLD + CORPSE_BLINK_COUNT * 2 * CORPSE_BLINK_HALF;
  function corpsePhaseAt(elapsed) {
    var t = Math.max(0, Number(elapsed) || 0);
    if (t >= CORPSE_BLINK_TOTAL) return { state: 'gone', visible: false, flash: false, gone: true };
    if (t < CORPSE_BLINK_HOLD) return { state: 'corpse', visible: true, flash: false, gone: false };
    var cycle = CORPSE_BLINK_HALF * 2;
    var idx = Math.min(CORPSE_BLINK_COUNT - 1, Math.floor((t - CORPSE_BLINK_HOLD) / cycle));
    var within = (t - CORPSE_BLINK_HOLD) - idx * cycle;
    var on = within >= CORPSE_BLINK_HALF; // 每轮：先隐藏半拍，再亮闪半拍
    return { state: on ? 'flash_on' : 'flash_off', visible: on, flash: on, gone: false };
  }

  var ACTION_STATES = ['idle', 'walk', 'run', 'jump', 'attack', 'hit', 'knockdown', 'dead', 'dodge', 'getup'];
  var ACTION_LABELS = {
    idle: '站立', walk: '行走', run: '跑步', jump: '跳跃', attack: '攻击',
    hit: '受击', knockdown: '倒地', dead: '死亡', dodge: '闪避', getup: '起身',
    cast: '施法', guard: '防御', fall: '下落', land: '落地'
  };
  var BEHAVIOR_LABELS = {
    idle: '待机', alert: '警戒', patrol: '巡逻', investigate: '调查',
    search: '搜索', chase: '追击', return: '返回', dead: '死亡'
  };

  var HERO_DEFS = [
  {
    "id": "knight",
    "name": "银甲剑士",
    "short": "剑士",
    "tag": "均衡",
    "sheet": "hero_knight",
    "weapon": {
      "id": "sword",
      "name": "长剑",
      "assetId": "weapon_sword",
      "src": "assets/weapon_sword.png"
    },
    "maxHp": 999,
    "speed": 112,
    "radius": 8,
    "damage": 26,
    "attackKind": "melee",
    "attackDef": "hero_slash",
    "defense": 2,
    "critRate": 600,
    "style": "#60a5fa",
    "desc": "近战扇形 · 攻守均衡"
  },
  {
    "id": "berserker",
    "name": "赤焰狂战",
    "short": "狂战",
    "tag": "高攻",
    "sheet": "hero_berserker",
    "weapon": {
      "id": "axe",
      "name": "双刃战斧",
      "assetId": "weapon_axe",
      "src": "assets/weapon_axe.png"
    },
    "maxHp": 108,
    "speed": 118,
    "radius": 8,
    "damage": 34,
    "attackKind": "melee",
    "attackDef": "hero_slash",
    "defense": 0,
    "critRate": 1000,
    "style": "#fb923c",
    "desc": "近战重砍 · 玻璃大炮"
  },
  {
    "id": "ranger",
    "name": "苍蓝游侠",
    "short": "游侠",
    "tag": "远程",
    "sheet": "hero_ranger",
    "weapon": null,
    "maxHp": 96,
    "speed": 126,
    "radius": 8,
    "damage": 20,
    "attackKind": "arrow",
    "attackDef": "hero_arrow",
    "defense": 0,
    "critRate": 900,
    "style": "#38bdf8",
    "desc": "远程箭矢 · 自动瞄准最近敌人"
  },
  {
    "id": "guardian",
    "name": "金甲守卫",
    "short": "守卫",
    "tag": "坦克",
    "sheet": "hero_guardian",
    "weapon": {
      "id": "hammer",
      "name": "战锤",
      "assetId": "weapon_hammer",
      "src": "assets/weapon_hammer.png"
    },
    "maxHp": 162,
    "speed": 96,
    "radius": 9,
    "damage": 22,
    "attackKind": "melee",
    "attackDef": "hero_slash",
    "defense": 6,
    "critRate": 300,
    "style": "#facc15",
    "desc": "近战横扫 · 血厚防高"
  }
];

  // 5 种普通怪物 + 1 个 BOSS
  var ENEMY_DEFS = {
    slime: {
      type: 'slime', name: '史莱姆', sheet: 'slime', maxHp: 34, speed: 52, radius: 10,
      damage: 5, defense: 0, attackKind: 'melee', attackDef: 'enemy_slash', attackRange: 30,
      attackCooldown: 1.35, profileId: 'slime_passive', drawSize: 38, heavy: false, singleSheet: false
    },
    imp: {
      type: 'imp', name: '火魔', sheet: 'imp', maxHp: 40, speed: 70, radius: 10,
      damage: 7, defense: 0, attackKind: 'projectile', attackDef: 'imp_fireball', attackRange: 108,
      attackCooldown: 1.7, profileId: 'imp_active', drawSize: 38, heavy: false, singleSheet: false
    },
    ghost: {
      type: 'ghost', name: '幽灵', sheet: 'ghost', maxHp: 38, speed: 92, radius: 9,
      damage: 7, defense: 0, attackKind: 'melee', attackDef: 'enemy_slash', attackRange: 30,
      attackCooldown: 1.15, profileId: 'ghost_active', drawSize: 38, heavy: false, singleSheet: false
    },
    spider: {
      type: 'spider', name: '毒蛛', sheet: 'spider', maxHp: 42, speed: 84, radius: 10,
      damage: 8, defense: 0, attackKind: 'melee', attackDef: 'enemy_slash', attackRange: 30,
      attackCooldown: 1.1, profileId: 'spider_active', drawSize: 38, heavy: false, singleSheet: false
    },
    ogre: {
      type: 'ogre', name: '食人魔', sheet: 'ogre', maxHp: 95, speed: 50, radius: 13,
      damage: 14, defense: 2, attackKind: 'melee', attackDef: 'ogre_slam', attackRange: 46,
      attackCooldown: 1.65, profileId: 'ogre_active', drawSize: 48, heavy: true, singleSheet: false
    },
    dragon: {
      type: 'dragon', name: '深渊魔龙', sheet: 'boss_demon', maxHp: 220, speed: 44, radius: 19,
      damage: 9, defense: 3, attackKind: 'melee', attackDef: 'boss_melee', attackRange: 68,
      attackCooldown: 2.0, profileId: 'boss_phase1', drawSize: 92, heavy: true, singleSheet: false, isBoss: true,
      volleyDamage: 5, novaDamage: 8, phase2At: 0.55, phase2SpeedMul: 1.2
    }
  };

  // v1.1：房间按 1.5 倍放大到 24×15 格（768×480），全部点位/石柱/火把/出入口同步 ×1.5
  var ROOMS = [
    {
      id: 'room1', name: '入口厅', subtitle: '史莱姆（被动）· 火魔（主动视锥）',
      pillars: [[6, 4], [17, 4], [6, 10], [17, 10]],
      torches: [[4, 0], [12, 0], [20, 0]],
      spawn: { x: 384, y: 411 }, portal: { x: 384, y: 93 },
      enemies: [
        { id: 'slime_a', type: 'slime', x: 168, y: 231 },
        { id: 'slime_b', type: 'slime', x: 600, y: 231 },
        { id: 'imp_a', type: 'imp', x: 264, y: 156 },
        { id: 'imp_b', type: 'imp', x: 504, y: 156 }
      ]
    },
    {
      id: 'room2', name: '怪物巢穴', subtitle: '幽灵 · 毒蛛（听觉）· 食人魔（群体呼叫）',
      pillars: [[5, 3], [18, 3], [5, 8], [18, 8], [11, 6], [12, 6]],
      torches: [[3, 0], [12, 0], [20, 0]],
      spawn: { x: 384, y: 411 }, portal: { x: 384, y: 93 },
      enemies: [
        { id: 'ghost_a', type: 'ghost', x: 168, y: 168 },
        { id: 'ghost_b', type: 'ghost', x: 600, y: 168 },
        { id: 'spider_a', type: 'spider', x: 144, y: 336 },
        { id: 'spider_b', type: 'spider', x: 624, y: 336 },
        { id: 'ogre_a', type: 'ogre', x: 384, y: 168 }
      ]
    },
    {
      id: 'room3', name: '龙巢', subtitle: '深渊魔龙 · 双阶段 BOSS（55% 血进入狂暴）',
      pillars: [[3, 3], [20, 3], [3, 11], [20, 11]],
      torches: [[8, 0], [15, 0]],
      spawn: { x: 384, y: 411 }, portal: null,
      enemies: [
        { id: 'boss', type: 'dragon', x: 384, y: 250 } // 放在镜头初始可见区中部，进房先看到待机多帧
      ]
    }
  ];

  function clamp(n, a, b) { return n < a ? a : (n > b ? b : n); }
  function round3(n) { return Math.round(n * 1000) / 1000; }
  function deepCopy(v) { return JSON.parse(JSON.stringify(v)); }
  function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
  function angleTo(ax, ay, bx, by) {
    var deg = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
    deg = deg % 360; if (deg < 0) deg += 360; return deg;
  }
  function facingFromVec(dx, dy) {
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 3 : 2;
    return dy > 0 ? 0 : 1;
  }
  function facing8FromVec(dx, dy) {
    if (Math.abs(dx) + Math.abs(dy) < 0.0001) return 'S';
    var deg = Math.atan2(dy, dx) * 180 / Math.PI; // 0=E, 90=S（画布 y 向下）
    var idx = Math.round(deg / 45);
    idx = ((idx % 8) + 8) % 8;
    return FACING8_NAMES[idx];
  }
  function findHeroDef(id) {
    for (var i = 0; i < HERO_DEFS.length; i++) if (HERO_DEFS[i].id === id) return HERO_DEFS[i];
    return HERO_DEFS[0];
  }
  function isBlockedTileInRoom(room, col, row) {
    if (col <= 0 || row <= 0 || col >= COLS - 1 || row >= ROWS - 1) return true;
    if (!room) return false;
    for (var i = 0; i < room.pillars.length; i++) {
      if (room.pillars[i][0] === col && room.pillars[i][1] === row) return true;
    }
    return false;
  }
  function isBlockedTile(col, row) {
    var room = ROOMS[_activeRoomIndex];
    return isBlockedTileInRoom(room, col, row);
  }
  var _activeRoomIndex = 0;
  var _runSeq = 0;

  function resolveCores(explicit) {
    if (explicit) return explicit;
    if (bundledCores) return bundledCores;
    var r = root || {};
    return {
      GM001: r.GM001Core, GM003: r.GM003Core, GM004: r.GM004Core, GM005: r.GM005Core, GM007: r.GM007Core,
      GM008: r.GM008Core, GM018: r.GM018Core, GM019: r.GM019,
      GM020: r.GM020, GM021: r.GM021, GM022: r.GM022, GM025: r.GameplugRunFlow
    };
  }
  function validateCores(cores) {
    var missing = [];
    if (!cores.GM001 || typeof cores.GM001.createSaveStore !== 'function') missing.push('GM001');
    if (!cores.GM003 || typeof cores.GM003.createUnitStats !== 'function') missing.push('GM003');
    if (!cores.GM004 || typeof cores.GM004.createPlayerCharacter !== 'function') missing.push('GM004');
    if (!cores.GM005 || typeof cores.GM005.createEnemy !== 'function') missing.push('GM005');
    if (!cores.GM007 || typeof cores.GM007.createCombatSystem !== 'function') missing.push('GM007');
    if (!cores.GM008 || typeof cores.GM008.createSceneSystem !== 'function') missing.push('GM008');
    if (!cores.GM018 || typeof cores.GM018.create_actor_art !== 'function') missing.push('GM018');
    if (!cores.GM019 || typeof cores.GM019.createSceneArt !== 'function') missing.push('GM019');
    if (!cores.GM020 || typeof cores.GM020.createEnemyBehaviorSystem !== 'function') missing.push('GM020');
    if (!cores.GM021 || typeof cores.GM021.create_actor_action_system !== 'function') missing.push('GM021');
    if (!cores.GM022 || typeof cores.GM022.create_attack_hit_system !== 'function') missing.push('GM022');
    if (!cores.GM025 || typeof cores.GM025.RunState !== 'function' || typeof cores.GM025.FlowController !== 'function') missing.push('GM025');
    if (missing.length) throw new Error('缺少标准核心：' + missing.join(', '));
  }

  // ---------- 静态配置生成 ----------
  // 作用：把三间房地图转成 GM008 场景定义（网格、边界/石柱阻挡、出生点、传送门）
  function buildSceneDefs() {
    var blocked = [];
    for (var c = 0; c < COLS; c++) { blocked.push([c, 0]); blocked.push([c, ROWS - 1]); }
    for (var r = 0; r < ROWS; r++) { blocked.push([0, r]); blocked.push([COLS - 1, r]); }
    return ROOMS.map(function (room, idx) {
      var tiles = blocked.concat(room.pillars).map(function (p) { return [p[0], p[1]]; });
      var portals = [];
      if (room.portal && idx + 1 < ROOMS.length) {
        portals.push({
          id: 'portal_to_' + ROOMS[idx + 1].id, name: '传送门 → ' + ROOMS[idx + 1].name,
          x: room.portal.x, y: room.portal.y, radius: 24,
          target_scene: ROOMS[idx + 1].id, target_spawn: 'spawn'
        });
      }
      return {
        id: room.id, name: room.name, tile_size: TILE, width: COLS, height: ROWS,
        blocked_tiles: tiles,
        spawn_points: [{ id: 'spawn', name: '起点', x: room.spawn.x, y: room.spawn.y }],
        portals: portals,
        areas: [{ id: room.id + '_arena', name: room.name + '战场', kind: 'zone', zone_type: 'pve', x: TILE, y: TILE, width: WORLD_W - TILE * 2, height: WORLD_H - TILE * 2 }],
        interactables: [], patrol_routes: []
      };
    });
  }
  // 作用：把怪物配置转成 GM005 敌人定义表（血量/攻防/速度/攻击间隔）
  function buildGm005Defs() {
    return Object.keys(ENEMY_DEFS).map(function (key) {
      var d = ENEMY_DEFS[key];
      return {
        id: d.type, name: d.name, level: d.isBoss ? 3 : 1,
        max_health: d.maxHp, attack: d.damage, defense: d.defense || 0,
        move_speed: d.speed, ai: 'chaser',
        aggro_range: Math.max(160, d.attackRange + 80), attack_range: d.attackRange,
        attack_cooldown: d.attackCooldown, patrol_radius: 0, facing: 'right',
        tags: ['dungeon', d.type].concat(d.isBoss ? ['boss'] : []),
        skills: [{ name: 'Attack', cooldown: d.attackCooldown, range: d.attackRange, damage_bonus: 0, description: d.name + '基础攻击' }],
        loot: []
      };
    });
  }
  function buildBehaviorProfiles() {
    function prof(o) {
      return {
        id: o.id, name: o.name, initiative: o.initiative,
        alert_radius: o.alert_radius, chase_radius: o.chase_radius, leash_radius: o.leash_radius,
        attack_range: o.attack_range, alert_delay: o.alert_delay, forget_delay: o.forget_delay,
        provoke_on_damage: o.provoke_on_damage !== false, team: 'monster',
        patrol: o.patrol || { mode: 'none' },
        perception: o.perception || { shape: 'circle', fov_degrees: 360, requires_los: false, hearing_radius: 0 },
        threat_table: o.threat_table || { enabled: false, decay_per_second: 0, switch_ratio: 1.2, max_entries: 16 },
        social_aggro: o.social_aggro || { enabled: false, radius: 0 },
        search: o.search || { enabled: false, duration: 1.0 },
        target_selector: { mode: 'nearest', tag_order: [] },
        phase_tag: o.phase_tag == null ? null : o.phase_tag,
        tags: o.tags || [], meta: {}
      };
    }
    return [
      prof({
        id: 'slime_passive', name: '史莱姆（被动）', initiative: 'passive',
        alert_radius: 129, chase_radius: 195, leash_radius: 240, attack_range: 30,
        alert_delay: 0.7, forget_delay: 1.6,
        patrol: { mode: 'radius', radius: 36, wait_seconds: 1.0 },
        perception: { shape: 'circle', fov_degrees: 360, requires_los: false, hearing_radius: 0 },
        tags: ['passive', 'room1']
      }),
      prof({
        id: 'imp_active', name: '火魔（主动）', initiative: 'active',
        alert_radius: 198, chase_radius: 360, leash_radius: 375, attack_range: 108,
        alert_delay: 0.22, forget_delay: 1.2,
        patrol: { mode: 'radius', radius: 30, wait_seconds: 0.8 },
        perception: { shape: 'cone', fov_degrees: 120, requires_los: true, hearing_radius: 0 },
        tags: ['active', 'ranged', 'room1']
      }),
      prof({
        id: 'ghost_active', name: '幽灵（主动）', initiative: 'active',
        alert_radius: 177, chase_radius: 345, leash_radius: 375, attack_range: 30,
        alert_delay: 0.18, forget_delay: 1.1,
        patrol: { mode: 'radius', radius: 39, wait_seconds: 0.7 },
        perception: { shape: 'circle', fov_degrees: 360, requires_los: false, hearing_radius: 0 },
        tags: ['active', 'fast', 'room2']
      }),
      prof({
        id: 'spider_active', name: '毒蛛（主动·听觉）', initiative: 'active',
        alert_radius: 168, chase_radius: 315, leash_radius: 345, attack_range: 30,
        alert_delay: 0.25, forget_delay: 1.5,
        patrol: { mode: 'radius', radius: 36, wait_seconds: 0.9 },
        perception: { shape: 'cone', fov_degrees: 140, requires_los: false, hearing_radius: 117 },
        search: { enabled: true, duration: 1.3 },
        tags: ['active', 'hearing', 'room2']
      }),
      prof({
        id: 'ogre_active', name: '食人魔（精英·群体呼叫）', initiative: 'active',
        alert_radius: 218, chase_radius: 450, leash_radius: 420, attack_range: 46,
        alert_delay: 0.35, forget_delay: 1.6,
        perception: { shape: 'cone', fov_degrees: 150, requires_los: true, hearing_radius: 0 },
        threat_table: { enabled: true, decay_per_second: 0.2, switch_ratio: 1.2, max_entries: 8 },
        social_aggro: { enabled: true, radius: 285 },
        search: { enabled: true, duration: 1.2 },
        tags: ['elite', 'heavy', 'social', 'room2']
      }),
      prof({
        id: 'boss_phase1', name: '深渊魔龙 · 一阶段', initiative: 'active',
        alert_radius: 148, chase_radius: 840, leash_radius: null, attack_range: 68,
        alert_delay: 0.15, forget_delay: 2.2,
        perception: { shape: 'circle', fov_degrees: 360, requires_los: false, hearing_radius: 0 },
        phase_tag: 'phase1', tags: ['boss', 'room3']
      }),
      prof({
        id: 'boss_phase2', name: '深渊魔龙 · 二阶段狂暴', initiative: 'active',
        alert_radius: 840, chase_radius: 1350, leash_radius: null, attack_range: 70,
        alert_delay: 0.0, forget_delay: 1.2,
        perception: { shape: 'circle', fov_degrees: 360, requires_los: false, hearing_radius: 0 },
        phase_tag: 'phase2_enraged', tags: ['boss', 'enraged', 'room3']
      })
    ];
  }

  function buildAttackDefs(GM022) {
    var base = GM022.create_default_attack_defs();
    function byId(id) {
      for (var i = 0; i < base.length; i++) if (base[i].id === id) return deepCopy(base[i]);
      throw new Error('missing base attack def ' + id);
    }
    var out = base.map(function (d) { return deepCopy(d); });
    // 主角近战扇形
    var heroSlash = byId('melee_slash_sector');
    heroSlash.id = 'hero_slash'; heroSlash.name = '主角近战扇形';
    heroSlash.shape = { type: 'sector', radius: 58, angle_deg: 128 };
    heroSlash.offset = { x: 6, y: 0 };
    heroSlash.lifetime_seconds = 0.42;
    heroSlash.payload = { damage_pool: { physical: 20, magical: 0, true: 0 } };
    heroSlash.tags = ['melee', 'sector', 'hero'];
    out.push(heroSlash);
    // 主角远程箭矢
    var heroArrow = byId('arrow_linear');
    heroArrow.id = 'hero_arrow'; heroArrow.name = '主角箭矢';
    heroArrow.shape = { type: 'capsule', length: 18, radius: 6 };
    heroArrow.motion = { mode: 'linear', speed: 520 };
    heroArrow.lifetime_seconds = 1.2; heroArrow.max_distance = 300;
    heroArrow.payload = { damage_pool: { physical: 20, magical: 0, true: 0 } };
    heroArrow.tags = ['projectile', 'arrow', 'hero'];
    out.push(heroArrow);
    // 普通怪近战
    var enemySlash = byId('melee_slash_sector');
    enemySlash.id = 'enemy_slash'; enemySlash.name = '怪物近战';
    enemySlash.shape = { type: 'sector', radius: 40, angle_deg: 112 };
    enemySlash.offset = { x: 4, y: 0 };
    enemySlash.lifetime_seconds = 0.36;
    enemySlash.payload = { damage_pool: { physical: 7, magical: 0, true: 0 } };
    enemySlash.tags = ['melee', 'enemy'];
    out.push(enemySlash);
    // 食人魔重砸
    var ogreSlam = byId('melee_slash_sector');
    ogreSlam.id = 'ogre_slam'; ogreSlam.name = '食人魔重砸';
    ogreSlam.shape = { type: 'sector', radius: 68, angle_deg: 126 };
    ogreSlam.offset = { x: 8, y: 0 };
    ogreSlam.lifetime_seconds = 0.5;
    ogreSlam.payload = { damage_pool: { physical: 14, magical: 0, true: 0 } };
    ogreSlam.tags = ['melee', 'heavy', 'enemy'];
    out.push(ogreSlam);
    // BOSS 近战
    var bossMelee = byId('melee_slash_sector');
    bossMelee.id = 'boss_melee'; bossMelee.name = '魔龙横扫';
    bossMelee.shape = { type: 'sector', radius: 86, angle_deg: 132 };
    bossMelee.offset = { x: 10, y: 0 };
    bossMelee.lifetime_seconds = 0.55;
    bossMelee.payload = { damage_pool: { physical: 9, magical: 0, true: 0 } };
    bossMelee.tags = ['melee', 'boss'];
    out.push(bossMelee);
    // 火魔火球
    var impBall = byId('arrow_linear');
    impBall.id = 'imp_fireball'; impBall.name = '火魔火球';
    impBall.shape = { type: 'circle', radius: 6 };
    impBall.motion = { mode: 'linear', speed: 170 };
    impBall.lifetime_seconds = 2.2; impBall.max_distance = 190;
    impBall.payload = { damage_pool: { physical: 7, magical: 0, true: 0 } };
    impBall.tags = ['projectile', 'fire', 'enemy'];
    out.push(impBall);
    // BOSS 火球
    var bossBall = byId('arrow_linear');
    bossBall.id = 'boss_fireball'; bossBall.name = '魔龙火球';
    bossBall.shape = { type: 'circle', radius: 8 };
    bossBall.motion = { mode: 'linear', speed: 155 };
    bossBall.lifetime_seconds = 2.6; bossBall.max_distance = 320;
    bossBall.payload = { damage_pool: { physical: 5, magical: 0, true: 0 } };
    bossBall.tags = ['projectile', 'fire', 'boss'];
    out.push(bossBall);
    // BOSS 二阶段震地红圈（静态 AOE，宿主延后 active）
    var nova = byId('aoe_circle');
    nova.id = 'boss_nova'; nova.name = '魔龙震地';
    nova.shape = { type: 'circle', radius: 58 };
    nova.offset = { x: 0, y: 0 };
    nova.motion = { mode: 'static' };
    nova.lifetime_seconds = 1.08;
    nova.max_distance = null;
    nova.max_hits_per_target = 1; nova.rehit_interval = null;
    nova.max_targets = null; nova.stop_on_first_hit = false;
    nova.payload = { damage_pool: { physical: 8, magical: 0, true: 0 } };
    nova.tags = ['aoe', 'heavy', 'boss'];
    out.push(nova);
    return out;
  }

  function buildScenePack() {
    var decos = {};
    ROOMS.forEach(function (room) {
      decos[room.id] = room.torches.map(function (p, i) {
        return {
          id: 'torch_' + room.id + '_' + i, tileset_id: 'ts16', tile_index: 176,
          x: p[0] * TILE + TILE / 2, y: p[1] * TILE + TILE / 2, width: TILE, height: TILE,
          channel: 'floor_decor', sort_order: 10 + i
        };
      });
    });
    decos['*'] = [];
    return {
      schema: 'gameplug.scene_asset_pack/1.0', id: 'dungeon_arpg_cc0', name: '三间地牢 ARPG · CC0 石砖包',
      version: '1.0.0', license: 'CC0 1.0', tags: ['cc0', 'dungeon'],
      assets: [
        { id: 'tileset', src: 'assets/tileset.png', width: 320, height: 192, kind: 'image', tags: ['tileset', 'cc0'], meta: {} }
      ],
      tilesets: [
        { id: 'ts16', asset_id: 'tileset', tile_width: 16, tile_height: 16, columns: 20, rows: 12, start: 0, count: 240, margin: 0, spacing: 0, order: 'row_major', animations: [] }
      ],
      themes: [{
        id: 'dungeon_theme', name: '石砖地牢 · CC0', tileset_id: 'ts16',
        tiles: { floor: 43, wall: 161 },
        tile_aliases: { floor: 43, wall: 161, cracked: 48, wood: 44, torch: 176 },
        tile_overrides: {}, tile_overrides_by_scene: {}, auto_tile_rules: [],
        border: { enabled: true, width: 1, tile: 161 },
        backgrounds: [],
        decorations: decos,
        overlays: { '*': [] },
        lighting_masks: { '*': [] },
        fallback: {
          background_fill: '#070b12', floor_even: '#132033', floor_odd: '#101a2a',
          wall_fill: '#223554', wall_stroke: '#5a7da8', stroke_width: 1
        },
        tags: [], meta: {}
      }],
      theme_sets: []
    };
  }

  var APPEARANCE_STATES = [
    { s: 'idle', p: 0, i: true }, { s: 'walk', p: 10, i: true }, { s: 'run', p: 10, i: true },
    { s: 'jump', p: 20, i: true }, { s: 'attack', p: 50, i: false }, { s: 'hit', p: 70, i: false },
    { s: 'knockdown', p: 80, i: false }, { s: 'dead', p: 100, i: false },
    { s: 'getup', p: 60, i: false }, { s: 'dodge', p: 55, i: false }
  ];

  function cellFrames(col, rows, cellW, cellH, rowOffset) {
    return rows.map(function (r) {
      return { x: col * cellW, y: (r + (rowOffset || 0)) * cellH, width: cellW, height: cellH };
    });
  }
  function heroClipFrames(state, col) {
    switch (state) {
      case 'idle': return cellFrames(col, [0], 16, 16);
      case 'walk': return cellFrames(col, [0, 1, 2, 3], 16, 16);
      case 'run': return cellFrames(col, [0, 1, 2, 3], 16, 16);
      case 'jump': return cellFrames(col, [0, 1], 16, 16);
      case 'attack': return cellFrames(col, [4, 5, 6], 16, 16);
      case 'hit': return cellFrames(col, [0, 1], 16, 16);
      case 'knockdown': return cellFrames(col, [0], 16, 16);
      case 'dead': return cellFrames(col, [0], 16, 16);
      case 'getup': return cellFrames(col, [0, 1], 16, 16);
      case 'dodge': return cellFrames(col, [1, 2, 3], 16, 16);
      default: return cellFrames(col, [0], 16, 16);
    }
  }
  function monsterClipFrames(state, col) {
    // 怪物/BOSS 统一 64×64 四向多帧表：列=方向（下/上/左/右），行=4 帧动画
    // v1.1：待机也走 4 帧循环（不再单帧纸片）；BOSS 同表四向行走/待机
    switch (state) {
      case 'idle': return cellFrames(col, [0, 1, 2, 3], 16, 16);
      case 'walk': return cellFrames(col, [0, 1, 2, 3], 16, 16);
      case 'run': return cellFrames(col, [0, 1, 2, 3], 16, 16);
      case 'jump': return cellFrames(col, [0, 1], 16, 16);
      case 'attack': return cellFrames(col, [0, 1, 2, 3], 16, 16);
      case 'hit': return cellFrames(col, [0, 1, 2], 16, 16);
      case 'knockdown': return cellFrames(col, [2, 3], 16, 16);
      case 'dead': return cellFrames(col, [3], 16, 16);
      case 'getup': return cellFrames(col, [1, 0], 16, 16);
      case 'dodge': return cellFrames(col, [1, 2, 3], 16, 16);
      default: return cellFrames(col, [0], 16, 16);
    }
  }
  function clipFps(state, base) {
    if (state === 'idle') return base;
    if (state === 'walk') return 9;
    if (state === 'run') return 13;
    if (state === 'attack') return 16;
    if (state === 'hit') return 14;
    if (state === 'jump') return 12;
    if (state === 'dodge') return 18;
    if (state === 'getup') return 12;
    if (state === 'dead') return 7;
    return base;
  }

  // ---------- 主游戏 ----------
  function DungeonArpgGame(options) {
    options = options || {};
    this.cores = resolveCores(options.cores);
    validateCores(this.cores);
    // 音效回调（可选）：核心不直接依赖 AudioContext，前端传入 Sfx.play；Node 测试不传时保持静默
    this.soundFn = typeof options.sound === 'function' ? options.sound : null;
    var storage = options.storage;
    if (!storage) {
      if (root && root.localStorage) storage = root.localStorage;
      else storage = this.cores.GM001.createMemoryStorage();
    }
    this.storage = storage;
    this.saveKey = options.saveKey || 'dungeon_arpg_sample_save_v1';
    this.saveStore = this.cores.GM001.createSaveStore({
      key: this.saveKey, version: 1, slotMode: 'single',
      defaults: function () { return null; },
      validate: function (data) {
        if (!data || typeof data !== 'object' || data.schema !== SAVE_SCHEMA) throw new Error('invalid_save');
        return data;
      },
      storage: this.storage
    });
    this.heroId = HERO_DEFS[0].id;
    this.logs = [];
    this.hitLog = [];
    this.paused = false;
    this.reset({ heroId: this.heroId, startRoom: 0 });
  }

  DungeonArpgGame.prototype._initSystems = function (startRoom) {
    var C = this.cores;
    // GM008 场景（三间房 / 边界与石柱阻挡 / 出生点 / 传送门）
    this.gm008 = C.GM008.createSceneSystem({
      system_id: 'dungeon_arpg_scenes',
      start_scene: ROOMS[startRoom || 0].id,
      scenes: buildSceneDefs()
    });
    // GM005 敌人角色定义表
    this.gm005Catalog = C.GM005.createCatalog(buildGm005Defs());
    // GM018 角色美术
    this.gm018 = C.GM018.create_actor_art();
    this._registerAppearances();
    // GM019 场景美术
    this.gm019 = C.GM019.createSceneArt();
    var regPack = this.gm019.register_pack(buildScenePack());
    if (!regPack || regPack.error) throw new Error('GM019 素材包登记失败：' + JSON.stringify(regPack));
    ROOMS.forEach(function (room) {
      var rb = this.gm019.bind_scene({ scene_id: room.id, pack_id: 'dungeon_arpg_cc0', theme_id: 'dungeon_theme' });
      if (!rb || rb.error) throw new Error('GM019 场景绑定失败：' + JSON.stringify(rb));
    }, this);
    // GM020 怪物行为
    this.gm020 = C.GM020.createEnemyBehaviorSystem({ max_behaviors: 32, max_events: 512 });
    var profiles = buildBehaviorProfiles();
    for (var i = 0; i < profiles.length; i++) {
      var rp = this.gm020.register_profile(profiles[i]);
      if (!rp || !rp.ok) throw new Error('GM020 档案登记失败：' + JSON.stringify(rp));
    }
    this.gm020.set_los_provider(this._hasLos.bind(this));
    // GM021 动作状态机
    this.gm021 = C.GM021.create_actor_action_system({ max_actors: 32 });
    var actionSet = C.GM021.create_default_action_set({
      overrides: {
        attack: { fps: 18 }, hit: { fps: 16 }, dodge: { fps: 18 },
        jump: { fps: 16 }, getup: { fps: 16 }, walk: { fps: 12 }, run: { fps: 14 }
      }
    });
    var rset = this.gm021.register_action_set(actionSet);
    if (!rset || !rset.ok) throw new Error('GM021 动作集登记失败：' + JSON.stringify(rset));
    this.gm021.reset_runtime();
    // GM022 攻击命中
    this.gm022 = C.GM022.create_attack_hit_system({ max_attacks: 64 });
    var defs = buildAttackDefs(C.GM022);
    for (var j = 0; j < defs.length; j++) {
      var rd = this.gm022.register_attack_def(defs[j]);
      if (!rd || !rd.ok) throw new Error('GM022 攻击定义登记失败：' + JSON.stringify(rd));
    }
  };

  DungeonArpgGame.prototype._registerAppearances = function () {
    var art = this.gm018;
    // 人物：4 名 × 4 朝向 × 10 动作
    HERO_DEFS.forEach(function (def) {
      var assetId = def.sheet;
      var ra = art.register_asset({ id: assetId, src: 'assets/' + def.sheet + '.png', width: 64, height: 112, kind: 'image', tags: ['cc0', 'hero'], meta: {} });
      if (!ra || !ra.ok) throw new Error('GM018 人物素材登记失败：' + JSON.stringify(ra));
      var clips = {}, states = {};
      for (var d = 0; d < 4; d++) {
        APPEARANCE_STATES.forEach(function (st) {
          var key = st.s + '_' + d;
          var frames = heroClipFrames(st.s, d);
          clips[key] = {
            asset_id: assetId, frames: frames, fps: clipFps(st.s, 4),
            loop_mode: (st.s === 'attack' || st.s === 'hit' || st.s === 'knockdown' || st.s === 'dead' || st.s === 'getup') ? 'once_hold' : 'loop'
          };
          states[key] = {
            clip_id: key, priority: st.p, interruptible: st.i,
            loop_mode: clips[key].loop_mode, restart_on_enter: true
          };
        });
      }
      var rap = art.register_appearance({
        id: 'hero_' + def.id, name: def.name, kind: 'player', clips: clips, states: states,
        default_state: 'idle_1', draw_size: { width: 40, height: 40 }, anchor: { x: 0.5, y: 0.5 },
        fallback: { shape: 'rect', fill: def.style, width: 26, height: 30 },
        placeholder: { shape: 'circle', fill: def.style, label: def.short.charAt(0) },
        tags: ['hero', def.id], meta: {}
      });
      if (!rap || !rap.ok) throw new Error('GM018 人物外观登记失败：' + JSON.stringify(rap));
    });
    // 怪物：5 种普通怪 + BOSS 统一 64×64 四向多帧精灵表（待机/行走/攻击均为 4 帧循环）
    Object.keys(ENEMY_DEFS).forEach(function (key) {
      var def = ENEMY_DEFS[key];
      var assetId = def.sheet;
      var ra = art.register_asset({
        id: assetId, src: 'assets/' + def.sheet + '.png',
        width: 64, height: 64,
        kind: 'image', tags: ['cc0', 'enemy'].concat(def.isBoss ? ['boss'] : []), meta: {}
      });
      if (!ra || !ra.ok) throw new Error('GM018 怪物素材登记失败：' + JSON.stringify(ra));
      var clips = {}, states = {};
      for (var d = 0; d < 4; d++) {
        APPEARANCE_STATES.forEach(function (st) {
          var k = st.s + '_' + d;
          var frames = monsterClipFrames(st.s, d);
          clips[k] = {
            asset_id: assetId, frames: frames, fps: clipFps(st.s, 4),
            loop_mode: (st.s === 'attack' || st.s === 'hit' || st.s === 'knockdown' || st.s === 'dead' || st.s === 'getup') ? 'once_hold' : 'loop'
          };
          states[k] = { clip_id: k, priority: st.p, interruptible: st.i, loop_mode: clips[k].loop_mode, restart_on_enter: true };
        });
      }
      var rap = art.register_appearance({
        id: 'm_' + def.type, name: def.name, kind: 'enemy', clips: clips, states: states,
        default_state: 'idle_0',
        draw_size: { width: def.drawSize, height: def.drawSize },
        anchor: { x: 0.5, y: def.isBoss ? 0.52 : 0.5 },
        fallback: { shape: 'circle', fill: def.isBoss ? '#c2410c' : '#f87171', radius: def.radius },
        placeholder: { shape: 'circle', fill: '#f87171', label: def.name.charAt(0) },
        tags: ['enemy', def.type], meta: { animated_idle: true, directional_frames: 4, sheet: def.sheet }
      });
      if (!rap || !rap.ok) throw new Error('GM018 怪物外观登记失败：' + JSON.stringify(rap));
    });
  };

  DungeonArpgGame.prototype.isBlockedTile = function (col, row) {
    return isBlockedTileInRoom(this.room, col, row);
  };
  DungeonArpgGame.prototype.hasLineOfSight = function (ax, ay, bx, by) {
    return this._hasLos({ x: ax, y: ay }, { x: bx, y: by });
  };
  DungeonArpgGame.prototype._hasLos = function (from, to) {
    // 按箭矢半径采样直线是否穿过石柱 / 外墙，避免贴角漏判
    var dx = to.x - from.x, dy = to.y - from.y;
    var dist = Math.hypot(dx, dy);
    var steps = Math.max(18, Math.ceil(dist / 5));
    for (var i = 1; i < steps; i++) {
      var t = i / steps;
      if (this._collides(from.x + dx * t, from.y + dy * t, 8)) return false;
    }
    return true;
  };

  DungeonArpgGame.prototype._log = function (tag, text) {
    this.logSeq = (this.logSeq || 0) + 1;
    this.logs.push({ seq: this.logSeq, t: round3(this.time), tag: tag, text: text });
    if (this.logs.length > 60) this.logs.shift();
  };
  DungeonArpgGame.prototype._pushHit = function (entry) {
    this.hitSeq += 1;
    entry.seq = this.hitSeq; entry.t = round3(this.time);
    this.hitLog.push(entry);
    if (this.hitLog.length > 40) this.hitLog.shift();
  };
  // 发一个音效 cue（名字与《暗潮地牢》audio.js 的 DEFS / ARPS 一致）
  DungeonArpgGame.prototype._sfx = function (name) {
    if (!this.soundFn) return;
    try { this.soundFn(name); } catch (e) { }
  };

  DungeonArpgGame.prototype.setHero = function (heroId) {
    this.heroId = findHeroDef(heroId).id;
    this.reset({ heroId: this.heroId, startRoom: 0 });
    return this;
  };

  DungeonArpgGame.prototype.reset = function (opts) {
    opts = opts || {};
    var C = this.cores;
    if (opts.heroId) this.heroId = findHeroDef(opts.heroId).id;
    var startRoom = opts.startRoom != null ? Math.max(0, Math.min(ROOMS.length - 1, opts.startRoom | 0)) : 0;
    this.time = 0;
    this.result = 'running';
    this.paused = false;
    this.logs = []; this.logSeq = 0; this.hitLog = []; this.hitSeq = 0;
    this.recentBehaviorEvents = [];
    this.stats = { kills: 0, hits: 0, roomsCleared: 0, damageDealt: 0, damageTaken: 0, dodges: 0 };
    // GM025 对局流程与全局状态：每局从 title → playing，深度从 1 起步
    this.gm025Run = new C.GM025.RunState('dungeon_arpg_' + (++_runSeq), { mode: 'arpg_demo', seed: 20261221 });
    this.gm025Flow = new C.GM025.FlowController(this.gm025Run, 'title');
    this.gm025Flow.start_run({ depth: startRoom + 1, seed: 20261221, level_id: ROOMS[startRoom].id });
    this.gm025Flow.drain_events();
    this._syncRunCounters();
    this.portalActive = false; this.roomCleared = false;
    this._initSystems(startRoom);
    var hd = findHeroDef(this.heroId);
    this.hero = {
      id: 'hero', heroKey: hd.id, name: hd.name, def: hd, team: 'hero',
      x: ROOMS[startRoom].spawn.x, y: ROOMS[startRoom].spawn.y, facing: 1, facing8: 'N',
      hp: hd.maxHp, maxHp: hd.maxHp, radius: hd.radius,
      iframes: 0, dodgeCooldown: 0, attackCooldown: 0, kbVx: 0, kbVy: 0,
      dodgeDir: { x: 0, y: -1 }, knockdownElapsed: 0, alive: true, artState: null
    };
    this._enterRoom(startRoom, true);
    this._log('开局', '进入 ' + this.room.name + ' · ' + this.room.subtitle);
    return this.snapshot();
  };

  // 作用｜把 GM025 对局状态映射回宿主 result，宿主胜负以标准流程为准 ｜ 输入｜无 ｜ 输出｜无
  DungeonArpgGame.prototype._syncRunFlowResult = function () {
    if (!this.gm025Flow) return;
    var st = this.gm025Flow.run ? this.gm025Flow.run.status : '';
    this.result = st === 'won' ? 'win' : (st === 'lost' ? 'lose' : 'running');
  };
  // 作用｜把宿主统计同步到 GM025 RunState 计数器 ｜ 输入｜无 ｜ 输出｜无
  DungeonArpgGame.prototype._syncRunCounters = function () {
    if (!this.gm025Run) return;
    try {
      this.gm025Run.set_counter('kills', this.stats.kills);
      this.gm025Run.set_counter('hits', this.stats.hits);
      this.gm025Run.set_counter('rooms_cleared', this.stats.roomsCleared);
      this.gm025Run.set_counter('damage_dealt', this.stats.damageDealt);
      this.gm025Run.set_counter('damage_taken', this.stats.damageTaken);
      this.gm025Run.set_counter('dodges', this.stats.dodges);
    } catch (_) {}
  };

  DungeonArpgGame.prototype._enterRoom = function (roomIndex, initialRun) {
    this.roomIndex = roomIndex;
    _activeRoomIndex = roomIndex;
    this.room = ROOMS[roomIndex];
    this.portalActive = false;
    this.roomCleared = false;
    var C = this.cores;
    this.gm018.reset_runtime();
    this.gm020.reset_runtime();
    this.gm021.reset_runtime();
    this.gm022.reset_runtime();
    // 主角出生点
    if (!initialRun) {
      this.hero.x = this.room.spawn.x; this.hero.y = this.room.spawn.y;
      this.hero.facing = 1; this.hero.facing8 = 'N'; this.hero.kbVx = 0; this.hero.kbVy = 0;
      this.hero.iframes = 0; this.hero.knockdownElapsed = 0;
    }
    this.hero.artState = null;
    var hd = this.hero.def;
    // GM008 场景：加载当前房间、登记主角
    if (!this.gm008) throw new Error('GM008 场景系统未初始化');
    if (this.gm008.activeSceneId !== this.room.id) this.gm008.loadScene(this.room.id);
    if (this.gm008.getEntity('hero')) this.gm008.removeEntity('hero');
    var sreg = this.gm008.registerEntity('hero', { name: this.hero.name, x: this.hero.x, y: this.hero.y, tags: ['player', 'hero'] });
    if (!sreg || !sreg.ok) this._log('GM008', '主角场景登记失败：' + (sreg && sreg.reason || 'unknown'));
    // GM003 角色属性：基础属性唯一来源，再灌给 GM004/GM007
    this.gm003 = C.GM003.createUnitStats({
      base: {
        attack: hd.damage, defense: hd.defense, max_health: hd.maxHp,
        crit_rate: hd.critRate, crit_damage: 15000, dodge: 0
      }
    });
    var g3base = this.gm003.get().base;
    // GM004 玩家角色
    this.gm004 = C.GM004.createPlayerCharacter({
      name: hd.name, max_health: g3base.max_health, health: this.hero.hp,
      attack: g3base.attack, defense: g3base.defense, crit_rate: g3base.crit_rate, crit_damage: g3base.crit_damage, dodge: g3base.dodge,
      statsBase: deepCopy(g3base),
      position: { x: this.hero.x, y: this.hero.y }, enableSlots: ['stats'],
      abilities: [
        { name: hd.attackKind === 'arrow' ? 'Shoot' : 'Slash', kind: 'action', description: hd.desc },
        { name: 'Dodge', kind: 'action', description: '闪避' }
      ]
    });
    var g4 = this.gm004.snapshot();
    var g4stats = this.gm004.getStats();
    this.hero.maxHp = g4.max_health;
    if (this.hero.hp > this.hero.maxHp) this.hero.hp = this.hero.maxHp;
    if (this.hero.hp !== g4.health) {
      this.gm004.dispatch({ type: 'setHealth', value: this.hero.hp });
      g4 = this.gm004.snapshot();
    }
    this.gm004.drainEvents();
    // GM007 战斗结算
    this.combat = C.GM007.createCombatSystem({ system_id: 'dungeon_arpg_combat', seed: 20261221, pipeline: ['crit', 'dodge', 'defense', 'bonus'] });
    this.combat.addUnit('hero', {
      name: hd.name, team: 'player', max_hp: g4.max_health, hp: g4.health,
      attack: g4stats.final.attack, defense: g4stats.final.defense,
      crit_rate: g4stats.base.crit_rate, crit_damage: g4stats.base.crit_damage, dodge: g4stats.base.dodge,
      tags: ['player', hd.id], meta: { source: 'GM004 player.unit' }
    });
    // GM021 绑定主角
    var hb = this.gm021.bind_actor({ actor_id: 'hero', action_set_id: 'arpg_hero_default', initial_state: 'idle', facing: DIR_NAMES[this.hero.facing] });
    if (!hb || !hb.ok) throw new Error('GM021 主角绑定失败：' + JSON.stringify(hb));
    // GM018 绑定主角
    var ha = this.gm018.bind_actor({ actor_id: 'hero', appearance_id: 'hero_' + hd.id, initialState: 'idle_' + this.hero.facing });
    if (!ha || !ha.ok) throw new Error('GM018 主角绑定失败：' + JSON.stringify(ha));
    this.hero.artState = 'idle_' + this.hero.facing;
    // 生成怪物
    this.enemies = [];
    var self = this;
    this.room.enemies.forEach(function (spec, idx) {
      var def = ENEMY_DEFS[spec.type];
      var e = {
        id: spec.id, type: def.type, name: def.name, def: def, team: 'enemy',
        x: spec.x, y: spec.y, home: { x: spec.x, y: spec.y }, facing: 0, facing8: 'S',
        hp: def.maxHp, maxHp: def.maxHp, radius: def.radius,
        profileId: def.profileId, alive: true, iframes: 0, kbVx: 0, kbVy: 0,
        attackCooldown: 0.55 + idx * 0.18, pendingSpecial: null,
        phase: def.isBoss ? 1 : 0, phaseTag: def.isBoss ? 'phase1' : null,
        volleyCd: 0, novaCd: 0, artState: null, hitFlash: 0,
        corpseElapsed: 0, corpseGone: false, corpseVisible: true, corpseFlash: false, corpseState: 'alive'
      };
      self.enemies.push(e);
      e.gm005 = C.GM005.createEnemy(def.type, {
        id: e.id, name: e.name, position: { x: e.x, y: e.y }, spawn_position: { x: spec.x, y: spec.y },
        health: def.maxHp, auto_move: false, seed: 20261221 + idx
      }, self.gm005Catalog);
      var rb = self.gm020.create_behavior({
        id: e.id, profile_id: def.profileId,
        home: { x: e.home.x, y: e.home.y }, position: { x: e.x, y: e.y }, facing: { x: 0, y: 1 }
      });
      if (!rb || !rb.ok) throw new Error('GM020 行为创建失败：' + JSON.stringify(rb));
      var ab = self.gm021.bind_actor({ actor_id: e.id, action_set_id: 'arpg_hero_default', initial_state: 'idle', facing: 'down' });
      if (!ab || !ab.ok) throw new Error('GM021 怪物绑定失败：' + JSON.stringify(ab));
      var aa = self.gm018.bind_actor({ actor_id: e.id, appearance_id: 'm_' + def.type, initialState: 'idle_0' });
      if (!aa || !aa.ok) throw new Error('GM018 怪物绑定失败：' + JSON.stringify(aa));
      e.artState = 'idle_0';
      self.combat.addUnit(e.id, {
        name: e.name, team: 'enemy', max_hp: def.maxHp, hp: def.maxHp,
        attack: def.damage, defense: def.defense || 0, crit_rate: 0, crit_damage: 15000, dodge: 0,
        tags: ['enemy', def.type, def.isBoss ? 'boss' : 'normal'], meta: { source: 'enemy_def' }
      });
    });
    // 碰撞阻挡（石柱 + 四边外墙；GM022 rect 使用中心点坐标）
    this._blockers = [];
    this.room.pillars.forEach(function (p) {
      self._blockers.push({
        id: 'pillar_' + p[0] + '_' + p[1], type: 'rect',
        x: p[0] * TILE + TILE / 2, y: p[1] * TILE + TILE / 2, width: TILE, height: TILE
      });
    });
    this._blockers.push({ id: 'wall_top', type: 'rect', x: WORLD_W / 2, y: TILE / 2, width: WORLD_W, height: TILE });
    this._blockers.push({ id: 'wall_bottom', type: 'rect', x: WORLD_W / 2, y: WORLD_H - TILE / 2, width: WORLD_W, height: TILE });
    this._blockers.push({ id: 'wall_left', type: 'rect', x: TILE / 2, y: WORLD_H / 2, width: TILE, height: WORLD_H });
    this._blockers.push({ id: 'wall_right', type: 'rect', x: WORLD_W - TILE / 2, y: WORLD_H / 2, width: TILE, height: WORLD_H });
    this._sceneGeom = { id: this.room.id, width: COLS, height: ROWS, tile_size: TILE, blocked_tiles: deepCopy(this.room.pillars) };
    // 音效：穿过传送门进新房 → powerup；进入魔龙房 → boss 警告（与暗潮地牢 Boss 出场同音）
    if (!initialRun) this._sfx('powerup');
    var hasDragon = this.room.enemies.some(function (spec) { return spec.type === 'dragon'; });
    if (hasDragon) this._sfx('boss');
  };

  DungeonArpgGame.prototype._moveWithCollision = function (ent, dx, dy) {
    var nx = ent.x + dx, ny = ent.y + dy;
    if (!this._collides(nx, ent.y, ent.radius)) ent.x = nx;
    if (!this._collides(ent.x, ny, ent.radius)) ent.y = ny;
    // GM008 场景运行时同步主角坐标
    if (ent === this.hero && this.gm008) {
      if (this.gm008.getEntity('hero')) this.gm008.moveEntity('hero', ent.x, ent.y);
      else this.gm008.registerEntity('hero', { name: this.hero.name, x: ent.x, y: ent.y, tags: ['player', 'hero'] });
    }
  };
  DungeonArpgGame.prototype._collides = function (x, y, r) {
    if (x - r < 0 || y - r < 0 || x + r > WORLD_W || y + r > WORLD_H) return true;
    var c0 = Math.floor((x - r) / TILE), c1 = Math.floor((x + r) / TILE);
    var r0 = Math.floor((y - r) / TILE), r1 = Math.floor((y + r) / TILE);
    for (var row = r0; row <= r1; row++) {
      for (var col = c0; col <= c1; col++) {
        if (!this.isBlockedTile(col, row)) continue;
        var rx = col * TILE, ry = row * TILE;
        var nx = clamp(x, rx, rx + TILE), ny = clamp(y, ry, ry + TILE);
        var ddx = x - nx, ddy = y - ny;
        if (ddx * ddx + ddy * ddy < r * r) return true;
      }
    }
    return false;
  };

  DungeonArpgGame.prototype._findEnemy = function (id) {
    for (var i = 0; i < this.enemies.length; i++) if (this.enemies[i].id === id) return this.enemies[i];
    return null;
  };
  DungeonArpgGame.prototype._setHeroFacing = function (dir) {
    if (this.hero.facing === dir) return;
    this.hero.facing = dir;
    this.gm021.set_facing('hero', DIR_NAMES[dir]);
  };
  DungeonArpgGame.prototype._faceActorToward = function (ent, tx, ty) {
    var dx = tx - ent.x, dy = ty - ent.y;
    if (Math.abs(dx) + Math.abs(dy) < 0.001) return;
    ent.facing8 = facing8FromVec(dx, dy);
    var dir = facingFromVec(dx, dy);
    if (ent.facing !== dir) {
      ent.facing = dir;
      this.gm021.set_facing(ent.id, DIR_NAMES[dir]);
    }
  };
  DungeonArpgGame.prototype._syncMonsterGm20Facing = function (ent) {
    var dx = ent.x - (ent._lastGm20X == null ? ent.x : ent._lastGm20X);
    var dy = ent.y - (ent._lastGm20Y == null ? ent.y : ent._lastGm20Y);
    ent._lastGm20X = ent.x; ent._lastGm20Y = ent.y;
    if (Math.abs(dx) + Math.abs(dy) > 0.0001) {
      var l = Math.hypot(dx, dy) || 1;
      this.gm020.set_facing(ent.id, { x: dx / l, y: dy / l });
    }
  };

  // ---------- 主角输入与移动 ----------
  DungeonArpgGame.prototype._stepHero = function (dt, input) {
    var h = this.hero, hd = h.def;
    if (this.result !== 'running' || !h.alive) return;
    h.iframes = Math.max(0, h.iframes - dt);
    h.dodgeCooldown = Math.max(0, h.dodgeCooldown - dt);
    h.attackCooldown = Math.max(0, h.attackCooldown - dt);
    var snap = this.gm021.get_snapshot('hero');
    if (!snap) return;

    if (snap.state === 'knockdown') {
      h.knockdownElapsed += dt;
      if (h.knockdownElapsed >= 0.95) {
        this.gm021.request_action('hero', 'getup', { source: 'auto', buffer: false });
        h.knockdownElapsed = 0;
        snap = this.gm021.get_snapshot('hero');
      }
    } else {
      h.knockdownElapsed = 0;
    }

    var dx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    var dy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    var len = Math.hypot(dx, dy);
    if (len > 0) { dx /= len; dy /= len; }

    var controllable = ['idle', 'walk', 'run', 'jump'].indexOf(snap.state) >= 0;
    if (len > 0 && snap.can_turn && snap.state !== 'dead' && snap.state !== 'knockdown' && snap.state !== 'hit') {
      var dir = facingFromVec(dx, dy);
      h.facing8 = facing8FromVec(dx, dy);
      this._setHeroFacing(dir);
      snap = this.gm021.get_snapshot('hero');
    }

    // 攻击（按住可连发，由 GM021 动作时长限速）
    if (input.attack && controllable) {
      var ar = this.gm021.request_action('hero', 'attack', { source: 'input', buffer: false });
      if (ar && ar.ok) {
        snap = this.gm021.get_snapshot('hero');
        controllable = false;
      }
    }
    // 闪避
    if (input.dodge && controllable && h.dodgeCooldown <= 0) {
      var dr = this.gm021.request_action('hero', 'dodge', { source: 'input', buffer: false });
      if (dr && dr.ok) {
        h.dodgeCooldown = 0.72;
        h.dodgeDir = len > 0 ? { x: dx, y: dy } : { x: DIR_VEC[h.facing][0], y: DIR_VEC[h.facing][1] };
        this.stats.dodges += 1;
        this._syncRunCounters();
        this._sfx('blink');
        snap = this.gm021.get_snapshot('hero');
        controllable = false;
      }
    }
    // 跳跃（展示 GM021 jump 状态与接口）
    if (input.jump && controllable) {
      var jr = this.gm021.request_action('hero', 'jump', { source: 'input', buffer: false });
      if (jr && jr.ok) snap = this.gm021.get_snapshot('hero');
    }

    // 位移
    if (snap.state === 'dodge') {
      var dprog = snap.action_elapsed / Math.max(0.01, snap.action_duration);
      if (dprog < 0.66) {
        this._moveWithCollision(h, h.dodgeDir.x * 238 * dt, h.dodgeDir.y * 238 * dt);
      }
    } else if (snap.can_move && len > 0) {
      if (['idle', 'walk', 'run'].indexOf(snap.state) >= 0) {
        var want = input.run ? 'run' : 'walk';
        if (snap.state !== want) {
          var mr = this.gm021.request_action('hero', want, { source: 'input', buffer: false });
          if (mr && mr.ok) snap = this.gm021.get_snapshot('hero');
        }
      }
      var speed = hd.speed * (snap.move_speed_scale || 1);
      this._moveWithCollision(h, dx * speed * dt, dy * speed * dt);
    } else if (len === 0 && ['walk', 'run'].indexOf(snap.state) >= 0) {
      this.gm021.request_action('hero', 'idle', { source: 'input', buffer: false });
    }

    // 受击 / 击退惯性
    if (h.kbVx || h.kbVy) {
      this._moveWithCollision(h, h.kbVx * dt, h.kbVy * dt);
      var decay = Math.exp(-10 * dt);
      h.kbVx *= decay; h.kbVy *= decay;
      if (Math.abs(h.kbVx) < 2) h.kbVx = 0;
      if (Math.abs(h.kbVy) < 2) h.kbVy = 0;
    }

    // 传送门推进
    if (this.portalActive && this.room.portal) {
      var pd = dist(h.x, h.y, this.room.portal.x, this.room.portal.y);
      if (pd <= 24 && this.roomIndex + 1 < ROOMS.length) {
        var nextIndex = this.roomIndex + 1;
        if (this.gm008) {
          this.gm008.moveEntity('hero', h.x, h.y);
          var pu = this.gm008.usePortal('portal_to_' + ROOMS[nextIndex].id, 'hero');
          if (!pu || !pu.ok) this._log('GM008', '传送门切换失败：' + (pu && pu.reason ? pu.reason : 'unknown'));
        }
        this._log('传送门', '穿过传送门 → ' + ROOMS[nextIndex].name);
        if (this.gm025Flow && this.gm025Flow.phase === 'playing') {
          try { this.gm025Flow.descend({ level_id: ROOMS[nextIndex].id }); } catch (_) {}
          this.gm025Flow.drain_events();
        }
        this._enterRoom(nextIndex, false);
        this._log('开局', '进入 ' + this.room.name + ' · ' + this.room.subtitle);
      }
    }
    // GM004 玩家角色：同步当前位置
    if (this.gm004) {
      var g4p = this.gm004.snapshot().position;
      if (!g4p || g4p.x !== h.x || g4p.y !== h.y) {
        this.gm004.dispatch({ type: 'setPosition', position: { x: h.x, y: h.y } });
        this.gm004.drainEvents();
      }
    }
  };

  // ---------- 怪物 AI（GM020 决策 + GM021 动作 + 宿主移动） ----------
  DungeonArpgGame.prototype._stepEnemies = function (dt) {
    var self = this, h = this.hero;
    var heroAlive = h.alive && this.result === 'running';
    var targets = [{
      id: 'hero', x: h.x, y: h.y, team: 'hero', alive: heroAlive, hp: h.hp,
      stealth: 0, noise_level: this._heroNoise || 0, tags: ['player'], priority: 1
    }];
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (!e.alive) continue;
      e.iframes = Math.max(0, e.iframes - dt);
      e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      // 击退惯性
      if (e.kbVx || e.kbVy) {
        this._moveWithCollision(e, e.kbVx * dt, e.kbVy * dt);
        var kd = Math.exp(-11 * dt);
        e.kbVx *= kd; e.kbVy *= kd;
        if (Math.abs(e.kbVx) < 2) e.kbVx = 0;
        if (Math.abs(e.kbVy) < 2) e.kbVy = 0;
      }
      var snap = this.gm021.get_snapshot(e.id);
      if (!snap || snap.state === 'dead') continue;
      var prevEX = e.x, prevEY = e.y;
      // GM020 决策
      var decision = this.gm020.tick(e.id, dt, targets);
      if (!decision || decision.ok === false) continue;
      // BOSS 二阶段计时与技能触发
      if (e.type === 'dragon' && e.phase >= 2 && heroAlive) {
        e.volleyCd = Math.max(0, (e.volleyCd || 0) - dt);
        e.novaCd = Math.max(0, (e.novaCd || 0) - dt);
        var canStart = snap.can_move && ['idle', 'walk', 'run'].indexOf(snap.state) >= 0;
        if (canStart && !e.pendingSpecial) {
          var kind = null;
          if (e.novaCd <= 0) kind = 'nova';
          else if (e.volleyCd <= 0) kind = 'volley';
          if (kind) {
            this._faceActorToward(e, h.x, h.y);
            var sr = this.gm021.request_action(e.id, 'attack', { source: 'boss_special', buffer: false });
            if (sr && sr.ok) {
              e.pendingSpecial = kind;
              if (kind === 'nova') { e.novaCd = 4.2; this._log('BOSS', '魔龙抬爪蓄力 · 红圈震地预警'); }
              else { e.volleyCd = 3.0; this._log('BOSS', '魔龙张口 · 三连火球'); }
              snap = this.gm021.get_snapshot(e.id);
            } else {
              if (kind === 'nova') e.novaCd = 0.25; else e.volleyCd = 0.25;
            }
          }
        }
      }
      // 移动（仅允许动作状态可移动时）
      var canMove = snap.can_move && ['idle', 'walk', 'run'].indexOf(snap.state) >= 0;
      if (canMove && decision.move_goal) {
        var gx = decision.move_goal.x, gy = decision.move_goal.y;
        var dx = gx - e.x, dy = gy - e.y;
        var d = Math.hypot(dx, dy);
        if (d > 1.5) {
          dx /= d; dy /= d;
          var speedMul = (decision.speed_kind === 'chase') ? 1.0 : 0.55;
          if (e.type === 'dragon' && e.phase >= 2) speedMul *= (e.def.phase2SpeedMul || 1.25);
          if (e.type === 'ogre') speedMul *= 1.0;
          var spd = e.def.speed * speedMul;
          var wantState = decision.speed_kind === 'chase' ? 'run' : 'walk';
          if (snap.state !== wantState) {
            var rr = this.gm021.request_action(e.id, wantState, { source: 'ai', buffer: false });
            if (rr && rr.ok) snap = this.gm021.get_snapshot(e.id);
          }
          this._moveWithCollision(e, dx * spd * dt, dy * spd * dt);
          this.gm020.set_position(e.id, { x: e.x, y: e.y });
          this._faceActorToward(e, e.x + dx * 10, e.y + dy * 10);
          this._syncMonsterGm20Facing(e);
        }
        // 追击目标时面向目标
        if (decision.target_id === 'hero' && heroAlive && decision.mode === 'chase') {
          this._faceActorToward(e, h.x, h.y);
        }
      } else {
        if (snap.state === 'walk' || snap.state === 'run') {
          this.gm021.request_action(e.id, 'idle', { source: 'ai', buffer: false });
        }
        if (decision.target_id === 'hero' && heroAlive && decision.mode === 'chase') {
          this._faceActorToward(e, h.x, h.y);
        }
      }
      // 近战 / 远程普通攻击触发
      e._vx = (e.x - prevEX) / Math.max(dt, 0.0001);
      e._vy = (e.y - prevEY) / Math.max(dt, 0.0001);
      var snapNow = this.gm021.get_snapshot(e.id);
      if (e.alive && heroAlive && decision.mode === 'chase' && decision.in_attack_range &&
          e.attackCooldown <= 0 && snapNow && ['idle', 'walk', 'run'].indexOf(snapNow.state) >= 0 && !e.pendingSpecial) {
        this._faceActorToward(e, h.x, h.y);
        var ar = this.gm021.request_action(e.id, 'attack', { source: 'ai', buffer: false });
        if (ar && ar.ok) {
          var mult = (e.type === 'dragon' && e.phase >= 2) ? 0.85 : 1.0;
          e.attackCooldown = e.def.attackCooldown * mult;
          e.pendingSpecial = null;
        }
      }
    }
    // 怪物间分离
    for (var a = 0; a < this.enemies.length; a++) {
      var ea = this.enemies[a]; if (!ea.alive) continue;
      for (var b = a + 1; b < this.enemies.length; b++) {
        var eb = this.enemies[b]; if (!eb.alive) continue;
        var ddx = eb.x - ea.x, ddy = eb.y - ea.y;
        var dd = Math.hypot(ddx, ddy) || 0.001;
        var min = ea.radius + eb.radius;
        if (dd < min) {
          var push = (min - dd) * 0.5;
          var ux = ddx / dd, uy = ddy / dd;
          this._moveWithCollision(ea, -ux * push, -uy * push);
          this._moveWithCollision(eb, ux * push, uy * push);
          this.gm020.set_position(ea.id, { x: ea.x, y: ea.y });
          this.gm020.set_position(eb.id, { x: eb.x, y: eb.y });
        }
      }
    }
    // GM005 敌人角色：同步坐标 / 目标 / 状态快照
    if (this.gm005Catalog) {
      var g5target = { id: 'hero', x: h.x, y: h.y, alive: heroAlive };
      for (var gi = 0; gi < this.enemies.length; gi++) {
        var g5e = this.enemies[gi];
        if (!g5e.gm005) continue;
        g5e.gm005.setPosition(g5e.x, g5e.y);
        if (g5e.alive) g5e.gm005.tick(dt, g5target);
        g5e.gm005.drainEvents();
      }
    }
  };

  // ---------- v1.2 尸体处理：死亡后闪 3 下，随后从画面消失 ----------
  // 作用：按真实时间推进已死亡怪物的尸体阶段；输入 dt（秒）；输出无（写回 enemy.corpse* 字段）
  DungeonArpgGame.prototype._updateCorpses = function (dt) {
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      if (e.alive) { e.corpseState = 'alive'; e.corpseVisible = true; e.corpseFlash = false; e.corpseGone = false; continue; }
      if (e.corpseGone) { e.corpseState = 'gone'; e.corpseVisible = false; e.corpseFlash = false; continue; }
      e.corpseElapsed = Math.min(CORPSE_BLINK_TOTAL, (e.corpseElapsed || 0) + dt);
      var ph = corpsePhaseAt(e.corpseElapsed);
      e.corpseState = ph.state; e.corpseVisible = ph.visible; e.corpseFlash = ph.flash; e.corpseGone = ph.gone;
    }
  };
  // 作用：在结算态（胜利/失败后主循环不再 step）继续播放尸体闪烁与消失；输入 dt（秒）；输出无
  DungeonArpgGame.prototype.tickCorpseFx = function (dt) {
    if (typeof dt !== 'number' || !isFinite(dt) || dt <= 0) return;
    dt = Math.min(dt, 0.05);
    this._updateCorpses(dt);
  };

  // ---------- GM021 事件 → GM022 攻击实例 ----------
  DungeonArpgGame.prototype._handleActionEvents = function () {
    var events = this.gm021.drain_events();
    for (var i = 0; i < events.length; i++) {
      var ev = events[i];
      if (ev.type === 'frame_event') {
        var p = ev.payload || {};
        if (p.name === 'attack_swing') {
          var actorId = ev.actor_id || p.actor_id;
          this._beginAttack(actorId);
        }
      }
    }
  };

  DungeonArpgGame.prototype._nearestEnemyForArrow = function (range) {
    var best = null, bestD = range;
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i]; if (!e.alive) continue;
      var d = dist(this.hero.x, this.hero.y, e.x, e.y);
      if (d <= bestD && this._hasLos(this.hero, e)) { best = e; bestD = d; }
    }
    return best;
  };

  DungeonArpgGame.prototype._beginAttack = function (actorId) {
    if (!actorId) return;
    var isHero = actorId === 'hero';
    var ent = isHero ? this.hero : this._findEnemy(actorId);
    if (!ent || !ent.alive) return;
    var team = isHero ? 'hero' : 'enemy';
    var h = this.hero;

    if (!isHero) {
      // BOSS 特殊招式
      if (ent.pendingSpecial === 'volley') {
        ent.pendingSpecial = null;
        var baseAng = angleTo(ent.x, ent.y, h.x, h.y);
        [-18, 0, 18].forEach(function (off) {
          var ang = baseAng + off, rad = ang * Math.PI / 180;
          this.gm022.start_attack({
            def_id: 'boss_fireball',
            source: { id: ent.id, x: ent.x, y: ent.y, team: team, direction_deg: ang },
            position: { x: ent.x + Math.cos(rad) * 22, y: ent.y + Math.sin(rad) * 22 },
            direction_deg: ang,
            payload: { damage_pool: { physical: ent.def.volleyDamage || 5, magical: 0, true: 0 }, weapon_id: 'boss_fireball' }
          });
        }, this);
        this._sfx('flame');
        return;
      }
      if (ent.pendingSpecial === 'nova') {
        ent.pendingSpecial = null;
        this.gm022.start_attack({
          def_id: 'boss_nova',
          source: { id: ent.id, x: ent.x, y: ent.y, team: team },
          position: { x: h.x, y: h.y }, direction_deg: 0, active: false,
          payload: { damage_pool: { physical: ent.def.novaDamage || 15, magical: 0, true: 0 }, weapon_id: 'boss_nova' }
        });
        this._sfx('boss');
        return;
      }
    }

    var defId, angle, dmg;
    if (isHero) {
      var hd = ent.def;
      defId = hd.attackDef || (hd.attackKind === 'arrow' ? 'hero_arrow' : 'hero_slash');
      angle = DIR_ANGLE[ent.facing];
      if (hd.attackKind === 'arrow') {
        var tgt = this._nearestEnemyForArrow(280);
        if (tgt) {
          // 箭矢飞行提前量：按目标当前速度预判落点
          var flight = dist(ent.x, ent.y, tgt.x, tgt.y) / 520;
          var leadX = tgt.x + (tgt._vx || 0) * flight * 0.9;
          var leadY = tgt.y + (tgt._vy || 0) * flight * 0.9;
          angle = angleTo(ent.x, ent.y, leadX, leadY);
          this._faceActorToward(ent, leadX, leadY);
        }
      }
      dmg = (this.gm004 && this.gm004.getStats()) ? this.gm004.getStats().final.attack : hd.damage;
      // 箭矢 → shoot（暗潮枪械同音）；近战 → swish（与暗潮近战武器一致）
      this._sfx(hd.attackKind === 'arrow' ? 'shoot' : 'swish');
    } else {
      var ed = ent.def;
      defId = ed.attackDef || 'enemy_slash';
      angle = angleTo(ent.x, ent.y, h.x, h.y);
      dmg = ed.damage;
    }
    var res = this.gm022.start_attack({
      def_id: defId,
      source: { id: ent.id, x: ent.x, y: ent.y, team: team, direction_deg: angle },
      position: (function () {
        // 投射物从身前 14px 生成，避免贴柱站立时胶囊尾端卡进掩体
        if (defId === 'hero_arrow' || defId === 'imp_fireball' || defId === 'boss_fireball') {
          var rad = angle * Math.PI / 180;
          return { x: ent.x + Math.cos(rad) * 14, y: ent.y + Math.sin(rad) * 14 };
        }
        return { x: ent.x, y: ent.y };
      })(),
      direction_deg: angle,
      payload: { damage_pool: { physical: dmg, magical: 0, true: 0 }, weapon_id: defId, attacker_kind: isHero ? 'hero' : ent.type }
    });
    if (!res || !res.ok) {
      this._log('GM022', '释放失败: ' + (res && res.error ? res.error : 'unknown'));
    }
  };

  // ---------- GM022 命中 → GM007 结算 ----------
  DungeonArpgGame.prototype._buildTargets = function () {
    var list = [{
      id: 'hero', team: 'hero', x: this.hero.x, y: this.hero.y,
      alive: this.hero.alive && this.result === 'running', hp: this.hero.hp,
      hurtboxes: [{ id: 'body', type: 'circle', radius: this.hero.radius + 2 }]
    }];
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      list.push({
        id: e.id, team: 'enemy', x: e.x, y: e.y, alive: e.alive, hp: e.hp,
        hurtboxes: [{ id: 'body', type: 'circle', radius: e.radius + 2 }]
      });
    }
    return list;
  };

  DungeonArpgGame.prototype._tickCombat = function (dt) {
    var views = this.gm022.list_attacks();
    for (var i = 0; i < views.length; i++) {
      var v = views[i];
      if (v.def_id === 'boss_nova' && !v.active && v.elapsed >= 0.72) {
        this.gm022.set_attack_active(v.attack_id, true);
        this._sfx('boom');
      }
    }
    var targets = this._buildTargets();
    var hits = this.gm022.tick(dt, targets, this._blockers);
    if (!Array.isArray(hits)) {
      if (hits && hits.error) this._log('GM022', 'tick 失败: ' + hits.error);
      hits = [];
    }
    for (var k = 0; k < hits.length; k++) this._applyHitResult(hits[k]);
    this.gm022.drain_events();
    this.combat.tick(dt);
  };

  DungeonArpgGame.prototype._applyHitResult = function (hit) {
    var sourceId = hit.source_id;
    var targetId = hit.target_id;
    var isHeroTarget = targetId === 'hero';
    var target = isHeroTarget ? this.hero : this._findEnemy(targetId);
    var source = sourceId === 'hero' ? this.hero : this._findEnemy(sourceId);
    if (!target) return;
    if (isHeroTarget && (this.result !== 'running' || !this.hero.alive)) return;
    if (!isHeroTarget && !target.alive) return;
    var payload = hit.payload || {};
    var pool = payload.damage_pool || {};
    var raw = (Number(pool.physical) || 0) + (Number(pool.magical) || 0) + (Number(pool['true']) || 0);
    if (raw <= 0) return;

    // GM021 无敌帧（闪避 / 起身 / 受击后短无敌）拦截
    if (isHeroTarget) {
      var hs = this.gm021.get_snapshot('hero');
      if ((hs && hs.invulnerable) || this.hero.iframes > 0) {
        this._pushHit({ targetId: 'hero', sourceId: sourceId, damage: 0, dodged: true, killed: false, isHeroTarget: true, x: this.hero.x, y: this.hero.y - 22, defId: hit.def_id });
        return;
      }
    } else if (target.iframes > 0) {
      return;
    }

    var tags = ['gm022_hit', String(hit.def_id || '')];
    var res = this.combat.applyDamage(sourceId, targetId, { physical_damage: raw, magical_damage: 0, true_damage: 0, tags: tags });
    if (!res || !res.ok) return;
    var dmg = res.amount, crit = !!res.is_crit, killed = !!res.killed;
    target.hp = res.hp_after;
    if (isHeroTarget && this.gm004) {
      this.gm004.dispatch({ type: 'setHealth', value: res.hp_after });
      this.gm004.drainEvents();
    } else if (!isHeroTarget && target.gm005) {
      var g5r = target.gm005.applyDamage(dmg, sourceId);
      target.gm005.setPosition(target.x, target.y);
      target.gm005.drainEvents();
      if (g5r && typeof g5r.health === 'number') target.hp = g5r.health;
      if (g5r && !g5r.alive) killed = true;
    }
    var sx = source ? source.x : target.x, sy = source ? source.y : target.y;
    var dx = target.x - sx, dy = target.y - sy, l = Math.hypot(dx, dy) || 1;

    if (isHeroTarget) {
      this.stats.damageTaken += dmg;
      this._syncRunCounters();
      this.hero.iframes = 0.38;
      this._sfx('hurt');
      this._pushHit({
        targetId: 'hero', targetName: this.hero.name, sourceId: sourceId,
        damage: dmg, crit: crit, killed: killed, isHeroTarget: true,
        x: this.hero.x, y: this.hero.y - 24, defId: hit.def_id
      });
      if (killed) {
        this.hero.alive = false; this.hero.hp = 0;
        this.gm021.request_action('hero', 'dead', { force: true, source: 'damage', buffer: false });
        this.result = 'lose';
        if (this.gm025Flow && this.gm025Flow.phase === 'playing') {
          try { this.gm025Flow.lose('hero_defeated'); } catch (_) {}
          this.gm025Flow.drain_events();
        }
        this._syncRunFlowResult();
        this._syncRunCounters();
        this._sfx('lose');
        this._log('失败', this.hero.name + ' 倒在了 ' + this.room.name + ' · 按 R 重开');
        return;
      }
      var heavy = (hit.tags && hit.tags.indexOf('heavy') >= 0);
      if (heavy) {
        this.gm021.request_action('hero', 'knockdown', { source: 'damage', buffer: false });
        this.hero.knockdownElapsed = 0;
      } else {
        this.gm021.request_action('hero', 'hit', { source: 'damage', buffer: false });
      }
      this.hero.kbVx = (dx / l) * 120; this.hero.kbVy = (dy / l) * 120;
      this.gm018.trigger_flash('hero', { color: '#ffffff', alpha: 0.9, duration: 0.12 });
      return;
    }

    // 怪物受击
    this.stats.damageDealt += dmg;
    this.stats.hits += 1;
    this._pushHit({
      targetId: target.id, targetName: target.name, sourceId: sourceId,
      damage: dmg, crit: crit, killed: killed, isHeroTarget: false,
      x: target.x, y: target.y - (target.def.isBoss ? 58 : 28), defId: hit.def_id
    });
    this._sfx('hit');
    if (crit) this._sfx('proc');
    if (killed) {
      target.alive = false; target.hp = 0; target.pendingSpecial = null;
      target.corpseElapsed = 0; target.corpseGone = false; target.corpseVisible = true; target.corpseFlash = false; target.corpseState = 'corpse';
      this.stats.kills += 1;
      this._sfx('pop');
      if (target.def.isBoss) this._sfx('boom');
      this.gm021.request_action(target.id, 'dead', { force: true, source: 'damage', buffer: false });
      this.gm020.mark_dead(target.id);
      this._log('击杀', target.name + ' 被击败');
    } else {
      target.iframes = 0.16;
      target.kbVx = (dx / l) * (target.def.isBoss ? 18 : 95);
      target.kbVy = (dy / l) * (target.def.isBoss ? 18 : 95);
      this.gm021.request_action(target.id, 'hit', { source: 'damage', buffer: false });
      this.gm018.trigger_flash(target.id, { color: '#ffffff', alpha: 0.9, duration: 0.12 });
      if (target.pendingSpecial) {
        target.pendingSpecial = null;
        if (target.type === 'dragon') { target.volleyCd = Math.min(target.volleyCd, 0.9); target.novaCd = Math.min(target.novaCd, 1.2); }
      }
      var heroSnap = { id: 'hero', x: this.hero.x, y: this.hero.y, team: 'hero', alive: this.hero.alive, hp: this.hero.hp, stealth: 0, noise_level: 0, tags: ['player'] };
      var pv = this.gm020.on_damaged(target.id, heroSnap, dmg);
      if (pv && pv.ok) {
        if (pv.provoked) target.attackCooldown = Math.min(target.attackCooldown, 0.35);
      }
      // BOSS 阶段切换
      if (target.type === 'dragon' && target.phase === 1 && target.hp <= target.maxHp * target.def.phase2At) {
        this._enterBossPhase2(target);
      }
    }
    this._syncRunCounters();
    this._checkRoomClear();
  };

  DungeonArpgGame.prototype._enterBossPhase2 = function (boss) {
    boss.phase = 2;
    boss.phaseTag = 'phase2_enraged';
    boss.pendingSpecial = null;
    boss.volleyCd = 0.55; boss.novaCd = 0.65; boss.attackCooldown = 0.55; // 二阶段先红圈震地，紧接三连火球
    var res = this.gm020.set_profile(boss.id, 'boss_phase2', { phase_tag: 'phase2_enraged' });
    if (!res || !res.ok) this._log('GM020', 'Boss 阶段切换失败: ' + (res && res.error ? res.error : 'unknown'));
    this._drainBehaviorEvents();
    this._sfx('boss');
    this._log('BOSS', '深渊魔龙进入二阶段 · 狂暴！三连火球 + 红圈震地');
  };

  DungeonArpgGame.prototype._checkRoomClear = function () {
    if (this.roomCleared || this.result !== 'running') return;
    var allDead = true;
    for (var i = 0; i < this.enemies.length; i++) if (this.enemies[i].alive) { allDead = false; break; }
    if (!allDead) return;
    this.roomCleared = true;
    this.stats.roomsCleared += 1;
    this._syncRunCounters();
    if (this.roomIndex < ROOMS.length - 1) {
      var healAmt = Math.round(this.hero.maxHp * 0.35);
      if (this.hero.alive) {
        this.combat.heal('hero', 'hero', healAmt, {});
        var us = this.combat.getUnitState('hero');
        if (us) this.hero.hp = us.hp;
        if (this.gm004) {
          this.gm004.dispatch({ type: 'heal', amount: healAmt });
          this.gm004.dispatch({ type: 'setHealth', value: this.hero.hp });
          this.gm004.drainEvents();
        }
      }
      this.portalActive = true;
      this._sfx('heal');
      this._sfx('chest');
      this._log('清场', this.room.name + ' 清场！生命回复 +' + healAmt + ' · 传送门已开启');
      this._saveCheckpoint(this.roomIndex + 1, false);
    } else {
      this.result = 'win';
      if (this.gm025Flow && this.gm025Flow.phase === 'playing') {
        try { this.gm025Flow.win('boss_defeated'); } catch (_) {}
        this.gm025Flow.drain_events();
      }
      this._syncRunFlowResult();
      this._syncRunCounters();
      this._sfx('win');
      this._log('胜利', '深渊魔龙倒下！三间地牢通关');
      this._saveCheckpoint(0, true);
    }
  };

  DungeonArpgGame.prototype._drainBehaviorEvents = function () {
    var evs = this.gm020.drain_events();
    for (var i = 0; i < evs.length; i++) {
      var e = evs[i];
      this.recentBehaviorEvents.push(e);
      if (e.type === 'call_for_help') {
        var helpers = (e.payload && e.payload.helpers) || [];
        var caller = this._findEnemy(e.behavior_id);
        this._log('GM020', (caller ? caller.name : e.behavior_id) + ' 群体呼叫！' + helpers.length + ' 名同伴进入追击');
      } else if (e.type === 'profile_switched') {
        // 已在 _enterBossPhase2 记录主要日志
      }
    }
    if (this.recentBehaviorEvents.length > 60) this.recentBehaviorEvents = this.recentBehaviorEvents.slice(-60);
  };

  // ---------- 存读档（GM001） ----------
  DungeonArpgGame.prototype._saveCheckpoint = function (nextRoom, completed) {
    try {
      var r = this.saveStore.save({
        schema: SAVE_SCHEMA, heroId: this.heroId, nextRoom: nextRoom,
        clearedRoom: this.roomIndex, completed: !!completed, gameTime: round3(this.time)
      });
      return !!(r && r.ok);
    } catch (_) { return false; }
  };
  DungeonArpgGame.prototype.getSaveInfo = function () {
    try {
      var res = this.saveStore.load();
      if (!res || !res.ok || !res.data) return null;
      var d = res.data;
      if (!d || d.schema !== SAVE_SCHEMA) return null;
      return deepCopy(d);
    } catch (_) { return null; }
  };
  DungeonArpgGame.prototype.hasContinue = function () {
    var d = this.getSaveInfo();
    return !!(d && !d.completed && typeof d.nextRoom === 'number' && d.nextRoom >= 1 && d.nextRoom < ROOMS.length);
  };
  DungeonArpgGame.prototype.continueGame = function () {
    var d = this.getSaveInfo();
    if (!d || d.completed) return false;
    var room = Number(d.nextRoom);
    if (!(room >= 1 && room < ROOMS.length)) return false;
    this.reset({ heroId: d.heroId, startRoom: room });
    this._log('存档', '从 GM001 存档继续 · 第 ' + (room + 1) + ' 间 ' + this.room.name);
    return true;
  };

  // ---------- 主循环 ----------
  DungeonArpgGame.prototype.step = function (dt, input) {
    if (this.paused) return this.snapshot();
    if (typeof dt !== 'number' || !isFinite(dt) || dt <= 0) return this.snapshot();
    dt = Math.min(dt, 0.05);
    this.time += dt;
    input = input || {};
    var h = this.hero;
    // 主角噪声（供 GM020 听觉使用）
    var hs = this.gm021.get_snapshot('hero');
    var moving = !!(input.left || input.right || input.up || input.down);
    this._heroNoise = h.alive ? (moving ? (input.run ? 1.5 : 0.8) : 0) : 0;
    // 1. 主角输入 / 移动 / 传送门
    this._stepHero(dt, input);
    // 2. 怪物 GM020 决策 + 移动
    if (this.result === 'running') this._stepEnemies(dt);
    // 3. GM021 推进全部动作并消费 frame_event
    this.gm021.tick(dt);
    this._handleActionEvents();
    // 4. GM022 判定 → GM007 结算
    if (this.result === 'running') this._tickCombat(dt);
    // 5. GM020 事件落日志
    this._drainBehaviorEvents();
    // 6. GM019 / GM018 表现推进 + 怪物尸体闪烁/消失
    this.gm019.tick(dt);
    this.gm018.tick(dt);
    this._updateCorpses(dt);
    this._syncArtStates();
    return this.snapshot();
  };

  DungeonArpgGame.prototype._artStateFor = function (ent, def, isHero) {
    var snap = this.gm021.get_snapshot(ent.id);
    var state = snap ? snap.state : 'idle';
    return state + '_' + ent.facing;
  };
  DungeonArpgGame.prototype._syncArtStates = function () {
    var self = this;
    function apply(ent, def, isHero) {
      var want = self._artStateFor(ent, def, isHero);
      if (ent.artState === want) return;
      var r = self.gm018.set_state(ent.id, want, { force: true });
      if (r && r.ok) ent.artState = want;
    }
    apply(this.hero, this.hero.def, true);
    for (var i = 0; i < this.enemies.length; i++) {
      apply(this.enemies[i], this.enemies[i].def, false);
    }
  };

  // ---------- 只读输出 ----------
  DungeonArpgGame.prototype.getEnemyDebug = function () {
    var out = [];
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      var bv = this.gm020.get_view(e.id);
      var as = this.gm021.get_snapshot(e.id);
      out.push({
        id: e.id, x: round3(e.x), y: round3(e.y), alive: e.alive,
        behavior: bv ? deepCopy(bv) : null,
        action: as ? { state: as.state, frame_index: as.frame_index, frame_count: as.frame_count } : null
      });
    }
    return out;
  };

  DungeonArpgGame.prototype.renderData = function () {
    var sceneView = this.gm019.build_draw_list(this._sceneGeom, {
      visible_rect: { x: 0, y: 0, width: WORLD_W, height: WORLD_H },
      time: this.time
    });
    var actors = this.gm018.get_draw_list();
    for (var ai = 0; ai < actors.length; ai++) {
      var it = actors[ai];
      var who = it.actor_id === 'hero' ? this.hero : this._findEnemy(it.actor_id);
      if (who) {
        it.x = who.x; it.y = who.y; it.radius = who.radius;
        it.team = it.actor_id === 'hero' ? 'hero' : 'enemy';
        it.name = it.actor_id === 'hero' ? this.hero.name : who.name;
        it.hp = who.hp; it.maxHp = who.maxHp;
        it.alive = it.actor_id === 'hero' ? this.hero.alive : !!who.alive;
        it.isBoss = !!(it.actor_id !== 'hero' && who.def && who.def.isBoss);
        // 尸体隐藏/消散阶段不进绘制列表（英雄不走怪物尸体流程）
        var isEnemyActor = it.actor_id !== 'hero';
        it.corpseState = isEnemyActor ? (who.corpseState || (who.alive ? 'alive' : 'corpse')) : 'alive';
        it.corpseFlash = isEnemyActor && !who.alive ? !!who.corpseFlash : false;
        it.corpseGone = isEnemyActor && !who.alive ? !!who.corpseGone : false;
        it.corpseVisible = isEnemyActor && !who.alive ? (who.corpseVisible !== false && !who.corpseGone) : true;
        if (it.corpseGone || !it.corpseVisible) it.visible = false;
      }
    }
    actors = actors.filter(function (a) { return a.visible !== false; });
    return {
      sceneItems: sceneView && sceneView.items ? sceneView.items : [],
      actors: actors,
      attacks: this.gm022.list_attacks(),
      blockers: this._blockers,
      torches: this.room.torches,
      world: { width: WORLD_W, height: WORLD_H, cols: COLS, rows: ROWS, tile: TILE },
      view: { width: VIEW_W, height: VIEW_H }
    };
  };

  DungeonArpgGame.prototype.snapshot = function () {
    var hs = this.gm021.get_snapshot('hero');
    var heroOut = {
      id: 'hero', name: this.hero.name, heroKey: this.heroKey || this.hero.heroKey,
      x: round3(this.hero.x), y: round3(this.hero.y), facing: this.hero.facing, facingName: DIR_NAMES[this.hero.facing],
      facing8: this.hero.facing8 || 'S',
      hp: this.hero.hp, maxHp: this.hero.maxHp, alive: this.hero.alive,
      state: hs ? hs.state : 'idle', actionState: hs ? hs.state : 'idle',
      frameIndex: hs ? hs.frame_index : 0, frameCount: hs ? hs.frame_count : 0,
      actionElapsed: hs ? round3(hs.action_elapsed) : 0, actionDuration: hs ? round3(hs.action_duration) : 0,
      invulnerable: !!(hs && hs.invulnerable) || this.hero.iframes > 0,
      canMove: !!(hs && hs.can_move), activeWindows: hs ? hs.active_windows.map(function (w) { return w.tag; }) : [],
      def: {
        id: this.hero.def.id, name: this.hero.def.name, tag: this.hero.def.tag,
        attackKind: this.hero.def.attackKind, desc: this.hero.def.desc,
        weapon: this.hero.def.weapon ? deepCopy(this.hero.def.weapon) : null
      }
    };
    var enemiesOut = [];
    var aliveCount = 0;
    for (var i = 0; i < this.enemies.length; i++) {
      var e = this.enemies[i];
      var as = this.gm021.get_snapshot(e.id);
      var bv = this.gm020.get_view(e.id);
      var dec = bv ? bv.last_decision : null;
      if (e.alive) aliveCount++;
      enemiesOut.push({
        id: e.id, name: e.name, type: e.type, isBoss: !!e.def.isBoss,
        x: round3(e.x), y: round3(e.y), facing: e.facing, facing8: e.facing8 || 'S', hp: e.hp, maxHp: e.maxHp, alive: e.alive,
        sheet: e.def.sheet, artState: e.artState,
        state: as ? as.state : 'dead', actionState: as ? as.state : 'dead',
        frameIndex: as ? as.frame_index : 0, frameCount: as ? as.frame_count : 0,
        corpseState: e.alive ? 'alive' : (e.corpseState || 'corpse'),
        corpseVisible: e.alive ? true : !e.corpseGone && e.corpseVisible !== false,
        corpseFlash: !e.alive && !!e.corpseFlash,
        corpseGone: !e.alive && !!e.corpseGone,
        corpseElapsed: e.alive ? 0 : round3(e.corpseElapsed || 0),
        behaviorMode: bv ? bv.state : (e.alive ? 'idle' : 'dead'),
        behaviorReason: dec ? dec.reason : null,
        behaviorProfile: bv ? bv.profile_id : e.profileId,
        phase: e.type === 'dragon' ? e.phase : null,
        phaseTag: bv ? bv.phase_tag : null,
        alertRadius: bv ? bv.profile.alert_radius : null,
        chaseRadius: bv ? bv.profile.chase_radius : null,
        attackRange: bv ? bv.profile.attack_range : null,
        threatTable: bv ? deepCopy(bv.threat_table) : []
      });
    }
    var boss = null;
    for (var b = 0; b < this.enemies.length; b++) {
      if (this.enemies[b].def.isBoss) {
        var be = this.enemies[b];
        boss = {
          id: be.id, name: be.name, hp: be.hp, maxHp: be.maxHp, alive: be.alive,
          phase: be.phase, phaseTag: be.phaseTag, x: round3(be.x), y: round3(be.y),
          facing: be.facing, facing8: be.facing8 || 'S', sheet: be.def.sheet, artState: be.artState,
          corpseState: be.alive ? 'alive' : (be.corpseState || 'corpse'), corpseVisible: be.alive ? true : !be.corpseGone && be.corpseVisible !== false,
          corpseFlash: !be.alive && !!be.corpseFlash, corpseGone: !be.alive && !!be.corpseGone, corpseElapsed: be.alive ? 0 : round3(be.corpseElapsed || 0)
        };
        break;
      }
    }
    var tele = [];
    var atks = this.gm022.list_attacks();
    for (var k = 0; k < atks.length; k++) {
      if (atks[k].def_id === 'boss_nova') {
        tele.push({
          attackId: atks[k].attack_id, x: atks[k].position.x, y: atks[k].position.y,
          radius: atks[k].shape.radius, active: atks[k].active, elapsed: round3(atks[k].elapsed)
        });
      }
    }
    return {
      schema: SCHEMA, time: round3(this.time), paused: this.paused, result: this.result,
      world: { width: WORLD_W, height: WORLD_H, cols: COLS, rows: ROWS, tile: TILE },
      view: { width: VIEW_W, height: VIEW_H },
      heroId: this.heroId, hero: heroOut,
      roomIndex: this.roomIndex, roomName: this.room.name, roomSubtitle: this.room.subtitle,
      roomTotal: ROOMS.length, roomCleared: this.roomCleared, portalActive: this.portalActive,
      portal: this.room.portal ? { x: this.room.portal.x, y: this.room.portal.y } : null,
      enemies: enemiesOut, aliveCount: aliveCount, totalCount: this.enemies.length,
      boss: boss, telegraphs: tele,
      stats: deepCopy(this.stats),
      logs: this.logs.slice(-10),
      hitLog: this.hitLog.slice(-12),
      recentBehaviorEvents: this.recentBehaviorEvents.slice(-15).map(function (ev) {
        return { type: ev.type, behavior_id: ev.behavior_id, payload: deepCopy(ev.payload || {}) };
      })
    };
  };

  function createGame(options) {
    return new DungeonArpgGame(options || {});
  }

  return {
    SCHEMA: SCHEMA,
    SAVE_SCHEMA: SAVE_SCHEMA,
    TILE: TILE, COLS: COLS, ROWS: ROWS, WORLD_W: WORLD_W, WORLD_H: WORLD_H,
    VIEW_W: VIEW_W, VIEW_H: VIEW_H,
    CORPSE_BLINK_HOLD: CORPSE_BLINK_HOLD, CORPSE_BLINK_HALF: CORPSE_BLINK_HALF,
    CORPSE_BLINK_COUNT: CORPSE_BLINK_COUNT, CORPSE_BLINK_TOTAL: CORPSE_BLINK_TOTAL,
    corpsePhaseAt: corpsePhaseAt,
    DIR_VEC: DIR_VEC, DIR_NAMES: DIR_NAMES, DIR_ANGLE: DIR_ANGLE,
    FACING8_NAMES: FACING8_NAMES, facing8FromVec: facing8FromVec,
    ACTION_STATES: ACTION_STATES, ACTION_LABELS: ACTION_LABELS, BEHAVIOR_LABELS: BEHAVIOR_LABELS,
    HERO_DEFS: HERO_DEFS, ENEMY_DEFS: ENEMY_DEFS, ROOMS: ROOMS,
    DungeonArpgGame: DungeonArpgGame,
    createGame: createGame,
    findHeroDef: findHeroDef
  };
});