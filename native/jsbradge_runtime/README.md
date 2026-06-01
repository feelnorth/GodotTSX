# JsBradge Native Runtime

这个 GDExtension 是供编辑器、Windows、Android 和 iOS 使用的原生内嵌 JS 运行时。

依赖规则：

- `godot-cpp` 必须检出到 `native/jsbradge_runtime/godot-cpp`。
- QuickJS-ng 必须在 Task 6 之前集成到 `native/jsbradge_runtime/third_party/quickjs-ng`。
- 小游戏包体不得包含此目录中的文件。

首个支持的后端：QuickJS-ng。

商业兜底后端：NodeDevBackend，标记为 `node-dev`，绝不能标记为原生内嵌后端。
