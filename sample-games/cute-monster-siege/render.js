/* 《萌怪围城 · 卡通小镇广场》渲染与界面（render.js）
 * 依赖：vendor 的 5 个 GM 核心（浏览器全局）→ data/tables.js → data/frames.js → core.js → 本文件
 * 画面：Canvas 2D 画世界（卡通小镇广场 + GM018 帧动画），HUD / 弹窗 / 标题页 / 结算用 DOM。
 * 操作：WASD / 方向键移动，鼠标 / 触屏拖动摇杆移动，空格 / E 放主动道具，Esc / P 暂停。
 */
(function (global) {
  'use strict';
  var MG = global.MengguaiCore;
  var I18N = global.MGI18N || { lang: function () { return 'zh-CN'; }, t: function (k, v) { var s = k; if (v) Object.keys(v).forEach(function (q) { s = s.split('{' + q + '}').join(String(v[q])); }); return s; }, tr: function (s) { return s === null || s === undefined ? '' : String(s); }, trMods: function (s) { return s === null || s === undefined ? '' : String(s); } };
  function ui(key, vars) { return I18N.t(key, vars); }
  function tr(s) { return I18N.tr(s); }
  var WORLD = (MG && MG.WORLD) || 1600;
  var CFG_TIMES = [240, 480, 720];

  // ---------- 小工具 ----------
  function $(id) { return document.getElementById(id); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c];
    });
  }
  function fmtTime(s) { s = Math.max(0, Math.floor(s)); var m = Math.floor(s / 60), ss = s % 60; return m + ':' + (ss < 10 ? '0' : '') + ss; }
  function mulberry32(a) {
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }

  // ---------- 图片资源 ----------
  var IMG = {};      // asset_id -> Image
  var IMG_OK = {};   // asset_id -> bool
  var MONSTER_KEYS = [];
  var ART_MUL = 1.25; // 怪物图 64→80 视觉尺寸

  function collectAssets() {
    var list = [];
    (MG.HEROES || []).forEach(function (h) { list.push({ id: 'hero_' + h.id, src: 'assets/heroes/' + h.id + '.png' }); });
    var tb = global.MG_TABLES || {};
    var mons = tb.monsters ? (Array.isArray(tb.monsters) ? tb.monsters : Object.keys(tb.monsters).map(function (k) { return tb.monsters[k]; })) : [];
    MONSTER_KEYS = [];
    mons.forEach(function (m) {
      var key = MG.shortId(m.id || m.source_id || '');
      if (!key) return;
      MONSTER_KEYS.push(key);
      list.push({ id: 'm_' + key, src: 'assets/monsters/' + key + '.png' });
    });
    return list;
  }
  function preloadImages(cb) {
    var list = collectAssets(), left = list.length;
    if (!left) { cb(); return; }
    list.forEach(function (it) {
      var im = new Image();
      im.onload = function () { IMG_OK[it.id] = true; done(); };
      im.onerror = function () { IMG_OK[it.id] = false; done(); };
      im.src = it.src;
      IMG[it.id] = im;
    });
    function done() { left--; if (left <= 0) cb(); }
  }

  // ---------- 卡通小镇广场背景（离屏 1600×1600） ----------
  var BG = null;
  function makeBackground() {
    var c = document.createElement('canvas'); c.width = 1600; c.height = 1600;
    var g = c.getContext('2d');
    var R = mulberry32(20261223);
    // 草地
    var grad = g.createRadialGradient(800, 800, 160, 800, 800, 1150);
    grad.addColorStop(0, '#c3e894'); grad.addColorStop(0.55, '#a6da7e'); grad.addColorStop(1, '#86c76a');
    g.fillStyle = grad; g.fillRect(0, 0, 1600, 1600);
    // 草纹
    for (var i = 0; i < 420; i++) {
      var x = R() * 1600, y = R() * 1600, s = 6 + R() * 10;
      g.strokeStyle = R() < 0.5 ? 'rgba(110,180,90,0.5)' : 'rgba(210,244,170,0.5)';
      g.lineWidth = 2; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x - s * 0.35, y - s); g.moveTo(x, y); g.lineTo(x + s * 0.35, y - s * 0.95); g.stroke();
    }
    // 十字主路（圆角石板）
    function path(x, y, w, h) {
      g.fillStyle = '#ecd9b3'; g.strokeStyle = '#cfb486'; g.lineWidth = 4;
      roundRect(g, x, y, w, h, 26); g.fill(); g.stroke();
    }
    function roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
    }
    path(752, 0, 96, 470); path(752, 1130, 96, 470); path(0, 752, 470, 96); path(1130, 752, 470, 96);
    // 石板缝
    g.strokeStyle = 'rgba(180,146,98,0.45)'; g.lineWidth = 2;
    for (var yy = 40; yy < 1600; yy += 46) { if (yy > 470 && yy < 1130) continue; g.beginPath(); g.moveTo(752, yy); g.lineTo(848, yy); g.moveTo(yy, 752); g.lineTo(yy, 848); g.stroke(); }
    // 广场圆
    g.beginPath(); g.arc(800, 800, 345, 0, Math.PI * 2); g.fillStyle = '#f4e6c6'; g.fill();
    g.lineWidth = 7; g.strokeStyle = '#d2b685'; g.stroke();
    // 广场同心圈 & 放射砖缝
    g.lineWidth = 3; g.strokeStyle = 'rgba(196,164,112,0.6)';
    [120, 205, 280].forEach(function (rr) { g.beginPath(); g.arc(800, 800, rr, 0, Math.PI * 2); g.stroke(); });
    for (var a = 0; a < 24; a++) {
      var an = a / 24 * Math.PI * 2 + 0.13;
      g.beginPath(); g.moveTo(800 + Math.cos(an) * 120, 800 + Math.sin(an) * 120); g.lineTo(800 + Math.cos(an) * 345, 800 + Math.sin(an) * 345); g.stroke();
    }
    // 广场外圈石砖环
    for (var k = 0; k < 36; k++) {
      var an2 = k / 36 * Math.PI * 2;
      g.save(); g.translate(800 + Math.cos(an2) * 366, 800 + Math.sin(an2) * 366); g.rotate(an2);
      g.fillStyle = k % 2 ? '#e2cc9f' : '#f0dfba'; g.strokeStyle = '#cfb486'; g.lineWidth = 2.5;
      roundRect(g, -26, -13, 52, 26, 8); g.fill(); g.stroke(); g.restore();
    }
    // 中央花坛 + 喷泉
    g.beginPath(); g.arc(800, 800, 78, 0, Math.PI * 2); g.fillStyle = '#b9df8f'; g.fill(); g.lineWidth = 6; g.strokeStyle = '#d9c08c'; g.stroke();
    for (var f = 0; f < 22; f++) {
      var fa = f / 22 * Math.PI * 2, fr = 46 + (f % 3) * 9;
      g.fillStyle = ['#ff7b8a', '#ffd24a', '#ff9f5a', '#b18cff'][f % 4];
      g.beginPath(); g.arc(800 + Math.cos(fa) * fr, 800 + Math.sin(fa) * fr, 5.5, 0, Math.PI * 2); g.fill();
    }
    g.beginPath(); g.arc(800, 800, 34, 0, Math.PI * 2); g.fillStyle = '#c8cfd6'; g.fill(); g.lineWidth = 4; g.strokeStyle = '#8e99a3'; g.stroke();
    g.beginPath(); g.arc(800, 800, 24, 0, Math.PI * 2); g.fillStyle = '#7fd0f0'; g.fill();
    g.beginPath(); g.arc(800, 800, 9, 0, Math.PI * 2); g.fillStyle = '#e8f8ff'; g.fill();
    // 房屋（四角 + 四边中点偏内）
    function house(hx, hy, w, h, roof, wall, flip) {
      g.save(); g.translate(hx, hy);
      g.fillStyle = 'rgba(60,80,40,0.18)'; g.beginPath(); g.ellipse(0, 6, w * 0.62, 12, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = wall || '#fff1d6'; g.strokeStyle = '#7a5a3c'; g.lineWidth = 4;
      roundRect(g, -w / 2, -h, w, h, 8); g.fill(); g.stroke();
      g.fillStyle = roof || '#ff8a65';
      g.beginPath(); g.moveTo(-w / 2 - 12, -h + 2); g.lineTo(0, -h - 46); g.lineTo(w / 2 + 12, -h + 2); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = '#b5673f'; roundRect(g, -11, -26, 22, 26, 8); g.fill(); g.stroke();
      g.fillStyle = '#a8dcf5'; g.strokeStyle = '#7a5a3c'; g.lineWidth = 3;
      roundRect(g, -w / 2 + 10, -h + 14, w * 0.3, 18, 4); g.fill(); g.stroke();
      roundRect(g, w / 2 - 10 - w * 0.3, -h + 14, w * 0.3, 18, 4); g.fill(); g.stroke();
      g.restore();
    }
    house(190, 300, 128, 84, '#ff8a65', '#fff3dd');
    house(1410, 320, 128, 84, '#ffd24a', '#fff3dd');
    house(200, 1330, 128, 84, '#8fd3ff', '#fff3dd');
    house(1400, 1320, 128, 84, '#ff9db0', '#fff3dd');
    house(140, 800, 112, 74, '#b18cff', '#fff3dd');
    house(1460, 800, 112, 74, '#ffb46b', '#fff3dd');
    house(800, 132, 120, 78, '#7fd6a2', '#fff3dd');
    house(800, 1470, 120, 78, '#ff8a65', '#fff3dd');
    // 树
    function tree(tx, ty, s) {
      g.fillStyle = 'rgba(50,80,40,0.2)'; g.beginPath(); g.ellipse(tx, ty + 2, 26 * s, 9 * s, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#8b5a34'; g.fillRect(tx - 5 * s, ty - 34 * s, 10 * s, 34 * s);
      g.fillStyle = '#5cba5c'; g.strokeStyle = '#3f9142'; g.lineWidth = 3;
      g.beginPath(); g.arc(tx, ty - 56 * s, 27 * s, 0, Math.PI * 2); g.fill(); g.stroke();
      g.beginPath(); g.arc(tx - 18 * s, ty - 42 * s, 20 * s, 0, Math.PI * 2); g.fill(); g.stroke();
      g.beginPath(); g.arc(tx + 18 * s, ty - 42 * s, 20 * s, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.beginPath(); g.arc(tx - 8 * s, ty - 64 * s, 9 * s, 0, Math.PI * 2); g.fill();
    }
    var spots = [[320, 520], [1280, 520], [520, 300], [1080, 300], [320, 1080], [1280, 1080], [520, 1300], [1080, 1300],
      [450, 450], [1150, 450], [450, 1150], [1150, 1150], [610, 180], [990, 180], [610, 1420], [990, 1420],
      [150, 560], [1450, 560], [150, 1040], [1450, 1040], [330, 760], [1270, 760], [330, 880], [1270, 880]];
    spots.forEach(function (s, i) { tree(s[0], s[1], 0.86 + (i % 3) * 0.12); });
    // 路灯
    function lamp(lx, ly) {
      g.fillStyle = '#6b7280'; g.fillRect(lx - 3, ly - 44, 6, 44);
      g.beginPath(); g.arc(lx, ly - 50, 9, 0, Math.PI * 2); g.fillStyle = '#fff0a8'; g.fill();
      g.strokeStyle = '#6b7280'; g.lineWidth = 3; g.stroke();
      g.beginPath(); g.arc(lx, ly - 50, 16, 0, Math.PI * 2); g.fillStyle = 'rgba(255,240,150,0.2)'; g.fill();
    }
    for (var l = 0; l < 8; l++) { var la = l / 8 * Math.PI * 2 + 0.39; lamp(800 + Math.cos(la) * 398, 800 + Math.sin(la) * 398); }
    // 草丛花点
    for (var fl = 0; fl < 90; fl++) {
      var x2 = R() * 1600, y2 = R() * 1600;
      if (Math.hypot(x2 - 800, y2 - 800) < 360) continue;
      if ((x2 > 730 && x2 < 870) || (y2 > 730 && y2 < 870)) continue;
      g.fillStyle = ['#ff7b8a', '#ffd24a', '#ffffff', '#b18cff'][fl % 4];
      g.beginPath(); g.arc(x2, y2, 3.6, 0, Math.PI * 2); g.fill();
    }
    // 边角树篱
    g.lineWidth = 26; g.strokeStyle = '#4f9c53'; g.strokeRect(8, 8, 1584, 1584);
    g.lineWidth = 6; g.strokeStyle = 'rgba(255,255,255,0.18)'; g.strokeRect(8, 8, 1584, 1584);
    return c;
  }

  // ---------- 运行时状态 ----------
  var game = null;
  var PANELS = null; // GM016 通用面板能力（PanelHost + 通用 DOM 适配层）
  var sfx = null;   // 音效实例（audio.js → window.Sfx；完全复制暗潮地牢音效）
  function playSfx(name) { if (sfx) sfx.play(name); }
  // GM057 通用设置面板：本游戏目前只支持音效一项，仅传 sound，不出现假开关
  var SETTINGS_ITEMS = [{ key: 'sound', label: '音效', desc: '', kind: 'bool', 'default': true }];
  var settingsPanel = null;
  // 作用｜挂载 GM057 设置面板（storageKey=mengguai_settings_v1），把音效开关同步到 sfx.on ｜ 输入｜无 ｜ 输出｜settingsPanel 或 null
  function initSettingsPanel() {
    if (!global.GM057Settings) return null;
    var storage = null; try { storage = global.localStorage; } catch (e) { storage = null; }
    settingsPanel = global.GM057Settings.mount({
      doc: document,
      storage: storage || undefined,
      storageKey: 'mengguai_settings_v1',
      items: SETTINGS_ITEMS,
      credit: global.GM057Settings.DEFAULT_CREDIT,
      title: '设置',
      backLabel: '返回',
      onApply: function (settings) {
        if (sfx) sfx.on = global.GM057Settings.isOn(settings, 'sound', SETTINGS_ITEMS);
      }
    });
    return settingsPanel;
  }
  var S = {
    heroId: 'male_adventurer', weaponId: 'pistol', diff: 'normal',
    screen: 'title', moveX: 0, moveY: 0, keys: {}, touch: null,
    modalKey: '', toastKey: '', skillOpen: false
  };
  // 作用｜初始化 GM016 通用面板能力并注册 6 个业务弹窗（内容由本文件适配器提供） ｜ 输入｜无 ｜ 输出｜PANELS 单例
  function initPanelCapability() {
    if (PANELS) return PANELS;
    if (!global.GM016PanelCapability) throw new Error('缺少 GM016 面板能力脚本');
    PANELS = global.GM016PanelCapability.create({ core: global.GM016Core, doc: document });
    function overlayEl() { return $('overlay'); }
    function clearOverlay(el) { if (el) el.innerHTML = ''; }
    var base = {
      kind: 'modal', modal: true, closable: false, backdrop_close: false, escape_close: false,
      target: overlayEl, onHide: clearOverlay
    };
    function reg(id, renderFn) {
      var spec = {};
      Object.keys(base).forEach(function (k) { spec[k] = base[k]; });
      spec.id = id; spec.render = renderFn;
      var res = PANELS.register(spec);
      if (!res || !res.ok) throw new Error('GM016 面板注册失败：' + id + ' ' + (res && res.reason));
    }
    reg('levelup', function (ov) { if (game && game.run && game.run.pending) buildLevelup(ov, game.run.pending); });
    reg('pact', function (ov) { if (game && game.run && game.run.pending) buildPact(ov, game.run.pending); });
    reg('affixpick', function (ov) { if (game && game.run && game.run.pending) buildAffixPick(ov, game.run.pending); });
    reg('merchant', function (ov) { if (game && game.run && game.run.pending) buildMerchant(ov, game.run.pending); });
    reg('pause', function (ov) { buildPause(ov); });
    reg('result', function (ov) { buildResult(ov); });
    return PANELS;
  }
  // 技能面板：默认折叠，点「技能」按钮展开/收起
  function applySkillPanel() {
    var pn = $('skillPanel'), bt = $('btnSkills'); if (!pn || !bt) return;
    if (S.skillOpen) { pn.classList.remove('hidden'); bt.classList.add('open'); bt.textContent = ui('hud.skillsOpen'); }
    else { pn.classList.add('hidden'); bt.classList.remove('open'); bt.textContent = ui('hud.skillsClosed'); }
  }

  // ---------- 标题页 ----------
  function fillTitle() {
    $('metaGold').textContent = ui('title.gold', { n: game.meta.gold || 0 });
    // 英雄
    var hl = $('heroList'); hl.innerHTML = '';
    MG.HEROES.forEach(function (h) {
      var card = document.createElement('div'); card.className = 'hero-card' + (h.id === S.heroId ? ' sel' : '');
      var cvs = document.createElement('canvas'); cvs.width = 96; cvs.height = 128; cvs.className = 'hero-avatar';
      var info = document.createElement('div'); info.className = 'hero-info';
      var wname = ''; var wrow = game._row('weapons', h.pref); if (wrow) wname = wrow.name;
      info.innerHTML = '<div class="hname">' + esc(tr(h.name)) + '<span>' + esc(tr(h.title)) + '</span></div>' +
        '<div class="hdesc">' + esc(tr(h.desc || '')) + '</div>' +
        '<div class="hpref">' + esc(ui('title.signature', { name: tr(wname) })) + '</div>';
      card.appendChild(cvs); card.appendChild(info);
      card.addEventListener('click', function () {
        S.heroId = h.id; S.weaponId = MG.WEAPON_BY_HERO[h.id] || 'pistol'; fillTitle();
      });
      hl.appendChild(card);
    });
    // 画头像（延迟到 DOM 挂好）
    setTimeout(function () {
      var cards = hl.querySelectorAll('.hero-card');
      for (var i = 0; i < cards.length && i < MG.HEROES.length; i++) paintPortrait(cards[i].querySelector('canvas'), MG.HEROES[i].id);
    }, 0);
    // 武器
    var wl = $('weaponList'); wl.innerHTML = '';
    var wrows = game._list('weapons');
    wrows.forEach(function (w) {
      var key = MG.shortId(w.id); var unlocked = game.isWeaponUnlocked(key);
      var b = document.createElement('button'); b.className = 'wcard' + (key === S.weaponId ? ' sel' : '') + (unlocked ? '' : ' locked');
      var txt = '<b>' + esc(tr(w.name)) + '</b>';   // 不再显示 summary 那行原始数据（dmg=… · rate=…）
      if (!unlocked) txt += '<em>' + esc(ui('title.locked', { n: num0(w.unlock) })) + '</em>';
      b.innerHTML = txt;
      b.addEventListener('click', function () {
        if (unlocked) { S.weaponId = key; fillTitle(); return; }
        var res = game.unlockWeapon(key);
        if (res && res.ok) { S.weaponId = key; }
        fillTitle();
      });
      wl.appendChild(b);
    });
    // 难度
    var dl = $('diffList'); dl.innerHTML = '';
    var diffs = game._cfg('difficulties', [{ id: 'normal', name: '普通', d: 0.32, gold: 1 }]);
    diffs.forEach(function (d) {
      var b = document.createElement('button'); b.className = 'dcard' + (d.id === S.diff ? ' sel' : '');
      b.innerHTML = '<b>' + esc(tr(d.name)) + '</b><small>' + esc(ui('title.enemyPower', { p: (1 + (d.d || 0) * 0.9).toFixed(2), g: d.gold })) + '</small>';
      b.addEventListener('click', function () { S.diff = d.id; fillTitle(); });
      dl.appendChild(b);
    });
    // 营地（局外强化）
    var ml = $('metaList'); ml.innerHTML = '';
    game._list('meta').forEach(function (m) {
      var id = MG.shortId(m.id); var lv = game.metaLevel(id); var max = num0(m.max_level) || 1; var cost = game.metaCost(id);
      var row = document.createElement('div'); row.className = 'meta-row';
      var ok = lv < max && (game.meta.gold || 0) >= cost;
      row.innerHTML = '<div class="meta-txt"><b>' + esc(tr(m.name)) + '</b><small>' + esc(tr(m.desc || '')) + '</small></div>' +
        '<div class="meta-lv">Lv ' + lv + '/' + max + '</div>' +
        '<button class="mbtn' + (ok ? '' : ' off') + '">' + esc(lv >= max ? ui('title.max') : ui('title.upgrade', { n: cost })) + '</button>';
      row.querySelector('button').addEventListener('click', function () {
        if (lv >= max) return;
        game.buyMeta(id); fillTitle();
      });
      ml.appendChild(row);
    });
  }
  function num0(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function paintPortrait(cvs, heroId) {
    var img = IMG['hero_' + heroId]; var fr = (global.MG_HERO_FRAMES || {})[heroId] || {};
    var f = fr.idle || [0, 0, 96, 128];
    var g = cvs.getContext('2d'); g.clearRect(0, 0, 96, 128);
    g.fillStyle = 'rgba(120,180,110,0.22)'; g.beginPath(); g.ellipse(48, 116, 30, 8, 0, 0, Math.PI * 2); g.fill();
    if (img && IMG_OK['hero_' + heroId]) g.drawImage(img, f[0], f[1], f[2], f[3], 0, 0, 96, 128);
    else { g.fillStyle = '#ffd76a'; g.beginPath(); g.arc(48, 64, 26, 0, Math.PI * 2); g.fill(); }
  }

  // ---------- 开始游戏 ----------
  function startGame() {
    game.startRun({ heroId: S.heroId, weaponId: S.weaponId, difficulty: S.diff, seed: ((Date.now() & 0x7fffffff) ^ (Math.random() * 1e9 | 0)) >>> 0 });
    S.screen = 'game'; S.modalKey = ''; S.toastKey = ''; S.moveX = 0; S.moveY = 0; S.touch = null;
    S.skillOpen = false; applySkillPanel();
    if (PANELS) PANELS.closeAll();
    $('title').classList.add('hidden'); $('hud').classList.remove('hidden'); $('btnLangHud').classList.remove('hidden');
    game.pause(false);
    lastTs = 0; hudT = 0;
    updateHud();
  }
  function backToTitle() {
    S.screen = 'title'; S.modalKey = ''; game.phase = 'title'; game.pause(false);
    if (PANELS) PANELS.closeAll();
    $('hud').classList.add('hidden'); $('title').classList.remove('hidden'); $('btnLangHud').classList.add('hidden');
    fillTitle();
  }

  // ---------- 主循环 ----------
  var lastTs = 0, hudT = 0;
  function frame(ts) {
    global.requestAnimationFrame(frame);
    if (!game) return;
    if (!lastTs) { lastTs = ts; return; }
    var dt = Math.min(0.05, (ts - lastTs) / 1000); lastTs = ts;
    if (S.screen === 'title') { renderTitleBg(ts); return; }
    if (game.phase === 'running') {
      if (!game.run.paused && !game.run.pending) {
        var mv = readMove();
        game.setInput(mv.x, mv.y);
        game.tick(dt);
      }
      renderGame();
      hudT -= dt; if (hudT <= 0) { hudT = 0.07; updateHud(); }
      syncModal();
    } else if (game.phase === 'result') {
      renderGame();
      syncModal();
    }
  }

  // 标题页背景：淡入的广场 + 几只小怪巡逻做装饰（纯表现，不动数据）
  var titleT = 0;
  function renderTitleBg(ts) {
    var cv = $('cv'), ctx = cv.getContext('2d');
    var vw = cv.clientWidth, vh = cv.clientHeight, dpr = Math.min(2, global.devicePixelRatio || 1);
    if (cv.width !== Math.round(vw * dpr) || cv.height !== Math.round(vh * dpr)) { cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!BG) BG = makeBackground();
    titleT += 0.016;
    var zoom = Math.max(vw / 1050, vh / 1050) * 1.45;
    var viewW = vw / zoom, viewH = vh / zoom;
    ctx.save(); ctx.scale(zoom, zoom); ctx.translate(-(800 - viewW / 2), -(800 - viewH / 2));
    ctx.drawImage(BG, 0, 0);
    // 3 只小怪在广场上溜达
    var deco = [['m_slime', 0, 130], ['m_bat', 2.1, 96], ['m_spider', 4.2, 150]];
    deco.forEach(function (d, i) {
      var im = IMG[d[0]]; if (!im || !IMG_OK[d[0]]) return;
      var ang = titleT * 0.32 + d[1]; var cx = 800 + Math.cos(ang) * d[2], cy = 860 + Math.sin(ang) * d[2] * 0.7;
      ctx.fillStyle = 'rgba(40,60,30,0.2)'; ctx.beginPath(); ctx.ellipse(cx, cy, 24, 8, 0, 0, Math.PI * 2); ctx.fill();
      ctx.drawImage(im, 0, 0, 300, 300, cx - 42, cy - 78, 84, 84);
    });
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.16)'; ctx.fillRect(0, 0, vw, vh);
  }

  // ---------- 输入 ----------
  function readMove() {
    var x = 0, y = 0;
    var k = S.keys;
    if (k['KeyA'] || k['ArrowLeft']) x -= 1;
    if (k['KeyD'] || k['ArrowRight']) x += 1;
    if (k['KeyW'] || k['ArrowUp']) y -= 1;
    if (k['KeyS'] || k['ArrowDown']) y += 1;
    if (x || y) { var l = Math.hypot(x, y); return { x: x / l, y: y / l }; }
    if (S.touch) {
      var dx = S.touch.cx - S.touch.sx, dy = S.touch.cy - S.touch.sy;
      var d = Math.hypot(dx, dy) || 1; var r = Math.min(1, d / 52);
      return { x: dx / d * r, y: dy / d * r };
    }
    return { x: 0, y: 0 };
  }
  function bindInput() {
    global.addEventListener('keydown', function (ev) {
      if (settingsPanel && settingsPanel.isOpen()) return;
      if (ev.code === 'Escape' || ev.code === 'KeyP') {
        if (S.screen === 'game' && game.phase === 'running' && !game.run.pending) { game.pause(); syncModal(); }
        ev.preventDefault(); return;
      }
      if (S.screen !== 'game') return;
      if (ev.code === 'Space' || ev.code === 'KeyE') { ev.preventDefault(); tryUseActive(); return; }
      if (ev.code === 'KeyR' && game.run && game.run.pending && game.run.pending.type === 'levelup') { ev.preventDefault(); if (game.rerollCards().ok) syncModal(true); return; }
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].indexOf(ev.code) >= 0) ev.preventDefault();
      S.keys[ev.code] = true;
    });
    global.addEventListener('keyup', function (ev) { S.keys[ev.code] = false; });
    global.addEventListener('blur', function () { S.keys = {}; S.touch = null; });
    var cv = $('cv');
    function tpos(ev) { var r = cv.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }
    cv.addEventListener('pointerdown', function (ev) {
      if (S.screen !== 'game' || !ev.isPrimary) return;
      var p = tpos(ev); S.touch = { sx: p.x, sy: p.y, cx: p.x, cy: p.y, id: ev.pointerId };
      try { cv.setPointerCapture(ev.pointerId); } catch (e) { }
    });
    cv.addEventListener('pointermove', function (ev) { if (!S.touch || ev.pointerId !== S.touch.id) return; var p = tpos(ev); S.touch.cx = p.x; S.touch.cy = p.y; });
    function end(ev) { if (S.touch && ev.pointerId === S.touch.id) S.touch = null; }
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    $('btnPause').addEventListener('click', function () { if (game.phase === 'running' && !game.run.pending) { game.pause(); syncModal(); } });
    $('btnActive').addEventListener('click', function () { tryUseActive(); });
    $('btnSkills').addEventListener('click', function () { S.skillOpen = !S.skillOpen; applySkillPanel(); });
  }
  function tryUseActive() {
    if (!game || game.phase !== 'running' || game.run.paused || game.run.pending) return;
    game.useActive();
  }

  // ---------- 世界渲染 ----------
  function renderGame() {
    var cv = $('cv'), ctx = cv.getContext('2d');
    var vw = cv.clientWidth, vh = cv.clientHeight, dpr = Math.min(2, global.devicePixelRatio || 1);
    if (cv.width !== Math.round(vw * dpr) || cv.height !== Math.round(vh * dpr)) { cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    var r = game.run; if (!r) return;
    if (!BG) BG = makeBackground();
    var p = r.player;
    var zoom = clamp(Math.min(vw / 1000, vh / 640), 0.7, 1.9);
    var viewW = vw / zoom, viewH = vh / zoom;
    var camX = viewW >= WORLD ? (WORLD - viewW) / 2 : clamp(p.x - viewW / 2, 0, WORLD - viewW);
    var camY = viewH >= WORLD ? (WORLD - viewH) / 2 : clamp(p.y - viewH / 2, 0, WORLD - viewH);
    ctx.save(); ctx.scale(zoom, zoom); ctx.translate(-camX, -camY);
    ctx.fillStyle = '#86c76a'; ctx.fillRect(camX - 2, camY - 2, viewW + 4, viewH + 4);
    ctx.drawImage(BG, 0, 0);

    // GM018 绘制表
    var dl = game.gm018.get_draw_list() || [];
    var dmap = {}; for (var di = 0; di < dl.length; di++) dmap[dl[di].actor_id] = dl[di];

    // 地面区域
    for (var i = 0; i < r.pools.length; i++) {
      var pl = r.pools[i]; var pa = clamp(pl.t / 3, 0, 1);
      ctx.save(); ctx.globalAlpha = 0.28 + 0.3 * pa;
      ctx.fillStyle = pl.color || '#ff7a2e'; ctx.beginPath(); ctx.arc(pl.x, pl.y, pl.r, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.7; ctx.lineWidth = 3; ctx.strokeStyle = pl.color || '#ff7a2e'; ctx.stroke();
      ctx.restore();
    }
    // 宝石 / 金币
    for (var gi = 0; gi < r.gems.length; gi++) {
      var gm = r.gems[gi]; var ga = gm.life < 5 ? 0.4 + 0.6 * Math.abs(Math.sin(ga2(gm) * 6)) : 1;
      ctx.save(); ctx.globalAlpha = ga;
      if (gm.kind === 'gold') {
        ctx.fillStyle = '#ffd24a'; ctx.strokeStyle = '#b9821a'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(gm.x, gm.y, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(gm.x - 1.5, gm.y - 1.5, 2.2, 0, Math.PI * 2); ctx.fill();
      } else {
        var sz = 5 + Math.min(4, Math.log(1 + gm.val) * 2.2) + Math.sin(r.t * 5 + gm.x) * 0.8;
        ctx.fillStyle = '#6fe0ff'; ctx.strokeStyle = '#1f8fb8'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(gm.x, gm.y - sz); ctx.lineTo(gm.x + sz * 0.75, gm.y); ctx.lineTo(gm.x, gm.y + sz); ctx.lineTo(gm.x - sz * 0.75, gm.y); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.moveTo(gm.x, gm.y - sz * 0.55); ctx.lineTo(gm.x + sz * 0.3, gm.y - sz * 0.1); ctx.lineTo(gm.x, gm.y + sz * 0.1); ctx.lineTo(gm.x - sz * 0.3, gm.y - sz * 0.1); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    // 事件
    for (var ei = 0; ei < r.events.length; ei++) {
      var evt = r.events[ei]; var pul = 0.5 + 0.5 * Math.sin(r.t * 4);
      ctx.save();
      ctx.globalAlpha = evt.ttl < 4 ? 0.5 + 0.5 * pul : 1;
      ctx.fillStyle = 'rgba(255,240,170,0.55)'; ctx.beginPath(); ctx.arc(evt.x, evt.y, 30 + pul * 6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff7dd'; ctx.strokeStyle = '#b0823a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(evt.x, evt.y, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      var evtName = tr(evt.name || ui('hud.eventFallback'));
      ctx.fillStyle = '#7a4d16'; ctx.font = 'bold 20px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(evtName || '?').charAt(0).toUpperCase(), evt.x, evt.y + 1);
      ctx.font = 'bold 12px "Microsoft YaHei",sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(40,30,10,0.75)'; ctx.fillStyle = '#fffbe8';
      ctx.strokeText(evtName, evt.x, evt.y + 38); ctx.fillText(evtName, evt.x, evt.y + 38);
      ctx.restore();
    }

    // 实体按 y 排序
    var ents = [];
    for (var en = 0; en < r.enemies.length; en++) { var e0 = r.enemies[en]; if (e0.alive) ents.push({ y: e0.y, e: e0 }); }
    ents.push({ y: p.y, hero: true });
    ents.sort(function (a, b) { return a.y - b.y; });
    for (var k = 0; k < ents.length; k++) {
      if (ents[k].hero) drawHero(ctx, r, dmap['hero']);
      else drawEnemy(ctx, ents[k].e, dmap[ents[k].e.artId]);
    }
    // 伙伴犬
    for (var dg = 0; dg < r.dogs.length; dg++) {
      var dog = r.dogs[dg];
      ctx.fillStyle = 'rgba(40,60,30,0.22)'; ctx.beginPath(); ctx.ellipse(dog.x, dog.y + 2, 10, 4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#b97a45'; ctx.strokeStyle = '#6d441f'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(dog.x, dog.y - 8, 9, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#8a5628'; ctx.beginPath(); ctx.moveTo(dog.x - 8, dog.y - 14); ctx.lineTo(dog.x - 11, dog.y - 22); ctx.lineTo(dog.x - 3, dog.y - 16); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(dog.x + 8, dog.y - 14); ctx.lineTo(dog.x + 11, dog.y - 22); ctx.lineTo(dog.x + 3, dog.y - 16); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(dog.x + (dog.face || 1) * 3, dog.y - 9, 2.4, 0, Math.PI * 2); ctx.fill();
    }

    // 旋风战斧
    if (r.W && r.W.behavior === 'sweep') {
      var nAx = Math.max(1, r.W.count | 0), rOr = 48 * (r.stats.orbitR || 1);
      for (var ax = 0; ax < nAx; ax++) {
        var aa = r.axeAng + ax * Math.PI * 2 / nAx;
        var px = p.x + Math.cos(aa) * rOr, py = p.y - 4 + Math.sin(aa) * rOr;
        ctx.save(); ctx.translate(px, py); ctx.rotate(aa + Math.PI / 2);
        ctx.strokeStyle = '#8b5a34'; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(0, -4); ctx.stroke();
        ctx.fillStyle = '#d7e3ee'; ctx.strokeStyle = '#5c6b7a'; ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(-14, -4); ctx.quadraticCurveTo(0, -22, 14, -4); ctx.quadraticCurveTo(0, 2, -14, -4); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }
    }
    // 子弹
    for (var bi = 0; bi < r.bullets.length; bi++) {
      var b = r.bullets[bi];
      ctx.save();
      ctx.globalAlpha = 0.32; ctx.fillStyle = b.color || '#ffd76a';
      ctx.beginPath(); ctx.arc(b.x, b.y, (b.r || 3) * 2.3, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#fffbe6';
      ctx.beginPath(); ctx.arc(b.x, b.y, Math.max(2, (b.r || 3) + 0.8), 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = b.color || '#ffd76a'; ctx.beginPath(); ctx.arc(b.x, b.y, Math.max(1.5, (b.r || 3) - 0.6), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // 敌方子弹
    for (var eb = 0; eb < r.ebullets.length; eb++) {
      var q = r.ebullets[eb];
      ctx.fillStyle = q.color || '#b388ff'; ctx.strokeStyle = '#3c2a66'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r || 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(q.x - 2, q.y - 2, 2, 0, Math.PI * 2); ctx.fill();
    }
    // 罡气波
    for (var wi = 0; wi < r.waves.length; wi++) {
      var wv = r.waves[wi]; var wa = clamp(wv.life / 0.9, 0, 1);
      ctx.save(); ctx.globalAlpha = wa * 0.9; ctx.strokeStyle = wv.color || '#ffe0a8'; ctx.lineWidth = 7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(wv.x, wv.y, wv.r, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = wa * 0.45; ctx.lineWidth = 14; ctx.stroke(); ctx.restore();
    }
    // 光束
    if (r.beam) {
      var bm = r.beam;
      ctx.save(); ctx.lineCap = 'round';
      ctx.globalAlpha = 0.35; ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = (bm.w || 8) * 2.4;
      ctx.beginPath(); ctx.moveTo(bm.x1, bm.y1); ctx.lineTo(bm.x2, bm.y2); ctx.stroke();
      ctx.globalAlpha = 0.95; ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = bm.w || 8; ctx.stroke();
      ctx.restore();
    }
    // 喷火扇形
    if (r.flame) {
      var fl = r.flame; var fa1 = fl.ang * Math.PI / 180;
      var fx0 = (fl.ox !== undefined) ? fl.ox : p.x, fy0 = (fl.oy !== undefined) ? fl.oy : p.y - 6;   // 火焰从枪口喷出
      ctx.save();
      var gr = ctx.createRadialGradient(fx0, fy0, 8, fx0, fy0, fl.range);
      gr.addColorStop(0, 'rgba(255,240,140,0.85)'); gr.addColorStop(0.55, 'rgba(255,150,50,0.55)'); gr.addColorStop(1, 'rgba(255,90,30,0.05)');
      ctx.fillStyle = gr;
      ctx.beginPath(); ctx.moveTo(fx0, fy0); ctx.arc(fx0, fy0, fl.range, fa1 - fl.half * Math.PI / 180, fa1 + fl.half * Math.PI / 180); ctx.closePath(); ctx.fill();
      ctx.restore();
    }

    // 特效
    for (var fi = 0; fi < r.fx.length; fi++) drawFx(ctx, r.fx[fi], p);
    // 飘字
    for (var ft = 0; ft < r.floaters.length; ft++) {
      var f0 = r.floaters[ft]; var ftx = tr(f0.text); var al = clamp(f0.ttl / 0.35, 0, 1);
      ctx.save(); ctx.globalAlpha = al;
      ctx.font = 'bold ' + (f0.big ? 20 : 14) + 'px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(30,24,18,0.85)'; ctx.strokeText(ftx, f0.x, f0.y);
      ctx.fillStyle = f0.color || '#fff'; ctx.fillText(ftx, f0.x, f0.y);
      ctx.restore();
    }
    ctx.restore();

    // ---- 屏幕坐标叠加 ----
    // 横幅
    for (var fb = 0; fb < r.fx.length; fb++) {
      var bn = r.fx[fb]; if (bn.type !== 'banner') continue;
      var btx = tr(bn.text); var ba = clamp(bn.ttl / 0.4, 0, 1);
      ctx.save(); ctx.globalAlpha = ba; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = 'bold ' + Math.round(Math.max(28, Math.min(vw, vh) * 0.065)) + 'px "Microsoft YaHei",sans-serif';
      ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(40,20,20,0.8)'; ctx.strokeText(btx, vw / 2, vh * 0.24);
      ctx.fillStyle = bn.color || '#ff5b5b'; ctx.fillText(btx, vw / 2, vh * 0.24);
      ctx.restore();
    }
    // 虚拟摇杆
    if (S.touch) {
      ctx.save();
      ctx.globalAlpha = 0.35; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(S.touch.sx, S.touch.sy, 52, 0, Math.PI * 2); ctx.stroke();
      var dx = S.touch.cx - S.touch.sx, dy = S.touch.cy - S.touch.sy; var dd = Math.hypot(dx, dy) || 1; var rr = Math.min(52, dd);
      ctx.globalAlpha = 0.7; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(S.touch.sx + dx / dd * rr, S.touch.sy + dy / dd * rr, 22, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    // 低血警告
    if (p.hp / p.maxHp < 0.3 && game.phase === 'running') {
      ctx.save(); ctx.globalAlpha = 0.18 + 0.12 * Math.sin(performance.now() / 180);
      var vg = ctx.createRadialGradient(vw / 2, vh / 2, Math.min(vw, vh) * 0.35, vw / 2, vh / 2, Math.max(vw, vh) * 0.72);
      vg.addColorStop(0, 'rgba(255,40,40,0)'); vg.addColorStop(1, 'rgba(255,40,40,1)');
      ctx.fillStyle = vg; ctx.fillRect(0, 0, vw, vh); ctx.restore();
    }
  }
  function ga2(g) { return g.x * 0.13 + g.y * 0.07; }

  function drawActorEntry(ctx, d, x, y, mul, flip, fade) {
    // 返回是否成功画了贴图
    var img = IMG[d.asset_id];
    if (!img || !IMG_OK[d.asset_id]) return false;
    var w = d.dest_size.width * mul, h = d.dest_size.height * mul;
    ctx.save();
    if (fade !== undefined && fade < 1) ctx.globalAlpha = fade;
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    var ax = (d.anchor && d.anchor.x !== undefined) ? d.anchor.x : 0.5, ay = (d.anchor && d.anchor.y !== undefined) ? d.anchor.y : 0.9;
    try { ctx.drawImage(img, d.source_rect.x, d.source_rect.y, d.source_rect.width, d.source_rect.height, -w * ax, -h * ay, w, h); } catch (e) { }
    ctx.restore();
    return true;
  }

  // ---------- 手持武器模型（12 把武器各一支；握把位置、枪口、后坐力、火光全部读 GM056 标准核心） ----------
  // 作用｜画一把武器模型（原点在握把中心，枪口朝 +x） ｜ 输入｜ctx, 武器 key, 主题色 ｜ 输出｜无
  function drawWeaponModel(ctx, key, color) {
    var c = color || '#8fd3ff';
    function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
    function box(x, y, w, h, col, r, noStroke) { rr(x, y, w, h, r === undefined ? 2 : r); ctx.fillStyle = col; ctx.fill(); if (!noStroke) { ctx.strokeStyle = '#3a2c22'; ctx.lineWidth = 2; ctx.stroke(); } }
    function ball(x, y, r, col, noStroke) { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill(); if (!noStroke) { ctx.strokeStyle = '#3a2c22'; ctx.lineWidth = 2; ctx.stroke(); } }
    function poly(pts, col, stroke) { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (var i = 2; i < pts.length; i += 2) ctx.lineTo(pts[i], pts[i + 1]); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); if (stroke !== false) { ctx.strokeStyle = '#3a2c22'; ctx.lineWidth = 2; ctx.stroke(); } }
    ctx.lineJoin = 'round';
    switch (key) {
      case 'rifle':
        box(-16, -4, 16, 8, '#8a5a2e', 3);      // 枪托
        box(-2, -8, 28, 9, '#4a4f5c', 3);       // 机匣
        box(24, -6, 20, 4, '#3b404b', 1);       // 枪管
        box(5, -13, 13, 5, c, 2);               // 瞄具
        box(8, -1, 6, 12, '#3b404b', 1);        // 弹匣
        break;
      case 'shotgun':
        box(-14, -4, 15, 9, '#8a5a2e', 3);      // 木托
        box(-1, -9, 38, 4, '#4a4f5c', 1);       // 上管
        box(-1, -4, 36, 4, '#5a606e', 1);       // 下管
        box(5, -1, 15, 7, '#a06a36', 2);        // 泵护木
        box(35, -9, 5, 8, c, 1, true);          // 枪口饰色
        break;
      case 'sniper':
        box(-18, -4, 20, 8, '#5b4636', 3);      // 枪托
        box(0, -7, 26, 7, '#4a4f5c', 2);        // 机匣
        box(22, -5, 36, 3, '#3b404b', 1);       // 长枪管
        box(4, -14, 20, 6, c, 3);               // 大瞄准镜
        box(9, -9, 3, 3, '#3b404b', 0, true);
        box(18, -9, 3, 3, '#3b404b', 0, true);
        break;
      case 'staff':
        box(-18, -5, 50, 4, '#8a5a2e', 2);      // 法杖木杆
        ball(34, -3, 8, c);                     // 火球
        ball(32, -6, 3, '#fff3b0', true);       // 高光
        poly([34, -14, 40, -3, 34, 8, 29, -3], 'rgba(255,180,80,0.55)', false); // 外焰
        break;
      case 'flamer':
        box(-9, -12, 15, 20, c, 5);             // 燃料罐
        box(-6, -8, 9, 4, '#fff', 2, true);     // 罐身高光
        box(4, -7, 28, 7, '#4a4f5c', 2);        // 喷枪身
        poly([31, -9, 43, -13, 43, 3, 31, -1], '#5a606e');  // 喇叭口
        poly([43, -6, 52, -9, 49, -2, 52, 3, 43, 1], '#ffb347', false); // 火苗
        break;
      case 'hammer':
        box(-14, -4, 34, 5, '#8a5a2e', 2);      // 锤柄
        box(20, -14, 17, 24, '#9aa3b3', 4);     // 锤头
        box(20, -4, 17, 5, c, 0, true);         // 锤头彩带
        break;
      case 'tesla':
        box(-8, -8, 28, 11, '#3b404b', 4);      // 线圈枪身
        ctx.strokeStyle = c; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(8, -3, 8, 0, Math.PI * 2); ctx.stroke();   // 线圈1
        ctx.beginPath(); ctx.arc(19, -3, 6, 0, Math.PI * 2); ctx.stroke();  // 线圈2
        box(26, -6, 11, 5, '#5a606e', 1);       // 发射端
        ball(39, -3, 3.5, '#fff7a8');           // 电火花
        break;
      case 'laser':
        box(-4, -8, 30, 10, '#3b404b', 3);      // 激光枪身
        box(25, -6, 16, 4, '#5a606e', 1);       // 发射管
        poly([16, -9, 24, -17, 32, -9, 24, 2], c);  // 棱镜
        box(-2, 1, 9, 12, '#2f3440', 2);        // 握把
        break;
      case 'axes':
        box(-16, -3, 32, 4, '#8a5a2e', 2);      // 斧柄
        ctx.beginPath(); ctx.moveTo(11, -14); ctx.quadraticCurveTo(29, -18, 31, -2); ctx.quadraticCurveTo(29, 13, 11, 9);
        ctx.quadraticCurveTo(17, -2, 11, -14); ctx.closePath(); ctx.fillStyle = '#d7dde8'; ctx.fill();
        ctx.strokeStyle = '#3a2c22'; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(17, -10); ctx.quadraticCurveTo(24, -2, 17, 6); ctx.stroke();
        break;
      case 'hounds':
        box(-5, -5, 20, 10, '#c9a26b', 4);      // 犬哨
        ball(2, 0, 4.5, '#8a5a2e');             // 哨口
        box(13, -2, 12, 4, '#a8b2bf', 1);       // 吹嘴
        box(-8, -8, 4, 5, c, 1);                // 挂绳环
        break;
      case 'gauntlet':
        box(-4, -10, 20, 21, c, 6);             // 拳套
        box(4, -13, 13, 5, '#ffd0a8', 2);       // 指节
        box(-8, -7, 6, 15, '#8a4a2a', 2);       // 护腕
        break;
      case 'pistol':
      default:
        box(1, -9, 24, 8, '#4a4f5c', 3);        // 枪身
        box(22, -7, 5, 4, c, 1);                // 枪口饰色
        box(-2, 0, 9, 13, '#6b4a2e', 3);        // 握把
        ctx.strokeStyle = '#3a2c22'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(11, -1, 4, 0, Math.PI, false); ctx.stroke();  // 扳机护圈
        break;
    }
  }
  // 作用｜画主角手里的武器 + 开火后坐力 + 枪口火光：握把/朝向/枪口/火光全部读 GM056 getView() ｜ 输入｜ctx, run, player ｜ 输出｜无
  function drawHeroWeapon(ctx, r, p) {
    if (!r.W) return;
    if (r.W.behavior === 'sweep') return;          // 旋风斧是环绕武器（《暗潮地牢》sweep 也不手持）
    var view = (game && game.muzzleSync) ? game.muzzleSync.getView('hero') : null;
    if (!view || view.ok === false) return;
    ctx.save();
    ctx.translate(view.hand.x, view.hand.y);
    ctx.rotate(view.angle);
    if (view.flip_y < 0) ctx.scale(1, -1);         // 朝左时上下翻转，握把始终在下面
    if (view.recoil_px) ctx.translate(-view.recoil_px, 0);   // 开火后坐力：GM056 按 flash 剩余比例给
    drawWeaponModel(ctx, view.weapon_id, r.W.color);
    ctx.restore();
    if (view.flash && view.flash.active) {
      var a = clamp(view.flash.alpha, 0, 1);
      var mx = view.muzzle.x, my = view.muzzle.y;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = 0.7 * a; ctx.fillStyle = view.flash.color || '#ffd76a';
      ctx.beginPath(); ctx.arc(mx, my, 12 * (0.6 + 0.4 * a), 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = 0.9 * a; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(mx, my, 5 * (0.6 + 0.4 * a), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  // ---------- 八方向腿动（程序化：身体仍用静态单帧，腿按移动方向在身体下方重画；图集只有正/侧/背单面帧，没有 8 向现成腿帧） ----------
  // 8 方向单位向量：E / SE / S / SW / W / NW / N / NE（屏幕坐标 y 向下）
  var HERO_DIR8 = [[1, 0], [0.70710678, 0.70710678], [0, 1], [-0.70710678, 0.70710678], [-1, 0], [-0.70710678, -0.70710678], [0, -1], [0.70710678, -0.70710678]];
  // 每个英雄的腿色/鞋色/上半身裁切行（torsoH：把这行以下原图静帧腿裁掉，改画动态腿）/ 手部回贴边界（handL、handR 两列，避开腿的列）
  var HERO_LEG_STYLE = {
    male_adventurer: { leg: '#cf8548', edge: '#a4653d', shoe: '#9c6046', shoeEdge: '#7d4a36', torsoH: 110, handL: 33, handR: 63 },
    female_adventurer: { leg: '#e8c3a0', edge: '#c99a76', shoe: '#a76a4d', shoeEdge: '#84513b', torsoH: 111, handL: 33, handR: 63 },
    male_person: { leg: '#dcdcdc', edge: '#b0b0b0', shoe: '#c08a58', shoeEdge: '#9a6a41', torsoH: 114, handL: 33, handR: 63 },
    female_person: { leg: '#a9bed0', edge: '#8799aa', shoe: '#d3d3d3', shoeEdge: '#adadad', torsoH: 113, handL: 33, handR: 63 },
    robot: { leg: '#4b84ad', edge: '#2f5873', shoe: '#2d4557', shoeEdge: '#1f313e', torsoH: 114, handL: 27, handR: 68 },
    zombie: { leg: '#38b18f', edge: '#28836b', shoe: '#36383a', shoeEdge: '#242628', torsoH: 113, handL: 33, handR: 63 }
  };
  var HERO_WALK = { runRef: null, heroId: '', phase: 0, amp: 0, dirIndex: 2, lastT: null };
  // 作用｜按 8 向步态在精灵帧坐标系 (0..96, 0..128) 里画双腿 ｜ 输入｜ctx, 步态状态, 风格, 局部方向(dx,dy) ｜ 输出｜无
  function drawHeroLegs(ctx, st, style, dx, dy) {
    var ph = st.phase, amp = st.amp;
    var hipY = style.torsoH;
    var baseAnkleY = 123.2;
    var legW = 10.6, outW = legW + 2.2;
    ctx.save();
    ctx.lineCap = 'round';
    for (var i = 0; i < 2; i++) {
      var hipX = i ? 55.5 : 40.5;
      var s = Math.sin(ph + i * Math.PI) * amp;
      var lift = Math.max(0, Math.cos(ph + i * Math.PI)) * amp;
      var fx = hipX + dx * s * 6.0;
      var fy = baseAnkleY + dy * s * 4.0 - lift * 3.0;
      var sx = fx + dx * 1.1;
      var sy = Math.min(124.8, fy + 2.0);
      // 腿：深一档同色系描边 + 主色胶囊（贴近原图无黑描边的平涂画风）
      ctx.strokeStyle = style.edge; ctx.lineWidth = outW;
      ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.strokeStyle = style.leg; ctx.lineWidth = legW;
      ctx.beginPath(); ctx.moveTo(hipX, hipY); ctx.lineTo(fx, fy); ctx.stroke();
      // 鞋：椭圆（鞋色深一档描边 + 鞋色）
      ctx.fillStyle = style.shoeEdge;
      ctx.beginPath(); ctx.ellipse(sx, sy, 6.0, 4.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = style.shoe;
      ctx.beginPath(); ctx.ellipse(sx, sy, 4.8, 3.1, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  // 作用｜画主角身体（静止时原单帧，移动时上半身 + 动态双腿 + 手部回贴） ｜ 输入｜ctx, 图, 风格, 步态, 局部方向 ｜ 输出｜无
  function drawHeroBody(ctx, img, style, st, dx, dy) {
    if (!st || st.amp < 0.02) { ctx.drawImage(img, 0, 0, 96, 128, 0, 0, 96, 128); return; }
    drawHeroLegs(ctx, st, style, dx, dy);
    var th = style.torsoH;
    ctx.drawImage(img, 0, 0, 96, th, 0, 0, 96, th);                                  // 上半身（裁掉原图静态腿）
    ctx.drawImage(img, 10, 100, style.handL - 10, 24, 10, 100, style.handL - 10, 24);  // 左手回贴（手在腿外侧，不被裁掉/不被腿盖）
    ctx.drawImage(img, style.handR, 100, 86 - style.handR, 24, style.handR, 100, 86 - style.handR, 24);
  }

  function drawHero(ctx, r, d) {
    var p = r.player;
    // 影子
    ctx.fillStyle = 'rgba(40,60,30,0.25)'; ctx.beginPath(); ctx.ellipse(p.x, p.y + 2, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
    var blink = (p.invuln > 0 || p.iframes > 0.12) ? (0.55 + 0.35 * Math.sin(performance.now() / 45)) : 1;
    // 主角身体：静态单帧（照《暗潮地牢》PLAYER_TILE）+ 移动时 8 方向程序化双腿（手臂/武器手位不动）
    var ok = false;
    var heroId = (r.hero && r.hero.id) || '';
    var st = HERO_WALK;
    if (st.runRef !== r || st.heroId !== heroId) { st.runRef = r; st.heroId = heroId; st.phase = 0; st.amp = 0; st.dirIndex = 2; st.lastT = null; }
    var dt = 0;
    if (st.lastT !== null) dt = clamp(r.t - st.lastT, 0, 0.05);
    st.lastT = r.t;
    if (p.moving) {
      var ang = Math.atan2(p.moveY, p.moveX);
      st.dirIndex = ((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8;
      st.phase += dt * 12.5;
    }
    st.amp += ((p.moving ? 1 : 0) - st.amp) * Math.min(1, dt * 16);
    if (!p.moving && st.amp < 0.02) st.amp = 0;
    var img = d ? IMG[d.asset_id] : null;
    if (img && IMG_OK[d.asset_id]) {
      var hbob = p.moving ? Math.sin(r.t * 16) * 1.2 : 0;
      var style = HERO_LEG_STYLE[heroId] || HERO_LEG_STYLE.male_adventurer;
      var dir = HERO_DIR8[st.dirIndex];
      var ldx = dir[0] * (p.faceX < 0 ? -1 : 1), ldy = dir[1];
      ctx.save();
      if (blink !== 1) ctx.globalAlpha = blink;
      ctx.translate(p.x, p.y - 2 + hbob);
      if (p.faceX < 0) ctx.scale(-1, 1);
      ctx.translate(-48, -128 * 0.88);
      try { drawHeroBody(ctx, img, style, st, ldx, ldy); ok = true; } catch (e) { }
      ctx.restore();
    }
    if (!ok) {
      ctx.fillStyle = r.hero.color || '#ffd76a'; ctx.strokeStyle = '#5b4636'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y - 26, 18, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // 手里拿的武器模型（12 种武器各一支，握把钉在手上）
    drawHeroWeapon(ctx, r, p);
    if (d && d.flash && (d.flash.alpha || 0) > 0.02) {
      ctx.save(); ctx.globalAlpha = Math.min(0.6, d.flash.alpha); ctx.fillStyle = d.flash.color || '#fff';
      ctx.beginPath(); ctx.ellipse(p.x, p.y - 46, 26, 40, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    if (p.hitT > 0) {
      ctx.save(); ctx.globalAlpha = clamp(p.hitT / 0.2, 0, 1) * 0.5; ctx.fillStyle = '#ff4d4d';
      ctx.beginPath(); ctx.ellipse(p.x, p.y - 46, 28, 42, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    if (r.shield > 0) {
      ctx.save(); ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 3; ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.arc(p.x, p.y - 34, 40, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.15; ctx.fillStyle = '#7fd4ff'; ctx.fill(); ctx.restore();
    }
    if (r.buff && r.buff.frenzyT > 0) {
      ctx.save(); ctx.globalAlpha = 0.5; ctx.strokeStyle = '#ffd84a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y - 30, 44 + Math.sin(performance.now() / 90) * 4, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }

  function drawEnemy(ctx, e, d) {
    var s = e.artScale || 1;
    ctx.fillStyle = 'rgba(40,60,30,0.22)';
    ctx.beginPath(); ctx.ellipse(e.x, e.y + 2, 20 * s, 7 * s, 0, 0, Math.PI * 2); ctx.fill();
    var ok = d ? drawActorEntry(ctx, d, e.x, e.y, ART_MUL, false) : false;
    if (!ok) {
      ctx.fillStyle = e.isBoss ? '#c084fc' : e.isElite ? '#fb923c' : '#f87171'; ctx.strokeStyle = '#5b2a2a'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(e.x, e.y - e.radius * 1.3 * s, e.radius * 1.3 * s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    var w = 48 * s, h = 62 * s;
    // 闪白
    if (d && d.flash && (d.flash.alpha || 0) > 0.02) {
      ctx.save(); ctx.globalAlpha = Math.min(0.55, d.flash.alpha); ctx.fillStyle = d.flash.color || '#fff';
      ctx.beginPath(); ctx.ellipse(e.x, e.y - h * 0.45, w * 0.5, h * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    // 状态染色
    if (e.freezeT > 0) {
      ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = '#9fe8ff';
      ctx.beginPath(); ctx.ellipse(e.x, e.y - h * 0.45, w * 0.5, h * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    } else if (e.frostT > 0) {
      ctx.save(); ctx.globalAlpha = 0.22; ctx.fillStyle = '#9fe8ff';
      ctx.beginPath(); ctx.ellipse(e.x, e.y - h * 0.45, w * 0.5, h * 0.45, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    if (e.burnT > 0) {
      ctx.save(); ctx.globalAlpha = 0.5; ctx.fillStyle = '#ff9a3c';
      for (var b = 0; b < 2; b++) { var bx = e.x + (b ? 1 : -1) * w * 0.26, by = e.y - h * (0.72 + 0.08 * Math.sin(performance.now() / 110 + b));
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + 5, by + 14); ctx.lineTo(bx - 5, by + 14); ctx.closePath(); ctx.fill(); }
      ctx.restore();
    }
    if (e.poisonStacks > 0) {
      ctx.save(); ctx.fillStyle = '#7be07b'; ctx.strokeStyle = '#2f7a2f'; ctx.lineWidth = 1.5;
      for (var ps = 0; ps < Math.min(5, e.poisonStacks); ps++) {
        var px2 = e.x - 12 + ps * 6, py2 = e.y - h - 8;
        ctx.beginPath(); ctx.arc(px2, py2, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }
    if (e.stunT > 0 || e.madT > 0) {
      ctx.save(); ctx.fillStyle = '#ffe066'; ctx.font = 'bold ' + Math.round(18 * Math.max(1, s * 0.8)) + 'px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('✦✦', e.x, e.y - h - 6); ctx.restore();
    }
    // 血条
    var showBar = e.hp < e.maxHp || e.isBoss || e.isElite || e.isSpecial;
    if (showBar && !e.isBoss) {
      var bw = Math.max(26, 40 * s), bh = e.isElite || e.isSpecial ? 5 : 3.5;
      var bx0 = e.x - bw / 2, by0 = e.y - h * 0.98 - 12;
      var frac = clamp(e.hp / e.maxHp, 0, 1);
      ctx.fillStyle = 'rgba(30,24,18,0.62)'; ctx.fillRect(bx0 - 1, by0 - 1, bw + 2, bh + 2);
      ctx.fillStyle = e.isElite || e.isSpecial ? '#ffb14d' : '#ff5f5f'; ctx.fillRect(bx0, by0, bw * frac, bh);
    }
    if (e.isBoss || e.isElite || e.isSpecial) {
      ctx.save(); ctx.font = 'bold 12px "Microsoft YaHei",sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(30,24,18,0.8)';
      var nm = (e.isBoss ? 'BOSS · ' : e.isElite ? ui('hud.eliteLabel') + ' · ' : '') + tr(e.name);
      ctx.strokeText(nm, e.x, e.y - h * 1.04 - 16); ctx.fillStyle = e.isBoss ? '#ffd23f' : '#ffd9a8'; ctx.fillText(nm, e.x, e.y - h * 1.04 - 16);
      ctx.restore();
    }
  }

  function drawFx(ctx, f, p) {
    var prog = f.ttl ? clamp(1 - f.ttl / Math.max(0.05, f.ttl + f.t), 0, 1) : 0;
    var a = 1 - prog;
    switch (f.type) {
      case 'ring': {
        var rr = f.r * (0.55 + 0.45 * prog);
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1) * 0.9; ctx.strokeStyle = f.color || '#fff'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.arc(f.x, f.y, rr, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
        break;
      }
      case 'chain': {
        if (!f.pts || !f.pts.length) break;
        ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.globalAlpha = clamp(a, 0, 1);
        ctx.strokeStyle = f.color || '#bfe6ff'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(f.pts[0].x, f.pts[0].y); for (var i = 1; i < f.pts.length; i++) ctx.lineTo(f.pts[i].x, f.pts[i].y); ctx.stroke();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.6; ctx.stroke(); ctx.restore();
        break;
      }
      case 'slash': {
        var rad0 = (f.ang || 0) * Math.PI / 180;
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.strokeStyle = f.color || '#ffb27a'; ctx.lineWidth = 9; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r || 52, rad0 - 0.62, rad0 + 0.62); ctx.stroke();
        ctx.globalAlpha = clamp(a, 0, 1) * 0.5; ctx.lineWidth = 16; ctx.stroke(); ctx.restore();
        break;
      }
      case 'bolt': {
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.strokeStyle = f.color || '#8fd3ff'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(f.x, f.y - 26); ctx.lineTo(f.x - 5, f.y - 12); ctx.lineTo(f.x + 4, f.y - 8); ctx.lineTo(f.x - 2, f.y + 6); ctx.stroke(); ctx.restore();
        break;
      }
      case 'trail': {
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1) * 0.5; ctx.fillStyle = f.color || '#ffb46b';
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r || 14, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        break;
      }
      case 'warn': {
        ctx.save(); ctx.globalAlpha = 0.35 + 0.3 * Math.abs(Math.sin(performance.now() / 70));
        ctx.strokeStyle = f.color || '#ff5b5b'; ctx.lineWidth = 22; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke();
        ctx.globalAlpha = 0.9; ctx.lineWidth = 2; ctx.strokeStyle = '#ffe0e0';
        ctx.beginPath(); ctx.moveTo(f.x, f.y); ctx.lineTo(f.x2, f.y2); ctx.stroke(); ctx.restore();
        break;
      }
      case 'crit': {
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1); ctx.fillStyle = f.color || '#ffd23f'; ctx.strokeStyle = '#7a4d16'; ctx.lineWidth = 1.5;
        star(ctx, f.x, f.y, 5, 10, 4.5); ctx.fill(); ctx.stroke(); ctx.restore();
        break;
      }
      case 'meteor': {
        ctx.save(); ctx.globalAlpha = clamp(a, 0, 1);
        ctx.fillStyle = 'rgba(255,120,40,0.4)'; ctx.beginPath(); ctx.arc(f.x, f.y, 46, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = f.color || '#ff9a4d'; ctx.beginPath(); ctx.arc(f.x, f.y - (1 - prog) * 90, 18, 0, Math.PI * 2); ctx.fill();
        ctx.restore(); break;
      }
      default: break;
    }
  }
  function star(ctx, cx, cy, spikes, outerR, innerR) {
    var rot = Math.PI / 2 * 3, step = Math.PI / spikes;
    ctx.beginPath(); ctx.moveTo(cx, cy - outerR);
    for (var i = 0; i < spikes; i++) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR); rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR); rot += step;
    }
    ctx.closePath();
  }

  // ---------- HUD ----------
  function updateHud() {
    var r = game.run; if (!r) return; var p = r.player;
    var hpPct = clamp(p.hp / p.maxHp, 0, 1) * 100;
    $('hpFill').style.width = hpPct + '%';
    $('hpText').textContent = Math.max(0, Math.ceil(p.hp)) + ' / ' + Math.round(p.maxHp) + (r.shield > 0 ? ui('hud.shield', { n: Math.round(r.shield) }) : '');
    if (r.shield > 0) $('shFill').style.width = clamp(r.shield / p.maxHp, 0, 1) * hpPct + '%'; else $('shFill').style.width = '0%';
    $('xpFill').style.width = clamp(r.xp / r.xpNext, 0, 1) * 100 + '%';
    $('lvText').textContent = 'Lv ' + r.level;
    var left = Math.max(0, 720 - r.t);
    $('timeText').textContent = fmtTime(left);
    if ($('timeSub')) $('timeSub').textContent = ui('hud.phase', { n: (r.t < 240 ? 1 : r.t < 480 ? 2 : 3) });
    $('killText').textContent = ui('hud.kills', { n: r.kills });
    $('goldText').textContent = ui('hud.gold', { n: r.gold });
    // 武器等级（武器名不显示）
    $('weaponName').innerHTML = '<span>Lv.' + r.weapon.level + (r.weapon.legend ? ui('hud.legend') : '') + '</span>';
    var chips = '';
    var ak = Object.keys(r.weapon.affixes);
    for (var i = 0; i < ak.length; i++) { var ar = game._row('affixes', ak[i]); chips += '<i class="chip aff">' + esc(tr(ar ? ar.name : ak[i])) + (r.weapon.affixes[ak[i]] > 1 ? ' ' + r.weapon.affixes[ak[i]] : '') + '</i>'; }
    if (r.weapon.artifact) chips += '<i class="chip red">' + esc(ui('hud.artifact')) + '</i>';
    $('affixList').innerHTML = chips;
    var rl = '';
    var relN = r.relicList.length;
    rl += '<i class="chip relic">' + esc(ui('hud.relics', { n: relN })) + '</i>';
    var sk = Object.keys(r.setCounts || {});
    for (var s = 0; s < sk.length; s++) rl += '<i class="chip set">' + esc(ui('hud.set', { name: tr(sk[s]), n: r.setCounts[sk[s]] })) + '</i>';
    for (var pn = 0; pn < r.pacts.length; pn++) { var pr = game._row('pacts', r.pacts[pn]); rl += '<i class="chip pact">' + esc(tr(pr ? pr.name : r.pacts[pn])) + '</i>'; }
    $('relicList').innerHTML = rl;
    // 首领条
    if (r.boss && r.boss.alive) {
      $('bossBar').classList.remove('hidden');
      $('bossName').textContent = ui('hud.boss', { name: tr(r.boss.name) }) + (r.boss.enraged ? ui('hud.enraged') : '');
      $('bossFill').style.width = clamp(r.boss.hp / r.boss.maxHp, 0, 1) * 100 + '%';
    } else $('bossBar').classList.add('hidden');
    // 主动道具
    var act = r.active; if (act) {
      $('activeName').textContent = tr(act.name);
      var cdEl = $('activeCd');
      if (act.timer > 0) { cdEl.style.display = 'block'; cdEl.textContent = Math.ceil(act.timer) + 's'; $('btnActive').classList.add('cd'); }
      else { cdEl.style.display = 'none'; $('btnActive').classList.remove('cd'); }
    }
    // 提示条
    var m = r.lastMsg;
    if (m && r.t - m.t < 3.2) {
      var tk = Math.floor(m.t * 10) + m.text + '|' + I18N.lang();
      if (tk !== S.toastKey) { S.toastKey = tk; var tEl = $('toast'); tEl.innerHTML = '<b>' + esc(tr(m.tag)) + '</b>' + esc(tr(m.text)); tEl.classList.add('show'); }
    } else { $('toast').classList.remove('show'); }
  }

  // ---------- 弹窗（升级 / 契约 / 词条商 / 商人 / 暂停 / 结算）：由 GM016 PanelHost 统一管栈 ----------
  function syncModal(force) {
    if (!PANELS) return;
    if (S.screen !== 'game') { S.modalKey = ''; PANELS.closeAll(); return; }
    if (game.phase === 'result') {
      var res = game.result;
      if (!res) { S.modalKey = ''; PANELS.closeAll(); return; }
      var rkey = 'result|' + res.time + '|' + res.result + '|' + res.kills + '|' + I18N.lang();
      S.modalKey = rkey;
      PANELS.open('result', { key: rkey }, { replace: true, force: !!force });
      return;
    }
    var r = game.run;
    if (r.paused && !r.pending) {
      var pkey = 'pause|' + I18N.lang();
      S.modalKey = pkey;
      PANELS.open('pause', { key: pkey }, { replace: true, force: !!force });
      return;
    }
    var pd = r.pending;
    if (!pd) {
      if (S.modalKey) S.modalKey = '';
      PANELS.closeAll();
      return;
    }
    if (!pd._uid) pd._uid = ++uidSeq;
    var key = pd._uid + '|' + (pd.rerolls || 0) + '|' + (pd.cards ? pd.cards.map(function (c) { return c.id + c.next; }).join(',') : '') + '|' + r.gold + '|' + Math.floor(r.player.hp) + '|' + I18N.lang();
    var pid = pd.type === 'levelup' ? 'levelup' : pd.type === 'pact' ? 'pact' : pd.type === 'affixpick' ? 'affixpick' : pd.type === 'merchant' ? 'merchant' : '';
    if (!pid) { S.modalKey = ''; PANELS.closeAll(); return; }
    S.modalKey = key;
    PANELS.open(pid, { key: key }, { replace: true, force: !!force });
  }
  var uidSeq = 0;
  function kindLabel(kind) {
    var key = 'kind.' + kind;
    var s = ui(key);
    return s === key ? kind : s;
  }

  function cardHtml(c) {
    var badge = c.isNew ? '<em class="new">' + esc(ui('modal.new')) + '</em>' : (c.next && c.level ? '<em class="up">Lv' + c.level + ' → ' + c.next + '</em>' : '');
    var lvTag = c.kind === 'affix' ? '<span class="lvtag">' + (c.level ? 'Lv' + c.level + '→' + c.next : 'Lv1') + ' / ' + (c.maxLevel || 5) + '</span>' : '';
    return '<div class="card" style="--tc:' + (c.color || '#c8d0dc') + '">' +
      '<div class="card-top"><span class="kind k-' + c.kind + '">' + esc(kindLabel(c.kind)) + '</span>' + badge + lvTag + '</div>' +
      '<div class="card-name">' + esc(tr(c.name)) + '</div>' +
      '<div class="card-desc">' + esc(tr(c.desc || '')) + '</div>' +
      (c.good ? '<div class="card-good">✦ ' + esc(tr(c.good)) + '</div>' : '') +
      (c.bad ? '<div class="card-bad">✧ ' + esc(tr(c.bad)) + '</div>' : '') +
      (c.mythic ? '<div class="card-myth">' + esc(ui('modal.mythicNote')) + '</div>' : '') +
      '</div>';
  }

  function buildLevelup(ov, pd) {
    var html = '<div class="modal"><div class="modal-title">' + esc(tr(pd.title || ui('modal.levelTitle'))) + '</div><div class="cards c' + Math.min(4, pd.cards.length) + '">';
    for (var i = 0; i < pd.cards.length; i++) html += '<button class="card-btn" data-i="' + i + '">' + cardHtml(pd.cards[i]) + '</button>';
    html += '</div><div class="modal-foot"><button class="btn ghost" id="btnReroll"' + (pd.rerolls > 0 ? '' : ' disabled') + '>' + esc(ui('modal.reroll', { n: (pd.rerolls || 0) })) + '</button></div></div>';
    ov.innerHTML = html;
    var btns = ov.querySelectorAll('.card-btn');
    for (var b = 0; b < btns.length; b++) btns[b].addEventListener('click', function () { game.chooseCard(+this.getAttribute('data-i')); syncModal(true); });
    var rr = $('btnReroll'); if (rr) rr.addEventListener('click', function () { if (game.rerollCards().ok) syncModal(true); });
  }
  function buildPact(ov, pd) {
    var html = '<div class="modal"><div class="modal-title pact">' + esc(tr(pd.title || ui('modal.pactTitle'))) + '</div><div class="modal-sub">' + esc(ui('modal.pactSub')) + '</div><div class="cards c' + Math.min(4, pd.cards.length) + '">';
    for (var i = 0; i < pd.cards.length; i++) html += '<button class="card-btn" data-i="' + i + '">' + cardHtml(pd.cards[i]) + '</button>';
    html += '</div><div class="modal-foot"><button class="btn ghost" id="btnSkip">' + esc(ui('modal.skipPact')) + '</button></div></div>';
    ov.innerHTML = html;
    var btns = ov.querySelectorAll('.card-btn');
    for (var b = 0; b < btns.length; b++) btns[b].addEventListener('click', function () { game.choosePact(+this.getAttribute('data-i')); syncModal(true); });
    $('btnSkip').addEventListener('click', function () { game.choosePact(-1); syncModal(true); });
  }
  function buildAffixPick(ov, pd) {
    var html = '<div class="modal"><div class="modal-title">' + esc(tr(pd.title || ui('modal.affixTitle'))) + '</div><div class="cards c' + Math.min(4, pd.cards.length) + '">';
    for (var i = 0; i < pd.cards.length; i++) html += '<button class="card-btn" data-i="' + i + '">' + cardHtml(pd.cards[i]) + '</button>';
    html += '</div><div class="modal-foot"><button class="btn ghost" id="btnSkip">' + esc(ui('modal.skip')) + '</button></div></div>';
    ov.innerHTML = html;
    var btns = ov.querySelectorAll('.card-btn');
    for (var b = 0; b < btns.length; b++) btns[b].addEventListener('click', function () { game.chooseAffixPick(+this.getAttribute('data-i')); syncModal(true); });
    $('btnSkip').addEventListener('click', function () { game.chooseAffixPick(-1); syncModal(true); });
  }
  function buildMerchant(ov, pd) {
    var r = game.run;
    var html = '<div class="modal"><div class="modal-title">' + esc(tr(pd.title || ui('modal.merchantTitle'))) + '</div><div class="modal-sub">' + esc(tr(pd.text || '')) + '　<span class="goldnow">' + esc(ui('modal.merchantGold', { n: r.gold })) + '</span></div><div class="shop">';
    for (var i = 0; i < pd.options.length; i++) {
      var o = pd.options[i]; var can = r.gold >= o.cost;
      html += '<button class="shop-item' + (can ? '' : ' off') + '" data-k="' + esc(o.key) + '"><b>' + esc(tr(o.name)) + '</b><small>' + esc(tr(o.desc)) + '</small><em>' + esc(ui('modal.cost', { n: o.cost })) + '</em></button>';
    }
    html += '</div><div class="modal-foot"><button class="btn ghost" id="btnLeave">' + esc(ui('modal.leave')) + '</button></div></div>';
    ov.innerHTML = html;
    var btns = ov.querySelectorAll('.shop-item');
    for (var b = 0; b < btns.length; b++) btns[b].addEventListener('click', function () {
      var res = game.merchantBuy(this.getAttribute('data-k'));
      if (!res || !res.ok) { this.classList.add('shake'); var self = this; setTimeout(function () { self.classList.remove('shake'); }, 350); return; }
      syncModal(true);
    });
    $('btnLeave').addEventListener('click', function () { var rr = game.run; if (rr.pending && rr.pending.type === 'merchant') { rr.pending = null; } syncModal(true); });
  }
  function buildPause(ov) {
    ov.innerHTML = '<div class="modal small"><div class="modal-title">' + esc(ui('pause.title')) + '</div>' +
      '<div class="pause-stats"><div>' + esc(ui('pause.survived', { t: fmtTime(game.run.t) })) + '</div><div>' + esc(ui('pause.kills', { n: game.run.kills })) + '</div><div>' + esc(ui('pause.level', { n: game.run.level })) + '</div></div>' +
      '<div class="modal-btns"><button class="btn" id="btnResume">' + esc(ui('pause.resume')) + '</button><button class="btn ghost" id="btnSettingsPause">' + esc(ui('title.settings')) + '</button><button class="btn ghost" id="btnQuit">' + esc(ui('pause.quit')) + '</button></div></div>';
    $('btnResume').addEventListener('click', function () { game.pause(false); syncModal(true); });
    $('btnSettingsPause').addEventListener('click', function () { if (settingsPanel) settingsPanel.open(); });
    $('btnQuit').addEventListener('click', function () { game.pause(false); backToTitle(); });
  }
  function buildResult(ov) {
    var res = game.result; if (!res) return;
    var win = res.result === 'win';
    ov.innerHTML = '<div class="modal result ' + (win ? 'win' : 'lose') + '">' +
      '<div class="res-title">' + esc(win ? ui('result.win') : ui('result.lose')) + '</div>' +
      '<div class="res-sub">' + esc(tr(res.heroName)) + ' · ' + esc(tr(res.weaponName)) + ' · ' + esc(ui('result.diff', { diff: tr(res.diffName) })) + '</div>' +
      '<div class="res-grid">' +
      '<div><span>' + esc(ui('result.time')) + '</span><b>' + fmtTime(res.time) + '</b></div>' +
      '<div><span>' + esc(ui('result.kills')) + '</span><b>' + res.kills + '</b></div>' +
      '<div><span>' + esc(ui('result.level')) + '</span><b>Lv ' + res.level + '</b></div>' +
      '<div><span>' + esc(ui('result.bosses')) + '</span><b>' + res.bosses + ' / 3</b></div>' +
      '</div>' +
      '<div class="res-gold">' + esc(ui('result.gold')) + ' <b>+' + res.gold + '</b></div>' +
      '<div class="modal-btns"><button class="btn" id="btnAgain">' + esc(ui('result.again')) + '</button><button class="btn ghost" id="btnCamp">' + esc(ui('result.camp')) + '</button></div></div>';
    $('btnAgain').addEventListener('click', function () { startGame(); });
    $('btnCamp').addEventListener('click', function () { backToTitle(); });
  }

  // ---------- 语言切换后的整屏刷新 ----------
  function applyLanguage(lang) {
    if (!game) return;
    document.documentElement.lang = lang || I18N.lang();
    if (S.screen === 'title') {
      fillTitle();
      var bs = $('btnStart');
      if (bs && !bs.disabled) bs.textContent = ui('title.start');
    } else {
      S.modalKey = '';
      S.toastKey = '';
      applySkillPanel();
      updateHud();
      syncModal(true);
    }
  }

  // ---------- 启动 ----------
  function boot() {
    var cores = { GM001: global.GM001Core, GM007: global.GM007Core, GM018: global.GM018Core, GM021: global.GM021, GM022: global.GM022, GM056: global.GM056 };
    var st = null; try { st = global.localStorage; st.getItem('__t'); } catch (e) { st = null; }
    if (!st) st = global.GM001Core.createMemoryStorage();
    sfx = global.Sfx ? new global.Sfx() : null;
    game = MG.createGame({ cores: cores, tables: global.MG_TABLES, frames: global.MG_HERO_FRAMES, storage: st, seed: (Date.now() & 0x7fffffff), sound: playSfx });
    initPanelCapability();
    initSettingsPanel();
    // 音效解锁：首次 pointerdown / keydown 时创建 AudioContext；按钮/英雄卡/武器卡点击播暗潮 click
    function unlockSfx() { if (sfx) sfx.unlock(); }
    global.addEventListener('pointerdown', unlockSfx, { passive: true });
    global.addEventListener('keydown', unlockSfx);
    document.addEventListener('click', function (e) {
      if (!sfx) return;
      sfx.unlock();
      var t = e.target;
      var hit = t && t.closest ? t.closest('button, .hero-card, .wcard') : null;
      if (hit) sfx.play('click');
    }, true);
    document.addEventListener('visibilitychange', function () {
      if (!sfx) return;
      if (document.hidden) sfx.suspend(); else sfx.resume();
    });
    global.__mgGame = game; // 调试 / 验收探针用
    global.__mgPanels = PANELS; // GM016 面板能力探针
    global.__mgImgOk = IMG_OK;
    global.__mgImg = IMG;
    global.__mgRefresh = function () { if (S.screen === 'game') { syncModal(true); updateHud(); } }; // 验收探针用：手动刷一次弹窗/HUD
    global.__mgWeaponArt = drawWeaponModel; // 验收探针用：画武器模型预览
    global.__mgHeroWalk = HERO_WALK;        // 验收探针用：八方向腿步步态
    global.__mgRender = renderGame;         // 验收探针用：手动渲染一帧
    global.__mgApplyLanguage = applyLanguage;
    global.__mgOnLangChange = applyLanguage;
    global.__mgSettings = settingsPanel; // GM057 设置面板探针
    S.weaponId = MG.WEAPON_BY_HERO[S.heroId] || 'pistol';
    $('btnSettingsTitle').addEventListener('click', function () { if (settingsPanel) settingsPanel.open(); });
    $('btnStart').addEventListener('click', startGame);
    bindInput();
    $('btnStart').disabled = true; $('btnStart').textContent = ui('title.loading');
    preloadImages(function () {
      $('btnStart').disabled = false; $('btnStart').textContent = ui('title.start');
      $('loadingTip').classList.add('hidden');
      if (S.screen === 'title') fillTitle();
    });
    applySkillPanel();
    fillTitle();
    global.requestAnimationFrame(frame);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(window);