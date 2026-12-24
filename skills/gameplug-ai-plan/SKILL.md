---
name: gameplug-ai-plan
display_name: 制作方案
description: GamePlug AI 制作流水线第 2 环节（plan）。调用平台 /api/ai-builder/plan，把游戏想法拆成需求、标准模块选择、画风与素材规划、验收清单，输出 gameplug.aibuilder_plan/1.0；不保存配方、不生成项目、不生成素材。
---

# 制作方案（`gameplug-ai-plan`）

**所属环节**：`plan`（第 2 / 5 环节）
**契约文档**：`.\项目PRD\AI制作流水线_五环节契约.md` 第 4 节
**上一步**：`gameplug-ai-idea`　**下一步**：`gameplug-ai-recipe`

## 目标与边界

把想法拆成结构化制作方案。**只生成方案，不落盘、不拼装、不生成素材**：

- 不调用 `/api/ai-builder/build`、`/api/assembly/save` 或素材生成接口；
- 不新建 `游戏库/` 目录，不修改任何项目文件；
- AI 未配置或调用失败时接受平台的本地规则降级，不伪造 `source=ai`。

## 输入

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `idea` | 是 | 原始游戏想法，1–2000 字；有 `idea_brief` 时可把 `core_loop` + `features` 拼成简要说明传入 |
| `style_id` | 否 | 用户强制指定风格 ID；不存在时平台忽略 |
| `project_name` | 否 | 指定项目名；不传由平台生成 |

## 操作步骤

1. 确认本地服务在线：`http://127.0.0.1:8765`（offline 时先读 `gameplug-platform-ops`）。
2. 调用平台规划接口：

```powershell
$body = @{ idea = "做一个 2D 俯视角地牢清怪游戏，自动瞄准，波次刷怪" } | ConvertTo-Json -Depth 8
$res = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/ai-builder/plan' `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes($body))
$res | ConvertTo-Json -Depth 20
```

3. 取返回中的 `plan`（schema `gameplug.aibuilder_plan/1.0`），检查关键字段：
   - `project_name`、`summary`
   - `requirements`（3–8 条）
   - `module_keys`（非空，且全部来自 `/api/assembly/catalog` 的 `pluggable` 模块）
   - `modules`（名称 / 编号 / 描述）
   - `art_plan`（`style_id`、`style_name`、`tags`、`assets[]`）
   - `acceptance`（3–6 条）
   - `source`（`ai` 或 `local`）、`ai_ready`、`ai_error`
4. 若用户指定了 `style_id`，确认返回里 `art_plan.style_id` 已生效；否则按平台回退结果接受。
5. 把完整 `plan` 对象交给下一环节；需要展示时只展示摘要、需求、模块、素材规划、验收清单，不要改写字段。

## 输出

`gameplug.aibuilder_plan/1.0`（完整字段见契约文档 4.4）。至少要能取到：

```json
{
  "schema": "gameplug.aibuilder_plan/1.0",
  "source": "ai | local",
  "project_name": "项目名",
  "requirements": ["..."],
  "module_keys": ["..."],
  "art_plan": { "style_id": "", "style_name": "", "tags": [], "assets": [] },
  "acceptance": ["..."],
  "steps": []
}
```

## 校验与失败处理

- `ok=true` 且 `module_keys` 非空才算通过；为空时重新生成或转手动选模块，不能凭空补 key。
- `source=local` 且 `ai_error` 非空时，把原因告知用户；流程仍可继续。
- 接口返回 4xx/5xx：保留错误原文，不把失败方案交给下游。
- 通过后进入 `gameplug-ai-recipe`。