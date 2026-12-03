# JsBradge Windows V8 验证工程

本 Godot 工程当前只用于 Windows V8 的 TypeScript ScriptLanguage、通用 Godot API、对象生命周期、稳定性和正式性能宿主验证。阶段状态与完成边界只以 `../docs/project/windows-v8-runtime-status.md` 为准。

## 当前活动范围

- `addons/jsbradge_runtime/`：Windows V8 Runtime 与编辑器插件入口。
- `scenes/native_script_slot/`：TypeScript Script 资源直接挂载节点的验证场景。
- `scripts/ts/`：ScriptLanguage 使用的 TypeScript 脚本资源。
- `tests/`：Windows V8 正确性、生命周期、reload、长会话与共同宿主 fixture。

篮球、Android、Web、微信和抖音相关场景、资源与产物是以后一次性同步所需的冻结成果，不属于当前构建、测试或验收入口。Windows 全面冻结前不得继续跨端实现或把这些已有文件表述为当前已验证范围。

## 固定边界

- 不使用 GDScript 业务 fallback、JSON/PAPI 分发或平台侧业务重绘。
- 不迁移 GodotJS；GodotJS 只作为源码和正式性能对照。
- 不按单 API 特调；性能只由唯一 canonical 入口按生命周期 family 和组合负载判断。
- 当前工作树不是发布树，不能宣称 Windows 已冻结或框架已达到完整商业级。
