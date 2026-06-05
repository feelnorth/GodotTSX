---
name: api-overview
title: "JsBradge API 概览"
tags: ["project", "api", "overview"]
---

# API 概览

## Puerts-style JS API

- `createGodotPapiRuntime(createGodotApiClient(host))`：创建商业桥接运行时，业务层只走 `papi.*` ABI。
- `GodotPapiRuntime.getNode(path)`：按 NodePath 获取对象代理。
- `GodotPapiRuntime.createObject(className)`：通过 `papi.class.create` 创建 Godot 对象。
- `GodotPapiRuntime.loadResource(path, typeHint)`：通过 `papi.resource.load` 加载资源。
- `GodotPapiObjectProxy.setProperty/getProperty/callMethod/release/isValid()`：统一对象属性、方法、生命周期和有效性接口。
- `GodotPapiObjectProxy.signal(name).connect(callback)`：连接 Godot 信号并返回 `GodotPapiSignalConnection`。
- `GodotPapiRuntime.getSingleton()` / `instantiateScene()` / `changeSceneToFile()`：单例、场景实例化和切场景能力。
- `GodotApiClient` 只作为 host transport 与 callback 表的底层封装；商业 API 不直接暴露旧 `node.* / object.* / signal.*` 链路。

## 生成 API

- `tools/generate-godot-api/generate-godot-api.cjs`：从 Godot `extension_api.json` 风格数据生成 TypeScript API。
- `GeneratedGodotApi`：生成类入口，提供 `createLabel()`、`createButton()`、`createColorRect()`、`loadTexture2D(path)` 等工厂方法。
- `GODOT_GENERATED_CLASS_REGISTRY`：Godot 类名到生成 API 类的注册表。
- `GODOT_GENERATED_PAPI_CLASS_DEFINITIONS`：生成器输出的 ClassRegister 数据，启动时注册到 `GodotPapiRuntime`。
- `GODOT_GENERATED_SINGLETONS`：单例名到 Godot 类型的注册表。
- `registerGeneratedGodotClasses(runtime)`：把生成类定义注册到 Puerts-style runtime。
- `wrapGeneratedPapiObject()`：把 PAPI 对象代理包装为对应生成 API 类。
- 生成类会展开 Godot 继承链，例如 `ColorRectApi` 同时拥有 `ColorRect.color`、`Control.size`、`Control.gui_input` 和 `Node.ready`。
- 属性统一生成 `setXProperty(value)`；当不与手写便捷 API 冲突时，也生成 `setX(value)` 这种更适合业务代码的 setter。
- 方法返回 Godot 对象时会自动包装成生成 API 类，例如 `PackedSceneApi.callInstantiate()` 返回 `NodeApi`。
- 生成器已通过真实 Godot 4.6.2 `extension_api.json` 验证，覆盖 1023 个 class wrapper 和 39 个 singleton accessor 的 strict 编译。
- 生成器会在 TypeScript 侧重命名 Godot 参数/成员撞名，例如 `class`、`default`、`arguments`、`args`、`_get_rid`/`get_rid` 和 `release` 属性；桥接调用仍保留原始 Godot 方法名与参数顺序。
- `InputApi` 提供商业常用输入 facade：鼠标按钮 down/up/pressed、鼠标位置、触点数量、触点位置列表、键盘 down/up/pressed、物理按键 pressed、action pressed 和 vector。
- 当前强类型生成重点覆盖 classes、继承成员、properties、methods、signals 和 singletons；utility functions、global enums、builtin class 全量强类型仍属于后续扩展边界。

## JS 对象代理

- `GodotPapiObjectProxy`：Godot Object 的商业代理基类。
- `GodotPapiClassRegistry`：保存生成器输出的类、属性、方法、信号定义。
- `GodotPapiObjectMapper`：保证同一个 Godot handle 在 JS 侧映射到稳定代理。
- `GodotPapiScope` / `GodotPapiValueRef`：对齐 Puerts `Scope`/`ValueRef` 的生命周期模型。
- `GodotPapiSignalConnection`：信号连接句柄，可 `disconnect()`。
- `LabelApi`、`ButtonApi`、`ColorRectApi` 等生成类直接继承 `GodotPapiObjectProxy`。

## Variant 类型

- `Vector2(x, y)`
- `Vector2i(x, y)`
- `Vector3(x, y, z)`
- `Vector3i(x, y, z)`
- `Vector4(x, y, z, w)`
- `Vector4i(x, y, z, w)`
- `Rect2(x, y, width, height)`
- `Rect2i(x, y, width, height)`
- `Color(r, g, b, a)`
- `Quaternion(x, y, z, w)`
- `Plane(normal, d)`
- `Basis(x, y, z)`
- `Transform2D(x, y, origin)`
- `Transform3D(basis, origin)`
- `Projection(x, y, z, w)`
- `RID(id, valid)`
- `CallableVariant(target, method)`
- `SignalVariant(target, signalName)`
- `ObjectRef.toVariant()`
- `toGodotVariant(value)`
- 数组和字典会递归规范化；GDScript dispatcher 会递归编解码数组、字典和上述 builtin variant。
- `RID` 在跨 VM 场景中作为 opaque 描述/内部 handle 往返，不从裸 id 伪造真实引擎 RID；`Callable` / `Signal` 可序列化表达 Godot 对象引用和成员名，JS 函数回调仍走 `papi.signal.connect`。

## Bridge 命令

- `api_call`：通用 Godot API 调用。
- `api_batch`：批量 Godot API 调用。
- 商业协议只接受 `papi.*` 操作，不再把旧 demo 业务命令作为兼容目标。

## GDScript Dispatcher

- `BridgeRuntime.dispatch(command: Dictionary)`：命令入口。
- `BridgeRuntime.dispatch_json(json_text: String)`：JSON 命令入口。
- `BridgeRuntime._handle_api_call(payload: Dictionary)`：通用 API dispatcher。
- 支持操作：`papi.node.get`、`papi.node.get_child`、`papi.node.get_parent`、`papi.node.get_tree`、`papi.class.create`、`papi.object.set`、`papi.object.get`、`papi.object.call`、`papi.object.release`、`papi.object.is_valid`、`papi.resource.load`、`papi.scene.instantiate`、`papi.scene.change_to_file`、`papi.scene.reload_current`、`papi.singleton.get`、`papi.signal.connect`、`papi.signal.disconnect`。

## 商业运行时与平台

- `createJsBradgeRuntime(options)`：创建商业运行时，包含 host、`apiClient`、`papi`、generated API 和 platform。
- `createMiniGamePlatform(wx)`：创建微信或内存平台适配。
- `MemoryMiniGamePlatform` / `WeChatMiniGamePlatform`：生命周期、存储、触摸、音频、资源路径和能力检测。
- `WeChatGodotWasmBridgeTransport.send(command)`：向 Godot dispatcher/module 发送桥接命令；返回 `BridgeResult` 或 `Promise<BridgeResult>`。
- `WeChatGodotWasmBridgeTransport.attachDispatcher(dispatcher)` / `attachModule(module)`：绑定 Godot 侧 dispatcher 或 WASM module，并自动 replay pending command。
- `WeChatGodotWasmBridgeTransport.waitUntilReady(timeoutMs)` / `isReady()` / `pendingCount()`：暴露 WASM ready 与队列状态。
- `WeChatGodotWasmBridgeTransport.receiveEvent(event)` / `addEventListener(listener)` / `takeEvents()`：接收 Godot JSON event/signal，并可转发给 runtime host。
- `WeChatGodotWasmBridgeTransport.debugSnapshot()`：输出 ready、pending、event 和 dispatch 入口状态，便于微信开发者工具接入时排查。

## 商业示例

- `sample-game/commercial-mini-game.mjs`：用生成 API 创建 Label、Button、ColorRect，设置文本、颜色、位置、尺寸，连接 `pressed` 与 `gui_input` 信号，并覆盖资源、单例和场景实例化。
- `tests/commercial-validation.mjs`：验证商业示例产生的 Godot API 操作能通过微信风格 transport 到达 dispatcher。
- `tests/wechat-wasm-transport-regression.mjs`：验证 ready/pending replay、direct module、`ccall`、异步返回、timeout 和 Godot event 回灌。
- `tests/export-interface-regression.mjs` / `tests/export-interface-types.ts`：验证每一个运行时导出接口和类型/interface 导出。
- `tests/real-godot-api-generation.cjs`：复用或导出真实 Godot 4.6.2 API dump，在 `.generated-checks/` 中生成 full wrapper 并执行 strict 编译。
- `godot-js-bridge-demo/tests/headless_bridge_validation.gd`：在真实 Godot headless 工程中验证 `BridgeRuntime` 的节点、对象、资源、场景、单例、信号、批量和释放操作。
