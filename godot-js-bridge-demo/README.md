# Godot JS Bridge Demo

这是一个原版 Godot / GDScript 示例工程，用于承载微信小游戏 JS 窄桥验证。

本工程不使用 Godot 的 JS 脚本语言插件或 TypeScript 脚本语言插件。后续 JS/TS 业务代码会运行在小游戏宿主 JS VM 中，通过命令协议驱动这里的 GDScript 桥接层。

## 目录

- `project.godot`：原版 Godot 工程配置。
- `scenes/main.tscn`：最小主场景。
- `scripts/main_scene.gd`：主场景脚本。
- `scripts/bridge/bridge_runtime.gd`：Godot 侧桥接运行时骨架。

## 当前阶段

当前工程已经承载 Puerts-style Godot bridge、Basketball 3D 验收场景和微信小游戏导出验证。后续协议、平台扩展和渲染能力继续通过 Superpowers 规格与实施计划推进。
