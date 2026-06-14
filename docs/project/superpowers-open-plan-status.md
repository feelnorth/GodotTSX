# Superpowers 剩余开放计划状态台账

更新时间：2026-06-12

## 口径

本台账只记录 `docs/superpowers/plans/2026-06-*.md` 中仍不能闭合的计划文件。记录目的不是机械勾选，而是把“仓库内可继续收敛”和“必须等待外部证据”的边界写清楚。

- 外部证据阻断：需要真实 SDK、设备、IDE runtime log、macOS runner 或 iOS runner，当前仓库内不能伪造闭合。
- 可继续收敛：已有自动门禁或实现线索，可以继续在仓库内推进并用门禁闭合。

当前无可继续收敛计划。剩余开放计划全部属于外部证据阻断。

最终商业级闭合仍以 `npm run validate:commercial-final-closure` 为准。当前 V8 实现与依赖已接入，Windows V8 目标证据已单独闭合，但 Android V8 目标证据当前未闭合；严格闭合阻断为 Android V8 目标证据、JavaScriptCore iOS/macOS 目标证据、iOS/macOS 默认原生目标平台证据、iOS 真实设备验收和 macOS 目标机或 runner 验收。

## 剩余开放计划

| 计划文件 | 当前分类 | 处理口径 |
| --- | --- | --- |
| `2026-06-01-godot-embedded-js-runtime.md` | 外部证据阻断 | 涉及编辑器/Windows/Android/iOS、V8、JavaScriptCore、小游戏宿主 VM 的总方案。QuickJS-ng、Windows V8 目标证据与小游戏宿主 VM 已有门禁，但 Android V8 目标证据、JavaScriptCore iOS/macOS 目标证据和 iOS/macOS 默认原生目标证据未闭合前不能整份完成。 |
| `2026-06-01-godot-ts-script-language.md` | 外部证据阻断 | Level 2 原生脚本挂载链路已有门禁，但计划包含 iOS/macOS runner 和更广平台验收。先保持开放，避免把平台证据缺口写成完成。 |
| `2026-06-02-douyin-renderer-runtime-evidence.md` | 外部证据阻断 | 该计划明确要求真实抖音 IDE/真机 runtime 证据。没有 `DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE` 时只能生成 blocked 报告，不能用静态包校验冒充 runtime 通过。 |
| `2026-06-12-final-commercial-grade-closure.md` | 外部证据阻断 | 中文最终商业目标和 Apple 证据采集器门禁已补齐；最终闭合仍等待 JavaScriptCore iOS/macOS 目标证据、iOS 默认原生目标证据和 macOS 默认原生目标证据。 |

## 当前已闭合计划状态

以下 Godot 编辑器、调试、小游戏商业边界和商业开发流计划已经完成，并由 `npm run test:project-doc-status` 防回退：

- `2026-06-04-godot-editor-commercial-authoring-flow.md`
- `2026-06-04-godot-ts-commercial-dev-workflow.md`
- `2026-06-05-godot-ts-editor-debugger-commercialization.md`
- `2026-06-05-godot-ts-debugger-boundary-controls.md`
- `2026-06-05-godot-ts-debugger-editor-panel.md`
- `2026-06-05-godot-ts-debugger-workbench.md`
- `2026-06-06-commercial-minigame-resource-no-default.md`
- `2026-06-06-quickjs-vm-debugger-commercial-closure.md`
- `2026-06-01-commercial-ts-authoring-experience.md`
- `2026-06-02-commercial-renderer-acceptance-calibration.md`
- `2026-06-03-commercial-startup-diagnostics.md`
- `2026-06-03-puerts-strict-commercial-implementation.md`

## 当前可验收边界

仓库内自动门禁和用户已执行的人工验收可以支撑以下边界：

- 微信小游戏篮球包：Godot WebGL direct、宿主 JS VM、TS 业务逻辑、Godot 输入链路、无业务重绘。
- 抖音小游戏篮球包：Godot WebGL direct、宿主 JS VM、TS 业务逻辑、Godot 输入链路、无业务重绘。
- Windows 导出：同源 TS 业务逻辑与内嵌 JS runtime 链路。
- Android APK：同源 TS 业务逻辑与内嵌 JS runtime 链路。
- Godot 编辑器 TS 挂载与调试开发流：按编辑器开发验收文档验收。

当前不能声明最终全平台商业闭合的边界：

- JavaScriptCore iOS/macOS 目标运行证据。
- iOS 目标运行证据。
- macOS 目标运行证据。

这些缺口只能通过对应 SDK、设备、runner、IDE 或运行日志补齐，不能通过文档声明、静态包扫描或示例场景验收替代。
