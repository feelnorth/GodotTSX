# 适配器与 Puerts 对齐审计

审计时间：2026-06-05

## 当前结论

当前 JsBradge 在微信、抖音、Windows、Android 范围内已经形成可验证的 Puerts-style 商业基线：小游戏平台走宿主 JS VM，原生/编辑器链路走内嵌 JS runtime 基线；业务 TS 通过 generated typed API、`native-typed-binding` 和 `web-wasm-typed-abi` 操作 Godot 引擎对象；篮球示例不在微信/抖音侧重写玩法，也不通过平台 touch 直连业务状态。

但这不是“全平台最终完整闭环”的结论。以下边界仍然必须保留：

- iOS/macOS 因设备与平台验收条件不足，尚未完成真机/本机闭环。
- V8 和 JavaScriptCore 已具备真实 `NativeJsRuntimeBackend` 适配类、selector 接入和 no-fallback 门禁；Windows V8 与 Android V8 目标证据已闭合，可以声明 V8 为当前范围商业可选后端聚合闭合；JavaScriptCore 仍需 iOS/macOS 目标证据后才能声明为商业可选后端。
- Godot 分发主路径已经从早期 GDScript/JSON reference 收敛为 typed binding / typed ABI：原生/编辑器使用 `native-typed-binding` 进入 Godot MethodBind/ptrcall，小游戏 Web/WASM 使用 `web-wasm-typed-abi`；`gd-reference` 只保留作语义对照，不作为商业 runtime fallback。
- 调试能力已具备编辑器面板、断点控制、快照、变量与诊断视图，但尚不是 Puerts 成熟度的源码行级调用栈/局部变量调试器。
- 平台 SDK facade 已按微信/抖音商业包边界收紧，但单个高阶 API 的真实平台语义仍需要随商业项目逐项实机验收。

## Puerts 参考链路

Puerts 微信包的关键输入路径是：

```text
wx.onTouch*/onMouse*
  -> weapp-adapter 转成 DOM/canvas TouchEvent/MouseEvent
  -> Unity WebGL/Emscripten 输入回调
  -> UnityEngine.Input
  -> TypeScript 业务读取 CS.UnityEngine.Input
```

这个模式的核心是：平台适配层只负责把宿主环境补成引擎可理解的环境，不拥有玩法输入状态；TS 业务通过引擎 API 读取输入。

## JsBradge 当前商业输入链路

当前微信、抖音商业包的目标链路是：

```text
wx/tt.onTouch*
  -> 平台 adapter 派发 DOM/canvas TouchEvent/MouseEvent
  -> Godot Web runtime 接收 canvas 输入
  -> Godot InputEvent / _input
  -> bridge_runtime.gd 记录 Godot Input facade 状态
  -> TS GeneratedGodotApi.InputApi 读取 mouse/touch/key/action/vector
  -> TS 玩法逻辑发球
```

商业路径禁止 `context.input` 作为玩法输入抽象，也禁止 `wechat.touch_*` / `douyin.touch_*` 这类平台业务事件直连 TS。平台 touch facade 可以作为 SDK 能力存在，但不能成为玩法输入主链路。

当前相关证据：

- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd` 接收 `InputEventMouseButton`、`InputEventMouseMotion`、`InputEventScreenTouch` 与 `InputEventKey`，并暴露鼠标按钮、鼠标位置、触点数量、触点位置、键盘边沿、键盘持续状态、action 和 vector 查询。
- `js-core/generated/godot.generated.ts` 的 `InputApi` 已包含 `callGetMouseButtonDown`、`callGetMouseButtonUp`、`callGetMouseButton`、`callGetMousePosition`、`callGetTouchCount`、`callGetTouchPosition`、`callGetTouchPositions`、`callGetKeyDown`、`callGetKeyUp`、`callIsKeyPressed`、`callIsPhysicalKeyPressed`、`callIsActionPressed`、`callGetVector`。
- `tests/godot-input-facade-regression.mjs` 验证 TS 侧 Input facade。
- `tests/puerts-basketball-port-regression.mjs` 与 `tests/basketball-local-ts-first-regression.mjs` 验证篮球玩法 TS 通过 Godot Input/PAPI，而不是读取平台输入 context。
- `tests/commercial-package-boundary-regression.cjs`、微信/抖音包校验脚本禁止商业包出现平台 touch 直连业务路径。

## 对齐矩阵

| 能力域 | Puerts 做法 | JsBradge 当前做法 | 当前判定 | 后续边界 |
| --- | --- | --- | --- | --- |
| 启动入口 | `game.js` 加载 adapter、UnityPlugin、Unity WebGL、Puerts runtime | `game.js` 加载 Godot adapter、Godot Web/WASM、TS bundle、商业启动诊断 | 微信/抖音基线对齐 | 引擎不同，不能复制 UnityPlugin，只能保持 Godot WebGL direct |
| 横屏与项目配置 | `deviceOrientation: landscape` 等小游戏配置 | 微信/抖音包写入 landscape，并带平台 manifest 校验 | 已纳入门禁 | 继续以平台真实开发工具为准 |
| Canvas/DOM adapter | 宿主 touch/mouse 转 DOM/canvas 事件 | 微信/抖音 adapter 派发 DOM/canvas 事件供 Godot Web runtime 接收 | 方向对齐 | adapter 不得写玩法状态 |
| WebGL/WASM | Unity WebGL direct | Godot WebGL direct，小游戏侧不做业务重绘 | 合理差异 | 商业包禁止 canvas fallback、visual demo、headless-as-result |
| typed binding / typed ABI 分发 | Puerts 热路径通过原生 runtime/引擎绑定进入 Unity | 原生/编辑器走 `native-typed-binding`；小游戏走 Godot Web/WASM typed ABI + `web-wasm-typed-abi`；`gd-reference` 仅作对照 | 当前主路径已从 demo/reference 收敛到高性能 typed 路径 | 继续补同机性能基准、WASM 热路径实机指标和更多 Godot API conformance |
| 输入链路 | TS 读 `UnityEngine.Input` | TS 读 Godot Input facade：鼠标按钮、鼠标位置、触点数量/位置、键盘按键、action、vector | 微信、抖音、Windows、Android 当前商业基线已对齐 | 继续补更完整的 Godot 输入 API，如手柄、多指手势细节、输入映射管理 |
| TS 业务挂载 | TS 类挂 Unity MonoBehaviour 风格对象 | `JsBradgeScriptLanguage` 让 `.ts/.js` 作为 Godot 原生 Script 资源挂到节点 `script` 槽位，BehaviourHost 负责生命周期，Godot 调用通过 `native-typed-binding` / `web-wasm-typed-abi` 进入引擎 | 当前商业开发链路可用 | 继续增强 IDE 级调试体验，但不再退回子节点 component 方案 |
| Godot API facade | Puerts 生成 CS 类型访问 Unity API | 生成 `GeneratedGodotApi`，覆盖节点、刚体、资源、输入等关键 API | 当前样例和门禁可用 | API 覆盖面要随项目逐步扩充，不能只靠手写 demo |
| 平台 SDK API | `unity-sdk` 包装大量 `WX_*` | 微信/抖音 SDK facade + shared SDK + capability matrix | 微信/抖音基础商业包可用 | 高阶 API 仍需真实平台语义验收 |
| 资源/缓存/文件 | Unity data package、wasmcode、文件系统封装 | Godot web 产物、pck/wasm、资源复制、cache/file-info facade | 基线可用 | 远程资源、热更新、失败恢复需项目级验收 |
| 音频/媒体/字体 | Unity/Puerts SDK 处理 Unity 环境兼容 | Godot 语义替代，平台 SDK facade 补宿主能力 | 合理差异 | 不复制 Unity 内部实现，按 Godot 资源生命周期闭合 |
| 日志/诊断 | Puerts/Unity 启动日志较完整 | 已有商业启动诊断、runtime report、编辑器诊断面板 | 当前基线可用 | 日志可继续产品化为统一诊断功能 |
| 自动化验收 | 以 Unity 引擎结果为事实 | 以 Godot direct + TS + Input facade + 包边界扫描为门禁 | 微信、抖音、Windows、Android 当前商业基线 | iOS/macOS 与更多平台 API 仍需补实机证据 |
| 原生 JS runtime | Puerts 可选嵌入 JS 引擎 | QuickJS-ng 为当前默认商业后端；V8 实现与依赖已接入，Windows 与 Android 目标证据已闭合；JavaScriptCore 适配已接入但仍需 iOS/macOS 目标证据 | 当前默认 QuickJS-ng 主路径已对齐；V8 已可声明当前范围聚合闭合；JSC 仍受 Apple 目标证据限制 | 不能在 Apple 目标证据闭合前宣称 JavaScriptCore 商业可选 |

## 微信 SDK 判定

微信 SDK 当前不是 Puerts `unity-sdk` 的逐文件复制，而是按 Godot 语义重组：

- `auth.js`、`user.js`、`keyboard.js`、`media/*`、`network.js`、`audio/index.js`、`font/index.js`、`resource.js` 等承担平台 facade。
- `wx-api-methods.js` 提供 `WX_*` 方法名覆盖与通用转发能力。
- `network.js`、task wrapper、resource/cache/file-info 等模块比纯方法名转发更接近商业语义。

判定：微信基础商业包与当前篮球 TS 样例链路已经可验收；但 `WX_*` 方法名数量不等于所有微信能力的真实商业闭合。涉及 request/download/upload/socket、开放数据域、广告、支付、录屏、蓝牙、传感器等项目能力时，需要按真实 API 行为补专项验收。

## 抖音 SDK 判定

抖音没有 Puerts 微信参考包的一比一实现，因此当前策略是把微信阶段的 Godot 适配能力迁移到 `tt` 命名空间，并通过 shared SDK 复用资源、任务、canvas、capability matrix 等公共结构。

判定：抖音基础商业包与篮球 TS 样例链路已经通过当前自动门禁与人工验证边界；但抖音文件系统、广告、录屏、开放能力、网络任务回调等仍需真实平台专项验收，不能因为篮球项目通过就宣称所有抖音 API 完整闭合。

## 编辑器与原生 TS 开发链路

当前商业开发链路包括：

- TS 脚本元数据与资源收集。
- Godot 节点挂载 TS 脚本资源。
- 编辑器侧 TS 面板、脚本实例快照、断点列表、暂停/继续/单步、变量快照与诊断。
- Windows/Android 原生导出基线使用嵌入式 runtime；当前可用后端为 QuickJS-ng。
- 小游戏平台不打包原生 runtime，走宿主 JS VM。

边界：

- `JsBradgeScriptLanguage` 已通过 GDExtension 注册 `JsBradgeTS`，`.ts/.js` 可以作为 Godot 原生 Script 资源挂载节点；当前仍需继续增强 IDE 级源码调试体验，但不是小游戏侧重写业务，也不是临时子节点 component 方案。
- V8 和 JavaScriptCore 后端已经接入 `NativeJsRuntimeBackend` selector 与 no-fallback 门禁；Windows V8 与 Android V8 目标证据已闭合，JavaScriptCore 仍需 iOS/macOS 目标运行证据。
- 源码行级断点映射、调用栈局部变量、IDE 级调试体验还需继续做产品化增强。

## 当前不能再使用的验收口径

以下说法不能再作为当前项目事实：

1. “篮球 TS 通过 `context.input` 读取平台输入。”
2. “平台 touch 直连 BehaviourHost 是商业输入链路。”
3. “`InputApi` 只有 `is_action_pressed/get_vector`。”
4. “微信/抖音点击可用就等于所有 SDK API 商业闭合。”
5. “headless、visual marker、canvas validation、DirectVisual 可以作为商业渲染结果。”
6. “QuickJS-ng scaffold 存在就等于 V8/JSC/iOS/macOS 全平台完成。”

## 后续任务

1. 扩大 Godot API facade 覆盖，尤其是商业项目常用输入、资源、信号、节点、物理、动画、UI 能力。
2. 将启动日志抽象成正式诊断产品能力，覆盖编辑器、Windows、Android、微信、抖音。
3. 继续补平台 SDK 的真实语义验收，不用方法名覆盖替代行为验证。
4. 补 iOS/macOS 设备验收。
5. 继续补齐 JavaScriptCore iOS/macOS 目标运行证据；后续将临时 Puerts backend-v8 依赖替换为 JsBradge 自托管 V8 SDK。
6. 增强编辑器调试到源码行级、调用栈与局部变量级别。
