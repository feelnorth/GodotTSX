# Godot Puerts-like 完整 API 设计

## 背景

当前项目已经完成了 Basketball 微信商业切片和 Godot 编辑器 TS Host 商业 MVP。现在可以在 Godot 本地通过 Node TS Host 驱动同一份 Puerts-style TypeScript bundle，并通过 PAPI 调回 Godot 对象；微信侧也能复用同一套 TS bundle 和 PAPI 语义。

下一阶段目标是从“样板可跑”推进到“商业项目可开发”：建立一套 Puerts-like Godot API 层，让 TS 业务代码不再到处手写裸 `papi.object.call`，而是通过稳定、可生成、可测试的 TypeScript API facade 操作 Godot。

这里的“完整 API”不定义为一次性覆盖 Godot 全 ClassDB。那会导致范围不可控，且很容易生成大量未验证接口。商业口径下，完整 API 应拆成两层：

1. 商业核心 API 完整层：真实项目每天需要的对象、节点、资源、场景、输入、时间、信号、Variant、错误和日志能力。
2. Godot ClassDB/API dump 生成器路线：为后续全量类型和 wrapper 扩展建立稳定机制，类似 Puerts 的 `GenCfg` / `RegisterInfo` 思路。

## 目标

1. 提供 Puerts-like Godot 商业核心 API facade，让 TS 业务层优先使用 typed wrapper，而不是裸 PAPI 字符串。
2. 编辑器 TS Host、Node harness、微信 runtime 使用同一套 API 语义。
3. 保留并增强 API 矩阵，每个核心能力都有自动化测试。
4. 建立 ClassDB/API dump 生成器路线，支持白名单配置、类型生成、wrapper 生成和回归验证。
5. Basketball 继续作为 3D/物理/触发器样板，同时新增第二个非篮球样例验证泛化能力。
6. 明确当前阶段的完成口径：完成 Puerts-like Godot 商业 API MVP，而不是宣称完整兼容 Puerts 或完整覆盖 Godot 全 ClassDB。

## 非目标

本阶段不做以下内容：

- 不一次性生成并验收 Godot 全 ClassDB。
- 不承诺 Unity Puerts API 逐项兼容。
- 不启动抖音、QQ、快手等其它平台。
- 不做完整 IDE 调试器、断点、source map、热更新系统。
- 不把 Basketball 专属方法提升成通用 API。
- 不新增微信 canvas fallback、marker fallback 或自绘层作为 API 验收。

## 总体方案

采用 C 方案：完整路线图一次设计清楚，实施分阶段推进。

### Phase 1：商业核心 API 完整层

这一阶段交付真实商业项目能用的核心 API：

- `ObjectRef`：属性 get/set、方法 call、release、isValid。
- `NodeRef`：getNode、getChild、getParent、getTree、addChild、removeChild、queueFree、path/name/group。
- `ResourceRef`：resourceLoad、resource path、resource identity。
- `PackedSceneRef`：instantiate。
- `SceneTreeRef`：changeSceneToFile、reloadCurrentScene、currentScene、root。
- `SignalRef`：connect、disconnect、callback dispatch。
- `SingletonRef`：Engine、ProjectSettings、Input、Time 等核心 singleton facade。
- Variant factory：Vector2/3/4、Rect2、Color、Quaternion、Basis、Transform、Projection、RID、Callable、Signal、Array、Dictionary、ObjectRef。
- Runtime：Promise API、错误结构、runtime log、fatal、unhandled rejection。

Phase 1 的重点是“稳定、可验收、可开发”，不是“类型数量最多”。

### Phase 2：Godot API 生成器

这一阶段扩展现有 `tools/generate-godot-api/`：

- 从 Godot extension API dump 读取 class、method、property、signal、enum。
- 支持白名单配置，例如 `docs/project/godot-api-exposure.config.json` 或 `tools/generate-godot-api/*.json`。
- 生成 TS declaration 和 runtime facade registry。
- 生成结果必须与手写核心层兼容，不能覆盖公共 API 语义。
- 生成器回归必须覆盖方法重载、属性类型、枚举、继承、singleton 和信号。

生成器不是第一阶段商业能力的阻塞项，但 Phase 1 的 API 命名和 registry 结构必须给生成器留好扩展位。

### Phase 3：商业样例泛化

保留 Basketball 作为 3D 样板，再新增第二个非篮球样例。推荐样例为：

**UI + 场景切换 + 资源加载样例**

原因：

- 覆盖商业项目高频 UI 和流程控制。
- 能验证 `Control`、`Label`、`Button`、`TextureRect`、`ResourceLoader`、`PackedScene`、`SceneTree`、signal callback。
- 与 Basketball 的 3D/物理/trigger 能力互补。

第二样例必须使用 TS API facade，不允许写平台侧业务逻辑或 GDScript 玩法兜底。

## API 分层

### PAPI 协议层

已有基础：

- `papi.node.get`
- `papi.node.get_child`
- `papi.node.get_parent`
- `papi.node.get_tree`
- `papi.class.create`
- `papi.object.get`
- `papi.object.set`
- `papi.object.call`
- `papi.object.release`
- `papi.object.is_valid`
- `papi.resource.load`
- `papi.scene.instantiate`
- `papi.scene.change_to_file`
- `papi.scene.reload_current`
- `papi.singleton.get`
- `papi.signal.connect`
- `papi.signal.disconnect`

本阶段要补齐 PAPI 的商业语义：

- 所有 API 失败必须返回结构化 `ok=false`、`errorCode`、`details`。
- 不能吞掉 Godot 侧异常、TS promise rejection、socket disconnect。
- `api_batch` 必须保留每条命令结果，不能因为单条失败吞掉后续证据。
- `ObjectRef` 返回必须稳定，不能因为对象重复编码生成无限 handle。

### Typed Facade 层

业务代码应使用 facade：

```ts
const root = await godot.sceneTree.root();
const button = await godot.node.get<ButtonRef>("/root/Main/StartButton");
await button.setText("Start");
await button.pressed.connect(() => game.start());
const packed = await godot.resource.loadPackedScene("res://scenes/game.tscn");
const scene = await packed.instantiate();
await root.addChild(scene);
```

而不是大量裸调用：

```ts
await bridge.call("papi.object.call", {
  target: "button",
  method: "set_text",
  args: ["Start"],
});
```

裸 PAPI 仍保留给底层和测试，但商业业务层应以 facade 为主。

### Generated API 层

生成器产物应进入：

- `js-core/generated/godot.generated.ts`

生成器职责：

- 输出类型声明和 factory metadata。
- 不直接改变 runtime 协议。
- 不覆盖手写核心类型，例如 `ObjectRef`、`NodeRef`、`SignalRef`。
- 生成物必须通过 `npm run test:godot-api`、`npm run test:generator`、`npm run test:exports`。

## 商业核心 API 矩阵

| 分类 | 能力 | 第一阶段状态 |
| --- | --- | --- |
| Object | get/set/call/release/isValid | 必做 |
| Node | getNode/getChild/getParent/getTree/addChild/removeChild/queueFree | 必做 |
| Resource | load/resource ref/path | 必做 |
| PackedScene | instantiate | 必做 |
| SceneTree | root/currentScene/change/reload | 必做 |
| Signal | connect/disconnect/callback/event queue | 必做 |
| Singleton | Engine/ProjectSettings/Input/Time | 必做 |
| Variant | Godot 基础 Variant 双向编解码 | 必做 |
| Error | GodotApiError、fatal、runtime log、unhandled rejection | 必做 |
| Batch | api_batch、部分失败证据 | 必做 |
| Generated Types | 白名单 class/property/method/signal/enum | 设计并做最小扩展 |
| Samples | Basketball + UI/场景/资源样例 | 必做 |

## 错误处理

完整 API 层必须把错误分清楚：

- 协议错误：message 缺字段、类型错误、未知 op。
- Godot 对象错误：handle 不存在、对象已释放、属性不存在、方法不存在。
- 类型错误：Variant 编解码失败、参数类型不支持。
- 生成器错误：API dump 缺字段、白名单 class 不存在、重名冲突。
- Runtime 错误：TS Host 断开、Promise rejection、fatal log。

所有错误必须能在自动化里断言，不能只 `console.log`。

## 测试策略

### JS Core 回归

新增或增强：

- `tests/godot-commercial-api-regression.mjs`
- `tests/godot-api-binding-regression.mjs`
- `tests/export-interface-regression.mjs`

覆盖 facade 行为、错误结构、类型导出和批处理。

### Godot Headless 回归

新增或增强：

- `godot-js-bridge-demo/tests/headless_bridge_validation.gd`
- `godot-js-bridge-demo/tests/headless_basketball_validation.gd`

覆盖 PAPI 矩阵和真实 Godot 对象操作。

### 生成器回归

增强：

- `tests/godot-api-generator-regression.mjs`
- `api-fixtures/godot-extension-api.sample.json`

覆盖白名单配置、class/method/property/signal/enum 输出。

### 样例回归

保留：

- `npm run test:godot-editor-ts-host`
- `npm run test:wechat-remote-assets`

新增：

- UI/场景/资源第二样例的 Node/TS/Godot/微信包结构回归。

## 完成定义

第一阶段完成时必须满足：

- 商业核心 API facade 已提交并导出。
- TS 业务样例不再依赖裸 PAPI 字符串完成主流程。
- API 矩阵文档更新为核心能力已覆盖。
- Basketball 继续通过编辑器 TS Host 和微信回归。
- 第二个非篮球样例通过本地 TS Host 验收。
- 生成器路线已有白名单配置和最小生成器回归，不阻塞核心 API 使用。
- 文档明确记录：当前是 Puerts-like Godot 商业 API MVP，不是完整 Godot 全 ClassDB 覆盖。

## 实施记录

截至 2026-05-28，本阶段已落地 Puerts-like Godot 商业核心 API MVP。TS 业务层通过 `ObjectRef`、`NodeRef`、`ResourceRef`、`PackedSceneRef`、`SceneTreeRef`、`SignalRef` 和 singleton facade 操作 Godot，底层仍复用统一 PAPI 协议，避免业务代码散落裸 PAPI 字符串。

当前验收口径是商业核心 API MVP，不是 Godot 全 ClassDB 覆盖。ClassDB/API dump 生成器已具备白名单 exposure/registry 路线，可继续逐步扩展生成类型和 wrapper。第二个非篮球 UI/场景/资源样例已经加入本地回归，用于锁定 API 泛化能力，避免 Basketball 特判回流到通用 API。

新增和关键验收命令如下：

- `npm run test:godot-commercial-api`：覆盖商业核心 facade。
- `npm run test:godot-commercial-api-boundary`：覆盖商业 API 边界、白名单矩阵和 Basketball 特判防回退。
- `npm run test:generator`：覆盖 ClassDB/API dump 白名单 exposure/registry 生成路线。
- `npm run test:ui-scene-resource-local`：覆盖第二个非篮球 UI/场景/资源样例。
- `npm run test:gdscript-bridge`：覆盖 Godot GDScript bridge 的 PAPI 商业矩阵。
- `npm run test:puerts-basketball-port`：覆盖 Basketball 迁移样例仍沿用 Godot facade 边界。

## 风险与缓解

| 风险 | 影响 | 缓解 |
| --- | --- | --- |
| API 范围膨胀 | 阶段无法收敛 | Phase 1 只做商业核心 API，ClassDB 全量放 Phase 2 |
| facade 与裸 PAPI 语义分裂 | 编辑器和微信行为不同 | facade 只包 PAPI，不绕过同一协议 |
| 生成器覆盖手写核心 API | 公共导出回归 | `test:exports` 锁定核心导出，生成物不得覆盖 |
| 样例仍然篮球特判 | SDK 泛化不足 | 必须新增 UI/场景/资源样例 |
| 错误被包装后丢失上下文 | 商业调试困难 | `GodotApiError` 必须保留 op、target、method/property、details |

## 后续流程

本 spec 通过 review 后进入 Superpowers `writing-plans`。推荐执行顺序：

1. 锁定商业核心 API 矩阵和防回退测试。
2. 实现 facade 基类：`ObjectRef`、`NodeRef`、`ResourceRef`、`SignalRef`。
3. 补齐 singleton facade：Engine、ProjectSettings、Input、Time、SceneTree。
4. 增强 Variant、错误、batch 测试。
5. 接入 Basketball TS 业务层，减少裸 PAPI。
6. 增加 UI/场景/资源第二样例。
7. 扩展生成器白名单配置和最小 generated facade。
