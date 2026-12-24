/* GM009 场景表现（2D 场景渲染通用模板）· Web/Node 通用表现核心（经典脚本，file:// 与 Node 均可加载）。
 * 契约：IF-036 scene.render2d；只读消费 scene.view（GM008 get_view_state）与 GM008 事件。
 * 暴露 window.GM009Core（浏览器）/ module.exports（Node）。
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.GM009Core = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SCHEMA = "gameplug.module/2.0";
  var MODULE_ID = "generic:scene-render-2d";
  var MODULE_CODE = "GM009";
  var MODULE_NAME = "场景表现（2D 场景渲染通用模板）";
  var VERSION = "0.2.0";
  var PROVIDES = ["scene.render2d"];
  var REQUIRES = ["scene.view"];
  var RENDER_SCHEMA = "gameplug.scene_render2d/1.0";
  var DEFAULT_TILE_SIZE = 32;
  var DEFAULT_INTERPOLATION_SECONDS = 0.18;
  var DEFAULT_CUE_TTL_SECONDS = 0.6;
  var LAYER_ORDER = ["floor", "grid", "areas", "patrol_routes", "markers", "obstacles", "entities", "cues"];
  var EVENT_TYPES = [
    "scene_created", "scene_loaded", "scene_reset",
    "entity_added", "entity_removed", "entity_moved", "movement_blocked",
    "area_entered", "area_exited", "trigger_fired",
    "portal_used", "interact_requested"
  ];
  var OPTION_KEYS = ["interpolation_seconds", "cue_ttl_seconds", "show_grid", "show_routes", "show_labels"];
  var DEPTH_PRESET = "side_scroll";
  var DEPTH_ROLES = ["far", "mid", "near", "foreground"];
  var DEFAULT_ENTITY_WIDTH = 24;
  var DEFAULT_ENTITY_HEIGHT = 32;
  var DEPTH_LAYER_SPAN = 1000;
  var HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  var DEFAULT_DEPTH_LAYERS = [
    { id: "far", name: "远景", role: "far", depth: 0.1, parallax_x: 0.25, parallax_y: 0.15, scale: 0.7,
      tint: "#7fa8d9", tint_alpha: 0.35, contrast: 0.55, detail_level: 0.35, opacity: 0.85, occludes: false },
    { id: "mid", name: "中景", role: "mid", depth: 0.4, parallax_x: 0.6, parallax_y: 0.45, scale: 0.88,
      tint: "#8fb3d9", tint_alpha: 0.18, contrast: 0.78, detail_level: 0.7, opacity: 0.95, occludes: false },
    { id: "near", name: "近景", role: "near", depth: 0.75, parallax_x: 1.0, parallax_y: 1.0, scale: 1.0,
      tint: "#ffffff", tint_alpha: 0, contrast: 1.0, detail_level: 1.0, opacity: 1.0, occludes: false },
    { id: "foreground", name: "前景", role: "foreground", depth: 1.0, parallax_x: 1.45, parallax_y: 1.15, scale: 1.15,
      tint: "#ffffff", tint_alpha: 0, contrast: 1.0, detail_level: 1.0, opacity: 1.0, occludes: true }
  ];
  var RULES = [
    "GM009 只做 2D 场景表现层：只读消费 scene.view（GM008 get_view_state 快照）与 GM008 事件，不保存规则、不回写运行时。",
    "坐标与像素口径完全继承 scene.view：tile_size / width / height / width_px / height_px；表现层不重新解释碰撞、区域、传送门或交互。",
    "固定图层顺序：floor → grid → areas → patrol_routes → markers（出生点 / 传送门 / 交互点）→ obstacles → entities → cues；渲染层按此顺序绘制。",
    "normalizeViewState 深拷贝入参并补齐缺省数组 / 字段；非对象视图报错；不修改调用方传入的 SceneViewState。",
    "实体 token 平滑插值：同场景视图更新时，已存在实体从当前显示坐标向新目标坐标线性插值（默认 0.18s）；场景切换 / 新实体立即就位。",
    "事件反馈 cue：movement_blocked（阻挡点）、zone 的 area_entered（区域高亮）、trigger_fired（触发区高亮）、portal_used（优先标在新场景目标出生点）、interact_requested（交互点脉冲）；实体移动由插值表现，不再额外造 cue。",
    "tick(delta) 推进插值与 cue 衰减；delta 必须为非负有限数字，否则报错；cue progress = 1 - remaining / duration。",
    "表现出入口 getRenderState() 输出纯数据 SceneRenderState；所有返回快照相互独立。",
    "不做游戏逻辑：表现层不调用 move / usePortal / requestInteract，不改变 GM008 状态。",
    "后置预留：正式摄像机 / 光照 / 迷雾 / 粒子系统 / 动画状态机 / HUD / 资源加载 / 音效 / 伤害飘字 / 寻路 / 视线 / 3D 留给后续模块。",
    "横版 2D 纵深（P1，默认关闭以兼容旧行为）：configureDepth 配置预设 side_scroll 四层（far → mid → near → foreground，数组顺序即从远到近）；每层含 depth / parallax_x / parallax_y / scale / detail_level / tint / tint_alpha / contrast / opacity；不绑定正式摄像机模块，不含视口裁剪 / 跟随 / 缩放动画。",
    "多层视差：每层屏幕偏移 offset = -camera * parallax；远层系数小（移动慢）、近层系数大（移动快），默认预设 far 0.25 / mid 0.6 / near 1.0 / foreground 1.45。",
    "大气透视与大小细节：越远层 tint_alpha 越高、contrast 越低、scale 越小、detail_level 越低（detail_reduced=true）；缺省参数按 depth 自动推导。",
    "前后遮挡：draw_z = layer.draw_z_base + y（实体用 display_y，遮挡物用 base_y）；遮挡物 draw_z 更高且屏幕矩形与实体包围盒重叠时记入 entity.occluded_by 与 occlusion.occluded_pairs；occludes=true 的层列入 foreground_layer_ids。"
  ];

  var DEFAULT_DEMO_VIEW = {
    system_id: "gm008-demo",
    version: "0.1.0",
    scene_id: "dungeon_corridor",
    scene_name: "地牢走廊",
    tile_size: 32,
    width: 16,
    height: 10,
    width_px: 512,
    height_px: 320,
    tick: 0,
    blocked_tiles: [[7, 6]],
    spawn_points: [
      { id: "start", name: "起点", x: 64, y: 160, tx: 2, ty: 5 },
      { id: "hall_spawn", name: "连廊入口", x: 352, y: 112, tx: 11, ty: 3 }
    ],
    portals: [
      { id: "to_branch", name: "分支房间入口", x: 472, y: 112, radius: 24, target_scene: "branch_room", target_spawn: "entry" }
    ],
    areas: [
      { id: "corridor_zone", name: "左侧走廊", kind: "zone", x: 16, y: 64, width: 160, height: 192, once: false, fired: false },
      { id: "hub_zone", name: "中央枢纽", kind: "zone", x: 176, y: 96, width: 144, height: 144, once: false, fired: false },
      { id: "hall_zone", name: "双列连廊", kind: "zone", x: 320, y: 48, width: 176, height: 128, once: false, fired: false },
      { id: "hall_trigger", name: "连廊触发区", kind: "trigger", x: 340, y: 56, width: 140, height: 100, once: true, fired: false }
    ],
    interactables: [
      { id: "clue_1", name: "线索", kind: "clue", x: 400, y: 112, radius: 24 }
    ],
    patrol_routes: [
      { id: "skeleton_patrol", name: "骷髅巡逻", loop: true, points: [[320, 112], [448, 112]] }
    ],
    entities: [
      { id: "hero", name: "主角", x: 64, y: 160, tx: 2, ty: 5, tags: ["player"], areas: ["corridor_zone"] }
    ],
    reserved: { pathfinding: "reserved", line_of_sight: "reserved", third_dimension: "not_in_scope" }
  };

  function isObject(v) { return v !== null && typeof v === "object" && !Array.isArray(v); }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function num(value, name, defaultValue) {
    if (value === undefined || value === null) {
      if (arguments.length >= 3) return Number(defaultValue);
      throw new Error(name + " 必须是数字");
    }
    if (typeof value !== "number" || !isFinite(value)) throw new TypeError(name + " 必须是有限数字");
    return value;
  }
  function intVal(value, name, defaultValue) {
    if (value === undefined || value === null) {
      if (arguments.length >= 3) return Number(defaultValue);
      throw new Error(name + " 必须是整数");
    }
    if (typeof value !== "number" || !isFinite(value) || Math.floor(value) !== value) throw new TypeError(name + " 必须是整数");
    return value;
  }
  function pair(value, name) {
    if (!Array.isArray(value) || value.length !== 2) throw new Error(name + " 必须是 [x, y]");
    return [num(value[0], name + "[0]"), num(value[1], name + "[1]")];
  }
  function str(v, fallback) { return (typeof v === "string" && v) ? v : fallback; }
  function arr(v) { return Array.isArray(v) ? v : []; }

  function normalizeViewState(raw) {
    if (!isObject(raw)) throw new TypeError("view_state 必须是对象");
    var ts = num(raw.tile_size === undefined ? DEFAULT_TILE_SIZE : raw.tile_size, "tile_size");
    if (ts <= 0) throw new Error("tile_size 必须大于 0");
    var width = intVal(raw.width === undefined ? 1 : raw.width, "width");
    var height = intVal(raw.height === undefined ? 1 : raw.height, "height");
    if (width <= 0 || height <= 0) throw new Error("width / height 必须大于 0");
    var widthPx = num(raw.width_px === undefined ? width * ts : raw.width_px, "width_px");
    var heightPx = num(raw.height_px === undefined ? height * ts : raw.height_px, "height_px");
    if (widthPx <= 0 || heightPx <= 0) throw new Error("width_px / height_px 必须大于 0");
    var tick = num(raw.tick === undefined ? 0 : raw.tick, "tick");
    if (tick < 0) throw new Error("tick 不能为负数");

    var sceneId = raw.scene_id;
    if (typeof sceneId !== "string" || !sceneId) {
      sceneId = (isObject(raw.scene) && raw.scene.id) ? String(raw.scene.id) : "";
    }
    if (!sceneId) throw new Error("scene_id 不能为空");
    var sceneName = str(raw.scene_name, sceneId);

    var blockedTiles = [];
    arr(raw.blocked_tiles).forEach(function (bt, idx) {
      if (!Array.isArray(bt) || bt.length !== 2) throw new Error("blocked_tiles[" + idx + "] 必须是 [tx, ty]");
      blockedTiles.push([intVal(bt[0], "blocked_tiles[" + idx + "][0]"), intVal(bt[1], "blocked_tiles[" + idx + "][1]")]);
    });

    var spawnPoints = arr(raw.spawn_points).map(function (sp, idx) {
      if (!isObject(sp)) throw new TypeError("spawn_points[" + idx + "] 必须是对象");
      var x = num(sp.x === undefined ? 0 : sp.x, "spawn_points[" + idx + "].x");
      var y = num(sp.y === undefined ? 0 : sp.y, "spawn_points[" + idx + "].y");
      return {
        id: str(sp.id, "spawn_" + idx), name: str(sp.name, str(sp.id, "出生点")),
        x: x, y: y,
        tx: intVal(sp.tx === undefined ? Math.floor(x / ts) : sp.tx, "spawn_points[" + idx + "].tx"),
        ty: intVal(sp.ty === undefined ? Math.floor(y / ts) : sp.ty, "spawn_points[" + idx + "].ty")
      };
    });

    var portals = arr(raw.portals).map(function (p, idx) {
      if (!isObject(p)) throw new TypeError("portals[" + idx + "] 必须是对象");
      var radius = num(p.radius === undefined ? 24 : p.radius, "portals[" + idx + "].radius");
      if (radius < 0) throw new Error("portals[" + idx + "].radius 不能为负数");
      return {
        id: str(p.id, "portal_" + idx), name: str(p.name, str(p.id, "传送门")),
        x: num(p.x === undefined ? 0 : p.x, "portals[" + idx + "].x"),
        y: num(p.y === undefined ? 0 : p.y, "portals[" + idx + "].y"),
        radius: radius, target_scene: str(p.target_scene, ""), target_spawn: str(p.target_spawn, "")
      };
    });

    var areas = arr(raw.areas).map(function (a, idx) {
      if (!isObject(a)) throw new TypeError("areas[" + idx + "] 必须是对象");
      var kind = (a.kind === "zone" || a.kind === "trigger") ? a.kind : "zone";
      var w = num(a.width === undefined ? 0 : a.width, "areas[" + idx + "].width");
      var h = num(a.height === undefined ? 0 : a.height, "areas[" + idx + "].height");
      if (w < 0 || h < 0) throw new Error("areas[" + idx + "] 宽高不能为负数");
      return {
        id: str(a.id, "area_" + idx), name: str(a.name, str(a.id, "区域")), kind: kind,
        x: num(a.x === undefined ? 0 : a.x, "areas[" + idx + "].x"),
        y: num(a.y === undefined ? 0 : a.y, "areas[" + idx + "].y"),
        width: w, height: h, once: Boolean(a.once), fired: Boolean(a.fired)
      };
    });

    var interactables = arr(raw.interactables).map(function (it, idx) {
      if (!isObject(it)) throw new TypeError("interactables[" + idx + "] 必须是对象");
      var radius = num(it.radius === undefined ? 24 : it.radius, "interactables[" + idx + "].radius");
      if (radius < 0) throw new Error("interactables[" + idx + "].radius 不能为负数");
      return {
        id: str(it.id, "interactable_" + idx), name: str(it.name, str(it.id, "交互点")),
        kind: str(it.kind, ""),
        x: num(it.x === undefined ? 0 : it.x, "interactables[" + idx + "].x"),
        y: num(it.y === undefined ? 0 : it.y, "interactables[" + idx + "].y"),
        radius: radius
      };
    });

    var patrolRoutes = arr(raw.patrol_routes).map(function (r, idx) {
      if (!isObject(r)) throw new TypeError("patrol_routes[" + idx + "] 必须是对象");
      var pts = arr(r.points).map(function (pt, pidx) { return pair(pt, "patrol_routes[" + idx + "].points[" + pidx + "]"); });
      return { id: str(r.id, "route_" + idx), name: str(r.name, str(r.id, "巡逻路线")), loop: Boolean(r.loop), points: pts };
    });

    var entities = arr(raw.entities).map(function (e, idx) {
      if (!isObject(e)) throw new TypeError("entities[" + idx + "] 必须是对象");
      var x = num(e.x === undefined ? 0 : e.x, "entities[" + idx + "].x");
      var y = num(e.y === undefined ? 0 : e.y, "entities[" + idx + "].y");
      return {
        id: str(e.id, "entity_" + idx), name: str(e.name, str(e.id, "实体")),
        x: x, y: y,
        tx: intVal(e.tx === undefined ? Math.floor(x / ts) : e.tx, "entities[" + idx + "].tx"),
        ty: intVal(e.ty === undefined ? Math.floor(y / ts) : e.ty, "entities[" + idx + "].ty"),
        tags: arr(e.tags).map(String), areas: arr(e.areas).map(String)
      };
    });

    var reservedIn = isObject(raw.reserved) ? raw.reserved : {};
    var reserved = {
      pathfinding: str(reservedIn.pathfinding, "reserved"),
      line_of_sight: str(reservedIn.line_of_sight, "reserved"),
      third_dimension: str(reservedIn.third_dimension, "not_in_scope")
    };

    return {
      system_id: str(raw.system_id, ""), view_version: str(raw.version, ""),
      scene_id: sceneId, scene_name: sceneName,
      tile_size: ts, width: width, height: height, width_px: widthPx, height_px: heightPx, tick: tick,
      blocked_tiles: blockedTiles, spawn_points: spawnPoints, portals: portals, areas: areas,
      interactables: interactables, patrol_routes: patrolRoutes, entities: entities, reserved: reserved
    };
  }

  function normalizeOptions(options) {
    var out = {
      interpolation_seconds: DEFAULT_INTERPOLATION_SECONDS,
      cue_ttl_seconds: DEFAULT_CUE_TTL_SECONDS,
      show_grid: true, show_routes: true, show_labels: true
    };
    if (options === undefined || options === null) return out;
    if (!isObject(options)) throw new TypeError("options 必须是对象或 null");
    if (options.interpolation_seconds !== undefined && options.interpolation_seconds !== null) {
      var v1 = num(options.interpolation_seconds, "interpolation_seconds");
      if (v1 < 0) throw new Error("interpolation_seconds 不能为负数");
      out.interpolation_seconds = v1;
    }
    if (options.cue_ttl_seconds !== undefined && options.cue_ttl_seconds !== null) {
      var v2 = num(options.cue_ttl_seconds, "cue_ttl_seconds");
      if (v2 < 0) throw new Error("cue_ttl_seconds 不能为负数");
      out.cue_ttl_seconds = v2;
    }
    ["show_grid", "show_routes", "show_labels"].forEach(function (k) {
      if (options[k] !== undefined && options[k] !== null) out[k] = Boolean(options[k]);
    });
    return out;
  }

  function disabledDepthConfig(preset) {
    return {
      enabled: false, preset: str(preset, DEPTH_PRESET),
      camera: { x: 0, y: 0 }, entity_layer_id: null,
      entity_width: DEFAULT_ENTITY_WIDTH, entity_height: DEFAULT_ENTITY_HEIGHT,
      layers: [], occluders: []
    };
  }

  function depthRoleFor(depth) {
    if (depth <= 0.25) return "far";
    if (depth <= 0.55) return "mid";
    if (depth <= 0.85) return "near";
    return "foreground";
  }

  function normalizeDepthConfig(config) {
    if (!isObject(config)) throw new TypeError("depth_config 必须是对象");
    var enabled = config.enabled === undefined ? true : Boolean(config.enabled);
    var preset = str(config.preset, DEPTH_PRESET);
    if (!enabled) return disabledDepthConfig(preset);
    var rawLayers = (config.layers === undefined || config.layers === null) ? clone(DEFAULT_DEPTH_LAYERS) : config.layers;
    if (!Array.isArray(rawLayers) || rawLayers.length === 0) throw new Error("depth.layers 必须是非空数组");
    var seenLayerIds = {};
    var layers = rawLayers.map(function (raw, idx) {
      var label = "depth.layers[" + idx + "]";
      if (!isObject(raw)) throw new TypeError(label + " 必须是对象");
      if (typeof raw.id !== "string" || !raw.id) throw new Error(label + ".id 不能为空");
      if (seenLayerIds[raw.id]) throw new Error("depth.layers id 重复: " + raw.id);
      seenLayerIds[raw.id] = true;
      var depth = num(raw.depth === undefined ? (rawLayers.length > 1 ? idx / (rawLayers.length - 1) : 0) : raw.depth, label + ".depth");
      if (depth < 0 || depth > 1) throw new Error(label + ".depth 必须在 0..1 之间");
      var role = raw.role === undefined ? depthRoleFor(depth) : raw.role;
      if (DEPTH_ROLES.indexOf(role) === -1) throw new Error(label + ".role 必须是 " + DEPTH_ROLES.join(" / "));
      var parX = num(raw.parallax_x === undefined ? 0.25 + depth * 1.2 : raw.parallax_x, label + ".parallax_x");
      var parY = num(raw.parallax_y === undefined ? 0.15 + depth * 0.95 : raw.parallax_y, label + ".parallax_y");
      var scale = num(raw.scale === undefined ? 0.7 + depth * 0.3 : raw.scale, label + ".scale");
      if (scale <= 0) throw new Error(label + ".scale 必须大于 0");
      var tint = raw.tint === undefined ? "#7fa8d9" : raw.tint;
      if (typeof tint !== "string" || !HEX_COLOR_RE.test(tint)) throw new Error(label + ".tint 必须是 #rrggbb 十六进制颜色");
      var tintAlpha = num(raw.tint_alpha === undefined ? 0.4 * (1 - depth) : raw.tint_alpha, label + ".tint_alpha");
      if (tintAlpha < 0 || tintAlpha > 1) throw new Error(label + ".tint_alpha 必须在 0..1 之间");
      var contrast = num(raw.contrast === undefined ? 0.55 + 0.45 * depth : raw.contrast, label + ".contrast");
      if (contrast < 0 || contrast > 2) throw new Error(label + ".contrast 必须在 0..2 之间");
      var detail = num(raw.detail_level === undefined ? 0.35 + 0.65 * depth : raw.detail_level, label + ".detail_level");
      if (detail < 0 || detail > 1) throw new Error(label + ".detail_level 必须在 0..1 之间");
      var opacity = num(raw.opacity === undefined ? 0.8 + 0.2 * depth : raw.opacity, label + ".opacity");
      if (opacity < 0 || opacity > 1) throw new Error(label + ".opacity 必须在 0..1 之间");
      var occludes = raw.occludes === undefined ? role === "foreground" : Boolean(raw.occludes);
      return {
        id: raw.id, name: str(raw.name, raw.id), role: role, depth: depth,
        parallax_x: parX, parallax_y: parY, scale: scale,
        tint: tint, tint_alpha: tintAlpha, contrast: contrast,
        detail_level: detail, opacity: opacity, occludes: occludes
      };
    });
    var camRaw = config.camera === undefined || config.camera === null ? {} : config.camera;
    if (!isObject(camRaw)) throw new TypeError("depth.camera 必须是对象");
    var camera = {
      x: num(camRaw.x === undefined ? 0 : camRaw.x, "depth.camera.x"),
      y: num(camRaw.y === undefined ? 0 : camRaw.y, "depth.camera.y")
    };
    var entityWidth = num(config.entity_width === undefined ? DEFAULT_ENTITY_WIDTH : config.entity_width, "depth.entity_width");
    var entityHeight = num(config.entity_height === undefined ? DEFAULT_ENTITY_HEIGHT : config.entity_height, "depth.entity_height");
    if (entityWidth <= 0 || entityHeight <= 0) throw new Error("depth.entity_width / entity_height 必须大于 0");
    var layerIds = {};
    layers.forEach(function (l) { layerIds[l.id] = l; });
    var entityLayerId = config.entity_layer_id;
    if (entityLayerId === undefined || entityLayerId === null) {
      entityLayerId = null;
      layers.forEach(function (l) { if (entityLayerId === null && l.role === "near") entityLayerId = l.id; });
      if (entityLayerId === null) entityLayerId = layers[layers.length - 1].id;
    } else if (typeof entityLayerId !== "string" || !layerIds[entityLayerId]) {
      throw new Error("depth.entity_layer_id 必须指向存在的层: " + entityLayerId);
    }
    var rawOccluders = (config.occluders === undefined || config.occluders === null) ? [] : config.occluders;
    if (!Array.isArray(rawOccluders)) throw new TypeError("depth.occluders 必须是数组");
    var defaultOccLayer = null;
    layers.forEach(function (l) { if (defaultOccLayer === null && l.occludes) defaultOccLayer = l.id; });
    if (defaultOccLayer === null) defaultOccLayer = layers[layers.length - 1].id;
    var seenOccIds = {};
    var occluders = rawOccluders.map(function (raw, idx) {
      var label = "depth.occluders[" + idx + "]";
      if (!isObject(raw)) throw new TypeError(label + " 必须是对象");
      if (typeof raw.id !== "string" || !raw.id) throw new Error(label + ".id 不能为空");
      if (seenOccIds[raw.id]) throw new Error("depth.occluders id 重复: " + raw.id);
      seenOccIds[raw.id] = true;
      var layerId = raw.layer_id === undefined || raw.layer_id === null ? defaultOccLayer : raw.layer_id;
      if (typeof layerId !== "string" || !layerIds[layerId]) throw new Error(label + ".layer_id 必须指向存在的层: " + layerId);
      var ox = num(raw.x, label + ".x");
      var oy = num(raw.y, label + ".y");
      var ow = num(raw.width, label + ".width");
      var oh = num(raw.height, label + ".height");
      if (ow < 0 || oh < 0) throw new Error(label + " 宽高不能为负数");
      var baseY = num(raw.base_y === undefined ? oy + oh : raw.base_y, label + ".base_y");
      return {
        id: raw.id, name: str(raw.name, raw.id), layer_id: layerId,
        x: ox, y: oy, width: ow, height: oh, base_y: baseY
      };
    });
    return {
      enabled: true, preset: preset, camera: camera, entity_layer_id: entityLayerId,
      entity_width: entityWidth, entity_height: entityHeight,
      layers: layers, occluders: occluders
    };
  }

  function emptyDepthState(depthCfg, view) {
    var cfg = depthCfg || disabledDepthConfig();
    if (!cfg.enabled) {
      return {
        enabled: false, preset: cfg.preset, camera: { x: cfg.camera.x, y: cfg.camera.y },
        entity_layer_id: null, entity_width: cfg.entity_width, entity_height: cfg.entity_height,
        layers: [], occluders: [],
        occlusion: { enabled: false, foreground_layer_ids: [], draw_order: [], occluded_pairs: [], occluded_entity_ids: [] },
        stats: { layer_count: 0, foreground_layer_count: 0, occluder_count: 0, occluded_entity_count: 0 }
      };
    }
    var widthPx = view ? view.width_px : 0;
    var heightPx = view ? view.height_px : 0;
    var layers = cfg.layers.map(function (l, idx) {
      var item = clone(l);
      item.order = idx;
      item.draw_z_base = idx * DEPTH_LAYER_SPAN;
      item.offset_x = 0 - cfg.camera.x * l.parallax_x;
      item.offset_y = 0 - cfg.camera.y * l.parallax_y;
      item.screen_width_px = widthPx * l.scale;
      item.screen_height_px = heightPx * l.scale;
      item.detail_reduced = l.detail_level < 0.999;
      return item;
    });
    var layerMap = {};
    layers.forEach(function (l) { layerMap[l.id] = l; });
    var occluders = cfg.occluders.map(function (o, idx) {
      var layer = layerMap[o.layer_id];
      return {
        id: o.id, name: o.name, layer_id: o.layer_id,
        x: o.x, y: o.y, width: o.width, height: o.height, base_y: o.base_y,
        layer_order: layer.order, draw_z: layer.draw_z_base + o.base_y,
        screen_x: o.x + layer.offset_x, screen_y: o.y + layer.offset_y,
        screen_width: o.width * layer.scale, screen_height: o.height * layer.scale
      };
    });
    var foregroundIds = layers.filter(function (l) { return l.occludes; }).map(function (l) { return l.id; });
    return {
      enabled: true, preset: cfg.preset, camera: { x: cfg.camera.x, y: cfg.camera.y },
      entity_layer_id: cfg.entity_layer_id, entity_width: cfg.entity_width, entity_height: cfg.entity_height,
      layers: layers, occluders: occluders,
      occlusion: { enabled: true, foreground_layer_ids: foregroundIds, draw_order: [], occluded_pairs: [], occluded_entity_ids: [] },
      stats: {
        layer_count: layers.length, foreground_layer_count: foregroundIds.length,
        occluder_count: occluders.length, occluded_entity_count: 0
      }
    };
  }

  function emptyRenderState(opts, depthCfg) {
    var depth = emptyDepthState(depthCfg, null);
    return {
      schema: RENDER_SCHEMA, module_id: MODULE_ID, version: VERSION, ready: false,
      source: { provider: "scene.view", system_id: "", view_version: "", scene_id: "", tick: 0 },
      scene: null, grid: null, layers: LAYER_ORDER.slice(),
      blocked_tiles: [], areas: [], spawn_points: [], portals: [], interactables: [], patrol_routes: [],
      entities: [], cues: [], depth: depth,
      stats: {
        blocked_tile_count: 0, area_count: 0, spawn_count: 0, portal_count: 0,
        interactable_count: 0, patrol_route_count: 0, entity_count: 0,
        interpolating_entity_count: 0, active_cue_count: 0,
        depth_layer_count: depth.stats.layer_count, depth_occluder_count: depth.stats.occluder_count,
        depth_occluded_entity_count: 0
      },
      reserved: { pathfinding: "reserved", line_of_sight: "reserved", third_dimension: "not_in_scope" },
      options: clone(opts)
    };
  }

  function SceneRenderer2D(view, options) {
    if (!(this instanceof SceneRenderer2D)) return new SceneRenderer2D(view, options);
    this._options = normalizeOptions(options);
    this._view = null;
    this._entities = {};
    this._cues = [];
    this._cueSeq = 0;
    this._eventCounts = {};
    EVENT_TYPES.forEach(function (t) { this._eventCounts[t] = 0; }, this);
    this._lastEvent = null;
    this._depth = disabledDepthConfig();
    if (view !== undefined && view !== null) this.setViewState(view, { immediate: true });
  }

  Object.defineProperty(SceneRenderer2D.prototype, "options", { get: function () { return clone(this._options); } });
  Object.defineProperty(SceneRenderer2D.prototype, "depthConfig", { get: function () { return clone(this._depth); } });
  Object.defineProperty(SceneRenderer2D.prototype, "depth_config", { get: function () { return clone(this._depth); } });
  Object.defineProperty(SceneRenderer2D.prototype, "sceneId", { get: function () { return this._view ? this._view.scene_id : null; } });
  Object.defineProperty(SceneRenderer2D.prototype, "scene_id", { get: function () { return this.sceneId; } });

  SceneRenderer2D.prototype.configureDepth = function (config) {
    this._depth = normalizeDepthConfig(config === undefined || config === null ? { enabled: true } : config);
    return this.getRenderState();
  };
  SceneRenderer2D.prototype.configure_depth = SceneRenderer2D.prototype.configureDepth;
  SceneRenderer2D.prototype.setDepthConfig = SceneRenderer2D.prototype.configureDepth;
  SceneRenderer2D.prototype.set_depth_config = SceneRenderer2D.prototype.configureDepth;

  SceneRenderer2D.prototype.setCamera = function (camera) {
    if (!isObject(camera)) throw new TypeError("camera 必须是对象");
    var nx = (camera.x === undefined || camera.x === null) ? this._depth.camera.x : num(camera.x, "camera.x");
    var ny = (camera.y === undefined || camera.y === null) ? this._depth.camera.y : num(camera.y, "camera.y");
    this._depth = clone(this._depth);
    this._depth.camera = { x: nx, y: ny };
    return this.getRenderState();
  };
  SceneRenderer2D.prototype.set_camera = SceneRenderer2D.prototype.setCamera;

  SceneRenderer2D.prototype.setOptions = function (options) {
    var merged = clone(this._options);
    if (options) Object.keys(options).forEach(function (k) { merged[k] = options[k]; });
    this._options = normalizeOptions(merged);
    return this.getRenderState();
  };
  SceneRenderer2D.prototype.set_options = SceneRenderer2D.prototype.setOptions;

  SceneRenderer2D.prototype.setViewState = function (view, options) {
    var norm = normalizeViewState(view);
    var immediate = Boolean(options && options.immediate);
    var prevScene = this._view ? this._view.scene_id : null;
    var sceneChanged = prevScene === null || prevScene !== norm.scene_id;
    var duration = this._options.interpolation_seconds;
    var newEntities = {};
    for (var i = 0; i < norm.entities.length; i++) {
      var e = norm.entities[i];
      if (immediate || sceneChanged || duration <= 0) {
        newEntities[e.id] = {
          raw: e, from_x: e.x, from_y: e.y, target_x: e.x, target_y: e.y,
          display_x: e.x, display_y: e.y, progress: 1, interpolating: false
        };
        continue;
      }
      var prev = this._entities[e.id];
      if (!prev) {
        newEntities[e.id] = {
          raw: e, from_x: e.x, from_y: e.y, target_x: e.x, target_y: e.y,
          display_x: e.x, display_y: e.y, progress: 1, interpolating: false
        };
      } else {
        var dx = prev.display_x, dy = prev.display_y;
        var interp = Math.abs(dx - e.x) > 1e-12 || Math.abs(dy - e.y) > 1e-12;
        newEntities[e.id] = {
          raw: e, from_x: dx, from_y: dy, target_x: e.x, target_y: e.y,
          display_x: dx, display_y: dy, progress: interp ? 0 : 1, interpolating: interp
        };
      }
    }
    this._entities = newEntities;
    if (sceneChanged) this._cues = [];
    this._view = norm;
    return this.getRenderState();
  };
  SceneRenderer2D.prototype.set_view_state = SceneRenderer2D.prototype.setViewState;

  SceneRenderer2D.prototype.tick = function (delta) {
    var d = num(delta, "delta");
    if (d < 0) throw new Error("delta 不能为负数");
    var duration = this._options.interpolation_seconds;
    var self = this;
    Object.keys(this._entities).forEach(function (id) {
      var e = self._entities[id];
      if (!e.interpolating) return;
      if (duration <= 0) e.progress = 1;
      else e.progress = Math.min(1, e.progress + d / duration);
      var p = e.progress;
      e.display_x = e.from_x + (e.target_x - e.from_x) * p;
      e.display_y = e.from_y + (e.target_y - e.from_y) * p;
      if (p >= 1) {
        e.display_x = e.target_x; e.display_y = e.target_y;
        e.interpolating = false;
      }
    });
    var alive = [];
    this._cues.forEach(function (cue) {
      cue.remaining = Math.max(0, cue.remaining - d);
      if (cue.remaining > 1e-9) {
        cue.progress = cue.duration > 0 ? 1 - cue.remaining / cue.duration : 1;
        alive.push(cue);
      }
    });
    this._cues = alive;
    return this.getRenderState();
  };

  SceneRenderer2D.prototype._addCue = function (kind, label, x, y, radius, shape, rect, targetId, colorKey) {
    this._cueSeq += 1;
    var duration = Number(this._options.cue_ttl_seconds);
    var cue = {
      id: "cue-" + this._cueSeq, kind: kind, label: label,
      x: Number(x), y: Number(y), radius: Number(radius === undefined ? 24 : radius),
      shape: shape || "ring", rect: rect ? clone(rect) : null,
      target_id: targetId === undefined ? null : targetId,
      color_key: colorKey || "accent",
      duration: duration, remaining: duration, progress: 0
    };
    this._cues.push(cue);
    return cue;
  };

  SceneRenderer2D.prototype._find = function (key, targetId) {
    if (!this._view) return null;
    var list = this._view[key];
    for (var i = 0; i < list.length; i++) if (list[i].id === targetId) return list[i];
    return null;
  };

  SceneRenderer2D.prototype.handleEvent = function (event) {
    if (!isObject(event) || typeof event.type !== "string") return { ok: false, reason: "invalid_event" };
    var etype = event.type;
    if (EVENT_TYPES.indexOf(etype) === -1) return { ok: false, reason: "unknown_event_type" };
    var payload = isObject(event.payload) ? event.payload : {};
    this._eventCounts[etype] += 1;
    this._lastEvent = { type: etype, payload: clone(payload) };
    if (!this._view) return { ok: true, type: etype, cue: null };

    var cue = null;
    if (etype === "movement_blocked") {
      var to = isObject(payload.to) ? payload.to : {};
      var entRaw = this._entities[payload.entity_id];
      var x, y;
      if (to.x !== undefined && to.y !== undefined) {
        x = num(to.x, "payload.to.x"); y = num(to.y, "payload.to.y");
      } else if (entRaw) {
        x = entRaw.display_x; y = entRaw.display_y;
      } else { x = 0; y = 0; }
      cue = this._addCue("movement_blocked", "移动阻挡", x, y, 18, "ring", null, payload.entity_id === undefined ? null : payload.entity_id, "danger");
    } else if (etype === "area_entered") {
      var area = this._find("areas", payload.area_id);
      if (area && area.kind === "zone") {
        var rect1 = { x: area.x, y: area.y, width: area.width, height: area.height };
        cue = this._addCue("area_entered", area.name, area.x + area.width / 2, area.y + area.height / 2,
          Math.max(area.width, area.height) / 2, "rect", rect1, payload.area_id === undefined ? null : payload.area_id, "accent");
      }
    } else if (etype === "trigger_fired") {
      var a2 = this._find("areas", payload.area_id);
      if (a2) {
        var rect2 = { x: a2.x, y: a2.y, width: a2.width, height: a2.height };
        cue = this._addCue("trigger_fired", "触发 · " + a2.name, a2.x + a2.width / 2, a2.y + a2.height / 2,
          Math.max(a2.width, a2.height) / 2, "rect", rect2, payload.area_id === undefined ? null : payload.area_id, "gold");
      }
    } else if (etype === "portal_used") {
      var spawn = payload.to_scene === this._view.scene_id ? this._find("spawn_points", payload.spawn_id) : null;
      var portal = this._find("portals", payload.portal_id);
      if (spawn) {
        cue = this._addCue("portal_used", "传送到达 · " + spawn.name, spawn.x, spawn.y, 26, "ring", null, spawn.id, "violet");
      } else if (portal) {
        cue = this._addCue("portal_used", "传送门 · " + portal.name, portal.x, portal.y, Math.max(portal.radius + 6, 22), "ring", null, portal.id, "violet");
      }
    } else if (etype === "interact_requested") {
      var it = this._find("interactables", payload.interactable_id);
      if (it) {
        cue = this._addCue("interact_requested", "交互 · " + it.name, it.x, it.y, Math.max(it.radius + 6, 18), "ring", null, it.id, "green");
      }
    }
    return { ok: true, type: etype, cue: cue ? clone(cue) : null };
  };
  SceneRenderer2D.prototype.handle_event = SceneRenderer2D.prototype.handleEvent;

  SceneRenderer2D.prototype.getEventCounts = function () { return clone(this._eventCounts); };
  SceneRenderer2D.prototype.get_event_counts = SceneRenderer2D.prototype.getEventCounts;

  SceneRenderer2D.prototype.getSummary = function () {
    var s = this.getRenderState();
    return {
      ready: s.ready,
      scene_id: s.scene ? s.scene.id : null,
      scene_name: s.scene ? s.scene.name : null,
      stats: s.stats,
      depth_enabled: s.depth.enabled,
      depth_layer_count: s.depth.stats.layer_count,
      active_cue_kinds: s.cues.map(function (c) { return c.kind; })
    };
  };
  SceneRenderer2D.prototype.get_summary = SceneRenderer2D.prototype.getSummary;

  SceneRenderer2D.prototype.getRenderState = function () {
    var opts = clone(this._options);
    if (!this._view) return emptyRenderState(opts, this._depth);
    var v = this._view;
    var ts = v.tile_size;
    var blocked = v.blocked_tiles.map(function (bt) {
      return { tx: bt[0], ty: bt[1], x: bt[0] * ts, y: bt[1] * ts, width: ts, height: ts };
    });
    var areas = v.areas.map(function (a) {
      var item = clone(a);
      item.style_key = a.kind === "zone" ? "zone" : (a.fired ? "trigger_fired" : "trigger");
      item.center_x = a.x + a.width / 2;
      item.center_y = a.y + a.height / 2;
      return item;
    });
    var routes = v.patrol_routes.map(function (r) {
      var item = clone(r);
      var segs = [];
      for (var i = 0; i < item.points.length - 1; i++) {
        segs.push({ x1: item.points[i][0], y1: item.points[i][1], x2: item.points[i + 1][0], y2: item.points[i + 1][1] });
      }
      if (item.loop && item.points.length > 1) {
        segs.push({ x1: item.points[item.points.length - 1][0], y1: item.points[item.points.length - 1][1],
          x2: item.points[0][0], y2: item.points[0][1] });
      }
      item.segments = segs;
      return item;
    });
    var depth = emptyDepthState(this._depth, v);
    var depthActive = depth.enabled;
    var depthLayerMap = {};
    var entityDepthLayer = null;
    if (depthActive) {
      depth.layers.forEach(function (l) { depthLayerMap[l.id] = l; });
      entityDepthLayer = depthLayerMap[depth.entity_layer_id];
    }
    var entities = [];
    var interpolating = 0;
    v.entities.forEach(function (e) {
      var st = this._entities[e.id];
      if (!st) return;
      var item = clone(e);
      item.from_x = st.from_x; item.from_y = st.from_y;
      item.target_x = st.target_x; item.target_y = st.target_y;
      item.display_x = st.display_x; item.display_y = st.display_y;
      item.progress = st.progress; item.interpolating = st.interpolating;
      item.color_key = e.tags.indexOf("player") !== -1 ? "player" : ((e.tags.indexOf("enemy") !== -1 || e.tags.indexOf("monster") !== -1) ? "enemy" : "entity");
      if (depthActive && entityDepthLayer) {
        item.layer_id = entityDepthLayer.id;
        item.depth = entityDepthLayer.depth;
        item.draw_z = entityDepthLayer.draw_z_base + item.display_y;
        item.screen_x = item.display_x + entityDepthLayer.offset_x;
        item.screen_y = item.display_y + entityDepthLayer.offset_y;
        item.occluded_by = [];
      }
      if (st.interpolating) interpolating += 1;
      entities.push(item);
    }, this);
    if (depthActive) {
      var occluders = depth.occluders;
      var drawables = [];
      entities.forEach(function (e) { drawables.push({ kind: "entity", id: e.id, layer_id: e.layer_id, draw_z: e.draw_z }); });
      occluders.forEach(function (o) { drawables.push({ kind: "occluder", id: o.id, layer_id: o.layer_id, draw_z: o.draw_z }); });
      drawables.sort(function (a, b) {
        if (a.draw_z !== b.draw_z) return a.draw_z - b.draw_z;
        if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
        return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
      });
      var pairs = [];
      var occludedIds = {};
      var ew = depth.entity_width, eh = depth.entity_height;
      entities.forEach(function (e) {
        var ex = e.screen_x - ew / 2, ey = e.screen_y - eh / 2;
        occluders.forEach(function (o) {
          if (o.draw_z <= e.draw_z) return;
          var ox = o.screen_x, oy = o.screen_y, ow = o.screen_width, oh = o.screen_height;
          var overlap = ox < ex + ew && ox + ow > ex && oy < ey + eh && oy + oh > ey;
          if (overlap) {
            e.occluded_by.push(o.id);
            pairs.push({ entity_id: e.id, occluder_id: o.id, layer_id: o.layer_id });
            occludedIds[e.id] = true;
          }
        });
      });
      depth.occlusion = {
        enabled: true,
        foreground_layer_ids: depth.layers.filter(function (l) { return l.occludes; }).map(function (l) { return l.id; }),
        draw_order: drawables,
        occluded_pairs: pairs,
        occluded_entity_ids: Object.keys(occludedIds).sort()
      };
      depth.stats.occluded_entity_count = depth.occlusion.occluded_entity_ids.length;
    }
    var cues = clone(this._cues);
    var eventCount = 0;
    Object.keys(this._eventCounts).forEach(function (k) { eventCount += this._eventCounts[k]; }, this);
    var stats = {
      blocked_tile_count: blocked.length, area_count: areas.length, spawn_count: v.spawn_points.length,
      portal_count: v.portals.length, interactable_count: v.interactables.length,
      patrol_route_count: routes.length, entity_count: entities.length,
      interpolating_entity_count: interpolating, active_cue_count: cues.length,
      event_count: eventCount, last_event_type: this._lastEvent ? this._lastEvent.type : null,
      depth_layer_count: depth.stats.layer_count, depth_occluder_count: depth.stats.occluder_count,
      depth_occluded_entity_count: depth.stats.occluded_entity_count
    };
    var vLines = [], hLines = [];
    for (var i = 1; i < v.width; i++) vLines.push(i * ts);
    for (var j = 1; j < v.height; j++) hLines.push(j * ts);
    return {
      schema: RENDER_SCHEMA, module_id: MODULE_ID, version: VERSION, ready: true,
      source: { provider: "scene.view", system_id: v.system_id, view_version: v.view_version, scene_id: v.scene_id, tick: v.tick },
      scene: {
        id: v.scene_id, name: v.scene_name, width: v.width, height: v.height,
        tile_size: ts, width_px: v.width_px, height_px: v.height_px, tick: v.tick
      },
      grid: {
        width: v.width, height: v.height, tile_size: ts, width_px: v.width_px, height_px: v.height_px,
        vertical_lines: vLines, horizontal_lines: hLines
      },
      layers: LAYER_ORDER.slice(),
      blocked_tiles: blocked, areas: areas,
      spawn_points: clone(v.spawn_points), portals: clone(v.portals),
      interactables: clone(v.interactables), patrol_routes: routes,
      entities: entities, cues: cues, depth: depth, stats: stats,
      reserved: clone(v.reserved), options: opts
    };
  };
  SceneRenderer2D.prototype.get_render_state = SceneRenderer2D.prototype.getRenderState;

  SceneRenderer2D.prototype.reset = function () {
    this._view = null; this._entities = {}; this._cues = []; this._cueSeq = 0;
    this._eventCounts = {};
    EVENT_TYPES.forEach(function (t) { this._eventCounts[t] = 0; }, this);
    this._lastEvent = null;
    return this.getRenderState();
  };

  function createSceneRenderer(view, options) { return new SceneRenderer2D(view, options); }

  function demoRun() {
    var r = createSceneRenderer(DEFAULT_DEMO_VIEW, { interpolation_seconds: 0.2, cue_ttl_seconds: 0.6 });
    r.configureDepth({ enabled: true });
    r.handleEvent({ type: "movement_blocked", payload: { scene_id: "dungeon_corridor", entity_id: "hero", to: { x: 245, y: 210 }, reason: "blocked" } });
    r.handleEvent({ type: "trigger_fired", payload: { scene_id: "dungeon_corridor", entity_id: "hero", area_id: "hall_trigger", once: true } });
    r.handleEvent({ type: "interact_requested", payload: { scene_id: "dungeon_corridor", entity_id: "hero", interactable_id: "clue_1", kind: "clue" } });
    var state = r.tick(0.1);
    return {
      ready: state.ready, scene_id: state.scene.id, stats: state.stats,
      cue_kinds: state.cues.map(function (c) { return c.kind; }),
      layer_count: state.layers.length,
      depth_enabled: state.depth.enabled,
      depth_layer_count: state.depth.stats.layer_count,
      depth_occluded_entity_count: state.depth.stats.occluded_entity_count
    };
  }

  return {
    SCHEMA: SCHEMA, MODULE_ID: MODULE_ID, MODULE_CODE: MODULE_CODE, MODULE_NAME: MODULE_NAME,
    VERSION: VERSION, PROVIDES: PROVIDES, REQUIRES: REQUIRES, RENDER_SCHEMA: RENDER_SCHEMA,
    DEFAULT_TILE_SIZE: DEFAULT_TILE_SIZE,
    DEFAULT_INTERPOLATION_SECONDS: DEFAULT_INTERPOLATION_SECONDS,
    DEFAULT_CUE_TTL_SECONDS: DEFAULT_CUE_TTL_SECONDS,
    LAYER_ORDER: LAYER_ORDER, EVENT_TYPES: EVENT_TYPES, OPTION_KEYS: OPTION_KEYS, RULES: RULES,
    DEPTH_PRESET: DEPTH_PRESET, DEPTH_ROLES: DEPTH_ROLES,
    DEFAULT_DEPTH_LAYERS: DEFAULT_DEPTH_LAYERS,
    DEFAULT_ENTITY_WIDTH: DEFAULT_ENTITY_WIDTH, DEFAULT_ENTITY_HEIGHT: DEFAULT_ENTITY_HEIGHT,
    DEFAULT_DEMO_VIEW: DEFAULT_DEMO_VIEW,
    normalizeViewState: normalizeViewState, normalize_view_state: normalizeViewState,
    normalizeOptions: normalizeOptions, normalize_options: normalizeOptions,
    normalizeDepthConfig: normalizeDepthConfig, normalize_depth_config: normalizeDepthConfig,
    SceneRenderer2D: SceneRenderer2D, createSceneRenderer: createSceneRenderer,
    create_scene_renderer: createSceneRenderer, demoRun: demoRun, demo_run: demoRun
  };
});