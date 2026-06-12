# Native Godot PAPI Dispatcher 商业级设计

> 日期：2026-06-11  
> 状态：已批准，按 A 后 B 执行
> 目标：按 Puerts/GodotJS 的方向，把 JsBradge 从“TS -> GD dispatcher -> Godot”的过渡实现推进到“TS -> C++/WASM dispatcher -> Godot”的高性能商业主路径。

## 1. 背景

当前 JsBradge 已经跑通微信、抖音、Godot 编辑器、Windows、Android 的商业验收基线，但核心 Godot API 分发还存在一层过渡结构：

```text
TS / JS
  -> GodotPapiRuntime / Native JS backend
  -> JsBradgeRuntime C++
  -> BridgeRuntime.gd
  -> Godot Object / ClassDB / Variant / Signal
```

这条路径能证明 TS 业务、Godot 场景、小游戏导出和原生 runtime 可行，但它不是最终高性能商业结构。Puerts 的商业性能来自静态 wrapper、native binding、低开销跨语言调用和尽量减少中转层；GodotJS 也通过 C++ ScriptLanguage/GDExtension 直接接 Godot 对象系统，而不是让 JS 再绕一层 GDScript。

因此本阶段目标不是继续扩大 GDScript dispatcher，而是将它降级为过渡/对照层，新增并逐步切换到 C++/WASM PAPI dispatcher。

## 2. 总目标

最终商业级目标：

```text
TS / JS
  -> GodotPapiRuntime / generated API / JsBehaviourHost
  -> 小游戏平台 JSVM 或原生内嵌 JS runtime
  -> NativeGodotPapiDispatcher C++ / WASM ABI
  -> Godot Object / ClassDB / MethodBind / Variant / Signal / SceneTree
```

必须满足：

- TS API、`papi.*` ABI、篮球业务 TS 结构保持稳定，迁移底层 dispatcher 不要求业务改写。
- 原生/编辑器/Windows/Android 先切 C++ dispatcher。
- 微信/抖音小游戏后切 C++/WASM dispatcher。
- GD dispatcher 只保留为 reference、兼容、诊断和 conformance 对照，不再作为最终商业主路径。
- 所有完成声明必须有自动门禁和目标平台证据；不得把“能跑”冒充为高性能商业级。

## 3. 阶段顺序

### A：原生/编辑器 C++ PAPI Dispatcher

先在现有 GDExtension 中实现 `NativeGodotPapiDispatcher`，替代 `JsBradgeRuntime::dispatch_api_call()` 当前对 `BridgeRuntime.dispatch` 的依赖。

目标链路：

```text
TS / JS
  -> QuickJS-ng / V8 / JavaScriptCore backend
  -> JsBradgeRuntime
  -> NativeGodotPapiDispatcher C++
  -> Godot Object / ClassDB / MethodBind / Variant / Signal
```

第一批必须覆盖：

- `papi.node.get`
- `papi.node.get_child`
- `papi.node.get_parent`
- `papi.node.get_tree`
- `papi.class.create`
- `papi.object.get`
- `papi.object.set`
- `papi.object.call`
- `papi.object.is_valid`
- `papi.object.release`
- `papi.resource.load`
- `papi.scene.instantiate`
- `papi.scene.change_to_file`
- `papi.scene.reload_current`
- `papi.singleton.get`

第二批覆盖：

- `papi.signal.connect`
- `papi.signal.disconnect`
- signal 参数编码
- JS callback 生命周期和异常传播

A 阶段完成标准：

- C++ dispatcher 与 GD dispatcher 同一批 conformance cases 返回结构一致。
- 原生 runtime snapshot 明确记录 `dispatcherBackend=native-cpp`。
- Windows、Android、Godot 编辑器自动门禁通过。
- `test:godot-native-runtime-soak` 输出包含 dispatcher backend，并保留 dispatch 平均耗时、峰值内存和样本数。
- GD dispatcher 仍可通过测试，但只作为 reference，不作为当前原生商业主路径。

### B：Web/小游戏 C++/WASM Dispatcher

A 稳定后，再推进微信/抖音 Web 路径，把小游戏中的 Godot API 热路径从 GD dispatcher 迁到 C++/WASM dispatcher。

目标链路：

```text
微信/抖音 JSVM
  -> GodotPapiRuntime / generated API / TS 业务
  -> Godot Web/WASM exported dispatcher
  -> NativeGodotPapiDispatcher C++ compiled to WASM
  -> Godot Object / ClassDB / MethodBind / Variant / Signal
```

B 阶段可能采用的承载方式：

- Godot Web custom template 暴露 `jsbradge_papi_dispatch`。
- GDExtension Web 可行时复用 `NativeGodotPapiDispatcher`。
- 如果 GDExtension Web 目标不可稳定闭合，则采用 engine module/Web template glue，但仍保持同一 PAPI conformance。

B 阶段完成标准：

- 微信/抖音包 manifest 明确记录 `dispatcherBackend=wasm-cpp` 或等价字段。
- 小游戏包不再依赖 `BridgeRuntime.gd` 作为 API 热路径。
- 篮球场景微信/抖音人工验收仍通过，且 TS 业务逻辑不迁入小游戏侧。
- Web conformance cases 与 A 阶段 C++ dispatcher 行为一致。
- 性能报告包含启动耗时、PAPI dispatch 平均耗时、峰值内存、FPS 或帧稳定性采样。
- 若 Web 目标受 Godot 官方能力限制，必须输出明确阻塞证据，不能回退成“GD dispatcher 也算最终商业级”。

## 4. 架构组件

### `NativeGodotPapiDispatcher`

新增 C++ 组件，职责：

- 保存 Godot handle -> `ObjectID` / `Ref<Resource>` / `Variant` 的映射。
- 解析 `papi.*` op。
- 调用 Godot `ClassDB`、`Object::get`、`Object::set`、`Object::callv`、`ResourceLoader`、`SceneTree`。
- 统一编码返回值、错误、对象引用和 Variant。
- 提供 dispatcher stats：调用次数、失败次数、平均耗时、最大耗时、活跃 handle 数。

### `NativeGodotVariantCodec`

新增 C++ Variant 编解码模块，职责：

- 与当前 TS/GD Variant 表达保持兼容。
- 覆盖 Vector2/3/4、Rect2、Color、Quaternion、Basis、Transform2D/3D、Projection、RID、Callable、Signal、Array、Dictionary、ObjectRef。
- 对无法安全还原的类型输出结构化错误，不伪造真实 Godot 对象。

### `NativeGodotObjectStore`

新增 C++ 对象生命周期模块，职责：

- 管理 handle 生成、注册、查询、释放和有效性检查。
- 区分 Object、Node、Resource、Variant handle。
- 避免释放 Godot 不归 JsBradge 所有的对象。
- 输出泄漏/悬挂引用诊断。

### `BridgeRuntime.gd`

`BridgeRuntime.gd` 只保留为 `gd-reference` 对照层，职责：

- conformance reference。
- Web/小游戏 B 阶段完成前的历史行为对照。
- 故障定位时提供差异分析入口，但不得作为运行时自动降级路径。

不得继续把新商业能力只加到 GD dispatcher 而不加到 C++ dispatcher。

## 5. 性能目标

A 阶段先建立可比较数据，不承诺立即超过 GD：

- native-cpp dispatcher 平均 PAPI dispatch 耗时必须被记录。
- 与 GD dispatcher 同机同 case 对比，报告平均耗时、p95、失败数和样本数。
- 若第一版 C++ 未明显优于 GD，也不能回退；需定位瓶颈是 MethodBind、Variant codec、handle store 还是 JS backend 调用。

B 阶段要求补齐小游戏目标性能证据：

- 微信/抖音启动耗时。
- 首帧耗时。
- PAPI dispatch 平均耗时。
- 篮球投篮交互帧稳定性。
- 内存峰值。

## 6. 测试策略

### Conformance

新增统一 conformance fixture：

```text
papi.node.get
papi.class.create
papi.object.set/get/call
papi.resource.load
papi.scene.instantiate
papi.singleton.get
papi.signal.connect/disconnect
Variant roundtrip
error shape
release/is_valid
```

同一组 fixture 必须可跑：

- GD dispatcher。
- Native C++ dispatcher。
- Web/WASM dispatcher。

### 自动门禁

新增或扩展：

- `test:native-godot-papi-dispatcher`
- `test:godot-native-papi-dispatcher`
- `test:native-godot-papi-conformance`
- `test:native-godot-papi-performance`
- `test:web-godot-papi-dispatcher`（B 阶段）
- `test:minigame-godot-papi-dispatcher`（B 阶段）

现有门禁必须继续通过：

- `test:godot-ts-commercial-dev-workflow`
- `test:wechat-minigame-package`
- `test:douyin-minigame-package`
- `test:godot-native-runtime-soak`
- `test:godot-native-runtime-stability`
- `test:commercial-final-current-state`

## 7. 风险与处理

| 风险 | 处理 |
| --- | --- |
| C++ MethodBind/Variant 行为与 GDScript 不完全一致 | 以 conformance fixture 锁定行为，差异必须明确记录并修正 |
| signal callback 生命周期复杂 | 放入 A 阶段第二批，先完成对象/属性/方法主路径 |
| Web/GDExtension 能力受 Godot 版本限制 | B 阶段必须先做能力探针和证据，不可静默回退 |
| 性能数据不如预期 | 保留 profiler/stats，继续优化 codec、handle store、批量调用 |
| 影响已验收平台 | A 阶段默认只切原生/编辑器，微信/抖音保持当前路径，B 阶段单独验收 |

## 8. 不可接受结果

- 只写文档，不实现 C++ dispatcher。
- 继续把 GD dispatcher 当完整商业最终方案。
- 只跑篮球示例，不跑 PAPI conformance。
- 只在 Windows 通过，却声称 Android/微信/抖音闭合。
- 性能报告没有真实命令输出或目标平台证据。
- 为了通过测试保留隐藏降级链路，导致实际运行仍走 GD dispatcher。

## 9. 执行决定

已按用户确认进入执行，边界固定如下：

1. A 阶段先覆盖对象、属性、方法、资源、场景和 singleton；signal 放第二批。
2. B 阶段先做 Web 能力探针，再根据真实证据选择 GDExtension Web、custom template 或 engine module。
3. A 阶段完成后，Windows、Android 和 Godot 编辑器默认 dispatcher 必须切到 `native-cpp`；`gd-reference` 只用于对照、诊断和一致性验证，不允许作为自动运行路径。
