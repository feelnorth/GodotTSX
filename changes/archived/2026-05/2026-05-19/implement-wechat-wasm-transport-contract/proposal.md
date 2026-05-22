---
name: implement-wechat-wasm-transport-contract
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - wechat-host
  - tests
  - docs/project
  - package.json
flags:
  - cross_module
  - multi_file_change
  - public_api_change
---

# 微信 WASM Transport 合同强化

## 背景

JsBradge 当前已经具备 Godot-like API SDK、真实 Godot 4.6.2 API 生成验证和 Godot headless dispatcher 验证。下一步商业化风险集中在微信小游戏 JS VM 与 Godot Web/WASM 之间的 transport：当前 `WeChatGodotWasmBridgeTransport` 可以同步调用 mock dispatcher 或 module 函数，但缺少真实接入需要的 ready/pending/replay、异步返回、模块函数差异兼容和 Godot 事件回灌合同。

如果这里仍只是“同步 mock 能跑”，后续接微信开发者工具时很容易在 Godot WASM 初始化时序、导出函数名、`ccall`、回包解析、信号事件转发上返工。

## 目标

- 将 `wechat-host/godot-wasm-transport.js` 强化为可商业接入的 transport 合同层。
- 支持 dispatcher、直接 module function、Emscripten `ccall` 三种调用形式，并兼容同步/异步返回。
- 在 Godot WASM 未 ready 时队列化命令，模块或 dispatcher attach 后自动 replay 并 resolve 原调用。
- 支持 ready 状态、`waitUntilReady()`、pending 数量、失败/超时错误和调试快照。
- 支持 Godot 侧 JSON event/signal 回灌，并可桥接到 `runtime.host.receiveEvent()`。
- 增加自动化回归测试覆盖上述 transport 合同。

## 范围

**涉及：**

- `wechat-host/godot-wasm-transport.js`
- `wechat-host/game.js`
- `tests/wechat-wasm-transport-regression.mjs`
- `tests/wechat-host-regression.mjs`
- `package.json`
- README、架构/API/测试文档

**不涉及：**

- Godot Web export template 的真实编译。
- 微信开发者工具真机运行。
- GDScript dispatcher 新增 API 操作。
- 真实资源包下载、分包和 CDN 策略。

## 验收标准

- [ ] 未 ready 时发送的命令会进入 pending，并在 attach dispatcher/module 后按顺序 replay。
- [ ] 直接 module function 和 `module.ccall` 都能返回 JSON string 或对象结果。
- [ ] 异步 dispatcher/module 返回 Promise 时，`GodotBridgeHost` 可正常 await。
- [ ] Godot JSON event 能进入 transport event buffer，并可转发到 runtime host。
- [ ] transport 错误和 timeout 结果结构符合 `BridgeResult`。
- [ ] `npm test`、`npm run test:real-godot-api`、`npm run test:godot-demo` 和 OSpec 验证通过。
