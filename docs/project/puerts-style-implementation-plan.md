---
name: godot-commercial-bridge-implementation-plan
title: "Godot 商业桥接实施计划"
tags: ["project", "plan", "puerts", "godot", "wechat-minigame", "commercial"]
---

# Godot 商业桥接实施计划

> 关联 Superpowers 规格：`docs/superpowers/specs/2026-05-22-godot-renderer-first-puerts-basketball-design.md`
> 关联 Superpowers 计划：`docs/superpowers/plans/2026-05-22-godot-webgl-direct-puerts-basketball.md`
> 创建日期：2026-05-21
> 当前状态：微信、抖音、Godot 编辑器、Windows、Android 已进入当前商业验收基线；iOS/macOS 与 Apple JavaScriptCore 目标运行证据未闭合，不能声明完整全平台最终商业闭合。

## 1. 目标边界

本项目目标是构建 Godot 版商业 JS/TS 桥接方案，使 Godot 游戏可以在微信、抖音等小游戏平台中以 Godot WebGL 直出画面运行，同时业务逻辑仍由 TypeScript 驱动 Godot 引擎对象。Puerts 作为参考对象用于对齐架构职责：小游戏侧使用平台 JS VM，业务脚本进入 `puerts_minigame_js_resources`，引擎负责渲染、物理、资源、场景和生命周期。

当前商业方案的核心边界：

- 小游戏平台：使用宿主 JS VM，不嵌入 QuickJS/V8/JSC。
- Web 渲染：Godot WebGL direct 持有真实游戏画面，小游戏侧不重绘篮球业务画面。
- 业务脚本：篮球示例业务 TS 位于 `sample-game/puerts-basketball`，构建后进入 `puerts_minigame_js_resources`。
- Godot API：业务层通过 `GodotPapiRuntime`、生成 API、对象代理、Class registry 和 `papi.*` ABI 调用 Godot。
- 小游戏 Web/WASM：微信/抖音使用 `web-wasm-cpp` dispatcher，`WebPapiDispatcher` 只做宿主 JSVM 到 Godot Web/WASM C++ dispatcher 的薄胶水，禁止隐藏 GDScript 语义 fallback。
- 编辑器与原生平台：Godot 编辑器、Windows、Android 使用内嵌 JS runtime；QuickJS-ng 是默认商业后端，V8 实现、依赖和目标证据门禁已接入；Windows V8 目标证据已单独闭合，Android V8 目标证据当前未闭合。

## 2. 禁止项

以下路径不得作为当前商业方案：

- 小游戏侧手写篮球、角色、关卡、物理或输入业务逻辑。
- 将 `headless`、canvas marker、visual validation、DirectVisual overlay 当作商业渲染结果。
- 直接把微信/抖音触摸事件派发到 TS 业务对象，绕过 Godot 事件系统。
- 探测或包裹微信内部 `Reporter`、`thirdErrorReport`、`errorReport`。
- 正式商业打包器生成旧 default profile 或旧 `sample-game/minigame` 资源。
- 因微信、抖音、Windows、Android 通过而声明 iOS/macOS 或完整全平台最终闭合。

## 3. 架构分层

```text
业务 TypeScript
  -> Godot 生成 API / GodotPapiRuntime / JsBehaviourHost
  -> 小游戏平台 JSVM 或原生内嵌 JS runtime
  -> Godot PAPI ABI / transport / callback registry
  -> Godot Web/WASM dispatcher 或 GDExtension runtime
  -> Godot ClassDB / Object / Variant / Signal / SceneTree
```

职责划分：

- `js-core/godot-papi-runtime.ts`：对象代理、作用域、引用生命周期、类注册和异常传播。
- `js-core/behaviour-runtime.ts`：对齐 `JsMonoBehaviour` 职责，承接 Godot ready/process/physics/signal 回调。
- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd`：`gd-reference` 对照 dispatcher，只用于一致性验证、诊断和兼容。
- `godot-js-bridge-demo/scripts/bridge/web_papi_dispatcher.gd`：小游戏 Web 场景薄胶水，连接宿主 JSVM 与 Godot Web/WASM C++ dispatcher，不承载业务语义。
- `wechat-host/`、`douyin-host/`：小游戏宿主适配、资源加载、输入/生命周期转发、启动日志。
- `native/jsbradge_runtime/`：编辑器、Windows、Android 等原生平台内嵌 JS runtime。
- `tools/package-wechat-minigame/`、`tools/package-douyin-minigame/`：平台包结构、manifest、商业边界和资源整理。

## 4. 已完成任务

### P0：Puerts 参考审计与边界收敛

- [x] 审计 Puerts WebGL、小游戏模块加载、Promise 边界、Unity WebGL glue 与 wrapper generator。
- [x] 明确 Puerts 可对齐的是职责和宿主边界，不是 Unity/IL2CPP 代码本身。
- [x] 输出当前商业审计报告：`docs/project/current-commercial-puerts-audit-report.md`。

门禁：

- `npm run test:adapter-puerts-parity-audit`
- `npm run test:current-commercial-puerts-audit`

### P1：Godot PAPI runtime 与对象模型

- [x] 建立 `GodotPapiRuntime`、`GodotPapiObjectProxy`、`GodotPapiClassRegistry`、`GodotPapiObjectMapper`、`GodotPapiScope`、`GodotPapiValueRef`。
- [x] 生成 API 统一进入 runtime registry，不允许业务层直接拼旧 `node.* / object.* / signal.*` 命令。
- [x] 类型生成覆盖继承、属性、方法、信号、singleton 和商业常用输入 facade。

门禁：

- `npm run test:godot-papi-runtime`
- `npm run test:godot-api`
- `npm run test:generator`
- `npm run test:real-godot-api`

### P2：Godot 侧 ABI dispatcher

- [x] Godot dispatcher 支持 `papi.node.*`、`papi.class.create`、`papi.object.*`、`papi.resource.*`、`papi.scene.*`、`papi.singleton.get`、`papi.signal.*`。
- [x] Variant 编解码覆盖 Vector、Rect、Color、Quaternion、Transform、Projection、RID、Callable、Signal、数组和字典。
- [x] 错误返回携带 op、class、method、message 和上下文，JS 侧转换为稳定异常。

门禁：

- `npm run test:gdscript-bridge`
- `npm run test:godot-basketball`
- `npm run test:godot-basketball-parity`

### P3：业务 TS 资源与篮球迁移

- [x] 篮球业务 TS 从 `sample-game/puerts-basketball` 构建为小游戏资源。
- [x] 输出 `entry.js`、`entry.mjs.js`、`JSGameManager.js`、`JSBallBehaviour.js` 和资源 manifest。
- [x] Godot 篮球场景使用迁移后的 FBX/贴图、相机、碰撞、触发器和投篮参数。
- [x] `JsBehaviourHost` 将 Godot 生命周期映射到 TS factory 实例方法。

门禁：

- `npm run test:puerts-basketball-port`
- `npm run test:basketball-local-ts-first`
- `npm run test:wechat-minigame-package`
- `npm run test:douyin-minigame-package`

### P4：微信/抖音商业包

- [x] 微信包只接受 `basketball` profile。
- [x] 微信/抖音包 manifest 固化 `scriptBusinessOwner=typescript`、`runtimeBackend.kind=minigame-host`、`godot.renderStrategy.mode=godot-webgl-direct`。
- [x] 小游戏平台只做宿主适配、资源加载、输入/生命周期转发和启动诊断。
- [x] 删除旧 `sample-game/minigame` 资源路径，构建器缺目录或无 JS 输出时硬失败。

门禁：

- `npm run test:wechat-minigame-package`
- `npm run test:douyin-minigame-package`
- `npm run test:wechat-render-strategies`
- `npm run test:commercial-boundary`

### P5：Godot 编辑器开发链路

- [x] 支持 TS 脚本创建、资源收集、Inspector 元数据、节点挂载和导出资源闭环。
- [x] 支持编辑器调试面板、source map、Profile/Session/watch expression、暂停快照和只读变量查看。
- [x] 编辑器开发辅助 Node 后端只作为外部开发诊断边界，不作为内嵌商业运行后端。

门禁：

- `npm run test:godot-ts-commercial-dev-workflow`
- `npm run test:godot-editor-commercial-authoring-flow`
- `npm run test:native-ts-script-slot-commercial-acceptance`
- `npm run test:node-dev-backend-contract`

### P6：Windows/Android 原生 runtime

- [x] QuickJS-ng 作为默认商业 native runtime。
- [x] V8 Windows x64 目标证据闭合。
- [ ] V8 Android arm64 目标证据闭合：当前仍是最终闭合 blocker，不能声明 V8 商业可选后端闭合。
- [x] 原生 runtime 稳定性、soak、dispatch smoke、backend selector、构建工具链和目标证据进入门禁。
- [x] 原生/编辑器 Godot API 主路径切到 `native-cpp` dispatcher。
- [x] `BridgeRuntime.gd` 降级为 `gd-reference` 对照路径。

门禁：

- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
- `npm run test:native-godot-papi-dispatcher`
- `npm run test:godot-native-papi-dispatcher`
- `npm run test:native-godot-papi-conformance`
- `npm run test:native-v8-target-evidence`
- `npm run test:commercial-final-current-state`

### P7：商业边界与当前审计

- [x] 新增商业包边界扫描，禁止旧 visual fallback、headless-as-result、小游戏侧业务重绘、平台输入绕过和 native JS engine 混入小游戏包。
- [x] 新增当前商业化 Puerts 对比审计报告，记录微信、抖音、编辑器、Windows、Android 结论和性能/体积指标。
- [x] 明确 iOS/macOS 与 Apple JavaScriptCore 目标运行证据仍是范围外未闭合项。

门禁：

- `npm run test:commercial-boundary`
- `npm run test:current-commercial-puerts-audit`
- `npm run test:commercial-final-current-state`

### P8：原生与 Web/WASM Godot PAPI 分发器

- [x] 原生/编辑器主路径切到 `native-cpp` dispatcher。
- [x] GD dispatcher 降级为 `gd-reference`。
- [x] 微信/抖音 Web 主路径切到 `web-wasm-cpp` dispatcher。
- [x] 小游戏 manifest 固化 `jsbradge-papi-dispatch-v1` 合同与 `gdscriptSemanticFallbackAllowed=false`。
- [x] 篮球 Web 场景使用 `JsBradgeRuntime + WebPapiDispatcher + JSGameManagerHost`，不再把 `BridgeRuntime.gd` 作为 PAPI dispatcher。

门禁：

- `npm run test:native-godot-papi-dispatcher`
- `npm run test:godot-native-papi-dispatcher`
- `npm run test:native-godot-papi-conformance`
- `npm run test:godot-native-runtime-soak`
- `npm run test:godot-native-runtime-stability`
- `npm run test:web-wasm-cpp-dispatcher`
- `npm run test:minigame-commercial-manifest-contract`
- `npm run test:wechat-minigame-package`
- `npm run test:douyin-minigame-package`

## 5. 当前验收口径

可声明：

- 除 iOS/macOS 外，微信、抖音、Godot 编辑器、Windows、Android 已达到当前商业验收基线。
- 小游戏平台与 Puerts 的核心方向一致：平台 JSVM、业务 TS 资源、引擎 WebGL 直出、`web-wasm-cpp` Godot API 主路径、小游戏宿主适配分层。
- Windows/Android 具备 QuickJS-ng 默认商业后端；V8 实现、依赖和目标证据门禁已接入，Windows V8 目标证据已单独闭合，Android V8 目标证据当前未闭合。

不可声明：

- 完整最终商业级全平台闭合。
- V8 Windows/Android 目标证据闭合或 V8 商业可选后端闭合。
- iOS/macOS 或 JavaScriptCore 目标运行证据闭合。
- 与 Puerts 在同机同场景同采样窗口下性能完全等价；当前只保留 JsBradge 自身的新鲜 runtime soak 与稳定性证据。

## 6. 后续开放项

- iOS/macOS：补目标设备或 macOS runner 运行证据，闭合 `native-jsc-target-evidence` 与 `native-target-platform-evidence`。
- 性能对标：在同一设备、同一场景、同一采样窗口采集 Puerts 与 JsBradge 的启动耗时、FPS、内存峰值和 JS dispatch 延迟。
- Godot ABI 性能路径：在现有 JSON/dispatcher 语义稳定后，评估 WASM memory ABI、批量调用、GDExtension 或 engine module 优化。
- API 面扩展：继续扩大 Godot generated API 覆盖，但新增能力必须进入生成器、测试和商业边界门禁。
