# Superpowers 开放计划状态台账

更新时间：2026-06-30

## 当前主线

当前唯一主线是 Godot TS Commercial Core：

- 规格：`docs/superpowers/specs/2026-06-30-godot-ts-commercial-core-design.md`
- 执行计划：`docs/superpowers/plans/2026-06-30-godot-ts-commercial-core.md`

该主线的目标是让新 Godot 项目可以用 TypeScript 直接使用 Godot API、构造 Godot class、挂载 `.ts` 脚本，并在编辑器、Windows、Android、微信、抖音复用同一套 TS 业务链路。

## 状态口径

历史四端篮球样例、V8 目标证据、小游戏 typed ABI、编辑器脚本挂载和调试链路都是可复用证据，但不能替代 Godot TS Commercial Core 的最终审计。

后续只使用以下状态：

| 状态 | 含义 |
| --- | --- |
| `in-progress` | 仓库内仍有实现或证据任务 |
| `external-evidence-required` | 需要设备、IDE、runner 或真实性能样本 |
| `accepted-for-final-review` | 新审计报告、自动门禁和人工验收边界全部满足 |

当前状态：`in-progress`。

## 当前开放计划

| 计划文件 | 状态 | 处理口径 |
| --- | --- | --- |
| `2026-06-30-godot-ts-commercial-core.md` | `in-progress` | 按 Task 1 到 Task 10 顺序执行，完成后生成最终审计和人工验收文档。 |
| `2026-06-30-godotjs-direct-benchmark.md` | `external-evidence-required` | 已有工具链基础；只有导入真实 GodotJS 与 JsBradge 同机样本后才允许性能结论。 |

## 历史计划处理

2026-06-01 到 2026-06-25 的编辑器、调试、小游戏、V8、篮球和高性能计划只作为历史证据来源。若历史计划与 Godot TS Commercial Core 规格冲突，以 2026-06-30 规格和计划为准。

## 下一步

从 Godot TS Commercial Core Task 1 开始执行：重置旧状态口径，增加反向门禁，避免后续再把阶段样例证据写成最终结论。
