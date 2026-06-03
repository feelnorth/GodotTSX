# 适配器与 Puerts 对齐审计

审计时间：2026-06-03

## 结论

当前 JsBradge 不是严格 Puerts 对齐的商业级闭环。项目里已经有一部分真实基础设施，例如 Godot WebGL direct 启动、微信/抖音 DOM/canvas 适配、Godot PAPI、小游戏 SDK facade、QuickJS-ng 原生 runtime scaffold、TS 脚本资源打包等；但当前商业主链路仍混入了 demo/验证期捷径。

最严重的问题是输入链路：Puerts 篮球业务 TS 通过 `CS.UnityEngine.Input` 读取引擎输入；当前 JsBradge 篮球 TS 通过 `context.input` 读取由 `wx/tt.onTouch*` 直接写入的状态。这绕过了 Godot 引擎输入系统，不符合 Puerts 的架构，也不应作为商业方案。

## Puerts 参考链路

Puerts 微信包的关键路径是：

```text
wx.onTouch*/onMouse*
  -> weapp-adapter 转成 DOM/canvas TouchEvent/MouseEvent
  -> Unity WebGL/Emscripten 输入回调
  -> UnityEngine.Input
  -> TypeScript 业务读取 CS.UnityEngine.Input
```

Puerts 篮球业务代码示例：

```ts
if (!this.pressed && (CS.UnityEngine.Input.GetMouseButtonDown(0) || CS.UnityEngine.Input.touchCount != 0)) {
  this.pressed = Date.now();
  if (CS.UnityEngine.Input.touchCount) {
    this.useTouch = true;
  }
}
```

这个模式的核心是：平台适配层不拥有业务输入状态，TS 业务通过引擎 API 获取输入。

## 当前 JsBradge 关键差异

当前微信/抖音打包入口会安装 `GodotJsBehaviourHost`，并把平台触摸事件直接转成业务事件：

```text
wx/tt.onTouch*
  -> dispatchGodotJsBehaviourEvent("wechat.touch_*")
  -> GodotJsBehaviourHost.applyInputEvent()
  -> context.input.mouseDown/mouseUp/touchCount
  -> JSGameManager.Update()
```

当前篮球 TS 示例读取：

```ts
const input = this.context.input;
if (!this.pressed && (input.mouseDown || input.touchCount !== 0)) {
  ...
}
```

这条链路不是 Puerts-like。它能让样例动起来，但不能证明真实平台输入进入 Godot Input，也不能证明编辑器、Windows、Android、微信、抖音使用同一套引擎输入语义。

## 对齐矩阵

| 能力域 | Puerts 做法 | JsBradge 当前做法 | 结论 | 原因 | 修复方向 |
| --- | --- | --- | --- | --- | --- |
| 启动入口 | `game.js` 加载 `weapp-adapter`、UnityPlugin、Unity WebGL、Puerts runtime | `game.js` 加载 Godot adapter、Godot Web 产物、TS bundle | 部分对齐 | 引擎不同，UnityPlugin 不能照搬到 Godot | 保持 Godot WebGL direct，但启动日志、加载阶段、失败诊断按 Puerts 风格补齐 |
| 横屏与项目配置 | `deviceOrientation: landscape`，`useIsolateContext/useCompilerModule` | 微信和抖音包均写 landscape，微信也写 isolate/compiler | 基本对齐 | Godot 没有 UnityPlugin provider/subpackage 完全等价物 | 保留差异并在 manifest 中显式说明 |
| Canvas/DOM adapter | `wx.onTouch* -> TouchEvent -> document.dispatchEvent`，canvas 复用 window listener | 微信 adapter 已有 window/document/canvas event target，抖音 adapter 也做 DOM 事件派发 | 部分对齐 | 这层方向是对的，但被额外直连 TS 输入链路绕过 | 保留 DOM/canvas 派发，删除商业路径中的平台直连业务输入 |
| WebGL/WASM | Unity WebGL 插件和 Unity wasm framework | Godot Web/WASM direct，含 WXWebAssembly 路径适配 | 合理差异 | 引擎不同，不能复制 Unity wasm framework | 持续用 Godot WebGL direct，验证 draw calls、非 fallback、真实 canvas |
| 输入链路 | 平台事件进入 Unity WebGL，TS 读 `UnityEngine.Input` | 平台事件同时进入 adapter 和 `GodotJsBehaviourHost.context.input` | 未对齐，不可接受 | 业务 TS 绕过 Godot Input；这正是当前微信/抖音点击行为反复不一致的根因之一 | 平台事件只派发到 DOM/canvas/Godot；TS 通过 Godot Input facade 读取 `isMouseButtonDown/up`、`touchCount` 等 |
| TS 业务挂载 | TS 类挂 Unity MonoBehaviour 风格对象，通过 CS API 操作引擎对象 | TS 类通过 BehaviourHost/PAPI 操作 Godot 对象 | 部分对齐 | 生命周期方向对，但输入和部分示例仍依赖 host context 状态 | BehaviourHost 只负责生命周期与 PAPI，不维护平台输入状态 |
| Godot API facade | Puerts 通过生成的 CS 类型访问 Unity API | 已有 `js-core/generated/godot.generated.ts`，但 `InputApi` 只含 `is_action_pressed/get_vector` | 未闭合 | 缺 Puerts 篮球等价输入 API，生成面还偏小 | 扩展 Godot API 生成配置，补 `Input` 鼠标边沿、触摸数量、必要事件查询 |
| 平台 SDK API | Puerts `unity-sdk` 包装大量 `WX_*` | `wechat-host/godot-sdk` 和 `douyin-host/godot-sdk` 有较多 facade 与回归 | 部分可信 | 文件和测试存在，但只能证明 facade 形状，不等于商业语义完全一致 | 按 Puerts API 表逐项生成能力清单，区分已实现、平台不支持、Godot 替代、仅形状测试 |
| 资源/分包/缓存 | Unity data-package、wasmcode、workers、unity-sdk 资源管理 | Godot web 资源复制、pck/wasm、远程资源、cache/file-info | 部分对齐 | 资源模型不同；当前能打包，但还需真实下载/缓存/热更新级验证 | 建立资源生命周期验收：包内、远程、缓存、失败恢复、版本更新 |
| 音频/媒体/字体 | Puerts/Unity SDK 包含 Unity 音频、视频、字体修复等 | Godot SDK 有 audio/media/font facade，Unity 内部音频不复制 | 合理差异但需验收 | Godot 不应复制 Unity 内部音频实现 | 用 Godot 音频/媒体语义替代，并标注 Unity 专属能力不实现 |
| 生命周期/错误/日志 | Unity/Puerts 启动日志较完整，运行期错误可定位 | 已有 runtime log、startup diagnostics 计划/部分实现 | 部分对齐 | 日志覆盖还不系统，之前调试日志和商业日志混杂 | 抽成商业启动诊断能力，按 boot stage 输出结构化摘要 |
| 渲染/fallback | Unity WebGL 直接渲染，不做 JS 业务重绘 | 商业 profile 声明禁用 fallback，但代码中仍保留 visual demo/headless validation 路径 | 风险项 | 即使当前 profile 规避，代码和测试仍容易误用旧路径 | 商业构建硬失败：禁止 visualSpec、canvas validation、DirectVisual 进入商业包 |
| 自动化验收 | Puerts 以 Unity 引擎结果为事实 | 当前测试有多项只验证内部 host 事件或 package 结构 | 未充分可信 | `basketball-touch-input-observed` 证明的是直连 host，不是真实引擎输入 | 改成真实平台事件进入 Godot Input，再由 TS 读取并触发玩法的端到端证据 |
| 原生 JS runtime | Puerts 编辑器/原生平台可选嵌入 JS 引擎 | 当前固定 QuickJS-ng scaffold，V8/JSC 只是类型枚举/后续项 | 部分对齐 | QuickJS-ng 可作为当前默认，但还不是 Puerts 多后端成熟度 | 明确当前商业目标是 QuickJS-ng 首个后端，V8/JSC 单独排期 |

## 适配能力实现方式审计

本节只看适配能力本身，不只看输入。

### 模块覆盖

Puerts 微信参考包 `unity-sdk` 有 49 个文件。当前微信 Godot SDK 有 44 个文件，抖音 Godot SDK 有 38 个文件，shared SDK 有 10 个文件。

这不是一比一目录迁移。当前实现做了 Godot 语义重组：

- `authorize.js` -> `auth.js`
- `userinfo.js` -> `user.js`
- `mobileKeyboard/index.js` -> `keyboard.js`
- `camera.js`、`recorder.js`、`video.js`、`video/index.js`、`game-recorder.js` -> `media/*`
- `resType.js`、`resTypeOther.js` -> `res-type.js`、`resource.js`
- `upload-file.js` -> `network.js`
- `audio/*` 多文件 -> `audio/index.js`
- `font/*` 多文件 -> `font/index.js`

这种重组可以接受，但前提是每个模块都明确说明：是“等价平台 facade”、是“Godot 替代实现”、还是“Unity 专属不实现”。当前文档中有这个口径，但实现门禁没有逐项强约束。

### 微信 `WX_*` API 表

当前 `wechat-host/godot-sdk/wx-api-methods.js` 保存了 303 个 `WX_*` 方法名，`wechat-host/godot-sdk/wx-api.js` 通过通用规则把 `WX_Foo_Bar` 映射到 `wx.fooBar` 后调用。

结论：这是方法表/反射覆盖，不是 Puerts `unity-sdk/sdk.js` 级别的逐接口语义实现。

可接受范围：

- 简单同步/异步平台 API。
- 参数不需要复杂转换的接口。
- 返回值直接透传即可的接口。
- 明确缺失时返回 `WX_API_UNAVAILABLE` 的接口。

不可接受范围：

- 需要任务对象生命周期的接口，例如 request/download/upload/socket task。
- 需要事件注册/注销对称性的接口。
- 需要 Unity/Godot 引擎参与的接口，例如纹理、音频、canvas、输入、字体。
- 需要平台插件、worker、开放数据域、分包资源协调的接口。

当前 `network.js` 对 request/download/upload task 做了比 `wx-api.js` 更完整的封装，这是正确方向；但 `wx-api.js` 的 303 覆盖不能作为商业闭合证据，只能作为兜底 facade。

### 微信 SDK 分组判定

| 分组 | 当前实现 | 判定 | 说明 |
| --- | --- | --- | --- |
| 生命周期/系统/更新/日志 | `lifecycle.js`、`update.js`、`logger.js`、`capabilities.js` | 部分可信 | 有真实 `wx.*` 调用和不可用失败路径，但日志还没达到 Puerts 启动阶段级别 |
| 文件/存储/缓存/资源 | `fs.js`、`storage.js`、`file-info.js`、`resource.js`、`cache.js` | 部分可信 | 有模块化实现；还缺真实远程下载、缓存命中、版本更新、失败恢复的端到端商业验收 |
| 网络/任务对象 | `network.js`、`common.js` | 较可信但未完全闭合 | request/download/upload task 有 wrapper；socket、progress、headers 仍需真实平台回归 |
| Canvas/WebGL | `canvas.js`、`canvas-context.js`、`wechat-godot-adapter.js` | 方向正确但有风险 | adapter 负责 Godot WebGL canvas 是对的；但历史 visual fallback 代码仍在打包入口附近 |
| 输入 | `touch/index.js`、adapter DOM event、打包入口直连 host | 未对齐 | SDK touch facade 可作为平台能力；商业玩法输入不应走 `wechat.touch_* -> TS context.input` |
| 键盘/开放数据/分享/用户/授权 | `keyboard.js`、`open-data.js`、`share.js`、`user.js`、`auth.js` | 部分可信 | 多数是平台 API facade；需要真实失败路径和回调生命周期验收 |
| 音频/媒体/字体/纹理 | `audio/index.js`、`media/*`、`font/index.js`、`texture.js` | 部分可信 | Godot 替代 Unity 内部逻辑是合理差异；纹理/字体/音频需要与 Godot 资源生命周期绑定得更明确 |
| 广告/云/蓝牙/Socket/聊天/俱乐部/传感器 | `ad.js`、`cloud.js`、`bluetooth/*`、`TCPSocket/*`、`UDPSocket/*`、`chat.js`、`game-club.js`、`gyroscope/*` | facade 级 | 当前更像 API 外壳和不可用失败路径，不能宣称商业实战闭合 |
| 通用 `WX_*` | `wx-api.js`、`wx-api-methods.js` | 方法表覆盖 | 不能等同于 Puerts SDK 语义对齐 |

### 抖音 SDK 分组判定

抖音没有 Puerts Unity 微信参考包的一比一对照，所以不能说“严格按 Puerts 原实现”。当前抖音实现是把微信阶段能力迁移到 `tt` 命名空间，并用 `mini-game-host/shared-sdk` 抽象公共结构。

| 分组 | 当前实现 | 判定 | 说明 |
| --- | --- | --- | --- |
| 平台契约 | `platform-contract.js`、`douyin-host/godot-sdk/sdk.js` | 方向正确 | 明确 `platform: douyin-minigame`、`apiNamespace: tt` |
| 生命周期/系统/日志/更新 | `lifecycle.js`、`system.js`、`logger.js`、`update.js` | 部分可信 | 基本是 `tt.*` facade；需要真实开发工具/真机证据 |
| 文件/资源/缓存 | `fs.js`、`resource.js`、`cache.js`、`file-info.js` | 部分可信 | 与微信共享思路，但抖音文件系统和路径规则需要单独验收 |
| 网络/任务 | `network.js`、shared `task.js` | 部分可信 | 需要检查 task abort/progress/headers 在抖音真实环境中的表现 |
| Canvas/WebGL | `douyin-godot-adapter.js`、`canvas.js`、shared `canvas-context.js` | 方向正确但未充分证明 | 抖音显示已人工跑通，但自动证据仍应证明 Godot direct，不是 fallback |
| 输入 | `douyin-godot-adapter.js` DOM touch + 打包入口直连 host | 未对齐 | 同微信，商业玩法不应绕过 Godot Input |
| 媒体/广告/云/开放能力 | `media/*`、`ad.js`、`cloud.js`、`open-capabilities.js` | facade 级 | 多数只能说明 API 包装存在，不能说明商业项目真实可用 |

### Shared SDK

`mini-game-host/shared-sdk` 当前是必要的抽象层，但能力仍偏基础：

- `response.js`：统一 ok/fail/host async 调用。
- `task.js`：通用 task 包装。
- `resource.js`：路径分类和 cache key。
- `canvas-context.js`：canvas context wrapper 和业务重绘启发式禁止。
- `platform-contract.js`：微信/抖音能力分组。
- `capability-matrix.js`：矩阵闭合检查。

问题：

1. shared SDK 不应出现具体平台业务逻辑，这点目前基本满足。
2. `canvas-context.js` 的业务重绘禁止是启发式字符串检查，不是强类型构建门禁。
3. shared SDK 证明的是抽象存在，不证明每个平台真实 API 行为一致。

### 打包入口与商业边界

`tools/package-wechat-minigame/package-wechat-minigame.cjs` 和 `tools/package-douyin-minigame/package-douyin-minigame.cjs` 是当前风险最高的位置。

已做对的部分：

- 生成微信/抖音 `game.js`。
- 复制 Godot Web 产物。
- 复制平台 adapter。
- 打包 `puerts_minigame_js_resources`。
- manifest 中区分小游戏宿主 JS VM。
- 商业 profile 声明不允许 canvas fallback。

不合格部分：

- 安装 `GodotJsBehaviourHost` 后，又安装平台 touch 直连业务 host。
- 微信入口仍保留 `startPapiVisualDemo`、`startBasketballCanvasValidationDemo`、visualSpec、fallbackSpec 等历史路径。
- 自动化中存在直接向 host dispatch `wechat.touch_*` 的 smoke，这会给出错误的“输入已通过”证据。
- 商业包没有硬失败扫描这些风险符号。

### Godot Web adapter

`wechat-host/wechat-godot-adapter.js` 和 `douyin-host/douyin-godot-adapter.js` 的方向是对的：它们应该做平台到 DOM/canvas/WebAssembly/fetch 的兼容层，让 Godot Web runtime 认为自己在类浏览器环境中运行。

这部分可以作为商业方案基础，但必须保持边界：

- adapter 可以把 `wx/tt.onTouch*` 转为 DOM/canvas 事件。
- adapter 可以适配 canvas、fetch、WebAssembly、requestAnimationFrame、生命周期。
- adapter 不应该直接改变 TS 业务状态。
- adapter 不应该绘制业务画面。

### TS 业务与 Godot API

当前已有 PAPI、generated Godot API、BehaviourHost、TS bundle。它们是商业方案基础，但还没有完成 Puerts-style 使用体验。

主要缺口：

- `InputApi` 不足以替代 Puerts 篮球中的 `UnityEngine.Input.GetMouseButtonDown/GetMouseButtonUp/touchCount`。
- `context.input` 是错误抽象，应删除出商业业务层。
- BehaviourHost 应只负责 TS 生命周期和 Godot 对象桥接，不应拥有平台输入状态。
- 业务 TS 应通过 Godot API facade 读引擎状态，通过 PAPI 操作节点/刚体/资源/信号。

### 原生 runtime

当前原生 runtime 以 QuickJS-ng 为主，`native/jsbradge_runtime` 已包含源码和 GDExtension scaffold。

判定：

- QuickJS-ng 作为首个商业后端方向合理。
- 当前不是 Puerts 那种成熟多 JS 引擎矩阵。
- `v8`、`javascriptcore` 目前更多是设计/类型层枚举，不能算已实现。
- iOS/macOS 未验收前不能宣称原生全平台闭合。

### 验收门禁

当前门禁最大问题是“结构测试多，语义测试少”。

可信的测试类型：

- 包结构存在。
- 文件能 parse。
- facade 返回 ok/fail。
- manifest 字段正确。
- Godot Web 产物存在。

不充分的测试类型：

- 直接调用 `GodotJsBehaviourHost.dispatchEvent({ type: "wechat.touch_start" })`。
- 只检查日志字段 `basketballTouchInputObservedCount`。
- 只检查 `wx-api-methods.js` 有 303 个方法名。
- 只检查 canvas fallback 被声明禁用，但不扫描商业包是否仍可达。

商业级门禁必须改成：

- 真实平台 touch/mouse -> adapter DOM/canvas -> Godot Input -> TS facade -> 玩法状态变化。
- 商业包静态扫描禁止 `wechat.touch_*` 业务派发、visual demo、canvas validation、DirectVisual、marker fallback。
- SDK 能力按“真实实现、平台不支持、Godot 替代、仅 facade”分别输出报告。
- 每个 facade 至少有不可用路径、成功路径、错误路径、事件解绑/销毁路径测试。

## 当前不能再声明的内容

1. 不能声明“已严格对齐 Puerts 商业方案”。
2. 不能把微信/抖音点击可用等同于输入链路商业闭合。
3. 不能把 `context.input`、`wechat.touch_*`、`basketball-touch-input-observed` 当作 Puerts-like 证据。
4. 不能把 SDK facade 的方法名覆盖等同于所有平台能力真实可用。
5. 不能把 headless、visual marker、canvas validation 或 DirectVisual 作为商业渲染结果。

## 为什么之前会偏成 demo 路径

根因不是 Godot 做不到，而是实现路径在验证阶段为了快速证明 TS 行为主机可运行，把平台输入直接转给了 TS context。这个做法短期能让篮球样例响应点击，但它绕开了引擎输入系统，因此和 Puerts 的“TS 通过引擎 API 写业务”的原则冲突。

另一个原因是测试门禁设计过窄：测试验证了 “host 收到 `wechat.touch_*` 后 TS 会发球”，但没有验证 “真实小游戏事件进入 Godot Input 后 TS 通过 Godot API 读到同一输入”。所以测试通过不能证明商业链路正确。

## 必须执行的修复顺序

1. 关闭商业路径中的平台直连业务输入：删除或降级 `wx/tt.onTouch* -> GodotJsBehaviourHost -> context.input`，只保留诊断模式且商业包硬失败。
2. 建立 Godot Input facade：TS 业务使用类似 `CS.Godot.Input.GetMouseButtonDown(0)`、`GetMouseButtonUp(0)`、`touchCount` 的统一 API；底层来自 Godot `Input` 或受控 PAPI dispatcher。
3. 改篮球 TS 示例：`JSGameManager` 不再读 `context.input`，改读 Godot Input facade。
4. 补真实输入端到端测试：平台 touch/mouse 事件必须进入 adapter DOM/canvas，再进入 Godot Input，再由 TS 读取并发球。
5. 收紧商业包 gate：商业 profile 中出现 `wechat.touch_*` 业务派发、visual demo、canvas validation、DirectVisual、headless-as-result 时直接失败。
6. 重建微信、抖音、Windows、Android 的验收矩阵：先自动化证明同源 TS + Godot Input，再让人工只验收最终包表现。

## 当前状态判定

当前项目具备继续做成商业级方案的基础，但还没有达到“类似 Puerts 的完整商业化方案”。最关键的输入主链路和验收门禁必须重做；否则后续每次构建都可能出现微信/抖音表现互相回退的问题。
