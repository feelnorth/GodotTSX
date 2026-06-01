# JsBradge Native Runtime

这个 GDExtension 是供 Godot 编辑器、Windows、Android 和 iOS 使用的原生内嵌 JS 运行时。

当前首个原生后端固定为 QuickJS-ng，对外运行时标识为：

- `backend.kind = "native-embedded"`
- `backend.engine = "quickjs-ng"`

依赖规则：

- `godot-cpp` 只作为本地构建依赖，放在 `native/jsbradge_runtime/godot-cpp`，不提交进仓库。
- QuickJS-ng 源码放在 `native/jsbradge_runtime/third_party/quickjs-ng`，随仓库提交，确保原生 runtime 可复现构建。
- 小游戏包体不得包含本目录内的原生 JS 引擎文件；微信/抖音继续使用宿主 JS VM。

Windows 本地构建会输出到 Godot addon 目录：

- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll`
- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll`

NodeDevBackend 只是编辑器开发期兜底后端，标记为 `node-dev`，不能伪装成原生内嵌后端。
