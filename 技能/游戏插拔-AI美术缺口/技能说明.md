---
name: gameplug-ai-art-gap
display_name: 素材缺口与补齐
description: GamePlug AI 制作流水线第 4 环节（art_gap）。调用 /api/ai-builder/material-gaps 计算方案素材槽位已有/缺口，展示候选；用户确认后才调 /api/ai-builder/fill-assets 到制作工坊补齐（最多 6 项），不自动生成、不删除已有素材。
---

# 素材缺口与补齐（`gameplug-ai-art-gap`）

**所属环节**：`art_gap`（第 4 / 5 环节）
**契约文档**：`.\项目PRD\AI制作流水线_五环节契约.md` 第 6 节
**上一步**：`gameplug-ai-recipe`　**下一步**：`gameplug-ai-playtest`

## 目标与边界

先算清「哪些素材已有可用、哪些缺」，再决定是否补齐。**缺口计算只读；补齐必须先确认**：

- 不修改 `plan.art_plan`，不删除任何已有素材；
- 有 `recommended` 的项优先复用现有素材，不重复生成；
- 补齐属于产生产物/可能计费的动作：先展示缺口清单和补齐方式，用户确认后再调用 `fill-assets`；
- 单次补齐最多 6 项（平台现有上限），部分失败记录后继续，不无限重试。

## 输入

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `plan` | 是 | 含 `art_plan` 的制作方案 |
| `style_id` | 否 | 覆盖 `plan.art_plan.style_id` |
| `project_name` | 否 | 目标项目名，仅回显 |

## 操作步骤

### 1. 计算缺口（只读）

```powershell
$planJson = Get-Content -Raw -Encoding UTF8 'K:\path\to\plan.json'
$body = @{ plan = ($planJson | ConvertFrom-Json); project_name = "地牢清怪小样" } | ConvertTo-Json -Depth 20
$gaps = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/ai-builder/material-gaps' `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes($body))
$gaps | ConvertTo-Json -Depth 20
```

返回结构：`project_name`、`style_id`、`style_name`、`items[]`、`summary{total,available,missing}`。每个 item 含 `id / name / kind / usage / dimension / note / available / recommended / candidates`。

### 2. 判断

- `summary.missing == 0`：所有槽位已有可用素材，直接进 `gameplug-ai-playtest`。
- 有缺口：列出缺口名称、用途、已有候选、建议补齐方式（`pixel` / `illust` / `ai`），等用户确认。

### 3. 确认后补齐

只对用户确认的缺口项调用：

```powershell
$body = @{
  project_id = "local:地牢清怪小样"
  style_id   = $gaps.style_id
  tags       = @("像素")
  items      = @(
    @{ id = "gap_2"; name = "场景 / 背景"; kind = "场景"; fill = "pixel"; prompt = "像素地牢场景背景" }
  )
} | ConvertTo-Json -Depth 15
$res = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/ai-builder/fill-assets' `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes($body))
$res | ConvertTo-Json -Depth 20
```

## 输出：`gameplug.art_gaps/1.0`

```json
{
  "schema": "gameplug.art_gaps/1.0",
  "project_name": "项目名",
  "style_id": "...",
  "style_name": "...",
  "items": [],
  "summary": { "total": 3, "available": 1, "missing": 2 }
}
```

补齐结果：`ok`、`generated[]`、`failed[]`、`summary{total,generated,failed}`。

## 校验与失败处理

- 只有 `available=false` 的项才允许进入 `fill-assets`；
- 补齐后逐项核对 `generated` 与 `failed`，失败项原样记录错误，不伪装成功；
- 未确认前不得调用 `fill-assets`；确认后仍未补齐完的缺口，在交给 `playtest` 时明确标注「带缺口继续」；
- 进入下一环节时带上 `project_id`（来自上一步的 `project.id`）和 `acceptance`。