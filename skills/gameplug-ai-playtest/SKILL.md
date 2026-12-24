---
name: gameplug-ai-playtest
display_name: 试玩验收报告
description: GamePlug AI 制作流水线第 5 环节（playtest）。调用 /api/finish/check 对生成项目做可玩校验，输出 gameplug.playtest_report/1.0 报告；当前只做静态校验，浏览器试玩与自动修复建议为后续 QA Agent 能力，不得把静态检查说成试玩通过。
---

# 试玩验收报告（`gameplug-ai-playtest`）

**所属环节**：`playtest`（第 5 / 5 环节）
**契约文档**：`.\项目PRD\AI制作流水线_五环节契约.md` 第 7 节
**上一步**：`gameplug-ai-art-gap`　**下一步**：完成 / 下一步 → 打包导出 / 发布

## 目标与边界

检查生成项目是否可运行、能否通过验收，并输出报告。**当前版本只做静态可玩校验**：

- 不修改项目文件，不自动修复；
- 没有跑浏览器时，不能填 `console_errors` / `screenshots` 或宣称「试玩通过」；
- `acceptance_results` 只有拿到证据才能标 `pass`，否则标 `unverified`；
- 修复建议只作为 `fix_actions` 输出，改工程前必须确认。

## 输入

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `game_id` | 是 | 项目 id、code 或登记 id（来自上一环节的 `project.id` / `project.code`） |
| `acceptance` | 否 | 来自 `plan.acceptance`，用于逐条对照 |
| `mode` | 否 | 当前固定 `static`；后续支持 `browser` |

## 操作步骤

1. 调用静态可玩校验：

```powershell
$body = @{ game_id = "local:地牢清怪小样" } | ConvertTo-Json -Depth 8
$check = Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8765/api/finish/check' `
  -ContentType 'application/json; charset=utf-8' `
  -Body ([Text.Encoding]::UTF8.GetBytes($body))
$check | ConvertTo-Json -Depth 20
```

2. 按返回字段组装 `gameplug.playtest_report/1.0`：
   - `project` 取 `game` + `entry` + `url`；
   - `mode` 固定写 `"static_check"`；
   - `checks`、`errors`、`warnings`、`summary` 原样保留；
   - `acceptance_results`：对 `plan.acceptance` 每项先标 `unverified`；只有静态检查能直接证明的项（如入口存在、资源引用完整）才标 `pass` 并写 `evidence`；
   - `console_errors`、`screenshots` 留空数组；
   - `fix_actions` 只从 `errors` 生成简单建议（例如缺少入口 → 补 `index.html` / `main.py`；本地引用缺失 → 补资源路径），每条带 `requires_confirm: true`。

```json
{
  "schema": "gameplug.playtest_report/1.0",
  "stage": "playtest",
  "project": { "id": "local:xxx", "code": "Gxxx", "name": "项目名", "entry": "index.html", "url": "/game/Gxxx/index.html" },
  "mode": "static_check",
  "ok": true,
  "summary": "可玩校验通过：项目名（web）",
  "checks": [],
  "errors": [],
  "warnings": [],
  "acceptance_results": [
    { "item": "验收清单原文", "status": "unverified", "evidence": "" }
  ],
  "console_errors": [],
  "screenshots": [],
  "fix_actions": [],
  "created_at": 1790000000000
}
```

## 校验与交接

- `ok=true` 且 `errors` 为空：可进入「完成 / 下一步」打包导出或发布。
- `ok=false`：把 `errors` 和 `fix_actions` 交给用户确认；修复后重新跑本环节，同一问题最多 2 轮，仍失败就停。
- 后续接入 QA Agent 时才补：无头浏览器打开、控制台错误、资源加载失败、截图、逐条验收与修复后复验；在此之前不要伪造这些字段。