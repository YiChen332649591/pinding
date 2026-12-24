---
name: gameplug-ai-idea
display_name: 游戏想法整理
description: GamePlug AI 制作流水线第 1 环节（idea）。把用户一句话或一段游戏想法整理成结构化想法卡 gameplug.idea_brief/1.0，保留原话并补核心循环、特征、画风方向、约束和未决问题；不选模块、不选风格 ID、不生成代码。
---

# 游戏想法整理（`gameplug-ai-idea`）

**所属环节**：`idea`（第 1 / 5 环节）
**契约文档**：`.\项目PRD\AI制作流水线_五环节契约.md` 第 3 节
**下一步**：`gameplug-ai-plan`（制作方案）

## 目标与边界

把用户原话整理成下游能直接读的结构化想法卡。**只整理，不替用户做方案决策**：

- 不输出模块 key、风格 ID、配方或代码；
- 不写入 `游戏库/`、`游戏登记汇总/` 或任何项目文件；
- 看不清的需求写进 `open_questions`，不要编造；
- `raw_idea` 必须完整保留用户原话，不删改、不截断。

## 输入

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `idea_raw` | 是 | 用户原始描述，1–2000 字 |
| `style_id` | 否 | 用户指定的已有风格 ID，原样透传 |
| `project_name` | 否 | 用户指定的项目名，可空 |

## 操作步骤

1. 原样记录用户输入到 `raw_idea`；超过 2000 字直接提示超限，不截断代写。
2. 提炼 `normalized`：
   - `title_hint`：6–16 字项目名建议，去掉「帮我做一个」等口语前缀；
   - `genre`：类型 / 视角 / 操作方式（看不出的部分留空）；
   - `core_loop`：一句话写清「玩家做什么 → 获得什么 → 为什么继续」；
   - `features`：2–8 条可见或明确提到的玩法要点；
   - `art_direction`：像素/高清、2D/3D、气质词；
   - `constraints`：用户明确要求的约束；
   - `non_goals`：用户明确说本轮不做的内容。
3. 有缺失或冲突的需求写进 `open_questions`，不要自己拍板。
4. 输出 JSON（当前平台无独立接口，作为上游交接产物直接传给下一环节）：

```json
{
  "schema": "gameplug.idea_brief/1.0",
  "stage": "idea",
  "raw_idea": "用户原话",
  "normalized": {
    "title_hint": "地牢清怪小样",
    "genre": "2D 俯视角动作清怪",
    "core_loop": "清怪 → 拾取成长 → 进下一层",
    "features": ["自动瞄准", "波次刷怪", "局内升级"],
    "art_direction": ["2D", "像素", "暗黑地牢"],
    "constraints": [],
    "non_goals": []
  },
  "open_questions": [],
  "source": "local_rules | ai",
  "created_at": 1790000000000
}
```

## 校验

- `raw_idea` 非空且与用户输入一致；
- `normalized.core_loop` 非空；
- `features` 2–8 条；
- 不含 `module_keys`、`style_id`、文件路径或代码；
- 通过后把 `idea_brief` 交给 `gameplug-ai-plan`。