# Godot 渲染器优先的 Puerts 篮球设计方案

## 背景

JsBradge 正在把 Unity Puerts 小游戏方案迁移到 Godot。近期目标是让 Godot 项目可以构建到微信小游戏，后续再扩展到抖音等国内主流小游戏平台。

项目目前已经具备一条可工作的 Puerts 风格 `papi.*` 桥接路径：

- TypeScript 业务逻辑运行在小游戏宿主 JavaScript VM 中。
- `js-core/` 提供 Puerts 风格运行时、对象映射、类注册、Variant 编解码，以及生成的 Godot API 包装层。
- `godot-js-bridge-demo/scripts/bridge/bridge_runtime.gd` 把 `papi.*` 操作分发到 Godot 对象、资源、场景、单例和信号。
- `tools/package-wechat-minigame/package-wechat-minigame.cjs` 可以把 Godot Web 导出结果打包为微信小游戏项目。
- `sample-game/puerts-basketball/` 已经把 Puerts `2_Basketball` 的 TypeScript 入口结构迁移到 Godot。
- 篮球相关的 Godot headless 测试与微信开发者工具 smoke gate 已经可以通过。

最终阻塞 Puerts Basketball 验收的不是 TypeScript 桥接，而是渲染正确性。当前 `headless-canvas-validation` 策略可以证明桥接语义，并且可以在微信 canvas 上画诊断标记，但这不等价于运行一个真正的 Godot 游戏。最终验收路径必须把真实 Godot 场景渲染到小游戏 canvas。

## 文档约定

从本方案开始，后续项目设计、实现计划、验收记录和问题诊断文档默认使用中文输出。必要的代码标识符、命令、配置项、错误码、路径和平台 API 名称保留英文原文。

## Puerts 参考结论

新增的 `puerts/puerts_unity_webgl_demo` 参考工程确认：Puerts Basketball 使用的是 Unity WebGL 渲染器输出，而不是在 JavaScript 侧自定义重绘游戏画面。

- `minigame.md` 指示构建流程先使用微信的 Unity WebGL 转换方案，再添加 `puerts-runtime.js`。
- `build-minigame/2_Basketball/minigame/game.js` 导入 `webgl.wasm.framework.unityweb`、`unity-sdk` 和 `puerts-runtime`，再通过 `requirePlugin("UnityPlugin")` 创建 `UnityManager`。
- `build-minigame/2_Basketball/minigame/game.json` 声明了 `UnityPlugin`、`wasmcode` 和 `data-package` 分包。
- Puerts WebGL 自身让 JavaScript 逻辑继续运行在宿主 JS VM 中，并通过 `puerts.jslib` / `PuertsWebGL` 桥接 Unity API；Unity 仍然负责渲染、物理、资源和场景输出。

Godot 迁移方案应该镜像这个结构：

```text
微信小游戏 JS VM
  -> JsBradge Puerts 风格运行时 / TypeScript 业务逻辑
  -> Godot Web 适配层 + WASM 通信
  -> Godot WASM + Godot Renderer
  -> 小游戏 canvas 显示真实 Godot 3D Basketball 场景
```

## 目标

1. 把 `godot-webgl-direct` 作为 A 阶段主线渲染策略。
2. 只接受 Godot Renderer 直接输出作为 Puerts Basketball 的最终验收路线。
3. 保持现有 `papi.*` ABI 和 Basketball TypeScript 迁移代码不变。
4. 参考 Puerts 的职责拆分方式，拆清渲染策略、Godot Web 小游戏模板、JavaScript 资源构建、包生成和运行时诊断模块。
5. 先完成微信 Basketball 验收，再基于验证过的形态设计抖音和其他小游戏平台支持。

## 非目标

- 不把 JavaScript canvas 重绘作为 Basketball 最终方案。
- 不用小游戏侧自定义 renderer 替代 Godot 对渲染、物理、场景和资源的所有权。
- 不把 `headless-canvas-validation` 标记输出视为商业渲染完成。
- 不在微信 Godot Renderer 直出路径通过最终 Basketball 验收前，启动宽泛的多平台打包抽象。

## 渲染策略语义

`headless-canvas-validation`

- 用途：桥接 smoke 测试和诊断校验。
- Godot 以 headless 方式运行，用于验证 `papi.*` 语义。
- 微信 canvas 标记输出只允许用于证明小游戏 canvas 可访问。
- 该策略不能满足 Puerts Basketball 最终验收。

`godot-webgl-direct`

- 用途：A 阶段最终主线。
- Godot Web/WASM 拥有渲染所有权，并把真实 Basketball 场景绘制到小游戏 canvas。
- 运行时不能传入 `--headless`。
- 开发者工具和真机验证必须拒绝把 marker fallback 当作成功信号。

`custom-renderer`

- 用途：仅用于研究或紧急诊断。
- 因为它绕过了 Godot 渲染器所有权，所以不计入最终验收。
- 可以继续作为实验策略保留在 manifest 中，但实现优先级属于 `godot-webgl-direct`。

## 架构

实现应继续保留现有桥接层次：

```text
sample-game/puerts-basketball
  -> 生成的 Puerts 风格小游戏资源
  -> wechat-host Puerts 兼容公开边界
  -> 微信 Godot 适配层
  -> 微信/Godot WASM 通信
  -> Godot BridgeRuntime papi.* 分发器
  -> Godot Basketball 场景与渲染器
```

关键变化是：渲染工作要成为一等子系统，而不是继续嵌在 package generator 内部。

### 模块边界

`tools/wechat-render-strategies/`

- 负责解析 `WECHAT_MINIGAME_RENDER_STRATEGY`。
- 负责生成 `godot.renderStrategy` manifest 块。
- 定义不同策略各自期望的运行时日志。
- 提供 direct renderer 诊断辅助能力。
- 避免微信特定渲染策略逻辑继续堆在 `package-wechat-minigame.cjs` 中。

`tools/godot-web-minigame-template/`

- 负责 Godot 4.6.2 Web 导出模板的小程序定制。
- 在 `patches/` 下保存渲染器补丁。
- 构建或校验小游戏可用的 Web 模板。
- 记录 Godot 版本、补丁哈希、被禁用的渲染特性、Wasm 兼容性和 audio worklet 处理方式。

`tools/build-minigame-js-resources/`

- 继续负责把业务 TypeScript 编译为 `puerts_minigame_js_resources`。
- 拆分方式应贴近 Puerts `webgl-jsbuild`：资源收集/构建与包生成相互独立。

`tools/package-wechat-minigame/`

- 只负责微信包结构。
- 调用渲染策略模块和 JavaScript 资源模块。
- 写入 package manifest 和生成的 `game.js`。
- 不应继续成为渲染补丁、诊断逻辑或资源构建内部细节的所有者。

`tests/run-wechat-devtools-runtime-log.cjs`

- 负责收集开发者工具运行时证据。
- direct 模式下必须捕获渲染器能力、shader 失败、Godot 渲染器状态，以及截图/像素证据。

`godot-js-bridge-demo/scenes/basketball/` 和 `godot-js-bridge-demo/scripts/basketball/`

- 负责真实 Godot 3D Basketball 场景、物理、触发器、相机、材质和 prefab 行为。
- headless 测试验证引擎语义。
- direct renderer 测试验证视觉输出。

## 渲染调查路径

当前 direct probe 阻塞在：

```text
Fragment shader active uniforms exceed GL_MAX_FRAGMENT_UNIFORM_VECTORS (261)
```

下一阶段实现应先把这个问题沉淀为稳定的渲染器能力报告，再修改引擎代码。报告需要捕获：

- WebGL 版本和 context 类型。
- `MAX_FRAGMENT_UNIFORM_VECTORS`。
- `MAX_VERTEX_UNIFORM_VECTORS`。
- 纹理单元限制。
- precision format。
- canvas 来源和尺寸。
- Godot renderer method 与引擎启动参数。
- 失败的 shader 名称，包括 `CanvasShaderGLES3` 和 `SceneShaderGLES3`。
- 失败发生在 shader compile、link，还是 first draw 阶段。

能力报告稳定后，修复顺序如下：

1. 在项目/模板配置中关闭 Basketball 不需要的渲染特性：阴影、雾、反射、后处理、粒子、骨骼特性和复杂材质分支。
2. 把 Basketball 材质降到保守的 mobile/simple profile，同时保留真实 Godot mesh 和渲染器所有权。
3. 如果配置不足以解决问题，再为小游戏导出 profile patch Godot Web/Compatibility 的 shader 生成逻辑。
4. 构建专用 `web_minigame` 导出模板，并重新运行 direct DevTools gates。
5. 只有在 direct path 稳定渲染后，才逐步重新启用视觉特性。

## Basketball 场景验收形态

Basketball 场景必须保持为真实 Godot 3D 场景：

- Puerts 源 FBX 球场和篮架资源继续作为主要视觉资产。
- 篮球继续是带 mesh 和 collision 的 Godot `RigidBody3D`。
- 计分触发继续使用 Godot `Area3D` / signal 行为。
- 相机、比例、篮筐碰撞、篮球半径、出生点和发射速度都要对齐 Puerts `projects/2_Basketball`。
- 材质先采用简单且渲染安全的版本，direct 渲染稳定后再逐步接近源工程视觉效果。

TypeScript 玩法流程保持不变：

```text
entry.ts
  -> createGodotJsBehaviourHost
  -> JSGameManager / JSBallBehaviour
  -> papi.object.call / set / signal events
  -> Godot BasketballGameManager
```

## 错误处理与诊断

direct renderer 失败必须保持可见。运行时不得吞掉 console error、abort rejection、shader failure 或 Godot print error。

渲染报告应使用稳定错误码分类失败，包括：

- `webgl_fragment_uniform_vectors_exceeded`
- `webgl_context_unavailable`
- `godot_renderer_shader_compile_failed`
- `godot_renderer_shader_link_failed`
- `godot_renderer_canvas_blank`
- `godot_renderer_started_without_scene_visual`

每次失败的开发者工具运行都应保留：

- `.generated-checks/` 下的 JSON runtime report。
- console 截图。
- 相关 DevTools/runtime 日志。
- package manifest 快照。
- renderer capability 快照。

## 测试门禁

### Gate 1：桥接语义不回退

命令：

```powershell
npm run check
npm test
npm run test:puerts-basketball-port
npm run test:godot-basketball
```

验收：

- 现有 `papi.*` 桥接仍然是唯一商业路径。
- Basketball TypeScript 迁移代码继续驱动 `spawn_ball`、`shoot_ball`、`get_game_state` 和 signal events。
- Godot headless 验证对象返回、信号参数和物理状态。

### Gate 2：Godot Web 小游戏模板有效

命令：

```powershell
npm run test:godot-web-export
npm run diagnose:wechat-wasm
node tools/godot-web-minigame-template/validate-template.cjs
```

验收：

- 导出模板绑定 Godot 4.6.2，或绑定另一个被明确记录的版本。
- 模板报告包含 patch hash 和 renderer feature flags。
- 不存在被拒绝的 Wasm EH section。
- Godot audio worklet abort path 在小游戏中保持禁用。
- direct renderer 模式不会传入 `--headless`。

### Gate 3：微信开发者工具 direct renderer 诊断

命令：

```powershell
$env:WECHAT_MINIGAME_RENDER_STRATEGY="godot-webgl-direct"
npm run test:wechat-basketball-runtime-log
```

开发期间允许诊断失败，但必须产出可行动的结构化输出：

```json
{
  "renderStrategy": "godot-webgl-direct",
  "webglVersion": "webgl1",
  "maxFragmentUniformVectors": 261,
  "shaderFailures": [],
  "godotRenderBlocked": true,
  "blockedReason": "webgl_fragment_uniform_vectors_exceeded"
}
```

通过验收：

- 报告 `godot-started`。
- 不存在 `godot-render-blocked`。
- Godot renderer canvas 像素会随时间变化。
- marker fallback 日志不能作为成功依据。

### Gate 4：Puerts Basketball 最终验收

命令：

```powershell
$env:WECHAT_MINIGAME_RENDER_STRATEGY="godot-webgl-direct"
$env:JSBRADGE_WECHAT_PROFILE="basketball"
npm run test:wechat-basketball-runtime-log
```

验收：

- `profile.name` 为 `basketball`。
- `renderStrategy.mode` 为 `godot-webgl-direct`。
- 开发者工具没有 fatal runtime error、abort rejection 或 shader blocker。
- 截图/像素门禁能检测到真实 Godot Basketball 场景元素：球场、篮架/篮筐、篮球和投篮状态。
- 运行时日志证明 TypeScript 业务逻辑触发了 `spawn_ball`、`shoot_ball` 和计分链路事件。
- 至少保留一次真机运行证据包：package、截图、日志、设备型号、微信版本和基础库版本。

## B 阶段平台扩展

抖音和其他小游戏平台只在微信 Gate 4 通过后启动。

B 阶段应复用 A 阶段确立的边界：

- 平台 package profile。
- 平台 adapter。
- 平台资源发布规则。
- 平台 renderer capability diagnostics。
- 尽可能共享 Godot Web 小游戏模板流水线。
- 每个平台各自的最终真机 gate。

这样可以避免在渲染问题尚未解决时，把平台抽象扩散到多个目标。

## 风险

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| Godot Compatibility renderer 无法压低到微信 WebGL 限制以内 | direct renderer 继续阻塞 | 为 `web_minigame` profile patch Godot Web shader 生成，并保持诊断精确 |
| 微信 `UnityPlugin` 拥有普通小游戏拿不到的私有能力 | Godot direct path 可能需要更深的模板/运行时工作 | 先测量原始 WebGL caps，再隔离 plugin 与普通 canvas 行为差异 |
| 渲染补丁导致 Godot 视觉过度受限 | Basketball 看起来不像 Puerts 源工程 | 第一阶段接受保守材质，然后逐步重新启用视觉特性 |
| package generator 继续堆积职责 | 多平台扩展变脆 | B 阶段前拆分渲染策略、模板、资源构建和包写入模块 |
| 真机行为与开发者工具不同 | DevTools 通过可能误导 | A 阶段最终验收必须至少保留一次真机证据包 |

## 已解决的开放决策

- A 阶段最终渲染路线：`godot-webgl-direct`。
- 最终验收定义：真实 Godot Renderer 输出，而不是小游戏 canvas 重绘。
- `custom-renderer`：非最终的诊断/研究路径。
- 优先级：先微信 Puerts Basketball，再多平台包抽象。
