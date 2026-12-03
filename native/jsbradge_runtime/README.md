# JsBradge Native Runtime

本目录承载 JsBradge 的原生 GDExtension Runtime。当前唯一活动目标是 Windows V8；阶段状态、架构和完成边界只以 `../../docs/project/windows-v8-runtime-status.md` 为准。

## 当前 Windows V8 源码边界

- `include/jsbradge/`：公共 Runtime backend contract。
- `core/`：Runtime、Engine Typed Host/Object Host 客户端、stable record 相关公共状态与 Variant/容器基础设施。
- `godot/`：GDExtension 注册、`ScriptLanguage`、`ScriptInstance` 与脚本资源加载。
- `backends/v8/`：当前 Windows V8 backend、typed bindings 和对象 arena。
- `build/scons/`：Windows V8 源文件清单、V8 SDK 解析和隔离输出路径。

`backends/quickjs/`、`backends/javascriptcore/`、`web/` 以及 Android/小游戏相关产物是此前成果的冻结输入，不属于当前构建、测试或验收闭包。Windows 全面冻结前不得在这些目录继续实现、构建或宣称平台闭合。

对象生命周期只允许 Engine-resident Object Host、session-token instance binding 与 Runtime stable record；本目录不得加入第二套 identity/lifetime backend、路线选择参数或业务 fallback。

Windows V8 构建产物输出到：

- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8/jsbradge_runtime.dll`
- `godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release-v8-test-probes/jsbradge_runtime.dll`

release 与 test-probes 必须来自同一实现；test-probes 只允许增加测试探针。
