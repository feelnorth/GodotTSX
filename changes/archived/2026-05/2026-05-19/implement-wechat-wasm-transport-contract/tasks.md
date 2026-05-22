---
feature: implement-wechat-wasm-transport-contract
created: 2026-05-19
optional_steps:
  - code_review
  - design_doc
  - api_change_doc
---

# 任务清单

## 实现

- [x] 重构 `WeChatGodotWasmBridgeTransport`，支持 ready 状态、pending replay 和 pending 数量查询。
- [x] 支持 dispatcher、direct module function、`module.ccall` 三种 dispatch 路径。
- [x] 支持同步/异步 dispatch 结果和 JSON string/object 结果归一化。
- [x] 支持 dispatch 超时与结构化 `BridgeResult` 错误。
- [x] 支持 Godot JSON event/signal 回灌和 event listener。
- [x] 在 `createCommercialMiniGameRuntime()` 中把 transport event 转发到 `runtime.host.receiveEvent()`。
- [x] 新增 transport 合同回归测试和 package script。

## 文档

- [x] 更新 README 的 transport 验证说明和商业边界。
- [x] 更新架构/API/测试文档。
- [x] 更新相关 `SKILL.md`。
- [x] 重新生成 `SKILL.index.json`。

## 验证

- [x] 执行 `npm run test:wechat-wasm-transport`。
- [x] 执行 `npm run check`。
- [x] 执行 `npm test`。
- [x] 执行 `npm run test:real-godot-api`。
- [x] 执行 `npm run test:godot-demo`。
- [x] 执行 `ospec index build`。
- [x] 执行 `ospec verify`。
- [x] 执行 `ospec archive --check`。

## 可选步骤

- [x] `code_review`：检查 transport 时序、错误和异步行为。
- [x] `design_doc`：同步架构层对微信/WASM transport 合同的描述。
- [x] `api_change_doc`：同步公开 API/测试文档。
