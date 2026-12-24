/* GM008 场景（2D 空间与场景运行时通用模板）· JS 核心（经典脚本，浏览器 file:// 与 Node 通用）
 * 暴露 GM008Core（Node 下 module.exports 同时挂 globalThis.GM008Core）。
 * 口径与 Python 标准入口 standard/python/main.py 一致：2D 矩形场景 + 网格、边界 / 障碍、
 * 出生点 / 传送门 / 区域 / 交互点 / 巡逻路线、实体位置注册、只读视图；寻路 / 视线 / 3D 预留。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (typeof globalThis !== "undefined") globalThis.GM008Core = api;
  else if (root) root.GM008Core = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:scene-core";
  var MODULE_CODE = "GM008";
  var MODULE_NAME = "场景（2D 空间与场景运行时通用模板）";
  var VERSION = "0.2.0";
  var PROVIDES = ["scene.catalog", "scene.runtime", "scene.view"];
  var DEFAULT_TILE_SIZE = 32;
  var DEFAULT_START_SCENE = "dungeon_corridor";
  var DEFAULT_SYSTEM_ID = "gm008-demo";
  var DEFAULT_RADIUS = 28;
  var AREA_KINDS = ["zone", "trigger"];
  var AREA_ZONE_TYPES = ["normal", "pvp", "pve", "build"];
  var RESERVED_FEATURES = {
    pathfinding: "reserved",
    line_of_sight: "reserved",
    third_dimension: "not_in_scope"
  };

  var RULES = [
    "第一版只做 2D 矩形场景 + 网格：width / height 是格数，tile_size 是像素/格；场景外自动阻挡，blocked_tiles 是内部障碍格。",
    "坐标原点在左上角，x 向右、y 向下；is_walkable(x, y) 同时检查是否越界与是否命中障碍格，不做连续碰撞形状。",
    "场景定义与运行时分离：scene.catalog 是静态定义（出生点 / 传送门 / 区域 / 交互点 / 巡逻路线），scene.runtime 管当前场景与实体坐标注册。",
    "场景只保存实体坐标与所属区域，不保存生命 / 属性 / AI / 技能 / 战斗状态；这些仍由 GM004 / GM005 / GM006 / GM007 负责。",
    "区域是半开区间矩形 [x, x+width) × [y, y+height)，分 zone 与 trigger；zone 可用 zone_type 标 normal / pvp / pve / build（建造区可带 territory_id 作空间关联），进入 / 离开时发 area_entered / area_exited。",
    "trigger 区域进入时发 trigger_fired；once=true 的 trigger 在一次系统运行周期内只触发一次，跨 load_scene 保持已触发；reset 会清空全部已触发记录。",
    "传送门 use_portal 校验实体是否在半径内；切换场景时清空当前场景实体，把传送实体放到目标场景的 target_spawn 并返回新位置。",
    "交互点只记录位置 / 类型 / 半径；request_interact 只校验距离并发 interact_requested 事件，不执行拾取、开门、对话等业务逻辑。",
    "寻路 find_path、视线 check_line_of_sight 只预留返回 {supported:false, status:'reserved'}；不做渲染、镜头、光照、物理、动画与 3D。",
    "渲染层只读 get_view_state() / scene.view 与订阅事件；所有快照、配置、事件载荷均深拷贝，外部修改不影响内部状态。"
  ];

  var EVENT_TYPES = [
    "scene_created", "scene_loaded", "scene_reset",
    "entity_added", "entity_removed", "entity_moved", "movement_blocked",
    "area_entered", "area_exited", "trigger_fired",
    "portal_used", "interact_requested"
  ];

  var DEFAULT_SCENES = [
    {
      id: "dungeon_corridor",
      name: "地牢走廊",
      tile_size: 32,
      width: 16,
      height: 10,
      blocked_tiles: [[7, 6]],
      spawn_points: [
        { id: "start", name: "起点", x: 64, y: 160 },
        { id: "hall_spawn", name: "连廊入口", x: 352, y: 112 }
      ],
      portals: [
        { id: "to_branch", name: "分支房间入口", x: 472, y: 112, radius: 24, target_scene: "branch_room", target_spawn: "entry" }
      ],
      areas: [
        { id: "corridor_zone", name: "左侧走廊", kind: "zone", x: 16, y: 64, width: 160, height: 192 },
        { id: "hub_zone", name: "中央枢纽", kind: "zone", x: 176, y: 96, width: 144, height: 144 },
        { id: "hall_zone", name: "双列连廊", kind: "zone", x: 320, y: 48, width: 176, height: 128 },
        { id: "hall_trigger", name: "连廊触发区", kind: "trigger", once: true, x: 340, y: 56, width: 140, height: 100 }
      ],
      interactables: [
        { id: "clue_1", name: "线索", kind: "clue", x: 400, y: 112, radius: 24 }
      ],
      patrol_routes: [
        { id: "skeleton_patrol", name: "骷髅巡逻", loop: true, points: [[320, 112], [448, 112]] }
      ]
    },
    {
      id: "branch_room",
      name: "分支房间",
      tile_size: 32,
      width: 12,
      height: 10,
      blocked_tiles: [[5, 6], [6, 6]],
      spawn_points: [
        { id: "entry", name: "入口", x: 48, y: 48 },
        { id: "alt", name: "角落出生点", x: 48, y: 256 }
      ],
      portals: [
        { id: "back_to_corridor", name: "返回走廊", x: 48, y: 112, radius: 24, target_scene: "dungeon_corridor", target_spawn: "start" }
      ],
      areas: [
        { id: "branch_zone", name: "分支区域", kind: "zone", x: 96, y: 32, width: 240, height: 160 },
        { id: "treasure_trigger", name: "宝物触发区", kind: "trigger", once: true, x: 128, y: 48, width: 160, height: 96 }
      ],
      interactables: [
        { id: "key", name: "钥匙", kind: "key", x: 160, y: 96, radius: 24 },
        { id: "treasure", name: "宝物", kind: "treasure", x: 208, y: 96, radius: 24 },
        { id: "merchant_clue", name: "商人线索", kind: "merchant", x: 288, y: 96, radius: 24 }
      ],
      patrol_routes: [
        { id: "guard_loop", name: "守卫巡逻", loop: true, points: [[112, 80], [272, 80]] }
      ]
    }
  ];

  function deepClone(v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  }
  function round6(v) { return Math.round(Number(v) * 1e6) / 1e6; }
  function isNum(v) { return typeof v === "number" && Number.isFinite(v); }
  function requireNum(value, name, fallback) {
    if (value === undefined || value === null) {
      if (fallback !== undefined) return Number(fallback);
      throw new Error(name + " 必须是数字");
    }
    if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(name + " 必须是数字");
    return value;
  }
  function requireInt(value, name, fallback) {
    if (value === undefined || value === null) {
      if (fallback !== undefined) return Math.trunc(Number(fallback));
      throw new Error(name + " 必须是整数");
    }
    if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError(name + " 必须是整数");
    if (!Number.isInteger(value)) throw new Error(name + " 必须是整数");
    return value;
  }
  function requireStr(value, name) {
    if (typeof value !== "string" || !value.trim()) throw new Error(name + " 必须是非空字符串");
    return value.trim();
  }
  function optionalName(raw, fallback, key) {
    var k = key || "name";
    var v = raw[k];
    if (v === undefined || v === null || v === "") return fallback;
    return requireStr(v, k);
  }
  function requireBool(value, name, fallback) {
    if (value === undefined || value === null) return fallback === undefined ? false : fallback;
    if (typeof value !== "boolean") throw new TypeError(name + " 必须是布尔值");
    return value;
  }
  function inBounds(x, y, w, h) { return x >= 0 && y >= 0 && x < w && y < h; }
  function pointWalkable(x, y, w, h, tileSize, blockedSet) {
    if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    if (!inBounds(x, y, w, h)) return false;
    var tx = Math.floor(x / tileSize);
    var ty = Math.floor(y / tileSize);
    return !blockedSet[tx + "," + ty];
  }
  function pointInRect(x, y, area) {
    var ax = Number(area.x), ay = Number(area.y);
    return x >= ax && x < ax + Number(area.width) && y >= ay && y < ay + Number(area.height);
  }
  function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }
  function validateUnique(items, key, label) {
    var seen = {};
    for (var i = 0; i < items.length; i++) {
      var id = items[i][key];
      if (seen[id]) throw new Error(label + " id 重复：" + id);
      seen[id] = true;
    }
  }

  function normalizeScene(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new TypeError("scene 定义必须是对象");
    var sid = requireStr(raw.id, "scene.id");
    var name = optionalName(raw, sid);
    var width = requireInt(raw.width, "width");
    var height = requireInt(raw.height, "height");
    if (width <= 0 || height <= 0) throw new Error("width / height 必须大于 0");
    var tileSize = requireNum(raw.tile_size, "tile_size", DEFAULT_TILE_SIZE);
    if (tileSize <= 0) throw new Error("tile_size 必须大于 0");
    var widthPx = round6(width * tileSize);
    var heightPx = round6(height * tileSize);

    var blockedTiles = [], blockedSet = {};
    var rawBlocked = raw.blocked_tiles;
    if (rawBlocked === undefined || rawBlocked === null) rawBlocked = [];
    if (!Array.isArray(rawBlocked)) throw new TypeError("blocked_tiles 必须是数组");
    for (var i = 0; i < rawBlocked.length; i++) {
      var item = rawBlocked[i];
      if (!Array.isArray(item) || item.length !== 2) throw new Error("blocked_tiles[" + i + "] 必须是 [tx, ty]");
      var tx = requireInt(item[0], "blocked_tiles[" + i + "].x");
      var ty = requireInt(item[1], "blocked_tiles[" + i + "].y");
      if (tx < 0 || ty < 0 || tx >= width || ty >= height) throw new Error("blocked_tiles[" + i + "] 越界：(" + tx + ", " + ty + ")");
      var key = tx + "," + ty;
      if (!blockedSet[key]) { blockedSet[key] = true; blockedTiles.push([tx, ty]); }
    }
    function walkableLocal(x, y) {
      return pointWalkable(x, y, widthPx, heightPx, tileSize, blockedSet);
    }

    var spawnPoints = [];
    var rawSpawns = raw.spawn_points || [];
    if (!Array.isArray(rawSpawns)) throw new TypeError("spawn_points 必须是数组");
    for (var si = 0; si < rawSpawns.length; si++) {
      var sp = rawSpawns[si];
      if (!sp || typeof sp !== "object" || Array.isArray(sp)) throw new TypeError("spawn_points[" + si + "] 必须是对象");
      var spId = requireStr(sp.id, "spawn.id");
      var sx = requireNum(sp.x, "spawn.x");
      var sy = requireNum(sp.y, "spawn.y");
      if (!walkableLocal(sx, sy)) throw new Error("出生点 " + spId + " 不在可行走范围内：(" + sx + ", " + sy + ")");
      spawnPoints.push({ id: spId, name: optionalName(sp, spId), x: sx, y: sy, tx: Math.floor(sx / tileSize), ty: Math.floor(sy / tileSize) });
    }
    validateUnique(spawnPoints, "id", "spawn");

    var portals = [];
    var rawPortals = raw.portals || [];
    if (!Array.isArray(rawPortals)) throw new TypeError("portals 必须是数组");
    for (var pi = 0; pi < rawPortals.length; pi++) {
      var p = rawPortals[pi];
      if (!p || typeof p !== "object" || Array.isArray(p)) throw new TypeError("portals[" + pi + "] 必须是对象");
      var pId = requireStr(p.id, "portal.id");
      var px = requireNum(p.x, "portal.x");
      var py = requireNum(p.y, "portal.y");
      if (!walkableLocal(px, py)) throw new Error("传送门 " + pId + " 不在可行走范围内：(" + px + ", " + py + ")");
      var pr = requireNum(p.radius, "portal.radius", DEFAULT_RADIUS);
      if (pr <= 0) throw new Error("portal.radius 必须大于 0");
      var targetScene = requireStr(p.target_scene, "portal.target_scene");
      var targetSpawn = (p.target_spawn === undefined || p.target_spawn === null || p.target_spawn === "") ? "" : requireStr(p.target_spawn, "portal.target_spawn");
      portals.push({ id: pId, name: optionalName(p, pId), x: px, y: py, radius: pr, target_scene: targetScene, target_spawn: targetSpawn });
    }
    validateUnique(portals, "id", "portal");

    var areas = [];
    var rawAreas = raw.areas || [];
    if (!Array.isArray(rawAreas)) throw new TypeError("areas 必须是数组");
    for (var ai = 0; ai < rawAreas.length; ai++) {
      var a = rawAreas[ai];
      if (!a || typeof a !== "object" || Array.isArray(a)) throw new TypeError("areas[" + ai + "] 必须是对象");
      var aId = requireStr(a.id, "area.id");
      var kind = a.kind === undefined || a.kind === null ? "zone" : a.kind;
      if (AREA_KINDS.indexOf(kind) < 0) throw new Error("area.kind 只能是 zone / trigger：" + kind);
      var ax = requireNum(a.x, "area.x"), ay = requireNum(a.y, "area.y");
      var aw = requireNum(a.width, "area.width"), ah = requireNum(a.height, "area.height");
      if (aw <= 0 || ah <= 0) throw new Error("area.width / height 必须大于 0");
      if (ax < 0 || ay < 0 || ax + aw > widthPx + 1e-6 || ay + ah > heightPx + 1e-6) throw new Error("区域 " + aId + " 超出场景边界");
      var zoneType = (a.zone_type === undefined || a.zone_type === null || a.zone_type === "") ? "normal" : requireStr(a.zone_type, "area.zone_type");
      if (AREA_ZONE_TYPES.indexOf(zoneType) < 0) throw new Error("area.zone_type 只能是 normal / pvp / pve / build：" + zoneType);
      var territoryId = (a.territory_id === undefined || a.territory_id === null || a.territory_id === "") ? null : requireStr(a.territory_id, "area.territory_id");
      areas.push({ id: aId, name: optionalName(a, aId), kind: kind, zone_type: zoneType, territory_id: territoryId, x: ax, y: ay, width: aw, height: ah, once: requireBool(a.once, "area.once", false) });
    }
    validateUnique(areas, "id", "area");

    var interactables = [];
    var rawInteractables = raw.interactables || [];
    if (!Array.isArray(rawInteractables)) throw new TypeError("interactables 必须是数组");
    for (var ii = 0; ii < rawInteractables.length; ii++) {
      var it = rawInteractables[ii];
      if (!it || typeof it !== "object" || Array.isArray(it)) throw new TypeError("interactables[" + ii + "] 必须是对象");
      var itId = requireStr(it.id, "interactable.id");
      var ix = requireNum(it.x, "interactable.x"), iy = requireNum(it.y, "interactable.y");
      if (!inBounds(ix, iy, widthPx, heightPx)) throw new Error("交互点 " + itId + " 超出场景边界");
      var ir = requireNum(it.radius, "interactable.radius", DEFAULT_RADIUS);
      if (ir <= 0) throw new Error("interactable.radius 必须大于 0");
      interactables.push({ id: itId, name: optionalName(it, itId), kind: optionalName(it, "point", "kind"), x: ix, y: iy, radius: ir });
    }
    validateUnique(interactables, "id", "interactable");

    var patrolRoutes = [];
    var rawRoutes = raw.patrol_routes || [];
    if (!Array.isArray(rawRoutes)) throw new TypeError("patrol_routes 必须是数组");
    for (var ri = 0; ri < rawRoutes.length; ri++) {
      var rt = rawRoutes[ri];
      if (!rt || typeof rt !== "object" || Array.isArray(rt)) throw new TypeError("patrol_routes[" + ri + "] 必须是对象");
      var rId = requireStr(rt.id, "patrol_route.id");
      if (!Array.isArray(rt.points) || !rt.points.length) throw new Error("巡逻路线 " + rId + " 至少需要 1 个点");
      var points = [];
      for (var pi2 = 0; pi2 < rt.points.length; pi2++) {
        var pt = rt.points[pi2];
        if (!Array.isArray(pt) || pt.length !== 2) throw new Error("patrol_route " + rId + " points[" + pi2 + "] 必须是 [x, y]");
        var ptx = requireNum(pt[0], "patrol_route.point.x"), pty = requireNum(pt[1], "patrol_route.point.y");
        if (!inBounds(ptx, pty, widthPx, heightPx)) throw new Error("巡逻路线 " + rId + " 的 points[" + pi2 + "] 越界");
        points.push([ptx, pty]);
      }
      patrolRoutes.push({ id: rId, name: optionalName(rt, rId), loop: requireBool(rt.loop, "patrol_route.loop", false), points: points });
    }
    validateUnique(patrolRoutes, "id", "patrol_route");

    var meta = raw.meta;
    if (meta === undefined || meta === null) meta = {};
    if (typeof meta !== "object" || Array.isArray(meta)) throw new TypeError("scene.meta 必须是对象");

    return {
      id: sid, name: name, tile_size: tileSize, width: width, height: height,
      width_px: widthPx, height_px: heightPx, blocked_tiles: blockedTiles,
      spawn_points: spawnPoints, portals: portals, areas: areas,
      interactables: interactables, patrol_routes: patrolRoutes, meta: deepClone(meta)
    };
  }

  function normalizeSceneSystem(options) {
    if (options === undefined || options === null) options = {};
    if (typeof options !== "object" || Array.isArray(options)) throw new TypeError("options 必须是对象");
    var rawScenes = options.scenes;
    if (rawScenes === undefined || rawScenes === null) rawScenes = DEFAULT_SCENES;
    if (!Array.isArray(rawScenes) || !rawScenes.length) throw new Error("scenes 必须是非空数组");
    var scenes = rawScenes.map(function (s) { return normalizeScene(s); });
    var byId = {};
    for (var i = 0; i < scenes.length; i++) {
      if (byId[scenes[i].id]) throw new Error("场景 id 重复：" + scenes[i].id);
      byId[scenes[i].id] = scenes[i];
    }
    var startScene = (options.start_scene === undefined || options.start_scene === null || options.start_scene === "") ? scenes[0].id : requireStr(options.start_scene, "start_scene");
    if (!byId[startScene]) throw new Error("起始场景不存在：" + startScene);
    for (var si = 0; si < scenes.length; si++) {
      var sc = scenes[si];
      for (var pi = 0; pi < sc.portals.length; pi++) {
        var portal = sc.portals[pi];
        var target = byId[portal.target_scene];
        if (!target) throw new Error("传送门 " + portal.id + " 的目标场景不存在：" + portal.target_scene);
        var spawnId = portal.target_spawn;
        if (!spawnId) {
          if (!target.spawn_points.length) throw new Error("传送门 " + portal.id + " 的目标场景没有出生点");
          spawnId = target.spawn_points[0].id;
        }
        var found = target.spawn_points.some(function (sp) { return sp.id === spawnId; });
        if (!found) throw new Error("传送门 " + portal.id + " 的目标出生点不存在：" + target.id + "/" + spawnId);
        portal.target_spawn = spawnId;
      }
    }
    var systemId = (options.system_id === undefined || options.system_id === null || options.system_id === "") ? DEFAULT_SYSTEM_ID : requireStr(options.system_id, "system_id");
    return { system_id: systemId, start_scene: startScene, scenes: scenes };
  }

  function SceneSystem(options) {
    var norm = normalizeSceneSystem(options);
    this.system_id = norm.system_id;
    this._startScene = norm.start_scene;
    this._sceneOrder = norm.scenes.map(function (s) { return s.id; });
    this._defs = {};
    this._blockedSets = {};
    for (var i = 0; i < norm.scenes.length; i++) {
      var sc = norm.scenes[i];
      this._defs[sc.id] = sc;
      var set = {};
      for (var j = 0; j < sc.blocked_tiles.length; j++) set[sc.blocked_tiles[j][0] + "," + sc.blocked_tiles[j][1]] = true;
      this._blockedSets[sc.id] = set;
    }
    this._subscribers = [];
    this._events = [];
    this._tick = 0.0;
    this._activeId = null;
    this._entities = {};
    this._entityOrder = [];
    this._entityAreas = {};
    this._firedTriggers = {};
    for (var k = 0; k < this._sceneOrder.length; k++) this._firedTriggers[this._sceneOrder[k]] = {};
    this._emit("scene_created", { system_id: this.system_id, scenes: this._sceneOrder.slice(), start_scene: this._startScene });
    this.loadScene(this._startScene);
  }

  Object.defineProperty(SceneSystem.prototype, "activeSceneId", { get: function () { return this._activeId; } });
  Object.defineProperty(SceneSystem.prototype, "active_scene_id", { get: function () { return this._activeId; } });

  SceneSystem.prototype._def = function (sceneId) {
    var sid = sceneId === undefined || sceneId === null ? this._activeId : sceneId;
    return this._defs[sid];
  };
  SceneSystem.prototype._summary = function (sc) {
    return {
      id: sc.id, name: sc.name, tile_size: sc.tile_size, width: sc.width, height: sc.height,
      width_px: sc.width_px, height_px: sc.height_px,
      blocked_tile_count: sc.blocked_tiles.length, spawn_count: sc.spawn_points.length,
      portal_count: sc.portals.length, area_count: sc.areas.length,
      interactable_count: sc.interactables.length, patrol_route_count: sc.patrol_routes.length
    };
  };
  SceneSystem.prototype.listScenes = function () {
    var self = this;
    return this._sceneOrder.map(function (sid) { return self._summary(self._defs[sid]); });
  };
  SceneSystem.prototype.getSceneDef = function (sceneId) {
    var sid = sceneId === undefined || sceneId === null ? this._activeId : sceneId;
    var sc = this._defs[sid];
    return sc ? deepClone(sc) : null;
  };
  SceneSystem.prototype.getSceneSummary = function (sceneId) {
    var sid = sceneId === undefined || sceneId === null ? this._activeId : sceneId;
    var sc = this._defs[sid];
    return sc ? this._summary(sc) : null;
  };
  SceneSystem.prototype.isWalkable = function (x, y) {
    var sc = this._def();
    return pointWalkable(x, y, sc.width_px, sc.height_px, sc.tile_size, this._blockedSets[sc.id]);
  };
  SceneSystem.prototype.getTileAt = function (x, y) {
    var sc = this._def();
    if (!isNum(x) || !isNum(y) || !inBounds(x, y, sc.width_px, sc.height_px)) return null;
    var tx = Math.floor(x / sc.tile_size), ty = Math.floor(y / sc.tile_size);
    return { tx: tx, ty: ty, blocked: !!this._blockedSets[sc.id][tx + "," + ty] };
  };
  SceneSystem.prototype.getBlockedTiles = function () { return deepClone(this._def().blocked_tiles); };
  SceneSystem.prototype.getSpawnPoint = function (spawnId) {
    var sc = this._def();
    if (spawnId === undefined || spawnId === null) return sc.spawn_points.length ? deepClone(sc.spawn_points[0]) : null;
    for (var i = 0; i < sc.spawn_points.length; i++) if (sc.spawn_points[i].id === spawnId) return deepClone(sc.spawn_points[i]);
    return null;
  };
  SceneSystem.prototype.getPatrolRoute = function (routeId) {
    var routes = this._def().patrol_routes;
    for (var i = 0; i < routes.length; i++) if (routes[i].id === routeId) return deepClone(routes[i]);
    return null;
  };
  SceneSystem.prototype.listPatrolRoutes = function () { return deepClone(this._def().patrol_routes); };

  SceneSystem.prototype._entityView = function (eid) {
    var e = this._entities[eid], sc = this._def();
    return {
      id: e.id, name: e.name, x: e.x, y: e.y,
      tx: Math.floor(e.x / sc.tile_size), ty: Math.floor(e.y / sc.tile_size),
      tags: e.tags.slice(), areas: (this._entityAreas[eid] || []).slice()
    };
  };
  SceneSystem.prototype.getEntity = function (entityId) {
    var eid = String(entityId);
    return this._entities[eid] ? this._entityView(eid) : null;
  };
  SceneSystem.prototype.listEntities = function () {
    var self = this, out = [];
    for (var i = 0; i < this._entityOrder.length; i++) {
      var eid = this._entityOrder[i];
      if (this._entities[eid]) out.push(this._entityView(eid));
    }
    return out;
  };
  SceneSystem.prototype._locationError = function (x, y) {
    var sc = this._def();
    if (!inBounds(x, y, sc.width_px, sc.height_px)) return "out_of_bounds";
    var tx = Math.floor(x / sc.tile_size), ty = Math.floor(y / sc.tile_size);
    if (this._blockedSets[sc.id][tx + "," + ty]) return "blocked";
    return null;
  };
  SceneSystem.prototype.registerEntity = function (entityId, options) {
    if (typeof entityId !== "string" || !entityId.trim()) throw new Error("entity_id 必须是非空字符串");
    var eid = entityId.trim();
    if (this._entities[eid]) return { ok: false, reason: "entity_exists" };
    var opts = options === undefined || options === null ? {} : options;
    if (typeof opts !== "object" || Array.isArray(opts)) throw new TypeError("options 必须是对象");
    var sc = this._def();
    var hasX = opts.x !== undefined && opts.x !== null;
    var hasY = opts.y !== undefined && opts.y !== null;
    if (hasX !== hasY) return { ok: false, reason: "invalid_position" };
    var x, y;
    if (hasX) {
      x = requireNum(opts.x, "x"); y = requireNum(opts.y, "y");
    } else {
      if (!sc.spawn_points.length) return { ok: false, reason: "no_spawn_point" };
      x = sc.spawn_points[0].x; y = sc.spawn_points[0].y;
    }
    var err = this._locationError(x, y);
    if (err) return { ok: false, reason: err };
    var name = (opts.name === undefined || opts.name === null || opts.name === "") ? eid : requireStr(opts.name, "name");
    var tagsRaw = opts.tags;
    var tags = [];
    if (tagsRaw !== undefined && tagsRaw !== null) {
      if (!Array.isArray(tagsRaw) || tagsRaw.some(function (t) { return typeof t !== "string"; })) throw new TypeError("tags 必须是字符串数组");
      tags = tagsRaw.slice();
    }
    this._entities[eid] = { id: eid, name: name, x: x, y: y, tags: tags };
    this._entityOrder.push(eid);
    this._entityAreas[eid] = [];
    this._emit("entity_added", { scene_id: sc.id, entity_id: eid, name: name, x: x, y: y });
    this._syncAreas(eid);
    return { ok: true, entity: this._entityView(eid) };
  };
  SceneSystem.prototype.removeEntity = function (entityId) {
    var eid = String(entityId);
    if (!this._entities[eid]) return { ok: false, reason: "unknown_entity" };
    var sc = this._def(), oldAreas = (this._entityAreas[eid] || []).slice();
    var areaMap = {};
    for (var i = 0; i < sc.areas.length; i++) areaMap[sc.areas[i].id] = sc.areas[i];
    for (var j = 0; j < oldAreas.length; j++) {
      var aid = oldAreas[j];
      if (areaMap[aid]) this._emit("area_exited", { scene_id: sc.id, entity_id: eid, area_id: aid, kind: areaMap[aid].kind, zone_type: areaMap[aid].zone_type, territory_id: areaMap[aid].territory_id });
    }
    this._emit("entity_removed", { scene_id: sc.id, entity_id: eid });
    delete this._entities[eid];
    delete this._entityAreas[eid];
    this._entityOrder = this._entityOrder.filter(function (x) { return x !== eid; });
    return { ok: true, entity_id: eid, exited_areas: oldAreas };
  };
  SceneSystem.prototype.moveEntity = function (entityId, x, y) {
    var eid = String(entityId);
    var fx = requireNum(x, "x"), fy = requireNum(y, "y");
    if (!this._entities[eid]) return { ok: false, reason: "unknown_entity" };
    var sc = this._def(), e = this._entities[eid];
    var err = this._locationError(fx, fy);
    if (err) {
      this._emit("movement_blocked", { scene_id: sc.id, entity_id: eid, from: { x: e.x, y: e.y }, to: { x: fx, y: fy }, reason: err });
      return { ok: false, reason: err };
    }
    var moved = (e.x !== fx || e.y !== fy), oldX = e.x, oldY = e.y;
    e.x = fx; e.y = fy;
    if (moved) this._emit("entity_moved", { scene_id: sc.id, entity_id: eid, from: { x: oldX, y: oldY }, to: { x: fx, y: fy } });
    var synced = this._syncAreas(eid);
    return { ok: true, entity: this._entityView(eid), entered_areas: synced[0], exited_areas: synced[1] };
  };
  SceneSystem.prototype._syncAreas = function (eid) {
    var sc = this._def(), e = this._entities[eid];
    var areaMap = {};
    for (var i = 0; i < sc.areas.length; i++) areaMap[sc.areas[i].id] = sc.areas[i];
    var newIds = [], oldIds = (this._entityAreas[eid] || []).slice(), entered = [], exited = [];
    for (var j = 0; j < sc.areas.length; j++) if (pointInRect(e.x, e.y, sc.areas[j])) newIds.push(sc.areas[j].id);
    for (var k = 0; k < oldIds.length; k++) {
      var aid0 = oldIds[k];
      if (newIds.indexOf(aid0) < 0) {
        if (areaMap[aid0]) this._emit("area_exited", { scene_id: sc.id, entity_id: eid, area_id: aid0, kind: areaMap[aid0].kind, zone_type: areaMap[aid0].zone_type, territory_id: areaMap[aid0].territory_id });
        exited.push(aid0);
      }
    }
    for (var m = 0; m < newIds.length; m++) {
      var aid = newIds[m];
      if (oldIds.indexOf(aid) < 0) {
        var area = areaMap[aid];
        this._emit("area_entered", { scene_id: sc.id, entity_id: eid, area_id: aid, kind: area.kind, zone_type: area.zone_type, territory_id: area.territory_id });
        entered.push(aid);
        if (area.kind === "trigger") {
          var fired = this._firedTriggers[sc.id];
          var wasFired = !!fired[aid];
          if (!wasFired) fired[aid] = true;
          if (!area.once || !wasFired) {
            this._emit("trigger_fired", { scene_id: sc.id, entity_id: eid, area_id: aid, once: area.once });
          }
        }
      }
    }
    this._entityAreas[eid] = newIds;
    return [entered, exited];
  };
  SceneSystem.prototype.getEntityAreas = function (entityId) {
    var eid = String(entityId);
    if (!this._entities[eid]) return null;
    return (this._entityAreas[eid] || []).slice();
  };
  SceneSystem.prototype.getEntityZones = function (entityId) {
    var eid = String(entityId);
    if (!this._entities[eid]) return null;
    var ids = this._entityAreas[eid] || [], out = [], sc = this._def();
    for (var i = 0; i < sc.areas.length; i++) if (ids.indexOf(sc.areas[i].id) >= 0) out.push(deepClone(sc.areas[i]));
    return out;
  };
  SceneSystem.prototype.getAreasAt = function (x, y) {
    var fx = requireNum(x, "x"), fy = requireNum(y, "y");
    return this._def().areas.filter(function (a) { return pointInRect(fx, fy, a); }).map(deepClone);
  };
  SceneSystem.prototype.getEntitiesInRect = function (rect) {
    if (!rect || typeof rect !== "object" || Array.isArray(rect)) throw new TypeError("rect 必须是对象");
    var rx = requireNum(rect.x, "rect.x"), ry = requireNum(rect.y, "rect.y");
    var rw = requireNum(rect.width, "rect.width"), rh = requireNum(rect.height, "rect.height");
    if (rw <= 0 || rh <= 0) throw new Error("rect.width / height 必须大于 0");
    var out = [];
    for (var i = 0; i < this._entityOrder.length; i++) {
      var eid = this._entityOrder[i], e = this._entities[eid];
      if (e && e.x >= rx && e.x < rx + rw && e.y >= ry && e.y < ry + rh) out.push(this._entityView(eid));
    }
    return out;
  };
  SceneSystem.prototype.getEntitiesInArea = function (areaId) {
    var aid = String(areaId), sc = this._def(), area = null;
    for (var i = 0; i < sc.areas.length; i++) if (sc.areas[i].id === aid) area = sc.areas[i];
    if (!area) return null;
    var out = [];
    for (var j = 0; j < this._entityOrder.length; j++) {
      var eid = this._entityOrder[j], e = this._entities[eid];
      if (e && pointInRect(e.x, e.y, area)) out.push(this._entityView(eid));
    }
    return out;
  };

  SceneSystem.prototype.getPortalsInRange = function (entityId) {
    var eid = String(entityId);
    if (!this._entities[eid]) return [];
    var e = this._entities[eid], out = [];
    var portals = this._def().portals;
    for (var i = 0; i < portals.length; i++) {
      var p = portals[i], d = dist(e.x, e.y, p.x, p.y);
      if (d <= p.radius + 1e-9) { var item = deepClone(p); item.distance = round6(d); out.push(item); }
    }
    out.sort(function (a, b) { return a.distance - b.distance; });
    return out;
  };
  SceneSystem.prototype.findNearbyPortal = function (entityId) {
    var list = this.getPortalsInRange(entityId);
    return list.length ? list[0] : null;
  };
  SceneSystem.prototype.loadScene = function (sceneId, options) {
    if (typeof sceneId !== "string" || !sceneId.trim()) throw new Error("scene_id 必须是非空字符串");
    var sid = sceneId.trim(), target = this._defs[sid];
    if (!target) return { ok: false, reason: "unknown_scene" };
    var opts = options === undefined || options === null ? {} : options;
    if (typeof opts !== "object" || Array.isArray(opts)) throw new TypeError("options 必须是对象");
    var spawnId = opts.spawn_id;
    if (spawnId !== undefined && spawnId !== null && spawnId !== "") {
      spawnId = requireStr(spawnId, "spawn_id");
      if (!target.spawn_points.some(function (sp) { return sp.id === spawnId; })) return { ok: false, reason: "unknown_spawn" };
    } else spawnId = null;
    var previous = this._activeId;
    this._activeId = sid;
    this._entities = {}; this._entityOrder = []; this._entityAreas = {};
    this._emit("scene_loaded", { scene_id: sid, previous_scene_id: previous, spawn_id: spawnId });
    return { ok: true, scene_id: sid, previous_scene_id: previous, spawn_id: spawnId };
  };
  SceneSystem.prototype.usePortal = function (portalId, entityId) {
    var pid = String(portalId), sc = this._def(), portal = null;
    for (var i = 0; i < sc.portals.length; i++) if (sc.portals[i].id === pid) portal = sc.portals[i];
    if (!portal) return { ok: false, reason: "unknown_portal" };
    var target = this._defs[portal.target_scene];
    if (!target) return { ok: false, reason: "unknown_target_scene" };
    var spawn = null;
    for (var j = 0; j < target.spawn_points.length; j++) if (target.spawn_points[j].id === portal.target_spawn) spawn = target.spawn_points[j];
    if (!spawn) return { ok: false, reason: "unknown_target_spawn" };
    var eid = null, snapshot = null;
    if (entityId !== undefined && entityId !== null) {
      eid = String(entityId);
      if (!this._entities[eid]) return { ok: false, reason: "unknown_entity" };
      var e = this._entities[eid], d = dist(e.x, e.y, portal.x, portal.y);
      if (d > portal.radius + 1e-9) return { ok: false, reason: "out_of_range" };
      snapshot = { name: e.name, tags: e.tags.slice() };
    }
    this._emit("portal_used", { from_scene: sc.id, portal_id: pid, entity_id: eid, to_scene: target.id, spawn_id: spawn.id });
    var loaded = this.loadScene(target.id, { spawn_id: spawn.id });
    if (!loaded.ok) return loaded;
    var result = { ok: true, portal_id: pid, from_scene: sc.id, to_scene: target.id, spawn_id: spawn.id, x: spawn.x, y: spawn.y, entity: null };
    if (eid !== null) {
      var reg = this.registerEntity(eid, { x: spawn.x, y: spawn.y, name: snapshot.name, tags: snapshot.tags });
      if (!reg.ok) return { ok: false, reason: reg.reason || "entity_add_failed" };
      result.entity = reg.entity;
    }
    return result;
  };

  SceneSystem.prototype.getInteractablesInRange = function (entityId) {
    var eid = String(entityId);
    if (!this._entities[eid]) return [];
    var e = this._entities[eid], out = [], items = this._def().interactables;
    for (var i = 0; i < items.length; i++) {
      var it = items[i], d = dist(e.x, e.y, it.x, it.y);
      if (d <= it.radius + 1e-9) { var item = deepClone(it); item.distance = round6(d); out.push(item); }
    }
    out.sort(function (a, b) { return a.distance - b.distance; });
    return out;
  };
  SceneSystem.prototype.findNearbyInteractable = function (entityId) {
    var list = this.getInteractablesInRange(entityId);
    return list.length ? list[0] : null;
  };
  SceneSystem.prototype.requestInteract = function (entityId, interactableId) {
    var eid = String(entityId), iid = String(interactableId);
    if (!this._entities[eid]) return { ok: false, reason: "unknown_entity" };
    var sc = this._def(), it = null;
    for (var i = 0; i < sc.interactables.length; i++) if (sc.interactables[i].id === iid) it = sc.interactables[i];
    if (!it) return { ok: false, reason: "unknown_interactable" };
    var e = this._entities[eid], d = dist(e.x, e.y, it.x, it.y);
    if (d > it.radius + 1e-9) return { ok: false, reason: "out_of_range" };
    this._emit("interact_requested", { scene_id: sc.id, entity_id: eid, interactable_id: iid, kind: it.kind });
    return { ok: true, interactable: deepClone(it), distance: round6(d) };
  };

  SceneSystem.prototype.findPath = function (fx, fy, tx, ty) {
    requireNum(fx, "from_x"); requireNum(fy, "from_y"); requireNum(tx, "to_x"); requireNum(ty, "to_y");
    return { supported: false, status: "reserved", feature: "pathfinding", reason: "not_implemented" };
  };
  SceneSystem.prototype.checkLineOfSight = function (fx, fy, tx, ty) {
    requireNum(fx, "from_x"); requireNum(fy, "from_y"); requireNum(tx, "to_x"); requireNum(ty, "to_y");
    return { supported: false, status: "reserved", feature: "line_of_sight", reason: "not_implemented" };
  };
  SceneSystem.prototype.tick = function (delta) {
    var dt = requireNum(delta, "delta");
    if (dt < 0) throw new Error("delta 不能为负数");
    this._tick = round6(this._tick + dt);
    return this.getViewState();
  };
  SceneSystem.prototype.reset = function () {
    this._tick = 0.0;
    this._entities = {}; this._entityOrder = []; this._entityAreas = {};
    this._firedTriggers = {};
    for (var i = 0; i < this._sceneOrder.length; i++) this._firedTriggers[this._sceneOrder[i]] = {};
    this._activeId = null;
    this._emit("scene_reset", { system_id: this.system_id });
    this.loadScene(this._startScene);
    return this.getViewState();
  };

  SceneSystem.prototype.subscribe = function (callback) {
    if (typeof callback !== "function") throw new TypeError("callback 必须可调用");
    var self = this;
    this._subscribers.push(callback);
    return function () {
      var idx = self._subscribers.indexOf(callback);
      if (idx >= 0) self._subscribers.splice(idx, 1);
    };
  };
  SceneSystem.prototype._emit = function (eventType, payload) {
    var ev = { type: eventType, payload: deepClone(payload) };
    this._events.push(ev);
    var subs = this._subscribers.slice();
    for (var i = 0; i < subs.length; i++) {
      try { subs[i](deepClone(ev)); } catch (e) { /* 回调异常隔离 */ }
    }
  };
  SceneSystem.prototype.drainEvents = function () {
    var out = deepClone(this._events);
    this._events = [];
    return out;
  };
  SceneSystem.prototype.getViewState = function () {
    var self = this, sc = this._def(), fired = this._firedTriggers[sc.id];
    var areasView = sc.areas.map(function (a) {
      var item = deepClone(a);
      item.fired = !!(a.kind === "trigger" && fired[a.id]);
      return item;
    });
    return {
      system_id: this.system_id, version: VERSION,
      scene_id: sc.id, scene_name: sc.name, scene_summary: this._summary(sc),
      tile_size: sc.tile_size, width: sc.width, height: sc.height,
      width_px: sc.width_px, height_px: sc.height_px, tick: this._tick,
      blocked_tiles: deepClone(sc.blocked_tiles), spawn_points: deepClone(sc.spawn_points),
      portals: deepClone(sc.portals), areas: areasView,
      interactables: deepClone(sc.interactables), patrol_routes: deepClone(sc.patrol_routes),
      entities: this._entityOrder.filter(function (eid) { return !!self._entities[eid]; }).map(function (eid) { return self._entityView(eid); }),
      reserved: deepClone(RESERVED_FEATURES)
    };
  };

  // snake_case aliases（与 Python 标准入口同名口径）
  var aliases = {
    list_scenes: "listScenes", get_scene_def: "getSceneDef", get_scene_summary: "getSceneSummary",
    is_walkable: "isWalkable", get_tile_at: "getTileAt", get_blocked_tiles: "getBlockedTiles",
    get_spawn_point: "getSpawnPoint", get_patrol_route: "getPatrolRoute", list_patrol_routes: "listPatrolRoutes",
    get_entity: "getEntity", list_entities: "listEntities", register_entity: "registerEntity",
    remove_entity: "removeEntity", move_entity: "moveEntity", get_entity_areas: "getEntityAreas",
    get_entity_zones: "getEntityZones", get_areas_at: "getAreasAt", get_entities_in_rect: "getEntitiesInRect", get_entities_in_area: "getEntitiesInArea",
    get_portals_in_range: "getPortalsInRange", find_nearby_portal: "findNearbyPortal",
    load_scene: "loadScene", use_portal: "usePortal", get_interactables_in_range: "getInteractablesInRange",
    find_nearby_interactable: "findNearbyInteractable", request_interact: "requestInteract",
    find_path: "findPath", check_line_of_sight: "checkLineOfSight", drain_events: "drainEvents",
    get_view_state: "getViewState"
  };
  Object.keys(aliases).forEach(function (snake) {
    SceneSystem.prototype[snake] = SceneSystem.prototype[aliases[snake]];
  });

  function createSceneSystem(options) { return new SceneSystem(options); }

  function demoRun() {
    var system = createSceneSystem();
    system.drainEvents();
    system.registerEntity("hero", { name: "主角" });
    var moved = system.moveEntity("hero", 400, 112);
    var interact = system.requestInteract("hero", "clue_1");
    var toPortal = system.moveEntity("hero", 472, 112);
    var portal = system.usePortal("to_branch", "hero");
    return {
      ok: !!portal.ok, scene_id: system.activeSceneId, moved: moved, to_portal: toPortal,
      interact: interact, portal: portal, view: system.getViewState(),
      events: system.drainEvents().map(function (e) { return e.type; })
    };
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, DEFAULT_TILE_SIZE: DEFAULT_TILE_SIZE,
    DEFAULT_START_SCENE: DEFAULT_START_SCENE, DEFAULT_SYSTEM_ID: DEFAULT_SYSTEM_ID,
    DEFAULT_SCENES: DEFAULT_SCENES, RULES: RULES, EVENT_TYPES: EVENT_TYPES,
    RESERVED_FEATURES: RESERVED_FEATURES, AREA_KINDS: AREA_KINDS, AREA_ZONE_TYPES: AREA_ZONE_TYPES, SceneSystem: SceneSystem,
    createSceneSystem: createSceneSystem, normalizeScene: normalizeScene,
    normalizeSceneSystem: normalizeSceneSystem, demoRun: demoRun
  };
});