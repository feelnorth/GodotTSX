---
feature: commercial-godot-api-binding-foundation
created: 2026-05-18
status: reviewed
---

# Review

## 结论

本 change 已将 JsBradge 从窄业务命令 demo 升级为商业化 Godot JS Binding 基础层。JS 侧现在提供 Godot-like API SDK，GDScript 侧提供通用 `api_call` dispatcher，回归测试覆盖常用小游戏开发动作。

## 已覆盖能力

- JS 创建节点：`api.createNode("Label")`、`api.createNode("ColorRect")`
- JS 查找节点：`api.getNode("/root/Main")`
- 节点树操作：`NodeRef.addChild()`、`NodeRef.removeChild()`
- 属性读写：`set/get`
- 方法调用：`call`
- 资源加载：`loadResource`
- 信号连接和 JS 回调派发：`connect`、`handleSignalEvent`
- Variant 编码：`Vector2`、`Color`、`ObjectRef`

## 剩余风险

- 还没有全量 ClassDB 类型生成器。
- 还没有真实 WASM transport。
- 还没有微信开发者工具和真机验证。
- 还没有生产级对象生命周期、引用计数和资源缓存策略。

这些是商业化后续里程碑，不影响本 change 建立 API binding 基础合同。
