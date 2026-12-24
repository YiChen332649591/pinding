# GamePlug Skills（游戏插拔平台 · AI 必备技能）

本目录是「游戏插拔平台」的公开技能包，供本地 AI 工作区 / 编程助手按流程读取和执行。所有路径都相对仓库根目录，不依赖某台机器的绝对路径。

## 怎么用

- 把需要的 skill 文件夹放入你的 AI 工具 skills 目录，或在任务中直接让 AI 先读对应的 `SKILL.md`。
- 按下面顺序串起来使用：**先登记，再拆解，再标准化，最后拼装/导出**。

## 技能清单（按流程顺序）

| 顺序 | Skill | 目录 | 什么时候用 |
| :---: | :--- | :--- | :--- |
| 0 | 游戏插拔平台操作 `gameplug-platform-ops` | [gameplug-platform-ops/SKILL.md](gameplug-platform-ops/SKILL.md) | 部署/启动平台、查目录约定、页面页签、接口速查与排错 |
| 1 | GitHub 下载登记归类 `gameplug-github-intake` | [gameplug-github-intake/SKILL.md](gameplug-github-intake/SKILL.md) | 从 GitHub 检索候选、预览去重、自动下载解压、判断 `game/tool/reference` 并校验属性、写入 `library.json` 与主登记表 |
| 2 | 游戏登记 `gameplug-game-register` | [gameplug-game-register/SKILL.md](gameplug-game-register/SKILL.md) | 新游戏下载/解压后入库：写 `library.json`、生成源码目录与类方法梳理工作簿（**第二个 sheet 必须是 `01_README中文译文`**）、回填 `sub_tables` 与主登记表 |
| 3 | 游戏拆解成模块 `gameplug-module-decompose` | [gameplug-module-decompose/SKILL.md](gameplug-module-decompose/SKILL.md) | 读源码拆功能模块，写 `modules.json`，用 `scripts/validate_modules.py` 校验；配套输出源码梳理工作簿 |
| 4 | 数据标准化 `gameplug-data-normalize` | [gameplug-data-normalize/SKILL.md](gameplug-data-normalize/SKILL.md) | 写/改 `normalize_configs/<code>.json`，跑 `normalize_cli.py` 或平台按钮，输出标准 JSON、校验报告与 CSV 数据表 |
| 5 | 上传风格参考图 `gameplug-style-upload` | [gameplug-style-upload/SKILL.md](gameplug-style-upload/SKILL.md) | 用户说「上传」并发图：把图片放入风格库（美术风格 + 游戏库→游戏风格），有可辨认玩法时回填玩法信息；支持查重更新与同套资源分开建档 |
| 6 | 上传链接到个人精选 `gameplug-pick-upload` | [gameplug-pick-upload/SKILL.md](gameplug-pick-upload/SKILL.md) | 用户只发「上传」两个字（没图没链接）：从剪贴板取网址，自动分野（视频 / 消息流 / 资源站）后写入行业消息→个人精选；剪贴板找不到网址就回消息提醒 |
| 7 | 新通用模块询问与发布勾选 `gameplug-new-module-adoption` | [gameplug-new-module-adoption/SKILL.md](gameplug-new-module-adoption/SKILL.md) | 通用模块库新增 `GMxxx` 标准块后，向最近关心的 1 个项目提问是否使用该模块；并在「发布构建 → GitHub 发布」时确认新模块出现在模块勾选项里，按采用结论勾选并写入发布清单 |
| 8 | 硬编码文案抽表接入 GM028 `gameplug-i18n-migrate` | [gameplug-i18n-migrate/SKILL.md](gameplug-i18n-migrate/SKILL.md) | 把项目里写死的中文文案扫出来、建键表、替换静态 DOM / 动态 Canvas 文案并接入 GM028 中英切换，最后复扫与覆盖校验 |
| 9 | 根目录与临时文件规范 gameplug-root-layout | [gameplug-root-layout/SKILL.md](gameplug-root-layout/SKILL.md) | 写文件/生成脚本/打包发布前确认落点：根目录只留启动平台入口、临时文件进 临时文件/、测试临时文件进 临时文件/测试/、GitHub 相关进 关于Github/、发布版本进 关于Github/发布包/、language.csv 在 项目数值表/CSV/ |
| 10 | 发布构建 README 规则 `gameplug-release-readme` | [gameplug-release-readme/SKILL.md](gameplug-release-readme/SKILL.md) | 发布构建 → 第二步制作 README / 改 README 生成逻辑 / 检查发布说明是否泄露时：中英双语，只写发布清单已勾选的功能、插件/项目和标准块；不写「本版本未包含」，不点名其他项目；英文版个人工作台口令保留“牛马打工人”5 个汉字并注明汉字；生成前硬校验，不通过直接作废 |

## 典型链路

```text
GitHub 检索 → [GitHub 下载登记归类] 下载解压 + 判断 game/tool/reference + 写 library.json / 主登记表
  → [游戏登记] 源码梳理 xlsx（第 2 sheet = README 中文译文）+ 回填 sub_tables
  → [游戏拆解成模块] modules.json（模块索引、标签、接口声明）+ 校验
  → [数据标准化] normalize_configs/<code>.json → normalized / reports / CSV数据
  → 平台内：拼装配方 → 按配方生成新项目 → 工程打包导出
```

## 说明

- `skills/` 是可随仓库上传 GitHub 的公开副本；本地工作区如另有私有记录目录，不影响这里的技能内容。
- 涉及运行时数据的路径（`游戏库/`、`游戏登记汇总/`、`CSV数据/`、`导出包/`、`AI配置/` 等）默认在 `.gitignore` 中，不随仓库提交。