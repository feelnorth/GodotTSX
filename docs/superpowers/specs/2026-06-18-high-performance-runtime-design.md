# JsBradge 高性能运行时商业化设计规格

## 1. 背景

当前 JsBradge 已经完成 Godot 编辑器、Windows、Android、微信小游戏、抖音小游戏的商业链路验收，但现有 Godot API 调用主路径仍然以 PAPI 为基础：JS 侧通过字符串 `op`、`Dictionary`/JSON-like payload、`ObjectRef.call/get/set` 进入 C++ dispatcher，最终大量路径仍依赖 `Object::callv`、`Dictionary` 参数编解码和 `__godotType` 结构体包装。

这条路径适合作为“正确性和跨平台闭合”的第一阶段，但不能作为最终高性能商业方案。原因很明确：

- 字符串 `op` 分发会引入运行时查表、分支和错误延迟发现。
- `Dictionary`/Array/JSON-like payload 会造成频繁装箱、拷贝和 GC 压力。
- `Object::callv` 是通用反射调用路径，不是 Godot 侧可达到的最高性能调用方式。
- 小游戏平台目前虽已进入 Godot WebGL/WASM，不重写游戏业务，但桥接 ABI 仍应从字符串 PAPI 升级为 typed ABI。
- 当前性能报告只能证明 JsBradge 自身 PAPI 基线，不能声明达到或超过 Puerts/GodotJS。

本规格定义新的最终商业目标：用 **方案 C：GodotJS 对象模型 + Puerts StaticWrapper 生成式绑定 + 小游戏 Typed ABI** 重构热路径。

## 2. 对标依据

### 2.1 Puerts

Puerts 的高性能方向不是“JS 直接随意反射宿主对象”，而是：

- 通过 StaticWrapper/FastBinding 预生成宿主 API 包装函数，运行时避免反射。
- 通过 filter/BindingMode 控制暴露面，未授权 API 不生成、不暴露。
- 通过 native object 包装能力在 JS 对象与宿主对象之间建立可追踪映射。
- 对可 blittable 的值类型减少结构体传递带来的 GC 和拷贝成本。
- 在 V8 后端中使用可加速的函数注册路径。

对应到 Godot，JsBradge 不应继续把热路径建立在字符串 PAPI 上，而应为 Godot API 生成 typed wrapper。

### 2.2 GodotJS

GodotJS 的关键价值在于它不是用 JS 调 GDScript 间接访问引擎，而是在原生层建立 JS 对象与 Godot 对象/值类型的绑定关系：

- JS 对象内部持有 Godot Object 或 Variant value type 的 native handle。
- 对象生命周期通过 Godot ObjectID、引用计数和 JS GC finalizer 协调。
- Godot 方法调用进入 `MethodBind`/`call`，内建值类型可走 `PTRBuiltInMethod`、`PTRGetter`、`PTRSetter` 等更快路径。
- ScriptLanguage 让 TS/JS 脚本挂载到 Godot 节点，Godot 生命周期回调进入 JS。

对应到 JsBradge，新方案必须吸收 GodotJS 的对象模型和 ScriptLanguage 深度集成，但不简单复刻 GodotJS：JsBradge 还必须保留微信/抖音小游戏作为一等发布目标。

## 3. 设计目标

1. 原生平台和编辑器侧使用内嵌 JS 引擎，JS 对象直接持有 Godot native object/value handle。
2. Godot API 通过生成器生成 typed C++ binding、TypeScript 声明和小游戏 typed ABI 元数据。
3. 热路径禁止字符串 `papi.object.call/get/set`、`Dictionary` payload 和 `Object::callv` 作为商业调用路径。
4. 值类型优先使用 native-backed object/buffer，并通过 typed getter/setter/builtin-method 调用，避免 `{ x, y, z, __godotType }` 反复装箱。
5. 小游戏侧使用 `classId/methodId/propertyId + typed arg slots/buffer + numeric object handle`，不把平台 SDK 写成游戏业务逻辑。
6. 保持现有 TS 脚本挂载 Godot 节点、编辑器开发、source map、调试、Windows/Android V8 可选后端、微信/抖音 WebGL direct 的商业链路。
7. 建立可复跑的性能门禁：同仓库内至少覆盖 PAPI 基线对比、typed binding 回归、GodotJS 参考基准或等价基准、小游戏 typed ABI 基准。

## 4. 非目标

- 本阶段不把 Node.js 后端纳入目标。
- 本阶段不把 GodotJS Worker/异步模块作为商业验收项。
- iOS/macOS 可以保留设计兼容位，但不作为当前人工验收阻塞项。
- 不把 PAPI 作为 fallback、兼容层或商业热路径保留。迁移过程中如需对照，只允许存在于临时测试分支或历史提交中，最终商业包和默认构建不得包含 PAPI 入口。

## 5. 总体架构

```mermaid
flowchart LR
  TS["TypeScript 业务代码"] --> Facade["生成的 TS Facade / d.ts"]
  Facade --> NativeBinding["生成的 Native Typed Binding"]
  NativeBinding --> ObjectModel["GodotJS 风格对象/值类型模型"]
  ObjectModel --> GodotCpp["Godot C++ / GDExtension / MethodBind / ptrcall"]

  TS --> MiniFacade["小游戏生成 Facade"]
  MiniFacade --> TypedABI["小游戏 Typed ABI"]
  TypedABI --> WasmBridge["Godot Web/WASM Typed Bridge"]
  WasmBridge --> GodotCpp

  GodotCpp --> ScriptLanguage["JsBradge ScriptLanguage"]
  ScriptLanguage --> TS
```

核心结论：

- 原生平台走“JS engine C API -> generated typed C++ thunk -> Godot native API”。
- 小游戏平台走“宿主 JSVM -> generated typed ABI -> Godot Web/WASM typed bridge -> Godot native API”。
- Godot 生命周期回调走“ScriptLanguage/ScriptInstance -> JS method”，不绕到 GDScript，不走 PAPI。

## 6. Native Object 与 Value Type 模型

### 6.1 Godot Object

每个暴露到 JS 的 Godot Object 使用一个 `JsGodotObjectHandle` 表示：

- `object_id`：Godot ObjectID，用于判定对象是否仍有效。
- `class_id`：生成器分配的稳定 class id。
- `native_ptr`：当前有效时的 Godot Object 指针。
- `ownership`：Godot-owned、JS-owned、RefCounted、weak-only。
- `generation`：防止旧 handle 复用导致误调用。

JS 侧对象不再只是 `{ __godotType: "ObjectRef", handle: string }`，而是：

- V8：通过 internal field 保存 handle 指针或 handle id。
- QuickJS：通过 JS class opaque pointer 保存 handle。
- JavaScriptCore：通过 private data 保存 handle。
- 小游戏：通过 numeric object handle 映射到 WASM object table。

对象失效时，所有 typed call 必须返回明确错误：`JSB_OBJECT_DISPOSED`、`JSB_TYPE_MISMATCH` 或 `JSB_METHOD_NOT_BOUND`，不能静默回退 PAPI。

### 6.2 Godot Value Type

Vector2、Vector3、Color、Transform3D、Basis、Quaternion 等值类型使用 native-backed value object：

- 原生 JS 引擎中，JS object 持有一块 native value storage。
- getter/setter 使用生成的 typed accessor 或 Godot ptr getter/setter。
- 数学方法使用生成的 builtin method thunk。
- JS 侧只在序列化、日志、跨线程或小游戏 typed buffer 边界时转换为普通对象。

小游戏中值类型以 typed buffer 传递：

- `Float32Array`/`Float64Array` 存储数值分量。
- `Uint32Array` 存储 type tag、handle id、method id、argc。
- 每帧复用 buffer pool，禁止热路径频繁分配临时对象。

## 7. 生成式 Binding

### 7.1 输入源

生成器以 Godot API dump/GDExtension API JSON/ClassDB 反射信息为输入，并读取项目白名单配置：

- 暴露类：Node、Node3D、RigidBody3D、Camera3D、ResourceLoader、PackedScene、Input、SceneTree 等。
- 暴露方法：由篮球样例、默认场景、商业 TS API 面和后续项目配置驱动。
- 暴露属性：transform、position、rotation、visible、physics 相关属性等。
- 暴露信号：按配置生成 typed connect/disconnect 和 callback trampoline。

默认策略是 fail-closed：没有进入白名单的类、方法、属性不生成、不暴露。

### 7.2 输出物

生成器输出以下文件：

- C++ class id / method id / property id 枚举。
- C++ constructor/method/getter/setter typed thunk。
- C++ registration table，用于 V8/QuickJS/JSC 注册 native callback。
- TypeScript `d.ts` 与 runtime facade。
- 小游戏 typed ABI manifest。
- API 覆盖报告和差异报告。

### 7.3 调用路径

生成后的 JS 调用应形如：

```ts
const ball = scene.getNode("Ball") as RigidBody3D;
ball.applyCentralImpulse(new Vector3(0, 7.5, -12));
```

原生侧不再解析 `"papi.object.call"`，而是进入已注册的 `RigidBody3D_applyCentralImpulse` thunk：

1. 从 JS `this` 读取 native object handle。
2. 校验 class id、对象有效性、参数个数和参数类型。
3. 将 JS 参数直接转换到 native stack slot。
4. 调用 Godot MethodBind ptrcall 或等价 typed API。
5. 将返回值按类型直接写回 JS。

如果某个 Godot API 无法通过 ptrcall 暴露，必须在生成报告中标记为 `unsupported` 或生成专用 typed thunk；不能退回 `callv` 作为默认商业路径。

## 8. ScriptLanguage 与 TS 脚本挂载

现有 TS 脚本挂载能力需要从 lifecycle `Dictionary` dispatch 升级为 typed lifecycle：

- Godot `ScriptInstance::callp`/notification 进入 JS method table。
- `_ready`、`_process`、`_physics_process`、`_input` 等生命周期使用 method id 或 interned symbol，避免每帧字符串分发。
- TS 脚本实例持有对应 Godot owner handle。
- TS `export` 属性生成 Godot Inspector metadata，并走 typed getter/setter。
- 调试仍保留 source map、断点、调用栈和变量查看，但调试路径不得污染 release 热路径。

编辑器里新建、挂载、运行 TS 脚本仍然是商业必需能力；区别是脚本与 Godot API 的交互改为生成式 typed binding。

## 9. 小游戏 Typed ABI

微信/抖音小游戏侧不运行内嵌 V8/QuickJS，而使用平台宿主 JSVM。该限制不改变目标：业务 TS 仍然是 Godot 游戏业务，小游戏侧 SDK 只做桥接。

小游戏 typed ABI 设计：

- `classId`：生成器稳定分配。
- `methodId` / `propertyId`：生成器稳定分配。
- `objectHandle`：WASM object table 中的 numeric handle。
- `typeTags`：参数和返回值类型表。
- `argBuffer`：数值、布尔、枚举、handle、字符串索引等 packed 参数区。
- `stringTable`：短周期字符串池，按调用批次释放。
- `returnBuffer`：返回值 packed 区。

平台 facade 只负责把 TS API 调用编码成 typed ABI，并把返回值还原为 TS 对象。篮球、业务规则、投篮逻辑、场景控制不允许写入微信/抖音 host SDK。

## 10. PAPI 移除策略

最终商业版本中：

- `papi.object.call/get/set` 不得出现在业务 runtime bundle、小游戏 SDK、原生 release runtime 的热路径。
- `NativeGodotPapiDispatcher` 不得作为 fallback 注册到默认 runtime。
- 构建脚本不得在 typed binding 缺失时自动退回 PAPI。
- 自动门禁必须扫描构建产物和源码入口，发现 PAPI 商业入口即失败。

迁移期间允许保留最小对照测试，但必须满足：

- 只用于迁移基准和差异验证。
- 不打进默认商业包。
- 不在文档中表述为 fallback。
- typed binding 验收通过后删除或移入非构建归档。

## 11. 性能目标与门禁

性能目标按“先证明，再声明”执行。

### 11.1 必须新增的 benchmark

- `native-typed-binding-performance`：Windows/Android，覆盖 method call、property get/set、Vector3 构造、Vector3 getter/setter、信号 callback。
- `native-papi-vs-typed-performance`：同设备同场景对比现有 PAPI 基线与 typed binding。
- `godotjs-reference-performance`：在可构建 GodotJS 参考环境时跑等价 API 调用基准；不可构建时必须记录原因，并使用等价 Godot MethodBind/ptrcall 基准作为替代。
- `minigame-typed-abi-performance`：微信/抖音宿主 JSVM + Godot Web/WASM，覆盖 typed method、typed property、value type buffer、批量调用。
- `scriptlanguage-lifecycle-performance`：对 `_process`、`_physics_process`、`_input` 高频生命周期做每帧开销采样。

### 11.2 通过标准

第一阶段通过标准：

- typed binding 在所有同类微基准中必须显著快于当前 PAPI；若低于 2 倍提升，需要记录原因并继续优化，不能进入最终验收。
- 对 GodotJS 等价路径，typed binding 目标是达到同量级：核心 method/property/value type 调用耗时不高于 GodotJS 参考路径的 1.2 倍。
- 对值类型 getter/setter，目标是达到或优于 GodotJS 通用反射路径；若 GodotJS 已使用 PTRGetter/PTRSetter，则至少不得显著落后。
- 小游戏 typed ABI 必须快于 web-wasm-cpp PAPI 基线，并证明微信/抖音两端都不是旧 PAPI 路径。
- benchmark 报告必须包含设备、平台、JS 后端、构建类型、样本数、均值、P95、最大值、内存峰值。

第二阶段优化目标：

- V8 后端为稳定单态 API 增加 V8 Fast API / CFunction 可选优化。
- QuickJS/JSC 后端保持 direct native callback，不要求实现 V8 专属 fast path。
- 对常用 Vector/Transform 类型引入 buffer reuse 和对象池，降低 GC 峰值。

## 12. 正确性与商业验收门禁

新方案完成后必须重新验证：

- Godot 编辑器：TS 脚本创建、挂载、Inspector 属性、运行、调试、source map。
- Windows：QuickJS 默认包、V8 高性能包。
- Android：QuickJS 默认包、V8 高性能包。
- 微信小游戏：篮球场景、默认场景、点击输入、渲染、启动日志、typed ABI 证据。
- 抖音小游戏：篮球场景、默认场景、点击输入、渲染、启动日志、typed ABI 证据。
- API 生成：白名单、差异报告、类型声明、小游戏 manifest 与 C++ binding id 一致。
- 包体积：QuickJS 小包和 V8 高性能包分别记录，不混淆结论。
- 回归防线：源码和构建产物扫描确认 PAPI 不在商业路径。

## 13. 风险与处理

| 风险 | 处理方式 |
| --- | --- |
| GDExtension 可访问的 ptrcall 能力受 Godot 版本限制 | 先用当前 Godot 版本 API 验证 MethodBind/ptrcall 可用性；不可用的 API 生成专用 typed thunk 或标记 unsupported，不回退 PAPI |
| Godot API 面过大导致一次生成不可控 | 使用 fail-closed 白名单，先覆盖商业样例和核心引擎 API，再扩展 |
| V8/QuickJS/JSC callback API 差异较大 | binding generator 输出引擎无关元数据，后端各自实现注册适配层 |
| 小游戏平台 typed buffer 能力差异 | 以普通 ArrayBuffer/TypedArray 为基线，不依赖 SharedArrayBuffer |
| 删除 PAPI 影响已有测试 | 先新增 typed 等价测试，再删除商业入口；旧测试改为历史基准或迁移测试 |
| 性能未达到 GodotJS | 不允许标记最终商业完成；必须保留 benchmark 证据和优化任务 |

## 14. 实施阶段边界

本规格不直接进入实现。后续实现计划应拆为以下阶段：

1. 生成器与 API 白名单：建立 class/method/property id、C++/TS/小游戏 manifest 输出和差异报告。
2. Native object/value model：实现 JS 对象持有 native handle、值类型 native storage、生命周期与错误模型。
3. 原生 typed binding：Windows QuickJS/V8 先闭合，覆盖篮球和核心 TS API。
4. ScriptLanguage typed lifecycle：替换 lifecycle Dictionary dispatch，保持编辑器挂载和调试能力。
5. 小游戏 typed ABI：微信/抖音共用 manifest 与 typed buffer bridge，移除小游戏 PAPI 热路径。
6. Android V8/QuickJS 闭合：重新构建 APK 并跑 runtimeBackend/typedBinding 证据。
7. PAPI 商业入口删除：源码、构建产物、文档统一清理。
8. 性能与商业验收：跑 PAPI 对比、GodotJS 对标、小游戏 typed ABI、四平台人工验收。

## 15. 审阅结论

方案 C 是当前项目进入高性能商业级的正确路线：

- 它吸收 GodotJS 的对象模型，解决 JS 与 Godot native object/value 的直接绑定问题。
- 它吸收 Puerts 的 StaticWrapper/FastBinding 思路，解决运行时反射和字符串分发问题。
- 它保留 JsBradge 已完成的微信/抖音小游戏商业链路，并把小游戏桥接升级为 typed ABI。
- 它明确删除 PAPI fallback，避免继续用 demo 性质路径通过临时验收。

该规格通过审阅后，下一步才能进入 Superpowers `writing-plans`，把上述阶段拆成可执行任务和验收门禁。
