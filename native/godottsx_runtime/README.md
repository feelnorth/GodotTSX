# GodotTSX 原生运行时

本目录是 GodotTSX 的 GDExtension 原生运行时源码。

- `include/godottsx/`：运行时对外的后端接口。
- `core/`：运行时核心，以及引擎对象、Variant 和容器的基础设施。
- `godot/`：GDExtension 注册、`ScriptLanguage`、`ScriptInstance` 和脚本资源加载。
- `backends/v8/`、`backends/javascriptcore/`、`backends/quickjs/`：各 JS 引擎的后端。各平台使用哪个引擎，见[多平台打包说明](../../doc/zhcn/08_build_and_hotupdate.md)。
- `web/`：Web 和小游戏的 WASM 构建。
- `build/scons/`：源文件清单、各平台 SDK 解析和输出路径。
- `generated/`：生成器产出的绑定代码。
- `third_party/`：随源码分发的第三方代码。

构建命令见仓库根目录 `package.json` 中的 `build:native-runtime-*` 脚本。构建产物输出到 `godot-js-bridge-demo/addons/godottsx_runtime/bin/`，不进 Git。
