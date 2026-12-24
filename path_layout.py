# -*- coding: utf-8 -*-
"""
游戏插拔平台 · 工程结构中英文路径映射层

约定：
1. 默认工程结构为英文（en）；根目录的「A_点一下变中文.bat」可以把工程里的文件与文件夹切换为中文（zh）。
2. 代码读写路径统一通过 LayoutPath（ROOT / "..."）进行：两种目录名都认，按当前磁盘上实际存在的名字自动落到对应布局。
3. 只映射工程源码、入口、工具、技能、规范与固定结构文件；游戏内容、素材库、导出包内容、第三方运行目录内部文件不在此改名范围内。
4. 固定不改名：`.gitignore` 始终保持英文；根目录的「A_点一下变中文.bat」文件名不变，也不随中英文结构切换改名。
"""
from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Iterable

# ---------------------------------------------------------------------------
# 映射清单（英文相对路径 <-> 中文相对路径）
# kind: dir / file；scope: 顶层工程结构 / 顶层入口文件 / 结构子项 / 发布包根目录
# ---------------------------------------------------------------------------
_MAPPING_ROWS = [
    # ---------------- 顶层工程结构目录 ----------------
    ("about-github", "关于Github", "dir", "顶层工程结构", "GitHub 开源发布说明、发布配置与发布包"),
    ("asset-library", "素材库", "dir", "顶层工程结构", "公共素材库与项目美术素材池"),
    ("ai-config", "AI配置", "dir", "顶层工程结构", "AI 接入配置（不进 git，不打包密钥）"),
    ("ai-memory", "AI记忆区（本项目）", "dir", "顶层工程结构", "项目 AI 记忆区、对话记录与快照"),
    ("backups", "备份", "dir", "顶层工程结构", "工程备份目录"),
    ("business-model", "商业模式", "dir", "顶层工程结构", "商业模式相关资料"),
    ("converted-output", "转换产物", "dir", "顶层工程结构", "语言转换等任务的输出目录"),
    ("csv-data", "CSV数据", "dir", "顶层工程结构", "平台整理出的 CSV 数据"),
    ("exports", "导出包", "dir", "顶层工程结构", "项目导出包与生成游戏统一出口"),
    ("external-downloads", "外部下载", "dir", "顶层工程结构", "外部素材站下载归档目录"),
    ("game-library", "游戏库", "dir", "顶层工程结构", "本地游戏库（各游戏工程）"),
    ("game-library-archives", "游戏库压缩包", "dir", "顶层工程结构", "游戏库原始压缩包归档"),
    ("game-registry", "游戏登记汇总", "dir", "顶层工程结构", "游戏/模块/插件/皮肤/拼装等登记与运行数据"),
    ("history", "历史版本", "dir", "顶层工程结构", "平台历史版本归档"),
    ("industry-news", "行业消息", "dir", "顶层工程结构", "游戏排行、GitHub 行业消息、个人精选与素材站目录"),
    ("logs", "运行日志", "dir", "顶层工程结构", "平台服务运行日志"),
    ("maintenance-data", "维护数据", "dir", "顶层工程结构", "可维护项目登记、版本库与外部文件"),
    ("previews", "预览", "dir", "顶层工程结构", "预览、试玩 QA 与验收相关文件"),
    ("project-data-tables", "项目数值表", "dir", "顶层工程结构", "项目数值表与多语言文案表"),
    ("project-prd", "项目PRD", "dir", "顶层工程结构", "平台与子模块 PRD 文档"),
    ("remembered-notes", "提过需要记住的", "dir", "顶层工程结构", "日常记录与待办笔记"),
    ("specs", "规范", "dir", "顶层工程结构", "平台规范与插件规范"),
    ("temp-files", "临时文件", "dir", "顶层工程结构", "临时工作文件"),
    # ---------------- 顶层入口文件 ----------------
    ("start-platform.bat", "启动平台.bat", "file", "顶层入口文件", "双击启动本地平台服务"),
    # ---------------- 发布包根目录（项目开发根目录下通常不存在，构建发布包时生成） ----------------
    ("sample-games", "示例游戏", "dir", "发布包根目录", "发布包随包附带的示例游戏目录"),
    ("standard-modules", "标准模块", "dir", "发布包根目录", "发布包随包附带的标准模块目录"),
    ("standard-modules/index.json", "标准模块/清单.json", "file", "发布包根目录", "随包标准模块元数据索引"),
    ("release-notes.md", "发布说明.md", "file", "发布包根目录", "发布包构建说明"),
    ("features-this-release.json", "功能清单-本版本.json", "file", "发布包根目录", "发布包本版本功能清单"),
    # ---------------- about-github ----------------
    ("about-github/release-config", "关于Github/发布配置", "dir", "结构子项", "发布构建配置目录"),
    ("about-github/release-builds", "关于Github/发布包", "dir", "结构子项", "发布构建产物目录"),
    ("about-github/release-config/features.json", "关于Github/发布配置/功能清单.json", "file", "结构子项", "发布构建可选功能清单"),
    ("about-github/release-config/release-manifest.json", "关于Github/发布配置/发布清单.json", "file", "结构子项", "两步发布构建第一步生成的发布清单"),
    ("about-github/release-config/release-README.md", "关于Github/发布配置/发布README.md", "file", "结构子项", "两步发布构建第二步生成的发布 README"),
    # ---------------- specs ----------------
    ("specs/plugin-spec", "规范/插件规范", "dir", "结构子项", "插件规范、模块协议与示例模块"),
    ("specs/plugin-spec/example-modules", "规范/插件规范/示例模块", "dir", "结构子项", "插件规范示例模块"),
    ("specs/structure-name-map.xlsx", "规范/文件文件夹中英文对照清单.xlsx", "file", "结构子项", "工程结构文件/文件夹中英文对照清单"),
    # ---------------- industry-news ----------------
    ("industry-news/asset-site-configs", "行业消息/素材站配置", "dir", "结构子项", "通用素材站抓取配置"),
    ("industry-news/cache", "行业消息/缓存", "dir", "结构子项", "行业消息/素材站缓存"),
    ("industry-news/personal-picks-sources.json", "行业消息/个人精选源配置.json", "file", "结构子项", "个人精选数据源配置"),
    ("industry-news/personal-picks.json", "行业消息/个人精选.json", "file", "结构子项", "个人精选本地快照"),
    ("industry-news/personal-picks-latest-5.md", "行业消息/个人精选-最近五条.md", "file", "结构子项", "个人精选最近五条"),
    ("industry-news/asset-site-links.json", "行业消息/素材站关联.json", "file", "结构子项", "素材站关联记录"),
    ("industry-news/github-download-records.json", "行业消息/github下载记录.json", "file", "结构子项", "GitHub 下载记录"),
    # ---------------- game-registry 固定子结构 ----------------
    ("game-registry/backups", "游戏登记汇总/备份", "dir", "结构子项", "登记数据备份"),
    ("game-registry/plugins", "游戏登记汇总/插件库", "dir", "结构子项", "本地插件安装库"),
    ("game-registry/module-packages", "游戏登记汇总/模块包", "dir", "结构子项", "模块包总目录"),
    ("game-registry/module-packages/generic-modules", "游戏登记汇总/模块包/通用模块", "dir", "结构子项", "通用标准模块 GMxxx 目录"),
    ("game-registry/module-packages/standard-shell", "游戏登记汇总/模块包/标准壳", "dir", "结构子项", "标准壳模板目录"),
    ("game-registry/module-packages/custom-modules", "游戏登记汇总/模块包/功能模块-自制", "dir", "结构子项", "自制功能模块目录"),
    ("game-registry/module-packages/custom-modules/unlock-tables", "游戏登记汇总/模块包/功能模块-自制/解锁表", "dir", "结构子项", "自制功能模块解锁表"),
    ("game-registry/module-packages/incompatible", "游戏登记汇总/模块包/不兼容", "dir", "结构子项", "不兼容模块暂存目录"),
    ("game-registry/assembly-playable", "游戏登记汇总/拼装可玩层", "dir", "结构子项", "拼装可玩模板目录"),
    ("game-registry/assembly-recipes", "游戏登记汇总/拼装配方", "dir", "结构子项", "拼装配方目录"),
    ("game-registry/skin-packs", "游戏登记汇总/皮肤包", "dir", "结构子项", "换皮包目录"),
    ("game-registry/skin-backups", "游戏登记汇总/皮肤备份", "dir", "结构子项", "换皮包备份"),
    ("game-registry/project-covers", "游戏登记汇总/项目封面", "dir", "结构子项", "项目卡封面图目录"),
    ("game-registry/style-references", "游戏登记汇总/风格参考", "dir", "结构子项", "风格参考素材目录"),
    ("game-registry/source-analysis", "游戏登记汇总/游戏各项目源码目录与类方法梳理", "dir", "结构子项", "游戏源码目录与类方法梳理产物"),
    ("game-registry/help-tools.json", "游戏登记汇总/辅助工具.json", "file", "结构子项", "游戏制作辅助工具登记"),
    ("game-registry/module-screening-records.json", "游戏登记汇总/模块筛查记录.json", "file", "结构子项", "模块筛查记录"),
    ("game-registry/assembly-tags.json", "游戏登记汇总/拼装标签.json", "file", "结构子项", "拼装标签库"),
    ("game-registry/assembly-slots.json", "游戏登记汇总/拼装槽位.json", "file", "结构子项", "拼装槽位配置"),
    ("game-registry/assembly-playable-templates.json", "游戏登记汇总/拼装可玩模板.json", "file", "结构子项", "拼装可玩模板配置"),
    ("game-registry/search-tag-library.json", "游戏登记汇总/搜索标签库.json", "file", "结构子项", "搜索标签库"),
    ("game-registry/module-adoption-records.json", "游戏登记汇总/通用模块采用记录.json", "file", "结构子项", "通用模块采用记录"),
    ("game-registry/project-templates.json", "游戏登记汇总/项目模板.json", "file", "结构子项", "项目级模板配置"),
    ("game-registry/game-type-50-submodule-matrix.md", "游戏登记汇总/游戏类型50子模块矩阵.md", "file", "结构子项", "游戏类型 50 子模块矩阵"),
    ("game-registry/module-standard-development.xlsx", "游戏登记汇总/游戏模块标准化总开发表.xlsx", "file", "结构子项", "游戏模块标准化总开发表"),
    ("game-registry/game-rankings.json", "游戏登记汇总/游戏排行.json", "file", "结构子项", "游戏排行数据"),
    ("game-registry/game-master-registry.xlsx", "游戏登记汇总/游戏主登记表.xlsx", "file", "结构子项", "游戏主登记表"),
    ("game-registry/system-registry.xlsx", "游戏登记汇总/系统登记.xlsx", "file", "结构子项", "系统登记表"),
    ("game-registry/github-industry-news.json", "游戏登记汇总/GitHub行业消息.json", "file", "结构子项", "GitHub 行业消息缓存"),
    # ---------------- maintenance-data ----------------
    ("maintenance-data/projects.json", "维护数据/维护项目.json", "file", "结构子项", "已登记可维护项目"),
    ("maintenance-data/version-library", "维护数据/版本库", "dir", "结构子项", "可维护项目版本链与快照"),
    ("maintenance-data/external-files", "维护数据/外部文件", "dir", "结构子项", "外部文件引用/副本"),
    ("maintenance-data/android-builder", "维护数据/安卓构建器", "dir", "结构子项", "安卓 APK 构建工作目录（工程/APK/状态）"),
    # ---------------- previews ----------------
    ("previews/qa-playtests", "预览/试玩QA", "dir", "结构子项", "试玩 QA 产物"),
    # ---------------- project-prd ----------------
    ("project-prd/sub-modules", "项目PRD/子标准模块", "dir", "结构子项", "子标准模块 PRD"),
    # ---------------- 根目录平台源码文件 ----------------
    ("index.html", "首页.html", "file", "顶层入口文件", "平台大面板入口页面"),
    ("README.md", "说明文档.md", "file", "顶层入口文件", "平台说明文档（英文版）"),
    ("README.zh-CN.md", "说明文档_中文.md", "file", "顶层入口文件", "平台说明文档中文版"),
    ("server.py", "服务端.py", "file", "顶层入口文件", "本地平台服务入口"),
    ("release_builder.py", "发布构建.py", "file", "顶层入口文件", "发布构建器模块"),
    ("path_layout.py", "路径布局.py", "file", "顶层入口文件", "中英文路径映射层模块"),
    ("normalize_cli.py", "数据标准化命令行.py", "file", "顶层入口文件", "数据标准化命令行入口"),
    ("sprite_forge_bridge.py", "精灵工坊桥接.py", "file", "顶层入口文件", "精灵工坊桥接模块"),
    # ---------------- 平台工具 ----------------
    ("tools", "工具", "dir", "顶层工程结构", "平台命令行工具、脚本与内置工具目录"),
    ("VSCode", "代码编辑器", "dir", "顶层工程结构", "内置便携版 VS Code 编辑器（第三方，内部文件保持原文）"),
    ("tools/playable_template.html", "工具/拼装可玩模板.html", "file", "结构子项", "可玩模板页面"),
    ("tools/qa_playtest.js", "工具/试玩验收.js", "file", "结构子项", "试玩验收脚本"),
    ("tools/site_catalog", "工具/站点目录", "dir", "结构子项", "素材站目录抓取工具"),
    ("tools/site_catalog/crawl_site.py", "工具/站点目录/抓取站点.py", "file", "结构子项", "素材站抓取脚本"),
    ("tools/sprite_forge", "工具/精灵工坊", "dir", "结构子项", "精灵工坊（ASF）脚本目录"),
    ("tools/sprite_forge/assemble_frames.py", "工具/精灵工坊/组装帧.py", "file", "结构子项", "精灵工坊切帧组装脚本"),
    ("tools/sprite_forge/build_animation_clips.py", "工具/精灵工坊/构建动画片段.py", "file", "结构子项", "精灵工坊动画片段构建脚本"),
    ("tools/sprite_forge/engine_export.py", "工具/精灵工坊/引擎导出.py", "file", "结构子项", "精灵工坊引擎动画包导出脚本"),
    ("tools/sprite_forge/export_engine.py", "工具/精灵工坊/导出引擎包.py", "file", "结构子项", "精灵工坊引擎包导出脚本"),
    ("tools/sprite_forge/forge_av.py", "工具/精灵工坊/精灵工坊音视频.py", "file", "结构子项", "精灵工坊音视频处理脚本"),
    ("tools/sprite_forge/forge_core.py", "工具/精灵工坊/精灵工坊核心.py", "file", "结构子项", "精灵工坊核心脚本"),
    ("tools/sprite_forge/forge_matte.py", "工具/精灵工坊/精灵工坊去背.py", "file", "结构子项", "精灵工坊去背脚本"),
    ("tools/sprite_forge/forge_palette.py", "工具/精灵工坊/精灵工坊调色板.py", "file", "结构子项", "精灵工坊调色板脚本"),
    ("tools/sprite_forge/sheet_qc.py", "工具/精灵工坊/精灵表质检.py", "file", "结构子项", "精灵工坊精灵表质检脚本"),
    ("tools/sprite_forge/LICENSE-agent-sprite-forge.txt", "工具/精灵工坊/代理精灵工坊许可.txt", "file", "结构子项", "精灵工坊第三方许可"),
    ("tools/sprite_forge/THIRD_PARTY_NOTICES.md", "工具/精灵工坊/第三方声明.md", "file", "结构子项", "精灵工坊第三方声明"),
    ("tools/ffmpeg", "工具/视频编码器", "dir", "结构子项", "内置 ffmpeg 视频编码工具（第三方，内部文件名保持原文）"),
    ("tools/structure_map_workbook.py", "工具/结构对照清单.py", "file", "结构子项", "结构对照清单工作簿生成脚本"),
    ("tools/structure_rename.py", "工具/结构改名.py", "file", "结构子项", "工程结构中英文一键改名脚本"),
    ("tools/android_builder.py", "工具/安卓构建器.py", "file", "结构子项", "安卓 APK 云构建模块"),
    # ---------------- 平台技能 ----------------
    ("skills", "技能", "dir", "顶层工程结构", "平台内置技能说明与配套脚本"),
    ("skills/README.md", "技能/说明.md", "file", "结构子项", "平台技能说明"),
    ("skills/gameplug-ai-art-gap", "技能/游戏插拔-AI美术缺口", "dir", "结构子项", "AI 美术缺口技能"),
    ("skills/gameplug-ai-art-gap/SKILL.md", "技能/游戏插拔-AI美术缺口/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-ai-idea", "技能/游戏插拔-AI创意", "dir", "结构子项", "AI 创意技能"),
    ("skills/gameplug-ai-idea/SKILL.md", "技能/游戏插拔-AI创意/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-ai-plan", "技能/游戏插拔-AI方案", "dir", "结构子项", "AI 方案技能"),
    ("skills/gameplug-ai-plan/SKILL.md", "技能/游戏插拔-AI方案/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-ai-playtest", "技能/游戏插拔-AI试玩", "dir", "结构子项", "AI 试玩技能"),
    ("skills/gameplug-ai-playtest/SKILL.md", "技能/游戏插拔-AI试玩/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-ai-recipe", "技能/游戏插拔-AI配方", "dir", "结构子项", "AI 配方技能"),
    ("skills/gameplug-ai-recipe/SKILL.md", "技能/游戏插拔-AI配方/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-data-normalize", "技能/游戏插拔-数据标准化", "dir", "结构子项", "数据标准化技能"),
    ("skills/gameplug-data-normalize/SKILL.md", "技能/游戏插拔-数据标准化/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-game-register", "技能/游戏插拔-游戏登记", "dir", "结构子项", "游戏登记技能"),
    ("skills/gameplug-game-register/SKILL.md", "技能/游戏插拔-游戏登记/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-github-intake", "技能/游戏插拔-GitHub入库", "dir", "结构子项", "GitHub 项目入库技能"),
    ("skills/gameplug-github-intake/SKILL.md", "技能/游戏插拔-GitHub入库/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-github-intake/scripts", "技能/游戏插拔-GitHub入库/脚本", "dir", "结构子项", "GitHub 入库脚本"),
    ("skills/gameplug-github-intake/scripts/github_intake.py", "技能/游戏插拔-GitHub入库/脚本/GitHub入库.py", "file", "结构子项", "GitHub 项目入库脚本"),
    ("skills/gameplug-i18n-migrate", "技能/游戏插拔-多语言迁移", "dir", "结构子项", "多语言迁移技能"),
    ("skills/gameplug-i18n-migrate/SKILL.md", "技能/游戏插拔-多语言迁移/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-i18n-migrate/scripts", "技能/游戏插拔-多语言迁移/脚本", "dir", "结构子项", "多语言迁移脚本"),
    ("skills/gameplug-i18n-migrate/scripts/check_i18n_coverage.py", "技能/游戏插拔-多语言迁移/脚本/检查多语言覆盖.py", "file", "结构子项", "多语言覆盖检查脚本"),
    ("skills/gameplug-i18n-migrate/scripts/scan_hardcoded_text.py", "技能/游戏插拔-多语言迁移/脚本/扫描硬编码文本.py", "file", "结构子项", "硬编码文本扫描脚本"),
    ("skills/gameplug-module-decompose", "技能/游戏插拔-模块拆解", "dir", "结构子项", "模块拆解技能"),
    ("skills/gameplug-module-decompose/SKILL.md", "技能/游戏插拔-模块拆解/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-module-decompose/scripts", "技能/游戏插拔-模块拆解/脚本", "dir", "结构子项", "模块拆解脚本"),
    ("skills/gameplug-module-decompose/scripts/register_generic_module.py", "技能/游戏插拔-模块拆解/脚本/登记通用模块.py", "file", "结构子项", "通用模块登记脚本"),
    ("skills/gameplug-module-decompose/scripts/screen_existing_modules.py", "技能/游戏插拔-模块拆解/脚本/筛查现有模块.py", "file", "结构子项", "现有模块筛查脚本"),
    ("skills/gameplug-module-decompose/scripts/validate_modules.py", "技能/游戏插拔-模块拆解/脚本/校验模块.py", "file", "结构子项", "模块校验脚本"),
    ("skills/gameplug-new-module-adoption", "技能/游戏插拔-新模块采用", "dir", "结构子项", "新模块采用技能"),
    ("skills/gameplug-new-module-adoption/SKILL.md", "技能/游戏插拔-新模块采用/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-new-module-adoption/scripts", "技能/游戏插拔-新模块采用/脚本", "dir", "结构子项", "新模块采用脚本"),
    ("skills/gameplug-new-module-adoption/scripts/check_new_modules.py", "技能/游戏插拔-新模块采用/脚本/检查新模块.py", "file", "结构子项", "新模块检查脚本"),
    ("skills/gameplug-pick-upload", "技能/游戏插拔-精选上传", "dir", "结构子项", "精选上传技能"),
    ("skills/gameplug-pick-upload/SKILL.md", "技能/游戏插拔-精选上传/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-pick-upload/scripts", "技能/游戏插拔-精选上传/脚本", "dir", "结构子项", "精选上传脚本"),
    ("skills/gameplug-pick-upload/scripts/upload_pick.py", "技能/游戏插拔-精选上传/脚本/上传精选.py", "file", "结构子项", "精选上传脚本"),
    ("skills/gameplug-platform-ops", "技能/游戏插拔-平台运维", "dir", "结构子项", "平台运维技能"),
    ("skills/gameplug-platform-ops/SKILL.md", "技能/游戏插拔-平台运维/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-release-readme", "技能/游戏插拔-发布说明", "dir", "结构子项", "发布说明技能"),
    ("skills/gameplug-release-readme/SKILL.md", "技能/游戏插拔-发布说明/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-release-readme/scripts", "技能/游戏插拔-发布说明/脚本", "dir", "结构子项", "发布说明校验脚本"),
    ("skills/gameplug-release-readme/scripts/check_release_readme.py", "技能/游戏插拔-发布说明/脚本/检查发布说明.py", "file", "结构子项", "发布说明检查脚本"),
    ("skills/gameplug-root-layout", "技能/游戏插拔-根目录规范", "dir", "结构子项", "根目录规范技能"),
    ("skills/gameplug-root-layout/SKILL.md", "技能/游戏插拔-根目录规范/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-style-upload", "技能/游戏插拔-风格上传", "dir", "结构子项", "风格上传技能"),
    ("skills/gameplug-style-upload/SKILL.md", "技能/游戏插拔-风格上传/技能说明.md", "file", "结构子项", "技能说明文档"),
    ("skills/gameplug-style-upload/scripts", "技能/游戏插拔-风格上传/脚本", "dir", "结构子项", "风格上传脚本"),
    ("skills/gameplug-style-upload/scripts/upload_style_ref.py", "技能/游戏插拔-风格上传/脚本/上传风格参考.py", "file", "结构子项", "风格参考上传脚本"),
    # ---------------- 插件规范文档 ----------------
    ("specs/plugin-spec/MODULE_SPEC.md", "规范/插件规范/模块规范.md", "file", "结构子项", "插件模块规范文档"),
    ("specs/plugin-spec/module.schema.json", "规范/插件规范/模块结构定义.json", "file", "结构子项", "插件模块结构定义"),
]

# 永不参与中英文改名的固定名称
PROTECTED_NAMES = frozenset({
    ".gitignore",
    "A_点一下变中文.bat",
})

# 全局别名（严格中文 -> 英文；用于发布副本等动态父目录下，以及站点目录下动态生成的结构文件）
_GLOBAL_ALIASES_ZH_TO_EN = {
    "目录.json": "catalog.json",
    "下载记录.json": "download-records.json",
    "发布说明.md": "release-notes.md",
    "功能清单-本版本.json": "features-this-release.json",
    "启动平台.bat": "start-platform.bat",
    "示例游戏": "sample-games",
    "标准模块": "standard-modules",
    "发布包": "release-builds",
    "发布配置": "release-config",
}
_GLOBAL_ALIASES_EN_TO_ZH = {v: k for k, v in _GLOBAL_ALIASES_ZH_TO_EN.items()}

GLOBAL_TOP_ALIAS_ZH_TO_EN = {}
GLOBAL_TOP_ALIAS_EN_TO_ZH = {}


class _Node:
    __slots__ = ("en_name", "zh_name", "en_path", "zh_path", "children_en", "children_zh")

    def __init__(self, en_name: str = "", zh_name: str = "", en_path: tuple = (), zh_path: tuple = ()):
        self.en_name = en_name
        self.zh_name = zh_name
        self.en_path = en_path
        self.zh_path = zh_path
        self.children_en: dict[str, "_Node"] = {}
        self.children_zh: dict[str, "_Node"] = {}


_ENTRIES: list[dict] = []
_NODE_BY_EN: dict[tuple, _Node] = {}
_ROOT_NODE = _Node()


def _build_trie():
    _ENTRIES.clear()
    _NODE_BY_EN.clear()
    _ROOT_NODE.children_en.clear()
    _ROOT_NODE.children_zh.clear()
    _NODE_BY_EN[()] = _ROOT_NODE

    rows = []
    for en, zh, kind, scope, desc in _MAPPING_ROWS:
        en_parts = tuple(p for p in en.replace("\\", "/").split("/") if p)
        zh_parts = tuple(p for p in zh.replace("\\", "/").split("/") if p)
        if len(en_parts) != len(zh_parts):
            raise RuntimeError("路径映射层级不一致：%s <-> %s" % (en, zh))
        rows.append((len(en_parts), en_parts, zh_parts, kind, scope, desc))
    rows.sort(key=lambda r: r[0])
    for _, en_parts, zh_parts, kind, scope, desc in rows:
        parent = _ROOT_NODE
        en_acc = ()
        zh_acc = ()
        for idx, (ep, zp) in enumerate(zip(en_parts, zh_parts)):
            en_acc = en_parts[: idx + 1]
            zh_acc = zh_parts[: idx + 1]
            if idx == len(en_parts) - 1:
                node = parent.children_en.get(ep)
                if node is None:
                    node = _Node(ep, zp, en_acc, zh_acc)
                    parent.children_en[ep] = node
                    parent.children_zh[zp] = node
                    _NODE_BY_EN[en_acc] = node
                else:
                    node.zh_name = zp
                    node.zh_path = zh_acc
                    parent.children_zh[zp] = node
            else:
                node = parent.children_en.get(ep)
                if node is None:
                    node = _Node(ep, zp, en_acc, zh_acc)
                    parent.children_en[ep] = node
                    parent.children_zh[zp] = node
                    _NODE_BY_EN[en_acc] = node
            parent = node
        _ENTRIES.append({
            "en": "/".join(en_parts),
            "zh": "/".join(zh_parts),
            "kind": kind,
            "scope": scope,
            "desc": desc,
            "en_path": "/".join(en_parts),
            "zh_path": "/".join(zh_parts),
            "parent_en": "/".join(en_parts[:-1]),
            "parent_zh": "/".join(zh_parts[:-1]),
            "name_en": en_parts[-1],
            "name_zh": zh_parts[-1],
        })
    # 顶层名称注册为全局别名（仅用于发布副本等动态目录下）
    for ent in _ENTRIES:
        if "/" not in ent["en"] and not ent["en"].startswith("structure-name-map"):
            GLOBAL_TOP_ALIAS_ZH_TO_EN[ent["zh"]] = ent["en"]
            GLOBAL_TOP_ALIAS_EN_TO_ZH[ent["en"]] = ent["zh"]


_build_trie()


# ---------------------------------------------------------------------------
# 路径文本转换工具
# ---------------------------------------------------------------------------
_PATH_SPLIT_RE = re.compile(r"[\\/]+")


def _parts(text: str) -> list[str]:
    return [p for p in _PATH_SPLIT_RE.split(str(text or "").strip()) if p and p != "."]


def _canonical_parts_for_rel(parts: list[str]) -> list[str]:
    """把任意一段中/英文结构相对路径规范化为英文结构路径（保留无法识别的内容名原样）。"""
    node = _ROOT_NODE
    canon: list[str] = []
    for idx, part in enumerate(parts):
        if node is not None:
            child = node.children_en.get(part) or node.children_zh.get(part)
            if child is not None:
                canon.append(child.en_name)
                node = child
                continue
            node = None
        # 动态目录或内容目录：按全局别名/顶层别名处理（只把中文名转成英文名）
        en = _GLOBAL_ALIASES_ZH_TO_EN.get(part)
        if en is None and idx == 0:
            en = GLOBAL_TOP_ALIAS_ZH_TO_EN.get(part)
        canon.append(en or part)
    return canon


def candidate_rel_paths(text: str) -> list[tuple[Path, Path]]:
    """把一个相对路径转成所有可能的 (英文相对路径, 中文相对路径) 候选，供读写落位选择。"""
    parts = _parts(text)
    if not parts:
        return []
    en_parts = _canonical_parts_for_rel(parts)
    zh_parts = []
    node = _ROOT_NODE
    for idx, part in enumerate(en_parts):
        if node is not None:
            child = node.children_en.get(part)
            if child is not None:
                zh_parts.append(child.zh_name)
                node = child
                continue
            node = None
        zh = _GLOBAL_ALIASES_EN_TO_ZH.get(part) or GLOBAL_TOP_ALIAS_EN_TO_ZH.get(part)
        zh_parts.append(zh or part)
    return [(Path(*en_parts), Path(*zh_parts))]


def canonical_rel(text: str) -> str:
    """规范化后的英文结构相对路径（用 / 分隔）。"""
    parts = _parts(text)
    return "/".join(_canonical_parts_for_rel(parts)) if parts else ""


def localize_rel(text: str, layout: str = "en") -> str:
    """按指定布局输出结构相对路径文本（内容名保留）；layout: en / zh。"""
    parts = _parts(text)
    if not parts:
        return ""
    en_parts = _canonical_parts_for_rel(parts)
    if layout == "en":
        return "/".join(en_parts)
    node = _ROOT_NODE
    out = []
    for idx, part in enumerate(en_parts):
        if node is not None:
            child = node.children_en.get(part)
            if child is not None:
                out.append(child.zh_name)
                node = child
                continue
            node = None
        zh = GLOBAL_TOP_ALIAS_EN_TO_ZH.get(part) or _GLOBAL_ALIASES_EN_TO_ZH.get(part)
        out.append(zh or part)
    return "/".join(out)


def entries() -> list[dict]:
    return [dict(e) for e in _ENTRIES]


def mapping_filename_zh() -> str:
    return "文件文件夹中英文对照清单.xlsx"


def mapping_filename_en() -> str:
    return "structure-name-map.xlsx"


# ---------------------------------------------------------------------------
# 当前布局检测
# ---------------------------------------------------------------------------
def detect_layout(root: Path) -> str:
    root = Path(root)
    has_en = (root / "start-platform.bat").exists()
    has_zh = (root / "启动平台.bat").exists()
    if has_en and not has_zh:
        return "en"
    if has_zh and not has_en:
        return "zh"
    en_score = 0
    zh_score = 0
    for ent in _ENTRIES:
        if ent["scope"] not in ("顶层工程结构", "顶层入口文件"):
            continue
        en_p = root / Path(*ent["en"].split("/"))
        zh_p = root / Path(*ent["zh"].split("/"))
        if en_p.exists():
            en_score += 1
        if zh_p.exists():
            zh_score += 1
    return "zh" if zh_score > en_score else "en"


# ---------------------------------------------------------------------------
# 兼容两套目录名的智能路径
# ---------------------------------------------------------------------------
class LayoutPath:
    """包装真实 Path：自动把中/英文结构段映射到磁盘上实际存在的目录名。"""

    __slots__ = ("_root_abs", "_root_ref", "_actual", "_canon", "_mode")

    def __init__(self, actual: os.PathLike | str, root: "LayoutPath" | None = None, canon: tuple | None = None):
        object.__setattr__(self, "_root_abs", None)
        object.__setattr__(self, "_root_ref", None)
        object.__setattr__(self, "_actual", None)
        object.__setattr__(self, "_canon", ())
        object.__setattr__(self, "_mode", "en")
        if root is None:
            root_abs = Path(os.path.abspath(os.fspath(actual)))
            object.__setattr__(self, "_root_abs", root_abs)
            object.__setattr__(self, "_root_ref", self)
            object.__setattr__(self, "_actual", root_abs)
            object.__setattr__(self, "_canon", ())
            object.__setattr__(self, "_mode", detect_layout(root_abs))
        else:
            object.__setattr__(self, "_root_abs", root._root_abs)
            object.__setattr__(self, "_root_ref", root._root_ref)
            object.__setattr__(self, "_actual", Path(os.fspath(actual)))
            object.__setattr__(self, "_canon", canon if canon is not None else ())
            object.__setattr__(self, "_mode", root._mode)

    # ---- 构造辅助 ----
    @classmethod
    def _from_root(cls, root: "LayoutPath", actual: Path, canon: tuple) -> "LayoutPath":
        obj = object.__new__(cls)
        object.__setattr__(obj, "_root_abs", root._root_abs)
        object.__setattr__(obj, "_root_ref", root._root_ref)
        object.__setattr__(obj, "_actual", actual)
        object.__setattr__(obj, "_canon", canon)
        object.__setattr__(obj, "_mode", root._mode)
        return obj

    def _canon_from_actual(self, actual: Path) -> tuple:
        try:
            rel = actual.relative_to(self._root_abs)
        except Exception:
            return tuple(actual.parts)
        node = _ROOT_NODE
        canon = []
        parts = rel.parts
        for idx, part in enumerate(parts):
            if node is not None:
                child = node.children_en.get(part) or node.children_zh.get(part)
                if child is not None:
                    canon.append(child.en_name)
                    node = child
                    continue
                node = None
            en = _GLOBAL_ALIASES_ZH_TO_EN.get(part)
            if en is None and idx == 0:
                en = GLOBAL_TOP_ALIAS_ZH_TO_EN.get(part)
            canon.append(en or part)
        return tuple(canon)

    def _wrap(self, actual: Path, canon: tuple | None = None) -> "LayoutPath":
        if canon is None:
            canon = self._canon_from_actual(actual)
        return LayoutPath._from_root(self._root_ref, actual, canon)

    def _allow_top_alias(self) -> bool:
        c = self._canon
        if not c:
            return True
        # 发布构建副本：about-github/release-builds/<slug>/...
        return len(c) >= 2 and c[0] == "about-github" and c[1] == "release-builds"

    def _child(self, seg: str) -> "LayoutPath":
        seg = str(seg)
        if not seg:
            return self
        actual_base = Path(os.fspath(self._actual))
        node = _NODE_BY_EN.get(self._canon)
        child = None
        if node is not None:
            child = node.children_en.get(seg) or node.children_zh.get(seg)
        if child is not None:
            en_name, zh_name = child.en_name, child.zh_name
            canon_new = self._canon + (en_name,)
        else:
            en_name = zh_name = seg
            # 动态父目录下的全局/顶层别名
            if self._allow_top_alias():
                z2e = GLOBAL_TOP_ALIAS_ZH_TO_EN.get(seg)
                e2z = GLOBAL_TOP_ALIAS_EN_TO_ZH.get(seg)
                if z2e:
                    en_name, zh_name = z2e, seg
                elif e2z:
                    en_name, zh_name = seg, e2z
            if en_name == seg and zh_name == seg:
                # 站点目录下的结构文件（目录.json / 下载记录.json 等）
                if "industry-news" in self._canon:
                    z2e = _GLOBAL_ALIASES_ZH_TO_EN.get(seg)
                    e2z = _GLOBAL_ALIASES_EN_TO_ZH.get(seg)
                    if z2e:
                        en_name, zh_name = z2e, seg
                    elif e2z:
                        en_name, zh_name = seg, e2z
                elif any(x == "standard-modules" for x in self._canon):
                    if seg == "清单.json":
                        en_name, zh_name = "index.json", "清单.json"
                    elif seg == "index.json":
                        en_name, zh_name = "index.json", "清单.json"
            canon_new = self._canon + (en_name,)

        if en_name != zh_name:
            en_actual = actual_base / en_name
            zh_actual = actual_base / zh_name
            en_exists = en_actual.exists()
            zh_exists = zh_actual.exists()
            if en_exists and zh_exists:
                chosen = en_name if self._mode == "en" else zh_name
            elif en_exists:
                chosen = en_name
            elif zh_exists:
                chosen = zh_name
            else:
                chosen = en_name if self._mode == "en" else zh_name
            actual_new = actual_base / chosen
        else:
            actual_new = actual_base / seg
        return self._wrap(actual_new, canon_new)

    # ---- pathlib 运算符 / 方法 ----
    def __truediv__(self, other) -> "LayoutPath":
        if isinstance(other, LayoutPath):
            other_str = os.fspath(other)
        else:
            other_str = str(other)
        if os.path.isabs(other_str) or re.match(r"^[A-Za-z]:", other_str):
            return LayoutPath(other_str)
        parts = _parts(other_str)
        cur = self
        for part in parts:
            cur = cur._child(part)
        return cur

    def joinpath(self, *parts) -> "LayoutPath":
        cur = self
        for part in parts:
            cur = cur / part
        return cur

    def __getattr__(self, name):
        # 白名单式兜底：委托给真实 Path（只读/文件操作方法）
        return getattr(self._actual, name)

    def __fspath__(self):
        return os.fspath(self._actual)

    def __str__(self):
        return str(self._actual)

    def __repr__(self):
        return "LayoutPath(%r)" % str(self._actual)

    def __eq__(self, other):
        try:
            if isinstance(other, LayoutPath):
                o = other._actual
            elif isinstance(other, (str, os.PathLike)):
                o = Path(other)
            else:
                return False
            return os.path.normcase(os.path.abspath(os.fspath(self._actual))) == os.path.normcase(os.path.abspath(os.fspath(o)))
        except Exception:
            return False

    def __hash__(self):
        return hash(os.path.normcase(os.path.abspath(os.fspath(self._actual))))

    def __lt__(self, other):
        if isinstance(other, LayoutPath):
            return self._actual < other._actual
        return self._actual < Path(os.fspath(other))

    def __le__(self, other):
        return self == other or self < other

    def __gt__(self, other):
        return not (self <= other)

    def __ge__(self, other):
        return not (self < other)

    @property
    def parent(self) -> "LayoutPath":
        actual_parent = self._actual.parent
        canon = self._canon[:-1] if self._canon else ()
        return self._wrap(actual_parent, canon)

    @property
    def parents(self) -> tuple:
        out = []
        cur = self
        while True:
            p = cur.parent
            if p == cur:
                break
            out.append(p)
            cur = p
        return tuple(out)

    @property
    def name(self):
        return self._actual.name

    @property
    def parts(self):
        return self._actual.parts

    def as_posix(self) -> str:
        return self._actual.as_posix()

    def resolve(self, strict: bool = False) -> "LayoutPath":
        resolved = self._actual.resolve(strict=strict)
        return self._wrap(resolved)

    def absolute(self) -> "LayoutPath":
        return self._wrap(self._actual.absolute())

    def relative_to(self, other, *extra) -> Path:
        if isinstance(other, LayoutPath):
            base = other._actual
        elif isinstance(other, (str, os.PathLike)):
            base = Path(other)
        else:
            base = Path(other)
        if extra:
            base = base.joinpath(*extra)
        return self._actual.relative_to(base)

    def is_relative_to(self, other) -> bool:
        base = other._actual if isinstance(other, LayoutPath) else Path(os.fspath(other))
        try:
            self._actual.relative_to(base)
            return True
        except Exception:
            return False

    def iterdir(self):
        for p in self._actual.iterdir():
            yield self._wrap(p)

    def glob(self, pattern: str):
        for p in self._actual.glob(pattern):
            yield self._wrap(p)

    def rglob(self, pattern: str):
        for p in self._actual.rglob(pattern):
            yield self._wrap(p)

    def with_name(self, name: str) -> "LayoutPath":
        actual = self._actual.with_name(str(name))
        return self._wrap(actual)

    def with_suffix(self, suffix: str) -> "LayoutPath":
        actual = self._actual.with_suffix(str(suffix))
        canon = self._canon
        if canon and suffix:
            # 保留同一结构前缀，不额外猜测
            pass
        return self._wrap(actual, canon)

    def open(self, *args, **kwargs):
        return self._actual.open(*args, **kwargs)

    def read_text(self, *args, **kwargs):
        return self._actual.read_text(*args, **kwargs)

    def write_text(self, *args, **kwargs):
        return self._actual.write_text(*args, **kwargs)

    def read_bytes(self, *args, **kwargs):
        return self._actual.read_bytes(*args, **kwargs)

    def write_bytes(self, *args, **kwargs):
        return self._actual.write_bytes(*args, **kwargs)

    def mkdir(self, *args, **kwargs):
        return self._actual.mkdir(*args, **kwargs)

    def unlink(self, *args, **kwargs):
        return self._actual.unlink(*args, **kwargs)

    def rmdir(self, *args, **kwargs):
        return self._actual.rmdir(*args, **kwargs)

    def rename(self, target):
        return self._actual.rename(os.fspath(target))

    def replace(self, target):
        return self._actual.replace(os.fspath(target))

    def touch(self, *args, **kwargs):
        return self._actual.touch(*args, **kwargs)

    def exists(self):
        return self._actual.exists()

    def is_dir(self):
        return self._actual.is_dir()

    def is_file(self):
        return self._actual.is_file()

    def is_symlink(self):
        return self._actual.is_symlink()

    def stat(self, *args, **kwargs):
        return self._actual.stat(*args, **kwargs)

    def samefile(self, other):
        o = other._actual if isinstance(other, LayoutPath) else Path(os.fspath(other))
        return self._actual.samefile(o)


def project_root(root_path: os.PathLike | str | None = None) -> LayoutPath:
    """返回带中英文映射的工程根路径。"""
    if root_path is None:
        root_path = Path(__file__).resolve().parent
    return LayoutPath(root_path)