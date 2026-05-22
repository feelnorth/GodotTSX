---
name: scaffold-vanilla-godot-bridge-demo
status: archived
created: 2026-05-18T00:00:00.000Z
affects:
  - godot-js-bridge-demo
  - tests
flags:
  - multi_file_change
---

## 背景

总计划要求先创建一个不依赖 GodotJS/V8 的原版 Godot 示例工程骨架，作为后续 TS/JS 窄桥和 GDScript 执行器的承载目录。

## 目标

- 创建 `godot-js-bridge-demo/` 原版 Godot 工程。
- 提供最小主场景和 GDScript 主脚本。
- 放置 `BridgeRuntime.gd` 骨架，后续 change 再实现完整命令协议。
- 增加静态回归测试，确认工程没有引入 GodotJS/V8 依赖。

## 范围

**涉及：**

- Godot 工程配置。
- 最小主场景。
- GDScript 桥接运行时骨架。
- Node 静态回归脚本。

**不涉及：**

- 不实现 TS/JS 业务 bundle。
- 不实现微信小游戏 host。
- 不实现完整命令执行协议。

## 验收标准

- [ ] `godot-js-bridge-demo/project.godot` 存在，并指向主场景。
- [ ] 主场景能引用 `main_scene.gd`。
- [ ] `BridgeRuntime.gd` 提供稳定类名和占位 API。
- [ ] 回归测试确认无 GodotJS/V8 依赖。
- [ ] OSpec verify 通过。
