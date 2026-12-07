# Basketball GodotJS / GodotTSX 对照项目

这两个目录是同一篮球场景、同一资产和同一输入合同下的可打开项目副本。它们来自已封存的 `20261118-basketball-cfc14540` 对照批次。原始验证目录仍保留在 `artifacts/windows-v8-project-trial`。

## 项目位置

- GodotJS 项目目录 `godotjs`
- GodotTSX 项目目录 `godottsx`

两个项目的入口都是 `scenes/basketball/basketball_demo.tscn`。

GodotJS 场景使用 `.godot/GodotJS/__court_game/CourtManager.js`。运行它需要对应的 GodotJS 编辑器或运行时。

GodotTSX 场景使用 `scripts/ts/BasketballGameManager.ts`，并加载 `addons/godottsx_runtime/runtime.gdextension`。它使用公开 GDExtension，不需要修改官方 Godot 引擎。

## 对照证据

篮球分段对照记录位于 `../../docs/project/godottsx-windows-v8-script-instance-transport-2026-11-20.md`。本目录用于后续 AI 和人工直接定位、打开和复核项目，不代表在复制后重新执行了性能测试。

## 来源

- GodotJS 原始副本 `artifacts/windows-v8-project-trial/20261118-basketball-godotjs-control/projects-YjlMq5/GodotJS`
- GodotTSX 原始副本 `artifacts/windows-v8-project-trial/20261118-basketball-godotjs-control/projects-YjlMq5/GodotTSX-B`
- GodotTSX DLL 基线 `cfc1454051fbbef917a313d30903418e1f003a1ec4b1d22549db20ab18fd1c4e`
