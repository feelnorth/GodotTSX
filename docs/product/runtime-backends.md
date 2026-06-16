# JsBradge Runtime 后端

## QuickJS-ng

QuickJS-ng 是原生平台默认小包运行时，适合常规商业项目的编辑器、Windows、Android 构建。该后端必须经过 no-fallback 选择、启动日志、TS dispatch smoke 和 Godot PAPI dispatch smoke 证据验证。

## V8

V8 是可选高性能运行时，用于需要更强 JIT 性能、V8 Inspector 或更完整浏览器式调试链路的商业项目。Android V8 包体更大，发布时必须以独立变体和目标设备证据证明。

## JavaScriptCore

JavaScriptCore 是 iOS、macOS 方向的系统运行时。它不应把第三方 V8 动态库打入 Apple 包，而是通过系统 JSC 与 JsBradge 原生后端适配。

## 小游戏宿主 JSVM

微信和抖音小游戏不携带 QuickJS-ng、V8、JavaScriptCore 原生库。小游戏侧使用平台宿主 JSVM，并通过 Web/WASM C++ dispatcher 进入 Godot WebGL direct。

