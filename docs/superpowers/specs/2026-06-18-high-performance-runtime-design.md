# JsBradge 高性能运行时商业化设计规格

## 1. 背景

当前 JsBradge 已完成微信、抖音、Windows、Android、Godot 编辑器等主要链路的阶段性商业验证，但早期 Godot API 调用路径以 PAPI 字符串分发为基础：TS 侧构造 `op` 字符串和 Dictionary/JSON-like payload，C++ 或 GDScript 侧再通过通用 dispatcher 进入 Godot。

这条路径适合做早期语义闭合和迁移基线，但不适合作为最终高性能商业热路径。最终目标必须改为生成式 typed binding，并以真实目标证据和性能报告闭合。

## 2. 方案 C

最终采用方案 C：结合 Puerts StaticWrapper/FastBinding 思路和 GodotJS native object/value model。

- Puerts 提供的关键参考是生成式绑定、白名单暴露、预注册 native callback、减少运行时反射和字符串分发。
- GodotJS 提供的关键参考是 JS 对象直接持有 Godot object/value native handle，并由 ScriptLanguage/ScriptInstance 进入 JS 生命周期。
- JsBradge 需要在此基础上保留微信/抖音小游戏作为一等发布目标，小游戏走宿主 JSVM 和 `web-wasm-typed-abi`，不嵌入 V8/QuickJS/JSC。

## 3. 商业热路径

原生和编辑器热路径定义为：

```text
TypeScript 业务代码
-> 内嵌 JS Runtime native callback
-> JsBradgeTypedValue 连续参数数组
-> JsBradgeTypedBindingRegistry
-> Godot MethodBind/ptrcall
```

小游戏热路径定义为：

```text
TypeScript 业务代码
-> 微信/抖音宿主 JSVM
-> web-wasm-typed-abi
-> Godot WebGL direct
```

PAPI 不属于商业热路径。`papi.object.call/get/set`、`jsbradge-papi-dispatch-v1`、`NativeGodotPapiDispatcher`、`Object::callv` 只能作为历史基线、迁移对照或归档参考，不能作为默认构建、fallback 或最终验收路径。

## 4. 生成式 Binding

生成器读取 Godot API dump 和 fail-closed 白名单，输出以下产物：

- TypeScript class/method/property id。
- TypeScript typed facade 和 d.ts。
- C++ class/method/property id。
- C++ generated typed thunk。
- 小游戏 typed ABI manifest。
- API 覆盖报告和差异报告。

白名单默认 fail-closed：没有进入配置的类、方法、属性不生成、不暴露、不静默回退。

## 5. Native object/value model

JS 侧对象必须直接持有 Godot native handle。

- V8 使用 internal field 或等价机制保存 handle。
- QuickJS 使用 JS class opaque data 保存 handle。
- JavaScriptCore 使用 private data 保存 handle。
- 小游戏使用 numeric object handle 映射到 WASM object table。

对象失效时必须返回明确错误，例如 `JSB_OBJECT_DISPOSED`、`JSB_TYPE_MISMATCH`、`JSB_METHOD_NOT_BOUND`，不能回退到 PAPI。

值类型优先走 native-backed value 或 typed buffer。`Vector3` 等热路径参数不应反复装箱成 `{ x, y, z, __godotType }` 后再走 Variant 解码。

## 6. ScriptLanguage 与 TS 脚本挂载

TS 脚本挂载到 Godot 节点后，生命周期应走 typed lifecycle dispatch。

- `_ready`、`_process`、`_physics_process`、`_input` 使用 method id 或 interned symbol。
- Godot ScriptInstance 负责进入 JS runtime，不绕回 GDScript。
- Inspector export、source map、调试面板和错误诊断必须继续可用。
- 调试路径不得污染 release 热路径。

## 7. 小游戏 typed ABI

微信/抖音侧不写游戏业务逻辑，只做宿主平台适配、资源路径、生命周期、输入转发和 typed ABI 编解码。

typed ABI 必须包含：

- `classId`
- `methodId`
- `propertyId`
- `objectHandle`
- typed arg slots
- typed return buffer
- string table
- buffer pool

微信和抖音 runtime evidence 必须证明 `dispatcherBackend=web-wasm-typed-abi` 和 `typed-abi-smoke-passed`。

## 8. 性能目标

性能声明必须先有证据。

- `native-typed-binding` 必须快于当前 PAPI baseline。
- GodotJS 对标 ratio 应达到同量级，当前门禁允许使用等价 MethodBind/ptrcall 基准作为替代参考。
- 小游戏 `web-wasm-typed-abi` 必须快于旧 web-wasm-cpp PAPI baseline。
- fixture 样本不能用于对外声明超过 Puerts 或 GodotJS，只能证明门禁格式和本项目基线趋势。

## 9. 当前闭合状态

已闭合：

- 生成式 typed binding 门禁。
- native typed object/value model 静态门禁。
- QuickJS/V8/JSC typed callback 接入门禁。
- ScriptLanguage typed lifecycle 门禁。
- 微信/抖音 `web-wasm-typed-abi` 门禁。
- Windows V8 target evidence。

未闭合：

- Android V8 target evidence。当前严格门禁 `npm.cmd run validate:native-v8-target-evidence-closed` 仍因 Android 证据缺失失败。

不纳入本轮阻断：

- iOS/macOS 目标机证据。
- Apple JavaScriptCore 目标运行证据。

## 10. 完成定义

只有以下条件同时满足，才允许通知当前范围最终验收：

- `npm.cmd run test:high-performance-runtime-commercial` 通过。
- `npm.cmd run test:commercial-high-performance-path-gates` 通过。
- `npm.cmd run validate:native-v8-target-evidence-closed` 通过。
- 最终报告中 `finalFullPlatformCommercialClosed=true` 且 `finalBlockers=[]`。

Android V8 target evidence 已闭合后，仍必须以完整复验结果为准：Puerts/GodotJS 对比报告需显示 `closed=true`、`finalClaimAllowed=true`，最终商业报告需显示 `finalFullPlatformCommercialClosed=true`、`finalBlockers=[]`。当前范围不包含 iOS/macOS，Apple JSC 与 Apple 目标平台证据作为后续扩展项记录，不阻断本轮 Windows/Android/微信/抖音范围的最终商业闭合。
