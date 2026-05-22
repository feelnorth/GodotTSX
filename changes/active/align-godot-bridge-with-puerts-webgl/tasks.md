---
feature: align-godot-bridge-with-puerts-webgl
created: 2026-05-20
optional_steps: []
---

## 上下文引用

**项目文档：**
- 项目概览: [docs/project/overview.md](../../../docs/project/overview.md)
- 技术栈: [docs/project/tech-stack.md](../../../docs/project/tech-stack.md)
- 架构说明: [docs/project/architecture.md](../../../docs/project/architecture.md)
- 模块地图: [docs/project/module-map.md](../../../docs/project/module-map.md)
- API 总览: [docs/project/api-overview.md](../../../docs/project/api-overview.md)
- 商业化计划: [docs/project/wechat-js-bridge-plan.md](../../../docs/project/wechat-js-bridge-plan.md)
- Puerts 对照矩阵: [docs/project/puerts-webgl-comparison.md](../../../docs/project/puerts-webgl-comparison.md)
- Puerts 小游戏源码审计: [docs/project/puerts-minigame-source-audit.md](../../../docs/project/puerts-minigame-source-audit.md)
- 实施计划: [docs/project/puerts-style-implementation-plan.md](../../../docs/project/puerts-style-implementation-plan.md)

**模块技能：**
- 根项目技能: [SKILL.md](../../../SKILL.md)
- 测试技能: [tests/SKILL.md](../../../tests/SKILL.md)

## 任务清单

- [x] 对照 Puerts WebGL 核心源码，确认其真实分层和不可直接复用的 Unity/IL2CPP 假设
- [x] 创建本 change，并把目标改为 Puerts-style Godot bridge，而不是继续修宿主兼容补丁
- [x] 写入 Puerts 对照矩阵：Backend、PapiNative、jslib/cpp、pesapi runtime、ClassRegister、ObjectMapper、wrapper generator、TS declaration、module loader
- [x] 写入详细实施计划，按 P0-P4 拆解 Puerts-style 商业桥接路线
- [x] 更新 `docs/project/architecture.md`，加入 Godot 版 Puerts-style 分层和职责边界
- [x] 更新 `docs/project/wechat-js-bridge-plan.md`，把商业化路线调整为“先 ABI/绑定，再平台验收”
- [x] 设计第一阶段 Godot ABI runtime：Scope、ValueRef、ObjectMapper、ClassRegister、异常、生命周期、信号回调
- [x] 实现 JS 宿主 runtime 最小闭环，参考 Puerts `pesapiImpl.ts` 的 Scope、ValueRef、ObjectMapper、ClassRegister 结构
- [x] 覆盖最小 runtime API：对象创建、属性 get/set、方法 call、信号 connect/disconnect、异常回传、对象释放
- [x] 更新涉及模块的 `SKILL.md`
- [x] 重新生成 `SKILL.index.json`
- [x] 执行本阶段验证并更新 `verification.md`
- [x] 按最新商业目标移除旧 demo 兼容验收口径，将业务命令、生成 API、商业样例和回归测试主线切到 `papi.*` 单链路
- [x] 生成器输出 `GODOT_GENERATED_PAPI_CLASS_DEFINITIONS`、`registerGeneratedGodotClasses()` 和 `wrapGeneratedPapiObject()`，生成类直接继承 `GodotPapiObjectProxy`
- [x] `JsBradgeRuntime` 改为创建 `GodotPapiRuntime`，微信 host/transport 回归只验证 Puerts-style ABI
- [x] Godot GDScript dispatcher 与 headless 验证覆盖 `papi.node/class/object/resource/scene/singleton/signal` ABI
- [x] 扩展 Variant codec 到 `Plane/Basis/Transform2D/Transform3D/Projection/RID/Callable/Signal`，并补充 JS 与真实 Godot headless 往返验证
- [x] Godot 侧失败结果补齐 `errorCode/details/stack`，JS 侧 `GodotApiError` 可读取稳定错误码和上下文
- [x] 加强 Godot headless 与微信 DevTools 自动化脚本，避免 GDScript `SCRIPT ERROR` 或 automator 端口短暂失败被误判为业务结果
- [x] 完成 Puerts 小游戏源码逐文件审计，明确微信公开边界、Unity 替换层、Godot Web 承载差异和禁止自创压制逻辑
- [x] 新增 `wechat-host/puerts-minigame-compat.js`，按 Puerts 对齐 `global`、`wxRequire`、`__tgjsSetPromiseRejectCallback` 和 `puerts_minigame_js_resources` 加载入口
- [x] 将 `wechat-godot-adapter.js` 收敛为 Godot Web 承载层，移除非 Puerts 的 abort suppression、微信请求 guard 和 host promise 吞错逻辑

## 后续任务

- [x] 更新 `docs/project/api-overview.md`，定义强类型 TS wrapper 目标 API、低层 RPC 的兼容边界和扩展 Variant 语义
- [x] 实现 Godot demo 侧最小 ABI dispatcher，使强类型 wrapper 不再直接拼字符串 RPC
- [x] 扩展生成器，从 Godot `extension_api.json` 生成 runtime registry、可调用 wrapper、声明和注册表
- [x] 保持微信小游戏包、远程资源、Godot Web export、WASM strict 诊断和 DevTools runtime log + Console 截图 gate 验证通过；已修复 automator 日志证据链，并以最新 Console 截图 gate 取代旧截图复用风险
- [x] 在不引入微信内部 Reporter hook、不吞 `AbortError` 的前提下，定位并修复 DevTools Console 红错的公开 API 触发链：Godot Web audio position worklet 的 `ctx.audioWorklet.addModule()` 在微信小游戏中触发宿主 abort，现由 Godot-only 模板补丁跳过
- [x] 对照 `zombieyang/puerts_unity_webgl_demo` 的 `build-minigame/2_Basketball/minigame`，把 Godot 验证升级为 Puerts Basketball-style 可视闭环：生成 `puerts_minigame_js_resources/entry.mjs.js` 资源模块，微信 `game.js` 通过 Puerts-style loader 加载规格后主动调用 Godot `papi.*` dispatcher，并在微信屏幕 canvas 绘制篮球/篮筐/能量条标记，DevTools 截图 gate 必须识别可视标记
- [x] 打通业务 TypeScript 到 `puerts_minigame_js_resources` 的构建链路，生成 `entry.js`、`entry.mjs.js` 和 `jsbradge.minigame-resources.json`，并修复 Windows 全局 `tsc.cmd` 解析问题
- [x] 新增微信包 `renderStrategy` 清单，默认显式标记 `headless-canvas-validation`：Godot 以 `--headless` 验证 `papi.*` 语义，微信屏幕 canvas 只作为阶段性 Puerts Basketball-style 可视 marker；同时预留 `godot-webgl-direct` 和 `custom-renderer` 策略
- [x] 在 Godot Web 承载 adapter 中接入微信公开输入/生命周期 API：`onTouchStart/onTouchMove/onTouchEnd/onTouchCancel/onShow/onHide/onWindowResize`，并转发为 window/document/canvas 事件，作为后续 Godot 输入链路基础
- [x] 将微信包校验和 DevTools runtime gate 改为 render strategy aware，并为 `godot-webgl-direct` 增加 Godot WebGL 诊断与 `godot-render-blocked` 结构化阻塞日志
- [x] 运行 `godot-webgl-direct` 探针，确认原版 Godot Compatibility Renderer 在微信 WebGL2 中被 `GL_MAX_FRAGMENT_UNIFORM_VECTORS` 限制阻断；默认 `headless-canvas-validation` 包已恢复并重新通过 DevTools gate
- [x] 固化最终验收口径：必须以 Puerts `projects/2_Basketball` 迁移到 Godot 后导出微信小游戏一致运行为准，marker/canvas smoke 不能作为最终验收
- [x] 新增 Godot 3D Basketball 迁移基线：`basketball_demo.tscn`、`BasketballGameManager`、球生成/发射/得分触发器，并补齐 PAPI 方法返回对象自动映射和带参数 signal 事件
- [x] 新增 Puerts-style Basketball TS 迁移入口：`sample-game/puerts-basketball` 保留 `entry/JSGameManager/JSBallBehaviour/Base` 结构，底层切到 Godot `papi.*`
- [x] 对标 Puerts `JsMonoBehaviour` 完成 Godot `JsBehaviourHost` 等价层，把 Godot ready/process/trigger 自动分发到 TS factory 实例方法，并让微信 `game.js` 加载业务 `createGodotJsBehaviourHost`
- [x] 导入 Puerts Basketball FBX/贴图资产基线：`Basketball_Court.fbx`、`basketball_stand.fbx`、`12.jpeg` 和 FBX 内部贴图路径 fallback，并让 Godot 场景优先使用源资产、primitive 只作缺资产 fallback
- [ ] 对照 Puerts Basketball 继续精校相机、比例、篮筐碰撞、球 prefab 参数和触发器位置
- [x] 增加 Basketball 微信导出 profile，使自动化直接打包该 TS 资源目录和 Godot Basketball scene
- [x] 固化 Basketball 微信 DevTools runtime gate：新增 `npm run test:wechat-basketball-runtime-log`，默认启用远程 `.pck`、DevTools 项目缓存裁剪、运行时重启预算、20s 稳定等待和 Console 截图 marker gate
- [ ] 基于 direct 探针结论推进商业 Renderer 路线：裁剪/改写 Godot Web shader 的 engine build，或实现面向小游戏的 `custom-renderer` 渲染层
- [ ] 功能完成后为所有导出的接口生成自动化接口测试
