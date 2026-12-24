---
name: gameplug-ai-recipe
display_name: 配方与生成项目
description: GamePlug AI 制作流水线第 3 环节（recipe）。把制作方案的 module_keys 固化成标准配方并生成新项目，调用 /api/ai-builder/build（内部保存配方 + 标准壳拼装）；记录自动移出问题模块的 fixes，不覆盖已有目录，不补素材、不发布。
---

# 配方与生成项目（`gameplug-ai-recipe`）

**所属环节**：`recipe`（第 3 / 5 环节）
**契约文档**：`.\项目PRD\AI制作流水线_五环节契约.md` 第 5 节
**上一步**：`gameplug-ai-plan`　**下一步**：`gameplug-ai-art-gap`

## 目标与边界

把方案的模块选择保存成 `gameplug.recipe/1.0`，再按标准壳拼装生成新项目目录。**只做配方与项目生成**：

- 不补素材、不打包导出、不发布；
- 不覆盖已有项目目录；同名返回 409 时换名或交回用户，不绕过；
- 自动修复只允许平台现有的「移出问题模块」重试，最多 2 轮，必须保留 `fixes` 记录。

## 输入

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `plan` | 二选一 | 上一步 `gameplug.aibuilder_plan/1.0`，优先传 |
| `idea` | 二选一 | 没有 plan 时由平台重新规划 |
| `project_name` | 否 | 新项目名；不传用 plan 里的 `project_name` |

## 操作步骤

1. 检查 `plan.module_keys` 非空；若为空先回 `gameplug-ai-plan`，不要强行生成。
2. 调用一键串联接口（保存配方 + 生成项目）：

```powershell
$planJson = Get-Content -Raw -Encoding UTF8 'K:\path\to\plan.json'
$body = @{
  plan = ($planJson | ConvertFrom-Json)
  project_name = "地牢清怪小样"
} | ConvertTo-Json -Depth 30
$res = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/ai-builder/build' `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes($body))
$res | ConvertTo-Json -Depth 30
```

   只想拆开做时可用：
   - 保存配方：`POST /api/assembly/save` `{ name, selected, mode:"beginner" }`
   - 生成项目：`POST /api/assembly/generate` `{ id, name }`

3. 从返回结果取：
   - `recipe`（含 `id`，文件在 `游戏登记汇总/拼装配方/<id>.json`）
   - `project`（含 `id`、`code`、`name`、`display_path`）
   - `modules`（**最终通过的模块 key，必须以这个为准**）
   - `fixes`、`stages`、`applied`
4. 若 `fixes` 非空，明确记录每轮被移出的模块和原因；下游不要继续引用已移出模块。
5. 生成成功后把 `project`、`recipe`、`modules`、`fixes` 交给 `gameplug-ai-art-gap`。

## 输出

- 配方文件：`游戏登记汇总/拼装配方/<recipe_id>.json`，schema `gameplug.recipe/1.0`，包含 `id / name / nodes / edges / order / params / field_maps / issues / created_at / updated_at`。
- 生成结果：`/api/ai-builder/build` 返回的 `project / recipe / applied / fixes / stages / project_name / modules / plan`。

## 校验与失败处理

- 保存配方前平台会跑插拔门禁；有 `error` 会直接拒绝保存，不得绕过或手改 `issues`。
- 目标目录已存在或同名已登记（409）：换个项目名重试，绝不覆盖。
- 生成失败但 `fixes` 未到上限：按返回重试；超过 2 轮仍失败就把错误原文交回用户。
- 没有拿到 `project` 前不得进入下一环节，也不得虚构项目路径。