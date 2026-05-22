---
name: commercial-godot-api-binding-foundation
status: archived
created: 2026-05-18T00:00:00.000Z
affects:
  - js-core
  - godot-js-bridge-demo/scripts
  - tests
  - docs/project
flags:
  - architecture_change
  - public_api_change
  - multi_file_change
---

## 背景

用户明确要求最终目标不是“窄桥 demo”，而是 Puerts/uLua 类商业化方案：JS/TS 应能直接支撑大部分 Godot 微信小游戏开发，具备 Godot-like API、对象句柄、属性/方法调用、资源加载和信号回调能力。

## 目标

- 将项目目标升级为商业化 Godot JS Binding。
- 新增 JS 侧 Godot-like API binding 基础层。
- 新增 GDScript 侧通用 API dispatcher 基础层。
- 覆盖节点创建、节点查找、add_child、属性 set/get、方法 call、资源 load、signal connect/callback。
- 增加回归测试，证明开发者可以用 JS API 编写通用 Godot 小游戏逻辑，而不是只发送业务命令。

## 范围

**涉及：**

- `js-core/godot-api.ts`
- `BridgeRuntime.gd`
- `tests/godot-api-binding-regression.mjs`
- `tests/validate-gdscript-bridge-runtime.cjs`
- 项目 README 与项目知识文档

**不涉及：**

- 不在本 change 中生成完整 Godot ClassDB 类型库。
- 不接真实微信开发者工具。
- 不实现 WASM 侧底层 C ABI；先用 JSON RPC/dispatcher 固化上层 API 合同。

## 验收标准

- [ ] JS 侧提供 `GodotApiClient`、`NodeRef`、`ResourceRef`、`Vector2`、`Color` 等基础 API。
- [ ] JS 回归可创建节点、设置属性、调用方法、加载资源、连接信号并处理回调。
- [ ] GDScript 侧 `api_call` dispatcher 支持对应操作。
- [ ] 文档明确商业化目标、当前可用能力和后续 ClassDB 生成器路线。
- [ ] 全量回归和 OSpec verify 通过。
