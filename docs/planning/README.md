---
name: planning-docs
title: "JsBradge 计划文档"
tags: ["docs", "planning", "milestone"]
---

# 开发计划文档

## 定位

本目录用于放置项目级计划索引。当前 JsBradge 的可执行计划以 Superpowers 流程为准，主要保存在 `docs/superpowers/plans/`，所有计划都应使用中文描述、拆成可执行步骤，并写清楚验证命令与验收边界。

## 当前主线

- 商业主目标：将 JsBradge 推进到可验证的完整商业级方案。
- 当前可复核基线：Godot 编辑器、微信、抖音、Windows、Android。
- 当前最终闭合边界：`npm run validate:commercial-final-closure` 仍由 V8/JSC 依赖、V8 target evidence、JSC target evidence、iOS/macOS native target evidence 阻断。
- 状态报告来源：`.generated-checks/commercial-final-acceptance/` 下的 final acceptance、blocker diagnostics、next actions 和 handoff 文档。

## 计划使用规则

- 新增计划必须进入 `docs/superpowers/plans/`，并写明目标、架构、涉及文件、步骤、验证命令和提交边界。
- 已完成计划应把 checklist 标记为完成态，并补充实际证据，避免后续切换对话时误判状态。
- 计划不能把阶段性门禁说成最终商业级闭合；最终结论只以严格门禁和真实人工/外部证据为准。

## 关键计划入口

- `docs/superpowers/plans/2026-06-04-godot-ts-commercial-dev-workflow.md`：Godot TS 商业开发链路主计划。
- `docs/superpowers/plans/2026-06-06-commercial-minigame-resource-no-default.md`：微信/抖音商业包禁止默认 visual resource 兜底计划。
- `.generated-checks/commercial-final-acceptance/final-evidence-next-actions.md`：最终商业证据下一步执行顺序。
