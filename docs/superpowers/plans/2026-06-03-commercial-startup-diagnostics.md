# 商业启动诊断与验收闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把启动诊断、错误上报、平台矩阵和人工验收文档产品化为统一商业闭环，覆盖编辑器、Windows、Android、微信和抖音，iOS/macOS 保持待验收。

**Architecture:** 使用 `tools/commercial-diagnostics` 作为公共启动摘要和错误模型事实源，再由微信/抖音包校验、Windows/Android 导出校验、平台矩阵生成器和人工验收文档共同消费同一套字段。小游戏继续使用宿主 JS VM，原生平台继续使用内嵌 QuickJS-ng，日志只描述运行状态，不承载业务逻辑。

**Tech Stack:** Node.js CommonJS/ESM 测试脚本、Godot 4.6.2 导出脚本、Markdown 中文文档、现有 npm 门禁。

**当前状态：** 已完成并纳入自动门禁；本计划覆盖商业诊断公共模型、平台商业矩阵中文源头、微信/抖音启动摘要包体门禁、Windows/Android 启动诊断、中文人工验收文档和聚合门禁。

**验收边界：** 已通过 `npm run test:commercial-startup-diagnostics` 和 `npm run test:mini-game-platform-commercial-matrix`；本计划不声明 iOS/macOS 设备验收、V8/JSC 后端目标证据或最终商业闭合已经完成。

---

## 已完成任务

- [x] **Task 1: 商业诊断公共模型**
  - `tools/commercial-diagnostics/write-diagnostics-report.cjs` 已提供统一启动摘要、错误模型和中文 Markdown 输出。
  - `tests/commercial-diagnostics-regression.mjs` 已覆盖启动摘要、错误模型、Markdown 中文标题和无乱码要求。

- [x] **Task 2: 平台商业矩阵中文源头**
  - `tools/mini-game-platform-matrix/generate-mini-game-platform-matrix.cjs` 已输出中文平台矩阵。
  - `tests/mini-game-platform-commercial-matrix-regression.cjs` 已检查微信、抖音、Godot 编辑器、Windows、Android、iOS/macOS、商业启动诊断和最终闭合口径。

- [x] **Task 3: 微信和抖音启动摘要包体门禁**
  - `tests/validate-wechat-minigame-package.cjs` 已要求微信包暴露统一启动摘要字段和 `wechat-jsvm`。
  - `tests/validate-douyin-minigame-package.cjs` 已要求抖音包暴露统一启动摘要字段和 `douyin-jsvm`。
  - 平台包启动入口只记录诊断信息，不接管游戏业务逻辑。

- [x] **Task 4: Windows 与 Android 原生启动诊断**
  - Windows 原生 runtime 启动诊断明确记录 `quickjs-ng`。
  - Android 导出验收输出 `quickjs-ng`、`embedded-js` 和 APK 真机验收状态。

- [x] **Task 5: 中文人工验收文档**
  - 人工验收文档已改为中文口径，包含启动日志、异常采集、Android 真机通过记录和 iOS/macOS 待验收边界。

- [x] **Task 6: 聚合门禁**
  - `package.json` 已提供 `test:commercial-startup-diagnostics`。
  - `npm run test:commercial-startup-diagnostics` 已通过。
  - `npm run test:mini-game-platform-commercial-matrix` 已通过。

## 自检

- 本计划不把启动日志当成游戏业务逻辑。
- 本计划不把微信/抖音/Windows/Android 当前可用环境验收写成最终全平台商业闭合。
- 本计划不声明 iOS/macOS、V8/JSC 目标证据已经闭合。
- 最终商业级闭合仍以 `npm run validate:commercial-final-closure` 为准。
