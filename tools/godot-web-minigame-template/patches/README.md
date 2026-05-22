# Godot Web 小游戏模板补丁

当前模板目标版本：Godot 4.6.2。

这个目录记录 JsBradge 针对微信小游戏运行时的 Godot Web runtime patch 边界。源码级 engine shader patch 尚未落地；当前阶段只对导出的 `index.js` 做运行时兼容补丁与诊断补丁。

已覆盖能力：

- `WXWebAssembly.instantiate` 路径化实例化。
- 禁用 Godot audio worklet 与 audio position worklet。
- 跳过浏览器 IME DOM 节点路径。
- 强制 WeChat 可接受的 WebGL probe 行为。
- 收集 Godot renderer diagnostic runtime logs。
- direct renderer 模式下关闭 `explicitSwapControl` 与 `renderViaOffscreenBackBuffer`。
- 避免 fetch abort path 在微信环境触发未处理异常。
