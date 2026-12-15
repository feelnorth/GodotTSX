# GodotTSX 验证工程

本目录是仓库自带的 Godot 4.6.2 工程，用于验证运行时、编辑器插件和导出流程，也是自动化测试使用的工程。

- `addons/godottsx_runtime/`：GodotTSX 运行时插件。各平台的原生运行库不进 Git，用 `npm run download:runtime-binaries` 下载，或从源码编译。
- `addons/godottsx_editor/`：编辑器插件。
- `scenes/`、`scripts/`：验证用的场景和 TypeScript 脚本。
- `tests/`：自动化测试使用的 Godot 场景和脚本。

上手示例见 [Squash the Creeps](../sample-game/squash-the-creeps-3d/README.md)，使用说明见 [文档目录](../doc/README.md)。
