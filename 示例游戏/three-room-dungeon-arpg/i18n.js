/* 《三间地牢 ARPG》中英文切换（基于通用模块 GM028 i18n.text）
 * 作用：集中管理界面文案与核心数据英文名，提供语言切换按钮、语言记忆、文本翻译与变更通知。
 * 依赖：vendor/gm028_i18n_text_core.js（window.GM028.TextTable）。
 */
(function (global) {
  'use strict';

  var UI_TEXTS = {
    "doc.title": { "zh-CN": "三间地牢 ARPG · 四英雄讨伐魔龙", en: "Three-Room Dungeon ARPG · Four Heroes vs. the Demon Dragon" },
    "lang.aria": { "zh-CN": "切换到英文 / Switch to English", en: "切换到中文 / Switch to Chinese" },

    // 顶部标题与按钮
    "head.eyebrow": { "zh-CN": "GM001–GM022 标准核实接 · 俯视角 2D ARPG 小样 v1.2.0", en: "GM001–GM022 Standard Modules · Top-Down 2D ARPG Demo v1.2.0" },
    "head.title": { "zh-CN": "三间地牢 · 四英雄讨伐魔龙", en: "Three-Room Dungeon · Four Heroes vs. the Demon Dragon" },
    "head.sub": { "zh-CN": "4 名英雄（近战持武器）× 5 种怪物 × 1 个四向多帧 BOSS｜24×15 大场景三间房：入口厅 → 怪物巢穴 → 龙巢", en: "4 heroes (armed melee) × 5 monsters × 1 four-direction animated boss | 24×15 three-room dungeon: Entrance Hall → Monster Den → Dragon Lair" },
    "btn.continue": { "zh-CN": "继续存档", en: "Continue" },
    "btn.settings": { "zh-CN": "设置", en: "Settings" },
    "btn.pause": { "zh-CN": "暂停 P", en: "Pause P" },
    "btn.resume": { "zh-CN": "继续 P", en: "Resume P" },
    "btn.restart": { "zh-CN": "重开 R", en: "Restart R" },
    "btn.continueRoom": { "zh-CN": "继续存档 · 第 {room} 间{hero}", en: "Continue · Room {room}{hero}" },
    "btn.continueTitle": { "zh-CN": "读取 GM001 存档，从上一间清场后的下一间继续", en: "Load the GM001 save and continue from the next room after the last cleared room" },

    // HUD 初始值 / 动态值
    "hud.roomInit": { "zh-CN": "第 1/3 间 · 入口厅", en: "Room 1/3 · Entrance Hall" },
    "hud.aliveInit": { "zh-CN": "存活 4/4", en: "Alive 4/4" },
    "hud.stateInit": { "zh-CN": "状态 站立", en: "State: Stand" },
    "hud.room": { "zh-CN": "第 {n}/{total} 间 · {room}", en: "Room {n}/{total} · {room}" },
    "hud.alive": { "zh-CN": "存活 {alive}/{total}", en: "Alive {alive}/{total}" },
    "hud.state": { "zh-CN": "状态 {state}", en: "State: {state}" },
    "hero.defaultName": { "zh-CN": "银甲剑士", en: "Silver Knight" },
    "boss.defaultName": { "zh-CN": "深渊魔龙", en: "Abyss Dragon" },
    "boss.phase1": { "zh-CN": "一阶段", en: "Phase 1" },
    "boss.phase2": { "zh-CN": "二阶段 · 狂暴", en: "Phase 2 · Enraged" },
    "boss.markerTitle": { "zh-CN": "55% 进入二阶段", en: "Phase 2 at 55% HP" },
    "portal.banner": { "zh-CN": "清场！传送门已开启 · 走向顶部金色光圈 ↑", en: "Room cleared! Portal open · Head to the golden ring at the top ↑" },
    "pause.title": { "zh-CN": "已暂停", en: "Paused" },
    "pause.sub": { "zh-CN": "按 P 或点击右上角「继续 P」恢复战斗", en: "Press P or click “Resume P” at the top right to resume" },

    // 操作说明 / 触屏按钮
    "legend.arrows": { "zh-CN": "方向键 移动", en: "Arrow keys to move" },
    "legend.run": { "zh-CN": "跑步", en: "Run" },
    "legend.mouseAttack": { "zh-CN": "鼠标左键 攻击", en: "Left click to attack" },
    "legend.dodge": { "zh-CN": "闪避", en: "Dodge" },
    "legend.jump": { "zh-CN": "跳跃", en: "Jump" },
    "legend.hero": { "zh-CN": "换英雄", en: "Switch hero" },
    "legend.restart": { "zh-CN": "重开", en: "Restart" },
    "action.attackKey": { "zh-CN": "攻击 J", en: "Attack J" },
    "action.dodgeKey": { "zh-CN": "闪避 K", en: "Dodge K" },
    "action.jumpKey": { "zh-CN": "跳跃 Space", en: "Jump Space" },
    "touch.controls": { "zh-CN": "触屏操作", en: "Touch controls" },
    "dir.up": { "zh-CN": "上", en: "Up" },
    "dir.left": { "zh-CN": "左", en: "Left" },
    "dir.down": { "zh-CN": "下", en: "Down" },
    "dir.right": { "zh-CN": "右", en: "Right" },
    "action.attack": { "zh-CN": "攻击", en: "Attack" },
    "action.dodge": { "zh-CN": "闪避", en: "Dodge" },
    "action.jump": { "zh-CN": "跳跃", en: "Jump" },
    "action.run": { "zh-CN": "跑步", en: "Run" },

    // 侧栏面板
    "panel.heroes": { "zh-CN": "出战人物", en: "Heroes" },
    "panel.heroesNote": { "zh-CN": "一套 4 人 · 1–4 切换（重新开局）", en: "4 heroes · 1–4 to switch (restarts run)" },
    "hero.attack": { "zh-CN": "攻击", en: "Attack" },
    "hero.defense": { "zh-CN": "防御", en: "Defense" },
    "hero.weapon": { "zh-CN": "武器", en: "Weapon" },
    "hero.btnTitle": { "zh-CN": "{name}（{tag}）· 点击切换并重新开局", en: "{name} ({tag}) · Click to switch and restart" },
    "panel.state": { "zh-CN": "英雄状态机 · GM021", en: "Hero State Machine · GM021" },
    "state.setNote": { "zh-CN": "10 态动作集", en: "10-state action set" },
    "state.defaultBadge": { "zh-CN": "站立", en: "Stand" },
    "state.line1Html": { "zh-CN": "动作 <b>{state}</b> · 帧 <b class=\"mono\">{frame}/{total}</b> · 动作时长 <b class=\"mono\">{dur}s</b>", en: "Action <b>{state}</b> · Frame <b class=\"mono\">{frame}/{total}</b> · Duration <b class=\"mono\">{dur}s</b>" },
    "state.line2Html": { "zh-CN": "窗口 <b>{windows}</b> · 无敌 <b>{invuln}</b>", en: "Windows <b>{windows}</b> · Invulnerable <b>{invuln}</b>" },
    "state.yes": { "zh-CN": "是", en: "Yes" },
    "state.no": { "zh-CN": "否", en: "No" },
    "panel.ai": { "zh-CN": "怪物 AI · GM020", en: "Monster AI · GM020" },
    "ai.rangeOff": { "zh-CN": "AI 范围：关", en: "AI Range: Off" },
    "ai.rangeOn": { "zh-CN": "AI 范围：开", en: "AI Range: On" },
    "ai.summaryDefault": { "zh-CN": "主动怪 / 被动怪 / 听觉 / 群体呼叫 / BOSS 双阶段", en: "Active / Passive / Hearing / Pack Call / Boss Two-Phase" },
    "ai.summaryAlive": { "zh-CN": "存活 {alive} / {total} · 主动 / 被动 / 听觉 / 群体呼叫 / 双阶段", en: "Alive {alive} / {total} · Active / Passive / Hearing / Pack Call / Two-Phase" },
    "enemy.metrics": { "zh-CN": " · 警戒 {alert} / 追击 {chase} / 攻击 {attack}", en: " · Alert {alert} / Chase {chase} / Attack {attack}" },
    "enemy.defeated": { "zh-CN": "（已击败）", en: " (Defeated)" },
    "panel.log": { "zh-CN": "战斗日志", en: "Combat Log" },
    "panel.logNote": { "zh-CN": "最近 6 条", en: "Latest 6" },

    // 页脚
    "footer.modulesLabel": { "zh-CN": "标准模块实接：", en: "Standard modules: " },
    "footer.modules": { "zh-CN": "GM001 存档 / GM007 战斗结算 / GM018 角色美术 / GM019 场景美术 / GM020 怪物感知行为 / GM021 动作状态机 / GM022 攻击命中与阻挡。", en: "GM001 Save / GM007 Combat Resolution / GM018 Character Art / GM019 Scene Art / GM020 Enemy Perception & Behavior / GM021 Action State Machine / GM022 Hit Detection & Blocking." },
    "footer.assetsLabel": { "zh-CN": "素材：", en: "Assets: " },
    "footer.assets": { "zh-CN": "Superpowers Asset Packs（CC0 1.0，Pixel-boy / Sparklin Labs）· 4 英雄 + 5 怪 + 四向多帧魔龙 BOSS + 近战武器小图（长剑 / 战斧 / 战锤）+ 地牢块。", en: "Superpowers Asset Packs (CC0 1.0, Pixel-boy / Sparklin Labs) · 4 heroes + 5 monsters + four-direction animated dragon boss + melee weapon sprites (longsword / axe / hammer) + dungeon tiles." },

    // 开始界面
    "start.aria": { "zh-CN": "开始界面", en: "Start Screen" },
    "start.kicker": { "zh-CN": "GM001–GM022 标准核实接 · 俯视角 2D ARPG 小样 v1.2.0", en: "GM001–GM022 Standard Modules · Top-Down 2D ARPG Demo v1.2.0" },
    "start.titleHtml": { "zh-CN": "三间<span>地牢</span>", en: "Three-Room <span>Dungeon</span>" },
    "start.sub": { "zh-CN": "四英雄讨伐深渊魔龙 · 三间房连续推进：入口厅 → 怪物巢穴 → 龙巢", en: "Four heroes vs. the Abyss Dragon · Three rooms in sequence: Entrance Hall → Monster Den → Dragon Lair" },
    "start.begin": { "zh-CN": "开始游戏", en: "Start Game" },
    "start.feat1": { "zh-CN": "24×15 大场景 · 相机跟随", en: "24×15 map · Camera follow" },
    "start.feat2": { "zh-CN": "近战英雄持武器挥砍", en: "Melee heroes swing real weapons" },
    "start.feat3": { "zh-CN": "BOSS 待机 + 八向位移多帧", en: "Boss idle + 8-way animated movement" },
    "start.feat4": { "zh-CN": "GM020 主动 / 被动 · 群体呼叫 · 双阶段", en: "GM020 active / passive · pack call · two phases" },
    "start.hint1": { "zh-CN": "WASD / 方向键 移动 · J / 鼠标左键 攻击 · K 闪避 · Space 跳跃 · Shift 跑步 · 1–4 选英雄 · P 暂停", en: "WASD / Arrow keys Move · J / Left click Attack · K Dodge · Space Jump · Shift Run · 1–4 Pick hero · P Pause" },
    "start.hint2": { "zh-CN": "手机端：使用下方方向键与攻击 / 闪避 / 跳跃按钮", en: "Mobile: use the D-pad and Attack / Dodge / Jump buttons below" },
    "startHero.stats": { "zh-CN": "HP {hp} · 攻 {atk} · 防 {def}", en: "HP {hp} · ATK {atk} · DEF {def}" },
    "startHero.weapon": { "zh-CN": "武器：{weapon}", en: "Weapon: {weapon}" },
    "startHero.ranged": { "zh-CN": "远程 · 箭矢", en: "Ranged · Arrow" },

    // 提示条
    "toast.heroSwitch": { "zh-CN": "切换英雄：{name} · 从第一间重新开始", en: "Hero switched: {name} · Restarting from Room 1" },
    "toast.huntStart": { "zh-CN": "开始讨伐 · {name}", en: "Hunt begins · {name}" },
    "toast.continue": { "zh-CN": "读取 GM001 存档 · 继续第 {room} 间 {roomName}", en: "Loaded GM001 save · Continue Room {room} {roomName}" },
    "toast.restart": { "zh-CN": "重新开始 · {name}", en: "Restarted · {name}" },

    // 结算遮罩
    "result.cleared": { "zh-CN": "DUNGEON CLEARED", en: "DUNGEON CLEARED" },
    "result.defeatedKicker": { "zh-CN": "DEFEATED", en: "DEFEATED" },
    "result.winTitle": { "zh-CN": "魔龙讨伐成功！", en: "Dragon Slain!" },
    "result.loseTitle": { "zh-CN": "英雄倒下了", en: "The Hero Has Fallen" },
    "result.winSub": { "zh-CN": "三间地牢全部清空 · 通关英雄：{hero}", en: "All three rooms cleared · Victor: {hero}" },
    "result.loseSub": { "zh-CN": "在「{room}」倒下 · 按 R 重开或换英雄再战", en: "Fell in “{room}” · Press R to restart or switch heroes" },
    "result.time": { "zh-CN": "用时", en: "Time" },
    "result.kills": { "zh-CN": "击杀", en: "Kills" },
    "result.hits": { "zh-CN": "命中", en: "Hits" },
    "result.damageTaken": { "zh-CN": "承伤", en: "Damage Taken" },
    "result.dodges": { "zh-CN": "闪避", en: "Dodges" },
    "result.again": { "zh-CN": "再来一局 (R)", en: "Play Again (R)" },
    "result.switchHero": { "zh-CN": "换个英雄", en: "Switch Hero" },
    "result.backTitle": { "zh-CN": "返回标题", en: "Back to Title" },

    // Canvas 文本
    "canvas.bossPhase1": { "zh-CN": "一阶段", en: "Phase 1" },
    "canvas.bossPhase2": { "zh-CN": "二阶段·狂暴", en: "Phase 2 · Enraged" },
    "canvas.aoeWarning": { "zh-CN": "红圈预警 · 远离", en: "AoE Warning · Move Away" },
    "canvas.dodge": { "zh-CN": "闪避", en: "DODGE" },
    "canvas.crit": { "zh-CN": "暴击 ", en: "CRIT " },
    "canvas.portal": { "zh-CN": "传送门", en: "Portal" },

    "error.coreMissing": { "zh-CN": "核心脚本 dungeon_core.js 加载失败", en: "Failed to load core script dungeon_core.js" }
  };

  // 核心数据与动态文案：以中文原文为键的英文词条表（缺失项回退中文）
  var EN = {
    // 英雄
    "银甲剑士": "Silver Knight", "剑士": "Knight", "均衡": "Balanced",
    "长剑": "Longsword", "近战扇形 · 攻守均衡": "Melee arc · Balanced offense and defense",
    "赤焰狂战": "Crimson Berserker", "狂战": "Berserker", "高攻": "High Damage",
    "双刃战斧": "Dual-Blade Axe", "近战重砍 · 玻璃大炮": "Heavy melee · Glass cannon",
    "苍蓝游侠": "Azure Ranger", "游侠": "Ranger", "远程": "Ranged", "长弓": "Longbow",
    "远程箭矢 · 自动瞄准最近敌人": "Ranged arrows · Auto-aim nearest enemy",
    "金甲守卫": "Golden Guardian", "守卫": "Guardian", "坦克": "Tank",
    "战锤": "Warhammer", "近战横扫 · 血厚防高": "Melee sweep · High HP and defense",

    // 怪物
    "史莱姆": "Slime", "火魔": "Imp", "幽灵": "Ghost", "毒蛛": "Venom Spider", "食人魔": "Ogre", "深渊魔龙": "Abyss Dragon",

    // 房间
    "入口厅": "Entrance Hall",
    "史莱姆（被动）· 火魔（主动视锥）": "Slime (passive) · Imp (active sight cone)",
    "怪物巢穴": "Monster Den",
    "幽灵 · 毒蛛（听觉）· 食人魔（群体呼叫）": "Ghost · Venom Spider (hearing) · Ogre (pack call)",
    "龙巢": "Dragon Lair",
    "深渊魔龙 · 双阶段 BOSS（55% 血进入狂暴）": "Abyss Dragon · Two-phase boss (enrages at 55% HP)",

    // 动作 / 行为 / 画像 / 原因
    "站立": "Stand", "行走": "Walk", "跑步": "Run", "跳跃": "Jump", "攻击": "Attack",
    "受击": "Hit", "倒地": "Knockdown", "死亡": "Dead", "闪避": "Dodge", "起身": "Get Up",
    "施法": "Cast", "防御": "Guard", "下落": "Fall", "落地": "Land",
    "待机": "Idle", "警戒": "Alert", "巡逻": "Patrol", "调查": "Investigate",
    "搜索": "Search", "追击": "Chase", "返回": "Return",
    "史莱姆 · 被动怪（挨打才追）": "Slime · Passive (chases only when hit)",
    "火魔 · 主动怪（视锥 + 警戒）": "Imp · Active (sight cone + alert)",
    "幽灵 · 主动怪": "Ghost · Active",
    "毒蛛 · 主动 + 听觉": "Venom Spider · Active + Hearing",
    "食人魔 · 主动 + 群体呼叫": "Ogre · Active + Pack Call",
    "深渊魔龙 · 一阶段": "Abyss Dragon · Phase 1",
    "深渊魔龙 · 二阶段狂暴": "Abyss Dragon · Phase 2 Enraged",
    "史莱姆（被动）": "Slime (Passive)", "火魔（主动）": "Imp (Active)",
    "幽灵（主动）": "Ghost (Active)", "毒蛛（主动·听觉）": "Venom Spider (Active · Hearing)",
    "食人魔（精英·群体呼叫）": "Ogre (Elite · Pack Call)",
    "视锥发现": "Spotted by sight cone", "进入攻击距离": "Entered attack range",
    "同伴呼叫": "Called by ally", "听到噪音": "Heard noise", "搜索结束": "Search ended",
    "丢失目标": "Lost target", "受击挑衅": "Provoked by damage", "阶段切换": "Phase switch",

    // 攻击定义（内部名称，一并翻译备用）
    "主角近战扇形": "Hero melee arc", "主角箭矢": "Hero arrow", "怪物近战": "Monster melee",
    "食人魔重砸": "Ogre slam", "魔龙横扫": "Dragon sweep", "火魔火球": "Imp fireball",
    "魔龙火球": "Dragon fireball", "魔龙震地": "Dragon ground slam",
    "三间地牢 ARPG · CC0 石砖包": "Three-Room Dungeon ARPG · CC0 Stone Brick Pack",
    "石砖地牢 · CC0": "Stone Brick Dungeon · CC0",

    // 日志标签与固定日志
    "开局": "Start", "传送门": "Portal", "BOSS": "Boss", "击杀": "Kill",
    "失败": "Defeat", "清场": "Cleared", "胜利": "Victory", "存档": "Save",
    "魔龙抬爪蓄力 · 红圈震地预警": "Dragon raises a claw · Ground-slam warning",
    "魔龙张口 · 三连火球": "Dragon opens its maw · Triple fireball",
    "深渊魔龙进入二阶段 · 狂暴！三连火球 + 红圈震地": "Abyss Dragon enters Phase 2 · Enraged! Triple fireball + ground slam",
    "深渊魔龙倒下！三间地牢通关": "The Abyss Dragon falls! Three-room dungeon cleared"
  };

  var T = global.GM028 && global.GM028.TextTable ? global.GM028.TextTable : null;
  if (!T) {
    // 兜底：模块未加载时保持中文可用，不让游戏白屏
    global.ARPGI18N = {
      lang: function () { return 'zh-CN'; },
      isEn: function () { return false; },
      t: function (key, vars) {
        var e = UI_TEXTS[key];
        var s = (e && e['zh-CN']) || key;
        if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); });
        return s;
      },
      tr: function (s) { return s == null ? '' : String(s); },
      toggle: function () { }, setLanguage: function () { }, onChange: function () { return function () { }; }
    };
    return;
  }

  var storage = null;
  try { storage = global.localStorage; } catch (e) { storage = null; }
  var i18n = new T({ 'zh-CN': '中文', en: 'English' }, 'zh-CN', { storage: storage, storageKey: 'three_room_dungeon_arpg.lang' });
  i18n.registerBatch(UI_TEXTS);

  function isEn() { return i18n.currentLanguage() === 'en'; }

  function tr(text) {
    if (text === null || text === undefined) return '';
    var s = String(text);
    if (!isEn()) return s;
    if (Object.prototype.hasOwnProperty.call(EN, s)) return EN[s];
    var m;
    if ((m = /^进入 (.+?) · (.+)$/.exec(s))) return 'Entered ' + tr(m[1]) + ' · ' + tr(m[2]);
    if ((m = /^穿过传送门 → (.+)$/.exec(s))) return 'Through the portal → ' + tr(m[1]);
    if ((m = /^(.+?) 倒在了 (.+?) · 按 R 重开$/.exec(s))) return tr(m[1]) + ' fell in ' + tr(m[2]) + ' · Press R to restart';
    if ((m = /^(.+?) 被击败$/.exec(s))) return tr(m[1]) + ' defeated';
    if ((m = /^(.+?) 清场！生命回复 \+(\d+) · 传送门已开启$/.exec(s))) return tr(m[1]) + ' cleared! HP restored +' + m[2] + ' · Portal opened';
    if ((m = /^(.+?) 群体呼叫！(\d+) 名同伴进入追击$/.exec(s))) return tr(m[1]) + ' calls for help! ' + m[2] + ' allies join the chase';
    if ((m = /^从 GM001 存档继续 · 第 (\d+) 间 (.+)$/.exec(s))) return 'Resumed from GM001 save · Room ' + m[1] + ' ' + tr(m[2]);
    if ((m = /^释放失败: (.+)$/.exec(s))) return 'Cast failed: ' + m[1];
    if ((m = /^tick 失败: (.+)$/.exec(s))) return 'tick failed: ' + m[1];
    if ((m = /^Boss 阶段切换失败: (.+)$/.exec(s))) return 'Boss phase switch failed: ' + m[1];
    return s;
  }

  function syncLangUI() {
    if (!global.document) return;
    var lang = i18n.currentLanguage();
    var nodes = global.document.querySelectorAll('.lang-btn');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('data-lang', lang);
      var aria = i18n.t('lang.aria');
      nodes[i].setAttribute('title', aria);
      nodes[i].setAttribute('aria-label', aria);
    }
    global.document.documentElement.lang = lang;
    if (global.document.title !== undefined) global.document.title = i18n.t('doc.title');
    var st = global.document.getElementById('start-title');
    if (st) st.innerHTML = i18n.t('start.titleHtml');
  }

  function initButtons() {
    if (!global.document) return;
    var nodes = global.document.querySelectorAll('.lang-btn');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i]._arpgLangBound) continue;
      nodes[i]._arpgLangBound = true;
      nodes[i].addEventListener('click', function () { i18n.toggleLanguage(); });
    }
    syncLangUI();
  }

  i18n.onChange(function (ev) {
    syncLangUI();
    if (typeof global.__arpgOnLangChange === 'function') global.__arpgOnLangChange(ev.language);
  });

  if (global.document) {
    i18n.bindDom(global.document);
    initButtons();
  }

  global.ARPGI18N = {
    table: i18n,
    lang: function () { return i18n.currentLanguage(); },
    isEn: isEn,
    t: function (key, vars) { return i18n.t(key, vars); },
    tr: tr,
    toggle: function () { return i18n.toggleLanguage(); },
    setLanguage: function (lang) { return i18n.setLanguage(lang); },
    onChange: function (fn) { return i18n.onChange(fn); }
  };
})(window);