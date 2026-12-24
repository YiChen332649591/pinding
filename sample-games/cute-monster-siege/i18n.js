/* 《萌怪围城》中英文切换（基于通用模块 GM028 i18n.text）
 * 作用：集中管理界面文案与数据表英文名，提供语言切换按钮、语言记忆、文本翻译与变更通知。
 * 依赖：vendor/gm028_i18n_text_core.js（window.GM028.TextTable）；data/tables.js。
 */
(function (global) {
  'use strict';

  var UI_TEXTS = {
    "doc.title": { "zh-CN": "萌怪围城 · 卡通小镇广场", en: "Monster Siege · Cartoon Town Plaza" },
    "title.logo": { "zh-CN": "萌怪围城", en: "Monster Siege" },
    "title.sub": { "zh-CN": "卡通小镇广场 · 俯视角割草生存", en: "Cartoon Town Plaza · Top-Down Horde Survival" },
    "title.tag": { "zh-CN": "守住广场 12 分钟 · 12 把武器 · 30 种词条 · 37 件遗物 · 3 个首领", en: "Hold the plaza for 12 min · 12 weapons · 30 affixes · 37 relics · 3 bosses" },
    "title.pickHero": { "zh-CN": "① 选个小伙伴", en: "① Pick a Hero" },
    "title.loadout": { "zh-CN": "② 挑武器和难度", en: "② Weapon & Difficulty" },
    "title.difficulty": { "zh-CN": "难度", en: "Difficulty" },
    "title.camp": { "zh-CN": "③ 小镇营地 · 永久强化", en: "③ Town Camp · Permanent Upgrades" },
    "title.loadingTip": { "zh-CN": "加载素材中…", en: "Loading assets…" },
    "title.start": { "zh-CN": "开始守护", en: "Start Defense" },
    "title.settings": { "zh-CN": "设置", en: "Settings" },
    "title.loading": { "zh-CN": "加载素材…", en: "Loading…" },
    "title.gold": { "zh-CN": "金币 {n}", en: "Gold {n}" },
    "title.signature": { "zh-CN": "本命武器：{name}", en: "Signature weapon: {name}" },
    "title.locked": { "zh-CN": "未解锁 · {n} 金币", en: "Locked · {n} Gold" },
    "title.enemyPower": { "zh-CN": "敌人强度 ×{p} · 金币 ×{g}", en: "Enemy Power ×{p} · Gold ×{g}" },
    "title.max": { "zh-CN": "已满", en: "MAX" },
    "title.upgrade": { "zh-CN": "强化 {n}", en: "Upgrade {n}" },
    "hud.skillsClosed": { "zh-CN": "技能 ▾", en: "Skills ▾" },
    "hud.skillsOpen": { "zh-CN": "技能 ▴", en: "Skills ▴" },
    "hud.pause": { "zh-CN": "暂停", en: "Pause" },
    "hud.active": { "zh-CN": "主动", en: "Active" },
    "hud.shield": { "zh-CN": "  +护盾 {n}", en: "  +Shield {n}" },
    "hud.phase": { "zh-CN": "第 {n} 阶段 / 共 12:00", en: "Phase {n} / 12:00" },
    "hud.kills": { "zh-CN": "击杀 {n}", en: "Kills {n}" },
    "hud.gold": { "zh-CN": "金币 {n}", en: "Gold {n}" },
    "hud.legend": { "zh-CN": " · 传说", en: " · Legendary" },
    "hud.artifact": { "zh-CN": "红装", en: "Artifact" },
    "hud.relics": { "zh-CN": "遗物 {n}", en: "Relics {n}" },
    "hud.set": { "zh-CN": "{name}套 {n}", en: "{name} ×{n}" },
    "hud.boss": { "zh-CN": "首领 · {name}", en: "Boss · {name}" },
    "hud.enraged": { "zh-CN": "（狂暴）", en: " (Enraged)" },
    "hud.eliteLabel": { "zh-CN": "精英", en: "Elite" },
    "hud.eventFallback": { "zh-CN": "事件", en: "Event" },
    "kind.affix": { "zh-CN": "武器词条", en: "Weapon Affix" },
    "kind.perk": { "zh-CN": "天赋", en: "Talent" },
    "kind.boon": { "zh-CN": "恩泽", en: "Boon" },
    "kind.legend": { "zh-CN": "传说恩泽", en: "Legendary Boon" },
    "kind.exalted": { "zh-CN": "崇高", en: "Exalted" },
    "kind.mythic": { "zh-CN": "神话", en: "Mythic" },
    "kind.pact": { "zh-CN": "契约", en: "Pact" },
    "modal.new": { "zh-CN": "新!", en: "NEW!" },
    "modal.mythicNote": { "zh-CN": "神话契约：收益更高，代价更狠", en: "Mythic Pact: bigger rewards, harsher costs" },
    "modal.reroll": { "zh-CN": "重掷 ({n}) · R", en: "Reroll ({n}) · R" },
    "modal.pactSub": { "zh-CN": "签下契约会得到强力加成，也会付出代价；不签就走人。", en: "Pacts grant powerful bonuses at a price. Walk away if you decline." },
    "modal.skipPact": { "zh-CN": "不签，跳过", en: "Decline & Skip" },
    "modal.skip": { "zh-CN": "跳过", en: "Skip" },
    "modal.merchantGold": { "zh-CN": "当前金币 {n}", en: "Gold: {n}" },
    "modal.cost": { "zh-CN": "{n} 金币", en: "{n} Gold" },
    "modal.leave": { "zh-CN": "不买了，离开", en: "Leave" },
    "modal.levelTitle": { "zh-CN": "升级！", en: "Level Up!" },
    "modal.pactTitle": { "zh-CN": "契约", en: "Pact" },
    "modal.affixTitle": { "zh-CN": "词条商", en: "Affix Merchant" },
    "modal.merchantTitle": { "zh-CN": "旅行商人", en: "Traveling Merchant" },
    "pause.title": { "zh-CN": "暂停", en: "Paused" },
    "pause.survived": { "zh-CN": "存活 {t}", en: "Survived {t}" },
    "pause.kills": { "zh-CN": "击杀 {n}", en: "Kills {n}" },
    "pause.level": { "zh-CN": "等级 Lv {n}", en: "Level {n}" },
    "pause.resume": { "zh-CN": "继续游戏", en: "Resume" },
    "pause.quit": { "zh-CN": "放弃并返回营地", en: "Quit to Camp" },
    "result.win": { "zh-CN": "胜利！守住了小镇广场", en: "Victory! The plaza is safe" },
    "result.lose": { "zh-CN": "倒下了…再来一次！", en: "Defeated… try again!" },
    "result.diff": { "zh-CN": "{diff}难度", en: "{diff}" },
    "result.time": { "zh-CN": "存活时间", en: "Time Survived" },
    "result.kills": { "zh-CN": "击杀", en: "Kills" },
    "result.level": { "zh-CN": "等级", en: "Level" },
    "result.bosses": { "zh-CN": "击杀首领", en: "Bosses Slain" },
    "result.gold": { "zh-CN": "获得金币", en: "Gold Earned" },
    "result.again": { "zh-CN": "再来一局", en: "Play Again" },
    "result.camp": { "zh-CN": "返回营地", en: "Back to Camp" },
    "lang.aria": { "zh-CN": "切换到英文 / Switch to English", en: "切换到中文 / Switch to Chinese" }
  };

  // 数据表与动态文本：以中文原文为键的英文词条表（缺失项回退中文）
  var EN = {
    // 英雄
    "阿勇": "A-Yong", "阿霜": "A-Shuang", "大壮": "Dazhuang", "小焰": "Xiaoyan", "铁豆": "Tiedou", "阿僵": "A-Jiang",
    "男冒险家": "Male Adventurer", "女冒险家": "Female Adventurer", "男镇民": "Townsman", "女镇民": "Townswoman", "机器人": "Robot", "僵尸": "Zombie",
    "伤害 +6%": "Damage +6%", "射速 +6%": "Fire Rate +6%", "最大生命 +15": "Max HP +15", "范围 +8%": "Area +8%", "受到伤害 -6%": "Damage Taken -6%", "吸血 +1.2%": "Lifesteal +1.2%",
    // 难度
    "休闲": "Casual", "普通": "Normal", "困难": "Hard", "噩梦": "Nightmare", "地狱": "Hell",
    // 局外成长
    "体魄": "Vigor", "力量": "Strength", "坚韧": "Toughness", "恢复": "Recovery", "敏捷": "Agility",
    "吸附": "Magnet", "成长": "Growth", "贪婪": "Greed", "重掷": "Reroll", "行囊": "Satchel",
    "最大生命 +5%": "Max HP +5%", "伤害 +4%": "Damage +4%", "受到伤害 -3%": "Damage Taken -3%",
    "每秒回复 +0.15": "Regen +0.15/s", "移速 +3%": "Move Speed +3%", "拾取范围 +10%": "Pickup Range +10%",
    "经验 +5%": "XP +5%", "金币 +10%": "Gold +10%", "每局重掷次数 +1": "Rerolls per run +1", "初始背包槽位 +1": "Starting bag slots +1",
    // 主动道具
    "雷暴": "Thunderstorm", "陨石": "Meteor", "狂热": "Frenzy", "黑洞": "Black Hole",
    "冰霜新星": "Frost Nova", "圣盾": "Aegis", "治疗药剂": "Healing Potion", "闪现": "Blink",
    // 武器
    "手枪": "Pistol", "步枪": "Rifle", "霰弹枪": "Shotgun", "狙击枪": "Sniper",
    "火球法杖": "Fire Staff", "喷火枪": "Flamethrower", "雷神之锤": "Thunder Hammer", "闪电枪": "Tesla Gun",
    "直线激光": "Laser Beam", "旋风战斧": "Whirl Axes", "驯犬哨": "Hound Whistle", "拳套": "Gauntlets",
    // 词条
    "锋利": "Sharp", "急速": "Rapid", "多重": "Multishot", "贯穿": "Piercing", "追踪": "Homing",
    "致命": "Deadly", "残忍": "Cruel", "扩散": "Spread", "远射": "Longshot", "弹射": "Ricochet",
    "汲取": "Leech", "爆裂": "Detonate", "灼烧": "Ignite", "连锁": "Chain", "斩杀": "Execute",
    "裂伤": "Rend", "冻伤": "Frostbite", "剧毒": "Venom", "腐蚀": "Corrosion", "癫狂": "Madness",
    "迸裂": "Burst", "电弧": "Arc", "残影": "Afterimage", "罡气": "Aura", "重击": "Heavy Blow",
    "血战": "Bloodlust", "亡花": "Death Bloom", "熔径": "Lava Trail", "连爆": "Chain Detonation", "天雷": "Smite",
    "子弹自动追踪最近的敌人": "Bullets automatically home in on the nearest enemy",
    "命中后弹向附近敌人，每次弹射伤害减半": "On hit, bounces to a nearby enemy; damage halves per bounce",
    "命中时有概率爆炸，对周围造成 60% 伤害": "Chance to explode on hit, dealing 60% damage to nearby enemies",
    "命中后 2 秒内额外造成持续伤害": "On hit, deals additional damage over 2s",
    "普通敌人血量低于斩杀线时直接击杀，Boss 免疫": "Instantly kills normal enemies below the execute threshold; bosses are immune",
    "积满时爆发 6 倍伤害，普通敌人额外损失 15% 生命（有上限）": "When full, bursts for 6× damage; normal enemies lose an extra 15% HP (capped)",
    "积满时造成 3 倍伤害，目标 2.5 秒内受到的伤害 +25%、减速 40%": "When full, deals 3× damage; target takes +25% damage and is slowed 40% for 2.5s",
    "积满后 8 秒内每秒受到 1.2 倍伤害": "When full, target takes 1.2× damage per second for 8s",
    "积满后 6 秒内每秒受到 2 倍伤害，死亡时传染附近敌人": "When full, target takes 2× damage per second for 6s and spreads to nearby enemies on death",
    "积满时造成 3 倍伤害，普通敌人转而攻击同伴并在 3 秒后爆炸": "When full, deals 3× damage; normal enemies turn on allies and explode after 3s",
    "子弹命中后向前方迸发碎片，每片造成 32% 伤害": "On hit, bullets burst into shards forward, each dealing 32% damage",
    "飞行中相邻的子弹之间连上闪电，电到经过的敌人": "Flying bullets link with lightning, shocking enemies they pass",
    "每一拳额外追击附近 1 个敌人（60% 伤害）": "Each punch also strikes 1 nearby enemy for 60% damage",
    "拳风化作罡气向前扩散，命中后会再传一次（前 3 级每级多传一层，之后每级罡气伤害 +30%）": "Punch wind becomes an aura that spreads forward and chains once on hit (levels 1–3 add one chain; later levels add +30% aura damage)",
    "出拳变慢，单拳伤害大幅提高、范围变大（每级：单拳伤害 +150%，出拳间隔 +50%）": "Punches are slower but hit much harder over a larger area (per level: punch damage +150%, interval +50%)",
    "敌人死亡时留下只对敌人有效的腐蚀之地，减速并持续掉血": "On enemy death, leaves a corrosive patch that only harms enemies, slowing and damaging them",
    "移动时沿路留下岩浆": "Leaves a lava trail while moving",
    "被异常状态击杀的敌人爆炸，把状态积累溅到周围": "Enemies killed by ailments explode and spread ailment buildup to nearby enemies",
    "周期性向随机敌人降下雷击": "Periodically strikes a random enemy with lightning",
    // 恩泽
    "圣环": "Holy Ring", "双持": "Dual Wield", "幻身": "Phantom", "星辰之力": "Starlight", "不灭": "Undying",
    "黄昏信使": "Dusk Herald", "暴风咏叹": "Storm Aria", "千刃花": "Thousand-Blade Bloom", "天穹之眼": "Eye of the Sky",
    "焚天杖": "Skyburn Staff", "炎龙吐息": "Dragon's Breath", "雷霆之怒": "Wrath of Thunder", "天网": "Sky Net",
    "极光": "Aurora", "风暴之轮": "Storm Wheel", "狼王号角": "Wolf King's Horn", "破军": "Army Breaker",
    "每 8 秒放出一道扩散光环：普通敌人直接消散，精英损失 25% 生命，Boss 损失 20% 生命": "Every 8s, release an expanding ring: normal enemies dissolve, elites lose 25% HP, bosses lose 20% HP",
    "武器变为双持，另一只手同时开火（85% 伤害）": "Your weapon becomes dual-wielded; the other hand fires too (85% damage)",
    "召唤一个跟随你的幻身，以 60% 的伤害使用你的武器": "Summon a phantom that follows you and wields your weapon at 60% damage",
    "弹道 +2，伤害 +30%": "Projectiles +2, Damage +30%",
    "最大生命 +80%，每秒回复 +3，受到伤害 -15%": "Max HP +80%, Regen +3/s, Damage Taken -15%",
    "弹道 +2，子弹追踪，伤害 ×1.35": "Projectiles +2, homing shots, Damage ×1.35",
    "射速 ×1.5，电弧 +2，剧毒积累 +10": "Fire Rate ×1.5, Arc +2, Poison buildup +10",
    "弹道 +3（每道 2 颗），迸发碎片 +2，射程 +30%": "Projectiles +3 (2 shots each), Split shards +2, Range +30%",
    "穿透 +4，暴击伤害 +100%，伤害 ×1.4": "Pierce +4, Crit Damage +100%, Damage ×1.4",
    "爆炸范围 +60%，弹道 +2，腐蚀积累 +14": "Explosion Area +60%, Projectiles +2, Corrosion buildup +14",
    "射程 +50%，扇面 +40%，伤害 ×1.4": "Range +50%, Cone +40%, Damage ×1.4",
    "连锁 +4，同时劈出 2 道闪电，癫狂积累 +10": "Chain +4, strikes 2 lightning bolts at once, Madness buildup +10",
    "电弧 +3，弹道 +2，冻伤积累 +10": "Arc +3, Projectiles +2, Frostbite buildup +10",
    "光束 +2，宽度 +50%，伤害 ×1.3": "Beams +2, Width +50%, Damage ×1.3",
    "战斧 +2，转速 ×1.4，斧长 +30%，裂伤积累 +10": "Axes +2, Spin Speed ×1.4, Axe Orbit +30%, Bleed buildup +10",
    "猎犬 +3，伤害 ×1.3，吸血 +3%": "Hounds +3, Damage ×1.3, Lifesteal +3%",
    "残影 +2，罡气 +2，吸血 +4%": "Afterimage +2, Aura +2, Lifesteal +4%",
    // 天赋
    "疾行": "Dash", "复苏": "Revive", "专注": "Focus", "狠辣": "Ruthless", "蛮力": "Brute Force", "汲取本能": "Leech Instinct", "磁力": "Magnetism",
    // 稀有卡
    "分光棱晶": "Spectrum Prism", "万象棱晶": "Myriad Prism", "群星棱晶": "Star Prism", "时之砂": "Sands of Time",
    "天命之眼": "Eye of Destiny", "万蚀之核": "Core of Ruin", "贯星之钉": "Star-Piercer Nail", "浩瀚之心": "Vast Heart",
    "不朽之血": "Immortal Blood", "永恒弹幕": "Eternal Barrage", "血月": "Blood Moon", "神罚之手": "Hand of Judgment", "天穹王冠": "Sky Crown",
    "弹道 ×3，攻速 ×1.5": "Projectiles ×3, Attack Speed ×1.5",
    "伤害 ×2，吸血 +6%，吸血上限 ×4": "Damage ×2, Lifesteal +6%, Lifesteal Cap ×4",
    "伤害 ×5，但最大生命固定为 15": "Damage ×5, but Max HP is fixed at 15",
    "伤害 ×3，弹道 ×2，攻速 ×1.5，最大生命 ×2": "Damage ×3, Projectiles ×2, Attack Speed ×1.5, Max HP ×2",
    // 神兵
    "霜血双子": "Frostblood Twins", "万毒之源": "Source of All Venom", "狂雷之锤": "Raging Thunder Hammer", "焚城之焰": "City-Burning Flame",
    "群狼之主": "Lord of Wolves", "血月罡拳": "Blood Moon Fist", "天陨巨斧": "Starfall Axe", "星坠电网": "Starfall Grid",
    // 遗物
    "分裂之核": "Core of Division", "镜像棱镜": "Mirror Prism", "吸血獠牙": "Vampire Fang", "巨人之心": "Giant's Heart",
    "龟甲": "Turtle Shell", "再生苔藓": "Regrowth Moss", "疾风之靴": "Gale Boots", "穿甲弹头": "Armor-Piercing Round",
    "鹰眼透镜": "Eagle-Eye Lens", "战鼓": "War Drum", "力量护符": "Strength Charm", "玻璃大炮": "Glass Cannon",
    "猎犬项圈": "Hound Collar", "火药桶": "Gunpowder Barrel", "跳弹护符": "Ricochet Charm", "狂战之血": "Berserker Blood",
    "护盾发生器": "Shield Generator", "余烬": "Ember", "死神镰刀": "Reaper's Scythe", "沙漏": "Hourglass",
    "猩红催化剂": "Crimson Catalyst", "荆棘王冠": "Thorn Crown", "霜之心": "Frost Heart", "蛇牙": "Serpent Fang",
    "碎晶核心": "Crystal Core", "风暴线圈": "Storm Coil", "报复之刺": "Retaliation Spike", "幽影镜": "Shadow Mirror",
    "守护之心": "Guardian Heart", "亡者之花": "Flower of the Dead", "熔岩足迹": "Lava Footprints", "连环引信": "Chain Fuse",
    "天罚": "Divine Punishment", "磁石": "Lodestone", "学者之书": "Scholar's Tome", "四叶草": "Four-Leaf Clover", "招财猫": "Lucky Cat",
    // 套装 / 遗物标签
    "血": "Crimson", "霜": "Frost", "雷": "Storm", "火": "Ember", "影": "Shadow", "钢": "Steel", "星": "Star",
    "猩红共鸣": "Crimson Resonance", "凛冬共鸣": "Winter Resonance", "风暴共鸣": "Storm Resonance", "余烬共鸣": "Ember Resonance",
    "暗影共鸣": "Shadow Resonance", "坚钢共鸣": "Steel Resonance", "星辰共鸣": "Star Resonance",
    // 契约
    "血契·力量": "Blood Pact · Strength", "裂变契约": "Fission Pact", "贪婪契约": "Greed Pact", "狂乱契约": "Frenzy Pact",
    "毁灭契约": "Doom Pact", "瘟神契约": "Plague Pact", "星爆契约": "Nova Pact", "琉璃契约": "Glass Pact",
    "血祭契约": "Blood Sacrifice Pact", "双生契约": "Twin Pact",
    "无法通过回复和吸血恢复生命": "Cannot restore HP through healing or lifesteal",
    "每秒流失 1.2% 最大生命（不会致死）": "Lose 1.2% Max HP per second (cannot kill)",
    "敌人移速 +25%，拾取范围 -60%": "Enemy Speed +25%, Pickup Range -60%",
    "每秒流失 2% 最大生命（不会致死）": "Lose 2% Max HP per second (cannot kill)",
    "视野被暗潮吞没，受到伤害 +20%": "Vision is swallowed by the dark tide; Damage Taken +20%",
    // 事件
    "旅行商人": "Traveling Merchant", "词条商人": "Affix Merchant", "宝箱怪": "Mimic", "战意祭坛": "Altar of Valor",
    "混沌商人": "Chaos Merchant", "秘法试炼": "Arcane Trial", "陨星坠落": "Falling Star",
    // 怪物
    "史莱姆": "Slime", "蝙蝠": "Bat", "灰鼠": "Grey Rat", "蜘蛛": "Spider", "幽灵": "Ghost", "爆浆怪": "Splatter",
    "铁钳蟹": "Ironclad Crab", "兜帽术士": "Hooded Warlock", "虚空孢子": "Void Spore", "独眼巨人": "Cyclops",
    "亡骸骑士": "Corpse Knight", "怨灵": "Wraith", "铁卫": "Iron Guard", "强盗精英": "Bandit Elite",
    "狂战精英": "Berserker Elite", "堕落圣骑": "Fallen Paladin", "试炼守卫": "Trial Guardian", "陨星守护者": "Starfall Warden",
    "强盗头目": "Bandit Chief", "狂战之王": "Berserker King", "暗影术士": "Shadow Warlock",
    // 商人选项
    "热汤": "Hot Soup", "回复 40% 最大生命": "Restore 40% Max HP",
    "神秘遗物": "Mystery Relic", "随机获得 1 件遗物": "Gain 1 random relic",
    "词条打磨": "Affix Polish", "随机获得并精炼 1 个词条": "Gain and refine 1 random affix",
    "镇口的行商带来了好货，只收局内金币。": "A peddler at the gate brings fine goods—run gold only.",
    // 核心动态标题 / 提示
    "升级！选择一张强化": "Level Up! Choose an upgrade",
    "词条商：挑选一个词条": "Affix Merchant: Choose an Affix",
    "开局": "Start", "首领狂暴": "Boss Enraged", "获得遗物": "Relic Found", "红装": "Artifact", "事件": "Event",
    "首领来袭": "Boss Incoming", "怪潮": "Horde", "精英来袭": "Elite Incoming", "契约": "Pact", "商人": "Merchant", "主动": "Active", "胜利": "Victory",
    "影子现身，3.5 秒全力开火": "The shadow emerges—full fire for 3.5s",
    "宝箱怪出现！抓住它（16 秒内）": "A Mimic appeared! Catch it within 16s",
    "付 15 金币，换来两件遗物": "Paid 15 Gold for two relics",
    "金币不足 15，商人摇了摇头": "Not enough Gold (15 needed). The merchant shakes his head.",
    "秘法试炼：击败试炼守卫可获遗物": "Arcane Trial: defeat the Trial Guardian to earn a relic",
    "陨星坠落：击败陨星守护者，武器将得到红装强化": "Starfall: defeat the Starfall Warden to empower your weapon with an artifact",
    "怪潮涌动！": "Monster Horde!",
    "守住了！": "The plaza is safe!"
  };

  // 统计项标签（core.js STAT_LABEL 的英文对应；用于自动拼出的属性说明）
  var EN_STAT = {
    "伤害": "Damage", "射速": "Fire Rate", "弹道": "Projectiles", "穿透": "Pierce", "暴击率": "Crit Chance",
    "暴击伤害": "Crit Damage", "范围": "Area", "射程": "Range", "弹速": "Projectile Speed", "吸血": "Lifesteal",
    "爆裂": "Explosion", "灼烧": "Burn", "裂伤": "Bleed", "冻伤": "Frostbite", "中毒": "Poison", "腐蚀": "Corrosion",
    "癫狂": "Madness", "连锁": "Chain", "电弧": "Arc", "弹射": "Bounce", "追踪": "Homing", "迸裂": "Split",
    "斩杀": "Execute", "最大生命": "Max HP", "每秒回复": "Regen", "受到伤害": "Damage Taken", "移速": "Move Speed",
    "拾取范围": "Pickup Range", "经验": "XP", "金币": "Gold", "冷却缩减": "Cooldown Reduction", "吸血上限": "Lifesteal Cap",
    "异常强度": "Ailment Power", "双持": "Dual Wield", "幻身": "Phantom", "圣环": "Holy Ring", "重击": "Heavy Blow",
    "罡气": "Aura", "残影": "Afterimage", "幽影": "Shadow", "护盾": "Shield", "守护": "Guardian", "反伤": "Thorns",
    "亡者之花": "Death Bloom", "熔岩": "Lava", "连环引信": "Chain Fuse", "天罚": "Smite", "狂战": "Berserk",
    "生命流失": "HP Drain", "敌人移速": "Enemy Speed", "治疗效果": "Healing", "生命固定": "Fixed HP", "斧长": "Axe Orbit",
    "扇面": "Cone", "伙伴犬": "Hounds", "幸运": "Luck", "攻速": "Attack Speed", "光束": "Beams", "宽度": "Width",
    "战斧": "Axes", "转速": "Spin Speed", "猎犬": "Hounds", "斧伤": "Axe Damage"
  };

  var T = global.GM028 && global.GM028.TextTable ? global.GM028.TextTable : null;
  if (!T) {
    // 兜底：模块未加载时也保持中文可用，不让游戏白屏
    global.MGI18N = {
      lang: function () { return 'zh-CN'; },
      t: function (key, vars) { var e = UI_TEXTS[key]; var s = (e && e['zh-CN']) || key; if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(String(vars[k])); }); return s; },
      tr: function (s) { return s == null ? '' : String(s); },
      trMods: function (s) { return s == null ? '' : String(s); },
      toggle: function () { }, setLanguage: function () { }, onChange: function () { return function () { }; }
    };
    return;
  }

  var storage = null;
  try { storage = global.localStorage; } catch (e) { storage = null; }
  var i18n = new T({ 'zh-CN': '中文', en: 'English' }, 'zh-CN', { storage: storage, storageKey: 'mengguai_town_v1.lang' });
  i18n.registerBatch(UI_TEXTS);

  function isEn() { return i18n.currentLanguage() === 'en'; }

  function tr(text) {
    if (text === null || text === undefined) return '';
    var s = String(text);
    if (!isEn()) return s;
    if (Object.prototype.hasOwnProperty.call(EN, s)) return EN[s];
    if (s.indexOf('每层：') === 0) return 'Per level: ' + trMods(s.slice(3));
    var m;
    if ((m = /^英雄「(.+?)」携「(.+?)」守镇 · (.+)$/.exec(s))) return 'Hero "' + tr(m[1]) + '" guards the town with "' + tr(m[2]) + '" · ' + tr(m[3]);
    if ((m = /^首领来袭 · (.+)$/.exec(s))) return 'Boss Incoming · ' + tr(m[1]);
    if ((m = /^(.+) 狂暴了！$/.exec(s))) return tr(m[1]) + ' is enraged!';
    if ((m = /^(.+) 登场！$/.exec(s))) return tr(m[1]) + ' enters the fray!';
    if ((m = /^(.+) 出现在附近$/.exec(s))) return tr(m[1]) + ' appeared nearby';
    if ((m = /^(.+) 出现$/.exec(s))) return tr(m[1]) + ' appears';
    if ((m = /^签下「(.+)」$/.exec(s))) return 'Signed "' + tr(m[1]) + '"';
    if ((m = /^词条「(.+)」\+1$/.exec(s))) return 'Affix "' + tr(m[1]) + '" +1';
    if ((m = /^出拳失败：(.+)$/.exec(s))) return 'Punch failed: ' + m[1];
    var mods = trMods(s);
    if (mods !== s) return mods;
    return s;
  }

  function trMods(text) {
    if (text === null || text === undefined) return '';
    var s = String(text);
    if (!isEn()) return s;
    if (Object.prototype.hasOwnProperty.call(EN, s)) return EN[s];
    var parts = s.split('，');
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      if (Object.prototype.hasOwnProperty.call(EN, p)) { out.push(EN[p]); continue; }
      var m = /^(.+?)\s*([+×])\s*(.+)$/.exec(p);
      if (m) {
        var lab = EN_STAT[m[1].trim()] || m[1].trim();
        out.push(lab + ' ' + m[2] + m[3]);
      } else {
        out.push(p);
      }
    }
    return out.join(', ');
  }

  function syncButtons() {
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
  }

  function initButtons() {
    if (!global.document) return;
    var nodes = global.document.querySelectorAll('.lang-btn');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i]._mgLangBound) continue;
      nodes[i]._mgLangBound = true;
      nodes[i].addEventListener('click', function () { i18n.toggleLanguage(); });
    }
    syncButtons();
  }

  i18n.onChange(function (ev) {
    syncButtons();
    if (typeof global.__mgOnLangChange === 'function') global.__mgOnLangChange(ev.language);
  });

  if (global.document) {
    i18n.bindDom(global.document);
    initButtons();
  }

  global.MGI18N = {
    table: i18n,
    lang: function () { return i18n.currentLanguage(); },
    isEn: isEn,
    t: function (key, vars) { return i18n.t(key, vars); },
    tr: tr,
    trMods: trMods,
    toggle: function () { return i18n.toggleLanguage(); },
    setLanguage: function (lang) { return i18n.setLanguage(lang); },
    onChange: function (fn) { return i18n.onChange(fn); }
  };
})(window);