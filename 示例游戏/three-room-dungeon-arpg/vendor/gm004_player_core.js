/* 自动生成：由 adapters/GM004_player_core.js 转为浏览器经典脚本（file:// 可直接加载）。
   逻辑口径与 ES Module 参考核心一致；只去掉 export 并挂到 window.GM004Core。 */
(function (global) {
  "use strict";
  /**
   * GM004 玩家角色通用模板 · JavaScript 参考适配（ES Module，浏览器 / Node 通用）
   * 契约：游戏登记汇总/interfaces.json IF-021 `player.unit` + IF-022 `player.buff`；
   *       默认启用 unit.stats 插槽（由 GM003 提供，IF-023）；movement 插槽使用 IF-024 `player.input`。
   *
   * 定位：所有玩家控制角色的综合性标准模板——核心状态 / Buff / 可用技能列表常开，
   *       属性、移动、碰撞、武器、伤害、异常状态、成长、存档、HUD、音频做成可开关插槽，
   *       需要的调用 enableSlot(key) 打开并 bindSlot(key, adapter) 接上适配器，不打开不强制连线；
   *       invokeSlot(key, method, args) 统一转到已绑定适配器，getSlotBinding(key) 查看接线状态。
   *
   * 口径：万分比整数（分母 10000，禁止小数）；200 = 2%，1500 = +15%，15000 = 150% = 1.5 倍。
   * 边界：碰撞体 / 胶囊体 / 受击盒 / 受击流程不在本模板；2D 走 grid.collision 插槽。
   */
  
  const BP_DENOMINATOR = 10000;
  const GM004_VERSION = "0.1.0";
  
  const RULES = Object.freeze([
    "所有百分比、概率、倍率字段均为万分比整数，分母固定 10000，不使用小数。",
    "100=1%，500=5%，10000=100%（1.0 倍），15000=150%（1.5 倍）。",
    "属性最终值 = round((基础 + 加法加成) × (10000 + 加成万分比) / 10000)，生命 / 魔法 / 攻防不低 0。",
    "概率类 crit_rate / tenacity / dodge 封顶 0..10000；crit_damage 允许超过 10000。",
    "核心接口 player.unit / player.buff 常开；外部能力以 slots 插槽按需启用，未启用不强制连线。",
    "碰撞体、胶囊体、受击盒、受击判定与无敌帧不属于本模板，2D 碰撞走 grid.collision 插槽。"
  ]);
  
  const BASE_DEFAULTS = Object.freeze({
    attack: 10,
    defense: 5,
    max_health: 100,
    max_mana: 0,
    crit_rate: 500,
    crit_damage: 15000,
    tenacity: 0,
    dodge: 0
  });
  
  const BONUS_DEFAULTS = Object.freeze({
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
  
  /** 可选插槽：核心之外的能力按需打开；interface 为接口 key，status=gap 表示接口表待建。 */
  const DEFAULT_SLOTS = Object.freeze([
    { key: "stats", name: "角色属性", interface: "unit.stats", required: false, default_enabled: true, provider: "GM003", status: "ready", note: "base / bonus / final 三段属性与万分比口径" },
    { key: "movement", name: "移动与输入控制", interface: "player.input", required: false, default_enabled: false, provider: "GM004 输入适配器", status: "ready", note: "玩家输入、朝向、移动目标与路径；IF-024 已建，绑定输入适配器后可用" },
    { key: "collision", name: "网格碰撞", interface: "grid.collision", required: false, default_enabled: false, provider: "G001/M007", status: "ready", note: "2D 网格与碰撞底座（M007 标准包）" },
    { key: "weapon", name: "武器 / 技能", interface: "combat.weapon", required: false, default_enabled: false, provider: "G001/M022", status: "ready", note: "武器与弹道数据（需补标准包）" },
    { key: "damage", name: "伤害结算", interface: "combat.damage", required: false, default_enabled: false, provider: "G001/M031", status: "ready", note: "战斗数值与成长（已挂 GM003）" },
    { key: "status", name: "异常状态", interface: "combat.status", required: false, default_enabled: false, provider: "G001/M021", status: "ready", note: "状态效果数据（需补标准包）" },
    { key: "boon", name: "局内成长", interface: "progression.boon", required: false, default_enabled: false, provider: "G001/M013", status: "ready", note: "局内恩赐 / 强化" },
    { key: "meta", name: "局外成长", interface: "progression.meta", required: false, default_enabled: false, provider: "G001/M015", status: "ready", note: "局外元进度" },
    { key: "save", name: "存档进度", interface: "save.state", required: false, default_enabled: false, provider: "GM001", status: "ready", note: "本地存档底座" },
    { key: "hud", name: "角色 HUD", interface: "ui.hud", required: false, default_enabled: false, provider: "G001/M037", status: "ready", note: "游戏 UI / 状态条" },
    { key: "audio", name: "音效反馈", interface: "audio.cue", required: false, default_enabled: false, provider: "G001/M006", status: "ready", note: "音效 cue 反馈" }
  ]);
  
  const BASE_KEYS = Object.keys(BASE_DEFAULTS);
  const BONUS_KEYS = Object.keys(BONUS_DEFAULTS);
  
  function toInt(value, field) {
    if (value === undefined || value === null || value === "") return 0;
    const n = Number(value);
    if (!Number.isFinite(n)) throw new TypeError(`${field} 必须是有限数字：${value}`);
    return Math.trunc(n);
  }
  
  function clampInt(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.trunc(v))); }
  
  function formatBasisPoints(value) {
    const n = Math.trunc(Number(value) || 0);
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    const whole = Math.floor(abs / 100);
    const frac = String(abs % 100).padStart(2, "0").replace(/0+$/, "");
    return `${sign}${whole}${frac ? "." + frac : ""}%`;
  }
  
  function formatMultiplier(value) {
    const n = Math.trunc(Number(value) || 0);
    const sign = n < 0 ? "-" : "";
    const abs = Math.abs(n);
    const whole = Math.floor(abs / BP_DENOMINATOR);
    const frac = String(abs % BP_DENOMINATOR).padStart(4, "0").replace(/0+$/, "");
    return `${sign}${whole}${frac ? "." + frac : ""} 倍`;
  }
  
  function copyNormalized(source, defaults) {
    const out = {};
    for (const key of Object.keys(defaults)) {
      out[key] = source && Object.prototype.hasOwnProperty.call(source, key)
        ? toInt(source[key], key)
        : defaults[key];
    }
    return out;
  }
  
  function applyPatch(target, patch, defaults) {
    if (patch && typeof patch === "object") {
      for (const key of Object.keys(defaults)) {
        if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
          target[key] = toInt(patch[key], key);
        }
      }
    }
    return target;
  }
  
  function computeFinal(base, bonus) {
    const final = {};
    for (const key of ["attack", "defense", "max_health", "max_mana"]) {
      const pct = BP_DENOMINATOR + bonus[`${key}_bonus_pct`];
      const raw = ((base[key] + bonus[key]) * pct) / BP_DENOMINATOR;
      final[key] = Math.max(0, Math.round(raw));
      final[`${key}_pct`] = pct;
    }
    final.crit_rate = clampInt(base.crit_rate + bonus.crit_rate, 0, BP_DENOMINATOR);
    final.crit_damage = Math.max(0, base.crit_damage + bonus.crit_damage);
    final.tenacity = clampInt(base.tenacity + bonus.tenacity, 0, BP_DENOMINATOR);
    final.dodge = clampInt(base.dodge + bonus.dodge, 0, BP_DENOMINATOR);
    return final;
  }
  
  /**
   * 创建玩家角色（玩家控制角色通用模板）。
   * @param {object} options 角色配置：name / max_health / mana / max_mana / score / position / attack / defense / crit_rate / crit_damage / tenacity / dodge / statsBase / statsBonus / abilities / enableSlots
   */
  function createPlayerCharacter(options = {}) {
    const listeners = new Set();
    const eventQueue = [];
  
    function emit(type, payload = {}) {
      const ev = { type, payload: { ...payload } };
      eventQueue.push(ev);
      for (const cb of [...listeners]) {
        try { cb(ev); } catch (_err) { /* 回调异常隔离，不影响角色状态 */ }
      }
      return ev;
    }
  
    function subscribe(cb) {
      if (typeof cb !== "function") return () => {};
      listeners.add(cb);
      return () => listeners.delete(cb);
    }
  
    function drainEvents() {
      const out = eventQueue.splice(0, eventQueue.length);
      return out;
    }
  
    // ---------- 核心状态（player.unit） ----------
    const state = {
      name: String(options.name || "Player"),
      max_health: Math.max(0, toInt(options.max_health === undefined ? BASE_DEFAULTS.max_health : options.max_health, "max_health")),
      health: 0,
      max_mana: Math.max(0, toInt(options.max_mana === undefined ? 0 : options.max_mana, "max_mana")),
      mana: Math.max(0, toInt(options.mana === undefined ? 0 : options.mana, "mana")),
      score: toInt(options.score === undefined ? 0 : options.score, "score"),
      enemy: false,
      bound: !!options.bound,
      position: options.position === null ? null : {
        x: Number((options.position && options.position.x) || 0),
        y: Number((options.position && options.position.y) || 0)
      },
      turn_action: null,
      alive: true
    };
    state.health = options.health === undefined ? state.max_health : clampInt(toInt(options.health, "health"), 0, state.max_health);
    state.mana = clampInt(state.mana, 0, state.max_mana);
    state.alive = state.health > 0 && state.position !== null;
  
    // ---------- 插槽 ----------
    const slots = new Map();
    const slotAdapters = new Map();
    for (const def of DEFAULT_SLOTS) {
      slots.set(def.key, { ...def, enabled: !!def.default_enabled, bound: false });
    }
    if (Array.isArray(options.enableSlots)) {
      for (const key of options.enableSlots) {
        if (slots.has(key)) slots.get(key).enabled = true;
      }
    }
    if (options.slots && typeof options.slots === "object") {
      for (const key of Object.keys(options.slots)) {
        if (slots.has(key)) slots.get(key).enabled = !!options.slots[key];
      }
    }
  
    // ---------- 属性状态（unit.stats） ----------
    let statsBase = null;
    let statsBonus = null;
  
    function buildStatsState() {
      statsBase = copyNormalized({
        ...BASE_DEFAULTS,
        attack: options.attack === undefined ? BASE_DEFAULTS.attack : options.attack,
        defense: options.defense === undefined ? BASE_DEFAULTS.defense : options.defense,
        max_health: state.max_health,
        max_mana: state.max_mana,
        crit_rate: options.crit_rate === undefined ? BASE_DEFAULTS.crit_rate : options.crit_rate,
        crit_damage: options.crit_damage === undefined ? BASE_DEFAULTS.crit_damage : options.crit_damage,
        tenacity: options.tenacity === undefined ? BASE_DEFAULTS.tenacity : options.tenacity,
        dodge: options.dodge === undefined ? BASE_DEFAULTS.dodge : options.dodge,
        ...(options.statsBase || {})
      }, BASE_DEFAULTS);
      statsBonus = copyNormalized(options.statsBonus || {}, BONUS_DEFAULTS);
    }
  
    function getStats() {
      if (!isSlotEnabled("stats") || !statsBase || !statsBonus) return null;
      return {
        base: { ...statsBase },
        bonus: { ...statsBonus },
        final: computeFinal(statsBase, statsBonus),
        rules: [...RULES]
      };
    }
  
    function syncVitalsFromStats() {
      if (!statsBase || !statsBonus) return;
      const final = computeFinal(statsBase, statsBonus);
      state.max_health = Math.max(0, final.max_health);
      state.max_mana = Math.max(0, final.max_mana);
      state.health = clampInt(state.health, 0, state.max_health);
      state.mana = clampInt(state.mana, 0, state.max_mana);
      state.alive = state.health > 0 && state.position !== null;
    }
  
    function isSlotEnabled(key) {
      const s = slots.get(key);
      return !!(s && s.enabled);
    }
  
    function getSlot(key) {
      const s = slots.get(key);
      return s ? { ...s } : null;
    }
  
    function listSlots() {
      return Array.from(slots.values()).map((s) => ({ ...s }));
    }
  
    function enableSlot(key, adapter) {
      if (adapter !== undefined && adapter !== null) setSlotAdapter(key, adapter, true);
      const s = slots.get(key);
      if (!s) throw new Error(`未知插槽：${key}`);
      if (s.enabled) return listSlots();
      if (key === "stats" && !statsBase) buildStatsState();
      s.enabled = true;
      if (key === "stats") syncVitalsFromStats();
      emit("slot_changed", { key, enabled: true, interface: s.interface, status: s.status });
      return listSlots();
    }
  
    function disableSlot(key) {
      const s = slots.get(key);
      if (!s) throw new Error(`未知插槽：${key}`);
      if (!s.enabled) return listSlots();
      if (key === "stats" && statsBase && statsBonus) syncVitalsFromStats();
      s.enabled = false;
      emit("slot_changed", { key, enabled: false, interface: s.interface, status: s.status });
      return listSlots();
    }
  
    function listAdapterMethods(adapter) {
      const names = new Set();
      let cur = adapter;
      while (cur && cur !== Object.prototype) {
        for (const name of Object.getOwnPropertyNames(cur)) {
          if (name === "constructor") continue;
          try {
            if (typeof adapter[name] === "function") names.add(name);
          } catch (_err) { /* 忽略不可访问属性 */ }
        }
        cur = Object.getPrototypeOf(cur);
      }
      return Array.from(names).sort();
    }
  
    function setSlotAdapter(key, adapter, emitEvent = true) {
      const s = slots.get(key);
      if (!s) throw new Error(`未知插槽：${key}`);
      if (adapter === null || adapter === undefined || (typeof adapter !== "object" && typeof adapter !== "function")) {
        throw new TypeError(`插槽 ${key} 的适配器必须是对象`);
      }
      slotAdapters.set(key, adapter);
      s.bound = true;
      if (emitEvent) {
        emit("slot_bound", { key, interface: s.interface, provider: s.provider, methods: listAdapterMethods(adapter) });
      }
      return listSlots();
    }
  
    function bindSlot(key, adapter) {
      return setSlotAdapter(key, adapter, true);
    }
  
    function unbindSlot(key) {
      const s = slots.get(key);
      if (!s) throw new Error(`未知插槽：${key}`);
      if (!s.bound) return listSlots();
      slotAdapters.delete(key);
      s.bound = false;
      emit("slot_unbound", { key, interface: s.interface });
      return listSlots();
    }
  
    function getSlotBinding(key) {
      const s = slots.get(key);
      if (!s) return null;
      const adapter = slotAdapters.get(key);
      return {
        key,
        interface: s.interface,
        provider: s.provider,
        enabled: !!s.enabled,
        bound: !!s.bound,
        methods: s.bound && adapter ? listAdapterMethods(adapter) : []
      };
    }
  
    function invokeSlot(key, method, args) {
      const s = slots.get(key);
      if (!s) throw new Error(`未知插槽：${key}`);
      const name = String(method || "").trim();
      if (!name) throw new Error("invokeSlot 缺少 method");
      if (!s.enabled) throw new Error(`插槽未启用：${key}`);
      const adapter = slotAdapters.get(key);
      if (!s.bound || !adapter) throw new Error(`插槽未绑定：${key}`);
      let fn;
      try { fn = adapter[name]; } catch (_err) { fn = undefined; }
      if (typeof fn !== "function") throw new Error(`插槽 ${key} 的方法不存在：${name}`);
      const callArgs = args === undefined || args === null ? [] : args;
      if (!Array.isArray(callArgs)) throw new TypeError("args 必须是数组");
      const result = fn.apply(adapter, callArgs);
      emit("slot_invoked", { key, interface: s.interface, method: name });
      return { ok: true, key, method: name, result };
    }
  
    function setStatsBase(patch = {}) {
      if (!isSlotEnabled("stats") || !statsBase) throw new Error("属性插槽 stats 未启用");
      const prev = getStats();
      applyPatch(statsBase, patch, BASE_DEFAULTS);
      syncVitalsFromStats();
      const next = getStats();
      emit("stats_changed", { reason: "set_base", prev, next });
      return next;
    }
  
    function setStatsBonus(patch = {}) {
      if (!isSlotEnabled("stats") || !statsBonus) throw new Error("属性插槽 stats 未启用");
      const prev = getStats();
      applyPatch(statsBonus, patch, BONUS_DEFAULTS);
      syncVitalsFromStats();
      const next = getStats();
      emit("stats_changed", { reason: "set_bonus", prev, next });
      return next;
    }
  
    function addStatsBonus(patch = {}) {
      if (!isSlotEnabled("stats") || !statsBonus) throw new Error("属性插槽 stats 未启用");
      const prev = getStats();
      if (patch && typeof patch === "object") {
        for (const key of BONUS_KEYS) {
          if (Object.prototype.hasOwnProperty.call(patch, key) && patch[key] !== undefined) {
            statsBonus[key] = statsBonus[key] + toInt(patch[key], key);
          }
        }
      }
      syncVitalsFromStats();
      const next = getStats();
      emit("stats_changed", { reason: "add_bonus", prev, next });
      return next;
    }
  
    if (isSlotEnabled("stats")) {
      buildStatsState();
      syncVitalsFromStats();
      state.health = options.health === undefined ? state.max_health : clampInt(toInt(options.health, "health"), 0, state.max_health);
      state.mana = clampInt(options.mana === undefined ? 0 : toInt(options.mana, "mana"), 0, state.max_mana);
      state.alive = state.health > 0 && state.position !== null;
    }
  
    // stats 插槽默认内置绑定（口径同 GM003，可被 options.slotAdapters.stats 覆盖）
    slotAdapters.set("stats", {
      addBonus(patch = {}) { return addStatsBonus(patch || {}); },
      get() { return getStats(); },
      setBase(patch = {}) { return setStatsBase(patch || {}); },
      setBonus(patch = {}) { return setStatsBonus(patch || {}); },
      snapshot() { return getStats(); }
    });
    slots.get("stats").bound = true;
  
    if (options.slotAdapters && typeof options.slotAdapters === "object") {
      for (const key of Object.keys(options.slotAdapters)) {
        if (slots.has(key) && options.slotAdapters[key] !== null && options.slotAdapters[key] !== undefined) {
          setSlotAdapter(key, options.slotAdapters[key], false);
        }
      }
    }
  
    // ---------- 可用技能清单（动作 / 感知） ----------
    const abilities = new Map();
    const defaultAbilities = options.abilities || [
      { name: "Attack", kind: "action", description: "基础攻击（示例动作技能）", meta: { demo: true } },
      { name: "Inspect", kind: "sense", description: "感知周围（示例感知技能）", meta: { demo: true } }
    ];
    for (const a of defaultAbilities) registerAbility(a.name, a, false);
  
    function registerAbility(name, def = {}, throwOnDuplicate = true) {
      const key = String(name || def.name || "").trim();
      if (!key) throw new Error("技能名不能为空");
      if (throwOnDuplicate && abilities.has(key)) throw new Error(`技能已存在：${key}`);
      const kind = def.kind === "sense" ? "sense" : "action";
      abilities.set(key, {
        name: key,
        kind,
        isAction: kind === "action",
        auto: false,
        triggerable: false,
        description: String(def.description || ""),
        meta: (def.meta && typeof def.meta === "object") ? { ...def.meta } : {}
      });
      return getAbilities(false);
    }
  
    function removeAbility(name) {
      const key = String(name || "");
      if (!abilities.has(key)) throw new Error(`技能不存在：${key}`);
      abilities.delete(key);
      return getAbilities(false);
    }
  
    // ---------- Buff / 效果（player.buff） ----------
    const effects = new Map();
  
    function normalizeBuffState(effect) {
      return {
        name: effect.name,
        description: effect.description,
        auto: effect.auto,
        triggerable: effect.triggerable
      };
    }
  
    function getEffects() {
      return Array.from(effects.values())
        .map(normalizeBuffState)
        .sort((a, b) => a.name.localeCompare(b.name));
    }
  
    function addBuff(name, buffOptions = {}) {
      const key = String(name || "").trim();
      if (!key) throw new Error("Buff 名不能为空");
      const auto = buffOptions.auto !== false;
      const triggerable = typeof buffOptions.triggerable === "boolean" ? buffOptions.triggerable : true;
      effects.set(key, {
        name: key,
        description: String(buffOptions.description || ""),
        auto,
        triggerable,
        onTurn: typeof buffOptions.passTurn === "function" ? buffOptions.passTurn : (typeof buffOptions.onTurn === "function" ? buffOptions.onTurn : null),
        onTrigger: typeof buffOptions.trigger === "function" ? buffOptions.trigger : (typeof buffOptions.onTrigger === "function" ? buffOptions.onTrigger : null)
      });
      emit("buff_added", { name: key, auto, triggerable });
      return getEffects();
    }
  
    function removeBuff(name) {
      const key = String(name || "");
      if (!effects.has(key)) throw new Error(`Buff 不存在：${key}`);
      effects.delete(key);
      emit("buff_removed", { name: key });
      return getEffects();
    }
  
    function triggerBuff(name) {
      const key = String(name || "");
      if (!effects.has(key)) throw new Error(`Buff 不存在：${key}`);
      const e = effects.get(key);
      let result;
      if (typeof e.onTrigger === "function") result = e.onTrigger({ character: api, name: key });
      emit("buff_triggered", { name: key, result });
      return { ok: true, name: key, result };
    }
  
    function getAbilities(includeEffects = true) {
      const out = [];
      for (const ab of abilities.values()) {
        out.push({
          name: ab.name,
          description: ab.description,
          meta: { ...ab.meta },
          isAction: ab.isAction,
          kind: ab.kind,
          auto: ab.auto,
          triggerable: ab.triggerable
        });
      }
      if (includeEffects) {
        for (const e of effects.values()) {
          out.push({
            name: e.name,
            description: e.description,
            meta: {},
            isAction: false,
            kind: "buff",
            auto: e.auto,
            triggerable: e.triggerable
          });
        }
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    }
  
    // ---------- 回合 ----------
    let turn = 0;
  
    function chooseAction(name, args = {}) {
      const key = String(name || "");
      const ab = getAbilities(false).find((x) => x.name === key);
      if (!ab || ab.kind !== "action") throw new Error(`不是动作技能：${key}`);
      if (!state.alive) return { ok: false, reason: "dead" };
      if (state.bound) {
        state.turn_action = null;
        emit("idle", { reason: "bound" });
        return { ok: false, reason: "bound", idle: true };
      }
      state.turn_action = { name: key, args: { ...args } };
      emit("ability_selected", { name: key, args: { ...args } });
      return { ok: true, queued: true, name: key };
    }
  
    function useAbility(name, args = {}) {
      const key = String(name || "");
      const entries = getAbilities(true);
      const ab = entries.find((x) => x.name === key);
      if (!ab) throw new Error(`技能不存在：${key}`);
      if (ab.kind === "buff") return triggerBuff(key);
      if (ab.kind === "action") return chooseAction(key, args);
      // sense：立即执行，不占动作槽
      emit("ability_used", { name: key, kind: "sense", args: { ...args } });
      return { ok: true, immediate: true, name: key, kind: "sense" };
    }
  
    function performTurn() {
      const results = [];
      if (!state.alive) {
        emit("turn_performed", { turn, results, skipped: "dead" });
        return { ok: false, reason: "dead", turn, results };
      }
      if (state.turn_action) {
        if (state.bound) {
          emit("idle", { reason: "bound" });
        } else {
          const act = state.turn_action;
          results.push({ type: "action", name: act.name, args: act.args });
          emit("ability_used", { name: act.name, kind: "action", args: act.args });
        }
        state.turn_action = null;
      }
      if (state.alive) {
        for (const e of Array.from(effects.values()).sort((a, b) => a.name.localeCompare(b.name))) {
          if (!e.auto) continue;
          let result;
          if (typeof e.onTurn === "function") result = e.onTurn({ character: api, name: e.name });
          results.push({ type: "buff", name: e.name, result });
          emit("buff_pass_turn", { name: e.name, result });
        }
      }
      turn += 1;
      emit("turn_performed", { turn, results });
      return { ok: true, turn, results };
    }
  
    // ---------- 指令通道 ----------
    function dispatch(cmd = {}) {
      const type = String(cmd.type || "");
      if (!type) throw new Error("dispatch 缺少 type");
      switch (type) {
        case "damage": {
          const amount = Math.max(0, toInt(cmd.amount === undefined ? 0 : cmd.amount, "amount"));
          state.health = Math.max(0, state.health - amount);
          state.alive = state.health > 0 && state.position !== null;
          emit("health_changed", { reason: "damage", amount, health: state.health, alive: state.alive });
          return { ok: true, health: state.health, alive: state.alive };
        }
        case "heal": {
          const amount = Math.max(0, toInt(cmd.amount === undefined ? 0 : cmd.amount, "amount"));
          state.health = clampInt(state.health + amount, 0, state.max_health);
          state.alive = state.health > 0 && state.position !== null;
          emit("health_changed", { reason: "heal", amount, health: state.health, alive: state.alive });
          return { ok: true, health: state.health, alive: state.alive };
        }
        case "setHealth": {
          state.health = clampInt(toInt(cmd.value, "value"), 0, state.max_health);
          state.alive = state.health > 0 && state.position !== null;
          emit("health_changed", { reason: "set", health: state.health, alive: state.alive });
          return { ok: true, health: state.health, alive: state.alive };
        }
        case "setMana":
        case "set_mana":
        case "mana": {
          const value = toInt(cmd.value === undefined ? cmd.mana : cmd.value, "value");
          state.mana = clampInt(value, 0, state.max_mana);
          emit("mana_changed", { mana: state.mana, max_mana: state.max_mana });
          return { ok: true, mana: state.mana, max_mana: state.max_mana };
        }
        case "earnPoints": {
          const points = toInt(cmd.points === undefined ? 1 : cmd.points, "points");
          state.score += points;
          emit("score_changed", { reason: "earn", points, score: state.score });
          return { ok: true, score: state.score };
        }
        case "losePoints": {
          const points = toInt(cmd.points === undefined ? 1 : cmd.points, "points");
          state.score -= points;
          emit("score_changed", { reason: "lose", points, score: state.score });
          return { ok: true, score: state.score };
        }
        case "setPosition": {
          state.position = cmd.position === null ? null : {
            x: Number((cmd.position && cmd.position.x) || 0),
            y: Number((cmd.position && cmd.position.y) || 0)
          };
          state.alive = state.health > 0 && state.position !== null;
          emit("position_changed", { position: state.position ? { ...state.position } : null, alive: state.alive });
          return { ok: true, position: state.position ? { ...state.position } : null, alive: state.alive };
        }
        case "bind":
        case "unbind": {
          state.bound = type === "bind" ? (cmd.value === undefined ? true : !!cmd.value) : false;
          emit("bound_changed", { bound: state.bound });
          return { ok: true, bound: state.bound };
        }
        case "addEffect":
        case "addBuff":
          return { ok: true, effects: addBuff(cmd.name, {
            description: cmd.description,
            auto: cmd.auto,
            triggerable: cmd.triggerable,
            passTurn: cmd.passTurn,
            onTurn: cmd.onTurn,
            trigger: cmd.trigger,
            onTrigger: cmd.onTrigger
          }) };
        case "triggerEffect":
        case "triggerBuff":
          return triggerBuff(cmd.name);
        case "removeBuff":
          return { ok: true, effects: removeBuff(cmd.name) };
        case "chooseAction":
          return chooseAction(cmd.name, cmd.args || {});
        case "performTurn":
          return performTurn();
        case "useAbility":
          return useAbility(cmd.name, cmd.args || {});
        case "registerAbility":
          return { ok: true, abilities: registerAbility(cmd.name, cmd) };
        case "enableSlot":
          return { ok: true, slots: enableSlot(cmd.key, cmd.adapter) };
        case "disableSlot":
          return { ok: true, slots: disableSlot(cmd.key) };
        case "bindSlot":
          return { ok: true, slots: bindSlot(cmd.key, cmd.adapter) };
        case "unbindSlot":
          return { ok: true, slots: unbindSlot(cmd.key) };
        case "invokeSlot":
          return invokeSlot(cmd.key, cmd.method, cmd.args);
        case "setStatsBase":
          return { ok: true, stats: setStatsBase(cmd.patch || {}) };
        case "setStatsBonus":
          return { ok: true, stats: setStatsBonus(cmd.patch || {}) };
        case "addStatsBonus":
          return { ok: true, stats: addStatsBonus(cmd.patch || {}) };
        default:
          throw new Error(`未知指令类型：${type}`);
      }
    }
  
    // ---------- 快照 / 面板 ----------
    function getStatus() {
      return { health: state.health, score: state.score };
    }
  
    function snapshot() {
      state.alive = state.health > 0 && state.position !== null;
      return {
        name: state.name,
        max_health: state.max_health,
        health: state.health,
        max_mana: state.max_mana,
        mana: state.mana,
        score: state.score,
        enemy: false,
        bound: state.bound,
        alive: state.alive,
        position: state.position ? { ...state.position } : null,
        turn_action: state.turn_action ? { name: state.turn_action.name, args: { ...state.turn_action.args } } : null,
        abilities: getAbilities(true),
        effects: getEffects(),
        status: getStatus()
      };
    }
  
    function getPanelModel() {
      return {
        unit: snapshot(),
        stats: getStats(),
        slots: listSlots(),
        abilities: getAbilities(true),
        effects: getEffects(),
        enabled_slots: listSlots().filter((s) => s.enabled).map((s) => s.key)
      };
    }
  
    const api = {
      version: GM004_VERSION,
      snapshot,
      getStatus,
      getAbilities,
      getEffects,
      getStats,
      getPanelModel,
      listSlots,
      getSlot,
      enableSlot,
      disableSlot,
      bindSlot,
      unbindSlot,
      getSlotBinding,
      invokeSlot,
      registerAbility,
      removeAbility,
      addBuff,
      removeBuff,
      triggerBuff,
      chooseAction,
      useAbility,
      performTurn,
      dispatch,
      drainEvents,
      subscribe,
      setStatsBase,
      setStatsBonus,
      addStatsBonus
    };
    return api;
  }
  

  global.GM004Core = {
    BP_DENOMINATOR,
    GM004_VERSION,
    RULES,
    BASE_DEFAULTS,
    BONUS_DEFAULTS,
    DEFAULT_SLOTS,
    formatBasisPoints,
    formatMultiplier,
    createPlayerCharacter
  };
})(typeof window !== "undefined" ? window : globalThis);
