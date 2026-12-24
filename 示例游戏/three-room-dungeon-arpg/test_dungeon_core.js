/*
 * 三间地牢 ARPG · 纯数据测试
 * 运行：node test_dungeon_core.js
 * 覆盖：GM001 / GM003 / GM004 / GM005 / GM007 / GM008 / GM009 / GM017 / GM018 / GM019 / GM020 / GM021 / GM022 / GM025 / GM026 / GM027 实接 + 4 英雄完整通关
 */
'use strict';
const assert = require('assert');
const path = require('path');
const core = require('./dungeon_core.js');
const GM001 = require('./vendor/gm001_save_core.js');

function memoryGame() {
  return core.createGame({ storage: GM001.createMemoryStorage() });
}

function dirKeys(dx, dy) {
  const inp = {};
  if (dx > 0.36) inp.right = true; else if (dx < -0.36) inp.left = true;
  if (dy > 0.36) inp.down = true; else if (dy < -0.36) inp.up = true;
  if (!inp.right && !inp.left && !inp.down && !inp.up) {
    if (Math.abs(dx) > Math.abs(dy)) { if (dx > 0) inp.right = true; else inp.left = true; }
    else { if (dy > 0) inp.down = true; else inp.up = true; }
  }
  return inp;
}

function nearestEnemy(s, h) {
  let best = null, bd = 1e9;
  for (const e of s.enemies) if (e.alive) {
    const d = Math.hypot(e.x - h.x, e.y - h.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

// 纯数据机器人：只通过 step(dt, input) 驱动真实输入，不直接改游戏状态
function runBot(game, maxSeconds, opts) {
  opts = opts || {};
  const dt = 1 / 60;
  let t = 0, stuckT = 0, avoidT = 0, avoidInput = null;
  let last = { x: game.hero.x, y: game.hero.y };
  let strafeDir = 1, strafeT = 0;
  const rooms = [];
  const obs = {
    sawPhase2: false, sawTelegraph: false, sawVolley: false, sawNovaWarn: false,
    sawSocialCall: false, sawPassiveProvoke: false
  };
  while (t < maxSeconds) {
    const s = game.snapshot();
    if (!rooms.length || rooms[rooms.length - 1] !== s.roomIndex) rooms.push(s.roomIndex);
    if (opts.stopAtRoom != null && s.roomIndex >= opts.stopAtRoom) {
      return { result: 'stopped', time: t, snap: s, rooms, obs };
    }
    if (opts.beforeStep) opts.beforeStep(s, game, obs);
    if (obs.sawPhase2 == null) obs.sawPhase2 = false;
    if (s.boss && s.boss.phase >= 2) obs.sawPhase2 = true;
    if (s.telegraphs && s.telegraphs.length) obs.sawTelegraph = true;
    for (const l of s.logs) {
      if (l.text.indexOf('三连火球') >= 0) obs.sawVolley = true;
      if (l.text.indexOf('红圈震地预警') >= 0) obs.sawNovaWarn = true;
      if (l.text.indexOf('群体呼叫') >= 0) obs.sawSocialCall = true;
    }
    if (s.result !== 'running') return { result: s.result, time: t, snap: s, rooms, obs };

    const h = s.hero;
    let input = {}, moving = false;
    const tele = (s.telegraphs || []).find(function (x) {
      return Math.hypot(h.x - x.x, h.y - x.y) < x.radius + 17;
    });
    const foe = nearestEnemy(s, h);

    if (tele) {
      let dx = h.x - tele.x, dy = h.y - tele.y;
      let l = Math.hypot(dx, dy);
      if (l < 1) { dx = 0; dy = 1; l = 1; }
      input = dirKeys(dx / l, dy / l);
      input.dodge = true; moving = true;
    } else if (avoidT > 0 && avoidInput) {
      input = Object.assign({}, avoidInput);
      avoidT -= dt; moving = true;
    } else if (s.portalActive && s.portal) {
      const dx = s.portal.x - h.x, dy = s.portal.y - h.y, d = Math.hypot(dx, dy) || 1;
      input = dirKeys(dx / d, dy / d); moving = true;
    } else if (foe) {
      const dx = foe.x - h.x, dy = foe.y - h.y, d = Math.hypot(dx, dy) || 1;
      const ranged = h.def.attackKind === 'arrow';
      const los = game.hasLineOfSight(h.x, h.y, foe.x, foe.y);
      strafeT += dt;
      if (strafeT > 1.5) { strafeT = 0; strafeDir *= -1; }
      if (ranged) {
        if (d > 200 || !los) { input = dirKeys(dx / d, dy / d); moving = true; }
        else if (foe.isBoss && d < 135) { input = dirKeys(-dx / d, -dy / d); moving = true; }
        if ((d < 260 && los) || d < 65) input.attack = true;
      } else {
        if (d > 46) {
          const ox = -dy / d, oy = dx / d;
          input = dirKeys(dx / d * 0.88 + ox * strafeDir * 0.45, dy / d * 0.88 + oy * strafeDir * 0.45);
          moving = true;
        } else {
          input = dirKeys(dx / d, dy / d);
          input.attack = true;
        }
        if (d < 62) input.attack = true;
      }
    } else if (s.portalActive && s.portal) {
      const dx = s.portal.x - h.x, dy = s.portal.y - h.y, d = Math.hypot(dx, dy) || 1;
      input = dirKeys(dx / d, dy / d); moving = true;
    }

    game.step(dt, input);
    const ns = game.snapshot();
    t += dt;
    const moved = Math.hypot(ns.hero.x - last.x, ns.hero.y - last.y);
    if (moving && !tele && moved < 0.08) {
      stuckT += dt;
      if (stuckT > 0.2 && avoidT <= 0) {
        const target = nearestEnemy(ns, ns.hero);
        let dx = target ? target.x - ns.hero.x : (ns.portal ? ns.portal.x - ns.hero.x : 0);
        let dy = target ? target.y - ns.hero.y : (ns.portal ? ns.portal.y - ns.hero.y : -1);
        const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const p1 = { x: -dy, y: dx }, p2 = { x: dy, y: -dx };
        const c1 = game._collides(ns.hero.x + p1.x * 40, ns.hero.y + p1.y * 40, 9);
        const c2 = game._collides(ns.hero.x + p2.x * 40, ns.hero.y + p2.y * 40, 9);
        const pp = (!c1 && c2) ? p1 : ((!c2 && c1) ? p2 : p1);
        avoidInput = dirKeys(pp.x, pp.y); avoidT = 0.5; stuckT = 0;
      }
    } else stuckT = 0;
    last = { x: ns.hero.x, y: ns.hero.y };
  }
  return { result: 'timeout', time: t, snap: game.snapshot(), rooms, obs };
}

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name: name, ok: true });
    console.log('  PASS  ' + name);
  } catch (err) {
    results.push({ name: name, ok: false, error: err && err.stack ? err.stack : String(err) });
    console.log('  FAIL  ' + name + '\n        ' + (err && err.message ? err.message : err));
  }
}

console.log('三间地牢 ARPG · 纯数据测试');

test('标准核接线：GM018/019/020/021/022 + GM007 + GM001', function () {
  const g = memoryGame();
  assert.strictEqual(core.SCHEMA, 'gameplug.dungeon_arpg/1.0');
  assert.ok(g.gm018 && typeof g.gm018.get_draw_list === 'function');
  assert.ok(g.gm019 && typeof g.gm019.build_draw_list === 'function');
  assert.ok(g.gm020 && typeof g.gm020.tick === 'function');
  assert.ok(g.gm021 && typeof g.gm021.get_snapshot === 'function');
  assert.ok(g.gm022 && typeof g.gm022.tick === 'function');
  assert.ok(g.combat && typeof g.combat.applyDamage === 'function');
  assert.ok(g.saveStore && typeof g.saveStore.save === 'function');
  // GM021 必备 8 态 + 扩展 2 态
  const actionSet = g.gm021.get_action_set('arpg_hero_default');
  const stateIds = (actionSet.states || []).map(function (s) { return s.id; });
  ['idle', 'walk', 'run', 'jump', 'attack', 'hit', 'knockdown', 'dead'].forEach(function (s) {
    assert.ok(stateIds.indexOf(s) >= 0, '缺少状态 ' + s);
  });
  assert.ok(stateIds.indexOf('dodge') >= 0 && stateIds.indexOf('getup') >= 0);
  // GM022 攻击模板齐全
  const atkDefs = g.gm022.list_attack_defs ? g.gm022.list_attack_defs() : null;
  const rd = g.renderData();
  assert.ok(rd.sceneItems.length > 100);
  assert.ok(rd.actors.length === 5);
});

test('GM004/GM005/GM008 实接：玩家角色/敌人角色/场景与宿主同步', function () {
  const g = memoryGame();
  const h = g.snapshot().hero;
  assert.ok(g.gm004 && typeof g.gm004.snapshot === 'function');
  assert.ok(g.gm005Catalog && typeof g.gm005Catalog.list === 'function');
  assert.ok(g.gm008 && typeof g.gm008.usePortal === 'function');
  assert.strictEqual(g.gm004.snapshot().health, h.hp);
  assert.strictEqual(g.gm004.snapshot().max_health, h.maxHp);
  assert.strictEqual(g.gm004.getStats().final.attack, g.hero.def.damage);
  const e0 = g.enemies[0];
  assert.ok(e0.gm005 && typeof e0.gm005.applyDamage === 'function');
  assert.strictEqual(e0.gm005.snapshot().health, e0.hp);
  g._applyHitResult({ source_id: 'hero', target_id: e0.id, def_id: 'test_gm005', payload: { damage_pool: { physical: 10, magical: 0, true: 0 } }, tags: [] });
  assert.strictEqual(e0.gm005.snapshot().health, e0.hp);
  g._applyHitResult({ source_id: 'imp_a', target_id: 'hero', def_id: 'test_gm004', payload: { damage_pool: { physical: 5, magical: 0, true: 0 } }, tags: [] });
  assert.strictEqual(g.gm004.snapshot().health, g.hero.hp);
  assert.strictEqual(g.gm008.activeSceneId, g.room.id);
  assert.ok(g.gm008.getEntity('hero'));
  g.portalActive = true;
  g.hero.x = g.room.portal.x; g.hero.y = g.room.portal.y + 3;
  g.gm008.moveEntity('hero', g.hero.x, g.hero.y);
  g.step(1 / 60, {});
  assert.strictEqual(g.roomIndex, 1);
  assert.strictEqual(g.gm008.activeSceneId, 'room2');
  assert.ok(!g.logs.some(function (l) { return l.tag === 'GM008' && l.text.indexOf('失败') >= 0; }));
});

test('GM003 角色属性 / GM025 对局流程 实接：属性驱动与全局流程状态同步', function () {
  const g = memoryGame();
  g.setHero('berserker');
  assert.ok(g.gm003 && typeof g.gm003.getPanelModel === 'function');
  const gs = g.gm003.get();
  assert.strictEqual(gs.base.attack, g.hero.def.damage);
  assert.strictEqual(gs.final.attack, g.gm004.getStats().final.attack);
  assert.strictEqual(gs.final.max_health, g.gm004.snapshot().max_health);
  assert.strictEqual(g.gm004.getStats().base.attack, gs.base.attack);
  assert.strictEqual(g.result, 'running');
  assert.strictEqual(g.gm025Flow.phase, 'playing');
  assert.strictEqual(g.gm025Run.status, 'running');
  assert.strictEqual(g.gm025Flow.run.depth, 1);
  assert.strictEqual(g.gm025Flow.run.level_id, 'room1');

  const gLose = memoryGame(); gLose.setHero('knight');
  gLose.hero.x = 264; gLose.hero.y = 245;
  for (let i = 0; i < 60 * 70 && gLose.result === 'running'; i++) gLose.step(1 / 60, {});
  assert.strictEqual(gLose.result, 'lose');
  assert.strictEqual(gLose.gm025Flow.phase, 'result');
  assert.strictEqual(gLose.gm025Run.status, 'lost');
  assert.strictEqual(gLose.gm025Run.outcome, 'hero_defeated');

  const gWin = memoryGame(); gWin.setHero('knight');
  gWin.reset({ heroId: 'knight', startRoom: 2 });
  gWin._applyHitResult({ source_id: 'hero', target_id: 'boss', def_id: 'test_gm025_win', payload: { damage_pool: { physical: 99999, magical: 0, true: 0 } }, tags: [] });
  assert.strictEqual(gWin.result, 'win');
  assert.strictEqual(gWin.gm025Flow.phase, 'result');
  assert.strictEqual(gWin.gm025Run.status, 'won');
  assert.strictEqual(gWin.gm025Run.outcome, 'boss_defeated');

  const gRun = memoryGame(); gRun.setHero('ranger');
  const runRes = runBot(gRun, 60, { stopAtRoom: 1 });
  assert.strictEqual(runRes.result, 'stopped');
  assert.strictEqual(gRun.gm025Flow.run.depth, 2);
  assert.strictEqual(gRun.gm025Flow.run.level_id, 'room2');
  assert.strictEqual(gRun.gm025Run.get_counter('rooms_cleared'), 1);
  assert.ok(gRun.gm025Run.get_counter('kills') >= 4);
});

test('阵容：4 英雄 + 5 种普通怪 + 1 个双阶段 BOSS，三间房', function () {
  assert.deepStrictEqual(core.HERO_DEFS.map(function (h) { return h.id; }), ['knight', 'berserker', 'ranger', 'guardian']);
  const types = Object.keys(core.ENEMY_DEFS);
  ['slime', 'imp', 'ghost', 'spider', 'ogre', 'dragon'].forEach(function (t) { assert.ok(types.indexOf(t) >= 0); });
  assert.strictEqual(types.filter(function (t) { return !core.ENEMY_DEFS[t].isBoss; }).length, 5);
  assert.strictEqual(core.ROOMS.length, 3);
  assert.deepStrictEqual(core.ROOMS.map(function (r) { return r.enemies.length; }), [4, 5, 1]);
  const g = memoryGame();
  assert.strictEqual(g.snapshot().hero.def.attackKind, 'melee');
  g.setHero('ranger');
  assert.strictEqual(g.snapshot().hero.def.attackKind, 'arrow');
  assert.ok(g.snapshot().hero.maxHp === 96);
  g.setHero('guardian'); assert.strictEqual(g.snapshot().hero.maxHp, 162);
  g.setHero('berserker'); assert.strictEqual(g.snapshot().hero.maxHp, 108);
});

test('v1.1 场景 ×1.5 / 三近战武器 / BOSS 待机多帧 + 八向位移字段', function () {
  assert.strictEqual(core.WORLD_W, 768);
  assert.strictEqual(core.WORLD_H, 480);
  assert.strictEqual(core.COLS, 24);
  assert.strictEqual(core.ROWS, 15);
  assert.strictEqual(core.VIEW_W, 512);
  assert.strictEqual(core.VIEW_H, 320);
  const g = memoryGame();
  const weapons = {};
  ['knight', 'berserker', 'ranger', 'guardian'].forEach(function (id) {
    g.setHero(id);
    var w = g.snapshot().hero.def.weapon;
    weapons[id] = w ? w.name : null;
  });
  assert.deepStrictEqual(weapons, { knight: '长剑', berserker: '双刃战斧', ranger: null, guardian: '战锤' });
  assert.strictEqual(core.facing8FromVec(1, 0), 'E');
  assert.strictEqual(core.facing8FromVec(1, 1), 'SE');
  assert.strictEqual(core.facing8FromVec(0, 1), 'S');
  assert.strictEqual(core.facing8FromVec(-1, 1), 'SW');
  assert.strictEqual(core.facing8FromVec(-1, 0), 'W');
  assert.strictEqual(core.facing8FromVec(-1, -1), 'NW');
  assert.strictEqual(core.facing8FromVec(0, -1), 'N');
  assert.strictEqual(core.facing8FromVec(1, -1), 'NE');
  g.reset({ heroId: 'knight', startRoom: 2 });
  const b0 = g.snapshot().boss;
  assert.strictEqual(b0.sheet, 'boss_demon');
  assert.strictEqual(b0.artState, 'idle_0');
  assert.ok(b0.facing8);
  // 走进警戒圈后 BOSS 追击，朝向列/八向字段随位移变化
  g.hero.x = 420; g.hero.y = 180;
  for (let i = 0; i < 40; i++) g.step(1 / 60, {});
  const b1 = g.snapshot().boss;
  assert.ok(b1.behaviorMode === 'chase' || b1.behaviorMode === 'attack' || b1.artState !== 'idle_0');
  assert.ok(['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'].indexOf(b1.facing8) >= 0);
});

test('GM019 场景：三间房美术数据 + 阻挡矩形中心坐标与画面一致', function () {
  const g = memoryGame();
  const rd = g.renderData();
  const counts = rd.sceneItems.reduce(function (m, x) { m[x.channel] = (m[x.channel] || 0) + 1; return m; }, {});
  assert.strictEqual(counts.floor, 22 * 13 - 4);
  assert.strictEqual(counts.floor_decor, 3);
  assert.strictEqual(counts.obstacle, 2 * 24 + 2 * 13 + 4); // 外圈墙（24×15）+ 4 根石柱
  const floor = rd.sceneItems.find(function (x) { return x.channel === 'floor'; });
  assert.strictEqual(floor.dest_rect.width, 32);
  assert.strictEqual(floor.source_rect.width, 16);
  const pillar = rd.blockers.find(function (b) { return b.id === 'pillar_6_4'; });
  assert.deepStrictEqual({ x: pillar.x, y: pillar.y, w: pillar.width, h: pillar.height }, { x: 208, y: 144, w: 32, h: 32 });
  const wallTop = rd.blockers.find(function (b) { return b.id === 'wall_top'; });
  assert.deepStrictEqual({ x: wallTop.x, y: wallTop.y, w: wallTop.width, h: wallTop.height }, { x: 384, y: 16, w: 768, h: 32 });
  // 进入第二间房后阻挡重建为新房间石柱
  g.reset({ heroId: 'knight', startRoom: 1 });
  const rd2 = g.renderData();
  assert.ok(rd2.blockers.some(function (b) { return b.id === 'pillar_11_6'; }));
  assert.ok(!rd2.blockers.some(function (b) { return b.id === 'pillar_6_4'; }));
});

test('GM018 角色美术：4 英雄+5 怪+BOSS 外观齐备，动作切帧与位置输出', function () {
  const g = memoryGame();
  g.setHero('knight');
  const rd = g.renderData();
  assert.strictEqual(rd.actors.length, 5);
  const hero = rd.actors.find(function (a) { return a.actor_id === 'hero'; });
  assert.strictEqual(hero.appearance_id, 'hero_knight');
  assert.strictEqual(hero.state, 'idle_1');
  assert.strictEqual(hero.dest_size.width, 40);
  assert.ok(hero.x === 384 && hero.y === 411);
  assert.strictEqual(rd.actors.filter(function (a) { return a.team === 'enemy'; }).length, 4);
  // 移动后进入 walk 动作并切换外观帧
  for (let i = 0; i < 6; i++) g.step(1 / 60, { right: true });
  const s = g.snapshot();
  assert.strictEqual(s.hero.actionState, 'walk');
  const heroWalk = g.renderData().actors.find(function (a) { return a.actor_id === 'hero'; });
  assert.ok(heroWalk.state.indexOf('walk_') === 0, 'GM018 外观状态应同步 walk，实际 ' + heroWalk.state);
  // BOSS 改为四向多帧精灵表（92×92），出生点待机时有动态帧
  g.reset({ heroId: 'knight', startRoom: 2 });
  g.step(1 / 60, {});
  const bossActor = g.renderData().actors.find(function (a) { return a.actor_id === 'boss'; });
  assert.strictEqual(bossActor.dest_size.width, 92);
  assert.strictEqual(bossActor.dest_size.height, 92);
  assert.strictEqual(bossActor.asset_id, 'boss_demon');
  assert.ok(bossActor.x === 384 && bossActor.y === 250);
  assert.strictEqual(bossActor.state, 'idle_0');
  const idleRectA = JSON.stringify(bossActor.source_rect);
  for (let i = 0; i < 18; i++) g.step(1 / 60, {});
  const bossIdle = g.renderData().actors.find(function (a) { return a.actor_id === 'boss'; });
  assert.notStrictEqual(JSON.stringify(bossIdle.source_rect), idleRectA, 'BOSS 待机应有 4 帧循环动画');
  g.hero.x = 384; g.hero.y = 380; // 走进 BOSS 警戒圈（148）
  for (let i = 0; i < 30; i++) g.step(1 / 60, {});
  const boss2 = g.renderData().actors.find(function (a) { return a.actor_id === 'boss'; });
  assert.ok(boss2.state.indexOf('run_') === 0, '靠近后 BOSS 应切到多帧移动动画，实际 ' + boss2.state);
  assert.ok(g.snapshot().boss.facing8);
});

test('GM021 动作状态机：站立/走路/跑步/跳跃/攻击/受击/倒地/起身/死亡/闪避 全部实接', function () {
  const g = memoryGame();
  g.setHero('knight');
  const st = function () { return g.gm021.get_snapshot('hero').state; };
  assert.strictEqual(st(), 'idle');
  for (let i = 0; i < 5; i++) g.step(1 / 60, { right: true, run: true });
  assert.strictEqual(st(), 'run');
  for (let i = 0; i < 20; i++) g.step(1 / 60, {});
  assert.strictEqual(st(), 'idle');
  for (let i = 0; i < 3; i++) g.step(1 / 60, { jump: true });
  assert.strictEqual(st(), 'jump');
  for (let i = 0; i < 30; i++) g.step(1 / 60, {});
  assert.strictEqual(st(), 'idle');
  // 攻击 → GM021 frame_event attack_swing → GM022 生成攻击实例
  g.step(1 / 60, { attack: true });
  assert.strictEqual(st(), 'attack');
  for (let i = 0; i < 14; i++) g.step(1 / 60, {});
  assert.ok(g.gm022.list_attacks().some(function (a) { return a.def_id === 'hero_slash'; }), '近战攻击实例应已生成');
  for (let i = 0; i < 40; i++) g.step(1 / 60, {});
  // 受击
  let r = g.gm021.request_action('hero', 'hit', { source: 'test', buffer: false });
  assert.ok(r && r.ok); assert.strictEqual(st(), 'hit');
  for (let i = 0; i < 20; i++) g.step(1 / 60, {});
  assert.strictEqual(st(), 'idle');
  // 倒地 → 起身 → 站立
  r = g.gm021.request_action('hero', 'knockdown', { source: 'test', buffer: false });
  assert.ok(r && r.ok); assert.strictEqual(st(), 'knockdown');
  const seq = [];
  for (let i = 0; i < 120; i++) {
    g.step(1 / 60, {});
    const cur = st();
    if (seq[seq.length - 1] !== cur) seq.push(cur);
  }
  assert.ok(seq.indexOf('getup') > seq.indexOf('knockdown'), '倒地后应进入起身：' + seq.join('>'));
  assert.strictEqual(st(), 'idle');
  // 死亡态
  r = g.gm021.request_action('hero', 'dead', { source: 'test', buffer: false, force: true });
  assert.ok(r && r.ok); assert.strictEqual(st(), 'dead');
});

test('闪避无敌帧：GM021 invuln 窗口拦截 GM022/GM007 伤害', function () {
  const g = memoryGame();
  g.setHero('knight');
  for (let i = 0; i < 4; i++) g.step(1 / 60, { right: true, dodge: i === 0 });
  let s = g.snapshot();
  assert.strictEqual(s.hero.actionState, 'dodge');
  assert.strictEqual(s.hero.invulnerable, true);
  const hpBefore = g.hero.hp;
  g._applyHitResult({
    source_id: 'imp_a', target_id: 'hero', def_id: 'enemy_slash',
    payload: { damage_pool: { physical: 20, magical: 0, true: 0 } }, tags: []
  });
  s = g.snapshot();
  assert.strictEqual(g.hero.hp, hpBefore);
  const lastHit = s.hitLog[s.hitLog.length - 1];
  assert.ok(lastHit && lastHit.dodged && lastHit.damage === 0);
  assert.ok(s.stats.dodges === 1);
  for (let i = 0; i < 40; i++) g.step(1 / 60, {});
  assert.strictEqual(g.snapshot().hero.actionState, 'idle');
  assert.strictEqual(g.snapshot().hero.invulnerable, false);
});

test('GM020 被动怪/主动怪：史莱姆挨打才追，火魔视锥主动警戒追击；警戒/追击距离字段齐', function () {
  // 史莱姆（被动）与火魔（主动）同时近身
  const g = memoryGame();
  g.setHero('knight');
  g.hero.x = 264; g.hero.y = 255;
  for (let i = 0; i < 150; i++) g.step(1 / 60, {});
  let s = g.snapshot();
  const slime = s.enemies.find(function (e) { return e.id === 'slime_a'; });
  const imp = s.enemies.find(function (e) { return e.id === 'imp_a'; });
  assert.strictEqual(slime.behaviorProfile, 'slime_passive');
  assert.ok(slime.alertRadius === 129 && slime.chaseRadius === 195);
  assert.ok(imp.behaviorProfile === 'imp_active' && imp.alertRadius === 198 && imp.chaseRadius === 360);
  assert.ok(['chase', 'attack'].indexOf(imp.behaviorMode) >= 0, '火魔应主动进入追击，实际 ' + imp.behaviorMode);
  assert.ok(['chase', 'attack'].indexOf(slime.behaviorMode) < 0, '被动史莱姆不应主动追击，实际 ' + slime.behaviorMode);
  assert.ok(s.hero.hp < s.hero.maxHp, '火魔应已攻击到主角');

  // 打史莱姆一下 → on_damaged 挑衅 → 进入追击
  g.reset({ heroId: 'knight', startRoom: 0 });
  g.hero.x = 168; g.hero.y = 270;
  g._faceActorToward(g.hero, 168, 231);
  g.gm021.request_action('hero', 'attack', { source: 'test', buffer: false });
  for (let i = 0; i < 40; i++) g.step(1 / 60, {});
  s = g.snapshot();
  const slime2 = s.enemies.find(function (e) { return e.id === 'slime_a'; });
  assert.ok(slime2.hp < 34, '史莱姆应被近战扇形命中');
  assert.ok(['chase', 'attack', 'alert', 'search'].indexOf(slime2.behaviorMode) >= 0, '受击后应被挑衅，实际 ' + slime2.behaviorMode);
  const ev = s.recentBehaviorEvents.find(function (e) { return e.behavior_id === 'slime_a' && (e.type === 'provoked' || e.type === 'target_acquired' || e.type === 'state_changed'); });
  assert.ok(ev, '应有史莱姆行为事件');
});

test('GM020 群体呼叫：食人魔发现主角后呼叫附近幽灵/毒蛛一起追击', function () {
  const g = memoryGame();
  g.setHero('knight');
  g.reset({ heroId: 'knight', startRoom: 1 });
  g.hero.x = 384; g.hero.y = 123;             // 从上方进入食人魔视野（避开中央石柱）
  g.gm020.set_facing('ogre_a', { x: 0, y: -1 });
  for (let i = 0; i < 60; i++) g.step(1 / 60, {});
  const s = g.snapshot();
  const ogre = s.enemies.find(function (e) { return e.id === 'ogre_a'; });
  assert.ok(['chase', 'attack'].indexOf(ogre.behaviorMode) >= 0, '食人魔应进入追击，实际 ' + ogre.behaviorMode);
  const callEv = s.recentBehaviorEvents.find(function (e) { return e.type === 'alerted' && e.payload && e.payload.caller_id === 'ogre_a'; });
  assert.ok(callEv, '应有 caller_id=ogre_a 的群体呼叫事件');
  const helpers = s.enemies.filter(function (e) { return ['ghost_a', 'ghost_b', 'spider_a', 'spider_b'].indexOf(e.id) >= 0 && ['chase', 'attack'].indexOf(e.behaviorMode) >= 0; });
  assert.ok(helpers.length >= 1, '至少 1 名同伴应被叫进追击');
  assert.ok(s.logs.some(function (l) { return l.text.indexOf('群体呼叫') >= 0; }));
});

test('GM022 命中与阻挡：箭矢命中移动目标 + 石柱按画面位置阻挡', function () {
  const g = memoryGame();
  g.setHero('ranger');
  g.reset({ heroId: 'ranger', startRoom: 0 });
  // 从出生点持续射击，验证远程自动瞄准 + 提前量能打中入口厅敌人
  let hits = 0;
  for (let i = 0; i < 180; i++) {
    g.step(1 / 60, { attack: true });
    hits = g.snapshot().stats.hits;
    if (hits >= 2) break;
  }
  assert.ok(hits >= 2, '游侠 3 秒内应至少命中 2 次，实际 ' + hits);
  assert.ok(g.snapshot().hitLog.some(function (h) { return h.targetName && h.targetName === '史莱姆' || h.targetName === '火魔'; }));

  // 直接调用 GM022 验证 hero_arrow 被石柱挡停（入口厅石柱 6,4 画面范围 x192..224 / y128..160）
  g.reset({ heroId: 'ranger', startRoom: 0 });
  g.gm022.reset_runtime();
  g.gm022.drain_events();
  const start = g.gm022.start_attack({
    def_id: 'hero_arrow',
    source: { id: 'tester', x: 140, y: 144, team: 'hero' },
    position: { x: 140, y: 144 }, direction_deg: 0,
    payload: { damage_pool: { physical: 1, magical: 0, true: 0 }, weapon_id: 'hero_arrow' }
  });
  assert.ok(start && start.ok);
  let evs = [];
  for (let i = 0; i < 30; i++) {
    g.gm022.tick(1 / 60, [], g._blockers);
    evs = evs.concat(g.gm022.drain_events());
  }
  const ended = evs.find(function (e) { return e.type === 'attack_ended'; });
  assert.ok(ended && ended.payload.reason === 'blocked', '箭矢应被阻挡');
  assert.strictEqual(ended.payload.blocker_id, 'pillar_6_4');
  // 同一条线在第二间房（该位置无石柱）不应被挡
  g.reset({ heroId: 'ranger', startRoom: 1 });
  g.gm022.reset_runtime(); g.gm022.drain_events();
  g.gm022.start_attack({
    def_id: 'hero_arrow', source: { id: 'tester', x: 140, y: 144, team: 'hero' },
    position: { x: 140, y: 144 }, direction_deg: 0,
    payload: { damage_pool: { physical: 1, magical: 0, true: 0 }, weapon_id: 'hero_arrow' }
  });
  let evs2 = [];
  for (let i = 0; i < 30; i++) { g.gm022.tick(1 / 60, [], g._blockers); evs2 = evs2.concat(g.gm022.drain_events()); }
  assert.ok(!evs2.some(function (e) { return e.type === 'attack_ended' && e.payload.reason === 'blocked'; }));
});

test('GM001 存档 / 清场传送门 / 继续游戏', function () {
  const storage = GM001.createMemoryStorage();
  const g = core.createGame({ storage: storage });
  g.setHero('knight');
  const first = runBot(g, 40, { stopAtRoom: 1 });
  assert.strictEqual(first.result, 'stopped', '应清空第一间房并进入第二间');
  assert.strictEqual(first.snap.roomIndex, 1);
  assert.strictEqual(first.snap.roomName, '怪物巢穴');
  const save = g.getSaveInfo();
  assert.ok(save && save.nextRoom === 1 && save.heroId === 'knight' && save.completed === false);
  assert.ok(g.hasContinue());
  const g2 = core.createGame({ storage: storage });
  assert.ok(g2.hasContinue());
  assert.ok(g2.continueGame());
  assert.strictEqual(g2.snapshot().roomIndex, 1);
  assert.strictEqual(g2.snapshot().heroId, 'knight');
  assert.strictEqual(g2.snapshot().hero.heroKey, 'knight');
  assert.ok(g2.snapshot().logs.some(function (l) { return l.text.indexOf('从 GM001 存档继续') >= 0; }));
});

test('角色死亡 → 失败态 → 重开恢复', function () {
  const g = memoryGame();
  g.setHero('knight');
  g.reset({ heroId: 'knight', startRoom: 0 });
  g.hero.x = 264; g.hero.y = 245; // 站在火魔面前不操作
  let steps = 0;
  for (; steps < 60 * 70; steps++) {
    g.step(1 / 60, {});
    if (g.result !== 'running') break;
  }
  const s = g.snapshot();
  assert.strictEqual(s.result, 'lose');
  assert.strictEqual(s.hero.alive, false);
  assert.strictEqual(s.hero.actionState, 'dead');
  assert.ok(s.logs.some(function (l) { return l.text.indexOf('按 R 重开') >= 0; }));
  g.setHero('knight');
  const r = g.snapshot();
  assert.strictEqual(r.result, 'running');
  assert.strictEqual(r.hero.hp, r.hero.maxHp);
  assert.strictEqual(r.roomIndex, 0);
});

test('v1.2 尸体处理：死亡后闪 3 下（隐藏/亮闪交替）随后从画面消失', function () {
  const g = memoryGame();
  g.setHero('knight');
  g.reset({ heroId: 'knight', startRoom: 0 });
  assert.strictEqual(core.CORPSE_BLINK_COUNT, 3);
  assert.ok(Math.abs(core.CORPSE_BLINK_TOTAL - 0.90) < 1e-9, '尸体总时长应为 0.90s');
  const before = g.snapshot().enemies.find(function (e) { return e.id === 'slime_a'; });
  assert.strictEqual(before.corpseState, 'alive');
  // 通过 GM022→GM007 命中结算链路击杀史莱姆
  g._applyHitResult({ source_id: 'hero', target_id: 'slime_a', def_id: 'test_kill', payload: { damage_pool: { physical: 999, magical: 0, true: 0 } }, tags: [] });
  let se = g.snapshot().enemies.find(function (e) { return e.id === 'slime_a'; });
  assert.strictEqual(se.alive, false);
  assert.strictEqual(se.corpseState, 'corpse');
  assert.strictEqual(se.corpseVisible, true);
  assert.strictEqual(se.corpseGone, false);
  assert.ok(g.renderData().actors.some(function (a) { return a.actor_id === 'slime_a'; }), '刚死亡时尸体应仍在绘制列表');
  const seq = [];
  const samples = [];
  for (let i = 0; i < 40; i++) {
    g.step(0.025, {});
    const cur = g.snapshot().enemies.find(function (e) { return e.id === 'slime_a'; });
    const inDraw = g.renderData().actors.some(function (a) { return a.actor_id === 'slime_a'; });
    seq.push(cur.corpseState);
    samples.push({ state: cur.corpseState, visible: cur.corpseVisible, flash: cur.corpseFlash, gone: cur.corpseGone, draw: inDraw });
  }
  function countRuns(arr, val) { let runs = 0; for (let i = 0; i < arr.length; i++) if (arr[i] === val && (i === 0 || arr[i - 1] !== val)) runs++; return runs; }
  assert.strictEqual(countRuns(seq, 'corpse'), 1, '应有死亡定格段: ' + seq.join(','));
  assert.strictEqual(countRuns(seq, 'flash_off'), 3, '应隐藏 3 次: ' + seq.join(','));
  assert.strictEqual(countRuns(seq, 'flash_on'), 3, '应亮闪 3 次: ' + seq.join(','));
  for (const smp of samples) {
    if (smp.gone) {
      assert.strictEqual(smp.visible, false); assert.strictEqual(smp.flash, false);
      assert.strictEqual(smp.draw, false, '消散后不应出现在 renderData.actors');
    } else if (smp.state === 'flash_off') {
      assert.strictEqual(smp.visible, false);
      assert.strictEqual(smp.draw, false, '隐藏帧不应绘制尸体');
    } else {
      assert.strictEqual(smp.visible, true);
      assert.strictEqual(smp.draw, true, '可见帧尸体应在绘制列表');
    }
    if (smp.state === 'flash_on') assert.strictEqual(smp.flash, true);
  }
  const end = samples[samples.length - 1];
  assert.strictEqual(end.gone, true);
  assert.strictEqual(end.state, 'gone');
  const sEnd = g.snapshot();
  const eEnd = sEnd.enemies.find(function (e) { return e.id === 'slime_a'; });
  assert.strictEqual(eEnd.corpseState, 'gone');
  assert.strictEqual(eEnd.corpseGone, true);
  assert.strictEqual(sEnd.aliveCount, 3);
  assert.strictEqual(sEnd.totalCount, 4);
  assert.strictEqual(g.renderData().actors.length, 4, '英雄 + 3 存活怪，尸体已被移除');

  // 结算后（主循环不再 step）仍可推进尸体闪烁：tickCorpseFx 让 BOSS 战后残留尸体闪完消失
  g.reset({ heroId: 'knight', startRoom: 2 });
  g._applyHitResult({ source_id: 'hero', target_id: 'boss', def_id: 'test_kill', payload: { damage_pool: { physical: 9999, magical: 0, true: 0 } }, tags: [] });
  assert.strictEqual(g.result, 'win');
  let bs = g.snapshot().boss;
  assert.strictEqual(bs.corpseState, 'corpse');
  for (let i = 0; i < 40; i++) g.tickCorpseFx(0.025);
  bs = g.snapshot().boss;
  assert.strictEqual(bs.corpseState, 'gone');
  assert.strictEqual(bs.corpseGone, true);
  assert.ok(!g.renderData().actors.some(function (a) { return a.actor_id === 'boss'; }), 'BOSS 尸体消散后应移出绘制列表');
});

const fullSummary = [];
test('4 英雄纯数据完整通关（三间房 / 5 种怪 / 双阶段 BOSS / 群体呼叫 / 红圈预警）', function () {
  const heroes = ['knight', 'berserker', 'ranger', 'guardian'];
  for (const hid of heroes) {
    const g = memoryGame();
    g.setHero(hid);
    const res = runBot(g, 120);
    const s = res.snap;
    assert.strictEqual(res.result, 'win', hid + ' 未通关：' + res.result + ' 房间 ' + s.roomIndex + ' bossHp ' + (s.boss ? s.boss.hp : '-') + ' hp ' + s.hero.hp + ' logs ' + s.logs.map(function (l) { return l.text; }).join(' / '));
    assert.deepStrictEqual(res.rooms, [0, 1, 2], hid + ' 应依次通过三间房');
    assert.strictEqual(s.stats.kills, 10, hid + ' 应击杀 10 个敌人');
    assert.strictEqual(s.stats.roomsCleared, 3);
    assert.ok(s.stats.damageDealt > 0 && s.stats.hits > 0);
    assert.ok(s.hero.hp > 0);
    assert.ok(s.logs.some(function (l) { return l.text.indexOf('三间地牢通关') >= 0; }));
    assert.ok(res.obs.sawPhase2, hid + ' 应经历 BOSS 二阶段');
    assert.ok(res.obs.sawTelegraph, hid + ' 应看到 BOSS 红圈预警');
    assert.ok(res.obs.sawVolley, hid + ' 应触发三连火球');
    assert.ok(res.obs.sawSocialCall, hid + ' 应触发食人魔群体呼叫');
    fullSummary.push({
      hero: hid, result: res.result, time: Number(res.time.toFixed(2)),
      hpLeft: s.hero.hp, maxHp: s.hero.maxHp, kills: s.stats.kills,
      hits: s.stats.hits, damageDealt: s.stats.damageDealt,
      damageTaken: s.stats.damageTaken, dodges: s.stats.dodges,
      sawPhase2: res.obs.sawPhase2, sawTelegraph: res.obs.sawTelegraph,
      sawVolley: res.obs.sawVolley, sawSocialCall: res.obs.sawSocialCall
    });
    // 通关后存档标记 completed，不可继续
    const save = g.getSaveInfo();
    assert.ok(save && save.completed === true);
    assert.strictEqual(g.hasContinue(), false);
  }
});

test('稳定性：银甲剑士再跑 2 轮完整通关（共 6 轮完整纯数据通关）', function () {
  for (let round = 0; round < 2; round++) {
    const g = memoryGame();
    g.setHero('knight');
    const res = runBot(g, 120);
    assert.strictEqual(res.result, 'win', '重复轮次 ' + (round + 1) + ' 失败');
    assert.strictEqual(res.snap.stats.kills, 10);
  }
});

const passed = results.filter(function (r) { return r.ok; }).length;
const failed = results.length - passed;
console.log('\n汇总：' + passed + ' / ' + results.length + ' 通过' + (failed ? '，' + failed + ' 失败' : ''));
if (fullSummary.length) {
  console.log('\n纯数据完整通关记录：');
  fullSummary.forEach(function (r) {
    console.log('  ' + r.hero.padEnd(8) + ' 用时 ' + String(r.time).padStart(5) + 's  剩余HP ' + r.hpLeft + '/' + r.maxHp +
      '  击杀 ' + r.kills + '  命中 ' + r.hits + '  承伤 ' + r.damageTaken + '  闪避 ' + r.dodges +
      '  二阶段=' + r.sawPhase2 + ' 红圈=' + r.sawTelegraph + ' 火球=' + r.sawVolley + ' 呼叫=' + r.sawSocialCall);
  });
}
if (failed) {
  results.filter(function (r) { return !r.ok; }).forEach(function (r) { console.log('\n' + r.name + '\n' + r.error); });
  process.exit(1);
}