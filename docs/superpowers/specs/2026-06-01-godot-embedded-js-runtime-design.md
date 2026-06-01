# Godot 嵌入式 JS 运行时商业化设计

## 背景

当前已纳入范围内，微信和抖音小游戏阶段的 Puerts-like 商业能力已经闭合：小游戏平台侧加载同一类 TypeScript bundle，平台 adapter 只负责宿主适配，游戏业务逻辑通过 PAPI/Behaviour 协议驱动 Godot 场景、资源、物理和信号。

但编辑器和原生平台侧仍然停留在“本机 Node TS Host + Godot TCP 客户端”形态。这个方案已经证明 TS-first 开发链路可行，但它不是 Puerts 的最终形态。Puerts 在 Unity 编辑器和原生平台侧可以选择 V8、QuickJS、NodeJS 等 JS 后端；WebGL/小游戏侧则利用宿主 JS VM。用户目标也明确调整为：

```text
Godot 编辑器 / Windows / Android / iOS
  -> 内嵌 JS 引擎

微信 / 抖音小游戏
  -> 小游戏平台自带 JS VM

两边共享同一份 TS bundle、PAPI、Godot API facade 与 Behaviour 生命周期协议
```

GodotJS 是重要参考，但不能直接作为完整方案替换当前项目。它提供 Godot 4 的 JS/TS 脚本语言集成、多 JS 引擎后端、REPL、热重载、调试和 Web host JS 支持；它的 Web 目标是浏览器 host JS，不包含微信/抖音小游戏平台工程、`wx`/`tt` API、小游戏文件系统、包体、远程资源、开发者工具和商业验收链路。因此本项目应参考 GodotJS 的多后端设计，而不是把小游戏平台路线交给 GodotJS。

参考资料：

- GodotJS 仓库：https://github.com/godotjs/GodotJS
- GodotJS 文档：https://godotjs.github.io/
- Puerts Unity 文档：`puerts/puerts/doc/unity/zhcn/`
- 当前编辑器 TS Host 设计：`docs/superpowers/specs/2026-05-28-godot-editor-ts-host-commercial-design.md`
- 当前 Godot API facade 设计：`docs/superpowers/specs/2026-05-28-godot-puerts-like-full-api-design.md`

## 目标

1. 建立 `JsBradgeJsEnv` 抽象，让编辑器、原生平台、小游戏平台共享同一套 TypeScript 业务运行时语义。
2. 为 Godot 编辑器、Windows、Android、iOS 提供内嵌 JS 引擎后端，不再把外部 Node Host 作为商业主路径。
3. 保留微信、抖音小游戏现有路线：不在小游戏里嵌入额外 JS 引擎，继续使用平台自带 JS VM。
4. 保证同一份 TS bundle 在原生内嵌后端和小游戏 host 后端中运行同一套 PAPI/Behaviour 协议。
5. 参考 GodotJS/Puerts 的后端分层、调试、模块加载和生命周期设计，但避免绑定到 GodotJS 的 ScriptLanguage 模型。
6. 提供可挂载到 Godot 节点的 JS/TS 业务组件体验，让业务开发者可以在编辑器里把 TS 行为绑定到真实节点。
7. 将 Node Host 降级为开发调试、CI fallback 和协议对照工具，不作为最终商业运行时。
8. 建立原生平台导出验收矩阵：编辑器、Windows、Android、iOS 各自必须有构建、启动、TS 业务、PAPI 调用、异常和资源加载证据。

## 非目标

- 不直接把 GodotJS 整体接入为本项目唯一脚本系统。
- 第一阶段不直接承诺完整 Godot `ScriptLanguage` 级 `.ts` 原生脚本替代 GDScript；但必须提供节点挂载式 JS/TS 组件体验。
- 不在微信/抖音小游戏中引入 QuickJS/V8/JSC 等额外 JS VM。
- 不一次性实现完整 IDE 调试器、断点、source map 热替换和线上热更系统。
- 不一次性覆盖 Godot 全 ClassDB；继续沿用当前 Godot API facade 和生成器分阶段扩展。
- 不把 Node Host 继续包装为“编辑器商业完成态”。

## 总体架构

推荐架构是自建 Puerts-like 双运行时，而不是迁移到 GodotJS 脚本语言模型：

```text
业务 TypeScript
  -> JsBradge SDK
     - Godot API facade
     - Behaviour runtime
     - PAPI client
     - Variant codec
     - module loader
  -> JsBradgeJsEnv
     - NativeEmbeddedBackend
       - QuickJS-ng
       - V8
       - JavaScriptCore
     - MiniGameHostBackend
       - WeChat JS VM
       - Douyin JS VM
     - NodeDevBackend
       - local development
       - CI fallback
  -> GodotRuntimeBridge
     - Object registry
     - ClassDB/PAPI dispatcher
     - Resource/scene/signal/variant
  -> Godot Engine
```

核心原则：

- TS 业务层不感知当前运行在哪个 JS 引擎。
- Godot 场景侧不写游戏玩法，只负责宿主、对象、资源、物理、渲染和桥接。
- Godot 编辑器侧必须支持把 TS 行为挂到真实节点上；第一阶段可以通过跨平台一致的组件宿主完成，后续再升级为完整 ScriptLanguage 体验。
- 小游戏平台层不写业务玩法，只负责平台 API、资源、输入、生命周期和 Godot Web/WASM 启动。
- 原生平台和小游戏平台的差异必须收敛在 `IJsRuntimeBackend` 和 transport 层。

## 与 GodotJS 的关系

GodotJS 可作为三个方向的参考：

1. **多后端策略**：V8、QuickJS、QuickJS-ng、JavaScriptCore、Browser JS 的平台选择和构建拆分。
2. **Godot 集成方式**：GDExtension、ScriptLanguage、编辑器工具、热重载、REPL、调试端口。
3. **原生/Web 差异处理**：原生平台嵌入 JS 引擎，Web 平台使用 host JS。

本项目不直接采用 GodotJS 作为唯一运行时，原因是：

- 本项目已经有微信/抖音小游戏商业平台层，GodotJS 不覆盖这些平台的工程约束。
- 本项目目标是 Puerts-like TS bundle 与 PAPI runtime，而不是只提供 Godot `ScriptLanguage`。
- 直接改用 GodotJS ScriptLanguage 容易让原生平台和小游戏平台形成两套业务入口。
- 当前 Godot API facade、PAPI、BehaviourHost、小游戏包结构已成型，应在其上补内嵌后端。

允许后续在原生平台中复用 GodotJS 的可用部件，但必须通过适配层进入 `IJsRuntimeBackend`，不能让业务层直接依赖 GodotJS 私有 API。

## 节点挂载体验

节点挂载能力是商业开发体验的一部分，不应被排除。本项目把它拆成两个层级推进。

### Level 1：跨平台 JS/TS 组件宿主

这是第一阶段必须完成的节点挂载形态。

开发者在 Godot 节点上挂一个 `JsBehaviourHost` 或后续命名为 `JsScriptComponent` 的宿主组件，并在 Inspector 中配置：

- TS bundle manifest。
- JS/TS className，例如 `JSGameManager`、`JSBallBehaviour`。
- 目标节点路径。
- 是否自动接收 `_ready`、`_process`、trigger、input、signal。
- exported 参数映射。

这个层级类似 Puerts/Unity 中通过 `JsMonoBehaviour` 或 C# 宿主组件绑定 JS class 的方式。它的优点是：

- 编辑器、Windows、Android、iOS、微信、抖音都能使用同一套业务绑定语义。
- 小游戏导出时可以把宿主配置序列化为 bundle manifest，不需要小游戏侧理解 Godot `ScriptLanguage`。
- 当前 `JsBehaviourHost.gd` 已经接近这个职责，可以演进而不是推倒重来。
- 业务逻辑仍然在 TS 中，Godot 宿主只负责节点生命周期和事件转发。

Level 1 的验收不是“TS 写了但只能命令行跑”，而是开发者能在 Godot 场景树中选中节点、配置 TS class、运行编辑器后由内嵌 JS 引擎驱动该节点行为。

### Level 2：Godot ScriptLanguage 原生挂载

这是后续增强目标。

理想体验是 `.ts` 或 `.js` 能作为 Godot 脚本资源出现在节点的 Script 槽位中，像 GDScript 一样直接挂载、显示导出属性、参与编辑器错误提示和热重载。这更接近 GodotJS 的能力，也更符合 Godot 用户习惯。

它不放在第一阶段硬门槛里的原因不是“做不到”，而是它会引入更深的 Godot 编辑器集成面：

- 需要实现或复用 `ScriptLanguage`、脚本资源导入、ScriptServer 注册和编辑器生命周期。
- 需要定义 TS class 与 Godot Node 类型、导出属性、信号、工具脚本、热重载之间的映射。
- 需要保证同一份 `.ts` authoring 结果导出到微信/抖音后仍走 MiniGameHostBackend，而不是绑定原生 JS VM 假设。
- 需要处理 source map、诊断、Inspector 展示、增量编译和脚本缓存。

因此路线是：先用 Level 1 锁住商业跨平台一致性，再把 Level 2 作为编辑器体验增强接上。Level 2 不得破坏小游戏平台同一套 TS bundle 和 Behaviour contract。

## 运行时后端

### NativeEmbeddedBackend

用于 Godot 编辑器、Windows、Android、iOS。

职责：

- 在 Godot 进程内创建 JS VM。
- 加载编译后的 TS bundle。
- 暴露 `globalThis.CS` 等效的 Godot facade 入口，命名使用 `Godot`/`godot`，不复制 Unity 命名。
- 分发 `godot.behaviour.start/update/trigger_enter/destroy/input` 事件。
- 接收 TS 发起的 PAPI 调用并同步或异步调回 Godot。
- 转发 console、runtime log、fatal、unhandled rejection。
- 管理 JS object、Godot object handle、回调函数和生命周期。
- 提供 tick/GC/low-memory 接口。

推荐第一后端：

- **QuickJS-ng**：先作为首个商业基线后端，体积小、跨平台集成风险低，适合打通编辑器、Windows、Android 和 iOS 基线。

后续后端：

- **V8**：作为高性能和调试后端，优先覆盖编辑器和 Windows；Android 可后置；iOS 需要额外审核、JIT 和包体风险评估。
- **JavaScriptCore**：作为 iOS 可选后端，降低 iOS 上嵌入 JS 引擎和 JIT 限制风险。

### MiniGameHostBackend

用于微信、抖音小游戏。

职责：

- 使用平台自带 JS VM 执行同一份 TS bundle。
- 通过现有 `wechat-host`、`douyin-host` adapter 启动 Godot Web/WASM/PCK。
- 复用当前 `puerts_minigame_js_resources`、PAPI、Behaviour runtime 和平台 SDK。
- 转发 touch、lifecycle、keyboard、network、storage、audio、resource 等平台事件。
- 不引入内嵌 QuickJS/V8。
- 不在平台层写 Basketball 或其它游戏业务。

小游戏平台是生产路径的一等后端，不是 Web fallback。它需要与原生后端通过同一套 contract 回归。

### NodeDevBackend

用于开发和 CI。

职责：

- 继续支持当前本机 Node TS Host 协议。
- 用作协议测试、无 Godot 原生构建环境时的 fallback、CI mock。
- 支持调试 TS bundle、验证 PAPI/Behaviour 协议。

限制：

- 发布包和商业验收不得把 NodeDevBackend 作为编辑器/原生平台完成证据。
- 如果启用 NodeDevBackend，需要通过 manifest 标记 `runtimeBackend: "node-dev"`，避免误判为内嵌后端。

## 统一运行时接口

新增 `IJsRuntimeBackend` 概念。TypeScript 类型和 C++/GDScript 侧都需要有对应 contract。

建议接口语义：

```ts
interface IJsRuntimeBackend {
  readonly id: string;
  readonly kind: "native-embedded" | "minigame-host" | "node-dev";
  readonly engine: "quickjs" | "quickjs-ng" | "v8" | "javascriptcore" | "wechat-jsvm" | "douyin-jsvm" | "nodejs";
  initialize(options: JsRuntimeInitOptions): Promise<JsRuntimeSnapshot>;
  loadBundle(manifest: JsBundleManifest): Promise<void>;
  dispatchBehaviourEvent(event: GodotBehaviourEvent): Promise<GodotBehaviourDispatchResult>;
  callGodotApi(call: GodotApiCall): Promise<GodotApiResult>;
  tick(delta: number): void;
  dispose(): Promise<void>;
  getSnapshot(): JsRuntimeSnapshot;
}
```

运行时必须统一以下语义：

- bundle 入口：`createGodotJsBehaviourHost`。
- behaviour event：`godot.behaviour.start/update/trigger_enter/destroy`。
- PAPI：沿用 `api_call`、`api_batch`、`api_result`。
- 日志：`runtime_log` 统一字段。
- 异常：`fatal`、unhandled rejection、PAPI failed 必须变成可断言失败。
- 资源：bundle manifest 显式记录入口文件、资源目录、source map、目标后端。
- 时间：原生和小游戏都必须有同等 `now`、`setTimeout`、`setInterval` 策略。
- GC：原生后端暴露显式 GC/low-memory；小游戏后端只暴露能力快照。

## Godot 侧结构

新增或演进以下层次：

```text
godot-js-bridge-demo/
  addons/jsbradge_runtime/
    jsbradge_runtime.gdextension
    bin/
      windows/
      android/
      ios/
    scripts/
      jsbradge_runtime.gd
      js_behaviour_host.gd
      bridge_runtime.gd
```

设计建议：

- 第一阶段使用 GDExtension 实现 `JsBradgeNativeRuntime`，避免立刻维护自定义 Godot fork。
- 如果 GDExtension 在 iOS、Android、Web 或 ScriptLanguage 生命周期上无法满足商业需求，再评估 Godot engine module。
- GDScript 层保留为可读的 glue 和测试入口，底层 JS VM、对象引用、callback 和高频调用下沉到 native runtime。
- `EditorTsHostClient.gd` 保留，但从默认编辑器路径降级为 NodeDevBackend 工具。

`JsBehaviourHost.gd` 的职责保持不变：

- 绑定目标 Godot 节点。
- 作为第一阶段节点挂载式 TS 组件宿主的基础实现。
- 注册 ObjectRef。
- 发送 start/update/trigger/input。
- 不写游戏玩法。
- 不判断平台业务。

## TS Bundle 与模块加载

统一 bundle manifest：

```json
{
  "name": "puerts-basketball",
  "entry": "entry.js",
  "factory": "createGodotJsBehaviourHost",
  "moduleFormat": "commonjs",
  "resources": ["entry.js", "JSGameManager.js", "JSBallBehaviour.js"],
  "sourceMap": false,
  "runtimeContract": "jsbradge-jsenv-v1",
  "supportedBackends": ["quickjs-ng", "v8", "wechat-jsvm", "douyin-jsvm", "nodejs"],
  "businessLogicOwner": "typescript"
}
```

要求：

- TS bundle 不直接依赖 Node.js、DOM、微信 `wx`、抖音 `tt`。
- 平台能力通过 `mini-game-host/shared-sdk` 或 Godot API facade 注入。
- bundle 中不得出现平台侧 Basketball 业务重绘。
- 小游戏继续输出 `puerts_minigame_js_resources` 结构。
- 原生平台输出嵌入式 runtime 可加载的 resource pack 或本地文件映射。

## 平台矩阵

| 平台 | 运行时 | 第一阶段目标 | 后续目标 |
| --- | --- | --- | --- |
| Godot 编辑器 | QuickJS-ng embedded | Basketball TS-first、UI 样例、PAPI 矩阵 | V8 调试、热重载、source map |
| Windows | QuickJS-ng embedded | 导出后启动、TS 业务、PAPI、日志 | V8 高性能后端 |
| Android | QuickJS-ng embedded | APK 启动、TS 业务、资源、输入 | 性能和内存验收 |
| iOS | QuickJS-ng 或 JavaScriptCore embedded | iOS export 构建和 smoke | JSC 深度集成、审核风险收敛 |
| 微信小游戏 | WeChat JS VM | 保持现有商业验收 | 继续扩展真机和性能证据 |
| 抖音小游戏 | Douyin JS VM | 保持现有商业验收 | 继续扩展真机和性能证据 |
| Node | Node.js external | CI fallback | 开发工具链，不作为商业主路径 |

## 调试与热重载

第一阶段只做可验证的基础调试能力：

- `console.log/warn/error` 转 Godot 输出和结构化 runtime log。
- fatal 和 unhandled rejection 可被测试捕获。
- bundle reload 通过显式按钮或命令触发，不做文件 watcher 自动热更。
- NodeDevBackend 保留完整 Node 调试能力作为开发辅助。

第二阶段再做：

- V8 inspector。
- source map。
- 编辑器 REPL。
- 热重载保留对象状态策略。

调试能力不能阻塞第一阶段内嵌后端商业主链路。

## 错误处理

所有后端必须使用统一错误结构：

```json
{
  "ok": false,
  "errorCode": "object_handle_not_found",
  "error": "object_handle_not_found",
  "details": {
    "backend": "quickjs-ng",
    "op": "papi.object.call",
    "target": "basketball_manager",
    "method": "spawn_ball",
    "stack": []
  }
}
```

硬性规则：

- JS exception 不能只写日志，必须传回 runtime。
- Promise rejection 不能被吞掉。
- 原生 JS VM 初始化失败必须阻止验收。
- bundle 入口不存在必须失败。
- PAPI 不支持的 op 必须返回结构化错误。
- 小游戏平台能力缺失必须明确失败或 capability=false，不能伪造成功。

## 测试策略

### Contract 测试

新增统一 contract 测试，覆盖：

- bundle manifest 校验。
- behaviour start/update/trigger。
- ObjectRef get/set/call。
- Resource/PackedScene/Signal。
- runtime log。
- fatal/unhandled rejection。
- backend snapshot。

所有后端必须跑同一组 contract。NodeDevBackend、MiniGameHostBackend 和 NativeEmbeddedBackend 只允许在传输层不同，语义层不能分裂。

### 原生后端测试

第一阶段新增：

- QuickJS-ng C/C++ 单元测试或 smoke。
- Godot headless editor runtime smoke。
- Windows export smoke。
- native backend fatal/error regression。
- Basketball 内嵌后端验收。
- UI/场景/资源内嵌后端验收。

后续新增：

- Android APK 启动 smoke。
- iOS export smoke。
- 内存泄漏和对象释放测试。
- V8/JSC 后端对照测试。

### 小游戏回归

保持当前微信/抖音门禁：

- `test:wechat-commercial-final-acceptance`
- `test:douyin-commercial-final-acceptance`
- `test:cross-platform-commercial-acceptance`

新增检查：

- 小游戏包不得包含 native embedded JS engine。
- 小游戏 runtime manifest 必须声明 `backend.kind = "minigame-host"`。
- 微信/抖音仍使用同一份 TS bundle 和同一套 PAPI/Behaviour contract。

## 实施阶段

### 阶段 A：运行时 contract 与设计收口

交付：

- 本 spec。
- `JsRuntimeBackend` contract 文档。
- backend manifest 格式。
- contract 测试骨架。

完成口径：

- 不实现原生 JS VM。
- 只允许进入 implementation plan。

### 阶段 B：QuickJS-ng 编辑器内嵌首个闭环

交付：

- GDExtension 原生 runtime scaffold。
- QuickJS-ng 初始化、eval、module load、call function。
- Godot `JsBradgeRuntime` 节点。
- 可在 Godot 节点上挂载的 `JsBehaviourHost`/`JsScriptComponent` 配置体验。
- Basketball 在编辑器内嵌后端运行。

完成口径：

- 不再依赖 Node Host 作为编辑器 Basketball 验收主路径。
- Node Host 仍保留为 fallback。

### 阶段 C：Windows 原生导出

交付：

- Windows GDExtension 打包。
- Windows export smoke。
- bundle resource 路径和日志验收。

完成口径：

- Windows 导出包可运行 TS 业务和 Godot PAPI。

### 阶段 D：Android 与 iOS

交付：

- Android 构建和 APK smoke。
- iOS 构建和 smoke。
- 平台 backend snapshot。
- 输入、生命周期、资源路径适配。

完成口径：

- Android/iOS 都能跑同一份 TS 样例。

### 阶段 E：后端增强

交付：

- V8 后端评估与 Windows/editor 原型。
- iOS JavaScriptCore 后端评估。
- Godot `ScriptLanguage` 级 `.ts`/`.js` 原生脚本挂载评估与原型。
- 调试、source map、REPL、热重载路线。

完成口径：

- 可选增强，不阻塞 QuickJS-ng 商业基线。

### 阶段 F：小游戏回归与双运行时最终验收

交付：

- 微信/抖音继续通过商业最终验收。
- 小游戏包确认不嵌入 JS VM。
- 跨平台矩阵新增原生平台状态。
- 文档明确 Node Host 已降级为开发 fallback。

完成口径：

- 可以声明“编辑器、Windows、Android、iOS 走内嵌 JS 引擎；微信、抖音走小游戏 JS VM”的双运行时主链路通过。

## 完成定义

本设计对应的最终完成需要同时满足：

- Godot 编辑器使用内嵌 JS 引擎运行 TS 业务，而不是依赖外部 Node Host。
- Godot 编辑器支持节点挂载式 TS 业务组件，开发者能在真实节点上绑定 TS class 并运行。
- Windows 导出包使用内嵌 JS 引擎运行 TS 业务。
- Android 导出包使用内嵌 JS 引擎运行 TS 业务。
- iOS 导出包使用内嵌 JS 引擎运行 TS 业务。
- 微信小游戏继续使用微信 JS VM，不包含内嵌 JS 引擎。
- 抖音小游戏继续使用抖音 JS VM，不包含内嵌 JS 引擎。
- 六个目标平台共享同一份 TS bundle contract、PAPI、Behaviour runtime 和 Godot API facade。
- Basketball 与第二个 UI/场景/资源样例都能在原生内嵌后端和小游戏 host 后端通过验收。
- NodeDevBackend 只作为开发与 CI fallback，不作为商业完成证据。
- 所有后端错误、fatal、unhandled rejection 和 PAPI failed 都能被自动化检测。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 直接接入 GodotJS 导致业务模型分裂 | 原生平台和小游戏平台入口不一致 | 只参考 GodotJS 后端设计，通过 `IJsRuntimeBackend` 适配 |
| GDExtension 在移动端打包复杂 | Android/iOS 阶段延期 | 先完成编辑器和 Windows，移动端单独门禁 |
| V8 体积和 iOS JIT 风险 | 包体、审核和构建复杂 | QuickJS-ng 先作为商业基线，V8 后置 |
| QuickJS 性能不足 | 大型项目脚本瓶颈 | 保留 V8 后端和批量 PAPI/ABI 优化路线 |
| TS bundle 使用 Node/DOM API | 原生和小游戏运行时不一致 | contract 测试扫描禁用 API，平台能力通过注入 |
| 小游戏误嵌 JS 引擎 | 包体增大且偏离平台路线 | 包结构测试禁止 QuickJS/V8/JSC 产物进入小游戏包 |
| Node Host 被继续当成完成态 | 商业口径不准确 | manifest 和测试区分 `node-dev` 与 `native-embedded` |
| 原生 JS VM 与小游戏 JS VM 行为差异 | 同一份 TS 业务表现不一致 | 统一 runtime contract，差异进入 capability snapshot |

## 后续流程

本 spec 通过 review 后，进入 Superpowers `writing-plans`。实施计划必须按阶段拆分，并且先写 contract 测试，再做 QuickJS-ng 编辑器内嵌首个闭环。实现过程中不得直接跳到 V8 或移动端；必须先证明统一 contract 能替换当前 Node 编辑器主路径。
