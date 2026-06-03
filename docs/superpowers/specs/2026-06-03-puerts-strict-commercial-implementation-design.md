# Puerts 严格对齐商业实现设计

## 背景

当前项目已经具备一些真实基础设施：Godot WebGL direct 包装、微信/抖音 adapter、小游戏 SDK facade、PAPI、TS bundle、QuickJS-ng 原生运行时、Windows/Android 导出链路。但是审计发现，当前实现仍混入验证期路径，尤其是平台触摸事件直接写入 TS `context.input`，以及 SDK 方法表覆盖被误当成商业语义闭合。

本阶段目标不是继续修单点问题，而是把 JsBradge 收敛为与 Puerts 类似的完整商业级方案：平台层只负责宿主适配，引擎负责真实游戏能力，TypeScript 业务通过引擎 API 写逻辑，所有平台使用同一套 TS bundle 和可验证的运行时契约。

## 最终目标

完成一个 Puerts-like Godot 商业方案，满足以下条件：

1. Godot 游戏仍是 Godot 游戏：场景、渲染、物理、输入、资源、生命周期由 Godot/引擎层承担。
2. TypeScript 是商业业务逻辑入口：玩法、对象操作、生命周期响应通过 TS 编写。
3. 编辑器、Windows、Android、后续 iOS/macOS 走内嵌 JS 引擎；微信、抖音小游戏走平台自带 JS VM。
4. 平台层不写游戏业务逻辑，不做 canvas 业务重绘，不维护业务输入状态。
5. 微信和抖音走同一套平台契约；平台差异集中在 adapter、SDK facade、打包配置和 manifest。
6. 所有商业声明必须有自动化证据或明确人工验收项，不能以方法名、日志字段、包结构替代语义闭合。

## 非目标

1. 不复制 UnityPlugin、Unity WebGL framework、Unity 内部音频、Unity 纹理指针或 C# bridge 命名。
2. 不把小游戏侧重绘、marker、DirectVisual、headless validation 当作商业结果。
3. 不为了短期通过微信/抖音点击验收而绕过 Godot Input。
4. 不在本阶段实现 QQ、快手、小红书等新平台。
5. 不承诺 iOS/macOS 已最终验收，除非后续有目标设备或 runner 证据。

## 架构原则

### Puerts-like 职责边界

商业链路必须是：

```text
平台事件/API
  -> 平台 adapter / SDK facade
  -> Godot Web/Native runtime
  -> Godot 引擎对象、Input、资源、渲染、物理
  -> TS 通过 Godot API/PAPI 读取和驱动引擎
```

禁止商业链路：

```text
wx/tt.onTouch*
  -> GodotJsBehaviourHost
  -> TS context.input
  -> 玩法逻辑
```

### 同源 TS

同一份 TS 源码、同一份 bundle manifest、同一套 metadata 必须用于：

- Godot 编辑器/headless
- Windows
- Android
- 微信小游戏
- 抖音小游戏
- 后续 iOS/macOS

平台只选择运行时后端，不改变业务入口。

### 硬失败优先

商业构建遇到以下内容必须失败：

- `wechat.touch_*` 或 `douyin.touch_*` 业务派发进入 TS host。
- `context.input` 被商业 sample 或商业 runtime 使用。
- `startPapiVisualDemo`、`startBasketballCanvasValidationDemo`、`DirectVisual`、`marker fallback`、`visualSpec`、`fallbackSpec` 进入商业包。
- 小游戏包包含原生 JS 引擎 artifact。
- 原生平台缺少 QuickJS-ng runtime manifest。
- SDK 能力未标明“真实实现 / Godot 替代 / 平台不支持明确失败 / 待实现”。

## 核心设计

### 1. 平台 Adapter

微信和抖音 adapter 只做宿主兼容：

- 创建或复用 canvas。
- 提供 `window/document/EventTarget` 兼容。
- 将 `wx/tt.onTouch*` 转成 DOM/canvas touch event。
- 适配 `fetch`、文件读取、WebAssembly、requestAnimationFrame、生命周期。
- 输出结构化启动和错误诊断。

adapter 不允许：

- 调用业务 TS 方法。
- 写入 TS 输入状态。
- 绘制篮球、UI、marker 或业务画面。
- 判断玩法状态。

### 2. Godot Input Facade

新增 Puerts-style Godot Input facade，提供 TS 业务需要的统一 API：

```ts
CS.Godot.Input.GetMouseButtonDown(button)
CS.Godot.Input.GetMouseButtonUp(button)
CS.Godot.Input.GetMouseButton(button)
CS.Godot.Input.touchCount
CS.Godot.Input.IsActionPressed(action)
CS.Godot.Input.GetVector(negativeX, positiveX, negativeY, positiveY)
```

小游戏端输入来源必须是 Godot Web runtime 处理过的引擎输入；原生端输入来源必须是 Godot 原生 Input。TS 不直接接触 `wx`、`tt` 或 DOM touch payload。

### 3. TS Behaviour Host

`GodotJsBehaviourHost` 只负责：

- 创建 TS 行为实例。
- 转发生命周期事件。
- 提供 PAPI/Godot API client。
- 管理对象引用、信号、错误和 dispose。

`GodotJsBehaviourHost` 不再拥有平台输入状态，不再解析 `wechat.touch_*`。

### 4. Godot API/PAPI

Godot API facade 要从“少量 wrapper”升级为商业可扩展能力：

- Input、Node、Node3D、RigidBody3D、Area3D、Resource、PackedScene、SceneTree、Timer、Audio、Signals。
- 方法、属性、信号必须有生成或显式定义来源。
- PAPI 调用失败要返回稳定错误码。
- API 生成报告要列出已覆盖、未覆盖、Godot 替代和不支持项。

### 5. SDK 能力分级

微信 SDK 和抖音 SDK 的每个能力必须进入矩阵：

| 状态 | 含义 |
| --- | --- |
| 真实实现 | 调用真实平台 API，具备成功、失败、事件解绑或销毁测试 |
| Godot 替代 | Unity 专属逻辑不复制，改用 Godot 等价能力 |
| 平台不支持明确失败 | 平台没有等价 API，返回稳定失败码 |
| 待实现 | 不能作为商业完成项 |
| 方法表覆盖 | 只说明入口名存在，不算商业完成 |

`wx-api-methods.js` 的 303 个 `WX_*` 只能作为方法表，不允许单独作为“已覆盖 Puerts SDK”的证据。

### 6. 商业包构建

微信/抖音商业包必须包含：

- `game.js`
- `game.json`
- `project.config.json`
- `adapter/*`
- `godot-sdk/*`
- `godot/*`
- `puerts_minigame_js_resources/*`
- `jsbradge.package.json`
- `jsbradge-runtime-report.json` 或等价运行时证据入口

商业包必须不包含：

- 原生 QuickJS/V8/JSC artifact。
- 业务 canvas 重绘代码。
- headless 作为渲染结果的配置。
- 旧 demo/fallback 视觉路径。

### 7. 原生运行时

编辑器、Windows、Android 当前以 QuickJS-ng 作为商业默认后端。

要求：

- runtime manifest 标记 `native-embedded` 和 `quickjs-ng`。
- Godot 原生 `.ts/.js` script slot 可以挂到节点。
- TS 生命周期来自 Godot 节点生命周期。
- 原生平台不依赖小游戏宿主 JS VM。
- V8/JSC 保留为后续后端，不计入当前完成项。

### 8. 篮球商业样例

篮球样例作为最终验收样例，必须满足：

- Godot 场景、相机、灯光、材质、物理、触发器存在。
- TS 负责发球、蓄力、重生、计分链路。
- TS 通过 Godot Input facade 判断按下/松开。
- TS 通过 PAPI/Godot API 操作球、刚体、场景节点。
- 微信、抖音、Windows、Android 使用同一 TS bundle。
- 平台侧不含篮球业务逻辑。

## 验收策略

### 自动化门禁

新增或修正以下门禁：

1. 商业包静态扫描：拒绝 fallback、visual demo、平台直连输入、业务重绘。
2. Godot Input 端到端测试：平台事件进入 adapter 后，TS 只能通过 Godot Input facade 得到输入状态。
3. SDK 矩阵测试：每个能力必须有状态和证据。
4. TS 同源测试：编辑器、Windows、Android、微信、抖音指向同一 bundle manifest。
5. 篮球链路测试：TS 触发真实 Godot 对象变化，不接受 host 内部事件直接模拟。
6. 商业 release report：只有所有核心矩阵无“待实现”时才允许输出商业完成。

### 人工验收

人工验收只在自动化门禁通过后进行：

- Godot 编辑器运行篮球样例。
- Windows 运行篮球样例。
- Android 真机运行篮球样例。
- 微信开发者工具运行篮球样例。
- 抖音开发者工具运行篮球样例。

人工验收关注最终表现，不再承担判断架构是否正确的责任。

## 分阶段交付

### 阶段 A：商业边界封锁

- 删除或隔离平台直连 TS 输入。
- 商业包扫描禁止 fallback/demo/marker/headless-as-result。
- 文档和测试禁止把方法表覆盖当成 SDK 完成。

完成后仍不能最终验收，只能说明错误路径被封住。

### 阶段 B：Godot Input 与 TS 主链路

- 实现 Godot Input facade。
- 改篮球 TS 使用 facade。
- BehaviourHost 移除输入状态职责。
- 微信/抖音点击必须走 Godot Input。

完成后可以验收输入主链路，但不能声明完整商业级。

### 阶段 C：SDK 语义矩阵

- 微信 SDK 每组能力按真实实现/Godot 替代/平台失败/待实现分类。
- 抖音 SDK 按同一平台契约分类。
- 补齐任务对象、事件解绑、失败路径、资源缓存、音频/媒体、开放能力测试。

完成后可以验收平台 SDK 能力。

### 阶段 D：TS Authoring 与原生 runtime 闭环

- 验证编辑器、Windows、Android 使用 QuickJS-ng。
- 验证小游戏使用平台 JS VM。
- 同源 TS bundle 和 manifest 跨平台一致。

完成后可以验收 TS 开发链路。

### 阶段 E：最终商业验收

- 微信、抖音、Windows、Android 自动化门禁全部通过。
- 篮球样例在所有当前可用平台表现一致。
- 商业矩阵无核心待实现项。
- 文档、验收手册、release report 均明确已完成范围和未验收平台。

只有阶段 E 完成后，才通知用户进入最终验收。

## 完成定义

可以最终验收的条件：

1. 自动化门禁证明平台层不写游戏业务，不做业务重绘，不绕过 Godot Input。
2. 篮球样例证明 TS 业务通过 Godot API 驱动真实 Godot 游戏。
3. 微信和抖音均以 Godot WebGL direct 呈现。
4. Windows 和 Android 以 QuickJS-ng 原生运行 TS。
5. 所有核心 SDK 能力有明确实现状态和测试证据。
6. 商业 release report 不含 demo、MVP、fallback 完成口径。

未满足以上全部条件时，不得通知最终验收。

## 自检

本设计覆盖当前审计发现的所有核心问题：输入绕过、SDK 方法表冒充实现、fallback 旧路径、TS host 职责越界、抖音非同构实现、原生 runtime 完成口径过宽、验收门禁不可信。后续实现计划必须逐项映射到本设计的阶段 A-E，不能跳过阶段直接声明完成。
