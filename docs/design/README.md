# 设计文档索引

## 定位

本目录用于放置设计文档索引。当前详细设计主要沉淀在 `docs/superpowers/specs/` 与 `docs/project/`：前者记录阶段设计，后者记录项目级审计、Puerts 对齐、平台桥接和商业验收状态。

## 当前设计边界

- 小游戏平台：微信/抖音使用宿主 JS 引擎，平台侧只做适配、资源分发、输入/生命周期转发和日志诊断。
- 游戏主体：Godot 场景、资源、物理和渲染仍由 Godot 导出产物负责，业务逻辑由 TypeScript 通过 Godot typed API 驱动。
- 原生平台：编辑器、Windows、Android 当前使用内嵌 QuickJS-ng；V8 已有真实适配、依赖接入和 no-fallback 选择契约，Windows V8 与 Android V8 标准目标证据已闭合。
- Apple 平台：JavaScriptCore 已有真实适配和 no-fallback 选择契约，但仍需要 iOS/macOS 目标运行证据。
- 最终闭合：当前范围最终商业级证据已闭合；iOS/macOS 目标平台证据与 JavaScriptCore iOS/macOS 目标运行证据未闭合前，不声明 Apple 扩展范围完成。

## 关键设计入口

- `docs/project/puerts-style-implementation-plan.md`：Puerts-like 商业路线与当前完成项。
- `docs/project/godot-side-commercial-readiness-audit.md`：Godot 侧商业能力审计。
- `docs/project/puerts-commercial-parity-verification-report.md`：与 Puerts 方案的对比验证报告。
- `docs/project/native-runtime-backend-extension-contract.md`：原生 JS Runtime 后端扩展契约。
- `docs/project/high-performance-runtime-commercial-acceptance.md`：typed binding / typed ABI 高性能商业验收口径。
- `docs/superpowers/specs/`：按日期沉淀的阶段设计与验收口径。

## 证据原则

设计文档只描述架构与边界，不能替代真实门禁。最终商业级判断必须同时依赖自动门禁、平台包 manifest、目标运行日志、TS dispatch smoke、typed binding smoke、设备或目标机证据，以及用户人工验收记录。
