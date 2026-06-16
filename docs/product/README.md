# JsBradge 商业 SDK 产品说明

JsBradge 是面向 Godot 商业项目的 TypeScript 运行与小游戏导出方案。产品目标是让业务代码保留在 Godot 工程和 TypeScript 源码中，微信、抖音等小游戏平台使用宿主 JSVM 执行业务包，Windows、Android、iOS、macOS 使用内嵌原生 JS Runtime。

## 支持范围

- Godot 编辑器：支持 TypeScript 脚本创建、节点挂载、Inspector 导出字段、REPL、热重载和调试面板。
- 小游戏平台：微信、抖音走 Godot WebGL direct 与宿主 JSVM，不在平台侧重写游戏业务逻辑。
- 原生平台：Windows、Android 当前以 QuickJS-ng 为默认小包运行时，V8 作为高性能和 Inspector 调试运行时，iOS、macOS 以 JavaScriptCore 为系统运行时方向。

## 发布状态规则

完整商业发布必须同时满足自动门禁、目标设备证据、发布包 manifest、性能与体积报告、Puerts/GodotJS 对比报告。`validate:commercial-final-closure` 失败时，不允许声明最终商业级完成。

