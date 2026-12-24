## v8 · 标准模块样板补齐：GM003/004/005/008/009/017/025/026/027 实接（2026-12-24）

**改了什么**
- `dungeon_core.js` 实接 **GM003 角色属性**（`createUnitStats` 统一建模 4 英雄基础属性，再灌给 GM004/GM007）和 **GM025 对局流程**（`RunState + FlowController`：title→playing→result，穿门 `descend` 房间深度，清房/击杀/命中/伤害/闪避计数器同步，死亡 `lose`、BOSS 击杀 `win` 驱动宿主 `result`）。
- `dungeon_core.js` 实接 **GM004 玩家角色**、**GM005 敌人角色**、**GM008 场景**（三方实例与宿主血量/位置/受击/死亡/传送门状态同步）。
- `index.html` 实接 **GM009 场景表现**（只读消费 GM008 `getViewState()` 与事件，画传送门标记和场景 cue 提示环）、**GM017 摄像机**（替换手写 `camFor`，512×320 视口跟随并在 768×480 地图边界内 clamp）、**GM026 美术资源登记**（14 张图片登记与 `resolve` 加载判定）、**GM027 音效合成与播放**（20 个合成音效 + 7 段琶音登记，`playSound` 门控静音/未知键，真实 WebAudio 仍由 `audio.js` 播放）。
- `vendor/` 新增 9 个标准核心 JS（gm003/004/005/008/009/017/025/026/027），`index.html` 按顺序引入；未改页面布局、数值与原有玩法。
- `test_dungeon_core.js` 新增 GM004/5/8 与 GM003/25 实接断言，共 17 项；README 接线表与文件清单同步。

**怎么验证的**
- `node test_dungeon_core.js` → 17/17 通过，4 英雄完整通关数据与上一版一致。
- 无头 Edge 加载零 console/page/资源错误；CDP 探针确认 GM009 场景状态有传送门/提示 cue、GM017 相机结果与旧 `camFor` 一致、GM026 登记 14 张图、GM027 登记 27 个音效；发布构建清单自动识别模块从 13 个增到 19 个（GM001/003/004/005/007/008/009/016/017/018/019/020/021/022/025/026/027/028/057）。

**取舍**
- 当前游戏没有主动技能/状态效果/掉落背包系统，GM006/024 等模块不硬接，避免改变现有玩法；后续需要对应玩法再加。
- GM027 作为音效登记与静音/音量门控，真实合成仍沿用 `audio.js` 的 WebAudio 引擎（GM027 只产出参数，不直接创建 AudioContext）。

---

## v7 · 设置面板接入 GM057 通用设置面板（暗潮地牢同款）（2026-12-24）

**改了什么**
- 新增 `vendor/gm057_settings_panel_core.js`（GM057 v1.0.0 标准核心，接口 `settings.panel`）：暗潮地牢同款金色标题 + 开关行 + 返回 + 底部 credit 的设置面板，带归一化、Web Storage 持久化与 `onApply` 同步。
- `index.html` 在 GM016 面板能力脚本后加载 GM057 核心；开始界面按钮行在「开始游戏」右侧新增 `设置` 按钮（`#btn-settings-title`，`.btn.ghost.big`）；顶部 HUD 操作区在「暂停 P」左侧新增 `设置` 按钮（`#btn-settings-hud`，`.btn.ghost.small`）；`i18n.js` 新增 `btn.settings`（设置 / Settings）。
- `index.html` 内联脚本在 `sfx` 创建后挂载 `GM057Settings.mount`（`storageKey: arpg_settings_v1`，只传 `sound` 一项），`onApply` 把音效开关同步到 `sfx.on`；`initPanelCapability()` 后绑定两个设置入口；设置面板打开时 `window.keydown` 直接返回，避免 P 等快捷键穿透解除暂停；`__ARPG__.settingsPanel()` 调试句柄。
- 未改 `dungeon_core.js`、战斗数值、音效合成、GM016 面板栈与原有布局；只在开始界面按钮行和 HUD 操作区各新增一个设置按钮。

**怎么验证的**
- `node test_dungeon_core.js` 15/15 全过，4 英雄通关数据与上一版一致。
- 无头 Edge 实机探针 32/32 全过、0 页面报错：GM057 1.0.0 加载；设置面板已挂载且初始关闭；标题页/HUD 两个入口文案「设置」；点开面板标题/仅一项「音效」/返回/暗潮同款 credit/overlay fixed z-index 9999；点击音效 `store.sound=false`、行去掉 `.on`、`aria-checked=false`、`localStorage.arpg_settings_v1` 写入 false；Esc 关闭后开始界面仍在；重开保持关状态，再点恢复 true 并写回；返回按钮关闭；开始游戏→暂停→HUD 设置入口打开面板（暂停遮罩保留、游戏保持暂停）→切换 sound=false→关闭后回暂停画面→继续恢复战斗；最终暂停态打开设置面板截图目检（标题页新按钮位置正常、设置面板视觉为暗潮同款）。
- 截图目检：开始界面「开始游戏 / 设置」两按钮居中并排，无错位；暂停遮罩上设置面板布局正常。

**取舍**
- 本游戏目前只有音效一个可持久化设置项，所以 `items` 只传 `sound`，面板只显示「音效」一行，不出现假开关；GM057 默认四项仍完整保留，未来接画质/自动施法等可直接启用。
- 选 GM057 自带 overlay 独立挂载（`z-index:9999`），不注册进 GM016 `PANELS` 栈，避免 `syncPauseUi` 每帧 `sync('pause',…)` 把设置面板覆盖或关闭。
- 按 `versioned-ship` 惯例只归档 `index.html`；v7 同时依赖同目录更新后的 `i18n.js` 与新增的 `vendor/gm057_settings_panel_core.js`。

---

---

## v6 · 弹窗界面接入 GM016 通用面板能力（2026-12-24）

**改了什么**
- 新增 `vendor/gm016_panel_host.js`（GM016 v0.1.0 标准核心）与 `vendor/gm016_panel_capability.js`（通用面板能力适配层，基于 GM016Core `PanelHost` 统一管面板注册 / 打开关闭 / 聚焦 / 模态栈 / 内容版本 / 事件，并同步到宿主已有 DOM 挂载点；不合并业务面板、不注入 CSS，两游戏共用同一份文件）。
- `index.html` 在 `dungeon_core.js` 前加载 GM016 核心与通用面板能力。
- 手写的开始 / 暂停 / 结算遮罩状态切换改为 GM016 三个 `PanelDef`（`start` / `pause` / `result`）：`openStartMenu`、`enterGameFromMenu`、`hidePauseAndResult`、`syncPauseUi`、`updateHud` 结算分支全部走 `PANELS`；结果卡 HTML 与按钮绑定收口到 `renderResultPanel` 内容适配器。
- 未改 CSS、DOM 结构、战斗数值与页面视觉排布；v1.2.0 玩法不变，只换面板壳与页面栈管理。调试句柄 `__ARPG__.panelHost/panelView` 可查 GM016 状态。

**怎么验证的**
- `node test_dungeon_core.js` 15/15 全过，4 英雄通关数据与上一版一致。
- 无头 Edge CDP 实机验收（两游戏合计 37/37 全过、0 console error）：三间 14 项验证开局 GM016 `start`、开始游戏关闭 `start`、P 暂停/恢复 `pause`、失败/胜利结算 `result`、返回标题 `result→start`、再来一局关闭 `result`；3 张实机截图（两游戏合计 6 张）目检与旧版外观一致。

**取舍**
- 选「统一能力」不「合并业务面板」：GM016 负责面板栈、模态阻断、内容变更与生命周期，两游戏各自保留 `PanelDef`、内容适配器与主题 CSS，避免把两个游戏的业务弹窗耦合成一套。
- 未直接用 GM016 内置 `mountPanelHost`：三间开始/暂停/结算是三个已定型的不同 DOM 挂载点；用通用能力适配层保留原 DOM/class/视觉不变，同时底层栈与内容更新仍由 GM016 `PanelHost` 统一驱动。
- 按 `versioned-ship` 惯例只归档 `index.html`；v6 同时依赖同目录新增的 `vendor/gm016_panel_host.js` 与 `vendor/gm016_panel_capability.js`。

---

## v5 · 暗潮地牢音效整体复制接入（WebAudio 合成）（2026-12-24）

**改了什么**
- 新增 `audio.js`：逐字复制《暗潮地牢》`src/core/audio.js` 的 20 个 `DEFS` + 7 套 `ARPS` 与 `Sfx` 合成逻辑（只加经典脚本 UMD 包装与 `Sfx.DEFS/ARPS` 审计导出），不引入任何音频文件。
- `index.html` 在 `i18n.js` 前加载 `audio.js`；创建 `window.Sfx` 实例并通过核心 `sound` 回调接到 `sfx.play`；首次 `pointerdown` / `keydown` 才 `unlock()` 创建 AudioContext，按钮与菜单操作播 `click`，页面切后台 `suspend()` / 回前台 `resume()`；不新增或改动任何界面布局。
- `dungeon_core.js` 新增可选 `options.sound` 与 `_sfx(name)`（Node 测试不传回调时保持静默），事件映射：近战 `swish`、箭矢 `shoot`、闪避 `blink`、受击 `hurt`、命中 `hit`、暴击 `proc`、击杀 `pop`、Boss 击杀 `boom`、进入魔龙房/Boss 二阶段 `boss`、Boss 三连火球 `flame`、红圈激活 `boom`、清场 `heal` + `chest`、传送门/换房 `powerup`、通关 `win`、失败 `lose`。
- 未改任何战斗数值、玩法逻辑与页面排版。

**怎么验证的**
- `node test_dungeon_core.js` 15/15 全过，4 英雄通关时间与数据与上一版一致。
- 包住 `createGame` 注入音效收集器跑完整 6 轮自动通关：收集到 15 种 cue（`blink/boom/boss/chest/flame/heal/hit/hurt/lose/pop/powerup/proc/shoot/swish/win`），全部命中暗潮音效表，无未定义键。
- `audio.js` 的 `DEFS/ARPS` 与暗潮源文件逐项 JSON 对比一致（20+7）。
- 无头 Edge CDP 实机 19 项（两游戏合计）全过、0 console error：三间部分 9/9，验证首次操作前 `ctx=0`、点击开始解锁 AudioContext、点击音 700Hz square、真实按 J 攻击发出 260Hz triangle `swish`，并截图目检画面无变化。

**取舍**
- 三间地牢没有枪械/拾取/升级/词条系统，按实际事件映射到最接近的暗潮音色（箭矢共用 `shoot`、闪避共用 `blink`）；`gem/coin/levelup/freeze/shield/affix` 等定义已完整复制备用，不强行制造触发点。
- `audio.js` 作为游戏目录本地经典脚本，保持核心 `dungeon_core.js` 不依赖 `AudioContext`，确保 Node 纯数据测试可继续无头运行。
- 按 `versioned-ship` 惯例只归档 `index.html` 到 `versions/`；新增 `audio.js` 随游戏目录交付，回滚到 v4 及以前不依赖它。

---

## v4 · 三间地牢 ARPG 中英文切换（2026-12-24）

**改了什么**
- 新增 `i18n.js`（基于通用模块 GM028 `TextTable`）：109 条界面词条 + 核心数据英译词典，覆盖开始界面、HUD、侧栏、暂停、胜负结算、操作图例、页脚、Canvas 名牌/飘字/传送门提示、战斗日志与怪物画像；动态日志通过 `tr()` 模板翻译。
- `index.html` 接入 `vendor/gm028_i18n_text_core.js` 与 `i18n.js`：静态 DOM 全部打 `data-i18n*`，动态节点每帧走 `t/tr`；新增标题页右上角 `#btnLangTitle` 与局内顶栏 `#btnLangHud` 两个「中 / EN」按钮，点击即时刷新整屏并写入 localStorage（key `three_room_dungeon_arpg.lang`），同时同步 `<html lang>`、`document.title`、语言按钮 aria；窄屏 390px 下开始界面顶部留白 56px，避免语言按钮压住 kicker。
- 未改 `dungeon_core.js` 任何战斗逻辑；`test_dungeon_core.js` 保持 15/15。
- 项目根目录新增 `LICENSE`（MIT，Copyright (c) 2026 GamePlug contributors），`README.md` 许可证一节同步更新并注明第三方素材/工具保留各自许可。

**怎么验证的**
- 离线词条审计 PASS：109 条 UI_TEXTS 的 zh-CN/en 均非空且英文无中文；`index.html` 使用的 107 个 UI key 全部存在；核心英雄/怪物/房间/动作/行为/画像/原因英文全覆盖；4 英雄真实通关日志与固定日志样本共 20 条、6 个标签无中文残留；中文模式 `tr()` 原样返回。
- 无头 Edge CDP 实机验收 64/64 通过、0 console error：真实鼠标点击标题页与局内语言按钮；localStorage 持久化（刷新后仍英文）；中/英文开始界面、局内 HUD、敌人列表/战斗日志、第 2/3 间（毒蛛/食人魔/魔龙 BOSS 血条与阶段）、暂停、失败、胜利遮罩全部无中文残留；Canvas 英雄/怪物/BOSS 标签英文无中文；390×844 窄屏标题按钮不压 kicker/标题、无横向溢出；10 张截图已目检。
- `node test_dungeon_core.js` 15/15 通过，4 英雄通关数据与 v3 一致（knight 39.43s / berserker 38.60s / ranger 27.40s / guardian 51.45s）。

**取舍**
- 只做中/英双语（与 GM028、《萌怪围城》同口径），未扩其他语种；核心 `dungeon_core.js` 保持语言无关，中文原文作为翻译键由前端 `tr()` 映射，保证纯数据测试与核心回归零影响。
- MIT 许可覆盖平台代码；第三方素材与工具（Superpowers CC0、agent-sprite-forge MIT 等）保留各自许可，不混入 MIT 声明。
- 按 `versioned-ship` 只归档 `index.html` 到 `versions/`；新增的 `i18n.js` 与 `vendor/gm028_i18n_text_core.js` 随游戏目录交付，回滚旧版（v3 及以前）不依赖它们。

---

## v3 · 三间地牢 ARPG v1.2.0：怪物/BOSS 尸体处理（死亡后闪 3 下消失）（2026-12-21）

**改了什么**
- 新增怪物/BOSS 尸体处理：死亡后先定格 0.18s，随后「隐藏半拍（0.12s）→ 亮闪半拍（0.12s，brightness(2.15) 高亮）」交替 3 次，共 0.90s 后尸体从画面消失。
- 核心 `dungeon_core.js` v0.3.0：新增 `CORPSE_BLINK_HOLD/HALF/COUNT/TOTAL` 与 `corpsePhaseAt`，每个敌人维护 `corpseElapsed/corpseState/corpseVisible/corpseFlash/corpseGone`；`step()` 每帧推进 `_updateCorpses(dt)`；新增 `tickCorpseFx(dt)` 让胜利/失败后不再 step 的结算态仍能把残留尸体闪完消失（不推进时间/战斗）。
- `renderData().actors` 在尸体隐藏帧与消散后直接剔除该怪物条目；亮闪帧在 `index.html` 的 `drawActors` 加高亮滤镜，怪物尸体不再长期以 0.56 半透明留在场上。
- `snapshot()` 的敌人与 BOSS 输出新增 `corpseState/corpseVisible/corpseFlash/corpseGone/corpseElapsed` 字段；`index.html` 主循环在非 running 结算态调用 `tickCorpseFx`，标题/版本号更新为 v1.2.0。
- 纯数据测试新增第 15 项「尸体处理」；实玩脚本新增真实击杀采样与亮闪/消散截图；README 更新 v1.2.0。

**怎么验证的**
- 纯数据：`node test_dungeon_core.js` 15/15 通过；第 15 项断言史莱姆死亡后状态段 `corpse×1 → flash_off×3 → flash_on×3 → gone`，隐藏帧和消散帧不在 `renderData().actors`，可见帧在列表且 `flash_on` 带 `corpseFlash=true`，消散后快照 `corpseGone=true`、`aliveCount=3/4`、绘制列表剩 4（英雄+3 存活怪）；另验证 BOSS 击杀进入 `win` 后 `tickCorpseFx` 可推进到 `gone` 并移出绘制列表。4 英雄完整通关用时/结果与 v1.1 一致（knight 39.43s / berserker 38.60s / ranger 27.40s / guardian 51.45s）。
- 实玩（Edge 无头 + CDP 真实键鼠/触控）：36/36 通过、0 运行时报错 / 0 console error、28 张截图；在真实入口厅用游侠击杀史莱姆，页面 12ms 轮询记录轨迹覆盖 `corpse / flash_off / flash_on / gone`，`renderData` 剔除与快照同步；截图 `27_desktop_corpse_flash.png`（史莱姆尸体呈亮黄高亮）与 `28_desktop_corpse_gone.png`（同位置已消失）目检通过；其余开始界面、剑士/狂战/守卫/游侠通关、失败重开、移动端触控 35 项全过。

**取舍**
- 只处理怪物与 BOSS 的尸体；英雄死亡立即弹出失败结算遮罩，不走尸体流程（避免遮罩后角色消失造成困惑）。
- 尸体闪烁时长取 0.90s（定格 0.18s + 3×0.24s），肉眼可辨 3 次闪烁，又不会拖慢清场/传送门节奏；清场与存档时机不变，仍以敌人 `alive=false` 立即判定。
- 尸体隐藏/消散通过从 `renderData().actors` 剔除实现，不改 GM018 标准核心；快照保留 `alive=false` 的已击败记录供侧栏列表与统计使用。
- 结算后额外用 `tickCorpseFx` 推进尸体表现，不调用 `step`，因此不会在胜利/失败后继续推进时间、AI 或伤害。

---

## v2 · 三间地牢 ARPG v1.1.0：近战武器 / 弱化挥砍 / 场景×1.5 / 四向多帧 BOSS / 开始界面（2026-12-21）

**改了什么**
- 近战英雄绑小武器：银甲剑士 = 长剑、赤焰狂战 = 双刃战斧、金甲守卫 = 战锤（素材库 `ninja-adventure\weapons` → `assets/weapon_*.png`），待机/移动/攻击随身绘制并随 GM021 `attack` 动作挥出。
- 攻击范围提示弱化 + 缩短：去掉整块高亮扇形与硬边描边，只在前 0.16s（英雄）/ 0.15–0.20s（怪物）画低透明度月牙拖尾；GM022 判定生命周期不变（`hero_slash` 仍 0.42s）。
- 场景 ×1.5：三间房由 16×10（512×320）扩到 24×15（768×480），全部点位、石柱、火把与 GM020 警戒/追击/听觉/群体呼叫半径同步 ×1.5；画布改为 512×320 相机窗口跟随主角，传送门出画时画屏幕边缘方向指示 + 「传送门」。
- BOSS 换四向多帧素材：`dragon.png` 单张纸片图 → `assets/boss_demon.png`（素材库 `ninja-adventure\monsters\8.png`，64×64 四向×4 帧，绘制 92×92）；`idle_*` 待机 4 帧循环（4fps），`run_*` / `attack_*` / `hit_*` 均为多帧；核心记录八向向量 `facing8`，四向表按主轴取帧；龙巢把 BOSS 放在镜头中部、警戒 148，进房先看到待机再开打；二阶段先红圈震地再紧接三连火球。
- 新增全屏开始界面：标题 + 4 张英雄卡（含 HP/攻/防/武器）+「开始游戏」/「继续存档 · 第 N 间」+ 操作提示；载入后停在开始界面且时间冻结，支持点击与键盘 1–4 选人、Enter/Space 开始；结算遮罩新增「返回标题」。
- 更新 README 与 26 张实玩验收截图；`versions/` 归档 v2（v1 = v1.0.0）。

**怎么验证的**
- 纯数据：`node test_dungeon_core.js` 14/14 通过；4 英雄完整通关（knight 39.43s / berserker 38.60s / ranger 27.40s / guardian 51.45s），剑士额外再跑 2 轮共 6 轮通关；新增 24×15 场景、三近战武器、八向朝向、BOSS `boss_demon` 92×92 与待机多帧断言。
- 实际游戏（Edge 无头 + CDP 真实键鼠/触控，34/34 通过，0 运行时报错 / 0 console error，26 张截图）：标题页真实点击换英雄 → 开始游戏 → 剑士入口厅挥剑 → 清场存档 → 刷新后标题页「继续存档」→ 怪物巢穴群体呼叫 → 龙巢先停在 `idle_*` 多帧（帧在动）→ 进战 `run_*`/`attack_*` + `facing8` → 二阶段红圈/三连火球 → 胜利；数字键 2/4 实拍战斧/战锤；游侠完整通关含真实 P 暂停/恢复；失败态 + 「再来一局」挑衅火魔挂机自然死亡 + R 重开；移动端 390×844 标题页真实触摸「开始游戏」、触摸方向键与攻击。

**取舍**
- 继续作为独立小样目录，不改既有 `俯视角ARPG五态小样`、`三间地牢` 或标准包 `vendor/`；`dragon.png` 旧单图留在 assets 不引用。
- 场景放大按 1.5 倍铺格子（24×15）并保持角色大小不变，靠 512×320 相机跟随把地图“变大”，不缩放角色像素；为此把怪物/BOSS 感知半径同步 ×1.5，避免大地图里怪反应距离相对缩水。
- 攻击范围只改表现层不改判定：避免缩扇形/缩寿命影响原有命中平衡与 4 英雄通关稳定性。
- “八方向位移”采用八向移动/朝向向量（`facing8`）+ 四向 4 帧精灵表按主轴选列；素材库该怪物表只有 4 列方向，斜向靠移动向量与主轴帧表达。
- 开始界面为全屏固定遮罩，移动端 2×2 英雄卡；保留右上角旧「继续存档」按钮在游戏中可用，标题页另有主按钮入口。

---

## v1 · 三间地牢 ARPG 小样交付（四英雄 + 五怪 + 双阶段魔龙）（2026-12-21）

**改了什么**
- 新建独立可玩小样 `导出包\测试\三间地牢ARPG\`：`index.html`（Canvas 渲染、HUD、侧栏状态机、GM020 AI 范围开关、英雄切换、暂停/结算遮罩、移动端触控）+ `dungeon_core.js`（约 1500 行 UMD 纯数据核心）+ `test_dungeon_core.js`。
- 实接标准核：GM001 存档、GM007 战斗结算、GM018 角色美术、GM019 场景美术、GM020 怪物行为、GM021 动作状态机（10 态）、GM022 攻击判定；素材沿用 Superpowers CC0（4 英雄 / 5 怪 / 魔龙 / tileset）。
- 内容：三间房（入口厅 4 敌 → 怪物巢穴 5 敌 → 龙巢双阶段魔龙）；攻击链路为 GM021 `attack_swing` → GM022 `start_attack`/`tick` → GM007 `applyDamage` → 前端受击/倒地/死亡与飘字，怪物受击回传 GM020 挑衅与群体呼叫。
- 实玩验收期间修掉的问题：GM022 阻挡矩形由左上角改为中心点、箭矢生成点前移 + 目标预判、GM019 LOS 贴柱漏判、BOSS 普攻去 heavy 防无限倒地；UI 侧修复扇砍渐变颜色参数错误、BOSS 震地红圈重复绘制且盖住角色、结算遮罩每帧重建导致「再来一局」点不动、伤害飘字遮挡怪物名牌。

**怎么验证的**
- 纯数据：`node test_dungeon_core.js` 13/13 通过；4 英雄完整通关（knight 38.03s / berserker 31.12s / ranger 29.73s / guardian 48.93s），剑士额外再跑 2 轮，共 6 轮纯数据完整通关，覆盖被动/主动、群体呼叫、箭矢阻挡与预判、闪避无敌、自然死亡、GM001 存档往返。
- 实际游戏（Edge 无头 + CDP 真实键鼠/触控，23/23 通过，0 运行时报错 / 0 console error）：银甲剑士清空入口厅 → 刷新后真实点击「继续存档」→ 打穿怪物巢穴（群体呼叫）→ 双阶段魔龙（红圈预警 + 三连火球）→ 胜利；苍蓝游侠完整通关（含真实按 P 暂停/恢复）；胜利遮罩点「再来一局」→ 游侠挑衅火魔后挂机自然死亡（25.1s）→ 失败遮罩 → 按 R 重开；移动端 390×844 真实触摸方向键与攻击。21 张截图与完整记录在 `验收截图/`。

**取舍**
- 作为独立小样新建目录，不动既有 `俯视角ARPG五态小样`、`三间地牢` 与标准包；`index.html` 按本项目多文件游戏惯例走本地静态服务交付（相对路径引 `vendor/`、`assets/`），未发布到在线 HTML。
- `jump` 只演示 GM021 跳跃动作态，不做 Z 轴位移；`run` 用 GM021 自带 1.5 倍速移动；移动端触屏额外提供「跑步」切换按钮，方便小屏走位。
- 默认关闭 GM020 AI 范围可视化，保留侧栏按钮随时打开，避免战斗画面默认被圆圈占满。

---

