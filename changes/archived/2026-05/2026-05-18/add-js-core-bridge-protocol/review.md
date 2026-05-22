---
feature: add-js-core-bridge-protocol
created: 2026-05-18
status: reviewed
---

# Review

## 结论

本 change 新增的 `js-core` 保持纯 TypeScript/JavaScript 边界，不引用 Node、DOM 或 Godot API。宿主访问通过 `BridgeTransport` 接口注入，业务 runtime 只产生桥接命令。

## 检查结果

- `tsconfig.json` 只编译 `js-core/**/*.ts`，运行时 lib 限制为 `ES2020`。
- `GodotBridgeHost` 只维护命令队列和传输接口，不假设微信、浏览器或 Godot API。
- `DemoRuntime` 覆盖启动、进地图和移动玩家三个动作。
- `tests/js-core-regression.mjs` 会扫描 `js-core` 源码中的 Node/DOM/Godot 禁用模式。

## 剩余风险

- 当前输出还不是微信小游戏真实工程结构，只是标准 JS core；微信 host 适配会在后续 change 中落地。
