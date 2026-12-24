# 萌怪围城 · 卡通小镇广场

《暗潮地牢》玩法的独立小样：卡通小镇广场题材（非地牢画风），一局 12 分钟。

## 怎么玩

- 直接用浏览器打开 `index.html`（平台项目：`http://127.0.0.1:8765/` → 测试 → 萌怪围城）。
- 操作：WASD / 方向键移动，也可用鼠标/触屏虚拟摇杆；空格 / E 放主动道具；Esc / P 暂停；升级弹窗里按 R 重掷。
- 标题页：6 英雄（各绑 1 把初始武器）、12 武器（3 初始解锁 + 9 用营地金币解锁）、5 难度（休闲/普通/困难/噩梦/地狱）、10 项营地强化（局外，金币来自结算）。
- 局内：自动攻击，升级弹 4 选 1 词条（武器词条 / 新词条 / 新遗物），契约弹窗 3 选 1（可跳过），词条二选一（可跳过），商人处花金币买治疗/遗物/词条。被围住会死。

## 内容

| 项目 | 数量 | 说明 |
|---|---|---|
| 英雄 | 6 | 男冒险家/女冒险家/男镇民/女镇民/机器人/僵尸（Kenney Toon Characters） |
| 武器 | 12 | 手枪、步枪、霰弹枪、法杖、火焰、重锤、飞斧、激光、特斯拉、猎犬、狙击、护手，各自有词条树 |
| 词条 | 30 | 通用 + 武器专属 |
| 遗物 | 37 | 含稀有与传说 |
| 普通怪 | 13 | Monster Builder 大眼怪 22 张造型（含精英变体与 Boss） |
| Boss | 3 | 4 / 8 / 12 分钟 各一只（首领 / 精英王 / 最终） |

- 导演（直接照搬《暗潮地牢》`director.js` + `rating.js` 的公式与 `config.csv` 参数）：
  - 玩家侧用实测值代入同一套量：`O` 群体均伤（交战的秒才计入，EMA 0.72/0.28）、`S` 对精英/Boss 实测均伤（只在精英/Boss 在射程内且打到它时取样）、`K = (maxHp/tRef + 回复 + 护盾 + 守护) / 承伤 × (移速/(98×怪物移速×enemySpd))^0.6`；`On=O/30, Sn=S/30, Kn=K/10`，`P = sqrt(Dn·Kn)`。
  - 导演：`Pf/On/Kn/S` 按 `tauFollow=4s` 平滑 → `mult = (1+d) × wave × (1−relief) × (1+surge)` + `creep = 0.06×t/60` → `Pm = Pf×lag×mult + creep` → `H = Hn×30`（每秒投放的总血量）、`A = An×10`（每秒被围伤害）、`r = clamp(3·√Hn, 1.2, 14)`（基准怪只数/秒）、`h = H/r`、`a = A/2.2`。
  - 普通怪 `hp = h × 表倍率`、`dmg = a × 表倍率 / dmgNorm`（dmgNorm 按当前权重构成算）；精英/Boss `hp = S × hpSec × (1+d)`；出场权重按 `w × clamp((t−from)/60,0,1)` 渐入；怪物移速 `×(1+0.3×t/720)`。
  - 追赶延迟 lag：升级卡/契约/商人/词条商给对应档位；爽感窗口 relief：升级卡、精英/宝箱、Boss 击杀给对应档位；怪潮 surge：200 秒起、每 22–55 秒一次、持续 4–9 秒、幅度 18–42%×(0.6+0.6×后期)；波动 wave：45s/17s 双正弦，振幅 ×(1+1.3t/720)；精英 38–70 秒一只、Boss 在场不刷；Boss 在场刷怪速率 ×0.7。
  - 升级经验 `xpNeed(L) = floor(6 + 2L + 0.012L²)`（原版 `CONFIG.xp.need`）。
  - 未移植：原版理论评分（`behaviors.js` 的 O/S 理论公式，改用实测均伤）、`comeback` 绝境逢生、异变体 mutant、特殊波次事件（包围/鼠潮/蝙蝠群）。
- 结算金币：`round(gold*diff.gold + (win?120:25) + kills*0.35 + t/12)`；营地强化价格 `round(18*(lv+1)^1.55)`。
- 存档：localStorage 键 `mengguai_town_v1`（schema `mengguai_town_save_v1`），不可用时回退内存存储。

## 数据驱动（15 张 CSV）

`data/*.csv` 是源表，`data/tables.js` 是打包产物；`data/frames.js` 是帧表。
表：heroes、weapons、weapon_affixes、affixes、relics、pacts、monsters、bosses、waves、difficulties、meta_upgrades、merchant、passives、rarity、config。

## 标准模块接线（10 个 GM 通用核心）

| 全局名 | 文件 | 用在哪 |
|---|---|---|
| GM001Core | vendor/gm001_save_core.js | 局外存档（meta gold、强化等级、武器解锁、战绩） |
| GM007Core | vendor/gm007_combat_core.js | 单位血量、伤害结算、死亡 |
| GM018Core | vendor/gm018_actor_art_core.js | 角色美术表现（帧、`get_draw_list()`、`dmap[actor_id]`、受击闪白） |
| GM021 | vendor/gm021_actor_action_core.js | 角色动作状态机（idle/walk/attack/hit） |
| GM022 | vendor/gm022_attack_hit_core.js | 攻击判定（扇形/圆形判定、多段命中） |
| GM028 | vendor/gm028_i18n_text_core.js | 中英文文本切换（i18n.text） |
| GM056 | vendor/gm056_muzzle_sync_core.js | 2D 俯视角枪口与子弹头同步（muzzle.sync） |
| GM057Settings | vendor/gm057_settings_panel_core.js | 通用设置面板（settings.panel） |
| GM058 | vendor/gm058_data_table_core.js | 15 张 CSV 表解析、短 ID/source_id 双索引与 tables.js 打包（data.table） |
| GM059 | vendor/gm059_director_spawn_core.js | 导演刷怪：玩家强度评估、平滑战力、怪潮/预算、精英/远程/事件计时（spawn.director） |

## 文件

```
index.html      页面骨架 + 内嵌 CSS
core.js         纯逻辑核心（无 DOM，浏览器暴露 window.MengguaiCore）
render.js       Canvas 2D 渲染 + DOM HUD/弹窗/标题页/输入
test_core.js    node 纯逻辑测试（149 项断言）
data/           *.csv 源表 + tables.js + frames.js
assets/         heroes/ 6 张、monsters/ 22 张
vendor/         10 个 GM 通用核心
_shots/         无头验收截图 5 张
versions/       版本归档（index-vN-*.html）
```

## 怎么验证的

- `node test_core.js`：9 节共 149 项断言全部通过（存档、战斗、升级、契约、词条、商人、GM058/GM059 标准模块接入、机器人整局模拟）。机器人（阿勇·手枪·普通）按原版导演节奏在 773.817 s 自动通关：击杀 9060、Lv 43、三只 Boss 全杀、结算金币 3764。
- 无头 Edge（`headless-page-verify`，1440×900）：`01_title`（6 英雄卡 / 12 武器 / 5 难度 / 10 营地 / 素材 28 张全载）、`02_gameplay`（16 秒 18 怪、HUD 对齐）、`03_levelup`（4 卡）、`04_pact`（3 卡）、`05_result`（胜利结算）、端到端交互探针 13 项（换英雄→开场→升级选卡→主动道具→暂停/继续→结算→回标题→营地金币入账 129）全部通过、0 报错。

## 取舍

- 原版 `rating.js` 的理论 O/S（`behaviors.js` 理论公式）没有搬，改成用实测均伤（`dpsMeter.O / SB`）代进同一套基准（O_REF/S_REF=30、K_REF=10）；K 用 `rating.defense` 原公式直接由属性算。
- 未移植：`comeback` 绝境逢生、异变体 mutant、特殊波次事件（包围/鼠潮/蝙蝠群）。
- 场景是程序化绘制的 1600×1600 小镇广场（草地、十字石板路、中央广场、花坛喷泉、8 栋房子、24 棵树、8 路灯），没有用整张背景图。
- 未做移动端专门布局；触屏只有虚拟摇杆。

## 素材与声明

- 英雄：Kenney **Toon Characters**（CC0）；怪物：Kenney **Monster Builder Pack**（CC0），由部件拼装成 22 只大眼怪。
- 其余全部 UI、场景、特效为代码绘制。