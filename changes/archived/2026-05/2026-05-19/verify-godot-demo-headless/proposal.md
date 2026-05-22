---
name: verify-godot-demo-headless
status: archived
created: 2026-05-19T00:00:00.000Z
affects:
  - godot-js-bridge-demo
  - tests
  - docs/project
  - package.json
flags: []
---

# Godot Demo Headless 真实验证

## 背景

之前的商业验证主要通过 Node mock 和 dispatcher contract 证明 JS SDK 调用链正确。用户要求直接使用 `godot-js-bridge-demo` 验证，因此本 change 要把验证提升到真实 Godot 工程级别：Godot headless 加载主场景，实例化 `BridgeRuntime`，并实际执行 API dispatcher 操作。

真实验证使用 `D:\soft\Godot_v4.6.2\Godot_v4.6.2-stable_win64_console.exe` 通过。验证过程暴露了两个静态测试没有发现的问题：

- `main_scene.gd` 对 `BridgeRuntime` 的强类型标注在 headless 加载顺序下会解析失败。
- `bridge_runtime.gd` 使用了 `class_name` 作为局部变量名，在 Godot 4.x GDScript 中会解析失败。

## 目标

- 新增 `godot-js-bridge-demo` 的 headless 验证脚本。
- 新增 `npm run test:godot-demo`，可通过 `GODOT_BIN` 或 `.tools/godot` 中的 Godot 可执行文件运行。
- 修复 demo 在真实 Godot 4.3 下的 GDScript 解析问题。
- 验证 `BridgeRuntime` 的节点、对象、资源、场景、单例、信号、批量调用和释放路径。

## 范围

**涉及：**

- `godot-js-bridge-demo/scripts/main_scene.gd`
- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`
- `godot-js-bridge-demo/tests/headless_bridge_validation.gd`
- `tests/run-godot-demo-validation.cjs`
- `package.json`
- README、API 文档、测试说明

**不涉及：**

- 微信开发者工具真机。
- Godot Web/WASM 导出模板。
- 全量 Godot API 覆盖。

## 验收标准

- [x] `npm run test:godot-demo` 使用真实 Godot 4.6.2 headless 通过。
- [x] `npm test` 仍然通过。
- [x] 验证脚本覆盖节点、对象、资源、场景、单例、信号、批量和释放路径。
- [x] 下载的 Godot 工具目录不会进入源码跟踪。
- [ ] OSpec verify 和 archive readiness 通过。
