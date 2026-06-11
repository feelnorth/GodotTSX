# JsBradge Native Runtime

这个 GDExtension 供 Godot 编辑器、Windows、Android，以及后续 iOS/macOS 原生目标使用。native 代码按 Puerts-like 结构分层：

- `include/jsbradge/`：公共 runtime backend contract。
- `core/`：backend registry、bridge dispatch、启动诊断、bundle 安装和公共运行时聚合。
- `godot/`：GDExtension 注册、`ScriptLanguage`、`ScriptInstance`、脚本资源加载和保存。
- `backends/quickjs/`：QuickJS-ng 运行时后端。
- `backends/v8/`：V8/wee8 运行时后端。
- `backends/javascriptcore/`：JavaScriptCore 运行时后端。
- `build/scons/`：SCons 源文件清单、V8 SDK 解析和输出路径。
- `third_party/quickjs-ng/`：随仓库提交的 QuickJS-ng 源码。

运行时标识：

- `backend.kind = "native-embedded"`
- 默认 `backend.engine = "quickjs-ng"`

依赖规则：

- `godot-cpp` 只作为本地构建依赖，放在 `.tools/godot-cpp`，不提交进仓库。
- QuickJS-ng 源码放在 `native/jsbradge_runtime/third_party/quickjs-ng`，随仓库提交，确保原生 runtime 可复现构建。
- Windows/Android 普通商业包默认使用 QuickJS-ng；V8 是可选 target-evidence 后端，当前 Windows/Android V8 evidence 已闭合。
- JavaScriptCore 后端依赖 iOS/macOS 目标运行证据，当前仍不能声明 Apple 平台最终闭合。
- 小游戏包体不得包含本目录内的原生 JS 引擎 artifact；微信/抖音继续使用宿主 JS VM。

Windows 本地构建会输出到 Godot addon 目录：

- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll`
- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll`

Android 本地构建会输出：

- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so`

NodeDevBackend 只是编辑器开发期诊断后端，标记为 `node-dev`，不能伪装成原生内嵌商业后端。
