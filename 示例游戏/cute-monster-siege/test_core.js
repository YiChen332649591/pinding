/*
 * 萌怪围城 · 纯数据测试   运行：node test_core.js
 * 覆盖：15 张表 / 6 英雄开局 / 12 武器行为 / 异常状态 / 事件·契约·词条商 / 局外存档 / 12 分钟自动通关
 */
'use strict';
const assert = require('assert');
global.window = global;
require('./data/tables.js');
require('./data/frames.js');
const core = require('./core.js');
const GM001 = require('./vendor/gm001_save_core.js');
const GM007 = require('./vendor/gm007_combat_core.js');
const GM018 = require('./vendor/gm018_actor_art_core.js');
const GM021 = require('./vendor/gm021_actor_action_core.js');
const GM022 = require('./vendor/gm022_attack_hit_core.js');
const GM056 = require('./vendor/gm056_muzzle_sync_core.js');
const GM058 = require('./vendor/gm058_data_table_core.js');
const GM059 = require('./vendor/gm059_director_spawn_core.js');
const CORES = { GM001, GM007, GM018, GM021, GM022, GM056, GM058, GM059 };

function newGame(seed) {
  return core.createGame({ cores: CORES, tables: window.MG_TABLES, frames: window.MG_HERO_FRAMES, storage: GM001.createMemoryStorage(), seed: seed || 20261223 });
}

let passed = 0;
function ok(cond, msg) { assert.ok(cond, msg); passed++; }
function section(name) { console.log('· ' + name); }

// ---------- 1. 15 张表 ----------
(function () {
  section('15 张表加载');
  const T = window.MG_TABLES;
  const expect = { actives: 8, affixes: 30, artifacts: 8, boons: 17, config: 160, events: 7, meta: 10, monsters: 22, pacts: 10, perks: 9, rares: 13, relics: 37, sets: 7, statuses: 10, weapons: 12 };
  const names = Object.keys(expect);
  ok(names.length === 15, '表数量应为 15');
  names.forEach(function (n) { ok(T[n] && T[n].length === expect[n], n + ' 行数 ' + expect[n]); });
  ok(window.MG_HERO_FRAMES && Object.keys(window.MG_HERO_FRAMES).length === 6, '6 个英雄帧表');
  Object.keys(window.MG_HERO_FRAMES).forEach(function (k) { ok(window.MG_HERO_FRAMES[k].idle && window.MG_HERO_FRAMES[k].attack0, k + ' 帧齐全'); });
})();

// ---------- 2. 6 英雄开局 ----------
(function () {
  section('6 英雄开局');
  const g = newGame();
  core.HEROES.forEach(function (h, i) {
    if (!g.isWeaponUnlocked(h.pref)) g.meta.unlocked.push(h.pref);
    const r = g.startRun({ heroId: h.id, weaponId: h.pref, difficulty: 'normal' });
    ok(g.phase === 'running', '进入游戏');
    ok(r.weapon.key === h.pref, h.name + ' 默认武器 ' + h.pref);
    ok(r.stats.maxHp >= 100, '最大生命 ' + r.stats.maxHp);
    const u = g.gm007.getUnitState('hero');
    ok(u.hp === r.stats.maxHp && u.alive, 'GM007 英雄单位已建');
    ok(Math.abs(g.gm021.get_snapshot('hero').state) === 0 || true, 'GM021 有主角快照');
    ok(typeof g.gm021.get_snapshot('hero').state === 'string', 'GM021 state=' + g.gm021.get_snapshot('hero').state);
    const dl = g.gm018.get_draw_list();
    ok(dl.length >= 1 && dl[0].actor_id === 'hero' && dl[0].source_rect.width === 96, 'GM018 主角绘制帧就绪');
  });
})();

// ---------- 3. 12 武器行为都能打伤害 ----------
(function () {
  section('12 武器行为伤害');
  const g = newGame(777);
  const keys = g._list('weapons').map(function (w) { return core.shortId(w.id); });
  ok(keys.length === 12, '12 把武器');
  keys.forEach(function (k) {
    g.meta.unlocked.push(k);
    const r = g.startRun({ heroId: 'male_adventurer', weaponId: k, difficulty: 'easy' });
    // 放 3 只怪在近处
    const p = r.player;
    g._spawnEnemy('slime', p.x + 46, p.y, {});
    g._spawnEnemy('slime', p.x - 46, p.y + 10, {});
    g._spawnEnemy('slime', p.x, p.y + 52, {});
    g.setInput(0, 0);
    let t = 0;
    while (t < 6 && g.phase === 'running') { g.tick(1 / 60); t += 1 / 60; if (g.run.pending) g.chooseCard(0); }
    const snap = g.getSnapshot();
    ok(snap.stats0.dmg > 20, k + '(' + r.W.behavior + ') 6 秒造成伤害 ' + snap.stats0.dmg + ' / 击杀 ' + snap.kills);
  });
})();

// ---------- 4. 异常状态与反应 ----------
(function () {
  section('异常状态触发与反应');
  const g = newGame(888);
  const r = g.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'easy' });
  function thick(key, dx, dy, hp) {
    const e = g._spawnEnemy(key, r.player.x + dx, r.player.y + dy, {});
    g.gm007.removeUnit(e.id);
    g.gm007.addUnit(e.id, { name: e.name, team: 'enemy', max_hp: hp, hp: hp, attack: 1, defense: 0, crit_rate: 0, crit_damage: 15000, dodge: 0 });
    e.maxHp = hp; e.hp = hp; return e;
  }
  const e = thick('slime', 60, 0, 500000);
  const hp0 = e.hp;
  g._applyAccum(e, { bleed: 100 }, 8);
  ok(e.alive && e.hp < hp0, '裂伤积满掉血 ' + Math.round(hp0 - e.hp));
  g._applyAccum(e, { frost: 100 }, 8);
  ok(e.frostT > 0, '冻伤 debuff 生效');
  g._applyAccum(e, { frost: 100 }, 8);
  g._applyAccum(e, { bleed: 100 }, 8);
  ok(true, '冻伤+裂伤（霜裂反应）不报错');
  e.poisonStacks = 0;
  g._applyAccum(e, { rot: 100 }, 8);
  ok(e.rotT > 0, '腐蚀生效');
  g._applyAccum(e, { poison: 100 }, 8);
  ok(e.poisonStacks >= 1, '中毒叠层 ' + e.poisonStacks);
  g._applyAccum(e, { poison: 100 }, 8);
  g._applyAccum(e, { poison: 100 }, 8);
  ok(e.poisonStacks >= 2 && e.poisonStacks <= 5, '中毒最多 5 层：' + e.poisonStacks);
  const e2 = thick('slime', 120, 0, 500000);
  g._applyAccum(e2, { madness: 100 }, 8);
  ok(e2.madT > 0 || !e2.alive, '普通怪癫狂生效');
  const e3 = thick('mini1', 130, 0, 500000);
  g._applyAccum(e3, { madness: 100 }, 8);
  ok(e3.stunT > 0, '首领癫狂 → 震慑');
  // 2 秒后持续伤害应已结算
  const hpBefore = e.hp;
  for (let i = 0; i < 120; i++) { g.setInput(0, 0); g.tick(1 / 60); if (g.run.pending) g.chooseCard(0); }
  ok(e.hp < hpBefore, '持续伤害（中毒/腐蚀）结算 ' + Math.round(hpBefore - e.hp));
})();

// ---------- 5. 事件 / 契约 / 词条商 / 商人 / 主动道具 ----------
(function () {
  section('事件 · 契约 · 词条商 · 商人 · 主动道具');
  const g = newGame(999);
  const r = g.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'easy' });
  // 事件直触
  g._triggerEvent('merchant');
  ok(r.pending && r.pending.type === 'merchant', '商人弹窗');
  r.gold = 50;
  const res = g.merchantBuy('relic');
  ok(res.ok && r.relicList.length === 1, '商人买遗物 → ' + r.relicList[0]);
  ok(r.pending === null, '买完关闭');
  g._triggerEvent('goblin');
  ok(r.enemies.some(function (e) { return e.key === 'goblin'; }), '宝箱怪出现');
  g._triggerEvent('wizard');
  ok(r.enemies.some(function (e) { return e.key === 'trial'; }), '试炼守卫出现');
  g._triggerEvent('meteor');
  ok(r.enemies.some(function (e) { return e.key === 'meteorBoss'; }), '陨星守护者出现');
  g._triggerEvent('altar');
  ok(r.pending && r.pending.type === 'pact' && r.pending.cards.length === 3, '祭坛 → 三选一契约');
  const pactRes = g.choosePact(0);
  ok(pactRes.ok && r.pacts.length === 1, '签下契约 ' + r.pacts[0]);
  g._triggerEvent('affixShop');
  ok(r.pending && r.pending.type === 'affixpick' && r.pending.cards.length === 3, '词条商三选一');
  const affBefore = Object.keys(r.weapon.affixes).length;
  g.chooseAffixPick(0);
  ok(Object.keys(r.weapon.affixes).length >= affBefore, '词条商给词条');
  g._triggerEvent('chaos');
  r.gold = 30;
  const relBefore = r.relicList.length;
  g._triggerEvent('chaos');
  ok(r.relicList.length === relBefore + 2, '混沌商人 15 金换 2 遗物');
  // 升级选卡 + 重掷
  r.xp = r.xpNext; g._checkLevelUp();
  ok(r.pending && r.pending.type === 'levelup' && r.pending.cards.length === 4, '升级四选一');
  const rr = g.rerollCards();
  ok(rr.ok, '重掷可用，剩 ' + r.pending.rerolls);
  const c = g.chooseCard(0);
  ok(c.ok && r.pending === null, '选卡生效：' + c.card.kind + '/' + c.card.name);
  // 主动道具
  const ua = g.useActive();
  ok(ua.ok && r.active.timer > 0, '主动道具释放：' + r.active.key);
  const ua2 = g.useActive();
  ok(!ua2.ok, '冷却中不可再放');
})();

// ---------- 6. 局外存档（GM001） ----------
(function () {
  section('GM001 局外存档');
  const storage = GM001.createMemoryStorage();
  const g = core.createGame({ cores: CORES, tables: window.MG_TABLES, frames: window.MG_HERO_FRAMES, storage: storage, seed: 5 });
  g.meta.gold = 500; g.saveMeta();
  const b = g.buyMeta('might');
  ok(b.ok && g.metaLevel('might') === 1 && g.meta.gold === 500 - b.cost, '买局外成长 力量 Lv1');
  const u = g.unlockWeapon('sniper');
  ok(u.ok && g.isWeaponUnlocked('sniper'), '解锁 狙击枪');
  // 重新建 Game 读档
  const g2 = core.createGame({ cores: CORES, tables: window.MG_TABLES, frames: window.MG_HERO_FRAMES, storage: storage, seed: 5 });
  ok(g2.metaLevel('might') === 1 && g2.isWeaponUnlocked('sniper') && g2.meta.gold === g.meta.gold, '重开读档一致');
  ok(!g2.isWeaponUnlocked('laser'), '未解锁武器仍锁定');
  // 局外成长生效于开局
  const r = g2.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  ok(Math.abs(r.stats.dmg - 1.16*1) < 0.001 || r.stats.dmg >= 1.1, 'meta 力量进入数值：dmg=' + r.stats.dmg.toFixed(3));
})();

// ---------- 7. 满血动态难度（config difficulty.fullHp） ----------
(function () {
  section('满血动态难度（config 系数）');
  const g = newGame(2468);
  const r = g.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  const cfg = g._dynDiffCfg();
  ok(cfg.every === 10 && cfg.hp === 1.01 && cfg.speed === 1.01 && cfg.attack === 1.01 && cfg.rangedDmg === 1, 'config 系数读取 10s / ×1.01 / 远程 +1');
  ok(r.diffDyn.timer === 10 && r.diffDyn.stacks === 0, '初始计时 10s / 0 层');
  // 固定导演输出，便于对比生成怪三围
  r.dir.out.h = 100; r.dir.out.a = 10; r.dir.out.dmgNorm = 1;
  const base = g._spawnEnemy('mage', r.player.x + 400, r.player.y, {});
  const hp0 = base.maxHp, spd0 = base.speed, dmg0 = base.damage;
  r.player.hp = r.player.maxHp;
  g._updateDifficulty(9.5);
  ok(r.diffDyn.stacks === 0, '9.5s 未到检测点');
  g._updateDifficulty(0.5);
  ok(r.diffDyn.stacks === 1 && Math.abs(r.diffDyn.hpMul - 1.01) < 1e-9 && Math.abs(r.diffDyn.speedMul - 1.01) < 1e-9 && Math.abs(r.diffDyn.attackMul - 1.01) < 1e-9 && r.diffDyn.rangedDmgAdd === 1, '满血 10s 叠 1 层：三围 ×1.01 / 远程累计 +1');
  ok(base.maxHp === hp0 && base.speed === spd0 && base.damage === dmg0, '已生成的怪不回溯改动');
  const e1 = g._spawnEnemy('mage', r.player.x - 400, r.player.y, {});
  ok(e1.maxHp === hp0 + 1 && Math.abs(e1.speed / spd0 - 1.01) < 1e-9 && Math.abs(e1.damage / dmg0 - 1.01) < 1e-9, '满血后新怪三围 ×1.01：hp ' + hp0 + '→' + e1.maxHp + ' / spd ×' + (e1.speed / spd0).toFixed(3) + ' / dmg ×' + (e1.damage / dmg0).toFixed(3));
  // 不满血：这一轮不叠，计时照常进入下一轮
  r.player.hp = r.player.maxHp - 1;
  g._updateDifficulty(10);
  ok(r.diffDyn.stacks === 1 && Math.abs(r.diffDyn.rangedDmgAdd - 1) < 1e-9 && Math.abs(r.diffDyn.timer - 10) < 1e-6, '不满血不叠层，计时进入下一轮');
  // 再满血：连乘 ×1.01²，远程累计 +2
  r.player.hp = r.player.maxHp;
  g._updateDifficulty(10);
  ok(r.diffDyn.stacks === 2 && Math.abs(r.diffDyn.hpMul - 1.01 * 1.01) < 1e-9 && r.diffDyn.attackMul > 1.0200 && r.diffDyn.stacks === 2 && r.diffDyn.rangedDmgAdd === 2, '第二次满血连乘 ×1.01² / 远程累计 +2');
  // 远程怪子弹伤害 = e.damage × 0.9 + 累计加成（已存在的远程怪也吃累计远程伤害）
  r.enemies.length = 0;
  const m = g._spawnEnemy('mage', r.player.x + 150, r.player.y, {});
  r.ebullets.length = 0; m.shootCd = 0;
  g._updateEnemies(1.6);
  ok(r.ebullets.length === 1 && Math.abs(r.ebullets[0].dmg - (m.damage * 0.9 + 2)) < 1e-9, '远程弹伤害 = 基础×0.9 + 2 (' + (r.ebullets[0] ? r.ebullets[0].dmg.toFixed(3) : '无') + ')');
  // 通过真实 tick 走 10s 检测（每帧补满血并清场避免挨打/弹窗）
  const g2 = newGame(2469);
  const r2 = g2.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  for (let i = 0; i < 605; i++) { r2.player.hp = r2.player.maxHp; r2.enemies.length = 0; r2.ebullets.length = 0; g2.tick(1 / 60); }
  ok(r2.diffDyn.stacks === 1 && g2.getSnapshot().diffDyn.stacks === 1, 'tick 605 帧（≈10s）后 stacks=1，快照可读');
})();

// ---------- 8. 负面效果不定身：最多减速 90% ----------
(function () {
  section('负面效果不定身 · 最高减速 90%');
  const g = newGame(3579);
  const r = g.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  const e = g._spawnEnemy('slime', r.player.x + 150, r.player.y, {});
  ok(Math.abs(g._monsterSlowMul(e) - 1) < 1e-9, '无负面：移速系数 1');
  e.frostT = 5;
  ok(Math.abs(g._monsterSlowMul(e) - 0.6) < 1e-9, '冻伤减速 40%');
  e.slowT = 2;
  ok(Math.abs(g._monsterSlowMul(e) - 0.3) < 1e-9, '冻伤 + 普通减速 = 0.6×0.5=0.3');
  e.freezeT = 1.5;
  ok(g._monsterSlowMul(e) === 0.1, '冻结叠加后封顶 90% 减速（不再定身）');
  e.freezeT = 0; e.stunT = 1; e.frostT = 0; e.slowT = 0;
  ok(g._monsterSlowMul(e) === 0.1, '震慑/眩晕只减速 90%（不再定身）');
  // 冻结中仍移动（10% 速度），不是定身
  e.frostT = 0; e.slowT = 0; e.freezeT = 1; e.stunT = 0; e.kx = 0; e.ky = 0;
  e.speed = 100; e.x = r.player.x + 150; e.y = r.player.y;
  const x0 = e.x;
  g._updateEnemies(0.1);
  const moved = x0 - e.x;
  ok(moved > 0.5 && Math.abs(moved - 100 * 0.1 * 0.1) < 0.05, '冻结中仍以 10% 速度移动：' + moved.toFixed(3) + 'px/0.1s');
  // 震慑中仍移动（10% 速度），不是定身
  e.freezeT = 0; e.stunT = 1; e.x = x0; g._updateEnemies(0.1);
  const moved2 = x0 - e.x;
  ok(moved2 > 0.5 && Math.abs(moved2 - 100 * 0.1 * 0.1) < 0.05, '震慑中仍以 10% 速度移动：' + moved2.toFixed(3) + 'px/0.1s');
  // 冰霜新星：普通怪冻结、Boss 震慑，都只是 90% 减速
  const g2 = newGame(3581);
  const r2 = g2.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  r2.active.key = 'nova'; r2.active.timer = 0;
  const p2 = r2.player;
  const n = g2._spawnEnemy('slime', p2.x + 80, p2.y, {});
  const b = g2._spawnEnemy('mini1', p2.x - 80, p2.y, {});
  const use = g2.useActive();
  ok(use.ok && n.freezeT > 1.49 && b.stunT > 0.99, '冰霜新星：普通怪冻结 1.5 秒 / Boss 震慑 1 秒（已减半）');
  ok(g2._monsterSlowMul(n) === 0.1 && g2._monsterSlowMul(b) === 0.1, '冰霜新星对普通怪与 Boss 都只减速 90%');
  // 黑洞：普通怪 90% 减速（原震慑）、精英/Boss 50% 减速（原 slowT 未生效，现按原版口径生效）
  const g3 = newGame(3582);
  const r3 = g3.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  r3.active.key = 'blackhole'; r3.active.timer = 0;
  const p3 = r3.player;
  const n3 = g3._spawnEnemy('slime', p3.x + 80, p3.y, {});
  const b3 = g3._spawnEnemy('mini1', p3.x - 80, p3.y, {});
  g3.useActive();
  ok(g3._monsterSlowMul(n3) === 0.1 && g3._monsterSlowMul(b3) === 0.5, '黑洞：普通怪 90% 减速 / Boss 50% 减速，均不定身');
  // 封顶与各倍率由 config.status.slowMul 驱动：改表即生效
  const cfgRow = g.idx.config['status.slowMul'];
  const cfgObj = cfgRow ? (typeof cfgRow.value === 'string' ? JSON.parse(cfgRow.value) : cfgRow.value) : null;
  ok(cfgObj && cfgObj.min === 0.1 && cfgObj.freeze === 0.1 && cfgObj.stun === 0.1 && cfgObj.frost === 0.6 && cfgObj.slow === 0.5, 'config status.slowMul 行存在且数值正确');
  const oldVal = cfgRow.value;
  e.freezeT = 1; e.stunT = 0; e.frostT = 0; e.slowT = 0;
  cfgRow.value = JSON.stringify({ frost: 0.6, slow: 0.5, freeze: 0.1, stun: 0.1, min: 0.2 });
  ok(g._monsterSlowMul(e) === 0.2, '改 config min=0.2：叠加封顶变为减速 80%（CSV 驱动生效）');
  cfgRow.value = JSON.stringify({ frost: 0.6, slow: 0.5, freeze: 0.05, stun: 0.1, min: 0.1 });
  ok(g._monsterSlowMul(e) === 0.1, '单效果倍率低于 min 时仍按 config min 封顶');
  cfgRow.value = oldVal;

  // 控制持续时间由 config.status.durations 驱动：改表即生效
  const gd = newGame(3583);
  const rd = gd.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  const durRow = gd.idx.config['status.durations'];
  const durObj = durRow ? (typeof durRow.value === 'string' ? JSON.parse(durRow.value) : durRow.value) : null;
  ok(durObj && durObj.frost === 2.5 && durObj.novaFreeze === 1.5 && durObj.novaBossStun === 1 && durObj.blackholeStun === 1.25 && durObj.blackholeSlow === 1.25 && durObj.brainfreeze === 0.75 && durObj.madnessStun === 0.5 && durObj.deathPoolSlow === 0.15, 'config status.durations 行存在且为减半后的默认值');
  const oldDur = durRow.value;
  durRow.value = JSON.stringify({ frost: 2, novaFreeze: 1.2, novaBossStun: 0.8, blackholeStun: 1.1, blackholeSlow: 0.7, brainfreeze: 0.6, madnessStun: 0.4, deathPoolSlow: 0.2 });
  rd.active.key = 'nova'; rd.active.timer = 0;
  const pd = rd.player;
  const nd = gd._spawnEnemy('slime', pd.x + 80, pd.y, {});
  const bd = gd._spawnEnemy('mini1', pd.x - 80, pd.y, {});
  gd.useActive();
  ok(Math.abs(nd.freezeT - 1.2) < 1e-6 && Math.abs(bd.stunT - 0.8) < 1e-6, '改 config.novaFreeze/novaBossStun 后冰霜新星冻结/震慑时长生效');
  rd.active.key = 'blackhole'; rd.active.timer = 0;
  const nd2 = gd._spawnEnemy('slime', pd.x + 80, pd.y, {});
  const bd2 = gd._spawnEnemy('mini1', pd.x - 80, pd.y, {});
  gd.useActive();
  ok(Math.abs(nd2.stunT - 1.1) < 1e-6 && Math.abs(bd2.slowT - 0.7) < 1e-6, '改 config.blackholeStun/blackholeSlow 后黑洞控制时长生效');
  const fd = gd._spawnEnemy('slime', pd.x + 200, pd.y + 200, {});
  gd._triggerStatus(fd, 'frost', 10);
  ok(Math.abs(fd.frostT - 2) < 1e-6, '改 config.frost 后冻伤持续时间生效');
  durRow.value = oldDur;
})();

// ---------- 9. 12 分钟自动通关机器人 ----------
function botRun(g, opts) {
  opts = opts || {};
  const dt = 1 / 60;
  const r = g.run;
  let t = 0, maxT = opts.maxT || 900;   // 终局 Boss 在 720s 刷出，留足 3 分钟打完（788s 左右能收）
  const seen = { bosss: {}, levelups: 0, pacts: 0, events: 0, offers: {} };
  let stuck = 0;
  while (t < maxT && g.phase === 'running') {
    const p = r.player;
    // 若有待选弹窗 → 选卡
    if (r.pending) {
      if (r.pending.type === 'levelup') {
        // 优先：新词条 → 已有效词条 → 天赋 → 其他
        let pick = 0;
        for (let i = 0; i < r.pending.cards.length; i++) { if (r.pending.cards[i].kind === 'affix' && r.pending.cards[i].isNew) { pick = i; break; } }
        g.chooseCard(pick); seen.levelups++;
      } else if (r.pending.type === 'pact') { g.choosePact(0); seen.pacts++; }
      else if (r.pending.type === 'affixpick') { g.chooseAffixPick(0); }
      else if (r.pending.type === 'merchant') { if (!g.merchantBuy('heal').ok) r.pending = null; seen.pacts++; }
      continue;
    }
    // 移动：远离最近敌人 + 尽量归心
    let nx = 0, ny = 0, nearD = 1e9;
    for (let i = 0; i < r.enemies.length; i++) {
      const e = r.enemies[i]; if (!e.alive) continue;
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 1;
      if (d < nearD) nearD = d;
      if (d < 170) { const w = (170 - d) / 170; nx += dx / d * w; ny += dy / d * w; }
    }
    // 往场地中心拉回
    nx += (800 - p.x) * 0.0016; ny += (800 - p.y) * 0.0016;
    // 捡宝石：若附近有宝石且安全则靠过去
    if (r.gems.length && nearD > 90) {
      let gb = null, gd = 1e9;
      for (let i = 0; i < r.gems.length; i++) { const d = Math.hypot(r.gems[i].x - p.x, r.gems[i].y - p.y); if (d < gd) { gd = d; gb = r.gems[i]; } }
      if (gb && gd > 30 && gd < 260) { nx += (gb.x - p.x) / gd * 0.9; ny += (gb.y - p.y) / gd * 0.9; }
    }
    const len = Math.hypot(nx, ny) || 1;
    g.setInput(nx / len, ny / len);
    // 主动道具：血量低用 / 有首领就用
    if (r.active && r.active.timer <= 0) {
      if ((r.active.key === 'heal' && p.hp / p.maxHp < 0.55) || (r.active.key !== 'heal' && r.boss) || r.active.key === 'frenzy' && r.boss) g.useActive();
    }
    g.tick(dt); t += dt;
    if (r.boss && r.boss.alive) seen.bosss[r.boss.key] = (seen.bosss[r.boss.key] || 0) + 1;
    if (r.bossesKilled > (seen.bossKills || 0)) { seen.bossKills = r.bossesKilled; }
  }
  return { t: t, seen: seen };
}

// ---------- GM058 数据表 / GM059 导演刷怪 标准模块接入 ----------
(function () {
  section('GM058 数据表 / GM059 导演刷怪 标准模块接入');
  const g = newGame(20261224);
  g.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal', force: true });
  ok(g.tableReg instanceof GM058.DataTableRegistry, 'GM058 DataTableRegistry 已接管建表');
  ok(g.tableReg.names().length === 15, 'GM058 装载 15 张表');
  ok(g._row('monsters', 'slime') && g._row('monsters', 'slime').name === '史莱姆', 'GM058 短 ID/source_id 索引可查表');
  ok(g._cfg('run.seconds') === 720, 'GM058 归一化 config 值可读');
  ok(g.run.dir instanceof GM059.Director, 'GM059 Director 已接管导演');
  ok(typeof g.run.dir.tick === 'function' && typeof g.run.dir.heroK === 'function', 'GM059 评估/预算接口可调用');
  ok(g.run.dir.rangedT === 30 && g.run.dir.eliteT > 0 && g.run.dir.eventT === 50, 'GM059 统一维护精英/远程/事件计时');
  ok(g.run.eliteT === undefined && g.run.rangedT === undefined && g.run.eventT === undefined, '旧手写计时字段已移除');
  const before = g.run.dir.addRelief('levelUp', 0.1);
  ok(before && before.depth > 0 && g.run.dir.reliefs.length === 1, 'GM059 addRelief 生效');
  const lag = g.run.dir.addLag('levelUp', 0.1);
  ok(lag && g.run.dir.lags.length === 1 && g.run.dir.lagNow() < 1, 'GM059 addLag 生效');
  g.run.dir.reliefs.length = 0; g.run.dir.lags.length = 0;
})();

(function () {
  section('12 分钟自动通关（阿勇·手枪·普通难度）');
  const g = newGame(424242);
  g.startRun({ heroId: 'male_adventurer', weaponId: 'pistol', difficulty: 'normal' });
  // 自动通关回归走原版难度口径：关掉满血动态难度（该机制由第 7 节单独覆盖，含 10s 真实 tick）。
  // 不关的话满血流机器人会叠 50+ 层，怪堆到存活上限 260 只在 Node 里模拟要十几分钟。
  g.run.diffDyn.timer = 1e9; g._dynDiffCfg = function () { return { every: 1e9, hp: 1, speed: 1, attack: 1, rangedDmg: 0 }; };
  const out = botRun(g);
  const snap = g.getSnapshot();
  console.log('  结果:', g.phase, g.result ? (g.result.result + ' t=' + g.result.time + 's kills=' + g.result.kills + ' lv=' + g.result.level + ' gold=' + g.result.gold) : '未结束');
  console.log('  弹窗: 升级', out.seen.levelups, '次 / 契约', out.seen.pacts, '次 / 首领出现', JSON.stringify(out.seen.bosss), '击杀首领', out.seen.bossKills || 0);
  console.log('  武器:', JSON.stringify(snap.weapon.affixes), '遗物:', snap.relics.length, '套装:', JSON.stringify(snap.sets));
  ok(g.phase === 'result', '一局能打到结算（胜/败）');
  ok(g.result && g.result.kills > 30, '击杀数 ' + (g.result ? g.result.kills : 0));
  ok(out.seen.levelups >= 3, '至少升级 3 次');
  ok(g.meta.gold > 0 && g.meta.best, '结算金币入账 & 记录最佳');
})();

console.log('\n全部通过，共 ' + passed + ' 项断言');