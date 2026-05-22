---
feature: add-wechat-style-host-adapter
created: 2026-05-18
status: reviewed
---

# Review

## 结论

微信小游戏风格 host 已形成最小闭环：业务 runtime 通过 `GodotBridgeHost` 产生命令，host 将命令序列化为 JSON 并交给 bridge 的 `dispatchJson` 入口。测试覆盖生命周期 mock、命令数量、命令类型和禁用依赖扫描。

## 检查结果

- `wx-mock.js` 提供 `onShow/onHide/setStorageSync/getStorageSync` 和测试触发入口。
- `game.js` 不依赖 DOM，不直接访问 Godot API。
- `wechat-host-regression.mjs` 覆盖生命周期命令、demo runtime 命令和 JSON bridge 调用。
- README 与 API 概览说明了当前能力和未接真实微信/Godot Web 导出的边界。

## 剩余风险

- 真实微信开发者工具、Godot Web 模板、文件缓存、音频、分包、真机性能仍是后续平台工程，不属于本示例闭环。
