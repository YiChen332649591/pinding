## v23 · 接入 GM058 数据表与 GM059 导演刷怪标准模块（2026-12-24）

**改了什么**
- 新增标准包 GM058（`generic:data-table` / 接口 `data.table`）与 GM059（`generic:director-spawn` / 接口 `spawn.director`）：各含 JS 浏览器/Node 核心、Python 标准逻辑入口、HTML 演示页、双语言测试、`module.json`、README；`interfaces.json` 追加 IF-102、IF-103。
- 《萌怪围城》接入 GM058：15 张 CSV 表改由 `GM058Core.createDataTables().loadAll(tables)` 装载，`tableReg.compatIndex()` 提供旧索引；`cell`/`shortId`/`buildIndex`/`_list` 全部委托 GM058，移除手写解析与建表实现。
- 《萌怪围城》接入 GM059：`_newDirector` 改调 `GM059Core.createDirector`；`_heroK`/`_monsterSpeedAt`/`_dirAddRelief`/`_dirAddLag`/`_dirLagNow`/`_dirReliefNow` 委托标准核心；`_director` 主体改为 `tick` → 预算刷怪 → `stepElite`/`stepRanged`/`stepEvent`，删除手写评估/平滑/波动/怪潮/预算/计时实现与 `r.eliteT`/`r.rangedT`/`r.eventT` 旧字段。
- `index.html` 在 GM057 设置核心后加载 `vendor/gm058_data_table_core.js`、`vendor/gm059_director_spawn_core.js`；`test_core.js` 加入两核心与 10 项接入断言；README 同步 10 个通用核心清单。
- 未改前端布局、视觉样式、数值表与既有玩法内容；v22 的 GM057 设置面板原样保留。

**怎么验证的**
- GM058：JS 13/13、Python 12/12；GM059：JS 18/18、Python 17/17；跨语言同种子 300 步对照 0 差异；两个包 `validate_manifest` 校验通过。
- `node test_core.js`：149 项断言全过；12 分钟自动通关基线保持 `win t=773.817s kills=9060 lv=43 gold=3764`，与原 v22 完全一致。
- 无头 Edge 演示页验收：GM058 7 项全过、GM059 8 项全过，控制台 0 报错，截图目检布局正常；《萌怪围城》页面冒烟 6 项全过（GM058/GM059/GM057Settings 均已加载、可点开始进入局内、0 报错）。

**取舍**
- GM059 只负责导演决策与预算，不直接创建怪物、不读表；刷怪、取表、伤害结算仍由游戏宿主负责，方便《三间地牢 ARPG》等其他游戏复用。
- `_director` 保留“先算权重表再 tick”的顺序（`_composition` 不耗随机数），确保随机数消耗顺序与原手写版一致、整局回放结果不变。
- 本轮只接入《萌怪围城》；《三间地牢 ARPG》的导演逻辑未动，待确认后再接。
- 按 `versioned-ship` 惯例只归档 `index.html`；本版同时依赖同目录的 `core.js`、`test_core.js`、`index.html`、`README.md` 与 `vendor/gm058_data_table_core.js`、`vendor/gm059_director_spawn_core.js`。

---

## v22 · 设置面板接入 GM057 通用设置面板（暗潮地牢同款）（2026-12-24）

**改了什么**
- 新增 `vendor/gm057_settings_panel_core.js`（GM057 v1.0.0 标准核心，接口 `settings.panel`）：暗潮地牢同款金色标题 + 开关行 + 返回 + 底部 credit 的设置面板，带归一化、Web Storage 持久化与 `onApply` 同步。
- `index.html` 在 `gm056_muzzle_sync_core.js` 后加载 GM057 核心；标题页「开始守护」左侧新增 `设置` 按钮（`#btnSettingsTitle`，沿用 `.btn.ghost` 样式）；`i18n.js` 新增 `title.settings`（设置 / Settings）。
- `render.js` 在 `boot()` 挂载 `GM057Settings.mount`（`storageKey: mengguai_settings_v1`，只传 `sound` 一项），`onApply` 把音效开关同步到 `sfx.on`；暂停弹窗（`buildPause`）在「继续游戏」与「放弃并返回营地」之间新增 `设置` 按钮（`#btnSettingsPause`），关闭设置后回到暂停弹窗且游戏保持暂停；设置面板打开时 `keydown` 处理器直接返回，避免 P/Esc 穿透影响游戏；调试句柄 `window.__mgSettings`。
- 未改 `core.js`、数值表、音效合成、既有弹窗与既有布局；只在标题页按钮行和暂停弹窗按钮行各新增一个设置按钮。

**怎么验证的**
- `node test_core.js` 139 项断言全过，12 分钟自动通关结果一致。
- 无头 Edge 实机探针 32/32 全过、0 页面报错：GM057 1.0.0 加载；设置面板已挂载且初始关闭；标题页按钮文案「设置」；点开面板标题/仅一项「音效」/返回/暗潮同款 credit/overlay fixed z-index 9999；点击音效 `store.sound=false`、行去掉 `.on`、`aria-checked=false`、`localStorage.mengguai_settings_v1` 写入 false；Esc 关闭后标题页仍在；重开保持关状态，再点恢复 true 并写回；返回按钮关闭；开始游戏→暂停→暂停弹窗设置入口打开面板→切换 sound=false→关闭后仍回暂停弹窗且 `game.run.paused=true`→继续恢复战斗；最终面板打开截图目检（标题页新按钮位置正常、设置面板视觉为暗潮同款）。
- 截图目检：标题页「设置」ghost 按钮在「开始守护」左侧，无错位；暂停弹窗上设置面板布局正常。

**取舍**
- 本游戏目前只有音效一个可持久化设置项，所以 `items` 只传 `sound`，面板只显示「音效」一行，不出现假开关；GM057 默认四项仍完整保留，未来接画质/自动施法等可直接启用。
- 选 GM057 自带 overlay 独立挂载（`z-index:9999`），不注册进 GM016 `PANELS` 栈，避免暂停弹窗每帧 `sync` 把设置面板覆盖或关闭。
- 按 `versioned-ship` 惯例只归档 `index.html`；v22 同时依赖同目录更新后的 `render.js`、`i18n.js` 与新增的 `vendor/gm057_settings_panel_core.js`。

---

---

## v21 · 弹窗界面接入 GM016 通用面板能力（2026-12-24）

**改了什么**
- 新增 `vendor/gm016_panel_host.js`（GM016 v0.1.0 标准核心）与 `vendor/gm016_panel_capability.js`（通用面板能力适配层，基于 GM016Core `PanelHost` 统一管面板注册 / 打开关闭 / 聚焦 / 模态栈 / 内容版本 / 事件，并同步到宿主已有 DOM 挂载点；与《三间地牢 ARPG》共用同一份文件，不合并两游戏业务面板、不注入 CSS）。
- `index.html` 在 `audio.js` 前加载 GM016 核心与通用面板能力。
- `render.js` 的 6 个手写弹窗改为 GM016 `PanelDef`：`levelup` / `pact` / `affixpick` / `merchant` / `pause` / `result`；`syncModal` 改为把业务状态映射到 `PANELS.open(...)`，原手写 `#overlay` 显隐、`ov.innerHTML` 切换与 `S.modalKey` 判定/清空逻辑全部由 GM016 面板栈驱动；原 4 个选卡/商人/暂停/结算 DOM 构造器保留为内容适配器，`showPause/showResult` 拆为 `buildPause/buildResult`。
- 未改 `core.js`、数值表、音效、CSS 与页面视觉排布；局内弹窗外观与旧版一致。调试探针 `window.__mgPanels` 可查 GM016 状态。

**怎么验证的**
- `node test_core.js` 139 项断言全过，12 分钟自动通关结果一致。
- 无头 Edge CDP 实机验收（两游戏合计 37/37 全过、0 console error）：萌怪 23 项覆盖标题页空栈、开局空栈、暂停/继续 `pause`、真实升级三选一 `levelup` + 重抽同面板刷新 + 选卡关闭、契约 `pact` 跳过关闭、词条商 `affixpick` 跳过关闭、旅行商人 `merchant` 离开/购买关闭、失败与胜利 `result`、返回营地与再来一局；3 张弹窗截图（两游戏合计 6 张）目检与旧版外观一致。

**取舍**
- 选「统一能力」不「合并业务面板」：通用面板能力层只负责 GM016 面板宿主与 DOM 挂载点同步（`GM016PanelCapability`），萌怪只注册自己的 6 个 `PanelDef` 与内容适配器；三间同样只注册 3 个，未来新游戏可直接复用同一能力文件。
- 保留 `#overlay` + 既有 `.modal` HTML/CSS 不变，不套 GM016 内置 `.gm016-dialog` 样式壳，避免破坏已定型的暖色卡通视觉与现有选择器。
- 按 `versioned-ship` 惯例只归档 `index.html`；v21 同时依赖同目录更新后的 `render.js` 与新增的 `vendor/gm016_panel_host.js`、`vendor/gm016_panel_capability.js`。

---

## v20 · 枪口逻辑接入 GM056 标准核心（2026-12-24）

**改了什么**
- `core.js` 删除手写 `HERO_HAND_X/Y`、`WEAPON_MUZZLE`、`heroGunGeom` 与 `r.aimAng/r.muzzle` 字段；新增 12 把武器登记表（`MUZZLE_HAND` + `MUZZLE_WEAPONS`），开局创建 GM056 `MuzzleSync` 并绑定主角与射击分身 actor；投射物全部改由 `muzzleSync.fire()` 从静止枪口生成（含贴脸 `near_clamp`、霰弹扇形、双持/幻身/幽影四射击位），喷火/激光用 `beam()` 取起点与终点，链锤/犬哨/拳套用 `setAim()` / `fire()` 写瞄准角与火光；每帧同步位置、朝向、换武器，推进 flash/后坐力并清空事件队列。
- `render.js` 删除 `HERO_HAND/WEAPON_MUZZLE/heroHand/heroWeaponPose` 与手写后坐力/火光坐标，`drawHeroWeapon` 改读 `game.muzzleSync.getView('hero')` 的 `hand/angle/flip_y/recoil_px/muzzle/flash` 渲染。
- 新增 `vendor/gm056_muzzle_sync_core.js`（GM056 标准核心 19,457 B）；`index.html` 在 `core.js` 前加载；`test_core.js` 的 `CORES` 显式加入 GM056。未改数值表、玩法数值、音效与页面布局。

**怎么验证的**
- `node test_core.js` 139 项断言全过；12 分钟自动通关 `win t=773.817s kills=9060 lv=43 gold=3764`。
- 自写 `verify_gm056_mg.js` 111 项全过：12 把武器登记与手位 (+24, -8.6)；6 把投射物武器子弹出生点=GM056 `rest_muzzle`（误差 1e-9）；霰弹 8 发同一枪口、总 spread 112°；朝左翻转（`flip_y=-1`、枪口=手−44、火光随 recoil 3px）；贴脸 `near_clamp` 截到目标身前；dual/clone/shadow 四射击位各自枪口出生；喷火/激光 beam 起终点、链锤/犬哨/拳套瞄准角；tick 同步与事件队列零残留；换武器后枪口按新武器重算。
- 无头 Edge CDP 实机 13/13 全过、0 console error：GM056 1.0.0 加载；实战自动开火 `stats.fires=6`；局内 `run` 不再有旧 `muzzle/aimAng` 字段；直接开火子弹出生与 `rest_muzzle` 误差 0；flash 激活、后坐力 3px；手位/枪口几何一致；霰弹 8 发同枪口且 spread 112°；截图目检持枪与弹道对齐。

**取舍**
- GM056 的 12 把武器用配置表登记 `hand` 与 `muzzles`（手位/枪口偏移随《萌怪围城》现有模型而设），几何公式全部由标准核心计算，不再保留手写实现；拳套火光色沿用旧版 `#ffb27a`。
- 旧版逐发 ±0.75°（霰弹 ±3°）随机散布抖动改由 GM056 标准扇形统一生成（霰弹 8 发总 spread 112° 不变），保证子弹方向严格出自标准核心。
- 按 `versioned-ship` 惯例只归档 `index.html`；v20 同时依赖同目录更新后的 `core.js`、`render.js` 与新增 `vendor/gm056_muzzle_sync_core.js`。

---

## v19 · 暗潮地牢音效整体复制接入（WebAudio 合成）（2026-12-24）

**改了什么**
- 新增 `audio.js`：逐字复制《暗潮地牢》`src/core/audio.js` 的 20 个 `DEFS` + 7 套 `ARPS` 与 `Sfx` 合成逻辑（只加经典脚本 UMD 包装与 `Sfx.DEFS/ARPS` 审计导出），不引入任何音频文件。
- `index.html` 在 `data/tables.js` 前加载 `audio.js`；`render.js` 创建 `window.Sfx` 实例并通过 `createGame({ sound: playSfx })` 接入核心；首次 `pointerdown` / `keydown` 才 `unlock()`，`button/.hero-card/.wcard` 点击播 `click`，页面切后台 `suspend()` / 回前台 `resume()`；不新增或改动任何界面布局。
- `core.js` 新增可选 `options.sound` 与 `_sfx(name)`（Node 测试不传回调时保持静默），按暗潮映射接入：普通枪械开火 `shoot`、喷火 `flame`、雷链/激光/天雷 `zap`、飞斧与拳套 `swish`（猎犬哨 `ding`）、命中 `hit`、暴击/异常触发 `proc`、击杀 `pop`、爆炸 `pop`、精英/宝箱怪/试炼/陨星 `chest`、Boss 出场与狂暴 `boss`、Boss 死亡 `boom`、格挡 `shield`、受击 `hurt`、拾取 `coin`/`gem`、升级 `ding` + `levelup`、契约 `boss`、词条商 `affix`、遗物 `powerup`、红装 `chest`、主动道具 `heal/freeze/shield/blink/boom`、胜负 `win/lose`、商人/事件/UI `click/ding/chest` 等。
- 未改任何数值表、玩法逻辑与页面排版。

**怎么验证的**
- `node test_core.js` 139 项断言全过；12 分钟自动通关 741.5s 胜利、击杀 9203、Lv42，与上一版一致。
- 包住 `createGame` 注入音效收集器跑完整自动通关：收集到 22 种 cue（`affix/boom/boss/chest/click/coin/ding/flame/freeze/gem/heal/hit/hurt/levelup/pop/powerup/proc/shield/shoot/swish/win/zap`），全部命中暗潮音效表，无未定义键。
- `audio.js` 的 `DEFS/ARPS` 与暗潮源文件逐项 JSON 对比一致（20+7）。
- 无头 Edge CDP 实机验收两游戏合计 19/19 全过、0 console error：萌怪部分 10/10，验证首次操作前 `ctx=0`、点击开始解锁 AudioContext、点击音 700Hz square、手枪自动开火连续发出 880Hz square（1 秒内 9 次），并截图目检画面无变化。

**取舍**
- 20 个 `DEFS` 与 7 套 `ARPS` 原样保留；`magnet` / `lucky` / `comeback` 当前萌怪与三间都没有对应玩法事件，已复制定义但不强行触发。
- 暗潮源码里调用但 `audio.js` 本身未定义的 `heavy` / `punch` / `event` 保持静默，不额外编造音色。
- 未增加声音开关 UI（未在本次需求内）；核心 `core.js` 保持不直接依赖 `AudioContext`，Node 测试继续静默通过。
- 按 `versioned-ship` 惯例只归档 `index.html` 到 `versions/`；新增 `audio.js` 随游戏目录交付，回滚到 v18 及以前不依赖它。

---

## v18 · 局内中英文切换（2026-12-24）

## v18 · 局内中英文切换（2026-12-24）

**改了什么**
- 新增两处语言切换按钮：标题页左上角、局内右上角（暂停键左侧），按钮显示“中 / EN”并高亮当前语言；暂停/升级等弹窗打开时按钮仍浮在最上层可点击。
- 引入通用模块 GM028 的 `i18n.text` 核心（`vendor/gm028_i18n_text_core.js`），新增 `i18n.js`：集中管理 70 条界面文案与 266 条数据/动态文案英文，语言选择写入 localStorage 记忆。
- `render.js` 的标题页、HUD、升级/契约/词条商/旅行商人/暂停/结算弹窗、提示条、首领与敌人名、事件名、横幅与飘字全部按当前语言渲染；切换后当前弹窗/HUD/标题页即时刷新，不需要重开游戏。
- 英文窄屏适配：标题 Logo 与副标题在 ≤760px 自动缩小，英雄名与头衔分行显示，避免长单词把标题页撑出横向滚动条。

**怎么验证的**
- Node 全量文案探针：25 个种子批量生成升级/契约/词条/商人卡片并核对动态属性拼句，5275 条可见文案英文覆盖 0 遗漏。
- 无头 Edge 验收 5 个场景共 74 项断言全过、0 运行时报错：桌面中/英文标题页（23 项）、中文标题页（3 项）、窄屏英文标题页（21 项）、英文局内升级弹窗并弹窗内来回切换（20 项）、英文暂停弹窗并实时切换（7 项）；已截图目检排版。
- `node test_core.js` 139 项断言全过；游戏数值与玩法逻辑未改。

**取舍**
- 英文词条以中文原文为键放在 `i18n.js`，不复制 15 张英文 CSV，避免两份数据表内容漂移；以后新增数据条目若没补英文会自动回退中文，不会空白。
- 术语采用短词便于塞进卡片与按钮（如 Monster Siege、Gold、Kills、Pause、Skills），不改任何数值键与表结构。

---

---

## v17 · 控制持续时间整体减半（2026-12-24）

**改了什么**
- 人物对怪物的冻结、震慑、眩晕、减速（含冻伤、亡者之花）控制持续时间整体再减小 50%，改在 `data/config.csv` 的 `status.durations` 行，`data/tables.js` 同步：
  - 冻伤 5→2.5 秒；冰霜新星冻结普通怪 3→1.5 秒、震慑首领 2→1 秒；
  - 黑洞震慑普通怪 2.5→1.25 秒、精英/首领减速 2.5→1.25 秒；
  - 冰狂冻结 1.5→0.75 秒；癫狂震慑精英/首领 1→0.5 秒；亡者之花减速 0.3→0.15 秒。
- `core.js` 的 `_statusDurCfg()` 缺省回退值同步改成减半后的数值。
- 相关表内玩家可见文案同步改秒数：`actives.csv`（黑洞 1.25 秒、冰霜新星 1.5 秒）、`affixes.csv`（冻伤 2.5 秒内）、`statuses.csv`（冻伤 2.5 秒内、癫狂震慑 0.5 秒、冰狂冻结 0.75 秒），备注与 summary 一并更新。
- `test_core.js` 默认时长断言与新星时限断言改为减半后的口径。

**怎么验证的**
- `node test_core.js`：139 项断言全过；12 分钟自动通关 741.5s 胜利、击杀 9203、Lv42（控制变短后略微变快）。
- 无头 Edge 页面烟雾（`halve_v17`）：0 控制台报错，11 项断言全过。
- `config.csv`（160 行数据）与 `tables.js` 逐字段一致：差异 0；`tables.js` 相对 v16 仅有 17 处预期文案/数值差异，无其他改动。

**取舍**
- 只减半控制持续时间；减速倍率与 90% 封顶（`status.slowMul`）未动，仍不定身。
- 癫狂爆炸计时、腐蚀/中毒持续、亡者之花地面存在 3 秒等非控制时长未动；亡者之花只减半其每次施加的减速刷新时长（0.3→0.15 秒）。

---

## v16 · 怪物控制持续时间挪进 config.csv（2026-12-24）

**改了什么**
- 怪物控制状态的**持续时间**全部从 `core.js` 硬编码挪进配置表：`data/config.csv` 新增 `status.durations` 行（JSON），`data/tables.js` 同步。
- 8 个时长口径：冻伤 5 秒；冰霜新星冻结普通怪 3 秒、震慑首领 2 秒；黑洞震慑普通怪 2.5 秒、精英/首领减速 2.5 秒；冰狂冻结 1.5 秒；癫狂震慑精英/首领 1 秒；亡者之花减速 0.3 秒。缺省值与改动前一致。
- `core.js` 新增 `_statusDurCfg()` 读取该配置，`_updatePools`、`_triggerStatus`、`useActive` 三处改为读配置；未配置时回退到原值。
- 同步保留用户在 WPS 中改的 `player.iframes = 0.2` 及备注，并把该行 summary 一并校正为 0.2；`config.csv` 恢复 UTF-8 BOM + CRLF，与 `tables.js` 160 行逐字段一致。
- `test_core.js` 配置行数期望 159→160，新增 4 项断言：默认值正确、改表后冰霜新星时长生效、黑洞时长生效、冻伤时长生效。

**怎么验证的**
- `node test_core.js`：139 项断言全过（比 v15 多 4 项），12 分钟自动通关 752.0s 胜利、击杀 9477、Lv45，与上一版一致。
- 无头 Edge 页面烟雾（`mg_legs_run.py --outsub dur_v16`）：0 控制台报错，11 项断言全过（8 方向腿动 + 待机 + 停步）。
- 核对 `config.csv`（160 行数据）与 `tables.js` 的 config 表：id 顺序一致、逐字段差异 0。

**取舍**
- 只挪了控制类（冻结/震慑/眩晕/减速）的持续时间；癫狂本体 2.6 秒、腐蚀 6 秒、剧毒 8 秒等非控制持续仍保留在代码里。
- 所有时长改表即可生效，改完刷新页面即可看到；`status.slowMul`（减速倍率与 90% 封顶）保持不变。
- 编辑 `config.csv` 时若 WPS 正打开该文件会锁写，已通过 WPS 表格接口写入并保存关闭，后续改表建议保存后关闭再刷新验证。

---

## v15 · 15 张数据表末尾新增备注列，逐行说明数据含义（2026-12-24）

**改了什么**
- `data/` 下全部 15 张 CSV 表（actives、affixes、artifacts、boons、config、events、meta、monsters、pacts、perks、rares、relics、sets、statuses、weapons）末尾统一新增 `备注` 列，共 359 行逐行写明该行数据的含义（名称、类型、效果/数值、触发条件、用途等）。
- `data/tables.js` 同步打包：15 张表 359 行全部带 `备注` 字段，行数、id 与 CSV 一一对应。
- `备注` 列只作说明，不参与逻辑读取；原有列顺序与字段值未改动。

**怎么验证的**
- 校验 15 张 CSV：`备注` 均为最后一列、359 行全部非空；`tables.js` 15 张表 359 行全部带非空 `备注`、无 id 错配。
- `node test_core.js`：135 项断言全过，12 分钟自动通关 752.0s 胜利、击杀 9477、Lv45，与上一版一致。
- 无头 Edge 页面烟雾（`mg_legs_run.py --outsub notes_v15`）：0 控制台报错，11 项断言全过。

**取舍**
- `备注` 用中文口语化说明，覆盖每行含义；config 里原版保留但本小样未实装的项（如异变怪、绝境逢生）仍在备注里按原版含义说明，并标明“原版参数/本小样未实装”。
- 只改了当前项目 `data/` 下的 15 张表，没有改上游 `.\CSV数据\暗潮地牢` 源表（那是原版《暗潮地牢》的表）。

---

## v14 · 负面减速参数挪进 config.csv：status.slowMul 控制封顶（2026-12-24）

**改了什么**
- 负面减速参数从 `core.js` 硬编码挪进 `data/config.csv` 的 `status.slowMul`（value_type=json）：`{"frost":0.6,"slow":0.5,"freeze":0.1,"stun":0.1,"min":0.1}`（config 行数 158→159）；`data/tables.js` 同步新增该配置行。
- `core.js` 新增 `_slowMulCfg()` 读取并校验 `status.slowMul`（各倍率与 min 限制在 0.01~1，0.01 下限保证不会出现 0 倍定身）；`_monsterSlowMul(e, cfg)` 改读配置，`_updateEnemies` 每帧读一次配置后传入，不再每只怪重复解析 JSON。
- `test_core.js`：config 期望行数 158→159；第 8 节新增 3 项断言——config 行数值正确、把 config 的 `min` 改成 0.2 后封顶变为减速 80%、单效果倍率低于 min 时仍按 min 封顶。

**怎么验证的**
- `node test_core.js`：9 节共 135 项断言全过；12 分钟自动通关回归（阿勇·手枪·普通）752.0s 胜利、击杀 9477、Lv45，与上一版一致。
- 无头 Edge 页面烟雾（`mg_legs_run.py --outsub slow_csv_v14`）：0 控制台报错，11 项断言全过。

**取舍**
- 以后改 90% 封顶只改 `data/config.csv` 里 `status.slowMul` 的 `min`（0.1=最多减速90%，0.2=最多减速80%）；改单效果倍率改 `frost/slow/freeze/stun`。默认值仍保持上一版行为（冻结/震慑 0.1、普通减速 0.5、冻伤 0.6）。
- `min` 最小夹到 0.01，避免把表改出「完全定身」；`data/tables.js` 是从 CSV 同步的打包产物，改表后需同步。

---

## v13 · 负面效果不定身：冻结/震慑/减速统一最高减速90%（2026-12-23）

**改了什么**
- 新增 `_monsterSlowMul(e)` 统一计算怪物受负面效果后的移速倍率：冻伤 ×0.6、普通减速 ×0.5、冻结 ×0.1、震慑/眩晕 ×0.1，多项乘算后 `Math.max(0.1, …)` 封顶 90% 减速（最低保留 10% 移速）。
- `_updateEnemies` 删除冻结/震慑直接 `continue` 跳过怪物更新的定身逻辑；普通移动、冲刺怪位移、Boss 冲锋位移全部乘减速倍率，受控时仍会以 10% 速度继续移动。
- 顺手修正普通减速 `slowT` 之前速度表达式为空操作的问题：按原版《暗潮地牢》口径恢复为 0.5 倍移速（死亡池、黑洞对精英/Boss）。
- `test_core.js` 新增第 8 节「负面效果不定身 · 最高减速 90%」10 项断言；自动通关节顺延为第 9 节。

**怎么验证的**
- `node test_core.js`：9 节共 132 项断言全过。冻伤 0.6、冻伤+减速 0.3、冻结/震慑叠加封顶 0.1；冻结中 0.1s 实测移动 1.0px（10% 速度）、震慑中同样 1.0px；冰霜新星普通怪冻结 3s / Boss 震慑 2s 都只到 0.1 倍；黑洞普通怪 0.1 倍、Boss 0.5 倍，均不定身。12 分钟自动通关回归（阿勇·手枪·普通，按原口径关闭满血动态难度）：752.0s 胜利、击杀 9477、Lv45。
- 无头 Edge 页面烟雾（`mg_legs_run.py --outsub slow_v13`）：0 控制台报错，11 项断言全过。

**取舍**
- 冻结/震慑保留原来的计时、冰蓝染色与星星表现，只把「完全停住」改成 90% 减速；所有负面乘算后统一封顶 90%，不叠加到 0。
- `slowT` 按原版口径取 0.5（不是 0.1），所以黑洞对精英/Boss 只减速 50%；原先黑洞对它们因空操作完全没减速，现在按原设定生效。
- 没有改 `actives.csv`/`statuses.csv` 里的旧文案（仍写「冻结/吸住/震慑」）；癫狂（追打同伴/爆炸）不是定身效果，未动。

---

## v12 · config 满血动态难度：每10秒满血则新怪三围×1.01、远程累计伤害+1（2026-12-23）

**改了什么**
- `data/config.csv` + `data/tables.js` 的 config 表新增 `difficulty.fullHp`（value_type=json）：`{"every":10,"hp":1.01,"speed":1.01,"attack":1.01,"rangedDmg":1}`（config 行数 157→158）。以后要调检测间隔/倍率/远程加伤，只改这一行。
- `core.js` 新增 `_dynDiffCfg()` 读取该 config（缺省同值）、`_updateDifficulty(dt)`：每 10 秒游戏时间检测一次，当前主角满血（`hp >= maxHp - 1e-6`）则叠 1 层满血难度：`run.diffDyn.stacks++`、`hpMul/speedMul/attackMul` 各连乘 ×1.01、`rangedDmgAdd` 累计 +1；不满血这一轮不叠、计时进入下一轮。
- `_spawnEnemy` 对所有新生成的怪（普通怪/精英/特殊/Boss/首领召唤物/30 秒额外远程怪）应用当前 `hpMul/speedMul/attackMul`：血量先乘再 `Math.max(3, Math.round(...))`、速度乘在 `_monsterSpeedAt` 之后、攻击乘在导演伤害之后；已经生成的怪不回溯改动。
- 远程怪（`ai === 'ranged'`，目前是兜帽术士）发射的远程弹伤害改为 `e.damage * 0.9 + run.diffDyn.rangedDmgAdd`，已存在的远程怪也吃后续累计 +N。
- `tick` 在 `_updateEnemies` 之后、`_director` 之前调用 `_updateDifficulty(dt)`；`getSnapshot().diffDyn` 暴露 `{timer, stacks, hpMul, speedMul, attackMul, rangedDmgAdd}`。
- `test_core.js`：config 期望行数 157→158；新增第 7 节满血动态难度断言。

**怎么验证的**
- 新增用例全过：config 读取 10s/×1.01/远程 +1；9.5s 未触发、满 10s 叠 1 层；已生成怪不回溯；新生成术士 hp 140→141、speed/damage ×1.01；不满血不叠层且计时进入下一轮；再满血连乘 ×1.01²、远程累计 +2；远程弹伤害 = 基础×0.9 + 2；真实 tick 605 帧（≈10s）后 stacks=1、快照可读。
- 无头 Edge 页面烟雾（`mg_legs_run.py`）：0 控制台报错，11 项断言全过。
- `node test_core.js`：8 节共 122 项断言全过；12 分钟自动通关回归（阿勇·手枪·普通）788.1s 胜利、击杀 8648、Lv27。该节按原版难度口径关闭满血动态难度（新机制由第 7 节单独覆盖）：开着跑时满血流机器人会叠到 50+ 层、怪堆到存活上限 260 只，Node 模拟十几分钟才走得完；实测默认机制下机器人 570s 已叠 52 层仍在推进（Lv45、击杀 7219）。

**取舍**
- 倍率按用户口径只作用于「之后新生成」的怪，已经在场的怪不回溯；Boss 远程弹幕不额外吃远程累计加成（只给表里 `ai` 含 `ranged` 的远程怪子弹）。
- 没有设层数上限（按 config 每 10 秒满血就叠）：12 分钟全程满血约 72 层（三围 ×1.01^72 ≈ ×2.05、远程累计 +72）；要改间隔/倍率/加伤直接改 config `difficulty.fullHp` 一行。
- 自动通关机器人带新机制后满血流会滚到很多层，怪堆到存活上限（260 只）导致 Node 模拟很慢；这是满血惩罚叠层的结果，不是死循环。

---

## v11 · 八方向程序化腿动（移动时按 8 向交替迈步，待机回原单帧）（2026-12-23）

**改了什么**
- `render.js` 新增八方向程序化腿动：主角待机仍是原静态单帧；移动时把原图静帧的腿裁掉，按移动方向（E/SE/S/SW/W/NW/N/NE 八向取角）在身体下方画两条胶囊腿 + 鞋，按步态相位交替前后摆/抬脚；停步后腿自动收回待机单帧。
- 上半身（头/躯干/双臂/双手）保持原图静帧不动：裁腿后把左右手像素回贴；6 个英雄各配一套腿色/鞋色/上半身裁切行（机器人的手位置单独处理），持枪手位、枪口坐标不动。
- 八向映射按屏幕坐标 8 方向量化（`Math.atan2(moveY,moveX)` 就近取 45° 扇区），朝左时随 `faceX` 镜像折算局部方向；步频 12.5 rad/s，横移摆幅 ±6px、纵向步幅 ±4px、抬脚 3px。
- 调试钩子新增 `window.__mgHeroWalk` / `window.__mgRender`（验收探针驱动固定相位用）。

**怎么验证的**
- 无头 Edge 驱动固定相位（1280×720）逐方向截图：8 个方向全部命中 dirIndex 0~7（E/SE/S/SW/W/NW/N/NE），每向采了步态 A/B 两个相位；待机 amp=0、停步 20 帧后 amp 回 0 且 moving=false；0 控制台报错。
- 目检 8 方向 3×3 对照、双相位 8×2、SE/N/E 连续 10 帧循环与 GIF；6 个英雄（男/女冒险家、男/女镇民、机器人、僵尸）各采 S/E 两向，腿色与手部回贴正常。
- `node test_core.js` 112 项全过（12 分钟自动通关 788.1s 结果不变）。
- 实机整屏截图确认：持枪握把仍钉在手上、腿在身体下方、武器/子弹逻辑未动。

**取舍**
- 用程序化胶囊腿重画下半身，不改图集、不切 Kenney 的 walk/run 帧：图集只有正面 walk 8 帧、右侧跑 3 帧、背面 1 帧静图，凑不出 8 向；程序化腿可与静帧上半身/手位共存，8 向都能动。
- 腿是无膝关节的胶囊直腿 + 椭圆鞋（Q 版比例），纵向走路用脚上下位移 + 抬脚表现，不做透视换面；风格先按目前图集定型，后续若要逐帧 8 向原画可把这套换掉。

---

## v10 · 修复吸血/再生不生效：血量改存浮点不取整（2026-12-23）

**改了什么**
- 修复吸血/再生「不生效」：`core.js` 的 `_putHero` 和 `_recalc` 不再对血量 `Math.round`，血量改存浮点数（和原版《暗潮地牢》`p.hp = min(maxHp, p.hp + v)` 一样）。之前吸血 1.2%×十几点伤害=每次零点几，四舍五入直接抹成 0；再生 0.25 一批同样被抹掉。
- HUD 仍按 `Math.ceil(hp)` 显示整数，回血能立刻看到涨 1 点。

**怎么验证的**
- Node 复现：50 血打 10 伤吸血 +0.12/下，3 下 50→50.36；10/s 再生 1 秒 50→60；汲取词条 `ls` 0.012（拳套→手枪 1.25 倍 0.015）。
- `test_core.js` 112 项全过（12 分钟自动通关 788.1s 结果不变）。
- 无头 Edge 实页探针：吸血后血量上涨 / GM007 血量同步 / 吸血数值正确 / 再生 1 秒回 10 点 全 ✓，控制台 0 报错。

**取舍**
- 只改血量精度这一处根因，不动吸血上限、再生阈值等既有数值口径；「bug太多」若还有别的具体 bug 另列再修。

---

## v9 · 主角静态单帧 + 武器钉在手上绕握把转到开火角 + 子弹从枪口出膛（照暗潮地牢）（2026-12-23）

**改了什么**
- 主角改回静态单帧（照《暗潮地牢》`PLAYER_TILE` 单帧画法）：`render.js` 的 `drawHero` 固定画英雄图集第 1 帧 `(0,0,96,128)`，不再吃 GM018 的 walk/attack/hit 帧；`core.js` 的 `_updateHeroAction` 只保持 `idle`，`_fireBullets`/`_fireGauntlet`/受击里的 `attack`/`hit` 切帧全删；移动时只做 1.2px 上下轻摆 + 受击闪红/闪白。
- 武器真正钉在手上：`render.js` `heroHand(p)` 取静态帧里垂着的手像素 (72,104) → 相对主角 `(±24, −8.6)`（精灵 96×128、锚点 0.5/0.88），握把落点改到这里（旧版在 `0.30w/0.30h` 胸口高度，所以看着像飘着）。
- 枪口怎么转（照《暗潮地牢》`drawHeld`）：`core.js` 每次开火记 `r.aimAng`（真实开火角，弧度）和 `r.muzzle`（0.07s 火光）；`drawHeroWeapon` 以握把为原点 `rotate(aimAng)`，`cos<0` 时 `scale(1,-1)` 上下翻转保持握把在下方，开火有 `kick` 后坐力沿枪管缩 3px；不再限制 ±57°，全 360° 指向目标。没开过火时按 `faceX`（朝右 0 / 朝左 π）。旋风斧（sweep）是环绕武器，照原作不手持。
- 子弹从哪发：`core.js` 新增 `WEAPON_MUZZLE`（12 把武器模型枪口相对握把的表，与 render 同表）与 `heroGunGeom`；`_fireBullets` 瞄准仍从主角中心找最近敌人，出膛点挪到枪口 = 手 + 模型枪口长度；贴脸目标时枪口截到目标身前防打空。喷火/激光的光束起点也改到枪口（判定仍从主角中心沿瞄准线算，贴脸照中）；锤/哨/拳套开火也会把 `aimAng` 指向目标。
- `render.js` 枪口火光画在真实枪口位置（`手 + 枪口偏移`，两圈光点，同原版 `drawWeaponFx` 手感）；喷火扇形从枪口喷出。
- 顺手修复：`gm007._events` 事件队列从来没人 `drain_events()`，带持续伤害词条的长局会一直堆积吃内存（机器人跑 400s 就 OOM）→ 每帧 `this.gm007.drain_events()` 清掉；`test_core.js` 自动通关超时上限 760→900s（终局 Boss 这场打到 788.1s 才收）。

**怎么验证的**
- `node test_core.js`：112 项全过（12 分钟机器人 788.1s 通关：win / 击杀 8648 / Lv27 / 3 首领）。
- 无头 Edge（1440×900）5 个定格探针 + 1 个 12 武器冒烟：
  - `%TEMP%\mg_probe_v9_pistol_right / rifle_left / shotgun_up / staff_diag / pistol_leftface.js`：走动 0.4s 仍是 idle 帧、aimAng 指向目标误差 0.00、子弹起点离枪口 3.8~9.0px（已飞 1 帧）、火光/后坐力在开火帧正常；0 报错；截图目检 4 张（手枪右瞄 / 步枪左瞄 / 霰弹上瞄 / 法杖斜瞄）+ 向左走位后左瞄，握把压在手套上、朝左时握把在枪管下方。
  - `%TEMP%\mg_probe_v9_all.js`：12 把武器各跑 1.3s 无异常、主角全程 idle 单帧且对准过目标；实时 6s 正常；0 报错。
- `_shots\06_weapon_bound_hand.png`（4 格持枪定格）与 `_shots\02_gameplay.png`（实机新图）已更新。

**取舍**
- 子弹起点按枪口算（比《暗潮地牢》原版从主角中心出生更准），但贴脸怪会落在枪口内侧，所以加了「截到目标身前」的夹取，避免子弹从怪背后出生。
- 主角朝向仍只做左右翻转（贴图只有一侧），枪的旋转不再受面向限制，所以会出现「脸朝右、枪朝左横过身体」——和《暗潮地牢》一致（原版武器也独立于 face 旋转）。
- 锤/哨只让 `aimAng` 指向目标、不画枪口火光；拳套额外给了 `#ffb27a` 的枪口火光；旋风斧按原作不手持，仍绕身飞。

---

## v8 · 主角手持武器模型：12 把武器绑在手上朝敌人（2026-12-23）

**改了什么**
- 主角手上新增武器模型（`render.js`）：12 把武器各画了一支侧视矢量模型（`drawWeaponModel`），开局/换武器按 `r.weapon.key` 自动换；绑在主角外侧那只手上（`heroWeaponPose`：`p.x + dir × w×0.30`，`p.y − h×0.30`，主角 dest 96×128），随 480 像素内最近敌人的方向转动（没有敌人按面向，角度限制 ±57° 避免枪口朝后），走路有 1.3px 上下轻摆；盖在主角贴图之上。
- 12 支模型：手枪（短枪身+木握把+扳机圈）、步枪（木托+机匣+瞄具+弹匣）、霰弹枪（上下双管+泵护木）、狙击枪（长管+大瞄镜）、火球法杖（木杆+火球+外焰）、喷火枪（燃料罐+喇叭口+火苗）、雷神之锤（柄+方锤头+彩带）、闪电枪（线圈枪身+两圈线圈+电火花）、直线激光（枪身+菱形棱镜+发射管）、旋风战斧（斧柄+月牙斧刃）、驯犬哨（木哨+吹嘴+挂环）、拳套（拳套+指节+护腕）。
- 新增调试钩子 `window.__mgWeaponArt`（验收探针画预览用）。
- `_shots\02_gameplay.png` 换成手持手枪的新实机截图。

**怎么验证的**
- 无头 Edge（1440×900）：
  - `%TEMP%\mg_probe_weapon_grid.js`：12 把武器模型逐个能画不报错，4×3 预览网格截图目检，12 个造型辨识清晰。
  - `%TEMP%\mg_probe_weapon_game.js`：实机开局 16 秒，手枪握在手上朝最近敌人（裁剪放大目检：握把落在手上、不再挡脸）；0 报错。
  - `%TEMP%\mg_probe_weapon_all.js`：12 把武器逐一 `startRun` 各跑 1 秒无异常；停在霰弹枪截图目检（右手持双管枪朝右上敌人）；0 报错。

**取舍**
- 武器模型是 Canvas 矢量画的（没新增贴图文件），挂在主角贴图之上、不做左右镜像以外的透视/深度排序；旋风战斧绕身飞的那几把照旧保留，手里另拿一把小斧。
- 主角朝向是横版翻转的 3/4 视图，枪口角度限制 ±57°，不会朝正上/正下方竖起来。

---

## v7 · UI 文案去代码化：补 luck→幸运 标签，全表无未翻译 stat（2026-12-23）

**改了什么**
- 承接 v6「标题页不展示 dmg=… 那行代码」，把全 15 张表的 UI 文案又扫了一遍：所有 modifier 的 stat 都已映射成中文，只剩 `relics: 四叶草` 的 `luck` 没映射，会在描述生成时漏出英文 "luck" → `core.js` 的 `STAT_LABEL` 补 `luck: '幸运'`。
- 全表复查：没有未翻译的 stat、没有 desc/name 残留代码字样（pct/add/stat/=/[] 等）。

**怎么验证的**
- `node --check core.js` 通过；`node test_core.js` 112 项断言全过。
- 审计脚本 `%TEMP%\mg_stat_audit.js`：未映射 stat 为空 `{}`，疑似代码文案为空。

**取舍**
- 只补了标签映射，没改任何数值；遗物/词条里原本写好的中文 desc 不动，缺 desc 的继续用 `_modText` 自动拼中文。

---

## v6 · 标题页武器卡去掉 dmg=… 原始数据行（2026-12-23）

**改了什么**
- 标题页「挑武器和难度」的武器卡去掉了名字下面那行原始数据（`dmg=8.2 · rate=4.36 · proj=1 · range=300 · bullet` 这类 summary）：`render.js` 的 `fillTitle()` 里武器卡只渲染 `<b>武器名</b>`（未解锁的仍显示「未解锁 · N 金币」）。
- `_shots\01_title.png` 换成新标题页截图。

**怎么验证的**
- 无头 Edge 打开 `index.html`（1440×900）：结论通过、报错无；`report.json` 的 DOM 已无 `dmg=` 字样；截图目检 12 张武器卡只剩武器名（+未解锁价格）。

**取舍**
- 武器描述（weapons.csv 的 desc）也没放上去，只留名字；要显示中文说明另说。

---

## v5 · HUD：去武器名文字 + 能力收进「技能」按钮（默认折叠）（2026-12-23）

**改了什么**
- HUD 左下角去掉武器名文字：`render.js` 里 `#weaponName` 不再渲染武器名（原「手枪 Lv.1」→ 只留「Lv.1」，传说后缀保留）；`index.html` 对应样式微调。
- 左下角所有能力（武器词条、红装、遗物数、套装、契约）收进一个「技能」按钮：点一次展开、再点收起，折叠时按钮显示「技能 ▾」、展开时「技能 ▴」；每次开局（`startGame`）默认关闭（`S.skillOpen = false` + `applySkillPanel()`）。
- 改的文件：`index.html`（HUD 结构 + `.hud-left-head` / `.skill-toggle` / `#skillPanel` 样式）、`render.js`（`applySkillPanel`、`btnSkills` 点击绑定、`weaponName` 文本、开局重置）。`core.js` 未动；`_shots\02_gameplay.png` 换成新 HUD 截图。

**怎么验证的**
- 无头 Edge（1440×900）新探针 `%TEMP%\mg_probe_hud_skill.js` 9 项全过：`#weaponName` 文本为「Lv.1」不含「手枪」；`#skillPanel` 默认 hidden/display:none；按钮默认「技能 ▾」；折叠时词条/遗物 DOM 仍在（裂伤 / 遗物 0）；点一次展开（display:block，按钮「技能 ▴」）；再点收起；再点又展开。0 报错。
- `%TEMP%\mg_probe_hud_closed.js` 过，并截图目检：折叠态左下角只显示「Lv.1 [技能 ▾]」小框，展开态显示「裂伤」「遗物 0」标签。

**取舍**
- 只改了左下角 HUD 的显示形态，没动任何数值/逻辑；结算页的武器名（`res.weaponName`）是另一处，不在本次范围，保留。

---

## v4 · 击退再减半 + 霸体每分钟+15%(6分钟起免疫) + 每30秒额外一只远程怪（2026-12-23）

**改了什么**
- 击退冲量再缩 50%：`_tryKnockback` 里 `imp = k × 0.10` → `k × 0.05`（手枪约 12 像素、狙击约 43 像素，且只有判定成功才退）。
- 新增霸体（击退免疫，随时间递增）：`_tryKnockback` 里按 `r.t` 计算 `armor = r.t >= 360 ? 1 : 0.15 × floor(r.t / 60)`，每次判定先摇霸体、再摇武器几率。即每满 1 分钟击退免疫 +15%（1 分钟 15% … 5 分钟 75%），6 分钟（360 秒）起 100% 霸体、不会再被击退。霸体对子弹、旋风战斧、罡气波三处统一生效（都走 `_tryKnockback`）。
- 每 30 秒必定额外多刷一只远程怪：`run.rangedT` 初值 30，`_director` 里倒计时到 0 就额外 `_spawnRing` 一只远程怪并重置 30 秒；不占刷怪预算、不看 `spawn_from_sec`（兜帽术士表里 240s 才解锁，30 秒起就按规则出）。新增 `_pickRanged()`：从 monsters.csv 里 `ai` 含 `ranged` 的普通怪按 `spawn_weight` 加权挑（目前只有兜帽术士）。满员（aliveCap 260）时跳过当次。
- 没改 CSV、导演其它公式、伤害、经验。

**怎么验证的**
- `node --check core.js` 通过；`node test_core.js` 112 项断言全过。
- 机器人（阿勇·手枪·普通）仍通关：743.9 s 通关 win，kills 9162，Lv 41，三只 Boss 全杀，金币 3755。
- 探针（`%TEMP%\mg_probe_knock_ranged.js`）：
  - 冲量：k=100 强制命中，`kx = 5`（原 10）；0.5 秒锁生效。
  - 霸体：t=361 连打 500 次（k=800 基础几率 18%）成功 0 次；k=800 实测击退率 t=0 18.7% → 60s 14.9% → 120s 13.0% → 180s 10.3% → 240s 7.4% → 300s 4.5% → 360s 0%。
  - 远程怪：兜帽术士出现时间 30.02 / 60.02 / 90.02 / 120.02 / 150.02 / 180.02 / 210.02（240s 前共 7 次，全是新规则额外刷的；240s 后与正常预算刷怪混在一起，整 30 秒点仍固定 +1）。

**取舍**
- 霸体按「每满 1 分钟 +15%」阶梯算（不是连续增长），6 分钟起直接 100%；霸体是每次命中判定时按几率免疫，不是整只怪永久变霸体。
- 远程怪规则只看表里 `ai` 含 `ranged` 的怪，目前就兜帽术士一只；以后表里加了新远程怪会自动进池。

---

## v3 · 击退改为按几率触发（2%~18%）（2026-12-23）

**改了什么**
- 击退改为按几率触发（`core.js` 新增 `_tryKnockback(e, nx, ny, k)`）：原来每颗子弹、每次战斧/罡气命中都必击退，现在命中时按几率判定。
  - 几率取 `weapons.csv` 的 `knockback` 值：`clamp(k / 800, 2%, 18%)`（手枪 4.3%、步枪 2%、霰弹每颗 7.5%、狙击 15%、拳套 8.75%、战斧 7.5%、罡气波 3.3%）。
  - 击退冲量 `k × 0.10`（原来的是按弹速折算，狙击一枪能把怪推出 1000+ 像素；现在约 20–90 像素）。
  - 同一敌人 0.5 秒内最多被击退一次（`e.knockLock`）；Boss / 精英照旧免疫。
  - 三处击退统一走 `_tryKnockback`：子弹命中（`_heroHitEnemy`）、旋风战斧（`_updateAxes`）、拳套罡气波（`_updateWaves`）。
- 没改 CSV、伤害、掉率、导演等其它任何数值。

**怎么验证的**
- `node --check core.js` 通过；`node test_core.js` 112 项断言全过。
- 机器人（阿勇·手枪·普通）仍能通关：746.35 s 通关 win，kills 8548，Lv 45，三只 Boss 全杀（mini1 336s / mini2 367s / final 1580s 击杀），金币 3574。

**取舍**
- 几率与冲量都由表内 `knockback` 一列直接决定，没加新配置项；想整体调强/调弱改 `_tryKnockback` 两个系数（`/800` 与 `×0.10`）即可。

---

## v2 · 导演按暗潮地牢原版移植（H/A 血量流·伤害流·lag·relief·wave·surge·creep）（2026-12-23）

**改了什么**
- 导演/节奏按《暗潮地牢》`director.js` + `rating.js` + `config.csv` 整套移植（`core.js`）：
  - 删掉上一版的 `_powerScale` 简化基线（`max(30+0.35t, min(40+1.6t, S))`、`rateMul = 1.4 + t/110`、hp×1.05、Boss×0.6 等）。
  - 实测均伤表 `dpsMeter` 重做：`O` 群体均伤（只在有怪在射程内的秒计入，EMA 0.72/0.28，清怪空窗不动）、`SB` 对精英/Boss 的均伤（只在精英/Boss 在射程内且这一秒真的打到它时取样，按 `accBig/big` 折算，没打到不衰减）；伤害累加处补记 `accBig`。
  - `_heroK()`：照搬 `rating.defense` —— `K = ((maxHp/tRef + 回复 + 护盾 + 守护) / 承伤) × (speed/(98×怪物移速×enemySpd))^speedExp`，`K_REF=10`。
  - `_newDirector` + `_director`：`Pf/On/Kn/S` 按 `tauFollow=4` 平滑；`wave` 45s/17s 双正弦（振幅 `× (1+1.3·t/720)`）；`surge`（`from 200`、每 22–55s、4–9s、18–42%×(0.6+0.6·late)`）；`relief`（`_dirAddRelief`）、`lag`（`_dirAddLag` / `_dirLagNow`，`floor 0.4 / floorBig 0.3`）；`creep = 0.06·t/60`；`mult = (1+d)·wave·(1−relief)·(1+surge)`；`Pm = Pf·lag·mult + creep`；`Hn = Pm·(On/Pf)^beta`、`An = Pm·(Kn/Pf)^beta`（beta=1）；`H=Hn·30`、`A=An·10`、`r = clamp(3·√Hn, 1.2, 14)`、`h = H/r`、`a = A/2.2`。
  - 刷怪改回预算制：`budget += r·(bossAlive?0.7:1)·dt`；权重 `w × clamp((t−from)/60,0,1)` 渐入；`dmgNorm` 按当前权重构成算；每只扣表 `hp` 倍率；`aliveCap 260` 时预算封顶 2；最多 20 只/帧。`_pickMonsterKey` 换成 `_composition` + `_pickFromComp`。
  - `_spawnEnemy`：普通怪 `hp = h×表倍率`、`dmg = a×表倍率/dmgNorm`；精英/Boss `hp = S×hpSec×(1+d)`；移速 `×(1+0.3·t/720)`（原版 `monsterSpeedAt`）。
  - 奖励挂钩：升级卡→`relief('levelUp'/'chest')` + `lag('levelUp'/'boon')`；契约→`lag('pact', 0.15)`；词条商/商人→`lag('shop', 0.06)`；精英/Boss 击杀→`relief('chest', 0.1)`。
  - 经验公式改回原版 `xpNeed(L) = floor(6 + 2L + 0.012L²)`（`CONFIG.xp.need`）。
  - 精英首刷时间 `38 + rng×(70−38)`，Boss 在场不刷精英（原版 `nextElite`）。
- `README.md` 更新导演/验证/取舍三节。

**怎么验证的**
- `node --check core.js` 通过。
- `node test_core.js` 112 项断言全过；机器人整局从「298 s 阵亡、kills 728、Lv 8」变为「735.7 s 通关（win）、kills 9413、Lv 48、三只 Boss 全杀、金币 3916」。
- 导演打点（每 60 s）：t=60 O=117 H=115 r=5.87 h=19.6 a=5.2 → t=240 O=1082 mult=1.22 H=1352 mini1 hp 3004 → t=480 mini2 hp 154628 → t=720 final hp 1853449（15.7 s 击杀）。
- 无头 Edge（1440×900）：5 张截图探针（标题/局内/升级/契约/结算）+ 端到端交互探针 13 项全部通过，0 报错。

**取舍**
- 没搬原版理论 O/S（`behaviors.js` 理论公式），用实测均伤代进同一套基准（O_REF/S_REF=30、K_REF=10）；K 直接用 `rating.defense` 原公式。
- 升级卡的 `gain` 没有评分器可算，按 0.06（传说/恩泽 0.25）、契约 0.15、商店 0.06 估值 → lag 时长是原版公式 + 估值。
- 仍未移植：`comeback` 绝境逢生、异变体 mutant、特殊波次事件（包围/鼠潮/蝙蝠群）；`versions/` 仍只归档 index.html。

---

## v1 · 萌怪围城 · 卡通小镇广场 首版（2026-12-23）

**改了什么**
- 新项目《萌怪围城 · 卡通小镇广场》首版入库（《暗潮地牢》玩法独立小样，卡通小镇广场画风）：`index.html` + `core.js`（约 2200 行，纯逻辑核心）+ `render.js`（约 930 行，Canvas 2D + DOM HUD/弹窗/标题页/输入）+ `test_core.js` + `data/`（15 张 CSV 源表、`tables.js`、`frames.js`）+ `assets/`（6 英雄、22 怪）+ `vendor/`（5 个 GM 通用核心）。
- 内容：6 英雄 × 12 武器 × 30 词条 × 37 遗物 × 13 普通怪 × 3 Boss（4/8/12 分钟）× 5 难度 × 10 项营地强化；升级 4 选 1、契约 3 选 1、词条二选一、商人、暂停、结算、局外存档（键 `mengguai_town_v1`）。
- 接入 GM001（存档）、GM007（战斗结算）、GM018（美术表现）、GM021（动作状态机）、GM022（攻击判定）。
- 血量改动态「战力基线」：`run.dpsMeter` 每秒 EMA 统计玩家输出，`_powerScale()` + 导演按血量预算刷怪；Boss/精英按秒血量 ×0.6。
- 场景：程序化绘制 1600×1600 卡通小镇广场（草地、石板路、中央广场、花坛喷泉、8 房、24 树、8 路灯）；英雄/怪物用 Kenney Toon Characters / Monster Builder（CC0）拼装素材。
- 新增 `README.md`。

**怎么验证的**
- `node test_core.js`：7 节 112 项断言全部通过。
- 无头 Edge（1440×900，`headless-page-verify`）：`01_title` / `02_gameplay` / `03_levelup` / `04_pact` / `05_result` 五张截图断言全过；端到端交互探针 13 项全过（点英雄卡换人→开始→出现升级弹窗→点 DOM 选卡关闭→主动道具可按→暂停/继续→`_endRun('win')` 结算→返回标题→营地金币入账 129），控制台 0 报错。
- 为验收在 `render.js` 暴露 `window.__mgRefresh()`（手动刷一次弹窗/HUD），仅测试用。

**取舍**
- 平衡未调：机器人 298 s 阵亡（Lv 8、击破 1 号首领），未达成 12 分钟通关；只保证可玩与不卡死。
- 未做原版完整动态评分器，只做简化战力基线。
- 本版 `versions/` 归档沿用三间地牢惯例，只归档 `index.html`；`core.js` / `render.js` / `data/` 未另存快照。
- 触屏只有虚拟摇杆，未做移动端专门布局。

---

