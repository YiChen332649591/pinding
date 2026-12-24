---
name: gameplug-pick-upload
display_name: 上传链接到个人精选
description: 用户只发「上传」两个字（没发图片、没贴链接）时使用：从 Windows 剪贴板里取网址，自动判分野（视频流 / 消息流 / 资源站）并自动分分类（行业分享 / 技术 / 心情 / 素材站），写进游戏插拔平台「行业消息 → 个人精选」，再回执分类结果；剪贴板里找不到网址就回消息提醒用户复制链接。若「上传」同时发了图片，改用 gameplug-style-upload（上传风格参考图），不用本 skill。
---

# 游戏插拔平台 · 上传链接到个人精选（`gameplug-pick-upload`）

用户只打 **「上传」**（没发图、没贴链接）时执行：网址在剪贴板里，不在消息正文里。

## 核心口径

1. **网址只从剪贴板拿**：用户不粘贴，剪贴板里可能是整段分享文案（如「6.48 复制打开抖音… https://v.douyin.com/xxxx/ …」），脚本只抽里面第一个 http(s) 链接。
2. **找不到就回消息，绝不编**：剪贴板可能是空的 / 只有图片（截图）/ 一段没链接的文字——按脚本给的 `clipboard_note` 如实回话，让用户复制链接后再发「上传」。
3. **分野由平台判**：`POST /api/personal-picks/parse` 按域名自动出 `kind`（视频 / GitHub / 文章）和 `platform`（抖音 / B站 / YouTube / GitHub / 网页）。
4. **素材站要手动补标签**：解析出来只会是「文章 / 网页」，想进「资源站」页签，得带 `--tag "素材类大型网站"`（判断标准见下表）。
5. **分类（v0.77 / v0.78）自动判**：写入前给条目带上 `category`（四选一：`行业分享` / `技术` / `心情` / `素材站`），规则：素材站标签或资源站类 → **素材站**；标题 / 简介 / 标签命中技术词（大模型、AI、Agent、编程、代码、教程、开源、引擎、框架、Python、Godot、Claude、Codex…）→ **技术**；命中心情词（心情、情绪、治愈、解压、感悟、随想）→ **心情**；其余 → **行业分享**（默认）。要强行指定就给 `--category`。前端「视频 / 消息流」页签默认只显示「行业分享」，素材站归「资源站」页签；卡片右上角有分类小标签，用户点一下可以改分类（改完刷新后归到新分类）。
6. **幂等**：`/api/personal-picks/add` 按 URL 查重；已在个人精选里就更新旧条目（`existed=true`），不新建。抖音同一个作品的 `/video/<id>` 和 `/note/<id>` 是两条不同字符串，脚本额外做内容级查重：命中已有条目就直接返回 `existed=true, added=false, duplicate_of=<已有 id>`，不重复入库。

## 操作步骤

1. 跑脚本（读剪贴板 → 抽网址 → 解析分野 → 写入个人精选，一条龙）：
   ```powershell
   & python ".\skills\gameplug-pick-upload\scripts\upload_pick.py"
   ```
   - `--dry-run` 只看解析结果不入库；`--url "https://..."` 不走剪贴板直接给地址；`--tag "素材类大型网站"` 追加标签（逗号分隔）；`--category "技术"` 强指定分类（行业分享 / 技术 / 心情 / 素材站，不给就自动判）。
   - 平台服务 `http://127.0.0.1:8765` 没起时先在 `.` 下起服务再重跑：
     ```powershell
     Start-Process python -ArgumentList '.\server.py' -WorkingDirectory '.' -WindowStyle Hidden
     ```
2. 看输出 JSON（一行）：
   - `found=true, added=true, existed=false` → 新条目入库成功。
   - `found=true, added=true, existed=true` → 库里已有同 URL 的条目，这次用最新解析在原条目上更新了。
   - `found=true, added=false, existed=true` → 同一作品已在库里（`duplicate_of` 是已有条目 id，抖音 `/note/` 与 `/video/` 互通），**没有重复写入**；回话就说「这条已经在个人精选里了」。
   - `found=false` → 剪贴板里没有网址：**不要编地址**，按 `clipboard_note` 回一条消息（见「找不到网址时」）。
   - `error` 非空 → 把 `error` 原文告诉用户（服务不通 / 解析失败 / 写入失败）。
3. 回执（短）：
   `已加入个人精选 · <tab>：<title>（<platform> · <kind> · <category>）`，再带一句封面/摘要是否抓到（`cover=true/false`、`summary` 是否为空）；`warnings` 非空就带一句。`existed=true` 时改为「已在个人精选里：<title>（<platform> · <kind> · <category>）」。
   末尾提一句：页面上点「拉取更新」就能看到新条目（分类不对可在卡片右上角点分类标签改，或说一声用 `--category` 重跑）。

## 找不到网址时

脚本输出 `found=false` 且 `clipboard_note` 会说明剪贴板里是什么，例如「是一张图片（截图），不是文字链接」「剪贴板是空的」「是一段没有网址的文字：「…」」。照实回：

> 剪贴板里没找到网址——现在剪贴板里<clipboard_note>。把链接复制好再发「上传」。

## 分野规则（落在哪个页签）

| 解析结果 | 页签 | 说明 |
| :--- | :--- | :--- |
| `kind = 视频`（抖音 / B站 / YouTube） | **视频 / 消息流** | 视频流 |
| `kind = 文章` 或 `GitHub` | **视频 / 消息流** | 行业消息流 |
| 素材站 / 资源站 / 工具站 | **资源站** | 解析后是「文章 / 网页」，写入时要带 `--tag "素材类大型网站"` 才进资源站页签 |

- 平台自动分类依据：`github.com`（仓库地址）→ GitHub；`b23.tv`、`bilibili.com` → 视频·B站；`v.douyin.com`、`douyin.com` → 视频·抖音；`youtu.be`、`youtube.com` → 视频·YouTube；其余按页面 og 信息判视频或文章，platform 取站点名或「网页」。
- 抖音分享链接会被规范化成 `https://www.douyin.com/video/<id>`（或图文 `…/note/<id>`）；`v.douyin.com` 短链解析可能要几秒，脚本超时设的是 120 秒。
- 是不是素材站由你判断：域名 / 标题 / 简介看着是「素材、资源、图标、音效、tileset、free assets…」这类站，就加 `--tag "素材类大型网站"` 重跑（第一次没带标记的话第二次带标记重跑会按 URL 更新旧条目并补上标签）。

## 分类规则（卡片右上角标签 / 「视频 / 消息流」下的分类子页签）

| 分类 | 自动判定 | 显示在哪 |
| :--- | :--- | :--- |
| **行业分享**（默认） | 没命中技术词、也不是资源站 | 视频 / 消息流 页签 · 行业分享 子页签 |
| **技术** | 标题 / 简介 / 标签命中技术词（大模型、AI、Agent、编程、代码、教程、开源、引擎、框架、Python、Godot、Claude、Codex…，全表见脚本 `TECH_HINTS`） | 视频 / 消息流 页签 · 技术 子页签（「全部」子页签里也看得到） |
| **心情**（v0.78） | 技术词没命中、标题 / 简介 / 标签命中心情词（心情、情绪、治愈、解压、感悟、随想，见脚本 `MOOD_HINTS`） | 视频 / 消息流 页签 · 心情 子页签（排在「技术」后面，「全部」里也看得到） |
| **素材站** | 标签含「素材类大型网站 / 素材站 / 资源站」或 kind 是 资源站 / 工具 / 网站 | 资源站 页签 |

- 脚本写入时自动带 `category`；`--category` 可强行覆盖（例如「这条算心情」→ `--category "心情"`）。
- 平台接口：`POST /api/personal-picks/category {id, category}`；前端卡片右上角的分类标签点一下 = 循环切换 行业分享 → 技术 → 心情 → 素材站，当前列表先不动，刷新 / 重开后按新分类归位。

## 边界

- 只在用户说「上传」且没发图片时用；发了图片 → 用 `gameplug-style-upload`。
- 只走平台接口写 `行业消息\个人精选.json`（封面由平台存到 `行业消息\assets\`）；不改平台代码和 UI、不下载视频、不碰别的数据文件。