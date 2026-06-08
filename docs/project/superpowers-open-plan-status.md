# Superpowers 剩余开放计划状态台账

更新时间：2026-06-09

## 口径

本台账只记录 `docs/superpowers/plans/2026-06-*.md` 中仍保留 `- [ ]` 的计划文件。它的目的不是把未完成事项机械勾掉，而是区分两类状态：

- 外部证据阻断：需要真实 SDK、设备、IDE runtime log 或 macOS/iOS runner，当前仓库内不能伪造闭合。
- 可继续收敛：已有自动门禁或实现线索，后续应先跑对应门禁，再决定是更新完成态还是保留明确阻断。

最终商业级闭合仍以 `npm run validate:commercial-final-closure` 为准。当前严格闭合阻断为 V8/JSC 依赖、V8 Windows/Android 目标证据、JSC iOS/macOS 目标证据、iOS/macOS 平台目标证据。

## 剩余开放计划

| 计划文件 | 当前分类 | 处理口径 |
| --- | --- | --- |
| `2026-06-01-commercial-ts-authoring-experience.md` | 可继续收敛 | 先运行 `npm run test:commercial-ts-authoring-acceptance`、`npm run test:cross-platform-commercial-acceptance`，通过后再闭合脚本模板、metadata、bundle manifest、微信/抖音包体验收相关任务。 |
| `2026-06-01-godot-embedded-js-runtime.md` | 外部证据阻断 | 涉及编辑器/Windows/Android/iOS、V8、JavaScriptCore、小游戏宿主 VM 的总方案。QuickJS-ng 与小游戏宿主 VM 已有门禁，但 iOS/macOS、V8/JSC 目标证据未闭合前不能整份完成。 |
| `2026-06-01-godot-ts-script-language.md` | 外部证据阻断 | Level 2 原生脚本挂载链路已有门禁，但计划包含 iOS/macOS runner 和更广平台验收。先保持开放，避免把平台证据缺口写成完成。 |
| `2026-06-02-commercial-renderer-acceptance-calibration.md` | 可继续收敛 | 这是商业 renderer 和最终验收口径校准计划。先运行 `npm run test:commercial-renderer-acceptance-calibration`、`npm run test:mini-game-platform-commercial-matrix`、`npm run test:cross-platform-commercial-acceptance` 后再闭合。 |
| `2026-06-02-douyin-renderer-runtime-evidence.md` | 外部证据阻断 | 该计划明确要求真实抖音 IDE/真机 runtime 证据。没有 `DOUYIN_RENDERER_RUNTIME_EVIDENCE_FILE` 时只能生成 blocked 报告，不能用静态包校验冒充 runtime 通过。 |
| `2026-06-03-commercial-startup-diagnostics.md` | 可继续收敛 | 启动诊断、日志摘要、平台矩阵和人工验收文档大多已有门禁。先运行 `npm run test:commercial-startup-diagnostics`、`npm run test:mini-game-platform-commercial-matrix` 后再判断是否可闭合。 |
| `2026-06-03-puerts-strict-commercial-implementation.md` | 可继续收敛 | 这是严格对标 Puerts 的大计划。先运行 `npm run test:commercial-boundary`、`npm run test:wechat-commercial-final-acceptance`、`npm run test:douyin-commercial-final-acceptance`、`npm run test:commercial`，再按证据更新完成态或保留缺口。 |

## 当前已闭合计划状态

以下近期 Godot 编辑器/调试/商业开发流计划已经完成并由 `npm run test:project-doc-status` 防回退：

- `2026-06-04-godot-editor-commercial-authoring-flow.md`
- `2026-06-04-godot-ts-commercial-dev-workflow.md`
- `2026-06-05-godot-ts-editor-debugger-commercialization.md`
- `2026-06-05-godot-ts-debugger-boundary-controls.md`
- `2026-06-05-godot-ts-debugger-editor-panel.md`
- `2026-06-05-godot-ts-debugger-workbench.md`
- `2026-06-06-commercial-minigame-resource-no-default.md`
- `2026-06-06-quickjs-vm-debugger-commercial-closure.md`
