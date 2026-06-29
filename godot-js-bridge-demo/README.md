# Godot JS Bridge Commercial Validation Project

这是 JsBradge 的 TS-first 商业验证工程。Godot 继续负责场景、资源、渲染、物理和输入事件，游戏业务逻辑通过 TypeScript 脚本、`JsScriptComponent`、`JSGameManagerHost` 和桥接运行时进入 Godot 节点，不在小游戏侧重绘业务画面。

当前人工可复核基线覆盖 Godot 编辑器、Windows、Android、微信小游戏、抖音小游戏。编辑器与原生平台走内嵌 JS 运行时选择链路；小游戏平台使用平台自带 JS 引擎，并保持 Godot WebGL direct 渲染路径。

## 关键目录

- `project.godot`：默认运行 `res://scenes/basketball/basketball_demo.tscn`，用于编辑器和原生平台篮球验收。
- `scenes/basketball/basketball_demo.tscn`：编辑器/原生篮球商业验收场景，挂载 `JsScriptComponent` 与 `JSGameManager`。
- `scenes/basketball/basketball_demo.tscn`：编辑器、Windows、Android、微信、抖音共用的篮球商业场景，直接在 Godot 节点上挂载 TS 脚本。
- `scenes/native_script_slot/`：TypeScript 脚本挂载 Godot 节点的编辑器验收场景。
- `scripts/bridge/`：Godot 侧桥接运行时、TS host 客户端和行为宿主。
- `scripts/ts/`：可挂载到 Godot 节点的 TypeScript 脚本资源。
- `../sample-game/puerts-basketball/`：Puerts 篮球迁移后的 TS 业务 bundle。

## 商业边界

- 平台适配层不能绕过 Godot Input 直接操控游戏业务。
- 小游戏包不能包含 canvas 业务重绘、marker 或 validation fallback 作为验收结果。
- 运行时选择必须遵守 no-fallback 策略，不能静默降级后仍声明商业闭合。
- 最终全平台商业验收以 `docs/project/commercial-final-evidence-runbook.md` 和 `.generated-checks/commercial-final-acceptance/final-evidence-handoff.md` 为准；iOS/macOS 与替代原生后端的目标运行证据未闭合前，不能通知最终验收。
