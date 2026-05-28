# Godot 商业级产品化路线设计

## 背景

项目已经完成 Puerts-like Godot 商业核心 API MVP：TS 业务层可以通过 `ObjectRef`、`NodeRef`、`ResourceRef`、`PackedSceneRef`、`SceneTreeRef`、`SignalRef` 和 singleton facade 操作 Godot；Basketball 样例已完成 Godot 编辑器 TS-first 验收和微信远程资源回归；第二个非篮球 UI/场景/资源样例也已加入本地回归。

下一阶段目标不是继续堆 demo，而是把项目推进到“商业团队可以长期开发、定位问题、构建发布、验收交付”的产品化状态。用户明确要求按上一轮选项编号 `1 → 4 → 2 → 3` 顺序推进：

1. 原选项 1：Godot API 生成器升级。
2. 原选项 4：TS 开发体验。
3. 原选项 2：商业调试与诊断。
4. 原选项 3：微信商业发布链路。

因此本设计的实施顺序是：先做生成器升级，再做 TS 开发体验，再做商业诊断，最后做微信商业发布链路。

## 总目标

交付一个商业级 Godot 转微信小游戏开发方案，使业务开发者主要编写 TypeScript，通过 Godot 引擎承担场景、资源、渲染、物理和节点生命周期，通过统一构建链路导出微信小游戏，并能用自动化证据完成最终验收。

商业级完成口径包括：

- API 不是只靠手写少量 facade，而有可扩展的 Godot API dump 生成路线。
- TS 业务代码有清晰项目结构、生命周期、组件注册和类型提示。
- 编辑器、Node harness、微信运行时共享同一套 PAPI/TS 语义。
- 运行错误、PAPI 调用、微信启动、资源加载和 TS 异常都有可读诊断证据。
- 微信包、远程资源、manifest、版本、缓存和验收报告可自动化验证。
- 不在微信侧写游戏业务逻辑，不做 canvas fallback、自绘 marker 或 Basketball 特判作为商业验收。

## 非目标

本阶段不承诺以下内容：

- 不一次性完整覆盖 Godot 全 ClassDB 的所有类和所有重载。
- 不做 Unity Puerts API 逐项兼容。
- 不启动抖音、QQ、快手等其它小游戏平台。
- 不实现完整 IDE 调试器、断点调试器或热更新平台后台。
- 不把微信侧变成业务逻辑运行容器；微信侧只做平台适配、输入、生命周期、资源、日志和启动验证。
- 不重绘 Godot 游戏画面，不引入 canvas 业务渲染 fallback。

## 阶段 1：Godot API 生成器升级

### 目标

把当前最小白名单 registry 升级为商业可扩展生成器，让新增 Godot 类、属性、方法、信号、枚举和继承关系可以通过配置进入 TypeScript API，而不是长期依赖手写 wrapper 和 className 硬编码。

### 设计

生成器继续以 `tools/generate-godot-api/generate-godot-api.cjs` 为入口，读取 Godot extension API dump 和 exposure 配置。新增或强化以下能力：

- exposure 配置支持 class 白名单、继承包含、singleton 包含、排除项和命名策略。
- 生成器输出 class metadata、继承 metadata、wrapper registry、coverage report。
- wrapper 能识别 Godot 继承关系，至少让 `Node` 子类返回 `NodeRef` 能力、`Resource` 子类返回 `ResourceRef` 能力、`PackedScene` 返回 `PackedSceneRef`。
- 生成 property getter/setter、method caller、signal connector 的最小 typed wrapper。
- 生成器遇到未知类、缺字段、重名、保留字时输出结构化错误，不能静默生成坏代码。
- generated public API 不覆盖手写核心 API，仍由 `js-core/godot-api.ts` 保持核心语义。

### 验收

- `npm run test:generator` 覆盖 exposure、继承、signal、enum、property、method、singleton、coverage。
- `npm run test:godot-api` 覆盖 generated wrapper 与 PAPI 调用一致。
- `npm run test:exports` 锁定核心导出和 generated 导出。
- 新增防回退测试，禁止 generated 产物出现 Basketball 业务名或微信侧业务 shortcut。

## 阶段 2：TS 开发体验

### 目标

让商业项目开发者主要面对 TS 工程，而不是散落的 PAPI 字符串、GDScript 玩法兜底或样例复制粘贴。TS 工程要接近 Puerts 的使用感：注册脚本、绑定生命周期、拿节点、调资源、连信号、处理输入、写业务。

### 设计

新增或收敛一套项目级 TS 开发框架：

- `GodotBehaviour` 基类：统一 `Awake/Start/Update/OnDestroy/OnTriggerEnter` 等生命周期。
- 行为注册表：以 className 注册 TS behaviour，编辑器和微信都从同一入口加载。
- typed context：提供 `godot` facade、input、time、logger、resource、sceneTree、platform lifecycle。
- 对象引用策略：Godot 对象通过 `ObjectRef/NodeRef` 持有，不让业务层拼裸 handle。
- 样例工程规范：保留 Basketball 作为 3D/物理样例，新增一个更接近商业 UI 流程的 TS sample。
- 本地 Node harness、Godot 编辑器 TS Host、微信 runtime 使用同一 TS bundle 入口。

### 验收

- 新增 TS 开发体验样例，不含 Basketball 业务词，不依赖 GDScript 玩法兜底。
- `npm run test:ui-scene-resource-local` 继续通过，并扩展为使用统一 behaviour/context。
- `npm run test:basketball-local-ts-first` 和 `npm run test:godot-editor-ts-host` 继续证明 Basketball gameplay 由 TS 驱动。
- 新增边界测试：业务层不得直接 `bridge.call("papi.object.*")`，裸 PAPI 只允许在 Base/runtime 封装层。

## 阶段 3：商业调试与诊断

### 目标

让“Godot 编辑器正常、微信异常”“TS promise 抛错”“PAPI 调用失败”“远程资源加载失败”这类商业项目常见问题有可读证据，而不是靠肉眼猜或翻散乱 console。

### 设计

建立统一诊断链路：

- runtime log schema：统一 `level/source/event/message/details/timestamp/sessionId`。
- PAPI trace：记录 op、target、method/property、duration、result、errorCode。
- TS 错误捕获：unhandled rejection、fatal error、behaviour lifecycle error 都进入诊断。
- Godot bridge 错误：保留 `op/target/property/method/className/params/stack`。
- 微信启动诊断：记录 adapter 启动、WASM 初始化、PCK 下载、Godot boot、TS bundle ready、PAPI smoke。
- 诊断报告：生成 `.generated-checks` 下的 JSON 和可读 markdown 摘要。

### 验收

- 新增 `npm run test:commercial-diagnostics`。
- 测试覆盖成功链路、PAPI 失败、TS lifecycle 抛错、远程资源缺失、微信 adapter smoke。
- 诊断报告必须包含阶段、失败原因、关键日志、建议检查项。
- 诊断逻辑不能影响游戏启动；诊断写入失败只能降级为 runtime log。

## 阶段 4：微信商业发布链路

### 目标

把当前微信远程资源回归推进为可交付发布链路：包体可检查、远程资源可版本化、manifest 可验证、缓存策略可控、DevTools/预览/真机验收有报告。

### 设计

强化微信构建与发布：

- package manifest 增加版本、profile、renderStrategy、asset hash、remote url、包体大小、生成时间。
- remote asset manifest 增加 hash、size、contentType、cache key、profile。
- 校验本地包体大小、远程资源存在性、manifest 一致性、WASM/PCK 策略。
- 支持 release profile：development、staging、production。
- DevTools 验收输出统一报告，记录启动日志、运行时日志、PAPI smoke、截图证据路径。
- 保留 `godot-webgl-direct` 为商业验收主策略，禁止 canvas fallback 和 marker fallback 作为通过条件。

### 验收

- `npm run test:wechat-remote-assets` 继续通过。
- 新增或增强 `npm run test:wechat-commercial-release`，覆盖 package manifest、remote manifest、hash、size、profile、render strategy。
- DevTools/预览相关测试输出可读验收报告。
- 最终验收命令能证明导出产物仍是 Godot 游戏，不是微信侧重写业务逻辑。

## 总体验收矩阵

| 阶段 | 核心产物 | 自动化验收 |
| --- | --- | --- |
| API 生成器升级 | exposure、继承 metadata、wrapper、coverage | `test:generator`、`test:godot-api`、`test:exports` |
| TS 开发体验 | 统一 behaviour/context、TS sample、业务边界 | `test:ui-scene-resource-local`、`test:basketball-local-ts-first`、`test:godot-editor-ts-host` |
| 商业诊断 | runtime log、PAPI trace、diagnostic report | `test:commercial-diagnostics` |
| 微信发布链路 | package manifest、remote manifest、release profile、报告 | `test:wechat-remote-assets`、`test:wechat-commercial-release` |
| 最终产品验收 | Godot 转微信小游戏商业包 | 阶段回归 + 微信商业 release 回归 + 文档验收 |

## 最终完成定义

全部阶段完成后，项目应能交付以下结果：

- 一个可维护的 Puerts-like Godot TS API 层，核心能力手写稳定，扩展能力由生成器驱动。
- 一个商业 TS 开发框架，业务代码主要写 TS，Godot 侧只做宿主、场景、资源、物理和桥接。
- 一个非篮球商业样例和 Basketball 3D 样例同时通过本地、Godot 编辑器和微信相关回归。
- 一个统一诊断体系，能定位 TS、Godot、PAPI、微信 adapter、远程资源问题。
- 一个微信商业发布链路，包含 manifest、远程资源、包体策略、验收报告。
- 所有文档使用中文，spec、plan、验收报告都能让后续对话继续接手。

## 实施记录

截至 2026-05-28，商业级产品化阶段已按原选项 `1 → 4 → 2 → 3` 推进：生成器升级、TS 开发体验、商业诊断、微信商业发布链路。

关键验收命令：

- `npm run test:generator`
- `npm run test:godot-api`
- `npm run test:godot-behaviour-runtime`
- `npm run test:ui-scene-resource-local`
- `npm run test:commercial-diagnostics`
- `npm run test:wechat-commercial-release`

当前交付内容不是 demo 性质的微信侧重绘方案，而是以 Godot 导出产物为主体的商业产品化链路：Godot 负责场景、资源、物理和渲染，TS Behaviour/PAPI 负责业务逻辑，微信侧只承担平台适配、资源分发、输入/生命周期转发、日志诊断和启动验收。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| 生成器范围膨胀 | 长期卡在全量 API | 先做继承和核心 wrapper，再逐步扩大 exposure |
| TS 框架变成另一套引擎 | 偏离 Godot | TS 只调用 Godot facade，不在微信侧重写渲染/物理 |
| 诊断侵入启动流程 | 影响商业运行 | 诊断失败必须降级，不阻塞游戏 |
| 微信发布链路只测文件存在 | 不能证明可运行 | manifest、hash、远程下载、PAPI smoke、运行日志一起验收 |
| 样例再次变成特判 | SDK 不可泛化 | 每阶段保留非 Basketball 样例和业务边界测试 |
