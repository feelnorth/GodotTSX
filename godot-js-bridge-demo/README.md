# Godot JS Bridge Demo

这是一个原版 Godot / GDScript 示例工程，用于承载微信小游戏 JS 窄桥验证。

本工程不使用 Godot 的 JS 脚本语言插件或 TypeScript 脚本语言插件。后续 JS/TS 业务代码会运行在小游戏宿主 JS VM 中，通过命令协议驱动这里的 GDScript 桥接层。

## 目录

- `project.godot`：原版 Godot 工程配置。
- `scenes/main.tscn`：最小主场景。
- `scripts/main_scene.gd`：主场景脚本。
- `scripts/bridge/bridge_runtime.gd`：Godot 侧桥接运行时骨架。

## 当前阶段

当前只提供工程骨架和桥接 API 占位。完整协议执行会在后续 OSpec change 中实现。
